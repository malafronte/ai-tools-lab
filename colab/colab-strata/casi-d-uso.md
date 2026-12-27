# Casi d'Uso Pratici per `colab-strata`

Scenari operativi pronti da copiare su **Windows PowerShell** (con equivalente Bash per Linux/macOS dove pertinente).

---

### Caso 1 — Avvio consigliato su `L4` (128K + `Mistral 5 Nano NemoChonk-Nano-95B-A7B GSQ-RCO-IQ3_S`)
```powershell
colab-strata
```
```bash
# Linux / macOS
./colab-strata.sh
```
- Alloca `strata` su GPU `L4` (24 GB VRAM + ~53 GB RAM), installa Strata Terminal con i binari firmati precompilati, avvia `nemochonk / GSQ-RCO-IQ3_S` con alias `active` a 128K e apre il tunnel locale sulla porta `8081` (API + Web UI + Monitor).
- Con `Ctrl+C` arresta automaticamente la VM (`colab stop -s strata`).

---

### Caso 2 — Fallback su `T4 High-RAM` (se `L4` risponde `HTTP 503`) e ripresa
```powershell
# Avvio su T4 High-RAM (16 GB VRAM + ~54.8 GB RAM)
colab-strata -Gpu T4 -HighMem

# Se si interrompe o dopo un riavvio del kernel, riprendi senza riscaricare
colab-strata -ReuseSession
```
```bash
# Linux / macOS
./colab-strata.sh --gpu T4 --high-mem
./colab-strata.sh --reuse-session
```

---

### Caso 3 — Cambio context window al volo sulla VM già accesa
```powershell
# Porta il contesto a 256K e aggiorna opencode.json
colab-strata -ReuseSession -Ctx 262144 -NoTunnel -SyncOpenCode

# Verifica l'endpoint
Invoke-RestMethod http://127.0.0.1:8081/v1/models | ConvertTo-Json -Depth 5

# Ricarica OpenCode solo quando è fermo
opencode reload
```

---

### Caso 4 — Cambio modello dal catalogo Strata con sincronizzazione OpenCode
```powershell
# A) NemoChonk Compact (35.53 GiB) senza visione e con 128K
colab-strata -Family nemochonk -Model Compact -Vision off -SyncOpenCode

# B) Sintassi compatta family/model (Qwen4 Balanced)
colab-strata -Model qwen4-35b-a3b/Balanced -Ctx 131072 -SyncOpenCode

# C) NemoChonk Ultra su A100 High-RAM
colab-strata -Gpu A100 -HighMem -Model Ultra -Ctx 262144 -SyncOpenCode
```

---

### Caso 5 — Modello GGUF custom da Hugging Face (`-HfRepo` / `-HfFile`)
```powershell
# Repository pubblico
colab-strata -HfRepo "ISTA-DASLab/NemoChonk-Nano-95B-A7B-Preview-GSQ-RCO-GGUF" -HfFile "*IQ3_XXS*.gguf" -SyncOpenCode

# Repository gated (token Hugging Face)
colab-strata -HfRepo "org/modello-privato-GGUF" -HfFile "*Q4_K_M*.gguf" -HfToken "hf_..." -SyncOpenCode
```
Scarica i file GGUF (ed eventuale `mmproj` se `-Vision` non è `off`) in `/content/strata-models/custom` e avvia `strata launch --model-path`.

---

### Caso 6 — Workflow separato (`-NoTunnel` + `tunnel`) e uso parallelo con `colab-colibri`
```powershell
# Istanza principale Strata (porta 8081, sessione strata)
colab-strata -NoTunnel
colab-strata tunnel

# Seconda istanza Strata su sessione e porta dedicate
colab-strata -Session strata2 -Gpu A100 -Model Compact -LocalPort 8082 -RemotePort 8082 -NoTunnel
colab-strata tunnel -Session strata2 -LocalPort 8082 -RemotePort 8082

# Chiusura di entrambe
colab-strata stop -Session strata
colab-strata stop -Session strata2
```
Grazie a sessione (`strata`) e porta (`8081`) dedicate, `colab-strata` può coesistere senza conflitti con `colab-colibri` (`colibri`, porte `8000`/`8790`).

---

### Caso 7 — Uso con OpenCode e Claude Code sullo stesso tunnel
```powershell
# OpenCode (provider colab-strata/active configurato da sync-opencode o opencode.provider.example.json)
opencode --model colab-strata/active --variant high
# Nota NemoChonk: usare off, low, high oppure max.

# Claude Code (endpoint Anthropic sullo stesso tunnel)
$env:ANTHROPIC_BASE_URL = "http://127.0.0.1:8081"
$env:ANTHROPIC_AUTH_TOKEN = "strata-local"
$env:ANTHROPIC_MODEL = "active"
$env:CLAUDE_CODE_MAX_CONTEXT_TOKENS = "131072"
$env:CLAUDE_CODE_MAX_OUTPUT_TOKENS = "16384"
claude
```

---

### Caso 8 — Stato, log e chiusura sicura
```powershell
# Stato VM + stato server Strata + /health
colab-strata status

# Ultime 80 righe del log più recente di Strata
colab-strata logs -Lines 80

# Chiusura e verifica finale crediti
colab-strata stop
colab sessions
colab usage
```

---

### Caso 9 — `L4` con retry estesi e fallback automatico su `T4 High-RAM`
```powershell
# PowerShell: prova L4 fino a 6 volte (attesa progressiva 20s, 40s, 60s...), poi passa a T4 High-RAM
colab-strata -AllocRetries 5 -AllocRetryDelaySec 20 -FallbackGpu T4 -SyncOpenCode
```
```bash
# Linux / macOS
./colab-strata.sh --alloc-retries 5 --alloc-retry-delay 20 --fallback-gpu T4
```

---

### Caso 10 — Avvio VM dal browser Colab e `attach` dalla CLI (`-Attach`)
1. Apri `https://colab.research.google.com/`, scegli il tipo di runtime **L4** e clicca **Connetti**.
2. Sul terminale locale aggancia la VM e avvia Strata:
```powershell
# Tutto in un solo comando (la VM esterna resta accesa anche dopo Ctrl+C sul tunnel)
colab-strata -Attach -SyncOpenCode
```
```bash
# Linux / macOS
./colab-strata.sh --attach
```
In alternativa, aggancia prima e poi gestisci con `-ReuseSession`:
```powershell
colab-strata attach
colab-strata -ReuseSession
```

---

### Caso 11 — Esporre `colab-strata/active` dentro Codex tramite `codex-router`
```powershell
# 1. Configura (o aggiorna) colab-strata/active in codex-router e ripubblica il catalogo
colab-strata sync-codex-router -RestartCodexRouter

# 2. Chiudi completamente e riapri Codex (App o CLI) per ricaricare il picker
# 3. Avvia Strata su Colab con il tunnel locale
colab-strata -FallbackGpu T4
```
Per NemoChonk, `sync-codex-router` filtra `off` e pubblica `low`, `high` (default) e `max`.

---

### Caso 12 — Orchestrazione headless da Antigravity tramite `opencode-orchestrator`
Con il tunnel `colab-strata` attivo (`127.0.0.1:8081`) e `opencode.json` sincronizzato:
```python
opencode_health()
opencode_models(provider="colab-strata")

opencode_run(
    cwd="/path/to/repo",
    provider="colab-strata",
    reasoning_effort="high",
    prompt="Analizza il modulo di parsing e aggiungi i test per i casi limite.",
)
```

---

### Caso 13 — Compilazione da sorgente (`-SourceBuild`) e gestione cache locale (`cache`)
Di default `colab-strata` usa i pacchetti release firmati precompilati di Strata. Se desideri testare un commit di `Niko1221/Strata` compilato direttamente sulla GPU della VM, usa `-SourceBuild` con la cache binaria locale `.tar.xz`:
```powershell
# Compila da sorgente e salva la build cache locale
colab-strata -SourceBuild

# Ispeziona gli archivi salvati localmente
colab-strata cache

# Forza ricompilazione pulita e aggiorna la cache
colab-strata -SourceBuild -RebuildCache

# Svuota tutti gli archivi della cache locale
colab-strata cache -ClearCache
```
```bash
# Linux / macOS
./colab-strata.sh --source-build
./colab-strata.sh cache
./colab-strata.sh --source-build --rebuild-cache
./colab-strata.sh cache --clear-cache
```

---

### Caso 14 — Monitorare il consumo giornaliero di Compute Units (`usage`)
```powershell
# Snapshot live + consumo di oggi, ultimi 7 giorni e ultime sessioni
colab-strata usage

# Solo il riepilogo di oggi
colab-strata usage -Today

# Finestra di 30 giorni leggendo solo il registro locale (offline)
colab-strata usage -Days 30 -NoFetch
```
```bash
# Linux / macOS
./colab-strata.sh usage
./colab-strata.sh usage --today
./colab-strata.sh usage --days 30 --no-fetch
```

---

### Caso 15 — Monitorare live le fasi di avvio e il backend (`watch`)
```powershell
# Monitoraggio continuo ogni 5 secondi (default)
colab-strata watch

# Controllo singolo senza pulire lo schermo
colab-strata watch -Once -NoClear -Session strata

# Aggiornamento ogni 10 secondi
colab-strata watch -IntervalSec 10
```
```bash
# Linux / macOS
./scripts/colab-strata.sh watch
./scripts/colab-strata.sh watch --once --no-clear
./scripts/colab-strata.sh watch --interval 10
```
