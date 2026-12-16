"""
Remotion video rendering for vox-mcp.

Renders run in the vox-remotion project (by default a vox-remotion folder next to this one) as background
jobs, because a render takes roughly 2-3x the narration length and would outlive any MCP call.

Tools: render_remotion, render_history, render_remotion_status, cancel_remotion_render.
Registered from mcp_server.py via register_remotion_tools(). This file is also the job runner:
    python remotion_tools.py --run-job <job_dir>
"""
import fcntl
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import time
import uuid
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime
from pathlib import Path

DEFAULT_REMOTION_DIR = str(Path(__file__).resolve().parent.parent / "vox-remotion")
# GUI-launched MCP hosts (Claude Desktop) don't inherit the shell PATH, so look in Homebrew too.
NODE_CANDIDATES = ["/opt/homebrew/bin/node", "/usr/local/bin/node"]
CLI_JS = "node_modules/@remotion/cli/remotion-cli.js"
JOBS_DIRNAME = "remotion_jobs"

AUDIO_EXTS = {".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac"}
WEB_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif", ".bmp", ".svg"}
CONVERT_IMAGE_EXTS = {".heic", ".heif", ".tif", ".tiff"}
ORIENTATIONS = ("landscape", "portrait", "square")
RENDER_TIMEOUT_SEC = 4 * 3600
ACTIVE_STATES = ("preparing", "starting", "running")
PROGRESS_RE = re.compile(r"\b(Rendered|Encoded)\s+(\d+)/(\d+)")


# ── helpers ──────────────────────────────────────────────────────────────────

def _find_node() -> str | None:
    found = shutil.which("node")
    if found:
        return found
    return next((c for c in NODE_CANDIDATES if Path(c).exists()), None)


def _write_json_atomic(path: Path, data: dict) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, indent=2))
    tmp.replace(path)


def _read_json(path: Path) -> dict:
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return {}


def _update_status(job_dir: Path, **fields) -> dict:
    status = _read_json(job_dir / "status.json")
    status.update(fields)
    _write_json_atomic(job_dir / "status.json", status)
    return status


def _pid_alive(pid, must_contain: str = "") -> bool:
    """True if pid is a live process whose command line contains must_contain (guards against pid reuse)."""
    if not pid:
        return False
    try:
        pid = int(pid)
        # The server spawns the runner and never waits on it, so a dead runner lingers as a zombie
        # that os.kill(pid, 0) still reports alive. Reap it first when it's our child.
        try:
            if os.waitpid(pid, os.WNOHANG)[0] == pid:
                return False
        except ChildProcessError:
            pass
        os.kill(pid, 0)
    except (OSError, ValueError):
        return False
    if not must_contain:
        return True
    try:
        cmd = subprocess.run(["ps", "-o", "command=", "-p", str(pid)], capture_output=True, text=True, timeout=10).stdout
    except subprocess.SubprocessError:
        return True
    return must_contain in cmd


def _fmt_secs(secs: float) -> str:
    secs = int(max(0, secs))
    return f"{secs // 60}m {secs % 60:02d}s" if secs >= 60 else f"{secs}s"


def _audio_duration_sec(path: Path) -> float | None:
    ffprobe = shutil.which("ffprobe") or next(
        (c for c in ["/opt/homebrew/bin/ffprobe", "/usr/local/bin/ffprobe"] if Path(c).exists()), None
    )
    if not ffprobe:
        return None
    try:
        out = subprocess.run(
            [ffprobe, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
            capture_output=True, text=True, timeout=30,
        )
        return float(out.stdout.strip())
    except (subprocess.SubprocessError, ValueError):
        return None


def _history_seconds(manifest: dict, public: Path) -> float:
    """Video length the History composition will resolve to (mirrors src/history/metadata.ts)."""
    probed: dict[str, float] = {}
    opt = lambda d, k, default: default if d.get(k) is None else d[k]
    pad = opt(manifest, "segmentPadSeconds", 0.35)
    total = 0.0
    for p in manifest["parts"]:
        total += opt(p, "introDurationInSeconds", 3.2)
        for s in p["segments"]:
            if s.get("durationInSeconds") is not None:
                total += s["durationInSeconds"]
                continue
            if not s.get("audio"):
                continue
            if s["audio"] not in probed:
                probed[s["audio"]] = _audio_duration_sec(public / s["audio"]) or 0.0
            start = s.get("audioStartSec") or 0.0
            end = s.get("audioEndSec") if s.get("audioEndSec") is not None else probed[s["audio"]]
            total += max(0.1, end - start) + opt(s, "padSeconds", pad)
    if manifest.get("outro"):
        total += opt(manifest, "outroDurationInSeconds", 3)
    return total


def _copy_image(src: Path, public: Path, index: int) -> str:
    ext = src.suffix.lower()
    if ext in CONVERT_IMAGE_EXTS:
        name = f"img_{index:03d}.jpg"
        result = subprocess.run(
            ["sips", "-s", "format", "jpeg", str(src), "--out", str(public / name)],
            capture_output=True, text=True, timeout=120,
        )
        if result.returncode != 0 or not (public / name).exists():
            raise RuntimeError(f"Could not convert {src.name} to JPEG: {result.stderr.strip()}")
        return name
    name = f"img_{index:03d}{'.jpg' if ext == '.jpeg' else ext}"
    shutil.copy2(src, public / name)
    return name


def _natural_key(p: Path) -> list:
    return [int(t) if t.isdigit() else t.lower() for t in re.split(r"(\d+)", p.name)]


def _collect_images(images, images_folder) -> list[Path]:
    paths: list[Path] = []
    if images_folder:
        folder = Path(images_folder).expanduser()
        if not folder.is_dir():
            raise ValueError(f"images_folder not found: {folder}")
        # Skip dotfiles: macOS writes '._name.jpg' AppleDouble sidecars on exFAT/FAT/SMB volumes.
        paths += sorted(
            (p for p in folder.iterdir()
             if p.is_file() and not p.name.startswith(".") and p.suffix.lower() in WEB_IMAGE_EXTS | CONVERT_IMAGE_EXTS),
            key=_natural_key,
        )
    for item in images or []:
        p = Path(item).expanduser()
        if not p.is_file():
            raise ValueError(f"Image not found: {p}")
        if p.suffix.lower() not in WEB_IMAGE_EXTS | CONVERT_IMAGE_EXTS:
            raise ValueError(f"Unsupported image type: {p.name}")
        paths.append(p)
    return paths


def _resolve_output(output_path, out_dir: Path, default_name: str) -> Path:
    if not output_path:
        return out_dir / default_name
    out = Path(output_path).expanduser()
    if not out.is_absolute():
        out = out_dir / out
    if out.is_dir() or str(output_path).endswith(("/", os.sep)):
        return out / default_name
    if out.suffix.lower() != ".mp4":
        out = out.with_name(out.name + ".mp4")
    return out


def _clean_transcript(data: dict) -> dict:
    """Drop untimed words: @remotion/elevenlabs rejects words without numeric start/end."""
    if isinstance(data.get("words"), list):
        data["words"] = [
            w for w in data["words"]
            if isinstance(w, dict) and isinstance(w.get("start"), (int, float)) and isinstance(w.get("end"), (int, float))
        ]
        return data
    if isinstance(data.get("segments"), list):
        return data
    raise ValueError("Transcript must be ElevenLabs Speech-to-Text JSON (with 'words') or a segmented export (with 'segments').")


def _transcribe_words(get_el_client, audio: Path) -> dict:
    client = get_el_client()
    with open(audio, "rb") as f:
        result = client.speech_to_text.convert(
            file=f, model_id="scribe_v1", timestamps_granularity="word", tag_audio_events=False,
        )
    data = result.model_dump() if hasattr(result, "model_dump") else dict(result)
    data.setdefault("transcription_id", "")
    return _clean_transcript(data)


def _progress(job_dir: Path) -> tuple[str, int, int] | None:
    try:
        text = (job_dir / "render.log").read_text(errors="replace")[-20000:]
    except OSError:
        return None
    matches = PROGRESS_RE.findall(text)
    if not matches:
        return None
    phase, done, total = matches[-1]
    return phase, int(done), int(total)


def _error_summary(job_dir: Path, max_lines: int = 6) -> str:
    try:
        lines = (job_dir / "render.log").read_text(errors="replace").splitlines()
    except OSError:
        return ""
    # Skip stack frames, progress, code-frame excerpts (" 12 │ ...") and Remotion's harmless page-close noise.
    lines = [
        l.strip() for l in lines
        if l.strip() and not l.strip().startswith("at ") and not PROGRESS_RE.search(l)
        and "│" not in l and "Was not able to close puppeteer page" not in l
    ]
    errors = [l for l in lines if re.search(r"error|invalid|failed|not found", l, re.I)]
    return "\n".join((errors or lines)[-max_lines:])


# ── background job runner (separate process) ─────────────────────────────────

def _run_job(job_dir: Path) -> None:
    job = _read_json(job_dir / "job.json")
    cancelled = {"flag": False}

    def _on_term(signum, frame):
        cancelled["flag"] = True

    # The cancel tool signals this runner; stay alive to stop the render cleanly and record the outcome.
    signal.signal(signal.SIGTERM, _on_term)

    started = time.time()
    _update_status(job_dir, state="running", runner_pid=os.getpid(), started_at=started)
    with open(job_dir / "render.log", "w") as log:
        try:
            proc = subprocess.Popen(
                job["cmd"], cwd=job["cwd"], env={**os.environ, "PATH": job["path_env"]},
                stdout=log, stderr=subprocess.STDOUT,
            )
        except OSError as e:
            shutil.rmtree(job_dir / "public", ignore_errors=True)
            _update_status(job_dir, state="failed", error=f"Could not start render: {e}", finished_at=time.time())
            return
        _update_status(job_dir, render_pid=proc.pid)
        # Remotion only cleans up (closes its detached Chrome) on SIGINT; SIGTERM leaves it rendering.
        stop_sent_at = None
        timed_out = False
        while True:
            try:
                rc = proc.wait(timeout=1)
                break
            except subprocess.TimeoutExpired:
                if stop_sent_at is None and (cancelled["flag"] or time.time() - started > RENDER_TIMEOUT_SEC):
                    timed_out = not cancelled["flag"]
                    proc.send_signal(signal.SIGINT)
                    stop_sent_at = time.time()
                elif stop_sent_at is not None and time.time() - stop_sent_at > 20:
                    proc.kill()

    # Remotion writes to a temp file in the job dir; only a finished render replaces the real output path,
    # so cancelling never deletes an earlier video that already lives there.
    rendered = Path(job["render_to"])
    output = Path(job["output"])
    finished = time.time()
    shutil.rmtree(job_dir / "public", ignore_errors=True)
    if cancelled["flag"] or timed_out:
        rendered.unlink(missing_ok=True)
        if timed_out:
            _update_status(job_dir, state="failed", error="Render exceeded the 4 hour limit.", finished_at=finished)
        else:
            _update_status(job_dir, state="cancelled", finished_at=finished)
    elif rc == 0 and rendered.exists():
        try:
            shutil.move(str(rendered), str(output))
        except OSError as e:
            _update_status(job_dir, state="failed", error=f"Rendered, but could not save to {output}: {e}. "
                           f"The video is at {rendered}", finished_at=finished)
            return
        _update_status(job_dir, state="succeeded", finished_at=finished, size_mb=round(output.stat().st_size / 1e6, 1))
        if job.get("open_after") and sys.platform == "darwin":
            subprocess.Popen(["open", str(output)])
    else:
        rendered.unlink(missing_ok=True)
        _update_status(job_dir, state="failed", exit_code=rc, error=_error_summary(job_dir), finished_at=finished)


# ── MCP tools ────────────────────────────────────────────────────────────────

def register_remotion_tools(mcp, *, load_config, get_output_dir, get_el_client,
                            resolve_voice=None, resolve_settings=None) -> None:

    def jobs_root() -> Path:
        root = get_output_dir() / JOBS_DIRNAME
        root.mkdir(parents=True, exist_ok=True)
        return root

    def refresh(job_dir: Path) -> dict:
        status = _read_json(job_dir / "status.json")
        if status.get("state") == "preparing":
            # The server process itself is copying assets / transcribing for this job.
            if _pid_alive(status.get("prep_pid")):
                return status
            shutil.rmtree(job_dir / "public", ignore_errors=True)
            return _update_status(job_dir, state="failed", error="Preparation was interrupted.", finished_at=time.time())
        if status.get("state") not in ("starting", "running"):
            return status
        if _pid_alive(status.get("runner_pid"), must_contain="--run-job"):
            return status
        if time.time() - status.get("created_at", 0) <= 30:
            return status
        # The runner may have written its final state between our read and the pid check.
        status = _read_json(job_dir / "status.json")
        if status.get("state") not in ("starting", "running"):
            return status
        # Runner died without finishing (force-killed, crashed): stop an orphaned Remotion render too.
        if _pid_alive(status.get("render_pid"), must_contain="remotion-cli"):
            try:
                os.kill(int(status["render_pid"]), signal.SIGINT)
            except OSError:
                pass
        shutil.rmtree(job_dir / "public", ignore_errors=True)
        return _update_status(
            job_dir, state="failed",
            error=_error_summary(job_dir) or "Render process exited unexpectedly.", finished_at=time.time(),
        )

    def active_job() -> Path | None:
        for d in sorted(jobs_root().iterdir(), reverse=True):
            if d.is_dir() and refresh(d).get("state") in ACTIVE_STATES:
                return d
        return None

    def describe(job_dir: Path) -> str:
        s = refresh(job_dir)
        job = _read_json(job_dir / "job.json")
        state = s.get("state", "unknown")
        lines = [f"Job {job_dir.name}: {state.upper()}", f"  Output: {job.get('output', '?')}"]
        now = time.time()
        if state == "preparing":
            lines.append("  Preparing assets (narrating, copying images, transcribing)…")
        elif state in ("starting", "running"):
            elapsed = now - s.get("started_at", s.get("created_at", now))
            prog = _progress(job_dir)
            if prog:
                phase, done, total = prog
                pct = done / total * 100 if total else 0
                lines.append(f"  Progress: {phase} {done}/{total} frames ({pct:.0f}%), elapsed {_fmt_secs(elapsed)}")
                if done > 0 and phase == "Rendered":
                    lines.append(f"  Estimated time left: ~{_fmt_secs(elapsed / done * (total - done))}")
            else:
                lines.append(f"  Preparing (bundling, reading audio)… elapsed {_fmt_secs(elapsed)}")
        elif state == "succeeded":
            took = s.get("finished_at", now) - s.get("started_at", now)
            lines.append(f"  Done in {_fmt_secs(took)} · {s.get('size_mb', '?')} MB")
        elif state == "failed":
            lines.append(f"  Error:\n    " + (s.get("error") or "unknown").replace("\n", "\n    "))
            lines.append(f"  Full log: {job_dir / 'render.log'}")
        return "\n".join(lines)

    def check_setup() -> tuple[Path | None, str | None, str | None]:
        remotion_dir = Path(load_config().get("remotion_dir", DEFAULT_REMOTION_DIR)).expanduser()
        if not (remotion_dir / "package.json").is_file():
            return None, None, (f"vox-remotion project not found at {remotion_dir}.\n"
                                f"Clone it: git clone <vox-remotion-repo-url> {remotion_dir}\n"
                                "or set \"remotion_dir\" in config.json.")
        if not (remotion_dir / CLI_JS).is_file():
            return None, None, f"Remotion is not installed in {remotion_dir}. Run: cd {remotion_dir} && npm install"
        node = _find_node()
        if not node:
            return None, None, "Node.js not found. Install it with: brew install node"
        return remotion_dir, node, None

    def prepare_output(output_path, stem: str) -> tuple[str | None, Path | None, str | None]:
        job_id = f"{datetime.now():%Y%m%d-%H%M%S}-{uuid.uuid4().hex[:4]}"
        out = _resolve_output(output_path, get_output_dir(), f"{stem}_{job_id}.mp4")
        try:
            out.parent.mkdir(parents=True, exist_ok=True)
        except OSError as e:
            return None, None, f"Cannot create the output folder {out.parent}: {e}"
        if not os.access(out.parent, os.W_OK):
            return None, None, f"Output folder is not writable: {out.parent}"
        return job_id, out, None

    def claim_job(job_id: str) -> tuple[Path | None, str | None]:
        # One render at a time, also across server instances (Claude Desktop and Claude Code share the
        # jobs folder): check and claim under a file lock, and mark the job active before slow preparation.
        job_dir = jobs_root() / job_id
        with open(jobs_root() / ".lock", "w") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            running = active_job()
            if running:
                return None, "A render is already running — wait for it or cancel it first.\n\n" + describe(running)
            (job_dir / "public").mkdir(parents=True)
            _update_status(job_dir, state="preparing", prep_pid=os.getpid(), created_at=time.time())
        return job_dir, None

    def launch_job(job_dir: Path, remotion_dir: Path, node: str, composition: str, props: dict, out: Path,
                   open_after: bool, info: dict) -> str | None:
        public = job_dir / "public"
        (job_dir / "props.json").write_text(json.dumps(props, indent=2))
        render_to = job_dir / "render.mp4"
        cmd = [
            node, str(remotion_dir / CLI_JS), "render", "src/index.ts", composition, str(render_to),
            f"--props={job_dir / 'props.json'}", f"--public-dir={public}",
        ]
        _write_json_atomic(job_dir / "job.json", {
            "cmd": cmd, "cwd": str(remotion_dir), "output": str(out), "render_to": str(render_to),
            "open_after": open_after, "path_env": str(Path(node).parent) + os.pathsep + os.environ.get("PATH", ""),
            "composition": composition, **info,
        })
        _update_status(job_dir, state="starting", created_at=time.time())
        # The runner records its own pid in status.json; writing it here too would race.
        try:
            subprocess.Popen(
                [sys.executable, str(Path(__file__).resolve()), "--run-job", str(job_dir)],
                cwd=str(remotion_dir), start_new_session=True,
                stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
        except OSError as e:
            shutil.rmtree(public, ignore_errors=True)
            _update_status(job_dir, state="failed", error=f"Could not start render job: {e}", finished_at=time.time())
            return f"Could not start render job: {e}"
        return None

    @mcp.tool()
    def render_remotion(
        audio_path: str,
        images: list[str] = None,
        images_folder: str = None,
        title: str = "",
        orientation: str = "landscape",
        transcript_path: str = None,
        auto_captions: bool = False,
        music_path: str = None,
        music_volume: float = 0.15,
        accent_color: str = "#F5B83D",
        show_waveform: bool = True,
        composition: str = "Narrated",
        output_path: str = None,
        open_after: bool = True,
    ) -> str:
        """
        Render a narrated video (MP4) with Remotion: narration + images + word-highlighted captions.

        Starts a BACKGROUND render and returns a job id immediately. A render takes roughly
        2-3x the narration length (12s ≈ 35s, 10 min ≈ 25 min). Check with
        render_remotion_status(job_id); the MP4 opens automatically when done (open_after).
        Free (runs locally), EXCEPT auto_captions=True, which calls ElevenLabs Speech-to-Text
        and uses STT credits. Only one render runs at a time.

        Video: Ken Burns slides with crossfades (images split evenly over the narration, or an
        animated gradient if none), optional title card, TikTok-style captions, voice waveform,
        optional looping background music. Length = narration + 0.6s, 30fps.

        Args:
            audio_path:      Narration file (mp3, wav, m4a, aac, ogg, flac), e.g. from speak().
            images:          Image file paths in display order (jpg/png/webp/gif/avif/bmp/svg;
                             HEIC/TIFF are converted to JPEG automatically).
            images_folder:   Folder of images, used in filename order (added before `images`).
            title:           Title shown for the first 2.5s. Empty for none.
            orientation:     'landscape' (1920x1080), 'portrait' (1080x1920, Shorts/Reels), 'square'.
            transcript_path: ElevenLabs STT JSON (with word timings) for captions. Reuse the
                             *.transcript.json saved by an earlier auto_captions render.
            auto_captions:   Transcribe the narration with ElevenLabs STT for captions (costs credits).
                             The transcript is saved next to the video for reuse.
            music_path:      Optional background music (looped), e.g. from generate_music().
            music_volume:    Music level 0-1 (default 0.15).
            accent_color:    Hex colour for highlighted words, title rule and waveform.
            show_waveform:   Show voice-reactive bars at the bottom.
            composition:     Remotion composition id in vox-remotion (default 'Narrated').
            output_path:     Where to save the MP4. Default: output folder/remotion_<audio>_<job>.mp4
            open_after:      Open the MP4 when the render finishes.

        Examples:
            render_remotion("~/Downloads/tts_output/intro.mp3", images_folder="~/Downloads/tts_output/ep5_imgs",
                            title="Episode 5", auto_captions=True)
            render_remotion("/path/narration.mp3", images=["/path/a.png", "/path/b.png"],
                            orientation="portrait", transcript_path="/path/narration.transcript.json")
        """
        # Validate inputs before doing any work.
        audio = Path(audio_path).expanduser()
        if not audio.is_file():
            return f"Audio file not found: {audio}"
        if audio.suffix.lower() not in AUDIO_EXTS:
            return f"Unsupported audio type '{audio.suffix}'. Use one of: {', '.join(sorted(AUDIO_EXTS))}"
        if orientation not in ORIENTATIONS:
            return f"orientation must be one of: {', '.join(ORIENTATIONS)}"
        if not re.fullmatch(r"#[0-9a-fA-F]{6}", accent_color or ""):
            return "accent_color must be a hex colour like #F5B83D"
        if not 0 <= music_volume <= 1:
            return "music_volume must be between 0 and 1"
        # No leading dash: the id is a CLI argument and "-x"/"--flag" would be parsed as an option.
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9-]*", composition or ""):
            return "composition must be a Remotion composition id (letters, digits, dashes; not starting with a dash)"
        if transcript_path and auto_captions:
            return "Use either transcript_path or auto_captions, not both."
        music = Path(music_path).expanduser() if music_path else None
        if music and (not music.is_file() or music.suffix.lower() not in AUDIO_EXTS):
            return f"Music file not found or unsupported: {music}"
        transcript_src = Path(transcript_path).expanduser() if transcript_path else None
        if transcript_src and not transcript_src.is_file():
            return f"Transcript not found: {transcript_src}"
        try:
            image_paths = _collect_images(images, images_folder)
        except ValueError as e:
            return str(e)

        remotion_dir, node, problem = check_setup()
        if problem:
            return problem
        # Output path is checked up front, before copying assets or paying for STT.
        job_id, out, problem = prepare_output(output_path, f"remotion_{audio.stem}")
        if problem:
            return problem
        job_dir, problem = claim_job(job_id)
        if problem:
            return problem

        # Prepare the job folder: assets get safe names inside a per-job public dir.
        public = job_dir / "public"
        notes = []
        try:
            audio_name = f"narration{audio.suffix.lower()}"
            shutil.copy2(audio, public / audio_name)
            image_names = [_copy_image(p, public, i + 1) for i, p in enumerate(image_paths)]
            props = {
                "audioFile": audio_name,
                "images": image_names,
                "title": title or "",
                "orientation": orientation,
                "musicVolume": music_volume,
                "accentColor": accent_color,
                "showWaveform": show_waveform,
            }
            if music:
                props["musicFile"] = f"music{music.suffix.lower()}"
                shutil.copy2(music, public / props["musicFile"])
            transcript = None
            if transcript_src:
                transcript = _clean_transcript(json.loads(transcript_src.read_text()))
            elif auto_captions:
                transcript = _transcribe_words(get_el_client, audio)
                saved = out.parent / f"{audio.stem}.transcript.json"
                saved.write_text(json.dumps(transcript, indent=1))
                notes.append(f"Transcript saved for reuse (pass as transcript_path): {saved}")
            if transcript is not None:
                (public / "transcript.json").write_text(json.dumps(transcript))
                props["transcriptFile"] = "transcript.json"
        except Exception as e:
            shutil.rmtree(job_dir, ignore_errors=True)
            return f"Could not prepare render job: {e}" + "".join(f"\n{n}" for n in notes)

        problem = launch_job(job_dir, remotion_dir, node, composition, props, out, open_after,
                             {"audio": str(audio), "images": len(image_names)})
        if problem:
            return problem

        duration = _audio_duration_sec(audio)
        lines = [
            f"🎬 Render started — job {job_id}",
            f"  Composition: {composition} · {orientation} · {len(image_names)} image(s)"
            + (" · captions" if transcript is not None else " · no captions")
            + (" · music" if music else ""),
            f"  Output: {out}",
        ]
        if duration:
            lines.append(f"  Narration {_fmt_secs(duration)} → expect roughly {_fmt_secs(duration * 2)}–{_fmt_secs(duration * 3 + 20)} to render.")
        lines += notes
        lines.append(f"Check progress: render_remotion_status('{job_id}')")
        return "\n".join(lines)

    @mcp.tool()
    def render_history(
        project_path: str,
        dry_run: bool = False,
        output_path: str = None,
        open_after: bool = True,
    ) -> str:
        """
        Render a history-documentary video from a project file, as a BACKGROUND job.

        Text segments are narrated with ElevenLabs TTS *with timestamps* (word-perfect captions, no STT)
        and COST ElevenLabs credits per character; narration is cached, so re-rendering or tweaking
        images/styles never pays twice. Run with dry_run=True first: it validates everything and reports
        how many characters would be billed, without spending or rendering. Segments with your own
        'audio' file are free. Check progress with render_remotion_status(job_id).

        Video: chapter cards (epic / chapter / minimal), Ken Burns images with crossfades, archival grade
        (sepia, grain, dim), 10 caption styles, name labels, music ducked under narration, sound effects,
        an end card with a subscribe button. One render at a time.

        Project file (JSON; paths absolute, ~/..., or relative to the project file):
          {
            "title": "The Fall of Rome", "format": "landscape" | "portrait" | "square",
            "voice": "Rachel", "model": "multilingual" | "v3" | "turbo" | "flash",
            "preset": "balanced", "mood": null, "voiceSettings": {"stability": 0.5, ...},
            "theme": {"accent": "#d4a24e", "captionColor": "#f3ede2", "imageDim": 0.38, "sepia": 0.25, "grain": 0.16, "vignette": 1, "tone": 1},
            "captionSet": "documentary" | "dramatic" | "kinetic" | "playful" | "elegant" | "showcase" | [styles],
            "music": "music.mp3", "musicVolume": 0.12,
            "sfx": [{"src": "wind.mp3", "atSec": 4, "durationInSeconds": 10, "volume": 0.2, "loop": true, "duck": true}],
            "outro": {"title": "To be continued…", "subtitle": "Part II tomorrow", "button": "SUBSCRIBE"},
            "parts": [{
              "title": "The Golden Age", "introStyle": "epic" | "chapter" | "minimal", "introDurationInSeconds": 3.2,
              "segments": [
                {"text": "Narration for this scene. [whispers] v3 tags work.", "image": "forum.jpg",
                 "captionStyle": "karaoke", "motion": "zoomIn", "nameLabel": "Julius Caesar"},
                {"audio": "my_take.mp3", "transcript": "my_take.transcript.json", "image": "map.png"}
              ]
            }]
          }
        Caption styles: karaoke, popWord, typewriter, cinematic, slideUp, highlightBox, blurReveal, stamp,
        lowerThird, oneWord, none. Motions: zoomIn, zoomOut, panLeft, panRight, driftUp, driftDown, hold.
        Optional: chapterLabel, showChapterNumbers, transitionSfx (null = silent), crossfadeSeconds,
        segmentPadSeconds, padSeconds per segment, duckMusic, accent per part, shots, videoTracks.
        Silent segment: {"durationInSeconds": 5, "image": "x.jpg", "overlays": [...]} (no text/audio).

        Maps and documentary overlays go in a segment's "maps" / "overlays" lists, timed against it:
        "atText": "a phrase" starts the cue when that phrase is spoken (checked before any credits are
        spent), "offsetSec": -0.3 leads it in; or "atSec" (seconds into the segment, default 0). It ends
        at "untilText" (the first time that phrase is spoken from the cue's start on), after
        "durationInSeconds" (may run on into the next segment), or at the segment's end. A cue must start
        inside its segment; that and phrase timing are checked up front wherever the segment's length is
        known (durationInSeconds, silent segments, your own audio, cached narration); everything is
        checked again right after narration, before rendering (the dry run lists what has to wait). Top-level
        "maps"/"overlays" use absolute "atSec" + "durationInSeconds" instead and must start before the
        video ends.
          Map: {"camera": {"from": {"lon": 19, "lat": 37, "span": 30}, "to": {...}}, "entry": "circleReveal",
                "routes": [{"id": "r", "points": [[12.3, 41.7], [29.9, 31.2]], "drawFromSec": 0.3,
                            "drawToSec": 2.5, "traveller": {"icon": "ship"}}],
                "pins": [{"lon": 29.9, "lat": 31.2, "label": "Alexandria", "routeId": "r"}],
                "labels": [{"lon": 19, "lat": 34, "text": "MEDITERRANEAN SEA", "kind": "sea"}],
                "callouts", "portraits", "titles", "timeline": {"from": -100, "to": 50, "ticks": [...]}}
            span = degrees of longitude across the frame. Without "basemap" it uses the bundled Natural
            Earth relief (Europe, Africa, Middle East, western Asia: lon -30..90, lat -45..48); elsewhere
            give "basemap": {"src": "x.jpg", "bounds": {"lonMin", "lonMax", "latMin", "latMax"}} (equirectangular).
            Travellers: ship, camel, bactrian, or any emoji.
          Overlay "type": date {text, note, style panel|stamp} · stat {from, to, format int|percent|money_b,
            label, position center|lowerLeft|upperRight} · portrait {image, name, dates, side} · quote {lines,
            attribution, kind quote|title|stat|name|receipt|corner} · document {src, highlights:[{x,y,w,h}]} ·
            rate {kicker, rate, line} · tree {title, nodes:[{id, name, dates, image|initials, row, col,
            queenOf}], edges:[{from, to, label, dashed}], callout} · board {title, squares:[{name, note,
            image|initials, blank, emphasis}]} · thenNow {then, now: {image, caption, label, shape coin|ledger,
            hero, rows}} · verse {lines: Devanagari padas, transliteration: IAST lines, translation, source,
            lang sa|hi|mr, reveal lines|words|fade, lineEverySec, follow (segment cues: light each word as
            the narration speaks it), emphasis: [words], layout center|lower, dim, ornament, accent}.
            Full-screen ones (tree, board, thenNow, rate, document, verse, quote except corner, and stat
            unless position upperRight) hide the captions. A verse owns the frame: other overlays fade out
            while it is up.

        Args:
            project_path: Path to the project JSON file.
            dry_run:      Validate and report the credit cost without generating or rendering.
            output_path:  Where to save the MP4. Default: output folder/history_<title>_<job>.mp4
            open_after:   Open the MP4 when the render finishes.
        """
        import history_project as hp

        try:
            project, base = hp.load_project(project_path)
        except hp.ProjectError as e:
            return str(e)
        cfg = load_config()
        cache_dir = get_output_dir() / "history_tts_cache"

        def tts_lines():
            """(requested voice, voice name, voice id, model id, settings, {cache key: (text, slots)})."""
            requested = project.get("voice") or cfg.get("default_voice", "Rachel")
            name, vid = resolve_voice(requested)
            mid = hp.model_id_for(project.get("model"))
            vs = hp.voice_settings_for(mid, resolve_settings(
                project.get("preset") or cfg.get("default_preset", "balanced"), project.get("mood"),
                project.get("voiceSettings") or {}))
            # Identical lines are narrated (and billed) once, then shared by every segment that uses them.
            keyed: dict[str, tuple[str, list]] = {}
            for pi, si, text in hp.text_segments(project):
                keyed.setdefault(hp.cache_key(text, vid, mid, vs), (text, []))[1].append((pi, si))
            return requested, name, vid, mid, vs, keyed

        def cached_slots(keyed: dict) -> dict:
            """{(part, segment): cached entry} for every TTS line whose narration is cached."""
            out = {}
            for key, (_, slots) in keyed.items():
                entry = hp.cached_entry(cache_dir, key)
                if entry is not None:
                    out.update({slot: entry for slot in slots})
            return out

        # Cached lines render with their cached words and length, so the cues are checked against those
        # from the first pass on (a malformed project has no usable cache info; validation says why).
        try:
            cached_tts = cached_slots(tts_lines()[-1]) if resolve_voice and resolve_settings else {}
        except Exception:
            cached_tts = {}
        notes: list[str] = []  # cue timings only checkable once narrated
        errors = hp.validate_project(project, base, cached_tts, notes)
        if errors:
            more = f"\n  … and {len(errors) - 40} more" if len(errors) > 40 else ""
            return "Project has problems (nothing was spent):\n" + "\n".join(f"  • {e}" for e in errors[:40]) + more
        remotion_dir, node, problem = check_setup()
        if problem:
            return problem
        if not (remotion_dir / "src" / "history").is_dir():
            return f"This vox-remotion checkout has no History composition. Update it: git -C {remotion_dir} pull"
        if resolve_voice is None or resolve_settings is None:
            return "render_history needs the server's voice helpers; update mcp_server.py's register call."

        requested_voice, voice_name, voice_id, model_id, settings, by_key = tts_lines()
        # resolve_voice falls back to treating an unknown name as a raw voice id; catch typos before spending.
        if voice_id == requested_voice and not re.fullmatch(r"[A-Za-z0-9]{20}", voice_id):
            known = ", ".join(sorted((cfg.get("voices") or {}).keys())) or "none saved"
            return f"Unknown voice '{requested_voice}'. Saved voices: {known}. Use one of these or an ElevenLabs voice id."
        uncached = {k: v for k, v in by_key.items() if v[1][0] not in cached_tts}
        chars = sum(len(text) for text, _ in uncached.values())
        n_text = sum(len(slots) for _, slots in by_key.values())

        # Check the finished manifest against the composition's own schema before any credits are spent.
        placeholder = {slot: (Path("narration.mp3"), []) for _, slots in by_key.values() for slot in slots}
        try:
            draft = hp.build_manifest(project, base, Path("."), placeholder, None, dry=True,
                                       default_basemap_dir=remotion_dir / "public" / "history" / "maps")
        except (hp.ProjectError, ValueError, KeyError, TypeError, OSError, RuntimeError) as e:
            return f"Project has problems (nothing was spent):\n  • {e}"
        issues = hp.schema_issues(remotion_dir, draft)
        if issues:
            return "Project has problems (nothing was spent):\n" + "\n".join(f"  • {i}" for i in issues[:40])

        n_segments = sum(len(p["segments"]) for p in project["parts"])
        title = project.get("title") or Path(project_path).stem
        repeats = n_text - len(by_key)
        summary = [
            f"  Project: {title} · {len(project['parts'])} part(s), {n_segments} segment(s) · {project.get('format', 'landscape')}",
            f"  Narration: {n_text} text segment(s){f' ({repeats} repeated)' if repeats else ''}, voice {voice_name} ({model_id}): "
            f"{len(by_key) - len(uncached)} cached, {len(uncached)} to generate = {chars:,} characters of ElevenLabs credit",
        ]
        if dry_run:
            if notes:
                summary.append("  Notes (not errors; some can only be checked once narrated):")
                summary += [f"    • {n}" for n in notes[:20]]
            return "✅ Dry run: project is valid. Nothing was generated or rendered.\n" + "\n".join(summary)

        slug = re.sub(r"[^A-Za-z0-9]+", "_", str(title)).strip("_")[:40] or "video"
        job_id, out, problem = prepare_output(output_path, f"history_{slug}")
        if problem:
            return problem
        job_dir, problem = claim_job(job_id)
        if problem:
            return problem
        narration = {}
        try:
            if by_key:
                # A few parallel requests keep long scripts quick; each finished line is cached even if another fails.
                with ThreadPoolExecutor(max_workers=3) as pool:
                    futures = {pool.submit(hp.narrate, get_el_client, text, voice_id, model_id, settings, cache_dir): slots
                               for text, slots in by_key.values()}
                    for fut in as_completed(futures):
                        mp3, words, _ = fut.result()
                        for slot in futures[fut]:
                            narration[slot] = (mp3, words)
            # Every line's words and length exist now: check the whole timeline again before rendering
            # (cues on lines that weren't narrated, and everything after them, couldn't be placed before),
            # with audio lengths measured the way the composition measures them, so near-end cues are decided.
            late_notes: list[str] = []
            errors = []
            if by_key or hp.local_audio_files(project, base):
                cached_now = cached_slots(by_key) if by_key else {}
                measured = hp.composition_audio_seconds(
                    remotion_dir, [Path(e[0]) for e in cached_now.values()] + hp.local_audio_files(project, base))
                errors = hp.validate_project(project, base, cached_now, late_notes, measured)
            if errors:
                shutil.rmtree(job_dir, ignore_errors=True)
                return ("The narration is generated and cached (running again won't pay for it), but some "
                        "cues don't fit its timing, so nothing was rendered:\n"
                        + "\n".join(f"  • {e}" for e in errors[:40]))
            manifest = hp.build_manifest(project, base, job_dir / "public", narration,
                                         remotion_dir / "public" / "history" / "ding.mp3",
                                         default_basemap_dir=remotion_dir / "public" / "history" / "maps")
        except Exception as e:
            shutil.rmtree(job_dir, ignore_errors=True)
            return (f"Could not prepare the History video: {e}\n"
                    "Narration that was already generated is cached, so running again won't pay for it twice.")

        problem = launch_job(job_dir, remotion_dir, node, "History", {"manifest": manifest}, out, open_after,
                             {"project": str(Path(project_path).expanduser()), "segments": n_segments})
        if problem:
            return problem

        seconds = _history_seconds(manifest, job_dir / "public")
        lines = [f"🎬 History render started — job {job_id}", *summary,
                 f"  Charged now: {chars:,} characters" if uncached else "  Charged now: nothing (all narration cached)",
                 f"  Output: {out}"]
        if late_notes:
            lines.append("  Notes (a cue within a frame of a segment's end may still be rejected by the render):")
            lines += [f"    • {n}" for n in late_notes[:20]]
        if seconds:
            lines.append(f"  Video ≈ {_fmt_secs(seconds)} → expect roughly {_fmt_secs(seconds * 2)}–{_fmt_secs(seconds * 3 + 30)} to render.")
        lines.append(f"Check progress: render_remotion_status('{job_id}')")
        return "\n".join(lines)

    @mcp.tool()
    def render_remotion_status(job_id: str = None) -> str:
        """
        Check Remotion render jobs started with render_remotion. Free, no API cost.

        Args:
            job_id: Job to check. Omit to list the 5 most recent jobs.

        Returns progress (frames rendered, % and time left), the output path when done,
        or the error and log path if it failed.
        """
        root = jobs_root()
        if job_id:
            job_dir = root / job_id
            if not re.fullmatch(r"[0-9A-Za-z-]+", job_id) or not job_dir.is_dir():
                return f"No render job '{job_id}'. Call render_remotion_status() to list jobs."
            return describe(job_dir)
        jobs = [d for d in sorted(root.iterdir(), reverse=True) if d.is_dir()][:5]
        if not jobs:
            return "No Remotion render jobs yet."
        return "\n\n".join(describe(d) for d in jobs)

    @mcp.tool()
    def cancel_remotion_render(job_id: str) -> str:
        """
        Stop a running Remotion render started with render_remotion. Free, no API cost.

        Args:
            job_id: The job id returned by render_remotion.
        """
        job_dir = jobs_root() / job_id
        if not re.fullmatch(r"[0-9A-Za-z-]+", job_id) or not job_dir.is_dir():
            return f"No render job '{job_id}'."
        status = refresh(job_dir)
        if status.get("state") not in ("starting", "running"):
            return f"Job {job_id} is not running (state: {status.get('state')})."
        if not status.get("runner_pid"):
            return f"Job {job_id} is still starting; try again in a few seconds."
        try:
            os.kill(int(status["runner_pid"]), signal.SIGTERM)
        except (OSError, ValueError) as e:
            return f"Could not stop job {job_id}: {e}"
        for _ in range(50):
            if _read_json(job_dir / "status.json").get("state") in ("cancelled", "succeeded", "failed"):
                state = _read_json(job_dir / "status.json").get("state")
                return f"Cancelled render {job_id}." if state == "cancelled" else f"Job {job_id} ended as {state} before it could be cancelled."
            time.sleep(0.5)
        return f"Stop signal sent to render {job_id}; it should finish cancelling in a moment."


if __name__ == "__main__" and len(sys.argv) == 3 and sys.argv[1] == "--run-job":
    _run_job(Path(sys.argv[2]))
