// Vista Dashboard: colpo d'occhio su budget, kcal, dispensa e casa.
import { state } from '../core/store.js';
import { $, esc, eur, onAction, fmtDate } from '../core/dom.js';
import { currentWeek, todayDayIndex, weekTotals, weekNeeds, stockAlerts, mealRecipe, mealKcal, isoForDay, dayName, weekStartISO, weekEndISO, dayEnergy, foodBudgetStatus } from '../engine/planner.js';
import { weekDietSummary } from '../engine/reasons.js';
import { householdDue, householdMonthlyEstimate, householdForecast, householdWeekSummary } from '../engine/household.js';
import { isConsumed, isSkipped } from '../engine/calc.js';
import { MEAL_SLOTS, SLOT_LABELS } from '../data/plan.js';
import { systemConsistencyReport } from '../engine/consistency.js';

// Bilancio reale della giornata: assunte finora (pasti consumati al netto degli avanzi
// + quello mangiato fuori) e proiezione a fine giornata se completi i pasti in programma.
function kcalToday(person) {
  return dayEnergy(todayDayIndex(), person);
}

function pct(a, b) { return b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 0; }

export function renderDashboard(container) {
  const week = currentWeek();
  const d = todayDayIndex();
  const day = state.plan[d];
  const totals = weekTotals(week);
  const hhSummary = householdWeekSummary(week);
  const budget = foodBudgetStatus(totals.foodProjected);
  const rawBudgetPct = budget.max > 0 ? Math.round((totals.foodProjected / budget.max) * 100) : 0;
  const budgetPct = Math.max(0, Math.min(100, rawBudgetPct));
  const budgetDeltaLabel = budget.band === 'danger' ? 'sforamento tetto'
    : budget.band === 'warn' ? 'oltre target' : 'margine sul target';
  const budgetDelta = budget.band === 'danger' ? budget.overMax
    : budget.band === 'warn' ? budget.overTarget : Math.max(0, budget.targetHeadroom);
  const alerts = stockAlerts(week);
  const hhDue = householdDue(week).filter(x => x.inWeek || x.overdue);
  const diet = weekDietSummary(week);
  const kf = kcalToday('f'), ke = kcalToday('e');
  const waterDaily = Math.round((state.settings.dailyWaterMl || 2000) * 2);
  const waterWeekly = weekNeeds(week).water || waterDaily * 7;
  const waterHave = Math.round(state.pantry.water || 0);
  const forecast = householdForecast(21).slice(0, 4);
  const consistency = systemConsistencyReport(week);

  container.innerHTML = `
    <div class="row between" style="margin-bottom:12px">
      <div>
        <h2 style="margin:0">Ciao! Ecco la settimana ${week}</h2>
        <div class="muted" style="font-size:.85rem">${esc(dayName(d))} · ${fmtDate(isoForDay(d))}</div>
        <div class="faint">Settimana dal ${fmtDate(weekStartISO(week))} al ${fmtDate(weekEndISO(week))}</div>
      </div>
      <button class="btn secondary" data-goto="planner">Vai al piano →</button>
    </div>

    <div class="card" style="background:linear-gradient(135deg,var(--accent-soft),var(--surface))">
      <div class="row between">
        <div>
          <div class="faint">BUDGET ALIMENTARE SETTIMANA</div>
          <div class="amount" style="font-size:1.9rem;font-weight:900;color:var(--accent)">${eur(totals.foodProjected)} <span class="muted" style="font-size:1rem;font-weight:700">proiezione · tetto ${eur(budget.max)}</span></div>
        </div>
        <div style="text-align:right">
          <div class="faint">${budgetDeltaLabel}</div>
          <div style="font-size:1.3rem;font-weight:850;color:${budget.band === 'danger' ? 'var(--danger)' : 'var(--text)'}">${eur(budgetDelta)}</div>
        </div>
      </div>
      <div class="progress ${budget.band === 'danger' ? 'danger' : budget.band === 'warn' ? 'warn' : ''}" style="margin-top:10px"><i style="width:${budgetPct}%"></i></div>
      <div class="budget-figures">
        <div class="f-item">Speso reale<b>${eur(totals.foodActual)}</b></div>
        <div class="f-item">Ancora da comprare<b>${eur(totals.foodRemaining)}</b></div>
        <div class="f-item">Target / tetto<b>${eur(budget.target)} / ${eur(budget.max)}</b></div>
        <div class="f-item">Casa &amp; persona (separata)<b>${eur(hhSummary.bought)} / ${eur(hhSummary.total)}</b></div>
      </div>
    </div>

    <div class="grid cols-2" style="margin-top:12px">
      <div class="card">
        <h3>Bilancio calorico di oggi</h3>
        <div class="profile-strip">
          <div class="profile-card f">
            <div class="name">${esc(state.settings.profileF)}${day?.gymF ? ' 💪' : ''}</div>
            <div class="kcal">${kf.soFar} <span class="muted" style="font-size:.7rem">/ ${kf.target} kcal assunte</span></div>
            <div class="faint">a fine giornata ${kf.projected} kcal (${kf.delta >= 0 ? '+' : '−'}${Math.abs(kf.delta)})</div>
            <div class="bar progress"><i style="width:${pct(kf.soFar, kf.target)}%;background:var(--fed)"></i></div>
          </div>
          <div class="profile-card e">
            <div class="name">${esc(state.settings.profileE)}</div>
            <div class="kcal">${ke.soFar} <span class="muted" style="font-size:.7rem">/ ${ke.target} kcal assunte</span></div>
            <div class="faint">a fine giornata ${ke.projected} kcal (${ke.delta >= 0 ? '+' : '−'}${Math.abs(ke.delta)})</div>
            <div class="bar progress"><i style="width:${pct(ke.soFar, ke.target)}%;background:var(--ema)"></i></div>
          </div>
        </div>
      </div>

      <div class="card">
        <h3>Equilibrio della dieta – settimana ${week}</h3>
        <div class="stack" style="gap:7px">
          ${diet.map(r => `
            <div class="row between" style="font-size:.82rem">
              <span>${esc(r.label)}</span>
              <span class="badge ${r.ok ? 'ok' : 'warn'}">${r.value} <span class="faint" style="margin-left:4px;font-weight:600">(${esc(r.guide)})</span></span>
            </div>`).join('')}
        </div>
      </div>
    </div>

    <div class="card" style="margin-top:12px">
      <div class="row between"><h3 style="margin:0">💧 Acqua</h3><span class="badge ok">${Math.round(waterDaily / 1000 * 10) / 10} L/giorno</span></div>
      <div class="muted" style="margin-top:6px">Obiettivo: ${Math.round(waterWeekly / 1000 * 10) / 10} L/settimana per due persone. In dispensa: ${Math.round(waterHave / 1000 * 10) / 10} L.</div>
    </div>

    ${consistency.issues.length ? `
      <div class="notice ${consistency.ok ? 'warn' : 'danger'}" style="margin-top:12px">
        <div><b>${consistency.ok ? 'Dati da completare' : 'Coerenza da ripristinare'}</b></div>
        <div style="font-size:.82rem;margin-top:4px">${consistency.issues.slice(0, 4).map(x => esc(x.message)).join(' / ')}</div>
        <button class="btn secondary small" style="margin-top:8px" data-goto="pantry">Controlla i dati &rarr;</button>
      </div>` : ''}

    <div class="grid cols-2" style="margin-top:12px">
      <div class="card">
        <div class="row between"><h3>🥫 Avvisi dispensa</h3>${alerts.length ? `<span class="badge danger">${alerts.length}</span>` : ''}</div>
        ${alerts.length === 0 ? '<div class="muted" style="font-size:.85rem">Tutto coperto per questa settimana.</div>' : `
          <div class="stack" style="gap:7px">
            ${alerts.slice(0, 5).map(a => `
              <div class="notice ${a.coveredByPlan ? 'warn' : 'danger'}" style="padding:8px 10px">
                <div style="font-size:.82rem"><b>${esc(a.name)}</b>: mancano ~${Math.round(a.missing)}${esc(a.unit)} per coprire la settimana.
                ${a.coveredByPlan ? ' Già previsto in lista spesa.' : ' Non ancora in lista spesa.'}</div>
              </div>`).join('')}
          </div>`}
        <button class="btn secondary small" style="margin-top:10px" data-goto="pantry">Apri dispensa →</button>
      </div>

      <div class="card">
        <div class="row between"><h3>🧴 Casa &amp; persona in scadenza</h3>${hhDue.length ? `<span class="badge warn">${hhDue.length}</span>` : ''}</div>
        ${hhDue.length === 0 ? '<div class="muted" style="font-size:.85rem">Nessun articolo da comprare questa settimana.</div>' : `
          <div class="stack" style="gap:6px">
            ${hhDue.slice(0, 5).map(x => `
              <div class="row between" style="font-size:.82rem">
                <span>${x.overdue ? '⏰ ' : ''}${esc(x.def.name)}</span>
                <span class="muted">${eur(x.cost)}</span>
              </div>`).join('')}
          </div>`}
        ${forecast.length ? `<div class="faint" style="margin-top:8px">Prossimi: ${forecast.map(f => esc(f.def.name) + ' (' + fmtDate(f.due) + ')').join(', ')}</div>` : ''}
        <button class="btn secondary small" style="margin-top:10px" data-goto="household">Gestisci casa &amp; persona →</button>
      </div>
    </div>

    <div class="card" style="margin-top:12px">
      <h3>Accesso rapido</h3>
      <div class="row">
        <button class="btn secondary" data-goto="shopping">🛒 Spesa settimanale</button>
        <button class="btn secondary" data-goto="prep">🧑‍🍳 Segretario di oggi</button>
        <button class="btn secondary" data-goto="settings">⚙️ Impostazioni</button>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-goto]').forEach(b => {
    b.addEventListener('click', () => window.SpesaSmart.goTo(b.dataset.goto));
  });
}
