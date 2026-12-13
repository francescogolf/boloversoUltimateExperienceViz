"""Shared infrastructure for the end-to-end suite (Flask server + Playwright Chrome).

Every test class derives from :class:`E2EBase`: it starts ``python app.py`` on a free
port with a private show file and a private media directory, launches Chrome once, and
gives every test a fresh browser context (so BroadcastChannel traffic never leaks
between tests).  Stage / regia / editor pages of ONE test must all be opened with
``self.ctx.new_page()`` -- BroadcastChannel only works inside the same context.
"""
import atexit
import itertools
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
REAL_MEDIA = ROOT / "media"
CHROME_ARGS = ["--autoplay-policy=no-user-gesture-required",
               # same anti-throttling flags as avvia-show.bat: a background stage must keep its frame rate
               "--disable-background-timer-throttling", "--disable-renderer-backgrounding",
               "--disable-backgrounding-occluded-windows"]

# --------------------------------------------------------------------------- media
_MEDIA_DIR = None
REAL_FILES = ["esempio-wav.wav", "esempio-mp3.mp3", "esempio-mkv.mkv", "esempio-png.png"]


def _link_or_copy(src, dst):
    try:
        os.link(src, dst)           # instant, no extra disk
    except OSError:
        shutil.copy(src, dst)


def get_media_dir():
    """One temp media dir for the whole run (hard links to the real files + extras)."""
    global _MEDIA_DIR
    if _MEDIA_DIR:
        return _MEDIA_DIR
    d = tempfile.mkdtemp(prefix="viz-e2e-media-")
    found = {}
    for name in REAL_FILES:
        src = REAL_MEDIA / name
        if not src.exists():
            # the show folder changes over time: any file of the same type will do
            ext = os.path.splitext(name)[1].lower()
            alts = sorted(f for f in REAL_MEDIA.iterdir() if f.suffix.lower() == ext)
            if not alts:
                raise unittest.SkipTest("media/%s mancante (nessun %s in media/): impossibile eseguire gli e2e"
                                        % (name, ext))
            src = alts[0]
        found[name] = src
        _link_or_copy(str(src), os.path.join(d, name))
    shutil.copy(found["esempio-png.png"], os.path.join(d, "altra.png"))
    shutil.copy(found["esempio-png.png"], os.path.join(d, "terza.png"))
    shutil.copy(found["esempio-wav.wav"], os.path.join(d, "beep.wav"))
    garbage = (b"this is definitely not a media file \x00\x01\x02" * 50)
    for name in ("rotto.mp3", "rotto.png", "rotto.mkv", "rotto.wav"):
        with open(os.path.join(d, name), "wb") as f:
            f.write(garbage)
    _MEDIA_DIR = d
    atexit.register(shutil.rmtree, d, True)
    return d


# --------------------------------------------------------------------------- show events
_ids = itertools.count(1)


def _id(prefix="e"):
    return "%s%d" % (prefix, next(_ids))


def level(v, id=None, **kw):
    return dict(id=id or _id("lv"), type="level", value=v, **kw)


def power(on, id=None, **kw):
    return dict(id=id or _id("pw"), type="power", on=on, **kw)


def chaos(on, id=None, **kw):
    return dict(id=id or _id("ch"), type="chaos", on=on, **kw)


def audio_play(file="esempio-mp3.mp3", mode="overlay", volume=1, loop=False, id=None, **kw):
    return dict(id=id or _id("ap"), type="audio_play", file=file, mode=mode, volume=volume, loop=loop, **kw)


def audio_stop(id=None, **kw):
    return dict(id=id or _id("as"), type="audio_stop", **kw)


def video_play(file="esempio-mkv.mkv", volume=1, id=None, **kw):
    return dict(id=id or _id("vp"), type="video_play", file=file, volume=volume, **kw)


def video_stop(id=None, **kw):
    return dict(id=id or _id("vs"), type="video_stop", **kw)


def image_show(file="esempio-png.png", id=None, **kw):
    return dict(id=id or _id("is"), type="image_show", file=file, **kw)


def amazonia(on, id=None, **kw):
    return dict(id=id or _id("am"), type="amazonia", on=on, **kw)


def bagai(on, id=None, **kw):
    return dict(id=id or _id("bg"), type="bagai", on=on, **kw)


def disconnect(id=None, **kw):
    return dict(id=id or _id("dc"), type="disconnect", **kw)


def image_hide(id=None, **kw):
    return dict(id=id or _id("ih"), type="image_hide", **kw)


def slideshow(files, interval=None, id=None, **kw):
    ev = dict(id=id or _id("ss"), type="slideshow", files=list(files), **kw)
    if interval is not None:
        ev["interval"] = interval
    return ev


def slideshow_stop(id=None, **kw):
    return dict(id=id or _id("sx"), type="slideshow_stop", **kw)


def fade_black(duration=None, id=None, **kw):
    ev = dict(id=id or _id("fb"), type="fade_black", **kw)
    if duration is not None:
        ev["duration"] = duration
    return ev


def outage(id=None, **kw):
    return dict(id=id or _id("ou"), type="outage", **kw)


def intermission(file="esempio-png.png", minutes=None, id=None, **kw):
    ev = dict(id=id or _id("iv"), type="intermission", file=file, **kw)
    if minutes is not None:
        ev["minutes"] = minutes
    return ev


DEFAULT_STATE = {"level": 50, "power": True, "chaos": False, "amazonia": False, "bagai": False, "image": None,
                 "slideshow": None, "black": False, "intermission": None, "bars": [None] * 7}
_CLEARS_IMAGE = ("level", "power", "chaos", "amazonia", "bagai", "disconnect", "video_play", "image_hide",
                 "bar", "bar_release", "slideshow_stop", "outage", "intermission")
_CLEARS_SLIDES = _CLEARS_IMAGE + ("image_show", "slideshow")


def ref_state(events, cursor):
    """Independent reference model of GENIE/05-show.md section 2 (persistent state)."""
    s = dict(DEFAULT_STATE, bars=list(DEFAULT_STATE["bars"]))
    for ev in events[:cursor]:
        t = ev["type"]
        prev = dict(s)
        if t in _CLEARS_IMAGE or t == "slideshow":
            s["image"] = None
        if t in _CLEARS_SLIDES:
            s["slideshow"] = None
            s["black"] = False
            s["intermission"] = None
        if t == "level":
            s["level"] = ev["value"]
        elif t == "power":
            if ev["on"]:
                if isinstance(ev.get("level"), int):
                    s["level"] = ev["level"]
                elif not prev["power"]:
                    s["level"] = 30
                s["power"] = True
            else:
                s["power"] = False
        elif t == "chaos":
            if ev["on"]:
                s["chaos"] = True
                s["amazonia"] = False
            else:
                if prev["chaos"]:
                    s["level"] = 30
                s["chaos"] = False
        elif t == "amazonia":
            s["amazonia"] = ev["on"]
            if ev["on"]:
                s["chaos"] = False
        elif t == "disconnect":
            s["power"] = False
        elif t == "outage":
            s["power"] = False
        elif t == "slideshow":
            s["slideshow"] = {"id": ev["id"], "files": list(ev["files"]),
                              "interval": min(3600, max(0.5, ev.get("interval", 5)))}
        elif t == "fade_black":
            s["black"] = True
        elif t == "intermission":
            s["intermission"] = {"id": ev["id"], "file": ev["file"],
                                 "minutes": min(180, max(0.1, ev.get("minutes", 10)))}
        elif t == "image_show":
            s["image"] = ev["file"]
        elif t == "bar":
            s["bars"] = list(s["bars"]); s["bars"][ev["bar"] - 1] = ev["value"]
        elif t == "bar_release":
            s["bars"] = [None] * 7 if ev["bar"] == 0 else list(s["bars"])
            if ev["bar"]:
                s["bars"][ev["bar"] - 1] = None
    return s


# --------------------------------------------------------------------------- server
def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def wait_http(url, timeout=30):
    end = time.time() + timeout
    last = None
    while time.time() < end:
        try:
            with urllib.request.urlopen(url, timeout=2) as r:
                return r.status
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(0.2)
    raise RuntimeError("server non raggiungibile: %s (%s)" % (url, last))


def http_json(url, method="GET", body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method,
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.status, json.loads(r.read().decode() or "null")
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read().decode() or "null")
        finally:
            e.close()


class E2EBase(unittest.TestCase):
    """Server (per class) + Chrome (per class) + fresh context (per test)."""

    chrome_args = CHROME_ARGS     # subclasses may override (e.g. without the autoplay flag)

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp(prefix="viz-e2e-")
        cls.addClassCleanup(shutil.rmtree, cls.tmp, True)
        cls.show_file = os.path.join(cls.tmp, "show.json")
        cls.port = free_port()
        cls.base = "http://127.0.0.1:%d" % cls.port
        env = dict(os.environ, PORT=str(cls.port), HOST="127.0.0.1",
                   VIZ_SHOW_FILE=cls.show_file, VIZ_MEDIA_DIR=get_media_dir(),
                   PYTHONUNBUFFERED="1")
        cls.server_log_path = os.path.join(cls.tmp, "server.log")
        cls._log = open(cls.server_log_path, "wb")
        cls.addClassCleanup(cls._log.close)
        cls.server = subprocess.Popen([sys.executable, "app.py"], cwd=str(ROOT), env=env,
                                      stdout=cls._log, stderr=subprocess.STDOUT)
        cls.addClassCleanup(cls._stop_server)
        wait_http(cls.base + "/api/show")
        cls.pw = sync_playwright().start()
        cls.addClassCleanup(cls.pw.stop)
        cls.browser = cls.pw.chromium.launch(channel="chrome", headless=True, args=cls.chrome_args)
        cls.addClassCleanup(cls.browser.close)

    @classmethod
    def _stop_server(cls):
        p = cls.server
        if p.poll() is None:
            p.terminate()
            try:
                p.wait(timeout=10)
            except subprocess.TimeoutExpired:
                p.kill()

    def setUp(self):
        self.ctx = self.browser.new_context(viewport={"width": 1280, "height": 720})
        self.addCleanup(self.ctx.close)
        self.pageerrors = []
        self.write_show([])

    # ---- show file --------------------------------------------------------
    def write_show(self, events, title="Test"):
        tmp = self.show_file + ".w"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump({"version": 1, "title": title, "events": events}, f)
        os.replace(tmp, self.show_file)

    def read_show(self):
        with open(self.show_file, encoding="utf-8") as f:
            return json.load(f)

    # ---- pages ------------------------------------------------------------
    def new_page(self):
        page = self.ctx.new_page()
        page.on("pageerror", lambda e: self.pageerrors.append(str(e)))
        return page

    def open_stage(self, events=None, title="Test", wait_ready=True):
        if events is not None:
            self.write_show(events, title)
        page = self.new_page()
        page.goto(self.base + "/")
        if wait_ready:
            # the stage watchdog reloads the page if the modules did not start
            page.wait_for_function("() => typeof window.__viz !== 'undefined'", timeout=15000)
            page.evaluate("__viz.ready")
        return page

    def open_regia(self, wait_connected=True):
        page = self.new_page()
        page.goto(self.base + "/regia")
        if wait_connected:
            page.wait_for_function("() => window.__regia && window.__regia.status !== null", timeout=8000)
        return page

    def open_editor(self):
        page = self.new_page()
        page.goto(self.base + "/editor")
        page.wait_for_function("() => document.querySelector('[data-testid=add-type]').options.length > 0")
        page.wait_for_function("() => typeof window.__editor !== 'undefined'")
        page.wait_for_timeout(300)      # let load() (show + media fetch) settle
        return page

    # ---- keys / state -----------------------------------------------------
    def press(self, page, key, n=1):
        for _ in range(n):
            page.keyboard.press(key)

    def right(self, page, n=1):
        self.press(page, "ArrowRight", n)

    def left(self, page, n=1):
        self.press(page, "ArrowLeft", n)

    def cursor(self, page):
        return page.evaluate("__viz.seq.cursor")

    def state(self, page):
        return page.evaluate("({...__viz.seq.state})")

    def errors(self, page):
        return page.evaluate("__viz.errors.map(e => ({msg: e.msg, cueId: e.cueId}))")

    def wait(self, page, expr, timeout=8000):
        """Wait until the JS expression (evaluated in the page) is truthy."""
        page.wait_for_function("() => (%s)" % expr, timeout=timeout, polling=100)

    def waitf(self, page, fn_src, arg=None, timeout=8000):
        """Like wait() but with a JS function source taking one argument."""
        page.wait_for_function(fn_src, arg=arg, timeout=timeout, polling=100)

    def wait_video_playing(self, page, timeout=15000):
        self.wait(page, "__viz.video.el && __viz.video.el.readyState >= 2 && "
                        "!__viz.video.el.paused && __viz.video.el.currentTime > 0.3", timeout)

    def wait_image(self, page, file, timeout=10000):
        """Image `file` is current, visible and actually decoded in the DOM."""
        self.waitf(page, """(f) => {
            const i = document.querySelector('#image-layer img');
            return __viz.image.visible && __viz.image.current === f && i && i.complete &&
                   i.naturalWidth > 0 && i.src.endsWith(encodeURIComponent(f));
        }""", file, timeout)

    def wait_image_gone(self, page, timeout=3000):
        self.wait(page, "!__viz.image.visible && __viz.image.current === null", timeout)

    def assert_clean(self, page):
        self.assertEqual(self.errors(page), [], "__viz.errors non vuoto")
        self.assertEqual(self.pageerrors, [], "pageerror")

    def media_counts(self, page):
        return page.evaluate("({audio: document.querySelectorAll('audio').length,"
                             " video: document.querySelectorAll('video').length,"
                             " voices: __viz.audio.voices.length})")

    def assert_idle_media(self, page):
        self.wait(page, "__viz.audio.voices.length === 0 && __viz.video.el === null")
        self.assertEqual(page.evaluate("document.querySelectorAll('video').length"), 0)

    def engine(self, page):
        return page.evaluate("({level: __viz.engine.level, power: __viz.engine.power,"
                             " chaos: __viz.engine.chaos, peak: __viz.engine.peak,"
                             " tl: __viz.engine.targetLevel, tp: __viz.engine.targetPower,"
                             " tc: __viz.engine.targetChaos})")

    # ---- fps --------------------------------------------------------------
    def sample_fps(self, page, seconds=5.0):
        """Reset the meter, observe `seconds`, return {'fps','min'}.  (min ignores the
        first 2 s after reset by design of FpsMeter, so use seconds >= 4.)"""
        page.evaluate("__viz.fps.reset()")
        page.wait_for_timeout(int(seconds * 1000))
        return page.evaluate("({fps: __viz.fps.fps, min: __viz.fps.min})")


FPS_RESULTS = []        # (scenario, dict) collected for the final report


def report_fps(scenario, res):
    FPS_RESULTS.append((scenario, res))
    print("\n[FPS] %-45s avg=%.1f min=%.1f" % (scenario, res["fps"], res["min"]), flush=True)
