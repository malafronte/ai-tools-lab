# Script batch di test dei 10 tool wigolo (C2) + cache (C6) + limiti (C7)
# Invoca direttamente il CLI locale (node <abs>\node_modules\wigolo\dist\index.js)
# per evitare la risoluzione npx (che in contesto Start-Job usava la cache globale).
# Esecuzione: powershell -ExecutionPolicy Bypass -File ..\scripts\batch-tools.ps1  (workdir: wigolo/node-test)

$ErrorActionPreference = "Continue"
$BATCH = "..\output\batch-2026-08-05"
$RAW = "$BATCH\raw"
$WIG = "C:\Users\genna\source\repos\ai-tools-lab\wigolo\node-test\node_modules\wigolo\dist\index.js"
New-Item -ItemType Directory -Force -Path $RAW | Out-Null

function Run-Test {
    param([string]$Name, [string]$CmdLine, [int]$TimeoutSec = 240)
    $out = "$RAW\$Name.txt"
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $job = Start-Job -ArgumentList $WIG, $CmdLine { param($w, $c) iex "node $w $c" 2>&1 }
    if (-not (Wait-Job $job -Timeout $TimeoutSec)) {
        Stop-Job $job -ErrorAction SilentlyContinue
        "TIMEOUT oltre ${TimeoutSec}s" | Tee-Object -FilePath $out
        $status = "TIMEOUT"
    } else {
        $jobOutput = Receive-Job $job
        $jobOutput | Tee-Object -FilePath $out
        $status = "OK"
    }
    Remove-Job $job -Force -ErrorAction SilentlyContinue
    $sw.Stop()
    $dur = [math]::Round($sw.Elapsed.TotalSeconds, 1)
    Add-Content $out "`n=== $Name DURATION: $dur s ==="
    Write-Host "$Name => $status, $dur s"
}

# --- fetch ---
Run-Test "10-fetch-example" "fetch https://example.com --json" 180
Run-Test "11-fetch-flask-docs" "fetch https://flask.palletsprojects.com/en/stable/ --json" 180

# --- crawl ---
Run-Test "12-crawl-map-example" "crawl https://example.com --strategy=map --json" 180
Run-Test "13-crawl-flask" "crawl https://flask.palletsprojects.com --max-pages=5 --max-depth=1 --json" 300

# --- extract ---
Run-Test "14-extract-article-wikipedia" "extract ""https://en.wikipedia.org/wiki/Flask_(web_framework)"" --named-schema=Article --json" 180
Run-Test "15-extract-metadata-flask" "extract https://flask.palletsprojects.com/en/stable/ --mode=metadata --json" 180
Run-Test "16-extract-tables-flask" "extract https://flask.palletsprojects.com/en/stable/ --mode=tables --json" 180

# --- cache ---
Run-Test "17-cache-search-fts" "cache search ""flask latest version"" --mode=fts --json" 120
Run-Test "18-cache-search-hybrid" "cache search ""flask latest version"" --mode=hybrid --json" 120
Run-Test "19-cache-stats" "cache stats" 120

# --- find_similar ---
Run-Test "20-find-similar-url" "find-similar https://flask.palletsprojects.com/en/stable/ --max-results=5 --json" 240
Run-Test "21-find-similar-concept" "find-similar --concept=""python web framework flask"" --max-results=5 --json" 240

# --- diff (la pagina changes e' gia' in cache da search) ---
Run-Test "22-diff-cached" "diff https://flask.palletsprojects.com/en/stable/changes/ --output=summary --json" 180
Run-Test "23-diff-inline" "diff --old=""hello world"" --new=""hello brave world"" --output=summary --json" 60

# --- watch (register + run one-shot + list + rm) ---
Run-Test "24-watch-add" "watch add https://example.com --interval-seconds=60 --json" 120
$wid = "0"
if (Test-Path "$RAW\24-watch-add.txt") {
    $wraw = Get-Content "$RAW\24-watch-add.txt" -Raw
    $m = [regex]::Match($wraw, '"id":\s*"?(\d+)"?')
    if ($m.Success) { $wid = $m.Groups[1].Value }
}
Write-Host "watch id = $wid"
Run-Test "25-watch-run" "watch run $wid --json" 180
Run-Test "26-watch-list" "watch list --json" 60
Run-Test "27-watch-rm" "watch rm $wid --json" 60

Write-Host "=== BATCH-TOOLS COMPLETO ==="
