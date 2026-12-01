// v0.99h: BAGAI mode (event, exclusivity with chaos/amazonia, engine easing, sequencer).
import test from "node:test";
import assert from "node:assert/strict";
import { applyEvent, computeState, DEFAULT_STATE, validateEvent, describeEvent, EVENT_TYPES } from "../../static/js/show/state.js";
import { Sequencer } from "../../static/js/show/sequencer.js";
import { KPIEngine } from "../../static/js/engine.js";

const S = (o = {}) => ({ ...DEFAULT_STATE, ...o });

test("bagai: event type, default off, label", () => {
    assert.equal(DEFAULT_STATE.bagai, false);
    assert.equal(EVENT_TYPES.bagai.label, "BAGAI");
    assert.equal(describeEvent({ type: "bagai", on: true }), "BAGAI ON");
    assert.deepEqual(validateEvent({ id: "x", type: "bagai", on: false }), []);
    assert.deepEqual(validateEvent({ id: "x", type: "bagai" }), ["on deve essere true/false"]);
});

test("bagai: on/off keeps level, excludes chaos and amazonia, clears image", () => {
    let s = applyEvent(S({ level: 70, chaos: true, image: "x.png" }), { type: "bagai", on: true });
    assert.equal(s.bagai, true);
    assert.equal(s.chaos, false);
    assert.equal(s.level, 70);
    assert.equal(s.image, null);
    s = applyEvent(S({ amazonia: true }), { type: "bagai", on: true });
    assert.equal(s.amazonia, false);
    assert.equal(applyEvent(S({ bagai: true }), { type: "chaos", on: true }).bagai, false);
    assert.equal(applyEvent(S({ bagai: true }), { type: "amazonia", on: true }).bagai, false);
    s = applyEvent(S({ bagai: true, level: 33 }), { type: "bagai", on: false });
    assert.equal(s.bagai, false);
    assert.equal(s.level, 33);
    const evs = [{ type: "bagai", on: true }, { type: "level", value: 90 }];
    assert.equal(computeState(evs, 2).bagai, true);
});

test("engine: setBagai eases slowly, toggleBagai excludes the other modes", () => {
    const e = new KPIEngine();
    e.setBagai(true);
    for (let i = 0; i < 60; i++) e.step(1 / 60);          // 1 s: still on its way
    assert.ok(e.bagai > 0.2 && e.bagai < 0.6, e.bagai);
    for (let i = 0; i < 60 * 20; i++) e.step(1 / 60);
    assert.equal(e.bagai, 1);
    assert.equal(e.live().bagai, 1);
    assert.equal(e.tick().bagai, 1);
    e.toggleChaos();
    assert.equal(e.targetBagai, 0);
    e.toggleBagai();
    assert.equal(e.targetBagai, 1);
    assert.equal(e.targetChaos, 0);
    assert.equal(e.targetAmazon, 0);
    e.toggleBagai();
    assert.equal(e.targetBagai, 0);
});

test("sequencer: bagai event drives the engine, undo restores", async () => {
    const calls = [];
    const engine = new Proxy({}, { get: (_, k) => (...a) => calls.push([k, ...a]) });
    const nop = () => {};
    const media = { stopCue: nop, stopAll: nop, stop: nop, play: nop, hide: nop, show: nop };
    const seq = new Sequencer({ engine, audio: media, video: media, image: null, onError: nop, onChange: nop,
        fetchShow: async () => ({ version: 1, events: [] }) });
    seq.events = [{ id: "a", type: "bagai", on: true }];
    seq.state = computeState(seq.events, 0);
    seq.next();
    assert.deepEqual(calls.filter((c) => c[0] === "setBagai"), [["setBagai", true]]);
    calls.length = 0;
    seq.prev();
    assert.deepEqual(calls.filter((c) => c[0] === "setBagai"), [["setBagai", false]]);
});
