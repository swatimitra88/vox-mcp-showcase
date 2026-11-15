"""
History project files → vox-remotion `History` manifests.

A project file (JSON) describes parts and segments in plain terms: narration text or an existing audio
file, an image, optional caption style / motion / name label. This module validates it (before any
credits are spent), narrates text segments with ElevenLabs TTS *with timestamps* (word timings for
captions, cached so re-renders are free), copies every asset into a render job's public folder and
writes the manifest the History composition expects.
"""
import base64
import hashlib
import json
import re
import os
import shutil
import subprocess
import tempfile
import unicodedata
from pathlib import Path

CAPTION_STYLES = ("karaoke", "popWord", "typewriter", "cinematic", "slideUp", "highlightBox",
                  "blurReveal", "stamp", "lowerThird", "oneWord", "none")
CAPTION_SETS = ("documentary", "dramatic", "kinetic", "playful", "elegant", "showcase")
MOTIONS = ("zoomIn", "zoomOut", "panLeft", "panRight", "driftUp", "driftDown", "hold")
INTRO_STYLES = ("epic", "chapter", "minimal")
FORMATS = ("landscape", "portrait", "square")
MODEL_IDS = {
    "v3": "eleven_v3",
    "multilingual": "eleven_multilingual_v2",
    "turbo": "eleven_turbo_v2_5",
    "flash": "eleven_flash_v2_5",
}
WEB_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif", ".bmp", ".svg"}
CONVERT_IMAGE_EXTS = {".heic", ".heif", ".tif", ".tiff"}
AUDIO_EXTS = {".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac"}
VIDEO_EXTS = {".mp4", ".mov", ".m4v", ".webm"}
HEX_RE = re.compile(r"#[0-9a-fA-F]{6}")
TRIMMED_TTS = ["\0trimmed-tts"]  # sentinel: a narrated segment whose word times are unknown before narration

# Manifest keys copied through unchanged (validated by the composition's schema).
PASSTHROUGH_KEYS = (
    "title", "format", "fps", "theme", "captionSet", "defaultCaptionStyle", "defaultIntroStyle",
    "segmentPadSeconds", "musicVolume", "duckMusic", "chapterLabel", "showChapterNumbers",
    "transitionSfxVolume", "transitionSfxDurationInSeconds", "transitionSfxLeadSeconds",
    "crossfadeSeconds", "ducking", "outro", "outroDurationInSeconds",
)
SEGMENT_PASSTHROUGH = ("durationInSeconds", "padSeconds", "audioStartSec", "audioEndSec",
                       "captionStyle", "motion", "nameLabel")
PART_PASSTHROUGH = ("title", "introStyle", "introDurationInSeconds", "accent")


class ProjectError(ValueError):
    pass


# ── maps & documentary overlays ─────────────────────────────────────────────
# Asset fields inside cues; mirrors vox-remotion src/history/maps.ts and overlays.ts (overlayAssetPaths).
# "a.b" walks objects, "a[].b" walks every item of a list.
MAP_ASSET_PATHS = ("basemap.src", "basemap.detail.src", "portraits[].image")
OVERLAY_TYPES = ("date", "stat", "document", "portrait", "tree", "board", "thenNow", "rate", "quote")
OVERLAY_ASSET_PATHS = {
    "document": ("src",),
    "portrait": ("image",),
    "tree": ("background", "nodes[].image"),
    "board": ("background", "squares[].image"),
    "thenNow": ("then.image", "now.image"),
}
SEGMENT_CUE_TIMING = ("atSec", "atText", "untilText", "durationInSeconds", "offsetSec")
# Likely typos of timing keys: zod drops unknown keys, so these would silently time the cue to the whole segment.
TIMING_TYPOS = {"duration": "durationInSeconds", "durationsec": "durationInSeconds", "start": "atSec",
                "startsec": "atSec", "at": "atSec", "until": "untilText", "end": "untilText", "offset": "offsetSec",
                "text": "atText", "phrase": "atText", "attext": "atText", "untiltext": "untilText",
                "atsec": "atSec", "offsetsec": "offsetSec", "durationinseconds": "durationInSeconds"}


def _cue_paths(kind: str, cue: dict) -> tuple[str, ...]:
    return MAP_ASSET_PATHS if kind == "map" else OVERLAY_ASSET_PATHS.get(cue.get("type"), ())


def _walk(obj, spec: str, fn, where: str):
    """Call fn(where, value) for every value at spec; replace it with the return value (None = keep)."""
    head, _, rest = spec.partition(".")
    many = head.endswith("[]")
    key = head[:-2] if many else head
    if not isinstance(obj, dict) or key not in obj or obj[key] is None:
        return
    if many:
        if isinstance(obj[key], list):
            for i, item in enumerate(obj[key]):
                if rest:
                    _walk(item, rest, fn, f"{where}.{key}[{i}]")
    elif rest:
        _walk(obj[key], rest, fn, f"{where}.{key}")
    else:
        new = fn(f"{where}.{key}", obj[key])
        if new is not None:
            obj[key] = new


def cue_assets(kind: str, cue: dict, where: str = "") -> list[tuple[str, str]]:
    """(where, path) for every asset a map/overlay cue references."""
    found: list[tuple[str, str]] = []
    for spec in _cue_paths(kind, cue):
        _walk(cue, spec, lambda w, v: found.append((w, v)), where)
    return found


def rewrite_cue_assets(kind: str, cue: dict, fn) -> dict:
    """Deep copy of the cue with every asset path replaced by fn(path)."""
    out = json.loads(json.dumps(cue))
    for spec in _cue_paths(kind, out):
        _walk(out, spec, lambda _w, v: fn(v) if isinstance(v, str) and v else None, "")
    return out


def phrase_tokens(text: str) -> list[str]:
    """Same tokenising as vox-remotion metadata.ts `tokens`: lowercase NFC runs of letters, combining
    marks and digits (marks stay inside the token, so Devanagari matras don't split words)."""
    out, cur = [], []
    for ch in unicodedata.normalize("NFC", text).lower():
        if unicodedata.category(ch)[0] in "LMN":
            cur.append(ch)
        elif cur:
            out.append("".join(cur))
            cur = []
    if cur:
        out.append("".join(cur))
    return out


def find_phrase(tokens: list[str], phrase: str, start: int = 0) -> int | None:
    """Token index where the phrase first occurs at or after `start`, or None."""
    want = phrase_tokens(phrase)
    if not want:
        return None
    for i in range(start, len(tokens) - len(want) + 1):
        if tokens[i:i + len(want)] == want:
            return i
    return None


def strip_audio_tags(text: str) -> str:
    """v3 audio tags like [whispers] are not spoken, so they are not in the captions. Mirrors
    words_from_alignment: an unclosed '[' drops everything after it."""
    return re.sub(r"\[[^\]]*(\]|$)", " ", text)


# ── loading & validation ────────────────────────────────────────────────────

def load_project(path: str) -> tuple[dict, Path]:
    p = Path(path).expanduser()
    if not p.is_file():
        raise ProjectError(f"Project file not found: {p}")
    try:
        data = json.loads(p.read_text())
    except ValueError as e:
        raise ProjectError(f"Project file is not valid JSON: {e}")
    if not isinstance(data, dict):
        raise ProjectError("Project file must contain a JSON object.")
    return data, p.parent.resolve()


def resolve_path(value: str, base: Path) -> Path:
    p = Path(value).expanduser()
    return p if p.is_absolute() else (base / p)


def _is_num(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def validate_project(project: dict, base: Path) -> list[str]:
    """Every problem found, as readable messages. Empty list = valid."""
    errors: list[str] = []

    def err(where: str, msg: str):
        errors.append(f"{where}: {msg}" if where else msg)

    def check_file(where: str, value, exts: set[str], kind: str):
        if not isinstance(value, str) or not value:
            err(where, f"must be a path to a {kind} file")
            return
        if re.match(r"^https?://", value, re.I):
            return
        f = resolve_path(value, base)
        if f.suffix.lower() not in exts:
            err(where, f"unsupported {kind} type '{f.suffix}' (use {', '.join(sorted(exts))})")
        elif not f.is_file():
            err(where, f"file not found: {f}")

    def check_enum(where: str, value, allowed):
        if value is not None and value not in allowed:
            err(where, f"'{value}' is not one of {', '.join(allowed)}")

    def check_unit(where: str, value):
        if value is not None and (not _is_num(value) or not 0 <= value <= 1):
            err(where, "must be a number from 0 to 1")

    def check_nonneg(where: str, value, positive=False):
        if value is not None and (not _is_num(value) or value < 0 or (positive and value == 0)):
            err(where, "must be a positive number" if positive else "must be a number ≥ 0")

    def check_cue(where: str, kind: str, cue, spoken: list[str] | None):
        """spoken = the segment's caption tokens (None = a top-level cue with absolute times)."""
        if not isinstance(cue, dict):
            err(where, "must be an object")
            return
        if kind == "overlay":
            if cue.get("type") not in OVERLAY_TYPES:
                err(f"{where}.type", f"must be one of {', '.join(OVERLAY_TYPES)}")
                return
        for w, path in cue_assets(kind, cue, where):
            check_file(w, path, WEB_IMAGE_EXTS | CONVERT_IMAGE_EXTS, "image")
        for key in cue:
            fix = TIMING_TYPOS.get(key.lower()) if key not in SEGMENT_CUE_TIMING else None
            if fix and fix not in cue and not (kind == "overlay" and key == "text" and cue.get("type") == "date"):
                err(f"{where}.{key}", f"unknown key — did you mean '{fix}'?")
        if spoken is None:
            check_nonneg(f"{where}.atSec", cue.get("atSec") if "atSec" in cue else -1)
            check_nonneg(f"{where}.durationInSeconds",
                         cue.get("durationInSeconds") if "durationInSeconds" in cue else 0, positive=True)
            for k in ("atText", "untilText", "offsetSec"):
                if k in cue:
                    err(f"{where}.{k}", "only works on cues inside a segment (top-level cues use absolute atSec)")
            return
        check_nonneg(f"{where}.atSec", cue.get("atSec"))
        check_nonneg(f"{where}.durationInSeconds", cue.get("durationInSeconds"), positive=True)
        if cue.get("offsetSec") is not None and not _is_num(cue["offsetSec"]):
            err(f"{where}.offsetSec", "must be a number of seconds (negative = earlier)")
        at_index = 0
        for k in ("atText", "untilText"):
            if k not in cue:
                continue
            if not (isinstance(cue[k], str) and phrase_tokens(cue[k])):
                err(f"{where}.{k}", "must be a phrase from this segment's narration")
            elif spoken == TRIMMED_TTS:
                err(f"{where}.{k}", "can't be checked on a narrated segment trimmed with audioStartSec/audioEndSec "
                                    "(word times only exist after narration); use atSec instead")
            elif not spoken:
                err(f"{where}.{k}", "this segment has no captions to match: use atSec, or give its audio a 'transcript'")
            else:
                hit = find_phrase(spoken, cue[k], at_index if k == "untilText" else 0)
                if hit is None:
                    err(f"{where}.{k}", f"'{cue[k]}' is not in this segment's narration"
                                        + (" after the atText phrase" if k == "untilText" and "atText" in cue
                                           and find_phrase(spoken, cue[k]) is not None else ""))
                elif k == "atText":
                    at_index = hit

    def segment_spoken_tokens(seg: dict, base: Path):
        """The caption tokens the composition will match phrases against (TRIMMED_TTS when unknowable)."""
        if not seg.get("audio"):
            text = seg.get("text")
            if not isinstance(text, str):
                return []
            if seg.get("audioStartSec") is not None or seg.get("audioEndSec") is not None:
                return TRIMMED_TTS
            return phrase_tokens(strip_audio_tags(sanitize_text(text)))
        # Same source as build_manifest: explicit words, else the transcript.
        words = seg.get("words") or None
        try:
            if words is None and seg.get("transcript"):
                data = json.loads(resolve_path(seg["transcript"], base).read_text())
                words = words_from_transcript(data) if isinstance(data, dict) else None
            if not isinstance(words, list):
                return []
            words = window_words(words, seg.get("audioStartSec"), seg.get("audioEndSec"))
            # Same normalisation as the composition's cleanWords: trimmed, non-empty, in time order.
            words = sorted((w for w in words if str(w.get("text", "")).strip()), key=lambda w: float(w["startSec"]))
        except (ValueError, TypeError, KeyError, AttributeError, OSError):
            return []
        return [t for w in words for t in phrase_tokens(str(w.get("text", "")))]

    check_enum("format", project.get("format"), FORMATS)
    check_enum("defaultCaptionStyle", project.get("defaultCaptionStyle"), CAPTION_STYLES)
    check_enum("defaultIntroStyle", project.get("defaultIntroStyle"), INTRO_STYLES)
    cs = project.get("captionSet")
    if isinstance(cs, list):
        for i, s in enumerate(cs):
            check_enum(f"captionSet[{i}]", s, CAPTION_STYLES)
    else:
        check_enum("captionSet", cs, CAPTION_SETS)
    vs = project.get("voiceSettings")
    if vs is not None:
        if not isinstance(vs, dict):
            err("voiceSettings", "must be an object like {\"stability\": 0.5}")
        else:
            for k in ("stability", "similarity_boost", "style"):
                check_unit(f"voiceSettings.{k}", vs.get(k))
            if vs.get("speed") is not None and (not _is_num(vs["speed"]) or not 0.5 <= vs["speed"] <= 2):
                err("voiceSettings.speed", "must be a number from 0.5 to 2")
            if vs.get("use_speaker_boost") is not None and not isinstance(vs["use_speaker_boost"], bool):
                err("voiceSettings.use_speaker_boost", "must be true or false")
    for k in ("voice", "preset", "mood"):
        if project.get(k) is not None and not isinstance(project[k], str):
            err(k, "must be a string")
    model = project.get("model")
    if model is not None and (not isinstance(model, str) or not model):
        err("model", "must be one of v3, multilingual, turbo, flash or an ElevenLabs model id")
    theme = project.get("theme") or {}
    if not isinstance(theme, dict):
        err("theme", "must be an object")
        theme = {}
    for k in ("accent", "captionColor"):
        if k in theme and not (isinstance(theme[k], str) and HEX_RE.fullmatch(theme[k])):
            err(f"theme.{k}", "must be a 6-digit hex colour like #d4a24e")
    for k in ("imageDim", "sepia", "grain"):
        check_unit(f"theme.{k}", theme.get(k))
    check_unit("musicVolume", project.get("musicVolume"))
    check_unit("transitionSfxVolume", project.get("transitionSfxVolume"))
    for k in ("segmentPadSeconds", "crossfadeSeconds", "transitionSfxLeadSeconds"):
        check_nonneg(k, project.get(k))
    for k in ("outroDurationInSeconds", "transitionSfxDurationInSeconds"):
        check_nonneg(k, project.get(k), positive=True)
    if project.get("music"):
        check_file("music", project["music"], AUDIO_EXTS, "audio")
    if project.get("transitionSfx"):
        check_file("transitionSfx", project["transitionSfx"], AUDIO_EXTS, "audio")
    outro = project.get("outro")
    if outro is not None and not (isinstance(outro, dict) and isinstance(outro.get("title"), str)):
        err("outro", "must be null or an object with a title")
    for i, cue in enumerate(project.get("sfx") or []):
        w = f"sfx[{i}]"
        if not isinstance(cue, dict):
            err(w, "must be an object")
            continue
        check_file(f"{w}.src", cue.get("src"), AUDIO_EXTS, "audio")
        check_nonneg(f"{w}.atSec", cue.get("atSec") if "atSec" in cue else -1)
        check_nonneg(f"{w}.durationInSeconds", cue.get("durationInSeconds") if "durationInSeconds" in cue else 0, positive=True)
        check_unit(f"{w}.volume", cue.get("volume"))
    for i, shot in enumerate(project.get("shots") or []):
        w = f"shots[{i}]"
        if not isinstance(shot, dict):
            err(w, "must be an object")
            continue
        kind = shot.get("kind")
        check_enum(f"{w}.kind", kind, ("image", "video"))
        check_file(f"{w}.src", shot.get("src"), VIDEO_EXTS if kind == "video" else WEB_IMAGE_EXTS | CONVERT_IMAGE_EXTS,
                   "video" if kind == "video" else "image")

    parts = project.get("parts")
    if not isinstance(parts, list) or not parts:
        err("parts", "must be a non-empty list")
        return errors
    for pi, part in enumerate(parts):
        pw = f"parts[{pi}]"
        if not isinstance(part, dict):
            err(pw, "must be an object")
            continue
        check_enum(f"{pw}.introStyle", part.get("introStyle"), INTRO_STYLES)
        check_nonneg(f"{pw}.introDurationInSeconds", part.get("introDurationInSeconds"))
        if "accent" in part and not (isinstance(part["accent"], str) and HEX_RE.fullmatch(part["accent"])):
            err(f"{pw}.accent", "must be a 6-digit hex colour like #d4a24e")
        for ti, track in enumerate(part.get("videoTracks") or []):
            for ci, clip in enumerate((track or {}).get("clips") or []):
                check_file(f"{pw}.videoTracks[{ti}].clips[{ci}].src", (clip or {}).get("src"), VIDEO_EXTS, "video")
        segs = part.get("segments")
        if not isinstance(segs, list) or not segs:
            err(f"{pw}.segments", "must be a non-empty list")
            continue
        for si, seg in enumerate(segs):
            sw = f"{pw}.segments[{si}]"
            if not isinstance(seg, dict):
                err(sw, "must be an object")
                continue
            text, audio = seg.get("text"), seg.get("audio")
            if audio:
                check_file(f"{sw}.audio", audio, AUDIO_EXTS, "audio")
                if seg.get("transcript"):
                    n_before = len(errors)
                    check_file(f"{sw}.transcript", seg["transcript"], {".json"}, "JSON transcript")
                    if len(errors) == n_before:
                        try:
                            data = json.loads(resolve_path(seg["transcript"], base).read_text())
                            if not isinstance(data, dict):
                                raise ProjectError("must be a JSON object")
                            words_from_transcript(data)
                        except (ValueError, OSError) as e:
                            err(f"{sw}.transcript", f"unreadable ElevenLabs transcript ({e})")
                words = seg.get("words")
                if words is not None:
                    if not isinstance(words, list) or not all(
                            isinstance(w, dict) and isinstance(w.get("text"), str)
                            and _is_num(w.get("startSec")) and _is_num(w.get("endSec")) for w in words):
                        err(f"{sw}.words", "must be a list of {\"text\", \"startSec\", \"endSec\"} (seconds into the audio file)")
            elif text is None and seg.get("durationInSeconds") is not None:
                if seg.get("transcript") or seg.get("words"):
                    err(sw, "'transcript'/'words' only apply to segments with an 'audio' file")
            elif not (isinstance(text, str) and sanitize_text(text)):
                err(sw, "needs narration 'text', an 'audio' file, or durationInSeconds for a silent segment")
            elif seg.get("transcript") or seg.get("words"):
                err(sw, "'transcript'/'words' only apply to segments with an 'audio' file")
            if seg.get("image"):
                check_file(f"{sw}.image", seg["image"], WEB_IMAGE_EXTS | CONVERT_IMAGE_EXTS, "image")
            check_enum(f"{sw}.captionStyle", seg.get("captionStyle"), CAPTION_STYLES)
            check_enum(f"{sw}.motion", seg.get("motion"), MOTIONS)
            check_nonneg(f"{sw}.padSeconds", seg.get("padSeconds"))
            check_nonneg(f"{sw}.audioStartSec", seg.get("audioStartSec"))
            check_nonneg(f"{sw}.audioEndSec", seg.get("audioEndSec"))
            if isinstance(text, str) and not audio and text.count("[") > text.count("]"):
                err(f"{sw}.text", "has an unclosed audio tag '[' — everything after it would be left out of the captions")
            check_nonneg(f"{sw}.durationInSeconds", seg.get("durationInSeconds"), positive=True)
            if seg.get("maps") is not None or seg.get("overlays") is not None:
                spoken = segment_spoken_tokens(seg, base)
                for kind, key in (("map", "maps"), ("overlay", "overlays")):
                    cues = seg.get(key)
                    if cues is None:
                        continue
                    if not isinstance(cues, list):
                        err(f"{sw}.{key}", "must be a list")
                        continue
                    for ci, cue in enumerate(cues):
                        check_cue(f"{sw}.{key}[{ci}]", kind, cue, spoken)
    for kind, key in (("map", "maps"), ("overlay", "overlays")):
        cues = project.get(key)
        if cues is None:
            continue
        if not isinstance(cues, list):
            err(key, "must be a list")
            continue
        for ci, cue in enumerate(cues):
            check_cue(f"{key}[{ci}]", kind, cue, None)
    return errors


# ── narration ───────────────────────────────────────────────────────────────

def sanitize_text(text: str) -> str:
    """Dashes read badly in TTS and captions; the old pipeline turned them into commas."""
    t = re.sub(r"\s*(—|–|--)\s*", ", ", text or "")
    return re.sub(r"\s+", " ", t).strip()


def model_id_for(model: str | None) -> str:
    return MODEL_IDS.get(model or "multilingual", model or MODEL_IDS["multilingual"])


def voice_settings_for(model_id: str, settings: dict) -> dict:
    s = {
        "stability": settings.get("stability", 0.5),
        "similarity_boost": settings.get("similarity_boost", 0.75),
        "style": settings.get("style", 0.0),
        "use_speaker_boost": settings.get("use_speaker_boost", True),
        "speed": settings.get("speed", 1.0),
    }
    if model_id == "eleven_v3":
        # v3 only accepts stability 0.0 (creative), 0.5 (natural) or 1.0 (robust).
        s["stability"] = min((0.0, 0.5, 1.0), key=lambda v: abs(v - float(s["stability"])))
    return s


def cache_key(text: str, voice_id: str, model_id: str, settings: dict) -> str:
    blob = json.dumps({"text": text, "voice": voice_id, "model": model_id, "settings": settings}, sort_keys=True)
    return hashlib.sha1(blob.encode()).hexdigest()[:16]


def words_from_alignment(alignment) -> list[dict]:
    """Character alignment → words. v3 audio tags ([excited], [long pause]) are removed character by
    character, so a tag glued to a word or followed by punctuation doesn't swallow its neighbours;
    tokens with no letters or digits (bare dashes, a lone '.') are dropped; punctuation stays attached."""
    if alignment is None:
        return []

    def field(name: str) -> list:
        value = alignment.get(name) if isinstance(alignment, dict) else getattr(alignment, name, None)
        return list(value or [])

    chars = field("characters")
    starts = field("character_start_times_seconds")
    ends = field("character_end_times_seconds")
    words, cur, cur_start, cur_end, in_tag = [], "", 0.0, 0.0, False

    def flush():
        if cur and re.search(r"\w", cur):
            words.append({"text": cur, "startSec": round(float(cur_start), 3),
                          "endSec": round(float(max(cur_end, cur_start)), 3)})

    for ch, st, en in zip(chars, starts, ends):
        if ch == "[":
            in_tag = True
        if in_tag or ch.isspace():
            flush()
            cur = ""
            if ch == "]":
                in_tag = False
            continue
        if not cur:
            cur_start = st
        cur += ch
        cur_end = en
    flush()
    return words


def words_from_transcript(data: dict) -> list[dict]:
    """ElevenLabs STT JSON ('words') or a segmented export ('segments[].words') → words."""
    out = []
    if isinstance(data.get("words"), list):
        for w in data["words"]:
            if isinstance(w, dict) and w.get("type", "word") == "word" and _is_num(w.get("start")) and _is_num(w.get("end")):
                t = str(w.get("text", "")).strip()
                if t:
                    out.append({"text": t, "startSec": float(w["start"]), "endSec": float(max(w["end"], w["start"]))})
        return out
    for seg in data.get("segments") or []:
        for w in (seg or {}).get("words") or []:
            if _is_num(w.get("start_time")) and _is_num(w.get("end_time")):
                t = str(w.get("text", "")).strip()
                if t:
                    out.append({"text": t, "startSec": float(w["start_time"]), "endSec": float(max(w["end_time"], w["start_time"]))})
    if not out and not isinstance(data.get("segments"), list):
        raise ProjectError("Transcript must be ElevenLabs Speech-to-Text JSON (with 'words') or a segmented export.")
    return out


def window_words(words: list[dict], start: float | None, end: float | None) -> list[dict]:
    """Words timed against the whole audio file → the ones inside [start, end], relative to start
    (the composition times captions from the segment's start, which is where the trimmed audio begins)."""
    s, e = float(start or 0), float(end) if end is not None else float("inf")
    out = []
    for w in words:
        if w["startSec"] >= s - 0.01 and w["endSec"] <= e + 0.01:
            # The 10 ms tolerance can land a boundary word just before the window; the schema wants >= 0.
            start = max(0.0, round(w["startSec"] - s, 3))
            out.append({"text": w["text"], "startSec": start, "endSec": max(start, round(w["endSec"] - s, 3))})
    return out


def cached_words(cache_dir: Path, key: str) -> list[dict] | None:
    """Words for a cached narration, or None if it isn't cached (or the cache entry is unreadable)."""
    mp3, meta = cache_dir / f"{key}.mp3", cache_dir / f"{key}.json"
    if not (mp3.is_file() and meta.is_file()):
        return None
    try:
        data = json.loads(meta.read_text())
    except (OSError, ValueError):
        return None
    # Words are re-derived from the stored alignment, so parser fixes apply without paying again.
    if isinstance(data.get("alignment"), dict):
        return words_from_alignment(data["alignment"])
    return data.get("words") if isinstance(data.get("words"), list) else None


def _write_atomic(path: Path, data: bytes) -> None:
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def narrate(get_el_client, text: str, voice_id: str, model_id: str, settings: dict, cache_dir: Path) -> tuple[Path, list[dict], bool]:
    """TTS with timestamps, cached by content. Returns (mp3, words, was_cached)."""
    key = cache_key(text, voice_id, model_id, settings)
    mp3 = cache_dir / f"{key}.mp3"
    words = cached_words(cache_dir, key)
    if words is not None:
        return mp3, words, True
    from elevenlabs import VoiceSettings
    resp = get_el_client().text_to_speech.convert_with_timestamps(
        voice_id=voice_id, text=text, model_id=model_id,
        output_format="mp3_44100_128", voice_settings=VoiceSettings(**settings),
    )
    audio_b64 = getattr(resp, "audio_base_64", None) or getattr(resp, "audio_base64", None)
    if not audio_b64:
        raise RuntimeError("ElevenLabs returned no audio")
    # The alignment of the characters we sent, so captions say "1453" and match the pre-spend phrase
    # checks; normalized_alignment spells numbers out ("fourteen fifty-three").
    align = resp.alignment or resp.normalized_alignment
    get = (lambda n: align.get(n)) if isinstance(align, dict) else (lambda n: getattr(align, n, None))
    alignment = {n: list(get(n) or []) for n in
                 ("characters", "character_start_times_seconds", "character_end_times_seconds")} if align else {}
    cache_dir.mkdir(parents=True, exist_ok=True)
    # The mp3 lands before its meta, and an entry only counts as cached once both exist.
    _write_atomic(mp3, base64.b64decode(audio_b64))
    _write_atomic(cache_dir / f"{key}.json", json.dumps({"text": text, "alignment": alignment}).encode())
    return mp3, words_from_alignment(alignment), False


# ── assets & manifest ───────────────────────────────────────────────────────

class AssetCopier:
    """Copies each source file into the job's public dir once, under a safe name."""

    def __init__(self, public: Path, base: Path, dry: bool = False):
        self.public, self.base, self.seen, self.n, self.dry = public, base, {}, 0, dry

    def add(self, value: str, folder: str) -> str:
        if re.match(r"^https?://", value, re.I):
            return value
        src = resolve_path(value, self.base).resolve()
        if str(src) in self.seen:
            return self.seen[str(src)]
        self.n += 1
        ext = src.suffix.lower()
        if self.dry:
            rel = f"{folder}/{self.n:03d}{'.jpg' if ext in CONVERT_IMAGE_EXTS | {'.jpeg'} else ext}"
            self.seen[str(src)] = rel
            return rel
        (self.public / folder).mkdir(parents=True, exist_ok=True)
        if ext in CONVERT_IMAGE_EXTS:
            rel = f"{folder}/{self.n:03d}.jpg"
            r = subprocess.run(["sips", "-s", "format", "jpeg", str(src), "--out", str(self.public / rel)],
                               capture_output=True, text=True, timeout=120)
            if r.returncode != 0 or not (self.public / rel).exists():
                raise RuntimeError(f"Could not convert {src.name} to JPEG: {r.stderr.strip()}")
        else:
            rel = f"{folder}/{self.n:03d}{'.jpg' if ext == '.jpeg' else ext}"
            shutil.copy2(src, self.public / rel)
        self.seen[str(src)] = rel
        return rel


def text_segments(project: dict) -> list[tuple[int, int, str]]:
    """(part index, segment index, sanitized text) for every segment narrated by TTS."""
    out = []
    for pi, part in enumerate(project["parts"]):
        for si, seg in enumerate(part["segments"]):
            if not seg.get("audio") and seg.get("text") is not None:
                out.append((pi, si, sanitize_text(seg["text"])))
    return out


def build_manifest(project: dict, base: Path, public: Path, narration: dict, default_sfx: Path | None,
                   dry: bool = False, default_basemap_dir: Path | None = None) -> dict:
    """narration: {(pi, si): (mp3 path, words)} for TTS segments. Returns the History manifest.
    dry=True copies nothing (placeholder paths), for validating the manifest before spending credits."""
    assets = AssetCopier(public, base, dry)
    m = {k: project[k] for k in PASSTHROUGH_KEYS if k in project}
    if project.get("music"):
        m["music"] = assets.add(project["music"], "music")
    if "transitionSfx" in project and project["transitionSfx"] is None:
        m["transitionSfx"] = None
    elif project.get("transitionSfx"):
        m["transitionSfx"] = assets.add(project["transitionSfx"], "sfx")
    elif default_sfx and default_sfx.is_file():
        if not dry:
            (public / "history").mkdir(parents=True, exist_ok=True)
            shutil.copy2(default_sfx, public / "history" / default_sfx.name)
        m["transitionSfx"] = f"history/{default_sfx.name}"
    else:
        m["transitionSfx"] = None
    if project.get("sfx"):
        m["sfx"] = [{**cue, "src": assets.add(cue["src"], "sfx")} for cue in project["sfx"]]
    if project.get("shots"):
        m["shots"] = [{**s, "src": assets.add(s["src"], "shots")} for s in project["shots"]]
    needs_basemap = False

    def cues(kind: str, items) -> list[dict]:
        nonlocal needs_basemap
        out = []
        for cue in items or []:
            if kind == "map" and not cue.get("basemap"):
                needs_basemap = True
            out.append(rewrite_cue_assets(kind, cue, lambda v: assets.add(v, "overlays" if kind == "overlay" else "maps")))
        return out

    for kind, key in (("map", "maps"), ("overlay", "overlays")):
        if project.get(key):
            m[key] = cues(kind, project[key])
    parts = []
    for pi, part in enumerate(project["parts"]):
        p = {k: part[k] for k in PART_PASSTHROUGH if k in part}
        if part.get("videoTracks"):
            p["videoTracks"] = [
                {"startSec": t.get("startSec", 0), "clips": [{**c, "src": assets.add(c["src"], "video")} for c in t["clips"]]}
                for t in part["videoTracks"]
            ]
        segs = []
        for si, seg in enumerate(part["segments"]):
            s = {k: seg[k] for k in SEGMENT_PASSTHROUGH if k in seg}
            if seg.get("text"):
                s["text"] = seg["text"]
            s["image"] = assets.add(seg["image"], "images") if seg.get("image") else None
            if seg.get("audio"):
                s["audio"] = assets.add(seg["audio"], "audio")
                words = seg.get("words") or (
                    words_from_transcript(json.loads(resolve_path(seg["transcript"], base).read_text()))
                    if seg.get("transcript") else [])
                if words:
                    s["words"] = window_words(words, seg.get("audioStartSec"), seg.get("audioEndSec"))
            elif seg.get("text") is None:
                s["audio"] = None  # silent segment: plays for durationInSeconds
            else:
                mp3, words = narration[(pi, si)]
                s["audio"] = assets.add(str(mp3), "audio")
                s["words"] = window_words(words, seg.get("audioStartSec"), seg.get("audioEndSec"))
            for kind, key in (("map", "maps"), ("overlay", "overlays")):
                if seg.get(key):
                    s[key] = cues(kind, seg[key])
            segs.append(s)
        p["segments"] = segs
        parts.append(p)
    m["parts"] = parts
    if needs_basemap:
        # A map cue without its own basemap uses vox-remotion's bundled Natural Earth relief.
        if not (default_basemap_dir and (default_basemap_dir / "relief.jpg").is_file()):
            raise RuntimeError("vox-remotion's bundled map (public/history/maps/relief.jpg) is missing; "
                               "update vox-remotion or give each map cue its own basemap")
    if needs_basemap and not dry:
        (public / "history" / "maps").mkdir(parents=True, exist_ok=True)
        for f in default_basemap_dir.iterdir():
            if f.is_file() and f.suffix.lower() in WEB_IMAGE_EXTS:
                shutil.copy2(f, public / "history" / "maps" / f.name)
    return m


def schema_issues(remotion_dir: Path, manifest: dict) -> list[str]:
    """Validate a manifest with the History composition's own zod schema (vox-remotion
    scripts/validate-history.ts, bundled with the esbuild that ships with Remotion)."""
    script = remotion_dir / "scripts" / "validate-history.ts"
    esbuild = remotion_dir / "node_modules" / ".bin" / "esbuild"
    if not script.is_file() or not esbuild.exists():
        return [f"vox-remotion is missing scripts/validate-history.ts or esbuild; update it: git -C {remotion_dir} pull && npm install"]
    from remotion_tools import _find_node
    node = _find_node()
    built = remotion_dir / "node_modules" / ".cache" / "vox" / "validate-history.mjs"
    sources = [script, *sorted((remotion_dir / "src" / "history").glob("*.ts"))]
    if not built.is_file() or built.stat().st_mtime < max(p.stat().st_mtime for p in sources):
        built.parent.mkdir(parents=True, exist_ok=True)
        r = subprocess.run([str(esbuild), str(script), "--bundle", "--platform=node", "--format=esm",
                            f"--outfile={built}", "--log-level=error"], capture_output=True, text=True, timeout=120)
        if r.returncode != 0:
            return [f"Could not build the History schema check: {r.stderr.strip()}"]
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
        json.dump({"manifest": manifest}, f)
    try:
        r = subprocess.run([node or "node", str(built), f.name], capture_output=True, text=True, timeout=60)
    finally:
        Path(f.name).unlink(missing_ok=True)
    try:
        return json.loads(r.stdout)["issues"]
    except (ValueError, KeyError):
        return [f"History schema check failed: {(r.stderr or r.stdout).strip()[:500]}"]
