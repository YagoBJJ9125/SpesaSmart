// Motore casa & persona: cicli d'acquisto, righe spesa, proiezione scorte, azioni.
import { state } from '../core/store.js';
import { HOUSEHOLD_ITEMS, HOUSEHOLD_CATEGORIES } from '../data/household.js';
import { todayISO, addDays } from '../core/dom.js';
import { hhNextDue, householdDue, householdForecast, householdMonthlyEstimate } from './planner.js';

export { HOUSEHOLD_CATEGORIES, hhNextDue, householdDue, householdForecast, householdMonthlyEstimate };

export function hhDef(id) { return HOUSEHOLD_ITEMS.find(x => x.id === id) || null; }
export function hhState(id) { return state.household.items[id] || null; }

function packsOverride(week, id) {
  const w = state.household.packOverrides?.[week];
  return w ? w[id] : undefined;
}

const cents = (value) => Math.round((+value || 0) * 100);
const money = (valueCents) => Math.round(valueCents) / 100;

function householdLogId() {
  return 'hhlog_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function householdRowNetCents(week, rowKey) {
  return householdPurchaseLedger(week)
    .filter(x => x.rowKey === rowKey)
    .reduce((sum, x) => sum + Math.round(x.totalCents ?? cents(x.total)), 0);
}

function appendHouseholdPurchase({ week, rowKey, itemId, name, packs, unitPrice, source, adjustmentOf = null, totalCents: explicitTotalCents = null }) {
  if (!state.household.purchaseLog) state.household.purchaseLog = [];
  const unitPriceCents = cents(unitPrice);
  const totalCents = Number.isFinite(+explicitTotalCents)
    ? Math.round(+explicitTotalCents)
    : Math.round((+packs || 0) * unitPriceCents);
  const entry = {
    id: householdLogId(), week: +week, rowKey, itemId: itemId || null, name: name || rowKey,
    packs: +(+packs || 0).toFixed(2), unitPriceCents, totalCents,
    at: state.shoppingTrips?.[week]?.date || todayISO(), source: source || 'household',
    ...(adjustmentOf ? { adjustmentOf } : {}),
  };
  state.household.purchaseLog.push(entry);
  return entry;
}

export function householdPurchaseLedger(week) {
  return (state.household.purchaseLog || []).filter(x => +x.week === +week);
}

export function householdActualSpent(week) {
  return money(householdPurchaseLedger(week).reduce((sum, x) => sum + Math.round(x.totalCents ?? cents(x.total)), 0));
}

function latestHouseholdEntry(week, rowKey) {
  return householdPurchaseLedger(week).filter(x => x.rowKey === rowKey && !x.adjustmentOf).at(-1) || null;
}

// Righe spesa casa & persona per la settimana: articoli a catalogo in scadenza/ritardo + acquisti una tantum.
export function householdRows(week) {
  const due = householdDue(week).filter(r => r.inWeek || r.overdue);
  const rows = due.map(r => {
    const packs = packsOverride(week, r.id) ?? r.packs ?? 1;
    const unitPriceCents = cents(r.h.price || r.def.price);
    return {
      key: 'h:' + r.id, id: r.id, def: r.def, h: r.h, manual: false,
      due: r.due, overdue: r.overdue,
      packs, cost: money(Math.round(packs * unitPriceCents)),
      status: state.household.shoppingStatus[week + ':' + r.id] || 'todo',
      category: r.def.category,
    };
  });
  const visible = new Set(rows.map(r => r.id));
  for (const def of HOUSEHOLD_ITEMS) {
    const status = state.household.shoppingStatus[week + ':' + def.id];
    if (status !== 'bought' || visible.has(def.id)) continue;
    const h = hhState(def.id);
    if (!h) continue;
    const packs = packsOverride(week, def.id) ?? 1;
    rows.push({
      key: 'h:' + def.id, id: def.id, def, h, manual: false,
      due: null, overdue: false, packs,
      cost: money(Math.round(packs * cents(h.price || def.price))),
      status: 'bought', category: def.category,
    });
  }
  const manual = (state.household.manual || []).filter(m => m.week === week).map(m => ({
    key: 'hm:' + m.id, id: m.id, def: { name: m.name, category: 'Una tantum e manutenzione' }, h: null, manual: true,
    due: null, overdue: false, packs: 1, cost: money(cents(m.price)),
    status: m.status || 'todo', category: 'Una tantum e manutenzione',
  }));
  return [...rows, ...manual].sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
}

export function addManualHousehold(week, name, price) {
  if (!name || !(price >= 0)) return;
  const id = 'hman_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  if (!state.household.manual) state.household.manual = [];
  state.household.manual.push({ id, name, price: +price, week, status: 'todo' });
  return id;
}

export function removeManualHousehold(id) {
  const m = (state.household.manual || []).find(x => x.id === id);
  if (!m) return;
  if (m.status === 'bought') {
    const original = latestHouseholdEntry(m.week, 'hm:' + m.id);
    const totalCents = -householdRowNetCents(m.week, 'hm:' + m.id);
    appendHouseholdPurchase({
      week: m.week, rowKey: 'hm:' + m.id, itemId: m.id, name: m.name,
      packs: -1, unitPrice: +m.price || 0, source: 'manual-remove', adjustmentOf: original?.id || null, totalCents,
    });
  }
  state.household.manual = (state.household.manual || []).filter(x => x.id !== id);
}

// Cambia stato di una riga (catalogo o una tantum) individuata dalla sua key ('h:id' o 'hm:id').
export function cycleHouseholdRow(week, key, status) {
  if (key.startsWith('hm:')) {
    const id = key.slice(3);
    const m = (state.household.manual || []).find(x => x.id === id);
    if (m) {
      const prev = m.status || 'todo';
      m.status = status;
      if (status === 'bought' && prev !== 'bought') {
        const totalCents = cents(m.price) - householdRowNetCents(week, key);
        appendHouseholdPurchase({ week, rowKey: key, itemId: id, name: m.name, packs: 1, unitPrice: m.price, source: 'manual', totalCents });
      } else if (prev === 'bought' && status !== 'bought') {
        const original = latestHouseholdEntry(week, key);
        const totalCents = -householdRowNetCents(week, key);
        appendHouseholdPurchase({ week, rowKey: key, itemId: id, name: m.name, packs: -1, unitPrice: m.price, source: 'manual-reversal', adjustmentOf: original?.id || null, totalCents });
      }
    }
  } else {
    setHouseholdStatus(week, key.slice(2), status);
  }
}

export function householdWeekSummary(week) {
  const rows = householdRows(week);
  const remaining = money(rows.reduce((s, r) => s + (r.status === 'todo' ? cents(r.cost) : 0), 0));
  const actual = householdActualSpent(week);
  const projected = money(cents(actual) + cents(remaining));
  return { rows, actual, remaining, projected, bought: actual, total: projected };
}

export function setHouseholdPacks(week, id, packs) {
  packs = Math.max(0, Math.round(packs * 100) / 100);
  const wasBought = (state.household.shoppingStatus[week + ':' + id] || '') === 'bought';
  const h = hhState(id); const def = hhDef(id);
  if (!h || !def) return;
  const prevPacks = packsOverride(week, id) ?? 1;
  if (!state.household.packOverrides) state.household.packOverrides = {};
  if (!state.household.packOverrides[week]) state.household.packOverrides[week] = {};
  state.household.packOverrides[week][id] = packs;
  if (wasBought) {
    // ricalibra scorta già registrata come acquistata
    h.stockPacks = +(h.stockPacks - prevPacks + packs).toFixed(2);
    const original = latestHouseholdEntry(week, 'h:' + id);
    const unitPrice = h.price || def.price;
    const targetCents = Math.round(packs * cents(unitPrice));
    const totalCents = targetCents - householdRowNetCents(week, 'h:' + id);
    appendHouseholdPurchase({
      week, rowKey: 'h:' + id, itemId: id, name: def.name,
      packs: packs - prevPacks, unitPrice,
      source: 'packs-adjustment', adjustmentOf: original?.id || null, totalCents,
    });
    if (packs === 0) {
      state.household.shoppingStatus[week + ':' + id] = 'todo';
      delete state.household.packOverrides[week][id];
    }
  }
}

export function setHouseholdStatus(week, id, status) {
  const h = hhState(id); const def = hhDef(id);
  if (!h || !def) return;
  const key = week + ':' + id;
  const prev = state.household.shoppingStatus[key];
  state.household.shoppingStatus[key] = status;
  const packs = packsOverride(week, id) ?? 1;
  if (status === 'bought' && prev !== 'bought') {
    h.stockPacks = +(h.stockPacks + packs).toFixed(2);
    h.lastBuy = todayISO();
    const unitPrice = h.price || def.price;
    const totalCents = Math.round(packs * cents(unitPrice)) - householdRowNetCents(week, 'h:' + id);
    appendHouseholdPurchase({
      week, rowKey: 'h:' + id, itemId: id, name: def.name,
      packs, unitPrice, source: 'catalog', totalCents,
    });
  } else if (prev === 'bought' && status !== 'bought') {
    h.stockPacks = Math.max(0, +(h.stockPacks - packs).toFixed(2));
    const original = latestHouseholdEntry(week, 'h:' + id);
    const totalCents = -householdRowNetCents(week, 'h:' + id);
    appendHouseholdPurchase({
      week, rowKey: 'h:' + id, itemId: id, name: def.name,
      packs: -packs, unitPrice: h.price || def.price,
      source: 'reversal', adjustmentOf: original?.id || null, totalCents,
    });
  }
}

export function toggleHouseholdActive(id) {
  const h = hhState(id);
  if (h) h.active = !h.active;
}

// Proiezione scorte per ogni articolo attivo: giorni residui, prossima scadenza, se coperto dagli acquisti pianificati questa settimana.
export function householdProjection(week) {
  const rows = householdRows(week);
  const plannedIds = new Set(rows.filter(r => r.status !== 'skip').map(r => r.id));
  return HOUSEHOLD_ITEMS.filter(def => hhState(def.id)?.active).map(def => {
    const h = hhState(def.id);
    const dailyUse = h.monthlyUse > 0 ? h.monthlyUse / 30 : 0;
    const stockUnits = h.stockPacks * def.packQty;
    const daysLeft = dailyUse > 0 ? Math.floor(stockUnits / dailyUse) : Infinity;
    return {
      id: def.id, def, h,
      stockUnits: Math.round(stockUnits * 10) / 10,
      daysLeft: Number.isFinite(daysLeft) ? daysLeft : null,
      nextDue: hhNextDue(def.id),
      low: Number.isFinite(daysLeft) && daysLeft <= 7,
      empty: stockUnits <= 0,
      plannedThisWeek: plannedIds.has(def.id),
    };
  }).sort((a, b) => (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999));
}

// Guardia modifica manuale scorta casa (stessa logica della dispensa alimenti).
export function hhManualSetStock(id, packs, force) {
  const h = hhState(id); const def = hhDef(id);
  if (!h || !def) return null;
  const value = Math.max(0, Math.round(packs * 100) / 100);
  const tol = 0.3;
  if (!force && Math.abs(h.stockPacks - value) > tol) {
    return { expected: h.stockPacks, value };
  }
  h.stockPacks = value;
  return null;
}

export function householdWeekTotal(week) {
  return householdRows(week).reduce((s, r) => s + r.cost, 0);
}
