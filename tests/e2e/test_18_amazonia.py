"""v0.99d: AMAZZONIA mode, DISCONNECTED event, video "senza audio" option, TOWERS SLOPE title."""
from .helpers import (E2EBase, level, chaos, amazonia, disconnect, audio_play, video_play, image_show)


def tid_sel(name):
    return '[data-testid=%s]' % name


GREEN = """(c) => { const p = parseInt(c.slice(1), 16), r = (p >> 16) & 255, g = (p >> 8) & 255, b = p & 255;
                   return g > r && g >= b * 0.9; }"""

AUDIO_PLAYING = ("(n) => __viz.audio.voices.length === n && "
                 "__viz.audio.voices.every(v => !v.el.paused && v.el.currentTime > 0.15)")


# mean of the 7 bars over 60 engine ticks (single snapshots carry random kicks of +-24)
BARS_MEAN = "(() => { let s = 0; for (let i = 0; i < 60; i++) s += __viz.engine.tick().bars.reduce((a, b) => a + b, 0) / 7; return s / 60; })()"


class TestAmazonia(E2EBase):
    def test_mode_turns_charts_green_keeps_towers_still_and_level_selectable(self):
        p = self.open_stage([level(40), amazonia(True), level(85), amazonia(False)])
        self.right(p)
        self.wait(p, "Math.abs(__viz.engine.level - 0.4) < 0.02", 6000)
        bars0 = p.evaluate(BARS_MEAN)
        self.right(p)
        self.assertTrue(self.state(p)["amazonia"])
        self.wait(p, "__viz.engine.amazon > 0.99", 8000)
        p.wait_for_timeout(700)
        cols = p.evaluate("""() => ({trend: __viz.charts[0].lineColors, bars: __viz.charts[2].colors,
            towers: [__viz.towers.colG, __viz.towers.colA], angles: [__viz.towers.angleG, __viz.towers.angleA],
            dots: [...new Set(__viz.charts[3].dots.filter(d => !d.emoji).map(d => d.col))]})""")
        for c in cols["trend"] + cols["towers"]:
            self.assertTrue(p.evaluate(GREEN, c), cols)
        self.assertNotEqual(cols["trend"][0], cols["trend"][1])         # two shades
        self.assertNotEqual(cols["towers"][0], cols["towers"][1])
        # v0.99h: towers sway gently (max +-5 deg) around their real slope
        self.assertTrue(abs(cols["angles"][0] + 4) <= 5.001 and abs(cols["angles"][1] - 1.3) <= 5.001, cols)
        self.assertTrue(set(cols["dots"]) <= {"#9dffb0", "#12863f", "#1de9b6"}, cols["dots"])
        # yellow ... green (blend may still be a hair short of 100%)
        y = int(cols["bars"][0][1:], 16)
        self.assertTrue(((y >> 16) & 255) > 200 and ((y >> 8) & 255) > 200 and (y & 255) < 120, cols["bars"])
        self.assertTrue(p.evaluate(GREEN, cols["bars"][6]), cols["bars"])
        bars1 = p.evaluate(BARS_MEAN)
        self.assertGreater(bars1, bars0 + 5)                               # bars rise
        self.right(p)                                                      # LEVEL 85 inside the mode
        self.wait(p, "Math.abs(__viz.engine.level - 0.85) < 0.02", 6000)
        self.assertTrue(self.state(p)["amazonia"])
        self.right(p)                                                      # AMAZZONIA OFF
        self.wait(p, "__viz.engine.amazon === 0", 8000)
        self.assertEqual(self.state(p)["level"], 85)                       # no level reset
        p.wait_for_timeout(200)
        self.assertEqual(p.evaluate("__viz.charts[0].lineColors"), ["#ff4757", "#3742fa"])
        self.assertEqual(p.evaluate("[__viz.towers.colG, __viz.towers.colA]"), ["#ff4757", "#3742fa"])
        self.left(p, 2)                                                    # undo back into the mode
        self.wait(p, "__viz.engine.targetAmazon === 1")
        self.assert_clean(p)

    def test_chaos_and_amazonia_exclude_each_other(self):
        p = self.open_stage([chaos(True), amazonia(True), chaos(True)])
        self.right(p)
        self.right(p)
        self.wait(p, "__viz.engine.targetChaos === 0 && __viz.engine.targetAmazon === 1")
        self.right(p)
        self.wait(p, "__viz.engine.targetChaos === 1 && __viz.engine.targetAmazon === 0")
        self.left(p)
        self.wait(p, "__viz.engine.targetChaos === 0 && __viz.engine.targetAmazon === 1")

    def test_live_key_a_and_regia(self):
        stage = self.open_stage([level(50)])
        regia = self.open_regia()
        regia.keyboard.press("a")
        self.wait(stage, "__viz.engine.targetAmazon === 1")
        stage.bring_to_front()
        regia.wait_for_function("() => /A ON/.test(document.querySelector('[data-testid=engine]').textContent)",
                                timeout=8000)
        stage.keyboard.press("a")
        self.wait(stage, "__viz.engine.targetAmazon === 0")


class TestDisconnect(E2EBase):
    def test_removes_video_and_image_keeps_audio_then_undo(self):
        evs = [audio_play("beep.wav", loop=True, id="au"), video_play(id="v1"),
               image_show(id="im"), disconnect(id="dc")]
        p = self.open_stage(evs)
        self.right(p, 2)
        self.wait_video_playing(p)
        self.right(p)
        self.wait_image(p, "esempio-png.png")
        self.right(p)
        self.wait_image_gone(p)
        self.wait(p, "__viz.video.el === null", 3000)
        self.wait(p, "__viz.engine.targetPower === 0")
        self.assertFalse(self.state(p)["power"])
        self.waitf(p, AUDIO_PLAYING, 1)                                    # audio continues
        self.wait(p, "!__viz.renderPaused", 3000)
        # DISCONNECTED text once power has faded
        self.wait(p, "__viz.engine.power < 0.5", 9000)
        p.wait_for_timeout(200)
        txt = p.evaluate("__viz.charts[0].chart.getOption().graphic[0].elements.map(e => e.style && e.style.text)")
        self.assertIn("DISCONNECTED", txt)
        # undo: state back (power on, image back), video NOT restarted
        self.left(p)
        self.wait(p, "__viz.engine.targetPower === 1")
        self.wait_image(p, "esempio-png.png")
        self.assertIsNone(p.evaluate("__viz.video.el"))
        self.assert_clean(p)


class TestVideoMuted(E2EBase):
    def test_muted_video_keeps_background_audio(self):
        evs = [audio_play("beep.wav", loop=True, id="au"), video_play(id="vm", muted=True), video_play(id="vs")]
        p = self.open_stage(evs)
        regia = self.open_regia()
        p.bring_to_front()
        self.right(p)
        self.waitf(p, AUDIO_PLAYING, 1)
        self.right(p)
        self.wait_video_playing(p)
        self.assertTrue(p.evaluate("__viz.video.el.muted"))
        self.assertTrue(p.evaluate("__viz.video.status().silent"))
        self.waitf(p, AUDIO_PLAYING, 1)                                    # previous audio still there
        regia.wait_for_function("() => /\\(muto\\)/.test(document.body.innerText)", timeout=6000)
        self.right(p)                                                      # normal video: with sound
        self.wait(p, "__viz.video.cueId === 'vs'", 4000)
        self.wait_video_playing(p)
        self.assertFalse(p.evaluate("__viz.video.el.muted"))
        self.assertFalse(p.evaluate("__viz.video.status().silent"))
        self.assert_clean(p)

    def test_editor_checkbox_and_new_types(self):
        self.write_show([video_play(id="v1")])
        ed = self.open_editor()
        ed.locator(tid_sel("event-row")).first.click()
        cb = ed.locator(tid_sel("f-video-muted"))
        self.assertFalse(cb.is_checked())
        cb.check()
        ed.wait_for_function("() => __editor.show.events[0].muted === true")
        self.assertIn("(muto)", ed.locator(tid_sel("event-list")).inner_text())
        cb.uncheck()
        ed.wait_for_function("() => !('muted' in __editor.show.events[0])")
        for t, label in (("amazonia", "AMAZZONIA ON"), ("disconnect", "DISCONNECTED")):
            ed.select_option(tid_sel("add-type"), t)
            ed.click(tid_sel("btn-add"))
            self.assertIn(label, ed.locator(tid_sel("event-list")).inner_text())
        self.assertEqual(self.pageerrors, [])


class TestTowersTitle(E2EBase):
    def test_towers_slope_title(self):
        p = self.open_stage([])
        self.assertEqual(p.inner_text("#towers-container .box-title"), "TOWERS SLOPE")
