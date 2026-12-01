// Amazzonia aurora (v0.99h): psychedelic smoke / northern-lights curtains that rise
// from the bottom edge and fall from the top edge of the stage.
//   - wavy curtains (3 per edge) filled with a gradient that fades away from the edge
//   - soft smoke puffs born on the edge, drifting inwards while they grow and fade
//   - hues drift through green -> teal -> violet (psychedelic, but Amazzonia-green dominant)
// Full-screen fixed canvas, mix-blend-mode: screen (only brightens what is below),
// rendered at 1/SCALE resolution and upscaled by the browser (soft for free, cheap).
// Intensity = kpis.amazon; when it is 0 the canvas is hidden and nothing is drawn.
// Chaos (v0.99h): a second, crazier aurora driven by kpis.chaos — full rainbow hues
// spinning fast, jagged curtains broken into flickering segments with gaps, fast
// colour-jumping puffs and sudden full-width flashes from the edges.

const SCALE = 4;              // render at 1/4 of the viewport resolution
const PUFFS_PER_EDGE = 22;
const REACH = 0.28;           // Amazzonia curtains reach up to this fraction of the height
// Amazzonia opacity (v0.99h-2: more transparent, less covering)
const AM_CURTAIN_A = 0.15;     // curtain alpha at the edge (was 0.30)
const AM_PUFF_A    = 0.10;     // smoke puff alpha at its peak (was 0.22)
const TAU = Math.PI * 2;

export class AuroraLayer {
    constructor() {
        this.canvas = document.createElement("canvas");
        this.canvas.setAttribute("data-testid", "aurora");
        this.canvas.style.cssText = "position:fixed;left:0;top:0;width:100%;height:100%;display:none;" +
            "pointer-events:none;z-index:990;mix-blend-mode:screen";
        document.body.appendChild(this.canvas);
        this.ctx = this.canvas.getContext("2d");
        this.visible = false;       // test hook
        this.intensity = 0;         // test hook
        this.frames = 0;            // frames drawn (test hook)
        this.puffs = [];
        this.cpuffs = [];           // chaos puffs
        this._flash = null;         // chaos flash {top, until, hue}
        this.chaosIntensity = 0;    // test hook
        this._last = 0;
        this.resize();
    }

    resize() {
        this.w = Math.max(8, Math.round(window.innerWidth / SCALE));
        this.h = Math.max(8, Math.round(window.innerHeight / SCALE));
        this.canvas.width = this.w;
        this.canvas.height = this.h;
        this.puffs = [];
        this.cpuffs = [];
    }

    _spawn(fromTop, scatter) {
        const h = this.h;
        const life = 5 + Math.random() * 5;                 // s
        return {
            top: fromTop,
            x: Math.random() * this.w,
            y: fromTop ? 0 : h,
            vx: (Math.random() - 0.5) * this.w * 0.02,
            vy: (fromTop ? 1 : -1) * h * (0.035 + Math.random() * 0.05),
            r0: h * (0.05 + Math.random() * 0.06),
            age: scatter ? Math.random() * life : 0,
            life: life,
            hue: Math.random() * 1000,
        };
    }

    // green-dominant psychedelic hue cycle
    _hue(t, k) {
        const x = Math.sin(t * 0.23 + k * 1.9) * 0.6 + Math.sin(t * 0.61 + k * 0.7) * 0.4;   // -1..1
        return x < 0 ? 140 + x * 30 : 140 + x * 140;        // 110 .. 280 (green -> teal -> violet)
    }

    update(kpis) {
        const am = Math.max(0, Math.min(1, (kpis && kpis.amazon) || 0));
        const P = Math.max(0, Math.min(1, (kpis && kpis.power) == null ? 1 : kpis.power));
        const pw = 0.35 + 0.65 * P;
        const I = am * pw;
        const Ic = Math.max(0, Math.min(1, (kpis && kpis.chaos) || 0)) * pw;
        this.intensity = I;
        this.chaosIntensity = Ic;
        const now = performance.now();
        const dt = this._last ? Math.min(0.1, (now - this._last) / 1000) : 0;
        this._last = now;
        if (I < 0.002 && Ic < 0.002) {
            if (this.visible) {
                this.visible = false;
                this.canvas.style.display = "none";
                this.ctx.clearRect(0, 0, this.w, this.h);
                this.puffs = [];
                this.cpuffs = [];
            }
            return;
        }
        if (!this.visible) {
            this.visible = true;
            this.canvas.style.display = "block";
        }
        const c = this.ctx, w = this.w, h = this.h, t = now / 1000;
        c.globalCompositeOperation = "source-over";
        c.clearRect(0, 0, w, h);
        c.globalCompositeOperation = "lighter";
        if (Ic >= 0.002) this._chaos(c, Ic, t, dt);
        if (I >= 0.002) this._amazon(c, I, t, dt);
        c.globalCompositeOperation = "source-over";
        this.frames++;
    }

    _amazon(c, I, t, dt) {
        const w = this.w, h = this.h;
        // ---- curtains ----
        for (let e = 0; e < 2; e++) {
            const top = e === 1;
            for (let k = 0; k < 3; k++) {
                const kk = k + e * 3;
                const hue = this._hue(t, kk);
                const reach = h * REACH * (0.55 + 0.45 * Math.sin(t * 0.17 + kk));
                const edge = top ? 0 : h;
                const g = c.createLinearGradient(0, edge, 0, top ? reach : h - reach);
                const a = AM_CURTAIN_A * I;
                g.addColorStop(0, "hsla(" + hue + ",95%,55%," + a + ")");
                g.addColorStop(0.5, "hsla(" + ((hue + 40) % 360) + ",90%,50%," + (a * 0.45) + ")");
                g.addColorStop(1, "hsla(" + ((hue + 80) % 360) + ",90%,45%,0)");
                c.fillStyle = g;
                c.beginPath();
                c.moveTo(0, edge);
                const f1 = 0.012 + 0.004 * k, f2 = 0.031 + 0.006 * k;
                const s1 = 0.5 + 0.17 * kk, s2 = 0.9 + 0.11 * kk;
                for (let x = 0; x <= w; x += 3) {
                    const wave = 0.55 + 0.25 * Math.sin(x * f1 + t * s1 + kk)
                                      + 0.20 * Math.sin(x * f2 - t * s2 + kk * 2.1);
                    const y = reach * wave;
                    c.lineTo(x, top ? y : h - y);
                }
                c.lineTo(w, edge);
                c.closePath();
                c.fill();
            }
        }

        // ---- smoke puffs ----
        const puffs = this.puffs;
        while (puffs.length < PUFFS_PER_EDGE * 2) puffs.push(this._spawn(puffs.length % 2 === 1, true));
        for (let i = 0; i < puffs.length; i++) {
            let p = puffs[i];
            p.age += dt;
            if (p.age >= p.life) { p = puffs[i] = this._spawn(p.top, false); }
            p.x += p.vx * dt + Math.sin(t * 0.8 + p.hue) * 0.15;
            p.y += p.vy * dt;
            const u = p.age / p.life;                         // 0..1
            const r = p.r0 * (1 + 2.2 * u);
            const a = AM_PUFF_A * I * Math.sin(Math.PI * u);  // fade in, fade out
            if (a < 0.003) continue;
            const hue = this._hue(t, p.hue);
            const g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
            g.addColorStop(0, "hsla(" + hue + ",100%,60%," + a + ")");
            g.addColorStop(1, "hsla(" + ((hue + 60) % 360) + ",100%,50%,0)");
            c.fillStyle = g;
            c.beginPath(); c.arc(p.x, p.y, r, 0, TAU); c.fill();
        }
    }

    // ---- chaos: discontinuous, crazy, rainbow ----
    _chaos(c, I, t, dt) {
        const w = this.w, h = this.h;
        const spin = (t * 140) % 360;                          // fast rainbow rotation
        const seed = Math.floor(t * 7);                         // segment pattern changes ~7x/s
        const hash = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
        const SEG = 6;                                          // px (low-res) per segment
        for (let e = 0; e < 2; e++) {
            const top = e === 1;
            for (let k = 0; k < 4; k++) {
                const kk = k + e * 4;
                const reach = h * (0.18 + 0.28 * hash(seed + kk, 3.3));
                for (let x = 0, si = 0; x < w; x += SEG, si++) {
                    const r = hash(seed * 13 + kk, si);
                    if (r < 0.28) continue;                     // gaps: broken curtain
                    const wave = 0.4 + 0.35 * Math.sin(x * 0.05 + t * (3 + kk)) + 0.25 * hash(si, seed + kk * 7);
                    const y = reach * wave;
                    const hue = (spin + si * 9 + kk * 47 + r * 120) % 360;
                    const a = I * (0.18 + 0.30 * r) * (0.6 + 0.4 * Math.sin(t * 23 + si + kk));   // strobing
                    const edge = top ? 0 : h, end = top ? y : h - y;
                    const g = c.createLinearGradient(0, edge, 0, end);
                    g.addColorStop(0, "hsla(" + hue + ",100%,58%," + a + ")");
                    g.addColorStop(1, "hsla(" + ((hue + 120) % 360) + ",100%,50%,0)");
                    c.fillStyle = g;
                    c.fillRect(x, top ? 0 : h - y, SEG - 1, y);
                }
            }
        }
        // puffs: faster, bigger hue jumps
        const puffs = this.cpuffs;
        while (puffs.length < 30) puffs.push(this._spawn(puffs.length % 2 === 1, true));
        for (let i = 0; i < puffs.length; i++) {
            let p = puffs[i];
            p.age += dt * 2.2;
            if (p.age >= p.life) { p = puffs[i] = this._spawn(p.top, false); }
            p.x += (p.vx * 3 + Math.sin(t * 5 + p.hue) * w * 0.05) * dt;
            p.y += p.vy * 2.2 * dt;
            const u = p.age / p.life;
            const r = p.r0 * (0.8 + 1.8 * u);
            const a = 0.28 * I * Math.sin(Math.PI * u) * (Math.random() < 0.15 ? 0.2 : 1);   // flicker
            if (a < 0.003) continue;
            const hue = (spin * 2 + p.hue * 57) % 360;
            const g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
            g.addColorStop(0, "hsla(" + hue + ",100%,62%," + a + ")");
            g.addColorStop(1, "hsla(" + ((hue + 180) % 360) + ",100%,50%,0)");
            c.fillStyle = g;
            c.beginPath(); c.arc(p.x, p.y, r, 0, TAU); c.fill();
        }
        // sudden flashes from an edge
        const now = t * 1000;
        if (!this._flash && Math.random() < dt * 0.9) {
            this._flash = { top: Math.random() < 0.5, until: now + 90 + Math.random() * 160, hue: Math.random() * 360 };
        }
        if (this._flash) {
            const f = this._flash;
            const fh = h * 0.45;
            const g = c.createLinearGradient(0, f.top ? 0 : h, 0, f.top ? fh : h - fh);
            g.addColorStop(0, "hsla(" + f.hue + ",100%,60%," + (0.45 * I) + ")");
            g.addColorStop(1, "hsla(" + ((f.hue + 90) % 360) + ",100%,50%,0)");
            c.fillStyle = g;
            c.fillRect(0, f.top ? 0 : h - fh, w, fh);
            if (now > f.until) this._flash = null;
        }
    }
}
