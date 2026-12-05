// OutageFX — "BLACKOUT" event: a 5 s electrical fault, then a quick restart on the
// UPS (gruppo di continuità). Full-screen canvas (z-index 1050: above the video,
// below images and the black veil) plus CSS jitter/brightness on #dashboard.
//
// Timeline (ms from start, see GENIE/05-show.md §20.3):
//   0    –  350  SURGE     DISCONNECTED -> "POWER OUTAGE" (red), first arc flash
//   350  – 2300  FAULT     flicker, black drop-outs, static bands, horizontal tears,
//                          electric arcs, rolling 50 Hz bar, brown-out; the dashboard
//                          shakes and its brightness jumps; POWER OUTAGE glitches
//   2300 – 3000  COLLAPSE  CRT switch-off: white line -> dot -> total black
//   3000 – 3600  UPS       amber "UPS ONLINE" + status line; at 3200 power comes back
//                          (fast ramp) under the black
//   3600 – 5000  RESTART   scan line sweeps down revealing the dashboard, two short
//                          flickers, the UPS text fades out; shake decays to zero
// Timers drive the logic (power cut / recovery / end), rAF only draws, so the
// effect ends on time even if frames are dropped.

export const OUTAGE_MS = 5000;
const T_FAULT = 350, T_COLLAPSE = 2300, T_UPS = 3000, T_RECOVER = 3200, T_RESTART = 3600;
const RED = "#ff3333", AMBER = "#ffb000";

function rnd(a, b) { return a + Math.random() * (b - a); }
function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }

export class OutageFX {
    constructor(opts) {
        opts = opts || {};
        this.dashboard = opts.dashboard || null;   // element shaken / dimmed
        this.trend = opts.trend || null;           // TrendChart: banner position + size
        this.active = false;
        this.phase = "";            // surge | fault | collapse | ups | restart (test hook)
        this.recovered = false;     // power restored (test hook)
        this.frames = 0;            // frames drawn (test hook)
        this._t0 = 0;
        this._timers = [];
        this._onRecover = null;
        this._arcs = [];
        this._drop = 0;             // black drop-out until this time (ms)
        this._noise = null;
        this._cv = null;
        this._ctx = null;
        this._w = 0; this._h = 0;
    }

    _ensure() {
        if (this._cv) return;
        var cv = document.createElement("canvas");
        cv.id = "outage-layer";
        cv.style.cssText = "position:fixed;top:0;left:0;width:100%;height:100%;z-index:1050;" +
            "pointer-events:none;display:none";
        document.body.appendChild(cv);
        this._cv = cv;
        this._ctx = cv.getContext("2d");
        // small static texture, stretched (cheap TV snow)
        var n = document.createElement("canvas");
        n.width = 160; n.height = 90;
        this._noise = n;
    }

    resize() {
        if (!this._cv) return;
        var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        this._w = Math.max(1, Math.round(window.innerWidth * dpr));
        this._h = Math.max(1, Math.round(window.innerHeight * dpr));
        this._cv.width = this._w;
        this._cv.height = this._h;
    }

    // opts.onCut(): power to exactly 0 now; opts.onRecover(): power back (fast)
    start(opts) {
        opts = opts || {};
        this.abort();
        this._ensure();
        this.resize();
        this.active = true;
        this.recovered = false;
        this.phase = "surge";
        this.frames = 0;
        this._arcs = [];
        this._drop = 0;
        this._t0 = performance.now();
        this._onRecover = opts.onRecover || null;
        try { if (opts.onCut) opts.onCut(); } catch (e) { /* ignore */ }
        this._cv.style.display = "block";
        if (this.trend) this.trend.bannerOverride = "";       // we draw the banner ourselves
        this._timers.push(setTimeout(() => this._recover(), T_RECOVER));
        this._timers.push(setTimeout(() => this._end(), OUTAGE_MS));
    }

    _recover() {
        if (!this.active || this.recovered) return;
        this.recovered = true;
        var f = this._onRecover;
        this._onRecover = null;
        try { if (f) f(); } catch (e) { /* ignore */ }
    }

    // Jump to the end NOW, restoring power (a later visual cue interrupts the effect).
    finish() {
        if (!this.active) return;
        this._recover();
        this._end();
    }

    // Stop without restoring power (undo / goto: the sequencer applies the state).
    abort() {
        if (!this.active) return;
        this._onRecover = null;
        this._end();
    }

    _end() {
        this._timers.forEach(clearTimeout);
        this._timers = [];
        this.active = false;
        this.phase = "";
        this._onRecover = null;
        if (this._cv) {
            this._ctx.clearRect(0, 0, this._w, this._h);
            this._cv.style.display = "none";
        }
        if (this.trend) this.trend.bannerOverride = null;
        var d = this.dashboard;
        if (d) { d.style.transform = ""; d.style.filter = ""; }
    }

    // ------------------------------------------------------------- drawing
    update(now) {
        if (!this.active) return;
        now = now || performance.now();
        var t = now - this._t0;
        this.phase = t < T_FAULT ? "surge" : t < T_COLLAPSE ? "fault" : t < T_UPS ? "collapse" :
                     t < T_RESTART ? "ups" : "restart";
        // CONNECTED may show again once the dashboard is revealed
        if (this.trend) this.trend.bannerOverride = t < T_RESTART ? "" : null;
        var c = this._ctx, W = this._w, H = this._h;
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.globalCompositeOperation = "source-over";
        c.globalAlpha = 1;
        c.clearRect(0, 0, W, H);
        this.frames++;
        switch (this.phase) {
            case "surge":    this._surge(c, W, H, t); break;
            case "fault":    this._fault(c, W, H, t, now); break;
            case "collapse": this._collapse(c, W, H, t); break;
            case "ups":      this._ups(c, W, H, t); break;
            default:         this._restart(c, W, H, t); break;
        }
    }

    _shake(px, bright, extra) {
        var d = this.dashboard;
        if (!d) return;
        d.style.transform = px > 0.3
            ? "translate(" + rnd(-px, px).toFixed(1) + "px," + rnd(-px * 0.5, px * 0.5).toFixed(1) + "px)" +
              (extra || "")
            : "";
        d.style.filter = bright === 1 ? "" : "brightness(" + bright.toFixed(2) + ")";
    }

    // centre of the trend panel (where DISCONNECTED is written) + its font size
    _bannerAt() {
        var tr = this.trend, el = tr && tr.chart && tr.chart.getDom && tr.chart.getDom();
        var dpr = this._w / Math.max(1, window.innerWidth);
        if (el) {
            var r = el.getBoundingClientRect();
            return { x: (r.left + r.width / 2) * dpr, y: (r.top + r.height / 2) * dpr,
                     size: (tr._bannerFont || 60) * dpr };
        }
        return { x: this._w / 2, y: this._h * 0.3, size: this._h * 0.08 };
    }

    // glitchy text: RGB split + random slice offsets
    _glitchText(c, text, x, y, size, color, amount, alpha) {
        c.save();
        c.font = "bold " + Math.round(size) + "px monospace";
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.globalAlpha = alpha;
        if (amount > 0) {
            c.globalCompositeOperation = "lighter";
            c.fillStyle = "rgba(255,0,40,0.8)";
            c.fillText(text, x - amount * rnd(2, 9), y + rnd(-amount, amount));
            c.fillStyle = "rgba(0,200,255,0.7)";
            c.fillText(text, x + amount * rnd(2, 9), y + rnd(-amount, amount));
            c.globalCompositeOperation = "source-over";
        }
        c.shadowColor = color;
        c.shadowBlur = size * 0.25;
        c.fillStyle = color;
        c.fillText(text, x, y);
        c.shadowBlur = 0;
        // horizontal slices displaced
        if (amount > 0.5) {
            var w = c.measureText(text).width;
            for (var k = 0; k < 3; k++) {
                if (Math.random() < 0.5) continue;
                var sh = size * rnd(0.08, 0.25), sy = y + rnd(-size * 0.5, size * 0.4);
                c.save();
                c.beginPath();
                c.rect(x - w, sy, w * 2, sh);
                c.clip();
                c.clearRect(x - w, sy, w * 2, sh);
                c.fillText(text, x + rnd(-size, size) * 0.6, y);
                c.restore();
            }
        }
        c.restore();
    }

    _snow(c, W, H, y, h, alpha) {
        var n = this._noise, nc = n.getContext("2d");
        var img = nc.createImageData(n.width, n.height), d = img.data;
        for (var i = 0; i < d.length; i += 4) {
            var v = (Math.random() * 255) | 0;
            d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
        }
        nc.putImageData(img, 0, 0);
        c.save();
        c.globalAlpha = alpha;
        c.imageSmoothingEnabled = false;
        c.drawImage(n, 0, 0, n.width, n.height * (h / H), 0, y, W, h);
        c.restore();
    }

    _arc(c, W, H) {
        // jagged bolt from an edge towards the screen, with branches
        var side = (Math.random() * 4) | 0;
        var x = side === 0 ? 0 : side === 1 ? W : rnd(0, W);
        var y = side === 2 ? 0 : side === 3 ? H : rnd(0, H);
        var tx = rnd(W * 0.2, W * 0.8), ty = rnd(H * 0.2, H * 0.8);
        var pts = [[x, y]], steps = 14;
        for (var i = 1; i <= steps; i++) {
            var f = i / steps, j = (1 - f * 0.6) * Math.min(W, H) * 0.06;
            pts.push([x + (tx - x) * f + rnd(-j, j), y + (ty - y) * f + rnd(-j, j)]);
        }
        return { pts: pts, until: performance.now() + rnd(50, 130), w: rnd(1.5, 4) * (W / 1600 + 0.5) };
    }

    _drawArcs(c, now) {
        this._arcs = this._arcs.filter(function (a) { return a.until > now; });
        c.save();
        c.globalCompositeOperation = "lighter";
        c.lineJoin = "round";
        this._arcs.forEach(function (a) {
            for (var pass = 0; pass < 2; pass++) {
                c.beginPath();
                a.pts.forEach(function (p, i) { if (i) c.lineTo(p[0], p[1]); else c.moveTo(p[0], p[1]); });
                c.strokeStyle = pass ? "rgba(255,255,255,0.95)" : "rgba(120,170,255,0.45)";
                c.lineWidth = pass ? a.w : a.w * 5;
                c.shadowColor = "#9cc4ff";
                c.shadowBlur = pass ? 8 : 24;
                c.stroke();
            }
        });
        c.restore();
    }

    _surge(c, W, H, t) {
        var b = this._bannerAt();
        // DISCONNECTED and POWER OUTAGE fight for ~350 ms
        var outage = Math.random() < 0.35 + t / 500;
        // hide the real DISCONNECTED under a black plate, write ours
        c.fillStyle = "#000";
        c.fillRect(b.x - b.size * 4.4, b.y - b.size * 0.7, b.size * 8.8, b.size * 1.4);
        this._glitchText(c, outage ? "POWER OUTAGE" : "DISCONNECTED", b.x, b.y, b.size, RED, 1.5, 1);
        if (t > 120 && t < 200) {                       // first arc flash
            c.fillStyle = "rgba(220,235,255," + (0.55 * (1 - (t - 120) / 80)).toFixed(2) + ")";
            c.fillRect(0, 0, W, H);
        }
        this._shake(t > 120 ? 6 : 2, t > 120 && t < 200 ? 2.2 : 1);
    }

    _fault(c, W, H, t, now) {
        var p = (t - T_FAULT) / (T_COLLAPSE - T_FAULT);        // 0..1
        // brown-out: the overall light drains away, with random surges
        var bright = (1 - 0.6 * p) * (Math.random() < 0.08 ? rnd(1.6, 2.6) : rnd(0.55, 1.15));
        this._shake(4 + 10 * p * Math.random(), bright,
                    Math.random() < 0.12 ? " skewX(" + rnd(-4, 4).toFixed(1) + "deg)" : "");
        // rolling 50 Hz bar
        var ry = ((t / 900) % 1) * (H * 1.3) - H * 0.15;
        var g = c.createLinearGradient(0, ry - H * 0.12, 0, ry + H * 0.12);
        g.addColorStop(0, "rgba(0,0,0,0)");
        g.addColorStop(0.5, "rgba(0,0,0," + (0.35 + 0.3 * p).toFixed(2) + ")");
        g.addColorStop(1, "rgba(0,0,0,0)");
        c.fillStyle = g;
        c.fillRect(0, ry - H * 0.12, W, H * 0.24);
        // static bands + horizontal tears
        var bands = 1 + ((p * 4 + Math.random() * 3) | 0);
        for (var i = 0; i < bands; i++) {
            var bh = H * rnd(0.01, 0.07), by = rnd(0, H);
            if (Math.random() < 0.6) this._snow(c, W, H, by, bh, rnd(0.25, 0.7));
            else {
                c.fillStyle = Math.random() < 0.5 ? "rgba(0,0,0,0.85)" : "rgba(255,255,255,0.12)";
                c.fillRect(0, by, W, bh * 0.4);
            }
        }
        // electric arcs, more and more frequent
        if (Math.random() < 0.05 + 0.18 * p) this._arcs.push(this._arc(c, W, H));
        this._drawArcs(c, now);
        // black drop-outs: the power is gone for a few tens of ms
        if (now > this._drop && Math.random() < 0.03 + 0.1 * p) this._drop = now + rnd(40, 140);
        // the banner keeps flickering; dies out towards the end of the fault
        var b = this._bannerAt();
        c.fillStyle = "#000";
        c.fillRect(b.x - b.size * 4.4, b.y - b.size * 0.7, b.size * 8.8, b.size * 1.4);
        var on = Math.random() > 0.15 + 0.55 * p * p;
        if (on) this._glitchText(c, "POWER OUTAGE", b.x, b.y, b.size * (1 + 0.04 * Math.random()), RED,
                                 1 + 3 * p, rnd(0.6, 1));
        if (now < this._drop) {
            c.fillStyle = "rgba(0,0,0," + rnd(0.85, 1).toFixed(2) + ")";
            c.fillRect(0, 0, W, H);
        }
        // a white flash when an arc strikes hard
        if (Math.random() < 0.02 + 0.03 * p) {
            c.fillStyle = "rgba(200,220,255," + rnd(0.2, 0.5).toFixed(2) + ")";
            c.fillRect(0, 0, W, H);
        }
    }

    _collapse(c, W, H, t) {
        var p = (t - T_COLLAPSE) / (T_UPS - T_COLLAPSE);       // 0..1
        this._shake(0, 1);
        c.fillStyle = "#000";
        c.fillRect(0, 0, W, H);
        // CRT switch-off: picture squeezed to a line, the line to a dot, the dot fades
        var cx = W / 2, cy = H / 2;
        c.save();
        c.globalCompositeOperation = "lighter";
        if (p < 0.25) {
            var q = p / 0.25, hh = H * 0.5 * (1 - q) * (1 - q) + 2;
            var g = c.createLinearGradient(0, cy - hh, 0, cy + hh);
            g.addColorStop(0, "rgba(255,255,255,0)");
            g.addColorStop(0.5, "rgba(235,245,255,0.9)");
            g.addColorStop(1, "rgba(255,255,255,0)");
            c.fillStyle = g;
            c.fillRect(0, cy - hh, W, hh * 2);
        } else if (p < 0.55) {
            var q2 = (p - 0.25) / 0.3, ww = W * 0.5 * (1 - q2) * (1 - q2) + 3;
            c.shadowColor = "#cfe3ff"; c.shadowBlur = 18;
            c.fillStyle = "rgba(240,248,255,0.95)";
            c.fillRect(cx - ww, cy - 2, ww * 2, 4);
        } else if (p < 0.8) {
            var a = 1 - (p - 0.55) / 0.25;
            c.shadowColor = "#cfe3ff"; c.shadowBlur = 30;
            c.fillStyle = "rgba(255,255,255," + a.toFixed(2) + ")";
            c.beginPath(); c.arc(cx, cy, 3 + 4 * a, 0, Math.PI * 2); c.fill();
        }
        c.restore();
    }

    _upsText(c, W, H, alpha, typed) {
        var size = Math.max(18, Math.round(Math.min(H * 0.075, W / 12)));
        c.save();
        c.globalAlpha = alpha;
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.font = "bold " + size + "px monospace";
        c.shadowColor = AMBER; c.shadowBlur = size * 0.4;
        c.fillStyle = AMBER;
        c.fillText("⚡ UPS ONLINE", W / 2, H * 0.44);
        c.shadowBlur = 0;
        var line = "BATTERY 100%  ·  LOAD TRANSFER OK  ·  REBOOTING";
        c.font = Math.round(size * 0.32) + "px monospace";
        c.fillStyle = "rgba(255,190,60,0.9)";
        c.fillText(line.slice(0, Math.round(line.length * clamp01(typed))) +
                   (Math.floor(performance.now() / 250) % 2 ? "_" : " "), W / 2, H * 0.44 + size * 0.95);
        c.restore();
    }

    _ups(c, W, H, t) {
        var p = (t - T_UPS) / (T_RESTART - T_UPS);
        this._shake(0, 1);
        c.fillStyle = "#000";
        c.fillRect(0, 0, W, H);
        // the text stutters on like a tired neon
        var a = p < 0.3 ? (Math.random() < 0.5 ? 1 : 0.15) : 1;
        this._upsText(c, W, H, a, p * 1.4);
    }

    _restart(c, W, H, t) {
        var p = clamp01((t - T_RESTART) / (OUTAGE_MS - T_RESTART));   // 0..1
        // scan line sweeps down in the first 55%: above it the dashboard, below black
        var s = clamp01(p / 0.55), sy = H * s * (2 - s);
        if (s < 1) {
            c.fillStyle = "#000";
            c.fillRect(0, sy, W, H - sy);
            var g = c.createLinearGradient(0, sy - H * 0.05, 0, sy + 2);
            g.addColorStop(0, "rgba(255,200,80,0)");
            g.addColorStop(1, "rgba(255,230,170,0.9)");
            c.fillStyle = g;
            c.fillRect(0, sy - H * 0.05, W, H * 0.05 + 2);
        }
        // two short flickers while the load settles
        if ((p > 0.6 && p < 0.63) || (p > 0.74 && p < 0.76)) {
            c.fillStyle = "rgba(0,0,0,0.7)";
            c.fillRect(0, 0, W, H);
        }
        this._shake(3 * (1 - p) * Math.random(), 0.75 + 0.25 * p);
        if (p < 0.75) this._upsText(c, W, H, 1 - p / 0.75, 1);
    }
}
