// Pasti fatti fuori casa: stime caloriche medie per compilare in fretta il bilancio
// quando salti un pasto del piano. Sono medie indicative di porzioni "da locale".
export const OUTSIDE_PRESETS = [
  { id: 'pizza', label: 'Pizza in pizzeria', kcal: 900, desc: 'Pizza margherita + bibita' },
  { id: 'ristorante', label: 'Pranzo/cena al ristorante', kcal: 1100, desc: 'Primo o secondo, contorno, pane' },
  { id: 'panino', label: 'Panino o bar', kcal: 500, desc: 'Panino farcito' },
  { id: 'insalatona', label: 'Insalatona', kcal: 350, desc: 'Insalatona mista' },
  { id: 'sushi', label: 'Sushi', kcal: 700, desc: 'Sushi misto' },
  { id: 'aperitivo', label: 'Aperitivo', kcal: 600, desc: 'Aperitivo con stuzzichini' },
  { id: 'mensa', label: 'Mensa / tavola calda', kcal: 750, desc: 'Primo, secondo e contorno' },
  { id: 'spuntino', label: 'Spuntino veloce', kcal: 200, desc: 'Frutta o snack' },
  { id: 'niente', label: 'Non ho mangiato', kcal: 0, desc: '' },
];
