// Struttura additiva delle portate. Le ricette storiche restano valide con i
// campi piatti `ingredients`/`instructions`; le ricette organizzate espongono
// anche `courses`, mantenendo i totali aggregati per tutti i motori esistenti.

export const COURSE_ROLES = [
  { id: 'single', label: 'Piatto unico' },
  { id: 'first', label: 'Primo' },
  { id: 'second', label: 'Secondo' },
  { id: 'side', label: 'Contorno' },
  { id: 'extra', label: 'Extra e condimenti' },
];

const ROLE_IDS = new Set(COURSE_ROLES.map(x => x.id));

export function courseLabel(role) {
  return COURSE_ROLES.find(x => x.id === role)?.label || 'Portata';
}

function cleanIngredients(ingredients) {
  const out = {};
  for (const [pid, qty0] of Object.entries(ingredients || {})) {
    const qty = Math.round(+qty0 || 0);
    if (!pid || qty <= 0) continue;
    out[pid] = (out[pid] || 0) + qty;
  }
  return out;
}

function cleanInstructions(instructions) {
  return Array.isArray(instructions)
    ? instructions.map(x => String(x || '').trim()).filter(Boolean)
    : [];
}

// Normalizza senza mutare l'input. Gli id di portata non sono chiavi esterne:
// devono soltanto essere unici dentro la ricetta.
export function normalizeCourses(courses) {
  if (!Array.isArray(courses)) return [];
  const seen = new Set();
  const out = [];
  for (let i = 0; i < courses.length; i++) {
    const raw = courses[i] || {};
    const role = ROLE_IDS.has(raw.role) ? raw.role : 'single';
    let id = String(raw.id || `${role}_${i + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_');
    if (!id) id = `${role}_${i + 1}`;
    while (seen.has(id)) id += '_2';
    seen.add(id);
    const ingredients = cleanIngredients(raw.ingredients);
    const instructions = cleanInstructions(raw.instructions);
    // Conserviamo anche portate temporaneamente vuote: nell'editor servono per
    // organizzare il pasto e non alterano nessun totale.
    out.push({
      id,
      role,
      name: String(raw.name || courseLabel(role)).trim() || courseLabel(role),
      ingredients,
      ...(instructions.length ? { instructions } : {}),
    });
  }
  return out;
}

export function flattenCourseIngredients(courses) {
  const out = {};
  for (const course of normalizeCourses(courses)) {
    for (const [pid, qty] of Object.entries(course.ingredients)) {
      out[pid] = (out[pid] || 0) + qty;
    }
  }
  return out;
}

// Accessor canonico usato da nutrizione, fabbisogno e consumo. Se una ricetta
// ha portate, queste vincono; altrimenti il vecchio oggetto piatto resta valido.
export function recipeIngredientTotals(recipe) {
  const courses = normalizeCourses(recipe?.courses);
  return courses.length ? flattenCourseIngredients(courses) : cleanIngredients(recipe?.ingredients);
}

// Per la UI una ricetta legacy appare come un solo "Piatto unico", senza
// riscriverla automaticamente nel localStorage.
export function recipeCourseList(recipe) {
  const courses = normalizeCourses(recipe?.courses);
  if (courses.length) return courses;
  const ingredients = cleanIngredients(recipe?.ingredients);
  return [{
    id: 'single_1',
    role: 'single',
    name: 'Piatto unico',
    ingredients,
  }];
}

export function recipeInstructions(recipe) {
  const override = cleanInstructions(recipe?.instructionsOverride);
  if (override.length) return override;
  const direct = cleanInstructions(recipe?.instructions);
  if (direct.length) return direct;
  const out = [];
  for (const course of normalizeCourses(recipe?.courses)) {
    for (const step of cleanInstructions(course.instructions)) out.push(step);
  }
  return out;
}

// Sincronizza i campi compatibili prima di salvare una ricetta strutturata.
export function withRecipeCourses(recipe, courses) {
  const normalized = normalizeCourses(courses);
  const next = { ...recipe, courses: normalized };
  next.ingredients = flattenCourseIngredients(normalized);
  const courseSteps = normalized.flatMap(c => cleanInstructions(c.instructions));
  if ((!Array.isArray(next.instructions) || !next.instructions.length) && courseSteps.length) {
    next.instructions = courseSteps;
  }
  return next;
}

export function cloneCourses(courses) {
  return normalizeCourses(courses).map(c => ({
    ...c,
    ingredients: { ...c.ingredients },
    ...(c.instructions ? { instructions: [...c.instructions] } : {}),
  }));
}
