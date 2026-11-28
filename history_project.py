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
import math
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
# ffprobe (used here) reads mp3s up to ~25 ms shorter than the composition's mediabunny probe.
PROBE_TOLERANCE = 0.05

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
OVERLAY_TYPES = ("date", "stat", "document", "portrait", "tree", "board", "thenNow", "rate", "quote", "verse")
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
                "atsec": "atSec", "offsetsec": "offsetSec", "durationinseconds": "durationInSeconds",
                # untilSec is real on map pins/titles/labels, so it is an easy slip on the cue itself.
                "untilsec": "durationInSeconds", "endsec": "durationInSeconds", "stopsec": "durationInSeconds",
                "durationseconds": "durationInSeconds", "durationsecs": "durationInSeconds",
                "lengthsec": "durationInSeconds", "starttime": "atSec", "endtime": "durationInSeconds",
                "atseconds": "atSec", "startseconds": "atSec", "offsetseconds": "offsetSec",
                "endtext": "untilText", "untilphrase": "untilText", "atphrase": "atText", "starttext": "atText"}
# Keys that name an end time: the message also points at untilText.
END_TIME_TYPOS = {"untilsec", "endsec", "stopsec", "endtime"}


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


def find_phrase_words(words: list[dict], phrase: str, start: int = 0) -> tuple[int, int] | None:
    """(first word index, last word index) of the phrase's first occurrence at or after word `start`,
    or None. Mirrors vox-remotion metadata.ts `findPhrase` (tokens of every word from `start` on)."""
    want = phrase_tokens(phrase)
    if not want:
        return None
    flat = [(t, wi) for wi, w in enumerate(words) if wi >= start for t in phrase_tokens(w["text"])]
    for i in range(len(flat) - len(want) + 1):
        if all(flat[i + j][0] == t for j, t in enumerate(want)):
            return flat[i][1], flat[i + len(want) - 1][1]
    return None


def js_floor(x: float) -> int:
    """math.floor, saturating instead of raising when a huge time overflows to infinity."""
    if not math.isfinite(x):
        return 0 if math.isnan(x) else (1 << 62 if x > 0 else -(1 << 62))
    return math.floor(x)


def js_round(x: float) -> int:
    """JavaScript Math.round (halves round up; Python's round() sends them to the even neighbour)."""
    return js_floor(x + 0.5)


def clean_words(words: list[dict]) -> list[dict]:
    """Same normalisation as the composition's cleanWords: trimmed, non-empty, in time order."""
    out = []
    for w in words:
        t = str(w.get("text", "")).strip()
        if t:
            st = float(w["startSec"])
            out.append({"text": t, "startSec": st, "endSec": max(float(w["endSec"]), st)})
    return sorted(out, key=lambda w: w["startSec"])


def predicted_tts_words(text: str) -> list[dict]:
    """The caption words a TTS line will get, without times: words_from_alignment over the characters
    we send (narrate keeps ElevenLabs' alignment of exactly those), so dropped tokens such as a lone
    emoji with U+FE0F match what the composition will see."""
    chars = list(text)
    zeros = [0.0] * len(chars)
    return words_from_alignment({"characters": chars, "character_start_times_seconds": zeros,
                                 "character_end_times_seconds": zeros})


def audio_seconds(path: Path) -> float | None:
    """Length of a local audio file (ffprobe), or None when it can't be measured."""
    try:
        from remotion_tools import _audio_duration_sec
        return _audio_duration_sec(path)
    except Exception:
        return None


def composition_audio_seconds(remotion_dir: Path, paths) -> dict[str, float]:
    """{path: seconds} as the composition itself measures them (mediabunny's computeDuration, as in
    vox-remotion src/lib/audio.ts), for local audio files; {} when that can't be run. ffprobe reads mp3s
    a few ms differently, so lengths measured here make the cue checks exact instead of approximate."""
    files = sorted({str(p) for p in paths if Path(p).is_file()})
    if not files or not (remotion_dir / "node_modules" / "mediabunny").is_dir():
        return {}
    script = ("const {Input, ALL_FORMATS, FilePathSource} = require('mediabunny');"
              "(async () => { const out = {}; for (const f of process.argv.slice(1)) {"
              " const input = new Input({formats: ALL_FORMATS, source: new FilePathSource(f)});"
              " try { out[f] = await input.computeDuration(); } catch (e) {} finally { input.dispose(); } }"
              " console.log(JSON.stringify(out)); })();")
    try:
        from remotion_tools import _find_node
        r = subprocess.run([_find_node() or "node", "-e", script, "--", *files], cwd=remotion_dir,
                           capture_output=True, text=True, timeout=120)
        data = json.loads(r.stdout.strip().splitlines()[-1])
        return {f: float(v) for f, v in data.items() if f in files and _is_num(v) and v > 0}
    except Exception:
        return {}


def local_audio_files(project: dict, base: Path) -> list[Path]:
    """Local files of every segment with its own 'audio' (TTS mp3s come from cached_entry)."""
    out = []
    parts = project.get("parts")
    for part in parts if isinstance(parts, list) else []:
        segs = part.get("segments") if isinstance(part, dict) else None
        for seg in segs if isinstance(segs, list) else []:
            audio = seg.get("audio") if isinstance(seg, dict) else None
            if isinstance(audio, str) and audio and not re.match(r"^https?://", audio, re.I):
                out.append(resolve_path(audio, base))
    return out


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
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def validate_project(project: dict, base: Path, cached_tts: dict | None = None,
                     notes: list[str] | None = None, measured: dict[str, float] | None = None) -> list[str]:
    """Every problem found, as readable messages. Empty list = valid.

    notes: if given, gets cue timings that can't be checked yet (an untilText on a TTS line that isn't
    narrated, for a cue starting after its start word; a cue starting within a frame of the end of its
    segment or of the video when that end depends on a line not narrated yet or on a probed audio
    length). They are not errors: re-validate with cached_tts once the narration exists.

    cached_tts: {(part index, segment index): (mp3 path, words, alignment kind)} for TTS segments whose
    narration is already cached (see cached_entry). Their phrase cues are then checked against the words
    that will actually render, with real times, instead of against the text.

    measured: {audio path: seconds} from composition_audio_seconds. Those lengths are exact (the
    composition measures them the same way), so cues near a segment's end are decided, not noted.

    Cue timing follows vox-remotion metadata.ts placeCue: wherever a segment's length and position are
    known before narration (explicit durationInSeconds, silent segments, your own audio, cached
    narration), a cue that starts past its segment, ends before the video starts, or sits on a segment
    shorter than one frame is reported here instead of failing the render after credits are spent."""
    errors: list[str] = []

    def err(where: str, msg: str):
        errors.append(f"{where}: {msg}" if where else msg)

    def non_finite(value, where: str):
        if isinstance(value, float) and not math.isfinite(value):
            err(where, "must be a finite number (NaN and Infinity can't be rendered)")
        elif isinstance(value, dict):
            for k, v in value.items():
                non_finite(v, f"{where}.{k}" if where else str(k))
        elif isinstance(value, list):
            for i, v in enumerate(value):
                non_finite(v, f"{where}[{i}]")

    # JSON files may hold NaN/Infinity (Python reads them; the composition can't): report them and stop
    # here, so none of the timing arithmetic below ever sees one.
    non_finite(project, "")
    if errors:
        return errors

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

    fps = int(project["fps"]) if _is_num(project.get("fps")) and project["fps"] == int(project["fps"]) \
        and 1 <= project["fps"] <= 60 else 30
    default_pad = project.get("segmentPadSeconds") if _is_num(project.get("segmentPadSeconds")) else 0.35
    video_frames = None  # total frames once every segment's length is known (set after the segment loop)
    video_range = (0, 0)  # the fewest and most frames the video may have (probed lengths can differ a little)

    def check_cue(where: str, kind: str, cue, seg: dict | None):
        """seg = the segment's timing info (None = a top-level cue with absolute times)."""
        if not isinstance(cue, dict):
            err(where, "must be an object")
            return
        if kind == "overlay":
            if cue.get("type") not in OVERLAY_TYPES:
                err(f"{where}.type", f"must be one of {', '.join(OVERLAY_TYPES)}")
                return
            # A verse's follow lights its words as the segment's narration speaks them (matched at render
            # time, like atText). Elsewhere it has nothing to follow: say so, but it isn't an error.
            if cue.get("type") == "verse" and cue.get("follow") is True and notes is not None:
                if seg is None:
                    notes.append(f"{where}.follow: only works on a verse inside a segment (it lights each word as that "
                                 "segment's narration speaks it); on a top-level cue it is ignored.")
                elif seg.get("words") == []:
                    notes.append(f"{where}.follow: this segment has no narration words to follow (a silent segment, "
                                 "or audio without a transcript), so no word will light.")
            if cue.get("type") == "verse":
                # Same rule as the zod schema: a blank or punctuation-only line has no word to lay out
                # and would fail the render after narration is paid for.
                def lettered(v) -> bool:
                    return isinstance(v, str) and any(unicodedata.category(ch).startswith("L") for ch in v)
                lines = cue.get("lines")
                if not isinstance(lines, list) or not lines:
                    err(f"{where}.lines", "must be a list of Devanagari lines (one per pada)")
                else:
                    for li, line in enumerate(lines):
                        if not lettered(line):
                            err(f"{where}.lines[{li}]", "must contain letters (a blank or punctuation-only line "
                                                        "has nothing to draw)")
                tr = cue.get("transliteration")
                for li, line in enumerate(tr if isinstance(tr, list) else []):
                    if not lettered(line):
                        err(f"{where}.transliteration[{li}]", "must contain letters")
                meaning = cue.get("translation")
                for li, para in enumerate(meaning if isinstance(meaning, list) else [] if meaning is None else [meaning]):
                    if not lettered(para):
                        err(f"{where}.translation" + (f"[{li}]" if isinstance(meaning, list) else ""), "must contain letters")
        for w, path in cue_assets(kind, cue, where):
            check_file(w, path, WEB_IMAGE_EXTS | CONVERT_IMAGE_EXTS, "image")
        for key in cue:
            fix = TIMING_TYPOS.get(key.lower()) if key not in SEGMENT_CUE_TIMING else None
            if fix and fix not in cue and not (kind == "overlay" and key == "text" and cue.get("type") == "date"):
                also = " (or 'untilText' to end on a phrase)" if key.lower() in END_TIME_TYPOS and seg is not None else ""
                err(f"{where}.{key}", f"unknown key — did you mean '{fix}'{also}?")
        if seg is None:
            n_before = len(errors)
            check_nonneg(f"{where}.atSec", cue.get("atSec") if "atSec" in cue else -1)
            check_nonneg(f"{where}.durationInSeconds",
                         cue.get("durationInSeconds") if "durationInSeconds" in cue else 0, positive=True)
            for k in ("atText", "untilText", "offsetSec"):
                if k in cue:
                    err(f"{where}.{k}", "only works on cues inside a segment (top-level cues use absolute atSec)")
            # Same rule as resolveManifest: a cue starting on or after the last frame would never show.
            at = cue.get("atSec")
            if len(errors) == n_before and video_frames is not None and _is_num(at):
                first, (lo, hi) = js_round(at * fps), video_range
                if first >= hi:
                    err(f"{where}.atSec", f"starts at {at:.2f}s, but the video is only "
                                          f"{video_frames / fps:.2f}s long (top-level atSec counts from the start of the video)")
                elif first >= lo and notes is not None:
                    notes.append(f"{where}.atSec: starts at {at:.2f}s, within a frame of the end of the video (about "
                                 f"{video_frames / fps:.2f}s long); audio lengths are measured slightly differently at "
                                 "render time, so the render may reject it. Start it a little earlier to be safe.")
            return
        n_before = len(errors)
        check_nonneg(f"{where}.atSec", cue.get("atSec"))
        check_nonneg(f"{where}.durationInSeconds", cue.get("durationInSeconds"), positive=True)
        if cue.get("offsetSec") is not None and not _is_num(cue["offsetSec"]):
            err(f"{where}.offsetSec", "must be a number of seconds (negative = earlier)")
        words, timed = seg["words"], seg["timed"]
        for k in ("atText", "untilText"):
            if k not in cue:
                continue
            if not (isinstance(cue[k], str) and phrase_tokens(cue[k])):
                err(f"{where}.{k}", "must be a phrase from this segment's narration")
            elif words is None:
                err(f"{where}.{k}", "can't be checked on a narrated segment trimmed with audioStartSec/audioEndSec "
                                    "(word times only exist after narration); use atSec instead")
            elif not words:
                err(f"{where}.{k}", "this segment has no captions to match: use atSec, or give its audio a 'transcript'")
        if len(errors) > n_before:
            return

        def missing(k: str, after: str = "") -> None:
            hint = seg.get("stale_hint") if find_phrase_words(seg.get("text_words") or [], cue[k]) else None
            err(f"{where}.{k}", f"'{cue[k]}' is not in this segment's narration{after}" + (f" — {hint}" if hint else ""))

        # Mirrors placeCue: where the cue starts (rel, seconds into the segment), then where it ends.
        offset = cue.get("offsetSec") or 0
        start_word, rel = 0, cue.get("atSec") or 0
        if "atText" in cue:
            hit = find_phrase_words(words, cue["atText"])
            if hit is None:
                missing("atText")
                return
            start_word = hit[0]
            rel = words[hit[0]]["startSec"] if timed else None
        lowest = (rel if rel is not None else 0) + offset  # an untimed atText word starts at 0 s or later
        rel = None if rel is None else rel + offset
        frames = seg["frames"]
        if frames is not None:
            # (lo, hi) = the fewest and most frames the composition may give this segment: exact unless its
            # start depends on a line not narrated yet or its length (or an earlier one) is probed.
            first, (lo, hi) = js_round(lowest * fps), seg["frames_range"]
            at_least = "" if rel is not None else "at least "
            if first >= hi:
                err(where, f"starts {at_least}{lowest:.2f}s into a segment that is only {frames / fps:.2f}s long")
                return
            if first >= lo and notes is not None:
                why = ("its position depends on a line that isn't narrated yet, so it may not fit once that line "
                       "is narrated (start it a little earlier to be safe)" if seg["start_frame"] is None else
                       "audio lengths are measured slightly differently at render time, so the render may reject it. "
                       "Start it a little earlier to be safe")
                notes.append(f"{where}: starts {at_least}{lowest:.2f}s into a segment about {frames / fps:.2f}s long, "
                             f"within a frame of its end; {why}.")
        end = None
        if "untilText" in cue:
            # From the first word still being spoken when the cue starts, never before the atText word.
            frm = start_word
            if timed and rel is not None:
                frm = max(start_word, next((i for i, w in enumerate(words) if w["endSec"] > rel), len(words)))
            hit = find_phrase_words(words, cue["untilText"], frm)
            if hit is None:
                missing("untilText", " after the cue starts" if find_phrase_words(words, cue["untilText"]) else "")
                return
            if timed:
                end = words[hit[1]]["endSec"] + 0.25
            elif notes is not None and lowest > 0:
                # Untimed (TTS not narrated yet): only the phrase order is known. A cue that starts after
                # its start word (atSec, or a positive offsetSec) may begin after the phrase is spoken.
                after = f"{lowest:.2f}s into the segment" if "atText" not in cue else \
                    f"{lowest:g}s after '{cue['atText']}'"
                notes.append(f"{where}.untilText: can't be timed until this line is narrated: '{cue['untilText']}' "
                             f"must still be spoken after the cue starts ({after}). It is checked again right "
                             "after narration, before the render starts.")
        elif cue.get("durationInSeconds") is not None:
            end = None if rel is None else rel + cue["durationInSeconds"]
        elif frames is not None:
            end = seg["frames_range"][1] / fps  # the longest it may be: an error only if every length fails
        if end is not None and rel is not None and seg["start_frame"] is not None:
            seg_start = seg["start_hi"] / fps  # the latest it may start (a later start never makes this pass)
            if seg_start + end <= max(0, seg_start + rel):
                err(where, f"ends before it starts: offsetSec {offset:g} leads it in before the start of the video "
                           f"(this segment starts {seg_start:.2f}s in)")

    def segment_words(seg: dict, base: Path, cached) -> tuple[list[dict] | None, bool]:
        """(caption words the composition will match phrases against, whether their times are real).
        None = unknowable before narration (a trimmed TTS line that isn't cached yet)."""
        try:
            if not seg.get("audio"):
                text = seg.get("text")
                if not isinstance(text, str):
                    return [], False
                if cached is not None:
                    # What will render: the cached words, windowed like build_manifest does.
                    return clean_words(window_words(cached[1], seg.get("audioStartSec"), seg.get("audioEndSec"))), True
                if seg.get("audioStartSec") is not None or seg.get("audioEndSec") is not None:
                    return None, False
                return predicted_tts_words(sanitize_text(text)), False
            # Same source as build_manifest: explicit words, else the transcript.
            words = seg.get("words") or None
            if words is None and seg.get("transcript"):
                data = json.loads(resolve_path(seg["transcript"], base).read_text())
                words = words_from_transcript(data) if isinstance(data, dict) else None
            if not isinstance(words, list):
                return [], False
            return clean_words(window_words(words, seg.get("audioStartSec"), seg.get("audioEndSec"))), True
        except (ValueError, TypeError, KeyError, AttributeError, OSError):
            return [], False

    probed: dict[str, float | None] = dict(measured or {})

    def file_seconds(path: Path) -> float | None:
        if str(path) not in probed:
            probed[str(path)] = audio_seconds(path) if path.is_file() else None
        return probed[str(path)]

    def is_measured(seg: dict, cached) -> bool:
        if not measured:
            return False
        if seg.get("audio"):
            return isinstance(seg["audio"], str) and str(resolve_path(seg["audio"], base)) in measured
        return cached is not None and str(Path(cached[0])) in measured

    def segment_length(sw: str, seg: dict, cached) -> tuple[float | None, bool]:
        """(segment seconds as resolveManifest will compute them or None when unknown before narration,
        whether they come from probing a file: ffprobe can read up to PROBE_TOLERANCE shorter than the
        composition's own probe)."""
        d = seg.get("durationInSeconds")
        a_start, a_end = seg.get("audioStartSec"), seg.get("audioEndSec")
        if not (a_start is None or _is_num(a_start)) or not (a_end is None or _is_num(a_end)):
            return None, False
        length, what = None, "the audio file"
        if seg.get("audio"):
            if isinstance(seg["audio"], str) and not re.match(r"^https?://", seg["audio"], re.I):
                length = file_seconds(resolve_path(seg["audio"], base))
        elif cached is not None:
            length, what = file_seconds(Path(cached[0])), "this line's narration"
        if length is not None:
            # The window must lie inside the take, or the segment plays a blip or a silent tail.
            if a_start is not None and a_start >= length:
                err(f"{sw}.audioStartSec", f"{a_start:g}s is past the end of {what} ({length:.2f}s long)")
                return None, False
            # With its own durationInSeconds the segment's length ignores audioEndSec (the take just ends).
            if d is None and a_end is not None and a_end > length + PROBE_TOLERANCE:
                err(f"{sw}.audioEndSec", f"{a_end:g}s is past the end of {what} ({length:.2f}s long); "
                                         "use padSeconds or durationInSeconds to hold the image longer")
                return None, False
        if d is not None:
            return (float(d) if _is_num(d) and d > 0 else None), False
        if not seg.get("audio") and cached is None:
            return None, False
        if a_end is None and length is None:
            return None, False
        pad = seg.get("padSeconds") if _is_num(seg.get("padSeconds")) else default_pad
        end = a_end if a_end is not None else length
        return max(0.1, end - (a_start or 0)) + pad, a_end is None and not is_measured(seg, cached)

    # (where, kind, cue, segment info) for segment cues, checked once the timeline is known.
    pending: list[tuple[str, str, object, dict]] = []
    # Timeline in the composition's order: each part's intro, then its segments (None = length unknown).
    timeline: list[tuple[float | None, dict | None]] = []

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
    for k in ("imageDim", "sepia", "grain", "vignette", "tone"):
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
        intro = part.get("introDurationInSeconds")
        intro = 3.2 if intro is None else (intro if _is_num(intro) else None)
        if "accent" in part and not (isinstance(part["accent"], str) and HEX_RE.fullmatch(part["accent"])):
            err(f"{pw}.accent", "must be a 6-digit hex colour like #d4a24e")
        for ti, track in enumerate(part.get("videoTracks") or []):
            for ci, clip in enumerate((track or {}).get("clips") or []):
                check_file(f"{pw}.videoTracks[{ti}].clips[{ci}].src", (clip or {}).get("src"), VIDEO_EXTS, "video")
        segs = part.get("segments")
        if not isinstance(segs, list) or not segs:
            err(f"{pw}.segments", "must be a non-empty list")
            continue
        timeline.append((intro, None))
        for si, seg in enumerate(segs):
            sw = f"{pw}.segments[{si}]"
            if not isinstance(seg, dict):
                err(sw, "must be an object")
                timeline.append((None, None))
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
                        except (ValueError, OSError, TypeError, AttributeError) as e:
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
            cached = (cached_tts or {}).get((pi, si)) if not audio and isinstance(text, str) else None
            info = {"where": sw, "start_frame": None, "frames": None, "has_cues": False}
            info["length"], info["probed"] = segment_length(sw, seg, cached)
            timeline.append((info["length"], info))
            if seg.get("maps") is not None or seg.get("overlays") is not None:
                info["words"], info["timed"] = segment_words(seg, base, cached)
                if cached is not None and cached[2] != "characters":
                    # Cached before captions kept the text as written (numbers spelled out, etc.).
                    info["text_words"] = predicted_tts_words(sanitize_text(text))
                    shown = " ".join(w["text"] for w in info["words"][:12])
                    info["stale_hint"] = (f"this line's cached narration ({Path(cached[0]).with_suffix('.json')}) was made by "
                                          f"an older version and its captions read \"{shown}…\"; delete that file and its "
                                          ".mp3 to narrate the line again (billed once), or match the cached words")
                for kind, key in (("map", "maps"), ("overlay", "overlays")):
                    cues = seg.get(key)
                    if cues is None:
                        continue
                    if not isinstance(cues, list):
                        err(f"{sw}.{key}", "must be a list")
                        continue
                    info["has_cues"] = info["has_cues"] or bool(cues)
                    for ci, cue in enumerate(cues):
                        pending.append((f"{sw}.{key}[{ci}]", kind, cue, info))

    # Lay the timeline out in frames exactly like vox-remotion buildTimeline (cumulative rounding).
    # slack = how far t_sec may be off, from earlier probed lengths.
    t_sec: float | None = 0.0
    slack = 0.0
    for length, info in timeline:
        tol = PROBE_TOLERANCE if info is not None and info["probed"] else 0.0
        if info is not None:
            info["start_frame"] = js_round(t_sec * fps) if t_sec is not None else None
            info["start_hi"] = js_round((t_sec + slack) * fps) if t_sec is not None else None
            if length is not None:
                frames = (js_round((t_sec + length) * fps) - info["start_frame"]) if t_sec is not None \
                    else js_round(length * fps)
                lo, hi = frames, frames
                if t_sec is None or slack or tol:
                    # Cumulative rounding gives floor or ceil of length * fps frames, wherever it starts.
                    lo, hi = js_floor((length - tol) * fps), js_floor((length + tol) * fps) + 1
                    if t_sec is not None:
                        lo = max(lo, js_round((t_sec - slack + length - tol) * fps) - js_round((t_sec + slack) * fps))
                        hi = min(hi, js_round((t_sec + slack + length + tol) * fps) - js_round((t_sec - slack) * fps))
                    lo, hi = min(lo, frames), max(hi, frames)
                    if not tol and abs(length * fps - round(length * fps)) < 1e-9:
                        # A whole number of frames lands as exactly that many, wherever it starts.
                        lo = hi = frames = js_round(length * fps)
                info["frames"], info["frames_range"] = frames, (lo, hi)
            if info["has_cues"] and info["frames"] is not None and info["frames_range"][1] <= 0:
                err(info["where"], f"is shorter than one frame ({info['length']:g}s at {fps} fps), so its "
                                   "maps/overlays can't be placed")
                info["frames"] = None  # reported once, not again for every cue
        if length is None or t_sec is None:
            t_sec = None
        elif length > 0:
            t_sec += length
            slack += tol
            if not math.isfinite(t_sec * fps):
                t_sec = None  # absurdly long (overflows): positions after it can't be laid out
    if t_sec is not None and isinstance(parts, list) and all(isinstance(p, dict) for p in parts):
        outro_start = js_round(t_sec * fps)
        outro_sec = project.get("outroDurationInSeconds") if _is_num(project.get("outroDurationInSeconds")) else 3
        outro_sec = outro_sec if project.get("outro") else 0
        outro = js_round((t_sec + outro_sec) * fps) - outro_start if outro_sec else 0
        video_frames = max(outro_start + outro, fps)
        video_range = (min(max(js_round((t_sec - slack + outro_sec) * fps), fps), video_frames),
                       max(max(js_round((t_sec + slack + outro_sec) * fps), fps), video_frames))
    for where, kind, cue, info in pending:
        check_cue(where, kind, cue, info)
    if notes is not None:
        verse_overlap_notes(project, pending, notes)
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


def verse_overlap_notes(project: dict, pending: list, notes: list[str]) -> None:
    """A verse owns the frame (vox-remotion HistoryVideo): every other overlay fades out while one is up.
    Say so for overlays that may share the screen with a verse: in the same segment, or top-level cues
    whose atSec windows overlap."""
    def is_verse(c) -> bool:
        return isinstance(c, dict) and c.get("type") == "verse"

    by_segment: dict[int, list[tuple[str, dict]]] = {}
    for where, kind, cue, info in pending:
        if kind == "overlay" and isinstance(cue, dict) and cue.get("type") in OVERLAY_TYPES:
            by_segment.setdefault(id(info), []).append((where, cue))
    for cues in by_segment.values():
        verses = [w for w, c in cues if is_verse(c)]
        if verses:
            for w, c in cues:
                if not is_verse(c):
                    notes.append(f"{w}: shares its segment with the verse at {verses[0]}; while the verse is up this "
                                 f"{c['type']} fades out (a verse owns the frame), so time it before or after the verse "
                                 "if it must be seen.")
    top = project.get("overlays")
    if not isinstance(top, list):
        return

    def window(c) -> tuple[float, float] | None:
        a, d = c.get("atSec"), c.get("durationInSeconds")
        return (a, a + d) if _is_num(a) and _is_num(d) else None

    for vi, v in enumerate(top):
        vw = window(v) if is_verse(v) else None
        if vw is None:
            continue
        for ci, c in enumerate(top):
            cw = window(c) if isinstance(c, dict) and not is_verse(c) and c.get("type") in OVERLAY_TYPES else None
            if cw is not None and cw[0] < vw[1] and vw[0] < cw[1]:
                notes.append(f"overlays[{ci}]: overlaps the verse at overlays[{vi}]; while the verse is up this "
                             f"{c['type']} fades out (a verse owns the frame).")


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


def cached_entry(cache_dir: Path, key: str) -> tuple[Path, list[dict], str | None] | None:
    """(mp3, words, alignment kind) for a cached narration, or None if it isn't cached (or the entry is
    unreadable). kind is "characters" (ElevenLabs' alignment of the text as sent: captions match it),
    "normalized" (numbers etc. spelled out) or None for entries written before the kind was recorded
    (either: the first render_history release cached the normalized alignment)."""
    mp3, meta = cache_dir / f"{key}.mp3", cache_dir / f"{key}.json"
    if not (mp3.is_file() and meta.is_file()):
        return None
    try:
        data = json.loads(meta.read_text())
    except (OSError, ValueError):
        return None
    if not isinstance(data, dict):
        return None
    kind = data.get("alignmentKind") if isinstance(data.get("alignmentKind"), str) else None
    # Words are re-derived from the stored alignment, so parser fixes apply without paying again.
    if isinstance(data.get("alignment"), dict):
        return mp3, words_from_alignment(data["alignment"]), kind
    return (mp3, data["words"], kind) if isinstance(data.get("words"), list) else None


def cached_words(cache_dir: Path, key: str) -> list[dict] | None:
    """Words for a cached narration, or None if it isn't cached (or the cache entry is unreadable)."""
    entry = cached_entry(cache_dir, key)
    return entry[1] if entry else None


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
    kind = "characters" if resp.alignment else "normalized"
    get = (lambda n: align.get(n)) if isinstance(align, dict) else (lambda n: getattr(align, n, None))
    alignment = {n: list(get(n) or []) for n in
                 ("characters", "character_start_times_seconds", "character_end_times_seconds")} if align else {}
    cache_dir.mkdir(parents=True, exist_ok=True)
    # The mp3 lands before its meta, and an entry only counts as cached once both exist.
    _write_atomic(mp3, base64.b64decode(audio_b64))
    _write_atomic(cache_dir / f"{key}.json", json.dumps({"text": text, "alignment": alignment, "alignmentKind": kind}).encode())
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
