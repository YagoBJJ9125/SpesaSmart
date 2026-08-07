// Quanto dura in frigo un ingrediente avanzato, per categoria di prodotto.
// Serve a dire entro quando conviene finirlo: sono indicazioni prudenti,
// non sostituiscono l'occhio e il naso.
export const SHELF_LIFE_DAYS = {
  'Verdura': 3,
  'Frutta': 4,
  'Frutta secca': 30,
  'Proteine': 2,
  'Pesce': 1,
  'Latticini': 3,
  'Cereali e pane': 2,
  'Legumi': 3,
  'Conserve': 4,
  'Condimenti': 30,
  'Erbe e spezie': 5,
  'Colazione': 5,
  'Bevande': 5,
};

export const DEFAULT_SHELF_LIFE = 3;

export function shelfLifeDays(category) {
  return SHELF_LIFE_DAYS[category] ?? DEFAULT_SHELF_LIFE;
}

// Consiglio di conservazione per l'avanzo, in base alla categoria.
export const KEEP_TIPS = {
  'Verdura': 'In frigo in un contenitore chiuso; se è già condita finiscila prima.',
  'Frutta': 'In frigo, tagliata va consumata entro un giorno.',
  'Proteine': 'In frigo coperta, nel ripiano più freddo. Se non la usi in tempo puoi congelarla.',
  'Pesce': 'Va finito entro il giorno dopo: è la categoria più delicata.',
  'Latticini': 'In frigo, ben chiuso.',
  'Cereali e pane': 'In sacchetto chiuso; il pane si può congelare a fette.',
  'Legumi': 'In frigo in un contenitore chiuso, coperti dal loro liquido.',
};
