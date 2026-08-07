// Vista Segretario: cosa fare oggi, cosa tirare fuori dal congelatore, cosa preparare stasera.
import { state, save, product } from '../core/store.js';
import { esc, fmtQty, fmtDayMonth, onAction, toast } from '../core/dom.js';
import { SLOT_LABELS } from '../data/plan.js';
import { todayDayIndex, consumeMeal, undoMeal, skipMeal, unskipMeal, setMealOutside, mealIngredients, dayName, isoForDay, currentWeek, shoppingTrip, activeLeftovers, closeLeftover } from '../engine/planner.js';
import { prepReminders, todayAgenda } from '../engine/prep.js';
import { thawAgenda, markThawDone, undoThawDone, isFrozen } from '../engine/freezer.js';
import { pieceLabel } from '../data/portions.js';
import { energyCardHtml, openOutsideModal } from './energy.js';

// Ingredienti di un pasto con equivalenza in pezzi, così non serve pesare tutto.
function ingredientChips(dayIdx, slot, person) {
  const ing = mealIngredients(dayIdx, slot, person);
  const items = Object.entries(ing);
  if (!items.length) return '';
  return `<div class="ing-chips">${items.map(([pid, q]) => {
    const p = product(pid);
    const hint = pieceLabel(pid, q);
    return `<span class="chip">${esc(p?.name || pid)} <b class="nb">${fmtQty(q, p?.unit || '')}</b>${hint ? ` <i>${esc(hint)}</i>` : ''}${isFrozen(pid) ? ' 🧊' : ''}</span>`;
  }).join('')}</div>`;
}

function thawCardHtml(t, urgent) {
  const when = t.overdue ? 'Adesso (sei in ritardo)' : `${t.moveWhen} di ${esc(fmtDayMonth(t.moveAtISO))}`;
  const hint = pieceLabel(t.pid, t.qty);
  return `
  <div class="thaw-item ${urgent ? 'urgent' : ''} ${t.done ? 'done' : ''}">
    <div class="thaw-icon">🧊</div>
    <div style="flex:1;min-width:0">
      <div class="thaw-title">Sposta in frigo <b>${fmtQty(t.qty, t.unit)} di ${esc(t.name)}</b>${hint ? ` <span class="faint">(${esc(hint)})</span>` : ''}</div>
      <div class="thaw-meta">
        Serve per <b>${esc(t.slotLabel)} di ${esc(t.dayLabel.toLowerCase())} ${esc(fmtDayMonth(t.dateISO))}</b> — ${esc(t.recipes.join(', '))}
      </div>
      <div class="thaw-meta">⏱ ${esc(when)} · circa ${t.thawHours} ore in frigorifero${t.boughtAt ? ` · spesa del ${esc(fmtDayMonth(t.boughtAt))}` : ''}</div>
      ${t.available < t.qty ? `<div class="thaw-meta warnline">⚠ In dispensa ne risultano solo ${fmtQty(t.available, t.unit)}: controlla di averlo davvero in congelatore.</div>` : ''}
      <div class="faint" style="margin-top:4px">${esc(t.tip)}</div>
    </div>
    <button class="btn small ${t.done ? 'ghost' : ''}" data-action="${t.done ? 'undoThaw' : 'doThaw'}" data-day="${t.dayIdx}" data-pid="${t.pid}">
      ${t.done ? '↺ Annulla' : '✓ Fatto'}
    </button>
  </div>`;
}

// Giorni successivi: riga sola, senza consigli, per non allungare la pagina.
function thawLineHtml(t) {
  return `
  <div class="thaw-line">
    <span>🧊 <b>${fmtQty(t.qty, t.unit)} ${esc(t.name)}</b> — ${esc(t.slotLabel)} di ${esc(t.dayLabel.toLowerCase())} ${esc(fmtDayMonth(t.dateISO))}</span>
    <span class="faint">in frigo ${esc(t.moveWhen)} di ${esc(fmtDayMonth(t.moveAtISO))}</span>
  </div>`;
}

export function renderPrep(container) {
  const d = todayDayIndex();
  const day = state.plan[d];
  const agenda = todayAgenda(d);
  const reminders = prepReminders(d);
  const nextDayIdx = d + 1;
  const thaw = thawAgenda(d);
  const trip = shoppingTrip(currentWeek());
  const leftovers = activeLeftovers();
  const openIng = state.ui.prepIngredients !== false;

  const urgentCount = thaw.now.length + thaw.today.length;

  container.innerHTML = `
    <div class="section-title"><h2>🧑‍🍳 Segretario</h2></div>
    <p class="muted" style="margin-top:-6px">${esc(dayName(d))} ${esc(fmtDayMonth(isoForDay(d)))} · cosa fare oggi, cosa tirare fuori dal congelatore, cosa preparare per domani.</p>

    ${energyCardHtml(d, { title: 'oggi' })}

    <div class="card ${urgentCount ? 'accent-card' : ''}">
      <div class="row between">
        <h3 style="margin:0">🧊 Da tirare fuori dal congelatore</h3>
        ${urgentCount ? `<span class="badge warn">${urgentCount} da fare</span>` : '<span class="badge ok">niente in sospeso</span>'}
      </div>
      <div class="faint" style="margin-top:4px">
        Guardo i pasti dei prossimi 3 giorni e ti avviso in anticipo${trip.confirmed ? `, tenendo conto che la spesa è del ${esc(fmtDayMonth(trip.date))}` : ''}: quello che è surgelato deve passare in frigo per tempo.
      </div>

      ${thaw.now.length ? `
        <h4 class="thaw-head danger">Da fare adesso — sei in ritardo</h4>
        ${thaw.now.map(t => thawCardHtml(t, true)).join('')}` : ''}

      ${thaw.today.length ? `
        <h4 class="thaw-head">Entro oggi</h4>
        ${thaw.today.map(t => thawCardHtml(t, true)).join('')}` : ''}

      ${thaw.soon.length ? `
        <h4 class="thaw-head">Nei prossimi giorni — te lo ricordo al momento giusto</h4>
        ${thaw.soon.map(thawLineHtml).join('')}` : ''}

      ${!thaw.now.length && !thaw.today.length && !thaw.soon.length ? `
        <div class="muted" style="font-size:.85rem;margin-top:8px">Nessuno scongelamento da programmare per i prossimi giorni.</div>` : ''}

      ${thaw.done.length ? `
        <h4 class="thaw-head muted">Già messi in frigo</h4>
        ${thaw.done.map(t => thawCardHtml(t, false)).join('')}` : ''}

      ${thaw.noThaw.length ? `
        <div class="notice info" style="margin-top:10px">
          <div><b>Da cuocere direttamente da surgelati</b> (nessuno scongelamento): ${thaw.noThaw.map(t => `${esc(t.name)} ${fmtQty(t.qty, t.unit)} — ${esc(t.slotLabel)} di ${esc(t.dayLabel.toLowerCase())}`).join(' · ')}</div>
        </div>` : ''}

      <button class="btn ghost small" style="margin-top:10px" data-goto="settings">⚙️ Scegli cosa tieni in congelatore</button>
    </div>

    ${leftovers.length ? `
    <div class="card" style="margin-top:12px">
      <div class="row between">
        <h3 style="margin:0">🥗 Avanzi da finire</h3>
        <span class="badge ${leftovers.some(l => l.expired) ? 'danger' : 'warn'}">${leftovers.length}</span>
      </div>
      <div class="faint" style="margin-top:4px">Ingredienti avanzati dai pasti: restano in dispensa e li ridistribuisco sui pasti che li prevedono.</div>
      ${leftovers.map(l => `
        <div class="leftover-item ${l.expired ? 'expired' : ''}">
          <div style="flex:1;min-width:0">
            <div class="leftover-title">${esc(l.p.name)} · <b>${fmtQty(l.remaining, l.p.unit)}</b>${pieceLabel(l.pid, l.remaining) ? ` <span class="faint">(${esc(pieceLabel(l.pid, l.remaining))})</span>` : ''}</div>
            <div class="thaw-meta">Avanzato da ${esc(SLOT_LABELS[l.slot].toLowerCase())} di ${esc(dayName(l.dayIdx).toLowerCase())} ${esc(fmtDayMonth(l.fromISO))} · ${esc(l.person === 'f' ? state.settings.profileF : state.settings.profileE)}</div>
            ${l.inTime.length ? `<div class="thaw-meta">→ Previsto in: ${l.inTime.slice(0, 3).map(s => `${esc(SLOT_LABELS[s.slot].toLowerCase())} di ${esc(dayName(s.dayIdx).toLowerCase())} (${fmtQty(s.qty, l.p.unit)})`).join(' · ')}</div>` : ''}
            <div class="thaw-meta ${l.expired ? 'warnline' : l.coveredInTime ? '' : 'warnline'}">
              ${l.expired ? `⚠ Da consumare entro ${esc(fmtDayMonth(l.useBy))}: controlla se è ancora buono.`
                : l.coveredInTime ? `✓ Finisce entro ${esc(fmtDayMonth(l.useBy))}, in tempo.`
                : `⚠ Da consumare entro ${esc(fmtDayMonth(l.useBy))}: i pasti in programma non lo esauriscono.`}
            </div>
            <div class="faint" style="margin-top:3px">${esc(l.keepTip)}</div>
          </div>
          <div class="row" style="gap:5px">
            <button class="btn small ghost" data-action="leftoverDone" data-id="${l.id}" title="Finito o buttato: esce dalla dispensa">✓ Finito</button>
            <button class="btn icon ghost" data-action="leftoverDismiss" data-id="${l.id}" title="Togli il promemoria">✕</button>
          </div>
        </div>`).join('')}
    </div>` : ''}

    <div class="card" style="margin-top:12px">
      <div class="row between">
        <h3 style="margin:0">📋 Agenda di oggi — ${esc(dayName(d))}</h3>
        <button class="sub-link" data-action="toggleIngredients">${openIng ? '▾ nascondi ingredienti' : '▸ mostra ingredienti'}</button>
      </div>
      ${agenda.map(a => `
        <div class="agenda-item ${a.skipped ? 'skipped' : ''}">
          <div class="agenda-time">${esc(a.slotLabel)}</div>
          <div style="flex:1;min-width:0">
            <div class="row between">
              <b class="${a.person === 'f' ? 'badge fed' : 'badge ema'}">${a.person === 'f' ? esc(state.settings.profileF) : esc(state.settings.profileE)}</b>
              <div class="row" style="gap:5px">
                ${a.skipped ? `
                  <button class="btn small ghost" data-action="unskip" data-slot="${a.slot}" data-person="${a.person}">↺ Rimetti</button>`
                : `
                  <button class="btn small ${a.done ? 'ghost' : (a.person === 'f' ? 'fed' : 'ema')}" data-action="${a.done ? 'undo' : 'consume'}" data-slot="${a.slot}" data-person="${a.person}">
                    ${a.done ? '↺ Annulla' : '✓ Fatto'}
                  </button>
                  ${a.done ? '' : `<button class="btn small ghost" data-action="skip" data-slot="${a.slot}" data-person="${a.person}" title="Non lo mangio a casa">🚫</button>`}`}
              </div>
            </div>
            <div style="font-weight:800;font-size:.9rem;margin-top:3px">${esc(a.recipe.name)}</div>
            ${a.skipped ? '<div class="faint">🚫 Saltato: gli ingredienti restano in dispensa.</div>' : ''}
            ${!a.skipped && a.missing.length ? `<div class="faint" style="color:var(--warn)">⚠ Mancano: ${a.missing.map(m => esc(m.name)).join(', ')}</div>` : ''}
            ${openIng && !a.done && !a.skipped ? ingredientChips(d, a.slot, a.person) : ''}
          </div>
        </div>`).join('') || '<div class="empty-state">Nessun pasto pianificato per oggi.</div>'}
    </div>

    <div class="card" style="margin-top:12px">
      <h3>🌙 Da preparare stasera per domani${state.plan[nextDayIdx] ? ' (' + esc(dayName(nextDayIdx)) + ' ' + esc(fmtDayMonth(isoForDay(nextDayIdx))) + ')' : ''}</h3>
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
      <h3>💡 Prima di uscire</h3>
      <p style="font-size:.86rem;margin:0 0 10px">Nella spesa settimanale trovi la lista aggiornata con quantità e prezzi modificabili mentre sei al supermercato, e alla fine la conferma che verifica se hai preso abbastanza per arrivare al prossimo giro.</p>
      <div class="row">
        <button class="btn" data-goto="shopping">🛒 Apri la spesa settimanale</button>
        <button class="btn secondary" data-goto="pantry">🥫 Controlla la dispensa</button>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-goto]').forEach(b => b.addEventListener('click', () => window.SpesaSmart.goTo(b.dataset.goto)));

  onAction(container, {
    consume: (ds) => { consumeMeal(d, ds.slot, ds.person); save(); toast('Segnato come consumato.', 'ok'); renderPrep(container); },
    undo: (ds) => { undoMeal(d, ds.slot, ds.person); save(); renderPrep(container); },
    skip: (ds) => {
      skipMeal(d, ds.slot, ds.person, 'fuori');
      save(); toast('Pasto saltato: gli ingredienti restano in dispensa e la spesa si aggiorna.', 'ok');
      renderPrep(container);
    },
    unskip: (ds) => { unskipMeal(d, ds.slot, ds.person); save(); toast('Pasto rimesso in programma.', 'ok'); renderPrep(container); },
    editOutside: async (ds) => {
      const res = await openOutsideModal(+ds.day, ds.slot, ds.person);
      if (res === undefined) return;
      setMealOutside(+ds.day, ds.slot, ds.person, res);
      save(); toast(res.kcal > 0 ? `Registrate ${res.kcal} kcal mangiate fuori.` : 'Pasto fuori casa rimosso dal bilancio.', 'ok');
      renderPrep(container);
    },
    leftoverDone: (ds) => {
      closeLeftover(ds.id, { consumeStock: true });
      save(); toast('Avanzo chiuso: tolto anche dalla dispensa.', 'ok'); renderPrep(container);
    },
    leftoverDismiss: (ds) => {
      closeLeftover(ds.id, { consumeStock: false });
      save(); toast('Promemoria rimosso: la dispensa resta invariata.'); renderPrep(container);
    },
    doThaw: (ds) => { markThawDone(+ds.day, ds.pid); save(); toast('Segnato: è in frigo a scongelare.', 'ok'); renderPrep(container); },
    undoThaw: (ds) => { undoThawDone(+ds.day, ds.pid); save(); renderPrep(container); },
    toggleIngredients: () => { state.ui.prepIngredients = !openIng; save(); renderPrep(container); },
  });
}
