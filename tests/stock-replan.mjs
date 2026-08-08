const memory = new Map();
globalThis.localStorage = {
  getItem: key => memory.get(key) || null,
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: key => memory.delete(key),
};
globalThis.window = {};

const assert = (condition, message) => { if (!condition) throw new Error(message); };
const NativeDate = Date;
const now = new NativeDate('2026-08-08T12:38:00+02:00');
globalThis.Date = class extends NativeDate {
  constructor(...args) { super(...(args.length ? args : [now.getTime()])); }
  static now() { return now.getTime(); }
};

const store = await import('../js/core/store.js');
const planner = await import('../js/engine/planner.js');
store.loadState();
planner.configurePlan('2026-08-08', 1);

for (const p of store.state.products) store.setStock(p.id, 0);
store.setStock('salad', 200);
store.setStock('bread', 40);
store.setStock('eggs', 1);
store.state.recipes.test_stock_f = {
  name: 'Test Federico', cat: 'Test scorte', profile: 'f', time: 1,
  ingredients: { salad: 150, bread: 40 }, instructions: [], tags: [], custom: true,
};
store.state.recipes.test_stock_e = {
  name: 'Test Emanuela', cat: 'Test scorte', profile: 'e', time: 1,
  ingredients: { salad: 150, eggs: 1 }, instructions: [], tags: [], custom: true,
};
planner.setMealRecipe(0, 'lunch', 'f', 'test_stock_f');
planner.setMealRecipe(0, 'lunch', 'e', 'test_stock_e');

const result = planner.reconcilePlanToPantry(0, now);
const f = planner.mealIngredients(0, 'lunch', 'f');
const e = planner.mealIngredients(0, 'lunch', 'e');
assert(f.salad === 100 && e.salad === 100, `Insalata non ripartita equamente: ${f.salad}/${e.salad}.`);
assert(f.bread === 40 && e.eggs === 1, 'Gli ingredienti personali sono stati alterati.');
assert(result.changes.some(x => x.adjusted), 'La ripartizione non è stata registrata come modifica automatica.');

const manualChicken = store.createManualProduct({
  name: 'Pollo ruspante', category: 'Carne', unit: 'g', packQty: 200, price: 4,
  nutritionKnown: true, nutrition: { kcal: 120, protein: 23, carbs: 0, fiber: 0, satFat: 1 },
  initialStock: 200,
});
assert(manualChicken.ok, 'Prodotto manuale non creato.');
planner.reconcilePlanToPantry(0, now);
assert(store.state.substitutions[1].chicken === manualChicken.product.id,
  'Il prodotto manuale equivalente non è entrato nel ricalcolo delle ricette.');

// Con una spesa confermata, ogni pasto futuro deve essere coperto oppure marcato
// esplicitamente impossibile; mai presentato come fattibile mentre manca stock.
store.state.shoppingTrips[1] = { date: '2026-08-08', nextDate: '2026-08-15', confirmedAt: now.toISOString() };
planner.reconcilePlanToPantry(0, now);
const report = planner.weekCoverage(1).coverage;
for (let day = 0; day < 7; day++) for (const slot of planner.MEAL_SLOTS) for (const person of ['f', 'e']) {
  const meal = store.state.plan[day].meals[slot][person];
  const cov = report[`${day}:${slot}:${person}`];
  if (planner.mealMoment(day, slot) > now && cov?.status === 'missing') assert(meal.stockBlocked, `Pasto mancante non bloccato: ${day}:${slot}:${person}`);
}

console.log(JSON.stringify({ fairSalad: [f.salad, e.salad], manualSubstitution: manualChicken.product.id, changes: result.changes.length, invariant: 'covered-or-blocked' }, null, 2));
