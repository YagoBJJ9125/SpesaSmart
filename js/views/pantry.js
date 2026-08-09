// Vista Dispensa: alimenti e casa&persona, con proiezione settimanale e controllo incrociato sulle modifiche manuali.
import { state, save, product, manualSetStock, setManualStock, productHasReferences } from '../core/store.js';
import { esc, fmtQty, fmtDate, fmtDateShort, fmtDayMonth, plur, todayISO, onAction, toast, confirmModal } from '../core/dom.js';
import { currentWeek, pantryProjection, weekCoverageSummary, weekStartISO, weekEndISO, shoppingTrip, activeLeftovers } from '../engine/planner.js';
import { householdProjection, hhManualSetStock, hhDef } from '../engine/household.js';
import { pieceLabel } from '../data/portions.js';
import { openFoodProductModal, openStockShortageModal } from './catalog.js';

function stockTag(have, need) {
  if (need <= 0) return { cls: 'mid', label: 'non serve questa sett.' };
  const ratio = have / need;
  if (have <= 0) return { cls: 'empty', label: 'esaurito' };
  if (ratio < 0.5) return { cls: 'low', label: 'scarso' };
  if (ratio < 1) return { cls: 'mid', label: 'parziale' };
  return { cls: 'high', label: 'sufficiente' };
}

// Riepilogo in cima alla dispensa: con quello che ho adesso arrivo a fine settimana?
function coverageCardHtml(week) {
  const today = todayISO();
  const trip = shoppingTrip(week);
  // La copertura segue il giro reale della spesa: se il giro è iniziato il 06/08
  // e oggi è il 09/08, si contano solo i pasti dal 09/08 fino al prossimo giro.
  const from = today >= trip.date && today < trip.nextDate ? today : trip.date;
  const sum = weekCoverageSummary(week, from);
  const ok = sum.fullyOk;
  const blocking = sum.notCovered;

  const line = (m) => `
    <div class="cov-line ${m.inList ? 'listed' : 'gap'}">
      <div>
        <b>${esc(m.name)}</b>
        <div class="faint">serve ${fmtQty(m.need, m.unit)} · hai ${fmtQty(m.have, m.unit)}${pieceLabel(m.pid, m.missing) ? ' · manca ' + esc(pieceLabel(m.pid, m.missing)) : ''}</div>
      </div>
      <div style="text-align:right">
        <div class="cov-missing">−${fmtQty(m.missing, m.unit)}</div>
        <span class="badge ${m.inList ? 'info' : 'danger'}">${m.inList ? 'in lista spesa' : m.partial ? 'in lista, ma poco' : 'non in lista'}</span>
        <button class="sub-link catalog-shortcut" data-action="resolveMissing" data-pid="${esc(m.pid)}" data-need="${m.need}">Conta / correggi</button>
      </div>
    </div>`;

  return `
  <div class="card cov-card ${ok ? 'ok' : blocking.length ? 'gap' : 'warn'}">
    <div class="row between">
      <h3 style="margin:0">${ok ? '✅ Copertura completa' : '⚠️ Manca qualcosa'} — settimana ${week}</h3>
      <span class="badge ${ok ? 'ok' : blocking.length ? 'danger' : 'warn'}">${ok ? 'tutto ok' : plur(sum.missing.length, 'prodotto', 'prodotti')}</span>
    </div>
    <div class="faint" style="margin-top:4px">
      Dal ${esc(fmtDateShort(sum.fromISO))} al ${esc(fmtDateShort(sum.toISO))} · ${sum.meals} pasti da preparare${trip.confirmed ? ` · spesa fatta il ${esc(fmtDayMonth(trip.date))}` : ''}
    </div>
    ${ok ? `
      <p style="font-size:.86rem;margin:10px 0 0">Hai in dispensa tutto quello che serve per i pasti rimasti di questa settimana. Non devi comprare altro per completare il piano.</p>`
    : `
      <div class="cov-lines">${sum.missing.slice(0, 8).map(line).join('')}</div>
      ${sum.missing.length > 8 ? `<div class="faint" style="margin-top:6px">…e altri ${sum.missing.length - 8} prodotti.</div>` : ''}
      <p style="font-size:.84rem;margin:10px 0 0">
        ${blocking.length
          ? `<b>${plur(blocking.length, 'prodotto non è coperto', 'prodotti non sono coperti')} nemmeno dalla lista della spesa</b>: ${blocking.length === 1 ? 'senza comprarlo' : 'senza comprarli'} non completi i pasti previsti.`
          : 'Tutti i buchi sono già nella lista della spesa di questa settimana: completa gli acquisti e la copertura torna piena.'}
      </p>
      <button class="btn secondary small" style="margin-top:10px" data-goto="shopping">🛒 Vai alla spesa</button>`}
  </div>`;
}

function foodRowHtml(row, leftoverByPid) {
  const p = row.p;
  const tag = stockTag(row.have, row.need);
  const hint = pieceLabel(p.id, row.have);
  const lo = leftoverByPid[p.id];
  return `
  <div class="pantry-item">
    <div>
      <div class="pname">${esc(p.name)} ${hint ? `<span class="faint">(${esc(hint)})</span>` : ''}
        ${p.manual ? '<span class="manual-badge">personalizzato</span>' : ''}
        ${p.archived ? '<span class="badge neutral">archiviato</span>' : ''}
        ${p.nutritionKnown === false ? '<span class="badge warn">nutrizione non nota</span>' : ''}
      </div>
      <div class="pmeta">Fabbisogno settimana: ${fmtQty(row.need, p.unit)} · Fine sett. senza spesa: <b style="color:${row.endNoBuy < 0 ? 'var(--danger)' : 'var(--text)'}">${fmtQty(row.endNoBuy, p.unit)}</b> · con spesa pianificata: ${fmtQty(row.endWithBuy, p.unit)}</div>
      <div class="stockbar">
        <span class="stock-tag ${tag.cls}">${tag.label}</span>
        ${row.subbedOut ? '<span class="badge info" style="margin-left:6px">sostituito questa sett.</span>' : ''}
        ${lo ? `<span class="badge warn" style="margin-left:6px">di cui ${fmtQty(lo, p.unit)} avanzati</span>` : ''}
      </div>
    </div>
    <div class="pctrl">
      <button class="btn icon ghost" data-action="foodDelta" data-pid="${p.id}" data-delta="${-Math.round(p.packQty * 0.25) || -10}">−</button>
      <input type="number" min="0" style="width:74px" value="${row.have}" data-change="foodSet" data-pid="${p.id}">
      <span class="faint">${esc(p.unit)}</span>
      <button class="btn icon ghost" data-action="foodDelta" data-pid="${p.id}" data-delta="${Math.round(p.packQty) || 10}">+</button>
      ${p.manual ? `<button class="btn icon ghost" data-action="editProduct" data-pid="${p.id}" title="Modifica prodotto">✎</button>` : ''}
    </div>
  </div>`;
}

function hhRowHtml(row) {
  const cls = row.empty ? 'empty' : row.low ? 'low' : (row.daysLeft && row.daysLeft > 20) ? 'high' : 'mid';
  const giorni = (n) => n === 1 ? 'ancora 1 giorno' : `ancora ${n} giorni`;
  const label = row.empty ? 'esaurito' : (row.daysLeft !== null ? giorni(row.daysLeft) : '—');
  return `
  <div class="pantry-item">
    <div>
      <div class="pname">${esc(row.def.name)}</div>
      <div class="pmeta">Scorta: ${String(row.stockUnits).replace('.', ',')} ${esc(row.def.unit)} · prossimo acquisto stimato: ${fmtDate(row.nextDue)}</div>
      <div class="stockbar"><span class="stock-tag ${cls}">${label}</span> ${row.plannedThisWeek ? '<span class="badge info" style="margin-left:6px">in lista questa sett.</span>' : ''}</div>
    </div>
    <div class="pctrl">
      <button class="btn icon ghost" data-action="hhDelta" data-id="${row.id}" data-delta="-1">−</button>
      <input type="number" min="0" step="0.1" style="width:64px" value="${row.h.stockPacks}" data-change="hhSet" data-id="${row.id}">
      <span class="faint">conf.</span>
      <button class="btn icon ghost" data-action="hhDelta" data-id="${row.id}" data-delta="1">+</button>
    </div>
  </div>`;
}

export function renderPantry(container) {
  if (!state.ui.week) state.ui.week = currentWeek();
  if (!state.ui.pantryTab) state.ui.pantryTab = 'food';
  const week = state.ui.week;
  const tab = state.ui.pantryTab;
  const q = (state.ui.pantrySearch || '').toLowerCase();
  const showArchived = !!state.ui.showArchivedProducts;
  const archivedCount = state.products.filter(p => p.kind !== 'household' && p.archived).length;
  const foodProducts = state.products.filter(p => p.kind !== 'household' && (showArchived || !p.archived || (state.pantry[p.id] || 0) > 0 || productHasReferences(p.id)));
  const foodCategories = [...new Set(foodProducts.map(p => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  if (!state.ui.pantryCategory || (state.ui.pantryCategory !== 'all' && !foodCategories.includes(state.ui.pantryCategory))) state.ui.pantryCategory = 'all';
  const category = state.ui.pantryCategory;

  container.innerHTML = `
    <div class="section-title"><h2>🥫 Dispensa</h2>${tab === 'food' ? '<button class="btn" data-action="newProduct">＋ Nuovo prodotto</button>' : ''}</div>
    <div class="pantry-tabs">
      <button class="pill ${tab === 'food' ? 'active' : ''}" data-action="setTab" data-tab="food">🍽 Alimenti</button>
      <button class="pill ${tab === 'household' ? 'active' : ''}" data-action="setTab" data-tab="household">🧴 Casa &amp; persona</button>
    </div>

    ${tab === 'food' ? `
      <div class="pill-select" style="margin-bottom:10px">
        ${[1, 2, 3, 4].map(w => `
          <button class="pill ${w === week ? 'active' : ''}" data-action="setWeek" data-week="${w}">
            Settimana ${w}
            <span class="sub">${esc(fmtDayMonth(weekStartISO(w)))} – ${esc(fmtDayMonth(weekEndISO(w)))}</span>
          </button>`).join('')}
      </div>
      ${coverageCardHtml(week)}
      <div class="pantry-catalog-tools" style="margin-top:12px">
        <input class="pantry-search" placeholder="Cerca prodotto…" value="${esc(state.ui.pantrySearch || '')}" data-change="search">
        <select data-change="foodCategory" aria-label="Filtra categoria">
          <option value="all">Tutte le categorie</option>
          ${foodCategories.map(c => `<option value="${esc(c)}" ${category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
        </select>
      </div>
      ${archivedCount ? `<button class="sub-link" style="margin:7px 0 10px" data-action="toggleArchived">${showArchived ? 'Nascondi prodotti archiviati' : `Mostra prodotti archiviati (${archivedCount})`}</button>` : ''}
      <div id="pantryList"></div>
    ` : `
      <input class="pantry-search" placeholder="Cerca articolo…" value="${esc(state.ui.pantrySearch || '')}" data-change="search">
      <div id="pantryList"></div>
    `}
  `;

  const list = container.querySelector('#pantryList');
  if (tab === 'food') {
    const proj = pantryProjection(week);
    const rows = Object.values(proj)
      .filter(r => showArchived || !r.p.archived || r.have > 0 || productHasReferences(r.pid))
      .filter(r => category === 'all' || r.p.category === category)
      .filter(r => !q || `${r.p.name} ${r.p.category}`.toLowerCase().includes(q))
      .sort((a, b) => a.p.category.localeCompare(b.p.category) || a.p.name.localeCompare(b.p.name));
    const leftoverByPid = {};
    for (const l of activeLeftovers()) leftoverByPid[l.pid] = (leftoverByPid[l.pid] || 0) + l.remaining;
    const groups = {};
    for (const row of rows) (groups[row.p.category || 'Altro'] ||= []).push(row);
    list.innerHTML = Object.entries(groups).map(([cat, items]) => `
      <section class="pantry-category"><h3>${esc(cat)}</h3>${items.map(r => foodRowHtml(r, leftoverByPid)).join('')}</section>`).join('')
      || '<div class="empty-state">Nessun prodotto trovato.</div>';
  } else {
    const rows = householdProjection(week).filter(r => !q || r.def.name.toLowerCase().includes(q));
    list.innerHTML = rows.map(hhRowHtml).join('') || '<div class="empty-state">Nessun articolo attivo. Attivali dalla sezione Casa &amp; persona.</div>';
  }

  container.querySelectorAll('[data-goto]').forEach(b => b.addEventListener('click', () => window.SpesaSmart.goTo(b.dataset.goto)));

  wire(container);
}

function wire(container) {
  // Ricerca reattiva: onAction gestisce il cambio al blur, ma qui filtriamo
  // già a ogni carattere mantenendo focus e cursore nel campo.
  container.querySelectorAll('input[data-change="search"]').forEach((input) => {
    input.addEventListener('input', () => {
      const value = input.value;
      const caret = input.selectionStart ?? value.length;
      if (state.ui.pantrySearch === value) return;
      state.ui.pantrySearch = value;
      save();
      renderPantry(container);
      const next = container.querySelector('input[data-change="search"]');
      if (next) {
        next.focus({ preventScroll: true });
        const pos = Math.min(caret, next.value.length);
        next.setSelectionRange(pos, pos);
      }
    });
  });

  onAction(container, {
    setTab: (ds) => { state.ui.pantryTab = ds.tab; save(); renderPantry(container); },
    setWeek: (ds) => { state.ui.week = +ds.week; save(); renderPantry(container); },
    toggleArchived: () => { state.ui.showArchivedProducts = !state.ui.showArchivedProducts; save(); renderPantry(container); },
    newProduct: async () => {
      const created = await openFoodProductModal();
      if (!created) return;
      toast(`${esc(created.name)} aggiunto alla dispensa.`, 'ok');
      renderPantry(container);
    },
    editProduct: async (ds) => {
      const updated = await openFoodProductModal(ds.pid);
      if (!updated) return;
      toast(updated.archived ? 'Prodotto archiviato.' : 'Prodotto aggiornato.', 'ok');
      renderPantry(container);
    },
    resolveMissing: async (ds) => {
      const p = product(ds.pid);
      if (!p) { toast('Prodotto non trovato nel catalogo.', 'warn'); return; }
      const ok = await openStockShortageModal({ pid: p.id, name: p.name, unit: p.unit, need: +ds.need || 0, have: state.pantry[p.id] || 0 }, {
        title: `Controlla ${p.name}`,
        message: 'Inserisci la quantità totale che hai contato fisicamente in dispensa.',
      });
      if (!ok) return;
      toast('Scorta reale registrata.', 'ok');
      renderPantry(container);
    },
    foodDelta: (ds) => {
      const result = setManualStock(ds.pid, (state.pantry[ds.pid] || 0) + (+ds.delta), { reason: 'pantry-stepper' });
      if (!result.ok) { toast(result.reason, 'warn'); return; }
      save(); renderPantry(container);
    },
    hhDelta: (ds) => {
      const h = state.household.items[ds.id];
      if (!h) return;
      h.stockPacks = Math.max(0, +(h.stockPacks + (+ds.delta)).toFixed(2));
      save(); renderPantry(container);
    },

    search: (ds, el) => {
      if (state.ui.pantrySearch === el.value) return;
      state.ui.pantrySearch = el.value;
      save();
      renderPantry(container);
    },
    foodCategory: (ds, el) => { state.ui.pantryCategory = el.value || 'all'; save(); renderPantry(container); },

    foodSet: async (ds, el) => {
      const pid = ds.pid;
      const val = Math.max(0, +el.value || 0);
      const guard = manualSetStock(pid, val, false);
      if (guard) {
        const p = product(pid);
        const ok = await confirmModal({
          title: 'Valore diverso da quello atteso',
          body: `In base alla spesa e ai pasti registrati, in dispensa dovresti avere circa <b>${fmtQty(guard.expected, p.unit)}</b> di ${esc(p.name)}. Vuoi forzare il valore a <b>${fmtQty(guard.value, p.unit)}</b>?`,
          okLabel: 'Forza il valore', danger: true,
        });
        if (ok) { manualSetStock(pid, val, true); save(); toast('Valore forzato manualmente.', 'warn'); }
      } else { save(); }
      renderPantry(container);
    },

    hhSet: async (ds, el) => {
      const val = Math.max(0, +el.value || 0);
      const guard = hhManualSetStock(ds.id, val, false);
      if (guard) {
        const name = hhDef(ds.id)?.name || ds.id;
        const ok = await confirmModal({
          title: 'Valore diverso da quello atteso',
          body: `In base agli acquisti registrati dovresti avere circa <b>${guard.expected}</b> confezioni di ${esc(name)}. Vuoi forzare il valore a <b>${guard.value}</b>?`,
          okLabel: 'Forza il valore', danger: true,
        });
        if (ok) { hhManualSetStock(ds.id, val, true); save(); toast('Valore forzato manualmente.', 'warn'); }
      } else { save(); }
      renderPantry(container);
    },
  });
}
