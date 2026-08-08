const memory = new Map();
globalThis.localStorage = {
  getItem: key => memory.has(key) ? memory.get(key) : null,
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: key => memory.delete(key),
};
globalThis.window = { SpesaSmart: { goTo: () => {} } };

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

const store = await import('../js/core/store.js');
const { PRODUCTS } = await import('../js/data/products.js');
const catalog = await import('../js/views/catalog.js');

// --- Migrazione additiva di un payload v15 ---------------------------------
const legacy = store.defaultState();
delete legacy.dataSchemaVersion;
delete legacy.stockMovements;
delete legacy.household.purchaseLog;
legacy.products = legacy.products.slice(0, -1).map(p => {
  const old = { ...p };
  delete old.nutritionKnown;
  delete old.origin;
  delete old.archived;
  delete old.placeholder;
  delete old.createdAt;
  delete old.updatedAt;
  return old;
});
legacy.products.push({
  id: 'manual_legacy_food', name: 'Alimento manuale storico', category: 'Altro',
  packQty: 250, unit: 'g', price: 2.5, kind: 'food', manual: true,
  nutrition: { kcal: 0, protein: 0, carbs: 0, fiber: 0, satFat: 0 }, nutritionBasis: '100', sub: null,
});
legacy.products.push({
  id: 'custom_only_food', name: 'Alimento custom storico', category: 'Altro',
  packQty: 1, unit: 'pz', price: 1, kind: 'food', custom: true,
  nutrition: { kcal: 0, protein: 0, carbs: 0, fiber: 0, satFat: 0 }, nutritionBasis: 'piece', sub: null,
});
legacy.pantry.manual_legacy_food = 80;
legacy.pantry.orphan_from_backup = 37;
legacy.pantryExpected.manual_legacy_food = 80;
legacy.recipes.custom_orphan_recipe = {
  name: 'Ricetta da backup', cat: 'Pranzo/Cena', profile: 'f', custom: true,
  ingredients: { orphan_from_recipe: 20 }, instructions: [], time: 10,
};
legacy.household.purchaseLog = [{ id: 'hh_old', totalCents: 399 }];

store.importState(JSON.stringify(legacy));
assert(store.state.version === 15, 'La migrazione ha cambiato state.version.');
assert(store.state.dataSchemaVersion === store.DATA_SCHEMA_VERSION, 'dataSchemaVersion non impostato.');
assert(store.state.products.some(p => p.id === PRODUCTS.at(-1).id), 'Un builtin nuovo non è stato unito al catalogo salvato.');
assert(store.product('manual_legacy_food')?.manual, 'Il prodotto manuale v15 è stato perso.');
assert(store.product('custom_only_food')?.manual, 'Il prodotto custom v15 non è stato preservato come manuale.');
assert(store.product('manual_legacy_food').nutritionKnown === false, 'nutritionKnown non è esplicito sul prodotto manuale migrato.');
for (const pid of ['orphan_from_backup', 'orphan_from_recipe']) {
  const placeholder = store.product(pid);
  assert(placeholder?.placeholder && placeholder.archived && placeholder.manual, `Il pid orfano ${pid} non ha un placeholder archiviato.`);
}
assert(store.state.pantryExpected.orphan_from_backup === 37, 'pantryExpected non è stato allineato per lo stock orfano.');
assert(store.state.household.purchaseLog[0]?.id === 'hh_old', 'household.purchaseLog non è stato preservato.');

const firstHydration = JSON.stringify(store.state.products);
store.importState(store.exportState());
assert(JSON.stringify(store.state.products) === firstHydration, 'L’hydrate non è idempotente.');

// --- Creazione, modifica, unit lock e soft-delete ---------------------------
store.resetAll();
const created = store.createManualProduct({
  name: 'Cous cous speciale', category: 'Cereali e pane', unit: 'g',
  packQty: 500, price: 2.79, nutritionKnown: false, initialStock: 240,
});
assert(created.ok && created.product.id.startsWith('manual_'), 'Creazione prodotto manuale fallita.');
const stableId = created.product.id;
assert(store.state.pantry[stableId] === 240 && store.state.pantryExpected[stableId] === 240, 'Scorta iniziale non allineata.');
assert(store.state.stockMovements.length === 1 && store.state.stockMovements[0].reason === 'initial-stock', 'Movimento di scorta iniziale non registrato.');
assert(created.product.nutritionKnown === false, 'nutritionKnown non salvato esplicitamente.');
assert(created.product.priceKnown === true, 'Un prezzo inserito non risulta noto.');
assert(store.state.purchaseLog.length === 0, 'Una giacenza iniziale e stata inventata come nuova spesa.');

const edited = store.updateManualProduct(stableId, { name: 'Cous cous speciale integrale', price: 2.99 });
assert(edited.ok && edited.product.id === stableId && edited.product.price === 2.99, 'Modifica prodotto o stabilità ID errata.');
const locked = store.updateManualProduct(stableId, { unit: 'ml' });
assert(!locked.ok && locked.code === 'unit-locked', 'Cambio unità consentito dopo l’uso quantitativo.');

const empty = store.createManualProduct({
  name: 'Salsa da classificare', category: 'Altro', unit: 'g', packQty: 100, price: 0,
  nutritionKnown: false,
});
assert(empty.ok, 'Creazione prodotto senza scorta fallita.');
assert(empty.product.priceKnown === false, 'Prezzo zero non dichiarato e stato trattato come prezzo noto.');
const unlocked = store.updateManualProduct(empty.product.id, { unit: 'ml', packQty: 200 });
assert(unlocked.ok && unlocked.product.unit === 'ml', 'Unità bloccata prima di qualunque uso.');

const shortcut = store.setManualStock(empty.product.id, 75, { reason: 'shortage-check' });
assert(shortcut.ok && shortcut.after === 75, 'Correzione da scorciatoia fallita.');
assert(store.state.pantry[empty.product.id] === 75 && store.state.pantryExpected[empty.product.id] === 75, 'Scorciatoia non allinea pantry e pantryExpected.');
assert(store.state.stockMovements.at(-1).reason === 'shortage-check', 'La scorciatoia non registra la provenienza del movimento.');
const forgotten = store.recordForgottenPurchase(empty.product.id, 75, 2.37, 1);
assert(forgotten.ok && forgotten.line.totalCents === 237, 'Acquisto dimenticato non registrato in centesimi.');
assert(store.state.pantry[empty.product.id] === 75, 'Il ledger ha aggiunto due volte la scorta gia contata.');
const invalidStock = store.setManualStock(empty.product.id, -1, { reason: 'shortage-check' });
assert(!invalidStock.ok && store.state.pantry[empty.product.id] === 75, 'Una scorta non valida ha mutato lo stato.');
assert(!store.updateManualProduct(empty.product.id, { unit: 'pz' }).ok, 'Unità modificabile dopo una correzione scorta.');

const archived = store.archiveManualProduct(stableId);
assert(archived.ok && archived.product.archived && store.product(stableId), 'Il soft-delete non conserva il prodotto.');
assert(!store.archiveManualProduct(PRODUCTS[0].id).ok, 'Un builtin è stato archiviato.');
const duplicate = store.createManualProduct({
  name: 'Cous cous speciale integrale', category: 'Altro', unit: 'g', packQty: 100, price: 0, nutritionKnown: false,
});
assert(!duplicate.ok && duplicate.code === 'duplicate', 'Duplicato nome+unità accettato.');

// Il modulo condiviso deve restare importabile anche nei test senza DOM.
assert(typeof catalog.openFoodProductModal === 'function', 'Modal prodotto non esportata.');
assert(typeof catalog.openStockShortageModal === 'function', 'Modal scorciatoia scorta non esportata.');

const hidden = store.createManualProduct({
  name: 'Prodotto archiviato vuoto', category: 'Altro', unit: 'g', packQty: 100, price: 0, nutritionKnown: false,
});
assert(hidden.ok && store.archiveManualProduct(hidden.product.id).ok, 'Preparazione prodotto archiviato fallita.');
const pantryView = await import('../js/views/pantry.js');
const pantryList = { innerHTML: '' };
const fakeContainer = {
  innerHTML: '',
  querySelector: selector => selector === '#pantryList' ? pantryList : null,
  querySelectorAll: () => [],
  addEventListener: () => {},
  contains: () => true,
};
pantryView.renderPantry(fakeContainer);
assert(pantryList.innerHTML.includes('Cous cous speciale integrale'), 'Il prodotto creato non appare subito in Dispensa.');
assert(!pantryList.innerHTML.includes('Prodotto archiviato vuoto'), 'Un prodotto archiviato senza riferimenti o scorta è ancora visibile.');
assert(fakeContainer.innerHTML.includes('Tutte le categorie') && fakeContainer.innerHTML.includes('Nuovo prodotto'), 'Filtri categoria o accesso al catalogo non renderizzati.');

// Persistenza di ID, scorta e movimenti dopo un altro hydrate.
const beforeReload = {
  products: JSON.stringify(store.state.products),
  pantry: JSON.stringify(store.state.pantry),
  movements: JSON.stringify(store.state.stockMovements),
};
store.importState(store.exportState());
assert(JSON.stringify(store.state.products) === beforeReload.products, 'Catalogo cambiato al reload.');
assert(JSON.stringify(store.state.pantry) === beforeReload.pantry, 'Dispensa cambiata al reload.');
assert(JSON.stringify(store.state.stockMovements) === beforeReload.movements, 'Movimenti cambiati al reload.');

console.log(JSON.stringify({
  migration: 'ok',
  schema: store.state.dataSchemaVersion,
  manualProduct: stableId,
  orphanPlaceholders: ['orphan_from_backup', 'orphan_from_recipe'],
  stockMovements: store.state.stockMovements.length,
  modals: 'ok',
}, null, 2));
