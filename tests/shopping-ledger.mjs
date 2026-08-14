const memory = new Map();
globalThis.localStorage = {
  getItem: key => memory.has(key) ? memory.get(key) : null,
  setItem: (key, value) => memory.set(key, String(value)),
  removeItem: key => memory.delete(key),
};

// Il fabbisogno parte dal giorno corrente: senza un orologio fisso il test
// cambierebbe risultato ogni giorno che passa dopo la data del piano.
const NativeDate = Date;
const now = new NativeDate('2026-08-09T10:00:00+02:00');
globalThis.Date = class extends NativeDate {
  constructor(...args) { super(...(args.length ? args : [now.getTime()])); }
  static now() { return now.getTime(); }
};

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};
const cents = value => Math.round(value * 100);

const store = await import('../js/core/store.js');
const planner = await import('../js/engine/planner.js');

store.loadState();
store.state.settings.planStartDate = '2026-08-09';
store.state.shoppingTrips[1] = { date: '2026-08-09', nextDate: '2026-08-16' };
store.state.settings.budget = 90;
store.state.settings.budgetMax = 100;
assert(store.state.settings.dailyWaterMl === 2000, 'L’obiettivo acqua non è 2 L per persona.');
assert(planner.weekNeeds(1).water === 28000, 'Il fabbisogno settimanale acqua non è 28 L.');
const waterRow = planner.shoppingRows(1).find(row => row.pid === 'water' && row.kind === 'plan');
assert(waterRow && waterRow.packs === 19, 'La lista acqua non arrotonda 28 L a 19 bottiglie da 1,5 L.');

// Riproduzione reale del bug: le prime otto righe del menu iniziale valgono €21,47.
const boughtRows = planner.shoppingRows(1).filter(row => row.kind === 'plan' && row.pid !== 'water' && row.packs > 0).slice(0, 8);
assert(boughtRows.length === 8, 'Righe insufficienti per il test contabile.');
assert(boughtRows.reduce((sum, row) => sum + cents(row.cost), 0) === 2147,
  'Il fixture della spesa da €21,47 non corrisponde più al catalogo.');
for (const row of boughtRows) planner.setRowStatus(1, row.key, 'bought');
planner.confirmShoppingTrip(1);

let totals = planner.weekTotals(1);
assert(totals.foodActualCents === 2147, 'Lo speso reale iniziale non è €21,47.');
assert(totals.foodProjectedCents === totals.foodActualCents + totals.foodRemainingCents,
  'La proiezione non è actual + remaining.');
assert(store.state.purchaseLog.every(line => line.id && line.rowKey && Number.isInteger(line.totalCents)),
  'Le nuove righe ledger non hanno id, rowKey o centesimi.');

const pantryBeforeInvalidation = JSON.stringify(store.state.pantry);
const ledgerBeforeInvalidation = JSON.stringify(store.state.purchaseLog);
const confirmedAt = planner.shoppingTrip(1).confirmedAt;
planner.invalidateShoppingPlan([1]);
totals = planner.weekTotals(1);
assert(totals.foodActualCents === 2147, 'Invalidate ha cancellato lo speso reale.');
assert(JSON.stringify(store.state.pantry) === pantryBeforeInvalidation, 'Invalidate ha alterato la dispensa.');
assert(JSON.stringify(store.state.purchaseLog) === ledgerBeforeInvalidation, 'Invalidate ha alterato il ledger.');
assert(planner.shoppingTrip(1).confirmedAt === confirmedAt && planner.shoppingTrip(1).needsRecheck,
  'Invalidate deve conservare la conferma finanziaria e richiedere solo la riverifica.');
assert(totals.foodProjectedCents === totals.foodActualCents + totals.foodRemainingCents,
  'La proiezione dopo invalidate non è actual + remaining.');

store.save();
store.loadState();
assert(planner.weekTotals(1).foodActualCents === 2147, 'Il reload ha perso lo storico di €21,47.');
planner.rebalanceMealVariety(0, new Date('2026-08-08T12:38:00'));
assert(planner.weekTotals(1).foodActualCents === 2147, 'Il replan ha perso lo storico di €21,47.');
const historicalSpendAfterInvalidateReload = planner.weekTotals(1).foodActual;

// Quantità e prezzo di una riga comprata aggiornano esattamente la sua entry, non
// un altro acquisto dello stesso prodotto.
store.resetAll();
store.state.settings.planStartDate = '2026-08-08';
let planRow = planner.shoppingRows(1).find(row => row.kind === 'plan' && row.packs > 0);
planner.setRowStatus(1, planRow.key, 'bought');
planner.setRowPacks(1, planRow.key, planRow.packs + 1);
planRow = planner.shoppingRows(1).find(row => row.key === planRow.key);
let planLine = store.state.purchaseLog.find(line => line.rowKey === planRow.key && !line.adjustmentOf);
assert(planLine.totalCents === Math.round(planRow.packs * cents(planRow.price)), 'Cambio confezioni non riportato nel ledger.');
assert(planLine.qty === Math.round(planRow.packs * planRow.packQty), 'Cambio confezioni non riportato nella quantità ledger.');

planner.setRowUnit(1, planRow.key, { price: 2.01 });
planRow = planner.shoppingRows(1).find(row => row.key === planRow.key);
planLine = store.state.purchaseLog.find(line => line.rowKey === planRow.key && !line.adjustmentOf);
assert(planLine.totalCents === Math.round(planRow.packs * 201), 'Cambio prezzo non riportato in centesimi nel ledger.');
assert(planLine.revisions?.length >= 2, 'Le correzioni della riga non sono tracciate.');

// Stesso PID comprato dal piano e manualmente: i rowKey impediscono collisioni.
const manualId = planner.addManualPurchase(1, planRow.pid, 1);
const manualKey = `m:${manualId}`;
planner.setRowStatus(1, manualKey, 'bought');
planner.setRowPacks(1, manualKey, 2);
const samePidLines = store.state.purchaseLog.filter(line => line.pid === planRow.pid && !line.adjustmentOf && !line.reversedAt);
assert(samePidLines.length === 2 && new Set(samePidLines.map(line => line.rowKey)).size === 2,
  'Due acquisti dello stesso PID si sono sovrascritti.');
const actualBeforeRemove = planner.purchaseLedgerSummary(1).actualCents;
const manualLine = samePidLines.find(line => line.rowKey === manualKey);
planner.removeManualPurchase(manualId);
assert(planner.purchaseLedgerSummary(1).actualCents === actualBeforeRemove - manualLine.totalCents,
  'Rimuovere un manuale comprato non ha creato una rettifica esatta.');
assert(store.state.purchaseLog.some(line => line.adjustmentOf === manualLine.id && line.totalCents === -manualLine.totalCents),
  'La rettifica del manuale non è tracciata.');

// Mezze confezioni: UI, proiezione e ledger usano lo stesso arrotondamento.
store.resetAll();
store.state.settings.planStartDate = '2026-08-08';
let halfRow = planner.shoppingRows(1).find(row => row.kind === 'plan' && row.packs > 0);
planner.setRowUnit(1, halfRow.key, { price: 1.99 });
planner.setRowPacks(1, halfRow.key, 0.5);
halfRow = planner.shoppingRows(1).find(row => row.key === halfRow.key);
assert(cents(halfRow.cost) === 100, '0,5 x 1,99 deve proiettare 1,00 euro.');
assert(planner.setRowStatus(1, halfRow.key, 'bought').ok, 'Acquisto mezza confezione fallito.');
assert(planner.purchaseLedgerSummary(1).actualCents === 100, 'Ledger mezza confezione diverso dalla UI.');

// Correggere solo il prezzo dopo un consumo non deve resuscitare la scorta.
store.resetAll();
store.state.settings.planStartDate = '2026-08-08';
let consumedRow = planner.shoppingRows(1).find(row => row.kind === 'plan' && row.packs > 0);
planner.setRowStatus(1, consumedRow.key, 'bought');
store.addStock(consumedRow.pid, -Math.floor(consumedRow.qty / 2));
const stockAfterUse = store.state.pantry[consumedRow.pid];
assert(planner.setRowUnit(1, consumedRow.key, { price: consumedRow.price + 0.01 }).ok, 'Correzione solo prezzo rifiutata.');
assert(store.state.pantry[consumedRow.pid] === stockAfterUse, 'Correggere il prezzo ha resuscitato scorta consumata.');
const blockProduct = store.createManualProduct({ name: 'Scorta consumata', category: 'Altro', unit: 'g', packQty: 100, price: 1.5, priceKnown: true, nutritionKnown: false });
const blockManual = planner.addManualPurchase(1, blockProduct.product.id, 1);
const blockKey = `m:${blockManual}`;
planner.setRowStatus(1, blockKey, 'bought');
store.addStock(blockProduct.product.id, -50);
const blockedReduction = planner.setRowPacks(1, blockKey, 0);
assert(!blockedReduction.ok && store.state.pantry[blockProduct.product.id] === 50, 'Riduzione oltre la scorta consumata non bloccata atomicamente.');

// Una quantita comprata corretta a zero torna tra le cose da comprare.
store.resetAll();
store.state.settings.planStartDate = '2026-08-08';
let residualRow = planner.shoppingRows(1).find(row => row.kind === 'plan' && row.packs > 0);
planner.setRowStatus(1, residualRow.key, 'bought');
assert(planner.setRowPacks(1, residualRow.key, 0).ok, 'Correzione acquisto a zero fallita.');
residualRow = planner.shoppingRows(1).find(row => row.key === residualRow.key);
assert(residualRow?.status === 'todo' && residualRow.packs > 0, 'La carenza residua non e tornata nella lista dinamica.');
assert(planner.purchaseLedgerSummary(1).actualCents === 0 && planner.weekTotals(1).foodRemainingCents > 0,
  'Acquisto zero confonde ancora speso reale e residuo.');

// Un prezzo sconosciuto non puo diventare una spesa da zero euro.
const unknownProduct = store.createManualProduct({ name: 'Prezzo da verificare', category: 'Altro', unit: 'g', packQty: 100, price: 0, nutritionKnown: false });
const unknownManual = planner.addManualPurchase(1, unknownProduct.product.id, 1);
const logBeforeUnknown = store.state.purchaseLog.length;
const unknownBuy = planner.setRowStatus(1, `m:${unknownManual}`, 'bought');
assert(!unknownBuy.ok && unknownBuy.code === 'price-unknown' && store.state.purchaseLog.length === logBeforeUnknown,
  'Prezzo sconosciuto registrato come acquisto da zero euro.');

// Il catalogo puo cambiare, ma una riga comprata usa formato/prezzo del ledger.
store.resetAll();
const historicalProduct = store.createManualProduct({ name: 'Formato storico', category: 'Altro', unit: 'g', packQty: 100, price: 1.99, priceKnown: true, nutritionKnown: false });
const historicalManual = planner.addManualPurchase(1, historicalProduct.product.id, 1);
const historicalKey = `m:${historicalManual}`;
planner.setRowStatus(1, historicalKey, 'bought');
store.updateManualProduct(historicalProduct.product.id, { packQty: 200, price: 2.99, priceKnown: true });
let historicalRow = planner.shoppingRows(1).find(r => r.key === historicalKey);
assert(historicalRow.packQty === 100 && historicalRow.price === 1.99, 'Il catalogo ha riscritto un acquisto storico.');
planner.setRowPacks(1, historicalKey, 2);
historicalRow = planner.shoppingRows(1).find(r => r.key === historicalKey);
assert(store.state.pantry[historicalProduct.product.id] === 200 && historicalRow.qty === 200,
  'Correzione confezioni non usa il formato storico del ledger.');
assert(planner.setRowUnit(1, historicalKey, { packQty: 200, price: 2.99 }).ok,
  'Correzione esplicita ai nuovi formato/prezzo non applicata.');
historicalRow = planner.shoppingRows(1).find(r => r.key === historicalKey);
assert(historicalRow.packQty === 200 && historicalRow.price === 2.99
  && store.state.pantry[historicalProduct.product.id] === 400,
  'Il nuovo formato esplicito non riallinea ledger e dispensa.');

// Regressione v15 legacy: qty e cost del log devono congelare formato/prezzo
// prima di leggere un catalogo che può essere cambiato in una versione futura.
store.resetAll();
store.state.settings.planStartDate = '2026-08-08';
const legacySeed = planner.shoppingRows(1).find(row => row.kind === 'plan' && row.packs > 0);
const legacyKey = legacySeed.key;
const legacyPid = legacySeed.pid;
store.state.shoppingStatus[1] = { [legacyKey]: 'bought' };
store.state.packOverrides[1] = { [legacyKey]: 3 };
store.setStock(legacyPid, 3000);
store.state.purchaseLog = [{ pid: legacyPid, qty: 3000, cost: 4.5, at: '2026-08-07', week: 1 }];
const changedDefault = store.state.products.find(item => item.id === legacyPid);
changedDefault.packQty = 7777;
changedDefault.price = 9.99;
let legacyRow = planner.shoppingRows(1).find(row => row.key === legacyKey);
let legacyLine = store.state.purchaseLog[0];
assert(legacyRow.packs === 3 && legacyRow.packQty === 1000 && legacyRow.qty === 3000,
  'Il formato legacy è stato ricalcolato dal catalogo futuro.');
assert(legacyRow.price === 1.5 && cents(legacyRow.cost) === 450,
  'Il prezzo legacy è stato ricalcolato dal catalogo futuro.');
assert(legacyLine.id && legacyLine.rowKey === legacyKey && legacyLine.packQty === 1000
  && legacyLine.unitPriceCents === 150 && legacyLine.totalCents === 450,
  'La riga legacy non è stata congelata con identità e valori storici.');
assert(planner.setRowPacks(1, legacyKey, 4).ok, 'Correzione confezioni legacy fallita.');
legacyLine = store.state.purchaseLog.find(line => line.rowKey === legacyKey && !line.adjustmentOf);
assert(store.state.pantry[legacyPid] === 4000 && legacyLine.qty === 4000 && legacyLine.totalCents === 600,
  'La correzione legacy ha usato il catalogo futuro o creato stock fantasma.');

// Il replan può invalidare la checklist prima che la schermata Spesa venga
// renderizzata: anche in quel percorso i vecchi hint vanno congelati prima.
store.resetAll();
store.state.settings.planStartDate = '2026-08-08';
const preRenderSeed = planner.shoppingRows(1).find(row => row.kind === 'plan' && row.packs > 0);
store.state.shoppingStatus[1] = { [preRenderSeed.key]: 'bought' };
store.state.packOverrides[1] = { [preRenderSeed.key]: 3 };
store.setStock(preRenderSeed.pid, 3000);
store.state.purchaseLog = [{ pid: preRenderSeed.pid, qty: 3000, cost: 4.5, at: '2026-08-07', week: 1 }];
const preRenderProduct = store.state.products.find(item => item.id === preRenderSeed.pid);
preRenderProduct.packQty = 8888;
preRenderProduct.price = 10.99;
planner.invalidateShoppingPlan([1]);
const preRenderLine = store.state.purchaseLog[0];
assert(preRenderLine.rowKey === preRenderSeed.key && preRenderLine.packs === 3
  && preRenderLine.packQty === 1000 && preRenderLine.unitPriceCents === 150
  && preRenderLine.totalCents === 450 && store.state.pantry[preRenderSeed.pid] === 3000,
  'Invalidate prima del render ha perso formato/prezzo legacy o alterato la scorta.');

// Lo stesso congelamento usa le confezioni della riga manuale quando non esiste
// un packOverride del piano.
store.resetAll();
store.state.settings.planStartDate = '2026-08-08';
const legacyManualProduct = store.createManualProduct({ name: 'Legacy manuale', category: 'Altro', unit: 'g', packQty: 100, price: 1, priceKnown: true, nutritionKnown: false });
const legacyManualId = planner.addManualPurchase(1, legacyManualProduct.product.id, 2);
const legacyManualKey = `m:${legacyManualId}`;
store.state.shoppingStatus[1] = { [legacyManualKey]: 'bought' };
store.setStock(legacyManualProduct.product.id, 300);
store.state.purchaseLog = [{ pid: legacyManualProduct.product.id, qty: 300, cost: 2.4, at: '2026-08-07', week: 1 }];
store.updateManualProduct(legacyManualProduct.product.id, { packQty: 999, price: 8.88, priceKnown: true });
let legacyManualRow = planner.shoppingRows(1).find(row => row.key === legacyManualKey);
assert(legacyManualRow.packs === 2 && legacyManualRow.packQty === 150 && legacyManualRow.qty === 300
  && legacyManualRow.price === 1.2 && cents(legacyManualRow.cost) === 240,
  'La riga manuale legacy non usa qty/cost e numero confezioni storici.');
store.updateManualProduct(legacyManualProduct.product.id, { packQty: 2000, price: 12.34, priceKnown: true });
legacyManualRow = planner.shoppingRows(1).find(row => row.key === legacyManualKey);
assert(legacyManualRow.packQty === 150 && legacyManualRow.price === 1.2 && cents(legacyManualRow.cost) === 240,
  'Un secondo cambio catalogo ha riscritto il manuale legacy già congelato.');

// Due manuali v15 dello stesso prodotto vanno reclamati in una sola passata,
// rispettando l'ordine dei manuali e del log. Il vecchio fallback "ultima riga"
// li invertiva e una correzione di m1 aggiungeva 200 g invece di 100 g.
store.resetAll();
store.state.settings.planStartDate = '2026-08-08';
const duplicateLegacyProduct = store.createManualProduct({ name: 'Doppio legacy', category: 'Altro', unit: 'g', packQty: 100, price: 1, priceKnown: true, nutritionKnown: false });
const duplicateLegacyM1 = planner.addManualPurchase(1, duplicateLegacyProduct.product.id, 1);
const duplicateLegacyM2 = planner.addManualPurchase(1, duplicateLegacyProduct.product.id, 2);
const duplicateLegacyKey1 = `m:${duplicateLegacyM1}`;
const duplicateLegacyKey2 = `m:${duplicateLegacyM2}`;
store.state.shoppingStatus[1] = { [duplicateLegacyKey1]: 'bought', [duplicateLegacyKey2]: 'bought' };
store.setStock(duplicateLegacyProduct.product.id, 300);
store.state.purchaseLog = [
  { pid: duplicateLegacyProduct.product.id, qty: 100, cost: 1, at: '2026-08-07', week: 1 },
  { pid: duplicateLegacyProduct.product.id, qty: 200, cost: 2, at: '2026-08-07', week: 1 },
];
planner.shoppingRows(1);
assert(store.state.purchaseLog[0].rowKey === duplicateLegacyKey1
  && store.state.purchaseLog[1].rowKey === duplicateLegacyKey2,
  'Due manuali legacy dello stesso PID sono stati assegnati al contrario.');
assert(planner.setRowPacks(1, duplicateLegacyKey1, 2).ok,
  'Correzione del primo manuale legacy duplicato fallita.');
assert(store.state.pantry[duplicateLegacyProduct.product.id] === 400,
  'Correggere m1 da 1 a 2 confezioni deve portare la dispensa da 300 a 400, non 500.');
const duplicateLegacyLines = store.state.purchaseLog.filter(line => line.pid === duplicateLegacyProduct.product.id);
assert(duplicateLegacyLines[0].qty === 200 && duplicateLegacyLines[0].totalCents === 200
  && duplicateLegacyLines[1].qty === 200 && duplicateLegacyLines[1].totalCents === 200,
  'La correzione di m1 ha modificato la riga contabile di m2.');

// Se candidati e log non sono in corrispondenza biunivoca, non assegnare una
// rowKey arbitraria: la migrazione deve restare esplicitamente irrisolta.
store.resetAll();
const ambiguousLegacyProduct = store.createManualProduct({ name: 'Legacy ambiguo', category: 'Altro', unit: 'g', packQty: 100, price: 1, priceKnown: true, nutritionKnown: false });
const ambiguousLegacyManual = planner.addManualPurchase(1, ambiguousLegacyProduct.product.id, 1);
const ambiguousLegacyKey = `m:${ambiguousLegacyManual}`;
store.state.shoppingStatus[1] = { [ambiguousLegacyKey]: 'bought' };
store.setStock(ambiguousLegacyProduct.product.id, 100);
store.state.purchaseLog = [
  { pid: ambiguousLegacyProduct.product.id, qty: 100, cost: 1, at: '2026-08-07', week: 1 },
  { pid: ambiguousLegacyProduct.product.id, qty: 100, cost: 1, at: '2026-08-07', week: 1 },
];
planner.shoppingRows(1);
assert(store.state.purchaseLog.every(line => !line.rowKey),
  'Una migrazione legacy ambigua ha assegnato silenziosamente una rowKey.');
const ambiguousLegacySnapshot = JSON.stringify(store.state);
const ambiguousMutations = [
  ['setRowPacks', () => planner.setRowPacks(1, ambiguousLegacyKey, 2)],
  ['setRowQty', () => planner.setRowQty(1, ambiguousLegacyKey, 200)],
  ['setRowUnit', () => planner.setRowUnit(1, ambiguousLegacyKey, { packQty: 200, price: 2 })],
  ['resetRowUnit', () => planner.resetRowUnit(1, ambiguousLegacyKey)],
  ['setRowStatus undo', () => planner.setRowStatus(1, ambiguousLegacyKey, 'todo')],
  ['setRowStatus ciclo', () => planner.setRowStatus(1, ambiguousLegacyKey, 'pantry')],
  ['removeManualPurchase', () => planner.removeManualPurchase(ambiguousLegacyManual)],
];
for (const [operation, mutate] of ambiguousMutations) {
  const result = mutate();
  assert(result?.ok === false && result.code === 'legacy-ambiguous',
    `${operation} non ha bloccato un ledger legacy ambiguo.`);
  assert(JSON.stringify(store.state) === ambiguousLegacySnapshot,
    `${operation} ha mutato stato, dispensa, override o ledger prima del preflight.`);
}

// Fasce: target 90, tetto 100, senza clamp dello sforamento.
assert(planner.foodBudgetStatus(85, 90, 100).band === 'ok', '€85 deve essere nella fascia regolare.');
assert(planner.foodBudgetStatus(97, 90, 100).band === 'warn', '€97 deve essere nella fascia di avviso.');
const over = planner.foodBudgetStatus(102, 90, 100);
assert(over.band === 'danger' && over.overMax === 2, '€102 deve mostrare €2 di sforamento.');

const coverage = planner.tripCoverage(1);
assert(cents(coverage.projected) === cents(coverage.actual) + cents(coverage.remaining),
  'Trip coverage non separa actual, remaining e projected.');

console.log(JSON.stringify({
  historicalSpendAfterInvalidateReload,
  ledgerRowsAreStable: true,
  duplicatePidRows: samePidLines.map(line => line.rowKey),
  budgetBands: [
    planner.foodBudgetStatus(85, 90, 100).band,
    planner.foodBudgetStatus(97, 90, 100).band,
    over.band,
  ],
}, null, 2));
