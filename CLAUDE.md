# CLAUDE.md — vox-mcp

## What this repo is

`vox-mcp` is an MCP (Model Context Protocol) server that gives Claude Desktop and Claude Code a creative pipeline: speech, music, sound effects, image generation, image understanding and video. It exposes 42 tools via FastMCP over stdio. See `README.md` for the tool list.

## Develop

```bash
python3 install.py                                    # install into .venv
.venv/bin/python mcp_server.py                        # run directly
.venv/bin/python -c "import mcp_server; print('OK')"  # check after edits
```

## Files

- `mcp_server.py`: the server and most tools
- `remotion_tools.py`: Remotion tools and the background render runner
- `history_project.py`: project format for `render_history`
- `install.py`: installer

## Configuration

- `config.json`: committed, placeholders and settings only
- `config.local.json`: git-ignored, real API keys (never commit this)

`load_config()` merges both. `save_config()` strips sensitive fields before writing `config.json`; keys are written only to `config.local.json` through `_save_secret()`.

## Architecture notes

- Transport is stdio; there is no HTTP server
- All tools run in one Python process, with lazy imports where possible
- `_enhance_text()` cleans symbols before text goes to speech
- `create_video` uses two ffmpeg passes: video first, then audio mix
