// Motore del piano: date, fabbisogni, copertura dispensa, lista spesa, proiezioni.
import { state, product, addStock, setStock } from '../core/store.js';
import { recipeNutrition, slotScale, mealKey, isConsumed, isSkipped, isPending } from './calc.js';
import { MEAL_SLOTS } from '../data/plan.js';
import { SUB_GROUPS } from '../data/products.js';
import { HOUSEHOLD_ITEMS } from '../data/household.js';
import { shelfLifeDays, KEEP_TIPS } from '../data/leftovers.js';
import { todayISO, addDays, daysBetween, weekdayName, weekdayIndex } from '../core/dom.js';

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

// Cambia l'inizio del piano mantenendo il resto dello stato.
export function setPlanStart(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  state.settings.planStartDate = iso;
  return true;
}

// --- pasti ------------------------------------------------------------------
export function mealRecipe(dayIdx, slot, person) {
  const m = state.plan[dayIdx]?.meals?.[slot]?.[person];
  return m ? state.recipes[m.recipe] || null : null;
}

// Ingredienti di un pasto con scala kcal applicata: {pid: qty}
export function mealIngredients(dayIdx, slot, person) {
  const r = mealRecipe(dayIdx, slot, person);
  if (!r) return {};
  const base = recipeNutrition(r, 1).kcal;
  const scale = slotScale(person, slot, base);
  const out = {};
  for (const [pid, q] of Object.entries(r.ingredients)) out[pid] = Math.round(q * scale);
  return out;
}

export function mealKcal(dayIdx, slot, person) {
  const r = mealRecipe(dayIdx, slot, person);
  if (!r) return 0;
  const base = recipeNutrition(r, 1);
  return Math.round(base.kcal * slotScale(person, slot, base.kcal));
}

// Valori nutrizionali e costo del pasto come viene effettivamente servito,
// cioè con le porzioni già riscalate dalle kcal extra impostate.
export function mealNutrition(dayIdx, slot, person) {
  const r = mealRecipe(dayIdx, slot, person);
  if (!r) return { kcal: 0, protein: 0, carbs: 0, fiber: 0, satFat: 0, cost: 0 };
  const base = recipeNutrition(r, 1);
  return recipeNutrition(r, slotScale(person, slot, base.kcal));
}

// Ingredienti che caratterizzano davvero un pranzo o una cena. Olio, spezie,
// pane e contorni generici non bloccano la rotazione; proteine, legumi e verdure
// riconoscibili invece non possono ricomparire nel pasto principale successivo
// dello stesso giorno né il giorno seguente.
const VARIETY_PROTEIN_IDS = new Set([
  'chicken', 'turkey', 'tuna', 'mackerel', 'sardines', 'salmon',
  'chickpeas', 'lentils', 'beans',
]);
const VARIETY_VEGETABLE_IDS = new Set(['peppers', 'eggplant', 'broccoli', 'cauliflower']);
const MAIN_SLOTS = ['lunch', 'dinner'];

export function mainMealIngredients(recipe) {
  if (!recipe) return [];
  return Object.entries(recipe.ingredients || {})
    .filter(([pid, qty]) => pid === 'eggs' ? +qty >= 1
      : VARIETY_PROTEIN_IDS.has(pid) ? +qty >= 50
      : VARIETY_VEGETABLE_IDS.has(pid) && +qty >= 150)
    .map(([pid]) => pid);
}

export function mealVarietyConflict(dayIdx, slot, person, recipeOrId, ignore = null) {
  // Lo storico è immutabile dal punto di vista della rotazione: serve poter
  // ricostruire un pasto già mangiato anche se oggi quella ricetta è prevista
  // più avanti nel piano.
  if (dayIdx < todayDayIndex()) return null;
  if (!MAIN_SLOTS.includes(slot)) return null;
  const candidate = typeof recipeOrId === 'string' ? state.recipes[recipeOrId] : recipeOrId;
  const main = new Set(mainMealIngredients(candidate));
  if (!main.size) return null;

  const contexts = [];
  if (dayIdx > 0) for (const s of MAIN_SLOTS) contexts.push({ dayIdx: dayIdx - 1, slot: s });
  for (const s of MAIN_SLOTS) {
    if (s !== slot) contexts.push({ dayIdx, slot: s });
  }
  if (dayIdx < state.plan.length - 1) for (const s of MAIN_SLOTS) contexts.push({ dayIdx: dayIdx + 1, slot: s });
  for (const ctx of contexts) {
    if (ignore && ctx.dayIdx === ignore.dayIdx && ctx.slot === ignore.slot) continue;
    const other = mealRecipe(ctx.dayIdx, ctx.slot, person);
    const repeated = mainMealIngredients(other).filter(pid => main.has(pid));
    if (!repeated.length) continue;
    return {
      dayIdx: ctx.dayIdx,
      slot: ctx.slot,
      recipe: other,
      products: repeated.map(pid => product(pid)?.name || pid),
    };
  }
  return null;
}

function varietyScore(person, fromDayIdx = 0) {
  let score = 0;
  const sets = state.plan.map((day, dayIdx) => MAIN_SLOTS.map(slot =>
    new Set(mainMealIngredients(mealRecipe(dayIdx, slot, person)))));
  const overlap = (a, b) => {
    let n = 0;
    for (const pid of a) if (b.has(pid)) n++;
    return n;
  };
  for (let d = Math.max(0, fromDayIdx); d < sets.length; d++) {
    score += overlap(sets[d][0], sets[d][1]);
    if (d === 0) continue;
    for (const prev of sets[d - 1]) for (const cur of sets[d]) score += overlap(prev, cur);
  }
  return score;
}

// Riordina solo pranzi e cene ancora da consumare. Non cambia ricette, quantità
// o frequenze settimanali: sposta i piatti esistenti finché gli ingredienti
// principali non si ripetono nello stesso giorno o in due giorni consecutivi.
export function rebalanceMealVariety(fromDayIdx = todayDayIndex()) {
  let swaps = 0;
  for (const person of ['f', 'e']) {
    const positions = [];
    for (let dayIdx = Math.max(0, fromDayIdx); dayIdx < state.plan.length; dayIdx++) {
      for (const slot of MAIN_SLOTS) {
        if (isPending(dayIdx, slot, person)) positions.push({ dayIdx, slot });
      }
    }
    let current = varietyScore(person, fromDayIdx);
    for (let iteration = 0; current > 0 && iteration < 100; iteration++) {
      let best = current;
      let bestPair = null;
      for (let i = 0; i < positions.length - 1; i++) {
        const a = positions[i];
        const mealA = state.plan[a.dayIdx].meals[a.slot][person];
        for (let j = i + 1; j < positions.length; j++) {
          const b = positions[j];
          const mealB = state.plan[b.dayIdx].meals[b.slot][person];
          if (mealA.recipe === mealB.recipe) continue;
          const tmp = mealA.recipe; mealA.recipe = mealB.recipe; mealB.recipe = tmp;
          const score = varietyScore(person, fromDayIdx);
          const restore = mealA.recipe; mealA.recipe = mealB.recipe; mealB.recipe = restore;
          if (score < best) { best = score; bestPair = [a, b]; }
        }
      }
      if (!bestPair) break;
      const [a, b] = bestPair;
      const mealA = state.plan[a.dayIdx].meals[a.slot][person];
      const mealB = state.plan[b.dayIdx].meals[b.slot][person];
      const tmp = mealA.recipe; mealA.recipe = mealB.recipe; mealB.recipe = tmp;
      current = best;
      swaps++;
    }

    // Se la discesa diretta si ferma in un minimo locale, prova scambi temporanei
    // (deterministici grazie al seed) e conserva sempre la combinazione migliore.
    if (current > 0 && positions.length > 3) {
      let seed = 0x5f3759df ^ (person === 'f' ? 0x13579bdf : 0x2468ace0) ^ fromDayIdx;
      const random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
        return (seed >>> 0) / 4294967296;
      };
      let annealScore = current;
      let bestScore = current;
      let bestRecipes = positions.map(p => state.plan[p.dayIdx].meals[p.slot][person].recipe);
      const steps = 30000;
      for (let step = 0; step < steps && bestScore > 0; step++) {
        const i = Math.floor(random() * positions.length);
        let j = Math.floor(random() * positions.length);
        if (i === j) j = (j + 1) % positions.length;
        const a = positions[i], b = positions[j];
        const mealA = state.plan[a.dayIdx].meals[a.slot][person];
        const mealB = state.plan[b.dayIdx].meals[b.slot][person];
        if (mealA.recipe === mealB.recipe) continue;
        const tmp = mealA.recipe; mealA.recipe = mealB.recipe; mealB.recipe = tmp;
        const nextScore = varietyScore(person, fromDayIdx);
        const temperature = 1.5 * (1 - step / steps) + 0.03;
        const accept = nextScore <= annealScore || random() < Math.exp((annealScore - nextScore) / temperature);
        if (accept) {
          annealScore = nextScore;
          if (nextScore < bestScore) {
            bestScore = nextScore;
            bestRecipes = positions.map(p => state.plan[p.dayIdx].meals[p.slot][person].recipe);
          }
        } else {
          const restore = mealA.recipe; mealA.recipe = mealB.recipe; mealB.recipe = restore;
        }
      }
      positions.forEach((p, i) => { state.plan[p.dayIdx].meals[p.slot][person].recipe = bestRecipes[i]; });
      if (bestScore < current) swaps++;
      current = bestScore;
    }

    // Ultima rete di sicurezza: se i conteggi del vecchio piano rendono
    // impossibile risolvere tutto con soli scambi, sostituisce il minimo numero
    // di pasti con una ricetta compatibile e poco usata dello stesso profilo.
    for (let pass = 0; current > 0 && pass < 12; pass++) {
      let changed = false;
      const usage = {};
      for (const day of state.plan) for (const slot of MAIN_SLOTS) {
        const rid = day.meals[slot][person].recipe;
        usage[rid] = (usage[rid] || 0) + 1;
      }
      for (const pos of positions) {
        const currentRecipe = mealRecipe(pos.dayIdx, pos.slot, person);
        if (!mealVarietyConflict(pos.dayIdx, pos.slot, person, currentRecipe)) continue;
        const candidates = Object.entries(state.recipes)
          .filter(([id, recipe]) => id !== state.plan[pos.dayIdx].meals[pos.slot][person].recipe
            && recipe.cat === 'Pranzo/Cena' && recipe.profile === person
            && !mealVarietyConflict(pos.dayIdx, pos.slot, person, recipe))
          .sort((a, b) => (usage[a[0]] || 0) - (usage[b[0]] || 0) || a[1].name.localeCompare(b[1].name));
        if (!candidates.length) continue;
        state.plan[pos.dayIdx].meals[pos.slot][person].recipe = candidates[0][0];
        usage[candidates[0][0]] = (usage[candidates[0][0]] || 0) + 1;
        changed = true;
        swaps++;
      }
      current = varietyScore(person, fromDayIdx);
      if (!changed) break;
    }
  }
  if (swaps) pruneCustomRecipes();
  return { swaps, remaining: varietyScore('f', fromDayIdx) + varietyScore('e', fromDayIdx) };
}

// --- fabbisogno settimanale -------------------------------------------------
// Ritorna il fabbisogno dei pasti ancora in gioco della settimana: esclude sia quelli
// già consumati sia quelli saltati (mangiati fuori), che non toccano la dispensa.
export function weekNeeds(week) {
  const needs = {};
  for (let d = (week - 1) * 7; d < week * 7; d++) {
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
        const ing = mealIngredients(d, slot, person);
        const missing = [];
        for (const [pid0, q] of Object.entries(ing)) {
          const pid = effectivePid(pid0, week);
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
// Al supermercato la confezione trovata non coincide quasi mai con quella di listino
// (500 g invece di 1 kg, offerta a 1,19 invece di 1,49): l'override vale per la singola
// settimana e per la singola riga, il catalogo resta intatto.
export function rowUnit(week, key, p) {
  const ov = (state.rowOverrides?.[week] || {})[key] || {};
  const packQty = ov.packQty > 0 ? ov.packQty : p.packQty;
  const price = typeof ov.price === 'number' && ov.price >= 0 ? ov.price : p.price;
  return { packQty, price, custom: ov.packQty > 0 || typeof ov.price === 'number' };
}

// Aggiorna formato/prezzo di una riga. Se la riga è già segnata come acquistata,
// storna dalla dispensa la vecchia quantità e rimette quella nuova.
export function setRowUnit(week, key, patch) {
  const row = shoppingRows(week).find(r => r.key === key);
  if (!row) return;
  const wasBought = (state.shoppingStatus[week] || {})[key] === 'bought';
  if (wasBought) addStock(row.pid, -row.packs * row.packQty);

  if (!state.rowOverrides) state.rowOverrides = {};
  if (!state.rowOverrides[week]) state.rowOverrides[week] = {};
  const cur = { ...(state.rowOverrides[week][key] || {}) };
  if (patch.packQty !== undefined) {
    const v = Math.round(+patch.packQty || 0);
    if (v > 0 && v !== row.p.packQty) cur.packQty = v; else delete cur.packQty;
  }
  if (patch.price !== undefined) {
    const v = Math.round((+patch.price || 0) * 100) / 100;
    if (v >= 0 && v !== row.p.price) cur.price = v; else delete cur.price;
  }
  if (Object.keys(cur).length) state.rowOverrides[week][key] = cur;
  else delete state.rowOverrides[week][key];

  if (wasBought) {
    const u = rowUnit(week, key, row.p);
    addStock(row.pid, row.packs * u.packQty);
    const log = state.purchaseLog.filter(l => l.pid === row.pid && l.week === week).pop();
    if (log) { log.qty = row.packs * u.packQty; log.cost = +(row.packs * u.price).toFixed(2); }
  }
}

export function resetRowUnit(week, key) {
  setRowUnit(week, key, { packQty: 0, price: -1 });
}

// Promuove formato/prezzo della riga a valore di catalogo: utile quando il cambiamento è stabile
// (il pane è passato stabilmente a 1,60 €) e non un'offerta della settimana.
export function saveRowUnitAsDefault(week, key) {
  const row = shoppingRows(week).find(r => r.key === key);
  if (!row) return;
  const p = state.products.find(x => x.id === row.pid);
  if (!p) return;
  p.packQty = row.packQty;
  p.price = row.price;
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
  const rows = [];
  for (const [pid, info] of Object.entries(eff)) {
    const p = product(pid);
    if (!p) continue;
    const key = 'p:' + pid;
    const u = rowUnit(week, key, p);
    const have = state.pantry[pid] || 0;
    const missing = Math.max(0, info.need - have);
    let packs = missing > 0 ? Math.ceil(missing / u.packQty) : 0;
    if (packsW[key] !== undefined) packs = packsW[key];
    if (info.need > 0 || packs > 0) {
      rows.push({
        key, pid, p,
        packQty: u.packQty, price: u.price, customUnit: u.custom,
        need: Math.round(info.need), have: Math.round(have), missing: Math.round(missing),
        packs, qty: Math.round(packs * u.packQty), cost: +(packs * u.price).toFixed(2),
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
    rows.push({
      key, pid: m.pid, p, need: 0, have: state.pantry[m.pid] || 0, missing: 0,
      packQty: u.packQty, price: u.price, customUnit: u.custom,
      packs: m.packs, qty: Math.round(m.packs * u.packQty), cost: +(m.packs * u.price).toFixed(2),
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
  state.shoppingStatus[week][key] = status;
  if (!row || row.kind === 'household') return;

  const qty = row.packs * row.packQty;
  if (status === 'bought' && prev !== 'bought') {
    addStock(row.pid, qty);
    state.purchaseLog.push({ pid: row.pid, qty, cost: row.cost, at: todayISO(), week });
    // Congela le confezioni acquistate: senza questo la riga, vedendo la dispensa ora piena,
    // ricalcolerebbe 0 confezioni e il suo costo sparirebbe dal totale della settimana.
    if (row.kind !== 'manual') {
      if (!state.packOverrides[week]) state.packOverrides[week] = {};
      state.packOverrides[week][key] = row.packs;
    }
  } else if (prev === 'bought' && status !== 'bought') {
    addStock(row.pid, -qty);
    const i = state.purchaseLog.map((p, idx) => ({ ...p, idx })).filter(p => p.pid === row.pid && p.week === week && p.qty === qty).pop();
    if (i) state.purchaseLog.splice(i.idx, 1);
    // torna al calcolo automatico del fabbisogno
    if (row.kind !== 'manual' && state.packOverrides[week]) delete state.packOverrides[week][key];
  }
}

export function setRowPacks(week, key, packs) {
  const wasBought = (state.shoppingStatus[week] || {})[key] === 'bought';
  const row = shoppingRows(week).find(r => r.key === key);
  if (!row) return;
  packs = Math.max(0, Math.round((+packs || 0) * 100) / 100); // mezze confezioni ammesse
  if (wasBought) addStock(row.pid, -row.packs * row.packQty); // storna vecchia quantità
  if (key.startsWith('m:')) {
    const m = state.manualPurchases.find(x => 'm:' + x.id === key);
    if (m) m.packs = packs;
  } else {
    if (!state.packOverrides[week]) state.packOverrides[week] = {};
    state.packOverrides[week][key] = packs;
  }
  if (wasBought) addStock(row.pid, packs * row.packQty);
}

// Imposta direttamente la quantità totale comprata (es. 500 g) invece del numero di confezioni.
export function setRowQty(week, key, qty) {
  const row = shoppingRows(week).find(r => r.key === key);
  if (!row) return;
  const packQty = row.packQty || 1;
  setRowPacks(week, key, Math.max(0, (+qty || 0)) / packQty);
}

export function addManualPurchase(week, pid, packs) {
  if (!product(pid) || packs <= 0) return;
  const id = 'man_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  state.manualPurchases.push({ id, pid, week, packs, status: 'todo' });
  return id;
}

export function removeManualPurchase(id) {
  const idx = state.manualPurchases.findIndex(m => m.id === id);
  if (idx < 0) return;
  const m = state.manualPurchases[idx];
  const key = 'm:' + id;
  const wasBought = (state.shoppingStatus[m.week] || {})[key] === 'bought';
  if (wasBought) {
    const p = product(m.pid);
    if (p) addStock(m.pid, -m.packs * rowUnit(m.week, key, p).packQty);
  }
  if (state.shoppingStatus[m.week]) delete state.shoppingStatus[m.week][key];
  if (state.rowOverrides?.[m.week]) delete state.rowOverrides[m.week][key];
  state.manualPurchases.splice(idx, 1);
}

export function substituteProduct(week, origPid, newPid) {
  if (!state.substitutions[week]) state.substitutions[week] = {};
  if (origPid === newPid) delete state.substitutions[week][origPid];
  else state.substitutions[week][origPid] = newPid;
}

export function swapMeals(dayA, slotA, personA, dayB, slotB, personB) {
  const a = state.plan[dayA].meals[slotA][personA];
  const b = state.plan[dayB].meals[slotB][personB];
  const t = a.recipe; a.recipe = b.recipe; b.recipe = t;
}

// Copia l'intero pasto fra i due profili creando una copia indipendente: dopo
// la copia ciascuno può cambiare ingredienti e quantità senza modificare l'altro.
export function copyMeal(dayIdx, slot, fromPerson, toPerson) {
  if (fromPerson === toPerson) return null;
  const source = mealRecipe(dayIdx, slot, fromPerson);
  if (!source) return null;
  const clean = {};
  for (const [pid, qty] of Object.entries(source.ingredients || {})) {
    if (product(pid) && +qty > 0) clean[pid] = Math.round(+qty);
  }
  if (!Object.keys(clean).length) return null;
  const id = 'custom_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  state.recipes[id] = {
    ...source,
    name: source.nameOverride || source.name,
    profile: toPerson,
    ingredients: clean,
    instructions: [...(source.instructionsOverride || source.instructions || [])],
    tags: [...(source.tags || [])],
    source: `Pasto copiato dal profilo ${fromPerson}`,
    custom: true,
  };
  changeMealRecipe(dayIdx, slot, toPerson, id);
  return id;
}

export function setMealRecipe(dayIdx, slot, person, recipeId) {
  if (state.recipes[recipeId]) state.plan[dayIdx].meals[slot][person].recipe = recipeId;
}

// Cambia la ricetta di un pasto tenendo allineata la dispensa: se il pasto risultava
// già consumato, rimette in dispensa gli ingredienti vecchi e scala quelli nuovi,
// altrimenti la dispensa resterebbe scalata per un piatto che non hai mangiato.
export function changeMealRecipe(dayIdx, slot, person, recipeId) {
  if (!state.recipes[recipeId]) return false;
  const wasConsumed = isConsumed(dayIdx, slot, person);
  if (wasConsumed) undoMeal(dayIdx, slot, person);
  setMealRecipe(dayIdx, slot, person, recipeId);
  if (wasConsumed) consumeMeal(dayIdx, slot, person);
  pruneCustomRecipes();
  return true;
}

// Ricetta personalizzata per un singolo pasto: nome, ingredienti e quantità decisi da te.
// Diventa una ricetta a tutti gli effetti, quindi entra in fabbisogno, spesa, dispensa,
// scongelamenti e valori nutrizionali come tutte le altre.
export function saveCustomRecipe(dayIdx, slot, person, { name, ingredients, cat, time, instructions }) {
  const base = mealRecipe(dayIdx, slot, person);
  const clean = {};
  for (const [pid, q] of Object.entries(ingredients || {})) {
    const v = Math.round(+q || 0);
    if (product(pid) && v > 0) clean[pid] = v;
  }
  if (!Object.keys(clean).length) return null;
  const id = 'custom_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  state.recipes[id] = {
    name: (name || '').trim() || `${base?.name || 'Pasto'} (personalizzato)`,
    cat: cat || base?.cat || 'Pranzo/Cena',
    profile: person,
    time: Math.max(1, Math.round(+time || base?.time || 15)),
    ingredients: clean,
    instructions: instructions && instructions.length ? instructions : (base?.instructions || []),
    tags: base?.tags ? [...base.tags] : [],
    storage: base?.storage || '',
    source: 'Ricetta personalizzata',
    custom: true,
  };
  changeMealRecipe(dayIdx, slot, person, id);
  return id;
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
  for (const [id, r] of Object.entries(state.recipes)) {
    if (r.custom && !used.has(id)) delete state.recipes[id];
  }
}

// --- consumo pasti ----------------------------------------------------------
// `portions` = {pid: frazione mangiata} (1 tutto, 0.5 metà, 0 avanzato tutto).
// Quello che non mangi non viene scalato dalla dispensa: resta lì come avanzo e
// viene riassorbito dai pasti successivi che prevedono lo stesso ingrediente.
export function consumeMeal(dayIdx, slot, person, portions = null) {
  if (isConsumed(dayIdx, slot, person)) return;
  if (isSkipped(dayIdx, slot, person)) return;   // prima va rimesso in programma
  const week = weekOfDay(dayIdx);
  const ing = mealIngredients(dayIdx, slot, person);
  const used = {};      // quantità effettivamente scalata (mai più di quanto c'era)
  const short = {};     // quanto mancava rispetto alla ricetta
  const left = {};      // quanto è avanzato e resta in dispensa
  for (const [pid0, q] of Object.entries(ing)) {
    const pid = effectivePid(pid0, week);
    const factor = portions && portions[pid0] !== undefined ? Math.min(1, Math.max(0, +portions[pid0])) : 1;
    const want = Math.round(q * factor);
    const leftQty = Math.round(q - want);
    const have = state.pantry[pid] || 0;
    const taken = Math.min(have, want);
    addStock(pid, -taken);
    used[pid] = taken;
    if (taken < want) short[pid] = want - taken;
    if (leftQty > 0) left[pid] = leftQty;
  }
  state.mealConsumption[mealKey(dayIdx, slot, person)] = {
    at: new Date().toISOString(), used,
    ...(Object.keys(short).length ? { short } : {}),
    ...(Object.keys(left).length ? { left } : {}),
  };
  for (const [pid, qty] of Object.entries(left)) addLeftover(pid, qty, dayIdx, slot, person);
  return Object.keys(left).length ? left : null;
}

export function undoMeal(dayIdx, slot, person) {
  const rec = state.mealConsumption[mealKey(dayIdx, slot, person)];
  if (!rec) return;
  for (const [pid, q] of Object.entries(rec.used)) addStock(pid, q);
  delete state.mealConsumption[mealKey(dayIdx, slot, person)];
  // Gli avanzi registrati da questo pasto non hanno più senso: il pasto non è più consumato.
  state.leftovers = (state.leftovers || []).filter(l => !(l.dayIdx === dayIdx && l.slot === slot && l.person === person));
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
export function skipMeal(dayIdx, slot, person, reason = 'fuori', outside = null) {
  const key = mealKey(dayIdx, slot, person);
  if (state.mealConsumption[key]) return false;   // già consumato: prima va annullato
  if (!state.mealSkips) state.mealSkips = {};
  const nut = mealNutrition(dayIdx, slot, person);
  state.mealSkips[key] = {
    at: new Date().toISOString(),
    reason,
    recipe: state.plan[dayIdx]?.meals?.[slot]?.[person]?.recipe || null,
    kcal: Math.round(nut.kcal),
    cost: nut.cost,
    ...(outside && (outside.kcal > 0 || outside.desc) ? { outside: { desc: outside.desc || '', kcal: Math.max(0, Math.round(+outside.kcal || 0)) } } : {}),
  };
  return true;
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

export function unskipMeal(dayIdx, slot, person) {
  if (state.mealSkips) delete state.mealSkips[mealKey(dayIdx, slot, person)];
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
    if (r.status !== 'pantry') plannedBuy[r.pid] = (plannedBuy[r.pid] || 0) + r.packs * r.packQty;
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
  const from = fromISO || weekStartISO(week);
  const rep = coverageReport(from, addDays(weekStartISO(week), 7));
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
    date,
    nextDate: t?.nextDate || addDays(date, cadence),
    confirmedAt: t?.confirmedAt || null,
    confirmed: !!t?.confirmedAt,
  };
}

export function setShoppingTrip(week, patch) {
  if (!state.shoppingTrips) state.shoppingTrips = {};
  const cur = shoppingTrip(week);
  const next = { date: cur.date, nextDate: cur.nextDate, confirmedAt: cur.confirmedAt, ...patch };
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
  const spent = rows.reduce((s, r) => s + (r.status === 'bought' ? r.cost : 0), 0);
  return {
    trip, ...rep, missing,
    pending,
    spent: Math.round(spent * 100) / 100,
    notCovered: missing.filter(m => !m.inList),
  };
}

export function confirmShoppingTrip(week) {
  return setShoppingTrip(week, { confirmedAt: new Date().toISOString() });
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
  const food = rows.reduce((s, r) => s + (r.status === 'pantry' ? 0 : r.cost), 0);
  const foodBought = rows.reduce((s, r) => s + (r.status === 'bought' ? r.cost : 0), 0);
  const casa = hh.reduce((s, r) => s + r.cost, 0);
  const casaBought = hh.reduce((s, r) => s + (r.status === 'bought' ? r.cost : 0), 0);

  let carryOver = 0;
  for (const r of rows) {
    if (r.status === 'pantry' || r.packs <= 0) continue;
    const boughtQty = r.packs * r.packQty;
    const leftover = Math.max(0, r.have + boughtQty - r.need);
    // solo la parte di avanzo che hai effettivamente pagato questa settimana
    const paidLeftover = Math.min(boughtQty, leftover);
    carryOver += (paidLeftover / r.packQty) * r.price;
  }

  return {
    food: Math.round(food * 100) / 100,
    foodBought: Math.round(foodBought * 100) / 100,
    casa: Math.round(casa * 100) / 100,
    casaBought: Math.round(casaBought * 100) / 100,
    total: Math.round((food + casa) * 100) / 100,
    totalBought: Math.round((foodBought + casaBought) * 100) / 100,
    carryOver: Math.round(carryOver * 100) / 100,
    consumedValue: Math.round((food - carryOver) * 100) / 100,
    hhItems: hh,
  };
}
