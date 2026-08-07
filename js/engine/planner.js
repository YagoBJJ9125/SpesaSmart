// Motore del piano: date, fabbisogni, copertura dispensa, lista spesa, proiezioni.
import { state, product, addStock, setStock } from '../core/store.js';
import { recipeNutrition, slotScale, mealKey, isConsumed } from './calc.js';
import { MEAL_SLOTS } from '../data/plan.js';
import { SUB_GROUPS } from '../data/products.js';
import { HOUSEHOLD_ITEMS } from '../data/household.js';
import { todayISO, addDays, daysBetween } from '../core/dom.js';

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

// --- fabbisogno settimanale -------------------------------------------------
// Ritorna il fabbisogno dei pasti NON ancora consumati della settimana.
export function weekNeeds(week) {
  const needs = {};
  for (let d = (week - 1) * 7; d < week * 7; d++) {
    for (const slot of MEAL_SLOTS) {
      for (const person of ['f', 'e']) {
        if (isConsumed(d, slot, person)) continue;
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
        if (isConsumed(d, slot, person)) continue;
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
    const have = state.pantry[pid] || 0;
    const missing = Math.max(0, info.need - have);
    let packs = missing > 0 ? Math.ceil(missing / p.packQty) : 0;
    const key = 'p:' + pid;
    if (packsW[key] !== undefined) packs = packsW[key];
    if (info.need > 0 || packs > 0) {
      rows.push({
        key, pid, p,
        need: Math.round(info.need), have: Math.round(have), missing: Math.round(missing),
        packs, cost: +(packs * p.price).toFixed(2),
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
    rows.push({
      key, pid: m.pid, p, need: 0, have: state.pantry[m.pid] || 0, missing: 0,
      packs: m.packs, cost: +(m.packs * p.price).toFixed(2),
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

  const qty = row.packs * row.p.packQty;
  if (status === 'bought' && prev !== 'bought') {
    addStock(row.pid, qty);
    state.purchaseLog.push({ pid: row.pid, qty, at: todayISO(), week });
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
  if (wasBought) addStock(row.pid, -row.packs * row.p.packQty); // storna vecchia quantità
  if (key.startsWith('m:')) {
    const m = state.manualPurchases.find(x => 'm:' + x.id === key);
    if (m) m.packs = packs;
  } else {
    if (!state.packOverrides[week]) state.packOverrides[week] = {};
    state.packOverrides[week][key] = packs;
  }
  if (wasBought) addStock(row.pid, packs * row.p.packQty);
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
    if (p) addStock(m.pid, -m.packs * p.packQty);
  }
  if (state.shoppingStatus[m.week]) delete state.shoppingStatus[m.week][key];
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

export function setMealRecipe(dayIdx, slot, person, recipeId) {
  if (state.recipes[recipeId]) state.plan[dayIdx].meals[slot][person].recipe = recipeId;
}

// --- consumo pasti ----------------------------------------------------------
export function consumeMeal(dayIdx, slot, person) {
  if (isConsumed(dayIdx, slot, person)) return;
  const week = weekOfDay(dayIdx);
  const ing = mealIngredients(dayIdx, slot, person);
  const used = {};      // quantità effettivamente scalata (mai più di quanto c'era)
  const short = {};     // quanto mancava rispetto alla ricetta
  for (const [pid0, q] of Object.entries(ing)) {
    const pid = effectivePid(pid0, week);
    const have = state.pantry[pid] || 0;
    const taken = Math.min(have, q);
    addStock(pid, -taken);
    used[pid] = taken;
    if (taken < q) short[pid] = q - taken;
  }
  state.mealConsumption[mealKey(dayIdx, slot, person)] = {
    at: new Date().toISOString(), used,
    ...(Object.keys(short).length ? { short } : {}),
  };
}

export function undoMeal(dayIdx, slot, person) {
  const rec = state.mealConsumption[mealKey(dayIdx, slot, person)];
  if (!rec) return;
  for (const [pid, q] of Object.entries(rec.used)) addStock(pid, q);
  delete state.mealConsumption[mealKey(dayIdx, slot, person)];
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
    if (r.status !== 'pantry') plannedBuy[r.pid] = (plannedBuy[r.pid] || 0) + r.packs * r.p.packQty;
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
    const boughtQty = r.packs * r.p.packQty;
    const leftover = Math.max(0, r.have + boughtQty - r.need);
    // solo la parte di avanzo che hai effettivamente pagato questa settimana
    const paidLeftover = Math.min(boughtQty, leftover);
    carryOver += (paidLeftover / r.p.packQty) * r.p.price;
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
