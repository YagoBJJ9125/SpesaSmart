// Calcoli nutrizionali e di costo, puri (nessun accesso al DOM).
import { state, product } from '../core/store.js';
import { recipeIngredientTotals } from './recipe-structure.js';

export function recipeNutrition(recipe, scale = 1) {
  const out = { kcal: 0, protein: 0, carbs: 0, fiber: 0, satFat: 0, cost: 0 };
  for (const [pid, qty0] of Object.entries(recipeIngredientTotals(recipe))) {
    const p = product(pid);
    if (!p) continue;
    const qty = qty0 * scale;
    const basis = p.nutritionBasis === 'piece' ? qty : qty / 100;
    if (p.nutrition) {
      out.kcal += p.nutrition.kcal * basis;
      out.protein += p.nutrition.protein * basis;
      out.carbs += p.nutrition.carbs * basis;
      out.fiber += p.nutrition.fiber * basis;
      out.satFat += p.nutrition.satFat * basis;
    }
    if (p.packQty > 0 && p.price > 0) out.cost += (qty / p.packQty) * p.price;
  }
  for (const k of Object.keys(out)) out[k] = Math.round(out[k] * 10) / 10;
  return out;
}

// Fattore di scala delle porzioni per uno slot: distribuisce le kcal extra impostate.
export function slotScale(person, slot, baseKcal) {
  const extra = person === 'f' ? state.settings.extraKcalF : state.settings.extraKcalE;
  const targetSlot = person === 'f' ? state.settings.extraSlotF : state.settings.extraSlotE;
  if (!extra || extra <= 0 || slot !== targetSlot || !baseKcal) return 1;
  return Math.min(2.5, (baseKcal + extra) / baseKcal);
}

export function mealKey(dayIdx, slot, person) { return `${dayIdx}:${slot}:${person}`; }

export function isConsumed(dayIdx, slot, person) {
  return !!state.mealConsumption[mealKey(dayIdx, slot, person)];
}

// Pasto saltato: non lo mangi a casa, quindi non consuma dispensa e non entra nella spesa.
export function isSkipped(dayIdx, slot, person) {
  return !!state.mealSkips?.[mealKey(dayIdx, slot, person)];
}

// Pasto ancora "in gioco": né consumato né saltato. È l'unico che genera fabbisogno.
export function isPending(dayIdx, slot, person) {
  return !isConsumed(dayIdx, slot, person) && !isSkipped(dayIdx, slot, person);
}
