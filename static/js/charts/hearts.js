// Hearts overlay (v0.99e) — one transparent canvas over the WHOLE bottom row
// (towers, brain, KPI bars, ECG). Active only when the main KPI reaches 100
// (kpis.peak): red/blue hearts rise over every panel, and at each ECG R-peak
// (beat()) a small burst pops up in each of the four panels.
// Before v0.99e the hearts lived inside the ECG only, and were smaller.

const BOX_IDS = ["towers-container", "brain-container", "bars-container", "ecg-container"];
const MAX_HEARTS = 120;
const RED = "#ff4757", BLUE = "#4d6bff";
// sizes in px (base, + random range); v0.99c was 12+14 (burst) / 9+14 (ambient)
const BURST_SIZE = [28, 26];
const AMBIENT_SIZE = [22, 24];
const AMBIENT_RATE = 9;          // hearts/s over the whole row at full peak

export class HeartsLayer {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas.getContext("2d");
        this.hearts = [];
        this.spawned = 0;        // test hook: hearts created so far
        this.boxes = [];         // [{x, w}] of the four panels, layer coordinates
        this._pending = 0;       // beats received since the last update
        this._last = 0;
        this.resize();
    }

    resize() {
        const r = this.canvas.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.width = Math.max(1, r.width);
        this.height = Math.max(1, r.height);
        this.canvas.width = Math.round(this.width * dpr);
        this.canvas.height = Math.round(this.height * dpr);
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.boxes = BOX_IDS.map((id) => {
            const el = document.getElementById(id);
            if (!el) return { x: 0, w: this.width };
            const b = el.getBoundingClientRect();
            return { x: b.left - r.left, w: b.width };
        });
    }

    // ECG R-peak
    beat() { this._pending++; }

    update(kpis) {
        const now = performance.now();
        const dt = this._last ? Math.min(0.1, (now - this._last) / 1000) : 0;
        this._last = now;
        const peak = (kpis && kpis.peak) || 0;
        const on = peak > 0.3 && ((kpis && kpis.power) ?? 1) > 0.5;
        if (on) {
            if (this._pending > 0) {
                for (const b of this.boxes) {
                    const n = 1 + Math.floor(Math.random() * 2);
                    for (let i = 0; i < n; i++) {
                        this._spawn(b.x + b.w * (0.1 + Math.random() * 0.8),
                                    this.height * (0.35 + Math.random() * 0.5), true);
                    }
                }
            }
            if (Math.random() < AMBIENT_RATE * peak * dt) {
                this._spawn(Math.random() * this.width, this.height + 20, false);
            }
        }
        this._pending = 0;
        this._draw(now);
    }

    _spawn(x, y, burst) {
        if (this.hearts.length >= MAX_HEARTS) return;
        const sz = burst ? BURST_SIZE : AMBIENT_SIZE;
        this.hearts.push({
            x: x, y: y,
            vx: burst ? (Math.random() - 0.5) * 1.8 : (Math.random() - 0.5) * 0.4,
            vy: burst ? -0.4 - Math.random() * 0.7 : -0.7 - Math.random() * 0.7,
            s: sz[0] + Math.random() * sz[1],
            born: performance.now(),
            life: 2400 + Math.random() * 1600,
            wob: Math.random() * 6.28,
            col: (this.spawned++ % 2) === 0 ? RED : BLUE,
        });
    }

    _path(c, s) {
        c.beginPath();
        c.moveTo(0, -0.25 * s);
        c.bezierCurveTo(0, -0.55 * s, -0.5 * s, -0.55 * s, -0.5 * s, -0.2 * s);
        c.bezierCurveTo(-0.5 * s, 0.1 * s, -0.15 * s, 0.3 * s, 0, 0.5 * s);
        c.bezierCurveTo(0.15 * s, 0.3 * s, 0.5 * s, 0.1 * s, 0.5 * s, -0.2 * s);
        c.bezierCurveTo(0.5 * s, -0.55 * s, 0, -0.55 * s, 0, -0.25 * s);
        c.closePath();
    }

    _draw(now) {
        const c = this.ctx;
        if (!this.hearts.length) {
            if (this._dirty) { c.clearRect(0, 0, this.width, this.height); this._dirty = false; }
            return;
        }
        this._dirty = true;
        c.clearRect(0, 0, this.width, this.height);
        const alive = [];
        for (const p of this.hearts) {
            const age = (now - p.born) / p.life;
            if (age >= 1) continue;
            p.x += p.vx + Math.sin(p.wob + age * 9) * 0.35;
            p.y += p.vy;
            p.vx *= 0.985;
            const scale = 0.6 + Math.min(age * 4, 1) * 0.4 + age * 0.3;
            c.save();
            c.translate(p.x, p.y);
            c.rotate(Math.sin(p.wob + age * 6) * 0.25);
            c.globalAlpha = Math.min(age * 6, 1) * (1 - age);
            c.fillStyle = p.col;
            c.shadowColor = p.col;
            c.shadowBlur = 14;
            this._path(c, p.s * scale);
            c.fill();
            c.restore();
            alive.push(p);
        }
        this.hearts = alive;
    }
}
