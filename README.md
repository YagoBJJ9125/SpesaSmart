# SpesaSmart

PWA per gestire pasti, spesa settimanale, dispensa e prodotti per la casa, pensata per due
profili con esigenze diverse (colesterolo e low-carb) e un budget alimentare settimanale fisso.

Online su: https://yagobjj9125.github.io/SpesaSmart/

---

## Come si aggiorna (la parte importante)

L'app controlla da sola il file `version.json`: ogni minuto e ogni volta che la riporti in
primo piano sul telefono. Se il numero di versione sul server è diverso da quello che ha in
memoria, svuota le cache del service worker e si ricarica da sola.

**Per pubblicare un aggiornamento basta alzare il numero in `version.json`.**

```json
{ "version": "15.0.1", "name": "SpesaSmart", "notes": "cosa è cambiato" }
```

Se non cambi `version.json`, il telefono può continuare a mostrare la versione vecchia:
è esattamente il problema che questa struttura risolve.

Il service worker usa una strategia *network-first*: quando c'è rete scarica sempre i file
aggiornati e tiene la cache solo come riserva offline.

In fondo alla pagina compare sempre la versione attiva, così puoi verificare a colpo d'occhio.
Il pulsante 🔄 in alto forza il controllo immediato.

---

## Pubblicazione su GitHub Pages

Carica nella repository **tutti** i file e le cartelle, non solo `index.html`:

```
index.html
manifest.webmanifest
sw.js
version.json
.nojekyll
icon-192.png
icon-512.png
css/styles.css
js/  (tutte le sottocartelle: core, data, engine, views)
```

Poi: **Settings → Pages → Deploy from a branch → main → /(root) → Save**.

> L'app è divisa in moduli ES: se carichi solo `index.html` non funziona nulla.
> Carica sempre l'intera cartella.

## Installazione su Android

Apri il link con Chrome, poi **⋮ → Aggiungi alla schermata Home / Installa app**.
I dati restano salvati sul dispositivo (`localStorage`, chiave `spesasmart.v15`).

---

## Struttura del progetto

```
index.html            guscio: intestazione, tab, contenitori delle viste
css/styles.css        design system: variabili colore, tema chiaro/scuro, componenti
js/main.js            avvio, router fra le viste, tema, aggiornamento

js/core/
  store.js            stato unico in localStorage, migrazione da versioni precedenti,
                      guardia sulle modifiche manuali di dispensa
  dom.js              utility DOM, formattazione €/quantità/date, modali, toast,
                      delega eventi (data-action / data-change)
  updater.js          controllo versione, registrazione service worker, ricarica

js/data/              dati puri, nessuna logica
  products.js         49 prodotti: confezione, prezzo, valori nutrizionali, gruppi sostituibili
  recipes.js          60 ricette con ingredienti, istruzioni, tag dietetici, fonte
  plan.js             piano base di 28 giorni (4 settimane × 7), 5 pasti × 2 persone
  household.js        56 articoli casa/igiene/salute con cicli d'acquisto realistici

js/engine/            logica pura, testabile senza browser
  calc.js             nutrienti e costo di una ricetta, scala porzioni per kcal extra
  planner.js          fabbisogni, copertura dispensa, lista spesa, proiezioni, consumi
  reasons.js          spiega perché un pasto è proposto (dieta, rotazione, kcal, palestra)
  household.js        righe spesa casa, proiezione scorte, acquisti una tantum
  prep.js             agenda del giorno e preparazioni da fare la sera prima

js/views/             una vista per sezione, ognuna si ridisegna da sola
  dashboard.js  planner.js  shopping.js  pantry.js  household.js  prep.js  settings.js
```

La regola è che `data/` non conosce nessuno, `engine/` conosce solo `data/` e `core/store`,
e `views/` è l'unico strato che tocca il DOM. Per cambiare una regola di calcolo si modifica
solo `engine/`, senza rimettere mano alla grafica.

---

## Come funzionano le parti principali

### Budget
Il budget alimentare (€90/settimana, modificabile) è separato da quello di casa & persona.
Gli articoli per la casa non si comprano ogni settimana ma a cicli: nelle settimane in cui
cadono, il totale mostrato sale e l'app lo dichiara esplicitamente, così sai che non è uno
sforamento della spesa alimentare.

Quando la lista supera il budget perché stai riempiendo la dispensa (confezioni intere di
olio, spezie, farina che durano settimane), l'app separa la quota di **scorta che avanza**
dal **consumo effettivo** della settimana.

### Piano ricettario
Ogni pasto dichiara perché è stato proposto: aderenza alla dieta della persona, posizione
nella rotazione settimanale rispetto alle linee guida (legumi, pesce, uova), quota del
fabbisogno calorico coperta, giorni di allenamento, costo stimato.

Ogni pasto segnala anche se hai già tutto in dispensa o cosa manca, **prima** che tu lo scelga.
Puoi cambiare la ricetta, oppure anticipare un pasto di un altro giorno o di un'altra settimana:
lo scambio è reciproco, quindi il piano resta completo e la lista della spesa si riallinea.

Le kcal extra si impostano per persona e si decide in quale pasto farle confluire: le porzioni
e quindi gli ingredienti da comprare si riscalano di conseguenza.

### Spesa
Le righe nascono dal piano pasti, sottraendo quello che hai già in dispensa. Puoi cambiare le
quantità, aggiungere prodotti fuori piano e sostituire un prodotto con un altro dello stesso
gruppo (per esempio la frutta): il fabbisogno si trasferisce sul nuovo prodotto e il piano
resta coerente.

### Dispensa
Mostra per ogni prodotto il fabbisogno della settimana e la proiezione a fine settimana, con e
senza gli acquisti previsti. Se modifichi a mano un valore che si discosta da quello atteso in
base agli acquisti e ai consumi registrati, l'app te lo segnala e chiede conferma prima di
forzarlo: serve a evitare errori di battitura e a tenere i numeri incrociati.

### Casa & persona
Cicli d'acquisto calibrati sui consumi medi di una coppia convivente (carta igienica ~8
rotoli/mese, dentifricio ~1 tubo/mese in due, detersivo piatti ~1 L ogni 2 mesi, lavatrice 3-5
cicli/settimana). Ogni articolo si può disattivare se non lo usate. Gli acquisti una tantum si
aggiungono al volo dalla spesa settimanale.
