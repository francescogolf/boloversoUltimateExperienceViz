"""K. Regia (/regia): operator console talking to the stage over BroadcastChannel."""
import re
import unittest

from .helpers import (E2EBase, level, power, chaos, audio_play, audio_stop, video_play, image_show)

TID = "[data-testid=%s]"


def tid(name):
    return TID % name


class TestRegia(E2EBase):
    def conn_text(self, regia):
        return regia.locator(tid("conn")).inner_text().strip()

    def wait_conn(self, regia, text, timeout=8000):
        regia.wait_for_function(
            "(t) => document.querySelector('[data-testid=conn]').textContent.trim() === t", arg=text,
            timeout=timeout)

    def rows(self, regia):
        return regia.locator(tid("cue-row"))

    def row_classes(self, regia, i):
        return regia.evaluate("(i) => document.querySelectorAll('[data-testid=cue-row]')[i].className", i).split()

    def show5(self):
        return [level(80, label="Sale", notes="nota uno"), power(False, label="Buio"), chaos(True),
                level(30, notes="nota quattro"), level(60)]

    def test_connected_and_cue_list_matches_events(self):
        evs = self.show5()
        stage = self.open_stage(evs, title="Prova regia")
        regia = self.open_regia()
        self.wait_conn(regia, "connesso")
        self.assertEqual(self.rows(regia).count(), 5)
        texts = [self.rows(regia).nth(i).inner_text() for i in range(5)]
        self.assertIn("LIVELLO 80", texts[0])
        self.assertIn("Sale", texts[0])
        self.assertIn("POWER OFF", texts[1])
        self.assertIn("Buio", texts[1])
        self.assertIn("CHAOS ON", texts[2])
        self.assertIn("LIVELLO 30", texts[3])
        self.assertEqual(regia.locator("#show-title").inner_text(), "Prova regia")
        self.assertEqual(regia.locator("#cursor").inner_text(), "0 / 5")
        classes0 = self.row_classes(regia, 0)
        self.assertIn("next", classes0)
        self.assertNotIn("done", classes0)
        # next card shows the note of the next cue, now card is empty
        self.assertIn("nota uno", regia.locator(tid("next-card")).inner_text())
        self.assertIn("nessun cue eseguito", regia.locator(tid("now-card")).inner_text())
        self.assertEqual(regia.evaluate("__regia.show.events.length"), 5)
        self.assertEqual(regia.evaluate("__regia.status.total"), 5)

    def test_empty_show(self):
        stage = self.open_stage([])
        regia = self.open_regia()
        self.wait_conn(regia, "connesso")
        self.assertEqual(self.rows(regia).count(), 0)
        self.assertTrue(regia.locator(tid("btn-goto")).is_disabled())
        regia.click(tid("btn-next"))
        regia.click(tid("btn-prev"))
        regia.wait_for_timeout(300)
        self.assertEqual(self.cursor(stage), 0)
        self.assert_clean(stage)

    def test_buttons_next_prev_drive_stage(self):
        stage = self.open_stage(self.show5())
        regia = self.open_regia()
        regia.click(tid("btn-next"))
        self.wait(stage, "__viz.seq.cursor === 1")
        self.assertEqual(self.engine(stage)["tl"], 0.8)
        regia.click(tid("btn-next"))
        self.wait(stage, "__viz.seq.cursor === 2")
        # regia list follows: rows 0,1 done, row 1 last, row 2 next
        regia.wait_for_function("() => document.querySelectorAll('[data-testid=cue-row].done').length === 2")
        self.assertIn("last", self.row_classes(regia, 1))
        self.assertIn("next", self.row_classes(regia, 2))
        self.assertEqual(regia.locator("#cursor").inner_text(), "2 / 5")
        self.assertIn("POWER OFF", regia.locator(tid("now-card")).inner_text())
        regia.click(tid("btn-prev"))
        self.wait(stage, "__viz.seq.cursor === 1")
        regia.wait_for_function("() => document.querySelectorAll('[data-testid=cue-row].done').length === 1")
        self.assertEqual(self.engine(stage)["tp"], 1)
        self.assert_clean(stage)

    def test_arrow_keys_in_regia_drive_stage(self):
        stage = self.open_stage(self.show5())
        regia = self.open_regia()
        regia.keyboard.press("ArrowRight")
        self.wait(stage, "__viz.seq.cursor === 1")
        regia.keyboard.press("ArrowRight")
        self.wait(stage, "__viz.seq.cursor === 2")
        regia.keyboard.press("ArrowLeft")
        self.wait(stage, "__viz.seq.cursor === 1")
        # the regia ignores auto-repeat
        regia.evaluate("""() => document.dispatchEvent(new KeyboardEvent('keydown',
            {key: 'ArrowRight', repeat: true, bubbles: true, cancelable: true}))""")
        regia.wait_for_timeout(400)
        self.assertEqual(self.cursor(stage), 1)

    def test_manual_keys_from_regia_drive_engine(self):
        stage = self.open_stage(self.show5())
        regia = self.open_regia()
        regia.keyboard.press("w")
        self.wait(stage, "Math.abs(__viz.engine.targetLevel - 0.62) < 1e-6")
        regia.keyboard.press("s")
        regia.keyboard.press("s")
        self.wait(stage, "Math.abs(__viz.engine.targetLevel - 0.38) < 1e-6")
        regia.keyboard.press("l")
        self.wait(stage, "__viz.engine.targetChaos === 1")
        regia.keyboard.press("l")
        self.wait(stage, "__viz.engine.targetChaos === 0")
        regia.keyboard.press("p")
        self.wait(stage, "__viz.engine.targetPower === 0")
        regia.keyboard.press("p")
        self.wait(stage, "__viz.engine.targetPower === 1")
        # cursor never moved
        self.assertEqual(self.cursor(stage), 0)
        # ... and via the programmatic API with uppercase
        regia.evaluate("__regia.send({cmd: 'key', key: 'P'})")
        self.wait(stage, "__viz.engine.targetPower === 0")

    def test_engine_status_text_follows_stage(self):
        stage = self.open_stage([power(False)])
        regia = self.open_regia()
        regia.wait_for_function("() => /P ON/.test(document.querySelector('[data-testid=engine]').textContent)")
        regia.keyboard.press("p")
        # Stage and regia are tabs of ONE headless window here: the hidden tab gets no rAF,
        # so the engine would not advance. On show day they are separate visible windows.
        stage.bring_to_front()
        # The power eases out at 0.17/s: after ~8 s it is well below 0.5 and the console must say OFF.
        regia.wait_for_function("() => /P OFF/.test(document.querySelector('[data-testid=engine]').textContent)",
                                timeout=9000)

    def test_goto_with_modal_confirm_sets_cursor_and_stops_media(self):
        evs = [audio_play("beep.wav", loop=True, id="a1"), video_play(id="v1"), level(80), level(60), level(40)]
        stage = self.open_stage(evs)
        regia = self.open_regia()
        self.assertTrue(regia.locator(tid("btn-goto")).is_disabled())
        regia.keyboard.press("ArrowRight")
        regia.keyboard.press("ArrowRight")
        self.wait(stage, "__viz.seq.cursor === 2")
        self.wait_video_playing(stage)
        self.wait(stage, "__viz.audio.voices.length === 1")
        self.rows(regia).nth(3).click()
        self.assertIn("sel", self.row_classes(regia, 3))
        self.assertFalse(regia.locator(tid("btn-goto")).is_disabled())
        self.assertTrue(regia.locator("#modal").is_hidden())
        regia.click(tid("btn-goto"))
        self.assertTrue(regia.locator("#modal").is_visible())
        self.assertIn("4", regia.locator("#modal-text").inner_text())
        regia.click(tid("modal-ok"))
        self.wait(stage, "__viz.seq.cursor === 3")
        self.wait(stage, "__viz.audio.voices.length === 0 && __viz.video.el === null", 4000)
        self.assertTrue(regia.locator("#modal").is_hidden())
        self.assertEqual(self.state(stage)["level"], 80)       # state of events[0..3)
        regia.wait_for_function("() => document.querySelectorAll('[data-testid=cue-row].done').length === 3")
        self.assertIn("next", self.row_classes(regia, 3))
        self.assert_clean(stage)

    def test_goto_modal_cancel_does_nothing(self):
        stage = self.open_stage(self.show5())
        regia = self.open_regia()
        regia.keyboard.press("ArrowRight")
        self.wait(stage, "__viz.seq.cursor === 1")
        self.rows(regia).nth(4).click()
        regia.click(tid("btn-goto"))
        self.assertTrue(regia.locator("#modal").is_visible())
        regia.click(tid("modal-cancel"))
        self.assertTrue(regia.locator("#modal").is_hidden())
        regia.wait_for_timeout(500)
        self.assertEqual(self.cursor(stage), 1)

    def test_goto_modal_blocks_arrow_keys_and_escape_cancels(self):
        stage = self.open_stage(self.show5())
        regia = self.open_regia()
        self.rows(regia).nth(2).click()
        regia.click(tid("btn-goto"))
        regia.keyboard.press("ArrowRight")                    # ignored while the modal is open
        regia.wait_for_timeout(400)
        self.assertEqual(self.cursor(stage), 0)
        regia.keyboard.press("Escape")
        self.assertTrue(regia.locator("#modal").is_hidden())
        self.assertEqual(self.cursor(stage), 0)

    def test_stop_media_button(self):
        evs = [audio_play(id="a1"), audio_play("beep.wav", loop=True, id="a2"), video_play(id="v1"), level(80)]
        stage = self.open_stage(evs)
        regia = self.open_regia()
        self.right(stage, 3)
        self.wait_video_playing(stage)
        self.wait(stage, "__viz.audio.voices.length === 2")
        regia.wait_for_function("() => /esempio-mkv/.test(document.querySelector('#media-video').textContent)")
        regia.click(tid("btn-stop-media"))
        self.wait(stage, "__viz.audio.voices.length === 0 && __viz.video.el === null", 4000)
        self.assertEqual(self.cursor(stage), 3)                # cursor untouched
        regia.wait_for_function("() => /Audio: nessuno/.test(document.querySelector('#media-audio').textContent)")
        regia.wait_for_function("() => /Video: nessuno/.test(document.querySelector('#media-video').textContent)")
        self.assert_clean(stage)

    def test_media_panel_shows_audio_and_video_progress(self):
        stage = self.open_stage([audio_play(id="a1"), video_play(id="v1")])
        regia = self.open_regia()
        self.right(stage, 2)
        self.wait_video_playing(stage)
        regia.wait_for_function("() => /AUDIO esempio-mp3\\.mp3/.test(document.querySelector('#media-audio').textContent)")
        regia.wait_for_function("() => /VIDEO esempio-mkv\\.mkv/.test(document.querySelector('#media-video').textContent)")
        regia.wait_for_function("""() => { const i = document.querySelector('#media-video .bar > i');
                                   return i && parseFloat(i.style.width) > 0; }""", timeout=5000)
        self.assertRegex(regia.locator("#media-video .tm").inner_text(), r"^\d\d:\d\d / \d\d:\d\d$")

    def test_fps_shows_a_number(self):
        self.open_stage(self.show5())
        regia = self.open_regia()
        regia.wait_for_function(
            "() => /^\\d+$/.test(document.querySelector('[data-testid=fps]').textContent.trim())", timeout=6000)
        fps = int(regia.locator(tid("fps")).inner_text())
        self.assertGreater(fps, 0)
        self.assertNotIn("low", regia.locator(tid("fps")).get_attribute("class") or "")
        self.assertRegex(regia.locator("#fps-min").inner_text().strip(), r"^\d+$")

    def test_audio_warning_hidden_when_unlocked(self):
        self.open_stage(self.show5())
        regia = self.open_regia()
        regia.wait_for_function("() => __regia.status && __regia.status.audioUnlocked === true", timeout=6000)
        self.assertTrue(regia.locator(tid("audio-warning")).is_hidden())

    def test_error_log_shows_stage_errors(self):
        stage = self.open_stage([audio_play("mancante.mp3", id="bad"), level(80)])
        regia = self.open_regia()
        self.assertIn("nessun errore", regia.locator(tid("error-log")).inner_text())
        self.right(stage)
        regia.wait_for_function("() => /mancante\\.mp3/.test(document.querySelector('[data-testid=error-log]').textContent)",
                                timeout=6000)
        txt = regia.locator(tid("error-log")).inner_text()
        self.assertIn("[bad]", txt)

    def test_stage_window_error_reaches_error_log(self):
        stage = self.open_stage([level(80)])
        regia = self.open_regia()
        stage.evaluate("setTimeout(() => { throw new Error('boom-regia'); }, 0)")
        regia.wait_for_function("() => /boom-regia/.test(document.querySelector('[data-testid=error-log]').textContent)",
                                timeout=6000)
        self.pageerrors.clear()

    def test_status_disconnected_after_stage_closed(self):
        stage = self.open_stage(self.show5())
        regia = self.open_regia()
        self.wait_conn(regia, "connesso")
        self.assertEqual(self.conn_text(regia), "connesso")
        stage.close()
        self.wait_conn(regia, "non connesso", 6000)
        self.assertEqual(regia.locator(tid("fps")).inner_text().strip(), "--")
        self.assertIn("bad", regia.locator(tid("conn")).get_attribute("class"))
        # and it comes back when a stage reappears
        self.open_stage()
        self.wait_conn(regia, "connesso", 6000)

    def test_regia_before_stage_then_reconnects(self):
        self.write_show(self.show5())
        regia = self.open_regia(wait_connected=False)
        regia.wait_for_timeout(600)
        self.assertEqual(self.conn_text(regia), "non connesso")
        self.assertEqual(self.rows(regia).count(), 5)        # list comes from /api/show even offline
        self.open_stage()
        self.wait_conn(regia, "connesso", 6000)

    def test_open_stage_button_opens_stage_window(self):
        self.write_show(self.show5())
        regia = self.open_regia(wait_connected=False)
        with self.ctx.expect_page() as pop:
            regia.click(tid("btn-open-stage"))
        stage = pop.value
        stage.on("pageerror", lambda e: self.pageerrors.append(str(e)))
        stage.wait_for_load_state()
        self.assertTrue(stage.url.rstrip("/").endswith(str(self.port)))
        self.wait_conn(regia, "connesso", 8000)
        stage.keyboard.press("ArrowRight")
        regia.wait_for_function("() => document.querySelector('#cursor').textContent === '1 / 5'")

    def test_background_is_pure_black(self):
        self.open_stage(self.show5())
        regia = self.open_regia()
        bg = regia.evaluate("""() => ({body: getComputedStyle(document.body).backgroundColor,
                                       html: getComputedStyle(document.documentElement).backgroundColor,
                                       scheme: getComputedStyle(document.documentElement).colorScheme})""")
        self.assertEqual(bg["body"], "rgb(0, 0, 0)")
        self.assertIn(bg["html"], ("rgb(0, 0, 0)", "rgba(0, 0, 0, 0)"))
        self.assertEqual(bg["scheme"], "dark")

    def test_regia_is_dark_even_if_browser_prefers_light(self):
        page = self.new_page()
        page.emulate_media(color_scheme="light")
        page.goto(self.base + "/regia")
        self.assertEqual(page.evaluate("getComputedStyle(document.body).backgroundColor"), "rgb(0, 0, 0)")
        page.screenshot()          # must render without trouble

    def test_render_paused_indicator(self):
        stage = self.open_stage([image_show()])
        regia = self.open_regia()
        self.assertTrue(regia.locator(tid("render-paused")).is_hidden())
        self.right(stage)
        regia.wait_for_function(
            "() => !document.querySelector('[data-testid=render-paused]').hidden", timeout=6000)
        self.assertTrue(regia.evaluate("__regia.status.renderPaused"))

    def test_reload_button_picks_up_new_show(self):
        stage = self.open_stage(self.show5())
        regia = self.open_regia()
        self.assertEqual(self.rows(regia).count(), 5)
        self.write_show(self.show5() + [level(10), level(20)], "Cambiato")
        regia.click(tid("btn-reload"))
        self.wait(stage, "__viz.seq.events.length === 7", 5000)
        regia.wait_for_function("() => document.querySelectorAll('[data-testid=cue-row]').length === 7", timeout=5000)
        self.assertEqual(regia.locator("#show-title").inner_text(), "Cambiato")

    def test_editor_link(self):
        self.open_stage([])
        regia = self.open_regia()
        self.assertEqual(regia.locator(tid("link-editor")).get_attribute("href"), "/editor")

    def test_cue_selection_survives_status_updates(self):
        stage = self.open_stage(self.show5())
        regia = self.open_regia()
        self.rows(regia).nth(2).click()
        regia.wait_for_timeout(800)                           # several 250 ms status ticks
        self.assertIn("sel", self.row_classes(regia, 2))
        self.right(stage)
        regia.wait_for_function("() => document.querySelectorAll('[data-testid=cue-row].done').length === 1")
        self.assertIn("sel", self.row_classes(regia, 2))


if __name__ == "__main__":
    unittest.main()
