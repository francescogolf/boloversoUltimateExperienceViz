// IntermissionLayer: the INTERVALLO screen (GENIE/05-show.md §21).
// start(): at once everything disappears (opaque black layer above dashboard,
// video and image; the fade-to-black veil stays above it), 3 s of black, then:
//   white page, image (top centre, 1/3 of the height) · INTERVALLO · MM:SS countdown, black text.
// At 30% of the time left INTERVALLO turns into STIAMO PER RICOMINCIARE
// (letter scramble), which slowly blinks black <-> red; the timer blinks too,
// with another period. At 10% the timer is fixed red. At 0 everything fades
// to black and stays black until the next display cue (stop()).
//
// Phases: "" (idle) · black · count · warn (<=30%) · final (<=10%) · end (fading) · done.
// Optional audio (§23): it is scheduled so that it ENDS `before` seconds before the
// countdown ends (start = minutes*60 - before - duration, counted from the start
// of the countdown). If that is before the countdown starts, it starts with the
// countdown, already that far into the file. It plays through the AudioManager
// (voice cueId = the INTERVALLO cue id); stop() cancels it only if not started yet.
//
// Test hooks: active, phase, remaining (ms), title, timerText, covering, skip(ms),
// audioState ("" none · load · wait · play · skip · error), audioIn (s to its start or null).

import { intermissionAudioStart } from "./state.js";

export const INTERMISSION_BLACK_MS = 3000;  // black before the screen appears (fixed)
const SHOW_MS   = 800;       // the screen fades in
const END_MS    = 2500;      // at 0: fade to black
const CLEAR_MS  = 600;       // stop(): back to the dashboard
const MORPH_MS  = 1400;      // INTERVALLO -> STIAMO PER RICOMINCIARE
const WARN_FRAC = 0.30;
const FINAL_FRAC = 0.10;
const TICK_MS   = 100;

const TITLE_1 = "INTERVALLO";
const TITLE_2 = "STIAMO PER RICOMINCIARE";
const INK = "#000";           // text on the white page
const PAD_TOP = 100;          // px: the whole block is moved down by this much
const RED = "#ff3333";        // same red as DISCONNECTED
const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&@$";

// Same font as CONNECTED / DISCONNECTED (trend.js banner): bold monospace.
const FONT = "bold %px monospace";
const TITLE_VH = 0.12;        // title font size / screen height (capped by the width)
const TIMER_VH = 0.11;
const MONO_W = 0.62;          // monospace advance / font size (conservative)

export function formatClock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    var m = Math.floor(s / 60);
    s -= m * 60;
    return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
}

export class IntermissionLayer {
    constructor(opts) {
        opts = opts || {};
        this.container = opts.container || null;
        this.now = opts.now || function () { return performance.now(); };
        this.audio = opts.audio || null;           // AudioManager
        this.onError = opts.onError || function () {};
        this._au = null;        // {url, file, volume, before, dur, state, probe}
        this.id = null;
        this.file = null;
        this.totalMs = 0;
        this.phase = "";
        this._t0 = 0;
        this._offset = 0;       // test hook: skip()
        this._timer = null;
        this._hideTimer = null;
        this._morphT0 = -1;
        this._built = false;
        this._onResize = () => this._fit();
    }

    get active() { return this.phase !== ""; }
    // the stage under it can stop rendering (opaque while active)
    get covering() { return this.phase !== ""; }
    get remaining() {
        if (!this.active) return 0;
        return Math.max(0, Math.min(this.totalMs, this.totalMs - (this._elapsed() - INTERMISSION_BLACK_MS)));
    }
    get title() { return this._title ? this._title.textContent : ""; }
    get timerText() { return this._clock ? this._clock.textContent : ""; }
    get audioState() { return this._au ? this._au.state : ""; }
    // seconds until the audio starts (null when it is not waiting)
    get audioIn() {
        var a = this._au;
        if (!a || a.state !== "wait" || !this.active) return null;
        var t = intermissionAudioStart(this.totalMs / 60000, a.dur, a.before) - this._countdownSecs();
        return Math.max(0, Math.ceil(t));
    }

    // Start (or restart) the intermission. url: image URL, file: its name.
    // audio (optional): {url, file, volume 0..1, before (s)}.
    start(url, file, minutes, id, audio) {
        this._build();
        this._clearTimers();
        this._cancelAudio();
        // restart: the audio of a previous run of this cue stops
        if (this.audio && id != null) { try { this.audio.stopCue(id); } catch (e) { /* ignore */ } }
        this.id = id == null ? null : id;
        this.file = file || null;
        this.totalMs = Math.max(1000, Math.round((+minutes || 0) * 60000));
        this._t0 = this.now();
        this._offset = 0;
        this._morphT0 = -1;
        var r = this._root;
        r.style.transition = "none";
        r.style.opacity = "1";
        r.style.visibility = "visible";
        this._content.style.transition = "none";
        this._content.style.opacity = "0";
        this._img.removeAttribute("src");
        if (url) this._img.src = url;
        this._img.style.display = url ? "block" : "none";
        this._setTitle(TITLE_1);
        this._title.className = "iv-text";
        this._clock.className = "iv-text";
        this._clock.textContent = formatClock(this.totalMs);
        this.phase = "black";
        if (audio && audio.url) this._loadAudio(audio);
        window.addEventListener("resize", this._onResize);
        this._timer = setInterval(() => this.update(), TICK_MS);
        this.update();
    }

    // Is this cue's intermission the one on screen?
    isRunning(id) { return this.active && this.id === id; }

    // Back to the stage: ms = fade time (0 = at once, default CLEAR_MS).
    stop(ms) {
        if (!this.active) return;
        this._clearTimers();
        this._cancelAudio();       // not started yet: it never will; playing: it continues
        window.removeEventListener("resize", this._onResize);
        this.phase = "";
        this.id = null;
        ms = ms == null ? CLEAR_MS : Math.max(0, +ms || 0);
        var r = this._root;
        r.style.transition = ms > 0 ? "opacity " + ms + "ms linear" : "none";
        r.style.opacity = "0";
        this._hideTimer = setTimeout(() => {
            this._hideTimer = null;
            if (!this.active) { r.style.visibility = "hidden"; this._img.removeAttribute("src"); }
        }, ms);
    }

    // test hook: jump forward in time
    skip(ms) {
        this._offset += Math.max(0, +ms || 0);
        this.update();
    }

    update() {
        if (!this.active) return;
        var el = this._elapsed();
        if (this.phase === "black") {
            if (el < INTERMISSION_BLACK_MS) return;
            this.phase = "count";
            var c = this._content;
            c.style.transition = "opacity " + SHOW_MS + "ms ease-out";
            c.style.opacity = "1";
            this._fit();
        }
        if (this.phase === "end" || this.phase === "done") {
            if (this.phase === "end" && el >= INTERMISSION_BLACK_MS + this.totalMs + END_MS) {
                this.phase = "done";
                this._clearTimers();
            }
            return;
        }
        var rem = this.remaining;
        this._clock.textContent = formatClock(rem);
        this._tickAudio();
        if (this.phase === "count" && rem <= this.totalMs * WARN_FRAC) {
            this.phase = "warn";
            this._morphT0 = el;
            this._fit(TITLE_2);
            this._clock.className = "iv-text iv-blink-timer";
        }
        if (this._morphT0 >= 0) this._morph(el - this._morphT0);
        if (this.phase === "warn" && rem <= this.totalMs * FINAL_FRAC) {
            this.phase = "final";
            this._clock.className = "iv-text iv-red";
        }
        if (rem <= 0) {
            if (this._morphT0 >= 0) this._morph(MORPH_MS);   // jumped over the morph
            this.phase = "end";
            this._clock.textContent = formatClock(0);
            var c2 = this._content;
            c2.style.transition = "opacity " + END_MS + "ms linear";
            c2.style.opacity = "0";
        }
    }

    // AUDIO ■ while waiting: the INTERVALLO audio will not start.
    cancelAudio() { this._cancelAudio(); }

    // ---- internals -----------------------------------------------------
    _elapsed() { return this.now() - this._t0 + this._offset; }
    _countdownSecs() { return Math.max(0, this._elapsed() - INTERMISSION_BLACK_MS) / 1000; }

    // Read the audio duration first (metadata only), then wait for its start time.
    _loadAudio(audio) {
        var a = { url: audio.url, file: audio.file || "", volume: audio.volume, dur: NaN,
                  before: Math.max(0, +audio.before || 0), state: "load", probe: null };
        this._au = a;
        try {
            var p = new Audio();
            p.preload = "metadata";
            a.probe = p;
            p.addEventListener("loadedmetadata", () => {
                if (this._au !== a) return;
                var d = p.duration;
                this._releaseProbe(a);
                if (!Number.isFinite(d) || d <= 0) { this._audioError(a, "durata non leggibile"); return; }
                a.dur = d;
                a.state = "wait";
                this._tickAudio();
            });
            p.addEventListener("error", () => {
                if (this._au !== a) return;
                this._releaseProbe(a);
                this._audioError(a, "file non leggibile");
            });
            p.src = a.url;
        } catch (err) { this._audioError(a, err && err.message || String(err)); }
    }

    _audioError(a, why) {
        a.state = "error";
        try { this.onError("intervallo audio: " + a.file + " (" + why + ")", this.id); } catch (e) { /* ignore */ }
    }

    _releaseProbe(a) {
        var p = a.probe;
        a.probe = null;
        if (p) { try { p.removeAttribute("src"); p.load(); } catch (e) { /* ignore */ } }
    }

    // Start the audio when its time has come (only while the countdown runs).
    _tickAudio() {
        var a = this._au;
        if (!a || a.state !== "wait") return;
        if (this.phase !== "count" && this.phase !== "warn" && this.phase !== "final") return;
        var start = intermissionAudioStart(this.totalMs / 60000, a.dur, a.before);
        var now = this._countdownSecs();
        if (now < start) return;
        var at = now - start;                      // seconds into the file (late tick / long file)
        if (at >= a.dur - 0.05) { a.state = "skip"; return; }   // its end is already past
        a.state = "play";
        if (!this.audio) return;
        var url = a.url + (at > 0.15 ? "#t=" + at.toFixed(2) : "");
        try {
            this.audio.play(this.id, url, { mode: "overlay", volume: a.volume, loop: false,
                                            file: a.file, mouth: false });
        } catch (err) { this._audioError(a, err && err.message || String(err)); }
    }

    _cancelAudio() {
        var a = this._au;
        if (!a) return;
        this._releaseProbe(a);
        this._au = null;
    }

    _clearTimers() {
        if (this._timer) { clearInterval(this._timer); this._timer = null; }
        if (this._hideTimer) { clearTimeout(this._hideTimer); this._hideTimer = null; }
    }

    // INTERVALLO -> STIAMO PER RICOMINCIARE: the text grows to the new length,
    // each letter settles (left to right) after a few random glyphs.
    _morph(t) {
        var p = Math.min(1, t / MORPH_MS);
        if (p >= 1) {
            this._morphT0 = -1;
            this._setTitle(TITLE_2);
            this._title.className = "iv-text iv-blink-title";
            return;
        }
        var n = TITLE_2.length;
        var len = Math.round(TITLE_1.length + (n - TITLE_1.length) * Math.min(1, p * 2));
        var out = "";
        for (var i = 0; i < len; i++) {
            var ch = TITLE_2[i];
            var settle = 0.25 + 0.7 * (i / n);
            if (p >= settle || ch === " ") out += ch;
            else out += GLYPHS[(Math.random() * GLYPHS.length) | 0];
        }
        this._setTitle(out);
    }

    _setTitle(txt) {
        if (this._title.textContent !== txt) this._title.textContent = txt;
    }

    // Font sizes: as big as the DISCONNECTED banner allows, never wider than the screen.
    _fit(title) {
        if (!this._built) return;
        var w = window.innerWidth || 1280, h = window.innerHeight || 720;
        var len = (title || (this.phase === "warn" || this.phase === "final" ? TITLE_2 : TITLE_1)).length;
        var fs = Math.min(h * TITLE_VH, (w * 0.92) / (len * MONO_W));
        this._title.style.font = FONT.replace("%", Math.round(fs));
        var ts = Math.min(h * TIMER_VH, (w * 0.9) / (6 * MONO_W));
        this._clock.style.font = FONT.replace("%", Math.round(ts));
    }

    _build() {
        if (this._built) return;
        this._built = true;
        var r = this.container || document.getElementById("intermission-layer");
        if (!r) {
            r = document.createElement("div");
            r.id = "intermission-layer";
            document.body.appendChild(r);
        }
        this.container = r;
        // above image (1100), below the fade-to-black veil (1150)
        r.style.cssText = "position:fixed;top:0;left:0;width:100%;height:100%;z-index:1140;" +
            "pointer-events:none;background:#000;opacity:0;visibility:hidden;overflow:hidden";
        if (!document.getElementById("iv-style")) {
            var st = document.createElement("style");
            st.id = "iv-style";
            st.textContent =
                "#intermission-layer .iv-text{color:" + INK + "}" +
                "@keyframes ivBlinkT{0%,15%{color:" + INK + "}85%,100%{color:" + RED + "}}" +
                "@keyframes ivBlinkC{0%,20%{color:" + INK + "}80%,100%{color:" + RED + "}}" +
                "#intermission-layer .iv-blink-title{animation:ivBlinkT 1.6s ease-in-out infinite alternate}" +
                "#intermission-layer .iv-blink-timer{animation:ivBlinkC 0.7s ease-in-out infinite alternate}" +
                "#intermission-layer .iv-red{color:" + RED + "}";
            document.head.appendChild(st);
        }
        var c = document.createElement("div");
        c.style.cssText = "position:absolute;inset:0;background:#fff;opacity:0";
        var img = document.createElement("img");
        img.alt = "";
        img.style.cssText = "position:absolute;top:" + PAD_TOP + "px;left:50%;transform:translateX(-50%);" +
            "height:33.333vh;max-width:96vw;object-fit:contain;display:none";
        var title = document.createElement("div");
        title.style.cssText = "position:absolute;left:0;right:0;top:calc(50% + " + PAD_TOP + "px);transform:translateY(-50%);" +
            "text-align:center;white-space:nowrap;line-height:1;letter-spacing:0";
        var clock = document.createElement("div");
        clock.style.cssText = "position:absolute;left:0;right:0;top:calc(66% + " + PAD_TOP + "px);text-align:center;" +
            "white-space:nowrap;line-height:1;font-variant-numeric:tabular-nums";
        title.setAttribute("data-testid", "iv-title");
        clock.setAttribute("data-testid", "iv-timer");
        c.appendChild(img); c.appendChild(title); c.appendChild(clock);
        r.appendChild(c);
        this._root = r;
        this._content = c;
        this._img = img;
        this._title = title;
        this._clock = clock;
        this._fit();
    }
}
