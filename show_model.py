"""Python port of static/js/show/state.js validation (same rules, same Italian messages)."""
import re

EXT = {
    "audio": (".wav", ".mp3", ".ogg"),
    "video": (".mkv", ".mp4", ".webm"),
    "image": (".png", ".jpg", ".jpeg", ".webp", ".gif"),
}

# Event type -> media kind (None when the event carries no file).
EVENT_KINDS = {
    "level": None, "power": None, "chaos": None, "amazonia": None, "bagai": None, "disconnect": None,
    "audio_play": "audio", "audio_stop": None, "audio_volume": None,
    "video_play": "video", "video_stop": None,
    "image_show": "image", "image_hide": None,
    "slideshow": None, "slideshow_stop": None, "fade_black": None, "outage": None,
    "glitch": None,
    "intermission": "image",
    "bar": None, "bar_release": None,
}
BAR_COUNT = 7
SLIDE_INTERVAL = (0.5, 3600)
FADE_BLACK_SECS = (0, 60)
INTERMISSION_MIN = (0.1, 180)
INTERMISSION_AUDIO_BEFORE = (0, 10800)
GLITCH_SECS = (0.2, 10)


def kind_of(file):
    """Media kind of a file name from its extension, or None."""
    if not isinstance(file, str):
        return None
    f = file.lower()
    for kind, exts in EXT.items():
        if f.endswith(exts):
            return kind
    return None


def _is_int(v):
    # Mirrors JS Number.isInteger: bools are not numbers; 50.0 counts as integer.
    if isinstance(v, bool):
        return False
    return isinstance(v, int) or (isinstance(v, float) and v.is_integer())


def _in_range(v, lo, hi):
    return not isinstance(v, bool) and isinstance(v, (int, float)) and lo <= v <= hi


def media_files(ev):
    """Media file names referenced by an event (file, or files of a slideshow)."""
    if not isinstance(ev, dict):
        return []
    if isinstance(ev.get("files"), list):
        return [f for f in ev["files"] if isinstance(f, str) and f]
    out = [ev.get("file"), ev.get("audio") if ev.get("type") == "intermission" else None]
    return [f for f in out if isinstance(f, str) and f]


def validate_event(ev):
    """Return a list of Italian error strings for one event."""
    if not isinstance(ev, dict):
        return ["evento non valido"]
    errs = []
    if not isinstance(ev.get("id"), str) or not ev.get("id"):
        errs.append("id mancante")
    t = ev.get("type")
    if not isinstance(t, str) or t not in EVENT_KINDS:
        return errs + ["tipo sconosciuto: %s" % ("undefined" if t is None else t)]
    kind = EVENT_KINDS[t]
    for k in ("label", "notes"):
        if k in ev and not isinstance(ev[k], str):
            errs.append("%s deve essere testo" % k)
    if "with_prev" in ev and not isinstance(ev["with_prev"], bool):
        errs.append("with_prev deve essere true/false")
    if t == "level":
        v = ev.get("value")
        if not _is_int(v) or v < 1 or v > 100:
            errs.append("value deve essere un intero 1..100")
    if t in ("power", "chaos", "amazonia", "bagai") and not isinstance(ev.get("on"), bool):
        errs.append("on deve essere true/false")
    if t == "power" and "level" in ev:
        lv = ev["level"]
        if not _is_int(lv) or not (1 <= lv <= 100):
            errs.append("level deve essere un intero 1..100")
    if kind:
        f = ev.get("file")
        if not isinstance(f, str) or not f:
            errs.append("file mancante")
        elif re.search(r"[\\/]", f) or f.startswith("."):
            errs.append("file: solo nome, senza percorso")
        elif kind_of(f) != kind:
            errs.append("file: estensione non valida per " + kind)
    if t == "audio_play":
        if "mode" in ev and ev["mode"] not in ("overlay", "replace"):
            errs.append("mode deve essere overlay o replace")
        if "loop" in ev and not isinstance(ev["loop"], bool):
            errs.append("loop deve essere true/false")
        if "mouth" in ev and not isinstance(ev["mouth"], bool):
            errs.append("mouth deve essere true/false")
    if t == "video_play" and "muted" in ev and not isinstance(ev["muted"], bool):
        errs.append("muted deve essere true/false")
    if t == "video_play" and "end" in ev and ev["end"] not in ("close", "hold"):
        errs.append("end deve essere close o hold")
    if t == "slideshow":
        files = ev.get("files")
        if not isinstance(files, list) or not files:
            errs.append("files: scegliere almeno un'immagine")
        else:
            for i, f in enumerate(files):
                n = "files[%d]" % (i + 1)
                if not isinstance(f, str) or not f:
                    errs.append(n + ": nome mancante")
                elif re.search(r"[\\/]", f) or f.startswith("."):
                    errs.append(n + ": solo nome, senza percorso")
                elif kind_of(f) != "image":
                    errs.append(n + ": estensione non valida per image")
        if "interval" in ev and not _in_range(ev["interval"], *SLIDE_INTERVAL):
            errs.append("interval deve essere un numero di secondi 0.5..3600")
    if t == "fade_black" and "duration" in ev and not _in_range(ev["duration"], *FADE_BLACK_SECS):
        errs.append("duration deve essere un numero di secondi 0..60")
    if t == "intermission" and "minutes" in ev and not _in_range(ev["minutes"], *INTERMISSION_MIN):
        errs.append("minutes deve essere un numero di minuti 0.1..180")
    if t == "intermission":
        if "audio" in ev:
            a = ev["audio"]
            if not isinstance(a, str) or not a:
                errs.append("audio: nome mancante")
            elif re.search(r"[\\/]", a) or a.startswith("."):
                errs.append("audio: solo nome, senza percorso")
            elif kind_of(a) != "audio":
                errs.append("audio: estensione non valida per audio")
        if "audio_volume" in ev and not _in_range(ev["audio_volume"], 0, 1):
            errs.append("audio_volume deve essere 0..1")
        if "audio_before" in ev and not _in_range(ev["audio_before"], *INTERMISSION_AUDIO_BEFORE):
            errs.append("audio_before deve essere un numero di secondi 0..10800")
    if t == "audio_volume":
        if not _in_range(ev.get("volume"), 0, 1):
            errs.append("volume deve essere 0..1")
        if "file" in ev:
            f = ev["file"]
            if not isinstance(f, str) or not f:
                errs.append("file: nome mancante")
            elif re.search(r"[\\/]", f) or f.startswith("."):
                errs.append("file: solo nome, senza percorso")
            elif kind_of(f) != "audio":
                errs.append("file: estensione non valida per audio")
    if t == "glitch" and "duration" in ev and not _in_range(ev["duration"], *GLITCH_SECS):
        errs.append("duration deve essere un numero di secondi 0.2..10")
    if t == "glitch" and "strength" in ev and ev["strength"] not in ("soft", "strong"):
        errs.append("strength deve essere soft o strong")
    if t == "bar":
        b, v = ev.get("bar"), ev.get("value")
        if not _is_int(b) or not (1 <= b <= BAR_COUNT):
            errs.append("bar deve essere un intero 1..7")
        if not _is_int(v) or not (0 <= v <= 100):
            errs.append("value deve essere un intero 0..100")
    if t == "bar_release":
        b = ev.get("bar")
        if not _is_int(b) or not (0 <= b <= BAR_COUNT):
            errs.append("bar deve essere 0 (tutte) o 1..7")
    if t in ("audio_play", "video_play") and "volume" in ev:
        v = ev["volume"]
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not (0 <= v <= 1):
            errs.append("volume deve essere 0..1")
    return errs


def validate_show(show):
    """Return [{index, id, errors}]; top-level problems use index -1."""
    if not isinstance(show, dict):
        return [{"index": -1, "id": None, "errors": ["show deve essere un oggetto"]}]
    out = []
    if "version" in show and (isinstance(show["version"], bool) or show["version"] != 1):
        out.append({"index": -1, "id": None, "errors": ["version deve essere 1"]})
    if "title" in show and not isinstance(show["title"], str):
        out.append({"index": -1, "id": None, "errors": ["title deve essere testo"]})
    events = show.get("events")
    if not isinstance(events, list):
        return out + [{"index": -1, "id": None, "errors": ["show.events deve essere una lista"]}]
    seen = set()
    for i, ev in enumerate(events):
        errs = validate_event(ev)
        if i == 0 and isinstance(ev, dict) and ev.get("with_prev") is True:
            errs.append("il primo evento non può essere 'insieme al precedente'")
        ev_id = ev.get("id") if isinstance(ev, dict) else None
        if isinstance(ev_id, str):
            if ev_id in seen:
                errs.append("id duplicato")
            seen.add(ev_id)
        if errs:
            out.append({"index": i, "id": ev_id, "errors": errs})
    return out


def normalize_show(show):
    """Canonical top-level shape: version 1, title string, events list."""
    return {"version": 1, "title": show.get("title", ""), "events": show["events"]}
