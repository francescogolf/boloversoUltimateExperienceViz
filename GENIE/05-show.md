# 05 — Show framework (sequenza di eventi) — CONTRATTO

Questo file è il contratto tra server, palco (`/`), regia (`/regia`), editor (`/editor`) e test.
La logica pura dello stato è in `static/js/show/state.js` (già scritto: NON cambiarne l'API senza aggiornare questo file).

Esecuzione prevista: **laptop locale offline**, Chrome. `python app.py` (o `avvia-show.bat`) → http://127.0.0.1:8000 (env `HOST`, `PORT`).
Tutto deve funzionare senza internet (ECharts è in `static/vendor/echarts.min.js`, nessuna CDN).
Il contratto descrive l'implementazione v2.0 (le differenze rispetto alla stesura iniziale sono già riportate nel testo).

---

## 1. File `show.json`

Percorso: env `VIZ_SHOW_FILE` (default `<root>/show.json`). Media: env `VIZ_MEDIA_DIR` (default `<root>/media`, solo file di primo livello).

```json
{
  "version": 1,
  "title": "Prova generale",
  "events": [
    { "id": "c_a1", "type": "level", "value": 80, "label": "Sale la tensione", "notes": "dopo la battuta X" },
    { "id": "c_a2", "type": "power", "on": false },
    { "id": "c_a3", "type": "chaos", "on": true },
    { "id": "c_a4", "type": "audio_play", "file": "esempio-mp3.mp3", "mode": "overlay", "volume": 1, "loop": false },
    { "id": "c_a5", "type": "audio_stop" },
    { "id": "c_a6", "type": "video_play", "file": "esempio-mkv.mkv", "volume": 1 },
    { "id": "c_a7", "type": "video_stop" },
    { "id": "c_a8", "type": "image_show", "file": "esempio-png.png" },
    { "id": "c_a9", "type": "image_hide" }
  ]
}
```

| type | campi | note |
|------|-------|------|
| `level` | `value` int 1..100 | engine.targetLevel = value/100, transizione morbida esistente (molla) |
| `power` | `on` bool, `level` int 1..100 (facoltativo, solo con `on: true`, v0.99f) | esplicito, NON toggle; `level` = livello raggiunto all'accensione (§17) |
| `chaos` | `on` bool | esplicito, NON toggle |
| `audio_play` | `file` (.wav .mp3 .ogg), `mode` `overlay`(default)\|`replace`, `volume` 0..1 (default 1), `loop` bool (default false) | `replace` = ferma tutti gli audio poi suona |
| `audio_stop` | — | ferma TUTTI gli audio, secco |
| `video_play` | `file` (.mkv .mp4 .webm), `volume` 0..1 (default 1), `muted` (facoltativo, `true` = senza audio, v0.99d), `end` (`close` default / `hold`, v0.99e, §16.3) | sostituisce un eventuale video in corso; con `muted` il video è muto e l'audio in corso continua in sottofondo |
| `amazonia` | `on` true/false (v0.99d) | modalità Amazzonia (§15); esclude chaos |
| `bagai` | `on` true/false (v0.99h) | modalità BAGAI (§19.3): solo occhio HAL + barra audio; esclude chaos e amazonia |
| `disconnect` | — (v0.99d) | grafici in modalità DISCONNECTED (= power off), toglie video e immagine; l'audio continua |
| `video_stop` | — | |
| `image_show` | `file` (.png .jpg .jpeg .webp .gif) | schermo nero + immagine (contain), copre tutto |
| `image_hide` | — | |
| `slideshow` | `files` lista di immagini (≥ 1, in ordine), `interval` secondi 0.5..3600 (default 5) (v0.99i) | slideshow a schermo intero, stessa interfaccia di `image_show`; cicla finché `slideshow_stop` o un altro evento di visualizzazione (§20.1) |
| `slideshow_stop` | — (v0.99i) | chiude slideshow/immagine e torna ai grafici |
| `fade_black` | `duration` secondi 0..60 (default 3) (v0.99i) | sfuma a nero completo sopra tutto; resta nero fino al prossimo evento di visualizzazione (§20.2) |
| `intermission` | `file` immagine (in alto), `minutes` minuti 0.1..180 (default 10) (v0.99j); facoltativi `audio` (.wav .mp3 .ogg), `audio_volume` 0..1 (default 1), `audio_before` secondi 0..10800 (default 0) (v0.99m) | INTERVALLO: 3 s di nero, poi immagine + scritta INTERVALLO + countdown; avvisi al 30% e al 10%; a zero sfuma a nero e resta nero (§21); l'audio finisce `audio_before` s prima della fine del countdown (§23) |
| `audio_volume` | `volume` 0..1 (obbligatorio), `file` (.wav .mp3 .ogg, facoltativo: assente = tutti gli audio in corso) (v0.99n) | cambia subito, senza dissolvenza, il volume degli audio **già in corso** di quel file, senza farli ripartire (§24.1) |
| `glitch` | `duration` secondi 0.2..10 (default 1.5; 0.6 se debole) (v0.99n), `strength` `strong` (default, campo assente) / `soft` (v0.99o) | disturbo digitale breve sopra tutto lo schermo; non cambia lo stato (§24.2) |
| `outage` | — (v0.99i) | BLACKOUT: guasto elettrico di 10 s da DISCONNECTED; l'"UPS" riaccende lo schermo ma resta DISCONNECTED, mai CONNECTED (§20.3) |

Comuni: `id` (stringa unica, obbligatoria), `label` e `notes` opzionali (solo per regia/editor). Validazione: `validateShow()` in state.js (client) e la sua copia Python nel server (stesse regole, stessi messaggi in italiano). Un file media inesistente NON è un errore di validazione: è un **warning** al salvataggio e un errore runtime in regia.

## 2. Semantica (implementata da `state.js`)

- `cursor` = numero di eventi già eseguiti (0..N). FRECCIA DESTRA esegue `events[cursor]` e fa `cursor++` (a fine lista: no-op). FRECCIA SINISTRA fa `cursor--` e annulla `events[cursor]` (a 0: no-op).
- Stato "persistente" `{level, power, chaos, image}` = `computeState(events, cursor)`; default `{50, true, false, null}`.
- POWER ON da spento → level 30 (oppure `level` dell'evento, che si applica sempre se presente, v0.99f); CHAOS OFF da acceso → level 30 (come i tasti P/L).
- Immagine: resta finché arriva `level`/`power`/`chaos`/`video_play`/`image_show` (sostituisce)/`image_hide`. Gli eventi audio e `video_stop` NON la tolgono.
- Video: resta finché `video_stop`, nuovo `video_play` o fine file (poi sfuma e torna l'interfaccia). LEVEL/POWER/CHAOS agiscono sotto, invisibili. Un'immagine copre il video ma il video (e il suo audio) continua.
- **Avanti**: `newS = applyEvent(prevS, ev)`; applicare all'engine SOLO i campi cambiati tra prevS e newS, più il campo principale dell'evento (es. `power on` → `engine.setPower(true)` anche se già on, perché l'operatore potrebbe averlo spento a mano). L'immagine viene sempre allineata a `newS.image`.
- **Indietro (undo)**: applicare l'INTERO `computeState(events, cursor)` (sovrascrive gli override manuali W/S/P/L). Media: se l'evento annullato è `audio_play` → fermare solo l'audio lanciato da quel cue (per `id`); se `video_play` → fermare il video se è quello lanciato da quel cue; `audio_stop`/`video_stop` annullati → NON rilanciano nulla.
- **goto(i)** (solo da regia, per le prove): `cursor = i`, applica l'intero stato, ferma tutti gli audio e il video. Con «Vai al cue selezionato» il cue selezionato diventa quindi il PROSSIMO (`events[i]`), non quello già eseguito.
- Tasti manuali W/S/P/L restano come oggi (nudge/toggle). Tutti i `keydown` con `e.repeat === true` vengono ignorati; W/S/P/L/F con Ctrl/Alt/Meta vengono ignorati. Frecce: `preventDefault`. Solo palco: `F` = toggle fullscreen.

## 3. API server (`app.py`)

| Metodo | Path | Risposta |
|--------|------|----------|
| GET | `/` | palco (`templates/index.html`) |
| GET | `/regia` | regia (`templates/regia.html`) |
| GET | `/editor` | editor (`templates/editor.html`) |
| GET | `/media/<name>` | file da media dir, **Range → 206** (`send_from_directory`, `conditional=True`); 404 `{"error":"file non trovato"}` se assente, nascosto, sottocartella o traversal |
| GET | `/api/show` | 200 show JSON. File assente → 200 `{"version":1,"title":"","events":[]}`. File corrotto → 500 `{"error": "..."}` |
| PUT | `/api/show` | body JSON (max 1 MB). Errori strutturali → 400 `{"errors":[{"index","id","errors":[...]}]}`; errori di primo livello (es. `events` non è una lista) usano `index: -1`. Body non JSON o non oggetto → 400 con `index: -1`. Body oltre 1 MB → 413 `{"error":"show troppo grande (max 1 MB)"}`. Scrittura fallita → 500 `{"error":"salvataggio fallito: ..."}`. OK → 200 `{"ok":true,"warnings":[...]}`; scrittura atomica (tmp + `fsync` + `os.replace`), versione precedente copiata in `show.json.bak` |
| GET | `/api/media` | `{"files":[{"name","kind":"audio"\|"video"\|"image","size"}]}` ordinati per nome; solo estensioni ammesse, niente file nascosti/sottocartelle |

`warnings` = lista di stringhe, es. `"evento 3 (c_a6): file non trovato: x.mkv"`.

## 4. Palco — moduli JS

Tutti sotto `static/js/show/`, ES modules, nessuna dipendenza esterna.

| Modulo | Classe / export | Responsabilità |
|--------|-----------------|----------------|
| `state.js` | funzioni pure | modello (vedi sopra) |
| `sequencer.js` | `Sequencer` | carica show, cursor, `next()`, `prev()`, `goto(i)`, `reload()`; applica stati a engine/image; lancia media |
| `audio.js` | `AudioManager` | `play(cueId, url, {mode, volume, loop, file})`, `stopAll()`, `stopCue(cueId)`, `setCueVolume(cueId, volume)` (voci già in corso, v0.99k), `status()`; max 8 voci (oltre: ferma la più vecchia); rilascio elementi a fine/stop (`pause(); removeAttribute('src'); load()`) |
| `video.js` | `VideoPlayer` | finto player full-screen (vedi §6); `play(cueId, url, file, volume)`, `stop()`, `tick()`, `status()`; un solo video, smontato a stop/fine/errore |
| `image.js` | `ImageLayer` | `show(url, file, cueId)`, `slideshow(urls, files, intervalMs, cueId, key)`, `preload(url)`, `hide()`; fade 300 ms; cache LRU di immagini decodificate (max 5, bitmap grandi); `hide()` annulla le richieste pendenti e ferma lo slideshow |
| `black.js` | `BlackLayer` | velo nero `#black-layer` (z 1150): `fadeIn(ms)`, `clear(ms)`, `set(on)`; `covering` a nero pieno (v0.99i) |
| `intermission.js` | `IntermissionLayer` | schermata INTERVALLO `#intermission-layer` (z 1140): `start(url, file, minutes, cueId)`, `stop(ms)`, `isRunning(cueId)`, `skip(ms)` (test); `covering` mentre è attiva (v0.99j, §21) |
| `link.js` | `Link` | BroadcastChannel `viz-show` (vedi §5) |
| `fps.js` | `FpsMeter` | FPS media 1 s; minimo dall'ultimo reset che include anche gli stall visibili > 500 ms |

Il sequencer precarica l'immagine del cue successivo (`preload`) se è un `image_show`, così appare senza ritardo.

`engine.js` aggiunge setter espliciti SENZA reset impliciti: `setLevel(x01)`, `setPower(bool)`, `setChaos(bool)` (usati dal sequencer). I metodi esistenti `nudge/togglePower/toggleChaos` restano per i tasti manuali.

Livelli z-index: dashboard < overlay chaos (999) < `#video-layer` (1000) < `#outage-layer` (1050, solo durante il BLACKOUT) < `#image-layer` (1100) < `#intermission-layer` (1140) < `#black-layer` (1150).

**Pausa rendering**: quando video, immagine/slideshow o velo nero coprono completamente lo schermo (opacità piena), il loop NON chiama `update()` di grafici e overlay; `engine.step/tick` continuano. Esposto come `renderPaused`.

**Robustezza**: ogni operazione media è in try/catch; `play()` rifiutato (autoplay, file mancante, codec) → errore registrato e inviato alla regia, la sequenza prosegue. `window.onerror`/`unhandledrejection` → registrati. Errori: ultimi 20 `{ts, msg, cueId}`.

**Audio sbloccato**: `AudioContext().state === "running"` oppure `navigator.userActivation.hasBeenActive` (ricontrollato a ogni keydown/pointerdown sul palco) → `audioUnlocked`. Con `avvia-show.bat` Chrome parte con `--autoplay-policy=no-user-gesture-required` e il problema non si pone.

**Autoplay bloccato** (Chrome aperto a mano e cue lanciati solo dalla regia: la finestra del palco non ha mai ricevuto un clic/tasto, quindi il browser rifiuta l'audio con `NotAllowedError`). Nessun media va perso:
- **Audio**: la voce resta in lista come `blocked` (errore in regia, riga media "BLOCCATO: clicca sul palco") e **parte al primo clic o tasto sulla finestra del palco** (`AudioManager.resumeBlocked()`). Undo e `audio_stop` la eliminano normalmente.
- **Video**: riparte subito **muto** (l'autoplay muto è sempre permesso), stato `muted` in regia ("SENZA AUDIO"), e riprende l'audio al primo clic/tasto sul palco (`VideoPlayer.resumeBlocked()`).
- Sul palco, solo finché l'audio è bloccato, compare in basso a destra una scritta discreta grigia "♪ clic per abilitare l'audio"; in regia l'avviso rosso "Clicca una volta sulla finestra del palco". Dopo un clic l'attivazione resta valida per tutta la vita della pagina.
- Test: `tests/e2e/test_12_autoplay_locked.py` (Chrome con la policy desktop di default; lo stato del palco è letto dalla regia perché `page.evaluate` di Playwright concede attivazione utente).

### Hook di debug/test (`window.__viz`)

```
__viz.engine, __viz.charts            // già esistenti
__viz.seq        // Sequencer: .cursor, .events, .state, next(), prev(), goto(i), reload() (Promise)
__viz.audio      // AudioManager: .voices (array {cueId, file, el}), status()
__viz.video      // VideoPlayer: .el (HTMLVideoElement|null), .cueId, status()
__viz.image      // ImageLayer: .current (file|null), .visible (bool), .slideKey, .slideIndex, .slideCount
__viz.black      // BlackLayer: .on, .covering, .opacity
__viz.outage     // OutageFX: .active, .phase, .recovered, .frames
__viz.intermission // IntermissionLayer: .active, .phase, .remaining (ms), .title, .timerText, .covering, skip(ms)
__viz.fps        // FpsMeter: .fps, .min, reset()
__viz.errors     // array errori
__viz.status()   // oggetto status (§5)
__viz.ready      // Promise risolta quando lo show è caricato
```

## 5. Protocollo BroadcastChannel `viz-show`

Regia/editor → palco:
```
{ "type": "cmd", "cmd": "next" | "prev" | "goto" | "key" | "reload" | "stopAllMedia" | "ping", "index"?: int, "key"?: "w"|"s"|"p"|"l" }
```
Palco → tutti:
```
{ "type": "status",
  "cursor": 3, "total": 12, "title": "...",
  "state":  { "level": 80, "power": true, "chaos": false, "amazonia": false, "bagai": false, "image": null,
              "slideshow": null, "black": false },          // stato di sequenza (slideshow: {files: n, interval})
  "screen": { "image": null, "slide": 0, "black": false, "outage": "" },   // cosa copre il palco ora (v0.99i)
  "engine": { "level": 0.79, "power": 1, "chaos": 0, "peak": 0 },          // valori live arrotondati a 2 decimali
  "audio":  [ { "cueId": "c_a4", "file": "x.mp3", "t": 12.3, "dur": 180.0, "loop": false } ],
  "video":  { "cueId": "c_a6", "file": "x.mkv", "t": 3.2, "dur": 95.0 } | null,
  "fps": 59.8, "fpsMin": 54.1, "audioUnlocked": true, "renderPaused": false,
  "errors": [ { "ts": 1764420000000, "msg": "...", "cueId": "c_a6" } ],
  "showError": null | "messaggio se /api/show fallisce"
}
```
Il palco invia `status` a ogni cambiamento, coalescato a massimo 1 ogni 100 ms, e comunque ogni 250 ms; risponde subito a `ping`. La regia considera il palco "non connesso" se non riceve status da > 2 s. L'editor, dopo un salvataggio riuscito, invia `{type:"cmd",cmd:"reload"}`. `reload`: rilegge `/api/show`, `cursor = min(cursor, N)`, applica l'intero stato, NON tocca i media in corso. Se la rilettura fallisce, il palco mantiene gli eventi precedenti e mostra `showError` (solo il primo caricamento parte con una lista vuota).

## 6. Finto player video (stile cruscotto)

Full-screen nero, monospace, palette del cruscotto (rosso `#ff4757`, blu `#3742fa`, grigi `#333/#555/#888`).
- Barra superiore: pallino rosso lampeggiante + `PLAYBACK`, nome file maiuscolo, a destra `CH-01` e data/ora corrente.
- Video al centro, `object-fit: contain`.
- Barra inferiore: timecode `HH:MM:SS:FF / HH:MM:SS:FF` (25 fps), barra di avanzamento gradiente rosso→blu con glow, icone finte ◀◀ ▶/❚❚ ▶▶ (non cliccabili, puramente estetiche).
- Fade-in 300 ms; a fine file o stop fade-out 400 ms poi smontaggio completo.
- Stop subito dopo l'avvio: l'`AbortError` di `play()` causato dal `pause()` è ignorato (non è un errore nel log).

## 7. Regia (`/regia`)

**SOLO dark mode, sfondo nero `#000`, nessuna alternativa/toggle chiaro.** Testo chiaro, accenti rosso/blu del cruscotto.
- Barra stato: palco connesso/non connesso, FPS (rosso se < 25), audio sbloccato (avviso grande se no: "Clicca una volta sulla finestra del palco"), render in pausa, engine live level/power/chaos.
- Lista cue completa (indice, tipo, descrizione via `describeEvent`, label): già eseguiti attenuati, ultimo eseguito evidenziato, PROSSIMO marcato; autoscroll sul prossimo.
- Pannelli grandi "ORA" (ultimo eseguito) e "PROSSIMO" con note.
- Media: audio in corso (file, tempo/durata), video (file, barra avanzamento).
- Log errori (ultimi 20).
- Pulsanti: ◀ Indietro, Avanti ▶, Vai al cue selezionato (con conferma: il cue selezionato diventa PROSSIMO e i media in corso si fermano), Stop tutti i media, Ricarica show, Apri palco (`window.open("/", "viz-stage")`), link Editor.
- Tastiera come il palco (frecce, W/S/P/L inviati via `cmd`), ignorando `e.repeat`.

## 8. Editor (`/editor`)

Dark come la regia. Carica `/api/show` e `/api/media`.
- Titolo show; lista eventi con selezione; aggiungi (scelta tipo), duplica, elimina, sposta su/giù.
- Form per evento in base al tipo; per i media, menu a tendina con i file di `/api/media` filtrati per kind (+ file attuale anche se mancante, segnalato).
- Validazione live con `validateShow`; Salva (PUT) mostra errori 400 o warnings; indicatore modifiche non salvate + `beforeunload`.
- Dopo salvataggio OK: invia `reload` sul canale. Il palco applica anche il nuovo `volume` agli audio già in corso (§22).
- Nessun upload (i file si copiano a mano in `media/`).

## 9. Test

Comandi:

```bash
node --test "tests/unit/*.test.mjs"                  # unit (su Windows usare il glob tra virgolette)
python -m unittest tests.test_api                    # API Flask
python -m unittest discover -s tests/e2e -t . -v     # E2E
```

| Suite | File | Test | Copre |
|-------|------|------|-------|
| Unit | `tests/unit/state.test.mjs` + `sequencer.test.mjs` | 49 | `state.js` (incl. `bar`/`bar_release`, `audioDrivesMouth`) e `sequencer.js` con engine/audio/video/image finti |
| API | `tests/test_api.py` | 28 | Flask test client su directory temporanee: pagine, `/media` (Range, 404), listing, `GET/PUT /api/show` (corrotto, atomico, `.bak`, warning, 400/413), tutte le regole di validazione |
| E2E 01 | `test_01_sequencer.py` | 13 | cursore, frecce, auto-ripetizione ignorata, pressioni rapide, `goto`, `reload` |
| E2E 02 | `test_02_engine_events.py` | 19 | LEVEL, POWER, CHAOS: valori, peak, reset a 30, interazione con W/S/P/L, undo |
| E2E 03 | `test_03_audio.py` | 24 | AUDIO play/stop: overlay e replace, volume, loop (anche WAV), max 8 voci, undo per cue, file mancanti/corrotti, fine naturale |
| E2E 04 | `test_04_video.py` | 25 | VIDEO play/stop: layer e cromatura, timecode, volume, render pause, sostituzione, fine, errori, fade-out, sequenze rapide |
| E2E 05 | `test_05_image.py` | 18 | IMMAGINE: copertura, sostituzione, clear da altri eventi, undo, errori (layer nascosto), sequenze rapide |
| E2E 06 | `test_06_chains.py` | 5 | catene di avanti/indietro su show misto, confronto con un modello di riferimento indipendente |
| E2E 07 | `test_07_regia.py` | 24 | regia: connessione e lista cue, pulsanti, tastiera, modal "Vai al cue", media panel, FPS, error log, dark mode, riconnessione |
| E2E 08 | `test_08_editor.py` | 29 | editor: caricamento, aggiungi/duplica/elimina/sposta, validazione live, salvataggio, warning, beforeunload, reload del palco dopo il salvataggio |
| E2E 09 | `test_09_robustness.py` | 14 | show corrotto o malformato, reload fallito, codici API su HTTP, eccezioni e rejection catturate, log capped a 20, `ping`, comando sconosciuto |
| E2E 10 | `test_10_perf.py` | 10 | budget FPS (`fps.min ≥ 25`) in idle, peak, chaos, chaos al 100, video, immagine, due audio + video, ripresa dopo immagine su chaos, CPU throttle 2× (4× informativo) |
| E2E 11 | `test_11_soak.py` | 1 | ~60 s di avanti/indietro su show misto: heap e DOM |
| E2E 12 | `test_12_autoplay_locked.py` | 5 | Chrome con autoplay bloccato: audio in attesa e partenza al clic, video muto poi audio, indicatori |
| E2E 13 | `test_13_stage_v099.py` | 15 | layout C, nome/versione, KPI gigante semitrasparente, bocca (piatta, attiva, `mouth:false`, fallback senza Web Audio, power off), FPS con bocca + chaos |
| E2E 14 | `test_14_bars.py` | 24 | barre agganciate (oscillazione, rilascio, rilascia tutte, undo, goto, reload, power, chaos), pannello regia, editor, trend vivace e wobble |
| E2E 25 | `test_25_volume_glitch.py` | 5 | VOLUME AUDIO (per file e per tutti, undo, reload, regia, editor) e GLITCH (durata, ripristino stili, sopra un'immagine, undo) |

Le E2E usano Playwright (Python, sync API) con `channel="chrome"` (serve H.264), un server Flask avviato dal test su porta libera con show e media temporanei. Totale E2E: 222 test.

## 10. Prestazioni e robustezza

**Prestazioni**
- **Pausa di rendering**: con video o immagine a schermo pieno, grafici e overlay non si aggiornano (vedi §4).
- **Brain**: glow e emoji sono sprite precalcolati (una volta per colore; 12 tinte in chaos), disegnati con `drawImage`. Max 260 cerchi, max 18 emoji.
- **Trend**: buffer di 240 punti, campionamento ogni 50 ms. **ECG**: canvas, 3 px per frame.
- **Audio**: max 8 voci contemporanee (la più vecchia viene fermata); gli elementi finiti o fermati vengono rilasciati (`pause`, `removeAttribute('src')`, `load`).
- **Video**: un solo video alla volta, smontato completamente a stop, fine o errore (nessun nodo residuo).
- **Immagini**: cache LRU di 5 bitmap decodificate; il sequencer precarica l'immagine del cue successivo.
- **Status**: coalescato (max 1 ogni 100 ms, più ogni 250 ms).

**Robustezza**
- Ogni operazione media in try/catch: un errore (file mancante, codec, autoplay rifiutato) viene registrato, inviato alla regia, e la sequenza prosegue.
- `window.onerror` e `unhandledrejection` registrati nel log (ultimi 20).
- Il loop di rendering è protetto da try/catch: un errore in un frame non ferma l'animazione.
- File di show corrotto o assente: il palco resta funzionante e mostra `showError`.
- **Watchdog di caricamento** (inline in `index.html`): se dopo 4 s i moduli del palco non sono partiti (`window.__viz` assente, es. un file JS perso dal server di sviluppo sotto carico) la pagina si ricarica da sola, al massimo 5 volte di fila (contatore in `sessionStorage`, azzerato a caricamento riuscito). Test: `test_09_robustness.TestStageWatchdog`.
- **Palco e regia devono essere FINESTRE separate, mai schede della stessa finestra**: una scheda nascosta non riceve `requestAnimationFrame` e il palco si congelerebbe. `avvia-show.bat` apre due finestre e passa a Chrome `--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows`, così il palco non viene rallentato neanche se coperto da un'altra finestra.

**Misure** (test E2E in Chrome headless, `test_10_perf` e `test_11_soak`):
- 60 FPS in tutti gli scenari: idle, level 100, chaos, chaos a 100, video, immagine, due audio + video, ripresa dopo immagine su chaos, incluso chaos con CPU throttle 2×.
- Soak di 60 s con avanti/indietro continuo su show misto: heap +0.4 MB, DOM stabile.
- Le misure sono headless: la verifica sul portatile dello show con GPU reale è in INDEX.md (TODO).

---

## 11. v0.99 — "B.A.G.A.I." (contratto delle modifiche)

### 11.1 Layout palco (mockup C)
CSS Grid 2 colonne (`2fr 1fr`) × 3 righe uguali:

```
┌──────────────────────────────┬───────────┐
│                              │  cervello │
│   trend rosso/blu            ├───────────┤
│   + KPI gigante semitrasp.   │   ECG     │
├──────────────────────────────┼───────────┤
│ bocca audio  (B.A.G.A.I. v0.99 in basso a sx) │  barre  │
└──────────────────────────────┴───────────┘
```
- KPI centrale del trend: molto più grande (≈ 45–55% dell'altezza del pannello), bianco-azzurro semitrasparente (`rgba(235,240,255,0.16)`), centrato, **dietro** le linee. Con `peak` pulsa ancora rosso↔blu (stessa semitrasparenza, un po' più opaco). "DISCONNECTED" resta leggibile sopra.
- Nome e versione: `B.A.G.A.I.` grande (≈ 28–36 px, ciano `#19e3ff`, letter-spacing ampio) + `v0.99` più piccolo in viola `#a259ff`, in basso a sinistra del box bocca. Costanti in `static/js/version.js` (`APP_NAME`, `APP_VERSION`), usate anche nel `<title>` del palco e nell'intestazione di regia/editor.
- Palette: rosso `#ff4757` e blu `#3742fa` dominanti (linee trend); accenti futuristici viola `#a259ff` e ciano `#19e3ff` (bocca, nome); bordi pannelli `#1e1e28`.

### 11.2 Bocca audio (`mouth.js`, rimossa in v0.99b: sostituita da BAGAI voce §12.2; restano la catena Web Audio e il flag `mouth`)
- Canvas. Due linee orizzontali vicine al centro, piatte nel silenzio, come labbra astratte: **sopra** (viola `#a259ff`) la forma d'onda delle **basse** frequenze, **sotto** (ciano `#19e3ff`) quella delle **alte**. Inviluppo che va a zero ai bordi (angoli della bocca), glow leggero.
- Web Audio: un solo `AudioContext` condiviso (quello già usato per lo sblocco audio in `app.js`). `MouthChart.input` (GainNode) → `BiquadFilter lowpass ~250 Hz` → `AnalyserNode` bassi; `input` → `highpass ~2 kHz` → `AnalyserNode` acuti. Auto-gain separato per ciascuna banda (gli acuti sono deboli). Ogni frame: `getFloatTimeDomainData` (fftSize 1024/2048), disegno decimato (~160 punti).
- `AudioManager`: ogni voce crea `createMediaElementSource(el)` → `ctx.destination` (deve continuare a suonare normalmente); se la voce ha `mouth: true` collega anche → `mouth.input`. Al rilascio della voce `disconnect()` dei nodi. Se il contesto non esiste o fallisce → l'audio suona come prima senza bocca (mai bloccare l'audio per la bocca).
- Soglie volutamente basse (gate RMS 0.00025/0.00015, auto-gain con floor 0.004/0.0015): anche tracce molto piane (≈ −45 dBFS, come l'mp3 d'esempio fatto di impulsi radi) muovono le labbra; il silenzio digitale resta piatto.
- `audio_play.mouth` (bool, **default true**: assente = true; `audioDrivesMouth(ev)` in state.js). Il sequencer lo passa ad `AudioManager.play(..., {mouth})`. Editor: checkbox "anima BAGAI (voce)" (spuntata di default; in v0.99 si chiamava "anima la bocca").
- Test hook: `__viz.mouth` con `.levelLow`, `.levelHigh` (RMS 0..1 dell'ultimo frame) e `.active` (bool).

### 11.3 Trend più movimentato
Rumore di fondo più forte e **indipendente dal livello** (anche a livello 0/100 si vede movimento ampio), oscillazioni casuali ("wobble") molto più frequenti: intervallo 2–6 s, durata 1.2–2.5 s; jitter in `app.js` non più proporzionale al livello. Resta tutto scalato da `power` (spento = piatto). Parametri in testa a `engine.js`.

### 11.4 Barre più movimentate + barra impostabile
- Più rumore per barra e "calci" casuali più frequenti (stesso wobble del trend).
- Nuovi eventi (state.js): `{"type":"bar","bar":1..7,"value":0..100}` aggancia la barra N (1 = più a sinistra) al livello; `{"type":"bar_release","bar":0..7}` la libera (0 = tutte). Stato di sequenza `state.bars` = array di 7 (`null` = libera). Entrambi tolgono un'immagine visibile (come LEVEL).
- Engine: `setBarHold(i0, value|null)` (i0 0..6, value 0..100). La barra agganciata **continua a oscillare** attorno al livello scelto (rumore proprio, scalato da power e amplificato in chaos), raggiunge il livello con una transizione morbida (~1.5 s) e torna morbidamente ai valori naturali quando viene rilasciata. Il calcolo dei 7 valori si sposta nell'engine: `kpis.bars` = array di 7 valori 0..100 finali; `bars.js` li disegna.
- Sequencer: avanti applica le barre cambiate (+ la barra dell'evento), undo/goto/reload applicano tutto `state.bars`.
- Regia: pannello "Barre" con scelta barra 1..7, slider/numero 0..100, "Imposta", "Rilascia", "Rilascia tutte" → `{type:"cmd",cmd:"bar",bar:1..7,value:0..100|null}` e `{cmd:"bar",bar:0,value:null}` (tutte). È un override live come W/S (non entra in sequenza; un undo ripristina lo stato della sequenza). Lo status espone `engine.barHold` (array di 7, `null` o 0..100).

---

## 12. v0.99b — BAGAI voce, torri, vitali (contratto)

Spunti presi da un mockup esterno (`bagai.html`, solo per l'idea grafica: i suoi testi NON vanno usati). Sfondo del palco **sempre nero `#000`**.

### 12.1 Layout (1C rivisto)
Griglia 4 colonne `1fr 1fr 1fr 1.25fr`, 3 righe `1fr 0.42fr 0.95fr`, gap 4px, bordi `#1e1e28`:

```
┌──────────────────────────────────────┬──────────────┐
│                                      │ BAGAI · voce │  riga 1
│  trend rosso/blu + KPI gigante       │  (occhio +   │
│                                      │   barrette)  │
│                                      ├──────┬───────┤
│                                      │battito│pressione│ riga 2 (bassa)
├─────────┬─────────┬─────────┬────────┴──────┴───────┤
│  TORRI  │ CERVELLO│  BARRE  │        ECG            │  riga 3
└─────────┴─────────┴─────────┴───────────────────────┘
```
ECG (col 4, riga 3) sta esattamente sotto battito/pressione: cuore ed ECG adiacenti.

### 12.2 BAGAI · voce (`static/js/charts/bagai.js`, sostituisce `mouth.js`)
- Occhio "HAL 9000": cerchi concentrici (anello esterno `#151c3a` bordo `#2a3a72`, poi `#3a0a12`, `#8a1420`, `#d8202f`, `#ff8a93`, pupilla blu `#4d7dff`, riflesso bianco semitrasparente) su fondo nero. I raggi interni pulsano con il volume (RMS) dell'audio che anima BAGAI; a riposo un respiro lentissimo appena percettibile.
- Sotto l'occhio una fila di **~48 barrette verticali** simmetriche rispetto a una linea orizzontale, alternate rosso `#ff3b4a` (bassi) / blu `#4d7dff` (acuti), con inviluppo a campana (centrali più alte). Altezze da `AnalyserNode` (spettro, bin logaritmici: rosse dalla banda bassa ~40–500 Hz, blu dalla banda alta ~1.5–8 kHz), auto-gain e smoothing come la bocca v0.99 (soglie basse: anche audio molto piano muove le barre). Silenzio = barrette minime (2 px) immobili.
- Nome `B.A.G.A.I.` + `v0.99` (entrambi viola `#a259ff` da v0.99c) in basso a sinistra del box. Nessun altro testo.
- Stessa catena Web Audio della bocca (`AudioManager` → `input`), stesso flag `audio_play.mouth` (in editor l'etichetta diventa "anima BAGAI (voce)"). Hook test `__viz.bagai` con `levelLow`, `levelHigh`, `active`, `eyeScale`.
- Canvas unico, barre disegnate con `fillRect` (niente allocazioni per frame), glow leggero solo sull'occhio (sprite pre-renderizzato o gradiente creato una volta).

### 12.3 Torri (`static/js/charts/towers.js`)
- Proporzioni reali: **Garisenda** 48 m, pendenza ≈ 4° verso **sinistra**, **rossa** `#ff4757`, a **sinistra**; **Asinelli** 97,2 m, pendenza ≈ 1,3° verso **destra**, **blu** `#3742fa`, a **destra**. Larghezze di base reali circa uguali (~8 m), leggera rastremazione, merlatura/sommità semplice in cima all'Asinelli. Scala comune (Asinelli ≈ 85% dell'altezza utile), linea di terra `#2a3a72`.
- Etichette: nome + altezza + inclinazione per ciascuna (es. `GARISENDA 48 m · 4°`, `ASINELLI 97 m · 1,3°`), testo piccolo grigio-azzurro sotto/accanto.
- **Immobili**. Solo in CHAOS (`kpis.chaos > 0.5`, con transizione morbida): ballano (oscillazione laterale), si alzano e abbassano (scala verticale), cambiano inclinazione e colori (hue rotante). All'uscita dal chaos tornano morbidamente alla posa esatta.
- Si disegna solo quando cambia qualcosa (fuori dal chaos: una volta + resize).

### 12.4 Vitali (`static/js/charts/vitals.js`: `HeartRateTile`, `PressureTile`)
- **Battito**: numero grande rosso `#ff3b4a` + `bpm`, pallino che lampeggia a ogni battito (frequenza = heartRate). Valore = `round(kpis.heartRate)`, aggiornato al massimo ogni ~1.5 s (leggibile). Power off → `--`.
- **Pressione**: `SIS/DIA` grande blu `#4d7dff` + `mmHg`. Engine: `bpSys`, `bpDia` nel `tick()`: base sana 110/80; con livello basso scende pochissimo, con livello alto sale un po' (es. sis ≈ 106 + 16·L^1.5, dia ≈ 76 + 8·L^1.5) + rumore ±2; in chaos valori ballerini; × power (spento → `--/--`). Testo aggiornato al massimo ogni ~2 s.

### 12.5 Trend rosso/blu: media fissa, ±8
- Media `m = level·100·power` (esattamente il livello). Le due linee sono **speculari**: `A = m + d`, `B = m − d`; una sale e l'altra scende dello stesso valore.
- `d` = rumore (oscillatori + wobble) **limitato a ±8 punti** sulla scala 0–100 (soft clamp, niente piatti a 8). In CHAOS il limite salta (valori impazziti come prima). Spento → `d → 0`.
- Le linee seguono le transizioni di livello (molla esistente) senza scalini.

### 12.6 KPI centrale più leggibile
- (Superato da §18.2, v0.99g.) Valore mostrato = `round(m)` più un piccolo jitter ±2, **campionato ogni ~3 s**; il passaggio al nuovo valore è un breve conteggio (~400 ms). Se il livello cambia di più di 8 punti (cue o W/S) il KPI si aggiorna subito (con lo stesso conteggio). Effetto "100" invariato.

---

## 13. Eventi simultanei ("insieme al precedente")

- Campo opzionale su **qualsiasi** evento: `"with_prev": true` → l'evento parte **insieme al precedente**, con la stessa FRECCIA DESTRA. Più eventi consecutivi con `with_prev` formano un **gruppo** (es. AUDIO ▶ + IMMAGINE, LIVELLO + CHAOS + BARRA). Tipi qualsiasi, anche diversi.
- Non ammesso sul primo evento (errore di validazione); valore solo booleano (`state.js` e `show_model.py`).
- Sequencer: **avanti** esegue l'intero gruppo in ordine (stesse regole per evento di §2); **indietro** annulla l'intero gruppo (ferma i media lanciati da ciascun evento, poi applica una volta sola lo stato calcolato); **goto** su un indice interno a un gruppo va all'inizio del gruppo. Helper in `state.js`: `isLinked(ev)`, `groupBounds(events, i)`.
- Editor: checkbox "insieme al precedente" (`data-testid=f-with-prev`, disabilitata sul primo evento); le righe collegate sono rientrate con `↳ +` (classe `linked`).
- Regia: righe collegate rientrate con `↳ +`; le schede ORA e PROSSIMO mostrano tutto il gruppo (descrizioni unite da `+`, con label e note di ciascun evento).
- Test: `tests/unit/groups.test.mjs`, `tests/test_api.py::test_with_prev_groups`, `tests/e2e/test_16_groups.py`.

## 14. v0.99c — ritocchi del palco

- **Titoli dei box** (`.box-title`, HTML sopra il grafico, monospace grassetto `#8fa3d6`, in alto a sinistra): `TOWERS SLOPE` (in v0.99c `PENDENZA TORRI`), `BRAIN ACTIVITY`, `KEY PERFORMANCE INDICATORS`, `ECG`. Le barre (ECharts) rimettono il titolo dopo `echarts.init`, che svuota il contenitore; la griglia delle barre parte a `top: 42`.
- **Riga in basso**: torri, cervello e barre stanno in `#bottom-row` (colonne 1–3) con `grid-template-columns: 0.6fr 1.4fr 1fr`: box torri stretto, cervello più largo, barre invariate; ECG invariato (col 4).
- **Torri**: più vicine (basi a 40% e 60% della larghezza), Asinelli ≈ 92% dell'altezza utile sotto il titolo. Etichette grandi (`fs = clamp(12, min(w/11.5, h·0.075), 30)` px) su due righe sotto la linea di terra: `GARISENDA` / `4°` allineata a sinistra, `ASINELLI` / `1,3°` allineata a destra (non si sovrappongono mai).
- **Cervello**: cerchi esatti (dischi pieni, niente sfumatura/glow), più radi: `rate = (0.7 + 16·L²) × P` (×2 in chaos). Immagine centrata nello spazio sotto il titolo.
- **ECG**: la traccia PQRST (da −0.18 a +1.0) è centrata verticalmente nello spazio sotto il titolo: il suo punto medio coincide con il centro dell'area, la linea di base risulta più in basso della metà del box; ampiezza = 62% dell'area. `ECGChart._geom()` → `{cy, amp, mid}`.
- **Battito** (`engine.heartRateBand(m)`, m = media delle linee rosso/blu = level×100×power): oscilla molto lentamente fra 58–62 a m = 0, 60–65 a m = 40 (salita lineare), poi sale sempre più forte (curva `^1.8`) fino a 100–120 a m = 100. L'ECG accelera di conseguenza.
- **Nome**: `B.A.G.A.I.` nello stesso viola `#a259ff` della versione.

## 15. v0.99d — Amazzonia, DISCONNECTED, video muto

### 15.1 Modalità AMAZZONIA (evento `amazonia` on/off, tasto live **A** su palco e regia)
- Stato: campo `amazonia` (default `false`). `amazonia ON` spegne chaos e `chaos ON` spegne amazonia (si escludono). Il livello NON viene toccato né all'ingresso né all'uscita: resta selezionabile come in modalità normale (eventi LIVELLO, W/S).
- Motore: `engine.amazon` 0..1 con rampa morbida (`AMAZON_RATE` 1.2/s), `setAmazon(on)`, `toggleAmazon()`, in `kpis.amazon`.
- **Trend**: linee da rosso/blu a due verdi (chiaro `#5dff7a`, scuro `#0fa968`), con sfumatura graduale. Rumore di fondo veloce −35%, niente perturbazioni casuali (eventi wobble e jitter per campione azzerati): restano le oscillazioni lente, linee più dolci. Specularità e limite ±8 invariati.
- **Torri**: ferme (pose esatta), solo il colore passa a verde (Garisenda `#5dff7a`, Asinelli `#0fa968`).
- **Cervello**: cerchi in 3 verdi: chiaro `#9dffb0`, scuro `#12863f`, verde acqua `#1de9b6`.
- **Barre KPI**: si alzano di +18 punti (× power; le barre bloccate restano al loro livello), palette dal giallo al verde (`#f7e94a` → `#22a84b`).
- **Pressione**: −6 sistolica, −4 diastolica.
- **Battito**: stessa curva della modalità normale (§14), segue il livello.
- ECG, BAGAI, overlay: invariati. (v0.99g: ECG, battito e pressione ora diventano verdi, vedi §18.1.)
- Regia: riga motore con `A ON/OFF`.

### 15.2 Evento DISCONNECTED (`disconnect`)
- Stato: `power = false`, immagine rimossa. Il sequencer ferma il video; l'audio continua. Chaos/amazonia/livello restano memorizzati.
- Indietro: riapplica lo stato precedente (power e immagine tornano), il video NON riparte (come `video_stop`).
- Un successivo `POWER ON` riporta il livello a 30 (come dopo un POWER OFF).

### 15.3 Video senza audio (`video_play` con `muted: true`)
- Checkbox editor "senza audio (l'audio in corso resta in sottofondo)" (`data-testid=f-video-muted`; spuntata scrive `muted: true`, tolta rimuove il campo).
- Il player mette `el.muted = true`; `status().silent = true`; in regia il video è marcato `(muto)`. L'audio già in riproduzione non viene toccato.

### 15.4 Test
`tests/unit/amazonia.test.mjs`, `tests/test_api.py::test_amazonia_disconnect_video_muted`, `tests/e2e/test_18_amazonia.py`.

## 16. v0.99e — cuoricini su tutta la fila, emoji più grandi, video che resta nero

### 16.1 Cuoricini a 100 (`static/js/charts/hearts.js`, `HeartsLayer`)
- Quando il KPI principale arriva a 100 (`kpis.peak > 0.3`, power on), i cuoricini rossi/blu compaiono sovrapposti a **tutte** le visualizzazioni della fila in basso: torri, cervello, barre KPI, ECG. Prima erano solo nell'ECG.
- Un unico `<canvas id="hearts-layer">` nella griglia del palco (`grid-column: 1 / 5; grid-row: 3`, `z-index: 10`, `pointer-events: none`) sopra i quattro box.
- A ogni picco R dell'ECG (`ECGChart.onBeat`, collegato in `app.js`) parte una raffica di 1–2 cuori in ciascuno dei quattro box; in più cuori che salgono dal basso su tutta la larghezza (~9/s a peak pieno). Massimo 120.
- Più grandi: raffica 28–54 px, ambiente 22–46 px (prima 12–26 / 9–23).
- Hook di test: `__viz.hearts` (`.hearts`, `.spawned`, `.boxes`).

### 16.2 Emoji in chaos
- Nuove: ⛷️ sciatore, 🧝‍♀️ elfa, 🚀 razzo (oltre a 🐴 🐱 🐬 💃 🕺). `CHAOS_EMOJI` esportato da `brain.js`.
- Più grandi: `0.12 + rand × 0.08` della larghezza dell'immagine (prima `0.06 + rand × 0.05`), sprite 160 px.

### 16.3 Video: al termine si chiude o resta nero (`video_play.end`)
- `end` facoltativo: `"close"` (default, campo assente) = alla fine naturale sfuma e torna l'interfaccia KPI; `"hold"` = alla fine naturale resta il player (cornice, timecode a fine, scritta `END`) con lo schermo nero, in attesa della prossima azione. Serve per mandare video in sequenza senza mai tornare ai KPI.
- Video in attesa: `VideoPlayer.ended = true`, `status().ended/hold`, il palco resta coperto (`renderPaused`). Si chiude con `video_stop`, con un nuovo `video_play` o con Indietro (annulla il cue).
- Sostituzione senza lampi: se un video copre ancora il palco (in riproduzione o in attesa) il nuovo player compare subito, senza dissolvenza, quindi i KPI non si vedono tra un video e l'altro.
- Editor: select "AL TERMINE DEL VIDEO" (`data-testid=f-video-end`): "Si chiude e torna ai KPI" / "Resta lo schermo nero (attende la prossima azione)"; nell'elenco `(resta nero)`. Regia: "FINITO: schermo nero, in attesa".
- Validazione (JS e Python): `end deve essere close o hold`.

### 16.4 Test
`tests/unit/videohold.test.mjs`, `tests/test_api.py::test_amazonia_disconnect_video_muted` (anche `end`), `tests/e2e/test_19_hearts_video_hold.py`.

## 17. v0.99f — POWER OFF più veloce, DISCONNECTED più grande, POWER ON con livello e CONNECTED

### 17.1 POWER OFF / DISCONNECTED
- Lo spegnimento è molto più rapido (≈ 2.5 s invece di ~13 s) e arriva a **esattamente 0**: `engine.power` viene forzato a 0 sotto 0.01; trend, KPI gigante (`0%`), barre (anche quelle bloccate), battito e pressione vanno a 0 anche in chaos. Vedi 02-engine-kpi.md. Vale anche per l'evento `disconnect` e il tasto P.
- Scritta "DISCONNECTED" molto più grande: `fontSize = max(36, min(0.2 × altezza pannello, larghezza / 8.4))` (prima 28 px fissi), sempre rossa `#ff3333`, posizione `top: 10%`. Ricalcolata al resize (`TrendChart._bannerFont`).

### 17.2 POWER ON con livello e CONNECTED
- Campo facoltativo `level` (intero 1..100) su `power` con `on: true`: lo stato va a quel livello (anche se il power era già acceso). Senza `level` il comportamento resta quello di prima (30 se era spento). Validazione JS e Python: `level deve essere un intero 1..100`. Descrizione: `POWER ON → 70`.
- Sequencer: con `level` presente chiama sempre `engine.setLevel` (campo principale dell'evento).
- A ogni passaggio spento→acceso del motore compare per **6 secondi fissi** la scritta **CONNECTED** al posto di DISCONNECTED: stesso font e dimensione, verde `#2ee66b`. Poi sparisce (a quel punto il power è già sopra 0.5, quindi DISCONNECTED non ricompare). Scatta anche col tasto P manuale e con Indietro che riaccende (es. annullando un DISCONNECTED); un POWER ON con power già acceso non la mostra.
- Editor: per POWER su ON compare "LIVELLO ALL'ACCENSIONE (1..100)" (`data-testid=f-power-level`, default 30 per i nuovi eventi); passando a OFF il campo `level` viene rimosso.
- Hook di test: `__viz.charts[0].banner`, `__viz.engine.connectedAt`, `engine.isConnecting()`.

### 17.3 Test
`tests/unit/powerconnected.test.mjs`, `tests/test_api.py::test_power_on_level`, `tests/e2e/test_20_power_connected.py`.

## 18. v0.99g — Amazzonia verde anche su parametri vitali ed ECG, KPI stabile sul livello

### 18.1 Amazzonia: battito, pressione, ECG verdi
- Con `kpis.amazon` (0..1, stessa rampa morbida del resto) i colori sfumano negli stessi due verdi del trend: **battito** (numero, `bpm`, pallino) rosso `#ff3b4a` → verde chiaro `#5dff7a`; **pressione** blu `#4d7dff` → verde scuro `#0fa968`; **linea ECG** `#ff7070` → `#5dff7a`. All'uscita tornano ai colori normali. In chaos l'ECG resta arcobaleno.
- `vitals.js`: `mixHex(a, b, t)` (esportata, usata anche da `ecg.js`); il colore delle tile è quantizzato a 1/40 per toccare il DOM solo quando cambia. Hook di test: `__viz.vitals.hr.color`, `__viz.vitals.bp.color`, `__viz.charts[1].lineColor`.

### 18.2 KPI centrale stabile sul livello
- La media delle due linee era già esattamente `m = level × 100 × power` (linee speculari); a muoversi era il **numero** del KPI. Ora (`trend.js` `_kpi`):
  - mentre la media si muove (cue LIVELLO, W/S, rampa di power) il numero la **segue direttamente** (`round(m)`, nessun jitter, nessuna attesa dei 3 s): appena la media si sposta di più di `KPI_FOLLOW = 0.6` dal valore mostrato, si aggiorna;
  - a media ferma, ogni ~3 s mostra `round(m)` più un jitter di **al massimo ±1** (`KPI_JITTER = 1`, prima 2), con il breve conteggio di 400 ms.
- La molla del livello è più rapida (`LEVEL_OMEGA` 3.0, prima 2.0): un cue da 20 a 80 porta il KPI entro 1 punto in ≈ 2 s (prima fino a ~6 s, perché l'ultimo tratto sotto gli 8 punti aspettava il campione successivo).
- Nota: dopo un POWER ON la salita resta legata alla rampa di accensione (lenta, ~13 s per il 90%).

### 18.3 Test
`tests/e2e/test_21_amazonia_vitals_kpi.py`; `test_15_trend.py::test_kpi_changes_rarely_at_steady_level` ora richiede ±1.

## 19. v0.99h — Amazzonia psichedelica, chaos audio-reattivo, modalità BAGAI

### 19.1 Amazzonia
- **BAGAI in verde** (`bagai.js`): occhio (anelli, pupilla, alone, cerchio esterno), barrette audio e scritta `B.A.G.A.I. v0.99` sfumano con `kpis.amazon` (palette `PAL_NORMAL` → `PAL_GREEN`, blend quantizzato a 1/20; il layer statico dell'occhio viene ridisegnato solo quando il blend cambia). Hook: `__viz.bagai.palette`, `__viz.bagai.labelColor`.
- **Torri che oscillano** (`towers.js` `_sway`): in Amazzonia ogni torre si inclina di **al massimo ±5°** (`SWAY_MAX`) attorno alla sua pendenza reale, seguendo le variazioni dei KPI: Garisenda la deviazione della media delle barre 1–3 dalla loro media lenta (EMA 4 s), Asinelli le barre 5–7 (`tanh`, più un respiro lento del 20% per non fermarsi mai), inseguite con una molla morbida (`SWAY_RATE` 1.4/s). All'uscita tornano esattamente alla posa reale. Hook: `__viz.towers.swayG/swayA`.
- **Aurora / fumo psichedelico** (`static/js/charts/aurora.js`, `AuroraLayer`): canvas fisso a tutto schermo (z-index 990, `mix-blend-mode: screen`, quindi schiarisce soltanto), disegnato a 1/4 della risoluzione e ingrandito dal browser (morbido e poco costoso). Dal bordo **inferiore salgono** e da quello **superiore scendono**: 3 tende ondulate per bordo, con gradiente che svanisce verso il centro (arrivano fino a ~20% dell'altezza, alfa al bordo 0,10: volutamente trasparenti e poco coprenti), più 22 sbuffi di fumo per bordo (alfa massima 0,08) che nascono sul bordo, salgono o scendono, si allargano e svaniscono. Le tinte ruotano fra verde, turchese e viola. Intensità = `kpis.amazon` (attenuata con power off); a 0 il canvas è nascosto e non si disegna nulla. Hook: `__viz.aurora.visible`, `.frames`.

### 19.2 Chaos
- **Barre KPI sul BEAT dei bassi** (`app.js` `barsInput` + `bagai.js`): in chaos, quando BAGAI sente audio (`bagai.active`, quindi un `audio_play` con bocca attiva), le 7 barre pulsano sul beat. Rilevatore sui bassi (35–160 Hz, cassa/basso): energia confrontata con la sua media lenta (0,6 s); se sale oltre 1,22 volte la media mentre cresce, ed è passato il tempo di guardia di 200 ms (max 300 BPM), è un **colpo**. A ogni colpo tutte le barre saltano a un'altezza casuale (0,55–1 × forza del colpo) e poi ricadono in fretta (costante 0,16 s); tra un colpo e l'altro seguono il "corpo" dei bassi al 45%. Valore `(3 + 97·bands[k])·power`, aggiornato ogni frame senza animazione ECharts (`animationDurationUpdate: 0`). Nota: ECharts anima gli **aggiornamenti** con `animationDurationUpdate` (default 300 ms), non con `animationDuration`; con `setOption` a ogni frame un'animazione con easing che riparte ogni 16 ms non avanza mai (le etichette cambiano, i rettangoli restano fermi). In chaos senza audio: `animationDurationUpdate` 120 ms con `cubicOut`. Hook: `__viz.bagai.beats`, `.bassLevel`; i test misurano l'altezza effettivamente disegnata (`_chartsViews[0].group`). Senza audio restano le barre chaos del motore.
- **Battito e pressione impazziti** (`vitals.js`): in chaos cambiano ogni 120–420 ms (casuale) con valori assurdi (negativi, 0, decimali minuscoli, centinaia, numeri qualsiasi fino a 4 cifre); a volte diventano lettere (1–3, `P_LETTERS` 22%) e raramente un'emoji casuale (`P_EMOJI` 6%; per la pressione l'intera scritta diventa un'emoji nel 3% dei casi, altrimenti `token/token`). All'uscita da chaos tornano subito ai valori normali.

- **Niente KPI gigante** (`trend.js`): entrando in chaos il numero semitrasparente al centro del grafico a linee sfuma (alfa × (1 − 2·chaos)) e sopra metà rampa sparisce (testo vuoto); all'uscita ricompare. Hook: `__viz.charts[0].kpiHidden`.
- **Aurora folle** (`aurora.js` `_chaos`, intensità `kpis.chaos`): stesso canvas dell'Amazzonia, ma molto più discontinua, folle e colorata: tutto lo spettro che ruota veloce, 4 tende per bordo spezzate in segmenti di 6 px (a bassa risoluzione) con buchi e altezze che cambiano ~7 volte al secondo e alfa stroboscopico, 30 sbuffi più veloci che cambiano colore e sfarfallano, e lampi improvvisi (90–250 ms) a tutta larghezza da un bordo. Hook: `__viz.aurora.chaosIntensity`.

### 19.3 Modalità BAGAI (evento `bagai` on/off, tasto live **B** su palco e regia)
- Stato: campo `bagai` (default `false`). Come per Amazzonia il livello non viene toccato; `bagai ON` spegne chaos e amazonia, e `chaos ON` / `amazonia ON` spengono bagai (le tre modalità si escludono). Rimuove un'eventuale immagine (`CLEARS_IMAGE`). Motore: `setBagai(on)`, `toggleBagai()`, `bagai` 0..1 con rampa **lenta** (`BAGAI_RATE` 0.45/s: metà strada in ~1.5 s, completa in ~8–10 s), esposto in `live()`/`tick()` e nello status della regia (`B ON/OFF`).
- Palco: la dashboard (`#dashboard`, tutti gli altri grafici, titoli e scritte compresa `B.A.G.A.I.`) sfuma un po' in anticipo sull'occhio e a fine corsa diventa `visibility: hidden`. L'occhio di BAGAI passa su un canvas fisso a tutto schermo (`bagai.stage`, z-index 950, sotto video e immagini) e si sposta con smoothstep dal suo box al centro (`R` fino a `min(31% H, 30% W)`); le barrette audio diventano una striscia larga **tutto lo schermo** in basso (1%–99% della larghezza).
- Stile HAL 9000: palette `PAL_HAL` (anelli rosso scuro → rosso vivo, nucleo arancio-giallo, cerchio esterno grigio con bordo cromato), grande alone rosso che "respira" lentamente e irregolarmente e si gonfia con la voce, barrette rosse con bagliore, vignettatura rossa dai bordi. Nessun testo.
- All'uscita tutto torna al suo posto con la stessa rampa. Hook: `__viz.bagai.mode`, `.eyeGeom`, `.barsGeom`, `._stageOn`.

### 19.4 Test
`tests/unit/bagai.test.mjs`, `tests/e2e/test_22_v099h.py` (anche KPI nascosto e aurora in chaos); `test_18_amazonia.py` ora accetta le torri entro ±5° dalla posa reale.

## 20. v0.99i — SLIDESHOW, SFUMA A NERO, BLACKOUT

Stato: due nuovi campi `slideshow` (`null` o `{id, files, interval}`) e `black` (bool). Gli "eventi di visualizzazione" (`VISUAL_EVENTS` in `state.js`) sono quelli che tolgono l'immagine (`CLEARS_IMAGE`: level, power, chaos, amazonia, bagai, disconnect, video_play, image_hide, bar, bar_release, slideshow_stop, outage) più `image_show` e `slideshow`. Audio, `video_stop` e `fade_black` NON lo sono.

### 20.1 SLIDESHOW (`slideshow`, `slideshow_stop`)
- Editor: lista ordinata di immagini (↑ ↓ ✕, `data-testid=f-slide-item/f-slide-up/f-slide-down/f-slide-del`), select "+ aggiungi immagine" (`f-slide-add`), "CICLA OGNI (secondi)" (`f-interval`). Il server segnala come warning ogni file della lista mancante in `media/` (`show_model.media_files`).
- Palco (`ImageLayer.slideshow`): stessa interfaccia delle foto (nero, `contain`, fade 300 ms in apertura/chiusura); ogni slide entra con una dissolvenza incrociata di 300 ms (un `<img>` temporaneo che poi viene rimosso: a regime c'è sempre un solo `<img>`) e resta `interval` secondi; poi ricomincia dalla prima. La slide successiva viene precaricata; un file che non si carica viene segnalato e saltato (se nessuno si carica lo slideshow si chiude). Il sequencer precarica anche la prima immagine di uno slideshow in arrivo.
- Si interrompe solo con `slideshow_stop` o un altro evento di visualizzazione (`image_show` lo sostituisce con l'immagine singola). Indietro su `slideshow_stop` lo fa ripartire dalla prima slide. Un evento audio non lo tocca (stessa chiave → nessun riavvio).
- Regia: riga "Schermo: SLIDESHOW n/m ogni X s — file" nel pannello media (`media-screen`).

### 20.2 SFUMA A NERO (`fade_black`)
- `BlackLayer` (`static/js/show/black.js`): velo nero a tutto schermo **sopra tutto** (grafici, video, immagini), opacità lineare da 0 a 1 in `duration` secondi. A nero pieno `covering` = true e il rendering dei grafici va in pausa.
- Sotto restano immagine/slideshow/video (il video e l'audio continuano). Il prossimo evento di visualizzazione toglie il nero in 0,6 s. Indietro / goto riallineano il nero senza animazione.

### 20.3 BLACKOUT (`outage`, `static/js/charts/outage.js`, `OutageFX`)
- Pensato da usare dopo DISCONNECTED. Stato: come DISCONNECTED (`power = false`, livello invariato; un eventuale campo `level` di versioni precedenti viene ignorato); toglie immagine/slideshow/nero, il sequencer ferma il video; l'audio continua (un `audio_play` "insieme al precedente" non interrompe l'effetto). Un POWER ON successivo riaccende come dopo un DISCONNECTED (livello 30 o quello dell'evento) e solo allora compare CONNECTED.
- Motore: `cutPower()` porta la potenza a 0 all'istante (anche se si parte da grafici accesi). La potenza non viene mai riaccesa dall'effetto, quindi CONNECTED non compare mai.
- Effetto (canvas `#outage-layer` z 1050 + `transform`/`filter` su `#dashboard`), **10 s** esatti (`OUTAGE_MS`), guidato da timer (il disegno da rAF):
  - 0–0,6 s **surge**: DISCONNECTED e POWER OUTAGE (rosso, stesso punto e corpo del banner) si contendono lo schermo, primo lampo d'arco.
  - 0,6–5,6 s **guasto**: sfarfallio e brown-out della luminosità, buchi neri di 40–140 ms, bande di neve e strappi orizzontali, barra scura a 50 Hz che scorre, scariche elettriche con ramificazioni e bagliore, scossoni (anche skew); POWER OUTAGE glitchato (RGB split, fette spostate) che si spegne a poco a poco.
  - 5,6–6,6 s **collasso**: spegnimento da tubo catodico (immagine → riga → punto → nero).
  - 6,6–7,8 s **UPS**: su nero compare in ambra "⚡ UPS ONLINE" con la riga "BATTERY 100% · LOAD TRANSFER OK · REBOOTING" digitata (hook `recovered` a 6,9 s).
  - 7,8–10 s **ripartenza**: una linea di scansione scende e scopre i grafici, ancora in **DISCONNECTED** (linee a 0, scritta rossa), due brevi sfarfallii, la scritta UPS sfuma, gli scossoni si smorzano. A 10 s tutto è pulito.
- Il banner del trend è nascosto fino alla ripartenza (`TrendChart.bannerOverride`), poi torna DISCONNECTED. Un evento di visualizzazione durante l'effetto lo chiude subito (`finish()`); indietro/goto lo interrompono (`abort()`, poi si applica lo stato).

### 20.4 Test
`tests/unit/screen_events.test.mjs`, `tests/test_api.py::test_slideshow_fade_black_outage`, `tests/e2e/test_23_screen_events.py`.

## 21. v0.99j — INTERVALLO (`intermission`)

Evento con campi `file` (immagine da `media/`, obbligatoria) e `minutes` (durata del countdown, 0.1..180, default 10; nell'editor cursore 0,5..60, il campo numerico accetta fino a 180).

### 21.1 Stato
- Nuovo campo `intermission`: `null` o `{id, file, minutes}`. Il motore (livello, power, modalità, barre) non cambia: i grafici restano come sono, coperti.
- `intermission` è un evento di visualizzazione (in `CLEARS_IMAGE`): toglie immagine, slideshow e nero; il sequencer ferma il video e chiude un BLACKOUT in corso. L'audio continua (si può mettere una musica "insieme al precedente").
- Lo chiude il prossimo evento di visualizzazione (livello, power, immagine, slideshow, video ▶, …, anche un altro INTERVALLO, che riparte da capo). Audio, `video_stop` e `fade_black` NON lo chiudono: SFUMA A NERO va sopra (il velo nero è a z 1150).

### 21.2 Schermata (`static/js/show/intermission.js`, `IntermissionLayer`)
- All'attivazione: layer nero opaco a tutto schermo, subito (spariscono tutte le grafiche). Per **3 s** (fissi, `INTERMISSION_BLACK_MS`) solo nero.
- Poi compare in 0,8 s una pagina a **sfondo bianco**, con tutto il contenuto spostato in basso di **100 px** (`PAD_TOP`, v0.99l): **immagine** centrata in alto, alta 1/3 dello schermo (`object-fit: contain`); la scritta **INTERVALLO** poco sotto il centro, nera; sotto il **timer** nero `MM:SS` (secondi arrotondati per eccesso) che parte da `minutes`.
- Font: lo stesso di CONNECTED / DISCONNECTED (bold monospace), corpo 12% dell'altezza (timer 11%), mai più largo dello schermo.
- **30% del tempo rimasto** (fase `warn`): INTERVALLO si trasforma in **STIAMO PER RICOMINCIARE** (1,4 s: il testo si allunga e ogni lettera si assesta dopo alcuni caratteri casuali), che poi lampeggia lentamente nero ↔ rosso (`#ff3333`, ciclo 3,2 s); il timer lampeggia anche lui, più veloce (ciclo 1,4 s).
- **10%** (fase `final`): timer rosso fisso; la scritta continua a lampeggiare.
- **0** (fase `end`): mostra 00:00 e tutto sfuma a nero in 2,5 s (fase `done`); resta nero finché l'operatore passa al cue successivo.
- Fasi: `black` → `count` → `warn` → `final` → `end` → `done`. Il timer usa `performance.now()` (aggiornamento ogni 100 ms), non dipende dal rendering. Mentre è attivo `covering` = true e il rendering dei grafici va in pausa.
- Chiusura da un evento di visualizzazione: la schermata sfuma via in 0,6 s. Indietro/goto: sparisce subito.
- Indietro su un cue successivo che lo aveva chiuso: riparte da capo; indietro su un cue (es. audio, sfuma a nero) che non lo aveva chiuso: il countdown continua senza ripartire. Rieseguire il cue INTERVALLO con → lo fa sempre ripartire da capo.
- Il sequencer precarica l'immagine del cue INTERVALLO successivo.

### 21.3 Regia ed editor
- Regia: riga "Schermo: INTERVALLO mm:ss (fase)" nel pannello media; lo status del palco ha `screen.intermission = {phase, remaining}` (secondi) e `state.intermission = {file, minutes}`.
- Editor: tipo "INTERVALLO (intermission)", campi IMMAGINE (in alto) e DURATA DEL COUNTDOWN (minuti) (`f-minutes`, `f-minutes-range`).

### 21.4 Test
`tests/unit/intermission.test.mjs`, `tests/test_api.py::test_intermission`, `tests/e2e/test_24_intermission.py` (sequenza completa con `skip()`, video fermato, sfuma a nero sopra, undo, regia, editor).

## 22. v0.99k — Volume efficace sull'audio in corso

- **Palco**: a ogni `reload` riuscito (salvataggio nell'editor o "Ricarica show") il sequencer applica il `volume` di ogni `audio_play` alle voci già in corso dello stesso cue (stesso `id`), senza farle ripartire. Se il reload fallisce il volume non cambia. Il resto dei media resta intatto.
- **Editor**: mentre suona l'anteprima, cursore e campo VOLUME la cambiano subito, anche prima di salvare; un campo vuoto non la tocca.
- Vale solo per `audio_play`: il volume di un video in corso vale dal lancio successivo.
- Test: `test_03_audio.py` (incluso il segnale Web Audio) e `test_08_editor.py`.

## 23. v0.99m — Audio dell'INTERVALLO

Il cue `intermission` può avere un audio (`audio`, file in `media/`), con `audio_volume` (0..1, default 1) e `audio_before` (secondi, 0..10800, default 0). L'audio è programmato in modo da **finire `audio_before` secondi prima della fine del countdown**.

### 23.1 Quando parte
- Tempi contati dall'inizio del countdown (dopo i 3 s di nero). `T` = durata del countdown, `D` = durata dell'audio (letta dai metadati all'avvio del cue), `X` = `audio_before`.
- Partenza = `T − X − D` (`intermissionAudioStart(minutes, D, X)` in `state.js`). Esempio: countdown 10 min, audio 6 min, X = 60 s → parte al minuto 3 (il timer segna 07:00) e finisce quando il timer segna 01:00.
- Partenza negativa (audio più lungo del tempo disponibile): parte subito con il countdown, già avanzato di `−partenza` secondi (frammento `#t=` sull'URL), così finisce comunque X s prima. Anche un tick in ritardo o un `skip()` vengono compensati così.
- Se `X ≥ T` la fine dell'audio cadrebbe prima del countdown: non viene riprodotto (`audioState` = `skip`).

### 23.2 Riproduzione e comandi
- Suona tramite l'`AudioManager` come una voce del cue INTERVALLO (`cueId` = id del cue), overlay, niente loop, senza bocca (lo schermo è coperto). Compare nel pannello media della regia come gli altri audio.
- Cue successivo (→) che chiude l'INTERVALLO: se l'audio sta già suonando **continua**; se non è ancora partito **non parte più**.
- Indietro (←) sul cue INTERVALLO o "vai al cue": l'audio si ferma. Rieseguire il cue fa ripartire da capo countdown e programmazione.
- AUDIO ■ ferma l'audio e annulla anche quello in attesa (lo schermo INTERVALLO resta).
- File illeggibile o durata sconosciuta: errore nel log della regia, l'INTERVALLO prosegue senza audio.
- `IntermissionLayer`: `start(url, file, minutes, id, audio)` con `audio = {url, file, volume, before}`; `cancelAudio()`; hook `audioState` (`""`, `load`, `wait`, `play`, `skip`, `error`) e `audioIn` (secondi alla partenza, o `null`).

### 23.3 Regia ed editor
- Regia: nella riga "Schermo" compare "♪ parte tra mm:ss" finché l'audio è in attesa (status `screen.intermission.audioIn`).
- Editor: campo AUDIO DELL'INTERVALLO (`f-iv-audio`, "(nessun audio)" toglie i tre campi); quando c'è un audio, VOLUME AUDIO (`f-iv-audio-volume`) e "L'AUDIO FINISCE QUANTI SECONDI PRIMA DELLA FINE DEL COUNTDOWN" (`f-iv-audio-before`, cursore 0..600, campo numerico fino a 10800). Sotto, una riga (`f-iv-audio-info`) calcola la durata del file e dice quando parte e quando finisce sul timer.
- `show_model.media_files` include `audio`: un file mancante dà un warning al salvataggio.

### 23.4 Test
`tests/unit/intermission.test.mjs` (stato, formula, validazione, sequencer), `tests/test_api.py::test_intermission`, `tests/e2e/test_24_intermission.py::TestIntermissionAudio` (partenza ritardata, file troppo lungo, audio già finito, cue successivo, undo e AUDIO ■, regia, editor).

## 24. v0.99n — VOLUME AUDIO e GLITCH

Due eventi che **non cambiano lo stato** dello show (non sono eventi di visualizzazione: non tolgono immagini, nero, INTERVALLO).

### 24.1 VOLUME AUDIO (`audio_volume`)
- Campi: `volume` 0..1 (obbligatorio), `file` audio facoltativo. Avanti: `AudioManager.setFileVolume(file, volume)` mette subito quel volume a ogni voce in corso con quel file (senza `file`: a tutte, anche l'audio dell'INTERVALLO). Le voci non ripartono. Se nessun audio di quel file suona non succede nulla; un `audio_play` successivo usa il proprio `volume`.
- Volume effettivo di una voce (`effectiveAudioVolume(events, cursor, cueId, file)` in `state.js`): il volume del suo cue (`audio_play.volume`, o `audio_volume` dell'INTERVALLO), sovrascritto da ogni VOLUME AUDIO eseguito **dopo** quel cue (indice < cursor) con lo stesso file o senza file.
- Indietro: dopo l'undo il sequencer riallinea ogni voce in corso al volume effettivo (`_syncVolumes`), quindi torna il volume di prima. Anche il `reload` (§22) usa il volume effettivo: un salvataggio nell'editor non annulla un VOLUME AUDIO già eseguito.
- Editor: AUDIO (`f-av-file`, "(tutti gli audio in corso)" = nessun `file`), NUOVO VOLUME (`f-volume`). Regia/lista: `VOLUME AUDIO liscio.mp3 → 0.4`.

### 24.2 GLITCH (`glitch`)
- `GlitchFX` (`static/js/show/glitch.js`): per `duration` secondi (timer, indipendente dai frame) un canvas `#glitch-layer` a tutto schermo (z-index **1145**: sopra immagini e INTERVALLO, sotto il velo nero) disegnato a metà risoluzione con fette colorate spostate (ciano/magenta/bianco/rosso/blu), una banda di neve, blocchi di colore, scanline e raramente un fotogramma quasi nero; in più `transform` (salti orizzontali, skew) e `filter` (hue-rotate, contrasto, saturazione, raramente invert) sui layer del palco: `#dashboard`, occhio BAGAI a tutto schermo, `#video-layer`, `#image-layer`, `#intermission-layer`. Il disturbo arriva a raffiche (frame disturbati / calmi), più forte a metà effetto.
- **Intensità** (`strength`, v0.99o): `strong` (default, campo assente) è l'effetto descritto sopra; `soft` (DEBOLE, durata di default 0.6 s, `GLITCH_SOFT_DEF`) è più leggero: meno fotogrammi disturbati (20–55% invece di 35–85%), intensità `k` 0.12–0.32 invece di 0.4–1 (scatti orizzontali entro ~13 px, colori appena alterati), 1–3 fette sottili e trasparenti, neve rara e tenue, scanline leggere, mai fotogrammi neri o invertiti, niente blocchi di colore. `start(ms, {soft})`; hook `__viz.glitch.soft`. Descrizione: `GLITCH forte (1.5 s)` / `GLITCH debole (0.6 s)`. Validazione: `strength deve essere soft o strong`.
- A fine effetto (o con `stop()`) il canvas sparisce e gli stili toccati tornano vuoti. Durante un BLACKOUT la dashboard non viene toccata (la usa `OutageFX`).
- Sequencer: avanti `glitch.start(ms)` (un nuovo GLITCH riparte da capo); indietro sul cue e `goto` lo fermano. L'audio non viene toccato.
- Status del palco: `screen.glitch` (bool); regia: "Schermo: GLITCH". Hook di test: `__viz.glitch` (`.active`, `.frames`, `.hits`, `.duration`).
- Editor: INTENSITÀ Forte / Debole (`f-glitch-strength`; Debole scrive `strength: "soft"`, Forte toglie il campo; la durata passa da 1.5 a 0.6 e viceversa solo se era ancora il default dell'altra), DURATA (secondi) (`f-duration`, 0.2..10).

### 24.3 Test
`tests/unit/volume_glitch.test.mjs`, `tests/test_api.py::test_audio_volume_glitch`, `tests/e2e/test_25_volume_glitch.py`.
