// Editor delle ricette organizzato per portate. Mantiene un totale aggregato
// unico per nutrizione, dispensa e spesa, ma rende espliciti primo, secondo e
// contorno nella composizione e nella lettura del pasto.
import { state, save } from '../core/store.js';
import { esc, eur, fmtQty, openModal, closeModal, confirmModal, toast, fmtDayMonth } from '../core/dom.js';
import { pieceLabel } from '../data/portions.js';
import { SLOT_LABELS } from '../data/plan.js';
import { isConsumed, recipeNutrition } from '../engine/calc.js';
import {
  mealRecipe, mealKcal, mealAvailability, saveCustomRecipe,
  mealVarietyConflict, dayName, isoForDay,
} from '../engine/planner.js';
import {
  COURSE_ROLES, courseLabel, recipeCourseList, recipeIngredientTotals,
  recipeInstructions, cloneCourses, withRecipeCourses,
} from '../engine/recipe-structure.js';
import { createFoodProductTransaction, openStockShortageModal } from './catalog.js';

const MAIN_ROLES = ['single', 'first', 'second', 'side', 'extra'];

// Punto unico e testabile per la creazione inline: applica le stesse regole del
// catalogo su provenienza della scorta e acquisti dimenticati.
export function createRecipeIngredientProduct(input, week = state.ui?.week || 1) {
  return createFoodProductTransaction(input, { week });
}

function qtyStep(p) {
  if (p?.unit === 'pz') return 1;
  if (p?.category === 'Frutta secca') return 5;
  return 10;
}

function recommendedQty(p) {
  if (!p) return 10;
  if (p.unit === 'pz') return 1;
  if (p.category === 'Frutta secca') return 30;
  if (p.category === 'Frutta') return 150;
  if (p.category === 'Verdura') return 100;
  if (/carne|pesce|proteine/i.test(p.category)) return 120;
  return p.unit === 'ml' ? 100 : 50;
}

function qtyOptions(p, current) {
  const step = qtyStep(p), rec = recommendedQty(p);
  return [...new Set([
    step,
    Math.max(step, Math.round(rec / 2 / step) * step),
    rec,
    Math.round(rec * 1.5 / step) * step,
    rec * 2,
    Math.max(step, Math.round(+current || rec)),
  ])].filter(q => q > 0).sort((a, b) => a - b);
}

function activeFoodProducts() {
  return state.products.filter(p => p.kind !== 'household' && !p.archived);
}

function ensureEditorCourses(base) {
  const courses = cloneCourses(recipeCourseList(base));
  const wanted = base.cat === 'Pranzo/Cena' ? MAIN_ROLES : ['single', 'extra'];
  for (const role of wanted) {
    if (!courses.some(c => c.role === role)) {
      courses.push({ id: `${role}_${courses.length + 1}`, role, name: courseLabel(role), ingredients: {} });
    }
  }
  return courses;
}

function courseFor(draft, courseId) {
  return draft.courses.find(c => c.id === courseId) || draft.courses[0];
}

function totalDraftIngredients(draft) {
  return recipeIngredientTotals(withRecipeCourses({}, draft.courses));
}

function findIngredientCourse(draft, pid) {
  return draft.courses.find(c => c.ingredients?.[pid]);
}

function roleOptions(selected) {
  return COURSE_ROLES.map(r => `<option value="${r.id}" ${r.id === selected ? 'selected' : ''}>${esc(r.label)}</option>`).join('');
}

function uniqueCourseForRole(draft, role) {
  let course = draft.courses.find(c => c.role === role);
  if (!course) {
    course = { id: `${role}_${draft.courses.length + 1}`, role, name: courseLabel(role), ingredients: {} };
    draft.courses.push(course);
  }
  return course;
}

function varietyMessage(conflict, currentDay) {
  if (!conflict) return '';
  const where = conflict.dayIdx === currentDay ? 'nello stesso giorno'
    : conflict.dayIdx < currentDay ? 'nel giorno precedente' : 'nel giorno successivo';
  return `${conflict.products.join(', ')} è già presente ${where}`;
}

function productCreatorHtml(draft) {
  const n = draft.newProduct;
  if (!n.open) return '';
  return `
    <div class="course-product-create">
      <div class="row between"><b>Nuovo alimento</b><button class="sub-link" data-new-cancel>annulla</button></div>
      <div class="settings-grid" style="margin-top:8px">
        <div class="field"><label>Nome</label><input id="newProdName" value="${esc(n.name)}" placeholder="es. Insalata valeriana"></div>
        <div class="field"><label>Categoria</label><input id="newProdCategory" value="${esc(n.category)}" placeholder="Verdura"></div>
        <div class="field"><label>Unità</label><select id="newProdUnit">
          ${['g', 'ml', 'pz'].map(u => `<option value="${u}" ${u === n.unit ? 'selected' : ''}>${u}</option>`).join('')}
        </select></div>
        <div class="field"><label>Formato confezione</label><input id="newProdPack" type="number" min="1" value="${n.packQty}"></div>
        <div class="field"><label>Prezzo confezione €</label><input id="newProdPrice" type="number" min="0" step="0.01" value="${n.price}"></div>
        <div class="field"><label>Quantità già in dispensa</label><input id="newProdStock" type="number" min="0" value="${n.stock}" placeholder="solo quantità realmente contata"></div>
        <div class="field"><label>Origine della scorta</label><select id="newProdStockSource">
          <option value="" ${!n.stockSource ? 'selected' : ''}>Scegli se inserisci una quantità…</option>
          <option value="opening" ${n.stockSource === 'opening' ? 'selected' : ''}>Giacenza precedente</option>
          <option value="purchase" ${n.stockSource === 'purchase' ? 'selected' : ''}>Acquisto dimenticato</option>
        </select></div>
        <div class="field"><label>Totale realmente pagato €</label><input id="newProdTotalPaid" type="number" min="0" step="0.01" value="${n.totalPaid}" placeholder="obbligatorio se acquistato"></div>
        <div class="field"><label>kcal per ${n.unit === 'pz' ? 'pezzo' : '100 ' + n.unit}</label><input id="newProdKcal" type="number" min="0" step="0.1" value="${n.kcal}"></div>
        <div class="field"><label>Proteine</label><input id="newProdProtein" type="number" min="0" step="0.1" value="${n.protein}"></div>
        <div class="field"><label>Carboidrati</label><input id="newProdCarbs" type="number" min="0" step="0.1" value="${n.carbs}"></div>
        <div class="field"><label>Fibre</label><input id="newProdFiber" type="number" min="0" step="0.1" value="${n.fiber}"></div>
        <div class="field"><label>Grassi saturi</label><input id="newProdSatFat" type="number" min="0" step="0.1" value="${n.satFat}"></div>
      </div>
      <div class="notice info" style="margin-top:8px"><div>I valori nutrizionali mantengono corretto il bilancio calorico. Se non li conosci, crea il prodotto dalla Dispensa e completali prima di usarlo in un pasto.</div></div>
      <button class="btn secondary" data-new-save style="margin-top:8px">Crea e aggiungi alla portata</button>
    </div>`;
}

function syncNewProduct(m, draft) {
  const n = draft.newProduct;
  if (!n.open) return;
  const read = (id, fallback = '') => m.querySelector('#' + id)?.value ?? fallback;
  n.name = read('newProdName', n.name);
  n.category = read('newProdCategory', n.category);
  n.unit = read('newProdUnit', n.unit);
  n.packQty = read('newProdPack', n.packQty);
  n.price = read('newProdPrice', n.price);
  n.stock = read('newProdStock', n.stock);
  n.stockSource = read('newProdStockSource', n.stockSource);
  n.totalPaid = read('newProdTotalPaid', n.totalPaid);
  n.kcal = read('newProdKcal', n.kcal);
  n.protein = read('newProdProtein', n.protein);
  n.carbs = read('newProdCarbs', n.carbs);
  n.fiber = read('newProdFiber', n.fiber);
  n.satFat = read('newProdSatFat', n.satFat);
}

export function openRecipeEditor(dayIdx, slot, person, container, rerenderPlanner) {
  const base = mealRecipe(dayIdx, slot, person);
  if (!base) return;
  const draft = {
    name: base.nameOverride || base.name,
    time: base.time || 15,
    instructions: recipeInstructions(base),
    courses: ensureEditorCourses(base),
    query: '', category: 'all', addPid: '', addQty: 30, addRole: base.cat === 'Pranzo/Cena' ? 'side' : 'single',
    newProduct: { open: false, name: '', category: 'Altro', unit: 'g', packQty: 500, price: '', stock: '', stockSource: '', totalPaid: '', kcal: '', protein: 0, carbs: 0, fiber: 0, satFat: 0 },
  };
  const baseKcal = recipeNutrition(base, 1).kcal || 1;
  const scale = mealKcal(dayIdx, slot, person) / baseKcal;
  const who = person === 'f' ? state.settings.profileF : state.settings.profileE;

  let m;
  const syncControls = () => {
    if (!m) return;
    const name = m.querySelector('#recName')?.value;
    if (name !== undefined) draft.name = name;
    const query = m.querySelector('#edSearch')?.value;
    if (query !== undefined) draft.query = query;
    const category = m.querySelector('#edCategory')?.value;
    if (category) draft.category = category;
    const addPid = m.querySelector('#edAdd')?.value;
    if (addPid) draft.addPid = addPid;
    const addQty = +m.querySelector('#edQty')?.value;
    if (addQty > 0) draft.addQty = addQty;
    const addRole = m.querySelector('#edRole')?.value;
    if (addRole) draft.addRole = addRole;
    syncNewProduct(m, draft);
  };

  const body = () => {
    const products = activeFoodProducts();
    const categories = [...new Set(products.map(p => p.category))].sort((a, b) => a.localeCompare(b));
    const totals = totalDraftIngredients(draft);
    const nut = recipeNutrition({ ingredients: totals }, 1);
    const query = draft.query.trim().toLocaleLowerCase('it');
    const options = products
      .filter(p => !totals[p.id])
      .filter(p => draft.category === 'all' || p.category === draft.category)
      .filter(p => !query || `${p.name} ${p.category}`.toLocaleLowerCase('it').includes(query))
      .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
    if (!options.some(p => p.id === draft.addPid)) {
      draft.addPid = options[0]?.id || '';
      if (draft.addPid) draft.addQty = recommendedQty(options[0]);
    }
    const addProduct = products.find(p => p.id === draft.addPid);
    const addAfter = addProduct ? Math.max(0, (state.pantry[addProduct.id] || 0) - Math.round(draft.addQty * scale)) : 0;
    return `
      <h3>✎ Organizza e personalizza il pasto</h3>
      <div class="modal-body">
        <p style="margin-top:0" class="faint">${esc(SLOT_LABELS[slot])} di ${esc(dayName(dayIdx).toLowerCase())} ${esc(fmtDayMonth(isoForDay(dayIdx)))} · <b>${esc(who)}</b></p>
        <div class="field"><label>Nome del pasto completo</label><input id="recName" value="${esc(draft.name)}"></div>
        <div class="notice info" style="margin:8px 0"><div>Primo, secondo e contorno restano separati nella ricetta, ma calorie, dispensa e spesa sommano sempre le quantità una sola volta.</div></div>
        <div class="course-editor-list">
          ${draft.courses.map(course => {
            const entries = Object.entries(course.ingredients || {});
            return `
              <section class="course-card ${entries.length ? '' : 'empty'}" data-course="${esc(course.id)}">
                <div class="row between"><h4>${esc(courseLabel(course.role))}</h4><span class="badge neutral">${entries.length} ${entries.length === 1 ? 'ingrediente' : 'ingredienti'}</span></div>
                ${entries.map(([pid, q]) => {
                  const p = state.products.find(x => x.id === pid);
                  const served = Math.round(q * scale);
                  const available = state.pantry[pid] || 0;
                  const after = Math.max(0, available - served);
                  const step = qtyStep(p);
                  return `
                    <div class="ed-row course-ing-row">
                      <div style="flex:1 1 140px;min-width:0">
                        <div style="font-weight:800;font-size:.84rem">${esc(p?.name || pid)}${p?.nutritionKnown === false ? ' <span class="badge warn">valori nutrizionali mancanti</span>' : ''}</div>
                        <div class="faint">${pieceLabel(pid, q) ? esc(pieceLabel(pid, q)) : ''}${scale > 1.01 ? ` · in tavola ${fmtQty(served, p?.unit || '')}` : ''}</div>
                        <div class="stock-preview ${available < served ? 'low' : ''}">Dispensa: <strong>${fmtQty(available, p?.unit || '')}</strong> → dopo <strong>${fmtQty(after, p?.unit || '')}</strong></div>
                      </div>
                      <div class="qty-stepper">
                        <button class="btn icon ghost" type="button" data-adjust="${esc(pid)}" data-course-id="${esc(course.id)}" data-delta="-${step}">−</button>
                        <div class="input-suffix"><input type="number" min="0" step="${step}" value="${q}" data-ing="${esc(pid)}" data-course-id="${esc(course.id)}"><span>${esc(p?.unit || '')}</span></div>
                        <button class="btn icon secondary" type="button" data-adjust="${esc(pid)}" data-course-id="${esc(course.id)}" data-delta="${step}">+</button>
                      </div>
                      <select class="course-move" data-move="${esc(pid)}" data-from-course="${esc(course.id)}" aria-label="Sposta in un'altra portata">${roleOptions(course.role)}</select>
                      <button class="btn icon ghost" data-del="${esc(pid)}" data-course-id="${esc(course.id)}" title="Togli">✕</button>
                    </div>`;
                }).join('') || '<div class="faint course-empty">Nessun ingrediente in questa portata.</div>'}
              </section>`;
          }).join('')}
        </div>
        <hr class="sep">
        <div class="ingredient-toolbar">
          <div class="field"><label>Cerca alimento</label><input id="edSearch" type="search" placeholder="es. insalata, pollo, mandorle…" value="${esc(draft.query)}"></div>
          <div class="field"><label>Categoria</label><select id="edCategory"><option value="all">Tutte le categorie</option>${categories.map(c => `<option value="${esc(c)}" ${c === draft.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
        </div>
        <div class="add-product-form" style="margin-top:8px">
          <div class="field"><label>Ingrediente</label><select id="edAdd">${options.length ? options.map(p => `<option value="${p.id}" ${p.id === draft.addPid ? 'selected' : ''}>${esc(p.category)} · ${esc(p.name)}</option>`).join('') : '<option value="">Nessun risultato</option>'}</select></div>
          <div class="field"><label>Portata</label><select id="edRole">${roleOptions(draft.addRole)}</select></div>
          <div class="field" style="min-width:150px"><label>Quantità</label><div class="qty-stepper"><button class="btn icon ghost" type="button" data-add-adjust="-${qtyStep(addProduct)}">−</button><select id="edQty">${qtyOptions(addProduct, draft.addQty).map(q => `<option value="${q}" ${q === draft.addQty ? 'selected' : ''}>${fmtQty(q, addProduct?.unit || '')}</option>`).join('')}</select><button class="btn icon secondary" type="button" data-add-adjust="${qtyStep(addProduct)}">+</button></div>${addProduct ? `<div class="stock-preview ${(state.pantry[addProduct.id] || 0) < draft.addQty ? 'low' : ''}">Dispensa: <strong>${fmtQty(state.pantry[addProduct.id] || 0, addProduct.unit)}</strong> → dopo <strong>${fmtQty(addAfter, addProduct.unit)}</strong></div>` : ''}</div>
          <button class="btn secondary" data-add ${addProduct ? '' : 'disabled'}>Aggiungi</button>
        </div>
        <button class="sub-link" data-new-open style="margin-top:8px">＋ Crea un alimento che non è nel catalogo</button>
        ${productCreatorHtml(draft)}
        <div class="ed-summary">Totale pasto: <b>${Math.round(nut.kcal)} kcal</b> · ${Math.round(nut.protein)} g proteine · ${eur(nut.cost)}${scale > 1.01 ? `<br><span class="faint">Con le kcal extra attive, in tavola diventa ${Math.round(nut.kcal * scale)} kcal.</span>` : ''}</div>
        <p class="faint">Salvando, fabbisogno, lista della spesa, dispensa e Segretario si aggiornano dalla stessa struttura.</p>
      </div>
      <div class="modal-actions"><button class="btn ghost" data-x="cancel">Annulla</button><button class="btn" data-x="save">Salva il pasto</button></div>`;
  };

  m = openModal(body());
  const rerender = () => {
    syncControls();
    m.querySelector('.modal').innerHTML = `<button class="modal-close" type="button" data-modal-close aria-label="Chiudi">×</button>${body()}`;
  };

  m.addEventListener('input', (ev) => {
    if (ev.target.id !== 'edSearch') return;
    draft.query = ev.target.value;
    rerender();
    const next = m.querySelector('#edSearch');
    next?.focus(); next?.setSelectionRange(draft.query.length, draft.query.length);
  });
  m.addEventListener('change', (ev) => {
    const ing = ev.target.closest('[data-ing]');
    if (ing) {
      const course = courseFor(draft, ing.dataset.courseId);
      const v = Math.max(0, Math.round(+ing.value || 0));
      if (v) course.ingredients[ing.dataset.ing] = v; else delete course.ingredients[ing.dataset.ing];
      rerender(); return;
    }
    const move = ev.target.closest('[data-move]');
    if (move) {
      const from = courseFor(draft, move.dataset.fromCourse);
      const qty = from.ingredients[move.dataset.move] || 0;
      delete from.ingredients[move.dataset.move];
      const to = uniqueCourseForRole(draft, move.value);
      to.ingredients[move.dataset.move] = (to.ingredients[move.dataset.move] || 0) + qty;
      rerender(); return;
    }
    if (['edCategory', 'edAdd', 'edQty', 'edRole'].includes(ev.target.id)) rerender();
  });

  m.addEventListener('click', async (ev) => {
    const del = ev.target.closest('[data-del]');
    if (del) { delete courseFor(draft, del.dataset.courseId).ingredients[del.dataset.del]; rerender(); return; }
    const adjust = ev.target.closest('[data-adjust]');
    if (adjust) {
      const course = courseFor(draft, adjust.dataset.courseId);
      const qty = Math.max(0, Math.round((course.ingredients[adjust.dataset.adjust] || 0) + +adjust.dataset.delta));
      if (qty) course.ingredients[adjust.dataset.adjust] = qty; else delete course.ingredients[adjust.dataset.adjust];
      rerender(); return;
    }
    const addAdjust = ev.target.closest('[data-add-adjust]');
    if (addAdjust) { syncControls(); draft.addQty = Math.max(1, Math.round(draft.addQty + +addAdjust.dataset.addAdjust)); rerender(); return; }
    if (ev.target.closest('[data-add]')) {
      syncControls();
      if (draft.addPid) uniqueCourseForRole(draft, draft.addRole).ingredients[draft.addPid] = Math.max(1, Math.round(draft.addQty));
      rerender(); return;
    }
    if (ev.target.closest('[data-new-open]')) {
      syncControls(); draft.newProduct.open = true; draft.newProduct.name = draft.query.trim(); draft.newProduct.category = draft.category === 'all' ? 'Altro' : draft.category; rerender(); return;
    }
    if (ev.target.closest('[data-new-cancel]')) { draft.newProduct.open = false; rerender(); return; }
    if (ev.target.closest('[data-new-save]')) {
      syncNewProduct(m, draft);
      const n = draft.newProduct;
      if (!n.name.trim()) { toast('Inserisci il nome del nuovo alimento.', 'warn'); return; }
      if (n.kcal === '') { toast('Inserisci almeno le kcal per mantenere corretto il bilancio.', 'warn'); return; }
      const result = createRecipeIngredientProduct({
        name: n.name, category: n.category, unit: n.unit, packQty: +n.packQty,
        price: +n.price || 0, priceKnown: n.price !== '', initialStock: n.stock === '' ? 0 : +n.stock,
        stockSource: n.stockSource, totalPaid: n.totalPaid, nutritionKnown: true,
        nutrition: { kcal: +n.kcal || 0, protein: +n.protein || 0, carbs: +n.carbs || 0, fiber: +n.fiber || 0, satFat: +n.satFat || 0 },
      }, state.ui?.week || 1);
      if (!result?.ok) { toast(esc(result?.reason || 'Prodotto non creato.'), 'warn'); return; }
      uniqueCourseForRole(draft, draft.addRole).ingredients[result.product.id] = Math.max(1, Math.round(draft.addQty || recommendedQty(result.product)));
      draft.newProduct.open = false; draft.query = ''; draft.addPid = '';
      save(); rerender(); toast('Alimento creato e aggiunto alla portata.', 'ok'); return;
    }
    const b = ev.target.closest('[data-x]');
    if (!b) return;
    if (b.dataset.x === 'cancel') { closeModal(); return; }
    syncControls();
    const structured = withRecipeCourses({ ingredients: {} }, draft.courses);
    if (!Object.keys(structured.ingredients).length) { toast('Aggiungi almeno un ingrediente.', 'warn'); return; }
    const unknown = Object.keys(structured.ingredients).map(pid => state.products.find(p => p.id === pid)).filter(p => p?.nutritionKnown === false);
    if (unknown.length) { toast(`Completa i valori nutrizionali di ${unknown.map(p => esc(p.name)).join(', ')} prima di salvare il pasto.`, 'warn', true); return; }
    const conflict = mealVarietyConflict(dayIdx, slot, person, structured);
    if (conflict) { toast(`Rotazione protetta: ${esc(varietyMessage(conflict, dayIdx))}.`, 'warn'); return; }
    const wasConsumed = isConsumed(dayIdx, slot, person);
    const payload = {
      name: draft.name, ingredients: structured.ingredients, courses: draft.courses,
      cat: base.cat, time: draft.time, instructions: draft.instructions,
    };
    if (!base.custom) {
      const saveRecipe = await confirmModal({
        title: 'Salvare come nuova ricetta?',
        body: `Questa è una ricetta preimpostata. Vuoi salvare le modifiche come <b>${esc(draft.name)}</b>? La ricetta originale resterà disponibile nel ricettario.`,
        okLabel: 'Salva nuova ricetta',
      });
      if (!saveRecipe) return;
    }
    let result = saveCustomRecipe(dayIdx, slot, person, payload, { detailed: true });
    if (!result.ok && result.code === 'stock' && result.missing?.length) {
      const corrected = await openStockShortageModal(result.missing, {
        title: 'Hai gia questi alimenti?',
        message: 'Per correggere un pasto gia consumato serve riallineare prima la quantita reale in dispensa.',
      });
      if (corrected) result = saveCustomRecipe(dayIdx, slot, person, payload, { detailed: true });
    }
    if (!result.ok) { toast(esc(result.reason || 'Non e stato possibile salvare il pasto.'), 'warn', true); rerenderPlanner(container); return; }
    closeModal();
    save();
    const availability = mealAvailability(dayIdx, slot, person);
    if (!wasConsumed && !availability.ok && availability.missing?.length) {
      const corrected = await openStockShortageModal(availability.missing, {
        title: 'Hai già questi alimenti?',
        message: 'Il pasto è salvato e le mancanze sono già entrate nella spesa. Se invece questi alimenti sono in casa, registra ora le quantità reali in dispensa.',
      });
      if (corrected) save();
    }
    toast('Pasto organizzato per portate: spesa, dispensa e Segretario aggiornati.', 'ok');
    rerenderPlanner(container);
  });
}

export function openRecipeModal(dayIdx, slot, person) {
  const r = mealRecipe(dayIdx, slot, person);
  if (!r) return;
  const scale = mealKcal(dayIdx, slot, person) / (recipeNutrition(r, 1).kcal || 1);
  const name = person === 'f' ? state.settings.profileF : state.settings.profileE;
  const courses = recipeCourseList(r).filter(c => Object.keys(c.ingredients || {}).length);
  const m = openModal(`
    <span class="badge ${person}">${esc(name)}</span>
    <h3>${esc(r.nameOverride || r.name)}</h3>
    <div class="modal-body">
      <div class="row" style="margin-bottom:8px">${(r.tags || []).map(t => `<span class="chip on">${esc(t)}</span>`).join('')}</div>
      <div class="recipe-courses">
        ${courses.map(course => `
          <section class="recipe-course">
            <h4>${esc(courseLabel(course.role))}</h4>
            <ul class="ing-list">${Object.entries(course.ingredients).map(([pid, q0]) => {
              const p = state.products.find(x => x.id === pid);
              const q = Math.round(q0 * scale);
              const hint = pieceLabel(pid, q, true);
              return `<li><span class="ing-name">${esc(p?.name || pid)}</span><span class="ing-qty">${fmtQty(q, p?.unit || '')}</span>${hint ? `<span class="ing-hint">${esc(hint)}</span>` : ''}</li>`;
            }).join('')}</ul>
          </section>`).join('')}
      </div>
      <p class="faint">Le equivalenze in pezzi sono indicative. Il totale delle portate è quello usato da calorie, dispensa e spesa.</p>
      <p style="margin-top:10px"><b>Preparazione:</b></p>
      <ol>${recipeInstructions(r).map(i => `<li>${esc(i)}</li>`).join('')}</ol>
      <p class="faint">${esc(r.source || '')}</p>
      <p class="faint">🧊 Conservazione: ${esc(r.storage || '—')}</p>
    </div>
    <div class="modal-actions"><button class="btn secondary" data-x="no">Chiudi</button></div>`);
  m.addEventListener('click', (ev) => { if (ev.target.closest('[data-x]')) closeModal(); });
}
