// ECG sweep — Canvas-based for authentic CRT phosphor-decay look.
// heartRate from engine controls PQRST frequency; cursor sweeps L→R.
// At peak ("reached 100") each R-peak emits red/blue hearts on a separate layer.

const WAVE_MAX = 1.0, WAVE_MIN = -0.18;   // extremes of _wave()
const ECG_TITLE_SPACE = 24;               // px kept free at the top for the box title

export class ECGChart {
    constructor(container) {
        this.container = container;
        this.canvas = document.createElement("canvas");
        this.canvas.style.width = "100%";
        this.canvas.style.height = "100%";
        container.appendChild(this.canvas);
        this.ctx = this.canvas.getContext("2d");

        // hearts layer (cleared every frame, on top of the phosphor trace)
        this.layer = document.createElement("canvas");
        this.layer.style.cssText =
            "position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none";
        container.appendChild(this.layer);
        this.lctx = this.layer.getContext("2d");
        this.hearts = [];
        this.lastBeat = 0;
        this.heartCount = 0;

        this.cursorX = 0;
        this.ecgPhase = 0;
        this.prevY = null;
        this.heartRate = 72;
        this.width = 0;
        this.height = 0;

        this._setup();
    }

    /* ---- sizing ---- */
    _setup() {
        const r = this.container.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        this.width = r.width;
        this.height = r.height;
        this.canvas.width = this.width * dpr;
        this.canvas.height = this.height * dpr;
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.layer.width = this.width * dpr;
        this.layer.height = this.height * dpr;
        this.lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.ctx.fillStyle = "#000";
        this.ctx.fillRect(0, 0, this.width, this.height);
        this.cursorX = 0;
        this.prevY = null;
    }

    /* ---- vertical placement (v0.99c) ----
     * The PQRST trace spans WAVE_MIN..WAVE_MAX (S dip .. R peak). The whole
     * trace is centred in the area below the title: its midpoint sits exactly
     * at the centre of that area, so the baseline is lower than the middle. */
    _geom() {
        const top = ECG_TITLE_SPACE, avail = Math.max(1, this.height - top);
        const amp = avail * 0.62 / (WAVE_MAX - WAVE_MIN);
        const mid = top + avail / 2;
        return { cy: mid + amp * (WAVE_MAX + WAVE_MIN) / 2, amp: amp, mid: mid };
    }

    /* ---- PQRST waveform (phase 0…1) ---- */
    _wave(phase) {
        const p = ((phase % 1) + 1) % 1;
        if (p < 0.06) return 0;
        if (p < 0.10) return 0.12 * Math.sin(((p - 0.06) / 0.04) * Math.PI);
        if (p < 0.15) return 0;
        if (p < 0.17) return -0.08;
        if (p < 0.20) {
            const t = (p - 0.17) / 0.03;
            return -0.08 + 1.08 * Math.sin(t * Math.PI * 0.5);
        }
        if (p < 0.23) {
            const t = (p - 0.20) / 0.03;
            return Math.cos(t * Math.PI * 0.5) * (1 - t) + -0.18 * t;
        }
        if (p < 0.28) return -0.18 * (1 - (p - 0.23) / 0.05);
        if (p < 0.40) return 0;
        if (p < 0.52) return 0.20 * Math.sin(((p - 0.40) / 0.12) * Math.PI);
        return 0;
    }

    /* ---- per-frame update ---- */
    update(kpis) {
        this.heartRate = kpis.heartRate;
        this._chaos = kpis.chaos || 0;
        const ctx = this.ctx;

        // instant blackout when power is off
        if ((kpis.power ?? 1) < 0.5) {
            ctx.fillStyle = "#000";
            ctx.fillRect(0, 0, this.width, this.height);
            this.prevY = null;
            this.hearts = [];
            this.lctx.clearRect(0, 0, this.width, this.height);
            return;
        }
        var peak = kpis.peak || 0;

        const step = 3; // pixels per frame

        // phosphor fade
        ctx.fillStyle = "rgba(0,0,0,0.04)";
        ctx.fillRect(0, 0, this.width, this.height);

        for (let i = 0; i < step; i++) {
            this.cursorX = (this.cursorX + 1) % this.width;

            // erase gap ahead of cursor
            ctx.fillStyle = "#000";
            ctx.fillRect(this.cursorX + 1, 0, 18, this.height);

            // advance ECG phase (heartRate drives frequency)
            this.ecgPhase += (this.heartRate / 72) * (3.5 / this.width);

            const val = this._wave(this.ecgPhase);
            const g = this._geom();
            const cy = g.cy, amp = g.amp;
            const y = cy - val * amp;

            // line segment
            if (this.prevY !== null) {
                var chaosOn = (this._chaos || 0) > 0.5;
                var col = chaosOn
                    ? "hsl(" + ((Date.now() / 15) % 360) + ",80%,60%)"
                    : "#ff7070";
                ctx.beginPath();
                ctx.moveTo(this.cursorX - 1, this.prevY);
                ctx.lineTo(this.cursorX, y);
                ctx.strokeStyle = col;
                ctx.lineWidth = 2.5;
                ctx.shadowColor = col;
                ctx.shadowBlur = 12;
                ctx.stroke();
                ctx.shadowBlur = 0;
            }


            this.prevY = y;

            // each R-peak emits hearts while at 100
            var beat = Math.floor(this.ecgPhase - 0.19);
            if (beat !== this.lastBeat) {
                this.lastBeat = beat;
                if (peak > 0.3) {
                    var nb = 2 + Math.floor(Math.random() * 3);
                    for (var h = 0; h < nb; h++) {
                        this._spawnHeart(this.cursorX, cy - amp, peak, true);
                    }
                }
            }
        }

        // ambient hearts rising from the bottom
        if (peak > 0.3 && Math.random() < 0.12 * peak) {
            this._spawnHeart(Math.random() * this.width, this.height + 10, peak, false);
        }

        this._drawHearts();
    }

    /* ---- hearts (shown when the KPI reaches 100) ---- */
    _spawnHeart(x, y, peak, burst) {
        if (this.hearts.length > 90) return;
        var red = (this.heartCount++ % 2) === 0;
        this.hearts.push({
            x: x,
            y: burst ? y + Math.random() * this.height * 0.35 : y,
            vx: burst ? (Math.random() - 0.5) * 1.8 : (Math.random() - 0.5) * 0.4,
            vy: burst ? -0.25 - Math.random() * 0.6 : -0.6 - Math.random() * 0.6,
            s: (burst ? 12 : 9) + Math.random() * 14,
            born: Date.now(),
            life: 2200 + Math.random() * 1600,
            wob: Math.random() * 6.28,
            col: red ? "#ff4757" : "#4d6bff",
        });
    }

    _heartPath(c, s) {
        c.beginPath();
        c.moveTo(0, -0.25 * s);
        c.bezierCurveTo(0, -0.55 * s, -0.5 * s, -0.55 * s, -0.5 * s, -0.2 * s);
        c.bezierCurveTo(-0.5 * s, 0.1 * s, -0.15 * s, 0.3 * s, 0, 0.5 * s);
        c.bezierCurveTo(0.15 * s, 0.3 * s, 0.5 * s, 0.1 * s, 0.5 * s, -0.2 * s);
        c.bezierCurveTo(0.5 * s, -0.55 * s, 0, -0.55 * s, 0, -0.25 * s);
        c.closePath();
    }

    _drawHearts() {
        var c = this.lctx;
        c.clearRect(0, 0, this.width, this.height);
        if (!this.hearts.length) return;
        var now = Date.now();
        var alive = [];
        for (var i = 0; i < this.hearts.length; i++) {
            var p = this.hearts[i];
            var age = (now - p.born) / p.life;
            if (age >= 1) continue;
            p.x += p.vx + Math.sin(p.wob + age * 9) * 0.35;
            p.y += p.vy;
            p.vx *= 0.985;
            var scale = 0.6 + Math.min(age * 4, 1) * 0.4 + age * 0.3;
            var alpha = Math.min(age * 6, 1) * (1 - age);
            c.save();
            c.translate(p.x, p.y);
            c.rotate(Math.sin(p.wob + age * 6) * 0.25);
            c.globalAlpha = alpha;
            c.fillStyle = p.col;
            c.shadowColor = p.col;
            c.shadowBlur = 14;
            this._heartPath(c, p.s * scale);
            c.fill();
            c.restore();
            alive.push(p);
        }
        this.hearts = alive;
    }

    resize() {
        this._setup();
    }
}
