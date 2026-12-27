# `colab-strata` — Eseguire Mistral 5 Nano NemoChonk-95B-A7B e modelli Strata su Google Colab

Toolkit pronto all'uso (Windows **PowerShell/CMD** + Linux/macOS **Bash**) per lanciare automaticamente una VM **Google Colab** con GPU, installare e avviare **[Strata](https://github.com/Niko1221/Strata)** (v0.2.44+) con un modello MoE (predefinito: **`nemochonk / GSQ-RCO-IQ3_S` = Mistral 5 Nano `NemoChonk-Nano-95B-A7B` GSQ-RCO IQ3_S**) ed esporre API OpenAI/Anthropic, Web UI e Monitor live in locale tramite **tunnel SSH privato** (`colab ssh --proxy-mode`).

---

## 1. Perché Strata su una Colab `L4` (o `T4 High-RAM`)

Con engine progettati per architetture **MoE** a gerarchia **VRAM → RAM → SSD** come Strata, un modello da **95,2B parametri totali** (`6,7B` attivi per token) può girare con alta qualità anche su GPU Colab accessibili:

| GPU Colab | VRAM | RAM di sistema | Consumo indicativo | Comportamento con `NemoChonk-Nano-95B-A7B GSQ-RCO-IQ3_S` |
| :--- | :---: | :---: | :---: | :--- |
| **`L4`** *(default consigliato)* | **24 GB** *(Ada)* | **~53 GB** | ~1,5–2,0 CU/ora | **Ideale**: trunk compatto (`2,56 GiB`) + pool hot experts in VRAM + embedding (`1,50 GiB`) ed expert restanti in RAM (`33,16 GiB` MoE); Vision su CPU per lasciare la VRAM libera agli expert; Fast Partial-MTP attivo di default (`auto`). |
| **`T4 --high-mem`** *(fallback economico)* | 16 GB *(Turing)* | **~54,8 GB** | ~1,3–1,7 CU/ora | Ottima alternativa se `L4` risponde `HTTP 503`: i `~54,8 GB` di RAM ospitano gli expert freddi con zero o minimo swap su SSD; DMTP-5 resta spento di default (`auto`) su Turing. |
| **`A100` / `G4` / `H100`** | 40–96 GB | 83–160+ GB | Più elevato | Consigliata per `Ultra` (`47,22 GiB`), contesti molto ampi (fino a 1M) o Vision eseguita direttamente su GPU (`≥40 GB` di default). |

---

## 2. Architettura del flusso

```mermaid
sequenceDiagram
    participant PC as PC Locale (127.0.0.1:8081)
    participant CLI as colab-strata (.ps1 / .sh)
    participant VM as VM Colab (L4 o T4 High-RAM)
    participant STR as Strata Terminal / strata-nemochonk

    PC->>CLI: colab-strata
    CLI->>VM: colab new -s strata --gpu L4
    CLI->>VM: colab exec --timeout 0 (install.sh, run-defaults.json aliases=["active"], strata launch)
    VM->>STR: Scarica engine firmato + modello GSQ-RCO-IQ3_S e attende /health == 200
    CLI->>VM: ssh -N -L 8081:127.0.0.1:8081 (ProxyCommand colab ssh)
    PC->>STR: OpenCode / Claude Code / Codex / Browser (:8081)
    Note over PC,VM: Con Ctrl+C (senza -KeepOnExit) esegue automaticamente colab stop -s strata
```

Strata espone **API OpenAI** (`/v1/chat/completions`, `/v1/responses`, `/v1/models`), **API Anthropic** (`/v1/messages`), **Web UI**, **Monitor**, `/health` e `/v1/telemetry` sulla **stessa porta `8081`** (usata al posto di `8080` perché sulle VM Google Colab la `8080` è occupata nativamente dal proxy interno `node`), così il tunnel SSH inoltra una sola porta e non entra in conflitto con `colab-colibri` (`8000` / `8790`).

---

## 3. Prerequisiti

1. **`uv`** e **`google-colab-cli` (`>= 0.8.1`)**:
   ```bash
   uv tool install google-colab-cli
   colab usage    # primo accesso OAuth2 + verifica crediti
   ```
2. **Client OpenSSH** e una **chiave SSH** locale (es. `~/.ssh/id_ed25519` — creabile con `ssh-keygen -t ed25519`).
3. **Account Google Colab** con Compute Units (o tier con accesso a GPU `L4` / `T4`).

---

## 4. Quick Start

### Windows (PowerShell)
1. Installa i comandi `colab-strata` nel tuo `PATH` utente (`%USERPROFILE%\.local\bin`):
   ```powershell
   .\colab-strata\scripts\install.ps1
   ```
   *(Se PowerShell 5.1 blocca `install.ps1` per firma digitale / Mark-of-the-Web, sblocca prima i file o lancialo con `-ExecutionPolicy Bypass`:)*
   ```powershell
   Unblock-File .\colab-strata\scripts\*.ps1
   # oppure:
   powershell -NoProfile -ExecutionPolicy Bypass -File .\colab-strata\scripts\install.ps1
   ```
2. Avvia la configurazione consigliata (**`L4`**, 128K context, `nemochonk / GSQ-RCO-IQ3_S`):
   ```powershell
   colab-strata
   ```
3. Se `L4` non è temporaneamente disponibile (`HTTP 503`), usa subito la **`T4 High-RAM`**:
   ```powershell
   colab-strata -Gpu T4 -HighMem
   ```

### Linux / macOS (Bash)
```bash
chmod +x ./colab-strata/scripts/colab-strata.sh

# Default: L4 + Mistral 5 Nano NemoChonk-Nano-95B-A7B GSQ-RCO-IQ3_S
./colab-strata/scripts/colab-strata.sh

# Fallback economico su T4 High-RAM
./colab-strata/scripts/colab-strata.sh --gpu T4 --high-mem
```

---

## 5. Sottocomandi e parametri principali

*(Nella versione Bash usare i flag equivalenti con trattini minuscoli, es. `--gpu`, `--high-mem`, `--family`, `--model`, `--ctx`, `--vision`, `--mtp`, `--kv`, `--parallel`, `--source-build`, `--no-tunnel`, `--keep-on-exit`, `--dry-run`; vedi `--help`.)*

| Sottocomando | Funzione |
| :--- | :--- |
| `colab-strata` *(o `up`)* | Crea la VM (con retry visibili e fallback opzionale), installa Strata Terminal, avvia il modello e apre il tunnel SSH. |
| `colab-strata attach` | Aggancia una VM Colab già attiva (es. avviata dal browser web `[?]`) a una sessione locale `colab-cli`. |
| `colab-strata status` | Mostra stato VM Colab, `strata launch --status`, `strata status` e risposta di `/health`. |
| `colab-strata tunnel` | Riapre solo il tunnel SSH verso una sessione già attiva. |
| `colab-strata logs` | Mostra le ultime righe del log più recente di Strata (`-Lines 50` default). |
| `colab-strata models` | Elenca i principali modelli supportati dal catalogo rapido Strata. |
| `colab-strata sync-opencode` | Crea o aggiorna `colab-strata/active` in `~/.config/opencode/opencode.json`. |
| `colab-strata sync-codex-router` | Registra/aggiorna `colab-strata/active` in `codex-router` (`~/.codex/codex-router/user-models.json`), disponibile in PowerShell e Bash. |
| `colab-strata cache` | Elenca gli archivi `.tar.xz` della build cache CUDA locale (`-SourceBuild`) o li rimuove con `-ClearCache` / `--clear-cache`. |
| `colab-strata usage` | Mostra il consumo di *compute units* di oggi, degli ultimi giorni e per singola sessione leggendo il registro locale `usage-log.jsonl`. |
| `colab-strata watch` | Monitora live VM, GPU, RAM/disco, fase corrente (`INSTALLING_STRATA`, `BUILDING_CUDA`, `DOWNLOADING_MODEL`, `LOADING_MODEL`, `READY`), stato tunnel locale e ultime righe di log. |
| `colab-strata stop` | Ferma Strata (`strata launch --stop`) e rilascia la VM Colab (`colab stop -s <Session>`). |

| Parametro (PowerShell) | Default | Descrizione |
| :--- | :--- | :--- |
| `-Gpu` | `L4` | Acceleratore Colab (`T4`, `L4`, `G4`, `H100`, `A100`, `CPU`). |
| `-Tpu` | `""` | Eventuale TPU (`v5e1`, `v6e1`); prevale su `-Gpu`. |
| `-HighMem` | `false` | Richiede profilo High-RAM (fondamentale su `T4`, utile su `A100`; `L4` ha già ~53 GB RAM). |
| `-Family` | `nemochonk` | Famiglia modello nel catalogo Strata (`nemochonk`, `qwen4-35b-a3b`, `qwen`, `coder`, `qwen36`, `inkling-2-mini`, ecc.). |
| `-Model` | `GSQ-RCO-IQ3_S` | Build/quantizzazione del modello. Accetta anche la sintassi `family/model` (es. `qwen/IQ3_XXS`). |
| `-HfRepo` / `-HfFile` | `""` | Override con un file GGUF custom su Hugging Face (`strata launch --model-path`). |
| `-Backend` | `auto` | Backend GPU Strata (`auto`, `nvidia`, `cuda` → `nvidia`, `amd`, `intel`). |
| `-Vision` | `auto` | Lettura immagini (`auto`, `on`, `off`, `cpu`, `gpu`). In `auto`, NemoChonk usa CPU su GPU ≤32 GB e GPU su ≥40 GB. |
| `-Mtp` | `auto` | Draft layer DMTP-5/MTP (`auto`, `on`, `off`). |
| `-Kv` | `""` | Formato KV cache (`bf16`, `q8_0`, `q4_0`, `int8`, `fp8`, `fp16`, `k8v4`, `k8v8`). |
| `-Parallel` | `0` | Richieste parallele `1..64` (`0` = default Strata; su NemoChonk è `1`). |
| `-SourceBuild` | `false` | Compila il motore da sorgente (`Niko1221/Strata`) con cache binaria locale `.tar.xz` invece dei pacchetti firmati precompilati. |
| `-Ctx` | `131072` | Context window in token (`131072` = 128K; `0` = automatica; NemoChonk supporta fino a `1048576` / 1M). |
| `-LocalPort` / `-RemotePort` | `8081` | Porta locale e remota unica per API OpenAI/Anthropic, Web UI e Monitor (la `8080` è occupata dal proxy interno di Google Colab). |
| `-ServeModelId` | `active` | Alias stabile esposto in `run-defaults.json` (`aliases: ["active"]`). |
| `-Session` | `strata` | Nome della sessione Colab (e del preset salvato da `strata launch`). |
| `-ReuseSession` | `false` | Salta `colab new` e riutilizza la sessione esistente. |
| `-Attach` | `false` | Aggancia una VM Colab già attiva (es. avviata dal browser) senza spegnerla su `Ctrl+C`. |
| `-Endpoint` | `""` | Endpoint specifico (es. `gpu-l4-...`) da agganciare con `attach`/`-Attach`. |
| `-AllocRetries` | `4` | Retry automatici visibili su errori temporanei (`502/503/504`/timeout). |
| `-AllocRetryDelaySec` | `15` | Attesa base in secondi tra i tentativi di allocazione (backoff fino a `60s`). |
| `-FallbackGpu` | `""` | GPU di ripiego se la primaria esaurisce i tentativi (es. `T4`, con `--high-mem` automatico su `T4`). |
| `-FallbackHighMem` | `false` | Richiede profilo High-RAM anche sulla GPU di fallback (`T4` lo abilita automaticamente). |
| `-NoTunnel` | `false` | Avvia Strata sulla VM e restituisce subito il prompt senza aprire il tunnel. |
| `-KeepOnExit` | `false` | Chiudendo il tunnel con `Ctrl+C`, mantiene accesa la VM Colab. |
| `-SyncOpenCode` | `false` | *(PowerShell)* Crea/aggiorna automaticamente `colab-strata/active` in `opencode.json`. |
| `-Efforts` | *(auto)* | Lista livelli reasoning (`off,low,high,max` per `nemochonk`; `off,low,high,xhigh` per `qwen4*`; `off,low,medium,high,xhigh` per altri). |
| `-ReloadOpenCode` | `false` | *(PowerShell)* Esegue `opencode reload` dopo `-SyncOpenCode`. |
| `-SyncCodexRouter` | `false` | Aggiorna `colab-strata/active` in `codex-router` (`user-models.json`). |
| `-RestartCodexRouter` | `false` | Ripubblica il catalogo e riavvia il servizio `codex-router` dopo `-SyncCodexRouter`. |
| `-NoBuildCache` | `false` | Disabilita la cache binaria locale (solo con `-SourceBuild`). |
| `-RebuildCache` | `false` | Forza la compilazione pulita su VM e aggiorna la cache locale (solo con `-SourceBuild`). |
| `-BuildCacheDir` | *(locale)* | Directory degli archivi `.tar.xz` (`%LOCALAPPDATA%\colab-strata\build-cache` su Windows, `~/.cache/colab-strata/build-cache` su Linux/macOS). |
| `-ClearCache` | `false` | Usato con `cache` per svuotare gli archivi salvati localmente. |
| `-Days` | `7` | Finestra in giorni per `colab-strata usage`. |
| `-Today` | `false` | Mostra solo il consumo di oggi e le sessioni odierne in `usage`. |
| `-NoFetch` | `false` | Con `usage`, legge il solo registro locale senza interrogare `colab usage` live. |
| `-UsageLogPath` | *(locale)* | Percorso del registro JSONL (`%LOCALAPPDATA%\colab-strata\usage-log.jsonl` su Windows, `~/.local/state/colab-strata/usage-log.jsonl` su Linux/macOS). |
| `-IntervalSec` | `5` | Intervallo di aggiornamento in secondi per `colab-strata watch` (minimo `2`). |
| `-Once` | `false` | Con `watch`, esegue una sola rilevazione ed esce. |
| `-NoClear` | `false` | Con `watch`, non pulisce lo schermo tra un aggiornamento e il successivo. |
| `-DryRun` | `false` | Stampa i comandi senza allocare VM né interrogare `colab usage`. |

---

## 6. Le 3 modalità di gestione del tunnel e della VM

| Modalità | Apre subito il tunnel? | Cosa succede con `Ctrl+C` | Quando usarla |
| :--- | :---: | :--- | :--- |
| `colab-strata` | Sì | **Spegne la VM** automaticamente | Sessione singola senza rischio di dimenticare la VM accesa. |
| `colab-strata -KeepOnExit` | Sì | Chiude solo il tunnel (**VM resta accesa**) | Vuoi partire subito collegato ma mantenere il modello caldo se cade SSH. |
| `colab-strata -NoTunnel` | No | *(tunnel aperto a parte con `colab-strata tunnel`)* | Vuoi fare setup/download e riavere subito il terminale libero. |

> **Importante**: con `-KeepOnExit` o `-NoTunnel`, la VM continua a consumare *compute units* finché non esegui `colab-strata stop`.

---

## 7. Collegare OpenCode, Claude Code, Codex e Browser

1. **Browser Web UI & Monitor**: apri `http://127.0.0.1:8081/`.
2. **OpenCode v2**: copia [`opencode.provider.example.json`](opencode.provider.example.json) sotto `"providers"` in `~/.config/opencode/opencode.json` (oppure usa `colab-strata sync-opencode`, che lo inserisce o aggiorna automaticamente) e seleziona **`colab-strata/active`**.
   - Varianti di reasoning effort per **NemoChonk-Nano-95B-A7B**: **`off`**, **`low`**, **`high`** (default) e **`max`**.
3. **Claude Code (endpoint Anthropic `/v1/messages`)**:
   ```powershell
   $env:ANTHROPIC_BASE_URL = "http://127.0.0.1:8081"
   $env:ANTHROPIC_AUTH_TOKEN = "strata-local"
   $env:ANTHROPIC_MODEL = "active"
   $env:CLAUDE_CODE_MAX_CONTEXT_TOKENS = "131072"
   $env:CLAUDE_CODE_MAX_OUTPUT_TOKENS = "16384"
   claude
   ```
4. **Codex tramite `codex-router` (`colab-strata/active`)**:
   - File di riferimento pubblico: [`codex-router.example.json`](codex-router.example.json).
   - **Configurazione automatica**:
     ```powershell
     # Windows PowerShell
     colab-strata sync-codex-router -RestartCodexRouter
     ```
     ```bash
     # Linux / macOS (Bash)
     ./colab-strata.sh sync-codex-router --restart-codex-router
     ```
5. **Antigravity tramite `opencode-orchestrator`**: con il tunnel aperto e `opencode.json` configurato, puoi usare `provider="colab-strata"` e `reasoning_effort="low"|"high"|"max"`.

---

## 8. Dettagli tecnici gestiti automaticamente

- **Release firmate precompilate (default)**: installa `Strata Terminal` via `install.sh` ufficiale; al lancio `strata launch` scarica automaticamente l'engine `strata-nemochonk` firmato per la GPU rilevata (nessuna attesa per compilazione `nvcc`).
- **Compilazione da sorgente + cache binaria (`-SourceBuild`)**: opzionale; compila `engine/src/nemochonk` (o `engine`) con CMake/Ninja/CUDA, salva gli artefatti in `.tar.xz` con verifica SHA-256 (chunking automatico oltre `6 MB`) e li registra tramite `strata components add-build`.
- **Alias stabile `run-defaults.json`**: aggiorna `~/.config/strata/run-defaults.json` aggiungendo `SERVE_MODEL_ID` (default `"active"`) in `"aliases"` e impostando `"anthropic_thinking": "on_request"` (se assente), così i client esterni usano sempre `active` anche cambiando modello.
- **Timeout zero + streaming live + protezione VM**: esegue `colab exec --timeout 0` con output in streaming; se il tunnel SSH termina con errore (`exit code != 0`), la VM resta accesa per non perdere il modello scaricato (`colab-strata tunnel` per ricollegarsi, `colab-strata stop` per rilasciarla).
- **`-DryRun` senza effetti collaterali**: non invoca `colab usage` e non scrive in `usage-log.jsonl`.

Per esempi completi passo-passo vedi [`casi-d-uso.md`](casi-d-uso.md).
