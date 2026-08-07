// Vista Impostazioni: profili, budget, target nutrizionali, backup, reset.
import { state, save, resetAll, exportState, importState } from '../core/store.js';
import { esc, onAction, toast, confirmModal } from '../core/dom.js';

function field(label, inputHtml) {
  return `<div class="field"><label>${esc(label)}</label>${inputHtml}</div>`;
}

export function renderSettings(container) {
  const s = state.settings;
  container.innerHTML = `
    <div class="section-title"><h2>⚙️ Impostazioni</h2></div>

    <div class="card">
      <h3>Profili</h3>
      <div class="settings-grid">
        ${field('Nome — colesterolo', `<input data-set="profileF" value="${esc(s.profileF)}">`)}
        ${field('Nome — low-carb', `<input data-set="profileE" value="${esc(s.profileE)}">`)}
        ${field('Supermercato', `<input data-set="market" value="${esc(s.market)}">`)}
        ${field('Inizio del piano (giorno 1)', `<input type="date" data-set="planStartDate" value="${s.planStartDate}">`)}
      </div>
    </div>

    <div class="card" style="margin-top:12px">
      <h3>Budget e obiettivi</h3>
      <div class="settings-grid">
        ${field('Budget alimenti (€/settimana)', `<input type="number" min="0" step="1" data-set="budget" value="${s.budget}">`)}
        ${field('kcal/giorno — colesterolo', `<input type="number" min="0" step="10" data-set="targetKcalF" value="${s.targetKcalF}">`)}
        ${field('kcal/giorno — low-carb', `<input type="number" min="0" step="10" data-set="targetKcalE" value="${s.targetKcalE}">`)}
        ${field('Proteine g/giorno — colesterolo', `<input type="number" min="0" step="5" data-set="targetProteinF" value="${s.targetProteinF}">`)}
        ${field('Proteine g/giorno — low-carb', `<input type="number" min="0" step="5" data-set="targetProteinE" value="${s.targetProteinE}">`)}
        ${field('Fibra g/giorno (obiettivo comune)', `<input type="number" min="0" step="1" data-set="targetFiber" value="${s.targetFiber}">`)}
        ${field('Acqua ml/giorno (obiettivo comune)', `<input type="number" min="0" step="100" data-set="dailyWaterMl" value="${s.dailyWaterMl}">`)}
      </div>
      <p class="faint" style="margin-top:8px">Il budget casa &amp; persona non si imposta qui: dipende dai prodotti attivi nella sezione dedicata (stima mensile automatica).</p>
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

  onAction(container, {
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
