"""v0.99c stage tweaks: box titles, narrow towers box with big labels, sparser crisp
brain circles, centred ECG trace, heart rate driven by the trend mean."""
from .helpers import E2EBase


class TestStageV099c(E2EBase):
    def setUp(self):
        super().setUp()
        self.ctx.close()
        self.ctx = self.browser.new_context(viewport={"width": 1600, "height": 900})
        self.addCleanup(self.ctx.close)

    def test_box_titles_and_name_colour(self):
        p = self.open_stage([])
        titles = p.evaluate("""() => Object.fromEntries([...document.querySelectorAll('.box-title')]
            .map(t => [t.parentElement.id, t.textContent]))""")
        self.assertEqual(titles, {"towers-container": "PENDENZA TORRI", "brain-container": "BRAIN ACTIVITY",
                                  "bars-container": "KEY PERFORMANCE INDICATORS", "ecg-container": "ECG"})
        for cid in titles:          # visible, on top of the chart
            self.assertTrue(p.locator("#%s .box-title" % cid).is_visible(), cid)
        cols = p.evaluate("""() => [...document.querySelectorAll('[data-testid=app-label] span')]
            .map(s => getComputedStyle(s).color)""")
        self.assertEqual(len(cols), 2)
        self.assertEqual(cols[0], cols[1])            # B.A.G.A.I. same colour as v0.99
        self.assert_clean(p)

    def test_towers_close_and_big_labels(self):
        p = self.open_stage([])
        p.wait_for_timeout(500)
        t = p.evaluate("() => { const t = __viz.towers; return {xG: t.xG, xA: t.xA, w: t.width, fs: t.fs}; }")
        self.assertLessEqual((t["xA"] - t["xG"]) / t["w"], 0.25)
        self.assertGreaterEqual(t["fs"], 18)          # was 10..15 px
        # the two label lines do not overlap: GARISENDA ends before ASINELLI starts
        w = p.evaluate("""() => { const c = __viz.towers.ctx; c.font = 'bold ' + __viz.towers.fs + 'px monospace';
            return [c.measureText('GARISENDA').width, c.measureText('ASINELLI').width]; }""")
        self.assertLess(sum(w) + 8, t["w"])

    def test_brain_sparser(self):
        p = self.open_stage([])
        p.evaluate("__viz.engine.level = 1; __viz.engine.targetLevel = 1")
        p.wait_for_timeout(400)
        self.assertLess(p.evaluate("__viz.charts[3].rate"), 20)   # was ~50/s at level 100
        self.assertGreater(p.evaluate("__viz.charts[3].dots.length"), 0)

    def test_ecg_trace_centred_below_title(self):
        p = self.open_stage([])
        g = p.evaluate("() => { const e = __viz.charts[1]; const g = e._geom(); return {...g, h: e.height}; }")
        top = g["cy"] - 1.0 * g["amp"]        # R peak
        bot = g["cy"] + 0.18 * g["amp"]       # S dip
        self.assertGreater(top, 24)            # below the title
        self.assertAlmostEqual((top + bot) / 2, g["mid"], delta=0.5)
        self.assertAlmostEqual(g["mid"], 24 + (g["h"] - 24) / 2, delta=0.5)
        self.assertGreater(g["cy"], g["h"] / 2)   # baseline lower than before

    def test_heart_rate_tile_follows_level(self):
        p = self.open_stage([])
        for lv, lo, hi in ((0, 58, 62), (1, 100, 120)):
            p.evaluate("v => { const e = __viz.engine; e.level = v; e.targetLevel = v; e.levelVel = 0; }", lv)
            p.wait_for_timeout(1800)
            v = int(p.inner_text("#hr-container .tile-num"))
            self.assertTrue(lo <= v <= hi, (lv, v))
        self.assert_clean(p)
