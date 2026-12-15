import json
import os
import tempfile
import unittest

from app import create_app


def ev(**kw):
    return kw


class ApiTestCase(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.dir = self._tmp.name
        self.media = os.path.join(self.dir, "media")
        os.makedirs(self.media)
        self.show_file = os.path.join(self.dir, "show.json")
        self.app = create_app(show_file=self.show_file, media_dir=self.media)
        self.client = self.app.test_client()

    def put_media(self, name, data=b"0123456789abcdef"):
        with open(os.path.join(self.media, name), "wb") as f:
            f.write(data)

    def put(self, body):
        if isinstance(body, (dict, list)):
            body = json.dumps(body)
        return self.client.put("/api/show", data=body, content_type="application/json")

    def show(self, *events, **top):
        d = {"version": 1, "title": "T", "events": list(events)}
        d.update(top)
        return d


class TestRoutes(ApiTestCase):
    def test_pages(self):
        for path in ("/", "/regia", "/editor"):
            with self.subTest(path=path):
                self.assertEqual(self.client.get(path).status_code, 200)


class TestMedia(ApiTestCase):
    def test_serve_and_range(self):
        self.put_media("a.mp3")
        with self.client.get("/media/a.mp3") as r:
            self.assertEqual(r.status_code, 200)
            self.assertEqual(r.data, b"0123456789abcdef")
        with self.client.get("/media/a.mp3", headers={"Range": "bytes=0-9"}) as r:
            self.assertEqual(r.status_code, 206)
            self.assertEqual(len(r.data), 10)
            self.assertEqual(r.headers["Content-Range"], "bytes 0-9/16")

    def test_404(self):
        self.put_media(".hidden.mp3")
        os.makedirs(os.path.join(self.media, "sub"))
        with open(os.path.join(self.media, "sub", "x.mp3"), "wb") as f:
            f.write(b"x")
        for url in ("/media/missing.mp3", "/media/.hidden.mp3", "/media/../app.py",
                    "/media/%2e%2e/app.py", "/media/sub/x.mp3", "/media/sub",
                    "/media/sub%5Cx.mp3", "/media/..%5Capp.py"):
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url).status_code, 404)

    def test_listing(self):
        self.put_media("b.wav", b"12345")
        self.put_media("a.mkv", b"12")
        self.put_media("c.PNG", b"123")
        self.put_media("d.txt")
        self.put_media(".h.mp3")
        os.makedirs(os.path.join(self.media, "dir.mp3"))
        r = self.client.get("/api/media")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.get_json()["files"], [
            {"name": "a.mkv", "kind": "video", "size": 2},
            {"name": "b.wav", "kind": "audio", "size": 5},
            {"name": "c.PNG", "kind": "image", "size": 3},
        ])

    def test_listing_missing_dir(self):
        app = create_app(show_file=self.show_file, media_dir=os.path.join(self.dir, "nope"))
        self.assertEqual(app.test_client().get("/api/media").get_json(), {"files": []})


class TestGetShow(ApiTestCase):
    def test_missing_file(self):
        r = self.client.get("/api/show")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.get_json(), {"version": 1, "title": "", "events": []})

    def test_corrupt_file(self):
        with open(self.show_file, "w") as f:
            f.write("{not json")
        r = self.client.get("/api/show")
        self.assertEqual(r.status_code, 500)
        self.assertIn("error", r.get_json())


class TestPutValid(ApiTestCase):
    def test_roundtrip_and_backup(self):
        self.put_media("a.mp3")
        show = self.show(
            ev(id="c1", type="level", value=80, label="È così"),
            ev(id="c2", type="audio_play", file="a.mp3", mode="replace", volume=0.5, loop=True),
        )
        r = self.put(show)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.get_json(), {"ok": True, "warnings": []})
        self.assertEqual(self.client.get("/api/show").get_json(), show)
        self.assertFalse(os.path.exists(self.show_file + ".bak"))
        self.assertFalse(os.path.exists(self.show_file + ".tmp"))
        with open(self.show_file, encoding="utf-8") as f:
            self.assertIn("È così", f.read())  # ensure_ascii=False

        show2 = self.show(ev(id="c9", type="audio_stop"))
        self.assertEqual(self.put(show2).status_code, 200)
        with open(self.show_file + ".bak", encoding="utf-8") as f:
            self.assertEqual(json.load(f), show)
        self.assertEqual(self.client.get("/api/show").get_json(), show2)

    def test_normalize_missing_title(self):
        r = self.put({"events": []})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(self.client.get("/api/show").get_json(),
                         {"version": 1, "title": "", "events": []})

    def test_all_types_valid(self):
        r = self.put(self.show(
            ev(id="1", type="level", value=1), ev(id="2", type="power", on=False),
            ev(id="3", type="chaos", on=True), ev(id="4", type="audio_play", file="a.ogg"),
            ev(id="5", type="audio_stop"), ev(id="6", type="video_play", file="v.webm", volume=0),
            ev(id="7", type="video_stop"), ev(id="8", type="image_show", file="i.jpeg"),
            ev(id="9", type="image_hide")))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(len(r.get_json()["warnings"]), 3)

    def test_missing_media_warning(self):
        r = self.put(self.show(ev(id="x", type="level", value=5),
                               ev(id="c_a6", type="video_play", file="gone.mkv")))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.get_json()["warnings"], ["evento 2 (c_a6): file non trovato: gone.mkv"])


class TestPutInvalid(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.original = self.show(ev(id="keep", type="audio_stop"))
        self.assertEqual(self.put(self.original).status_code, 200)

    def assert_untouched(self):
        self.assertEqual(self.client.get("/api/show").get_json(), self.original)

    def assert_event_error(self, event, index=0):
        r = self.put(self.show(event))
        self.assertEqual(r.status_code, 400, event)
        errs = r.get_json()["errors"]
        self.assertEqual(errs[0]["index"], index)
        self.assertEqual(errs[0]["id"], event.get("id"))
        self.assertTrue(errs[0]["errors"])
        self.assert_untouched()

    def test_not_json(self):
        r = self.put("this is not json")
        self.assertEqual(r.status_code, 400)
        self.assertIn("errors", r.get_json())
        self.assert_untouched()

    def test_array_body(self):
        self.assertEqual(self.put([1, 2]).status_code, 400)
        self.assert_untouched()

    def test_events_not_list(self):
        for bad in ({"events": {}}, {"events": "x"}, {"title": "t"}):
            with self.subTest(bad=bad):
                r = self.put(bad)
                self.assertEqual(r.status_code, 400)
                self.assertEqual(r.get_json()["errors"][-1]["index"], -1)
        self.assert_untouched()

    def test_top_level_fields(self):
        self.assertEqual(self.put({"version": 2, "events": []}).status_code, 400)
        self.assertEqual(self.put({"title": 5, "events": []}).status_code, 400)
        self.assert_untouched()

    def test_unknown_type_and_missing_id(self):
        self.assert_event_error(ev(id="a", type="boom"))
        self.assert_event_error(ev(type="audio_stop"))
        self.assertEqual(self.put(self.show("not an object")).status_code, 400)

    def test_duplicate_id(self):
        r = self.put(self.show(ev(id="d", type="audio_stop"), ev(id="d", type="video_stop")))
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.get_json()["errors"], [{"index": 1, "id": "d", "errors": ["id duplicato"]}])
        self.assert_untouched()

    def test_level_values(self):
        for v in (0, 101, 50.5, "50", None, True):
            with self.subTest(v=v):
                self.assert_event_error(ev(id="l", type="level", value=v))

    def test_on_not_bool(self):
        for t in ("power", "chaos"):
            self.assert_event_error(ev(id="p", type=t, on="true"))

    def test_audio_fields(self):
        self.assert_event_error(ev(id="a", type="audio_play", file="a.mp3", mode="x"))
        self.assert_event_error(ev(id="a", type="audio_play", file="a.mp3", loop="yes"))

    def test_volume(self):
        for t, f in (("audio_play", "a.mp3"), ("video_play", "v.mp4")):
            for v in (1.5, -0.1, "1"):
                with self.subTest(t=t, v=v):
                    self.assert_event_error(ev(id="v", type=t, file=f, volume=v))

    def test_file_rules(self):
        self.assert_event_error(ev(id="f", type="audio_play", file="a/b.mp3"))
        self.assert_event_error(ev(id="f", type="audio_play", file="a\\b.mp3"))
        self.assert_event_error(ev(id="f", type="audio_play", file=".x.mp3"))
        self.assert_event_error(ev(id="f", type="audio_play"))
        self.assert_event_error(ev(id="f", type="image_show", file="a.mp3"))
        self.assert_event_error(ev(id="f", type="video_play", file="a.png"))

    def test_bar_values(self):
        for kw in (dict(bar=0, value=5), dict(bar=8, value=5), dict(bar=1.5, value=5),
                   dict(bar=1, value=-1), dict(bar=1, value=101), dict(bar=1, value=50.5),
                   dict(bar=1, value="5"), dict(bar=1), dict(value=5), dict(bar=True, value=5)):
            with self.subTest(kw=kw):
                self.assert_event_error(ev(id="b", type="bar", **kw))

    def test_bar_valid(self):
        for b, v in ((1, 0), (7, 100), (4, 50)):
            with self.subTest(b=b, v=v):
                self.assertEqual(self.put(self.show(ev(id="b", type="bar", bar=b, value=v))).status_code, 200)

    def test_bar_release(self):
        for b in (-1, 8, 2.5, "1", None):
            with self.subTest(b=b):
                self.assert_event_error(ev(id="r", type="bar_release", bar=b))
        self.assert_event_error(ev(id="r", type="bar_release"))
        for b in (0, 1, 7):
            with self.subTest(b=b):
                self.assertEqual(self.put(self.show(ev(id="r", type="bar_release", bar=b))).status_code, 200)

    def test_audio_mouth(self):
        for v in ("no", 0, 1, None, "true"):
            with self.subTest(v=v):
                self.assert_event_error(ev(id="a", type="audio_play", file="a.mp3", mouth=v))
        for v in (True, False):
            with self.subTest(v=v):
                self.assertEqual(self.put(self.show(ev(id="a", type="audio_play", file="a.mp3", mouth=v))).status_code, 200)

    def test_with_prev_groups(self):
        ok = self.put(self.show(ev(id="a", type="level", value=50),
                                ev(id="b", type="audio_stop", with_prev=True)))
        self.assertEqual(ok.status_code, 200)
        first = self.put(self.show(ev(id="a", type="level", value=50, with_prev=True)))
        self.assertEqual(first.status_code, 400)
        self.assertIn("primo evento", " ".join(first.get_json()["errors"][0]["errors"]))
        for v in ("yes", 1, None):
            with self.subTest(v=v):
                r = self.put(self.show(ev(id="a", type="level", value=50),
                                       ev(id="b", type="audio_stop", with_prev=v)))
                self.assertEqual(r.status_code, 400)

    def test_amazonia_disconnect_video_muted(self):
        ok = self.put(self.show(ev(id="a", type="amazonia", on=True), ev(id="b", type="amazonia", on=False),
                                ev(id="d", type="disconnect"),
                                ev(id="v", type="video_play", file="v.mkv", muted=True)))
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(self.put(self.original).status_code, 200)     # back to the baseline
        for v in ("on", 1, None):
            with self.subTest(on=v):
                self.assert_event_error(ev(id="a", type="amazonia", on=v))
            with self.subTest(muted=v):
                self.assert_event_error(ev(id="v", type="video_play", file="v.mkv", muted=v))
        self.assert_event_error(ev(id="a", type="amazonia"))
        for v in ("stay", 1, True, None):
            with self.subTest(end=v):
                self.assert_event_error(ev(id="v", type="video_play", file="v.mkv", end=v))
        for v in ("close", "hold"):
            self.assertEqual(self.put(self.show(ev(id="v", type="video_play", file="v.mkv", end=v))).status_code, 200)

    def test_power_on_level(self):
        ok = self.put(self.show(ev(id="p", type="power", on=True, level=55), ev(id="q", type="power", on=True)))
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(self.put(self.original).status_code, 200)     # back to the baseline
        for v in (0, 101, 2.5, "50", None, True):
            with self.subTest(level=v):
                self.assert_event_error(ev(id="p", type="power", on=True, level=v))

    def test_intermission(self):
        self.put_media("a.png")
        r = self.put(self.show(ev(id="i", type="intermission", file="a.png", minutes=12.5),
                               ev(id="j", type="intermission", file="manca.png")))
        self.assertEqual(r.status_code, 200)
        w = r.get_json()["warnings"]
        self.assertEqual(len(w), 1)
        self.assertIn("manca.png", w[0])
        # audio of the INTERVALLO: valid, and a missing one is a warning too
        r = self.put(self.show(ev(id="i", type="intermission", file="a.png", audio="manca.mp3",
                                  audio_volume=0.5, audio_before=60)))
        self.assertEqual(r.status_code, 200)
        self.assertEqual(len(r.get_json()["warnings"]), 1)
        self.assertIn("manca.mp3", r.get_json()["warnings"][0])
        self.assertEqual(self.put(self.original).status_code, 200)     # back to the baseline
        bad = [
            (ev(id="i", type="intermission"), "file mancante"),
            (ev(id="i", type="intermission", file="a.mp3"), "file: estensione non valida per image"),
            (ev(id="i", type="intermission", file="a.png", minutes=0), "minutes deve essere un numero di minuti 0.1..180"),
            (ev(id="i", type="intermission", file="a.png", minutes=181), "minutes deve essere un numero di minuti 0.1..180"),
            (ev(id="i", type="intermission", file="a.png", minutes="10"), "minutes deve essere un numero di minuti 0.1..180"),
            (ev(id="i", type="intermission", file="a.png", minutes=True), "minutes deve essere un numero di minuti 0.1..180"),
            (ev(id="i", type="intermission", file="a.png", audio="a.png"), "audio: estensione non valida per audio"),
            (ev(id="i", type="intermission", file="a.png", audio="x/a.mp3"), "audio: solo nome, senza percorso"),
            (ev(id="i", type="intermission", file="a.png", audio=""), "audio: nome mancante"),
            (ev(id="i", type="intermission", file="a.png", audio_volume=2), "audio_volume deve essere 0..1"),
            (ev(id="i", type="intermission", file="a.png", audio_before=-5),
             "audio_before deve essere un numero di secondi 0..10800"),
        ]
        for e, msg in bad:
            with self.subTest(ev=e):
                r = self.put(self.show(e))
                self.assertEqual(r.status_code, 400)
                self.assertEqual(r.get_json()["errors"][0]["errors"], [msg])

    def test_audio_volume_glitch(self):
        self.put_media("a.mp3")
        r = self.put(self.show(ev(id="v", type="audio_volume", volume=0.4, file="a.mp3"),
                               ev(id="w", type="audio_volume", volume=0),
                               ev(id="x", type="audio_volume", volume=1, file="manca.mp3"),
                               ev(id="g", type="glitch"), ev(id="h", type="glitch", duration=0.2),
                               ev(id="s", type="glitch", strength="soft"), ev(id="t", type="glitch", strength="strong")))
        self.assertEqual(r.status_code, 200)
        w = r.get_json()["warnings"]
        self.assertEqual(len(w), 1)
        self.assertIn("manca.mp3", w[0])
        self.assertEqual(self.put(self.original).status_code, 200)     # back to the baseline
        bad = [
            (ev(id="v", type="audio_volume"), "volume deve essere 0..1"),
            (ev(id="v", type="audio_volume", volume=1.2), "volume deve essere 0..1"),
            (ev(id="v", type="audio_volume", volume="0.3"), "volume deve essere 0..1"),
            (ev(id="v", type="audio_volume", volume=True), "volume deve essere 0..1"),
            (ev(id="v", type="audio_volume", volume=0.3, file="a.png"), "file: estensione non valida per audio"),
            (ev(id="v", type="audio_volume", volume=0.3, file="x/a.mp3"), "file: solo nome, senza percorso"),
            (ev(id="v", type="audio_volume", volume=0.3, file=""), "file: nome mancante"),
            (ev(id="g", type="glitch", duration=0.1), "duration deve essere un numero di secondi 0.2..10"),
            (ev(id="g", type="glitch", duration=11), "duration deve essere un numero di secondi 0.2..10"),
            (ev(id="g", type="glitch", duration="2"), "duration deve essere un numero di secondi 0.2..10"),
            (ev(id="g", type="glitch", strength="debole"), "strength deve essere soft o strong"),
            (ev(id="g", type="glitch", strength=True), "strength deve essere soft o strong"),
        ]
        for e, msg in bad:
            with self.subTest(ev=e):
                r = self.put(self.show(e))
                self.assertEqual(r.status_code, 400)
                self.assertEqual(r.get_json()["errors"][0]["errors"], [msg])

    def test_slideshow_fade_black_outage(self):
        self.put_media("a.png")
        r = self.put(self.show(ev(id="s", type="slideshow", files=["a.png", "manca.jpg"], interval=2.5),
                               ev(id="t", type="slideshow_stop"),
                               ev(id="b", type="fade_black"), ev(id="c", type="fade_black", duration=0),
                               ev(id="o", type="outage"), ev(id="p", type="outage", level=40)))
        self.assertEqual(r.status_code, 200)
        w = r.get_json()["warnings"]
        self.assertEqual(len(w), 1)
        self.assertIn("manca.jpg", w[0])
        self.assertEqual(self.put(self.original).status_code, 200)     # back to the baseline
        bad = [
            (ev(id="s", type="slideshow"), "files: scegliere almeno un'immagine"),
            (ev(id="s", type="slideshow", files=[]), "files: scegliere almeno un'immagine"),
            (ev(id="s", type="slideshow", files=["a.mp3"]), "files[1]: estensione non valida per image"),
            (ev(id="s", type="slideshow", files=["a.png", "x\\b.png"]), "files[2]: solo nome, senza percorso"),
            (ev(id="s", type="slideshow", files=["a.png", ""]), "files[2]: nome mancante"),
            (ev(id="s", type="slideshow", files=["a.png"], interval=0.2), "interval deve essere un numero di secondi 0.5..3600"),
            (ev(id="s", type="slideshow", files=["a.png"], interval="5"), "interval deve essere un numero di secondi 0.5..3600"),
            (ev(id="b", type="fade_black", duration=61), "duration deve essere un numero di secondi 0..60"),
            (ev(id="b", type="fade_black", duration=True), "duration deve essere un numero di secondi 0..60"),
        ]
        for e, msg in bad:
            with self.subTest(ev=e):
                r = self.put(self.show(e))
                self.assertEqual(r.status_code, 400)
                self.assertEqual(r.get_json()["errors"][0]["errors"], [msg])

    def test_error_index_on_later_event(self):
        r = self.put(self.show(ev(id="ok", type="audio_stop"), ev(id="bad", type="level", value=0)))
        self.assertEqual(r.get_json()["errors"][0]["index"], 1)
        self.assertEqual(r.get_json()["errors"][0]["id"], "bad")

    def test_oversized_body(self):
        big = self.show(ev(id="big", type="audio_stop", notes="x" * (1024 * 1024 + 10)))
        r = self.put(big)
        self.assertIn(r.status_code, (400, 413))
        self.assert_untouched()


if __name__ == "__main__":
    unittest.main()
