"""Local stdio MCP wrapper for OpenCode CLI (`opencode run`).

Exposes synchronous and asynchronous tools so Antigravity can act as an
orchestrator delegating implementation, multi-turn follow-ups, code reviews,
and parallel worktree jobs to OpenCode CLI with full control over provider,
model, reasoning/variant (`provider/model#variant`), free-model selection,
agents, and Git worktrees.
"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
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
from urllib.parse import quote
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
STREAM_READ_CHUNK_BYTES = 65_536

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


def _split_model_with_provider(
    model_spec: str | None,
    known_provider: str | None,
    config: dict[str, Any],
) -> tuple[str | None, str | None, str | None]:
    """Split a model spec while preserving multi-segment IDs when `known_provider` is set.

    When `known_provider` is known (e.g. `openrouter`), values like
    `~deepseek/deepseek-flash-latest` or `deepseek/deepseek-v4.1-flash` keep their
    namespace segment instead of treating the prefix before `/` as a provider ID.
    A redundant leading `<known_provider>/` prefix is stripped cleanly.
    """
    if not model_spec or not model_spec.strip():
        return None, None, None
    if not known_provider:
        return split_model_spec(model_spec)

    raw = model_spec.strip()
    variant: str | None = None
    if "#" in raw:
        raw, var_part = raw.rsplit("#", 1)
        variant = var_part.strip() or None
    if "/" in raw:
        head, tail = raw.split("/", 1)
        norm_head = normalize_provider(head, config)
        if norm_head and norm_head.lower() == known_provider.lower():
            return norm_head, tail.strip() or None, variant
        return None, raw.strip() or None, variant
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

    resolved_free = bool(free) if free is not None else bool(preset_data.get("free", False))

    explicit_provider = normalize_provider(provider, config)
    preset_prov = normalize_provider(preset_data.get("provider"), config)
    default_prov = normalize_provider(config.get("default_provider"), config)
    known_provider = explicit_provider or (preset_prov if model is None else None)
    parsed_prov, parsed_model, parsed_variant = _split_model_with_provider(
        raw_model_arg, known_provider, config
    )
    parsed_prov = normalize_provider(parsed_prov, config)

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
            cfg_prov, cfg_model, cfg_var = _split_model_with_provider(
                config.get("default_model"), resolved_provider or default_prov, config
            )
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


def normalize_command_name(command: str) -> str:
    """Normalize a slash command name (strip whitespace and optional leading `/`)."""
    cleaned = (command or "").strip()
    if cleaned.startswith("/"):
        cleaned = cleaned[1:].strip()
    if not cleaned:
        raise ValueError("Il parametro `command` non può essere vuoto.")
    return cleaned


def build_api_location_path(path: str, cwd: Path | None = None) -> str:
    """Append `location[directory]=<cwd>` as a URL-encoded query parameter."""
    if cwd is None:
        return path
    sep = "&" if "?" in path else "?"
    encoded_dir = quote(str(cwd), safe="")
    return f"{path}{sep}location[directory]={encoded_dir}"


def build_api_cli_args(
    method: str,
    path: str,
    *,
    data: dict[str, Any] | None = None,
    server_url: str | None = None,
) -> list[str]:
    """Build CLI arguments for `opencode api` against the shared or explicit server."""
    args: list[str] = ["api"]
    if server_url and server_url.strip():
        args.extend(["--server", server_url.strip()])
    if data is not None:
        args.extend(["--data", json.dumps(data, ensure_ascii=False)])
    args.extend([method.strip().upper(), path])
    return args


def build_session_permissions(*, agent: str | None, auto_approve: bool) -> list[dict[str, str]] | None:
    """Build non-interactive permission rules for headless API v2 sessions."""
    if not auto_approve:
        return None
    if (agent or "").strip().lower() == "plan":
        return [
            {"action": "*", "resource": "*", "effect": "allow"},
            {"action": "read", "resource": "*.env", "effect": "deny"},
            {"action": "read", "resource": "*.env.*", "effect": "deny"},
            {"action": "read", "resource": "*.env.example", "effect": "allow"},
            {"action": "edit", "resource": "*", "effect": "deny"},
            {"action": "question", "resource": "*", "effect": "deny"},
            {"action": "browser", "resource": "*", "effect": "deny"},
        ]
    return [
        {"action": "*", "resource": "*", "effect": "allow"},
        {"action": "question", "resource": "*", "effect": "deny"},
    ]


def build_model_ref(options: dict[str, Any]) -> dict[str, str] | None:
    """Convert resolved `provider`/`model`/`variant` into an API v2 `Model.Ref`."""
    provider = options.get("provider")
    model = options.get("model")
    if not (provider and model):
        return None
    ref: dict[str, str] = {"providerID": str(provider), "id": str(model)}
    if options.get("variant"):
        ref["variant"] = str(options["variant"])
    return ref


def build_api_file_attachments(files: list[str] | None, cwd: Path) -> list[dict[str, str]]:
    """Convert local file paths into API v2 `PromptInput.FileAttachment` objects."""
    attachments: list[dict[str, str]] = []
    for raw in files or []:
        cleaned = str(raw or "").strip()
        if not cleaned:
            continue
        if cleaned.startswith(("file://", "data:", "media:")):
            attachments.append({"uri": cleaned})
            continue
        candidate = Path(cleaned).expanduser()
        if not candidate.is_absolute():
            candidate = cwd / candidate
        attachments.append({"uri": candidate.resolve().as_uri()})
    return attachments


def parse_opencode_api_messages(
    messages: list[dict[str, Any]],
    *,
    session_info: dict[str, Any] | None = None,
    ignore_message_ids: set[str] | None = None,
) -> dict[str, Any]:
    """Extract final text, reasoning, usage, tool count, outcome, and errors from API v2 messages."""
    ignored = ignore_message_ids or set()
    message_texts: list[str] = []
    reasoning_parts: list[str] = []
    errors: list[str] = []
    events_count = 0
    tool_calls_count = 0
    last_event_type: str | None = None
    outcome: str | None = None
    total_cost = 0.0
    tokens_total = {"input": 0, "output": 0, "reasoning": 0, "cache_read": 0, "cache_write": 0}
    has_usage = False

    for msg in messages:
        if not isinstance(msg, dict):
            continue
        msg_id = msg.get("id")
        if isinstance(msg_id, str) and msg_id in ignored:
            continue

        events_count += 1
        msg_type = msg.get("type")
        if isinstance(msg_type, str):
            last_event_type = msg_type

        if msg_type == "assistant":
            content = msg.get("content") if isinstance(msg.get("content"), list) else []
            per_msg_text: list[str] = []
            for block in content:
                if not isinstance(block, dict):
                    continue
                btype = block.get("type")
                if btype == "text":
                    txt = block.get("text")
                    if isinstance(txt, str) and txt:
                        per_msg_text.append(txt)
                elif btype == "reasoning":
                    rtxt = block.get("text")
                    if isinstance(rtxt, str) and rtxt:
                        reasoning_parts.append(rtxt)
                elif btype == "tool":
                    tool_calls_count += 1
            joined_msg = "".join(per_msg_text).strip()
            if joined_msg:
                message_texts.append(joined_msg)

            if isinstance(msg.get("cost"), (int, float)):
                total_cost += float(msg["cost"])
                has_usage = True
            tokens = msg.get("tokens")
            if isinstance(tokens, dict):
                has_usage = True
                tokens_total["input"] += int(tokens.get("input", 0) or 0)
                tokens_total["output"] += int(tokens.get("output", 0) or 0)
                tokens_total["reasoning"] += int(tokens.get("reasoning", 0) or 0)
                cache = tokens.get("cache") if isinstance(tokens.get("cache"), dict) else {}
                tokens_total["cache_read"] += int(cache.get("read", 0) or 0)
                tokens_total["cache_write"] += int(cache.get("write", 0) or 0)

            err_obj = msg.get("error")
            if isinstance(err_obj, dict):
                err_msg = err_obj.get("message") or json.dumps(err_obj)
                errors.append(str(err_msg))
            elif err_obj:
                errors.append(str(err_obj))

        elif msg_type == "idle":
            msg_outcome = msg.get("outcome")
            if isinstance(msg_outcome, str) and msg_outcome:
                outcome = msg_outcome
            err_obj = msg.get("error")
            if isinstance(err_obj, dict):
                err_msg = err_obj.get("message") or json.dumps(err_obj)
                errors.append(str(err_msg))
            elif err_obj:
                errors.append(str(err_obj))

    if not has_usage and isinstance(session_info, dict):
        s_cost = session_info.get("cost")
        s_tokens = session_info.get("tokens")
        if isinstance(s_cost, (int, float)):
            total_cost = float(s_cost)
            has_usage = True
        if isinstance(s_tokens, dict):
            has_usage = True
            tokens_total["input"] = int(s_tokens.get("input", 0) or 0)
            tokens_total["output"] = int(s_tokens.get("output", 0) or 0)
            tokens_total["reasoning"] = int(s_tokens.get("reasoning", 0) or 0)
            cache = s_tokens.get("cache") if isinstance(s_tokens.get("cache"), dict) else {}
            tokens_total["cache_read"] = int(cache.get("read", 0) or 0)
            tokens_total["cache_write"] = int(cache.get("write", 0) or 0)

    if outcome is None and isinstance(session_info, dict) and isinstance(session_info.get("outcome"), str):
        outcome = session_info["outcome"]

    if outcome in {"failed", "interrupted"} and not errors:
        errors.append(f"Sessione terminata con outcome `{outcome}`.")

    usage = {"cost": round(total_cost, 6), "tokens": tokens_total} if has_usage else None
    return {
        "final_message": "\n\n".join(message_texts).strip(),
        "reasoning": "\n".join(reasoning_parts).strip() or None,
        "usage": usage,
        "events_count": events_count,
        "tool_calls_count": tool_calls_count,
        "last_event_type": last_event_type,
        "outcome": outcome,
        "errors": errors,
    }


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


async def _iter_stream_lines(stream: asyncio.StreamReader) -> AsyncIterator[bytes]:
    """Yield lines from an asyncio StreamReader without the 64 KiB readline limit."""
    buffer = bytearray()
    while True:
        chunk = await stream.read(STREAM_READ_CHUNK_BYTES)
        if not chunk:
            if buffer:
                yield bytes(buffer)
            break
        buffer.extend(chunk)
        while True:
            newline_idx = buffer.find(b"\n")
            if newline_idx == -1:
                break
            yield bytes(buffer[: newline_idx + 1])
            del buffer[: newline_idx + 1]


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
        async for raw in _iter_stream_lines(proc.stdout):
            line = raw.decode("utf-8", errors="replace")
            stdout_lines.append(line)
            if on_event is not None:
                on_event(line)

    async def _read_stderr() -> None:
        assert proc.stderr is not None
        async for raw in _iter_stream_lines(proc.stderr):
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


def _extract_api_error_message(payload: Any, stdout_text: str, stderr_text: str, code: int) -> str:
    if isinstance(payload, dict):
        if isinstance(payload.get("message"), str) and payload["message"]:
            return payload["message"]
        err = payload.get("error")
        if isinstance(err, dict) and isinstance(err.get("message"), str) and err["message"]:
            return err["message"]
        if isinstance(err, str) and err:
            return err
    for text in (stdout_text.strip(), stderr_text.strip()):
        if text:
            return text.splitlines()[-1]
    return f"opencode api terminato con codice {code}"


async def _run_opencode_api(
    method: str,
    path: str,
    *,
    cwd: Path | None = None,
    data: dict[str, Any] | None = None,
    server_url: str | None = None,
    timeout_seconds: int = 45,
) -> tuple[int, Any, str, str]:
    """Invoke `opencode api` and parse JSON payload if present."""
    cli_args = build_api_cli_args(method, path, data=data, server_url=server_url)
    code, stdout_text, stderr_text = await _run_simple_cli(
        cli_args,
        cwd=cwd,
        timeout_seconds=timeout_seconds,
    )
    payload: Any = None
    stripped = stdout_text.strip()
    if stripped:
        try:
            payload = json.loads(stripped)
        except json.JSONDecodeError:
            payload = stripped
    return code, payload, stdout_text, stderr_text


async def _list_api_collection_with_warmup(
    path: str,
    cwd: Path,
    *,
    server_url: str | None = None,
    attempts: int = 3,
    delay_seconds: float = 0.6,
    timeout_seconds: int = 45,
) -> tuple[int, Any, str, str]:
    """Query a location-scoped API v2 collection, retrying briefly if cold location returns `[]`."""
    full_path = build_api_location_path(path, cwd)
    last_result: tuple[int, Any, str, str] = (1, None, "", "")
    for attempt in range(max(1, attempts)):
        last_result = await _run_opencode_api(
            "GET",
            full_path,
            cwd=cwd,
            server_url=server_url,
            timeout_seconds=timeout_seconds,
        )
        code, payload, _, _ = last_result
        if code != 0:
            return last_result
        items = payload.get("data") if isinstance(payload, dict) else None
        if isinstance(items, list) and len(items) > 0:
            return last_result
        if attempt + 1 < attempts:
            await asyncio.sleep(delay_seconds)
    return last_result


async def _fetch_session_messages(
    session_id: str,
    *,
    cwd: Path,
    server_url: str | None = None,
    timeout_seconds: int = 45,
) -> tuple[list[dict[str, Any]], list[str]]:
    """Fetch all messages in a session in ascending order, following pagination cursors."""
    collected: list[dict[str, Any]] = []
    errors: list[str] = []
    cursor: str | None = None

    for _ in range(100):
        if cursor:
            path = f"/api/session/{session_id}/message?limit=100&cursor={quote(cursor, safe='')}"
        else:
            path = f"/api/session/{session_id}/message?limit=100&order=asc"
        code, payload, stdout_t, stderr_t = await _run_opencode_api(
            "GET",
            path,
            cwd=cwd,
            server_url=server_url,
            timeout_seconds=timeout_seconds,
        )
        if code != 0 or not isinstance(payload, dict):
            errors.append(_extract_api_error_message(payload, stdout_t, stderr_t, code))
            break
        batch = payload.get("data")
        if isinstance(batch, list):
            collected.extend(m for m in batch if isinstance(m, dict))
        cursor_obj = payload.get("cursor")
        next_cursor = cursor_obj.get("next") if isinstance(cursor_obj, dict) else None
        if not isinstance(next_cursor, str) or not next_cursor:
            break
        cursor = next_cursor

    return collected, errors


async def _resolve_latest_session_id(
    cwd: Path,
    *,
    server_url: str | None = None,
    timeout_seconds: int = 45,
) -> str:
    """Resolve the most recent session ID for `cwd` via `GET /api/session`."""
    encoded_dir = quote(str(cwd), safe="")
    path = f"/api/session?directory={encoded_dir}&limit=1&order=desc"
    code, payload, stdout_t, stderr_t = await _run_opencode_api(
        "GET",
        path,
        cwd=cwd,
        server_url=server_url,
        timeout_seconds=timeout_seconds,
    )
    if code != 0 or not isinstance(payload, dict):
        raise RuntimeError(_extract_api_error_message(payload, stdout_t, stderr_t, code))
    sessions = payload.get("data")
    if not isinstance(sessions, list) or not sessions:
        raise ValueError(f"Nessuna sessione recente trovata per `{cwd}`.")
    sid = sessions[0].get("id") if isinstance(sessions[0], dict) else None
    if not isinstance(sid, str) or not sid:
        raise RuntimeError("Risposta `GET /api/session` priva di `id` valido.")
    return sid


async def _execute_opencode_api_turn(
    *,
    cwd: Path,
    options: dict[str, Any],
    prompt_text: str = "",
    command: str | None = None,
    skills: list[str] | None = None,
    files: list[str] | None = None,
    session_id: str | None = None,
    fork: bool = False,
    title: str | None = None,
    archived: bool = False,
    worktree: bool | str = False,
    server_url: str | None = None,
    explicit_agent: bool = False,
    explicit_model: bool = False,
) -> dict[str, Any]:
    """Execute a headless command, skill-augmented prompt, or skill activation via OpenCode v2 HTTP API."""
    if options.get("standalone"):
        raise ValueError(
            "L'esecuzione headless di comandi (`/review`, ecc.) e skill via OpenCode v2 API richiede "
            "`standalone=False` (servizio condiviso) oppure `server_url` esplicito."
        )
    if worktree:
        raise ValueError(
            "`worktree` non è supportato insieme a `command` o `skills` via API v2; "
            "usa `opencode_run`/`opencode_start` senza `command`/`skills` oppure crea prima il worktree."
        )

    cleaned_skills = [str(s).strip() for s in (skills or []) if str(s).strip()]
    cmd_name = normalize_command_name(command) if command is not None else None
    if cmd_name is None and not prompt_text.strip() and not cleaned_skills:
        raise ValueError("Specificare almeno uno tra `prompt`, `command` o `skills`.")

    start_time = time.monotonic()
    timeout_seconds = int(options["timeout_seconds"])
    model_ref = build_model_ref(options)
    permissions = build_session_permissions(
        agent=options.get("agent"),
        auto_approve=bool(options.get("auto_approve", True)),
    )
    file_attachments = build_api_file_attachments(files, cwd)
    skill_attachments = [{"id": sid} for sid in cleaned_skills]

    active_session_id = session_id.strip() if isinstance(session_id, str) and session_id.strip() else None
    ignored_ids: set[str] = set()
    stderr_parts: list[str] = []

    if active_session_id is None:
        create_body: dict[str, Any] = {"location": {"directory": str(cwd)}}
        if title and title.strip():
            create_body["title"] = title.strip()
        if options.get("agent"):
            create_body["agent"] = str(options["agent"])
        if model_ref is not None:
            create_body["model"] = model_ref
        if permissions is not None:
            create_body["permissions"] = permissions

        code, payload, stdout_t, stderr_t = await _run_opencode_api(
            "POST",
            "/api/session",
            cwd=cwd,
            data=create_body,
            server_url=server_url,
            timeout_seconds=45,
        )
        if stderr_t:
            stderr_parts.append(stderr_t)
        if code != 0 or not isinstance(payload, dict) or not isinstance(payload.get("data"), dict):
            err = _extract_api_error_message(payload, stdout_t, stderr_t, code)
            return {
                "ok": False,
                "exit_code": code,
                "timed_out": False,
                "duration_seconds": round(time.monotonic() - start_time, 2),
                "session_id": None,
                "final_message": "",
                "reasoning": None,
                "usage": None,
                "events_count": 0,
                "tool_calls_count": 0,
                "last_event_type": None,
                "outcome": "failed",
                "errors": [err],
                "stderr": _clean_stderr("\n".join(stderr_parts)),
                "resolved_options": options,
                "cwd": str(cwd),
                "transport": "api",
                "command": cmd_name,
                "skills": cleaned_skills,
            }
        active_session_id = str(payload["data"]["id"])
    else:
        if fork:
            code, payload, stdout_t, stderr_t = await _run_opencode_api(
                "POST",
                f"/api/session/{active_session_id}/fork",
                cwd=cwd,
                data={},
                server_url=server_url,
                timeout_seconds=45,
            )
            if stderr_t:
                stderr_parts.append(stderr_t)
            if code != 0 or not isinstance(payload, dict) or not isinstance(payload.get("data"), dict):
                err = _extract_api_error_message(payload, stdout_t, stderr_t, code)
                return {
                    "ok": False,
                    "exit_code": code,
                    "timed_out": False,
                    "duration_seconds": round(time.monotonic() - start_time, 2),
                    "session_id": active_session_id,
                    "final_message": "",
                    "reasoning": None,
                    "usage": None,
                    "events_count": 0,
                    "tool_calls_count": 0,
                    "last_event_type": None,
                    "outcome": "failed",
                    "errors": [err],
                    "stderr": _clean_stderr("\n".join(stderr_parts)),
                    "resolved_options": options,
                    "cwd": str(cwd),
                    "transport": "api",
                    "command": cmd_name,
                    "skills": cleaned_skills,
                }
            active_session_id = str(payload["data"]["id"])

        prior_msgs, _ = await _fetch_session_messages(
            active_session_id,
            cwd=cwd,
            server_url=server_url,
            timeout_seconds=45,
        )
        ignored_ids = {str(m["id"]) for m in prior_msgs if isinstance(m.get("id"), str)}

        if explicit_agent and options.get("agent"):
            await _run_opencode_api(
                "POST",
                f"/api/session/{active_session_id}/agent",
                cwd=cwd,
                data={"agent": str(options["agent"])},
                server_url=server_url,
                timeout_seconds=30,
            )
        if explicit_model and model_ref is not None:
            await _run_opencode_api(
                "POST",
                f"/api/session/{active_session_id}/model",
                cwd=cwd,
                data={"model": model_ref},
                server_url=server_url,
                timeout_seconds=30,
            )

    dispatch_code = 0
    dispatch_payload: Any = None
    dispatch_stdout = ""
    dispatch_stderr = ""

    if cmd_name is not None:
        cmd_body: dict[str, Any] = {
            "name": cmd_name,
            "text": prompt_text.strip(),
        }
        if file_attachments:
            cmd_body["files"] = file_attachments
        if skill_attachments:
            cmd_body["skills"] = skill_attachments

        dispatch_code, dispatch_payload, dispatch_stdout, dispatch_stderr = await _run_opencode_api(
            "POST",
            f"/api/session/{active_session_id}/command",
            cwd=cwd,
            data=cmd_body,
            server_url=server_url,
            timeout_seconds=45,
        )
        if dispatch_code != 0 and "404" in f"{dispatch_stdout}\n{dispatch_stderr}":
            await _list_api_collection_with_warmup(
                "/api/command",
                cwd,
                server_url=server_url,
                attempts=3,
                delay_seconds=0.5,
            )
            dispatch_code, dispatch_payload, dispatch_stdout, dispatch_stderr = await _run_opencode_api(
                "POST",
                f"/api/session/{active_session_id}/command",
                cwd=cwd,
                data=cmd_body,
                server_url=server_url,
                timeout_seconds=45,
            )
    elif prompt_text.strip():
        prompt_body: dict[str, Any] = {"text": prompt_text}
        if file_attachments:
            prompt_body["files"] = file_attachments
        if skill_attachments:
            prompt_body["skills"] = skill_attachments
        dispatch_code, dispatch_payload, dispatch_stdout, dispatch_stderr = await _run_opencode_api(
            "POST",
            f"/api/session/{active_session_id}/prompt",
            cwd=cwd,
            data=prompt_body,
            server_url=server_url,
            timeout_seconds=45,
        )
    else:
        for idx, sid in enumerate(cleaned_skills):
            dispatch_code, dispatch_payload, dispatch_stdout, dispatch_stderr = await _run_opencode_api(
                "POST",
                f"/api/experimental/session/{active_session_id}/skill",
                cwd=cwd,
                data={"id": sid, "resume": idx == len(cleaned_skills) - 1},
                server_url=server_url,
                timeout_seconds=45,
            )
            if dispatch_code != 0:
                break

    if dispatch_stderr:
        stderr_parts.append(dispatch_stderr)

    if dispatch_code != 0:
        err = _extract_api_error_message(dispatch_payload, dispatch_stdout, dispatch_stderr, dispatch_code)
        if archived:
            await _run_opencode_api(
                "PATCH",
                f"/api/session/{active_session_id}",
                cwd=cwd,
                data={"archived": True},
                server_url=server_url,
                timeout_seconds=15,
            )
        return {
            "ok": False,
            "exit_code": dispatch_code,
            "timed_out": False,
            "duration_seconds": round(time.monotonic() - start_time, 2),
            "session_id": active_session_id,
            "final_message": "",
            "reasoning": None,
            "usage": None,
            "events_count": 0,
            "tool_calls_count": 0,
            "last_event_type": None,
            "outcome": "failed",
            "errors": [err],
            "stderr": _clean_stderr("\n".join(stderr_parts)),
            "resolved_options": options,
            "cwd": str(cwd),
            "transport": "api",
            "command": cmd_name,
            "skills": cleaned_skills,
        }

    timed_out = False
    wait_code = 0
    wait_err: str | None = None
    try:
        wait_code, wait_payload, wait_stdout, wait_stderr = await _run_opencode_api(
            "POST",
            f"/api/experimental/session/{active_session_id}/wait",
            cwd=cwd,
            server_url=server_url,
            timeout_seconds=timeout_seconds,
        )
        if wait_stderr:
            stderr_parts.append(wait_stderr)
        if wait_code != 0:
            wait_err = _extract_api_error_message(wait_payload, wait_stdout, wait_stderr, wait_code)
    except TimeoutError:
        timed_out = True
        try:
            await _run_opencode_api(
                "POST",
                f"/api/session/{active_session_id}/interrupt",
                cwd=cwd,
                server_url=server_url,
                timeout_seconds=15,
            )
        except Exception:  # noqa: BLE001
            pass

    messages, msg_errors = await _fetch_session_messages(
        active_session_id,
        cwd=cwd,
        server_url=server_url,
        timeout_seconds=45,
    )
    _, info_payload, _, _ = await _run_opencode_api(
        "GET",
        f"/api/session/{active_session_id}",
        cwd=cwd,
        server_url=server_url,
        timeout_seconds=30,
    )
    session_info = info_payload.get("data") if isinstance(info_payload, dict) else None

    parsed = parse_opencode_api_messages(
        messages,
        session_info=session_info if isinstance(session_info, dict) else None,
        ignore_message_ids=ignored_ids,
    )

    if archived:
        try:
            await _run_opencode_api(
                "PATCH",
                f"/api/session/{active_session_id}",
                cwd=cwd,
                data={"archived": True},
                server_url=server_url,
                timeout_seconds=15,
            )
        except Exception:  # noqa: BLE001
            pass

    errors = list(parsed["errors"])
    errors.extend(msg_errors)
    if wait_err and wait_err not in errors:
        errors.append(wait_err)
    if timed_out:
        errors.append(f"Timeout raggiunto dopo {timeout_seconds}s.")

    exit_code = 124 if timed_out else (0 if wait_code == 0 and not errors else (wait_code or 1))
    ok = (not timed_out) and (wait_code == 0) and (len(errors) == 0)

    return {
        "ok": ok,
        "exit_code": exit_code,
        "timed_out": timed_out,
        "duration_seconds": round(time.monotonic() - start_time, 2),
        "session_id": active_session_id,
        "final_message": parsed["final_message"],
        "reasoning": parsed["reasoning"],
        "usage": parsed["usage"],
        "events_count": parsed["events_count"],
        "tool_calls_count": parsed["tool_calls_count"],
        "last_event_type": parsed["last_event_type"],
        "outcome": parsed["outcome"],
        "errors": errors,
        "stderr": _clean_stderr("\n".join(stderr_parts)),
        "resolved_options": options,
        "cwd": str(cwd),
        "transport": "api",
        "command": cmd_name,
        "skills": cleaned_skills,
    }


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
async def opencode_commands(
    cwd: str,
    server_url: str | None = None,
) -> dict[str, Any]:
    """Elenca i comandi slash registrati in OpenCode per `cwd` (es. `review`, `init`, `goal`)."""
    cwd_path = _validate_cwd(cwd)
    code, payload, stdout_t, stderr_t = await _list_api_collection_with_warmup(
        "/api/command",
        cwd_path,
        server_url=server_url,
    )
    if code != 0 or not isinstance(payload, dict):
        return {
            "ok": False,
            "cwd": str(cwd_path),
            "count": 0,
            "commands": [],
            "error": _extract_api_error_message(payload, stdout_t, stderr_t, code),
            "stderr": stderr_t,
        }
    commands = payload.get("data") if isinstance(payload.get("data"), list) else []
    return {
        "ok": True,
        "cwd": str(cwd_path),
        "count": len(commands),
        "commands": commands,
        "stderr": stderr_t,
    }


@mcp.tool()
async def opencode_skills(
    cwd: str,
    include_content: bool = False,
    search: str | None = None,
    server_url: str | None = None,
) -> dict[str, Any]:
    """Elenca le skill OpenCode disponibili per `cwd`, filtrabili opzionalmente per `search`."""
    cwd_path = _validate_cwd(cwd)
    code, payload, stdout_t, stderr_t = await _list_api_collection_with_warmup(
        "/api/skill",
        cwd_path,
        server_url=server_url,
    )
    if code != 0 or not isinstance(payload, dict):
        return {
            "ok": False,
            "cwd": str(cwd_path),
            "count": 0,
            "skills": [],
            "error": _extract_api_error_message(payload, stdout_t, stderr_t, code),
            "stderr": stderr_t,
        }

    raw_skills = payload.get("data") if isinstance(payload.get("data"), list) else []
    search_low = search.strip().lower() if search and search.strip() else None
    filtered: list[dict[str, Any]] = []
    for item in raw_skills:
        if not isinstance(item, dict):
            continue
        haystack = " ".join(
            str(item.get(k) or "") for k in ("id", "name", "description", "path")
        ).lower()
        if search_low and search_low not in haystack:
            continue
        entry: dict[str, Any] = {
            "id": item.get("id"),
            "name": item.get("name"),
            "description": item.get("description"),
            "autoinvoke": item.get("autoinvoke"),
            "path": item.get("path"),
        }
        if include_content:
            entry["content"] = item.get("content")
        filtered.append(entry)

    return {
        "ok": True,
        "cwd": str(cwd_path),
        "count": len(filtered),
        "skills": filtered,
        "stderr": stderr_t,
    }


@mcp.tool()
async def opencode_plugins(
    cwd: str,
    server_url: str | None = None,
) -> dict[str, Any]:
    """Elenca i plugin OpenCode attivi per `cwd` (`GET /api/plugin`)."""
    cwd_path = _validate_cwd(cwd)
    path = build_api_location_path("/api/plugin", cwd_path)
    code, payload, stdout_t, stderr_t = await _run_opencode_api(
        "GET",
        path,
        cwd=cwd_path,
        server_url=server_url,
    )
    if code != 0 or not isinstance(payload, dict):
        return {
            "ok": False,
            "cwd": str(cwd_path),
            "count": 0,
            "plugins": [],
            "error": _extract_api_error_message(payload, stdout_t, stderr_t, code),
            "stderr": stderr_t,
        }
    plugins = payload.get("data") if isinstance(payload.get("data"), list) else []
    return {
        "ok": True,
        "cwd": str(cwd_path),
        "count": len(plugins),
        "plugins": plugins,
        "stderr": stderr_t,
    }


@mcp.tool()
async def opencode_plugin_rpc(
    rpc_id: str,
    method: str,
    cwd: str,
    input_data: Any = None,
    server_url: str | None = None,
    timeout_seconds: int | None = None,
) -> dict[str, Any]:
    """Invoca un metodo RPC esposto da un plugin OpenCode (`POST /api/rpc/{rpc_id}/{method}`)."""
    cleaned_rpc = (rpc_id or "").strip()
    cleaned_method = (method or "").strip()
    if not cleaned_rpc:
        raise ValueError("Il parametro `rpc_id` non può essere vuoto.")
    if not cleaned_method:
        raise ValueError("Il parametro `method` non può essere vuoto.")

    cwd_path = _validate_cwd(cwd)
    config = load_orchestrator_config()
    resolved_timeout = (
        int(timeout_seconds)
        if timeout_seconds is not None
        else int(config.get("default_timeout_seconds", 600))
    )
    if resolved_timeout <= 0:
        raise ValueError("timeout_seconds deve essere maggiore di 0.")

    path = build_api_location_path(
        f"/api/rpc/{quote(cleaned_rpc, safe='')}/{quote(cleaned_method, safe='')}",
        cwd_path,
    )
    body: dict[str, Any] = {"input": input_data} if input_data is not None else {}
    code, payload, stdout_t, stderr_t = await _run_opencode_api(
        "POST",
        path,
        cwd=cwd_path,
        data=body,
        server_url=server_url,
        timeout_seconds=resolved_timeout,
    )
    if code != 0:
        return {
            "ok": False,
            "cwd": str(cwd_path),
            "rpc_id": cleaned_rpc,
            "method": cleaned_method,
            "output": None,
            "error": _extract_api_error_message(payload, stdout_t, stderr_t, code),
            "stderr": stderr_t,
        }
    output = payload.get("output") if isinstance(payload, dict) and "output" in payload else payload
    return {
        "ok": True,
        "cwd": str(cwd_path),
        "rpc_id": cleaned_rpc,
        "method": cleaned_method,
        "output": output,
        "stderr": stderr_t,
    }


@mcp.tool()
async def opencode_command(
    command: str,
    cwd: str,
    arguments: str = "",
    session_id: str | None = None,
    skills: list[str] | None = None,
    files: list[str] | None = None,
    preset: str | None = None,
    provider: str | None = None,
    model: str | None = None,
    reasoning_effort: str | None = None,
    variant: str | None = None,
    free: bool | None = None,
    agent: str | None = None,
    auto_approve: bool | None = None,
    title: str | None = None,
    archived: bool = False,
    server_url: str | None = None,
    timeout_seconds: int | None = None,
) -> dict[str, Any]:
    """Esegue in modalità headless uno slash command OpenCode (es. `review`, `init`, `goal`) via API v2."""
    cmd_name = normalize_command_name(command)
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
        standalone=False,
        timeout_seconds=timeout_seconds,
    )
    return await _execute_opencode_api_turn(
        cwd=cwd_path,
        options=options,
        prompt_text=arguments,
        command=cmd_name,
        skills=skills,
        files=files,
        session_id=session_id,
        title=title,
        archived=archived,
        server_url=server_url,
        explicit_agent=agent is not None,
        explicit_model=any(x is not None for x in (provider, model, preset, free)),
    )


@mcp.tool()
async def opencode_run(
    prompt: str = "",
    cwd: str = ".",
    command: str | None = None,
    skills: list[str] | None = None,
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
    """Esegue un task non interattivo (`opencode run`) o un comando/skill headless via API v2."""
    cleaned_skills = [str(s).strip() for s in (skills or []) if str(s).strip()]
    has_command = command is not None and bool(command.strip())
    if not has_command and not cleaned_skills and (not prompt or not prompt.strip()):
        raise ValueError("Specificare `prompt`, oppure `command` / `skills`.")
    if command is not None and not has_command:
        raise ValueError("Il parametro `command` non può essere vuoto.")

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

    if has_command or cleaned_skills:
        return await _execute_opencode_api_turn(
            cwd=cwd_path,
            options=options,
            prompt_text=prompt,
            command=command,
            skills=cleaned_skills,
            files=files,
            title=title,
            archived=archived,
            worktree=worktree,
            server_url=server_url,
            explicit_agent=agent is not None,
            explicit_model=any(x is not None for x in (provider, model, preset, free)),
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
    prompt: str = "",
    cwd: str = ".",
    session_id: str | None = None,
    continue_last: bool = False,
    fork: bool = False,
    command: str | None = None,
    skills: list[str] | None = None,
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
    """Riprende o esegue il fork di una sessione OpenCode esistente (CLI o comando/skill API v2)."""
    cleaned_skills = [str(s).strip() for s in (skills or []) if str(s).strip()]
    has_command = command is not None and bool(command.strip())
    if not has_command and not cleaned_skills and (not prompt or not prompt.strip()):
        raise ValueError("Specificare `prompt`, oppure `command` / `skills`.")
    if command is not None and not has_command:
        raise ValueError("Il parametro `command` non può essere vuoto.")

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

    if has_command or cleaned_skills:
        if not continue_last and not (session_id and session_id.strip()):
            raise ValueError("Specificare `session_id` oppure impostare `continue_last=True`.")
        if continue_last and session_id and session_id.strip():
            raise ValueError("Specificare `session_id` oppure `continue_last=True`, non entrambi.")
        target_session_id = (
            await _resolve_latest_session_id(cwd_path, server_url=server_url)
            if continue_last
            else session_id.strip()
        )
        return await _execute_opencode_api_turn(
            cwd=cwd_path,
            options=options,
            prompt_text=prompt,
            command=command,
            skills=cleaned_skills,
            files=files,
            session_id=target_session_id,
            fork=fork,
            title=title,
            archived=archived,
            worktree=worktree,
            server_url=server_url,
            explicit_agent=agent is not None,
            explicit_model=any(x is not None for x in (provider, model, preset, free)),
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
    pr: str | None = None,
    target: str | None = None,
    mode: str = "command",
    skills: list[str] | None = None,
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
    """Esegue una code review non distruttiva tramite OpenCode (`mode='command'` usa `/review` nativo; `mode='custom'` usa un prompt)."""
    norm_mode = (mode or "command").strip().lower()
    if norm_mode not in {"command", "custom"}:
        raise ValueError("Il parametro `mode` deve essere `'command'` oppure `'custom'`.")

    explicit_targets = [
        name
        for name, val in (("target", target), ("pr", pr), ("base", base), ("commit", commit))
        if val and str(val).strip()
    ]
    if len(explicit_targets) > 1:
        raise ValueError("Specificare al più uno tra `target`, `pr`, `base` e `commit`.")

    cwd_path = _validate_cwd(cwd)

    if norm_mode == "command":
        if target and target.strip():
            review_arg = target.strip()
        elif pr and pr.strip():
            review_arg = pr.strip()
        elif commit and commit.strip():
            review_arg = commit.strip()
        elif base and base.strip():
            review_arg = base.strip()
        else:
            review_arg = ""

        if prompt and prompt.strip():
            review_arg = f"{review_arg}\n\n{prompt.strip()}" if review_arg else prompt.strip()

        return await opencode_run(
            prompt=review_arg,
            cwd=str(cwd_path),
            command="review",
            skills=skills,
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

    if target and target.strip():
        target_desc = f"per `{target.strip()}`"
    elif pr and pr.strip():
        target_desc = f"della pull request `{pr.strip()}` (`gh pr view {pr.strip()}` e `gh pr diff {pr.strip()}`)"
    elif commit and commit.strip():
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
        skills=skills,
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
    prompt: str = "",
    cwd: str = ".",
    command: str | None = None,
    skills: list[str] | None = None,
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
    """Avvia `opencode run` (o comando/skill API v2) in background e restituisce subito `job_id`."""
    cleaned_skills = [str(s).strip() for s in (skills or []) if str(s).strip()]
    has_command = command is not None and bool(command.strip())
    if not has_command and not cleaned_skills and (not prompt or not prompt.strip()):
        raise ValueError("Specificare `prompt`, oppure `command` / `skills`.")
    if command is not None and not has_command:
        raise ValueError("Il parametro `command` non può essere vuoto.")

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

    if (has_command or cleaned_skills) and options.get("standalone"):
        raise ValueError(
            "L'esecuzione headless di comandi (`/review`, ecc.) e skill via OpenCode v2 API richiede "
            "`standalone=False` (servizio condiviso) oppure `server_url` esplicito."
        )
    if (has_command or cleaned_skills) and worktree:
        raise ValueError(
            "`worktree` non è supportato insieme a `command` o `skills` via API v2."
        )

    job_id = uuid.uuid4().hex[:12]
    job = OpenCodeJob(job_id=job_id, cwd=str(cwd_path), options=options)
    _JOBS[job_id] = job

    if has_command or cleaned_skills:
        async def _api_runner() -> None:
            try:
                res = await _execute_opencode_api_turn(
                    cwd=cwd_path,
                    options=options,
                    prompt_text=prompt,
                    command=command,
                    skills=cleaned_skills,
                    files=files,
                    title=title,
                    archived=archived,
                    worktree=worktree,
                    server_url=server_url,
                    explicit_agent=agent is not None,
                    explicit_model=any(x is not None for x in (provider, model, preset, free)),
                )
                job.result = res
                if job.status != "cancelled":
                    if res.get("timed_out"):
                        job.status = "timed_out"
                    elif res.get("ok"):
                        job.status = "completed"
                    else:
                        job.status = "failed"
                if res.get("session_id"):
                    job.session_id = res["session_id"]
                job.events_count = int(res.get("events_count") or 0)
                if res.get("last_event_type"):
                    job.last_event_type = res["last_event_type"]
            except asyncio.CancelledError:
                job.status = "cancelled"
                raise
            except Exception as exc:  # noqa: BLE001
                job.status = "failed"
                job.result = {"ok": False, "errors": [str(exc)], "resolved_options": options}

        job.task = asyncio.create_task(_api_runner())
        return {
            "ok": True,
            "job_id": job_id,
            "status": job.status,
            "cwd": str(cwd_path),
            "resolved_options": options,
        }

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
