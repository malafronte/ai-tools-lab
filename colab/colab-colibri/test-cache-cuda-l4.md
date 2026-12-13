# Cache binaria CUDA e test end-to-end su Google Colab `L4`

> Documentazione tecnica della **cache binaria CUDA locale** (attiva di default in `colab-colibri`) e risultati misurati su due avvii reali completi su GPU **NVIDIA `L4`** con **`qwen4-35b-iq3`** (`Qwen4-35B-A3B GSQ-RCO IQ3_XXS`, finestra di contesto **256K**).

---

## 1. Perché una cache binaria locale (e non Google Drive)

Ogni runtime Google Colab è effimero (`/content` viene eliminato allo spegnimento). Nel bootstrap di Colibri ci sono due voci principali:

1. **Compilazione CUDA con `nvcc`**: `c/coli setup` e `c/coli start` invocano `make <target> ARCH=native CUDA=1 CUDA_ARCH=native` (~10–13 minuti su GPU `L4`).
2. **Download del modello da Hugging Face**: `38,2 GB` scaricati direttamente sui server Colab (~4–14 minuti in base alla banda disponibile sul nodo).

Per i pesi da decine di GB, Hugging Face CDN è già più veloce di Google Drive FUSE e non richiede consenso interattivo. Al contrario, gli artefatti di compilazione CUDA pesano appena **`16,05 MB`** compressi in `.tar.xz`: salvarli localmente sul PC dopo la prima build e ricaricarli con `colab upload` elimina completamente la compilazione `nvcc` dai lanci successivi.

### Cosa viene archiviato e perché
Salvare soltanto l'eseguibile ELF (`/content/colibri/c/qwen38`) non basta: `c/Makefile` linka `backend_cuda.o` e usa file di dipendenza `.d` (`-MMD -MP`) oltre a `.build-config`. Inoltre `c/.gitignore` ignora `*.o`, `*.d` e `.build-config`, quindi lo script raccoglie tutti i file di build non tracciati tramite:

```bash
git -C /content/colibri ls-files --others c
```

*(senza `--exclude-standard`, escludendo file temporanei `.pyc`/`.tmp`/`.log`, `tests/`, `__pycache__` e `.colab_colibri_cache_key`, e verificando la presenza di almeno un binario ELF `\x7fELF`).*

Al ripristino su una nuova VM, prima di avviare `c/coli setup`:
1. Viene verificato lo **SHA-256** dell'archivio (con blocco di percorsi assoluti, `..` e link non regolari nel `.tar.xz`).
2. Gli `mtime` vengono riallineati in ordine rigoroso:
   `max_src_mtime < mtime(.o / .d / .a / .so) < mtime(eseguibili ELF) <= now`
   così `make` riconosce il target come `up to date` senza ricompilare.

---

## 2. Chiave deterministica e flusso a 4 fasi

La chiave ha formato:

```text
colibri-{target_tag}-{backend_tag}-{gpu_tag}-{cuda_tag}-{cpu_tag}-{os_tag}-{src_hash}
```

| Componente | Origine | Scopo |
| :--- | :--- | :--- |
| `target_tag` | `--model` / `--hf-repo` | Distingue il motore (`qwen38`, `qwen36`, `deepseek-v4`, `glm53`, `olmoe`, `custom-*`). |
| `backend_tag` | `--backend` | Distingue `auto`, `cuda`, `vulkan`, `cpu`. |
| `gpu_tag` | `nvidia-smi --query-gpu=compute_cap` | Separa le architetture GPU (`sm89` per `L4`, `sm75` per `T4`). |
| `cuda_tag` | `nvcc --version` | Invalida al cambio di versione CUDA Toolkit (es. `cuda13.0`). |
| `cpu_tag` | `platform.machine()` + `/proc/cpuinfo` | Distingue i flag SIMD usati da `ARCH=native` (`avx512vnni` su `L4`, assente su `T4`). |
| `os_tag` | `platform.libc_ver()` | Separa la versione `glibc` del container (es. `glibc2.39`). |
| `src_hash` | `git ls-tree -r HEAD -- c` (SHA-256[:12]) | Cambia solo se modificati `Makefile*` o sorgenti C/CUDA/header (non docs/Python). |

```mermaid
sequenceDiagram
    participant PC as PC Locale (Build Cache .tar.xz)
    participant CLI as colab-colibri (.ps1 / .sh)
    participant VM as Nuova VM Colab (/content)

    CLI->>VM: Fase 1 (Probe): clone colibri, patch cgroup, calcolo cache_key
    VM-->>CLI: COLIBRI_PROBE_JSON (cache_key, already_built)
    alt Cache hit locale
        CLI->>VM: Fase 2 (Upload): colab upload (diretto <=6 MB o chunk 6 MB + SHA-256)
        CLI->>VM: Fase 3 (Setup): restore sicuro + riallineamento mtime + c/coli setup
        VM-->>CLI: make qwen38 -> "up to date" (zero nvcc)
    else Cache miss o -RebuildCache
        CLI->>VM: Fase 3 (Setup): c/coli setup (compila CUDA + scarica modello) + pack .tar.xz
        VM-->>CLI: COLIBRI_CACHE_SAVED_JSON (sha256, size_bytes, parts)
        CLI->>PC: Fase 4 (Save): colab download + verifica SHA-256 + pulizia remota
    end
```

> **Comportamento fail-open**: qualsiasi errore di upload, verifica SHA-256, estrazione o download genera un avviso e lascia proseguire la compilazione standard su VM senza interrompere l'avvio.

---

## 3. Test end-to-end reale su GPU `L4` (13 dicembre 2026)

### Ambiente di prova
- **Acceleratore Colab**: `NVIDIA L4` (`24 GB` VRAM, compute capability `8.9`, driver `580.82.07`, CUDA `13.0`)
- **CPU / RAM / OS VM**: Xeon `6 core` (`12 thread`, `AVX2`, `AVX512F`, `AVX512_VNNI`), `~56,9 GB` RAM, `Ubuntu 24.04.5 LTS` (`glibc 2.39`)
- **Modello e contesto**: `qwen4-35b-iq3` (`Qwen4-35B-A3B GSQ-RCO IQ3_XXS`, `38,2 GB`), `--ctx 262144` (256K)
- **Chiave cache generata**:
  `colibri-qwen38-auto-sm89-cuda13.0-x86_64-avx2-fma-avx512f-avx512bw-avx512vl-avx512vnni-glibc2.39-4c906e094adb`

### Confronto Run 1 (Cold) vs Run 2 (Warm su nuova VM `L4`)

| Metrica misurata | Run 1 — Cold *(cache miss)* | Run 2 — Warm *(cache hit, nuova VM `L4`)* |
| :--- | :--- | :--- |
| **Comando eseguito** | `colab-colibri -Gpu L4 -NoTunnel` | `colab-colibri -Gpu L4 -NoTunnel` *(rilanciato con `-ReuseSession` sulla stessa `L4` pulita\*)* |
| **Tempo fino a `Colibri PRONTO`** | **`1741,29 s` (29 min 01 s)** | **`405,74 s` (6 min 46 s)** |
| **Compilazione CUDA (`make qwen38`)** | Compilazione completa `nvcc` | **Saltata**: `Ripristinati 10 file di build CUDA dalla cache locale.` → **`up to date`** |
| **Archivio `.tar.xz`** | Creato e scaricato in 3 chunk da `6 MB` (`16,05 MB`) | Caricato e verificato via SHA-256 (`16,05 MB`) |
| **Download Hugging Face (`38,2 GB`)** | `~46 MB/s` (~14 min) | `120–189 MB/s` (~4–5 min) |
| **Apertura tunnel SSH locale** | `8,96 s` | `44,58 s` |
| **Latenza risposta prompt (`low`, `128` max tok)** | **`2,79 s`** (`40` prompt / `64` completion tok) | **`3,05 s`** (`40` prompt / `72` completion tok) |

*\*Nota metodologica sul Run 2*: al primo tentativo di Run 2, `colab new` ha allocato la nuova GPU `L4` ma il primo `colab exec` ha incontrato un `RuntimeError: Connection was lost.` transitorio prima di clonare Colibri (`84 MB` usati su `/content`). Il comando è stato quindi rilanciato con `-ReuseSession` su quella stessa VM `L4` ancora vergine; il tempo di `405,74 s` copre l'intero ciclo probe, upload cache, ripristino 10 file, download 38,2 GB e avvio server fino a `state = ready`.

### Verifica qualitativa del prompt via tunnel SSH
Prompt inviato su `POST http://127.0.0.1:8000/v1/chat/completions` (`model="active"`, `reasoning_effort="low"`, `max_tokens=128`):

```text
Rispondi in una sola frase in italiano: che cos'è una tabella hash?
```

- **Risposta Run 1 (`2,79 s`)**:
  > *"Una tabella hash è una struttura dati che associa a ogni chiave un valore memorizzato in una posizione calcolata da una funzione hash, consentendo ricerche, inserimenti e cancellazioni in tempo medio costante."*
- **Risposta Run 2 (`3,05 s`)**:
  > *"Una tabella hash è una struttura dati che memorizza coppie chiave-valore e le organizza tramite una funzione hash che converte ogni chiave in un indice, così da rendere molto rapide (in media costanti) le operazioni di inserzione, ricerca e cancellazione."*

---

## 4. Comandi di gestione della cache

```powershell
# Windows (PowerShell) — la cache è attiva di default in %LOCALAPPDATA%\colab-colibri\build-cache
colab-colibri cache                 # elenca gli archivi .tar.xz locali
colab-colibri -RebuildCache         # forza compilazione pulita e aggiorna l'archivio locale
colab-colibri -NoBuildCache         # disabilita temporaneamente la cache binaria
colab-colibri cache -ClearCache     # rimuove gli archivi salvati localmente
```

```bash
# Linux / macOS (Bash) — directory default: ~/.cache/colab-colibri/build-cache
./scripts/colab-colibri.sh cache
./scripts/colab-colibri.sh --rebuild-cache
./scripts/colab-colibri.sh --no-build-cache
./scripts/colab-colibri.sh cache --clear-cache
```
