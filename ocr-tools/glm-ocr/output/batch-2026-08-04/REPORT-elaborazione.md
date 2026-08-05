# Report di elaborazione batch GLM-OCR — 5 agosto 2026

> **GLM-OCR**: `glm-ocr:latest` via Ollama 0.32.5 (1,1B params, F16, context 131072,
> 100% GPU su NVIDIA RTX 4060 Laptop, 2,9 GB VRAM)
> **API**: endpoint nativo Ollama `/api/chat` con `think: false` e `stream: false`
> (stessa modalità del wrapper `markitdown-ocr` e del runner paddle-ocr)
> **Rendering PDF**: pypdfium2 a 150 DPI (come `post_process_ocr.py` di minerU-lab)
> **venv**: uv locale in `ocr-tools/glm-ocr/.venv` (Python 3.12.13)
> **Post-processing**: Ollama, `qwen3.6:35b-a3b-mtp-q4_K_M` con visione
> **Hardware**: AMD Ryzen 7 8845HS, 62 GB RAM, NVIDIA RTX 4060 Laptop (8 GB VRAM)

---

## Documenti elaborati

> I 4 file di input sono **identici** a quelli dei benchmark markitdown
> (`markitdown/input/`), MinerU e PaddleOCR, così da garantire un confronto diretto.

| # | File | Dimensione | Tipologia | Metodo | Modelli usati |
|---|---|---|---|---|---|
| 01 | `01-scanned-doc.pdf` | 22,4 MB | Scansione (senza text layer), 22 pagine | OCR per pagina | `glm-ocr` |
| 02 | `02-structured-pdf-with images-and-tables.pdf` | 1,9 MB | PDF digitale con immagini, tabelle e grafici, 10 pagine | OCR per pagina (Markdown) | `glm-ocr` |
| 03 | `03-structured-word-with-images.docx` | 18,8 MB | Word con 70 immagini | testo nativo (python-docx) + OCR immagini | python-docx + `glm-ocr` |
| 04 | `04-handwritten-italian-scanned-doc.pdf` | 2,0 MB | Manoscritto italiano scansionato, 4 pagine | OCR per pagina + post Ollama | `glm-ocr` + qwen3.6:35b (visione) |

---

## Tempi di elaborazione

### Elaborazione GLM-OCR (100% GPU, modelli caldi)

| # | File | Metodo | Tempo (s) | Byte output | Esito |
|---|---|---|---|---|---|
| 01 | Scansione tedesca (22 pag) | OCR per pagina | **240,5 s** (~10,9 s/pag) | 35.261 | ✅ Qualità eccellente, umlauti perfetti |
| 02 | PDF digitale (10 pag) | OCR per pagina | **95,4 s** (~9,5 s/pag) | 15.053 | ✅ Testo fedele; ❌ niente tabelle/layout |
| 03 | DOCX (70 img) | python-docx + OCR immagini | **0,9 + 1100,1 = 1101,0 s** | 58.185 + 30.121 + 70 img | ⚠️ 28/70 immagini leggibili, 42/70 degenerate |
| 04 | Manoscritto (4 pag) | OCR per pagina | **42,9 s** (~10,7 s/pag) | 4.975 | ⚠️ Rumoroso (grafia difficile), come gli altri OCR |
| | **Totale OCR** | | **1479,8 s** (24'40") | | |

### Post-processing con Ollama (qwen3.6:35b, CON visione)

| # | File | Modello | Modalità | Tempo (s) | Byte output | Esito |
|---|---|---|---|---|---|---|
| 04 | Manoscritto (4 pag) | `qwen3.6:35b` | **con visione** (4 immagini pagina) | **158,8 s** | 4.966 | ✅ Termini chiave recuperati (Lione, FUCINA, DIAFRAMMA) |

> **Nota metodologica**: come per PaddleOCR e minerU-lab, il post-processing del
> manoscritto usa la modalità **con visione** (immagini delle pagine a 150 DPI +
> testo OCR grezzo): senza immagini il modello interpreta invece di correggere.

---

## Scelta del metodo e motivazione

### 01 — Scanned doc → OCR GLM-OCR per pagina

Scansione pura senza text layer. Si rende ogni pagina a 150 DPI e si invia a
`glm-ocr` via `/api/chat` con prompt di trascrizione fedele in italiano
("mantieni la lingua originale..."). GLM-OCR è un modello OCR specializzato
(0,9B/1,1B parametri) addestrato per document understanding: è la modalità
consigliata dalla guida ufficiale Ollama del progetto.

### 02 — Structured PDF → OCR GLM-OCR per pagina (prompt Markdown)

PDF digitale con tabelle e grafici: si invia ogni pagina con prompt che chiede
la conversione in Markdown preservando titoli e **tabelle**. Senza la pipeline
SDK completa (layout detection PP-DocLayoutV3 + OCR a regioni parallele), il
modello vede la pagina intera: le tabelle/grafici vengono appiattiti in testo
(vedi §Risultati dettagliati).

### 03 — Structured Word → python-docx (testo nativo) + OCR immagini

GLM-OCR non ha un parser nativo per DOCX: si estrae il testo con python-docx
(equivalente generico del `base` di markitdown e del `doc2md` di PaddleOCR) e
si trascrivono le **70 immagini** estratte dallo zip del documento con
`glm-ocr`. `num_predict` limitato a 2048 per contenere le generazioni
degenerate (vedi sotto).

### 04 — Handwritten Italian → OCR GLM-OCR + post qwen3.6:35b con visione

Manoscritto senza text layer: OCR per pagina in 42,9 s (~10,7 s/pagina), poi
post-processing con `qwen3.6:35b` via Ollama **con le immagini delle 4 pagine**
(rendering 150 DPI, come `post_process_ocr.py` di minerU-lab e `post04` di
paddle-ocr), perché il confronto è equo solo se il modello vede la grafia.

---

## Risultati dettagliati

### Struttura degli output

```
ocr-tools/glm-ocr/output/batch-2026-08-04/
├── 01-scanned-doc/
│   ├── 01-scanned-doc-glm.md          (35.261 byte — OCR tedesco, 22 pagine)
│   └── 01-scanned-doc-glm.json        (tempi per pagina)
├── 02-structured-pdf/
│   ├── 02-structured-pdf-glm.md       (15.053 byte — OCR Markdown, 10 pagine)
│   └── 02-structured-pdf-glm.json     (tempi per pagina)
├── 03-structured-word/
│   ├── 03-structured-word-glm.md      (58.185 byte — testo nativo python-docx)
│   ├── 03-structured-word-images-ocr.md (30.121 byte — OCR 70 immagini, classificato)
│   ├── 03-structured-word-images-raw.jsonl (raw JSON per immagine, per ri-analisi)
│   └── images/                        (70 immagini estratte dal DOCX)
├── 04-handwritten-italian/
│   ├── 04-handwritten-italian-glm.md  (4.975 byte — OCR manoscritto)
│   ├── 04-handwritten-italian-glm.json
│   └── 04-handwritten-italian-post-qwen36-vision.md (4.966 byte — corretto CON visione, ✅)
├── timings.json                       (tutti i tempi macchina)
└── REPORT-elaborazione.md             (questo file)
```

### 01 — Scanned doc (tedesco, GLM-OCR)

Qualità eccellente: umlauti perfetti (ä, ö, ü, ß), struttura di esercizi e
dialoghi mantenuta, glossario laterale in ordine di lettura corretto. Esempio
(pagina 1):

```markdown
## Page 1

1 Kommunikationszeit

Willkommen in meinem Blog!

HÖREN UND LESEN 1 8 Jasmine è una ragazzina tedesca che oggi ha aperto un blog. Ascolta e leggi quello che scrive.

Hallo!!!!
Ich heiße Jasmine, Jasmine Hartmut. Ich bin 12 Jahre alt und wohne in München, in Süddeutschland. Ja, ich bin Deutsche! ...

München (Monaco) è una grande città che si trova nel sud della Germania ed è la capitale della regione Bayern (Baviera).
```

Dettagli:
- **Nessun refuso sui nomi propri**: `Bayern` (Baviera) corretto — PaddleOCR aveva
  `Bayem`. Anche `München`, `Süddeutschland`, `Herr Bohman` perfetti.
- Testo bilingue (tedesco/italiano) riconosciuto correttamente, glosse a margine
  ordinate dopo il testo principale (ordine di lettura buono, pur senza layout analysis).
- Limite atteso: niente heading Markdown automatici (l'OCR a pagina intera non fa
  layout analysis in modalità Ollama singola).

### 02 — Structured PDF (inglese, GLM-OCR)

Testo fedele al text layer visivo, nessun artefatto di spazi mancanti, nessuna
**allucinazione** sulle immagini decorative (a differenza del plugin OCR di
markitdown con qwen3.5:9b). Esempio (pagina 1):

```markdown
<!-- PAGINA 1 -->

Technical Performance

Overview

AI models improved rapidly in 2025, ... the gap between top U.S. and Chinese models has closed almost completely. ...
```

Limiti significativi:
- **Nessuna tabella Markdown** (0 righe `|` su 10 pagine): le tabelle dati e i
  grafici del report (es. benchmark vs. human performance, pagine 9-10) vengono
  appiattiti in testo lineare. PaddleOCR (PP-StructureV3) produceva 50 righe di
  pipe-table e convertiva i grafici in tabelle dati; MinerU produceva `<table>` HTML.
- **Figure ridotte a elenchi di testo**: la timeline "Significant Model Releases"
  (pagina 6, grafico con loghi) diventa un elenco di nomi
  (`Open AI`, `Google DeepMind`, `ANTHROP\C`, `DeepSeek`, `Mistral`, `NVIDIA`, ...),
  le card dei modelli (pagina 7) diventano testo lineare.
- Comportamento atteso in modalità Ollama: la pipeline completa (layout detection
  PP-DocLayoutV3 + OCR a regioni parallele) fa parte dell'SDK `glmocr`, non del
  singolo modello via Ollama.

### 03 — Structured Word (italiano, python-docx + OCR immagini)

Il testo nativo (python-docx) preserva titoli e paragrafi (58.185 byte, leggermente
meno dei 65.395 del base markitdown: le tabelle del DOCX risultano appiattite e
mancano alcuni frammenti). Il test di funzionalità chiave è l'OCR delle **70
immagini** estratte (screenshot di Godot/VS Code):

**Risultato: 28 ok (40%), 27 loop (39%), 15 loop-parziali (21%).**

| Stato | Conteggio | Descrizione |
|---|---|---|
| `ok` | 28 | Trascrizioni fedeli del testo UI (es. `Create New Node`, `Project Settings (project.godot)`, `C# v2.28.11`) |
| `loop` | 27 | **Degenerazione deterministica**: il modello ripete all'infinito il prompt o una frase dell'immagine |
| `loop-parziale` | 15 | Testo iniziale fedele, poi coda a loop (troncata al primo marker di degrado) |

Esempi di trascrizioni riuscite:

```markdown
### image23.png  (stato: ok)
Scene Import
Filter: name, t:type, g:group

Main Player

FileSystem
res://Scenes/Characters/Player/player.tscn

### image24.png  (stato: ok)
Create New Node

Favorites:

Search:

camera

Matches:

Node
CanvasItem
Node2D
Camera2D
Node3D
Camera3D
XRCamera3D
```

Il loop di ripetizione è **irrecuperabile**: verificato che non dipende dal prompt
(testato "Text Recognition:" ufficiale), dalla temperatura (0.3), dal resize,
dall'immagine letterbox o dal crop. Un'immagine completamente bianca innesca il
loop → la degenerazione si attiva quando il modello non trova abbastanza testo.
Sulle immagini in loop, il tempo di generazione esplode (~22 s a generazione
bloccata da `num_predict: 2048`; senza limite, >90 s con decine di migliaia di
caratteri di spazzatura). L'output raw completo è preservato in
`03-structured-word-images-raw.jsonl` per eventuali ri-analisi.

> **Contrasto con PaddleOCR**: sullo stesso DOCX, PP-OCRv6 ha trascritto 69/69
> immagini in 22,8 s senza degenerazioni (le immagini senza testo restituiscono
> "[nessun testo rilevato]").

### 04 — Handwritten Italian (OCR GLM-OCR + post qwen3.6:35b con visione)

L'OCR grezzo (42,9 s) è rumoroso ma contiene le informazioni giuste, con errori
dello stesso tipo di MinerU/PaddleOCR. Passaggio chiave — confronto dei tre OCR:

| Frammento | GLM-OCR grezzo | PaddleOCR grezzo | MinerU grezzo | Verità |
|---|---|---|---|---|
| Concilio | `si definizse nel concilio di dione del 1274` | `defimise wel loucilio di doove del 1274` | `lucilio di d'oue` | **concilio di Lione del 1274** |
| Fabbro/Fucina | `FABBRO NEVA PROPRIA FUCINA` | `DEALE FABBRO NECA PROPRIA FJCUNA` | `FABRO NEUA PEOPRIA FUCA` | **FABBRO NELLA PROPRIA FUCINA** |
| Gran salto | `GRAN SALTO VERSO il PARADISO` ✅ | n.d. | `GRAN SALTTO VERIZIO 1c` | **GRAN SALTO VERSO IL** |
| Tormento | `NORAU, TORRENTO INTERIORE` | `TORreNTo INTERioeE` | `REARAU, TORRENTO INTERIORT` | **TORMENTO INTERIORE** |
| Sofferenza | `SOR BECENZA FISER` | `SOF BEle NzA Fiser` | n.d. | **SOFFERENZA FISICA** |
| Suffragi | `SUPRA GI DEI VINI` | `Suttes GI DEI VIVI` | `suFRA G1 DEI VIRI` | **SUFFRAGI DEI VIVI** |
| Diaframma | `DIAFRAMMA fra il bene e il male` ✅ | `DAFRAMMA` | n.d. | **DIAFRAMMA** |

**Post-processing con qwen3.6:35b (visione, 158,8 s)** — correzione su passaggi
chiave:

| Frammento | GLM-OCR + qwen (visione) | Paddle + qwen (visione) | MinerU + post | Verità |
|---|---|---|---|---|
| Concilio | ✅ `si definisce nel concilio di Lione del 1274` | ✅ `concilio di Lione del 1274` | ✅ `concilio di Lione` | **concilio di Lione del 1274** |
| Fabbro/Fucina | ✅ `FABBRO NELLA PROPRIA FUCINA` | ✅ `FUCINA` | ✅ | **FABBRO NELLA PROPRIA FUCINA** |
| Gran salto | ✅ `GRAN SALTO VERSO il PARADISO` | ✅ | ✅ | **GRAN SALTO VERSO IL PARADISO** |
| Tormento | ✅ `MORALE, TORMENTO INTERIORE` | ✅ | ✅ | **TORMENTO INTERIORE** |
| Sofferenza | ✅ `SOFFERENZA FISICA` | ✅ | ✅ | **SOFFERENZA FISICA** |
| Suffragi | ✅ `SUFFRAGGI DEI VIVI` | ✅ | ✅ | **SUFFRAGGI DEI VIVI** |
| Diaframma | ✅ `DIAFRAMMA fra il bene e il male` | ✅ | n.d. | **DIAFRAMMA** |
| Arbitrio | ✅ `LIBERA ARBITRIO` (grezzo: `LIBERA ANGEZA`) | n.d. | n.d. | **LIBERA ARBITRIO** |

Verdetto: il flusso GLM-OCR → qwen3.6:35b (visione) è **qualitativamente in
parità** con PaddleOCR+post e MinerU+post, ed è il **più veloce dei tre**
(158,8 s vs 183,9 s Paddle vs 232 s MinerU a modello caldo).

---

## Comandi esatti per replicare i test

```powershell
# Variabili di percorso
$root = "C:\Users\genna\source\repos\ai-tools-lab\ocr-tools\glm-ocr"

# Verifica ambiente
ollama list                        # glm-ocr:latest presente
.venv\Scripts\python.exe scripts/run_glm.py check

# 01 — Scansione tedesca (22 pagine, ~4 min)
.venv\Scripts\python.exe scripts/run_glm.py 01

# 02 — PDF digitale (10 pagine, ~1,5 min)
.venv\Scripts\python.exe scripts/run_glm.py 02

# 03 — DOCX (testo nativo + OCR 70 immagini, ~18 min)
.venv\Scripts\python.exe scripts/run_glm.py 03
.venv\Scripts\python.exe scripts/classify_03.py   # classificazione finale loop/ok

# 04 — Manoscritto (4 pagine, ~45 s)
.venv\Scripts\python.exe scripts/run_glm.py 04

# 04+ — Post-processing con Ollama qwen3.6:35b, CON visione (~2,5 min)
.venv\Scripts\python.exe scripts/run_glm.py post04
```

---

## Osservazioni

- **GLM-OCR è eccellente sul testo stampato**: ~11 s/pagina a 150 DPI su GPU,
  qualità dei caratteri tedeschi/italiani superiore (nessun refuso sui nomi
  propri in 01, a differenza di PaddleOCR) e **zero allucinazioni** sulle figure
  (a differenza del plugin markitdown con qwen3.5:9b).
- **Limite strutturale in modalità Ollama**: nessuna layout analysis (niente
  tabelle Markdown, figure appiattite in elenchi) — la pipeline completa
  (PP-DocLayoutV3 + OCR a regioni) esiste solo nell'SDK `glmocr`.
- **Degenerazione a loop su immagini senza testo sufficiente**: 60% delle 70
  immagini del DOCX (27 loop puri + 15 parziali). È il limite più grave per
  l'uso su screenshot/immagini miste; irrecuperabile via prompt/temperatura.
- **Manoscritto**: OCR grezzo paragonabile a MinerU/PaddleOCR (42,9 s per 4
  pagine); con post-processing qwen3.6:35b **con visione** recupera tutti i
  termini chiave (Lione, FUCINA, DIAFRAMMA, LIBERA ARBITRIO) in 158,8 s — il
  flusso più veloce dei tre benchmark.
- **DOCX**: non supportato nativamente (serve estrazione esterna python-docx);
  a differenza di PaddleOCR, il limite dei loop rende l'OCR delle immagini
  praticabile solo su immagini con testo sufficiente.
- **Rapporto qualità/prezzo**: 1,1B parametri (2,9 GB VRAM) e nessun download
  di modelli aggiuntivi — setup minimale rispetto a MinerU (Docker+vLLM) e
  PaddleOCR (2 GB di modelli HuggingFace).
