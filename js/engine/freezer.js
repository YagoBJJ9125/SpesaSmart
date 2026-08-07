// Motore congelatore: capisce quali alimenti dei prossimi pasti tieni surgelati
// e quando vanno spostati in frigo per essere pronti in tempo.
import { state, product } from '../core/store.js';
import { FREEZER_ITEMS, SLOT_HOURS } from '../data/freezer.js';
import { SLOT_LABELS, MEAL_SLOTS } from '../data/plan.js';
import { mealRecipe, mealIngredients, isoForDay, weekOfDay, shoppingTrip, dayName } from './planner.js';
import { isConsumed } from './calc.js';

export { FREEZER_ITEMS };

export function freezerDef(pid) { return FREEZER_ITEMS.find(f => f.pid === pid) || null; }

// Tieni questo prodotto in congelatore? La scelta manuale vince sul valore di default.
export function isFrozen(pid) {
  const def = freezerDef(pid);
  if (!def) return false;
  const override = state.freezer?.[pid];
  return override === undefined ? !!def.defaultOn : !!override;
}

export function setFrozen(pid, on) {
  if (!freezerDef(pid)) return;
  if (!state.freezer) state.freezer = {};
  state.freezer[pid] = !!on;
}

// Elenco per la schermata impostazioni: solo prodotti effettivamente a catalogo.
export function freezerCandidates() {
  return FREEZER_ITEMS
    .map(def => ({ ...def, p: product(def.pid), on: isFrozen(def.pid) }))
    .filter(x => x.p);
}

function mealMoment(dayIdx, slot) {
  const h = SLOT_HOURS[slot] ?? 12;
  const d = new Date(isoForDay(dayIdx) + 'T00:00:00');
  d.setMinutes(Math.round(h * 60));
  return d;
}

function sameDay(a, b) { return a.toDateString() === b.toDateString(); }

// ISO locale: toISOString() userebbe UTC e sposterebbe il giorno la sera.
function localISO(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function momentLabel(d) {
  const h = d.getHours();
  if (h < 11) return 'in mattinata';
  if (h < 15) return 'entro l\'ora di pranzo';
  if (h < 19) return 'nel pomeriggio';
  return 'in serata';
}

export function thawKey(dayIdx, pid) { return `${dayIdx}:${pid}`; }
export function isThawDone(dayIdx, pid) { return !!state.thawDone?.[thawKey(dayIdx, pid)]; }
export function markThawDone(dayIdx, pid) {
  if (!state.thawDone) state.thawDone = {};
  state.thawDone[thawKey(dayIdx, pid)] = new Date().toISOString();
}
export function undoThawDone(dayIdx, pid) {
  if (state.thawDone) delete state.thawDone[thawKey(dayIdx, pid)];
}

// Attività di scongelamento per i pasti dei prossimi `horizonDays` giorni a partire da fromDayIdx.
// Un alimento usato più volte nello stesso giorno (e dai due profili) diventa un promemoria solo:
// dal congelatore lo tiri fuori una volta, nella quantità totale della giornata, in tempo per il
// primo pasto che lo prevede.
export function thawTasks(fromDayIdx, horizonDays = 3, now = new Date()) {
  const tasks = [];
  const lastDay = Math.min(27, fromDayIdx + horizonDays);
  for (let d = fromDayIdx; d <= lastDay; d++) {
    const agg = {};
    for (const slot of MEAL_SLOTS) {
      const eatAt = mealMoment(d, slot);
      if (eatAt < now) continue;                       // pasto già passato
      for (const person of ['f', 'e']) {
        if (isConsumed(d, slot, person)) continue;
        const r = mealRecipe(d, slot, person);
        if (!r) continue;
        for (const [pid, q] of Object.entries(mealIngredients(d, slot, person))) {
          if (!isFrozen(pid)) continue;
          if (!agg[pid]) agg[pid] = { qty: 0, slots: [], recipes: [], eatAt };
          agg[pid].qty += q;
          if (eatAt < agg[pid].eatAt) agg[pid].eatAt = eatAt;
          if (!agg[pid].slots.includes(slot)) agg[pid].slots.push(slot);
          const rn = r.nameOverride || r.name;
          if (!agg[pid].recipes.includes(rn)) agg[pid].recipes.push(rn);
        }
      }
    }
    for (const [pid, info] of Object.entries(agg)) {
      const p = product(pid);
      const def = freezerDef(pid);
      if (!p || !def) continue;
      const moveAt = new Date(info.eatAt.getTime() - def.thawHours * 3600000);
      const trip = shoppingTrip(weekOfDay(d));
      tasks.push({
        key: thawKey(d, pid),
        pid, name: p.name, unit: p.unit,
        qty: Math.round(info.qty),
        available: Math.round(state.pantry[pid] || 0),
        dayIdx: d, dateISO: isoForDay(d), dayLabel: dayName(d),
        slots: info.slots,
        slotLabel: info.slots.map(s => SLOT_LABELS[s].toLowerCase()).join(' e '),
        recipes: info.recipes,
        thawHours: def.thawHours,
        cookFromFrozen: !!def.cookFromFrozen,
        tip: def.tip,
        eatAt: info.eatAt, moveAt, moveAtISO: localISO(moveAt),
        moveWhen: momentLabel(moveAt),
        moveToday: sameDay(moveAt, now),
        overdue: moveAt <= now,
        dueWithin24h: moveAt.getTime() - now.getTime() <= 24 * 3600000,
        done: isThawDone(d, pid),
        boughtAt: trip.confirmed ? trip.date : null,
      });
    }
  }
  tasks.sort((a, b) => a.moveAt - b.moveAt);
  return tasks;
}

// Le attività raggruppate come le mostra il Segretario.
export function thawAgenda(fromDayIdx, now = new Date()) {
  const all = thawTasks(fromDayIdx, 3, now);
  const thaw = all.filter(t => !t.cookFromFrozen && t.thawHours > 0);
  return {
    now: thaw.filter(t => !t.done && t.overdue),
    today: thaw.filter(t => !t.done && !t.overdue && t.moveToday),
    soon: thaw.filter(t => !t.done && !t.overdue && !t.moveToday),
    done: thaw.filter(t => t.done),
    // Surgelati che non richiedono scongelamento: promemoria leggero per i pasti di oggi e domani.
    noThaw: all.filter(t => t.cookFromFrozen && t.dayIdx <= fromDayIdx + 1),
    missing: thaw.filter(t => t.available < t.qty),
  };
}
