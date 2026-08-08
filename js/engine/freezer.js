// Motore congelatore: genera solo azioni sostenute dalle scorte reali.
import { state, product } from '../core/store.js';
import { FREEZER_ITEMS, SLOT_HOURS } from '../data/freezer.js';
import { SLOT_LABELS, MEAL_SLOTS } from '../data/plan.js';
import {
  mealRecipe, mealIngredients, isoForDay, weekOfDay, dayName,
  effectivePid, shoppingRows, todayDayIndex, foodSemanticId,
} from './planner.js';
import { isPending } from './calc.js';

export { FREEZER_ITEMS };

export function freezerDef(pid) {
  return FREEZER_ITEMS.find(f => f.pid === pid)
    || FREEZER_ITEMS.find(f => f.pid === foodSemanticId(pid))
    || null;
}

// È una preferenza di conservazione, non la prova che quella quantità sia davvero
// nel congelatore. La vista usa quindi un testo prudente per i valori predefiniti.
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

export function freezerCandidates() {
  return state.products
    .filter(p => !p.archived && freezerDef(p.id))
    .map(p => ({ ...freezerDef(p.id), pid: p.id, p, on: isFrozen(p.id) }));
}

function mealMoment(dayIdx, slot) {
  const h = SLOT_HOURS[slot] ?? 12;
  const d = new Date(isoForDay(dayIdx) + 'T00:00:00');
  d.setMinutes(Math.round(h * 60));
  return d;
}

function sameDay(a, b) { return a.toDateString() === b.toDateString(); }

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

export function isThawDone(dayIdx, pid, fingerprint = null) {
  const rec = state.thawDone?.[thawKey(dayIdx, pid)];
  if (!rec) return false;
  if (!fingerprint) return true;
  if (typeof rec === 'string') {
    state.thawDone[thawKey(dayIdx, pid)] = { at: rec, fingerprint, legacy: true };
    return true;
  }
  return typeof rec === 'object' && rec.fingerprint === fingerprint;
}

// Stato materiale condiviso da scongelamenti e preparazioni.
export function materialStatus(required, allocated, shoppingRow = null) {
  const need = Math.max(0, Math.round(+required || 0));
  const have = Math.max(0, Math.min(need, Math.round(+allocated || 0)));
  if (need === 0 || have >= need) return 'actionable';
  if (have > 0) return 'partial';
  return shoppingRow && (shoppingRow.missing > 0 || shoppingRow.status === 'todo') ? 'to-buy' : 'unavailable';
}

// Assegna ogni quantità al primo pasto futuro che la usa. Tutte le chiavi sono
// già risolte tramite effectivePid, perciò sostituzioni, spesa e Segretario parlano
// dello stesso prodotto.
export function materialLedger(fromDayIdx, horizonDays = 3, now = new Date()) {
  const meals = {};
  const remaining = {};
  const lastDay = Math.min(27, fromDayIdx + horizonDays);
  for (let dayIdx = fromDayIdx; dayIdx <= lastDay; dayIdx++) {
    for (const slot of MEAL_SLOTS) {
      const eatAt = mealMoment(dayIdx, slot);
      if (eatAt < now) continue;
      for (const person of ['f', 'e']) {
        if (!isPending(dayIdx, slot, person)) continue;
        if (state.plan[dayIdx]?.meals?.[slot]?.[person]?.stockBlocked) continue;
        const required = {};
        for (const [originalPid, qty] of Object.entries(mealIngredients(dayIdx, slot, person))) {
          const pid = effectivePid(originalPid, weekOfDay(dayIdx));
          required[pid] = (required[pid] || 0) + Math.max(0, Math.round(qty));
        }
        const items = {};
        for (const [pid, qty] of Object.entries(required)) {
          if (remaining[pid] === undefined) remaining[pid] = Math.max(0, Math.round(state.pantry[pid] || 0));
          const allocated = Math.min(qty, remaining[pid]);
          remaining[pid] -= allocated;
          items[pid] = { required: qty, allocated, missing: qty - allocated };
        }
        meals[`${dayIdx}:${slot}:${person}`] = { dayIdx, slot, person, eatAt, items };
      }
    }
  }
  return { meals, remaining, fromDayIdx, lastDay };
}

function latestPurchase(pid) {
  const entries = (state.purchaseLog || []).filter(x => x.pid === pid && x.qty > 0);
  return entries.length ? entries[entries.length - 1] : null;
}

function taskFingerprint({ dateISO, pid, required, moveAt, recipeIds, mealRefs }) {
  return [dateISO, pid, required, moveAt.toISOString(), [...recipeIds].sort().join(','), [...mealRefs].sort().join(',')].join('|');
}

// Un prodotto usato più volte nello stesso giorno diventa un solo promemoria,
// ma conserva ricette e pasti nel fingerprint per riaprirsi se il piano cambia.
export function thawTasks(fromDayIdx, horizonDays = 3, now = new Date()) {
  const tasks = [];
  const lastDay = Math.min(27, fromDayIdx + horizonDays);
  const ledger = materialLedger(fromDayIdx, horizonDays, now);
  for (let dayIdx = fromDayIdx; dayIdx <= lastDay; dayIdx++) {
    const aggregate = {};
    for (const slot of MEAL_SLOTS) {
      const eatAt = mealMoment(dayIdx, slot);
      if (eatAt < now) continue;
      for (const person of ['f', 'e']) {
        if (!isPending(dayIdx, slot, person)) continue;
        const recipe = mealRecipe(dayIdx, slot, person);
        const meal = ledger.meals[`${dayIdx}:${slot}:${person}`];
        if (!recipe || !meal) continue;
        for (const [pid, item] of Object.entries(meal.items)) {
          if (!isFrozen(pid)) continue;
          if (!aggregate[pid]) aggregate[pid] = {
            required: 0, allocated: 0, slots: [], recipes: [], recipeIds: new Set(), mealRefs: new Set(), eatAt,
          };
          const info = aggregate[pid];
          info.required += item.required;
          info.allocated += item.allocated;
          if (eatAt < info.eatAt) info.eatAt = eatAt;
          if (!info.slots.includes(slot)) info.slots.push(slot);
          const recipeName = recipe.nameOverride || recipe.name;
          if (!info.recipes.includes(recipeName)) info.recipes.push(recipeName);
          const recipeId = state.plan[dayIdx]?.meals?.[slot]?.[person]?.recipe;
          if (recipeId) info.recipeIds.add(recipeId);
          info.mealRefs.add(`${slot}:${person}`);
        }
      }
    }

    for (const [pid, info] of Object.entries(aggregate)) {
      const p = product(pid);
      const def = freezerDef(pid);
      if (!p || !def) continue;
      const moveAt = new Date(info.eatAt.getTime() - def.thawHours * 3600000);
      const required = Math.round(info.required);
      const allocated = Math.round(info.allocated);
      const missing = Math.max(0, required - allocated);
      const shoppingRow = shoppingRows(weekOfDay(dayIdx)).find(row => row.pid === pid) || null;
      const dateISO = isoForDay(dayIdx);
      const fingerprint = taskFingerprint({
        dateISO, pid, required, moveAt, recipeIds: info.recipeIds, mealRefs: info.mealRefs,
      });
      const purchase = latestPurchase(pid);
      const task = {
        key: thawKey(dayIdx, pid), fingerprint,
        pid, name: p.name, unit: p.unit,
        qty: required, required, allocated, missing,
        available: Math.round(state.pantry[pid] || 0),
        status: materialStatus(required, allocated, shoppingRow),
        shoppingStatus: shoppingRow?.status || null,
        dayIdx, dateISO, dayLabel: dayName(dayIdx),
        slots: info.slots,
        slotLabel: info.slots.map(s => SLOT_LABELS[s].toLowerCase()).join(' e '),
        recipes: info.recipes,
        recipeIds: [...info.recipeIds],
        thawHours: def.thawHours,
        cookFromFrozen: !!def.cookFromFrozen,
        frozenAssumed: state.freezer?.[pid] === undefined,
        tip: def.tip,
        eatAt: info.eatAt, moveAt, moveAtISO: localISO(moveAt),
        moveWhen: momentLabel(moveAt),
        moveToday: sameDay(moveAt, now),
        overdue: moveAt <= now,
        dueWithin24h: moveAt.getTime() - now.getTime() <= 24 * 3600000,
        boughtAt: purchase?.at || null,
      };
      task.done = isThawDone(dayIdx, pid, fingerprint);
      tasks.push(task);
    }
  }
  return tasks.sort((a, b) => a.moveAt - b.moveAt);
}

export function markThawDone(dayIdx, pid, fingerprint = null, now = new Date(), fromDayIdx = todayDayIndex()) {
  const firstDay = Math.max(0, Math.min(+dayIdx, +fromDayIdx));
  const horizon = Math.max(3, +dayIdx - firstDay);
  const task = thawTasks(firstDay, horizon, now)
    .find(t => t.dayIdx === +dayIdx && t.pid === pid && (!fingerprint || t.fingerprint === fingerprint));
  if (!task) return { ok: false, code: 'obsolete', reason: 'Questa attività non appartiene più al piano corrente.' };
  if (task.done) return { ok: true, already: true, task };
  if (task.status !== 'actionable') {
    return {
      ok: false, code: 'stock', reason: 'Non c\'è abbastanza prodotto disponibile per completare questa attività.', task,
      missing: [{ pid, name: task.name, unit: task.unit, need: task.required, have: task.allocated, missing: task.missing }],
    };
  }
  if (!state.thawDone) state.thawDone = {};
  state.thawDone[task.key] = { at: now.toISOString(), fingerprint: task.fingerprint, qty: task.required };
  return { ok: true, task };
}

export function undoThawDone(dayIdx, pid, fingerprint = null) {
  const key = thawKey(dayIdx, pid);
  const rec = state.thawDone?.[key];
  if (!rec) return { ok: false, code: 'not-done', reason: 'Lo scongelamento non risulta completato.' };
  if (fingerprint && typeof rec === 'object' && rec.fingerprint !== fingerprint) {
    return { ok: false, code: 'obsolete', reason: 'Il piano è cambiato: questa registrazione non corrisponde più al pasto mostrato.' };
  }
  delete state.thawDone[key];
  return { ok: true };
}

export function thawAgenda(fromDayIdx, now = new Date()) {
  const all = thawTasks(fromDayIdx, 3, now);
  const thaw = all.filter(t => !t.cookFromFrozen && t.thawHours > 0);
  const actionable = thaw.filter(t => !t.done && t.status === 'actionable');
  const blocked = all.filter(t => !t.done && t.status !== 'actionable');
  return {
    now: actionable.filter(t => t.overdue),
    today: actionable.filter(t => !t.overdue && t.moveToday),
    soon: actionable.filter(t => !t.overdue && !t.moveToday),
    done: thaw.filter(t => t.done),
    noThaw: all.filter(t => !t.done && t.status === 'actionable' && t.cookFromFrozen && t.dayIdx <= fromDayIdx + 1),
    blocked,
    missing: blocked,
    all,
  };
}
