"""M (part 2). Frame-rate budget: __viz.fps.min must stay >= 25 in the heavy scenarios."""
import unittest

from .helpers import (E2EBase, report_fps, level, power, chaos, audio_play, video_play, video_stop,
                      image_show)

MIN_FPS = 25

GAP_PROBE = """() => {
    window.__gap = {max: 0, over100: 0, frames: 0};
    let last = performance.now();
    const f = (ts) => {
        const d = ts - last; last = ts;
        if (d > window.__gap.max) window.__gap.max = d;
        if (d > 100) window.__gap.over100++;
        window.__gap.frames++;
        requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
}"""


class FpsCase(E2EBase):
    def measure(self, p, scenario, seconds=4.5):
        p.evaluate("() => { window.__gap.max = 0; window.__gap.over100 = 0; window.__gap.frames = 0; }")
        res = self.sample_fps(p, seconds)
        res["gap"] = p.evaluate("__gap.max")
        res["slow"] = p.evaluate("__gap.over100")
        report_fps(scenario + "  [max frame gap %.0f ms, >100ms: %d]" % (res["gap"], res["slow"]), res)
        self.assertGreaterEqual(res["min"], MIN_FPS, "%s: fps.min=%.1f" % (scenario, res["min"]))
        self.assertGreaterEqual(res["fps"], MIN_FPS, "%s: fps=%.1f" % (scenario, res["fps"]))
        self.assertEqual(self.pageerrors, [])
        return res

    def stage(self, events):
        p = self.open_stage(events)
        p.evaluate(GAP_PROBE)
        p.wait_for_timeout(1000)
        return p


class TestFps(FpsCase):
    def test_idle(self):
        p = self.stage([level(80)])
        self.measure(p, "idle")

    def test_level_100_peak(self):
        p = self.stage([level(100)])
        self.right(p)
        self.wait(p, "__viz.engine.peak > 0.9", 8000)
        self.measure(p, "level 100 + peak")

    def test_chaos_on(self):
        p = self.stage([chaos(True)])
        self.right(p)
        p.wait_for_timeout(4000)                  # let the overlay effects spawn
        self.wait(p, "__viz.engine.chaos > 0.9", 8000)
        self.measure(p, "chaos ON (after 4 s)")

    def test_chaos_level_100(self):
        p = self.stage([level(100), chaos(True)])
        self.right(p, 2)
        p.wait_for_timeout(4000)
        self.measure(p, "chaos ON + level 100 + peak")

    def test_video_playing(self):
        p = self.stage([video_play()])
        self.right(p)
        self.wait_video_playing(p)
        self.wait(p, "__viz.renderPaused === true")
        res = self.measure(p, "video playing")
        self.assertIsNotNone(p.evaluate("__viz.video.el"))
        self.assertFalse(p.evaluate("__viz.video.el.paused"))

    def test_image_shown(self):
        p = self.stage([image_show()])
        self.right(p)
        self.wait_image(p, "esempio-png.png")
        self.measure(p, "image shown")

    def test_chaos_two_audios_video_started_then_stopped(self):
        p = self.stage([chaos(True), audio_play(id="a1"), audio_play("beep.wav", loop=True, id="a2"),
                        video_play(id="v1"), video_stop(id="s1")])
        self.right(p, 3)
        self.wait(p, "__viz.audio.voices.length === 2 && __viz.engine.chaos > 0.9", 10000)
        p.evaluate("__viz.fps.reset()")
        p.evaluate("() => { window.__gap.max = 0; window.__gap.over100 = 0; }")
        p.wait_for_timeout(2300)                  # fps.min starts counting after its 2 s grace
        self.right(p)                              # video starts: chaos + 2 audio + video
        self.wait_video_playing(p)
        p.wait_for_timeout(2500)
        self.right(p)                              # video stops: dashboard resumes under chaos
        self.wait(p, "__viz.video.el === null", 3000)
        p.wait_for_timeout(3500)
        res = p.evaluate("({fps: __viz.fps.fps, min: __viz.fps.min})")
        res["gap"] = p.evaluate("__gap.max")
        res["slow"] = p.evaluate("__gap.over100")
        report_fps("chaos + 2 audio + video start/stop  [max frame gap %.0f ms, >100ms: %d]"
                   % (res["gap"], res["slow"]), res)
        self.assertGreaterEqual(res["min"], MIN_FPS, "fps.min=%.1f" % res["min"])
        self.assertEqual(self.media_counts(p)["voices"], 2)
        self.assertEqual(self.pageerrors, [])
        self.assertEqual(self.errors(p), [])

    def test_resume_after_image_over_chaos(self):
        p = self.stage([chaos(True), image_show(), level(60)])
        self.right(p)
        p.wait_for_timeout(2000)
        p.evaluate("__viz.fps.reset()")
        p.wait_for_timeout(2300)
        self.right(p)
        self.wait_image(p, "esempio-png.png")
        p.wait_for_timeout(1500)
        self.right(p)                              # image removed -> render resumes
        p.wait_for_timeout(3500)
        res = p.evaluate("({fps: __viz.fps.fps, min: __viz.fps.min})")
        report_fps("image over chaos then resume", res)
        self.assertGreaterEqual(res["min"], MIN_FPS)


class TestFpsThrottled(FpsCase):
    BENCH = """() => { const t = performance.now(); let x = 0;
                for (let i = 0; i < 2e7; i++) x += i % 7; return performance.now() - t; }"""

    def throttle(self, p, rate):
        before = min(p.evaluate(self.BENCH) for _ in range(3))
        cdp = self.ctx.new_cdp_session(p)
        cdp.send("Emulation.setCPUThrottlingRate", {"rate": rate})
        after = min(p.evaluate(self.BENCH) for _ in range(3))
        print("\n[THROTTLE] rate=%dx  busy-loop %.0f ms -> %.0f ms (x%.1f)" % (rate, before, after, after / before),
              flush=True)
        self.assertGreater(after / before, rate * 0.6, "CPU throttling not effective")
        return cdp

    def test_chaos_cpu_throttle_2x(self):
        p = self.stage([level(100), chaos(True)])
        self.throttle(p, 2)
        self.right(p, 2)
        p.wait_for_timeout(4000)
        self.measure(p, "chaos + level 100, CPU throttled 2x")

    def test_chaos_cpu_throttle_4x_informational(self):
        # Headroom indicator only: reported, asserted at a lenient 15 fps floor.
        p = self.stage([level(100), chaos(True)])
        self.throttle(p, 4)
        self.right(p, 2)
        p.wait_for_timeout(4000)
        res = self.sample_fps(p, 4.5)
        report_fps("chaos + level 100, CPU throttled 4x (info)", res)
        self.assertGreaterEqual(res["min"], 15)


if __name__ == "__main__":
    unittest.main()
