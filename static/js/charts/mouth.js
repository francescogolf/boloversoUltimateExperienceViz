// "Mouth": two abstract lips driven by the audio being played.
//   upper line (violet)  = waveform of the LOW band  (lowpass  ~250 Hz)
//   lower line (cyan)    = waveform of the HIGH band (highpass ~2 kHz)
// Flat in silence, amplitude tapers to zero at both ends (mouth corners).
// Web Audio: MouthChart.input (GainNode) is fed by AudioManager voices.
// Perf: one path per line, decimated to POINTS, preallocated typed arrays,
// glow = shadowBlur on just the two strokes.
import { APP_NAME, APP_VERSION } from "../version.js";

const POINTS   = 160;
const FFT      = 1024;
const LOW_HZ   = 250;
const HIGH_HZ  = 2000;
const VIOLET   = "#a259ff";
const CYAN     = "#19e3ff";
// Gates/floors are low on purpose: quiet tracks (ambient music around -45 dBFS,
// like the sample "musica di sala") must still move the lips. Digital silence is
// exactly 0, so the lines stay perfectly flat when nothing plays.
const GATE_LOW  = 0.00025;     // RMS below this = silence (flat line)
const GATE_HIGH = 0.00015;
const FLOOR_LOW  = 0.004;      // auto-gain never amplifies below this envelope
const FLOOR_HIGH = 0.0015;     // (highs are weak, so a lower floor)
const ACTIVE_RMS = 0.0003;
const AMP_FRAC   = 0.30;       // max excursion of a line, fraction of panel height

export class MouthChart {
    constructor(container, audioCtx) {
        this.container = container;
        this.ctxAudio = audioCtx || null;
        this.input = null;
        this.anLow = null;
        this.anHigh = null;
        this.levelLow = 0;
        this.levelHigh = 0;
        this.active = false;

        this._envL = FLOOR_LOW;  this._envH = FLOOR_HIGH;   // auto-gain envelopes
        this._ampL = 0;          this._ampH = 0;            // smoothed gate 0..1

        this.canvas = document.createElement("canvas");
        this.canvas.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;display:block";
        container.appendChild(this.canvas);
        this.ctx = this.canvas.getContext("2d");

        // name + version overlay (bottom-left)
        this.label = document.createElement("div");
        this.label.setAttribute("data-testid", "app-label");
        this.label.style.cssText = "position:absolute;left:14px;bottom:8px;pointer-events:none;" +
            "font-family:monospace;font-weight:bold;white-space:nowrap;line-height:1;user-select:none";
        const name = document.createElement("span");
        name.textContent = APP_NAME;
        name.style.cssText = "color:#19e3ff;font-size:32px;letter-spacing:4px;" +
            "text-shadow:0 0 10px rgba(25,227,255,0.55)";
        const ver = document.createElement("span");
        ver.textContent = "v" + APP_VERSION;
        ver.style.cssText = "color:#a259ff;font-size:16px;letter-spacing:2px;margin-left:12px;" +
            "text-shadow:0 0 8px rgba(162,89,255,0.55)";
        this.label.appendChild(name);
        this.label.appendChild(ver);
        container.appendChild(this.label);

        this.xs = new Float32Array(POINTS);
        this.env = new Float32Array(POINTS);
        this.idx = new Uint16Array(POINTS);
        for (let i = 0; i < POINTS; i++) this.idx[i] = Math.round(i * (FFT - 1) / (POINTS - 1));
        this.bufL = new Float32Array(FFT);
        this.bufH = new Float32Array(FFT);

        if (this.ctxAudio) {
            try {
                const c = this.ctxAudio;
                const input = c.createGain();
                // two cascaded biquads per band: steeper separation of the bands
                const lp1 = c.createBiquadFilter(), lp2 = c.createBiquadFilter();
                lp1.type = lp2.type = "lowpass";
                lp1.frequency.value = lp2.frequency.value = LOW_HZ;
                const hp1 = c.createBiquadFilter(), hp2 = c.createBiquadFilter();
                hp1.type = hp2.type = "highpass";
                hp1.frequency.value = hp2.frequency.value = HIGH_HZ;
                const anLow = c.createAnalyser();
                anLow.fftSize = FFT; anLow.smoothingTimeConstant = 0;
                const anHigh = c.createAnalyser();
                anHigh.fftSize = FFT; anHigh.smoothingTimeConstant = 0;
                input.connect(lp1); lp1.connect(lp2); lp2.connect(anLow);
                input.connect(hp1); hp1.connect(hp2); hp2.connect(anHigh);
                this.input = input; this.anLow = anLow; this.anHigh = anHigh;
            } catch (err) {
                this.input = null; this.anLow = null; this.anHigh = null;
            }
        }
        this._setup();
    }

    _setup() {
        const r = this.container.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.width = Math.max(1, r.width);
        this.height = Math.max(1, r.height);
        this.canvas.width = Math.round(this.width * dpr);
        this.canvas.height = Math.round(this.height * dpr);
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const m = this.width * 0.06;                     // horizontal margin
        const span = this.width - 2 * m;
        for (let i = 0; i < POINTS; i++) {
            const t = i / (POINTS - 1);
            this.xs[i] = m + t * span;
            this.env[i] = Math.pow(Math.sin(Math.PI * t), 0.8);   // lips: 0 at both corners
        }
    }

    static _rms(buf) {
        let s = 0;
        for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
        return Math.sqrt(s / buf.length);
    }

    update(kpis) {
        const P = Math.max(0, Math.min(1, (kpis && kpis.power) == null ? 1 : kpis.power));
        const chaosOn = ((kpis && kpis.chaos) || 0) > 0.5;

        let rl = 0, rh = 0;
        if (this.anLow) {
            this.anLow.getFloatTimeDomainData(this.bufL);
            this.anHigh.getFloatTimeDomainData(this.bufH);
            rl = MouthChart._rms(this.bufL);
            rh = MouthChart._rms(this.bufH);
        }
        this.levelLow = rl;
        this.levelHigh = rh;
        this.active = rl > ACTIVE_RMS || rh > ACTIVE_RMS;

        // auto-gain: fast attack, slow release (~3 s), separate per band
        this._envL = Math.max(rl, this._envL * 0.995, FLOOR_LOW);
        this._envH = Math.max(rh, this._envH * 0.995, FLOOR_HIGH);
        // noise gate -> smoothed (fast open, quicker close); exactly 0 when closed
        const tL = rl > GATE_LOW ? 1 : 0, tH = rh > GATE_HIGH ? 1 : 0;
        this._ampL += (tL - this._ampL) * (tL > this._ampL ? 0.6 : 0.2);
        this._ampH += (tH - this._ampH) * (tH > this._ampH ? 0.6 : 0.2);
        if (this._ampL < 0.01) this._ampL = 0;
        if (this._ampH < 0.01) this._ampH = 0;

        const ctx = this.ctx, w = this.width, h = this.height;
        ctx.globalAlpha = 1;
        ctx.clearRect(0, 0, w, h);

        const cy = h * 0.5;
        const gap = Math.max(4, h * 0.03);
        const maxA = h * AMP_FRAC;
        ctx.globalAlpha = 0.28 + 0.72 * P;               // dims with power, like the other panels
        ctx.lineWidth = Math.max(2, h * 0.012);
        ctx.lineJoin = "round";
        ctx.lineCap = "round";

        let colL = VIOLET, colH = CYAN;
        if (chaosOn) {
            const hA = (Date.now() / 20) % 360;
            colL = "hsl(" + hA + ",80%,60%)";
            colH = "hsl(" + ((hA + 120) % 360) + ",80%,60%)";
        }
        // sample -> px: sine at the envelope RMS reaches ~70% of maxA
        this._line(ctx, this.bufL, cy - gap / 2, maxA * P * this._ampL / (2 * this._envL), this._ampL, maxA, colL);
        this._line(ctx, this.bufH, cy + gap / 2, maxA * P * this._ampH / (2 * this._envH), this._ampH, maxA, colH);
        ctx.shadowBlur = 0;
        ctx.globalAlpha = 1;
    }

    _line(ctx, buf, base, scale, amp, maxA, col) {
        const xs = this.xs, env = this.env, idx = this.idx;
        ctx.strokeStyle = col;
        ctx.shadowColor = col;
        ctx.shadowBlur = amp > 0 ? 14 : 6;
        ctx.beginPath();
        if (amp === 0 || scale === 0) {
            ctx.moveTo(xs[0], base);
            ctx.lineTo(xs[POINTS - 1], base);
        } else {
            for (let i = 0; i < POINTS; i++) {
                let a = buf[idx[i]] * scale;
                if (a > maxA) a = maxA; else if (a < -maxA) a = -maxA;
                const y = base + a * env[i];
                if (i === 0) ctx.moveTo(xs[i], y); else ctx.lineTo(xs[i], y);
            }
        }
        ctx.stroke();
    }

    resize() {
        this._setup();
    }
}
