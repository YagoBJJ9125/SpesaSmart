// Spiega perché un pasto è proposto: dieta, rotazione settimanale, kcal, allenamento.
import { state } from '../core/store.js';
import { mealNutrition } from './planner.js';
import { MEAL_SLOTS } from '../data/plan.js';
import { isSkipped } from './calc.js';

const TAG_NOTES = {
  'low-carb': 'coerente con la dieta low-carb di {E}',
  'legumi': 'i legumi aiutano il controllo del colesterolo e saziano con poche calorie',
  'fibra': 'ricco di fibre, utili per il colesterolo e la sazietà',
  'pesce': 'il pesce (soprattutto azzurro) è consigliato 2-3 volte a settimana per i grassi buoni',
  'omega3': 'fonte di omega-3, alleati contro il colesterolo',
  'forno': 'cottura al forno: poco olio aggiunto, grassi sotto controllo',
  'integrale': 'cereali integrali: indice glicemico più basso e più fibre',
  'proteine': 'buon apporto proteico, utile nei giorni di allenamento',
  'verdure': 'porzione di verdure: volume, fibre e micronutrienti con poche calorie',
  'uova': 'le uova nel piano restano entro le 3-4 settimanali consigliate per il colesterolo',
};

function personName(p) { return p === 'f' ? state.settings.profileF : state.settings.profileE; }

// Conta quante volte compaiono certi tag nella settimana (per la rotazione).
export function weekTagCounts(week) {
  const counts = {};
  for (let d = (week - 1) * 7; d < week * 7; d++) {
    for (const slot of MEAL_SLOTS) {
      for (const person of ['f', 'e']) {
        if (isSkipped(d, slot, person)) continue;   // un pasto saltato non conta nel bilancio settimanale
        const r = state.recipes[state.plan[d]?.meals?.[slot]?.[person]?.recipe];
        if (!r) continue;
        for (const t of r.tags || []) counts[t] = (counts[t] || 0) + 1;
      }
    }
  }
  return counts;
}

// Posizione del pasto nella settimana per un dato tag (es. "2° piatto di legumi della settimana").
// Conta solo i pasti della stessa persona: le linee guida citate sono pro capite.
function ordinalInWeek(dayIdx, slot, person, tag) {
  const week = Math.floor(dayIdx / 7) + 1;
  let n = 0;
  for (let d = (week - 1) * 7; d < week * 7; d++) {
    for (const s of MEAL_SLOTS) {
      const r = state.recipes[state.plan[d]?.meals?.[s]?.[person]?.recipe];
      if (!r || !(r.tags || []).includes(tag)) continue;
      n++;
      if (d === dayIdx && s === slot) return n;
    }
  }
  return 0;
}

const ORDINALI = ['', '1°', '2°', '3°', '4°', '5°', '6°', '7°', '8°', '9°', '10°'];

export function mealReasons(dayIdx, slot, person) {
  const r = state.recipes[state.plan[dayIdx]?.meals?.[slot]?.[person]?.recipe];
  if (!r) return [];
  const name = personName(person);
  const reasons = [];
  const tags = r.tags || [];

  // 1. aderenza alla dieta
  if (person === 'e') {
    if (tags.includes('low-carb')) reasons.push(`Pensato per ${name}: ${TAG_NOTES['low-carb'].replace('{E}', name)}.`);
    else reasons.push(`Porzione calibrata sul fabbisogno di ${name} (low-carb): carboidrati contenuti.`);
  } else {
    const chol = tags.find(t => ['legumi', 'fibra', 'pesce', 'omega3', 'integrale', 'verdure'].includes(t));
    if (chol) reasons.push(`Adatto alla dieta di ${name}: ${TAG_NOTES[chol].replace('{E}', name)}.`);
  }

  // 2. rotazione / linee guida
  for (const t of ['legumi', 'pesce', 'uova']) {
    if (tags.includes(t)) {
      const n = ordinalInWeek(dayIdx, slot, person, t);
      const label = t === 'legumi' ? 'piatto di legumi' : t === 'pesce' ? 'piatto di pesce' : 'piatto con uova';
      const guide = t === 'legumi' ? '2-4' : t === 'pesce' ? '2-3' : '3-4';
      reasons.push(`${ORDINALI[n] || n + '°'} ${label} della settimana (linee guida: ${guide} a settimana).`);
      break;
    }
  }

  // 3. apporto calorico nello slot (porzione effettiva, kcal extra incluse)
  const nut = mealNutrition(dayIdx, slot, person);
  const target = person === 'f' ? state.settings.targetKcalF : state.settings.targetKcalE;
  if (target > 0 && nut.kcal > 0) {
    const share = Math.round((nut.kcal / target) * 100);
    reasons.push(`Copre circa il ${share}% del fabbisogno giornaliero di ${name} (~${Math.round(nut.kcal)} kcal).`);
  }

  // 4. giorno di allenamento di Federico
  if (person === 'f' && state.plan[dayIdx]?.gymF) {
    reasons.push(`Giorno di allenamento di ${name}: pasto con proteine e carboidrati per il recupero.`);
  }

  // 5. costo indicativo
  if (nut.cost > 0) reasons.push(`Costo stimato degli ingredienti: €${nut.cost.toFixed(2).replace('.', ',')}.`);
  return reasons;
}

// Riepilogo dieta della settimana per la vista piano.
export function weekDietSummary(week) {
  const c = weekTagCounts(week);
  const rows = [
    { label: 'Piatti di legumi', value: c['legumi'] || 0, guide: '4-8 tot. (2-4 a testa)', ok: (c['legumi'] || 0) >= 4 },
    { label: 'Piatti di pesce', value: c['pesce'] || 0, guide: '4-6 tot. (2-3 a testa)', ok: (c['pesce'] || 0) >= 4 },
    { label: 'Piatti con uova', value: c['uova'] || 0, guide: '≤ 8 tot. (colesterolo)', ok: (c['uova'] || 0) <= 8 },
    { label: 'Piatti low-carb (E)', value: c['low-carb'] || 0, guide: 'quotidiano', ok: true },
  ];
  return rows;
}
