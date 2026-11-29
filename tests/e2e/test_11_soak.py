"""M (part 3). Soak: ~60 s of the operator walking a mixed show forward and backward."""
import time
import unittest

from .helpers import (E2EBase, level, power, chaos, audio_play, audio_stop, video_play, video_stop,
                      image_show, image_hide)

SOAK_SECONDS = 60
STEP_MS = 300
MB = 1024 * 1024


def soak_show():
    return [
        level(80, id="s01"),
        chaos(True, id="s02"),
        audio_play("esempio-mp3.mp3", id="s03"),
        audio_play("beep.wav", loop=True, id="s04"),
        image_show("esempio-png.png", id="s05"),
        video_play(id="s06"),
        video_stop(id="s07"),
        image_show("altra.png", id="s08"),
        audio_stop(id="s09"),
        level(100, id="s10"),
        power(False, id="s11"),
        power(True, id="s12"),
        audio_play("beep.wav", mode="replace", id="s13"),
        chaos(False, id="s14"),
        image_hide(id="s15"),
    ]


class TestSoak(E2EBase):
    def gc(self, cdp):
        for _ in range(2):
            cdp.send("HeapProfiler.collectGarbage")

    def metrics(self, p, cdp):
        self.gc(cdp)
        return p.evaluate("""() => ({heap: performance.memory.usedJSHeapSize,
                                    nodes: document.getElementsByTagName('*').length,
                                    audioEls: document.querySelectorAll('audio').length,
                                    videoEls: document.querySelectorAll('video').length,
                                    voices: __viz.audio.voices.length})""")

    def test_soak_mixed_show(self):
        evs = soak_show()
        n = len(evs)
        p = self.open_stage(evs)
        cdp = self.ctx.new_cdp_session(p)
        cdp.send("HeapProfiler.enable")
        p.wait_for_timeout(1500)
        first = self.metrics(p, cdp)                      # very first sample (page just loaded)

        direction = 1
        steps = 0
        max_voices = max_videos = max_audio_els = 0
        warm = None
        warm_done_at = None

        def step():
            nonlocal direction, steps
            cur = self.cursor(p)
            if cur >= n:
                direction = -1
            elif cur <= 0:
                direction = 1
            self.press(p, "ArrowRight" if direction > 0 else "ArrowLeft")
            steps += 1

        # warm-up: one full forward + backward pass (lazy initialisation: echarts caches, decoders ...)
        for _ in range(2 * n):
            step()
            p.wait_for_timeout(STEP_MS)
        self.assertEqual(self.cursor(p), 0)
        warm = self.metrics(p, cdp)                       # start of the measured soak
        p.evaluate("__viz.fps.reset()")

        t0 = time.time()
        while time.time() - t0 < SOAK_SECONDS:
            step()
            p.wait_for_timeout(STEP_MS)
            c = self.media_counts(p)
            max_voices = max(max_voices, c["voices"])
            max_videos = max(max_videos, c["video"])
            max_audio_els = max(max_audio_els, c["audio"])
            self.assertLessEqual(c["video"], 1)
            self.assertLessEqual(c["voices"], 8)
        elapsed = time.time() - t0

        # settle: walk back to the start, everything released
        while self.cursor(p) > 0:
            self.left(p)
            p.wait_for_timeout(STEP_MS)
        p.wait_for_timeout(1500)
        end = self.metrics(p, cdp)
        fps = p.evaluate("({fps: __viz.fps.fps, min: __viz.fps.min})")
        errors = self.errors(p)

        growth_warm = (end["heap"] - warm["heap"]) / MB
        growth_first = (end["heap"] - first["heap"]) / MB
        node_growth_warm = end["nodes"] - warm["nodes"]
        node_growth_first = end["nodes"] - first["nodes"]
        print("\n[SOAK] %.0f s, %d key steps every %d ms, show of %d cues" % (elapsed, steps, STEP_MS, n), flush=True)
        print("[SOAK] heap  first=%.1f MB  warm(start)=%.1f MB  end=%.1f MB  growth vs start=%+.1f MB "
              "(vs first sample %+.1f MB)" % (first["heap"] / MB, warm["heap"] / MB, end["heap"] / MB,
                                              growth_warm, growth_first), flush=True)
        print("[SOAK] DOM nodes first=%d warm=%d end=%d  growth vs start=%+d (vs first %+d)"
              % (first["nodes"], warm["nodes"], end["nodes"], node_growth_warm, node_growth_first), flush=True)
        print("[SOAK] max voices=%d  max <video>=%d  max <audio> in DOM=%d  final voices=%d video=%d"
              % (max_voices, max_videos, max_audio_els, end["voices"], end["videoEls"]), flush=True)
        print("[SOAK] fps now=%.1f min=%.1f  errors=%d %s" % (fps["fps"], fps["min"], len(errors),
                                                          [e["msg"] for e in errors][:5]), flush=True)

        self.assertEqual(self.pageerrors, [], "uncaught errors during soak")
        self.assertEqual(errors, [], "errors logged by the stage during soak")
        self.assertLessEqual(max_videos, 1)
        self.assertLessEqual(max_voices, 8)
        self.assertEqual(end["voices"], 0)
        self.assertEqual(end["videoEls"], 0)
        self.assertLess(growth_warm, 50, "JS heap growth %.1f MB" % growth_warm)
        self.assertLess(growth_first, 50, "JS heap growth vs first sample %.1f MB" % growth_first)
        self.assertLess(node_growth_warm, 500)
        self.assertLess(node_growth_first, 500)
        self.assertGreaterEqual(fps["min"], 25, "fps.min during soak")


if __name__ == "__main__":
    unittest.main()
