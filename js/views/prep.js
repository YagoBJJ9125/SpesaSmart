// Vista Segretario: cosa fare oggi, cosa tirare fuori dal congelatore, cosa preparare stasera.
import { state, save, product } from '../core/store.js';
import { esc, fmtQty, fmtDayMonth, onAction, toast } from '../core/dom.js';
import { SLOT_LABELS } from '../data/plan.js';
import { todayDayIndex, consumeMeal, undoMeal, skipMeal, unskipMeal, setMealOutside, mealIngredients, mealTiming, mealAvailability, dayName, isoForDay, activeLeftovers, closeLeftover } from '../engine/planner.js';
import { prepAgenda, todayAgenda, markPrepDone, undoPrepDone } from '../engine/prep.js';
import { thawAgenda, markThawDone, undoThawDone, isFrozen } from '../engine/freezer.js';
import { pieceLabel } from '../data/portions.js';
import { energyCardHtml, openOutsideModal } from './energy.js';
import { openStockShortageModal } from './catalog.js';

function actionError(result) {
  if (result?.code === 'stock' && result.missing?.length) {
    return `Conferma bloccata: ${result.missing.map(m => `mancano <b>${fmtQty(m.missing, m.unit)} di ${esc(m.name)}</b>`).join(' · ')}. Registra prima la spesa o correggi la dispensa.`;
  }
  return esc(result?.reason || 'Operazione non riuscita.');
}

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
  const instruction = t.frozenAssumed ? 'Se lo tieni congelato, sposta in frigo' : 'Sposta in frigo';
  return `
  <div class="thaw-item ${urgent ? 'urgent' : ''} ${t.done ? 'done' : ''}">
    <div class="thaw-icon">🧊</div>
    <div style="flex:1;min-width:0">
      <div class="thaw-title">${instruction} <b>${fmtQty(t.required, t.unit)} di ${esc(t.name)}</b>${hint ? ` <span class="faint">(${esc(hint)})</span>` : ''}</div>
      <div class="thaw-meta">
        Serve per <b>${esc(t.slotLabel)} di ${esc(t.dayLabel.toLowerCase())} ${esc(fmtDayMonth(t.dateISO))}</b> — ${esc(t.recipes.join(', '))}
      </div>
      <div class="thaw-meta">⏱ ${esc(when)} · circa ${t.thawHours} ore in frigorifero${t.boughtAt ? ` · acquistato il ${esc(fmtDayMonth(t.boughtAt))}` : ''}</div>
      ${t.frozenAssumed ? '<div class="thaw-meta">La configurazione indica che di solito lo congeli: controlla che sia davvero nel freezer.</div>' : ''}
      <div class="faint" style="margin-top:4px">${esc(t.tip)}</div>
    </div>
    <button class="btn small ${t.done ? 'ghost' : ''}" data-action="${t.done ? 'undoThaw' : 'doThaw'}" data-day="${t.dayIdx}" data-pid="${t.pid}" data-fp="${esc(t.fingerprint)}">
      ${t.done ? '↺ Annulla' : '✓ Fatto'}
    </button>
  </div>`;
}

// Giorni successivi: riga sola, senza consigli, per non allungare la pagina.
function thawLineHtml(t) {
  const prefix = t.frozenAssumed ? 'Se è congelato: ' : '';
  return `
  <div class="thaw-line">
    <span>🧊 ${prefix}<b>${fmtQty(t.required, t.unit)} ${esc(t.name)}</b> — ${esc(t.slotLabel)} di ${esc(t.dayLabel.toLowerCase())} ${esc(fmtDayMonth(t.dateISO))}</span>
    <span class="faint">in frigo ${esc(t.moveWhen)} di ${esc(fmtDayMonth(t.moveAtISO))}</span>
  </div>`;
}

function prepTaskHtml(t, urgent = false) {
  const who = t.person === 'f' ? state.settings.profileF : state.settings.profileE;
  const due = t.overdue ? 'da fare adesso' : `${t.dueAt.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })} di ${fmtDayMonth(t.dueISO)}`;
  return `
  <div class="thaw-item ${urgent ? 'urgent' : ''} ${t.done ? 'done' : ''}">
    <div class="thaw-icon">${t.kind === 'soak' ? '🫘' : '⏲️'}</div>
    <div style="flex:1;min-width:0">
      <div class="thaw-title"><b>${esc(t.text)}</b></div>
      <div class="thaw-meta">Per ${esc(t.recipe.nameOverride || t.recipe.name)} · ${esc(SLOT_LABELS[t.slot].toLowerCase())} di ${esc(dayName(t.dayIdx).toLowerCase())} ${esc(fmtDayMonth(isoForDay(t.dayIdx)))} · ${esc(who)}</div>
      <div class="thaw-meta">⏱ ${esc(due)}</div>
    </div>
    <button class="btn small ${t.done ? 'ghost' : ''}" data-action="${t.done ? 'undoPrep' : 'doPrep'}" data-key="${esc(t.key)}" data-fp="${esc(t.fingerprint)}">${t.done ? '↺ Annulla' : '✓ Fatto'}</button>
  </div>`;
}

function blockedTaskHtml(t, type) {
  const needed = t.missing > 0 ? fmtQty(t.missing, t.unit) : fmtQty(t.required, t.unit);
  const partial = t.status === 'partial';
  const action = type === 'prep'
    ? (t.kind === 'soak' ? 'avviare l’ammollo' : t.kind === 'marinate' ? 'preparare la marinatura' : 'avviare la preparazione')
    : (t.cookFromFrozen ? 'cuocerlo da surgelato' : 'scongelarlo');
  const recipeName = type === 'prep' ? (t.recipe.nameOverride || t.recipe.name) : t.recipes.join(', ');
  const dateISO = type === 'prep' ? isoForDay(t.dayIdx) : t.dateISO;
  return `
    <div class="thaw-item">
      <div class="thaw-icon">🛒</div>
      <div style="flex:1;min-width:0">
        <div class="thaw-title"><b>${partial ? 'Scorta insufficiente' : 'Da comprare prima'}: ${esc(t.name)}</b></div>
        <div class="thaw-meta">${partial
          ? `Disponibili ${fmtQty(t.allocated, t.unit)} su ${fmtQty(t.required, t.unit)}; mancano ${needed}.`
          : `Mancano ${needed}: non puoi ancora ${action}.`}</div>
        <div class="thaw-meta">Serve per ${esc(recipeName)} · ${esc(fmtDayMonth(dateISO))}</div>
        ${t.pid ? `<button class="btn small ghost" style="margin-top:7px" data-action="fixBlockedStock" data-pid="${esc(t.pid)}">Ce l'ho: correggi dispensa</button>` : ''}
      </div>
    </div>`;
}

export function renderPrep(container) {
  const d = todayDayIndex();
  const agenda = todayAgenda(d);
  const prep = prepAgenda(d);
  const thaw = thawAgenda(d);
  const leftovers = activeLeftovers();
  const openIng = state.ui.prepIngredients !== false;

  const prepUrgent = prep.overdue.length + prep.today.length;
  const thawUrgent = thaw.now.length + thaw.today.length;
  const blockedCount = prep.blocked.length + thaw.blocked.length;

  container.innerHTML = `
    <div class="section-title"><h2>🧑‍🍳 Segretario</h2></div>
    <p class="muted" style="margin-top:-6px">${esc(dayName(d))} ${esc(fmtDayMonth(isoForDay(d)))} · cosa fare oggi, cosa tirare fuori dal congelatore, cosa preparare per domani.</p>

    ${energyCardHtml(d, { title: 'oggi' })}

    <div class="card ${prepUrgent ? 'accent-card' : ''}">
      <div class="row between">
        <h3 style="margin:0">🎯 Priorità di oggi</h3>
        ${prepUrgent ? `<span class="badge warn">${prepUrgent} da fare</span>` : '<span class="badge ok">tutto sotto controllo</span>'}
      </div>
      <p class="faint" style="margin:5px 0 10px">Solo le azioni legate ai pasti reali di oggi e domani, ordinate per scadenza.</p>
      ${prep.overdue.length ? `<h4 class="thaw-head danger">Preparazioni in ritardo</h4>${prep.overdue.map(t => prepTaskHtml(t, true)).join('')}` : ''}
      ${prep.today.length ? `<h4 class="thaw-head">Preparazioni da fare oggi</h4>${prep.today.map(t => prepTaskHtml(t, true)).join('')}` : ''}
      ${!prep.overdue.length && !prep.today.length ? '<div class="muted" style="font-size:.85rem">Nessun ammollo o marinatura urgente eseguibile.</div>' : ''}
      ${prep.soon.length ? `<h4 class="thaw-head">Più avanti</h4>${prep.soon.map(t => prepTaskHtml(t, false)).join('')}` : ''}
      ${prep.done.length ? `<h4 class="thaw-head muted">Preparazioni completate</h4>${prep.done.map(t => prepTaskHtml(t, false)).join('')}` : ''}
      <button class="btn ghost small" style="margin-top:10px" data-goto="settings">🔔 Gestisci notifiche e congelatore</button>
    </div>

    <div class="card ${thawUrgent ? 'accent-card' : ''}">
      <div class="row between">
        <h3 style="margin:0">🧊 Da tirare fuori dal congelatore</h3>
        ${thawUrgent ? `<span class="badge warn">${thawUrgent} da fare</span>` : '<span class="badge ok">niente in sospeso</span>'}
      </div>
      <div class="faint" style="margin-top:4px">
        Guardo i pasti dei prossimi 3 giorni e considero soltanto le quantità già registrate in dispensa. Le preferenze del congelatore sono indicative finché non le confermi.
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
          <div><b>${thaw.noThaw.some(t => t.frozenAssumed) ? 'Se sono congelati, cuoci direttamente da surgelati' : 'Da cuocere direttamente da surgelati'}</b> (nessuno scongelamento): ${thaw.noThaw.map(t => `${esc(t.name)} ${fmtQty(t.required, t.unit)} — ${esc(t.slotLabel)} di ${esc(t.dayLabel.toLowerCase())}`).join(' · ')}</div>
        </div>` : ''}

      <button class="btn ghost small" style="margin-top:10px" data-goto="settings">⚙️ Scegli cosa tieni in congelatore</button>
    </div>

    ${blockedCount ? `
    <div class="card" style="margin-top:12px">
      <div class="row between">
        <h3 style="margin:0">🛒 Da comprare prima</h3>
        <span class="badge warn">${blockedCount}</span>
      </div>
      <div class="faint" style="margin-top:4px">Queste non sono ancora azioni eseguibili: la dispensa non copre la quantità necessaria.</div>
      ${prep.blocked.map(t => blockedTaskHtml(t, 'prep')).join('')}
      ${thaw.blocked.map(t => blockedTaskHtml(t, 'thaw')).join('')}
      <button class="btn small" style="margin-top:10px" data-goto="shopping">🛒 Apri la spesa aggiornata</button>
    </div>` : ''}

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
      ${agenda.map(a => {
        const timing = mealTiming(d, a.slot);
        const availability = mealAvailability(d, a.slot, a.person);
        const canFinalize = timing.allowed && availability.ok;
        return `
        <div class="agenda-item ${a.skipped ? 'skipped' : ''}">
          <div class="agenda-time">${esc(a.slotLabel)}</div>
          <div style="flex:1;min-width:0">
            <div class="row between">
              <b class="${a.person === 'f' ? 'badge fed' : 'badge ema'}">${a.person === 'f' ? esc(state.settings.profileF) : esc(state.settings.profileE)}</b>
              <div class="row" style="gap:5px">
                ${a.skipped ? `
                  <button class="btn small ghost" data-action="unskip" data-slot="${a.slot}" data-person="${a.person}">↺ Rimetti</button>`
                : `
                  <button class="btn small ${a.done ? 'ghost' : (a.person === 'f' ? 'fed' : 'ema')}" data-action="${a.done ? 'undo' : 'consume'}" data-slot="${a.slot}" data-person="${a.person}" ${!a.done && !canFinalize ? `disabled title="${esc(timing.allowed ? 'Scorte insufficienti' : timing.reason)}"` : ''}>
                    ${a.done ? '↺ Annulla' : '✓ Fatto'}
                  </button>
                  ${a.done ? '' : `<button class="btn small ghost" data-action="skip" data-slot="${a.slot}" data-person="${a.person}" title="${esc(timing.allowed ? 'Non lo mangio a casa' : timing.reason)}" ${!timing.allowed ? 'disabled' : ''}>🚫</button>`}`}
              </div>
            </div>
            <div style="font-weight:800;font-size:.9rem;margin-top:3px">${esc(a.recipe.name)}</div>
            ${a.skipped ? '<div class="faint">🚫 Saltato: gli ingredienti restano in dispensa.</div>' : ''}
            ${!a.skipped && a.missing.length ? `<div class="faint" style="color:var(--warn)">⚠ Mancano: ${a.missing.map(m => esc(m.name)).join(', ')}</div>` : ''}
            ${!a.done && !a.skipped && !timing.allowed ? `<div class="faint">🕒 ${esc(timing.reason)}</div>` : ''}
            ${!a.done && !a.skipped && timing.allowed && !availability.ok ? `<div class="faint" style="color:var(--warn)">🧮 Non confermabile: ${availability.missing.map(m => `${esc(m.name)} ${fmtQty(m.have, m.unit)}/${fmtQty(m.need, m.unit)}`).join(' · ')}</div><button class="btn small ghost" style="margin-top:6px" data-action="fixAgendaStock" data-slot="${a.slot}" data-person="${a.person}">Ce l'ho: correggi dispensa</button>` : ''}
            ${openIng && !a.done && !a.skipped ? ingredientChips(d, a.slot, a.person) : ''}
          </div>
        </div>`;
      }).join('') || '<div class="empty-state">Nessun pasto pianificato per oggi.</div>'}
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
    fixBlockedStock: async (ds) => {
      const tasks = [...prep.blocked, ...thaw.blocked].filter(t => t.pid === ds.pid);
      if (!tasks.length) { renderPrep(container); return; }
      const sample = tasks[0];
      const need = Math.max(...tasks.map(t => t.required || 0));
      const corrected = await openStockShortageModal({ pid: ds.pid, name: sample.name, unit: sample.unit, need }, {
        title: 'Correggi la scorta reale',
        message: "Se il prodotto e gia in casa, inserisci la quantita totale che hai contato. Altrimenti lascialo nella spesa.",
      });
      if (corrected) toast('Dispensa aggiornata: il Segretario ha ricalcolato le azioni.', 'ok');
      renderPrep(container);
    },
    fixAgendaStock: async (ds) => {
      const availability = mealAvailability(d, ds.slot, ds.person);
      if (availability.ok) { renderPrep(container); return; }
      const corrected = await openStockShortageModal(availability.missing, {
        title: 'Correggi la scorta reale',
        message: "Inserisci solo le quantita che hai realmente contato in casa.",
      });
      if (corrected) toast('Dispensa aggiornata: il pasto e stato ricontrollato.', 'ok');
      renderPrep(container);
    },
    consume: (ds) => {
      const result = consumeMeal(d, ds.slot, ds.person);
      if (!result.ok) { toast(actionError(result), 'warn', true); renderPrep(container); return; }
      save(); toast(result.repair?.changes?.length ? `Segnato come consumato. Aggiornati ${result.repair.changes.length} pasti successivi.` : 'Segnato come consumato.', 'ok'); renderPrep(container);
    },
    undo: (ds) => {
      const result = undoMeal(d, ds.slot, ds.person);
      if (!result.ok) { toast(actionError(result), 'warn'); return; }
      save(); renderPrep(container);
    },
    skip: (ds) => {
      const result = skipMeal(d, ds.slot, ds.person, 'fuori');
      if (!result.ok) { toast(actionError(result), 'warn', true); renderPrep(container); return; }
      save(); toast('Pasto saltato: gli ingredienti restano in dispensa e la spesa si aggiorna.', 'ok');
      renderPrep(container);
    },
    unskip: (ds) => {
      const result = unskipMeal(d, ds.slot, ds.person);
      if (!result.ok) { toast(actionError(result), 'warn'); return; }
      save(); toast('Pasto rimesso in programma.', 'ok'); renderPrep(container);
    },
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
    doThaw: (ds) => {
      const result = markThawDone(+ds.day, ds.pid, ds.fp);
      if (!result.ok) { toast(actionError(result), 'warn', true); renderPrep(container); return; }
      save(); toast('Segnato: è in frigo a scongelare.', 'ok'); renderPrep(container);
    },
    undoThaw: (ds) => {
      const result = undoThawDone(+ds.day, ds.pid, ds.fp);
      if (!result.ok) { toast(actionError(result), 'warn'); return; }
      save(); renderPrep(container);
    },
    doPrep: (ds) => {
      const result = markPrepDone(ds.key, ds.fp);
      if (!result.ok) { toast(actionError(result), 'warn', true); renderPrep(container); return; }
      save(); toast('Preparazione completata.', 'ok'); renderPrep(container);
    },
    undoPrep: (ds) => {
      const result = undoPrepDone(ds.key, ds.fp);
      if (!result.ok) { toast(actionError(result), 'warn'); return; }
      save(); renderPrep(container);
    },
    toggleIngredients: () => { state.ui.prepIngredients = !openIng; save(); renderPrep(container); },
  });
}
