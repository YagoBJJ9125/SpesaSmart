// Motore del piano: date, fabbisogni, copertura dispensa, lista spesa, proiezioni.
import { state, product, addStock, setStock } from '../core/store.js';
import { recipeNutrition, mealKey, isConsumed, isSkipped, isPending } from './calc.js';
import { MEAL_SLOTS } from '../data/plan.js';
import { SLOT_HOURS } from '../data/freezer.js';
import { SUB_GROUPS } from '../data/products.js';
import { HOUSEHOLD_ITEMS } from '../data/household.js';
import { shelfLifeDays, KEEP_TIPS } from '../data/leftovers.js';
import { todayISO, addDays, daysBetween, weekdayName, weekdayIndex } from '../core/dom.js';
import {
  cloneCourses, recipeIngredientTotals, recipeInstructions, withRecipeCourses,
} from './recipe-structure.js';

export { MEAL_SLOTS };

// --- date e settimane -------------------------------------------------------
export function todayDayIndex() {
  const start = state.settings.planStartDate;
  const diff = daysBetween(start, todayISO());
  return Math.min(27, Math.max(0, diff));
}
export function currentWeek() { return Math.floor(todayDayIndex() / 7) + 1; }
export function weekOfDay(dayIdx) { return Math.floor(dayIdx / 7) + 1; }
export function isoForDay(dayIdx) { return addDays(state.settings.planStartDate, dayIdx); }

// Indice di giorno del piano corrispondente a una data (può uscire da 0..27).
export function dayIndexForISO(iso) { return daysBetween(state.settings.planStartDate, iso); }

// Nome del giorno calcolato dalla data reale: il piano parte quando decidi tu,
// quindi il giorno 1 non è per forza un lunedì e il nome fisso del piano mentirebbe.
export function dayName(dayIdx) { return weekdayName(isoForDay(dayIdx)); }

export function weekStartISO(week) { return isoForDay((week - 1) * 7); }
export function weekEndISO(week) { return isoForDay(week * 7 - 1); }

// Sposta l'inizio del piano al giorno della settimana scelto (0=domenica … 6=sabato),
// prendendo l'occorrenza più recente non successiva a oggi: così oggi cade sempre in settimana 1.
export function startDateForWeekday(wd) {
  const today = todayISO();
  const back = (weekdayIndex(today) - wd + 7) % 7;
  return addDays(today, -back);
}

// La data e la settimana del ciclo formano un'unica configurazione. Finché non
// esiste uno storico reale possiamo spostarle insieme; dopo il primo consumo o
// salto, cambiare data riassegnerebbe silenziosamente quei fatti a un altro giorno.
export function hasMealHistory() {
  return Object.keys(state.mealConsumption || {}).length > 0
    || Object.keys(state.mealSkips || {}).length > 0
    || (state.leftovers || []).length > 0
    || Object.keys(state.thawDone || {}).length > 0
    || Object.keys(state.prepDone || {}).length > 0;
}

export function configurePlan(startISO, cycleWeek = state.settings.planCycleStartWeek || 1) {
  if (!startISO || !/^\d{4}-\d{2}-\d{2}$/.test(startISO) || addDays(startISO, 0) !== startISO) {
    return { ok: false, code: 'date', reason: 'Data non valida.' };
  }
  const week = Math.round(+cycleWeek || 0);
  if (week < 1 || week > 4) return { ok: false, code: 'week', reason: 'La settimana deve essere compresa tra 1 e 4.' };
  const offsetToday = daysBetween(startISO, todayISO());
  if (offsetToday < 0) return { ok: false, code: 'future-start', reason: 'Il piano non può iniziare in una data futura.' };
  if (offsetToday > 27) return { ok: false, code: 'expired-start', reason: 'La data iniziale deve rientrare negli ultimi 28 giorni.' };

  const currentWeek = Math.min(4, Math.max(1, Math.round(+state.settings.planCycleStartWeek || 1)));
  const weekChanged = week !== currentWeek;
  const changed = startISO !== state.settings.planStartDate || week !== currentWeek;
  if (changed && hasMealHistory()) {
    return {
      ok: false,
      code: 'history',
      reason: 'Data e settimana sono bloccate dopo il primo pasto registrato. Annulla prima lo storico oppure avvia un nuovo ciclo.',
    };
  }

  let shoppingWeeks = [];
  if (weekChanged && Array.isArray(state.plan) && state.plan.length === 28) {
    restoreAutoPlanBaseline(0, state.plan.length - 1, new Date(), true);
    const weekShift = (week - currentWeek + 4) % 4;
    const dayShift = weekShift * 7;
    state.plan = [...state.plan.slice(dayShift), ...state.plan.slice(0, dayShift)];
    state.plan.forEach((day, idx) => {
      day.day = idx + 1;
      day.week = Math.floor(idx / 7) + 1;
    });
    shoppingWeeks = invalidateShoppingPlan([1, 2, 3, 4]);
  }
  state.settings.planStartDate = startISO;
  state.settings.planCycleStartWeek = week;
  const repair = changed ? rebalanceMealVariety(0) : { swaps: 0, changes: [], remaining: 0 };
  return { ok: true, changed, startISO, cycleWeek: week, repair, shoppingWeeks };
}

// Compatibilità con i vecchi call site: ora passa comunque dalla guardia atomica.
export function setPlanStart(iso) {
  return configurePlan(iso, state.settings.planCycleStartWeek || 1).ok;
}

export function cycleWeekForOperational(operationalWeek) {
  return ((state.settings.planCycleStartWeek || 1) + operationalWeek - 2) % 4 + 1;
}

// Quando cambia il fabbisogno, gli acquisti già fatti restano intatti in dispensa
// e nel purchaseLog. Si azzera soltanto il vecchio stato della checklist, che non
// può certificare anche il nuovo piano, e si riapre la verifica del giro di spesa.
export function invalidateShoppingPlan(weeks) {
  const touched = [];
  for (const week0 of new Set(weeks || [])) {
    const week = Math.round(+week0 || 0);
    if (week < 1 || week > 4) continue;
    let changed = false;
    // Prima di eliminare la vecchia checklist, salva nel ledger i metadati che
    // nelle prime v15 vivevano soltanto in status/packOverrides. Dopo questo
    // punto un cambio catalogo non potra piu reinterpretare l'acquisto.
    for (const [key, status] of Object.entries(state.shoppingStatus?.[week] || {})) {
      if (status === 'bought' && key.startsWith('p:')) freezeLegacyPurchaseLine(week, key, key.slice(2));
    }
    for (const bucket of [state.shoppingStatus?.[week], state.packOverrides?.[week]]) {
      if (!bucket) continue;
      for (const key of Object.keys(bucket)) {
        if (!key.startsWith('p:')) continue;
        delete bucket[key];
        changed = true;
      }
    }
    let trip = state.shoppingTrips?.[week];
    // La conferma del pagamento e la validita della copertura sono due fatti
    // diversi. Un nuovo piano richiede una riverifica, ma non puo cancellare
    // data o importo di una spesa gia effettuata.
    if (trip?.confirmedAt) changed = true;
    if (changed) {
      if (!state.shoppingTrips) state.shoppingTrips = {};
      if (!trip) {
        const date = weekStartISO(week);
        trip = state.shoppingTrips[week] = {
          date,
          nextDate: addDays(date, state.settings.shopCadenceDays || 7),
        };
      }
      trip.needsRecheck = true;
      trip.coverageCheckedAt = null;
    }
    if (changed) touched.push(week);
  }
  return touched;
}

// --- pasti ------------------------------------------------------------------
export function mealRecipe(dayIdx, slot, person) {
  const m = state.plan[dayIdx]?.meals?.[slot]?.[person];
  return m ? state.recipes[m.recipe] || null : null;
}

export function mealDisplayName(dayIdx, slot, person) {
  const meal = state.plan[dayIdx]?.meals?.[slot]?.[person];
  const r = mealRecipe(dayIdx, slot, person);
  return meal?.nameOverride || r?.nameOverride || r?.name || '—';
}

function recipeUsageCount(recipeId) {
  let count = 0;
  for (const day of state.plan) {
    for (const slot of MEAL_SLOTS) {
      for (const person of ['f', 'e']) {
        if (day?.meals?.[slot]?.[person]?.recipe === recipeId) count++;
      }
    }
  }
  return count;
}

// Rinomina il pasto senza toccare ingredienti, quantità o fabbisogno.
export function renameMeal(dayIdx, slot, person, newName) {
  const trimmed = String(newName || '').trim();
  if (!trimmed) return { ok: false, reason: 'Il nome non può essere vuoto.' };

  const meal = state.plan[dayIdx]?.meals?.[slot]?.[person];
  if (!meal?.recipe) return { ok: false, reason: 'Nessun pasto da rinominare.' };

  const recipe = state.recipes[meal.recipe];
  if (!recipe) return { ok: false, reason: 'Ricetta non trovata.' };

  const currentName = meal.nameOverride || recipe.nameOverride || recipe.name;
  if (trimmed === currentName) return { ok: true };
  meal.nameOverride = trimmed;
  return { ok: true };
}

function scaledRecipeIngredients(recipe, slot, person) {
  if (!recipe) return {};
  const out = {};
  for (const [pid, q] of Object.entries(recipeIngredientTotals(recipe))) out[pid] = Math.round(q);
  return out;
}

// Ingredienti di un pasto con scala kcal applicata: {pid: qty}
export function mealIngredients(dayIdx, slot, person) {
  const meal = state.plan[dayIdx]?.meals?.[slot]?.[person];
  if (meal?.servedIngredients && typeof meal.servedIngredients === 'object') return { ...meal.servedIngredients };
  const r = mealRecipe(dayIdx, slot, person);
  return scaledRecipeIngredients(r, slot, person);
}

export function mealKcal(dayIdx, slot, person) {
  return Math.round(mealNutrition(dayIdx, slot, person).kcal);
}

// Valori nutrizionali e costo del pasto come viene effettivamente servito,
// cioè con le porzioni già riscalate dalle kcal extra impostate.
export function mealNutrition(dayIdx, slot, person) {
  const r = mealRecipe(dayIdx, slot, person);
  if (!r) return { kcal: 0, protein: 0, carbs: 0, fiber: 0, satFat: 0, cost: 0 };
  const meal = state.plan[dayIdx]?.meals?.[slot]?.[person];
  if (meal?.servedIngredients) return recipeNutrition({ ingredients: meal.servedIngredients }, 1);
  return recipeNutrition(r, 1);
}

// Momento reale del pasto. Lo storico si può sempre ricostruire; oggi lasciamo
// una tolleranza di 30 minuti, ma un pasto serale o di domani non può risultare
// già consumato. La guardia vive nel motore ed è quindi valida in ogni schermata.
export function mealMoment(dayIdx, slot) {
  if (!Number.isInteger(+dayIdx) || dayIdx < 0 || dayIdx >= state.plan.length || SLOT_HOURS[slot] === undefined) return null;
  const hour = SLOT_HOURS[slot];
  const d = new Date(isoForDay(+dayIdx) + 'T00:00:00');
  d.setHours(Math.floor(hour), Math.round((hour % 1) * 60), 0, 0);
  return d;
}

export function mealTiming(dayIdx, slot, now = new Date()) {
  const scheduledAt = mealMoment(+dayIdx, slot);
  if (!scheduledAt) return { allowed: false, code: 'invalid', reason: 'Pasto non valido.' };
  const nowISO = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const mealISO = isoForDay(+dayIdx);
  if (mealISO < nowISO) return { allowed: true, historical: true, scheduledAt };
  if (mealISO > nowISO) {
    return { allowed: false, code: 'future', reason: 'Non puoi confermare un pasto di un giorno futuro.', scheduledAt };
  }
  const availableAt = new Date(scheduledAt.getTime() - 30 * 60 * 1000);
  if (now < availableAt) {
    const time = availableAt.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    return { allowed: false, code: 'too-early', reason: `Potrai confermarlo dalle ${time}.`, scheduledAt, availableAt };
  }
  return { allowed: true, historical: false, scheduledAt, availableAt };
}

// Ingredienti che caratterizzano davvero un pranzo o una cena. Olio, spezie,
// pane e contorni generici non bloccano la rotazione; proteine, legumi e verdure
// riconoscibili invece non possono ricomparire nel pasto principale successivo
// dello stesso giorno né il giorno seguente.
const VARIETY_PROTEIN_IDS = new Set([
  'chicken', 'turkey', 'tuna', 'mackerel', 'sardines', 'salmon',
  'chickpeas', 'lentils', 'beans',
]);
const VARIETY_VEGETABLE_IDS = new Set(['peppers', 'eggplant', 'broccoli', 'cauliflower', 'zucchini']);
const MAIN_SLOTS = ['lunch', 'dinner'];

const FOOD_SEMANTIC_RULES = [
  ['chicken', /pollo|chicken/i], ['turkey', /tacchin|turkey/i], ['eggs', /\buov|\begg/i],
  ['tuna', /tonno|tuna/i], ['mackerel', /sgombr|mackerel/i], ['sardines', /sardin/i], ['salmon', /salmon/i],
  ['chickpeas', /cec[ih]|chickpea/i], ['lentils', /lenticch|lentil/i], ['beans', /fagiol|bean/i],
  ['peppers', /peperon|pepper/i], ['eggplant', /melanz|eggplant/i], ['broccoli', /broccol/i],
  ['cauliflower', /cavolfior|cauliflower/i], ['zucchini', /zucchin|courgett/i],
];

// Collega anche un alimento creato manualmente alle regole condivise usando
// nome/categoria. Se non esiste un equivalente noto, proteine e verdure manuali
// mantengono comunque il proprio pid come marcatore anti-ripetizione.
export function foodSemanticId(pid) {
  if (pid === 'eggs' || VARIETY_PROTEIN_IDS.has(pid) || VARIETY_VEGETABLE_IDS.has(pid)) return pid;
  const p = product(pid);
  if (!p) return null;
  const text = `${p.name || ''} ${p.category || ''}`;
  const known = FOOD_SEMANTIC_RULES.find(([, re]) => re.test(text));
  if (known) return known[0];
  if (/carne|pesce|legum|protein|verdura/i.test(p.category || '')) return pid;
  return null;
}

export function mainMealIngredients(recipe) {
  if (!recipe) return [];
  return Object.entries(recipeIngredientTotals(recipe))
    .map(([pid, qty]) => ({ pid, qty: +qty, semantic: foodSemanticId(pid), p: product(pid) }))
    .filter(x => {
      if (!x.semantic) return false;
      if (x.semantic === 'eggs') return x.qty >= 1;
      if (VARIETY_PROTEIN_IDS.has(x.semantic) || /carne|pesce|legum|protein/i.test(x.p?.category || '')) return x.qty >= 50;
      if (VARIETY_VEGETABLE_IDS.has(x.semantic) || /verdura/i.test(x.p?.category || '')) return x.qty >= 150;
      return false;
    })
    .map(x => x.semantic);
}

function semanticIngredientName(recipe, semantic) {
  const actualPid = Object.keys(recipeIngredientTotals(recipe)).find(pid => foodSemanticId(pid) === semantic);
  return product(actualPid)?.name || product(semantic)?.name || semantic;
}

function varietyContextRecipe(dayIdx, slot, person, now = new Date()) {
  if (dayIdx < 0 || isSkipped(dayIdx, slot, person)) return null;
  const moment = mealMoment(dayIdx, slot);
  // Nel passato contano solo fatti confermati: un vecchio pasto rimasto pending
  // non è una prova di ciò che è stato davvero mangiato.
  if (moment && moment <= now) return isConsumed(dayIdx, slot, person) ? mealRecipe(dayIdx, slot, person) : null;
  return mealRecipe(dayIdx, slot, person);
}

export function mealVarietyConflict(dayIdx, slot, person, recipeOrId, ignore = null, now = new Date()) {
  if (!MAIN_SLOTS.includes(slot)) return null;
  const moment = mealMoment(dayIdx, slot);
  // Una correzione storica è un fatto: non si blocca, si adatta il futuro.
  if (moment && moment <= now) return null;
  const candidate = typeof recipeOrId === 'string' ? state.recipes[recipeOrId] : recipeOrId;
  const main = new Set(mainMealIngredients(candidate));
  if (!main.size) return null;

  const contexts = [];
  if (dayIdx > 0) for (const s of MAIN_SLOTS) contexts.push({ dayIdx: dayIdx - 1, slot: s });
  if (slot === 'dinner') contexts.push({ dayIdx, slot: 'lunch' });
  for (const ctx of contexts) {
    if (ignore && ctx.dayIdx === ignore.dayIdx && ctx.slot === ignore.slot) continue;
    const other = varietyContextRecipe(ctx.dayIdx, ctx.slot, person, now);
    const repeated = mainMealIngredients(other).filter(pid => main.has(pid));
    if (!repeated.length) continue;
    return {
      dayIdx: ctx.dayIdx,
      slot: ctx.slot,
      recipe: other,
      products: repeated.map(pid => semanticIngredientName(candidate, pid)),
    };
  }
  return null;
}

function missingRatio(dayIdx, slot, person, recipeId) {
  const oldId = state.plan[dayIdx].meals[slot][person].recipe;
  state.plan[dayIdx].meals[slot][person].recipe = recipeId;
  const check = mealAvailability(dayIdx, slot, person);
  state.plan[dayIdx].meals[slot][person].recipe = oldId;
  return check.missing.reduce((sum, m) => sum + (m.need > 0 ? m.missing / m.need : 0), 0);
}

function forwardVarietyOverlap(dayIdx, slot, person, recipe, now = new Date()) {
  const main = new Set(mainMealIngredients(recipe));
  if (!main.size) return 0;
  const contexts = [];
  if (slot === 'lunch') contexts.push({ dayIdx, slot: 'dinner' });
  if (dayIdx < state.plan.length - 1) for (const nextSlot of MAIN_SLOTS) contexts.push({ dayIdx: dayIdx + 1, slot: nextSlot });
  let count = 0;
  for (const ctx of contexts) {
    const other = varietyContextRecipe(ctx.dayIdx, ctx.slot, person, now);
    for (const pid of mainMealIngredients(other)) if (main.has(pid)) count++;
  }
  return count;
}

function autoPlanKey(dayIdx, slot, person) { return `${dayIdx}:${slot}:${person}`; }

function restoreAutoPlanBaseline(fromDayIdx = 0, toDayIdx = state.plan.length - 1, now = new Date(), forceAll = false) {
  if (!state.autoPlanBaseline) state.autoPlanBaseline = {};
  for (const [key, recipeId] of Object.entries(state.autoPlanBaseline)) {
    const [dayRaw, slot, person] = key.split(':');
    const dayIdx = +dayRaw;
    const meal = state.plan[dayIdx]?.meals?.[slot]?.[person];
    if (!meal || !state.recipes[recipeId]) { delete state.autoPlanBaseline[key]; continue; }
    const moment = mealMoment(dayIdx, slot);
    const inWindow = dayIdx >= fromDayIdx && dayIdx <= toDayIdx;
    const restorable = forceAll || (inWindow && isPending(dayIdx, slot, person) && moment && moment > now);
    if (restorable) {
      meal.recipe = recipeId;
      delete state.autoPlanBaseline[key];
    } else if (!isPending(dayIdx, slot, person) || !moment || moment <= now) {
      // È ormai un fatto o uno slot trascorso: la ricetta mostrata diventa definitiva.
      delete state.autoPlanBaseline[key];
    }
  }
}

// Ripara solo i singoli pasti che devono ancora avvenire. Lo storico e gli slot
// già trascorsi oggi non vengono mai riordinati; la prima ricetta compatibile è
// scelta privilegiando ciò che la dispensa può davvero coprire.
export function rebalanceMealVariety(fromDayIdx = todayDayIndex(), now = new Date()) {
  const startDay = Math.max(0, fromDayIdx);
  // La regola riguarda il pasto/giorno successivo: ricalcolare oltre due giorni
  // trasformerebbe una singola conferma in un rimescolamento dell'intero mese.
  const endDay = Math.min(state.plan.length - 1, startDay + 1);
  const before = new Map();
  for (let dayIdx = startDay; dayIdx <= endDay; dayIdx++) for (const slot of MAIN_SLOTS) {
    for (const person of ['f', 'e']) before.set(autoPlanKey(dayIdx, slot, person), state.plan[dayIdx].meals[slot][person].recipe);
  }
  restoreAutoPlanBaseline(startDay, endDay, now);

  const usage = {};
  for (const day of state.plan) for (const slot of MAIN_SLOTS) for (const person of ['f', 'e']) {
    const rid = day.meals[slot][person].recipe;
    usage[person + ':' + rid] = (usage[person + ':' + rid] || 0) + 1;
  }

  for (let dayIdx = startDay; dayIdx <= endDay; dayIdx++) {
    for (const slot of MAIN_SLOTS) {
      const moment = mealMoment(dayIdx, slot);
      if (!moment || moment <= now) continue;
      for (const person of ['f', 'e']) {
        if (!isPending(dayIdx, slot, person)) continue;
        const currentId = state.plan[dayIdx].meals[slot][person].recipe;
        if (!mealVarietyConflict(dayIdx, slot, person, currentId, null, now)) continue;
        const candidates = Object.entries(state.recipes)
          .filter(([id, recipe]) => id !== currentId
            && recipe.cat === 'Pranzo/Cena' && recipe.profile === person
            && !mealVarietyConflict(dayIdx, slot, person, recipe, null, now))
          .map(([id, recipe]) => ({
            id, recipe,
            forward: forwardVarietyOverlap(dayIdx, slot, person, recipe, now),
            missing: missingRatio(dayIdx, slot, person, id),
            usage: usage[person + ':' + id] || 0,
          }))
          .sort((a, b) => a.forward - b.forward || a.missing - b.missing || a.usage - b.usage || a.recipe.name.localeCompare(b.recipe.name));
        if (!candidates.length) continue;
        const chosen = candidates[0];
        const key = autoPlanKey(dayIdx, slot, person);
        if (!state.autoPlanBaseline[key]) state.autoPlanBaseline[key] = currentId;
        state.plan[dayIdx].meals[slot][person].recipe = chosen.id;
        usage[person + ':' + currentId] = Math.max(0, (usage[person + ':' + currentId] || 1) - 1);
        usage[person + ':' + chosen.id] = (usage[person + ':' + chosen.id] || 0) + 1;
      }
    }
  }

  let remaining = 0;
  for (let dayIdx = startDay; dayIdx <= endDay; dayIdx++) for (const slot of MAIN_SLOTS) {
    const moment = mealMoment(dayIdx, slot);
    if (!moment || moment <= now) continue;
    for (const person of ['f', 'e']) if (isPending(dayIdx, slot, person)
      && mealVarietyConflict(dayIdx, slot, person, mealRecipe(dayIdx, slot, person), null, now)) remaining++;
  }
  const changes = [];
  for (const [key, oldId] of before) {
    const [dayRaw, slot, person] = key.split(':');
    const dayIdx = +dayRaw;
    const newId = state.plan[dayIdx]?.meals?.[slot]?.[person]?.recipe;
    if (newId && newId !== oldId) changes.push({ dayIdx, slot, person, from: oldId, to: newId });
  }
  if (changes.length) invalidateShoppingPlan(changes.map(c => weekOfDay(c.dayIdx)));
  return { swaps: changes.length, changes, remaining };
}

// Ricalcolo materiale del piano. Lo stock viene assegnato una sola volta, in ordine
// cronologico e con scelta congiunta dei due profili: nessun grammo viene promesso a
// due pasti diversi. I contorni condivisi (es. insalata) possono essere ripartiti.
const FLEXIBLE_SHARED_PRODUCTS = new Set(['salad']);

function comparableFoodName(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

function refreshAutomaticPantrySubstitutions(week) {
  if (!state.autoPantrySubstitutions) state.autoPantrySubstitutions = {};
  if (!state.substitutions[week]) state.substitutions[week] = {};
  const previous = state.autoPantrySubstitutions[week] || {};
  for (const [from, to] of Object.entries(previous)) if (state.substitutions[week][from] === to) delete state.substitutions[week][from];
  const inferred = {};
  const manual = state.products.filter(p => p.manual && !p.archived && (state.pantry[p.id] || 0) > 0);
  for (const base of state.products.filter(p => !p.manual && !p.archived && (state.pantry[p.id] || 0) <= 0)) {
    if (state.substitutions[week][base.id]) continue;
    const baseSemantic = foodSemanticId(base.id);
    const baseName = comparableFoodName(base.name);
    const match = manual.find(p => {
      const manualName = comparableFoodName(p.name);
      return p.unit === base.unit && (
      (baseSemantic && foodSemanticId(p.id) === baseSemantic)
      || (baseName.length >= 4 && manualName.length >= 4 && (manualName.includes(baseName) || baseName.includes(manualName)))
      );
    });
    if (!match) continue;
    state.substitutions[week][base.id] = match.id;
    inferred[base.id] = match.id;
  }
  state.autoPantrySubstitutions[week] = inferred;
  return JSON.stringify(previous) === JSON.stringify(inferred) ? 0 : Math.max(1, Object.keys(inferred).length);
}

function stockRequest(recipe, slot, person, week) {
  const original = scaledRecipeIngredients(recipe, slot, person);
  const effective = {};
  for (const [pid0, qty] of Object.entries(original)) {
    const pid = effectivePid(pid0, week);
    effective[pid] = (effective[pid] || 0) + qty;
  }
  return { original, effective };
}

function candidateRecipes(dayIdx, slot, person, now) {
  const current = mealRecipe(dayIdx, slot, person);
  if (!current) return [];
  const currentId = state.plan[dayIdx].meals[slot][person].recipe;
  const targetKcal = recipeNutrition(current, 1).kcal;
  return Object.entries(state.recipes)
    .filter(([, recipe]) => recipe.cat === current.cat && recipe.profile === person
      && !mealVarietyConflict(dayIdx, slot, person, recipe, null, now))
    .map(([id, recipe]) => ({ id, recipe, kcalGap: Math.abs(recipeNutrition(recipe, 1).kcal - targetKcal) }))
    .sort((a, b) => (a.id === currentId ? -1 : b.id === currentId ? 1 : 0)
      || a.kcalGap - b.kcalGap || a.recipe.name.localeCompare(b.recipe.name))
    .slice(0, 24);
}

function exactPairChoice(dayIdx, slot, people, stock, now) {
  const week = weekOfDay(dayIdx);
  const lists = people.map(person => candidateRecipes(dayIdx, slot, person, now));
  if (lists.some(list => !list.length)) return null;
  let best = null;
  const visit = (idx, picked) => {
    if (idx < lists.length) {
      for (const candidate of lists[idx]) visit(idx + 1, [...picked, candidate]);
      return;
    }
    const total = {};
    const requests = picked.map((candidate, i) => stockRequest(candidate.recipe, slot, people[i], week));
    for (const request of requests) for (const [pid, qty] of Object.entries(request.effective)) total[pid] = (total[pid] || 0) + qty;
    if (Object.entries(total).some(([pid, qty]) => (stock[pid] || 0) < qty)) return;
    const changes = picked.reduce((n, candidate, i) => n + (candidate.id !== state.plan[dayIdx].meals[slot][people[i]].recipe ? 1 : 0), 0);
    const score = changes * 100000 + picked.reduce((n, candidate) => n + candidate.kcalGap, 0);
    if (!best || score < best.score) best = { picked, requests, total, score };
  };
  visit(0, []);
  return best;
}

function fairCurrentChoice(dayIdx, slot, people, stock) {
  if (people.length !== 2) return null;
  const week = weekOfDay(dayIdx);
  const picked = people.map(person => ({
    id: state.plan[dayIdx].meals[slot][person].recipe,
    recipe: mealRecipe(dayIdx, slot, person),
  }));
  if (picked.some(x => !x.recipe)) return null;
  const requests = picked.map((x, i) => stockRequest(x.recipe, slot, people[i], week));
  const totals = {};
  for (const request of requests) for (const [pid, qty] of Object.entries(request.effective)) totals[pid] = (totals[pid] || 0) + qty;
  const served = requests.map(r => ({ ...r.original }));
  for (const [pid, need] of Object.entries(totals)) {
    const have = Math.max(0, stock[pid] || 0);
    if (have >= need) continue;
    const contributors = [];
    for (let i = 0; i < requests.length; i++) {
      for (const [pid0, qty] of Object.entries(requests[i].original)) {
        if (effectivePid(pid0, week) === pid && qty > 0) contributors.push({ i, pid0, qty });
      }
    }
    if (!(have > 0) || contributors.some(x => !FLEXIBLE_SHARED_PRODUCTS.has(x.pid0))) return null;
    const wanted = people.map((_, i) => contributors.filter(x => x.i === i).reduce((s, x) => s + x.qty, 0));
    let left = Math.round(have);
    const assigned = [0, 0];
    while (left > 0 && (assigned[0] < wanted[0] || assigned[1] < wanted[1])) {
      const i = assigned[0] <= assigned[1] ? (assigned[0] < wanted[0] ? 0 : 1) : (assigned[1] < wanted[1] ? 1 : 0);
      assigned[i]++; left--;
    }
    for (let i = 0; i < 2; i++) {
      let remaining = assigned[i];
      const own = contributors.filter(x => x.i === i);
      for (let j = 0; j < own.length; j++) {
        const qty = j === own.length - 1 ? remaining : Math.min(remaining, Math.round(assigned[i] * own[j].qty / Math.max(1, wanted[i])));
        served[i][own[j].pid0] = qty;
        remaining -= qty;
      }
    }
  }
  const total = {};
  for (let i = 0; i < served.length; i++) for (const [pid0, qty] of Object.entries(served[i])) {
    const pid = effectivePid(pid0, week);
    total[pid] = (total[pid] || 0) + qty;
  }
  return { picked, requests: served.map((original, i) => ({ original, effective: stockRequest({ ingredients: original }, slot, people[i], week).effective })), total, score: 0 };
}

function stockMissingForCurrent(dayIdx, slot, person, stock) {
  const req = stockRequest(mealRecipe(dayIdx, slot, person), slot, person, weekOfDay(dayIdx)).effective;
  return Object.entries(req).filter(([pid, qty]) => (stock[pid] || 0) < qty).map(([pid, qty]) => ({
    pid, name: product(pid)?.name || pid, need: qty, have: Math.max(0, stock[pid] || 0), missing: Math.max(0, qty - (stock[pid] || 0)),
  }));
}

export function reconcilePlanToPantry(fromDayIdx = todayDayIndex(), now = new Date()) {
  const startDay = Math.max(0, fromDayIdx);
  const week = weekOfDay(startDay);
  const trip = shoppingTrip(week);
  const hasStock = Object.values(state.pantry || {}).some(qty => +qty > 0);
  const hasPurchases = (state.purchaseLog || []).some(line => +line.week === week && (line.totalCents > 0 || line.cost > 0));
  if (!trip.confirmed && !hasStock && !hasPurchases) return { changed: false, changes: [], blocked: [], startDay, endDay: startDay };
  const inferredSubstitutions = refreshAutomaticPantrySubstitutions(week);
  const endDay = Math.min(state.plan.length - 1, trip.confirmed ? week * 7 - 1 : startDay + 1);
  if (!state.stockPlanBaseline || typeof state.stockPlanBaseline !== 'object') state.stockPlanBaseline = {};

  for (const [key, recipeId] of Object.entries(state.stockPlanBaseline)) {
    const [dayRaw, slot, person] = key.split(':');
    const dayIdx = +dayRaw;
    const meal = state.plan[dayIdx]?.meals?.[slot]?.[person];
    if (meal && dayIdx >= startDay && dayIdx <= endDay && isPending(dayIdx, slot, person) && state.recipes[recipeId]) meal.recipe = recipeId;
    if (dayIdx >= startDay && dayIdx <= endDay) delete state.stockPlanBaseline[key];
  }
  for (let dayIdx = startDay; dayIdx <= endDay; dayIdx++) for (const slot of MEAL_SLOTS) for (const person of ['f', 'e']) {
    const meal = state.plan[dayIdx]?.meals?.[slot]?.[person];
    if (meal && isPending(dayIdx, slot, person)) { delete meal.servedIngredients; delete meal.stockBlocked; }
  }

  const stock = Object.fromEntries(state.products.map(p => [p.id, Math.max(0, Math.round(state.pantry[p.id] || 0))]));
  const changes = [];
  const blocked = [];
  for (let dayIdx = startDay; dayIdx <= endDay; dayIdx++) for (const slot of MEAL_SLOTS) {
    const moment = mealMoment(dayIdx, slot);
    if (!moment || moment <= now) continue;
    const people = ['f', 'e'].filter(person => isPending(dayIdx, slot, person));
    if (!people.length) continue;
    const choice = exactPairChoice(dayIdx, slot, people, stock, now) || fairCurrentChoice(dayIdx, slot, people, stock);
    if (!choice) {
      for (const person of people) {
        const meal = state.plan[dayIdx].meals[slot][person];
        const missing = stockMissingForCurrent(dayIdx, slot, person, stock);
        meal.stockBlocked = { missing };
        blocked.push({ dayIdx, slot, person, missing });
      }
      continue;
    }
    for (let i = 0; i < people.length; i++) {
      const person = people[i];
      const meal = state.plan[dayIdx].meals[slot][person];
      const key = autoPlanKey(dayIdx, slot, person);
      const nextId = choice.picked[i].id;
      const served = choice.requests[i].original;
      const base = scaledRecipeIngredients(choice.picked[i].recipe, slot, person);
      const adjusted = JSON.stringify(served) !== JSON.stringify(base);
      if (nextId !== meal.recipe || adjusted) {
        if (!state.stockPlanBaseline[key]) state.stockPlanBaseline[key] = meal.recipe;
        const from = meal.recipe;
        meal.recipe = nextId;
        if (adjusted) meal.servedIngredients = served;
        changes.push({ dayIdx, slot, person, from, to: nextId, adjusted });
      }
    }
    for (const [pid, qty] of Object.entries(choice.total)) stock[pid] = Math.max(0, (stock[pid] || 0) - qty);
  }
  if (changes.length || blocked.length || inferredSubstitutions) invalidateShoppingPlan([week]);
  return { changed: changes.length > 0 || inferredSubstitutions > 0, changes, blocked, inferredSubstitutions, startDay, endDay };
}

// --- fabbisogno settimanale -------------------------------------------------
// Ritorna il fabbisogno dei pasti ancora in gioco della settimana: esclude sia quelli
// già consumati sia quelli saltati (mangiati fuori), che non toccano la dispensa.
function weekNeedBounds(week) {
  const weekStart = weekStartISO(week);
  const weekEnd = addDays(weekStart, 7);
  const trip = shoppingTrip(week);
  const today = todayISO();
  const active = today >= trip.date && today < trip.nextDate && today >= weekStart && today < weekEnd;
  const fromISO = active ? today : weekStart;
  const toISO = active ? (trip.nextDate < weekEnd ? trip.nextDate : weekEnd) : weekEnd;
  return {
    fromISO,
    toISO,
    fromDay: Math.max(0, dayIndexForISO(fromISO)),
    toDay: Math.min(28, dayIndexForISO(toISO)),
  };
}

export function weekNeeds(week) {
  const needs = {};
  const bounds = weekNeedBounds(week);
  const days = Math.max(0, bounds.toDay - bounds.fromDay);
  // Acqua: 2 L per persona al giorno, indipendente dai pasti saltati.
  needs.water = Math.max(0, Math.round((state.settings.dailyWaterMl || 2000) * 2 * days));
  for (let d = bounds.fromDay; d < bounds.toDay; d++) {
    for (const slot of MEAL_SLOTS) {
      for (const person of ['f', 'e']) {
        if (!isPending(d, slot, person)) continue;
        const ing = mealIngredients(d, slot, person);
        for (const [pid, q] of Object.entries(ing)) needs[pid] = (needs[pid] || 0) + q;
      }
    }
  }
  return needs;
}

// Sostituzioni attive per la settimana: {origPid: newPid}
export function weekSubs(week) { return state.substitutions[week] || {}; }

// Mappa un pid al prodotto effettivamente da comprare (tiene conto delle sostituzioni).
export function effectivePid(pid, week) { return weekSubs(week)[pid] || pid; }

// --- copertura pasti --------------------------------------------------------
// Allocazione sequenziale nella settimana: ogni pasto consuma lo stock residuo.
// Restituisce {key: {status, missing:[{pid,name,need,have}]}} e lo stock finale teorico senza nuovi acquisti.
export function weekCoverage(week) {
  const stock = {};
  for (const p of state.products) stock[p.id] = state.pantry[p.id] || 0;
  const coverage = {};
  for (let d = (week - 1) * 7; d < week * 7; d++) {
    for (const slot of MEAL_SLOTS) {
      for (const person of ['f', 'e']) {
        const key = mealKey(d, slot, person);
        if (!isPending(d, slot, person)) continue;
        const blocked = state.plan[d]?.meals?.[slot]?.[person]?.stockBlocked;
        if (blocked) {
          coverage[key] = { status: 'missing', missing: blocked.missing || [] };
          continue;
        }
        const ing = mealIngredients(d, slot, person);
        const required = {};
        for (const [pid0, q] of Object.entries(ing)) {
          const pid = effectivePid(pid0, week);
          required[pid] = (required[pid] || 0) + q;
        }
        const missing = [];
        for (const [pid, q] of Object.entries(required)) {
          const have = stock[pid] || 0;
          if (have < q) missing.push({ pid, name: product(pid)?.name || pid, need: q, have: Math.max(0, have) });
          stock[pid] = Math.max(0, have - q);
        }
        coverage[key] = { status: missing.length === 0 ? 'ok' : 'missing', missing };
      }
    }
  }
  return { coverage, endStockNoBuy: stock };
}

// --- formato e prezzo reali della riga --------------------------------------
// Il denaro viene sempre contato in centesimi. `shoppingStatus` descrive soltanto
// la checklist corrente; lo storico pagato vive in `purchaseLog` e non dipende
// piu dal fatto che una riga sia ancora necessaria nel piano di oggi.
function moneyCents(value) {
  const n = +value;
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

function centsMoney(value) { return Math.round(+value || 0) / 100; }
function lineTotalCents(packs, price) { return Math.round((+packs || 0) * moneyCents(price)); }
function storedNumber(value) { return value !== null && value !== undefined && value !== '' && Number.isFinite(+value); }

function purchaseLineCents(line) {
  return storedNumber(line?.totalCents) ? Math.round(+line.totalCents) : moneyCents(line?.cost);
}

function purchaseId(prefix = 'buy') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function foodPurchaseLines(week) {
  return (state.purchaseLog || []).filter(line => +line.week === +week && line.category !== 'household');
}

function legacyBoughtCandidates(week, pid) {
  const status = state.shoppingStatus?.[week] || {};
  const candidates = [];
  const planKey = `p:${pid}`;
  if (status[planKey] === 'bought') candidates.push({
    key: planKey,
    packs: legacyPacksForRow(week, planKey),
    override: state.rowOverrides?.[week]?.[planKey] || {},
  });
  for (const manual of state.manualPurchases || []) {
    if (+manual.week !== +week || manual.pid !== pid) continue;
    const key = `m:${manual.id}`;
    if (status[key] !== 'bought' && manual.status !== 'bought') continue;
    candidates.push({
      key,
      packs: +manual.packs > 0 ? +manual.packs : null,
      override: state.rowOverrides?.[week]?.[key] || {},
    });
  }
  return candidates;
}

function exactLegacyMatch(candidate, line) {
  let constrained = false;
  if (candidate.packs > 0 && +line.packs > 0) {
    constrained = true;
    if (Math.abs(+line.packs - candidate.packs) > 1e-9) return false;
  }
  if (candidate.packs > 0 && +candidate.override.packQty > 0) {
    constrained = true;
    if (Math.round(+line.qty || 0) !== Math.round(candidate.packs * +candidate.override.packQty)) return false;
  }
  if (candidate.packs > 0 && storedNumber(candidate.override.price)) {
    constrained = true;
    if (purchaseLineCents(line) !== lineTotalCents(candidate.packs, +candidate.override.price)) return false;
  }
  return constrained;
}

// Abbina in una sola passata tutte le vecchie righe dello stesso prodotto.
// Prima usa soltanto match realmente univoci; poi, se il numero residuo coincide,
// applica l'ordine storico piano -> manuali e l'ordine del purchaseLog. Se i
// conteggi non tornano, lascia i log intatti invece di indovinare.
function claimLegacyPurchaseLines(week, pid) {
  const lines = foodPurchaseLines(week);
  let legacy = lines.filter(line => !line.rowKey && line.pid === pid && !line.adjustmentOf && !line.reversedAt);
  let candidates = legacyBoughtCandidates(week, pid)
    .filter(candidate => !lines.some(line => line.rowKey === candidate.key && !line.adjustmentOf && !line.reversedAt));
  if (!legacy.length || !candidates.length) return;

  let progress = true;
  while (progress) {
    progress = false;
    const matchesByCandidate = new Map(candidates.map(candidate => [candidate.key, legacy.filter(line => exactLegacyMatch(candidate, line))]));
    for (const candidate of [...candidates]) {
      const matches = matchesByCandidate.get(candidate.key) || [];
      if (matches.length !== 1) continue;
      const line = matches[0];
      const claimedBy = candidates.filter(other => (matchesByCandidate.get(other.key) || []).includes(line));
      if (claimedBy.length !== 1) continue;
      upgradePurchaseIdentity(line, week, candidate.key);
      candidates = candidates.filter(item => item !== candidate);
      legacy = legacy.filter(item => item !== line);
      progress = true;
      break;
    }
  }

  if (candidates.length !== legacy.length) return;
  candidates.forEach((candidate, index) => upgradePurchaseIdentity(legacy[index], week, candidate.key));
}

function directPurchaseLine(week, key, pid, qty = null) {
  const lines = foodPurchaseLines(week);
  let direct = [...lines].reverse().find(line => line.rowKey === key
    && !line.adjustmentOf && !line.reversedAt && purchaseLineCents(line) >= 0);
  if (direct) return direct;
  claimLegacyPurchaseLines(week, pid);
  direct = [...lines].reverse().find(line => line.rowKey === key
    && !line.adjustmentOf && !line.reversedAt && purchaseLineCents(line) >= 0);
  return direct || null;
}

function boughtPurchaseMutationPreflight(week, key, pid) {
  if ((state.shoppingStatus?.[week] || {})[key] !== 'bought') return { ok: true, line: null };
  const line = directPurchaseLine(week, key, pid);
  if (line) return { ok: true, line };
  return {
    ok: false,
    code: 'legacy-ambiguous',
    reason: 'Lo storico di questo acquisto non identifica una riga univoca. Verifica il vecchio scontrino prima di modificarlo.',
  };
}

function upgradePurchaseIdentity(line, week, key) {
  if (!line) return null;
  if (!line.id) line.id = purchaseId('legacy');
  if (!line.rowKey) line.rowKey = key;
  if (!storedNumber(line.totalCents)) line.totalCents = purchaseLineCents(line);
  if (!line.category) line.category = 'food';
  if (!line.week) line.week = week;
  return line;
}

function legacyPacksForRow(week, key) {
  if (key.startsWith('m:')) {
    const manual = (state.manualPurchases || []).find(item => `m:${item.id}` === key && +item.week === +week);
    return +manual?.packs > 0 ? +manual.packs : null;
  }
  const packs = state.packOverrides?.[week]?.[key];
  return +packs > 0 ? +packs : null;
}

// Le entry create dalle prime versioni v15 avevano soltanto pid, qty e cost.
// Prima di consultare il catalogo corrente congeliamo il loro formato storico:
// qty/cost sono fatti autorevoli, mentre il numero di confezioni arriva dallo
// stato della vecchia checklist (packOverrides o acquisto manuale).
function freezeLegacyPurchaseLine(week, key, pid) {
  const lines = foodPurchaseLines(week);
  let line = [...lines].reverse().find(item => item.rowKey === key
    && !item.adjustmentOf && !item.reversedAt && purchaseLineCents(item) >= 0);
  const packsHint = legacyPacksForRow(week, key);
  const overridePackQty = +(state.rowOverrides?.[week]?.[key]?.packQty || 0);

  if (!line) {
    claimLegacyPurchaseLines(week, pid);
    line = [...lines].reverse().find(item => item.rowKey === key
      && !item.adjustmentOf && !item.reversedAt && purchaseLineCents(item) >= 0);
    if (!line) return null;
  }

  upgradePurchaseIdentity(line, week, key);
  const qty = Math.max(0, Math.round(+line.qty || 0));
  const totalCents = purchaseLineCents(line);
  let packs = +line.packs > 0 ? +line.packs : packsHint;
  let packQty = +line.packQty > 0 ? +line.packQty : null;
  if (!(packs > 0) && overridePackQty > 0 && qty > 0) packs = qty / overridePackQty;
  if (!(packs > 0)) packs = 1;
  if (!(packQty > 0) && qty > 0) packQty = qty / packs;
  if (!(packQty > 0) && overridePackQty > 0) packQty = overridePackQty;
  if (!(packQty > 0)) return line; // dati insufficienti: non inventare un formato dal catalogo

  line.qty = qty;
  line.packs = packs;
  line.packQty = packQty;
  line.totalCents = totalCents;
  line.cost = centsMoney(totalCents);
  if (!storedNumber(line.unitPriceCents)) line.unitPriceCents = Math.round(totalCents / packs);
  if (!line.tripId) line.tripId = purchaseTripId(week);
  if (!line.source) line.source = key.startsWith('m:') ? 'manual' : 'plan';
  if (!line.legacyFrozenAt) line.legacyFrozenAt = new Date().toISOString();
  return line;
}

function purchaseTripId(week) {
  const trip = state.shoppingTrips?.[week];
  const date = trip?.date || weekStartISO(week);
  return trip?.id || `trip_${date}_${week}`;
}

function recordPurchaseLine(week, key, row) {
  if (!state.purchaseLog) state.purchaseLog = [];
  const totalCents = lineTotalCents(row.packs, row.price);
  const trip = shoppingTrip(week);
  const line = {
    id: purchaseId(), rowKey: key, tripId: purchaseTripId(week),
    category: 'food', source: row.kind || 'plan',
    pid: row.pid, qty: Math.round(row.packs * row.packQty),
    packs: row.packs, packQty: row.packQty,
    unitPriceCents: moneyCents(row.price), totalCents,
    cost: centsMoney(totalCents), at: trip.date || todayISO(),
    createdAt: new Date().toISOString(), week,
  };
  state.purchaseLog.push(line);
  return line;
}

function updatePurchaseLine(week, key, row, packs, packQty, price, reason) {
  const oldQty = Math.round(row.packs * row.packQty);
  const line = upgradePurchaseIdentity(directPurchaseLine(week, key, row.pid, oldQty), week, key);
  if (!line) return null; // non inventiamo euro da una semplice quantita in dispensa
  if (!line.revisions) line.revisions = [];
  line.revisions.push({
    at: new Date().toISOString(), reason,
    qty: Math.round(+line.qty || 0), packs: +line.packs || 0,
    packQty: +line.packQty || 0, unitPriceCents: storedNumber(line.unitPriceCents) ? +line.unitPriceCents : null,
    totalCents: purchaseLineCents(line),
  });
  const totalCents = lineTotalCents(packs, price);
  line.qty = Math.round(packs * packQty);
  line.packs = packs;
  line.packQty = packQty;
  line.unitPriceCents = moneyCents(price);
  line.totalCents = totalCents;
  line.cost = centsMoney(totalCents);
  return line;
}

function reversePurchaseLine(week, key, row) {
  const qtyHint = Math.round(row.packs * row.packQty);
  const line = upgradePurchaseIdentity(directPurchaseLine(week, key, row.pid, qtyHint), week, key);
  if (!line) return { qty: qtyHint, line: null };
  const totalCents = purchaseLineCents(line);
  const qty = Math.round(+line.qty || qtyHint);
  line.reversedAt = new Date().toISOString();
  const adjustment = {
    id: purchaseId('adj'), rowKey: key, tripId: line.tripId || purchaseTripId(week),
    category: 'food', source: 'reversal', adjustmentOf: line.id,
    pid: row.pid, qty: -qty, packs: -(+line.packs || row.packs),
    packQty: +line.packQty || row.packQty,
    unitPriceCents: storedNumber(line.unitPriceCents) ? +line.unitPriceCents : moneyCents(row.price),
    totalCents: -totalCents, cost: centsMoney(-totalCents),
    at: todayISO(), createdAt: new Date().toISOString(), week,
  };
  state.purchaseLog.push(adjustment);
  return { qty, line: adjustment };
}

export function purchaseLedgerSummary(week) {
  const lines = foodPurchaseLines(week);
  const actualCents = lines.reduce((sum, line) => sum + purchaseLineCents(line), 0);
  return { lines, actualCents, actual: centsMoney(actualCents) };
}

export function foodBudgetStatus(projected, target = state.settings.budget, ceiling = state.settings.budgetMax || 100) {
  const targetCents = Math.max(0, moneyCents(target));
  const maxCents = Math.max(targetCents, moneyCents(ceiling));
  const projectedCents = moneyCents(projected);
  const band = projectedCents <= targetCents ? 'ok' : projectedCents <= maxCents ? 'warn' : 'danger';
  return {
    band,
    target: centsMoney(targetCents), max: centsMoney(maxCents), projected: centsMoney(projectedCents),
    overTarget: centsMoney(Math.max(0, projectedCents - targetCents)),
    overMax: centsMoney(Math.max(0, projectedCents - maxCents)),
    targetHeadroom: centsMoney(targetCents - projectedCents),
    maxHeadroom: centsMoney(maxCents - projectedCents),
  };
}

// Al supermercato la confezione trovata non coincide quasi mai con quella di listino
// (500 g invece di 1 kg, offerta a 1,19 invece di 1,49): l'override vale per la singola
// settimana e per la singola riga, il catalogo resta intatto.
export function rowUnit(week, key, p) {
  const ov = (state.rowOverrides?.[week] || {})[key] || {};
  const bought = (state.shoppingStatus?.[week] || {})[key] === 'bought';
  const logged = bought ? freezeLegacyPurchaseLine(week, key, p.id) : null;
  const loggedPackQty = +logged?.packQty > 0 ? +logged.packQty : null;
  const loggedPrice = storedNumber(logged?.unitPriceCents) ? +logged.unitPriceCents / 100 : null;
  const packQty = ov.packQty > 0 ? ov.packQty : (loggedPackQty || p.packQty);
  const price = typeof ov.price === 'number' && ov.price >= 0 ? ov.price : (loggedPrice ?? p.price);
  const custom = ov.packQty > 0 || typeof ov.price === 'number'
    || (bought && ((loggedPackQty && loggedPackQty !== p.packQty) || (loggedPrice !== null && loggedPrice !== p.price)));
  return { packQty, price, priceKnown: !!logged || typeof ov.price === 'number' || p.priceKnown !== false, custom };
}

// Aggiorna formato/prezzo di una riga. Se la riga è già segnata come acquistata,
// storna dalla dispensa la vecchia quantità e rimette quella nuova.
export function setRowUnit(week, key, patch) {
  const row = shoppingRows(week).find(r => r.key === key);
  if (!row) return { ok: false, code: 'row', reason: 'Riga spesa non trovata.' };
  const wasBought = (state.shoppingStatus[week] || {})[key] === 'bought';
  const preflight = boughtPurchaseMutationPreflight(week, key, row.pid);
  if (!preflight.ok) return preflight;
  const historicalLine = preflight.line;
  const basePackQty = +historicalLine?.packQty > 0 ? +historicalLine.packQty : row.p.packQty;
  const basePrice = storedNumber(historicalLine?.unitPriceCents) ? +historicalLine.unitPriceCents / 100 : row.p.price;

  if (!state.rowOverrides) state.rowOverrides = {};
  if (!state.rowOverrides[week]) state.rowOverrides[week] = {};
  const hadOverride = Object.prototype.hasOwnProperty.call(state.rowOverrides[week], key);
  const previousOverride = hadOverride ? { ...state.rowOverrides[week][key] } : null;
  const cur = { ...(state.rowOverrides[week][key] || {}) };
  if (patch.packQty !== undefined) {
    const v = Math.round(+patch.packQty || 0);
    if (v > 0 && v !== basePackQty) cur.packQty = v; else delete cur.packQty;
  }
  if (patch.price !== undefined) {
    const v = Math.round((+patch.price || 0) * 100) / 100;
    if (v >= 0 && v !== basePrice) cur.price = v; else delete cur.price;
  }
  if (Object.keys(cur).length) state.rowOverrides[week][key] = cur;
  else delete state.rowOverrides[week][key];

  if (wasBought) {
    const u = rowUnit(week, key, row.p);
    const oldQty = Math.round(row.packs * row.packQty);
    const newQty = Math.round(row.packs * u.packQty);
    const delta = newQty - oldQty;
    if (delta < 0 && (state.pantry[row.pid] || 0) < -delta) {
      if (hadOverride) state.rowOverrides[week][key] = previousOverride;
      else delete state.rowOverrides[week][key];
      return { ok: false, code: 'stock-used', reason: 'Non puoi ridurre la quantita acquistata: una parte risulta gia consumata.' };
    }
    if (delta) addStock(row.pid, delta);
    updatePurchaseLine(week, key, row, row.packs, u.packQty, u.price, 'formato/prezzo corretto');
    reopenFoodResidual(week, key, row.pid, row.kind);
  }
  return { ok: true };
}

export function resetRowUnit(week, key) {
  const row = shoppingRows(week).find(r => r.key === key);
  if (!row) return { ok: false, code: 'row', reason: 'Riga spesa non trovata.' };
  if ((state.shoppingStatus[week] || {})[key] === 'bought') {
    return setRowUnit(week, key, { packQty: row.p.packQty, price: row.p.price });
  }
  return setRowUnit(week, key, { packQty: 0, price: -1 });
}

// Promuove formato/prezzo della riga a valore di catalogo: utile quando il cambiamento è stabile
// (il pane è passato stabilmente a 1,60 €) e non un'offerta della settimana.
export function saveRowUnitAsDefault(week, key) {
  const row = shoppingRows(week).find(r => r.key === key);
  if (!row) return { ok: false, code: 'row', reason: 'Riga spesa non trovata.' };
  const p = state.products.find(x => x.id === row.pid);
  if (!p) return;
  p.packQty = row.packQty;
  p.price = row.price;
  p.priceKnown = true;
  if (state.rowOverrides?.[week]) delete state.rowOverrides[week][key];
}

// --- lista spesa alimenti ---------------------------------------------------
// Righe: una per prodotto effettivo con fabbisogno residuo > 0, più acquisti manuali.
export function shoppingRows(week) {
  const needs = weekNeeds(week);
  const subs = weekSubs(week);
  const eff = {}; // pid effettivo -> {need, from: Set(origPid)}
  for (const [pid0, q] of Object.entries(needs)) {
    const pid = effectivePid(pid0, week);
    if (!eff[pid]) eff[pid] = { need: 0, from: new Set() };
    eff[pid].need += q;
    if (pid !== pid0) eff[pid].from.add(pid0);
  }
  const statusW = state.shoppingStatus[week] || {};
  const packsW = state.packOverrides[week] || {};
  // Una riga realmente acquistata resta visibile anche quando i pasti consumati
  // portano il fabbisogno residuo a zero: quantità e costo sono fatti storici.
  for (const key of new Set([...Object.keys(statusW), ...Object.keys(packsW)])) {
    if (!key.startsWith('p:') || (statusW[key] !== 'bought' && !(packsW[key] > 0))) continue;
    const pid = key.slice(2);
    if (!eff[pid]) eff[pid] = { need: 0, from: new Set() };
  }
  const rows = [];
  for (const [pid, info] of Object.entries(eff)) {
    const p = product(pid);
    if (!p) continue;
    const key = 'p:' + pid;
    const u = rowUnit(week, key, p);
    const logged = statusW[key] === 'bought' ? directPurchaseLine(week, key, pid) : null;
    const have = state.pantry[pid] || 0;
    const missing = Math.max(0, info.need - have);
    let packs = missing > 0 ? Math.ceil(missing / u.packQty) : 0;
    if (statusW[key] === 'bought' && +logged?.packs > 0) packs = +logged.packs;
    else if (packsW[key] !== undefined) packs = packsW[key];
    else if (statusW[key] === 'bought' && logged?.qty > 0) packs = logged.qty / u.packQty;
    if (info.need > 0 || packs > 0) {
      const frozen = statusW[key] === 'bought' && logged && Math.abs((+logged.packs || packs) - packs) < 1e-9;
      rows.push({
        key, pid, p,
        packQty: u.packQty, price: u.price, priceKnown: u.priceKnown, customUnit: u.custom,
        need: Math.round(info.need), have: Math.round(have), missing: Math.round(missing),
        packs,
        qty: frozen && Number.isFinite(+logged.qty) ? Math.round(+logged.qty) : Math.round(packs * u.packQty),
        cost: frozen ? centsMoney(purchaseLineCents(logged)) : centsMoney(lineTotalCents(packs, u.price)),
        status: statusW[key] || (missing <= 0 ? 'pantry' : 'todo'),
        substitutedFrom: [...info.from],
        subGroup: p.sub ? SUB_GROUPS[p.sub] : null,
        kind: 'plan',
      });
    }
  }
  // acquisti manuali
  for (const m of state.manualPurchases.filter(x => x.week === week)) {
    const p = product(m.pid);
    if (!p) continue;
    const key = 'm:' + m.id;
    const u = rowUnit(week, key, p);
    const logged = statusW[key] === 'bought' ? directPurchaseLine(week, key, m.pid) : null;
    const packs = statusW[key] === 'bought' && +logged?.packs > 0 ? +logged.packs : m.packs;
    const frozen = statusW[key] === 'bought' && logged && Math.abs((+logged.packs || packs) - packs) < 1e-9;
    rows.push({
      key, pid: m.pid, p, need: 0, have: state.pantry[m.pid] || 0, missing: 0,
      packQty: u.packQty, price: u.price, priceKnown: u.priceKnown, customUnit: u.custom,
      packs,
      qty: frozen && Number.isFinite(+logged.qty) ? Math.round(+logged.qty) : Math.round(packs * u.packQty),
      cost: frozen ? centsMoney(purchaseLineCents(logged)) : centsMoney(lineTotalCents(packs, u.price)),
      status: statusW[key] || m.status || 'todo',
      substitutedFrom: [], subGroup: p.sub ? SUB_GROUPS[p.sub] : null, kind: 'manual',
    });
  }
  rows.sort((a, b) => a.p.category.localeCompare(b.p.category) || a.p.name.localeCompare(b.p.name));
  return rows;
}

// --- casa & persona ---------------------------------------------------------
// Prossima data di acquisto prevista per un articolo.
export function hhNextDue(id) {
  const h = state.household.items[id];
  const def = HOUSEHOLD_ITEMS.find(x => x.id === id);
  if (!h || !def || !h.cycleDays) return null;
  if (!h.active) return null;
  // scorta residua in giorni = stockPacks * packQty / (monthlyUse/30)
  const dailyUse = h.monthlyUse / 30;
  if (dailyUse <= 0) return null;
  const daysLeft = (h.stockPacks * def.packQty) / dailyUse;
  return addDays(todayISO(), Math.floor(daysLeft));
}

// Articoli da ricomprare nella settimana indicata.
// Un articolo appartiene alla settimana in cui cade la sua scadenza; se è già scaduto
// resta agganciato alla sola settimana corrente (altrimenti comparirebbe in tutte).
export function householdDue(week) {
  const end = addDays(state.settings.planStartDate, week * 7 - 1);
  const start = addDays(state.settings.planStartDate, (week - 1) * 7);
  const today = todayISO();
  const cur = currentWeek();
  const out = [];
  for (const def of HOUSEHOLD_ITEMS) {
    const h = state.household.items[def.id];
    if (!h || !h.active || !h.cycleDays) continue;
    const due = hhNextDue(def.id);
    if (!due) continue;
    const overdue = due < today;
    const belongs = overdue ? week === cur : (due >= start && due <= end);
    if (!belongs) continue;
    out.push({
      id: def.id, def, h, due, overdue, inWeek: true,
      packs: 1,
      cost: h.price || def.price,
      status: state.household.shoppingStatus[week + ':' + def.id] || 'todo',
    });
  }
  return out.sort((a, b) => a.due.localeCompare(b.due));
}

// Previsione n prossimi giorni per la dashboard.
export function householdForecast(days = 35) {
  const limit = addDays(todayISO(), days);
  const out = [];
  for (const def of HOUSEHOLD_ITEMS) {
    const h = state.household.items[def.id];
    if (!h || !h.active || !h.cycleDays) continue;
    const due = hhNextDue(def.id);
    if (due && due <= limit) out.push({ id: def.id, def, h, due, cost: h.price || def.price });
  }
  return out.sort((a, b) => a.due.localeCompare(b.due));
}

// Stima spesa mensile casa & persona dagli articoli attivi.
export function householdMonthlyEstimate() {
  let sum = 0;
  for (const def of HOUSEHOLD_ITEMS) {
    const h = state.household.items[def.id];
    if (!h || !h.active || !h.cycleDays) continue;
    sum += ((h.price || def.price) / h.cycleDays) * 30;
  }
  return Math.round(sum * 100) / 100;
}

// --- azioni spesa -----------------------------------------------------------
export function setRowStatus(week, key, status) {
  const row = shoppingRows(week).find(r => r.key === key);
  const prev = (state.shoppingStatus[week] || {})[key];
  if (!state.shoppingStatus[week]) state.shoppingStatus[week] = {};
  if (!row || row.kind === 'household') return { ok: false, code: 'row', reason: 'Riga spesa non trovata.' };

  const qty = row.packs * row.packQty;
  if (status === 'bought' && prev !== 'bought') {
    if (row.priceKnown === false) return { ok: false, code: 'price-unknown', reason: 'Inserisci il prezzo reale prima di segnare il prodotto come acquistato.' };
    state.shoppingStatus[week][key] = status;
    addStock(row.pid, qty);
    recordPurchaseLine(week, key, row);
    // Congela le confezioni acquistate: senza questo la riga, vedendo la dispensa ora piena,
    // ricalcolerebbe 0 confezioni e il suo costo sparirebbe dal totale della settimana.
    if (row.kind !== 'manual') {
      if (!state.packOverrides[week]) state.packOverrides[week] = {};
      state.packOverrides[week][key] = row.packs;
    }
  } else if (prev === 'bought' && status !== 'bought') {
    const preflight = boughtPurchaseMutationPreflight(week, key, row.pid);
    if (!preflight.ok) return preflight;
    const line = preflight.line;
    const boughtQty = Math.round(+line?.qty || qty);
    if ((state.pantry[row.pid] || 0) < boughtQty) {
      return { ok: false, code: 'stock-used', reason: 'Non puoi annullare questo acquisto: una parte risulta gia consumata.' };
    }
    state.shoppingStatus[week][key] = status;
    const reversed = reversePurchaseLine(week, key, row);
    addStock(row.pid, -reversed.qty);
    // torna al calcolo automatico del fabbisogno
    if (row.kind !== 'manual' && state.packOverrides[week]) delete state.packOverrides[week][key];
  } else state.shoppingStatus[week][key] = status;
  return { ok: true };
}

function reopenFoodResidual(week, key, pid, kind) {
  if (kind === 'manual') {
    const row = shoppingRows(week).find(r => r.key === key);
    if (row && row.packs <= 0) state.shoppingStatus[week][key] = 'todo';
    return;
  }
  const current = shoppingRows(week).find(r => r.key === key);
  if (!current || current.missing <= 0) return;
  state.shoppingStatus[week][key] = 'todo';
  if (state.packOverrides[week]) delete state.packOverrides[week][key];
}

export function setRowPacks(week, key, packs) {
  const wasBought = (state.shoppingStatus[week] || {})[key] === 'bought';
  const row = shoppingRows(week).find(r => r.key === key);
  if (!row) return { ok: false, code: 'row', reason: 'Riga spesa non trovata.' };
  const preflight = boughtPurchaseMutationPreflight(week, key, row.pid);
  if (!preflight.ok) return preflight;
  packs = Math.max(0, Math.round((+packs || 0) * 100) / 100); // mezze confezioni ammesse
  const oldQty = Math.round(row.packs * row.packQty);
  const newQty = Math.round(packs * row.packQty);
  const delta = newQty - oldQty;
  if (wasBought && delta < 0 && (state.pantry[row.pid] || 0) < -delta) {
    return { ok: false, code: 'stock-used', reason: 'Non puoi ridurre la quantita acquistata: una parte risulta gia consumata.' };
  }
  if (key.startsWith('m:')) {
    const m = state.manualPurchases.find(x => 'm:' + x.id === key);
    if (m) m.packs = packs;
  } else {
    if (!state.packOverrides[week]) state.packOverrides[week] = {};
    state.packOverrides[week][key] = packs;
  }
  if (wasBought) {
    if (delta) addStock(row.pid, delta);
    updatePurchaseLine(week, key, row, packs, row.packQty, row.price, 'quantita corretta');
    reopenFoodResidual(week, key, row.pid, row.kind);
  }
  return { ok: true };
}

// Imposta direttamente la quantità totale comprata (es. 500 g) invece del numero di confezioni.
export function setRowQty(week, key, qty) {
  const row = shoppingRows(week).find(r => r.key === key);
  if (!row) return { ok: false, code: 'row', reason: 'Riga spesa non trovata.' };
  const packQty = row.packQty || 1;
  return setRowPacks(week, key, Math.max(0, (+qty || 0)) / packQty);
}

export function addManualPurchase(week, pid, packs) {
  if (!product(pid) || packs <= 0) return;
  const id = 'man_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  state.manualPurchases.push({ id, pid, week, packs, status: 'todo' });
  return id;
}

export function removeManualPurchase(id) {
  const idx = state.manualPurchases.findIndex(m => m.id === id);
  if (idx < 0) return { ok: false, code: 'row', reason: 'Acquisto manuale non trovato.' };
  const m = state.manualPurchases[idx];
  const key = 'm:' + id;
  const wasBought = (state.shoppingStatus[m.week] || {})[key] === 'bought';
  if (wasBought) {
    const preflight = boughtPurchaseMutationPreflight(m.week, key, m.pid);
    if (!preflight.ok) return preflight;
    const p = product(m.pid);
    if (p) {
      const u = rowUnit(m.week, key, p);
      const row = { key, pid: m.pid, packs: m.packs, packQty: u.packQty, price: u.price, kind: 'manual' };
      const line = preflight.line;
      const boughtQty = Math.round(+line?.qty || m.packs * u.packQty);
      if ((state.pantry[m.pid] || 0) < boughtQty) {
        return { ok: false, code: 'stock-used', reason: 'Non puoi rimuovere questo acquisto: una parte risulta gia consumata.' };
      }
      const reversed = reversePurchaseLine(m.week, key, row);
      addStock(m.pid, -reversed.qty);
    }
  }
  if (state.shoppingStatus[m.week]) delete state.shoppingStatus[m.week][key];
  if (state.rowOverrides?.[m.week]) delete state.rowOverrides[m.week][key];
  state.manualPurchases.splice(idx, 1);
  return { ok: true };
}

export function substituteProduct(week, origPid, newPid) {
  if (!state.substitutions[week]) state.substitutions[week] = {};
  if (origPid === newPid) delete state.substitutions[week][origPid];
  else state.substitutions[week][origPid] = newPid;
}

export function swapMeals(dayA, slotA, personA, dayB, slotB, personB) {
  if (!isPending(dayA, slotA, personA) || !isPending(dayB, slotB, personB)) {
    return { ok: false, code: 'recorded', reason: 'I pasti già consumati o saltati non si possono scambiare: annulla prima la registrazione.' };
  }
  if (!state.autoPlanBaseline) state.autoPlanBaseline = {};
  delete state.autoPlanBaseline[autoPlanKey(dayA, slotA, personA)];
  delete state.autoPlanBaseline[autoPlanKey(dayB, slotB, personB)];
  if (!state.stockPlanBaseline) state.stockPlanBaseline = {};
  delete state.stockPlanBaseline[autoPlanKey(dayA, slotA, personA)];
  delete state.stockPlanBaseline[autoPlanKey(dayB, slotB, personB)];
  const a = state.plan[dayA].meals[slotA][personA];
  const b = state.plan[dayB].meals[slotB][personB];
  const t = a.recipe; a.recipe = b.recipe; b.recipe = t;
  delete a.servedIngredients; delete a.stockBlocked;
  delete b.servedIngredients; delete b.stockBlocked;
  invalidateShoppingPlan([weekOfDay(dayA), weekOfDay(dayB)]);
  const repair = rebalanceMealVariety(Math.min(dayA, dayB));
  return { ok: true, repair };
}

// Copia l'intero pasto fra i due profili creando una copia indipendente: dopo
// la copia ciascuno può cambiare ingredienti e quantità senza modificare l'altro.
export function copyMeal(dayIdx, slot, fromPerson, toPerson) {
  if (fromPerson === toPerson) return null;
  const source = mealRecipe(dayIdx, slot, fromPerson);
  if (!source) return null;
  if (source.courses?.some(course => Object.keys(course?.ingredients || {}).some(pid => !product(pid)))) return null;
  const clean = {};
  for (const [pid, qty] of Object.entries(recipeIngredientTotals(source))) {
    if (product(pid) && +qty > 0) clean[pid] = Math.round(+qty);
  }
  if (!Object.keys(clean).length) return null;
  const id = 'custom_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  let copied = {
    ...source,
    name: source.nameOverride || source.name,
    profile: toPerson,
    ingredients: clean,
    instructions: [...recipeInstructions(source)],
    tags: [...(source.tags || [])],
    source: `Pasto copiato dal profilo ${fromPerson}`,
    custom: true,
    library: true,
  };
  if (source.courses?.length) copied = withRecipeCourses(copied, cloneCourses(source.courses));
  state.recipes[id] = copied;
  const changed = changeMealRecipe(dayIdx, slot, toPerson, id);
  if (!changed.ok) { delete state.recipes[id]; return null; }
  return id;
}

export function setMealRecipe(dayIdx, slot, person, recipeId) {
  if (state.recipes[recipeId]) {
    const meal = state.plan[dayIdx].meals[slot][person];
    meal.recipe = recipeId;
    delete meal.nameOverride;
    delete meal.servedIngredients;
    delete meal.stockBlocked;
  }
}

// Cambia la ricetta di un pasto tenendo allineata la dispensa: se il pasto risultava
// già consumato, rimette in dispensa gli ingredienti vecchi e scala quelli nuovi,
// altrimenti la dispensa resterebbe scalata per un piatto che non hai mangiato.
export function changeMealRecipe(dayIdx, slot, person, recipeId, now = new Date()) {
  if (!state.recipes[recipeId]) return { ok: false, code: 'recipe', reason: 'Ricetta non valida.' };
  const oldRecipeId = state.plan[dayIdx]?.meals?.[slot]?.[person]?.recipe;
  if (!oldRecipeId) return { ok: false, code: 'meal', reason: 'Pasto non valido.' };
  if (oldRecipeId === recipeId) return { ok: true, changed: false, repair: { swaps: 0, changes: [], remaining: 0 } };
  if (!state.autoPlanBaseline) state.autoPlanBaseline = {};
  const planKey = autoPlanKey(dayIdx, slot, person);
  const oldAutoBaseline = state.autoPlanBaseline[planKey];
  delete state.autoPlanBaseline[planKey];
  if (!state.stockPlanBaseline) state.stockPlanBaseline = {};
  delete state.stockPlanBaseline[planKey];
  const wasConsumed = isConsumed(dayIdx, slot, person);
  const preservedPortions = wasConsumed
    ? recordedPortions(dayIdx, slot, person, state.mealConsumption[mealKey(dayIdx, slot, person)])
    : null;
  const snapshot = wasConsumed ? {
    pantry: { ...state.pantry },
    pantryExpected: { ...state.pantryExpected },
    consumption: { ...state.mealConsumption[mealKey(dayIdx, slot, person)], used: { ...state.mealConsumption[mealKey(dayIdx, slot, person)].used } },
    leftovers: JSON.parse(JSON.stringify(state.leftovers || [])),
  } : null;
  if (wasConsumed) undoMealRaw(dayIdx, slot, person);
  setMealRecipe(dayIdx, slot, person, recipeId);
  let result;
  if (wasConsumed) {
    result = consumeMeal(dayIdx, slot, person, preservedPortions, now);
    if (!result.ok) {
      state.plan[dayIdx].meals[slot][person].recipe = oldRecipeId;
      state.pantry = snapshot.pantry;
      state.pantryExpected = snapshot.pantryExpected;
      state.mealConsumption[mealKey(dayIdx, slot, person)] = snapshot.consumption;
      state.leftovers = snapshot.leftovers;
      if (oldAutoBaseline) state.autoPlanBaseline[planKey] = oldAutoBaseline;
      return { ...result, rolledBack: true };
    }
  } else {
    result = { ok: true, repair: rebalanceMealVariety(Math.max(0, dayIdx), now) };
  }
  if (!wasConsumed) invalidateShoppingPlan([weekOfDay(dayIdx)]);
  pruneCustomRecipes();
  return { ok: true, changed: true, repair: result.repair };
}

// Ricetta personalizzata per un singolo pasto: nome, ingredienti e quantità decisi da te.
// Diventa una ricetta a tutti gli effetti, quindi entra in fabbisogno, spesa, dispensa,
// scongelamenti e valori nutrizionali come tutte le altre.
export function saveCustomRecipe(dayIdx, slot, person, { name, ingredients, courses, cat, time, instructions }, { detailed = false } = {}) {
  const base = mealRecipe(dayIdx, slot, person);
  const courseList = Array.isArray(courses) && courses.length ? cloneCourses(courses) : null;
  if (courseList?.some(course => Object.keys(course.ingredients || {}).some(pid => !product(pid)))) {
    const failure = { ok: false, code: 'product', reason: 'Una portata contiene un prodotto non presente nel catalogo.' };
    return detailed ? failure : null;
  }
  const structured = courseList ? withRecipeCourses({}, courseList) : null;
  const clean = {};
  for (const [pid, q] of Object.entries(structured?.ingredients || ingredients || {})) {
    const v = Math.round(+q || 0);
    if (product(pid) && v > 0) clean[pid] = v;
  }
  if (!Object.keys(clean).length) {
    const failure = { ok: false, code: 'ingredients', reason: 'La ricetta non contiene ingredienti validi.' };
    return detailed ? failure : null;
  }
  const id = 'custom_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  let custom = {
    name: (name || '').trim() || `${base?.name || 'Pasto'} (personalizzato)`,
    cat: cat || base?.cat || 'Pranzo/Cena',
    profile: person,
    time: Math.max(1, Math.round(+time || base?.time || 15)),
    ingredients: clean,
    instructions: instructions && instructions.length ? instructions : recipeInstructions(base),
    tags: base?.tags ? [...base.tags] : [],
    storage: base?.storage || '',
    source: 'Ricetta personalizzata',
    custom: true,
    library: true,
  };
  if (structured) custom = withRecipeCourses(custom, structured.courses);
  state.recipes[id] = custom;
  const changed = changeMealRecipe(dayIdx, slot, person, id);
  if (!changed.ok) { delete state.recipes[id]; return detailed ? changed : null; }
  return detailed ? { ok: true, id, repair: changed.repair } : id;
}

// Le ricette personalizzate che nessun pasto usa più non servono a niente: via.
export function pruneCustomRecipes() {
  const used = new Set();
  for (const day of state.plan) {
    for (const slot of MEAL_SLOTS) {
      for (const person of ['f', 'e']) {
        const rid = day?.meals?.[slot]?.[person]?.recipe;
        if (rid) used.add(rid);
      }
    }
  }
  // Una ricetta personalizzata citata da un pasto saltato va comunque conservata.
  for (const s of Object.values(state.mealSkips || {})) if (s.recipe) used.add(s.recipe);
  // Anche una ricetta temporaneamente sostituita dal ripianificatore deve restare:
  // serve per poter annullare il fatto che ha provocato il cambio automatico.
  for (const id of Object.values(state.autoPlanBaseline || {})) if (id) used.add(id);
  for (const id of Object.values(state.stockPlanBaseline || {})) if (id) used.add(id);
  for (const rec of Object.values(state.mealConsumption || {})) if (rec.autoBaseline) used.add(rec.autoBaseline);
  for (const [id, r] of Object.entries(state.recipes)) {
    if (r.custom && !r.library && !used.has(id)) delete state.recipes[id];
  }
}

// --- consumo pasti ----------------------------------------------------------
// `portions` = {pid: frazione mangiata} (1 tutto, 0.5 metà, 0 avanzato tutto).
// Quello che non mangi non viene scalato dalla dispensa: resta lì come avanzo e
// viene riassorbito dai pasti successivi che prevedono lo stesso ingrediente.
function mealUsage(dayIdx, slot, person, portions = null, ingredients = null) {
  const week = weekOfDay(dayIdx);
  const ing = ingredients || mealIngredients(dayIdx, slot, person);
  const used = {};
  const left = {};
  const required = {};
  const normalizedPortions = {};
  const invalid = [];
  for (const [pid0, q] of Object.entries(ing)) {
    const pid = effectivePid(pid0, week);
    const supplied = portions && portions[pid0] !== undefined;
    const rawFactor = supplied ? +portions[pid0] : 1;
    if (!Number.isFinite(rawFactor)) invalid.push(pid0);
    const factor = Number.isFinite(rawFactor) ? Math.min(1, Math.max(0, rawFactor)) : 1;
    normalizedPortions[pid0] = factor;
    const want = Math.round(q * factor);
    const leftQty = Math.round(q - want);
    required[pid] = (required[pid] || 0) + Math.round(q);
    if (want > 0) used[pid] = (used[pid] || 0) + want;
    if (leftQty > 0) left[pid] = (left[pid] || 0) + leftQty;
  }
  return { used, left, required, portions: normalizedPortions, invalid };
}

function recordedPortions(dayIdx, slot, person, rec) {
  if (rec?.portions) return { ...rec.portions };
  if (!rec?.left) return null;
  const week = weekOfDay(dayIdx);
  const ing = mealIngredients(dayIdx, slot, person);
  const totals = {};
  for (const [pid0, qty] of Object.entries(ing)) {
    const pid = effectivePid(pid0, week);
    totals[pid] = (totals[pid] || 0) + qty;
  }
  const out = {};
  for (const [pid0] of Object.entries(ing)) {
    const pid = effectivePid(pid0, week);
    out[pid0] = totals[pid] > 0 ? Math.min(1, Math.max(0, (rec.used?.[pid] || 0) / totals[pid])) : 1;
  }
  return out;
}

// Controllo reale e atomico della dispensa. `weekCoverage` resta una previsione
// sequenziale; questa funzione verifica invece il pasto che stai confermando ora.
export function mealAvailability(dayIdx, slot, person, portions = null, stock = state.pantry) {
  const usage = mealUsage(dayIdx, slot, person, portions);
  return availabilityFromUsage(usage, stock);
}

function availabilityFromUsage(usage, stock) {
  const { used, left, required, invalid } = usage;
  const missing = [];
  for (const [pid, need] of Object.entries(required)) {
    const have = Math.max(0, Math.round(stock?.[pid] || 0));
    if (have < need) {
      const p = product(pid);
      missing.push({ pid, name: p?.name || pid, unit: p?.unit || '', need, have, missing: need - have });
    }
  }
  return { ok: missing.length === 0 && invalid.length === 0, ...usage, missing };
}

// Preflight di una ricetta non ancora inserita nel piano. Se stiamo correggendo
// un pasto gia consumato, considera anche le quantita che l'annullo atomico
// rimettera in dispensa prima di scalare la nuova ricetta.
export function recipeAvailability(dayIdx, slot, person, recipe, portions = null) {
  const ingredients = scaledRecipeIngredients(recipe, slot, person);
  const stock = { ...(state.pantry || {}) };
  if (isConsumed(dayIdx, slot, person)) {
    const rec = state.mealConsumption?.[mealKey(dayIdx, slot, person)];
    for (const [pid, qty] of Object.entries(rec?.used || {})) stock[pid] = (stock[pid] || 0) + Math.max(0, Math.round(+qty || 0));
    if (!portions) portions = recordedPortions(dayIdx, slot, person, rec);
  }
  return availabilityFromUsage(mealUsage(dayIdx, slot, person, portions, ingredients), stock);
}

export function consumeMeal(dayIdx, slot, person, portions = null, now = new Date()) {
  if (isConsumed(dayIdx, slot, person)) return { ok: false, code: 'already', reason: 'Il pasto risulta già consumato.' };
  if (isSkipped(dayIdx, slot, person)) return { ok: false, code: 'skipped', reason: 'Prima rimetti il pasto in programma.' };
  const timing = mealTiming(dayIdx, slot, now);
  if (!timing.allowed) return { ok: false, code: timing.code, reason: timing.reason, timing };
  const availability = mealAvailability(dayIdx, slot, person, portions);
  if (availability.invalid.length) {
    return { ok: false, code: 'portions', reason: 'Le frazioni del pasto non sono valide.', invalid: availability.invalid };
  }
  if (!availability.ok) {
    return { ok: false, code: 'stock', reason: 'La dispensa non contiene tutto ciò che serve.', missing: availability.missing };
  }
  const { used, left } = availability;
  const key = mealKey(dayIdx, slot, person);
  const autoBaseline = state.autoPlanBaseline?.[autoPlanKey(dayIdx, slot, person)] || null;
  for (const [pid, qty] of Object.entries(used)) addStock(pid, -qty);
  state.mealConsumption[key] = {
    at: now.toISOString(), used,
    ...(portions ? { portions: availability.portions } : {}),
    ...(Object.keys(left).length ? { left } : {}),
    ...(autoBaseline ? { autoBaseline } : {}),
  };
  for (const [pid, qty] of Object.entries(left)) addLeftover(pid, qty, dayIdx, slot, person);
  const repair = rebalanceMealVariety(Math.max(0, dayIdx), now);
  return { ok: true, left: Object.keys(left).length ? left : null, repair };
}

function undoMealRaw(dayIdx, slot, person) {
  const rec = state.mealConsumption[mealKey(dayIdx, slot, person)];
  if (!rec) return false;
  for (const [pid, q] of Object.entries(rec.used)) addStock(pid, q);
  if (rec.autoBaseline && state.recipes[rec.autoBaseline]) {
    state.plan[dayIdx].meals[slot][person].recipe = rec.autoBaseline;
  }
  delete state.mealConsumption[mealKey(dayIdx, slot, person)];
  // Gli avanzi registrati da questo pasto non hanno più senso: il pasto non è più consumato.
  state.leftovers = (state.leftovers || []).filter(l => !(l.dayIdx === dayIdx && l.slot === slot && l.person === person));
  return true;
}

export function undoMeal(dayIdx, slot, person, now = new Date()) {
  if (!undoMealRaw(dayIdx, slot, person)) return { ok: false, code: 'not-consumed', reason: 'Il pasto non risulta consumato.' };
  const repair = rebalanceMealVariety(Math.max(0, dayIdx), now);
  return { ok: true, repair };
}

// --- avanzi -----------------------------------------------------------------
// Un avanzo non è una nuova scorta: è cibo già in dispensa che non è stato consumato
// dal pasto previsto. Lo teniamo tracciato per dire dove verrà riusato ed entro quando.
export function addLeftover(pid, qty, dayIdx, slot, person) {
  if (!product(pid) || !(qty > 0)) return null;
  if (!state.leftovers) state.leftovers = [];
  const id = 'lo_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  state.leftovers.push({
    id, pid, qty: Math.round(qty), dayIdx, slot, person,
    at: new Date().toISOString(), fromISO: isoForDay(dayIdx),
  });
  return id;
}

// Quanto di quel prodotto è stato consumato dai pasti successivi all'avanzo:
// serve a capire se l'avanzo è già stato riassorbito dal piano.
function consumedAfter(pid, dayIdx, slot) {
  let sum = 0;
  for (const [key, rec] of Object.entries(state.mealConsumption)) {
    const [d, s] = key.split(':');
    const dd = +d;
    if (dd < dayIdx) continue;
    if (dd === dayIdx && MEAL_SLOTS.indexOf(s) <= MEAL_SLOTS.indexOf(slot)) continue;
    sum += rec.used?.[pid] || 0;
  }
  return sum;
}

// Dove finirà l'avanzo: i prossimi pasti in programma che usano quell'ingrediente,
// finché la quantità avanzata non è coperta.
export function leftoverPlan(pid, qty, fromDayIdx, fromSlot, horizonDays = 7) {
  const steps = [];
  let remaining = qty;
  const lastDay = Math.min(27, fromDayIdx + horizonDays);
  for (let d = fromDayIdx; d <= lastDay && remaining > 0; d++) {
    for (const slot of MEAL_SLOTS) {
      if (d === fromDayIdx && MEAL_SLOTS.indexOf(slot) <= MEAL_SLOTS.indexOf(fromSlot)) continue;
      for (const person of ['f', 'e']) {
        if (!isPending(d, slot, person)) continue;
        const week = weekOfDay(d);
        const ing = mealIngredients(d, slot, person);
        let q = 0;
        for (const [pid0, v] of Object.entries(ing)) if (effectivePid(pid0, week) === pid) q += v;
        if (q <= 0) continue;
        const usedHere = Math.min(remaining, q);
        remaining -= usedHere;
        const r = mealRecipe(d, slot, person);
        steps.push({
          dayIdx: d, slot, person, qty: Math.round(usedHere),
          recipe: r?.nameOverride || r?.name || '—',
        });
        if (remaining <= 0) break;
      }
      if (remaining <= 0) break;
    }
  }
  return { steps, covered: remaining <= 0, remaining: Math.max(0, Math.round(remaining)) };
}

// Avanzi ancora da finire, con scadenza indicativa e destinazione prevista.
export function activeLeftovers(now = todayISO()) {
  const out = [];
  for (const l of state.leftovers || []) {
    const p = product(l.pid);
    if (!p) continue;
    const eaten = consumedAfter(l.pid, l.dayIdx, l.slot);
    const remaining = Math.max(0, l.qty - eaten);
    if (remaining <= 0) continue;                       // già riassorbito dai pasti successivi
    const inPantry = state.pantry[l.pid] || 0;
    const life = shelfLifeDays(p.category);
    const useBy = addDays(l.fromISO, life);
    const plan = leftoverPlan(l.pid, remaining, l.dayIdx, l.slot);
    // Passi che cadono entro la scadenza: quelli oltre non salvano l'avanzo.
    const inTime = plan.steps.filter(s => isoForDay(s.dayIdx) <= useBy);
    const coveredInTime = inTime.reduce((s, x) => s + x.qty, 0) >= remaining;
    out.push({
      ...l, p, remaining,
      available: Math.min(remaining, Math.round(inPantry)),
      useBy, expired: useBy < now,
      keepTip: KEEP_TIPS[p.category] || 'Tienilo in frigo in un contenitore chiuso.',
      plan, inTime, coveredInTime,
    });
  }
  return out.sort((a, b) => a.useBy.localeCompare(b.useBy));
}

// L'avanzo non c'è più (finito fuori pasto o buttato): esce anche dalla dispensa.
export function closeLeftover(id, { consumeStock = true } = {}) {
  const idx = (state.leftovers || []).findIndex(l => l.id === id);
  if (idx < 0) return;
  const l = state.leftovers[idx];
  if (consumeStock) {
    const eaten = consumedAfter(l.pid, l.dayIdx, l.slot);
    const remaining = Math.max(0, l.qty - eaten);
    if (remaining > 0) addStock(l.pid, -remaining);
  }
  state.leftovers.splice(idx, 1);
}

// --- bilancio calorico della giornata ---------------------------------------
// Le calorie che contano sono quelle davvero assunte: dai pasti consumati si usano
// le quantità effettivamente scalate dalla dispensa (quindi al netto degli avanzi),
// dai pasti saltati quello che hai dichiarato di aver mangiato fuori.
export function dayEnergy(dayIdx, person) {
  const target = person === 'f' ? state.settings.targetKcalF : state.settings.targetKcalE;
  let eaten = 0, outside = 0, planned = 0, skippedPlanned = 0;
  let skipsWithoutOutside = 0;
  const slots = [];
  for (const slot of MEAL_SLOTS) {
    const key = mealKey(dayIdx, slot, person);
    const rec = state.mealConsumption[key];
    const skip = state.mealSkips?.[key];
    const plannedKcal = mealKcal(dayIdx, slot, person);
    if (rec) {
      const kcal = Math.round(recipeNutrition({ ingredients: rec.used || {} }, 1).kcal);
      eaten += kcal;
      slots.push({ slot, status: 'eaten', kcal, plannedKcal, left: rec.left || null });
    } else if (skip) {
      const kcal = Math.round(skip.outside?.kcal || 0);
      outside += kcal;
      skippedPlanned += plannedKcal;
      if (!skip.outside) skipsWithoutOutside++;
      slots.push({ slot, status: 'skipped', kcal, plannedKcal, outside: skip.outside || null, reason: skip.reason });
    } else {
      planned += plannedKcal;
      slots.push({ slot, status: 'pending', kcal: 0, plannedKcal });
    }
  }
  const soFar = eaten + outside;
  const projected = soFar + planned;
  return {
    person, target, eaten, outside, planned, skippedPlanned, soFar, projected,
    slots, skipsWithoutOutside,
    delta: projected - target,
    pctSoFar: target > 0 ? Math.round((soFar / target) * 100) : 0,
    pctProjected: target > 0 ? Math.round((projected / target) * 100) : 0,
  };
}

// --- pasti saltati ----------------------------------------------------------
// Saltare un pasto (mangio fuori, digiuno, imprevisto) non tocca la dispensa: gli
// ingredienti restano lì. Da qui discende tutto il resto — il fabbisogno della
// settimana cala, la lista della spesa si accorcia e quello che è già stato comprato
// diventa scorta che riduce la spesa delle settimane successive.
export function skipMeal(dayIdx, slot, person, reason = 'fuori', outside = null, now = new Date()) {
  const key = mealKey(dayIdx, slot, person);
  if (state.mealConsumption[key]) return { ok: false, code: 'consumed', reason: 'Il pasto risulta già consumato: annulla prima il consumo.' };
  const timing = mealTiming(dayIdx, slot, now);
  if (!timing.allowed) return { ok: false, code: timing.code, reason: timing.reason, timing };
  if (!state.mealSkips) state.mealSkips = {};
  const nut = mealNutrition(dayIdx, slot, person);
  state.mealSkips[key] = {
    at: now.toISOString(),
    reason,
    recipe: state.plan[dayIdx]?.meals?.[slot]?.[person]?.recipe || null,
    kcal: Math.round(nut.kcal),
    cost: nut.cost,
    ...(outside && (outside.kcal > 0 || outside.desc) ? { outside: { desc: outside.desc || '', kcal: Math.max(0, Math.round(+outside.kcal || 0)) } } : {}),
  };
  invalidateShoppingPlan([weekOfDay(dayIdx)]);
  const repair = rebalanceMealVariety(Math.max(0, dayIdx), now);
  return { ok: true, repair };
}

// Cosa hai mangiato fuori al posto del pasto saltato: entra nel bilancio calorico
// della giornata ma non tocca la dispensa, perché non viene da casa.
export function setMealOutside(dayIdx, slot, person, outside) {
  const s = state.mealSkips?.[mealKey(dayIdx, slot, person)];
  if (!s) return false;
  if (!outside || (!outside.desc && !(outside.kcal > 0))) delete s.outside;
  else s.outside = { desc: outside.desc || '', kcal: Math.max(0, Math.round(+outside.kcal || 0)) };
  return true;
}

export function unskipMeal(dayIdx, slot, person, now = new Date()) {
  const key = mealKey(dayIdx, slot, person);
  if (!state.mealSkips?.[key]) return { ok: false, code: 'not-skipped', reason: 'Il pasto non risulta saltato.' };
  delete state.mealSkips[key];
  invalidateShoppingPlan([weekOfDay(dayIdx)]);
  const repair = rebalanceMealVariety(Math.max(0, dayIdx), now);
  return { ok: true, repair };
}

export { isSkipped, isPending };

export const SKIP_REASONS = {
  fuori: 'Mangio fuori',
  ospiti: 'Invito o ospiti',
  salto: 'Salto il pasto',
  avanzi: 'Mangio avanzi',
  altro: 'Altro motivo',
};

// Riepilogo dei pasti saltati di una settimana: quanto cibo (e valore) resta in dispensa.
export function skipSummary(week) {
  const items = [];
  let kcal = 0, cost = 0, outsideKcal = 0, withoutOutside = 0;
  for (let d = (week - 1) * 7; d < week * 7; d++) {
    for (const slot of MEAL_SLOTS) {
      for (const person of ['f', 'e']) {
        const s = state.mealSkips?.[mealKey(d, slot, person)];
        if (!s) continue;
        const r = mealRecipe(d, slot, person);
        items.push({
          dayIdx: d, slot, person, reason: s.reason,
          reasonLabel: SKIP_REASONS[s.reason] || SKIP_REASONS.altro,
          recipeName: r?.nameOverride || r?.name || '—',
          kcal: s.kcal || 0, cost: s.cost || 0,
          outside: s.outside || null,
        });
        kcal += s.kcal || 0;
        cost += s.cost || 0;
        outsideKcal += s.outside?.kcal || 0;
        if (!s.outside) withoutOutside++;
      }
    }
  }
  items.sort((a, b) => a.dayIdx - b.dayIdx || MEAL_SLOTS.indexOf(a.slot) - MEAL_SLOTS.indexOf(b.slot));
  return { items, count: items.length, kcal, outsideKcal, withoutOutside, cost: Math.round(cost * 100) / 100 };
}

// Ingredienti liberati dai pasti saltati della settimana: {pid: qty}. Sono già in dispensa
// (o non verranno comprati) e serviranno per i pasti successivi.
export function skippedSurplus(week) {
  const out = {};
  for (let d = (week - 1) * 7; d < week * 7; d++) {
    for (const slot of MEAL_SLOTS) {
      for (const person of ['f', 'e']) {
        if (!isSkipped(d, slot, person)) continue;
        for (const [pid, q] of Object.entries(mealIngredients(d, slot, person))) {
          out[pid] = (out[pid] || 0) + q;
        }
      }
    }
  }
  return out;
}

// --- proiezione dispensa ----------------------------------------------------
// Per ogni prodotto: stock ora, fabbisogno residuo settimana, proiezione a fine settimana
// con e senza gli acquisti consigliati.
export function pantryProjection(week) {
  const rawNeeds = weekNeeds(week);
  // fabbisogno riportato sui prodotti effettivi (le sostituzioni spostano il fabbisogno)
  const needs = {};
  for (const [pid0, q] of Object.entries(rawNeeds)) {
    const pid = effectivePid(pid0, week);
    needs[pid] = (needs[pid] || 0) + q;
  }
  const rows = shoppingRows(week);
  const plannedBuy = {};
  for (const r of rows) {
    // Le righe "bought" sono già entrate in `have`: sommarle di nuovo
    // gonfierebbe artificialmente la copertura della dispensa.
    if (r.status === 'todo') plannedBuy[r.pid] = (plannedBuy[r.pid] || 0) + r.packs * r.packQty;
  }
  const out = {};
  for (const p of state.products) {
    const need = needs[p.id] || 0;
    const have = state.pantry[p.id] || 0;
    const buy = plannedBuy[p.id] || 0;
    out[p.id] = {
      pid: p.id, p, have, need: Math.round(need),
      endNoBuy: Math.round(have - need),
      endWithBuy: Math.round(have + buy - need),
      covers: have >= need,
      subbedOut: !!weekSubs(week)[p.id],
    };
  }
  return out;
}

// Avvisi dispensa: prodotti il cui stock non copre il fabbisogno residuo della settimana.
export function stockAlerts(week) {
  const proj = pantryProjection(week);
  return Object.values(proj)
    .filter(x => x.need > 0 && x.endNoBuy < 0)
    .map(x => ({ pid: x.pid, name: x.p.name, missing: -x.endNoBuy, unit: x.p.unit, coveredByPlan: x.endWithBuy >= 0 }));
}

// --- copertura per intervallo di date ---------------------------------------
// Fabbisogno dei pasti non ancora consumati compresi fra due date (fine esclusa),
// confrontato con quello che c'è ora in dispensa. È il cuore della verifica
// "quello che ho comprato mi basta fino alla prossima spesa?".
export function coverageReport(fromISO, toISO) {
  const a = Math.max(0, Math.min(27, dayIndexForISO(fromISO)));
  const b = Math.max(a + 1, Math.min(28, dayIndexForISO(toISO)));
  const needs = {};
  let meals = 0;
  for (let d = a; d < b; d++) {
    const w = weekOfDay(d);
    for (const slot of MEAL_SLOTS) {
      for (const person of ['f', 'e']) {
        if (!isPending(d, slot, person)) continue;
        const ing = mealIngredients(d, slot, person);
        if (!Object.keys(ing).length) continue;
        meals++;
        for (const [pid0, q] of Object.entries(ing)) {
          const pid = effectivePid(pid0, w);
          needs[pid] = (needs[pid] || 0) + q;
        }
      }
    }
  }
  const rows = [];
  for (const [pid, need] of Object.entries(needs)) {
    const p = product(pid);
    if (!p) continue;
    const have = state.pantry[pid] || 0;
    rows.push({
      pid, p, name: p.name, unit: p.unit,
      need: Math.round(need), have: Math.round(have),
      missing: Math.max(0, Math.round(need - have)),
    });
  }
  rows.sort((x, y) => y.missing - x.missing || x.name.localeCompare(y.name));
  const missing = rows.filter(r => r.missing > 0);
  return { fromISO, toISO, days: b - a, meals, rows, missing, ok: missing.length === 0 };
}

// Riepilogo copertura di una settimana, incrociato con la lista della spesa:
// per ogni prodotto mancante dice se gli acquisti ancora da fare bastano a colmare il buco.
export function weekCoverageSummary(week, fromISO) {
  const trip = shoppingTrip(week);
  const from = fromISO || trip.date;
  // Il fabbisogno della sezione Dispensa deve coincidere con il giro spesa:
  // dalla data effettiva della spesa fino al suo prossimo giro, non dalla
  // settimana statica del piano quando il giro è stato fatto in un altro giorno.
  const rep = coverageReport(from, trip.nextDate);
  const rows = shoppingRows(week);
  const toBuy = {};
  for (const r of rows) {
    if (r.status === 'todo') toBuy[r.pid] = (toBuy[r.pid] || 0) + r.packs * r.packQty;
  }
  const missing = rep.missing.map(m => {
    const planned = toBuy[m.pid] || 0;
    return { ...m, planned: Math.round(planned), inList: planned >= m.missing, partial: planned > 0 && planned < m.missing };
  });
  return {
    ...rep,
    missing,
    coveredByList: missing.filter(m => m.inList),
    notCovered: missing.filter(m => !m.inList),
    fullyOk: missing.length === 0,
  };
}

// --- giro di spesa ----------------------------------------------------------
// Data in cui hai fatto (o farai) la spesa di una settimana e data della spesa successiva:
// servono a misurare se la spesa copre davvero il periodo fino al prossimo giro.
export function shoppingTrip(week) {
  const t = state.shoppingTrips?.[week];
  const cadence = state.settings.shopCadenceDays || 7;
  const date = t?.date || weekStartISO(week);
  return {
    week,
    id: t?.id || `trip_${date}_${week}`,
    date,
    nextDate: t?.nextDate || addDays(date, cadence),
    confirmedAt: t?.confirmedAt || null,
    confirmed: !!t?.confirmedAt,
    needsRecheck: !!t?.needsRecheck,
    coverageCheckedAt: t?.coverageCheckedAt || null,
    previousConfirmedAt: t?.previousConfirmedAt || null,
  };
}

export function setShoppingTrip(week, patch) {
  if (!state.shoppingTrips) state.shoppingTrips = {};
  const cur = shoppingTrip(week);
  const next = { ...(state.shoppingTrips[week] || {}), id: cur.id, date: cur.date, nextDate: cur.nextDate, confirmedAt: cur.confirmedAt, ...patch };
  if (next.nextDate <= next.date) next.nextDate = addDays(next.date, state.settings.shopCadenceDays || 7);
  state.shoppingTrips[week] = next;
  return shoppingTrip(week);
}

// Verifica di fine spesa: dal giorno della spesa fino al giorno prima del prossimo giro.
export function tripCoverage(week) {
  const trip = shoppingTrip(week);
  const rep = coverageReport(trip.date, trip.nextDate);
  const rows = shoppingRows(week);
  const pending = rows.filter(r => r.status === 'todo' && r.packs > 0);
  const toBuy = {};
  for (const r of pending) toBuy[r.pid] = (toBuy[r.pid] || 0) + r.packs * r.packQty;
  const missing = rep.missing.map(m => {
    const planned = toBuy[m.pid] || 0;
    return { ...m, planned: Math.round(planned), inList: planned >= m.missing };
  });
  const ledger = purchaseLedgerSummary(week);
  const remainingCents = rows
    .filter(r => r.status === 'todo' && r.packs > 0)
    .reduce((sum, r) => sum + moneyCents(r.cost), 0);
  const projectedCents = ledger.actualCents + remainingCents;
  return {
    trip, ...rep, missing,
    pending,
    spent: ledger.actual,
    actual: ledger.actual,
    remaining: centsMoney(remainingCents),
    projected: centsMoney(projectedCents),
    notCovered: missing.filter(m => !m.inList),
  };
}

export function confirmShoppingTrip(week) {
  const at = new Date().toISOString();
  const trip = shoppingTrip(week);
  return setShoppingTrip(week, { confirmedAt: trip.confirmedAt || at, coverageCheckedAt: at, needsRecheck: false });
}

export function unconfirmShoppingTrip(week) {
  return setShoppingTrip(week, { confirmedAt: null });
}

// Totali spesa settimana.
// `carryOver` = quota della spesa che resta in dispensa per le settimane successive
// (confezioni intere di scorta: olio, spezie, farina...). `consumedValue` = costo reale
// dei pasti di questa settimana. Serve a spiegare le settimane di "carico dispensa".
export function weekTotals(week) {
  const rows = shoppingRows(week);
  const hh = householdDue(week).filter(x => x.inWeek || x.overdue);
  const ledger = purchaseLedgerSummary(week);
  const remainingCents = rows
    .filter(r => r.status === 'todo' && r.packs > 0)
    .reduce((sum, r) => sum + moneyCents(r.cost), 0);
  const projectedCents = ledger.actualCents + remainingCents;
  const foodActual = ledger.actual;
  const foodRemaining = centsMoney(remainingCents);
  const foodProjected = centsMoney(projectedCents);
  const casa = hh.reduce((s, r) => s + r.cost, 0);
  const casaBought = hh.reduce((s, r) => s + (r.status === 'bought' ? r.cost : 0), 0);

  let carryOver = 0;
  for (const r of rows) {
    if (r.status !== 'todo' || r.packs <= 0) continue;
    const boughtQty = r.packs * r.packQty;
    const leftover = Math.max(0, r.have + boughtQty - r.need);
    // Stima della sola lista ancora da comprare: lo storico pagato non viene
    // rivalutato usando fabbisogni o prezzi correnti.
    const paidLeftover = Math.min(boughtQty, leftover);
    carryOver += (paidLeftover / r.packQty) * r.price;
  }

  return {
    // Alias compatibili: `food` e la proiezione, `foodBought` lo speso reale.
    food: foodProjected,
    foodBought: foodActual,
    foodActual,
    foodRemaining,
    foodProjected,
    foodActualCents: ledger.actualCents,
    foodRemainingCents: remainingCents,
    foodProjectedCents: projectedCents,
    casa: Math.round(casa * 100) / 100,
    casaBought: Math.round(casaBought * 100) / 100,
    total: Math.round((foodProjected + casa) * 100) / 100,
    totalBought: Math.round((foodActual + casaBought) * 100) / 100,
    carryOver: Math.round(carryOver * 100) / 100,
    consumedValue: Math.round((foodProjected - carryOver) * 100) / 100,
    hhItems: hh,
  };
}
