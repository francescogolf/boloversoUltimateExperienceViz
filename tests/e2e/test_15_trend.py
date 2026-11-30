"""O. v0.99b trend (GENIE/05-show.md 12.4-12.6): mirrored lines A = m + d, B = m - d with
|d| soft-clamped to the engine bound (app.js adds +-2.5 jitter per line -> |A - m| <= 8),
KPI sampled every ~3 s with a quick count, blood pressure from the engine."""
import statistics
import unittest

from .helpers import E2EBase

SAMPLER = """async ([ms, every]) => {
    const out = [];
    const t0 = performance.now();
    const t = __viz.charts[0];
    while (performance.now() - t0 < ms) {
        const lt = __viz.engine.lastTrend;
        out.push({m: lt.m, d: lt.d, a: t.dataA[t.dataA.length - 1], b: t.dataB[t.dataB.length - 1],
                  p: __viz.engine.power});
        await new Promise(r => setTimeout(r, every));
    }
    return out;
}"""


class TestTrend(E2EBase):
    def settle(self, page, lv, timeout=12000):
        page.evaluate("(v) => __viz.engine.setLevel(v)", lv)
        self.wait(page, "Math.abs(__viz.engine.level - __viz.engine.targetLevel) < 0.003", timeout)

    def sample(self, page, ms=6000, every=60):
        return page.evaluate(SAMPLER, [ms, every])

    def kpi_text(self, page):
        return page.evaluate("__viz.charts[0].chart.getOption().graphic[0].elements[0].style.text")

    # ---- lines ---------------------------------------------------------------
    def test_lines_mirrored_and_bounded_at_levels(self):
        stage = self.open_stage([])
        for lv in (20, 50, 80):
            with self.subTest(level=lv):
                self.settle(stage, lv / 100)
                s = self.sample(stage)
                self.assertGreater(len(s), 60)
                for r in s:
                    self.assertAlmostEqual(r["m"], lv, delta=0.5)
                    self.assertLessEqual(abs(r["d"]), 5.5 + 1e-6, r)
                    self.assertLessEqual(abs(r["a"] - lv), 8.01, r)
                    self.assertLessEqual(abs(r["b"] - lv), 8.01, r)
                    self.assertLessEqual(abs(r["a"] + r["b"] - 2 * lv), 5.05, r)
                sd = statistics.pstdev([r["d"] for r in s])
                self.assertGreater(sd, 1.2, "d quasi piatto (std %.2f)" % sd)
        self.assertGreaterEqual(stage.evaluate("__viz.engine.wobbleCount"), 1)
        self.assert_clean(stage)

    def test_mean_follows_level(self):
        stage = self.open_stage([])
        means = []
        for lv in (20, 70, 40):
            self.settle(stage, lv / 100)
            s = self.sample(stage, 3000)
            means.append(statistics.mean((r["a"] + r["b"]) / 2 for r in s))
            self.assertAlmostEqual(means[-1], lv, delta=3)
        self.assertGreater(means[1] - means[0], 40)

    def test_power_off_lines_and_d_go_to_zero(self):
        stage = self.open_stage([])
        stage.evaluate("__viz.engine.power = 0; __viz.engine.targetPower = 0")
        stage.wait_for_timeout(1500)
        for r in self.sample(stage, 2000):
            self.assertAlmostEqual(r["d"], 0, delta=1e-6)
            self.assertAlmostEqual(r["a"], 0, delta=0.01)
            self.assertAlmostEqual(r["b"], 0, delta=0.01)

    def test_chaos_lifts_the_bound(self):
        stage = self.open_stage([])
        stage.evaluate("__viz.engine.setChaos(true)")
        stage.wait_for_timeout(4000)
        s = self.sample(stage, 6000)
        self.assertGreater(max(abs(r["d"]) for r in s), 8, "in chaos |d| deve poter superare 8")

    # ---- KPI -----------------------------------------------------------------
    def test_kpi_changes_rarely_at_steady_level(self):
        stage = self.open_stage([])
        self.settle(stage, 0.5)
        n0 = stage.evaluate("__viz.charts[0].kpiChanges")
        stage.wait_for_timeout(12000)
        n = stage.evaluate("__viz.charts[0].kpiChanges") - n0
        self.assertLessEqual(n, 5)
        shown = stage.evaluate("__viz.charts[0].kpiShown")
        self.assertLessEqual(abs(shown - 50), 1)                        # v0.99g: at most +-1

    def test_kpi_updates_immediately_on_big_jump(self):
        stage = self.open_stage([])
        self.settle(stage, 0.2)
        # just after a periodic sample: the next one is ~3 s away
        self.wait(stage, "Date.now() - __viz.charts[0]._kpiSampled < 400", 5000)
        old = stage.evaluate("__viz.charts[0].kpiShown")
        stage.evaluate("__viz.engine.setLevel(0.8)")
        self.wait(stage, "__viz.charts[0].kpiShown >= %d" % (old + 6), 1500)
        self.settle(stage, 0.8)
        stage.wait_for_timeout(3600)
        self.assertLessEqual(abs(stage.evaluate("__viz.charts[0].kpiShown") - 80), 4)

    def test_kpi_peak_shows_100(self):
        stage = self.open_stage([])
        stage.evaluate("__viz.engine.setLevel(1)")
        self.wait(stage, "__viz.engine.peak > 0.6", 12000)
        stage.wait_for_timeout(600)
        self.assertEqual(self.kpi_text(stage), "100%")

    def test_kpi_disconnected_when_power_off(self):
        stage = self.open_stage([])
        stage.evaluate("__viz.engine.power = 0; __viz.engine.targetPower = 0")
        stage.wait_for_timeout(1500)
        g = stage.evaluate("__viz.charts[0].chart.getOption().graphic[0].elements[1].style.text")
        self.assertEqual(g, "DISCONNECTED")
        self.assertEqual(self.kpi_text(stage), "0%")

    # ---- blood pressure ------------------------------------------------------
    def test_blood_pressure_ranges(self):
        stage = self.open_stage([])
        mean_sys = {}
        for lv in (0.03, 0.5, 1.0):
            self.settle(stage, lv)
            ticks = stage.evaluate("Array.from({length: 500}, () => { const k = __viz.engine.tick();"
                                   " return [k.bpSys, k.bpDia]; })")
            for sys_, dia in ticks:
                self.assertTrue(100 <= sys_ <= 125, (lv, sys_))
                self.assertTrue(70 <= dia <= 90, (lv, dia))
            mean_sys[lv] = statistics.mean(t[0] for t in ticks)
        self.assertGreaterEqual(mean_sys[1.0] - mean_sys[0.03], 6, mean_sys)
        self.assertGreaterEqual(mean_sys[0.03], 100)

    def test_blood_pressure_zero_when_power_off(self):
        stage = self.open_stage([])
        stage.evaluate("__viz.engine.power = 0; __viz.engine.targetPower = 0")
        k = stage.evaluate("(() => { const k = __viz.engine.tick(); return [k.bpSys, k.bpDia]; })()")
        self.assertEqual(k, [0, 0])


if __name__ == "__main__":
    unittest.main()
