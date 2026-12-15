"""L. Editor (/editor): edits show.json through GET/PUT /api/show."""
import json
import os
import unittest

from .helpers import (E2EBase, http_json, level, power, chaos, audio_play, audio_stop, video_play,
                      video_stop, image_show, image_hide)


def tid(name):
    return "[data-testid=%s]" % name


ALL_TYPES = ["level", "power", "chaos", "audio_play", "audio_stop", "video_play", "video_stop",
             "image_show", "image_hide", "bar", "bar_release", "amazonia", "bagai", "disconnect",
             "slideshow", "slideshow_stop", "fade_black", "outage", "intermission",
             "audio_volume", "glitch"]


class TestEditor(E2EBase):
    def rows(self, ed):
        return ed.locator(tid("event-row"))

    def events(self, ed):
        return ed.evaluate("JSON.parse(JSON.stringify(__editor.show.events))")

    def row_classes(self, ed, i):
        return ed.evaluate("(i) => document.querySelectorAll('[data-testid=event-row]')[i].className", i).split()

    def first_media(self, kind):
        st, body = http_json(self.base + "/api/media")
        self.assertEqual(st, 200)
        names = [f["name"] for f in body["files"] if f["kind"] == kind]
        return sorted(names)[0]

    def select_row(self, ed, i):
        self.rows(ed).nth(i).click()
        ed.wait_for_function("(i) => document.querySelectorAll('[data-testid=event-row]')[i].classList.contains('sel')", arg=i)

    def add(self, ed, typ):
        n = len(self.events(ed))
        ed.select_option(tid("add-type"), typ)
        ed.click(tid("btn-add"))
        ed.wait_for_function("(n) => __editor.show.events.length === n + 1", arg=n)

    def save_ok(self, ed):
        ed.click(tid("btn-save"))
        ed.wait_for_function("() => /^(Salvato)/.test(document.querySelector('[data-testid=save-result]').textContent)",
                             timeout=6000)

    # ------------------------------------------------------------------ loading
    def test_loads_events_title_and_selects_first(self):
        evs = [level(10, label="Primo"), power(False), audio_play("beep.wav", id="aa")]
        self.write_show(evs, "Titolo caricato")
        ed = self.open_editor()
        self.assertEqual(self.rows(ed).count(), 3)
        self.assertEqual(ed.locator(tid("title")).input_value(), "Titolo caricato")
        self.assertIn("sel", self.row_classes(ed, 0))
        self.assertIn("LIVELLO 10", self.rows(ed).nth(0).inner_text())
        self.assertIn("Primo", self.rows(ed).nth(0).inner_text())
        self.assertIn("POWER OFF", self.rows(ed).nth(1).inner_text())
        self.assertIn("beep.wav", self.rows(ed).nth(2).inner_text())
        self.assertEqual(self.events(ed), evs)
        self.assertFalse(ed.evaluate("__editor.dirty"))
        self.assertEqual(ed.locator(tid("dirty")).inner_text().strip(), "")
        self.assertTrue(ed.locator(tid("btn-save")).is_disabled())
        self.assertTrue(ed.locator(tid("f-value")).count() == 1)       # level form shown
        self.assertEqual(ed.locator(tid("f-value")).input_value(), "10")
        self.assertEqual(ed.locator(tid("f-label")).input_value(), "Primo")
        self.assertEqual(self.pageerrors, [])

    def test_add_type_lists_all_types(self):
        ed = self.open_editor()
        values = ed.evaluate("[...document.querySelector('[data-testid=add-type]').options].map(o => o.value)")
        self.assertEqual(sorted(values), sorted(ALL_TYPES))

    def test_empty_show_buttons_state(self):
        ed = self.open_editor()
        self.assertEqual(self.rows(ed).count(), 0)
        for name in ("btn-dup", "btn-del", "btn-up", "btn-down", "btn-save"):
            self.assertTrue(ed.locator(tid(name)).is_disabled(), name)
        self.assertIn("Nessun evento", ed.locator(tid("event-list")).inner_text())

    # ------------------------------------------------------------------ add
    def test_add_each_type_with_defaults_and_save(self):
        ed = self.open_editor()
        for t in ALL_TYPES:
            self.add(ed, t)
        evs = self.events(ed)
        self.assertEqual([e["type"] for e in evs], ALL_TYPES)          # appended after the selection
        self.assertEqual(len({e["id"] for e in evs}), len(ALL_TYPES))
        by = {e["type"]: e for e in evs}
        self.assertEqual(by["level"]["value"], 50)
        self.assertIs(by["power"]["on"], True)
        self.assertIs(by["chaos"]["on"], True)
        self.assertIs(by["amazonia"]["on"], True)
        self.assertEqual(set(by["disconnect"]), {"id", "type"})
        self.assertNotIn("muted", by["video_play"])
        self.assertEqual(by["audio_play"]["file"], self.first_media("audio"))
        self.assertEqual(by["audio_play"]["mode"], "overlay")
        self.assertEqual(by["audio_play"]["volume"], 1)
        self.assertIs(by["audio_play"]["loop"], False)
        self.assertEqual(by["video_play"]["file"], self.first_media("video"))
        self.assertEqual(by["video_play"]["volume"], 1)
        self.assertEqual(by["image_show"]["file"], self.first_media("image"))
        self.assertEqual((by["bar"]["bar"], by["bar"]["value"]), (1, 80))
        self.assertEqual(by["bar_release"]["bar"], 0)
        self.assertNotIn("mouth", by["audio_play"])
        self.assertEqual(self.rows(ed).count(), len(ALL_TYPES))
        self.assertEqual(ed.locator(tid("event-row")).locator(tid("row-error")).count(), 0)
        self.assertTrue(ed.evaluate("__editor.dirty"))
        self.assertIn("modifiche non salvate", ed.locator(tid("dirty")).inner_text())
        self.save_ok(ed)
        saved = self.read_show()
        self.assertEqual(saved["events"], evs)
        self.assertEqual(saved["version"], 1)
        self.assertEqual(self.pageerrors, [])

    def test_add_inserts_after_selection(self):
        self.write_show([level(10), level(20), level(30)])
        ed = self.open_editor()
        self.select_row(ed, 1)
        self.add(ed, "chaos")
        self.assertEqual([e["type"] for e in self.events(ed)], ["level", "level", "chaos", "level"])
        self.assertIn("sel", self.row_classes(ed, 2))

    # ------------------------------------------------------------------ edit
    def test_edit_level_value(self):
        ed = self.open_editor()
        self.add(ed, "level")
        ed.fill(tid("f-value"), "77")
        self.assertEqual(self.events(ed)[0]["value"], 77)
        self.assertIn("LIVELLO 77", self.rows(ed).nth(0).inner_text())
        self.assertEqual(ed.locator(tid("f-value-range")).input_value(), "77")
        ed.locator(tid("f-value-range")).fill("12")
        self.assertEqual(self.events(ed)[0]["value"], 12)
        self.assertEqual(ed.locator(tid("f-value")).input_value(), "12")

    def test_edit_on_off(self):
        ed = self.open_editor()
        for t in ("power", "chaos"):
            self.add(ed, t)
            ed.locator("%s[data-value=off]" % tid("f-on")).check()
            self.assertIs(self.events(ed)[-1]["on"], False)
            self.assertIn(t.upper() + " OFF", self.rows(ed).nth(self.rows(ed).count() - 1).inner_text())
            ed.locator("%s[data-value=on]" % tid("f-on")).check()
            self.assertIs(self.events(ed)[-1]["on"], True)

    def test_edit_audio_fields(self):
        ed = self.open_editor()
        self.add(ed, "audio_play")
        ed.select_option(tid("f-file"), "esempio-wav.wav")
        ed.select_option(tid("f-mode"), "replace")
        ed.fill(tid("f-volume"), "0.5")
        ed.locator(tid("f-loop")).check()
        ed.fill(tid("f-label"), "Allarme")
        ed.fill(tid("f-notes"), "dopo la battuta")
        ev = self.events(ed)[0]
        self.assertEqual((ev["file"], ev["mode"], ev["volume"], ev["loop"]),
                         ("esempio-wav.wav", "replace", 0.5, True))
        self.assertEqual((ev["label"], ev["notes"]), ("Allarme", "dopo la battuta"))
        row = self.rows(ed).nth(0).inner_text()
        self.assertIn("esempio-wav.wav (sostituisci, loop)", row)
        self.assertIn("Allarme", row)
        # clearing label/notes removes the keys
        ed.fill(tid("f-label"), "")
        ed.fill(tid("f-notes"), "")
        ev = self.events(ed)[0]
        self.assertNotIn("label", ev)
        self.assertNotIn("notes", ev)
        self.assertEqual(ed.locator(tid("event-row")).locator(tid("row-error")).count(), 0)
        # audio files only offered for audio events
        names = ed.evaluate("[...document.querySelector('[data-testid=f-file]').options].map(o => o.value)")
        self.assertIn("beep.wav", names)
        self.assertNotIn("esempio-png.png", names)
        self.assertNotIn("esempio-mkv.mkv", names)

    def test_edit_video_and_image_files(self):
        ed = self.open_editor()
        self.add(ed, "video_play")
        names = ed.evaluate("[...document.querySelector('[data-testid=f-file]').options].map(o => o.value)")
        self.assertIn("esempio-mkv.mkv", names)
        self.assertNotIn("beep.wav", names)
        ed.fill(tid("f-volume"), "0.25")
        self.assertEqual(self.events(ed)[0]["volume"], 0.25)
        self.add(ed, "image_show")
        ed.select_option(tid("f-file"), "altra.png")
        self.assertEqual(self.events(ed)[1]["file"], "altra.png")
        self.assertIn("altra.png", self.rows(ed).nth(1).inner_text())
        # thumbnail for an existing image
        ed.wait_for_function("() => document.querySelector('#preview-box img') && document.querySelector('#preview-box img').naturalWidth > 0")

    def test_edit_title(self):
        self.write_show([level(10)], "Vecchio")
        ed = self.open_editor()
        ed.fill(tid("title"), "Nuovo titolo")
        self.assertEqual(ed.evaluate("__editor.show.title"), "Nuovo titolo")
        self.assertTrue(ed.evaluate("__editor.dirty"))
        self.assertFalse(ed.locator(tid("btn-save")).is_disabled())

    # ------------------------------------------------------------------ reorder / dup / delete
    def test_reorder_up_down(self):
        self.write_show([level(10, id="x1"), level(20, id="x2"), level(30, id="x3")])
        ed = self.open_editor()
        self.assertTrue(ed.locator(tid("btn-up")).is_disabled())
        self.assertFalse(ed.locator(tid("btn-down")).is_disabled())
        self.select_row(ed, 1)
        ed.click(tid("btn-up"))
        self.assertEqual([e["id"] for e in self.events(ed)], ["x2", "x1", "x3"])
        self.assertIn("sel", self.row_classes(ed, 0))
        self.assertTrue(ed.locator(tid("btn-up")).is_disabled())
        ed.click(tid("btn-down"))
        ed.click(tid("btn-down"))
        self.assertEqual([e["id"] for e in self.events(ed)], ["x1", "x3", "x2"])
        self.assertIn("sel", self.row_classes(ed, 2))
        self.assertTrue(ed.locator(tid("btn-down")).is_disabled())
        # moving and moving back is not "dirty" ... (order restored => same snapshot)
        ed.click(tid("btn-up"))
        ed.click(tid("btn-down"))
        self.assertEqual([e["id"] for e in self.events(ed)], ["x1", "x3", "x2"])
        # persist
        self.save_ok(ed)
        self.assertEqual([e["id"] for e in self.read_show()["events"]], ["x1", "x3", "x2"])

    def test_duplicate(self):
        self.write_show([level(10, id="x1", label="uno"), level(20, id="x2")])
        ed = self.open_editor()
        ed.click(tid("btn-dup"))
        evs = self.events(ed)
        self.assertEqual(len(evs), 3)
        self.assertEqual((evs[1]["value"], evs[1]["label"]), (10, "uno"))
        self.assertNotEqual(evs[1]["id"], "x1")
        self.assertEqual([evs[0]["id"], evs[2]["id"]], ["x1", "x2"])
        self.assertIn("sel", self.row_classes(ed, 1))
        self.assertEqual(len({e["id"] for e in evs}), 3)
        # duplicate again from the copy: ids stay unique and the file is saveable
        ed.click(tid("btn-dup"))
        self.assertEqual(len({e["id"] for e in self.events(ed)}), 4)
        self.assertFalse(ed.locator(tid("btn-save")).is_disabled())

    def test_delete(self):
        self.write_show([level(10, id="x1"), level(20, id="x2"), level(30, id="x3")])
        ed = self.open_editor()
        self.select_row(ed, 1)
        ed.click(tid("btn-del"))
        self.assertEqual([e["id"] for e in self.events(ed)], ["x1", "x3"])
        self.assertIn("sel", self.row_classes(ed, 1))                  # selection moves to the next
        ed.click(tid("btn-del"))                                       # delete last -> selection clamps
        self.assertEqual([e["id"] for e in self.events(ed)], ["x1"])
        self.assertIn("sel", self.row_classes(ed, 0))
        ed.click(tid("btn-del"))
        self.assertEqual(self.events(ed), [])
        self.assertTrue(ed.locator(tid("btn-del")).is_disabled())
        self.assertIn("Nessun evento", ed.locator(tid("event-list")).inner_text())
        # an empty show can be saved
        self.assertFalse(ed.locator(tid("btn-save")).is_disabled())
        self.save_ok(ed)
        self.assertEqual(self.read_show()["events"], [])

    # ------------------------------------------------------------------ validation
    def test_invalid_level_shows_error_and_disables_save(self):
        self.write_show([level(10, id="x1")])
        ed = self.open_editor()
        ed.fill(tid("f-value"), "20")
        self.assertFalse(ed.locator(tid("btn-save")).is_disabled())
        for bad in ("0", "101", "", "50.5", "-3"):
            with self.subTest(value=bad):
                ed.fill(tid("f-value"), bad)
                self.assertIn("bad", self.row_classes(ed, 0))
                self.assertIn("1..100", ed.locator(tid("form-errors")).inner_text())
                self.assertIn("1..100", ed.locator(tid("row-error")).inner_text())
                self.assertTrue(ed.locator(tid("btn-save")).is_disabled())
        ed.fill(tid("f-value"), "55")
        self.assertNotIn("bad", self.row_classes(ed, 0))
        self.assertEqual(ed.locator(tid("form-errors")).inner_text().strip(), "")
        self.assertFalse(ed.locator(tid("btn-save")).is_disabled())
        # the file on disk was never touched by the invalid states
        self.assertEqual(self.read_show()["events"][0]["value"], 10)

    def test_invalid_volume_disables_save(self):
        ed = self.open_editor()
        self.add(ed, "audio_play")
        ed.fill(tid("f-volume"), "1.5")
        self.assertTrue(ed.locator(tid("btn-save")).is_disabled())
        self.assertIn("volume", ed.locator(tid("form-errors")).inner_text())
        ed.fill(tid("f-volume"), "0.9")
        self.assertFalse(ed.locator(tid("btn-save")).is_disabled())

    def test_programmatic_save_of_invalid_show_is_refused_client_side(self):
        ed = self.open_editor()
        self.add(ed, "level")
        ed.fill(tid("f-value"), "0")
        res = ed.evaluate("__editor.save()")
        self.assertFalse(res["ok"])
        self.assertIn("Impossibile salvare", ed.locator(tid("save-result")).inner_text())
        self.assertEqual(self.read_show()["events"], [])

    def test_server_side_rejection_is_reported(self):
        # bypass client validation: make the file on the server reject (400 path)
        ed = self.open_editor()
        self.add(ed, "level")
        ed.evaluate("window.__oldFetch = window.fetch; window.fetch = (u, o) => (o && o.method === 'PUT') ? "
                    "window.__oldFetch(u, {...o, body: JSON.stringify({events: [{id: 'z', type: 'level', value: 0}]})}) "
                    ": window.__oldFetch(u, o)")
        res = ed.evaluate("__editor.save()")
        self.assertFalse(res["ok"])
        self.assertEqual(res["status"], 400)
        self.assertIn("Errore 400", ed.locator(tid("save-result")).inner_text())
        self.assertTrue(ed.evaluate("__editor.dirty"))
        self.assertEqual(self.read_show()["events"], [])

    # ------------------------------------------------------------------ save
    def test_save_writes_server_file_and_clears_dirty(self):
        self.write_show([level(10, id="x1")], "Prima")
        ed = self.open_editor()
        ed.fill(tid("title"), "Dopo")
        self.add(ed, "chaos")
        self.assertTrue(ed.evaluate("__editor.dirty"))
        self.save_ok(ed)
        saved = self.read_show()
        self.assertEqual(saved["title"], "Dopo")
        self.assertEqual([e["type"] for e in saved["events"]], ["level", "chaos"])
        self.assertEqual(saved["events"], self.events(ed))
        self.assertFalse(ed.evaluate("__editor.dirty"))
        self.assertEqual(ed.locator(tid("dirty")).inner_text().strip(), "")
        self.assertTrue(ed.locator(tid("btn-save")).is_disabled())
        self.assertIn("ok", ed.locator(tid("save-result")).get_attribute("class"))
        self.assertTrue(os.path.exists(self.show_file + ".bak"))
        with open(self.show_file + ".bak", encoding="utf-8") as f:
            self.assertEqual(json.load(f)["title"], "Prima")            # previous version kept
        self.assertFalse(os.path.exists(self.show_file + ".tmp"))
        st, body = http_json(self.base + "/api/show")
        self.assertEqual(body, saved)

    def test_ctrl_s_saves(self):
        ed = self.open_editor()
        self.add(ed, "level")
        ed.keyboard.press("Control+s")
        ed.wait_for_function("() => /Salvato/.test(document.querySelector('[data-testid=save-result]').textContent)")
        self.assertEqual(len(self.read_show()["events"]), 1)

    def test_dirty_indicator_toggles(self):
        self.write_show([level(10)], "T")
        ed = self.open_editor()
        self.assertEqual(ed.locator(tid("dirty")).inner_text().strip(), "")
        ed.fill(tid("title"), "T2")
        self.assertIn("modifiche non salvate", ed.locator(tid("dirty")).inner_text())
        ed.fill(tid("title"), "T")                                       # back to the saved value
        self.assertEqual(ed.locator(tid("dirty")).inner_text().strip(), "")
        self.assertFalse(ed.evaluate("__editor.dirty"))
        self.assertTrue(ed.locator(tid("btn-save")).is_disabled())

    def test_beforeunload_prompt_when_dirty(self):
        ed = self.open_editor()
        self.add(ed, "level")
        self.assertTrue(ed.evaluate("""() => { const e = new Event('beforeunload', {cancelable: true});
                                      window.dispatchEvent(e); return e.defaultPrevented; }"""))
        self.save_ok(ed)
        self.assertFalse(ed.evaluate("""() => { const e = new Event('beforeunload', {cancelable: true});
                                       window.dispatchEvent(e); return e.defaultPrevented; }"""))

    def test_missing_media_selectable_and_save_warns(self):
        self.write_show([audio_play("sparito.mp3", id="gone", volume=1)])
        ed = self.open_editor()
        opts = ed.evaluate("[...document.querySelector('[data-testid=f-file]').options].map(o => [o.value, o.text])")
        self.assertIn(["sparito.mp3", "sparito.mp3 (mancante)"], opts)
        self.assertEqual(ed.locator(tid("f-file")).input_value(), "sparito.mp3")
        self.assertEqual(ed.locator(tid("event-row")).locator(tid("row-error")).count(), 0)   # valid, only warned
        ed.fill(tid("f-label"), "x")
        ed.click(tid("btn-save"))
        ed.wait_for_function("() => /Salvato/.test(document.querySelector('[data-testid=save-result]').textContent)")
        txt = ed.locator(tid("save-result")).inner_text()
        self.assertIn("file non trovato: sparito.mp3", txt)
        self.assertIn("Attenzione", txt)
        self.assertIn("warn", ed.locator(tid("save-result")).get_attribute("class"))
        self.assertEqual(self.read_show()["events"][0]["file"], "sparito.mp3")        # saved anyway
        # direct API result carries the warnings too
        ed.fill(tid("f-label"), "y")
        res = ed.evaluate("__editor.save()")
        self.assertTrue(res["ok"])
        self.assertEqual(res["warnings"], ["evento 1 (gone): file non trovato: sparito.mp3"])
        # the user can switch the missing file to an existing one
        ed.select_option(tid("f-file"), "beep.wav")
        self.assertEqual(self.events(ed)[0]["file"], "beep.wav")
        opts = ed.evaluate("[...document.querySelector('[data-testid=f-file]').options].map(o => o.value)")
        self.assertIn("sparito.mp3", opts)            # still listed until the form is rebuilt

    def test_no_media_of_kind_message(self):
        # unknown-kind safety: a video event pointing to a file not in media shows (mancante)
        self.write_show([video_play("sparito.mkv", id="gv")])
        ed = self.open_editor()
        txt = ed.locator(tid("f-file")).inner_text()
        self.assertIn("sparito.mkv (mancante)", txt)

    # ------------------------------------------------------------------ editor -> stage
    def test_save_reloads_stage_and_clamps_cursor(self):
        evs = [level(10, id="x1"), level(20, id="x2"), level(30, id="x3")]
        stage = self.open_stage(evs)
        self.right(stage, 3)
        self.assertEqual(self.cursor(stage), 3)
        ed = self.open_editor()
        ed.click(tid("btn-del"))
        ed.click(tid("btn-del"))                       # two cues deleted
        self.save_ok(ed)
        self.wait(stage, "__viz.seq.events.length === 1", 5000)
        self.assertEqual(self.cursor(stage), 1)        # clamped
        self.assertEqual(self.state(stage)["level"], 30)   # x3 remains (x1 and x2 deleted -> events[0] is x3?)
        self.assert_clean(stage)

    def test_save_reload_keeps_cursor_when_list_grows_and_state_recomputed(self):
        stage = self.open_stage([level(10, id="x1"), level(20, id="x2")])
        self.right(stage)
        self.assertEqual(self.cursor(stage), 1)
        ed = self.open_editor()
        ed.fill(tid("f-value"), "90")                  # edit the first cue's value
        self.add(ed, "chaos")
        self.save_ok(ed)
        self.wait(stage, "__viz.seq.events.length === 3", 5000)
        self.assertEqual(self.cursor(stage), 1)
        self.assertEqual(self.state(stage)["level"], 90)
        self.assertAlmostEqual(self.engine(stage)["tl"], 0.9)
        self.assertIn("level", stage.evaluate("__viz.seq.events.map(e => e.type)"))

    def test_volume_slider_changes_running_preview(self):
        self.write_show([audio_play(id="a1", volume=1)])
        ed = self.open_editor()
        ed.evaluate("""() => { const A = window.Audio; window.__made = [];
            window.Audio = function (u) { const a = new A(u); window.__made.push(a); return a; }; }""")
        ed.click(tid("btn-preview-audio"))
        self.wait(ed, "__made.length === 1 && !__made[0].paused")
        ed.fill(tid("f-volume"), "0.3")
        self.assertAlmostEqual(ed.evaluate("__made[0].volume"), 0.3, places=2)
        ed.fill(tid("f-volume-range"), "0.1")
        self.assertAlmostEqual(ed.evaluate("__made[0].volume"), 0.1, places=2)
        ed.fill(tid("f-volume"), "")                   # half-typed value: no jump
        self.assertAlmostEqual(ed.evaluate("__made[0].volume"), 0.1, places=2)
        self.assertEqual(ed.evaluate("__made.length"), 1)
        self.assertFalse(ed.evaluate("__made[0].paused"))

    def test_save_updates_volume_of_playing_audio(self):
        stage = self.open_stage([audio_play(id="a1", volume=1, loop=True)])
        self.right(stage)
        self.wait(stage, "__viz.audio.voices.length === 1 && __viz.audio.voices[0].el.currentTime > 0.1")
        ed = self.open_editor()
        ed.fill(tid("f-volume"), "0.25")
        self.assertEqual(stage.evaluate("__viz.audio.voices[0].el.volume"), 1)   # not saved yet
        self.save_ok(ed)
        self.wait(stage, "Math.abs(__viz.audio.voices[0].el.volume - 0.25) < 0.001", 5000)
        self.assert_clean(stage)

    def test_save_does_not_touch_playing_media(self):
        stage = self.open_stage([audio_play("beep.wav", loop=True, id="a1"), level(10)])
        self.right(stage)
        self.wait(stage, "__viz.audio.voices.length === 1")
        ed = self.open_editor()
        ed.fill(tid("title"), "Cambiato")
        self.save_ok(ed)
        self.wait(stage, "__viz.seq.title === 'Cambiato'", 5000)
        self.assertEqual(self.media_counts(stage)["voices"], 1)
        self.assertEqual(self.cursor(stage), 1)

    def test_save_while_cursor_beyond_new_end_and_image_state(self):
        stage = self.open_stage([image_show("altra.png"), level(10), level(20)])
        self.right(stage, 1)
        self.wait_image(stage, "altra.png")
        ed = self.open_editor()
        ed.click(tid("btn-del"))                       # delete the image cue (selected row 0)
        self.save_ok(ed)
        self.wait(stage, "__viz.seq.events.length === 2", 5000)
        self.assertEqual(self.cursor(stage), 1)
        self.wait_image_gone(stage)
        self.assertIsNone(self.state(stage)["image"])


if __name__ == "__main__":
    unittest.main()
