// v0.99i: SLIDESHOW / FINE SLIDESHOW, SFUMA A NERO, BLACKOUT (outage).
import test from "node:test";
import assert from "node:assert/strict";
import { applyEvent, computeState, DEFAULT_STATE, validateEvent, describeEvent,
         slideInterval, fadeBlackSecs } from "../../static/js/show/state.js";
import { Sequencer } from "../../static/js/show/sequencer.js";
import { KPIEngine } from "../../static/js/engine.js";

const S = (o = {}) => ({ ...DEFAULT_STATE, ...o });
const SS = { id: "s1", type: "slideshow", files: ["a.png", "b.jpg"], interval: 2 };

test("slideshow: state, replaced by image/slideshow, stopped by display events only", () => {
    let s = applyEvent(S({ image: "x.png" }), SS);
    assert.equal(s.image, null);
    assert.deepEqual(s.slideshow, { id: "s1", files: ["a.png", "b.jpg"], interval: 2 });
    // audio events, video_stop, fade_black keep it running
    for (const t of ["audio_play", "audio_stop", "video_stop", "fade_black"])
        assert.ok(applyEvent(s, { type: t, file: "a.mp3" }).slideshow, t);
    for (const ev of [{ type: "slideshow_stop" }, { type: "image_hide" }, { type: "image_show", file: "c.png" },
                      { type: "level", value: 40 }, { type: "video_play", file: "v.mp4" }, { type: "outage" },
                      { type: "disconnect" }, { type: "bar", bar: 1, value: 3 }])
        assert.equal(applyEvent(s, ev).slideshow, null, ev.type);
    assert.equal(applyEvent(s, { type: "image_show", file: "c.png" }).image, "c.png");
    const s2 = applyEvent(s, { id: "s2", type: "slideshow", files: ["z.png"] });
    assert.deepEqual(s2.slideshow, { id: "s2", files: ["z.png"], interval: 5 });
    // the event's array is copied
    const evf = { id: "s3", type: "slideshow", files: ["q.png"] };
    const s3 = applyEvent(S(), evf);
    evf.files.push("r.png");
    assert.deepEqual(s3.slideshow.files, ["q.png"]);
});

test("fade_black: black until a display event; image/slideshow kept underneath", () => {
    const s = applyEvent(S({ image: "x.png" }), { type: "fade_black", duration: 4 });
    assert.equal(s.black, true);
    assert.equal(s.image, "x.png");
    for (const t of ["audio_play", "audio_stop", "video_stop", "fade_black"])
        assert.equal(applyEvent(s, { type: t }).black, true, t);
    for (const ev of [{ type: "level", value: 2 }, { type: "power", on: true }, { type: "image_show", file: "y.png" },
                      { type: "image_hide" }, SS, { type: "slideshow_stop" }, { type: "video_play", file: "v.mp4" },
                      { type: "outage" }, { type: "disconnect" }, { type: "chaos", on: true }])
        assert.equal(applyEvent(s, ev).black, false, ev.type);
});

test("outage: power on with the POWER ON level rule, removes image/slideshow/black", () => {
    const off = S({ power: false, level: 70, image: "x.png", black: true });
    let s = applyEvent(off, { type: "outage" });
    assert.equal(s.power, true);
    assert.equal(s.level, 30);
    assert.equal(s.image, null);
    assert.equal(s.black, false);
    assert.equal(applyEvent(off, { type: "outage", level: 66 }).level, 66);
    assert.equal(applyEvent(S({ level: 70 }), { type: "outage" }).level, 70);   // already on: kept
    s = computeState([{ type: "disconnect" }, { type: "outage", level: 80 }], 2);
    assert.equal(s.power, true);
    assert.equal(s.level, 80);
});

test("validation and description", () => {
    assert.deepEqual(validateEvent({ id: "a", ...SS }), []);
    assert.deepEqual(validateEvent({ id: "a", type: "slideshow", files: ["a.png"] }), []);
    assert.deepEqual(validateEvent({ id: "a", type: "slideshow", files: [] }), ["files: scegliere almeno un'immagine"]);
    assert.deepEqual(validateEvent({ id: "a", type: "slideshow" }), ["files: scegliere almeno un'immagine"]);
    assert.deepEqual(validateEvent({ id: "a", type: "slideshow", files: ["a.mp3", "x/b.png", ""] }),
        ["files[1]: estensione non valida per image", "files[2]: solo nome, senza percorso", "files[3]: nome mancante"]);
    for (const bad of [0.2, 4000, "5", true])
        assert.deepEqual(validateEvent({ id: "a", type: "slideshow", files: ["a.png"], interval: bad }),
            ["interval deve essere un numero di secondi 0.5..3600"]);
    assert.deepEqual(validateEvent({ id: "a", type: "slideshow_stop" }), []);
    assert.deepEqual(validateEvent({ id: "a", type: "fade_black" }), []);
    assert.deepEqual(validateEvent({ id: "a", type: "fade_black", duration: 0 }), []);
    for (const bad of [-1, 61, "3"])
        assert.deepEqual(validateEvent({ id: "a", type: "fade_black", duration: bad }),
            ["duration deve essere un numero di secondi 0..60"]);
    assert.deepEqual(validateEvent({ id: "a", type: "outage" }), []);
    assert.deepEqual(validateEvent({ id: "a", type: "outage", level: 0 }), ["level deve essere un intero 1..100"]);
    assert.equal(describeEvent(SS), "SLIDESHOW 2 immagini ogni 2 s");
    assert.equal(describeEvent({ type: "slideshow", files: ["a.png"] }), "SLIDESHOW 1 immagine ogni 5 s");
    assert.equal(describeEvent({ type: "slideshow_stop" }), "FINE SLIDESHOW");
    assert.equal(describeEvent({ type: "fade_black" }), "SFUMA A NERO (3 s)");
    assert.equal(describeEvent({ type: "outage", level: 40 }), "BLACKOUT → 40");
    assert.equal(slideInterval({ interval: 0.1 }), 0.5);
    assert.equal(fadeBlackSecs({ duration: 1.5 }), 1.5);
});

// ---------------------------------------------------------------- sequencer
function fakes() {
    const calls = [];
    const engine = {
        setLevel(x) { calls.push(["setLevel", x]); },
        setPower(b, fast) { calls.push(["setPower", b, !!fast]); },
        cutPower() { calls.push(["cutPower"]); },
        setChaos() {}, setBarHold() {},
    };
    const media = { play() {}, stop() { calls.push(["video.stop"]); }, stopAll() {}, stopCue() {} };
    const image = {
        current: null, visible: false, slideKey: null, slideIndex: -1,
        show(url, file) { calls.push(["image.show", file]); this.current = file; this.visible = true; this.slideKey = null; },
        slideshow(urls, files, ms, id, key) { calls.push(["image.slideshow", files, ms, key]); this.slideKey = key; this.visible = true; },
        hide() { calls.push(["image.hide"]); this.current = null; this.visible = false; this.slideKey = null; },
        preload(url) { calls.push(["image.preload", url]); },
    };
    const black = {
        on: false,
        fadeIn(ms) { calls.push(["black.fadeIn", ms]); this.on = true; },
        clear() { calls.push(["black.clear"]); this.on = false; },
        set(on) { calls.push(["black.set", on]); this.on = on; },
    };
    const outage = {
        active: false, opts: null,
        start(o) { calls.push(["outage.start"]); this.active = true; this.opts = o; o.onCut(); },
        finish() { calls.push(["outage.finish"]); if (this.active) { this.active = false; this.opts.onRecover(); } },
        abort() { calls.push(["outage.abort"]); this.active = false; },
    };
    const seq = new Sequencer({ engine, audio: media, video: media, image, black, outage,
                                onError: () => {}, onChange: () => {} });
    return { seq, calls, image, black, outage };
}

async function setup(events) {
    const f = fakes();
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ events }) });
    await f.seq.load();
    f.calls.length = 0;
    return f;
}
const only = (calls, prefix) => calls.filter((c) => c[0].startsWith(prefix));

test("sequencer: slideshow starts once, survives audio, stopped by FINE SLIDESHOW", async () => {
    const f = await setup([SS, { id: "a", type: "audio_play", file: "a.mp3" }, { id: "x", type: "slideshow_stop" }]);
    f.seq.next();
    assert.deepEqual(only(f.calls, "image.slideshow"),
        [["image.slideshow", ["a.png", "b.jpg"], 2000, "s1@2:a.png|b.jpg"]]);
    f.calls.length = 0;
    f.seq.next();                                     // audio: slideshow untouched
    assert.deepEqual(only(f.calls, "image."), []);
    f.seq.next();
    assert.deepEqual(only(f.calls, "image.hide"), [["image.hide"]]);
    f.calls.length = 0;
    f.seq.prev();                                     // undo stop: slideshow back
    assert.equal(only(f.calls, "image.slideshow").length, 1);
});

test("sequencer: image_show over a slideshow replaces it even with the same file", async () => {
    const f = await setup([SS, { id: "i", type: "image_show", file: "a.png" }]);
    f.seq.next();
    f.image.current = "a.png";                        // slide a.png on screen
    f.calls.length = 0;
    f.seq.next();
    assert.deepEqual(only(f.calls, "image.show"), [["image.show", "a.png"]]);
});

test("sequencer: preloads the first image of the next slideshow", async () => {
    const f = fakes();
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ events: [SS] }) });
    await f.seq.load();
    assert.deepEqual(only(f.calls, "image.preload"), [["image.preload", "/media/a.png"]]);
});

test("sequencer: fade_black uses the event duration; cleared by a display event; undo is instant", async () => {
    const f = await setup([{ id: "b", type: "fade_black", duration: 4.5 }, { id: "a", type: "audio_stop" },
                           { id: "l", type: "level", value: 60 }]);
    f.seq.next();
    assert.deepEqual(only(f.calls, "black."), [["black.fadeIn", 4500]]);
    f.calls.length = 0;
    f.seq.next();
    assert.deepEqual(only(f.calls, "black."), []);
    f.seq.next();
    assert.deepEqual(only(f.calls, "black."), [["black.clear"]]);
    f.calls.length = 0;
    f.seq.prev();
    assert.deepEqual(only(f.calls, "black."), [["black.fadeIn", 0]]);
    f.calls.length = 0;
    f.seq.goto(0);
    assert.deepEqual(only(f.calls, "black."), [["black.set", false]]);
});

test("sequencer: outage cuts power, restores it via the effect (fast), not at once", async () => {
    const f = await setup([{ id: "d", type: "disconnect" }, { id: "o", type: "outage", level: 75 },
                           { id: "a", type: "audio_play", file: "z.mp3", with_prev: true }]);
    f.seq.next();
    f.calls.length = 0;
    f.seq.next();                                     // outage + linked audio
    assert.ok(f.outage.active, "audio in the same group must not end the effect");
    assert.deepEqual(f.calls.filter((c) => c[0] === "setPower"), []);
    assert.ok(f.calls.some((c) => c[0] === "cutPower"));
    assert.ok(f.calls.some((c) => c[0] === "video.stop"));
    assert.deepEqual(f.calls.filter((c) => c[0] === "setLevel"), [["setLevel", 0.75]]);
    f.outage.finish();
    assert.deepEqual(f.calls.filter((c) => c[0] === "setPower"), [["setPower", true, true]]);
});

test("sequencer: a display cue during the blackout finishes it (power back); undo aborts", async () => {
    const f = await setup([{ id: "o", type: "outage" }, { id: "l", type: "level", value: 20 }]);
    f.seq.next();
    f.calls.length = 0;
    f.seq.next();
    assert.equal(f.outage.active, false);
    assert.ok(f.calls.some((c) => c[0] === "outage.finish"));
    assert.ok(f.calls.some((c) => c[0] === "setPower" && c[1] === true));
    f.seq.prev();                                     // back to "after outage": no effect restart
    f.calls.length = 0;
    f.seq.prev();
    assert.ok(!f.calls.some((c) => c[0] === "outage.start"));
    f.seq.next();
    f.calls.length = 0;
    f.seq.prev();                                     // undo while running: abort, state applied
    assert.ok(f.calls.some((c) => c[0] === "outage.abort"));
    assert.ok(f.calls.some((c) => c[0] === "setPower" && c[1] === true));
});

// ---------------------------------------------------------------- engine
test("engine: cutPower is instant; fast power-on reaches full power in ~1.5 s", () => {
    const e = new KPIEngine();
    for (let i = 0; i < 60; i++) e.step(1 / 60);
    e.cutPower();
    assert.equal(e.power, 0);
    assert.equal(e.targetPower, 0);
    e.setPower(true, true);
    assert.equal(e.isConnecting(), true);
    let t = 0;
    while (e.power < 1 && t < 5) { e.step(1 / 60); t += 1 / 60; }
    assert.equal(e.power, 1);
    assert.ok(t < 2.0, "fast power on took " + t.toFixed(2) + " s");
    // a normal power on stays slow
    e.cutPower();
    e.setPower(true);
    for (let i = 0; i < 120; i++) e.step(1 / 60);
    assert.ok(e.power < 0.5, "normal ramp unchanged: " + e.power);
});
