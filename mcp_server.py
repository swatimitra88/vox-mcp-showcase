#!/usr/bin/env python3
"""
Text-to-Speech MCP Server — ElevenLabs integration for Claude Desktop.

Setup (one time):
    pip install mcp elevenlabs

Add to Claude Desktop config:
    Mac:     ~/Library/Application Support/Claude/claude_desktop_config.json
    Windows: %APPDATA%\\Claude\\claude_desktop_config.json

    {
      "mcpServers": {
        "tts": {
          "command": "python",
          "args": ["/path/to/mcp_server.py"]
        }
      }
    }

Then restart Claude Desktop and say things like:
    "Say hello world using Rachel's voice"
    "Read this paragraph in a calm whisper"
    "Generate rain ambience for 10 seconds"
    "Speak these 3 lines and save them as separate files"
    "Turn this audio file into Adam's voice"
    "Transcribe this recording"
"""
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from typing import Optional

from mcp.server.fastmcp import FastMCP

# ---------------------------------------------------------------------------
# Config helpers
# ---------------------------------------------------------------------------

CONFIG_PATH = Path(__file__).parent / "config.json"


def load_config() -> dict:
    """
    Load user configuration from config.json.

    Returns:
        dict: Parsed config, or empty dict if the file does not exist.
    """
    if not CONFIG_PATH.exists():
        return {}
    with open(CONFIG_PATH) as f:
        return json.load(f)


def save_config(cfg: dict) -> None:
    """
    Persist the configuration dictionary to config.json.

    Args:
        cfg (dict): Full config object to write.
    """
    with open(CONFIG_PATH, "w") as f:
        json.dump(cfg, f, indent=2)


def get_api_key() -> str:
    """
    Retrieve the ElevenLabs API key from config.json or the
    ELEVENLABS_API_KEY environment variable.

    Returns:
        str: Valid API key string.

    Raises:
        ValueError: If no key is found or the placeholder value is still set.
    """
    cfg = load_config()
    key = cfg.get("api_key") or os.getenv("ELEVENLABS_API_KEY", "")
    if not key or key == "YOUR_ELEVENLABS_API_KEY":
        raise ValueError(
            "ElevenLabs API key not configured. "
            "Run: set_api_key('your-key-here') "
            "or edit config.json directly."
        )
    return key


def resolve_voice(name_or_id: str) -> tuple[str, str]:
    """
    Resolve a friendly voice name or raw voice ID to a (label, voice_id) pair.

    Matching order:
        1. Exact case-insensitive name match against config voices.
        2. Partial name match against config voices.
        3. Fall back — treat input as a raw ElevenLabs voice ID.

    Args:
        name_or_id (str): A voice name (e.g. "Rachel") or a raw ElevenLabs voice ID.

    Returns:
        tuple[str, str]: (display_name, elevenlabs_voice_id)
    """
    cfg = load_config()
    voices = cfg.get("voices", {})
    for name, vid in voices.items():
        if name.lower() == name_or_id.lower():
            return name, vid
    for name, vid in voices.items():
        if name_or_id.lower() in name.lower():
            return name, vid
    return name_or_id, name_or_id


def get_output_dir() -> Path:
    """
    Resolve the audio output directory from config, creating it if needed.

    Returns:
        Path: Absolute path to the output directory.
    """
    cfg = load_config()
    path = Path(cfg.get("output_dir", "~/Downloads/tts_output")).expanduser()
    path.mkdir(parents=True, exist_ok=True)
    return path


def play_audio(path: str) -> None:
    """
    Play an audio file using the platform's default player (non-blocking).
    Silently swallows any errors so synthesis is never interrupted.

    Args:
        path (str): Absolute path to the audio file to play.
    """
    try:
        if sys.platform == "darwin":
            subprocess.Popen(["afplay", path])
        elif sys.platform.startswith("linux"):
            for player in ["mpg123", "aplay", "ffplay"]:
                try:
                    subprocess.Popen([player, path])
                    return
                except FileNotFoundError:
                    continue
        elif sys.platform == "win32":
            os.startfile(path)
    except Exception:
        pass


def get_el_client():
    """
    Create and return an authenticated ElevenLabs API client.

    Returns:
        ElevenLabs: Authenticated client instance.

    Raises:
        ValueError: If the API key is not configured.
    """
    from elevenlabs.client import ElevenLabs
    return ElevenLabs(api_key=get_api_key())


# ---------------------------------------------------------------------------
# Presets & Moods
# ---------------------------------------------------------------------------

PRESETS: dict[str, dict] = {
    "balanced":   dict(stability=0.50, similarity_boost=0.75, style=0.00, use_speaker_boost=True,  speed=1.00),
    "calm":       dict(stability=0.85, similarity_boost=0.60, style=0.00, use_speaker_boost=False, speed=0.90),
    "expressive": dict(stability=0.30, similarity_boost=0.85, style=0.45, use_speaker_boost=True,  speed=1.05),
    "clear":      dict(stability=0.75, similarity_boost=0.90, style=0.00, use_speaker_boost=True,  speed=1.00),
    "narrative":  dict(stability=0.60, similarity_boost=0.80, style=0.20, use_speaker_boost=True,  speed=0.95),
}

MOODS: dict[str, dict] = {
    "happy":        dict(stability=0.35, similarity_boost=0.80, style=0.50, use_speaker_boost=True,  speed=1.10, description="Upbeat and cheerful"),
    "excited":      dict(stability=0.20, similarity_boost=0.85, style=0.65, use_speaker_boost=True,  speed=1.20, description="High energy, enthusiastic"),
    "sad":          dict(stability=0.70, similarity_boost=0.70, style=0.30, use_speaker_boost=False, speed=0.85, description="Slow, heavy, emotional"),
    "angry":        dict(stability=0.15, similarity_boost=0.90, style=0.70, use_speaker_boost=True,  speed=1.15, description="Intense, forceful"),
    "scared":       dict(stability=0.20, similarity_boost=0.75, style=0.55, use_speaker_boost=False, speed=1.10, description="Shaky, anxious, tense"),
    "whisper":      dict(stability=0.90, similarity_boost=0.65, style=0.05, use_speaker_boost=False, speed=0.80, description="Soft, hushed, intimate"),
    "professional": dict(stability=0.80, similarity_boost=0.85, style=0.05, use_speaker_boost=True,  speed=1.00, description="Polished, authoritative"),
    "storytelling": dict(stability=0.55, similarity_boost=0.80, style=0.35, use_speaker_boost=True,  speed=0.92, description="Warm, engaging, slightly dramatic"),
    "meditation":   dict(stability=0.95, similarity_boost=0.60, style=0.00, use_speaker_boost=False, speed=0.75, description="Deeply calm, slow, soothing"),
    "dramatic":     dict(stability=0.25, similarity_boost=0.88, style=0.80, use_speaker_boost=True,  speed=0.95, description="Theatrical, over-the-top expressive"),
    "sarcastic":    dict(stability=0.30, similarity_boost=0.80, style=0.60, use_speaker_boost=True,  speed=1.05, description="Wry, dry, playful"),
    "friendly":     dict(stability=0.45, similarity_boost=0.78, style=0.35, use_speaker_boost=True,  speed=1.05, description="Warm, approachable, conversational"),
    "newscast":     dict(stability=0.85, similarity_boost=0.88, style=0.05, use_speaker_boost=True,  speed=1.05, description="Formal broadcast journalism style"),
    "bedtime":      dict(stability=0.90, similarity_boost=0.65, style=0.10, use_speaker_boost=False, speed=0.78, description="Gentle, slow, soothing for sleep"),
    "villain":      dict(stability=0.40, similarity_boost=0.85, style=0.75, use_speaker_boost=True,  speed=0.90, description="Menacing, slow, theatrical"),
}

MODELS: dict[str, str] = {
    "multilingual": "eleven_multilingual_v2",
    "turbo":        "eleven_turbo_v2_5",
    "flash":        "eleven_flash_v2_5",
    "monolingual":  "eleven_monolingual_v1",
}


def _resolve_settings(preset: str, mood: str, overrides: dict) -> dict:
    """
    Merge voice parameter settings with priority: overrides > mood > preset.

    Args:
        preset    (str):  Base tone preset name (e.g. "balanced", "calm").
        mood      (str):  Emotional overlay name (e.g. "happy", "villain"). May be None.
        overrides (dict): Per-call parameter overrides (stability, style, speed, etc.).

    Returns:
        dict: Final merged voice settings ready for ElevenLabs VoiceSettings.
    """
    base = dict(PRESETS.get(preset, PRESETS["balanced"]))
    if mood and mood in MOODS:
        mood_s = {k: v for k, v in MOODS[mood].items() if k != "description"}
        base.update(mood_s)
    for k, v in overrides.items():
        if v is not None:
            base[k] = v
    return base


def _do_synthesize(text: str, voice_id: str, settings: dict,
                   model: str = "eleven_multilingual_v2") -> bytes:
    """
    Call the ElevenLabs TTS API and return raw audio bytes.

    Args:
        text     (str):  The text to synthesize.
        voice_id (str):  ElevenLabs voice ID.
        settings (dict): Voice settings (stability, similarity_boost, style, etc.).
        model    (str):  ElevenLabs model ID.

    Returns:
        bytes: Raw MP3 audio data.

    Raises:
        ElevenLabsError: On API failure.
    """
    from elevenlabs import VoiceSettings
    client = get_el_client()
    vs = VoiceSettings(
        stability=settings.get("stability", 0.5),
        similarity_boost=settings.get("similarity_boost", 0.75),
        style=settings.get("style", 0.0),
        use_speaker_boost=settings.get("use_speaker_boost", True),
        speed=settings.get("speed", 1.0),
    )
    audio_gen = client.text_to_speech.convert(
        voice_id=voice_id,
        text=text,
        model_id=model,
        voice_settings=vs,
        output_format="mp3_44100_128",
    )
    return b"".join(audio_gen)


# ---------------------------------------------------------------------------
# Text enhancement / preprocessing
# ---------------------------------------------------------------------------

# Symbols that ElevenLabs often mispronounces — expand them to words first.
_SYMBOL_MAP: list[tuple] = [
    # Currency — handle digit-adjacent cases: $5 → "5 dollars"
    (re.compile(r'\$(\d[\d,.]*)'),   r'\1 dollars'),
    (re.compile(r'€(\d[\d,.]*)'),    r'\1 euros'),
    (re.compile(r'£(\d[\d,.]*)'),    r'\1 pounds'),
    (re.compile(r'¥(\d[\d,.]*)'),    r'\1 yen'),
    # Percentage — 80% → "80 percent"
    (re.compile(r'(\d[\d,.]*)\s*%'), r'\1 percent'),
    # Standalone symbols
    (re.compile(r' & '),             ' and '),
    (re.compile(r'&'),               ' and '),
    (re.compile(r'@'),               ' at '),
    (re.compile(r'#(\d+)'),          r'number \1'),
    (re.compile(r'#'),               ' hash '),
    (re.compile(r'\+'),              ' plus '),
    (re.compile(r'='),               ' equals '),
    (re.compile(r'°'),               ' degrees '),
    (re.compile(r'×'),               ' times '),
    (re.compile(r'÷'),               ' divided by '),
    (re.compile(r'→'),               ' to '),
    (re.compile(r'©'),               ' copyright '),
    (re.compile(r'®'),               ' registered '),
    (re.compile(r'™'),               ' trademark '),
]


def _enhance_text(text: str) -> tuple[str, list[str]]:
    """
    Pre-process raw text to improve TTS pronunciation and pacing.

    Transformations applied in order:
        1. Currency/percentage symbol expansion  ($5 → "5 dollars", 80% → "80 percent")
        2. Other symbol expansion  (& → and, @ → at, # → number, etc.)
        3. Ellipsis → natural spoken pause  (... → ,)
        4. Em-dash → spoken pause  (— → ,)
        5. Extra whitespace cleanup

    Args:
        text (str): Raw input text.

    Returns:
        tuple[str, list[str]]: (enhanced_text, list_of_human_readable_changes)
    """
    changes: list[str] = []
    result = text

    for pattern, replacement in _SYMBOL_MAP:
        new = pattern.sub(replacement, result)
        if new != result:
            # Describe the change concisely
            sample = pattern.pattern.replace(r'\d[\d,.]*', 'N').replace(r'\d+', 'N')
            changes.append(f"symbol: {sample!r} → {replacement!r}")
            result = new

    # Ellipsis → pause
    new = re.sub(r'\.{3,}', ', ', result)
    if new != result:
        changes.append("'...' → natural pause ','")
        result = new

    # Em-dash → pause
    new = re.sub(r'\s*—\s*', ', ', result)
    if new != result:
        changes.append("em-dash '—' → pause ','")
        result = new

    # Collapse multiple spaces
    new = re.sub(r'  +', ' ', result).strip()
    if new != result:
        changes.append("extra whitespace cleaned")
        result = new

    return result, changes

# ---------------------------------------------------------------------------
# MCP Server
# ---------------------------------------------------------------------------

mcp = FastMCP("Text-to-Speech")


@mcp.tool()
def preview_text_enhancement(text: str) -> str:
    """
    Preview how text enhancement would rewrite input before synthesis.

    Args:
        text: Raw text to inspect.

    Returns:
        A human-readable preview showing the original text, the enhanced text,
        and a bullet list of the transformations that would be applied.

    Examples:
        preview_text_enhancement("Earn $500/day — guaranteed!")
        preview_text_enhancement("Growth is up 80%...")
    """
    enhanced, changes = _enhance_text(text)
    if not changes:
        return f"No enhancement changes needed.\n\nOriginal / Enhanced:\n{text}"

    lines = [
        "Text enhancement preview:",
        f"Original:  {text}",
        f"Enhanced:  {enhanced}",
        "",
        "Changes:",
    ]
    lines.extend(f"  - {change}" for change in changes)
    return "\n".join(lines)


# ── 1. speak ────────────────────────────────────────────────────────────────

@mcp.tool()
def speak(
    text: str,
    voice: str = None,
    preset: str = "balanced",
    mood: str = None,
    model: str = "multilingual",
    stability: float = None,
    similarity_boost: float = None,
    style: float = None,
    speed: float = None,
    filename: str = None,
    play: bool = None,
    enhance_text: bool = True,
) -> str:
    """
    Convert text to speech and save as an MP3 file.

    Args:
        text:             Text to speak (up to 5000 characters).
        voice:            Voice name (e.g. 'Rachel', 'Adam') or raw ElevenLabs voice ID.
                          Defaults to default_voice in config.json.
        preset:           Base tone — balanced | calm | expressive | clear | narrative
        mood:             Emotional overlay — happy | excited | sad | angry | scared |
                          whisper | professional | storytelling | meditation |
                          dramatic | sarcastic | friendly | newscast | bedtime | villain
        model:            multilingual (best) | turbo (fast) | flash (fastest) | monolingual
        stability:        0.0–1.0  fine-tune: consistency of the voice
        similarity_boost: 0.0–1.0  fine-tune: closeness to original voice
        style:            0.0–1.0  fine-tune: style exaggeration
        speed:            0.7–1.3  fine-tune: speaking rate
        filename:         Custom output filename (e.g. 'intro.mp3')
        play:             Auto-play after saving. Defaults to config.json setting.
        enhance_text:     Pre-process text for better pronunciation and pacing
                          (expands symbols, fixes ellipsis/em-dashes). Default True.
                          Use preview_text_enhancement() to see changes before synthesis.

    Examples:
        speak("Hello world!")
        speak("Welcome back!", voice="Adam", mood="friendly")
        speak("Breaking news...", voice="Nicole", mood="newscast")
        speak("Once upon a time...", voice="Dorothy", mood="storytelling", speed=0.9)
        speak("Breathe in slowly...", voice="Bella", mood="meditation")
        speak("Earn $500/day — guaranteed!", enhance_text=True)
    """
    cfg = load_config()
    voice_label, voice_id = resolve_voice(voice or cfg.get("default_voice", "Rachel"))
    model_id = MODELS.get(model, MODELS["multilingual"])
    overrides = {k: v for k, v in dict(stability=stability, similarity_boost=similarity_boost,
                                        style=style, speed=speed).items() if v is not None}
    settings = _resolve_settings(preset or cfg.get("default_preset", "balanced"),
                                  mood or cfg.get("default_mood"), overrides)

    enhance_note = ""
    if enhance_text:
        text, changes = _enhance_text(text)
        if changes:
            enhance_note = f"Enhanced:  {', '.join(changes)}\n"

    try:
        audio_bytes = _do_synthesize(text, voice_id, settings, model_id)
    except Exception as e:
        return f"Synthesis failed: {e}"

    out_dir = get_output_dir()
    safe = filename or f"tts_{voice_label.lower()}_{mood or preset}_{len(text)}chars.mp3"
    if not safe.endswith(".mp3"):
        safe += ".mp3"
    out_path = out_dir / safe
    out_path.write_bytes(audio_bytes)

    should_play = play if play is not None else cfg.get("auto_play", True)
    if should_play:
        play_audio(str(out_path))

    mood_line = f"Mood:    {mood}\n" if mood else ""
    return (
        f"Done!\n"
        f"File:    {out_path}\n"
        f"Voice:   {voice_label}\n"
        f"Preset:  {preset}  {mood_line}"
        f"Model:   {model}\n"
        f"{enhance_note}"
        f"Size:    {len(audio_bytes) / 1024:.1f} KB | Chars: {len(text)}"
    )


# ── 2. speak_batch ──────────────────────────────────────────────────────────

@mcp.tool()
def speak_batch(
    items: list[dict],
    default_voice: str = None,
    default_preset: str = "balanced",
    default_mood: str = None,
    default_model: str = "multilingual",
    play_each: bool = False,
    enhance_text: bool = True,
) -> str:
    """
    Synthesize multiple texts in one call — produces one MP3 per item.

    Args:
        items: List of objects. Each can have:
                 - text       (required) — the text to speak
                 - voice      (optional) — voice name or ID
                 - mood       (optional) — mood preset
                 - preset     (optional) — tone preset
                 - filename   (optional) — output filename
               Example:
                 [
                   {"text": "Hello!", "voice": "Rachel"},
                   {"text": "How are you?", "voice": "Adam", "mood": "friendly"},
                   {"text": "Goodbye!", "mood": "sad", "filename": "bye.mp3"}
                 ]
        default_voice:  Fallback voice for items that don't specify one.
        default_preset: Fallback preset for items that don't specify one.
        default_mood:   Fallback mood for items that don't specify one.
        default_model:  Model to use for all items (multilingual | turbo | flash).
        play_each:      Auto-play each file as it's generated.
        enhance_text:   Pre-process each text for better pronunciation/pacing. Default True.

    Returns:
        Summary listing every output file.
    """
    cfg = load_config()
    fallback_voice = default_voice or cfg.get("default_voice", "Rachel")
    model_id = MODELS.get(default_model, MODELS["multilingual"])
    out_dir = get_output_dir()
    results = []

    for i, item in enumerate(items, 1):
        text = item.get("text", "")
        if not text.strip():
            results.append(f"  [{i}] SKIPPED — empty text")
            continue

        voice_label, voice_id = resolve_voice(item.get("voice") or fallback_voice)
        mood    = item.get("mood")    or default_mood    or cfg.get("default_mood")
        preset  = item.get("preset")  or default_preset
        overrides = {k: item[k] for k in ("stability", "similarity_boost", "style", "speed")
                     if k in item and item[k] is not None}
        settings = _resolve_settings(preset, mood, overrides)
        enhanced_note = ""

        if enhance_text:
            text, changes = _enhance_text(text)
            if changes:
                enhanced_note = f"  ✎ {', '.join(changes)}"

        try:
            audio_bytes = _do_synthesize(text, voice_id, settings, model_id)
        except Exception as e:
            results.append(f"  [{i}] FAILED ({voice_label}): {e}")
            continue

        text_slug = text.strip()[:30].replace(" ", "_").lower()
        text_slug = "".join(c for c in text_slug if c.isalnum() or c == "_")
        filename = item.get("filename") or f"batch_{i:02d}_{voice_label.lower()}_{text_slug}.mp3"
        if not filename.endswith(".mp3"):
            filename += ".mp3"
        out_path = out_dir / filename
        out_path.write_bytes(audio_bytes)

        if play_each:
            play_audio(str(out_path))

        mood_tag = f" [{mood}]" if mood else ""
        results.append(
            f"  [{i}] {out_path.name}  —  {voice_label}{mood_tag}  {len(audio_bytes)//1024} KB{enhanced_note}"
        )

    return f"Batch complete — {len(items)} item(s):\n" + "\n".join(results) + f"\n\nAll files saved to: {out_dir}"


# ── 2b. speak_texts ─────────────────────────────────────────────────────────

@mcp.tool()
def speak_texts(
    texts: list[str],
    voice: str = None,
    preset: str = "balanced",
    mood: str = None,
    model: str = "multilingual",
    play_each: bool = False,
    enhance_text: bool = True,
) -> str:
    """
    The simplest batch tool — give a plain list of texts, get one MP3 per text.

    Perfect when you want to generate 4–5 sample lines, intro variants, or
    short clips without constructing a list of dicts.

    Args:
        texts:        Plain list of strings to speak. Each becomes its own MP3.
                      Example: ["Hello!", "Welcome back.", "Thanks for watching."]
        voice:        Voice name or ID for all items (e.g. 'Rachel', 'Adam').
                      Defaults to config default_voice.
        preset:       Tone preset — balanced | calm | expressive | clear | narrative
        mood:         Emotional overlay — happy | sad | excited | whisper | etc.
                      Applied to every item.
        model:        multilingual | turbo | flash | monolingual
        play_each:    Auto-play each file right after it's generated.
        enhance_text: Pre-process each text for better pronunciation/pacing. Default True.

    Returns:
        A numbered list of output file paths, one per text.

    Examples:
        speak_texts(["Hello!", "How are you?", "Goodbye!"])
        speak_texts(["Intro text", "Outro text"], voice="Adam", mood="friendly")
        speak_texts(["Line 1", "Line 2", "Line 3", "Line 4"], voice="Rachel", mood="professional")
        speak_texts(["Earn $500 — guaranteed!", "Up 80% this week..."], enhance_text=True)
    """
    cfg = load_config()
    voice_label, voice_id = resolve_voice(voice or cfg.get("default_voice", "Rachel"))
    model_id = MODELS.get(model, MODELS["multilingual"])
    settings = _resolve_settings(
        preset or cfg.get("default_preset", "balanced"),
        mood or cfg.get("default_mood"),
        {},
    )
    out_dir = get_output_dir()
    results = []

    for i, text in enumerate(texts, 1):
        if not text.strip():
            results.append(f"  [{i}] SKIPPED — empty text")
            continue

        enhanced_note = ""
        if enhance_text:
            text, changes = _enhance_text(text)
            if changes:
                enhanced_note = f"  ✎ {', '.join(changes)}"

        try:
            audio_bytes = _do_synthesize(text, voice_id, settings, model_id)
        except Exception as e:
            results.append(f"  [{i}] FAILED: {e}")
            continue

        slug = text.strip()[:35].replace(" ", "_").lower()
        slug = "".join(c for c in slug if c.isalnum() or c == "_")
        filename = f"text_{i:02d}_{slug}.mp3"
        out_path = out_dir / filename
        out_path.write_bytes(audio_bytes)

        if play_each:
            play_audio(str(out_path))

        size_kb = len(audio_bytes) // 1024
        results.append(f"  [{i}] {out_path}  ({size_kb} KB){enhanced_note}")

    success = sum(1 for r in results if "FAILED" not in r and "SKIPPED" not in r)
    header = f"Generated {success}/{len(texts)} MP3s:\n"
    footer = f"\n\nAll files saved to: {out_dir}"
    if success > 0:
        footer += "\n\nOpen folder:"
        if sys.platform == "darwin":
            footer += f"\n  open \"{out_dir}\""
        elif sys.platform == "win32":
            footer += f"\n  explorer \"{out_dir}\""
        else:
            footer += f"\n  xdg-open \"{out_dir}\""
    return header + "\n".join(results) + footer


# ── 3. speak_script ─────────────────────────────────────────────────────────

@mcp.tool()
def speak_script(
    lines: list[dict],
    output_filename: str = "script_output.mp3",
    merge: bool = True,
    play: bool = None,
) -> str:
    """
    Perform a multi-character script — each line can have a different voice and mood.
    Optionally merges all lines into one MP3 (requires pydub + ffmpeg).

    Args:
        lines: List of script lines. Each has:
                 - character  — name (used as voice if it matches a saved voice)
                 - text       — what they say
                 - voice      — (optional) override voice name/ID
                 - mood       — (optional) mood for this line
                 - preset     — (optional) preset for this line
               Example:
                 [
                   {"character": "Narrator", "text": "It was a dark night.", "mood": "dramatic"},
                   {"character": "Alice",    "text": "I'm not afraid.", "voice": "Bella", "mood": "scared"},
                   {"character": "Bob",      "text": "You should be.", "voice": "Clyde", "mood": "villain"}
                 ]
        output_filename: Filename for the merged output (if merge=True).
        merge:           Merge all lines into a single MP3. Requires pydub+ffmpeg.
                         If False, saves each line separately.
        play:            Auto-play the final output.

    Returns:
        Paths to output files and character summary.
    """
    cfg = load_config()
    model_id = MODELS["multilingual"]
    out_dir = get_output_dir()
    audio_segments = []
    results = []

    for i, line in enumerate(lines, 1):
        character = line.get("character", f"Speaker{i}")
        text = line.get("text", "")
        if not text.strip():
            continue

        voice_hint = line.get("voice") or character
        voice_label, voice_id = resolve_voice(voice_hint)
        mood    = line.get("mood")
        preset  = line.get("preset", "balanced")
        overrides = {k: line[k] for k in ("stability", "similarity_boost", "style", "speed")
                     if k in line and line[k] is not None}
        settings = _resolve_settings(preset, mood, overrides)

        try:
            audio_bytes = _do_synthesize(text, voice_id, settings, model_id)
        except Exception as e:
            results.append(f"  Line {i} [{character}] FAILED: {e}")
            continue

        audio_segments.append(audio_bytes)
        mood_tag = f" ({mood})" if mood else ""
        results.append(f"  Line {i}  {character:<15} {voice_label:<15}{mood_tag}")

        if not merge:
            fname = f"script_line{i:02d}_{character.lower()}.mp3"
            (out_dir / fname).write_bytes(audio_bytes)

    if merge and audio_segments:
        try:
            import io
            from pydub import AudioSegment
            combined = AudioSegment.empty()
            silence = AudioSegment.silent(duration=400)
            for ab in audio_segments:
                seg = AudioSegment.from_file(io.BytesIO(ab), format="mp3")
                combined += seg + silence
            out_path = out_dir / output_filename
            combined.export(str(out_path), format="mp3")
            should_play = play if play is not None else cfg.get("auto_play", True)
            if should_play:
                play_audio(str(out_path))
            summary = f"Merged file: {out_path}  ({len(combined) / 1000:.1f}s)"
        except ImportError:
            summary = "pydub not installed — files saved separately (pip install pydub to enable merging)"
            for i, ab in enumerate(audio_segments, 1):
                (out_dir / f"script_line{i:02d}.mp3").write_bytes(ab)
    else:
        summary = f"Files saved to: {out_dir}"

    return "Script rendered!\n\n" + "\n".join(results) + f"\n\n{summary}"


# ── 4. generate_sound_effect ─────────────────────────────────────────────────

@mcp.tool()
def generate_sound_effect(
    description: str,
    duration_seconds: float = None,
    filename: str = None,
    play: bool = None,
) -> str:
    """
    Generate an ambient sound effect or background audio from a text description.

    Args:
        description:      What to generate, e.g.:
                            'heavy rain on a window at night'
                            'crackling campfire in a forest'
                            'busy coffee shop with gentle chatter'
                            'ocean waves at sunset'
                            'thunderstorm rolling in'
                            'office ambience with keyboard typing'
        duration_seconds: Length in seconds (1–22). Leave empty for auto.
        filename:         Output filename (e.g. 'rain.mp3')
        play:             Auto-play after generating.

    Examples:
        generate_sound_effect("gentle rain on leaves")
        generate_sound_effect("busy city street at rush hour", duration_seconds=10)
        generate_sound_effect("crackling fireplace", duration_seconds=15)
    """
    cfg = load_config()
    client = get_el_client()
    try:
        kwargs = dict(text=description, output_format="mp3_44100_128")
        if duration_seconds:
            kwargs["duration_seconds"] = duration_seconds
        audio_gen = client.text_to_sound_effects.convert(**kwargs)
        audio_bytes = b"".join(audio_gen)
    except Exception as e:
        return f"Sound effect generation failed: {e}"

    out_dir = get_output_dir()
    safe = filename or f"sfx_{description[:35].replace(' ', '_')}.mp3"
    if not safe.endswith(".mp3"):
        safe += ".mp3"
    out_path = out_dir / safe
    out_path.write_bytes(audio_bytes)

    should_play = play if play is not None else cfg.get("auto_play", True)
    if should_play:
        play_audio(str(out_path))

    return (
        f"Sound effect saved!\n"
        f"File:        {out_path}\n"
        f"Description: {description}\n"
        f"Size:        {len(audio_bytes) / 1024:.1f} KB"
    )


# ── 5. speech_to_speech ──────────────────────────────────────────────────────

@mcp.tool()
def speech_to_speech(
    audio_path: str,
    voice: str = None,
    mood: str = None,
    preset: str = "balanced",
    filename: str = None,
    play: bool = None,
) -> str:
    """
    Transform the voice in an existing audio file into a different ElevenLabs voice,
    preserving the original pacing, emotion, and intonation.

    Args:
        audio_path: Path to the source audio file (MP3, WAV, M4A).
        voice:      Target voice name or ID (e.g. 'Adam', 'Rachel').
        mood:       Mood overlay for the output voice.
        preset:     Tone preset for the output voice.
        filename:   Output filename.
        play:       Auto-play the result.

    Examples:
        speech_to_speech("/path/to/recording.mp3", voice="Adam")
        speech_to_speech("/path/to/podcast.mp3", voice="Rachel", mood="professional")
    """
    cfg = load_config()
    voice_label, voice_id = resolve_voice(voice or cfg.get("default_voice", "Rachel"))
    settings = _resolve_settings(preset, mood, {})

    from elevenlabs import VoiceSettings
    client = get_el_client()
    try:
        with open(audio_path, "rb") as f:
            audio_gen = client.speech_to_speech.convert(
                voice_id=voice_id,
                audio=f,
                model_id=MODELS["multilingual"],
                voice_settings=VoiceSettings(
                    stability=settings["stability"],
                    similarity_boost=settings["similarity_boost"],
                    style=settings["style"],
                    use_speaker_boost=settings["use_speaker_boost"],
                    speed=settings["speed"],
                ),
                output_format="mp3_44100_128",
            )
        audio_bytes = b"".join(audio_gen)
    except Exception as e:
        return f"Speech-to-speech failed: {e}"

    out_dir = get_output_dir()
    safe = filename or f"sts_{voice_label.lower()}_{Path(audio_path).stem}.mp3"
    out_path = out_dir / safe
    out_path.write_bytes(audio_bytes)

    should_play = play if play is not None else cfg.get("auto_play", True)
    if should_play:
        play_audio(str(out_path))

    return (
        f"Voice transformed!\n"
        f"Input:  {audio_path}\n"
        f"Output: {out_path}\n"
        f"Voice:  {voice_label}\n"
        f"Size:   {len(audio_bytes) / 1024:.1f} KB"
    )


# ── 6. transcribe ────────────────────────────────────────────────────────────

@mcp.tool()
def transcribe(audio_path: str, language_code: str = None) -> str:
    """
    Transcribe speech from an audio file to text using ElevenLabs STT.

    Args:
        audio_path:    Path to the audio file (MP3, WAV, M4A, FLAC).
        language_code: Optional ISO 639-1 language code (e.g. 'en', 'es', 'fr').
                       Leave empty for auto-detection.

    Returns:
        The full transcription text.

    Examples:
        transcribe("/path/to/meeting.mp3")
        transcribe("/path/to/podcast.mp3", language_code="en")
    """
    client = get_el_client()
    try:
        with open(audio_path, "rb") as f:
            kwargs = dict(audio=f, model_id="scribe_v1")
            if language_code:
                kwargs["language_code"] = language_code
            result = client.speech_to_text.convert(**kwargs)
        return f"Transcription:\n\n{result.text}"
    except Exception as e:
        return f"Transcription failed: {e}"


# ── 7. isolate_voice ─────────────────────────────────────────────────────────

@mcp.tool()
def isolate_voice(
    audio_path: str,
    filename: str = None,
    play: bool = None,
) -> str:
    """
    Remove background noise and music from an audio file — keeps only the voice.
    Great for cleaning up recordings, podcasts, or calls.

    Args:
        audio_path: Path to the source audio file.
        filename:   Output filename.
        play:       Auto-play the cleaned audio.

    Examples:
        isolate_voice("/path/to/noisy_recording.mp3")
        isolate_voice("/path/to/podcast.mp3", filename="clean_podcast.mp3")
    """
    cfg = load_config()
    client = get_el_client()
    try:
        with open(audio_path, "rb") as f:
            audio_gen = client.audio_isolation.audio_isolation(audio=f)
        audio_bytes = b"".join(audio_gen)
    except Exception as e:
        return f"Voice isolation failed: {e}"

    out_dir = get_output_dir()
    safe = filename or f"isolated_{Path(audio_path).stem}.mp3"
    out_path = out_dir / safe
    out_path.write_bytes(audio_bytes)

    should_play = play if play is not None else cfg.get("auto_play", True)
    if should_play:
        play_audio(str(out_path))

    return (
        f"Voice isolated!\n"
        f"Input:  {audio_path}\n"
        f"Output: {out_path}\n"
        f"Size:   {len(audio_bytes) / 1024:.1f} KB"
    )


# ── 8. clone_voice ───────────────────────────────────────────────────────────

@mcp.tool()
def clone_voice(
    name: str,
    audio_files: list[str],
    description: str = "",
    save_to_config: bool = True,
) -> str:
    """
    Clone a voice from your own audio samples and optionally save it to config.json.

    Args:
        name:           Friendly name for the cloned voice (e.g. 'MyVoice').
        audio_files:    List of paths to audio samples (WAV/MP3, 1–25 files,
                        ~1 minute each for best results).
        description:    Optional description of the voice.
        save_to_config: Automatically add the cloned voice to config.json
                        so you can use it by name immediately.

    Returns:
        The new voice ID and confirmation.

    Examples:
        clone_voice("MyVoice", ["/path/sample1.mp3", "/path/sample2.mp3"])
    """
    client = get_el_client()
    file_handles = []
    try:
        for p in audio_files:
            file_handles.append(open(p, "rb"))
        voice = client.voices.add(
            name=name,
            files=file_handles,
            description=description,
        )
        voice_id = voice.voice_id
    except Exception as e:
        return f"Voice cloning failed: {e}"
    finally:
        for fh in file_handles:
            fh.close()

    if save_to_config:
        cfg = load_config()
        cfg.setdefault("voices", {})[name] = voice_id
        save_config(cfg)
        saved_msg = f"Saved to config.json — use: speak('Hello!', voice='{name}')"
    else:
        saved_msg = f"Use with voice ID: {voice_id}"

    return (
        f"Voice cloned!\n"
        f"Name:     {name}\n"
        f"Voice ID: {voice_id}\n"
        f"{saved_msg}"
    )


# ── 9. list_voices ───────────────────────────────────────────────────────────

@mcp.tool()
def list_voices(filter_name: str = None) -> str:
    """
    List all available voices — your saved favourites and the full ElevenLabs catalogue.

    Args:
        filter_name: Optional partial name filter (e.g. 'british', 'rachel', 'deep').
    """
    cfg = load_config()
    saved = cfg.get("voices", {})

    lines = ["=== Your Saved Voices (use by name in speak()) ==="]
    for name, vid in sorted(saved.items()):
        if not filter_name or filter_name.lower() in name.lower():
            marker = " ◀ default" if name == cfg.get("default_voice") else ""
            lines.append(f"  {name:<22} {vid}{marker}")

    try:
        client = get_el_client()
        resp = client.voices.get_all()
        lines.append("\n=== Full ElevenLabs Catalogue ===")
        lines.append(f"{'Name':<25} {'Voice ID':<32} {'Category':<15} Labels")
        lines.append("-" * 85)
        for v in sorted(resp.voices, key=lambda x: x.name):
            if filter_name and filter_name.lower() not in v.name.lower():
                continue
            labels = ", ".join(list((dict(v.labels) if v.labels else {}).values())[:3]) or "-"
            category = getattr(v, "category", "-") or "-"
            lines.append(f"{v.name:<25} {v.voice_id:<32} {category:<15} {labels}")
    except Exception as e:
        lines.append(f"\n(Could not fetch full catalogue: {e})")

    return "\n".join(lines)


# ── 10. list_moods ───────────────────────────────────────────────────────────

@mcp.tool()
def list_moods() -> str:
    """List all available mood presets with descriptions and parameter values."""
    lines = [
        "Available Moods — use with speak(mood='...') or speak_batch()\n",
        f"{'Mood':<16} {'Description':<38} {'Stability':<11} {'Style':<8} Speed",
        "-" * 85,
    ]
    for name, s in MOODS.items():
        lines.append(
            f"{name:<16} {s['description']:<38} "
            f"{s['stability']:<11.2f} {s['style']:<8.2f} {s['speed']:.2f}x"
        )
    lines.append("\nExample:  speak('Welcome!', voice='Rachel', mood='friendly')")
    return "\n".join(lines)


# ── 11. list_presets ─────────────────────────────────────────────────────────

@mcp.tool()
def list_presets() -> str:
    """List all tone presets and their voice parameter values."""
    lines = [
        "Available Presets — use with speak(preset='...')\n",
        f"{'Preset':<14} {'Stability':<11} {'Similarity':<12} {'Style':<9} Speed",
        "-" * 55,
    ]
    for name, s in PRESETS.items():
        lines.append(
            f"{name:<14} {s['stability']:<11.2f} {s['similarity_boost']:<12.2f}"
            f" {s['style']:<9.2f} {s['speed']:.2f}x"
        )
    lines.append("\nTip: Combine preset + mood:")
    lines.append("  speak('Hello!', preset='narrative', mood='dramatic')")
    return "\n".join(lines)


# ── 12. list_models ──────────────────────────────────────────────────────────

@mcp.tool()
def list_models() -> str:
    """List all available TTS models and when to use each one."""
    info = {
        "multilingual": "Best quality. 29+ languages. Recommended default.",
        "turbo":        "Fast + high quality. Great for real-time use.",
        "flash":        "Fastest (~75ms latency). Good for live demos.",
        "monolingual":  "English only, classic model.",
    }
    lines = [f"{'Key':<16} {'Model ID':<30} Notes", "-" * 80]
    for key, model_id in MODELS.items():
        lines.append(f"{key:<16} {model_id:<30} {info.get(key, '')}")
    lines.append("\nUsage:  speak('Hello!', model='turbo')")
    return "\n".join(lines)


# ── 13. Config tools ─────────────────────────────────────────────────────────

@mcp.tool()
def set_api_key(api_key: str) -> str:
    """
    Save and validate your ElevenLabs API key.

    The key is written to config.json only if it passes a live validation call
    against the ElevenLabs API. On success, the response includes how many
    voices were found in the account. If validation fails, the previous key is
    restored (or the new key is removed if there was no previous key).

    Args:
        api_key: Raw ElevenLabs API key string from elevenlabs.io.

    Returns:
        A success message with the account voice count, or a validation error
        explaining why the key was rejected.
    """
    clean_key = api_key.strip()
    if not clean_key or clean_key == "YOUR_ELEVENLABS_API_KEY":
        return "That doesn't look like a real ElevenLabs API key. Paste your actual key from elevenlabs.io."

    cfg = load_config()
    previous_key = cfg.get("api_key")
    cfg["api_key"] = clean_key
    save_config(cfg)

    try:
        client = get_el_client()
        resp = client.voices.get_all()
        voice_count = len(getattr(resp, "voices", []) or [])
    except Exception as e:
        if previous_key is None:
            cfg.pop("api_key", None)
        else:
            cfg["api_key"] = previous_key
        save_config(cfg)
        return (
            "API key validation failed, so I didn't keep it.\n"
            f"Reason: {e}"
        )

    return (
        "API key saved and verified.\n"
        f"Found {voice_count} voice(s) in your ElevenLabs account.\n"
        "You're all set — try: speak('Hello world!')"
    )


@mcp.tool()
def set_default_voice(voice: str) -> str:
    """Set the default voice used when speak() is called without specifying one."""
    cfg = load_config()
    cfg["default_voice"] = voice
    save_config(cfg)
    return f"Default voice set to '{voice}'."


@mcp.tool()
def set_default_mood(mood: str) -> str:
    """
    Set a persistent default mood for all speak() calls.
    Pass 'none' to clear it.
    """
    cfg = load_config()
    if mood.lower() == "none":
        cfg["default_mood"] = None
        save_config(cfg)
        return "Default mood cleared."
    if mood not in MOODS:
        return f"Unknown mood '{mood}'. Run list_moods() to see options."
    cfg["default_mood"] = mood
    save_config(cfg)
    return f"Default mood set to '{mood}'."


@mcp.tool()
def add_favorite_voice(name: str, voice_id: str) -> str:
    """Save a voice to config.json so you can use it by name. Get IDs from list_voices()."""
    cfg = load_config()
    cfg.setdefault("voices", {})[name] = voice_id
    save_config(cfg)
    return f"Saved '{name}' → {voice_id}. Use: speak('Hello!', voice='{name}')"


@mcp.tool()
def remove_favorite_voice(name: str) -> str:
    """Remove a saved voice from config.json."""
    cfg = load_config()
    voices = cfg.get("voices", {})
    if name not in voices:
        return f"'{name}' not found in saved voices."
    del voices[name]
    save_config(cfg)
    return f"Removed '{name}' from saved voices."


# ── 13b. open_output_folder ──────────────────────────────────────────────────

@mcp.tool()
def open_output_folder() -> str:
    """
    Open the audio output folder in Finder (Mac), Explorer (Windows),
    or the default file manager (Linux).

    Use this right after speak_texts() or speak_batch() to find your MP3s.
    """
    out_dir = get_output_dir()
    try:
        if sys.platform == "darwin":
            subprocess.Popen(["open", str(out_dir)])
        elif sys.platform == "win32":
            subprocess.Popen(["explorer", str(out_dir)])
        else:
            subprocess.Popen(["xdg-open", str(out_dir)])
        return f"Opened: {out_dir}"
    except Exception as e:
        return f"Could not open folder automatically: {e}\nPath: {out_dir}"


# ── 14. setup & status ───────────────────────────────────────────────────────

@mcp.tool()
def setup() -> str:
    """
    Show the setup guide and current configuration status.
    Run this first after installing the MCP server.

    Returns:
        Step-by-step setup instructions + what is already configured.
    """
    cfg = load_config()
    api_key = cfg.get("api_key", "")
    key_set = bool(api_key) and api_key != "YOUR_ELEVENLABS_API_KEY"

    key_status  = "✅ Set"         if key_set  else "❌ Not set"
    voice_status = cfg.get("default_voice", "Rachel")
    mood_status  = cfg.get("default_mood")  or "None (uses preset)"
    out_dir      = Path(cfg.get("output_dir", "~/Downloads/tts_output")).expanduser()

    steps = []
    if not key_set:
        steps.append(
            "👉 STEP 1 — Add your ElevenLabs API key:\n"
            '   Say: "set my ElevenLabs API key to sk-xxxx"\n'
            "   Get a free key at: elevenlabs.io → Profile → API Keys"
        )
    else:
        steps.append("✅ STEP 1 — API key is configured.")

    steps.append(
        "   STEP 2 — Try it:\n"
        '   "Say hello world"\n'
        '   "Read this in a calm tone: [your text]"\n'
        '   "Generate 10 seconds of rain ambience"'
    )
    steps.append(
        "   STEP 3 — Customise:\n"
        '   "What voices are available?"          → list_voices()\n'
        '   "What moods can I use?"               → list_moods()\n'
        '   "Set my default voice to Adam"        → set_default_voice()\n'
        '   "Save this voice ID as MyFavourite"   → add_favorite_voice()'
    )

    return (
        "─── Text-to-Speech MCP — Setup ───────────────────────────\n\n"
        f"  API Key:       {key_status}\n"
        f"  Default Voice: {voice_status}\n"
        f"  Default Mood:  {mood_status}\n"
        f"  Output Folder: {out_dir}\n\n"
        + "\n\n".join(steps) +
        "\n\n─────────────────────────────────────────────────────────\n"
        "  Available tools:\n"
        "    speak              → convert text to speech\n"
        "    speak_texts        → plain list of texts → one MP3 each\n"
        "    speak_batch        → multiple texts with per-item settings\n"
        "    speak_script       → multi-character dialogue\n"
        "    generate_sound_effect → ambient sounds\n"
        "    speech_to_speech   → transform voice in audio file\n"
        "    transcribe         → audio → text\n"
        "    isolate_voice      → remove background noise\n"
        "    clone_voice        → clone a voice from samples\n"
        "    list_voices / list_moods / list_presets\n"
        "    set_default_voice / set_default_mood / set_api_key\n"
        "    add_favorite_voice / remove_favorite_voice\n"
        "─────────────────────────────────────────────────────────"
    )


@mcp.tool()
def status() -> str:
    """
    Quick health check — shows what is configured and ready to use.

    Returns:
        Current configuration summary.
    """
    cfg = load_config()
    api_key  = cfg.get("api_key", "")
    key_set  = bool(api_key) and api_key != "YOUR_ELEVENLABS_API_KEY"
    voices   = cfg.get("voices", {})
    out_dir  = Path(cfg.get("output_dir", "~/Downloads/tts_output")).expanduser()

    lines = [
        "─── TTS Status ──────────────────────────────",
        f"  API Key:       {'✅ Set' if key_set else '❌ Missing — run: set_api_key(\"sk-...\")'}",
        f"  Default Voice: {cfg.get('default_voice', 'Rachel')}",
        f"  Default Mood:  {cfg.get('default_mood') or 'None'}",
        f"  Default Preset:{cfg.get('default_preset', 'balanced')}",
        f"  Auto-play:     {cfg.get('auto_play', True)}",
        f"  Output Folder: {out_dir}",
        f"  Saved Voices:  {len(voices)} ({', '.join(list(voices.keys())[:5])}{'...' if len(voices) > 5 else ''})",
        "─────────────────────────────────────────────",
    ]
    if not key_set:
        lines.append("  ⚠️  No API key — get one free at elevenlabs.io")
        lines.append('  Run: set_api_key("your-key-here")')
    else:
        lines.append("  ✅ Ready! Try: speak('Hello world!')")
    return "\n".join(lines)


if __name__ == "__main__":
    mcp.run()
