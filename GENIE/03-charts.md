# 03 — Charts

Layout (vedi 01-architettura.md): trend in alto a tutta larghezza (60% altezza); in basso ECG (sinistra), brain (centro), bars (destra), ciascuno 1/3 di larghezza e 40% di altezza.

## 1. Trend Line (`charts/trend.js`)

**Tecnologia**: ECharts 5 (line chart)
**Posizione**: top, full-width (60% altezza)
**KPI**: `throughputA` (linea rossa), `throughputB` (linea blu), campionati dal motore (`sampleTrend`)
**Cadenza aggiornamento**: ogni **50 ms** (`TREND_MS` in `app.js`), con jitter ±L·P

### Comportamento
- Buffer scorrevole di **240 punti** (12 s di storia a 50 ms/punto), `maxPoints`. Ogni campione aggiunge un punto e rimuove il più vecchio.
- Due linee smooth (fattore 0.5) senza simboli — stessa base, rumore indipendente → si incrociano spesso.
- Perturbazione scalata con il livello e con il periodo `breath` (vedi 02-engine-kpi.md).

### Stile attuale
| Proprietà | Valore |
|-----------|--------|
| Colore linea A | `#ff4757` (rosso), glow `rgba(255,71,87,0.4)` |
| Colore linea B | `#3742fa` (blu), glow `rgba(55,66,250,0.4)` |
| Larghezza linee | 4 px, `shadowBlur: 12` |
| Area fill | gradient 10% → 0% per linea (in chaos: trasparente) |
| Asse X | visibile (linea `#333`), no label, no tick |
| Asse Y | visibile (linea `#333`), label `#555` 10 px, splitLine `#1a1a1a`, formatter `{value}%` |
| Y range | fisso 0–100 |
| Animation | `false` (aggiornamento diretto) |
| KPI overlay | bianco, 48 px (`KPI_FONT`) monospace bold, **in basso al centro** sopra l'asse X. Valore = media (A+B)/2 arrotondata e limitata a 0–100, suffisso `%`. Con `peak`: mostra `100%`, cresce fino a ~81 px e pulsa rosso↔blu con glow (~1.6 Hz). Power off: scritta "DISCONNECTED" sopra il numero (grande, v0.99f); dopo la riaccensione "CONNECTED" verde per 6 s (05-show.md §17) |
| Background | trasparente (eredita nero da body) |

### Parametri configurabili
- `this.maxPoints` (240) — lunghezza finestra
- Y `min`/`max` (0/100)
- `smooth` (0.5) — curvatura
- Colori linea/area/glow

---

## 2. ECG Sweep (`charts/ecg.js`)

**Tecnologia**: HTML5 Canvas (rendering diretto) (da v0.99e i cuoricini sono in `hearts.js`, sopra tutta la fila in basso: [05-show.md §16.1](05-show.md))
**Posizione**: in basso a sinistra (40% altezza × 1/3 larghezza)
**KPI**: `heartRate` (controlla la frequenza dei picchi, NON l'altezza)
**Cadenza aggiornamento**: ogni frame (rAF)

### Comportamento
1. Un cursore luminoso avanza da sinistra a destra di **3 px per frame**.
2. Disegna la forma d'onda PQRST (`_wave`).
3. Davanti al cursore: gap nero di 18 px ("gomma").
4. Dietro al cursore: scia che si dissolve (effetto fosforo CRT).
5. Al bordo destro ricomincia da sinistra.
6. **Power off (P)**: blackout istantaneo — canvas nero di colpo, cuoricini azzerati. Al riaccensione il sweep riparte.

### Forma d'onda PQRST (fase 0→1 = un battito)

```
Fase    Componente    Valore
0.00    baseline      0
0.06    P wave        picco 0.12 (sinusoide)
0.10    baseline      0
0.15    Q wave        -0.08
0.17    R wave        picco 1.0 (il picco principale)
0.20    S wave        -0.18
0.23    recovery      ritorno a 0
0.28    baseline      0
0.40    T wave        picco 0.20 (sinusoide)
0.52    baseline      0 (fino al prossimo battito)
```

### Frequenza dei picchi
- Incremento di fase per pixel: `(heartRate / 72) × (3.5 / larghezza)`
- A 72 BPM: ~3.5 cicli visibili nell'intera larghezza
- W (heartRate ↑): picchi più ravvicinati; S (↓): più distanziati

### Effetto fosforo CRT
- Ogni frame: overlay `rgba(0,0,0,0.04)` su tutto il canvas → dissolvenza graduale
- Gap ahead: rettangolo nero di 18 px davanti al cursore
- Segmento corrente: disegnato DOPO il fade → sempre luminoso
- Decadimento da 100% a ~5% in ~75 frame (~1.3 s a 60 fps)

### Cuoricini (solo con `peak > 0.3`)
- (fino a v0.99d) Ogni picco R emette 2–4 cuoricini dal punto del cursore; in più cuoricini ambientali che salgono dal basso (probabilità `0.12 × peak` per frame).
- Colori alternati `#ff4757` / `#4d6bff`, salgono ondeggiando, svaniscono in 2.2–3.8 s.
- Max 90 cuoricini. Power off li azzera.
- Disegnati su `this.layer` (canvas sovrapposto, ripulito a ogni frame).

### Stile attuale
| Proprietà | Valore |
|-----------|--------|
| Colore traccia | `#ff7070` (rosso pallido); in chaos: hue che ruota |
| Glow traccia | `shadowColor` = colore traccia, `shadowBlur: 12` |
| Larghezza linea | 2.5 px |
| Fade | `rgba(0,0,0,0.04)` per frame |
| Gap eraser | 18 px avanti |
| DPR | gestito via `setTransform` per rendering nitido su HiDPI |

### Parametri configurabili
- passo (3 px/frame) — velocità dello sweep
- alpha del fade (0.04) — persistenza della scia
- larghezza gomma (18 px)
- ampiezza verticale (`height × 0.35`)

---

## 3. Bar Chart (`charts/bars.js`)

**Tecnologia**: ECharts 5 (bar chart)
**Posizione**: in basso a destra (40% altezza × 1/3 larghezza)
**KPI**: `kpis.bars` (7 valori dal motore: `pressure`, `efficiency`, `throughputA`, `load`, `latency` (invertita), `saturation`, `flowRate`)
**Cadenza aggiornamento**: ogni tick (500 ms); in chaos ogni frame (animazione 100 ms); al ritorno dalla pausa di rendering

### Comportamento
- **7 barre** verticali, una per KPI (tabella sotto). Valori clampati a [0, 100].
- Transizioni animate: 450 ms `cubicInOut` (100 ms in chaos).
- Gradient verticale per barra: colore con alpha `88` alla base → colore pieno in cima.

### Palette e mapping KPI → barre

| # | KPI sorgente | Trasformazione | Colore base |
|---|-------------|----------------|-------------|
| 1 | `pressure` | diretto (sempre alta, ~60–85) | `#f3b746` |
| 2 | `efficiency` | diretto | `#eaa03e` |
| 3 | `throughputA` | diretto (0–100) | `#e18937` |
| 4 | `load` | diretto | `#d87230` |
| 5 | `latency` | `100×P − latency/1.8` (power-safe, inversa) | `#cf5b28` |
| 6 | `saturation` | diretto | `#c64421` |
| 7 | `flowRate` | diretto | `#be2d1a` |

La palette va da `#f3b746` (giallo) a `#be2d1a` (rosso), interpolata tra le 7 barre.

### Stile attuale
| Proprietà | Valore |
|-----------|--------|
| Bar width | 75% |
| Border radius | `[4, 4, 0, 0]` (top arrotondato) |
| Label | show, position top, valore arrotondato; `#888` (`#fff` e bold al peak o in chaos) |
| Asse Y | visibile, `0–100`, name `10⁻³ mg/lt`, label `#555` 9 px |
| Background | trasparente |

### Chaos e "100"
- **Chaos**: 7 colori HSL con base `(Date.now()/30) % 360` e passo 51°, rotanti.
- **Peak**: colori mescolati verso la palette blu→viola→rosso (`_peakColors`); da p > 0.5 la palette ruota di una posizione ogni 500 ms (shimmer).

### Variabilità
Ampiezze del rumore (× `cm`): efficiency 22, load 20, saturation 25, latency 25, pressure 16, flowRate 22 — movimento ampio e non uniforme. Il wobble (±12–24) si somma alle barre 1, 2, 4, 5, 6, 7 e alla barra 3 (throughputA).

### Parametri configurabili
- `_defaultColors()` / `_peakColors()` — palette
- `animationDuration` / `animationEasing`
- `barWidth`, border radius, Y max
- Mapping KPI (nell'`update`)

---

## 4. Overlay FX (`charts/overlay.js`)

**Tecnologia**: HTML5 Canvas full-screen, `pointer-events: none`, `z-index: 999`
**Attivazione**: `kpis.chaos ≥ 0.1` (sotto: particelle ed effetti azzerati)
**Cadenza**: ogni frame (rAF)

### Effetti (spawn ogni **2–4 s**, irregolare)

| Tipo | Descrizione |
|------|-------------|
| Confetti | 70 particelle colorate (hsl casuale) cadono dall'alto con gravità e rotazione |
| Laser | 6 linee luminose casuali attraverso lo schermo, sfalsate di 120 ms, dissolvenza in 1.5 s |
| Glitch | 15 rettangoli colorati che lampeggiano per 0.7–1.2 s, con inizio sfalsato fino a 600 ms |

Opacità globale proporzionale a `C` (chaos). Gli effetti sono dati semplici (nessuna closure per frame).

---

## 5. Brain (`charts/brain.js`)

**Tecnologia**: HTML5 Canvas 2D
**Posizione**: in basso al centro (40% altezza × 1/3 larghezza)
**KPI**: `level` (live, per frame), `power`, `chaos`
**Cadenza**: ogni frame (rAF)

- Disegna `static/img/brain.jpg` adattata al pannello (contain, centrata); si attenua con `power` (alpha `0.25 + 0.75·P`).
- **Maschera della sagoma** (calcolata una volta al caricamento, a 200 px di larghezza): soglia sui pixel viola (`max(R,B) > 50`) → dilatazione di 4 px per chiudere i vuoti del wireframe → flood-fill dello sfondo dai bordi → erosione di 5 px. I punti interni sono l'unico posto dove nascono i cerchi: **mai sullo sfondo nero**.
- **Sprite precalcolati**: il glow di ogni colore è un canvas 64 px disegnato una volta sola (cache per colore) e poi applicato con `drawImage`; le emoji sono canvas 128 px, anch'essi in cache. Niente gradienti radiali né `fillText` per frame: così la modalità chaos resta a frame rate pieno.
- **Cerchi di attività**: colori bianco `#ffffff`, rosso `#ff4757`, blu `#4d6bff`; in chaos **12 tinte** quantizzate (hsl, passo 30°, 90%/60%). v0.99c: **cerchi esatti** (dischi pieni `arc`, niente sfumatura né glow), blending normale; crescono con ease-out e svaniscono.
- **Dipendenza dal livello**:

| level | nascite/s | vita media | cerchi attivi (~) |
|-------|-----------|------------|-------------------|
| 0     | 1.5       | ~1.6 s     | 3 |
| 0.5   | 13.5      | ~1.2 s     | 16 |
| 1     | 49.5      | ~0.6 s     | 31 |

  Formule (v0.99c, la tabella sopra è v0.99b): `rate = (0.7 + 16·L²) × P` (prima `1.5 + 48·L²`) (×2 in chaos, 0 a power off); `vita = (1700 − 1100·L) ms × [0.7–1.3]`; raggio `(0.008 + rand × (0.012 + 0.012·L)) × larghezza immagine`. **Max 260 cerchi.**
- **Emoji in chaos**: il 30% delle nascite è un'emoji (🐴 🐱 🐬 💃 🕺) invece di un cerchio. Pop (ingrandimento con rimbalzo), ondeggiamento/rotazione, a volte specchiate, svaniscono in 1.3–2.2 s. **Massimo 18** contemporanee. Disegnate sopra i cerchi con blending normale (colori fedeli). Font: Segoe UI Emoji / Apple Color Emoji / Noto Color Emoji.
- Costanti in testa al file: `MASK_W`, `MAX_DOTS`, `COLORS`, `CHAOS_EMOJI`, `EMOJI_SHARE`, `MAX_EMOJI`, `CHAOS_HUES`, `DOT_SPRITE`, `EMOJI_SPRITE`.

> Debug: `window.__viz.engine` e `window.__viz.charts` (definiti in `app.js`) permettono di ispezionare lo stato dalla console del browser.
