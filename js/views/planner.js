// Vista Piano ricettario: motivazioni, copertura dispensa e scambio pasti.
import { state, save } from '../core/store.js';
import { esc, eur, fmtQty, onAction, openModal, closeModal, confirmModal, toast, fmtDateShort, fmtDayMonth, weekdayName, weekdayIndex, WEEKDAY_NAMES, todayISO, addDays } from '../core/dom.js';
import { pieceLabel } from '../data/portions.js';
import {
  currentWeek, todayDayIndex, isoForDay, mealRecipe, mealIngredients, mealKcal, mealNutrition, weekOfDay, effectivePid,
  weekCoverage, swapMeals, consumeMeal, undoMeal, MEAL_SLOTS,
  dayName, weekStartISO, weekEndISO, startDateForWeekday, configurePlan, cycleWeekForOperational, hasMealHistory,
  skipMeal, unskipMeal, SKIP_REASONS, weekTotals, leftoverPlan,
  setMealOutside, changeMealRecipe, saveCustomRecipe, copyMeal, renameMeal, mealDisplayName, mealVarietyConflict,
  mealTiming, mealAvailability,
  recipeAvailability,
} from '../engine/planner.js';
import { shelfLifeDays } from '../data/leftovers.js';
import { energyCardHtml, openOutsideModal, outsideFieldsHtml, wireOutsideFields, readOutside } from './energy.js';
import { openRecipeEditor as openStructuredRecipeEditor, openRecipeModal as openStructuredRecipeModal } from './recipe-editor.js';
import { recipeCourseList, courseLabel, recipeIngredientTotals, cloneCourses } from '../engine/recipe-structure.js';
import { openStockShortageModal } from './catalog.js';
import { isConsumed, isSkipped, mealKey, recipeNutrition } from '../engine/calc.js';
import { mealReasons } from '../engine/reasons.js';
import { SLOT_LABELS } from '../data/plan.js';

const SLOT_CAT = { breakfast: 'Colazione', snackAM: 'Spuntino', lunch: 'Pranzo/Cena', snackPM: 'Spuntino', dinner: 'Pranzo/Cena' };
let openReasons = new Set();

function varietyText(conflict, currentDay) {
  if (!conflict) return '';
  const where = conflict.dayIdx === currentDay ? 'in un altro pasto principale dello stesso giorno'
    : conflict.dayIdx < currentDay ? 'nei pasti principali del giorno prima' : 'nei pasti principali del giorno successivo';
  return `${conflict.products.join(', ')} già ${where}`;
}

function actionError(result) {
  if (result?.code === 'stock' && result.missing?.length) {
    return `Impossibile confermare: in dispensa ${result.missing.map(m => `mancano <b>${fmtQty(m.missing, m.unit)} di ${esc(m.name)}</b>`).join(' · ')}. Registra prima la spesa o correggi la dispensa.`;
  }
  return esc(result?.reason || 'Operazione non riuscita.');
}

function repairText(repair) {
  const n = repair?.changes?.length || 0;
  return n ? ` Il piano successivo è stato aggiornato (${n} ${n === 1 ? 'pasto' : 'pasti'}).` : '';
}

function ensureUi() {
  if (!state.ui.week) state.ui.week = currentWeek();
  const today = todayISO();
  if (state.ui.plannerDay === null || state.ui.plannerDay === undefined || state.ui.plannerAutoISO !== today) {
    state.ui.plannerDay = todayDayIndex();
    state.ui.plannerAutoISO = today;
  }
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

function courseSummaryHtml(recipe) {
  if (!Array.isArray(recipe?.courses) || !recipe.courses.length) return '';
  const rows = recipeCourseList(recipe)
    .filter(c => Object.keys(c.ingredients || {}).length)
    .map(c => {
      const names = Object.keys(c.ingredients).map(pid => state.products.find(p => p.id === pid)?.name || pid);
      return `<span><b>${esc(courseLabel(c.role))}:</b> ${names.map(esc).join(', ')}</span>`;
    });
  return rows.length ? `<div class="meal-course-summary">${rows.join('')}</div>` : '';
}

function servedAllocationHtml(dayIdx, slot, person) {
  const meal = state.plan[dayIdx]?.meals?.[slot]?.[person];
  if (!meal?.servedIngredients) return '';
  const rows = Object.entries(meal.servedIngredients).map(([pid, qty]) => {
    const p = state.products.find(x => x.id === pid);
    return `${esc(p?.name || pid)} ${fmtQty(qty, p?.unit || '')}`;
  });
  return `<div class="meal-course-summary"><span><b>Ripartizione da dispensa:</b> ${rows.join(' · ')}</span></div>`;
}

function pantrySubstitutionHtml(dayIdx, slot, person) {
  const rows = [];
  for (const pid of Object.keys(mealIngredients(dayIdx, slot, person))) {
    const effective = effectivePid(pid, weekOfDay(dayIdx));
    if (effective === pid) continue;
    const from = state.products.find(p => p.id === pid)?.name || pid;
    const to = state.products.find(p => p.id === effective)?.name || effective;
    rows.push(`${esc(to)} al posto di ${esc(from)}`);
  }
  return rows.length ? `<div class="meal-course-summary"><span><b>Usa dalla dispensa:</b> ${rows.join(' · ')}</span></div>` : '';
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
  const varietyConflict = mealVarietyConflict(dayIdx, slot, person, r);
  const timing = mealTiming(dayIdx, slot);
  const availability = mealAvailability(dayIdx, slot, person);
  const canFinalize = timing.allowed && availability.ok;

  return `
  <div class="meal-card ${person} ${done ? 'done' : ''} ${skipped ? 'skipped' : ''}" data-day="${dayIdx}" data-slot="${slot}" data-person="${person}">
    ${done ? '<span class="done-tag">✅</span>' : ''}
    ${skipped ? '<span class="done-tag">🚫</span>' : ''}
    <div class="who">${esc(name)}</div>
    <div class="rname-row">
      <div class="rname" data-action="openRecipe" data-day="${dayIdx}" data-slot="${slot}" data-person="${person}" style="cursor:pointer">${esc(mealDisplayName(dayIdx, slot, person))}</div>
      <button class="sub-link rename-link" data-action="renameMeal" data-day="${dayIdx}" data-slot="${slot}" data-person="${person}" title="Cambia il nome del pasto">✎ Rinomina</button>
    </div>
    ${courseSummaryHtml(r)}
    ${servedAllocationHtml(dayIdx, slot, person)}
    ${pantrySubstitutionHtml(dayIdx, slot, person)}
    <div class="rmeta"><span>🔥 ${kcal} kcal</span><span>⏱ ${r.time} min</span><span>💶 ${eur(nut.cost)}</span></div>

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

    ${state.plan[dayIdx].meals[slot][person].stockBlocked ? `<div class="notice danger" style="margin:7px 0 0"><div>⛔ Nessun pasto completo compatibile con le scorte residue. Questo pasto non è considerato coperto.</div></div>` : ''}
    ${varietyConflict ? `<div class="variety-warning">🔁 Rotazione da correggere: ${esc(varietyText(varietyConflict, dayIdx))}. Scegli un ingrediente principale diverso.</div>` : ''}
    ${!done && !skipped && !timing.allowed ? `<div class="notice info" style="margin:7px 0 0"><div>🕒 ${esc(timing.reason)}</div></div>` : ''}
    ${!done && !skipped && timing.allowed && !availability.ok ? `<div class="notice warn" style="margin:7px 0 0"><div>🧮 Conferma bloccata: ${availability.missing.map(m => `${esc(m.name)} — disponibili ${fmtQty(m.have, m.unit)}, servono ${fmtQty(m.need, m.unit)}`).join(' · ')}. <button class="sub-link" data-action="fixStock" data-day="${dayIdx}" data-slot="${slot}" data-person="${person}">Ce l’ho già: aggiorna la dispensa</button></div></div>` : ''}
    <button class="reasons-toggle" data-action="toggleReasons" data-key="${rKey}">${showReasons ? '▾' : '▸'} Perché questo pasto?</button>
    ${showReasons ? `<ul class="reasons-list">${reasons.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}

    <div class="meal-actions">
      ${skipped ? `
        <button class="btn small ghost" data-action="unskipMeal" data-day="${dayIdx}" data-slot="${slot}" data-person="${person}">↺ Rimetti in programma</button>`
      : `
        <button class="btn small ${done ? 'ghost' : person}" data-action="${done ? 'undoMeal' : 'consumeMeal'}" data-day="${dayIdx}" data-slot="${slot}" data-person="${person}" ${!done && !canFinalize ? `disabled title="${esc(timing.allowed ? 'Scorte insufficienti' : timing.reason)}"` : ''}>
          ${done ? '↺ Annulla consumo' : '✓ Consumato'}
        </button>
        ${done ? '' : `
          <button class="btn small ghost" data-action="partialMeal" data-day="${dayIdx}" data-slot="${slot}" data-person="${person}" title="Segna cosa è avanzato" ${!timing.allowed ? 'disabled' : ''}>🥗 Con avanzi</button>
          <button class="btn small ghost" data-action="skipMeal" data-day="${dayIdx}" data-slot="${slot}" data-person="${person}" ${!timing.allowed ? `disabled title="${esc(timing.reason)}"` : ''}>🚫 Salto</button>
          <button class="btn small ghost" data-action="copyMeal" data-day="${dayIdx}" data-slot="${slot}" data-person="${person}" data-from="${person === 'f' ? 'e' : 'f'}">⧉ Copia da ${esc(person === 'f' ? state.settings.profileE : state.settings.profileF)}</button>`}`}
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
        ${recipeOpts.map(([id, rr]) => {
          const conflict = id === curRecipeId ? null : mealVarietyConflict(dayIdx, slot, person, rr);
          return `<option value="${id}" ${id === curRecipeId ? 'selected' : ''} ${conflict ? 'disabled' : ''}>${esc(rr.name)}${id === curRecipeId ? ' (attuale)' : conflict ? ` — evita: ${esc(conflict.products.join(', '))} già usato` : ''}</option>`;
        }).join('')}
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

export function renderPlanner(container) {
  ensureUi();
  const week = state.ui.week;
  const dayIdx = state.ui.plannerDay;
  const { coverage } = weekCoverage(week);
  const today = todayDayIndex();

  const startISO = state.settings.planStartDate;
  const cycleStartWeek = state.settings.planCycleStartWeek || 1;
  const setupLocked = hasMealHistory();

  container.innerHTML = `
    <div class="section-title"><h2>📅 Piano ricettario</h2></div>

    <div class="card tight start-card">
      <h3 style="margin-bottom:6px">🗓 Inizio del piano</h3>
      <div class="muted" style="font-size:.8rem;margin-bottom:10px">
        Scegli insieme la data reale del giorno 1 e la settimana del menu da cui partire. La dispensa e la spesa già registrata restano la fonte delle quantità disponibili.
      </div>
      <div class="weekday-picker">
        ${[1, 2, 3, 4, 5, 6, 0].map(i => `<button class="pill ${weekdayIndex(startISO) === i ? 'active' : ''}" data-action="setStartWeekday" data-wd="${i}" ${setupLocked ? 'disabled' : ''}>${esc(WEEKDAY_NAMES[i].slice(0, 3))}</button>`).join('')}
      </div>
      <div class="start-row">
        <div class="field" style="flex:1;min-width:170px">
          <label>Primo giorno del piano</label>
          <input id="planStartDate" type="date" min="${addDays(todayISO(), -27)}" max="${todayISO()}" value="${startISO}" ${setupLocked ? 'disabled' : ''}>
        </div>
        <div class="field" style="flex:1;min-width:150px">
          <label>Settimana del menu</label>
          <select id="planCycleWeek" ${setupLocked ? 'disabled' : ''}>
            ${[1, 2, 3, 4].map(w => `<option value="${w}" ${w === cycleStartWeek ? 'selected' : ''}>Settimana ${w}</option>`).join('')}
          </select>
        </div>
        <button class="btn secondary small" data-action="startToday" ${setupLocked ? 'disabled' : ''}>Oggi</button>
        <button class="btn small" data-action="applyPlanSetup" ${setupLocked ? 'disabled' : ''}>Conferma inizio</button>
      </div>
      <div class="faint" style="margin-top:8px">
        Inizio: <b>${esc(fmtDateShort(startISO))}</b> · menu dalla <b>settimana ${cycleStartWeek}</b> · oggi è il giorno ${today + 1} del piano (settimana operativa ${Math.floor(today / 7) + 1}).
      </div>
      ${setupLocked ? '<div class="notice info" style="margin-top:9px"><div>🔒 Data e settimana sono fissate perché esistono pasti già registrati. Questo impedisce di spostare lo storico su date sbagliate.</div></div>' : '<div class="faint" style="margin-top:7px">La configurazione diventa fissa dopo la prima conferma o il primo pasto saltato.</div>'}
    </div>

    <div class="pill-select" style="margin:12px 0 10px">
      ${[1, 2, 3, 4].map(w => `
        <button class="pill ${w === week ? 'active' : ''}" data-action="setWeek" data-week="${w}">
          Settimana ${w} <span class="faint">· menu ${cycleWeekForOperational(w)}</span>
          <span class="sub">${esc(fmtDayMonth(weekStartISO(w)))} – ${esc(fmtDayMonth(weekEndISO(w)))}</span>
        </button>`).join('')}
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

// Applica data e settimana in un'unica operazione, così non esiste uno stato
// intermedio in cui calendario, menu e spesa indicano settimane diverse.
function applyPlanSetup(container) {
  const iso = container.querySelector('#planStartDate')?.value;
  const cycleWeek = +(container.querySelector('#planCycleWeek')?.value || 0);
  const result = configurePlan(iso, cycleWeek);
  if (!result.ok) { toast(actionError(result), 'warn', true); return; }
  state.ui.plannerDay = todayDayIndex();
  state.ui.week = currentWeek();
  save();
  const shoppingNote = result.shoppingWeeks?.length
    ? ' La spesa già fatta resta in dispensa; la checklist è stata riaperta solo per eventuali mancanze.' : '';
  toast(`Piano avviato da ${esc(fmtDateShort(iso))}, settimana menu ${cycleWeek}.${repairText(result.repair)}${shoppingNote}`, 'ok');
  renderPlanner(container);
}

async function correctMissingStock(result) {
  if (result?.code !== 'stock' || !result.missing?.length) return false;
  return openStockShortageModal(result.missing, {
    title: 'Questi alimenti sono già in casa?',
    message: 'Se li hai ma avevi dimenticato di registrarli, inserisci le quantità totali che hai realmente contato. Altrimenti annulla: resteranno nella lista della spesa.',
  });
}

function wire(container) {
  onAction(container, {
    setStartWeekday: (ds) => {
      const iso = startDateForWeekday(+ds.wd);
      const input = container.querySelector('#planStartDate');
      if (input) input.value = iso;
      container.querySelectorAll('.weekday-picker .pill').forEach(b => b.classList.toggle('active', +b.dataset.wd === +ds.wd));
    },
    startToday: () => {
      const input = container.querySelector('#planStartDate');
      if (input) input.value = todayISO();
      container.querySelectorAll('.weekday-picker .pill').forEach(b => b.classList.toggle('active', +b.dataset.wd === weekdayIndex(todayISO())));
    },
    applyPlanSetup: () => applyPlanSetup(container),
    setWeek: (ds) => { state.ui.week = +ds.week; state.ui.plannerDay = (state.ui.week - 1) * 7; state.ui.plannerAutoISO = todayISO(); save(); renderPlanner(container); },
    setDay: (ds) => { state.ui.plannerDay = +ds.day; state.ui.plannerAutoISO = todayISO(); save(); renderPlanner(container); },
    toggleReasons: (ds) => {
      if (openReasons.has(ds.key)) openReasons.delete(ds.key); else openReasons.add(ds.key);
      renderPlanner(container);
    },
    consumeMeal: async (ds) => {
      const day = +ds.day, slot = ds.slot, person = ds.person;
      let result = consumeMeal(day, slot, person);
      if (!result.ok && await correctMissingStock(result)) result = consumeMeal(day, slot, person);
      if (!result.ok) { toast(actionError(result), 'warn', true); renderPlanner(container); return; }
      save(); toast(`Pasto segnato come consumato.${repairText(result.repair)}`, 'ok'); renderPlanner(container);
    },
    partialMeal: async (ds) => {
      const day = +ds.day, slot = ds.slot, person = ds.person;
      const portions = await openPartialModal(day, slot, person);
      if (!portions) return;
      let result = consumeMeal(day, slot, person, portions);
      if (!result.ok && await correctMissingStock(result)) result = consumeMeal(day, slot, person, portions);
      if (!result.ok) { toast(actionError(result), 'warn', true); renderPlanner(container); return; }
      save();
      renderPlanner(container);
      if (result.left) showLeftoverReport(result.left, day, slot, person);
      else toast(`Pasto consumato per intero: nessun avanzo da registrare.${repairText(result.repair)}`, 'ok');
    },
    undoMeal: (ds) => {
      const result = undoMeal(+ds.day, ds.slot, ds.person);
      if (!result.ok) { toast(actionError(result), 'warn'); return; }
      save(); toast(`Consumo annullato.${repairText(result.repair)}`); renderPlanner(container);
    },
    fixStock: async (ds) => {
      const availability = mealAvailability(+ds.day, ds.slot, ds.person);
      if (availability.ok) { toast('La dispensa ora copre questo pasto.', 'ok'); renderPlanner(container); return; }
      const corrected = await openStockShortageModal(availability.missing, {
        title: 'Aggiorna le quantità reali',
        message: 'Inserisci soltanto ciò che hai realmente contato. Se non ce l’hai, annulla: la spesa resta già aggiornata sul fabbisogno.',
      });
      if (corrected) { save(); toast('Dispensa aggiornata: ricontrollo completato.', 'ok'); }
      renderPlanner(container);
    },
    openRecipe: (ds) => openStructuredRecipeModal(+ds.day, ds.slot, ds.person),
    renameMeal: async (ds) => {
      const day = +ds.day, slot = ds.slot, person = ds.person;
      const newName = await openRenameModal(day, slot, person);
      if (newName === undefined) return;
      const currentRecipe = mealRecipe(day, slot, person);
      const currentName = mealDisplayName(day, slot, person);
      if (currentRecipe && !currentRecipe.custom && newName && newName !== currentName) {
        const saveRecipe = await confirmModal({
          title: 'Salvare come nuova ricetta?',
          body: `La ricetta preimpostata resterà nel ricettario. Vuoi creare <b>${esc(newName)}</b> come nuova ricetta e usarla anche nel menu “Ricetta di questo pasto”?`,
          okLabel: 'Salva nuova ricetta',
        });
        if (saveRecipe) {
          const result = saveCustomRecipe(day, slot, person, {
            name: newName,
            ingredients: recipeIngredientTotals(currentRecipe),
            courses: currentRecipe.courses?.length ? cloneCourses(currentRecipe.courses) : undefined,
            cat: currentRecipe.cat,
            time: currentRecipe.time,
            instructions: currentRecipe.instructions,
          }, { detailed: true });
          if (!result.ok) {
            toast(actionError(result), 'warn', true);
            renderPlanner(container);
            return;
          }
          save();
          toast('Nuova ricetta salvata e collegata a questo pasto.', 'ok');
          renderPlanner(container);
          return;
        }
      }
      const result = renameMeal(day, slot, person, newName);
      if (!result.ok) { toast(actionError(result), 'warn'); return; }
      save();
      toast('Nome del pasto aggiornato.', 'ok');
      renderPlanner(container);
    },
    changeRecipe: async (ds, el) => {
      const day = +ds.day, slot = ds.slot, person = ds.person;
      if (!el.value || el.value === state.plan[day].meals[slot][person].recipe) return;
      const conflict = mealVarietyConflict(day, slot, person, el.value);
      if (conflict) {
        toast(`Rotazione protetta: ${esc(varietyText(conflict, day))}. Scegli un piatto diverso.`, 'warn');
        renderPlanner(container);
        return;
      }
      const wasConsumed = isConsumed(day, slot, person);
      let result = changeMealRecipe(day, slot, person, el.value);
      if (!result.ok && await correctMissingStock(result)) result = changeMealRecipe(day, slot, person, el.value);
      if (!result.ok) { toast(actionError(result), 'warn', true); renderPlanner(container); return; }
      save();
      toast(wasConsumed
        ? `Ricetta cambiata: la dispensa è stata riallineata al nuovo piatto.${repairText(result.repair)}`
        : `Ricetta cambiata: fabbisogno, spesa e dispensa si aggiornano di conseguenza.${repairText(result.repair)}`, 'ok');
      renderPlanner(container);
    },
    editRecipe: (ds) => openStructuredRecipeEditor(+ds.day, ds.slot, ds.person, container, renderPlanner),
    copyMeal: async (ds) => {
      const day = +ds.day, slot = ds.slot, to = ds.person, from = ds.from;
      const source = mealRecipe(day, slot, from);
      if (!source) return;
      const conflict = mealVarietyConflict(day, slot, to, source);
      if (conflict) {
        toast(`Copia bloccata dalla rotazione: ${esc(varietyText(conflict, day))}.`, 'warn');
        return;
      }
      const fromName = from === 'f' ? state.settings.profileF : state.settings.profileE;
      const toName = to === 'f' ? state.settings.profileF : state.settings.profileE;
      const ok = await confirmModal({
        title: `Copia pasto da ${fromName}`,
        body: `Sostituire il pasto di <b>${esc(toName)}</b> con <b>${esc(source.nameOverride || source.name)}</b>? Ingredienti e quantità saranno copiati, ma poi resteranno modificabili separatamente.`,
        okLabel: 'Copia il pasto',
      });
      if (!ok) return;
      if (isConsumed(day, slot, to)) {
        let availability = recipeAvailability(day, slot, to, source);
        if (!availability.ok && availability.missing?.length) {
          const corrected = await openStockShortageModal(availability.missing, {
            title: 'Riallinea la dispensa',
            message: 'Il pasto di destinazione e gia consumato: registra prima le scorte reali necessarie alla correzione storica.',
          });
          if (!corrected) { toast('Copia annullata: la dispensa non copre la correzione.', 'warn'); return; }
          availability = recipeAvailability(day, slot, to, source);
          if (!availability.ok) { toast(actionError({ code: 'stock', missing: availability.missing }), 'warn', true); return; }
        }
      }
      const id = copyMeal(day, slot, from, to);
      save();
      toast(id ? `Pasto copiato da ${esc(fromName)} a ${esc(toName)}: calorie, spesa e dispensa aggiornate.` : 'Copia non riuscita.', id ? 'ok' : 'warn');
      renderPlanner(container);
    },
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
      const recipe1 = mealRecipe(day1, slot1, person);
      const recipe2 = mealRecipe(day2, slot2, person);
      const historical = day1 < todayDayIndex() || day2 < todayDayIndex();
      const conflict1 = historical ? null : mealVarietyConflict(day1, slot1, person, recipe2, { dayIdx: day2, slot: slot2 });
      const conflict2 = historical ? null : mealVarietyConflict(day2, slot2, person, recipe1, { dayIdx: day1, slot: slot1 });
      if (conflict1 || conflict2) {
        const conflict = conflict1 || conflict2;
        toast(`Scambio bloccato dalla rotazione: ${esc(conflict.products.join(', '))} si ripeterebbe in due giorni consecutivi.`, 'warn');
        renderPlanner(container);
        return;
      }
      const result = swapMeals(day1, slot1, person, day2, slot2, person);
      if (!result.ok) { toast(actionError(result), 'warn'); renderPlanner(container); return; }
      save();
      toast(`Pasti scambiati: la lista della spesa si aggiorna di conseguenza.${repairText(result.repair)}`, 'ok');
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
      const failures = [];
      // Le kcal mangiate fuori valgono per il pasto che stai saltando, non per l'intera
      // giornata: se salti tutto il giorno le assegno solo al pasto da cui sei partito.
      for (const [s, p] of targets) {
        const out = (s === slot && p === person) ? res.outside : null;
        const result = skipMeal(day, s, p, res.reason, out);
        if (result.ok) n++;
        else failures.push(result);
      }
      if (!n) { toast(actionError(failures[0]), 'warn', true); renderPlanner(container); return; }
      save();
      const delta = Math.round((before - weekTotals(week).food) * 100) / 100;
      const outTxt = res.outside?.kcal > 0 ? ` Registrate ${res.outside.kcal} kcal mangiate fuori.` : '';
      const failureTxt = failures.length ? ` ${failures.length} non ancora confermabili per data o orario.` : '';
      const message = n === 1
        ? `Pasto saltato.${delta > 0 ? ` Lista della spesa: −${eur(delta)}.` : ' Gli ingredienti restano in dispensa.'}${outTxt}`
        : `${n} pasti saltati.${delta > 0 ? ` Lista della spesa: −${eur(delta)}.` : ' Gli ingredienti restano in dispensa.'}${outTxt}`;
      toast(message + failureTxt, failures.length ? 'warn' : 'ok');
      renderPlanner(container);
    },
    unskipMeal: (ds) => {
      const result = unskipMeal(+ds.day, ds.slot, ds.person);
      if (!result.ok) { toast(actionError(result), 'warn'); return; }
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

function openRenameModal(dayIdx, slot, person) {
  const r = mealRecipe(dayIdx, slot, person);
  if (!r) return Promise.resolve(undefined);
  const who = person === 'f' ? state.settings.profileF : state.settings.profileE;
  const current = mealDisplayName(dayIdx, slot, person);

  return new Promise((resolve) => {
    const m = openModal(`
      <h3>✎ Rinomina pasto</h3>
      <div class="modal-body">
        <p style="margin-top:0" class="faint">${esc(SLOT_LABELS[slot])} di ${esc(dayName(dayIdx).toLowerCase())} ${esc(fmtDayMonth(isoForDay(dayIdx)))} · <b>${esc(who)}</b></p>
        <div class="field">
          <label>Nome del pasto</label>
          <input id="mealRenameInput" value="${esc(current)}" maxlength="120">
        </div>
        <p class="faint">Cambia solo il nome di questo pasto: ingredienti, calorie, spesa e dispensa restano identici. Per creare una ricetta riutilizzabile usa “Personalizza ingredienti e quantità”.</p>
      </div>
      <div class="modal-actions">
        <button class="btn ghost" data-x="cancel">Annulla</button>
        <button class="btn" data-x="ok">Salva nome</button>
      </div>`);

    const input = m.querySelector('#mealRenameInput');
    input?.focus();
    input?.select();

    m.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-x]');
      if (!b) return;
      closeModal();
      if (b.dataset.x === 'cancel') { resolve(undefined); return; }
      resolve(input?.value?.trim() || '');
    });
  });
}

// --- personalizzazione della ricetta di un pasto -----------------------------
// Le quantità modificate qui sono quelle base della ricetta: se sul pasto sono attive
// kcal extra, la porzione in tavola resta riscalata di conseguenza.
function openRecipeEditor(dayIdx, slot, person, container) {
  const base = mealRecipe(dayIdx, slot, person);
  if (!base) return;
  const foodProducts = state.products.filter(p => p.kind !== 'household');
  const categories = [...new Set(foodProducts.map(p => p.category))].sort((a, b) => a.localeCompare(b));
  const recommendedQty = (p) => {
    if (!p) return 10;
    if (p.unit === 'pz') return 1;
    if (p.category === 'Frutta secca') return 30;
    if (p.category === 'Frutta') return 150;
    if (p.category === 'Verdura') return 100;
    if (/carne|pesce|proteine/i.test(p.category)) return 120;
    return p.unit === 'ml' ? 100 : 50;
  };
  const qtyStep = (p) => p?.unit === 'pz' ? 1 : (p?.category === 'Frutta secca' ? 5 : 10);
  const qtyOptions = (p, current) => {
    const step = qtyStep(p), rec = recommendedQty(p);
    return [...new Set([step, Math.max(step, Math.round(rec / 2 / step) * step), rec, Math.round(rec * 1.5 / step) * step, rec * 2, current])]
      .filter(q => q > 0).sort((a, b) => a - b);
  };
  const draft = {
    name: base.nameOverride || base.name,
    time: base.time || 15,
    ing: { ...base.ingredients },
    query: '', category: 'all', addPid: '', addQty: 30,
  };
  const scale = mealKcal(dayIdx, slot, person) / (recipeNutrition(base, 1).kcal || 1);
  const who = person === 'f' ? state.settings.profileF : state.settings.profileE;

  const body = () => {
    const nut = recipeNutrition({ ingredients: draft.ing }, 1);
    const query = draft.query.trim().toLocaleLowerCase('it');
    const options = foodProducts
      .filter(p => !draft.ing[p.id])
      .filter(p => draft.category === 'all' || p.category === draft.category)
      .filter(p => !query || `${p.name} ${p.category}`.toLocaleLowerCase('it').includes(query))
      .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
    if (!options.some(p => p.id === draft.addPid)) {
      draft.addPid = options[0]?.id || '';
      if (draft.addPid) draft.addQty = recommendedQty(options[0]);
    }
    const addProduct = foodProducts.find(p => p.id === draft.addPid);
    const addAfter = addProduct ? Math.max(0, (state.pantry[addProduct.id] || 0) - Math.round(draft.addQty * scale)) : 0;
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
            const served = Math.round(q * scale);
            const available = state.pantry[pid] || 0;
            const after = Math.max(0, available - served);
            const step = qtyStep(p);
            return `
            <div class="ed-row">
              <div style="flex:1 1 130px;min-width:0">
                <div style="font-weight:800;font-size:.84rem">${esc(p?.name || pid)}</div>
                <div class="faint">${hint ? esc(hint) : ''}${scale > 1.01 ? ` · in tavola ${fmtQty(served, p?.unit || '')}` : ''}</div>
                <div class="stock-preview ${after < served ? 'low' : ''}">Dispensa: <strong>${fmtQty(available, p?.unit || '')}</strong> → dopo il pasto <strong>${fmtQty(after, p?.unit || '')}</strong></div>
              </div>
              <div class="qty-stepper" style="max-width:190px">
                <button class="btn icon ghost" type="button" data-adjust="${pid}" data-delta="-${step}" aria-label="Riduci">−</button>
                <div class="input-suffix">
                  <input type="number" min="0" step="${step}" value="${q}" data-ing="${pid}"><span>${esc(p?.unit || '')}</span>
                </div>
                <button class="btn icon secondary" type="button" data-adjust="${pid}" data-delta="${step}" aria-label="Aumenta">+</button>
              </div>
              <button class="btn icon ghost" data-del="${pid}" title="Togli">✕</button>
            </div>`;
          }).join('') || '<div class="faint">Nessun ingrediente: aggiungine almeno uno.</div>'}
        </div>
        <hr class="sep">
        <div class="ingredient-toolbar">
          <div class="field"><label>Cerca alimento</label><input id="edSearch" type="search" placeholder="es. mandorle, pollo, verdura…" value="${esc(draft.query)}"></div>
          <div class="field"><label>Categoria</label><select id="edCategory">
            <option value="all">Tutte le categorie</option>
            ${categories.map(c => `<option value="${esc(c)}" ${c === draft.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}
          </select></div>
        </div>
        <div class="add-product-form" style="margin-top:10px">
          <div class="field"><label>Aggiungi ingrediente</label>
            <select id="edAdd">${options.length ? options.map(p => `<option value="${p.id}" ${p.id === draft.addPid ? 'selected' : ''}>${esc(p.category)} · ${esc(p.name)}</option>`).join('') : '<option value="">Nessun risultato</option>'}</select>
          </div>
          <div class="field" style="min-width:155px"><label>Quantità</label>
            <div class="qty-stepper">
              <button class="btn icon ghost" type="button" data-add-adjust="-${qtyStep(addProduct)}">−</button>
              <select id="edQty">${qtyOptions(addProduct, draft.addQty).map(q => `<option value="${q}" ${q === draft.addQty ? 'selected' : ''}>${fmtQty(q, addProduct?.unit || '')}</option>`).join('')}</select>
              <button class="btn icon secondary" type="button" data-add-adjust="${qtyStep(addProduct)}">+</button>
            </div>
            ${addProduct ? `<div class="stock-preview ${addAfter < draft.addQty ? 'low' : ''}">Dispensa: <strong>${fmtQty(state.pantry[addProduct.id] || 0, addProduct.unit)}</strong> → dopo <strong>${fmtQty(addAfter, addProduct.unit)}</strong></div>` : ''}
          </div>
          <button class="btn secondary" data-add="1" ${addProduct ? '' : 'disabled'}>Aggiungi</button>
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
  const syncControls = () => {
    const name = m.querySelector('#recName')?.value;
    if (name !== undefined) draft.name = name;
    const query = m.querySelector('#edSearch')?.value;
    if (query !== undefined) draft.query = query;
    const category = m.querySelector('#edCategory')?.value;
    if (category) draft.category = category;
    const addPid = m.querySelector('#edAdd')?.value;
    if (addPid) draft.addPid = addPid;
    const addQty = +m.querySelector('#edQty')?.value;
    if (addQty > 0) draft.addQty = addQty;
  };
  const rerender = () => {
    syncControls();
    m.querySelector('.modal').innerHTML = `<button class="modal-close" type="button" data-modal-close aria-label="Chiudi">×</button>${body()}`;
  };

  m.addEventListener('input', (ev) => {
    if (ev.target.id !== 'edSearch') return;
    draft.query = ev.target.value;
    rerender();
    const next = m.querySelector('#edSearch');
    next?.focus();
    next?.setSelectionRange(draft.query.length, draft.query.length);
  });
  m.addEventListener('change', (ev) => {
    const ing = ev.target.closest('[data-ing]');
    if (ing) {
      const v = Math.max(0, Math.round(+ing.value || 0));
      if (v <= 0) delete draft.ing[ing.dataset.ing]; else draft.ing[ing.dataset.ing] = v;
      rerender();
      return;
    }
    if (['edCategory', 'edAdd', 'edQty'].includes(ev.target.id)) rerender();
  });

  m.addEventListener('click', (ev) => {
    const del = ev.target.closest('[data-del]');
    if (del) { delete draft.ing[del.dataset.del]; rerender(); return; }
    const adjust = ev.target.closest('[data-adjust]');
    if (adjust) {
      const pid = adjust.dataset.adjust;
      const qty = Math.max(0, Math.round((draft.ing[pid] || 0) + +adjust.dataset.delta));
      if (qty) draft.ing[pid] = qty; else delete draft.ing[pid];
      rerender(); return;
    }
    const addAdjust = ev.target.closest('[data-add-adjust]');
    if (addAdjust) {
      syncControls();
      draft.addQty = Math.max(1, Math.round(draft.addQty + +addAdjust.dataset.addAdjust));
      rerender(); return;
    }
    if (ev.target.closest('[data-add]')) {
      syncControls();
      const pid = draft.addPid;
      const qty = Math.max(1, Math.round(draft.addQty || 0));
      if (pid) {
        const added = state.products.find(p => p.id === pid);
        if (draft.name === (base.nameOverride || base.name) && added) {
          draft.name = `${draft.name} + ${added.name}`;
          const nameInput = m.querySelector('#recName');
          if (nameInput) nameInput.value = draft.name;
        }
        draft.ing[pid] = (draft.ing[pid] || 0) + qty;
        rerender();
      }
      return;
    }
    const b = ev.target.closest('[data-x]');
    if (!b) return;
    if (b.dataset.x === 'cancel') { closeModal(); return; }
    syncControls();
    if (!Object.keys(draft.ing).length) { toast('Aggiungi almeno un ingrediente.', 'warn'); return; }
    const conflict = mealVarietyConflict(dayIdx, slot, person, { ingredients: draft.ing });
    if (conflict) {
      toast(`Rotazione protetta: ${esc(varietyText(conflict, dayIdx))}. Modifica l'ingrediente principale.`, 'warn');
      return;
    }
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
