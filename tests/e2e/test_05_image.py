"""I. IMAGE layer."""
import os
import struct
import unittest

from .helpers import (get_media_dir, E2EBase, level, power, chaos, audio_play, audio_stop, video_play, video_stop,
                      image_show, image_hide)

PNG = "esempio-png.png"
ALT = "altra.png"


def png_size(name):
    """(width, height) from the PNG header: the test file may be any PNG of media/."""
    with open(os.path.join(get_media_dir(), name), "rb") as f:
        head = f.read(24)
    return struct.unpack(">II", head[16:24])


class TestImage(E2EBase):
    def test_show_covers_stage(self):
        p = self.open_stage([image_show(PNG)])
        self.assertFalse(p.evaluate("__viz.renderPaused"))
        self.right(p)
        self.wait_image(p, PNG)
        self.wait(p, "__viz.renderPaused === true")
        # fade-in may still be finishing (opacity 0.998...): wait for its end
        self.wait(p, "getComputedStyle(document.querySelector('#image-layer img').parentElement).opacity === '1'", 3000)
        info = p.evaluate("""() => {
            const L = document.querySelector('#image-layer');
            const i = L.querySelector('img');
            const r = L.getBoundingClientRect();
            const root = i.parentElement;
            return {nw: i.naturalWidth, nh: i.naturalHeight, w: r.width, h: r.height,
                    z: getComputedStyle(L).zIndex, vis: getComputedStyle(root).visibility,
                    op: getComputedStyle(root).opacity, bg: getComputedStyle(root).backgroundColor,
                    fit: getComputedStyle(i).objectFit, n: L.querySelectorAll('img').length};
        }""")
        self.assertEqual((info["nw"], info["nh"]), png_size(PNG))
        self.assertEqual((info["w"], info["h"]), (1280, 720))
        self.assertEqual(info["z"], "1100")
        self.assertEqual(info["vis"], "visible")
        self.assertEqual(info["op"], "1")
        self.assertEqual(info["bg"], "rgb(0, 0, 0)")
        self.assertEqual(info["fit"], "contain")
        self.assertEqual(info["n"], 1)
        self.assertEqual(self.state(p)["image"], PNG)
        self.assertTrue(p.evaluate("__viz.status().renderPaused"))
        self.assert_clean(p)

    def test_second_image_replaces(self):
        p = self.open_stage([image_show(PNG), image_show(ALT)])
        self.right(p)
        self.wait_image(p, PNG)
        self.right(p)
        self.wait_image(p, ALT)
        self.assertEqual(p.evaluate("document.querySelectorAll('#image-layer img').length"), 1)
        self.assertEqual(self.state(p)["image"], ALT)
        self.wait(p, "__viz.renderPaused === true", 2000)

    def test_cleared_by_other_events(self):
        cases = {
            "level": level(80),
            "power": power(False),
            "chaos": chaos(True),
            "video_play": video_play(),
            "image_hide": image_hide(),
        }
        for name, ev in cases.items():
            with self.subTest(clearer=name):
                p = self.open_stage([image_show(PNG), ev])
                self.right(p)
                self.wait_image(p, PNG)
                self.right(p)
                self.wait_image_gone(p)
                self.assertIsNone(self.state(p)["image"])
                self.wait(p, "getComputedStyle(document.querySelector('#image-layer img').parentElement)"
                             ".visibility === 'hidden'", 2000)
                if name != "video_play":
                    self.wait(p, "__viz.renderPaused === false", 2000)
                self.assertEqual(self.pageerrors, [])
                p.close()

    def test_not_cleared_by_audio_and_video_stop(self):
        cases = {
            "audio_play": audio_play(file="beep.wav", loop=True),
            "audio_stop": audio_stop(),
            "video_stop": video_stop(),
        }
        for name, ev in cases.items():
            with self.subTest(keeper=name):
                p = self.open_stage([image_show(PNG), ev])
                self.right(p)
                self.wait_image(p, PNG)
                self.right(p)
                p.wait_for_timeout(600)           # longer than the 300 ms fade
                self.assertTrue(p.evaluate("__viz.image.visible"))
                self.assertEqual(p.evaluate("__viz.image.current"), PNG)
                self.assertEqual(self.state(p)["image"], PNG)
                self.assertEqual(p.evaluate("getComputedStyle(document.querySelector('#image-layer img').parentElement).opacity"), "1")
                self.assertTrue(p.evaluate("__viz.renderPaused"))
                self.assertEqual(self.pageerrors, [])
                p.close()

    def test_undo_restores_previous_image_or_none(self):
        p = self.open_stage([image_show(PNG), image_show(ALT)])
        self.right(p, 2)
        self.wait_image(p, ALT)
        self.left(p)
        self.wait_image(p, PNG)
        self.left(p)
        self.wait_image_gone(p)
        self.assertIsNone(self.state(p)["image"])
        self.wait(p, "__viz.renderPaused === false", 2000)
        # forward again
        self.right(p)
        self.wait_image(p, PNG)
        self.assert_clean(p)

    def test_undo_of_level_that_cleared_image_brings_it_back(self):
        p = self.open_stage([image_show(PNG), level(80)])
        self.right(p)
        self.wait_image(p, PNG)
        self.right(p)
        self.wait_image_gone(p)
        self.left(p)
        self.wait_image(p, PNG)
        self.assertEqual(self.state(p)["image"], PNG)
        self.assertAlmostEqual(self.engine(p)["tl"], 0.5)
        self.assert_clean(p)

    def test_undo_of_power_and_chaos_clearers_bring_image_back(self):
        p = self.open_stage([image_show(ALT), power(False), chaos(True)])
        self.right(p)
        self.wait_image(p, ALT)
        self.right(p)
        self.wait_image_gone(p)
        self.left(p)
        self.wait_image(p, ALT)
        self.right(p, 2)
        self.wait_image_gone(p)
        self.left(p, 2)
        self.wait_image(p, ALT)

    def test_image_hide_then_undo_shows_again(self):
        p = self.open_stage([image_show(PNG), image_hide()])
        self.right(p, 2)
        self.wait_image_gone(p)
        self.left(p)
        self.wait_image(p, PNG)

    def test_image_hide_when_none_is_harmless(self):
        p = self.open_stage([image_hide(), image_hide()])
        self.right(p, 2)
        self.assertFalse(p.evaluate("__viz.image.visible"))
        self.left(p, 2)
        self.assert_clean(p)

    def test_missing_image_error_layer_hidden(self):
        p = self.open_stage([image_show("mancante.png", id="im"), level(80)])
        self.right(p)
        self.wait(p, "__viz.errors.some(e => e.msg.includes('mancante.png'))")
        self.assertFalse(p.evaluate("__viz.image.visible"))
        self.assertFalse(p.evaluate("__viz.renderPaused"))
        self.assertEqual(p.evaluate("document.querySelectorAll('#image-layer img').length"), 0)
        self.right(p)
        self.assertEqual(self.cursor(p), 2)
        self.assertEqual(self.pageerrors, [])

    def test_missing_image_error_carries_cue_id(self):
        # GENIE/05-show.md section 4: errors are {ts, msg, cueId}; media errors should name the cue.
        p = self.open_stage([image_show("mancante.png", id="im")])
        self.right(p)
        self.wait(p, "__viz.errors.some(e => e.msg.includes('mancante.png'))")
        self.assertEqual([e["cueId"] for e in self.errors(p) if "mancante.png" in e["msg"]], ["im"])

    def test_corrupt_image_error_layer_hidden(self):
        p = self.open_stage([image_show("rotto.png", id="im"), level(80)])
        self.right(p)
        self.wait(p, "__viz.errors.some(e => e.msg.includes('rotto.png'))")
        self.assertFalse(p.evaluate("__viz.image.visible"))
        self.assertFalse(p.evaluate("__viz.renderPaused"))
        self.right(p)
        self.assertEqual(self.cursor(p), 2)
        self.assertEqual(self.pageerrors, [])

    def test_good_image_after_bad_image(self):
        p = self.open_stage([image_show("mancante.png", id="im"), image_show(PNG)])
        self.right(p)
        self.wait(p, "__viz.errors.length >= 1")
        self.right(p)
        self.wait_image(p, PNG)

    def test_bad_image_over_good_hides_layer(self):
        p = self.open_stage([image_show(PNG), image_show("mancante.png", id="im")])
        self.right(p)
        self.wait_image(p, PNG)
        self.right(p)
        self.wait(p, "__viz.errors.some(e => e.msg.includes('mancante.png'))")
        self.wait_image_gone(p)

    def test_rapid_switching_ends_on_last(self):
        p = self.open_stage([image_show(PNG), image_show(ALT), image_show(PNG), image_show(ALT)])
        self.right(p, 4)
        self.assertEqual(self.cursor(p), 4)
        self.wait_image(p, ALT)
        p.wait_for_timeout(600)
        self.assertEqual(p.evaluate("__viz.image.current"), ALT)
        self.assertTrue(p.evaluate("document.querySelector('#image-layer img').src.endsWith('altra.png')"))
        self.assertEqual(p.evaluate("document.querySelectorAll('#image-layer img').length"), 1)
        self.assert_clean(p)

    def test_rapid_switching_with_undo_ends_on_state(self):
        evs = [image_show(PNG), image_show(ALT), image_show("terza.png"), image_show(PNG)]
        p = self.open_stage(evs)
        self.right(p, 4)
        self.left(p, 3)                         # back to the first image
        self.assertEqual(self.state(p)["image"], PNG)
        self.wait_image(p, PNG)
        p.wait_for_timeout(500)
        self.assertTrue(p.evaluate("document.querySelector('#image-layer img').src.endsWith('esempio-png.png')"))
        self.right(p, 3)
        self.wait_image(p, PNG)                 # last event is PNG again
        self.assert_clean(p)

    def test_rapid_show_then_hide_ends_hidden(self):
        p = self.open_stage([image_show(PNG), image_hide(), image_show(ALT), image_hide()])
        self.right(p, 4)
        self.wait_image_gone(p)
        p.wait_for_timeout(700)
        self.assertFalse(p.evaluate("__viz.image.visible"))
        self.assertTrue(p.evaluate("""() => { const i = document.querySelector('#image-layer img');
            return !i || getComputedStyle(i.parentElement).visibility === 'hidden'; }"""))

    def test_goto_applies_image(self):
        p = self.open_stage([image_show(ALT), level(80), level(60)])
        p.evaluate("__viz.seq.goto(1)")
        self.wait_image(p, ALT)
        p.evaluate("__viz.seq.goto(2)")
        self.wait_image_gone(p)


if __name__ == "__main__":
    unittest.main()
