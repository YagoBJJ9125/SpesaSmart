// Vista Piano ricettario: motivazioni dei pasti, copertura dispensa, scambio pasti, kcal extra.
import { state, save } from '../core/store.js';
import { esc, eur, fmtQty, onAction, openModal, closeModal, confirmModal, toast, fmtDateShort, fmtDayMonth, weekdayName, weekdayIndex, WEEKDAY_NAMES, todayISO } from '../core/dom.js';
import { pieceLabel } from '../data/portions.js';
import {
  currentWeek, todayDayIndex, isoForDay, mealRecipe, mealIngredients, mealKcal, mealNutrition,
  weekCoverage, swapMeals, setMealRecipe, consumeMeal, undoMeal, MEAL_SLOTS,
  dayName, weekStartISO, weekEndISO, startDateForWeekday, setPlanStart,
} from '../engine/planner.js';
import { isConsumed, mealKey } from '../engine/calc.js';
import { mealReasons } from '../engine/reasons.js';
import { SLOT_LABELS } from '../data/plan.js';

const SLOT_CAT = { breakfast: 'Colazione', snackAM: 'Spuntino', lunch: 'Pranzo/Cena', snackPM: 'Spuntino', dinner: 'Pranzo/Cena' };
let openReasons = new Set();

function ensureUi() {
  if (!state.ui.week) state.ui.week = currentWeek();
  if (state.ui.plannerDay === null || state.ui.plannerDay === undefined) state.ui.plannerDay = todayDayIndex();
}

function dayNamesOfWeek(week) {
  const out = [];
  for (let i = 0; i < 7; i++) out.push((week - 1) * 7 + i);
  return out;
}

function recipeOptionsFor(slot, person) {
  const cat = SLOT_CAT[slot];
  return Object.entries(state.recipes)
    .filter(([, r]) => r.cat === cat && r.profile === person)
    .sort((a, b) => a[1].name.localeCompare(b[1].name));
}

// Pasti scambiabili con quello indicato: stessa famiglia di slot (colazione con colazione,
// spuntino con spuntino, pranzo/cena fra loro), su tutte e 4 le settimane, raggruppati per settimana.
function swapCandidates(excludeDay, excludeSlot, person) {
  const cat = SLOT_CAT[excludeSlot];
  const groups = [];
  for (let w = 1; w <= 4; w++) {
    const items = [];
    for (const d of dayNamesOfWeek(w)) {
      for (const slot of MEAL_SLOTS) {
        if (SLOT_CAT[slot] !== cat) continue;
        if (d === excludeDay && slot === excludeSlot) continue;
        const r = mealRecipe(d, slot, person);
        if (!r) continue;
        items.push({ day: d, slot, label: `${dayName(d)} ${fmtDayMonth(isoForDay(d))} · ${SLOT_LABELS[slot]} — ${r.name}` });
      }
    }
    if (items.length) groups.push({ week: w, items });
  }
  return groups;
}

function mealCardHtml(dayIdx, slot, person, coverage) {
  const r = mealRecipe(dayIdx, slot, person);
  if (!r) return '<div class="meal-card"><span class="muted">Nessun pasto assegnato.</span></div>';
  const nut = mealNutrition(dayIdx, slot, person);
  const kcal = mealKcal(dayIdx, slot, person);
  const key = mealKey(dayIdx, slot, person);
  const cov = coverage[key];
  const done = isConsumed(dayIdx, slot, person);
  const name = person === 'f' ? state.settings.profileF : state.settings.profileE;
  const reasons = mealReasons(dayIdx, slot, person);
  const rKey = key;
  const showReasons = openReasons.has(rKey);
  const recipeOpts = recipeOptionsFor(slot, person);
  const swapGroups = swapCandidates(dayIdx, slot, person);

  return `
  <div class="meal-card ${person} ${done ? 'done' : ''}" data-day="${dayIdx}" data-slot="${slot}" data-person="${person}">
    ${done ? '<span class="done-tag">✅</span>' : ''}
    <div class="who">${esc(name)}</div>
    <div class="rname" data-action="openRecipe" data-day="${dayIdx}" data-slot="${slot}" data-person="${person}" style="cursor:pointer">${esc(r.nameOverride || r.name)}</div>
    <div class="rmeta"><span>🔥 ${kcal} kcal</span><span>⏱ ${r.time} min</span><span>💶 ${eur(nut.cost)}</span></div>

    <!-- Un pasto consumato non ha copertura calcolata: senza questo ramo mostrava "Mancano undefined ingredienti". -->
    <div class="coverage-row ${done || cov?.status === 'ok' ? 'ok' : 'missing'}">
      ${done ? '✓ Pasto già consumato: ingredienti scalati dalla dispensa'
        : cov?.status === 'ok' ? '✓ Hai già tutto in dispensa'
        : (cov?.missing?.length || 0) === 1 ? '⚠ Manca 1 ingrediente'
        : `⚠ Mancano ${cov?.missing?.length || 0} ingredienti`}
    </div>
    ${!done && cov?.status !== 'ok' && cov?.missing?.length ? `<div class="missing-list">${cov.missing.map(m => {
      const unit = state.products.find(x => x.id === m.pid)?.unit || '';
      return esc(m.name) + ' (manca ' + fmtQty(m.need - m.have, unit) + ')';
    }).join(' · ')}</div>` : ''}

    <button class="reasons-toggle" data-action="toggleReasons" data-key="${rKey}">${showReasons ? '▾' : '▸'} Perché questo pasto?</button>
    ${showReasons ? `<ul class="reasons-list">${reasons.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}

    <div class="meal-actions">
      <button class="btn small ${done ? 'ghost' : person}" data-action="${done ? 'undoMeal' : 'consumeMeal'}" data-day="${dayIdx}" data-slot="${slot}" data-person="${person}">
        ${done ? '↺ Annulla consumo' : '✓ Segna consumato'}
      </button>
    </div>

    <div class="meal-swap">
      <select data-change="changeRecipe" data-day="${dayIdx}" data-slot="${slot}" data-person="${person}">
        <option value="">Cambia ricetta di questo pasto…</option>
        ${recipeOpts.map(([id, rr]) => `<option value="${id}" ${id === (state.plan[dayIdx].meals[slot][person].recipe) ? 'selected' : ''}>${esc(rr.name)}</option>`).join('')}
      </select>
      <select data-change="swapMeal" data-day="${dayIdx}" data-slot="${slot}" data-person="${person}">
        <option value="">Anticipa un pasto da un altro giorno…</option>
        ${swapGroups.map(g => `
          <optgroup label="Settimana ${g.week}">
            ${g.items.map(m => `<option value="${m.day}:${m.slot}">${esc(m.label)}</option>`).join('')}
          </optgroup>`).join('')}
      </select>
    </div>
  </div>`;
}

export function renderPlanner(container) {
  ensureUi();
  const week = state.ui.week;
  const dayIdx = state.ui.plannerDay;
  const { coverage } = weekCoverage(week);
  const today = todayDayIndex();

  const startISO = state.settings.planStartDate;

  container.innerHTML = `
    <div class="section-title"><h2>📅 Piano ricettario</h2></div>

    <div class="card tight start-card">
      <h3 style="margin-bottom:6px">🗓 Da quando parte la settimana</h3>
      <div class="muted" style="font-size:.8rem;margin-bottom:10px">
        La settimana 1 comincia il giorno che scegli qui: se fai la spesa di venerdì, imposta venerdì e tutto il piano (spesa, dispensa, copertura) si allinea da solo.
      </div>
      <div class="weekday-picker">
        ${[1, 2, 3, 4, 5, 6, 0].map(i => `<button class="pill ${weekdayIndex(startISO) === i ? 'active' : ''}" data-action="setStartWeekday" data-wd="${i}">${esc(WEEKDAY_NAMES[i].slice(0, 3))}</button>`).join('')}
      </div>
      <div class="start-row">
        <div class="field" style="flex:1;min-width:170px">
          <label>Primo giorno del piano</label>
          <input type="date" value="${startISO}" data-change="setStartDate">
        </div>
        <button class="btn secondary small" data-action="startToday">Fai partire da oggi</button>
      </div>
      <div class="faint" style="margin-top:8px">
        Inizio: <b>${esc(fmtDateShort(startISO))}</b> · oggi è <b>${esc(fmtDateShort(todayISO()))}</b>, giorno ${today + 1} del piano (settimana ${Math.floor(today / 7) + 1}).
      </div>
    </div>

    <div class="pill-select" style="margin:12px 0 10px">
      ${[1, 2, 3, 4].map(w => `
        <button class="pill ${w === week ? 'active' : ''}" data-action="setWeek" data-week="${w}">
          Settimana ${w}
          <span class="sub">${esc(fmtDayMonth(weekStartISO(w)))} – ${esc(fmtDayMonth(weekEndISO(w)))}</span>
        </button>`).join('')}
    </div>

    <div class="card tight">
      <h3 style="margin-bottom:6px">🔥 Apporto calorico extra</h3>
      <div class="muted" style="font-size:.8rem;margin-bottom:8px">Aggiungi kcal alla giornata e scegli in quale pasto farle confluire: le porzioni si aggiornano da sole.</div>
      <div class="kcal-extra-box">
        <div class="field">
          <label>${esc(state.settings.profileF)} · kcal extra/giorno</label>
          <input type="number" min="0" step="50" value="${state.settings.extraKcalF}" data-change="extraKcal" data-person="f">
        </div>
        <div class="field">
          <label>${esc(state.settings.profileF)} · da aggiungere a</label>
          <select data-change="extraSlot" data-person="f">
            ${MEAL_SLOTS.map(s => `<option value="${s}" ${s === state.settings.extraSlotF ? 'selected' : ''}>${SLOT_LABELS[s]}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>${esc(state.settings.profileE)} · kcal extra/giorno</label>
          <input type="number" min="0" step="50" value="${state.settings.extraKcalE}" data-change="extraKcal" data-person="e">
        </div>
        <div class="field">
          <label>${esc(state.settings.profileE)} · da aggiungere a</label>
          <select data-change="extraSlot" data-person="e">
            ${MEAL_SLOTS.map(s => `<option value="${s}" ${s === state.settings.extraSlotE ? 'selected' : ''}>${SLOT_LABELS[s]}</option>`).join('')}
          </select>
        </div>
      </div>
    </div>

    <div class="day-strip" style="margin-top:12px">
      ${dayNamesOfWeek(week).map(d => `
        <button class="day-pill ${d === dayIdx ? 'active' : ''} ${d === today ? 'today' : ''}" data-action="setDay" data-day="${d}">
          <div class="dname">${esc(dayName(d).slice(0, 3))}</div>
          <div class="dnum">${new Date(isoForDay(d) + 'T12:00:00').getDate()}</div>
          ${state.plan[d].gymF ? '<span class="dot" title="Allenamento"></span>' : ''}
        </button>`).join('')}
    </div>

    <div class="row between" style="margin:6px 0 2px">
      <h3 style="margin:0;font-size:.95rem">${esc(dayName(dayIdx))} ${esc(fmtDayMonth(isoForDay(dayIdx)))}${dayIdx === today ? ' · <span class="badge ok">oggi</span>' : ''}</h3>
      <span class="faint">giorno ${dayIdx + 1} di 28</span>
    </div>

    <div id="dayMeals">
      ${MEAL_SLOTS.map(slot => `
        <div class="meal-slot">
          <div class="meal-slot-head"><h3>${SLOT_LABELS[slot]}</h3></div>
          <div class="meal-pair">
            ${mealCardHtml(dayIdx, slot, 'f', coverage)}
            ${mealCardHtml(dayIdx, slot, 'e', coverage)}
          </div>
        </div>`).join('')}
    </div>
  `;

  wire(container);
}

// Sposta l'inizio del piano e riporta la vista sul giorno di oggi.
function applyStart(container, iso, msg) {
  if (!setPlanStart(iso)) { toast('Data non valida.', 'warn'); return; }
  state.ui.plannerDay = todayDayIndex();
  state.ui.week = currentWeek();
  save();
  toast(msg, 'ok');
  renderPlanner(container);
}

function wire(container) {
  onAction(container, {
    setStartDate: (ds, el) => applyStart(container, el.value, `Piano spostato a ${fmtDateShort(el.value)}.`),
    setStartWeekday: (ds) => {
      const iso = startDateForWeekday(+ds.wd);
      applyStart(container, iso, `La settimana ora parte di ${weekdayName(iso).toLowerCase()} (${fmtDateShort(iso)}).`);
    },
    startToday: () => applyStart(container, todayISO(), 'Il piano parte da oggi.'),
    setWeek: (ds) => { state.ui.week = +ds.week; state.ui.plannerDay = (state.ui.week - 1) * 7; save(); renderPlanner(container); },
    setDay: (ds) => { state.ui.plannerDay = +ds.day; save(); renderPlanner(container); },
    toggleReasons: (ds) => {
      if (openReasons.has(ds.key)) openReasons.delete(ds.key); else openReasons.add(ds.key);
      renderPlanner(container);
    },
    consumeMeal: (ds) => { consumeMeal(+ds.day, ds.slot, ds.person); save(); toast('Pasto segnato come consumato.', 'ok'); renderPlanner(container); },
    undoMeal: (ds) => { undoMeal(+ds.day, ds.slot, ds.person); save(); toast('Consumo annullato.'); renderPlanner(container); },
    openRecipe: (ds) => openRecipeModal(+ds.day, ds.slot, ds.person),
    changeRecipe: (ds, el) => {
      if (!el.value) return;
      setMealRecipe(+ds.day, ds.slot, ds.person, el.value);
      save(); toast('Pasto aggiornato.', 'ok'); renderPlanner(container);
    },
    swapMeal: async (ds, el) => {
      if (!el.value) return;
      const [d2, slot2] = el.value.split(':');
      const day1 = +ds.day, slot1 = ds.slot, person = ds.person;
      const day2 = +d2;
      if (isConsumed(day1, slot1, person) || isConsumed(day2, slot2, person)) {
        const ok = await confirmModal({ title: 'Pasto già consumato', body: 'Uno dei due pasti risulta già segnato come consumato. Scambiarli comunque può disallineare la dispensa. Continuare?', okLabel: 'Scambia comunque', danger: true });
        if (!ok) { renderPlanner(container); return; }
      }
      swapMeals(day1, slot1, person, day2, slot2, person);
      save();
      toast('Pasti scambiati: la lista della spesa si aggiorna di conseguenza.', 'ok');
      renderPlanner(container);
    },
    extraKcal: (ds, el) => {
      const v = Math.max(0, +el.value || 0);
      if (ds.person === 'f') state.settings.extraKcalF = v; else state.settings.extraKcalE = v;
      save(); renderPlanner(container);
    },
    extraSlot: (ds, el) => {
      if (ds.person === 'f') state.settings.extraSlotF = el.value; else state.settings.extraSlotE = el.value;
      save(); renderPlanner(container);
    },
  });
}

function openRecipeModal(dayIdx, slot, person) {
  const r = mealRecipe(dayIdx, slot, person);
  if (!r) return;
  const ing = mealIngredients(dayIdx, slot, person);
  const name = person === 'f' ? state.settings.profileF : state.settings.profileE;
  const m = openModal(`
    <span class="badge ${person}">${esc(name)}</span>
    <h3>${esc(r.name)}</h3>
    <div class="modal-body">
      <div class="row" style="margin-bottom:8px">
        ${(r.tags || []).map(t => `<span class="chip on">${esc(t)}</span>`).join('')}
      </div>
      <p><b>Ingredienti (porzione di oggi):</b></p>
      <ul class="ing-list">${Object.entries(ing).map(([pid, q]) => {
        const p = state.products.find(x => x.id === pid);
        const hint = pieceLabel(pid, q, true);
        return `<li><span class="ing-name">${esc(p?.name || pid)}</span>
          <span class="ing-qty">${fmtQty(q, p?.unit || '')}</span>
          ${hint ? `<span class="ing-hint">${esc(hint)}</span>` : ''}</li>`;
      }).join('')}</ul>
      <p class="faint">Le equivalenze in pezzi sono indicative: servono a non doverti mettere a pesare tutto.</p>
      <p style="margin-top:10px"><b>Preparazione:</b></p>
      <ol>${(r.instructionsOverride || r.instructions || []).map(i => `<li>${esc(i)}</li>`).join('')}</ol>
      <p class="faint">${esc(r.source || '')}</p>
      <p class="faint">🧊 Conservazione: ${esc(r.storage || '—')}</p>
    </div>
    <div class="modal-actions"><button class="btn secondary" data-x="no">Chiudi</button></div>
  `);
  m.addEventListener('click', (ev) => { if (ev.target.closest('[data-x]')) closeModal(); });
}
