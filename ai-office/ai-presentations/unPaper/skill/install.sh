#!/usr/bin/env bash
# Install script for the unpaper-deck skill (macOS/Linux)
# Installs the customized unpaper-deck skill for the current user, into:
#   ~/.claude/skills/unpaper-deck          (Claude Code)
#   ~/.config/opencode/skills/unpaper-deck (opencode)
set -euo pipefail

src="$(cd "$(dirname "$0")" && pwd)/unpaper-deck"
if [ ! -f "$src/SKILL.md" ]; then
    echo "skill package not found: $src" >&2
    exit 1
fi

for t in "$HOME/.claude/skills/unpaper-deck" "$HOME/.config/opencode/skills/unpaper-deck"; do
    mkdir -p "$(dirname "$t")"
    rm -rf "$t"
    cp -R "$src" "$t"
    echo "installed in: $t"
done

echo ""
echo "Done. Restart opencode and Claude Code to load the skill."
echo "Verify with: /unpaper-deck or just ask for 'a presentation'."
