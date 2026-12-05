// BlackLayer: full-screen black veil ABOVE everything (dashboard, video, image).
// fadeIn(ms): the stage fades to completely black in `ms`; clear(ms): back.
// While fully black `covering` is true (the stage pauses rendering, like an image).

const CLEAR_MS = 600;      // default time to come back from black

export class BlackLayer {
    constructor(opts) {
        opts = opts || {};
        this.container = opts.container || null;
        this.on = false;         // target: black
        this.covering = false;   // fully black right now
        this._el = null;
        this._timer = null;
    }

    _ensure() {
        if (this._el) return;
        var c = this.container || document.getElementById("black-layer");
        if (!c) {
            c = document.createElement("div");
            c.id = "black-layer";
            document.body.appendChild(c);
        }
        c.style.cssText = "position:fixed;top:0;left:0;width:100%;height:100%;z-index:1150;" +
            "pointer-events:none;background:#000;opacity:0;visibility:hidden;transition:none";
        this.container = c;
        this._el = c;
    }

    _go(target, ms) {
        this._ensure();
        var el = this._el;
        if (this._timer) { clearTimeout(this._timer); this._timer = null; }
        ms = Math.max(0, +ms || 0);
        // freeze the current opacity, then animate from there
        var cur = getComputedStyle(el).opacity;
        el.style.transition = "none";
        el.style.opacity = cur;
        el.style.visibility = "visible";
        void el.offsetWidth;
        el.style.transition = ms > 0 ? "opacity " + ms + "ms linear" : "none";
        el.style.opacity = String(target);
        this._timer = setTimeout(() => {
            this._timer = null;
            if (target === 1) this.covering = this.on;
            else if (!this.on) el.style.visibility = "hidden";
        }, ms);
    }

    // Fade to black in `ms` milliseconds (0 = at once).
    fadeIn(ms) {
        if (this.on) return;
        this.on = true;
        this._go(1, ms);
    }

    // Back from black in `ms` (default CLEAR_MS).
    clear(ms) {
        if (!this.on) return;
        this.on = false;
        this.covering = false;
        this._go(0, ms == null ? CLEAR_MS : ms);
    }

    // Align to a state without animation (undo / goto).
    set(on) {
        if (on === this.on) return;
        if (on) this.fadeIn(0); else this.clear(0);
    }

    // current opacity 0..1 (test hook)
    get opacity() {
        return this._el ? +getComputedStyle(this._el).opacity : 0;
    }
}
