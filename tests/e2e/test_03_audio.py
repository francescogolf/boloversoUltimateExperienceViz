"""E. AUDIO PLAY and F. AUDIO STOP."""
import unittest

from .helpers import (E2EBase, level, audio_play, audio_stop, video_play, image_show)

VOICES_PLAYING = ("(n) => __viz.audio.voices.length === n && "
                  "__viz.audio.voices.every(v => !v.el.paused && v.el.currentTime > 0.15 && v.el.readyState >= 2)")


class TestAudioPlay(E2EBase):
    def playing(self, p, n):
        self.waitf(p, VOICES_PLAYING, n, 15000)

    def test_overlay_stacks_voices(self):
        p = self.open_stage([audio_play(id="a1"), audio_play(id="a2")])
        self.right(p)
        self.assertEqual(self.media_counts(p)["voices"], 1)
        self.right(p)
        self.assertEqual(p.evaluate("__viz.audio.voices.map(v => v.cueId)"), ["a1", "a2"])
        self.playing(p, 2)
        t0 = p.evaluate("__viz.audio.voices.map(v => v.el.currentTime)")
        p.wait_for_timeout(500)
        t1 = p.evaluate("__viz.audio.voices.map(v => v.el.currentTime)")
        for a, b in zip(t0, t1):
            self.assertGreater(b, a)
        st = p.evaluate("__viz.audio.status()")
        self.assertEqual([s["cueId"] for s in st], ["a1", "a2"])
        self.assertEqual(st[0]["file"], "esempio-mp3.mp3")
        self.assert_clean(p)

    def test_replace_stops_previous_voices(self):
        p = self.open_stage([audio_play(id="a1"), audio_play(id="a2"),
                             audio_play(id="a3", mode="replace")])
        self.right(p, 2)
        self.playing(p, 2)
        p.evaluate("window.__old = __viz.audio.voices.map(v => v.el)")
        self.right(p)
        self.assertEqual(p.evaluate("__viz.audio.voices.map(v => v.cueId)"), ["a3"])
        self.assertTrue(p.evaluate("__old.every(e => e.paused && !e.hasAttribute('src'))"))
        self.playing(p, 1)
        self.assert_clean(p)

    def test_replace_with_nothing_playing(self):
        p = self.open_stage([audio_play(id="a1", mode="replace")])
        self.right(p)
        self.playing(p, 1)

    def test_volume_applied(self):
        p = self.open_stage([audio_play(id="a1", volume=0.3), audio_play(id="a2", volume=0),
                             audio_play(id="a3", volume=1)])
        self.right(p, 3)
        vols = p.evaluate("__viz.audio.voices.map(v => v.el.volume)")
        self.assertAlmostEqual(vols[0], 0.3, places=2)
        self.assertEqual(vols[1], 0)
        self.assertEqual(vols[2], 1)

    def test_reload_updates_volume_of_playing_voices(self):
        # a1 is the wav: an mp3 may start with silence, and the signal check needs sound
        p = self.open_stage([audio_play("beep.wav", id="a1", volume=1, loop=True),
                             audio_play(id="a2", volume=1, loop=True)])
        self.right(p, 2)
        self.playing(p, 2)
        p.evaluate("window.__els = __viz.audio.voices.map(v => v.el)")
        # real signal on the Web Audio route, not just the element property
        rms = """async () => { const v = __viz.audio.voices[0], c = v.src.context, a = c.createAnalyser();
            a.fftSize = 32768; v.src.connect(a); await new Promise(r => setTimeout(r, 1000));
            const b = new Float32Array(32768); a.getFloatTimeDomainData(b); v.src.disconnect(a);
            return Math.sqrt(b.reduce((s, x) => s + x * x, 0) / b.length); }"""
        self.assertGreater(p.evaluate(rms), 0)
        self.write_show([audio_play("beep.wav", id="a1", volume=0, loop=True),
                         audio_play(id="a2", volume=0.2, loop=True)])
        p.evaluate("__viz.seq.reload()")
        vols = p.evaluate("__viz.audio.voices.map(v => v.el.volume)")
        self.assertEqual(vols[0], 0)
        self.assertAlmostEqual(vols[1], 0.2, places=2)
        p.wait_for_timeout(300)
        self.assertEqual(p.evaluate(rms), 0)
        # same elements, never restarted
        self.assertTrue(p.evaluate("__viz.audio.voices.every((v, i) => v.el === __els[i] && !v.el.paused)"))
        self.assert_clean(p)

    def test_failed_reload_keeps_volume(self):
        p = self.open_stage([audio_play(id="a1", volume=0.4, loop=True)])
        self.right(p)
        self.playing(p, 1)
        with open(self.show_file, "w", encoding="utf-8") as f:
            f.write("{rotto")
        p.evaluate("__viz.seq.reload()")
        self.assertAlmostEqual(p.evaluate("__viz.audio.voices[0].el.volume"), 0.4, places=2)

    def test_volume_default_is_full_when_omitted(self):
        ev = audio_play(id="a1")
        del ev["volume"]
        p = self.open_stage([ev])
        self.right(p)
        self.assertEqual(p.evaluate("__viz.audio.voices[0].el.volume"), 1)

    def test_loop_flag(self):
        p = self.open_stage([audio_play(id="a1", loop=True), audio_play(id="a2", loop=False)])
        self.right(p, 2)
        self.assertEqual(p.evaluate("__viz.audio.voices.map(v => v.el.loop)"), [True, False])
        self.assertEqual(p.evaluate("__viz.audio.status().map(s => s.loop)"), [True, False])

    def test_loop_actually_loops_wav(self):
        p = self.open_stage([audio_play(file="beep.wav", id="a1", loop=True)])
        self.right(p)
        self.playing(p, 1)
        self.wait(p, "Number.isFinite(__viz.audio.voices[0].el.duration)")
        d = p.evaluate("__viz.audio.voices[0].el.duration")
        self.assertGreater(d, 0.5)
        p.evaluate("__viz.audio.voices[0].el.currentTime = __viz.audio.voices[0].el.duration - 0.3")
        p.wait_for_timeout(1200)
        self.assertEqual(self.media_counts(p)["voices"], 1)         # still alive
        self.assertLess(p.evaluate("__viz.audio.voices[0].el.currentTime"), d - 0.35)  # wrapped around
        self.assertFalse(p.evaluate("__viz.audio.voices[0].el.paused"))

    def test_max_8_voices_oldest_dropped(self):
        evs = [audio_play(file="beep.wav", id="a%d" % i, loop=True) for i in range(1, 10)]
        p = self.open_stage(evs)
        self.right(p, 8)
        self.assertEqual(self.media_counts(p)["voices"], 8)
        p.evaluate("window.__first = __viz.audio.voices[0].el")
        self.right(p)
        self.assertEqual(self.cursor(p), 9)
        ids = p.evaluate("__viz.audio.voices.map(v => v.cueId)")
        self.assertEqual(ids, ["a%d" % i for i in range(2, 10)])
        self.assertTrue(p.evaluate("__first.paused && !__first.hasAttribute('src')"))
        self.assertEqual(self.media_counts(p)["voices"], 8)
        self.assert_clean(p)

    def test_undo_stops_only_that_cue(self):
        p = self.open_stage([audio_play(id="a1"), audio_play(id="a2"), level(70)])
        self.right(p, 2)
        self.playing(p, 2)
        p.evaluate("window.__v2 = __viz.audio.voices[1].el")
        self.right(p)                       # level: undoing it must NOT touch audio
        self.left(p)
        self.assertEqual(self.media_counts(p)["voices"], 2)
        self.left(p)                        # undo a2
        self.assertEqual(p.evaluate("__viz.audio.voices.map(v => v.cueId)"), ["a1"])
        self.assertTrue(p.evaluate("__v2.paused && !__v2.hasAttribute('src')"))
        self.playing(p, 1)
        self.left(p)
        self.assertEqual(self.media_counts(p)["voices"], 0)
        self.assert_clean(p)

    def test_undo_of_replace_does_not_resurrect_replaced_voices(self):
        p = self.open_stage([audio_play(id="a1"), audio_play(id="a2", mode="replace")])
        self.right(p, 2)
        self.left(p)
        self.assertEqual(self.media_counts(p)["voices"], 0)

    def test_missing_file_error_and_sequence_continues(self):
        p = self.open_stage([audio_play(file="mancante.mp3", id="bad"), level(80)])
        self.right(p)
        self.wait(p, "__viz.errors.some(e => e.cueId === 'bad')")
        errs = self.errors(p)
        self.assertTrue(any("mancante.mp3" in e["msg"] for e in errs), errs)
        self.assertEqual(self.media_counts(p)["voices"], 0)
        self.right(p)
        self.assertEqual(self.cursor(p), 2)
        self.assertAlmostEqual(self.engine(p)["tl"], 0.8)
        self.assertEqual(self.pageerrors, [])

    def test_corrupt_file_error_no_crash(self):
        p = self.open_stage([audio_play(file="rotto.mp3", id="bad"),
                             audio_play(file="rotto.wav", id="bad2"), level(80)])
        self.right(p, 2)
        self.wait(p, "__viz.errors.some(e => e.cueId === 'bad') && __viz.errors.some(e => e.cueId === 'bad2')")
        self.assertEqual(self.media_counts(p)["voices"], 0)
        self.right(p)
        self.assertEqual(self.cursor(p), 3)
        self.assertEqual(self.pageerrors, [])
        # a good one afterwards still plays
        self.write_show([audio_play(id="ok")])
        p.evaluate("__viz.seq.goto(0); __viz.seq.reload()")
        self.right(p)
        self.playing(p, 1)

    def test_missing_audio_does_not_kill_other_voices(self):
        p = self.open_stage([audio_play(id="a1"), audio_play(file="mancante.mp3", id="bad")])
        self.right(p)
        self.playing(p, 1)
        self.right(p)
        self.wait(p, "__viz.errors.some(e => e.cueId === 'bad')")
        self.assertEqual(p.evaluate("__viz.audio.voices.map(v => v.cueId)"), ["a1"])
        self.playing(p, 1)

    def test_natural_end_releases_voice(self):
        p = self.open_stage([audio_play(file="beep.wav", id="a1")])
        self.right(p)
        self.playing(p, 1)
        self.wait(p, "Number.isFinite(__viz.audio.voices[0].el.duration)")
        p.evaluate("window.__e = __viz.audio.voices[0].el; __e.currentTime = __e.duration - 0.3")
        self.wait(p, "__viz.audio.voices.length === 0", 8000)
        self.assertTrue(p.evaluate("__e.paused && !__e.hasAttribute('src')"))
        self.assert_clean(p)

    def test_natural_end_of_mp3_near_end(self):
        p = self.open_stage([audio_play(id="a1")])
        self.right(p)
        self.playing(p, 1)
        self.wait(p, "Number.isFinite(__viz.audio.voices[0].el.duration)")
        p.evaluate("__viz.audio.voices[0].el.currentTime = __viz.audio.voices[0].el.duration - 0.5")
        self.wait(p, "__viz.audio.voices.length === 0", 10000)
        self.assert_clean(p)

    def test_audio_does_not_touch_stage_state(self):
        p = self.open_stage([level(80), audio_play(id="a1")])
        self.right(p, 2)
        self.assertEqual(self.state(p)["level"], 80)
        self.assertEqual(self.engine(p)["tp"], 1)


class TestAudioStop(E2EBase):
    def test_stops_all_voices(self):
        p = self.open_stage([audio_play(id="a1"), audio_play(file="beep.wav", id="a2", loop=True),
                             audio_stop()])
        self.right(p, 2)
        self.wait(p, "__viz.audio.voices.length === 2")
        p.evaluate("window.__els = __viz.audio.voices.map(v => v.el)")
        self.right(p)
        self.assertEqual(self.media_counts(p)["voices"], 0)
        self.assertTrue(p.evaluate("__els.every(e => e.paused && !e.hasAttribute('src'))"))
        self.assert_clean(p)

    def test_stop_when_nothing_playing_no_error(self):
        p = self.open_stage([audio_stop(), audio_stop()])
        self.right(p, 2)
        self.assertEqual(self.cursor(p), 2)
        self.left(p, 2)
        self.assert_clean(p)

    def test_undo_of_stop_does_not_restart(self):
        p = self.open_stage([audio_play(id="a1"), audio_stop(id="s1")])
        self.right(p)
        self.wait(p, "__viz.audio.voices.length === 1")
        self.right(p)
        self.assertEqual(self.media_counts(p)["voices"], 0)
        self.left(p)
        p.wait_for_timeout(700)
        self.assertEqual(self.media_counts(p)["voices"], 0)
        self.assertEqual(self.cursor(p), 1)
        self.assert_clean(p)

    def test_stop_then_new_play_works(self):
        p = self.open_stage([audio_play(id="a1"), audio_stop(), audio_play(id="a2")])
        self.right(p, 3)
        self.assertEqual(p.evaluate("__viz.audio.voices.map(v => v.cueId)"), ["a2"])

    def test_stop_leaves_image_and_video_alone(self):
        p = self.open_stage([image_show(), audio_play(file="beep.wav", loop=True), audio_stop()])
        self.right(p, 3)
        self.wait_image(p, "esempio-png.png")
        self.assertEqual(self.state(p)["image"], "esempio-png.png")

    def test_audio_stop_does_not_stop_video(self):
        p = self.open_stage([video_play(id="v1"), audio_play(file="beep.wav", loop=True), audio_stop()])
        self.right(p)
        self.wait_video_playing(p)
        self.right(p, 2)
        self.assertEqual(self.media_counts(p)["voices"], 0)
        self.assertIsNotNone(p.evaluate("__viz.video.el"))
        self.assertFalse(p.evaluate("__viz.video.el.paused"))


if __name__ == "__main__":
    unittest.main()
