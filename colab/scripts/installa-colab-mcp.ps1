<#
.SYNOPSIS
    Installa (o ripara) il server MCP `colab-mcp` in un venv Python 3.13
    dedicato su Windows, evitando l'errore "SRE module mismatch" degli shim uv.

.DESCRIPTION
    Idempotente: se il venv esiste lo riusa; se `colab-mcp` è già installato
    lo aggiorna. Alla fine stampa:
      - il comando da usare nella config MCP di OpenCode v2 (`python.exe -c ...`);
      - il frammento JSON pronto per ~/.config/opencode/opencode.json (`mcp.servers`).

.PARAMETER VenvDir
    Percorso del venv. Default: "$env:USERPROFILE\.local\colab-mcp-venv".

.PARAMETER SkipVerify
    Salta la verifica di import finale.
#>
[CmdletBinding()]
param(
    [string]$VenvDir = (Join-Path $env:USERPROFILE ".local\colab-mcp-venv"),
    [switch]$SkipVerify
)

$ErrorActionPreference = "Stop"

Write-Host "== Installazione colab-mcp (Windows, venv Python 3.13) =="

if (-not (Get-Command uv -ErrorAction SilentlyContinue)) {
    Write-Error "uv non trovato nel PATH. Installa uv (https://docs.astral.sh/uv/) e riprova."
}

$Python = Join-Path $VenvDir "Scripts\python.exe"
Write-Host ("Venv : {0}" -f $VenvDir)

if (-not (Test-Path -LiteralPath $Python)) {
    Write-Host "Creo il venv con Python 3.13..."
    uv venv --python 3.13 $VenvDir
} else {
    Write-Host "Venv già presente, lo riuso."
}

Write-Host "Installo/aggiorno colab-mcp dal repository git..."
uv pip install --python $Python "git+https://github.com/googlecolab/colab-mcp"

if (-not $SkipVerify) {
    Write-Host "Verifica import colab_mcp..."
    & $Python -c "import colab_mcp; print('OK ->', colab_mcp.__file__)"
}

Write-Host ""
Write-Host "== Comando per la config MCP di OpenCode v2 =="
Write-Host ("  `"{0}`" -c `"from colab_mcp import main; main()`"" -f $Python)
Write-Host ""
Write-Host "== Frammento JSON per ~/.config/opencode/opencode.json (sotto mcp.servers) =="
$json = [ordered]@{
    type     = "local"
    command  = @($Python, "-c", "from colab_mcp import main; main()")
    disabled = $false
} | ConvertTo-Json -Depth 4
Write-Host ("`"colab-mcp`": {0}" -f $json)
Write-Host ""
Write-Host "Nota: usa `disabled: true` se vuoi mantenerlo spento di default e attivarlo solo con colab-opencode."
