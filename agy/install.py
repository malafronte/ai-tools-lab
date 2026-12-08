#!/usr/bin/env python3
"""Cross-platform installer for Antigravity orchestrator plugins.

Installs `codex-orchestrator`, `opencode-orchestrator`, or both into
`~/.gemini/config/plugins/` (or a custom target directory), creates each
server's isolated Python environment with `uv sync`, runs unit tests, and
validates the installed plugin with `agy plugin validate --strict`.
"""

from __future__ import annotations

import argparse
from pathlib import Path
import shutil
import subprocess
import sys

REPO_ROOT = Path(__file__).resolve().parent
PLUGINS_SRC = REPO_ROOT / "plugins"
SKILLS_SRC = REPO_ROOT / "skills"
AVAILABLE_PLUGINS = ("codex-orchestrator", "opencode-orchestrator")
AVAILABLE_SKILLS = ("review",)
IGNORE_PATTERNS = shutil.ignore_patterns(
    ".venv",
    "__pycache__",
    "*.pyc",
    ".pytest_cache",
    ".ruff_cache",
    "*.egg-info",
)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Install Antigravity orchestrator plugins (Codex / OpenCode)."
    )
    parser.add_argument(
        "--plugin",
        choices=["all", "none", *AVAILABLE_PLUGINS],
        default="all",
        help="Plugin to install (default: all).",
    )
    parser.add_argument(
        "--skill",
        choices=["all", "none", *AVAILABLE_SKILLS],
        default="all",
        help="Standalone skill to install into ~/.gemini/config/skills/ (default: all).",
    )
    parser.add_argument(
        "--target",
        type=Path,
        default=Path.home() / ".gemini" / "config" / "plugins",
        help="Target Antigravity plugins directory (default: ~/.gemini/config/plugins).",
    )
    parser.add_argument(
        "--skills-target",
        type=Path,
        default=Path.home() / ".gemini" / "config" / "skills",
        help="Target Antigravity skills directory (default: ~/.gemini/config/skills).",
    )
    parser.add_argument(
        "--overwrite-config",
        action="store_true",
        help="Overwrite an existing config.json in the target plugin directory.",
    )
    parser.add_argument(
        "--skip-tests",
        action="store_true",
        help="Skip running pytest after uv sync.",
    )
    parser.add_argument(
        "--skip-validate",
        action="store_true",
        help="Skip running `agy plugin validate --strict`.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Print planned actions without writing files or running commands.",
    )
    return parser.parse_args()


def _run(cmd: list[str], *, dry_run: bool) -> int:
    print(f"  $ {' '.join(cmd)}")
    if dry_run:
        return 0
    completed = subprocess.run(cmd, check=False)
    return completed.returncode


def check_prerequisites(selected: list[str]) -> str:
    uv_bin = shutil.which("uv")
    if not uv_bin:
        print(
            "[ERRORE] `uv` non trovato nel PATH. Installa uv: https://docs.astral.sh/uv/",
            file=sys.stderr,
        )
        sys.exit(1)

    if "codex-orchestrator" in selected and not shutil.which("codex"):
        print("[AVVISO] `codex` CLI non rilevato nel PATH (necessario a runtime per codex-orchestrator).")
    if "opencode-orchestrator" in selected and not shutil.which("opencode"):
        print("[AVVISO] `opencode` CLI non rilevato nel PATH (necessario a runtime per opencode-orchestrator).")
    return uv_bin


def install_plugin(
    name: str,
    *,
    target_root: Path,
    uv_bin: str,
    overwrite_config: bool,
    skip_tests: bool,
    skip_validate: bool,
    dry_run: bool,
) -> bool:
    src = PLUGINS_SRC / name
    dst = target_root / name
    if not src.is_dir():
        print(f"[ERRORE] Sorgente plugin non trovata: {src}", file=sys.stderr)
        return False

    print(f"\n=== Installazione `{name}` -> {dst} ===")
    preserved_config: bytes | None = None
    dst_config = dst / "config.json"
    if dst_config.is_file() and not overwrite_config:
        preserved_config = dst_config.read_bytes()
        print("  Preservo `config.json` esistente (usa --overwrite-config per sostituirlo).")

    if not dry_run:
        target_root.mkdir(parents=True, exist_ok=True)
        shutil.copytree(src, dst, dirs_exist_ok=True, ignore=IGNORE_PATTERNS)
        if preserved_config is not None:
            dst_config.write_bytes(preserved_config)
    else:
        print(f"  [dry-run] Copierei {src} -> {dst}")

    server_dir = dst / "server"
    if _run([uv_bin, "sync", "--project", str(server_dir)], dry_run=dry_run) != 0:
        print(f"[ERRORE] `uv sync` fallito per {name}.", file=sys.stderr)
        return False

    if not skip_tests:
        test_file = server_dir / "tests" / "test_server.py"
        if _run(
            [
                uv_bin,
                "run",
                "--directory",
                str(server_dir),
                "pytest",
                "-p",
                "no:cacheprovider",
                str(test_file),
                "-v",
            ],
            dry_run=dry_run,
        ) != 0:
            print(f"[ERRORE] Test unitari falliti per {name}.", file=sys.stderr)
            return False

    if not skip_validate:
        agy_bin = shutil.which("agy")
        if agy_bin:
            if _run([agy_bin, "plugin", "validate", "--strict", str(dst)], dry_run=dry_run) != 0:
                print(f"[ERRORE] `agy plugin validate --strict` fallito per {name}.", file=sys.stderr)
                return False
        else:
            print("  [AVVISO] `agy` CLI non trovato nel PATH: salto validazione automatica.")

    return True


def install_skill(
    name: str,
    *,
    target_root: Path,
    dry_run: bool,
) -> bool:
    src = SKILLS_SRC / name
    dst = target_root / name
    skill_md = src / "SKILL.md"
    if not src.is_dir() or not skill_md.is_file():
        print(f"[ERRORE] Sorgente skill non valida: {src}", file=sys.stderr)
        return False

    print(f"\n=== Installazione skill `{name}` -> {dst} ===")
    if not dry_run:
        target_root.mkdir(parents=True, exist_ok=True)
        shutil.copytree(src, dst, dirs_exist_ok=True, ignore=IGNORE_PATTERNS)
        installed_md = dst / "SKILL.md"
        text = installed_md.read_text(encoding="utf-8")
        if not text.startswith("---") or "name:" not in text or "description:" not in text:
            print(f"[ERRORE] Frontmatter YAML non valido in {installed_md}", file=sys.stderr)
            return False
    else:
        print(f"  [dry-run] Copierei {src} -> {dst}")

    return True


def main() -> int:
    args = parse_args()
    if args.plugin == "none":
        selected_plugins: list[str] = []
    elif args.plugin == "all":
        selected_plugins = list(AVAILABLE_PLUGINS)
    else:
        selected_plugins = [args.plugin]

    if args.skill == "none":
        selected_skills: list[str] = []
    elif args.skill == "all":
        selected_skills = list(AVAILABLE_SKILLS)
    else:
        selected_skills = [args.skill]

    target_root = args.target.expanduser().resolve()
    skills_root = args.skills_target.expanduser().resolve()

    if not selected_plugins and not selected_skills:
        print("Nessun plugin o skill selezionato da installare.")
        return 0

    uv_bin = check_prerequisites(selected_plugins) if selected_plugins else ""
    ok_all = True
    for name in selected_plugins:
        if not install_plugin(
            name,
            target_root=target_root,
            uv_bin=uv_bin,
            overwrite_config=args.overwrite_config,
            skip_tests=args.skip_tests,
            skip_validate=args.skip_validate,
            dry_run=args.dry_run,
        ):
            ok_all = False

    for skill_name in selected_skills:
        if not install_skill(
            skill_name,
            target_root=skills_root,
            dry_run=args.dry_run,
        ):
            ok_all = False

    if not ok_all:
        return 1

    print("\n=== Installazione completata ===")
    print("Ricarica Antigravity o avvia una nuova conversazione per usare i componenti installati.")
    if selected_plugins:
        print("Permessi MCP UI consigliati (Settings > General > Global Permissions > MCP Tools):")
        for name in selected_plugins:
            print(f"  - {name}_{name}/*")
    if selected_skills:
        print("Skill standalone installate (invocabili in chat con `/<nome>`):")
        for skill_name in selected_skills:
            print(f"  - /{skill_name} -> {skills_root / skill_name / 'SKILL.md'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
