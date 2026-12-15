// v0.99n: VOLUME AUDIO (audio_volume) and GLITCH (glitch) — GENIE/05-show.md §24.
import test from "node:test";
import assert from "node:assert/strict";
import { applyEvent, computeState, describeEvent, validateEvent, validateShow, effectiveAudioVolume,
         glitchSecs, glitchSoft, GLITCH_SECS, GLITCH_SOFT_DEF, VISUAL_EVENTS, DEFAULT_STATE } from "../../static/js/show/state.js";
import { Sequencer } from "../../static/js/show/sequencer.js";

const A = (id, file, volume, extra) => ({ id, type: "audio_play", file, volume, ...(extra || {}) });
const V = (id, volume, file) => (file ? { id, type: "audio_volume", volume, file } : { id, type: "audio_volume", volume });

test("audio_volume / glitch: validation", () => {
    assert.deepEqual(validateEvent(V("v", 0.4, "a.mp3")), []);
    assert.deepEqual(validateEvent(V("v", 0)), []);
    assert.deepEqual(validateEvent({ id: "v", type: "audio_volume" }), ["volume deve essere 0..1"]);
    assert.deepEqual(validateEvent(V("v", 1.5)), ["volume deve essere 0..1"]);
    assert.deepEqual(validateEvent(V("v", "0.5")), ["volume deve essere 0..1"]);
    assert.deepEqual(validateEvent(V("v", 0.5, "a.png")), ["file: estensione non valida per audio"]);
    assert.deepEqual(validateEvent(V("v", 0.5, "x/a.mp3")), ["file: solo nome, senza percorso"]);
    assert.deepEqual(validateEvent({ id: "v", type: "audio_volume", volume: 0.5, file: "" }), ["file: nome mancante"]);
    assert.deepEqual(validateEvent({ id: "g", type: "glitch" }), []);
    assert.deepEqual(validateEvent({ id: "g", type: "glitch", duration: 0.2 }), []);
    assert.deepEqual(validateEvent({ id: "g", type: "glitch", duration: 10 }), []);
    for (const d of [0.1, 11, "1", true])
        assert.deepEqual(validateEvent({ id: "g", type: "glitch", duration: d }),
                         ["duration deve essere un numero di secondi 0.2..10"]);
    assert.deepEqual(validateShow({ events: [V("v", 0.3), { id: "g", type: "glitch", with_prev: true }] }), []);
    assert.deepEqual(validateEvent({ id: "g", type: "glitch", strength: "soft" }), []);
    assert.deepEqual(validateEvent({ id: "g", type: "glitch", strength: "strong" }), []);
    for (const st of ["debole", "", true, 1])
        assert.deepEqual(validateEvent({ id: "g", type: "glitch", strength: st }), ["strength deve essere soft o strong"]);
});

test("audio_volume / glitch: describe, duration, no state change", () => {
    assert.equal(describeEvent(V("v", 0.4, "liscio.mp3")), "VOLUME AUDIO liscio.mp3 → 0.4");
    assert.equal(describeEvent(V("v", 0.2)), "VOLUME AUDIO tutti gli audio → 0.2");
    assert.equal(describeEvent({ id: "g", type: "glitch" }), "GLITCH forte (1.5 s)");
    assert.equal(describeEvent({ id: "g", type: "glitch", duration: 3 }), "GLITCH forte (3 s)");
    assert.equal(describeEvent({ id: "g", type: "glitch", strength: "soft" }), "GLITCH debole (0.6 s)");
    assert.equal(describeEvent({ id: "g", type: "glitch", strength: "soft", duration: 1 }), "GLITCH debole (1 s)");
    assert.equal(glitchSecs({ strength: "soft" }), GLITCH_SOFT_DEF);
    assert.equal(glitchSoft({ strength: "soft" }), true);
    assert.equal(glitchSoft({ strength: "strong" }), false);
    assert.equal(glitchSoft({}), false);
    assert.equal(glitchSecs({}), GLITCH_SECS.def);
    assert.equal(glitchSecs({ duration: 99 }), GLITCH_SECS.max);
    assert.equal(VISUAL_EVENTS.has("audio_volume"), false);
    assert.equal(VISUAL_EVENTS.has("glitch"), false);
    // neither touches the persistent state: an image / black stays
    const s0 = computeState([{ id: "i", type: "image_show", file: "a.png" }, { id: "b", type: "fade_black" }], 2);
    assert.deepEqual(applyEvent(s0, V("v", 0.3)), s0);
    assert.deepEqual(applyEvent(s0, { id: "g", type: "glitch" }), s0);
    assert.deepEqual(applyEvent(DEFAULT_STATE, { id: "g", type: "glitch" }), { ...DEFAULT_STATE });
});

test("effectiveAudioVolume: base, overrides by file / all, cursor, intermission", () => {
    const evs = [A("a", "x.mp3", 0.05), A("b", "y.mp3"), V("v1", 0.6, "x.mp3"), V("v2", 0.2),
                 V("v3", 0.9, "y.mp3"), { id: "i", type: "intermission", file: "p.png", audio: "x.mp3", audio_volume: 0.7 }];
    assert.equal(effectiveAudioVolume(evs, 1, "a", "x.mp3"), 0.05);
    assert.equal(effectiveAudioVolume(evs, 2, "b", "y.mp3"), 1);           // no volume = 1
    assert.equal(effectiveAudioVolume(evs, 3, "a", "x.mp3"), 0.6);
    assert.equal(effectiveAudioVolume(evs, 3, "b", "y.mp3"), 1);           // other file untouched
    assert.equal(effectiveAudioVolume(evs, 4, "a", "x.mp3"), 0.2);         // no file = all
    assert.equal(effectiveAudioVolume(evs, 4, "b", "y.mp3"), 0.2);
    assert.equal(effectiveAudioVolume(evs, 5, "b", "y.mp3"), 0.9);
    assert.equal(effectiveAudioVolume(evs, 5, "a", "x.mp3"), 0.2);
    assert.equal(effectiveAudioVolume(evs, 6, "i", "x.mp3"), 0.7);         // after the INTERVALLO cue
    assert.equal(effectiveAudioVolume(evs, 6, "zz", "x.mp3"), null);       // unknown cue
    // a VOLUME AUDIO before the audio_play does not apply to it
    assert.equal(effectiveAudioVolume([V("v", 0.1), A("a", "x.mp3", 0.8)], 2, "a", "x.mp3"), 0.8);
});

// ---------------------------------------------------------------- sequencer
function fakes() {
    const calls = [];
    const voices = [];
    const engine = { setLevel() {}, setPower() {}, setChaos() {}, setBarHold() {} };
    const audio = {
        voices,
        play(id, url, o) { voices.push({ cueId: id, file: o.file, volume: o.volume }); calls.push(["play", id]); },
        stopAll() { voices.length = 0; },
        stopCue(id) { for (let i = voices.length - 1; i >= 0; i--) if (voices[i].cueId === id) voices.splice(i, 1); },
        setCueVolume(id, v) { voices.forEach((x) => { if (x.cueId === id) x.volume = v; }); calls.push(["setCueVolume", id, v]); },
        setFileVolume(f, v) { voices.forEach((x) => { if (!f || x.file === f) x.volume = v; }); calls.push(["setFileVolume", f, v]); },
        status() { return voices.map((x) => ({ cueId: x.cueId, file: x.file })); },
    };
    const video = { play() {}, stop() {} };
    const image = { current: null, visible: false, show() {}, hide() {} };
    const glitch = {
        active: false, last: null,
        start(ms, o) { this.active = true; this.last = ms; this.soft = !!(o && o.soft); calls.push(["glitch.start", ms]); },
        stop() { this.active = false; calls.push(["glitch.stop"]); },
    };
    const errors = [];
    const seq = new Sequencer({ engine, audio, video, image, glitch, onError: (m) => errors.push(m) });
    return { seq, calls, voices, glitch, errors };
}

function stub(events) {
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ version: 1, events }) });
}

test("sequencer: VOLUME AUDIO forward, undo, reload", async () => {
    const evs = [A("a", "x.mp3", 0.05), A("b", "y.mp3", 1), V("v1", 0.6, "x.mp3"), V("v2", 0.3), V("v3", 0.9, "x.mp3")];
    const f = fakes();
    stub(evs);
    await f.seq.load();
    f.seq.next(); f.seq.next();
    const vol = (id) => f.voices.find((x) => x.cueId === id).volume;
    f.seq.next();                                   // x.mp3 -> 0.6
    assert.equal(vol("a"), 0.6); assert.equal(vol("b"), 1);
    f.seq.next();                                   // all -> 0.3
    assert.equal(vol("a"), 0.3); assert.equal(vol("b"), 0.3);
    f.seq.next();                                   // x.mp3 -> 0.9
    assert.equal(vol("a"), 0.9); assert.equal(vol("b"), 0.3);
    f.seq.prev();                                   // back to 0.3 / 0.3
    assert.equal(vol("a"), 0.3); assert.equal(vol("b"), 0.3);
    f.seq.prev();                                   // back to 0.6 / 1
    assert.equal(vol("a"), 0.6); assert.equal(vol("b"), 1);
    f.seq.prev();                                   // back to the cue volumes
    assert.equal(vol("a"), 0.05); assert.equal(vol("b"), 1);
    assert.equal(f.voices.length, 2);               // nothing restarted or stopped
    // reload: the running voices follow the show at the cursor (here: v1 executed)
    f.seq.next();
    evs[2] = V("v1", 0.45, "x.mp3");
    stub(evs);
    await f.seq.reload();
    assert.equal(vol("a"), 0.45);
    assert.deepEqual(f.errors, []);
});

test("sequencer: VOLUME AUDIO with nothing playing is harmless", async () => {
    const f = fakes();
    stub([V("v", 0.5, "x.mp3"), A("a", "x.mp3", 0.8)]);
    await f.seq.load();
    f.seq.next(); f.seq.next();
    assert.equal(f.voices[0].volume, 0.8);          // set before the play: not applied
    assert.deepEqual(f.errors, []);
});

test("sequencer: GLITCH starts with its duration, undo / goto stop it, state untouched", async () => {
    const f = fakes();
    stub([{ id: "l", type: "level", value: 70 }, { id: "g", type: "glitch", duration: 2 },
          { id: "h", type: "glitch" }, A("a", "x.mp3", 1, { with_prev: true })]);
    await f.seq.load();
    f.seq.next();
    const s = { ...f.seq.state };
    f.seq.next();
    assert.equal(f.glitch.last, 2000);
    assert.equal(f.glitch.soft, false);
    assert.equal(f.glitch.active, true);
    assert.deepEqual(f.seq.state, s);
    f.seq.prev();
    assert.equal(f.glitch.active, false);
    f.seq.next(); f.seq.next();                     // default 1.5 s, together with an audio
    assert.equal(f.glitch.last, 1500);
    assert.equal(f.voices.length, 1);
    f.seq.goto(1);
    assert.equal(f.glitch.active, false);
});

test("sequencer: soft GLITCH passes the strength and its shorter default", async () => {
    const f = fakes();
    stub([{ id: "g", type: "glitch", strength: "soft" }, { id: "h", type: "glitch", strength: "soft", duration: 1 }]);
    await f.seq.load();
    f.seq.next();
    assert.equal(f.glitch.last, 600);
    assert.equal(f.glitch.soft, true);
    f.seq.next();
    assert.equal(f.glitch.last, 1000);
});
