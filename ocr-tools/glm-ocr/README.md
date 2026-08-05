# GLM-OCR Lab — benchmark prestazioni e funzionalità

Test di [`GLM-OCR`](https://github.com/zai-org/GLM-OCR) (zai-org, 0,9B/1,1B parametri,
94.62 su OmniDocBench V1.5) servito da **Ollama** sugli stessi 4 documenti usati per i
benchmark di [`markitdown`](../../markitdown/guida-markitdown.md), MinerU e
[`paddle-ocr`](../paddle-ocr/README.md), con integrazione Ollama per il post-processing
del manoscritto.

## Ambiente

- **Hardware**: AMD Ryzen 7 8845HS, 62 GB RAM, NVIDIA RTX 4060 Laptop (8 GB VRAM)
- **Python**: 3.12.13 (gestito da uv, venv locale `.venv/`)
- **Ollama**: 0.32.5 — `glm-ocr:latest` (1,1B F16, 2,9 GB VRAM, 100% GPU)
- **API**: endpoint nativo `/api/chat` con `think: false` (stessa modalità del wrapper
  `markitdown-ocr` e del runner paddle-ocr)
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
markitdown/MinerU:

| # | Documento | Metodo | Tempo | vs MinerU |
|---|---|---|---|---|
| 01 | Scansione tedesco (22 pag) | OCR per pagina | 240,5 s | 1,4× più lento (167 s), **qualità parità o migliore** |
| 02 | PDF digitale (10 pag) | OCR per pagina | 95,4 s | 1,9× più lento (51 s); ❌ tabelle appiattite |
| 03 | DOCX (70 img) | python-docx + OCR immagini | 1101,0 s | 68× più lento (16 s); ⚠️ 28/70 immagini leggibili, 42/70 in loop |
| 04 | Manoscritto (4 pag) | OCR per pagina | 42,9 s | 2× più lento (21 s), qualità grezza parità |
| 04+ | Manoscritto + post qwen3.6:35b (visione) | 42,9 + 158,8 s | **201,7 s** | **più veloce di MinerU+post (253 s), parità qualità** |

Documenti di riferimento:

| Documento | Scopo |
|---|---|
| [`output/batch-2026-08-04/REPORT-elaborazione.md`](output/batch-2026-08-04/REPORT-elaborazione.md) | Report dettagliato: tempi per pagina, qualità, metodi, comandi di replica |
| [`confronto-minerU/CONFRONTO-MINERU-vs-GLMOCR.md`](confronto-minerU/CONFRONTO-MINERU-vs-GLMOCR.md) | Confronto formale GLM-OCR vs MinerU (analogo a markitdown/paddle-ocr vs MinerU) |
| [`output/batch-2026-08-04/timings.json`](output/batch-2026-08-04/timings.json) | Tempi grezzi di tutte le esecuzioni |

> **Nota metodologica**: il post-processing del manoscritto va eseguito **con visione**
> (immagini delle pagine + testo OCR), come fanno minerU-lab (`post_process_ocr.py`,
> `--vision` di default), markitdown e paddle-ocr: senza immagini il modello inventa
> contenuto.

## Struttura

```
ocr-tools/glm-ocr/
├── input/                     # i 4 documenti (identici a markitdown/input)
├── output/batch-2026-08-04/   # output del benchmark + REPORT-elaborazione.md
├── confronto-minerU/          # confronto dettagliato MinerU vs GLM-OCR
├── scripts/
│   ├── common.py              # helper (rendering PDF, chiamate Ollama, timing)
│   ├── run_glm.py             # runner benchmark (subcomandi 01-04, post04, check)
│   └── classify_03.py         # classificazione finale loop/ok delle 70 immagini
├── requirements.txt
└── README.md
```

## Benchmark in breve

- **Qualità di testo eccellente**: ~11 s/pagina a 150 DPI su GPU, umlauti e nomi
  propri perfetti (nessun refuso `Bayem` che PaddleOCR commetteva), **zero
  allucinazioni** sulle figure (a differenza del plugin markitdown con qwen3.5:9b).
- **Limite strutturale in modalità Ollama**: senza l'SDK `glmocr` (layout detection
  PP-DocLayoutV3 + OCR a regioni parallele) niente tabelle Markdown né layout:
  il PDF con tabelle/grafici viene appiattito in testo lineare.
- **Loop di ripetizione**: su immagini con poco o nessun testo il modello ripete
  all'infinito il prompt o una frase (60% delle 70 immagini del DOCX) — comportamento
  deterministico e irrecuperabile (testati prompt, temperatura, crop, resize,
  letterbox). Sulle immagini con testo sufficiente la trascrizione è fedele.
- **Manoscritto**: OCR grezzo paragonabile a MinerU/PaddleOCR; post-processing con
  qwen3.6:35b **con visione** = parità di qualità con gli altri benchmark e flusso
  completo più veloce (201,7 s vs 253 s MinerU vs 186,9 s PaddleOCR).
- **Setup minimale**: solo `ollama pull glm-ocr:latest` (2,2 GB) — il setup più
  semplice dei tre strumenti testati.
