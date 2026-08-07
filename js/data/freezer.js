// Catalogo degli alimenti che tipicamente finiscono in congelatore dopo la spesa,
// con il tempo di scongelamento in frigorifero. `defaultOn` accende l'avviso senza
// che tu debba configurare nulla; ogni voce resta attivabile/disattivabile a mano.
// `cookFromFrozen` = non va scongelato, si cuoce direttamente da surgelato.
export const FREEZER_ITEMS = [
  { pid: 'chicken', thawHours: 12, defaultOn: true, tip: 'Sposta il pollo dal congelatore al frigo (mai a temperatura ambiente): in un ripiano basso, dentro un contenitore che raccolga il liquido.' },
  { pid: 'turkey', thawHours: 12, defaultOn: true, tip: 'Il tacchino a fette scongela in frigo in mezza giornata: tienilo coperto nel ripiano più freddo.' },
  { pid: 'salmon', thawHours: 10, defaultOn: true, tip: 'Il salmone va scongelato lentamente in frigo, su carta assorbente: resta più sodo e non perde liquidi in cottura.' },
  { pid: 'mackerel', thawHours: 10, defaultOn: false, tip: 'Scongela lo sgombro in frigo, coperto: pronto per essere scolato e condito.' },
  { pid: 'sardines', thawHours: 8, defaultOn: false, tip: 'Le sardine scongelano in frigo in poche ore: sciacquale prima di usarle.' },
  { pid: 'ricotta', thawHours: 12, defaultOn: false, tip: 'La ricotta congelata va scongelata in frigo e poi scolata: perde un po\' di siero.' },
  { pid: 'bread', thawHours: 4, defaultOn: false, tip: 'Tira fuori le fette di pane la sera prima: in frigo o a temperatura ambiente sono pronte, un minuto di tostatura le rifà come appena comprate.' },
  { pid: 'piadina', thawHours: 3, defaultOn: false, tip: 'Le piadine congelate si separano meglio dopo un paio d\'ore fuori dal congelatore.' },

  // Verdure e altri surgelati: si cuociono direttamente, nessuno scongelamento richiesto.
  { pid: 'spinach', thawHours: 0, defaultOn: true, cookFromFrozen: true, tip: 'Gli spinaci surgelati vanno in padella direttamente: pesa la porzione da congelati.' },
  { pid: 'broccoli', thawHours: 0, defaultOn: true, cookFromFrozen: true, tip: 'I broccoli surgelati si cuociono da congelati, in padella o al vapore.' },
  { pid: 'cauliflower', thawHours: 0, defaultOn: false, cookFromFrozen: true, tip: 'Cavolfiore surgelato: direttamente in pentola, senza scongelare.' },
  { pid: 'zucchini', thawHours: 0, defaultOn: false, cookFromFrozen: true, tip: 'Le zucchine congelate vanno cotte da surgelate, altrimenti rilasciano troppa acqua.' },
  { pid: 'peppers', thawHours: 0, defaultOn: false, cookFromFrozen: true, tip: 'Peperoni congelati: in padella da surgelati, a fiamma vivace.' },
  { pid: 'eggplant', thawHours: 0, defaultOn: false, cookFromFrozen: true, tip: 'Melanzane congelate: cuocile da surgelate per non farle sfaldare.' },
  { pid: 'gnocchi', thawHours: 0, defaultOn: false, cookFromFrozen: true, tip: 'Gli gnocchi si buttano nell\'acqua bollente ancora congelati.' },
];

// Orario indicativo di ciascun pasto: serve per calcolare quando spostare in frigo.
export const SLOT_HOURS = { breakfast: 8, snackAM: 10.5, lunch: 13, snackPM: 16.5, dinner: 20 };
