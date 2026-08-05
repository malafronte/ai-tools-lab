# Analisi: SDK `glmocr` — Ollama (non praticabile) vs vLLM (funziona)

> **Verifica sperimentale del 5 agosto 2026** sulla possibilità che l'SDK
> `glmocr` migliori le prestazioni di GLM-OCR.
>
> **Verdetto in due tempi**:
> 1. **SDK + Ollama: NON praticabile** (§1-§6). Le regioni degenerano in loop
>    di ripetizione: ~10× più lento e output garbage rispetto alla modalità
>    Ollama a pagina intera. La causa è il serving Ollama (renderer custom),
>    non il modello.
> 2. **SDK + vLLM: FUNZIONA** (§8). Con il backend ufficiale la stessa
>    pipeline produce output puliti ed è 3-10× più veloce della modalità
>    Ollama a pagina intera, con layout analysis e 63/70 immagini DOCX lette.
>    Dettagli nel report
>    [`batch-2026-08-05-vllm`](../batch-2026-08-05-vllm/REPORT-elaborazione.md).

---

## 1. Domanda e contesto

Il documento comparativo
[`ai-tools/confronto-strumenti-conversione-documenti.md`](../../../ai-tools/confronto-strumenti-conversione-documenti.md)
segnalava, al punto 4 della sezione "Trasparenza metodologica e limiti", che
GLM-OCR era stato testato **solo via Ollama** e che l'SDK `glmocr` (layout
detection `PP-DocLayoutV3` + OCR a regioni parallele) non era stato esercitato,
suggerendo una "possibile evoluzione futura" per recuperare la layout analysis
mancante (tabelle, figure).

Questa analisi verifica quella possibilità in modo controllato.

### Setup

- **Hardware**: AMD Ryzen 7 8845HS, 62 GB RAM, NVIDIA RTX 4060 Laptop (8 GB VRAM)
- **Modello**: `glm-ocr:latest` (Ollama 0.32.5, 1,1B F16, 2,9 GB VRAM, 100% GPU)
- **SDK**: `glmocr==0.1.5` (PyPI) + `torch==2.13.0+cpu` + `transformers==5.14.1`,
  layout model `PaddlePaddle/PP-DocLayoutV3_safetensors` su CPU
- **Pipeline SDK**: `PageLoader` → `PPDocLayoutDetector` (layout, CPU) →
  `OCRClient` (OCR regioni in parallelo via Ollama `/api/generate`,
  `api_mode: ollama_generate`) → `ResultFormatter`
- **Rendering PDF**: pypdfium2 a 150 DPI (come gli altri benchmark)
- **Config**: `config-sdk.yaml` (`max_workers: 8`, `max_tokens: 512`,
  `temperature: 0.0`, `top_k: 1`, `repeat_penalty: 1.1`,
  `task_prompt_mapping` text/table/formula)

La configurazione Ollama segue la guida ufficiale
[`examples/ollama-deploy/README.md`](https://github.com/zai-org/GLM-OCR/blob/main/examples/ollama-deploy/README.md)
del progetto.

---

## 2. La pipeline SDK funziona meccanicamente

L'installazione e l'integrazione con Ollama **funzionano** end-to-end:

- **Layout detection (PP-DocLayoutV3 via transformers, CPU)**: corretta e
  stabile a 150 DPI. Esempi (conto regioni rilevate per pagina):
  - doc 01 pag 1 @150 DPI: 2 `doc_title`, 11 `text`, 4 `paragraph_title`,
    1 `table`, 5 `image`, 1 `number` (23 regioni totali)
  - doc 02 pag 9 @150 DPI: `header`, 2 `figure_title`, `chart`,
    `paragraph_title`, `text`, `footnote`, `number`
  - La qualità del layout è **identica a 150 e 200 DPI** (testato):
    si può mantenere 150 DPI per coerenza con gli altri benchmark.
- **Chiamate OCR**: il client `OCRClient` in modalità `ollama_generate`
  converte correttamente il formato OpenAI → Ollama `/api/generate`
  (immagini come base64, prompt testuale, `options` mappate).
- **Formatter**: produce Markdown aggregando le regioni nell'ordine di layout,
  con heading automatici per `doc_title` (`#`) e `paragraph_title` (`##`).

Quindi **l'SDK in sé è integro**. Il problema è il modello Ollama sulle
regioni (§3).

### 2.1 Avvertenza: differenza tra PyPI 0.1.5 e `main` di GitHub

La versione pubblicata su PyPI (`glmocr==0.1.5`) **differsice** dal branch
`main` di GitHub in tre file: `config.py`, `ocr_client.py`,
`postprocess/result_formatter.py`. La differenza funzionalmente rilevante è in
`ocr_client._convert_to_ollama_generate`:

- **GitHub `main`**: alla riga del prompt applica il fallback
  `"prompt": prompt if prompt else "Text Recognition:"`
- **PyPI 0.1.5**: manca il fallback — `"prompt": prompt` (può restare vuoto)

Di conseguenza, con la sola installazione di default e una `config.yaml`
minima, le richieste OCR partono con **prompt vuoto** e Ollama risponde con
output vuoto in ~2,6 s (nessun OCR effettivo). Per ottenere il comportamento
reale è **obbligatorio** impostare `pipeline.page_loader.task_prompt_mapping`
nella configurazione (testo/table/formula → `"Text Recognition:"` ecc.).
Questo è un "footgun" documentato qui per riproducibilità.

---

## 3. Il modello `glm-ocr:latest` degenera su qualunque crop di regione

Questa è la scoperta chiave, verificata con esperimenti controllati A/B sullo
stesso rendering (doc 01 pag 1, 150 DPI, pypdfium2). Tutte le chiamate dirette
a Ollama `/api/generate`, `num_predict: 2048`, `temperature: 0.0`.

| # | Input | Aspect ratio | Tempo | Caratteri | Esito |
|---|---|---:|---:|---:|---|
| a | Pagina intera 1242×1755 | 1,4:1 | 10,7 s | 1 501 | ✅ trascrizione corretta |
| e | Metà superiore 1242×877 | 1,4:1 | 6,6 s | 900 | ✅ corretta |
| b | Crop `doc_title` 362×33 (smart-resize SDK → 364×28) | 11:1 | 21,3 s | 2 736 | ❌ loop ```` ``` ```` ripetuti |
| c | Crop ×3 upscale | — | 21,4 s | 5 643 | ❌ loop `---` ripetuti |
| d | Crop `min_pixels` 125440 → 840×84 | 10:1 | 21,3 s | 5 623 | ❌ loop `---` ripetuti |
| g | Crop title con padding bianco a 2:1 | 2:1 | 21,6 s | 2 740 | ❌ loop |
| i | (g) + prompt italiano lungo | 2:1 | 21,8 s | 7 067 | ❌ loop (ripete il prompt) |
| f | Blocco paragrafo 1040×250 | 3,5:1 | 21,7 s | 5 638 | ❌ loop (testo corretto + coda) |
| f2 | (f) + prompt italiano | 3,5:1 | 22,0 s | 5 982 | ❌ loop |
| f3 | (f) in formato PNG | 3,5:1 | 22,0 s | 5 554 | ❌ loop |
| h | Riga singola a piena larghezza | 30:1 | 21,6 s | 2 804 | ❌ loop |
| j | (f) + `repeat_penalty` 1,5 | 3,5:1 | 22,1 s | 6 388 | ❌ loop |
| k | (f) + `repeat_penalty` 2,0 | 3,5:1 | 21,7 s | 4 327 | ❌ loop |
| l | (f) + `repeat_penalty` 1,3, `num_predict` 512 | 3,5:1 | 7,1 s | 1 385 | ⚠️ troncato (coda garbage) |
| — | (f) via `/api/chat` `think:false` `num_ctx` 32768 | 3,5:1 | 28,1 s | 5 644 | ❌ loop |

**Letture rigorose:**

1. **La pagina intera e la mezza pagina funzionano** (output pulito, stop naturale).
2. **Qualunque crop degenera in loop di ripetizione**, indipendentemente da:
   - aspect ratio (testati 2:1, 3,5:1, 10:1, 11:1, 30:1),
   - dimensione assoluta (362×33, 840×84, 1040×250),
   - formato (JPEG, PNG),
   - prompt ("Text Recognition:", prompt italiano lungo),
   - endpoint (`/api/generate`, `/api/chat`),
   - `repeat_penalty` (1,1 → 2,0),
   - `num_ctx` (default, 32768).
3. Il pattern del loop è **sempre lo stesso**: il modello trascrive
   correttamente l'inizio (50–300 caratteri), poi non emette EOS e continua a
   generare fino al cap `num_predict`. È **la stessa classe di degenerazione**
   già osservata nel benchmark precedente sulle immagini del DOCX (60% in loop),
   ma qui colpisce il cuore stesso dell'SDK: l'OCR delle regioni.
4. Abbassare `num_predict` (es. 512) **taglia** la coda garbage (~7 s/regione
   invece di ~21 s) ma non la elimina: l'output resta "testo corretto + coda".

### 3.1 Perché accade (causa radice)

`glm-ocr:latest` è un modello OCR RL-fine-tuned da 0,9B/1,1B parametri. Sulle
**pagine intere** il contenuto da trascrivere è abbondante e il modello emette
EOS in modo affidabile alla fine. Sui **crop di regione** (per definizione più
piccoli e con meno testo) il modello, esaurito il testo reale, **non emette EOS**
e continua a generare ripetizioni. La pipeline SDK è strutturalmente basata su
crop di regione (PP-DocLayoutV3 → crop → OCR), quindi è **incompatibile per
costrutto** con questo deployment del modello.

Il `ResultFormatter` dell'SDK ha una mitigazione (`clean_repeated_content`) ma
interviene solo su contenuti ≥ 2048 caratteri e rileva solo ripetizioni con
unità ≥ 10 caratteri ripetuta ≥ 10 volte, oppure una singola linea che copre
≥ 80% del testo. Le code generate (frasi semi-varie, `---`, ```` ``` ````)
non soddisfano sempre questi criteri e non vengono ripulite.

---

## 4. Misura empirica sulla pipeline completa (doc 01, interrotta)

Esecuzione di `scripts/run_sdk.py 01` con `config-sdk.yaml`
(`max_tokens: 512`, `max_workers: 8`, `OLLAMA_NUM_PARALLEL: 2`). Log originale
in `evidenze/run01.log`.

| Pagina | Tempo | Regioni | Caratteri output | Caratteri reali (stimati) | Rapporto garbage |
|---:|---:|---:|---:|---:|---:|
| 1 | 87,7 s | 23 | 18 677 | ~1 500 | ~12× |
| 2 | 114,7 s | 35 | 24 003 | ~1 500 | ~16× |
| 3 | 124,1 s | 29 | 28 001 | ~1 500 | ~19× |
| 4 | 130,2 s | 30 | 31 987 | ~1 500 | ~21× |
| 5 | 112,5 s | 29 | 21 040 | ~1 500 | ~14× |
| **Media** | **~114 s** | **~29** | **~24 700** | **~1 500** | **~16×** |

**Confronto con la modalità Ollama singola (benchmark `batch-2026-08-04`):**

| Metrica | Ollama singolo (pagina intera) | SDK + Ollama (regioni) | Delta |
|---|---:|---:|---|
| Tempo per pagina (doc 01) | **10,9 s** | **~114 s** | **~10× più lento** |
| Caratteri output per pagina | ~1 600 (puliti) | ~24 700 (per lo più garbage) | ~15× più lungo |
| Qualità testo | ✅ eccellente, zero refusi | ❌ regioni in loop, testo irrecuperabile | — |
| Tempo proiettato doc 01 (22 pag) | 240,5 s (~4 min) | ~42 min | — |

L'esecuzione è stata **interrotta dopo 5 pagine** (~10 min) per decisione: a
~114 s/pagina il documento 01 avrebbe richiesto ~42 min, e i documenti 03/04
sarebbero stati peggiori (doc 03: 70 immagini × regioni; doc 04: manoscritto
mal rilevato dal layout). La proiezione per l'intero benchmark era di **molte
ore con output in gran parte non utilizzabile**.

### 4.1 Problemi operativi aggiuntivi

- **Death spiral da timeout**: con `max_workers: 32` (default SDK) e regioni
  degenerate da ~20 s, le richieste in coda su Ollama superano il
  `request_timeout` (300 s di default) e vengono ritentate (`retry_max_attempts`),
  moltiplicando il carico. Portare `max_workers` a 8 e `request_timeout` a 900
  ha contenuto il fenomeno ma non ha risolto la lentezza di fondo.
- **Layout su manoscritto (doc 04)**: PP-DocLayoutV3 rileva ~1 regione
  (`paragraph_title`, contenuto vuoto) sulla pagina manoscritta — il modello di
  layout è addestrato su stampa e non riconosce la grafia corsiva. Di
  conseguenza l'SDK produce output quasi vuoto sul manoscritto e il
  post-processing con visione non avrebbe testo grezzo da correggere.
- **Tabelle (doc 02)**: il layout rileva correttamente le regioni `table`, che
  vengono inviate con prompt "Table Recognition:", ma l'OCR degenera come tutte
  le altre regioni → nessuna tabella Markdown recuperata.

---

## 5. Cosa renderebbe praticabile l'SDK

L'SDK è progettato per un backend OCR che gestisca i crop di regione in modo
affidabile. Le opzioni:

1. **vLLM / SGLang** (pipeline ufficiale): il modello `zai-org/GLM-OCR` (BF16)
   servito tramite vLLM (`vllm serve`) o SGLang. Sono motori Linux-only: su
   questa macchina richiedono **Docker + WSL2** (già presenti, usati per
   MinerU). È una deploy diversa e più pesante (come MinerU), non il setup
   "semplice Ollama". Con vLLM il modello gestisce i crop di regione come
   previsto e l'SDK esprime tutto il suo valore (layout, tabelle, formule,
   parallelismo).
2. **MaaS (API cloud Zhipu)**: forwarding puro al servizio cloud; serve una
   chiave API a pagamento. Nessuna GPU locale, ma dipendenza da rete e costo.
3. **Ollama**: **non praticabile** per l'OCR a regioni, come dimostrato.

---

## 6. Conclusioni

1. **L'installazione dell'SDK non migliora GLM-OCR nel setup Ollama**: lo
   peggiora di ~10× in velocità e produce output dominato da loop di
   ripetizione. Il setup **SDK + Ollama è dichiarato non praticabile**.
2. **La causa è il modello**, non l'SDK: `glm-ocr:latest` via Ollama degenera
   sistematicamente su qualunque crop di regione (§3), mentre funziona sulle
   pagine intere. La pipeline SDK è strutturalmente basata su crop → incompatibile.
3. **Il layout detection dell'SDK funziona** (PP-DocLayoutV3 via transformers
   su CPU, corretto e stabile a 150 DPI), ma è inutilizzabile senza un backend
   OCR affidabile sulle regioni.
4. **L'avvertenza metodologica** del documento comparativo ("l'SDK potrebbe
   recuperare la layout analysis — possibile evoluzione futura") è ora
   **risolta empiricamente**: **no, non via Ollama**. L'evoluzione futura, se
   si vuole, passa per vLLM/SGLang (deploy tipo MinerU).

### 6.1 Conseguenza sulle conclusioni del documento comparativo

Le raccomandazioni esistenti su GLM-OCR **non cambiano**:

- resta lo strumento con **setup più semplice** (`ollama pull glm-ocr`, 2,2 GB);
- resta **eccellente sul testo stampato a pagina intera** (zero refusi sui nomi
  propri, zero allucinazioni sulle figure);
- resta il **limite strutturale** su layout/tabelle/immagini in modalità Ollama;
- il limite non è superabile installando l'SDK nello stesso setup Ollama.

### 6.2 Artefatti lasciati nel repo

- `scripts/run_sdk.py`, `config-sdk.yaml`, `config-sdk-img.yaml`: runner e
  configurazione riproducibili del test negativo.
- `evidenze/run01.log`, `evidenze/run01.err.log`: log della pipeline interrotta
  dopo 5 pagine (doc 01).

---

## 7. Riproducibilità

```powershell
# Ambiente (venv uv esistente in ocr-tools/glm-ocr/.venv)
uv pip install --python ".venv\Scripts\python.exe" --index-url https://download.pytorch.org/whl/cpu torch torchvision
uv pip install --python ".venv\Scripts\python.exe" "glmocr[selfhosted]"

# Verifica end-to-end (scarica PP-DocLayoutV3_safetensors da HuggingFace al primo avvio)
.venv\Scripts\python.exe scripts/run_sdk.py check

# Ripete il test di pipeline (lento, output in gran parte garbage)
.venv\Scripts\python.exe scripts/run_sdk.py 01
```

Gli esperimenti controllati di degenerazione (§3) sono riproducibili con
chiamate dirette a `http://localhost:11434/api/generate` con prompt
`"Text Recognition:"` e immagini crop a scelta; vedere le note interne a
`scripts/run_sdk.py` per i dettagli dei casi testati.

---

## 8. Aggiornamento (5 agosto 2026, sera): verifica con backend vLLM

Dopo il verdetto negativo su Ollama, la stessa pipeline SDK è stata esercitata
con il backend **ufficiale vLLM** (Docker/WSL2, `vllm/vllm-openai:v0.19.0`,
modello `zai-org/GLM-OCR` BF16 su GPU, layout sempre su CPU). Risultati
completi in
[`output/batch-2026-08-05-vllm/REPORT-elaborazione.md`](../batch-2026-08-05-vllm/REPORT-elaborazione.md).

### 8.1 Verdetto

**Il backend è la causa della degenerazione: con vLLM i crop funzionano.**

Test A/B sullo stesso rendering (doc 01 pag 1, 150 DPI):

| Input | Ollama | vLLM |
|---|---|---|
| Pagina intera | 10,7 s — pulito | 6,8 s — pulito |
| Blocco paragrafo 1040×250 | 21,7 s — **loop** | 0,8 s — **trascrizione corretta** |
| Crop titolo 362×33 | 21,3 s — **loop** | 0,1 s — output minimo ("---"), nessun loop |

Il modello riconosce i crop di regione quando servito con il preprocessing
nativo di transformers (vLLM); il renderer custom di Ollama
(`RENDERER glm-ocr`) rompe il comportamento EOS sui crop.

### 8.2 Risultati benchmark SDK + vLLM (stessi 4 documenti, stesse modalità)

| # | Documento | Ollama singolo | SDK + vLLM | Delta |
|---|---:|---:|---|
| 01 | Scansione tedesco (22 pag) | 240,5 s | 70,2 s | 3,4× più veloce |
| 02 | PDF digitale (10 pag) | 95,4 s | 31,0 s | 3,1× più veloce |
| 03 | DOCX (70 img) | 1101,0 s — 28/70 ok | 112,2 s — **63/70 ok, 1 loop, 6 vuoto** | 9,8× più veloce |
| 04 | Manoscritto (4 pag) | 42,9 s | 14,0 s | 3,1× più veloce |
| 04+ | + post qwen3.6:35b visione | 158,8 s | 158,6 s | parità |
| | **Totale OCR** | **1479,8 s** | **227,4 s** | **6,5× più veloce** |

Qualità: umlauti e nomi propri perfetti (doc 01), heading strutturali `#`/`##`,
immagini estratte; loop residui 1/70 (1,4%); manoscritto: post-processing che
recupera 5/8 termini chiave (lieve arretramento su FUCINA/TORMENTO/SUFFRAGGI).

### 8.3 Limiti residui (documentati)

1. **Tabelle**: il layout detector non etichetta le tabelle di questo report
   come regioni `table` a 150 DPI → output appiattito. La capacità esiste:
   un crop di tabella con prompt "Table Recognition:" restituisce `<table>`
   HTML corretta in 3,2 s. È un limite di detection, non di OCR.
2. **Manoscritto**: l'OCR a regioni dà testo grezzo leggermente diverso dal
   pagina-intera; il post-processing recupera i termini principali ma perde
   2-3 termini che il flusso Ollama recuperava.
3. **Deploy**: Docker + WSL2 + vLLM (stile MinerU) — il setup perde la
   semplicità di Ollama. Su questa macchina è stato necessario inoltre
   `pip install 'transformers>=5.3.0' 'mistral-common>=1.11.5'` nel container
   (guida ufficiale + fix di un NameError di transformers 5.14.1).

### 8.4 Conclusione aggiornata

L'SDK `glmocr` **migliora drasticamente GLM-OCR** — ma solo con il backend
vLLM/SGLang per cui è progettato. Con Ollama il setup resta **non
praticabile** (§1-§6). Le raccomandazioni del documento comparativo cambiano
per chi può accettare il deploy Docker: GLM-OCR diventa competitivo in
velocità (vicino a PaddleOCR) e funzionalità (layout, immagini) mantenendo la
qualità testuale eccellente.
