import test from "node:test";
import assert from "node:assert/strict";
import { heartRateBand, KPIEngine } from "../../static/js/engine.js";

test("heart-rate band at the anchor points", () => {
    assert.deepEqual(heartRateBand(0), { lo: 58, hi: 62 });
    assert.deepEqual(heartRateBand(40), { lo: 60, hi: 65 });
    assert.deepEqual(heartRateBand(100), { lo: 100, hi: 120 });
    assert.deepEqual(heartRateBand(-5), heartRateBand(0));
    assert.deepEqual(heartRateBand(250), heartRateBand(100));
});

test("heart-rate band rises monotonically, faster above 40", () => {
    let prev = heartRateBand(0);
    for (let m = 1; m <= 100; m++) {
        const b = heartRateBand(m);
        assert.ok(b.lo >= prev.lo && b.hi >= prev.hi, "m=" + m);
        prev = b;
    }
    const slope = (a, b) => (heartRateBand(b).lo + heartRateBand(b).hi - heartRateBand(a).lo - heartRateBand(a).hi) / (b - a);
    assert.ok(slope(90, 100) > slope(40, 50) * 3);   // convex above 40
    assert.ok(heartRateBand(70).hi < 90);            // still moderate at 70
});

test("engine heartRate stays in the band (no chaos)", () => {
    for (const lv of [0, 0.4, 1]) {
        const e = new KPIEngine();
        e.level = lv; e.targetLevel = lv;
        const b = heartRateBand(lv * 100);
        for (let i = 0; i < 40; i++) {
            const hr = e.tick().heartRate;
            assert.ok(hr >= b.lo - 1e-9 && hr <= b.hi + 1e-9, lv + ": " + hr);
        }
    }
});
