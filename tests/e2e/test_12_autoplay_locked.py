"""Chrome launched WITHOUT --autoplay-policy=no-user-gesture-required (e.g. the
operator started Chrome by hand instead of avvia-show.bat) and the operator
drives the show from the regia window only, so the stage never got a gesture.

Expected: nothing is lost. Blocked audio voices are kept and start at the first
click on the stage; a video plays muted and gets its sound back at that click.
The stage shows a discreet hint, the regia flags the blocked media."""

import unittest

from tests.e2e.helpers import (E2EBase, CHROME_ARGS, audio_play, audio_stop, video_play, level)

# Headless Chrome allows autoplay by default: force the desktop Chrome default policy.
LOCKED_ARGS = [a for a in CHROME_ARGS if not a.startswith("--autoplay-policy")] + ["--autoplay-policy=document-user-activation-required"]


def tid(t):
    return "[data-testid=%s]" % t


class TestAutoplayLocked(E2EBase):
    """IMPORTANT: Playwright's page.evaluate() runs with userGesture=true, which
    grants user activation and would unlock autoplay. So until the deliberate
    click, the STAGE is never evaluated: its state is read from the regia
    (status over BroadcastChannel) and commands go through __regia.send()."""

    chrome_args = LOCKED_ARGS

    def open_pair(self, events):
        stage = self.open_stage(events, wait_ready=False)     # no evaluate on the stage
        regia = self.open_regia()
        regia.wait_for_function("n => __regia.status && __regia.status.total === n", arg=len(events))
        return stage, regia

    def cmd(self, regia, c):
        regia.evaluate("c => __regia.send(c)", c)

    def rwait(self, regia, expr, timeout=10000):
        """Wait on the stage status as seen by the regia (s = last status)."""
        regia.wait_for_function("() => { const s = __regia.status; return !!s && (%s); }" % expr, timeout=timeout)

    def click_stage(self, stage):
        stage.bring_to_front()
        stage.mouse.click(640, 360)

    def test_stage_reports_locked_and_shows_hint(self):
        stage, regia = self.open_pair([level(60)])
        self.rwait(regia, "s.audioUnlocked === false")
        regia.wait_for_selector(tid("audio-warning"), state="visible")
        self.assertTrue(stage.locator("#audio-lock-hint").is_visible())
        self.click_stage(stage)
        self.rwait(regia, "s.audioUnlocked === true")
        stage.locator("#audio-lock-hint").wait_for(state="hidden")
        regia.wait_for_selector(tid("audio-warning"), state="hidden")

    def test_blocked_audio_kept_then_starts_on_stage_click(self):
        stage, regia = self.open_pair([audio_play("esempio-mp3.mp3", id="a1")])
        self.cmd(regia, "next")
        self.rwait(regia, "s.audio.length === 1 && s.audio[0].blocked === true && s.audio[0].t === 0")
        self.rwait(regia, "s.errors.some(e => e.cueId === 'a1' && /bloccato/.test(e.msg))")
        regia.wait_for_function("() => /BLOCCATO/.test(document.getElementById('media-audio').textContent)")
        self.click_stage(stage)
        self.rwait(regia, "s.audio.length === 1 && s.audio[0].blocked === false && s.audio[0].t > 0.3")
        regia.wait_for_function("() => !/BLOCCATO/.test(document.getElementById('media-audio').textContent)")
        self.assertFalse(stage.evaluate("__viz.audio.voices[0].el.paused"))

    def test_after_unlock_regia_cues_play_directly(self):
        stage, regia = self.open_pair([audio_play("beep.wav", id="a1"), audio_play("esempio-mp3.mp3", id="a2")])
        self.click_stage(stage)                  # sticky user activation on the stage
        self.rwait(regia, "s.audioUnlocked === true")
        regia.bring_to_front()
        self.cmd(regia, "next")
        self.cmd(regia, "next")
        self.rwait(regia, "s.audio.some(a => a.cueId === 'a2' && !a.blocked && a.t > 0.2)")
        self.rwait(regia, "!s.errors.some(e => /bloccato/.test(e.msg))")

    def test_blocked_video_plays_muted_then_unmutes_on_click(self):
        stage, regia = self.open_pair([video_play(id="v1")])
        self.cmd(regia, "next")
        self.rwait(regia, "s.video && s.video.muted === true && s.video.t > 0.3", timeout=15000)
        self.rwait(regia, "s.errors.some(e => e.cueId === 'v1' && /senza audio/.test(e.msg))")
        regia.wait_for_function("() => /SENZA AUDIO/.test(document.getElementById('media-video').textContent)")
        self.click_stage(stage)
        self.rwait(regia, "s.video && s.video.muted === false")
        self.assertFalse(stage.evaluate("__viz.video.el.muted"))
        t0 = stage.evaluate("__viz.video.el.currentTime")
        stage.wait_for_function("t0 => __viz.video.el && !__viz.video.el.paused && __viz.video.el.currentTime > t0 + 0.3", arg=t0)

    def test_undo_or_stop_drops_blocked_voices(self):
        stage, regia = self.open_pair([audio_play("esempio-mp3.mp3", id="a1"),
                                       audio_play("beep.wav", id="a2"), audio_stop(id="s")])
        self.cmd(regia, "next")
        self.cmd(regia, "next")
        self.rwait(regia, "s.audio.length === 2 && s.audio.every(a => a.blocked)")
        self.cmd(regia, "prev")                  # undo a2
        self.rwait(regia, "s.audio.length === 1 && s.audio[0].cueId === 'a1'")
        self.cmd(regia, "next")
        self.cmd(regia, "next")                  # audio_stop
        self.rwait(regia, "s.audio.length === 0 && s.cursor === 3")
        self.click_stage(stage)                  # nothing must start now
        stage.wait_for_timeout(600)
        self.assertEqual(stage.evaluate("__viz.audio.voices.length"), 0)
        self.assertEqual(self.pageerrors, [])


if __name__ == "__main__":
    unittest.main()
