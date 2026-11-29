import test from "node:test";
import assert from "node:assert/strict";
import { applyEvent, computeState, DEFAULT_STATE, validateEvent, describeEvent } from "../../static/js/show/state.js";
import { Sequencer } from "../../static/js/show/sequencer.js";
import { KPIEngine, heartRateBand } from "../../static/js/engine.js";

const S = (o = {}) => ({ ...DEFAULT_STATE, ...o });

test("amazonia: on/off, keeps level, excludes chaos", () => {
    let s = applyEvent(S({ level: 70, chaos: true }), { type: "amazonia", on: true });
    assert.equal(s.amazonia, true);
    assert.equal(s.chaos, false);
    assert.equal(s.level, 70);                  // no RESET_LEVEL
    s = applyEvent(s, { type: "level", value: 20 });
    assert.equal(s.level, 20);                  // level still selectable
    assert.equal(s.amazonia, true);
    s = applyEvent(s, { type: "chaos", on: true });
    assert.equal(s.amazonia, false);
    assert.equal(s.chaos, true);
    s = applyEvent(S({ amazonia: true, level: 40 }), { type: "amazonia", on: false });
    assert.equal(s.amazonia, false);
    assert.equal(s.level, 40);
    assert.equal(applyEvent(S({ image: "x.png" }), { type: "amazonia", on: true }).image, null);
});

test("disconnect: power off, image removed, rest kept", () => {
    const s = applyEvent(S({ image: "x.png", amazonia: true, level: 60 }), { type: "disconnect" });
    assert.equal(s.power, false);
    assert.equal(s.image, null);
    assert.equal(s.amazonia, true);
    assert.equal(s.level, 60);
    // POWER ON afterwards behaves as after a POWER OFF
    assert.equal(applyEvent(s, { type: "power", on: true }).level, 30);
});

test("validation and descriptions of the new fields", () => {
    assert.deepEqual(validateEvent({ id: "a", type: "amazonia", on: true }), []);
    assert.deepEqual(validateEvent({ id: "a", type: "amazonia" }), ["on deve essere true/false"]);
    assert.deepEqual(validateEvent({ id: "d", type: "disconnect" }), []);
    assert.deepEqual(validateEvent({ id: "v", type: "video_play", file: "a.mkv", muted: true }), []);
    assert.deepEqual(validateEvent({ id: "v", type: "video_play", file: "a.mkv", muted: 1 }), ["muted deve essere true/false"]);
    assert.equal(describeEvent({ type: "amazonia", on: true }), "AMAZZONIA ON");
    assert.equal(describeEvent({ type: "disconnect" }), "DISCONNECTED");
    assert.equal(describeEvent({ type: "video_play", file: "a.mkv", muted: true }), "VIDEO ▶ a.mkv (muto)");
});

function fakes() {
    const calls = [];
    const engine = {
        setLevel(x) { calls.push(["setLevel", x]); }, setPower(b) { calls.push(["setPower", b]); },
        setChaos(b) { calls.push(["setChaos", b]); }, setAmazon(b) { calls.push(["setAmazon", b]); },
        setBarHold() {},
    };
    const audio = { play(id) { calls.push(["audio.play", id]); }, stopAll() { calls.push(["audio.stopAll"]); },
                    stopCue(id) { calls.push(["audio.stopCue", id]); } };
    const video = { play(id, url, file, vol, opts) { calls.push(["video.play", id, opts]); },
                    stop() { calls.push(["video.stop"]); } };
    const image = { current: null, visible: false,
                    show(url, file) { calls.push(["image.show", file]); this.current = file; this.visible = true; },
                    hide() { calls.push(["image.hide"]); this.current = null; this.visible = false; } };
    return { calls, seq: new Sequencer({ engine, audio, video, image }) };
}

async function setup(events) {
    const f = fakes();
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ version: 1, title: "T", events }) });
    await f.seq.load();
    f.calls.length = 0;
    return f;
}

test("sequencer: amazonia forward/undo drives engine.setAmazon", async () => {
    const f = await setup([{ id: "a", type: "amazonia", on: true }]);
    f.seq.next();
    assert.deepEqual(f.calls.filter((c) => c[0] === "setAmazon"), [["setAmazon", true]]);
    f.calls.length = 0;
    f.seq.prev();
    assert.deepEqual(f.calls.filter((c) => c[0] === "setAmazon"), [["setAmazon", false]]);
});

test("sequencer: disconnect stops video, hides image, keeps audio; undo restarts nothing", async () => {
    const f = await setup([
        { id: "au", type: "audio_play", file: "a.mp3" },
        { id: "v", type: "video_play", file: "v.mkv" },
        { id: "i", type: "image_show", file: "p.png" },
        { id: "d", type: "disconnect" },
    ]);
    f.seq.next(); f.seq.next(); f.seq.next();
    f.calls.length = 0;
    f.seq.next();
    const n = f.calls.map((c) => c[0]);
    assert.ok(n.includes("video.stop"));
    assert.ok(n.includes("image.hide"));
    assert.ok(!n.includes("audio.stopAll"));
    assert.deepEqual(f.calls.filter((c) => c[0] === "setPower"), [["setPower", false]]);
    f.calls.length = 0;
    f.seq.prev();
    const u = f.calls.map((c) => c[0]);
    assert.ok(!u.includes("video.play"));
    assert.deepEqual(f.calls.filter((c) => c[0] === "setPower"), [["setPower", true]]);
    assert.ok(u.includes("image.show"));      // image comes back with the state
});

test("sequencer: video muted option is passed to the player", async () => {
    const f = await setup([{ id: "v", type: "video_play", file: "v.mkv", muted: true },
                           { id: "w", type: "video_play", file: "w.mkv" }]);
    f.seq.next(); f.seq.next();
    assert.deepEqual(f.calls.filter((c) => c[0] === "video.play"),
                     [["video.play", "v", { muted: true, hold: false }], ["video.play", "w", { muted: false, hold: false }]]);
});

test("engine: amazonia raises bars, lowers pressure, keeps heart rate, no wobble on trend", () => {
    const mk = (am) => {
        const e = new KPIEngine();
        e.level = e.targetLevel = 0.5;
        e.amazon = e.targetAmazon = am;
        return e;
    };
    const avg = (am, f, n = 200) => { const e = mk(am); let s = 0; for (let i = 0; i < n; i++) s += f(e.tick()); return s / n; };
    const barMean = (k) => k.bars.reduce((a, b) => a + b, 0) / 7;
    assert.ok(avg(1, barMean) - avg(0, barMean) > 10);
    assert.ok(avg(0, (k) => k.bpSys) - avg(1, (k) => k.bpSys) > 4);
    assert.ok(avg(0, (k) => k.bpDia) - avg(1, (k) => k.bpDia) > 2);
    const e = mk(1), b = heartRateBand(50);
    for (let i = 0; i < 20; i++) { const hr = e.tick().heartRate; assert.ok(hr >= b.lo - 1e-9 && hr <= b.hi + 1e-9); }
    // trend: with a big wobble forced on, the amazon line ignores it
    const t = mk(1);
    t._wobTrend = () => 1000;
    for (let i = 0; i < 50; i++) { const r = t.sampleTrend(0.05); assert.ok(Math.abs(r.throughputA - 50) <= 8); }
    // live toggles exclude each other
    const k = new KPIEngine();
    k.toggleChaos(); k.toggleAmazon();
    assert.equal(k.targetChaos, 0); assert.equal(k.targetAmazon, 1);
    k.toggleChaos();
    assert.equal(k.targetAmazon, 0);
});
