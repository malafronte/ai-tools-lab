# GLM-OCR Lab — benchmark prestazioni e funzionalità

Test di [`GLM-OCR`](https://github.com/zai-org/GLM-OCR) (zai-org, 0,9B/1,1B parametri,
94.62 su OmniDocBench V1.5) sugli stessi 4 documenti usati per i
benchmark di [`markitdown`](../../markitdown/guida-markitdown.md), MinerU e
[`paddle-ocr`](../paddle-ocr/README.md), con integrazione Ollama per il post-processing
del manoscritto.

**Due modalità di serving testate**:

| Modalità | Esito |
|---|---|
| **Ollama** (`glm-ocr:latest`, pagina intera) | Benchmark base: testo stampato eccellente, ~11 s/pagina, ma senza layout e con loop sulle immagini (60%) |
| **SDK `glmocr` + vLLM** (pipeline ufficiale: layout PP-DocLayoutV3 + OCR a regioni) | **3-10× più veloce, layout analysis, loop quasi eliminati (1,4%)** — vedi [`batch-2026-08-05-vllm`](output/batch-2026-08-05-vllm/REPORT-elaborazione.md) |
| SDK `glmocr` + Ollama | **Non praticabile**: le regioni degenerano in loop (analisi: [`ANALISI-SDK.md`](output/batch-2026-08-05-sdk/ANALISI-SDK.md)) |

## Ambiente

- **Hardware**: AMD Ryzen 7 8845HS, 62 GB RAM, NVIDIA RTX 4060 Laptop (8 GB VRAM)
- **Python**: 3.12.13 (gestito da uv, venv locale `.venv/`)
- **Ollama**: 0.32.5 — `glm-ocr:latest` (1,1B F16, 2,9 GB VRAM, 100% GPU)
- **vLLM**: 0.19.0 (Docker/WSL2) — `zai-org/GLM-OCR` BF16, porta 8080
- **API**: endpoint nativo `/api/chat` con `think: false` (Ollama) /
  OpenAI-compatible `/v1/chat/completions` (vLLM)
- **Rendering PDF**: pypdfium2 a 150 DPI
- **Post-processing**: `qwen3.6:35b-a3b-mtp-q4_K_M` (visione)

## Installazione

```powershell
ollama pull glm-ocr:latest
uv venv --python 3.12.13 .venv
uv pip install --python ".venv\Scripts\python.exe" -r requirements.txt
```

Nessun download di modelli aggiuntivi: a differenza di MinerU (Docker + vLLM) e
PaddleOCR (~2 GB di modelli da HuggingFace), basta il modello Ollama.

## Esecuzione del benchmark

```powershell
# Verifica ambiente (server Ollama, modello presente)
.venv\Scripts\python.exe scripts/run_glm.py check

# OCR dei 4 documenti (scansione tedesca, PDF digitale, DOCX, manoscritto)
.venv\Scripts\python.exe scripts/run_glm.py 01
.venv\Scripts\python.exe scripts/run_glm.py 02
.venv\Scripts\python.exe scripts/run_glm.py 03
.venv\Scripts\python.exe scripts/run_glm.py 04

# Classificazione finale degli output delle 70 immagini (loop vs ok)
.venv\Scripts\python.exe scripts/classify_03.py

# Post-processing del manoscritto con Ollama (qwen3.6:35b, CON visione)
.venv\Scripts\python.exe scripts/run_glm.py post04
```

Ogni comando scrive gli output in `output/batch-2026-08-04/<documento>/` e registra i
tempi in `output/batch-2026-08-04/timings.json`.

## Risultati del benchmark (5 agosto 2026)

Tempi di inferenza su GPU a modello caldo, sugli stessi 4 documenti del benchmark
markitdown/MinerU. Confronto tra le due modalità:

| # | Documento | Metodo | Ollama (pagina intera) | SDK + vLLM |
|---|---|---|---|---|
| 01 | Scansione tedesco (22 pag) | OCR per pagina / regioni | 240,5 s | **70,2 s** (3,4× più veloce) |
| 02 | PDF digitale (10 pag) | OCR per pagina / regioni | 95,4 s | **31,0 s** (3,1×) — tabelle appiattite |
| 03 | DOCX (70 img) | OCR immagini | 1101,0 s — 28/70 ok | **112,2 s — 63/70 ok** (9,8×) |
| 04 | Manoscritto (4 pag) | OCR per pagina / regioni | 42,9 s | **14,0 s** (3,1×) |
| 04+ | Manoscritto + post qwen3.6:35b (visione) | post Ollama | 158,8 s | 158,6 s |
| | **Totale OCR** | | **1479,8 s** | **227,4 s (6,5×)** |

Documenti di riferimento:

| Documento | Scopo |
|---|---|
| [`output/batch-2026-08-05-vllm/REPORT-elaborazione.md`](output/batch-2026-08-05-vllm/REPORT-elaborazione.md) | Report SDK+vLLM: tempi, qualità, comandi di replica |
| [`output/batch-2026-08-05-sdk/ANALISI-SDK.md`](output/batch-2026-08-05-sdk/ANALISI-SDK.md) | Analisi SDK+Ollama (non praticabile) → vLLM (funziona) |
| [`guida-installazione-vllm.md`](guida-installazione-vllm.md) | Guida installazione: le modalità, creazione container, fix, uso CLI |
| [`output/batch-2026-08-04/REPORT-elaborazione.md`](output/batch-2026-08-04/REPORT-elaborazione.md) | Report del benchmark Ollama a pagina intera |
| [`confronto-minerU/CONFRONTO-MINERU-vs-GLMOCR.md`](confronto-minerU/CONFRONTO-MINERU-vs-GLMOCR.md) | Confronto formale GLM-OCR vs MinerU (analogo a markitdown/paddle-ocr vs MinerU) |
| [`output/batch-2026-08-04/timings.json`](output/batch-2026-08-04/timings.json) | Tempi grezzi del benchmark Ollama |

> **Nota metodologica**: il post-processing del manoscritto va eseguito **con visione**
> (immagini delle pagine + testo OCR), come fanno minerU-lab (`post_process_ocr.py`,
> `--vision` di default), markitdown e paddle-ocr: senza immagini il modello inventa
> contenuto.

## Struttura

```
ocr-tools/glm-ocr/
├── input/                     # i 4 documenti (identici a markitdown/input)
├── output/batch-2026-08-04/   # benchmark Ollama a pagina intera + REPORT
├── output/batch-2026-08-05-vllm/   # benchmark SDK+vLLM + REPORT
├── output/batch-2026-08-05-sdk/    # analisi SDK+Ollama (non praticabile)
├── confronto-minerU/          # confronto dettagliato MinerU vs GLM-OCR
├── guida-installazione-vllm.md    # guida installazione (Docker+vLLM, fix, uso CLI)
├── scripts/
│   ├── common.py              # helper (rendering PDF, chiamate Ollama, timing)
│   ├── run_glm.py             # runner benchmark Ollama (subcomandi 01-04, post04, check)
│   ├── run_sdk.py             # runner benchmark SDK (layout+regioni; Ollama o vLLM via env)
│   ├── classify_03.py         # classificazione finale loop/ok delle 70 immagini
│   └── download_glm_hf.py     # download robusto di zai-org/GLM-OCR per vLLM
├── config-sdk.yaml            # SDK + Ollama (benchmark negativo)
├── config-vllm.yaml           # SDK + vLLM (benchmark positivo)
├── config-vllm-img.yaml       # SDK + vLLM, max_tokens 2048 (doc 03)
├── requirements.txt
└── README.md
```

## Benchmark in breve

- **Qualità di testo eccellente**: ~11 s/pagina a 150 DPI su GPU con Ollama,
  3,2 s/pagina con SDK+vLLM; umlauti e nomi propri perfetti (nessun refuso
  `Bayem` che PaddleOCR commetteva), **zero allucinazioni** sulle figure.
- **SDK + vLLM = pipeline completa**: layout analysis (PP-DocLayoutV3),
  OCR a regioni parallele, heading strutturali, immagini estratte. Elimina i
  loop: 63/70 immagini del DOCX lette in 112 s (vs 28/70 in 1101 s via
  Ollama). Totale benchmark 227 s vs 1480 s = **6,5× più veloce**.
- **Limite tabelle su questo documento**: il layout detector non etichetta le
  tabelle del report come regioni `table` a 150 DPI → output appiattito; la
  capacità esiste (crop di tabella + "Table Recognition:" → `<table>` HTML).
- **SDK + Ollama non praticabile**: le regioni degenerano in loop
  sistematico (renderer custom di Ollama); il modello funziona sui crop solo
  con vLLM/SGLang (vedi ANALISI-SDK.md).
- **Manoscritto**: OCR grezzo paragonabile a MinerU/PaddleOCR; post-processing
  con qwen3.6:35b **con visione** = parità di qualità (termini chiave
  recuperati; con l'OCR a regioni 5/8 invece di 8/8).
- **Setup**: minimale con Ollama (`ollama pull glm-ocr:latest`, 2,2 GB);
  con vLLM serve Docker/WSL2 (stile MinerU) + `pip install 'transformers>=5.3.0'
  'mistral-common>=1.11.5'` nel container.
