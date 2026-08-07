// Vista Casa & persona: configurazione articoli, cicli d'acquisto, stima mensile separata dal budget alimenti.
import { state, save } from '../core/store.js';
import { esc, eur, onAction, fmtDate } from '../core/dom.js';
import { HOUSEHOLD_ITEMS, HOUSEHOLD_CATEGORIES } from '../data/household.js';
import { hhNextDue, householdForecast, householdMonthlyEstimate, toggleHouseholdActive } from '../engine/household.js';

function itemRow(def) {
  const h = state.household.items[def.id];
  const due = hhNextDue(def.id);
  return `
  <div class="hh-item">
    <div>
      <div class="name">${esc(def.name)}</div>
      <div class="meta">${eur(h.price)} · confezione ${def.packQty}${esc(def.unit)} · ciclo ~${def.cycleDays}gg${due ? ' · prossimo: ' + fmtDate(due) : ''}</div>
    </div>
    <button class="switch ${h.active ? 'on' : ''}" data-action="toggleActive" data-id="${def.id}" title="${h.active ? 'Disattiva' : 'Attiva'}"></button>
  </div>`;
}

export function renderHousehold(container) {
  const monthly = householdMonthlyEstimate();
  const forecast = householdForecast(35);
  const byCat = {};
  for (const def of HOUSEHOLD_ITEMS) (byCat[def.category] ||= []).push(def);
  const activeCount = HOUSEHOLD_ITEMS.filter(d => state.household.items[d.id]?.active).length;

  container.innerHTML = `
    <div class="section-title"><h2>🧴 Casa &amp; persona</h2></div>

    <div class="card" style="background:linear-gradient(135deg,var(--info-soft),var(--surface))">
      <div class="row between">
        <div>
          <div class="faint">STIMA MENSILE CASA &amp; PERSONA</div>
          <div class="amount" style="font-size:1.7rem;font-weight:900;color:var(--info)">${eur(monthly)}<span class="muted" style="font-size:.9rem;font-weight:700"> / mese</span></div>
        </div>
        <div style="text-align:right"><div class="faint">articoli attivi</div><div style="font-size:1.2rem;font-weight:850">${activeCount}</div></div>
      </div>
      <p class="faint" style="margin-top:8px">Separata dal budget alimentare di €${state.settings.budget}/settimana: questi acquisti sono ciclici (non ogni settimana) e compaiono nella Spesa settimanale solo quando è il loro turno.</p>
    </div>

    <div class="card" style="margin-top:12px">
      <h3>Prossimi 35 giorni</h3>
      ${forecast.length === 0 ? '<div class="muted" style="font-size:.85rem">Nessun articolo attivo con ciclo impostato.</div>' : `
        <div class="stack" style="gap:6px">
          ${forecast.map(f => `
            <div class="row between" style="font-size:.83rem">
              <span>${esc(f.def.name)}</span>
              <span class="muted">${fmtDate(f.due)} · ${eur(f.cost)}</span>
            </div>`).join('')}
        </div>`}
    </div>

    ${HOUSEHOLD_CATEGORIES.map(cat => byCat[cat] ? `
      <div class="hh-cat-group">
        <h3>${esc(cat)}</h3>
        ${byCat[cat].map(itemRow).join('')}
      </div>` : '').join('')}

    <div class="card" style="margin-top:14px">
      <p class="faint">I cicli d'acquisto sono calibrati su consumi medi di una coppia convivente (es. carta igienica ~8 rotoli/mese, dentifricio ~1 tubo/mese in due, detersivo piatti ~1L/2 mesi). Disattiva un articolo se non lo usate: sparirà dalle proiezioni e dalla spesa.</p>
    </div>
  `;

  onAction(container, {
    toggleActive: (ds) => { toggleHouseholdActive(ds.id); save(); renderHousehold(container); },
  });
}
