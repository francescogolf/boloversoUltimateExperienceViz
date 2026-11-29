import test from "node:test";
import assert from "node:assert/strict";
import { validateEvent, describeEvent } from "../../static/js/show/state.js";
import { Sequencer } from "../../static/js/show/sequencer.js";

test("video_play end: close | hold", () => {
    assert.deepEqual(validateEvent({ id: "v", type: "video_play", file: "a.mkv", end: "hold" }), []);
    assert.deepEqual(validateEvent({ id: "v", type: "video_play", file: "a.mkv", end: "close" }), []);
    for (const bad of ["stay", 1, true, null]) {
        assert.deepEqual(validateEvent({ id: "v", type: "video_play", file: "a.mkv", end: bad }),
                         ["end deve essere close o hold"]);
    }
    assert.equal(describeEvent({ type: "video_play", file: "a.mkv", end: "hold" }), "VIDEO ▶ a.mkv (resta nero)");
});

test("sequencer passes the hold option to the player", async () => {
    const calls = [];
    const seq = new Sequencer({
        engine: { setLevel() {}, setPower() {}, setChaos() {}, setAmazon() {}, setBarHold() {} },
        audio: { play() {}, stopAll() {}, stopCue() {} },
        video: { play(id, url, file, vol, opts) { calls.push([id, opts]); }, stop() { calls.push(["stop"]); } },
        image: { current: null, visible: false, show() {}, hide() {} },
    });
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ version: 1, title: "T", events: [
        { id: "a", type: "video_play", file: "a.mkv", end: "hold" },
        { id: "b", type: "video_play", file: "b.mkv", end: "close" },
        { id: "c", type: "video_play", file: "c.mkv" }] }) });
    await seq.load();
    seq.next(); seq.next(); seq.next();
    assert.deepEqual(calls, [["a", { muted: false, hold: true }], ["b", { muted: false, hold: false }],
                             ["c", { muted: false, hold: false }]]);
});
