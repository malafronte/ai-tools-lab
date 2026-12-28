param(
    [Parameter(Position = 0)]
    [ValidateSet('up', 'attach', 'status', 'tunnel', 'logs', 'models', 'stop', 'sync-opencode', 'sync-codex-router', 'cache', 'usage', 'watch')]
    [string]$Action = 'up',

    [string]$Session = 'colibri',

    [ValidateSet('T4', 'L4', 'G4', 'H100', 'A100', 'CPU')]
    [string]$Gpu = 'L4',

    [ValidateSet('', 'v5e1', 'v6e1')]
    [string]$Tpu = '',

    [switch]$HighMem,

    [string]$Model = 'qwen4-35b-iq3',

    [string]$HfRepo = '',
    [string]$HfFile = '',

    [ValidateSet('auto', 'cuda', 'vulkan', 'cpu')]
    [string]$Backend = 'auto',

    [int]$Ctx = 262144,
    [int]$LocalPort = 8000,
    [int]$RemotePort = 8000,
    [int]$UiPort = 8790,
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
    [string]$BuildCacheDir = (Join-Path $env:LOCALAPPDATA 'colab-colibri\build-cache'),
    [switch]$ClearCache,
    [int]$Days = 7,
    [switch]$Today,
    [switch]$NoFetch,
    [string]$UsageLogPath = (Join-Path $env:LOCALAPPDATA 'colab-colibri\usage-log.jsonl'),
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
            Write-Host "[colab-colibri] Allocazione runtime Colab ($Session, $hwLabel) - tentativo $attempt/$maxAttempts..." -ForegroundColor Cyan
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
                Write-Host "[colab-colibri] Errore non ritentabile per $hwLabel; interruzione dei tentativi." -ForegroundColor Yellow
                return $false
            }

            if ($attempt -lt $maxAttempts) {
                $delay = [Math]::Min(60, $AllocRetryDelaySec * $attempt)
                Write-Host "[colab-colibri] $hwLabel non disponibile (tentativo $attempt/$maxAttempts). Nuovo tentativo tra ${delay}s..." -ForegroundColor Yellow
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
        throw "Nessuna sessione Colab attiva trovata sul server. Avvia prima una VM su https://colab.research.google.com/ oppure esegui 'colab-colibri' senza -Attach."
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
                Write-Host "[colab-colibri] Trovate $($untracked.Count) VM non tracciate; selezionata l'unica con Hardware=$Gpu ($($target.Endpoint))." -ForegroundColor Cyan
            } else {
                $avail = ($untracked | ForEach-Object { "  - $($_.RawLine)" }) -join "`n"
                throw "Trovate più VM non tracciate ([?]). Specifica -Endpoint <id> tra:`n$avail"
            }
        } else {
            $existing = $parsed | Where-Object { $_.Name -eq $Session } | Select-Object -First 1
            if ($existing) {
                Write-Host "[colab-colibri] La sessione '$Session' è già registrata ($($existing.Endpoint)); nessuna modifica necessaria." -ForegroundColor Cyan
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

    Write-Host "[colab-colibri] Agganciato endpoint $($target.Endpoint) ($($target.Hardware), $($target.Shape)) alla sessione '$Session'." -ForegroundColor Green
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
    if ($UiPort -gt 0) {
        [void]$sshArgs.Add('-L')
        [void]$sshArgs.Add("${UiPort}:127.0.0.1:8790")
    }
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

function Invoke-RemoteColiCommand {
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
            Write-Host "[DryRun] Svuotamento cache binaria CUDA in '$BuildCacheDir' (colibri-*.tar.xz e *.tmp)."
        } else {
            Write-Host "[DryRun] Ispezione cache binaria CUDA in '$BuildCacheDir'."
        }
        return
    }

    if (-not (Test-Path -LiteralPath $BuildCacheDir)) {
        if ($ClearCache) {
            Write-Host "[colab-colibri] Nessuna cache da svuotare ($BuildCacheDir non esiste)." -ForegroundColor Cyan
        } else {
            Write-Host "[colab-colibri] Cache binaria CUDA vuota ($BuildCacheDir non esiste ancora)." -ForegroundColor Cyan
        }
        return
    }

    if ($ClearCache) {
        $removed = 0
        $freedBytes = [int64]0
        $targets = @(Get-ChildItem -LiteralPath $BuildCacheDir -File -ErrorAction SilentlyContinue | Where-Object {
            $_.Name -like 'colibri-*.tar.xz' -or $_.Name -like '*.tmp' -or $_.Name -like '*.part*'
        })
        foreach ($f in $targets) {
            $freedBytes += $f.Length
            Remove-Item -LiteralPath $f.FullName -Force -ErrorAction SilentlyContinue
            $removed++
        }
        $freedMb = [Math]::Round($freedBytes / 1MB, 2)
        Write-Host "[colab-colibri] Cache svuotata in '$BuildCacheDir': rimossi $removed file ($freedMb MB)." -ForegroundColor Green
        return
    }

    $archives = @(Get-ChildItem -LiteralPath $BuildCacheDir -Filter 'colibri-*.tar.xz' -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending)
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
        Write-Host "[colab-colibri] Warning: impossibile scrivere il log usage ($($_.Exception.Message))." -ForegroundColor Yellow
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
            Write-Host "[colab-colibri] Warning: impossibile interrogare 'colab usage' live; mostro i dati dal registro locale." -ForegroundColor Yellow
        }
    }

    if (-not (Test-Path -LiteralPath $UsageLogPath)) {
        Write-Host "[colab-colibri] Nessun dato in '$UsageLogPath'." -ForegroundColor Yellow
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
        Write-Host "[colab-colibri] Registro vuoto in '$UsageLogPath'." -ForegroundColor Yellow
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
        Write-Host ("  {0,-10} {1,-11} {2,-12} {3,-10} {4,-16} {5,8}" -f 'Data', 'Orario', 'Sessione', 'GPU', 'Modello', 'CU')
        foreach ($s in $recent) {
            Write-Host ("  {0,-10} {1,-11} {2,-12} {3,-10} {4,-16} {5,8:F2}" -f $s.date, "$($s.start)-$($s.end)", $s.session, $s.gpu, $s.model, $s.cu)
        }
    }
}

function Get-ColibriWatchRemotePython {
    return @'
import json
import os
import subprocess
import sys
from pathlib import Path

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
    found = []
    for p in Path("/proc").iterdir():
        if not p.name.isdigit():
            continue
        try:
            raw = (p / "cmdline").read_bytes()
            if not raw:
                continue
            cmd = raw.replace(b"\x00", b" ").decode("utf-8", "ignore").strip()
            low = cmd.lower()
            if "nvcc" in low or "cicc" in low or "ptxas" in low:
                found.append("nvcc")
            elif "/usr/bin/make" in low or "make -c /content/colibri" in low:
                found.append("make")
            elif "git clone" in low and "colibri" in low:
                found.append("git-clone")
            elif "c/coli setup" in low:
                found.append("coli-setup")
            elif "c/coli start" in low:
                found.append("coli-start")
            elif "/content/colibri/c/qwen" in low or "/content/colibri/c/deepseek" in low or "/content/colibri/c/glm" in low:
                found.append("engine")
        except Exception:
            pass
    ordered = []
    for k in ("nvcc", "make", "git-clone", "coli-setup", "coli-start", "engine"):
        if k in found:
            ordered.append(k)
    return ordered

def read_coli_status():
    coli = Path("/content/colibri/c/coli")
    if not coli.exists():
        return None, None
    try:
        res = subprocess.run(
            [sys.executable, str(coli), "status", "--json"],
            cwd="/content/colibri",
            capture_output=True, text=True, timeout=4,
        )
        if res.returncode == 0 and res.stdout.strip():
            data = json.loads(res.stdout)
            srv = data.get("server") or {}
            return srv.get("state"), srv.get("model_id")
    except Exception:
        pass
    return None, None

def tail_lines(path: Path, n: int = 3):
    if not path.exists():
        return []
    try:
        lines = [ln.rstrip() for ln in path.read_text(encoding="utf-8", errors="ignore").splitlines() if ln.strip()]
        return lines[-n:]
    except Exception:
        return []

ram_u, ram_t = read_mem_gib()
d_u, d_t, d_p = read_disk()
gpu = read_gpu()
models_bytes = dir_size_bytes(Path("/content/colibri-models"))
procs = scan_procs()
coli_state, served_id = read_coli_status()

if coli_state == "ready":
    phase = "READY"
elif coli_state == "loading":
    phase = "LOADING_MODEL"
elif coli_state == "error":
    phase = "ERROR"
elif "nvcc" in procs or "make" in procs:
    phase = "BUILDING_CUDA"
elif "git-clone" in procs:
    phase = "CLONING_REPO"
elif "coli-setup" in procs and models_bytes > 0:
    phase = "DOWNLOADING_MODEL"
elif "coli-setup" in procs:
    phase = "SETUP_COLIBRI"
elif "coli-start" in procs:
    phase = "STARTING_SERVER"
elif coli_state == "stopped":
    phase = "STOPPED"
else:
    phase = "VM_IDLE"

if phase == "BUILDING_CUDA":
    log_path = Path("/root/.local/share/colibri/logs/build-cuda.log")
    log_src = "build-cuda.log"
else:
    log_path = Path("/root/.local/share/colibri/logs/serve.log")
    log_src = "serve.log"

out = {
    "phase": phase,
    "coli_state": coli_state,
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
    "log_tail": tail_lines(log_path, 3),
}
print("COLIBRI_WATCH_JSON:" + json.dumps(out))
'@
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
    $jsonLine = $lines | Where-Object { $_.StartsWith('COLIBRI_WATCH_JSON:') } | Select-Object -Last 1
    if ($jsonLine) {
        try {
            $parsed = ($jsonLine.Substring('COLIBRI_WATCH_JSON:'.Length).Trim()) | ConvertFrom-Json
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

function Invoke-ColabColibriWatch {
    param([string]$ColabExe)

    if ($DryRun) {
        Write-Host "[DryRun] Monitoraggio 'colab-colibri watch' (sessione=$Session, interval=${IntervalSec}s, once=$($Once.IsPresent), noClear=$($NoClear.IsPresent))"
        Write-Host "[DryRun] Canali: $ColabExe status -s $Session + $ColabExe exec (IDLE) / $ColabExe ssh senza --force (BUSY) + HTTP http://127.0.0.1:$LocalPort/v1/models"
        return
    }

    $pySrc = Get-ColibriWatchRemotePython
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

        $apiProbe = Test-LocalHttpEndpoint -Url "http://127.0.0.1:$LocalPort/v1/models"
        $uiProbe = if ($UiPort -gt 0) { Test-LocalHttpEndpoint -Url "http://127.0.0.1:$UiPort/" } else { [pscustomobject]@{ Up = $false; Code = 0; Content = '' } }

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
            } elseif ($apiProbe.Up) {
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

        Write-Host ("=== colab-colibri watch [{0}] | session: {1} ===" -f $nowStr, $Session) -ForegroundColor Cyan
        if (-not $vmFound) {
            Write-Host "VM Colab   : non trovata (in attesa di 'colab-colibri'...)" -ForegroundColor Yellow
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
            if ($d.coli_state) {
                $sid = if ($d.served_model_id) { $d.served_model_id } else { '-' }
                Write-Host ("Colibri    : state={0} | model_id={1} (via {2})" -f $d.coli_state, $sid, $remote.Channel)
            }
        } elseif ($vmFound -and $remote -and $remote.Note) {
            Write-Host ("Telemetria : {0}" -f $remote.Note) -ForegroundColor Yellow
        }

        $apiLabel = if ($apiProbe.Up) { "UP (HTTP $($apiProbe.Code))$apiModelText" } else { 'offline' }
        $uiLabel = if ($UiPort -le 0) { 'disabilitata' } elseif ($uiProbe.Up) { "UP (HTTP $($uiProbe.Code))" } else { 'offline' }
        Write-Host ("Tunnel LOC : API :{0} {1} | UI :{2} {3}" -f $LocalPort, $apiLabel, $UiPort, $uiLabel)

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

function New-ColibriProbeScript {
    $pyProbe = @'
import hashlib
import json
import os
import platform
import re
import shutil
import subprocess
import sys
from pathlib import Path

MODEL = os.environ.get("COLIBRI_MODEL", "qwen4-35b-iq3")
HF_REPO = os.environ.get("COLIBRI_HF_REPO", "").strip()
BACKEND = os.environ.get("COLIBRI_BACKEND", "auto")

COLIBRI_DIR = Path("/content/colibri")
C_DIR = COLIBRI_DIR / "c"
BUILD_SRC_EXTS = {".c", ".cc", ".cpp", ".cu", ".cuh", ".h", ".hpp", ".s", ".inc", ".def"}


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
    if HF_REPO:
        repo_name = HF_REPO.rstrip("/").split("/")[-1]
        return f"custom-{sanitize(repo_name)[:24]}"
    m = MODEL.strip().lower()
    if m.startswith("qwen4") or m.startswith("qwen38"):
        return "qwen38"
    if m.startswith("qwen36"):
        return "qwen36"
    if m.startswith("deepseek-v4"):
        return "deepseek-v4"
    if m.startswith("glm53"):
        return "glm53"
    if m.startswith("olmoe"):
        return "olmoe"
    return sanitize(m)[:32]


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
    wanted = ["avx2", "fma", "avx512f", "avx512bw", "avx512vl", "avx512vnni", "avx_vnni"]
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
    res = subprocess.run(
        ["git", "-C", str(COLIBRI_DIR), "ls-tree", "-r", "HEAD", "--", "c"],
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
        if name.startswith("Makefile") or suffix_l in BUILD_SRC_EXTS:
            entries.append(f"{meta}\t{path_str}")
    entries.sort()
    payload = "\n".join(entries).encode("utf-8")
    return hashlib.sha256(payload).hexdigest()[:12]


def is_elf_file(path: Path) -> bool:
    try:
        with path.open("rb") as f:
            return f.read(4) == b"\x7fELF"
    except OSError:
        return False


def has_built_elf() -> bool:
    if not C_DIR.exists():
        return False
    res = subprocess.run(
        ["git", "-C", str(COLIBRI_DIR), "ls-files", "--others", "c"],
        capture_output=True,
        text=True,
    )
    if res.returncode != 0:
        return False
    for rel in res.stdout.splitlines():
        p = COLIBRI_DIR / rel.strip()
        if p.is_file() and is_elf_file(p):
            return True
    return False


print("=== Hardware & Disco VM ===", flush=True)
run(["bash", "-lc", "nvidia-smi || true"], check=False)
run(["free", "-h"], check=False)
run(["df", "-h", "/content"], check=False)

if (COLIBRI_DIR / ".git").exists():
    print("=== Aggiornamento repository colibri ===", flush=True)
    run(["git", "checkout", "--", "c/resource_plan.py"], cwd=COLIBRI_DIR, check=False)
    run(["git", "pull", "--ff-only"], cwd=COLIBRI_DIR, check=False)
else:
    print("=== Clone repository colibri ===", flush=True)
    run(["git", "clone", "--depth", "1", "https://github.com/JustVugg/colibri.git", str(COLIBRI_DIR)])

rp_path = C_DIR / "resource_plan.py"
if rp_path.exists():
    rp_text = rp_path.read_text(encoding="utf-8")
    old_block = (
        "    memberships = _read_cgroup_memberships(proc_cgroup_path)\n"
        "    mounts = _read_cgroup_mounts(proc_mountinfo_path)"
    )
    new_block = (
        "    try:\n"
        "        memberships = _read_cgroup_memberships(proc_cgroup_path)\n"
        "        mounts = _read_cgroup_mounts(proc_mountinfo_path)\n"
        "    except CgroupError:\n"
        "        return None"
    )
    if old_block in rp_text and "except CgroupError:\n        return None" not in rp_text:
        rp_path.write_text(rp_text.replace(old_block, new_block, 1), encoding="utf-8")
        print("[colab-colibri] Applicata patch cgroup Colab su c/resource_plan.py", flush=True)
    elif "except CgroupError:\n        return None" in rp_text:
        print("[colab-colibri] Patch cgroup Colab già presente su c/resource_plan.py", flush=True)

target_tag = resolve_target_tag()
backend_tag = sanitize(BACKEND)
gpu_tag = detect_gpu_tag()
cuda_tag = detect_cuda_tag()
cpu_tag = detect_cpu_tag()
os_tag = detect_os_tag()
src_hash = compute_src_hash()
cache_key = f"colibri-{target_tag}-{backend_tag}-{gpu_tag}-{cuda_tag}-{cpu_tag}-{os_tag}-{src_hash}"

stamp_path = C_DIR / ".colab_colibri_cache_key"
already_built = False
if stamp_path.exists():
    try:
        if stamp_path.read_text(encoding="utf-8").strip() == cache_key and has_built_elf():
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
print(f"COLIBRI_PROBE_JSON:{json.dumps(probe)}", flush=True)
'@

    $tempPy = Join-Path $env:TEMP ("colab-colibri-probe-" + [guid]::NewGuid().ToString('N') + '.py')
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

    Write-Host "[colab-colibri] Cache hit locale ($($fileInfo.Name), $sizeMb MB). Upload sulla VM..." -ForegroundColor Cyan

    $tempParts = New-Object System.Collections.Generic.List[string]
    try {
        if ($fileInfo.Length -le $chunkBytes) {
            $remotePath = '/content/colibri-build-cache.tar.xz'
            & $ColabExe upload -s $Session $LocalArchivePath $remotePath
            if ($LASTEXITCODE -ne 0) {
                Write-Host "[colab-colibri] Warning: upload cache fallito (exit code $LASTEXITCODE); proseguo con compilazione normale." -ForegroundColor Yellow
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

                $partLocal = Join-Path $env:TEMP ("colab-cache-up-{0}-{1:D3}.part" -f [guid]::NewGuid().ToString('N'), $partIndex)
                [void]$tempParts.Add($partLocal)
                $outFs = [System.IO.File]::Create($partLocal)
                try {
                    $outFs.Write($buffer, 0, $readTotal)
                } finally {
                    $outFs.Dispose()
                }
                $partRemote = "/content/colibri-build-cache.part{0:D3}" -f $partIndex
                & $ColabExe upload -s $Session $partLocal $partRemote
                if ($LASTEXITCODE -ne 0) {
                    Write-Host "[colab-colibri] Warning: upload chunk $partIndex fallito (exit code $LASTEXITCODE); proseguo con compilazione normale." -ForegroundColor Yellow
                    return @{ Ok = $false }
                }
                $partIndex++
            }
        } finally {
            $fs.Dispose()
        }

        return @{
            Ok         = $true
            RemotePath = '/content/colibri-build-cache.tar.xz'
            Parts      = $partIndex
            Sha256     = $sha256
        }
    } catch {
        Write-Host "[colab-colibri] Warning: errore durante upload cache ($($_.Exception.Message)); proseguo con compilazione normale." -ForegroundColor Yellow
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
        Write-Host "[colab-colibri] Salvataggio build cache locale ($($SavedInfo.cache_key).tar.xz, $sizeMb MB)..." -ForegroundColor Cyan

        if ($partsCount -le 0) {
            $remotePath = [string]$SavedInfo.remote_path
            [void]$remoteFilesToClean.Add($remotePath)
            & $ColabExe download -s $Session $remotePath $tmpDest
            if ($LASTEXITCODE -ne 0) {
                Write-Host "[colab-colibri] Warning: download cache fallito (exit code $LASTEXITCODE)." -ForegroundColor Yellow
                return
            }
        } else {
            $outFs = [System.IO.File]::Create($tmpDest)
            try {
                for ($i = 0; $i -lt $partsCount; $i++) {
                    $partRemote = ("{0}.part{1:D3}" -f [string]$SavedInfo.remote_prefix, $i)
                    [void]$remoteFilesToClean.Add($partRemote)
                    $partLocal = Join-Path $env:TEMP ("colab-cache-dl-{0}-{1:D3}.part" -f [guid]::NewGuid().ToString('N'), $i)
                    [void]$tempParts.Add($partLocal)
                    & $ColabExe download -s $Session $partRemote $partLocal
                    if ($LASTEXITCODE -ne 0) {
                        Write-Host "[colab-colibri] Warning: download chunk $i fallito (exit code $LASTEXITCODE)." -ForegroundColor Yellow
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
            Write-Host "[colab-colibri] Warning: checksum SHA-256 cache non corrispondente (atteso $expectedSha, ricevuto $actualSha)." -ForegroundColor Yellow
            return
        }

        Move-Item -LiteralPath $tmpDest -Destination $destPath -Force
        Write-Host "[colab-colibri] Build cache salvata in: $destPath" -ForegroundColor Green
    } catch {
        Write-Host "[colab-colibri] Warning: impossibile salvare la build cache locale ($($_.Exception.Message))." -ForegroundColor Yellow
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

function New-ColibriSetupScript {
    $pyTemplate = @'
import hashlib
import json
import os
import subprocess
import sys
import tarfile
import time
from pathlib import Path

MODEL = os.environ.get("COLIBRI_MODEL", "qwen4-35b-iq3")
HF_REPO = os.environ.get("COLIBRI_HF_REPO", "").strip()
HF_FILE = os.environ.get("COLIBRI_HF_FILE", "").strip()
BACKEND = os.environ.get("COLIBRI_BACKEND", "auto")
CTX = int(os.environ.get("COLIBRI_CTX", "0") or "0")
REMOTE_PORT = int(os.environ.get("COLIBRI_REMOTE_PORT", "8000") or "8000")
SERVE_MODEL_ID = os.environ.get("COLIBRI_SERVE_MODEL_ID", "active").strip()

SKIP_PREP = os.environ.get("COLIBRI_SKIP_PREP", "0") == "1"
CACHE_KEY = os.environ.get("COLIBRI_CACHE_KEY", "").strip()
RESTORE_CACHE = os.environ.get("COLIBRI_RESTORE_CACHE", "").strip()
RESTORE_PARTS = int(os.environ.get("COLIBRI_RESTORE_PARTS", "0") or "0")
RESTORE_SHA256 = os.environ.get("COLIBRI_RESTORE_SHA256", "").strip().lower()
SAVE_CACHE = os.environ.get("COLIBRI_SAVE_CACHE", "0") == "1"

if SERVE_MODEL_ID:
    os.environ["COLI_MODEL_ID"] = SERVE_MODEL_ID

COLIBRI_DIR = Path("/content/colibri")
C_DIR = COLIBRI_DIR / "c"
MODELS_DIR = Path("/content/colibri-models")
CHUNK_SIZE = 6 * 1024 * 1024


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


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while True:
            chunk = f.read(1024 * 1024)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest().lower()


def is_elf_file(path: Path) -> bool:
    try:
        with path.open("rb") as f:
            return f.read(4) == b"\x7fELF"
    except OSError:
        return False


def max_source_mtime() -> float:
    latest = 0.0
    res = subprocess.run(
        ["git", "-C", str(COLIBRI_DIR), "ls-files", "c"],
        capture_output=True,
        text=True,
    )
    if res.returncode == 0:
        for rel in res.stdout.splitlines():
            p = COLIBRI_DIR / rel.strip()
            try:
                st = p.stat()
                if st.st_mtime > latest:
                    latest = st.st_mtime
            except OSError:
                pass
    return latest


def restore_build_cache() -> bool:
    archive_path = Path(RESTORE_CACHE)
    part_paths = []
    try:
        if RESTORE_PARTS > 0:
            with archive_path.open("wb") as out_f:
                for i in range(RESTORE_PARTS):
                    part_p = Path(f"/content/colibri-build-cache.part{i:03d}")
                    part_paths.append(part_p)
                    out_f.write(part_p.read_bytes())

        if not archive_path.exists():
            print("[colab-colibri] Warning: archivio cache assente su VM; procedo con compilazione normale.", flush=True)
            return False

        if RESTORE_SHA256:
            actual = sha256_file(archive_path)
            if actual != RESTORE_SHA256:
                print(f"[colab-colibri] Warning: SHA-256 cache non valido ({actual} != {RESTORE_SHA256}); ricompilo.", flush=True)
                return False

        c_root = C_DIR.resolve()
        extracted_files = []
        with tarfile.open(archive_path, "r:xz") as tf:
            members = tf.getmembers()
            for m in members:
                if m.issym() or m.islnk() or m.ischr() or m.isblk() or m.isfifo():
                    raise ValueError(f"Tipo membro tar non sicuro: {m.name}")
                rel = Path(m.name)
                if rel.is_absolute() or ".." in rel.parts:
                    raise ValueError(f"Percorso tar non sicuro: {m.name}")
                dest = (c_root / rel).resolve()
                if dest != c_root and c_root not in dest.parents:
                    raise ValueError(f"Percorso fuori da c/: {m.name}")

            for m in members:
                rel = Path(m.name)
                dest = c_root / rel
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
                extracted_files.append(dest)

        if not extracted_files:
            print("[colab-colibri] Warning: archivio cache vuoto; ricompilo.", flush=True)
            return False

        max_src = max_source_mtime()
        now = time.time()
        if now <= max_src + 0.05:
            time.sleep(max(0.05, (max_src + 0.15) - now))
            now = time.time()

        t_obj = max(max_src + 0.01, now - 0.05)
        t_bin = max(t_obj + 0.01, now - 0.01)
        t_obj = min(t_obj, now)
        t_bin = min(t_bin, now)

        for p in extracted_files:
            if p.suffix in {".o", ".d", ".a", ".so"}:
                os.utime(p, (t_obj, t_obj))
            elif is_elf_file(p) or os.access(p, os.X_OK):
                os.utime(p, (t_bin, t_bin))
            else:
                os.utime(p, (t_obj, t_obj))

        if CACHE_KEY:
            (C_DIR / ".colab_colibri_cache_key").write_text(CACHE_KEY, encoding="utf-8")

        print(f"[colab-colibri] Ripristinati {len(extracted_files)} file di build CUDA dalla cache locale.", flush=True)
        return True
    except Exception as exc:
        print(f"[colab-colibri] Warning: ripristino cache fallito ({exc}); ricompilo normalmente.", flush=True)
        return False
    finally:
        for p in part_paths:
            try:
                p.unlink(missing_ok=True)
            except OSError:
                pass
        try:
            archive_path.unlink(missing_ok=True)
        except OSError:
            pass


def pack_build_cache():
    if not CACHE_KEY:
        return
    try:
        res = subprocess.run(
            ["git", "-C", str(COLIBRI_DIR), "ls-files", "--others", "c"],
            capture_output=True,
            text=True,
            check=True,
        )
        candidates = []
        has_elf = False
        for rel_line in res.stdout.splitlines():
            rel_s = rel_line.strip()
            if not rel_s:
                continue
            p = COLIBRI_DIR / rel_s
            if not p.is_file():
                continue
            rel_c = p.relative_to(C_DIR)
            if rel_c.name == ".colab_colibri_cache_key":
                continue
            if any(part in {"__pycache__", "tests", ".git"} or (part.startswith(".") and part != ".build-config") for part in rel_c.parts):
                continue
            if p.suffix.lower() in {".pyc", ".tmp", ".log"}:
                continue
            if is_elf_file(p):
                has_elf = True
            candidates.append((p, rel_c.as_posix()))

        if not candidates or not has_elf:
            print("[colab-colibri] Nessun binario ELF di build trovato da salvare in cache.", flush=True)
            return

        out_archive = Path("/content/colibri-build-cache-out.tar.xz")
        out_archive.unlink(missing_ok=True)
        with tarfile.open(out_archive, "w:xz", preset=3) as tf:
            for p, arcname in sorted(candidates, key=lambda x: x[1]):
                tf.add(p, arcname=arcname, recursive=False)

        size_bytes = out_archive.stat().st_size
        digest = sha256_file(out_archive)
        (C_DIR / ".colab_colibri_cache_key").write_text(CACHE_KEY, encoding="utf-8")

        parts = 0
        remote_prefix = "/content/colibri-build-cache-out"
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
        print(f"COLIBRI_CACHE_SAVED_JSON:{json.dumps(info)}", flush=True)
    except Exception as exc:
        print(f"[colab-colibri] Warning: impacchettamento cache fallito ({exc}).", flush=True)


if not SKIP_PREP:
    print("=== Hardware & Disco VM ===", flush=True)
    run(["bash", "-lc", "nvidia-smi || true"], check=False)
    run(["free", "-h"], check=False)
    run(["df", "-h", "/content"], check=False)

    if (COLIBRI_DIR / ".git").exists():
        print("=== Aggiornamento repository colibri ===", flush=True)
        run(["git", "checkout", "--", "c/resource_plan.py"], cwd=COLIBRI_DIR, check=False)
        run(["git", "pull", "--ff-only"], cwd=COLIBRI_DIR, check=False)
    else:
        print("=== Clone repository colibri ===", flush=True)
        run(["git", "clone", "--depth", "1", "https://github.com/JustVugg/colibri.git", str(COLIBRI_DIR)])

    rp_path = C_DIR / "resource_plan.py"
    if rp_path.exists():
        rp_text = rp_path.read_text(encoding="utf-8")
        old_block = (
            "    memberships = _read_cgroup_memberships(proc_cgroup_path)\n"
            "    mounts = _read_cgroup_mounts(proc_mountinfo_path)"
        )
        new_block = (
            "    try:\n"
            "        memberships = _read_cgroup_memberships(proc_cgroup_path)\n"
            "        mounts = _read_cgroup_mounts(proc_mountinfo_path)\n"
            "    except CgroupError:\n"
            "        return None"
        )
        if old_block in rp_text and "except CgroupError:\n        return None" not in rp_text:
            rp_path.write_text(rp_text.replace(old_block, new_block, 1), encoding="utf-8")
            print("[colab-colibri] Applicata patch cgroup Colab su c/resource_plan.py", flush=True)
        elif "except CgroupError:\n        return None" in rp_text:
            print("[colab-colibri] Patch cgroup Colab già presente su c/resource_plan.py", flush=True)

restored_ok = False
if RESTORE_CACHE:
    restored_ok = restore_build_cache()

MODELS_DIR.mkdir(parents=True, exist_ok=True)

setup_cmd = [
    sys.executable,
    "c/coli",
    "setup",
    "--yes",
    "--backend",
    BACKEND,
    "--host",
    "127.0.0.1",
    "--port",
    str(REMOTE_PORT),
    "--no-start",
]

if CTX > 0:
    setup_cmd.extend(["--ctx", str(CTX)])

if HF_REPO and HF_FILE:
    print(f"=== Download GGUF custom da Hugging Face: {HF_REPO} ({HF_FILE}) ===", flush=True)
    try:
        import huggingface_hub  # noqa: F401
    except ImportError:
        run([sys.executable, "-m", "pip", "install", "-q", "huggingface_hub"])

    from huggingface_hub import snapshot_download

    custom_dir = MODELS_DIR / "custom"
    custom_dir.mkdir(parents=True, exist_ok=True)
    snapshot_download(
        repo_id=HF_REPO,
        allow_patterns=[HF_FILE, "*mmproj*"],
        local_dir=str(custom_dir),
    )

    matches = sorted(custom_dir.rglob(HF_FILE))
    if not matches:
        raise FileNotFoundError(f"Nessun file corrispondente a '{HF_FILE}' scaricato in {custom_dir}")

    first_gguf = matches[0]
    before_dirs = {p.name for p in custom_dir.iterdir() if p.is_dir()}
    run([sys.executable, "c/coli", "import", str(first_gguf)], cwd=COLIBRI_DIR)
    after_dirs = [p for p in custom_dir.iterdir() if p.is_dir() and p.name not in before_dirs]
    model_dir = after_dirs[0] if after_dirs else first_gguf.parent
    setup_cmd.extend(["--model-dir", str(model_dir)])
else:
    print(f"=== Setup modello catalogo Colibri: {MODEL} ===", flush=True)
    setup_cmd.extend(["--model", MODEL, "--dir", str(MODELS_DIR)])

run(setup_cmd, cwd=COLIBRI_DIR)

if SAVE_CACHE and not restored_ok:
    pack_build_cache()

if SERVE_MODEL_ID:
    setup_json_path = Path.home() / ".local" / "share" / "colibri" / "setup.json"
    if setup_json_path.exists():
        cfg = json.loads(setup_json_path.read_text(encoding="utf-8"))
        env_map = cfg.get("env")
        if not isinstance(env_map, dict):
            env_map = {}
            cfg["env"] = env_map
        env_map["COLI_MODEL_ID"] = SERVE_MODEL_ID
        if "model_id" in cfg:
            cfg["model_id"] = SERVE_MODEL_ID
        setup_json_path.write_text(json.dumps(cfg, indent=2), encoding="utf-8")

print("=== Avvio server Colibri in background ===", flush=True)
run([sys.executable, "c/coli", "stop"], cwd=COLIBRI_DIR, check=False)
run([sys.executable, "c/coli", "start", "--background", "--no-browser"], cwd=COLIBRI_DIR)

deadline = time.time() + 300
ready_status = None
last_state = None
while time.time() < deadline:
    res = subprocess.run(
        [sys.executable, "c/coli", "status", "--json"],
        cwd=COLIBRI_DIR,
        capture_output=True,
        text=True,
    )
    if res.returncode == 0 and res.stdout.strip():
        try:
            data = json.loads(res.stdout)
            srv = data.get("server") or {}
            st = srv.get("state")
            if st != last_state:
                print(f"[colibri] server.state = {st}", flush=True)
                last_state = st
            if st == "ready":
                ready_status = data
                break
            if st in ("error", "stopped"):
                break
        except json.JSONDecodeError:
            pass
    time.sleep(3)

if not ready_status:
    print("=== Colibri non pronto entro il timeout; ultimi log ===", file=sys.stderr, flush=True)
    run([sys.executable, "c/coli", "logs", "-n", "40"], cwd=COLIBRI_DIR, check=False)
    sys.exit(1)

srv = ready_status.get("server") or {}
print("=== Colibri PRONTO ===", flush=True)
print(json.dumps({
    "loaded_model": HF_REPO if HF_REPO else MODEL,
    "served_model_id": srv.get("model_id") or SERVE_MODEL_ID,
    "state": srv.get("state"),
    "urls": srv.get("urls"),
}, indent=2), flush=True)
'@

    $tempPy = Join-Path $env:TEMP ("colab-colibri-setup-" + [guid]::NewGuid().ToString('N') + '.py')
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($tempPy, $pyTemplate, $utf8NoBom)
    return $tempPy
}

function Resolve-EffortList {
    $allowed = @('off', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh')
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
        if (-not $HfRepo -and $Model -like 'qwen4*') {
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

function Sync-OpenCodeColabColibriConfig {
    $opencodeConfigPath = Join-Path $env:USERPROFILE '.config\opencode\opencode.json'
    if (-not (Test-Path -LiteralPath $opencodeConfigPath)) {
        throw "File di configurazione OpenCode non trovato: $opencodeConfigPath"
    }

    $raw = [System.IO.File]::ReadAllText($opencodeConfigPath, [System.Text.Encoding]::UTF8)
    $parsed = $raw | ConvertFrom-Json
    $existingProvider = $parsed.providers.'colab-colibri'

    $effortList = @(Resolve-EffortList)

    if ($Ctx -gt 0) {
        $ctxTokens = $Ctx
        $outTokens = if ($ctxTokens -ge 131072) { 16384 } elseif ($ctxTokens -ge 65536) { 8192 } else { 4096 }
        $inTokens = [Math]::Max(1024, $ctxTokens - $outTokens)
    } elseif ($existingProvider -and $existingProvider.models.active.limit) {
        $ctxTokens = [int]$existingProvider.models.active.limit.context
        $outTokens = [int]$existingProvider.models.active.limit.output
        $inTokens = [int]$existingProvider.models.active.limit.input
    } else {
        $ctxTokens = 262144
        $outTokens = 16384
        $inTokens = 245760
    }

    $baseUrl = "http://127.0.0.1:$LocalPort/v1"

    if ($DryRun) {
        Write-Host "[DryRun] Sync OpenCode ($opencodeConfigPath): baseURL=$baseUrl, context=$ctxTokens, input=$inTokens, output=$outTokens, efforts=$($effortList -join ',')"
        if ($ReloadOpenCode) {
            Write-Host "[DryRun] opencode reload (-ReloadOpenCode)"
        } else {
            Write-Host "[DryRun] opencode reload NON eseguito (usa -ReloadOpenCode se vuoi ricaricare subito)."
        }
        return
    }

    $variants = New-Object System.Collections.Generic.List[object]
    foreach ($eff in $effortList) {
        $enableThinking = ($eff -notin @('off', 'none'))
        [void]$variants.Add([ordered]@{
            id   = $eff
            body = [ordered]@{
                reasoning_effort = $eff
                enable_thinking  = $enableThinking
            }
        })
    }

    $providerObj = [ordered]@{
        name          = 'Colab Colibri'
        package       = '@opencode/ai/providers/openai-compatible'
        settings      = [ordered]@{
            baseURL = $baseUrl
            apiKey  = 'colibri-local'
        }
        compatibility = [ordered]@{
            maxTokensField = 'max_tokens'
            reasoningField = 'reasoning_content'
        }
        models        = [ordered]@{
            active = [ordered]@{
                name         = 'Colab Colibri (active)'
                capabilities = [ordered]@{
                    tools     = $true
                    reasoning = [ordered]@{
                        supported = $true
                        toggle    = $true
                        effort    = $effortList
                    }
                    input     = @('text')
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

    $span = Find-JsonObjectSpan -Text $raw -PropertyName 'colab-colibri'
    if ($null -eq $span) {
        throw "Provider 'colab-colibri' non trovato in $opencodeConfigPath. Aggiungi prima il blocco da opencode.provider.example.json."
    }

    $nl = if ($raw.Contains("`r`n")) { "`r`n" } else { "`n" }
    $jsonBlock = ($providerObj | ConvertTo-Json -Depth 10) -replace "`r?`n", "$nl    "
    $replacement = '"colab-colibri": ' + $jsonBlock
    $updated = $raw.Substring(0, $span.Start) + $replacement + $raw.Substring($span.End)

    # Validazione sintassi JSON prima di scrivere su disco
    $null = $updated | ConvertFrom-Json

    if ($updated -ne $raw) {
        $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
        [System.IO.File]::WriteAllText($opencodeConfigPath, $updated, $utf8NoBom)
        Write-Host "[colab-colibri] OpenCode aggiornato: context=$ctxTokens, efforts=$($effortList -join ',')" -ForegroundColor Green
    } else {
        Write-Host "[colab-colibri] OpenCode già allineato (context=$ctxTokens, efforts=$($effortList -join ','))." -ForegroundColor Cyan
    }

    if ($ReloadOpenCode) {
        $opencodeExe = Resolve-ToolPath 'opencode'
        & $opencodeExe reload
        if ($LASTEXITCODE -ne 0) {
            Write-Host "Nota: opencode reload ha restituito exit code $LASTEXITCODE." -ForegroundColor Yellow
        }
    } else {
        Write-Host "[colab-colibri] Nota: opencode reload non eseguito. Lancia 'opencode reload' quando OpenCode è idle (oppure passa -ReloadOpenCode)." -ForegroundColor Yellow
    }
}

function Sync-CodexRouterColabColibriConfig {
    $routerScript = Join-Path $env:LOCALAPPDATA 'codex-router\codex-router.ps1'
    $codexRouterDir = Join-Path $env:USERPROFILE '.codex\codex-router'
    $genericProvidersPath = Join-Path $codexRouterDir 'generic-providers.json'
    $userModelsPath = Join-Path $codexRouterDir 'user-models.json'

    if (-not (Test-Path -LiteralPath $routerScript)) {
        throw "Installazione codex-router non trovata in $routerScript"
    }

    $baseUrl = "http://127.0.0.1:$LocalPort/v1"
    $ctxTokens = if ($Ctx -gt 0) { $Ctx } else { 262144 }
    $autoCompact = [int][Math]::Floor($ctxTokens * 0.85)
    $slug = "colab-colibri/$ServeModelId"

    $codexAllowed = @('minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra')
    $rawEfforts = @(Resolve-EffortList)
    $codexEfforts = @($rawEfforts | Where-Object { $codexAllowed -contains $_ })
    if ($codexEfforts.Count -eq 0) {
        $codexEfforts = @('low', 'high', 'xhigh')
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

    if ($DryRun) {
        Write-Host "[DryRun] Sync codex-router -> $slug ($baseUrl, context=$ctxTokens, autoCompact=$autoCompact, efforts=$($codexEfforts -join ','), default=$defaultEffort)"
        if ($RestartCodexRouter) {
            Write-Host "[DryRun] $routerScript providers generic edit colab-colibri --name `"Colab Colibri`" --base-url $baseUrl --allow-private"
        }
        return
    }

    $hasProvider = $false
    $existingBaseUrl = ''
    if (Test-Path -LiteralPath $genericProvidersPath) {
        $gpRaw = [System.IO.File]::ReadAllText($genericProvidersPath, [System.Text.Encoding]::UTF8)
        if (-not [string]::IsNullOrWhiteSpace($gpRaw)) {
            $gpDoc = $gpRaw | ConvertFrom-Json
            $gpEntry = $gpDoc.providers | Where-Object { $_.id -eq 'colab-colibri' } | Select-Object -First 1
            if ($gpEntry) {
                $hasProvider = $true
                $existingBaseUrl = [string]$gpEntry.baseUrl
            }
        }
    }

    $needsRepublish = $false
    if (-not $hasProvider) {
        Write-Host "[colab-colibri] Registrazione generic provider 'colab-colibri' in codex-router..." -ForegroundColor Cyan
        & $routerScript providers generic add colab-colibri --name "Colab Colibri" --base-url $baseUrl --adapter openai-chat --allow-private --description "Dynamic local model served via colab-colibri SSH tunnel"
        if ($LASTEXITCODE -ne 0) {
            throw "Registrazione provider colab-colibri in codex-router fallita (exit code $LASTEXITCODE)."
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
        Write-Host "[colab-colibri] Registrazione modello '$slug' in codex-router..." -ForegroundColor Cyan
        & $routerScript providers generic add-model colab-colibri $ServeModelId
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

    Set-JsonProperty -Target $targetModel -Name 'displayName' -Value "Colab Colibri ($ServeModelId)"
    Set-JsonProperty -Target $targetModel -Name 'description' -Value "Dynamic model served via colab-colibri SSH tunnel on $baseUrl (default: Qwen4-35B-A3B 256K)."
    Set-JsonProperty -Target $targetModel -Name 'contextWindow' -Value $ctxTokens
    Set-JsonProperty -Target $targetModel -Name 'autoCompact' -Value $autoCompact
    Set-JsonProperty -Target $targetModel -Name 'defaultEffort' -Value $defaultEffort
    Set-JsonProperty -Target $targetModel -Name 'reasoningLevels' -Value $reasoningLevels

    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($userModelsPath, ($umDoc2 | ConvertTo-Json -Depth 12), $utf8NoBom)
    Write-Host "[colab-colibri] codex-router aggiornato in user-models.json: $slug (context=$ctxTokens, efforts=$($codexEfforts -join ','))." -ForegroundColor Green

    if ($existingBaseUrl -and ($existingBaseUrl -ne $baseUrl)) {
        $needsRepublish = $true
    }

    if ($RestartCodexRouter) {
        Write-Host "[colab-colibri] Ripubblicazione catalogo e riavvio servizio codex-router..." -ForegroundColor Cyan
        & $routerScript providers generic edit colab-colibri --name "Colab Colibri" --base-url $baseUrl --allow-private
        if ($LASTEXITCODE -ne 0) {
            Write-Host "Nota: ripubblicazione codex-router ha restituito exit code $LASTEXITCODE." -ForegroundColor Yellow
        } else {
            Write-Host "[colab-colibri] Catalogo codex-router ripubblicato. Riavvia Codex se era già aperto per vedere le modifiche nel picker." -ForegroundColor Cyan
        }
    } else {
        $repubCmd = "& `"$routerScript`" providers generic edit colab-colibri --name `"Colab Colibri`" --base-url `"$baseUrl`" --allow-private"
        if ($needsRepublish) {
            Write-Host "[colab-colibri] Nota: per applicare le modifiche al catalogo/porta senza riavviare ora il servizio, esegui quando Codex è idle:" -ForegroundColor Yellow
        } else {
            Write-Host "[colab-colibri] Nota: servizio codex-router non riavviato. Quando Codex è idle esegui:" -ForegroundColor Yellow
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

$colabExe = if ($Action -notin @('sync-opencode', 'sync-codex-router', 'cache') -and -not ($Action -eq 'usage' -and $NoFetch)) { Resolve-ToolPath 'colab' } else { '' }
$sshExe = if ($Action -in @('up', 'tunnel', 'status', 'logs', 'models', 'stop')) { Resolve-ToolPath 'ssh' } else { '' }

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
        Write-Host "  colab-colibri -ReuseSession -Session $Session"
        Write-Host "  colab-colibri status -Session $Session"
        Write-Host "  colab-colibri tunnel -Session $Session"
        break
    }

    'sync-opencode' {
        Sync-OpenCodeColabColibriConfig
        break
    }

    'sync-codex-router' {
        Sync-CodexRouterColabColibriConfig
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
        Invoke-ColabColibriWatch -ColabExe $colabExe
        exit 0
    }

    'models' {
        $catalog = @(
            'qwen4-35b-iq3           | Qwen4-35B-A3B GSQ-RCO IQ3_XXS (DEFAULT, 38 GB download, 14 GB GPU)',
            'qwen4-35b               | Qwen4-35B-A3B UD-Q4_K_XL (37 GB download)',
            'qwen36-35b              | Qwen3.6-35B-A3B (23 GB download)',
            'qwen3-coder             | Qwen3-Coder-30B-A3B UD-Q4_K_XL (17.7 GB download)',
            'qwen3-coder-q3          | Qwen3-Coder-30B-A3B UD-Q3_K_XL (13.8 GB download)',
            'flint                   | Flint 40B MoE UD-Q4_K_XL (25 GB download)',
            'flint-q3                | Flint 40B MoE UD-Q3_K_XL (18 GB download)',
            'qwen38-flash-next-iq2xs | Qwen3.8-Flash-Next 125B UD-IQ2_XS (80 GB download)',
            'deepseek-v4-flash       | DeepSeek V4 Flash 284B (167 GB download, richiede disco ampio)'
        )
        Write-Host "Catalogo rapido Colibri:" -ForegroundColor Cyan
        $catalog | ForEach-Object { Write-Host "  $_" }
        break
    }

    'status' {
        if ($DryRun) {
            Write-Host "[DryRun] $colabExe status -s $Session"
            Write-Host "[DryRun] $colabExe exec -s $Session <python3 /content/colibri/c/coli status>"
            break
        }
        & $colabExe status -s $Session
        Invoke-RemoteColiCommand -ColabExe $colabExe -RemoteShellCmd 'python3 /content/colibri/c/coli status'
        break
    }

    'logs' {
        if ($DryRun) {
            Write-Host "[DryRun] $colabExe exec -s $Session <python3 /content/colibri/c/coli logs -n $Lines>"
            break
        }
        Invoke-RemoteColiCommand -ColabExe $colabExe -RemoteShellCmd "python3 /content/colibri/c/coli logs -n $Lines"
        break
    }

    'stop' {
        if ($DryRun) {
            Write-Host "[DryRun] $colabExe exec -s $Session <python3 /content/colibri/c/coli stop>"
            Write-Host "[DryRun] $colabExe stop -s $Session"
            Write-Host "[DryRun] Registrazione evento 'stop' in '$UsageLogPath'"
            break
        }
        $prevStartBal = Get-LastSessionStartBalance -SessionName $Session
        try {
            Invoke-RemoteColiCommand -ColabExe $colabExe -RemoteShellCmd 'python3 /content/colibri/c/coli stop' 2>$null | Out-Null
        } catch {
        }
        & $colabExe stop -s $Session
        $stopRc = $LASTEXITCODE
        if ($stopRc -eq 0) {
            $stopEntry = Add-ColabUsageLogEntry -ColabExe $colabExe -EventName 'stop' -SessionName $Session -TargetGpu '' -TargetModel ''
            if ($stopEntry -and $null -ne $prevStartBal) {
                $sessCu = [Math]::Max(0.0, $prevStartBal - $stopEntry.balance)
                Write-Host ("[colab-colibri] Consumo sessione '{0}': {1:F2} CU (saldo residuo: {2:F2} CU)" -f $Session, $sessCu, $stopEntry.balance) -ForegroundColor Green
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
        if ($UiPort -gt 0) {
            Write-Host "  Browser Chat : http://127.0.0.1:$UiPort/"
        }
        Write-Host "  OpenAI API   : http://127.0.0.1:$LocalPort/v1"
        Write-Host "  Anthropic API: http://127.0.0.1:$LocalPort"
        Write-Host "Premi Ctrl+C per chiudere il tunnel (la VM resta attiva; usa 'colab-colibri stop -Session $Session' per rilasciarla)." -ForegroundColor Yellow
        & $sshExe @sshArgs
        exit $LASTEXITCODE
    }

    'up' {
        $newArgs = Get-ColabNewArgs
        $sshArgs = Get-SshTunnelArgs -ColabExe $colabExe -KeyPath $SshKey
        $effectiveKeepOnExit = $KeepOnExit.IsPresent -or $Attach.IsPresent

        if ($DryRun) {
            $startModelLabel = if ($HfRepo) { $HfRepo } else { $Model }
        $startHwLabel = if ($Tpu) { "TPU-$Tpu" } elseif ($HighMem -and $Gpu -ne 'L4') { "$Gpu-HighMem" } else { $Gpu }
        $startUsageEntry = Add-ColabUsageLogEntry -ColabExe $colabExe -EventName 'start' -SessionName $Session -TargetGpu $startHwLabel -TargetModel $startModelLabel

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
            $modelLabel = if ($HfRepo) { "$HfRepo ($HfFile)" } else { $Model }
            $cacheMode = if ($NoBuildCache) { 'DISABILITATA (-NoBuildCache)' } elseif ($RebuildCache) { 'ATTIVA (REBUILD FORZATO -RebuildCache)' } else { 'ATTIVA (default)' }
            Write-Host "[DryRun] Build cache CUDA: $cacheMode | dir=$BuildCacheDir"
            if ($NoBuildCache) {
                Write-Host "[DryRun] $colabExe exec -s $Session --timeout 0 --env COLIBRI_MODEL=$modelLabel --env COLIBRI_BACKEND=$Backend --env COLIBRI_CTX=$Ctx --env COLIBRI_REMOTE_PORT=$RemotePort --env COLIBRI_SERVE_MODEL_ID=$ServeModelId -f <setup_colibri.py>"
            } else {
                Write-Host "[DryRun] Fase 1 (Probe)  : $colabExe exec -s $Session --timeout 0 --env COLIBRI_MODEL=$modelLabel --env COLIBRI_BACKEND=$Backend -f <probe_colibri.py>"
                Write-Host "[DryRun] Fase 2 (Upload) : se cache_key presente in '$BuildCacheDir', upload su VM (diretto <=6MB o chunked)"
                Write-Host "[DryRun] Fase 3 (Setup)  : $colabExe exec -s $Session --timeout 0 --env COLIBRI_SKIP_PREP=1 --env COLIBRI_MODEL=$modelLabel --env COLIBRI_BACKEND=$Backend --env COLIBRI_CTX=$Ctx --env COLIBRI_REMOTE_PORT=$RemotePort --env COLIBRI_SERVE_MODEL_ID=$ServeModelId -f <setup_colibri.py>"
                Write-Host "[DryRun] Fase 4 (Save)   : se compilato su VM, download in '$BuildCacheDir' con verifica SHA-256"
            }
            if ($SyncOpenCode) {
                Sync-OpenCodeColabColibriConfig
            }
            if ($SyncCodexRouter) {
                Sync-CodexRouterColabColibriConfig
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

        $startModelLabel = if ($HfRepo) { $HfRepo } else { $Model }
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
                Write-Host "[colab-colibri] $Gpu non disponibile dopo $($AllocRetries + 1) tentativi. Avvio fallback automatico su $FallbackGpu$fbNote..." -ForegroundColor Yellow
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
            if (-not $NoBuildCache) {
                $probePy = New-ColibriProbeScript
                try {
                    $probeArgs = New-Object System.Collections.Generic.List[string]
                    [void]$probeArgs.Add('exec')
                    [void]$probeArgs.Add('-s')
                    [void]$probeArgs.Add($Session)
                    [void]$probeArgs.Add('--timeout')
                    [void]$probeArgs.Add('0')
                    [void]$probeArgs.Add('--env')
                    [void]$probeArgs.Add("COLIBRI_MODEL=$Model")
                    [void]$probeArgs.Add('--env')
                    [void]$probeArgs.Add("COLIBRI_BACKEND=$Backend")
                    if ($HfRepo -and $HfFile) {
                        [void]$probeArgs.Add('--env')
                        [void]$probeArgs.Add("COLIBRI_HF_REPO=$HfRepo")
                    }
                    [void]$probeArgs.Add('-f')
                    [void]$probeArgs.Add($probePy)

                    Write-Host "[colab-colibri] Analisi ambiente VM e verifica build cache CUDA..." -ForegroundColor Cyan
                    $probeArray = $probeArgs.ToArray()
                    $prevEap = $ErrorActionPreference
                    $ErrorActionPreference = 'Continue'
                    try {
                        & $colabExe @probeArray 2>&1 | ForEach-Object {
                            $line = $_.ToString()
                            if ($line.StartsWith('COLIBRI_PROBE_JSON:')) {
                                $jsonText = $line.Substring('COLIBRI_PROBE_JSON:'.Length).Trim()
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
                        Write-Host "[colab-colibri] Binario CUDA già presente sulla VM ($($probeInfo.cache_key))." -ForegroundColor Green
                    } elseif (-not $RebuildCache -and (Test-Path -LiteralPath $localArchive)) {
                        $uploadRes = Send-BuildCacheToVm -ColabExe $colabExe -LocalArchivePath $localArchive
                    } elseif ($RebuildCache) {
                        Write-Host "[colab-colibri] -RebuildCache attivo: compilazione pulita e aggiornamento cache ($($probeInfo.cache_key))." -ForegroundColor Cyan
                    } else {
                        Write-Host "[colab-colibri] Cache miss ($($probeInfo.cache_key)): compilazione sulla VM e salvataggio locale al termine." -ForegroundColor Cyan
                    }
                }
            }

            $tempPy = New-ColibriSetupScript
            try {
                $execArgs = New-Object System.Collections.Generic.List[string]
                [void]$execArgs.Add('exec')
                [void]$execArgs.Add('-s')
                [void]$execArgs.Add($Session)
                [void]$execArgs.Add('--timeout')
                [void]$execArgs.Add('0')
                [void]$execArgs.Add('--env')
                [void]$execArgs.Add("COLIBRI_MODEL=$Model")
                [void]$execArgs.Add('--env')
                [void]$execArgs.Add("COLIBRI_BACKEND=$Backend")
                [void]$execArgs.Add('--env')
                [void]$execArgs.Add("COLIBRI_CTX=$Ctx")
                [void]$execArgs.Add('--env')
                [void]$execArgs.Add("COLIBRI_REMOTE_PORT=$RemotePort")
                [void]$execArgs.Add('--env')
                [void]$execArgs.Add("COLIBRI_SERVE_MODEL_ID=$ServeModelId")
                if (-not $NoBuildCache -and $probeInfo -and $probeInfo.cache_key) {
                    [void]$execArgs.Add('--env')
                    [void]$execArgs.Add('COLIBRI_SKIP_PREP=1')
                    [void]$execArgs.Add('--env')
                    [void]$execArgs.Add("COLIBRI_CACHE_KEY=$($probeInfo.cache_key)")
                    if ($uploadRes -and $uploadRes.Ok) {
                        [void]$execArgs.Add('--env')
                        [void]$execArgs.Add("COLIBRI_RESTORE_CACHE=$($uploadRes.RemotePath)")
                        [void]$execArgs.Add('--env')
                        [void]$execArgs.Add("COLIBRI_RESTORE_PARTS=$($uploadRes.Parts)")
                        [void]$execArgs.Add('--env')
                        [void]$execArgs.Add("COLIBRI_RESTORE_SHA256=$($uploadRes.Sha256)")
                    } elseif (-not $probeInfo.already_built) {
                        [void]$execArgs.Add('--env')
                        [void]$execArgs.Add('COLIBRI_SAVE_CACHE=1')
                    }
                }
                if ($HfRepo -and $HfFile) {
                    [void]$execArgs.Add('--env')
                    [void]$execArgs.Add("COLIBRI_HF_REPO=$HfRepo")
                    [void]$execArgs.Add('--env')
                    [void]$execArgs.Add("COLIBRI_HF_FILE=$HfFile")
                }
                if ($HfToken) {
                    [void]$execArgs.Add('--env')
                    [void]$execArgs.Add("HF_TOKEN=$HfToken")
                }
                [void]$execArgs.Add('-f')
                [void]$execArgs.Add($tempPy)

                Write-Host "[colab-colibri] Setup e avvio di Colibri sulla VM..." -ForegroundColor Cyan
                $execArray = $execArgs.ToArray()
                $prevEap = $ErrorActionPreference
                $ErrorActionPreference = 'Continue'
                try {
                    & $colabExe @execArray 2>&1 | ForEach-Object {
                        $line = $_.ToString()
                        if ($line.StartsWith('COLIBRI_CACHE_SAVED_JSON:')) {
                            $jsonText = $line.Substring('COLIBRI_CACHE_SAVED_JSON:'.Length).Trim()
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
                    throw "Setup Colibri fallito (exit code $setupExit)."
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
                Write-Host "[colab-colibri] Setup fallito su VM '$Session' appena creata: arresto automatico per evitare consumi inutili..." -ForegroundColor Yellow
                $stopFailed = $false
                try {
                    & $colabExe stop -s $Session
                    if ($LASTEXITCODE -ne 0) { $stopFailed = $true }
                } catch {
                    $stopFailed = $true
                }
                if ($stopFailed) {
                    Write-Host "[colab-colibri] ATTENZIONE: arresto automatico di '$Session' non riuscito. Fermala manualmente con:" -ForegroundColor Red
                    Write-Host "  colab-colibri stop -Session $Session" -ForegroundColor Red
                } else {
                    $stopUsageEntry = Add-ColabUsageLogEntry -ColabExe $colabExe -EventName 'stop' -SessionName $Session -TargetGpu $startHwLabel -TargetModel $startModelLabel
                    if ($stopUsageEntry -and $startUsageEntry) {
                        $sessCu = [Math]::Max(0.0, $startUsageEntry.balance - $stopUsageEntry.balance)
                        Write-Host ("[colab-colibri] Consumo sessione '{0}': {1:F2} CU (saldo residuo: {2:F2} CU)" -f $Session, $sessCu, $stopUsageEntry.balance) -ForegroundColor Green
                    }
                }
            } else {
                Write-Host ""
                Write-Host "[colab-colibri] Setup fallito: la VM '$Session' è stata lasciata ACCESA." -ForegroundColor Yellow
                Write-Host "  Per fermarla : colab-colibri stop -Session $Session" -ForegroundColor Yellow
                Write-Host "  Per riprovare: colab-colibri -ReuseSession -Session $Session" -ForegroundColor Yellow
            }
            throw
        }

        if ($SyncOpenCode) {
            Sync-OpenCodeColabColibriConfig
        }
        if ($SyncCodexRouter) {
            Sync-CodexRouterColabColibriConfig
        }

        if ($NoTunnel) {
            Write-Host ""
            Write-Host "Colibri avviato sulla sessione '$Session'." -ForegroundColor Green
            Write-Host "Per aprire il tunnel: colab-colibri tunnel -Session $Session -LocalPort $LocalPort -RemotePort $RemotePort"
            Write-Host "Per fermare la VM  : colab-colibri stop -Session $Session"
            break
        }

        Write-Host ""
        Write-Host "=== Tunnel SSH privato attivo ===" -ForegroundColor Green
        if ($UiPort -gt 0) {
            Write-Host "  Browser Chat : http://127.0.0.1:$UiPort/"
        }
        Write-Host "  OpenAI API   : http://127.0.0.1:$LocalPort/v1"
        Write-Host "  Anthropic API: http://127.0.0.1:$LocalPort"
        if ($Attach -and -not $KeepOnExit) {
            Write-Host "Premi Ctrl+C per chiudere il tunnel (-Attach: la VM esterna resterà attiva; usa 'colab-colibri stop' o il browser Colab per rilasciarla)." -ForegroundColor Yellow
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
                Write-Host "[colab-colibri] Il tunnel SSH si è chiuso con errore (exit code $sshExitCode): la VM '$Session' è stata lasciata ACCESA per non perdere il modello scaricato." -ForegroundColor Yellow
                Write-Host "  Per riaprire il tunnel: colab-colibri tunnel -Session $Session"
                Write-Host "  Per fermare la VM     : colab-colibri stop -Session $Session"
            } elseif (-not $effectiveKeepOnExit) {
                Write-Host ""
                Write-Host "[colab-colibri] Arresto automatico della VM '$Session'..." -ForegroundColor Cyan
                & $colabExe stop -s $Session
                if ($LASTEXITCODE -eq 0) {
                    $stopUsageEntry = Add-ColabUsageLogEntry -ColabExe $colabExe -EventName 'stop' -SessionName $Session -TargetGpu $startHwLabel -TargetModel $startModelLabel
                    if ($stopUsageEntry -and $startUsageEntry) {
                        $sessCu = [Math]::Max(0.0, $startUsageEntry.balance - $stopUsageEntry.balance)
                        Write-Host ("[colab-colibri] Consumo sessione '{0}': {1:F2} CU (saldo residuo: {2:F2} CU)" -f $Session, $sessCu, $stopUsageEntry.balance) -ForegroundColor Green
                    }
                }
            }
        }
        break
    }
}
