// "BAGAI voice": HAL-style eye (concentric circles) + 48 mirrored vertical bars
// driven by the audio that animates BAGAI. Replaces the v0.99 mouth chart.
//   red bars  = LOW band  (~40-500 Hz, log-spaced bins)
//   blue bars = HIGH band (~1.5-8 kHz, log-spaced bins)
// Eye inner radii pulse with the loudness; idle = tiny still bars + very slow breathing.
// Web Audio: BagaiChart.input (GainNode) -> AnalyserNode, fed by AudioManager voices.
// Perf: one analyser, preallocated buffers, static eye layer (glow + outer rings)
// pre-rendered once per resize, fillRect bars; idle frames are skipped when nothing changed.
// v0.99h:
//   Amazzonia  eye, bars and the name/version label blend to greens (kpis.amazon).
//   BAGAI mode the eye leaves its box and slowly takes the whole screen (fixed
//              "stage" canvas), HAL 9000 palette with a red halo and red vignette;
//              the bars become a strip as wide as the screen (kpis.bagai).
//   bands      7 values (0..1) for the KPI bars in chaos: they jump on every BEAT
//              detected on the bass (35-160 Hz) and fall back fast.
import { APP_NAME, APP_VERSION } from "../version.js";

const FFT      = 2048;
const NBARS    = 48;
const LOW_LO   = 40,   LOW_HI  = 500;
const HIGH_LO  = 1500, HIGH_HI = 8000;
const MIN_DB   = -100, MAX_DB  = -20;
const ACTIVE_RMS = 0.0003;
const GATE_RMS   = 0.00015;     // below: bars/eye fully closed (digital silence = exactly flat)
const FLOOR_LOW  = 0.10;        // auto-gain floors on the normalised (0..1) bin value
const FLOOR_HIGH = 0.06;
const RED = "#ff3b4a", BLUE = "#4d7dff";
const PURPLE = "#a259ff";
const NBANDS = 7;
// beat detector on the bass (KPI bars in chaos, v0.99h)
const BEAT_LO = 35, BEAT_HI = 160;   // Hz: kick drum / bass
const BEAT_AVG = 0.6;                // s, slow average of the bass energy
const BEAT_RISE = 1.22;              // beat = energy above average x this, rising
const BEAT_GAP_MS = 200;             // refractory time (max 300 BPM)
const BEAT_FALL = 0.16;              // s, fall-back time constant after a beat
const BEAT_BODY = 0.45;              // between beats: bass body at this fraction

// eye palettes: [c1, c2, c3, c4, pupil, barsLow, barsHigh, ringFill, ringLine, glow, innerDisc]
const PAL_NORMAL = ["#3a0a12", "#8a1420", "#d8202f", "#ff8a93", BLUE, RED, BLUE, "#151c3a", "#2a3a72", "#d8202f", "#0a0d1a"];
const PAL_GREEN  = ["#06301a", "#0f6e3a", "#1fbf5c", "#9dffb0", "#5dff7a", "#5dff7a", "#0fa968", "#0c2a1c", "#1d6b45", "#22c55e", "#07140d"];
const PAL_HAL    = ["#1a0000", "#5e0006", "#d10f1b", "#ff5a2e", "#ffd34d", "#ff1e2d", "#a8000f", "#202020", "#6b6b6b", "#ff1020", "#030000"];

function mixHex(a, b, t) {
    const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
    const ch = (k) => Math.round(((pa >> k) & 255) * (1 - t) + ((pb >> k) & 255) * t);
    return "#" + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
}
function mixPal(a, b, t) { return t <= 0 ? a.slice() : a.map((c, i) => mixHex(c, b[i], t)); }
function rgba(hex, a) {
    const p = parseInt(hex.slice(1), 16);
    return "rgba(" + ((p >> 16) & 255) + "," + ((p >> 8) & 255) + "," + (p & 255) + "," + a + ")";
}
function smooth(x) { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }
const TAU = Math.PI * 2;

export class BagaiChart {
    constructor(container, audioCtx) {
        this.container = container;
        this.ctxAudio = audioCtx || null;
        this.input = null;
        this.an = null;
        this.levelLow = 0;
        this.levelHigh = 0;
        this.active = false;
        this.eyeScale = 1;
        this.mode = 0;                       // BAGAI-mode amount (test hook)
        this.palette = PAL_NORMAL.slice();   // current palette (test hook)
        this.labelColor = PURPLE;            // test hook
        this._aq = 0;                        // Amazzonia blend, quantised 0..20
        this.bands = new Float32Array(NBANDS);   // 0..1 per band, smoothed
        this._shape = new Float32Array(NBANDS).fill(0.8);  // per-bar height of the last beat
        this._bAvg = 0; this._bPeak = 0; this._bPrev = 0; this._bt = 0;
        this.beats = 0;            // beats detected so far (test hook)
        this.beatAt = -1e9;
        this.bassLevel = 0;
        this._stageOn = false;

        this._envL = FLOOR_LOW; this._envH = FLOOR_HIGH;
        this._open = 0;            // smoothed gate 0..1
        this._pulse = 0;           // smoothed loudness 0..1
        this._loudEnv = 0.02;      // auto-gain for the eye
        this._lastKey = "";

        this.canvas = document.createElement("canvas");
        this.canvas.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;display:block";
        container.appendChild(this.canvas);
        this.ctx = this.canvas.getContext("2d");
        this.layer = document.createElement("canvas");     // static eye layer (offscreen)
        this.lctx = this.layer.getContext("2d");
        // BAGAI mode: full-screen stage canvas above the (fading) dashboard
        this.stage = document.createElement("canvas");
        this.stage.setAttribute("data-testid", "bagai-stage");
        this.stage.style.cssText = "position:fixed;left:0;top:0;width:100%;height:100%;display:none;" +
            "pointer-events:none;z-index:950";
        document.body.appendChild(this.stage);
        this.sctx = this.stage.getContext("2d");

        // name + version overlay (bottom-left)
        this.label = document.createElement("div");
        this.label.setAttribute("data-testid", "app-label");
        this.label.style.cssText = "position:absolute;left:12px;bottom:8px;pointer-events:none;" +
            "font-family:monospace;font-weight:bold;white-space:nowrap;line-height:1;user-select:none";
        const name = document.createElement("span");
        this.nameEl = name;
        name.textContent = APP_NAME;
        name.style.cssText = "color:#a259ff;font-size:28px;letter-spacing:4px;" +
            "text-shadow:0 0 10px rgba(162,89,255,0.55)";        // same colour as the version
        const ver = document.createElement("span");
        this.verEl = ver;
        ver.textContent = "v" + APP_VERSION;
        ver.style.cssText = "color:#a259ff;font-size:15px;letter-spacing:2px;margin-left:10px;" +
            "text-shadow:0 0 8px rgba(162,89,255,0.55)";
        this.label.appendChild(name);
        this.label.appendChild(ver);
        container.appendChild(this.label);

        // working buffers
        this.spec = new Uint8Array(FFT / 2);
        this.binLo = new Uint16Array(NBARS);
        this.binHi = new Uint16Array(NBARS);
        this.val = new Float32Array(NBARS);        // smoothed bar values 0..1
        this.tgt = new Float32Array(NBARS);
        this.bell = new Float32Array(NBARS);
        this.pw = new Float32Array(256);           // byte -> squared linear magnitude
        for (let b = 1; b < 256; b++) {
            const db = MIN_DB + (b / 255) * (MAX_DB - MIN_DB);
            this.pw[b] = Math.pow(10, db / 10);
        }
        for (let i = 0; i < NBARS; i++) this.bell[i] = 0.35 + 0.65 * Math.sin(Math.PI * (i + 0.5) / NBARS);

        let sr = 44100;
        if (this.ctxAudio) {
            try {
                const c = this.ctxAudio;
                const input = c.createGain();
                const an = c.createAnalyser();
                an.fftSize = FFT;
                an.smoothingTimeConstant = 0.55;
                an.minDecibels = MIN_DB; an.maxDecibels = MAX_DB;
                input.connect(an);
                this.input = input; this.an = an;
                sr = c.sampleRate || 44100;
            } catch (err) { this.input = null; this.an = null; }
        }
        this._mapBins(sr);
        this.bassStart = Math.max(1, Math.round(BEAT_LO * FFT / sr));
        this.bassEnd = Math.max(this.bassStart, Math.round(BEAT_HI * FFT / sr));
        this._setup();
    }

    // Each bar owns a log-spaced slice of its band; even bars = low band, odd = high band.
    _mapBins(sr) {
        const hz = sr / FFT;
        const half = NBARS / 2;
        const slice = (lo, hi, k, out, j) => {
            const a = lo * Math.pow(hi / lo, k / half), b = lo * Math.pow(hi / lo, (k + 1) / half);
            const ia = Math.max(1, Math.round(a / hz));
            this.binLo[j] = ia;
            this.binHi[j] = Math.min(FFT / 2 - 1, Math.max(ia, Math.round(b / hz)));
        };
        for (let k = 0; k < half; k++) {
            slice(LOW_LO, LOW_HI, k, null, 2 * k);
            slice(HIGH_LO, HIGH_HI, k, null, 2 * k + 1);
        }
        this.lowStart = Math.max(1, Math.round(LOW_LO / hz));
        this.lowEnd = Math.round(LOW_HI / hz);
        this.hiStart = Math.round(HIGH_LO / hz);
        this.hiEnd = Math.min(FFT / 2 - 1, Math.round(HIGH_HI / hz));
    }

    _setup() {
        const r = this.container.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.dpr = dpr;
        this.width = Math.max(1, r.width);
        this.height = Math.max(1, r.height);
        this.boxX = r.left; this.boxY = r.top;              // box origin in the viewport
        this.canvas.width = Math.round(this.width * dpr);
        this.canvas.height = Math.round(this.height * dpr);
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const w = this.width, h = this.height;
        this.eyeR = Math.max(10, Math.min(w * 0.28, h * 0.29));
        this.eyeCx = w / 2;
        this.eyeCy = h * 0.35;
        this.barCy = h * 0.77;
        this.barMax = h * 0.105;                            // max half-height
        const m = w * 0.06;
        this.barStep = (w - 2 * m) / NBARS;
        this.barW = Math.max(2, this.barStep * 0.62);
        this.barX0 = m + (this.barStep - this.barW) / 2;
        this.barMin = 1;                                    // half-height at rest (2 px total)
        // stage canvas (viewport size)
        this.sw = Math.max(1, window.innerWidth);
        this.sh = Math.max(1, window.innerHeight);
        this.stage.width = Math.round(this.sw * dpr);
        this.stage.height = Math.round(this.sh * dpr);
        this.sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        this._renderStatic();
        this._lastKey = "";
    }

    // glow + outer ring + dark disc, drawn once per resize / Amazzonia step
    _renderStatic() {
        const L = this.layer, dpr = this.dpr;
        L.width = this.canvas.width; L.height = this.canvas.height;
        const c = this.lctx;
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        c.clearRect(0, 0, this.width, this.height);
        const pal = mixPal(PAL_NORMAL, PAL_GREEN, this._aq / 20);
        this._eyeBase(c, this.eyeCx, this.eyeCy, this.eyeR, pal, 0.30);
    }

    // glow, outer ring, dark disc
    _eyeBase(c, cx, cy, R, pal, glowA) {
        if (glowA > 0) {
            const g = c.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 1.55);
            g.addColorStop(0, rgba(pal[9], glowA));
            g.addColorStop(1, rgba(pal[9], 0));
            c.fillStyle = g;
            c.beginPath(); c.arc(cx, cy, R * 1.55, 0, TAU); c.fill();
        }
        c.fillStyle = pal[7];
        c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.fill();
        c.lineWidth = Math.max(1.5, R * 0.012);
        c.strokeStyle = pal[8];
        c.stroke();
        c.fillStyle = pal[10];
        c.beginPath(); c.arc(cx, cy, R * 0.857, 0, TAU); c.fill();
    }

    // pulsing inner rings (progressively more towards the pupil), pupil, highlight
    _eyeCore(c, cx, cy, R, pal, e) {
        const disc = (r, col) => { c.fillStyle = col; c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.fill(); };
        disc(R * 0.743 * (1 + 0.20 * e), pal[0]);
        disc(R * 0.543 * (1 + 0.55 * e), pal[1]);
        disc(R * 0.343 * (1 + 0.80 * e), pal[2]);
        disc(R * 0.149 * (1 + 1.20 * e), pal[3]);
        disc(R * 0.052, pal[4]);
        c.fillStyle = "rgba(242,244,255,0.28)";
        c.beginPath(); c.arc(cx - R * 0.27, cy - R * 0.29, R * 0.092, 0, TAU); c.fill();
    }

    // bars mirrored around cy: even = low band, odd = high band
    _bars(c, x0, st, bw, cy, bm, mn, colL, colH) {
        const val = this.val;
        c.fillStyle = colL;
        for (let i = 0; i < NBARS; i += 2) { const hh = mn + val[i] * bm; c.fillRect(x0 + i * st, cy - hh, bw, hh * 2); }
        c.fillStyle = colH;
        for (let i = 1; i < NBARS; i += 2) { const hh = mn + val[i] * bm; c.fillRect(x0 + i * st, cy - hh, bw, hh * 2); }
    }

    _setLabel(aq) {
        const col = mixHex(PURPLE, "#5dff7a", aq / 20);
        if (col === this.labelColor) return;
        this.labelColor = col;
        const sh = "0 0 10px " + rgba(col, 0.55);
        this.nameEl.style.color = col; this.nameEl.style.textShadow = sh;
        this.verEl.style.color = col; this.verEl.style.textShadow = sh;
    }

    // audio analysis: bars, 7 KPI bands, eye pulse. Returns true while bars move.
    _analyse() {
        let rl = 0, rh = 0;
        const spec = this.spec;
        if (this.an) {
            this.an.getByteFrequencyData(spec);
            const pw = this.pw;
            let sl = 0, sh = 0;
            for (let i = this.lowStart; i <= this.lowEnd; i++) sl += pw[spec[i]];
            for (let i = this.hiStart; i <= this.hiEnd; i++) sh += pw[spec[i]];
            rl = Math.sqrt(2 * sl) * 1.6;          // ~RMS of the band (window correction)
            rh = Math.sqrt(2 * sh) * 1.6;
        }
        this.levelLow = rl;
        this.levelHigh = rh;
        this.active = rl > ACTIVE_RMS || rh > ACTIVE_RMS;

        const loud = Math.max(rl, rh * 1.5);
        const open = (rl > GATE_RMS || rh > GATE_RMS) ? 1 : 0;
        this._open += (open - this._open) * (open > this._open ? 0.6 : 0.2);
        if (this._open < 0.01) this._open = 0;

        // per-band auto-gain (fast attack, slow release ~3 s)
        const val = this.val, tgt = this.tgt, bell = this.bell, binLo = this.binLo, binHi = this.binHi;
        let mxL = 0, mxH = 0;
        if (this._open > 0) {
            for (let i = 0; i < NBARS; i++) {
                let s = 0;
                const a = binLo[i], b = binHi[i];
                for (let k = a; k <= b; k++) s += spec[k];
                const v = s / (b - a + 1) / 255;
                tgt[i] = v;
                if (i & 1) { if (v > mxH) mxH = v; } else if (v > mxL) mxL = v;
            }
        }
        this._envL = Math.max(mxL, this._envL * 0.995, FLOOR_LOW);
        this._envH = Math.max(mxH, this._envH * 0.995, FLOOR_HIGH);
        let moving = false;
        for (let i = 0; i < NBARS; i++) {
            let t = 0;
            if (this._open > 0) {
                t = tgt[i] / ((i & 1) ? this._envH : this._envL);
                if (t > 1) t = 1;
                t = t * t * (3 - 2 * t) * bell[i] * this._open;
            }
            val[i] += (t - val[i]) * (t > val[i] ? 0.6 : 0.18);
            if (val[i] < 0.004) val[i] = 0; else moving = true;
        }

        // ---- BEAT on the bass, for the 7 KPI bars in chaos ----
        // Kick/bass energy (BEAT_LO..BEAT_HI Hz) vs. its own slow average: a clear rise
        // above the average (with a refractory time) is a BEAT -> every bar jumps to a
        // new random height (strength-scaled) and then falls back fast; between beats
        // the bars ride the bass "body" (level vs. adaptive floor/peak) at reduced size.
        const now = performance.now();
        const bdt = this._bt ? Math.min(0.1, (now - this._bt) / 1000) : 0;
        this._bt = now;
        let sb = 0;
        if (this.an) { const pw = this.pw; for (let i = this.bassStart; i <= this.bassEnd; i++) sb += pw[spec[i]]; }
        const rb = Math.sqrt(2 * sb) * 1.6;
        this.bassLevel = rb;                                  // test hook
        const bands = this.bands, shape = this._shape;
        const fall = Math.exp(-bdt / BEAT_FALL);
        for (let k = 0; k < NBANDS; k++) bands[k] *= fall;
        if (this._open > 0 && rb > GATE_RMS) {
            const ka = 1 - Math.exp(-bdt / BEAT_AVG);
            this._bAvg = this._bAvg > 0 ? this._bAvg + (rb - this._bAvg) * ka : rb;
            this._bPeak = Math.max(rb, this._bPeak * Math.exp(-bdt / 2.5));
            const floor = this._bAvg * 0.7;
            const body = Math.max(0, Math.min(1, (rb - floor) / Math.max(1e-6, this._bPeak - floor)));
            if (rb > this._bAvg * BEAT_RISE && rb > this._bPrev && now - this.beatAt > BEAT_GAP_MS) {
                this.beatAt = now;
                this.beats++;
                const strength = Math.max(0.6, Math.min(1, (rb / this._bAvg - 1) / 0.8));
                for (let k = 0; k < NBANDS; k++) {
                    shape[k] = 0.55 + 0.45 * Math.random();
                    bands[k] = Math.max(bands[k], shape[k] * strength);
                }
            }
            for (let k = 0; k < NBANDS; k++) {
                const b = BEAT_BODY * body * shape[k];
                if (b > bands[k]) bands[k] = b;
            }
        } else if (this._open === 0) {
            this._bAvg = 0; this._bPeak = 0;                   // re-learn on the next sound
        }
        this._bPrev = rb;
        for (let k = 0; k < NBANDS; k++) if (bands[k] < 0.003) bands[k] = 0;

        // eye pulse: loudness vs. its own auto-gain
        this._loudEnv = Math.max(loud, this._loudEnv * 0.995, 0.004);
        const pt = this._open > 0 ? Math.min(1, loud / this._loudEnv) : 0;
        this._pulse += (pt - this._pulse) * (pt > this._pulse ? 0.5 : 0.12);
        if (this._pulse < 0.003) this._pulse = 0;
        return moving;
    }

    update(kpis) {
        const P = Math.max(0, Math.min(1, (kpis && kpis.power) == null ? 1 : kpis.power));
        const chaosOn = ((kpis && kpis.chaos) || 0) > 0.5;
        const am = Math.max(0, Math.min(1, (kpis && kpis.amazon) || 0));
        const bm = Math.max(0, Math.min(1, (kpis && kpis.bagai) || 0));
        this.mode = bm;

        const moving = this._analyse();
        const now = performance.now();
        const breath = 0.012 * Math.sin(now * 0.0009);   // very slow, barely visible
        this.eyeScale = 1 + 0.30 * this._pulse * P + breath;

        // Amazzonia: static layer + label re-rendered only when the quantised blend moves
        const aq = Math.round(am * 20);
        if (aq !== this._aq) { this._aq = aq; this._renderStatic(); this._lastKey = ""; }
        this._setLabel(aq);

        if (bm > 0) { this._drawStage(bm, P, now); return; }
        if (this._stageOn) {
            this._stageOn = false;
            this.sctx.clearRect(0, 0, this.sw, this.sh);
            this.stage.style.display = "none";
            this._lastKey = "";
        }

        // idle: redraw only when the (tiny) breathing / power changes the picture
        const key = (this._pulse) + "|" + ((P * 100) | 0) + "|" + ((breath * 4000) | 0) + "|" + aq;
        if (!chaosOn && !moving && key === this._lastKey) return;
        this._lastKey = chaosOn ? "chaos" : key;

        // ---- draw (in the box) ----
        const ctx = this.ctx, w = this.width, h = this.height;
        ctx.globalAlpha = 1;
        ctx.clearRect(0, 0, w, h);
        const op = String(0.28 + 0.72 * Math.round(P * 50) / 50);   // CSS opacity: layered discs must not accumulate alpha
        if (this.canvas.style.opacity !== op) this.canvas.style.opacity = op;
        const cx = this.eyeCx, cy = this.eyeCy, R = this.eyeR;

        let pal;
        if (chaosOn) {
            const hA = (Date.now() / 20) % 360;
            const disc = (r, col) => { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill(); };
            disc(R, "hsl(" + hA + ",45%,16%)");
            disc(R * 0.857, "#0a0d1a");
            pal = ["hsl(" + hA + ",70%,14%)", "hsl(" + hA + ",70%,30%)", "hsl(" + hA + ",75%,45%)",
                   "hsl(" + hA + ",80%,75%)", "hsl(" + ((hA + 180) % 360) + ",90%,62%)",
                   "hsl(" + hA + ",85%,58%)", "hsl(" + ((hA + 140) % 360) + ",85%,62%)"];
        } else {
            pal = mixPal(PAL_NORMAL, PAL_GREEN, aq / 20);
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.drawImage(this.layer, 0, 0);
            ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        }
        this.palette = pal;
        this._eyeCore(ctx, cx, cy, R, pal, this.eyeScale - 1);
        this._bars(ctx, this.barX0, this.barStep, this.barW, this.barCy, this.barMax, this.barMin, pal[5], pal[6]);
        ctx.globalAlpha = 1;
    }

    // BAGAI mode: the eye moves from its box to the centre of the screen and grows,
    // the bars stretch to a full-width strip; HAL red halo + red vignette.
    _drawStage(bm, P, now) {
        if (!this._stageOn) {
            this._stageOn = true;
            this.stage.style.display = "block";
            this.ctx.clearRect(0, 0, this.width, this.height);   // the eye now lives on the stage
            this._lastKey = "";
        }
        const t = smooth(bm);
        const c = this.sctx, W = this.sw, H = this.sh;
        c.globalAlpha = 1;
        c.clearRect(0, 0, W, H);
        c.globalAlpha = 0.28 + 0.72 * P;
        const lerp = (a, b) => a + (b - a) * t;
        // eye geometry: box -> centre
        const Rt = Math.min(H * 0.31, W * 0.3);
        const cx = lerp(this.boxX + this.eyeCx, W / 2);
        const cy = lerp(this.boxY + this.eyeCy, H * 0.42);
        const R = lerp(this.eyeR, Rt);
        const pal = mixPal(mixPal(PAL_NORMAL, PAL_GREEN, this._aq / 20), PAL_HAL, t);
        this.palette = pal;
        this.eyeGeom = { cx, cy, R };                                    // test hook

        // unsettling breathing of the red: slow, irregular, swells with the voice
        const s = now / 1000;
        const throb = 0.5 + 0.3 * Math.sin(s * 0.9) + 0.2 * Math.sin(s * 2.3 + 1.7);
        const glowA = Math.min(1, (0.30 + t * (0.25 + 0.20 * throb + 0.35 * this._pulse)) * P);
        // big red halo
        const hr = R * (1.55 + t * (0.9 + 0.4 * this._pulse));
        const g = c.createRadialGradient(cx, cy, R * 0.55, cx, cy, hr);
        g.addColorStop(0, rgba(pal[9], glowA));
        g.addColorStop(0.45, rgba(pal[9], glowA * 0.35));
        g.addColorStop(1, rgba(pal[9], 0));
        c.fillStyle = g;
        c.beginPath(); c.arc(cx, cy, hr, 0, TAU); c.fill();
        this._eyeBase(c, cx, cy, R, pal, 0);
        // chrome-ish rim in HAL mode
        c.lineWidth = Math.max(2, R * 0.035);
        c.strokeStyle = "rgba(150,150,150," + (0.55 * t) + ")";
        c.beginPath(); c.arc(cx, cy, R * 1.015, 0, TAU); c.stroke();
        this._eyeCore(c, cx, cy, R, pal, this.eyeScale - 1);

        // bars: box strip -> full width
        const x0b = this.boxX + this.barX0 - (this.barStep - this.barW) / 2;
        const x1b = x0b + this.barStep * NBARS;
        const ax = lerp(x0b, W * 0.01), bx = lerp(x1b, W * 0.99);
        const st = (bx - ax) / NBARS, bw = Math.max(2, st * 0.62);
        const by = lerp(this.boxY + this.barCy, H * 0.87);
        const bmx = lerp(this.barMax, H * 0.085);
        this.barsGeom = { x0: ax, x1: bx, cy: by };                     // test hook
        c.shadowColor = rgba(pal[9], 0.8 * t);
        c.shadowBlur = 14 * t;
        this._bars(c, ax + (st - bw) / 2, st, bw, by, bmx, 1, pal[5], pal[6]);
        c.shadowBlur = 0;

        // red vignette from the edges
        const vr = Math.hypot(W, H) / 2;
        const v = c.createRadialGradient(W / 2, H / 2, vr * 0.45, W / 2, H / 2, vr);
        v.addColorStop(0, "rgba(120,0,8,0)");
        v.addColorStop(1, "rgba(120,0,8," + (t * (0.35 + 0.15 * throb)) + ")");
        c.globalAlpha = 1;
        c.fillStyle = v;
        c.fillRect(0, 0, W, H);
    }

    resize() { this._setup(); }
}
