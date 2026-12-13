import test from "node:test";
import assert from "node:assert/strict";
import { Sequencer, mediaUrl } from "../../static/js/show/sequencer.js";

function fakes() {
    const calls = [];
    const engine = {
        setLevel(x) { calls.push(["setLevel", x]); },
        setPower(b) { calls.push(["setPower", b]); },
        setChaos(b) { calls.push(["setChaos", b]); },
        setBarHold(i, v) { calls.push(["setBarHold", i, v]); },
    };
    const audio = {
        play(id, url, o) { calls.push(["audio.play", id, url, o]); },
        stopAll() { calls.push(["audio.stopAll"]); },
        stopCue(id) { calls.push(["audio.stopCue", id]); },
    };
    const video = {
        play(id, url, file, vol) { calls.push(["video.play", id, url, file, vol]); },
        stop() { calls.push(["video.stop"]); },
    };
    const image = {
        current: null, visible: false,
        show(url, file) { calls.push(["image.show", url, file]); this.current = file; this.visible = true; },
        hide() { calls.push(["image.hide"]); this.current = null; this.visible = false; },
    };
    const errors = [];
    const counter = { n: 0 };
    const seq = new Sequencer({
        engine, audio, video, image,
        onError: (m, c) => errors.push([m, c]),
        onChange: () => counter.n++,
    });
    return { seq, calls, engine, audio, video, image, errors, counter };
}

function stubFetch(show, status = 200) {
    globalThis.fetch = async () => ({
        ok: status >= 200 && status < 300,
        status,
        json: async () => show,
    });
}

async function setup(events) {
    const f = fakes();
    stubFetch({ version: 1, title: "T", events });
    await f.seq.load();
    f.calls.length = 0;
    return f;
}
const names = (calls) => calls.map((c) => c[0]);
const sets = (calls) => calls.filter((c) => c[0].startsWith("set") && c[0] !== "setBarHold");
const holds = (calls) => calls.filter((c) => c[0] === "setBarHold");
const NOBARS = [null, null, null, null, null, null, null];

test("mediaUrl encodes", () => {
    assert.equal(mediaUrl("a b#.mp3"), "/media/a%20b%23.mp3");
});

test("load failure -> empty events + showError, never throws", async () => {
    const f = fakes();
    globalThis.fetch = async () => { throw new Error("boom"); };
    await f.seq.load();
    assert.deepEqual(f.seq.events, []);
    assert.match(f.seq.showError, /boom/);
    stubFetch({ error: "x" }, 500);
    await f.seq.load();
    assert.deepEqual(f.seq.events, []);
    assert.match(f.seq.showError, /500/);
    stubFetch({ nope: 1 });
    await f.seq.load();
    assert.ok(f.seq.showError);
    assert.ok(f.counter.n > 0);
});

test("load success sets title, clears error", async () => {
    const f = await setup([{ id: "a", type: "level", value: 10 }]);
    assert.equal(f.seq.title, "T");
    assert.equal(f.seq.showError, null);
    assert.equal(f.seq.events.length, 1);
    assert.equal(f.seq.cursor, 0);
});

test("next at end and prev at 0 are no-ops", async () => {
    const f = await setup([{ id: "a", type: "level", value: 10 }]);
    assert.equal(f.seq.prev(), false);
    assert.equal(f.calls.length, 0);
    assert.equal(f.seq.next(), true);
    f.calls.length = 0;
    assert.equal(f.seq.next(), false);
    assert.equal(f.calls.length, 0);
    assert.equal(f.seq.cursor, 1);
    const empty = await setup([]);
    assert.equal(empty.seq.next(), false);
    assert.equal(empty.seq.prev(), false);
});

test("forward level applies level/100 only", async () => {
    const f = await setup([{ id: "a", type: "level", value: 80 }]);
    f.seq.next();
    assert.deepEqual(sets(f.calls), [["setLevel", 0.8]]);
    assert.equal(f.seq.state.level, 80);
});

test("forward primary-field rule: POWER ON re-powers even if state already on", async () => {
    const f = await setup([{ id: "a", type: "power", on: true }]);
    f.seq.next();
    assert.deepEqual(sets(f.calls), [["setPower", true]]);
});

test("power on from off also resets level to 30", async () => {
    const f = await setup([{ id: "a", type: "power", on: false }, { id: "b", type: "power", on: true }]);
    f.seq.next(); f.calls.length = 0;
    f.seq.next();
    assert.deepEqual(sets(f.calls), [["setLevel", 0.3], ["setPower", true]]);
});

test("chaos on / off (off from on resets level)", async () => {
    const f = await setup([{ id: "a", type: "chaos", on: true }, { id: "b", type: "chaos", on: false }]);
    f.seq.next();
    assert.deepEqual(sets(f.calls), [["setChaos", true]]);
    f.calls.length = 0;
    f.seq.next();
    assert.deepEqual(sets(f.calls), [["setLevel", 0.3], ["setChaos", false]]);
});

test("audio_play launches with url/options; audio_stop stops all", async () => {
    const f = await setup([
        { id: "a", type: "audio_play", file: "x y.mp3", mode: "replace", volume: 0.5, loop: true },
        { id: "b", type: "audio_play", file: "z.mp3" },
        { id: "c", type: "audio_stop" },
    ]);
    f.seq.next();
    assert.deepEqual(f.calls.find((c) => c[0] === "audio.play"),
        ["audio.play", "a", "/media/x%20y.mp3", { mode: "replace", volume: 0.5, loop: true, file: "x y.mp3", mouth: true }]);
    f.seq.next();
    assert.deepEqual(f.calls.filter((c) => c[0] === "audio.play")[1][3],
        { mode: "overlay", volume: 1, loop: false, file: "z.mp3", mouth: true });
    f.seq.next();
    assert.ok(names(f.calls).includes("audio.stopAll"));
});

test("video_play / video_stop and image alignment", async () => {
    const f = await setup([
        { id: "i", type: "image_show", file: "p.png" },
        { id: "v", type: "video_play", file: "v.mp4", volume: 0.7 },
        { id: "s", type: "video_stop" },
    ]);
    f.seq.next();
    assert.deepEqual(f.calls.find((c) => c[0] === "image.show"), ["image.show", "/media/p.png", "p.png"]);
    f.calls.length = 0;
    f.seq.next();
    assert.deepEqual(f.calls.find((c) => c[0] === "video.play"), ["video.play", "v", "/media/v.mp4", "v.mp4", 0.7]);
    assert.ok(names(f.calls).includes("image.hide"));
    f.calls.length = 0;
    f.seq.next();
    assert.ok(names(f.calls).includes("video.stop"));
});

test("audio events keep the image", async () => {
    const f = await setup([{ id: "i", type: "image_show", file: "p.png" }, { id: "a", type: "audio_stop" }]);
    f.seq.next(); f.calls.length = 0;
    f.seq.next();
    assert.ok(!names(f.calls).includes("image.hide"));
    assert.ok(!names(f.calls).includes("image.show"));
});

test("undo level/power/chaos applies the full computed state", async () => {
    const f = await setup([
        { id: "a", type: "level", value: 80 },
        { id: "b", type: "chaos", on: true },
        { id: "c", type: "power", on: false },
    ]);
    f.seq.next(); f.seq.next(); f.seq.next();
    f.calls.length = 0;
    f.seq.prev();
    assert.deepEqual(sets(f.calls), [["setLevel", 0.8], ["setPower", true], ["setChaos", true]]);
    assert.deepEqual(f.seq.state, { level: 80, power: true, chaos: true, amazonia: false, bagai: false, image: null, slideshow: null, black: false, intermission: null, bars: NOBARS });
    f.calls.length = 0;
    f.seq.prev(); f.seq.prev();
    assert.deepEqual(sets(f.calls).slice(-3).map((c) => c[1]), [0.5, true, false]);
    assert.equal(f.seq.cursor, 0);
});

test("undo image_show hides, undo image_hide restores image", async () => {
    const f = await setup([
        { id: "i", type: "image_show", file: "p.png" },
        { id: "h", type: "image_hide" },
    ]);
    f.seq.next(); f.seq.next();
    f.calls.length = 0;
    f.seq.prev();
    assert.deepEqual(f.calls.find((c) => c[0] === "image.show"), ["image.show", "/media/p.png", "p.png"]);
    f.calls.length = 0;
    f.seq.prev();
    assert.ok(names(f.calls).includes("image.hide"));
});

test("undo audio_play stops only that cue's voice", async () => {
    const f = await setup([
        { id: "a1", type: "audio_play", file: "a.mp3" },
        { id: "a2", type: "audio_play", file: "b.mp3" },
    ]);
    f.seq.next(); f.seq.next(); f.calls.length = 0;
    f.seq.prev();
    assert.deepEqual(f.calls.filter((c) => c[0].startsWith("audio.stop")), [["audio.stopCue", "a2"]]);
    assert.ok(!names(f.calls).includes("audio.play"));
});

test("undo video_play stops video only if started by that cue", async () => {
    const f = await setup([
        { id: "v1", type: "video_play", file: "a.mp4" },
        { id: "v2", type: "video_play", file: "b.mp4" },
        { id: "x", type: "level", value: 5 },
    ]);
    f.seq.next(); f.seq.next(); f.seq.next(); f.calls.length = 0;
    f.seq.prev();                       // undo level: no video stop
    assert.ok(!names(f.calls).includes("video.stop"));
    f.seq.prev();                       // undo v2 (current video's cue): stop
    assert.equal(f.calls.filter((c) => c[0] === "video.stop").length, 1);
    f.calls.length = 0;
    f.seq.prev();                       // undo v1: not the current video's cue anymore
    assert.ok(!names(f.calls).includes("video.stop"));
    assert.ok(!names(f.calls).includes("video.play"));
});

test("undo video_play after the video ended on its own does not stop", async () => {
    const f = await setup([{ id: "v1", type: "video_play", file: "a.mp4" }]);
    f.seq.next();
    f.seq.videoEnded("v1");
    f.calls.length = 0;
    f.seq.prev();
    assert.ok(!names(f.calls).includes("video.stop"));
});

test("undo audio_stop / video_stop does not restart anything", async () => {
    const f = await setup([
        { id: "a", type: "audio_play", file: "a.mp3" },
        { id: "as", type: "audio_stop" },
        { id: "v", type: "video_play", file: "v.mp4" },
        { id: "vs", type: "video_stop" },
    ]);
    f.seq.next(); f.seq.next(); f.seq.next(); f.seq.next(); f.calls.length = 0;
    f.seq.prev(); f.seq.prev();
    assert.ok(!names(f.calls).includes("audio.play"));
    assert.ok(!names(f.calls).includes("video.play"));
    assert.ok(!names(f.calls).includes("audio.stopAll"));
});

test("goto applies full state and stops all media", async () => {
    const f = await setup([
        { id: "a", type: "level", value: 70 },
        { id: "b", type: "image_show", file: "p.png" },
        { id: "c", type: "audio_play", file: "a.mp3" },
    ]);
    f.seq.goto(2);
    assert.equal(f.seq.cursor, 2);
    assert.deepEqual(f.seq.state, { level: 70, power: true, chaos: false, amazonia: false, bagai: false, image: "p.png", slideshow: null, black: false, intermission: null, bars: NOBARS });
    assert.ok(names(f.calls).includes("audio.stopAll"));
    assert.ok(names(f.calls).includes("video.stop"));
    assert.ok(!names(f.calls).includes("audio.play"));
    f.seq.goto(99);
    assert.equal(f.seq.cursor, 3);
    f.seq.goto(-4);
    assert.equal(f.seq.cursor, 0);
    f.seq.goto("abc");
    assert.equal(f.seq.cursor, 0);
});

test("reload clamps cursor, applies state, does not touch media", async () => {
    const f = await setup([
        { id: "a", type: "level", value: 70 },
        { id: "b", type: "level", value: 20 },
        { id: "c", type: "audio_play", file: "a.mp3" },
    ]);
    f.seq.next(); f.seq.next(); f.seq.next();
    stubFetch({ version: 1, title: "N", events: [{ id: "a", type: "level", value: 33 }] });
    f.calls.length = 0;
    await f.seq.reload();
    assert.equal(f.seq.cursor, 1);
    assert.equal(f.seq.title, "N");
    assert.equal(f.seq.state.level, 33);
    assert.deepEqual(f.calls.filter((c) => c[0] === "setLevel"), [["setLevel", 0.33]]);
    assert.ok(!names(f.calls).some((n) => n.startsWith("audio.") || n.startsWith("video.")));
});

test("reload failure keeps previous events and sets showError", async () => {
    const f = await setup([{ id: "a", type: "level", value: 70 }]);
    f.seq.next();
    globalThis.fetch = async () => { throw new Error("down"); };
    await f.seq.reload();
    assert.equal(f.seq.events.length, 1);
    assert.equal(f.seq.cursor, 1);
    assert.match(f.seq.showError, /down/);
});

test("onChange fires after every action", async () => {
    const f = await setup([{ id: "a", type: "level", value: 70 }, { id: "b", type: "level", value: 20 }]);
    const c0 = f.counter.n;
    f.seq.next(); f.seq.prev(); f.seq.goto(1);
    assert.equal(f.counter.n, c0 + 3);
    f.seq.stopAllMedia();
    assert.equal(f.counter.n, c0 + 4);
});

test("media failures are reported, not thrown", async () => {
    const f = await setup([{ id: "a", type: "audio_play", file: "a.mp3" }, { id: "b", type: "video_play" }]);
    f.audio.play = () => { throw new Error("bad audio"); };
    f.seq.next();
    assert.match(f.errors[0][0], /bad audio/);
    assert.equal(f.errors[0][1], "a");
    f.seq.next();
    assert.equal(f.errors[1][1], "b");
    assert.equal(f.seq.cursor, 2);
});

test("bar forward: setBarHold only for the event bar / changed bars", async () => {
    const f = await setup([
        { id: "b1", type: "bar", bar: 2, value: 70 },
        { id: "b2", type: "bar", bar: 2, value: 70 },
        { id: "b3", type: "bar", bar: 5, value: 10 },
        { id: "r1", type: "bar_release", bar: 2 },
        { id: "r0", type: "bar_release", bar: 0 },
    ]);
    f.seq.next();
    assert.deepEqual(holds(f.calls), [["setBarHold", 1, 70]]);
    f.calls.length = 0; f.seq.next();
    assert.deepEqual(holds(f.calls), [["setBarHold", 1, 70]]);
    f.calls.length = 0; f.seq.next();
    assert.deepEqual(holds(f.calls), [["setBarHold", 4, 10]]);
    f.calls.length = 0; f.seq.next();
    assert.deepEqual(holds(f.calls), [["setBarHold", 1, null]]);
    f.calls.length = 0; f.seq.next();
    assert.deepEqual(holds(f.calls), [0, 1, 2, 3, 4, 5, 6].map((i) => ["setBarHold", i, null]));
    assert.deepEqual(f.seq.state.bars, NOBARS);
});

test("bar undo and goto apply the full bars state", async () => {
    const f = await setup([
        { id: "b1", type: "bar", bar: 1, value: 30 },
        { id: "b2", type: "bar", bar: 3, value: 60 },
        { id: "r1", type: "bar_release", bar: 1 },
    ]);
    f.seq.next(); f.seq.next(); f.seq.next();
    f.calls.length = 0;
    f.seq.prev();
    assert.deepEqual(holds(f.calls).map((c) => c[2]), [30, null, 60, null, null, null, null]);
    f.calls.length = 0;
    f.seq.prev(); f.seq.prev();
    assert.ok(holds(f.calls).slice(-7).every((c) => c[2] === null));
    f.calls.length = 0;
    f.seq.goto(2);
    assert.deepEqual(holds(f.calls).map((c) => c[2]), [30, null, 60, null, null, null, null]);
    f.calls.length = 0;
    await f.seq.reload();
    assert.deepEqual(holds(f.calls).map((c) => c[2]), [30, null, 60, null, null, null, null]);
});

test("engine without setBarHold is tolerated", async () => {
    const f = fakes();
    delete f.engine.setBarHold;
    stubFetch({ version: 1, title: "T", events: [{ id: "b", type: "bar", bar: 1, value: 5 }] });
    await f.seq.load();
    f.seq.next(); f.seq.prev(); f.seq.goto(1);
    assert.deepEqual(f.errors, []);
});

test("audio.play receives mouth flag", async () => {
    const f = await setup([
        { id: "a1", type: "audio_play", file: "a.mp3" },
        { id: "a2", type: "audio_play", file: "b.mp3", mouth: false },
        { id: "a3", type: "audio_play", file: "c.mp3", mouth: true },
    ]);
    f.seq.next(); f.seq.next(); f.seq.next();
    const plays = f.calls.filter((c) => c[0] === "audio.play");
    assert.deepEqual(plays.map((c) => c[3].mouth), [true, false, true]);
});

test("bar event clears a visible image", async () => {
    const f = await setup([
        { id: "i", type: "image_show", file: "p.png" },
        { id: "b", type: "bar", bar: 1, value: 5 },
    ]);
    f.seq.next(); f.calls.length = 0; f.seq.next();
    assert.ok(names(f.calls).includes("image.hide"));
});
