"""B. LEVEL, C. POWER, D. CHAOS events (and their interplay with the manual W/S/P/L keys)."""
import unittest

from .helpers import E2EBase, level, power, chaos


class TestLevel(E2EBase):
    def converge(self, p, target, timeout=6000):
        self.waitf(p, "(t) => Math.abs(__viz.engine.level - t) < 0.03", target, timeout)

    def test_values_1_100_37(self):
        p = self.open_stage([level(1), level(100), level(37)])
        for i, v in enumerate((1, 100, 37), start=1):
            self.right(p)
            self.assertEqual(self.cursor(p), i)
            self.assertAlmostEqual(self.engine(p)["tl"], v / 100)
            self.assertEqual(self.state(p)["level"], v)
            self.converge(p, v / 100)
        self.assert_clean(p)

    def test_level_100_triggers_peak(self):
        p = self.open_stage([level(100)])
        self.assertLess(self.engine(p)["peak"], 0.1)
        self.right(p)
        self.wait(p, "__viz.engine.peak > 0.5", 8000)
        self.assertGreater(self.engine(p)["level"], 0.9)

    def test_peak_released_when_level_drops(self):
        p = self.open_stage([level(100), level(40)])
        self.right(p)
        self.wait(p, "__viz.engine.peak > 0.5", 8000)
        self.right(p)
        self.wait(p, "__viz.engine.peak < 0.2", 8000)

    def test_undo_restores_previous_level(self):
        p = self.open_stage([level(80), level(20)])
        self.right(p, 2)
        self.assertAlmostEqual(self.engine(p)["tl"], 0.2)
        self.left(p)
        self.assertAlmostEqual(self.engine(p)["tl"], 0.8)
        self.converge(p, 0.8)
        self.left(p)
        self.assertAlmostEqual(self.engine(p)["tl"], 0.5)
        self.converge(p, 0.5)

    def test_undo_overrides_manual_nudges(self):
        p = self.open_stage([level(80)])
        self.right(p)
        self.press(p, "w")
        self.assertGreater(self.engine(p)["tl"], 0.85)
        self.left(p)
        self.assertAlmostEqual(self.engine(p)["tl"], 0.5)     # full state re-applied
        self.assertEqual(self.engine(p)["tp"], 1)

    def test_level_while_power_off_sets_target_only(self):
        p = self.open_stage([power(False), level(70)])
        self.right(p, 2)
        e = self.engine(p)
        self.assertAlmostEqual(e["tl"], 0.7)
        self.assertEqual(e["tp"], 0)                 # power stays off
        self.assertFalse(self.state(p)["power"])
        self.converge(p, 0.7)
        self.assertEqual(self.engine(p)["tp"], 0)


class TestPower(E2EBase):
    def test_off_sets_target_and_power_decays(self):
        p = self.open_stage([power(False)])
        self.right(p)
        self.assertEqual(self.engine(p)["tp"], 0)
        self.assertFalse(self.state(p)["power"])
        self.wait(p, "__viz.engine.power < 0.8", 6000)
        a = self.engine(p)["power"]
        p.wait_for_timeout(600)
        self.assertLess(self.engine(p)["power"], a)
        self.assertAlmostEqual(self.engine(p)["tl"], 0.5)   # level untouched by OFF

    def test_on_from_off_resets_level_to_30(self):
        p = self.open_stage([level(80), power(False), power(True)])
        self.right(p, 3)
        e = self.engine(p)
        self.assertEqual(e["tp"], 1)
        self.assertAlmostEqual(e["tl"], 0.3)
        self.assertEqual(self.state(p)["level"], 30)

    def test_on_when_already_on_keeps_level(self):
        p = self.open_stage([level(80), power(True)])
        self.right(p, 2)
        e = self.engine(p)
        self.assertEqual(e["tp"], 1)
        self.assertAlmostEqual(e["tl"], 0.8)
        self.assertEqual(self.state(p)["level"], 80)

    def test_undo_restores(self):
        p = self.open_stage([level(80), power(False), power(True)])
        self.right(p, 3)
        self.left(p)                                   # undo ON -> off, level 80
        e = self.engine(p)
        self.assertEqual(e["tp"], 0)
        self.assertAlmostEqual(e["tl"], 0.8)
        self.left(p)                                   # undo OFF -> on
        self.assertEqual(self.engine(p)["tp"], 1)
        self.wait(p, "__viz.engine.power > 0.5", 8000)

    def test_manual_p_then_power_on_event_repowers(self):
        p = self.open_stage([power(True)])
        self.press(p, "p")                             # operator kills power by hand
        self.assertEqual(self.engine(p)["tp"], 0)
        self.right(p)                                  # POWER ON: primary-field rule
        self.assertEqual(self.engine(p)["tp"], 1)
        self.assertAlmostEqual(self.engine(p)["tl"], 0.5)   # sequence level untouched

    def test_manual_p_then_power_off_event_keeps_off(self):
        p = self.open_stage([power(False)])
        self.press(p, "p")
        self.assertEqual(self.engine(p)["tp"], 0)
        self.press(p, "p")                             # back on by hand: level 30 (manual rule)
        self.assertEqual(self.engine(p)["tp"], 1)
        self.right(p)
        self.assertEqual(self.engine(p)["tp"], 0)


class TestChaos(E2EBase):
    def test_on_sets_target_and_overlay_runs(self):
        p = self.open_stage([chaos(True)])
        self.assertEqual(self.engine(p)["tc"], 0)
        self.right(p)
        self.assertEqual(self.engine(p)["tc"], 1)
        self.wait(p, "__viz.engine.chaos > 0.5", 8000)
        # the chaos canvas (z-index 999) exists and ends up drawing something
        self.assertEqual(p.evaluate("""() => [...document.querySelectorAll('canvas')]
            .filter(c => getComputedStyle(c).zIndex === '999').length"""), 1)
        self.wait(p, """[...document.querySelectorAll('canvas')]
            .filter(c => getComputedStyle(c).zIndex === '999').some(c => {
                const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
                for (let i = 3; i < d.length; i += 4) if (d[i] > 0) return true;
                return false;
            })""", 8000)

    def test_off_from_on_resets_level_to_30(self):
        p = self.open_stage([level(80), chaos(True), chaos(False)])
        self.right(p, 3)
        e = self.engine(p)
        self.assertEqual(e["tc"], 0)
        self.assertAlmostEqual(e["tl"], 0.3)
        self.assertEqual(self.state(p)["level"], 30)

    def test_off_when_already_off_keeps_level(self):
        p = self.open_stage([level(80), chaos(False)])
        self.right(p, 2)
        e = self.engine(p)
        self.assertEqual(e["tc"], 0)
        self.assertAlmostEqual(e["tl"], 0.8)

    def test_undo(self):
        p = self.open_stage([chaos(True), level(90), chaos(False)])
        self.right(p, 3)
        self.assertEqual(self.engine(p)["tc"], 0)
        self.left(p)
        self.assertEqual(self.engine(p)["tc"], 1)
        self.assertAlmostEqual(self.engine(p)["tl"], 0.9)
        self.left(p)
        self.assertEqual(self.engine(p)["tc"], 1)
        self.assertAlmostEqual(self.engine(p)["tl"], 0.5)
        self.left(p)
        self.assertEqual(self.engine(p)["tc"], 0)

    def test_manual_l_then_chaos_on_event(self):
        p = self.open_stage([chaos(True)])
        self.press(p, "l")                              # manual ON
        self.assertEqual(self.engine(p)["tc"], 1)
        self.press(p, "l")                              # manual OFF (level 30)
        self.assertEqual(self.engine(p)["tc"], 0)
        self.right(p)                                   # CHAOS ON must switch it on again
        self.assertEqual(self.engine(p)["tc"], 1)

    def test_manual_l_then_chaos_off_event(self):
        p = self.open_stage([chaos(False)])
        self.press(p, "l")                              # manual ON while sequence says off
        self.assertEqual(self.engine(p)["tc"], 1)
        self.right(p)                                   # CHAOS OFF primary field -> off
        self.assertEqual(self.engine(p)["tc"], 0)

    def test_undo_overrides_manual_toggles(self):
        p = self.open_stage([chaos(True)])
        self.right(p)
        self.press(p, "p")
        self.press(p, "l")
        self.assertEqual(self.engine(p)["tp"], 0)
        self.assertEqual(self.engine(p)["tc"], 0)
        self.left(p)
        e = self.engine(p)
        self.assertEqual((e["tp"], e["tc"]), (1, 0))


if __name__ == "__main__":
    unittest.main()
