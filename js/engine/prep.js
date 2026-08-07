// Segretario: promemoria di preparazione (ammollo, marinatura, scongelamento) e agenda del giorno.
import { state } from '../core/store.js';
import { MEAL_SLOTS, SLOT_LABELS } from '../data/plan.js';
import { mealRecipe, mealIngredients, isoForDay, weekOfDay } from './planner.js';
import { weekCoverage } from './planner.js';
import { isConsumed, isSkipped, isPending } from './calc.js';
import { addDays, todayISO } from '../core/dom.js';

const PREP_HINTS = [
  { re: /ammoll/i, text: 'Metti in ammollo i legumi la sera prima (8-12 ore).' },
  { re: /marina/i, text: 'Marina la carne o il pesce qualche ora prima di cucinare.' },
  { re: /scongel/i, text: 'Sposta il surgelato in frigo la sera prima per farlo scongelare.' },
  { re: /riposare|riposo/i, text: 'Prevedi tempo di riposo per l\'impasto/marinatura.' },
];

// Promemoria per la sera del giorno dayIdx, riferiti ai pasti del giorno dayIdx+1.
export function prepReminders(dayIdx) {
  const nextDay = dayIdx + 1;
  if (!state.plan[nextDay]) return [];
  const out = [];
  for (const slot of MEAL_SLOTS) {
    for (const person of ['f', 'e']) {
      if (!isPending(nextDay, slot, person)) continue;   // niente preparativi per pasti saltati o già fatti
      const r = mealRecipe(nextDay, slot, person);
      if (!r) continue;
      const text = (r.instructions || []).join(' ');
      for (const hint of PREP_HINTS) {
        if (hint.re.test(text)) {
          out.push({ recipe: r.name, slot: SLOT_LABELS[slot], person, text: hint.text });
          break;
        }
      }
    }
  }
  return out;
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
