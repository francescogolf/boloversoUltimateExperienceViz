"""v0.99 "B.A.G.A.I.": layout C, giant ghost KPI, mouth chart (audio-driven), Web Audio routing."""
import unittest

from .helpers import E2EBase, report_fps, audio_play, chaos, level

MIN_FPS = 25

RECTS = """() => {
    const r = (id) => { const b = document.getElementById(id).getBoundingClientRect();
        return {l: b.left, t: b.top, w: b.width, h: b.height, r: b.right, b: b.bottom}; };
    return {trend: r('trend-container'), mouth: r('mouth-container'), brain: r('brain-container'),
            ecg: r('ecg-container'), bars: r('bars-container')};
}"""

# max of the mouth levels observed over `ms` milliseconds (frames)
SAMPLE_LEVELS = """(ms) => new Promise(res => {
    const out = {low: 0, high: 0, active: false, n: 0};
    const t0 = performance.now();
    const f = () => {
        const m = __viz.mouth;
        out.low = Math.max(out.low, m.levelLow); out.high = Math.max(out.high, m.levelHigh);
        out.active = out.active || m.active; out.n++;
        if (performance.now() - t0 < ms) requestAnimationFrame(f); else res(out);
    };
    requestAnimationFrame(f);
})"""


class TestStageV099(E2EBase):
    def setUp(self):
        super().setUp()
        self.ctx.close()          # bigger viewport, like the projector
        self.ctx = self.browser.new_context(viewport={"width": 1600, "height": 900})
        self.addCleanup(self.ctx.close)

    def play_loop(self, page, **opts):
        o = dict(file="esempio-mp3.mp3", loop=True)
        o.update(opts)
        page.evaluate("o => __viz.audio.play('t1', '/media/' + o.file, o)", o)

    # ---- layout / title / name ---------------------------------------------------
    def test_layout_grid(self):
        p = self.open_stage([])
        p.wait_for_timeout(500)
        R = p.evaluate(RECTS)
        tol = 3
        # left column: trend (2 rows) above the mouth, same left edge / width
        self.assertAlmostEqual(R["trend"]["l"], R["mouth"]["l"], delta=tol)
        self.assertAlmostEqual(R["trend"]["w"], R["mouth"]["w"], delta=tol)
        self.assertAlmostEqual(R["trend"]["h"], 2 * R["mouth"]["h"] + 4, delta=tol + 2)
        self.assertAlmostEqual(R["trend"]["t"], R["brain"]["t"], delta=tol)
        self.assertLessEqual(R["trend"]["b"], R["mouth"]["t"] + tol)
        # right column: brain / ECG / bars stacked, equal sizes, to the right of trend
        for k in ("brain", "ecg", "bars"):
            self.assertGreaterEqual(R[k]["l"], R["trend"]["r"] - tol)
            self.assertAlmostEqual(R[k]["w"], R["brain"]["w"], delta=tol)
            self.assertAlmostEqual(R[k]["h"], R["mouth"]["h"], delta=tol)
        self.assertLessEqual(R["brain"]["b"], R["ecg"]["t"] + tol)
        self.assertLessEqual(R["ecg"]["b"], R["bars"]["t"] + tol)
        self.assertAlmostEqual(R["bars"]["b"], R["mouth"]["b"], delta=tol)
        # 2fr / 1fr columns
        self.assertAlmostEqual(R["trend"]["w"], 2 * R["brain"]["w"] + 4, delta=tol + 2)
        # canvases follow their container size
        for cid in ("ecg-container", "brain-container", "mouth-container"):
            d = p.evaluate("id => { const c = document.querySelector('#' + id + ' canvas');"
                           " const b = document.getElementById(id).getBoundingClientRect();"
                           " const cb = c.getBoundingClientRect();"
                           " return [Math.abs(cb.width - b.width), Math.abs(cb.height - b.height)]; }", cid)
            self.assertLessEqual(max(d), 4, cid)
        self.assert_clean(p)

    def test_resize_keeps_layout(self):
        p = self.open_stage([])
        p.set_viewport_size({"width": 1100, "height": 700})
        p.wait_for_timeout(500)
        R = p.evaluate(RECTS)
        self.assertAlmostEqual(R["mouth"]["w"], R["trend"]["w"], delta=3)
        cw = p.evaluate("document.querySelector('#mouth-container canvas').getBoundingClientRect().width")
        self.assertAlmostEqual(cw, R["mouth"]["w"], delta=3)
        self.assertAlmostEqual(p.evaluate("__viz.mouth.width"), R["mouth"]["w"], delta=3)
        self.assert_clean(p)

    def test_title_and_name_version(self):
        p = self.open_stage([])
        self.assertEqual(p.title(), "B.A.G.A.I. v0.99")
        box = p.locator("#mouth-container")
        txt = box.inner_text()
        self.assertIn("B.A.G.A.I.", txt)
        self.assertIn("v0.99", txt)
        self.assertTrue(p.locator("#mouth-container [data-testid=app-label]").is_visible())
        # bottom-left of the mouth box, does not capture the pointer
        lb = p.locator("#mouth-container [data-testid=app-label]").bounding_box()
        mb = box.bounding_box()
        self.assertLess(lb["x"] - mb["x"], 40)
        self.assertGreater(lb["y"] - mb["y"], mb["height"] * 0.7)
        self.assertEqual(p.evaluate("getComputedStyle(document.querySelector('[data-testid=app-label]')).pointerEvents"), "none")

    def test_regia_editor_show_name_version(self):
        r = self.open_regia(wait_connected=False)
        r.wait_for_selector("[data-testid=app-ver]")
        self.assertIn("B.A.G.A.I. v0.99", r.inner_text("[data-testid=app-ver]"))
        e = self.new_page()
        e.goto(self.base + "/editor")
        e.wait_for_selector("[data-testid=app-ver]")
        self.assertIn("B.A.G.A.I. v0.99", e.inner_text("[data-testid=app-ver]"))

    # ---- KPI ---------------------------------------------------------------------
    def test_kpi_giant_and_translucent(self):
        p = self.open_stage([level(60)])
        p.wait_for_timeout(1500)
        info = p.evaluate("""() => {
            const o = __viz.charts[0].chart.getOption();
            const g = o.graphic[0].elements[0];
            const h = document.getElementById('trend-container').getBoundingClientRect().height;
            return {fs: g.style.fontSize, fill: g.style.fill, text: g.style.text, z: g.z, h: h,
                    seriesZ: o.series[0].z};
        }""")
        self.assertGreater(info["fs"], 0.4 * info["h"], info)
        self.assertRegex(info["text"], r"^\d+%$")
        self.assertTrue(info["fill"].startswith("rgba("), info)
        alpha = float(info["fill"].rstrip(")").split(",")[-1])
        self.assertTrue(0.05 <= alpha <= 0.5, info)
        self.assertLess(info["z"], info["seriesZ"], "KPI must be below the series")

    def test_kpi_recomputed_on_resize(self):
        p = self.open_stage([])
        a = p.evaluate("__viz.charts[0]._kpiFont")
        p.set_viewport_size({"width": 1000, "height": 500})
        p.wait_for_timeout(500)
        b = p.evaluate("__viz.charts[0]._kpiFont")
        self.assertLess(b, a)

    def test_disconnected_readable(self):
        from .helpers import power
        p = self.open_stage([power(False)])
        self.right(p)
        self.wait(p, "__viz.engine.power < 0.45", 12000)      # power eases slowly (~6 s time constant)
        p.wait_for_timeout(1000)
        txt = p.evaluate("__viz.charts[0].chart.getOption().graphic[0].elements[1].style.text")
        self.assertEqual(txt, "DISCONNECTED")
        z = p.evaluate("__viz.charts[0].chart.getOption().graphic[0].elements[1].z")
        self.assertGreater(z, 2)

    # ---- mouth -------------------------------------------------------------------
    def test_mouth_flat_without_audio(self):
        p = self.open_stage([])
        p.wait_for_timeout(500)
        s = p.evaluate(SAMPLE_LEVELS, 800)
        self.assertLess(s["low"], 0.0005)
        self.assertLess(s["high"], 0.0005)
        self.assertFalse(s["active"])
        self.assertEqual(p.evaluate("[__viz.mouth._ampL, __viz.mouth._ampH]"), [0, 0])
        self.assertIsNotNone(p.evaluate("__viz.mouth.input !== null || null"))

    def test_audio_default_drives_mouth(self):
        p = self.open_stage([audio_play("esempio-mp3.mp3", loop=True)])
        self.right(p)
        self.wait(p, "__viz.audio.voices.length === 1 && __viz.audio.voices[0].el.currentTime > 0.3")
        s = p.evaluate(SAMPLE_LEVELS, 3000)
        self.assertTrue(s["active"], s)
        self.assertGreater(max(s["low"], s["high"]), 0.002, s)
        self.assertGreater(s["low"] + s["high"], 0)
        self.assert_clean(p)

    def test_mouth_levels_rise_for_both_bands_over_time(self):
        p = self.open_stage([])
        self.play_loop(p)
        s = p.evaluate(SAMPLE_LEVELS, 4000)
        self.assertGreater(s["low"], 0.0, s)
        self.assertGreater(s["high"], 0.0, s)

    def test_mouth_false_stays_flat_while_audio_plays(self):
        p = self.open_stage([])
        self.play_loop(p, mouth=False)
        self.wait(p, "__viz.audio.voices.length === 1 && __viz.audio.voices[0].el.currentTime > 0.3")
        t0 = p.evaluate("__viz.audio.voices[0].el.currentTime")
        s = p.evaluate(SAMPLE_LEVELS, 1500)
        t1 = p.evaluate("__viz.audio.voices[0].el.currentTime")
        self.assertGreater(t1, t0 + 0.5, "audio must keep playing")
        self.assertFalse(p.evaluate("__viz.audio.voices[0].el.paused"))
        self.assertLess(s["low"], 0.0005, s)
        self.assertLess(s["high"], 0.0005, s)
        self.assertFalse(s["active"])

    def test_audio_routed_through_web_audio_plays(self):
        p = self.open_stage([])
        self.play_loop(p)
        self.wait(p, "__viz.audio.voices.length === 1 && __viz.audio.voices[0].el.currentTime > 0.3")
        info = p.evaluate("""() => ({routed: !!__viz.audio.voices[0].src, state: __viz.mouth.ctxAudio.state,
                                     blocked: __viz.audio.voices[0].blocked, st: __viz.audio.status()})""")
        self.assertTrue(info["routed"])
        self.assertEqual(info["state"], "running")
        self.assertFalse(info["blocked"])
        t0 = info["st"][0]["t"]
        p.wait_for_timeout(1200)
        t1 = p.evaluate("__viz.audio.status()[0].t")
        self.assertGreater(t1, t0 + 0.5)
        # release: nodes disconnected, element freed
        p.evaluate("__viz.audio.stopAll()")
        self.assertEqual(p.evaluate("__viz.audio.voices.length"), 0)
        self.assert_clean(p)

    def test_audio_without_context_falls_back_to_plain_playback(self):
        p = self.open_stage([])
        p.evaluate("""() => { __viz.audio.audioCtx = { createMediaElementSource() { throw new Error('boom'); } }; }""")
        self.play_loop(p)
        self.wait(p, "__viz.audio.voices.length === 1 && __viz.audio.voices[0].el.currentTime > 0.3")
        self.assertIsNone(p.evaluate("__viz.audio.voices[0].src"))
        self.assertFalse(p.evaluate("__viz.audio.voices[0].blocked"))
        self.assert_clean(p)

    def test_mouth_dims_with_power_off(self):
        p = self.open_stage([])
        self.play_loop(p)
        p.wait_for_timeout(800)
        p.evaluate("() => { __viz.engine.targetPower = 0; __viz.engine.power = 0; }")   # skip the slow easing
        p.wait_for_timeout(400)
        # lit rows of the mouth canvas must hug the centre (flat lines + glow), and be dim
        r = p.evaluate("""() => {
            const c = document.querySelector('#mouth-container canvas');
            const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
            let min = c.height, max = -1, peak = 0;
            for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x += 4) {
                const i = (y * c.width + x) * 4;
                if (d[i + 3] > 30) { if (y < min) min = y; if (y > max) max = y; }
                peak = Math.max(peak, d[i + 3]);
            }
            return {min, max, h: c.height, peak};
        }""")
        self.assertGreaterEqual(r["max"], 0, "something drawn")
        self.assertLess(r["max"] - r["min"], 0.2 * r["h"], r)
        self.assertLess(r["peak"], 255 * 0.5, r)

    # ---- perf --------------------------------------------------------------------
    def test_fps_with_mouth_active_and_chaos(self):
        p = self.open_stage([chaos(True)])
        self.right(p)
        self.play_loop(p)
        self.wait(p, "__viz.audio.voices.length === 1 && __viz.audio.voices[0].el.currentTime > 0.3")
        self.assertGreater(p.evaluate("__viz.engine.chaos"), -1)
        res = self.sample_fps(p, 4.5)
        report_fps("v0.99 mouth active + chaos", res)
        self.assertGreaterEqual(res["min"], MIN_FPS, res)
        self.assertEqual(self.pageerrors, [])


if __name__ == "__main__":
    unittest.main()
