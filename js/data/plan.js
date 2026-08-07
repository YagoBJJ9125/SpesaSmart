// Piano base: 28 giorni (4 settimane x 7), slot: breakfast, snackAM, lunch, snackPM, dinner.
export const MEAL_SLOTS = ["breakfast", "snackAM", "lunch", "snackPM", "dinner"];
export const SLOT_LABELS = { breakfast: "Colazione", snackAM: "Spuntino mattina", lunch: "Pranzo", snackPM: "Spuntino pomeriggio", dinner: "Cena" };

export const BASE_PLAN = [
 {
  "day": 1,
  "week": 1,
  "name": "Lunedì",
  "gymF": true,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_banana"
    },
    "e": {
     "recipe": "se_almonds"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_pasta_ceci"
    },
    "e": {
     "recipe": "e_ceci_umido"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_ricotta"
    },
    "e": {
     "recipe": "se_egg"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_chicken_lemon"
    },
    "e": {
     "recipe": "e_chicken_lemon"
    }
   }
  }
 },
 {
  "day": 2,
  "week": 1,
  "name": "Martedì",
  "gymF": false,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_apple"
    },
    "e": {
     "recipe": "se_egg"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_pasta_tuna"
    },
    "e": {
     "recipe": "e_tuna_zucchini"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_bread_hummus"
    },
    "e": {
     "recipe": "se_hummus"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_frittata_spinach"
    },
    "e": {
     "recipe": "e_frittata_spinach"
    }
   }
  }
 },
 {
  "day": 3,
  "week": 1,
  "name": "Mercoledì",
  "gymF": true,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_banana"
    },
    "e": {
     "recipe": "se_apple"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_rice_chicken"
    },
    "e": {
     "recipe": "e_chicken_veg"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_ricotta"
    },
    "e": {
     "recipe": "se_ricotta"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_mackerel"
    },
    "e": {
     "recipe": "e_mackerel"
    }
   }
  }
 },
 {
  "day": 4,
  "week": 1,
  "name": "Giovedì",
  "gymF": false,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_apple"
    },
    "e": {
     "recipe": "se_ricotta"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_pasta_lentils"
    },
    "e": {
     "recipe": "e_lentils_veg"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_almonds"
    },
    "e": {
     "recipe": "se_almonds"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_turkey_peppers"
    },
    "e": {
     "recipe": "e_turkey_peppers"
    }
   }
  }
 },
 {
  "day": 5,
  "week": 1,
  "name": "Venerdì",
  "gymF": true,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_banana"
    },
    "e": {
     "recipe": "se_hummus"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_pesto_pasta"
    },
    "e": {
     "recipe": "e_pesto_chicken"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_ricotta"
    },
    "e": {
     "recipe": "se_egg"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_sardines"
    },
    "e": {
     "recipe": "e_sardines"
    }
   }
  }
 },
 {
  "day": 6,
  "week": 1,
  "name": "Sabato",
  "gymF": true,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_banana"
    },
    "e": {
     "recipe": "se_egg"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_piadina_chicken"
    },
    "e": {
     "recipe": "e_chicken_salad"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_ricotta"
    },
    "e": {
     "recipe": "se_hummus"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_eggs_tomato"
    },
    "e": {
     "recipe": "e_eggs_tomato"
    }
   }
  }
 },
 {
  "day": 7,
  "week": 1,
  "name": "Domenica",
  "gymF": false,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_apple"
    },
    "e": {
     "recipe": "se_almonds"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_chicken_cacciatora"
    },
    "e": {
     "recipe": "e_chicken_cacciatora"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_hummus"
    },
    "e": {
     "recipe": "se_ricotta"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_minestrone"
    },
    "e": {
     "recipe": "e_minestrone"
    }
   }
  }
 },
 {
  "day": 8,
  "week": 2,
  "name": "Lunedì",
  "gymF": true,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_banana"
    },
    "e": {
     "recipe": "se_almonds"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_pasta_zucchini"
    },
    "e": {
     "recipe": "e_frittata_zucchini"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_ricotta"
    },
    "e": {
     "recipe": "se_hummus"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_frittata_spinach"
    },
    "e": {
     "recipe": "e_frittata_spinach"
    }
   }
  }
 },
 {
  "day": 9,
  "week": 2,
  "name": "Martedì",
  "gymF": false,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_apple"
    },
    "e": {
     "recipe": "se_egg"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_pasta_ceci"
    },
    "e": {
     "recipe": "e_ceci_umido"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_almonds"
    },
    "e": {
     "recipe": "se_hummus"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_stuffed_eggplant"
    },
    "e": {
     "recipe": "e_stuffed_eggplant"
    }
   }
  }
 },
 {
  "day": 10,
  "week": 2,
  "name": "Mercoledì",
  "gymF": true,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_banana"
    },
    "e": {
     "recipe": "se_apple"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_rice_chicken"
    },
    "e": {
     "recipe": "e_chicken_veg"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_ricotta"
    },
    "e": {
     "recipe": "se_ricotta"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_lentil_balls"
    },
    "e": {
     "recipe": "e_lentil_balls"
    }
   }
  }
 },
 {
  "day": 11,
  "week": 2,
  "name": "Giovedì",
  "gymF": false,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_apple"
    },
    "e": {
     "recipe": "se_ricotta"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_pasta_tuna"
    },
    "e": {
     "recipe": "e_tuna_zucchini"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_almonds"
    },
    "e": {
     "recipe": "se_almonds"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_chickpea_burger"
    },
    "e": {
     "recipe": "e_chickpea_burger"
    }
   }
  }
 },
 {
  "day": 12,
  "week": 2,
  "name": "Venerdì",
  "gymF": true,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_banana"
    },
    "e": {
     "recipe": "se_hummus"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_pasta_lentils"
    },
    "e": {
     "recipe": "e_lentils_veg"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_ricotta"
    },
    "e": {
     "recipe": "se_egg"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_chicken_lemon"
    },
    "e": {
     "recipe": "e_chicken_lemon"
    }
   }
  }
 },
 {
  "day": 13,
  "week": 2,
  "name": "Sabato",
  "gymF": true,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_banana"
    },
    "e": {
     "recipe": "se_egg"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_gnocchi"
    },
    "e": {
     "recipe": "e_eggplant_eggs"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_ricotta"
    },
    "e": {
     "recipe": "se_hummus"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_tuna_beans"
    },
    "e": {
     "recipe": "e_tuna_beans"
    }
   }
  }
 },
 {
  "day": 14,
  "week": 2,
  "name": "Domenica",
  "gymF": false,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_apple"
    },
    "e": {
     "recipe": "se_almonds"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_stuffed_peppers"
    },
    "e": {
     "recipe": "e_stuffed_peppers"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_hummus"
    },
    "e": {
     "recipe": "se_ricotta"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_chickpea_cream"
    },
    "e": {
     "recipe": "e_chickpea_cream"
    }
   }
  }
 },
 {
  "day": 15,
  "week": 3,
  "name": "Lunedì",
  "gymF": true,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_banana"
    },
    "e": {
     "recipe": "se_almonds"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_pesto_pasta"
    },
    "e": {
     "recipe": "e_pesto_chicken"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_ricotta"
    },
    "e": {
     "recipe": "se_egg"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_chicken_cacciatora"
    },
    "e": {
     "recipe": "e_chicken_cacciatora"
    }
   }
  }
 },
 {
  "day": 16,
  "week": 3,
  "name": "Martedì",
  "gymF": false,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_apple"
    },
    "e": {
     "recipe": "se_egg"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_pasta_zucchini"
    },
    "e": {
     "recipe": "e_frittata_zucchini"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_bread_hummus"
    },
    "e": {
     "recipe": "se_hummus"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_mackerel"
    },
    "e": {
     "recipe": "e_mackerel"
    }
   }
  }
 },
 {
  "day": 17,
  "week": 3,
  "name": "Mercoledì",
  "gymF": true,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_banana"
    },
    "e": {
     "recipe": "se_almonds"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_rice_chicken"
    },
    "e": {
     "recipe": "e_chicken_veg"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_ricotta"
    },
    "e": {
     "recipe": "se_ricotta"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_frittata_spinach"
    },
    "e": {
     "recipe": "e_frittata_spinach"
    }
   }
  }
 },
 {
  "day": 18,
  "week": 3,
  "name": "Giovedì",
  "gymF": false,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_apple"
    },
    "e": {
     "recipe": "se_ricotta"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_pasta_ceci"
    },
    "e": {
     "recipe": "e_ceci_umido"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_almonds"
    },
    "e": {
     "recipe": "se_almonds"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_turkey_peppers"
    },
    "e": {
     "recipe": "e_turkey_peppers"
    }
   }
  }
 },
 {
  "day": 19,
  "week": 3,
  "name": "Venerdì",
  "gymF": true,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_banana"
    },
    "e": {
     "recipe": "se_hummus"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_pasta_tuna"
    },
    "e": {
     "recipe": "e_tuna_zucchini"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_ricotta"
    },
    "e": {
     "recipe": "se_egg"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_sardines"
    },
    "e": {
     "recipe": "e_sardines"
    }
   }
  }
 },
 {
  "day": 20,
  "week": 3,
  "name": "Sabato",
  "gymF": true,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_banana"
    },
    "e": {
     "recipe": "se_egg"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_piadina_chicken"
    },
    "e": {
     "recipe": "e_chicken_salad"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_ricotta"
    },
    "e": {
     "recipe": "se_hummus"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_lentil_balls"
    },
    "e": {
     "recipe": "e_lentil_balls"
    }
   }
  }
 },
 {
  "day": 21,
  "week": 3,
  "name": "Domenica",
  "gymF": false,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_apple"
    },
    "e": {
     "recipe": "se_almonds"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_stuffed_eggplant"
    },
    "e": {
     "recipe": "e_stuffed_eggplant"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_hummus"
    },
    "e": {
     "recipe": "se_ricotta"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_minestrone"
    },
    "e": {
     "recipe": "e_minestrone"
    }
   }
  }
 },
 {
  "day": 22,
  "week": 4,
  "name": "Lunedì",
  "gymF": true,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_banana"
    },
    "e": {
     "recipe": "se_almonds"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_pasta_lentils"
    },
    "e": {
     "recipe": "e_lentils_veg"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_ricotta"
    },
    "e": {
     "recipe": "se_egg"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_frittata_spinach"
    },
    "e": {
     "recipe": "e_frittata_spinach"
    }
   }
  }
 },
 {
  "day": 23,
  "week": 4,
  "name": "Martedì",
  "gymF": false,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_apple"
    },
    "e": {
     "recipe": "se_egg"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_pasta_zucchini"
    },
    "e": {
     "recipe": "e_frittata_zucchini"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_bread_hummus"
    },
    "e": {
     "recipe": "se_hummus"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_eggs_tomato"
    },
    "e": {
     "recipe": "e_eggs_tomato"
    }
   }
  }
 },
 {
  "day": 24,
  "week": 4,
  "name": "Mercoledì",
  "gymF": true,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_banana"
    },
    "e": {
     "recipe": "se_apple"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_rice_chicken"
    },
    "e": {
     "recipe": "e_chicken_veg"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_ricotta"
    },
    "e": {
     "recipe": "se_ricotta"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_chicken_lemon"
    },
    "e": {
     "recipe": "e_chicken_lemon"
    }
   }
  }
 },
 {
  "day": 25,
  "week": 4,
  "name": "Giovedì",
  "gymF": false,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_apple"
    },
    "e": {
     "recipe": "se_ricotta"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_pasta_ceci"
    },
    "e": {
     "recipe": "e_ceci_umido"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_almonds"
    },
    "e": {
     "recipe": "se_almonds"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_tuna_beans"
    },
    "e": {
     "recipe": "e_tuna_beans"
    }
   }
  }
 },
 {
  "day": 26,
  "week": 4,
  "name": "Venerdì",
  "gymF": true,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_banana"
    },
    "e": {
     "recipe": "se_hummus"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_pesto_pasta"
    },
    "e": {
     "recipe": "e_pesto_chicken"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_ricotta"
    },
    "e": {
     "recipe": "se_egg"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_chickpea_burger"
    },
    "e": {
     "recipe": "e_chickpea_burger"
    }
   }
  }
 },
 {
  "day": 27,
  "week": 4,
  "name": "Sabato",
  "gymF": true,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_banana"
    },
    "e": {
     "recipe": "se_egg"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_gnocchi"
    },
    "e": {
     "recipe": "e_eggplant_eggs"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_ricotta"
    },
    "e": {
     "recipe": "se_hummus"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_stuffed_peppers"
    },
    "e": {
     "recipe": "e_stuffed_peppers"
    }
   }
  }
 },
 {
  "day": 28,
  "week": 4,
  "name": "Domenica",
  "gymF": false,
  "meals": {
   "breakfast": {
    "f": {
     "recipe": "bf"
    },
    "e": {
     "recipe": "be"
    }
   },
   "snackAM": {
    "f": {
     "recipe": "sf_apple"
    },
    "e": {
     "recipe": "se_almonds"
    }
   },
   "lunch": {
    "f": {
     "recipe": "f_chicken_cacciatora"
    },
    "e": {
     "recipe": "e_chicken_cacciatora"
    }
   },
   "snackPM": {
    "f": {
     "recipe": "sf_hummus"
    },
    "e": {
     "recipe": "se_ricotta"
    }
   },
   "dinner": {
    "f": {
     "recipe": "f_chickpea_cream"
    },
    "e": {
     "recipe": "e_chickpea_cream"
    }
   }
  }
 }
];
