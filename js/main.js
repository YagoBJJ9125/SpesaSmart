// Entry point: inizializza stato, tema, router fra le viste, auto-update.
import { state, loadState, save } from './core/store.js';
import { $, $$ } from './core/dom.js';
import { initUpdater } from './core/updater.js';
import { APP_VERSION } from './core/version.js';
import { initPrepNotifications } from './core/notifications.js';
import { rebalanceMealVariety, reconcilePlanToPantry } from './engine/planner.js';

import { renderDashboard } from './views/dashboard.js';
import { renderPlanner } from './views/planner.js';
import { renderShopping } from './views/shopping.js';
import { renderPantry } from './views/pantry.js';
import { renderHousehold } from './views/household.js';
import { renderPrep } from './views/prep.js';
import { renderSettings } from './views/settings.js';

const VIEWS = {
  dashboard: renderDashboard,
  planner: renderPlanner,
  shopping: renderShopping,
  pantry: renderPantry,
  household: renderHousehold,
  prep: renderPrep,
  settings: renderSettings,
};

loadState();
const varietyRepair = rebalanceMealVariety();
const stockRepair = reconcilePlanToPantry();
if (varietyRepair.swaps || stockRepair.changed || stockRepair.blocked.length) save();
applyTheme();

export function rerender() {
  const view = state.ui.view || 'dashboard';
  const el = $('#view-' + view);
  if (el && VIEWS[view]) VIEWS[view](el);
}

// Acquisti, consumi e correzioni manuali possono cambiare molte righe insieme.
// Un solo ricalcolo a fine transazione riallinea piano, spesa e Segretario.
let pantryReconcileQueued = false;
window.addEventListener('spesasmart:pantry-changed', () => {
  if (pantryReconcileQueued) return;
  pantryReconcileQueued = true;
  queueMicrotask(() => {
    pantryReconcileQueued = false;
    const result = reconcilePlanToPantry();
    if (result.changed || result.blocked.length) save();
    rerender();
  });
});

export function goTo(view) {
  if (!VIEWS[view]) return;
  state.ui.view = view;
  save();
  $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === view));
  $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + view));
  rerender();
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
}

function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.settings.theme || 'light');
  const btn = $('#themeBtn');
  if (btn) btn.textContent = state.settings.theme === 'dark' ? '☀️' : '🌙';
}

function toggleTheme() {
  state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
  save();
  applyTheme();
}

$('#tabs').addEventListener('click', (ev) => {
  const b = ev.target.closest('.tab');
  if (b) goTo(b.dataset.tab);
});
// Un solo gestore delegato per le azioni dell'intestazione (#themeBtn porta data-action="toggleTheme").
document.body.addEventListener('click', (ev) => {
  if (ev.target.closest('[data-action="checkUpdate"]')) window.checkAppUpdate && window.checkAppUpdate();
  else if (ev.target.closest('[data-action="toggleTheme"]')) toggleTheme();
});

window.SpesaSmart = { goTo, rerender, state };

goTo(state.ui.view || 'dashboard');
initUpdater();
initPrepNotifications();
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (ev) => {
    if (ev.data?.type === 'OPEN_VIEW' && ev.data.view) goTo(ev.data.view);
  });
}

// Il piè di pagina mostra la versione realmente in esecuzione, e segnala se il
// server ne ha una più recente (in quel caso l'updater sta già ricaricando).
const v = document.getElementById('buildFooter');
if (v) v.textContent = `SpesaSmart v${APP_VERSION}`;
fetch('./version.json?t=' + Date.now(), { cache: 'no-store' })
  .then(r => r.json())
  .then(j => {
    if (v && j.version && j.version !== APP_VERSION) v.textContent = `SpesaSmart v${APP_VERSION} · disponibile v${j.version}`;
  })
  .catch(() => {});
