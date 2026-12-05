// KPI Engine — shared state for all charts
// W/S adjust level, P toggles power, L toggles chaos mode.
//
// Smoothing: level/power/chaos/peak are eased EVERY FRAME via step(dt)
// (not every 500ms tick), so W/S transitions are continuous S-curves
// instead of visible staircases. tick() still produces the slow KPI
// snapshot for bars/ECG; sampleTrend(dt) produces continuous trend values.

// Critically-damped spring: soft start, soft stop, no overshoot.
// omega [rad/s] — higher = faster. ~90% reached at t ≈ 3.9 / omega.
const LEVEL_OMEGA = 3.0;          // v0.99g: within 1 point of the target in ≈ 2 s

// First-order rates [1/s] (converted from the old per-tick factors)
const POWER_RATE     = 0.17;      // power ON ramp (old 0.08 per tick)
// Power OFF (v0.99f): much faster than the ON ramp, and snapped to EXACTLY 0
// once below POWER_SNAP (~2.5 s total) so every value lands on a true zero.
const POWER_OFF_RATE = 1.8;
const POWER_SNAP     = 0.01;
// Blackout "UPS" restart: much faster power-on ramp (~1 s to 95%).
const POWER_FAST_RATE = 3.2;
// "CONNECTED" banner (v0.99f): shown for a fixed time after power goes off -> on.
export const CONNECTED_MS = 6000;
const CHAOS_RATE_ON  = 0.86;      // old 0.35 per tick
const CHAOS_RATE_OFF = 0.26;      // old 0.12 per tick
// Amazzonia (v0.99d): green, calm mode. Eased like chaos (~2-3 s).
const AMAZON_RATE    = 1.2;
const AMAZON_BG_CUT  = 0.35;      // fast background noise of the trend: -35%
const AMAZON_BAR_UP  = 18;        // bars rise by this many points
const AMAZON_BP      = [6, 4];    // blood pressure drop (sys, dia) [mmHg]
// BAGAI mode (v0.99h): slow, unsettling takeover by the BAGAI eye (~8 s).
const BAGAI_RATE     = 0.45;
const PEAK_RATE_ON   = 4.0;       // peak glow fades in fast (~0.5s)
const PEAK_RATE_OFF  = 1.5;       // ...and out a bit slower

// "Reached 100" hysteresis on level (avoids flicker at the threshold)
const PEAK_ON  = 0.97;
const PEAK_OFF = 0.92;

// "Wobble" events: every 2–6s (random) a short burst of extra, visible
// oscillation on the trend lines and the bars. NOT applied to heartRate
// or level, so ECG and brain are unaffected. (v0.99: more frequent/larger)
const WOBBLE_GAP_MIN = 2, WOBBLE_GAP_MAX = 6;     // seconds between events
const WOBBLE_DUR_MIN = 1.2, WOBBLE_DUR_MAX = 2.5; // event length [s]
const WOBBLE_TREND_AMP = [9, 18];                 // trend amplitude range [points]
const WOBBLE_BARS_AMP  = [12, 24];                // bars amplitude range [points]
const WOBBLE_FREQ      = [0.7, 1.5];              // trend wiggle frequency [Hz]

// Level-independent background noise on the trend lines (v0.99): always
// visible, even at level 0/100. Rates in rad/s of the two fast oscillators.
const TREND_BG_RATE1 = [0.9, 1.1];
const TREND_BG_RATE2 = [2.1, 2.5];

// Trend lines (v0.99b, §12.5): A = m + d, B = m - d with m = level*100*power.
// d is soft-clamped: d = TREND_D_MAX * tanh(raw / TREND_D_MAX). The visible bound
// is +-8, but app.js adds an independent jitter of +-2.5 (power*5) to each line,
// so the engine reserves that headroom: TREND_D_MAX = 8 - 2.5 = 5.5.
// In chaos the bound is lifted progressively: bound = D_MAX + chaos * TREND_CHAOS_BOUND.
const TREND_D_MAX       = 5.5;
const TREND_CHAOS_BOUND = 80;
const TREND_SLOW_AMP    = 4.6;   // slow oscillators (breathing-modulated)
const TREND_BG_AMP_D    = 4.6;   // fast level-independent oscillators
const TREND_WOB_GAIN    = 0.42;  // wobble events scaled to the +-8 scale

// Bars (v0.99): more movement than before.
const BAR_NOISE_GAIN = 1.7;       // multiplier on the old per-bar noise amplitude
const BAR_KICK_P     = 0.3;       // per tick, per bar: probability of a random kick
const BAR_KICK_AMP   = 16;        // kick amplitude [points], scaled by power
const BAR_HOLD_AMP   = 6;         // oscillation around a held level [points]
const BAR_HOLD_CHAOS = 2.5;       // extra hold-oscillation factor per unit of chaos
const BAR_HOLD_SECS  = 1.5;       // glide time to/from a held level [s]
export const BAR_COUNT = 7;

// Heart rate (v0.99c): driven by the mean m (0..100) of the red/blue trend lines.
// Centre/half-range of a very slow oscillation:
//   m = 0   -> 58..62     m = 40  -> 60..65     m = 100 -> 100..120
// From 0 to 40 it rises gently (linear); from 40 to 100 it rises more and more
// (convex curve, exponent HR_CURVE). Oscillation: two slow sines (~23 s and ~61 s).
const HR_CURVE = 1.8;
const HR_RATE1 = 2 * Math.PI / 23;   // rad/s
const HR_RATE2 = 2 * Math.PI / 61;
export function heartRateBand(m) {
    m = Math.max(0, Math.min(100, m));
    if (m <= 40) {
        const t = m / 40;
        return { lo: 58 + 2 * t, hi: 62 + 3 * t };
    }
    const t = Math.pow((m - 40) / 60, HR_CURVE);
    return { lo: 60 + 40 * t, hi: 65 + 55 * t };
}

export class KPIEngine {
    constructor() {
        this.level = 0.5;
        this.levelVel = 0;
        this.targetLevel = 0.5;
        this.power = 1;
        this._powerFast = false;   // quick "UPS" power-on ramp in progress
        this.targetPower = 1;
        this.connectedAt = 0;       // Date.now() of the last off->on (0 = never)
        this.chaos = 0;
        this.targetChaos = 0;
        this.amazon = 0;            // 0..1, smooth "Amazzonia" intensity
        this.targetAmazon = 0;
        this.bagai = 0;             // 0..1, smooth "BAGAI" takeover
        this.targetBagai = 0;
        this.peak = 0;              // 0..1, smooth "at 100" intensity
        this._peakOn = false;
        this._wob = null;           // active wobble event (or null)
        this.wobbleCount = 0;       // wobble events started so far (test hook)
        // bars: hold level per bar (null = free), glide progress 0..1,
        // last held level (kept while gliding back), own oscillators
        this.barHold = new Array(BAR_COUNT).fill(null);
        this._barProg = new Array(BAR_COUNT).fill(0);
        this._barLast = new Array(BAR_COUNT).fill(50);
        this._barOsc = Array.from({ length: BAR_COUNT }, () =>
            ({ p1: Math.random() * 1000, p2: Math.random() * 1000 }));
        this.lastBars = new Array(BAR_COUNT).fill(0);   // last tick() bars (test hook)
        this.lastTrend = { m: 0, d: 0 };                // last sampleTrend() (test hook)
        this._hrP1 = Math.random() * 6.28;              // heart-rate slow oscillators
        this._hrP2 = Math.random() * 6.28;
        this._hrT = 0;
        this._nextWob = Date.now() + this._rand(WOBBLE_GAP_MIN, WOBBLE_GAP_MAX) * 1000;
        this._noise = {};
        const keys = [
            "throughputA", "efficiency",
            "load", "latency", "saturation", "pressure", "flowRate",
            "bpSys", "bpDia"
        ];
        for (const k of keys) {
            this._noise[k] = {
                p1: Math.random() * 1000,
                p2: Math.random() * 1000
            };
        }
        // separate continuous oscillators for the trend lines
        this._trendNoise = {
            A: { p1: Math.random() * 1000, p2: Math.random() * 1000, p3: Math.random() * 1000, p4: Math.random() * 1000 },
            B: { p1: Math.random() * 1000, p2: Math.random() * 1000, p3: Math.random() * 1000, p4: Math.random() * 1000 },
        };
    }

    nudge(direction) {
        if (this.targetPower < 0.5) return;
        this.targetLevel = Math.max(
            0,
            Math.min(1.0, this.targetLevel + direction * 0.12)
        );
    }

    togglePower() {
        if (this.targetPower > 0.5) {
            this.targetPower = 0;
        } else {
            this.targetPower = 1;
            this.targetLevel = 0.3;
            this.connectedAt = Date.now();
        }
    }

    toggleChaos() {
        if (this.targetChaos > 0.5) {
            this.targetChaos = 0;
            this.targetLevel = 0.3;
        } else {
            this.targetChaos = 1;
            this.targetAmazon = 0;           // the modes exclude each other
            this.targetBagai = 0;
        }
    }

    // Live key A: Amazzonia on/off (level untouched, like the normal mode).
    toggleAmazon() {
        if (this.targetAmazon > 0.5) {
            this.targetAmazon = 0;
        } else {
            this.targetAmazon = 1;
            this.targetChaos = 0;
            this.targetBagai = 0;
        }
    }

    // Live key B: BAGAI mode on/off (level untouched).
    toggleBagai() {
        if (this.targetBagai > 0.5) {
            this.targetBagai = 0;
        } else {
            this.targetBagai = 1;
            this.targetChaos = 0;
            this.targetAmazon = 0;
        }
    }

    // Explicit setters (used by the show sequencer): no implicit resets.
    setLevel(x01) {
        const x = Number(x01);
        if (!Number.isFinite(x)) return;
        this.targetLevel = Math.max(0, Math.min(1, x));
    }

    // fast: power-on with the quick "UPS" ramp (blackout effect), until ~full power.
    setPower(on, fast) {
        if (on && this.targetPower < 0.5) this.connectedAt = Date.now();
        this.targetPower = on ? 1 : 0;
        this._powerFast = !!(on && fast);
    }

    // Blackout: power drops to exactly 0 at once (no off ramp).
    cutPower() {
        this.targetPower = 0;
        this.power = 0;
        this._powerFast = false;
    }

    // true for CONNECTED_MS after the last off->on transition
    isConnecting(now) {
        return this.connectedAt > 0 && (now ?? Date.now()) - this.connectedAt < CONNECTED_MS;
    }

    setChaos(on) {
        this.targetChaos = on ? 1 : 0;
    }

    setAmazon(on) {
        this.targetAmazon = on ? 1 : 0;
    }

    setBagai(on) {
        this.targetBagai = on ? 1 : 0;
    }

    // Hold bar i0 (0..6) at value 0..100, or release it with null.
    setBarHold(i0, value) {
        const i = Math.floor(Number(i0));
        if (!(i >= 0 && i < BAR_COUNT)) return;
        if (value === null || value === undefined) { this.barHold[i] = null; return; }
        const v = Number(value);
        if (!Number.isFinite(v)) return;
        this.barHold[i] = Math.max(0, Math.min(100, v));
        this._barLast[i] = this.barHold[i];
    }

    _rand(a, b) { return a + Math.random() * (b - a); }

    // Schedule / expire wobble events (called every frame from step()).
    _updateWobble() {
        const now = Date.now();
        if (this._wob && now >= this._wob.end) {
            this._wob = null;
            this._nextWob = now + this._rand(WOBBLE_GAP_MIN, WOBBLE_GAP_MAX) * 1000;
        }
        if (!this._wob && now >= this._nextWob) {
            this.wobbleCount++;
            const dur = this._rand(WOBBLE_DUR_MIN, WOBBLE_DUR_MAX) * 1000;
            this._wob = {
                start: now,
                end: now + dur,
                trendAmp: this._rand(WOBBLE_TREND_AMP[0], WOBBLE_TREND_AMP[1]),
                barsAmp:  this._rand(WOBBLE_BARS_AMP[0], WOBBLE_BARS_AMP[1]),
                freq:     this._rand(WOBBLE_FREQ[0], WOBBLE_FREQ[1]),
                // A and B move differently (not mirrored, not identical)
                phA: Math.random() * 6.28,
                phB: Math.random() * 6.28,
                fB:  this._rand(0.8, 1.25),
            };
        }
    }

    // Smooth bump 0→1→0 over the event.
    _wobEnv() {
        const w = this._wob;
        if (!w) return 0;
        const x = (Date.now() - w.start) / (w.end - w.start);
        if (x <= 0 || x >= 1) return 0;
        const s = Math.sin(Math.PI * x);
        return s * s;
    }

    // Extra offset for a trend line ("A" or "B").
    _wobTrend(which) {
        const w = this._wob;
        if (!w) return 0;
        const t = (Date.now() - w.start) / 1000;
        const f = which === "A" ? w.freq : w.freq * w.fB;
        const ph = which === "A" ? w.phA : w.phB;
        const v = Math.sin(2 * Math.PI * f * t + ph) * 0.75
                + Math.sin(2 * Math.PI * f * 2.3 * t + ph * 1.7) * 0.25;
        return v * w.trendAmp * this._wobEnv() * this.power;
    }

    // Extra random kick for a bar KPI (called at tick cadence).
    _wobBar() {
        const w = this._wob;
        if (!w) return 0;
        return (Math.random() * 2 - 1) * w.barsAmp * this._wobEnv() * this.power;
    }

    // Per-frame easing. dt in seconds.
    step(dt) {
        this._updateWobble();
        dt = Math.min(Math.max(dt, 0), 0.1);   // tab-switch safety

        // level: critically-damped spring
        const w = LEVEL_OMEGA;
        const acc = w * w * (this.targetLevel - this.level) - 2 * w * this.levelVel;
        this.levelVel += acc * dt;
        this.level += this.levelVel * dt;
        if (this.level < 0) { this.level = 0; this.levelVel = 0; }
        if (this.level > 1) { this.level = 1; this.levelVel = 0; }

        const ease = (cur, target, rate) =>
            cur + (target - cur) * (1 - Math.exp(-rate * dt));

        // held bars: glide progress (smoothstep weight computed in tick)
        const bstep = dt / BAR_HOLD_SECS;
        for (let i = 0; i < BAR_COUNT; i++) {
            const tgt = this.barHold[i] === null ? 0 : 1;
            const p = this._barProg[i];
            this._barProg[i] = tgt > p ? Math.min(1, p + bstep) : Math.max(0, p - bstep);
        }

        if (this.targetPower < 0.5) {
            this.power = ease(this.power, 0, POWER_OFF_RATE);
            if (this.power < POWER_SNAP) this.power = 0;     // exactly zero
        } else {
            this.power = ease(this.power, this.targetPower, this._powerFast ? POWER_FAST_RATE : POWER_RATE);
            if (this._powerFast && this.power > 0.995) { this.power = 1; this._powerFast = false; }
        }
        this.chaos = ease(this.chaos, this.targetChaos,
            this.targetChaos > 0.5 ? CHAOS_RATE_ON : CHAOS_RATE_OFF);
        this.amazon = ease(this.amazon, this.targetAmazon, AMAZON_RATE);
        if (Math.abs(this.amazon - this.targetAmazon) < 0.001) this.amazon = this.targetAmazon;
        this.bagai = ease(this.bagai, this.targetBagai, BAGAI_RATE);
        if (Math.abs(this.bagai - this.targetBagai) < 0.001) this.bagai = this.targetBagai;

        // peak ("reached 100"): hysteresis on level, only when powered
        if (this._peakOn) {
            if (this.level < PEAK_OFF || this.targetPower < 0.5) this._peakOn = false;
        } else if (this.level >= PEAK_ON && this.targetPower > 0.5) {
            this._peakOn = true;
        }
        const peakTarget = this._peakOn ? 1 : 0;
        this.peak = ease(this.peak, peakTarget,
            peakTarget > 0.5 ? PEAK_RATE_ON : PEAK_RATE_OFF);
    }

    // Live smooth state, to merge into the last KPI snapshot every frame.
    live() {
        return {
            level: this.level,
            power: this.power,
            chaos: this.chaos,
            amazon: this.amazon,
            bagai: this.bagai,
            peak:  this.peak,
            connected: this.isConnecting(),
        };
    }

    _breath() {
        const t = Date.now() / 1000;
        return 0.5 + 0.3 * Math.sin(t * 0.4) + 0.2 * Math.sin(t * 0.17);
    }

    // Continuous trend sample (called every ~50ms). dt in seconds.
    // Mirrored lines around the exact mean m = level*100*power (see §12.5).
    sampleTrend(dt) {
        const L = this.level, P = this.power, C = this.chaos;
        const m = L * 100 * P;
        const osc = this._trendNoise.A;
        osc.p1 += dt * (0.06 + Math.random() * 0.02) * 6;
        osc.p2 += dt * (0.14 + Math.random() * 0.03) * 6;
        osc.p3 += dt * this._rand(TREND_BG_RATE1[0], TREND_BG_RATE1[1]);
        osc.p4 += dt * this._rand(TREND_BG_RATE2[0], TREND_BG_RATE2[1]);
        const slow = (Math.sin(osc.p1) * 0.6 + Math.sin(osc.p2) * 0.4)
                   * TREND_SLOW_AMP * (0.6 + this._breath() * 0.8);
        // Amazzonia: a bit less background noise, no random wobble events
        const Am = this.amazon;
        const bg = (Math.sin(osc.p3) * 0.62 + Math.sin(osc.p4) * 0.38) * TREND_BG_AMP_D * (1 - AMAZON_BG_CUT * Am);
        let raw = (slow + bg + this._wobTrend("A") * TREND_WOB_GAIN * (1 - Am)) * P;
        if (C > 0.01) {
            raw *= 1 + C * 5;
            if (Math.random() < Math.min(1, dt / 0.5)) raw += C * (Math.random() - 0.3) * 50 * P;
        }
        const bound = TREND_D_MAX + C * TREND_CHAOS_BOUND;
        const d = bound * Math.tanh(raw / bound);
        this.lastTrend = { m, d };
        return { throughputA: m + d, throughputB: m - d };
    }

    // Heart rate (v0.99c): band from the trend mean, very slow oscillation inside it.
    _heartRate(L, P, spike) {
        const now = (typeof performance !== "undefined" ? performance.now() : Date.now()) / 1000;
        const dt = this._hrT ? Math.min(2, now - this._hrT) : 0;
        this._hrT = now;
        this._hrP1 += dt * HR_RATE1;
        this._hrP2 += dt * HR_RATE2;
        const b = heartRateBand(L * 100 * P);
        const osc = Math.sin(this._hrP1) * 0.6 + Math.sin(this._hrP2) * 0.4;   // -1..1
        const hr = (b.lo + b.hi) / 2 + osc * (b.hi - b.lo) / 2;
        return (hr + spike(80)) * P;
    }

    // Slow KPI snapshot (every 500ms) — uses the current smooth level.
    tick() {
        const L = this.level;
        const P = this.power;
        const C = this.chaos;

        const n = (key, amp) => {
            const s = this._noise[key];
            s.p1 += 0.025 + Math.random() * 0.01;
            s.p2 += 0.063 + Math.random() * 0.015;
            return (
                Math.sin(s.p1) * 0.55 +
                Math.sin(s.p2) * 0.30 +
                (Math.random() - 0.5) * 0.15
            ) * amp;
        };

        // chaos amplifies noise and adds random spikes
        const cm = 1 + C * 6;
        const spike = (amp) => C * (Math.random() - 0.3) * amp;

        // Volatility: constant & small, with periodic gentle pulses
        const trendAmp = (2.5 + this._breath() * 12) * P * cm;
        const baseT = L * 100 * P;

        const bn = (key, amp) => n(key, amp * BAR_NOISE_GAIN);
        const kick = () => (Math.random() < BAR_KICK_P
            ? (Math.random() * 2 - 1) * BAR_KICK_AMP * P : 0);

        const efficiency = (L * 55 + 35  + bn("efficiency", 22 * cm) + spike(30)) * P + this._wobBar() + kick();
        const load       = (L * 65 + 20  + bn("load", 20 * cm) + spike(30)) * P + this._wobBar() + kick();
        const latency    = ((1 - L) * 140 + 25 + n("latency", 25 * cm) + spike(40)) * P + this._wobBar() * 1.8;
        const saturation = (L * 75 + 15  + bn("saturation", 25 * cm) + spike(30)) * P + this._wobBar() + kick();
        const pressure   = (L * 25 + 60  + bn("pressure", 16 * cm) + spike(25)) * P + this._wobBar() + kick();
        const flowRate   = (L * 75 + 8   + bn("flowRate", 22 * cm) + spike(25)) * P + this._wobBar() + kick();
        // blood pressure (§12.4): healthy 110/80, small rise with level
        const L15 = Math.pow(L, 1.5);
        const Am = this.amazon;
        const bpSys = (106 + 16 * L15 - AMAZON_BP[0] * Am + n("bpSys", 2.2 * cm) + spike(30)) * P;
        const bpDia = (76 + 8 * L15 - AMAZON_BP[1] * Am + n("bpDia", 2.2 * cm) + spike(20)) * P;
        // (bar 3 follows the same mean m = baseT as the trend lines, with its own noise)
        const throughputA = baseT + n("throughputA", trendAmp) + spike(50) * P + this._wobBar();

        const natural = [
            pressure, efficiency, throughputA, load,
            100 * P - latency / 1.8 + kick(),
            saturation, flowRate,
        ].map((v) => v + AMAZON_BAR_UP * Am * P);       // Amazzonia: bars rise
        const bars = natural.map((nat, i) => {
            const prog = this._barProg[i];
            let v = nat;
            if (prog > 0) {
                const w = prog * prog * (3 - 2 * prog);   // smoothstep
                const o = this._barOsc[i];
                o.p1 += 0.9 + Math.random() * 0.4;
                o.p2 += 2.1 + Math.random() * 0.6;
                const osc = (Math.sin(o.p1) * 0.6 + Math.sin(o.p2) * 0.3 + (Math.random() - 0.5) * 0.2)
                          * BAR_HOLD_AMP * (1 + C * BAR_HOLD_CHAOS);
                v = nat * (1 - w) + (this._barLast[i] + osc) * P * w;
            }
            return Math.max(0, Math.min(100, v));
        });
        this.lastBars = bars;

        return {
            level:       L,
            power:       P,
            chaos:       C,
            amazon:      Am,
            bagai:       this.bagai,
            peak:        this.peak,
            heartRate:   this._heartRate(L, P, spike),
            bpSys, bpDia,
            bars,
        };
    }
}
