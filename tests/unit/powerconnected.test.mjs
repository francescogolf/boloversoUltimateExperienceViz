// v0.99f: faster POWER OFF to exactly 0, POWER ON with configurable level, CONNECTED banner.
import test from "node:test";
import assert from "node:assert/strict";
import { applyEvent, DEFAULT_STATE, validateEvent, describeEvent } from "../../static/js/show/state.js";
import { KPIEngine, CONNECTED_MS } from "../../static/js/engine.js";

const S = (o = {}) => ({ ...DEFAULT_STATE, ...o });

test("power on: level from the event, default 30 from off", () => {
    assert.equal(applyEvent(S({ power: false, level: 70 }), { type: "power", on: true, level: 65 }).level, 65);
    assert.equal(applyEvent(S({ power: false, level: 70 }), { type: "power", on: true }).level, 30);
    // already on: level given -> applied; not given -> kept
    assert.equal(applyEvent(S({ level: 70 }), { type: "power", on: true, level: 40 }).level, 40);
    assert.equal(applyEvent(S({ level: 70 }), { type: "power", on: true }).level, 70);
    // power off ignores a stray level
    assert.equal(applyEvent(S({ level: 70 }), { type: "power", on: false, level: 10 }).level, 70);
});

test("power level: validation and description", () => {
    assert.deepEqual(validateEvent({ id: "p", type: "power", on: true, level: 55 }), []);
    assert.deepEqual(validateEvent({ id: "p", type: "power", on: true }), []);
    for (const bad of [0, 101, 2.5, "50", null])
        assert.deepEqual(validateEvent({ id: "p", type: "power", on: true, level: bad }),
            ["level deve essere un intero 1..100"]);
    assert.equal(describeEvent({ type: "power", on: true, level: 55 }), "POWER ON → 55");
    assert.equal(describeEvent({ type: "power", on: true }), "POWER ON");
    assert.equal(describeEvent({ type: "power", on: false }), "POWER OFF");
});

test("engine: power off reaches EXACTLY 0 within ~3 s, values all zero", () => {
    const e = new KPIEngine();
    e.setLevel(0.8);
    for (let i = 0; i < 200; i++) e.step(1 / 60);
    e.setPower(false);
    let t = 0;
    while (e.power !== 0 && t < 10) { e.step(1 / 60); t += 1 / 60; }
    assert.equal(e.power, 0);
    assert.ok(t < 3.0, "power off took " + t.toFixed(2) + " s");
    e.setChaos(true);
    for (let i = 0; i < 300; i++) e.step(1 / 60);
    for (let i = 0; i < 20; i++) {
        const k = e.tick();
        for (const key of ["throughputA", "throughputB", "heartRate", "bpSys", "bpDia"]) assert.equal(k[key], 0, key);
        k.bars.forEach((b, j) => assert.equal(b, 0, "bar " + j));
        const tr = e.sampleTrend(0.05);
        assert.equal(tr.throughputA, 0);
        assert.equal(tr.throughputB, 0);
    }
});

test("engine: CONNECTED for 6 s only after an off->on transition", () => {
    const e = new KPIEngine();
    e.setPower(true);                       // already on: no banner
    assert.equal(e.isConnecting(), false);
    e.setPower(false);
    assert.equal(e.isConnecting(), false);
    e.setPower(true);
    const t0 = e.connectedAt;
    assert.ok(t0 > 0);
    assert.equal(e.live().connected, true);
    assert.equal(e.isConnecting(t0 + CONNECTED_MS - 1), true);
    assert.equal(e.isConnecting(t0 + CONNECTED_MS), false);
    assert.equal(CONNECTED_MS, 6000);
    e.togglePower(); e.togglePower();       // manual P off -> on also connects
    assert.ok(e.connectedAt >= t0);
});
