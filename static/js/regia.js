// Regia (operator console) — /regia
// Talks to the stage (/) over BroadcastChannel "viz-show" (see GENIE/05-show.md §5, §7).
//
// Test hooks:
//   window.__regia = { status, show, send(cmd) }
//   data-testid: conn, fps, engine, render-paused, audio-warning, show-error,
//     cue-list, cue-row (data-index; classes done/last/next/sel), now-card, next-card,
//     media-panel, error-log, btn-prev, btn-next, btn-goto, btn-stop-media,
//     btn-reload, btn-open-stage, link-editor, modal-ok, modal-cancel,
//     bars-panel, bar-btn (data-bar 1..7; class "sel" on the selected one), bar-held (data-bar;
//     text = held value or "—"), bar-value, bar-slider, bar-set, bar-release, bar-release-all
//   ids: cursor, show-title, fps-min, media-audio, media-video, modal
//
// DOM cost: status arrives every 250 ms, so every render step compares against a
// cached value and touches the DOM only when something actually changed. The cue
// list is built once per show; later only the CSS classes of 2-3 rows change.

import { EVENT_TYPES, describeEvent, isLinked, groupBounds } from "/static/js/show/state.js";

const $ = (id) => document.getElementById(id);
const CONN_TIMEOUT_MS = 2000;

const ch = new BroadcastChannel("viz-show");
const reg = { status: null, show: { title: "", events: [] }, send };
window.__regia = reg;

let lastStatusAt = 0;
let selected = null;          // index of the cue selected by click
let rows = [];                // cue row elements
const cache = {};             // key -> last rendered value (avoid redundant DOM writes)

function send(cmd) {
    // cmd may be a string ("next") or a full object ({cmd:"goto", index:3})
    const msg = typeof cmd === "string" ? { type: "cmd", cmd } : { type: "cmd", ...cmd };
    ch.postMessage(msg);
}

// Set textContent / className only when the value changed.
function setText(el, v) {
    v = String(v);
    if (el._t !== v) { el._t = v; el.textContent = v; }
}
function setHidden(el, hidden) {
    if (el.hidden !== hidden) el.hidden = hidden;
}
function setClass(el, name, on) {
    if (el.classList.contains(name) !== on) el.classList.toggle(name, on);
}
function fmtTime(s) {
    if (!Number.isFinite(s)) return "--:--";
    s = Math.max(0, Math.floor(s));
    return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
}
function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
}

// ---------------------------------------------------------------- show / cue list
async function loadShow() {
    try {
        const r = await fetch("/api/show", { cache: "no-store" });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || r.status);
        reg.show = j;
    } catch (e) {
        reg.show = { title: "", events: [] };
        logLocal("Impossibile leggere /api/show: " + e.message);
    }
    buildCueList();
    renderCursor(true);
}

function buildCueList() {
    const list = $("cuelist");
    list.textContent = "";
    rows = [];
    const frag = document.createDocumentFragment();
    (reg.show.events || []).forEach((ev, i) => {
        const row = el("div", "cue-row" + (isLinked(ev) ? " linked" : ""));
        row.dataset.testid = "cue-row";
        row.setAttribute("data-testid", "cue-row");
        row.dataset.index = i;
        row.appendChild(el("span", "idx", String(i + 1)));
        const type = ev && EVENT_TYPES[ev.type] ? ev.type : "?";
        row.appendChild(el("span", "badge t-" + type, type));
        row.appendChild(el("span", "desc", (isLinked(ev) ? "↳ + " : "") + describeEvent(ev)));
        if (ev && ev.label) row.appendChild(el("span", "lbl", ev.label));
        frag.appendChild(row);
        rows.push(row);
    });
    list.appendChild(frag);
    if (selected !== null && selected >= rows.length) selected = null;
    cache.cursor = undefined; cache.sel = undefined;
}

// Event delegation: one listener for the whole list.
$("cuelist").addEventListener("click", (e) => {
    const row = e.target.closest(".cue-row");
    if (!row) return;
    selected = Number(row.dataset.index);
    renderCursor(true);
});

function cursorNow() { return reg.status ? reg.status.cursor : 0; }

function renderCursor(force) {
    const cur = cursorNow();
    const key = cur + "|" + selected + "|" + rows.length;
    if (!force && cache.cursorKey === key) return;
    cache.cursorKey = key;
    rows.forEach((row, i) => {
        setClass(row, "done", i < cur);
        setClass(row, "last", i === cur - 1);
        setClass(row, "next", i === cur);
        setClass(row, "sel", i === selected);
    });
    // keep the NEXT cue in view (a little context above it)
    const nextRow = rows[cur] || rows[cur - 1];
    if (nextRow && cache.scrolledTo !== cur) {
        cache.scrolledTo = cur;
        const list = $("cuelist");
        list.scrollTop = Math.max(0, nextRow.offsetTop - list.clientHeight / 3);
    }
    $("btn-goto").disabled = selected === null;
    renderCards(cur);
}

// ORA / PROSSIMO show a whole cue group (events fired by one arrow press).
function fillCard(card, title, idx, ev, group) {
    const key = title + "|" + idx + "|" + (group ? JSON.stringify(group) : (ev ? JSON.stringify(ev) : ""));
    if (card._k === key) return;
    card._k = key;
    card.textContent = "";
    card.appendChild(el("h2", "", title + (ev ? " - cue " + (idx + 1) : "")));
    if (!ev) {
        card.appendChild(el("div", "big", title === "PROSSIMO" ? "(fine show)" : "(nessun cue eseguito)"));
        return;
    }
    const g = group && group.length ? group : [ev];
    card.appendChild(el("div", "big", g.map(describeEvent).join("  +  ")));
    g.forEach((e) => {
        if (e.label) card.appendChild(el("div", "lbl", e.label));
        if (e.notes) card.appendChild(el("div", "notes", e.notes));
    });
}
function renderCards(cur) {
    const evs = reg.show.events || [];
    let nowG = null, nextG = null, nowIdx = cur - 1;
    if (cur > 0) { const b = groupBounds(evs, cur - 1); nowIdx = b[0]; nowG = evs.slice(b[0], cur); }
    if (cur < evs.length) { const b = groupBounds(evs, cur); nextG = evs.slice(cur, b[1]); }
    fillCard($("now-card"), "ORA", nowIdx, nowG ? nowG[0] : null, nowG);
    fillCard($("next-card"), "PROSSIMO", cur, nextG ? nextG[0] : null, nextG);
}

// ---------------------------------------------------------------- status rendering
function renderStatus(s) {
    // stage connection
    renderConn(true);

    setText($("fps"), Number.isFinite(s.fps) ? s.fps.toFixed(0) : "--");
    setClass($("fps"), "low", Number.isFinite(s.fps) && s.fps < 25);
    setText($("fps-min"), Number.isFinite(s.fpsMin) ? s.fpsMin.toFixed(0) : "--");
    setText($("cursor"), s.cursor + " / " + s.total);
    setText($("show-title"), s.title || "(senza titolo)");
    const e = s.engine || {};
    setText($("engine"), "L " + Math.round((e.level || 0) * 100) + "  P " + (e.power > 0.5 ? "ON" : "OFF") +
        "  C " + (e.chaos > 0.5 ? "ON" : "OFF") + "  A " + (e.amazon > 0.5 ? "ON" : "OFF") +
        "  B " + (e.bagai > 0.5 ? "ON" : "OFF"));
    setHidden($("audio-warning"), s.audioUnlocked !== false);
    setHidden($("render-paused"), !s.renderPaused);
    setHidden($("render-ok"), !!s.renderPaused);
    const se = $("show-error");
    setHidden(se, !s.showError);
    if (s.showError) setText(se, "Errore show: " + s.showError);

    renderCursor(false);
    renderBarHold(e.barHold);
    renderMedia(s);
    renderErrors(s.errors || []);

    // refetch the cue list if the stage's show changed under us
    if (cache.total !== s.total || cache.title !== s.title) {
        const first = cache.total === undefined;
        cache.total = s.total; cache.title = s.title;
        if (first || s.total !== (reg.show.events || []).length || s.title !== reg.show.title) loadShow();
    }
}

function renderConn(connected) {
    const c = $("conn");
    setText(c, connected ? "connesso" : "non connesso");
    setClass(c, "ok", connected);
    setClass(c, "bad", !connected);
    if (!connected) {
        setText($("fps"), "--");
        setClass($("fps"), "low", false);
    }
}

// Media panel: rebuild only when the set of voices changes; update times/bars in place.
function renderMedia(s) {
    const audio = s.audio || [];
    const aKey = audio.map((a) => a.cueId + ":" + a.file + ":" + !!a.blocked).join("|");
    const aBox = $("media-audio");
    if (cache.aKey !== aKey) {
        cache.aKey = aKey;
        aBox.textContent = "";
        if (!audio.length) aBox.appendChild(el("div", "media-line", "Audio: nessuno"));
        audio.forEach((a) => {
            const line = el("div", "media-line");
            line.appendChild(el("span", a.blocked ? "blocked" : "", "AUDIO " + a.file + (a.loop ? " (loop)" : "") +
                (a.blocked ? " — BLOCCATO: clicca sul palco" : "") + " "));
            line.appendChild(el("span", "tm"));
            const bar = el("div", "bar"); bar.appendChild(el("i"));
            line.appendChild(bar);
            aBox.appendChild(line);
        });
    }
    audio.forEach((a, i) => {
        const line = aBox.children[i];
        if (!line || !line.querySelector) return;
        setText(line.querySelector(".tm"), fmtTime(a.t) + " / " + fmtTime(a.dur));
        setBar(line.querySelector(".bar > i"), a.t, a.dur);
    });

    const v = s.video;
    const vBox = $("media-video");
    const vKey = v ? v.cueId + ":" + v.file + ":" + !!v.muted + ":" + !!v.silent + ":" + !!v.ended : "";
    if (cache.vKey !== vKey) {
        cache.vKey = vKey;
        vBox.textContent = "";
        if (!v) vBox.appendChild(el("div", "media-line", "Video: nessuno"));
        else {
            const line = el("div", "media-line");
            line.appendChild(el("span", v.muted ? "blocked" : "", "VIDEO " + v.file +
                (v.muted ? " — SENZA AUDIO: clicca sul palco" : "") + (v.silent ? " (muto)" : "") +
                (v.ended ? " — FINITO: schermo nero, in attesa" : "") + " "));
            line.appendChild(el("span", "tm"));
            const bar = el("div", "bar"); bar.appendChild(el("i"));
            line.appendChild(bar);
            vBox.appendChild(line);
        }
    }
    if (v && vBox.firstChild) {
        setText(vBox.querySelector(".tm"), fmtTime(v.t) + " / " + fmtTime(v.dur));
        setBar(vBox.querySelector(".bar > i"), v.t, v.dur);
    }

    // screen: blackout effect / black / slideshow / image (null = dashboard)
    const sc = s.screen || {}, st = s.state || {};
    let txt = "";
    if (sc.outage) txt = "BLACKOUT in corso (" + sc.outage + ")";
    else if (sc.black) txt = "NERO";
    if (sc.glitch) txt += (txt ? " · " : "") + "GLITCH";
    if (sc.intermission) {
        const iv = sc.intermission, r = Math.max(0, iv.remaining | 0);
        const clock = String(Math.floor(r / 60)).padStart(2, "0") + ":" + String(r % 60).padStart(2, "0");
        const ph = { black: "nero iniziale", count: "", warn: "STIAMO PER RICOMINCIARE", final: "ultimi secondi",
                     end: "sfuma a nero", done: "finito, nero" }[iv.phase] || iv.phase;
        txt += (txt ? " · " : "") + "INTERVALLO " + clock + (ph ? " (" + ph + ")" : "");
        if (iv.audioIn != null) {
            const a = Math.max(0, iv.audioIn | 0);
            txt += " · ♪ parte tra " + String(Math.floor(a / 60)).padStart(2, "0") + ":" + String(a % 60).padStart(2, "0");
        }
    }
    if (st.slideshow) txt += (txt ? " · " : "") + "SLIDESHOW " + (sc.slide || "-") + "/" + st.slideshow.files +
        " ogni " + st.slideshow.interval + " s" + (sc.image ? " — " + sc.image : "");
    else if (st.image) txt += (txt ? " · " : "") + "IMMAGINE " + st.image;
    const scBox = $("media-screen");
    if (cache.scKey !== txt) {
        cache.scKey = txt;
        scBox.textContent = "";
        if (txt) scBox.appendChild(el("div", "media-line", "Schermo: " + txt));
    }
}
function setBar(i, t, dur) {
    if (!i) return;
    const pct = dur > 0 ? Math.min(100, Math.max(0, (t / dur) * 100)) : 0;
    const w = pct.toFixed(1) + "%";
    if (i._w !== w) { i._w = w; i.style.width = w; }
}

// Error log: stage errors (last 20) plus a few local ones.
const localErrors = [];
function logLocal(msg) {
    localErrors.push({ ts: Date.now(), msg: "[regia] " + msg, cueId: null });
    if (localErrors.length > 20) localErrors.shift();
    cache.errKey = undefined;
    renderErrors(reg.status ? reg.status.errors || [] : []);
}
function renderErrors(errs) {
    const all = errs.concat(localErrors).slice(-20);
    const key = all.map((e) => e.ts + e.msg).join("\n");
    if (cache.errKey === key) return;
    cache.errKey = key;
    const box = $("error-log");
    box.textContent = "";
    if (!all.length) { box.appendChild(el("div", "ok", "nessun errore")); return; }
    all.slice().reverse().forEach((e) => {
        const t = new Date(e.ts).toLocaleTimeString("it-IT");
        box.appendChild(el("div", "", t + (e.cueId ? " [" + e.cueId + "] " : " ") + e.msg));
    });
}

ch.onmessage = (e) => {
    const m = e.data;
    if (!m || m.type !== "status") return;
    lastStatusAt = performance.now();
    reg.status = m;
    renderStatus(m);
};

// Connection watchdog (no status for > 2 s => stage not connected).
setInterval(() => {
    const ok = lastStatusAt > 0 && performance.now() - lastStatusAt <= CONN_TIMEOUT_MS;
    renderConn(ok);
}, 500);

// ---------------------------------------------------------------- modal (non-blocking confirm)
let modalResolve = null;
function confirmModal(text) {
    $("modal-text").textContent = text;
    $("modal").hidden = false;
    $("modal-ok").focus();
    return new Promise((res) => { modalResolve = res; });
}
function closeModal(v) {
    $("modal").hidden = true;
    if (modalResolve) { modalResolve(v); modalResolve = null; }
}
$("modal-ok").addEventListener("click", () => closeModal(true));
$("modal-cancel").addEventListener("click", () => closeModal(false));
$("modal").addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeModal(false);
});
const modalOpen = () => !$("modal").hidden;

// ---------------------------------------------------------------- buttons
$("btn-next").addEventListener("click", () => send("next"));
$("btn-prev").addEventListener("click", () => send("prev"));
$("btn-stop-media").addEventListener("click", () => send("stopAllMedia"));
$("btn-reload").addEventListener("click", () => {
    send("reload");
    setTimeout(loadShow, 400);
});
$("btn-open-stage").addEventListener("click", () => {
    window.open("/", "viz-stage");
    setTimeout(() => send("ping"), 1500);
});
$("btn-goto").addEventListener("click", async () => {
    if (selected === null) return;
    const idx = selected;
    const ev = (reg.show.events || [])[idx];
    const ok = await confirmModal("Vai al cue " + (idx + 1) + " (" + describeEvent(ev) +
        ")? Il cue selezionato diventa PROSSIMO e tutti i media in corso verranno fermati.");
    // Contract: goto(i) sets cursor = i, so the selected cue becomes the NEXT one to run.
    if (ok) send({ cmd: "goto", index: idx });
});

// ---------------------------------------------------------------- bars panel (live override)
let barSel = 1;
const barBtns = Array.from(document.querySelectorAll(".bar-btn"));
const barHeld = Array.from(document.querySelectorAll(".held"));
function selectBar(n) {
    barSel = n;
    barBtns.forEach((b) => setClass(b, "sel", Number(b.dataset.bar) === n));
}
function renderBarHold(arr) {
    barHeld.forEach((h, i) => {
        const v = Array.isArray(arr) ? arr[i] : null;
        const held = typeof v === "number";
        setText(h, held ? String(Math.round(v)) : "—");
        setClass(h, "on", held);
    });
}
function barValue() {
    const v = Math.round(Number($("bar-value").value));
    return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0;
}
barBtns.forEach((b) => b.addEventListener("click", () => selectBar(Number(b.dataset.bar))));
$("bar-slider").addEventListener("input", () => { $("bar-value").value = $("bar-slider").value; });
$("bar-value").addEventListener("input", () => { $("bar-slider").value = String(barValue()); });
$("bar-set").addEventListener("click", () => send({ cmd: "bar", bar: barSel, value: barValue() }));
$("bar-release").addEventListener("click", () => send({ cmd: "bar", bar: barSel, value: null }));
$("bar-release-all").addEventListener("click", () => send({ cmd: "bar", bar: 0, value: null }));
selectBar(1);

// ---------------------------------------------------------------- keyboard
document.addEventListener("keydown", (e) => {
    if (e.repeat || modalOpen() || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target && e.target.tagName;
    if (t === "INPUT" || t === "SELECT" || t === "TEXTAREA") return;
    if (e.key === "ArrowRight") { e.preventDefault(); send("next"); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); send("prev"); }
    else {
        const k = e.key.toLowerCase();
        if (["w", "s", "p", "l", "a", "b"].includes(k)) send({ cmd: "key", key: k });
    }
});

// ---------------------------------------------------------------- boot
renderConn(false);
renderErrors([]);
loadShow();
send("ping");
