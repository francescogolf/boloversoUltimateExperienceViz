// Sequencer: cursor over the show's events; applies pure state (state.js)
// to engine/image and launches media. Semantics: GENIE/05-show.md §2.
// No DOM access at import time (importable in Node for unit tests).

import { applyEvent, computeState, audioDrivesMouth, isLinked, DEFAULT_STATE } from "./state.js";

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

    // Re-read the show; cursor clamped; full state applied; media untouched.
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
        } catch (err) {
            this.showError = "Impossibile caricare lo show: " + (err && err.message || err);
            if (!keep) { this.events = []; this.title = ""; }
        }
        this.cursor = Math.max(0, Math.min(this.cursor, this.events.length));
        this.state = computeState(this.events, this.cursor);
        this._applyFull(this.state);
        this._changed();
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
        try {
            // only changed fields + the event's primary field
            var t = ev && ev.type;
            if (newS.level !== prevS.level || t === "level" ||
                (t === "power" && ev.on === true && Number.isFinite(ev.level))) e.setLevel(newS.level / 100);
            if (newS.power !== prevS.power || t === "power" || t === "disconnect") e.setPower(newS.power);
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
        this._alignImage(newS.image, ev && ev.id);
        this._media(ev);
    }

    // ArrowLeft: undo the whole last GROUP; media of each undone event is stopped,
    // then the full computed state is applied once.
    prev() {
        if (this.cursor <= 0) return false;
        do {
            this.cursor--;
            this._undoMedia(this.events[this.cursor]);
        } while (this.cursor > 0 && isLinked(this.events[this.cursor]));
        this.state = computeState(this.events, this.cursor);
        this._applyFull(this.state);
        this._changed();
        return true;
    }

    _undoMedia(ev) {
        if (ev) {
            try {
                if (ev.type === "audio_play") {
                    this.audio.stopCue(ev.id);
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
        this._alignImage(s.image);
    }

    _alignImage(file, cueId) {
        var im = this.image;
        if (!im) return;
        try {
            if (file) {
                if (im.current !== file || !im.visible) im.show(mediaUrl(file), file, cueId);
            } else {
                im.hide();
            }
        } catch (err) { this._err("image: " + (err && err.message || err), null); }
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
                    break;
                case "video_play":
                    if (!this._okFile(ev)) return;
                    this._videoCue = ev.id;
                    // muted: the video's own sound is off, audio already playing continues
                    this.video.play(ev.id, mediaUrl(ev.file), ev.file, ev.volume === undefined ? 1 : ev.volume,
                                    { muted: ev.muted === true, hold: ev.end === "hold" });
                    break;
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
        if (ev && ev.type === "image_show" && typeof ev.file === "string" && ev.file &&
            this.image && typeof this.image.preload === "function") {
            try { this.image.preload(mediaUrl(ev.file)); } catch (e) { /* ignore */ }
        }
    }
}
