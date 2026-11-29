"""v0.99e: hearts over the whole bottom row (bigger), bigger chaos emoji (+ skier, elf, rocket),
video "end: hold" (black screen at the natural end, next video without returning to the KPIs)."""
from .helpers import E2EBase, chaos, video_play, video_stop


def tid(name):
    return "[data-testid=%s]" % name


SAMPLE_HEARTS = """(ms) => new Promise(res => {
    const out = {xs: [], sizes: []}; const t0 = performance.now();
    const f = () => { for (const h of __viz.hearts.hearts) { out.xs.push(h.x); out.sizes.push(h.s); }
        if (performance.now() - t0 < ms) requestAnimationFrame(f); else res(out); };
    requestAnimationFrame(f);
})"""

# records renderPaused on every frame for `ms` (true = KPIs hidden)
SAMPLE_PAUSED = """(ms) => new Promise(res => {
    const out = []; const t0 = performance.now();
    const f = () => { out.push(__viz.renderPaused);
        if (performance.now() - t0 < ms) requestAnimationFrame(f); else res(out); };
    requestAnimationFrame(f);
})"""


class TestHeartsAndEmoji(E2EBase):
    def setUp(self):
        super().setUp()
        self.ctx.close()
        self.ctx = self.browser.new_context(viewport={"width": 1600, "height": 900})
        self.addCleanup(self.ctx.close)

    def test_hearts_over_all_bottom_panels_and_bigger(self):
        p = self.open_stage([])
        R = p.evaluate("""() => { const r = id => document.getElementById(id).getBoundingClientRect();
            return {layer: r('hearts-layer'), towers: r('towers-container'), ecg: r('ecg-container'),
                    brain: r('brain-container'), bars: r('bars-container')}; }""")
        self.assertAlmostEqual(R["layer"]["left"], R["towers"]["left"], delta=2)
        self.assertAlmostEqual(R["layer"]["right"], R["ecg"]["right"], delta=2)
        self.assertAlmostEqual(R["layer"]["top"], R["towers"]["top"], delta=2)
        self.assertEqual(p.evaluate("__viz.hearts.hearts.length"), 0)       # nothing below 100
        p.evaluate("() => { const e = __viz.engine; e.setLevel(1); e.level = 1; e.levelVel = 0; }")
        self.wait(p, "__viz.engine.peak > 0.9", 8000)
        s = p.evaluate(SAMPLE_HEARTS, 4000)
        self.assertGreater(len(s["xs"]), 50)
        left = R["layer"]["left"]
        for k in ("towers", "brain", "bars", "ecg"):                        # hearts in every panel
            lo, hi = R[k]["left"] - left, R[k]["right"] - left
            self.assertTrue(any(lo <= x <= hi for x in s["xs"]), k)
        self.assertGreaterEqual(min(s["sizes"]), 22)                         # was 9..26 px
        self.assertGreater(max(s["sizes"]), 40)
        # hearts are on top of the charts, and never catch the mouse
        self.assertEqual(p.evaluate("getComputedStyle(document.getElementById('hearts-layer')).pointerEvents"), "none")
        self.assert_clean(p)

    def test_chaos_emoji_bigger_with_new_ones(self):
        p = self.open_stage([chaos(True)])
        lst = p.evaluate("async () => (await import('/static/js/charts/brain.js')).CHAOS_EMOJI")
        for e in ("⛷️", "🧝‍♀️", "🚀"):
            self.assertIn(e, lst)
        self.right(p)
        self.wait(p, "__viz.charts[3].dots.some(d => d.emoji)", 10000)
        sizes = p.evaluate("""() => new Promise(res => { const out = new Set(); const t0 = performance.now();
            const f = () => { __viz.charts[3].dots.filter(d => d.emoji).forEach(d => out.add(d.size));
                if (performance.now() - t0 < 2500) requestAnimationFrame(f); else res([...out]); };
            requestAnimationFrame(f); })""")
        self.assertTrue(sizes)
        self.assertGreaterEqual(min(sizes), 0.12)                             # was 0.06..0.11
        self.assert_clean(p)


class TestVideoHold(E2EBase):
    def to_end(self, p):
        self.wait(p, "__viz.video.el && Number.isFinite(__viz.video.el.duration)")
        p.evaluate("__viz.video.el.currentTime = __viz.video.el.duration - 0.4")

    def test_hold_keeps_black_player_then_next_video_without_kpis(self):
        p = self.open_stage([video_play(id="v1", end="hold"), video_play(id="v2", end="hold"), video_stop()])
        self.right(p)
        self.wait_video_playing(p)
        self.to_end(p)
        self.wait(p, "__viz.video.ended === true", 6000)
        p.wait_for_timeout(800)                                              # longer than the fade-out
        st = p.evaluate("""() => ({s: __viz.video.status(), paused: __viz.renderPaused,
            hidden: getComputedStyle(__viz.video.el).visibility,
            rec: document.querySelector('.vz-rec').textContent,
            n: document.querySelectorAll('#video-layer .vz-vp').length})""")
        self.assertEqual((st["s"]["cueId"], st["s"]["ended"], st["s"]["hold"]), ("v1", True, True))
        self.assertTrue(st["paused"])                                        # KPIs still covered
        self.assertEqual(st["hidden"], "hidden")                             # black picture
        self.assertEqual(st["rec"], "END")
        self.assertEqual(st["n"], 1)
        # next video: replaces the held player at once, the KPIs never come back in between
        samp = p.evaluate_handle(SAMPLE_PAUSED, 1500)
        self.right(p)
        self.assertTrue(all(p.evaluate("h => h", samp)), "KPIs flashed between the two videos")
        self.wait_video_playing(p)
        self.assertEqual(p.evaluate("__viz.video.cueId"), "v2")
        self.assertEqual(p.evaluate("document.querySelectorAll('#video-layer .vz-vp').length"), 1)
        # regia/status: ended flag back to false on the new video
        self.assertFalse(p.evaluate("__viz.video.status().ended"))
        # video_stop: back to the KPIs
        self.to_end(p)
        self.wait(p, "__viz.video.ended === true", 6000)
        self.right(p)
        self.wait(p, "__viz.video.el === null", 3000)
        self.wait(p, "!__viz.renderPaused", 3000)
        self.assert_clean(p)

    def test_undo_of_held_video_returns_to_kpis(self):
        p = self.open_stage([video_play(id="v1", end="hold")])
        self.right(p)
        self.wait_video_playing(p)
        self.to_end(p)
        self.wait(p, "__viz.video.ended === true", 6000)
        self.left(p)
        self.wait(p, "__viz.video.el === null", 3000)
        self.wait(p, "!__viz.renderPaused", 3000)

    def test_default_still_closes_by_itself(self):
        p = self.open_stage([video_play(id="v1")])
        self.right(p)
        self.wait_video_playing(p)
        self.to_end(p)
        self.wait(p, "__viz.video.el === null", 6000)
        self.wait(p, "!__viz.renderPaused", 3000)

    def test_regia_shows_held_video(self):
        stage = self.open_stage([video_play(id="v1", end="hold")])
        regia = self.open_regia()
        stage.bring_to_front()
        self.right(stage)
        self.wait_video_playing(stage)
        self.to_end(stage)
        self.wait(stage, "__viz.video.ended === true", 6000)
        regia.wait_for_function("() => /FINITO: schermo nero/.test(document.body.innerText)", timeout=6000)

    def test_editor_end_select(self):
        self.write_show([video_play(id="v1")])
        ed = self.open_editor()
        ed.locator(tid("event-row")).first.click()
        sel = ed.locator(tid("f-video-end"))
        self.assertEqual(sel.input_value(), "close")
        sel.select_option("hold")
        ed.wait_for_function("() => __editor.show.events[0].end === 'hold'")
        self.assertIn("(resta nero)", ed.locator(tid("event-list")).inner_text())
        sel.select_option("close")
        ed.wait_for_function("() => !('end' in __editor.show.events[0])")
        self.assertEqual(self.pageerrors, [])
