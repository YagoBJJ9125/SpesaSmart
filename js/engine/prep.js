// Segretario: preparazioni anticipate e agenda del giorno, coerenti con scorte e sostituzioni.
import { state, product } from '../core/store.js';
import { MEAL_SLOTS, SLOT_LABELS } from '../data/plan.js';
import {
  mealRecipe, mealIngredients, isoForDay, weekOfDay, weekCoverage,
  effectivePid, shoppingRows, todayDayIndex, foodSemanticId,
} from './planner.js';
import { isConsumed, isSkipped, isPending } from './calc.js';
import { SLOT_HOURS } from '../data/freezer.js';
import { materialLedger, materialStatus } from './freezer.js';
import { recipeInstructions } from './recipe-structure.js';

const PREP_HINTS = [
  {
    kind: 'soak', re: /ammoll/i, hours: 12,
    text: 'Metti in ammollo i legumi: servono almeno 12 ore.',
    prerequisites: new Set(['chickpeas', 'lentils', 'beans']),
  },
  {
    kind: 'marinate', re: /marina/i, hours: 4,
    text: 'Prepara la marinatura con qualche ora di anticipo.',
    prerequisites: new Set(['chicken', 'turkey', 'salmon', 'mackerel', 'sardines']),
  },
  {
    kind: 'rest', re: /riposare|riposo/i, hours: 2,
    text: 'Prevedi il tempo di riposo dell’impasto o della preparazione.',
    prerequisites: new Set(),
  },
];

function mealMoment(dayIdx, slot) {
  const d = new Date(isoForDay(dayIdx) + 'T00:00:00');
  d.setMinutes(Math.round((SLOT_HOURS[slot] ?? 12) * 60));
  return d;
}

function localISO(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function prepKey(dayIdx, slot, person, kind) { return `${dayIdx}:${slot}:${person}:${kind}`; }

function prepFingerprint({ dayIdx, slot, person, kind, recipeId, pid, required, dueAt }) {
  return [isoForDay(dayIdx), slot, person, kind, recipeId || '', pid || '', required, dueAt.toISOString()].join('|');
}

function isPrepDone(key, fingerprint) {
  const rec = state.prepDone?.[key];
  if (!rec) return false;
  if (typeof rec === 'string') {
    state.prepDone[key] = { at: rec, fingerprint, legacy: true };
    return true;
  }
  return typeof rec === 'object' && rec.fingerprint === fingerprint;
}

function prerequisiteFor(hint, dayIdx, slot, person, ledgerMeal) {
  if (!hint.prerequisites.size) return null;
  const week = weekOfDay(dayIdx);
  const selected = {};
  for (const [originalPid, qty] of Object.entries(mealIngredients(dayIdx, slot, person))) {
    const pid = effectivePid(originalPid, week);
    const semantic = foodSemanticId(pid) || foodSemanticId(originalPid);
    if (!semantic || !hint.prerequisites.has(semantic)) continue;
    selected[pid] = (selected[pid] || 0) + Math.max(0, Math.round(qty));
  }
  let best = null;
  for (const [pid, required] of Object.entries(selected)) {
    const mealItem = ledgerMeal?.items?.[pid] || { allocated: 0 };
    const allocated = Math.min(required, Math.max(0, Math.round(mealItem.allocated || 0)));
    const candidate = { pid, required, allocated, missing: Math.max(0, required - allocated) };
    if (!best || candidate.required > best.required) best = candidate;
  }
  return best;
}

export function prepTasks(fromDayIdx, horizonDays = 2, now = new Date()) {
  const tasks = [];
  const last = Math.min(27, fromDayIdx + horizonDays);
  const ledger = materialLedger(fromDayIdx, horizonDays, now);
  for (let dayIdx = fromDayIdx; dayIdx <= last; dayIdx++) {
    for (const slot of MEAL_SLOTS) {
      for (const person of ['f', 'e']) {
        if (!isPending(dayIdx, slot, person)) continue;
        if (state.plan[dayIdx]?.meals?.[slot]?.[person]?.stockBlocked) continue;
        const recipe = mealRecipe(dayIdx, slot, person);
        if (!recipe) continue;
        const instructions = recipeInstructions(recipe).join(' ');
        const eatAt = mealMoment(dayIdx, slot);
        if (eatAt <= now) continue;
        const ledgerMeal = ledger.meals[`${dayIdx}:${slot}:${person}`];
        for (const hint of PREP_HINTS) {
          if (!hint.re.test(instructions)) continue;
          const dueAt = new Date(eatAt.getTime() - hint.hours * 3600000);
          const key = prepKey(dayIdx, slot, person, hint.kind);
          const prerequisite = prerequisiteFor(hint, dayIdx, slot, person, ledgerMeal);
          const pid = prerequisite?.pid || null;
          const required = prerequisite?.required || 0;
          const allocated = prerequisite?.allocated || 0;
          const missing = prerequisite?.missing || 0;
          const p = pid ? product(pid) : null;
          const shoppingRow = pid ? shoppingRows(weekOfDay(dayIdx)).find(row => row.pid === pid) || null : null;
          const recipeId = state.plan[dayIdx]?.meals?.[slot]?.[person]?.recipe || null;
          const fingerprint = prepFingerprint({
            dayIdx, slot, person, kind: hint.kind, recipeId, pid, required, dueAt,
          });
          const unresolvedPrerequisite = hint.prerequisites.size > 0 && !prerequisite;
          const task = {
            key, fingerprint, kind: hint.kind, dayIdx, slot, person, recipe, recipeId,
            text: hint.text, hours: hint.hours, eatAt, dueAt,
            dueISO: localISO(dueAt), overdue: dueAt <= now,
            dueToday: localISO(dueAt) === localISO(now),
            pid, name: p?.name || pid || (unresolvedPrerequisite ? 'Ingrediente principale non riconosciuto' : ''), unit: p?.unit || '',
            required, allocated, missing,
            status: unresolvedPrerequisite ? 'unavailable' : materialStatus(required, allocated, shoppingRow),
            shoppingStatus: shoppingRow?.status || null,
          };
          task.done = isPrepDone(key, fingerprint);
          tasks.push(task);
          break;
        }
      }
    }
  }
  return tasks.sort((a, b) => a.dueAt - b.dueAt);
}

export function markPrepDone(key, fingerprint = null, now = new Date(), fromDayIdx = todayDayIndex()) {
  const targetDay = Math.max(0, +(String(key).split(':')[0]) || 0);
  const firstDay = Math.max(0, Math.min(targetDay, +fromDayIdx));
  const horizon = Math.max(2, targetDay - firstDay);
  const task = prepTasks(firstDay, horizon, now)
    .find(t => t.key === key && (!fingerprint || t.fingerprint === fingerprint));
  if (!task) return { ok: false, code: 'obsolete', reason: 'Questa preparazione non appartiene più al piano corrente.' };
  if (task.done) return { ok: true, already: true, task };
  if (task.status !== 'actionable') {
    return {
      ok: false, code: 'stock', reason: 'Manca il prodotto principale necessario per questa preparazione.', task,
      missing: task.pid ? [{
        pid: task.pid, name: task.name, unit: task.unit,
        need: task.required, have: task.allocated, missing: task.missing,
      }] : [],
    };
  }
  if (!state.prepDone) state.prepDone = {};
  state.prepDone[key] = { at: now.toISOString(), fingerprint: task.fingerprint };
  return { ok: true, task };
}

export function undoPrepDone(key, fingerprint = null) {
  const rec = state.prepDone?.[key];
  if (!rec) return { ok: false, code: 'not-done', reason: 'La preparazione non risulta completata.' };
  if (fingerprint && typeof rec === 'object' && rec.fingerprint !== fingerprint) {
    return { ok: false, code: 'obsolete', reason: 'Il piano è cambiato: questa registrazione non corrisponde più al pasto mostrato.' };
  }
  delete state.prepDone[key];
  return { ok: true };
}

export function prepAgenda(dayIdx, now = new Date()) {
  const all = prepTasks(dayIdx, 2, now);
  const actionable = all.filter(t => !t.done && t.status === 'actionable');
  return {
    overdue: actionable.filter(t => t.overdue),
    today: actionable.filter(t => !t.overdue && t.dueToday),
    soon: actionable.filter(t => !t.overdue && !t.dueToday),
    done: all.filter(t => t.done),
    blocked: all.filter(t => !t.done && t.status !== 'actionable'),
    all,
  };
}

export function prepReminders(dayIdx) {
  return prepTasks(dayIdx, 2)
    .filter(t => t.dayIdx === dayIdx + 1 && t.status === 'actionable')
    .map(t => ({ recipe: t.recipe.name, slot: SLOT_LABELS[t.slot], person: t.person, text: t.text }));
}

// Agenda di oggi: pasti da consumare/segnare, con avviso se mancano ingredienti.
export function todayAgenda(dayIdx) {
  const week = weekOfDay(dayIdx);
  const { coverage } = weekCoverage(week);
  const out = [];
  for (const slot of MEAL_SLOTS) {
    for (const person of ['f', 'e']) {
      const r = mealRecipe(dayIdx, slot, person);
      if (!r) continue;
      const key = `${dayIdx}:${slot}:${person}`;
      out.push({
        slot, slotLabel: SLOT_LABELS[slot], person, recipe: r,
        done: isConsumed(dayIdx, slot, person),
        skipped: isSkipped(dayIdx, slot, person),
        missing: coverage[key]?.missing || [],
      });
    }
  }
  return out;
}

export function nextShopHint() {
  return { label: 'Consulta la sezione Spesa settimanale per la lista aggiornata al giorno corrente.' };
}
