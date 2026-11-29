"""N. v0.99 bars: held bars (cue + regia live), trend liveliness, editor support."""
import itertools
import statistics
import unittest

from .helpers import E2EBase, level, power, image_show, audio_play

_n = itertools.count(1)


def bar(b, v, **kw):
    return dict(id="bar%d" % next(_n), type="bar", bar=b, value=v, **kw)


def bar_release(b, **kw):
    return dict(id="brl%d" % next(_n), type="bar_release", bar=b, **kw)


def tid(name):
    return "[data-testid=%s]" % name


class TestBars(E2EBase):
    # ---- helpers ------------------------------------------------------------
    def hold(self, page):
        return page.evaluate("__viz.engine.barHold.slice()")

    def last(self, page):
        return page.evaluate("__viz.engine.lastBars.slice()")

    def drawn(self, page):
        return page.evaluate("__viz.charts[2].chart.getOption().series[0].data.map(d => d.value)")

    def wait_near(self, page, i, target, tol=12, timeout=8000):
        self.waitf(page, "([i, t, tol]) => Math.abs(__viz.engine.lastBars[i] - t) <= tol",
                   [i, target, tol], timeout)

    def sample(self, page, i, n=10, every=500):
        out = []
        for _ in range(n):
            out.append(page.evaluate("(i) => __viz.engine.lastBars[i]", i))
            page.wait_for_timeout(every)
        return out

    # ---- cues ---------------------------------------------------------------
    def test_bar_cue_holds_and_keeps_oscillating(self):
        stage = self.open_stage([bar(3, 70)])
        self.right(stage)
        self.assertEqual(self.hold(stage)[2], 70)
        self.assertEqual([h for i, h in enumerate(self.hold(stage)) if i != 2], [None] * 6)
        self.wait_near(stage, 2, 70)
        vals = self.sample(stage, 2, n=12)
        for v in vals:
            self.assertLessEqual(abs(v - 70), 15, vals)
        self.assertGreater(max(vals) - min(vals), 1.0, "la barra agganciata deve oscillare: %s" % vals)
        # the chart really draws the held level
        d = self.drawn(stage)
        self.assertEqual(len(d), 7)
        self.assertLessEqual(abs(d[2] - 70), 15)
        self.assert_clean(stage)

    def test_unheld_bars_keep_moving(self):
        stage = self.open_stage([])
        a = self.sample(stage, 0, n=10)
        self.assertGreater(max(a) - min(a), 4, a)
        for v in self.last(stage):
            self.assertTrue(0 <= v <= 100)

    def test_release_glides_back(self):
        stage = self.open_stage([bar(1, 3), bar_release(1)])   # bar 1 (pressure) is naturally high (~70+)
        self.right(stage)
        self.wait_near(stage, 0, 3, tol=15)
        self.assertEqual(self.hold(stage)[0], 3)
        self.right(stage)
        self.assertIsNone(self.hold(stage)[0])
        self.wait(stage, "__viz.engine.lastBars[0] > 35", 6000)
        self.assert_clean(stage)

    def test_hold_glides_smoothly(self):
        # right after the cue the bar is not yet at the level (~1.5 s glide), then it is
        stage = self.open_stage([bar(1, 2)])
        self.wait(stage, "__viz.engine.lastBars[0] > 45", 5000)
        self.right(stage)
        self.wait_near(stage, 0, 2, tol=15, timeout=6000)

    def test_release_all(self):
        stage = self.open_stage([bar(1, 10), bar(5, 90), bar(7, 50), bar_release(0)])
        self.right(stage, 3)
        self.assertEqual([h is not None for h in self.hold(stage)],
                         [True, False, False, False, True, False, True])
        self.right(stage)
        self.assertEqual(self.hold(stage), [None] * 7)
        self.assertEqual(self.state(stage)["bars"], [None] * 7)

    def test_release_one_keeps_others(self):
        stage = self.open_stage([bar(2, 20), bar(6, 80), bar_release(2)])
        self.right(stage, 3)
        self.assertEqual(self.hold(stage), [None, None, None, None, None, 80, None])

    def test_overwrite_hold(self):
        stage = self.open_stage([bar(4, 20), bar(4, 85)])
        self.right(stage, 2)
        self.assertEqual(self.hold(stage)[3], 85)
        self.wait_near(stage, 3, 85, tol=15)

    def test_undo_restores_previous_hold(self):
        stage = self.open_stage([bar(1, 20), bar(1, 90), bar_release(1)])
        self.right(stage, 3)
        self.assertIsNone(self.hold(stage)[0])
        self.left(stage)
        self.assertEqual(self.hold(stage)[0], 90)
        self.left(stage)
        self.assertEqual(self.hold(stage)[0], 20)
        self.wait_near(stage, 0, 20, tol=15)
        self.left(stage, 2)
        self.assertEqual(self.hold(stage), [None] * 7)

    def test_goto_applies_bars(self):
        stage = self.open_stage([bar(1, 20), bar(7, 60), bar_release(1), level(10)])
        stage.evaluate("__viz.seq.goto(2)")
        self.assertEqual(self.hold(stage), [20, None, None, None, None, None, 60])
        stage.evaluate("__viz.seq.goto(3)")
        self.assertEqual(self.hold(stage), [None, None, None, None, None, None, 60])
        stage.evaluate("__viz.seq.goto(0)")
        self.assertEqual(self.hold(stage), [None] * 7)

    def test_reload_keeps_holds(self):
        stage = self.open_stage([bar(2, 33), level(10)])
        self.right(stage)
        stage.evaluate("__viz.seq.reload()")
        self.wait(stage, "__viz.seq.events.length === 2")
        self.assertEqual(self.hold(stage)[1], 33)

    def test_bar_cue_clears_image(self):
        stage = self.open_stage([image_show("altra.png"), bar(1, 50)])
        self.right(stage)
        self.wait_image(stage, "altra.png")
        self.right(stage)
        self.wait_image_gone(stage)
        self.assertEqual(self.hold(stage)[0], 50)

    def test_power_off_pulls_held_bar_to_zero(self):
        stage = self.open_stage([bar(2, 80), power(False)])
        self.right(stage)
        self.wait_near(stage, 1, 80, tol=15)
        self.right(stage)
        self.wait(stage, "__viz.engine.lastBars[1] < 6", 30000)
        self.wait(stage, "__viz.engine.lastBars.every(v => v < 8)", 10000)

    def test_chaos_amplifies_hold_but_stays_attached(self):
        stage = self.open_stage([bar(2, 50)])
        stage.evaluate("__viz.engine.setBarHold(1, 50); __viz.engine.setChaos(true)")
        stage.wait_for_timeout(4000)
        vals = self.sample(stage, 1, n=10, every=300)
        self.assertGreater(max(vals) - min(vals), 3, vals)
        for v in vals:
            self.assertTrue(0 <= v <= 100)

    # ---- regia live ---------------------------------------------------------
    def test_regia_panel_set_release_release_all(self):
        stage = self.open_stage([level(50)])
        regia = self.open_regia()
        self.assertEqual(regia.locator(tid("bar-btn")).count(), 7)
        self.assertEqual(regia.locator(tid("bar-held")).count(), 7)
        self.assertTrue(regia.locator(tid("bars-panel")).is_visible())
        for i in range(1, 8):
            self.assertEqual(regia.locator("[data-testid=bar-held][data-bar='%d']" % i).inner_text().strip(), "—")
        # select bar 4, value 35
        regia.click("[data-testid=bar-btn][data-bar='4']")
        regia.fill(tid("bar-value"), "35")
        regia.click(tid("bar-set"))
        self.wait(stage, "__viz.engine.barHold[3] === 35", 5000)
        regia.wait_for_function(
            "() => document.querySelector(\"[data-testid=bar-held][data-bar='4']\").textContent.trim() === '35'",
            timeout=5000)
        self.wait_near(stage, 3, 35, tol=15)
        # a second bar
        regia.click("[data-testid=bar-btn][data-bar='6']")
        regia.fill(tid("bar-value"), "90")
        regia.click(tid("bar-set"))
        self.wait(stage, "__viz.engine.barHold[5] === 90", 5000)
        # release bar 6 only
        regia.click(tid("bar-release"))
        self.wait(stage, "__viz.engine.barHold[5] === null", 5000)
        self.assertEqual(self.hold(stage)[3], 35)
        # release all
        regia.click("[data-testid=bar-btn][data-bar='2']")
        regia.click(tid("bar-set"))
        self.wait(stage, "__viz.engine.barHold[1] === 90", 5000)
        regia.click(tid("bar-release-all"))
        self.wait(stage, "__viz.engine.barHold.every(h => h === null)", 5000)
        regia.wait_for_function(
            "() => [...document.querySelectorAll('[data-testid=bar-held]')].every(e => e.textContent.trim() === '—')",
            timeout=5000)
        self.assert_clean(stage)

    def test_regia_bar_inputs_do_not_trigger_shortcuts(self):
        stage = self.open_stage([level(50)])
        regia = self.open_regia()
        regia.click(tid("bar-value"))
        regia.keyboard.press("w")
        regia.keyboard.press("p")
        regia.keyboard.press("l")
        regia.keyboard.press("ArrowRight")
        regia.wait_for_timeout(500)
        e = self.engine(stage)
        self.assertEqual((e["tl"], e["tp"], e["tc"]), (0.5, 1, 0))
        self.assertEqual(self.cursor(stage), 0)

    def test_regia_slider_and_number_in_sync_and_clamped(self):
        stage = self.open_stage([])
        regia = self.open_regia()
        regia.fill("#bar-slider", "25")
        self.assertEqual(regia.input_value(tid("bar-value")), "25")
        regia.fill(tid("bar-value"), "140")
        regia.click(tid("bar-set"))
        self.wait(stage, "__viz.engine.barHold[0] === 100", 5000)

    def test_regia_override_is_replaced_by_sequence_state_on_undo(self):
        stage = self.open_stage([bar(1, 20), level(10)])
        regia = self.open_regia()
        self.right(stage)
        regia.click("[data-testid=bar-btn][data-bar='3']")
        regia.fill(tid("bar-value"), "60")
        regia.click(tid("bar-set"))
        self.wait(stage, "__viz.engine.barHold[2] === 60", 5000)
        self.right(stage)       # level cue
        self.left(stage)        # undo -> full state of the sequence: bar 3 free again
        self.assertEqual(self.hold(stage), [20, None, None, None, None, None, None])

    def test_cue_list_renders_bar_events(self):
        self.open_stage([bar(2, 75, label="Pressione"), bar_release(0), bar_release(3)])
        regia = self.open_regia()
        regia.wait_for_function("() => document.querySelectorAll('[data-testid=cue-row]').length === 3")
        rows = regia.locator(tid("cue-row"))
        self.assertIn("BARRA 2", rows.nth(0).inner_text())
        self.assertIn("75", rows.nth(0).inner_text())
        self.assertIn("Pressione", rows.nth(0).inner_text())
        self.assertIn("TUTTE", rows.nth(1).inner_text())
        self.assertIn("RILASCIA BARRA 3", rows.nth(2).inner_text())
        self.assertEqual(regia.locator(".badge.t-bar").count(), 1)
        self.assertEqual(regia.locator(".badge.t-bar_release").count(), 2)

    # ---- trend ---------------------------------------------------------------
    def test_trend_is_lively_and_wobbles(self):
        stage = self.open_stage([])
        stage.evaluate("__viz.engine.setLevel(0.5)")
        stage.wait_for_timeout(7000)
        self.assertGreaterEqual(stage.evaluate("__viz.engine.wobbleCount"), 1)
        for key in ("dataA", "dataB"):
            data = stage.evaluate("__viz.charts[0].%s.slice(-120)" % key)   # last ~6 s
            self.assertGreaterEqual(len(data), 100)
            sd = statistics.pstdev(data)
            # v0.99b: mirrored lines around m=50, |A - m| <= 8, but still moving
            self.assertGreater(sd, 1.5, "%s: deviazione standard troppo bassa (%.2f)" % (key, sd))
            self.assertLess(sd, 8, "%s: troppo variabile (%.2f)" % (key, sd))
            for v in data:
                self.assertLessEqual(abs(v - 50), 8.01, "%s fuori da +-8: %s" % (key, v))

    def test_trend_moves_also_at_extreme_levels(self):
        stage = self.open_stage([level(100)])
        self.right(stage)
        self.wait(stage, "__viz.engine.level > 0.997", 12000)   # spring settled
        stage.wait_for_timeout(5500)
        data = stage.evaluate("__viz.charts[0].dataA.slice(-100)")
        self.assertGreater(max(data) - min(data), 3,"a livello 100 il trend deve muoversi")
        self.assertLessEqual(max(abs(v - 100) for v in data), 8.01)

    def test_trend_flat_when_power_off(self):
        stage = self.open_stage([power(False)])
        self.right(stage)
        stage.wait_for_timeout(300)
        stage.evaluate("__viz.engine.power = 0")        # skip the slow 13 s fade
        stage.evaluate("__viz.engine.targetPower = 0")
        stage.wait_for_timeout(3000)
        data = stage.evaluate("__viz.charts[0].dataA.slice(-40)")
        self.assertLess(max(data) - min(data), 3, data)

    # ---- editor --------------------------------------------------------------
    def ed_add(self, ed, typ):
        n = ed.evaluate("__editor.show.events.length")
        ed.select_option(tid("add-type"), typ)
        ed.click(tid("btn-add"))
        ed.wait_for_function("(n) => __editor.show.events.length === n + 1", arg=n)

    def test_editor_bar_events_and_mouth(self):
        ed = self.open_editor()
        self.ed_add(ed, "bar")
        ev = ed.evaluate("__editor.show.events[0]")
        self.assertEqual((ev["type"], ev["bar"], ev["value"]), ("bar", 1, 80))
        ed.select_option(tid("f-bar"), "5")
        ed.fill(tid("f-value"), "42")
        self.assertEqual(ed.input_value(tid("f-value-range")), "42")
        ed.fill(tid("f-value-range"), "64")
        self.assertEqual(ed.input_value(tid("f-value")), "64")
        ev = ed.evaluate("__editor.show.events[0]")
        self.assertEqual((ev["bar"], ev["value"]), (5, 64))
        self.assertIn("BARRA 5", ed.locator(tid("event-row")).nth(0).inner_text())

        self.ed_add(ed, "bar_release")
        ev = ed.evaluate("__editor.show.events[1]")
        self.assertEqual((ev["type"], ev["bar"]), ("bar_release", 0))
        self.assertEqual(ed.input_value(tid("f-bar")), "0")
        self.assertIn("TUTTE", ed.locator(tid("event-row")).nth(1).inner_text())
        ed.select_option(tid("f-bar"), "3")
        self.assertEqual(ed.evaluate("__editor.show.events[1].bar"), 3)

        self.ed_add(ed, "audio_play")
        mouth = ed.locator(tid("f-mouth"))
        self.assertTrue(mouth.is_checked())
        self.assertNotIn("mouth", ed.evaluate("__editor.show.events[2]"))
        mouth.uncheck()
        self.assertIs(ed.evaluate("__editor.show.events[2].mouth"), False)
        mouth.check()
        self.assertNotIn("mouth", ed.evaluate("__editor.show.events[2]"))
        mouth.uncheck()

        ed.click(tid("btn-save"))
        ed.wait_for_function(
            "() => /^Salvato/.test(document.querySelector('[data-testid=save-result]').textContent)", timeout=6000)
        saved = self.read_show()["events"]
        self.assertEqual([e["type"] for e in saved], ["bar", "bar_release", "audio_play"])
        self.assertEqual((saved[0]["bar"], saved[0]["value"]), (5, 64))
        self.assertEqual(saved[1]["bar"], 3)
        self.assertIs(saved[2]["mouth"], False)
        self.assertEqual(self.pageerrors, [])

    def test_editor_loads_existing_bar_events(self):
        self.write_show([bar(7, 100), bar_release(0), audio_play("beep.wav", mouth=False)])
        ed = self.open_editor()
        self.assertEqual(ed.input_value(tid("f-bar")), "7")
        self.assertEqual(ed.input_value(tid("f-value")), "100")
        ed.locator(tid("event-row")).nth(1).click()
        ed.wait_for_function("() => document.querySelector('[data-testid=f-bar]').value === '0'")
        ed.locator(tid("event-row")).nth(2).click()
        ed.wait_for_function("() => document.querySelector('[data-testid=f-mouth]')")
        self.assertFalse(ed.locator(tid("f-mouth")).is_checked())
        self.assertFalse(ed.evaluate("__editor.dirty"))

    def test_editor_rejects_out_of_range_bar_value(self):
        ed = self.open_editor()
        self.ed_add(ed, "bar")
        ed.fill(tid("f-value"), "150")
        ed.wait_for_function("() => document.querySelector('[data-testid=form-errors]').textContent.length > 0")
        self.assertTrue(ed.locator(tid("btn-save")).is_disabled())


if __name__ == "__main__":
    unittest.main()
