// Auto-aggiornamento: confronta la versione del codice in esecuzione (APP_VERSION)
// con version.json sul server, a intervalli e quando l'app torna in primo piano.
// Se il server è più avanti, svuota le cache del service worker e ricarica.
//
// Il confronto è con la versione *in esecuzione*, non con quella letta all'avvio:
// altrimenti un avvio che serve JS vecchio dalla cache leggerebbe comunque il
// version.json nuovo e l'app si dichiarerebbe aggiornata pur non essendolo.
import { toast } from './dom.js';
import { APP_VERSION } from './version.js';

// Ricordiamo l'ultima versione per cui abbiamo già tentato un ricaricamento:
// se il tentativo non basta (es. version.json e codice pubblicato non allineati)
// evitiamo di ricaricare all'infinito e lasciamo la parola all'utente.
const ATTEMPT_KEY = 'spesasmart.updateAttempt';
let updating = false;

function attempted(v) {
  try { return sessionStorage.getItem(ATTEMPT_KEY) === v; } catch (e) { return false; }
}
function markAttempt(v) {
  try { if (v) sessionStorage.setItem(ATTEMPT_KEY, v); else sessionStorage.removeItem(ATTEMPT_KEY); } catch (e) { /* ignora */ }
}

async function fetchVersion() {
  try {
    const r = await fetch('./version.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return null;
    const j = await r.json();
    return j.version || null;
  } catch (e) { return null; }
}

export async function forceUpdate() {
  if (updating) return;
  updating = true;
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      for (const r of regs) { try { await r.update(); } catch (e) {} }
      if (navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_CACHES' });
      }
    }
    if (window.caches) {
      const keys = await caches.keys();
      await Promise.all(keys.map(k => caches.delete(k)));
    }
  } catch (e) { console.warn('Pulizia cache:', e); }
  const url = new URL(location.href);
  url.searchParams.set('refresh', Date.now());
  location.replace(url.toString());
}

async function check(silent) {
  const v = await fetchVersion();
  if (!v) {
    if (!silent) toast('Non riesco a controllare gli aggiornamenti: sei offline?', 'warn');
    return;
  }
  if (v === APP_VERSION) {
    markAttempt(null);
    if (!silent) toast(`L’app è già aggiornata (v${APP_VERSION}).`, 'ok');
    return;
  }
  // Il server ha una versione diversa da quella in esecuzione: c'è da aggiornare.
  if (silent && attempted(v)) {
    toast(`Nuova versione <b>${v}</b> disponibile: tocca 🔄 Aggiorna.`, 'update', true);
    return;
  }
  markAttempt(v);
  toast(`Nuova versione <b>${v}</b> disponibile: aggiorno l'app…`, 'update', true);
  setTimeout(forceUpdate, 2500);
}

export async function initUpdater() {
  if ('serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!updating) location.reload();
      });
      setInterval(() => reg.update().catch(() => {}), 5 * 60 * 1000);
    } catch (e) { console.warn('SW non registrato:', e); }
  }
  check(true);
  setInterval(() => check(true), 60 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check(true);
  });
  window.forceAppUpdate = forceUpdate;
  window.checkAppUpdate = () => check(false);
}
