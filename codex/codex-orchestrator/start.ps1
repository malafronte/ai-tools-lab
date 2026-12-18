param([Parameter(Mandatory)][string]$Task, [switch]$Preview)
$ErrorActionPreference = 'Stop'
$json = node "$PSScriptRoot/plugins/codex-orchestrator/cli.mjs" status
if ($LASTEXITCODE) { throw 'Configurazione non valida' }
$config = $json | ConvertFrom-Json
if (!$config.enabled) { throw 'Orchestrazione disattivata' }

# Le chiavi senza flag dedicato (effort, [agents], provider) vanno in un profilo
# $CODEX_HOME/codex-orchestrator.config.toml selezionato con -p, al posto di -c.
$lines = @("model_reasoning_effort = `"$($config.supervisor.effort)`"", '', '[agents]', 'enabled = true',
    "max_concurrent_threads_per_session = $($config.parallel)")
if ($config.openaiOnly -or !$config.externalModels.Count) {
    $lines = @('model_provider = "openai"', '') + $lines
}
$codexHome = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $HOME '.codex' }
$profilePath = Join-Path $codexHome 'codex-orchestrator.config.toml'
$options = @('-m', $config.supervisor.model, '-p', 'codex-orchestrator')
$options += '$orchestrate Delega ai subagenti secondo il profilo attivo e verifica il risultato. ' + $Task
if ($Preview) {
    return @{ profile = $config.profile; profilePath = $profilePath; toml = ($lines -join "`n") + "`n"; options = $options } |
        ConvertTo-Json -Depth 3
}

# Scrittura atomica: il profilo riflette sempre la configurazione corrente.
New-Item -ItemType Directory -Path $codexHome -Force | Out-Null
$temporary = "$profilePath.$([guid]::NewGuid()).tmp"
[IO.File]::WriteAllText($temporary, (($lines -join "`n") + "`n"), [Text.UTF8Encoding]::new($false))
Move-Item -LiteralPath $temporary -Destination $profilePath -Force
codex @options
