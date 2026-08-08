const memory = new Map();
globalThis.localStorage = {
  getItem: key => memory.has(key) ? memory.get(key) : null,
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: key => memory.delete(key),
};

const notices = [];
globalThis.Notification = class {
  static permission = 'granted';
  constructor(title, options) { notices.push({ title, body: options.body }); }
};
globalThis.window = { Notification: globalThis.Notification, SpesaSmart: { goTo: () => {} } };

const NativeDate = globalThis.Date;
const fixedNow = new NativeDate('2026-08-08T12:38:00+02:00');
globalThis.Date = class extends NativeDate {
  constructor(...args) { super(...(args.length ? args : [fixedNow.getTime()])); }
  static now() { return fixedNow.getTime(); }
};

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

const store = await import('../js/core/store.js');
const planner = await import('../js/engine/planner.js');
const freezer = await import('../js/engine/freezer.js');
const prep = await import('../js/engine/prep.js');
const notifications = await import('../js/core/notifications.js');

store.loadState();

assert(freezer.materialStatus(200, 100, null) === 'partial', 'Lo stato partial non viene prodotto.');
assert(freezer.materialStatus(200, 0, null) === 'unavailable', 'Lo stato unavailable non viene prodotto.');

function reset() {
  store.resetAll();
  const configured = planner.configurePlan('2026-08-08', 1);
  assert(configured.ok, 'Configurazione del piano di test non riuscita.');
  for (const def of freezer.FREEZER_ITEMS) store.state.freezer[def.pid] = false;
  for (let day = 0; day <= 3; day++) {
    for (const slot of ['lunch', 'dinner']) {
      planner.setMealRecipe(day, slot, 'f', 'f_rice_chicken');
      planner.setMealRecipe(day, slot, 'e', 'e_chicken_veg');
    }
  }
}

function buy(pid, week = 1) {
  const row = planner.shoppingRows(week).find(r => r.pid === pid && r.kind === 'plan');
  assert(row && row.packs > 0, `Riga spesa non trovata per ${pid}.`);
  planner.setRowStatus(week, row.key, 'bought');
  return row;
}

// 1. Zero salmone: è un blocco di spesa, mai un comando di scongelamento.
reset();
store.state.freezer.salmon = true;
planner.setMealRecipe(0, 'dinner', 'f', 'f_salmon');
store.setStock('salmon', 0);
let thaw = freezer.thawAgenda(0, new Date());
let salmon = thaw.blocked.find(t => t.dayIdx === 0 && t.pid === 'salmon');
assert(salmon?.status === 'to-buy' && salmon.required === 200 && salmon.allocated === 0 && salmon.missing === 200,
  'Il salmone assente non è classificato come da comprare.');
assert(![...thaw.now, ...thaw.today, ...thaw.soon].some(t => t.dayIdx === 0 && t.pid === 'salmon'),
  'Il salmone assente compare ancora fra le azioni eseguibili.');
const blockedThaw = freezer.markThawDone(0, 'salmon', salmon.fingerprint, new Date(), 0);
assert(!blockedThaw.ok && blockedThaw.code === 'stock' && !store.state.thawDone['0:salmon'],
  'La guardia motore ha completato uno scongelamento senza scorte.');

// 2. L'acquisto rende subito la stessa attività eseguibile e boughtAt viene dal log.
const salmonPurchase = buy('salmon');
thaw = freezer.thawAgenda(0, new Date());
salmon = [...thaw.now, ...thaw.today, ...thaw.soon].find(t => t.dayIdx === 0 && t.pid === 'salmon');
assert(salmon?.status === 'actionable' && salmon.allocated === salmon.required,
  'L’acquisto non ha sbloccato lo scongelamento.');
assert(salmon.boughtAt === store.state.purchaseLog.at(-1)?.at,
  'boughtAt non deriva dal purchaseLog del prodotto.');

// 3. Le sostituzioni cambiano realmente il materiale del promemoria.
reset();
store.state.freezer.mackerel = true;
planner.setMealRecipe(0, 'dinner', 'f', 'f_salmon');
planner.substituteProduct(1, 'salmon', 'mackerel');
store.setStock('salmon', 0);
store.setStock('mackerel', 5000);
const substituted = freezer.thawTasks(0, 0, new Date());
assert(substituted.some(t => t.dayIdx === 0 && t.pid === 'mackerel' && t.status === 'actionable'),
  'La sostituzione salmone→sgombro non arriva al Segretario.');
assert(!substituted.some(t => t.dayIdx === 0 && t.pid === 'salmon'),
  'Il Segretario continua a chiedere il prodotto sostituito.');

// 4. Due pasti da 200 g non possono usare entrambi gli stessi 200 g.
reset();
store.state.freezer.salmon = true;
planner.setMealRecipe(0, 'dinner', 'f', 'f_salmon');
planner.setMealRecipe(1, 'dinner', 'f', 'f_salmon');
store.setStock('salmon', 200);
const salmonDays = freezer.thawTasks(0, 1, new Date()).filter(t => t.pid === 'salmon');
assert(salmonDays.length === 2 && salmonDays[0].allocated === 200 && salmonDays[0].status === 'actionable',
  'Il primo pasto non riceve la scorta disponibile.');
assert(salmonDays[1].allocated === 0 && salmonDays[1].missing === 200 && salmonDays[1].status === 'to-buy',
  'La stessa scorta è stata promessa anche al secondo pasto.');
assert(salmonDays.reduce((sum, t) => sum + t.allocated, 0) <= store.state.pantry.salmon,
  'Le allocazioni superano matematicamente la dispensa.');

// 5. Ammollo: i ceci mancanti bloccano task, UI engine e completamento.
reset();
planner.setMealRecipe(1, 'lunch', 'f', 'f_pasta_ceci');
store.setStock('chickpeas', 0);
let prepAgenda = prep.prepAgenda(0, new Date());
let soak = prepAgenda.blocked.find(t => t.dayIdx === 1 && t.person === 'f' && t.kind === 'soak');
assert(soak?.pid === 'chickpeas' && soak.status === 'to-buy' && soak.missing > 0,
  'L’ammollo senza ceci non è stato bloccato.');
const blockedPrep = prep.markPrepDone(soak.key, soak.fingerprint, new Date(), 0);
assert(!blockedPrep.ok && blockedPrep.code === 'stock' && !store.state.prepDone[soak.key],
  'La guardia motore ha completato un ammollo senza ceci.');
buy('chickpeas');
prepAgenda = prep.prepAgenda(0, new Date());
soak = [...prepAgenda.overdue, ...prepAgenda.today, ...prepAgenda.soon]
  .find(t => t.dayIdx === 1 && t.person === 'f' && t.kind === 'soak');
assert(soak?.status === 'actionable', 'L’acquisto dei ceci non ha sbloccato l’ammollo.');

// Anche la marinatura dipende dalla proteina principale, non dal solo testo ricetta.
reset();
planner.setMealRecipe(1, 'lunch', 'f', 'f_chicken_lemon');
store.setStock('chicken', 0);
prepAgenda = prep.prepAgenda(0, new Date());
let marinade = prepAgenda.blocked.find(t => t.dayIdx === 1 && t.person === 'f' && t.kind === 'marinate');
assert(marinade?.pid === 'chicken' && marinade.status === 'to-buy',
  'La marinatura senza pollo non è stata bloccata.');
assert(!prep.markPrepDone(marinade.key, marinade.fingerprint, new Date(), 0).ok,
  'È stata completata una marinatura senza la proteina principale.');
buy('chicken');
prepAgenda = prep.prepAgenda(0, new Date());
marinade = [...prepAgenda.overdue, ...prepAgenda.today, ...prepAgenda.soon]
  .find(t => t.dayIdx === 1 && t.person === 'f' && t.kind === 'marinate');
assert(marinade?.status === 'actionable', 'L’acquisto del pollo non ha sbloccato la marinatura.');

// 6. Un surgelato da cuocere direttamente ma assente è anch'esso "da comprare".
reset();
store.state.freezer.spinach = true;
planner.setMealRecipe(0, 'dinner', 'f', 'f_frittata_spinach');
store.setStock('spinach', 0);
thaw = freezer.thawAgenda(0, new Date());
assert(thaw.blocked.some(t => t.dayIdx === 0 && t.pid === 'spinach' && t.cookFromFrozen),
  'Lo spinacio surgelato assente non compare nei blocchi di spesa.');
assert(!thaw.noThaw.some(t => t.dayIdx === 0 && t.pid === 'spinach'),
  'Un prodotto assente viene ancora consigliato come pronto da cuocere.');

// 7. Ricetta o quantità diversa producono un fingerprint nuovo e riaprono il task.
reset();
store.state.freezer.salmon = true;
planner.setMealRecipe(0, 'dinner', 'f', 'f_salmon');
store.setStock('salmon', 5000);
let fingerprintTask = freezer.thawTasks(0, 0, new Date()).find(t => t.pid === 'salmon');
assert(freezer.markThawDone(0, 'salmon', fingerprintTask.fingerprint, new Date(), 0).ok,
  'Non è stato possibile completare il task coperto.');
store.state.recipes.test_salmon_more = {
  ...store.state.recipes.f_salmon,
  name: 'Salmone porzione maggiore',
  ingredients: { ...store.state.recipes.f_salmon.ingredients, salmon: 250 },
  custom: true,
};
planner.setMealRecipe(0, 'dinner', 'f', 'test_salmon_more');
const changedFingerprint = freezer.thawTasks(0, 0, new Date()).find(t => t.pid === 'salmon');
assert(changedFingerprint.fingerprint !== fingerprintTask.fingerprint && !changedFingerprint.done && changedFingerprint.required === 250,
  'Il cambio ricetta/quantità non ha riaperto lo scongelamento.');

// 8. Un alimento manuale eredita semantica, rotazione e preparazioni dal nome/categoria.
reset();
const manualChicken = store.createManualProduct({
  name: 'Pollo ruspante', category: 'Carne e proteine', unit: 'g', packQty: 500,
  price: 6.5, priceKnown: true, nutritionKnown: true,
  nutrition: { kcal: 165, protein: 31, carbs: 0, fiber: 0, satFat: 1 },
});
const manualRecipeId = 'manual_chicken_recipe';
store.state.recipes[manualRecipeId] = {
  name: 'Pollo ruspante marinato', cat: 'Pranzo/Cena', profile: 'f', time: 20,
  ingredients: { [manualChicken.product.id]: 150 }, instructions: ['Marina il pollo per alcune ore.'], custom: true,
};
planner.setMealRecipe(1, 'lunch', 'f', manualRecipeId);
store.state.freezer[manualChicken.product.id] = true;
store.setStock(manualChicken.product.id, 0);
assert(planner.mainMealIngredients(store.state.recipes[manualRecipeId]).includes('chicken'),
  'Il pollo manuale non entra nella regola anti-ripetizione.');
assert(planner.mealVarietyConflict(2, 'lunch', 'f', store.state.recipes[manualRecipeId])?.products.length,
  'La ripetizione del pollo manuale nel giorno successivo non viene bloccata.');
prepAgenda = prep.prepAgenda(0, new Date());
const manualMarinade = prepAgenda.blocked.find(t => t.dayIdx === 1 && t.pid === manualChicken.product.id);
assert(manualMarinade?.status === 'to-buy', 'La marinatura del pollo manuale e azionabile senza scorta.');
assert(freezer.freezerCandidates().some(x => x.pid === manualChicken.product.id),
  'Il prodotto manuale non eredita la configurazione freezer equivalente.');

// I record v15 senza fingerprint restano completati al primo riallineamento.
store.setStock(manualChicken.product.id, 1000);
let legacyThaw = freezer.thawTasks(0, 1, new Date()).find(t => t.pid === manualChicken.product.id);
store.state.thawDone[legacyThaw.key] = '2026-08-08T08:00:00.000Z';
legacyThaw = freezer.thawTasks(0, 1, new Date()).find(t => t.pid === manualChicken.product.id);
assert(legacyThaw.done && store.state.thawDone[legacyThaw.key].legacy, 'Task freezer v15 riaperto dopo aggiornamento.');
let legacyPrep = prep.prepTasks(0, 2, new Date()).find(t => t.pid === manualChicken.product.id);
store.state.prepDone[legacyPrep.key] = '2026-08-08T08:00:00.000Z';
legacyPrep = prep.prepTasks(0, 2, new Date()).find(t => t.pid === manualChicken.product.id);
assert(legacyPrep.done && store.state.prepDone[legacyPrep.key].legacy, 'Task preparazione v15 riaperto dopo aggiornamento.');

// 9. Le notifiche ignorano i blocchi e partono alla transizione dopo l'acquisto.
reset();
store.state.freezer.salmon = true;
planner.setMealRecipe(0, 'dinner', 'f', 'f_salmon');
store.setStock('salmon', 0);
store.state.settings.prepNotifications = true;
notices.length = 0;
assert(await notifications.checkPrepNotifications() === false && notices.length === 0,
  'È partita una notifica operativa per un prodotto ancora da comprare.');
buy('salmon');
assert(await notifications.checkPrepNotifications() === true && notices.length === 1,
  'L’acquisto non ha generato la nuova notifica eseguibile.');

console.log(JSON.stringify({
  salmonZero: 'to-buy',
  salmonPurchased: salmonPurchase.key,
  substitution: 'mackerel',
  allocation: salmonDays.map(t => `${t.allocated}/${t.required}`),
  soak: 'guarded',
  marinade: 'guarded',
  cookFrozen: 'guarded',
  fingerprint: 'reopened',
  manualFoodSemantics: 'guarded',
  notifications: notices.length,
}, null, 2));
