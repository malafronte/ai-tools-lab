<#
.SYNOPSIS
    Esperimento "zero-token research offload" con notebooklm-py:
    crea un notebook, lancia una ricerca deep, attende l'importazione
    e fa tre domande di sintesi salvando le risposte come note.

.DESCRIPTION
    NotebookLM fa l'analisi pesante server-side (Gemini) mentre l'agente
    orchestra; le risposte con citazioni vengono salvate come note nel
    notebook. Richiede autenticazione effettuata (notebooklm login).

.EXAMPLE
    .\ricerca-e-sintesi.ps1 -Topico "intelligenza artificiale generativa nella didattica"
#>

param(
    [string]$Topico = "intelligenza artificiale generativa nella didattica"
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command notebooklm -ErrorAction SilentlyContinue)) {
    Write-Error "CLI notebooklm non trovata. Installare con: uv tool install 'notebooklm-py[browser]'"
}

$auth = notebooklm auth check --test --json | ConvertFrom-Json
if ($auth.status -ne "ok" -or -not $auth.checks.token_fetch) {
    Write-Error "Autenticazione non valida. Eseguire: notebooklm login"
}

Write-Host "[1/4] Creo il notebook 'Ricerca: $Topico'..." -ForegroundColor Cyan
$nb = notebooklm create "Ricerca: $Topico" --json | ConvertFrom-Json
$nbId = $nb.notebook.id
Write-Host "      Notebook: $nbId" -ForegroundColor DarkGray

Write-Host "[2/4] Avvio ricerca deep (non bloccante)..." -ForegroundColor Cyan
notebooklm source add-research "$Topico" --mode deep --no-wait -n $nbId
Write-Host "      Ricerca avviata; attendo l'importazione delle sorgenti..." -ForegroundColor DarkGray
notebooklm research wait -n $nbId --import-all --timeout 1800

Write-Host "[3/4] Elenco sorgenti importate..." -ForegroundColor Cyan
notebooklm source list -n $nbId --json | ConvertFrom-Json | ForEach-Object {
    $_.sources | ForEach-Object { Write-Host "      [$($_.status)] $($_.title)" -ForegroundColor DarkGray }
}

Write-Host "[4/4] Tre domande di sintesi, risposte salvate come note..." -ForegroundColor Cyan
$domande = @(
    "Quali sono i punti chiave sul tema $Topico? Rispondi con una sintesi strutturata.",
    "Quali sono i punti controversi o i limiti emersi nelle fonti?",
    "Quali applicazioni pratiche concrete sono documentate dalle fonti?"
)
foreach ($d in $domande) {
    Write-Host "      Domanda: $d" -ForegroundColor DarkGray
    notebooklm ask "$d" --save-as-note -n $nbId --json | ConvertFrom-Json |
        Select-Object -ExpandProperty answer
}

Write-Host "Fatto. Le risposte sono nel notebook '$Topico' (id $nbId)." -ForegroundColor Green
