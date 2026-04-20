#!/usr/bin/env python3
"""
Text-to-Speech MCP — one-click installer.

Run this once:
    python install.py

What it does:
    1. Installs Python dependencies (mcp, elevenlabs)
    2. Finds your Claude Desktop config file automatically
    3. Adds the TTS MCP server to it
    4. Tells you to restart Claude Desktop

After that, open Claude Desktop and type:
    "tts setup"   ← see your status
    "set my ElevenLabs API key to sk-xxxx"
"""
import json
import os
import platform
import subprocess
import sys
from pathlib import Path

# ── Paths ────────────────────────────────────────────────────────────────────

SCRIPT_DIR   = Path(__file__).parent.resolve()
SERVER_SCRIPT = SCRIPT_DIR / "mcp_server.py"
REQUIREMENTS  = SCRIPT_DIR / "requirements_mcp.txt"

def claude_config_path() -> Path:
    system = platform.system()
    if system == "Darwin":   # macOS
        return Path.home() / "Library" / "Application Support" / "Claude" / "claude_desktop_config.json"
    elif system == "Windows":
        return Path(os.environ["APPDATA"]) / "Claude" / "claude_desktop_config.json"
    else:                    # Linux
        return Path.home() / ".config" / "Claude" / "claude_desktop_config.json"

# ── Helpers ──────────────────────────────────────────────────────────────────

def print_step(n: int, msg: str):
    print(f"\n  [{n}] {msg}")

def print_ok(msg: str):
    print(f"      ✅  {msg}")

def print_warn(msg: str):
    print(f"      ⚠️   {msg}")

def print_err(msg: str):
    print(f"      ❌  {msg}")

# ── Step 1 — Install dependencies ────────────────────────────────────────────

def install_dependencies():
    print_step(1, "Installing Python dependencies...")
    try:
        subprocess.check_call(
            [sys.executable, "-m", "pip", "install", "-r", str(REQUIREMENTS), "-q"]
        )
        print_ok("mcp + elevenlabs installed")
    except subprocess.CalledProcessError:
        print_err("pip install failed — run manually: pip install -r requirements_mcp.txt")
        sys.exit(1)

# ── Step 2 — Write Claude Desktop config ─────────────────────────────────────

def configure_claude_desktop():
    print_step(2, "Configuring Claude Desktop...")

    cfg_path = claude_config_path()

    if not cfg_path.parent.exists():
        print_warn(f"Claude Desktop config folder not found: {cfg_path.parent}")
        print_warn("Make sure Claude Desktop is installed, then re-run this script.")
        print_warn(f"Or add manually — see the config snippet below.")
        _print_manual_config()
        return

    # Load existing config or start fresh
    if cfg_path.exists():
        try:
            with open(cfg_path) as f:
                config = json.load(f)
        except json.JSONDecodeError:
            print_warn("Existing config was invalid JSON — starting fresh.")
            config = {}
    else:
        config = {}

    config.setdefault("mcpServers", {})

    # Add / update the TTS entry
    config["mcpServers"]["tts"] = {
        "command": sys.executable,
        "args": [str(SERVER_SCRIPT)],
    }

    cfg_path.parent.mkdir(parents=True, exist_ok=True)
    with open(cfg_path, "w") as f:
        json.dump(config, f, indent=2)

    print_ok(f"Config written: {cfg_path}")

def _print_manual_config():
    print("""
      If you need to add it manually, paste this into your Claude Desktop config:

      {
        "mcpServers": {
          "tts": {
            "command": "python",
            "args": ["PATH_TO/mcp_server.py"]
          }
        }
      }
    """.replace("PATH_TO", str(SERVER_SCRIPT.parent)))

# ── Step 3 — Done ─────────────────────────────────────────────────────────────

def print_done():
    print("""
  ──────────────────────────────────────────────────────
   Installation complete!
  ──────────────────────────────────────────────────────

   Next steps:

   1. Restart Claude Desktop (quit and reopen it)

   2. In Claude, type:
        "tts setup"

   3. When prompted, add your ElevenLabs API key:
        "set my ElevenLabs API key to sk-xxxx"
        (get it free at elevenlabs.io → Profile → API Keys)

   4. Start speaking:
        "Say hello world in Rachel's voice"
        "Generate rain ambience for 10 seconds"
        "Read this in a calm, soothing tone"
  ──────────────────────────────────────────────────────
    """)

# ── Main ─────────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    print("\n  Text-to-Speech MCP Installer")
    print("  " + "─" * 40)
    install_dependencies()
    configure_claude_desktop()
    print_done()
