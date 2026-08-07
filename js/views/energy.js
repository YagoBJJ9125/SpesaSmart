// Bilancio calorico della giornata, condiviso fra Piano ricettario e Segretario.
// Mostra quanto hai davvero assunto (pasti consumati al netto degli avanzi + quello
// che hai mangiato fuori) e dove arrivi se completi i pasti ancora in programma.
import { state } from '../core/store.js';
import { esc, plur, openModal, closeModal, fmtDayMonth } from '../core/dom.js';
import { dayEnergy, dayName, isoForDay } from '../engine/planner.js';
import { OUTSIDE_PRESETS } from '../data/outside.js';
import { mealKey } from '../engine/calc.js';
import { SLOT_LABELS } from '../data/plan.js';

function personRow(person, dayIdx) {
  const e = dayEnergy(dayIdx, person);
  const name = person === 'f' ? state.settings.profileF : state.settings.profileE;
  const pctSoFar = Math.min(100, Math.max(0, e.pctSoFar));
  const pctPlanned = Math.min(100 - pctSoFar, Math.max(0, e.target > 0 ? Math.round((e.planned / e.target) * 100) : 0));
  const over = e.projected > e.target * 1.08;
  const under = e.projected < e.target * 0.92;

  return `
  <div class="energy-row ${person}">
    <div class="row between" style="align-items:baseline">
      <div class="energy-name">${esc(name)}</div>
      <div class="energy-num"><b>${e.soFar}</b> <span class="faint">/ ${e.target} kcal assunte</span></div>
    </div>
    <div class="energy-bar" title="assunte ${e.soFar} · ancora in programma ${e.planned}">
      <span class="eaten" style="width:${pctSoFar}%"></span>
      <span class="plan" style="width:${pctPlanned}%"></span>
    </div>
    <div class="energy-detail">
      <span>🍽 Mangiato in casa <b>${e.eaten}</b></span>
      ${e.outside > 0 ? `<span>🥡 Fuori <b>${e.outside}</b></span>` : ''}
      <span>📋 Ancora in programma <b>${e.planned}</b></span>
    </div>
    <div class="energy-proj ${over ? 'over' : under ? 'under' : 'ok'}">
      A fine giornata: <b>${e.projected} kcal</b> —
      ${e.delta === 0 ? 'esattamente in linea con l\'obiettivo'
        : e.delta > 0 ? `<b>+${e.delta}</b> oltre l'obiettivo`
        : `<b>${Math.abs(e.delta)}</b> sotto l'obiettivo`}
    </div>
    ${e.skipsWithoutOutside ? `
      <div class="energy-hint">
        ${plur(e.skipsWithoutOutside, 'pasto saltato', 'pasti saltati')} senza indicare cosa hai mangiato fuori:
        ${e.slots.filter(s => s.status === 'skipped' && !s.outside).map(s => `<button class="sub-link" data-action="editOutside" data-day="${dayIdx}" data-slot="${s.slot}" data-person="${person}">✎ ${esc(SLOT_LABELS[s.slot].toLowerCase())}</button>`).join(' ')}
      </div>` : ''}
  </div>`;
}

export function energyCardHtml(dayIdx, { title = null } = {}) {
  return `
  <div class="card tight energy-card">
    <div class="row between">
      <h3 style="margin:0">⚖️ Bilancio calorico — ${esc(title || `${dayName(dayIdx).toLowerCase()} ${new Date(isoForDay(dayIdx) + 'T12:00:00').getDate()}`)}</h3>
    </div>
    <div class="muted" style="font-size:.78rem;margin:4px 0 10px">
      Si aggiorna quando confermi un pasto: conta quello che hai davvero mangiato, toglie gli avanzi e somma quello che hai mangiato fuori.
    </div>
    <div class="energy-grid">
      ${personRow('f', dayIdx)}
      ${personRow('e', dayIdx)}
    </div>
  </div>`;
}

// --- pasto consumato fuori casa ---------------------------------------------
// Saltare un pasto del piano non vuol dire non aver mangiato: qui si registra cosa
// hai preso fuori e quante kcal valgono, così il bilancio della giornata resta vero.
export function outsideFieldsHtml(cur = null) {
  return `
  <div class="field">
    <label>Cosa hai mangiato fuori? (facoltativo)</label>
    <input id="outDesc" placeholder="es. pizza margherita e una birra" value="${esc(cur?.desc || '')}">
  </div>
  <div class="row" style="margin:8px 0">
    ${OUTSIDE_PRESETS.map(o => `<button class="chip out-preset" data-kcal="${o.kcal}" data-desc="${esc(o.desc)}">${esc(o.label)} <span class="faint">${o.kcal}</span></button>`).join('')}
  </div>
  <div class="field" style="max-width:180px">
    <label>Calorie stimate</label>
    <div class="input-suffix"><input id="outKcal" type="number" min="0" step="50" value="${cur?.kcal || 0}"><span>kcal</span></div>
  </div>`;
}

export function wireOutsideFields(m) {
  m.addEventListener('click', (ev) => {
    const b = ev.target.closest('.out-preset');
    if (!b) return;
    m.querySelector('#outKcal').value = b.dataset.kcal;
    const d = m.querySelector('#outDesc');
    if (b.dataset.desc && !d.value.trim()) d.value = b.dataset.desc;
    m.querySelectorAll('.out-preset').forEach(x => x.classList.toggle('on', x === b));
  });
}

export function readOutside(m) {
  return { desc: m.querySelector('#outDesc')?.value.trim() || '', kcal: +m.querySelector('#outKcal')?.value || 0 };
}

export function openOutsideModal(dayIdx, slot, person) {
  const cur = state.mealSkips?.[mealKey(dayIdx, slot, person)]?.outside || null;
  const who = person === 'f' ? state.settings.profileF : state.settings.profileE;
  return new Promise((resolve) => {
    const m = openModal(`
      <h3>🥡 Pasto fuori casa</h3>
      <div class="modal-body">
        <p style="margin-top:0">${esc(SLOT_LABELS[slot])} di ${esc(dayName(dayIdx).toLowerCase())} ${esc(fmtDayMonth(isoForDay(dayIdx)))} · <b>${esc(who)}</b></p>
        <p class="faint">Non tocca la dispensa — non viene da casa — ma entra nel bilancio calorico della giornata.</p>
        ${outsideFieldsHtml(cur)}
      </div>
      <div class="modal-actions">
        <button class="btn ghost" data-x="cancel">Annulla</button>
        ${cur ? '<button class="btn secondary" data-x="clear">Rimuovi</button>' : ''}
        <button class="btn" data-x="ok">Salva</button>
      </div>`);
    wireOutsideFields(m);
    m.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-x]');
      if (!b) return;
      const val = b.dataset.x === 'ok' ? readOutside(m) : b.dataset.x === 'clear' ? { desc: '', kcal: 0 } : null;
      closeModal();
      resolve(b.dataset.x === 'cancel' ? undefined : val);
    });
  });
}
