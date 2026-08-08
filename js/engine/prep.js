// Segretario: promemoria di preparazione (ammollo, marinatura, scongelamento) e agenda del giorno.
import { state } from '../core/store.js';
import { MEAL_SLOTS, SLOT_LABELS } from '../data/plan.js';
import { mealRecipe, isoForDay, weekOfDay } from './planner.js';
import { weekCoverage } from './planner.js';
import { isConsumed, isSkipped, isPending } from './calc.js';
import { SLOT_HOURS } from '../data/freezer.js';

const PREP_HINTS = [
  { kind: 'soak', re: /ammoll/i, hours: 12, text: 'Metti in ammollo i legumi: servono almeno 12 ore.' },
  { kind: 'marinate', re: /marina/i, hours: 4, text: 'Prepara la marinatura con qualche ora di anticipo.' },
  { kind: 'rest', re: /riposare|riposo/i, hours: 2, text: 'Prevedi il tempo di riposo dell’impasto o della preparazione.' },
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
export function markPrepDone(key) {
  if (!state.prepDone) state.prepDone = {};
  state.prepDone[key] = new Date().toISOString();
}
export function undoPrepDone(key) { if (state.prepDone) delete state.prepDone[key]; }

export function prepTasks(fromDayIdx, horizonDays = 2, now = new Date()) {
  const tasks = [];
  const last = Math.min(27, fromDayIdx + horizonDays);
  for (let dayIdx = fromDayIdx; dayIdx <= last; dayIdx++) {
    for (const slot of MEAL_SLOTS) {
      for (const person of ['f', 'e']) {
        if (!isPending(dayIdx, slot, person)) continue;
        const recipe = mealRecipe(dayIdx, slot, person);
        if (!recipe) continue;
        const text = (recipe.instructionsOverride || recipe.instructions || []).join(' ');
        const eatAt = mealMoment(dayIdx, slot);
        if (eatAt <= now) continue;
        for (const hint of PREP_HINTS) {
          if (!hint.re.test(text)) continue;
          const dueAt = new Date(eatAt.getTime() - hint.hours * 3600000);
          const key = prepKey(dayIdx, slot, person, hint.kind);
          tasks.push({
            key, kind: hint.kind, dayIdx, slot, person, recipe,
            text: hint.text, hours: hint.hours, eatAt, dueAt,
            dueISO: localISO(dueAt), overdue: dueAt <= now,
            dueToday: localISO(dueAt) === localISO(now),
            done: !!state.prepDone?.[key],
          });
          break;
        }
      }
    }
  }
  return tasks.sort((a, b) => a.dueAt - b.dueAt);
}

export function prepAgenda(dayIdx, now = new Date()) {
  const all = prepTasks(dayIdx, 2, now);
  return {
    overdue: all.filter(t => !t.done && t.overdue),
    today: all.filter(t => !t.done && !t.overdue && t.dueToday),
    soon: all.filter(t => !t.done && !t.overdue && !t.dueToday),
    done: all.filter(t => t.done),
  };
}

// Promemoria per la sera del giorno dayIdx, riferiti ai pasti del giorno dayIdx+1.
export function prepReminders(dayIdx) {
  return prepTasks(dayIdx, 2)
    .filter(t => t.dayIdx === dayIdx + 1)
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

// Prossimo giorno di spesa: euristica = giorno con più righe "todo" più vicino, altrimenti weekend.
export function nextShopHint() {
  return { label: 'Consulta la sezione Spesa settimanale per la lista aggiornata al giorno corrente.' };
}
