// Prodotti alimentari: prezzi e confezioni tipici del supermercato indicato nelle impostazioni.
export const SUB_GROUPS = {
 "frutta": {
  "label": "Frutta fresca",
  "members": [
   "apple",
   "banana",
   "fruit"
  ]
 },
 "verdura_verde": {
  "label": "Verdure verdi",
  "members": [
   "spinach",
   "broccoli",
   "zucchini",
   "cauliflower",
   "salad"
  ]
 },
 "verdura_mista": {
  "label": "Verdure miste",
  "members": [
   "carrot",
   "cucumber",
   "peppers",
   "tomato",
   "eggplant"
  ]
 },
 "cereali": {
  "label": "Cereali e pane",
  "members": [
   "pasta",
   "rice",
   "bread",
   "gnocchi",
   "piadina"
  ]
 },
 "legumi": {
  "label": "Legumi",
  "members": [
   "chickpeas",
   "lentils",
   "beans"
  ]
 },
 "proteine_bianche": {
  "label": "Proteine magre",
  "members": [
   "chicken",
   "turkey",
   "eggs"
  ]
 },
 "pesce": {
  "label": "Pesce",
  "members": [
   "tuna",
   "mackerel",
   "sardines",
   "salmon"
  ]
 }
};

export const PRODUCTS = [
 {
  "id": "water",
  "name": "Acqua naturale (bottiglia 1,5 L)",
  "category": "Bevande",
  "packQty": 1500,
  "unit": "ml",
  "price": 0.39,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 0,
   "protein": 0,
   "carbs": 0,
   "fiber": 0,
   "satFat": 0
  },
  "nutritionBasis": "100",
  "sub": null
 },
 {
  "id": "milk",
  "name": "Latte parzialmente scremato",
  "category": "Colazione",
  "packQty": 1000,
  "unit": "ml",
  "price": 1.29,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 46,
   "protein": 3.3,
   "carbs": 4.8,
   "fiber": 0,
   "satFat": 1
  },
  "nutritionBasis": "100",
  "sub": null
 },
 {
  "id": "coffee",
  "name": "Caffè macinato",
  "category": "Colazione",
  "packQty": 250,
  "unit": "g",
  "price": 3.49,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 0,
   "protein": 0,
   "carbs": 0,
   "fiber": 0,
   "satFat": 0
  },
  "nutritionBasis": "100",
  "sub": null
 },
 {
  "id": "biscuits",
  "name": "Biscotti secchi semplici",
  "category": "Colazione",
  "packQty": 700,
  "unit": "g",
  "price": 2.49,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 430,
   "protein": 7,
   "carbs": 70,
   "fiber": 3,
   "satFat": 5
  },
  "nutritionBasis": "100",
  "sub": null
 },
 {
  "id": "apple",
  "name": "Mele",
  "category": "Frutta",
  "packQty": 1000,
  "unit": "g",
  "price": 1.79,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 52,
   "protein": 0.3,
   "carbs": 14,
   "fiber": 2.4,
   "satFat": 0
  },
  "nutritionBasis": "100",
  "sub": "frutta"
 },
 {
  "id": "banana",
  "name": "Banane",
  "category": "Frutta",
  "packQty": 1000,
  "unit": "g",
  "price": 1.59,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 89,
   "protein": 1.1,
   "carbs": 23,
   "fiber": 2.6,
   "satFat": 0.1
  },
  "nutritionBasis": "100",
  "sub": "frutta"
 },
 {
  "id": "fruit",
  "name": "Frutta di stagione",
  "category": "Frutta",
  "packQty": 1000,
  "unit": "g",
  "price": 2.29,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 55,
   "protein": 0.5,
   "carbs": 14,
   "fiber": 2.5,
   "satFat": 0.1
  },
  "nutritionBasis": "100",
  "sub": "frutta"
 },
 {
  "id": "almonds",
  "name": "Mandorle",
  "category": "Frutta secca",
  "packQty": 500,
  "unit": "g",
  "price": 5.49,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 579,
   "protein": 21.2,
   "carbs": 22,
   "fiber": 12.5,
   "satFat": 3.8
  },
  "nutritionBasis": "100",
  "sub": null
 },
 {
  "id": "carrot",
  "name": "Carote",
  "category": "Verdura",
  "packQty": 1000,
  "unit": "g",
  "price": 1.19,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 41,
   "protein": 0.9,
   "carbs": 10,
   "fiber": 2.8,
   "satFat": 0
  },
  "nutritionBasis": "100",
  "sub": "verdura_mista"
 },
 {
  "id": "cucumber",
  "name": "Cetrioli",
  "category": "Verdura",
  "packQty": 500,
  "unit": "g",
  "price": 1.29,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 15,
   "protein": 0.7,
   "carbs": 3.6,
   "fiber": 0.5,
   "satFat": 0
  },
  "nutritionBasis": "100",
  "sub": "verdura_mista"
 },
 {
  "id": "zucchini",
  "name": "Zucchine",
  "category": "Verdura",
  "packQty": 1000,
  "unit": "g",
  "price": 1.69,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 17,
   "protein": 1.2,
   "carbs": 3.1,
   "fiber": 1.1,
   "satFat": 0
  },
  "nutritionBasis": "100",
  "sub": "verdura_verde"
 },
 {
  "id": "spinach",
  "name": "Spinaci surgelati",
  "category": "Verdura",
  "packQty": 1000,
  "unit": "g",
  "price": 2.19,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 23,
   "protein": 2.9,
   "carbs": 3.6,
   "fiber": 2.2,
   "satFat": 0
  },
  "nutritionBasis": "100",
  "sub": "verdura_verde"
 },
 {
  "id": "broccoli",
  "name": "Broccoli surgelati",
  "category": "Verdura",
  "packQty": 1000,
  "unit": "g",
  "price": 2.49,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 34,
   "protein": 2.8,
   "carbs": 6.6,
   "fiber": 2.6,
   "satFat": 0
  },
  "nutritionBasis": "100",
  "sub": "verdura_verde"
 },
 {
  "id": "peppers",
  "name": "Peperoni",
  "category": "Verdura",
  "packQty": 1000,
  "unit": "g",
  "price": 2.49,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 31,
   "protein": 1,
   "carbs": 6,
   "fiber": 2.1,
   "satFat": 0
  },
  "nutritionBasis": "100",
  "sub": "verdura_mista"
 },
 {
  "id": "tomato",
  "name": "Pomodori",
  "category": "Verdura",
  "packQty": 1000,
  "unit": "g",
  "price": 2.29,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 18,
   "protein": 0.9,
   "carbs": 3.9,
   "fiber": 1.2,
   "satFat": 0
  },
  "nutritionBasis": "100",
  "sub": "verdura_mista"
 },
 {
  "id": "salad",
  "name": "Insalata",
  "category": "Verdura",
  "packQty": 500,
  "unit": "g",
  "price": 1.49,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 15,
   "protein": 1.4,
   "carbs": 2.9,
   "fiber": 1.3,
   "satFat": 0
  },
  "nutritionBasis": "100",
  "sub": "verdura_verde"
 },
 {
  "id": "eggplant",
  "name": "Melanzane",
  "category": "Verdura",
  "packQty": 1000,
  "unit": "g",
  "price": 1.99,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 25,
   "protein": 1,
   "carbs": 6,
   "fiber": 3,
   "satFat": 0
  },
  "nutritionBasis": "100",
  "sub": "verdura_mista"
 },
 {
  "id": "cauliflower",
  "name": "Cavolfiore",
  "category": "Verdura",
  "packQty": 1000,
  "unit": "g",
  "price": 2.29,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 25,
   "protein": 1.9,
   "carbs": 5,
   "fiber": 2,
   "satFat": 0
  },
  "nutritionBasis": "100",
  "sub": "verdura_verde"
 },
 {
  "id": "potatoes",
  "name": "Patate",
  "category": "Verdura",
  "packQty": 2000,
  "unit": "g",
  "price": 2.49,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 77,
   "protein": 2,
   "carbs": 17,
   "fiber": 2.2,
   "satFat": 0
  },
  "nutritionBasis": "100",
  "sub": null
 },
 {
  "id": "onion",
  "name": "Cipolle",
  "category": "Verdura",
  "packQty": 1000,
  "unit": "g",
  "price": 1.29,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 40,
   "protein": 1.1,
   "carbs": 9.3,
   "fiber": 1.7,
   "satFat": 0
  },
  "nutritionBasis": "100",
  "sub": null
 },
 {
  "id": "garlic",
  "name": "Aglio",
  "category": "Verdura",
  "packQty": 200,
  "unit": "g",
  "price": 1.29,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 149,
   "protein": 6.4,
   "carbs": 33,
   "fiber": 2.1,
   "satFat": 0.1
  },
  "nutritionBasis": "100",
  "sub": null
 },
 {
  "id": "lemon",
  "name": "Limoni",
  "category": "Frutta",
  "packQty": 1000,
  "unit": "g",
  "price": 2.29,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 29,
   "protein": 1.1,
   "carbs": 9,
   "fiber": 2.8,
   "satFat": 0
  },
  "nutritionBasis": "100",
  "sub": null
 },
 {
  "id": "parsley",
  "name": "Prezzemolo",
  "category": "Erbe e spezie",
  "packQty": 50,
  "unit": "g",
  "price": 0.99,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 36,
   "protein": 3,
   "carbs": 6,
   "fiber": 3.3,
   "satFat": 0
  },
  "nutritionBasis": "100",
  "sub": null
 },
 {
  "id": "basil",
  "name": "Basilico",
  "category": "Erbe e spezie",
  "packQty": 30,
  "unit": "g",
  "price": 1.29,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 23,
   "protein": 3.2,
   "carbs": 2.7,
   "fiber": 1.6,
   "satFat": 0
  },
  "nutritionBasis": "100",
  "sub": null
 },
 {
  "id": "spices",
  "name": "Spezie miste/rosmarino",
  "category": "Erbe e spezie",
  "packQty": 100,
  "unit": "g",
  "price": 1.49,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 250,
   "protein": 10,
   "carbs": 40,
   "fiber": 20,
   "satFat": 1
  },
  "nutritionBasis": "100",
  "sub": null
 },
 {
  "id": "pasta",
  "name": "Pasta integrale",
  "category": "Cereali e pane",
  "packQty": 500,
  "unit": "g",
  "price": 0.99,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 350,
   "protein": 13,
   "carbs": 68,
   "fiber": 8,
   "satFat": 0.5
  },
  "nutritionBasis": "100",
  "sub": "cereali"
 },
 {
  "id": "rice",
  "name": "Riso",
  "category": "Cereali e pane",
  "packQty": 1000,
  "unit": "g",
  "price": 2.29,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 360,
   "protein": 7,
   "carbs": 80,
   "fiber": 1,
   "satFat": 0.2
  },
  "nutritionBasis": "100",
  "sub": "cereali"
 },
 {
  "id": "bread",
  "name": "Pane integrale/semintegrale",
  "category": "Cereali e pane",
  "packQty": 500,
  "unit": "g",
  "price": 1.59,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 250,
   "protein": 9,
   "carbs": 43,
   "fiber": 6,
   "satFat": 0.7
  },
  "nutritionBasis": "100",
  "sub": "cereali"
 },
 {
  "id": "piadina",
  "name": "Piadine semplici",
  "category": "Cereali e pane",
  "packQty": 3,
  "unit": "pz",
  "price": 1.69,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 240,
   "protein": 7,
   "carbs": 40,
   "fiber": 2,
   "satFat": 3
  },
  "nutritionBasis": "100",
  "sub": "cereali"
 },
 {
  "id": "gnocchi",
  "name": "Gnocchi di patate",
  "category": "Cereali e pane",
  "packQty": 500,
  "unit": "g",
  "price": 1.49,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 150,
   "protein": 4,
   "carbs": 32,
   "fiber": 2,
   "satFat": 0.2
  },
  "nutritionBasis": "100",
  "sub": "cereali"
 },
 {
  "id": "breadcrumbs",
  "name": "Pangrattato integrale",
  "category": "Cereali e pane",
  "packQty": 500,
  "unit": "g",
  "price": 1.19,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 350,
   "protein": 13,
   "carbs": 70,
   "fiber": 5,
   "satFat": 1
  },
  "nutritionBasis": "100",
  "sub": null
 },
 {
  "id": "chickpeas",
  "name": "Ceci secchi",
  "category": "Legumi",
  "packQty": 500,
  "unit": "g",
  "price": 1.49,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 364,
   "protein": 19,
   "carbs": 61,
   "fiber": 17,
   "satFat": 0.6
  },
  "nutritionBasis": "100",
  "sub": "legumi"
 },
 {
  "id": "lentils",
  "name": "Lenticchie secche",
  "category": "Legumi",
  "packQty": 500,
  "unit": "g",
  "price": 1.59,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 353,
   "protein": 25,
   "carbs": 60,
   "fiber": 11,
   "satFat": 0.4
  },
  "nutritionBasis": "100",
  "sub": "legumi"
 },
 {
  "id": "beans",
  "name": "Fagioli cotti sgocciolati",
  "category": "Legumi",
  "packQty": 240,
  "unit": "g",
  "price": 0.79,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 100,
   "protein": 7,
   "carbs": 16,
   "fiber": 6,
   "satFat": 0.1
  },
  "nutritionBasis": "100",
  "sub": "legumi"
 },
 {
  "id": "eggs",
  "name": "Uova",
  "category": "Proteine",
  "packQty": 10,
  "unit": "pz",
  "price": 2.39,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 72,
   "protein": 6.3,
   "carbs": 0.4,
   "fiber": 0,
   "satFat": 1.6
  },
  "nutritionBasis": "piece",
  "sub": "proteine_bianche"
 },
 {
  "id": "chicken",
  "name": "Pollo senza pelle",
  "category": "Proteine",
  "packQty": 1000,
  "unit": "g",
  "price": 7.99,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 120,
   "protein": 23,
   "carbs": 0,
   "fiber": 0,
   "satFat": 0.8
  },
  "nutritionBasis": "100",
  "sub": "proteine_bianche"
 },
 {
  "id": "turkey",
  "name": "Tacchino",
  "category": "Proteine",
  "packQty": 500,
  "unit": "g",
  "price": 4.49,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 115,
   "protein": 24,
   "carbs": 0,
   "fiber": 0,
   "satFat": 0.5
  },
  "nutritionBasis": "100",
  "sub": "proteine_bianche"
 },
 {
  "id": "tuna",
  "name": "Tonno al naturale sgocciolato",
  "category": "Pesce",
  "packQty": 320,
  "unit": "g",
  "price": 4.49,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 116,
   "protein": 26,
   "carbs": 0,
   "fiber": 0,
   "satFat": 0.3
  },
  "nutritionBasis": "100",
  "sub": "pesce"
 },
 {
  "id": "mackerel",
  "name": "Sgombro al naturale/fresco",
  "category": "Pesce",
  "packQty": 250,
  "unit": "g",
  "price": 2.49,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 205,
   "protein": 19,
   "carbs": 0,
   "fiber": 0,
   "satFat": 3.3
  },
  "nutritionBasis": "100",
  "sub": "pesce"
 },
 {
  "id": "sardines",
  "name": "Sardine sgocciolate",
  "category": "Pesce",
  "packQty": 240,
  "unit": "g",
  "price": 2.29,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 208,
   "protein": 25,
   "carbs": 0,
   "fiber": 0,
   "satFat": 1.5
  },
  "nutritionBasis": "100",
  "sub": "pesce"
 },
 {
  "id": "salmon",
  "name": "Salmone",
  "category": "Pesce",
  "packQty": 500,
  "unit": "g",
  "price": 7.99,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 208,
   "protein": 20,
   "carbs": 0,
   "fiber": 0,
   "satFat": 3.1
  },
  "nutritionBasis": "100",
  "sub": "pesce"
 },
 {
  "id": "ricotta",
  "name": "Ricotta leggera",
  "category": "Latticini",
  "packQty": 250,
  "unit": "g",
  "price": 1.69,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 140,
   "protein": 9,
   "carbs": 4,
   "fiber": 0,
   "satFat": 6
  },
  "nutritionBasis": "100",
  "sub": null
 },
 {
  "id": "parmesan",
  "name": "Parmigiano",
  "category": "Latticini",
  "packQty": 300,
  "unit": "g",
  "price": 5.49,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 402,
   "protein": 32,
   "carbs": 0,
   "fiber": 0,
   "satFat": 18.7
  },
  "nutritionBasis": "100",
  "sub": null
 },
 {
  "id": "passata",
  "name": "Passata di pomodoro",
  "category": "Conserve",
  "packQty": 700,
  "unit": "g",
  "price": 0.99,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 30,
   "protein": 1.4,
   "carbs": 5,
   "fiber": 1.5,
   "satFat": 0
  },
  "nutritionBasis": "100",
  "sub": null
 },
 {
  "id": "capers",
  "name": "Capperi",
  "category": "Conserve",
  "packQty": 200,
  "unit": "g",
  "price": 1.79,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 23,
   "protein": 2.4,
   "carbs": 5,
   "fiber": 3.2,
   "satFat": 0
  },
  "nutritionBasis": "100",
  "sub": null
 },
 {
  "id": "olives",
  "name": "Olive",
  "category": "Conserve",
  "packQty": 300,
  "unit": "g",
  "price": 1.99,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 115,
   "protein": 0.8,
   "carbs": 6,
   "fiber": 3.2,
   "satFat": 2.3
  },
  "nutritionBasis": "100",
  "sub": null
 },
 {
  "id": "anchovies",
  "name": "Acciughe",
  "category": "Conserve",
  "packQty": 80,
  "unit": "g",
  "price": 1.99,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 210,
   "protein": 29,
   "carbs": 0,
   "fiber": 0,
   "satFat": 2.2
  },
  "nutritionBasis": "100",
  "sub": null
 },
 {
  "id": "oil",
  "name": "Olio extravergine di oliva",
  "category": "Condimenti",
  "packQty": 1000,
  "unit": "ml",
  "price": 8.99,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 884,
   "protein": 0,
   "carbs": 0,
   "fiber": 0,
   "satFat": 14
  },
  "nutritionBasis": "100",
  "sub": null
 },
 {
  "id": "vinegar",
  "name": "Aceto di vino",
  "category": "Condimenti",
  "packQty": 1000,
  "unit": "ml",
  "price": 1.29,
  "kind": "food",
  "manual": false,
  "nutrition": {
   "kcal": 18,
   "protein": 0,
   "carbs": 0,
   "fiber": 0,
   "satFat": 0
  },
  "nutritionBasis": "100",
  "sub": null
 }
];
