const memory = new Map();
globalThis.localStorage = {
  getItem: key => memory.has(key) ? memory.get(key) : null,
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: key => memory.delete(key),
};
globalThis.window = {};

const assert = (condition, message) => { if (!condition) throw new Error(message); };
const store = await import('../js/core/store.js');
const { systemConsistencyReport } = await import('../js/engine/consistency.js');

store.resetAll();
const clean = systemConsistencyReport(1);
assert(clean.ok, `Lo stato iniziale contiene incoerenze bloccanti: ${clean.danger.map(x => x.code).join(', ')}`);

store.state.pantry.chicken = -10;
assert(systemConsistencyReport(1).danger.some(x => x.code === 'pantry-quantity'), 'Scorta negativa non rilevata.');
store.state.pantry.chicken = 0;

const recipeId = 'f_chicken_lemon';
const original = store.state.recipes[recipeId];
store.state.recipes[recipeId] = {
  ...original,
  ingredients: { ...original.ingredients, chicken: 1 },
  courses: [{ id: 'second_1', role: 'second', name: 'Secondo', ingredients: { chicken: 200 } }],
};
assert(systemConsistencyReport(1).danger.some(x => x.code === 'course-totals'), 'Totale portate incoerente non rilevato.');
store.state.recipes[recipeId] = original;

store.state.purchaseLog.push(
  { id: 'duplicate-test', week: 1, pid: 'chicken', totalCents: 100 },
  { id: 'duplicate-test', week: 1, pid: 'chicken', totalCents: 100 },
);
assert(systemConsistencyReport(1).danger.some(x => x.code === 'ledger-duplicate'), 'ID ledger duplicato non rilevato.');

console.log(JSON.stringify({ clean: clean.ok, detected: ['pantry-quantity', 'course-totals', 'ledger-duplicate'] }, null, 2));
