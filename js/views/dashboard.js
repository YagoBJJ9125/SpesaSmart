// Vista Dashboard: colpo d'occhio su budget, kcal, dispensa e casa.
import { state } from '../core/store.js';
import { $, esc, eur, onAction, fmtDate } from '../core/dom.js';
import { currentWeek, todayDayIndex, weekTotals, stockAlerts, mealRecipe, mealKcal, isoForDay, dayName, weekStartISO, weekEndISO, skipSummary } from '../engine/planner.js';
import { weekDietSummary } from '../engine/reasons.js';
import { householdDue, householdMonthlyEstimate, householdForecast, householdWeekSummary } from '../engine/household.js';
import { isConsumed, isSkipped } from '../engine/calc.js';
import { MEAL_SLOTS, SLOT_LABELS } from '../data/plan.js';

// Un pasto saltato non entra nel fabbisogno della giornata: altrimenti il totale
// mostrerebbe calorie che non mangerai.
function kcalToday(person) {
  const d = todayDayIndex();
  let sum = 0, skipped = 0;
  for (const slot of MEAL_SLOTS) {
    if (isSkipped(d, slot, person)) { skipped++; continue; }
    sum += mealKcal(d, slot, person);
  }
  return { kcal: sum, skipped };
}

function pct(a, b) { return b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 0; }

export function renderDashboard(container) {
  const week = currentWeek();
  const d = todayDayIndex();
  const day = state.plan[d];
  const totals = weekTotals(week);
  const hhSummary = householdWeekSummary(week);
  const combinedBudget = state.settings.budget + hhSummary.total;
  const spentTot = totals.foodBought + hhSummary.bought;
  const remain = Math.max(0, combinedBudget - spentTot);
  const budgetPct = pct(spentTot, combinedBudget);
  const alerts = stockAlerts(week);
  const hhDue = householdDue(week).filter(x => x.inWeek || x.overdue);
  const diet = weekDietSummary(week);
  const kf = kcalToday('f'), ke = kcalToday('e');
  const skips = skipSummary(week);
  const forecast = householdForecast(21).slice(0, 4);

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
          <div class="faint">BUDGET SETTIMANA (alimenti + casa &amp; persona)</div>
          <div class="amount" style="font-size:1.9rem;font-weight:900;color:var(--accent)">${eur(spentTot)} <span class="muted" style="font-size:1rem;font-weight:700">/ ${eur(combinedBudget)}</span></div>
        </div>
        <div style="text-align:right">
          <div class="faint">rimangono</div>
          <div style="font-size:1.3rem;font-weight:850;color:${remain <= 0 ? 'var(--danger)' : 'var(--text)'}">${eur(remain)}</div>
        </div>
      </div>
      <div class="progress ${budgetPct >= 100 ? 'danger' : budgetPct >= 85 ? 'warn' : ''}" style="margin-top:10px"><i style="width:${budgetPct}%"></i></div>
      <div class="budget-figures">
        <div class="f-item">Alimenti<b>${eur(totals.foodBought)} / ${eur(totals.food)}</b></div>
        <div class="f-item">Casa &amp; persona<b>${eur(hhSummary.bought)} / ${eur(hhSummary.total)}</b></div>
      </div>
    </div>

    <div class="grid cols-2" style="margin-top:12px">
      <div class="card">
        <h3>Fabbisogno calorico di oggi</h3>
        <div class="profile-strip">
          <div class="profile-card f">
            <div class="name">${esc(state.settings.profileF)}${day?.gymF ? ' 💪' : ''}</div>
            <div class="kcal">${kf.kcal} <span class="muted" style="font-size:.7rem">/ ${state.settings.targetKcalF} kcal</span></div>
            ${kf.skipped ? `<div class="faint">🚫 ${kf.skipped} ${kf.skipped === 1 ? 'pasto saltato' : 'pasti saltati'} oggi</div>` : ''}
            <div class="bar progress"><i style="width:${pct(kf.kcal, state.settings.targetKcalF)}%;background:var(--fed)"></i></div>
          </div>
          <div class="profile-card e">
            <div class="name">${esc(state.settings.profileE)}</div>
            <div class="kcal">${ke.kcal} <span class="muted" style="font-size:.7rem">/ ${state.settings.targetKcalE} kcal</span></div>
            ${ke.skipped ? `<div class="faint">🚫 ${ke.skipped} ${ke.skipped === 1 ? 'pasto saltato' : 'pasti saltati'} oggi</div>` : ''}
            <div class="bar progress"><i style="width:${pct(ke.kcal, state.settings.targetKcalE)}%;background:var(--ema)"></i></div>
          </div>
        </div>
      </div>

      <div class="card">
        <h3>Equilibrio della dieta – settimana ${week}</h3>
        ${skips.count ? `<div class="faint" style="margin-bottom:6px">🚫 ${skips.count} ${skips.count === 1 ? 'pasto saltato' : 'pasti saltati'} questa settimana: non contano nel bilancio e restano in dispensa (${eur(skips.cost)}).</div>` : ''}
        <div class="stack" style="gap:7px">
          ${diet.map(r => `
            <div class="row between" style="font-size:.82rem">
              <span>${esc(r.label)}</span>
              <span class="badge ${r.ok ? 'ok' : 'warn'}">${r.value} <span class="faint" style="margin-left:4px;font-weight:600">(${esc(r.guide)})</span></span>
            </div>`).join('')}
        </div>
      </div>
    </div>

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
