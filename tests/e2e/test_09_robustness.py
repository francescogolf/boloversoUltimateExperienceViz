"""M (part 1). Robustness: server failures, corrupted show, error capture paths."""
import os
import unittest

from .helpers import E2EBase, http_json, level, power, chaos, audio_play


class TestShowLoadFailures(E2EBase):
    def test_corrupt_show_stage_still_renders_and_shows_error(self):
        with open(self.show_file, "w", encoding="utf-8") as f:
            f.write("{not json at all")
        p = self.open_stage()
        err = p.evaluate("__viz.seq.showError")
        self.assertIsNotNone(err)
        self.assertIn("Impossibile caricare lo show", err)
        self.assertIn("500", err)
        self.assertEqual(p.evaluate("__viz.seq.events.length"), 0)
        self.assertEqual(p.evaluate("__viz.status().showError"), err)
        # dashboard still alive
        self.wait(p, "__viz.fps.fps > 20", 6000)
        self.assertEqual(p.evaluate("__viz.charts.length"), 8)   # trend, ECG, bars, brain, bagai, towers, hr, bp
        self.assertTrue(p.evaluate("""() => ['trend', 'ecg', 'bars', 'brain'].every(n =>
            document.querySelector('#' + n + '-container canvas, #' + n + '-container svg'))"""))
        self.assertTrue(p.evaluate("""() => { const c = document.querySelector('#trend-container');
            const r = c.getBoundingClientRect(); return r.width > 100 && r.height > 100; }"""))
        # arrows are harmless, manual keys still work
        self.right(p)
        self.left(p)
        self.press(p, "w")
        self.assertGreater(self.engine(p)["tl"], 0.55)
        self.assertEqual(self.cursor(p), 0)
        self.assertEqual(self.pageerrors, [])

    def test_corrupt_show_is_reported_in_regia_and_fix_then_reload_restores(self):
        with open(self.show_file, "w", encoding="utf-8") as f:
            f.write("{not json at all")
        stage = self.open_stage()
        regia = self.open_regia()
        regia.wait_for_function("() => !document.querySelector('[data-testid=show-error]').hidden", timeout=6000)
        self.assertIn("Errore show", regia.locator("[data-testid=show-error]").inner_text())
        regia.wait_for_function(
            "() => /Impossibile leggere/.test(document.querySelector('[data-testid=error-log]').textContent)", timeout=6000)
        self.assertEqual(regia.locator("[data-testid=cue-row]").count(), 0)
        # operator fixes the file and presses "Ricarica show"
        self.write_show([level(80), power(False)], "Riparato")
        regia.click("[data-testid=btn-reload]")
        self.wait(stage, "__viz.seq.showError === null && __viz.seq.events.length === 2", 5000)
        regia.wait_for_function("() => document.querySelector('[data-testid=show-error]').hidden", timeout=6000)
        regia.wait_for_function("() => document.querySelectorAll('[data-testid=cue-row]').length === 2", timeout=6000)
        self.right(stage)
        self.assertAlmostEqual(self.engine(stage)["tl"], 0.8)

    def test_corrupt_show_then_page_reload_after_fix(self):
        with open(self.show_file, "w", encoding="utf-8") as f:
            f.write("{oops")
        p = self.open_stage()
        self.assertIsNotNone(p.evaluate("__viz.seq.showError"))
        self.write_show([level(70)], "Ok adesso")
        p.reload()
        p.evaluate("__viz.ready")
        self.assertIsNone(p.evaluate("__viz.seq.showError"))
        self.assertEqual(p.evaluate("__viz.seq.events.length"), 1)
        self.right(p)
        self.assertAlmostEqual(self.engine(p)["tl"], 0.7)
        self.assert_clean(p)

    def test_reload_failure_keeps_previous_events(self):
        p = self.open_stage([level(80), level(20)])
        self.right(p)
        with open(self.show_file, "w", encoding="utf-8") as f:
            f.write("{broken")
        p.evaluate("__viz.seq.reload()")
        self.assertIsNotNone(p.evaluate("__viz.seq.showError"))
        self.assertEqual(p.evaluate("__viz.seq.events.length"), 2)      # live safety: events kept
        self.assertEqual(self.cursor(p), 1)
        self.right(p)                                                    # show goes on
        self.assertEqual(self.cursor(p), 2)
        self.write_show([level(80), level(20)])
        p.evaluate("__viz.seq.reload()")
        self.assertIsNone(p.evaluate("__viz.seq.showError"))
        self.assertEqual(self.cursor(p), 2)

    def test_malformed_show_shape(self):
        for body in ('{"events": "x"}', '[]', 'null', '{"title": "t"}'):
            with self.subTest(body=body):
                with open(self.show_file, "w", encoding="utf-8") as f:
                    f.write(body)
                p = self.open_stage()
                self.assertIsNotNone(p.evaluate("__viz.seq.showError"), body)
                self.assertEqual(p.evaluate("__viz.seq.events.length"), 0)
                self.wait(p, "__viz.fps.fps > 20", 6000)
                p.close()

    def test_missing_show_file_is_an_empty_show(self):
        os.remove(self.show_file)
        p = self.open_stage()
        self.assertIsNone(p.evaluate("__viz.seq.showError"))
        self.assertEqual(p.evaluate("__viz.seq.events.length"), 0)
        self.right(p)
        self.assertEqual(self.cursor(p), 0)
        self.assert_clean(p)

    def test_api_error_codes_over_http(self):
        with open(self.show_file, "w", encoding="utf-8") as f:
            f.write("{nope")
        st, body = http_json(self.base + "/api/show")
        self.assertEqual(st, 500)
        self.assertIn("error", body)
        st, body = http_json(self.base + "/api/show", "PUT", {"events": [{"id": "a", "type": "level", "value": 0}]})
        self.assertEqual(st, 400)
        self.assertEqual(body["errors"][0]["index"], 0)
        # a valid PUT repairs the file
        st, body = http_json(self.base + "/api/show", "PUT", {"events": [{"id": "a", "type": "level", "value": 5}]})
        self.assertEqual(st, 200)
        st, body = http_json(self.base + "/api/show")
        self.assertEqual(st, 200)
        self.assertEqual(body["events"][0]["value"], 5)


class TestErrorCapture(E2EBase):
    def test_exception_in_timeout_is_captured(self):
        p = self.open_stage([level(80)])
        self.assertEqual(self.errors(p), [])
        p.evaluate("setTimeout(() => { throw new Error('boom-timeout'); }, 0)")
        self.wait(p, "__viz.errors.some(e => e.msg.includes('boom-timeout'))", 4000)
        e = [x for x in self.errors(p) if "boom-timeout" in x["msg"]][0]
        self.assertIn("window error", e["msg"])
        self.assertIsNone(e["cueId"])
        self.assertTrue(any("boom-timeout" in x for x in self.pageerrors))      # also seen by the browser
        # ... and the stage keeps working
        self.right(p)
        self.assertAlmostEqual(self.engine(p)["tl"], 0.8)
        self.wait(p, "__viz.fps.fps > 20", 6000)

    def test_unhandled_rejection_is_captured(self):
        p = self.open_stage([])
        p.evaluate("() => { Promise.reject(new Error('rej-test')); }")
        self.wait(p, "__viz.errors.some(e => e.msg.includes('rej-test'))", 4000)
        self.assertTrue(p.evaluate("__viz.errors.some(e => e.msg.startsWith('unhandled rejection'))"))
        # non-Error reason
        p.evaluate("() => { Promise.reject('plain string reason'); }")
        self.wait(p, "__viz.errors.some(e => e.msg.includes('plain string reason'))", 4000)

    def test_error_log_is_capped_to_last_20(self):
        p = self.open_stage([])
        p.evaluate("for (let i = 0; i < 25; i++) setTimeout(() => { throw new Error('cap-' + i); }, i)")
        self.wait(p, "__viz.errors.some(e => e.msg.includes('cap-24'))", 4000)
        self.assertEqual(p.evaluate("__viz.errors.length"), 20)
        msgs = p.evaluate("__viz.errors.map(e => e.msg)")
        self.assertTrue(any("cap-24" in m for m in msgs))
        self.assertFalse(any(m.endswith("cap-0") for m in msgs))        # oldest dropped
        self.assertEqual(p.evaluate("__viz.status().errors.length"), 20)

    def test_media_errors_have_ts_msg_cueid_shape(self):
        p = self.open_stage([audio_play("mancante.mp3", id="bad")])
        self.right(p)
        self.wait(p, "__viz.errors.length >= 1")
        e = p.evaluate("__viz.errors[0]")
        self.assertEqual(set(e), {"ts", "msg", "cueId"})
        self.assertIsInstance(e["ts"], (int, float))
        self.assertEqual(e["cueId"], "bad")

    def test_status_message_shape(self):
        p = self.open_stage([level(80), chaos(True)])
        self.right(p)
        s = p.evaluate("__viz.status()")
        self.assertEqual(set(s), {"type", "cursor", "total", "title", "state", "engine", "audio", "video", "fps",
                                  "fpsMin", "audioUnlocked", "renderPaused", "errors", "showError", "screen"})
        self.assertEqual(s["type"], "status")
        self.assertEqual((s["cursor"], s["total"], s["title"]), (1, 2, "Test"))
        self.assertEqual(s["state"], {"level": 80, "power": True, "chaos": False, "amazonia": False, "bagai": False, "image": None,
                                      "slideshow": None, "black": False, "intermission": None})
        self.assertEqual(s["screen"], {"image": None, "slide": 0, "black": False, "outage": "", "glitch": False,
                                       "intermission": None})
        self.assertEqual(set(s["engine"]), {"level", "power", "chaos", "amazon", "bagai", "peak", "barHold"})
        self.assertEqual(s["audio"], [])
        self.assertIsNone(s["video"])
        self.assertIsNone(s["showError"])
        self.assertTrue(s["audioUnlocked"])

    def test_ping_gets_immediate_status(self):
        stage = self.open_stage([level(80)])
        regia = self.open_regia()
        regia.evaluate("""() => { window.__got = 0; window.__bc = new BroadcastChannel('viz-show');
            window.__bc.onmessage = m => { if (m.data && m.data.type === 'status') window.__got++; }; }""")
        n0 = regia.evaluate("__got")
        regia.evaluate("__regia.send('ping')")
        regia.wait_for_function("(n) => __got > n", arg=n0, timeout=1500)

    def test_unknown_command_is_harmless(self):
        stage = self.open_stage([level(80)])
        regia = self.open_regia()
        regia.evaluate("__regia.send({cmd: 'bogus'}); __regia.send({cmd: 'goto', index: 'abc'}); "
                       "__regia.send({cmd: 'key', key: 5}); __regia.send({cmd: 'goto', index: 999})")
        regia.wait_for_timeout(500)
        self.assertEqual(stage.evaluate("__viz.seq.cursor"), 1)        # goto 999 clamps to end
        self.assertEqual(self.pageerrors, [])



class TestStageWatchdog(E2EBase):
    def test_reloads_when_a_module_fails_to_load(self):
        """A JS module dropped once (as a flaky dev server could do) must not leave
        the stage dead: the inline watchdog reloads the page and it comes up."""
        page = self.new_page()
        dropped = []

        def drop_once(route):
            if not dropped:
                dropped.append(route.request.url)
                route.abort()
            else:
                route.continue_()

        page.route("**/static/js/charts/towers.js", drop_once)
        page.goto(self.base + "/")
        page.wait_for_function("() => typeof window.__viz !== 'undefined'", timeout=15000)
        page.evaluate("__viz.ready")
        self.assertEqual(len(dropped), 1)
        page.wait_for_timeout(4500)          # watchdog of the good load clears the counter
        self.assertIsNone(page.evaluate("sessionStorage.getItem('vizReloadTries')"))

    def test_gives_up_after_five_attempts(self):
        page = self.new_page()
        hits = []

        def always_drop(route):
            hits.append(1)
            route.abort()

        page.route("**/static/js/charts/towers.js", always_drop)
        page.goto(self.base + "/")
        page.wait_for_timeout(4000 * 6 + 3000)
        self.assertEqual(len(hits), 6)      # first load + 5 reloads, then it stops
        self.assertEqual(page.evaluate("typeof window.__viz"), "undefined")


if __name__ == "__main__":
    unittest.main()
