"""v0.99n: VOLUME AUDIO (volume dell'audio in corso) e GLITCH (disturbo visivo breve). GENIE/05-show.md §24."""
from .helpers import E2EBase, audio_play, image_show, level, ref_state, _id

PNG = "esempio-png.png"
GL = "__viz.glitch"


def audio_volume(volume, file=None, id=None, **kw):
    ev = dict(id=id or _id("av"), type="audio_volume", volume=volume, **kw)
    if file is not None:
        ev["file"] = file
    return ev


def glitch(duration=None, id=None, **kw):
    ev = dict(id=id or _id("gl"), type="glitch", **kw)
    if duration is not None:
        ev["duration"] = duration
    return ev


def vols(p):
    return p.evaluate("Object.fromEntries(__viz.audio.voices.map(v => [v.cueId, v.el.volume]))")


class TestAudioVolume(E2EBase):
    def test_forward_undo_by_file_and_all(self):
        evs = [audio_play("beep.wav", id="a1", volume=0.05, loop=True),
               audio_play(id="a2", volume=1, loop=True),
               audio_volume(0.6, "beep.wav"), audio_volume(0.3), level(70)]
        p = self.open_stage(evs)
        self.right(p, 2)
        self.wait(p, "__viz.audio.voices.length === 2")
        p.evaluate("window.__els = __viz.audio.voices.map(v => v.el)")
        self.right(p)                                               # beep.wav -> 0.6
        v = vols(p)
        self.assertAlmostEqual(v["a1"], 0.6, places=2)
        self.assertEqual(v["a2"], 1)
        self.right(p)                                               # all -> 0.3
        v = vols(p)
        self.assertAlmostEqual(v["a1"], 0.3, places=2)
        self.assertAlmostEqual(v["a2"], 0.3, places=2)
        self.right(p)                                               # a display cue: volumes kept
        self.assertAlmostEqual(vols(p)["a1"], 0.3, places=2)
        self.left(p, 2)                                             # undo the "all" cue
        v = vols(p)
        self.assertAlmostEqual(v["a1"], 0.6, places=2)
        self.assertEqual(v["a2"], 1)
        self.left(p)                                                # undo the file cue
        self.assertAlmostEqual(vols(p)["a1"], 0.05, places=2)
        # same elements, still playing: never restarted
        self.assertTrue(p.evaluate("__viz.audio.voices.every((v, i) => v.el === __els[i] && !v.el.paused)"))
        self.assertEqual(self.state(p), ref_state(evs, 2))
        self.assertEqual(self.errors(p), [])
        self.assertEqual(self.pageerrors, [])

    def test_reload_keeps_the_changed_volume(self):
        p = self.open_stage([audio_play("beep.wav", id="a1", volume=1, loop=True), audio_volume(0.25, "beep.wav")])
        self.right(p, 2)
        self.wait(p, "__viz.audio.voices.length === 1")
        p.evaluate("__viz.seq.reload()")
        self.assertAlmostEqual(vols(p)["a1"], 0.25, places=2)

    def test_regia_and_editor(self):
        self.open_stage([audio_volume(0.4, "beep.wav"), glitch(2)])     # the regia lists the stage's cues
        r = self.open_regia()
        self.wait(r, "document.body.innerText.includes('VOLUME AUDIO beep.wav → 0.4')")
        self.wait(r, "document.body.innerText.includes('GLITCH forte (2 s)')")
        self.write_show([])            # editor on an empty show: each new cue is appended last
        e = self.open_editor()
        e.select_option("[data-testid=add-type]", "audio_volume")
        e.click("[data-testid=btn-add]")
        last = "__editor.show.events[__editor.show.events.length - 1]"
        ev = e.evaluate(last)
        self.assertEqual((ev["type"], ev["volume"], "file" in ev), ("audio_volume", 0.5, False))
        e.select_option("[data-testid=f-av-file]", "beep.wav")
        e.fill("[data-testid=f-volume]", "0.7")
        ev = e.evaluate(last)
        self.assertEqual((ev["file"], ev["volume"]), ("beep.wav", 0.7))
        e.select_option("[data-testid=f-av-file]", "")
        self.assertNotIn("file", e.evaluate(last))
        e.select_option("[data-testid=add-type]", "glitch")
        e.click("[data-testid=btn-add]")
        self.assertEqual(e.evaluate(last + ".duration"), 1.5)
        self.assertEqual(e.input_value("[data-testid=f-glitch-strength]"), "strong")
        e.select_option("[data-testid=f-glitch-strength]", "soft")          # Debole: shorter default
        self.assertEqual(e.evaluate("[%s.strength, %s.duration]" % (last, last)), ["soft", 0.6])
        e.select_option("[data-testid=f-glitch-strength]", "strong")        # back to Forte
        self.assertEqual(e.evaluate("[%s.strength === undefined, %s.duration]" % (last, last)), [True, 1.5])
        e.select_option("[data-testid=f-glitch-strength]", "soft")
        e.fill("[data-testid=f-duration]", "3")
        self.assertEqual(e.evaluate(last + ".duration"), 3)
        e.select_option("[data-testid=f-glitch-strength]", "strong")        # a chosen duration is kept
        self.assertEqual(e.evaluate(last + ".duration"), 3)
        e.click("[data-testid=btn-save]")
        self.wait(e, "!document.querySelector('[data-testid=btn-save]').disabled === false")
        types = [x["type"] for x in self.read_show()["events"]]
        self.assertEqual(types, ["audio_volume", "glitch"])


class TestGlitch(E2EBase):
    def test_runs_for_its_duration_then_restores(self):
        evs = [level(60), glitch(1)]
        p = self.open_stage(evs)
        self.right(p, 2)
        self.wait(p, GL + ".active && " + GL + ".hits > 2", 1500)
        self.assertEqual(p.evaluate("getComputedStyle(document.querySelector('#glitch-layer')).zIndex"), "1145")
        self.assertEqual(p.evaluate("getComputedStyle(document.querySelector('#glitch-layer')).display"), "block")
        self.assertEqual(self.state(p), ref_state(evs, 2))
        self.wait(p, "!" + GL + ".active", 2500)
        self.assertEqual(p.evaluate("getComputedStyle(document.querySelector('#glitch-layer')).display"), "none")
        self.assertEqual(p.evaluate("[document.querySelector('#dashboard').style.transform,"
                                    " document.querySelector('#dashboard').style.filter]"), ["", ""])
        self.assertEqual(self.errors(p), [])
        self.assertEqual(self.pageerrors, [])

    def test_over_an_image_and_undo_stops_it(self):
        evs = [image_show(PNG), glitch(5)]
        p = self.open_stage(evs)
        self.right(p)
        self.wait_image(p, PNG)
        self.right(p)
        self.wait(p, GL + ".active && " + GL + ".hits > 2", 2000)
        self.assertTrue(p.evaluate("__viz.image.visible"))           # the image stays
        self.left(p)
        self.wait(p, "!" + GL + ".active", 500)
        self.assertTrue(p.evaluate("__viz.image.visible"))
        self.assertEqual(p.evaluate("document.querySelector('#image-layer').style.transform"), "")
        self.assertEqual(self.errors(p), [])

    def test_soft_is_lighter(self):
        evs = [level(60), glitch(1, strength="soft")]
        p = self.open_stage(evs)
        self.right(p, 2)
        self.wait(p, GL + ".active && " + GL + ".soft && " + GL + ".hits > 1", 2000)
        # never an inverted frame, small jumps only
        for _ in range(10):
            f = p.evaluate("document.querySelector('#dashboard').style.filter")
            self.assertNotIn("invert", f)
            m = __import__("re").search(r"translateX\((-?\d+)px\)", p.evaluate("document.querySelector('#dashboard').style.transform"))
            if m:
                self.assertLessEqual(abs(int(m.group(1))), 13)
            p.wait_for_timeout(50)
        self.wait(p, "!" + GL + ".active", 2500)
        self.assertEqual(self.state(p), ref_state(evs, 2))
        self.assertEqual(self.errors(p), [])
