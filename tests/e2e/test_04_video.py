"""G. VIDEO PLAY and H. VIDEO STOP."""
import re
import unittest

from .helpers import (E2EBase, level, power, chaos, video_play, video_stop, image_show, audio_play)

LAYER_EMPTY = "document.querySelector('#video-layer').children.length === 0"


class TestVideoPlay(E2EBase):
    def test_layer_chrome_and_playing(self):
        p = self.open_stage([video_play(id="v1")])
        self.right(p)
        self.wait_video_playing(p)
        self.wait(p, "__viz.renderPaused === true")
        info = p.evaluate("""() => {
            const L = document.querySelector('#video-layer');
            const r = L.getBoundingClientRect();
            const root = L.querySelector('.vz-vp');
            const v = __viz.video.el;
            return {
                w: r.width, h: r.height, z: getComputedStyle(L).zIndex,
                opacity: getComputedStyle(root).opacity,
                text: L.innerText,
                file: L.querySelector('.vz-file').textContent,
                tc: L.querySelector('.vz-cur').textContent,
                dur: L.querySelector('.vz-dur').textContent,
                clock: L.querySelector('.vz-clock').textContent,
                fill: L.querySelector('.vz-fill').style.transform,
                paused: v.paused, ready: v.readyState, vw: v.videoWidth, vh: v.videoHeight,
                inDom: L.contains(v), fit: getComputedStyle(v).objectFit,
                nvideo: document.querySelectorAll('video').length,
            };
        }""")
        self.assertEqual((info["w"], info["h"]), (1280, 720))
        self.assertEqual(info["z"], "1000")
        self.assertEqual(info["opacity"], "1")
        self.assertIn("PLAYBACK", info["text"])
        self.assertIn("CH-01", info["text"])
        self.assertEqual(info["file"], "ESEMPIO-MKV.MKV")
        self.assertRegex(info["tc"], r"^\d\d:\d\d:\d\d:\d\d$")
        self.assertRegex(info["dur"], r"^\d\d:\d\d:\d\d:\d\d$")
        self.assertRegex(info["clock"], r"^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$")
        self.assertRegex(info["text"], r"\d\d:\d\d:\d\d:\d\d")
        self.assertFalse(info["paused"])
        self.assertGreaterEqual(info["ready"], 2)
        self.assertGreater(info["vw"], 0)
        self.assertGreater(info["vh"], 0)
        self.assertTrue(info["inDom"])
        self.assertEqual(info["fit"], "contain")
        self.assertEqual(info["nvideo"], 1)
        # timecode and progress bar move
        tc1 = info["tc"]
        self.wait(p, "document.querySelector('.vz-cur').textContent !== %r" % tc1)
        self.wait(p, "document.querySelector('.vz-fill').style.transform !== 'scaleX(0)'")
        m = re.match(r"scaleX\(([\d.]+)\)", p.evaluate("document.querySelector('.vz-fill').style.transform"))
        self.assertGreater(float(m.group(1)), 0)
        self.assertLess(float(m.group(1)), 0.2)
        # duration reflected in status (any real .mkv of media/ may stand in for the sample)
        dur = p.evaluate("__viz.video.status().dur")
        self.assertGreater(dur, 10)
        self.assertEqual(p.evaluate("__viz.video.status().file"), "esempio-mkv.mkv")
        self.assertEqual(p.evaluate("__viz.video.cueId"), "v1")
        self.assert_clean(p)

    def test_video_current_time_advances(self):
        p = self.open_stage([video_play()])
        self.right(p)
        self.wait_video_playing(p)
        t0 = p.evaluate("__viz.video.el.currentTime")
        p.wait_for_timeout(800)
        self.assertGreater(p.evaluate("__viz.video.el.currentTime"), t0 + 0.4)

    def test_volume_applied(self):
        p = self.open_stage([video_play(volume=0.4)])
        self.right(p)
        self.wait(p, "__viz.video.el")
        self.assertAlmostEqual(p.evaluate("__viz.video.el.volume"), 0.4, places=2)

    def test_render_paused_only_once_covering(self):
        p = self.open_stage([video_play()])
        self.assertFalse(p.evaluate("__viz.renderPaused"))
        self.right(p)
        self.wait(p, "__viz.renderPaused === true")
        self.assertTrue(p.evaluate("__viz.status().renderPaused"))

    def test_second_video_replaces_first(self):
        p = self.open_stage([video_play(id="v1"), video_play(id="v2")])
        self.right(p)
        self.wait_video_playing(p)
        p.evaluate("window.__v1 = __viz.video.el")
        self.right(p)
        self.assertEqual(p.evaluate("document.querySelectorAll('video').length"), 1)
        self.assertEqual(p.evaluate("__viz.video.cueId"), "v2")
        self.assertTrue(p.evaluate("__v1 !== __viz.video.el && !document.contains(__v1) && __v1.paused"))
        self.wait_video_playing(p)
        self.assertEqual(p.evaluate("document.querySelectorAll('.vz-vp').length"), 1)
        self.assert_clean(p)

    def test_natural_end_fades_and_tears_down(self):
        p = self.open_stage([video_play(id="v1"), level(80)])
        self.right(p)
        self.wait_video_playing(p)
        self.wait(p, "__viz.renderPaused === true")
        self.wait(p, "Number.isFinite(__viz.video.el.duration)")
        p.evaluate("__viz.video.el.currentTime = __viz.video.el.duration - 0.5")
        self.wait(p, "__viz.video.el === null", 10000)
        self.wait(p, LAYER_EMPTY, 3000)
        self.assertEqual(p.evaluate("document.querySelectorAll('video').length"), 0)
        self.wait(p, "__viz.renderPaused === false")
        self.assertIsNone(p.evaluate("__viz.video.status()"))
        self.assertIsNone(p.evaluate("__viz.seq._videoCue"))
        # dashboard is usable afterwards
        self.right(p)
        self.assertAlmostEqual(self.engine(p)["tl"], 0.8)
        self.left(p, 2)                      # undo after a natural end: nothing to stop, no error
        self.assert_clean(p)

    def test_level_power_chaos_do_not_close_video(self):
        p = self.open_stage([video_play(id="v1"), level(80), power(False), chaos(True),
                             power(True), chaos(False)])
        self.right(p)
        self.wait_video_playing(p)
        for _ in range(5):
            self.right(p)
            self.assertIsNotNone(p.evaluate("__viz.video.el"))
            self.assertEqual(p.evaluate("document.querySelectorAll('video').length"), 1)
            self.assertFalse(p.evaluate("__viz.video.el.paused"))
        self.assertTrue(p.evaluate("__viz.renderPaused"))
        # engine still follows underneath
        self.assertEqual(self.engine(p)["tc"], 0)
        self.assertAlmostEqual(self.engine(p)["tl"], 0.3)
        self.assert_clean(p)

    def test_image_over_video_video_keeps_playing(self):
        p = self.open_stage([video_play(id="v1"), image_show(id="i1")])
        self.right(p)
        self.wait_video_playing(p)
        self.right(p)
        self.wait_image(p, "esempio-png.png")
        t0 = p.evaluate("__viz.video.el.currentTime")
        p.wait_for_timeout(700)
        self.assertGreater(p.evaluate("__viz.video.el.currentTime"), t0 + 0.3)
        self.assertFalse(p.evaluate("__viz.video.el.paused"))
        self.assertEqual(p.evaluate("document.querySelectorAll('video').length"), 1)
        self.assertEqual(p.evaluate("getComputedStyle(document.querySelector('#image-layer')).zIndex"), "1100")
        self.assertTrue(p.evaluate("__viz.renderPaused"))

    def test_undo_stops_video(self):
        p = self.open_stage([video_play(id="v1")])
        self.right(p)
        self.wait_video_playing(p)
        self.left(p)
        self.wait(p, "__viz.video.el === null", 3000)
        self.assertEqual(p.evaluate("document.querySelectorAll('video').length"), 0)
        self.wait(p, LAYER_EMPTY, 3000)
        self.assertIsNone(p.evaluate("__viz.seq._videoCue"))
        self.assertFalse(p.evaluate("__viz.renderPaused"))
        self.assert_clean(p)

    def test_undo_of_other_cue_keeps_video(self):
        p = self.open_stage([video_play(id="v1"), level(80)])
        self.right(p, 2)
        self.wait_video_playing(p)
        self.left(p)
        p.wait_for_timeout(600)
        self.assertIsNotNone(p.evaluate("__viz.video.el"))
        self.assertFalse(p.evaluate("__viz.video.el.paused"))

    def test_undo_of_replaced_video_cue_keeps_current_video(self):
        # v1 replaced by v2; undoing v2 stops it; undoing v1 afterwards must not error.
        p = self.open_stage([video_play(id="v1"), video_play(id="v2")])
        self.right(p, 2)
        self.wait_video_playing(p)
        self.left(p)                                     # undo v2 -> stopped
        self.wait(p, "__viz.video.el === null", 3000)
        self.left(p)                                     # undo v1 -> nothing running
        self.assert_clean(p)
        self.assertEqual(self.cursor(p), 0)

    def test_missing_video_error(self):
        p = self.open_stage([video_play(file="mancante.mkv", id="vm"), level(80)])
        self.right(p)
        self.wait(p, "__viz.errors.some(e => e.cueId === 'vm')")
        self.wait(p, "__viz.video.el === null")
        self.assertEqual(p.evaluate("document.querySelectorAll('video').length"), 0)
        self.assertTrue(p.evaluate(LAYER_EMPTY))
        self.assertFalse(p.evaluate("__viz.renderPaused"))
        self.assertTrue(any("mancante.mkv" in e["msg"] for e in self.errors(p)))
        self.right(p)
        self.assertEqual(self.cursor(p), 2)
        self.assertEqual(self.pageerrors, [])
        # error reported exactly once
        self.assertEqual(len([e for e in self.errors(p) if e["cueId"] == "vm"]), 1)

    def test_corrupt_video_error(self):
        p = self.open_stage([video_play(file="rotto.mkv", id="vc"), level(80)])
        self.right(p)
        self.wait(p, "__viz.errors.some(e => e.cueId === 'vc')")
        self.wait(p, "__viz.video.el === null")
        self.assertTrue(p.evaluate(LAYER_EMPTY))
        self.assertFalse(p.evaluate("__viz.renderPaused"))
        self.right(p)
        self.assertEqual(self.cursor(p), 2)
        self.assertEqual(self.pageerrors, [])

    def test_video_after_error_still_works(self):
        p = self.open_stage([video_play(file="rotto.mkv", id="vc"), video_play(id="v2")])
        self.right(p)
        self.wait(p, "__viz.errors.some(e => e.cueId === 'vc')")
        self.right(p)
        self.wait_video_playing(p)
        self.assertEqual(p.evaluate("__viz.video.cueId"), "v2")

    def test_audio_and_video_together(self):
        p = self.open_stage([audio_play(id="a1"), video_play(id="v1")])
        self.right(p, 2)
        self.wait_video_playing(p)
        self.wait(p, "__viz.audio.voices.length === 1 && !__viz.audio.voices[0].el.paused")
        self.assert_clean(p)


class TestVideoStop(E2EBase):
    def test_stop_tears_down(self):
        p = self.open_stage([video_play(id="v1"), video_stop()])
        self.right(p)
        self.wait_video_playing(p)
        self.wait(p, "__viz.renderPaused === true")
        self.right(p)
        self.wait(p, "__viz.renderPaused === false", 1000)           # released at once (next frame)
        self.wait(p, "__viz.video.el === null", 3000)
        self.wait(p, LAYER_EMPTY, 3000)
        self.assertEqual(p.evaluate("document.querySelectorAll('video').length"), 0)
        self.assertIsNone(p.evaluate("__viz.seq._videoCue"))
        self.assert_clean(p)

    def test_stop_fades_out_first(self):
        p = self.open_stage([video_play(id="v1"), video_stop()])
        self.right(p)
        self.wait_video_playing(p)
        p.evaluate("""() => { window.__sawOut = false;
            new MutationObserver(() => { if (document.querySelector('.vz-vp.out')) window.__sawOut = true; })
                .observe(document.body, {subtree: true, attributes: true, childList: true}); }""")
        self.right(p)
        self.wait(p, LAYER_EMPTY, 3000)
        self.assertTrue(p.evaluate("window.__sawOut"), "il layer deve passare dal fade-out (.out)")

    def test_stop_when_none_no_error(self):
        p = self.open_stage([video_stop(), video_stop()])
        self.right(p, 2)
        self.left(p, 2)
        self.assertEqual(self.cursor(p), 0)
        self.assert_clean(p)

    def test_undo_of_stop_does_not_restart(self):
        p = self.open_stage([video_play(id="v1"), video_stop(id="s1")])
        self.right(p)
        self.wait_video_playing(p)
        self.right(p)
        self.wait(p, "__viz.video.el === null", 3000)
        self.left(p)
        p.wait_for_timeout(800)
        self.assertIsNone(p.evaluate("__viz.video.el"))
        self.assertEqual(p.evaluate("document.querySelectorAll('video').length"), 0)
        self.assertEqual(self.cursor(p), 1)
        self.assert_clean(p)

    def test_play_after_stop_works(self):
        p = self.open_stage([video_play(id="v1"), video_stop(), video_play(id="v2")])
        self.right(p, 2)
        self.wait(p, "__viz.video.el === null", 3000)
        self.right(p)
        self.wait_video_playing(p)
        self.assertEqual(p.evaluate("__viz.video.cueId"), "v2")
        self.assertEqual(p.evaluate("document.querySelectorAll('video').length"), 1)

    def test_stop_then_play_quickly_keeps_single_video(self):
        # replay while the previous one is still fading out
        p = self.open_stage([video_play(id="v1"), video_stop(), video_play(id="v2")])
        self.right(p)
        self.wait_video_playing(p)
        self.right(p, 2)
        self.wait_video_playing(p)
        p.wait_for_timeout(700)               # past the old fade-out timer
        self.assertEqual(p.evaluate("document.querySelectorAll('video').length"), 1)
        self.assertEqual(p.evaluate("__viz.video.cueId"), "v2")
        self.assertFalse(p.evaluate("__viz.video.el.paused"))


class TestVideoRapid(E2EBase):
    """Operator hammering the keys around a video cue must not produce spurious errors."""

    def test_stop_immediately_after_play_no_spurious_error(self):
        p = self.open_stage([video_play(id="v1"), video_stop(id="s1"), level(80)])
        self.right(p, 2)                                 # play then stop within a few ms
        self.wait(p, "__viz.video.el === null", 4000)
        p.wait_for_timeout(800)                          # let any pending play() promise settle
        self.assertEqual(self.errors(p), [], "un video fermato subito dopo l'avvio non e' un errore")
        self.assertEqual(self.pageerrors, [])
        self.assertEqual(p.evaluate("document.querySelectorAll('video').length"), 0)

    def test_undo_immediately_after_play_no_spurious_error(self):
        p = self.open_stage([video_play(id="v1")])
        self.right(p)
        self.left(p)                                     # play then undo within a few ms
        self.wait(p, "__viz.video.el === null", 4000)
        p.wait_for_timeout(800)
        self.assertEqual(self.errors(p), [], "annullare subito un video non e' un errore")
        self.assertEqual(self.pageerrors, [])

    def test_replace_immediately_after_play_no_spurious_error(self):
        p = self.open_stage([video_play(id="v1"), video_play(id="v2")])
        self.right(p, 2)
        self.wait_video_playing(p)
        p.wait_for_timeout(500)
        self.assertEqual(self.errors(p), [])
        self.assertEqual(p.evaluate("__viz.video.cueId"), "v2")
        self.assertEqual(p.evaluate("document.querySelectorAll('video').length"), 1)

    def test_hammering_right_left_leaves_consistent_state(self):
        p = self.open_stage([video_play(id="v1"), video_stop(id="s1"), video_play(id="v2")])
        for _ in range(4):
            self.right(p, 3)
            self.left(p, 3)
        p.wait_for_timeout(1000)
        self.assertEqual(self.cursor(p), 0)
        self.assertIsNone(p.evaluate("__viz.video.el"))
        self.assertEqual(p.evaluate("document.querySelectorAll('video').length"), 0)
        self.assertFalse(p.evaluate("__viz.renderPaused"))
        self.assertEqual(self.pageerrors, [])


if __name__ == "__main__":
    unittest.main()
