# 02 — Engine KPI

## Scopo

`static/js/engine.js` esporta la classe `KPIEngine`: un generatore di metriche fittizie condivise da tutti i grafici. Il design garantisce che i grafici appaiano correlati tra loro (stessi KPI usati da più chart) e che i valori si muovano in modo organico (rumore smooth, non puramente random).

## Metriche generate (snapshot `tick()`, ogni 500 ms)

Notazione: `L` = `level` (0..1, smooth), `P` = `power` (0..1), `C` = `chaos` (0..1), `cm = 1 + C×6`, `n(amp)` = rumore (vedi sotto), `spike(a) = C × (rand − 0.3) × a`, `wobBar` = calcio del wobble (vedi sotto).

| KPI | Formula | Usato da |
|-----|---------|----------|
| `level` | `L` (smooth, esposto) | cervello, stato |
| `power` | `P` (0→1, smooth) | moltiplicatore globale |
| `chaos` | `C` (0→1, smooth) | effetti chaos |
| `throughputA` | `L×100×P + n(trendAmp) + spike(50) + wobBar` | bars (barra 3) |
| `heartRate` | v0.99c: banda da `heartRateBand(m)` con m = L×100×P (0→58–62, 40→60–65, 100→100–120; lineare fino a 40, poi convessa `^1.8`), oscillazione lentissima (sinusoidi ~23 s e ~61 s) dentro la banda, `+ spike(80)` in chaos, `× P` | ECG (frequenza picchi), tile battito |
| `efficiency` | `(L×55 + 35 + n(22×cm) + spike(30)) × P + wobBar` | bars (barra 2) |
| `load` | `(L×65 + 20 + n(20×cm) + spike(30)) × P + wobBar` | bars (barra 4) |
| `latency` | `((1−L)×140 + 25 + n(25×cm) + spike(40)) × P + 1.8×wobBar` | bars (barra 5, invertita) |
| `pressure` | `(L×25 + 60 + n(16×cm) + spike(25)) × P + wobBar` | bars (barra 1) |
| `saturation` | `(L×75 + 15 + n(25×cm) + spike(30)) × P + wobBar` | bars (barra 6) |
| `flowRate` | `(L×75 + 8 + n(22×cm) + spike(25)) × P + wobBar` | bars (barra 7) |
| `peak` | 0..1, "raggiunto il 100" (vedi sotto) | trend, bars, ECG |

I sette valori delle barre (`pressure`, `efficiency`, `throughputA`, `load`, `latency`, `saturation`, `flowRate`) sono calcolati dentro `tick()` e restituiti **solo** come array `bars` (7 valori 0..100, già con barre bloccate e Amazzonia applicate): non sono più esposti come campi singoli. `tick()` restituisce `level, power, chaos, amazon, peak, heartRate, bpSys, bpDia, bars`. Le linee del trend vengono da `sampleTrend` (vedi sotto).

`trendAmp` = `(2.5 + breath × 12) × P × cm` — ampiezza del rumore INDIPENDENTE dal livello.
`breath` = `0.5 + 0.3·sin(0.4t) + 0.2·sin(0.17t)`, range 0..1, periodica (lenta). Le linee oscillano stretto (~2.5) e periodicamente si allargano (fino a ~14.5), poi tornano. Nessuna divergenza a valori alti.

## Rumore

Ogni KPI ha due oscillatori con fase propria + una componente random:

```
n(amp) = ( sin(p1)·0.55 + sin(p2)·0.30 + (rand − 0.5)·0.15 ) · amp
p1 += 0.025 + rand·0.01   per tick (500 ms)
p2 += 0.063 + rand·0.015  per tick
```

Le fasi iniziali sono casuali (costruttore). Il trend usa oscillatori dedicati (`_trendNoise.A/B`) avanzati con il tempo (`dt`), vedi sotto.

## Trend continuo: `sampleTrend(dt)`

`app.js` chiama `sampleTrend` ogni **50 ms**. Calcola `throughputA/B` dal `level` corrente:

- `baseT = L × 100 × P`, oscillazione `(sin(p1)·0.55 + sin(p2)·0.30) × trendAmp` con `p1 += dt·(0.06…0.08)`, `p2 += dt·(0.14…0.17)`
- spike di chaos con probabilità `dt / 0.5` per campione: `C × (rand − 0.3) × 50`
- più il wobble `_wobTrend("A"|"B")`

In `app.js`, ogni campione riceve in più un jitter `(rand − 0.5) × 2·L·P`, cioè ±`L·P`.

Il buffer del trend è di **240 punti** (12 s di storia a 50 ms/punto).

## Easing per-frame: `step(dt)` e `live()`

`app.js` chiama `engine.step(dt)` a ogni frame. `dt` è limitato a 0.1 s (sicurezza al cambio tab). Aggiorna:

- `level`: **molla a smorzamento critico** verso `targetLevel` (`LEVEL_OMEGA = 3.0` rad/s, v0.99g; prima 2.0): partenza e arrivo morbidi (curva a S), nessun overshoot, entro 1 punto dal valore in ≈ 2 s. Pressioni ripetute si sommano senza scalini.
- `power`: in accensione esponenziale verso 1, rate `0.17 /s` (≈ 90% in 13 s). In spegnimento (v0.99f) molto più veloce: rate `POWER_OFF_RATE = 1.8 /s` e, sotto `POWER_SNAP = 0.01`, forzato a **esattamente 0** (≈ 2.5 s in tutto). Gli spike del chaos su `throughputA/B` sono moltiplicati per `P`, quindi a power 0 tutti i valori (trend, KPI, barre, battito, pressione) sono esattamente 0.
- `connectedAt` / `isConnecting()` (v0.99f): istante dell'ultimo passaggio spento→acceso (`setPower(true)` con `targetPower` a 0, o tasto P); `isConnecting()` è vero per `CONNECTED_MS = 6000` ms ed esce in `live().connected`.
- `chaos`: esponenziale verso `targetChaos`, rate `0.86 /s` in ON (≈ 90% in 3 s), `0.26 /s` in OFF (≈ 90% in 9 s).
- `peak`: esponenziale, rate `4.0 /s` in ON (≈ 0.5 s), `1.5 /s` in OFF.

Poi `app.js` fa `Object.assign(kpis, engine.live())`, così i grafici leggono sempre lo stato smooth corrente anche tra un tick e l'altro.

## Controlli

### Livello (`level`)

- `nudge(±1)` (tasti W/S): `targetLevel += ±0.12`, clamp [0, 1]. Ignorato quando `targetPower < 0.5`.
- `setLevel(x01)` (sequencer): imposta `targetLevel` clamp [0, 1]. Nessun reset implicito.

### Power (`power`)

- `togglePower()` (tasto P): off→on imposta anche `targetLevel = 0.3`; on→off imposta `targetPower = 0`.
- `setPower(on)` (sequencer): solo `targetPower`, nessun reset del livello (il livello 30 lo imposta `applyEvent` in `state.js`, vedi 05-show.md §2).
- Power off: tutti i KPI moltiplicati per `P` → vanno a zero con il fade veloce (≈ 2.5 s, poi esattamente 0).

### Chaos (`chaos`)

- `toggleChaos()` (tasto L): on→off imposta anche `targetLevel = 0.3`; off→on solo `targetChaos = 1`.
- `setChaos(on)` (sequencer): solo `targetChaos`.
- Effetti: moltiplicatore rumore `cm = 1 + C×6` (7× a pieno chaos) + spike casuali su ogni metrica; colori HSL rotanti su tutti i grafici; overlay con confetti/laser/glitch; emoji sul cervello.

## Wobble (oscillazioni periodiche)

A intervalli casuali tra **2 e 6 s** (misurati dalla fine dell'evento precedente) parte un evento di **1.2–2.5 s** con oscillazioni extra, ben visibili, solo su **trend e barre**:

- **Trend**: a `throughputA/B` si somma `_wobTrend` — sinusoide 0.7–1.5 Hz + armonica, ampiezza 9–18 punti (× `TREND_WOB_GAIN` 0.42 sulla scala ±8); A e B hanno fase e frequenza diverse (si muovono in modo indipendente).
- **Barre**: a ogni tick, a ogni barra con effetto (efficiency, load, saturation, pressure, flowRate, throughputA; latency ×1.8) si somma un calcio casuale `±12–24` punti.
- Inviluppo `sin²` (entra ed esce dolcemente), scalato per `power`.
- **Non toccati**: `heartRate` (ECG) e `level` (cervello, effetto 100).
- Scheduling in `_updateWobble()`, chiamato da `step()`. Parametri in testa a `engine.js`: `WOBBLE_GAP_MIN/MAX`, `WOBBLE_DUR_MIN/MAX`, `WOBBLE_TREND_AMP`, `WOBBLE_BARS_AMP`, `WOBBLE_FREQ`.

## Peak ("raggiunto il 100")

- Isteresi su `level`: si attiva quando `level ≥ 0.97` (e power on), si disattiva sotto `0.92` o a power off → niente sfarfallio sulla soglia.
- `peak` (0..1) entra in ~0.5 s ed esce in ~1.5 s.
- Usato da trend (KPI in basso al centro), bars (palette) ed ECG (cuoricini). Vedi 03-charts.md.

### Effetto sui grafici

| Azione | throughput | heartRate | efficiency/load/saturation | latency |
|--------|-----------|-----------|---------------------------|---------|
| W (↑ level) | ↑ sale | ↑ più battiti/sec | ↑ salgono | ↓ scende |
| S (↓ level) | ↓ scende | ↓ meno battiti/sec | ↓ scendono | ↑ sale |

`latency` è l'unico KPI inversamente proporzionale a `level`: un sistema sotto carico basso ha latenza alta.

## Tick rate

- `engine.tick()` ogni **500 ms** (`app.js`): produce lo snapshot per bars e per l'ECG (`heartRate`).
- `engine.sampleTrend(dt)` ogni **50 ms**: produce i valori del trend.
- `engine.step(dt)` e `engine.live()` ogni **frame** (rAF).

## Estensibilità

Per aggiungere un nuovo KPI:
1. Aggiungere la chiave nell'array `keys` del costruttore (crea lo stato del rumore)
2. Aggiungere la formula nel return di `tick()`
3. Usarlo nei chart che lo necessitano
