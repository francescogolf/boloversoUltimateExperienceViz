"""J. Undo chains over a mixed show (state checked against an independent reference model)."""
import unittest

from .helpers import (E2EBase, DEFAULT_STATE, ref_state, level, power, chaos, audio_play, audio_stop,
                      video_play, video_stop, image_show, image_hide)


def mixed_show():
    return [
        level(80, id="m01"),
        image_show("esempio-png.png", id="m02"),
        audio_play("beep.wav", loop=True, id="m03"),
        chaos(True, id="m04"),                          # clears image
        audio_play("esempio-mp3.mp3", id="m05"),
        video_play(id="m06"),
        level(100, id="m07"),
        power(False, id="m08"),
        video_stop(id="m09"),
        audio_stop(id="m10"),
        power(True, id="m11"),                          # off -> on : level 30
        image_show("altra.png", id="m12"),
    ]


class TestUndoChain(E2EBase):
    def check_state(self, p, evs, cursor):
        self.assertEqual(self.cursor(p), cursor)
        self.assertEqual(self.state(p), ref_state(evs, cursor), "state a cursor=%d" % cursor)
        exp = ref_state(evs, cursor)
        e = self.engine(p)
        self.assertAlmostEqual(e["tl"], exp["level"] / 100, msg="targetLevel a cursor=%d" % cursor)
        self.assertEqual(e["tp"], 1 if exp["power"] else 0, "targetPower a cursor=%d" % cursor)
        self.assertEqual(e["tc"], 1 if exp["chaos"] else 0, "targetChaos a cursor=%d" % cursor)

    def test_full_forward_backward_returns_to_default(self):
        evs = mixed_show()
        p = self.open_stage(evs)
        n = len(evs)
        for i in range(1, n + 1):
            self.right(p)
            p.wait_for_timeout(120)
            self.check_state(p, evs, i)
            if i == 6:
                self.wait_video_playing(p)
        # at the end: audio_stop ran, video stopped, last image shown
        self.wait(p, "__viz.audio.voices.length === 0 && __viz.video.el === null", 4000)
        self.wait_image(p, "altra.png")
        for i in range(n - 1, -1, -1):
            self.left(p)
            p.wait_for_timeout(120)
            self.check_state(p, evs, i)
        self.assertEqual(self.state(p), DEFAULT_STATE)
        self.assertEqual(self.cursor(p), 0)
        self.assert_idle_media(p)
        self.wait_image_gone(p)
        self.assertFalse(p.evaluate("__viz.renderPaused"))
        self.assert_clean(p)

    def test_forward_again_after_full_undo(self):
        evs = mixed_show()
        p = self.open_stage(evs)
        n = len(evs)
        self.right(p, 6)
        self.wait_video_playing(p)          # (an immediate video_stop is covered by TestVideoRapid in test_04_video)
        self.right(p, n - 6)
        self.left(p, n)
        self.assertEqual(self.cursor(p), 0)
        for i in range(1, n + 1):
            if i == 7:
                self.wait_video_playing(p)
            self.right(p)
            p.wait_for_timeout(100)
            self.check_state(p, evs, i)
        self.wait_image(p, "altra.png")
        self.assertEqual(self.state(p), ref_state(evs, n))
        self.wait(p, "__viz.audio.voices.length === 0")
        self.assert_clean(p)

    def test_undo_with_media_still_running_stops_everything(self):
        # go to the middle (audio x2 + video running), undo back to 0: nothing may keep playing
        evs = mixed_show()
        p = self.open_stage(evs)
        self.right(p, 6)
        self.wait_video_playing(p)
        self.wait(p, "__viz.audio.voices.length === 2")
        self.left(p, 6)
        self.assertEqual(self.cursor(p), 0)
        self.assertEqual(self.media_counts(p)["voices"], 0)
        self.wait(p, "__viz.video.el === null", 3000)
        self.assertEqual(p.evaluate("document.querySelectorAll('video').length"), 0)
        self.assertEqual(self.state(p), DEFAULT_STATE)
        self.assert_clean(p)

    def test_zigzag_keeps_cursor_consistent(self):
        evs = mixed_show()
        p = self.open_stage(evs)
        pattern = [1, 1, 1, -1, 1, 1, -1, -1, -1, 1, 1, 1, 1, 1, -1, 1, 1, 1, 1, 1, 1, -1, -1, -1, -1]
        cur = 0
        for d in pattern:
            if d > 0:
                self.right(p)
                cur = min(cur + 1, len(evs))
            else:
                self.left(p)
                cur = max(cur - 1, 0)
            self.assertEqual(self.cursor(p), cur)
            self.assertEqual(self.state(p), ref_state(evs, cur))
        self.assertEqual(self.pageerrors, [])

    def test_goto_in_chain_stops_media_and_applies_state(self):
        evs = mixed_show()
        p = self.open_stage(evs)
        self.right(p, 6)
        self.wait_video_playing(p)
        p.evaluate("__viz.seq.goto(3)")
        self.assertEqual(self.state(p), ref_state(evs, 3))
        self.assertEqual(self.media_counts(p)["voices"], 0)
        self.wait(p, "__viz.video.el === null", 3000)
        self.right(p, 9)
        self.assertEqual(self.cursor(p), 12)
        self.assertEqual(self.state(p), ref_state(evs, 12))


if __name__ == "__main__":
    unittest.main()
