# Guida all'installazione di GLM-OCR (SDK `glmocr`) — solo Docker + vLLM funziona

> **Stato**: 5 agosto 2026, verificato su Windows 11 + Docker Desktop (WSL2) +
> NVIDIA RTX 4060 Laptop (8 GB VRAM).
>
> **In breve**: delle modalità di utilizzo dell'SDK `glmocr` provate, **l'unica
> che funziona è Docker + vLLM**. L'SDK con backend Ollama (la strada più
> "semplice" sulla carta, documentata dal progetto stesso) **degenera in loop
> di ripetizione sistematici** sulle regioni. Questa guida documenta l'intero
> percorso: le alternative, perché falliscono, e la procedura completa che ha
> funzionato (container + fix + uso da riga di comando).

---

## 1. Le modalità di utilizzo di GLM-OCR

| Modalità | Serve | Stato (testato 5/8/2026) | Esito |
|---|---|---|---|
| **Modello singolo via Ollama** (`ollama pull glm-ocr:latest`, OCR a pagina intera) | Ollama | ✅ funziona | Benchmark base: qualità testuale eccellente, ~11 s/pagina, ma niente layout e loop sulle immagini (60% nel DOCX) |
| **SDK `glmocr` + Ollama** (layout + OCR a regioni) | Ollama + SDK | ❌ **non praticabile** | Ogni crop di regione degenera in loop di ripetizione (vedi §2) |
| **SDK `glmocr` + vLLM via Docker** (pipeline ufficiale) | Docker Desktop + WSL2, GPU NVIDIA | ✅ **funziona** | Layout analysis + OCR a regioni parallele, 6,5× più veloce del solo Ollama, loop residui 1,4% |
| **SDK `glmocr` + SGLang** (alternativa a vLLM) | Docker + WSL2 | ⚠️ non testata | Teoricamente equivalente a vLLM (motore supportato dall'SDK); non provata in questo lab |
| **MaaS (API cloud Zhipu)** (`pip install glmocr` + chiave API) | Chiave API a pagamento da open.bigmodel.cn | ⚠️ non testata | Nessuna GPU locale; richiede account e rete; non riproducibile offline |
| **MLX (Apple Silicon)** | Mac con chip Apple | n.d. | Non applicabile a questa macchina |

**Regola pratica**: se vuoi solo OCR di pagine intere con setup minimale →
Ollama. Se vuoi la pipeline completa (layout, tabelle, immagini, velocità) →
**Docker + vLLM**. Non perdere tempo con SDK + Ollama.

---

## 2. Perché solo Docker + vLLM funziona

La pipeline SDK è strutturalmente basata su **crop di regione**: il layout
detector (PP-DocLayoutV3) individua le regioni (titoli, paragrafi, tabelle,
immagini) e ogni regione viene ritagliata e inviata al modello per l'OCR.

Il problema è il **serving**:

- **Ollama** serve `glm-ocr:latest` con un renderer multimodale custom
  (`RENDERER glm-ocr` nel Modelfile). Sui crop di regione il modello non emette
  il token di stop (EOS): trascrive correttamente l'inizio e poi **ripete
  all'infinito** finché non scatta il limite `num_predict`. Verificato con
  aspect ratio da 2:1 a 30:1, prompt diversi, `repeat_penalty` 1,1-2,0,
  `/api/generate` e `/api/chat`: sempre loop.
- **vLLM** serve il modello con il **preprocessing nativo di transformers**
  (lo stesso con cui il modello è stato addestrato): sugli stessi crop
  trascrive correttamente e si ferma con EOS.

Test A/B decisivo (stesso crop "blocco paragrafo" 1040×250 dal doc 01):

| Backend | Tempo | Output |
|---|---|---|
| Ollama | 21,7 s | 5.638 caratteri — loop (`---` ripetuti) |
| vLLM | 0,8 s | 233 caratteri — trascrizione corretta |

Dettagli e dati completi:
[`output/batch-2026-08-05-sdk/ANALISI-SDK.md`](output/batch-2026-08-05-sdk/ANALISI-SDK.md)
e
[`output/batch-2026-08-05-vllm/REPORT-elaborazione.md`](output/batch-2026-08-05-vllm/REPORT-elaborazione.md).

---

## 3. Prerequisiti

- **Docker Desktop** con backend **WSL2** (già presente su questa macchina,
  usato anche per MinerU) — avviare Docker Desktop prima di iniziare.
- **GPU NVIDIA con driver recente** (verificato: driver 596.36) — il
  passthrough Docker→GPU passa da WSL2.
- **Spazio disco**: immagine vLLM ~6 GB + modello BF16 ~2,5 GB + layout model
  ~50 MB.
- **Accesso a HuggingFace** per il modello `zai-org/GLM-OCR` (pubblico, senza
  token) e `PaddlePaddle/PP-DocLayoutV3_safetensors`.
- **Python 3.12** con `uv` (per l'ambiente locale dell'SDK).

---

## 4. Installazione passo-passo (Docker + vLLM)

### 4.1 Verifica che Docker veda la GPU

```powershell
# Docker daemon attivo?
docker version --format '{{.Server.Version}}'

# GPU visibile da un container (scarica un'immagine minima la prima volta)
docker run --rm --gpus all nvidia/cuda:12.6.0-base-ubuntu22.04 nvidia-smi
# atteso: NVIDIA GeForce RTX 4060 Laptop GPU, 8188 MiB
```

Se `nvidia-smi` non è visibile nel container, Docker Desktop non ha il supporto
GPU (WSL2): risolvere prima di procedere.

### 4.2 (Consigliato) Scaricare il modello sull'host prima di creare il container

Il download dentro il container via HuggingFace si è rivelato **lento e
instabile** (stalli a ~2 MB/s, file `.incomplete`). Scaricarlo sull'host con lo
script del repo è più affidabile (resume + retry automatici) e poi si monta la
cache nel container:

```powershell
# Nella cartella ocr-tools/glm-ocr, con il venv pronto (vedi §5)
.venv\Scripts\python.exe scripts/download_glm_hf.py
# atteso: [download] COMPLETATO in ...s -> C:\Users\<utente>\.cache\huggingface\hub\models--zai-org--GLM-OCR\snapshots\<hash>
```

Verifica che non ci siano file parziali e che il peso sia presente:

```powershell
$base = "$env:USERPROFILE\.cache\huggingface\hub\models--zai-org--GLM-OCR"
(Get-ChildItem $base -Recurse -Filter "*.incomplete").Count   # deve essere 0
Get-ChildItem "$base\blobs" | Sort-Object Length -Descending | Select-Object -First 1
# atteso: blob di ~2.5 GB (model.safetensors)
```

> Senza questo passaggio il container scarica il modello da solo nel volume
> `glm-hf-cache` — funziona, ma è lento e soggetto a stalli.

### 4.3 Creazione del container vLLM

```powershell
docker run -d `
  --gpus all `
  --name glm-ocr-vllm `
  -p 8080:8080 `
  -v "$env:USERPROFILE\.cache\huggingface:/root/.cache/huggingface" `
  --entrypoint /bin/bash `
  vllm/vllm-openai:v0.19.0-ubuntu2404 -c `
  "pip install --no-cache-dir 'transformers>=5.3.0' 'mistral-common>=1.11.5' >/dev/null 2>&1 && `
   exec vllm serve zai-org/GLM-OCR --served-model-name glm-ocr --port 8080 `
   --max-model-len 32768 --gpu-memory-utilization 0.85"
```

Spiegazione dei parametri:

| Parametro | Significato |
|---|---|
| `--gpus all` | espone la GPU NVIDIA al container (via WSL2) |
| `-p 8080:8080` | porta del servizio OpenAI-compatible (l'SDK la usa) |
| `-v "<cache HF host>:/root/.cache/huggingface"` | monta la cache scaricata al §4.2: niente download nel container |
| `--entrypoint /bin/bash -c "..."` | esegue i fix (§4.4) prima di avviare vLLM |
| `--served-model-name glm-ocr` | nome modello esposto (deve combaciare con `config-vllm.yaml`) |
| `--max-model-len 32768` | finestra di contesto (sufficiente per pagine/regioni) |
| `--gpu-memory-utilization 0.85` | quota VRAM (su 8 GB: ~7 GB per vLLM, KV cache 63.520 token) |

### 4.4 I fix obbligatori dentro il container

Sono **due** e senza entrambi il server non funziona:

1. **`transformers>=5.3.0`** — l'immagine vLLM v0.19.0 porta una transformers
   che **non riconosce l'architettura `glm_ocr`** (errore: *"The checkpoint you
   are trying to load has model type `glm_ocr` but Transformers does not
   recognize this architecture"*). È lo stesso requisito della guida ufficiale
   del progetto.
2. **`mistral-common>=1.11.5`** — con transformers 5.14.1, il modulo
   `transformers/tokenization_mistral_common.py` importa `SpecialTokens` da
   mistral-common **solo se disponibile e se la versione è ≥ 1.11.5**. Senza
   (o con 1.11.0), ogni richiesta di chat fallisce con
   `NameError: name 'SpecialTokens' is not defined`. La versione 1.11.0
   installata da default non basta: serve ≥ 1.11.5.

Il comando di creazione al §4.3 li installa automaticamente a ogni avvio
(l'installazione è idempotente: pochi secondi). Se il container è già stato
creato senza, si possono applicare a caldo:

```powershell
docker exec glm-ocr-vllm python3 -m pip install --no-cache-dir 'transformers>=5.3.0' 'mistral-common>=1.11.5'
# poi RIAVVIARE il container (i check di disponibilità sono cachati nel processo)
docker restart glm-ocr-vllm
```

### 4.5 Verifica che il servizio sia pronto

```powershell
# Attesa del caricamento (pesi ~2,5 GB: 2-4 minuti con il mount Windows→WSL2)
docker logs glm-ocr-vllm --since 3m | Select-String "Application startup complete"

# Lista modelli esposti (risposta JSON con id "glm-ocr")
curl.exe -s http://localhost:8080/v1/models

# Test rapido di inferenza con un'immagine qualsiasi (vedi §6 per l'uso SDK)
```

Quando è pronto i log contengono anche:
`GPU KV cache size: 63,520 tokens` e `Application startup complete`.

---

## 5. Ambiente locale (venv e configurazione SDK)

Il runner del benchmark (`scripts/run_sdk.py`) usa l'SDK `glmocr` dal venv del
progetto:

```powershell
# Nella cartella ocr-tools/glm-ocr
uv venv --python 3.12.13 .venv
uv pip install --python ".venv\Scripts\python.exe" --index-url https://download.pytorch.org/whl/cpu torch torchvision
uv pip install --python ".venv\Scripts\python.exe" "glmocr[selfhosted]"
```

Note:
- **torch CPU** volutamente: il layout detection gira in CPU per lasciare la
  GPU intera a vLLM (configurazione raccomandata dal progetto per schede singole).
- Il primo uso scarica `PaddlePaddle/PP-DocLayoutV3_safetensors` da HuggingFace
  (~50 MB) nella cache dell'SDK (host).

File di configurazione nel repo:

| File | Uso |
|---|---|
| `config-vllm.yaml` | SDK → vLLM (porta 8080, `api_mode: openai`, `max_tokens: 4096`) |
| `config-vllm-img.yaml` | SDK → vLLM per il documento 03 (`max_tokens: 2048`) |
| `config-sdk.yaml` / `config-sdk-img.yaml` | varianti SDK → Ollama (documentate come benchmark negativo; non usare) |

---

## 6. Uso da riga di comando

### 6.1 Attivare vLLM

```powershell
# Se il container esiste già (fermo): riavvio
docker start glm-ocr-vllm

# Se non esiste: crearlo ex-novo con il comando del §4.3

# Attesa del serving
docker logs glm-ocr-vllm --since 2m | Select-String "Application startup complete"
```

> Il container riavviato riesegue il comando di creazione: ri-installa i fix
> (rapido, idempotente) e riavvia `vllm serve`. Il modello è nella cache
> montata, quindi non viene riscaricato.

### 6.2 Eseguire il benchmark (i 4 documenti del lab)

```powershell
# Nella cartella ocr-tools/glm-ocr, con .venv pronto e vLLM su (porta 8080)
$env:GLM_SDK_CONFIG    = "C:\Users\genna\source\repos\ai-tools-lab\ocr-tools\glm-ocr\config-vllm.yaml"
$env:GLM_SDK_CONFIG_IMG = "C:\Users\genna\source\repos\ai-tools-lab\ocr-tools\glm-ocr\config-vllm-img.yaml"
$env:GLM_SDK_OUT       = "C:\Users\genna\source\repos\ai-tools-lab\ocr-tools\glm-ocr\output\batch-2026-08-05-vllm"
$env:PYTHONIOENCODING  = "utf-8"

.venv\Scripts\python.exe scripts/run_sdk.py check   # smoke test end-to-end (1 pagina)
.venv\Scripts\python.exe scripts/run_sdk.py 01      # scansione tedesca (22 pag, ~70 s)
.venv\Scripts\python.exe scripts/run_sdk.py 02      # PDF digitale (10 pag, ~31 s)
.venv\Scripts\python.exe scripts/run_sdk.py 03      # DOCX, 70 immagini (~112 s)
.venv\Scripts\python.exe scripts/run_sdk.py 04      # manoscritto (4 pag, ~14 s)
```

Le variabili d'ambiente servono a:
- `GLM_SDK_CONFIG` / `GLM_SDK_CONFIG_IMG` → puntano il runner alle config vLLM
  (senza, usa di default quelle Ollama del benchmark negativo);
- `GLM_SDK_OUT` → cartella di output (di default è
  `output/batch-2026-08-05-sdk`).

Ogni comando scrive, nella cartella `GLM_SDK_OUT`:

| Documento | Output |
|---|---|
| 01 | `01-scanned-doc/01-scanned-doc-glm-sdk.md` + `.json` (tempi, regioni, label) |
| 02 | `02-structured-pdf/...` idem + conteggio righe pipe-table |
| 03 | testo nativo `03-structured-word-glm-sdk.md`, `03-structured-word-images-ocr-sdk.md`, raw `...-raw-sdk.jsonl` (stato ok/loop/vuoto per immagine), `images/` |
| 04 | `04-handwritten-italian-glm-sdk.md` + `.json` |
| — | `timings.json` (tutti i tempi) |

### 6.3 Post-processing del manoscritto (richiede Ollama, non vLLM)

Il correttore (`qwen3.6:35b-a3b-mtp-q4_K_M`) gira su **Ollama**. Le due GPU non
possono stare in VRAM insieme (vLLM ~7 GB + Ollama): si alternano.

```powershell
# 1. Ferma vLLM (libera la GPU)
docker stop glm-ocr-vllm

# 2. Riavvia Ollama (se non attivo)
Start-Process "ollama" -ArgumentList "app"

# 3. Post-processing CON visione (~2,5 min)
.venv\Scripts\python.exe scripts/run_sdk.py post04
# → output/batch-2026-08-05-vllm/04-handwritten-italian/04-handwritten-italian-post-qwen36-vision-sdk.md

# 4. (facoltativo) Per riusare vLLM
docker start glm-ocr-vllm
```

---

## 7. Gestione del container

```powershell
# Stato
docker ps -a --filter name=glm-ocr-vllm          # Exited / Up
docker logs glm-ocr-vllm --since 5m              # log recenti (compresi errori)

# Avvio / arresto
docker start glm-ocr-vllm
docker stop glm-ocr-vllm

# Riavvio (dopo modifiche ai fix)
docker restart glm-ocr-vllm

# Ricreazione da zero (cancella il container, NON l'immagine né il modello in cache)
docker rm -f glm-ocr-vllm
docker run -d ...   # comando del §4.3

# Pulizia completa (immagine + cache volume; il modello sull'host resta)
docker rmi vllm/vllm-openai:v0.19.0-ubuntu2404
docker volume rm glm-hf-cache        # solo se non si usa più il volume

# Liberare la GPU quando serve ad altro (es. Ollama)
docker stop glm-ocr-vllm
```

**Stato attuale della macchina**: il container `glm-ocr-vllm` esiste ed è
fermo (`Exited (0)`), con i fix installati nel layer — `docker start
glm-ocr-vllm` basta per riattivarlo.

---

## 8. Troubleshooting

| Sintomo | Causa | Soluzione |
|---|---|---|
| `Transformers does not recognize this architecture` (glm_ocr) | transformers dell'immagine vLLM troppo vecchia | `docker exec glm-ocr-vllm python3 -m pip install 'transformers>=5.3.0'`, poi `docker restart` |
| `NameError: name 'SpecialTokens' is not defined` a ogni richiesta | mistral-common assente o < 1.11.5 (requisito di transformers 5.14.1) | `docker exec glm-ocr-vllm python3 -m pip install 'mistral-common>=1.11.5'`, poi `docker restart` |
| HTTP 500 su tutte le richieste subito dopo i fix | check di disponibilità cachati nel processo in esecuzione | `docker restart glm-ocr-vllm` |
| Il modello non si scarica nel container (file `.incomplete`, stalli) | download HF lento/instabile | scaricare sull'host (§4.2) e montare la cache (`-v`), oppure usare il volume `glm-hf-cache` e riavviare |
| `curl http://localhost:8080/v1/models` vuoto | vLLM ancora in caricamento (pesi ~2,5 GB via mount WSL2: 2-4 min) | attendere `Application startup complete` nei log |
| Porta 8080 occupata | altro servizio sulla stessa porta | cambiare `-p 8081:8080` e `api_port` in `config-vllm.yaml` |
| `CUDA out of memory` / KV cache piccola | VRAM insufficiente (8 GB) | `--gpu-memory-utilization 0.85` (default documentato); su schede più piccole abbassare e ridurre `--max-model-len` |
| `warmup` del runner fallisce | Ollama fermo o modello scaricato | il runner usa Ollama solo per il warmup e per `post04`; per il solo OCR vLLM non serve |
| GPU occupata da Ollama quando serve vLLM | i due servizi competono per la VRAM | `ollama stop glm-ocr:latest` (o spegnere Ollama) prima di `docker start glm-ocr-vllm` |

---

## 9. Costi, note e riferimenti

- **Disco**: immagine vLLM ~6 GB, modello BF16 ~2,5 GB (cache HF host),
  layout model ~50 MB. Il volume `glm-hf-cache` (se usato) aggiunge altri
  ~2,5 GB.
- **Tempi di avvio**: primo avvio assoluto = pull immagine (~6 GB) + download
  modello; avvii successivi = 2-4 min (caricamento pesi via mount WSL2).
- **VRAM**: vLLM usa ~7 GB su 8; il layout detection gira in CPU nell'SDK.

Riferimenti:

| Documento | Contenuto |
|---|---|
| [`README.md`](README.md) | panoramica dei due benchmark (Ollama / SDK+vLLM) |
| [`output/batch-2026-08-05-vllm/REPORT-elaborazione.md`](output/batch-2026-08-05-vllm/REPORT-elaborazione.md) | report completo SDK+vLLM: tempi, qualità, comandi |
| [`output/batch-2026-08-05-sdk/ANALISI-SDK.md`](output/batch-2026-08-05-sdk/ANALISI-SDK.md) | perché SDK+Ollama non funziona e i test A/B |
| [`scripts/run_sdk.py`](scripts/run_sdk.py) | runner benchmark (subcomandi 01-04, post04, check) |
| [`scripts/download_glm_hf.py`](scripts/download_glm_hf.py) | download robusto di `zai-org/GLM-OCR` |
| [`config-vllm.yaml`](config-vllm.yaml) | config SDK → vLLM |
| [zai-org/GLM-OCR](https://github.com/zai-org/GLM-OCR) | repo ufficiale (guida Ollama in `examples/ollama-deploy/`) |
