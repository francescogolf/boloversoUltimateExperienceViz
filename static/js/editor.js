// Editor — /editor. Edits show.json via GET/PUT /api/show (GENIE/05-show.md §8).
//
// Test hooks:
//   window.__editor = { show (getter), dirty (getter), save() -> Promise }
//   data-testid: title, dirty, btn-save, save-result, add-type, btn-add, btn-dup,
//     btn-del, btn-up, btn-down, event-list, event-row (data-index; classes sel/bad/linked),
//     f-with-prev (checkbox "insieme al precedente": fires with the previous cue),
//     ed-form, f-value, f-value-range, f-on, f-file, f-mode, f-volume, f-loop,
//     f-label, f-notes, btn-preview-audio, form-errors, row-error,
//     f-bar (select: bar 1..7; for bar_release also "tutte" = 0), f-value / f-value-range
//     (also used by "bar", 0..100), f-mouth (checkbox "anima la bocca" of audio_play:
//     checked = field absent, unchecked writes mouth:false)
//     INTERVALLO audio (§23): f-iv-audio (select, "" = none), f-iv-audio-volume(-range),
//     f-iv-audio-before(-range) (seconds), f-iv-audio-info (computed start time)
//
// Rendering strategy: the list is re-rendered on every edit (cheap, a few dozen rows);
// the form is rebuilt only when the selection or the list structure changes, so typing
// never loses focus.

import { EVENT_TYPES, validateShow, newEventId, SLIDE_INTERVAL, FADE_BLACK_SECS,
         INTERMISSION_MIN, INTERMISSION_AUDIO_BEFORE, intermissionAudioStart, GLITCH_SECS, GLITCH_SOFT_DEF } from "/static/js/show/state.js";
import { clampVolume } from "/static/js/show/audio.js";

const $ = (id) => document.getElementById(id);
const ch = new BroadcastChannel("viz-show");

let show = { version: 1, title: "", events: [] };
let media = [];                 // [{name, kind, size}]
let selected = -1;
let savedSnapshot = "";         // JSON of the last loaded/saved show (dirty detection)
let errorsByIndex = new Map();  // index -> [messages]
let preview = null;             // current <audio> preview element
const durations = new Map();    // audio file -> duration [s] (NaN = unreadable), for the INTERVALLO info
let ivInfoUpdate = null;        // refreshes the INTERVALLO audio info line of the open form

const snapshot = () => JSON.stringify(show);
const isDirty = () => snapshot() !== savedSnapshot;

function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
}
function tid(e, id) { e.setAttribute("data-testid", id); return e; }

// ---------------------------------------------------------------- load
async function load() {
    try {
        const [rs, rm] = await Promise.all([fetch("/api/show", { cache: "no-store" }), fetch("/api/media", { cache: "no-store" })]);
        const js = await rs.json();
        if (!rs.ok) throw new Error(js.error || "errore " + rs.status);
        show = js;
        if (!Array.isArray(show.events)) show.events = [];
        if (rm.ok) media = (await rm.json()).files || [];
    } catch (e) {
        setResult("Errore di caricamento: " + e.message, "err");
    }
    $("title").value = show.title || "";
    savedSnapshot = snapshot();
    selected = show.events.length ? 0 : -1;
    refresh(true);
}

// ---------------------------------------------------------------- defaults
const filesOf = (kind) => media.filter((m) => m.kind === kind).map((m) => m.name);

function defaultEvent(type) {
    const ev = { id: newEventId(), type };
    const kind = EVENT_TYPES[type].kind;
    if (type === "level") ev.value = 50;
    if (type === "power" || type === "chaos" || type === "amazonia" || type === "bagai") ev.on = true;
    if (type === "power") ev.level = 30;
    if (type === "audio_play") { ev.mode = "overlay"; ev.volume = 1; ev.loop = false; }
    if (type === "video_play") ev.volume = 1;
    if (type === "bar") { ev.bar = 1; ev.value = 80; }
    if (type === "bar_release") ev.bar = 0;
    if (type === "slideshow") { ev.files = filesOf("image").slice(0, 3); ev.interval = SLIDE_INTERVAL.def; }
    if (type === "fade_black") ev.duration = FADE_BLACK_SECS.def;
    if (type === "intermission") ev.minutes = INTERMISSION_MIN.def;
    if (type === "audio_volume") ev.volume = 0.5;          // no `file` = every audio playing
    if (type === "glitch") ev.duration = GLITCH_SECS.def;
    if (kind) ev.file = filesOf(kind)[0] || "";
    return ev;
}

// ---------------------------------------------------------------- refresh
function refresh(rebuildForm) {
    const errs = validateShow(show);
    errorsByIndex = new Map();
    errs.forEach((e) => { if (e.index >= 0) errorsByIndex.set(e.index, e.errors); });
    renderList();
    if (rebuildForm) renderForm();
    else renderFormErrors();
    const dirty = isDirty();
    $("dirty").textContent = dirty ? "● modifiche non salvate" : "";
    $("btn-save").disabled = errs.length > 0 || !dirty;
    const has = selected >= 0;
    $("btn-dup").disabled = !has;
    $("btn-del").disabled = !has;
    $("btn-up").disabled = !has || selected === 0;
    $("btn-down").disabled = !has || selected >= show.events.length - 1;
}

function describe(ev) {
    // Tolerant describe: describeEvent can show "undefined" for half-edited events, fine for a draft.
    const m = EVENT_TYPES[ev.type];
    if (!m) return "?";
    switch (ev.type) {
        case "level": return m.label + " " + ev.value;
        case "power": return m.label + " " + (ev.on ? "ON" : "OFF") + (ev.on && ev.level !== undefined ? " → " + ev.level : "");
        case "chaos": case "amazonia": case "bagai": return m.label + " " + (ev.on ? "ON" : "OFF");
        case "audio_play": return m.label + " " + (ev.file || "(nessun file)") + " (" + (ev.mode === "replace" ? "sostituisci" : "sovrapponi") + (ev.loop ? ", loop" : "") + ")";
        case "audio_volume": return m.label + " " + (ev.file || "tutti gli audio") + " → " + ev.volume;
        case "glitch": return m.label + (ev.strength === "soft" ? " debole" : " forte") + " (" +
            (ev.duration === undefined ? (ev.strength === "soft" ? GLITCH_SOFT_DEF : GLITCH_SECS.def) : ev.duration) + " s)";
        case "bar": return m.label + " " + ev.bar + " → " + ev.value;
        case "bar_release": return ev.bar === 0 ? "RILASCIA TUTTE LE BARRE" : m.label + " " + ev.bar;
        case "video_play": return m.label + " " + (ev.file || "(nessun file)") + (ev.muted ? " (muto)" : "") +
            (ev.end === "hold" ? " (resta nero)" : "");
        case "image_show": return m.label + " " + (ev.file || "(nessun file)");
        case "slideshow": {
            const n = Array.isArray(ev.files) ? ev.files.length : 0;
            return m.label + " " + n + (n === 1 ? " immagine" : " immagini") + " ogni " + ev.interval + " s";
        }
        case "fade_black": return m.label + " (" + (ev.duration === undefined ? FADE_BLACK_SECS.def : ev.duration) + " s)";
        case "intermission": return m.label + " " + (ev.minutes === undefined ? INTERMISSION_MIN.def : ev.minutes) +
            " min — " + (ev.file || "(nessuna immagine)") + (ev.audio ? " + ♪ " + ev.audio : "");
        default: return m.label;
    }
}

function renderList() {
    const list = $("event-list");
    list.textContent = "";
    show.events.forEach((ev, i) => {
        const bad = errorsByIndex.has(i);
        const linked = ev.with_prev === true;
        const row = el("div", "event-row" + (i === selected ? " sel" : "") + (bad ? " bad" : "") + (linked ? " linked" : ""));
        tid(row, "event-row");
        row.dataset.index = i;
        row.appendChild(el("span", "idx", String(i + 1)));
        row.appendChild(el("span", "badge t-" + ev.type, ev.type));
        row.appendChild(el("span", "desc", (linked ? "↳ + " : "") + describe(ev)));
        if (ev.label) row.appendChild(el("span", "lbl", ev.label));
        if (bad) row.appendChild(tid(el("span", "err", errorsByIndex.get(i).join("; ")), "row-error"));
        row.addEventListener("click", () => { selected = i; refresh(true); });
        list.appendChild(row);
    });
    if (!show.events.length) list.appendChild(el("div", "lbl", "Nessun evento. Scegli un tipo e premi Aggiungi."));
    const sel = list.querySelector(".sel");
    if (sel && sel.scrollIntoView) sel.scrollIntoView({ block: "nearest" });
}

// ---------------------------------------------------------------- form
function stopPreview() {
    if (preview) {
        try { preview.pause(); preview.removeAttribute("src"); preview.load(); } catch (e) { /* ignore */ }
        preview = null;
    }
}

function field(labelText, control) {
    const f = el("div", "field");
    f.appendChild(el("label", "", labelText));
    f.appendChild(control);
    return f;
}

// Edit helper: mutate the event then refresh list/validation (form kept as is).
function edit(fn) {
    const ev = show.events[selected];
    if (!ev) return;
    fn(ev);
    refresh(false);
}

function fileSelect(ev, kind) {
    const sel = el("select");
    tid(sel, "f-file");
    const names = filesOf(kind);
    const cur = ev.file || "";
    if (!names.length && !cur) sel.appendChild(new Option("(nessun file " + kind + " in media/)", ""));
    if (cur && !names.includes(cur)) sel.appendChild(new Option(cur + " (mancante)", cur));
    if (!cur && names.length) sel.appendChild(new Option("-- scegli --", ""));
    names.forEach((n) => sel.appendChild(new Option(n, n)));
    sel.value = cur;
    sel.addEventListener("change", () => {
        stopPreview();
        edit((e) => { e.file = sel.value; });
        renderPreview(); // refresh image preview / audio button for the new file
    });
    return sel;
}

const mmss = (s) => {
    s = Math.max(0, Math.round(s));
    return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
};

// Duration of a media audio file (metadata only), cached; calls back when known.
function audioDuration(file, cb) {
    if (durations.has(file)) { cb(durations.get(file)); return; }
    const a = new Audio();
    a.preload = "metadata";
    const done = (d) => {
        durations.set(file, d);
        try { a.removeAttribute("src"); a.load(); } catch (e) { /* ignore */ }
        cb(d);
    };
    a.addEventListener("loadedmetadata", () => done(a.duration));
    a.addEventListener("error", () => done(NaN));
    a.src = "/media/" + encodeURIComponent(file);
}

// INTERVALLO: optional audio that ENDS `audio_before` seconds before the countdown ends.
function intermissionAudioFields(form, ev) {
    const sel = el("select"); tid(sel, "f-iv-audio");
    const names = filesOf("audio");
    const cur = ev.audio || "";
    sel.appendChild(new Option("(nessun audio)", ""));
    if (cur && !names.includes(cur)) sel.appendChild(new Option(cur + " (mancante)", cur));
    names.forEach((n) => sel.appendChild(new Option(n, n)));
    sel.value = cur;
    sel.addEventListener("change", () => {
        edit((e) => {
            if (sel.value) {
                e.audio = sel.value;
                if (e.audio_volume === undefined) e.audio_volume = 1;
                if (e.audio_before === undefined) e.audio_before = INTERMISSION_AUDIO_BEFORE.def;
            } else { delete e.audio; delete e.audio_volume; delete e.audio_before; }
        });
        refresh(true);          // show / hide the audio fields
    });
    form.appendChild(field("AUDIO DELL'INTERVALLO (facoltativo)", sel));
    ivInfoUpdate = null;
    if (!cur) return;
    form.appendChild(field("VOLUME AUDIO (0..1)", sliderPair(
        () => (ev.audio_volume === undefined ? 1 : ev.audio_volume), (v) => edit((e) => { e.audio_volume = v; }),
        0, 1, 0.05, "f-iv-audio-volume", "f-iv-audio-volume-range", (x) => Number(x))));
    const pair = sliderPair(
        () => (ev.audio_before === undefined ? INTERMISSION_AUDIO_BEFORE.def : ev.audio_before),
        (v) => { edit((e) => { e.audio_before = v; }); if (ivInfoUpdate) ivInfoUpdate(); },
        0, 600, 1, "f-iv-audio-before", "f-iv-audio-before-range", (x) => Number(x));
    pair.querySelector("input[type=number]").max = INTERMISSION_AUDIO_BEFORE.max;
    form.appendChild(field("L'AUDIO FINISCE QUANTI SECONDI PRIMA DELLA FINE DEL COUNTDOWN", pair));
    const info = tid(el("div", "lbl", ""), "f-iv-audio-info");
    form.appendChild(info);
    const update = () => {
        const file = ev.audio;
        if (!file) return;
        if (!names.includes(file)) { info.textContent = "File audio non trovato in media/."; return; }
        audioDuration(file, (d) => {
            if (ivInfoUpdate !== update || ev.audio !== file) return;   // form changed meanwhile
            if (!Number.isFinite(d)) { info.textContent = "Durata dell'audio non leggibile."; return; }
            const total = (ev.minutes === undefined ? INTERMISSION_MIN.def : Number(ev.minutes) || 0) * 60;
            const before = Number(ev.audio_before) || 0;
            const start = intermissionAudioStart(total / 60, d, before);
            let t = "Audio di " + mmss(d) + ". ";
            if (before >= total) t += "Finirebbe prima che il countdown cominci: non verrà riprodotto.";
            else if (start >= 0) t += "Parte quando il timer segna " + mmss(total - start) +
                " e finisce quando segna " + mmss(before) + ".";
            else t += "È più lungo del tempo disponibile: parte subito con il countdown, già avanzato di " +
                mmss(-start) + ", e finisce quando il timer segna " + mmss(before) + ".";
            info.textContent = t;
        });
    };
    ivInfoUpdate = update;
    update();
}

// Slideshow: ordered list of images (↑ ↓ ✕) + a select to append one.
function slideFiles(ev) {
    const wrap = el("div");
    const files = Array.isArray(ev.files) ? ev.files : [];
    const names = filesOf("image");
    const move = (i, d) => {
        edit((e) => { const f = e.files.slice(); const [x] = f.splice(i, 1); f.splice(i + d, 0, x); e.files = f; });
        refresh(true);
    };
    files.forEach((f, i) => {
        const row = tid(el("div", "inline slide-item"), "f-slide-item");
        row.appendChild(el("span", "idx", String(i + 1) + "."));
        row.appendChild(el("span", names.includes(f) ? "" : "missing", f + (names.includes(f) ? "" : " (mancante)")));
        const up = tid(el("button", "", "↑"), "f-slide-up"); up.disabled = i === 0;
        up.addEventListener("click", () => move(i, -1));
        const dn = tid(el("button", "", "↓"), "f-slide-down"); dn.disabled = i === files.length - 1;
        dn.addEventListener("click", () => move(i, +1));
        const del = tid(el("button", "", "✕"), "f-slide-del");
        del.addEventListener("click", () => { edit((e) => { e.files = e.files.filter((_, j) => j !== i); }); refresh(true); });
        row.appendChild(up); row.appendChild(dn); row.appendChild(del);
        wrap.appendChild(row);
    });
    if (!files.length) wrap.appendChild(el("div", "missing", "Nessuna immagine scelta."));
    const add = el("select"); tid(add, "f-slide-add");
    add.appendChild(new Option(names.length ? "+ aggiungi immagine..." : "(nessuna immagine in media/)", ""));
    names.forEach((n) => add.appendChild(new Option(n, n)));
    add.addEventListener("change", () => {
        if (!add.value) return;
        const v = add.value;
        edit((e) => { e.files = (Array.isArray(e.files) ? e.files : []).concat([v]); });
        refresh(true);
    });
    wrap.appendChild(add);
    return wrap;
}

function sliderPair(get, set, min, max, step, tidNum, tidRange, parse) {
    const wrap = el("div", "inline");
    const range = el("input"); range.type = "range"; range.min = min; range.max = max; range.step = step;
    const num = el("input"); num.type = "number"; num.min = min; num.max = max; num.step = step;
    tid(range, tidRange); tid(num, tidNum);
    range.value = num.value = get();
    range.addEventListener("input", () => { num.value = range.value; set(parse(range.value)); });
    num.addEventListener("input", () => {
        if (num.value !== "" && Number.isFinite(Number(num.value))) range.value = num.value;
        set(num.value === "" ? null : parse(num.value));
    });
    wrap.appendChild(range); wrap.appendChild(num);
    return wrap;
}

function onOff(ev) {
    const wrap = el("div", "inline");
    [["ON", true], ["OFF", false]].forEach(([txt, val]) => {
        const lab = el("label", "inline");
        const r = el("input"); r.type = "radio"; r.name = "f-on"; r.checked = ev.on === val;
        tid(r, "f-on");
        r.dataset.value = val ? "on" : "off";
        r.addEventListener("change", () => {
            if (!r.checked) return;
            edit((e) => {
                e.on = val;
                // POWER: the level field exists only for ON (v0.99f)
                if (e.type === "power") { if (val) { if (e.level === undefined) e.level = 30; } else delete e.level; }
            });
            if (ev.type === "power") refresh(true);
        });
        lab.appendChild(r); lab.appendChild(document.createTextNode(" " + txt));
        wrap.appendChild(lab);
    });
    return wrap;
}

function renderForm() {
    stopPreview();
    ivInfoUpdate = null;
    const form = $("ed-form");
    form.textContent = "";
    const ev = show.events[selected];
    if (!ev) { form.appendChild(el("h2", "", "Nessun evento selezionato")); return; }
    form.appendChild(el("h2", "", "CUE " + (selected + 1) + " - " + (EVENT_TYPES[ev.type] ? EVENT_TYPES[ev.type].label : ev.type)));
    const errBox = tid(el("div", "form-errors"), "form-errors");
    errBox.id = "form-errors";
    form.appendChild(errBox);

    const kind = EVENT_TYPES[ev.type] && EVENT_TYPES[ev.type].kind;
    if (ev.type === "level") {
        form.appendChild(field("LIVELLO (1..100)", sliderPair(
            () => ev.value, (v) => edit((e) => { e.value = v; }), 1, 100, 1, "f-value", "f-value-range", (x) => Number(x))));
    }
    if (ev.type === "bar" || ev.type === "bar_release") {
        const sel = el("select"); tid(sel, "f-bar");
        if (ev.type === "bar_release") sel.appendChild(new Option("tutte", "0"));
        for (let n = 1; n <= 7; n++) sel.appendChild(new Option(String(n), String(n)));
        sel.value = String(ev.bar);
        sel.addEventListener("change", () => edit((e) => { e.bar = Number(sel.value); }));
        form.appendChild(field("BARRA (1 = sinistra)", sel));
    }
    if (ev.type === "bar") {
        form.appendChild(field("VALORE (0..100)", sliderPair(
            () => ev.value, (v) => edit((e) => { e.value = v; }), 0, 100, 1, "f-value", "f-value-range", (x) => Number(x))));
    }
    if (ev.type === "power" || ev.type === "chaos" || ev.type === "amazonia" || ev.type === "bagai") form.appendChild(field("STATO", onOff(ev)));
    if (ev.type === "power" && ev.on) {
        form.appendChild(field("LIVELLO ALL'ACCENSIONE (1..100)", sliderPair(
            () => (ev.level === undefined ? 30 : ev.level), (v) => edit((e) => { e.level = v; }),
            1, 100, 1, "f-power-level", "f-power-level-range", (x) => Number(x))));
        form.appendChild(field("EFFETTO", el("div", "",
            "Riaccende i grafici portandoli al livello indicato; compare la scritta verde CONNECTED per 6 secondi.")));
    }
    if (ev.type === "disconnect") form.appendChild(field("EFFETTO", el("div", "",
        "Mostra i grafici in modalità DISCONNECTED (power off) e toglie video e immagini. L'audio continua.")));
    if (ev.type === "slideshow") {
        form.appendChild(field("IMMAGINI (in ordine)", slideFiles(ev)));
        form.appendChild(field("CICLA OGNI (secondi)", sliderPair(
            () => (ev.interval === undefined ? SLIDE_INTERVAL.def : ev.interval), (v) => edit((e) => { e.interval = v; }),
            SLIDE_INTERVAL.min, 60, 0.5, "f-interval", "f-interval-range", (x) => Number(x))));
        form.appendChild(field("EFFETTO", el("div", "",
            "Mostra le immagini a schermo intero (come IMMAGINE), una dopo l'altra in ciclo. " +
            "Continua finché arriva FINE SLIDESHOW o un altro evento di visualizzazione.")));
    }
    if (ev.type === "slideshow_stop") form.appendChild(field("EFFETTO", el("div", "",
        "Chiude lo slideshow (o l'immagine) e torna ai grafici.")));
    if (ev.type === "fade_black") {
        form.appendChild(field("DURATA DELLA SFUMATURA (secondi)", sliderPair(
            () => (ev.duration === undefined ? FADE_BLACK_SECS.def : ev.duration), (v) => edit((e) => { e.duration = v; }),
            FADE_BLACK_SECS.min, 20, 0.5, "f-duration", "f-duration-range", (x) => Number(x))));
        form.appendChild(field("EFFETTO", el("div", "",
            "Lo schermo sfuma fino al nero completo (sopra grafici, video e immagini). Resta nero finché " +
            "arriva un evento di visualizzazione (livello, power, immagine, slideshow, video ▶, ...). L'audio continua.")));
    }
    if (ev.type === "outage") {
        form.appendChild(field("EFFETTO", el("div", "",
            "Guasto elettrico di 10 secondi (da usare dopo DISCONNECTED): POWER OUTAGE, sfarfallio, scariche, " +
            "spegnimento a tubo catodico, poi entra il gruppo di continuità (UPS ONLINE) e lo schermo si " +
            "riaccende sui grafici ancora in DISCONNECTED (mai CONNECTED). Toglie video e immagini; l'audio continua.")));
    }
    if (ev.type === "audio_volume") {
        const sel = el("select"); tid(sel, "f-av-file");
        const names = filesOf("audio");
        const cur = ev.file || "";
        sel.appendChild(new Option("(tutti gli audio in corso)", ""));
        if (cur && !names.includes(cur)) sel.appendChild(new Option(cur + " (mancante)", cur));
        names.forEach((n) => sel.appendChild(new Option(n, n)));
        sel.value = cur;
        sel.addEventListener("change", () => edit((e) => { if (sel.value) e.file = sel.value; else delete e.file; }));
        form.appendChild(field("AUDIO", sel));
        form.appendChild(field("NUOVO VOLUME (0..1)", sliderPair(
            () => (ev.volume === undefined ? 0.5 : ev.volume), (v) => edit((e) => { e.volume = v; }),
            0, 1, 0.05, "f-volume", "f-volume-range", (x) => Number(x))));
        form.appendChild(field("EFFETTO", el("div", "",
            "Cambia subito (senza dissolvenza) il volume dell'audio scelto che sta già suonando, senza farlo " +
            "ripartire. Se non è in corso non succede nulla. Con Indietro torna il volume di prima.")));
    }
    if (ev.type === "glitch") {
        const str = el("select"); tid(str, "f-glitch-strength");
        str.appendChild(new Option("Forte", "strong"));
        str.appendChild(new Option("Debole (più breve e leggero)", "soft"));
        str.value = ev.strength === "soft" ? "soft" : "strong";
        str.addEventListener("change", () => {
            edit((e) => {
                // the duration follows the strength while it is still the other one's default
                if (str.value === "soft") {
                    e.strength = "soft";
                    if (e.duration === undefined || e.duration === GLITCH_SECS.def) e.duration = GLITCH_SOFT_DEF;
                } else {
                    delete e.strength;
                    if (e.duration === undefined || e.duration === GLITCH_SOFT_DEF) e.duration = GLITCH_SECS.def;
                }
            });
            refresh(true);
        });
        form.appendChild(field("INTENSITÀ", str));
        form.appendChild(field("DURATA (secondi)", sliderPair(
            () => (ev.duration === undefined ? (ev.strength === "soft" ? GLITCH_SOFT_DEF : GLITCH_SECS.def) : ev.duration), (v) => edit((e) => { e.duration = v; }),
            GLITCH_SECS.min, GLITCH_SECS.max, 0.1, "f-duration", "f-duration-range", (x) => Number(x))));
        form.appendChild(field("EFFETTO", el("div", "",
            "Disturbo digitale breve sopra tutto quello che c'è a schermo (grafici, occhio di BAGAI, video, " +
            "immagini): strappi orizzontali, colori sballati, neve, linee. Debole: poche righe sottili e " +
            "trasparenti, piccoli scatti e colori appena alterati, mai fotogrammi neri o invertiti. " +
            "Poi tutto torna com'era. " +
            "Non cambia lo stato dello show; l'audio continua.")));
    }
    if (kind) form.appendChild(field(ev.type === "intermission" ? "IMMAGINE (in alto)" : "FILE (" + kind + ")",
        fileSelect(ev, kind)));
    if (ev.type === "intermission") {
        form.appendChild(field("DURATA DEL COUNTDOWN (minuti)", sliderPair(
            () => (ev.minutes === undefined ? INTERMISSION_MIN.def : ev.minutes),
            (v) => { edit((e) => { e.minutes = v; }); if (ivInfoUpdate) ivInfoUpdate(); },
            0.5, 60, 0.5, "f-minutes", "f-minutes-range", (x) => Number(x))));
        intermissionAudioFields(form, ev);
        form.appendChild(field("EFFETTO", el("div", "",
            "Spariscono tutte le grafiche (anche video e immagini): 3 secondi di nero, poi l'immagine in alto, " +
            "la scritta INTERVALLO e il countdown. Al 30% del tempo INTERVALLO diventa STIAMO PER RICOMINCIARE " +
            "(lampeggia nero/rosso, anche il timer); al 10% il timer resta rosso. A zero sfuma a nero e resta " +
            "nero fino al cue successivo. L'audio continua. L'audio facoltativo dell'intervallo parte da solo " +
            "in modo da finire il numero di secondi scelto prima della fine del countdown.")));
    }
    if (ev.type === "audio_play") {
        const mode = el("select"); tid(mode, "f-mode");
        mode.appendChild(new Option("Sovrapponi (overlay)", "overlay"));
        mode.appendChild(new Option("Sostituisci (ferma gli altri audio)", "replace"));
        mode.value = ev.mode === "replace" ? "replace" : "overlay";
        mode.addEventListener("change", () => edit((e) => { e.mode = mode.value; }));
        form.appendChild(field("MODALITA", mode));
    }
    if (ev.type === "audio_play" || ev.type === "video_play") {
        form.appendChild(field("VOLUME (0..1)", sliderPair(
            () => (ev.volume === undefined ? 1 : ev.volume), (v) => {
                edit((e) => { e.volume = v; });
                if (preview && v !== null) preview.volume = clampVolume(v);   // heard at once
            },
            0, 1, 0.05, "f-volume", "f-volume-range", (x) => Number(x))));
    }
    if (ev.type === "audio_play") {
        const lab = el("label", "inline");
        const cb = el("input"); cb.type = "checkbox"; cb.checked = !!ev.loop; tid(cb, "f-loop");
        cb.addEventListener("change", () => edit((e) => { e.loop = cb.checked; }));
        lab.appendChild(cb); lab.appendChild(document.createTextNode(" Loop"));
        form.appendChild(field("RIPETIZIONE", lab));
        const mlab = el("label", "inline");
        const mcb = el("input"); mcb.type = "checkbox"; mcb.checked = ev.mouth !== false; tid(mcb, "f-mouth");
        mcb.addEventListener("change", () => edit((e) => { if (mcb.checked) delete e.mouth; else e.mouth = false; }));
        mlab.appendChild(mcb); mlab.appendChild(document.createTextNode(" anima BAGAI (voce)"));
        form.appendChild(field("BOCCA", mlab));
    }
    if (ev.type === "video_play") {
        const vlab = el("label", "inline");
        const vcb = el("input"); vcb.type = "checkbox"; vcb.checked = ev.muted === true; tid(vcb, "f-video-muted");
        vcb.addEventListener("change", () => edit((e) => { if (vcb.checked) e.muted = true; else delete e.muted; }));
        vlab.appendChild(vcb); vlab.appendChild(document.createTextNode(" senza audio (l'audio in corso resta in sottofondo)"));
        form.appendChild(field("AUDIO DEL VIDEO", vlab));
        const vend = el("select"); tid(vend, "f-video-end");
        vend.appendChild(new Option("Si chiude e torna ai KPI", "close"));
        vend.appendChild(new Option("Resta lo schermo nero (attende la prossima azione)", "hold"));
        vend.value = ev.end === "hold" ? "hold" : "close";
        vend.addEventListener("change", () => edit((e) => { if (vend.value === "hold") e.end = "hold"; else delete e.end; }));
        form.appendChild(field("AL TERMINE DEL VIDEO", vend));
    }
    if (kind === "audio" || kind === "image") {
        const box = el("div", "field preview"); box.id = "preview-box";
        form.appendChild(box);
    }

    // Cue group: fire together with the previous event (not available on the first one).
    const wlab = el("label", "inline");
    const wcb = el("input"); wcb.type = "checkbox"; wcb.checked = ev.with_prev === true; tid(wcb, "f-with-prev");
    wcb.disabled = selected === 0;
    wcb.addEventListener("change", () => edit((e) => { if (wcb.checked) e.with_prev = true; else delete e.with_prev; }));
    wlab.appendChild(wcb);
    wlab.appendChild(document.createTextNode(selected === 0
        ? " insieme al precedente (non disponibile sul primo evento)"
        : " insieme al precedente (parte con la stessa freccia →)"));
    form.appendChild(field("LANCIO", wlab));

    const label = el("input"); label.type = "text"; label.value = ev.label || ""; tid(label, "f-label");
    label.addEventListener("input", () => edit((e) => { if (label.value) e.label = label.value; else delete e.label; }));
    form.appendChild(field("LABEL (visibile in regia)", label));
    const notes = el("textarea"); notes.rows = 3; notes.value = ev.notes || ""; tid(notes, "f-notes");
    notes.addEventListener("input", () => edit((e) => { if (notes.value) e.notes = notes.value; else delete e.notes; }));
    form.appendChild(field("NOTE (solo regia)", notes));

    renderPreview();
    renderFormErrors();
}

// Image thumbnail / audio preview button (only for existing media).
function renderPreview() {
    const box = $("preview-box");
    if (!box) return;
    box.textContent = "";
    const ev = show.events[selected];
    if (!ev || !ev.file || !media.some((m) => m.name === ev.file)) return;
    const url = "/media/" + encodeURIComponent(ev.file);
    if (ev.type === "image_show") {
        const img = el("img"); img.src = url; img.alt = ev.file;
        box.appendChild(img);
    } else if (ev.type === "audio_play") {
        const b = tid(el("button", "", "▶ Anteprima audio"), "btn-preview-audio");
        b.addEventListener("click", () => {
            if (preview) { stopPreview(); b.textContent = "▶ Anteprima audio"; return; }
            preview = new Audio(url);
            preview.volume = clampVolume(ev.volume);
            preview.onended = () => { stopPreview(); b.textContent = "▶ Anteprima audio"; };
            preview.play().catch(() => { stopPreview(); b.textContent = "▶ Anteprima audio"; });
            b.textContent = "■ Ferma anteprima";
        });
        box.appendChild(b);
    }
}

function renderFormErrors() {
    const box = $("form-errors");
    if (!box) return;
    const errs = errorsByIndex.get(selected) || [];
    box.textContent = errs.join("\n");
    box.style.whiteSpace = "pre-wrap";
}

// ---------------------------------------------------------------- toolbar
function insertAt(i, ev) {
    show.events.splice(i, 0, ev);
    selected = i;
    refresh(true);
}
$("add-type").addEventListener("keydown", (e) => e.stopPropagation());
Object.keys(EVENT_TYPES).forEach((t) => $("add-type").appendChild(new Option(EVENT_TYPES[t].label + " (" + t + ")", t)));
$("btn-add").addEventListener("click", () => insertAt(selected + 1, defaultEvent($("add-type").value)));
$("btn-dup").addEventListener("click", () => {
    if (selected < 0) return;
    const copy = JSON.parse(JSON.stringify(show.events[selected]));
    copy.id = newEventId();
    insertAt(selected + 1, copy);
});
$("btn-del").addEventListener("click", () => {
    if (selected < 0) return;
    show.events.splice(selected, 1);
    selected = Math.min(selected, show.events.length - 1);
    refresh(true);
});
function move(d) {
    const j = selected + d;
    if (selected < 0 || j < 0 || j >= show.events.length) return;
    [show.events[selected], show.events[j]] = [show.events[j], show.events[selected]];
    selected = j;
    refresh(true);
}
$("btn-up").addEventListener("click", () => move(-1));
$("btn-down").addEventListener("click", () => move(1));
$("title").addEventListener("input", () => { show.title = $("title").value; refresh(false); });

// ---------------------------------------------------------------- save
function setResult(text, cls) {
    const r = $("save-result");
    r.textContent = text;
    r.className = cls || "";
}

async function save() {
    const errs = validateShow(show);
    if (errs.length) {
        setResult("Impossibile salvare: correggi gli errori.", "err");
        return { ok: false, errors: errs };
    }
    setResult("Salvataggio...", "");
    try {
        const r = await fetch("/api/show", {
            method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(show),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) {
            const lines = (j.errors || []).map((e) => "cue " + (e.index + 1) + (e.id ? " (" + e.id + ")" : "") + ": " + e.errors.join("; "));
            setResult("Errore " + r.status + ":\n" + (lines.join("\n") || j.error || "salvataggio rifiutato"), "err");
            return { ok: false, status: r.status, body: j };
        }
        savedSnapshot = snapshot();
        const w = j.warnings || [];
        setResult("Salvato." + (w.length ? "\nAttenzione:\n" + w.join("\n") : ""), w.length ? "warn" : "ok");
        ch.postMessage({ type: "cmd", cmd: "reload" });
        refresh(false);
        return { ok: true, warnings: w };
    } catch (e) {
        setResult("Errore di rete: " + e.message, "err");
        return { ok: false, error: e.message };
    }
}
$("btn-save").addEventListener("click", save);
document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (!$("btn-save").disabled) save();
    }
});

window.addEventListener("beforeunload", (e) => {
    if (isDirty()) { e.preventDefault(); e.returnValue = ""; }
});

window.__editor = {
    get show() { return show; },
    get dirty() { return isDirty(); },
    save,
};

load();
