"""A. Sequencer basics (cursor, arrows, edge cases, goto)."""
import unittest

from .helpers import (E2EBase, DEFAULT_STATE, level, power, chaos, image_show)


class TestSequencerBasics(E2EBase):
    def test_initial_state_is_default(self):
        p = self.open_stage([level(80), power(False)])
        self.assertEqual(self.state(p), DEFAULT_STATE)
        self.assertEqual(self.cursor(p), 0)
        e = self.engine(p)
        self.assertAlmostEqual(e["tl"], 0.5)
        self.assertEqual(e["tp"], 1)
        self.assertEqual(e["tc"], 0)
        self.assertIsNone(p.evaluate("__viz.image.current"))
        self.assertFalse(p.evaluate("__viz.image.visible"))
        self.assertEqual(p.evaluate("__viz.seq.events.length"), 2)
        self.assertEqual(p.evaluate("__viz.seq.title"), "Test")
        self.assertIsNone(p.evaluate("__viz.seq.showError"))
        self.assert_clean(p)

    def test_right_executes_left_undoes(self):
        p = self.open_stage([level(80), power(False), chaos(True)])
        self.right(p)
        self.assertEqual(self.cursor(p), 1)
        self.assertEqual(self.state(p)["level"], 80)
        self.assertAlmostEqual(self.engine(p)["tl"], 0.8)
        self.right(p)
        self.assertEqual(self.cursor(p), 2)
        self.assertFalse(self.state(p)["power"])
        self.assertEqual(self.engine(p)["tp"], 0)
        self.right(p)
        self.assertEqual(self.cursor(p), 3)
        self.assertTrue(self.state(p)["chaos"])
        self.left(p)
        self.assertEqual(self.cursor(p), 2)
        self.assertFalse(self.state(p)["chaos"])
        self.assertEqual(self.engine(p)["tc"], 0)
        self.left(p, 2)
        self.assertEqual(self.cursor(p), 0)
        self.assertEqual(self.state(p), DEFAULT_STATE)
        e = self.engine(p)
        self.assertAlmostEqual(e["tl"], 0.5)
        self.assertEqual((e["tp"], e["tc"]), (1, 0))
        self.assert_clean(p)

    def test_left_at_cursor_zero_is_noop(self):
        p = self.open_stage([level(80)])
        self.left(p)
        self.left(p, 3)
        self.assertEqual(self.cursor(p), 0)
        self.assertEqual(self.state(p), DEFAULT_STATE)
        self.assertAlmostEqual(self.engine(p)["tl"], 0.5)
        self.assertFalse(p.evaluate("__viz.seq.prev()"))
        self.assert_clean(p)

    def test_right_at_end_is_noop(self):
        p = self.open_stage([level(80), level(20)])
        self.right(p, 2)
        self.assertEqual(self.cursor(p), 2)
        self.right(p, 3)
        self.assertEqual(self.cursor(p), 2)
        self.assertEqual(self.state(p)["level"], 20)
        self.assertAlmostEqual(self.engine(p)["tl"], 0.2)
        self.assertFalse(p.evaluate("__viz.seq.next()"))
        self.assert_clean(p)

    def test_empty_show_arrows_are_noop(self):
        p = self.open_stage([])
        self.assertEqual(p.evaluate("__viz.seq.events.length"), 0)
        self.right(p, 2)
        self.left(p, 2)
        self.assertEqual(self.cursor(p), 0)
        self.assertEqual(self.state(p), DEFAULT_STATE)
        self.assertEqual(p.evaluate("__viz.status().total"), 0)
        self.assert_clean(p)

    def test_key_autorepeat_is_ignored(self):
        p = self.open_stage([level(80), level(20)])
        p.evaluate("""() => {
            for (let i = 0; i < 5; i++)
                document.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight', repeat: true, bubbles: true}));
        }""")
        p.wait_for_timeout(200)
        self.assertEqual(self.cursor(p), 0)
        # a non-repeat one still works, then repeated left is ignored
        self.right(p)
        self.assertEqual(self.cursor(p), 1)
        p.evaluate("""() => {
            for (let i = 0; i < 5; i++)
                document.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowLeft', repeat: true, bubbles: true}));
        }""")
        p.wait_for_timeout(200)
        self.assertEqual(self.cursor(p), 1)
        self.assert_clean(p)

    def test_key_autorepeat_ignored_for_manual_keys(self):
        p = self.open_stage([level(80)])
        p.evaluate("""() => document.dispatchEvent(new KeyboardEvent('keydown', {key: 'p', repeat: true, bubbles: true}))""")
        p.wait_for_timeout(100)
        self.assertEqual(self.engine(p)["tp"], 1)
        self.press(p, "p")
        self.assertEqual(self.engine(p)["tp"], 0)

    def test_rapid_presses_exact_cursor(self):
        evs = [level(10 + i) for i in range(12)]
        p = self.open_stage(evs)
        self.right(p, 10)
        self.assertEqual(self.cursor(p), 10)
        self.assertEqual(self.state(p)["level"], 19)
        self.assertAlmostEqual(self.engine(p)["tl"], 0.19)
        self.left(p, 10)
        self.assertEqual(self.cursor(p), 0)
        self.assertEqual(self.state(p), DEFAULT_STATE)
        # overshoot both ways quickly
        self.right(p, 15)
        self.assertEqual(self.cursor(p), 12)
        self.left(p, 15)
        self.assertEqual(self.cursor(p), 0)
        self.assert_clean(p)

    def test_arrow_keys_prevent_default(self):
        p = self.open_stage([level(80)])
        r = p.evaluate("""() => {
            const e = new KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true, cancelable: true});
            document.dispatchEvent(e);
            return e.defaultPrevented;
        }""")
        self.assertTrue(r)
        self.assertEqual(self.cursor(p), 1)

    def test_goto_via_seq_clamps_and_applies_full_state(self):
        evs = [level(80), power(False), chaos(True), level(10)]
        p = self.open_stage(evs)
        p.evaluate("__viz.seq.goto(3)")
        self.assertEqual(self.cursor(p), 3)
        self.assertEqual(self.state(p), {"level": 80, "power": False, "chaos": True, "amazonia": False, "bagai": False, "image": None, "slideshow": None, "black": False, "intermission": None, "bars": [None] * 7})
        e = self.engine(p)
        self.assertEqual((e["tp"], e["tc"]), (0, 1))
        p.evaluate("__viz.seq.goto(99)")
        self.assertEqual(self.cursor(p), 4)
        p.evaluate("__viz.seq.goto(-5)")
        self.assertEqual(self.cursor(p), 0)
        self.assertEqual(self.state(p), DEFAULT_STATE)

    def test_goto_via_regia(self):
        evs = [level(80), power(False), chaos(True), level(10), level(30)]
        stage = self.open_stage(evs)
        regia = self.open_regia()
        regia.evaluate("__regia.send({cmd: 'goto', index: 3})")
        self.wait(stage, "__viz.seq.cursor === 3")
        self.assertEqual(self.state(stage), {"level": 80, "power": False, "chaos": True, "amazonia": False, "bagai": False, "image": None, "slideshow": None, "black": False, "intermission": None, "bars": [None] * 7})
        # next executes the cue at index 3
        self.right(stage)
        self.assertEqual(self.state(stage)["level"], 10)
        regia.evaluate("__regia.send({cmd: 'goto', index: 0})")
        self.wait(stage, "__viz.seq.cursor === 0")
        self.assertEqual(self.state(stage), DEFAULT_STATE)
        self.assert_clean(stage)

    def test_reload_keeps_cursor_and_applies_state(self):
        p = self.open_stage([level(80), level(20)])
        self.right(p)
        self.write_show([level(70), level(60), level(50)], "Nuovo")
        p.evaluate("__viz.seq.reload()")
        self.assertEqual(p.evaluate("__viz.seq.events.length"), 3)
        self.assertEqual(self.cursor(p), 1)
        self.assertEqual(self.state(p)["level"], 70)
        self.assertEqual(p.evaluate("__viz.seq.title"), "Nuovo")
        self.assertAlmostEqual(self.engine(p)["tl"], 0.7)

    def test_event_with_image_state_reflects_in_seq_state(self):
        p = self.open_stage([image_show()])
        self.right(p)
        self.assertEqual(self.state(p)["image"], "esempio-png.png")
        self.left(p)
        self.assertIsNone(self.state(p)["image"])


if __name__ == "__main__":
    unittest.main()
