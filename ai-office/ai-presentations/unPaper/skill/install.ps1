# Install script for the unpaper-deck skill (Windows PowerShell)

# Installs the customized unpaper-deck skill for the current user, into:
#   ~/.claude/skills/unpaper-deck          (Claude Code)
#   ~/.config/opencode/skills/unpaper-deck (opencode)
$ErrorActionPreference = "Stop"

$src = Join-Path $PSScriptRoot "unpaper-deck"
if (-not (Test-Path -LiteralPath (Join-Path $src "SKILL.md"))) {
    throw "skill package not found: $src"
}

$targets = @(
    (Join-Path $HOME ".claude\skills\unpaper-deck"),
    (Join-Path $HOME ".config\opencode\skills\unpaper-deck")
)

foreach ($t in $targets) {
    New-Item -ItemType Directory -Force -Path (Split-Path $t) | Out-Null
    if (Test-Path -LiteralPath $t) { Remove-Item -Recurse -Force -LiteralPath $t }
    Copy-Item -Recurse -LiteralPath $src -Destination $t
    Write-Host "installed in: $t"
}

Write-Host ""
Write-Host "Done. Restart opencode and Claude Code to load the skill."
Write-Host "Verify with: /unpaper-deck or just ask for 'a presentation'."
