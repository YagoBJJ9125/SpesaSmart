const memory = new Map();
globalThis.localStorage = {
  getItem: key => memory.has(key) ? memory.get(key) : null,
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: key => memory.delete(key),
};

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};
globalThis.window = { SpesaSmart: { goTo: () => {} } };

const store = await import('../js/core/store.js');
const planData = await import('../js/data/plan.js');
const planner = await import('../js/engine/planner.js');
const now = new Date('2026-08-08T12:38:00');

store.loadState();
const setup = planner.configurePlan('2026-08-07', 1);
assert(setup.ok, 'Configurazione del 07/08 non riuscita.');
for (const p of store.state.products) store.setStock(p.id, Math.max(5000, p.packQty * 20));

let changed = planner.changeMealRecipe(0, 'lunch', 'f', 'f_rice_chicken', now);
assert(changed.ok, 'Cambio del pranzo storico non riuscito.');
changed = planner.changeMealRecipe(0, 'dinner', 'f', 'f_eggs_tomato', now);
assert(changed.ok, 'Cambio della cena storica non riuscito.');

const beforeToday = [
  store.state.plan[1].meals.lunch.f.recipe,
  store.state.plan[1].meals.dinner.f.recipe,
];
const farFutureBefore = JSON.stringify(store.state.plan.slice(2));
const lunch = planner.consumeMeal(0, 'lunch', 'f', null, now);
assert(lunch.ok, 'Conferma del pranzo del 07/08 non riuscita.');
const dinner = planner.consumeMeal(0, 'dinner', 'f', null, now);
assert(dinner.ok, 'Conferma della cena del 07/08 non riuscita.');
changed = planner.changeMealRecipe(0, 'lunch', 'e', 'e_chicken_veg', now);
assert(changed.ok, 'Preparazione del test parziale non riuscita.');
const partialPortions = Object.fromEntries(Object.keys(planner.mealIngredients(0, 'lunch', 'e')).map(pid => [pid, 1]));
partialPortions.chicken = 0.5;
const partial = planner.consumeMeal(0, 'lunch', 'e', partialPortions, now);
assert(partial.ok && partial.left?.chicken > 0, 'Il consumo parziale non ha registrato l’avanzo.');
const changedPartial = planner.changeMealRecipe(0, 'lunch', 'e', 'e_chicken_lemon', now);
assert(changedPartial.ok, 'Il cambio della ricetta consumata parzialmente non è riuscito.');
assert(store.state.mealConsumption['0:lunch:e'].portions?.chicken === 0.5,
  'Il cambio ricetta ha perso la frazione consumata.');
assert(store.state.mealConsumption['0:lunch:e'].left?.chicken > 0,
  'Il cambio ricetta ha perso l’avanzo del consumo parziale.');
const afterToday = [
  store.state.plan[1].meals.lunch.f.recipe,
  store.state.plan[1].meals.dinner.f.recipe,
];
assert(JSON.stringify(store.state.plan.slice(2)) === farFutureBefore,
  'La conferma di ieri ha rimescolato giorni oltre domani.');

for (const slot of ['lunch', 'dinner']) {
  const main = planner.mainMealIngredients(planner.mealRecipe(1, slot, 'f'));
  assert(!main.includes('chicken') && !main.includes('peppers') && !main.includes('eggs'),
    `L'08/08 ${slot} ripete un ingrediente del 07/08: ${main.join(', ')}.`);
}

const dinnerEarly = planner.consumeMeal(1, 'dinner', 'e', null, now);
assert(!dinnerEarly.ok && dinnerEarly.code === 'too-early', 'La cena di oggi è confermabile alle 12:38.');
const futureBreakfast = planner.consumeMeal(2, 'breakfast', 'e', null, now);
assert(!futureBreakfast.ok && futureBreakfast.code === 'future', 'Un pasto futuro è confermabile.');
const futureSkip = planner.skipMeal(1, 'dinner', 'e', 'fuori', null, now);
assert(!futureSkip.ok && futureSkip.code === 'too-early', 'La cena di oggi è segnabile come saltata alle 12:38.');

store.setStock('salmon', 0);
const recipeBeforeFailedChange = store.state.plan[0].meals.dinner.f.recipe;
const consumptionBeforeFailedChange = JSON.stringify(store.state.mealConsumption['0:dinner:f']);
const pantryBeforeFailedChange = JSON.stringify(store.state.pantry);
const failedConsumedChange = planner.changeMealRecipe(0, 'dinner', 'f', 'f_salmon', now);
assert(!failedConsumedChange.ok && failedConsumedChange.code === 'stock' && failedConsumedChange.rolledBack,
  'Il cambio di un pasto consumato senza scorte non è stato annullato atomicamente.');
assert(store.state.plan[0].meals.dinner.f.recipe === recipeBeforeFailedChange, 'La ricetta consumata è cambiata dopo il rollback.');
assert(JSON.stringify(store.state.mealConsumption['0:dinner:f']) === consumptionBeforeFailedChange,
  'Lo storico consumato è cambiato dopo il rollback.');
assert(JSON.stringify(store.state.pantry) === pantryBeforeFailedChange, 'La dispensa è cambiata dopo il rollback.');

const consumedSwap = planner.swapMeals(0, 'dinner', 'f', 2, 'dinner', 'f');
assert(!consumedSwap.ok && consumedSwap.code === 'recorded', 'Un pasto consumato è ancora scambiabile.');

const required = planner.mealIngredients(1, 'lunch', 'e');
const firstPid = Object.keys(required)[0];
const effectivePid = planner.effectivePid(firstPid, 1);
store.setStock(effectivePid, 0);
const pantryBefore = JSON.stringify(store.state.pantry);
const shortage = planner.consumeMeal(1, 'lunch', 'e', null, now);
assert(!shortage.ok && shortage.code === 'stock' && shortage.missing.length, 'La carenza non è stata rilevata.');
assert(!store.state.mealConsumption['1:lunch:e'], 'Un pasto senza scorte è stato segnato come consumato.');
assert(JSON.stringify(store.state.pantry) === pantryBefore, 'La dispensa è cambiata dopo un controllo fallito.');

const dateBefore = store.state.settings.planStartDate;
const blockedSetup = planner.configurePlan('2026-08-08', 2);
assert(!blockedSetup.ok && blockedSetup.code === 'history', 'La configurazione non è bloccata dopo lo storico.');
assert(store.state.settings.planStartDate === dateBefore, 'La data è cambiata nonostante il blocco.');
const undoDinner = planner.undoMeal(0, 'dinner', 'f', now);
assert(undoDinner.ok, 'Annullamento della cena storica non riuscito.');
assert(store.state.plan[1].meals.dinner.f.recipe === beforeToday[1],
  'Annullare il fatto storico non ha ripristinato il piano futuro di base.');

store.resetAll();
assert(planner.configurePlan('2026-08-07', 1).ok, 'Setup del test baseline custom non riuscito.');
for (const p of store.state.products) store.setStock(p.id, Math.max(5000, p.packQty * 20));
const customBaselineId = planner.saveCustomRecipe(1, 'dinner', 'f', {
  name: 'Pollo e zucchine personalizzato',
  ingredients: { chicken: 200, zucchini: 220, oil: 10, spices: 2 },
  cat: 'Pranzo/Cena', time: 20, instructions: ['Cuoci pollo e zucchine.'],
});
assert(customBaselineId && store.state.plan[1].meals.dinner.f.recipe === customBaselineId,
  'La ricetta custom di base non è stata salvata.');
assert(planner.changeMealRecipe(0, 'dinner', 'f', 'f_chicken_lemon', now).ok, 'Cambio storico per baseline custom non riuscito.');
assert(planner.consumeMeal(0, 'dinner', 'f', null, now).ok, 'Conferma storica per baseline custom non riuscita.');
assert(store.state.plan[1].meals.dinner.f.recipe !== customBaselineId
  && Object.values(store.state.autoPlanBaseline).includes(customBaselineId),
  'Il ripianificatore non ha conservato la provenienza della ricetta custom.');
const triggerCurrent = store.state.plan[2].meals.lunch.f.recipe;
const triggerRecipe = triggerCurrent === 'f_pasta_ceci' ? 'f_pasta_tuna' : 'f_pasta_ceci';
assert(planner.changeMealRecipe(2, 'lunch', 'f', triggerRecipe, now).ok, 'Modifica che attiva prune non riuscita.');
assert(store.state.recipes[customBaselineId], 'La pulizia ha eliminato una baseline custom ancora necessaria.');
assert(planner.undoMeal(0, 'dinner', 'f', now).ok, 'Undo per baseline custom non riuscito.');
assert(store.state.plan[1].meals.dinner.f.recipe === customBaselineId,
  'Undo non ha ripristinato la ricetta custom conservata.');

store.resetAll();
assert(planner.configurePlan('2026-08-07', 1).ok, 'Configurazione del piano di consumo non riuscita.');
const zeroPortions = Object.fromEntries(Object.keys(planner.mealIngredients(0, 'lunch', 'f')).map(pid => [pid, 0]));
const ghostLeftovers = planner.consumeMeal(0, 'lunch', 'f', zeroPortions, now);
assert(!ghostLeftovers.ok && ghostLeftovers.code === 'stock', 'Sono stati creati avanzi senza scorte reali.');
assert(store.state.leftovers.length === 0 && !store.state.mealConsumption['0:lunch:f'],
  'Il tentativo senza scorte ha mutato avanzi o storico.');
const invalidPortions = { ...zeroPortions, [Object.keys(zeroPortions)[0]]: Number.NaN };
const invalidPartial = planner.consumeMeal(0, 'lunch', 'f', invalidPortions, now);
assert(!invalidPartial.ok && invalidPartial.code === 'portions', 'Una frazione non numerica è stata accettata.');

store.state.pantry = { chicken: 777 };
store.state.pantryExpected = { chicken: 777 };
const purchasedRow = planner.shoppingRows(1).find(row => row.kind === 'plan' && row.packs > 0);
assert(purchasedRow, 'Nessuna riga disponibile per il test della spesa.');
planner.setRowStatus(1, purchasedRow.key, 'bought');
planner.confirmShoppingTrip(1);
const boughtProjection = planner.pantryProjection(1)[purchasedRow.pid];
assert(boughtProjection.endWithBuy === boughtProjection.endNoBuy,
  'La proiezione sta contando due volte una quantità già acquistata.');
const pantryAfterShopping = JSON.stringify(store.state.pantry);
const purchaseCount = store.state.purchaseLog.length;
const baseWeek3First = planData.BASE_PLAN[14].meals.lunch.f.recipe;
const rotated = planner.configurePlan('2026-08-08', 3);
assert(rotated.ok, 'Configurazione dalla settimana 3 non riuscita.');
assert(store.state.plan[0].meals.lunch.f.recipe === baseWeek3First, 'Rotazione della settimana 3 errata.');
assert(JSON.stringify(store.state.pantry) === pantryAfterShopping, 'La configurazione ha alterato la spesa già entrata in dispensa.');
assert(store.state.purchaseLog.length === purchaseCount, 'La configurazione ha alterato lo storico acquisti.');
assert(planner.shoppingTrip(1).needsRecheck && planner.shoppingTrip(1).confirmed,
  'La copertura non è stata riaperta conservando la conferma finanziaria.');
assert(!Object.keys(store.state.shoppingStatus[1] || {}).some(key => key.startsWith('p:')),
  'Il nuovo piano sta riusando vecchi spunti comprato.');
assert(store.state.settings.planCycleStartWeek === 3, 'La settimana del ciclo non è stata salvata.');

const plannerView = await import('../js/views/planner.js');
const prepView = await import('../js/views/prep.js');
const settingsView = await import('../js/views/settings.js');
const fakeContainer = () => ({
  innerHTML: '',
  querySelectorAll: () => [],
  querySelector: () => null,
  addEventListener: () => {},
});
const NativeDate = globalThis.Date;
const fixedNow = new NativeDate('2026-08-08T12:38:00');
globalThis.Date = class extends NativeDate {
  constructor(...args) { super(...(args.length ? args : [fixedNow.getTime()])); }
  static now() { return fixedNow.getTime(); }
};
const plannerContainer = fakeContainer();
plannerView.renderPlanner(plannerContainer);
assert(plannerContainer.innerHTML.includes('id="planCycleWeek"'), 'Il selettore della settimana non viene renderizzato.');
assert(plannerContainer.innerHTML.includes('Conferma inizio'), 'La conferma atomica dell’inizio non viene renderizzata.');
assert(plannerContainer.innerHTML.includes('Potrai confermarlo dalle 19:30'), 'Il blocco orario della cena non è visibile nel Piano.');
const prepContainer = fakeContainer();

const renameSingle = planner.renameMeal(1, 'lunch', 'f', 'Pranzo speciale lunedì');
assert(renameSingle.ok, 'Rinomina del pasto non riuscita.');
assert(planner.mealDisplayName(1, 'lunch', 'f') === 'Pranzo speciale lunedì', 'Il nuovo nome del pasto non è visibile.');
const sharedRecipe = store.state.plan[0].meals.breakfast.f.recipe;
const sharedBefore = store.state.plan[7].meals.breakfast.f.recipe;
assert(sharedRecipe === sharedBefore, 'Setup test rinomina condivisa non valido.');
const renameShared = planner.renameMeal(0, 'breakfast', 'f', 'Colazione personalizzata');
assert(renameShared.ok, 'Rinomina del pasto condiviso non riuscita.');
assert(planner.mealDisplayName(0, 'breakfast', 'f') === 'Colazione personalizzata', 'Il nome personalizzato non è visibile.');
assert(store.state.plan[7].meals.breakfast.f.recipe !== store.state.plan[0].meals.breakfast.f.recipe
  || planner.mealDisplayName(7, 'breakfast', 'f') !== 'Colazione personalizzata',
  'La rinomina ha alterato anche un altro pasto con la stessa ricetta.');
assert(planner.mealDisplayName(1, 'lunch', 'f') === 'Pranzo speciale lunedì', 'La rinomina condivisa ha cambiato un pasto non selezionato.');

prepView.renderPrep(prepContainer);
assert(prepContainer.innerHTML.includes('Agenda di oggi'), 'Il Segretario non viene renderizzato.');
assert(prepContainer.innerHTML.includes('Potrai confermarlo dalle 19:30'), 'Il blocco orario della cena non è visibile nel Segretario.');
const settingsContainer = fakeContainer();
settingsView.renderSettings(settingsContainer);
assert(settingsContainer.innerHTML.includes('Configura dal Piano'), 'Le Impostazioni non rimandano alla configurazione sicura.');
globalThis.Date = NativeDate;

console.log(JSON.stringify({
  setup: 'ok',
  historicalFacts: ['2026-08-07 lunch', '2026-08-07 dinner'],
  todayBefore: beforeToday,
  todayAfter: afterToday,
  repairs: lunch.repair.changes.length + dinner.repair.changes.length,
  timingGuards: [dinnerEarly.code, futureBreakfast.code],
  skipGuard: futureSkip.code,
  transactionRollback: failedConsumedChange.code,
  partialPreserved: store.state.mealConsumption['0:lunch:e']?.portions?.chicken ?? 'verified-before-reset',
  pantryGuard: shortage.missing.map(m => `${m.name}:${m.missing}${m.unit}`),
  reversibleReplan: undoDinner.repair.changes.length,
  ghostLeftovers: ghostLeftovers.code,
  cycleWeek3: store.state.plan[0].meals.lunch.f.recipe,
  viewRender: 'ok',
}, null, 2));
