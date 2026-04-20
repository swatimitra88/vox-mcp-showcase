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
| *"Read this dialogue — Alice uses Bella, Bob uses Clyde"* | Multi-character script |
| *"Turn this recording into Adam's voice"* | Voice transformation |
| *"Transcribe this audio file"* | Speech to text |
| *"Clean up the background noise in this recording"* | Voice isolation |
| *"Clone my voice from these samples"* | Custom voice cloning |
| *"Open my audio folder"* | Opens output folder in Finder/Explorer |

---

## 🚀 Quick Start

### 1. Clone

```bash
git clone https://github.com/swatimitra88/vox-mcp-showcase.git
cd vox-mcp
```

### 2. Install

```bash
python install.py
```

This installs dependencies and automatically adds vox-mcp to your Claude Desktop config.

### 3. Restart Claude Desktop

Quit and reopen Claude Desktop.

### 4. Add your ElevenLabs API key

In Claude, type:

```
set my ElevenLabs API key to sk-xxxx
```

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
| `speak` | Text → MP3 with voice, mood, preset |
| `speak_texts` | Plain list of texts → one MP3 each (simplest batch) |
| `speak_batch` | Multiple texts with per-item voice/mood/filename control |
| `speak_script` | Multi-character dialogue |
| `open_output_folder` | Open the MP3 output folder in Finder / Explorer |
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

## ⚙️ Configuration

All settings live in `config.json`:

```json
{
  "api_key": "YOUR_ELEVENLABS_API_KEY",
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

---

## 📦 Requirements

- Python 3.10+
- [Claude Desktop](https://claude.ai/download)
- [ElevenLabs account](https://elevenlabs.io) (free tier: 10,000 chars/month)
- `pydub` + `ffmpeg` — optional, only needed for `speak_script` merging

```bash
# macOS
brew install ffmpeg

# Ubuntu
apt-get install ffmpeg
```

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
