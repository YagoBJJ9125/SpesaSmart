const memory = new Map();
globalThis.localStorage = { getItem: k => memory.get(k) || null, setItem: (k, v) => memory.set(k, String(v)), removeItem: k => memory.delete(k) };
globalThis.window = { SpesaSmart: { goTo() {} } };
// Il fabbisogno parte dal giorno corrente: l'orologio va fissato al primo giorno
// del piano, altrimenti l'acqua attesa cala con il passare dei giorni reali.
const NativeDate = Date;
const now = new NativeDate('2026-08-09T10:00:00+02:00');
globalThis.Date = class extends NativeDate {
  constructor(...args) { super(...(args.length ? args : [now.getTime()])); }
  static now() { return now.getTime(); }
};

const assert = (ok, msg) => { if (!ok) throw new Error(msg); };
const store = await import('../js/core/store.js');
const planner = await import('../js/engine/planner.js');
store.loadState();
assert(planner.configurePlan('2026-08-09', 1).ok, 'Configurazione test non riuscita.');

const day = 0, slot = 'breakfast', person = 'f';
const recipeId = store.state.plan[day].meals[slot][person].recipe;
const other = store.state.plan.findIndex((d, i) => i > day && d.meals?.[slot]?.f?.recipe === recipeId);
const renamed = planner.renameMeal(day, slot, person, 'Colazione speciale');
assert(renamed.ok && store.state.plan[day].meals[slot][person].nameOverride === 'Colazione speciale', 'Nome pasto non isolato.');
if (other >= 0) assert(!store.state.plan[other].meals[slot].f.nameOverride, 'Il nome ha modificato un altro pasto.');

const ingredients = planner.mealIngredients(day, slot, person);
const saved = planner.saveCustomRecipe(day, slot, person, { name: 'Ricetta salvata', ingredients });
assert(saved, 'Ricetta personalizzata non salvata.');
const customId = store.state.plan[day].meals[slot][person].recipe;
planner.setMealRecipe(day, slot, person, recipeId);
planner.pruneCustomRecipes();
assert(store.state.recipes[customId]?.library === true, 'Ricetta salvata eliminata dalla libreria.');

assert(planner.weekNeeds(1).water === 28000, 'Acqua settimanale non calcolata come 28 L.');
console.log(JSON.stringify({ renamed: true, reusableRecipe: customId, waterMlWeek: planner.weekNeeds(1).water }));
