import assert from 'node:assert/strict';

const memory = new Map();
globalThis.localStorage = {
  getItem: key => memory.get(key) ?? null,
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: key => memory.delete(key),
};

const store = await import('../js/core/store.js');
const calc = await import('../js/engine/calc.js');
const structure = await import('../js/engine/recipe-structure.js');
store.loadState();

const legacy = {
  ingredients: { pasta: 100, tomato: 80, oil: 10 },
  instructions: ['Cuoci la pasta.', 'Condisci.'],
};
const legacyNutrition = calc.recipeNutrition(legacy);
assert.deepEqual(structure.recipeIngredientTotals(legacy), legacy.ingredients);
assert.equal(structure.recipeCourseList(legacy)[0].role, 'single');
assert.deepEqual(structure.recipeInstructions(legacy), legacy.instructions);

const courses = [
  { id: 'first', role: 'first', name: 'Primo', ingredients: { pasta: 100, tomato: 80, oil: 5 } },
  { id: 'side', role: 'side', name: 'Contorno', ingredients: { salad: 150, oil: 5 } },
];
const structured = structure.withRecipeCourses({ instructions: legacy.instructions }, courses);
assert.deepEqual(structured.ingredients, { pasta: 100, tomato: 80, oil: 10, salad: 150 });
assert.equal(structure.recipeIngredientTotals(structured).oil, 10, 'Lo stesso ingrediente in due portate deve essere sommato una sola volta per portata.');
assert.equal(structure.recipeCourseList(structured).find(c => c.role === 'side').ingredients.salad, 150);

const flatEquivalent = { ingredients: structured.ingredients };
assert.deepEqual(calc.recipeNutrition(structured), calc.recipeNutrition(flatEquivalent), 'Le portate devono produrre gli stessi totali della ricetta aggregata.');
assert.equal(calc.recipeNutrition(legacy).kcal, legacyNutrition.kcal, 'Una ricetta legacy non deve cambiare risultato.');

const cloned = structure.cloneCourses(structured.courses);
cloned[0].ingredients.pasta = 50;
assert.equal(structured.courses[0].ingredients.pasta, 100, 'La copia delle portate deve essere indipendente.');

// Integrazione completa: editor -> piano -> copia profilo -> consumo/annullo.
store.resetAll();
store.state.settings.planStartDate = '2026-08-07';
const planner = await import('../js/engine/planner.js');
const customId = planner.saveCustomRecipe(0, 'lunch', 'f', {
  name: 'Riso con contorno separato', cat: 'Pranzo/Cena', time: 20,
  courses: [
    { id: 'first_1', role: 'first', name: 'Primo', ingredients: { rice: 100, oil: 5 } },
    { id: 'side_1', role: 'side', name: 'Contorno', ingredients: { salad: 150, oil: 5 } },
  ],
  ingredients: { rice: 100, salad: 150, oil: 10 },
  instructions: ['Cuoci il riso.', 'Condisci il contorno a parte.'],
});
assert.ok(customId, 'La ricetta strutturata non e stata salvata nel piano.');
assert.deepEqual(store.state.recipes[customId].ingredients, { rice: 100, oil: 10, salad: 150 });
const served = planner.mealIngredients(0, 'lunch', 'f');
assert.ok(served.rice > 0 && served.salad > 0 && served.oil > 0, 'Le portate non alimentano i quantitativi del pasto.');

const copiedId = planner.copyMeal(0, 'lunch', 'f', 'e');
assert.ok(copiedId && store.state.recipes[copiedId].courses.length === 2, 'La copia fra profili perde le portate.');
store.state.recipes[copiedId].courses[0].ingredients.rice = 50;
assert.equal(store.state.recipes[customId].courses[0].ingredients.rice, 100, 'Le portate copiate non sono indipendenti.');

for (const [pid, qty] of Object.entries(served)) store.setStock(pid, qty + 500);
const before = Object.fromEntries(Object.keys(served).map(pid => [pid, store.state.pantry[pid]]));
const consumed = planner.consumeMeal(0, 'lunch', 'f', null, new Date('2026-08-07T23:00:00'));
assert.equal(consumed.ok, true, 'Il consumo della ricetta a portate e fallito.');
for (const [pid, qty] of Object.entries(served)) assert.equal(store.state.pantry[pid], before[pid] - qty, `Consumo errato per ${pid}.`);
assert.equal(planner.undoMeal(0, 'lunch', 'f').ok, true, 'Annullo della ricetta a portate fallito.');
for (const pid of Object.keys(served)) assert.equal(store.state.pantry[pid], before[pid], `Annullo non atomico per ${pid}.`);

// Correzione storica: una mancanza restituisce dettaglio e non muta il fatto.
assert.equal(planner.consumeMeal(0, 'lunch', 'f', null, new Date('2026-08-07T23:00:00')).ok, true);
store.setStock('almonds', 0);
const historicalBefore = JSON.stringify({ pantry: store.state.pantry, recipe: store.state.plan[0].meals.lunch.f.recipe, rec: store.state.mealConsumption['0:lunch:f'] });
const historicalPayload = {
  name: 'Riso, contorno e mandorle', cat: 'Pranzo/Cena', time: 20,
  courses: [
    { id: 'first_1', role: 'first', name: 'Primo', ingredients: { rice: 100, oil: 5 } },
    { id: 'side_1', role: 'side', name: 'Contorno', ingredients: { salad: 150, almonds: 30, oil: 5 } },
  ],
  ingredients: { rice: 100, salad: 150, almonds: 30, oil: 10 }, instructions: [],
};
let historicalEdit = planner.saveCustomRecipe(0, 'lunch', 'f', historicalPayload, { detailed: true });
assert.equal(historicalEdit.ok, false);
assert.equal(historicalEdit.code, 'stock');
assert.ok(historicalEdit.missing.some(x => x.pid === 'almonds'));
assert.equal(JSON.stringify({ pantry: store.state.pantry, recipe: store.state.plan[0].meals.lunch.f.recipe, rec: store.state.mealConsumption['0:lunch:f'] }), historicalBefore,
  'Il fallimento della correzione storica non e atomico.');
store.setStock('almonds', 500);
historicalEdit = planner.saveCustomRecipe(0, 'lunch', 'f', historicalPayload, { detailed: true });
assert.equal(historicalEdit.ok, true, 'La correzione storica non riparte dopo avere riallineato la dispensa.');

const invalidCourse = planner.saveCustomRecipe(1, 'lunch', 'f', {
  name: 'Pid non valido', courses: [{ id: 'first', role: 'first', ingredients: { rice: 100, ghost_pid: 20 } }],
}, { detailed: true });
assert.equal(invalidCourse.code, 'product', 'Un pid inesistente e rientrato dai corsi aggregati.');
assert.equal(planner.weekNeeds(1).ghost_pid, undefined, 'Il pid inesistente e entrato nel fabbisogno senza riga spesa.');

console.log(JSON.stringify({ legacy: 'compatible', courses: structured.courses.map(c => c.role), duplicateOil: structured.ingredients.oil, nutrition: 'stable', plannerFlow: 'ok' }, null, 2));
