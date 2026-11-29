"""v0.99b stage: new layout, BAGAI voice (eye + bars), towers, vitals, KPI, Web Audio routing."""
import unittest

from .helpers import E2EBase, report_fps, audio_play, chaos, level

MIN_FPS = 25

RECTS = """() => {
    const r = (id) => { const b = document.getElementById(id).getBoundingClientRect();
        return {l: b.left, t: b.top, w: b.width, h: b.height, r: b.right, b: b.bottom}; };
    return {trend: r('trend-container'), bagai: r('bagai-container'), hr: r('hr-container'),
            bp: r('bp-container'), towers: r('towers-container'), brain: r('brain-container'),
            bars: r('bars-container'), ecg: r('ecg-container')};
}"""

# max of the BAGAI levels / bar values observed over `ms` milliseconds (frames)
SAMPLE_LEVELS = """(ms) => new Promise(res => {
    const out = {low: 0, high: 0, active: false, n: 0, maxVal: 0};
    const t0 = performance.now();
    const f = () => {
        const m = __viz.bagai;
        out.low = Math.max(out.low, m.levelLow); out.high = Math.max(out.high, m.levelHigh);
        out.active = out.active || m.active; out.n++;
        for (let i = 0; i < m.val.length; i++) out.maxVal = Math.max(out.maxVal, m.val[i]);
        if (performance.now() - t0 < ms) requestAnimationFrame(f); else res(out);
    };
    requestAnimationFrame(f);
})"""

# poll the __viz.towers hook fields for `ms` ms
SAMPLE_TOWERS = """(ms) => new Promise(res => {
    const out = [];
    const t0 = performance.now();
    const f = () => {
        const t = __viz.towers;
        out.push([t.angleG, t.angleA, t.scaleG, t.scaleA, t.chaosAmt]);
        if (performance.now() - t0 < ms) requestAnimationFrame(f); else res(out);
    };
    requestAnimationFrame(f);
})"""

# every text change of an element over `ms` ms: [[t_ms, text], ...]
SAMPLE_TEXT = """([sel, ms]) => new Promise(res => {
    const el = document.querySelector(sel);
    const changes = []; let last = el.textContent; const t0 = performance.now();
    const f = () => {
        if (el.textContent !== last) { last = el.textContent; changes.push([performance.now() - t0, last]); }
        if (performance.now() - t0 < ms) requestAnimationFrame(f); else res({changes, last});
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
        # trend: big, left, rows 1-2, columns 1-3
        self.assertAlmostEqual(R["trend"]["l"], R["towers"]["l"], delta=tol)
        self.assertAlmostEqual(R["trend"]["t"], R["bagai"]["t"], delta=tol)
        self.assertAlmostEqual(R["trend"]["b"], R["hr"]["b"], delta=tol)
        self.assertAlmostEqual(R["trend"]["r"], R["bars"]["r"], delta=tol)
        # BAGAI top-right, to the right of the trend
        self.assertGreaterEqual(R["bagai"]["l"], R["trend"]["r"] - tol)
        # vitals: under BAGAI, above ECG, split in two (heart | pressure)
        for k in ("hr", "bp"):
            self.assertGreaterEqual(R[k]["t"], R["bagai"]["b"] - tol)
            self.assertLessEqual(R[k]["b"], R["ecg"]["t"] + tol)
        self.assertAlmostEqual(R["hr"]["l"], R["bagai"]["l"], delta=tol)
        self.assertAlmostEqual(R["bp"]["r"], R["bagai"]["r"], delta=tol)
        self.assertLessEqual(R["hr"]["r"], R["bp"]["l"] + tol)
        self.assertAlmostEqual(R["hr"]["w"], R["bp"]["w"], delta=tol)
        # rows 1fr / 0.42fr / 0.95fr
        self.assertAlmostEqual(R["hr"]["h"] / R["bagai"]["h"], 0.42, delta=0.03)
        self.assertAlmostEqual(R["towers"]["h"] / R["bagai"]["h"], 0.95, delta=0.03)
        # bottom order: towers, brain, bars, ECG (left to right, same row)
        order = ["towers", "brain", "bars", "ecg"]
        for a, b in zip(order, order[1:]):
            self.assertLessEqual(R[a]["r"], R[b]["l"] + tol, (a, b))
        for k in order:
            self.assertAlmostEqual(R[k]["t"], R["towers"]["t"], delta=tol)
            self.assertAlmostEqual(R[k]["h"], R["towers"]["h"], delta=tol)
        # columns 1fr 1fr 1fr 1.25fr; bottom row v0.99c: towers 0.6 / brain 1.4 / bars 1
        self.assertAlmostEqual(R["ecg"]["w"] / R["bars"]["w"], 1.25, delta=0.04)
        self.assertAlmostEqual(R["towers"]["w"] / R["bars"]["w"], 0.6, delta=0.03)
        self.assertAlmostEqual(R["brain"]["w"] / R["bars"]["w"], 1.4, delta=0.03)
        self.assertAlmostEqual(R["bagai"]["w"], R["ecg"]["w"], delta=tol)
        # ECG horizontally aligned with the vitals column
        self.assertAlmostEqual(R["ecg"]["l"], R["hr"]["l"], delta=tol)
        self.assertAlmostEqual(R["ecg"]["r"], R["bp"]["r"], delta=tol)
        # canvases follow their container size
        for cid in ("ecg-container", "brain-container", "bagai-container", "towers-container"):
            d = p.evaluate("id => { const c = document.querySelector('#' + id + ' canvas');"
                           " const b = document.getElementById(id).getBoundingClientRect();"
                           " const cb = c.getBoundingClientRect();"
                           " return [Math.abs(cb.width - b.width), Math.abs(cb.height - b.height)]; }", cid)
            self.assertLessEqual(max(d), 4, cid)
        self.assert_clean(p)

    def test_black_background_and_borders(self):
        p = self.open_stage([])
        self.assertEqual(p.evaluate("getComputedStyle(document.body).backgroundColor"), "rgb(0, 0, 0)")
        self.assertEqual(p.evaluate("getComputedStyle(document.getElementById('bagai-container')).borderTopColor"),
                         "rgb(30, 30, 40)")

    def test_resize_keeps_layout(self):
        p = self.open_stage([])
        p.set_viewport_size({"width": 1100, "height": 700})
        p.wait_for_timeout(500)
        R = p.evaluate(RECTS)
        self.assertAlmostEqual(R["ecg"]["l"], R["hr"]["l"], delta=3)
        for cid, key in (("bagai-container", "bagai"), ("towers-container", "towers")):
            cw = p.evaluate("id => document.querySelector('#' + id + ' canvas').getBoundingClientRect().width", cid)
            self.assertAlmostEqual(cw, R[key]["w"], delta=3)
        self.assertAlmostEqual(p.evaluate("__viz.bagai.width"), R["bagai"]["w"], delta=3)
        self.assertAlmostEqual(p.evaluate("__viz.towers.width"), R["towers"]["w"], delta=3)
        self.assert_clean(p)

    def test_title_and_name_version(self):
        p = self.open_stage([])
        self.assertEqual(p.title(), "B.A.G.A.I. v0.99")
        box = p.locator("#bagai-container")
        txt = box.inner_text()
        self.assertIn("B.A.G.A.I.", txt)
        self.assertIn("v0.99", txt)
        self.assertTrue(p.locator("#bagai-container [data-testid=app-label]").is_visible())
        lb = p.locator("#bagai-container [data-testid=app-label]").bounding_box()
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

    # ---- BAGAI voice -------------------------------------------------------------
    def test_bagai_flat_without_audio(self):
        p = self.open_stage([])
        p.wait_for_timeout(500)
        s = p.evaluate(SAMPLE_LEVELS, 800)
        self.assertLess(s["low"], 0.0005)
        self.assertLess(s["high"], 0.0005)
        self.assertFalse(s["active"])
        self.assertEqual(s["maxVal"], 0, "bars at rest")
        self.assertIsNotNone(p.evaluate("__viz.bagai.input !== null || null"))
        # the eye only breathes: scale stays within 2% of 1
        self.assertAlmostEqual(p.evaluate("__viz.bagai.eyeScale"), 1.0, delta=0.02)

    def test_audio_default_drives_bagai(self):
        p = self.open_stage([audio_play("esempio-mp3.mp3", loop=True)])
        self.right(p)
        self.wait(p, "__viz.audio.voices.length === 1 && __viz.audio.voices[0].el.currentTime > 0.3")
        s = p.evaluate(SAMPLE_LEVELS, 3000)
        self.assertTrue(s["active"], s)
        self.assertGreater(max(s["low"], s["high"]), 0.002, s)
        self.assertGreater(s["maxVal"], 0.05, "bars move")
        self.assert_clean(p)

    def test_bagai_eye_pulses_with_audio(self):
        p = self.open_stage([])
        p.evaluate("__viz.audio.play('t1', '/media/esempio-wav.wav', {loop: true})")
        self.wait(p, "__viz.audio.voices.length === 1 && __viz.audio.voices[0].el.currentTime > 0.3")
        mx = p.evaluate("""() => new Promise(res => { let m = 1; const t0 = performance.now();
            const f = () => { m = Math.max(m, __viz.bagai.eyeScale);
                if (performance.now() - t0 < 2500) requestAnimationFrame(f); else res(m); };
            requestAnimationFrame(f); })""")
        self.assertGreater(mx, 1.05)

    def test_bagai_levels_rise_for_both_bands_over_time(self):
        p = self.open_stage([])
        self.play_loop(p)
        s = p.evaluate(SAMPLE_LEVELS, 4000)
        self.assertGreater(s["low"], 0.0, s)
        self.assertGreater(s["high"], 0.0, s)

    def test_mouth_false_keeps_bagai_idle_while_audio_plays(self):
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
        self.assertEqual(s["maxVal"], 0)

    def test_audio_routed_through_web_audio_plays(self):
        p = self.open_stage([])
        self.play_loop(p)
        self.wait(p, "__viz.audio.voices.length === 1 && __viz.audio.voices[0].el.currentTime > 0.3")
        info = p.evaluate("""() => ({routed: !!__viz.audio.voices[0].src, state: __viz.bagai.ctxAudio.state,
                                     blocked: __viz.audio.voices[0].blocked, st: __viz.audio.status()})""")
        self.assertTrue(info["routed"])
        self.assertEqual(info["state"], "running")
        self.assertFalse(info["blocked"])
        t0 = info["st"][0]["t"]
        p.wait_for_timeout(1200)
        t1 = p.evaluate("__viz.audio.status()[0].t")
        self.assertGreater(t1, t0 + 0.5)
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

    def test_bagai_dims_with_power_off(self):
        p = self.open_stage([])
        p.wait_for_timeout(600)
        p.evaluate("() => { __viz.engine.targetPower = 0; __viz.engine.power = 0; }")   # skip the slow easing
        p.wait_for_timeout(600)
        op = float(p.evaluate("document.querySelector('#bagai-container canvas').style.opacity"))
        self.assertLess(op, 0.35)
        self.assertGreater(op, 0)

    # ---- towers ------------------------------------------------------------------
    def test_towers_static_outside_chaos(self):
        p = self.open_stage([])
        p.wait_for_timeout(600)
        smp = p.evaluate(SAMPLE_TOWERS, 2000)
        self.assertGreater(len(smp), 20)
        self.assertEqual(len(set(map(tuple, smp))), 1, "angles/scales must be constant")
        aG, aA, sG, sA, amt = smp[0]
        self.assertAlmostEqual(aG, -4.0, delta=0.01)      # negative = leans left
        self.assertAlmostEqual(aA, 1.3, delta=0.01)       # positive = leans right
        self.assertEqual((sG, sA, amt), (1, 1, 0))

    def test_towers_geometry_and_colours(self):
        p = self.open_stage([])
        p.wait_for_timeout(600)
        g = p.evaluate("""() => { const t = __viz.towers; return {xG: t.xG, xA: t.xA,
                                  hG: 48 * t.pxm * t.scaleG, hA: 97.2 * t.pxm * t.scaleA}; }""")
        self.assertLess(g["xG"], g["xA"], "Garisenda drawn left of Asinelli")
        self.assertAlmostEqual(g["hA"] / g["hG"], 97.2 / 48, delta=0.03 * 97.2 / 48)
        cols = p.evaluate("""() => {
            const c = document.querySelector('#towers-container canvas');
            const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
            let rl = 0, rr = 0, bl = 0, br = 0;
            for (let y = 0; y < c.height; y += 2) for (let x = 0; x < c.width; x += 2) {
                const i = (y * c.width + x) * 4, R = d[i], G = d[i + 1], B = d[i + 2];
                if (d[i + 3] < 200) continue;
                const left = x < c.width / 2;
                if (R > 200 && G < 120 && B < 140) { if (left) rl++; else rr++; }
                if (B > 180 && R < 90) { if (left) bl++; else br++; }
            }
            return {rl, rr, bl, br};
        }""")
        self.assertGreater(cols["rl"], 200, cols)        # red on the left
        self.assertEqual(cols["rr"], 0, cols)
        self.assertGreater(cols["br"], 200, cols)        # blue on the right
        self.assertEqual(cols["bl"], 0, cols)

    def test_towers_labels_drawn(self):
        p = self.open_stage([])
        p.wait_for_timeout(500)
        n = p.evaluate("""() => {
            const t = __viz.towers, c = t.canvas, dpr = c.width / t.width;
            const d = c.getContext('2d').getImageData(0, Math.round((t.groundY + 6) * dpr),
                                                      c.width, Math.round(40 * dpr)).data;
            let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 100) n++; return n; }""")
        self.assertGreater(n, 200)

    def test_towers_move_in_chaos_then_return_to_exact_pose(self):
        p = self.open_stage([chaos(True)])
        self.right(p)
        self.wait(p, "__viz.towers.chaosAmt > 0.9", 8000)
        smp = p.evaluate(SAMPLE_TOWERS, 2500)
        for col, name in ((0, "angleG"), (1, "angleA"), (2, "scaleG"), (3, "scaleA")):
            vals = [r[col] for r in smp]
            self.assertGreater(max(vals) - min(vals), 0.05, name)
        self.press(p, "l")                                 # chaos off
        self.wait(p, "__viz.towers.chaosAmt === 0", 14000)
        p.wait_for_timeout(200)
        smp = p.evaluate(SAMPLE_TOWERS, 1000)
        self.assertEqual(set(map(tuple, smp)), {(-4.0, 1.3, 1, 1, 0)})

    # ---- vitals ------------------------------------------------------------------
    def test_vitals_heart_rate_slow_updates(self):
        p = self.open_stage([])
        p.wait_for_timeout(800)
        r = p.evaluate(SAMPLE_TEXT, ["#hr-container .tile-num", 7000])
        txt = p.inner_text("#hr-container")
        self.assertIn("bpm", txt)
        self.assertRegex(r["last"], r"^\d+$")
        self.assertTrue(30 <= int(r["last"]) <= 220, r)
        ts = [c[0] for c in r["changes"]]
        for a, b in zip(ts, ts[1:]):
            self.assertGreaterEqual(b - a, 1300, r)

    def test_vitals_pressure_format_and_rate(self):
        p = self.open_stage([])
        p.wait_for_timeout(800)
        txt = p.inner_text("#bp-container")
        self.assertRegex(txt, r"\d{2,3}/\d{2,3}")
        self.assertIn("mmHg", txt)
        r = p.evaluate(SAMPLE_TEXT, ["#bp-container .tile-num", 6000])
        ts = [c[0] for c in r["changes"]]
        for a, b in zip(ts, ts[1:]):
            self.assertGreaterEqual(b - a, 1800, r)

    def test_vitals_power_off_shows_dashes(self):
        p = self.open_stage([])
        p.wait_for_timeout(800)
        p.evaluate("() => { __viz.engine.targetPower = 0; __viz.engine.power = 0; }")
        p.wait_for_function("() => document.querySelector('#hr-container .tile-num').textContent === '--'", timeout=4000)
        self.assertEqual(p.inner_text("#hr-container .tile-num"), "--")
        self.assertEqual(p.inner_text("#bp-container .tile-num"), "--/--")

    # ---- perf --------------------------------------------------------------------
    def test_fps_with_bagai_active_and_chaos(self):
        p = self.open_stage([chaos(True)])
        self.right(p)
        self.play_loop(p)
        self.wait(p, "__viz.audio.voices.length === 1 && __viz.audio.voices[0].el.currentTime > 0.3")
        res = self.sample_fps(p, 4.5)
        report_fps("v0.99b BAGAI active + chaos", res)
        self.assertGreaterEqual(res["min"], MIN_FPS, res)
        self.assertEqual(self.pageerrors, [])


if __name__ == "__main__":
    unittest.main()
