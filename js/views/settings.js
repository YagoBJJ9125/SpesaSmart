// Vista Impostazioni: profili, budget, target nutrizionali, backup, reset.
import { state, save, resetAll, exportState, importState } from '../core/store.js';
import { esc, onAction, toast, confirmModal, fmtDateShort, weekdayName } from '../core/dom.js';
import { freezerCandidates, setFrozen } from '../engine/freezer.js';
import { notificationStatus, requestPrepNotifications, disablePrepNotifications } from '../core/notifications.js';

function field(label, inputHtml) {
  return `<div class="field"><label>${esc(label)}</label>${inputHtml}</div>`;
}

export function renderSettings(container) {
  const s = state.settings;
  const notifStatus = notificationStatus();
  const notifOn = s.prepNotifications && notifStatus === 'granted';
  container.innerHTML = `
    <div class="section-title"><h2>⚙️ Impostazioni</h2></div>

    <div class="card">
      <h3>Profili</h3>
      <div class="settings-grid">
        ${field('Nome — colesterolo', `<input data-set="profileF" value="${esc(s.profileF)}">`)}
        ${field('Nome — low-carb', `<input data-set="profileE" value="${esc(s.profileE)}">`)}
        ${field('Supermercato', `<input data-set="market" value="${esc(s.market)}">`)}
        ${field('Ogni quanti giorni fai la spesa', `<input type="number" min="1" max="28" step="1" data-set="shopCadenceDays" value="${s.shopCadenceDays}">`)}
      </div>
      <div class="notice info" style="margin-top:10px">
        <div>
          Il piano parte da <b>${esc(weekdayName(s.planStartDate))} ${esc(fmtDateShort(s.planStartDate))}</b>,
          dalla <b>settimana ${esc(String(s.planCycleStartWeek || 1))}</b> del ciclo ricette.
        </div>
        <button class="btn secondary small" style="margin-top:10px" data-goto="planner">Configura dal Piano →</button>
      </div>
    </div>

    <div class="card" style="margin-top:12px">
      <h3>🧊 Cosa tieni in congelatore</h3>
      <p class="faint" style="margin:0 0 10px">Il Segretario usa questa lista per ricordarti di spostare in frigo per tempo quello che serve nei pasti dei giorni successivi. Spegni le voci che compri sempre fresche.</p>
      <div class="freezer-grid">
        ${freezerCandidates().map(f => `
          <div class="freezer-item ${f.on ? 'on' : ''}">
            <div style="flex:1;min-width:0">
              <div style="font-weight:800;font-size:.85rem">${esc(f.p.name)}</div>
              <div class="faint">${f.cookFromFrozen ? 'si cuoce da surgelato, nessuno scongelamento' : `scongelamento in frigo ~${f.thawHours} ore`}</div>
            </div>
            <button class="switch ${f.on ? 'on' : ''}" data-action="toggleFreezer" data-pid="${f.pid}" aria-label="Attiva o disattiva"></button>
          </div>`).join('')}
      </div>
    </div>

    <div class="card" style="margin-top:12px">
      <div class="row between">
        <div>
          <h3 style="margin:0">🔔 Promemoria del Segretario</h3>
          <p class="faint" style="margin:5px 0 0">Avvisi per scongelamenti, ammolli e preparazioni, calcolati sul pasto e sull'orario reale.</p>
        </div>
        <button class="switch ${notifOn ? 'on' : ''}" data-action="toggleNotifications" aria-label="Attiva o disattiva notifiche"></button>
      </div>
      <div class="notice ${notifOn ? 'info' : ''}" style="margin-top:10px">
        <div>${notifStatus === 'unsupported' ? 'Questo browser non supporta le notifiche.'
          : notifStatus === 'denied' ? 'Le notifiche sono bloccate nelle impostazioni del browser: riattivale per questo sito.'
          : notifOn ? 'Notifiche attive. Il controllo avviene all’apertura, al ritorno nell’app e mentre resta attiva.'
          : 'Notifiche disattivate. Tocca l’interruttore e consenti l’accesso quando richiesto.'}</div>
      </div>
    </div>

    <div class="card" style="margin-top:12px">
      <h3>Budget e obiettivi</h3>
      <div class="settings-grid">
        ${field('Target alimenti (€/settimana)', `<input type="number" min="0" step="1" data-set="budget" value="${s.budget}">`)}
        ${field('Tetto massimo alimenti (€)', `<input type="number" min="0" step="1" data-set="budgetMax" value="${s.budgetMax || 100}">`)}
        ${field('kcal/giorno — colesterolo', `<input type="number" min="0" step="10" data-set="targetKcalF" value="${s.targetKcalF}">`)}
        ${field('kcal/giorno — low-carb', `<input type="number" min="0" step="10" data-set="targetKcalE" value="${s.targetKcalE}">`)}
        ${field('Proteine g/giorno — colesterolo', `<input type="number" min="0" step="5" data-set="targetProteinF" value="${s.targetProteinF}">`)}
        ${field('Proteine g/giorno — low-carb', `<input type="number" min="0" step="5" data-set="targetProteinE" value="${s.targetProteinE}">`)}
        ${field('Fibra g/giorno (obiettivo comune)', `<input type="number" min="0" step="1" data-set="targetFiber" value="${s.targetFiber}">`)}
        ${field('Acqua ml/giorno (obiettivo comune)', `<input type="number" min="0" step="100" data-set="dailyWaterMl" value="${s.dailyWaterMl}">`)}
      </div>
      <p class="faint" style="margin-top:8px">Fino al target la proiezione è regolare; tra target e tetto ricevi un avviso, oltre il tetto viene mostrato lo sforamento reale. Casa &amp; persona resta separata e non aumenta automaticamente il budget alimentare.</p>
    </div>

    <div class="card" style="margin-top:12px">
      <h3>Backup</h3>
      <div class="row">
        <button class="btn secondary" data-action="exportBackup">⬇️ Esporta backup (JSON)</button>
        <label class="btn secondary" style="cursor:pointer">
          ⬆️ Importa backup
          <input type="file" id="importFile" accept=".json,application/json" style="display:none">
        </label>
        <button class="btn danger" data-action="resetAll">🗑 Ripristina dati di fabbrica</button>
      </div>
      <p class="faint" style="margin-top:8px">Il backup include piano, dispensa, spesa, casa &amp; persona e impostazioni. Utile prima di un ripristino o per spostare i dati su un altro telefono.</p>
    </div>

    <div class="card" style="margin-top:12px">
      <h3>App</h3>
      <p class="faint">SpesaSmart si aggiorna automaticamente quando pubblichi una nuova versione su GitHub: controlla ogni minuto e al ritorno in primo piano. Puoi anche forzare il controllo dal pulsante 🔄 in alto.</p>
    </div>
  `;

  container.querySelectorAll('[data-set]').forEach(el => {
    el.addEventListener('change', () => {
      const k = el.dataset.set;
      const isNum = el.type === 'number';
      state.settings[k] = isNum ? (+el.value || 0) : el.value;
      save();
      toast('Impostazione salvata.', 'ok');
    });
  });

  container.querySelectorAll('[data-goto]').forEach(b => {
    b.addEventListener('click', () => window.SpesaSmart.goTo(b.dataset.goto));
  });

  onAction(container, {
    toggleNotifications: async () => {
      if (notifOn) {
        disablePrepNotifications();
        toast('Promemoria telefonici disattivati.');
      } else {
        const ok = await requestPrepNotifications();
        toast(ok ? 'Promemoria telefonici attivati.' : 'Permesso notifiche non concesso.', ok ? 'ok' : 'warn');
      }
      renderSettings(container);
    },
    toggleFreezer: (ds) => {
      const cur = freezerCandidates().find(f => f.pid === ds.pid);
      setFrozen(ds.pid, !cur?.on);
      save();
      renderSettings(container);
    },
    exportBackup: () => {
      const blob = new Blob([exportState()], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `spesasmart-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast('Backup scaricato.', 'ok');
    },
    resetAll: async () => {
      const ok = await confirmModal({ title: 'Ripristinare tutto?', body: 'Tutti i dati (piano personalizzato, dispensa, spesa, casa &amp; persona) verranno persi e sostituiti con i valori di partenza. Questa azione non si può annullare.', okLabel: 'Ripristina', danger: true });
      if (!ok) return;
      resetAll();
      toast('Dati ripristinati.', 'ok');
      renderSettings(container);
    },
  });

  container.querySelector('#importFile')?.addEventListener('change', async (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    const ok = await confirmModal({ title: 'Importare il backup?', body: `Il file <b>${esc(file.name)}</b> sostituirà i dati attuali dell'app. Continuare?`, okLabel: 'Importa', danger: true });
    if (!ok) { ev.target.value = ''; return; }
    try {
      const text = await file.text();
      importState(text);
      toast('Backup importato.', 'ok');
      renderSettings(container);
    } catch (e) {
      toast('File non valido.', 'warn');
    }
    ev.target.value = '';
  });
}
