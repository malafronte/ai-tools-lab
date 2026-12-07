from pathlib import Path
import json
import sys

import pytest

SERVER_DIR = Path(__file__).resolve().parent.parent
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

import codex_mcp_server as srv  # noqa: E402


def test_resolve_execution_options_precedence(tmp_path: Path) -> None:
    cfg_file = tmp_path / "config.json"
    cfg_file.write_text(
        json.dumps(
            {
                "default_sandbox": "read-only",
                "default_timeout_seconds": 300,
                "default_model": "gpt-5-codex",
                "presets": {
                    "deep": {
                        "model": "o3",
                        "reasoning_effort": "high",
                        "sandbox": "workspace-write",
                        "timeout_seconds": 900,
                    },
                    "local": {
                        "local_provider": "ollama",
                    },
                },
            }
        ),
        encoding="utf-8",
    )
    cfg = srv.load_orchestrator_config(cfg_file)

    opts = srv.resolve_execution_options(
        config=cfg,
        preset="deep",
        model="gpt-5.3-codex",
        reasoning_effort="xhigh",
    )
    assert opts["model"] == "gpt-5.3-codex"
    assert opts["reasoning_effort"] == "xhigh"
    assert opts["sandbox"] == "workspace-write"
    assert opts["timeout_seconds"] == 900
    assert opts["oss"] is False

    local_opts = srv.resolve_execution_options(config=cfg, preset="local")
    assert local_opts["oss"] is True
    assert local_opts["local_provider"] == "ollama"


def test_resolve_execution_options_validation(tmp_path: Path) -> None:
    cfg = srv.load_orchestrator_config(tmp_path / "missing.json")

    with pytest.raises(ValueError, match="Preset"):
        srv.resolve_execution_options(config=cfg, preset="unknown")

    with pytest.raises(ValueError, match="reasoning_effort"):
        srv.resolve_execution_options(config=cfg, reasoning_effort="ultra")

    with pytest.raises(ValueError, match="local_provider"):
        srv.resolve_execution_options(config=cfg, local_provider="vllm")

    with pytest.raises(ValueError, match="sandbox"):
        srv.resolve_execution_options(config=cfg, sandbox="invalid")


def test_build_exec_args(tmp_path: Path) -> None:
    out_file = tmp_path / "out.txt"
    opts = {
        "model": "gpt-5.3-codex",
        "reasoning_effort": "high",
        "profile": "strict",
        "oss": True,
        "local_provider": "lmstudio",
        "sandbox": "workspace-write",
        "timeout_seconds": 600,
    }
    args = srv.build_exec_args(
        output_file=out_file,
        cwd=tmp_path,
        options=opts,
        worktree=True,
        add_dirs=["extra_dir"],
        images=["shot.png"],
        output_schema="schema.json",
        search=True,
        ephemeral=True,
        skip_git_repo_check=True,
        extra_config=['foo="bar"'],
    )
    assert args[:3] == ["exec", "--json", "-o"]
    assert "-m" in args and args[args.index("-m") + 1] == "gpt-5.3-codex"
    assert 'model_reasoning_effort="high"' in args
    assert "-p" in args and args[args.index("-p") + 1] == "strict"
    assert "--oss" in args
    assert "--local-provider" in args and args[args.index("--local-provider") + 1] == "lmstudio"
    assert "--worktree" in args
    assert "--add-dir" in args
    assert "-i" in args
    assert "--output-schema" in args
    assert "--search" in args
    assert "--ephemeral" in args
    assert "--skip-git-repo-check" in args
    assert args[-1] == "-"


def test_build_resume_and_review_args(tmp_path: Path) -> None:
    out_file = tmp_path / "out.txt"
    opts = {"model": "o3", "reasoning_effort": "medium", "sandbox": "workspace-write"}

    resume_args = srv.build_resume_args(
        output_file=out_file,
        thread_id="th-123",
        last=False,
        options=opts,
    )
    assert resume_args[:4] == ["exec", "resume", "--json", "-o"]
    assert resume_args[-2:] == ["th-123", "-"]

    with pytest.raises(ValueError, match="thread_id"):
        srv.build_resume_args(output_file=out_file, thread_id=None, last=False, options=opts)

    with pytest.raises(ValueError, match="non entrambi"):
        srv.build_resume_args(output_file=out_file, thread_id="th-123", last=True, options=opts)

    review_args = srv.build_review_args(
        output_file=out_file,
        options=opts,
        prompt="Controlla bug di sicurezza",
        uncommitted=True,
    )
    assert review_args[:4] == ["exec", "review", "--json", "-o"]
    assert "--uncommitted" in review_args
    assert review_args[-1] == "-"

    with pytest.raises(ValueError, match="al più uno"):
        srv.build_review_args(
            output_file=out_file,
            options=opts,
            uncommitted=True,
            base="main",
        )


def test_parse_codex_jsonl() -> None:
    lines = [
        "non-json noise",
        json.dumps({"type": "thread.started", "thread_id": "abc-999"}),
        json.dumps({"type": "item.completed", "item": {"type": "agent_message", "text": "Fatto"}}),
        json.dumps({"type": "turn.completed", "usage": {"input_tokens": 100, "output_tokens": 25}}),
    ]
    parsed = srv.parse_codex_jsonl(lines)
    assert parsed["thread_id"] == "abc-999"
    assert parsed["usage"] == {"input_tokens": 100, "output_tokens": 25}
    assert parsed["events_count"] == 3
    assert parsed["last_event_type"] == "turn.completed"
    assert parsed["fallback_message"] == "Fatto"
    assert parsed["fatal_error"] is False


def test_parse_codex_jsonl_error() -> None:
    lines = [
        json.dumps({"type": "thread.started", "thread_id": "abc-err"}),
        json.dumps({"type": "turn.failed", "error": {"message": "Quota exceeded"}}),
    ]
    parsed = srv.parse_codex_jsonl(lines)
    assert parsed["fatal_error"] is True
    assert parsed["errors"] == ["Quota exceeded"]


def test_resolve_codex_command_fnm_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    fake_node = tmp_path / ("node.exe" if sys.platform == "win32" else "node")
    fake_node.write_text("", encoding="utf-8")
    fake_js = tmp_path / "node_modules" / "@openai" / "codex" / "bin" / "codex.js"
    fake_js.parent.mkdir(parents=True)
    fake_js.write_text("", encoding="utf-8")
    fake_cmd = tmp_path / "codex.cmd"
    fake_cmd.write_text("", encoding="utf-8")

    monkeypatch.setenv("CODEX_BIN", str(fake_cmd))
    resolved = srv.resolve_codex_command()
    assert resolved == [str(fake_node), str(fake_js)]
