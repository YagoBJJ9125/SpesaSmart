// Store centrale: stato unico in localStorage con migrazione dalle versioni precedenti.
import { PRODUCTS } from '../data/products.js';
import { RECIPES } from '../data/recipes.js';
import { BASE_PLAN } from '../data/plan.js';
import { HOUSEHOLD_ITEMS } from '../data/household.js';
import { todayISO } from './dom.js';

export const STORAGE_KEY = 'spesasmart.v15';
export const LEGACY_KEYS = ['SpesaSmart_Federico_Emanuela_v14', 'SpesaSmart_Federico_Emanuela_v13'];
export const DATA_SCHEMA_VERSION = 2;

export const clone = (o) => JSON.parse(JSON.stringify(o));

const FOOD_UNITS = new Set(['g', 'ml', 'pz']);
const NUTRITION_KEYS = ['kcal', 'protein', 'carbs', 'fiber', 'satFat'];

export const DEFAULT_SETTINGS = {
  profileF: 'Federico',
  profileE: 'Emanuela',
  market: 'Tosano – Vicenza',
  theme: 'light',
  planStartDate: todayISO(),  // giorno 1 del piano: coincide con l'inizio della settimana di spesa
  planCycleStartWeek: 1,      // settimana del ciclo ricette da cui parte il piano
  shopCadenceDays: 7,         // ogni quanti giorni si va a fare la spesa
  budget: 90,                 // euro / settimana, solo alimenti
  budgetMax: 100,             // tetto alimentare: oltre questo valore l'app segnala l'impossibilita
  householdMonthlyBudget: 35, // euro / mese, casa & persona
  targetKcalF: 2250,
  targetKcalE: 1650,
  targetProteinF: 110,
  targetProteinE: 85,
  targetFiber: 25,
  dailyWaterMl: 2000,            // obiettivo per persona; il piano conta due persone
  prepNotifications: false,   // promemoria locali per scongelamento e preparazioni
};

function defaultHousehold() {
  const items = {};
  for (const d of HOUSEHOLD_ITEMS) {
    items[d.id] = {
      active: d.defaultActive,
      stockPacks: d.cycleDays ? +(d.initialStock / d.packQty).toFixed(2) : 0,
      lastBuy: null,           // ISO date ultimo acquisto
      cycleDays: d.cycleDays,
      price: d.price,
      monthlyUse: d.monthlyUse,
    };
  }
  return { items, shoppingStatus: {}, packOverrides: {}, manual: [], purchaseLog: [] };
  // shoppingStatus: {'week:id': 'bought'}; packOverrides: {[week]: {id: packs}}
  // manual: [{id, name, price, week, status}] acquisti una tantum non a catalogo
}

export function defaultState() {
  const pantry = {};
  return {
    version: 15,
    dataSchemaVersion: DATA_SCHEMA_VERSION,
    settings: clone(DEFAULT_SETTINGS),
    products: clone(PRODUCTS).map(p => normalizeProduct(p, { builtin: true })),
    recipes: clone(RECIPES),
    plan: clone(BASE_PLAN),
    autoPlanBaseline: {},                  // ricetta originaria dei soli cambi automatici futuri
    stockPlanBaseline: {},                 // ricetta originaria dei cambi automatici dovuti alla dispensa
    pantry,                              // {pid: qty in g/ml/pz}
    pantryExpected: {},                  // valore atteso calcolato dall'app (guardia modifiche)
    purchaseLog: [],                     // [{pid, qty, at, week}] acquisti registrati
    stockMovements: [],                  // correzioni manuali [{id,pid,before,after,delta,reason,at}]
    mealConsumption: {},                 // {'day:slot:person': {at, used}}
    mealSkips: {},                       // {'day:slot:person': {at, reason, recipe, kcal, cost}} pasti non fatti in casa
    leftovers: [],                       // [{id, pid, qty, dayIdx, slot, person, at, fromISO}] ingredienti avanzati da un pasto
    substitutions: {},                   // {[week]: {origPid: newPid}}
    autoPantrySubstitutions: {},          // sostituzioni inferite da prodotti manuali realmente disponibili
    packOverrides: {},                   // {[week]: {rowKey: packs}}
    rowOverrides: {},                    // {[week]: {rowKey: {packQty, price}}} formato/prezzo reali trovati al supermercato
    shoppingStatus: {},                  // {[week]: {rowKey: 'todo'|'bought'}}
    shoppingTrips: {},                   // {[week]: {date, nextDate, confirmedAt}}
    manualPurchases: [],                 // [{id, pid, week, packs, status}]
    freezer: {},                         // {pid: true|false} cosa tieni in congelatore
    thawDone: {},                        // {'day:slot:pid': ISO} scongelamenti già avviati
    prepDone: {},                        // {'day:slot:person:kind': ISO} preparazioni completate
    notificationLog: {},                 // deduplica notifiche locali già mostrate
    household: defaultHousehold(),
    ui: { view: 'dashboard', plannerDay: null, plannerAutoISO: null, week: null, pantryTab: 'food' },
  };
}

function cleanNumber(value, fallback = 0) {
  const n = +value;
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function normalizeNutrition(value) {
  const source = value && typeof value === 'object' ? value : {};
  return Object.fromEntries(NUTRITION_KEYS.map(k => [k, cleanNumber(source[k], 0)]));
}

// Il catalogo vive nello stato persistente. Ogni prodotto viene normalizzato senza
// cambiare il suo id: quell'id è referenziato da ricette, dispensa e storico.
function normalizeProduct(raw, { builtin = false, placeholder = false } = {}) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const id = String(p.id || '').trim();
  const unit = FOOD_UNITS.has(p.unit) ? p.unit : 'g';
  const manual = builtin ? false : (placeholder || p.manual === true || p.custom === true || p.origin === 'user' || p.origin === 'legacy');
  const nutritionKnown = typeof p.nutritionKnown === 'boolean' ? p.nutritionKnown : builtin;
  const priceKnown = typeof p.priceKnown === 'boolean' ? p.priceKnown : (builtin || cleanNumber(p.price, 0) > 0);
  return {
    ...p,
    id,
    name: String(p.name || (placeholder ? `Prodotto non riconosciuto (${id})` : id || 'Prodotto senza nome')).trim(),
    category: String(p.category || (placeholder ? 'Da verificare' : 'Altro')).trim(),
    packQty: Math.max(1, Math.round(cleanNumber(p.packQty, 1))),
    unit,
    price: Math.round(cleanNumber(p.price, 0) * 100) / 100,
    priceKnown,
    kind: 'food',
    manual,
    custom: manual,
    origin: builtin ? 'catalog' : (p.origin || (placeholder ? 'legacy' : 'user')),
    archived: placeholder ? true : !!p.archived,
    placeholder: placeholder || !!p.placeholder,
    nutrition: normalizeNutrition(p.nutrition),
    nutritionKnown,
    nutritionBasis: unit === 'pz' ? 'piece' : '100',
    sub: p.sub || null,
    createdAt: p.createdAt || null,
    updatedAt: p.updatedAt || null,
  };
}

function addObjectKeys(target, value) {
  if (!value || typeof value !== 'object') return;
  for (const key of Object.keys(value)) if (key) target.add(key);
}

function collectReferencedProductIds(source) {
  const ids = new Set();
  addObjectKeys(ids, source.pantry);
  addObjectKeys(ids, source.pantryExpected);
  for (const row of source.purchaseLog || []) if (row?.pid) ids.add(String(row.pid));
  for (const row of source.stockMovements || []) if (row?.pid) ids.add(String(row.pid));
  for (const row of source.manualPurchases || []) if (row?.pid) ids.add(String(row.pid));
  for (const row of source.leftovers || []) if (row?.pid) ids.add(String(row.pid));
  for (const week of Object.values(source.substitutions || {})) {
    if (!week || typeof week !== 'object') continue;
    for (const [from, to] of Object.entries(week)) { if (from) ids.add(from); if (to) ids.add(String(to)); }
  }
  addObjectKeys(ids, source.freezer);
  for (const key of Object.keys(source.thawDone || {})) {
    const pid = key.split(':').pop();
    if (pid) ids.add(pid);
  }
  for (const rec of Object.values(source.mealConsumption || {})) {
    addObjectKeys(ids, rec?.used);
    addObjectKeys(ids, rec?.left);
    addObjectKeys(ids, rec?.portions);
  }
  for (const recipe of Object.values(source.recipes || {})) {
    addObjectKeys(ids, recipe?.ingredients);
    for (const course of recipe?.courses || []) addObjectKeys(ids, course?.ingredients);
  }
  for (const keyed of [source.shoppingStatus, source.packOverrides, source.rowOverrides]) {
    for (const week of Object.values(keyed || {})) {
      for (const key of Object.keys(week || {})) if (key.startsWith('p:')) ids.add(key.slice(2));
    }
  }
  return ids;
}

// Merge idempotente: i prodotti builtin nuovi vengono aggiunti, le personalizzazioni
// già salvate restano, e nessun pid storico diventa invisibile per mancanza di catalogo.
function mergeProducts(savedProducts, source) {
  const saved = Array.isArray(savedProducts) ? savedProducts : [];
  const savedById = new Map();
  const savedOrder = [];
  for (const item of saved) {
    const id = String(item?.id || '').trim();
    if (!id) continue;
    if (!savedById.has(id)) savedOrder.push(id);
    savedById.set(id, item);
  }
  const builtinIds = new Set(PRODUCTS.map(p => p.id));
  const out = PRODUCTS.map(base => {
    const old = savedById.get(base.id);
    if (!old) return normalizeProduct(base, { builtin: true });
    return normalizeProduct({ ...base, ...old, nutrition: { ...(base.nutrition || {}), ...(old.nutrition || {}) } }, { builtin: true });
  });
  const known = new Set(out.map(p => p.id));
  for (const id of savedOrder) {
    if (builtinIds.has(id) || known.has(id)) continue;
    const normalized = normalizeProduct(savedById.get(id));
    if (!normalized.id) continue;
    out.push(normalized);
    known.add(id);
  }
  for (const pid of [...collectReferencedProductIds(source)].sort((a, b) => a.localeCompare(b))) {
    if (!pid || known.has(pid)) continue;
    out.push(normalizeProduct({ id: pid }, { placeholder: true }));
    known.add(pid);
  }
  return out;
}

export let state = null;

function migrateLegacy(old) {
  const s = defaultState();
  try {
    const os = old.settings || {};
    for (const k of Object.keys(DEFAULT_SETTINGS)) {
      if (os[k] !== undefined && k in DEFAULT_SETTINGS) s.settings[k] = os[k];
    }
    if (old.pantry && typeof old.pantry === 'object') {
      for (const [pid, qty] of Object.entries(old.pantry)) {
        if (typeof qty === 'number' && s.products.some(p => p.id === pid)) {
          s.pantry[pid] = qty;
          s.pantryExpected[pid] = qty;
        }
      }
    }
    if (old.mealConsumption) {
      for (const [k, v] of Object.entries(old.mealConsumption)) {
        if (v && v.used) s.mealConsumption[k] = { at: v.at || null, used: v.used };
      }
    }
    // Piano: conserva eventuali ricette cambiate manualmente
    if (Array.isArray(old.plan) && old.plan.length === 28) {
      old.plan.forEach((d, i) => {
        for (const slot of Object.keys(d.meals || {})) {
          for (const person of ['f', 'e']) {
            const rid = d.meals[slot]?.[person]?.recipe;
            if (rid && s.recipes[rid]) s.plan[i].meals[slot][person].recipe = rid;
          }
        }
      });
    }
    // Casa: conserva scorte e stato attivo dove possibile
    if (old.household && old.household.items) {
      for (const it of old.household.items) {
        const t = s.household.items[it.id];
        if (t) {
          t.active = !!it.active;
          if (typeof it.stockQty === 'number') t.stockPacks = +it.stockQty.toFixed(2);
          if (it.cycleDays) t.cycleDays = it.cycleDays;
          if (it.price) t.price = it.price;
        }
      }
    }
  } catch (e) { console.warn('Migrazione parziale:', e); }
  return s;
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.version === 15) { state = hydrate(parsed); return state; }
    }
  } catch (e) { console.warn('Stato v15 illeggibile:', e); }
  for (const k of LEGACY_KEYS) {
    try {
      const raw = localStorage.getItem(k);
      if (raw) {
        const old = JSON.parse(raw);
        state = migrateLegacy(old);
        save();
        return state;
      }
    } catch (e) { /* continua */ }
  }
  state = defaultState();
  save();
  return state;
}

function hydrate(s) {
  const base = defaultState();
  const out = { ...base, ...s };
  out.dataSchemaVersion = DATA_SCHEMA_VERSION;
  out.settings = { ...base.settings, ...(s.settings || {}) };
  // 2 L/persona è la nuova regola standard. Mantieni eventuali valori scelti
  // esplicitamente dall'utente; migra solo il vecchio default 2,5 L.
  if (out.settings.dailyWaterMl === 2500 && (!s.settings || s.settings.dailyWaterMl === undefined || s.settings.dailyWaterMl === 2500)) out.settings.dailyWaterMl = 2000;
  // Funzione rimossa: vecchi backup non devono continuare a riscalare porzioni e spesa.
  delete out.settings.extraKcalF;
  delete out.settings.extraKcalE;
  delete out.settings.extraSlotF;
  delete out.settings.extraSlotE;
  out.household = { ...base.household, ...(s.household || {}) };
  out.household.items = { ...base.household.items, ...(s.household?.items || {}) };
  out.household.purchaseLog = Array.isArray(s.household?.purchaseLog) ? s.household.purchaseLog : [];
  out.ui = { ...base.ui, ...(s.ui || {}) };
  out.stockMovements = Array.isArray(s.stockMovements) ? s.stockMovements : [];
  out.products = mergeProducts(s.products, out);
  out.pantry = out.pantry && typeof out.pantry === 'object' ? out.pantry : {};
  out.pantryExpected = out.pantryExpected && typeof out.pantryExpected === 'object' ? out.pantryExpected : {};
  for (const [pid, qty] of Object.entries(out.pantry)) {
    if (out.pantryExpected[pid] === undefined && Number.isFinite(+qty)) out.pantryExpected[pid] = Math.max(0, Math.round(+qty));
  }
  state = out;
  return out;
}

export function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
  catch (e) { console.warn('Salvataggio non riuscito:', e); }
  // Le viste salvano tutte attraverso questo punto: un evento leggero permette
  // al Segretario di rivalutare subito le sole azioni realmente eseguibili.
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
    window.dispatchEvent(new CustomEvent('spesasmart:state-saved'));
  }
}

export function resetAll() {
  state = defaultState();
  save();
}

export function exportState() {
  return JSON.stringify(state, null, 2);
}

// Importa un backup: accetta sia lo stato v15 sia versioni precedenti (passa dalla migrazione).
export function importState(json) {
  const parsed = JSON.parse(json);
  if (parsed && parsed.version === 15) { state = hydrate(parsed); }
  else { state = migrateLegacy(parsed); }
  save();
  return state;
}

// Prodotti: lookup rapido
export function product(pid) {
  return state.products.find(p => p.id === pid) || null;
}

function recipeUsesProduct(recipe, pid) {
  if (recipe?.ingredients && Object.prototype.hasOwnProperty.call(recipe.ingredients, pid)) return true;
  return (recipe?.courses || []).some(c => c?.ingredients && Object.prototype.hasOwnProperty.call(c.ingredients, pid));
}

// Un prodotto archiviato resta visibile se serve ancora a ricette, scorte o fatti storici.
export function productHasReferences(pid) {
  if (!pid || !state) return false;
  if ((state.pantry?.[pid] || 0) > 0 || (state.pantryExpected?.[pid] || 0) > 0) return true;
  if ((state.purchaseLog || []).some(x => x.pid === pid)) return true;
  if ((state.stockMovements || []).some(x => x.pid === pid)) return true;
  if ((state.manualPurchases || []).some(x => x.pid === pid)) return true;
  if ((state.leftovers || []).some(x => x.pid === pid)) return true;
  if (Object.values(state.recipes || {}).some(r => recipeUsesProduct(r, pid))) return true;
  for (const rec of Object.values(state.mealConsumption || {})) {
    if ([rec?.used, rec?.left, rec?.portions].some(x => x && Object.prototype.hasOwnProperty.call(x, pid))) return true;
  }
  for (const week of Object.values(state.substitutions || {})) {
    if (week && (Object.prototype.hasOwnProperty.call(week, pid) || Object.values(week).includes(pid))) return true;
  }
  if (Object.prototype.hasOwnProperty.call(state.freezer || {}, pid)) return true;
  if (Object.keys(state.thawDone || {}).some(key => key.split(':').pop() === pid)) return true;
  for (const keyed of [state.shoppingStatus, state.packOverrides, state.rowOverrides]) {
    if (Object.values(keyed || {}).some(week => Object.keys(week || {}).includes('p:' + pid))) return true;
  }
  return false;
}

export function manualProductUnitLocked(pid) {
  return productHasReferences(pid);
}

function normalizedName(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('it');
}

function validateManualProduct(input, currentId = null) {
  const name = String(input?.name || '').trim().replace(/\s+/g, ' ');
  if (name.length < 2) return { ok: false, code: 'name', reason: 'Inserisci un nome di almeno 2 caratteri.' };
  if (name.length > 100) return { ok: false, code: 'name', reason: 'Il nome non può superare 100 caratteri.' };
  const unit = String(input?.unit || 'g');
  if (!FOOD_UNITS.has(unit)) return { ok: false, code: 'unit', reason: 'L’unità deve essere g, ml oppure pz.' };
  const packQty = +input?.packQty;
  if (!Number.isFinite(packQty) || packQty <= 0) return { ok: false, code: 'packQty', reason: 'La quantità della confezione deve essere maggiore di zero.' };
  const price = +input?.price;
  if (!Number.isFinite(price) || price < 0) return { ok: false, code: 'price', reason: 'Il prezzo non è valido.' };
  const duplicate = state.products.find(p => p.id !== currentId && normalizedName(p.name) === normalizedName(name) && p.unit === unit);
  if (duplicate) return { ok: false, code: 'duplicate', reason: 'Esiste già un prodotto con questo nome e unità.', product: duplicate };
  const nutritionKnown = input?.nutritionKnown === true;
  const priceKnown = typeof input?.priceKnown === 'boolean' ? input.priceKnown : price > 0;
  const nutrition = normalizeNutrition(input?.nutrition);
  if (nutritionKnown) {
    for (const key of NUTRITION_KEYS) {
      const raw = input?.nutrition?.[key];
      if (!Number.isFinite(+raw) || +raw < 0) return { ok: false, code: 'nutrition', reason: 'Completa tutti i valori nutrizionali con numeri non negativi.' };
    }
  }
  return {
    ok: true,
    value: {
      name,
      category: String(input?.category || 'Altro').trim() || 'Altro',
      packQty: Math.max(1, Math.round(packQty)),
      unit,
      price: Math.round(price * 100) / 100,
      priceKnown,
      nutritionKnown,
      nutrition: nutritionKnown ? nutrition : normalizeNutrition(null),
      nutritionBasis: unit === 'pz' ? 'piece' : '100',
    },
  };
}

function manualProductId(name) {
  const slug = String(name || 'prodotto').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 36) || 'prodotto';
  const base = 'manual_' + slug;
  let id = base;
  let n = 2;
  while (state.products.some(p => p.id === id)) id = `${base}_${n++}`;
  return id;
}

export function createManualProduct(input = {}) {
  const valid = validateManualProduct(input);
  if (!valid.ok) return valid;
  const rawStock = input.initialStock ?? input.stockQty ?? 0;
  const initialStock = +rawStock;
  if (!Number.isFinite(initialStock) || initialStock < 0) return { ok: false, code: 'stock', reason: 'La quantità iniziale non è valida.' };
  const now = new Date().toISOString();
  const created = normalizeProduct({
    id: manualProductId(valid.value.name),
    ...valid.value,
    manual: true,
    custom: true,
    origin: 'user',
    archived: false,
    placeholder: false,
    sub: null,
    createdAt: now,
    updatedAt: now,
  });
  state.products.push(created);
  setManualStock(created.id, initialStock, { reason: 'initial-stock' });
  return { ok: true, product: created };
}

export function updateManualProduct(pid, patch = {}) {
  const current = product(pid);
  if (!current) return { ok: false, code: 'not-found', reason: 'Prodotto non trovato.' };
  if (!current.manual && !current.custom) return { ok: false, code: 'readonly', reason: 'I prodotti del catalogo base non si modificano da questa schermata.' };
  const candidate = {
    ...current,
    ...patch,
    nutrition: { ...(current.nutrition || {}), ...(patch.nutrition || {}) },
    nutritionKnown: patch.nutritionKnown === undefined ? current.nutritionKnown : patch.nutritionKnown,
    priceKnown: patch.priceKnown === undefined ? current.priceKnown : patch.priceKnown,
  };
  if (candidate.unit !== current.unit && manualProductUnitLocked(pid)) {
    return { ok: false, code: 'unit-locked', reason: `L’unità ${current.unit} non può cambiare perché il prodotto è già usato in scorte, ricette o storico.` };
  }
  const valid = validateManualProduct(candidate, pid);
  if (!valid.ok) return valid;
  const updated = normalizeProduct({
    ...current,
    ...valid.value,
    archived: patch.archived === undefined ? current.archived : !!patch.archived,
    placeholder: patch.placeholder === undefined ? current.placeholder : !!patch.placeholder,
    origin: 'user',
    manual: true,
    custom: true,
    updatedAt: new Date().toISOString(),
  });
  const index = state.products.findIndex(p => p.id === pid);
  state.products[index] = updated;
  return { ok: true, product: updated };
}

export function archiveManualProduct(pid) {
  const current = product(pid);
  if (!current) return { ok: false, code: 'not-found', reason: 'Prodotto non trovato.' };
  if (!current.manual && !current.custom) return { ok: false, code: 'readonly', reason: 'Un prodotto del catalogo base non può essere archiviato.' };
  const archived = { ...current, archived: true, updatedAt: new Date().toISOString() };
  state.products[state.products.findIndex(p => p.id === pid)] = archived;
  return { ok: true, product: archived };
}

// Registra una variazione di dispensa decisa dall'app (acquisto o consumo): allinea anche il valore atteso.
export function setStock(pid, qty) {
  const before = Math.max(0, Math.round(state.pantry[pid] || 0));
  state.pantry[pid] = Math.max(0, Math.round(qty));
  state.pantryExpected[pid] = state.pantry[pid];
  if (before !== state.pantry[pid] && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
    window.dispatchEvent(new CustomEvent('spesasmart:pantry-changed', { detail: { pid, before, after: state.pantry[pid] } }));
  }
}

export function addStock(pid, delta) {
  setStock(pid, (state.pantry[pid] || 0) + delta);
}

function stockMovementId() {
  return 'stock_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// Registra un acquisto dimenticato senza toccare di nuovo la scorta: la modal
// ha gia salvato il conteggio reale. Quantita e totale pagato sono espliciti.
export function recordForgottenPurchase(pid, qty, totalPaid, week = state.ui?.week || 1) {
  const p = product(pid);
  const amount = +totalPaid;
  const quantity = Math.max(0, Math.round(+qty || 0));
  const operationalWeek = Math.min(4, Math.max(1, Math.round(+week || 1)));
  if (!p) return { ok: false, code: 'not-found', reason: 'Prodotto non trovato.' };
  if (!(quantity > 0)) return { ok: false, code: 'quantity', reason: 'Inserisci la quantita realmente acquistata.' };
  if (!Number.isFinite(amount) || amount < 0) return { ok: false, code: 'amount', reason: 'Inserisci il totale realmente pagato.' };
  const id = 'forgot_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const totalCents = Math.round(amount * 100);
  const packQty = Math.max(1, Math.round(p.packQty || 1));
  const packs = quantity / packQty;
  const trip = state.shoppingTrips?.[operationalWeek];
  const line = {
    id, rowKey: `forgot:${id}`, tripId: trip?.id || `trip_${trip?.date || todayISO()}_${operationalWeek}`,
    category: 'food', source: 'forgotten-purchase', pid, qty: quantity,
    packs: Math.round(packs * 100) / 100, packQty,
    unitPriceCents: packs > 0 ? Math.round(totalCents / packs) : totalCents,
    totalCents, cost: totalCents / 100,
    at: trip?.date || todayISO(), createdAt: new Date().toISOString(), week: operationalWeek,
  };
  if (!Array.isArray(state.purchaseLog)) state.purchaseLog = [];
  state.purchaseLog.push(line);
  return { ok: true, line };
}

// Correzione dichiarata dall'utente dopo un conteggio reale. È distinta dai consumi
// e dagli acquisti automatici, che continuano a usare setStock/addStock e i propri log.
export function setManualStock(pid, qty, { reason = 'manual-correction' } = {}) {
  if (!product(pid)) return { ok: false, code: 'not-found', reason: 'Prodotto non trovato.' };
  const value = +qty;
  if (!Number.isFinite(value) || value < 0) return { ok: false, code: 'stock', reason: 'La quantità reale non è valida.' };
  const before = Math.max(0, Math.round(state.pantry[pid] || 0));
  const after = Math.max(0, Math.round(value));
  setStock(pid, after);
  if (before !== after) {
    if (!Array.isArray(state.stockMovements)) state.stockMovements = [];
    state.stockMovements.push({
      id: stockMovementId(), pid, before, after, delta: after - before,
      reason: String(reason || 'manual-correction'), at: new Date().toISOString(),
    });
  }
  return { ok: true, product: product(pid), before, after };
}

// Modifica manuale con guardia: restituisce null se ok, oppure {expected, value} se serve conferma.
export function manualSetStock(pid, qty, force) {
  const expected = state.pantryExpected[pid];
  const value = Math.max(0, Math.round(qty));
  const p = product(pid);
  const tol = p ? Math.max(p.packQty * 0.15, 1) : 1;
  if (!force && expected !== undefined && Math.abs(expected - value) > tol) {
    return { expected, value };
  }
  setManualStock(pid, value, { reason: force ? 'manual-correction-confirmed' : 'manual-correction' });
  return null;
}
