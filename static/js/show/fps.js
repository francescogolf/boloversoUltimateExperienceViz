// FPS meter: rolling 1 s average from rAF timestamps + minimum since reset().
// No allocations per frame (ring buffer of timestamps).

const RING = 512;
const GRACE_MS = 2000;      // ignore startup spikes after reset/load for .min
const GAP_MS = 500;         // a bigger gap between frames = discontinuity (tab hidden, stall)

export class FpsMeter {
    constructor() {
        this._buf = new Float64Array(RING);
        this._head = 0;     // next write index
        this._n = 0;        // entries in window
        this._fps = 0;
        this._min = Infinity;
        this._t0 = -1;      // timestamp of first frame after reset
        this._last = 0;
    }

    reset() {
        this._head = 0;
        this._n = 0;
        this._min = Infinity;
        this._t0 = -1;
        this._last = 0;
    }

    get fps() { return this._fps; }
    get min() { return Number.isFinite(this._min) ? this._min : this._fps; }

    // Call once per animation frame with the rAF timestamp (ms).
    tick(ts) {
        if (typeof document !== "undefined" && document.hidden) {
            this._n = 0; this._head = 0; this._last = 0;
            this._t0 = -1;
            return;
        }
        if (this._t0 < 0) this._t0 = ts;
        if (this._last && ts - this._last > GAP_MS) {
            // visible stall: record it (as instantaneous fps) then restart the window
            var inst = 1000 / (ts - this._last);
            if (ts - this._t0 >= GRACE_MS && inst < this._min) this._min = inst;
            this._n = 0; this._head = 0;
        }
        this._last = ts;
        this._buf[this._head] = ts;
        this._head = (this._head + 1) % RING;
        if (this._n < RING) this._n++;

        // oldest timestamp still inside the 1 s window
        var n = this._n, buf = this._buf, head = this._head;
        var cut = ts - 1000;
        while (n > 1 && buf[(head - n + RING) % RING] < cut) n--;
        this._n = n;
        var oldest = buf[(head - n + RING) % RING];
        var span = ts - oldest;
        if (n > 1 && span > 0) {
            this._fps = (n - 1) * 1000 / span;
            // window must be (nearly) full and past the grace period
            if (span >= 900 && ts - this._t0 >= GRACE_MS && this._fps < this._min) {
                this._min = this._fps;
            }
        }
    }
}
