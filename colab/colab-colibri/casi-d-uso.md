# Casi d'Uso Pratici per `colab-colibri`

Scenari operativi pronti da copiare su **Windows PowerShell** (con equivalente Bash per Linux/macOS dove pertinente).

---

### Caso 1 — Avvio consigliato su `L4` (256K + `Qwen4-35B-A3B GSQ-RCO IQ3_XXS`)
```powershell
colab-colibri
```
```bash
# Linux / macOS
./colab-colibri.sh
```
- Alloca `colibri` su GPU `L4` (24 GB VRAM + ~53 GB RAM), compila Colibri CUDA, scarica `qwen4-35b-iq3`, espone `active` a 256K e apre i tunnel `8000` (API) e `8790` (Web UI).
- Con `Ctrl+C` arresta automaticamente la VM (`colab stop -s colibri`).

---

### Caso 2 — Fallback su `T4 High-RAM` (se `L4` risponde `HTTP 503`) e ripresa
```powershell
# Avvio su T4 High-RAM (16 GB VRAM + ~54.8 GB RAM)
colab-colibri -Gpu T4 -HighMem

# Se si interrompe o dopo un riavvio del kernel, riprendi senza riscaricare
colab-colibri -ReuseSession
```
```bash
# Linux / macOS
./colab-colibri.sh --gpu T4 --high-mem
./colab-colibri.sh --reuse-session
```

---

### Caso 3 — Cambio context window al volo sulla VM già accesa
```powershell
# Da una seconda scheda PowerShell: porta il contesto a 128K e aggiorna opencode.json
colab-colibri -ReuseSession -Ctx 131072 -NoTunnel -SyncOpenCode

# Verifica l'endpoint
Invoke-RestMethod http://127.0.0.1:8000/v1/models | ConvertTo-Json -Depth 5

# Ricarica OpenCode solo quando è fermo
opencode reload
```

---

### Caso 4 — Cambio modello dal catalogo Colibri con sincronizzazione OpenCode
```powershell
# A) Qwen4-35B-A3B Q4_K_XL su A100 High-RAM (efforts auto per Qwen4: off,low,high,xhigh)
colab-colibri -Gpu A100 -HighMem -Model qwen4-35b -SyncOpenCode

# B) Qwen3-Coder-30B-A3B a 64K con tutti i 5 effort e reload immediato
colab-colibri -Model qwen3-coder -Ctx 65536 -Efforts off,low,medium,high,xhigh -SyncOpenCode -ReloadOpenCode

# C) MoE da 125B su G4 (96 GB VRAM)
colab-colibri -Gpu G4 -Model qwen38-flash-next-iq2xs -Ctx 65536 -SyncOpenCode
```

---

### Caso 5 — Modello GGUF custom da Hugging Face (`-HfRepo` / `-HfFile`)
```powershell
# Repository pubblico
colab-colibri -HfRepo "unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF" -HfFile "*Q4_K_XL*.gguf" -SyncOpenCode

# Repository gated (token Hugging Face)
colab-colibri -HfRepo "org/modello-privato-GGUF" -HfFile "*Q4_K_M*.gguf" -HfToken "hf_..." -SyncOpenCode
```
Scarica i file GGUF (ed eventuale `mmproj`), esegue `c/coli import` automaticamente sulla VM e li serve su `active`.

---

### Caso 6 — Workflow separato (`-NoTunnel` + `tunnel`) e istanze parallele
```powershell
# Istanza principale (API :8000 / UI :8790)
colab-colibri -NoTunnel
colab-colibri tunnel

# Seconda istanza su sessione e porte dedicate
colab-colibri -Session colibri2 -Gpu A100 -Model qwen3-coder -LocalPort 8081 -UiPort 8791 -NoTunnel
colab-colibri tunnel -Session colibri2 -LocalPort 8081 -UiPort 8791

# Chiusura di entrambe
colab-colibri stop -Session colibri
colab-colibri stop -Session colibri2
```

---

### Caso 7 — Uso con OpenCode e Claude Code sullo stesso tunnel
```powershell
# OpenCode (provider colab-colibri/active configurato da opencode.provider.example.json)
opencode --model colab-colibri/active --variant high
# Nota Qwen4: usare off, low, high oppure xhigh (medium restituisce HTTP 400 su Qwen4).

# Claude Code (endpoint Anthropic sullo stesso tunnel)
$env:ANTHROPIC_BASE_URL = "http://127.0.0.1:8000"
$env:ANTHROPIC_API_KEY = "colibri"
$env:ANTHROPIC_MODEL = "active"
claude
```

---

### Caso 8 — Monitoraggio compilazione CUDA e chiusura sicura
```powershell
# Seguire le ultime righe della compilazione CUDA via colab exec (senza occupare la sessione SSH del tunnel)
"import pathlib; p=pathlib.Path('/root/.local/share/colibri/logs/build-cuda.log'); print(p.read_text()[-2500:] if p.exists() else 'log non ancora presente')" | colab exec -s colibri

# Stato VM + stato server Colibri + ultimi log (usano colab exec senza interferire col tunnel SSH)
colab-colibri status
colab-colibri logs -Lines 50

# Chiusura e verifica finale crediti
colab-colibri stop
colab sessions
colab usage
```

---

### Caso 9 — `L4` con retry estesi e fallback automatico su `T4 High-RAM`
```powershell
# PowerShell: prova L4 fino a 6 volte (attesa progressiva 20s, 40s, 60s...), poi passa a T4 High-RAM
colab-colibri -AllocRetries 5 -AllocRetryDelaySec 20 -FallbackGpu T4 -SyncOpenCode
```
```bash
# Linux / macOS
./colab-colibri.sh --alloc-retries 5 --alloc-retry-delay 20 --fallback-gpu T4
```
- **Nota**: gli errori non transitori (es. `HTTP 400`, acceleratore non abilitato) interrompono subito i tentativi senza attese inutili.

---

### Caso 10 — Avvio VM dal browser Colab e `attach` dalla CLI (`-Attach`)
Se preferisci allocare la `L4` dall'interfaccia web di Google Colab:
1. Apri `https://colab.research.google.com/`, scegli il tipo di runtime **L4** e clicca **Connetti**.
2. Sul terminale locale aggancia la VM e avvia Colibri:
```powershell
# Tutto in un solo comando (la VM esterna resta accesa anche dopo Ctrl+C sul tunnel)
colab-colibri -Attach -SyncOpenCode
```
```bash
# Linux / macOS
./colab-colibri.sh --attach
```
In alternativa, puoi agganciare prima la sessione e poi gestirla con `--reuse-session` / `-ReuseSession`:
```powershell
colab-colibri attach
colab-colibri -ReuseSession
```
Per rilasciare definitivamente la VM al termine: `colab-colibri stop` oppure disconnetti il runtime dal browser Colab.

---

### Caso 11 — Esporre `colab-colibri/active` dentro Codex tramite `codex-router`
Se usi **[codex-router](https://github.com/duolahypercho/codex-router)** su Windows, puoi registrare il tunnel locale `http://127.0.0.1:8000/v1` come generic provider e pubblicare `colab-colibri/active` nel model picker di Codex:
```powershell
# 1. Configura (o aggiorna) colab-colibri/active in codex-router e ripubblica il catalogo
colab-colibri sync-codex-router -RestartCodexRouter

# 2. Chiudi completamente e riapri Codex (App o CLI) per ricaricare il picker
# 3. Avvia Colibri su Colab con il tunnel locale
colab-colibri -FallbackGpu T4
```
- Se cambi porta, context window o modello su Colibri (es. `-LocalPort 8081 -Ctx 131072 -Model qwen3-coder -Efforts low,medium,high,xhigh`), puoi sincronizzare in un solo comando:
  ```powershell
  colab-colibri -LocalPort 8081 -Ctx 131072 -Model qwen3-coder -Efforts low,medium,high,xhigh -SyncCodexRouter -RestartCodexRouter
  ```
- **Nota effort**: il picker di Codex scarta `off`, mentre Qwen4-35B-A3B rifiuta `medium` (HTTP 400). Per questo `sync-codex-router` filtra `off` e pubblica `low`, `high`, `xhigh` come default per `qwen4*`.

---

### Caso 12 — Orchestrazione headless da Antigravity tramite `opencode-orchestrator`
Se usi il plugin Antigravity `opencode-orchestrator` insieme a un tunnel `colab-colibri` attivo (`127.0.0.1:8000`), puoi delegare task headless a OpenCode sulla VM Colab con i seguenti parametri:
```python
# 1. Discovery live di colab-colibri/active e verifica preset
opencode_health()
opencode_models(provider="colab-colibri")

# 2. Esecuzione sincrona con preset dedicato (colab-colibri/active#high)
opencode_run(
    cwd="/path/to/repo",
    preset="colab-colibri",
    prompt="Implementa la funzione di parsing e aggiungi i test unitari.",
)

# 3. Override effort tramite alias 'colibri' (low, high, xhigh; evitare medium su Qwen4)
opencode_run(
    cwd="/path/to/repo",
    provider="colibri",
    reasoning_effort="xhigh",
    prompt="Analizza i colli di bottiglia nel modulo I/O e proponi una patch.",
)

# 4. Code review non distruttiva (/review nativo)
opencode_review(
    cwd="/path/to/repo",
    mode="command",
    uncommitted=True,
    preset="colab-colibri",
)

# 5. Avvio asincrono in background
opencode_start(
    cwd="/path/to/repo",
    preset="colab-colibri",
    prompt="Aggiungi test per i casi limite del modulo cache.",
)
```
- **Nota**: evita `preset="standard"` (`medium` genera HTTP 400 su Qwen4-35B-A3B); con `--kv-slots 1` di default su Colibri, più `opencode_start` paralleli vengono eseguiti in coda FIFO.

---

### Caso 13 — Gestire la cache locale dei binari CUDA (`cache`, `-RebuildCache`, `-NoBuildCache`)
La cache dei binari CUDA compilati è **attiva di default**: al primo avvio su `L4` o `T4` salva l'archivio `.tar.xz` in locale, così ai lanci successivi `make` salta la compilazione `nvcc` (riducendo il bootstrap al solo download del modello).
```powershell
# Ispeziona gli archivi salvati localmente (dimensione, data, totale)
colab-colibri cache

# Forza una ricompilazione pulita e aggiorna la cache locale
colab-colibri -RebuildCache

# Disabilita temporaneamente la cache binaria per questa esecuzione
colab-colibri -NoBuildCache

# Svuota tutti gli archivi della cache locale
colab-colibri cache -ClearCache
```
```bash
# Linux / macOS
./colab-colibri.sh cache
./colab-colibri.sh --rebuild-cache
./colab-colibri.sh --no-build-cache
./colab-colibri.sh cache --clear-cache
```

---

### Caso 14 — Monitorare il consumo giornaliero di Compute Units (`usage`)
Ogni avvio e spegnimento gestito da `colab-colibri` registra automaticamente il saldo in `usage-log.jsonl`, permettendo di consultare i consumi giornalieri e per sessione anche se Colab non espone uno storico lato server:
```powershell
# Snapshot live + consumo di oggi, ultimi 7 giorni e ultime sessioni
colab-colibri usage

# Solo il riepilogo di oggi (senza tabella multi-giorno)
colab-colibri usage -Today

# Finestra di 30 giorni leggendo solo il registro locale (offline)
colab-colibri usage -Days 30 -NoFetch
```
```bash
# Linux / macOS
./colab-colibri.sh usage
./colab-colibri.sh usage --today
./colab-colibri.sh usage --days 30 --no-fetch
```

---

### Caso 15 — Monitorare live le fasi di avvio e il backend (`watch`)
Da un secondo terminale puoi osservare in tempo reale allocazione VM, compilazione CUDA (`build-cuda.log`), velocità di download del modello, stato di Colibri (`serve.log`), utilizzo GPU/VRAM e stato del tunnel locale senza interrompere il tunnel SSH attivo:
```powershell
# Monitoraggio continuo ogni 5 secondi (default)
colab-colibri watch

# Controllo singolo senza pulire lo schermo, su sessione dedicata
colab-colibri watch -Once -NoClear -Session colibri

# Aggiornamento ogni 10 secondi
colab-colibri watch -IntervalSec 10
```
```bash
# Linux / macOS
./scripts/colab-colibri.sh watch
./scripts/colab-colibri.sh watch --once --no-clear
./scripts/colab-colibri.sh watch --interval 10
```
