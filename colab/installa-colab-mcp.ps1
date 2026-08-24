<#
.SYNOPSIS
    Installa (o ripara) il server MCP `colab-mcp` in un venv Python 3.13
    dedicato su Windows, con l'invocazione che evita il problema
    "SRE module mismatch" degli shim uv.

.DESCRIPTION
    Idempotente: se il venv esiste lo riusa; se `colab-mcp` è già installato
    lo aggiorna. Alla fine stampa:
      - il comando da usare nella config MCP di opencode (il python del venv,
        NON uvx e NON colab-mcp.exe);
      - il frammento JSON da incollare in ~/.config/opencode/opencode.json.

    Perché serve questo script (vedi colab/mcp-colab.md §2):
      - `uvx git+https://github.com/googlecolab/colab-mcp` e l'entry point
        `colab-mcp.exe` generano su Windows `AssertionError: SRE module
        mismatch` (lo shim esegue un Python la cui stdlib non combacia);
      - la via che funziona è eseguire il python del venv direttamente:
        `python.exe -c "from colab_mcp import main; main()"`.

.PARAMETER VenvDir
    Percorso del venv. Default: "$env:USERPROFILE\.local\colab-mcp-venv".

.PARAMETER SkipVerify
    Salta la verifica di import (utile in scripting non interattivo).

.EXAMPLE
    .\installa-colab-mcp.ps1

    Crea/aggiorna il venv e l'installazione, poi stampa comando e config.
#>
[CmdletBinding()]
param(
    [string]$VenvDir = (Join-Path $env:USERPROFILE ".local\colab-mcp-venv"),
    [switch]$SkipVerify
)

$ErrorActionPreference = "Stop"

Write-Host "== Installazione colab-mcp (Windows, venv Python 3.13) =="

# 1) prerequisito: uv
if (-not (Get-Command uv -ErrorAction SilentlyContinue)) {
    Write-Error "uv non trovato nel PATH. Installa uv (https://docs.astral.sh/uv/) e riprova."
}

$Python = Join-Path $VenvDir "Scripts\python.exe"
Write-Host ("Venv : {0}" -f $VenvDir)

# 2) venv Python 3.13 (idempotente)
if (-not (Test-Path -LiteralPath $Python)) {
    Write-Host "Creo il venv con Python 3.13..."
    uv venv --python 3.13 $VenvDir
} else {
    Write-Host "Venv gia' presente, lo riuso."
}

# 3) installazione/aggiornamento colab-mcp (da git, come collaudato)
Write-Host "Installo/aggiorno colab-mcp dal repository git..."
uv pip install --python $Python "git+https://github.com/googlecolab/colab-mcp"

# 4) verifica import
if (-not $SkipVerify) {
    Write-Host "Verifica import colab_mcp..."
    & $Python -c "import colab_mcp; print('OK ->', colab_mcp.__file__)"
}

# 5) output: comando + config opencode
Write-Host ""
Write-Host "== Comando per la config MCP di opencode =="
Write-Host ("  `"{0}`" -c `"from colab_mcp import main; main()`"" -f $Python)
Write-Host ""
Write-Host "== Frammento JSON per ~/.config/opencode/opencode.json (sezione mcp) =="
$json = @{
    type = "local"
    command = @($Python, "-c", "from colab_mcp import main; main()")
    enabled = $true
} | ConvertTo-Json -Depth 4
Write-Host ("`"colab-mcp`": {0}" -f $json)
Write-Host ""
Write-Host "Attenzione: NON usare uvx o colab-mcp.exe (shim rotti su Windows)."
Write-Host "Dopo la modifica della config, riavviare opencode."