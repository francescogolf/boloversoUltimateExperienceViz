"""INTERVALLO: 3 s di nero, immagine + scritta + countdown, avvisi al 30% e al 10%, sfuma a nero."""
from .helpers import (E2EBase, intermission, image_show, video_play, audio_play, audio_stop, fade_black, level,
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


# ------------------------------------------------------------------ audio (§23)
VOICE = "__viz.audio.voices.find(v => v.cueId === 'iv1')"
# seconds left on the countdown minus seconds left in the audio: must equal audio_before
GAP = ("(() => { const v = %s; return __viz.intermission.remaining / 1000 - (v.el.duration - v.el.currentTime); })()"
       % VOICE)
PLAYING = "(() => { const v = %s; return v && !v.el.paused && v.el.currentTime > 0 && v.el.readyState >= 2; })()" % VOICE


class TestIntermissionAudio(E2EBase):
    def to_countdown(self, p):
        self.right(p)
        p.evaluate(IV + ".skip(3000)")
        # 'play' / 'skip' at once when the audio is too long / already over
        self.wait(p, IV + ".phase === 'count' && ['wait', 'play', 'skip'].includes(%s.audioState)" % IV, 5000)

    def test_starts_late_and_ends_before_the_end(self):
        p = self.open_stage([intermission(PNG, minutes=1, id="iv1", audio="beep.wav", audio_before=10,
                                          audio_volume=0.5)])
        r = self.open_regia()
        self.to_countdown(p)
        dur = p.evaluate("new Promise(r => { const a = new Audio('/media/beep.wav');"
                         " a.onloadedmetadata = () => r(a.duration); })")
        start = 60 - 10 - dur
        self.assertGreater(start, 3, "il file di prova deve durare meno di 47 s")
        self.assertAlmostEqual(p.evaluate(IV + ".audioIn"), start, delta=1.2)
        self.wait(r, "/♪ parte tra \\d\\d:\\d\\d/.test(document.querySelector('[data-testid=media-screen]').textContent)",
                  3000)
        p.evaluate(IV + ".skip(%d)" % int((start - 1.0) * 1000))
        p.wait_for_timeout(300)
        self.assertIsNone(p.evaluate(VOICE + " || null"))                 # not yet
        self.wait(p, PLAYING, 4000)                                       # starts on its own
        self.assertAlmostEqual(p.evaluate(GAP), 10, delta=0.5)
        self.assertAlmostEqual(p.evaluate(VOICE + ".el.volume"), 0.5, places=2)
        self.assertEqual(p.evaluate(IV + ".audioState"), "play")
        self.assertEqual(self.errors(p), [])

    def test_too_long_starts_at_once_already_advanced(self):
        p = self.open_stage([intermission(PNG, minutes=0.1, id="iv1", audio="esempio-mp3.mp3", audio_before=1)])
        self.to_countdown(p)
        dur = p.evaluate("new Promise(r => { const a = new Audio('/media/esempio-mp3.mp3');"
                         " a.onloadedmetadata = () => r(a.duration); })")
        self.assertGreater(dur, 7, "il file di prova deve durare più di 7 s")
        self.wait(p, PLAYING, 4000)
        self.assertAlmostEqual(p.evaluate(VOICE + ".el.currentTime"), dur - 5, delta=0.8)
        self.assertAlmostEqual(p.evaluate(GAP), 1, delta=0.5)
        self.assertEqual(self.errors(p), [])

    def test_audio_already_over_is_not_played(self):
        p = self.open_stage([intermission(PNG, minutes=0.1, id="iv1", audio="beep.wav", audio_before=6)])
        self.to_countdown(p)
        p.wait_for_timeout(600)
        self.assertEqual(p.evaluate(IV + ".audioState"), "skip")
        self.assertEqual(self.media_counts(p)["voices"], 0)

    def test_next_cue_keeps_playing_audio_cancels_waiting_one(self):
        evs = [intermission(PNG, minutes=0.1, id="iv1", audio="esempio-mp3.mp3", audio_before=1), level(40),
               intermission(PNG, minutes=5, id="iv2", audio="beep.wav", audio_before=0), level(60)]
        p = self.open_stage(evs)
        self.to_countdown(p)
        self.wait(p, PLAYING, 4000)
        self.right(p)                                    # display cue: screen goes, audio continues
        self.wait(p, "!%s.active" % IV, 2000)
        p.wait_for_timeout(400)
        self.assertTrue(p.evaluate(PLAYING))
        self.right(p)                                    # second INTERVALLO: its audio waits minutes
        p.evaluate(IV + ".skip(3000)")
        self.wait(p, IV + ".audioState === 'wait'", 5000)
        self.right(p)                                    # leaves before it starts: never starts
        self.assertEqual(p.evaluate(IV + ".audioState"), "")
        p.wait_for_timeout(300)
        self.assertEqual(p.evaluate("__viz.audio.voices.filter(v => v.cueId === 'iv2').length"), 0)
        self.assertEqual(self.errors(p), [])

    def test_undo_stops_it_and_audio_stop_cancels_it(self):
        p = self.open_stage([intermission(PNG, minutes=0.1, id="iv1", audio="esempio-mp3.mp3", audio_before=1),
                             audio_stop()])
        self.to_countdown(p)
        self.wait(p, PLAYING, 4000)
        self.left(p)                                     # undo INTERVALLO: its audio stops
        self.wait(p, "__viz.audio.voices.length === 0", 2000)
        self.right(p)                                    # again, now stopped while waiting
        self.right(p)                                    # AUDIO ■ during the 3 s of black
        self.assertEqual(p.evaluate(IV + ".audioState"), "")
        p.evaluate(IV + ".skip(3000)")
        p.wait_for_timeout(500)
        self.assertEqual(self.media_counts(p)["voices"], 0)
        self.assertTrue(p.evaluate(IV + ".active"))     # the screen stays

    def test_editor_fields_and_start_time(self):
        e = self.open_editor()
        e.select_option("[data-testid=add-type]", "intermission")
        e.click("[data-testid=btn-add]")
        self.assertEqual(e.locator("[data-testid=f-iv-audio-before]").count(), 0)   # no audio: no fields
        e.select_option("[data-testid=f-iv-audio]", "beep.wav")
        e.fill("[data-testid=f-minutes]", "10")
        e.fill("[data-testid=f-iv-audio-before]", "60")
        e.fill("[data-testid=f-iv-audio-volume]", "0.3")
        ev = e.evaluate("__editor.show.events[__editor.show.events.length - 1]")
        self.assertEqual((ev["audio"], ev["audio_before"], ev["audio_volume"], ev["minutes"]),
                         ("beep.wav", 60, 0.3, 10))
        self.wait(e, "/Parte quando il timer segna \\d\\d:\\d\\d e finisce quando segna 01:00/"
                     ".test(document.querySelector('[data-testid=f-iv-audio-info]').textContent)", 4000)
        e.select_option("[data-testid=f-iv-audio]", "")
        ev = e.evaluate("__editor.show.events[__editor.show.events.length - 1]")
        self.assertNotIn("audio", ev)
        self.assertNotIn("audio_before", ev)
