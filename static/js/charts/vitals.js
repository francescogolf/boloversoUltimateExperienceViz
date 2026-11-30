// Vital-sign tiles (DOM text, written only when the text changes):
//   HeartRateTile  big red number + "bpm" + a dot blinking at the beat frequency
//   PressureTile   big blue "SIS/DIA" + "mmHg"
// Values are refreshed slowly (HR >= 1.5 s, pressure >= 2 s) so they stay readable.
// Amazzonia (v0.99g): red -> light green, blue -> deep green (same greens as the trend),
// blended with kpis.amazon.

const RED = "#ff3b4a", BLUE = "#4d7dff";
const GREEN_LIGHT = "#5dff7a", GREEN_DEEP = "#0fa968";

export function mixHex(a, b, t) {
    const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
    const ch = (s) => Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t);
    return "#" + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
}
const HR_EVERY_MS = 1500;
const BP_EVERY_MS = 2000;

class Tile {
    constructor(container, color, green, unit) {
        this.container = container;
        this.base = color;
        this.green = green;
        this.color = color;           // current colour (test hook)
        this._am = 0;
        const root = document.createElement("div");
        root.style.cssText = "position:absolute;inset:0;display:flex;flex-direction:column;" +
            "align-items:center;justify-content:center;font-family:monospace;font-weight:bold;" +
            "user-select:none;pointer-events:none;line-height:1";
        this.num = document.createElement("div");
        this.num.className = "tile-num";
        this.num.style.cssText = "white-space:nowrap";
        this.unit = document.createElement("div");
        this.unit.textContent = unit;
        this.unit.style.cssText = "opacity:0.75;letter-spacing:2px;margin-top:4px";
        root.appendChild(this.num);
        root.appendChild(this.unit);
        container.appendChild(root);
        this.root = root;
        this.text = "";
        this._dim = -1;
        this._paint(color);
    }

    _paint(c) {
        this.color = c;
        this.num.style.color = c;
        this.num.style.textShadow = "0 0 14px " + c + "66";
        this.unit.style.color = c;
    }

    // Amazzonia blend, quantised so the DOM is touched only on real changes
    _setAmazon(am) {
        const q = Math.round(Math.max(0, Math.min(1, am || 0)) * 40);
        if (q === this._am) return false;
        this._am = q;
        this._paint(mixHex(this.base, this.green, q / 40));
        return true;
    }

    _set(text) {
        if (text !== this.text) { this.text = text; this.num.textContent = text; }
    }

    _setDim(P) {
        const q = Math.round(P * 50);
        if (q !== this._dim) { this._dim = q; this.root.style.opacity = String(0.28 + 0.72 * q / 50); }
    }

    _fonts(numPx) {
        this.num.style.fontSize = Math.round(numPx) + "px";
        this.unit.style.fontSize = Math.max(11, Math.round(numPx * 0.26)) + "px";
    }
}

export class HeartRateTile extends Tile {
    constructor(container) {
        super(container, RED, GREEN_LIGHT, "bpm");
        this.dot = document.createElement("div");
        this.dot.style.cssText = "position:absolute;top:10px;right:12px;width:12px;height:12px;" +
            "border-radius:50%;opacity:0.15";
        this._paintDot();
        container.appendChild(this.dot);
        this._lastAt = -1e9;
        this._bpm = 70;
        this._beatAt = 0;
        this._dotOn = false;
        this.resize();
    }

    _paintDot() {
        this.dot.style.background = this.color;
        this.dot.style.boxShadow = "0 0 10px " + this.color;
    }

    resize() {
        const r = this.container.getBoundingClientRect();
        this._fonts(Math.max(16, Math.min(r.height * 0.52, r.width * 0.42)));
    }

    update(kpis) {
        const P = (kpis && kpis.power) == null ? 1 : kpis.power;
        const now = performance.now();
        this._setDim(P);
        if (this._setAmazon(kpis && kpis.amazon)) this._paintDot();
        if (P < 0.5) {
            this._set("--");
            this._lastAt = -1e9;               // refresh at once when power returns
            if (this._dotOn) { this._dotOn = false; this.dot.style.opacity = "0.15"; }
            return;
        }
        const hr = +(kpis && kpis.heartRate);
        if (hr > 0 && now - this._lastAt >= HR_EVERY_MS) {
            this._lastAt = now;
            this._bpm = hr;
            this._set(String(Math.round(hr)));
        }
        // blink: lit for ~110 ms at the start of every beat
        if (now - this._beatAt >= 60000 / Math.max(30, this._bpm)) this._beatAt = now;
        const on = now - this._beatAt < 110;
        if (on !== this._dotOn) { this._dotOn = on; this.dot.style.opacity = on ? "1" : "0.15"; }
    }
}

export class PressureTile extends Tile {
    constructor(container) {
        super(container, BLUE, GREEN_DEEP, "mmHg");
        this._lastAt = -1e9;
        this.resize();
    }

    resize() {
        const r = this.container.getBoundingClientRect();
        this._fonts(Math.max(14, Math.min(r.height * 0.40, r.width * 0.19)));
    }

    update(kpis) {
        const P = (kpis && kpis.power) == null ? 1 : kpis.power;
        const now = performance.now();
        this._setDim(P);
        this._setAmazon(kpis && kpis.amazon);
        if (P < 0.5) {
            this._set("--/--");
            this._lastAt = -1e9;
            return;
        }
        if (now - this._lastAt < BP_EVERY_MS) return;
        this._lastAt = now;
        let sys = kpis && kpis.bpSys, dia = kpis && kpis.bpDia;
        if (!(sys > 0) || !(dia > 0)) {                    // engine without bpSys/bpDia: healthy fallback
            sys = 110 + (Math.random() - 0.5) * 4;
            dia = 80 + (Math.random() - 0.5) * 4;
        }
        this._set(Math.round(sys) + "/" + Math.round(dia));
    }
}
