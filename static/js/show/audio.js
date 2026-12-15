// AudioManager: one HTMLAudioElement per voice. Never throws.

const MAX_VOICES = 8;

// 0..1; missing or not a number -> 1 (full).
export function clampVolume(x) {
    var vol = Number(x);
    return Number.isFinite(vol) ? Math.max(0, Math.min(1, vol)) : 1;
}

function release(el) {
    try { el.pause(); } catch (e) { /* ignore */ }
    try { el.removeAttribute("src"); el.load(); } catch (e) { /* ignore */ }
}

export class AudioManager {
    constructor(opts) {
        this.voices = [];                 // [{cueId, file, el, loop}]
        this.onError = (opts && opts.onError) || function () {};
        this.onChange = (opts && opts.onChange) || function () {};
        // Web Audio (optional): every voice is routed element -> destination (and -> mouthInput).
        this.audioCtx = (opts && opts.audioCtx) || null;
        this.mouthInput = (opts && opts.mouthInput) || null;
    }

    // Route the element through Web Audio. On ANY failure the element keeps plain playback
    // (createMediaElementSource only takes over the element once it succeeds).
    _wire(v, mouth) {
        var ctx = this.audioCtx;
        if (!ctx) return;
        var src = null;
        try {
            src = ctx.createMediaElementSource(v.el);
            src.connect(ctx.destination);
            v.src = src;
            if (mouth && this.mouthInput) src.connect(this.mouthInput);
        } catch (err) {
            if (src && !v.src) {
                // routed but not connected to the destination: reconnect, never go silent
                try { src.connect(ctx.destination); v.src = src; } catch (e2) { /* ignore */ }
            }
        }
    }

    // opts: {mode:'overlay'|'replace', volume:0..1, loop:bool, file}
    play(cueId, url, opts) {
        opts = opts || {};
        try {
            if (opts.mode === "replace") this.stopAll();
            while (this.voices.length >= MAX_VOICES) this._remove(this.voices[0]);
            var el = new Audio();
            el.preload = "auto";
            var v = {
                cueId: cueId,
                file: opts.file || decodeURIComponent(String(url).split("/").pop()),
                el: el,
                loop: !!opts.loop,
                blocked: false,           // play() refused by the autoplay policy
                src: null,                // MediaElementAudioSourceNode (Web Audio) or null
            };
            el.volume = clampVolume(opts.volume);
            el.loop = v.loop;
            el.addEventListener("ended", () => this._remove(v));
            el.addEventListener("error", () => {
                if (this.voices.indexOf(v) < 0) return;   // already released
                var code = el.error && el.error.code;
                this._remove(v);
                this.onError("audio error: " + v.file + (code ? " (code " + code + ")" : ""), cueId);
            });
            this._wire(v, opts.mouth !== false);
            el.src = url;
            this.voices.push(v);
            this._start(v);
            this.onChange();
        } catch (err) {
            this.onError("audio exception: " + (err && err.message || err), cueId);
        }
    }

    // play(); if the browser refuses it for lack of a user gesture on the stage
    // (NotAllowedError) the voice is KEPT as blocked and starts at the first
    // click/key on the stage (resumeBlocked). Other failures remove the voice.
    _start(v) {
        var ctx = this.audioCtx;
        if (v.src && ctx && ctx.state === "suspended") {
            // a routed element is silent while the context is suspended: try to resume it
            try { var rp = ctx.resume(); if (rp && rp.catch) rp.catch(function () {}); } catch (e) { /* ignore */ }
        }
        var p;
        try { p = v.el.play(); } catch (err) { p = Promise.reject(err); }
        if (!p || typeof p.catch !== "function") return;
        p.then(() => {
            if (v.blocked) { v.blocked = false; this.onChange(); }
        }, (err) => {
            if (this.voices.indexOf(v) < 0) return;
            var name = err && err.name || String(err);
            if (name === "NotAllowedError") {
                if (!v.blocked) {
                    v.blocked = true;
                    this.onError("audio bloccato dal browser: " + v.file +
                        " — parte al primo clic o tasto sulla finestra del palco", v.cueId);
                    this.onChange();
                }
                return;
            }
            if (name === "AbortError") return;      // stopped while starting
            this._remove(v);
            this.onError("audio play rejected: " + v.file + " (" + name + ")", v.cueId);
        });
    }

    // Called from a user gesture on the stage: start every blocked voice.
    resumeBlocked() {
        var list = this.voices.filter((v) => v.blocked);
        for (var i = 0; i < list.length; i++) this._start(list[i]);
    }

    get blockedCount() {
        var n = 0;
        for (var i = 0; i < this.voices.length; i++) if (this.voices[i].blocked) n++;
        return n;
    }

    _remove(v) {
        var i = this.voices.indexOf(v);
        if (i >= 0) this.voices.splice(i, 1);
        if (v.src) {
            try { v.src.disconnect(); } catch (e) { /* ignore */ }
            v.src = null;
        }
        release(v.el);
    }

    stopAll() {
        var list = this.voices.slice();
        for (var i = 0; i < list.length; i++) this._remove(list[i]);
        if (list.length) this.onChange();
    }

    stopCue(cueId) {
        var list = this.voices.filter((v) => v.cueId === cueId);
        for (var i = 0; i < list.length; i++) this._remove(list[i]);
        if (list.length) this.onChange();
    }

    // Change the volume of the voices already playing for a cue (show saved in the editor).
    setCueVolume(cueId, volume) {
        for (var i = 0; i < this.voices.length; i++) {
            if (this.voices[i].cueId === cueId) this.voices[i].el.volume = clampVolume(volume);
        }
    }

    // v0.99n VOLUME AUDIO: voices of `file` (null/"" = every voice) to `volume`, at once.
    setFileVolume(file, volume) {
        for (var i = 0; i < this.voices.length; i++) {
            if (!file || this.voices[i].file === file) this.voices[i].el.volume = clampVolume(volume);
        }
    }

    status() {
        return this.voices.map((v) => {
            var d = v.el.duration;
            return {
                cueId: v.cueId,
                file: v.file,
                t: Math.round((v.el.currentTime || 0) * 10) / 10,
                dur: Number.isFinite(d) ? Math.round(d * 10) / 10 : null,
                loop: v.loop,
                blocked: v.blocked,
            };
        });
    }
}
