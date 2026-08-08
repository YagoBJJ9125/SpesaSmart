// Vista Spesa settimanale: righe da acquistare con prezzo e formato reali, sostituzioni,
// aggiunte manuali, budget combinato e chiusura del giro di spesa con verifica di copertura.
import { state, save, product } from '../core/store.js';
import { esc, eur, fmtQty, fmtNum, plur, fmtDateShort, fmtDayMonth, onAction, toast, confirmModal, openModal, closeModal } from '../core/dom.js';
import {
  currentWeek, shoppingRows, setRowStatus, setRowPacks, setRowQty, setRowUnit, resetRowUnit,
  saveRowUnitAsDefault, substituteProduct, weekTotals, stockAlerts, addManualPurchase, removeManualPurchase,
  shoppingTrip, setShoppingTrip, confirmShoppingTrip, unconfirmShoppingTrip, tripCoverage,
  weekStartISO, weekEndISO, configurePlan, currentWeek as curWeek, foodBudgetStatus,
} from '../engine/planner.js';
import { householdWeekSummary, cycleHouseholdRow, addManualHousehold, removeManualHousehold } from '../engine/household.js';
import { openFoodProductModal, foodProductTransactionMeta } from './catalog.js';

// Righe con il pannello prezzo/quantità aperto (sopravvive ai re-render).
const openEdit = new Set();

function statusLabel(s) { return s === 'bought' ? '✔ Nel carrello' : s === 'pantry' ? '📦 Già in dispensa' : '⬜ Da comprare'; }
function nextStatus(s) { return s === 'todo' ? 'bought' : s === 'bought' ? 'pantry' : 'todo'; }
// Un prodotto creato da chiamanti precedenti non ha metadati e mantiene il
// comportamento storico (entra nella lista). Se invece la modal ha già registrato
// un acquisto dimenticato, aggiungere una riga todo lo farebbe comprare due volte.
export function shouldQueueCreatedProduct(productValue) {
  return foodProductTransactionMeta(productValue)?.purchaseRecorded !== true;
}
function mutationOk(result) {
  if (result?.ok !== false) return true;
  toast(esc(result.reason || 'Operazione non possibile.'), 'warn', true);
  return false;
}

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

// Pannello di modifica: quello che hai davvero trovato al supermercato.
function rowEditor(row, week) {
  const listino = `${fmtQty(row.p.packQty, row.p.unit)} a ${eur(row.p.price)}`;
  return `
  <div class="row-edit">
    <div class="row-edit-grid">
      <div class="field">
        <label>Formato confezione</label>
        <div class="input-suffix"><input type="number" min="1" step="10" value="${row.packQty}" data-change="unitQtySet" data-key="${row.key}" data-week="${week}"><span>${esc(row.p.unit)}</span></div>
      </div>
      <div class="field">
        <label>Prezzo a confezione</label>
        <div class="input-suffix"><input type="number" min="0" step="0.01" value="${row.price}" data-change="unitPriceSet" data-key="${row.key}" data-week="${week}"><span>€</span></div>
      </div>
      <div class="field">
        <label>Confezioni</label>
        <input type="number" min="0" step="0.5" value="${row.packs}" data-change="packSet" data-key="${row.key}" data-week="${week}">
      </div>
      <div class="field">
        <label>Totale che porti a casa</label>
        <div class="input-suffix"><input type="number" min="0" step="10" value="${row.qty}" data-change="totQtySet" data-key="${row.key}" data-week="${week}"><span>${esc(row.p.unit)}</span></div>
      </div>
    </div>
    <div class="row-edit-foot">
      <span class="faint">Listino: ${esc(listino)}${row.customUnit ? ' · <b>modificato per questa settimana</b>' : ''}</span>
      <span class="row-edit-actions">
        ${row.customUnit ? `<button class="sub-link" data-action="resetUnit" data-key="${row.key}" data-week="${week}">↺ Torna al listino</button>
        <button class="sub-link" data-action="saveUnitDefault" data-key="${row.key}" data-week="${week}">📌 Rendi predefinito</button>` : ''}
      </span>
    </div>
  </div>`;
}

function rowHtml(row, week) {
  const editing = openEdit.has(row.key);
  return `
  <div class="shop-row ${row.status}">
    <div class="shop-main">
      <div class="pname">${esc(row.p.name)} ${row.kind === 'manual' ? '<span class="manual-badge">manuale</span>' : ''}${row.customUnit ? '<span class="manual-badge alt">prezzo/formato tuo</span>' : ''}${row.priceKnown === false ? '<span class="badge warn">prezzo da inserire</span>' : ''}</div>
      <div class="pmeta">
        ${row.kind === 'manual' ? '' : `<span>Serve: ${fmtQty(row.need, row.p.unit)}</span><span>In dispensa: ${fmtQty(row.have, row.p.unit)}</span>`}
        ${row.missing > 0 ? `<span class="badge warn">manca ${fmtQty(row.missing, row.p.unit)}</span>` : ''}
      </div>
      <div class="pmeta">
        <span class="qty-chip">${fmtNum(row.packs)}× ${fmtQty(row.packQty, row.p.unit)} = <b>${fmtQty(row.qty, row.p.unit)}</b></span>
        <span class="qty-chip">${eur(row.price)}/conf.</span>
      </div>
      ${subSelector(row, week)}
    </div>
    <div class="pctrl">
      <div class="stepper">
        <button data-action="packDelta" data-key="${row.key}" data-week="${week}" data-delta="-1">−</button>
        <input type="number" min="0" step="0.5" value="${row.packs}" data-change="packSet" data-key="${row.key}" data-week="${week}">
        <button data-action="packDelta" data-key="${row.key}" data-week="${week}" data-delta="1">+</button>
      </div>
      <span class="muted" style="font-size:.78rem;font-weight:800">${eur(row.cost)}</span>
      <button class="btn icon ghost ${editing ? 'on' : ''}" data-action="toggleEdit" data-key="${row.key}" title="Modifica prezzo e quantità">✎</button>
      <button class="status-btn ${row.status}" data-action="cycleStatus" data-key="${row.key}" data-week="${week}" ${row.priceKnown === false && row.status !== 'bought' ? 'disabled title="Inserisci prima il prezzo reale con la matita"' : ''}>${statusLabel(row.status)}</button>
      ${row.kind === 'manual' ? `<button class="btn icon ghost" data-action="delManual" data-id="${row.key.slice(2)}" title="Rimuovi">✕</button>` : ''}
    </div>
    ${editing ? rowEditor(row, week) : ''}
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

// Card del giro di spesa: quando l'hai fatta, quando torni, e la conferma finale.
function tripCard(week) {
  const trip = shoppingTrip(week);
  const cov = tripCoverage(week);
  const misaligned = trip.date !== weekStartISO(week);
  return `
  <div class="card trip-card">
    <div class="row between">
      <h3 style="margin:0">🧾 Giro di spesa — settimana ${week}</h3>
      ${trip.confirmed ? '<span class="badge ok">confermata</span>' : '<span class="badge neutral">da confermare</span>'}
    </div>
    <div class="trip-dates">
      <div class="field">
        <label>Ho fatto la spesa il</label>
        <input type="date" value="${trip.date}" data-change="tripDate" data-week="${week}">
      </div>
      <div class="field">
        <label>Prossima spesa prevista</label>
        <input type="date" value="${trip.nextDate}" data-change="tripNext" data-week="${week}">
      </div>
    </div>
    <div class="faint" style="margin-top:8px">
      Questa spesa deve coprire <b>${cov.days} giorni</b> (${esc(fmtDateShort(trip.date))} → ${esc(fmtDateShort(trip.nextDate))}) e <b>${cov.meals} pasti</b> ancora da consumare.
    </div>
    ${trip.needsRecheck ? `
      <div class="notice warn" style="margin-top:10px">
        <div><b>Il piano è cambiato.</b> Gli acquisti già fatti sono rimasti nella dispensa e nello storico; la checklist è stata riaperta solo per verificare eventuali nuove mancanze.</div>
      </div>` : ''}
    ${misaligned ? `
      <div class="notice info" style="margin-top:10px">
        <div>Il piano della settimana ${week} parte il ${esc(fmtDateShort(weekStartISO(week)))}, ma la spesa è del ${esc(fmtDateShort(trip.date))}.
        <button class="sub-link" data-action="alignPlan" data-week="${week}">Allinea il piano a questa data →</button></div>
      </div>` : ''}
    <div class="row" style="margin-top:12px">
      ${trip.confirmed ? `
        <button class="btn secondary" data-action="checkTrip" data-week="${week}">🔍 Riverifica copertura</button>
        <button class="btn ghost" data-action="unconfirmTrip" data-week="${week}">↺ Riapri il giro</button>`
      : `<button class="btn" data-action="confirmTrip" data-week="${week}">✅ Ho finito la spesa — verifica</button>`}
    </div>
    ${trip.confirmed ? `<div class="faint" style="margin-top:6px">Confermata il ${esc(fmtDateShort(trip.confirmedAt.slice(0, 10)))} · spesa registrata ${eur(cov.spent)}</div>` : ''}
  </div>`;
}

export function renderShopping(container) {
  if (!state.ui.week) state.ui.week = currentWeek();
  const week = state.ui.week;
  const rows = shoppingRows(week);
  const totals = weekTotals(week);
  const alerts = stockAlerts(week);
  const hhSummary = householdWeekSummary(week);
  const budget = foodBudgetStatus(totals.foodProjected);
  const budgetCandidates = rows.filter(r => r.status === 'todo' && r.cost > 0).sort((a, b) => b.cost - a.cost).slice(0, 3);
  const unknownPrices = rows.filter(r => r.status === 'todo' && r.packs > 0 && r.priceKnown === false);
  const rawPct = budget.max > 0 ? Math.round((totals.foodProjected / budget.max) * 100) : 0;
  const pct = Math.max(0, Math.min(100, rawPct));
  const budgetNote = budget.band === 'danger' && totals.foodActual > budget.max
    ? `Il solo speso reale supera gia il tetto di <b>${eur(totals.foodActual - budget.max)}</b>: non e correggibile cancellando il passato. Il residuo resta separato e verificabile.`
    : budget.band === 'danger'
    ? `Tetto superato di <b>${eur(budget.overMax)}</b>. Gli acquisti gia fatti restano nello storico: puoi intervenire soltanto sulle voci ancora da comprare.`
    : budget.band === 'warn'
      ? `Proiezione oltre il target di <b>${eur(budget.overTarget)}</b>, ma ancora entro il tetto di ${eur(budget.max)}.`
      : `Proiezione entro il target, con <b>${eur(Math.max(0, budget.targetHeadroom))}</b> di margine.`;

  const byCat = {};
  for (const r of rows) (byCat[r.p.category] ||= []).push(r);

  container.innerHTML = `
    <div class="section-title"><h2>🛒 Spesa settimanale</h2></div>
    <div class="pill-select" style="margin-bottom:10px">
      ${[1, 2, 3, 4].map(w => `
        <button class="pill ${w === week ? 'active' : ''}" data-action="setWeek" data-week="${w}">
          Settimana ${w}
          <span class="sub">${esc(fmtDayMonth(weekStartISO(w)))} – ${esc(fmtDayMonth(weekEndISO(w)))}</span>
        </button>`).join('')}
    </div>

    ${tripCard(week)}

    <div class="budget-hero" style="margin-top:12px">
      <div class="row between">
        <div>
          <div class="faint">BUDGET ALIMENTARE SETTIMANA ${week}</div>
          <div class="amount">${eur(totals.foodProjected)} <span class="muted" style="font-size:1rem">proiezione · tetto ${eur(budget.max)}</span></div>
        </div>
        <div class="badge ${budget.band}">${rawPct}%</div>
      </div>
      <div class="progress ${budget.band === 'danger' ? 'danger' : budget.band === 'warn' ? 'warn' : ''}" style="margin-top:8px"><i style="width:${pct}%"></i></div>
      <div class="budget-figures">
        <div class="f-item">Speso reale<b>${eur(totals.foodActual)}</b></div>
        <div class="f-item">Ancora da comprare<b>${eur(totals.foodRemaining)}</b></div>
        <div class="f-item">Target / tetto<b>${eur(budget.target)} / ${eur(budget.max)}</b></div>
        ${totals.carryOver > 0 ? `<div class="f-item">Scorta prevista dalla lista futura<b>${eur(totals.carryOver)}</b></div>` : ''}
      </div>
      <div class="notice ${budget.band === 'ok' ? 'info' : budget.band}" style="margin-top:10px"><div>${budgetNote}</div></div>
      ${unknownPrices.length ? `<div class="notice warn" style="margin-top:8px"><div><b>Proiezione incompleta:</b> manca il prezzo di ${unknownPrices.map(r => esc(r.p.name)).join(', ')}. Il totale mostrato e un minimo, non un budget definitivo. Apri la matita sulla riga e registra il prezzo reale.</div></div>` : ''}
      ${budget.band !== 'ok' && budgetCandidates.length ? `<div class="notice info" style="margin-top:8px"><div><b>Controllo consigliato:</b> le voci residue piu costose sono ${budgetCandidates.map(r => `${esc(r.p.name)} (${eur(r.cost)})`).join(', ')}. Verifica formato/prezzo oppure modifica i soli pasti futuri; lo storico non viene mai riscritto.</div><button class="btn secondary small" style="margin-top:7px" data-goto="planner">Apri i pasti futuri</button></div>` : ''}
      ${hhSummary.total > 0 ? `<div class="faint" style="margin-top:6px">Casa &amp; persona è separata dal tetto alimentare: ${eur(hhSummary.bought)} spesi, ${eur(hhSummary.total)} previsti nelle voci correnti.</div>` : ''}
    </div>

    ${alerts.length ? `<div class="notice warn" style="margin-top:10px">⚠ ${plur(alerts.length, 'prodotto rischia', 'prodotti rischiano')} di finire prima di fine settimana anche con questa lista: controlla le quantità sotto.</div>` : ''}

    <div class="notice info" style="margin-top:10px">
      <div>Al supermercato il formato o il prezzo non corrispondono? Tocca <b>✎</b> sulla riga e correggi confezione, prezzo e quantità reali: dispensa, budget e copertura si ricalcolano su quello che hai davvero comprato.</div>
    </div>

    <div class="card" style="margin-top:12px">
      <h3>Aggiungi un prodotto alimentare</h3>
      <div class="add-product-form">
        <div class="field">
          <label>Prodotto</label>
          <select id="addPid">
            ${state.products.filter(p => p.kind !== 'household' && !p.archived).sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name)).map(p => `<option value="${p.id}">${esc(p.category)} · ${esc(p.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field" style="max-width:100px">
          <label>Confezioni</label>
          <input type="number" id="addPacks" min="1" value="1">
        </div>
        <button class="btn" data-action="addManual">+ Aggiungi</button>
        <button class="btn secondary" data-action="newFood">Nuovo prodotto</button>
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

    <div class="card end-cta" style="margin-top:14px">
      <h3>Hai finito?</h3>
      <p class="faint" style="margin:0 0 10px">Conferma il giro di spesa: controllo se quello che hai messo nel carrello basta per tutti i pasti fino a ${esc(fmtDateShort(shoppingTrip(week).nextDate))}.</p>
      <button class="btn" style="width:100%;justify-content:center" data-action="confirmTrip" data-week="${week}">✅ Conferma la spesa e verifica la copertura</button>
    </div>
  `;

  wire(container, week);
}

// --- conferma del giro di spesa ---------------------------------------------
function coverageModalHtml(cov, week) {
  const trip = cov.trip;
  const head = cov.ok
    ? `<div class="notice" style="margin-bottom:10px"><div>✅ <b>Copertura completa.</b> Con quello che hai in dispensa arrivi a ${esc(fmtDateShort(trip.nextDate))} senza buchi: tutti i ${cov.meals} pasti del periodo sono coperti.</div></div>`
    : `<div class="notice warn" style="margin-bottom:10px"><div>⚠ <b>${plur(cov.missing.length, 'prodotto non basta', 'prodotti non bastano')}</b> per arrivare a ${esc(fmtDateShort(trip.nextDate))}. Sotto trovi quanto manca davvero.</div></div>`;

  const list = cov.missing.length ? `
    <table class="cov-table">
      <thead><tr><th>Prodotto</th><th>Serve</th><th>Hai</th><th>Manca</th><th></th></tr></thead>
      <tbody>
        ${cov.missing.map(m => `
          <tr>
            <td>${esc(m.name)}</td>
            <td>${fmtQty(m.need, m.unit)}</td>
            <td>${fmtQty(m.have, m.unit)}</td>
            <td><b>${fmtQty(m.missing, m.unit)}</b></td>
            <td>${m.inList ? '<span class="badge info">ancora in lista</span>' : '<span class="badge danger">non in lista</span>'}</td>
          </tr>`).join('')}
      </tbody>
    </table>` : '';

  return `
    <h3>Spesa del ${esc(fmtDateShort(trip.date))}</h3>
    <div class="modal-body">
      ${head}
      <div class="cov-figures">
        <div><span class="faint">Periodo coperto</span><b>${cov.days} giorni</b></div>
        <div><span class="faint">Pasti nel periodo</span><b>${cov.meals}</b></div>
        <div><span class="faint">Speso reale</span><b>${eur(cov.actual)}</b></div>
        <div><span class="faint">Ancora da comprare</span><b>${eur(cov.remaining)}</b></div>
        <div><span class="faint">Proiezione</span><b>${eur(cov.projected)}</b></div>
      </div>
      ${list}
      ${cov.notCovered.length ? `<p class="faint">I prodotti segnati <b>non in lista</b> non sono coperti nemmeno dagli acquisti ancora da fare: aggiungili dalla spesa o sposta i pasti che li usano.</p>` : ''}
      ${!cov.ok && !cov.notCovered.length ? `<p class="faint">Tutti i buchi sono già coperti dagli articoli rimasti "da comprare" in lista: completali e la settimana torna a posto.</p>` : ''}
    </div>
    <div class="modal-actions">
      <button class="btn secondary" data-x="pantry">Apri la dispensa</button>
      <button class="btn" data-x="ok">Chiudi</button>
    </div>`;
}

function showCoverage(week) {
  const cov = tripCoverage(week);
  const m = openModal(coverageModalHtml(cov, week));
  m.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-x]');
    if (!b) return;
    closeModal();
    if (b.dataset.x === 'pantry') window.SpesaSmart.goTo('pantry');
  });
}

// Chiede cosa fare degli articoli ancora "da comprare" prima di chiudere il giro.
function askPending(pending) {
  return new Promise((resolve) => {
    const m = openModal(`
      <h3>${plur(pending.length, 'articolo è ancora', 'articoli sono ancora')} "da comprare"</h3>
      <div class="modal-body">
        <p>Li hai presi ma non li hai spuntati, oppure li hai lasciati a scaffale?</p>
        <div class="row" style="gap:6px">${pending.slice(0, 12).map(r => `<span class="chip">${esc(r.p.name)}</span>`).join('')}${pending.length > 12 ? `<span class="chip">+${pending.length - 12}</span>` : ''}</div>
      </div>
      <div class="modal-actions" style="flex-wrap:wrap">
        <button class="btn ghost" data-x="cancel">Annulla</button>
        <button class="btn secondary" data-x="skip">Non li ho presi</button>
        <button class="btn" data-x="all">Li ho presi tutti</button>
      </div>`);
    m.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-x]');
      if (!b) return;
      closeModal();
      resolve(b.dataset.x);
    });
  });
}

async function doConfirmTrip(container, week) {
  const pending = shoppingRows(week).filter(r => r.status === 'todo' && r.packs > 0);
  const unknown = pending.filter(r => r.priceKnown === false);
  if (unknown.length) {
    toast(`Completa prima il prezzo di ${unknown.map(r => esc(r.p.name)).join(', ')}.`, 'warn', true);
    return;
  }
  if (pending.length) {
    const choice = await askPending(pending);
    if (choice === 'cancel') return;
    if (choice === 'all') {
      for (const r of pending) setRowStatus(week, r.key, 'bought');
    }
  }
  confirmShoppingTrip(week);
  save();
  renderShopping(container);
  showCoverage(week);
}

function wire(container, week) {
  container.querySelector('[data-action="newFood"]')?.addEventListener('click', async () => {
    const created = await openFoodProductModal({ week });
    if (!created || created.archived) return;
    const queue = shouldQueueCreatedProduct(created);
    if (queue) addManualPurchase(week, created.id, 1);
    save();
    toast(queue ? 'Nuovo prodotto creato e aggiunto alla spesa.' : 'Acquisto dimenticato registrato: scorta e spesa reale aggiornate, senza creare una voce da ricomprare.', 'ok');
    renderShopping(container);
  });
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
      if (!mutationOk(setRowStatus(+ds.week, ds.key, nextStatus(row.status)))) { renderShopping(container); return; }
      save(); renderShopping(container);
    },
    packDelta: (ds) => {
      const rows = shoppingRows(+ds.week);
      const row = rows.find(r => r.key === ds.key);
      if (!row) return;
      if (!mutationOk(setRowPacks(+ds.week, ds.key, Math.max(0, row.packs + (+ds.delta))))) { renderShopping(container); return; }
      save(); renderShopping(container);
    },
    toggleEdit: (ds) => {
      if (openEdit.has(ds.key)) openEdit.delete(ds.key); else openEdit.add(ds.key);
      renderShopping(container);
    },
    resetUnit: (ds) => {
      if (!mutationOk(resetRowUnit(+ds.week, ds.key))) { renderShopping(container); return; }
      save(); toast('Formato e prezzo riportati al listino.'); renderShopping(container);
    },
    saveUnitDefault: (ds) => {
      saveRowUnitAsDefault(+ds.week, ds.key);
      save(); toast('Salvato come valore predefinito del prodotto.', 'ok'); renderShopping(container);
    },
    delManual: async (ds) => {
      const ok = await confirmModal({ title: 'Rimuovere il prodotto?', body: 'Verrà tolto dalla lista della spesa di questa settimana.', okLabel: 'Rimuovi', danger: true });
      if (!ok) return;
      if (!mutationOk(removeManualPurchase(ds.id))) { renderShopping(container); return; }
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
      if (!mutationOk(setRowPacks(+ds.week, ds.key, Math.max(0, +el.value || 0)))) { renderShopping(container); return; }
      save(); renderShopping(container);
    },
    totQtySet: (ds, el) => {
      if (!mutationOk(setRowQty(+ds.week, ds.key, Math.max(0, +el.value || 0)))) { renderShopping(container); return; }
      save(); renderShopping(container);
    },
    unitQtySet: (ds, el) => {
      const v = Math.round(+el.value || 0);
      if (v <= 0) { toast('Il formato deve essere maggiore di zero.', 'warn'); renderShopping(container); return; }
      if (!mutationOk(setRowUnit(+ds.week, ds.key, { packQty: v }))) { renderShopping(container); return; }
      save(); renderShopping(container);
    },
    unitPriceSet: (ds, el) => {
      if (!mutationOk(setRowUnit(+ds.week, ds.key, { price: Math.max(0, +el.value || 0) }))) { renderShopping(container); return; }
      save(); renderShopping(container);
    },

    tripDate: (ds, el) => {
      if (!el.value) return;
      setShoppingTrip(+ds.week, { date: el.value });
      save(); renderShopping(container);
    },
    tripNext: (ds, el) => {
      if (!el.value) return;
      const trip = setShoppingTrip(+ds.week, { nextDate: el.value });
      state.settings.shopCadenceDays = Math.max(1, Math.round((new Date(trip.nextDate) - new Date(trip.date)) / 86400000));
      save(); renderShopping(container);
    },
    alignPlan: async (ds) => {
      const w = +ds.week;
      const trip = shoppingTrip(w);
      const ok = await confirmModal({
        title: 'Allineare il piano alla spesa?',
        body: `La settimana operativa ${w} partirà dal <b>${esc(fmtDateShort(trip.date))}</b> e tutte le date del piano si sposteranno di conseguenza. Se esistono già pasti registrati, l'operazione verrà bloccata per non attribuirli al giorno sbagliato.`,
        okLabel: 'Allinea il piano',
      });
      if (!ok) return;
      const newStart = new Date(trip.date + 'T12:00:00');
      newStart.setDate(newStart.getDate() - (w - 1) * 7);
      const startISO = `${newStart.getFullYear()}-${String(newStart.getMonth() + 1).padStart(2, '0')}-${String(newStart.getDate()).padStart(2, '0')}`;
      const result = configurePlan(startISO, state.settings.planCycleStartWeek || 1);
      if (!result.ok) { toast(esc(result.reason), 'warn', true); return; }
      state.ui.week = curWeek();
      save(); toast('Piano allineato al giorno della spesa.', 'ok'); renderShopping(container);
    },
    confirmTrip: (ds) => doConfirmTrip(container, +ds.week),
    checkTrip: (ds) => {
      confirmShoppingTrip(+ds.week); // aggiorna solo la verifica; la conferma finanziaria resta quella originaria
      save(); renderShopping(container); showCoverage(+ds.week);
    },
    unconfirmTrip: (ds) => { unconfirmShoppingTrip(+ds.week); save(); renderShopping(container); },

    subProduct: (ds, el) => {
      substituteProduct(+ds.week, ds.orig, el.value);
      save(); toast('Sostituzione applicata: piano e dispensa restano allineati.', 'ok');
      renderShopping(container);
    },
  });
}
