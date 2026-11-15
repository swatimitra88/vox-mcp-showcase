# 🎙️ vox-mcp

> ElevenLabs text-to-speech, directly inside Claude Desktop.

**vox-mcp** is a [Model Context Protocol](https://modelcontextprotocol.io) server that gives Claude a voice. Type naturally in Claude and it speaks back — with real AI voices, moods, sound effects, and more.

---

## ✨ What you can do

Just talk to Claude normally:

| You say | What happens |
|---|---|
| *"Say hello world in Rachel's voice"* | Generates and plays an MP3 |
| *"Read this in a calm, whispery tone"* | Uses the whisper mood |
| *"Generate 10 seconds of rain ambience"* | Creates ambient audio |
| *"Speak each of these 4 lines as its own MP3"* | One MP3 per text, named by content |
| *"Preview how this text will be cleaned up before speaking"* | Shows symbol / pause fixes before using quota |
| *"Read this dialogue — Alice uses Bella, Bob uses Clyde"* | Multi-character script |
| *"Turn this recording into Adam's voice"* | Voice transformation |
| *"Transcribe this audio file"* | Speech to text |
| *"Clean up the background noise in this recording"* | Voice isolation |
| *"Clone my voice from these samples"* | Custom voice cloning |
| *"Open my audio folder"* | Opens output folder in Finder/Explorer |
| *"Generate an image of a rainy Paris street at night"* | Creates a PNG via Stability AI |
| *"Make 4 variations of a coffee brand logo, square"* | Batch image generation with style control |
| *"Create a 10-second video from these 5 images with rain sounds"* | Assembles MP4 with transitions + audio |
| *"List all PNGs in my Downloads folder"* | Feeds images into video pipeline |
| *"Describe what's in this photo"* | Full image description via Gemini vision |
| *"What does the text in this screenshot say?"* | Visual Q&A on any image |
| *"What objects are in this product photo?"* | Object detection |

---

## 🎯 Use Cases

### Voice & Audio
- **Content creators / YouTubers** — narrate videos in your own cloned voice without recording sessions; scale faceless channel production with one consistent voice
- **Podcasters** — fix recording mistakes by re-synthesizing just the bad line; multi-host dialogue with different voices via `speak_script`; clean noisy recordings with `isolate_voice`
- **Game developers** — generate NPC dialogue at scale using `speak_batch` with a different voice and mood per character (villain, scared, dramatic all built in)
- **Developers & product teams** — prototype in-app voice responses before hiring voice talent; generate synthetic speech datasets for ML training
- **Global / corporate teams** — dub a single training video into 29+ languages instantly with consistent brand voice
- **Accessibility** — read documents, dashboards, and UI elements aloud for users who need audio

### Image Generation
- **Marketers & brands** — product mockups and lifestyle shots without photoshoots; social content at scale (thumbnails 16:9, Stories 9:16, posts 1:1); logo concept variations (`count=4` gives 4 options in one call)
- **Content creators** — YouTube thumbnails with cinematic style preset; book covers, Pinterest pins, blog headers
- **Game developers** — character portrait concepts (anime, fantasy-art styles); environment and scene concept art (21:9 cinematic ratio)
- **Developers** — UI mockup placeholder art; app store screenshots; test image datasets for ML

### Image Understanding
- **Anyone with screenshots** — extract text from receipts, invoices, scanned documents; read what a UI screenshot says
- **Product teams** — identify brands, logos, and products in photos; count objects in scenes; verify AI-generated images match the intended prompt
- **Data teams** — describe charts and visualisations, extract trends in plain language
- **Accessibility** — auto-generate alt-text for images in bulk

### Full Pipeline (most powerful)
```
generate_image  →  speak / generate_sound_effect  →  create_video
   (frames)              (narration + audio)              (MP4)
```
- **Social media reels** — Instagram Reel or YouTube Short from a single text prompt, entirely inside Claude, in under 5 minutes
- **Product showcases** — concept → frames → voiceover → polished video without opening editing software
- **Real estate** — still photos → virtual property tour with Ken Burns zoom + narration
- **Educators** — slideshow lecture: one image per concept, narration audio, assembled into video

---

## 🚀 Quick Start

### 1. Clone

```bash
git clone https://github.com/swatimitra88/vox-mcp-showcase.git
cd vox-mcp
```

### 2. Install

```bash
python3 install.py
# or: python install.py
```

This creates a local `.venv`, installs dependencies into it, automatically adds vox-mcp to your Claude Desktop config, and optionally lets you save your ElevenLabs API key during install.

### 3. Restart Claude Desktop

Quit and reopen Claude Desktop.

### 4. Add your ElevenLabs API key

You can do this in either place:

- during `python3 install.py`, when the installer prompts for it
- later in Claude, by typing:

```
set my ElevenLabs API key to sk-xxxx
```

vox-mcp now validates the key live and confirms it can reach your ElevenLabs account before keeping it.

Get a free key at **[elevenlabs.io](https://elevenlabs.io)** → Profile → API Keys.

### 5. Speak

```
Say hello world
```

That's it. 🎉

---

## 🎛️ Voices

30+ voices are pre-configured out of the box — Rachel, Adam, Bella, Josh, Charlotte, Dorothy, and more. Use any by name:

```
Speak this using Adam's voice
```

Browse the full ElevenLabs catalogue:

```
What voices are available?
```

Save your own favourites:

```
Save voice ID xyz as "MyFavourite"
```

---

## 🎭 Moods

Control the emotional tone of any speech:

| Mood | Sounds like |
|---|---|
| `happy` | Upbeat and cheerful |
| `excited` | High energy, enthusiastic |
| `sad` | Slow, heavy, emotional |
| `angry` | Intense, forceful |
| `scared` | Shaky, anxious |
| `whisper` | Soft, hushed, intimate |
| `professional` | Polished, authoritative |
| `storytelling` | Warm, engaging, dramatic |
| `meditation` | Deeply calm, slow, soothing |
| `dramatic` | Theatrical, expressive |
| `newscast` | Formal broadcast style |
| `bedtime` | Gentle, slow, for sleep |
| `villain` | Menacing, theatrical |
| `friendly` | Warm, conversational |
| `sarcastic` | Wry, dry, playful |

```
Read this in a storytelling mood using Dorothy's voice
```

---

## 🌊 Sound Effects

Generate any ambient audio from a description:

```
Generate 15 seconds of crackling fireplace
Generate busy coffee shop ambience
Generate thunderstorm at night
```

---

## 🛠️ All Available Commands

| Command | What it does |
|---|---|
| `speak` | Text → MP3 with voice, mood, preset, and optional text enhancement |
| `speak_texts` | Plain list of texts → one MP3 each (simplest batch helper) |
| `speak_batch` | Multiple texts with per-item voice/mood/filename/settings control |
| `preview_text_enhancement` | Preview symbol expansion and pause cleanup before synthesis |
| `speak_script` | Multi-character dialogue |
| `open_output_folder` | Open the MP3 output folder in Finder / Explorer |
| `generate_image` | Text prompt → PNG via Stability AI (Core or Ultra model) |
| `set_stability_api_key` | Save your Stability AI key for image generation |
| `describe_image` | Describe what's in any image file (Gemini vision) |
| `ask_image` | Ask a specific question about an image |
| `detect_objects` | List all objects detected in an image |
| `set_google_api_key` | Save your Google API key for image understanding |
| `images_from_folder` | List image files in a folder to feed into video creation |
| `audio_from_folder` | List audio files in a folder to feed into video creation |
| `create_video` | Combine images + audio into an MP4 with transitions |
| `render_remotion` | Narration + images + word-highlighted captions → MP4 via Remotion (background job) |
| `render_history` | History-documentary video (chapter cards, 10 caption styles, archival look) from a project file |
| `render_remotion_status` | Progress, time left, or the error for a Remotion render |
| `cancel_remotion_render` | Stop a running Remotion render |
| `generate_sound_effect` | Ambient / background audio |
| `speech_to_speech` | Transform voice in an audio file |
| `transcribe` | Audio file → text |
| `isolate_voice` | Remove background noise |
| `clone_voice` | Create a custom voice from samples |
| `list_voices` | Browse available voices |
| `list_moods` | See all mood options |
| `list_presets` | See tone presets |
| `setup` | First-time setup guide |
| `status` | Check current configuration |
| `set_api_key` | Save your ElevenLabs key |
| `set_default_voice` | Set your preferred voice |
| `set_default_mood` | Set a persistent mood |
| `add_favorite_voice` | Save a voice by name |
| `remove_favorite_voice` | Remove a saved voice |

---

## 🧠 Text Enhancement

By default, `speak`, `speak_texts`, and `speak_batch` pre-process text to make ElevenLabs read it more naturally.

That includes things like:

- `$500` → `500 dollars`
- `80%` → `80 percent`
- `...` → a short pause
- `—` → a natural spoken pause
- cleanup of awkward symbol-heavy phrasing such as `@`, `&`, `+`, `=` and similar cases

Preview changes before synthesis:

```text
preview_text_enhancement("Earn $500/day — guaranteed! Growth is up 80%...")
```

Disable enhancement when you want the raw text sent as-is:

```text
speak("Raw symbols stay untouched here: $500 @ 80%...", enhance_text=False)
```

---

## 🔁 Batch Speech

There are now two batch flows, depending on how much control you want:

- `speak_texts(...)` for the fastest path: pass a plain list of strings and get one MP3 per text.
- `speak_batch(...)` when each item may need its own voice, mood, preset, filename, or fine-tuned settings.

Simple batch example:

```text
speak_texts([
  "Welcome back.",
  "Today we're covering the weekly update.",
  "Thanks for watching."
], voice="Rachel", mood="professional")
```

Per-item batch example:

```text
speak_batch([
  {"text": "Welcome back.", "voice": "Rachel", "filename": "intro.mp3"},
  {"text": "Breaking news...", "voice": "Adam", "mood": "newscast"},
  {"text": "Earn $500/day — guaranteed!", "mood": "sarcastic"}
], enhance_text=True)
```

Both batch tools support `enhance_text=True` by default and will note when text was automatically cleaned up before synthesis.

---

## 🖼️ Image Generation

Generate images from any text prompt using **Stability AI**, directly in Claude:

```
Generate an image of a golden retriever on a beach at sunset
Make a minimalist logo for a coffee brand, flat design, pastel colours
Create 4 variations of a futuristic city skyline, 16:9 cinematic
Generate a photorealistic portrait of a street musician in evening rain
```

### Setup (one time)

Get a free Stability AI key at **[platform.stability.ai](https://platform.stability.ai)** (25 free credits on sign-up), then in Claude:

```
set my Stability AI key to sk-...
```

vox-mcp validates it live before saving.

### Aspect ratios

| Ratio | Best for |
|---|---|
| `1:1` | Social media posts, profile pictures |
| `16:9` | YouTube thumbnails, wallpapers, banners |
| `9:16` | Instagram Stories, TikTok, Reels |
| `2:3` | Portraits, Pinterest |
| `21:9` | Cinematic / ultra-wide |

### Models

| Model | What it does |
|---|---|
| `core` | Stability Core — fast, balanced quality (default) |
| `ultra` | Stability Ultra — highest detail and realism |

### Styles

`photographic`, `cinematic`, `anime`, `digital-art`, `fantasy-art`, `3d-model`, `comic-book`, `neon-punk`, `origami`, and more.

---

## 🎬 Video Creation

Combine a set of images and audio files into a polished MP4 — all from within Claude:

```
Create a 10-second video from the 5 images in ~/Downloads/frames with the rain audio in ~/Downloads/sounds
Make a video with xfade transitions, 2 seconds per image
List all PNGs in my frames folder
```

Two helper tools feed the pipeline:

- `images_from_folder` — scans a folder and returns image paths sorted by name, date, or size
- `audio_from_folder` — same for MP3/WAV/M4A files
- `create_video` — ffmpeg two-pass encode: silent video with crossfade transitions, then mixed audio overlay

**Requires ffmpeg** — install once:
```bash
brew install ffmpeg   # macOS
apt-get install ffmpeg  # Ubuntu
```

---

## 🎞️ Narrated Videos with Remotion

`render_remotion` turns a narration file into a finished video with the [vox-remotion](vox-remotion) project. The video has Ken Burns image slides with crossfades, a title card, TikTok-style captions that highlight each spoken word, a voice waveform and optional background music, in landscape, portrait (Shorts/Reels) or square.

```
Make a portrait video from ~/Downloads/tts_output/intro.mp3 with the images in ~/Downloads/tts_output/ep5 and auto captions
How is my render doing?
Cancel the render
```

- **Runs in the background.** A render takes roughly 2–3× the narration length (12s ≈ 30s, 10 min ≈ 25 min). The tool returns a job id straight away. Check it with `render_remotion_status`, and the MP4 opens when it's done. Only one render runs at a time.
- **Captions:** pass `transcript_path` (ElevenLabs Speech-to-Text JSON), or set `auto_captions=True` to transcribe the narration with ElevenLabs STT. **That uses STT credits.** The transcript is saved next to the video so later renders can reuse it for free.
- **Images:** jpg, png, webp, gif, avif, bmp or svg. HEIC and TIFF are converted to JPEG automatically.
- Everything else is free and runs locally.

**Setup (one time):**
```bash
git clone <vox-remotion-repo-url> vox-remotion
cd vox-remotion && npm install
```
This needs Node.js (`brew install node`). The tool finds Homebrew's Node even when Claude Desktop launches the server without your shell `PATH`. If you keep the project somewhere else, set `"remotion_dir"` in `config.json`.

Job files (props, log, status) are kept in `<output folder>/remotion_jobs/<job id>/`. The copied assets are deleted after a successful render.

### History documentaries (`render_history`)

`render_history` makes a history-style documentary from a project file. You get:
- chapter cards (epic, chapter or minimal);
- Ken Burns images with crossfades, and an archival sepia and grain look;
- 10 caption styles, which can rotate automatically;
- name labels and an end card with a subscribe button;
- music that ducks under the narration, plus sound effects.

```json
{
  "title": "The Fall of Rome", "format": "landscape", "voice": "Rachel", "model": "multilingual",
  "captionSet": "documentary", "music": "music.mp3",
  "outro": {"title": "To be continued…", "subtitle": "Part II tomorrow", "button": "SUBSCRIBE"},
  "parts": [{"title": "The Golden Age", "introStyle": "epic", "segments": [
    {"text": "Two thousand years ago, Rome ruled the known world.", "image": "forum.jpg", "nameLabel": "Augustus"},
    {"audio": "my_take.mp3", "transcript": "my_take.transcript.json", "image": "map.png"}
  ]}]
}
```

- **Text segments** are narrated with ElevenLabs text-to-speech *with timestamps*, which gives word-perfect captions without a separate speech-to-text step. **This costs ElevenLabs credits per character.** Each line is cached in `<output folder>/history_tts_cache/`, so re-rendering or changing images and styles never pays twice.
- **Audio segments** use your own recording. You can add an ElevenLabs transcript for captions. They're free.
- **Run with `dry_run=True` first.** It checks the whole project and reports how many characters would be billed, without spending anything. Problems such as a missing image, an unknown style or a bad colour are caught before any credits are used.
- Paths can be absolute, start with `~`, or be relative to the project file. The full format is in the tool's description.

---

## 🔍 Image Understanding

Analyse any image on your computer using Google Gemini vision — describe it, ask questions about it, or detect what's in it.

```
Describe this image: /Users/you/Downloads/photo.jpg
What brand is the logo in this screenshot?
How many people are in this photo?
List all the objects in this product image
What does the text in this receipt say?
```

All three tools work with **PNG, JPEG, WEBP, HEIC, and HEIF** files and use the same Google API key as image generation.

| Tool | Use it when... |
|---|---|
| `describe_image` | You want a full description of what's in an image |
| `ask_image` | You have a specific question about an image |
| `detect_objects` | You want a catalogue of everything in a scene |

---

## ⚙️ Configuration

All settings live in `config.json`:

```json
{
  "api_key": "YOUR_ELEVENLABS_API_KEY",
  "google_api_key": "YOUR_GOOGLE_API_KEY",
  "stability_api_key": "YOUR_STABILITY_API_KEY",
  "default_voice": "Rachel",
  "default_preset": "balanced",
  "default_mood": null,
  "output_dir": "~/Downloads/tts_output",
  "auto_play": true,
  "voices": {
    "Rachel": "21m00Tcm4TlvDq8ikWAM",
    "Adam":   "pNInz6obpgDQGcFmaJgB"
  }
}
```

You can edit this directly or use commands in Claude to update it.

Optional: `"remotion_dir"` sets where the vox-remotion project lives (default `vox-remotion`). `render_remotion` uses it.

**Keep your real keys out of git.** Create a `config.local.json` next to `config.json` (it is git-ignored) and put your actual keys there — vox-mcp merges both files at startup, with `config.local.json` winning:

```json
{
  "api_key": "sk_your_real_elevenlabs_key",
  "google_api_key": "AIza_your_real_google_key",
  "stability_api_key": "sk-your_real_stability_key"
}
```

---

## 📦 Requirements

### System
| Requirement | Version | Notes |
|---|---|---|
| **Python** | 3.10 or higher | Check with `python3 --version` |
| **Claude Desktop** | Latest | [Download here](https://claude.ai/download) |
| **macOS / Linux / Windows** | Any modern version | Windows paths handled automatically by `install.py` |

### Python packages — installed automatically by `install.py`
`install.py` creates a local `.venv` and installs all of these for you:

| Package | Version | Used for |
|---|---|---|
| `mcp` | ≥ 1.0.0 | MCP protocol server (FastMCP) |
| `elevenlabs` | ≥ 1.9.0 | TTS, STT, voice cloning, sound effects |
| `google-genai` | ≥ 1.0.0 | Gemini vision — describe/ask/detect images |
| `requests` | ≥ 2.31.0 | Stability AI image generation |
| `pydub` | ≥ 0.25.1 | `speak_script` audio merging (optional feature) |

You do **not** need to run `pip install` manually — `python3 install.py` handles everything.

### External tools — install once manually
| Tool | Required for | Install |
|---|---|---|
| **ffmpeg** | `create_video`, `speak_script` merge | `brew install ffmpeg` (Mac) · `apt install ffmpeg` (Linux) · [ffmpeg.org](https://ffmpeg.org/download.html) (Windows) |

```bash
# macOS
brew install ffmpeg

# Ubuntu / Debian
sudo apt install ffmpeg

# Verify
ffmpeg -version
```

> **Note:** ffmpeg is only needed if you use `create_video` (video assembly) or `speak_script` with `merge=True`. All TTS, image generation, and image understanding features work without it.

### API accounts — free tiers available
| Service | Used for | Free tier | Get key |
|---|---|---|---|
| **ElevenLabs** | All voice tools (TTS, cloning, SFX, STT) | 10,000 chars/month | [elevenlabs.io](https://elevenlabs.io) → Profile → API Keys |
| **Stability AI** | Image generation | 25 credits on sign-up (non-renewable) | [platform.stability.ai](https://platform.stability.ai) → API Keys |
| **Google AI Studio** | Image understanding (Gemini vision) | Free, no billing required | [aistudio.google.com](https://aistudio.google.com) → Get API key |

> API keys are stored in `config.local.json` (git-ignored, never committed). Set them after install by saying in Claude: `"set my ElevenLabs API key to sk-xxxx"`

---

## 🤝 Contributing

Pull requests are welcome! To contribute:

1. Fork the repo
2. Create a branch: `git checkout -b feature/your-feature`
3. Make your changes
4. Open a pull request

Ideas for contributions:
- New mood presets
- Additional language support
- Playlist / queue system
- Voice preview before selecting
- Export to different audio formats

---


<p align="center">Built with ❤️ using <a href="https://elevenlabs.io">ElevenLabs</a> and <a href="https://modelcontextprotocol.io">MCP</a></p>
