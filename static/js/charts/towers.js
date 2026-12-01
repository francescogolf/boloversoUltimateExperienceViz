// Le due torri di Bologna, in scala reale (stessa scala verticale per entrambe).
//   Garisenda  48 m,   pendenza ~4 gradi verso SINISTRA, rossa,  a sinistra
//   Asinelli   97.2 m, pendenza ~1.3 gradi verso DESTRA, blu,    a destra
// Statiche: ridisegnate solo su resize / cambio power / chaos. In chaos (rampa morbida)
// ballano, si stirano, cambiano inclinazione e colore; all'uscita tornano alla posa esatta.
// Angoli in gradi, positivo = verso destra (Garisenda e' quindi negativa).

const G_H = 48,   G_ANGLE = -4,   G_COL = "#ff4757", G_HUE = 355;
const A_H = 97.2, A_ANGLE = 1.3,  A_COL = "#3742fa", A_HUE = 237;
const BASE_W = 8;          // metri, larghezza di base (circa uguale)
const TAPER = 0.82;        // larghezza in cima / base
const GROUND = "#2a3a72";
const LABEL = "#8fa3d6";
const TITLE_SPACE = 26;    // px kept free at the top for the box title (HTML overlay)
const CHAOS_RATE = 1.6;    // 1/s, rampa di ingresso/uscita
// Amazzonia (v0.99d): towers turn green.
// v0.99h: in Amazzonia they also sway very gently (max +-SWAY_MAX degrees) following
// the KPI changes: each tower leans with the deviation of "its" bars from their slow mean.
const G_GREEN = "#5dff7a", A_GREEN = "#0fa968";
const SWAY_MAX  = 5;       // gradi
const SWAY_EMA  = 4;       // s, slow mean of the bars
const SWAY_GAIN = 7;       // punti di deviazione per ~76% dello swing (tanh)
const SWAY_RATE = 1.4;     // 1/s, inseguimento morbido del target

function mixHex(a, b, t) {
    const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
    const ch = (s) => Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t);
    return "#" + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
}

export class TowersChart {
    constructor(container) {
        this.container = container;
        this.canvas = document.createElement("canvas");
        this.canvas.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;display:block";
        container.appendChild(this.canvas);
        this.ctx = this.canvas.getContext("2d");
        // test hooks
        this.angleG = G_ANGLE; this.angleA = A_ANGLE;
        this.scaleG = 1;       this.scaleA = 1;
        this.chaosAmt = 0;
        this.xG = 0; this.xA = 0;
        this._power = -1;
        this._amz = -1;
        this.colG = G_COL; this.colA = A_COL;     // test hooks: current colours
        this._dirty = true;
        this._last = 0;
        this.swayG = 0; this.swayA = 0;           // Amazzonia sway [deg] (test hooks)
        this._emaG = null; this._emaA = null;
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
        const w = this.width, h = this.height;
        // big labels (v0.99c): two lines under the ground, sized so that
        // "GARISENDA" (left-aligned) and "ASINELLI" (right-aligned) fit side by side
        this.fs = Math.max(12, Math.min(30, Math.round(Math.min(w / 11.5, h * 0.075))));
        this.groundY = h - (this.fs * 2.55 + 8);
        // common scale: Asinelli = 92% of the usable height (ground line to under the title)
        this.pxm = 0.92 * (this.groundY - TITLE_SPACE - 6) / A_H;
        // towers close together (as in Piazza di Porta Ravegnana)
        this.baseX_G = w * 0.40;
        this.baseX_A = w * 0.60;
        this.xG = this.baseX_G; this.xA = this.baseX_A;
        this._dirty = true;
    }

    resize() { this._setup(); }

    _tower(x, baseY, hM, angleDeg, sy, col, crenel) {
        const ctx = this.ctx, k = this.pxm;
        const hw = BASE_W * k / 2, tw = hw * TAPER, hh = hM * k;
        ctx.save();
        ctx.translate(x, baseY);
        ctx.rotate(angleDeg * Math.PI / 180);
        ctx.scale(1, sy);
        // body
        ctx.fillStyle = col;
        ctx.globalAlpha *= 0.9;
        ctx.beginPath();
        ctx.moveTo(-hw, 0); ctx.lineTo(hw, 0); ctx.lineTo(tw, -hh); ctx.lineTo(-tw, -hh);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha /= 0.9;
        // brick bands (darker horizontal lines every 6 m)
        ctx.strokeStyle = "rgba(0,0,0,0.35)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let m = 6; m < hM - 2; m += 6) {
            const y = -m * k, hwy = hw + (tw - hw) * (m / hM);
            ctx.moveTo(-hwy, y); ctx.lineTo(hwy, y);
        }
        ctx.stroke();
        // top: cornice + battlements
        const cw = tw * 1.25, ch = Math.max(2, 1.6 * k);
        ctx.fillStyle = col;
        ctx.fillRect(-cw, -hh - ch, cw * 2, ch);
        if (crenel) {
            const n = 5, bw = (cw * 2) / (n * 2 - 1), bh = Math.max(2, 1.8 * k);
            for (let i = 0; i < n; i++) ctx.fillRect(-cw + i * 2 * bw, -hh - ch - bh, bw, bh);
        }
        ctx.restore();
    }

    _label(x, y, name, info, align) {
        const ctx = this.ctx;
        ctx.fillStyle = LABEL;
        ctx.textAlign = align;
        ctx.font = "bold " + this.fs + "px monospace";
        ctx.fillText(name, x, y);
        ctx.fillText(info, x, y + this.fs * 1.25);
    }

    // Amazzonia sway: lean with the KPI changes (bars 1-3 -> Garisenda, 5-7 -> Asinelli)
    _sway(kpis, am, dt, t) {
        const bars = kpis && kpis.bars;
        let tG = 0, tA = 0;
        if (bars && bars.length >= 7) {
            const g = (bars[0] + bars[1] + bars[2]) / 3, a = (bars[4] + bars[5] + bars[6]) / 3;
            if (this._emaG === null) { this._emaG = g; this._emaA = a; }
            const k = dt > 0 ? 1 - Math.exp(-dt / SWAY_EMA) : 0;
            this._emaG += (g - this._emaG) * k;
            this._emaA += (a - this._emaA) * k;
            if (am > 0) {
                // KPI deviation + a slow breath so they never freeze
                tG = am * (0.8 * Math.tanh((g - this._emaG) / SWAY_GAIN) + 0.2 * Math.sin(t * 0.7));
                tA = am * (0.8 * Math.tanh((a - this._emaA) / SWAY_GAIN) + 0.2 * Math.sin(t * 0.55 + 2));
            }
        }
        const r = dt > 0 ? 1 - Math.exp(-SWAY_RATE * dt) : 0;
        const clamp = (x) => Math.max(-SWAY_MAX, Math.min(SWAY_MAX, x));
        this.swayG = clamp(this.swayG + (tG * SWAY_MAX - this.swayG) * r);
        this.swayA = clamp(this.swayA + (tA * SWAY_MAX - this.swayA) * r);
        if (am === 0 && Math.abs(this.swayG) < 0.01 && Math.abs(this.swayA) < 0.01) {
            this.swayG = 0; this.swayA = 0;          // exact rest pose
        }
    }

    update(kpis) {
        const P = Math.max(0, Math.min(1, (kpis && kpis.power) == null ? 1 : kpis.power));
        const target = ((kpis && kpis.chaos) || 0) > 0.5 ? 1 : 0;
        const now = performance.now();
        const dt = this._last ? Math.min(0.1, (now - this._last) / 1000) : 0;
        this._last = now;

        // smooth ramp; snap to exactly 0 / 1 so the rest pose is exact
        let a = this.chaosAmt;
        if (a !== target) {
            a += (target - a) * (1 - Math.exp(-CHAOS_RATE * dt));
            if (Math.abs(target - a) < 0.002) a = target;
        }
        this.chaosAmt = a;
        const pq = Math.round(P * 50);       // power quantised: redraw only on visible change
        const am = Math.max(0, Math.min(1, (kpis && kpis.amazon) || 0));
        const aq = Math.round(am * 50);      // Amazzonia quantised, same idea
        this._sway(kpis, am, dt, now / 1000);
        const swaying = this.swayG !== 0 || this.swayA !== 0;
        if (a === 0 && !swaying && !this._dirty && pq === this._power && aq === this._amz) {
            if (this.angleG !== G_ANGLE) this._dirty = true; else return;
        }
        this._power = pq;
        this._amz = aq;
        this._dirty = false;

        const t = now / 1000;
        let aG = G_ANGLE + this.swayG, aA = A_ANGLE + this.swayA, sG = 1, sA = 1, dxG = 0, dxA = 0;
        let colG = aq ? mixHex(G_COL, G_GREEN, aq / 50) : G_COL;
        let colA = aq ? mixHex(A_COL, A_GREEN, aq / 50) : A_COL;
        if (a > 0) {
            aG = G_ANGLE + a * (9 * Math.sin(t * 2.3) + 5 * Math.sin(t * 5.1 + 1));
            aA = A_ANGLE + a * (8 * Math.sin(t * 1.9 + 2) + 4 * Math.sin(t * 4.3));
            sG = 1 + a * (0.35 * Math.sin(t * 3.1) + 0.15 * Math.sin(t * 7.3));
            sA = 1 + a * (0.22 * Math.sin(t * 2.7 + 1) + 0.10 * Math.sin(t * 6.1));
            dxG = a * this.width * 0.04 * Math.sin(t * 4.1);
            dxA = a * this.width * 0.04 * Math.sin(t * 3.7 + 2);
            const rot = (t * 90) % 360;
            colG = "hsl(" + ((G_HUE + a * rot) % 360) + "," + (70 + 25 * a) + "%,58%)";
            colA = "hsl(" + ((A_HUE + a * (rot + 120)) % 360) + "," + (70 + 25 * a) + "%,60%)";
        }
        this.colG = colG; this.colA = colA;
        this.angleG = aG; this.angleA = aA; this.scaleG = sG; this.scaleA = sA;
        this.xG = this.baseX_G + dxG; this.xA = this.baseX_A + dxA;

        const ctx = this.ctx, w = this.width, h = this.height;
        ctx.globalAlpha = 1;
        ctx.clearRect(0, 0, w, h);
        ctx.globalAlpha = 0.28 + 0.72 * P;
        // ground
        ctx.strokeStyle = GROUND;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(w * 0.03, this.groundY); ctx.lineTo(w * 0.97, this.groundY); ctx.stroke();
        this._tower(this.xG, this.groundY, G_H, aG, sG, colG, true);
        this._tower(this.xA, this.groundY, A_H, aA, sA, colA, true);
        // labels (fixed pose values, they do not dance): left one under Garisenda,
        // right one under Asinelli, aligned to the box edges so they never overlap
        ctx.textBaseline = "alphabetic";
        const ly = this.groundY + 4 + this.fs;
        const m = Math.max(4, w * 0.03);
        this._label(m, ly, "GARISENDA", "4°", "left");
        this._label(w - m, ly, "ASINELLI", "1,3°", "right");
        ctx.globalAlpha = 1;
    }
}
