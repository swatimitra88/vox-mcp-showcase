#!/usr/bin/env python3
"""
Text-to-Speech MCP — one-click installer.

Run this once:
    python3 install.py
    # or: python install.py

What it does:
    1. Creates a local virtual environment for vox-mcp
    2. Installs Python dependencies into that environment
    3. Finds your Claude Desktop config file automatically
    4. Adds the TTS MCP server to it
    5. Optionally saves your ElevenLabs API key
    6. Tells you to restart Claude Desktop

After that, open Claude Desktop and say:
    "show my TTS setup"          ← see your status
    "set my ElevenLabs API key to sk-xxxx"
"""
import getpass
import json
import os
import platform
import subprocess
import sys
from pathlib import Path

# ── Paths ────────────────────────────────────────────────────────────────────

SCRIPT_DIR   = Path(__file__).parent.resolve()
SERVER_SCRIPT = SCRIPT_DIR / "mcp_server.py"
REQUIREMENTS  = SCRIPT_DIR / "requirements.txt"
SERVER_CONFIG = SCRIPT_DIR / "config.json"
VENV_DIR      = SCRIPT_DIR / ".venv"

if platform.system() == "Windows":
    VENV_PYTHON = VENV_DIR / "Scripts" / "python.exe"
else:
    VENV_PYTHON = VENV_DIR / "bin" / "python"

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


def load_server_config() -> dict:
    if not SERVER_CONFIG.exists():
        return {}
    with open(SERVER_CONFIG) as f:
        return json.load(f)


def save_server_config(cfg: dict) -> None:
    with open(SERVER_CONFIG, "w") as f:
        json.dump(cfg, f, indent=2)
        f.write("\n")

# ── Step 1 — Create venv + install dependencies ──────────────────────────────

def install_dependencies():
    print_step(1, "Creating a local virtual environment...")
    try:
        subprocess.check_call([sys.executable, "-m", "venv", str(VENV_DIR)])
        print_ok(f"Virtual environment ready: {VENV_DIR}")
    except subprocess.CalledProcessError:
        print_err("Could not create .venv. Make sure Python 3.10+ is available.")
        sys.exit(1)

    print_step(2, "Installing Python dependencies...")
    try:
        subprocess.check_call(
            [str(VENV_PYTHON), "-m", "pip", "install", "-r", str(REQUIREMENTS)]
        )
        print_ok("mcp + elevenlabs installed into .venv")
    except subprocess.CalledProcessError:
        print_err("pip install failed — run manually: pip install -r requirements.txt")
        sys.exit(1)

# ── Step 2 — Write Claude Desktop config ─────────────────────────────────────

def configure_claude_desktop():
    print_step(3, "Configuring Claude Desktop...")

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
        "command": str(VENV_PYTHON),
        "args": [str(SERVER_SCRIPT)],
    }

    cfg_path.parent.mkdir(parents=True, exist_ok=True)
    with open(cfg_path, "w") as f:
        json.dump(config, f, indent=2)

    print_ok(f"Config written: {cfg_path}")

def _print_manual_config():
    print("""
      If you need to add it manually, paste this into your Claude Desktop config:

      {{
        "mcpServers": {{
          "tts": {{
            "command": "{venv_python}",
            "args": ["{server_script}"]
          }}
        }}
      }}
    """.format(venv_python=VENV_PYTHON, server_script=SERVER_SCRIPT))


def validate_api_key(api_key: str) -> tuple[bool, str]:
    """
    Validate an ElevenLabs API key using the venv Python/runtime.

    Returns:
        (ok, message)
    """
    validate_code = """
from elevenlabs.client import ElevenLabs
client = ElevenLabs(api_key=%r)
resp = client.voices.get_all()
voices = getattr(resp, "voices", []) or []
print(len(voices))
""" % api_key

    try:
        result = subprocess.run(
            [str(VENV_PYTHON), "-c", validate_code],
            capture_output=True,
            text=True,
            check=True,
        )
        voice_count = result.stdout.strip() or "0"
        return True, f"Key verified. Found {voice_count} voice(s) in your ElevenLabs account."
    except subprocess.CalledProcessError as e:
        detail = (e.stderr or e.stdout or "").strip() or "Unknown validation error"
        return False, detail


def maybe_configure_api_key() -> bool:
    """
    Optionally collect and save the user's ElevenLabs API key during install.

    Returns:
        bool: True if a validated key was saved, False otherwise.
    """
    print_step(4, "Optional: save your ElevenLabs API key now")
    print("      Press Enter to skip and set it later — just say this in Claude:")
    print('      "set my ElevenLabs API key to sk-xxxx"')

    api_key = getpass.getpass("      ElevenLabs API key: ").strip()
    if not api_key:
        print_warn("Skipped API key setup for now.")
        return False

    if api_key == "YOUR_ELEVENLABS_API_KEY":
        print_warn("Placeholder key detected — not saving it.")
        return False

    ok, message = validate_api_key(api_key)
    if not ok:
        print_warn("API key validation failed — not saving it.")
        print_warn(message)
        print('      You can still set it later — say in Claude: "set my ElevenLabs API key to sk-xxxx"')
        return False

    local_path = SCRIPT_DIR / "config.local.json"  # git-ignored, so the key is never committed
    local = json.loads(local_path.read_text()) if local_path.exists() else {}
    local["api_key"] = api_key
    local_path.write_text(json.dumps(local, indent=2) + "\n")
    print_ok(message)
    return True

# ── Step 3 — Done ─────────────────────────────────────────────────────────────

def print_done(api_key_saved: bool):
    api_key_msg = (
        "   3. Your ElevenLabs API key was saved during install.\n"
        '      To update it anytime, say in Claude:\n'
        '        "set my ElevenLabs API key to sk-xxxx"\n'
        if api_key_saved else
        '   3. Add your ElevenLabs API key — say this in Claude:\n'
        '        "set my ElevenLabs API key to sk-xxxx"\n'
        "      (get it free at elevenlabs.io → Profile → API Keys)\n"
    )

    print(f"""
  ──────────────────────────────────────────────────────
   Installation complete!
  ──────────────────────────────────────────────────────

   Next steps:

   1. Restart Claude Desktop (quit and reopen it)

   2. In Claude, type:
        "show my TTS setup"

{api_key_msg}

   4. Start speaking:
        "Say hello world in Rachel's voice"
        "Generate rain ambience for 10 seconds"
        "Preview how this text will be cleaned up before speaking"
        "Read this in a calm, soothing tone"
  ──────────────────────────────────────────────────────
    """)

# ── Main ─────────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    print("\n  Text-to-Speech MCP Installer")
    print("  " + "─" * 40)
    install_dependencies()
    configure_claude_desktop()
    api_key_saved = maybe_configure_api_key()
    print_done(api_key_saved)
