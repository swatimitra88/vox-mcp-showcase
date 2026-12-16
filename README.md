# vox-mcp

**An MCP server that lets Claude turn a script into a narrated, captioned video, with motion graphics and editing by its own Remotion video engine.**

Ask in plain language and it generates the voice, music and sound effects with ElevenLabs, brings in images, and creates the on-screen graphics with Remotion and renders the final MP4 on your computer.

[![Preview of a video rendered by the engine](demo/preview.gif)](demo/history-showcase.mp4)

**See it:** [36-second demo video](demo/history-showcase.mp4), with voice and music samples in [`demo/`](demo).

## What it does

- **Voice:** narration, multi-character dialogue, 15 moods, voice cloning, voice change and noise removal
- **Music and sound:** original background tracks and sound effects from a description
- **Motion graphics (Remotion):** animated maps with routes, chapter and title cards, word-highlighted captions, date, statistic, quote and family-tree overlays, voice waveforms
- **Video editing by instruction:** image motion and crossfades, music that lowers under narration
- **Images:** generation, and description of existing pictures
- **Formats:** landscape, portrait (Shorts and Reels) or square

```
Claude  →  MCP server (42 tools)  →  ElevenLabs      voice, music, sound, transcription
                                  →  Hugging Face    images and short clips
                                  →  Google Gemini   understanding images
                                  →  Remotion        motion graphics, editing and final MP4
                                  →  ffmpeg, HyperFrames   video assembly and compositions
```

## Graphics made with Remotion

Everything animated on screen in the preview above is drawn in code with Remotion (React and TypeScript), then rendered to video.

| Graphic | Where the code is |
|---|---|
| Animated maps, routes and pins | [`MapLayer.tsx`](vox-remotion/src/history/components/MapLayer.tsx) |
| Chapter cards | [`PartIntro.tsx`](vox-remotion/src/history/components/PartIntro.tsx) |
| Animated captions | [`Captions.tsx`](vox-remotion/src/history/components/Captions.tsx) |
| Date, statistic, quote, family-tree and then/now overlays | [`overlays/`](vox-remotion/src/history/components/overlays) |
| Flight globe and title card samples | [`motion-graphics-examples/`](motion-graphics-examples) |

---

## What was built here, and what it connects

| Built in this repo | Third-party services and libraries |
|---|---|
| The MCP server and its 42 tools, text clean-up before speech, background render jobs, narration caching so a line is not paid for twice, the video project format, and the Remotion compositions | ElevenLabs, Hugging Face, Google Gemini, Remotion, ffmpeg, HyperFrames and the MCP SDK |

Built with Claude as coding assistant.

## What is in this repo

| Folder | What it holds |
|---|---|
| top folder | The MCP server, in Python |
| [`vox-remotion/`](vox-remotion) | The video engine: Remotion, React and TypeScript |
| [`motion-graphics-examples/`](motion-graphics-examples) | Two standalone animations, with [the prompt and steps used to make them](motion-graphics-examples/README.md). Samples only; the server does not use them |

---

## Why it exists

Making a narrated video usually means switching between a voice tool, a music library, an image generator, a transcription service and a video editor. vox-mcp puts those steps behind a single conversation.

## What you can ask

| You say | What happens |
|---|---|
| *"Read this in a calm, storytelling voice"* | Narration as an MP3 |
| *"Alice uses Bella, Bob uses Clyde"* | Multi-character dialogue in one file |
| *"Make soft piano music for two minutes"* | Original background track |
| *"Add the sound of rain on leaves"* | Sound effect, optionally looping |
| *"Transcribe this recording"* | Speech to text |
| *"Remove the background noise"* | Clean voice track |
| *"What does this screenshot say?"* | Image understanding |
| *"Make a portrait video from this narration and these images"* | Captioned video for Shorts or Reels |

## Where it helps

- **Content and marketing:** narrated videos and social clips without editing software
- **Learning and training:** turn written material into audio or video lessons
- **Accessibility:** read documents aloud and describe images
- **Product teams:** prototype voice experiences before hiring voice talent

---

## Tools

| Area | Tools | Service |
|---|---|---|
| Speech | `speak`, `speak_texts`, `speak_batch`, `speak_script`, `preview_text_enhancement` | ElevenLabs |
| Audio | `generate_music`, `generate_sound_effect`, `speech_to_speech`, `transcribe`, `isolate_voice`, `clone_voice` | ElevenLabs |
| Images | `generate_image_hf`, `generate_images_batch` | Hugging Face |
| Image understanding | `describe_image`, `ask_image`, `detect_objects` | Google Gemini |
| Video clips | `generate_video_hf`, `generate_videos_batch` | Hugging Face |
| Video assembly | `images_from_folder`, `audio_from_folder`, `create_video` | ffmpeg (local) |
| Motion graphics and narrated video | `render_remotion`, `render_history`, `render_remotion_status`, `cancel_remotion_render` | Remotion (local) |
| Compositions | `init_hyperframes`, `preview_hyperframes`, `render_hyperframes` | HyperFrames (local) |
| Voices and settings | `list_voices`, `list_moods`, `list_presets`, `list_models`, `set_default_voice`, `set_default_mood`, `add_favorite_voice`, `remove_favorite_voice`, `set_api_key`, `set_huggingface_api_key`, `setup`, `status`, `open_output_folder`, `stop_audio` | — |

### Voices, moods and models

- 30+ preset voices, plus your own cloned voice
- 15 moods: happy, excited, sad, angry, scared, whisper, professional, storytelling, meditation, dramatic, sarcastic, friendly, newscast, bedtime, villain
- Speech models: `v3` (most expressive), `multilingual` (29+ languages), `turbo`, `flash`, `monolingual`
- Text clean-up before speaking: `$500` becomes "500 dollars", `80%` becomes "80 percent"

---

## Narrated videos

`render_remotion` turns a narration file into a finished video using the engine in [`vox-remotion/`](vox-remotion): moving image slides, a title card, word-highlighted captions, a waveform and optional music, in landscape, portrait or square.

`render_history` makes a documentary from a project file, with chapter cards, ten caption styles, an archival look, name labels, an end card and music that ducks under the narration. Run it with `dry_run=True` first to check the project and see how many characters would be billed.

Renders run in the background. Check progress with `render_remotion_status`.

---

## Quick start

```bash
git clone https://github.com/swatimitra88/vox-mcp-showcase.git vox-mcp
cd vox-mcp
python3 install.py
```

The installer creates a local `.venv`, installs the Python packages and adds vox-mcp to your Claude Desktop config. Restart Claude Desktop, then:

```
set my ElevenLabs API key to <your key>
Say hello world
```

For Claude Code, register it with:

```bash
claude mcp add tts -- "$PWD/.venv/bin/python" "$PWD/mcp_server.py"
```

### Requirements

| Requirement | Needed for |
|---|---|
| macOS or Linux | Everything (Windows is not supported yet) |
| Python 3.10+ | Everything |
| ElevenLabs API key | Speech, music, sound effects, transcription |
| Hugging Face token | Image and video clip generation |
| Google AI Studio key | Image understanding |
| ffmpeg | `create_video` and merging dialogue |
| Node.js, then `npm install` in `vox-remotion/` | Narrated videos |
| `npm install -g hyperframes` | HyperFrames compositions |

Each service has its own limits and pricing, and some generation calls use paid credits.

For narrated videos (needs Node.js):

```bash
cd vox-remotion && npm install
```

Remotion is free for individuals and small teams; larger companies need a [Remotion licence](https://www.remotion.dev/license).

To keep the video engine in another folder, set `"remotion_dir"` in `config.json`.

---

## Keeping keys safe

- `config.json` holds settings and placeholders only, and is committed.
- `config.local.json` holds real API keys. It is git-ignored and overrides `config.json` at startup.

```json
{
  "api_key": "YOUR_ELEVENLABS_API_KEY",
  "huggingface_api_key": "YOUR_HUGGINGFACE_TOKEN",
  "google_api_key": "YOUR_GOOGLE_API_KEY"
}
```

---

<p align="center">Built with ElevenLabs, Hugging Face, Google Gemini, Remotion and MCP</p>
