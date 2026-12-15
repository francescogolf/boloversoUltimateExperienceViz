# VIZ — Dashboard di visualizzazioni in tempo reale (fittizio)

## Panoramica

Cruscotto animato (4 visualizzazioni) che simula dati di sensori reali, con un **framework di show a cue** per lo spettacolo teatrale: una sequenza di eventi (livello, power, chaos, audio, video, immagini, slideshow, sfuma a nero, blackout, intervallo, volume audio, glitch) eseguita con le frecce da una regia separata. Sfondo nero. I grafici sono alimentati da un motore KPI condiviso.

**Stato**: v0.99o (GLITCH con intensità Forte o Debole, [05-show.md §24.2](05-show.md)) su v0.99n (nuovi eventi VOLUME AUDIO, che cambia il volume dell'audio già in corso, e GLITCH, disturbo visivo breve, [05-show.md §24](05-show.md)) su v0.99m (l'INTERVALLO può avere un audio che finisce X secondi prima della fine del countdown, [05-show.md §23](05-show.md)) su v0.99l (INTERVALLO a sfondo bianco con testi neri, contenuto 100 px più in basso, [05-show.md §21](05-show.md)) su v0.99k (il volume di un audio si applica anche mentre suona: anteprima dell'editor subito, palco dopo il salvataggio, [05-show.md §22](05-show.md)) su v0.99j (nuovo evento INTERVALLO: 3 s di nero, immagine in alto + scritta INTERVALLO + countdown; al 30% diventa STIAMO PER RICOMINCIARE lampeggiante, al 10% timer rosso, a zero sfuma a nero, [05-show.md §21](05-show.md)) su v0.99i (nuovi eventi SLIDESHOW / FINE SLIDESHOW, SFUMA A NERO e BLACKOUT — guasto elettrico di 10 s, l'"UPS" riaccende lo schermo ancora in DISCONNECTED, [05-show.md §20](05-show.md)) su v0.99h (Amazzonia con BAGAI verde, torri che oscillano ±5° coi KPI e aurora psichedelica dai bordi; chaos senza KPI gigante, con aurora arcobaleno a strappi, barre KPI guidate dall'audio e battito/pressione impazziti; nuova modalità BAGAI stile HAL 9000, tasto B, [05-show.md §19](05-show.md)) su v0.99g (Amazzonia verde anche su battito, pressione ed ECG; KPI centrale che raggiunge in fretta il livello e poi resta entro ±1, [05-show.md §18](05-show.md)) su v0.99f (POWER OFF più veloce fino a esattamente 0, DISCONNECTED più grande, POWER ON con livello configurabile e scritta verde CONNECTED per 6 s, [05-show.md §17](05-show.md)) su v0.99e (cuoricini su tutta la fila in basso, emoji chaos più grandi + ⛷️ 🧝‍♀️ 🚀, video che resta nero a fine, [05-show.md §16](05-show.md)) su v0.99d (modalità AMAZZONIA, evento DISCONNECTED, video senza audio, titolo TOWERS SLOPE, [05-show.md §15](05-show.md)) su v0.99c (ritocchi palco: titoli box, torri strette con scritte grandi, cerchi del cervello netti e più radi, ECG centrato, battito 58–120 legato al livello, [05-show.md §14](05-show.md)) su base v0.99b "B.A.G.A.I." — layout 1C: trend + KPI gigante (cambia ogni ~3 s) a sinistra, linee rossa/blu speculari entro ±8 dal livello; a destra BAGAI voce (occhio HAL + barrette audio), sotto battito e pressione (≈110/80); in basso torri (Garisenda e Asinelli in scala reale, ballano solo in chaos), cervello, barre, ECG. Vedi [05-show.md §12](05-show.md).

**Precedente**: v0.99 — layout C (trend + KPI gigante semitrasparente a sx, bocca audio sotto; cervello/ECG/barre a dx), bocca audio a due linee (bassi viola / acuti ciano), trend e barre più movimentati, eventi BARRA / RILASCIA BARRA e pannello Barre in regia. Vedi [05-show.md §11](05-show.md).

**Precedente**: v2.0 (numerazione interna del framework) — framework di show: palco `/`, regia `/regia` (solo dark), editor `/editor`, show in `show.json`, media in `media/`, funzionamento offline (`python app.py` o `avvia-show.bat`). ECharts ora locale (nessuna CDN).
Storico: v1.6 KPI trend in basso al centro · v1.5 oscillazioni casuali · v1.4 emoji in chaos · v1.3 pannello cervello · v1.2 molla W/S ed effetto "100" · v1.1 chaos, heartRate, overlay.

> Lo show gira **in locale, offline** (`media/` è gitignored).

## Avvio in locale

| Modo | Comando | Note |
|------|---------|------|
| Python | `python app.py` | server su `http://127.0.0.1:8000` (env `HOST`, `PORT`) |
| Windows | `avvia-show.bat` | avvia il server (finestra minimizzata `viz-server`), attende che risponda, apre Chrome con autoplay senza click: finestra **PALCO** (`--app`, da portare sul proiettore) e finestra **REGIA** |

URL:
- Palco: `http://127.0.0.1:8000/`
- Regia: `http://127.0.0.1:8000/regia`
- Editor: `http://127.0.0.1:8000/editor`

Tasti (palco e regia):

| Tasto | Azione |
|-------|--------|
| ← / → | cue indietro (undo) / avanti (esegue il cue successivo) |
| W / S | livello su / giù (manuale) |
| P | power on/off (manuale) |
| L | chaos on/off (manuale) |
| A | Amazzonia on/off (manuale) |
| B | modalità BAGAI on/off (manuale) |
| F | fullscreen (solo palco) |

Auto-ripetizione dei tasti (`e.repeat`) ignorata.

Requisiti: Python 3 con `flask` (`requirements.txt`), Chrome installato in `%ProgramFiles%\Google\Chrome` per il .bat.

## File tree

```
viz/
├── app.py                       # Flask: routing, API show/media, salvataggio atomico
├── show_model.py                # Validazione Python dello show (copia di state.js)
├── show.json                    # Lo show (cue) — creato/modificato da /editor
├── show.json.bak                # Versione precedente (creata al salvataggio, gitignored)
├── avvia-show.bat               # Avvio spettacolo su Windows (server + Chrome palco/regia)
├── requirements.txt             # flask
├── .gitignore                   # media/*, *.bak, *.tmp, __pycache__, test-results, tests/.artifacts
├── media/                       # Audio/video/immagini dello show (gitignored, solo .gitkeep in repo)
│   ├── .gitkeep
│   └── esempio-*.{mkv,mp3,png,wav}   # file di esempio
├── GENIE/
│   ├── INDEX.md                 # ← questo file
│   ├── 01-architettura.md       # Stack, routes, layout, moduli
│   ├── 02-engine-kpi.md         # Motore KPI condiviso, metriche, rumore
│   ├── 03-charts.md             # I 4 grafici + overlay ed effetto "100"
│   ├── 04-interazione.md        # Tastiera, loop rendering, resize, performance
│   └── 05-show.md               # CONTRATTO show: cue, API, palco, regia, editor, test
├── templates/
│   ├── index.html               # Palco (dashboard + layer video/immagine)
│   ├── regia.html               # Regia operatore (dark, #000)
│   └── editor.html              # Editor show.json
├── static/
│   ├── css/
│   │   └── console.css          # Stile regia ed editor
│   ├── img/
│   │   └── brain.jpg            # Immagine cervello (800×573, sfondo nero)
│   ├── vendor/
│   │   └── echarts.min.js       # ECharts 5 locale (niente CDN)
│   └── js/
│       ├── app.js              # Orchestratore palco: init, tastiera, status, loop rAF
│       ├── engine.js           # KPIEngine — easing per frame, tick 500 ms, trend 50 ms
│       ├── regia.js            # Logica regia (BroadcastChannel, lista cue, modal)
│       ├── editor.js           # Logica editor (lista eventi, form, salva)
│       ├── charts/
│       │   ├── trend.js        # Linee scorrevoli (ECharts) — throughput A/B
│       │   ├── ecg.js          # Sweep ECG (Canvas) — heartRate
│       │   ├── bars.js         # Barre colorate (ECharts) — 7 KPI
│       │   ├── brain.js        # Cervello + cerchi/emoji (Canvas, sprite) — level
│       │   ├── bagai.js        # BAGAI voce: occhio HAL + barrette audio (Canvas, Web Audio); modalità BAGAI a tutto schermo
│       │   ├── towers.js       # Due torri in scala reale (Canvas), ballano in chaos
│       │   ├── vitals.js       # Battito (bpm) e pressione (mmHg)
│       │   ├── overlay.js      # Effetti chaos (Canvas full-screen)
│       │   ├── aurora.js       # Aurora/fumo psichedelico: Amazzonia (verde) e chaos (arcobaleno a strappi)
│       │   └── outage.js       # BLACKOUT: guasto elettrico 10 s, UPS che riaccende su DISCONNECTED (canvas + scossoni)
│       └── show/
│           ├── state.js        # Modello puro dello show (applyEvent, computeState, validazione)
│           ├── sequencer.js    # Cursore cue, next/prev/goto/reload, media, preload immagini
│           ├── audio.js        # AudioManager — voci audio (max 8)
│           ├── video.js        # VideoPlayer — finto player full-screen
│           ├── image.js        # ImageLayer — immagine o slideshow a schermo intero, cache LRU
│           ├── black.js        # BlackLayer — sfuma a nero (velo sopra tutto)
│           ├── intermission.js # IntermissionLayer — INTERVALLO con countdown
│           ├── glitch.js       # GlitchFX — GLITCH: disturbo visivo breve (canvas + scossoni)
│           ├── link.js         # Canale BroadcastChannel "viz-show"
│           └── fps.js          # FpsMeter — FPS medio 1 s e minimo
├── tests/
│   ├── test_api.py             # API Flask (unittest)
│   ├── unit/
│   │   ├── state.test.mjs      # state.js (node:test)
│   │   └── sequencer.test.mjs  # sequencer.js (node:test)
│   └── e2e/
│       ├── helpers.py          # Avvio server di test, fixture, Playwright
│       └── test_01_*.py … test_11_*.py  # 11 moduli E2E (vedi 05-show.md §9)
```

## Documentazione di dettaglio

| File | Contenuto |
|------|-----------|
| [01-architettura.md](01-architettura.md) | Stack, routes/API, server, layout a layer, moduli |
| [02-engine-kpi.md](02-engine-kpi.md) | Motore KPI: metriche, rumore, wobble, peak |
| [03-charts.md](03-charts.md) | Specifiche dei 4 grafici + overlay, effetto "100" |
| [04-interazione.md](04-interazione.md) | Tastiera, loop di rendering, resize, performance |
| [05-show.md](05-show.md) | Contratto dello show: cue, API, palco, regia, editor, robustezza, test |

## Test

```bash
node --test "tests/unit/*.test.mjs"          # unit (state.js, sequencer.js)
python -m unittest tests.test_api            # API Flask
python -m unittest discover -s tests/e2e -t . -v   # E2E: Playwright + Chrome installato
```

> Su Windows `node --test tests/unit` non funziona: usare la forma con glob tra virgolette.
> Gli E2E avviano un server su porta libera con show e media temporanei.

## Workflow Git (regole vincolanti)

Repo: `origin` → https://github.com/francescogolf/boloversoUltimateExperienceViz — branch principale `main`.

**Quando committare**
- **Se tutti i test passano** (unit + API + E2E, vedi §Test), si committa senza chiedere conferma.
- Se anche un solo test fallisce, **non** si committa su `main`: prima si sistema o, se il lavoro va salvato comunque, lo si committa su un branch dedicato dicendo chiaramente nel messaggio che i test non passano.
- **Committare spesso**: un commit per ogni passo logico concluso e verificato (una feature, un fix, un refactor, un aggiornamento di documentazione), non un unico commit a fine giornata. La history deve permettere di capire, confrontare e annullare ogni singolo cambiamento (`git log`, `git diff`, `git revert`, `git bisect`).
- Un commit = un argomento. Codice e relativa documentazione GENIE nello stesso commit.
- Messaggi chiari e descrittivi (cosa e perché), non "ok" / "last".
- Mai committare `media/`, `*.bak`, `*.tmp`, segreti o credenziali (già coperti da `.gitignore`).

**Quando creare un branch**
- **Ogni volta che c'è rischio di breaking change** si lavora su un nuovo branch, non su `main`. Esempi:
  - modifiche al formato di `show.json` o al contratto in [05-show.md](05-show.md) (`state.js` / `show_model.py`);
  - modifiche alle API Flask o al canale `BroadcastChannel` palco ↔ regia;
  - refactor di `engine.js`, del sequencer o del loop di rendering;
  - aggiornamento di librerie (`static/vendor/`, `requirements.txt`);
  - qualunque cosa possa rompere lo show dal vivo.
- Nome: `feature/<descrizione>`, `fix/<descrizione>`, `refactor/<descrizione>`, `exp/<descrizione>` (esperimenti).
- Anche sul branch si committa spesso.
- Il merge in `main` avviene solo quando sul branch **tutti i test passano**.
- Modifiche piccole e sicure (testi, doc, ritocchi isolati) possono andare direttamente su `main`, sempre con test verdi.

> `main` deve essere sempre in uno stato funzionante e pronto per lo show.

## TODO

- [ ] Definire palette colori definitiva (tutti i grafici)
- [x] Configurare assi (trend: X/Y visibili, stile dark) — v0.2
- [x] Aggiungere KPI numerici alle barre (valori + unità 10⁻³ mg/lt) — v0.8
- [x] Quarto grafico: cervello con attività — v1.3
- [x] ECharts offline: `static/vendor/echarts.min.js`, niente CDN — v2.0
- [ ] Verificare gli FPS sul portatile dello show con GPU reale (target 60 fps; i test headless sono già a 60)
- [ ] Tenere le immagini ≤ 4K (ogni bitmap decodificata pesa in memoria; cache di 5)
- [ ] Pulizia file orfani nella home directory (app.yaml, requirements.txt, app.py, templates/, static/ vuoti)
