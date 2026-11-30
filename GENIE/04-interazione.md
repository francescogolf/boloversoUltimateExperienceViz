# 04 — Interazione, Loop di Rendering e Performance

## Tastiera

### Palco (`/`, `app.js`)

| Tasto | Azione | Effetto |
|-------|--------|---------|
| **←** | `seq.prev()` | cue indietro (undo) — vedi 05-show.md §2 |
| **→** | `seq.next()` | esegue il cue successivo |
| **W** | `engine.nudge(+1)` | `targetLevel += 0.12` (max 1.0) — KPI migliorano |
| **S** | `engine.nudge(-1)` | `targetLevel -= 0.12` (min 0) — KPI peggiorano |
| **P** | `engine.togglePower()` | off → KPI fanno fade a 0; on → ripartenza da level 0.3 |
| **L** | `engine.toggleChaos()` | on → colori rotanti, overlay, valori più caotici; off → normalità, level 0.3 |
| **F** | fullscreen on/off | solo palco |

Regole comuni:
- Listener `keydown` su `document`, case-insensitive (`e.key.toLowerCase()`).
- **`e.repeat === true` ignorato** (l'auto-ripetizione non genera azioni multiple).
- Con Ctrl, Alt o Meta premuti, W/S/P/L/F sono ignorati (niente conflitti con le scorciatoie del browser).
- Frecce: `preventDefault()`.
- Nessun debounce per W/S: ogni pressione è un nudge discreto. La molla del livello rende il movimento continuo.
- Ogni keydown (e ogni `pointerdown`) richiama `tryUnlock()` per riprovare lo sblocco audio.

### Regia (`/regia`, `regia.js`)

- Frecce → `next` / `prev` via BroadcastChannel; W/S/P/L → `{cmd:"key", key}`.
- Ignorata quando: auto-ripetizione, modal di conferma aperto, focus su `INPUT`/`SELECT`/`TEXTAREA`, Ctrl/Meta/Alt.
- Escape chiude il modal (annulla).

### Comportamento percepito (power)
- **P (spegnimento)**: trend e barre si spengono fluidamente (~13 s al 90%). ECG si spegne **di colpo** (blackout istantaneo). Il cervello si attenua al 25%.
- **P (riaccensione)**: il sistema riparte da livello 0.3 (manuale) o 30 (evento `power on`). Fade-in graduale.
- **W/S ignorati** quando il sistema è spento.

### Comportamento percepito (level)
- **W ripetuto**: throughput sale, battito accelera, barre salgono, latenza scende.
- **A**: modalità Amazzonia on/off (v0.99d, [05-show.md §15](05-show.md)).
- **S ripetuto**: throughput scende, battito rallenta, barre scendono, latenza sale.
- **Nessun tasto**: i grafici continuano a oscillare attorno al livello corrente (rumore e wobble).
- L'effetto di W/S è una curva a S (~2 s per stabilizzarsi), senza gradini.
- **W fino al massimo**: al 100 si attiva l'effetto "100" (vedi 03-charts.md); scendendo con S si spegne.

## Loop di rendering (`app.js`)

Un unico `requestAnimationFrame(frame)` gestisce tutto. Ordine (semplificato):

```
frame(ts)                                  // try/catch: un errore non ferma il loop
│
├── fps.tick(ts)                           // FPS e minimo (vedi sotto)
├── engine.step(dt)                        // easing per frame: level, power, chaos, peak
├── video.tick()                           // timecode, barra e orologio del player video
│
├── renderPaused = video.covering || image.covering
│   └── al ritorno da pausa: reset del timer trend + resize differito
│
├── se ts − lastTick ≥ 500 ms:
│   ├── kpis = engine.tick()               // snapshot KPI (bars, ECG)
│   └── charts[2].update(kpis)             // bars (ECharts)
├── Object.assign(kpis, engine.live())     // stato smooth per ogni frame
│
├── se NON in pausa:
│   ├── se ts − lastTrendPush ≥ 50 ms:     // trend
│   │   └── charts[0].update(sampleTrend + jitter L·P)
│   ├── se chaos: charts[2].update(kpis)   // bars più veloci in chaos
│   ├── charts[1].update(kpis)             // ECG (Canvas) — ogni frame
│   ├── charts[3].update(kpis)             // brain (Canvas) — ogni frame
│   └── overlay.update(kpis)               // effetti chaos — ogni frame
│
└── requestAnimationFrame(frame)
```

Il loop ogni frame ha quindi quattro cadenze: **frame** (ECG, brain, overlay, easing, video tick), **50 ms** (trend), **500 ms** (snapshot KPI e bars), **100 ms** di animazione bars in chaos.

### Render pause
Quando video o immagine coprono completamente lo schermo (opacità piena, flag `covering`), il loop **non chiama** `update()` di grafici e overlay: non si vedono e risparmiano CPU. `engine.step`, `fps.tick`, `video.tick` e lo status continuano. Lo stato è visibile in regia (`RENDER: IN PAUSA`) e nello status come `renderPaused`.

### Perché cadenze diverse?
- **Trend** (50 ms): il campionamento continuo dà scorrimento fluido, con 240 punti di storia.
- **Bars** (500 ms): sufficiente per le transizioni animate di ECharts.
- **ECG, brain, overlay** (frame): movimento continuo, operazioni leggere.

## FPS (`show/fps.js`)

- `fps`: media su 1 s dai timestamp rAF (ring buffer, nessuna allocazione per frame).
- `min`: minimo dall'ultimo `reset()`, ignorando i primi 2 s (grace). Registra anche gli **stall visibili** (intervallo tra frame > 500 ms → FPS istantaneo) e riparte la finestra.
- Con la scheda nascosta (`document.hidden`) il meter si azzera senza registrare nulla.
- Esposto come `__viz.fps` e nello status (`fps`, `fpsMin`); in regia è rosso sotto 25 FPS.

## Status verso la regia (`app.js`)

- Ogni cambiamento chiama `requestStatus()`, che invia lo status **al massimo una volta ogni 100 ms** (coalescenza).
- Inoltre un timer invia lo status ogni **250 ms** (e rilegge `checkAudio()`).
- `ping` riceve risposta immediata.

## Resize

```javascript
window.addEventListener("resize", () => { if (renderPaused) needResize = true; else charts.forEach(c => c.resize()); overlay.resize(); });
```

- **ECharts** (trend, bars): `chart.resize()`.
- **ECG**: `_setup()` ricalcola dimensioni, DPR, riempie di nero, riporta il cursore a 0. Visivamente il canvas si svuota e lo sweep riparte: accettabile, il resize è raro.
- **Brain**: `_setup()` ricalcola il rettangolo di disegno dell'immagine (contain).
- Con la pausa di rendering attiva il resize viene **differito** e applicato al ritorno del palco.

## Performance e robustezza

Sintesi (dettagli in 05-show.md §10):
- Sprite precalcolati per glow ed emoji del brain.
- Pausa di rendering quando video/immagine coprono lo schermo.
- Errori isolati: ogni operazione media in try/catch; il loop di frame non si ferma per un errore.
- Misure: 60 FPS in tutti gli scenari di test headless (incluso chaos e CPU throttle 2×).

## Estensibilità — aggiungere un nuovo grafico

1. **Creare il modulo** `static/js/charts/nome.js`:
   ```javascript
   export class NomeChart {
       constructor(container) { /* init */ }
       update(kpis) { /* aggiorna con snapshot KPI */ }
       resize() { /* gestisci ridimensionamento */ }
   }
   ```
2. **Importare in `app.js`** e aggiungerlo all'array `charts`.
3. **Scegliere la cadenza**:
   - lenta (500 ms): nel blocco `if (tickDue)`;
   - trend (50 ms): nel blocco del trend;
   - frame: fuori dai blocchi, dentro `if (!paused)`.
4. **Aggiungere il contenitore** in `index.html` (`<div id="nome-container" class="chart-box"></div>`) e adattare la CSS Grid.
5. **Se servono nuovi KPI**: aggiungerli in `engine.js` (vedi 02-engine-kpi.md).

## Nota sui KPI condivisi

- `throughputA/B` → trend (campionati con `sampleTrend`).
- `heartRate` → ECG (frequenza dello sweep) e tile battito; `bpSys/bpDia` → tile pressione.
- `bars` (7 valori calcolati in `tick()` da pressure, efficiency, throughputA, load, latency invertita, saturation, flowRate) → barre.
- `peak` → trend, bars ed ECG (effetto "100").

Questo crea correlazioni visive naturali: quando W alza il livello, tutti i grafici reagiscono in modo coerente.
