// Sequencer: cursor over the show's events; applies pure state (state.js)
// to engine/image and launches media. Semantics: GENIE/05-show.md §2.
// No DOM access at import time (importable in Node for unit tests).

import { applyEvent, computeState, audioDrivesMouth, isLinked, DEFAULT_STATE,
         VISUAL_EVENTS, slideInterval, fadeBlackSecs, glitchSecs, glitchSoft,
         effectiveAudioVolume } from "./state.js";

export function mediaUrl(file) {
    return "/media/" + encodeURIComponent(file);
}

export class Sequencer {
    constructor(opts) {
        opts = opts || {};
        this.engine = opts.engine;
        this.audio = opts.audio;
        this.video = opts.video;
        this.image = opts.image;
        this.black = opts.black || null;     // BlackLayer (fade to black)
        this.outage = opts.outage || null;   // OutageFX (blackout effect)
        this.intermission = opts.intermission || null;   // IntermissionLayer (INTERVALLO)
        this.glitch = opts.glitch || null;   // GlitchFX (GLITCH, v0.99n)
        this.onError = opts.onError || function () {};
        this.onChange = opts.onChange || function () {};
        this.events = [];
        this.title = "";
        this.cursor = 0;
        this.state = { ...DEFAULT_STATE };
        this.showError = null;
        this._videoCue = null;     // id of the cue that started the current video
    }

    get total() { return this.events.length; }

    // ---- loading -------------------------------------------------------
    async load() { return this._load(false); }

    // Re-read the show; cursor clamped; full state applied; media untouched
    // except for the volume of the audio already playing, which follows the new show.
    // On failure while reloading, the previous events are kept (live safety).
    async reload() { return this._load(true); }

    async _load(keep) {
        try {
            var res = await fetch("/api/show", { cache: "no-store" });
            if (!res.ok) {
                var msg = "HTTP " + res.status;
                try { var j = await res.json(); if (j && j.error) msg += ": " + j.error; } catch (e) { /* ignore */ }
                throw new Error(msg);
            }
            var data = await res.json();
            if (!data || !Array.isArray(data.events)) throw new Error("show non valido");
            this.events = data.events;
            this.title = typeof data.title === "string" ? data.title : "";
            this.showError = null;
            if (keep) { this.cursor = Math.min(this.cursor, this.events.length); this._syncVolumes(); }
        } catch (err) {
            this.showError = "Impossibile caricare lo show: " + (err && err.message || err);
            if (!keep) { this.events = []; this.title = ""; }
        }
        this.cursor = Math.max(0, Math.min(this.cursor, this.events.length));
        this.state = computeState(this.events, this.cursor);
        this._applyFull(this.state);
        this._changed();
    }

    // Running voices <- the volume the show gives them at the current cursor: their
    // cue's volume, overridden by the VOLUME AUDIO cues executed after it (v0.99n).
    // Used after a reload (§22) and after an undo.
    _syncVolumes() {
        var a = this.audio;
        if (!a || typeof a.setCueVolume !== "function" || typeof a.status !== "function") return;
        try {
            var seen = {};
            var list = a.status();
            for (var i = 0; i < list.length; i++) {
                var v = list[i];
                if (seen[v.cueId]) continue;
                seen[v.cueId] = true;
                var vol = effectiveAudioVolume(this.events, this.cursor, v.cueId, v.file);
                if (vol != null) a.setCueVolume(v.cueId, vol);
            }
        } catch (err) { this._err("audio: " + (err && err.message || err), null); }
    }

    // ---- actions -------------------------------------------------------
    // ArrowRight: execute the next cue GROUP (an event plus the following ones
    // marked with_prev), in order, as one step.
    next() {
        if (this.cursor >= this.events.length) return false;
        do {
            this._stepForward();
        } while (this.cursor < this.events.length && isLinked(this.events[this.cursor]));
        this._changed();
        return true;
    }

    _stepForward() {
        var ev = this.events[this.cursor];
        var prevS = this.state;
        var newS = applyEvent(prevS, ev);
        this.cursor++;
        this.state = newS;
        var e = this.engine;
        var t = ev && ev.type;
        // a display cue during a blackout ends it at once
        if (VISUAL_EVENTS.has(t)) this._outageStop(true);
        try {
            // only changed fields + the event's primary field
            if (newS.level !== prevS.level || t === "level" ||
                (t === "power" && ev.on === true && Number.isFinite(ev.level))) e.setLevel(newS.level / 100);
            if (newS.power !== prevS.power || t === "power" || t === "disconnect" || t === "outage") e.setPower(newS.power);
            if (newS.chaos !== prevS.chaos || t === "chaos") e.setChaos(newS.chaos);
            if ((newS.amazonia !== prevS.amazonia || t === "amazonia") && typeof e.setAmazon === "function")
                e.setAmazon(newS.amazonia);
            if ((newS.bagai !== prevS.bagai || t === "bagai") && typeof e.setBagai === "function")
                e.setBagai(newS.bagai);
            if (typeof e.setBarHold === "function") {
                for (var i = 0; i < newS.bars.length; i++) {
                    var isEvBar = (t === "bar" && ev.bar === i + 1) ||
                                  (t === "bar_release" && (ev.bar === 0 || ev.bar === i + 1));
                    if (newS.bars[i] !== prevS.bars[i] || isEvBar) e.setBarHold(i, newS.bars[i]);
                }
            }
        } catch (err) { this._err("engine: " + (err && err.message || err), ev && ev.id); }
        this._alignImage(newS, ev && ev.id);
        this._alignBlack(newS.black, newS.black && !prevS.black ? fadeBlackSecs(ev) * 1000 : null);
        this._alignIntermission(newS, t === "intermission", null);
        this._media(ev);
    }

    // ArrowLeft: undo the whole last GROUP; media of each undone event is stopped,
    // then the full computed state is applied once.
    prev() {
        if (this.cursor <= 0) return false;
        this._outageStop(false);
        do {
            this.cursor--;
            this._undoMedia(this.events[this.cursor]);
        } while (this.cursor > 0 && isLinked(this.events[this.cursor]));
        this.state = computeState(this.events, this.cursor);
        this._applyFull(this.state);
        this._syncVolumes();               // an undone VOLUME AUDIO gives the old volume back
        this._changed();
        return true;
    }

    _undoMedia(ev) {
        if (ev) {
            try {
                if (ev.type === "audio_play" || ev.type === "intermission") {
                    this.audio.stopCue(ev.id);         // INTERVALLO: its audio (§23)
                } else if (ev.type === "glitch") {
                    if (this.glitch) this.glitch.stop();
                } else if (ev.type === "video_play" && this._videoCue === ev.id) {
                    this.video.stop();
                    this._videoCue = null;
                }
                // audio_stop / video_stop undone: nothing is restarted
            } catch (err) { this._err("media: " + (err && err.message || err), ev.id); }
        }
    }

    goto(i) {
        i = Math.max(0, Math.min(Math.floor(Number(i)) || 0, this.events.length));
        // never land inside a group: go to its first event
        while (i > 0 && i < this.events.length && isLinked(this.events[i])) i--;
        this.cursor = i;
        this._outageStop(false);
        if (this.glitch) { try { this.glitch.stop(); } catch (err) { /* ignore */ } }
        this.state = computeState(this.events, i);
        this._applyFull(this.state);
        this.stopAllMedia(true);
        this._changed();
    }

    stopAllMedia(silent) {
        try { this.audio.stopAll(); } catch (err) { this._err("audio: " + (err && err.message || err), null); }
        try { this.video.stop(); } catch (err) { this._err("video: " + (err && err.message || err), null); }
        this._videoCue = null;
        if (!silent) this._changed();
    }

    // video finished by itself / was torn down: forget its cue
    videoEnded(cueId) {
        if (cueId == null || this._videoCue === cueId) this._videoCue = null;
    }

    // ---- internals -----------------------------------------------------
    _applyFull(s) {
        try {
            this.engine.setLevel(s.level / 100);
            this.engine.setPower(s.power);
            this.engine.setChaos(s.chaos);
            if (typeof this.engine.setAmazon === "function") this.engine.setAmazon(!!s.amazonia);
            if (typeof this.engine.setBagai === "function") this.engine.setBagai(!!s.bagai);
            if (typeof this.engine.setBarHold === "function") {
                for (var i = 0; i < s.bars.length; i++) this.engine.setBarHold(i, s.bars[i]);
            }
        } catch (err) { this._err("engine: " + (err && err.message || err), null); }
        this._alignImage(s);
        this._alignBlack(s.black, 0);
        this._alignIntermission(s, false, 0);
    }

    // INTERVALLO screen <- state. fresh: the cue was just executed (always
    // restarts); otherwise the one already running for the same cue continues
    // (undo of a later cue). ms: fade time when it goes away (null = default).
    _alignIntermission(s, fresh, ms) {
        var iv = this.intermission;
        if (!iv) return;
        try {
            var it = s.intermission;
            if (it) {
                if (fresh || !iv.isRunning(it.id)) {
                    var au = it.audio ? { url: mediaUrl(it.audio), file: it.audio,
                                          volume: it.audioVolume, before: it.audioBefore } : null;
                    iv.start(mediaUrl(it.file), it.file, it.minutes, it.id, au);
                }
            } else if (iv.active) {
                iv.stop(ms);
            }
        } catch (err) { this._err("intervallo: " + (err && err.message || err), null); }
    }

    // Image layer <- state: single image, slideshow or nothing.
    _alignImage(s, cueId) {
        var im = this.image;
        if (!im) return;
        try {
            var ss = s.slideshow, file = s.image;
            if (ss && typeof im.slideshow === "function") {
                var key = ss.id + "@" + ss.interval + ":" + ss.files.join("|");
                if (im.slideKey !== key) {
                    im.slideshow(ss.files.map(mediaUrl), ss.files, ss.interval * 1000, ss.id, key);
                }
            } else if (file) {
                if (im.current !== file || !im.visible || im.slideKey) im.show(mediaUrl(file), file, cueId);
            } else {
                im.hide();
            }
        } catch (err) { this._err("image: " + (err && err.message || err), null); }
    }

    // Black veil <- state. ms: fade time when turning black (null = default).
    _alignBlack(on, ms) {
        var b = this.black;
        if (!b) return;
        try {
            if (on) { if (!b.on) b.fadeIn(ms == null ? 0 : ms); }
            else if (b.on) { if (ms === 0) b.set(false); else b.clear(); }
        } catch (err) { this._err("black: " + (err && err.message || err), null); }
    }

    // End a running blackout effect (forward cue: finish; undo/goto: abort).
    _outageStop(forward) {
        var o = this.outage;
        if (!o || !o.active) return;
        try { if (forward) o.finish(); else o.abort(); } catch (err) { /* ignore */ }
    }

    _media(ev) {
        if (!ev) return;
        try {
            switch (ev.type) {
                case "audio_play":
                    if (!this._okFile(ev)) return;
                    this.audio.play(ev.id, mediaUrl(ev.file), {
                        mode: ev.mode === "replace" ? "replace" : "overlay",
                        volume: ev.volume === undefined ? 1 : ev.volume,
                        loop: !!ev.loop,
                        file: ev.file,
                        mouth: audioDrivesMouth(ev),
                    });
                    break;
                case "audio_stop":
                    this.audio.stopAll();
                    // an INTERVALLO audio still waiting will not start either
                    if (this.intermission && typeof this.intermission.cancelAudio === "function")
                        this.intermission.cancelAudio();
                    break;
                case "audio_volume":
                    if (typeof this.audio.setFileVolume === "function")
                        this.audio.setFileVolume(ev.file || null, ev.volume);
                    break;
                case "glitch":
                    if (this.glitch) this.glitch.start(glitchSecs(ev) * 1000, { soft: glitchSoft(ev) });
                    break;
                case "video_play":
                    if (!this._okFile(ev)) return;
                    this._videoCue = ev.id;
                    // muted: the video's own sound is off, audio already playing continues
                    this.video.play(ev.id, mediaUrl(ev.file), ev.file, ev.volume === undefined ? 1 : ev.volume,
                                    { muted: ev.muted === true, hold: ev.end === "hold" });
                    break;
                case "outage":
                    this.video.stop();
                    this._videoCue = null;
                    this._startOutage();
                    break;
                case "intermission":
                case "disconnect":
                case "video_stop":
                    this.video.stop();
                    this._videoCue = null;
                    break;
                default:
                    break;
            }
        } catch (err) { this._err("media: " + (err && err.message || err), ev.id); }
    }

    // Blackout: power to 0 at once, 5 s of fault, the "UPS" brings the screen
    // back on the DISCONNECTED dashboard (power stays off).
    _startOutage() {
        var e = this.engine;
        var cut = function () { if (typeof e.cutPower === "function") e.cutPower(); else e.setPower(false); };
        if (this.outage && typeof this.outage.start === "function") this.outage.start({ onCut: cut });
        else cut();
    }

    _okFile(ev) {
        if (typeof ev.file === "string" && ev.file) return true;
        this._err("file mancante nel cue " + ev.id, ev.id);
        return false;
    }

    _err(msg, cueId) {
        try { this.onError(msg, cueId == null ? null : cueId); } catch (e) { /* ignore */ }
    }

    _changed() {
        this._preloadNext();
        try { this.onChange(); } catch (e) { /* ignore */ }
    }

    // Decode the next cue's image in advance so it appears without delay.
    _preloadNext() {
        var ev = this.events[this.cursor];
        if (!ev || !this.image || typeof this.image.preload !== "function") return;
        var f = ev.type === "image_show" || ev.type === "intermission" ? ev.file :
                ev.type === "slideshow" && Array.isArray(ev.files) ? ev.files[0] : null;
        if (typeof f === "string" && f) {
            try { this.image.preload(mediaUrl(f)); } catch (e) { /* ignore */ }
        }
    }
}
