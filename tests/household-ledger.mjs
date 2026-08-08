const memory = new Map();
globalThis.localStorage = {
  getItem: key => memory.has(key) ? memory.get(key) : null,
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: key => memory.delete(key),
};
globalThis.window = {};

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

const store = await import('../js/core/store.js');
const household = await import('../js/engine/household.js');
const { HOUSEHOLD_ITEMS } = await import('../js/data/household.js');

store.resetAll();
const def = HOUSEHOLD_ITEMS[0];
const h = store.state.household.items[def.id];
h.active = true;
h.stockPacks = 0;
h.price = def.price;

household.setHouseholdStatus(1, def.id, 'bought');
assert(household.householdActualSpent(1) === def.price, 'La spesa casa reale scompare quando la riga non e piu dovuta.');
assert(store.state.household.purchaseLog.length === 1, 'Acquisto casa non registrato una sola volta.');
assert(household.householdRows(1).some(r => r.id === def.id && r.status === 'bought'),
  'La riga casa comprata scompare prima di poter essere corretta o annullata.');

household.setHouseholdPacks(1, def.id, 1.5);
assert(household.householdActualSpent(1) === Math.round(def.price * 100 * 1.5) / 100, 'La mezza confezione introduce deriva di centesimi.');
household.setHouseholdPacks(1, def.id, 2);
assert(household.householdActualSpent(1) === +(def.price * 2).toFixed(2), 'La correzione confezioni non aggiorna il ledger in centesimi.');
const afterReload = household.householdActualSpent(1);
store.importState(store.exportState());
assert(household.householdActualSpent(1) === afterReload, 'Il ledger casa non sopravvive al reload.');

household.setHouseholdStatus(1, def.id, 'todo');
assert(household.householdActualSpent(1) === 0, 'La rettifica di un acquisto casa non azzera il netto.');
assert(store.state.household.items[def.id].stockPacks === 0, 'La rettifica lascia scorta casa fantasma.');

const manualId = household.addManualHousehold(1, 'Filtro cappa', 7.35);
household.cycleHouseholdRow(1, `hm:${manualId}`, 'bought');
assert(household.householdActualSpent(1) === 7.35, 'Acquisto una tantum non contabilizzato.');
household.removeManualHousehold(manualId);
assert(household.householdActualSpent(1) === 0, 'Rimozione una tantum comprata lascia un costo orfano.');

const summary = household.householdWeekSummary(1);
assert(summary.projected === +(summary.actual + summary.remaining).toFixed(2), 'Actual + remaining non coincide con projected per casa/persona.');

console.log(JSON.stringify({
  catalogItem: def.id,
  ledgerLines: store.state.household.purchaseLog.length,
  actual: summary.actual,
  remaining: summary.remaining,
  projected: summary.projected,
}, null, 2));
