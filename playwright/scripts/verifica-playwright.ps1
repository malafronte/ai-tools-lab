#Requires -Version 7
[CmdletBinding()]
param(
    [string]$PythonPath = (Join-Path $HOME '.local/share/playwright-python/.venv/Scripts/python.exe'),
    [switch]$LaunchBrowser
)

$ErrorActionPreference = 'Stop'
$issues = [System.Collections.Generic.List[string]]::new()
$cli = Get-Command playwright-cli -ErrorAction SilentlyContinue | Select-Object -First 1
$launcher = Get-Command playwright-python -ErrorAction SilentlyContinue | Select-Object -First 1
$cliVersion = $null
$pythonInfo = $null

if ($cli) {
    try {
        $versionOutput = & $cli.Source --version
        if ($LASTEXITCODE -eq 0) {
            $cliVersion = ($versionOutput -join "`n").Trim()
        } else {
            $issues.Add('Il comando playwright-cli non risponde correttamente.')
        }
    } catch {
        $issues.Add("Avvio della CLI fallito: $($_.Exception.Message)")
    }
} else {
    $issues.Add('playwright-cli non è nel PATH.')
}

if (Test-Path -LiteralPath $PythonPath -PathType Leaf) {
    $code = @'
import importlib.metadata
import json
import sys
from pathlib import Path

info = {
    "executable": sys.executable,
    "python_version": sys.version.split()[0],
    "playwright_version": None,
    "isolated": sys.prefix != sys.base_prefix,
    "chromium_executable": None,
    "chromium_installed": False,
    "browser_launch_test": "not_requested",
}
try:
    from playwright.sync_api import sync_playwright
    info["playwright_version"] = importlib.metadata.version("playwright")
    with sync_playwright() as playwright:
        executable = Path(playwright.chromium.executable_path)
        info["chromium_executable"] = str(executable)
        info["chromium_installed"] = executable.is_file()
        if sys.argv[1] == "launch":
            browser = playwright.chromium.launch(headless=True)
            try:
                page = browser.new_page()
                page.goto("about:blank")
                assert page.url == "about:blank", page.url
                info["browser_launch_test"] = "passed"
                info["browser_version"] = browser.version
            finally:
                browser.close()
except Exception as error:
    info["error"] = f"{type(error).__name__}: {error}"
print(json.dumps(info, ensure_ascii=False))
raise SystemExit(1 if "error" in info else 0)
'@
    $mode = if ($LaunchBrowser) { 'launch' } else { 'inspect' }
    try {
        $output = & $PythonPath -B -c $code $mode
        $pythonExitCode = $LASTEXITCODE
        $pythonInfo = ($output -join "`n") | ConvertFrom-Json
        if ($pythonExitCode -ne 0) {
            $issues.Add("Verifica Python/browser fallita: $($pythonInfo.error)")
        } else {
            if (-not $pythonInfo.isolated) {
                $issues.Add('Il runtime Python non risulta isolato.')
            }
            if (-not $pythonInfo.chromium_installed) {
                $issues.Add('Il Chromium richiesto dal runtime non è installato.')
            }
        }
    } catch {
        $issues.Add("Verifica del runtime fallita: $($_.Exception.Message)")
    }
} else {
    $issues.Add("Interprete Python non trovato: $PythonPath")
}

[pscustomobject]@{
    ready = ($issues.Count -eq 0)
    cli = [pscustomobject]@{ path = $cli.Source; version = $cliVersion }
    python_launcher = $launcher.Source
    python = $pythonInfo
    issues = @($issues)
} | ConvertTo-Json -Depth 5

if ($issues.Count -gt 0) { exit 1 }
