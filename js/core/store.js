// Store centrale: stato unico in localStorage con migrazione dalle versioni precedenti.
import { PRODUCTS } from '../data/products.js';
import { RECIPES } from '../data/recipes.js';
import { BASE_PLAN } from '../data/plan.js';
import { HOUSEHOLD_ITEMS } from '../data/household.js';
import { todayISO } from './dom.js';

export const STORAGE_KEY = 'spesasmart.v15';
export const LEGACY_KEYS = ['SpesaSmart_Federico_Emanuela_v14', 'SpesaSmart_Federico_Emanuela_v13'];

export const clone = (o) => JSON.parse(JSON.stringify(o));

export const DEFAULT_SETTINGS = {
  profileF: 'Federico',
  profileE: 'Emanuela',
  market: 'Tosano – Vicenza',
  theme: 'light',
  planStartDate: todayISO(),  // giorno 1 del piano: coincide con l'inizio della settimana di spesa
  planCycleStartWeek: 1,      // settimana del ciclo ricette da cui parte il piano
  shopCadenceDays: 7,         // ogni quanti giorni si va a fare la spesa
  budget: 90,                 // euro / settimana, solo alimenti
  householdMonthlyBudget: 35, // euro / mese, casa & persona
  targetKcalF: 2250,
  targetKcalE: 1650,
  targetProteinF: 110,
  targetProteinE: 85,
  targetFiber: 25,
  dailyWaterMl: 2500,
  extraKcalF: 0,              // kcal extra al giorno da distribuire
  extraKcalE: 0,
  extraSlotF: 'lunch',        // dove finiscono le kcal extra
  extraSlotE: 'snackPM',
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
  return { items, shoppingStatus: {}, packOverrides: {}, manual: [] };
  // shoppingStatus: {'week:id': 'bought'}; packOverrides: {[week]: {id: packs}}
  // manual: [{id, name, price, week, status}] acquisti una tantum non a catalogo
}

export function defaultState() {
  const pantry = {};
  return {
    version: 15,
    settings: clone(DEFAULT_SETTINGS),
    products: clone(PRODUCTS),
    recipes: clone(RECIPES),
    plan: clone(BASE_PLAN),
    autoPlanBaseline: {},                  // ricetta originaria dei soli cambi automatici futuri
    pantry,                              // {pid: qty in g/ml/pz}
    pantryExpected: {},                  // valore atteso calcolato dall'app (guardia modifiche)
    purchaseLog: [],                     // [{pid, qty, at, week}] acquisti registrati
    mealConsumption: {},                 // {'day:slot:person': {at, used}}
    mealSkips: {},                       // {'day:slot:person': {at, reason, recipe, kcal, cost}} pasti non fatti in casa
    leftovers: [],                       // [{id, pid, qty, dayIdx, slot, person, at, fromISO}] ingredienti avanzati da un pasto
    substitutions: {},                   // {[week]: {origPid: newPid}}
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
    ui: { view: 'dashboard', plannerDay: null, week: null, pantryTab: 'food' },
  };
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
  out.settings = { ...base.settings, ...(s.settings || {}) };
  out.household = { ...base.household, ...(s.household || {}) };
  out.household.items = { ...base.household.items, ...(s.household?.items || {}) };
  out.ui = { ...base.ui, ...(s.ui || {}) };
  state = out;
  return out;
}

export function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
  catch (e) { console.warn('Salvataggio non riuscito:', e); }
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

// Registra una variazione di dispensa decisa dall'app (acquisto o consumo): allinea anche il valore atteso.
export function setStock(pid, qty) {
  state.pantry[pid] = Math.max(0, Math.round(qty));
  state.pantryExpected[pid] = state.pantry[pid];
}

export function addStock(pid, delta) {
  setStock(pid, (state.pantry[pid] || 0) + delta);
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
  setStock(pid, value);
  return null;
}
