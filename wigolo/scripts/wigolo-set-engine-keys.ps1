#Requires -Version 5.1
<#
.SYNOPSIS
    Inserisce (o rimuove) le chiavi dei motori di ricerca di wigolo in ~/.wigolo/config.json.

.DESCRIPTION
    Scrive settings.braveApiKey e settings.githubToken nel config persistito di wigolo.

    Perche' questo file e non le variabili d'ambiente: DSH, Codex, OpenCode e Claude
    Code invocano tutti lo stesso comando `wigolo-mcp`, quindi condividono
    installazione e data dir. config.ts risolve i valori con envStr(), che legge
    process.env PRIMA e poi settings: scrivendo in settings la chiave vale per tutti
    e quattro gli agenti, indipendentemente da come vengono lanciati e dall'ambiente
    che ereditano.

    Il percorso di scrittura interno di wigolo NON puo' persistere queste due chiavi
    (SETTINGS_SECRETS_DENYLIST le rimuove), quindi la modifica va fatta qui, a mano.

    ATTENZIONE: le chiavi restano in chiaro su disco. In wigolo 0.2.1 non esiste un
    percorso keychain per le chiavi dei motori di ricerca (il keychain cifrato copre
    solo i provider LLM).

.PARAMETER BraveApiKey
    Chiave API di Brave Search. Ometti per non toccare il valore esistente.

.PARAMETER GithubToken
    PAT GitHub. Ometti per non toccare il valore esistente.

.PARAMETER ConfigPath
    Default: ~/.wigolo/config.json

.PARAMETER Remove
    Rimuove entrambe le chiavi dal config.

.PARAMETER Show
    Mostra solo lo stato attuale (valori mascherati), senza scrivere nulla.

.PARAMETER DryRun
    Mostra il risultato senza scrivere.

.EXAMPLE
    .\wigolo-set-engine-keys.ps1 -Show

.EXAMPLE
    .\wigolo-set-engine-keys.ps1 -BraveApiKey "BSA..." -GithubToken "github_pat_..."
#>
[CmdletBinding(DefaultParameterSetName = "Set")]
param(
    [Parameter(ParameterSetName = "Set")]
    [string]$BraveApiKey,

    [Parameter(ParameterSetName = "Set")]
    [string]$GithubToken,

    [string]$ConfigPath = (Join-Path $env:USERPROFILE ".wigolo\config.json"),

    [Parameter(ParameterSetName = "Remove")]
    [switch]$Remove,

    [Parameter(ParameterSetName = "Show")]
    [switch]$Show,

    [switch]$DryRun
)

$ErrorActionPreference = "Stop"

function Mask-Secret {
    param([string]$Value)
    if (-not $Value) { return "(assente)" }
    if ($Value.Length -le 10) { return "(presente, $($Value.Length) caratteri)" }
    return "$($Value.Substring(0,6))...$($Value.Substring($Value.Length-4)) (len $($Value.Length))"
}

# ---------------------------------------------------------------------------
# Lettura del config esistente
# ---------------------------------------------------------------------------
if (-not (Test-Path -LiteralPath $ConfigPath)) {
    throw "Config non trovato: $ConfigPath`nAvvia prima wigolo almeno una volta (wigolo init o un tool qualsiasi)."
}

$raw = [System.IO.File]::ReadAllText($ConfigPath)
if ([string]::IsNullOrWhiteSpace($raw)) {
    $cfg = [pscustomobject]@{ version = 1; settings = [pscustomobject]@{} }
} else {
    try {
        $cfg = $raw | ConvertFrom-Json
    } catch {
        throw "config.json non e' JSON valido: $($_.Exception.Message)"
    }
}

# Normalizza la presenza di version / settings / provider senza perdere nulla.
if (-not ($cfg.PSObject.Properties.Name -contains "version")) {
    $cfg | Add-Member -NotePropertyName version -NotePropertyValue 1 -Force
}
if (-not ($cfg.PSObject.Properties.Name -contains "settings") -or $null -eq $cfg.settings) {
    $cfg | Add-Member -NotePropertyName settings -NotePropertyValue ([pscustomobject]@{}) -Force
}

$curBrave  = $cfg.settings.braveApiKey
$curGithub = $cfg.settings.githubToken

if ($Show) {
    Write-Host ""
    Write-Host "=== Stato chiavi motori wigolo ===" -ForegroundColor Cyan
    Write-Host "  config      : $ConfigPath"
    Write-Host "  braveApiKey : $(Mask-Secret $curBrave)"
    Write-Host "  githubToken : $(Mask-Secret $curGithub)"
    Write-Host ""
    $effB = if ($env:BRAVE_API_KEY) { "SI (env vince sul config)" } else { "no" }
    $effG = if ($env:WIGOLO_GITHUB_TOKEN) { "SI (env vince sul config)" } else { "no" }
    Write-Host "  env BRAVE_API_KEY       : $effB"
    Write-Host "  env WIGOLO_GITHUB_TOKEN : $effG"
    Write-Host ""
    exit 0
}

# ---------------------------------------------------------------------------
# Modifica
# ---------------------------------------------------------------------------
if ($Remove) {
    $cfg.settings.PSObject.Properties.Remove("braveApiKey")  | Out-Null
    $cfg.settings.PSObject.Properties.Remove("githubToken")   | Out-Null
    Write-Host "Rimozione di braveApiKey e githubToken." -ForegroundColor Yellow
} else {
    if (-not $BraveApiKey -and -not $GithubToken) {
        throw "Nessuna chiave passata. Usa -BraveApiKey e/o -GithubToken, oppure -Show / -Remove."
    }
    if ($BraveApiKey) {
        if ($BraveApiKey.Trim().Length -lt 10) { throw "BraveApiKey sembra troppo corta ($($BraveApiKey.Trim().Length) caratteri)." }
        $cfg.settings | Add-Member -NotePropertyName braveApiKey -NotePropertyValue $BraveApiKey.Trim() -Force
    }
    if ($GithubToken) {
        if ($GithubToken.Trim().Length -lt 20) { throw "GithubToken sembra troppo corto ($($GithubToken.Trim().Length) caratteri)." }
        $cfg.settings | Add-Member -NotePropertyName githubToken -NotePropertyValue $GithubToken.Trim() -Force
    }
}

$out = $cfg | ConvertTo-Json -Depth 10

if ($DryRun) {
    Write-Host "=== DryRun: contenuto risultante (segreti mascherati) ===" -ForegroundColor Cyan
    $preview = $out
    foreach ($s in @($BraveApiKey, $GithubToken)) {
        if ($s) { $preview = $preview.Replace($s.Trim(), (Mask-Secret $s)) }
    }
    Write-Host $preview
    exit 0
}

# ---------------------------------------------------------------------------
# Scrittura atomica, SENZA BOM.
# Set-Content -Encoding UTF8 in PowerShell 5.1 antepone un BOM e JSON.parse di
# wigolo (readFileSync + JSON.parse) fallirebbe: il config verrebbe ignorato.
# ---------------------------------------------------------------------------
$backup = "$ConfigPath.bak-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
Copy-Item -LiteralPath $ConfigPath -Destination $backup -Force

$enc  = New-Object System.Text.UTF8Encoding($false)
$tmp  = "$ConfigPath.tmp"
[System.IO.File]::WriteAllText($tmp, $out, $enc)
Move-Item -LiteralPath $tmp -Destination $ConfigPath -Force

# ---------------------------------------------------------------------------
# Verifica: rileggi, riparse e controlla che i valori siano presenti
# ---------------------------------------------------------------------------
$verify = [System.IO.File]::ReadAllText($ConfigPath)
$bytes = [System.IO.File]::ReadAllBytes($ConfigPath)
$hasBom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)

$ok = $true
try { $reparsed = $verify | ConvertFrom-Json } catch { $ok = $false; Write-Host "ERRORE: il file riscritto non e' JSON valido!" -ForegroundColor Red; throw }

Write-Host ""
Write-Host "=== Chiavi motori wigolo ===" -ForegroundColor Cyan
Write-Host "  config      : $ConfigPath"
Write-Host "  backup      : $backup"
Write-Host "  BOM         : $(if ($hasBom) { 'PRESENTE (problema!)' } else { 'assente (ok)' })"
Write-Host "  JSON valido : si"
Write-Host ""
Write-Host "  braveApiKey : $(Mask-Secret $reparsed.settings.braveApiKey)"
Write-Host "  githubToken : $(Mask-Secret $reparsed.settings.githubToken)"
Write-Host ""
Write-Host "  settings conservati: $((($reparsed.settings.PSObject.Properties.Name) -join ', '))"
Write-Host ""

if ($hasBom) { exit 2 }

Write-Host "Riavvia DSH, Codex, OpenCode e Claude Code: i server MCP sono processi" -ForegroundColor Yellow
Write-Host "long-lived e leggono la config all'avvio." -ForegroundColor Yellow
Write-Host ""
Write-Host "Verifica con:" -ForegroundColor Green
Write-Host "  .\wigolo-engine-probe.ps1 -Vertical general,code"
Write-Host ""
exit 0
