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
  const signature = [...dueThaw.map(t => `thaw:${t.key}`), ...duePrep.map(t => `prep:${t.key}`)].sort().join('|');
  const logKey = `${new Date().toISOString().slice(0, 10)}:${signature}`;
  if (!force && state.notificationLog[logKey]) return false;

  const parts = [];
  if (dueThaw.length) parts.push(`${dueThaw.length} alimento${dueThaw.length === 1 ? '' : 'i'} da spostare in frigo`);
  if (duePrep.length) parts.push(`${duePrep.length} preparazion${duePrep.length === 1 ? 'e' : 'i'} da avviare`);
  await show('SpesaSmart · prepara il prossimo pasto', parts.join(' · '), 'spesasmart-prep');
  state.notificationLog[logKey] = new Date().toISOString();
  save();
  return true;
}

export function initPrepNotifications() {
  if (!notificationSupport()) return;
  checkPrepNotifications().catch(() => {});
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkPrepNotifications().catch(() => {});
  });
  window.setInterval(() => checkPrepNotifications().catch(() => {}), 15 * 60 * 1000);
}
