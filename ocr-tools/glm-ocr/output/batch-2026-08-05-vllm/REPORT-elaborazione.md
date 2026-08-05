# Report di elaborazione batch GLM-OCR — SDK + vLLM — 5 agosto 2026

> **Pipeline**: SDK `glmocr==0.1.5` (layout detection `PP-DocLayoutV3` su CPU +
> OCR a regioni in parallelo) con backend **vLLM 0.19.0** (Docker/WSL2, CUDA)
> che serve `zai-org/GLM-OCR` (BF16, ~2,5 GB)
> **Hardware**: AMD Ryzen 7 8845HS, 62 GB RAM, NVIDIA RTX 4060 Laptop (8 GB VRAM)
> **Rendering PDF**: pypdfium2 a 150 DPI (identico agli altri benchmark)
> **vLLM**: `--max-model-len 32768 --gpu-memory-utilization 0.85`, KV cache 63.520 token
> **venv**: uv locale in `ocr-tools/glm-ocr/.venv` (Python 3.12.13)
> **Post-processing**: Ollama, `qwen3.6:35b-a3b-mtp-q4_K_M` con visione

---

## Sintesi esecutiva

**Con l'SDK + vLLM, GLM-OCR recupera layout analysis e parallelismo ed elimina
la degenerazione a loop: è 3-10× più veloce della modalità Ollama a pagina
intera e legge il 90% delle immagini del DOCX (vs 40%).**

| # | Documento | Ollama singolo (2026-08-04) | SDK + vLLM (questo batch) | Delta |
|---|---|---|---|---|
| 01 | Scansione tedesco (22 pag) | 240,5 s | **70,2 s** | **3,4× più veloce** |
| 02 | PDF digitale (10 pag) | 95,4 s | **31,0 s** | **3,1× più veloce** |
| 03 | DOCX (70 img) | 1101,0 s — 28/70 ok | **112,2 s — 63/70 ok** | **9,8× più veloce, 2,25× più immagini** |
| 04 | Manoscritto (4 pag) | 42,9 s | **14,0 s** | **3,1× più veloce** |
| 04+ | Manoscritto + post visione | 158,8 s | 158,6 s | parità |
| | **Totale OCR** | **1479,8 s (24'40")** | **227,4 s (3'47")** | **6,5× più veloce** |

---

## Documenti elaborati

> I 4 file di input sono identici a quelli dei benchmark precedenti
> (markitdown, MinerU, PaddleOCR, GLM-OCR via Ollama).

| # | File | Metodo | Modelli |
|---|---|---|---|
| 01 | `01-scanned-doc.pdf` | SDK: layout + OCR regioni parallele (vLLM) | `glm-ocr` BF16 |
| 02 | `02-structured-pdf-with images-and-tables.pdf` | SDK: layout + OCR regioni (vLLM) | `glm-ocr` BF16 |
| 03 | `03-structured-word-with-images.docx` | python-docx (testo nativo) + SDK su 70 immagini | `glm-ocr` BF16 |
| 04 | `04-handwritten-italian-scanned-doc.pdf` | SDK + post qwen3.6:35b (visione) | `glm-ocr` BF16 + qwen3.6:35b |

---

## Tempi di elaborazione (modelli caldi, 100% GPU per l'OCR)

### OCR via SDK + vLLM

| # | File | Tempo (s) | Regioni totali | Byte output | Esito |
|---|---|---|---|---|---|
| 01 | Scansione tedesca (22 pag) | **70,2 s** (~3,2 s/pag) | 700 | 34.814 | ✅ eccellente, umlauti perfetti, struttura `#`/`##` |
| 02 | PDF digitale (10 pag) | **31,0 s** (~3,1 s/pag) | 53 | 14.812 | ✅ testo fedele, zero allucinazioni; ❌ tabelle appiattite (layout) |
| 03 | DOCX (70 img) | **1,0 + 112,2 = 113,2 s** | 578 | 30.927 + 70 img | ✅ **63/70 ok, 6 vuoto, 1 loop** |
| 04 | Manoscritto (4 pag) | **14,0 s** (~3,5 s/pag) | 28 | 5.683 | ⚠️ rumoroso come gli altri OCR (atteso) |
| | **Totale OCR** | **227,4 s (3'47")** | 1.359 | | |

### Post-processing (Ollama qwen3.6:35b, CON visione)

| # | Modello | Modalità | Tempo (s) | Esito |
|---|---|---|---|---|
| 04 | `qwen3.6:35b` | con visione (4 immagini pagina) | **158,6 s** | ✅ Lione, DIAFRAMMA, PARADISO, SOFFERENZA, ARBITRIO; ⚠️ FUCINA/TORMENTO/SUFFRAGGI persi (v. sotto) |

---

## Confronto con la modalità Ollama singola (batch-2026-08-04)

| Metrica | Ollama singolo | SDK + vLLM |
|---|---|---|
| Tempo per pagina (doc 01) | 10,9 s | **3,2 s** |
| Tempo per immagine (doc 03) | ~15,7 s (media, con loop) | **1,6 s** |
| Output per pagina (doc 01) | ~1.600 caratteri | 925-2.409 caratteri (niente garbage) |
| Loop di ripetizione | 60% delle immagini (doc 03) | **1/70 (1,4%)** |
| Layout analysis (titoli, intestazioni, immagini) | ❌ assente | ✅ heading `#`/`##`, immagini estratte, regioni JSON |
| Tabelle | ❌ appiattite | ❌ appiattite su questo documento (limite del layout detector) |

---

## Risultati dettagliati

### 01 — Scansione tedesca (SDK + vLLM)

Qualità eccellente: umlauti perfetti (ä, ö, ü, ß), zero refusi sui nomi propri
(`Bayern`, `München`, `Süddeutschland` verificati), struttura gerarchica
ricostruita dal layout (`#` per `doc_title`, `##` per `paragraph_title`), le
immagini delle pagine estratte come regioni `image` e referenziate nel Markdown.
Esempio (pagina 1):

```markdown
# 1 Kommunikationszeit

# Willkommen in meinem Blog!

![Image 0-0](imgs/cropped_page0_idx0.jpg)

HÖREN UND LESEN 1 8 Jasmine è una ragazzina tedesca che
oggi ha aperto un blog. Ascolta e leggi quello che scrive.

## Hallo!!!!

Ich heiße Jasmine, Jasmine Hartmut. Ich bin 12 Jahre alt und wohne in München, in Süddeutschland. ...
```

- 700 regioni rilevate su 22 pagine (media 32/pagina), ~3,2 s/pagina totali
  (layout CPU + OCR regioni in batch su GPU).
- Rispetto alla modalità Ollama a pagina intera: **3,4× più veloce**, output
  con struttura e immagini, stessa qualità testuale.

### 02 — PDF digitale (SDK + vLLM)

Testo fedele al text layer visivo, nessuna allucinazione sulle figure, tempi
3,1× inferiori (31,0 s vs 95,4 s). Limite residuo:

- **Nessuna tabella Markdown** (1 sola riga `|` su 10 pagine): su questo
  documento il layout detector **non etichetta le tabelle del report come
  regioni `table`** (le rileva come `text`/`figure_title`/`chart`), quindi il
  prompt "Table Recognition:" non scatta mai.
- **La capacità di tabelle esiste**: testato separatamente inviando il crop
  della tabella "Performance of top United States vs. Chinese models" con il
  prompt "Table Recognition:" → vLLM restituisce una `<table>` HTML corretta
  in 3,2 s. Il limite è la **detection**, non il riconoscimento.
- Le figure/timeline restano descritte come elenchi di testo (label `chart`/`image`
  vengono saltate dalla pipeline, come da design).

### 03 — Structured Word (python-docx + SDK su 70 immagini)

Il test di funzionalità chiave: **63/70 ok (90%), 6 vuoto, 1 loop (1,4%)** —
rispetto al benchmark Ollama (28 ok, 27 loop, 15 loop-parziali).

| Stato | SDK + vLLM | Ollama singolo |
|---|---:|---:|
| `ok` | **63** | 28 |
| `loop` | 1 | 27 |
| `loop-parziale` | 0 | 15 |
| `vuoto` (nessuna regione di testo) | 6 | n.d. |

- Le 6 immagini `vuoto` sono schermate senza testo rilevato dal layout:
  saltate correttamente (equivalenti al `[nessun testo rilevato]` di
  PaddleOCR) — in modalità Ollama queste immagini andavano in loop.
- Il loop residuo (image30.png, "Player physics process" ripetuto) riguarda
  una regione di testo di codice; 1,4% del totale.
- Tempo: **112,2 s per 70 immagini (~1,6 s/immagine)** vs 1101,0 s di Ollama
  = **9,8× più veloce**.
- Trascrizioni fedeli del testo UI (es. `Create New Node`, `Project Settings`,
  `C# v2.28.11`) come nel benchmark precedente, ma su 2,25× più immagini.

### 04 — Manoscritto italiano (SDK + vLLM + post qwen3.6:35b con visione)

L'OCR grezzo a regioni (14,0 s per 4 pagine, 28 regioni) è rumoroso come tutti
gli OCR su grafia corsiva. Il layout rileva i blocchi manoscritti (5-10 regioni
per pagina) e li trascrive senza loop. Passaggio chiave:

| Frammento | SDK+vLLM grezzo | Ollama grezzo (2026-08-04) | Verità |
|---|---|---|---|
| Concilio | (variante rumorosa) | `concilio di dione del 1274` | **concilio di Lione del 1274** |
| Fabbro/Fucina | `FABBRO NEEM PROPRIA FUCANA` | `FABBRO NEVA PROPRIA FUCINA` | **FABBRO NELLA PROPRIA FUCINA** |
| Suffragi | `SUPRA GI DEI VINI` | `SUPRA GI DEI VINI` | **SUFFRAGGI DEI VIVI** |

**Post-processing con qwen3.6:35b (visione, 158,6 s)**: recupera i termini
chiave ma con un lieve arretramento rispetto al flusso Ollama:

| Termine | SDK+vLLM + qwen | Ollama + qwen (2026-08-04) |
|---|---|---|
| Lione | ✅ `concilio di Lione del 1274` | ✅ |
| DIAFRAMMA | ✅ | ✅ |
| GRAN SALTO | ✅ | ✅ |
| SOFFERENZA | ✅ | ✅ |
| ARBITRIO | ✅ | ✅ |
| FUCINA | ⚠️ `FABBRO NESSA PROPRIA FORNA` | ✅ |
| TORMENTO / SUFFRAGGI | ⚠️ persi | ✅ |

Interpretazione: la qualità del post-processing dipende dall'OCR grezzo; il
crop a regioni trascrive alcune righe in modo leggermente diverso (es.
`FUCANA` invece di `FUCINA`), e qwen le corregge in modo meno felice. La
differenza è limitata a 2-3 termini su 8; i termini principali sono recuperati.

---

## Nota metodologica: perché vLLM funziona e Ollama no

La modalità Ollama (`glm-ocr:latest`, renderer custom `RENDERER glm-ocr`) fa
degenerare il modello in loop di ripetizione su qualunque crop di regione
(verificato: aspect ratio 2:1-30:1, prompt, formato, repeat_penalty,
`/api/generate` e `/api/chat`). vLLM serve il modello con il preprocessing
nativo di transformers: sugli stessi crop il modello trascrive correttamente e
si ferma con EOS (test A/B: blocco paragrafo 1040×250 → Ollama 21,7 s in loop,
vLLM 0,8 s pulito).

---

## Comandi esatti per replicare i test

```powershell
# 1. Avvio vLLM (Docker/WSL2) — modello in cache HF dell'host
docker run -d --gpus all --name glm-ocr-vllm -p 8080:8080 `
  -v "$env:USERPROFILE\.cache\huggingface:/root/.cache/huggingface" `
  --entrypoint /bin/bash vllm/vllm-openai:v0.19.0-ubuntu2404 -c `
  "pip install --no-cache-dir 'transformers>=5.3.0' 'mistral-common>=1.11.5' >/dev/null 2>&1 && `
   exec vllm serve zai-org/GLM-OCR --served-model-name glm-ocr --port 8080 `
   --max-model-len 32768 --gpu-memory-utilization 0.85"

# 2. Variabili di percorso
$env:GLM_SDK_CONFIG  = "...\config-vllm.yaml"
$env:GLM_SDK_CONFIG_IMG = "...\config-vllm-img.yaml"
$env:GLM_SDK_OUT     = "...\output\batch-2026-08-05-vllm"

# 3. Benchmark (stesse modalità degli altri batch)
.venv\Scripts\python.exe scripts/run_sdk.py 01
.venv\Scripts\python.exe scripts/run_sdk.py 02
.venv\Scripts\python.exe scripts/run_sdk.py 03
.venv\Scripts\python.exe scripts/run_sdk.py 04

# 4. Post-processing manoscritto (fermare vLLM, riavviare Ollama)
docker stop glm-ocr-vllm
ollama app   # o riavviare Ollama
.venv\Scripts\python.exe scripts/run_sdk.py post04
```

### Note sull'ambiente vLLM

- **`pip install 'transformers>=5.3.0'`** è obbligatorio dentro il container
  (l'immagine v0.19.0 porta una transformers che non riconosce
  `glm_ocr`), come da guida ufficiale del progetto.
- **`mistral-common>=1.11.5`** è obbligatorio: transformers 5.14.1 importa
  `SpecialTokens` da mistral-common solo se disponibile e la versione 1.11.0
  è sotto il minimo richiesto → `NameError` a ogni richiesta chat.
- `OLLAMA_NUM_PARALLEL` non serve: vLLM fa continuous batching nativamente.

---

## Osservazioni

- **L'SDK + vLLM è il modo "completo" di usare GLM-OCR**: layout analysis
  (PP-DocLayoutV3), OCR a regioni parallele, output Markdown strutturato con
  immagini. Elimina i tre limiti strutturali della modalità Ollama:
  loop di ripetizione (-98,6%), tabelle (capacità verificata), struttura
  del documento.
- **Velocità**: 6,5× sul totale dei 4 documenti (227,4 s vs 1479,8 s). Il
  guadagno maggiore è sul DOCX (9,8×) dove Ollama perdeva 18 minuti in loop.
- **Limiti residui**: (1) le tabelle di questo specifico report non vengono
  etichettate `table` dal layout detector a 150 DPI → restano appiattite,
  nonostante la capacità del modello (verificata); (2) sul manoscritto il
  post-processing recupera 5/8 termini chiave (vs 8/8 del flusso Ollama),
  per differenze nel testo grezzo a regioni; (3) deploy Docker+WSL2 come
  MinerU — il setup non è più "semplice Ollama".
- **Rapporto con i benchmark precedenti**: GLM-OCR via SDK+vLLM diventa
  competitivo su velocità (vicino a PaddleOCR ~1 s/pagina, con layout in più)
  e sulla leggibilità delle immagini DOCX (63/70 in 112 s vs 69/69 di
  PaddleOCR in 22,8 s).
