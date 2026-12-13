# 01 — Architettura

## Stack tecnologico

| Layer | Tecnologia | Note |
|-------|-----------|------|
| Server | Flask | `app.py`: routing, API show/media. Locale: `python app.py` |
| Frontend | HTML5 SPA, ES Modules | nessun bundler, nessuna dipendenza npm |
| Charting | ECharts 5 locale | `static/vendor/echarts.min.js` (niente CDN: funziona offline) |
| Canvas | HTML5 Canvas 2D | ECG (effetto fosforo CRT), cervello, overlay |
| Media | elementi `<audio>`, `<video>`, `<img>` | file in `media/`, serviti da `/media/<name>` con Range |
| Test | unittest, `node --test`, Playwright (Python) + Chrome | vedi 05-show.md §9 |

## Server: `app.py` e `show_model.py`

`app.py` espone `create_app(show_file=None, media_dir=None)` (usata anche dai test). Config:

| Variabile | Default | Effetto |
|-----------|---------|---------|
| `VIZ_SHOW_FILE` | `<root>/show.json` | file dello show |
| `VIZ_MEDIA_DIR` | `<root>/media` | cartella media (solo file di primo livello) |
| `HOST` | `127.0.0.1` | solo per `python app.py` |
| `PORT` | `8000` | solo per `python app.py` (`threaded=True`) |

- `MAX_CONTENT_LENGTH` = 1 MB (body oltre → 413).
- `SEND_FILE_MAX_AGE_DEFAULT` = 0 (niente cache sui file statici in sviluppo).
- Salvataggio atomico: scrittura in `show.json.tmp` + `fsync` + copia della versione precedente in `show.json.bak` + `os.replace`.

`show_model.py` è il port Python delle regole di `static/js/show/state.js` (`validate_show`, `normalize_show`, `kind_of`): stessi messaggi in italiano. Un file media mancante è un **warning**, non un errore.

## Route e API

| Metodo | Path | Risposta |
|--------|------|----------|
| GET | `/` | palco (`templates/index.html`) |
| GET | `/regia` | regia (`templates/regia.html`) |
| GET | `/editor` | editor (`templates/editor.html`) |
| GET | `/media/<name>` | file da `media/`, Range → 206; 404 JSON `{"error"}` se assente, nascosto o con percorso |
| GET | `/api/media` | `{"files":[{name, kind, size}]}` solo estensioni ammesse, ordinati per nome |
| GET | `/api/show` | show JSON; file assente → `{"version":1,"title":"","events":[]}`; corrotto → 500 `{"error"}` |
| PUT | `/api/show` | body JSON (max 1 MB). OK → 200 `{"ok":true,"warnings":[…]}`; errori di validazione → 400 `{"errors":[{index,id,errors}]}`; body non JSON / non oggetto → 400 con `index: -1`; troppo grande → 413 `{"error"}`; scrittura fallita → 500 `{"error"}` |

Dettagli del contratto in [05-show.md](05-show.md) §3.

## show.json e media

- `show.json`: `{version, title, events[]}`, eventi cue con `id` unico. Tipi: `level`, `power`, `chaos`, `audio_play`, `audio_stop`, `video_play`, `video_stop`, `image_show`, `image_hide` (§1 di 05).
- `media/`: file audio (.wav .mp3 .ogg), video (.mkv .mp4 .webm), immagini (.png .jpg .jpeg .webp .gif). Gitignored: si copiano a mano.

## Layout HTML (`templates/index.html`)

CSS Grid con 2 righe × 3 colonne:

```
┌────────────────────────────────────────────┐
│            trend-container (60%)            │  ← grid-column: 1 / -1
├──────────────┬──────────────┬──────────────┤
│ ecg-container│brain-container│bars-container│  ← 40% altezza, 1/3 larghezza ciascuno
└──────────────┴──────────────┴──────────────┘
```

- v0.99b (layout 1C, attuale): `grid-template-columns: 1fr 1fr 1fr 1.25fr`, righe `1fr 0.42fr 0.95fr`; trend su righe 1–2 colonne 1–3; BAGAI voce riga 1 col 4; battito | pressione riga 2 col 4; riga 3: torri, cervello, barre, ECG (ECG sotto i vitali). v0.99c: torri/cervello/barre in una sotto-griglia `#bottom-row` (colonne 1–3) `0.6fr 1.4fr 1fr`; titoli dei box in `.box-title`. Dettagli in [05-show.md §12](05-show.md).
- (storico) v0.99 (layout C): `grid-template-columns: 2fr 1fr`, 3 righe `1fr`; trend su righe 1–2 a sinistra, bocca audio in riga 3 a sinistra; a destra cervello / ECG / barre. `gap: 4px`, `padding: 4px`, bordi pannelli `#1e1e28`. Dettagli in [05-show.md §11](05-show.md).
- Sfondo `#000`, `overflow: hidden`.

Layer sovrapposti (tutti `position: fixed`, `pointer-events: none`):

| Layer | Elemento | z-index | Contenuto |
|-------|----------|---------|-----------|
| 0 | dashboard (`#dashboard`) | auto | 4 grafici |
| 1 | overlay chaos (canvas creato da `overlay.js`) | 999 | confetti, laser, glitch |
| 2 | `#video-layer` | 1000 | finto player video full-screen |
| 3 | `#image-layer` | 1100 | immagine o slideshow a schermo intero (contain) su nero |
| 4 | `#black-layer` | 1150 | velo nero di SFUMA A NERO (v0.99i) |

Se `#video-layer` / `#image-layer` mancano, `video.js` / `image.js` li creano da soli.

## Moduli JavaScript (ES Modules)

Entry point palco: `<script type="module" src="/static/js/app.js">`. Regia ed editor importano `/static/js/show/state.js` (assoluto).

```
app.js
├── engine.js                 KPIEngine
├── charts/trend.js           TrendChart      (ECharts)
├── charts/ecg.js             ECGChart        (Canvas)
├── charts/bars.js            BarsChart       (ECharts)
├── charts/brain.js           BrainChart      (Canvas + sprite)
├── charts/bagai.js           BagaiChart      (Canvas + Web Audio: occhio HAL + 48 barrette bassi/acuti)
├── charts/towers.js          TowersChart     (Canvas: Garisenda e Asinelli in scala reale, ballano solo in chaos)
├── charts/hearts.js          HeartsLayer     (Canvas sopra la fila in basso: cuoricini a 100)
├── charts/vitals.js          HeartRateTile, PressureTile (DOM)
├── version.js                APP_NAME "B.A.G.A.I.", APP_VERSION "0.99"
├── charts/overlay.js         OverlayFX       (Canvas full-screen)
├── charts/outage.js          OutageFX        (Canvas full-screen: BLACKOUT 10 s, ripartenza UPS su DISCONNECTED)
├── show/sequencer.js         Sequencer  → usa state.js, engine, audio, video, image
├── show/audio.js             AudioManager
├── show/video.js             VideoPlayer
├── show/image.js             ImageLayer (immagine + slideshow)
├── show/black.js             BlackLayer (sfuma a nero)
├── show/intermission.js      IntermissionLayer (INTERVALLO: countdown)
├── show/link.js              Link (BroadcastChannel)
└── show/fps.js               FpsMeter

regia.js  → show/state.js, BroadcastChannel "viz-show"
editor.js → show/state.js, GET/PUT /api/show, GET /api/media
```

`show/state.js` è puro (nessun DOM): importabile in Node per i test unit.

## Design modulare dei grafici

Ogni grafico è una classe con interfaccia uniforme:
- `constructor(container)` — inizializzazione nel div contenitore
- `update(kpis)` — riceve lo snapshot KPI e aggiorna la visualizzazione
- `resize()` — gestisce il ridimensionamento

Per aggiungere un nuovo grafico:
1. Creare `static/js/charts/nuovo.js` con classe che espone `constructor`, `update`, `resize`
2. Importare in `app.js` e aggiungere all'array `charts`
3. Aggiungere un `<div>` in `index.html` e adattare il CSS Grid
4. Decidere la cadenza: lenta (tick 500 ms, come bars), trend (50 ms) o per frame (rAF, come ECG)
