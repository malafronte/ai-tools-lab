param(
    [Parameter(Position = 0)]
    [ValidateSet('on', 'off', 'status')]
    [string]$Action = 'status',

    [string]$SkillTarget = (Join-Path $env:USERPROFILE '.gemini\config\plugins\google-colab\skills\colab-operator'),
    [string]$SkillsDir   = (Join-Path $env:USERPROFILE '.config\opencode\skills'),
    [string]$ConfigPath  = (Join-Path $env:USERPROFILE '.config\opencode\opencode.json'),

    [switch]$CliOnly,
    [switch]$NoReload
)

$ErrorActionPreference = 'Stop'

$skillLink = Join-Path $SkillsDir 'colab-operator'

function Get-ColabMcpDisabled {
    if (-not (Test-Path -LiteralPath $ConfigPath)) {
        return $null
    }
    $cfg = Get-Content -LiteralPath $ConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $srv = $cfg.mcp.servers.'colab-mcp'
    if ($null -eq $srv) {
        return $null
    }
    return [bool]$srv.disabled
}

function Set-ColabMcpDisabled {
    param([bool]$Disabled)

    if (-not (Test-Path -LiteralPath $ConfigPath)) {
        throw "File di configurazione OpenCode non trovato: $ConfigPath"
    }
    $raw = Get-Content -LiteralPath $ConfigPath -Raw -Encoding UTF8
    $pattern = '("colab-mcp"\s*:\s*\{[\s\S]*?"disabled"\s*:\s*)(true|false)'
    if (-not [regex]::IsMatch($raw, $pattern)) {
        throw "Blocco 'colab-mcp' con campo 'disabled' non trovato in $ConfigPath. Esegui prima installa-colab-mcp.ps1."
    }

    $targetVal = if ($Disabled) { 'true' } else { 'false' }
    $updated = [regex]::Replace($raw, $pattern, "`${1}$targetVal", 1)

    # Valida sintassi JSON prima di scrivere su disco
    $null = $updated | ConvertFrom-Json

    if ($updated -ne $raw) {
        $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
        [System.IO.File]::WriteAllText($ConfigPath, $updated, $utf8NoBom)
    }
}

function Get-SkillLinkState {
    if (-not (Test-Path -LiteralPath $skillLink)) {
        return 'off'
    }
    $item = Get-Item -LiteralPath $skillLink -Force
    if ($item.LinkType) {
        return 'on'
    }
    return 'on (dir)'
}

function Invoke-OpenCodeReload {
    if ($NoReload) {
        return
    }
    if (-not (Get-Command opencode -ErrorAction SilentlyContinue)) {
        return
    }
    try {
        $out = & opencode reload 2>&1
        if ($LASTEXITCODE -ne 0) {
            Write-Output "Nota: opencode reload non riuscito: $($out -join ' ')"
        }
    } catch {
        Write-Output "Nota: opencode reload non riuscito: $($_.Exception.Message)"
    }
}

if ($Action -eq 'status') {
    $skillState = Get-SkillLinkState
    $mcpDisabled = Get-ColabMcpDisabled
    $mcpState = if ($null -eq $mcpDisabled) { 'missing' } elseif ($mcpDisabled) { 'disabled' } else { 'enabled' }
    Write-Output "opencode colab: skill=$skillState, mcp=$mcpState"
    exit 0
}

if ($Action -eq 'on') {
    if (-not (Test-Path -LiteralPath $SkillTarget)) {
        throw "Target skill colab-operator non trovato: $SkillTarget"
    }
    if (-not (Test-Path -LiteralPath $SkillsDir)) {
        New-Item -ItemType Directory -Path $SkillsDir -Force | Out-Null
    }
    if (-not (Test-Path -LiteralPath $skillLink)) {
        New-Item -ItemType Junction -Path $skillLink -Target $SkillTarget | Out-Null
    }

    if ($null -ne (Get-ColabMcpDisabled)) {
        Set-ColabMcpDisabled -Disabled ([bool]$CliOnly)
    } elseif (-not $CliOnly) {
        Write-Output "Nota: 'colab-mcp' non presente in $ConfigPath (esegui installa-colab-mcp.ps1 per aggiungerlo)."
    }

    Invoke-OpenCodeReload

    $skillState = Get-SkillLinkState
    $mcpDisabled = Get-ColabMcpDisabled
    $mcpState = if ($null -eq $mcpDisabled) { 'missing' } elseif ($mcpDisabled) { 'disabled' } else { 'enabled' }
    Write-Output "opencode colab: skill=$skillState, mcp=$mcpState"
    exit 0
}

if ($Action -eq 'off') {
    if (Test-Path -LiteralPath $skillLink) {
        $item = Get-Item -LiteralPath $skillLink -Force
        if (-not $item.LinkType) {
            throw "Rifiuto di rimuovere $skillLink perché non è una junction/symlink."
        }
        [System.IO.Directory]::Delete($skillLink)
    }

    if ($null -ne (Get-ColabMcpDisabled)) {
        Set-ColabMcpDisabled -Disabled $true
    }

    Invoke-OpenCodeReload

    $skillState = Get-SkillLinkState
    $mcpDisabled = Get-ColabMcpDisabled
    $mcpState = if ($null -eq $mcpDisabled) { 'missing' } elseif ($mcpDisabled) { 'disabled' } else { 'enabled' }
    Write-Output "opencode colab: skill=$skillState, mcp=$mcpState"
    exit 0
}
