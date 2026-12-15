// GlitchFX — "GLITCH" event (v0.99n): a brief digital disturbance over whatever is
// on stage (dashboard, BAGAI eye, video, image, INTERVALLO), for `duration` ms.
// See GENIE/05-show.md §24.
//
// Two parts, both only while active:
//  - a full-screen canvas (#glitch-layer, z-index 1145: above images and the
//    INTERVALLO screen, below the black veil) drawn at 1/2 resolution: displaced
//    cyan/magenta/white slices, a band of TV snow, scanlines, colour blocks and,
//    rarely, a near-black drop-out frame;
//  - CSS transform/filter on the stage layers: horizontal jumps and skew,
//    hue-rotate / contrast / saturation spikes, an occasional inverted frame.
// The disturbance comes in bursts (hit frames / calm frames), stronger in the
// middle of the effect. A timer ends it on time even if frames are dropped; on end
// every style it touched is restored. The dashboard is left alone while a
// BLACKOUT is running (OutageFX drives the same properties).
// Two strengths (v0.99o): STRONG (default) as above; SOFT = fewer and lighter
// disturbed frames, small jumps, mild colour shifts, thin translucent slices,
// a faint snow band, no drop-out / inverted frames, no colour blocks.

export const GLITCH_DEFAULT_MS = 1500;

function rnd(a, b) { return a + Math.random() * (b - a); }

export class GlitchFX {
    constructor(opts) {
        opts = opts || {};
        this.targets = (opts.targets || []).filter(Boolean);   // elements jolted with CSS
        this.dashboard = opts.dashboard || null;                // skipped while outage.active
        this.outage = opts.outage || null;
        this.active = false;
        this.frames = 0;          // frames drawn (test hook)
        this.hits = 0;            // disturbed frames (test hook)
        this.duration = 0;        // ms of the running effect (test hook)
        this.soft = false;        // SOFT strength (test hook)
        this._t0 = 0;
        this._timer = null;
        this._cv = null;
        this._ctx = null;
        this._noise = null;
        this._w = 0; this._h = 0;
        this._styled = [];
    }

    _ensure() {
        if (this._cv) return;
        var cv = document.createElement("canvas");
        cv.id = "glitch-layer";
        cv.setAttribute("data-testid", "glitch-layer");
        cv.style.cssText = "position:fixed;top:0;left:0;width:100%;height:100%;z-index:1145;" +
            "pointer-events:none;display:none";
        document.body.appendChild(cv);
        this._cv = cv;
        this._ctx = cv.getContext("2d");
        var n = document.createElement("canvas");
        n.width = 128; n.height = 72;
        this._noise = n;
    }

    resize() {
        if (!this._cv) return;
        this._w = Math.max(1, Math.round(window.innerWidth / 2));
        this._h = Math.max(1, Math.round(window.innerHeight / 2));
        this._cv.width = this._w;
        this._cv.height = this._h;
    }

    // opts.soft: light version
    start(ms, opts) {
        this.stop();
        this.soft = !!(opts && opts.soft);
        this._ensure();
        this.resize();
        ms = Number(ms);
        this.duration = Number.isFinite(ms) && ms > 0 ? ms : GLITCH_DEFAULT_MS;
        this.active = true;
        this.frames = 0;
        this.hits = 0;
        this._t0 = performance.now();
        this._cv.style.display = "block";
        var self = this;
        this._timer = setTimeout(function () { self.stop(); }, this.duration);
    }

    stop() {
        if (this._timer) { clearTimeout(this._timer); this._timer = null; }
        var was = this.active;
        this.active = false;
        if (this._cv) {
            this._cv.style.display = "none";
            if (this._ctx) this._ctx.clearRect(0, 0, this._w, this._h);
        }
        if (was || this._styled.length) this._unstyle();
    }

    _layers() {
        var out = [];
        var outageOn = !!(this.outage && this.outage.active);
        for (var i = 0; i < this.targets.length; i++) {
            var el = this.targets[i];
            if (el === this.dashboard && outageOn) continue;
            out.push(el);
        }
        return out;
    }

    _unstyle() {
        for (var i = 0; i < this._styled.length; i++) {
            var el = this._styled[i];
            if (el === this.dashboard && this.outage && this.outage.active) continue;
            el.style.transform = "";
            el.style.filter = "";
        }
        this._styled = [];
    }

    // called every frame by the stage loop
    update(ts) {
        if (!this.active || !this._ctx) return;
        var now = typeof ts === "number" ? ts : performance.now();
        var p = Math.max(0, Math.min(1, (now - this._t0) / this.duration));
        if (p >= 1) { this.stop(); return; }
        this.frames++;
        // envelope: quick attack, strong middle, short tail
        var env = Math.min(1, p / 0.12) * Math.min(1, (1 - p) / 0.2);
        var soft = this.soft;
        var hit = Math.random() < (soft ? 0.2 + 0.35 * env : 0.35 + 0.5 * env);
        var ctx = this._ctx, w = this._w, h = this._h;
        ctx.clearRect(0, 0, w, h);
        var layers = this._layers();
        if (!hit) {
            for (var c = 0; c < layers.length; c++) { layers[c].style.transform = ""; layers[c].style.filter = ""; }
            this._styled = layers;
            return;
        }
        this.hits++;
        var k = soft ? 0.12 + 0.2 * env : 0.4 + 0.6 * env;

        // CSS jolt of the stage layers
        var dx = Math.round(rnd(-40, 40) * k), sk = rnd(-6, 6) * k;
        var invert = !soft && Math.random() < 0.06 * k;
        var filt = "hue-rotate(" + Math.round(rnd(-180, 180) * k) + "deg) contrast(" +
            rnd(1, 1 + 1.4 * k).toFixed(2) + ") saturate(" + rnd(1, 1 + 3 * k).toFixed(2) + ")" +
            (invert ? " invert(1)" : "");
        for (var l = 0; l < layers.length; l++) {
            layers[l].style.transform = "translateX(" + dx + "px) skewX(" + sk.toFixed(2) + "deg)";
            layers[l].style.filter = filt;
        }
        this._styled = layers;

        // rare drop-out frame
        if (!soft && Math.random() < 0.07 * k) {
            ctx.fillStyle = "rgba(0,0,0,0.88)";
            ctx.fillRect(0, 0, w, h);
        }
        // displaced colour slices (RGB split look)
        var cols = ["rgba(0,255,255,", "rgba(255,0,200,", "rgba(255,255,255,", "rgba(255,40,60,", "rgba(60,80,255,"];
        var n = soft ? 1 + Math.floor(rnd(0, 3)) : 3 + Math.floor(rnd(0, 9) * k);
        for (var i = 0; i < n; i++) {
            var y = rnd(0, h), sh = soft ? rnd(1, h * 0.025) : rnd(1, h * 0.07);
            var x = rnd(-w * 0.2, w * 0.6), sw = rnd(w * 0.2, w * 0.9);
            ctx.fillStyle = cols[(Math.random() * cols.length) | 0] +
                (soft ? rnd(0.06, 0.2) : rnd(0.15, 0.55)).toFixed(2) + ")";
            ctx.fillRect(x, y, sw, sh);
        }
        // a band of TV snow
        if (Math.random() < (soft ? 0.25 : 0.7)) {
            var nc = this._noise, nx = nc.getContext("2d");
            var img = nx.createImageData(nc.width, nc.height), d = img.data;
            for (var q = 0; q < d.length; q += 4) {
                var g = (Math.random() * 255) | 0;
                d[q] = d[q + 1] = d[q + 2] = g; d[q + 3] = 255;
            }
            nx.putImageData(img, 0, 0);
            var by = rnd(0, h * 0.85), bh = soft ? rnd(h * 0.02, h * 0.06) : rnd(h * 0.04, h * 0.22);
            ctx.globalAlpha = soft ? 0.12 + 0.2 * k : 0.35 + 0.4 * k;
            ctx.drawImage(nc, 0, 0, nc.width, nc.height, 0, by, w, bh);
            ctx.globalAlpha = 1;
        }
        // colour blocks
        var nb = soft ? 0 : Math.floor(rnd(0, 5) * k);
        for (var b = 0; b < nb; b++) {
            ctx.fillStyle = cols[(Math.random() * cols.length) | 0] + "0.7)";
            ctx.fillRect(rnd(0, w), rnd(0, h), rnd(8, w * 0.12), rnd(4, h * 0.05));
        }
        // scanlines
        ctx.fillStyle = soft ? "rgba(0,0,0,0.1)" : "rgba(0,0,0,0.25)";
        for (var s = 0; s < h; s += 3) ctx.fillRect(0, s, w, 1);
    }
}
