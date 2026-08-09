const memory = new Map();
globalThis.localStorage = {
  getItem: key => memory.get(key) || null,
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: key => memory.delete(key),
};
globalThis.window = {};

const NativeDate = Date;
const now = new NativeDate('2026-08-09T10:00:00+02:00');
globalThis.Date = class extends NativeDate {
  constructor(...args) { super(...(args.length ? args : [now.getTime()])); }
  static now() { return now.getTime(); }
};

const assert = (condition, message) => { if (!condition) throw new Error(message); };
const store = await import('../js/core/store.js');
const planner = await import('../js/engine/planner.js');
store.loadState();
planner.configurePlan('2026-08-06', 1);
for (const p of store.state.products) store.setStock(p.id, 0);
store.setStock('bread', 100);
for (const day of store.state.plan) for (const slot of planner.MEAL_SLOTS) {
  for (const person of ['f', 'e']) day.meals[slot][person].recipe = null;
}
store.state.recipes.coverage_window = {
  name: 'Test copertura giro', cat: 'Test', profile: 'f', time: 1,
  ingredients: { bread: 100 }, instructions: [], tags: [], custom: true,
};
planner.setMealRecipe(0, 'lunch', 'f', 'coverage_window');
planner.setMealRecipe(4, 'lunch', 'f', 'coverage_window');
store.state.shoppingTrips[1] = { date: '2026-08-06', nextDate: '2026-08-13', confirmedAt: now.toISOString() };

const fromToday = planner.weekCoverageSummary(1, '2026-08-09');
assert(fromToday.fromISO === '2026-08-09' && fromToday.toISO === '2026-08-13', 'Finestra del giro errata.');
assert(fromToday.missing.length === 0, 'Il pasto già trascorso è stato contato nella mancanza residua.');
assert(planner.weekNeeds(1).bread === 100, 'Il fabbisogno generale non segue la finestra residua.');

const wholeTrip = planner.weekCoverageSummary(1, '2026-08-06');
assert(wholeTrip.missing.some(row => row.pid === 'bread' && row.missing === 100), 'Il controllo dell’intero giro non rileva la quantità attesa.');

console.log(JSON.stringify({ fromToday: fromToday.fromISO, to: fromToday.toISO, remainingMissing: fromToday.missing.length, wholeTripMissing: wholeTrip.missing.find(row => row.pid === 'bread')?.missing || 0 }));
