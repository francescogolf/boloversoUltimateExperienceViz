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
const CHAOS_RATE = 1.6;    // 1/s, rampa di ingresso/uscita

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
        this._dirty = true;
        this._last = 0;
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
        this.groundY = h * 0.80;
        // common scale: Asinelli = 85% of the usable height (ground line to top margin)
        this.pxm = 0.85 * (this.groundY - h * 0.04) / A_H;
        this.baseX_G = w * 0.30;
        this.baseX_A = w * 0.68;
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
        ctx.font = this.fs + "px monospace";
        ctx.fillText(info, x, y + this.fs * 1.3);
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
        if (a === 0 && !this._dirty && pq === this._power) {
            if (this.angleG !== G_ANGLE) this._dirty = true; else return;
        }
        this._power = pq;
        this._dirty = false;

        const t = now / 1000;
        let aG = G_ANGLE, aA = A_ANGLE, sG = 1, sA = 1, dxG = 0, dxA = 0, colG = G_COL, colA = A_COL;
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
        this.angleG = aG; this.angleA = aA; this.scaleG = sG; this.scaleA = sA;
        this.xG = this.baseX_G + dxG; this.xA = this.baseX_A + dxA;

        const ctx = this.ctx, w = this.width, h = this.height;
        ctx.globalAlpha = 1;
        ctx.clearRect(0, 0, w, h);
        ctx.globalAlpha = 0.28 + 0.72 * P;
        // ground
        ctx.strokeStyle = GROUND;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(w * 0.04, this.groundY); ctx.lineTo(w * 0.96, this.groundY); ctx.stroke();
        this._tower(this.xG, this.groundY, G_H, aG, sG, colG, true);
        this._tower(this.xA, this.groundY, A_H, aA, sA, colA, true);
        // labels (fixed pose values, they do not dance)
        this.fs = Math.max(10, Math.min(15, Math.round(h * 0.034)));
        const ly = this.groundY + this.fs * 2.0;
        this._label(this.baseX_G, ly, "GARISENDA", "48 m · 4°", "center");
        this._label(this.baseX_A, ly, "ASINELLI", "97 m · 1,3°", "center");
        ctx.globalAlpha = 1;
    }
}
