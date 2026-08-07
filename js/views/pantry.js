// Vista Dispensa: alimenti e casa&persona, con proiezione settimanale e controllo incrociato sulle modifiche manuali.
import { state, save, product, addStock, manualSetStock } from '../core/store.js';
import { esc, fmtQty, fmtDate, onAction, toast, confirmModal } from '../core/dom.js';
import { currentWeek, pantryProjection } from '../engine/planner.js';
import { householdProjection, hhManualSetStock, hhDef } from '../engine/household.js';

function stockTag(have, need) {
  if (need <= 0) return { cls: 'mid', label: 'non serve questa sett.' };
  const ratio = have / need;
  if (have <= 0) return { cls: 'empty', label: 'esaurito' };
  if (ratio < 0.5) return { cls: 'low', label: 'scarso' };
  if (ratio < 1) return { cls: 'mid', label: 'parziale' };
  return { cls: 'high', label: 'sufficiente' };
}

function foodRowHtml(row) {
  const p = row.p;
  const tag = stockTag(row.have, row.need);
  return `
  <div class="pantry-item">
    <div>
      <div class="pname">${esc(p.name)}</div>
      <div class="pmeta">Fabbisogno settimana: ${fmtQty(row.need, p.unit)} · Fine sett. senza spesa: <b style="color:${row.endNoBuy < 0 ? 'var(--danger)' : 'var(--text)'}">${fmtQty(row.endNoBuy, p.unit)}</b> · con spesa pianificata: ${fmtQty(row.endWithBuy, p.unit)}</div>
      <div class="stockbar">
        <span class="stock-tag ${tag.cls}">${tag.label}</span>
        ${row.subbedOut ? '<span class="badge info" style="margin-left:6px">sostituito questa sett.</span>' : ''}
      </div>
    </div>
    <div class="pctrl">
      <button class="btn icon ghost" data-action="foodDelta" data-pid="${p.id}" data-delta="${-Math.round(p.packQty * 0.25) || -10}">−</button>
      <input type="number" min="0" style="width:74px" value="${row.have}" data-change="foodSet" data-pid="${p.id}">
      <span class="faint">${esc(p.unit)}</span>
      <button class="btn icon ghost" data-action="foodDelta" data-pid="${p.id}" data-delta="${Math.round(p.packQty) || 10}">+</button>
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

  container.innerHTML = `
    <div class="section-title"><h2>🥫 Dispensa</h2></div>
    <div class="pantry-tabs">
      <button class="pill ${tab === 'food' ? 'active' : ''}" data-action="setTab" data-tab="food">🍽 Alimenti</button>
      <button class="pill ${tab === 'household' ? 'active' : ''}" data-action="setTab" data-tab="household">🧴 Casa &amp; persona</button>
    </div>

    ${tab === 'food' ? `
      <div class="pill-select" style="margin-bottom:10px">
        ${[1, 2, 3, 4].map(w => `<button class="pill ${w === week ? 'active' : ''}" data-action="setWeek" data-week="${w}">Settimana ${w}</button>`).join('')}
      </div>
      <input class="pantry-search" placeholder="Cerca prodotto…" value="${esc(state.ui.pantrySearch || '')}" data-change="search">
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
      .filter(r => !q || r.p.name.toLowerCase().includes(q))
      .sort((a, b) => a.p.category.localeCompare(b.p.category) || a.p.name.localeCompare(b.p.name));
    list.innerHTML = rows.map(foodRowHtml).join('') || '<div class="empty-state">Nessun prodotto trovato.</div>';
  } else {
    const rows = householdProjection(week).filter(r => !q || r.def.name.toLowerCase().includes(q));
    list.innerHTML = rows.map(hhRowHtml).join('') || '<div class="empty-state">Nessun articolo attivo. Attivali dalla sezione Casa &amp; persona.</div>';
  }

  wire(container);
}

function wire(container) {
  onAction(container, {
    setTab: (ds) => { state.ui.pantryTab = ds.tab; save(); renderPantry(container); },
    setWeek: (ds) => { state.ui.week = +ds.week; save(); renderPantry(container); },
    foodDelta: (ds) => {
      addStock(ds.pid, +ds.delta);
      save(); renderPantry(container);
    },
    hhDelta: (ds) => {
      const h = state.household.items[ds.id];
      if (!h) return;
      h.stockPacks = Math.max(0, +(h.stockPacks + (+ds.delta)).toFixed(2));
      save(); renderPantry(container);
    },

    search: (ds, el) => { state.ui.pantrySearch = el.value; save(); renderPantry(container); },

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
