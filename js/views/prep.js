// Vista Segretario: cosa fare oggi e stasera per essere pronti domani.
import { state, save } from '../core/store.js';
import { esc, eur, onAction, toast } from '../core/dom.js';
import { todayDayIndex, consumeMeal, undoMeal } from '../engine/planner.js';
import { prepReminders, todayAgenda } from '../engine/prep.js';

export function renderPrep(container) {
  const d = todayDayIndex();
  const day = state.plan[d];
  const agenda = todayAgenda(d);
  const reminders = prepReminders(d);
  const nextDay = state.plan[d + 1];

  container.innerHTML = `
    <div class="section-title"><h2>🧑‍🍳 Segretario</h2></div>
    <p class="muted" style="margin-top:-6px">Cosa fare oggi, cosa preparare stasera per domani.</p>

    <div class="card">
      <h3>📋 Agenda di oggi — ${esc(day?.name || '')}</h3>
      ${agenda.map(a => `
        <div class="agenda-item">
          <div class="agenda-time">${esc(a.slotLabel)}</div>
          <div style="flex:1">
            <div class="row between">
              <b class="${a.person === 'f' ? 'badge fed' : 'badge ema'}">${a.person === 'f' ? esc(state.settings.profileF) : esc(state.settings.profileE)}</b>
              <button class="btn small ${a.done ? 'ghost' : (a.person === 'f' ? 'fed' : 'ema')}" data-action="${a.done ? 'undo' : 'consume'}" data-slot="${a.slot}" data-person="${a.person}">
                ${a.done ? '↺ Annulla' : '✓ Fatto'}
              </button>
            </div>
            <div style="font-weight:800;font-size:.9rem;margin-top:3px">${esc(a.recipe.name)}</div>
            ${a.missing.length ? `<div class="faint" style="color:var(--warn)">⚠ Mancano: ${a.missing.map(m => esc(m.name)).join(', ')}</div>` : ''}
          </div>
        </div>`).join('') || '<div class="empty-state">Nessun pasto pianificato per oggi.</div>'}
    </div>

    <div class="card" style="margin-top:12px">
      <h3>🌙 Da preparare stasera per domani${nextDay ? ' (' + esc(nextDay.name) + ')' : ''}</h3>
      ${reminders.length === 0 ? '<div class="muted" style="font-size:.85rem">Nessuna preparazione anticipata necessaria: puoi cucinare tutto al momento.</div>' : `
        <div class="stack" style="gap:8px">
          ${reminders.map(r => `
            <div class="tip-card">
              <b>${esc(r.recipe)}</b> (${esc(r.slot)}, ${r.person === 'f' ? esc(state.settings.profileF) : esc(state.settings.profileE)})<br>
              ${esc(r.text)}
            </div>`).join('')}
        </div>`}
    </div>

    <div class="card" style="margin-top:12px">
      <h3>💡 Consiglio</h3>
      <p style="font-size:.86rem;margin:0">Controlla la <button class="sub-link" data-goto="shopping" style="font-size:.86rem">Spesa settimanale</button> prima di uscire: i prodotti mancanti per i pasti dei prossimi giorni sono già segnalati lì con le quantità corrette.</p>
    </div>
  `;

  container.querySelectorAll('[data-goto]').forEach(b => b.addEventListener('click', () => window.SpesaSmart.goTo(b.dataset.goto)));

  onAction(container, {
    consume: (ds) => { consumeMeal(d, ds.slot, ds.person); save(); toast('Segnato come consumato.', 'ok'); renderPrep(container); },
    undo: (ds) => { undoMeal(d, ds.slot, ds.person); save(); renderPrep(container); },
  });
}
