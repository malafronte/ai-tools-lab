# PaddleOCR Lab — benchmark prestazioni e funzionalità

Test di [`PaddleOCR`](https://github.com/PaddlePaddle/PaddleOCR) (v3.7) e di
`PP-StructureV3` (pipeline di document understanding di PaddleX) sugli stessi 4 documenti
usati per i benchmark di [`markitdown`](../../markitdown/README.md) e [MinerU](https://github.com/malafronte/mineru-lab), con integrazione Ollama per il post-processing del manoscritto.

## Ambiente

- **Hardware**: AMD Ryzen 7 8845HS, 62 GB RAM, NVIDIA RTX 4060 Laptop (8 GB VRAM)
- **Python**: 3.12.13 (gestito da uv, venv locale `.venv/`)
- **PaddlePaddle**: `paddlepaddle-gpu==3.3.1` (CUDA 12.6, Windows)
- **PaddleOCR**: `paddleocr==3.7.0` (+ extra `paddlex[ocr]`, `paddleocr[doc2md]`)
- **Ollama**: `qwen3.6:35b-a3b-mtp-q4_K_M` (post-processing del manoscritto)

## Requisiti hardware/software e GPU vs CPU

### Piattaforme supportate

- **OS**: Windows (testato), Linux, macOS; **Python** 3.8-3.13 (testato con 3.12).
- **GPU (consigliata)**: NVIDIA con CUDA 11.8/12.6/12.8 (wheel ufficiali `paddlepaddle-gpu`).
  Il benchmark usa CUDA 12.6 su RTX 4060 Laptop 8 GB. VRAM consigliata: **4-8 GB**
  (PP-StructureV3 con il LLM Chart2Table richiede ~2 GB di pesi + attivazioni).
- **Solo CPU**: supportata (wheel `paddlepaddle`), ma vedi le misure sotto e
  l'avvertenza sul wheel 3.3.1.

### ⚠️ Wheel 3.3.1 rotto in modalità CPU (Windows e Linux)

Testato sul benchmark: sia `paddlepaddle-gpu==3.3.1` sia `paddlepaddle==3.3.1` (CPU)
falliscono l'inferenza su CPU con `NotImplementedError: ConvertPirAttribute2RuntimeAttribute
not support` (bug dell'executor PIR+oneDNN). È un **bug noto e ancora aperto**:
[`PaddlePaddle/PaddleOCR#18162`](https://github.com/PaddlePaddle/PaddleOCR/issues/18162)
("NotImplementedError when using PaddleOCR 3.7.0 with PaddlePaddle 3.3.1", giugno 2026,
assegnata al maintainer Sunting78) — segnalato anche su **Linux** (Ubuntu), quindi non è
un problema solo Windows. **Su macchina senza GPU installare `paddlepaddle==3.2.2`**
(verificato funzionante) o attendere il fix upstream.

### Misure CPU vs GPU (stessa macchina: Ryzen 7 8845HS, 62 GB RAM)

| Test | GPU (RTX 4060) | CPU (paddle 3.2.2) | Rapporto |
|---|---|---|---|
| 01 — scansione tedesca | ~1,0 s/pagina | 10,3 s/pagina | ~10× |
| 04 — manoscritto italiano | 0,75 s/pagina | 7,9 s/pagina | ~10,5× |
| 02 — struttura, pagina solo testo | 1,4 s | 23,7 s | ~17× |
| 02 — struttura, pagina con grafici (LLM Chart2Table) | 36 s | 396 s (6,6 min) | 11× |

Estrapolazione sui documenti del benchmark (CPU): 01 ≈ 3,8 min (GPU 23 s); 04 ≈ 32 s
(GPU 3 s); 02 ≈ 25-30 min (GPU 2,3 min, le 2 pagine con grafici dominano); 03 ≈ 4-6 min
(il parsing doc2md è già CPU-bound, l'OCR delle 69 immagini passa da 23 s a ~3-5 min).

### Cosa cambia passando alla sola CPU?

- **Niente** in termini di funzionalità e qualità: stessi modelli, stessa pipeline, stesso
  output (OCR standard, PP-StructureV3, tabelle, formule, grafici→tabelle, `doc2md`).
  Cambia solo la **velocità**: ~10× più lento in media, ~17× sulle pagine testo della
  pipeline strutturale.
- **RAM al posto della VRAM**: i modelli vanno in RAM — OCR standard ~1-2 GB;
  PP-StructureV3 con Chart2Table ~6-8 GB (consigliati **≥16 GB RAM** per la pipeline
  strutturale, 8 GB bastano per il solo OCR).
- L'unico caso **sconsigliato** su CPU: batch grandi di documenti ricchi di grafici
  (Chart2Table: 6,6 min/pagina in CPU).

### Installazione CPU-only

```powershell
uv venv --python 3.12.13 .venv-cpu
uv pip install "paddlepaddle==3.2.2"   # NON 3.3.1: rotto in modalità CPU (issue #18162)
uv pip install -r requirements.txt
```

Poi eseguire gli script normalmente (senza GPU disponibile Paddle usa la CPU in automatico;
per forzare: `device='cpu'` negli script o `--device cpu`).

## Installazione (GPU)

```powershell
uv venv --python 3.12.13 .venv
uv pip install paddlepaddle-gpu --index-url https://www.paddlepaddle.org.cn/packages/stable/cu126/
uv pip install -r requirements.txt
uv pip install "paddlex[ocr]==3.7.2" "paddleocr[doc2md]"
```

I modelli OCR (PP-OCRv6 det/rec, PP-StructureV3, PP-Chart2Table, ecc.) vengono scaricati
automaticamente da HuggingFace al primo uso in `%USERPROFILE%\.paddlex\official_models\`.

> **Nota primo avvio**: la prima esecuzione di `PP-StructureV3` è lenta (~40 min) ma è
> quasi interamente il **download dei modelli** (~2 GB da HuggingFace: PP-FormulaNet,
> SLANeXt, PP-Chart2Table, ecc.). A modelli scaricati, l'inizializzazione della pipeline
> (incluso il modello LLM `PP-Chart2Table` in GPU) misura ~50 s, una tantum per processo.

## Esecuzione del benchmark

```powershell
# Verifica ambiente (versione, GPU)
.venv\Scripts\python.exe scripts/run_paddle.py check

# OCR dei 4 documenti (scansione tedesca, PDF digitale, DOCX, manoscritto)
.venv\Scripts\python.exe scripts/run_paddle.py 01
.venv\Scripts\python.exe scripts/run_paddle.py 02
.venv\Scripts\python.exe scripts/run_paddle.py 03
.venv\Scripts\python.exe scripts/run_paddle.py 04

# Post-processing del manoscritto con Ollama (qwen3.6:35b)
.venv\Scripts\python.exe scripts/run_paddle.py post04
```

Ogni comando scrive gli output in `output/batch-2026-08-04/<documento>/` e registra i tempi
in `output/batch-2026-08-04/timings.json`.

## Risultati del benchmark (4 agosto 2026)

Tempi di inferenza su GPU a modelli caldi, sugli stessi 4 documenti del benchmark
markitdown/MinerU:

| # | Documento | Metodo | Tempo | vs MinerU |
|---|---|---|---|---|
| 01 | Scansione tedesco (22 pag) | PP-OCRv6 `de` | **23,3 s** | 7,2× più veloce (167 s), qualità parità |
| 02 | PDF digitale (10 pag) | PP-StructureV3 | 135,5 s | 2,7× più lento (51 s); tabelle + grafici→tabelle |
| 03 | DOCX (69 img) | doc2md + OCR immagini | 38,7 s | 2,4× più lento ma **legge le 69 immagini** |
| 04 | Manoscritto (4 pag) | PP-OCRv6 `it` | **3,0 s** | 7× più veloce (21 s), qualità grezza parità |
| 04+ | Manoscritto + post qwen3.6:35b (visione) | 3,0 + 183,9 s | **parità qualità** con MinerU+post (253 s), più veloce |

Documenti di riferimento:

| Documento | Scopo |
|---|---|
| [`output/batch-2026-08-04/REPORT-elaborazione.md`](output/batch-2026-08-04/REPORT-elaborazione.md) | Report dettagliato: tempi per pagina, qualità, metodi, comandi di replica |
| [`confronto-minerU/CONFRONTO-MINERU-vs-PADDLEOCR.md`](confronto-minerU/CONFRONTO-MINERU-vs-PADDLEOCR.md) | Confronto formale PaddleOCR vs MinerU (analogo a markitdown vs MinerU) |
| [`output/batch-2026-08-04/timings.json`](output/batch-2026-08-04/timings.json) | Tempi grezzi di tutte le esecuzioni |

> **Nota metodologica**: il post-processing del manoscritto va eseguito **con visione**
> (immagini delle pagine + testo OCR), come fanno minerU-lab (`post_process_ocr.py`,
> `--vision` di default) e markitdown: senza immagini il modello inventa contenuto
> ("Convivio e Commedia" al posto di "concilio di Lione del 1274").

## Struttura

```
ocr-tools/paddle-ocr/
├── input/                     # i 4 documenti (identici a markitdown/input)
├── output/batch-2026-08-04/   # output del benchmark + REPORT-elaborazione.md
├── confronto-minerU/          # confronto dettagliato MinerU vs PaddleOCR
├── scripts/
│   ├── common.py              # helper (rendering PDF, timing)
│   └── run_paddle.py          # runner benchmark (subcomandi 01-04, post04, check)
├── requirements.txt
└── README.md
```

## Benchmark in breve

- **PaddleOCR è il più veloce sul testo**: ~1 s/pagina su GPU (PP-OCRv6) — 7× più veloce
  di MinerU sulle scansioni e sul manoscritto.
- **PP-StructureV3 ≈ hybrid-engine di MinerU**: layout, tabelle, formule e **grafici→tabelle**
  (PP-Chart2Table) in un'unica pipeline locale.
- **Punto di forza unico**: `doc2md` + OCR integrato legge il testo dentro le immagini dei
  DOCX (69/69 screenshot in 22,8 s) — nessun altro strumento del benchmark.
- **Manoscritto**: OCR grezzo in 3 s (parità di qualità con MinerU); post-processing con
  qwen3.6:35b **con visione** = parità di qualità con MinerU+post, più veloce
  (186,9 s vs 253 s totali).
- **Limiti**: non usa il text layer dei PDF digitali (sempre OCR sul rendering), niente
  descrizioni semantiche delle immagini (a differenza del VLM MinerU), e il primo avvio
  richiede ~40 min di download modelli da HuggingFace.

## CLI

Il pacchetto espone anche un CLI: `.venv\Scripts\paddleocr.exe` (es. `paddleocr doc2md`).
Da qualsiasi cartella del progetto: `uv run paddleocr --help` (con il venv attivo).
