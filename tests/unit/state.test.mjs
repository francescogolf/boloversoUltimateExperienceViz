import test from "node:test";
import assert from "node:assert/strict";
import {
    DEFAULT_STATE, RESET_LEVEL, applyEvent, computeState, clampLevel,
    describeEvent, validateEvent, validateShow, kindOf, newEventId, EVENT_TYPES, audioDrivesMouth,
} from "../../static/js/show/state.js";

const NOBARS = [null, null, null, null, null, null, null];
const S = (o = {}) => ({ ...DEFAULT_STATE, ...o });

test("defaults", () => {
    assert.deepEqual(DEFAULT_STATE, { level: 50, power: true, chaos: false, amazonia: false, bagai: false, image: null, slideshow: null, black: false, intermission: null, bars: NOBARS });
    assert.deepEqual(computeState([], 0), DEFAULT_STATE);
    assert.ok(Object.isFrozen(DEFAULT_STATE));
});

test("applyEvent does not mutate and ignores junk", () => {
    const s = S();
    const out = applyEvent(s, { type: "level", value: 10 });
    assert.notEqual(out, s);
    assert.equal(s.level, 50);
    assert.deepEqual(applyEvent(s, null), s);
    assert.deepEqual(applyEvent(s, 5), s);
    assert.deepEqual(applyEvent(s, { type: "nope" }), s);
});

test("level", () => {
    assert.equal(applyEvent(S(), { type: "level", value: 80 }).level, 80);
    assert.equal(applyEvent(S(), { type: "level", value: 500 }).level, 100);
    assert.equal(applyEvent(S(), { type: "level", value: -5 }).level, 1);
    assert.equal(applyEvent(S(), { type: "level", value: "x" }).level, 50);
    assert.equal(clampLevel(49.6), 50);
});

test("power on from off -> level 30; on when on -> unchanged", () => {
    const a = applyEvent(S({ power: false, level: 90 }), { type: "power", on: true });
    assert.equal(a.power, true);
    assert.equal(a.level, RESET_LEVEL);
    const b = applyEvent(S({ level: 90 }), { type: "power", on: true });
    assert.equal(b.level, 90);
    const c = applyEvent(S({ level: 90 }), { type: "power", on: false });
    assert.equal(c.power, false);
    assert.equal(c.level, 90);
    assert.equal(applyEvent(S(), { type: "power" }).power, true);
});

test("chaos off from on -> level 30; off when off -> unchanged; on keeps level", () => {
    const a = applyEvent(S({ chaos: true, level: 70 }), { type: "chaos", on: false });
    assert.equal(a.chaos, false);
    assert.equal(a.level, RESET_LEVEL);
    const b = applyEvent(S({ level: 70 }), { type: "chaos", on: false });
    assert.equal(b.level, 70);
    const c = applyEvent(S({ level: 70 }), { type: "chaos", on: true });
    assert.equal(c.chaos, true);
    assert.equal(c.level, 70);
});

test("audio events and video_stop leave state alone", () => {
    for (const ev of [{ type: "audio_play", file: "a.mp3" }, { type: "audio_stop" }, { type: "video_stop" }]) {
        const s = S({ image: "x.png", level: 33 });
        assert.deepEqual(applyEvent(s, ev), s, ev.type);
    }
});

test("image clear/keep rules", () => {
    const withImg = S({ image: "x.png" });
    for (const ev of [
        { type: "level", value: 5 }, { type: "power", on: true }, { type: "power", on: false },
        { type: "chaos", on: true }, { type: "chaos", on: false },
        { type: "video_play", file: "v.mp4" }, { type: "image_hide" },
    ]) assert.equal(applyEvent(withImg, ev).image, null, ev.type);
    for (const ev of [{ type: "audio_play", file: "a.wav" }, { type: "audio_stop" }, { type: "video_stop" }])
        assert.equal(applyEvent(withImg, ev).image, "x.png", ev.type);
    assert.equal(applyEvent(withImg, { type: "image_show", file: "y.jpg" }).image, "y.jpg");
    assert.equal(applyEvent(S(), { type: "image_show", file: "y.jpg" }).image, "y.jpg");
    assert.equal(applyEvent(withImg, { type: "image_show" }).image, "x.png");
    assert.equal(applyEvent(withImg, { type: "image_show", file: "" }).image, "x.png");
});

test("computeState cursor handling", () => {
    const evs = [{ type: "level", value: 10 }, { type: "level", value: 20 }, { type: "chaos", on: true }];
    assert.equal(computeState(evs, 0).level, 50);
    assert.equal(computeState(evs, 1).level, 10);
    assert.equal(computeState(evs, 2).level, 20);
    assert.equal(computeState(evs, 3).chaos, true);
    assert.deepEqual(computeState(evs, 99), computeState(evs, 3));
    assert.deepEqual(computeState(evs, -4), DEFAULT_STATE);
    assert.deepEqual(computeState(null, 3), DEFAULT_STATE);
    assert.deepEqual(computeState("abc", 3), DEFAULT_STATE);
    assert.deepEqual(computeState({}, 1), DEFAULT_STATE);
    assert.notEqual(computeState([], 0), DEFAULT_STATE);
});

test("computeState sequence with image and power", () => {
    const evs = [
        { type: "image_show", file: "a.png" },
        { type: "audio_stop" },
        { type: "power", on: false },
        { type: "power", on: true },
    ];
    assert.equal(computeState(evs, 2).image, "a.png");
    assert.equal(computeState(evs, 3).image, null);
    assert.equal(computeState(evs, 4).level, RESET_LEVEL);
});

test("kindOf", () => {
    assert.equal(kindOf("A.MP3"), "audio");
    assert.equal(kindOf("a.wav"), "audio");
    assert.equal(kindOf("a.OGG"), "audio");
    assert.equal(kindOf("a.MKV"), "video");
    assert.equal(kindOf("a.mp4"), "video");
    assert.equal(kindOf("a.webm"), "video");
    for (const e of ["png", "jpg", "jpeg", "webp", "gif", "PNG"]) assert.equal(kindOf("a." + e), "image");
    assert.equal(kindOf("a.txt"), null);
    assert.equal(kindOf(""), null);
    assert.equal(kindOf(null), null);
    assert.equal(kindOf(5), null);
});

test("describeEvent", () => {
    assert.equal(describeEvent(null), "?");
    assert.equal(describeEvent({ type: "zzz" }), "?");
    assert.equal(describeEvent({ type: "level", value: 80 }), "LIVELLO 80");
    assert.equal(describeEvent({ type: "power", on: true }), "POWER ON");
    assert.equal(describeEvent({ type: "power", on: false }), "POWER OFF");
    assert.equal(describeEvent({ type: "chaos", on: true }), "CHAOS ON");
    assert.equal(describeEvent({ type: "chaos", on: false }), "CHAOS OFF");
    assert.match(describeEvent({ type: "audio_play", file: "i.mp3" }), /i\.mp3 \(sovrapponi\)/);
    assert.match(describeEvent({ type: "audio_play", file: "i.mp3", mode: "replace", loop: true }), /\(sostituisci, loop\)/);
    assert.equal(describeEvent({ type: "video_play", file: "v.mp4" }), EVENT_TYPES.video_play.label + " v.mp4");
    assert.equal(describeEvent({ type: "image_show", file: "a.png" }), EVENT_TYPES.image_show.label + " a.png");
    for (const t of ["audio_stop", "video_stop", "image_hide"])
        assert.equal(describeEvent({ type: t }), EVENT_TYPES[t].label);
});

test("validateEvent branches", () => {
    const ok = { id: "a", type: "level", value: 5 };
    assert.deepEqual(validateEvent(ok), []);
    assert.deepEqual(validateEvent(null), ["evento non valido"]);
    assert.deepEqual(validateEvent([]), ["evento non valido"]);
    assert.deepEqual(validateEvent("x"), ["evento non valido"]);
    assert.ok(validateEvent({ type: "level", value: 5 }).includes("id mancante"));
    assert.ok(validateEvent({ id: "", type: "level", value: 5 }).includes("id mancante"));
    assert.ok(validateEvent({ id: 3, type: "level", value: 5 }).includes("id mancante"));
    assert.deepEqual(validateEvent({ id: "a", type: "boh" }), ["tipo sconosciuto: boh"]);
    assert.deepEqual(validateEvent({ type: "boh" }), ["id mancante", "tipo sconosciuto: boh"]);
    assert.ok(validateEvent({ ...ok, label: 4 }).includes("label deve essere testo"));
    assert.ok(validateEvent({ ...ok, notes: 4 }).includes("notes deve essere testo"));
    assert.deepEqual(validateEvent({ ...ok, label: "l", notes: "n" }), []);
    for (const v of [0, 101, 5.5, "5", undefined, null])
        assert.ok(validateEvent({ id: "a", type: "level", value: v }).includes("value deve essere un intero 1..100"), String(v));
    for (const v of [1, 100]) assert.deepEqual(validateEvent({ id: "a", type: "level", value: v }), []);
    for (const t of ["power", "chaos"]) {
        assert.ok(validateEvent({ id: "a", type: t }).includes("on deve essere true/false"));
        assert.ok(validateEvent({ id: "a", type: t, on: "true" }).includes("on deve essere true/false"));
        assert.deepEqual(validateEvent({ id: "a", type: t, on: false }), []);
    }
    const au = { id: "a", type: "audio_play", file: "x.mp3" };
    assert.deepEqual(validateEvent(au), []);
    assert.ok(validateEvent({ id: "a", type: "audio_play" }).includes("file mancante"));
    assert.ok(validateEvent({ id: "a", type: "audio_play", file: "" }).includes("file mancante"));
    assert.ok(validateEvent({ ...au, file: "d/x.mp3" }).includes("file: solo nome, senza percorso"));
    assert.ok(validateEvent({ ...au, file: "d\\x.mp3" }).includes("file: solo nome, senza percorso"));
    assert.ok(validateEvent({ ...au, file: ".x.mp3" }).includes("file: solo nome, senza percorso"));
    assert.ok(validateEvent({ ...au, file: "x.mp4" }).includes("file: estensione non valida per audio"));
    assert.ok(validateEvent({ id: "a", type: "video_play", file: "x.mp3" }).includes("file: estensione non valida per video"));
    assert.ok(validateEvent({ id: "a", type: "image_show", file: "x.mp3" }).includes("file: estensione non valida per image"));
    assert.deepEqual(validateEvent({ id: "a", type: "video_play", file: "x.MKV" }), []);
    assert.deepEqual(validateEvent({ id: "a", type: "image_show", file: "x.jpeg" }), []);
    assert.deepEqual(validateEvent({ id: "a", type: "audio_stop" }), []);
    assert.ok(validateEvent({ ...au, mode: "x" }).includes("mode deve essere overlay o replace"));
    assert.deepEqual(validateEvent({ ...au, mode: "replace" }), []);
    assert.deepEqual(validateEvent({ ...au, mode: "overlay" }), []);
    assert.ok(validateEvent({ ...au, loop: "yes" }).includes("loop deve essere true/false"));
    assert.deepEqual(validateEvent({ ...au, loop: true }), []);
    for (const v of [-0.1, 1.1, "1", NaN])
        assert.ok(validateEvent({ ...au, volume: v }).includes("volume deve essere 0..1"), String(v));
    assert.ok(validateEvent({ id: "a", type: "video_play", file: "v.mp4", volume: 2 }).includes("volume deve essere 0..1"));
    assert.deepEqual(validateEvent({ ...au, volume: 0 }), []);
    assert.deepEqual(validateEvent({ ...au, volume: 1 }), []);
});

test("validateShow", () => {
    for (const bad of [null, undefined, 3, {}, { events: "x" }]) {
        const r = validateShow(bad);
        assert.equal(r.length, 1);
        assert.equal(r[0].index, -1);
    }
    assert.deepEqual(validateShow({ events: [] }), []);
    const r = validateShow({
        events: [
            { id: "a", type: "level", value: 5 },
            { id: "a", type: "level", value: 5 },
            { id: "b", type: "zzz" },
            null,
        ],
    });
    assert.deepEqual(r.map((x) => x.index), [1, 2, 3]);
    assert.deepEqual(r[0].errors, ["id duplicato"]);
    assert.equal(r[1].id, "b");
    assert.equal(r[2].id, null);
});

test("newEventId", () => {
    const a = newEventId(), b = newEventId();
    assert.match(a, /^c_[a-z0-9]+$/);
    assert.notEqual(a, b);
});

test("bar: set, overwrite, clamp/round, immutability", () => {
    const s = S();
    const a = applyEvent(s, { type: "bar", bar: 3, value: 70 });
    assert.deepEqual(a.bars, [null, null, 70, null, null, null, null]);
    assert.deepEqual(s.bars, NOBARS);
    const b = applyEvent(a, { type: "bar", bar: 3, value: 20 });
    assert.equal(b.bars[2], 20);
    assert.equal(a.bars[2], 70);
    assert.equal(applyEvent(S(), { type: "bar", bar: 1, value: 0 }).bars[0], 0);
    assert.equal(applyEvent(S(), { type: "bar", bar: 7, value: 100 }).bars[6], 100);
    assert.equal(applyEvent(S(), { type: "bar", bar: 2, value: 55.6 }).bars[1], 56);
    assert.equal(applyEvent(S(), { type: "bar", bar: 2, value: 500 }).bars[1], 100);
    assert.equal(applyEvent(S(), { type: "bar", bar: 2, value: -9 }).bars[1], 0);
    assert.equal(a.level, 50);
});

test("bar_release: one, all (bar 0)", () => {
    let s = applyEvent(S(), { type: "bar", bar: 1, value: 10 });
    s = applyEvent(s, { type: "bar", bar: 5, value: 90 });
    const one = applyEvent(s, { type: "bar_release", bar: 1 });
    assert.deepEqual(one.bars, [null, null, null, null, 90, null, null]);
    assert.equal(s.bars[0], 10);
    const all = applyEvent(s, { type: "bar_release", bar: 0 });
    assert.deepEqual(all.bars, NOBARS);
    assert.deepEqual(applyEvent(S(), { type: "bar_release", bar: 4 }).bars, NOBARS);
});

test("bar / bar_release clear the image", () => {
    const withImg = S({ image: "a.png" });
    assert.equal(applyEvent(withImg, { type: "bar", bar: 1, value: 5 }).image, null);
    assert.equal(applyEvent(withImg, { type: "bar_release", bar: 0 }).image, null);
    assert.equal(applyEvent(withImg, { type: "audio_stop" }).image, "a.png");
});

test("applyEvent ignores invalid bar / bar_release", () => {
    const base = S({ bars: [1, null, null, null, null, null, null] });
    for (const ev of [
        { type: "bar", bar: 0, value: 5 }, { type: "bar", bar: 8, value: 5 },
        { type: "bar", bar: 1.5, value: 5 }, { type: "bar", bar: "2", value: 5 },
        { type: "bar", bar: 2 }, { type: "bar", bar: 2, value: "x" }, { type: "bar", bar: 2, value: NaN },
        { type: "bar_release", bar: -1 }, { type: "bar_release", bar: 8 }, { type: "bar_release" },
    ]) {
        assert.deepEqual(applyEvent(base, ev).bars, base.bars, JSON.stringify(ev));
    }
});

test("computeState with bars", () => {
    const evs = [
        { type: "bar", bar: 2, value: 40 },
        { type: "bar", bar: 6, value: 60 },
        { type: "bar_release", bar: 2 },
    ];
    assert.deepEqual(computeState(evs, 0).bars, NOBARS);
    assert.deepEqual(computeState(evs, 2).bars, [null, 40, null, null, null, 60, null]);
    assert.deepEqual(computeState(evs, 3).bars, [null, null, null, null, null, 60, null]);
    computeState(evs, 3).bars[0] = 5;
    assert.deepEqual(computeState([], 0).bars, NOBARS);
});

test("validateEvent: bar / bar_release / mouth", () => {
    assert.deepEqual(validateEvent({ id: "a", type: "bar", bar: 1, value: 0 }), []);
    assert.deepEqual(validateEvent({ id: "a", type: "bar", bar: 7, value: 100 }), []);
    for (const bad of [
        { bar: 0, value: 5 }, { bar: 8, value: 5 }, { bar: 1.5, value: 5 }, { value: 5 },
        { bar: 1, value: -1 }, { bar: 1, value: 101 }, { bar: 1, value: 50.5 }, { bar: 1 }, { bar: 1, value: "5" },
    ]) {
        assert.ok(validateEvent({ id: "a", type: "bar", ...bad }).length > 0, JSON.stringify(bad));
    }
    assert.deepEqual(validateEvent({ id: "a", type: "bar_release", bar: 0 }), []);
    assert.deepEqual(validateEvent({ id: "a", type: "bar_release", bar: 7 }), []);
    for (const bad of [{ bar: -1 }, { bar: 8 }, {}, { bar: "1" }, { bar: 2.5 }]) {
        assert.ok(validateEvent({ id: "a", type: "bar_release", ...bad }).length > 0, JSON.stringify(bad));
    }
    const au = { id: "a", type: "audio_play", file: "x.mp3" };
    assert.deepEqual(validateEvent({ ...au, mouth: false }), []);
    assert.deepEqual(validateEvent({ ...au, mouth: true }), []);
    assert.ok(validateEvent({ ...au, mouth: "no" }).length > 0);
    assert.ok(validateEvent({ ...au, mouth: 0 }).length > 0);
});

test("describeEvent: bar / bar_release / mouth", () => {
    assert.match(describeEvent({ type: "bar", bar: 3, value: 80 }), /BARRA 3/);
    assert.match(describeEvent({ type: "bar", bar: 3, value: 80 }), /80/);
    assert.match(describeEvent({ type: "bar_release", bar: 4 }), /RILASCIA BARRA 4/);
    assert.match(describeEvent({ type: "bar_release", bar: 0 }), /TUTTE/);
    assert.match(describeEvent({ type: "audio_play", file: "a.mp3", mouth: false }), /senza bocca/);
    assert.doesNotMatch(describeEvent({ type: "audio_play", file: "a.mp3" }), /bocca/);
});

test("audioDrivesMouth", () => {
    assert.equal(audioDrivesMouth({ type: "audio_play" }), true);
    assert.equal(audioDrivesMouth({ type: "audio_play", mouth: true }), true);
    assert.equal(audioDrivesMouth({ type: "audio_play", mouth: false }), false);
    assert.equal(audioDrivesMouth(null), true);
});
