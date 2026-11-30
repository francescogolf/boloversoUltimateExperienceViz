"""Cue groups (with_prev): one ArrowRight fires several events of different
types together; ArrowLeft undoes the whole group. Short, focused checks."""

import unittest

from .helpers import E2EBase, level, audio_play, image_show, chaos

PNG = "esempio-png.png"


def tid(t):
    return "[data-testid=%s]" % t


class TestCueGroups(E2EBase):
    def group_show(self):
        return [audio_play("beep.wav", loop=True, id="g1"),
                dict(image_show(PNG, id="g2"), with_prev=True),
                level(30, id="s1")]

    def test_one_arrow_fires_audio_and_image_together_and_undo_both(self):
        p = self.open_stage(self.group_show())
        self.right(p)
        self.assertEqual(self.cursor(p), 2)
        self.wait_image(p, PNG)
        self.wait(p, "__viz.audio.voices.length === 1 && __viz.audio.voices[0].cueId === 'g1'")
        self.left(p)
        self.assertEqual(self.cursor(p), 0)
        self.wait(p, "__viz.audio.voices.length === 0")
        self.wait_image_gone(p)
        self.assertEqual(self.pageerrors, [])

    def test_next_single_event_after_group_and_goto_inside_group(self):
        evs = [level(80, id="a"), dict(chaos(True, id="b"), with_prev=True), level(10, id="c")]
        p = self.open_stage(evs)
        self.right(p)
        self.assertEqual(self.cursor(p), 2)
        self.assertEqual(p.evaluate("[__viz.engine.targetLevel, __viz.engine.targetChaos]"), [0.8, 1])
        self.right(p)
        self.assertEqual(self.cursor(p), 3)
        self.left(p)
        self.assertEqual(self.cursor(p), 2)
        p.evaluate("__viz.seq.goto(1)")             # inside the group -> its start
        self.assertEqual(self.cursor(p), 0)

    def test_regia_shows_the_whole_next_group(self):
        self.open_stage(self.group_show())
        r = self.open_regia()
        r.wait_for_function(r"() => /\+/.test(document.querySelector('[data-testid=next-card]').textContent)")
        txt = r.locator(tid("next-card")).inner_text()
        self.assertIn("beep.wav", txt)
        self.assertIn(PNG, txt)
        self.assertEqual(r.locator(".cue-row.linked").count(), 1)

    def test_editor_checkbox_saves_with_prev(self):
        self.write_show([level(50, id="a"), level(60, id="b")])
        e = self.open_editor()
        e.locator(tid("event-row")).nth(0).click()
        self.assertTrue(e.locator(tid("f-with-prev")).is_disabled())
        e.locator(tid("event-row")).nth(1).click()
        e.locator(tid("f-with-prev")).check()
        self.assertEqual(e.locator(".event-row.linked").count(), 1)
        e.evaluate("__editor.save()")
        e.wait_for_function("() => !__editor.dirty")
        self.assertIs(self.read_show()["events"][1].get("with_prev"), True)
        e.locator(tid("f-with-prev")).uncheck()
        e.evaluate("__editor.save()")
        e.wait_for_function("() => !__editor.dirty")
        self.assertNotIn("with_prev", self.read_show()["events"][1])


if __name__ == "__main__":
    unittest.main()
