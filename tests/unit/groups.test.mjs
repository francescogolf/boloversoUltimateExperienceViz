// Cue groups (with_prev): model helpers + sequencer behaviour, with fakes.
import test from "node:test";
import assert from "node:assert/strict";
import { isLinked, groupBounds, validateShow } from "../../static/js/show/state.js";
import { Sequencer } from "../../static/js/show/sequencer.js";

const E = [
    { id: "a", type: "level", value: 80 },
    { id: "b", type: "audio_play", file: "x.mp3", with_prev: true },
    { id: "c", type: "image_show", file: "p.png", with_prev: true },
    { id: "d", type: "level", value: 20 },
    { id: "e", type: "video_play", file: "v.mkv" },
];

function make() {
    const calls = [];
    const rec = (n) => (...a) => calls.push([n, ...a]);
    const image = { current: null, visible: false,
        show(u, f) { calls.push(["image.show", f]); this.current = f; this.visible = true; },
        hide() { calls.push(["image.hide"]); this.current = null; this.visible = false; } };
    const seq = new Sequencer({
        engine: { setLevel: rec("setLevel"), setPower: rec("setPower"), setChaos: rec("setChaos"), setBarHold() {} },
        audio: { play: rec("audio.play"), stopAll: rec("audio.stopAll"), stopCue: rec("audio.stopCue") },
        video: { play: rec("video.play"), stop: rec("video.stop") },
        image,
    });
    seq.events = E;
    return { seq, calls };
}

test("isLinked / groupBounds", () => {
    assert.equal(isLinked(E[0]), false);
    assert.equal(isLinked(E[1]), true);
    assert.equal(isLinked({ with_prev: "yes" }), false);
    assert.deepEqual(groupBounds(E, 0), [0, 3]);
    assert.deepEqual(groupBounds(E, 2), [0, 3]);
    assert.deepEqual(groupBounds(E, 3), [3, 4]);
    assert.deepEqual(groupBounds(E, 4), [4, 5]);
    assert.deepEqual(groupBounds([], 0), [0, 0]);
});

test("validation: with_prev must be boolean and not on the first event", () => {
    assert.deepEqual(validateShow({ events: E }), []);
    const bad = validateShow({ events: [{ id: "x", type: "level", value: 5, with_prev: true },
                                        { id: "y", type: "level", value: 5, with_prev: 1 }] });
    assert.match(bad[0].errors.join(), /primo evento/);
    assert.match(bad[1].errors.join(), /with_prev deve essere true\/false/);
});

test("next fires the whole group in order, prev undoes it", () => {
    const { seq, calls } = make();
    assert.equal(seq.next(), true);
    assert.equal(seq.cursor, 3);
    const order = calls.map((c) => c[0]);
    assert.ok(order.indexOf("setLevel") < order.indexOf("audio.play"));
    assert.ok(order.indexOf("audio.play") < order.indexOf("image.show"));
    assert.equal(seq.state.level, 80);
    assert.equal(seq.state.image, "p.png");
    calls.length = 0;
    assert.equal(seq.prev(), true);
    assert.equal(seq.cursor, 0);
    assert.deepEqual(calls.filter((c) => c[0] === "audio.stopCue"), [["audio.stopCue", "b"]]);
    assert.ok(calls.some((c) => c[0] === "image.hide"));
    assert.equal(seq.state.level, 50);
});

test("single events after a group step one by one", () => {
    const { seq } = make();
    seq.next(); seq.next();
    assert.equal(seq.cursor, 4);
    seq.next();
    assert.equal(seq.cursor, 5);
    assert.equal(seq.next(), false);
    seq.prev(); seq.prev();
    assert.equal(seq.cursor, 3);
    seq.prev();
    assert.equal(seq.cursor, 0);
    assert.equal(seq.prev(), false);
});

test("goto never lands inside a group", () => {
    const { seq } = make();
    seq.goto(2);
    assert.equal(seq.cursor, 0);
    seq.goto(1);
    assert.equal(seq.cursor, 0);
    seq.goto(3);
    assert.equal(seq.cursor, 3);
    seq.goto(5);
    assert.equal(seq.cursor, 5);
});
