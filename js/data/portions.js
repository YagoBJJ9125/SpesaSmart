// Da grammi a pezzi: equivalenze indicative per non dover pesare tutto.
// `avg` è il peso medio della porzione "standard"; `alt` è una misura alternativa
// (pezzo piccolo, cucchiaio, scatoletta…) mostrata come seconda lettura.
export const PIECE_HINTS = {
  // Verdura
  potatoes:   { one: 'patata media', many: 'patate medie', avg: 150, alt: { one: 'patata piccola', many: 'patate piccole', avg: 80 } },
  zucchini:   { one: 'zucchina media', many: 'zucchine medie', avg: 200, alt: { one: 'zucchina piccola', many: 'zucchine piccole', avg: 120 } },
  carrot:     { one: 'carota media', many: 'carote medie', avg: 70 },
  cucumber:   { one: 'cetriolo', many: 'cetrioli', avg: 300 },
  peppers:    { one: 'peperone', many: 'peperoni', avg: 160 },
  tomato:     { one: 'pomodoro medio', many: 'pomodori medi', avg: 120, alt: { one: 'pomodorino', many: 'pomodorini', avg: 15 } },
  eggplant:   { one: 'melanzana', many: 'melanzane', avg: 250 },
  cauliflower:{ one: 'cimetta', many: 'cimette', avg: 40, alt: { one: 'cavolfiore intero', many: 'cavolfiori interi', avg: 800 } },
  broccoli:   { one: 'cimetta', many: 'cimette', avg: 40 },
  spinach:    { one: 'cubetto surgelato', many: 'cubetti surgelati', avg: 30, alt: { one: 'manciata da fresco', many: 'manciate da fresco', avg: 40 } },
  salad:      { one: 'manciata', many: 'manciate', avg: 40, alt: { one: 'cespo', many: 'cespi', avg: 200 } },
  onion:      { one: 'cipolla media', many: 'cipolle medie', avg: 110 },
  garlic:     { one: 'spicchio', many: 'spicchi', avg: 5 },

  // Frutta
  apple:      { one: 'mela media', many: 'mele medie', avg: 150 },
  banana:     { one: 'banana media', many: 'banane medie', avg: 120 },
  fruit:      { one: 'frutto medio', many: 'frutti medi', avg: 150 },
  lemon:      { one: 'limone', many: 'limoni', avg: 100, alt: { one: 'spicchio di limone', many: 'spicchi di limone', avg: 15 } },
  almonds:    { one: 'mandorla', many: 'mandorle', avg: 1.2 },

  // Proteine
  chicken:    { one: 'fetta di petto', many: 'fette di petto', avg: 130 },
  turkey:     { one: 'fetta', many: 'fette', avg: 100 },
  salmon:     { one: 'filetto', many: 'filetti', avg: 130 },
  mackerel:   { one: 'filetto', many: 'filetti', avg: 100, alt: { one: 'scatoletta', many: 'scatolette', avg: 90 } },
  sardines:   { one: 'scatoletta', many: 'scatolette', avg: 90 },
  tuna:       { one: 'scatoletta sgocciolata', many: 'scatolette sgocciolate', avg: 52 },
  anchovies:  { one: 'filetto', many: 'filetti', avg: 4 },

  // Cereali e pane
  bread:      { one: 'fetta', many: 'fette', avg: 40 },
  breadcrumbs:{ one: 'cucchiaio', many: 'cucchiai', avg: 10 },
  biscuits:   { one: 'biscotto', many: 'biscotti', avg: 8 },

  // Legumi (già cotti/sgocciolati)
  beans:      { one: 'barattolo sgocciolato', many: 'barattoli sgocciolati', avg: 240 },
  chickpeas:  { one: 'porzione da secchi', many: 'porzioni da secchi', avg: 60 },
  lentils:    { one: 'porzione da secche', many: 'porzioni da secche', avg: 60 },

  // Latticini e condimenti
  parmesan:   { one: 'cucchiaio grattugiato', many: 'cucchiai grattugiati', avg: 10 },
  ricotta:    { one: 'vaschetta', many: 'vaschette', avg: 250, alt: { one: 'cucchiaio colmo', many: 'cucchiai colmi', avg: 30 } },
  oil:        { one: 'cucchiaio', many: 'cucchiai', avg: 10, alt: { one: 'cucchiaino', many: 'cucchiaini', avg: 5 } },
  vinegar:    { one: 'cucchiaio', many: 'cucchiai', avg: 15 },
  passata:    { one: 'mestolo', many: 'mestoli', avg: 100, alt: { one: 'bottiglia', many: 'bottiglie', avg: 700 } },
  olives:     { one: 'oliva', many: 'olive', avg: 4 },
  capers:     { one: 'cucchiaino', many: 'cucchiaini', avg: 5 },

  // Bevande e colazione
  milk:       { one: 'bicchiere', many: 'bicchieri', avg: 200, alt: { one: 'tazza', many: 'tazze', avg: 250 } },
  water:      { one: 'bicchiere', many: 'bicchieri', avg: 250, alt: { one: 'bottiglia da 1,5 L', many: 'bottiglie da 1,5 L', avg: 1500 } },
  coffee:     { one: 'cucchiaino', many: 'cucchiaini', avg: 7 },

  // Erbe: quantità simboliche
  parsley:    { one: 'ciuffo', many: 'ciuffi', avg: 8 },
  basil:      { one: 'fogliolina', many: 'foglioline', avg: 1 },
  spices:     { one: 'pizzico', many: 'pizzichi', avg: 1 },
};

const FRACTIONS = [[0.25, '¼'], [0.5, '½'], [0.75, '¾']];

// Arrotonda al quarto più vicino e formatta come "1 e ½", "2", "¾".
function fmtCount(n) {
  const q = Math.round(n * 4) / 4;
  if (q <= 0) return '';
  const whole = Math.floor(q);
  const rest = +(q - whole).toFixed(2);
  const frac = FRACTIONS.find(f => f[0] === rest)?.[1] || '';
  if (whole === 0) return frac;
  if (!frac) return String(whole);
  return `${whole} e ${frac}`;
}

function phrase(spec, qty) {
  const n = qty / spec.avg;
  const label = fmtCount(n);
  if (!label) return '';
  const rounded = Math.round(n * 4) / 4;
  return `${label} ${rounded <= 1 ? spec.one : spec.many}`;
}

// Equivalente in pezzi di una quantità: "2 patate medie". Stringa vuota se non ha senso
// (prodotto senza equivalenza o quantità troppo piccola per essere contata).
export function pieceHint(pid, qty) {
  const h = PIECE_HINTS[pid];
  if (!h || !(qty > 0)) return '';
  if (qty / h.avg < 0.25) return '';
  return phrase(h, qty);
}

// Seconda lettura, quando esiste: "oppure 4 patate piccole".
export function pieceHintAlt(pid, qty) {
  const h = PIECE_HINTS[pid];
  if (!h || !h.alt || !(qty > 0)) return '';
  if (qty / h.alt.avg < 0.25) return '';
  return phrase(h.alt, qty);
}

// Testo pronto da mostrare accanto ai grammi: "≈ 2 patate medie (oppure 4 piccole)".
export function pieceLabel(pid, qty, withAlt = false) {
  const main = pieceHint(pid, qty);
  if (!main) return '';
  const alt = withAlt ? pieceHintAlt(pid, qty) : '';
  return alt ? `≈ ${main} (oppure ${alt})` : `≈ ${main}`;
}
