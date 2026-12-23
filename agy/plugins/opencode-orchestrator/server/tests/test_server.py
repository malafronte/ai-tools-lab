import json
from pathlib import Path
import sys

import pytest

SERVER_DIR = Path(__file__).resolve().parent.parent
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

import opencode_mcp_server as srv  # noqa: E402


def test_resolve_provider_model_variant_precedence(tmp_path: Path) -> None:
    cfg_file = tmp_path / "config.json"
    cfg_file.write_text(
        json.dumps(
            {
                "default_provider": "openai",
                "default_model": "gpt-6.2-sol",
                "default_reasoning_effort": "medium",
                "provider_aliases": {"copilot": "github-copilot"},
                "provider_defaults": {"ollama": "qwen3.5:9b"},
                "presets": {
                    "deep": {"reasoning_effort": "high"},
                },
            }
        ),
        encoding="utf-8",
    )
    cfg = srv.load_orchestrator_config(cfg_file)

    oai = srv.resolve_execution_options(
        config=cfg, provider="openai", model="gpt-6.2-sol", reasoning_effort="xhigh"
    )
    assert oai["model_spec"] == "openai/gpt-6.2-sol#xhigh"

    cop = srv.resolve_execution_options(
        config=cfg, provider="copilot", model="gpt-6.2-sol", reasoning_effort="xhigh"
    )
    assert cop["provider"] == "github-copilot"
    assert cop["model_spec"] == "github-copilot/gpt-6.2-sol#xhigh"

    full = srv.resolve_execution_options(
        config=cfg, model="github-copilot/gpt-6.2-sol#xhigh"
    )
    assert full["model_spec"] == "github-copilot/gpt-6.2-sol#xhigh"

    oll = srv.resolve_execution_options(config=cfg, provider="ollama")
    assert oll["model_spec"] == "ollama/qwen3.5:9b#medium"

    dft = srv.resolve_execution_options(config=cfg, preset="deep")
    assert dft["model_spec"] == "openai/gpt-6.2-sol#high"


def test_resolve_requires_provider_when_no_default(tmp_path: Path) -> None:
    cfg = srv.load_orchestrator_config(tmp_path / "missing.json")
    with pytest.raises(ValueError, match="senza `provider`"):
        srv.resolve_execution_options(config=cfg, model="gpt-6.2-sol")

    with pytest.raises(ValueError, match="senza `model`"):
        srv.resolve_execution_options(config=cfg, provider="openai")


def test_resolve_free_model_selection(tmp_path: Path) -> None:
    cfg_file = tmp_path / "config.json"
    cfg_file.write_text(
        json.dumps(
            {
                "free_default_provider": "opencode",
                "free_providers": ["opencode"],
                "free_model_patterns": ["-free"],
                "free_models": [
                    "opencode/preferred-free",
                    "opencode/deepseek-v4.1-flash-free",
                ],
                "presets": {"free": {"free": True}},
            }
        ),
        encoding="utf-8",
    )
    cfg = srv.load_orchestrator_config(cfg_file)

    live = [
        "openai/gpt-6.2-sol",
        "opencode/deepseek-v4.1-flash-free",
        "opencode/mimo-v2.6-flash-free",
    ]
    opts = srv.resolve_execution_options(
        config=cfg, preset="free", available_models=live
    )
    assert opts["free"] is True
    assert opts["model_spec"] == "opencode/deepseek-v4.1-flash-free"

    explicit = srv.resolve_execution_options(
        config=cfg, free=True, model="mimo-v2.6-flash-free", reasoning_effort="low"
    )
    assert explicit["model_spec"] == "opencode/mimo-v2.6-flash-free#low"

    fallback = srv.resolve_execution_options(config=cfg, free=True, available_models=None)
    assert fallback["model_spec"] == "opencode/preferred-free"


def test_build_run_and_resume_args() -> None:
    opts = {
        "model_spec": "github-copilot/gpt-6.2-sol#xhigh",
        "agent": "build",
        "auto_approve": True,
        "standalone": True,
    }
    run_args = srv.build_run_args(
        prompt="Implementa X",
        options=opts,
        worktree=True,
        files=["a.py"],
        title="Task X",
        archived=True,
        thinking=True,
    )
    assert run_args[:3] == ["run", "--format", "json"]
    assert "--model" in run_args and run_args[run_args.index("--model") + 1] == "github-copilot/gpt-6.2-sol#xhigh"
    assert "--agent" in run_args and run_args[run_args.index("--agent") + 1] == "build"
    assert "--auto" in run_args
    assert "--worktree" in run_args
    assert "--file" in run_args
    assert "--archived" in run_args
    assert "--thinking" in run_args
    assert "--standalone" in run_args
    assert run_args[-1] == "Implementa X"

    resume_args = srv.build_resume_args(
        prompt="Continua",
        session_id="ses_123",
        continue_last=False,
        fork=True,
        options=opts,
        worktree="feat-a",
    )
    assert "--session" in resume_args and resume_args[resume_args.index("--session") + 1] == "ses_123"
    assert "--fork" in resume_args
    assert "--worktree=feat-a" in resume_args

    with pytest.raises(ValueError, match="session_id"):
        srv.build_resume_args(
            prompt="x", session_id=None, continue_last=False, fork=False, options=opts
        )


def test_parse_opencode_json() -> None:
    lines = [
        json.dumps({"type": "step_start", "sessionID": "ses_abc", "part": {"sessionID": "ses_abc"}}),
        json.dumps({"type": "reasoning", "sessionID": "ses_abc", "part": {"text": "Thinking..."}}),
        json.dumps({"type": "tool_use", "sessionID": "ses_abc", "part": {"tool": "read"}}),
        json.dumps({"type": "text", "sessionID": "ses_abc", "part": {"text": "Risultato finale"}}),
        json.dumps(
            {
                "type": "step_finish",
                "sessionID": "ses_abc",
                "part": {
                    "cost": 0.0025,
                    "tokens": {"input": 100, "output": 20, "reasoning": 10, "cache": {"read": 5, "write": 0}},
                },
            }
        ),
    ]
    parsed = srv.parse_opencode_json(lines)
    assert parsed["session_id"] == "ses_abc"
    assert parsed["final_message"] == "Risultato finale"
    assert parsed["reasoning"] == "Thinking..."
    assert parsed["tool_calls_count"] == 1
    assert parsed["events_count"] == 5
    assert parsed["usage"]["cost"] == 0.0025
    assert parsed["usage"]["tokens"]["input"] == 100
    assert parsed["errors"] == []


def test_resolve_opencode_command_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    fake_exe = tmp_path / "opencode.exe"
    fake_exe.write_text("", encoding="utf-8")
    monkeypatch.setenv("OPENCODE_BIN", str(fake_exe))
    assert srv.resolve_opencode_command() == [str(fake_exe)]


def test_api_helpers_and_permissions(tmp_path: Path) -> None:
    assert srv.normalize_command_name("/review") == "review"
    assert srv.normalize_command_name("  init  ") == "init"
    with pytest.raises(ValueError, match="vuoto"):
        srv.normalize_command_name("  /  ")

    spaced_dir = tmp_path / "my repo"
    spaced_dir.mkdir()
    loc_path = srv.build_api_location_path("/api/command", spaced_dir)
    assert loc_path.startswith("/api/command?location[directory]=")
    assert "my%20repo" in loc_path
    assert "&location[directory]=" in srv.build_api_location_path("/api/skill?foo=1", spaced_dir)

    cli_args = srv.build_api_cli_args(
        "post",
        "/api/session",
        data={"title": "Test"},
        server_url="http://127.0.0.1:4096",
    )
    assert cli_args[:4] == ["api", "--server", "http://127.0.0.1:4096", "--data"]
    assert cli_args[-2:] == ["POST", "/api/session"]

    assert srv.build_model_ref({"provider": "openai", "model": "gpt-6.2-sol", "variant": "xhigh"}) == {
        "providerID": "openai",
        "id": "gpt-6.2-sol",
        "variant": "xhigh",
    }
    assert srv.build_model_ref({"provider": None, "model": "x"}) is None

    plan_perms = srv.build_session_permissions(agent="plan", auto_approve=True)
    assert plan_perms is not None
    assert {"action": "edit", "resource": "*", "effect": "deny"} in plan_perms
    assert {"action": "question", "resource": "*", "effect": "deny"} in plan_perms
    build_perms = srv.build_session_permissions(agent="build", auto_approve=True)
    assert build_perms == [
        {"action": "*", "resource": "*", "effect": "allow"},
        {"action": "question", "resource": "*", "effect": "deny"},
    ]
    assert srv.build_session_permissions(agent="plan", auto_approve=False) is None

    f = tmp_path / "note.txt"
    f.write_text("hi", encoding="utf-8")
    attachments = srv.build_api_file_attachments(["note.txt", "file:///tmp/x.py"], tmp_path)
    assert attachments[0]["uri"].startswith("file:///")
    assert attachments[1]["uri"] == "file:///tmp/x.py"


def test_parse_opencode_api_messages() -> None:
    messages = [
        {"id": "m0", "type": "assistant", "content": [{"type": "text", "text": "Vecchio"}]},
        {"id": "m1", "type": "user", "content": [{"type": "text", "text": "/review HEAD"}]},
        {
            "id": "m2",
            "type": "assistant",
            "content": [
                {"type": "reasoning", "text": "Analizzo diff"},
                {"type": "tool", "name": "bash"},
                {"type": "text", "text": "Parte 1."},
            ],
            "cost": 0.001,
            "tokens": {"input": 50, "output": 10, "reasoning": 5, "cache": {"read": 2, "write": 1}},
        },
        {
            "id": "m3",
            "type": "assistant",
            "content": [{"type": "text", "text": "Parte 2."}],
            "cost": 0.002,
            "tokens": {"input": 30, "output": 15, "reasoning": 0, "cache": {"read": 0, "write": 0}},
        },
        {"id": "m4", "type": "idle", "outcome": "succeeded"},
    ]
    parsed = srv.parse_opencode_api_messages(messages, ignore_message_ids={"m0"})
    assert parsed["final_message"] == "Parte 1.\n\nParte 2."
    assert parsed["reasoning"] == "Analizzo diff"
    assert parsed["tool_calls_count"] == 1
    assert parsed["events_count"] == 4
    assert parsed["outcome"] == "succeeded"
    assert parsed["usage"] == {
        "cost": 0.003,
        "tokens": {"input": 80, "output": 25, "reasoning": 5, "cache_read": 2, "cache_write": 1},
    }
    assert parsed["errors"] == []


@pytest.mark.asyncio
async def test_api_discovery_tools_and_warmup(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[list[str]] = []

    async def fake_simple_cli(args: list[str], *, cwd: Path | None = None, timeout_seconds: int = 45):
        calls.append(args)
        target = args[-1]
        if target.startswith("/api/command"):
            if len([c for c in calls if c[-1].startswith("/api/command")]) == 1:
                return 0, json.dumps({"location": {"directory": str(tmp_path)}, "data": []}), ""
            return 0, json.dumps({"location": {"directory": str(tmp_path)}, "data": [{"name": "review"}]}), ""
        if target.startswith("/api/skill"):
            return (
                0,
                json.dumps(
                    {
                        "location": {"directory": str(tmp_path)},
                        "data": [
                            {
                                "id": "correttore-verifiche",
                                "name": "correttore-verifiche",
                                "description": "Corregge verifiche",
                                "autoinvoke": True,
                                "path": "/skills/correttore/SKILL.md",
                                "content": "BODY",
                            },
                            {
                                "id": "md2pdf",
                                "name": "md2pdf",
                                "description": "Genera PDF",
                                "autoinvoke": False,
                                "path": "/skills/md2pdf/SKILL.md",
                                "content": "PDF",
                            },
                        ],
                    }
                ),
                "",
            )
        if target.startswith("/api/plugin"):
            return 0, json.dumps({"location": {"directory": str(tmp_path)}, "data": [{"id": "p1"}]}), ""
        if target.startswith("/api/rpc/my-plug/ping"):
            return 0, json.dumps({"output": {"pong": True}}), ""
        raise AssertionError(f"Unexpected call: {args}")

    monkeypatch.setattr(srv, "_run_simple_cli", fake_simple_cli)

    cmds = await srv.opencode_commands(str(tmp_path))
    assert cmds["ok"] is True
    assert cmds["count"] == 1
    assert cmds["commands"][0]["name"] == "review"

    skills_filtered = await srv.opencode_skills(str(tmp_path), include_content=False, search="verifiche")
    assert skills_filtered["ok"] is True
    assert skills_filtered["count"] == 1
    assert "content" not in skills_filtered["skills"][0]

    skills_full = await srv.opencode_skills(str(tmp_path), include_content=True)
    assert skills_full["count"] == 2
    assert skills_full["skills"][0]["content"] == "BODY"

    plugs = await srv.opencode_plugins(str(tmp_path))
    assert plugs["ok"] is True and plugs["count"] == 1

    rpc = await srv.opencode_plugin_rpc("my-plug", "ping", str(tmp_path), input_data={"x": 1})
    assert rpc["ok"] is True
    assert rpc["output"] == {"pong": True}


@pytest.mark.asyncio
async def test_opencode_command_and_timeout_interrupt(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    recorded: list[tuple[str, str, dict[str, Any] | None]] = []

    async def fake_api(
        method: str,
        path: str,
        *,
        cwd: Path | None = None,
        data: dict[str, Any] | None = None,
        server_url: str | None = None,
        timeout_seconds: int = 45,
    ):
        recorded.append((method, path, data))
        if method == "POST" and path == "/api/session":
            return 0, {"data": {"id": "ses_cmd_1"}}, "", ""
        if method == "POST" and path == "/api/session/ses_cmd_1/command":
            return 0, None, "", ""
        if method == "POST" and path == "/api/experimental/session/ses_cmd_1/wait":
            return 0, None, "", ""
        if method == "GET" and path.startswith("/api/session/ses_cmd_1/message"):
            return (
                0,
                {
                    "data": [
                        {"id": "m1", "type": "assistant", "content": [{"type": "text", "text": "Finding A"}]},
                        {"id": "m2", "type": "idle", "outcome": "succeeded"},
                    ],
                    "cursor": {"next": None},
                },
                "",
                "",
            )
        if method == "GET" and path == "/api/session/ses_cmd_1":
            return 0, {"data": {"id": "ses_cmd_1", "outcome": "succeeded"}}, "", ""
        if method == "PATCH" and path == "/api/session/ses_cmd_1":
            return 0, None, "", ""
        raise AssertionError(f"Unexpected API call: {method} {path}")

    monkeypatch.setattr(srv, "_run_opencode_api", fake_api)

    res = await srv.opencode_command(
        command="/review",
        arguments="HEAD~1",
        cwd=str(tmp_path),
        provider="openai",
        model="gpt-6.2-sol",
        reasoning_effort="high",
        agent="plan",
        archived=True,
    )
    assert res["ok"] is True
    assert res["transport"] == "api"
    assert res["command"] == "review"
    assert res["session_id"] == "ses_cmd_1"
    assert res["final_message"] == "Finding A"
    assert any(m == "PATCH" and p == "/api/session/ses_cmd_1" and d == {"archived": True} for m, p, d in recorded)

    async def fake_api_timeout(
        method: str,
        path: str,
        *,
        cwd: Path | None = None,
        data: dict[str, Any] | None = None,
        server_url: str | None = None,
        timeout_seconds: int = 45,
    ):
        recorded.append((method, path, data))
        if method == "POST" and path == "/api/session":
            return 0, {"data": {"id": "ses_to"}}, "", ""
        if method == "POST" and path == "/api/session/ses_to/command":
            return 0, None, "", ""
        if method == "POST" and path == "/api/experimental/session/ses_to/wait":
            raise TimeoutError("wait timed out")
        if method == "POST" and path == "/api/session/ses_to/interrupt":
            return 0, None, "", ""
        if method == "GET" and path.startswith("/api/session/ses_to/message"):
            return 0, {"data": [], "cursor": {"next": None}}, "", ""
        if method == "GET" and path == "/api/session/ses_to":
            return 0, {"data": {"id": "ses_to"}}, "", ""
        return 0, None, "", ""

    recorded.clear()
    monkeypatch.setattr(srv, "_run_opencode_api", fake_api_timeout)
    res_to = await srv.opencode_command(command="review", cwd=str(tmp_path), timeout_seconds=5)
    assert res_to["ok"] is False
    assert res_to["timed_out"] is True
    assert any(m == "POST" and p == "/api/session/ses_to/interrupt" for m, p, _ in recorded)


@pytest.mark.asyncio
async def test_opencode_run_and_review_routing(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    api_calls: list[dict[str, Any]] = []
    cli_calls: list[list[str]] = []

    async def fake_api_turn(**kwargs: Any) -> dict[str, Any]:
        api_calls.append(kwargs)
        return {
            "ok": True,
            "exit_code": 0,
            "timed_out": False,
            "duration_seconds": 0.1,
            "session_id": "ses_api",
            "final_message": "Review OK",
            "reasoning": None,
            "usage": None,
            "events_count": 1,
            "tool_calls_count": 0,
            "last_event_type": "idle",
            "outcome": "succeeded",
            "errors": [],
            "stderr": "",
            "resolved_options": kwargs["options"],
            "cwd": str(kwargs["cwd"]),
            "transport": "api",
            "command": kwargs.get("command"),
            "skills": kwargs.get("skills") or [],
        }

    async def fake_subprocess(**kwargs: Any) -> dict[str, Any]:
        cli_calls.append(kwargs["cli_args"])
        return {
            "ok": True,
            "exit_code": 0,
            "timed_out": False,
            "duration_seconds": 0.1,
            "session_id": "ses_cli",
            "final_message": "Custom review OK",
            "reasoning": None,
            "usage": None,
            "events_count": 1,
            "tool_calls_count": 0,
            "last_event_type": "step_finish",
            "errors": [],
            "stderr": "",
            "resolved_options": kwargs["options"],
            "cwd": str(kwargs["cwd"]),
        }

    monkeypatch.setattr(srv, "_execute_opencode_api_turn", fake_api_turn)
    monkeypatch.setattr(srv, "_execute_opencode_subprocess", fake_subprocess)

    # Default mode="command" -> routes to API /review
    r1 = await srv.opencode_review(cwd=str(tmp_path), commit="HEAD~1")
    assert r1["transport"] == "api"
    assert api_calls[-1]["command"] == "review"
    assert api_calls[-1]["prompt_text"] == "HEAD~1"

    # PR target in mode="command"
    r2 = await srv.opencode_review(cwd=str(tmp_path), pr="#42")
    assert r2["ok"] is True
    assert api_calls[-1]["prompt_text"] == "#42"

    # mode="custom" without skills -> routes to CLI subprocess
    r3 = await srv.opencode_review(cwd=str(tmp_path), mode="custom", base="main")
    assert r3["final_message"] == "Custom review OK"
    assert "--agent" in cli_calls[-1] and "plan" in cli_calls[-1]

    # Mutual exclusion check
    with pytest.raises(ValueError, match="al più uno"):
        await srv.opencode_review(cwd=str(tmp_path), base="main", commit="HEAD")

    # opencode_run with skills routes to API
    r4 = await srv.opencode_run(prompt="Applica", cwd=str(tmp_path), skills=["md2pdf"])
    assert r4["transport"] == "api"
    assert api_calls[-1]["skills"] == ["md2pdf"]

    # opencode_run without prompt/command/skills raises
    with pytest.raises(ValueError, match="Specificare"):
        await srv.opencode_run(prompt="", cwd=str(tmp_path))


def test_resolve_multi_segment_openrouter_models(tmp_path: Path) -> None:
    cfg_file = tmp_path / "config.json"
    cfg_file.write_text(
        json.dumps(
            {
                "presets": {
                    "or-flash": {
                        "provider": "openrouter",
                        "model": "~deepseek/deepseek-flash-latest",
                        "reasoning_effort": "high",
                    }
                }
            }
        ),
        encoding="utf-8",
    )
    cfg = srv.load_orchestrator_config(cfg_file)

    r1 = srv.resolve_execution_options(
        config=cfg,
        provider="openrouter",
        model="~deepseek/deepseek-flash-latest",
        reasoning_effort="high",
    )
    assert r1["provider"] == "openrouter"
    assert r1["model"] == "~deepseek/deepseek-flash-latest"
    assert r1["model_spec"] == "openrouter/~deepseek/deepseek-flash-latest#high"

    r2 = srv.resolve_execution_options(
        config=cfg,
        provider="openrouter",
        model="deepseek/deepseek-v4.1-flash#max",
    )
    assert r2["provider"] == "openrouter"
    assert r2["model"] == "deepseek/deepseek-v4.1-flash"
    assert r2["model_spec"] == "openrouter/deepseek/deepseek-v4.1-flash#max"

    r3 = srv.resolve_execution_options(
        config=cfg,
        provider="openrouter",
        model="openrouter/~deepseek/deepseek-flash-latest#high",
    )
    assert r3["provider"] == "openrouter"
    assert r3["model"] == "~deepseek/deepseek-flash-latest"
    assert r3["model_spec"] == "openrouter/~deepseek/deepseek-flash-latest#high"

    r4 = srv.resolve_execution_options(config=cfg, preset="or-flash")
    assert r4["provider"] == "openrouter"
    assert r4["model"] == "~deepseek/deepseek-flash-latest"
    assert r4["model_spec"] == "openrouter/~deepseek/deepseek-flash-latest#high"

    r5 = srv.resolve_execution_options(config=cfg, preset="or-flash", model="openai/gpt-6.2-sol")
    assert r5["provider"] == "openai"
    assert r5["model"] == "gpt-6.2-sol"
    assert r5["model_spec"] == "openai/gpt-6.2-sol#high"

    r6 = srv.resolve_execution_options(
        config=cfg,
        free=True,
        provider="openrouter",
        model="deepseek/deepseek-r1:free",
    )
    assert r6["provider"] == "openrouter"
    assert r6["model"] == "deepseek/deepseek-r1:free"
    assert r6["model_spec"] == "openrouter/deepseek/deepseek-r1:free"

    cfg_default = srv.load_orchestrator_config(tmp_path / "missing.json")
    cfg_default["default_provider"] = "openrouter"
    cfg_default["default_model"] = "~deepseek/deepseek-flash-latest"
    r7 = srv.resolve_execution_options(config=cfg_default)
    assert r7["provider"] == "openrouter"
    assert r7["model"] == "~deepseek/deepseek-flash-latest"
    assert r7["model_spec"] == "openrouter/~deepseek/deepseek-flash-latest"


@pytest.mark.asyncio
async def test_execute_subprocess_handles_lines_over_64kb(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    script = (
        "import json, sys; "
        "sys.stdout.write(json.dumps({'type': 'text', 'sessionID': 'ses_big', 'part': {'text': 'A' * 150000}}) + '\\n'); "
        "sys.stderr.write('E' * 100000 + '\\n'); "
        "sys.stdout.flush(); sys.stderr.flush()"
    )
    monkeypatch.setattr(srv, "resolve_opencode_command", lambda: [sys.executable, "-c"])
    res = await srv._execute_opencode_subprocess(
        cli_args=[script],
        cwd=tmp_path,
        timeout_seconds=15,
        options={"model_spec": "openrouter/~deepseek/deepseek-flash-latest#low"},
    )
    assert res["ok"] is True
    assert res["session_id"] == "ses_big"
    assert len(res["final_message"]) == 150000
    assert res["errors"] == []
