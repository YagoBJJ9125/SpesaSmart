// Utility DOM e formattazione condivise dalle viste.
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export const eur = (n) => '€' + (Math.round((+n || 0) * 100) / 100).toFixed(2).replace('.', ',');

// Numero "all'italiana": virgola decimale e niente zeri inutili (0,5 · 2 · 1,25).
export function fmtNum(n) {
  const v = Math.round((+n || 0) * 100) / 100;
  return (Number.isInteger(v) ? String(v) : String(v).replace('.', ','));
}

// Concordanza singolare/plurale: plur(1,'prodotto','prodotti') -> "1 prodotto".
export function plur(n, one, many) { return `${n} ${n === 1 ? one : many}`; }

export function fmtQty(qty, unit) {
  const q = Math.round(+qty || 0);
  if (unit === 'g' && q >= 1000) return (q / 1000).toFixed(q % 1000 ? 1 : 0).replace('.', ',') + ' kg';
  if (unit === 'ml' && q >= 1000) return (q / 1000).toFixed(q % 1000 ? 1 : 0).replace('.', ',') + ' L';
  return q + ' ' + unit;
}

export function todayISO() {
  // Data locale, non UTC: toISOString() sposta indietro di un giorno per i fusi a est di Greenwich
  // nelle prime ore del mattino, e l'app finirebbe per mostrare il giorno sbagliato.
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addDays(iso, days) {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function fmtDate(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

export const WEEKDAY_NAMES = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];
export const MONTH_ABBR = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

// 0 = domenica … 6 = sabato (come Date.getDay)
export function weekdayIndex(iso) { return iso ? new Date(iso + 'T12:00:00').getDay() : 0; }
export function weekdayName(iso) { return iso ? WEEKDAY_NAMES[weekdayIndex(iso)] : ''; }

// "7 ago"
export function fmtDayMonth(iso) {
  if (!iso) return '—';
  const d = new Date(iso + 'T12:00:00');
  return `${d.getDate()} ${MONTH_ABBR[d.getMonth()]}`;
}

// "ven 7 ago"
export function fmtDateShort(iso) {
  if (!iso) return '—';
  return `${weekdayName(iso).slice(0, 3).toLowerCase()} ${fmtDayMonth(iso)}`;
}

export function daysBetween(a, b) {
  return Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000);
}

// Event delegation: un solo listener sul root, azioni dichiarate con data-action / data-change.
// Le viste richiamano onAction a ogni render: i listener vengono agganciati una sola volta
// per root e le chiamate successive si limitano a sostituire la tabella delle azioni
// (senza questo ogni re-render aggiungerebbe un listener e i click partirebbero più volte).
const wired = new WeakMap();
export function onAction(root, dispatchTable) {
  const existing = wired.get(root);
  if (existing) { existing.table = dispatchTable; return; }

  const ref = { table: dispatchTable };
  wired.set(root, ref);
  const handle = (ev, attr) => {
    const el = ev.target.closest('[data-' + attr + ']');
    if (!el || !root.contains(el)) return;
    const fn = ref.table[el.dataset[attr]];
    if (fn) fn(el.dataset, el, ev);
  };
  root.addEventListener('click', (ev) => handle(ev, 'action'));
  root.addEventListener('change', (ev) => handle(ev, 'change'));
}

let modalRoot = null;
export function openModal(html) {
  closeModal();
  modalRoot = document.createElement('div');
  modalRoot.className = 'modal-backdrop';
  modalRoot.innerHTML = `<div class="modal" role="dialog" aria-modal="true">
    <button class="modal-close" type="button" data-modal-close aria-label="Chiudi">×</button>
    ${html}
  </div>`;
  modalRoot.addEventListener('click', (ev) => {
    if (ev.target === modalRoot || ev.target.closest('[data-modal-close]')) closeModal();
  });
  modalRoot.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closeModal(); });
  document.body.appendChild(modalRoot);
  modalRoot.querySelector('[data-modal-close]')?.focus({ preventScroll: true });
  return modalRoot;
}
export function closeModal() {
  if (modalRoot) { modalRoot.remove(); modalRoot = null; }
}
export function confirmModal({ title, body, okLabel = 'Conferma', danger = false }) {
  return new Promise((resolve) => {
    const m = openModal(`
      <h3>${esc(title)}</h3>
      <div class="modal-body">${body}</div>
      <div class="modal-actions">
        <button class="btn ghost" data-x="no">Annulla</button>
        <button class="btn ${danger ? 'danger' : 'primary'}" data-x="yes">${esc(okLabel)}</button>
      </div>`);
    m.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-x]');
      if (!b) return;
      closeModal();
      resolve(b.dataset.x === 'yes');
    });
  });
}

let toastTimer = null;
export function toast(msg, kind = 'info', sticky = false) {
  let t = $('#toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    document.body.appendChild(t);
  }
  t.className = 'toast show ' + kind;
  t.innerHTML = msg;
  clearTimeout(toastTimer);
  if (!sticky) toastTimer = setTimeout(() => t.classList.remove('show'), 4000);
}
