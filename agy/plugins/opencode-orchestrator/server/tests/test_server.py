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
