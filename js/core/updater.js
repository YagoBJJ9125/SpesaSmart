// Auto-aggiornamento: interroga version.json ad intervalli e quando l'app torna in primo piano.
// Se la versione sul server cambia, svuota le cache del service worker e ricarica.
import { toast } from './dom.js';

let currentVersion = null;
let updating = false;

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
  if (!v) return;
  if (currentVersion === null) { currentVersion = v; return; }
  if (v !== currentVersion) {
    toast(`Nuova versione <b>${v}</b> disponibile: aggiorno l'app…`, 'update', true);
    setTimeout(forceUpdate, 4000);
  } else if (!silent) {
    toast('L’app è già aggiornata (v' + v + ').', 'ok');
  }
}

export async function initUpdater() {
  currentVersion = await fetchVersion();
  if ('serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!updating) location.reload();
      });
      setInterval(() => reg.update().catch(() => {}), 5 * 60 * 1000);
    } catch (e) { console.warn('SW non registrato:', e); }
  }
  setInterval(() => check(true), 60 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check(true);
  });
  window.forceAppUpdate = forceUpdate;
  window.checkAppUpdate = () => check(false);
}
