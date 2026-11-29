// BroadcastChannel "viz-show" wrapper (stage <-> regia/editor).
export class Link {
    constructor(name) {
        this.ch = null;
        this._cb = null;
        try {
            if (typeof BroadcastChannel !== "undefined") {
                this.ch = new BroadcastChannel(name || "viz-show");
                this.ch.onmessage = (e) => {
                    var d = e && e.data;
                    if (d && d.type === "cmd" && this._cb) {
                        try { this._cb(d); } catch (err) { console.warn("link cmd error:", err); }
                    }
                };
            }
        } catch (err) {
            this.ch = null;
        }
    }

    onCommand(cb) { this._cb = cb; }

    sendStatus(obj) {
        if (!this.ch) return;
        try { this.ch.postMessage(obj); } catch (err) { /* ignore */ }
    }

    close() {
        try { if (this.ch) this.ch.close(); } catch (err) { /* ignore */ }
        this.ch = null;
    }
}
