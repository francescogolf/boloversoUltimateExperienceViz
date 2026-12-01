"""v0.99h: Amazzonia (green BAGAI, swaying towers, aurora), chaos (audio-driven KPI bars,
crazy vitals), BAGAI mode (HAL takeover of the whole stage)."""
from .helpers import E2EBase, level, chaos, amazonia, bagai, audio_play

GREEN = """(c) => { const p = parseInt(c.slice(1), 16), r = (p >> 16) & 255, g = (p >> 8) & 255, b = p & 255;
                   return g > r && g >= b * 0.9; }"""

# sample a JS expression every frame for `ms`
SAMPLE = """([expr, ms]) => new Promise(res => {
    const f0 = new Function("return (" + expr + ")");
    const out = []; const t0 = performance.now();
    const f = () => { out.push(f0());
        if (performance.now() - t0 < ms) requestAnimationFrame(f); else res(out); };
    requestAnimationFrame(f);
})"""

# heights (px) of the bar rectangles as currently DRAWN by ECharts (mid-tween included)
RENDERED_HEIGHTS = ("__viz.charts[2].chart._chartsViews[0].group.children()"
                    ".filter(c => c.shape && c.shape.height != null).map(c => Math.abs(c.shape.height))")

AUDIO_ACTIVE = "__viz.bagai.active && __viz.bagai.bands.some(b => b > 0.05)"


class TestAmazoniaV099h(E2EBase):
    def test_bagai_green_towers_sway_aurora(self):
        p = self.open_stage([amazonia(True), amazonia(False)])
        self.assertFalse(p.evaluate("__viz.aurora.visible"))
        self.right(p)
        self.wait(p, "__viz.engine.amazon > 0.99", 8000)
        p.wait_for_timeout(400)
        pal = p.evaluate("__viz.bagai.palette")
        for c in pal[:7]:
            self.assertTrue(p.evaluate(GREEN, c), pal)
        self.assertTrue(p.evaluate(GREEN, p.evaluate("__viz.bagai.labelColor")))
        self.assertTrue(p.evaluate("__viz.aurora.visible && __viz.aurora.frames > 10"))
        sway = p.evaluate(SAMPLE, ["[__viz.towers.swayG, __viz.towers.swayA]", 4000])
        flat = [abs(x) for pair in sway for x in pair]
        self.assertLessEqual(max(flat), 5.001)
        self.assertGreater(max(flat), 0.2)                          # they do move
        self.right(p)
        self.wait(p, "__viz.engine.amazon === 0", 8000)
        self.wait(p, "!__viz.aurora.visible && __viz.towers.swayG === 0 && __viz.towers.swayA === 0", 8000)
        self.assertEqual(p.evaluate("__viz.bagai.labelColor"), "#a259ff")
        self.assert_clean(p)


class TestChaosV099h(E2EBase):
    def test_vitals_go_crazy_several_times_a_second(self):
        p = self.open_stage([chaos(True), chaos(False)])
        self.right(p)
        self.wait(p, "__viz.engine.chaos > 0.5", 8000)
        hr = p.evaluate(SAMPLE, ["__viz.vitals.hr.text", 5000])
        bp = p.evaluate(SAMPLE, ["__viz.vitals.bp.text", 5000])
        changes = sum(1 for a, b in zip(hr, hr[1:]) if a != b)
        self.assertGreaterEqual(changes, 7)                         # > 1 per second
        self.assertTrue(sum(1 for a, b in zip(bp, bp[1:]) if a != b) >= 7)
        # hits that are not plain numbers (letters / emoji) show up within a few seconds
        self.waitf(p, """() => { const t = __viz.vitals.hr.text + __viz.vitals.bp.text;
                                return /[A-Z]/.test(t) || /[^\x00-\x7f]/.test(t); }""", timeout=10000)
        self.right(p)
        self.wait(p, "__viz.engine.chaos < 0.5", 9000)
        p.wait_for_timeout(300)
        self.assertRegex(p.evaluate("__viz.vitals.hr.text"), r"^\d+$")
        self.assertRegex(p.evaluate("__viz.vitals.bp.text"), r"^\d+/\d+$")
        self.assert_clean(p)

    def test_kpi_bars_follow_audio_in_chaos(self):
        p = self.open_stage([audio_play("beep.wav", loop=True, id="au"), chaos(True)])
        self.right(p)
        self.wait(p, AUDIO_ACTIVE, 8000)
        bars0 = p.evaluate("__viz.charts[2].chart.getOption().series[0].data.map(d => d.value)")
        self.right(p)
        self.wait(p, "__viz.engine.chaos > 0.5", 8000)
        p.wait_for_timeout(500)
        vals = p.evaluate("__viz.charts[2].chart.getOption().series[0].data.map(d => d.value)")
        want = p.evaluate("Array.from(__viz.bagai.bands, b => (3 + b * 97) * __viz.engine.power)")
        for v, w in zip(vals, want):
            self.assertLess(abs(v - w), 25, (vals, want))           # driven by the audio bands
        self.assertEqual(p.evaluate("__viz.charts[2].chart.getOption().animationDuration"), 0)
        self.assertIsNotNone(bars0)
        self.assert_clean(p)


class TestBagaiMode(E2EBase):
    def test_takeover_and_back(self):
        p = self.open_stage([level(60), bagai(True), bagai(False)])
        self.right(p)
        self.assertFalse(p.evaluate("__viz.bagai._stageOn"))
        self.right(p)
        self.assertTrue(self.state(p)["bagai"])
        self.wait(p, "__viz.bagai._stageOn", 3000)
        # slow: after 1 s still on its way
        p.wait_for_timeout(1000)
        self.assertLess(p.evaluate("__viz.engine.bagai"), 0.7)
        self.wait(p, "__viz.engine.bagai > 0.995", 20000)
        p.wait_for_timeout(300)
        g = p.evaluate("""() => ({eye: __viz.bagai.eyeGeom, bars: __viz.bagai.barsGeom, W: innerWidth, H: innerHeight,
            dash: getComputedStyle(document.getElementById('dashboard')).visibility,
            pal: __viz.bagai.palette, stage: __viz.bagai.stage.style.display})""")
        self.assertEqual(g["dash"], "hidden")                       # no other object, no text
        self.assertEqual(g["stage"], "block")
        self.assertLess(abs(g["eye"]["cx"] - g["W"] / 2), 3)
        self.assertGreater(g["eye"]["R"], g["H"] * 0.25)
        self.assertLess(g["bars"]["x0"], g["W"] * 0.02)            # full-width bar strip
        self.assertGreater(g["bars"]["x1"], g["W"] * 0.98)
        r = int(g["pal"][2][1:], 16)
        self.assertGreater((r >> 16) & 255, 180)                    # HAL red
        self.right(p)                                               # BAGAI OFF
        self.wait(p, "__viz.engine.bagai === 0 && !__viz.bagai._stageOn", 20000)
        self.wait(p, "getComputedStyle(document.getElementById('dashboard')).visibility === 'visible'")
        self.assertEqual(self.state(p)["level"], 60)
        self.left(p)                                                # undo -> back in BAGAI
        self.wait(p, "__viz.engine.targetBagai === 1")
        self.assert_clean(p)

    def test_live_key_b_and_exclusivity(self):
        p = self.open_stage([chaos(True), bagai(True), amazonia(True)])
        self.right(p)
        self.right(p)
        self.wait(p, "__viz.engine.targetBagai === 1 && __viz.engine.targetChaos === 0")
        self.right(p)
        self.wait(p, "__viz.engine.targetBagai === 0 && __viz.engine.targetAmazon === 1")
        p.keyboard.press("b")
        self.wait(p, "__viz.engine.targetBagai === 1 && __viz.engine.targetAmazon === 0")
        p.keyboard.press("b")
        self.wait(p, "__viz.engine.targetBagai === 0")
        self.assert_clean(p)


class TestChaosKpiAurora(E2EBase):
    def test_kpi_hidden_and_crazy_aurora_in_chaos(self):
        p = self.open_stage([level(40), chaos(True), chaos(False)])
        self.right(p)
        p.wait_for_timeout(500)
        txt = "__viz.charts[0].chart.getOption().graphic[0].elements[0].style.text"
        self.assertTrue(p.evaluate(txt).endswith("%"))
        self.assertFalse(p.evaluate("__viz.aurora.visible"))
        self.right(p)
        self.wait(p, "__viz.engine.chaos > 0.6", 8000)
        p.wait_for_timeout(200)
        self.assertEqual(p.evaluate(txt), "")
        self.assertTrue(p.evaluate("__viz.charts[0].kpiHidden"))
        self.wait(p, "__viz.aurora.visible && __viz.aurora.chaosIntensity > 0.3 && __viz.aurora.intensity === 0")
        self.right(p)
        self.wait(p, "__viz.engine.chaos < 0.002", 30000)
        self.wait(p, "!__viz.aurora.visible")
        self.wait(p, "%s.endsWith('%%')" % txt)
        self.assert_clean(p)


class TestChaosBarsDance(E2EBase):
    def test_bars_jump_on_the_bass_beat(self):
        # regression: a per-band peak auto-gain pinned every bar near 100 with music
        p = self.open_stage([audio_play(loop=True, id="mu"), chaos(True)])
        self.right(p)
        self.wait(p, AUDIO_ACTIVE, 8000)
        self.right(p)
        self.wait(p, "__viz.engine.chaos > 0.6", 8000)
        p.wait_for_timeout(1500)
        b0 = p.evaluate("__viz.bagai.beats")
        s = p.evaluate(SAMPLE, ["__viz.charts[2].chart.getOption().series[0].data.map(d => d.value)", 4000])
        self.assertGreaterEqual(p.evaluate("__viz.bagai.beats") - b0, 2)     # beats on the bass
        ranges = [max(r[k] for r in s) - min(r[k] for r in s) for k in range(7)]
        self.assertGreaterEqual(sum(1 for x in ranges if x >= 20), 3, ranges)
        means = [sum(r[k] for r in s) / len(s) for k in range(7)]
        self.assertLess(min(means), 85, means)                       # not pinned at the top
        # regression: the DRAWN heights must move too (an eased update tween restarted
        # every frame kept the rectangles still while the labels changed)
        h = p.evaluate(SAMPLE, [RENDERED_HEIGHTS, 3000])
        hr = [max(r[k] for r in h) - min(r[k] for r in h) for k in range(7)]
        self.assertGreaterEqual(sum(1 for x in hr if x >= 30), 3, hr)
        self.assert_clean(p)

    def test_drawn_bars_move_in_chaos_without_audio(self):
        p = self.open_stage([chaos(True)])
        self.right(p)
        self.wait(p, "__viz.engine.chaos > 0.9", 9000)
        h = p.evaluate(SAMPLE, [RENDERED_HEIGHTS, 4000])
        hr = [max(r[k] for r in h) - min(r[k] for r in h) for k in range(7)]
        self.assertGreaterEqual(sum(1 for x in hr if x >= 30), 3, hr)
        self.assert_clean(p)
