# Come leggono i documenti gli agenti AI — PDF, Office e formati non testuali

> **Documento orizzontale** sul problema fondamentale dell'input dei documenti
> negli agenti AI: perché un LLM non "legge" nativamente un PDF o un `.docx`,
> cosa fanno davvero i tool nativi (es. il `Read` di Claude Code / OpenCode),
> e quali strategie (parser, OCR, VLM, pipeline ibride) si usano per coprire
> i formati binari. È la cornice teorica che raccoglie i tool operativi già
> documentati nelle altre cartelle del repo (`markitdown/`, `ocr-tools/`,
> `book-to-skill/`).

Piattaforma di riferimento: **Windows 11** · Stack: **Claude Code / OpenCode** · Provider: **Opencode Go (DeepSeek) + Zai (GLM)** · Runtime LLM locale: **Ollama 0.32.4**

<a name="indice"></a>

1. [Il problema fondamentale](#il-problema)
2. [Cosa significa "leggere" per un LLM](#cosa-significa-leggere)
3. [Cosa fa il tool nativo `Read`](#tool-nativo-read)
4. [Tassonomia: come si leggono i formati non testuali](#tassonomia)
5. [Parser strutturali (nessuna AI)](#parser-strutturali)
6. [OCR engine (riconoscimento da raster)](#ocr-engine)
7. [VLM e LLM vision (modelli multimodali)](#vlm)
8. [Pipeline ibride (markitdown, MinerU, docling, unstructured)](#pipeline-ibride)
9. [Tabella riassuntiva per formato](#tabella-formati)
10. [Tabella riassuntiva per strumento](#tabella-strumenti)
11. [Albero di decisione per l'agente](#albero-decisione)
12. [Cross-reference ai tool del repo](#cross-reference)
13. [Limiti noti e trasparenza metodologica](#limiti)
14. [Glossario](#glossario)
15. [Riferimenti](#riferimenti)

---

<a name="il-problema"></a>

## 1. Il problema fondamentale

Un agente AI basato su LLM[^llm] è, nella sua essenza, un **motore che consuma token di testo**[^token]. Non "apre i file" nel senso umano del termine: riceve in input una sequenza di token e ne produce un'altra in output. Tutta la magia dell'integrazione con il filesystem consiste nel **ponte** tra il file su disco e la sequenza di token (o di immagini) che il modello può effettivamente elaborare.

Per i file di **testo puro** il ponte è banale: il tool nativo legge i byte, li decodifica come UTF‑8[^utf8] (o altra codifica) e li passa al modello. Per i formati **binari** o **container**[^container] (PDF, DOCX, XLSX, PPTX, EPUB, immagini raster, audio, video, database) il ponte non esiste nativamente: serve uno strumento esterno che faccia la **traduzione** in testo (o in immagine, se il modello è multimodale[^multimodale]).

> **L'idea chiave, spesso fraintesa.** Dire "l'agente legge il PDF" è una
> scorciatoia. Tecnicamente l'agente legge **la rappresentazione testuale
> (o visiva) che uno strumento ha estratto dal PDF**. Cambiare strumento
> cambia la rappresentazione, e quindi cambia ciò che l'agente "vede".
> Un PDF scansionato passato a `markitdown` senza OCR produce **4 byte**
> ("nessun testo embedded"); lo stesso PDF passato a `markitdown-ocr`
> con `glm-ocr` produce **35 KB di testo trascritto**. Il file è identico,
> cambia solo il ponte.

### Perché i formati Office sono "binari" anche quando sembrano testo

I file `.docx`, `.xlsx`, `.pptx`, `.odt` (e anche `.epub`) non sono formati binari opachi: sono **archivi ZIP** contenenti **XML** secondo lo standard **ECMA‑376 / OOXML**[^ooxml] (o ODF per LibreOffice). In teoria basterebbe `unzip` e leggere l'XML. In pratica:

- il contenuto testuale è sparso tra più file XML (`word/document.xml`, `xl/sharedStrings.xml`, `ppt/slides/slide1.xml`);
- le relazioni, gli stili, le immagini, gli oggetti embedded sono in file separati con nomi generati;
- il testo è spesso frammentato in run[^run] (`<w:r>`) che spezzano le parole.

Leggerli a mano è possibile ma inutilizzabile. Ecco perché servono parser[^parser] dedicati (`python-docx`, `openpyxl`, `python-pptx`, `mammoth`, `pandoc`, `libreoffice --headless`) o pipeline di livello superiore (`markitdown`, `unstructured`, `docling`).

> ⚠️ **Conseguenza pratica.** Se provi a leggere un `.docx` con un tool
> pensato per il testo (o con `cat`), ottieni una salsiccia di byte ZIP
> illeggibile — non il documento. L'errore tipico del principiante è dare
> in pasto all'LLM l'output grezzo di `cat documento.docx`.

---

<a name="cosa-significa-leggere"></a>

## 2. Cosa significa "leggere" per un LLM

Un LLM moderno può consumare, in input, due tipi di dato:

| Tipo | Cosa è | Esempi |
|---|---|---|
| **Token di testo** | La sequenza simbolica che il tokenizer[^tokenizer] ha prodotto dal testo UTF‑8 | Sorgenti codice, Markdown, JSON, XML, testo estratto da PDF/Office |
| **Patch di immagine** (solo modelli multimodali / VLM[^vlm]) | L'immagine raster codificata (PNG/JPG) e trasformata in patch dal vision encoder | Foto, scan, screenshot, pagina di PDF renderizzata |

Un LLM **solo-testo** (es. DeepSeek V4, GLM‑4.7 base, la maggior parte dei modelli locali non‑vision) consuma solo token. Un LLM **multimodale / vision** (GPT‑5.6, Gemini 3, Claude 5 con vision, GLM‑5.1, Qwen 3.5/3.6, Llama 4, `glm-ocr` via Ollama) consuma entrambi.

Da questo derivano tre conseguenze operative:

1. **Per il testo** basta estrarlo dal file → renderlo come stringa → passarlo al modello.
2. **Per le immagini** (incluse le pagine dei PDF renderizzate come bitmap) serve un modello vision, altrimenti l'immagine va prima convertita in testo via OCR[^ocr].
3. **Per l'audio/video** serve un modello che li supporti nativamente (es. Gemini per l'audio, GPT‑4o) oppure un pre‑processing (whisper per la trascrizione, ffmpeg per i frame).

La distinzione **solo-testo vs multimodale** è il primo filtro quando si sceglie come far leggere un documento all'agente.

---

<a name="tool-nativo-read"></a>

## 3. Cosa fa il tool nativo `Read`

I coding agent principali (Claude Code, OpenCode, e altri nello stesso filone) espongono un tool di lettura file, di solito chiamato `Read` o `read_file`. Questo tool sa gestire nativamente solo tre famiglie di input:

### ✅ Cosa il `Read` legge senza aiuti esterni

| Famiglia | Esempi di estensioni | Come viene passato al modello |
|---|---|---|
| **Testo puro** | `.txt`, `.md`, sorgenti codice (`.py`, `.js`, `.ts`, `.java`, `.go`, `.rs`, `.c`, `.cpp`, `.cs`, `.rb`, `.php`, `.swift`, `.kt`, …), dati strutturati (`.json`, `.yaml`, `.yml`, `.xml`, `.csv`, `.tsv`, `.toml`, `.ini`, `.cfg`), markup (`.html`, `.css`, `.svg` come XML), config files, log | Byte decodificati come testo (di solito UTF‑8), riga per riga |
| **Immagini raster** | `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.bmp` | Restituite come **allegato**; il modello le elabora se è multimodale |
| **PDF** | `.pdf` | Il testo embedded viene **estratto** e passato al modello; in alcuni runtime[^runtime] (Claude) anche le pagine vengono renderizzate come immagini allegate |

### ❌ Cosa il `Read` NON legge nativamente

| Famiglia | Perché |
|---|---|
| **Office binari** `.docx`, `.xlsx`, `.pptx`, `.odt`, `.ods`, `.odp` | Sono ZIP+XML: il tool li aprirebbe come byte grezzi → garbage |
| **EPUB** | Anche questo è ZIP+XHTML |
| **Formati compressi** `.zip`, `.7z`, `.gz`, `.tar`, `.rar` | Binari |
| **Database / formato proprietari** `.sqlite`, `.db`, `.accdb`, `.pst`, `.ost` | Binari |
| **Audio/Video** `.mp3`, `.wav`, `.mp4`, `.mkv`, `.mov` | Richiedono trascrizione / estrazione frame |
| **CAD, immagini disco, formati grafici vettoriali complessi** `.dwg`, `.iso`, `.psd` | Binari, serve convertitore specifico |
| **PDF scansionati senza text layer**[^textlayer] | Il `Read` estrae il testo embedded, ma se non ce n'è (solo pixel) l'output è vuoto |

### Il caso "PDF" merita attenzione

Il PDF è il formato più subdolo, perché ha **quattro nature diverse**:

1. **PDF digitale con text layer** (es. esportato da Word/LaTeX) → il `Read` estrae il testo, funziona benissimo.
2. **PDF digitale con text layer + immagini con testo** (es. slide con screenshot di codice) → il `Read` estrae solo il testo principale, le immagini con testo vengono perse.
3. **PDF scansionato senza text layer** (es. libro scannerizzato) → il `Read` restituisce un output vuoto o quasi. Serve OCR.
4. **PDF misto** (text layer residuo di cattiva qualità + immagini scan) → il `Read` restituisce testo sporco mescolato a OCR embedded pessimo. Serve OCR con flag `--ocr-only` (vedi `markitdown-ocr`).

> ⚠️ **Sintomo tipico del caso 3**: l'agente restituisce "documento vuoto" o un
> file da 4 byte su un PDF da 23 MB. Non è un bug dell'agente: è che il PDF
> non ha testo estraibile. Va convertito con un motore OCR.

---

<a name="tassonomia"></a>

## 4. Tassonomia: come si leggono i formati non testuali

Esistono **quattro grandi famiglie di strategie** per tradurre un formato non testuale in qualcosa che un LLM possa consumare. Si differenziano per complessità, qualità, costo, velocità e tipo di informazione preservata.

```
┌────────────────────────────────────────────────────────────────────┐
│           FORMATO NON TESTUALE (PDF/Office/immagine/scan)          │
└───────────────────────────────┬────────────────────────────────────┘
                                │
        ┌───────────────────────┼───────────────────────┐
        ▼                       ▼                       ▼
 ┌──────────────┐     ┌──────────────────┐    ┌──────────────────┐
 │  PARSER      │     │  OCR ENGINE      │    │  VLM / LLM       │
 │  strutturale │     │  (raster → txt)  │    │  vision          │
 │  (no AI)     │     │  (AI specializz.)│    │  (multimodale)   │
 └──────┬───────┘     └────────┬─────────┘    └────────┬─────────┘
        │                      │                       │
        └──────────┬───────────┴───────────┬───────────┘
                   ▼                       ▼
        ┌──────────────────────────────────────────┐
        │   PIPELINE IBRIDA                        │
        │   (markitdown, MinerU, docling,          │
        │    unstructured, LlamaParse)             │
        │   combina parser + OCR + VLM             │
        └──────────────────────────────────────────┘
```

| # | Strategia | Idea | Quando basta | Limiti |
|---|---|---|---|---|
| 1 | **Parser strutturale** | Legge il formato nativo e ne estrae il contenuto testuale/strutturale | Documenti digitali con testo embedded | Niente su raster, manoscritti, immagini con testo |
| 2 | **OCR engine** | Riconosce il testo dai pixel di un'immagine | Scansioni di stampa, documenti senza text layer | Manoscritti difficili, layout complessi, formule |
| 3 | **VLM / LLM vision** | Invia l'immagine a un modello multimodale che "la guarda" e la descrive/trascrive | Manoscritti, layout complessi, figure, formule | Lento, costoso, non deterministico |
| 4 | **Pipeline ibrida** | Compone 1+2+3 scegliendo il metodo giusto per ogni elemento | Tutto | Più complessa da configurare, ma è la soluzione reale |

Le sezioni seguenti entrano nel dettaglio di ciascuna.

---

<a name="parser-strutturali"></a>

## 5. Parser strutturali (nessuna AI)

Sono librerie/CLI che leggono il formato nativo senza AI: estraggono testo, struttura e a volte layout. Sono **i più veloci e affidabili** quando il documento ha un testo embedded di qualità.

### 5.1 PDF

| Strumento | Tipo | Punti di forza | Limiti |
|---|---|---|---|
| `pdfplumber` (Python) | Libreria | Testo + tabelle + bounding box[^bbox], posizione (x,y) | Niente OCR, lento su PDF grandi |
| `PyMuPDF` / `fitz` | Libreria | Velocissimo, estrae testo, immagini, annotazioni, rendering pagina | API meno "pythonica" |
| `pdfminer.six` | Libreria | Layout fine, posizione precisa | Lento, API di basso livello |
| `pypdf` / `PyPDF2` | Libreria | Lettura/scrittura, merge/split | Estrazione testo debole su layout complessi |
| `pdftotext` (poppler) | CLI[^cli] | Veloce, semplice | Niente struttura, perde tabelle |
| `poppler-utils` | CLI | `pdftotext`, `pdftoppm`, `pdfinfo` | Strumento Unix classico |

### 5.2 Office

| Strumento | Formati | Punti di forza |
|---|---|---|
| `python-docx` | `.docx` | Accesso a paragrafi, run, stili, tabelle |
| `python-pptx` | `.pptx` | Slide, shape, testo, note |
| `openpyxl` | `.xlsx` | Celle, formule, stili, grafici |
| `xlrd` / `xlwt` | `.xls` (legacy) | Vecchio formato binario |
| `mammoth` | `.docx` → HTML/Markdown | Mantiene semantica (titoli, liste) |
| `pandoc` | Tantissimi | **Swiss army knife**: Office, HTML, LaTeX, EPUB, Markdown ↔ |
| `libreoffice --headless` | Tutto Office | Conversione via motore LibreOffice (fallback universale) |
| `Aspose.Words/Cells/Slides` | Office | Commerciale, altissima fedeltà |

### 5.3 HTML, XML, JSON, CSV

Questi sono **già testo**: il `Read` nativo li legge senza problemi. Per la conversione in Markdown più pulita si usa `pandoc` o `html2text`.

### 5.4 EPUB

È un ZIP di file XHTML + immagini. Scompattarlo (`unzip book.epub -d book/`) e leggere gli `OEBPS/*.xhtml`, oppure usare `pandoc book.epub -o book.md` o `ebook-convert` (Calibre).

> **Cross-reference.** Il tool `book-to-skill` (cartella [`book-to-skill/`](../book-to-skill/))
> usa **docling** per estrarre testo + struttura da PDF/EPUB/DOCX prima
> di costruire la skill. Vedi [`guida-book-to-skill.md`](../book-to-skill/guida-book-to-skill.md).

---

<a name="ocr-engine"></a>

## 6. OCR engine (riconoscimento da raster)

Gli OCR engine sono **modelli di AI specializzati** che riconoscono testo dai pixel. Sono la risposta ai PDF scansionati e alle immagini con testo. A differenza dei VLM generalisti, sono ottimizzati per velocità e accuratezza sul testo stampato.

### 6.1 Engine principali

| Engine | Origine | Punti di forza | Limiti |
|---|---|---|---|
| **Tesseract** | HP → Google, open source | Standard de facto, ~110 lingue, API in tanti linguaggi | Layout weak, lento su manoscriti, niente GPU nativa |
| **PaddleOCR** | Baidu, OSS[^oss] | Veloce (GPU)[^gpu], multilingua, **PP‑StructureV3** per layout/tabelle/formule/grafici | Setup più pesante (PaddlePaddle) |
| **EasyOCR** | Community, OSS | Semplice (PyTorch), 80+ lingue | Più lento di PaddleOCR |
| **Surya** | Community, OSS | OCR + layout + table detection, moderno | Più giovane, meno documentato |
| **GLM-OCR** (via Ollama) | Z.ai, dedicato | **Specializzato OCR su stampa**, ~10 s/pagina, 0,9 GB | Debole su manoscritti |
| **DocTR** | Mindee, OSS | Layout-aware[^layoutaware], good quality | Meno lingue asiatiche |
| **Azure AI Document Intelligence**, **AWS Textract**, **Google Document AI** | Cloud | Altissima qualità, form, tabelle, hand‑print | Costo per pagina, lock‑in cloud |

### 6.2 Cosa fa un OCR engine

1. **Preprocessing**: binarizzazione, deskew, denoise (a volte).
2. **Text detection**: trova le regioni con testo (bounding box).
3. **Text recognition**: per ogni regione, riconosce i caratteri.
4. **Layout analysis** (non tutti): raggruppa le regioni in paragrafi, colonne, tabelle, figure.

I motori moderni (PaddleOCR PP‑StructureV3, MinerU, docling) fanno anche **table recognition** (ricostruiscono la griglia) e **formula recognition** (MathML[^mathml]/LaTeX[^latex]).

### 6.3 Limiti onesti dell'OCR

- **Manoscritti**: anche il miglior OCR sbaglia su grafie ambigue. Va sempre riletto a fronte per uso critico.
- **Non determinismo**: due esecuzioni danno risultati leggermente diversi.
- **Layout complesso**: riviste, quotidiani, poster con colonne e inserzioni spezzano l'ordine di lettura.
- **Lingue miste**: italiano + tedesco + simboli matematici nella stessa pagina richiedono engine multilingua.
- **Caratteri piccoli/degradati**: scansioni a basso DPI (< 200) peggiorano drasticamente la qualità.

> **Cross-reference.** In questo repo è documentato il benchmark di
> **PaddleOCR** (PP‑OCRv6, ~1 s/pagina su GPU, PP‑StructureV3) contro MinerU:
> [`ocr-tools/paddle-ocr/README.md`](../ocr-tools/paddle-ocr/README.md) e
> [`CONFRONTO-MINERU-vs-PADDLEOCR.md`](../ocr-tools/paddle-ocr/confronto-minerU/CONFRONTO-MINERU-vs-PADDLEOCR.md).
> C'è anche la cartella [`ocr-tools/glm-ocr/`](../ocr-tools/glm-ocr/) con
> l'omologo test sul modello OCR specializzato `glm-ocr` via Ollama.

---

<a name="vlm"></a>

## 7. VLM e LLM vision (modelli multimodali)

I **Vision Language Model** (VLM) sono LLM addestrati a consumare immagini oltre che testo. Per l'OCR "intelligente" sono spesso superiori agli engine classici perché:

- capiscono il **contesto** (sanno che un modulo ha campi Nome/Cognome/Data);
- gestiscono **manoscritti** meglio di Tesseract/PaddleOCR;
- possono **descrivere figure** ("grafico a torta con tre fette", "fotografia di un circuito");
- riconoscono **formule matematiche** e le convertono in LaTeX;
- tollerano **rotazione, rumore, prospettiva**.

### 7.1 Modelli vision rilevanti

| Modello | Tipo | Dove | Note |
|---|---|---|---|
| **GPT‑5.6 Sol / Terra / Luna** | Cloud | OpenAI API[^api] | Ottimo su testo + figure, reasoning visivo |
| **Gemini 3 Pro / 3.5 Flash** | Cloud | Google AI Studio / Vertex | Lunga context, audio+video+immagine |
| **Claude Fable 5 / Opus 5 / Sonnet 5** (vision) | Cloud | Anthropic API | Eccellente su trascrizione e reasoning visivo |
| **GLM‑5.1** | Cloud / self‑host | Z.ai / HuggingFace | Modello cinese, buono su CJK[^cjk] + inglese |
| **Qwen 3.5 / Qwen 3.6** (vision) | Open weights[^openweights] | HF / Ollama | Forte su OCR, CJK |
| **Llama 4 Scout / Maverick** | Open weights | HF / Ollama | Llama multimodale |
| **`glm-ocr`** | Open weights dedicato | Ollama | Specializzato OCR stampa, ~10 s/pagina |
| **`qwen3.6:35b`** (vision) | Open weights | Ollama | Generalista vision, buono su manoscritti |

### 7.2 Il pattern "page-as-image"

Il modo tipico per far leggere un PDF a un VLM è:

1. **Renderizzare** ogni pagina come immagine a 200–300 DPI (con `pdftoppm`, `PyMuPDF`, `convert` di ImageMagick).
2. **Inviare** l'immagine al VLM con un prompt (es. "Trascrivi fedelmente tutto il testo…").
3. **Concatenare** le trascrizioni in un Markdown.

Questo è esattamente ciò che fa il plugin `markitdown-ocr` con il wrapper [`scripts/markitdown-ocr.py`](../markitdown/scripts/markitdown-ocr.py).

### 7.3 Avvertenza critica: il problema del "thinking"

I modelli Ollama recenti con capability `thinking` (qwen3.5, qwen3.6, gemma4) generano una lunga traccia di ragionamento **prima** della risposta. Se si chiamano via endpoint OpenAI‑compatibile (`/v1/chat/completions`) il parametro `think:false` non viene onorato → timeout infiniti (10+ minuti senza risposta). Soluzione: usare l'API nativa Ollama (`POST /api/chat` con `"think": false`). Dettagli in [`markitdown/guida-markitdown.md`](../markitdown/guida-markitdown.md) §4.4.

### 7.4 VLM vs OCR engine: quando scegliere cosa

| Scenario | Vince |
|---|---|
| PDF scansionato, **stampa pulita**, 100+ pagine, MAX SPEED | **GLM‑OCR** o **PaddleOCR** (3–10× più veloci dei VLM generalisti) |
| Manoscritto italiano | **VLM potente** (`qwen3.6:35b` o cloud Gemini 3 / GPT‑5.6) |
| Figure, diagrammi, foto da descrivere | **VLM** (l'OCR engine restituisce solo il testo) |
| Formule matematiche | **VLM** o engine con modulo dedicato (PaddleOCR PP‑Structure) |
| Tabella complessa | **PaddleOCR PP‑StructureV3** o **MinerU** o **VLM** |
| Batch notturno, costo zero | **OCR engine locale** |
| Qualità massima, costo non un problema | **VLM cloud** (GPT‑4o / Gemini) |

---

<a name="pipeline-ibride"></a>

## 8. Pipeline ibride (markitdown, MinerU, docling, unstructured, LlamaParse)

Nessuna strategia isolata basta in generale. Le **pipeline ibride** sono i tool che compongono parser + OCR + VLM, scegliendo il metodo giusto per ogni elemento. Sono gli strumenti che si dovrebbero usare nella realtà.

### 8.1 Quadro comparativo

| Tool | Origine | Idee chiave | Output |
|---|---|---|---|
| **markitdown** | Microsoft, OSS | Converter registry con priorità, plugin OCR via LLM vision | Markdown pulito |
| **MinerU** | Shanghai AI Lab, OSS | Pipeline industriale, VLM dedicato (MinerU2.5‑Pro) su vLLM[^vllm] | Markdown + JSON + immagini estratte |
| **docling** | IBM, OSS | Layout‑aware, chunking[^chunking] per RAG[^rag], table + figure extraction | Markdown + JSON + DocTags |
| **unstructured** | Unstructured.io, OSS | 20+ formati, "chunking" per RAG, connettore a tanti storage | JSON elementi + Markdown |
| **LlamaParse** | LlamaIndex, commerciale | PDF complessi, parsing con LLM, integrato in LlamaIndex | Markdown + JSON |
| **Azure Document Intelligence** | Microsoft, cloud | Prebuilt models (invoice, id, contract), alta qualità | JSON strutturato |
| **Google Document AI** | Google, cloud | Specialized processors, integrazione Vertex | JSON strutturato |

### 8.2 markitdown in dettaglio

`markitdown` è il tool Microsoft che converte **tutti i formati comuni in Markdown**. Punto di forza: **plugin OCR** (`markitdown-ocr`) che, attivato con un LLM vision esterno, rimpiazza i converter di PDF/DOCX/PPTX/XLSX con versioni che mandano le immagini al LLM e ne inseriscono la trascrizione nel Markdown, **in posizione Y corretta** rispetto al testo (interleave per coordinata).

Casi d'uso coperti (estratto, dettagli in [`markitdown/guida-markitdown.md`](../markitdown/guida-markitdown.md)):

| Caso | Comando |
|---|---|
| PDF digitale con testo | `markitdown file.pdf -o out.md` |
| PDF scansionato, stampa (MAX SPEED) | `markitdown-ocr scan.pdf -o out.md --model glm-ocr --ocr-only` |
| Manoscritto italiano | `markitdown-ocr file.pdf -o out.md --model qwen3.6:35b-a3b-mtp-q4_K_M --ocr-only` |
| Office nativo | `markitdown file.docx -o out.md` |
| Office con immagini contenenti testo | `markitdown-ocr file.pptx -o out.md` |

### 8.3 MinerU in dettaglio

Pipeline industriale open source con un VLM dedicato (MinerU2.5‑Pro) servito via vLLM con continuous batching[^contbatch]. Punti di forza:

- estrae e **descrive le immagini** ("ritratto di una ragazza sorridente…");
- riconosce **tabelle** e le restituisce come HTML `<table>`;
- gestisce **formule** (LaTeX);
- **molto veloce** sul manoscritto (21 s per 4 pagine vs 293 s di `markitdown-ocr` con `qwen3.6:35b`).

Limiti: richiede Docker, cold start[^coldstart] di 120 s per il VLM, più pesante di markitdown.

Confronto formale in [`markitdown/confronto-minerU/CONFRONTO-MINERU-vs-MARKITDOWN.md`](../markitdown/confronto-minerU/CONFRONTO-MINERU-vs-MARKITDOWN.md).

### 8.4 docling in dettaglio

Pipeline IBM, **layout‑aware**: ricostruisce la struttura logica del documento (titoli, paragrafi, liste, tabelle, figure) ed produce un formato intermedio (`DocTags`) che si presta al **chunking semantico per RAG**. Usato da `book-to-skill` per l'estrazione da PDF/EPUB/DOCX prima di costruire la skill. Vedi [`book-to-skill/guida-book-to-skill.md`](../book-to-skill/guida-book-to-skill.md).

---

<a name="tabella-formati"></a>

## 9. Tabella riassuntiva per formato

Per ogni formato comune, cosa funziona e con quale strategia.

| Formato | `Read` nativo | Parser | OCR | VLM | Pipeline ibrida consigliata |
|---|---|---|---|---|---|
| `.txt`, `.md`, sorgenti codice | ✅ | — | — | — | `Read` |
| `.json`, `.yaml`, `.xml`, `.csv`, `.toml` | ✅ | — | — | — | `Read` |
| `.html` | ✅ (grezzo) | `pandoc` per pulire | — | — | `pandoc` o `Read` |
| `.png`, `.jpg`, `.webp`, `.gif` | ✅ (vision) | — | OCR se serve testo | ✅ descrizione | `Read` (se multimodale) o OCR |
| `.pdf` digitale con testo | ✅ / ⚠️ | `pdfplumber`, `pdftotext` | — | — | `markitdown` |
| `.pdf` digitale + immagini con testo | ⚠️ | `pdfplumber` | per le figure | ✅ | `markitdown-ocr` |
| `.pdf` scansionato (stampa) | ❌ | — | ✅ `glm-ocr`, PaddleOCR | ✅ | `markitdown-ocr --model glm-ocr --ocr-only` o MinerU |
| `.pdf` manoscritto | ❌ | — | ⚠️ | ✅ `qwen3.6:35b` | `markitdown-ocr --model qwen3.6:35b --ocr-only` o MinerU |
| `.docx` | ❌ | `python-docx`, `mammoth`, `pandoc` | per immagini | ✅ | `markitdown` (base) o `markitdown-ocr` |
| `.xlsx` | ❌ | `openpyxl`, `pandas` | — | — | `markitdown` o `pandas.read_excel` |
| `.pptx` | ❌ | `python-pptx`, `pandoc` | per figure | ✅ | `markitdown` o `markitdown-ocr` |
| `.odt`, `.ods`, `.odp` | ❌ | `pandoc`, `libreoffice --headless` | — | — | `libreoffice` → docx → markitdown |
| `.epub` | ❌ | `pandoc`, `unzip` + xhtml | per cover/figure | ✅ | `pandoc` o `book-to-skill` (docling) |
| `.rtf` | ❌ | `pandoc`, `libreoffice` | — | — | `pandoc` |
| `.zip`, `.7z`, `.gz` | ❌ | spacchettare prima | — | — | `unzip` → leggere i file dentro |
| `.mp3`, `.wav` | ❌ | — | — | (Gemini audio) | `whisper` → trascrizione |
| `.mp4`, `.mkv` | ❌ | — | frame | (Gemini video) | `ffmpeg` → frame → VLM o whisper audio |
| `.sqlite`, `.db` | ❌ | `sqlite3` CLI, `pandas.read_sql` | — | — | `sqlite3 .dump` o query SQL |
| `.drawio`, `.xml` (diagrammi) | ⚠️ (XML grezzo) | `drawio_list_pages` + `drawio_get_page` (MCP[^mcp]) | — | render → VLM | MCP draw.io (`drawio-skill`) |

---

<a name="tabella-strumenti"></a>

## 10. Tabella riassuntiva per strumento

| Strumento | Tipo | Installazione tipica | Quando usarlo | Documentazione in questo repo |
|---|---|---|---|---|
| `Read` nativo | Tool del coding agent | incluso | Testo + immagini + PDF con testo | questa guida |
| `pandoc` | CLI Haskell | `winget install pandoc` / `choco install pandoc` | Conversione universale tra formati testuali | — |
| `libreoffice --headless` | CLI | LibreOffice + `soffice` | Conversione di Office legacy / ODF | — |
| `pdfplumber` | Libreria Python | `pip install pdfplumber` | Estrazione testo + tabelle da PDF digitale | — |
| `PyMuPDF` (`fitz`) | Libreria Python | `pip install pymupdf` | Estrazione veloce + rendering pagine | — |
| `python-docx` / `openpyxl` / `python-pptx` | Libreria Python | `pip install python-docx openpyxl python-pptx` | Accesso programmatico a Office | — |
| `Tesseract` | CLI / libreria | `winget install tesseract-ocr` + tessdata | OCR base, molte lingue | — |
| `PaddleOCR` | Libreria Python | vedi [`ocr-tools/paddle-ocr/README.md`](../ocr-tools/paddle-ocr/README.md) | OCR veloce (GPU), layout, tabelle | [`ocr-tools/paddle-ocr/`](../ocr-tools/paddle-ocr/) |
| `glm-ocr` (Ollama) | Modello locale | `ollama pull glm-ocr` | OCR specializzato su stampa, ~10 s/pagina | [`ocr-tools/glm-ocr/`](../ocr-tools/glm-ocr/) |
| `markitdown` | CLI Python (pipx) | `pipx install "markitdown[all]"` | Conversione universale → Markdown | [`markitdown/guida-markitdown.md`](../markitdown/guida-markitdown.md) |
| `markitdown-ocr` (wrapper) | CLI Python (pipx + script) | vedi guida markitdown | markitdown + OCR via Ollama | [`markitdown/scripts/markitdown-ocr.py`](../markitdown/scripts/markitdown-ocr.py) |
| `MinerU` | Docker / Python | vedi repo MinerU | Pipeline industriale con VLM | [`markitdown/confronto-minerU/`](../markitdown/confronto-minerU/) |
| `docling` | Libreria Python | vedi `book-to-skill` | Layout‑aware, chunking RAG | [`book-to-skill/guida-book-to-skill.md`](../book-to-skill/guida-book-to-skill.md) |
| `unstructured` | Libreria Python | `pip install "unstructured[all-docs]"` | RAG pipeline, 20+ formati | — |
| `whisper` | Libreria Python / CLI | `pip install openai-whisper` | Trascrizione audio → testo | — |
| `ffmpeg` | CLI | `winget install ffmpeg` | Estrazione frame da video | — |
| `drawio-skill` (MCP) | MCP server | vedi [`ai-diagrams/drawio/`](../ai-diagrams/drawio/) | Lettura diagrammi `.drawio` | [`ai-diagrams/drawio/README.md`](../ai-diagrams/drawio/README.md) |

---

<a name="albero-decisione"></a>

## 11. Albero di decisione per l'agente

Quando l'agente riceve in input un file con un'estensione non testuale, questo è l'albero decisionale raccomandato:

```
                ┌── il file è testo puro? ────────────── SI ──→ Read nativo
                │                                     (.txt, .md, .py, .json, .yaml, .csv, .xml, .html, log…)
                │
                │── è un'immagine raster? ───────────── SI ──→ Read nativo (se modello vision)
                │                                     (.png, .jpg, .webp)   OCR se modello solo-testo
                │
   FILE INPUT ──┤── è un PDF?
                │     │
                │     ├── ha text layer embedded? ───── SI ──→ markitdown base  (markitdown file.pdf)
                │     ├── è una scansione di stampa? ── SI ──→ markitdown-ocr --model glm-ocr --ocr-only
                │     ├── è un manoscritto? ─────────── SI ──→ markitdown-ocr --model qwen3.6:35b --ocr-only
                │     └── ha figure/tabelle complesse?  SI ──→ MinerU  o  docling
                │
                ├── è Office (.docx/.xlsx/.pptx)? ───── SI ──→ markitdown base
                │     └── ha immagini con testo? ────── SI ──→ markitdown-ocr
                │
                ├── è .odt/.ods/.odp o Office legacy? ─ SI ──→ libreoffice --headless → markitdown
                │
                ├── è .epub? ────────────────────────── SI ──→ pandoc  o  docling (book-to-skill)
                │
                ├── è audio/video? ──────────────────── SI ──→ whisper (audio) / ffmpeg+VLM (video)
                │
                ├── è .drawio / .xml di diagramma? ──── SI ──→ drawio_list_pages + drawio_get_page (MCP)
                │
                ├── è .sqlite / database? ───────────── SI ──→ sqlite3 CLI  o  pandas.read_sql
                │
                └── è un archivio (.zip/.7z/.gz)? ───── SI ──→ spacchetta (unzip) → ricomincia da capo
```

### Regole pratiche

1. **Partire sempre dal tool più semplice che può funzionare.** Il `Read` nativo è gratuito e istantaneo; `markitdown` base è quasi istantaneo; solo se non basta si attiva l'OCR o il VLM (che costano secondi o minuti per pagina).
2. **Distinguere PDF digitale da PDF scansionato.** Provare prima `markitdown` base: se restituisce < 100 byte su un PDF da MB, è quasi certamente una scansione → passare a `markitdown-ocr`.
3. **Su manoscritti, dichiarare sempre il limite.** L'OCR su manoscritti è utile ma **non perfetto**: errori di grafia, parole inventate dove l'inchiostro è incerto. Per uso critico rileggere l'originale a fronte.
4. **Privilegiare il locale quando possibile.** Su questo setup, OCR via `glm-ocr`/`qwen3.6:35b` su Ollama costa 0 € e non invia dati a cloud. Usare cloud (GPT‑5.6, Gemini 3, Azure DI) solo per qualità massima o volumi sostenibili solo con infrastruttura industriale.
5. **Pensare all'output downstream.** Se l'obiettivo è alimentare un RAG, preferire pipeline **layout‑aware** (docling, unstructured) che producono chunk coerenti. Se l'obiettivo è leggere un singolo documento nella sessione, basta `markitdown` + Read.

---

<a name="cross-reference"></a>

## 12. Cross-reference ai tool del repo

Questo documento è la cornice teorica. Le guide operative sono nelle altre cartelle:

| Topic | Documento |
|---|---|
| markitdown + plugin OCR + Ollama | [`markitdown/guida-markitdown.md`](../markitdown/guida-markitdown.md) |
| Wrapper OCR batch | [`markitdown/scripts/markitdown-ocr.py`](../markitdown/scripts/markitdown-ocr.py) |
| Benchmark markitdown vs MinerU | [`markitdown/confronto-minerU/CONFRONTO-MINERU-vs-MARKITDOWN.md`](../markitdown/confronto-minerU/CONFRONTO-MINERU-vs-MARKITDOWN.md) |
| PaddleOCR (PP‑OCRv6, PP‑StructureV3) | [`ocr-tools/paddle-ocr/README.md`](../ocr-tools/paddle-ocr/README.md) |
| Benchmark PaddleOCR vs MinerU | [`ocr-tools/paddle-ocr/confronto-minerU/CONFRONTO-MINERU-vs-PADDLEOCR.md`](../ocr-tools/paddle-ocr/confronto-minerU/CONFRONTO-MINERU-vs-PADDLEOCR.md) |
| GLM‑OCR (modello OCR specializzato) | [`ocr-tools/glm-ocr/`](../ocr-tools/glm-ocr/) |
| book-to-skill (docling per PDF/EPUB → skill) | [`book-to-skill/guida-book-to-skill.md`](../book-to-skill/guida-book-to-skill.md) |
| draw.io (lettura `.drawio` via MCP) | [`ai-diagrams/drawio/README.md`](../ai-diagrams/drawio/README.md) |

---

<a name="limiti"></a>

## 13. Limiti noti e trasparenza metodologica

- **Tool nativi descritti**: il `Read` tool qui descritto è quello di **Claude Code / OpenCode**. Altri coding agent (Cursor, Aider, Cline, Continue) hanno tool simili ma con dettagli diversi (es. gestione PDF, immagini supportate). Verificare la documentazione del proprio runtime.
- **Tool testati direttamente in questo repo**: `markitdown`, `markitdown-ocr` (con `glm-ocr`, `qwen3.5:9b`, `qwen3.6:35b`), `PaddleOCR` (PP‑OCRv6 + PP‑StructureV3), `MinerU` (nel confronto), `docling` (via book-to-skill). Tutti gli altri (`pandoc`, `Tesseract`, `python-docx`, `unstructured`, `LlamaParse`, Azure/Textract/Document AI) sono **conoscenza generale** non verificati direttamente in questo laboratorio.
- **Prestazioni**: tutti i tempi citati (`glm-ocr` ~10 s/pagina, `qwen3.6:35b` ~55 s/pagina, ecc.) sono misurati sull'hardware di riferimento del repo (AMD Ryzen 7 8845HS, 62 GB RAM, NVIDIA RTX 4060 Laptop 8 GB VRAM, Ollama 0.32.4 con split CPU/GPU). Su altro hardware i tempi cambiano ma le **proporzioni** reggono.
- **Qualità dell'OCR su manoscritti**: come esplicitato in [`markitdown/guida-markitdown.md`](../markitdown/guida-markitdown.md) §6.10, la trascrizione è buona ma **non perfetta**. Per uso critico (legale, medico, accademico formale) rileggere sempre l'originale a fronte.
- **Non determinismo**: sia i VLM che alcuni OCR engine producono output leggermente diversi tra esecuzioni. Per output stabili, fissare il seed dove possibile e/o fare mediana di più run.
- **Evoluzione del panorama**: i modelli vision migliorano rapidamente. Le indicazioni qui (es. "glm-ocr vince su stampa") sono aggiornate ad agosto 2026 ma potrebbero cambiare con nuove release.

---

<a name="glossario"></a>

## 14. Glossario

| Termine | Definizione |
|---|---|
| **LLM** | Large Language Model — modello che consuma token di testo e ne genera altri |
| **VLM** | Vision Language Model — LLM multimodale che consuma anche immagini |
| **Token** | Unità simbolica (sotto‑parola) prodotta dal tokenizer, consumata dall'LLM |
| **Multimodale** | Modello che accetta input di natura diversa (testo + immagine + audio) |
| **OCR** | Optical Character Recognition — riconoscimento di testo da immagine raster |
| **Text layer** | Livello di testo embedded in un PDF (selezionabile); può essere assente nelle scansioni |
| **Parser** | Programma che legge un formato strutturato estraendone il contenuto |
| **Pipeline ibrida** | Tool che combina parser + OCR + VLM scegliendo il metodo migliore per elemento |
| **Layout‑aware** | Strumento che ricostruisce la struttura logica del documento (titoli, colonne, tabelle) |
| **Chunking** | Suddivisione di un documento in pezzi coerenti per alimentare un sistema RAG |
| **DPI** | Dots Per Inch — risoluzione di stampa/rendering; OCR vuole ≥ 200 DPI per qualità accettabile |
| **Cold start** | Tempo di caricamento di un modello in RAM/VRAM prima della prima inferenza |
| **OOXML** | Office Open XML — standard ECMA‑376 per i file Office (ZIP + XML) |
| **ODF** | Open Document Format — standard ISO per i file LibreOffice (.odt/.ods/.odp) |

---

<a name="riferimenti"></a>

## 15. Riferimenti

### Tool citati (open source, salvo dove diversamente indicato)

- [markitdown (Microsoft)](https://github.com/microsoft/markitdown) · [markitdown-ocr (PyPI)](https://pypi.org/project/markitdown-ocr/) · guida locale: [`markitdown/guida-markitdown.md`](../markitdown/guida-markitdown.md)
- [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) · guida locale: [`ocr-tools/paddle-ocr/README.md`](../ocr-tools/paddle-ocr/README.md)
- [MinerU](https://github.com/opendatalab/MinerU) · confronto locale: [`markitdown/confronto-minerU/`](../markitdown/confronto-minerU/)
- [docling (IBM)](https://github.com/DS4SD/docling) · uso locale: [`book-to-skill/guida-book-to-skill.md`](../book-to-skill/guida-book-to-skill.md)
- [unstructured](https://github.com/Unstructured-IO/unstructured)
- [pandoc](https://pandoc.org/)
- [pdfplumber](https://github.com/jsvine/pdfplumber) · [PyMuPDF](https://pymupdf.readthedocs.io/) · [pdfminer.six](https://github.com/pdfminer/pdfminer.six)
- [python-docx](https://python-docx.readthedocs.io/) · [python-pptx](https://python-pptx.readthedocs.io/) · [openpyxl](https://openpyxl.readthedocs.io/)
- [mammoth](https://github.com/mwilliamson/python-mammoth)
- [Tesseract](https://github.com/tesseract-ocr/tesseract) · [EasyOCR](https://github.com/JaidedAI/EasyOCR) · [Surya](https://github.com/VikParuchuri/surya) · [DocTR](https://github.com/mindee/doctr)
- [Ollama](https://ollama.com/) · libreria modelli: [ollama.com/library](https://ollama.com/library)
- [whisper (OpenAI)](https://github.com/openai/whisper) · [ffmpeg](https://ffmpeg.org/)
- [drawio-mcp (jgraph)](https://github.com/jgraph/drawio-mcp) · guida locale: [`ai-diagrams/drawio/`](../ai-diagrams/drawio/)

### Standard di formato

- [ECMA‑376 (Office Open XML)](https://ecma-international.org/publications-and-standards/standards/ecma-376/)
- [ISO 26300 (Open Document Format)](https://www.iso.org/standard/66363.html)
- [PDF Reference (Adobe)](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdflsdk/)

### Modelli vision citati

- [GPT‑5.6](https://platform.openai.com/docs/models) · [Gemini](https://ai.google.dev/gemini-api) · [Claude (Anthropic)](https://www.anthropic.com/claude)
- [GLM‑5.1 (Z.ai)](https://z.ai/) · [Qwen 3.5/3.6](https://github.com/QwenLM/Qwen-VL) · [Llama 4](https://llama.com/)

---

<a name="note-termini"></a>

## Note ai termini tecnici

Le note che seguono spiegano, in forma discorsiva e per chi non ha familiarità con l'architettura di LLM e agenti AI, gli acronimi e i termini tecnici usati nel testo. Sono richiamate nel corpo del documento tramite marker numerati e integrano il glossario (sez. 14) con spiegazioni più estese.

[^llm]: Large Language Model: modello di intelligenza artificiale addestrato su enormi quantità di testo per prevedere il token successivo. GPT, Claude, Gemini, Llama, GLM e DeepSeek sono tutti LLM.

[^token]: Unità simbolica (sotto‑parola) prodotta dal tokenizer e consumata dall'LLM come fosse una "parola" del suo vocabolario interno. È l'atomo di tutto ciò che il modello elabora.

[^utf8]: UTF‑8 è la codifica universale del testo: ogni lettera, accento o simbolo viene trasformato in una sequenza standardizzata di byte, leggibile su qualsiasi sistema.

[^tokenizer]: Programma che spezza il testo in *token*. Le frasi non arrivano al modello come parole intere, ma come sequenze di questi frammenti.

[^container]: Formato "contenitore": un file che al suo interno raccoglie più oggetti (testo, immagini, stili, metadati) secondo una struttura definita. I formati Office ed EPUB sono contenitori ZIP.

[^multimodale]: Modello che accetta input di natura diversa — testo, immagini, audio, video — invece di limitarsi al solo testo.

[^ooxml]: Office Open XML: lo standard (ECMA‑376) che descrive i file `.docx`, `.xlsx`, `.pptx`. Sono archivi ZIP contenenti più file XML con il contenuto, gli stili, le immagini e le relazioni tra gli elementi.

[^run]: In OOXML, un *run* (`<w:r>`) è una sequenza di caratteri con la stessa formattazione all'interno di un paragrafo. Una singola parola può essere spezzata in più run se ha formattazioni diverse (es. grassetto parziale), e questo complica l'estrazione del testo.

[^parser]: Programma che legge un formato strutturato (XML, PDF, OOXML, HTML) ed estrae il suo contenuto in forma utilizzabile, seguendo le regole sintattiche del formato.

[^vlm]: Vision Language Model: LLM multimodale addestrato a "vedere" immagini oltre che a leggere testo. GPT‑5.6, Gemini 3, Claude 5 vision, Qwen 3.5/3.6 e Llama 4 sono VLM.

[^ocr]: Optical Character Recognition: riconoscimento ottico dei caratteri. Insieme di tecniche (classiche o basate su AI) per estrarre testo da immagini o scansioni.

[^runtime]: L'ambiente software che fa da tramite tra l'utente, il filesystem e il modello. Claude Code, OpenCode, Cursor sono runtime diversi che espongono tool simili (`Read`, `Write`) con dettagli propri.

[^textlayer]: Livello di testo "selezionabile" incorporato in un PDF digitale (es. esportato da Word). Nei PDF scansionati è assente: la pagina è solo un'immagine e serve l'OCR.

[^bbox]: Bounding box: rettangolo minimo che delimita una regione di interesse in un'immagine o in una pagina (una parola, una riga, una figura). Si esprime con coordinate (x, y, larghezza, altezza).

[^cli]: Command‑Line Interface: programma che si usa da terminale testuale, digitando comandi, senza interfaccia grafica.

[^oss]: Open Source Software: software distribuito con licenza che ne rende pubblico il codice sorgente, permettendo uso, studio e modifica.

[^gpu]: Graphics Processing Unit: processore originariamente progettato per la grafica, oggi usato per accelerare i calcoli delle reti neurali. Molto più veloce della CPU per l'inferenza dei modelli.

[^layoutaware]: Letteralmente "sensibile al layout": strumento che ricostruisce la struttura logica del documento (titoli, colonne, paragrafi, tabelle, figure) invece di estrarne solo il testo in ordine di lettura.

[^mathml]: Mathematical Markup Language: formato XML per rappresentare formule matematiche, usato in HTML, EPUB e OOXML.

[^latex]: LaTeX (si pronuncia "latek"): sistema di composizione tipografica molto diffuso in ambito scientifico, è lo standard de facto per scrivere paper e tesi con formule matematiche.

[^api]: Application Programming Interface: insieme di definizioni che permette a un programma di chiamare un altro (es. la propria applicazione che chiama il server di OpenAI per ottenere una risposta dal modello).

[^cjk]: CJK è la sigla che indica collettivamente le lingue cinese, giapponese e coreana, che condividono sistemi di scrittura con migliaia di caratteri e pongono sfide specifiche a modelli e OCR.

[^openweights]: "Open weights" indica un modello i cui parametri (i "pesi" della rete) sono pubblicati liberamente e spesso scaricabili per uso locale. Diverso da "open source" in senso stretto, perché il codice di addestramento e i dati possono non essere pubblicati.

[^vllm]: vLLM è un server di inferenza ottimizzato per LLM e VLM: gestisce la memoria della GPU in modo efficiente e serve più richieste contemporaneamente, riducendo fortemente tempi e costi.

[^chunking]: Suddivisione di un documento lungo in pezzi (chunk) coerenti e di dimensione adatta a un LLM. È il passo preliminare per alimentare un sistema RAG.

[^rag]: Retrieval‑Augmented Generation: tecnica in cui, prima di rispondere, si recuperano da un archivio i pezzi di documento più pertinenti alla domanda e li si inseriscono nel prompt del modello. Permette all'LLM di "consultare" una knowledge base.

[^contbatch]: Continuous batching: tecnica con cui un server di inferenza raggruppa dinamicamente richieste diverse che arrivano nel tempo, ottimizzando l'uso della GPU e riducendo le attese.

[^coldstart]: Tempo di caricamento di un modello (o di un processo come LibreOffice) in memoria prima che sia pronto a rispondere alla prima richiesta. Può andare da pochi secondi a qualche minuto.

[^mcp]: Model Context Protocol: standard aperto che permette a un agente AI di invocare strumenti esterni (server MCP) come se fossero funzioni del proprio runtime. Permette di estendere le capacità di un agente senza modificare il modello.

---

*Documento generato il 5 agosto 2026 come cornice teorica per la cartella `ai-io/`.
*Le guide operative sui singoli tool (markitdown, PaddleOCR, glm-ocr, MinerU, docling)
*vivono nelle rispettive cartelle e sono citate nei cross‑reference (sez. 12).*
