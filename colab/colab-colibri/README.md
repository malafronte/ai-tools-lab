# `colab-colibri` — Eseguire Qwen4-35B-A3B e MoE locali su Google Colab

Toolkit pronto all'uso (Windows **PowerShell/CMD** + Linux/macOS **Bash**) per lanciare automaticamente una VM **Google Colab** con GPU, compilare e avviare **[Colibri](https://github.com/JustVugg/colibri)** con un modello MoE (predefinito: **`qwen4-35b-iq3` = Qwen4-35B-A3B GSQ-RCO IQ3_XXS**) ed esporre le API OpenAI/Anthropic e la Chat Web UI in locale tramite **tunnel SSH privato** (`colab ssh --proxy-mode`).

---

## 1. Perché Colibri su una Colab `L4` (o `T4 High-RAM`)

Con engine progettati per architetture **MoE** a gerarchia **VRAM → RAM → SSD** come Colibri, non serve affatto una GPU da 80–96 GB per far girare un modello da 35B parametri (3B attivi per token):

| GPU Colab | VRAM | RAM di sistema | Consumo indicativo | Comportamento con `Qwen4-35B-A3B GSQ-RCO IQ3_XXS` |
| :--- | :---: | :---: | :---: | :--- |
| **`L4`** *(default consigliato)* | **24 GB** *(Ada)* | **~53 GB** | ~1,5–2,0 CU/ora | **Ideale**: tutti i 14 GB di pesi GPU + KV cache ampia (fino a 256K) stanno comodi in VRAM, n-gram/expert in RAM, zero disco; velocità osservata **~63 tok/s medi (picco 91 tok/s)**. |
| **`T4 --high-mem`** *(fallback economico)* | 16 GB *(Turing)* | **~54,8 GB** | ~1,3–1,7 CU/ora | Ottima alternativa se `L4` risponde `HTTP 503`: `Plan` raggiunge comunque **hit rate 100%** in VRAM+RAM; velocità osservata **~25 tok/s medi (picco 31 tok/s)**. |
| **`A100` / `G4`** | 40–96 GB | 83–160+ GB | Più elevato | Indicata per quantizzazioni più alte (`qwen4-35b` Q4_K_XL) o MoE da 100B+ parametri (`qwen38-flash-next-iq2xs`). |

---

## 2. Architettura del flusso

```mermaid
sequenceDiagram
    participant PC as PC Locale (127.0.0.1:8000 / :8790)
    participant CLI as colab-colibri (.ps1 / .sh)
    participant VM as VM Colab (L4 o T4 High-RAM)
    participant COL as Colibri CUDA (c/coli)

    PC->>CLI: colab-colibri
    CLI->>VM: colab new -s colibri --gpu L4
    CLI->>VM: colab exec --timeout 0 (clone colibri, patch cgroup, setup qwen4-35b-iq3, start)
    VM->>COL: Carica pesi in VRAM+RAM e attende server.state == "ready"
    CLI->>VM: ssh -N -L 8000:127.0.0.1:8000 -L 8790:127.0.0.1:8790 (ProxyCommand colab ssh)
    PC->>COL: OpenCode / Claude Code / Browser (:8790)
    Note over PC,VM: Con Ctrl+C (senza -KeepOnExit) esegue automaticamente colab stop -s colibri
```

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
1. Installa i comandi `colab-colibri` nel tuo `PATH` utente (`%USERPROFILE%\.local\bin`):
   ```powershell
   .\colab-colibri\scripts\install.ps1
   ```
   *(Se hai scaricato il repository come `.zip` da GitHub e PowerShell 5.1 blocca `install.ps1` per firma digitale / Mark-of-the-Web, sblocca prima i file o lancialo con `-ExecutionPolicy Bypass`:)*
   ```powershell
   Unblock-File .\colab-colibri\scripts\*.ps1
   # oppure senza modificare la policy:
   powershell -NoProfile -ExecutionPolicy Bypass -File .\colab-colibri\scripts\install.ps1
   ```
2. Avvia la configurazione consigliata (**`L4`**, 256K context, `qwen4-35b-iq3`):
   ```powershell
   colab-colibri
   ```
3. Se `L4` non è temporaneamente disponibile (`HTTP 503`), usa subito la **`T4 High-RAM`**:
   ```powershell
   colab-colibri -Gpu T4 -HighMem
   ```

### Linux / macOS (Bash)
```bash
chmod +x ./colab-colibri/scripts/colab-colibri.sh

# Default: L4 + Qwen4-35B-A3B GSQ-RCO IQ3_XXS
./colab-colibri/scripts/colab-colibri.sh

# Fallback economico su T4 High-RAM
./colab-colibri/scripts/colab-colibri.sh --gpu T4 --high-mem
```

---

## 5. Sottocomandi e parametri principali

*(Nella versione Bash usare i flag equivalenti con trattini minuscoli, es. `--gpu`, `--high-mem`, `--model`, `--ctx`, `--no-tunnel`, `--keep-on-exit`, `--dry-run`; vedi `--help`.)*

| Sottocomando | Funzione |
| :--- | :--- |
| `colab-colibri` *(o `up`)* | Crea la VM (con retry visibili e fallback opzionale), installa Colibri, scarica il modello, avvia il server e apre il tunnel SSH. |
| `colab-colibri attach` | Aggancia una VM Colab già attiva (es. avviata dal browser web `[?]`) a una sessione locale `colab-cli`. |
| `colab-colibri status` | Mostra stato VM Colab e stato Colibri (`c/coli status`). |
| `colab-colibri tunnel` | Riapre solo il tunnel SSH verso una sessione già attiva. |
| `colab-colibri logs` | Mostra le ultime righe di log di Colibri (`-Lines 50` default). |
| `colab-colibri models` | Elenca i principali ID modello supportati nativamente da Colibri. |
| `colab-colibri sync-opencode` | Allinea `limit.context`, `baseURL` e varianti effort di `colab-colibri/active` in `~/.config/opencode/opencode.json`. |
| `colab-colibri sync-codex-router` | Registra/aggiorna `colab-colibri/active` in `codex-router` (`~/.codex/codex-router/user-models.json`), disponibile in PowerShell e Bash (`--sync-codex-router` / `--restart-codex-router`). |
| `colab-colibri cache` | Elenca gli archivi `.tar.xz` della build cache CUDA locale (o li rimuove con `-ClearCache` / `--clear-cache`). |
| `colab-colibri usage` | Mostra il consumo di *compute units* di oggi, degli ultimi giorni e per singola sessione leggendo il registro locale `usage-log.jsonl` (con snapshot live automatico di default). |
| `colab-colibri watch` | Monitora live VM, GPU, RAM/disco, fase corrente (`BUILDING_CUDA`, `DOWNLOADING_MODEL`, `LOADING_MODEL`, `READY`), stato tunnel locale e ultime righe di log senza interferire col tunnel SSH. |
| `colab-colibri stop` | Ferma Colibri e rilascia la VM Colab (`colab stop -s <Session>`). |

| Parametro (PowerShell) | Default | Descrizione |
| :--- | :--- | :--- |
| `-Gpu` | `L4` | Acceleratore Colab (`T4`, `L4`, `G4`, `H100`, `A100`, `CPU`). |
| `-Tpu` | `""` | Eventuale TPU (`v5e1`, `v6e1`); prevale su `-Gpu`. |
| `-HighMem` | `false` | Richiede profilo High-RAM (fondamentale su `T4`, utile su `A100`; `L4` ha già ~53 GB RAM). |
| `-Model` | `qwen4-35b-iq3` | ID modello nel catalogo Colibri (`qwen4-35b`, `qwen3-coder`, `flint`, `qwen38-flash-next-iq2xs`, ecc.). |
| `-HfRepo` / `-HfFile` | `""` | Override con un file GGUF custom su Hugging Face (`c/coli import` automatico). |
| `-Backend` | `auto` | Backend Colibri (`auto`, `cuda`, `vulkan`, `cpu`). |
| `-Ctx` | `262144` | Context window in token (`262144` = 256K; `0` = automatica). |
| `-LocalPort` / `-RemotePort` | `8000` | Porte locale e remota per le API OpenAI/Anthropic. |
| `-UiPort` | `8790` | Porta locale per la Chat Web UI (`0` per disabilitare). |
| `-ServeModelId` | `active` | `model_id` esposto via `COLI_MODEL_ID` (stabile per client come OpenCode). |
| `-Session` | `colibri` | Nome della sessione Colab. |
| `-ReuseSession` | `false` | Salta `colab new` e riutilizza la sessione esistente (riavvia Colibri se già in esecuzione). |
| `-Attach` | `false` | Aggancia una VM Colab già attiva (es. avviata dal browser) e avvia Colibri/tunnel senza spegnerla su `Ctrl+C`. |
| `-Endpoint` | `""` | Endpoint specifico (es. `gpu-l4-...`) da agganciare con `attach`/`-Attach` se sono presenti più VM `[?]`. |
| `-AllocRetries` | `4` | Retry automatici visibili su errori temporanei (`502/503/504`/timeout), fino a `AllocRetries + 1` tentativi totali. |
| `-AllocRetryDelaySec` | `15` | Attesa base in secondi tra i tentativi di allocazione (backoff progressivo fino a `60s`). |
| `-FallbackGpu` | `""` | GPU di ripiego se la primaria esaurisce i tentativi (es. `T4`, con `--high-mem` attivo in automatico su `T4`). |
| `-FallbackHighMem` | `false` | Richiede profilo High-RAM anche sulla GPU di fallback (`T4` lo abilita automaticamente). |
| `-NoTunnel` | `false` | Avvia Colibri sulla VM e restituisce subito il prompt senza aprire il tunnel. |
| `-KeepOnExit` | `false` | Chiudendo il tunnel con `Ctrl+C`, mantiene accesa la VM Colab. |
| `-SyncOpenCode` | `false` | *(PowerShell)* Aggiorna automaticamente `colab-colibri/active` in `opencode.json`. |
| `-Efforts` | *(auto)* | *(PowerShell)* Lista livelli reasoning (`off,low,high,xhigh` per `qwen4*`; `off,low,medium,high,xhigh` per altri). |
| `-ReloadOpenCode` | `false` | *(PowerShell)* Esegue `opencode reload` dopo `-SyncOpenCode` (disattivato di default per sicurezza). |
| `-SyncCodexRouter` | `false` | Aggiorna `colab-colibri/active` in `codex-router` (`user-models.json`) *(Bash: `--sync-codex-router`)*. |
| `-RestartCodexRouter` | `false` | Ripubblica il catalogo e riavvia il servizio `codex-router` dopo `-SyncCodexRouter` *(Bash: `--restart-codex-router`)*. |
| `-NoBuildCache` | `false` | Disabilita la cache locale dei binari/oggetti CUDA compilati *(attiva di default; Bash: `--no-build-cache`)*. |
| `-RebuildCache` | `false` | Salta il ripristino, forza la compilazione pulita su VM e aggiorna la cache locale *(Bash: `--rebuild-cache`)*. |
| `-BuildCacheDir` | *(locale)* | Directory locale degli archivi `.tar.xz` (`%LOCALAPPDATA%\colab-colibri\build-cache` su Windows, `~/.cache/colab-colibri/build-cache` su Linux/macOS; Bash: `--build-cache-dir`). |
| `-ClearCache` | `false` | Usato con `cache` per svuotare gli archivi salvati localmente *(Bash: `--clear-cache`)*. |
| `-Days` | `7` | Finestra in giorni per `colab-colibri usage` *(Bash: `--days`)*. |
| `-Today` | `false` | Mostra solo il consumo di oggi e le sessioni odierne in `usage` *(Bash: `--today`)*. |
| `-NoFetch` | `false` | Con `usage`, legge il solo registro locale senza interrogare `colab usage` live *(Bash: `--no-fetch`)*. |
| `-UsageLogPath` | *(locale)* | Percorso del registro JSONL (`%LOCALAPPDATA%\colab-colibri\usage-log.jsonl` su Windows, `~/.local/state/colab-colibri/usage-log.jsonl` su Linux/macOS; Bash: `--usage-log`). |
| `-IntervalSec` | `5` | Intervallo di aggiornamento in secondi per `colab-colibri watch` (minimo `2`; Bash: `--interval`). |
| `-Once` | `false` | Con `watch`, esegue una sola rilevazione ed esce *(Bash: `--once`)*. |
| `-NoClear` | `false` | Con `watch`, non pulisce lo schermo tra un aggiornamento e il successivo *(Bash: `--no-clear`)*. |
| `-DryRun` | `false` | Stampa i comandi senza allocare alcuna VM. |

---

## 6. Le 3 modalità di gestione del tunnel e della VM

| Modalità | Apre subito il tunnel? | Cosa succede con `Ctrl+C` | Quando usarla |
| :--- | :---: | :--- | :--- |
| `colab-colibri` | Sì | **Spegne la VM** automaticamente | Sessione singola senza rischio di dimenticare la VM accesa. |
| `colab-colibri -KeepOnExit` | Sì | Chiude solo il tunnel (**VM resta accesa**) | Vuoi partire subito collegato ma mantenere il modello caldo se cade SSH o chiudi il terminale. |
| `colab-colibri -NoTunnel` | No | *(tunnel aperto a parte con `colab-colibri tunnel`)* | Vuoi fare setup/download e riavere subito il terminale libero, aprendo il tunnel solo quando serve. |

> **Importante**: con `-KeepOnExit` o `-NoTunnel`, la VM continua a consumare *compute units* finché non esegui `colab-colibri stop`.

---

## 7. Collegare OpenCode, Claude Code e Browser

1. **Browser Chat UI**: apri `http://127.0.0.1:8790/` (include Monitor live con `tok/s`, VRAM/RAM e mappa degli expert).
2. **OpenCode v2**: copia il frammento [`opencode.provider.example.json`](opencode.provider.example.json) sotto `"providers"` in `~/.config/opencode/opencode.json` e seleziona **`colab-colibri/active`**.
   - Varianti di reasoning effort: su **Qwen4-35B-A3B** i livelli supportati dal template sono **`off`**, **`low`**, **`high`** e **`xhigh`** *(il valore `medium` restituisce HTTP 400 su Qwen4, mentre funziona su modelli come Qwen3.8)*.
3. **Claude Code (endpoint Anthropic `/v1/messages`)**:
   ```powershell
   $env:ANTHROPIC_BASE_URL = "http://127.0.0.1:8000"
   $env:ANTHROPIC_API_KEY = "colibri"
   $env:ANTHROPIC_MODEL = "active"
   claude
   ```
4. **Codex tramite `codex-router` (`colab-colibri/active`)**:
   - File di riferimento pubblico: [`codex-router.example.json`](codex-router.example.json) (nessun segreto richiesto su loopback).
   - **Configurazione automatica**:
     ```powershell
     # Windows PowerShell
     colab-colibri sync-codex-router -RestartCodexRouter
     ```
     ```bash
     # Linux / macOS (Bash)
     ./colab-colibri.sh sync-codex-router --restart-codex-router
     ```
   - **Configurazione manuale con `codex-router` CLI** (equivalente):
     ```bash
     ./bin/model-router codex providers generic add colab-colibri \
       --name "Colab Colibri" --base-url "http://127.0.0.1:8000/v1" \
       --adapter openai-chat --allow-private
     ./bin/model-router codex providers generic add-model colab-colibri active
     # Copia i metadati di user_model da codex-router.example.json in ~/.codex/codex-router/user-models.json, poi:
     ./bin/model-router codex providers generic edit colab-colibri --name "Colab Colibri"
     ```
   Poi avvia il tunnel (`colab-colibri`), riavvia Codex App/CLI se era già aperto e seleziona **`Colab Colibri (active)`** nel picker (effort `low`, `high`, `xhigh` per Qwen4).
5. **Antigravity tramite `opencode-orchestrator`**: con il tunnel aperto e `opencode.json` configurato, Antigravity può delegare task a OpenCode sulla VM Colab usando `preset="colab-colibri"` (oppure `provider="colibri"` con `reasoning_effort="low"|"high"|"xhigh"`).

---

## 8. Dettagli tecnici gestiti automaticamente dallo script

- **Cache binaria CUDA locale (attiva di default)**: per evitare di ricompilare con `nvcc` a ogni nuova VM (10–13 minuti per `qwen38` + `backend_cuda.o`), `colab-colibri` esegue una fase preliminare di *probe* che calcola una chiave deterministica su target, backend, architettura GPU (`sm89` su `L4`, `sm75` su `T4`), versione CUDA, flag CPU SIMD (`avx512vnni`, `avx2`, ecc.), versione `glibc` e hash dei sorgenti C/CUDA/Makefile (`git ls-tree`). Al primo avvio salva in locale un archivio compresso `.tar.xz` (`16,05 MB`) con gli oggetti e gli eseguibili ELF non tracciati da Git; ai lanci successivi lo ricarica via `colab upload` (con chunking automatico oltre 6 MB e verifica SHA-256), ripristina gli `mtime` in ordine coerente per `make` (`up to date`, `10` file ripristinati) ed evita la ricompilazione (`29 min 01 s` → `6 min 46 s` nel test su `L4`). Il meccanismo è *fail-open*: in caso di errore di trasferimento o verifica, stampa un avviso e prosegue con la compilazione standard. Vedi il report completo in [`test-cache-cuda-l4.md`](test-cache-cuda-l4.md).
- **Patch cgroup Colab**: i container Colab espongono `/proc/self/cgroup` e `/proc/self/mountinfo` con percorso relativo `0::/../../jupyter-children`, che fa fallire `c/resource_plan.py` in `Plan:` e `--auto-tier`. Lo script applica automaticamente una guardia idempotente `try/except CgroupError: return None` in `_cgroup_memory_remaining()` così Colibri pianifica correttamente su `/proc/meminfo`.
- **Timeout zero + streaming live**: esegue `colab exec --timeout 0` e inoltra l'output dei sottoprocessi tramite `print(..., flush=True)` per evitare falsi `TimeoutError` dopo 30 secondi durante compilazione CUDA e download.
- **Tunnel SSH resiliente (`--force` + protezione VM)**: il tunnel usa `colab ssh --proxy-mode --force` per evitare `HTTP 429` da sessioni SSH residue, mentre `status`, `logs` e `stop` usano `colab exec` per non interferire col tunnel. Se il tunnel esce con errore (`exit code != 0`), la VM viene lasciata accesa per non perdere il modello scaricato (`colab-colibri tunnel` per ricollegarsi, `colab-colibri stop` per rilasciarla).

---

## 9. Benchmark indipendente (protocollo a 7 prove)

La valutazione completa della sessione servita tramite `colab-colibri` (`Qwen4-35B-A3B GSQ-RCO IQ3_XXS` su Colibri CUDA, 256K context in OpenCode, giudice indipendente **Astra 6.3 Medium**) è raccolta in **[`benchmarks/benchmark-qwen4-colibri.md`](../../benchmarks/benchmark-qwen4-colibri.md)**:

- **Risultato complessivo**: **`584/700` (`83,43/100`)** — **Teoria `332/400`** (`83,00/100`: A* vs Dijkstra, revisione autonoma, 6 obiezioni matematiche, verifica formale di dominanza) e **Coding `252/300`** (`84,00/100`: cache `LruTtlCache` thread-safe in Python stdlib, debugging test concorrente flaky a `10 µs`, mutation testing manuale su 10 mutanti in `17 min 49 s` complessivi per P5–P7).
- **Replicabilità e classifica**: il protocollo completo (modalità sequenziale e controllata, 7 prompt, griglie, script di verifica `ripeti.py`, `test_mirati.py`, controllo `M11` e sorgenti comuni) è in [`benchmark-protocollo.md`](../../benchmarks/benchmark-protocollo.md); i confronti con gli altri modelli sono in [`benchmark-leaderboard.md`](../../benchmarks/benchmark-leaderboard.md).

Per esempi completi passo-passo vedi [`casi-d-uso.md`](casi-d-uso.md).
