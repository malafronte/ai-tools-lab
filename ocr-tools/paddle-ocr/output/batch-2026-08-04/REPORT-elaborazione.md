# Report di elaborazione batch PaddleOCR — 4 agosto 2026

> **PaddleOCR**: 3.7.0 (venv uv locale in `ocr-tools/paddle-ocr/.venv`)
> **PaddlePaddle**: 3.3.1 GPU (CUDA 12.6, wheel ufficiale `paddlepaddle-gpu`)
> **Pipeline strutturale**: PP-StructureV3 (PaddleX 3.7.2, `paddlex[ocr]`)
> **Modelli**: PP-OCRv6 medium det/rec (OCR standard), PP-OCRv5 server det/rec +
> PP-DocLayout_plus-L + SLANeXt/SLANet + PP-FormulaNet + PP-Chart2Table (struttura)
> **Post-processing**: Ollama 0.32.5 locale, `qwen3.6:35b-a3b-mtp-q4_K_M`
> **Hardware**: AMD Ryzen 7 8845HS, 62 GB RAM, NVIDIA RTX 4060 Laptop (8 GB VRAM)

---

## Documenti elaborati

> I 4 file di input sono **identici** a quelli dei benchmark markitdown
> (`markitdown/input/`) e MinerU, così da garantire un confronto diretto.

| # | File | Dimensione | Tipologia | Metodo | Modelli usati |
|---|---|---|---|---|---|
| 01 | `01-scanned-doc.pdf` | 22,4 MB | Scansione (senza text layer), 22 pagine | OCR standard | PP-OCRv6 det/rec `lang=de` |
| 02 | `02-structured-pdf-with images-and-tables.pdf` | 1,9 MB | PDF digitale con immagini e tabelle, 10 pagine | PP-StructureV3 | layout + tabelle + formule + chart + OCR |
| 03 | `03-structured-word-with-images.docx` | 18,8 MB | Word con 68 immagini | `doc2md` nativo + OCR immagini | python-docx + PP-OCRv6 `lang=it` |
| 04 | `04-handwritten-italian-scanned-doc.pdf` | 2,0 MB | Manoscritto italiano scansionato, 4 pagine | OCR standard + post Ollama | PP-OCRv6 `lang=it` + qwen3.6:35b |

---

## Tempi di elaborazione

### Elaborazione PaddleOCR (GPU)

| # | File | Metodo | Tempo (s) | Byte output | Esito |
|---|---|---|---|---|---|
| 01 | Scansione tedesca (22 pag) | OCR `de` | **23,3 s** (~1 s/pag) | 34.627 | ✅ Ottima qualità, umlauti perfetti |
| 02 | PDF digitale (10 pag) | PP-StructureV3 | **135,5 s** | 16.269 + 8 img | ✅ Tabelle/grafici riconosciuti |
| 03 | DOCX (69 img) | doc2md + OCR img | **15,9 + 22,8 = 38,7 s** | 64.603 + 20.550 + 69 img | ✅ Testo + OCR di tutte le immagini |
| 04 | Manoscritto (4 pag) | OCR `it` | **3,0 s** (~0,7 s/pag) | 4.440 | ⚠️ Rumoroso (grafia difficile) |
| | **Totale OCR** | | **200,5 s** (3'21") | | |

### Post-processing con Ollama

| # | File | Modello | Modalità | Tempo (s) | Byte output | Esito |
|---|---|---|---|---|---|---|
| 04 | Manoscritto (4 pag) | `qwen3.6:35b` | solo testo | 601,7 s (incl. cold start) | 3.618 | ❌ Testo migliorato ma 2 errori semantici |
| 04 | Manoscritto (4 pag) | `qwen3.6:35b` | **con visione** (4 immagini pagina) | **183,9 s** | 3.847 | ✅ Termini chiave recuperati (Lione, FUCINA) |

> **Nota metodologica importante**: il confronto con MinerU e markitdown deve usare la
> modalità **con visione**: entrambi passano le immagini delle pagine al modello
> (`post_process_ocr.py` di minerU-lab ha `--vision` attivo di default, con rendering a
> 150 DPI; il plugin markitdown-ocr invia la pagina come immagine). Il post-processing
> **solo testo** è statisticamente peggiore: senza vedere la grafia, il modello inventa
> contenuto plausibile (vedi §04).

> **Nota cold start — distinguere download da caricamento**: il primo avvio di
> `PP-StructureV3` è lungo (~40 min) ma è quasi interamente **download dei modelli**
> (~2 GB da HuggingFace; PP-FormulaNet da solo ha impiegato 17 min, SLANeXt 7 min,
> Chart2Table ~10+ min). A modelli già scaricati, l'inizializzazione della pipeline
> (incluso il caricamento in GPU del LLM `PP-Chart2Table`) misura **~50 s**. L'OCR
> standard si carica in ~1 min la prima volta (download) e pochi secondi dopo.
> I tempi di inferenza sopra sono **a modelli già caricati**.

---

## Scelta del metodo e motivazione

### 01 — Scanned doc → OCR standard `lang=de` (PP-OCRv6)

Scansione pura senza text layer. L'OCR standard è il metodo nativo di PaddleOCR: detection
dei box di testo + riconoscimento. `lang=de` seleziona il riconoscitore multilingua latin
ottimizzato per il tedesco (umlauti, ß). L'orientamento pagina (`use_doc_orientation_classify`)
e delle righe (`use_textline_orientation`) sono attivi.

### 02 — Structured PDF → PP-StructureV3

PDF digitale con tabelle e grafici: si usa la pipeline completa di document understanding
(layout analysis + riconoscimento tabelle + formule + grafici + OCR). È l'equivalente
funzionale dell'`hybrid-engine` di MinerU. `lang=en` per il riconoscitore (documento in
inglese). Il costo è il download iniziale dei modelli (~40 min al primissimo avvio, vedi
nota cold start) e le pagine con grafici che attivano `PP-Chart2Table` (LLM per chart→table).

### 03 — Structured Word → `doc2md` + OCR immagini

`doc2md` estrae nativamente testo, titoli, sommario e le 69 immagini dal DOCX (come il
`base` di markitdown, ma salvando le immagini). Le immagini estratte vengono poi passate
all'OCR standard `lang=it`: è il test di funzionalità chiave — PaddleOCR legge il testo
dentro screenshot/diagrammi, cosa che né markitdown base né il plugin markitdown (in modo
praticabile) fanno.

### 04 — Handwritten Italian → OCR `lang=it` + post-processing qwen3.6:35b con visione

Manoscritto senza text layer. OCR standard in 3 s (0,7 s/pagina) — estremamente veloce,
con qualità grezza paragonabile al `vlm-engine` di MinerU. Segue il post-processing con
`qwen3.6:35b` via Ollama: **con le immagini delle 4 pagine** (rendering 150 DPI, come
`post_process_ocr.py` di minerU-lab con `--vision` di default), perché il confronto
con MinerU e markitdown è equo solo se il modello vede la grafia.

---

## Risultati dettagliati

### Struttura degli output

```
ocr-tools/paddle-ocr/output/batch-2026-08-04/
├── 01-scanned-doc/
│   ├── 01-scanned-doc-paddle.md         (34.627 byte — OCR tedesco, 22 pagine)
│   └── 01-scanned-doc-paddle.json       (tempi per pagina)
├── 02-structured-pdf/
│   ├── 02-structured-pdf-paddle.md      (16.269 byte — PP-StructureV3, 10 pagine)
│   ├── 02-structured-pdf-paddle.json    (tempi per pagina)
│   └── imgs/                            (8 immagini/grafici estratti, 8 file jpg)
├── 03-structured-word/
│   ├── 03-structured-word-paddle.md     (64.603 byte — doc2md nativo, 69 img)
│   ├── 03-structured-word-images-ocr.md (20.550 byte — OCR delle 69 immagini)
│   └── images/                          (69 immagini estratte dal DOCX)
├── 04-handwritten-italian/
│   ├── 04-handwritten-italian-paddle.md (4.440 byte — OCR manoscritto)
│   ├── 04-handwritten-italian-paddle.json
│   ├── 04-handwritten-italian-post-qwen36.md (3.618 byte — corretto SOLO TESTO, NON affidabile)
│   └── 04-handwritten-italian-post-qwen36-vision.md (3.847 byte — corretto CON visione, ✅)
├── timings.json                         (tutti i tempi macchina)
└── REPORT-elaborazione.md               (questo file)
```

### 01 — Scanned doc (tedesco, PP-OCRv6 `de`)

Qualità eccellente, umlauti perfetti (ä, ö, ü, ß). Esempio (pagina 1):

```markdown
## Page 1

1
Kommunikationszeit
Willkommen in meinem Blog!
HÖREN UND LESEN
8
Jasmine è una ragazzina tedesca che
oggi ha aperto un blog. Ascolta e leggi quello che scrive.
Hallo!!!!
Ich heiße Jasmine, Jasmine Hartmut. Ich
bin 12 Jahre alt und wohne in München,
in Süddeutschland. Ja, ich bin Deutsche!
Ich habe zwei Brüder, Karl, 17 Jahre alt,
und Ferzan, 15 Jahre alt. Ja, ich bin die
Kleine der Familie.
```

Dettagli:
- Testo bilingue (tedesco/italiano) riconosciuto correttamente; confidenza media ~0,99.
- Unico refuso notevole su pagina 1: `Bayem` per `Bayern` (Baviera).
- Limite atteso: l'OCR standard non fa layout analysis — il testo della colonna laterale
  (glosse `München (Monaco) è una grande città...`) è interleavato con il testo principale,
  e le intestazioni non diventano heading Markdown (è tutto testo piatto).

### 02 — Structured PDF (inglese, PP-StructureV3)

La pipeline strutturale riconosce layout, tabelle e grafici e produce Markdown:

- **Tabelle**: riconosciute come pipe-table Markdown (50 righe di tabella su 10 pagine).
- **Grafici**: `PP-Chart2Table` converte i grafici in tabelle dati (es. pagina 9-10:
  benchmark vs. human performance, ImageNet Top-5 2012-2025 → tabella completa).
- **Immagini**: 8 immagini/grafici estratti in `imgs/` e referenziati nel Markdown.
- **Formule**: nessuna formula nel documento (il modello PP-FormulaNet era comunque attivo).

Limiti del testo OCR (rispetto al text layer): spazi mancanti tra parole contigue
(`betweent top`, `dist tance`, `real-l-world`), tipici del riconoscimento a box di testo.
La pagina 1 inizia con `## 2 Technical Performance` — l'heading è stato riconosciuto.

Tempi: le pagine con grafici dominano il costo — pagina 9: 36,0 s, pagina 10: 63,8 s
(attivazione del modello LLM Chart2Table); le pagine di solo testo costano 1,3-5 s.

### 03 — Structured Word (italiano, doc2md + OCR immagini)

`doc2md` preserva sommario con anchor (`[RPG Game](#_Toc167209142)`), titoli gerarchici,
URL e tabelle; estrae e salva **69 immagini** in `images/`. Il contenuto è equivalente al
`base` di markitdown, con in più le immagini salvate su disco.

L'OCR delle immagini estratte (22,8 s per 69 immagini, ~0,3 s/immagine) riconosce il testo
degli screenshot di Godot/VS Code:

```markdown
### image15.png
Attach Node Script
### image17.png
C# Dev Kit
### image23.png
Create New Node
### image52.png
FloorGridMap
### image64.png
Advanced Import Settings for Scene 'floor_tile_small.gltf.gl'
```

### 04 — Handwritten Italian (OCR + post qwen3.6:35b)

L'OCR grezzo (3,0 s) è rumoroso ma contiene le informazioni giuste; stessi tipi di errori
del `vlm-engine` di MinerU (ghost word, lettere scambiate). Passaggio chiave:

| Frammento | PaddleOCR grezzo | PaddleOCR + qwen (visione) | Verità |
|---|---|---|---|
| Concilio | `defimise wel loucilio di doove del 1274` | `si definisce nel concilio di Lione del 1274` ✅ | **concilio di Lione del 1274** |
| Fabbro/Fucina | `DEALE FABBRO NECA PROPRIA FJCUNA` | `FABRO IDEALE FABBRO NELLA PROPRIA FUCINA` ✅ | **FABBRO NELLA PROPRIA FUCINA** |
| Gran salto | n.d. | `GRAN SALTO verso IL PARADISO` ✅ | **GRAN SALTO VERSO IL PARADISO** |
| Tormento | `TORreNTo INTERioeE` | `MORALE, TORMENTO INTERIORE` ✅ | **TORMENTO INTERIORE** |
| Sofferenza | `SOF BEle NzA Fiser` | `SOFFERENZA FISICA` ✅ | **SOFFERENZA FISICA** |
| Suffragi | `Suttes GI DEI VIVI` | `SUFFRAGI DEI VIVI` ✅ | **SUFFRAGI DEI VIVI** |
| Diaframma | `DAFRAMMA` (pag 4) | `DIAFRAMMA fra il bene e il male` ✅ | **DIAFRAMMA** |

**Confronto con la modalità solo testo** (per verificare l'effetto delle immagini):

| Frammento | Solo testo (601,7 s) | Con visione (183,9 s) | Verità |
|---|---|---|---|
| Concilio | ❌ `definita da Dante nel Convivio e nella Commedia (inizi XIV sec.)` | ✅ `concilio di Lione del 1274` | **concilio di Lione del 1274** |
| Fabbro/Fucina | ❌ `un PADRE che ama la propria creatura` | ✅ `FABBRO NELLA PROPRIA FUCINA` | **FABBRO NELLA PROPRIA FUCINA** |
| Suffragi | △ `preghiere dei vivi` (parafrasi) | ✅ `SUFFRAGI DEI VIVI` | **SUFFRAGI DEI VIVI** |

Verdetto: **la visione è necessaria** per un post-processing affidabile del manoscritto.
Senza immagini il modello interpreta invece di correggere (inventa "Convivio e Commedia"
e "PADRE" nonostante il grezzo contenesse `loucilio 1274` e `FABBRO`); con le pagine
allegate recupera tutti i termini chiave. Con visione, il flusso PaddleOCR → qwen3.6:35b
è **qualitativamente in parità** con MinerU + post-processing, e leggermente più veloce
(183,9 s vs 232 s a modello caldo).

---

## Comandi esatti per replicare i test

```powershell
# Variabili di percorso
$root = "C:\Users\genna\source\repos\ai-tools-lab\ocr-tools\paddle-ocr"

# 01 — Scansione tedesca (PP-OCRv6, lang=de, ~23 s)
.venv\Scripts\python.exe scripts/run_paddle.py 01

# 02 — PDF digitale (PP-StructureV3 completo, ~135 s + ~40 min al primissimo avvio per il download modelli)
.venv\Scripts\python.exe scripts/run_paddle.py 02

# 03 — DOCX (doc2md nativo + OCR delle 69 immagini, ~39 s)
.venv\Scripts\python.exe scripts/run_paddle.py 03

# 04 — Manoscritto (OCR lang=it, ~3 s)
.venv\Scripts\python.exe scripts/run_paddle.py 04

# 04+ — Post-processing con Ollama qwen3.6:35b, CON visione (pagine 150 DPI, ~3 min)
.venv\Scripts\python.exe scripts/run_paddle.py post04

# Verifica ambiente
.venv\Scripts\python.exe scripts/run_paddle.py check
```

---

## Osservazioni

- **Velocità estrema sul testo**: ~1 s/pagina su GPU per l'OCR standard (01: 23 s su 22
  pagine, 04: 3 s su 4 pagine). È l'OCR più veloce dei tre strumenti testati.
- **PP-StructureV3 ≈ hybrid-engine di MinerU**: layout + tabelle + formule + grafici in
  un'unica pipeline locale. Attenzione al **primo avvio**: il download iniziale dei modelli
  (~2 GB da HuggingFace) richiede ~40 min; a modelli scaricati l'inizializzazione misura
  ~50 s e le pagine con grafici restano le più lente (36-64 s/pagina, LLM Chart2Table).
- **`doc2md` è un punto di forza per DOCX/PPTX/XLSX**: estrae il testo nativamente e le
  immagini, che poi l'OCR di PaddleOCR può trascrivere (69/69 immagini in 22,8 s) — nessun
  altro strumento del benchmark fa OCR delle immagini di un DOCX in tempi praticabili.
- **Manoscritto**: l'OCR grezzo è paragonabile al vlm-engine di MinerU, ma 7× più veloce
  (3 s vs 21 s). Il post-processing con qwen3.6:35b **deve usare la visione**: con le
  immagini delle pagine recupera tutti i termini chiave (concilio di Lione, FABBRO NELLA
  PROPRIA FUCINA) in 183,9 s; senza immagini inventa contenuto (2 errori semantici).
- **Avvertenza ambiente**: paddlepaddle-gpu 3.3.1 (cu126) avvisa di un mismatch cuDNN
  (compilato 9.9, runtime 9.5) — nessun problema riscontrato nei test, ma da tenere presente.
- **Sorgente modelli**: HuggingFace di default (veloce); il download iniziale dei modelli
  struttura è voluminoso (~2 GB in `%USERPROFILE%\.paddlex\official_models\`).
- **Requisiti hardware (CPU vs GPU)**: il benchmark è su GPU (RTX 4060, CUDA 12.6), ma
  PaddleOCR gira anche in sola CPU con qualità e funzionalità identiche — solo ~10-17×
  più lento (misure: scansione 10,3 s/pag, struttura testo 23,7 s/pag, **grafici
  6,6 min/pag**). Su macchina senza GPU installare `paddlepaddle==3.2.2`: i wheel 3.3.1
  sono rotti in modalità CPU su Windows e Linux (bug noto e aperto,
  [`PaddlePaddle/PaddleOCR#18162`](https://github.com/PaddlePaddle/PaddleOCR/issues/18162)).
  Dettagli e tabella completa: [`README.md`](../../README.md).
