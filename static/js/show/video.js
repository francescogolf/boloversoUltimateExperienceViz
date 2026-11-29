// VideoPlayer: fake dashboard-styled full-screen player (GENIE/05-show.md §6).
// Pure DOM + CSS. One video at a time. Never throws.

const FPS = 25;
const FADE_IN_MS = 300;
const FADE_OUT_MS = 400;

const CSS = `
.vz-vp{position:absolute;top:0;left:0;width:100%;height:100%;background:#000;opacity:0;
 transition:opacity ${FADE_IN_MS}ms ease;display:flex;flex-direction:column;
 font-family:"Courier New",Consolas,monospace;color:#888;overflow:hidden}
.vz-vp.in{opacity:1}
.vz-vp.out{opacity:0;transition:opacity ${FADE_OUT_MS}ms ease}
.vz-vp.now{transition:none}
.vz-vp.held .vz-mid video{visibility:hidden}
.vz-vp.held .vz-dot{animation:none;background:#555;box-shadow:none}
.vz-top,.vz-bot{flex:0 0 auto;display:flex;align-items:center;gap:18px;padding:14px 24px;
 background:#000;font-size:18px;letter-spacing:2px}
.vz-top{border-bottom:1px solid #333}
.vz-bot{border-top:1px solid #333;flex-wrap:nowrap}
.vz-dot{width:12px;height:12px;border-radius:50%;background:#ff4757;box-shadow:0 0 10px #ff4757;
 animation:vz-blink 1s steps(2,start) infinite}
@keyframes vz-blink{to{visibility:hidden}}
.vz-rec{color:#ff4757;text-shadow:0 0 8px rgba(255,71,87,.6)}
.vz-file{color:#ccc;flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.vz-ch{color:#3742fa;text-shadow:0 0 8px rgba(55,66,250,.6)}
.vz-clock{color:#888}
.vz-mid{flex:1 1 auto;min-height:0;position:relative;background:#000}
.vz-mid video{position:absolute;top:0;left:0;width:100%;height:100%;object-fit:contain;background:#000}
.vz-ico{color:#555;font-size:20px;white-space:nowrap}
.vz-tc{color:#ccc;font-size:20px;white-space:nowrap}
.vz-bar{flex:1 1 auto;height:8px;background:#333;border-radius:4px;overflow:hidden}
.vz-fill{width:100%;height:100%;transform-origin:0 50%;transform:scaleX(0);
 background:linear-gradient(90deg,#ff4757,#3742fa);box-shadow:0 0 12px rgba(255,71,87,.7)}
`;

function pad2(n) { return n < 10 ? "0" + n : "" + n; }

function tcString(t) {
    if (!(t >= 0)) t = 0;
    var total = Math.floor(t);
    var ff = Math.floor((t - total) * FPS);
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    return pad2(h) + ":" + pad2(m) + ":" + pad2(s) + ":" + pad2(ff);
}

function releaseVideo(el) {
    try { el.pause(); } catch (e) { /* ignore */ }
    try { el.removeAttribute("src"); el.load(); } catch (e) { /* ignore */ }
}

export class VideoPlayer {
    constructor(opts) {
        opts = opts || {};
        this.container = opts.container || null;
        this.onError = opts.onError || function () {};
        this.onEnded = opts.onEnded || function () {};
        this.el = null;          // HTMLVideoElement | null
        this.cueId = null;
        this.file = null;
        this.covering = false;   // true when fully faded in
        this.mutedByPolicy = false; // autoplay refused sound: playing muted
        this._root = null;
        this._timers = [];
        this._fading = false;
        this._lastFrame = -1;
        this._lastPct = -1;
        this._lastSec = -1;
        this._lastDur = -2;
        this._tcEl = null; this._durEl = null; this._fillEl = null; this._clockEl = null;
        this._token = 0;
    }

    _ensureCss() {
        if (document.getElementById("viz-video-css")) return;
        var st = document.createElement("style");
        st.id = "viz-video-css";
        st.textContent = CSS;
        document.head.appendChild(st);
    }

    _ensureContainer() {
        if (!this.container) this.container = document.getElementById("video-layer");
        if (!this.container) {
            this.container = document.createElement("div");
            this.container.id = "video-layer";
            this.container.style.cssText = "position:fixed;top:0;left:0;width:100%;height:100%;z-index:1000;pointer-events:none";
            document.body.appendChild(this.container);
        }
        return this.container;
    }

    _later(fn, ms) {
        var id = setTimeout(() => {
            var i = this._timers.indexOf(id);
            if (i >= 0) this._timers.splice(i, 1);
            fn();
        }, ms);
        this._timers.push(id);
    }

    _clearTimers() {
        for (var i = 0; i < this._timers.length; i++) clearTimeout(this._timers[i]);
        this._timers.length = 0;
    }

    play(cueId, url, file, volume, opts) {
        try {
            // replacing a video that still covers the stage (playing or held on black):
            // the new player appears at once, so the KPIs never flash in between
            var instant = !!(this._root && !this._fading && (this.covering || this.ended));
            this._teardown();                       // old video gone immediately
            this._ensureCss();
            var c = this._ensureContainer();
            var token = this._token;                // _teardown() bumped it

            var root = document.createElement("div");
            root.className = "vz-vp";
            root.innerHTML =
                '<div class="vz-top"><span class="vz-dot"></span><span class="vz-rec">PLAYBACK</span>' +
                '<span class="vz-file"></span><span class="vz-ch">CH-01</span><span class="vz-clock"></span></div>' +
                '<div class="vz-mid"></div>' +
                '<div class="vz-bot"><span class="vz-ico">◀◀ ▶/❚❚ ▶▶</span>' +
                '<span class="vz-tc"><span class="vz-cur">00:00:00:00</span> / <span class="vz-dur">--:--:--:--</span></span>' +
                '<div class="vz-bar"><div class="vz-fill"></div></div></div>';
            root.querySelector(".vz-file").textContent = String(file || "").toUpperCase();
            this._tcEl = root.querySelector(".vz-cur");
            this._durEl = root.querySelector(".vz-dur");
            this._fillEl = root.querySelector(".vz-fill");
            this._clockEl = root.querySelector(".vz-clock");

            var el = document.createElement("video");
            el.preload = "auto";
            el.playsInline = true;
            var vol = Number(volume);
            el.volume = Number.isFinite(vol) ? Math.max(0, Math.min(1, vol)) : 1;
            // "senza audio" option: the video never plays sound (other audio continues)
            var silent = !!(opts && opts.muted);
            if (silent) el.muted = true;
            // "hold" option: at the natural end the player stays on screen, black,
            // waiting for the next action (video_play / video_stop / undo)
            var hold = !!(opts && opts.hold);
            el.addEventListener("ended", () => {
                if (this._token !== token) return;
                if (hold) this._hold(); else this._finish(true);
            });
            el.addEventListener("error", () => {
                if (this._token !== token || this.el !== el) return;
                var code = el.error && el.error.code;
                var cid = this.cueId;
                this._teardown();
                this.onError("video error: " + file + (code ? " (code " + code + ")" : ""), cid);
            });
            root.querySelector(".vz-mid").appendChild(el);
            c.appendChild(root);

            this._root = root;
            this.el = el;
            this.cueId = cueId;
            this.file = file;
            this.silent = silent;
            this.hold = hold;
            this.ended = false;
            this._fading = false;
            this._lastFrame = -1; this._lastPct = -1; this._lastSec = -1; this._lastDur = -2;

            el.src = url;
            if (instant) {
                root.classList.add("now", "in");
                this.covering = true;
            } else {
                void root.offsetWidth;              // flush style, then fade in
                root.classList.add("in");
                this._later(() => { if (this._token === token && !this._fading) this.covering = true; }, FADE_IN_MS);
            }

            var p = el.play();
            if (p && typeof p.catch === "function") {
                p.catch((err) => {
                    if (this._token !== token || this.el !== el) return;
                    // pause() from stop/undo during start-up aborts play(): not an error
                    if (this._fading || (err && err.name === "AbortError")) return;
                    // autoplay policy: no gesture on the stage yet. Browsers allow MUTED
                    // autoplay, so the picture runs and the sound comes back at the
                    // first click/key on the stage (resumeBlocked).
                    if (err && err.name === "NotAllowedError" && !el.muted) {
                        el.muted = true;
                        this.mutedByPolicy = true;
                        this.onError("video senza audio (bloccato dal browser): " + file +
                            " — l'audio torna al primo clic o tasto sulla finestra del palco", this.cueId);
                        var p2 = el.play();
                        if (p2 && typeof p2.catch === "function") p2.catch((e2) => {
                            if (this._token !== token || this.el !== el || this._fading) return;
                            var cid0 = this.cueId;
                            this._teardown();
                            this.onError("video play rejected: " + file + " (" + (e2 && e2.name || e2) + ")", cid0);
                        });
                        return;
                    }
                    var cid = this.cueId;
                    this._teardown();
                    this.onError("video play rejected: " + file + " (" + (err && err.name || err) + ")", cid);
                });
            }
        } catch (err) {
            var cid2 = this.cueId;
            this._teardown();
            this.onError("video exception: " + (err && err.message || err), cid2);
        }
    }

    // Called from a user gesture on the stage: give the video its sound back.
    resumeBlocked() {
        if (!this.el || !this.mutedByPolicy) return;
        this.mutedByPolicy = false;
        try { this.el.muted = false; } catch (e) { /* ignore */ }
    }

    // Natural end with the "hold" option: black picture, chrome stays, still covering.
    _hold() {
        if (!this.el || this._fading || this.ended) return;
        this.ended = true;
        this.covering = true;
        if (this._root) {
            this._root.classList.add("held");
            var rec = this._root.querySelector(".vz-rec");
            if (rec) rec.textContent = "END";
        }
    }

    // Fade out (400 ms) then full teardown.
    stop() {
        if (!this.el) return;
        this._finish(false);
    }

    _finish(natural) {
        if (!this.el || this._fading) return;
        var token = this._token;
        var cid = this.cueId;
        this._fading = true;
        this.covering = false;
        try { this.el.pause(); } catch (e) { /* ignore */ }
        this._clearTimers();
        if (this._root) {
            this._root.classList.remove("in");
            this._root.classList.add("out");
        }
        this._later(() => {
            if (this._token !== token) return;
            this._teardown();
            try { this.onEnded(cid, natural); } catch (e) { /* ignore */ }
        }, FADE_OUT_MS);
    }

    _teardown() {
        this._clearTimers();
        this._token++;
        var el = this.el, root = this._root;
        this.el = null; this._root = null;
        this.cueId = null; this.file = null;
        this.covering = false; this._fading = false;
        this.mutedByPolicy = false;
        this.silent = false;
        this.hold = false;
        this.ended = false;
        this._tcEl = this._durEl = this._fillEl = this._clockEl = null;
        try {
            if (el) releaseVideo(el);
            if (root && root.parentNode) root.parentNode.removeChild(root);
        } catch (e) { /* ignore */ }
    }

    // Called every animation frame by the main loop. DOM writes only on change.
    tick() {
        var el = this.el;
        if (!el || !this._tcEl) return;
        var t = el.currentTime || 0;
        var d = el.duration;
        var fr = Math.floor(t * FPS);
        if (fr !== this._lastFrame) {
            this._lastFrame = fr;
            this._tcEl.textContent = tcString(t);
        }
        var dur = Number.isFinite(d) ? d : -1;
        if (dur !== this._lastDur) {
            this._lastDur = dur;
            this._durEl.textContent = dur >= 0 ? tcString(dur) : "--:--:--:--";
        }
        var pct = dur > 0 ? Math.round(Math.min(1, t / dur) * 1000) : 0;
        if (pct !== this._lastPct) {
            this._lastPct = pct;
            this._fillEl.style.transform = "scaleX(" + (pct / 1000) + ")";
        }
        var sec = Math.floor(Date.now() / 1000);
        if (sec !== this._lastSec) {
            this._lastSec = sec;
            var n = new Date(sec * 1000);
            this._clockEl.textContent = n.getFullYear() + "-" + pad2(n.getMonth() + 1) + "-" + pad2(n.getDate()) +
                " " + pad2(n.getHours()) + ":" + pad2(n.getMinutes()) + ":" + pad2(n.getSeconds());
        }
    }

    status() {
        if (!this.el || this._fading) return null;
        var d = this.el.duration;
        return {
            cueId: this.cueId,
            file: this.file,
            t: Math.round((this.el.currentTime || 0) * 10) / 10,
            dur: Number.isFinite(d) ? Math.round(d * 10) / 10 : null,
            muted: !!this.mutedByPolicy,
            silent: !!this.silent,
            hold: !!this.hold,
            ended: !!this.ended,
        };
    }
}
