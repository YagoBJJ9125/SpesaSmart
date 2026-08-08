// Promemoria locali della PWA. Senza un server push il browser non può svegliare
// in modo garantito un'app completamente chiusa; il controllo parte all'avvio,
// al ritorno in primo piano e periodicamente mentre l'app è attiva.
import { state, save } from './store.js';
import { todayDayIndex } from '../engine/planner.js';
import { thawAgenda } from '../engine/freezer.js';
import { prepAgenda } from '../engine/prep.js';

export function notificationSupport() { return 'Notification' in window; }
export function notificationStatus() {
  if (!notificationSupport()) return 'unsupported';
  return Notification.permission;
}

export async function requestPrepNotifications() {
  if (!notificationSupport()) return false;
  const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  state.settings.prepNotifications = permission === 'granted';
  save();
  if (permission === 'granted') await checkPrepNotifications(true);
  return permission === 'granted';
}

export function disablePrepNotifications() {
  state.settings.prepNotifications = false;
  save();
}

async function show(title, body, tag) {
  const opts = { body, tag, icon: './icon-192.png', badge: './icon-192.png', data: { view: 'prep' } };
  if ('serviceWorker' in navigator) {
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification(title, opts);
  } else {
    new Notification(title, opts);
  }
}

export async function checkPrepNotifications(force = false) {
  if (!state?.settings?.prepNotifications || notificationStatus() !== 'granted') return false;
  const day = todayDayIndex();
  const thaw = thawAgenda(day);
  const prep = prepAgenda(day);
  const dueThaw = [...thaw.now, ...thaw.today].filter(t => !t.done);
  const duePrep = [...prep.overdue, ...prep.today].filter(t => !t.done);
  if (!dueThaw.length && !duePrep.length) return false;

  if (!state.notificationLog) state.notificationLog = {};
  // Il fingerprint comprende ricetta, quantità e scadenza: se il piano cambia,
  // la nuova azione non viene soppressa da una notifica del vecchio piano.
  const signature = [
    ...dueThaw.map(t => `thaw:${t.fingerprint}`),
    ...duePrep.map(t => `prep:${t.fingerprint}`),
  ].sort().join('|');
  const current = new Date();
  const localDay = `${current.getFullYear()}-${String(current.getMonth() + 1).padStart(2, '0')}-${String(current.getDate()).padStart(2, '0')}`;
  const logKey = `${localDay}:${signature}`;
  if (!force && state.notificationLog[logKey]) return false;

  const parts = [];
  if (dueThaw.length) parts.push(dueThaw.length === 1 ? '1 alimento da spostare in frigo' : `${dueThaw.length} alimenti da spostare in frigo`);
  if (duePrep.length) parts.push(`${duePrep.length} preparazion${duePrep.length === 1 ? 'e' : 'i'} da avviare`);
  await show('SpesaSmart · prepara il prossimo pasto', parts.join(' · '), 'spesasmart-prep');
  state.notificationLog[logKey] = new Date().toISOString();
  save();
  return true;
}

let scheduledCheck = null;
export function schedulePrepNotificationCheck(delay = 250) {
  if (typeof window === 'undefined' || typeof window.setTimeout !== 'function') return;
  if (scheduledCheck !== null) window.clearTimeout(scheduledCheck);
  scheduledCheck = window.setTimeout(() => {
    scheduledCheck = null;
    checkPrepNotifications().catch(() => {});
  }, delay);
}

export function initPrepNotifications() {
  if (!notificationSupport()) return;
  checkPrepNotifications().catch(() => {});
  window.addEventListener('spesasmart:state-saved', () => schedulePrepNotificationCheck());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkPrepNotifications().catch(() => {});
  });
  window.setInterval(() => checkPrepNotifications().catch(() => {}), 15 * 60 * 1000);
}
