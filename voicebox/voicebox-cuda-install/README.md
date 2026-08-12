# Voicebox — Installazione / riparazione manuale del backend CUDA su Windows

Questa guida e lo script `Install-VoiceboxCudaBackend.ps1` servono a installare o
riparare il **backend CUDA di Voicebox** quando il downloader interno dell'app
non riesce a completare il download (sintomo tipico: il download si interrompe
sempre intorno all'80%, la sezione GPU nell'app resta vuota e al startup compare
un errore).

---

## 1. Il problema (causa root)

Voicebox (`https://github.com/jamiepine/voicebox`) scarica il backend CUDA come
**due archivi separati** da GitHub Releases (vedi `backend/services/cuda.py`
nel repo):

| Archivio | Contenuto | Dimensione (v0.5.0) |
|---|---|---|
| `voicebox-server-cuda.tar.gz` | exe `voicebox-server-cuda.exe` + dipendenze non-NVIDIA | ~987 MB |
| `cuda-libs-cu128-v1.tar.gz` | **runtime NVIDIA** (`cudart64_12.dll`, `cublas`, `cudnn`, `cufft`, `curand`, `cusolver`, `cusparse`, `nvrtc`, `nvJitLink`) | ~1,97 GB |

Il downloader interno dell'app usa `httpx` con **timeout di 30 secondi e nessun
resume**, e in caso di errore **cancella il file parziale**. Su connessioni
instabili verso il CDN di GitHub (`release-assets.githubusercontent.com`) il
transfer da ~3 GB si blocca ripetutamente: il primo archivio viene installato,
ma il secondo (le librerie NVIDIA) non arriva mai.

**Effetto a runtime:** l'exe c'è ma mancano le DLL NVIDIA, quindi quando
`torch_cuda.dll`/`c10_cuda.dll` provano a caricarsi, non trovano
`cudart64_12.dll` e il backend crasha all'import di PyTorch:

```
OSError: [WinError 126] The specified module could not be found.
Error loading "...\torch\lib\c10_cuda.dll" or one of its dependencies.
```

Il frontend non riceve più lo stato della GPU → **sezione GPU vuota + errore al
startup**.

---

## 2. La soluzione

Scaricare i due archivi con **curl resumable** (`-C -` + `--max-time` +
`--speed-time`, che non ha il timeout di 30s di httpx e riprende automaticamente
dopo ogni stall), verificarne lo SHA256, estrarli con il **tar nativo di
Windows** e scrivere il manifest `cuda-libs.json` così l'app considera il
backend già installato e non tenta più il riscarico.

Tutto questo è automatizzato nello script `Install-VoiceboxCudaBackend.ps1`.

---

## 3. Prerequisiti

- Voicebox **già installato** (il backend va nella cartella dati dell'app:
  `%APPDATA%\sh.voicebox.app\backends\cuda`).
- **curl.exe** e **`C:\Windows\System32\tar.exe`** (entrambi inclusi in Windows
  10 1803+ / Windows 11).
- Connessione a `github.com` (lo script gestisce stall e resume, quindi anche su
  linee instabili prima o poi finisce).
- Circa **3 GB liberi** nel disco di sistema (temporaneamente, in `%TEMP%`).

---

## 4. Uso dello script

Apri **PowerShell** (non serve amministratore) e lancia:

```powershell
# dalla cartella voicebox-cuda-install
.\Install-VoiceboxCudaBackend.ps1
```

Parametri opzionali (default per Voicebox v0.5.0 + torch cu128):

```powershell
.\Install-VoiceboxCudaBackend.ps1 -Version v0.5.0 -LibsVersion cu128-v1
```

Cosa fa lo script:
1. chiude Voicebox (per evitare lock sui file);
2. per ciascun archivio: legge lo SHA256 dal file `.sha256` della release,
   scarica con curl riprendendo a ogni stall finché dimensione + SHA256
   combaciano;
3. estrae entrambi gli archivi nella cartella backend con il tar nativo Windows;
4. scrive `cuda-libs.json` con `{"version": "cu128-v1"}`.

È **idempotente e resumable**: si può rilanciare tutte le volte necessarie; i
byte già scaricati non vengono rifatti.

Se necessario, lo script può girare in background per ore:

```powershell
Start-Process powershell -ArgumentList "-NoProfile","-ExecutionPolicy","Bypass","-File",".\Install-VoiceboxCudaBackend.ps1" -WindowStyle Hidden
```

---

## 5. Verifica del risultato

Al termine, apri Voicebox: la **sezione GPU** dovrebbe mostrare la scheda NVIDIA
(e.g. `NVIDIA GeForce RTX 4060`) e l'errore al startup non deve comparire più.

Verifica rapida del backend da terminale (opzionale):

```powershell
$exe = "$env:APPDATA\sh.voicebox.app\backends\cuda\voicebox-server-cuda.exe"
& $exe
```

Nel log devono comparire le righe:

```
Backend variant: CUDA
Backend: PYTORCH
GPU: CUDA (NVIDIA GeForce RTX 4060 ...)     # la tua GPU
Ready
```

Verifica che le DLL NVIDIA siano presenti:

```powershell
ls "$env:APPDATA\sh.voicebox.app\backends\cuda\_internal\torch\lib" |
  ? { $_.Name -match 'cudart64|cublas|cudnn|nvrtc|cufft|curand|cusolver|cusparse|nvJit' }
```

---

## 6. Comandi manuali (fallback, senza script)

Se si vuole fare a mano, per la release **v0.5.0** gli URL e gli SHA256 sono:

| File | URL | SHA256 |
|---|---|---|
| Server core | `https://github.com/jamiepine/voicebox/releases/download/v0.5.0/voicebox-server-cuda.tar.gz` | `976b99e0e818ecd620b4a9a421cc6b8fced6153902d0e41f6dd254f6e5d94db4` |
| Librerie CUDA | `https://github.com/jamiepine/voicebox/releases/download/v0.5.0/cuda-libs-cu128-v1.tar.gz` | `df83ae5aa2e482af999152be5c84e5e305de15e9cea860af7dea75f18fafa663` |

```powershell
$Base    = "https://github.com/jamiepine/voicebox/releases/download/v0.5.0"
$Stage   = "$env:TEMP\voicebox-cuda"
$CudaDir = "$env:APPDATA\sh.voicebox.app\backends\cuda"
New-Item -ItemType Directory -Force -Path $Stage, $CudaDir | Out-Null

# 1) download resumable (ripeti finché SHA coincide; -C - riprende)
curl.exe -L -C - --max-time 90 --speed-time 20 --speed-limit 2000 -o "$Stage\voicebox-server-cuda.tar.gz" "$Base/voicebox-server-cuda.tar.gz"
curl.exe -L -C - --max-time 90 --speed-time 20 --speed-limit 2000 -o "$Stage\cuda-libs-cu128-v1.tar.gz"  "$Base/cuda-libs-cu128-v1.tar.gz"

# 2) verifica SHA256
(Get-FileHash "$Stage\voicebox-server-cuda.tar.gz" -Algorithm SHA256).Hash
# atteso: 976B99E0...D94DB4  (maiuscolo)
(Get-FileHash "$Stage\cuda-libs-cu128-v1.tar.gz" -Algorithm SHA256).Hash
# atteso: DF83AE5A...FA663

# 3) estrazione con il tar NATIVO di Windows (NON quello di Git Bash)
C:\Windows\System32\tar.exe -xzf "$Stage\voicebox-server-cuda.tar.gz" -C "$CudaDir"
C:\Windows\System32\tar.exe -xzf "$Stage\cuda-libs-cu128-v1.tar.gz"   -C "$CudaDir"

# 4) manifest
'{"version": "cu128-v1"}' | Set-Content "$CudaDir\cuda-libs.json" -Encoding utf8
```

---

## 7. Gotcha importanti

- **Tar sbagliato nel PATH.** Se in PowerShell `tar.exe` risolve sul tar di
  Git Bash/MSYS (`/usr/bin/tar`), l'estrazione fallisce con
  `Cannot connect to C: resolve failed` perché interpreta `C:` come un host
  remoto. Usare sempre il percorso completo `C:\Windows\System32\tar.exe`.
- **Niente resume nell'app.** È inutile ritentare il download dal pulsante
  dell'app: riparte sempre da zero e su linee instabili fallisce allo stesso
  modo. Usare curl resumable (lo script).
- **Non cancellare `cuda-libs.json`.** Senza quel manifest (o con una versione
  diversa), l'app all'avvio ritiene le librerie CUDA mancanti/vecchie e cerca di
  riscaricarle.
- **Stessa versione app/release.** L'archivio `voicebox-server-cuda.tar.gz` è
  versionato con l'app: usare il tag corrispondente alla propria versione di
  Voicebox (`-Version <tag>`). L'archivio `cuda-libs-*.tar.gz` è versionato a sé
  (`-LibsVersion`).

---

## 8. Disinstallazione / pulizia

Per rimuovere il backend CUDA (l'app tornerà al backend CPU):

```powershell
Remove-Item "$env:APPDATA\sh.voicebox.app\backends\cuda" -Recurse -Force
```

Per liberare i ~3 GB dei download temporanei:

```powershell
Remove-Item "$env:TEMP\voicebox-cuda" -Recurse -Force -ErrorAction SilentlyContinue
```

I dati utente (profili voce, capture, generazioni, DB) sono in cartelle separate
e **non vengono toccati** da queste operazioni.

---

## 9. Riferimenti

- Repo: `https://github.com/jamiepine/voicebox`
- Logica di download backend: `backend/services/cuda.py`
- Packaging: `scripts/package_cuda.py`
- Release usata in questi esempi: `v0.5.0` (torch `2.11.0+cu128`, libs `cu128-v1`)
