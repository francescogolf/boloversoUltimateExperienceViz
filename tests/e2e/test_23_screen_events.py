"""v0.99i: SLIDESHOW / FINE SLIDESHOW, SFUMA A NERO, BLACKOUT (outage)."""
from .helpers import (E2EBase, slideshow, slideshow_stop, fade_black, outage, disconnect, level,
                      audio_play, image_show, video_play, ref_state)

PNG, ALT, TER = "esempio-png.png", "altra.png", "terza.png"
BANNER = "__viz.charts[0].chart.getOption().graphic[0].elements[1].style.text"


def tid(name):
    return "[data-testid=%s]" % name


class TestSlideshow(E2EBase):
    def test_cycles_with_period_and_stops_on_dedicated_event(self):
        evs = [slideshow([PNG, ALT, TER], interval=1), audio_play("beep.wav"), slideshow_stop()]
        p = self.open_stage(evs)
        self.right(p)
        self.wait(p, "__viz.image.covering && __viz.image.current === %r" % PNG, 3000)
        self.wait(p, "__viz.renderPaused", 1000)
        self.wait(p, "__viz.image.current === %r" % ALT, 2500)
        t0 = p.evaluate("performance.now()")
        self.wait(p, "__viz.image.current === %r" % TER, 2500)
        dt = p.evaluate("performance.now()") - t0
        self.assertGreater(dt, 700)
        self.assertLess(dt, 1600)
        self.wait(p, "__viz.image.current === %r" % PNG, 2500)       # cycles back to the first
        # same interface as a normal image: one <img>, contain, black background (after the crossfade)
        self.wait(p, "document.querySelectorAll('#image-layer img').length === 1", 1500)
        self.assertEqual(p.evaluate("getComputedStyle(document.querySelector('#image-layer img')).objectFit"),
                         "contain")
        self.right(p)                                                    # audio: keeps cycling
        n = p.evaluate("__viz.image.slideCount")
        self.wait(p, "__viz.image.slideCount > %d" % n, 2500)
        self.assertEqual(self.state(p), ref_state(evs, 2))
        self.right(p)                                                    # FINE SLIDESHOW
        self.wait(p, "!__viz.image.visible && __viz.image.slideKey === null", 2000)
        n = p.evaluate("__viz.image.slideCount")
        p.wait_for_timeout(1500)
        self.assertEqual(p.evaluate("__viz.image.slideCount"), n)       # timer really stopped
        self.assertFalse(p.evaluate("__viz.renderPaused"))
        self.left(p)                                                     # undo: slideshow again
        self.wait(p, "__viz.image.visible && __viz.image.slideKey !== null", 3000)
        self.assertEqual(self.errors(p), [])
        self.assertEqual(self.pageerrors, [])

    def test_other_display_events_end_it(self):
        for nxt, name in ((image_show(ALT), "image"), (level(70), "level"), (video_play(), "video")):
            with self.subTest(next=name):
                p = self.open_stage([slideshow([PNG, TER], interval=0.5), nxt])
                self.right(p)
                self.wait(p, "__viz.image.slideKey !== null && __viz.image.visible", 3000)
                self.right(p)
                self.wait(p, "__viz.image.slideKey === null", 2000)
                if name == "image":
                    self.wait(p, "__viz.image.visible && __viz.image.current === %r" % ALT, 3000)
                    p.wait_for_timeout(1200)
                    self.assertEqual(p.evaluate("__viz.image.current"), ALT)   # no more cycling
                else:
                    self.wait(p, "!__viz.image.visible", 2000)
                p.close()


class TestFadeBlack(E2EBase):
    def test_fades_to_full_black_then_display_event_clears(self):
        evs = [image_show(PNG), fade_black(1), audio_play("beep.wav"), level(80)]
        p = self.open_stage(evs)
        self.right(p)
        self.wait(p, "__viz.image.covering", 3000)
        self.right(p)
        p.wait_for_timeout(450)
        mid = p.evaluate("__viz.black.opacity")
        self.assertGreater(mid, 0.1)
        self.assertLess(mid, 0.9)
        self.wait(p, "__viz.black.covering && __viz.black.opacity === 1", 2500)
        self.assertEqual(p.evaluate("getComputedStyle(document.querySelector('#black-layer')).zIndex"), "1150")
        self.assertTrue(p.evaluate("__viz.image.visible"))              # image kept underneath
        self.right(p)                                                    # audio: still black
        p.wait_for_timeout(300)
        self.assertTrue(p.evaluate("__viz.black.on"))
        self.assertEqual(self.state(p), ref_state(evs, 3))
        self.right(p)                                                    # level: back to the dashboard
        self.wait(p, "!__viz.black.on && __viz.black.opacity === 0 && !__viz.image.visible", 2500)
        self.wait(p, "!__viz.renderPaused", 1000)
        self.left(p)                                                     # undo: black at once
        self.wait(p, "__viz.black.on && __viz.black.opacity === 1", 1000)
        self.assertEqual(self.pageerrors, [])

    def test_black_over_video(self):
        p = self.open_stage([video_play(), fade_black(0)])
        self.right(p)
        self.wait(p, "__viz.video.status() && __viz.video.status().file", 5000)
        self.right(p)
        self.wait(p, "__viz.black.covering", 1500)
        self.assertTrue(p.evaluate("!!__viz.video.status()"))           # the video keeps playing


class TestOutage(E2EBase):
    def test_ten_second_effect_then_back_to_disconnected(self):
        evs = [disconnect(), outage()]
        p = self.open_stage(evs)
        self.right(p)
        self.wait(p, "__viz.engine.power === 0", 5000)
        self.assertEqual(p.evaluate(BANNER), "DISCONNECTED")
        self.right(p)
        t0 = p.evaluate("performance.now()")
        self.wait(p, "__viz.outage.active", 1000)
        self.assertEqual(self.state(p), ref_state(evs, 2))
        p.wait_for_timeout(150)
        self.assertEqual(p.evaluate(BANNER), "")                        # our POWER OUTAGE replaces it
        self.assertEqual(p.evaluate("__viz.engine.power"), 0)
        self.wait(p, "__viz.outage.phase === 'fault'", 1500)
        self.assertEqual(p.evaluate("getComputedStyle(document.querySelector('#outage-layer')).display"), "block")
        # the banner must never read CONNECTED during the whole effect
        p.evaluate("window.__banners = new Set(); window.__bt = setInterval(() => "
                   "__banners.add(%s), 50)" % BANNER)
        self.wait(p, "__viz.outage.phase === 'collapse'", 6500)
        self.assertFalse(p.evaluate("__viz.outage.recovered"))
        self.assertEqual(p.evaluate("__viz.engine.power"), 0)
        self.wait(p, "__viz.outage.recovered", 2500)                    # UPS kicks in
        self.wait(p, "__viz.outage.phase === 'restart'", 2000)
        p.wait_for_timeout(300)
        self.assertEqual(p.evaluate(BANNER), "DISCONNECTED")            # dashboard back, still off
        self.wait(p, "!__viz.outage.active", 3500)
        took = p.evaluate("performance.now()") - t0
        self.assertGreater(took, 9600)
        self.assertLess(took, 10900)
        self.assertEqual(p.evaluate("getComputedStyle(document.querySelector('#outage-layer')).display"), "none")
        self.assertEqual(p.evaluate("document.getElementById('dashboard').style.transform"), "")
        self.assertEqual(p.evaluate("document.getElementById('dashboard').style.filter"), "")
        p.wait_for_timeout(1000)
        self.assertEqual(p.evaluate("__viz.engine.power"), 0)           # stays DISCONNECTED
        self.assertEqual(p.evaluate(BANNER), "DISCONNECTED")
        self.assertNotIn("CONNECTED", p.evaluate("clearInterval(__bt), [...__banners]"))
        self.assertEqual(self.state(p), ref_state(evs, 2))
        self.assertGreater(p.evaluate("__viz.outage.frames"), 60)
        self.assertEqual(self.pageerrors, [])

    def test_next_display_cue_interrupts_and_undo_aborts(self):
        p = self.open_stage([disconnect(), outage(), level(60)])
        self.right(p, 2)
        self.wait(p, "__viz.outage.phase === 'fault'", 2000)
        self.right(p)                                                    # level: effect over at once
        self.wait(p, "!__viz.outage.active", 500)
        self.assertEqual(p.evaluate("__viz.engine.targetPower"), 0)
        self.left(p)                                                     # undo level: no restart
        p.wait_for_timeout(300)
        self.assertFalse(p.evaluate("__viz.outage.active"))
        self.left(p)                                                     # back to DISCONNECTED
        self.right(p)
        self.wait(p, "__viz.outage.active", 1000)
        self.left(p)                                                     # undo mid-effect
        self.wait(p, "!__viz.outage.active", 500)
        self.assertEqual(p.evaluate("__viz.engine.targetPower"), 0)
        p.wait_for_timeout(7500)
        self.assertEqual(p.evaluate("__viz.engine.targetPower"), 0)
        self.assertFalse(p.evaluate("__viz.outage.recovered"))          # no late timer
        self.assertEqual(self.pageerrors, [])


class TestEditorAndRegia(E2EBase):
    def test_editor_forms(self):
        self.write_show([slideshow([PNG], interval=2, id="s1"), fade_black(3, id="f1"), outage(id="o1")])
        ed = self.open_editor()
        self.assertEqual(ed.locator(tid("f-slide-item")).count(), 1)
        ed.locator(tid("f-slide-add")).select_option(ALT)
        self.wait(ed, "__editor.show.events[0].files.join() === '%s,%s'" % (PNG, ALT), 3000)
        ed.locator(tid("f-slide-up")).nth(1).click()
        self.wait(ed, "__editor.show.events[0].files.join() === '%s,%s'" % (ALT, PNG), 3000)
        ed.locator(tid("f-slide-del")).nth(0).click()
        self.wait(ed, "__editor.show.events[0].files.join() === '%s'" % PNG, 3000)
        ed.locator(tid("f-interval")).fill("7.5")
        ed.locator(tid("f-interval")).dispatch_event("input")
        self.wait(ed, "__editor.show.events[0].interval === 7.5", 3000)
        ed.locator(tid("event-row")).nth(1).click()
        self.assertEqual(ed.locator(tid("f-duration")).input_value(), "3")
        ed.locator(tid("event-row")).nth(2).click()
        self.assertEqual(ed.locator(tid("f-outage-level")).count(), 0)    # no level: stays DISCONNECTED

    def test_regia_shows_screen_state(self):
        st = self.open_stage([slideshow([PNG, ALT], interval=1)])
        rg = self.open_regia()
        self.right(st)
        self.waitf(rg, "() => document.querySelector('[data-testid=media-screen]').textContent.includes('SLIDESHOW')",
                   timeout=4000)
        self.assertIn("ogni 1 s", rg.locator(tid("media-screen")).text_content())
