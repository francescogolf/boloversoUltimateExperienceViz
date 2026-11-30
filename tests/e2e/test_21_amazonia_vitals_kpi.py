"""v0.99g: Amazzonia turns heart rate, blood pressure and the ECG line green;
the central KPI reaches the level quickly and then stays within +-1 of it."""
from .helpers import E2EBase, level, amazonia

GREEN = """(c) => { const p = parseInt(c.slice(1), 16), r = (p >> 16) & 255, g = (p >> 8) & 255, b = p & 255;
                   return g > r && g >= b * 0.9; }"""

# records the shown KPI every frame for `ms`
SAMPLE_KPI = """(ms) => new Promise(res => {
    const out = []; const t0 = performance.now();
    const f = () => { out.push(__viz.charts[0].kpiShown);
        if (performance.now() - t0 < ms) requestAnimationFrame(f); else res(out); };
    requestAnimationFrame(f);
})"""


class TestAmazoniaVitals(E2EBase):
    def colors(self, p):
        return p.evaluate("""() => ({hr: __viz.vitals.hr.color, bp: __viz.vitals.bp.color,
            dot: __viz.vitals.hr.dot.style.background, ecg: __viz.charts[1].lineColor,
            num: __viz.vitals.hr.num.style.color})""")

    def test_vitals_and_ecg_turn_green_and_back(self):
        p = self.open_stage([amazonia(True), amazonia(False)])
        c0 = self.colors(p)
        self.assertEqual(c0["hr"], "#ff3b4a")
        self.assertEqual(c0["bp"], "#4d7dff")
        self.assertEqual(c0["ecg"], "#ff7070")
        self.right(p)
        self.wait(p, "__viz.engine.amazon > 0.99", 8000)
        p.wait_for_timeout(300)
        c = self.colors(p)
        for k in ("hr", "bp", "ecg"):
            self.assertTrue(p.evaluate(GREEN, c[k]), c)
        self.assertNotEqual(c["hr"], c["bp"])                          # two greens, like the trend
        self.assertIn("rgb(", c["dot"])                                # dot repainted too
        r, g, b = [int(x) for x in c["dot"][4:-1].split(",")]
        self.assertGreater(g, r)
        self.right(p)
        self.wait(p, "__viz.engine.amazon === 0", 8000)
        p.wait_for_timeout(300)
        c1 = self.colors(p)
        self.assertEqual((c1["hr"], c1["bp"], c1["ecg"]), ("#ff3b4a", "#4d7dff", "#ff7070"))
        self.assertEqual(self.pageerrors, [])

    def test_kpi_reaches_level_fast_and_stays_close(self):
        p = self.open_stage([level(20), level(80)])
        self.right(p)
        self.wait(p, "Math.abs(__viz.engine.level - 0.2) < 0.003", 8000)
        p.wait_for_timeout(500)
        self.right(p)
        t0 = p.evaluate("performance.now()")
        self.wait(p, "Math.abs(__viz.charts[0].kpiShown - 80) <= 1", 4000)
        self.assertLess(p.evaluate("performance.now()") - t0, 3000)
        vals = p.evaluate(SAMPLE_KPI, 9000)
        self.assertTrue(all(abs(v - 80) <= 1 for v in vals), sorted(set(vals)))
