import { KPIEngine }  from "./engine.js";
import { TrendChart } from "./charts/trend.js";
import { ECGChart }   from "./charts/ecg.js";
import { HeartsLayer } from "./charts/hearts.js";
import { BarsChart }  from "./charts/bars.js";
import { BrainChart } from "./charts/brain.js";
import { BagaiChart } from "./charts/bagai.js";
import { TowersChart } from "./charts/towers.js";
import { HeartRateTile, PressureTile } from "./charts/vitals.js";
import { OverlayFX }  from "./charts/overlay.js";
import { AuroraLayer } from "./charts/aurora.js";
import { OutageFX }   from "./charts/outage.js";
import { Sequencer }  from "./show/sequencer.js";
import { AudioManager } from "./show/audio.js";
import { VideoPlayer }  from "./show/video.js";
import { ImageLayer }   from "./show/image.js";
import { BlackLayer }   from "./show/black.js";
import { IntermissionLayer } from "./show/intermission.js";
import { GlitchFX }     from "./show/glitch.js";
import { Link }         from "./show/link.js";
import { FpsMeter }     from "./show/fps.js";

var engine  = new KPIEngine();
var overlay = new OverlayFX();
var aurora  = new AuroraLayer();
var dashEl  = document.getElementById("dashboard");

/* one shared AudioContext: audio unlock + BAGAI analyser + voice routing */
var audioCtx = null;
try {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audioCtx = new AC();
} catch (err) { audioCtx = null; }

var bagai  = new BagaiChart(document.getElementById("bagai-container"), audioCtx);
var towers = new TowersChart(document.getElementById("towers-container"));
var hrTile = new HeartRateTile(document.getElementById("hr-container"));
var bpTile = new PressureTile(document.getElementById("bp-container"));
var charts = [
    new TrendChart(document.getElementById("trend-container")),
    new ECGChart(document.getElementById("ecg-container")),
    new BarsChart(document.getElementById("bars-container")),
    new BrainChart(document.getElementById("brain-container")),
    bagai, towers, hrTile, bpTile,
];
// hearts at 100 over the whole bottom row; the ECG R-peaks trigger the bursts
var hearts = new HeartsLayer(document.getElementById("hearts-layer"));
charts[1].onBeat = function() { hearts.beat(); };

/* ---------------- errors (last 20) ---------------- */
var errors = [];
function addError(msg, cueId) {
    msg = String(msg);
    errors.push({ ts: Date.now(), msg: msg, cueId: cueId == null ? null : cueId });
    if (errors.length > 20) errors.shift();
    console.warn("[viz]", msg, cueId == null ? "" : "(cue " + cueId + ")");
    requestStatus();
}
window.addEventListener("error", function(e) {
    addError("window error: " + (e.message || e.error), null);
});
window.addEventListener("unhandledrejection", function(e) {
    var r = e.reason;
    addError("unhandled rejection: " + (r && r.message || r), null);
});

/* ---------------- show modules ---------------- */
var fps   = new FpsMeter();
var audio = new AudioManager({ audioCtx: audioCtx, mouthInput: bagai.input, onError: addError, onChange: function() { requestStatus(); } });
var video = new VideoPlayer({
    container: document.getElementById("video-layer"),
    onError: addError,
    onEnded: function(cueId) { seq.videoEnded(cueId); requestStatus(); },
});
var image = new ImageLayer({
    container: document.getElementById("image-layer"),
    onError: addError,
});
var black = new BlackLayer({ container: document.getElementById("black-layer") });
var outage = new OutageFX({ dashboard: dashEl, trend: charts[0] });
var intermission = new IntermissionLayer({ container: document.getElementById("intermission-layer"),
                                          audio: audio, onError: addError });
var glitch = new GlitchFX({
    targets: [dashEl, bagai.stage, document.getElementById("video-layer"),
              document.getElementById("image-layer"), document.getElementById("intermission-layer")],
    dashboard: dashEl, outage: outage,
});
var seq = new Sequencer({
    engine: engine, audio: audio, video: video, image: image, black: black, outage: outage,
    intermission: intermission, glitch: glitch,
    onError: addError,
    onChange: function() { requestStatus(); },
});
var link = new Link("viz-show");

/* ---------------- audio unlock ---------------- */
var audioUnlocked = false;
// Discreet stage hint (bottom-right, dim) shown only while sound is locked.
var lockHint = document.createElement("div");
lockHint.id = "audio-lock-hint";
lockHint.textContent = "♪ clic per abilitare l'audio";
lockHint.style.cssText = "position:fixed;right:10px;bottom:8px;z-index:1200;pointer-events:none;" +
    "font:11px monospace;color:#555;letter-spacing:1px;display:none";
document.body.appendChild(lockHint);
function checkAudio() {
    var ua = navigator.userActivation;
    audioUnlocked = (!!audioCtx && audioCtx.state === "running") || !!(ua && ua.hasBeenActive);
    var want = audioUnlocked ? "none" : "block";
    if (lockHint.style.display !== want) lockHint.style.display = want;   // DOM write only on change
}
// A gesture on the stage: unlock audio and start what the autoplay policy blocked.
function tryUnlock() {
    // resume the context FIRST: routed elements are silent while it is suspended
    if (audioCtx && audioCtx.state !== "running") {
        try {
            var p = audioCtx.resume();
            if (p && p.then) p.then(checkAudio, checkAudio);
        } catch (err) { /* ignore */ }
    }
    try { audio.resumeBlocked(); video.resumeBlocked(); } catch (err) { /* ignore */ }
    checkAudio();
}
checkAudio();

/* ---------------- render pause ---------------- */
var renderPaused = false;
var needResize = false;

/* ---------------- status (throttled) ---------------- */
var STATUS_MIN_MS = 100;
var STATUS_EVERY_MS = 250;
var lastStatusAt = 0;
var statusTimer = null;

function r2(x) { return Math.round((+x || 0) * 100) / 100; }

function buildStatus() {
    return {
        type: "status",
        cursor: seq.cursor,
        total: seq.events.length,
        title: seq.title || "",
        state: { level: seq.state.level, power: seq.state.power, chaos: seq.state.chaos,
                 amazonia: seq.state.amazonia, bagai: seq.state.bagai, image: seq.state.image,
                 slideshow: seq.state.slideshow ? { files: seq.state.slideshow.files.length,
                                                    interval: seq.state.slideshow.interval } : null,
                 black: seq.state.black,
                 intermission: seq.state.intermission ? { file: seq.state.intermission.file,
                                                          minutes: seq.state.intermission.minutes } : null },
        screen: { image: image.current, slide: image.slideKey ? image.slideIndex + 1 : 0,
                  black: black.on, outage: outage.active ? outage.phase : "", glitch: glitch.active,
                  intermission: intermission.active ? { phase: intermission.phase,
                                                        remaining: Math.ceil(intermission.remaining / 1000),
                                                        audioIn: intermission.audioIn } : null },
        engine: { level: r2(engine.level), power: r2(engine.power), chaos: r2(engine.chaos),
                  amazon: r2(engine.amazon), bagai: r2(engine.bagai), peak: r2(engine.peak),
                  barHold: engine.barHold ? engine.barHold.slice() : null },
        audio: audio.status(),
        video: video.status(),
        fps: Math.round(fps.fps * 10) / 10,
        fpsMin: Math.round(fps.min * 10) / 10,
        audioUnlocked: audioUnlocked,
        renderPaused: renderPaused,
        errors: errors.slice(),
        showError: seq.showError,
    };
}

function sendStatusNow() {
    if (statusTimer) { clearTimeout(statusTimer); statusTimer = null; }
    lastStatusAt = performance.now();
    try { link.sendStatus(buildStatus()); } catch (err) { console.warn("[viz] status error", err); }
}

// Coalesce bursts: never more than one status per STATUS_MIN_MS.
function requestStatus() {
    if (statusTimer) return;
    var wait = STATUS_MIN_MS - (performance.now() - lastStatusAt);
    if (wait <= 0) { sendStatusNow(); return; }
    statusTimer = setTimeout(sendStatusNow, wait);
}
setInterval(function() { checkAudio(); sendStatusNow(); }, STATUS_EVERY_MS);

/* ---------------- window.__viz ---------------- */
var readyPromise = seq.load().then(function() { fps.reset(); requestStatus(); });
window.__viz = {
    engine: engine, charts: charts, hearts: hearts, bagai: bagai, aurora: aurora, towers: towers, vitals: { hr: hrTile, bp: bpTile },
    seq: seq, audio: audio, video: video, image: image, black: black, outage: outage,
    intermission: intermission, glitch: glitch, fps: fps,
    errors: errors,
    status: buildStatus,
    ready: readyPromise,
    get renderPaused() { return renderPaused; },
};

/* ---------------- keyboard ---------------- */
function manualKey(k) {
    if (k === "w") engine.nudge(+1);
    else if (k === "s") engine.nudge(-1);
    else if (k === "p") engine.togglePower();
    else if (k === "l") engine.toggleChaos();
    else if (k === "a") engine.toggleAmazon();
    else if (k === "b") engine.toggleBagai();
}

function toggleFullscreen() {
    try {
        if (document.fullscreenElement) {
            var a = document.exitFullscreen();
            if (a && a.catch) a.catch(function() {});
        } else {
            var b = document.documentElement.requestFullscreen();
            if (b && b.catch) b.catch(function() {});
        }
    } catch (err) { /* ignore */ }
}

document.addEventListener("keydown", function(e) {
    tryUnlock();
    if (e.repeat) return;
    var key = e.key;
    if (!key) return;
    if (key === "ArrowRight") { e.preventDefault(); seq.next(); return; }
    if (key === "ArrowLeft")  { e.preventDefault(); seq.prev(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var k = key.toLowerCase();
    if (k === "f") { toggleFullscreen(); return; }
    manualKey(k);
});
document.addEventListener("pointerdown", tryUnlock);

/* ---------------- link commands ---------------- */
link.onCommand(function(m) {
    try {
        switch (m.cmd) {
            case "next": seq.next(); break;
            case "prev": seq.prev(); break;
            case "goto": seq.goto(m.index); break;
            case "key":
                if (typeof m.key === "string") { manualKey(m.key.toLowerCase()); requestStatus(); }
                break;
            case "bar":
                if (typeof engine.setBarHold === "function") {
                    var b = Number(m.bar);
                    var val = (m.value == null) ? null : Number(m.value);
                    if (b === 0 && val === null) {
                        for (var bi = 0; bi < 7; bi++) engine.setBarHold(bi, null);
                    } else if (b >= 1 && b <= 7) {
                        engine.setBarHold(b - 1, val);
                    }
                    requestStatus();
                }
                break;
            case "reload": seq.reload(); break;
            case "stopAllMedia": seq.stopAllMedia(); break;
            case "ping": sendStatusNow(); break;
            default: break;
        }
    } catch (err) { addError("cmd " + m.cmd + ": " + (err && err.message || err), null); }
});

/* ---------------- KPI bars: audio-driven in chaos (v0.99h) ---------------- */
// While chaos is on and BAGAI hears audio, the 7 KPI bars follow 7 audio bands
// (same analyser as the bars under BAGAI); otherwise the engine values.
var audioBars = [0, 0, 0, 0, 0, 0, 0];
var audioBarsKpis = {};
function barsInput(k) {
    if ((k.chaos || 0) <= 0.5 || !bagai.active) return k;
    var b = bagai.bands, P = k.power == null ? 1 : k.power;
    for (var i = 0; i < 7; i++) audioBars[i] = (3 + b[i] * 97) * P;
    Object.assign(audioBarsKpis, k);            // never mutate the engine's own bars array
    audioBarsKpis.bars = audioBars;
    audioBarsKpis.audioBars = true;
    return audioBarsKpis;
}

/* ---------------- BAGAI mode: fade the dashboard out (v0.99h) ---------------- */
// Everything but the BAGAI stage canvas (outside #dashboard) fades away, a bit ahead
// of the eye's journey to the centre; fully hidden once the takeover is complete.
var dashFade = -1;
function fadeDashboard(b) {
    var x = Math.max(0, Math.min(1, b * 1.35));
    var q = Math.round((1 - x * x * (3 - 2 * x)) * 100);
    if (q === dashFade) return;
    dashFade = q;
    dashEl.style.opacity = q === 100 ? "" : String(q / 100);
    dashEl.style.visibility = q === 0 ? "hidden" : "";
}

/* ---------------- main loop ---------------- */
var kpis          = engine.tick();
var lastFrame     = 0;
var lastTick      = 0;
var lastTrendPush = 0;
var TREND_MS      = 50;

function frame(ts) {
    try {
        fps.tick(ts);
        var dt = lastFrame ? (ts - lastFrame) / 1000 : 0;
        lastFrame = ts;

        // smooth easing every frame (level / power / chaos / peak)
        engine.step(dt);

        video.tick();
        outage.update(ts);
        glitch.update(ts);

        var paused = video.covering || image.covering || black.covering || intermission.covering;
        var resumed = false;
        if (paused !== renderPaused) {
            renderPaused = paused;
            if (!paused) {
                // back from a covered stage: avoid dt jumps / stale sizes
                lastTrendPush = ts;
                resumed = true;
                if (needResize) {
                    needResize = false;
                    charts.forEach(function(c) { c.resize(); });
                    overlay.resize();
                    hearts.resize();
                    aurora.resize();
                    outage.resize();
                }
            }
            requestStatus();
        }

        var tickDue = ts - lastTick >= 500;
        if (tickDue) {
            kpis = engine.tick();
            lastTick = ts;
        }
        // keep the smooth state live between ticks
        Object.assign(kpis, engine.live());

        if (!paused) {
            if (tickDue || resumed) charts[2].update(barsInput(kpis));

            if (ts - lastTrendPush >= TREND_MS) {
                var tdt = lastTrendPush ? (ts - lastTrendPush) / 1000 : TREND_MS / 1000;
                var t = engine.sampleTrend(tdt);
                // level-independent jitter, MIRRORED on the two lines (one goes up,
                // the other down) so their mean stays exactly the level (§12.5);
                // engine keeps |d| <= 5.5, so |d + jit| <= 8.
                // Amazzonia: no random jitter (smoother lines)
                var jit = (Math.random() - 0.5) * kpis.power * 5 * (1 - (kpis.amazon || 0));
                charts[0].update({
                    throughputA: t.throughputA + jit,
                    throughputB: t.throughputB - jit,
                    chaos: kpis.chaos,
                    amazon: kpis.amazon,
                    power: kpis.power,
                    peak:  kpis.peak,
                    connected: kpis.connected,
                });
                lastTrendPush = ts;
            }

            // Bars: also update on fast cadence during chaos
            if (!tickDue && (kpis.chaos || 0) > 0.5) {
                charts[2].update(barsInput(kpis));
            }

            charts[1].update(kpis);
            charts[3].update(kpis);
            bagai.update(kpis);
            towers.update(kpis);
            hrTile.update(kpis);
            bpTile.update(kpis);
            hearts.update(kpis);
            overlay.update(kpis);
            aurora.update(kpis);
            fadeDashboard(kpis.bagai || 0);
        }
    } catch (err) {
        console.error("frame error:", err);
    }

    requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

window.addEventListener("resize", function() {
    if (renderPaused) { needResize = true; return; }
    outage.resize();
    charts.forEach(function(c) { c.resize(); });
    overlay.resize();
    hearts.resize();
    aurora.resize();
});
