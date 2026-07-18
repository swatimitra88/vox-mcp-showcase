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
          "command": "/path/to/vox-mcp/.venv/bin/python",
          "args": ["/path/to/vox-mcp/mcp_server.py"]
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
    Load user configuration by merging config.json (safe to commit, contains
    placeholders) with config.local.json (git-ignored, contains real API keys).

    config.local.json values take priority over config.json values, so real
    keys always override placeholders at runtime without ever being committed.

    Returns:
        dict: Merged config dict. Empty dict if neither file exists.
    """
    cfg: dict = {}
    if CONFIG_PATH.exists():
        with open(CONFIG_PATH) as f:
            cfg = json.load(f)
    local_path = CONFIG_PATH.parent / "config.local.json"
    if local_path.exists():
        with open(local_path) as f:
            cfg.update(json.load(f))
    return cfg


_SENSITIVE_KEYS = {"api_key", "google_api_key", "stability_api_key", "openai_api_key", "huggingface_api_key"}


def save_config(cfg: dict) -> None:
    """
    Persist non-sensitive config fields to config.json.

    API keys are intentionally excluded — they live only in config.local.json
    (git-ignored). This prevents real keys from leaking into the committed file
    when any tool calls save_config(load_config()).
    """
    base: dict = {}
    if CONFIG_PATH.exists():
        with open(CONFIG_PATH) as f:
            try:
                base = json.load(f)
            except Exception:
                pass
    for k, v in cfg.items():
        if k not in _SENSITIVE_KEYS:
            base[k] = v
    with open(CONFIG_PATH, "w") as f:
        json.dump(base, f, indent=2)


def _save_secret(key: str, value: str) -> None:
    """Write a single sensitive key to config.local.json (git-ignored)."""
    local_path = CONFIG_PATH.parent / "config.local.json"
    local: dict = {}
    if local_path.exists():
        with open(local_path) as f:
            try:
                local = json.load(f)
            except Exception:
                pass
    local[key] = value
    with open(local_path, "w") as f:
        json.dump(local, f, indent=2)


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
    if not name_or_id:
        name_or_id = "Rachel"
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
    if stability is not None:
        stability = max(0.0, min(1.0, stability))
    if similarity_boost is not None:
        similarity_boost = max(0.0, min(1.0, similarity_boost))
    if style is not None:
        style = max(0.0, min(1.0, style))
    if speed is not None:
        speed = max(0.7, min(1.3, speed))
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
        if duration_seconds is not None:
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
    if not Path(audio_path).expanduser().exists():
        return f"File not found: {audio_path}"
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
    if not Path(audio_path).expanduser().exists():
        return f"File not found: {audio_path}"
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
    if not Path(audio_path).expanduser().exists():
        return f"File not found: {audio_path}"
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

    previous_key = load_config().get("api_key")
    _save_secret("api_key", clean_key)

    try:
        client = get_el_client()
        resp = client.voices.get_all()
        voice_count = len(getattr(resp, "voices", []) or [])
    except Exception as e:
        if previous_key is None:
            local_path = CONFIG_PATH.parent / "config.local.json"
            if local_path.exists():
                with open(local_path) as f:
                    local = json.load(f)
                local.pop("api_key", None)
                with open(local_path, "w") as f:
                    json.dump(local, f, indent=2)
        else:
            _save_secret("api_key", previous_key)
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


# ── 14. Image generation (Stability AI / Google Imagen) ──────────────────────

# Stability AI models
STABILITY_MODELS: dict[str, str] = {
    "core":  "core",   # Stable Image Core  — best quality, 3 credits/image
    "ultra": "ultra",  # Stable Image Ultra — highest detail, 8 credits/image
}

# Style presets supported by Stability AI
STABILITY_STYLES = [
    "3d-model", "analog-film", "anime", "cinematic", "comic-book",
    "digital-art", "enhance", "fantasy-art", "isometric", "line-art",
    "low-poly", "neon-punk", "origami", "photographic", "pixel-art",
    "tile-texture",
]

# Stability AI aspect ratios
IMAGE_ASPECT_RATIOS = ["1:1", "16:9", "9:16", "2:3", "3:2", "4:5", "5:4", "21:9", "9:21"]

# OpenAI image generation sizes and quality per model
OPENAI_SIZES = {
    "gpt-image-1": ["1024x1024", "1536x1024", "1024x1536", "auto"],
    "dall-e-3":    ["1024x1024", "1792x1024", "1024x1792"],
    "dall-e-2":    ["256x256", "512x512", "1024x1024"],
}
OPENAI_QUALITY = {
    "gpt-image-1": ["auto", "low", "medium", "high"],
    "dall-e-3":    ["standard", "hd"],
    "dall-e-2":    ["standard"],
}

# Google Imagen models (requires billing)
GOOGLE_IMAGE_MODELS: dict[str, str] = {
    "quality": "imagen-4.0-generate-001",
    "fast":    "imagen-4.0-fast-generate-001",
    "ultra":   "imagen-4.0-ultra-generate-001",
}


def get_google_api_key() -> str:
    """
    Retrieve the Google API key from config.json or the GOOGLE_API_KEY env var.

    Returns:
        str: Valid Google API key string.

    Raises:
        ValueError: If no key is found or the placeholder is still set.
    """
    cfg = load_config()
    key = cfg.get("google_api_key") or os.getenv("GOOGLE_API_KEY", "")
    if not key or key == "YOUR_GOOGLE_API_KEY":
        raise ValueError(
            "Google API key not configured. "
            'Say: "set my Google API key to AIza..." '
            "or get one free at aistudio.google.com → Get API key."
        )
    return key


def get_stability_api_key() -> str:
    """
    Retrieve the Stability AI API key from config.json or STABILITY_API_KEY env var.

    Returns:
        str: Valid Stability AI API key string.

    Raises:
        ValueError: If no key is found or the placeholder is still set.
    """
    cfg = load_config()
    key = cfg.get("stability_api_key") or os.getenv("STABILITY_API_KEY", "")
    if not key or key == "YOUR_STABILITY_API_KEY":
        raise ValueError(
            "Stability AI API key not configured. "
            'Say: "set my Stability API key to sk-..." '
            "or get 25 free credits at platform.stability.ai."
        )
    return key


def get_huggingface_api_key() -> str:
    cfg = load_config()
    key = cfg.get("huggingface_api_key") or os.getenv("HUGGINGFACE_API_KEY", "")
    if not key or key == "YOUR_HUGGINGFACE_API_KEY":
        raise ValueError(
            "Hugging Face API key not configured. "
            "Get a free token at huggingface.co → Settings → Access Tokens, "
            "then add it to config.local.json as 'huggingface_api_key'."
        )
    return key


def get_openai_api_key() -> str:
    """
    Retrieve the OpenAI API key from config.local.json or OPENAI_API_KEY env var.

    Raises:
        ValueError: If no key is found or the placeholder is still set.
    """
    cfg = load_config()
    key = cfg.get("openai_api_key") or os.getenv("OPENAI_API_KEY", "")
    if not key or key == "YOUR_OPENAI_API_KEY":
        raise ValueError(
            "OpenAI API key not configured. "
            'Say: "set my OpenAI key to sk-..." '
            "or get one at platform.openai.com → API keys."
        )
    return key


@mcp.tool()
def generate_image(
    prompt: str,
    aspect_ratio: str = "1:1",
    model: str = "core",
    style: str = None,
    negative_prompt: str = None,
    count: int = 1,
    filename: str = None,
    open_after: bool = True,
) -> str:
    """
    Generate an image from a text prompt using Stability AI.

    Uses Stable Image Core by default — 25 free credits on sign-up at
    platform.stability.ai. Each Core image costs 3 credits (~$0.03 after free tier).

    Args:
        prompt:          Describe what you want to see.
                           'A golden retriever on a beach at sunset, photorealistic'
                           'Minimalist logo for a coffee brand, flat design, pastel colours'
                           'Oil painting of a rainy Paris street at night'
                           'Futuristic city skyline, neon lights, cyberpunk style'
        aspect_ratio:    Image dimensions —
                           '1:1'   square — social media posts (default)
                           '16:9'  landscape — YouTube thumbnails, wallpapers
                           '9:16'  portrait — Instagram Stories, TikTok, Reels
                           '3:2'   standard landscape — blog headers
                           '2:3'   standard portrait — Pinterest
                           '4:5'   Instagram feed portrait
                           '5:4'   Instagram feed landscape
                           '21:9'  ultra-wide cinematic
                           '9:21'  ultra-tall
        model:           'core'  — Stable Image Core, best quality (default, 3 credits)
                         'ultra' — Stable Image Ultra, highest detail (8 credits)
        style:           Optional visual style preset —
                           photographic, cinematic, anime, digital-art, comic-book,
                           fantasy-art, neon-punk, pixel-art, origami, line-art,
                           3d-model, analog-film, isometric, low-poly, tile-texture
        negative_prompt: What to exclude from the image (e.g. 'blurry, low quality, text')
        count:           Number of images to generate (1–4, each uses credits).
        filename:        Output filename (e.g. 'logo.png'). Auto-named if not set.
        open_after:      Open the image after saving. Default True.

    Returns:
        Paths to all saved images.

    Examples:
        generate_image("A serene mountain lake at dawn")
        generate_image("Product mockup, white mug on wooden table", aspect_ratio="3:2")
        generate_image("Cyberpunk city at night", aspect_ratio="16:9", style="cinematic")
        generate_image("Anime girl in a flower field", style="anime", aspect_ratio="9:16")
        generate_image("Abstract logo, minimal", count=4, style="digital-art")
    """
    try:
        import requests as http
    except ImportError:
        return "requests is not installed. Run: pip install requests"

    if not prompt or not prompt.strip():
        return "prompt cannot be empty."

    if aspect_ratio not in IMAGE_ASPECT_RATIOS:
        return (
            f"Invalid aspect_ratio '{aspect_ratio}'. "
            f"Choose from: {', '.join(IMAGE_ASPECT_RATIOS)}"
        )

    if style and style not in STABILITY_STYLES:
        return (
            f"Invalid style '{style}'. "
            f"Choose from: {', '.join(STABILITY_STYLES)}"
        )

    count = max(1, min(4, count))
    endpoint_model = STABILITY_MODELS.get(model, "core")

    try:
        api_key = get_stability_api_key()
    except ValueError as e:
        return str(e)

    out_dir = get_output_dir()
    slug = prompt.strip()[:40].replace(" ", "_").lower()
    slug = "".join(c for c in slug if c.isalnum() or c == "_")
    saved = []

    for i in range(1, count + 1):
        form = {
            "prompt": prompt,
            "aspect_ratio": aspect_ratio,
            "output_format": "png",
        }
        if style:
            form["style_preset"] = style
        if negative_prompt:
            form["negative_prompt"] = negative_prompt

        try:
            resp = http.post(
                f"https://api.stability.ai/v2beta/stable-image/generate/{endpoint_model}",
                headers={"authorization": f"Bearer {api_key}", "accept": "image/*"},
                files={k: (None, v) for k, v in form.items()},
                timeout=60,
            )
        except Exception as e:
            saved.append(f"  [{i}] FAILED: {e}")
            continue

        if resp.status_code != 200:
            try:
                detail = resp.json()
            except Exception:
                detail = resp.text
            saved.append(f"  [{i}] FAILED ({resp.status_code}): {detail}")
            continue

        idx = f"_{i}" if count > 1 else ""
        if filename:
            base = filename[:-4] if filename.endswith(".png") else filename
            fname = f"{base}{idx}.png"
        else:
            fname = f"img{idx}_{slug}.png"
        out_path = out_dir / fname
        out_path.write_bytes(resp.content)
        saved.append(str(out_path))

        if open_after:
            try:
                if sys.platform == "darwin":
                    subprocess.Popen(["open", str(out_path)])
                elif sys.platform == "win32":
                    os.startfile(str(out_path))
                else:
                    subprocess.Popen(["xdg-open", str(out_path)])
            except Exception:
                pass

    successes = [s for s in saved if not s.strip().startswith("[")]
    result = f"Generated {len(successes)}/{count} image(s):\n"
    result += "\n".join(f"  {p}" for p in saved)
    result += f"\n\nPrompt:  {prompt}"
    result += f"\nModel:   Stable Image {endpoint_model.title()}"
    result += f"\nRatio:   {aspect_ratio}"
    if style:
        result += f"\nStyle:   {style}"
    return result


@mcp.tool()
def set_google_api_key(api_key: str) -> str:
    """
    Save and validate your Google API key for image generation.

    Get a free key at aistudio.google.com → Get API key.
    The key is validated live before being saved.

    Args:
        api_key: Google API key string (starts with 'AIza...').
    """
    clean_key = api_key.strip()
    if not clean_key or clean_key == "YOUR_GOOGLE_API_KEY":
        return "That doesn't look like a real Google API key. Get one free at aistudio.google.com."

    try:
        from google import genai
        client = genai.Client(api_key=clean_key)
        # Lightweight validation — list available models
        models = list(client.models.list())
        model_count = len(models)
    except ImportError:
        # SDK not installed yet — save anyway, validate later
        _save_secret("google_api_key", clean_key)
        return (
            "Google API key saved.\n"
            "(Install google-genai to enable validation: pip install google-genai)"
        )
    except Exception as e:
        return (
            f"Google API key validation failed — not saving it.\n"
            f"Reason: {e}\n"
            "Get a valid key at aistudio.google.com → Get API key."
        )

    _save_secret("google_api_key", clean_key)
    return (
        f"✅ Google API key saved and verified!\n"
        f"Found {model_count} model(s) available in your account.\n"
        "Ready to use:\n"
        "  generate_image_google('...') — free image generation (500/day)\n"
        "  describe_image / ask_image / detect_objects — vision analysis"
    )


@mcp.tool()
def set_stability_api_key(api_key: str) -> str:
    """
    Save and validate your Stability AI API key for image generation.

    Get 25 free credits at platform.stability.ai → API Keys.
    The key is validated live before being saved.

    Args:
        api_key: Stability AI API key string (starts with 'sk-...').
    """
    import requests as http

    clean_key = api_key.strip()
    if not clean_key or clean_key == "YOUR_STABILITY_API_KEY":
        return "That doesn't look like a real Stability AI API key. Get one at platform.stability.ai."

    try:
        resp = http.get(
            "https://api.stability.ai/v1/user/account",
            headers={"Authorization": f"Bearer {clean_key}"},
            timeout=10,
        )
        if resp.status_code == 200:
            data = resp.json()
            credits = data.get("credits", "?")
            email   = data.get("email", "")
        else:
            return (
                f"Stability AI key validation failed ({resp.status_code}).\n"
                f"Details: {resp.text[:200]}\n"
                "Get a valid key at platform.stability.ai → API Keys."
            )
    except Exception as e:
        return f"Could not reach Stability AI to validate key: {e}"

    _save_secret("stability_api_key", clean_key)
    return (
        f"✅ Stability AI key saved and verified!\n"
        f"Account: {email}\n"
        f"Credits remaining: {credits}\n"
        "Try: generate_image('a golden retriever on a sunny beach')"
    )


@mcp.tool()
def generate_image_openai(
    prompt: str,
    size: str = "1024x1024",
    model: str = "gpt-image-1",
    quality: str = "auto",
    count: int = 1,
    filename: str = None,
    open_after: bool = True,
) -> str:
    """
    Generate an image from a text prompt using OpenAI (gpt-image-1 or DALL-E 3).

    Uses your OpenAI Playground / API key. Billed per image — no free tier.
    Pricing: ~$0.02–$0.19/image depending on model and quality.

    gpt-image-1 is the newest model — best for detailed prompts, realistic
    scenes, and images that contain text. DALL-E 3 is the previous generation.

    Args:
        prompt:   Describe what you want to see. Be detailed and specific.
                    'A photorealistic portrait of a 19th century British explorer'
                    'Minimalist logo for a coffee brand on a white background'
                    'Dashboard UI screenshot, dark mode, modern SaaS app'
        size:     Image dimensions —
                    For gpt-image-1:
                      '1024x1024'  square (default)
                      '1536x1024'  landscape (16:9 equivalent)
                      '1024x1536'  portrait (9:16 equivalent)
                      'auto'       model picks best size for the prompt
                    For dall-e-3:
                      '1024x1024'  square
                      '1792x1024'  landscape wide
                      '1024x1792'  portrait tall
                    For dall-e-2:
                      '256x256' / '512x512' / '1024x1024'
        model:    'gpt-image-1'  — newest, best quality (default)
                  'dall-e-3'     — previous generation, good quality
                  'dall-e-2'     — legacy, faster and cheaper
        quality:  For gpt-image-1: 'auto' (default) | 'low' | 'medium' | 'high'
                  For dall-e-3:    'standard' | 'hd'
        count:    Number of images (1–10 for gpt-image-1; 1 only for dall-e-3).
        filename: Output filename (e.g. 'logo.png'). Auto-named if not set.
        open_after: Open the image after saving. Default True.

    Examples:
        generate_image_openai("A serene mountain lake at dawn")
        generate_image_openai("Product mockup, white mug on wooden table", size="1536x1024")
        generate_image_openai("Vintage travel poster of Tokyo", model="dall-e-3", quality="hd")
        generate_image_openai("Logo variants for a tech startup", count=4)
    """
    import base64

    try:
        import requests as http
    except ImportError:
        return "requests is not installed. Run: pip install requests"

    if not prompt or not prompt.strip():
        return "prompt cannot be empty."

    valid_sizes = OPENAI_SIZES.get(model)
    if valid_sizes is None:
        return f"Unknown model '{model}'. Choose from: {', '.join(OPENAI_SIZES)}"
    if size not in valid_sizes:
        return f"Invalid size '{size}' for {model}. Choose from: {', '.join(valid_sizes)}"

    valid_quality = OPENAI_QUALITY.get(model, ["standard"])
    if quality not in valid_quality:
        return f"Invalid quality '{quality}' for {model}. Choose from: {', '.join(valid_quality)}"

    if model == "dall-e-3":
        count = 1
    else:
        count = max(1, min(10, count))

    try:
        api_key = get_openai_api_key()
    except ValueError as e:
        return str(e)

    out_dir = get_output_dir()
    slug = "".join(
        c for c in prompt.strip()[:40].replace(" ", "_").lower()
        if c.isalnum() or c == "_"
    )

    payload: dict = {
        "model": model,
        "prompt": prompt,
        "n": count,
        "size": size,
    }
    if model != "dall-e-2":
        payload["quality"] = quality
    # gpt-image-1 always returns b64_json and does not accept response_format
    if model != "gpt-image-1":
        payload["response_format"] = "b64_json"

    try:
        resp = http.post(
            "https://api.openai.com/v1/images/generations",
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json=payload,
            timeout=120,
        )
    except Exception as e:
        return f"Request failed: {e}"

    if resp.status_code != 200:
        try:
            err = resp.json().get("error", {}).get("message", resp.text[:300])
        except Exception:
            err = resp.text[:300]
        return f"OpenAI API error ({resp.status_code}): {err}"

    data = resp.json().get("data", [])
    saved = []
    for i, item in enumerate(data, start=1):
        idx = f"_{i}" if count > 1 else ""
        if filename:
            base = filename[:-4] if filename.endswith(".png") else filename
            fname = f"{base}{idx}.png"
        else:
            fname = f"oai{idx}_{slug}.png"
        out_path = out_dir / fname
        out_path.write_bytes(base64.b64decode(item["b64_json"]))
        saved.append(str(out_path))

        if open_after:
            try:
                if sys.platform == "darwin":
                    subprocess.Popen(["open", str(out_path)])
                elif sys.platform == "win32":
                    os.startfile(str(out_path))
                else:
                    subprocess.Popen(["xdg-open", str(out_path)])
            except Exception:
                pass

    result = f"Generated {len(saved)}/{count} image(s):\n"
    result += "\n".join(f"  {p}" for p in saved)
    result += f"\n\nPrompt:  {prompt}"
    result += f"\nModel:   {model}"
    result += f"\nSize:    {size}"
    result += f"\nQuality: {quality}"
    return result


@mcp.tool()
def generate_image_google(
    prompt: str,
    count: int = 1,
    filename: str = None,
    open_after: bool = True,
) -> str:
    """
    Generate one or more images from a text prompt using Google Gemini — completely free.

    Uses gemini-2.5-flash-image with your AI Studio key.
    Free tier: 500 images/day, no billing required. The same google_api_key
    used for describe_image and ask_image works here — no new key needed.

    Compared to the other image tools:
      Stability AI        ~$0.03–$0.08/image  (25 free credits then paid)
      OpenAI gpt-image-1  ~$0.04–$0.19/image  (no free tier)
      Google Gemini       FREE — 500/day       (AI Studio key, no billing)

    Best for: quick iteration, high-volume generation, experimenting with prompts.
    Limitation: fixed output size (~1024x1024); no style presets.

    Args:
        prompt:     Describe what you want to see. Be specific and descriptive.
                      'A golden retriever on a sunny beach, photorealistic'
                      'Oil painting of a rainy Mumbai street at night, Romantic era'
                      'Minimalist logo for a coffee brand, flat design, pastel colours'
                      'Futuristic city skyline at dusk, neon lights, cinematic'
        count:      Number of images to generate (default 1, max 20).
                    Each is a separate API call — all free.
        filename:   Base filename (e.g. 'concept.png'). Numbered automatically
                    when count > 1: concept_01.png, concept_02.png, etc.
                    Auto-named from prompt if not set.
        open_after: Open each image after saving. Default True.

    Examples:
        generate_image_google("A serene mountain lake at dawn")
        generate_image_google("Logo concept for a coffee brand", count=4)
        generate_image_google("Portrait of a Bengal tiger", count=10, filename="tiger.png")
    """
    try:
        from google import genai
        from google.genai import types as gtypes
    except ImportError:
        return "google-genai is not installed. Run: pip install google-genai"

    if not prompt or not prompt.strip():
        return "prompt cannot be empty."

    count = max(1, min(20, count))

    try:
        api_key = get_google_api_key()
    except ValueError as e:
        return str(e)

    client = genai.Client(api_key=api_key)
    out_dir = get_output_dir()
    slug = "".join(
        c for c in prompt.strip()[:40].replace(" ", "_").lower()
        if c.isalnum() or c == "_"
    )

    saved = []
    for i in range(1, count + 1):
        try:
            response = client.models.generate_content(
                model="gemini-2.5-flash-image",
                contents=prompt,
                config=gtypes.GenerateContentConfig(
                    response_modalities=["TEXT", "IMAGE"]
                ),
            )
        except Exception as e:
            saved.append(f"  [{i:02d}] FAILED: {e}")
            continue

        img_bytes = None
        for part in response.candidates[0].content.parts:
            if hasattr(part, "inline_data") and part.inline_data is not None:
                img_bytes = part.inline_data.data
                break

        if img_bytes is None:
            saved.append(f"  [{i:02d}] FAILED: no image in response")
            continue

        idx = f"_{i:02d}" if count > 1 else ""
        if filename:
            base = filename[:-4] if filename.endswith(".png") else filename
            fname = f"{base}{idx}.png"
        else:
            fname = f"gemini{idx}_{slug}.png"
        out_path = out_dir / fname
        out_path.write_bytes(img_bytes)
        saved.append(f"  [{i:02d}] {out_path}")

        if open_after:
            try:
                if sys.platform == "darwin":
                    subprocess.Popen(["open", str(out_path)])
                elif sys.platform == "win32":
                    os.startfile(str(out_path))
                else:
                    subprocess.Popen(["xdg-open", str(out_path)])
            except Exception:
                pass

    successes = sum(1 for s in saved if "FAILED" not in s)
    result = f"Generated {successes}/{count} image(s) (Gemini — free):\n"
    result += "\n".join(saved)
    result += f"\n\nPrompt: {prompt}"
    result += f"\nModel:  gemini-2.5-flash-image"
    result += f"\nFree:   500 images/day via AI Studio key"
    return result


@mcp.tool()
def generate_image_hf(
    prompt: str,
    count: int = 1,
    width: int = 1024,
    height: int = 1024,
    model: str = "stabilityai/stable-diffusion-3-medium-diffusers",
    filename: str = None,
    open_after: bool = True,
) -> str:
    """
    Generate one or more images using Hugging Face Inference API — free.

    Uses FLUX.1-schnell by default — one of the best open-source image
    generation models, fast and high quality. Requires a free Hugging Face
    account and API token (huggingface.co → Settings → Access Tokens).

    Free tier: rate-limited but no credits, no billing required.

    Args:
        prompt:   Describe what you want to see.
                    'A golden retriever on a sunny beach, photorealistic'
                    'Machu Picchu at dawn, misty mountains, cinematic'
                    'Minimalist logo for a coffee brand, flat design'
        count:    Number of images to generate (default 1, max 10).
        width:    Image width in pixels (default 1024). Use 1360 for 16:9.
        height:   Image height in pixels (default 1024). Use 768 for 16:9.
        model:    Hugging Face model ID. Default: FLUX.1-schnell (fast, free).
                  Other options: 'black-forest-labs/FLUX.1-dev' (higher quality,
                  slower), 'stabilityai/stable-diffusion-xl-base-1.0'
        filename: Base output filename. Numbered when count > 1.
        open_after: Open each image after saving. Default True.

    Common sizes:
        1024×1024  square (default)
        1360×768   landscape 16:9
        768×1360   portrait 9:16
        1216×832   landscape 3:2

    Examples:
        generate_image_hf("The Taj Mahal at sunrise, ultra-realistic")
        generate_image_hf("Logo concept for a tea brand", count=4)
        generate_image_hf("Cinematic mountain vista", width=1360, height=768)
    """
    try:
        import requests as http
    except ImportError:
        return "requests is not installed. Run: pip install requests"

    if not prompt or not prompt.strip():
        return "prompt cannot be empty."

    count = max(1, min(10, count))

    try:
        api_key = get_huggingface_api_key()
    except ValueError as e:
        return str(e)

    url = f"https://router.huggingface.co/hf-inference/models/{model}"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "X-Wait-For-Model": "true",
    }

    out_dir = get_output_dir()
    slug = "".join(
        c for c in prompt.strip()[:40].replace(" ", "_").lower()
        if c.isalnum() or c == "_"
    )

    saved = []
    for i in range(1, count + 1):
        payload = {
            "inputs": prompt,
            "parameters": {"width": width, "height": height},
        }
        try:
            resp = http.post(url, headers=headers, json=payload, timeout=120)
        except Exception as e:
            saved.append(f"  [{i:02d}] FAILED: {e}")
            continue

        if resp.status_code != 200:
            try:
                detail = resp.json()
            except Exception:
                detail = resp.text[:300]
            saved.append(f"  [{i:02d}] FAILED ({resp.status_code}): {detail}")
            continue

        idx = f"_{i:02d}" if count > 1 else ""
        if filename:
            base = filename[:-4] if filename.endswith(".png") else filename
            fname = f"{base}{idx}.png"
        else:
            fname = f"hf{idx}_{slug}.png"
        out_path = out_dir / fname
        out_path.write_bytes(resp.content)
        saved.append(f"  [{i:02d}] {out_path}")

        if open_after:
            try:
                if sys.platform == "darwin":
                    subprocess.Popen(["open", str(out_path)])
                elif sys.platform == "win32":
                    os.startfile(str(out_path))
                else:
                    subprocess.Popen(["xdg-open", str(out_path)])
            except Exception:
                pass

    successes = sum(1 for s in saved if "FAILED" not in s)
    model_short = model.split("/")[-1]
    result = f"Generated {successes}/{count} image(s) (HuggingFace — free):\n"
    result += "\n".join(saved)
    result += f"\n\nPrompt: {prompt}"
    result += f"\nModel:  {model_short}"
    result += f"\nSize:   {width}×{height}"
    return result


@mcp.tool()
def generate_images_batch(
    items: list,
    width: int = 1024,
    height: int = 1024,
    model: str = "stabilityai/stable-diffusion-3-medium-diffusers",
    open_after: bool = True,
) -> str:
    """
    Generate multiple images in parallel from different prompts — free.

    All images are generated simultaneously using threads, so 7 images
    takes roughly the same time as 1. Each item is a dict with a prompt
    and an optional filename.

    Args:
        items:      List of dicts, e.g.:
                      [
                        {"prompt": "Eiffel Tower at night", "filename": "eiffel"},
                        {"prompt": "Big Ben at dawn", "filename": "bigben"},
                        {"prompt": "Colosseum at sunset"}
                      ]
        width:      Image width in pixels (default 1024). Use 1360 for 16:9.
        height:     Image height in pixels (default 1024). Use 768 for 16:9.
        model:      HuggingFace model ID (default: stable-diffusion-3-medium).
        open_after: Open each image after saving. Default True.

    Per-item width/height override: add "width" or "height" keys to any item.

    Examples:
        generate_images_batch([
            {"prompt": "Great Wall of China, cinematic", "filename": "great_wall"},
            {"prompt": "Taj Mahal at dawn, ultra-realistic", "filename": "taj_mahal"},
            {"prompt": "Paris at golden hour", "filename": "paris"},
        ], width=1360, height=768)
    """
    try:
        import requests as http
    except ImportError:
        return "requests is not installed. Run: pip install requests"

    from concurrent.futures import ThreadPoolExecutor, as_completed

    if not items:
        return "items list cannot be empty."

    try:
        api_key = get_huggingface_api_key()
    except ValueError as e:
        return str(e)

    url = f"https://router.huggingface.co/hf-inference/models/{model}"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "X-Wait-For-Model": "true",
    }
    out_dir = get_output_dir()
    model_short = model.split("/")[-1]

    def _generate_one(idx, item):
        prompt = item.get("prompt", "").strip()
        if not prompt:
            return idx, None, "SKIPPED: empty prompt"

        w = item.get("width", width)
        h = item.get("height", height)
        payload = {"inputs": prompt, "parameters": {"width": w, "height": h}}

        try:
            resp = http.post(url, headers=headers, json=payload, timeout=120)
        except Exception as e:
            return idx, None, f"FAILED: {e}"

        if resp.status_code != 200:
            try:
                detail = resp.json()
            except Exception:
                detail = resp.text[:200]
            return idx, None, f"FAILED ({resp.status_code}): {detail}"

        fname_base = item.get("filename") or "".join(
            c for c in prompt[:40].replace(" ", "_").lower()
            if c.isalnum() or c == "_"
        )
        if fname_base.endswith(".png"):
            fname_base = fname_base[:-4]
        out_path = out_dir / f"{fname_base}.png"
        out_path.write_bytes(resp.content)

        if open_after:
            try:
                if sys.platform == "darwin":
                    subprocess.Popen(["open", str(out_path)])
                elif sys.platform == "win32":
                    os.startfile(str(out_path))
                else:
                    subprocess.Popen(["xdg-open", str(out_path)])
            except Exception:
                pass

        return idx, str(out_path), prompt

    results = [None] * len(items)
    with ThreadPoolExecutor(max_workers=min(len(items), 8)) as pool:
        futures = {pool.submit(_generate_one, i, item): i for i, item in enumerate(items)}
        for future in as_completed(futures):
            idx, path, detail = future.result()
            results[idx] = (path, detail)

    lines = []
    successes = 0
    for i, (path, detail) in enumerate(results):
        if path:
            lines.append(f"  [{i+1:02d}] {path}")
            successes += 1
        else:
            lines.append(f"  [{i+1:02d}] {detail}")

    out = f"Generated {successes}/{len(items)} image(s) in parallel (HuggingFace — free):\n"
    out += "\n".join(lines)
    out += f"\n\nModel: {model_short} | Size: {width}×{height}"
    return out


@mcp.tool()
def generate_video_hf(
    prompt: str,
    filename: str = None,
    model: str = "THUDM/CogVideoX-5b",
    open_after: bool = True,
) -> str:
    """
    Generate a short video clip from text using HuggingFace — free.

    Uses CogVideoX-5B by default — generates ~6 second clips.
    Requires the same HuggingFace API token used for image generation.

    Note: Video generation takes 1–3 minutes per clip.

    Args:
        prompt:     Describe what you want in the video.
                      'Aerial view of the Amazon rainforest, birds flying'
                      'Time lapse of clouds rolling over mountains, cinematic'
                      'Ocean waves crashing on rocky cliffs at sunset'
        filename:   Output filename without extension. Auto-generated if omitted.
        model:      HuggingFace model ID. Default: CogVideoX-5B.
        open_after: Open the video after saving. Default True.

    Examples:
        generate_video_hf("A lone wolf running through a snowy forest, cinematic")
        generate_video_hf("Cherry blossoms falling in slow motion", filename="sakura")
    """
    try:
        import requests as http
    except ImportError:
        return "requests is not installed. Run: pip install requests"

    if not prompt or not prompt.strip():
        return "prompt cannot be empty."

    try:
        api_key = get_huggingface_api_key()
    except ValueError as e:
        return str(e)

    url = f"https://router.huggingface.co/hf-inference/models/{model}"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "X-Wait-For-Model": "true",
    }
    payload = {"inputs": prompt}

    out_dir = get_output_dir()
    slug = "".join(
        c for c in prompt.strip()[:40].replace(" ", "_").lower()
        if c.isalnum() or c == "_"
    )

    try:
        resp = http.post(url, headers=headers, json=payload, timeout=300)
    except Exception as e:
        return f"Request failed: {e}"

    if resp.status_code != 200:
        try:
            detail = resp.json()
        except Exception:
            detail = resp.text[:300]
        return f"FAILED ({resp.status_code}): {detail}"

    fname = (filename.rstrip(".mp4") if filename else f"hf_{slug}") + ".mp4"
    out_path = out_dir / fname
    out_path.write_bytes(resp.content)

    if open_after:
        try:
            if sys.platform == "darwin":
                subprocess.Popen(["open", str(out_path)])
            elif sys.platform == "win32":
                os.startfile(str(out_path))
            else:
                subprocess.Popen(["xdg-open", str(out_path)])
        except Exception:
            pass

    model_short = model.split("/")[-1]
    return (
        f"Generated video (HuggingFace — free):\n"
        f"  {out_path}\n\n"
        f"Prompt: {prompt}\n"
        f"Model:  {model_short}"
    )


@mcp.tool()
def generate_videos_batch(
    items: list,
    model: str = "THUDM/CogVideoX-5b",
    open_after: bool = True,
) -> str:
    """
    Generate multiple video clips in parallel from different prompts — free.

    All clips are generated simultaneously using threads, so 5 videos
    take roughly the same time as 1. Each item is a dict with a prompt
    and an optional filename.

    Note: Each clip takes 1–3 minutes; parallel cuts total wait to ~1 clip.

    Args:
        items:      List of dicts, e.g.:
                      [
                        {"prompt": "Ocean waves at sunset", "filename": "ocean"},
                        {"prompt": "Mountain time lapse, cinematic", "filename": "mountains"},
                        {"prompt": "Fireworks over a city skyline"}
                      ]
        model:      HuggingFace model ID. Default: CogVideoX-5B.
        open_after: Open each video after saving. Default True.

    Examples:
        generate_videos_batch([
            {"prompt": "Aerial drone over Sahara dunes, golden hour", "filename": "sahara"},
            {"prompt": "Northern lights dancing over snowy forest", "filename": "aurora"},
            {"prompt": "Slow motion rain on a city street at night", "filename": "rain"},
        ])
    """
    try:
        import requests as http
    except ImportError:
        return "requests is not installed. Run: pip install requests"

    from concurrent.futures import ThreadPoolExecutor, as_completed

    if not items:
        return "items list cannot be empty."

    try:
        api_key = get_huggingface_api_key()
    except ValueError as e:
        return str(e)

    url = f"https://router.huggingface.co/hf-inference/models/{model}"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "X-Wait-For-Model": "true",
    }
    out_dir = get_output_dir()
    model_short = model.split("/")[-1]

    def _generate_one(idx, item):
        prompt = item.get("prompt", "").strip()
        if not prompt:
            return idx, None, "SKIPPED: empty prompt"

        payload = {"inputs": prompt}
        try:
            resp = http.post(url, headers=headers, json=payload, timeout=300)
        except Exception as e:
            return idx, None, f"FAILED: {e}"

        if resp.status_code != 200:
            try:
                detail = resp.json()
            except Exception:
                detail = resp.text[:200]
            return idx, None, f"FAILED ({resp.status_code}): {detail}"

        fname_base = item.get("filename") or "".join(
            c for c in prompt[:40].replace(" ", "_").lower()
            if c.isalnum() or c == "_"
        )
        fname_base = fname_base.rstrip(".mp4")
        out_path = out_dir / f"{fname_base}.mp4"
        out_path.write_bytes(resp.content)

        if open_after:
            try:
                if sys.platform == "darwin":
                    subprocess.Popen(["open", str(out_path)])
                elif sys.platform == "win32":
                    os.startfile(str(out_path))
                else:
                    subprocess.Popen(["xdg-open", str(out_path)])
            except Exception:
                pass

        return idx, str(out_path), prompt

    results = [None] * len(items)
    with ThreadPoolExecutor(max_workers=min(len(items), 5)) as pool:
        futures = {pool.submit(_generate_one, i, item): i for i, item in enumerate(items)}
        for future in as_completed(futures):
            idx, path, detail = future.result()
            results[idx] = (path, detail)

    lines = []
    successes = 0
    for i, (path, detail) in enumerate(results):
        if path:
            lines.append(f"  [{i+1:02d}] {path}")
            successes += 1
        else:
            lines.append(f"  [{i+1:02d}] {detail}")

    out = f"Generated {successes}/{len(items)} video(s) in parallel (HuggingFace — free):\n"
    out += "\n".join(lines)
    out += f"\n\nModel: {model_short}"
    return out


@mcp.tool()
def set_huggingface_api_key(api_key: str) -> str:
    """
    Save your Hugging Face API token for free image generation.

    Get a free token at huggingface.co → Settings → Access Tokens.
    Select the 'Inference' preset when creating the token.

    Args:
        api_key: Hugging Face token (starts with 'hf_...').
    """
    try:
        import requests as http
    except ImportError:
        return "requests is not installed."

    clean_key = api_key.strip()
    if not clean_key or not clean_key.startswith("hf_"):
        return "That doesn't look like a valid Hugging Face token (should start with 'hf_'). Get one at huggingface.co → Settings → Access Tokens."

    try:
        resp = http.get(
            "https://huggingface.co/api/whoami",
            headers={"Authorization": f"Bearer {clean_key}"},
            timeout=10,
        )
        if resp.status_code == 200:
            username = resp.json().get("name", "unknown")
        elif resp.status_code == 401:
            return "Token is invalid or expired — not saving it.\nGet a valid token at huggingface.co → Settings → Access Tokens."
        else:
            return f"Validation returned {resp.status_code} — not saving it."
    except Exception as e:
        return f"Could not reach Hugging Face to validate token: {e}"

    _save_secret("huggingface_api_key", clean_key)
    return (
        f"Hugging Face token saved and verified!\n"
        f"Account: {username}\n"
        "Try: generate_image_hf('a golden retriever on a sunny beach')\n"
        "Default model: FLUX.1-schnell (fast, high quality, free)"
    )


@mcp.tool()
def set_openai_api_key(api_key: str) -> str:
    """
    Save and validate your OpenAI API key for image generation.

    Works with keys from platform.openai.com or the OpenAI Playground.
    The key is validated live (lists available models) before being saved.

    Args:
        api_key: OpenAI API key (starts with 'sk-...').
    """
    try:
        import requests as http
    except ImportError:
        return "requests is not installed."

    clean_key = api_key.strip()
    if not clean_key or not clean_key.startswith("sk-"):
        return "That doesn't look like a valid OpenAI key (should start with 'sk-'). Get one at platform.openai.com → API keys."

    try:
        resp = http.get(
            "https://api.openai.com/v1/models",
            headers={"Authorization": f"Bearer {clean_key}"},
            timeout=10,
        )
        if resp.status_code == 200:
            model_count = len(resp.json().get("data", []))
        elif resp.status_code == 401:
            return "OpenAI key is invalid or expired — not saving it.\nGet a valid key at platform.openai.com → API keys."
        else:
            return (
                f"OpenAI key validation returned {resp.status_code} — not saving it.\n"
                f"Details: {resp.text[:200]}"
            )
    except Exception as e:
        return f"Could not reach OpenAI to validate key: {e}"

    _save_secret("openai_api_key", clean_key)
    return (
        f"✅ OpenAI key saved and verified!\n"
        f"Found {model_count} model(s) available.\n"
        "Try: generate_image_openai('a golden retriever on a sunny beach')\n"
        "Note: OpenAI image generation is pay-per-use (~$0.02–$0.19/image)."
    )


# ── 15a. Video creation ──────────────────────────────────────────────────────

@mcp.tool()
def images_from_folder(
    folder_path: str,
    extensions: list[str] = None,
    sort_by: str = "name",
    limit: int = None,
) -> str:
    """
    List all images in a folder, ready to pass into create_video.

    Use this when you want to make a video from your own photos or images
    rather than AI-generated ones. Returns the sorted list of paths so you
    can review them before passing to create_video.

    Args:
        folder_path: Path to the folder containing images.
                     Examples: '/Users/you/Desktop/trip', '~/Downloads/photos'
        extensions:  Image types to include. Default: [png, jpg, jpeg, webp, heic].
        sort_by:     'name'  — alphabetical / filename order (default)
                     'date'  — newest first
                     'oldest' — oldest first
        limit:       Max number of images to return (e.g. 10 for a 10-frame video).

    Returns:
        A numbered list of image paths ready to copy into create_video.

    Examples:
        images_from_folder("/Users/you/Desktop/mumbai_trip")
        images_from_folder("~/Downloads/photos", sort_by="date", limit=8)
        images_from_folder("/path/to/folder", extensions=["jpg", "jpeg"])
    """
    folder = Path(folder_path).expanduser()
    if not folder.exists():
        return f"Folder not found: {folder_path}"
    if not folder.is_dir():
        return f"That path is a file, not a folder: {folder_path}"

    exts = {f".{e.lower().lstrip('.')}" for e in (extensions or ["png", "jpg", "jpeg", "webp", "heic", "heif"])}
    files = [f for f in folder.iterdir() if f.is_file() and f.suffix.lower() in exts]

    if not files:
        return f"No images found in {folder_path}\nLooked for: {', '.join(sorted(exts))}"

    if sort_by == "date":
        files.sort(key=lambda f: f.stat().st_mtime, reverse=True)
    elif sort_by == "oldest":
        files.sort(key=lambda f: f.stat().st_mtime)
    else:  # name
        files.sort(key=lambda f: f.name.lower())

    if limit:
        files = files[:limit]

    lines = [f"Found {len(files)} image(s) in {folder}:\n"]
    for i, f in enumerate(files, 1):
        size_kb = f.stat().st_size // 1024
        lines.append(f"  [{i:02d}] {f}  ({size_kb} KB)")

    lines.append(
        f"\nTo make a video with these, say:\n"
        f'  "Create a video with these images and [sound description]"'
    )
    return "\n".join(lines)


@mcp.tool()
def audio_from_folder(
    folder_path: str,
    sort_by: str = "name",
    limit: int = None,
) -> str:
    """
    List all audio files in a folder, ready to pass into create_video or
    any other tool that accepts audio paths.

    Use this to browse sound effects, music, voiceovers, or any MP3/WAV
    files you've already generated or downloaded — then combine them into
    a video or mix them together.

    Args:
        folder_path: Path to the folder containing audio files.
                     Examples: '/Users/you/Downloads/tts_output', '~/Music/clips'
        sort_by:     'name'   — alphabetical order (default)
                     'date'   — newest first
                     'oldest' — oldest first
        limit:       Max number of files to return.

    Returns:
        A numbered list of audio file paths with durations, ready to copy
        into create_video or reference in other commands.

    Examples:
        audio_from_folder("/Users/you/Downloads/tts_output")
        audio_from_folder("~/Music/sfx", sort_by="date", limit=5)
    """
    folder = Path(folder_path).expanduser()
    if not folder.exists():
        return f"Folder not found: {folder_path}"
    if not folder.is_dir():
        return f"That path is a file, not a folder: {folder_path}"

    exts = {".mp3", ".wav", ".ogg", ".m4a", ".aac", ".flac"}
    files = [f for f in folder.iterdir() if f.is_file() and f.suffix.lower() in exts]

    if not files:
        return f"No audio files found in {folder_path}\nLooked for: mp3, wav, ogg, m4a, aac, flac"

    if sort_by == "date":
        files.sort(key=lambda f: f.stat().st_mtime, reverse=True)
    elif sort_by == "oldest":
        files.sort(key=lambda f: f.stat().st_mtime)
    else:
        files.sort(key=lambda f: f.name.lower())

    if limit:
        files = files[:limit]

    lines = [f"Found {len(files)} audio file(s) in {folder}:\n"]
    for i, f in enumerate(files, 1):
        size_kb = f.stat().st_size // 1024
        lines.append(f"  [{i:02d}] {f}  ({size_kb} KB)")

    lines.append(
        f"\nExamples of what you can do with these:\n"
        f'  "Create a video from my images with these audio tracks"\n'
        f'  "Combine tracks 1 and 3 as background audio for my video"\n'
        f'  "Use track 2 as the voiceover and track 4 as background music"'
    )
    return "\n".join(lines)

@mcp.tool()
def create_video(
    image_paths: list[str],
    audio_paths: list[str] = None,
    seconds_per_image: float = 2.0,
    transition: str = "fade",
    output_filename: str = "output_video.mp4",
    open_after: bool = True,
) -> str:
    """
    Combine images and audio into an MP4 video with smooth transitions.

    Perfect for creating short cinematic clips from AI-generated images
    and sound effects. Requires ffmpeg (installed automatically with vox-mcp).

    Args:
        image_paths:       Ordered list of image file paths (PNG/JPG).
                           Each image is shown for seconds_per_image seconds.
        audio_paths:       List of audio files (MP3/WAV) to mix as background.
                           Multiple audio files are mixed together automatically.
                           If total audio is shorter than video, it loops.
        seconds_per_image: How long each image is shown (default 2.0s).
        transition:        Transition style between images —
                             'fade'  — smooth crossfade (default, cinematic)
                             'cut'   — instant cut (fast paced)
                             'zoom'  — slow Ken Burns zoom effect
        output_filename:   Output MP4 filename (e.g. 'mumbai_rain.mp4').
        open_after:        Open the video after creation. Default True.

    Returns:
        Path to the created MP4 file.

    Examples:
        create_video(["/path/img1.png", "/path/img2.png"], ["/path/rain.mp3"])
        create_video(images, audios, seconds_per_image=2.5, transition="fade", output_filename="reel.mp4")
    """
    import shutil

    if not shutil.which("ffmpeg"):
        return (
            "ffmpeg is not installed.\n"
            "Install it with: brew install ffmpeg (Mac) or apt install ffmpeg (Linux)"
        )

    if not image_paths:
        return "No images provided. Pass a list of image file paths."

    if seconds_per_image < 0.5:
        return "seconds_per_image must be at least 0.5."

    # Validate all images exist
    for p in image_paths:
        if not Path(p).exists():
            return f"Image not found: {p}"

    out_dir = get_output_dir()
    safe_name = output_filename if output_filename.endswith(".mp4") else output_filename + ".mp4"
    out_path = out_dir / safe_name
    tmp_dir = out_dir / "_video_tmp"
    tmp_dir.mkdir(exist_ok=True)

    try:
        total_duration = len(image_paths) * seconds_per_image
        fade_dur = min(0.5, seconds_per_image * 0.25)

        if transition == "fade":
            # Build filter_complex for crossfade between images
            # Each image → scaled + padded to 1080p
            inputs = []
            for i, img in enumerate(image_paths):
                inputs += ["-loop", "1", "-t", str(seconds_per_image + fade_dur), "-i", img]

            n = len(image_paths)
            filter_parts = []
            # Scale each input
            for i in range(n):
                filter_parts.append(
                    f"[{i}:v]scale=1920:1080:force_original_aspect_ratio=decrease,"
                    f"pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30[v{i}];"
                )
            # Chain xfade transitions
            prev = "v0"
            for i in range(1, n):
                offset = i * seconds_per_image - fade_dur
                nxt = f"xf{i}"
                filter_parts.append(
                    f"[{prev}][v{i}]xfade=transition=fade:duration={fade_dur}:offset={offset}[{nxt}];"
                )
                prev = nxt

            filter_complex = "".join(filter_parts).rstrip(";")
            video_args = inputs + [
                "-filter_complex", filter_complex,
                "-map", f"[{prev}]",
                "-t", str(total_duration),
            ]

        elif transition == "zoom":
            # Ken Burns zoom on each image
            inputs = []
            filter_parts = []
            for i, img in enumerate(image_paths):
                inputs += ["-loop", "1", "-t", str(seconds_per_image), "-i", img]
                filter_parts.append(
                    f"[{i}:v]scale=8000:-1,zoompan=z='min(zoom+0.0015,1.5)':d={int(seconds_per_image*30)}:s=1920x1080:fps=30[v{i}];"
                )
            filter_parts.append(f"{''.join(f'[v{i}]' for i in range(len(image_paths)))}concat=n={len(image_paths)}:v=1:a=0[vout]")
            filter_complex = "".join(filter_parts)
            video_args = inputs + [
                "-filter_complex", filter_complex,
                "-map", "[vout]",
                "-t", str(total_duration),
            ]

        else:  # cut
            inputs = []
            for i, img in enumerate(image_paths):
                inputs += ["-loop", "1", "-t", str(seconds_per_image), "-i", img]
            n = len(image_paths)
            scale_filters = "".join(
                f"[{i}:v]scale=1920:1080:force_original_aspect_ratio=decrease,"
                f"pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30[v{i}];"
                for i in range(n)
            )
            concat_str = "".join(f"[v{i}]" for i in range(n))
            filter_complex = scale_filters + f"{concat_str}concat=n={n}:v=1:a=0[vout]"
            video_args = inputs + [
                "-filter_complex", filter_complex,
                "-map", "[vout]",
                "-t", str(total_duration),
            ]

        # Pass 1 — video only (silent)
        silent_path = out_dir / f"_silent_{safe_name}"
        cmd_video = (
            ["ffmpeg", "-y"]
            + video_args
            + ["-an", "-c:v", "libx264", "-preset", "fast", "-crf", "20",
               str(silent_path)]
        )
        r = subprocess.run(cmd_video, capture_output=True, text=True, timeout=300)
        if r.returncode != 0:
            return f"ffmpeg video error:\n{r.stderr[-800:]}"

        # Pass 2 — mix audio tracks and add to video
        valid_audio = [p for p in (audio_paths or []) if Path(p).exists()]
        if valid_audio:
            audio_inputs = []
            for ap in valid_audio:
                audio_inputs += ["-i", ap]

            if len(valid_audio) == 1:
                audio_filter = f"[1:a]apad,atrim=duration={total_duration}[aout]"
            else:
                mix_in = "".join(f"[{j+1}:a]" for j in range(len(valid_audio)))
                audio_filter = (
                    f"{mix_in}amix=inputs={len(valid_audio)}:normalize=0,"
                    f"apad,atrim=duration={total_duration}[aout]"
                )

            cmd_audio = (
                ["ffmpeg", "-y", "-i", str(silent_path)]
                + audio_inputs
                + ["-filter_complex", audio_filter,
                   "-map", "0:v", "-map", "[aout]",
                   "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
                   "-t", str(total_duration),
                   str(out_path)]
            )
            r2 = subprocess.run(cmd_audio, capture_output=True, text=True, timeout=300)
            if r2.returncode != 0:
                return f"ffmpeg audio error:\n{r2.stderr[-800:]}"
            silent_path.unlink(missing_ok=True)
        else:
            silent_path.rename(out_path)

    finally:
        import shutil as _sh
        _sh.rmtree(tmp_dir, ignore_errors=True)

    if open_after and out_path.exists():
        try:
            if sys.platform == "darwin":
                subprocess.Popen(["open", str(out_path)])
            elif sys.platform == "win32":
                os.startfile(str(out_path))
            else:
                subprocess.Popen(["xdg-open", str(out_path)])
        except Exception:
            pass

    size_mb = out_path.stat().st_size / (1024 * 1024)
    return (
        f"Video created!\n"
        f"File:       {out_path}\n"
        f"Duration:   {total_duration:.1f}s\n"
        f"Frames:     {len(image_paths)} images × {seconds_per_image}s each\n"
        f"Transition: {transition}\n"
        f"Audio:      {len(audio_paths or [])} track(s)\n"
        f"Size:       {size_mb:.1f} MB"
    )


# ── 15b. Image understanding ─────────────────────────────────────────────────

def _load_image_for_gemini(image_path: str):
    """
    Load an image file from disk and return a Gemini-compatible Part object.

    Args:
        image_path (str): Absolute path to a PNG, JPEG, WEBP, HEIC, or HEIF file.

    Returns:
        A google.genai types.Part with inline image data.

    Raises:
        FileNotFoundError: If the path does not exist.
        ValueError: If the file extension is not a supported image type.
    """
    from google.genai import types as gtypes

    path = Path(image_path).expanduser().resolve()
    if not path.exists():
        raise FileNotFoundError(f"Image not found: {image_path}")

    ext = path.suffix.lower()
    mime_map = {
        ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
        ".png":  "image/png",
        ".webp": "image/webp",
        ".heic": "image/heic",
        ".heif": "image/heif",
    }
    mime = mime_map.get(ext)
    if not mime:
        raise ValueError(
            f"Unsupported image format '{ext}'. "
            "Use: .jpg, .png, .webp, .heic, or .heif"
        )

    return gtypes.Part.from_bytes(data=path.read_bytes(), mime_type=mime)


def _gemini_vision(image_path: str, prompt: str) -> str:
    """
    Send an image + text prompt to Gemini and return the text response.

    Args:
        image_path (str): Path to the image file.
        prompt     (str): Instruction for Gemini (e.g. 'Describe this image').

    Returns:
        str: Gemini's text response.

    Raises:
        ValueError: If the Google API key is not set or the image format is invalid.
    """
    try:
        from google import genai
    except ImportError:
        raise ImportError(
            "google-genai is not installed. Run: pip install google-genai"
        )

    api_key = get_google_api_key()
    client = genai.Client(api_key=api_key)
    image_part = _load_image_for_gemini(image_path)

    response = client.models.generate_content(
        model="gemini-2.5-flash-lite",
        contents=[image_part, prompt],
    )
    return response.text.strip()


@mcp.tool()
def describe_image(image_path: str) -> str:
    """
    Describe the contents of any image file in plain English.

    Uses Google Gemini vision to analyse the image and return a clear,
    detailed description — what's in it, colours, mood, setting, text,
    notable details.

    Args:
        image_path: Absolute path to the image file (PNG, JPEG, WEBP, HEIC, HEIF).

    Returns:
        A plain-English description of the image.

    Examples:
        describe_image("/Users/you/Downloads/photo.jpg")
        describe_image("/Users/you/Desktop/screenshot.png")
    """
    try:
        return _gemini_vision(
            image_path,
            (
                "Describe this image in detail. Cover: what is shown, "
                "colours and mood, any text visible, setting or context, "
                "and anything else notable. Be clear and natural."
            ),
        )
    except Exception as e:
        return f"describe_image failed: {e}"


@mcp.tool()
def ask_image(image_path: str, question: str) -> str:
    """
    Ask any question about an image and get a direct answer.

    More focused than describe_image — use this when you want a specific
    answer rather than a full description.

    Args:
        image_path: Absolute path to the image file.
        question:   Any question about the image.
                    Examples:
                      'What brand is the logo?'
                      'How many people are in this photo?'
                      'What does the text say?'
                      'Is this indoor or outdoor?'
                      'What colour is the car?'
                      'What product is being sold?'

    Returns:
        A direct answer to the question.

    Examples:
        ask_image("/path/to/ad.png", "What is the main product being advertised?")
        ask_image("/path/to/receipt.jpg", "What is the total amount?")
        ask_image("/path/to/chart.png", "What trend does this graph show?")
    """
    try:
        return _gemini_vision(image_path, question)
    except Exception as e:
        return f"ask_image failed: {e}"


@mcp.tool()
def detect_objects(image_path: str) -> str:
    """
    Detect and list all prominent objects in an image.

    Returns a clean list of what Gemini can identify in the image —
    useful for cataloguing photos, checking product images, or
    understanding what's in a scene.

    Args:
        image_path: Absolute path to the image file.

    Returns:
        A numbered list of detected objects with brief descriptions.

    Examples:
        detect_objects("/path/to/room.jpg")
        detect_objects("/path/to/product_photo.png")
    """
    try:
        return _gemini_vision(
            image_path,
            (
                "List all the prominent objects you can detect in this image. "
                "For each object give: its name, approximate location in the frame "
                "(e.g. top-left, centre, foreground), and one short descriptive note. "
                "Format as a numbered list. Be concise."
            ),
        )
    except Exception as e:
        return f"detect_objects failed: {e}"


# ── 16. setup & status ───────────────────────────────────────────────────────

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
    api_key   = cfg.get("api_key", "")
    stab_key  = cfg.get("stability_api_key", "")
    goog_key  = cfg.get("google_api_key", "")
    oai_key   = cfg.get("openai_api_key", "")
    hf_key    = cfg.get("huggingface_api_key", "")
    key_set   = bool(api_key)  and api_key  != "YOUR_ELEVENLABS_API_KEY"
    stab_set  = bool(stab_key) and stab_key != "YOUR_STABILITY_API_KEY"
    goog_set  = bool(goog_key) and goog_key != "YOUR_GOOGLE_API_KEY"
    oai_set   = bool(oai_key)  and oai_key  != "YOUR_OPENAI_API_KEY"
    hf_set    = bool(hf_key)   and hf_key   != "YOUR_HUGGINGFACE_API_KEY"
    voices    = cfg.get("voices", {})
    out_dir   = Path(cfg.get("output_dir", "~/Downloads/tts_output")).expanduser()

    lines = [
        "─── vox-mcp Status ──────────────────────────────────────",
        f"  ElevenLabs key:    {'✅ Set (voice tools ready)' if key_set else '❌ Missing — say: set my ElevenLabs key to sk-...'}",
        f"  HuggingFace token: {'✅ Set (generate_image_hf ready — FREE)' if hf_set else '❌ Missing — huggingface.co → Settings → Access Tokens'}",
        f"  Google API key:    {'✅ Set (generate_image_google + vision tools ready)' if goog_set else '❌ Missing — aistudio.google.com'}",
        f"  Stability AI key:  {'✅ Set (generate_image ready)' if stab_set else '❌ Missing — platform.stability.ai'}",
        f"  OpenAI key:        {'✅ Set (generate_image_openai ready)' if oai_set else '❌ Missing — platform.openai.com'}",
        f"  Default Voice:     {cfg.get('default_voice', 'Rachel')}",
        f"  Default Mood:      {cfg.get('default_mood') or 'None'}",
        f"  Default Preset:    {cfg.get('default_preset', 'balanced')}",
        f"  Auto-play:         {cfg.get('auto_play', True)}",
        f"  Output Folder:     {out_dir}",
        f"  Saved Voices:      {len(voices)} ({', '.join(list(voices.keys())[:5])}{'...' if len(voices) > 5 else ''})",
        "──────────────────────────────────────────────────────────",
    ]
    if key_set:
        lines.append("  ✅ Voice ready! Try: speak('Hello world!')")
    if hf_set:
        lines.append("  ✅ HuggingFace ready! Try: generate_image_hf('a golden retriever')  [FREE]")
    if goog_set:
        lines.append("  ✅ Google ready! Try: generate_image_google('a golden retriever')")
    if stab_set:
        lines.append("  ✅ Image ready! Try: generate_image('a golden retriever on a sunny beach')")
    if oai_set:
        lines.append("  ✅ OpenAI ready! Try: generate_image_openai('a golden retriever on a sunny beach')")
    return "\n".join(lines)


if __name__ == "__main__":
    mcp.run()
