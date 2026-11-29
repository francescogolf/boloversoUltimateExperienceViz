// "BAGAI voice": HAL-style eye (concentric circles) + 48 mirrored vertical bars
// driven by the audio that animates BAGAI. Replaces the v0.99 mouth chart.
//   red bars  = LOW band  (~40-500 Hz, log-spaced bins)
//   blue bars = HIGH band (~1.5-8 kHz, log-spaced bins)
// Eye inner radii pulse with the loudness; idle = tiny still bars + very slow breathing.
// Web Audio: BagaiChart.input (GainNode) -> AnalyserNode, fed by AudioManager voices.
// Perf: one analyser, preallocated buffers, static eye layer (glow + outer rings)
// pre-rendered once per resize, fillRect bars; idle frames are skipped when nothing changed.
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

        // name + version overlay (bottom-left)
        this.label = document.createElement("div");
        this.label.setAttribute("data-testid", "app-label");
        this.label.style.cssText = "position:absolute;left:12px;bottom:8px;pointer-events:none;" +
            "font-family:monospace;font-weight:bold;white-space:nowrap;line-height:1;user-select:none";
        const name = document.createElement("span");
        name.textContent = APP_NAME;
        name.style.cssText = "color:#a259ff;font-size:28px;letter-spacing:4px;" +
            "text-shadow:0 0 10px rgba(162,89,255,0.55)";        // same colour as the version
        const ver = document.createElement("span");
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
        this._renderStatic();
        this._lastKey = "";
    }

    // glow + outer ring + dark disc, drawn once per resize
    _renderStatic() {
        const L = this.layer, dpr = this.dpr;
        L.width = this.canvas.width; L.height = this.canvas.height;
        const c = this.lctx;
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        c.clearRect(0, 0, this.width, this.height);
        const R = this.eyeR, cx = this.eyeCx, cy = this.eyeCy;
        const g = c.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 1.55);
        g.addColorStop(0, "rgba(216,32,47,0.30)");
        g.addColorStop(1, "rgba(216,32,47,0)");
        c.fillStyle = g;
        c.beginPath(); c.arc(cx, cy, R * 1.55, 0, TAU); c.fill();
        c.fillStyle = "#151c3a";
        c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.fill();
        c.lineWidth = Math.max(1.5, R * 0.012);
        c.strokeStyle = "#2a3a72";
        c.stroke();
        c.fillStyle = "#0a0d1a";
        c.beginPath(); c.arc(cx, cy, R * 0.857, 0, TAU); c.fill();
    }

    _disc(cx, cy, r, col) {
        const ctx = this.ctx;
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill();
    }

    update(kpis) {
        const P = Math.max(0, Math.min(1, (kpis && kpis.power) == null ? 1 : kpis.power));
        const chaosOn = ((kpis && kpis.chaos) || 0) > 0.5;

        // ---- analysis ----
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

        // eye pulse: loudness vs. its own auto-gain
        this._loudEnv = Math.max(loud, this._loudEnv * 0.995, 0.004);
        const pt = this._open > 0 ? Math.min(1, loud / this._loudEnv) : 0;
        this._pulse += (pt - this._pulse) * (pt > this._pulse ? 0.5 : 0.12);
        if (this._pulse < 0.003) this._pulse = 0;
        const breath = 0.012 * Math.sin(performance.now() * 0.0009);   // very slow, barely visible
        this.eyeScale = 1 + 0.30 * this._pulse * P + breath;

        // idle: redraw only when the (tiny) breathing / power changes the picture
        const key = (this._pulse) + "|" + ((P * 100) | 0) + "|" + ((breath * 4000) | 0);
        if (!chaosOn && !moving && key === this._lastKey) return;
        this._lastKey = chaosOn ? "chaos" : key;

        // ---- draw ----
        const ctx = this.ctx, w = this.width, h = this.height;
        ctx.globalAlpha = 1;
        ctx.clearRect(0, 0, w, h);
        const op = String(0.28 + 0.72 * Math.round(P * 50) / 50);   // CSS opacity: layered discs must not accumulate alpha
        if (this.canvas.style.opacity !== op) this.canvas.style.opacity = op;
        const cx = this.eyeCx, cy = this.eyeCy, R = this.eyeR;

        let c1 = "#3a0a12", c2 = "#8a1420", c3 = "#d8202f", c4 = "#ff8a93", cp = BLUE, cr = RED, cb = BLUE;
        if (chaosOn) {
            const hA = (Date.now() / 20) % 360;
            this._disc(cx, cy, R, "hsl(" + hA + ",45%,16%)");
            this._disc(cx, cy, R * 0.857, "#0a0d1a");
            c1 = "hsl(" + hA + ",70%,14%)";
            c2 = "hsl(" + hA + ",70%,30%)";
            c3 = "hsl(" + hA + ",75%,45%)";
            c4 = "hsl(" + hA + ",80%,75%)";
            cp = "hsl(" + ((hA + 180) % 360) + ",90%,62%)";
            cr = "hsl(" + hA + ",85%,58%)";
            cb = "hsl(" + ((hA + 140) % 360) + ",85%,62%)";
        } else {
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.drawImage(this.layer, 0, 0);
            ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        }
        // inner rings pulse progressively more towards the pupil (like the reference)
        const e = this.eyeScale - 1;
        this._disc(cx, cy, R * 0.743 * (1 + 0.20 * e), c1);
        this._disc(cx, cy, R * 0.543 * (1 + 0.55 * e), c2);
        this._disc(cx, cy, R * 0.343 * (1 + 0.80 * e), c3);
        this._disc(cx, cy, R * 0.149 * (1 + 1.20 * e), c4);
        this._disc(cx, cy, R * 0.052, cp);
        this._disc(cx - R * 0.27, cy - R * 0.29, R * 0.092, "rgba(242,244,255,0.28)");

        // bars (mirrored around barCy)
        const bm = this.barMax, bw = this.barW, st = this.barStep, x0 = this.barX0, by = this.barCy, mn = this.barMin;
        ctx.fillStyle = cr;
        for (let i = 0; i < NBARS; i += 2) {
            const hh = mn + val[i] * bm;
            ctx.fillRect(x0 + i * st, by - hh, bw, hh * 2);
        }
        ctx.fillStyle = cb;
        for (let i = 1; i < NBARS; i += 2) {
            const hh = mn + val[i] * bm;
            ctx.fillRect(x0 + i * st, by - hh, bw, hh * 2);
        }
        ctx.globalAlpha = 1;
    }

    resize() { this._setup(); }
}
