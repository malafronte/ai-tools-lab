"""Local stdio MCP wrapper for OpenCode CLI (`opencode run`).

Exposes synchronous and asynchronous tools so Antigravity can act as an
orchestrator delegating implementation, multi-turn follow-ups, code reviews,
and parallel worktree jobs to OpenCode CLI with full control over provider,
model, reasoning/variant (`provider/model#variant`), free-model selection,
agents, and Git worktrees.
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
logger = logging.getLogger("opencode-orchestrator-mcp")

MAX_INLINE_PROMPT_CHARS = 20_000

DEFAULT_CONFIG: dict[str, Any] = {
    "default_provider": None,
    "default_model": None,
    "default_reasoning_effort": None,
    "default_agent": None,
    "default_auto_approve": True,
    "default_standalone": False,
    "default_timeout_seconds": 600,
    "provider_aliases": {
        "copilot": "github-copilot",
        "gh-copilot": "github-copilot",
    },
    "provider_defaults": {},
    "free_default_provider": "opencode",
    "free_providers": ["opencode"],
    "free_model_patterns": ["-free", ":free", "/free"],
    "free_models": [],
    "presets": {},
}

mcp = MCPServer("opencode-orchestrator")


def get_default_config_path() -> Path:
    """Return the path to `config.json` (env override or plugin root)."""
    env_path = os.environ.get("OPENCODE_ORCHESTRATOR_CONFIG")
    if env_path:
        return Path(env_path)
    return Path(__file__).resolve().parent.parent / "config.json"


def load_orchestrator_config(config_path: Path | None = None) -> dict[str, Any]:
    """Load `config.json` merged with safe defaults."""
    path = config_path or get_default_config_path()
    config: dict[str, Any] = {
        "default_provider": DEFAULT_CONFIG["default_provider"],
        "default_model": DEFAULT_CONFIG["default_model"],
        "default_reasoning_effort": DEFAULT_CONFIG["default_reasoning_effort"],
        "default_agent": DEFAULT_CONFIG["default_agent"],
        "default_auto_approve": DEFAULT_CONFIG["default_auto_approve"],
        "default_standalone": DEFAULT_CONFIG["default_standalone"],
        "default_timeout_seconds": DEFAULT_CONFIG["default_timeout_seconds"],
        "provider_aliases": dict(DEFAULT_CONFIG["provider_aliases"]),
        "provider_defaults": {},
        "free_default_provider": DEFAULT_CONFIG["free_default_provider"],
        "free_providers": list(DEFAULT_CONFIG["free_providers"]),
        "free_model_patterns": list(DEFAULT_CONFIG["free_model_patterns"]),
        "free_models": list(DEFAULT_CONFIG["free_models"]),
        "presets": {},
        "_config_path": str(path),
        "_config_loaded": False,
    }
    if not path.exists():
        return config
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(raw, dict):
            for key in (
                "default_provider",
                "default_model",
                "default_reasoning_effort",
                "default_agent",
                "free_default_provider",
            ):
                if key in raw and (raw[key] is None or isinstance(raw[key], str)):
                    config[key] = raw[key]
            for bool_key in ("default_auto_approve", "default_standalone"):
                if isinstance(raw.get(bool_key), bool):
                    config[bool_key] = raw[bool_key]
            if isinstance(raw.get("default_timeout_seconds"), (int, float)):
                config["default_timeout_seconds"] = int(raw["default_timeout_seconds"])
            for dict_key in ("provider_aliases", "provider_defaults", "presets"):
                if isinstance(raw.get(dict_key), dict):
                    config[dict_key] = raw[dict_key]
            for list_key in ("free_providers", "free_model_patterns", "free_models"):
                if isinstance(raw.get(list_key), list):
                    config[list_key] = [str(x) for x in raw[list_key] if str(x).strip()]
            config["_config_loaded"] = True
    except Exception as exc:  # noqa: BLE001
        logger.warning("Impossibile leggere %s: %s", path, exc)
    return config


def resolve_opencode_command() -> list[str]:
    """Resolve the OpenCode CLI executable as an argv prefix cross-platform."""
    env_bin = os.environ.get("OPENCODE_BIN", "").strip()
    if env_bin:
        env_path = Path(env_bin)
        if env_path.is_file():
            if env_path.suffix.lower() in {".cmd", ".bat"}:
                return ["cmd", "/c", str(env_path)]
            return [str(env_path)]

    for candidate in ("opencode.exe", "opencode", "opencode.cmd"):
        found = shutil.which(candidate)
        if found:
            found_path = Path(found)
            if found_path.suffix.lower() in {".cmd", ".bat"}:
                return ["cmd", "/c", str(found_path)]
            return [str(found_path)]

    if os.name == "nt":
        bun_exe = Path.home() / ".bun" / "bin" / "opencode.exe"
        if bun_exe.is_file():
            return [str(bun_exe)]
    else:
        for posix_path in (
            Path.home() / ".bun" / "bin" / "opencode",
            Path.home() / ".local" / "bin" / "opencode",
            Path("/opt/homebrew/bin/opencode"),
            Path("/usr/local/bin/opencode"),
        ):
            if posix_path.is_file():
                return [str(posix_path)]

    raise FileNotFoundError(
        "OpenCode CLI non trovato nel PATH né nei percorsi standard. "
        "Imposta OPENCODE_BIN o installa opencode."
    )


def normalize_provider(provider: str | None, config: dict[str, Any]) -> str | None:
    """Normalize a provider name using `provider_aliases` (case-insensitive)."""
    if provider is None:
        return None
    cleaned = provider.strip()
    if not cleaned:
        return None
    aliases = {
        str(k).strip().lower(): str(v).strip()
        for k, v in (config.get("provider_aliases") or {}).items()
        if str(k).strip() and str(v).strip()
    }
    return aliases.get(cleaned.lower(), cleaned)


def split_model_spec(model_spec: str | None) -> tuple[str | None, str | None, str | None]:
    """Split `[provider/]model[#variant]` into `(provider, model, variant)`."""
    if not model_spec or not model_spec.strip():
        return None, None, None
    raw = model_spec.strip()
    variant: str | None = None
    if "#" in raw:
        raw, var_part = raw.rsplit("#", 1)
        variant = var_part.strip() or None
    if "/" in raw:
        prov_part, model_part = raw.split("/", 1)
        return prov_part.strip() or None, model_part.strip() or None, variant
    return None, raw.strip() or None, variant


def is_free_model(full_model: str, config: dict[str, Any]) -> bool:
    """Return True if a `provider/model` string represents a free model."""
    lowered = full_model.strip().lower()
    if not lowered:
        return False
    configured_free = {m.strip().lower() for m in (config.get("free_models") or [])}
    if lowered in configured_free:
        return True
    for pattern in config.get("free_model_patterns") or []:
        if str(pattern).lower() in lowered:
            return True
    if "/" in lowered:
        prov = lowered.split("/", 1)[0]
        free_providers = {str(p).strip().lower() for p in (config.get("free_providers") or [])}
        if prov in free_providers:
            return True
    return False


def select_free_model(
    *,
    config: dict[str, Any],
    provider: str | None = None,
    available_models: list[str] | None = None,
) -> tuple[str, str]:
    """Select the best free `provider/model` from live models and `config.free_models`."""
    norm_provider = normalize_provider(provider, config)
    configured_free = [m.strip() for m in (config.get("free_models") or []) if m.strip()]
    live_list = [m.strip() for m in (available_models or []) if m.strip()]

    def _matches_provider(full_model: str) -> bool:
        if not norm_provider:
            return True
        p, _, _ = split_model_spec(full_model)
        return (p or "").lower() == norm_provider.lower()

    if live_list:
        live_lower = {m.lower(): m for m in live_list}
        for candidate in configured_free:
            if candidate.lower() in live_lower and _matches_provider(candidate):
                p, m, _ = split_model_spec(live_lower[candidate.lower()])
                if p and m:
                    return p, m
        for candidate in live_list:
            if is_free_model(candidate, config) and _matches_provider(candidate):
                p, m, _ = split_model_spec(candidate)
                if p and m:
                    return p, m

    for candidate in configured_free:
        if _matches_provider(candidate):
            p, m, _ = split_model_spec(candidate)
            if p and m:
                return p, m

    if norm_provider:
        raise ValueError(
            f"Nessun modello free trovato per il provider '{norm_provider}'. "
            "Verifica con `opencode_models(free_only=true)` o configura `free_models` in config.json."
        )
    raise ValueError(
        "Nessun modello free disponibile. Verifica con `opencode_models(free_only=true)` "
        "o configura `free_models` in config.json."
    )


def resolve_execution_options(
    *,
    config: dict[str, Any],
    preset: str | None = None,
    provider: str | None = None,
    model: str | None = None,
    reasoning_effort: str | None = None,
    variant: str | None = None,
    free: bool | None = None,
    agent: str | None = None,
    auto_approve: bool | None = None,
    standalone: bool | None = None,
    timeout_seconds: int | None = None,
    available_models: list[str] | None = None,
) -> dict[str, Any]:
    """Resolve provider, model, variant/reasoning, free mode, and runtime options."""
    preset_data: dict[str, Any] = {}
    if preset:
        presets = config.get("presets", {})
        if preset not in presets:
            available = ", ".join(sorted(presets.keys())) or "(nessuno)"
            raise ValueError(f"Preset '{preset}' non trovato. Disponibili: {available}")
        preset_data = presets[preset] or {}

    raw_model_arg = model if model is not None else preset_data.get("model")
    parsed_prov, parsed_model, parsed_variant = split_model_spec(raw_model_arg)

    resolved_free = bool(free) if free is not None else bool(preset_data.get("free", False))

    explicit_provider = normalize_provider(provider, config)
    parsed_prov = normalize_provider(parsed_prov, config)
    preset_prov = normalize_provider(preset_data.get("provider"), config)
    default_prov = normalize_provider(config.get("default_provider"), config)

    resolved_provider = explicit_provider or parsed_prov or preset_prov

    resolved_variant = (
        (variant.strip() if variant and variant.strip() else None)
        or (reasoning_effort.strip() if reasoning_effort and reasoning_effort.strip() else None)
        or parsed_variant
        or preset_data.get("variant")
        or preset_data.get("reasoning_effort")
        or config.get("default_reasoning_effort")
    )

    if resolved_free:
        if parsed_model:
            chosen_prov = resolved_provider or normalize_provider(
                config.get("free_default_provider"), config
            )
            if not chosen_prov:
                raise ValueError(
                    "Modello free specificato senza provider e senza `free_default_provider` in config.json."
                )
            resolved_provider = chosen_prov
            resolved_model = parsed_model
        else:
            resolved_provider, resolved_model = select_free_model(
                config=config,
                provider=resolved_provider,
                available_models=available_models,
            )
    else:
        resolved_provider = resolved_provider or default_prov
        provider_defaults = {
            normalize_provider(k, config) or str(k): str(v)
            for k, v in (config.get("provider_defaults") or {}).items()
            if str(v).strip()
        }
        if parsed_model:
            resolved_model = parsed_model
        elif resolved_provider and (explicit_provider or preset_prov) and resolved_provider in provider_defaults:
            resolved_model = provider_defaults[resolved_provider]
        elif config.get("default_model"):
            cfg_prov, cfg_model, cfg_var = split_model_spec(config.get("default_model"))
            resolved_model = cfg_model
            if not resolved_provider and cfg_prov:
                resolved_provider = normalize_provider(cfg_prov, config)
            if not resolved_variant and cfg_var:
                resolved_variant = cfg_var
        elif resolved_provider and resolved_provider in provider_defaults:
            resolved_model = provider_defaults[resolved_provider]
        else:
            resolved_model = None

        if resolved_model and not resolved_provider:
            raise ValueError(
                f"Il modello '{resolved_model}' è stato specificato senza `provider` e `default_provider` "
                "non è configurato in config.json. Passa `provider` (es. 'openai' o 'github-copilot') "
                "oppure usa il formato 'provider/model'."
            )
        if resolved_provider and not resolved_model:
            raise ValueError(
                f"Il provider '{resolved_provider}' è stato specificato senza `model`, e non esiste "
                "alcun `provider_defaults` o `default_model` in config.json."
            )

    model_spec: str | None = None
    if resolved_provider and resolved_model:
        model_spec = f"{resolved_provider}/{resolved_model}"
        if resolved_variant:
            model_spec = f"{model_spec}#{resolved_variant}"

    resolved_agent = agent if agent is not None else preset_data.get("agent", config.get("default_agent"))
    resolved_auto_approve = (
        auto_approve
        if auto_approve is not None
        else bool(preset_data.get("auto_approve", config.get("default_auto_approve", True)))
    )
    resolved_standalone = (
        standalone
        if standalone is not None
        else bool(preset_data.get("standalone", config.get("default_standalone", False)))
    )
    resolved_timeout = (
        timeout_seconds
        if timeout_seconds is not None
        else int(preset_data.get("timeout_seconds", config.get("default_timeout_seconds", 600)))
    )
    if resolved_timeout <= 0:
        raise ValueError("timeout_seconds deve essere maggiore di 0.")

    return {
        "preset": preset,
        "provider": resolved_provider,
        "model": resolved_model,
        "variant": resolved_variant,
        "model_spec": model_spec,
        "free": resolved_free,
        "agent": resolved_agent,
        "auto_approve": resolved_auto_approve,
        "standalone": resolved_standalone,
        "timeout_seconds": resolved_timeout,
    }


def _build_common_run_args(
    *,
    options: dict[str, Any],
    worktree: bool | str = False,
    files: list[str] | None = None,
    title: str | None = None,
    archived: bool = False,
    thinking: bool = False,
    server_url: str | None = None,
) -> list[str]:
    args: list[str] = ["run", "--format", "json"]
    if options.get("model_spec"):
        args.extend(["--model", options["model_spec"]])
    if options.get("agent"):
        args.extend(["--agent", str(options["agent"])])
    if options.get("auto_approve"):
        args.append("--auto")
    if isinstance(worktree, str) and worktree.strip():
        args.append(f"--worktree={worktree.strip()}")
    elif worktree is True:
        args.append("--worktree")
    if files:
        for file_path in files:
            if file_path and str(file_path).strip():
                args.extend(["--file", str(file_path).strip()])
    if title and title.strip():
        args.extend(["--title", title.strip()])
    if archived:
        args.append("--archived")
    if thinking:
        args.append("--thinking")
    if options.get("standalone"):
        args.append("--standalone")
    if server_url and server_url.strip():
        args.extend(["--server", server_url.strip()])
    return args


def build_run_args(
    *,
    prompt: str,
    options: dict[str, Any],
    worktree: bool | str = False,
    files: list[str] | None = None,
    title: str | None = None,
    archived: bool = False,
    thinking: bool = False,
    server_url: str | None = None,
) -> list[str]:
    """Build CLI arguments for `opencode run`."""
    args = _build_common_run_args(
        options=options,
        worktree=worktree,
        files=files,
        title=title,
        archived=archived,
        thinking=thinking,
        server_url=server_url,
    )
    args.append(prompt)
    return args


def build_resume_args(
    *,
    prompt: str,
    session_id: str | None,
    continue_last: bool,
    fork: bool,
    options: dict[str, Any],
    worktree: bool | str = False,
    files: list[str] | None = None,
    title: str | None = None,
    archived: bool = False,
    thinking: bool = False,
    server_url: str | None = None,
) -> list[str]:
    """Build CLI arguments for continuing/forking an OpenCode session."""
    if not continue_last and not (session_id and session_id.strip()):
        raise ValueError("Specificare `session_id` oppure impostare `continue_last=True`.")
    if continue_last and session_id and session_id.strip():
        raise ValueError("Specificare `session_id` oppure `continue_last=True`, non entrambi.")

    args = _build_common_run_args(
        options=options,
        worktree=worktree,
        files=files,
        title=title,
        archived=archived,
        thinking=thinking,
        server_url=server_url,
    )
    if continue_last:
        args.append("--continue")
    else:
        args.extend(["--session", session_id.strip()])
    if fork:
        args.append("--fork")
    args.append(prompt)
    return args


def parse_opencode_json(lines: list[str]) -> dict[str, Any]:
    """Parse JSONL output emitted by `opencode run --format json`."""
    session_id: str | None = None
    text_parts: list[str] = []
    reasoning_parts: list[str] = []
    errors: list[str] = []
    non_json_lines: list[str] = []
    events_count = 0
    tool_calls_count = 0
    last_event_type: str | None = None
    total_cost = 0.0
    tokens_total = {"input": 0, "output": 0, "reasoning": 0, "cache_read": 0, "cache_write": 0}
    has_usage = False

    for raw_line in lines:
        line = raw_line.strip()
        if not line:
            continue
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            non_json_lines.append(line)
            continue
        if not isinstance(event, dict):
            continue

        events_count += 1
        ev_type = event.get("type")
        if isinstance(ev_type, str):
            last_event_type = ev_type

        if session_id is None:
            sid = event.get("sessionID") or event.get("session_id")
            if isinstance(sid, str) and sid:
                session_id = sid

        part = event.get("part") if isinstance(event.get("part"), dict) else {}
        if session_id is None and isinstance(part.get("sessionID"), str) and part["sessionID"]:
            session_id = part["sessionID"]

        if ev_type == "text":
            txt = part.get("text") if isinstance(part.get("text"), str) else event.get("text")
            if isinstance(txt, str) and txt:
                text_parts.append(txt)
        elif ev_type == "reasoning":
            rtxt = part.get("text") if isinstance(part.get("text"), str) else event.get("text")
            if isinstance(rtxt, str) and rtxt:
                reasoning_parts.append(rtxt)
        elif ev_type == "tool_use":
            tool_calls_count += 1
        elif ev_type == "step_finish":
            if isinstance(part.get("cost"), (int, float)):
                total_cost += float(part["cost"])
                has_usage = True
            tokens = part.get("tokens")
            if isinstance(tokens, dict):
                has_usage = True
                tokens_total["input"] += int(tokens.get("input", 0) or 0)
                tokens_total["output"] += int(tokens.get("output", 0) or 0)
                tokens_total["reasoning"] += int(tokens.get("reasoning", 0) or 0)
                cache = tokens.get("cache") if isinstance(tokens.get("cache"), dict) else {}
                tokens_total["cache_read"] += int(cache.get("read", 0) or 0)
                tokens_total["cache_write"] += int(cache.get("write", 0) or 0)
        elif ev_type == "error":
            err_val = event.get("error") or event.get("message") or part.get("error")
            if isinstance(err_val, dict):
                msg = err_val.get("data", {}).get("message") or err_val.get("message") or json.dumps(err_val)
                errors.append(str(msg))
            elif err_val:
                errors.append(str(err_val))
            else:
                errors.append("error")

    final_message = "".join(text_parts).strip()
    if not final_message and non_json_lines and events_count == 0:
        final_message = "\n".join(non_json_lines).strip()

    usage = {"cost": round(total_cost, 6), "tokens": tokens_total} if has_usage else None
    return {
        "session_id": session_id,
        "final_message": final_message,
        "reasoning": "\n".join(reasoning_parts).strip() or None,
        "usage": usage,
        "events_count": events_count,
        "tool_calls_count": tool_calls_count,
        "last_event_type": last_event_type,
        "errors": errors,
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
    text = stderr_text.strip()
    if len(text) > 4000:
        return text[-4000:]
    return text


async def _run_simple_cli(
    args: list[str],
    *,
    cwd: Path | None = None,
    timeout_seconds: int = 45,
) -> tuple[int, str, str]:
    cmd = [*resolve_opencode_command(), *args]
    proc = await asyncio.create_subprocess_exec(
        *cmd,
        cwd=str(cwd) if cwd else None,
        stdin=asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        env=_build_subprocess_env(),
    )
    try:
        stdout_b, stderr_b = await asyncio.wait_for(proc.communicate(), timeout=timeout_seconds)
    except asyncio.TimeoutError:
        try:
            proc.kill()
        except ProcessLookupError:
            pass
        await proc.wait()
        raise TimeoutError(f"Comando `opencode {' '.join(args)}` scaduto dopo {timeout_seconds}s.")

    return (
        proc.returncode if proc.returncode is not None else -1,
        stdout_b.decode("utf-8", errors="replace"),
        _clean_stderr(stderr_b.decode("utf-8", errors="replace")),
    )


async def _fetch_live_models(standalone: bool = True, timeout_seconds: int = 45) -> list[str]:
    args = ["models"]
    if standalone:
        args.append("--standalone")
    code, stdout_text, stderr_text = await _run_simple_cli(args, timeout_seconds=timeout_seconds)
    if code != 0 and not stdout_text.strip():
        raise RuntimeError(stderr_text or f"opencode models terminato con codice {code}")
    models: list[str] = []
    for line in stdout_text.splitlines():
        item = line.strip()
        if item and "/" in item and not item.startswith("{"):
            models.append(item)
    return models


async def _resolve_options_with_free_discovery(
    *,
    config: dict[str, Any],
    preset: str | None = None,
    provider: str | None = None,
    model: str | None = None,
    reasoning_effort: str | None = None,
    variant: str | None = None,
    free: bool | None = None,
    agent: str | None = None,
    auto_approve: bool | None = None,
    standalone: bool | None = None,
    timeout_seconds: int | None = None,
) -> dict[str, Any]:
    preset_data = (config.get("presets") or {}).get(preset or "", {}) if preset else {}
    wants_free = bool(free) if free is not None else bool(preset_data.get("free", False))
    live_models: list[str] | None = None
    if wants_free and not model:
        try:
            use_standalone = (
                standalone
                if standalone is not None
                else bool(preset_data.get("standalone", config.get("default_standalone", False)))
            )
            live_models = await _fetch_live_models(standalone=use_standalone or True)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Discovery live modelli free non riuscita, uso fallback config.json: %s", exc)
            live_models = None
    return resolve_execution_options(
        config=config,
        preset=preset,
        provider=provider,
        model=model,
        reasoning_effort=reasoning_effort,
        variant=variant,
        free=free,
        agent=agent,
        auto_approve=auto_approve,
        standalone=standalone,
        timeout_seconds=timeout_seconds,
        available_models=live_models,
    )


async def _execute_opencode_subprocess(
    *,
    cli_args: list[str],
    cwd: Path,
    timeout_seconds: int,
    options: dict[str, Any],
    on_event: Any | None = None,
    on_process_start: Any | None = None,
) -> dict[str, Any]:
    cmd = [*resolve_opencode_command(), *cli_args]
    start_time = time.monotonic()

    proc = await asyncio.create_subprocess_exec(
        *cmd,
        cwd=str(cwd),
        stdin=asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        env=_build_subprocess_env(),
    )
    if on_process_start:
        on_process_start(proc)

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
    parsed = parse_opencode_json(stdout_lines)

    exit_code = proc.returncode if proc.returncode is not None else -1
    stderr_text = _clean_stderr("".join(stderr_chunks))
    errors = list(parsed["errors"])
    if timed_out:
        errors.append(f"Timeout raggiunto dopo {timeout_seconds}s.")

    ok = (not timed_out) and (exit_code == 0) and (len(errors) == 0)
    if not ok and not errors and stderr_text:
        errors.append(stderr_text.splitlines()[-1])

    return {
        "ok": ok,
        "exit_code": exit_code,
        "timed_out": timed_out,
        "duration_seconds": duration,
        "session_id": parsed["session_id"],
        "final_message": parsed["final_message"],
        "reasoning": parsed["reasoning"],
        "usage": parsed["usage"],
        "events_count": parsed["events_count"],
        "tool_calls_count": parsed["tool_calls_count"],
        "last_event_type": parsed["last_event_type"],
        "errors": errors,
        "stderr": stderr_text,
        "resolved_options": options,
        "cwd": str(cwd),
    }


def _prepare_prompt_and_files(
    prompt: str,
    files: list[str] | None,
) -> tuple[str, list[str], Path | None]:
    """Attach long prompts via a temporary file to stay safe on Windows argv limits."""
    attached = list(files or [])
    if len(prompt) <= MAX_INLINE_PROMPT_CHARS:
        return prompt, attached, None
    tmp = tempfile.NamedTemporaryFile(
        prefix="opencode_prompt_", suffix=".md", mode="w", encoding="utf-8", delete=False
    )
    tmp.write(prompt)
    tmp.close()
    tmp_path = Path(tmp.name)
    attached.append(str(tmp_path))
    return (
        "Esegui integralmente le istruzioni contenute nel file allegato.",
        attached,
        tmp_path,
    )


@dataclass
class OpenCodeJob:
    job_id: str
    cwd: str
    options: dict[str, Any]
    status: str = "running"
    created_at: float = field(default_factory=time.time)
    session_id: str | None = None
    events_count: int = 0
    last_event_type: str | None = None
    result: dict[str, Any] | None = None
    process: asyncio.subprocess.Process | None = None
    task: asyncio.Task[None] | None = None


_JOBS: dict[str, OpenCodeJob] = {}


def _job_summary(job: OpenCodeJob) -> dict[str, Any]:
    return {
        "job_id": job.job_id,
        "status": job.status,
        "cwd": job.cwd,
        "elapsed_seconds": round(time.time() - job.created_at, 2),
        "session_id": job.session_id,
        "events_count": job.events_count,
        "last_event_type": job.last_event_type,
        "resolved_options": job.options,
    }


@mcp.tool()
async def opencode_health(standalone: bool | None = None) -> dict[str, Any]:
    """Verifica disponibilità di OpenCode CLI, versione, preset e configurazione provider/modelli."""
    config = load_orchestrator_config()
    try:
        cmd = resolve_opencode_command()
    except FileNotFoundError as exc:
        return {
            "ok": False,
            "error": str(exc),
            "config_path": config["_config_path"],
            "presets": config.get("presets", {}),
        }

    code, stdout_t, stderr_t = await _run_simple_cli(["--version"], timeout_seconds=15)
    return {
        "ok": code == 0,
        "version": stdout_t.strip(),
        "opencode_command": cmd,
        "config_path": config["_config_path"],
        "config_loaded": config["_config_loaded"],
        "default_provider": config.get("default_provider"),
        "default_model": config.get("default_model"),
        "default_reasoning_effort": config.get("default_reasoning_effort"),
        "default_agent": config.get("default_agent"),
        "default_auto_approve": config.get("default_auto_approve"),
        "default_standalone": config.get("default_standalone") if standalone is None else standalone,
        "provider_aliases": config.get("provider_aliases", {}),
        "provider_defaults": config.get("provider_defaults", {}),
        "free_default_provider": config.get("free_default_provider"),
        "free_models": config.get("free_models", []),
        "presets": config.get("presets", {}),
        "stderr": stderr_t,
    }


@mcp.tool()
async def opencode_models(
    provider: str | None = None,
    free_only: bool = False,
    search: str | None = None,
    standalone: bool | None = None,
) -> dict[str, Any]:
    """Elenca i modelli disponibili in OpenCode filtrabili per provider, `free_only` o testo."""
    config = load_orchestrator_config()
    norm_provider = normalize_provider(provider, config)
    use_standalone = True if standalone is None else standalone
    live_discovery = True
    warning: str | None = None
    try:
        models = await _fetch_live_models(standalone=use_standalone)
    except Exception as exc:  # noqa: BLE001
        live_discovery = False
        warning = f"Discovery live non riuscita ({exc}); usato elenco fallback da config.json."
        models = list(config.get("free_models") or [])

    filtered: list[dict[str, Any]] = []
    providers_found: set[str] = set()
    search_low = search.strip().lower() if search and search.strip() else None

    for full_model in models:
        p, m, _ = split_model_spec(full_model)
        if p:
            providers_found.add(p)
        if norm_provider and (p or "").lower() != norm_provider.lower():
            continue
        free_flag = is_free_model(full_model, config)
        if free_only and not free_flag:
            continue
        if search_low and search_low not in full_model.lower():
            continue
        filtered.append({"id": full_model, "provider": p, "model": m, "free": free_flag})

    res: dict[str, Any] = {
        "ok": live_discovery or free_only,
        "live_discovery": live_discovery,
        "count": len(filtered),
        "providers": sorted(providers_found),
        "models": filtered,
    }
    if warning:
        res["warning"] = warning
    return res


@mcp.tool()
async def opencode_agents(standalone: bool | None = None) -> dict[str, Any]:
    """Elenca gli agent configurati in OpenCode (`opencode debug agents`)."""
    args = ["debug", "agents"]
    if True if standalone is None else standalone:
        args.append("--standalone")
    code, stdout_t, stderr_t = await _run_simple_cli(args, timeout_seconds=20)
    return {
        "ok": code == 0,
        "output": stdout_t.strip(),
        "stderr": stderr_t,
    }


@mcp.tool()
async def opencode_sessions(
    cwd: str,
    max_count: int = 20,
    standalone: bool | None = None,
) -> dict[str, Any]:
    """Elenca le sessioni OpenCode recenti nella directory `cwd`."""
    cwd_path = _validate_cwd(cwd)
    args = ["session", "list", "--format", "json", "--max-count", str(max(1, max_count))]
    if True if standalone is None else standalone:
        args.append("--standalone")
    code, stdout_t, stderr_t = await _run_simple_cli(args, cwd=cwd_path, timeout_seconds=20)
    parsed: Any = None
    if stdout_t.strip():
        try:
            parsed = json.loads(stdout_t)
        except json.JSONDecodeError:
            parsed = stdout_t.strip()
    return {
        "ok": code == 0,
        "cwd": str(cwd_path),
        "sessions": parsed,
        "stderr": stderr_t,
    }


@mcp.tool()
async def opencode_run(
    prompt: str,
    cwd: str,
    preset: str | None = None,
    provider: str | None = None,
    model: str | None = None,
    reasoning_effort: str | None = None,
    variant: str | None = None,
    free: bool | None = None,
    agent: str | None = None,
    auto_approve: bool | None = None,
    worktree: bool | str = False,
    files: list[str] | None = None,
    title: str | None = None,
    archived: bool = False,
    thinking: bool = False,
    standalone: bool | None = None,
    server_url: str | None = None,
    timeout_seconds: int | None = None,
) -> dict[str, Any]:
    """Esegue un task non interattivo tramite `opencode run --format json`."""
    if not prompt or not prompt.strip():
        raise ValueError("Il parametro `prompt` non può essere vuoto.")
    cwd_path = _validate_cwd(cwd)
    config = load_orchestrator_config()
    options = await _resolve_options_with_free_discovery(
        config=config,
        preset=preset,
        provider=provider,
        model=model,
        reasoning_effort=reasoning_effort,
        variant=variant,
        free=free,
        agent=agent,
        auto_approve=auto_approve,
        standalone=standalone,
        timeout_seconds=timeout_seconds,
    )

    effective_prompt, effective_files, tmp_prompt_path = _prepare_prompt_and_files(prompt, files)
    try:
        cli_args = build_run_args(
            prompt=effective_prompt,
            options=options,
            worktree=worktree,
            files=effective_files,
            title=title,
            archived=archived,
            thinking=thinking,
            server_url=server_url,
        )
        return await _execute_opencode_subprocess(
            cli_args=cli_args,
            cwd=cwd_path,
            timeout_seconds=options["timeout_seconds"],
            options=options,
        )
    finally:
        if tmp_prompt_path is not None:
            tmp_prompt_path.unlink(missing_ok=True)


@mcp.tool()
async def opencode_resume(
    prompt: str,
    cwd: str,
    session_id: str | None = None,
    continue_last: bool = False,
    fork: bool = False,
    preset: str | None = None,
    provider: str | None = None,
    model: str | None = None,
    reasoning_effort: str | None = None,
    variant: str | None = None,
    free: bool | None = None,
    agent: str | None = None,
    auto_approve: bool | None = None,
    worktree: bool | str = False,
    files: list[str] | None = None,
    title: str | None = None,
    archived: bool = False,
    thinking: bool = False,
    standalone: bool | None = None,
    server_url: str | None = None,
    timeout_seconds: int | None = None,
) -> dict[str, Any]:
    """Riprende o esegue il fork di una sessione OpenCode esistente (`--session` o `--continue`)."""
    if not prompt or not prompt.strip():
        raise ValueError("Il parametro `prompt` non può essere vuoto.")
    cwd_path = _validate_cwd(cwd)
    config = load_orchestrator_config()
    options = await _resolve_options_with_free_discovery(
        config=config,
        preset=preset,
        provider=provider,
        model=model,
        reasoning_effort=reasoning_effort,
        variant=variant,
        free=free,
        agent=agent,
        auto_approve=auto_approve,
        standalone=standalone,
        timeout_seconds=timeout_seconds,
    )

    effective_prompt, effective_files, tmp_prompt_path = _prepare_prompt_and_files(prompt, files)
    try:
        cli_args = build_resume_args(
            prompt=effective_prompt,
            session_id=session_id,
            continue_last=continue_last,
            fork=fork,
            options=options,
            worktree=worktree,
            files=effective_files,
            title=title,
            archived=archived,
            thinking=thinking,
            server_url=server_url,
        )
        return await _execute_opencode_subprocess(
            cli_args=cli_args,
            cwd=cwd_path,
            timeout_seconds=options["timeout_seconds"],
            options=options,
        )
    finally:
        if tmp_prompt_path is not None:
            tmp_prompt_path.unlink(missing_ok=True)


@mcp.tool()
async def opencode_review(
    cwd: str,
    prompt: str | None = None,
    uncommitted: bool = True,
    base: str | None = None,
    commit: str | None = None,
    preset: str | None = None,
    provider: str | None = None,
    model: str | None = None,
    reasoning_effort: str | None = None,
    variant: str | None = None,
    free: bool | None = None,
    agent: str | None = "plan",
    auto_approve: bool | None = True,
    standalone: bool | None = None,
    server_url: str | None = None,
    timeout_seconds: int | None = None,
) -> dict[str, Any]:
    """Esegue una code review non distruttiva tramite OpenCode (`agent='plan'` di default)."""
    if base and commit:
        raise ValueError("Specificare al più uno tra `base` e `commit`.")
    cwd_path = _validate_cwd(cwd)

    if commit and commit.strip():
        target_desc = f"del commit `{commit.strip()}` (`git show {commit.strip()}`)"
    elif base and base.strip():
        target_desc = f"rispetto al branch `{base.strip()}` (`git diff {base.strip()}...HEAD`)"
    elif uncommitted:
        target_desc = "delle modifiche non committate (`git status` e `git diff`)"
    else:
        target_desc = "del codice nella directory corrente"

    review_prompt = (
        f"Esegui una code review tecnica approfondita {target_desc} senza modificare file. "
        "Segnala bug, rischi di sicurezza, edge case, regressioni e test mancanti ordinati per severità."
    )
    if prompt and prompt.strip():
        review_prompt += f"\n\nIstruzioni aggiuntive:\n{prompt.strip()}"

    return await opencode_run(
        prompt=review_prompt,
        cwd=str(cwd_path),
        preset=preset,
        provider=provider,
        model=model,
        reasoning_effort=reasoning_effort,
        variant=variant,
        free=free,
        agent=agent,
        auto_approve=auto_approve,
        archived=True,
        standalone=standalone,
        server_url=server_url,
        timeout_seconds=timeout_seconds,
    )


@mcp.tool()
async def opencode_start(
    prompt: str,
    cwd: str,
    preset: str | None = None,
    provider: str | None = None,
    model: str | None = None,
    reasoning_effort: str | None = None,
    variant: str | None = None,
    free: bool | None = None,
    agent: str | None = None,
    auto_approve: bool | None = None,
    worktree: bool | str = False,
    files: list[str] | None = None,
    title: str | None = None,
    archived: bool = False,
    thinking: bool = False,
    standalone: bool | None = None,
    server_url: str | None = None,
    timeout_seconds: int | None = None,
) -> dict[str, Any]:
    """Avvia `opencode run` in background e restituisce subito `job_id` per orchestrazione parallela."""
    if not prompt or not prompt.strip():
        raise ValueError("Il parametro `prompt` non può essere vuoto.")
    cwd_path = _validate_cwd(cwd)
    config = load_orchestrator_config()
    options = await _resolve_options_with_free_discovery(
        config=config,
        preset=preset,
        provider=provider,
        model=model,
        reasoning_effort=reasoning_effort,
        variant=variant,
        free=free,
        agent=agent,
        auto_approve=auto_approve,
        standalone=standalone,
        timeout_seconds=timeout_seconds,
    )

    job_id = uuid.uuid4().hex[:12]
    job = OpenCodeJob(job_id=job_id, cwd=str(cwd_path), options=options)
    _JOBS[job_id] = job

    effective_prompt, effective_files, tmp_prompt_path = _prepare_prompt_and_files(prompt, files)
    cli_args = build_run_args(
        prompt=effective_prompt,
        options=options,
        worktree=worktree,
        files=effective_files,
        title=title,
        archived=archived,
        thinking=thinking,
        server_url=server_url,
    )

    def _on_event(line: str) -> None:
        parsed = parse_opencode_json([line])
        if parsed["events_count"]:
            job.events_count += parsed["events_count"]
        if parsed["last_event_type"]:
            job.last_event_type = parsed["last_event_type"]
        if parsed["session_id"] and not job.session_id:
            job.session_id = parsed["session_id"]

    def _on_process_start(proc: asyncio.subprocess.Process) -> None:
        job.process = proc

    async def _runner() -> None:
        try:
            res = await _execute_opencode_subprocess(
                cli_args=cli_args,
                cwd=cwd_path,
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
            if res.get("session_id"):
                job.session_id = res["session_id"]
        except asyncio.CancelledError:
            job.status = "cancelled"
            raise
        except Exception as exc:  # noqa: BLE001
            job.status = "failed"
            job.result = {"ok": False, "errors": [str(exc)], "resolved_options": options}
        finally:
            if tmp_prompt_path is not None:
                tmp_prompt_path.unlink(missing_ok=True)

    job.task = asyncio.create_task(_runner())
    return {
        "ok": True,
        "job_id": job_id,
        "status": job.status,
        "cwd": str(cwd_path),
        "resolved_options": options,
    }


@mcp.tool()
async def opencode_status(job_id: str) -> dict[str, Any]:
    """Restituisce lo stato live di un job avviato con `opencode_start`."""
    job = _JOBS.get(job_id)
    if not job:
        raise ValueError(f"Job '{job_id}' non trovato.")
    return _job_summary(job)


@mcp.tool()
async def opencode_result(job_id: str, wait_seconds: int = 0) -> dict[str, Any]:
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
async def opencode_cancel(job_id: str) -> dict[str, Any]:
    """Termina un job OpenCode in esecuzione."""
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
async def opencode_list_jobs() -> dict[str, Any]:
    """Elenca i job OpenCode attivi e completati nella sessione corrente del server MCP."""
    return {
        "count": len(_JOBS),
        "jobs": [_job_summary(job) for job in _JOBS.values()],
    }


def main() -> None:
    mcp.run(transport="stdio")


if __name__ == "__main__":
    main()
