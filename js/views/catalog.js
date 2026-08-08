// Modali condivise per creare/modificare alimenti e correggere una scorta dopo
// un conteggio reale. Non stimano quantità: il valore di dispensa viene sempre
// digitato esplicitamente dall'utente.
import {
  state, save, product, createManualProduct, updateManualProduct,
  archiveManualProduct, manualProductUnitLocked, setManualStock, recordForgottenPurchase,
} from '../core/store.js';
import { esc, fmtQty, openModal, closeModal } from '../core/dom.js';

const NUTRITION_FIELDS = [
  ['kcal', 'kcal'],
  ['protein', 'Proteine (g)'],
  ['carbs', 'Carboidrati (g)'],
  ['fiber', 'Fibre (g)'],
  ['satFat', 'Grassi saturi (g)'],
];

// Metadati effimeri della transazione UI: il valore restituito dalle modali resta
// sempre il normale `product|null`, quindi i chiamanti storici non cambiano. Il
// WeakMap evita inoltre di serializzare dettagli di interfaccia nello stato.
const foodProductTransactions = new WeakMap();

export function foodProductTransactionMeta(value) {
  return value && typeof value === 'object' ? foodProductTransactions.get(value) || null : null;
}

function rememberFoodProductTransaction(productValue, meta) {
  if (productValue && typeof productValue === 'object') foodProductTransactions.set(productValue, Object.freeze({ ...meta }));
  return productValue;
}

// Transazione condivisa da catalogo, Spesa ed editor ricette. Se esiste una
// scorta iniziale ne richiede la provenienza; un acquisto dimenticato richiede
// anche il totale reale e viene registrato senza sommare la scorta una seconda volta.
export function createFoodProductTransaction(input = {}, { week = state.ui?.week || 1 } = {}) {
  const rawStock = input.initialStock ?? input.stockQty ?? 0;
  const initialStock = +rawStock;
  if (!Number.isFinite(initialStock) || initialStock < 0) {
    return { ok: false, code: 'stock', reason: 'La quantità iniziale non è valida.' };
  }
  if (!Number.isInteger(initialStock)) {
    return { ok: false, code: 'stock-integer', reason: 'La quantità iniziale deve essere un numero intero.' };
  }
  const requestedSource = String(input.stockSource ?? '').trim();
  const stockSource = initialStock > 0 ? requestedSource : 'none';
  if (requestedSource === 'purchase' && !(initialStock > 0)) {
    return { ok: false, code: 'stock-quantity', reason: 'Per registrare un acquisto dimenticato inserisci la quantità realmente acquistata e presente.' };
  }
  if (initialStock > 0 && !['opening', 'purchase'].includes(stockSource)) {
    return { ok: false, code: 'stock-source', reason: 'Indica se la scorta già presente è una giacenza precedente o un acquisto dimenticato.' };
  }
  const totalPaid = input.totalPaid;
  if (stockSource === 'purchase' && (totalPaid === '' || !Number.isFinite(+totalPaid) || +totalPaid < 0)) {
    return { ok: false, code: 'stock-amount', reason: 'Inserisci il totale realmente pagato per l’acquisto dimenticato.' };
  }
  const created = createManualProduct({ ...input, initialStock });
  if (!created.ok) return created;
  let purchaseLine = null;
  if (stockSource === 'purchase') {
    const ledger = recordForgottenPurchase(created.product.id, initialStock, +totalPaid, week);
    if (!ledger.ok) return ledger;
    purchaseLine = ledger.line;
  }
  const transaction = {
    action: 'created',
    stockSource,
    initialStock: Math.round(initialStock),
    totalPaid: stockSource === 'purchase' ? +totalPaid : null,
    purchaseRecorded: !!purchaseLine,
    purchaseLineId: purchaseLine?.id || null,
    week: Math.min(4, Math.max(1, Math.round(+week || 1))),
  };
  rememberFoodProductTransaction(created.product, transaction);
  return { ok: true, product: created.product, transaction };
}

export function stockSourceFromSelect(select) {
  return select?.value ?? '';
}

function settleOnClose(modal, finish) {
  modal.addEventListener('click', ev => {
    if (ev.target === modal || ev.target.closest('[data-modal-close]')) finish(null);
  });
  modal.addEventListener('keydown', ev => { if (ev.key === 'Escape') finish(null); });
}

function showError(modal, message) {
  const el = modal.querySelector('[data-catalog-error]');
  if (!el) return;
  el.textContent = message || 'Operazione non riuscita.';
  el.hidden = false;
}

function selectedProduct(options) {
  if (typeof options === 'string') return product(options);
  if (options?.product?.id) return product(options.product.id) || options.product;
  if (options?.pid) return product(options.pid);
  if (options?.id && product(options.id)) return product(options.id);
  return null;
}

// Risolve con il prodotto creato/modificato, oppure null se la modal viene chiusa.
export function openFoodProductModal(options = {}) {
  const existing = selectedProduct(options);
  const editing = !!existing;
  const lockedUnit = editing && manualProductUnitLocked(existing.id);
  const categories = [...new Set(state.products.filter(p => !p.archived).map(p => p.category).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));
  const initial = {
    name: existing?.name || options.prefillName || options.name || '',
    category: existing?.category || options.category || 'Altro',
    unit: existing?.unit || options.unit || 'g',
    packQty: existing?.packQty || options.packQty || 100,
    price: existing?.priceKnown === false ? '' : (existing?.price ?? options.price ?? ''),
    priceKnown: existing?.priceKnown === true || options.priceKnown === true,
    nutritionKnown: existing?.nutritionKnown === true || options.nutritionKnown === true,
    nutrition: { kcal: 0, protein: 0, carbs: 0, fiber: 0, satFat: 0, ...(existing?.nutrition || options.nutrition || {}) },
  };

  return new Promise(resolve => {
    let settled = false;
    const finish = value => {
      if (settled) return;
      settled = true;
      closeModal();
      resolve(value);
    };
    const modal = openModal(`
      <h3>${editing ? '✎ Modifica prodotto' : '＋ Nuovo prodotto alimentare'}</h3>
      <div class="modal-body catalog-modal">
        ${existing?.placeholder ? '<div class="notice warn"><div>Questo prodotto proviene da un vecchio dato non riconosciuto. Controlla nome, unità e valori prima di riattivarlo.</div></div>' : ''}
        ${existing?.archived && !existing?.placeholder ? '<div class="notice info"><div>Il prodotto è archiviato: resta disponibile nello storico ma non nei normali selettori.</div></div>' : ''}
        <div class="catalog-grid">
          <div class="field catalog-span-2"><label>Nome</label><input id="catalogName" maxlength="100" value="${esc(initial.name)}" placeholder="es. Cous cous integrale"></div>
          <div class="field"><label>Categoria</label><input id="catalogCategory" list="catalogCategories" value="${esc(initial.category)}" placeholder="es. Cereali e pane"><datalist id="catalogCategories">${categories.map(c => `<option value="${esc(c)}"></option>`).join('')}</datalist></div>
          <div class="field"><label>Unità</label><select id="catalogUnit" ${lockedUnit ? 'disabled' : ''}>
            ${[['g', 'grammi (g)'], ['ml', 'millilitri (ml)'], ['pz', 'pezzi (pz)']].map(([value, label]) => `<option value="${value}" ${initial.unit === value ? 'selected' : ''}>${label}</option>`).join('')}
          </select>${lockedUnit ? '<div class="faint">Bloccata perché il prodotto è già usato.</div>' : ''}</div>
          <div class="field"><label>Quantità confezione</label><input id="catalogPackQty" type="number" min="1" step="1" value="${initial.packQty}"></div>
          <div class="field"><label>Prezzo confezione (€)</label><input id="catalogPrice" type="number" min="0" step="0.01" value="${initial.price}" placeholder="da verificare"><div class="faint">Lascia vuoto se non lo conosci; la proiezione budget sara segnalata come incompleta.</div></div>
          ${editing ? '' : '<div class="field catalog-span-2"><label>Scorta iniziale realmente presente (facoltativa)</label><input id="catalogInitialStock" type="number" min="0" step="1" value="" placeholder="Inserisci solo la quantità che hai contato"><div class="faint">Lascia vuoto se non hai ancora controllato la dispensa.</div></div>'}
        </div>
        ${editing ? '' : `<div class="catalog-grid">
          <div class="field"><label>Origine della scorta iniziale</label><select id="catalogStockSource"><option value="">Scegli se inserisci una quantità…</option><option value="opening">Giacenza gia presente (non e una nuova spesa)</option><option value="purchase">Acquisto dimenticato dell'ultima spesa</option></select></div>
          <div class="field"><label>Totale realmente pagato, se acquistato</label><input id="catalogStockPaid" type="number" min="0" step="0.01" value="" placeholder="dato dello scontrino"></div>
        </div>`}
        <label class="catalog-check"><input id="catalogNutritionKnown" type="checkbox" ${initial.nutritionKnown ? 'checked' : ''}> Conosco i valori nutrizionali</label>
        <div class="catalog-nutrition ${initial.nutritionKnown ? '' : 'is-disabled'}" data-nutrition-fields>
          ${NUTRITION_FIELDS.map(([key, label]) => `<div class="field"><label>${esc(label)}${initial.unit === 'pz' ? ' / pezzo' : ' / 100'}</label><input type="number" min="0" step="0.1" data-nutrition="${key}" value="${initial.nutrition[key] || 0}" ${initial.nutritionKnown ? '' : 'disabled'}></div>`).join('')}
        </div>
        <div class="notice warn catalog-error" data-catalog-error hidden></div>
      </div>
      <div class="modal-actions catalog-actions">
        ${editing && !existing.archived ? '<button class="btn danger ghost" data-catalog-archive>Archivia</button>' : ''}
        ${editing && existing.archived && !existing.placeholder ? '<button class="btn secondary" data-catalog-reactivate>Riattiva</button>' : ''}
        <span class="catalog-actions-spacer"></span>
        <button class="btn ghost" data-catalog-cancel>Annulla</button>
        <button class="btn" data-catalog-save>${editing ? 'Salva modifiche' : 'Crea prodotto'}</button>
      </div>
    `);
    settleOnClose(modal, finish);

    modal.querySelector('#catalogNutritionKnown')?.addEventListener('change', ev => {
      const enabled = ev.target.checked;
      const area = modal.querySelector('[data-nutrition-fields]');
      area?.classList.toggle('is-disabled', !enabled);
      area?.querySelectorAll('input').forEach(input => { input.disabled = !enabled; });
    });

    modal.addEventListener('click', ev => {
      if (ev.target.closest('[data-catalog-cancel]')) { finish(null); return; }
      if (ev.target.closest('[data-catalog-archive]')) {
        const result = archiveManualProduct(existing.id);
        if (!result.ok) { showError(modal, result.reason); return; }
        save(); finish(result.product); return;
      }
      if (ev.target.closest('[data-catalog-reactivate]')) {
        const result = updateManualProduct(existing.id, { archived: false, placeholder: false });
        if (!result.ok) { showError(modal, result.reason); return; }
        save(); finish(result.product); return;
      }
      if (!ev.target.closest('[data-catalog-save]')) return;
      const known = !!modal.querySelector('#catalogNutritionKnown')?.checked;
      const nutrition = {};
      modal.querySelectorAll('[data-nutrition]').forEach(input => { nutrition[input.dataset.nutrition] = input.value; });
      const priceRaw = modal.querySelector('#catalogPrice')?.value ?? '';
      const value = {
        name: modal.querySelector('#catalogName')?.value,
        category: modal.querySelector('#catalogCategory')?.value,
        unit: modal.querySelector('#catalogUnit')?.value || existing?.unit,
        packQty: modal.querySelector('#catalogPackQty')?.value,
        price: priceRaw === '' ? 0 : priceRaw,
        priceKnown: priceRaw !== '',
        nutritionKnown: known,
        nutrition,
      };
      if (!editing) {
        const stock = modal.querySelector('#catalogInitialStock')?.value;
        value.initialStock = stock === '' ? 0 : stock;
        const source = stockSourceFromSelect(modal.querySelector('#catalogStockSource'));
        const paidRaw = modal.querySelector('#catalogStockPaid')?.value ?? '';
        value.stockSource = source;
        value.totalPaid = paidRaw;
      }
      const result = editing
        ? updateManualProduct(existing.id, { ...value, ...(existing.placeholder ? { placeholder: false, archived: false } : {}) })
        : createFoodProductTransaction(value, { week: options.week || state.ui?.week || 1 });
      if (!result.ok) { showError(modal, result.reason); return; }
      save(); finish(result.product);
    });
  });
}

// `missing` può essere una singola carenza o un array. Risolve true solo dopo
// che tutte le quantità totali realmente contate sono state inserite e salvate.
export function openStockShortageModal(missing, { title = 'Controlla la dispensa', message = '', week = state.ui?.week || 1 } = {}) {
  const items = (Array.isArray(missing) ? missing : [missing]).filter(x => x?.pid);
  if (!items.length) return Promise.resolve(false);
  return new Promise(resolve => {
    let settled = false;
    const finish = value => {
      if (settled) return;
      settled = true;
      closeModal();
      resolve(!!value);
    };
    const modal = openModal(`
      <h3>🧮 ${esc(title)}</h3>
      <div class="modal-body catalog-modal">
        ${message ? `<p style="margin-top:0">${esc(message)}</p>` : '<p style="margin-top:0">Conta quello che hai davvero e inserisci la quantità totale presente adesso. Il sistema non la stima automaticamente.</p>'}
        <div class="catalog-stock-list">
          ${items.map((m, index) => {
            const p = product(m.pid);
            const unit = p?.unit || m.unit || '';
            const have = Math.max(0, Math.round(state.pantry[m.pid] || 0));
            return `<div class="catalog-stock-row">
              <div><b>${esc(p?.name || m.name || m.pid)}</b><div class="faint">Registrati ${fmtQty(have, unit)}${Number.isFinite(+m.need) ? ` · per il pasto servono ${fmtQty(+m.need, unit)}` : ''}</div></div>
              <div class="field"><label>Quantità totale contata</label><div class="input-suffix"><input class="catalog-stock-input" data-index="${index}" data-pid="${esc(m.pid)}" type="number" min="0" step="1" value="" placeholder="dato reale"><span>${esc(unit)}</span></div></div>
              <div class="field"><label>Origine della correzione</label><select class="catalog-stock-source"><option value="opening">Giacenza gia presente</option><option value="purchase">Acquisto dimenticato dell'ultima spesa</option></select></div>
              <div class="field"><label>Quantità acquistata dimenticata</label><input class="catalog-stock-purchase-qty" type="number" min="0" step="1" value="" placeholder="solo se acquistata"></div>
              <div class="field"><label>Totale realmente pagato (€)</label><input class="catalog-stock-paid" type="number" min="0" step="0.01" value="" placeholder="dato dello scontrino"></div>
            </div>`;
          }).join('')}
        </div>
        <div class="notice warn catalog-error" data-catalog-error hidden></div>
      </div>
      <div class="modal-actions"><button class="btn ghost" data-stock-cancel>Annulla</button><button class="btn" data-stock-save>Salva quantità reali</button></div>
    `);
    settleOnClose(modal, finish);
    modal.addEventListener('click', ev => {
      if (ev.target.closest('[data-stock-cancel]')) { finish(false); return; }
      if (!ev.target.closest('[data-stock-save]')) return;
      const values = [...modal.querySelectorAll('.catalog-stock-input')].map(input => {
        const row = input.closest('.catalog-stock-row');
        const source = row?.querySelector('.catalog-stock-source')?.value || 'opening';
        const purchaseQtyRaw = row?.querySelector('.catalog-stock-purchase-qty')?.value ?? '';
        const paidRaw = row?.querySelector('.catalog-stock-paid')?.value ?? '';
        return { pid: input.dataset.pid, raw: input.value, qty: +input.value, source, purchaseQtyRaw, purchaseQty: +purchaseQtyRaw, paidRaw, paid: +paidRaw };
      });
      if (values.some(x => x.raw === '' || !Number.isFinite(x.qty) || x.qty < 0)) {
        showError(modal, 'Inserisci per ogni prodotto la quantità totale che hai realmente contato (anche 0).');
        return;
      }
      if (values.some(x => !product(x.pid))) {
        showError(modal, 'Un prodotto non è più presente nel catalogo: crealo o ripristinalo prima di correggere la scorta.');
        return;
      }
      if (values.some(x => x.source === 'purchase' && (x.purchaseQtyRaw === '' || !(x.purchaseQty > 0) || x.paidRaw === '' || !Number.isFinite(x.paid) || x.paid < 0))) {
        showError(modal, 'Per ogni acquisto dimenticato indica quantità acquistata e totale realmente pagato.');
        return;
      }
      for (const value of values) {
        const result = setManualStock(value.pid, value.qty, { reason: 'shortage-check' });
        if (!result.ok) { showError(modal, result.reason); return; }
        if (value.source === 'purchase') {
          const ledger = recordForgottenPurchase(value.pid, value.purchaseQty, value.paid, week);
          if (!ledger.ok) { showError(modal, ledger.reason); return; }
        }
      }
      save();
      finish(true);
    });
  });
}
