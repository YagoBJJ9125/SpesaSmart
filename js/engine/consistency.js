// Controlli non distruttivi sulle fonti condivise. Nessuna correzione viene
// inventata: quando un dato non puo essere coerente, l'app lo segnala.
import { state, product } from '../core/store.js';
import { currentWeek, todayDayIndex, weekTotals, shoppingRows, weekCoverage, mealMoment } from './planner.js';
import { householdWeekSummary } from './household.js';
import { thawAgenda } from './freezer.js';
import { prepAgenda } from './prep.js';
import { flattenCourseIngredients, normalizeCourses, recipeIngredientTotals } from './recipe-structure.js';

const cents = value => Math.round((+value || 0) * 100);

function sameQuantities(a, b) {
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  for (const key of keys) if (Math.round(+(a?.[key] || 0)) !== Math.round(+(b?.[key] || 0))) return false;
  return true;
}

function issue(severity, code, message, details = null) {
  return { severity, code, message, ...(details ? { details } : {}) };
}

export function systemConsistencyReport(week = currentWeek()) {
  const issues = [];

  for (const [pid, qty] of Object.entries(state.pantry || {})) {
    if (!Number.isFinite(+qty) || +qty < 0) {
      issues.push(issue('danger', 'pantry-quantity', `Quantita non valida in dispensa per ${product(pid)?.name || pid}.`, { pid, qty }));
    }
    if (!product(pid)) issues.push(issue('danger', 'pantry-product', `Prodotto ${pid} presente in dispensa ma assente dal catalogo.`, { pid }));
  }

  const usedRecipes = new Set();
  for (const day of state.plan || []) {
    for (const meal of Object.values(day?.meals || {})) {
      for (const entry of Object.values(meal || {})) if (entry?.recipe) usedRecipes.add(entry.recipe);
    }
  }
  for (const rid of usedRecipes) {
    const recipe = state.recipes?.[rid];
    if (!recipe) {
      issues.push(issue('danger', 'recipe-missing', `Una voce del piano usa la ricetta mancante ${rid}.`, { rid }));
      continue;
    }
    const totals = recipeIngredientTotals(recipe);
    for (const pid of Object.keys(totals)) {
      const p = product(pid);
      if (!p) issues.push(issue('danger', 'recipe-product', `${recipe.name}: ingrediente ${pid} assente dal catalogo.`, { rid, pid }));
      else if (p.nutritionKnown === false) {
        issues.push(issue('warn', 'nutrition-unknown', `${recipe.name}: completa i valori nutrizionali di ${p.name} per un bilancio calorico esatto.`, { rid, pid }));
      }
    }
    if (Array.isArray(recipe.courses) && recipe.courses.length) {
      const fromCourses = flattenCourseIngredients(normalizeCourses(recipe.courses));
      if (!sameQuantities(fromCourses, recipe.ingredients || {})) {
        issues.push(issue('danger', 'course-totals', `${recipe.name}: il totale delle portate non coincide con gli ingredienti aggregati.`, { rid }));
      }
    }
  }

  for (let dayIdx = 0; dayIdx < (state.plan || []).length; dayIdx++) {
    for (const [slot, profiles] of Object.entries(state.plan[dayIdx]?.meals || {})) for (const [person, meal] of Object.entries(profiles || {})) {
      for (const [pid, qty] of Object.entries(meal?.servedIngredients || {})) {
        if (!product(pid) || !Number.isFinite(+qty) || +qty < 0) {
          issues.push(issue('danger', 'served-ingredient', 'Una ripartizione automatica contiene un ingrediente o una quantità non validi.', { dayIdx, slot, person, pid, qty }));
        }
      }
    }
  }

  for (const [kind, ledger] of [
    ['spesa alimentare', state.purchaseLog || []],
    ['spesa casa e persona', state.household?.purchaseLog || []],
  ]) {
    const seen = new Set();
    for (const row of ledger) {
      if (row.id && seen.has(row.id)) issues.push(issue('danger', 'ledger-duplicate', `Movimento duplicato nella ${kind}.`, { id: row.id }));
      if (row.id) seen.add(row.id);
      const total = row.totalCents ?? cents(row.cost ?? row.total);
      if (!Number.isFinite(+total)) issues.push(issue('danger', 'ledger-amount', `Importo non valido nella ${kind}.`, { id: row.id || null }));
    }
  }

  const food = weekTotals(week);
  if (cents(food.foodActual) + cents(food.foodRemaining) !== cents(food.foodProjected)) {
    issues.push(issue('danger', 'food-projection', 'Spesa alimentare: speso + residuo non coincide con la proiezione.', { week }));
  }
  for (const row of shoppingRows(week).filter(r => r.status === 'todo' && r.packs > 0 && r.priceKnown === false)) {
    issues.push(issue('warn', 'price-unknown', `Completa il prezzo di ${row.p.name}: la proiezione budget e al momento un valore minimo.`, { pid: row.pid }));
  }
  const household = householdWeekSummary(week);
  if (cents(household.actual) + cents(household.remaining) !== cents(household.projected)) {
    issues.push(issue('danger', 'household-projection', 'Casa e persona: speso + residuo non coincide con la proiezione.', { week }));
  }

  if (state.shoppingTrips?.[week]?.confirmedAt) {
    const coverage = weekCoverage(week).coverage;
    const now = new Date();
    for (const [key, value] of Object.entries(coverage)) {
      const [dayRaw, slot, person] = key.split(':');
      if (value.status !== 'missing' || !(mealMoment(+dayRaw, slot) > now)) continue;
      if (!state.plan[+dayRaw]?.meals?.[slot]?.[person]?.stockBlocked) {
        issues.push(issue('danger', 'uncovered-meal', 'La spesa è chiusa ma un pasto futuro non coperto risulta ancora fattibile.', { key }));
      }
    }
  }

  const day = todayDayIndex();
  const thaw = thawAgenda(day);
  const prep = prepAgenda(day);
  const executable = [...thaw.now, ...thaw.today, ...thaw.soon, ...thaw.noThaw, ...prep.overdue, ...prep.today, ...prep.soon];
  if (executable.some(task => task.status !== 'actionable' || task.missing > 0)) {
    issues.push(issue('danger', 'secretary-stock', "Il Segretario contiene un'azione non coperta dalla dispensa."));
  }

  return {
    ok: !issues.some(x => x.severity === 'danger'),
    issues,
    danger: issues.filter(x => x.severity === 'danger'),
    warnings: issues.filter(x => x.severity === 'warn'),
  };
}
