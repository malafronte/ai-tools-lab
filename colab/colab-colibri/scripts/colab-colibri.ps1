param(
    [Parameter(Position = 0)]
    [ValidateSet('up', 'attach', 'status', 'tunnel', 'logs', 'models', 'stop', 'sync-opencode', 'sync-codex-router')]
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
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'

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
            $loaded = $existingJson | ConvertFrom-Json -AsHashtable
            if ($loaded) {
                foreach ($k in $loaded.Keys) {
                    $storeMap[$k] = $loaded[$k]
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

function New-ColibriSetupScript {
    $pyTemplate = @'
import json
import os
import subprocess
import sys
import time
from pathlib import Path

MODEL = os.environ.get("COLIBRI_MODEL", "qwen4-35b-iq3")
HF_REPO = os.environ.get("COLIBRI_HF_REPO", "").strip()
HF_FILE = os.environ.get("COLIBRI_HF_FILE", "").strip()
BACKEND = os.environ.get("COLIBRI_BACKEND", "auto")
CTX = int(os.environ.get("COLIBRI_CTX", "0") or "0")
REMOTE_PORT = int(os.environ.get("COLIBRI_REMOTE_PORT", "8000") or "8000")
SERVE_MODEL_ID = os.environ.get("COLIBRI_SERVE_MODEL_ID", "active").strip()

if SERVE_MODEL_ID:
    os.environ["COLI_MODEL_ID"] = SERVE_MODEL_ID

COLIBRI_DIR = Path("/content/colibri")
MODELS_DIR = Path("/content/colibri-models")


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

rp_path = COLIBRI_DIR / "c" / "resource_plan.py"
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
    $umDoc2 = $umRaw2 | ConvertFrom-Json -AsHashtable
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

    $targetModel.displayName = "Colab Colibri ($ServeModelId)"
    $targetModel.description = "Dynamic model served via colab-colibri SSH tunnel on $baseUrl (default: Qwen4-35B-A3B 256K)."
    $targetModel.contextWindow = $ctxTokens
    $targetModel.autoCompact = $autoCompact
    $targetModel.defaultEffort = $defaultEffort
    $targetModel.reasoningLevels = $reasoningLevels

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

$colabExe = if ($Action -notin @('sync-opencode', 'sync-codex-router')) { Resolve-ToolPath 'colab' } else { '' }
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
            break
        }
        try {
            Invoke-RemoteColiCommand -ColabExe $colabExe -RemoteShellCmd 'python3 /content/colibri/c/coli stop' 2>$null | Out-Null
        } catch {
        }
        & $colabExe stop -s $Session
        exit $LASTEXITCODE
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
            Write-Host "[DryRun] $colabExe exec -s $Session --timeout 0 --env COLIBRI_MODEL=$modelLabel --env COLIBRI_BACKEND=$Backend --env COLIBRI_CTX=$Ctx --env COLIBRI_REMOTE_PORT=$RemotePort --env COLIBRI_SERVE_MODEL_ID=$ServeModelId -f <setup_colibri.py>"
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

        if ($Attach) {
            Attach-ColabSession -ColabExe $colabExe
        } elseif (-not $ReuseSession) {
            $allocated = Invoke-ColabNewWithRetry -ColabExe $colabExe -TargetGpu $Gpu -TargetTpu $Tpu -UseHighMem $HighMem.IsPresent
            if (-not $allocated -and $FallbackGpu -and $FallbackGpu -ne $Gpu -and -not $Tpu) {
                $fbHighMem = $FallbackHighMem.IsPresent -or ($FallbackGpu -eq 'T4')
                $fbNote = if ($fbHighMem) { ' (--high-mem attivo)' } else { '' }
                Write-Host "[colab-colibri] $Gpu non disponibile dopo $($AllocRetries + 1) tentativi. Avvio fallback automatico su $FallbackGpu$fbNote..." -ForegroundColor Yellow
                $allocated = Invoke-ColabNewWithRetry -ColabExe $colabExe -TargetGpu $FallbackGpu -TargetTpu '' -UseHighMem $fbHighMem
            }
            if (-not $allocated) {
                throw "Allocazione VM fallita dopo tutti i tentativi configurati."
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
            & $colabExe @execArray
            if ($LASTEXITCODE -ne 0) {
                throw "Setup Colibri fallito (exit code $LASTEXITCODE)."
            }
        } finally {
            if (Test-Path -LiteralPath $tempPy) {
                Remove-Item -LiteralPath $tempPy -Force -ErrorAction SilentlyContinue
            }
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
            }
        }
        break
    }
}
