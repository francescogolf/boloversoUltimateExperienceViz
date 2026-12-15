// Show model — PURE module (no DOM, no browser APIs).
// Shared by stage (index.html), regia and editor, and unit-tested with
// `node --test tests/unit`. This file is the contract: see GENIE/05-show.md.
//
// cursor = number of events already executed (0..events.length).
//   ArrowRight: execute events[cursor], cursor++
//   ArrowLeft : cursor--, undo events[cursor]

export const EXT = {
    audio: [".wav", ".mp3", ".ogg"],
    video: [".mkv", ".mp4", ".webm"],
    image: [".png", ".jpg", ".jpeg", ".webp", ".gif"],
};

// Event types: label (Italian, for UI), media kind (if any), fields.
export const EVENT_TYPES = {
    level:      { label: "LIVELLO",          kind: null },
    power:      { label: "POWER",            kind: null },
    chaos:      { label: "CHAOS",            kind: null },
    amazonia:   { label: "AMAZZONIA",        kind: null },
    bagai:      { label: "BAGAI",            kind: null },
    disconnect: { label: "DISCONNECTED",     kind: null },
    audio_play: { label: "AUDIO ▶",     kind: "audio" },
    audio_stop: { label: "AUDIO ■",     kind: null },
    audio_volume: { label: "VOLUME AUDIO", kind: null },  // optional `file` (absent = all audio playing)
    video_play: { label: "VIDEO ▶",     kind: "video" },
    video_stop: { label: "VIDEO ■",     kind: null },
    image_show: { label: "IMMAGINE",         kind: "image" },
    image_hide: { label: "NASCONDI IMMAGINE", kind: null },
    slideshow:  { label: "SLIDESHOW",        kind: null },   // `files`: list of images
    slideshow_stop: { label: "FINE SLIDESHOW", kind: null },
    fade_black: { label: "SFUMA A NERO",     kind: null },
    outage:     { label: "BLACKOUT",         kind: null },
    glitch:     { label: "GLITCH",           kind: null },   // `duration` s: brief visual disturbance
    intermission: { label: "INTERVALLO",     kind: "image" },  // `minutes`; optional `audio` (§23)
    bar:        { label: "BARRA",            kind: null },
    bar_release:{ label: "RILASCIA BARRA",   kind: null },
};

// Bars chart: 7 bars, numbered 1..7 left to right in UI and events.
export const BAR_COUNT = 7;

// Matches the engine's start-up state (engine.js: level 0.5, power on, chaos off).
export const DEFAULT_STATE = Object.freeze({
    level: 50,       // 1..100 (engine targetLevel = level / 100)
    power: true,
    chaos: false,
    amazonia: false, // green calm mode (excludes chaos)
    bagai: false,    // HAL mode: only the BAGAI eye + full-width audio bars (excludes chaos/amazonia)
    image: null,     // file name of the image currently covering the stage
    slideshow: null, // {id, files, interval} of the running slideshow (excludes image)
    black: false,    // stage faded to black (layer above everything)
    intermission: null, // {id, file, minutes[, audio, audioVolume, audioBefore]} of the running INTERVALLO
    // per-bar hold level (0..100) or null = bar free. Index 0 = bar 1.
    bars: Object.freeze([null, null, null, null, null, null, null]),
});

// Level the engine falls back to after POWER ON (from off) / CHAOS OFF (from on),
// mirroring the manual P / L keys.
export const RESET_LEVEL = 30;

// Events that remove a visible image (audio events and video_stop do not).
const CLEARS_IMAGE = new Set(["level", "power", "chaos", "amazonia", "bagai", "disconnect",
    "video_play", "image_hide", "bar", "bar_release", "slideshow_stop", "outage", "intermission"]);
// Events that stop a running slideshow: the image ones plus a new image / slideshow.
const CLEARS_SLIDESHOW = new Set([...CLEARS_IMAGE, "image_show", "slideshow"]);
// "Display" events that end a fade to black (and, mid-effect, a blackout).
// fade_black itself keeps image/slideshow/video underneath (they fade out with it).
// They also end an INTERVALLO screen (fade_black does not: it fades over it).
export const VISUAL_EVENTS = new Set([...CLEARS_SLIDESHOW]);

// Slideshow interval [s] and fade-to-black duration [s] limits.
export const SLIDE_INTERVAL = Object.freeze({ min: 0.5, max: 3600, def: 5 });
export const FADE_BLACK_SECS = Object.freeze({ min: 0, max: 60, def: 3 });
// INTERVALLO countdown length [min].
export const INTERMISSION_MIN = Object.freeze({ min: 0.1, max: 180, def: 10 });
// INTERVALLO audio: it must END `audio_before` seconds before the countdown ends.
export const INTERMISSION_AUDIO_BEFORE = Object.freeze({ min: 0, max: 10800, def: 0 });
// GLITCH effect length [s] (v0.99n).
export const GLITCH_SECS = Object.freeze({ min: 0.2, max: 10, def: 1.5 });
// GLITCH strength (v0.99o): "strong" (default, field absent) or "soft" (lighter, shorter default).
export const GLITCH_SOFT_DEF = 0.6;

export function kindOf(file) {
    if (typeof file !== "string") return null;
    const f = file.toLowerCase();
    for (const k of Object.keys(EXT)) {
        if (EXT[k].some((e) => f.endsWith(e))) return k;
    }
    return null;
}

// Pure transition. Never mutates `state`. Unknown/invalid events leave state as is.
export function applyEvent(state, ev) {
    const s = { ...state };
    if (!ev || typeof ev !== "object") return s;
    if (CLEARS_IMAGE.has(ev.type)) s.image = null;
    if (CLEARS_SLIDESHOW.has(ev.type)) s.slideshow = null;
    if (VISUAL_EVENTS.has(ev.type)) { s.black = false; s.intermission = null; }
    switch (ev.type) {
        case "level":
            if (Number.isFinite(ev.value)) s.level = clampLevel(ev.value);
            break;
        case "power":
            if (ev.on === true) {
                // v0.99f: optional `level` (1..100) = level reached at power on
                // (always applied when given); without it, 30 from off as before.
                if (Number.isFinite(ev.level)) s.level = clampLevel(ev.level);
                else if (!state.power) s.level = RESET_LEVEL;
                s.power = true;
            } else if (ev.on === false) {
                s.power = false;
            }
            break;
        case "chaos":
            if (ev.on === true) {
                s.chaos = true;
                s.amazonia = false;            // the modes exclude each other
                s.bagai = false;
            } else if (ev.on === false) {
                if (state.chaos) s.level = RESET_LEVEL;
                s.chaos = false;
            }
            break;
        case "amazonia":
            // level is kept (selectable as in the normal mode)
            if (ev.on === true) { s.amazonia = true; s.chaos = false; s.bagai = false; }
            else if (ev.on === false) s.amazonia = false;
            break;
        case "bagai":
            // v0.99h: level kept; chaos and amazonia switched off
            if (ev.on === true) { s.bagai = true; s.chaos = false; s.amazonia = false; }
            else if (ev.on === false) s.bagai = false;
            break;
        case "disconnect":
            // stage in DISCONNECTED mode (= power off); image removed (CLEARS_IMAGE),
            // video stopped by the sequencer
            s.power = false;
            break;
        case "outage":
            // blackout effect (5 s): the "UPS" brings the screen back, but the
            // stage stays DISCONNECTED (= power off, never CONNECTED)
            s.power = false;
            break;
        case "image_show":
            if (typeof ev.file === "string" && ev.file) s.image = ev.file;
            break;
        case "slideshow":
            s.image = null;
            if (isFileList(ev.files)) {
                s.slideshow = { id: ev.id, files: ev.files.slice(), interval: slideInterval(ev) };
            }
            break;
        case "fade_black":
            s.black = true;
            break;
        case "intermission":
            // INTERVALLO: everything disappears (image/slideshow/black/video), 3 s of
            // black, then image + INTERVALLO + countdown. Engine state is untouched.
            if (typeof ev.file === "string" && ev.file)
                s.intermission = intermissionInfo(ev);
            break;
        case "bar":
            if (isBarIndex(ev.bar) && Number.isFinite(ev.value)) {
                s.bars = state.bars.slice();
                s.bars[ev.bar - 1] = Math.max(0, Math.min(100, Math.round(ev.value)));
            }
            break;
        case "bar_release":
            if (ev.bar === 0) s.bars = DEFAULT_STATE.bars.slice();
            else if (isBarIndex(ev.bar)) { s.bars = state.bars.slice(); s.bars[ev.bar - 1] = null; }
            break;
        default:
            break;
    }
    return s;
}

// State after executing events[0 .. cursor).
export function computeState(events, cursor) {
    let s = { ...DEFAULT_STATE, bars: DEFAULT_STATE.bars.slice() };
    if (!Array.isArray(events)) return s;
    const n = Math.max(0, Math.min(cursor | 0, events.length));
    for (let i = 0; i < n; i++) s = applyEvent(s, events[i]);
    return s;
}

// Cue groups: an event with `with_prev: true` fires TOGETHER with the previous
// one (same ArrowRight); ArrowLeft undoes the whole group. Any mix of types.
export function isLinked(ev) {
    return !!(ev && ev.with_prev === true);
}

// [start, endExclusive) of the group that contains index i.
export function groupBounds(events, i) {
    var n = Array.isArray(events) ? events.length : 0;
    if (n === 0) return [0, 0];
    i = Math.max(0, Math.min(i | 0, n - 1));
    var s = i, e = i + 1;
    while (s > 0 && isLinked(events[s])) s--;
    while (e < n && isLinked(events[e])) e++;
    return [s, e];
}

function isFileList(f) {
    return Array.isArray(f) && f.length > 0 && f.every((x) => typeof x === "string" && x);
}

// Slideshow period [s] (default 5, clamped to SLIDE_INTERVAL).
export function slideInterval(ev) {
    const v = ev && Number(ev.interval);
    if (!Number.isFinite(v)) return SLIDE_INTERVAL.def;
    return Math.max(SLIDE_INTERVAL.min, Math.min(SLIDE_INTERVAL.max, v));
}

// Fade-to-black duration [s] (default 3).
export function fadeBlackSecs(ev) {
    const v = ev && Number(ev.duration);
    if (!Number.isFinite(v)) return FADE_BLACK_SECS.def;
    return Math.max(FADE_BLACK_SECS.min, Math.min(FADE_BLACK_SECS.max, v));
}

export function glitchSoft(ev) {
    return !!(ev && ev.strength === "soft");
}

// GLITCH duration [s] (default 1.5, soft 0.6; clamped to GLITCH_SECS).
export function glitchSecs(ev) {
    const v = ev && Number(ev.duration);
    if (!Number.isFinite(v)) return glitchSoft(ev) ? GLITCH_SOFT_DEF : GLITCH_SECS.def;
    return Math.max(GLITCH_SECS.min, Math.min(GLITCH_SECS.max, v));
}

function vol01(x) {
    const v = Number(x);
    return x === undefined || !Number.isFinite(v) ? 1 : Math.max(0, Math.min(1, v));
}

// v0.99n: volume a running audio voice should have with `cursor` events executed.
// cueId = the cue that started it (audio_play, or INTERVALLO for its audio), file =
// the voice's file. Base = that cue's volume; then every VOLUME AUDIO executed after
// it (index < cursor) that targets the same file (or all audio: no `file`) overrides
// it. null when the cue is not in the show (leave the voice as it is).
export function effectiveAudioVolume(events, cursor, cueId, file) {
    if (!Array.isArray(events)) return null;
    let at = -1;
    for (let i = 0; i < events.length; i++) {
        const e = events[i];
        if (e && e.id === cueId && (e.type === "audio_play" || e.type === "intermission")) { at = i; break; }
    }
    if (at < 0) return null;
    const src = events[at];
    let v = src.type === "intermission" ? vol01(src.audio_volume) : vol01(src.volume);
    const n = Math.max(0, Math.min(cursor | 0, events.length));
    for (let j = at + 1; j < n; j++) {
        const e = events[j];
        if (e && e.type === "audio_volume" && Number.isFinite(Number(e.volume)) &&
            (!e.file || e.file === file)) v = vol01(e.volume);
    }
    return v;
}

// State entry of an INTERVALLO cue (audio fields only when it has an audio).
function intermissionInfo(ev) {
    const it = { id: ev.id, file: ev.file, minutes: intermissionMinutes(ev) };
    if (typeof ev.audio === "string" && ev.audio) {
        it.audio = ev.audio;
        const v = Number(ev.audio_volume);
        it.audioVolume = ev.audio_volume === undefined || !Number.isFinite(v) ? 1 : Math.max(0, Math.min(1, v));
        it.audioBefore = intermissionAudioBefore(ev);
    }
    return it;
}

// Seconds between the end of the INTERVALLO audio and the end of the countdown.
export function intermissionAudioBefore(ev) {
    const v = ev && Number(ev.audio_before);
    if (!Number.isFinite(v)) return INTERMISSION_AUDIO_BEFORE.def;
    return Math.max(INTERMISSION_AUDIO_BEFORE.min, Math.min(INTERMISSION_AUDIO_BEFORE.max, v));
}

// When the INTERVALLO audio starts, in seconds from the start of the countdown
// (after the black). Negative = it should have started earlier: it starts at once,
// `-start` seconds into the file, so that it still ends on time.
export function intermissionAudioStart(minutes, durationSecs, beforeSecs) {
    return minutes * 60 - beforeSecs - durationSecs;
}

// INTERVALLO countdown length [min] (default 10, clamped to INTERMISSION_MIN).
export function intermissionMinutes(ev) {
    const v = ev && Number(ev.minutes);
    if (!Number.isFinite(v)) return INTERMISSION_MIN.def;
    return Math.max(INTERMISSION_MIN.min, Math.min(INTERMISSION_MIN.max, v));
}

function isBarIndex(b) {
    return Number.isInteger(b) && b >= 1 && b <= BAR_COUNT;
}

// true unless explicitly false: does this audio_play drive the "mouth" chart?
export function audioDrivesMouth(ev) {
    return !(ev && ev.mouth === false);
}

export function clampLevel(v) {
    return Math.max(1, Math.min(100, Math.round(v)));
}

// Human summary for lists ("LIVELLO 80", "AUDIO ▶ intro.mp3 (sovrapponi)").
export function describeEvent(ev) {
    if (!ev || !EVENT_TYPES[ev.type]) return "?";
    const t = EVENT_TYPES[ev.type].label;
    switch (ev.type) {
        case "level": return t + " " + ev.value;
        case "power":
            return t + " " + (ev.on ? "ON" : "OFF") +
                (ev.on && Number.isFinite(ev.level) ? " → " + ev.level : "");
        case "chaos":
        case "amazonia":
        case "bagai": return t + " " + (ev.on ? "ON" : "OFF");
        case "audio_play":
            return t + " " + ev.file + " (" + (ev.mode === "replace" ? "sostituisci" : "sovrapponi") +
                (ev.loop ? ", loop" : "") + (ev.mouth === false ? ", senza bocca" : "") + ")";
        case "audio_volume": return t + " " + (ev.file || "tutti gli audio") + " → " + ev.volume;
        case "glitch": return t + (glitchSoft(ev) ? " debole" : " forte") + " (" + glitchSecs(ev) + " s)";
        case "bar": return t + " " + ev.bar + " → " + ev.value;
        case "bar_release": return ev.bar === 0 ? "RILASCIA TUTTE LE BARRE" : t + " " + ev.bar;
        case "video_play": return t + " " + ev.file + (ev.muted ? " (muto)" : "") +
            (ev.end === "hold" ? " (resta nero)" : "");
        case "image_show": return t + " " + ev.file;
        case "slideshow": {
            const n = Array.isArray(ev.files) ? ev.files.length : 0;
            return t + " " + n + (n === 1 ? " immagine" : " immagini") + " ogni " + slideInterval(ev) + " s";
        }
        case "fade_black": return t + " (" + fadeBlackSecs(ev) + " s)";
        case "intermission": return t + " " + intermissionMinutes(ev) + " min — " + ev.file +
            (ev.audio ? " + ♪ " + ev.audio + " (finisce " + intermissionAudioBefore(ev) + " s prima)" : "");
        default: return t;
    }
}

// Structural validation of one event. Returns a list of Italian error strings.
// Media existence is NOT checked here (server warns about missing files).
export function validateEvent(ev) {
    const errs = [];
    if (!ev || typeof ev !== "object" || Array.isArray(ev)) return ["evento non valido"];
    if (typeof ev.id !== "string" || !ev.id) errs.push("id mancante");
    const meta = EVENT_TYPES[ev.type];
    if (!meta) return errs.concat(["tipo sconosciuto: " + ev.type]);
    if (ev.label !== undefined && typeof ev.label !== "string") errs.push("label deve essere testo");
    if (ev.with_prev !== undefined && typeof ev.with_prev !== "boolean") errs.push("with_prev deve essere true/false");
    if (ev.notes !== undefined && typeof ev.notes !== "string") errs.push("notes deve essere testo");
    if (ev.type === "level") {
        if (!Number.isInteger(ev.value) || ev.value < 1 || ev.value > 100)
            errs.push("value deve essere un intero 1..100");
    }
    if (ev.type === "power" || ev.type === "chaos" || ev.type === "amazonia" || ev.type === "bagai") {
        if (typeof ev.on !== "boolean") errs.push("on deve essere true/false");
    }
    if (ev.type === "power" && ev.level !== undefined &&
        (!Number.isInteger(ev.level) || ev.level < 1 || ev.level > 100))
        errs.push("level deve essere un intero 1..100");
    if (meta.kind) {
        if (typeof ev.file !== "string" || !ev.file) errs.push("file mancante");
        else if (/[\\/]/.test(ev.file) || ev.file.startsWith(".")) errs.push("file: solo nome, senza percorso");
        else if (kindOf(ev.file) !== meta.kind) errs.push("file: estensione non valida per " + meta.kind);
    }
    if (ev.type === "audio_play") {
        if (ev.mode !== undefined && ev.mode !== "overlay" && ev.mode !== "replace")
            errs.push("mode deve essere overlay o replace");
        if (ev.loop !== undefined && typeof ev.loop !== "boolean") errs.push("loop deve essere true/false");
        if (ev.mouth !== undefined && typeof ev.mouth !== "boolean") errs.push("mouth deve essere true/false");
    }
    if (ev.type === "video_play" && ev.muted !== undefined && typeof ev.muted !== "boolean")
        errs.push("muted deve essere true/false");
    if (ev.type === "video_play" && ev.end !== undefined && ev.end !== "close" && ev.end !== "hold")
        errs.push("end deve essere close o hold");
    if (ev.type === "slideshow") {
        if (!Array.isArray(ev.files) || !ev.files.length) errs.push("files: scegliere almeno un'immagine");
        else ev.files.forEach((f, i) => {
            const n = "files[" + (i + 1) + "]";
            if (typeof f !== "string" || !f) errs.push(n + ": nome mancante");
            else if (/[\\/]/.test(f) || f.startsWith(".")) errs.push(n + ": solo nome, senza percorso");
            else if (kindOf(f) !== "image") errs.push(n + ": estensione non valida per image");
        });
        if (ev.interval !== undefined && (typeof ev.interval !== "number" ||
            !(ev.interval >= SLIDE_INTERVAL.min && ev.interval <= SLIDE_INTERVAL.max)))
            errs.push("interval deve essere un numero di secondi 0.5..3600");
    }
    if (ev.type === "fade_black" && ev.duration !== undefined && (typeof ev.duration !== "number" ||
        !(ev.duration >= FADE_BLACK_SECS.min && ev.duration <= FADE_BLACK_SECS.max)))
        errs.push("duration deve essere un numero di secondi 0..60");
    if (ev.type === "intermission" && ev.minutes !== undefined && (typeof ev.minutes !== "number" ||
        !(ev.minutes >= INTERMISSION_MIN.min && ev.minutes <= INTERMISSION_MIN.max)))
        errs.push("minutes deve essere un numero di minuti 0.1..180");
    if (ev.type === "intermission") {
        if (ev.audio !== undefined) {
            if (typeof ev.audio !== "string" || !ev.audio) errs.push("audio: nome mancante");
            else if (/[\\/]/.test(ev.audio) || ev.audio.startsWith(".")) errs.push("audio: solo nome, senza percorso");
            else if (kindOf(ev.audio) !== "audio") errs.push("audio: estensione non valida per audio");
        }
        if (ev.audio_volume !== undefined &&
            (typeof ev.audio_volume !== "number" || !(ev.audio_volume >= 0 && ev.audio_volume <= 1)))
            errs.push("audio_volume deve essere 0..1");
        if (ev.audio_before !== undefined && (typeof ev.audio_before !== "number" ||
            !(ev.audio_before >= INTERMISSION_AUDIO_BEFORE.min && ev.audio_before <= INTERMISSION_AUDIO_BEFORE.max)))
            errs.push("audio_before deve essere un numero di secondi 0..10800");
    }
    if (ev.type === "audio_volume") {
        if (typeof ev.volume !== "number" || !(ev.volume >= 0 && ev.volume <= 1))
            errs.push("volume deve essere 0..1");
        if (ev.file !== undefined) {
            if (typeof ev.file !== "string" || !ev.file) errs.push("file: nome mancante");
            else if (/[\\/]/.test(ev.file) || ev.file.startsWith(".")) errs.push("file: solo nome, senza percorso");
            else if (kindOf(ev.file) !== "audio") errs.push("file: estensione non valida per audio");
        }
    }
    if (ev.type === "glitch" && ev.duration !== undefined && (typeof ev.duration !== "number" ||
        !(ev.duration >= GLITCH_SECS.min && ev.duration <= GLITCH_SECS.max)))
        errs.push("duration deve essere un numero di secondi 0.2..10");
    if (ev.type === "glitch" && ev.strength !== undefined && ev.strength !== "soft" && ev.strength !== "strong")
        errs.push("strength deve essere soft o strong");
    if (ev.type === "bar") {
        if (!isBarIndex(ev.bar)) errs.push("bar deve essere un intero 1..7");
        if (!Number.isInteger(ev.value) || ev.value < 0 || ev.value > 100)
            errs.push("value deve essere un intero 0..100");
    }
    if (ev.type === "bar_release") {
        if (!(ev.bar === 0 || isBarIndex(ev.bar))) errs.push("bar deve essere 0 (tutte) o 1..7");
    }
    if (ev.type === "audio_play" || ev.type === "video_play") {
        if (ev.volume !== undefined &&
            (typeof ev.volume !== "number" || !(ev.volume >= 0 && ev.volume <= 1)))
            errs.push("volume deve essere 0..1");
    }
    return errs;
}

// Whole-show validation. Returns [{index, id, errors:[...]}] plus top-level errors at index -1.
export function validateShow(show) {
    const out = [];
    if (!show || typeof show !== "object" || !Array.isArray(show.events)) {
        return [{ index: -1, id: null, errors: ["show.events deve essere una lista"] }];
    }
    const seen = new Set();
    show.events.forEach((ev, i) => {
        const errs = validateEvent(ev);
        if (i === 0 && isLinked(ev)) errs.push("il primo evento non può essere 'insieme al precedente'");
        if (ev && typeof ev.id === "string") {
            if (seen.has(ev.id)) errs.push("id duplicato");
            seen.add(ev.id);
        }
        if (errs.length) out.push({ index: i, id: ev && ev.id, errors: errs });
    });
    return out;
}

export function newEventId() {
    return "c_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}
