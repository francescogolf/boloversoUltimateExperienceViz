"""INTERVALLO: 3 s di nero, immagine + scritta + countdown, avvisi al 30% e al 10%, sfuma a nero."""
from .helpers import (E2EBase, intermission, image_show, video_play, audio_play, fade_black, level,
                      ref_state)

PNG = "esempio-png.png"
IV = "__viz.intermission"
TITLE = "document.querySelector('[data-testid=iv-title]')"
TIMER = "document.querySelector('[data-testid=iv-timer]')"


class TestIntermission(E2EBase):
    def test_full_sequence(self):
        evs = [image_show(PNG), intermission(PNG, minutes=1), audio_play("beep.wav"), level(70)]
        p = self.open_stage(evs)
        self.right(p)
        self.wait(p, "__viz.image.covering", 3000)
        self.right(p)                                                    # INTERVALLO
        # at once: everything gone, opaque black, no content yet
        self.wait(p, "%s.phase === 'black' && %s.covering" % (IV, IV), 1000)
        self.wait(p, "!__viz.image.visible", 2000)
        self.assertEqual(p.evaluate("getComputedStyle(document.querySelector('#intermission-layer')).zIndex"),
                         "1140")
        self.wait(p, "__viz.renderPaused", 1000)
        p.wait_for_timeout(1500)
        self.assertEqual(p.evaluate(IV + ".phase"), "black")             # still black after 1.5 s
        self.wait(p, IV + ".phase === 'count'", 2500)                    # after 3 s
        self.assertEqual(p.evaluate(IV + ".title"), "INTERVALLO")
        self.assertIn(p.evaluate(IV + ".timerText"), ("01:00", "00:59"))
        # image: 100 px from the top, centred, 1/3 of the height
        box = p.evaluate("(() => { const r = document.querySelector('#intermission-layer img').getBoundingClientRect();"
                         " return {top: r.top, h: r.height, cx: r.left + r.width / 2,"
                         " H: innerHeight, W: innerWidth}; })()")
        self.assertAlmostEqual(box["top"], 100, delta=1)
        self.assertAlmostEqual(box["h"], box["H"] / 3, delta=2)
        self.assertAlmostEqual(box["cx"], box["W"] / 2, delta=2)
        # same font as DISCONNECTED: bold monospace; black on a white page
        st = p.evaluate("(() => { const s = getComputedStyle(%s); return [s.fontFamily, s.fontWeight, s.color]; })()"
                        % TITLE)
        self.assertEqual(st, ["monospace", "700", "rgb(0, 0, 0)"])
        self.assertEqual(p.evaluate("getComputedStyle(document.querySelector('#intermission-layer > div'))"
                                    ".backgroundColor"), "rgb(255, 255, 255)")
        self.assertLess(p.evaluate("%s.getBoundingClientRect().bottom" % TIMER), box["H"])
        self.right(p)                                                    # audio: keeps running
        self.assertEqual(p.evaluate(IV + ".phase"), "count")
        self.assertEqual(self.state(p), ref_state(evs, 3))

        # 30%: 18 s left -> STIAMO PER RICOMINCIARE, blinking title and timer
        p.evaluate(IV + ".skip(60000 * 0.7 - 1000 * 1)")
        self.wait(p, IV + ".phase === 'warn'", 2000)
        self.wait(p, TITLE + ".classList.contains('iv-blink-title')", 3000)      # after the morph
        self.assertEqual(p.evaluate(IV + ".title"), "STIAMO PER RICOMINCIARE")
        self.assertTrue(p.evaluate(TIMER + ".classList.contains('iv-blink-timer')"))
        self.assertNotEqual(p.evaluate("getComputedStyle(%s).animationDuration" % TITLE),
                            p.evaluate("getComputedStyle(%s).animationDuration" % TIMER))
        self.assertLessEqual(p.evaluate("%s.getBoundingClientRect().width" % TITLE),
                             p.evaluate("innerWidth"))
        # 10%: timer fixed red
        p.evaluate(IV + ".skip(60000 * 0.2)")
        self.wait(p, IV + ".phase === 'final'", 2000)
        self.assertEqual(p.evaluate("getComputedStyle(%s).color" % TIMER), "rgb(255, 51, 51)")
        self.assertEqual(p.evaluate("getComputedStyle(%s).animationName" % TIMER), "none")
        # 0: fade to black, stays black
        p.evaluate(IV + ".skip(60000 * 0.1)")
        self.wait(p, IV + ".phase === 'end'", 2000)
        self.assertEqual(p.evaluate(IV + ".timerText"), "00:00")
        self.wait(p, IV + ".phase === 'done'", 4000)
        p.wait_for_timeout(500)
        self.assertTrue(p.evaluate(IV + ".covering"))
        self.wait(p, "+getComputedStyle(document.querySelector('#intermission-layer > div')).opacity === 0", 4000)
        # next display cue: back to the dashboard
        self.right(p)
        self.wait(p, "!%s.active && !__viz.renderPaused" % IV, 2000)
        self.wait(p, "getComputedStyle(document.querySelector('#intermission-layer')).visibility === 'hidden'",
                  2000)
        self.assertEqual(self.state(p), ref_state(evs, 4))
        self.assertEqual(self.errors(p), [])
        self.assertEqual(self.pageerrors, [])

    def test_stops_video_fade_black_over_it_and_undo(self):
        evs = [video_play(), intermission(PNG, minutes=0.5), fade_black(0.5), level(40)]
        p = self.open_stage(evs)
        self.right(p)
        self.wait_video_playing(p)
        self.right(p)
        self.wait(p, "__viz.video.status() === null && %s.active" % IV, 3000)
        self.right(p)                                                    # SFUMA A NERO: over it
        self.wait(p, "__viz.black.covering", 3000)
        self.assertTrue(p.evaluate(IV + ".active"))
        self.left(p)                                                     # undo fade: same countdown continues
        self.wait(p, "!__viz.black.on", 2000)
        self.assertTrue(p.evaluate(IV + ".active"))
        p.evaluate(IV + ".skip(4000)")
        self.wait(p, IV + ".phase === 'count'", 1000)
        rem = p.evaluate(IV + ".remaining")
        self.left(p)                                                     # undo INTERVALLO: off at once
        self.wait(p, "!%s.active" % IV, 1000)
        self.right(p)                                                    # again: restarts from black
        self.wait(p, IV + ".phase === 'black'", 1000)
        self.assertLess(rem, 30000)
        self.assertEqual(self.errors(p), [])

    def test_regia_shows_countdown(self):
        p = self.open_stage([intermission(PNG, minutes=2)])
        r = self.open_regia()
        self.right(p)
        self.wait(r, "(document.querySelector('[data-testid=media-screen]').textContent || '')"
                     ".includes('INTERVALLO 02:00')", 3000)
        p.evaluate(IV + ".skip(3000)")
        self.wait(r, "/INTERVALLO 01:5\\d/.test(document.querySelector('[data-testid=media-screen]').textContent)",
                  3000)

    def test_editor_new_cue_defaults(self):
        e = self.open_editor()
        e.select_option("[data-testid=add-type]", "intermission")
        e.click("[data-testid=btn-add]")
        ev = e.evaluate("__editor.show.events[__editor.show.events.length - 1]")
        self.assertEqual(ev["type"], "intermission")
        self.assertEqual(ev["minutes"], 10)
        self.assertEqual(e.input_value("[data-testid=f-minutes]"), "10")
        e.fill("[data-testid=f-minutes]", "15")
        self.assertEqual(e.evaluate("__editor.show.events[__editor.show.events.length - 1].minutes"), 15)
