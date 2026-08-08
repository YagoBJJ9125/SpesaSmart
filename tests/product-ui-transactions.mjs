const memory = new Map();
globalThis.localStorage = {
  getItem: key => memory.has(key) ? memory.get(key) : null,
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: key => memory.delete(key),
};
globalThis.window = { SpesaSmart: { goTo: () => {} } };

const assert = (condition, message) => { if (!condition) throw new Error(message); };
const store = await import('../js/core/store.js');
const catalog = await import('../js/views/catalog.js');
const shopping = await import('../js/views/shopping.js');
const recipeEditor = await import('../js/views/recipe-editor.js');
const planner = await import('../js/engine/planner.js');

const productInput = (name, extra = {}) => ({
  name, category: 'Test UI', unit: 'g', packQty: 100, price: 1.5, priceKnown: true,
  nutritionKnown: true,
  nutrition: { kcal: 100, protein: 2, carbs: 20, fiber: 1, satFat: 0 },
  ...extra,
});

store.resetAll();

assert(catalog.stockSourceFromSelect({ value: '' }) === '', 'La select della provenienza non preserva la scelta vuota.');
assert(catalog.stockSourceFromSelect(null) === '', 'La provenienza senza select non resta vuota.');

// Nessuna scorta consumabile può nascere senza una provenienza esplicita.
const countBeforeRejected = store.state.products.length;
const rejected = catalog.createFoodProductTransaction(productInput('Senza provenienza', { initialStock: 80 }), { week: 1 });
assert(!rejected.ok && rejected.code === 'stock-source', 'Scorta iniziale accettata senza provenienza.');
assert(store.state.products.length === countBeforeRejected, 'La transazione rifiutata ha creato il prodotto.');

// Una quantità frazionaria viene respinta prima di creare prodotto, scorta o movimenti.
const fractionalSnapshot = {
  products: JSON.stringify(store.state.products),
  pantry: JSON.stringify(store.state.pantry),
  pantryExpected: JSON.stringify(store.state.pantryExpected),
  stockMovements: JSON.stringify(store.state.stockMovements),
  purchaseLog: JSON.stringify(store.state.purchaseLog),
};
const fractional = catalog.createFoodProductTransaction(productInput('Scorta frazionaria', {
  initialStock: 0.4, stockSource: 'opening',
}), { week: 1 });
assert(!fractional.ok && fractional.code === 'stock-integer', 'Scorta iniziale frazionaria accettata.');
assert(JSON.stringify(store.state.products) === fractionalSnapshot.products, 'La scorta frazionaria ha lasciato un prodotto fantasma.');
assert(JSON.stringify(store.state.pantry) === fractionalSnapshot.pantry, 'La scorta frazionaria ha modificato la dispensa.');
assert(JSON.stringify(store.state.pantryExpected) === fractionalSnapshot.pantryExpected, 'La scorta frazionaria ha modificato la dispensa attesa.');
assert(JSON.stringify(store.state.stockMovements) === fractionalSnapshot.stockMovements, 'La scorta frazionaria ha creato un movimento fantasma.');
assert(JSON.stringify(store.state.purchaseLog) === fractionalSnapshot.purchaseLog, 'La scorta frazionaria ha creato un acquisto fantasma.');

// Una giacenza precedente entra in dispensa ma non inventa una spesa passata;
// se creata dalla schermata Spesa conserva il comportamento di aggiunta alla lista.
const opening = catalog.createFoodProductTransaction(productInput('Giacenza precedente', {
  initialStock: 90, stockSource: 'opening',
}), { week: 1 });
assert(opening.ok && store.state.pantry[opening.product.id] === 90, 'Giacenza precedente non registrata.');
assert(store.state.purchaseLog.length === 0, 'Una giacenza precedente è stata registrata come acquisto.');
assert(catalog.foodProductTransactionMeta(opening.product)?.stockSource === 'opening', 'Metadata giacenza assenti.');
assert(shopping.shouldQueueCreatedProduct(opening.product), 'Una normale creazione non entra più nella lista Spesa.');

// L'acquisto dimenticato aggiorna una sola volta scorta e ledger. Shopping legge
// i metadata e non genera una seconda riga manuale todo.
const forgotten = catalog.createFoodProductTransaction(productInput('Acquisto già fatto', {
  initialStock: 175, stockSource: 'purchase', totalPaid: 3.47,
}), { week: 2 });
assert(forgotten.ok, 'Transazione acquisto dimenticato fallita.');
assert(store.state.pantry[forgotten.product.id] === 175 && store.state.pantryExpected[forgotten.product.id] === 175,
  'Scorta acquisto dimenticato non allineata.');
const forgottenLines = store.state.purchaseLog.filter(x => x.pid === forgotten.product.id && x.source === 'forgotten-purchase');
assert(forgottenLines.length === 1 && forgottenLines[0].totalCents === 347, 'Ledger acquisto dimenticato errato o duplicato.');
assert(catalog.foodProductTransactionMeta(forgotten.product)?.purchaseRecorded === true, 'Metadata acquisto registrato assenti.');
assert(!shopping.shouldQueueCreatedProduct(forgotten.product), 'Shopping aggiungerebbe ancora una riga todo dopo l’acquisto dimenticato.');
if (shopping.shouldQueueCreatedProduct(forgotten.product)) planner.addManualPurchase(2, forgotten.product.id, 1);
assert(!store.state.manualPurchases.some(x => x.pid === forgotten.product.id), 'Creata una riga manuale todo duplicata.');

// Retrocompatibilità: un prodotto ottenuto fuori dalla nuova modal non porta
// metadata e continua a essere aggiungibile alla lista.
const legacy = store.createManualProduct(productInput('Prodotto chiamante storico'));
assert(legacy.ok && catalog.foodProductTransactionMeta(legacy.product) === null, 'Metadata inventati per un chiamante storico.');
assert(shopping.shouldQueueCreatedProduct(legacy.product), 'Rotto il contratto storico product|null.');

// L'editor ricette usa la stessa transazione: provenienza e importo sono obbligatori
// prima che la quantità possa diventare consumabile.
const recipeCount = store.state.products.length;
const recipeRejected = recipeEditor.createRecipeIngredientProduct(productInput('Ingrediente senza origine', {
  initialStock: 60, stockSource: '',
}), 1);
assert(!recipeRejected.ok && recipeRejected.code === 'stock-source', 'Editor ricette accetta scorta senza origine.');
assert(store.state.products.length === recipeCount, 'Editor ricette ha mutato lo stato dopo il rifiuto.');

const recipePurchase = recipeEditor.createRecipeIngredientProduct(productInput('Ingrediente già acquistato', {
  initialStock: 60, stockSource: 'purchase', totalPaid: 1.29,
}), 1);
assert(recipePurchase.ok && store.state.pantry[recipePurchase.product.id] === 60, 'Editor ricette non registra la scorta dichiarata.');
assert(store.state.purchaseLog.filter(x => x.pid === recipePurchase.product.id && x.source === 'forgotten-purchase').length === 1,
  'Editor ricette non registra correttamente provenienza/importo.');
assert(catalog.foodProductTransactionMeta(recipePurchase.product)?.totalPaid === 1.29, 'Importo transazione editor non disponibile.');

console.log(JSON.stringify({
  provenanceGuard: rejected.code,
  shoppingDuplicatePrevented: true,
  forgottenPurchaseCents: forgottenLines[0].totalCents,
  recipeEditorTransaction: 'shared',
  legacyContract: 'product|null',
}, null, 2));
