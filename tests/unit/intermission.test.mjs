// INTERVALLO (intermission): state, validation, sequencer wiring, clock format.
import test from "node:test";
import assert from "node:assert/strict";
import { applyEvent, computeState, DEFAULT_STATE, validateEvent, describeEvent,
         intermissionMinutes } from "../../static/js/show/state.js";
import { Sequencer } from "../../static/js/show/sequencer.js";
import { formatClock } from "../../static/js/show/intermission.js";

const S = (o = {}) => ({ ...DEFAULT_STATE, ...o });
const IV = { id: "i1", type: "intermission", file: "logo.png", minutes: 12 };

test("intermission: clears image/slideshow/black, ended by display events only", () => {
    const s = applyEvent(S({ image: "x.png", black: true,
                             slideshow: { id: "s", files: ["a.png"], interval: 5 } }), IV);
    assert.equal(s.image, null);
    assert.equal(s.slideshow, null);
    assert.equal(s.black, false);
    assert.deepEqual(s.intermission, { id: "i1", file: "logo.png", minutes: 12 });
    // engine state untouched
    assert.equal(s.level, DEFAULT_STATE.level);
    assert.equal(s.power, true);
    // audio, video_stop and fade_black keep it (fade_black goes over it)
    for (const t of ["audio_play", "audio_stop", "video_stop", "fade_black"])
        assert.ok(applyEvent(s, { type: t, file: "a.mp3" }).intermission, t);
    assert.equal(applyEvent(s, { type: "fade_black" }).black, true);
    for (const ev of [{ type: "level", value: 40 }, { type: "power", on: true }, { type: "image_show", file: "c.png" },
                      { type: "slideshow", id: "z", files: ["a.png"] }, { type: "slideshow_stop" },
                      { type: "image_hide" }, { type: "video_play", file: "v.mp4" }, { type: "outage" },
                      { type: "disconnect" }, { type: "bar", bar: 1, value: 3 }])
        assert.equal(applyEvent(s, ev).intermission, null, ev.type);
    // a second INTERVALLO replaces the first
    assert.equal(applyEvent(s, { id: "i2", type: "intermission", file: "b.png" }).intermission.id, "i2");
    // no file: nothing to show
    assert.equal(applyEvent(S(), { id: "i3", type: "intermission" }).intermission, null);
    assert.equal(computeState([IV, { id: "l", type: "level", value: 9 }], 1).intermission.minutes, 12);
});

test("intermission: minutes default/clamp, validation, describe", () => {
    assert.equal(intermissionMinutes({}), 10);
    assert.equal(intermissionMinutes({ minutes: 0.01 }), 0.1);
    assert.equal(intermissionMinutes({ minutes: 999 }), 180);
    assert.deepEqual(validateEvent(IV), []);
    assert.deepEqual(validateEvent({ id: "a", type: "intermission", file: "a.jpg" }), []);
    assert.deepEqual(validateEvent({ id: "a", type: "intermission" }), ["file mancante"]);
    assert.deepEqual(validateEvent({ id: "a", type: "intermission", file: "a.mp3" }),
        ["file: estensione non valida per image"]);
    for (const bad of [0, 181, "10", true])
        assert.deepEqual(validateEvent({ id: "a", type: "intermission", file: "a.png", minutes: bad }),
            ["minutes deve essere un numero di minuti 0.1..180"]);
    assert.equal(describeEvent(IV), "INTERVALLO 12 min — logo.png");
    assert.equal(describeEvent({ type: "intermission", file: "a.png" }), "INTERVALLO 10 min — a.png");
});

test("formatClock: MM:SS rounded up", () => {
    assert.equal(formatClock(600000), "10:00");
    assert.equal(formatClock(599001), "10:00");
    assert.equal(formatClock(59000), "00:59");
    assert.equal(formatClock(500), "00:01");
    assert.equal(formatClock(0), "00:00");
    assert.equal(formatClock(-5), "00:00");
    assert.equal(formatClock(125 * 60000), "125:00");
});

// ---------------------------------------------------------------- sequencer
function fakes() {
    const calls = [];
    const engine = { setLevel() {}, setPower() {}, setChaos() {}, setBarHold() {} };
    const media = { play() {}, stop() { calls.push(["video.stop"]); }, stopAll() {}, stopCue() {} };
    const image = {
        current: null, visible: false, slideKey: null,
        show(url, file) { this.current = file; this.visible = true; },
        hide() { calls.push(["image.hide"]); this.current = null; this.visible = false; },
        preload(url) { calls.push(["image.preload", url]); },
    };
    const iv = {
        active: false, id: null,
        start(url, file, minutes, id) { calls.push(["iv.start", url, file, minutes, id]); this.active = true; this.id = id; },
        stop(ms) { calls.push(["iv.stop", ms]); this.active = false; this.id = null; },
        isRunning(id) { return this.active && this.id === id; },
    };
    const seq = new Sequencer({ engine, audio: media, video: media, image, intermission: iv,
                                onError: () => {}, onChange: () => {} });
    return { seq, calls, iv };
}
async function setup(events) {
    const f = fakes();
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ events }) });
    await f.seq.load();
    f.calls.length = 0;
    return f;
}
const only = (calls, prefix) => calls.filter((c) => c[0].startsWith(prefix));

test("sequencer: INTERVALLO starts, stops video, survives audio, ends on a display cue", async () => {
    const f = await setup([IV, { id: "a", type: "audio_stop" }, { id: "l", type: "level", value: 60 }]);
    f.seq.next();
    assert.deepEqual(only(f.calls, "iv."), [["iv.start", "/media/logo.png", "logo.png", 12, "i1"]]);
    assert.deepEqual(only(f.calls, "video.stop"), [["video.stop"]]);
    f.calls.length = 0;
    f.seq.next();                                    // audio: untouched
    assert.deepEqual(only(f.calls, "iv."), []);
    f.seq.next();                                    // level: ends it (default fade)
    assert.deepEqual(only(f.calls, "iv."), [["iv.stop", null]]);
    f.calls.length = 0;
    f.seq.prev();                                    // undo: not running any more -> restarts
    assert.deepEqual(only(f.calls, "iv.start").length, 1);
    f.calls.length = 0;
    f.seq.prev();                                    // undo audio: same cue still running -> continues
    assert.deepEqual(only(f.calls, "iv."), []);
    f.seq.prev();                                    // undo INTERVALLO: off at once
    assert.deepEqual(only(f.calls, "iv."), [["iv.stop", 0]]);
});

test("sequencer: re-executing INTERVALLO always restarts the countdown; preloads its image", async () => {
    const f = fakes();
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ events: [IV, { ...IV, id: "i2" }] }) });
    await f.seq.load();
    assert.deepEqual(only(f.calls, "image.preload"), [["image.preload", "/media/logo.png"]]);
    f.calls.length = 0;
    f.seq.next();
    f.seq.next();
    assert.deepEqual(only(f.calls, "iv.start").map((c) => c[4]), ["i1", "i2"]);
});
