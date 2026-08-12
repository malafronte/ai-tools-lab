<#
.SYNOPSIS
    Installa o ripara il backend CUDA di Voicebox su Windows (download manuale resumable).

.DESCRIPTION
    Voicebox (https://github.com/jamiepine/voicebox) scarica il backend CUDA come
    due archivi separati da GitHub Releases:

      1. voicebox-server-cuda.tar.gz   -> exe + dipendenze non-NVIDIA
      2. cuda-libs-<LibsVersion>.tar.gz -> runtime NVIDIA (cudart64_12.dll, cublas,
         cudnn, cufft, curand, cusolver, cusparse, nvrtc, nvJitLink)

    Il downloader interno dell'app usa httpx con timeout di 30s e NESSUN resume,
    e cancella il file parziale a ogni errore. Su connessioni instabili verso il
    CDN di GitHub il transfer (~3 GB) fallisce ripetutamente intorno all'80%:
    l'exe viene installato ma mancano le DLL NVIDIA, quindi c10_cuda.dll non
    trova cudart64_12.dll e il backend crasha all'avvio (sezione GPU vuota,
    errore al startup).

    Questo script:
      - scarica i due archivi con curl RESUMABLE (-C - --max-time --speed-time)
        riprovando finche' dimensione + SHA256 combaciano;
      - estrae con il tar nativo di Windows (C:\Windows\System32\tar.exe), non
        quello di Git Bash/MSYS che interpreta "C:" come host remoto;
      - scrive il manifest cuda-libs.json (cosi' l'app non riscarica nulla);
      - e' idempotente e resumable: si puo' rilanciare quante volte si vuole.

.PARAMETER Version
    Tag di release GitHub (default: v0.5.0). Deve coincidere con la versione di
    Voicebox installata (verificabile in Impostazioni -> About oppure nel registro
    di disinstallazione Windows).

.PARAMETER LibsVersion
    Versione delle librerie CUDA (default: cu128-v1, per torch 2.11.0+cu128).

.PARAMETER StagingDir
    Cartella temporanea per i download. Default: $env:TEMP\voicebox-cuda.

.EXAMPLE
    .\Install-VoiceboxCudaBackend.ps1
.EXAMPLE
    .\Install-VoiceboxCudaBackend.ps1 -Version v0.5.0 -LibsVersion cu128-v1
.NOTES
    Verifica finale (opzionale): avviare a mano
    "$env:APPDATA\sh.voicebox.app\backends\cuda\voicebox-server-cuda.exe"
    e cercare nel log la riga "GPU: CUDA (<nome GPU>)" seguita da "Ready".
#>
[CmdletBinding()]
param(
    [string]$Version     = "v0.5.0",
    [string]$LibsVersion = "cu128-v1",
    [string]$StagingDir  = "$env:TEMP\voicebox-cuda"
)

$ErrorActionPreference = "Stop"
try { $PSNativeCommandUseErrorActionPreference = $false } catch {}

$DataDir  = "$env:APPDATA\sh.voicebox.app"
$CudaDir  = Join-Path $DataDir "backends\cuda"
$WinTar   = "$env:SystemRoot\System32\tar.exe"
$Base     = "https://github.com/jamiepine/voicebox/releases/download/$Version"
$Archives = @(
    "voicebox-server-cuda.tar.gz",
    "cuda-libs-$LibsVersion.tar.gz"
)

if (-not (Test-Path $WinTar)) {
    throw "tar nativo di Windows non trovato in $WinTar (richiesto Windows 10 1803+)."
}
if (-not (Get-Command curl.exe -ErrorAction SilentlyContinue)) {
    throw "curl.exe non trovato nel PATH (incluso in Windows 10+)."
}
New-Item -ItemType Directory -Force -Path $StagingDir, $CudaDir | Out-Null

# Chiude Voicebox per evitare lock sui file durante l'estrazione.
Get-Process -ErrorAction SilentlyContinue | Where-Object Name -like "*voicebox*" |
    ForEach-Object {
        Write-Host "Chiusura di $($_.Name) (PID $($_.Id)) per liberare i file..."
        Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue
    }

function Get-ExpectedHash {
    param([string]$Url)
    (Invoke-WebRequest -UseBasicParsing -Uri "$Url.sha256").Content -split '\s+' |
        Select-Object -First 1 | ForEach-Object { $_.Trim().ToLower() }
}

function Get-ExpectedSize {
    param([string]$Url)
    try {
        [int64](Invoke-WebRequest -UseBasicParsing -Uri $Url -Method Head).Headers["Content-Length"]
    } catch { 0 }
}

# --- Fase 1: download resumable con verifica SHA256 ---
foreach ($name in $Archives) {
    $url  = "$Base/$name"
    $dest = Join-Path $StagingDir $name
    $sha  = Get-ExpectedHash $url
    $size = Get-ExpectedSize $url
    if (-not $sha) { throw "Impossibile leggere lo SHA256 di $name (problema di rete?)." }
    Write-Host ""
    Write-Host "=== $name  (attesi $([math]::Round($size/1MB,0)) MB, sha256 $($sha.Substring(0,12))...) ==="

    for ($i = 1; $i -le 300; $i++) {
        if (Test-Path -LiteralPath $dest) {
            $cur = (Get-Item -LiteralPath $dest).Length
            if ($size -gt 0 -and $cur -ge $size) {
                $h = (Get-FileHash -Algorithm SHA256 -LiteralPath $dest).Hash.ToLower()
                if ($h -eq $sha) { Write-Host "OK: $name verificato ($cur bytes)"; break }
                Write-Host "Dimensione corretta ma SHA mismatch: ricomincio da capo."
                Remove-Item -LiteralPath $dest -Force
                continue
            }
            Write-Host ("  tentativo {0} : {1:N1}/{2:N1} MB ({3:N1}%)" -f `
                $i, ($cur/1MB), ($size/1MB), ($cur/$size*100))
        } else {
            Write-Host "  tentativo ${i}: avvio download"
        }

        # -C -       : riprende dal byte gia' scaricato
        # --max-time : nessun tentativo resta appeso piu' di 90s (gestione stall)
        # --speed-*  : abort se < 2000 byte/s per 20s, poi il loop riprende
        try {
            & curl.exe -4 -L -C - --connect-timeout 20 --max-time 90 `
                --speed-time 20 --speed-limit 2000 --retry 3 --retry-all-errors --retry-delay 3 `
                -s -S -o "$dest" "$url" 2>&1 | Out-Host
        } catch {
            Write-Host "  curl: $($_.Exception.Message) - il loop riprendera'."
        }
        Start-Sleep -Seconds 1
    }

    if (-not (Test-Path -LiteralPath $dest) -or
        ((Get-FileHash -Algorithm SHA256 -LiteralPath $dest).Hash.ToLower() -ne $sha)) {
        throw "Verifica SHA256 fallita per $name dopo numerosi tentativi."
    }
}

# --- Fase 2: estrazione con il tar nativo di Windows ---
foreach ($name in $Archives) {
    $dest = Join-Path $StagingDir $name
    Write-Host "Estrazione di $name in $CudaDir ..."
    & $WinTar -xzf "$dest" -C "$CudaDir"
    if ($LASTEXITCODE -ne 0) { throw "Estrazione fallita per $name (tar exit $LASTEXITCODE)." }
}

# --- Fase 3: manifest che dice all'app "librerie CUDA gia' installate" ---
@{ version = $LibsVersion } | ConvertTo-Json |
    Set-Content -Path (Join-Path $CudaDir "cuda-libs.json") -Encoding utf8

Write-Host ""
Write-Host "============================================================"
Write-Host "INSTALLAZIONE COMPLETATA."
Write-Host "Apri Voicebox: la sezione GPU dovrebbe mostrare la NVIDIA GPU"
Write-Host "e non ci sara' piu' l'errore al startup."
Write-Host ""
Write-Host "Verifica rapida (opzionale) - avvia a mano il backend e leggi il log:"
Write-Host "  & `"$CudaDir\voicebox-server-cuda.exe`""
Write-Host "cerca la riga:  GPU: CUDA (<nome GPU>)   ...   Ready"
Write-Host "============================================================"
