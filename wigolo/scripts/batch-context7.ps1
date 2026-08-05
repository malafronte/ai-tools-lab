# Benchmark dedicato "coding docs": wigolo (search+fetch) vs Context7 (get docs)
# 5 domande di documentazione di librerie, metriche: tempo, rilevanza, freschezza.
# Esecuzione: powershell -ExecutionPolicy Bypass -File ..\scripts\batch-context7.ps1 (workdir: wigolo/node-test)
# Richiede: $env:CONTEXT7_API_KEY (mai hardcoded), node (wigolo locale), curl.
# Endpoint REST (da @upstash/context7-mcp v3.2.5): GET {base}/api/v2/libs/search e /api/v2/context, header Authorization: Bearer.

$ErrorActionPreference = "Continue"
$key = $env:CONTEXT7_API_KEY
if (-not $key) { echo "ERRORE: imposta \$env:CONTEXT7_API_KEY"; exit 1 }
$BATCH = "C:\Users\genna\source\repos\ai-tools-lab\wigolo\output\batch-2026-08-05\context7-docs-benchmark"
New-Item -ItemType Directory -Force -Path $BATCH | Out-Null
$WIG = "C:\Users\genna\source\repos\ai-tools-lab\wigolo\node-test\node_modules\wigolo\dist\index.js"

$docs = @(
  @("D1", "Flask routing with URL decorators and URL variables", "Flask"),
  @("D2", "sqlite-vec vector search virtual tables usage", "sqlite-vec"),
  @("D3", "FastAPI dependency injection with Depends", "FastAPI"),
  @("D4", "python-docx create and modify tables", "python-docx"),
  @("D5", "Playwright Python locators and assertions", "playwright")
)

foreach ($d in $docs) {
    $tag = $d[0]; $query = $d[1]; $lib = $d[2]
    $dir = "$BATCH\query-$tag-search"
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    echo "== $tag ($lib): $query =="

    # --- Context7: resolve ---
    $enc = [uri]::EscapeDataString($query); $encLib = [uri]::EscapeDataString($lib)
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    curl.exe -s --max-time 40 -H "Authorization: Bearer $key" "https://context7.com/api/v2/libs/search?query=$enc&libraryName=$encLib" -o "$dir\context7-resolve.json"
    $sw.Stop()
    echo "  context7 resolve: $([math]::Round($sw.Elapsed.TotalSeconds,1))s"
    $libId = $null
    try { $rj = Get-Content "$dir\context7-resolve.json" -Raw | ConvertFrom-Json; $libId = $rj.results[0].id } catch {}
    echo "  libraryId: $libId"

    # --- Context7: docs ---
    if ($libId) {
        $sw2 = [System.Diagnostics.Stopwatch]::StartNew()
        curl.exe -s --max-time 60 -H "Authorization: Bearer $key" "https://context7.com/api/v2/context?query=$enc&libraryId=$([uri]::EscapeDataString($libId))" -o "$dir\context7-docs.json"
        $sw2.Stop()
        echo "  context7 docs: $([math]::Round($sw2.Elapsed.TotalSeconds,1))s bytes=$((Get-Item "$dir\context7-docs.json" -ErrorAction SilentlyContinue).Length)"
    } else {
        echo "  context7 docs: SKIPPED (nessun libraryId)"
    }
}
echo "=== BATCH-CONTEXT7 COMPLETO ==="

