# Google Colab — CLI, Agenti AI e Inference MoE con Colibri e Strata

> Guida tecnica e toolkit pratico per usare **Google Colab** da terminale (`google-colab-cli`), integrarlo con gli agenti AI (**Antigravity**, **Codex**, **OpenCode**) e far girare modelli open-weight MoE come **Qwen4-35B-A3B** tramite **[Colibri](https://github.com/JustVugg/colibri)** e **Mistral 5 Nano NemoChonk-95B-A7B (`GSQ-RCO-IQ3_S`)** tramite **[Strata](https://github.com/Niko1221/Strata)** su GPU **L4** o **T4 High-RAM** tramite tunnel SSH privato.

---

## 1. Architettura d'insieme

```mermaid
flowchart TD
    U["Utente / Terminale locale"] -->|"CLI diretta"| CLI["colab CLI (>= 0.8.1, uv tool)"]
    U -->|"Coding agent"| AG["Antigravity / Codex / OpenCode"]
    AG -->|"Skill"| CLI
    AG -->|"MCP"| MCP["colab-mcp (venv / uvx)"]
    U -->|"Launcher MoE"| CC["colab-colibri (.ps1 / .sh)"]
    U -->|"Launcher MoE"| CS["colab-strata (.ps1 / .sh)"]

    CLI -->|"OAuth2 / ADC"| COLAB["Google Colab Backend"]
    CC -->|"exec + ssh proxy"| COLAB
    CS -->|"exec + ssh proxy"| COLAB
    MCP -->|"Bridge browser"| COLAB

    subgraph VM["Runtime Colab remoto (effimero)"]
        direction TD
        HW["CPU / GPU (T4, L4, A100, G4, H100) / TPU"]
        KER["Kernel IPython (/content)"]
        COL["Colibri CUDA (:8000 API / :8790 UI)"]
        STR["Strata (:8081 API + UI + Monitor)"]
    end

    COLAB --> VM
```

---

## 2. Piani, Compute Units e limiti (trasparenza)

Google Colab gestisce l'accesso alle risorse tramite **Compute Units (CU)** e limiti dinamici descritti nella [FAQ ufficiale](https://research.google.com/colaboratory/faq.html):

| Piano | Compute Units | Acceleratori e caratteristiche principali |
| :--- | :--- | :--- |
| **Free** | Nessuna | GPU `T4` condivisa non garantita, profilo memoria standard (~12–13 GB RAM), sessioni fino a ~12 h, idle timeout più stretto. |
| **Colab Pro / Gemini AI Pro** | Incluse / ricaricabili | Accesso prioritario a `T4`, `L4`, `A100` (in base a disponibilità), profilo `--high-mem`, sessioni più lunghe. |
| **Colab Pro+** | ~500 CU/mese | GPU premium (`A100`, `G4`, `H100`), background execution, sessioni continue fino a 24 h. |
| **Pay As You Go** | Ricariche a consumo | Acquisto di pacchetti di CU senza abbonamento fisso. |

### Consumo indicativo delle GPU più utili per questo repository

| Acceleratore | VRAM | RAM di sistema | Consumo indicativo | Uso consigliato |
| :--- | :---: | :---: | :---: | :--- |
| **`T4`** (Standard) | 16 GB | ~13–15 GB | ~1,1–1,6 CU/ora | Test rapidi, script Python leggeri. |
| **`T4 --high-mem`** | 16 GB | **~51–55 GB** | ~1,3–1,7 CU/ora | Ottimo fallback economico per MoE 35B-A3B quantizzati (`IQ3_XXS`). |
| **`L4`** | **24 GB** | **~53 GB** | ~1,5–2,0 CU/ora | **Scelta ideale** per `colab-colibri` e carichi GPU/MoE moderni (Ada Lovelace). |
| **`A100` / `G4` / `H100`** | 40–96 GB | 83–160+ GB | Più elevato | Modelli MoE 100B+ o training pesante. |

> **Nota ToS**: l'utilizzo personale per sviluppo, ricerca, prototipazione e test è ammesso; è vietato esporre endpoint pubblici o rivendere l'accesso a terzi.

---

## 3. Struttura di questa cartella

| Percorso | Contenuto |
| :--- | :--- |
| [`guida-colab-cli.md`](guida-colab-cli.md) | Guida completa a `google-colab-cli`: installazione isolata con `uv`, autenticazione `oauth2` / `--auth adc`, modello mentale, tutti i sottocomandi e note Windows. |
| [`integrazione-agenti-ai.md`](integrazione-agenti-ai.md) | Integrazione di `colab-operator` e `colab-mcp` su **Antigravity**, **Codex** (plugin on-demand + sandbox rules) e **OpenCode** (on-demand per progetto, toggle globale e sessione isolata). |
| [`colab-colibri/`](colab-colibri/README.md) | **Sotto-sezione dedicata**: eseguire modelli locali MoE (default **Qwen4-35B-A3B GSQ-RCO IQ3_XXS**) con **[Colibri](https://github.com/JustVugg/colibri)** su Colab `L4` o `T4 High-RAM` (con cache binaria CUDA locale di default) e collegarli a OpenCode / Claude Code / Codex / browser via tunnel SSH privato. |
| [`colab-colibri/test-cache-cuda-l4.md`](colab-colibri/test-cache-cuda-l4.md) | **Cache binaria CUDA e test reale su `L4`**: architettura a 4 fasi, chiave deterministica e benchmark cold vs warm (`29 min 01 s` → `6 min 46 s`, `make qwen38` `up to date`). |
| [`../benchmarks/benchmark-qwen4-colibri.md`](../benchmarks/benchmark-qwen4-colibri.md) | **Benchmark indipendente (7 prove, giudice Astra 6.3 Medium)**: valutazione completa (`584/700`, media `83,43/100`) su `Qwen4-35B-A3B` via `colab-colibri` (protocollo in [`../benchmarks/benchmark-protocollo.md`](../benchmarks/benchmark-protocollo.md), classifica in [`../benchmarks/benchmark-leaderboard.md`](../benchmarks/benchmark-leaderboard.md)). |
| [`colab-strata/`](colab-strata/README.md) | **Sotto-sezione dedicata**: eseguire modelli locali MoE (default **Mistral 5 Nano NemoChonk-Nano-95B-A7B GSQ-RCO-IQ3_S**) con **[Strata](https://github.com/Niko1221/Strata)** su Colab `L4` o `T4 High-RAM` (release firmate precompilate o `-SourceBuild` con cache binaria locale) via tunnel SSH privato su porta `8081`. |
| [`scripts/`](scripts/) | Script portabili per Windows (PowerShell/CMD): [`installa-colab-mcp.ps1`](scripts/installa-colab-mcp.ps1), [`colab-opencode.ps1`](scripts/colab-opencode.ps1), [`opencode-colab.ps1`](scripts/opencode-colab.ps1). |

---

## 4. Quick Start in 60 secondi

### A) Installare la CLI ufficiale (`google-colab-cli`)
```powershell
# Linux, macOS e Windows (in ambiente isolato uv)
uv tool install google-colab-cli
colab version
colab usage
```

### B) Avviare **Qwen4-35B-A3B** su Colab **L4** (o **T4 High-RAM**) con **Colibri**
Vedi la guida completa in [`colab-colibri/README.md`](colab-colibri/README.md):

```powershell
# Windows (dopo .\colab-colibri\scripts\install.ps1)
colab-colibri                    # default: L4 + Qwen4-35B-A3B GSQ-RCO IQ3_XXS
colab-colibri -Gpu T4 -HighMem   # alternativa economica su T4 High-RAM
```

```bash
# Linux / macOS
./colab-colibri/scripts/colab-colibri.sh
./colab-colibri/scripts/colab-colibri.sh --gpu T4 --high-mem
```

### C) Avviare **Mistral 5 Nano NemoChonk-95B-A7B (`GSQ-RCO-IQ3_S`)** su Colab **L4** (o **T4 High-RAM**) con **Strata**
Vedi la guida completa in [`colab-strata/README.md`](colab-strata/README.md):

```powershell
# Windows (dopo .\colab-strata\scripts\install.ps1)
colab-strata                     # default: L4 + nemochonk / GSQ-RCO-IQ3_S (porta 8081)
colab-strata -Gpu T4 -HighMem    # alternativa economica su T4 High-RAM
```

```bash
# Linux / macOS
./colab-strata/scripts/colab-strata.sh
./colab-strata/scripts/colab-strata.sh --gpu T4 --high-mem
```
