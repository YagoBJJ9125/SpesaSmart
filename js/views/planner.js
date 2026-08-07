// Vista Piano ricettario: motivazioni dei pasti, copertura dispensa, scambio pasti, kcal extra.
import { state, save } from '../core/store.js';
import { esc, eur, fmtQty, onAction, openModal, closeModal, confirmModal, toast, fmtDateShort, fmtDayMonth, weekdayName, weekdayIndex, WEEKDAY_NAMES, todayISO, addDays } from '../core/dom.js';
import { pieceLabel } from '../data/portions.js';
import {
  currentWeek, todayDayIndex, isoForDay, mealRecipe, mealIngredients, mealKcal, mealNutrition,
  weekCoverage, swapMeals, setMealRecipe, consumeMeal, undoMeal, MEAL_SLOTS,
  dayName, weekStartISO, weekEndISO, startDateForWeekday, setPlanStart,
  skipMeal, unskipMeal, skipSummary, SKIP_REASONS, weekTotals, leftoverPlan,
  setMealOutside, changeMealRecipe, saveCustomRecipe,
} from '../engine/planner.js';
import { shelfLifeDays } from '../data/leftovers.js';
import { energyCardHtml, openOutsideModal, outsideFieldsHtml, wireOutsideFields, readOutside } from './energy.js';
import { isConsumed, isSkipped, mealKey, recipeNutrition } from '../engine/calc.js';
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
  const skipped = isSkipped(dayIdx, slot, person);
  const skipInfo = state.mealSkips?.[key];
  const name = person === 'f' ? state.settings.profileF : state.settings.profileE;
  const reasons = mealReasons(dayIdx, slot, person);
  const rKey = key;
  const showReasons = openReasons.has(rKey);
  const recipeOpts = recipeOptionsFor(slot, person);
  const swapGroups = swapCandidates(dayIdx, slot, person);
  const curRecipeId = state.plan[dayIdx].meals[slot][person].recipe;
  const extraKcal = person === 'f' ? state.settings.extraKcalF : state.settings.extraKcalE;
  const extraSlot = person === 'f' ? state.settings.extraSlotF : state.settings.extraSlotE;
  const hasExtra = extraKcal > 0 && slot === extraSlot;

  return `
  <div class="meal-card ${person} ${done ? 'done' : ''} ${skipped ? 'skipped' : ''}" data-day="${dayIdx}" data-slot="${slot}" data-person="${person}">
    ${done ? '<span class="done-tag">✅</span>' : ''}
    ${skipped ? '<span class="done-tag">🚫</span>' : ''}
    <div class="who">${esc(name)}</div>
    <div class="rname" data-action="openRecipe" data-day="${dayIdx}" data-slot="${slot}" data-person="${person}" style="cursor:pointer">${esc(r.nameOverride || r.name)}</div>
    <div class="rmeta"><span>🔥 ${kcal} kcal</span><span>⏱ ${r.time} min</span><span>💶 ${eur(nut.cost)}</span>${hasExtra ? `<span class="extra-chip">+${extraKcal} kcal extra</span>` : ''}</div>

    <!-- Un pasto consumato o saltato non ha copertura calcolata: senza questi rami mostrava "Mancano undefined ingredienti". -->
    <div class="coverage-row ${skipped ? 'skip' : done || cov?.status === 'ok' ? 'ok' : 'missing'}">
      ${skipped ? `🚫 Saltato (${esc((SKIP_REASONS[skipInfo?.reason] || 'Altro motivo').toLowerCase())}): gli ingredienti restano in dispensa`
        : done ? '✓ Pasto già consumato: ingredienti scalati dalla dispensa'
        : cov?.status === 'ok' ? '✓ Hai già tutto in dispensa'
        : (cov?.missing?.length || 0) === 1 ? '⚠ Manca 1 ingrediente'
        : `⚠ Mancano ${cov?.missing?.length || 0} ingredienti`}
    </div>
    ${!done && !skipped && cov?.status !== 'ok' && cov?.missing?.length ? `<div class="missing-list">${cov.missing.map(m => {
      const unit = state.products.find(x => x.id === m.pid)?.unit || '';
      return esc(m.name) + ' (manca ' + fmtQty(m.need - m.have, unit) + ')';
    }).join(' · ')}</div>` : ''}

    <button class="reasons-toggle" data-action="toggleReasons" data-key="${rKey}">${showReasons ? '▾' : '▸'} Perché questo pasto?</button>
    ${showReasons ? `<ul class="reasons-list">${reasons.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}

    <div class="meal-actions">
      ${skipped ? `
        <button class="btn small ghost" data-action="unskipMeal" data-day="${dayIdx}" data-slot="${slot}" data-person="${person}">↺ Rimetti in programma</button>`
      : `
        <button class="btn small ${done ? 'ghost' : person}" data-action="${done ? 'undoMeal' : 'consumeMeal'}" data-day="${dayIdx}" data-slot="${slot}" data-person="${person}">
          ${done ? '↺ Annulla consumo' : '✓ Consumato'}
        </button>
        ${done ? '' : `
          <button class="btn small ghost" data-action="partialMeal" data-day="${dayIdx}" data-slot="${slot}" data-person="${person}" title="Segna cosa è avanzato">🥗 Con avanzi</button>
          <button class="btn small ghost" data-action="skipMeal" data-day="${dayIdx}" data-slot="${slot}" data-person="${person}">🚫 Salto</button>`}`}
    </div>
    ${done && state.mealConsumption[key]?.left ? `<div class="left-note">🥗 Avanzato: ${Object.entries(state.mealConsumption[key].left).map(([pid, q]) => {
      const p = state.products.find(x => x.id === pid);
      return esc(p?.name || pid) + ' ' + fmtQty(q, p?.unit || '');
    }).join(' · ')} — resta in dispensa.</div>` : ''}

    ${skipped && skipInfo?.outside ? `<div class="left-note">🥡 Fuori: ${esc(skipInfo.outside.desc || 'pasto fuori casa')} — <b>${skipInfo.outside.kcal} kcal</b> <button class="sub-link" data-action="editOutside" data-day="${dayIdx}" data-slot="${slot}" data-person="${person}">modifica</button></div>` : ''}
    ${skipped && !skipInfo?.outside ? `<div class="left-note">🥡 <button class="sub-link" data-action="editOutside" data-day="${dayIdx}" data-slot="${slot}" data-person="${person}">Cosa hai mangiato al posto di questo pasto?</button></div>` : ''}

    <div class="meal-swap">
      <label class="swap-label">Ricetta di questo pasto</label>
      <!-- Nessuna voce segnaposto: la prima riga del menu era un'opzione inerte e sembrava
           un pulsante che non funzionava. Qui ogni scelta è un cambio reale. -->
      <select data-change="changeRecipe" data-day="${dayIdx}" data-slot="${slot}" data-person="${person}">
        ${recipeOpts.some(([id]) => id === curRecipeId) ? '' : `<option value="${esc(curRecipeId)}" selected>${esc(r.nameOverride || r.name)} (attuale)</option>`}
        ${recipeOpts.map(([id, rr]) => `<option value="${id}" ${id === curRecipeId ? 'selected' : ''}>${esc(rr.name)}${id === curRecipeId ? ' (attuale)' : ''}</option>`).join('')}
      </select>
      <button class="sub-link" data-action="editRecipe" data-day="${dayIdx}" data-slot="${slot}" data-person="${person}">✎ Personalizza ingredienti e quantità</button>
      <label class="swap-label">Sposta un pasto da un altro giorno</label>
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

// --- kcal extra: bozza, conferma, effetto visibile --------------------------
// Le kcal extra riscalano le porzioni del pasto scelto (e quindi anche spesa e dispensa).
// Prima si modificavano al volo, senza dire nulla: sembrava che non succedesse niente.
// Ora si compila una bozza e si conferma, e l'app mostra l'effetto sul pasto interessato.
function extraDraft() {
  if (!state.ui.extraDraft) {
    state.ui.extraDraft = {
      f: { kcal: state.settings.extraKcalF, slot: state.settings.extraSlotF },
      e: { kcal: state.settings.extraKcalE, slot: state.settings.extraSlotE },
    };
  }
  return state.ui.extraDraft;
}

function draftDirty() {
  const d = extraDraft();
  return d.f.kcal !== state.settings.extraKcalF || d.f.slot !== state.settings.extraSlotF
      || d.e.kcal !== state.settings.extraKcalE || d.e.slot !== state.settings.extraSlotE;
}

// Effetto attualmente in vigore sul pasto di un giorno: da quante kcal parte la ricetta
// e a quante arriva dopo il riscalo delle porzioni.
function extraEffect(person, dayIdx) {
  const kcal = person === 'f' ? state.settings.extraKcalF : state.settings.extraKcalE;
  const slot = person === 'f' ? state.settings.extraSlotF : state.settings.extraSlotE;
  if (!(kcal > 0)) return null;
  const r = mealRecipe(dayIdx, slot, person);
  if (!r) return { kcal, slot, noMeal: true };
  const base = Math.round(recipeNutrition(r, 1).kcal);
  const now = mealKcal(dayIdx, slot, person);
  return {
    kcal, slot, base, now,
    recipe: r.nameOverride || r.name,
    pct: base > 0 ? Math.round((now / base - 1) * 100) : 0,
    // slotScale non supera 2,5×: oltre, la porzione diventerebbe irrealistica.
    capped: now < base + kcal - 1,
  };
}

function extraPersonHtml(person, dayIdx) {
  const d = extraDraft()[person];
  const label = person === 'f' ? state.settings.profileF : state.settings.profileE;
  const eff = extraEffect(person, dayIdx);
  return `
  <div class="extra-person">
    <div class="extra-head">${esc(label)}</div>
    <div class="extra-fields">
      <div class="field">
        <label>kcal extra al giorno</label>
        <input type="number" min="0" max="1500" step="50" value="${d.kcal}" data-change="extraKcal" data-person="${person}">
      </div>
      <div class="field">
        <label>da aggiungere a</label>
        <select data-change="extraSlot" data-person="${person}">
          ${MEAL_SLOTS.map(s => `<option value="${s}" ${s === d.slot ? 'selected' : ''}>${SLOT_LABELS[s]}</option>`).join('')}
        </select>
      </div>
    </div>
    ${eff ? (eff.noMeal
      ? `<div class="extra-effect warn">Nessun pasto assegnato in ${esc(SLOT_LABELS[eff.slot].toLowerCase())} per questo giorno: le kcal extra non hanno dove confluire.</div>`
      : `<div class="extra-effect">
           <b>Attivo:</b> +${eff.kcal} kcal su ${esc(SLOT_LABELS[eff.slot].toLowerCase())} —
           ${esc(eff.recipe)} passa da <b>${eff.base}</b> a <b>${eff.now} kcal</b> (porzioni ${eff.pct >= 0 ? '+' : ''}${eff.pct}%).
           ${eff.capped ? '<br><span class="warnline">Limite raggiunto: la porzione non viene ingrandita oltre 2,5 volte. Distribuisci le kcal su un altro pasto.</span>' : ''}
         </div>`)
      : '<div class="extra-effect muted">Nessuna kcal extra attiva.</div>'}
  </div>`;
}

function extraBoxHtml(dayIdx) {
  const dirty = draftDirty();
  return `
  <div class="card tight extra-card ${dirty ? 'dirty' : ''}">
    <div class="row between">
      <h3 style="margin:0">🔥 Apporto calorico extra</h3>
      ${dirty ? '<span class="badge warn">da confermare</span>' : ''}
    </div>
    <div class="muted" style="font-size:.8rem;margin:6px 0 10px">
      Aggiungi kcal alla giornata e scegli in quale pasto farle confluire: alla conferma le porzioni di quel pasto vengono riscalate, e con loro la lista della spesa e la dispensa.
    </div>
    <div class="kcal-extra-box">
      ${extraPersonHtml('f', dayIdx)}
      ${extraPersonHtml('e', dayIdx)}
    </div>
    <div class="row" style="margin-top:10px">
      <button class="btn ${dirty ? '' : 'secondary'}" data-action="applyExtra">✅ Conferma e aggiorna i pasti</button>
      ${dirty ? '<button class="btn ghost small" data-action="resetExtraDraft">Annulla modifiche</button>' : ''}
      ${(state.settings.extraKcalF > 0 || state.settings.extraKcalE > 0) && !dirty ? '<button class="btn ghost small" data-action="clearExtra">Azzera apporto extra</button>' : ''}
    </div>
  </div>`;
}

// --- pasti saltati ----------------------------------------------------------
function skipCardHtml(week) {
  const sum = skipSummary(week);
  if (!sum.count) return '';
  return `
  <div class="card tight skip-card">
    <div class="row between">
      <h3 style="margin:0">🚫 Pasti saltati — settimana ${week}</h3>
      <span class="badge neutral">${sum.count}</span>
    </div>
    <div class="skip-lines">
      ${sum.items.map(i => `
        <div class="skip-line">
          <span>${esc(dayName(i.dayIdx))} ${esc(fmtDayMonth(isoForDay(i.dayIdx)))} · ${esc(SLOT_LABELS[i.slot].toLowerCase())} · <b>${esc(i.person === 'f' ? state.settings.profileF : state.settings.profileE)}</b> — ${esc(i.recipeName)} <span class="faint">(${esc(i.reasonLabel.toLowerCase())})</span></span>
          <button class="sub-link" data-action="unskipMeal" data-day="${i.dayIdx}" data-slot="${i.slot}" data-person="${i.person}">rimetti</button>
        </div>`).join('')}
    </div>
    <p style="font-size:.83rem;margin:10px 0 0">
      Questi pasti non consumano nulla: <b>${sum.kcal} kcal</b> e <b>${eur(sum.cost)}</b> di ingredienti restano in dispensa.
      La lista della spesa di questa settimana si è già ridotta; quello che avevi comprato resta come scorta e abbassa la spesa delle settimane successive.
    </p>
    <button class="btn secondary small" style="margin-top:10px" data-goto="pantry">Vedi l'effetto sulla dispensa →</button>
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

    ${extraBoxHtml(dayIdx)}

    ${skipCardHtml(week)}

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

    ${energyCardHtml(dayIdx, { title: `${dayName(dayIdx).toLowerCase()} ${fmtDayMonth(isoForDay(dayIdx))}` })}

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

  container.querySelectorAll('[data-goto]').forEach(b => b.addEventListener('click', () => window.SpesaSmart.goTo(b.dataset.goto)));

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
    partialMeal: async (ds) => {
      const day = +ds.day, slot = ds.slot, person = ds.person;
      const portions = await openPartialModal(day, slot, person);
      if (!portions) return;
      const left = consumeMeal(day, slot, person, portions);
      save();
      renderPlanner(container);
      if (left) showLeftoverReport(left, day, slot, person);
      else toast('Pasto consumato per intero: nessun avanzo da registrare.', 'ok');
    },
    undoMeal: (ds) => { undoMeal(+ds.day, ds.slot, ds.person); save(); toast('Consumo annullato.'); renderPlanner(container); },
    openRecipe: (ds) => openRecipeModal(+ds.day, ds.slot, ds.person),
    changeRecipe: (ds, el) => {
      const day = +ds.day, slot = ds.slot, person = ds.person;
      if (!el.value || el.value === state.plan[day].meals[slot][person].recipe) return;
      const wasConsumed = isConsumed(day, slot, person);
      changeMealRecipe(day, slot, person, el.value);
      save();
      toast(wasConsumed
        ? 'Ricetta cambiata: la dispensa è stata riallineata al nuovo piatto.'
        : 'Ricetta cambiata: fabbisogno, spesa e dispensa si aggiornano di conseguenza.', 'ok');
      renderPlanner(container);
    },
    editRecipe: (ds) => openRecipeEditor(+ds.day, ds.slot, ds.person, container),
    editOutside: async (ds) => {
      const res = await openOutsideModal(+ds.day, ds.slot, ds.person);
      if (res === undefined) return;
      setMealOutside(+ds.day, ds.slot, ds.person, res);
      save();
      toast(res.kcal > 0 ? `Registrate ${res.kcal} kcal mangiate fuori.` : 'Pasto fuori casa rimosso dal bilancio.', 'ok');
      renderPlanner(container);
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
    // Le kcal extra vanno prima in bozza: diventano effettive solo alla conferma.
    extraKcal: (ds, el) => {
      extraDraft()[ds.person].kcal = Math.min(1500, Math.max(0, Math.round(+el.value || 0)));
      save(); renderPlanner(container);
    },
    extraSlot: (ds, el) => {
      extraDraft()[ds.person].slot = el.value;
      save(); renderPlanner(container);
    },
    resetExtraDraft: () => { state.ui.extraDraft = null; save(); renderPlanner(container); },
    clearExtra: () => {
      state.settings.extraKcalF = 0; state.settings.extraKcalE = 0;
      state.ui.extraDraft = null;
      save(); toast('Apporto extra azzerato: porzioni tornate a quelle standard.', 'ok');
      renderPlanner(container);
    },
    applyExtra: () => {
      const d = extraDraft();
      const week = state.ui.week;
      const before = weekTotals(week).food;
      state.settings.extraKcalF = d.f.kcal; state.settings.extraSlotF = d.f.slot;
      state.settings.extraKcalE = d.e.kcal; state.settings.extraSlotE = d.e.slot;
      state.ui.extraDraft = null;
      save();
      const after = weekTotals(week).food;
      const parts = [];
      for (const person of ['f', 'e']) {
        const eff = extraEffect(person, state.ui.plannerDay);
        const nm = person === 'f' ? state.settings.profileF : state.settings.profileE;
        if (eff && !eff.noMeal) parts.push(`${esc(nm)}: ${esc(SLOT_LABELS[eff.slot].toLowerCase())} ${eff.base}→${eff.now} kcal`);
      }
      const delta = Math.round((after - before) * 100) / 100;
      const deltaTxt = delta === 0 ? '' : ` · spesa settimana ${delta > 0 ? '+' : '−'}${eur(Math.abs(delta)).replace('€', '€')}`;
      toast(parts.length ? `Porzioni aggiornate — ${parts.join(' · ')}${deltaTxt}` : 'Apporto extra aggiornato.', 'ok');
      renderPlanner(container);
    },

    skipMeal: async (ds) => {
      const day = +ds.day, slot = ds.slot, person = ds.person;
      const res = await openSkipModal(day, slot, person);
      if (!res) return;
      const week = Math.floor(day / 7) + 1;
      const before = weekTotals(week).food;
      const targets = res.scope === 'day'
        ? MEAL_SLOTS.flatMap(s => [[s, 'f'], [s, 'e']])
        : res.scope === 'both' ? [[slot, 'f'], [slot, 'e']] : [[slot, person]];
      let n = 0;
      // Le kcal mangiate fuori valgono per il pasto che stai saltando, non per l'intera
      // giornata: se salti tutto il giorno le assegno solo al pasto da cui sei partito.
      for (const [s, p] of targets) {
        const out = (s === slot && p === person) ? res.outside : null;
        if (skipMeal(day, s, p, res.reason, out)) n++;
      }
      save();
      const delta = Math.round((before - weekTotals(week).food) * 100) / 100;
      const outTxt = res.outside?.kcal > 0 ? ` Registrate ${res.outside.kcal} kcal mangiate fuori.` : '';
      toast(n === 1
        ? `Pasto saltato.${delta > 0 ? ` Lista della spesa: −${eur(delta)}.` : ' Gli ingredienti restano in dispensa.'}${outTxt}`
        : `${n} pasti saltati.${delta > 0 ? ` Lista della spesa: −${eur(delta)}.` : ' Gli ingredienti restano in dispensa.'}${outTxt}`, 'ok');
      renderPlanner(container);
    },
    unskipMeal: (ds) => {
      unskipMeal(+ds.day, ds.slot, ds.person);
      save(); toast('Pasto rimesso in programma: torna nel fabbisogno della settimana.', 'ok');
      renderPlanner(container);
    },
  });
}

// Consumo parziale: per ogni ingrediente dici quanto ne hai davvero mangiato.
// Quello che avanza non viene scalato dalla dispensa e resta disponibile.
const PORTION_STEPS = [
  { v: 1, label: 'Tutto' },
  { v: 0.5, label: 'Metà' },
  { v: 0, label: 'Avanzato' },
];

function openPartialModal(dayIdx, slot, person) {
  const ing = mealIngredients(dayIdx, slot, person);
  const entries = Object.entries(ing);
  if (!entries.length) return Promise.resolve(null);
  const who = person === 'f' ? state.settings.profileF : state.settings.profileE;
  const r = mealRecipe(dayIdx, slot, person);

  return new Promise((resolve) => {
    const m = openModal(`
      <h3>🥗 Cosa hai mangiato davvero?</h3>
      <div class="modal-body">
        <p style="margin-top:0">${esc(SLOT_LABELS[slot])} di ${esc(dayName(dayIdx).toLowerCase())} ${esc(fmtDayMonth(isoForDay(dayIdx)))} · <b>${esc(who)}</b> — ${esc(r?.nameOverride || r?.name || '')}</p>
        <p class="faint">Quello che segni come avanzato non viene scalato dalla dispensa: resta lì e l'app te lo ridistribuisce sui pasti successivi che lo prevedono.</p>
        <div class="portion-list">
          ${entries.map(([pid, q]) => {
            const p = state.products.find(x => x.id === pid);
            const hint = pieceLabel(pid, q);
            return `
            <div class="portion-row" data-pid="${pid}">
              <div style="flex:1;min-width:0">
                <div style="font-weight:800;font-size:.85rem">${esc(p?.name || pid)}</div>
                <div class="faint">${fmtQty(q, p?.unit || '')}${hint ? ' · ' + esc(hint) : ''}</div>
              </div>
              <div class="portion-chips">
                ${PORTION_STEPS.map((s, i) => `<button class="chip portion-chip ${i === 0 ? 'on' : ''}" data-pid="${pid}" data-v="${s.v}">${s.label}</button>`).join('')}
              </div>
            </div>`;
          }).join('')}
        </div>
      </div>
      <div class="modal-actions">
        <button class="btn ghost" data-x="cancel">Annulla</button>
        <button class="btn" data-x="ok">Conferma il consumo</button>
      </div>`);

    const portions = {};
    for (const [pid] of entries) portions[pid] = 1;
    m.addEventListener('click', (ev) => {
      const chip = ev.target.closest('.portion-chip');
      if (chip) {
        portions[chip.dataset.pid] = +chip.dataset.v;
        m.querySelectorAll(`.portion-chip[data-pid="${chip.dataset.pid}"]`).forEach(b => b.classList.toggle('on', b === chip));
        return;
      }
      const b = ev.target.closest('[data-x]');
      if (!b) return;
      closeModal();
      resolve(b.dataset.x === 'ok' ? portions : null);
    });
  });
}

// Racconta dove finiscono gli avanzi appena registrati.
// Il valore mostrato è quello degli ingredienti avanzati: confrontare i totali della
// settimana prima e dopo direbbe un'altra cosa, perché il pasto risulta comunque consumato.
function showLeftoverReport(left, dayIdx, slot, person) {
  let value = 0;
  for (const [pid, qty] of Object.entries(left)) {
    const p = state.products.find(x => x.id === pid);
    if (p?.packQty > 0) value += (qty / p.packQty) * p.price;
  }
  value = Math.round(value * 100) / 100;

  const rows = Object.entries(left).map(([pid, qty]) => {
    const p = state.products.find(x => x.id === pid);
    const plan = leftoverPlan(pid, qty, dayIdx, slot);
    const useBy = addDays(isoForDay(dayIdx), shelfLifeDays(p?.category));
    const inTime = plan.steps.filter(s => isoForDay(s.dayIdx) <= useBy);
    const coveredInTime = inTime.reduce((s, x) => s + x.qty, 0) >= qty;
    return { pid, p, qty, plan, useBy, inTime, coveredInTime };
  });

  const m = openModal(`
    <h3>🥗 Avanzi registrati</h3>
    <div class="modal-body">
      ${rows.map(r => `
        <div class="leftover-block">
          <div class="leftover-title">${esc(r.p?.name || r.pid)} · <b>${fmtQty(r.qty, r.p?.unit || '')}</b> restano in dispensa</div>
          ${r.plan.steps.length ? `
            <div class="leftover-plan">
              <b>Ridistribuito su:</b>
              <ul>${r.plan.steps.map(s => `<li>${esc(dayName(s.dayIdx))} ${esc(fmtDayMonth(isoForDay(s.dayIdx)))} · ${esc(SLOT_LABELS[s.slot].toLowerCase())} di ${esc(s.person === 'f' ? state.settings.profileF : state.settings.profileE)} — ${fmtQty(s.qty, r.p?.unit || '')} in ${esc(s.recipe)}</li>`).join('')}</ul>
            </div>`
          : '<div class="leftover-plan faint">Nessun pasto in programma nei prossimi giorni prevede questo ingrediente: resterà in dispensa e abbasserà la prossima spesa.</div>'}
          <div class="${r.coveredInTime ? 'faint' : 'warnline'}" style="margin-top:4px">
            ${r.coveredInTime
              ? `✓ Finisce entro il ${esc(fmtDateShort(r.useBy))}, cioè entro la scadenza consigliata.`
              : `⚠ Da consumare entro il ${esc(fmtDateShort(r.useBy))}: i pasti in programma non lo esauriscono in tempo, valuta di usarlo in un altro piatto.`}
          </div>
        </div>`).join('')}
      <p style="font-size:.85rem"><b>Valore di quello che non hai consumato:</b> ${eur(value)}. Resta in dispensa, quindi copre i pasti qui sopra senza ricomprarlo e abbassa la spesa delle prossime settimane.</p>
      <p class="faint">Trovi gli avanzi da finire anche nel Segretario, con la scadenza consigliata.</p>
    </div>
    <div class="modal-actions"><button class="btn" data-x="ok">Ho capito</button></div>`);
  m.addEventListener('click', (ev) => { if (ev.target.closest('[data-x]')) closeModal(); });
}

// --- personalizzazione della ricetta di un pasto -----------------------------
// Le quantità modificate qui sono quelle base della ricetta: se sul pasto sono attive
// kcal extra, la porzione in tavola resta riscalata di conseguenza.
function openRecipeEditor(dayIdx, slot, person, container) {
  const base = mealRecipe(dayIdx, slot, person);
  if (!base) return;
  const draft = {
    name: base.nameOverride || base.name,
    time: base.time || 15,
    ing: { ...base.ingredients },
  };
  const scale = mealKcal(dayIdx, slot, person) / (recipeNutrition(base, 1).kcal || 1);
  const who = person === 'f' ? state.settings.profileF : state.settings.profileE;

  const body = () => {
    const nut = recipeNutrition({ ingredients: draft.ing }, 1);
    const options = state.products
      .filter(p => p.kind !== 'household' && !draft.ing[p.id])
      .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
    return `
      <h3>✎ Personalizza il pasto</h3>
      <div class="modal-body">
        <p style="margin-top:0" class="faint">${esc(SLOT_LABELS[slot])} di ${esc(dayName(dayIdx).toLowerCase())} ${esc(fmtDayMonth(isoForDay(dayIdx)))} · <b>${esc(who)}</b></p>
        <div class="field">
          <label>Nome del piatto</label>
          <input id="recName" value="${esc(draft.name)}">
        </div>
        <div class="ed-list">
          ${Object.entries(draft.ing).map(([pid, q]) => {
            const p = state.products.find(x => x.id === pid);
            const hint = pieceLabel(pid, q);
            return `
            <div class="ed-row">
              <div style="flex:1 1 130px;min-width:0">
                <div style="font-weight:800;font-size:.84rem">${esc(p?.name || pid)}</div>
                <div class="faint">${hint ? esc(hint) : ''}${scale > 1.01 ? ` · in tavola ${fmtQty(Math.round(q * scale), p?.unit || '')}` : ''}</div>
              </div>
              <div class="input-suffix" style="max-width:120px">
                <input type="number" min="0" step="10" value="${q}" data-ing="${pid}"><span>${esc(p?.unit || '')}</span>
              </div>
              <button class="btn icon ghost" data-del="${pid}" title="Togli">✕</button>
            </div>`;
          }).join('') || '<div class="faint">Nessun ingrediente: aggiungine almeno uno.</div>'}
        </div>
        <div class="add-product-form" style="margin-top:10px">
          <div class="field"><label>Aggiungi ingrediente</label>
            <select id="edAdd">${options.map(p => `<option value="${p.id}">${esc(p.category)} · ${esc(p.name)}</option>`).join('')}</select>
          </div>
          <div class="field" style="max-width:110px"><label>Quantità</label><input id="edQty" type="number" min="1" step="10" value="100"></div>
          <button class="btn secondary" data-add="1">+</button>
        </div>
        <div class="ed-summary">
          Porzione base: <b>${Math.round(nut.kcal)} kcal</b> · ${Math.round(nut.protein)} g proteine · ${eur(nut.cost)}
          ${scale > 1.01 ? `<br><span class="faint">Con le kcal extra attive, in tavola diventa ${Math.round(nut.kcal * scale)} kcal.</span>` : ''}
        </div>
        <p class="faint">Salvando crei una ricetta personalizzata per questo pasto: fabbisogno, lista della spesa, dispensa e scongelamenti si aggiornano di conseguenza.</p>
      </div>
      <div class="modal-actions">
        <button class="btn ghost" data-x="cancel">Annulla</button>
        <button class="btn" data-x="save">Salva il pasto</button>
      </div>`;
  };

  const m = openModal(body());
  const rerender = () => {
    const name = m.querySelector('#recName')?.value;
    if (name !== undefined) draft.name = name;
    m.querySelector('.modal').innerHTML = body();
  };

  m.addEventListener('change', (ev) => {
    const ing = ev.target.closest('[data-ing]');
    if (ing) {
      const v = Math.max(0, Math.round(+ing.value || 0));
      if (v <= 0) delete draft.ing[ing.dataset.ing]; else draft.ing[ing.dataset.ing] = v;
      rerender();
    }
  });

  m.addEventListener('click', (ev) => {
    const del = ev.target.closest('[data-del]');
    if (del) { delete draft.ing[del.dataset.del]; rerender(); return; }
    if (ev.target.closest('[data-add]')) {
      const pid = m.querySelector('#edAdd')?.value;
      const qty = Math.max(1, Math.round(+m.querySelector('#edQty')?.value || 0));
      if (pid) { draft.ing[pid] = (draft.ing[pid] || 0) + qty; rerender(); }
      return;
    }
    const b = ev.target.closest('[data-x]');
    if (!b) return;
    if (b.dataset.x === 'cancel') { closeModal(); return; }
    const name = m.querySelector('#recName')?.value;
    if (name !== undefined) draft.name = name;
    if (!Object.keys(draft.ing).length) { toast('Aggiungi almeno un ingrediente.', 'warn'); return; }
    closeModal();
    const id = saveCustomRecipe(dayIdx, slot, person, {
      name: draft.name, ingredients: draft.ing, cat: base.cat, time: draft.time,
    });
    save();
    toast(id ? 'Pasto personalizzato salvato: spesa e dispensa aggiornate.' : 'Non è stato possibile salvare il pasto.', id ? 'ok' : 'warn');
    renderPlanner(container);
  });
}

// Chiede motivo e ampiezza del salto: un pasto, entrambi i profili o l'intera giornata.
function openSkipModal(dayIdx, slot, person) {
  const label = person === 'f' ? state.settings.profileF : state.settings.profileE;
  return new Promise((resolve) => {
    const m = openModal(`
      <h3>🚫 Salta ${esc(SLOT_LABELS[slot].toLowerCase())} di ${esc(dayName(dayIdx).toLowerCase())} ${esc(fmtDayMonth(isoForDay(dayIdx)))}</h3>
      <div class="modal-body">
        <p style="margin-top:0">Il pasto non verrà consumato: gli ingredienti restano in dispensa, il fabbisogno della settimana cala e la lista della spesa si aggiorna da sola.</p>
        <div class="field">
          <label>Perché lo salti?</label>
          <div class="row" style="margin-top:4px">
            ${Object.entries(SKIP_REASONS).map(([k, v], i) => `<button class="chip skip-reason ${i === 0 ? 'on' : ''}" data-reason="${k}">${esc(v)}</button>`).join('')}
          </div>
        </div>
        <hr class="sep">
        <p style="margin:0 0 6px"><b>Hai mangiato altro al posto suo?</b></p>
        <p class="faint" style="margin-top:0">Saltare il pasto del piano non vuol dire restare a digiuno: indica cosa hai preso fuori e il bilancio calorico della giornata resta veritiero. Puoi anche lasciare vuoto e compilarlo dopo.</p>
        ${outsideFieldsHtml(null)}
      </div>
      <div class="modal-actions" style="flex-wrap:wrap;gap:6px">
        <button class="btn ghost" data-x="cancel">Annulla</button>
        <button class="btn secondary" data-x="one">Solo ${esc(label)}</button>
        <button class="btn secondary" data-x="both">Tutti e due</button>
        <button class="btn" data-x="day">Tutta la giornata</button>
      </div>`);
    let reason = 'fuori';
    wireOutsideFields(m);
    m.addEventListener('click', (ev) => {
      const rb = ev.target.closest('[data-reason]');
      if (rb) {
        reason = rb.dataset.reason;
        m.querySelectorAll('.skip-reason').forEach(b => b.classList.toggle('on', b === rb));
        return;
      }
      const b = ev.target.closest('[data-x]');
      if (!b) return;
      const outside = readOutside(m);
      closeModal();
      resolve(b.dataset.x === 'cancel' ? null : { reason, scope: b.dataset.x, outside });
    });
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
