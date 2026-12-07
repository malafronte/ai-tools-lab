#Requires -Version 5.1
<#
.SYNOPSIS
    Sonda di liveness del pool di motori di wigolo.

.DESCRIPTION
    Interroga i verticali di wigolo ed estrae `engine_telemetry` da ogni risposta
    per stabilire quali motori consegnano risultati DAVVERO.

    Perche' non basta `wigolo doctor`: doctor verifica solo la REGISTRAZIONE degli
    adapter, non se rispondono. Nei test reali Bing risulta "ok" ma consegna 0
    risultati trattenuti, e interi verticali possono essere morti (429, muri
    anti-bot) senza che doctor lo segnali.

    Il probe usa il CLI one-shot `node dist/index.js search ... --json`. Con il
    backend di default (`core`) quel percorso istanzia CoreSearchProvider, lo
    stesso pool verticale del server MCP: la misura e' quindi rappresentativa.

    ATTENZIONE alla cache: wigolo mette in cache i risultati di ricerca e un
    secondo run della stessa query riuserebbe la telemetria del primo. Per questo
    ogni probe passa --force-refresh di default; usa -UseCache per misurare
    invece il percorso cache.

.PARAMETER WigoloIndex
    Percorso di dist/index.js. Auto-rilevato se omesso.

.PARAMETER OutputDir
    Cartella di output. Default: .\wigolo-probe-<yyyyMMdd-HHmmss>

.PARAMETER Limit
    Valore di --limit passato a ogni probe. Default 3.

.PARAMETER Vertical
    Sottoinsieme di verticali da sondare. Default: tutti.

.PARAMETER TimeoutSec
    Timeout per singolo probe. Default 180.

.PARAMETER UseCache
    Non passare --force-refresh (misura il percorso cache).

.PARAMETER Compare
    Percorso di un engine-probe.json precedente. Aggiunge al report il delta dei
    risultati consegnati per motore, per misurare l'effetto di una modifica
    (es. l'aggiunta della chiave Brave).

.PARAMETER NoBrowserWarn
    Sopprime l'avviso sui limiti del sandbox.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\wigolo-engine-probe.ps1

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\wigolo-engine-probe.ps1 -Vertical general,news -Limit 5
#>
[CmdletBinding()]
param(
    [string]$WigoloIndex = "",
    [string]$OutputDir = "",
    [int]$Limit = 3,
    [string[]]$Vertical = @(),
    [int]$TimeoutSec = 180,
    [string]$Compare = "",
    [switch]$UseCache,
    [switch]$NoBrowserWarn
)

$ErrorActionPreference = "Continue"

# ---------------------------------------------------------------------------
# Individuazione di dist/index.js
# ---------------------------------------------------------------------------
function Resolve-WigoloIndex {
    param([string]$Explicit)

    if ($Explicit) {
        if (Test-Path -LiteralPath $Explicit) { return (Resolve-Path -LiteralPath $Explicit).Path }
        throw "WigoloIndex non trovato: $Explicit"
    }

    $candidates = @(
        (Join-Path $env:USERPROFILE "source\repos\ai-tools-lab\wigolo\node-test\node_modules\wigolo\dist\index.js"),
        (Join-Path $env:APPDATA "npm\node_modules\wigolo\dist\index.js")
    )
    foreach ($c in $candidates) {
        if (Test-Path -LiteralPath $c) { return (Resolve-Path -LiteralPath $c).Path }
    }

    # Ultima spiaggia: risolvi lo shim wigolo-mcp(.cmd) e leggi il path che invoca.
    $shim = Get-Command "wigolo-mcp" -ErrorAction SilentlyContinue
    if ($shim) {
        $shimPath = $shim.Source
        if ($shimPath -and (Test-Path -LiteralPath $shimPath)) {
            $txt = Get-Content -LiteralPath $shimPath -Raw
            $m = [regex]::Match($txt, '(?im)^\s*(?:@echo off\s*)?node\s+"?([^"\r\n]+\.js)"?')
            if ($m.Success) {
                $expanded = [Environment]::ExpandEnvironmentVariables($m.Groups[1].Value.Trim())
                if (Test-Path -LiteralPath $expanded) { return (Resolve-Path -LiteralPath $expanded).Path }
            }
        }
    }

    throw "Impossibile individuare dist/index.js. Passa -WigoloIndex <percorso>."
}

$Script:WigoloPath = Resolve-WigoloIndex -Explicit $WigoloIndex
$WigoloDir         = Split-Path -Parent (Split-Path -Parent $Script:WigoloPath)   # ...\wigolo
$PackageJson       = Join-Path $WigoloDir "package.json"

$WigoloVersion = "unknown"
if (Test-Path -LiteralPath $PackageJson) {
    try { $WigoloVersion = (Get-Content -LiteralPath $PackageJson -Raw | ConvertFrom-Json).version } catch { }
}

# ---------------------------------------------------------------------------
# Set di probe: un campione per verticale.
# La seconda query general serve a intercettare l'intermittenza di Bing, che su
# un singolo campione puo' sembrare sano (o morto) per puro caso.
# ---------------------------------------------------------------------------
$PROBES = @(
    [pscustomobject]@{ Vertical = "general"; Query = "Model Context Protocol";                  Extra = @() },
    [pscustomobject]@{ Vertical = "general"; Query = "PostgreSQL 18 latest point release";       Extra = @() },
    [pscustomobject]@{ Vertical = "code";    Query = "react useState not updating";              Extra = @() },
    [pscustomobject]@{ Vertical = "docs";    Query = "MDN fetch API abort signal";               Extra = @() },
    [pscustomobject]@{ Vertical = "news";    Query = "AI regulation Europe";                     Extra = @("--time-range=month") },
    # Secondo campione news: copre il caso "release ufficiale", l'unico che un feed
    # configurato puo' servire. Senza di esso il contributo del motore rss-feed
    # risulta invisibile, perche' i feed di release non hanno nulla su una query
    # generica come "AI regulation Europe".
    [pscustomobject]@{ Vertical = "news";    Query = "PostgreSQL release announcement";           Extra = @() },
    [pscustomobject]@{ Vertical = "papers";  Query = "retrieval augmented generation evaluation"; Extra = @() },
    [pscustomobject]@{ Vertical = "images";  Query = "mountain landscape";                       Extra = @() }
)

if ($Vertical.Count -gt 0) {
    $PROBES = @($PROBES | Where-Object { $Vertical -contains $_.Vertical })
    if ($PROBES.Count -eq 0) { throw "Nessun probe per i verticali richiesti: $($Vertical -join ', ')" }
}

# ---------------------------------------------------------------------------
# Output
# ---------------------------------------------------------------------------
if (-not $OutputDir) {
    $stamp = Get-Date -Format "yyyyMMdd-HHmmss"
    $OutputDir = Join-Path (Get-Location).Path "wigolo-probe-$stamp"
}
New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
$OutputDir = (Resolve-Path -LiteralPath $OutputDir).Path

Write-Host ""
Write-Host "=== wigolo engine probe ===" -ForegroundColor Cyan
Write-Host "  wigolo   : v$WigoloVersion"
Write-Host "  index    : $Script:WigoloPath"
Write-Host "  output   : $OutputDir"
Write-Host ("  modalita : {0}" -f $(if ($UseCache) { "cache" } else { "force-refresh" }))
Write-Host "  probe    : $($PROBES.Count)"
Write-Host ""

if (-not $NoBrowserWarn) {
    Write-Host "  Nota: eseguito dentro il sandbox DSH, i tier browser possono fallire" -ForegroundColor DarkYellow
    Write-Host "  (spawn/chmod bloccati) e falsare i conteggi. Per la misura di riferimento" -ForegroundColor DarkYellow
    Write-Host "  lancialo da un terminale normale." -ForegroundColor DarkYellow
    Write-Host ""
}

# ---------------------------------------------------------------------------
# Esecuzione dei probe
# ---------------------------------------------------------------------------
$runs = New-Object System.Collections.ArrayList
$workDir = (Get-Location).Path
$i = 0
foreach ($p in $PROBES) {
    $i++
    Write-Host ("  [{0}/{1}] {2,-7} {3}" -f $i, $PROBES.Count, $p.Vertical, $p.Query) -NoNewline

    $args2 = @($Script:WigoloPath, "search", $p.Query, "--json", "--limit=$Limit", "--category=$($p.Vertical)")
    if ($p.Extra) { $args2 += @($p.Extra) }
    if (-not $UseCache) { $args2 += "--force-refresh" }

    $job = Start-Job -ScriptBlock {
        param($Args2, $wd)
        Set-Location $wd
        $o = & node @Args2 2>$null
        $c = $LASTEXITCODE
        [pscustomobject]@{ Output = ($o | Out-String); ExitCode = $c }
    } -ArgumentList $args2, $workDir

    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $done = Wait-Job $job -Timeout $TimeoutSec
    if (-not $done) {
        Stop-Job $job -ErrorAction SilentlyContinue
        $sw.Stop()
        Remove-Job $job -Force -ErrorAction SilentlyContinue
        Write-Host (" -> TIMEOUT ({0}s)" -f $TimeoutSec) -ForegroundColor Red
        [void]$runs.Add([pscustomobject]@{
            Vertical = $p.Vertical; Query = $p.Query; ExitCode = $null
            WallMs = [math]::Round($sw.Elapsed.TotalMilliseconds); Parsed = $false
            Json = $null; RawText = "TIMEOUT dopo $TimeoutSec s"
        })
        continue
    }

    $res = Receive-Job $job
    $sw.Stop()
    Remove-Job $job -Force -ErrorAction SilentlyContinue

    $text = ""
    $exit = 0
    if ($res) {
        $text = [string]$res[0].Output
        $exit = [int]$res[0].ExitCode
    }
    $text = $text.Trim()

    $json = $null
    $first = $text.IndexOf("{")
    $last  = $text.LastIndexOf("}")
    if ($first -ge 0 -and $last -gt $first) {
        $slice = $text.Substring($first, $last - $first + 1)
        try { $json = $slice | ConvertFrom-Json } catch { $json = $null }
    }

    $enginesUsed = @()
    if ($json -and $json.engines_used) { $enginesUsed = @($json.engines_used) }
    $nRes = 0
    if ($json -and $json.results) { $nRes = @($json.results).Count }

    Write-Host (" -> {0} risultati, {1} motori, {2} ms" -f $nRes, $enginesUsed.Count, [math]::Round($sw.Elapsed.TotalMilliseconds))

    [void]$runs.Add([pscustomobject]@{
        Vertical = $p.Vertical; Query = $p.Query; ExitCode = $exit
        WallMs = [math]::Round($sw.Elapsed.TotalMilliseconds); Parsed = ($null -ne $json)
        Json = $json; RawText = $text
    })
}

# ---------------------------------------------------------------------------
# Aggregazione per motore
# ---------------------------------------------------------------------------
$engines = @{}

function Get-EngineStat {
    param([string]$Name)
    if (-not $engines.ContainsKey($Name)) {
        $engines[$Name] = [pscustomobject]@{
            Name       = $Name
            Attempts   = 0
            Ok         = 0
            Delivered  = 0
            LatencySum = 0
            LatencyN   = 0
            Errors     = @{}
            Verticals  = @{}
        }
    }
    return $engines[$Name]
}

foreach ($r in $runs) {
    if (-not $r.Json) { continue }
    $tel = $r.Json.engine_telemetry
    if (-not $tel) { continue }

    foreach ($t in @($tel)) {
        $name = [string]$t.name
        if (-not $name) { continue }
        $s = Get-EngineStat -Name $name
        $s.Attempts++

        if ($t.latency_ms) { $s.LatencySum += [int]$t.latency_ms; $s.LatencyN++ }

        if (-not $s.Verticals.ContainsKey($r.Vertical)) { $s.Verticals[$r.Vertical] = 0 }
        $s.Verticals[$r.Vertical]++

        if ([string]$t.outcome -eq "ok") { $s.Ok++ }
        else {
            $key = [string]$t.error
            if (-not $key) { $key = [string]$t.outcome }
            if (-not $s.Errors.ContainsKey($key)) { $s.Errors[$key] = 0 }
            $s.Errors[$key]++
        }

        if ($t.dedup_kept -and [int]$t.dedup_kept -gt 0) { $s.Delivered++ }
    }
}

$engineRows = @()
foreach ($k in $engines.Keys) {
    $s = $engines[$k]
    $lat = "-"
    if ($s.LatencyN -gt 0) { $lat = [string][math]::Round($s.LatencySum / $s.LatencyN) }

    $errTxt = "-"
    if ($s.Errors.Count -gt 0) {
        $parts = @()
        foreach ($ek in $s.Errors.Keys) { $parts += ("{0}x{1}" -f $s.Errors[$ek], $ek) }
        $errTxt = ($parts -join "; ")
    }

    # Resa = consegnati / tentativi. Serve per confrontare run con un numero
    # diverso di probe: il conteggio assoluto premia chi viene sondato piu' spesso.
    $resa = "-"
    if ($s.Attempts -gt 0) { $resa = [string][math]::Round(100 * $s.Delivered / $s.Attempts) + "%" }

    $engineRows += [pscustomobject]@{
        Motore     = $k
        Verticali  = (($s.Verticals.Keys | Sort-Object) -join ",")
        Tentativi  = $s.Attempts
        Ok         = $s.Ok
        Consegnati = $s.Delivered
        Resa       = $resa
        Errori     = $errTxt
        LatMediaMs = $lat
    }
}
$engineRows = @($engineRows | Sort-Object -Property @{Expression="Consegnati";Descending=$true}, @{Expression="Motore";Descending=$false})

$working   = @($engineRows | Where-Object { $_.Consegnati -gt 0 })
$silent    = @($engineRows | Where-Object { $_.Consegnati -eq 0 })

# ---------------------------------------------------------------------------
# Confronto con una baseline precedente (opzionale)
# ---------------------------------------------------------------------------
$compareRows = @()
$compareInfo = $null
$baselineOnly = @()

if ($Compare) {
    if (-not (Test-Path -LiteralPath $Compare)) { throw "File di confronto non trovato: $Compare" }
    $prev = Get-Content -LiteralPath $Compare -Raw | ConvertFrom-Json

    $prevMap = @{}
    foreach ($pe in @($prev.engines)) { $prevMap[[string]$pe.Motore] = [int]$pe.Consegnati }
    $curMap = @{}
    foreach ($ce in $engineRows) { $curMap[[string]$ce.Motore] = [int]$ce.Consegnati }

    # Le verticali sondate possono differire (es. -Vertical su un run parziale):
    # confrontare un motore non sondato produrrebbe un falso "peggiorato".
    # Per questo il delta si calcola solo sui motori tentati in QUESTO run.
    foreach ($n in ($curMap.Keys | Sort-Object)) {
        $after = $curMap[$n]
        if ($prevMap.ContainsKey($n)) {
            $before = $prevMap[$n]
            $compareRows += [pscustomobject]@{ Motore = $n; Prima = "$before"; Dopo = "$after"; Delta = ($after - $before) }
        } else {
            $compareRows += [pscustomobject]@{ Motore = $n; Prima = "nuovo"; Dopo = "$after"; Delta = $null }
        }
    }
    $compareRows = @($compareRows | Sort-Object -Property `
        @{Expression = { if ($null -eq $_.Delta) { [int]::MaxValue } else { $_.Delta } }; Descending = $true}, `
        @{Expression = "Motore"; Descending = $false})

    # Motori presenti solo nella baseline: non sondati adesso, nessun delta.
    $baselineOnly = @($prevMap.Keys | Where-Object { -not $curMap.ContainsKey($_) } | Sort-Object)

    $prevVerticals = @(@($prev.probes) | ForEach-Object { [string]$_.vertical } | Sort-Object -Unique)
    $curVerticals  = @($PROBES | ForEach-Object { $_.Vertical } | Sort-Object -Unique)

    $compareInfo = [pscustomobject]@{
        Path           = (Resolve-Path -LiteralPath $Compare).Path
        Timestamp      = $prev.timestamp
        Version        = $prev.wigoloVersion
        PrevProbes     = @($prev.probes).Count
        CurProbes      = $runs.Count
        PrevVerticals  = ($prevVerticals -join ",")
        CurVerticals   = ($curVerticals -join ",")
        VerticalsMatch = (($prevVerticals -join ",") -eq ($curVerticals -join ","))
    }
}

# ---------------------------------------------------------------------------
# Report Markdown
# ---------------------------------------------------------------------------
$md = New-Object System.Collections.ArrayList
[void]$md.Add("# Probe liveness pool motori wigolo")
[void]$md.Add("")
[void]$md.Add("- **Data**: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')")
[void]$md.Add("- **wigolo**: v$WigoloVersion")
[void]$md.Add("- **index**: ``$Script:WigoloPath``")
[void]$md.Add("- **Modalita cache**: $(if ($UseCache) { 'cache' } else { 'force-refresh (rete)' })")
[void]$md.Add("- **Probe eseguiti**: $($runs.Count)")
[void]$md.Add("")
[void]$md.Add("## 1. Esito per probe")
[void]$md.Add("")
[void]$md.Add("| Verticale | Query | Risultati | Motori usati | Pool | ms |")
[void]$md.Add("|---|---|---|---|---|---|")

foreach ($r in $runs) {
    $nRes = 0; $used = "-"; $pool = "-"
    if ($r.Json) {
        if ($r.Json.results) { $nRes = @($r.Json.results).Count }
        if ($r.Json.engines_used) {
            $u = @($r.Json.engines_used)
            if ($u.Count -gt 0) { $used = ($u -join ", ") } else { $used = "(nessuno)" }
        }
        if ($r.Json.engine_pool) {
            $pool = "$($r.Json.engine_pool.healthy)/$($r.Json.engine_pool.total)"
            if ($r.Json.engine_pool.degraded) { $pool += " degraded" }
        }
    } else {
        $used = "**PARSE FAIL**"
    }
    [void]$md.Add("| $($r.Vertical) | $($r.Query) | $nRes | $used | $pool | $($r.WallMs) |")
}

[void]$md.Add("")
[void]$md.Add("## 2. Salute per motore")
[void]$md.Add("")
[void]$md.Add("``Consegnati`` = probe in cui il motore ha contribuito almeno un risultato dopo la dedup (``dedup_kept > 0``), cioe' la metrica che conta. ``Resa`` = consegnati/tentativi: e' la metrica da confrontare fra run con un numero di probe diverso, perche' il conteggio assoluto premia i motori sondati piu' spesso.")
[void]$md.Add("")
[void]$md.Add("| Motore | Verticali | Tentativi | ok | Consegnati | Resa | Errori | Latenza media |")
[void]$md.Add("|---|---|---|---|---|---|---|---|")
foreach ($e in $engineRows) {
    [void]$md.Add("| $($e.Motore) | $($e.Verticali) | $($e.Tentativi) | $($e.Ok) | $($e.Consegnati) | $($e.Resa) | $($e.Errori) | $($e.LatMediaMs) |")
}

[void]$md.Add("")
[void]$md.Add("## 3. Diagnosi")
[void]$md.Add("")

# Distinguere "guasto" da "tassa di latenza": un motore che risponde ma non
# consegna mai non e' rotto, semplicemente non aggiunge nulla al ranking e
# consuma tempo. E' il candidato naturale a uscire dall'onda primaria.
$errored      = @($silent | Where-Object { $_.Ok -eq 0 })
$nonDelivering = @($silent | Where-Object { $_.Ok -gt 0 })

[void]$md.Add("**Motori in errore** ($($errored.Count)) — non rispondono affatto:")
foreach ($e in $errored) {
    [void]$md.Add("- ``$($e.Motore)``: $($e.Errori)")
}
[void]$md.Add("")
[void]$md.Add("**Motori che rispondono ma non consegnano** ($($nonDelivering.Count)) — costo di latenza senza contributo:")
foreach ($e in $nonDelivering) {
    [void]$md.Add("- ``$($e.Motore)``: $($e.Ok)/$($e.Tentativi) ok, 0 consegnati, ~$($e.LatMediaMs) ms")
}
[void]$md.Add("")
[void]$md.Add("**Motori che consegnano** ($($working.Count)): $(($working | ForEach-Object { $_.Motore }) -join ', ')")

if ($compareInfo) {
    $gained = @($compareRows | Where-Object { $null -ne $_.Delta -and $_.Delta -gt 0 })
    $lost   = @($compareRows | Where-Object { $null -ne $_.Delta -and $_.Delta -lt 0 })
    $new    = @($compareRows | Where-Object { $null -eq $_.Delta })
    [void]$md.Add("")
    [void]$md.Add("## 4. Confronto con baseline")
    [void]$md.Add("")
    [void]$md.Add("- **Baseline**: ``$($compareInfo.Path)`` (v$($compareInfo.Version), $($compareInfo.Timestamp))")
    [void]$md.Add("- **Probe**: $($compareInfo.CurProbes) ora vs $($compareInfo.PrevProbes) nella baseline")
    [void]$md.Add("- **Verticali**: $($compareInfo.CurVerticals) — $(if ($compareInfo.VerticalsMatch) { 'identiche alla baseline' } else { "**diverse** dalla baseline ($($compareInfo.PrevVerticals)): i delta non sono pienamente comparabili" })")
    [void]$md.Add("- **Nuovi motori**: $(if ($new.Count) { ($new | ForEach-Object { $_.Motore }) -join ', ' } else { 'nessuno' })")
    [void]$md.Add("- **Migliorati**: $(if ($gained.Count) { ($gained | ForEach-Object { "$($_.Motore) +$($_.Delta)" }) -join ', ' } else { 'nessuno' })")
    [void]$md.Add("- **Peggiorati**: $(if ($lost.Count) { ($lost | ForEach-Object { "$($_.Motore) $($_.Delta)" }) -join ', ' } else { 'nessuno' })")
    if ($baselineOnly.Count -gt 0) {
        [void]$md.Add("- **Non sondati in questo run**: $($baselineOnly -join ', ') (nessun delta calcolato)")
    }
    [void]$md.Add("")
    [void]$md.Add("| Motore | Consegnati prima | Consegnati dopo | Delta |")
    [void]$md.Add("|---|---|---|---|")
    foreach ($c in $compareRows) {
        $d = "-"; if ($null -ne $c.Delta) { $d = $c.Delta }
        [void]$md.Add("| $($c.Motore) | $($c.Prima) | $($c.Dopo) | $d |")
    }
}

[void]$md.Add("")
[void]$md.Add("## 5. Nota metodologica")
[void]$md.Add("")
[void]$md.Add("- ``doctor`` verifica solo la **registrazione** degli adapter; questo probe misura la **consegna**.")
[void]$md.Add("- Con backend ``core`` (default) il CLI one-shot usa ``CoreSearchProvider``, lo stesso pool verticale del server MCP.")
[void]$md.Add("- ``--force-refresh`` evita che la cache di ricerca restituisca la telemetria di un run precedente.")
[void]$md.Add("- Latenze e fallimenti dei tier browser possono essere alterati dal sandbox in cui gira lo script.")

$mdText = ($md -join "`r`n")
$mdPath = Join-Path $OutputDir "engine-probe.md"
$mdText | Set-Content -LiteralPath $mdPath -Encoding UTF8

# Sidecar JSON per confronti nel tempo
$jsonOut = [pscustomobject]@{
    timestamp     = (Get-Date).ToString("o")
    wigoloVersion = $WigoloVersion
    wigoloIndex   = $Script:WigoloPath
    usedCache     = [bool]$UseCache
    engines       = $engineRows
    probes        = @($runs | ForEach-Object {
        [pscustomobject]@{
            vertical    = $_.Vertical
            query       = $_.Query
            parsed      = $_.Parsed
            wallMs      = $_.WallMs
            results     = $(if ($_.Json -and $_.Json.results) { @($_.Json.results).Count } else { 0 })
            enginesUsed = $(if ($_.Json) { @($_.Json.engines_used) } else { @() })
        }
    })
}
$jsonPath = Join-Path $OutputDir "engine-probe.json"
$jsonOut | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $jsonPath -Encoding UTF8

# Raw per probe (per diagnostica)
foreach ($r in $runs) {
    $safe = ($r.Vertical + "-" + ($r.Query -replace '[^\w\-]', '_'))
    $r.RawText | Set-Content -LiteralPath (Join-Path $OutputDir "raw-$safe.json") -Encoding UTF8
}

# ---------------------------------------------------------------------------
# Riepilogo a console
# ---------------------------------------------------------------------------
Write-Host ""
Write-Host "=== Salute per motore ===" -ForegroundColor Cyan
$engineRows | Format-Table -AutoSize Motore, Verticali, Tentativi, Ok, Consegnati, Resa, LatMediaMs | Out-String -Width 200 | Write-Host

Write-Host "Consegnano ($($working.Count)): $(($working | ForEach-Object { $_.Motore }) -join ', ')" -ForegroundColor Green
Write-Host "Muti      ($($silent.Count)): $(($silent | ForEach-Object { $_.Motore }) -join ', ')" -ForegroundColor Red

if ($compareInfo) {
    Write-Host ""
    Write-Host "=== Confronto con baseline ===" -ForegroundColor Cyan
    Write-Host "  baseline : $($compareInfo.Path)"
    Write-Host "  probe    : $($compareInfo.CurProbes) ora vs $($compareInfo.PrevProbes) baseline"
    if (-not $compareInfo.VerticalsMatch) {
        Write-Host "  ATTENZIONE: verticali diversi dalla baseline ($($compareInfo.PrevVerticals) vs $($compareInfo.CurVerticals))" -ForegroundColor Yellow
        Write-Host "  i delta sui verticali non sondati non sono calcolati." -ForegroundColor Yellow
    }
    Write-Host ""
    $compareRows | Format-Table -AutoSize Motore, Prima, Dopo, Delta | Out-String -Width 200 | Write-Host
    $gained = @($compareRows | Where-Object { $null -ne $_.Delta -and $_.Delta -gt 0 })
    $lost   = @($compareRows | Where-Object { $null -ne $_.Delta -and $_.Delta -lt 0 })
    $new    = @($compareRows | Where-Object { $null -eq $_.Delta })
    Write-Host "  nuovi      : $(if ($new.Count) { ($new | ForEach-Object { $_.Motore }) -join ', ' } else { 'nessuno' })" -ForegroundColor Cyan
    Write-Host "  migliorati : $(if ($gained.Count) { ($gained | ForEach-Object { "$($_.Motore) +$($_.Delta)" }) -join ', ' } else { 'nessuno' })" -ForegroundColor Green
    Write-Host "  peggiorati : $(if ($lost.Count) { ($lost | ForEach-Object { "$($_.Motore) $($_.Delta)" }) -join ', ' } else { 'nessuno' })" -ForegroundColor Yellow
    if ($baselineOnly.Count -gt 0) {
        Write-Host "  non sondati: $($baselineOnly -join ', ')" -ForegroundColor DarkGray
    }
}

Write-Host ""
Write-Host "Report : $mdPath"
Write-Host "JSON   : $jsonPath"
Write-Host ""

# Exit code: 1 se nessun probe e' stato parsato, altrimenti 0.
$parsedCount = @($runs | Where-Object { $_.Parsed }).Count
if ($parsedCount -eq 0) { exit 1 }
exit 0
