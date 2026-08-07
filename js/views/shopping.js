// Vista Spesa settimanale: righe da acquistare, sostituzioni, aggiunte manuali, budget combinato.
import { state, save, product } from '../core/store.js';
import { esc, eur, fmtQty, onAction, toast, confirmModal } from '../core/dom.js';
import {
  currentWeek, shoppingRows, setRowStatus, setRowPacks, substituteProduct, weekTotals,
  stockAlerts, addManualPurchase, removeManualPurchase,
} from '../engine/planner.js';
import { householdWeekSummary, cycleHouseholdRow, addManualHousehold, removeManualHousehold } from '../engine/household.js';

function statusLabel(s) { return s === 'bought' ? '✔ Nel carrello' : s === 'pantry' ? '📦 Già in dispensa' : '⬜ Da comprare'; }
function nextStatus(s) { return s === 'todo' ? 'bought' : s === 'bought' ? 'pantry' : 'todo'; }

function subSelector(row, week) {
  if (!row.subGroup) return '';
  const origPid = row.substitutedFrom[0] || row.pid;
  const members = row.subGroup.members.filter(id => product(id));
  if (members.length < 2) return '';
  return `
    <select class="sub-link" data-change="subProduct" data-week="${week}" data-orig="${origPid}" style="margin-top:4px;width:100%">
      ${members.map(id => `<option value="${id}" ${id === row.pid ? 'selected' : ''}>↔ ${esc(product(id).name)}</option>`).join('')}
    </select>`;
}

function rowHtml(row, week) {
  return `
  <div class="shop-row ${row.status}">
    <div>
      <div class="pname">${esc(row.p.name)} ${row.kind === 'manual' ? '<span class="manual-badge">manuale</span>' : ''}</div>
      <div class="pmeta">
        <span>Serve: ${fmtQty(row.need, row.p.unit)}</span>
        <span>In dispensa: ${fmtQty(row.have, row.p.unit)}</span>
        ${row.missing > 0 ? `<span class="badge warn">manca ${fmtQty(row.missing, row.p.unit)}</span>` : ''}
      </div>
      ${subSelector(row, week)}
    </div>
    <div class="pctrl">
      <div class="stepper">
        <button data-action="packDelta" data-key="${row.key}" data-week="${week}" data-delta="-1">−</button>
        <input type="number" min="0" value="${row.packs}" data-change="packSet" data-key="${row.key}" data-week="${week}">
        <button data-action="packDelta" data-key="${row.key}" data-week="${week}" data-delta="1">+</button>
      </div>
      <span class="muted" style="font-size:.72rem">${eur(row.cost)}</span>
      <button class="status-btn ${row.status}" data-action="cycleStatus" data-key="${row.key}" data-week="${week}">${statusLabel(row.status)}</button>
      ${row.kind === 'manual' ? `<button class="btn icon ghost" data-action="delManual" data-id="${row.key.slice(2)}" title="Rimuovi">✕</button>` : ''}
    </div>
  </div>`;
}

function hhRowHtml(r, week) {
  return `
  <div class="row between" style="padding:7px 0;border-bottom:1px dashed var(--border)">
    <div>
      <div style="font-weight:800;font-size:.85rem">${esc(r.def.name)} ${r.overdue ? '<span class="badge danger">in ritardo</span>' : ''} ${r.manual ? '<span class="manual-badge">una tantum</span>' : ''}</div>
      <div class="faint">${eur(r.cost)}${r.manual ? '' : ' · ' + r.packs + '× confezione'}</div>
    </div>
    <div class="row" style="gap:6px">
      <button class="status-btn ${r.status}" data-action="hhCycle" data-week="${week}" data-key="${r.key}">${statusLabel(r.status)}</button>
      ${r.manual ? `<button class="btn icon ghost" data-action="delManualHh" data-id="${r.id}" title="Rimuovi">✕</button>` : ''}
    </div>
  </div>`;
}

export function renderShopping(container) {
  if (!state.ui.week) state.ui.week = currentWeek();
  const week = state.ui.week;
  const rows = shoppingRows(week);
  const totals = weekTotals(week);
  const alerts = stockAlerts(week);
  const hhSummary = householdWeekSummary(week);
  const combinedBudget = state.settings.budget + hhSummary.total;
  const combinedBought = totals.foodBought + hhSummary.bought;
  const pct = combinedBudget > 0 ? Math.min(100, Math.round((combinedBought / combinedBudget) * 100)) : 0;

  const byCat = {};
  for (const r of rows) (byCat[r.p.category] ||= []).push(r);

  container.innerHTML = `
    <div class="section-title"><h2>🛒 Spesa settimanale</h2></div>
    <div class="pill-select" style="margin-bottom:10px">
      ${[1, 2, 3, 4].map(w => `<button class="pill ${w === week ? 'active' : ''}" data-action="setWeek" data-week="${w}">Settimana ${w}</button>`).join('')}
    </div>

    <div class="budget-hero">
      <div class="row between">
        <div>
          <div class="faint">SPESA SETTIMANA ${week} (alimenti + casa &amp; persona)</div>
          <div class="amount">${eur(combinedBought)} <span class="muted" style="font-size:1rem">/ ${eur(combinedBudget)}</span></div>
        </div>
        <div class="badge ${pct >= 100 ? 'danger' : pct >= 85 ? 'warn' : 'ok'}">${pct}%</div>
      </div>
      <div class="progress ${pct >= 100 ? 'danger' : pct >= 85 ? 'warn' : ''}" style="margin-top:8px"><i style="width:${pct}%"></i></div>
      <div class="budget-figures">
        <div class="f-item">Alimenti (obiettivo €${state.settings.budget})<b>${eur(totals.foodBought)} / ${eur(totals.food)}</b></div>
        <div class="f-item">Casa &amp; persona<b>${eur(hhSummary.bought)} / ${eur(hhSummary.total)}</b></div>
        ${totals.carryOver > 0 ? `<div class="f-item">Di cui scorta che avanza<b>${eur(totals.carryOver)}</b></div>` : ''}
      </div>
      ${totals.food > state.settings.budget && totals.carryOver > 0 ? `
        <div class="notice info" style="margin-top:10px">
          <div>La lista costa <b>${eur(totals.food)}</b>, sopra i €${state.settings.budget} di budget, ma <b>${eur(totals.carryOver)}</b> sono confezioni intere di scorta (olio, spezie, farina…) che ti restano per le settimane successive.
          Il consumo effettivo di questa settimana vale <b>${eur(totals.consumedValue)}</b>: nelle prossime settimane la spesa si assesta perché parti con la dispensa piena.</div>
        </div>` : ''}
      ${hhSummary.total > 0 ? '<div class="faint" style="margin-top:6px">Il totale casa &amp; persona sale solo nelle settimane in cui è previsto un ciclo d\'acquisto: è normale, non è uno sforamento del budget alimentare.</div>' : ''}
    </div>

    ${alerts.length ? `<div class="notice warn" style="margin-top:10px">⚠ ${alerts.length} prodotti rischiano di finire prima di fine settimana anche con questa lista: controlla le quantità sotto.</div>` : ''}

    <div class="card" style="margin-top:12px">
      <h3>Aggiungi un prodotto alimentare</h3>
      <div class="add-product-form">
        <div class="field">
          <label>Prodotto</label>
          <select id="addPid">
            ${state.products.filter(p => p.kind !== 'household').sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name)).map(p => `<option value="${p.id}">${esc(p.category)} · ${esc(p.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field" style="max-width:100px">
          <label>Confezioni</label>
          <input type="number" id="addPacks" min="1" value="1">
        </div>
        <button class="btn" data-action="addManual">+ Aggiungi</button>
      </div>
      <p class="faint" style="margin-top:6px">Usa questo per anticipare acquisti fuori piano (es. comprare pesche invece delle banane previste) senza alterare il piano pasti: il piano e la dispensa restano allineati.</p>
    </div>

    ${Object.keys(byCat).sort().map(cat => `
      <div class="shop-cat">
        <h3>${esc(cat)}</h3>
        ${byCat[cat].map(r => rowHtml(r, week)).join('')}
      </div>`).join('') || '<div class="empty-state"><div class="icon">🎉</div>Nessun prodotto da comprare questa settimana.</div>'}

    <div class="card" style="margin-top:14px">
      <div class="row between"><h3>🧴 Casa &amp; persona da comprare</h3><span class="badge neutral">${eur(hhSummary.total)}</span></div>
      ${hhSummary.rows.length === 0 ? '<div class="muted" style="font-size:.85rem">Nulla in scadenza questa settimana.</div>' : hhSummary.rows.map(r => hhRowHtml(r, week)).join('')}
      <div class="add-product-form" style="margin-top:12px">
        <div class="field"><label>Acquisto una tantum (es. lampadina)</label><input id="hhName" placeholder="Nome prodotto"></div>
        <div class="field" style="max-width:100px"><label>Prezzo €</label><input id="hhPrice" type="number" min="0" step="0.1" value="5"></div>
        <button class="btn secondary" data-action="addManualHh">+ Aggiungi</button>
      </div>
      <button class="btn secondary small" style="margin-top:10px" data-goto="household">Gestisci articoli casa &amp; persona →</button>
    </div>
  `;

  wire(container, week);
}

function wire(container, week) {
  container.querySelector('[data-action="addManual"]')?.addEventListener('click', () => {
    const pid = container.querySelector('#addPid').value;
    const packs = Math.max(1, +container.querySelector('#addPacks').value || 1);
    addManualPurchase(week, pid, packs);
    save(); toast('Prodotto aggiunto alla lista.', 'ok'); renderShopping(container);
  });
  container.querySelector('[data-action="addManualHh"]')?.addEventListener('click', () => {
    const name = container.querySelector('#hhName').value.trim();
    const price = +container.querySelector('#hhPrice').value || 0;
    if (!name) { toast('Inserisci un nome prodotto.', 'warn'); return; }
    addManualHousehold(week, name, price);
    save(); toast('Acquisto una tantum aggiunto.', 'ok'); renderShopping(container);
  });
  container.querySelectorAll('[data-goto]').forEach(b => b.addEventListener('click', () => window.SpesaSmart.goTo(b.dataset.goto)));

  onAction(container, {
    setWeek: (ds) => { state.ui.week = +ds.week; save(); renderShopping(container); },
    cycleStatus: (ds) => {
      const rows = shoppingRows(+ds.week);
      const row = rows.find(r => r.key === ds.key);
      if (!row) return;
      setRowStatus(+ds.week, ds.key, nextStatus(row.status));
      save(); renderShopping(container);
    },
    packDelta: (ds) => {
      const rows = shoppingRows(+ds.week);
      const row = rows.find(r => r.key === ds.key);
      if (!row) return;
      setRowPacks(+ds.week, ds.key, Math.max(0, row.packs + (+ds.delta)));
      save(); renderShopping(container);
    },
    delManual: async (ds) => {
      const ok = await confirmModal({ title: 'Rimuovere il prodotto?', body: 'Verrà tolto dalla lista della spesa di questa settimana.', okLabel: 'Rimuovi', danger: true });
      if (!ok) return;
      removeManualPurchase(ds.id);
      save(); renderShopping(container);
    },
    delManualHh: async (ds) => {
      const ok = await confirmModal({ title: 'Rimuovere l\'acquisto?', body: 'Verrà tolto dalla lista di questa settimana.', okLabel: 'Rimuovi', danger: true });
      if (!ok) return;
      removeManualHousehold(ds.id);
      save(); renderShopping(container);
    },
    hhCycle: (ds) => {
      const summary = householdWeekSummary(+ds.week);
      const row = summary.rows.find(r => r.key === ds.key);
      if (!row) return;
      cycleHouseholdRow(+ds.week, ds.key, nextStatus(row.status));
      save(); renderShopping(container);
    },

    packSet: (ds, el) => {
      setRowPacks(+ds.week, ds.key, Math.max(0, Math.round(+el.value || 0)));
      save(); renderShopping(container);
    },

    subProduct: (ds, el) => {
      substituteProduct(+ds.week, ds.orig, el.value);
      save(); toast('Sostituzione applicata: piano e dispensa restano allineati.', 'ok');
      renderShopping(container);
    },
  });
}
