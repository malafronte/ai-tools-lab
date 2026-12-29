param(
    [Parameter(Position = 0)]
    [ValidateSet('up', 'attach', 'status', 'tunnel', 'logs', 'models', 'stop', 'sync-opencode', 'sync-codex-router', 'cache', 'usage', 'watch')]
    [string]$Action = 'up',

    [string]$Session = 'strata',

    [ValidateSet('T4', 'L4', 'G4', 'H100', 'A100', 'CPU')]
    [string]$Gpu = 'L4',

    [ValidateSet('', 'v5e1', 'v6e1')]
    [string]$Tpu = '',

    [switch]$HighMem,

    [string]$Family = 'nemochonk',

    [string]$Model = 'GSQ-RCO-IQ3_S',

    [string]$HfRepo = '',
    [string]$HfFile = '',

    [ValidateSet('auto', 'nvidia', 'cuda', 'amd', 'intel')]
    [string]$Backend = 'auto',

    [ValidateSet('auto', 'on', 'off', 'cpu', 'gpu')]
    [string]$Vision = 'auto',

    [ValidateSet('auto', 'on', 'off')]
    [string]$Mtp = 'auto',

    [ValidateSet('', 'bf16', 'q8_0', 'q4_0', 'int8', 'fp8', 'fp16', 'k8v4', 'k8v8')]
    [string]$Kv = '',

    [int]$Parallel = 0,

    [switch]$SourceBuild,

    [int]$Ctx = 262144,
    [int]$LocalPort = 8081,
    [int]$RemotePort = 8081,
    [string]$ServeModelId = 'active',
    [string]$SshKey = (Join-Path $env:USERPROFILE '.ssh\id_ed25519'),
    [string]$HfToken = $env:HF_TOKEN,
    [int]$Lines = 50,

    [switch]$ReuseSession,
    [switch]$Attach,
    [string]$Endpoint = '',
    [int]$AllocRetries = 4,
    [int]$AllocRetryDelaySec = 15,
    [ValidateSet('', 'T4', 'L4', 'G4', 'H100', 'A100', 'CPU')]
    [string]$FallbackGpu = '',
    [switch]$FallbackHighMem,
    [switch]$NoTunnel,
    [switch]$KeepOnExit,
    [string[]]$Efforts = @(),
    [switch]$SyncOpenCode,
    [switch]$ReloadOpenCode,
    [switch]$SyncCodexRouter,
    [switch]$RestartCodexRouter,
    [switch]$NoBuildCache,
    [switch]$RebuildCache,
    [string]$BuildCacheDir = (Join-Path $env:LOCALAPPDATA 'colab-strata\build-cache'),
    [switch]$ClearCache,
    [int]$Days = 7,
    [switch]$Today,
    [switch]$NoFetch,
    [string]$UsageLogPath = (Join-Path $env:LOCALAPPDATA 'colab-strata\usage-log.jsonl'),
    [int]$IntervalSec = 5,
    [switch]$Once,
    [switch]$NoClear,
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'

# Forza UTF-8 per Python (colab.exe) e console Windows PowerShell 5.1 / 7 (evita UnicodeEncodeError su cp1252)
$env:PYTHONUTF8 = '1'
$env:PYTHONIOENCODING = 'utf-8:replace'
try {
    $utf8NoBomGlobal = New-Object System.Text.UTF8Encoding($false)
    [Console]::OutputEncoding = $utf8NoBomGlobal
    $OutputEncoding = $utf8NoBomGlobal
} catch {
}

function Normalize-StrataSelection {
    param(
        [string]$RawFamily,
        [string]$RawModel,
        [string]$RawBackend
    )
    $fam = if ($RawFamily) { $RawFamily.Trim() } else { 'nemochonk' }
    $mod = if ($RawModel) { $RawModel.Trim() } else { 'GSQ-RCO-IQ3_S' }
    $back = if ($RawBackend) { $RawBackend.Trim().ToLowerInvariant() } else { 'auto' }

    if ($back -eq 'cuda') {
        $back = 'nvidia'
    }

    # Supporto sintassi compatta family/model (es. qwen/IQ3_XXS, nemochonk/Compact)
    if ($mod -match '^([^/]+)/(.+)$') {
        $parsedFam = $matches[1].Trim()
        $parsedMod = $matches[2].Trim()
        if ($parsedFam -and $parsedMod) {
            if (-not $PSBoundParameters.ContainsKey('RawFamily') -or -not $RawFamily -or $fam -eq 'nemochonk') {
                $fam = $parsedFam
            }
            $mod = $parsedMod
        }
    }

    return [pscustomobject]@{
        Family  = $fam
        Model   = $mod
        Backend = $back
    }
}

$normSel = Normalize-StrataSelection -RawFamily $Family -RawModel $Model -RawBackend $Backend
$Family = $normSel.Family
$Model = $normSel.Model
$Backend = $normSel.Backend

function Set-JsonProperty {
    param(
        [psobject]$Target,
        [string]$Name,
        $Value
    )
    if ($null -eq $Target) { return }
    if ($Target -is [System.Collections.IDictionary]) {
        $Target[$Name] = $Value
        return
    }
    if ($Target.PSObject.Properties[$Name]) {
        $Target.$Name = $Value
    } else {
        $Target | Add-Member -MemberType NoteProperty -Name $Name -Value $Value -Force
    }
}

function Resolve-ToolPath {
    param([string]$Name)
    $cmd = Get-Command $Name -ErrorAction SilentlyContinue
    if (-not $cmd) {
        throw "Comando richiesto non trovato nel PATH: $Name"
    }
    return $cmd.Source
}

function Get-ColabNewArgs {
    param(
        [string]$TargetGpu = $Gpu,
        [string]$TargetTpu = $Tpu,
        [bool]$UseHighMem = $HighMem.IsPresent
    )
    $argsList = New-Object System.Collections.Generic.List[string]
    [void]$argsList.Add('new')
    [void]$argsList.Add('-s')
    [void]$argsList.Add($Session)
    if ($TargetTpu) {
        [void]$argsList.Add('--tpu')
        [void]$argsList.Add($TargetTpu)
    } elseif ($TargetGpu -ne 'CPU') {
        [void]$argsList.Add('--gpu')
        [void]$argsList.Add($TargetGpu)
    }
    if ($UseHighMem) {
        [void]$argsList.Add('--high-mem')
    }
    return $argsList.ToArray()
}

function Invoke-ColabNewWithRetry {
    param(
        [string]$ColabExe,
        [string]$TargetGpu,
        [string]$TargetTpu,
        [bool]$UseHighMem
    )
    $newArgs = Get-ColabNewArgs -TargetGpu $TargetGpu -TargetTpu $TargetTpu -UseHighMem $UseHighMem
    $maxAttempts = $AllocRetries + 1

    if ($TargetTpu) {
        $hwLabel = "TPU $TargetTpu"
    } elseif ($TargetGpu -eq 'CPU') {
        $hwLabel = if ($UseHighMem) { 'CPU High-RAM' } else { 'CPU' }
    } else {
        $hwLabel = if ($UseHighMem -and $TargetGpu -ne 'L4') { "$TargetGpu High-RAM" } else { $TargetGpu }
    }

    $prevRetries = $env:COLAB_CLI_ASSIGN_RETRIES
    $env:COLAB_CLI_ASSIGN_RETRIES = '0'
    try {
        for ($attempt = 1; $attempt -le $maxAttempts; $attempt++) {
            Write-Host "[colab-strata] Allocazione runtime Colab ($Session, $hwLabel) - tentativo $attempt/$maxAttempts..." -ForegroundColor Cyan
            $captured = New-Object System.Collections.Generic.List[string]
            $prevEap = $ErrorActionPreference
            $ErrorActionPreference = 'Continue'
            try {
                & $ColabExe @newArgs 2>&1 | ForEach-Object {
                    $line = $_.ToString()
                    Write-Host $line
                    [void]$captured.Add($line)
                }
                $exitCode = $LASTEXITCODE
            } finally {
                $ErrorActionPreference = $prevEap
            }

            if ($exitCode -eq 0) {
                return $true
            }

            $outText = $captured -join "`n"
            $nonRetryable = $outText -match '(?i)(Backend rejected accelerator|HTTP 400|unsupported value|Access denied|HTTP 401|HTTP 403|Cannot use)'
            if ($nonRetryable) {
                Write-Host "[colab-strata] Errore non ritentabile per $hwLabel; interruzione dei tentativi." -ForegroundColor Yellow
                return $false
            }

            if ($attempt -lt $maxAttempts) {
                $delay = [Math]::Min(60, $AllocRetryDelaySec * $attempt)
                Write-Host "[colab-strata] $hwLabel non disponibile (tentativo $attempt/$maxAttempts). Nuovo tentativo tra ${delay}s..." -ForegroundColor Yellow
                Start-Sleep -Seconds $delay
            }
        }
        return $false
    } finally {
        if ($null -eq $prevRetries) {
            Remove-Item Env:COLAB_CLI_ASSIGN_RETRIES -ErrorAction SilentlyContinue
        } else {
            $env:COLAB_CLI_ASSIGN_RETRIES = $prevRetries
        }
    }
}

function Attach-ColabSession {
    param([string]$ColabExe)

    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $rawLines = & $ColabExe sessions 2>&1 | ForEach-Object { $_.ToString() }
        $exitCode = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevEap
    }

    if ($exitCode -ne 0) {
        $detail = ($rawLines -join "`n").Trim()
        throw "Impossibile elencare le sessioni Colab (exit code $exitCode): $detail"
    }

    $pattern = '^\[(?<name>[^\]]+)\]\s+(?<endpoint>\S+)\s+\|\s+Hardware:\s+(?<hw>[^|]+?)\s+\|\s+Shape:\s+(?<shape>[^|]+?)\s+\|\s+Variant:\s+(?<variant>[^|]+?)(?:\s+\|\s+Status:.*)?$'
    $parsed = New-Object System.Collections.Generic.List[psobject]
    foreach ($line in $rawLines) {
        $m = [regex]::Match($line.Trim(), $pattern)
        if ($m.Success) {
            [void]$parsed.Add([pscustomobject]@{
                Name     = $m.Groups['name'].Value.Trim()
                Endpoint = $m.Groups['endpoint'].Value.Trim()
                Hardware = $m.Groups['hw'].Value.Trim()
                Shape    = $m.Groups['shape'].Value.Trim()
                Variant  = $m.Groups['variant'].Value.Trim()
                RawLine  = $line.Trim()
            })
        }
    }

    if ($parsed.Count -eq 0) {
        throw "Nessuna sessione Colab attiva trovata sul server. Avvia prima una VM su https://colab.research.google.com/ oppure esegui 'colab-strata' senza -Attach."
    }

    $target = $null
    if ($Endpoint) {
        $target = $parsed | Where-Object { $_.Endpoint -eq $Endpoint } | Select-Object -First 1
        if (-not $target) {
            $avail = ($parsed | ForEach-Object { "  - $($_.RawLine)" }) -join "`n"
            throw "Endpoint '$Endpoint' non trovato tra le sessioni attive:`n$avail"
        }
    } else {
        $untracked = @($parsed | Where-Object { $_.Name -eq '?' })
        if ($untracked.Count -eq 1) {
            $target = $untracked[0]
        } elseif ($untracked.Count -gt 1) {
            $byGpu = @($untracked | Where-Object { $_.Hardware -eq $Gpu })
            if ($byGpu.Count -eq 1) {
                $target = $byGpu[0]
                Write-Host "[colab-strata] Trovate $($untracked.Count) VM non tracciate; selezionata l'unica con Hardware=$Gpu ($($target.Endpoint))." -ForegroundColor Cyan
            } else {
                $avail = ($untracked | ForEach-Object { "  - $($_.RawLine)" }) -join "`n"
                throw "Trovate più VM non tracciate ([?]). Specifica -Endpoint <id> tra:`n$avail"
            }
        } else {
            $existing = $parsed | Where-Object { $_.Name -eq $Session } | Select-Object -First 1
            if ($existing) {
                Write-Host "[colab-strata] La sessione '$Session' è già registrata ($($existing.Endpoint)); nessuna modifica necessaria." -ForegroundColor Cyan
                return
            }
            $avail = ($parsed | ForEach-Object { "  - $($_.RawLine)" }) -join "`n"
            throw "Nessuna VM orfana ([?]) trovata. Sessioni già tracciate:`n$avail`nUsa -Endpoint <id> per agganciarne una o -ReuseSession -Session <nome>."
        }
    }

    $acc = if ($target.Hardware -eq 'CPU') { 'NONE' } else { $target.Hardware }
    $shapeVal = if ($target.Shape -eq 'High-RAM') { 'HIGH_RAM' } else { 'STANDARD' }

    $sessionsPath = Join-Path $env:USERPROFILE '.config\colab-cli\sessions.json'
    $sessionsDir = Split-Path -Parent $sessionsPath
    if (-not (Test-Path -LiteralPath $sessionsDir)) {
        New-Item -ItemType Directory -Path $sessionsDir -Force | Out-Null
    }

    $storeMap = [ordered]@{}
    if (Test-Path -LiteralPath $sessionsPath) {
        $existingJson = [System.IO.File]::ReadAllText($sessionsPath, [System.Text.Encoding]::UTF8)
        if (-not [string]::IsNullOrWhiteSpace($existingJson)) {
            $loaded = $existingJson | ConvertFrom-Json
            if ($loaded) {
                foreach ($prop in $loaded.PSObject.Properties) {
                    $storeMap[$prop.Name] = $prop.Value
                }
            }
        }
    }

    $storeMap[$Session] = [ordered]@{
        name             = $Session
        token            = ''
        url              = ''
        endpoint         = $target.Endpoint
        token_expires_at = $null
        variant          = $target.Variant
        accelerator      = $acc
        machine_shape    = $shapeVal
    }

    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($sessionsPath, ($storeMap | ConvertTo-Json -Depth 10), $utf8NoBom)

    Write-Host "[colab-strata] Agganciato endpoint $($target.Endpoint) ($($target.Hardware), $($target.Shape)) alla sessione '$Session'." -ForegroundColor Green
    & $ColabExe status -s $Session
    if ($LASTEXITCODE -ne 0) {
        throw "Sincronizzazione della sessione '$Session' fallita dopo attach (exit code $LASTEXITCODE)."
    }
}

function Get-SshTunnelArgs {
    param(
        [string]$ColabExe,
        [string]$KeyPath
    )
    $proxyCmd = "`"$ColabExe`" ssh --proxy-mode --force -s $Session -i `"$KeyPath`""
    $sshArgs = New-Object System.Collections.Generic.List[string]
    [void]$sshArgs.Add('-N')
    [void]$sshArgs.Add('-L')
    [void]$sshArgs.Add("${LocalPort}:127.0.0.1:${RemotePort}")
    [void]$sshArgs.Add('-F')
    [void]$sshArgs.Add('NUL')
    [void]$sshArgs.Add('-i')
    [void]$sshArgs.Add($KeyPath)
    [void]$sshArgs.Add('-o')
    [void]$sshArgs.Add('StrictHostKeyChecking=no')
    [void]$sshArgs.Add('-o')
    [void]$sshArgs.Add('UserKnownHostsFile=NUL')
    [void]$sshArgs.Add('-o')
    [void]$sshArgs.Add('ServerAliveInterval=30')
    [void]$sshArgs.Add('-o')
    [void]$sshArgs.Add('ServerAliveCountMax=3')
    [void]$sshArgs.Add('-o')
    [void]$sshArgs.Add("ProxyCommand=$proxyCmd")
    [void]$sshArgs.Add('root@colab-runtime')
    return $sshArgs.ToArray()
}

function Invoke-RemoteShellCommand {
    param(
        [string]$ColabExe,
        [string]$RemoteShellCmd
    )
    $RemoteShellCmdEscaped = $RemoteShellCmd.Replace('\', '\\').Replace('"', '\"')
    $pyCode = "import subprocess, sys`nsys.exit(subprocess.call(['bash', '-lc', `"$RemoteShellCmdEscaped`"]))`n"
    $pyCode | & $ColabExe exec -s $Session
}

function Show-OrClearBuildCache {
    if ($DryRun) {
        if ($ClearCache) {
            Write-Host "[DryRun] Svuotamento cache binaria CUDA in '$BuildCacheDir' (strata-*.tar.xz e *.tmp)."
        } else {
            Write-Host "[DryRun] Ispezione cache binaria CUDA in '$BuildCacheDir'."
        }
        return
    }

    if (-not (Test-Path -LiteralPath $BuildCacheDir)) {
        if ($ClearCache) {
            Write-Host "[colab-strata] Nessuna cache da svuotare ($BuildCacheDir non esiste)." -ForegroundColor Cyan
        } else {
            Write-Host "[colab-strata] Cache binaria CUDA vuota ($BuildCacheDir non esiste ancora)." -ForegroundColor Cyan
        }
        return
    }

    if ($ClearCache) {
        $removed = 0
        $freedBytes = [int64]0
        $targets = @(Get-ChildItem -LiteralPath $BuildCacheDir -File -ErrorAction SilentlyContinue | Where-Object {
            $_.Name -like 'strata-*.tar.xz' -or $_.Name -like '*.tmp' -or $_.Name -like '*.part*'
        })
        foreach ($f in $targets) {
            $freedBytes += $f.Length
            Remove-Item -LiteralPath $f.FullName -Force -ErrorAction SilentlyContinue
            $removed++
        }
        $freedMb = [Math]::Round($freedBytes / 1MB, 2)
        Write-Host "[colab-strata] Cache svuotata in '$BuildCacheDir': rimossi $removed file ($freedMb MB)." -ForegroundColor Green
        return
    }

    $archives = @(Get-ChildItem -LiteralPath $BuildCacheDir -Filter 'strata-*.tar.xz' -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending)
    Write-Host "Cache binaria CUDA ($BuildCacheDir):" -ForegroundColor Cyan
    if ($archives.Count -eq 0) {
        Write-Host "  (nessun archivio presente)"
        return
    }
    $totalBytes = [int64]0
    foreach ($a in $archives) {
        $totalBytes += $a.Length
        $mb = [Math]::Round($a.Length / 1MB, 2)
        $ts = $a.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss')
        Write-Host ("  - {0}  ({1} MB, {2})" -f $a.Name, $mb, $ts)
    }
    $totalMb = [Math]::Round($totalBytes / 1MB, 2)
    Write-Host ("Totale: {0} archivio/i, {1} MB" -f $archives.Count, $totalMb) -ForegroundColor Green
}

function Get-ColabUsageSnapshot {
    param([string]$ColabExe)
    if (-not $ColabExe) {
        return $null
    }
    try {
        $prevEap = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        try {
            $lines = & $ColabExe usage 2>&1 | ForEach-Object { $_.ToString() }
            $rc = $LASTEXITCODE
        } finally {
            $ErrorActionPreference = $prevEap
        }
        if ($rc -ne 0) {
            return $null
        }
        $txt = ($lines -join "`n")
        $mBal = [regex]::Match($txt, 'Current balance:\s*([0-9]+(?:\.[0-9]+)?)\s*compute units', 'IgnoreCase')
        if (-not $mBal.Success) {
            return $null
        }
        $mRate = [regex]::Match($txt, 'Usage rate:\s*([0-9]+(?:\.[0-9]+)?)/hr', 'IgnoreCase')
        $mAct = [regex]::Match($txt, 'Active assignments:\s*([0-9]+)', 'IgnoreCase')
        $bal = [double]::Parse($mBal.Groups[1].Value, [System.Globalization.CultureInfo]::InvariantCulture)
        $rate = if ($mRate.Success) { [double]::Parse($mRate.Groups[1].Value, [System.Globalization.CultureInfo]::InvariantCulture) } else { 0.0 }
        $active = if ($mAct.Success) { [int]$mAct.Groups[1].Value } else { 0 }
        return [pscustomobject]@{
            Balance = $bal
            RateHr  = $rate
            Active  = $active
        }
    } catch {
        return $null
    }
}

function Add-ColabUsageLogEntry {
    param(
        [string]$ColabExe,
        [string]$EventName,
        [string]$SessionName = $Session,
        [string]$TargetGpu = '',
        [string]$TargetModel = '',
        [psobject]$Snapshot = $null
    )
    $snap = if ($Snapshot) { $Snapshot } else { Get-ColabUsageSnapshot -ColabExe $ColabExe }
    if (-not $snap) {
        return $null
    }
    try {
        $logDir = Split-Path -Parent $UsageLogPath
        if ($logDir -and -not (Test-Path -LiteralPath $logDir)) {
            New-Item -ItemType Directory -Path $logDir -Force | Out-Null
        }
        $now = [System.DateTimeOffset]::Now
        $entry = [ordered]@{
            ts      = $now.ToString('yyyy-MM-ddTHH:mm:sszzz', [System.Globalization.CultureInfo]::InvariantCulture)
            date    = $now.ToString('yyyy-MM-dd', [System.Globalization.CultureInfo]::InvariantCulture)
            event   = $EventName
            session = $SessionName
            gpu     = $TargetGpu
            model   = $TargetModel
            balance = [Math]::Round($snap.Balance, 4)
            rate_hr = [Math]::Round($snap.RateHr, 4)
            active  = $snap.Active
        }
        $line = ($entry | ConvertTo-Json -Compress) + [Environment]::NewLine
        $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
        [System.IO.File]::AppendAllText($UsageLogPath, $line, $utf8NoBom)
        return [pscustomobject]$entry
    } catch {
        Write-Host "[colab-strata] Warning: impossibile scrivere il log usage ($($_.Exception.Message))." -ForegroundColor Yellow
        return $null
    }
}

function Get-LastSessionStartBalance {
    param([string]$SessionName)
    if (-not (Test-Path -LiteralPath $UsageLogPath)) {
        return $null
    }
    try {
        $lines = [System.IO.File]::ReadAllLines($UsageLogPath, [System.Text.Encoding]::UTF8)
        for ($i = $lines.Length - 1; $i -ge 0; $i--) {
            $rawLine = $lines[$i].Trim()
            if (-not $rawLine) { continue }
            $obj = $rawLine | ConvertFrom-Json
            if ($obj.session -eq $SessionName) {
                if ($obj.event -eq 'start') {
                    return [double]$obj.balance
                }
                if ($obj.event -eq 'stop') {
                    return $null
                }
            }
        }
    } catch {
    }
    return $null
}

function Show-ColabUsageReport {
    param([string]$ColabExe)
    if ($DryRun) {
        $fetchLabel = if ($NoFetch) { 'disabilitato (-NoFetch)' } else { 'attivo (interroga colab usage e salva snapshot)' }
        Write-Host "[DryRun] Report consumi Colab ($UsageLogPath) | fetch=$fetchLabel | days=$Days | today=$($Today.IsPresent)"
        return
    }

    $liveEntry = $null
    if (-not $NoFetch) {
        $liveEntry = Add-ColabUsageLogEntry -ColabExe $ColabExe -EventName 'snapshot' -SessionName $Session -TargetGpu '' -TargetModel ''
        if (-not $liveEntry) {
            Write-Host "[colab-strata] Warning: impossibile interrogare 'colab usage' live; mostro i dati dal registro locale." -ForegroundColor Yellow
        }
    }

    if (-not (Test-Path -LiteralPath $UsageLogPath)) {
        Write-Host "[colab-strata] Nessun dato in '$UsageLogPath'." -ForegroundColor Yellow
        return
    }

    $entries = New-Object System.Collections.Generic.List[object]
    foreach ($rawLine in [System.IO.File]::ReadAllLines($UsageLogPath, [System.Text.Encoding]::UTF8)) {
        $trimmed = $rawLine.Trim()
        if (-not $trimmed) { continue }
        try {
            $obj = $trimmed | ConvertFrom-Json
            [void]$entries.Add([pscustomobject]@{
                ts      = [string]$obj.ts
                ts_dt   = [System.DateTimeOffset]::Parse([string]$obj.ts, [System.Globalization.CultureInfo]::InvariantCulture)
                date    = [string]$obj.date
                event   = [string]$obj.event
                session = [string]$obj.session
                gpu     = [string]$obj.gpu
                model   = [string]$obj.model
                balance = [double]$obj.balance
                rate_hr = [double]$obj.rate_hr
                active  = [int]$obj.active
            })
        } catch {
        }
    }

    if ($entries.Count -eq 0) {
        Write-Host "[colab-strata] Registro vuoto in '$UsageLogPath'." -ForegroundColor Yellow
        return
    }

    $sorted = @($entries | Sort-Object ts_dt)
    $todayStr = [System.DateTimeOffset]::Now.ToString('yyyy-MM-dd', [System.Globalization.CultureInfo]::InvariantCulture)
    $cutoffDate = [System.DateTimeOffset]::Now.Date.AddDays(-($Days - 1))
    $cutoffStr = $cutoffDate.ToString('yyyy-MM-dd', [System.Globalization.CultureInfo]::InvariantCulture)

    $dailyConsumed = @{}
    $dailyCount = @{}
    $dailyEndBal = @{}

    for ($i = 0; $i -lt $sorted.Count; $i++) {
        $curr = $sorted[$i]
        if (-not $dailyConsumed.ContainsKey($curr.date)) {
            $dailyConsumed[$curr.date] = 0.0
            $dailyCount[$curr.date] = 0
        }
        $dailyCount[$curr.date] = [int]$dailyCount[$curr.date] + 1
        $dailyEndBal[$curr.date] = $curr.balance

        if ($i -gt 0) {
            $prev = $sorted[$i - 1]
            if ($curr.balance -lt $prev.balance) {
                $delta = $prev.balance - $curr.balance
                $dailyConsumed[$curr.date] = [double]$dailyConsumed[$curr.date] + $delta
            }
        }
    }

    $todayCu = if ($dailyConsumed.ContainsKey($todayStr)) { [double]$dailyConsumed[$todayStr] } else { 0.0 }
    $windowCu = 0.0
    foreach ($d in $dailyConsumed.Keys) {
        if ($d -ge $cutoffStr) {
            $windowCu += [double]$dailyConsumed[$d]
        }
    }

    $latest = $sorted[-1]
    Write-Host "Consumo Google Colab ($UsageLogPath):" -ForegroundColor Cyan
    Write-Host ("  Saldo attuale/ultimo : {0:F2} CU (rate: {1:F2}/hr, attive: {2}, rilevazione: {3})" -f $latest.balance, $latest.rate_hr, $latest.active, $latest.ts)
    Write-Host ("  Consumo oggi ({0}) : {1:F2} CU" -f $todayStr, $todayCu) -ForegroundColor Green
    if (-not $Today) {
        Write-Host ("  Consumo ultimi {0} gg  : {1:F2} CU" -f $Days, $windowCu) -ForegroundColor Green
    }

    if (-not $Today) {
        $dayKeys = @($dailyConsumed.Keys | Where-Object { $_ -ge $cutoffStr } | Sort-Object -Descending)
        if ($dayKeys.Count -gt 0) {
            Write-Host ""
            Write-Host "Dettaglio giornaliero:" -ForegroundColor Cyan
            Write-Host ("  {0,-12} {1,10} {2,8} {3,14}" -f 'Data', 'CU usate', 'Eventi', 'Saldo finale')
            foreach ($dk in $dayKeys) {
                Write-Host ("  {0,-12} {1,10:F2} {2,8} {3,14:F2}" -f $dk, $dailyConsumed[$dk], $dailyCount[$dk], $dailyEndBal[$dk])
            }
        }
    }

    $openStarts = @{}
    $pairedSessions = New-Object System.Collections.Generic.List[object]
    foreach ($ev in $sorted) {
        if ($ev.event -eq 'start') {
            $openStarts[$ev.session] = $ev
        } elseif ($ev.event -eq 'stop') {
            if ($openStarts.ContainsKey($ev.session)) {
                $st = $openStarts[$ev.session]
                $openStarts.Remove($ev.session)
                $deltaSess = if ($ev.balance -lt $st.balance) { $st.balance - $ev.balance } else { 0.0 }
                [void]$pairedSessions.Add([pscustomobject]@{
                    date    = $ev.date
                    start   = $st.ts_dt.ToString('HH:mm', [System.Globalization.CultureInfo]::InvariantCulture)
                    end     = $ev.ts_dt.ToString('HH:mm', [System.Globalization.CultureInfo]::InvariantCulture)
                    session = $ev.session
                    gpu     = if ($st.gpu) { $st.gpu } else { '-' }
                    model   = if ($st.model) { $st.model } else { '-' }
                    cu      = $deltaSess
                })
            }
        }
    }

    $filteredSessions = if ($Today) {
        @($pairedSessions | Where-Object { $_.date -eq $todayStr })
    } else {
        @($pairedSessions | Where-Object { $_.date -ge $cutoffStr })
    }

    if ($filteredSessions.Count -gt 0) {
        $recent = @($filteredSessions | Select-Object -Last 10)
        [array]::Reverse($recent)
        Write-Host ""
        Write-Host "Ultime sessioni chiuse:" -ForegroundColor Cyan
        Write-Host ("  {0,-10} {1,-11} {2,-12} {3,-10} {4,-20} {5,8}" -f 'Data', 'Orario', 'Sessione', 'GPU', 'Modello', 'CU')
        foreach ($s in $recent) {
            Write-Host ("  {0,-10} {1,-11} {2,-12} {3,-10} {4,-20} {5,8:F2}" -f $s.date, "$($s.start)-$($s.end)", $s.session, $s.gpu, $s.model, $s.cu)
        }
    }
}

function Get-StrataWatchRemotePython {
    param([int]$Port)
    $tpl = @'
import json
import os
import subprocess
import urllib.request
from pathlib import Path

REMOTE_PORT = __REMOTE_PORT__

def read_mem_gib():
    tot = avail = 0
    try:
        for line in Path("/proc/meminfo").read_text(encoding="utf-8", errors="ignore").splitlines():
            if line.startswith("MemTotal:"):
                tot = int(line.split()[1]) * 1024
            elif line.startswith("MemAvailable:"):
                avail = int(line.split()[1]) * 1024
    except Exception:
        return None, None
    if tot <= 0:
        return None, None
    return round((tot - avail) / (1024 ** 3), 1), round(tot / (1024 ** 3), 1)

def read_disk():
    try:
        st = os.statvfs("/content")
        total = st.f_blocks * st.f_frsize
        free = st.f_bavail * st.f_frsize
        used = total - free
        pct = round((used / total) * 100.0, 1) if total > 0 else 0.0
        return round(used / (1024 ** 3), 1), round(total / (1024 ** 3), 1), pct
    except Exception:
        return None, None, None

def read_gpu():
    try:
        res = subprocess.run(
            ["nvidia-smi", "--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu", "--format=csv,noheader,nounits"],
            capture_output=True, text=True, timeout=3,
        )
        if res.returncode == 0 and res.stdout.strip():
            parts = [p.strip() for p in res.stdout.splitlines()[0].split(",")]
            if len(parts) >= 5:
                return {
                    "name": parts[0],
                    "util_pct": int(float(parts[1])),
                    "vram_used_mib": int(float(parts[2])),
                    "vram_total_mib": int(float(parts[3])),
                    "temp_c": int(float(parts[4])),
                }
    except Exception:
        pass
    return None

def dir_size_bytes(path: Path) -> int:
    total = 0
    if not path.exists():
        return 0
    for root, _, files in os.walk(path):
        for fn in files:
            try:
                total += (Path(root) / fn).stat().st_size
            except OSError:
                pass
    return total

def scan_procs():
    found = set()
    for p in Path("/proc").iterdir():
        if not p.name.isdigit():
            continue
        try:
            raw = (p / "cmdline").read_bytes()
            if not raw:
                continue
            low = raw.replace(b"\x00", b" ").decode("utf-8", "ignore").lower()
            if "nvcc" in low or "cicc" in low or "ptxas" in low:
                found.add("nvcc")
            elif "cmake --build" in low or "ninja" in low:
                found.add("cmake")
            elif "git clone" in low and "strata" in low:
                found.add("git-clone")
            elif "install.sh" in low and "strata" in low:
                found.add("install-strata")
            elif "strata launch" in low:
                found.add("strata-launch")
            elif "strata-nemochonk" in low or "strata-hy4" in low or "strata-inkling" in low or "strata-glimmer" in low or "strata-dsv41" in low:
                found.add("engine")
            elif "/strata" in low and "serve" in low:
                found.add("strata-serve")
        except Exception:
            pass
    ordered = []
    for k in ("install-strata", "git-clone", "cmake", "nvcc", "strata-launch", "strata-serve", "engine"):
        if k in found:
            ordered.append(k)
    return ordered

def probe_json(url: str, timeout: float = 2.0):
    try:
        with urllib.request.urlopen(url, timeout=timeout) as resp:
            body = resp.read().decode("utf-8", "ignore")
            return resp.status, json.loads(body) if body.strip() else {}
    except Exception:
        return 0, None

def read_strata_state():
    base = f"http://127.0.0.1:{REMOTE_PORT}"
    hc, hdata = probe_json(base + "/health", 2.0)
    model_id = None
    state = None
    if hc == 200:
        state = "ready"
        if isinstance(hdata, dict):
            st_raw = str(hdata.get("status") or hdata.get("state") or "").lower()
            if st_raw in ("loading", "starting"):
                state = "loading"
            elif st_raw in ("error", "failed"):
                state = "error"
    mc, mdata = probe_json(base + "/v1/models", 2.0)
    if mc == 200 and isinstance(mdata, dict):
        items = mdata.get("data") or []
        ids = [x.get("id") for x in items if isinstance(x, dict) and x.get("id")]
        if ids:
            model_id = ", ".join(ids[:4])
    tc, tdata = probe_json(base + "/v1/telemetry", 2.0)
    if tc == 200 and isinstance(tdata, dict):
        inst = tdata.get("instance") or {}
        if inst.get("state"):
            state = str(inst.get("state")).lower()
        mod = tdata.get("model") or {}
        if mod.get("id") and not model_id:
            model_id = str(mod.get("id"))
        if mod.get("loaded") is False and state == "ready":
            state = "loading"
    return state, model_id

def latest_log_tail(n: int = 3):
    roots = [
        Path.home() / ".local" / "state" / "strata",
        Path("/content"),
    ]
    candidates = []
    for root in roots:
        if not root.exists():
            continue
        try:
            for p in root.rglob("*.log"):
                if p.is_file():
                    if root == Path("/content") and "strata" not in p.name.lower():
                        continue
                    try:
                        candidates.append((p.stat().st_mtime, p))
                    except OSError:
                        pass
        except Exception:
            pass
    if not candidates:
        return "", []
    candidates.sort(key=lambda x: x[0], reverse=True)
    best = candidates[0][1]
    try:
        lines = [ln.rstrip() for ln in best.read_text(encoding="utf-8", errors="ignore").splitlines() if ln.strip()]
        return best.name, lines[-n:]
    except Exception:
        return best.name, []

ram_u, ram_t = read_mem_gib()
d_u, d_t, d_p = read_disk()
gpu = read_gpu()
models_bytes = dir_size_bytes(Path("/content/strata-models"))
procs = scan_procs()
strata_state, served_id = read_strata_state()

if strata_state == "ready":
    phase = "READY"
elif strata_state == "loading":
    phase = "LOADING_MODEL"
elif strata_state == "error":
    phase = "ERROR"
elif "nvcc" in procs or "cmake" in procs:
    phase = "BUILDING_CUDA"
elif "git-clone" in procs:
    phase = "CLONING_REPO"
elif "install-strata" in procs:
    phase = "INSTALLING_STRATA"
elif "strata-launch" in procs and models_bytes > 0:
    phase = "DOWNLOADING_MODEL"
elif "strata-launch" in procs or "strata-serve" in procs:
    phase = "LOADING_MODEL"
elif "engine" in procs:
    phase = "LOADING_MODEL"
elif strata_state == "stopped":
    phase = "STOPPED"
else:
    phase = "VM_IDLE"

log_src, log_tail = latest_log_tail(3)
out = {
    "phase": phase,
    "strata_state": strata_state,
    "served_model_id": served_id,
    "gpu": gpu,
    "ram_used_gib": ram_u,
    "ram_total_gib": ram_t,
    "disk_used_gib": d_u,
    "disk_total_gib": d_t,
    "disk_pct": d_p,
    "models_bytes": models_bytes,
    "active_proc": procs,
    "log_source": log_src,
    "log_tail": log_tail,
}
print("STRATA_WATCH_JSON:" + json.dumps(out))
'@
    return $tpl.Replace('__REMOTE_PORT__', [string]$Port)
}

function Test-LocalHttpEndpoint {
    param([string]$Url)
    try {
        $resp = Invoke-WebRequest -Uri $Url -TimeoutSec 2 -UseBasicParsing -ErrorAction Stop
        return [pscustomobject]@{
            Up      = $true
            Code    = [int]$resp.StatusCode
            Content = [string]$resp.Content
        }
    } catch {
        return [pscustomobject]@{
            Up      = $false
            Code    = 0
            Content = ''
        }
    }
}

function Get-RemoteWatchSnapshot {
    param(
        [string]$ColabExe,
        [string]$VmStatus,
        [string]$EncodedPy
    )
    $cmdPy = "import base64; exec(base64.b64decode('$EncodedPy').decode('utf-8'))"
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        if ($VmStatus -eq 'IDLE') {
            $lines = $cmdPy | & $ColabExe exec -s $Session --timeout 15 2>&1 | ForEach-Object { $_.ToString() }
            $rc = $LASTEXITCODE
            $channel = 'colab exec'
        } else {
            $lines = & $ColabExe ssh -s $Session -- "python3 -c `"$cmdPy`"" 2>&1 | ForEach-Object { $_.ToString() }
            $rc = $LASTEXITCODE
            $channel = 'colab ssh'
        }
    } finally {
        $ErrorActionPreference = $prevEap
    }

    $txt = ($lines -join "`n")
    $jsonLine = $lines | Where-Object { $_.StartsWith('STRATA_WATCH_JSON:') } | Select-Object -Last 1
    if ($jsonLine) {
        try {
            $parsed = ($jsonLine.Substring('STRATA_WATCH_JSON:'.Length).Trim()) | ConvertFrom-Json
            return [pscustomobject]@{
                Ok      = $true
                Channel = $channel
                Note    = ''
                Data    = $parsed
            }
        } catch {
        }
    }

    $note = if ($txt -match '429|Already-active SSH') {
        'SSH occupata dal tunnel (HTTP 429) mentre il kernel è BUSY'
    } elseif ($rc -ne 0) {
        "telemetria remota non disponibile ($channel exit=$rc)"
    } else {
        "risposta telemetria non interpretabile ($channel)"
    }
    return [pscustomobject]@{
        Ok      = $false
        Channel = $channel
        Note    = $note
        Data    = $null
    }
}

function Invoke-ColabStrataWatch {
    param([string]$ColabExe)

    if ($DryRun) {
        Write-Host "[DryRun] Monitoraggio 'colab-strata watch' (sessione=$Session, interval=${IntervalSec}s, once=$($Once.IsPresent), noClear=$($NoClear.IsPresent))"
        Write-Host "[DryRun] Canali: $ColabExe status -s $Session + $ColabExe exec (IDLE) / $ColabExe ssh senza --force (BUSY) + HTTP http://127.0.0.1:$LocalPort/health e /v1/models"
        return
    }

    $pySrc = Get-StrataWatchRemotePython -Port $RemotePort
    $encodedPy = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($pySrc))
    $prevModelsBytes = $null
    $prevSampleTime = $null

    while ($true) {
        $nowStr = (Get-Date).ToString('HH:mm:ss')
        $prevEap = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        try {
            $statusLines = & $ColabExe status -s $Session 2>&1 | ForEach-Object { $_.ToString() }
            $statusRc = $LASTEXITCODE
        } finally {
            $ErrorActionPreference = $prevEap
        }

        $statusLine = ($statusLines | Where-Object { $_ -match '^\[[^\]]+\]' } | Select-Object -First 1)
        $vmFound = ($statusRc -eq 0 -and $statusLine)
        $vmHw = '-'
        $vmShape = '-'
        $vmState = 'OFFLINE'
        $vmEndpoint = '-'

        if ($vmFound) {
            $m = [regex]::Match($statusLine.Trim(), '^\[[^\]]+\]\s+(?<ep>\S+)\s+\|\s+Hardware:\s+(?<hw>[^|]+?)\s+\|\s+Shape:\s+(?<shape>[^|]+?)\s+\|\s+Variant:\s+[^|]+?(?:\s+\|\s+Status:\s+(?<st>\S+))?$')
            if ($m.Success) {
                $vmEndpoint = $m.Groups['ep'].Value.Trim()
                $vmHw = $m.Groups['hw'].Value.Trim()
                $vmShape = $m.Groups['shape'].Value.Trim()
                $vmState = if ($m.Groups['st'].Success -and $m.Groups['st'].Value) { $m.Groups['st'].Value.Trim().ToUpperInvariant() } else { 'IDLE' }
            } else {
                $vmState = 'IDLE'
            }
        }

        $healthProbe = Test-LocalHttpEndpoint -Url "http://127.0.0.1:$LocalPort/health"
        $apiProbe = Test-LocalHttpEndpoint -Url "http://127.0.0.1:$LocalPort/v1/models"

        $apiModelText = ''
        if ($apiProbe.Up -and $apiProbe.Content) {
            try {
                $mJson = $apiProbe.Content | ConvertFrom-Json
                if ($mJson.data -and $mJson.data.Count -gt 0) {
                    $ids = @($mJson.data | ForEach-Object { $_.id }) -join ', '
                    $apiModelText = " (models: $ids)"
                }
            } catch {
            }
        }

        $remote = $null
        if ($vmFound) {
            $remote = Get-RemoteWatchSnapshot -ColabExe $ColabExe -VmStatus $vmState -EncodedPy $encodedPy
        }

        $phase = 'WAITING_VM'
        if ($vmFound) {
            if ($remote -and $remote.Ok -and $remote.Data) {
                $phase = [string]$remote.Data.phase
            } elseif ($healthProbe.Up -or $apiProbe.Up) {
                $phase = 'READY'
            } elseif ($vmState -eq 'BUSY') {
                $phase = 'VM_BUSY'
            } else {
                $phase = 'VM_READY'
            }
        }

        $dlRateText = ''
        if ($remote -and $remote.Ok -and $remote.Data -and $null -ne $remote.Data.models_bytes) {
            $curBytes = [int64]$remote.Data.models_bytes
            $curTs = [DateTime]::UtcNow
            if ($null -ne $prevModelsBytes -and $null -ne $prevSampleTime) {
                $dt = ($curTs - $prevSampleTime).TotalSeconds
                if ($dt -gt 0.5 -and $curBytes -gt $prevModelsBytes) {
                    $mbps = (($curBytes - $prevModelsBytes) / 1MB) / $dt
                    $dlRateText = (" ({0:F1} MB/s)" -f $mbps)
                }
            }
            $prevModelsBytes = $curBytes
            $prevSampleTime = $curTs
        }

        if (-not $Once -and -not $NoClear) {
            Clear-Host
        }

        Write-Host ("=== colab-strata watch [{0}] | session: {1} ===" -f $nowStr, $Session) -ForegroundColor Cyan
        if (-not $vmFound) {
            Write-Host "VM Colab   : non trovata (in attesa di 'colab-strata'...)" -ForegroundColor Yellow
        } else {
            Write-Host ("VM Colab   : {0} | {1} ({2}) | kernel={3}" -f $vmEndpoint, $vmHw, $vmShape, $vmState)
        }

        $phaseColor = switch ($phase) {
            'READY' { 'Green' }
            'ERROR' { 'Red' }
            'WAITING_VM' { 'Yellow' }
            default { 'Cyan' }
        }
        Write-Host ("Fase       : {0}" -f $phase) -ForegroundColor $phaseColor

        if ($remote -and $remote.Ok -and $remote.Data) {
            $d = $remote.Data
            if ($d.gpu) {
                Write-Host ("GPU        : {0} | util {1}% | VRAM {2}/{3} MiB | {4} C" -f $d.gpu.name, $d.gpu.util_pct, $d.gpu.vram_used_mib, $d.gpu.vram_total_mib, $d.gpu.temp_c)
            }
            if ($null -ne $d.ram_used_gib) {
                Write-Host ("RAM / Disco: {0}/{1} GiB RAM | /content {2}/{3} GiB ({4}%)" -f $d.ram_used_gib, $d.ram_total_gib, $d.disk_used_gib, $d.disk_total_gib, $d.disk_pct)
            }
            $modGib = [Math]::Round(([int64]$d.models_bytes) / 1GB, 2)
            $procsText = if ($d.active_proc -and $d.active_proc.Count -gt 0) { ($d.active_proc -join ', ') } else { 'nessuno' }
            Write-Host ("Modelli    : {0:F2} GiB scaricati{1} | processi: {2}" -f $modGib, $dlRateText, $procsText)
            if ($d.strata_state) {
                $sid = if ($d.served_model_id) { $d.served_model_id } else { '-' }
                Write-Host ("Strata     : state={0} | models={1} (via {2})" -f $d.strata_state, $sid, $remote.Channel)
            }
        } elseif ($vmFound -and $remote -and $remote.Note) {
            Write-Host ("Telemetria : {0}" -f $remote.Note) -ForegroundColor Yellow
        }

        $healthLabel = if ($healthProbe.Up) { "UP (HTTP $($healthProbe.Code))" } else { 'offline' }
        $apiLabel = if ($apiProbe.Up) { "UP (HTTP $($apiProbe.Code))$apiModelText" } else { 'offline' }
        Write-Host ("Tunnel LOC : :{0} health={1} | API/UI={2}" -f $LocalPort, $healthLabel, $apiLabel)

        if ($remote -and $remote.Ok -and $remote.Data -and $remote.Data.log_tail -and $remote.Data.log_tail.Count -gt 0) {
            Write-Host ("Ultime righe ({0}):" -f $remote.Data.log_source) -ForegroundColor DarkGray
            foreach ($ln in $remote.Data.log_tail) {
                Write-Host "  $ln"
            }
        }

        if ($Once) {
            break
        }
        Write-Host ""
        Write-Host ("Aggiornamento ogni {0}s (Ctrl+C per uscire)..." -f $IntervalSec) -ForegroundColor DarkGray
        Start-Sleep -Seconds $IntervalSec
    }
}

function New-StrataProbeScript {
    $pyProbe = @'
import hashlib
import json
import os
import platform
import re
import shutil
import subprocess
from pathlib import Path

FAMILY = os.environ.get("STRATA_FAMILY", "nemochonk").strip().lower()
MODEL = os.environ.get("STRATA_MODEL", "GSQ-RCO-IQ3_S").strip()
BACKEND = os.environ.get("STRATA_BACKEND", "auto").strip().lower()
STRATA_DIR = Path("/content/Strata")
BUILD_SRC_EXTS = {".c", ".cc", ".cpp", ".cu", ".cuh", ".h", ".hpp", ".cmake"}


def run(cmd, cwd=None, check=True):
    print(f"+ {' '.join(cmd)}", flush=True)
    env = os.environ.copy()
    env["PYTHONUNBUFFERED"] = "1"
    proc = subprocess.Popen(
        cmd,
        cwd=cwd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
        errors="replace",
        env=env,
    )
    if proc.stdout is not None:
        for line in proc.stdout:
            print(line, end="", flush=True)
    rc = proc.wait()
    if check and rc != 0:
        raise subprocess.CalledProcessError(rc, cmd)
    return rc


def sanitize(val: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9._-]+", "-", val.strip().lower()).strip("-._")
    return s or "unknown"


def resolve_target_tag() -> str:
    if FAMILY == "nemochonk":
        return "nemochonk"
    if FAMILY in ("hy4-flash", "inkling-2-mini", "glimmer", "deepseek41"):
        return sanitize(FAMILY)[:24]
    return "strata-main"


def detect_gpu_tag() -> str:
    try:
        res = subprocess.run(
            ["nvidia-smi", "--query-gpu=compute_cap", "--format=csv,noheader"],
            capture_output=True,
            text=True,
            timeout=10,
        )
        if res.returncode == 0 and res.stdout.strip():
            caps = []
            for line in res.stdout.splitlines():
                cap = line.strip().replace(".", "")
                if cap and cap not in caps:
                    caps.append(f"sm{cap}")
            if caps:
                return "_".join(sorted(caps))
    except Exception:
        pass
    return "nogpu"


def detect_cuda_tag() -> str:
    candidates = []
    nvcc_path = shutil.which("nvcc")
    if nvcc_path:
        candidates.append(nvcc_path)
    default_nvcc = "/usr/local/cuda/bin/nvcc"
    if os.path.exists(default_nvcc) and default_nvcc not in candidates:
        candidates.append(default_nvcc)
    for nvcc in candidates:
        try:
            res = subprocess.run([nvcc, "--version"], capture_output=True, text=True, timeout=10)
            out = (res.stdout or "") + "\n" + (res.stderr or "")
            m = re.search(r"release\s+(\d+\.\d+)", out)
            if m:
                return f"cuda{m.group(1)}"
        except Exception:
            pass
    return "nocuda"


def detect_cpu_tag() -> str:
    arch = sanitize(platform.machine() or "x86_64")
    wanted = ["avx2", "fma", "f16c", "avx512f", "avx512bw", "avx512vl", "avx512vnni"]
    flags_present = set()
    try:
        cpuinfo = Path("/proc/cpuinfo").read_text(encoding="utf-8", errors="ignore")
        for line in cpuinfo.splitlines():
            if line.lower().startswith("flags"):
                for tok in line.split(":", 1)[1].split():
                    t = tok.strip().lower()
                    if t == "avx512_vnni":
                        t = "avx512vnni"
                    flags_present.add(t)
                break
    except Exception:
        pass
    picked = [f for f in wanted if f in flags_present]
    if picked:
        return f"{arch}-{'-'.join(picked)}"
    return arch


def detect_os_tag() -> str:
    lib, ver = platform.libc_ver()
    if lib and ver:
        return sanitize(f"{lib}{ver}")
    return sanitize(platform.system() or "linux")


def compute_src_hash() -> str:
    sub = "engine/src/nemochonk" if FAMILY == "nemochonk" else "engine"
    res = subprocess.run(
        ["git", "-C", str(STRATA_DIR), "ls-tree", "-r", "HEAD", "--", sub],
        capture_output=True,
        text=True,
        check=True,
    )
    entries = []
    for line in res.stdout.splitlines():
        if "\t" not in line:
            continue
        meta, path_str = line.split("\t", 1)
        name = Path(path_str).name
        suffix_l = Path(path_str).suffix.lower()
        if name == "CMakeLists.txt" or suffix_l in BUILD_SRC_EXTS:
            entries.append(f"{meta}\t{path_str}")
    entries.sort()
    return hashlib.sha256("\n".join(entries).encode("utf-8")).hexdigest()[:12]


print("=== Hardware & Disco VM ===", flush=True)
run(["bash", "-lc", "nvidia-smi || true"], check=False)
run(["free", "-h"], check=False)
run(["df", "-h", "/content"], check=False)

if (STRATA_DIR / ".git").exists():
    print("=== Aggiornamento repository Strata ===", flush=True)
    run(["git", "pull", "--ff-only"], cwd=STRATA_DIR, check=False)
else:
    print("=== Clone repository Strata ===", flush=True)
    run(["git", "clone", "--depth", "1", "https://github.com/Niko1221/Strata.git", str(STRATA_DIR)])

target_tag = resolve_target_tag()
backend_tag = sanitize(BACKEND)
gpu_tag = detect_gpu_tag()
cuda_tag = detect_cuda_tag()
cpu_tag = detect_cpu_tag()
os_tag = detect_os_tag()
src_hash = compute_src_hash()
cache_key = f"strata-{target_tag}-{backend_tag}-{gpu_tag}-{cuda_tag}-{cpu_tag}-{os_tag}-{src_hash}"

build_dir = Path("/content/strata-build") / target_tag
stamp_path = build_dir / ".colab_strata_cache_key"
exe_name = "strata-nemochonk" if target_tag == "nemochonk" else "strata"
already_built = False
if stamp_path.exists() and (build_dir / exe_name).is_file():
    try:
        if stamp_path.read_text(encoding="utf-8").strip() == cache_key:
            already_built = True
    except OSError:
        pass

probe = {
    "cache_key": cache_key,
    "already_built": already_built,
    "target_tag": target_tag,
    "gpu_tag": gpu_tag,
    "cuda_tag": cuda_tag,
    "cpu_tag": cpu_tag,
    "os_tag": os_tag,
    "src_hash": src_hash,
}
print(f"STRATA_PROBE_JSON:{json.dumps(probe)}", flush=True)
'@

    $tempPy = Join-Path $env:TEMP ("colab-strata-probe-" + [guid]::NewGuid().ToString('N') + '.py')
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($tempPy, $pyProbe, $utf8NoBom)
    return $tempPy
}

function Send-BuildCacheToVm {
    param(
        [string]$ColabExe,
        [string]$LocalArchivePath
    )
    $chunkBytes = 6 * 1024 * 1024
    $fileInfo = Get-Item -LiteralPath $LocalArchivePath
    $sha256 = (Get-FileHash -LiteralPath $LocalArchivePath -Algorithm SHA256).Hash.ToLowerInvariant()
    $sizeMb = [Math]::Round($fileInfo.Length / 1MB, 2)

    Write-Host "[colab-strata] Cache hit locale ($($fileInfo.Name), $sizeMb MB). Upload sulla VM..." -ForegroundColor Cyan

    $tempParts = New-Object System.Collections.Generic.List[string]
    try {
        if ($fileInfo.Length -le $chunkBytes) {
            $remotePath = '/content/strata-build-cache.tar.xz'
            & $ColabExe upload -s $Session $LocalArchivePath $remotePath
            if ($LASTEXITCODE -ne 0) {
                Write-Host "[colab-strata] Warning: upload cache fallito (exit code $LASTEXITCODE); proseguo con compilazione normale." -ForegroundColor Yellow
                return @{ Ok = $false }
            }
            return @{
                Ok         = $true
                RemotePath = $remotePath
                Parts      = 0
                Sha256     = $sha256
            }
        }

        $partIndex = 0
        $fs = [System.IO.File]::OpenRead($LocalArchivePath)
        try {
            $buffer = New-Object byte[] $chunkBytes
            while ($true) {
                $readTotal = 0
                while ($readTotal -lt $chunkBytes) {
                    $n = $fs.Read($buffer, $readTotal, $chunkBytes - $readTotal)
                    if ($n -eq 0) { break }
                    $readTotal += $n
                }
                if ($readTotal -eq 0) { break }

                $partLocal = Join-Path $env:TEMP ("colab-strata-up-{0}-{1:D3}.part" -f [guid]::NewGuid().ToString('N'), $partIndex)
                [void]$tempParts.Add($partLocal)
                $outFs = [System.IO.File]::Create($partLocal)
                try {
                    $outFs.Write($buffer, 0, $readTotal)
                } finally {
                    $outFs.Dispose()
                }
                $partRemote = "/content/strata-build-cache.part{0:D3}" -f $partIndex
                & $ColabExe upload -s $Session $partLocal $partRemote
                if ($LASTEXITCODE -ne 0) {
                    Write-Host "[colab-strata] Warning: upload chunk $partIndex fallito (exit code $LASTEXITCODE); proseguo con compilazione normale." -ForegroundColor Yellow
                    return @{ Ok = $false }
                }
                $partIndex++
            }
        } finally {
            $fs.Dispose()
        }

        return @{
            Ok         = $true
            RemotePath = '/content/strata-build-cache.tar.xz'
            Parts      = $partIndex
            Sha256     = $sha256
        }
    } catch {
        Write-Host "[colab-strata] Warning: errore durante upload cache ($($_.Exception.Message)); proseguo con compilazione normale." -ForegroundColor Yellow
        return @{ Ok = $false }
    } finally {
        foreach ($tp in $tempParts) {
            if (Test-Path -LiteralPath $tp) {
                Remove-Item -LiteralPath $tp -Force -ErrorAction SilentlyContinue
            }
        }
    }
}

function Receive-BuildCacheFromVm {
    param(
        [string]$ColabExe,
        [psobject]$SavedInfo
    )
    if (-not $SavedInfo -or -not $SavedInfo.cache_key) {
        return
    }

    if (-not (Test-Path -LiteralPath $BuildCacheDir)) {
        New-Item -ItemType Directory -Path $BuildCacheDir -Force | Out-Null
    }

    $destPath = Join-Path $BuildCacheDir ($SavedInfo.cache_key + '.tar.xz')
    $tmpDest = $destPath + '.' + [guid]::NewGuid().ToString('N') + '.tmp'
    $remoteFilesToClean = New-Object System.Collections.Generic.List[string]
    $tempParts = New-Object System.Collections.Generic.List[string]

    try {
        $partsCount = [int]$SavedInfo.parts
        $expectedSha = ([string]$SavedInfo.sha256).ToLowerInvariant()
        $sizeMb = [Math]::Round(([int64]$SavedInfo.size_bytes) / 1MB, 2)
        Write-Host "[colab-strata] Salvataggio build cache locale ($($SavedInfo.cache_key).tar.xz, $sizeMb MB)..." -ForegroundColor Cyan

        if ($partsCount -le 0) {
            $remotePath = [string]$SavedInfo.remote_path
            [void]$remoteFilesToClean.Add($remotePath)
            & $ColabExe download -s $Session $remotePath $tmpDest
            if ($LASTEXITCODE -ne 0) {
                Write-Host "[colab-strata] Warning: download cache fallito (exit code $LASTEXITCODE)." -ForegroundColor Yellow
                return
            }
        } else {
            $outFs = [System.IO.File]::Create($tmpDest)
            try {
                for ($i = 0; $i -lt $partsCount; $i++) {
                    $partRemote = ("{0}.part{1:D3}" -f [string]$SavedInfo.remote_prefix, $i)
                    [void]$remoteFilesToClean.Add($partRemote)
                    $partLocal = Join-Path $env:TEMP ("colab-strata-dl-{0}-{1:D3}.part" -f [guid]::NewGuid().ToString('N'), $i)
                    [void]$tempParts.Add($partLocal)
                    & $ColabExe download -s $Session $partRemote $partLocal
                    if ($LASTEXITCODE -ne 0) {
                        Write-Host "[colab-strata] Warning: download chunk $i fallito (exit code $LASTEXITCODE)." -ForegroundColor Yellow
                        return
                    }
                    $inBytes = [System.IO.File]::ReadAllBytes($partLocal)
                    $outFs.Write($inBytes, 0, $inBytes.Length)
                }
            } finally {
                $outFs.Dispose()
            }
        }

        $actualSha = (Get-FileHash -LiteralPath $tmpDest -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($expectedSha -and ($actualSha -ne $expectedSha)) {
            Write-Host "[colab-strata] Warning: checksum SHA-256 cache non corrispondente (atteso $expectedSha, ricevuto $actualSha)." -ForegroundColor Yellow
            return
        }

        Move-Item -LiteralPath $tmpDest -Destination $destPath -Force
        Write-Host "[colab-strata] Build cache salvata in: $destPath" -ForegroundColor Green
    } catch {
        Write-Host "[colab-strata] Warning: impossibile salvare la build cache locale ($($_.Exception.Message))." -ForegroundColor Yellow
    } finally {
        if (Test-Path -LiteralPath $tmpDest) {
            Remove-Item -LiteralPath $tmpDest -Force -ErrorAction SilentlyContinue
        }
        foreach ($tp in $tempParts) {
            if (Test-Path -LiteralPath $tp) {
                Remove-Item -LiteralPath $tp -Force -ErrorAction SilentlyContinue
            }
        }
        foreach ($rf in $remoteFilesToClean) {
            try {
                & $ColabExe rm -s $Session $rf 2>$null | Out-Null
            } catch {
            }
        }
    }
}

function New-StrataSetupScript {
    $pyTemplate = @'
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tarfile
import time
import urllib.request
from pathlib import Path

FAMILY = os.environ.get("STRATA_FAMILY", "nemochonk").strip()
MODEL = os.environ.get("STRATA_MODEL", "GSQ-RCO-IQ3_S").strip()
HF_REPO = os.environ.get("STRATA_HF_REPO", "").strip()
HF_FILE = os.environ.get("STRATA_HF_FILE", "").strip()
BACKEND = os.environ.get("STRATA_BACKEND", "auto").strip().lower()
VISION = os.environ.get("STRATA_VISION", "auto").strip().lower()
MTP = os.environ.get("STRATA_MTP", "auto").strip().lower()
KV = os.environ.get("STRATA_KV", "").strip().lower()
PARALLEL = int(os.environ.get("STRATA_PARALLEL", "0") or "0")
CTX = int(os.environ.get("STRATA_CTX", "0") or "0")
REMOTE_PORT = int(os.environ.get("STRATA_REMOTE_PORT", "8081") or "8081")
SERVE_MODEL_ID = os.environ.get("STRATA_SERVE_MODEL_ID", "active").strip()
PRESET_NAME = os.environ.get("STRATA_SESSION", "strata").strip()

SOURCE_BUILD = os.environ.get("STRATA_SOURCE_BUILD", "0") == "1"
SKIP_PREP = os.environ.get("STRATA_SKIP_PREP", "0") == "1"
CACHE_KEY = os.environ.get("STRATA_CACHE_KEY", "").strip()
TARGET_TAG = os.environ.get("STRATA_TARGET_TAG", "nemochonk").strip()
RESTORE_CACHE = os.environ.get("STRATA_RESTORE_CACHE", "").strip()
RESTORE_PARTS = int(os.environ.get("STRATA_RESTORE_PARTS", "0") or "0")
RESTORE_SHA256 = os.environ.get("STRATA_RESTORE_SHA256", "").strip().lower()
SAVE_CACHE = os.environ.get("STRATA_SAVE_CACHE", "0") == "1"

MODELS_DIR = Path("/content/strata-models")
STRATA_DIR = Path("/content/Strata")
BUILD_ROOT = Path("/content/strata-build") / TARGET_TAG
CHUNK_SIZE = 6 * 1024 * 1024


def run(cmd, cwd=None, check=True, env=None):
    print(f"+ {' '.join(cmd)}", flush=True)
    run_env = os.environ.copy()
    run_env["PYTHONUNBUFFERED"] = "1"
    if env:
        run_env.update(env)
    proc = subprocess.Popen(
        cmd,
        cwd=cwd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
        errors="replace",
        env=run_env,
    )
    if proc.stdout is not None:
        for line in proc.stdout:
            print(line, end="", flush=True)
    rc = proc.wait()
    if check and rc != 0:
        raise subprocess.CalledProcessError(rc, cmd)
    return rc


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while True:
            chunk = f.read(1024 * 1024)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest().lower()


def find_strata_bin() -> str:
    local_bin = Path.home() / ".local" / "bin" / "strata"
    if local_bin.is_file() and os.access(local_bin, os.X_OK):
        return str(local_bin)
    found = shutil.which("strata")
    if found:
        return found
    return ""


def ensure_strata_terminal() -> str:
    existing = find_strata_bin()
    if existing:
        print(f"[colab-strata] Strata Terminal già installato: {existing}", flush=True)
        return existing
    print("=== Installazione Strata Terminal (release ufficiale firmata) ===", flush=True)
    inst_cmd = (
        "curl -fsSL --connect-timeout 15 --max-time 120 "
        "https://github.com/Niko1221/Strata/releases/latest/download/install.sh "
        "-o /tmp/strata-install.sh && sh /tmp/strata-install.sh"
    )
    run(["bash", "-lc", inst_cmd])
    installed = find_strata_bin()
    if not installed:
        raise RuntimeError("Installazione di Strata Terminal terminata ma binario 'strata' non trovato.")
    return installed


def update_run_defaults():
    cfg_path = Path.home() / ".config" / "strata" / "run-defaults.json"
    cfg_path.parent.mkdir(parents=True, exist_ok=True)
    data = {}
    if cfg_path.exists():
        raw = cfg_path.read_text(encoding="utf-8").strip()
        if raw:
            try:
                loaded = json.loads(raw)
                if isinstance(loaded, dict):
                    data = loaded
            except json.JSONDecodeError:
                pass
    if SERVE_MODEL_ID:
        aliases = data.get("aliases")
        if not isinstance(aliases, list):
            aliases = []
        if SERVE_MODEL_ID not in aliases:
            aliases.append(SERVE_MODEL_ID)
        data["aliases"] = aliases
    if "anthropic_thinking" not in data:
        data["anthropic_thinking"] = "on_request"
    cfg_path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    print(f"[colab-strata] Aggiornato {cfg_path} (aliases={data.get('aliases')})", flush=True)


def restore_build_cache() -> bool:
    archive_path = Path(RESTORE_CACHE)
    part_paths = []
    try:
        if RESTORE_PARTS > 0:
            with archive_path.open("wb") as out_f:
                for i in range(RESTORE_PARTS):
                    part_p = Path(f"/content/strata-build-cache.part{i:03d}")
                    part_paths.append(part_p)
                    out_f.write(part_p.read_bytes())
        if not archive_path.exists():
            print("[colab-strata] Warning: archivio cache assente su VM; procedo con compilazione normale.", flush=True)
            return False
        if RESTORE_SHA256:
            actual = sha256_file(archive_path)
            if actual != RESTORE_SHA256:
                print(f"[colab-strata] Warning: SHA-256 cache non valido ({actual} != {RESTORE_SHA256}); ricompilo.", flush=True)
                return False

        BUILD_ROOT.mkdir(parents=True, exist_ok=True)
        root_resolved = BUILD_ROOT.resolve()
        extracted = 0
        with tarfile.open(archive_path, "r:xz") as tf:
            members = tf.getmembers()
            for m in members:
                if m.issym() or m.islnk() or m.ischr() or m.isblk() or m.isfifo():
                    raise ValueError(f"Tipo membro tar non sicuro: {m.name}")
                rel = Path(m.name)
                if rel.is_absolute() or ".." in rel.parts:
                    raise ValueError(f"Percorso tar non sicuro: {m.name}")
                dest = (root_resolved / rel).resolve()
                if dest != root_resolved and root_resolved not in dest.parents:
                    raise ValueError(f"Percorso fuori da {BUILD_ROOT}: {m.name}")
            for m in members:
                dest = BUILD_ROOT / m.name
                if m.isdir():
                    dest.mkdir(parents=True, exist_ok=True)
                    continue
                if not m.isreg():
                    continue
                dest.parent.mkdir(parents=True, exist_ok=True)
                src_f = tf.extractfile(m)
                if src_f is None:
                    continue
                with src_f, dest.open("wb") as out_f:
                    while True:
                        buf = src_f.read(1024 * 1024)
                        if not buf:
                            break
                        out_f.write(buf)
                mode = m.mode & 0o777
                if mode:
                    os.chmod(dest, mode)
                extracted += 1
        if extracted == 0:
            return False
        if CACHE_KEY:
            (BUILD_ROOT / ".colab_strata_cache_key").write_text(CACHE_KEY, encoding="utf-8")
        print(f"[colab-strata] Ripristinati {extracted} file di build Strata CUDA dalla cache locale.", flush=True)
        return True
    except Exception as exc:
        print(f"[colab-strata] Warning: ripristino cache fallito ({exc}); ricompilo normalmente.", flush=True)
        return False
    finally:
        for p in part_paths:
            p.unlink(missing_ok=True)
        archive_path.unlink(missing_ok=True)


def build_from_source(strata_bin: str):
    if not (STRATA_DIR / ".git").exists():
        run(["git", "clone", "--depth", "1", "https://github.com/Niko1221/Strata.git", str(STRATA_DIR)])
    if not shutil.which("cmake") or not shutil.which("ninja"):
        run(["bash", "-lc", "apt-get update -qq && apt-get install -y -qq cmake ninja-build build-essential"])

    src_dir = STRATA_DIR / "engine" / "src" / "nemochonk" if FAMILY.lower() == "nemochonk" else STRATA_DIR / "engine"
    BUILD_ROOT.mkdir(parents=True, exist_ok=True)
    cmake_cfg = [
        "cmake", "-S", str(src_dir), "-B", str(BUILD_ROOT),
        "-G", "Ninja", "-DCMAKE_BUILD_TYPE=Release",
        "-DCMAKE_CUDA_ARCHITECTURES=native",
    ]
    if FAMILY.lower() != "nemochonk":
        cmake_cfg.append("-DSTRATA_ENABLE_CUDA=ON")
    run(cmake_cfg)
    run(["cmake", "--build", str(BUILD_ROOT), "-j"])

    exe_name = "strata-nemochonk" if FAMILY.lower() == "nemochonk" else "strata"
    exe_path = BUILD_ROOT / exe_name
    if exe_path.is_file():
        print(f"=== Registrazione engine locale via strata components add-build ({exe_path}) ===", flush=True)
        run([strata_bin, "components", "add-build", str(BUILD_ROOT)], check=False)


def pack_build_cache():
    if not CACHE_KEY or not BUILD_ROOT.exists():
        return
    try:
        candidates = []
        for fn in ("strata-nemochonk", "strata", "BUILD.json"):
            p = BUILD_ROOT / fn
            if p.is_file():
                candidates.append((p, fn))
        for p in BUILD_ROOT.glob("*.so*"):
            if p.is_file():
                candidates.append((p, p.name))
        if not candidates:
            return
        out_archive = Path("/content/strata-build-cache-out.tar.xz")
        out_archive.unlink(missing_ok=True)
        with tarfile.open(out_archive, "w:xz", preset=3) as tf:
            for p, arcname in sorted(candidates, key=lambda x: x[1]):
                tf.add(p, arcname=arcname, recursive=False)
        size_bytes = out_archive.stat().st_size
        digest = sha256_file(out_archive)
        (BUILD_ROOT / ".colab_strata_cache_key").write_text(CACHE_KEY, encoding="utf-8")

        parts = 0
        remote_prefix = "/content/strata-build-cache-out"
        if size_bytes > CHUNK_SIZE:
            with out_archive.open("rb") as in_f:
                idx = 0
                while True:
                    chunk = in_f.read(CHUNK_SIZE)
                    if not chunk:
                        break
                    Path(f"{remote_prefix}.part{idx:03d}").write_bytes(chunk)
                    idx += 1
                parts = idx
            out_archive.unlink(missing_ok=True)

        info = {
            "cache_key": CACHE_KEY,
            "remote_path": str(out_archive),
            "remote_prefix": remote_prefix,
            "parts": parts,
            "size_bytes": size_bytes,
            "sha256": digest,
            "file_count": len(candidates),
        }
        print(f"STRATA_CACHE_SAVED_JSON:{json.dumps(info)}", flush=True)
    except Exception as exc:
        print(f"[colab-strata] Warning: impacchettamento cache fallito ({exc}).", flush=True)


if not SKIP_PREP:
    print("=== Hardware & Disco VM ===", flush=True)
    run(["bash", "-lc", "nvidia-smi || true"], check=False)
    run(["free", "-h"], check=False)
    run(["df", "-h", "/content"], check=False)

strata_bin = ensure_strata_terminal()
MODELS_DIR.mkdir(parents=True, exist_ok=True)

if SOURCE_BUILD:
    restored_ok = False
    if RESTORE_CACHE:
        restored_ok = restore_build_cache()
    if not restored_ok:
        build_from_source(strata_bin)
        if SAVE_CACHE:
            pack_build_cache()
    else:
        run([strata_bin, "components", "add-build", str(BUILD_ROOT)], check=False)

update_run_defaults()

launch_cmd = [
    strata_bin, "launch",
    "--yes", "--no-tui",
    "--access", "local",
    "--port", str(REMOTE_PORT),
    "--no-api-key",
    "--data-dir", str(MODELS_DIR),
    "--save-preset", PRESET_NAME,
    "--restart",
]

if CTX > 0:
    launch_cmd.extend(["--context", str(CTX)])
if BACKEND and BACKEND != "auto":
    launch_cmd.extend(["--backend", BACKEND])
if VISION and VISION != "auto":
    launch_cmd.extend(["--vision", VISION])
if MTP and MTP != "auto":
    launch_cmd.extend(["--mtp", MTP])
if KV:
    launch_cmd.extend(["--kv", KV])
if PARALLEL > 0:
    launch_cmd.extend(["--parallel", str(PARALLEL)])

if HF_REPO and HF_FILE:
    print(f"=== Download GGUF custom da Hugging Face: {HF_REPO} ({HF_FILE}) ===", flush=True)
    try:
        import huggingface_hub  # noqa: F401
    except ImportError:
        run([sys.executable, "-m", "pip", "install", "-q", "huggingface_hub"])
    from huggingface_hub import snapshot_download
    custom_dir = MODELS_DIR / "custom"
    custom_dir.mkdir(parents=True, exist_ok=True)
    patterns = [HF_FILE]
    if VISION != "off":
        patterns.append("*mmproj*")
    snapshot_download(repo_id=HF_REPO, allow_patterns=patterns, local_dir=str(custom_dir))
    matches = sorted(custom_dir.rglob(HF_FILE))
    if not matches:
        raise FileNotFoundError(f"Nessun file corrispondente a '{HF_FILE}' scaricato in {custom_dir}")
    first_file = matches[0]
    launch_cmd.extend(["--model-path", str(first_file)])
else:
    print(f"=== Launch modello catalogo Strata: {FAMILY} / {MODEL} ===", flush=True)
    launch_cmd.extend(["--family", FAMILY, "--model", MODEL])

print("=== Avvio server Strata ===", flush=True)
run(launch_cmd)

base_url = f"http://127.0.0.1:{REMOTE_PORT}"
deadline = time.time() + 180
ready = False
while time.time() < deadline:
    try:
        with urllib.request.urlopen(base_url + "/health", timeout=3) as resp:
            if resp.status == 200:
                ready = True
                break
    except Exception:
        pass
    time.sleep(2)

if not ready:
    print("=== Strata non pronto entro il timeout su /health ===", file=sys.stderr, flush=True)
    run([strata_bin, "launch", "--status"], check=False)
    sys.exit(1)

models_payload = {}
try:
    with urllib.request.urlopen(base_url + "/v1/models", timeout=5) as resp:
        models_payload = json.loads(resp.read().decode("utf-8", "ignore"))
except Exception:
    pass

print("=== Strata PRONTO ===", flush=True)
print(json.dumps({
    "loaded_model": HF_REPO if HF_REPO else f"{FAMILY}/{MODEL}",
    "alias": SERVE_MODEL_ID,
    "url": base_url,
    "v1_models": [x.get("id") for x in (models_payload.get("data") or []) if isinstance(x, dict)],
}, indent=2), flush=True)
'@

    $tempPy = Join-Path $env:TEMP ("colab-strata-setup-" + [guid]::NewGuid().ToString('N') + '.py')
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($tempPy, $pyTemplate, $utf8NoBom)
    return $tempPy
}

function Resolve-EffortList {
    $allowed = @('off', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max')
    $resolved = New-Object System.Collections.Generic.List[string]

    if ($Efforts -and $Efforts.Count -gt 0) {
        foreach ($entry in $Efforts) {
            foreach ($part in ($entry -split ',')) {
                $val = $part.Trim().ToLowerInvariant()
                if (-not $val) { continue }
                if ($allowed -notcontains $val) {
                    throw "Valore effort non valido: '$val'. Valori ammessi: $($allowed -join ', ')"
                }
                if (-not $resolved.Contains($val)) {
                    [void]$resolved.Add($val)
                }
            }
        }
    }

    if ($resolved.Count -eq 0) {
        if (-not $HfRepo -and $Family -eq 'nemochonk') {
            return @('off', 'low', 'high', 'max')
        }
        if (-not $HfRepo -and ($Family -like 'qwen4*' -or $Model -like 'qwen4*')) {
            return @('off', 'low', 'high', 'xhigh')
        }
        return @('off', 'low', 'medium', 'high', 'xhigh')
    }

    return $resolved.ToArray()
}

function Find-JsonObjectSpan {
    param(
        [string]$Text,
        [string]$PropertyName
    )
    $pattern = '"' + [regex]::Escape($PropertyName) + '"\s*:\s*\{'
    $m = [regex]::Match($Text, $pattern)
    if (-not $m.Success) {
        return $null
    }
    $braceStart = $Text.IndexOf('{', $m.Index)
    if ($braceStart -lt 0) {
        return $null
    }

    $depth = 0
    $inString = $false
    $escaped = $false
    for ($i = $braceStart; $i -lt $Text.Length; $i++) {
        $ch = $Text[$i]
        if ($inString) {
            if ($escaped) {
                $escaped = $false
            } elseif ($ch -eq '\') {
                $escaped = $true
            } elseif ($ch -eq '"') {
                $inString = $false
            }
            continue
        }
        if ($ch -eq '"') {
            $inString = $true
        } elseif ($ch -eq '{') {
            $depth++
        } elseif ($ch -eq '}') {
            $depth--
            if ($depth -eq 0) {
                return @{
                    Start = $m.Index
                    End   = $i + 1
                }
            }
        }
    }
    throw "Oggetto JSON non bilanciato per la chiave '$PropertyName'."
}

function Sync-OpenCodeColabStrataConfig {
    $opencodeConfigPath = Join-Path $env:USERPROFILE '.config\opencode\opencode.json'
    $effortList = @(Resolve-EffortList)

    if ($Ctx -gt 0) {
        $ctxTokens = $Ctx
        $outTokens = if ($ctxTokens -ge 131072) { 16384 } elseif ($ctxTokens -ge 65536) { 8192 } else { 4096 }
        $inTokens = [Math]::Max(1024, $ctxTokens - $outTokens)
    } else {
        $ctxTokens = 262144
        $outTokens = 16384
        $inTokens = 245760
    }

    $baseUrl = "http://127.0.0.1:$LocalPort/v1"
    $inputModalities = if ($Vision -eq 'off') { @('text') } else { @('text', 'image') }

    if ($DryRun) {
        Write-Host "[DryRun] Sync OpenCode ($opencodeConfigPath): baseURL=$baseUrl, context=$ctxTokens, input=$inTokens, output=$outTokens, efforts=$($effortList -join ','), modalita=$($inputModalities -join ',')"
        if ($ReloadOpenCode) {
            Write-Host "[DryRun] opencode reload (-ReloadOpenCode)"
        } else {
            Write-Host "[DryRun] opencode reload NON eseguito (usa -ReloadOpenCode se vuoi ricaricare subito)."
        }
        return
    }

    if (-not (Test-Path -LiteralPath $opencodeConfigPath)) {
        throw "File di configurazione OpenCode non trovato: $opencodeConfigPath"
    }

    $raw = [System.IO.File]::ReadAllText($opencodeConfigPath, [System.Text.Encoding]::UTF8)

    $variants = New-Object System.Collections.Generic.List[object]
    foreach ($eff in $effortList) {
        $enableThinking = ($eff -notin @('off', 'none'))
        $bodyEff = if ($eff -eq 'off') { 'none' } else { $eff }
        [void]$variants.Add([ordered]@{
            id   = $eff
            body = [ordered]@{
                reasoning_effort = $bodyEff
                enable_thinking  = $enableThinking
            }
        })
    }

    $providerObj = [ordered]@{
        name          = 'Colab Strata'
        package       = '@opencode/ai/providers/openai-compatible'
        settings      = [ordered]@{
            baseURL = $baseUrl
            apiKey  = 'strata-local'
        }
        compatibility = [ordered]@{
            maxTokensField = 'max_tokens'
            reasoningField = 'reasoning_content'
        }
        models        = [ordered]@{
            $ServeModelId = [ordered]@{
                name         = "Colab Strata ($ServeModelId)"
                capabilities = [ordered]@{
                    tools     = $true
                    reasoning = [ordered]@{
                        supported = $true
                        toggle    = $true
                        effort    = $effortList
                    }
                    input     = $inputModalities
                    output    = @('text')
                }
                variants     = $variants.ToArray()
                limit        = [ordered]@{
                    context = $ctxTokens
                    input   = $inTokens
                    output  = $outTokens
                }
            }
        }
    }

    $nl = if ($raw.Contains("`r`n")) { "`r`n" } else { "`n" }
    $jsonBlock = ($providerObj | ConvertTo-Json -Depth 10) -replace "`r?`n", "$nl    "
    $replacement = '"colab-strata": ' + $jsonBlock

    $span = Find-JsonObjectSpan -Text $raw -PropertyName 'colab-strata'
    if ($null -ne $span) {
        $updated = $raw.Substring(0, $span.Start) + $replacement + $raw.Substring($span.End)
    } else {
        $provSpan = Find-JsonObjectSpan -Text $raw -PropertyName 'providers'
        if ($null -eq $provSpan) {
            throw "Chiave 'providers' non trovata in $opencodeConfigPath. Aggiungi prima il blocco da opencode.provider.example.json."
        }
        $provText = $raw.Substring($provSpan.Start, $provSpan.End - $provSpan.Start)
        $openBrace = $provText.IndexOf('{')
        $innerAfter = $provText.Substring($openBrace + 1).Trim()
        $insertPos = $provSpan.Start + $openBrace + 1
        if ($innerAfter -eq '}') {
            $insertion = "${nl}    $replacement${nl}  "
        } else {
            $insertion = "${nl}    $replacement,"
        }
        $updated = $raw.Substring(0, $insertPos) + $insertion + $raw.Substring($insertPos)
    }

    # Validazione sintassi JSON prima di scrivere su disco
    $null = $updated | ConvertFrom-Json

    if ($updated -ne $raw) {
        $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
        [System.IO.File]::WriteAllText($opencodeConfigPath, $updated, $utf8NoBom)
        Write-Host "[colab-strata] OpenCode aggiornato: context=$ctxTokens, efforts=$($effortList -join ',')" -ForegroundColor Green
    } else {
        Write-Host "[colab-strata] OpenCode già allineato (context=$ctxTokens, efforts=$($effortList -join ','))." -ForegroundColor Cyan
    }

    if ($ReloadOpenCode) {
        $opencodeExe = Resolve-ToolPath 'opencode'
        & $opencodeExe reload
        if ($LASTEXITCODE -ne 0) {
            Write-Host "Nota: opencode reload ha restituito exit code $LASTEXITCODE." -ForegroundColor Yellow
        }
    } else {
        Write-Host "[colab-strata] Nota: opencode reload non eseguito. Lancia 'opencode reload' quando OpenCode è idle (oppure passa -ReloadOpenCode)." -ForegroundColor Yellow
    }
}

function Sync-CodexRouterColabStrataConfig {
    $routerScript = Join-Path $env:LOCALAPPDATA 'codex-router\codex-router.ps1'
    $codexRouterDir = Join-Path $env:USERPROFILE '.codex\codex-router'
    $genericProvidersPath = Join-Path $codexRouterDir 'generic-providers.json'
    $userModelsPath = Join-Path $codexRouterDir 'user-models.json'

    $baseUrl = "http://127.0.0.1:$LocalPort/v1"
    $ctxTokens = if ($Ctx -gt 0) { $Ctx } else { 262144 }
    $autoCompact = [int][Math]::Floor($ctxTokens * 0.85)
    $slug = "colab-strata/$ServeModelId"

    $codexAllowed = @('minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra')
    $rawEfforts = @(Resolve-EffortList)
    $codexEfforts = @($rawEfforts | Where-Object { $codexAllowed -contains $_ })
    if ($codexEfforts.Count -eq 0) {
        $codexEfforts = @('low', 'high', 'max')
    }

    $descMap = @{
        'minimal' = 'Least thinking'
        'low'     = 'Brief reasoning'
        'medium'  = 'Balanced reasoning'
        'high'    = 'Deep reasoning'
        'xhigh'   = 'Extended reasoning'
        'max'     = 'Maximum reasoning'
        'ultra'   = 'Maximum reasoning'
    }
    $reasoningLevels = @()
    foreach ($e in $codexEfforts) {
        $reasoningLevels += @{
            effort      = $e
            description = $descMap[$e]
        }
    }
    $defaultEffort = if ($codexEfforts -contains 'high') { 'high' } else { $codexEfforts[-1] }
    $inputModalities = if ($Vision -eq 'off') { @('text') } else { @('text', 'image') }

    if ($DryRun) {
        Write-Host "[DryRun] Sync codex-router -> $slug ($baseUrl, context=$ctxTokens, autoCompact=$autoCompact, efforts=$($codexEfforts -join ','), default=$defaultEffort, modalita=$($inputModalities -join ','))"
        if ($RestartCodexRouter) {
            Write-Host "[DryRun] $routerScript providers generic edit colab-strata --name `"Colab Strata`" --base-url $baseUrl --allow-private"
        }
        return
    }

    if (-not (Test-Path -LiteralPath $routerScript)) {
        throw "Installazione codex-router non trovata in $routerScript"
    }

    $hasProvider = $false
    $existingBaseUrl = ''
    if (Test-Path -LiteralPath $genericProvidersPath) {
        $gpRaw = [System.IO.File]::ReadAllText($genericProvidersPath, [System.Text.Encoding]::UTF8)
        if (-not [string]::IsNullOrWhiteSpace($gpRaw)) {
            $gpDoc = $gpRaw | ConvertFrom-Json
            $gpEntry = $gpDoc.providers | Where-Object { $_.id -eq 'colab-strata' } | Select-Object -First 1
            if ($gpEntry) {
                $hasProvider = $true
                $existingBaseUrl = [string]$gpEntry.baseUrl
            }
        }
    }

    $needsRepublish = $false
    if (-not $hasProvider) {
        Write-Host "[colab-strata] Registrazione generic provider 'colab-strata' in codex-router..." -ForegroundColor Cyan
        & $routerScript providers generic add colab-strata --name "Colab Strata" --base-url $baseUrl --adapter openai-chat --allow-private --description "Dynamic local model served via colab-strata SSH tunnel"
        if ($LASTEXITCODE -ne 0) {
            throw "Registrazione provider colab-strata in codex-router fallita (exit code $LASTEXITCODE)."
        }
        $needsRepublish = $true
    }

    $hasModel = $false
    if (Test-Path -LiteralPath $userModelsPath) {
        $umRaw = [System.IO.File]::ReadAllText($userModelsPath, [System.Text.Encoding]::UTF8)
        if (-not [string]::IsNullOrWhiteSpace($umRaw)) {
            $umDoc = $umRaw | ConvertFrom-Json
            $umEntry = $umDoc.models | Where-Object { $_.slug -eq $slug } | Select-Object -First 1
            if ($umEntry) {
                $hasModel = $true
            }
        }
    }

    if (-not $hasModel) {
        Write-Host "[colab-strata] Registrazione modello '$slug' in codex-router..." -ForegroundColor Cyan
        & $routerScript providers generic add-model colab-strata $ServeModelId
        if ($LASTEXITCODE -ne 0) {
            throw "Registrazione modello $slug in codex-router fallita (exit code $LASTEXITCODE)."
        }
        $needsRepublish = $true
    }

    $umRaw2 = [System.IO.File]::ReadAllText($userModelsPath, [System.Text.Encoding]::UTF8)
    $umDoc2 = $umRaw2 | ConvertFrom-Json
    $targetModel = $null
    foreach ($m in $umDoc2.models) {
        if ($m.slug -eq $slug) {
            $targetModel = $m
            break
        }
    }
    if ($null -eq $targetModel) {
        throw "Modello '$slug' non trovato in $userModelsPath dopo la registrazione."
    }

    Set-JsonProperty -Target $targetModel -Name 'displayName' -Value "Colab Strata ($ServeModelId)"
    Set-JsonProperty -Target $targetModel -Name 'description' -Value "Dynamic model served via colab-strata SSH tunnel on $baseUrl (default: Mistral 5 Nano NemoChonk-Nano-95B-A7B GSQ-RCO-IQ3_S 256K)."
    Set-JsonProperty -Target $targetModel -Name 'contextWindow' -Value $ctxTokens
    Set-JsonProperty -Target $targetModel -Name 'autoCompact' -Value $autoCompact
    Set-JsonProperty -Target $targetModel -Name 'defaultEffort' -Value $defaultEffort
    Set-JsonProperty -Target $targetModel -Name 'reasoningLevels' -Value $reasoningLevels
    Set-JsonProperty -Target $targetModel -Name 'inputModalities' -Value $inputModalities

    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($userModelsPath, ($umDoc2 | ConvertTo-Json -Depth 12), $utf8NoBom)
    Write-Host "[colab-strata] codex-router aggiornato in user-models.json: $slug (context=$ctxTokens, efforts=$($codexEfforts -join ','))." -ForegroundColor Green

    if ($existingBaseUrl -and ($existingBaseUrl -ne $baseUrl)) {
        $needsRepublish = $true
    }

    if ($RestartCodexRouter) {
        Write-Host "[colab-strata] Ripubblicazione catalogo e riavvio servizio codex-router..." -ForegroundColor Cyan
        & $routerScript providers generic edit colab-strata --name "Colab Strata" --base-url $baseUrl --allow-private
        if ($LASTEXITCODE -ne 0) {
            Write-Host "Nota: ripubblicazione codex-router ha restituito exit code $LASTEXITCODE." -ForegroundColor Yellow
        } else {
            Write-Host "[colab-strata] Catalogo codex-router ripubblicato. Riavvia Codex se era già aperto per vedere le modifiche nel picker." -ForegroundColor Cyan
        }
    } else {
        $repubCmd = "& `"$routerScript`" providers generic edit colab-strata --name `"Colab Strata`" --base-url `"$baseUrl`" --allow-private"
        if ($needsRepublish) {
            Write-Host "[colab-strata] Nota: per applicare le modifiche al catalogo/porta senza riavviare ora il servizio, esegui quando Codex è idle:" -ForegroundColor Yellow
        } else {
            Write-Host "[colab-strata] Nota: servizio codex-router non riavviato. Quando Codex è idle esegui:" -ForegroundColor Yellow
        }
        Write-Host "  $repubCmd"
        Write-Host "  (oppure passa -RestartCodexRouter; poi chiudi e riapri Codex)." -ForegroundColor Yellow
    }
}

# Validazione parametri
if ([bool]$HfRepo -xor [bool]$HfFile) {
    throw "Se specifichi -HfRepo o -HfFile devi indicarli entrambi."
}
if ($AllocRetries -lt 0) {
    throw "AllocRetries deve essere >= 0."
}
if ($AllocRetryDelaySec -lt 1) {
    throw "AllocRetryDelaySec deve essere >= 1."
}
if ($ReuseSession -and $Attach) {
    throw "Non puoi usare insieme -ReuseSession e -Attach."
}
if ($NoBuildCache -and $RebuildCache) {
    throw "Non puoi usare insieme -NoBuildCache e -RebuildCache."
}
if ($Days -lt 1) {
    throw "Days deve essere >= 1."
}
if ($IntervalSec -lt 2) {
    throw "IntervalSec deve essere >= 2."
}
if ($Parallel -lt 0 -or $Parallel -gt 64) {
    throw "Parallel deve essere compreso tra 0 (default) e 64."
}

$needColab = (-not $DryRun) -and ($Action -notin @('models', 'sync-opencode', 'sync-codex-router', 'cache')) -and -not ($Action -eq 'usage' -and $NoFetch)
$colabExe = if ($needColab) {
    Resolve-ToolPath 'colab'
} else {
    $c = Get-Command 'colab' -ErrorAction SilentlyContinue
    if ($c) { $c.Source } else { 'colab' }
}

$needSsh = (-not $DryRun) -and ($Action -in @('up', 'tunnel')) -and -not ($Action -eq 'up' -and $NoTunnel)
$sshExe = if ($needSsh) {
    Resolve-ToolPath 'ssh'
} else {
    $s = Get-Command 'ssh' -ErrorAction SilentlyContinue
    if ($s) { $s.Source } else { 'ssh' }
}

if (($Action -eq 'tunnel' -or ($Action -eq 'up' -and -not $NoTunnel)) -and -not $DryRun) {
    if (-not (Test-Path -LiteralPath $SshKey)) {
        throw "Chiave SSH non trovata: $SshKey"
    }
}

switch ($Action) {
    'attach' {
        if ($DryRun) {
            $epLabel = if ($Endpoint) { " (endpoint=$Endpoint)" } else { " (auto-rilevamento VM [?])" }
            Write-Host "[DryRun] Attach di una VM Colab attiva alla sessione '$Session'$epLabel"
            Write-Host "[DryRun] Aggiornamento di ~/.config/colab-cli/sessions.json + $colabExe status -s $Session"
            break
        }
        Attach-ColabSession -ColabExe $colabExe
        Write-Host ""
        Write-Host "Sessione '$Session' pronta. Prossimi comandi utili:" -ForegroundColor Cyan
        Write-Host "  colab-strata -ReuseSession -Session $Session"
        Write-Host "  colab-strata status -Session $Session"
        Write-Host "  colab-strata tunnel -Session $Session"
        break
    }

    'sync-opencode' {
        Sync-OpenCodeColabStrataConfig
        break
    }

    'sync-codex-router' {
        Sync-CodexRouterColabStrataConfig
        break
    }

    'cache' {
        Show-OrClearBuildCache
        break
    }

    'usage' {
        Show-ColabUsageReport -ColabExe $colabExe
        break
    }

    'watch' {
        Invoke-ColabStrataWatch -ColabExe $colabExe
        exit 0
    }

    'models' {
        $catalog = @(
            'nemochonk / GSQ-RCO-IQ3_S  | Mistral 5 Nano NemoChonk-Nano-95B-A7B GSQ-RCO IQ3_S (DEFAULT, 37.22 GiB, 99.9% qualità)',
            'nemochonk / GSQ-RCO-IQ3_XXS| Mistral 5 Nano NemoChonk-Nano-95B-A7B GSQ-RCO IQ3_XXS (34.47 GiB, 99.8% qualità)',
            'nemochonk / GSQ-RCO-IQ2_S  | Mistral 5 Nano NemoChonk-Nano-95B-A7B GSQ-RCO IQ2_S (31.71 GiB)',
            'nemochonk / GSQ-RCO-IQ2_XS | Mistral 5 Nano NemoChonk-Nano-95B-A7B GSQ-RCO IQ2_XS (28.95 GiB)',
            'nemochonk / Compact        | Strata native Compact pack (35.53 GiB)',
            'nemochonk / Ultra          | Strata native Ultra pack (47.22 GiB, MXFP4)',
            'qwen4-35b-a3b / Balanced   | Qwen4-35B-A3B Strata Balanced (22.64 GB)',
            'qwen4-35b-a3b / Compact    | Qwen4-35B-A3B Strata Compact (11.49 GB)',
            'qwen / Q2_0                | Qwen3.8-Flash-Next ISTA-DASLab Q2_0 (37.6 GB RAM+VRAM)',
            'qwen / IQ2_XS              | Qwen3.8-Flash-Next ISTA-DASLab IQ2_XS (39.2 GB RAM+VRAM)',
            'qwen / IQ3_XXS             | Qwen3.8-Flash-Next ISTA-DASLab IQ3_XXS (47.0 GB RAM+VRAM)',
            'coder / IQ1_M              | Qwen3.8-Flash-Next Coder IQ1_M (29.6 GB shard 1)',
            'qwen36 / UD-Q4_K_XL        | Qwen3.6-35B-A3B Unsloth UD-Q4_K_XL (22.9 GB)',
            'inkling-2-mini / SQ-20     | Inkling-2-Mini Strata SQ-20 (19.4 GB)'
        )
        Write-Host "Catalogo rapido Strata:" -ForegroundColor Cyan
        $catalog | ForEach-Object { Write-Host "  $_" }
        break
    }

    'status' {
        if ($DryRun) {
            Write-Host "[DryRun] $colabExe status -s $Session"
            Write-Host "[DryRun] $colabExe exec -s $Session <strata launch --status + strata status --url http://127.0.0.1:$RemotePort + /health>"
            break
        }
        & $colabExe status -s $Session
        $remoteStatusCmd = "export PATH=`"`$HOME/.local/bin:`$PATH`"; strata launch --status || true; strata status --url http://127.0.0.1:$RemotePort || true; curl -fsS http://127.0.0.1:$RemotePort/health || true; echo ''"
        Invoke-RemoteShellCommand -ColabExe $colabExe -RemoteShellCmd $remoteStatusCmd
        break
    }

    'logs' {
        if ($DryRun) {
            Write-Host "[DryRun] $colabExe exec -s $Session <ultime $Lines righe da ~/.local/state/strata/**/*.log o strata logs>"
            break
        }
        $remoteLogsPy = @"
import pathlib, subprocess, sys
lines = $Lines
roots = [pathlib.Path.home() / '.local' / 'state' / 'strata', pathlib.Path('/content')]
cands = []
for r in roots:
    if not r.exists():
        continue
    for p in r.rglob('*.log'):
        if p.is_file() and (r != pathlib.Path('/content') or 'strata' in p.name.lower()):
            try:
                cands.append((p.stat().st_mtime, p))
            except OSError:
                pass
if cands:
    cands.sort(key=lambda x: x[0], reverse=True)
    best = cands[0][1]
    print(f'=== {best} (ultime {lines} righe) ===')
    txt = best.read_text(encoding='utf-8', errors='ignore').splitlines()
    for ln in txt[-lines:]:
        print(ln)
    sys.exit(0)
sys.exit(subprocess.call(['bash', '-lc', f'export PATH="\$HOME/.local/bin:\$PATH"; strata logs --lines {lines}']))
"@
        $remoteLogsPy | & $colabExe exec -s $Session
        break
    }

    'stop' {
        if ($DryRun) {
            Write-Host "[DryRun] $colabExe exec -s $Session <strata launch --stop>"
            Write-Host "[DryRun] $colabExe stop -s $Session"
            Write-Host "[DryRun] Registrazione evento 'stop' in '$UsageLogPath'"
            break
        }
        $prevStartBal = Get-LastSessionStartBalance -SessionName $Session
        try {
            Invoke-RemoteShellCommand -ColabExe $colabExe -RemoteShellCmd 'export PATH="$HOME/.local/bin:$PATH"; strata launch --stop || true' 2>$null | Out-Null
        } catch {
        }
        & $colabExe stop -s $Session
        $stopRc = $LASTEXITCODE
        if ($stopRc -eq 0) {
            $stopEntry = Add-ColabUsageLogEntry -ColabExe $colabExe -EventName 'stop' -SessionName $Session -TargetGpu '' -TargetModel ''
            if ($stopEntry -and $null -ne $prevStartBal) {
                $sessCu = [Math]::Max(0.0, $prevStartBal - $stopEntry.balance)
                Write-Host ("[colab-strata] Consumo sessione '{0}': {1:F2} CU (saldo residuo: {2:F2} CU)" -f $Session, $sessCu, $stopEntry.balance) -ForegroundColor Green
            }
        }
        exit $stopRc
    }

    'tunnel' {
        $sshArgs = Get-SshTunnelArgs -ColabExe $colabExe -KeyPath $SshKey
        if ($DryRun) {
            Write-Host "[DryRun] $sshExe $($sshArgs -join ' ')"
            break
        }
        Write-Host "Tunnel SSH privato attivo verso sessione '$Session':" -ForegroundColor Green
        Write-Host "  Browser UI/Monitor: http://127.0.0.1:$LocalPort/"
        Write-Host "  OpenAI API        : http://127.0.0.1:$LocalPort/v1"
        Write-Host "  Anthropic API     : http://127.0.0.1:$LocalPort"
        Write-Host "  Health / Telemetry: http://127.0.0.1:$LocalPort/health"
        Write-Host "Premi Ctrl+C per chiudere il tunnel (la VM resta attiva; usa 'colab-strata stop -Session $Session' per rilasciarla)." -ForegroundColor Yellow
        & $sshExe @sshArgs
        exit $LASTEXITCODE
    }

    'up' {
        $newArgs = Get-ColabNewArgs
        $sshArgs = Get-SshTunnelArgs -ColabExe $colabExe -KeyPath $SshKey
        $effectiveKeepOnExit = $KeepOnExit.IsPresent -or $Attach.IsPresent
        $modelLabel = if ($HfRepo) { "$HfRepo ($HfFile)" } else { "$Family / $Model" }

        if ($DryRun) {
            if ($Attach) {
                $epLabel = if ($Endpoint) { " (endpoint=$Endpoint)" } else { " (auto-rilevamento VM [?])" }
                Write-Host "[DryRun] Attach di una VM Colab attiva alla sessione '$Session'$epLabel (-Attach)"
            } elseif (-not $ReuseSession) {
                Write-Host "[DryRun] $colabExe $($newArgs -join ' ') (tentativi=$($AllocRetries + 1), delayBase=${AllocRetryDelaySec}s)"
                if ($FallbackGpu -and $FallbackGpu -ne $Gpu -and -not $Tpu) {
                    $fbHighMem = $FallbackHighMem.IsPresent -or ($FallbackGpu -eq 'T4')
                    $fbArgs = Get-ColabNewArgs -TargetGpu $FallbackGpu -TargetTpu '' -UseHighMem $fbHighMem
                    Write-Host "[DryRun] Fallback se non disponibile: $colabExe $($fbArgs -join ' ')"
                }
            } else {
                Write-Host "[DryRun] Riuso sessione esistente '$Session' (-ReuseSession)"
            }
            Write-Host "[DryRun] Modello Strata: $modelLabel | ctx=$Ctx | vision=$Vision | mtp=$Mtp | kv=$Kv | parallel=$Parallel | backend=$Backend | alias=$ServeModelId"
            if ($SourceBuild) {
                $cacheMode = if ($NoBuildCache) { 'DISABILITATA (-NoBuildCache)' } elseif ($RebuildCache) { 'ATTIVA (REBUILD FORZATO -RebuildCache)' } else { 'ATTIVA (default)' }
                Write-Host "[DryRun] Modalità -SourceBuild attiva | Build cache CUDA: $cacheMode | dir=$BuildCacheDir"
                if (-not $NoBuildCache) {
                    Write-Host "[DryRun] Fase 1 (Probe)  : $colabExe exec -s $Session --timeout 0 -f <probe_strata.py>"
                    Write-Host "[DryRun] Fase 2 (Upload) : se cache_key presente in '$BuildCacheDir', upload su VM (diretto <=6MB o chunked)"
                    Write-Host "[DryRun] Fase 3 (Setup)  : $colabExe exec -s $Session --timeout 0 --env STRATA_SOURCE_BUILD=1 -f <setup_strata.py>"
                    Write-Host "[DryRun] Fase 4 (Save)   : se compilato su VM, download in '$BuildCacheDir' con verifica SHA-256"
                }
            } else {
                Write-Host "[DryRun] Modalità default: release precompilate firmate di Strata Terminal (install.sh + strata launch --yes --no-tui --port $RemotePort)"
            }
            Write-Host "[DryRun] $colabExe exec -s $Session --timeout 0 --env STRATA_FAMILY=$Family --env STRATA_MODEL=$Model --env STRATA_CTX=$Ctx --env STRATA_REMOTE_PORT=$RemotePort --env STRATA_SERVE_MODEL_ID=$ServeModelId -f <setup_strata.py>"
            if ($SyncOpenCode) {
                Sync-OpenCodeColabStrataConfig
            }
            if ($SyncCodexRouter) {
                Sync-CodexRouterColabStrataConfig
            }
            if ($NoTunnel) {
                Write-Host "[DryRun] -NoTunnel attivo: nessun tunnel aperto."
            } else {
                Write-Host "[DryRun] $sshExe $($sshArgs -join ' ')"
                if (-not $effectiveKeepOnExit) {
                    Write-Host "[DryRun] Alla chiusura (Ctrl+C): $colabExe stop -s $Session"
                } elseif ($Attach) {
                    Write-Host "[DryRun] -Attach attivo: la VM esterna non verrà fermata alla chiusura del tunnel."
                } else {
                    Write-Host "[DryRun] -KeepOnExit attivo: la VM non verrà fermata alla chiusura del tunnel."
                }
            }
            break
        }

        $startModelLabel = if ($HfRepo) { $HfRepo } else { "$Family/$Model" }
        $actualGpu = $Gpu
        $actualTpu = $Tpu
        $actualHighMem = $HighMem.IsPresent
        $createdFreshVm = $false

        $preStartSnap = Get-ColabUsageSnapshot -ColabExe $colabExe

        if ($Attach) {
            Attach-ColabSession -ColabExe $colabExe
        } elseif (-not $ReuseSession) {
            $allocated = Invoke-ColabNewWithRetry -ColabExe $colabExe -TargetGpu $Gpu -TargetTpu $Tpu -UseHighMem $HighMem.IsPresent
            if ($allocated) {
                $createdFreshVm = $true
            } elseif ($FallbackGpu -and $FallbackGpu -ne $Gpu -and -not $Tpu) {
                $fbHighMem = $FallbackHighMem.IsPresent -or ($FallbackGpu -eq 'T4')
                $fbNote = if ($fbHighMem) { ' (--high-mem attivo)' } else { '' }
                Write-Host "[colab-strata] $Gpu non disponibile dopo $($AllocRetries + 1) tentativi. Avvio fallback automatico su $FallbackGpu$fbNote..." -ForegroundColor Yellow
                $allocated = Invoke-ColabNewWithRetry -ColabExe $colabExe -TargetGpu $FallbackGpu -TargetTpu '' -UseHighMem $fbHighMem
                if ($allocated) {
                    $actualGpu = $FallbackGpu
                    $actualTpu = ''
                    $actualHighMem = $fbHighMem
                    $createdFreshVm = $true
                }
            }
            if (-not $allocated) {
                throw "Allocazione VM fallita dopo tutti i tentativi configurati."
            }
        }

        $startHwLabel = if ($actualTpu) { "TPU-$actualTpu" } elseif ($actualHighMem -and $actualGpu -ne 'L4') { "$actualGpu-HighMem" } else { $actualGpu }
        $startUsageEntry = Add-ColabUsageLogEntry -ColabExe $colabExe -EventName 'start' -SessionName $Session -TargetGpu $startHwLabel -TargetModel $startModelLabel -Snapshot $preStartSnap

        $probeInfo = $null
        $uploadRes = $null
        $savedCacheInfo = $null

        try {
            if ($SourceBuild -and -not $NoBuildCache) {
                $probePy = New-StrataProbeScript
                try {
                    $probeArgs = New-Object System.Collections.Generic.List[string]
                    [void]$probeArgs.Add('exec')
                    [void]$probeArgs.Add('-s')
                    [void]$probeArgs.Add($Session)
                    [void]$probeArgs.Add('--timeout')
                    [void]$probeArgs.Add('0')
                    [void]$probeArgs.Add('--env')
                    [void]$probeArgs.Add("STRATA_FAMILY=$Family")
                    [void]$probeArgs.Add('--env')
                    [void]$probeArgs.Add("STRATA_MODEL=$Model")
                    [void]$probeArgs.Add('--env')
                    [void]$probeArgs.Add("STRATA_BACKEND=$Backend")
                    [void]$probeArgs.Add('-f')
                    [void]$probeArgs.Add($probePy)

                    Write-Host "[colab-strata] Analisi ambiente VM e verifica build cache CUDA (-SourceBuild)..." -ForegroundColor Cyan
                    $probeArray = $probeArgs.ToArray()
                    $prevEap = $ErrorActionPreference
                    $ErrorActionPreference = 'Continue'
                    try {
                        & $colabExe @probeArray 2>&1 | ForEach-Object {
                            $line = $_.ToString()
                            if ($line.StartsWith('STRATA_PROBE_JSON:')) {
                                $jsonText = $line.Substring('STRATA_PROBE_JSON:'.Length).Trim()
                                $probeInfo = $jsonText | ConvertFrom-Json
                            } else {
                                Write-Host $line
                            }
                        }
                        $probeExit = $LASTEXITCODE
                    } finally {
                        $ErrorActionPreference = $prevEap
                    }
                    if ($probeExit -ne 0) {
                        throw "Analisi ambiente VM fallita (exit code $probeExit)."
                    }
                } finally {
                    if (Test-Path -LiteralPath $probePy) {
                        Remove-Item -LiteralPath $probePy -Force -ErrorAction SilentlyContinue
                    }
                }

                if ($probeInfo -and $probeInfo.cache_key) {
                    $localArchive = Join-Path $BuildCacheDir ($probeInfo.cache_key + '.tar.xz')
                    if ($probeInfo.already_built) {
                        Write-Host "[colab-strata] Binario CUDA già presente sulla VM ($($probeInfo.cache_key))." -ForegroundColor Green
                    } elseif (-not $RebuildCache -and (Test-Path -LiteralPath $localArchive)) {
                        $uploadRes = Send-BuildCacheToVm -ColabExe $colabExe -LocalArchivePath $localArchive
                    } elseif ($RebuildCache) {
                        Write-Host "[colab-strata] -RebuildCache attivo: compilazione pulita e aggiornamento cache ($($probeInfo.cache_key))." -ForegroundColor Cyan
                    } else {
                        Write-Host "[colab-strata] Cache miss ($($probeInfo.cache_key)): compilazione sulla VM e salvataggio locale al termine." -ForegroundColor Cyan
                    }
                }
            }

            $tempPy = New-StrataSetupScript
            try {
                $execArgs = New-Object System.Collections.Generic.List[string]
                [void]$execArgs.Add('exec')
                [void]$execArgs.Add('-s')
                [void]$execArgs.Add($Session)
                [void]$execArgs.Add('--timeout')
                [void]$execArgs.Add('0')
                [void]$execArgs.Add('--env')
                [void]$execArgs.Add("STRATA_FAMILY=$Family")
                [void]$execArgs.Add('--env')
                [void]$execArgs.Add("STRATA_MODEL=$Model")
                [void]$execArgs.Add('--env')
                [void]$execArgs.Add("STRATA_BACKEND=$Backend")
                [void]$execArgs.Add('--env')
                [void]$execArgs.Add("STRATA_VISION=$Vision")
                [void]$execArgs.Add('--env')
                [void]$execArgs.Add("STRATA_MTP=$Mtp")
                [void]$execArgs.Add('--env')
                [void]$execArgs.Add("STRATA_KV=$Kv")
                [void]$execArgs.Add('--env')
                [void]$execArgs.Add("STRATA_PARALLEL=$Parallel")
                [void]$execArgs.Add('--env')
                [void]$execArgs.Add("STRATA_CTX=$Ctx")
                [void]$execArgs.Add('--env')
                [void]$execArgs.Add("STRATA_REMOTE_PORT=$RemotePort")
                [void]$execArgs.Add('--env')
                [void]$execArgs.Add("STRATA_SERVE_MODEL_ID=$ServeModelId")
                [void]$execArgs.Add('--env')
                [void]$execArgs.Add("STRATA_SESSION=$Session")
                if ($SourceBuild) {
                    [void]$execArgs.Add('--env')
                    [void]$execArgs.Add('STRATA_SOURCE_BUILD=1')
                }
                if ($SourceBuild -and -not $NoBuildCache -and $probeInfo -and $probeInfo.cache_key) {
                    [void]$execArgs.Add('--env')
                    [void]$execArgs.Add('STRATA_SKIP_PREP=1')
                    [void]$execArgs.Add('--env')
                    [void]$execArgs.Add("STRATA_CACHE_KEY=$($probeInfo.cache_key)")
                    [void]$execArgs.Add('--env')
                    [void]$execArgs.Add("STRATA_TARGET_TAG=$($probeInfo.target_tag)")
                    if ($uploadRes -and $uploadRes.Ok) {
                        [void]$execArgs.Add('--env')
                        [void]$execArgs.Add("STRATA_RESTORE_CACHE=$($uploadRes.RemotePath)")
                        [void]$execArgs.Add('--env')
                        [void]$execArgs.Add("STRATA_RESTORE_PARTS=$($uploadRes.Parts)")
                        [void]$execArgs.Add('--env')
                        [void]$execArgs.Add("STRATA_RESTORE_SHA256=$($uploadRes.Sha256)")
                    } elseif (-not $probeInfo.already_built) {
                        [void]$execArgs.Add('--env')
                        [void]$execArgs.Add('STRATA_SAVE_CACHE=1')
                    }
                }
                if ($HfRepo -and $HfFile) {
                    [void]$execArgs.Add('--env')
                    [void]$execArgs.Add("STRATA_HF_REPO=$HfRepo")
                    [void]$execArgs.Add('--env')
                    [void]$execArgs.Add("STRATA_HF_FILE=$HfFile")
                }
                if ($HfToken) {
                    [void]$execArgs.Add('--env')
                    [void]$execArgs.Add("HF_TOKEN=$HfToken")
                }
                [void]$execArgs.Add('-f')
                [void]$execArgs.Add($tempPy)

                Write-Host "[colab-strata] Setup e avvio di Strata sulla VM..." -ForegroundColor Cyan
                $execArray = $execArgs.ToArray()
                $prevEap = $ErrorActionPreference
                $ErrorActionPreference = 'Continue'
                try {
                    & $colabExe @execArray 2>&1 | ForEach-Object {
                        $line = $_.ToString()
                        if ($line.StartsWith('STRATA_CACHE_SAVED_JSON:')) {
                            $jsonText = $line.Substring('STRATA_CACHE_SAVED_JSON:'.Length).Trim()
                            $savedCacheInfo = $jsonText | ConvertFrom-Json
                        } else {
                            Write-Host $line
                        }
                    }
                    $setupExit = $LASTEXITCODE
                } finally {
                    $ErrorActionPreference = $prevEap
                }
                if ($setupExit -ne 0) {
                    throw "Setup Strata fallito (exit code $setupExit)."
                }
            } finally {
                if (Test-Path -LiteralPath $tempPy) {
                    Remove-Item -LiteralPath $tempPy -Force -ErrorAction SilentlyContinue
                }
            }

            if ($savedCacheInfo) {
                Receive-BuildCacheFromVm -ColabExe $colabExe -SavedInfo $savedCacheInfo
            }
        } catch {
            if ($createdFreshVm -and -not $KeepOnExit) {
                Write-Host ""
                Write-Host "[colab-strata] Setup fallito su VM '$Session' appena creata: arresto automatico per evitare consumi inutili..." -ForegroundColor Yellow
                $stopFailed = $false
                try {
                    & $colabExe stop -s $Session
                    if ($LASTEXITCODE -ne 0) { $stopFailed = $true }
                } catch {
                    $stopFailed = $true
                }
                if ($stopFailed) {
                    Write-Host "[colab-strata] ATTENZIONE: arresto automatico di '$Session' non riuscito. Fermala manualmente con:" -ForegroundColor Red
                    Write-Host "  colab-strata stop -Session $Session" -ForegroundColor Red
                } else {
                    $stopUsageEntry = Add-ColabUsageLogEntry -ColabExe $colabExe -EventName 'stop' -SessionName $Session -TargetGpu $startHwLabel -TargetModel $startModelLabel
                    if ($stopUsageEntry -and $startUsageEntry) {
                        $sessCu = [Math]::Max(0.0, $startUsageEntry.balance - $stopUsageEntry.balance)
                        Write-Host ("[colab-strata] Consumo sessione '{0}': {1:F2} CU (saldo residuo: {2:F2} CU)" -f $Session, $sessCu, $stopUsageEntry.balance) -ForegroundColor Green
                    }
                }
            } else {
                Write-Host ""
                Write-Host "[colab-strata] Setup fallito: la VM '$Session' è stata lasciata ACCESA." -ForegroundColor Yellow
                Write-Host "  Per fermarla : colab-strata stop -Session $Session" -ForegroundColor Yellow
                Write-Host "  Per riprovare: colab-strata -ReuseSession -Session $Session" -ForegroundColor Yellow
            }
            throw
        }

        if ($SyncOpenCode) {
            Sync-OpenCodeColabStrataConfig
        }
        if ($SyncCodexRouter) {
            Sync-CodexRouterColabStrataConfig
        }

        if ($NoTunnel) {
            Write-Host ""
            Write-Host "Strata avviato sulla sessione '$Session'." -ForegroundColor Green
            Write-Host "Per aprire il tunnel: colab-strata tunnel -Session $Session -LocalPort $LocalPort -RemotePort $RemotePort"
            Write-Host "Per fermare la VM  : colab-strata stop -Session $Session"
            break
        }

        Write-Host ""
        Write-Host "=== Tunnel SSH privato attivo ===" -ForegroundColor Green
        Write-Host "  Browser UI/Monitor: http://127.0.0.1:$LocalPort/"
        Write-Host "  OpenAI API        : http://127.0.0.1:$LocalPort/v1"
        Write-Host "  Anthropic API     : http://127.0.0.1:$LocalPort"
        Write-Host "  Health / Telemetry: http://127.0.0.1:$LocalPort/health"
        if ($Attach -and -not $KeepOnExit) {
            Write-Host "Premi Ctrl+C per chiudere il tunnel (-Attach: la VM esterna resterà attiva; usa 'colab-strata stop' o il browser Colab per rilasciarla)." -ForegroundColor Yellow
        } elseif ($KeepOnExit) {
            Write-Host "Premi Ctrl+C per chiudere il tunnel (-KeepOnExit: la VM resterà attiva)." -ForegroundColor Yellow
        } else {
            Write-Host "Premi Ctrl+C per chiudere il tunnel e arrestare automaticamente la VM." -ForegroundColor Yellow
        }

        $tunnelExitedWithoutCtrlC = $false
        $sshExitCode = 0
        try {
            & $sshExe @sshArgs
            $sshExitCode = $LASTEXITCODE
            $tunnelExitedWithoutCtrlC = $true
        } finally {
            if ($tunnelExitedWithoutCtrlC -and $sshExitCode -ne 0) {
                Write-Host ""
                Write-Host "[colab-strata] Il tunnel SSH si è chiuso con errore (exit code $sshExitCode): la VM '$Session' è stata lasciata ACCESA per non perdere il modello scaricato." -ForegroundColor Yellow
                Write-Host "  Per riaprire il tunnel: colab-strata tunnel -Session $Session"
                Write-Host "  Per fermare la VM     : colab-strata stop -Session $Session"
            } elseif (-not $effectiveKeepOnExit) {
                Write-Host ""
                Write-Host "[colab-strata] Arresto automatico della VM '$Session'..." -ForegroundColor Cyan
                & $colabExe stop -s $Session
                if ($LASTEXITCODE -eq 0) {
                    $stopUsageEntry = Add-ColabUsageLogEntry -ColabExe $colabExe -EventName 'stop' -SessionName $Session -TargetGpu $startHwLabel -TargetModel $startModelLabel
                    if ($stopUsageEntry -and $startUsageEntry) {
                        $sessCu = [Math]::Max(0.0, $startUsageEntry.balance - $stopUsageEntry.balance)
                        Write-Host ("[colab-strata] Consumo sessione '{0}': {1:F2} CU (saldo residuo: {2:F2} CU)" -f $Session, $sessCu, $stopUsageEntry.balance) -ForegroundColor Green
                    }
                }
            }
        }
        break
    }
}
