"""Local stdio MCP wrapper for OpenAI Codex CLI (`codex exec`).

Exposes synchronous and asynchronous tools so Antigravity can act as an
orchestrator delegating implementation, multi-turn follow-ups, and independent
code reviews to Codex CLI with full control over model, reasoning effort,
profiles, local OSS providers (Ollama / LM Studio), sandboxing, and Git
worktrees.
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
import json
import logging
import os
from pathlib import Path
import shutil
import sys
import tempfile
import time
from typing import Any
import uuid

try:
    from mcp.server.mcpserver import MCPServer
except ImportError:  # pragma: no cover - fallback for mcp < 2.0
    from mcp.server.fastmcp import FastMCP as MCPServer  # type: ignore[no-redef]

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    stream=sys.stderr,
)
logger = logging.getLogger("codex-orchestrator-mcp")

VALID_SANDBOXES = ("read-only", "workspace-write", "danger-full-access")
VALID_REASONING_EFFORTS = ("minimal", "low", "medium", "high", "xhigh")
VALID_LOCAL_PROVIDERS = ("ollama", "lmstudio")

DEFAULT_CONFIG: dict[str, Any] = {
    "default_sandbox": "workspace-write",
    "default_timeout_seconds": 600,
    "presets": {},
}

mcp = MCPServer("codex-orchestrator")


def get_default_config_path() -> Path:
    """Return the path to `config.json` (env override or plugin root)."""
    env_path = os.environ.get("CODEX_ORCHESTRATOR_CONFIG")
    if env_path:
        return Path(env_path)
    return Path(__file__).resolve().parent.parent / "config.json"


def load_orchestrator_config(config_path: Path | None = None) -> dict[str, Any]:
    """Load `config.json` merged with safe defaults."""
    path = config_path or get_default_config_path()
    config: dict[str, Any] = {
        "default_sandbox": DEFAULT_CONFIG["default_sandbox"],
        "default_timeout_seconds": DEFAULT_CONFIG["default_timeout_seconds"],
        "presets": {},
        "_config_path": str(path),
        "_config_loaded": False,
    }
    if not path.exists():
        return config
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(raw, dict):
            if isinstance(raw.get("default_sandbox"), str):
                config["default_sandbox"] = raw["default_sandbox"]
            if isinstance(raw.get("default_timeout_seconds"), (int, float)):
                config["default_timeout_seconds"] = int(raw["default_timeout_seconds"])
            if isinstance(raw.get("default_model"), str):
                config["default_model"] = raw["default_model"]
            if isinstance(raw.get("default_reasoning_effort"), str):
                config["default_reasoning_effort"] = raw["default_reasoning_effort"]
            if isinstance(raw.get("default_profile"), str):
                config["default_profile"] = raw["default_profile"]
            if isinstance(raw.get("presets"), dict):
                config["presets"] = raw["presets"]
            config["_config_loaded"] = True
    except Exception as exc:  # noqa: BLE001
        logger.warning("Impossibile leggere %s: %s", path, exc)
    return config


def _node_and_codex_js_in_dir(directory: Path) -> list[str] | None:
    """If `node(.exe)` and `@openai/codex/bin/codex.js` exist in `directory`, return argv."""
    node_name = "node.exe" if os.name == "nt" else "node"
    node_exe = directory / node_name
    codex_js = directory / "node_modules" / "@openai" / "codex" / "bin" / "codex.js"
    if node_exe.is_file() and codex_js.is_file():
        return [str(node_exe), str(codex_js)]
    return None


def resolve_codex_command() -> list[str]:
    """Resolve the Codex CLI executable as an argv prefix cross-platform."""
    env_bin = os.environ.get("CODEX_BIN", "").strip()
    if env_bin:
        env_path = Path(env_bin)
        if env_path.is_file():
            if env_path.suffix.lower() in {".cmd", ".bat"}:
                direct = _node_and_codex_js_in_dir(env_path.parent)
                if direct:
                    return direct
                return ["cmd", "/c", str(env_path)]
            if env_path.suffix.lower() == ".js":
                node_exe = shutil.which("node") or str(env_path.parent / "node.exe")
                return [node_exe, str(env_path)]
            return [str(env_path)]

    for candidate in ("codex.exe", "codex.cmd", "codex"):
        found = shutil.which(candidate)
        if found:
            found_path = Path(found)
            if found_path.suffix.lower() in {".cmd", ".bat", ".ps1"}:
                direct = _node_and_codex_js_in_dir(found_path.parent)
                if direct:
                    return direct
                if found_path.suffix.lower() in {".cmd", ".bat"}:
                    return ["cmd", "/c", str(found_path)]
            else:
                return [str(found_path)]

    if os.name == "nt":
        appdata = os.environ.get("APPDATA")
        if appdata:
            fnm_dir = Path(appdata) / "fnm" / "aliases" / "default"
            direct = _node_and_codex_js_in_dir(fnm_dir)
            if direct:
                return direct
            fnm_cmd = fnm_dir / "codex.cmd"
            if fnm_cmd.is_file():
                return ["cmd", "/c", str(fnm_cmd)]
    else:
        for posix_path in (
            Path.home() / ".local" / "bin" / "codex",
            Path.home() / ".npm-global" / "bin" / "codex",
            Path("/opt/homebrew/bin/codex"),
            Path("/usr/local/bin/codex"),
        ):
            if posix_path.is_file():
                return [str(posix_path)]

    raise FileNotFoundError(
        "Codex CLI non trovato nel PATH né nei percorsi standard. "
        "Imposta CODEX_BIN o installa @openai/codex."
    )


def list_codex_profiles() -> list[str]:
    """List profile names from `$CODEX_HOME/*.config.toml` without reading secrets."""
    codex_home = Path(os.environ.get("CODEX_HOME") or (Path.home() / ".codex"))
    if not codex_home.is_dir():
        return []
    profiles: list[str] = []
    for entry in sorted(codex_home.glob("*.config.toml")):
        name = entry.name[: -len(".config.toml")]
        if name:
            profiles.append(name)
    return profiles


def resolve_execution_options(
    *,
    config: dict[str, Any],
    preset: str | None = None,
    model: str | None = None,
    reasoning_effort: str | None = None,
    profile: str | None = None,
    oss: bool | None = None,
    local_provider: str | None = None,
    sandbox: str | None = None,
    timeout_seconds: int | None = None,
) -> dict[str, Any]:
    """Merge call options > preset > config defaults and validate values."""
    preset_data: dict[str, Any] = {}
    if preset:
        presets = config.get("presets", {})
        if preset not in presets:
            available = ", ".join(sorted(presets.keys())) or "(nessuno)"
            raise ValueError(f"Preset '{preset}' non trovato. Disponibili: {available}")
        preset_data = presets[preset] or {}

    resolved_model = model if model is not None else preset_data.get("model", config.get("default_model"))
    resolved_effort = (
        reasoning_effort
        if reasoning_effort is not None
        else preset_data.get("reasoning_effort", config.get("default_reasoning_effort"))
    )
    resolved_profile = (
        profile if profile is not None else preset_data.get("profile", config.get("default_profile"))
    )
    resolved_local_provider = (
        local_provider if local_provider is not None else preset_data.get("local_provider")
    )
    if oss is not None:
        resolved_oss = oss
    elif resolved_local_provider is not None:
        resolved_oss = True
    else:
        resolved_oss = bool(preset_data.get("oss", False))

    if resolved_local_provider is not None and not resolved_oss:
        resolved_oss = True

    resolved_sandbox = (
        sandbox if sandbox is not None else preset_data.get("sandbox", config.get("default_sandbox", "workspace-write"))
    )
    resolved_timeout = (
        timeout_seconds
        if timeout_seconds is not None
        else int(preset_data.get("timeout_seconds", config.get("default_timeout_seconds", 600)))
    )

    if resolved_effort is not None and resolved_effort not in VALID_REASONING_EFFORTS:
        raise ValueError(
            f"reasoning_effort '{resolved_effort}' non valido. Valori ammessi: {', '.join(VALID_REASONING_EFFORTS)}"
        )
    if resolved_local_provider is not None and resolved_local_provider not in VALID_LOCAL_PROVIDERS:
        raise ValueError(
            f"local_provider '{resolved_local_provider}' non valido. "
            f"Valori ammessi: {', '.join(VALID_LOCAL_PROVIDERS)}"
        )
    if resolved_sandbox not in VALID_SANDBOXES:
        raise ValueError(
            f"sandbox '{resolved_sandbox}' non valido. Valori ammessi: {', '.join(VALID_SANDBOXES)}"
        )
    if resolved_timeout <= 0:
        raise ValueError("timeout_seconds deve essere maggiore di 0.")

    return {
        "preset": preset,
        "model": resolved_model,
        "reasoning_effort": resolved_effort,
        "profile": resolved_profile,
        "oss": resolved_oss,
        "local_provider": resolved_local_provider,
        "sandbox": resolved_sandbox,
        "timeout_seconds": resolved_timeout,
    }


def _append_common_model_args(
    args: list[str],
    *,
    model: str | None,
    reasoning_effort: str | None,
    extra_config: list[str] | None,
) -> None:
    if model:
        args.extend(["-m", model])
    if reasoning_effort:
        args.extend(["-c", f'model_reasoning_effort="{reasoning_effort}"'])
    if extra_config:
        for kv in extra_config:
            if kv and kv.strip():
                args.extend(["-c", kv.strip()])


def build_exec_args(
    *,
    output_file: Path,
    cwd: Path,
    options: dict[str, Any],
    worktree: bool = False,
    add_dirs: list[str] | None = None,
    images: list[str] | None = None,
    output_schema: str | None = None,
    search: bool = False,
    ephemeral: bool = False,
    skip_git_repo_check: bool = True,
    extra_config: list[str] | None = None,
) -> list[str]:
    """Build arguments for `codex exec` reading prompt from stdin (`-`)."""
    args = [
        "exec",
        "--json",
        "-o",
        str(output_file),
        "-C",
        str(cwd),
        "-s",
        options["sandbox"],
    ]
    _append_common_model_args(
        args,
        model=options.get("model"),
        reasoning_effort=options.get("reasoning_effort"),
        extra_config=extra_config,
    )
    if options.get("profile"):
        args.extend(["-p", options["profile"]])
    if options.get("oss"):
        args.append("--oss")
    if options.get("local_provider"):
        args.extend(["--local-provider", options["local_provider"]])
    if worktree:
        args.append("--worktree")
    if add_dirs:
        for d in add_dirs:
            if d:
                args.extend(["--add-dir", d])
    if images:
        for img in images:
            if img:
                args.extend(["-i", img])
    if output_schema:
        args.extend(["--output-schema", output_schema])
    if search:
        args.append("--search")
    if ephemeral:
        args.append("--ephemeral")
    if skip_git_repo_check:
        args.append("--skip-git-repo-check")
    args.append("-")
    return args


def build_resume_args(
    *,
    output_file: Path,
    thread_id: str | None,
    last: bool,
    options: dict[str, Any],
    worktree: bool = False,
    images: list[str] | None = None,
    output_schema: str | None = None,
    ephemeral: bool = False,
    skip_git_repo_check: bool = True,
    extra_config: list[str] | None = None,
) -> list[str]:
    """Build arguments for `codex exec resume` reading prompt from stdin (`-`)."""
    if not last and not (thread_id and thread_id.strip()):
        raise ValueError("Specificare `thread_id` oppure impostare `last=True`.")
    if last and thread_id and thread_id.strip():
        raise ValueError("Specificare `thread_id` oppure `last=True`, non entrambi.")

    args = [
        "exec",
        "resume",
        "--json",
        "-o",
        str(output_file),
    ]
    _append_common_model_args(
        args,
        model=options.get("model"),
        reasoning_effort=options.get("reasoning_effort"),
        extra_config=extra_config,
    )
    if worktree:
        args.append("--worktree")
    if images:
        for img in images:
            if img:
                args.extend(["-i", img])
    if output_schema:
        args.extend(["--output-schema", output_schema])
    if ephemeral:
        args.append("--ephemeral")
    if skip_git_repo_check:
        args.append("--skip-git-repo-check")
    if last:
        args.append("--last")
    else:
        args.append(thread_id.strip())
    args.append("-")
    return args


def build_review_args(
    *,
    output_file: Path,
    options: dict[str, Any],
    prompt: str | None = None,
    uncommitted: bool = False,
    base: str | None = None,
    commit: str | None = None,
    title: str | None = None,
    worktree: bool = False,
    ephemeral: bool = False,
    skip_git_repo_check: bool = True,
    extra_config: list[str] | None = None,
) -> list[str]:
    """Build arguments for `codex exec review`."""
    selected_targets = sum(
        [bool(uncommitted), bool(base and base.strip()), bool(commit and commit.strip())]
    )
    if selected_targets > 1:
        raise ValueError("Scegliere al più uno tra `uncommitted`, `base` e `commit`.")

    args = [
        "exec",
        "review",
        "--json",
        "-o",
        str(output_file),
    ]
    _append_common_model_args(
        args,
        model=options.get("model"),
        reasoning_effort=options.get("reasoning_effort"),
        extra_config=extra_config,
    )
    if uncommitted:
        args.append("--uncommitted")
    if base and base.strip():
        args.extend(["--base", base.strip()])
    if commit and commit.strip():
        args.extend(["--commit", commit.strip()])
    if title and title.strip():
        args.extend(["--title", title.strip()])
    if worktree:
        args.append("--worktree")
    if ephemeral:
        args.append("--ephemeral")
    if skip_git_repo_check:
        args.append("--skip-git-repo-check")
    if prompt and prompt.strip():
        args.append("-")
    return args


def parse_codex_jsonl(lines: list[str]) -> dict[str, Any]:
    """Extract thread_id, usage, errors, event count, and fallback message from JSONL."""
    thread_id: str | None = None
    usage: dict[str, Any] | None = None
    errors: list[str] = []
    fallback_messages: list[str] = []
    events_count = 0
    last_event_type: str | None = None
    fatal_error = False

    for raw_line in lines:
        line = raw_line.strip()
        if not line:
            continue
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            continue
        if not isinstance(event, dict):
            continue

        events_count += 1
        ev_type = event.get("type")
        if isinstance(ev_type, str):
            last_event_type = ev_type

        if thread_id is None:
            tid = event.get("thread_id") or event.get("session_id")
            if isinstance(tid, str) and tid:
                thread_id = tid
            elif isinstance(event.get("thread"), dict):
                nested_tid = event["thread"].get("id")
                if isinstance(nested_tid, str) and nested_tid:
                    thread_id = nested_tid

        if ev_type == "turn.completed" and isinstance(event.get("usage"), dict):
            usage = event["usage"]
        elif ev_type == "turn.failed":
            fatal_error = True
            err_obj = event.get("error")
            if isinstance(err_obj, dict) and err_obj.get("message"):
                errors.append(str(err_obj["message"]))
            elif event.get("message"):
                errors.append(str(event["message"]))
            else:
                errors.append("turn.failed")
        elif ev_type == "error":
            fatal_error = True
            msg = event.get("message") or event.get("error") or json.dumps(event)
            errors.append(str(msg))
        elif ev_type == "item.completed" and isinstance(event.get("item"), dict):
            item = event["item"]
            if item.get("type") == "agent_message" and isinstance(item.get("text"), str):
                fallback_messages.append(item["text"])

    return {
        "thread_id": thread_id,
        "usage": usage,
        "errors": errors,
        "fatal_error": fatal_error,
        "events_count": events_count,
        "last_event_type": last_event_type,
        "fallback_message": fallback_messages[-1] if fallback_messages else None,
    }


def _validate_cwd(cwd: str) -> Path:
    path = Path(cwd).expanduser().resolve()
    if not path.is_dir():
        raise ValueError(f"La directory `cwd` non esiste: {cwd}")
    return path


def _build_subprocess_env() -> dict[str, str]:
    env = os.environ.copy()
    env.setdefault("NO_COLOR", "1")
    return env


def _clean_stderr(stderr_text: str) -> str:
    """Return stderr text trimmed to a reasonable size."""
    text = stderr_text.strip()
    if len(text) > 4000:
        return text[-4000:]
    return text


async def _execute_codex_subprocess(
    *,
    cli_args: list[str],
    cwd: Path,
    prompt: str | None,
    output_file: Path,
    timeout_seconds: int,
    options: dict[str, Any],
    on_event: Any | None = None,
    on_process_start: Any | None = None,
) -> dict[str, Any]:
    """Run Codex CLI asynchronously, streaming JSONL stdout and collecting results."""
    codex_prefix = resolve_codex_command()
    full_cmd = [*codex_prefix, *cli_args]
    start_time = time.monotonic()

    proc = await asyncio.create_subprocess_exec(
        *full_cmd,
        cwd=str(cwd),
        stdin=asyncio.subprocess.PIPE if prompt is not None else asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        env=_build_subprocess_env(),
    )
    if on_process_start:
        on_process_start(proc)

    if prompt is not None and proc.stdin is not None:
        proc.stdin.write(prompt.encode("utf-8"))
        await proc.stdin.drain()
        proc.stdin.close()

    stdout_lines: list[str] = []
    stderr_chunks: list[str] = []

    async def _read_stdout() -> None:
        assert proc.stdout is not None
        while True:
            raw = await proc.stdout.readline()
            if not raw:
                break
            line = raw.decode("utf-8", errors="replace")
            stdout_lines.append(line)
            if on_event is not None:
                on_event(line)

    async def _read_stderr() -> None:
        assert proc.stderr is not None
        while True:
            raw = await proc.stderr.readline()
            if not raw:
                break
            stderr_chunks.append(raw.decode("utf-8", errors="replace"))

    timed_out = False
    try:
        await asyncio.wait_for(
            asyncio.gather(_read_stdout(), _read_stderr(), proc.wait()),
            timeout=timeout_seconds,
        )
    except asyncio.TimeoutError:
        timed_out = True
        try:
            proc.kill()
        except ProcessLookupError:
            pass
        await proc.wait()

    duration = round(time.monotonic() - start_time, 2)
    parsed = parse_codex_jsonl(stdout_lines)

    final_message = ""
    if output_file.is_file():
        final_message = output_file.read_text(encoding="utf-8", errors="replace").strip()
    if not final_message and parsed.get("fallback_message"):
        final_message = str(parsed["fallback_message"]).strip()

    exit_code = proc.returncode if proc.returncode is not None else -1
    stderr_text = _clean_stderr("".join(stderr_chunks))
    errors = list(parsed["errors"])
    if timed_out:
        errors.append(f"Timeout raggiunto dopo {timeout_seconds}s.")

    ok = (not timed_out) and (exit_code == 0) and (not parsed["fatal_error"])
    if not ok and not errors and stderr_text:
        errors.append(stderr_text.splitlines()[-1])

    return {
        "ok": ok,
        "exit_code": exit_code,
        "timed_out": timed_out,
        "duration_seconds": duration,
        "thread_id": parsed["thread_id"],
        "final_message": final_message,
        "usage": parsed["usage"],
        "events_count": parsed["events_count"],
        "last_event_type": parsed["last_event_type"],
        "errors": errors,
        "stderr": stderr_text,
        "resolved_options": options,
        "cwd": str(cwd),
    }


@dataclass
class CodexJob:
    job_id: str
    cwd: str
    options: dict[str, Any]
    status: str = "running"
    created_at: float = field(default_factory=time.time)
    thread_id: str | None = None
    events_count: int = 0
    last_event_type: str | None = None
    result: dict[str, Any] | None = None
    process: asyncio.subprocess.Process | None = None
    task: asyncio.Task[None] | None = None


_JOBS: dict[str, CodexJob] = {}


def _job_summary(job: CodexJob) -> dict[str, Any]:
    return {
        "job_id": job.job_id,
        "status": job.status,
        "cwd": job.cwd,
        "elapsed_seconds": round(time.time() - job.created_at, 2),
        "thread_id": job.thread_id,
        "events_count": job.events_count,
        "last_event_type": job.last_event_type,
        "resolved_options": job.options,
    }


@mcp.tool()
async def codex_health() -> dict[str, Any]:
    """Verifica disponibilità di Codex CLI, versione, preset configurati e profili locali."""
    config = load_orchestrator_config()
    try:
        cmd = resolve_codex_command()
    except FileNotFoundError as exc:
        return {
            "ok": False,
            "error": str(exc),
            "config_path": config["_config_path"],
            "presets": config.get("presets", {}),
            "profiles": list_codex_profiles(),
        }

    proc = await asyncio.create_subprocess_exec(
        *cmd,
        "--version",
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        env=_build_subprocess_env(),
    )
    stdout_b, stderr_b = await proc.communicate()
    version = stdout_b.decode("utf-8", errors="replace").strip()
    stderr_text = _clean_stderr(stderr_b.decode("utf-8", errors="replace"))
    return {
        "ok": proc.returncode == 0,
        "version": version,
        "codex_command": cmd,
        "config_path": config["_config_path"],
        "config_loaded": config["_config_loaded"],
        "default_sandbox": config["default_sandbox"],
        "default_timeout_seconds": config["default_timeout_seconds"],
        "presets": config.get("presets", {}),
        "profiles": list_codex_profiles(),
        "stderr": stderr_text,
    }


@mcp.tool()
async def codex_run(
    prompt: str,
    cwd: str,
    preset: str | None = None,
    model: str | None = None,
    reasoning_effort: str | None = None,
    profile: str | None = None,
    oss: bool | None = None,
    local_provider: str | None = None,
    sandbox: str | None = None,
    worktree: bool = False,
    add_dirs: list[str] | None = None,
    images: list[str] | None = None,
    output_schema: str | None = None,
    search: bool = False,
    ephemeral: bool = False,
    skip_git_repo_check: bool = True,
    extra_config: list[str] | None = None,
    timeout_seconds: int | None = None,
) -> dict[str, Any]:
    """Esegue un task non interattivo tramite `codex exec` e attende il completamento."""
    if not prompt or not prompt.strip():
        raise ValueError("Il parametro `prompt` non può essere vuoto.")
    cwd_path = _validate_cwd(cwd)
    config = load_orchestrator_config()
    options = resolve_execution_options(
        config=config,
        preset=preset,
        model=model,
        reasoning_effort=reasoning_effort,
        profile=profile,
        oss=oss,
        local_provider=local_provider,
        sandbox=sandbox,
        timeout_seconds=timeout_seconds,
    )

    tmp = tempfile.NamedTemporaryFile(prefix="codex_out_", suffix=".txt", delete=False)
    tmp_path = Path(tmp.name)
    tmp.close()
    try:
        cli_args = build_exec_args(
            output_file=tmp_path,
            cwd=cwd_path,
            options=options,
            worktree=worktree,
            add_dirs=add_dirs,
            images=images,
            output_schema=output_schema,
            search=search,
            ephemeral=ephemeral,
            skip_git_repo_check=skip_git_repo_check,
            extra_config=extra_config,
        )
        return await _execute_codex_subprocess(
            cli_args=cli_args,
            cwd=cwd_path,
            prompt=prompt,
            output_file=tmp_path,
            timeout_seconds=options["timeout_seconds"],
            options=options,
        )
    finally:
        tmp_path.unlink(missing_ok=True)


@mcp.tool()
async def codex_resume(
    prompt: str,
    cwd: str,
    thread_id: str | None = None,
    last: bool = False,
    preset: str | None = None,
    model: str | None = None,
    reasoning_effort: str | None = None,
    worktree: bool = False,
    images: list[str] | None = None,
    output_schema: str | None = None,
    ephemeral: bool = False,
    skip_git_repo_check: bool = True,
    extra_config: list[str] | None = None,
    timeout_seconds: int | None = None,
) -> dict[str, Any]:
    """Riprende una sessione Codex esistente (`thread_id` o `last=True`) per follow-up multi-turno."""
    if not prompt or not prompt.strip():
        raise ValueError("Il parametro `prompt` non può essere vuoto.")
    cwd_path = _validate_cwd(cwd)
    config = load_orchestrator_config()
    options = resolve_execution_options(
        config=config,
        preset=preset,
        model=model,
        reasoning_effort=reasoning_effort,
        timeout_seconds=timeout_seconds,
    )
    if options.get("oss") or options.get("local_provider") or options.get("profile"):
        raise ValueError(
            "`codex exec resume` non supporta `oss`, `local_provider` o `profile`: "
            "usa `codex_run` per avviare una sessione con quei parametri."
        )

    tmp = tempfile.NamedTemporaryFile(prefix="codex_resume_", suffix=".txt", delete=False)
    tmp_path = Path(tmp.name)
    tmp.close()
    try:
        cli_args = build_resume_args(
            output_file=tmp_path,
            thread_id=thread_id,
            last=last,
            options=options,
            worktree=worktree,
            images=images,
            output_schema=output_schema,
            ephemeral=ephemeral,
            skip_git_repo_check=skip_git_repo_check,
            extra_config=extra_config,
        )
        return await _execute_codex_subprocess(
            cli_args=cli_args,
            cwd=cwd_path,
            prompt=prompt,
            output_file=tmp_path,
            timeout_seconds=options["timeout_seconds"],
            options=options,
        )
    finally:
        tmp_path.unlink(missing_ok=True)


@mcp.tool()
async def codex_review(
    cwd: str,
    prompt: str | None = None,
    uncommitted: bool = False,
    base: str | None = None,
    commit: str | None = None,
    title: str | None = None,
    preset: str | None = None,
    model: str | None = None,
    reasoning_effort: str | None = None,
    worktree: bool = False,
    ephemeral: bool = False,
    skip_git_repo_check: bool = True,
    extra_config: list[str] | None = None,
    timeout_seconds: int | None = None,
) -> dict[str, Any]:
    """Esegue una code review non interattiva tramite `codex exec review`."""
    cwd_path = _validate_cwd(cwd)
    config = load_orchestrator_config()
    options = resolve_execution_options(
        config=config,
        preset=preset,
        model=model,
        reasoning_effort=reasoning_effort,
        timeout_seconds=timeout_seconds,
    )
    if options.get("oss") or options.get("local_provider") or options.get("profile"):
        raise ValueError(
            "`codex exec review` non supporta `oss`, `local_provider` o `profile`."
        )

    tmp = tempfile.NamedTemporaryFile(prefix="codex_review_", suffix=".txt", delete=False)
    tmp_path = Path(tmp.name)
    tmp.close()
    try:
        cli_args = build_review_args(
            output_file=tmp_path,
            options=options,
            prompt=prompt,
            uncommitted=uncommitted,
            base=base,
            commit=commit,
            title=title,
            worktree=worktree,
            ephemeral=ephemeral,
            skip_git_repo_check=skip_git_repo_check,
            extra_config=extra_config,
        )
        return await _execute_codex_subprocess(
            cli_args=cli_args,
            cwd=cwd_path,
            prompt=prompt if (prompt and prompt.strip()) else None,
            output_file=tmp_path,
            timeout_seconds=options["timeout_seconds"],
            options=options,
        )
    finally:
        tmp_path.unlink(missing_ok=True)


@mcp.tool()
async def codex_start(
    prompt: str,
    cwd: str,
    preset: str | None = None,
    model: str | None = None,
    reasoning_effort: str | None = None,
    profile: str | None = None,
    oss: bool | None = None,
    local_provider: str | None = None,
    sandbox: str | None = None,
    worktree: bool = False,
    add_dirs: list[str] | None = None,
    images: list[str] | None = None,
    output_schema: str | None = None,
    search: bool = False,
    ephemeral: bool = False,
    skip_git_repo_check: bool = True,
    extra_config: list[str] | None = None,
    timeout_seconds: int | None = None,
) -> dict[str, Any]:
    """Avvia `codex exec` in background e restituisce subito `job_id` per orchestrazione parallela."""
    if not prompt or not prompt.strip():
        raise ValueError("Il parametro `prompt` non può essere vuoto.")
    cwd_path = _validate_cwd(cwd)
    config = load_orchestrator_config()
    options = resolve_execution_options(
        config=config,
        preset=preset,
        model=model,
        reasoning_effort=reasoning_effort,
        profile=profile,
        oss=oss,
        local_provider=local_provider,
        sandbox=sandbox,
        timeout_seconds=timeout_seconds,
    )

    job_id = uuid.uuid4().hex[:12]
    job = CodexJob(job_id=job_id, cwd=str(cwd_path), options=options)
    _JOBS[job_id] = job

    tmp = tempfile.NamedTemporaryFile(prefix=f"codex_job_{job_id}_", suffix=".txt", delete=False)
    tmp_path = Path(tmp.name)
    tmp.close()

    cli_args = build_exec_args(
        output_file=tmp_path,
        cwd=cwd_path,
        options=options,
        worktree=worktree,
        add_dirs=add_dirs,
        images=images,
        output_schema=output_schema,
        search=search,
        ephemeral=ephemeral,
        skip_git_repo_check=skip_git_repo_check,
        extra_config=extra_config,
    )

    def _on_event(line: str) -> None:
        parsed = parse_codex_jsonl([line])
        if parsed["events_count"]:
            job.events_count += parsed["events_count"]
        if parsed["last_event_type"]:
            job.last_event_type = parsed["last_event_type"]
        if parsed["thread_id"] and not job.thread_id:
            job.thread_id = parsed["thread_id"]

    def _on_process_start(proc: asyncio.subprocess.Process) -> None:
        job.process = proc

    async def _runner() -> None:
        try:
            res = await _execute_codex_subprocess(
                cli_args=cli_args,
                cwd=cwd_path,
                prompt=prompt,
                output_file=tmp_path,
                timeout_seconds=options["timeout_seconds"],
                options=options,
                on_event=_on_event,
                on_process_start=_on_process_start,
            )
            job.result = res
            if job.status != "cancelled":
                if res["timed_out"]:
                    job.status = "timed_out"
                elif res["ok"]:
                    job.status = "completed"
                else:
                    job.status = "failed"
            if res.get("thread_id"):
                job.thread_id = res["thread_id"]
        except asyncio.CancelledError:
            job.status = "cancelled"
            raise
        except Exception as exc:  # noqa: BLE001
            job.status = "failed"
            job.result = {"ok": False, "errors": [str(exc)], "resolved_options": options}
        finally:
            tmp_path.unlink(missing_ok=True)

    job.task = asyncio.create_task(_runner())
    return {
        "ok": True,
        "job_id": job_id,
        "status": job.status,
        "cwd": str(cwd_path),
        "resolved_options": options,
    }


@mcp.tool()
async def codex_status(job_id: str) -> dict[str, Any]:
    """Restituisce lo stato live di un job avviato con `codex_start`."""
    job = _JOBS.get(job_id)
    if not job:
        raise ValueError(f"Job '{job_id}' non trovato.")
    return _job_summary(job)


@mcp.tool()
async def codex_result(job_id: str, wait_seconds: int = 0) -> dict[str, Any]:
    """Recupera il risultato di un job (attendendo opzionalmente fino a `wait_seconds`)."""
    job = _JOBS.get(job_id)
    if not job:
        raise ValueError(f"Job '{job_id}' non trovato.")

    if wait_seconds > 0 and job.task and not job.task.done():
        try:
            await asyncio.wait_for(asyncio.shield(job.task), timeout=wait_seconds)
        except asyncio.TimeoutError:
            pass

    if job.task and not job.task.done():
        return {"done": False, **_job_summary(job)}

    return {
        "done": True,
        **_job_summary(job),
        "result": job.result,
    }


@mcp.tool()
async def codex_cancel(job_id: str) -> dict[str, Any]:
    """Termina un job Codex in esecuzione."""
    job = _JOBS.get(job_id)
    if not job:
        raise ValueError(f"Job '{job_id}' non trovato.")

    if job.process and job.process.returncode is None:
        try:
            job.process.kill()
        except ProcessLookupError:
            pass
    job.status = "cancelled"
    if job.task and not job.task.done():
        job.task.cancel()
        try:
            await job.task
        except asyncio.CancelledError:
            pass
    return _job_summary(job)


@mcp.tool()
async def codex_list_jobs() -> dict[str, Any]:
    """Elenca i job Codex attivi e completati nella sessione corrente del server MCP."""
    return {
        "count": len(_JOBS),
        "jobs": [_job_summary(job) for job in _JOBS.values()],
    }


def main() -> None:
    mcp.run(transport="stdio")


if __name__ == "__main__":
    main()
