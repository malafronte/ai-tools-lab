# Come scrivono i documenti gli agenti AI — Markdown, Office, PDF ed e-book

> **Documento orizzontale** (compagno di [`come-leggono-i-documenti-gli-agenti.md`](./come-leggono-i-documenti-gli-agenti.md))
> sul problema duale dell'**output**: come fa un LLM, che produce solo token
> di testo, a generare un `.docx`, un `.xlsx`, un `.pdf` o un `.epub`? Cosa
> può scrivere direttamente il tool `Write` di un coding agent, e quali
> strategie (librerie native, conversione da Markdown, template, engine
> Office) si usano per produrre formati binari e strutturati. L'ambito è
> **documenti per esseri umani** (testo, Markdown, Office, PDF, e-book,
> slide); i formati **software** (`.py`, `.js`, `.json` sorgente, `.yaml`
> di config, ecc.) sono esclusi, perché su quelli il tool nativo basta e
> avanza e non c'è nulla da spiegare.

Piattaforma di riferimento: **Windows 11** · Stack: **Claude Code / OpenCode** · Provider: **Opencode Go (DeepSeek) + Zai (GLM)** · Conversione universale: **pandoc + LibreOffice headless** · Generazione Office: **python-docx / openpyxl / python-pptx** + skill `officecli`

<a name="indice"></a>

1. [Il problema duale dell'output](#il-problema)
2. [Cosa significa "scrivere" per un LLM](#cosa-significa-scrivere)
3. [Cosa fa il tool nativo `Write`](#tool-nativo-write)
4. [Tassonomia: come si generano i formati non testuali](#tassonomia)
5. [Strategia 1 — Scrittura diretta (testo/Markdown)](#scrittura-diretta)
6. [Strategia 2 — Librerie native (Office, PDF, EPUB)](#librerie-native)
7. [Strategia 3 — Conversione da Markdown (pandoc)](#conversione-markdown)
8. [Strategia 4 — Template + fill (officecli, docxtpl)](#template-fill)
9. [Strategia 5 — Office engine (LibreOffice headless)](#office-engine)
10. [Casi speciali: slide, PDF, HTML](#casi-speciali)
11. [Tabella riassuntiva per formato](#tabella-formati)
12. [Tabella riassuntiva per strumento](#tabella-strumenti)
13. [Albero di decisione per l'agente](#albero-decisione)
14. [Cross-reference ai tool del repo](#cross-reference)
15. [Limiti noti e trasparenza metodologica](#limiti)
16. [Glossario](#glossario)
17. [Riferimenti](#riferimenti)

---

<a name="il-problema"></a>

## 1. Il problema duale dell'output

Se la **lettura** di un documento richiede un ponte tra il file su disco e la sequenza di token[^token] che l'LLM[^llm] consuma (vedi [`come-leggono-i-documenti-gli-agenti.md`](./come-leggono-i-documenti-gli-agenti.md)), la **scrittura** richiede il ponte inverso: trasformare la sequenza di token generati dal modello in byte organizzati secondo le regole di un formato.

Per i file di **testo puro** il ponte inverso è banale: si concatenano i token e si scrivono su disco come UTF‑8. Per i formati **binari** o **container**[^container] (DOCX, XLSX, PPTX, PDF, EPUB, ODT) l'LLM non può emettere direttamente i byte — non sa niente di ZIP+XML, di struttura OOXML[^ooxml], di PDF object streams. Serve uno **strumento generatore** che prenda il testo prodotto dal modello e lo impacchetti nel formato corretto.

> **L'idea chiave, spesso fraintesa.** Dire "l'agente scrive un `.docx`" è
> una scorciatoia. Tecnicamente l'agente o **(a)** scrive il contenuto in
> Markdown/HTML e poi un converter lo impacchetta in `.docx`, oppure
> **(b)** usa una libreria che costruisce il file `.docx` pezzo per pezzo
> da chiamate programmatiche. Il modello non "vede" mai i byte del file
> binario finale; vede solo il sorgente testuale che lo descrive.

### Tre famiglie di soluzioni

Il ponte di output si realizza in tre modi principali, con ibridi:

1. **Scrittura diretta** — il tool `Write` emette testo puro (Markdown, HTML, CSV, LaTeX…); per i formati che sono già testo, il file è finito.
2. **Conversione** — il modello produce un formato testuale intermedio (di solito Markdown o HTML) e una CLI[^cli] esterna (`pandoc`, `libreoffice`, `wkhtmltopdf`) lo converte nel formato binario finale.
3. **Generazione programmatica** — una libreria (`python-docx`, `openpyxl`, `python-pptx`, `reportlab`) costruisce il file binario tramite chiamate API[^api] a partire da dati strutturati (spesso JSON) prodotti dal modello.

La scelta dipende dal formato target, dal grado di controllo che serve (styling, tabelle, formule, layout) e dalla complessità accettabile.

---

<a name="cosa-significa-scrivere"></a>

## 2. Cosa significa "scrivere" per un LLM

Un LLM produce in output una **sequenza di token di testo**. Tutto ciò che esce da un modello — codice, prosa, JSON, Markdown, prompt strutturati — è testo. Non esistono output "binari" nativi: il modello non può emettere direttamente i byte di un PDF o di un PNG.

La catena di produzione di un file è quindi sempre:

```
┌──────────┐   token    ┌──────────────┐  testo   ┌──────────────┐  byte   ┌──────────────┐
│   LLM    │ ─────────► │  tool Write  │ ───────► │   converter  │ ───────► │  file finale │
│ (modello)│            │ (testo puro) │          │ o libreria   │          │ (.docx/.pdf) │
└──────────┘            └──────────────┘          └──────────────┘          └──────────────┘
                              ▲                                                 
                              │ in alcuni casi questo passaggio si salta:      
                              │ il modello può emettere direttamente         
                              │ il contenuto finale se il formato è testo    
```

Due conseguenze operative:

1. **Per i formati di testo** (`.md`, `.txt`, `.rst`, `.adoc`, `.csv`, `.html`, `.tex`) basta il tool `Write` — niente converter.
2. **Per i formati binari** (`.docx`, `.xlsx`, `.pptx`, `.pdf`, `.epub`, `.odt`) serve sempre un generatore esterno. Il modello produce il **contenuto semantico** (testo, struttura, dati) in una forma testuale, e un tool lo impacchetta.

Esistono eccezioni molto specifiche in cui un agente può emettere "pseudobinari" inline (es. base64 dentro uno script Python che poi decodifica e scrive), ma è un pattern fragile e sconsigliato: meglio appoggiarsi sempre a un generatore esplicito.

---

<a name="tool-nativo-write"></a>

## 3. Cosa fa il tool nativo `Write`

Il tool `Write` (o `write_file`, `edit_file`) di Claude Code / OpenCode sa fare una cosa sola: **scrivere una stringa di testo su un percorso**. La stringa viene scritta byte per byte così com'è, in UTF‑8[^utf8] (con la normale gestione dei line ending della piattaforma).

### ✅ Cosa il `Write` produce direttamente (file finito)

| Famiglia | Esempi di estensioni | Note |
|---|---|---|
| **Testo puro** | `.txt`, `.log`, `.csv`, `.tsv` | Diretto |
| **Markdown** | `.md`, `.markdown` | Diretto, è la forma nativa degli LLM |
| **Markdown leggermente esteso** | `.mdx`[^mdx], `.qmd` (Quarto) | Diretto |
| **Markup web** | `.html`, `.htm`, `.css`, `.svg` (come XML) | Diretto |
| **XML / dati strutturati** | `.xml`, `.rss`, `.atom` | Diretto |
| **Markup alternativi** | `.rst` (reStructuredText), `.adoc` (AsciiDoc), `.org` (OrgMode), `.tex` (LaTeX) | Diretti: sono tutti testo |
| **Sorgenti slide Markdown** | `.md` per Marp/Slidev/reveal.js, `.ipynb` come JSON | Diretti |

### ❌ Cosa il `Write` NON produce direttamente

Il `Write` **può** creare un file `.docx` o `.pdf` con il nome giusto, ma il contenuto sarebbe testo puro (non valido per quel formato): aprendolo, Word/PDF reader darebbero errore. Per produrre file validi servono le strategie delle sezioni seguenti.

| Formato | Perché non basta `Write` |
|---|---|
| `.docx`, `.xlsx`, `.pptx`, `.odt`, `.ods`, `.odp` | OOXML/ODF = ZIP+XML multi‑file; serve un builder |
| `.pdf` | Formato binario con object stream, font embedded, struttura catalog |
| `.epub` | ZIP di XHTML + manifest + OPF |
| `.rtf` | Testo ma con sintassi di escape complessa (possibile in linea di massima, ma fragile) |

### Un dettaglio Windows: i line ending

Su Windows il `Write` può introdurre CRLF (a seconda del runtime[^runtime] e delle impostazioni di git), mentre su Unix LF. Per i formati di testo puro e Markdown è irrilevante; per formati sensibili (`.sh`, `.tex` compilati da tool Unix‑like) può creare problemi. Pandoc e LibreOffice normalizzano automaticamente. In questo repo si presenta spesso il warning `LF will be replaced by CRLF` — è benigno per i documenti.

---

<a name="tassonomia"></a>

## 4. Tassonomia: come si generano i formati non testuali

```
┌──────────────────────────────────────────────────────────────────────┐
│            OUTPUT DELL'LLM (sempre token di testo)                   │
└───────────────────────────────┬──────────────────────────────────────┘
                                │
        ┌───────────────────────┼───────────────────────────┐
        ▼                       ▼                           ▼
 ┌──────────────┐     ┌──────────────────┐        ┌──────────────────┐
 │  SCRITTURA   │     │  CONVERSIONE     │        │  GENERAZIONE     │
 │  DIRETTA     │     │  da Markdown/HTML│        │  PROGRAMMATICA   │
 │  (Write)     │     │  (pandoc, LO,    │        │  (python-docx,   │
 │  → testo/MD  │     │   wkhtmltopdf,   │        │   openpyxl,      │
│              │     │   weasyprint)    │        │   python-pptx,   │
 │              │     │  → Office/PDF/   │        │   reportlab,     │
 │              │     │    EPUB          │        │   docxtpl)       │
 └──────────────┘     └──────────────────┘        └────────┬─────────┘
                                                          │
                                                          ▼
                                              ┌──────────────────────┐
                                              │  TEMPLATE + FILL     │
                                              │  (officecli,         │
                                              │   docxtpl, jinja-    │
                                              │   template su ODT)   │
                                              └──────────────────────┘
```

| # | Strategia | Idea | Quando basta | Limiti |
|---|---|---|---|---|
| 1 | **Scrittura diretta** | `Write` di testo puro | Sempre per testo/Markdown/HTML/CSV/LaTeX | Non produce binari |
| 2 | **Librerie native** | Builder programmatico del file binario | Quando serve controllo fine (formule Excel, layout PPTX, PDF pixel‑perfect) | Più codice da scrivere; serve il tool giusto |
| 3 | **Conversione da Markdown** | Markdown → DOCX/PDF/EPUB via CLI | Quando basta la semantica (titoli, liste, tabelle MD) | Styling base, poco controllo sul template |
| 4 | **Template + fill** | Template pre‑compilato con placeholder | Quando serve look professionale coerente (lettere, fatture, report aziendali) | Richiede template creato a priori |
| 5 | **Office engine** | LibreOffice headless converte formati | Fallback universale Office, batch | Avvio lento (cold start[^coldstart]), fedeltà non perfetta |

Le sezioni seguenti entrano nel dettaglio.

---

<a name="scrittura-diretta"></a>

## 5. Strategia 1 — Scrittura diretta (testo/Markdown)

### 5.1 Markdown — il formato naturale degli LLM

Il Markdown è **la lingua franca dell'output degli LLM**: i modelli sono addestrati su enormi corpora in Markdown (README, documentazione, README di GitHub), quindi lo producono in modo fluido, corretto e ben strutturato. Per documenti che vivono nel mondo "sviluppatore" (README, guide, note, knowledge base, documentazione tecnica) è quasi sempre la scelta migliore.

| Variante | Estensione | Note |
|---|---|---|
| Markdown standard (CommonMark) | `.md` | Universale |
| GitHub Flavored Markdown (GFM) | `.md` | Tabelle, task list, fenced code con language |
| MDX | `.mdx` | Markdown + JSX (React) |
| Quarto Markdown | `.qmd` | Markdown + chunk eseguibili (R/Python/Julia) |

### 5.2 Altri formati di markup testuale

| Formato | Estensione | Ecosistema | Quando usarlo |
|---|---|---|---|
| **reStructuredText** | `.rst` | Python (Sphinx, docstring) | Documentazione Python |
| **AsciiDoc** | `.adoc`, `.asciidoc` | Asciidoctor, manuali tecnici | Manuali, libri tecnici |
| **OrgMode** | `.org` | Emacs | Appunti, PKM in Emacs |
| **LaTeX** | `.tex` | Editoria scientifica | Paper, tesi, formule |
| **Plain text** | `.txt` | Universale | Quando non serve struttura |
| **Wiki markup** | Creole, MediaWiki | Wiki | Wiki aziendali |

### 5.3 HTML, CSS, SVG

HTML è testo: il `Write` lo produce direttamente. CSS e SVG (come XML) anche. Per i documenti "web" (`report.html`, `dashboard.html`) basta scrivere il sorgente. Per trasformarli in PDF serve la strategia di conversione (sez. 7 e 9).

### 5.4 Dati tabulari: CSV, TSV

Anche questi sono testo puro: l'LLM può emettere direttamente righe separate da virgola/tab. Per output che poi finiscono in Excel sono una via rapidissima — Excel apre il `.csv` nativamente.

> **Pattern utile**: per un report tabulare "leggero", spesso conviene far
> emettere all'LLM un CSV e poi convertirlo in `.xlsx` con `pandas` o
> `openpyxl` (sez. 6), invece di costruire il `.xlsx` cella per cella.

---

<a name="librerie-native"></a>

## 6. Strategia 2 — Librerie native (Office, PDF, EPUB)

Quando serve un file binario con controllo fine (formule, stili, immagini embedded, layout), si usa una **libreria** che costruisce il file pezzo per pezzo. L'LLM produce dati strutturati (spesso JSON) e uno script Python invoca la libreria.

### 6.1 Office — librerie Python canoniche

| Formato | Libreria | Idea | Punti di forza |
|---|---|---|---|
| `.docx` | `python-docx` | Costruisce paragrafi, run, tabelle, stili, sezioni | API pulita, stili riutilizzabili |
| `.xlsx` | `openpyxl` | Celle, formule, stili, grafici, named ranges | Supporta formule, conditional formatting |
| `.xlsx` (alternativa) | `xlsxwriter` | Più focalizzato su scrittura | Ottimi grafici, format condizionali |
| `.pptx` | `python-pptx` | Slide, placeholder, shape, immagini, grafici | Layout diapositive, master |
| `.odt`/`.ods`/`.odp` | `odfpy` | OpenDocument Format | Per documenti LibreOffice nativi |

Pattern tipico (l'LLM scrive lo script, poi lo esegue):

```python
from docx import Document
from docx.shared import Pt, Cm

doc = Document()
doc.add_heading("Report mensile", level=1)
doc.add_paragraph("Testo del paragrafo...")
doc.add_table(rows=3, cols=2)  # ecc.
doc.save("report.docx")
```

### 6.2 PDF — generatori

| Libreria/CLI | Approccio | Punti di forza | Limiti |
|---|---|---|---|
| `reportlab` (Python) | Costruzione programmatica (canvas, platypus) | Massimo controllo, PDF pixel‑perfect[^pixelperfect] | Verboso, curva di apprendimento |
| `fpdf2` (Python) | Più semplice di reportlab | Facile da usare | Meno funzioni |
| `weasyprint` (Python) | HTML/CSS → PDF | Usa CSS standard, ottima qualità | Lento su documenti grossi |
| `wkhtmltopdf` (CLI) | HTML → PDF (WebKit) | Veloce, collaudato | Deprecato, rendering non sempre moderno |
| `puppeteer` / `playwright` | HTML → PDF (Chromium headless)[^headless] | Rendering Chrome, fedeltà web | Pesante (Node + browser) |
| `pdflatex` / `xelatex` (CLI) | LaTeX[^latex] → PDF | Qualità editoriale, formule | Richiede installazione TeX (~5 GB) |
| `pandoc` (+ LaTeX) | Markdown → PDF | Pipeline unificata (vedi sez. 7) | Richiede comunque LaTeX |
| `chromium --headless --print-to-pdf` | HTML → PDF | Engine Chrome | Come puppeteer, più diretto |

### 6.3 EPUB

| Strumento | Approccio |
|---|---|
| `pandoc` | Markdown/HTML → EPUB diretto (sez. 7) |
| `ebook-convert` (Calibre) | Qualunque formato → EPUB, mobi, ecc. |
| `ebooklib` (Python) | Costruzione programmatica |

### 6.4 Pattern operativo raccomandato

Per evitare che l'LLM emetta "pseudobinari" o tenti di indovinare la struttura interna di un OOXML:

1. **L'LLM produce dati strutturati** (JSON con il contenuto).
2. **Lo script (scritto sempre dall'LLM, ma eseguito come codice) chiama la libreria** e produce il file binario.
3. **Verifica**: aprire il file o ispezionarlo con la skill `officecli` per validare.

Questo separa la responsabilità del modello (generare contenuto e struttura semantica) da quella della libreria (impacchettare byte correttamente).

---

<a name="conversione-markdown"></a>

## 7. Strategia 3 — Conversione da Markdown (pandoc)

Per la maggior parte dei casi d'uso "documentali", la via più produttiva è: **LLM → Markdown → formato finale via `pandoc`**. Pandoc converte tra decine di formati e ha un'ottima qualità di default.

### 7.1 Comandi tipici

```powershell
# Markdown → DOCX
pandoc report.md -o report.docx

# Markdown → DOCX con template di stile
pandoc report.md --reference-doc template.docx -o report.docx

# Markdown → PDF (richiede LaTeX: MiKTeX/TeX Live)
pandoc report.md -o report.pdf

# Markdown → PDF via weasyprint (HTML intermedio, CSS)
pandoc report.md -o report.pdf --pdf-engine=weasyprint

# Markdown → EPUB
pandoc libro.md -o libro.epub --metadata title="Titolo"

# Markdown → PPTX (una slide per ogni livello H1/H2)
pandoc slides.md -o slides.pptx

# Markdown → HTML standalone
pandoc report.md -s -o report.html --css=style.css

# Markdown → reStructuredText / AsciiDoc / LaTeX / Org
pandoc doc.md -o doc.rst
pandoc doc.md -o doc.adoc
pandoc doc.md -o doc.tex
pandoc doc.md -o doc.org
```

### 7.2 Punti di forza di pandoc

- **Universale**: un'unica CLI per decine di conversioni.
- **Frontmatter YAML**[^frontmatter]: titolo, autore, data, template.
- **Reference doc**: si fornisce un `.docx`/`.pptx` di riferimento e pandoc ne eredita gli stili.
- **Citazioni bibliografiche**: integrazione con BibTeX/CSL.
- **Tabelle, liste, codice, immagini**: supporto nativo.

### 7.3 Limiti

- **Layout complesso**: colonne, posizionamento assoluto, oggetti floating — pandoc appiattisce.
- **Formule in DOCX**: passa tramite MathML[^mathml]/OMML[^omml], a volte imperfette.
- **PDF**: richiede un engine (`pdflatex`, `xelatex`, `weasyprint`, `wkhtmltopdf`, `prince`, `context`, `typst`).
- **PPTX**: ogni slide è essenziale, niente animazioni/transizioni.

> **Cross-reference.** Per generare PDF di qualità da Markdown su Windows
> senza installare LaTeX (5 GB), si può usare **weasyprint** (Python,
> HTML+CSS → PDF, ~200 MB) o **typst**[^typst] (CLI moderna, ~50 MB, sintassi
> alternativa a LaTeX, pandoc 3.x ha `--pdf-engine=typst`).

---

<a name="template-fill"></a>

## 8. Strategia 4 — Template + fill (officecli, docxtpl)

Per documenti con **look professionale coerente** (lettere aziendali, fatture, report periodici, contratti) il pattern migliore è il **template + riempimento**: si prepara un template con placeholder[^placeholder] e l'LLM produce i valori da iniettare.

### 8.1 Strumenti

| Strumento | Idea | Note |
|---|---|---|
| **`officecli`** (skill installata in questo repo) | CLI per ispezionare, creare, modificare documenti Office con controllo su stili/formattazione | È la skill raccomandata per Office in questo ambiente |
| **`docxtpl`** (Python) | Jinja2[^jinja2] templating dentro `.docx` | `{{ nome }}`, `{% for riga in righe %}` direttamente nel documento Word |
| **`xlwings`** (Python) | Automazione Excel via app Excel installata | Richiede Excel; potente ma non headless |
| **`openpyxl` + template** | Si carica un `.xlsx` esistente e si scrive nelle celle | Headless, semplice |
| **LibreOffice + macro Basic/Python** | Templating lato LO | Cross‑platform, scripting potente |

### 8.2 Pattern con `docxtpl`

Template `lettera_template.docx` (creato in Word, con placeholder Jinja2):

```text
Gentile {{ cliente.nome }},

Le comunichiamo che il suo ordine n. {{ ordine.id }} ...
{% for riga in ordine.righe %}
- {{ riga.descrizione }}: € {{ riga.prezzo }}
{% endfor %}
```

Script (l'LLM produce il dict, il runtime lo inietta):

```python
from docxtpl import DocxTemplate
doc = DocxTemplate("lettera_template.docx")
doc.render({"cliente": {"nome": "Mario Rossi"}, "ordine": {...}})
doc.save("lettera_mario.docx")
```

### 8.3 Quando usare il template

- **Documenti ripetitivi** con struttura fissa e dati variabili → template + fill.
- **Branding forte** (logo, font, colori aziendali) → template. `pandoc --reference-doc` è una forma più leggera di template.
- **Documenti una tantum** con contenuto libero → meglio Markdown + pandoc o generazione programmatica.

---

<a name="office-engine"></a>

## 9. Strategia 5 — Office engine (LibreOffice headless)

LibreOffice in modalità `--headless` converte tra formati Office usando il suo motore nativo. È il **fallback universale** quando gli altri strumenti non coprono il caso.

```powershell
# Da Markdown a DOCX (via HTML intermedio generato da pandoc)
pandoc doc.md -o doc.html
soffice --headless --convert-to docx:"MS Word 2007 XML" doc.html

# Da DOCX a ODT, e viceversa
soffice --headless --convert-to odt doc.docx
soffice --headless --convert-to docx doc.odt

# Da qualunque cosa a PDF
soffice --headless --convert-to pdf presentazione.pptx

# Conversione batch di una cartella
soffice --headless --convert-to pdf *.docx
```

### Punti di forza e limiti

| Pro | Contro |
|---|---|
| Copre **qualsiasi** conversione Office | **Cold start** di ~3–5 s per avvio del processo |
| Fedeltà alta sui formati Office (li apre come Word/Excel) | Fedeltà non perfetta su layout complessi (tipografia, kerning) |
| Cross‑platform (Win/Mac/Linux) | Dipendenza da installazione LO completa (~700 MB) |
| Batch nativo | Non sempre riproduce fedelmente macro/VBA |

> **Cross-reference.** In [`ai-diagrams/drawio/README.md`](../ai-diagrams/drawio/README.md)
> si documenta l'**export PowerPoint nativo** di draw.io desktop (via
> `draw.io --export --format pptx`), che è la via migliore per generare
> PPTX a partire da diagrammi strutturati invece che da slide Markdown.

---

<a name="casi-speciali"></a>

## 10. Casi speciali: slide, PDF, HTML

### 10.1 Presentazioni / slide

| Strumento | Input | Output | Note |
|---|---|---|---|
| **Marp** | Markdown (`.md`) con frontmatter | HTML, PDF, PPTX | Sintassi pulita, temi CSS, CLI + VS Code |
| **Slidev** | Markdown (`.md`) | Web app, PDF, PPTX | Vue‑based, animazioni, codice live |
| **reveal.js** | HTML/Markdown | Web, PDF (via print), PPTX limitato | Classico, web‑first |
| **`python-pptx`** | Dati JSON | `.pptx` nativo | Massimo controllo, più codice |
| **`pandoc`** | Markdown | `.pptx` | Una slide per heading, semplice |
| **draw.io export** | `.drawio` | `.pptx` | Per diagrammi → PPTX (vedi `ai-diagrams/drawio/`) |

### 10.2 PDF — scelta dell'engine

| Se vuoi... | Engine | Comando |
|---|---|---|
| Documento editoriale con formule | `xelatex` / `pdflatex` | `pandoc doc.md -o doc.pdf` (default LaTeX) |
| Stile web moderno, CSS | `weasyprint` | `pandoc doc.md --pdf-engine=weasyprint -o doc.pdf` |
| Velocità, semplicità | `typst` | `pandoc doc.md --pdf-engine=typst -o doc.pdf` |
| Pixel‑perfect programmatico | `reportlab` | script Python |
| Da HTML esistente | `puppeteer` / `chromium --headless` | `chromium --headless --print-to-pdf=doc.pdf doc.html` |
| Da Office esistente | LibreOffice | `soffice --headless --convert-to pdf doc.docx` |

### 10.3 HTML — landing page, dashboard, report interattivi

HTML+CSS+JS sono testo: il `Write` li produce direttamente. Per dashboard interattive, l'LLM può generare anche il JS (Chart.js, D3, Plotly). Il limite è la **complessità**: oltre un certo numero di file (es. una SPA[^spa] React), meglio usare tool specifici. Per un report statico self‑contained[^selfcontained], basta un singolo `.html`.

---

<a name="tabella-formati"></a>

## 11. Tabella riassuntiva per formato

Per ogni formato documento (esclusi i formati software), la strategia raccomandata.

| Formato | `Write` diretto | Conversione | Libreria | Strategia consigliata |
|---|---|---|---|---|
| `.txt`, `.log` | ✅ | — | — | `Write` |
| `.md`, `.mdx`, `.qmd` | ✅ | — | — | `Write` |
| `.rst`, `.adoc`, `.org` | ✅ | — | — | `Write` (o `pandoc` da `.md`) |
| `.tex` | ✅ | — | — | `Write`, poi `pdflatex` per il PDF |
| `.csv`, `.tsv` | ✅ | — | — | `Write` (Excel lo apre) |
| `.html`, `.htm` | ✅ | — | — | `Write` |
| `.css`, `.svg` | ✅ | — | — | `Write` |
| `.xml` (dati) | ✅ | — | — | `Write` |
| `.docx` | ❌ | `pandoc` da `.md` | `python-docx` | `pandoc` per contenuti semplici, `python-docx` per controllo fine, `docxtpl` per template |
| `.xlsx` | ❌ | raro | `openpyxl`, `xlsxwriter`, `pandas` | `pandas` se parti da dati, `openpyxl` per controllo, da `.csv` come scorciatoia |
| `.pptx` | ❌ | `pandoc`, Marp, Slidev | `python-pptx` | Marp/Slidev per slide testuali, `python-pptx` per controllo, draw.io export per diagrammi |
| `.odt`, `.ods`, `.odp` | ❌ | LibreOffice, `odfpy` | `odfpy` | LibreOffice da `.docx` o `pandoc` |
| `.rtf` | △ fragile | `pandoc` da `.md` | — | `pandoc` (non tentare di scriverlo a mano) |
| `.pdf` | ❌ | `pandoc`, `weasyprint`, `typst` | `reportlab` | `pandoc + weasyprint` (no LaTeX) o `typst`; LibreOffice da Office |
| `.epub` | ❌ | `pandoc` da `.md` | `ebooklib` | `pandoc` con frontmatter |
| Slide Markdown (Marp/Slidev) | ✅ (sorgente) | vedi tool | — | `Write` il `.md`, poi CLI del framework per export |

---

<a name="tabella-strumenti"></a>

## 12. Tabella riassuntiva per strumento

| Strumento | Tipo | Installazione tipica | Quando usarlo | Cross‑reference |
|---|---|---|---|---|
| `Write` nativo | Tool del coding agent | incluso | Testo, Markdown, HTML, CSV, LaTeX, slide MD | — |
| `pandoc` | CLI Haskell | `winget install pandoc` / `choco install pandoc` | Conversione universale Markdown → Office/PDF/EPUB | — |
| `LibreOffice` (`soffice`) | CLI / app | `winget install TheDocumentFoundation.LibreOffice` | Conversione Office universale, batch PDF | — |
| `python-docx` | Libreria Python | `uv pip install python-docx` | `.docx` programmatici | — |
| `openpyxl` / `xlsxwriter` | Libreria Python | `uv pip install openpyxl xlsxwriter` | `.xlsx` programmatici | — |
| `python-pptx` | Libreria Python | `uv pip install python-pptx` | `.pptx` programmatici | — |
| `odfpy` | Libreria Python | `uv pip install odfpy` | OpenDocument | — |
| `docxtpl` | Libreria Python | `uv pip install docxtpl` | Template `.docx` con Jinja2 | — |
| `reportlab` / `fpdf2` | Libreria Python | `uv pip install reportlab fpdf2` | PDF programmatici | — |
| `weasyprint` | Libreria Python | `uv pip install weasyprint` | HTML/CSS → PDF | — |
| `typst` | CLI Rust | `winget install Typst.Typst` | PDF moderni, alternativa a LaTeX | — |
| MiKTeX / TeX Live | Distribuzione LaTeX | `winget install MiKTeX.MiKTeX` | PDF editoriali con formule | — |
| `wkhtmltopdf` | CLI | `winget install wkhtmltopdf` | HTML → PDF (legacy) | — |
| `chromium --headless` | CLI | incluso con Chrome/Edge | HTML → PDF (render Chrome) | — |
| Marp | CLI / VS Code | `npm i -g @marp-team/marp-cli` | Slide Markdown → PPTX/PDF/HTML | — |
| Slidev | CLI | `npm i -g @slidev/cli` | Slide Markdown avanzate (Vue) | — |
| `ebook-convert` (Calibre) | CLI | installer Calibre | Qualunque → EPUB/mobi | — |
| `officecli` | Skill del repo | già installata come skill | Creare/modificare Office, ispezionare | skill `officecli` |
| draw.io export | CLI | `ai-diagrams/drawio/` | `.drawio` → PPTX | [`ai-diagrams/drawio/README.md`](../ai-diagrams/drawio/README.md) |

---

<a name="albero-decisione"></a>

## 13. Albero di decisione per l'agente

Quando l'utente chiede di produrre un documento, questo è l'albero decisionale raccomandato:

```
                ┌── serve un formato di testo puro o Markdown? ─── SI ──→ Write diretto
                │                                     (.md, .txt, .rst, .adoc, .tex, .csv, .html, .svg)
                │
                │── serve un .docx?
                │     ├── contenuto libero,look base ──────────── SI ──→ Write .md  →  pandoc -o .docx
                │     ├── look professionale ricorrente ───────── SI ──→ docxtpl con template
                │     └── controllo fine (stili complessi) ────── SI ──→ python-docx
                │
                │── serve un .xlsx?
                │     ├── dati tabulari semplici ───────────────── SI ──→ Write .csv  (Excel lo apre)
                │     ├── formule, grafici, stili ──────────────── SI ──→ openpyxl / pandas.to_excel
                │     └── report ripetitivo ───────────────────── SI ──→ template + openpyxl
   OUTPUT ──────┤
                │── serve un .pptx?
                │     ├── slide testuali, fatte in fretta ──────── SI ──→ Marp o Slidev (.md → .pptx)
                │     ├── da Markdown semplice, una tantum ────── SI ──→ pandoc slides.md -o slides.pptx
                │     ├── diagrammi → PPTX ────────────────────── SI ──→ draw.io export (ai-diagrams/drawio)
                │     └── controllo fine ──────────────────────── SI ──→ python-pptx
                │
                │── serve un PDF?
                │     ├── da Markdown, niente formule critiche ── SI ──→ pandoc + weasyprint (no LaTeX)
                │     ├── da Markdown, formule/qualità editoriale SI ──→ pandoc + xelatex/typst
                │     ├── da HTML esistente ───────────────────── SI ──→ chromium --headless --print-to-pdf
                │     ├── da Office esistente ─────────────────── SI ──→ soffice --headless --convert-to pdf
                │     └── pixel‑perfect programmatico ─────────── SI ──→ reportlab
                │
                │── serve un .epub? ────────────────────────────── SI ──→ pandoc (con frontmatter YAML)
                │
                │── serve .odt/.ods/.odp? ──────────────────────── SI ──→ soffice --headless da .docx (o pandoc)
                │
                │── serve un .rtf? ─────────────────────────────── SI ──→ pandoc da .md  (mai a mano)
                │
                └── serve HTML + CSS + JS (report/dashboard)? ──── SI ──→ Write diretto (eventualmente più file)
```

### Regole pratiche

1. **Privilegiare Markdown come forma intermedia** quando il formato target è Office o PDF. Markdown è la lingua nativa dell'LLM, pandoc è affidabile: la pipeline `Write .md → pandoc → target` è quasi sempre la più robusta.
2. **Evitare di emettere binari inline**. Mai chiedere all'LLM di "generare i byte di un PDF" o "scrivere l'XML di un docx dentro uno script". Usare sempre una libreria o un converter.
3. **Per documenti ricorrenti, investire in un template.** Il tempo speso a creare il template si recupera subito: il modello produce solo dati, non layout.
4. **Validare l'output.** Aprire il file; se serve programmabile, ispezionare con `officecli` (skill del repo) o con un parser (es. `python-docx` in lettura) per verificare che struttura e contenuti siano corretti.
5. **Pensare al downstream.** Se il documento finisce in un sistema RAG, produrlo in **Markdown pulito** e non convertirlo: il Markdown è già il formato ottimale per RAG.

---

<a name="cross-reference"></a>

## 14. Cross-reference ai tool del repo

Questo documento è la cornice teorica dell'output. I tool operativi (dove esistenti) sono nelle altre cartelle:

| Topic | Documento |
|---|---|
| Cornice teorica dell'**input** (lettura documenti) | [`ai-io/come-leggono-i-documenti-gli-agenti.md`](./come-leggono-i-documenti-gli-agenti.md) |
| Skill `officecli` (creare/modificare Office da terminale) | skill `officecli` |
| Export PowerPoint nativo da draw.io | [`ai-diagrams/drawio/README.md`](../ai-diagrams/drawio/README.md) |
| Export Office/Obsidian da Excalidraw | [`ai-diagrams/excalidraw/excalidraw_import_export.md`](../ai-diagrams/excalidraw/excalidraw_import_export.md) |
| Markdown da documenti esistenti (reverse: input) | [`markitdown/guida-markitdown.md`](../markitdown/guida-markitdown.md) |

> **Nota.** La cartella [`ai-office/`](../ai-office/) (`office-cli`, `office-skills`,
> `ai-presentations`) è attualmente riservata e vuota: è il posto naturale
> per future guide operative dedicate all'output Office (template Word,
> report Excel, presentazioni). Questo documento fornisce la cornice
> teorica a cui quelle guide si appoggeranno.

---

<a name="limiti"></a>

## 15. Limiti noti e trasparenza metodologica

- **Tool nativi descritti**: il `Write` tool qui descritto è quello di **Claude Code / OpenCode**. Altri coding agent hanno tool equivalenti con dettagli diversi (es. gestione dei permessi, atomicità della scrittura).
- **Tool testati direttamente in questo repo**: nessuno dei tool di output Office/PDF è ancora documentato con benchmark in questo laboratorio. Lo saranno nelle future guide di [`ai-office/`](../ai-office/). Le informazioni qui sono **conoscenza operativa consolidata** dei tool (pandoc, python-docx, openpyxl, python-pptx, LibreOffice headless, weasyprint, typst, Marp), non misurazioni di questa macchina.
- **Installazioni Windows**: i comandi `winget install` citati sono indicativi; su questo setup si raccomanda di usare **`uv`** per le librerie Python (in venv locale, vedi regola in `AGENTS.md`) e `winget`/`choco` per le CLI native (pandoc, typst, LibreOffice, MiKTeX).
- **PDF via LaTeX**: richiede una distribuzione TeX (~5 GB con MiKTeX full, ~3 GB con TeX Live). Per setup leggeri preferire `weasyprint` (~200 MB) o `typst` (~50 MB).
- **Fedeltà della conversione Office**: nessun converter riproduce al 100% il rendering di Word/Excel/PowerPoint. Per documenti con layout critici (contratti, brochure), preferire la generazione programmatica con template piuttosto che Markdown → Office.
- **Formule matematiche**: `pandoc` DOCX usa OMML (Office Math), spesso buono ma non perfetto. Per PDF editoriale, LaTeX resta imbattuto.
- **Evoluzione del panorama**: `typst` (2023+) sta emergendo come alternativa leggera a LaTeX; le slide Markdown (Slidev, Marp) si evolvono velocemente. Le indicazioni qui sono aggiornate ad agosto 2026.

---

<a name="glossario"></a>

## 16. Glossario

| Termine | Definizione |
|---|---|
| **Token di output** | Unità simbolica prodotta dall'LLM, sempre testo |
| **OOXML** | Office Open XML — standard ECMA‑376 per `.docx`/`.xlsx`/`.pptx` (ZIP + XML) |
| **ODF** | Open Document Format — standard ISO per `.odt`/`.ods`/`.odp` di LibreOffice |
| **Reference doc** | In pandoc, un documento Office usato come modello di stile per l'output |
| **Template + fill** | Pattern in cui un modello precompilato con placeholder viene riempito con dati |
| **Headless** | Modalità di un'app con GUI (LibreOffice, Chrome) eseguita senza interfaccia, da CLI |
| **Cold start** | Tempo di avvio del processo (LibreOffice: 3–5 s; Chromium: ~1 s) |
| **Frontmatter YAML** | Blocco di metadati all'inizio di un Markdown, usato da pandoc per titolo/autore/data |
| **Engine PDF** | Backend usato da pandoc per produrre PDF (LaTeX, weasyprint, typst, wkhtmltopdf, prince) |
| **Self‑contained HTML** | File HTML con CSS/JS/immagini embedded in un singolo file |
| **Pixel‑perfect** | Controllo assoluto sulla posizione di ogni elemento (tipico di reportlab) |

---

<a name="riferimenti"></a>

## 17. Riferimenti

### Conversione e generazione universali

- [pandoc](https://pandoc.org/) — converter universale tra formati documentali
- [LibreOffice](https://www.libreoffice.org/) — suite Office open source, modalità `--headless`
- [typst](https://typst.app/) — alternativa moderna a LaTeX per il PDF

### Librerie Python (Office)

- [python-docx](https://python-docx.readthedocs.io/) · [python-pptx](https://python-pptx.readthedocs.io/) · [openpyxl](https://openpyxl.readthedocs.io/) · [xlsxwriter](https://xlsxwriter.readthedocs.io/)
- [docxtpl](https://docxtpl.readthedocs.io/) — Jinja2 templating su `.docx`
- [odfpy](https://odfpy.readthedocs.io/) — OpenDocument

### PDF

- [reportlab](https://docs.reportlab.com/) · [fpdf2](https://py-pdf.github.io/fpdf2/) · [weasyprint](https://weasyprint.org/)
- [wkhtmltopdf](https://wkhtmltopdf.org/) · [MiKTeX](https://miktex.org/) · [TeX Live](https://www.tug.org/texlive/)
- [Puppeteer](https://pptr.dev/) · [Playwright](https://playwright.dev/) — headless browser per PDF

### Slide ed e-book

- [Marp](https://marp.app/) · [Slidev](https://sli.dev/) · [reveal.js](https://revealjs.com/)
- [Calibre ebook-convert](https://manual.calibre-ebook.com/generated/en/ebook-convert.html)

### Standard di formato

- [ECMA‑376 (Office Open XML)](https://ecma-international.org/publications-and-standards/standards/ecma-376/)
- [ISO 26300 (Open Document Format)](https://www.iso.org/standard/66363.html)
- [CommonMark](https://commonmark.org/) · [GitHub Flavored Markdown](https://github.github.com/gfm/)
- [PDF (ISO 32000)](https://www.iso.org/standard/75876.html) · [EPUB 3](https://www.w3.org/publishing/epub/)

### Cross‑reference interni al repo

- [Cornice teorica dell'input](./come-leggono-i-documenti-gli-agenti.md) — `ai-io/`
- [draw.io export PowerPoint](../ai-diagrams/drawio/README.md) — `ai-diagrams/drawio/`
- [Excalidraw import/export Office](../ai-diagrams/excalidraw/excalidraw_import_export.md) — `ai-diagrams/excalidraw/`
- [markitdown (input → Markdown)](../markitdown/guida-markitdown.md) — `markitdown/`

---

<a name="note-termini"></a>

## Note ai termini tecnici

Le note che seguono spiegano, in forma discorsiva e per chi non ha familiarità con l'architettura di LLM e agenti AI, gli acronimi e i termini tecnici usati nel testo. Sono richiamate nel corpo del documento tramite marker numerati e integrano il glossario (sez. 16) con spiegazioni più estese.

[^token]: Unità simbolica (sotto‑parola) prodotta dal tokenizer e consumata dall'LLM come fosse una "parola" del suo vocabolario interno. È l'atomo di tutto ciò che il modello elabora e produce.

[^llm]: Large Language Model: modello di intelligenza artificiale addestrato su enormi quantità di testo per prevedere il token successivo. GPT, Claude, Gemini, Llama, GLM e DeepSeek sono tutti LLM.

[^container]: Formato "contenitore": un file che al suo interno raccoglie più oggetti (testo, immagini, stili, metadati) secondo una struttura definita. I formati Office, EPUB e ODF sono contenitori ZIP.

[^ooxml]: Office Open XML: lo standard (ECMA‑376) che descrive i file `.docx`, `.xlsx`, `.pptx`. Sono archivi ZIP contenenti più file XML con il contenuto, gli stili, le immagini e le relazioni tra gli elementi.

[^cli]: Command‑Line Interface: programma che si usa da terminale testuale, digitando comandi, senza interfaccia grafica.

[^api]: Application Programming Interface: insieme di definizioni che permette a un programma di chiamare funzioni di una libreria (es. `python-docx`) o di un servizio remoto (es. le API di OpenAI).

[^utf8]: UTF‑8 è la codifica universale del testo: ogni lettera, accento o simbolo viene trasformato in una sequenza standardizzata di byte, leggibile su qualsiasi sistema.

[^mdx]: MDX è una variante di Markdown che permette di inserire componenti JSX (React) direttamente nel testo, usata nei siti documentali moderni.

[^runtime]: L'ambiente software che fa da tramite tra l'utente, il filesystem e il modello. Claude Code, OpenCode, Cursor sono runtime diversi che espongono tool simili (`Read`, `Write`) con dettagli propri.

[^pixelperfect]: Letteralmente "perfetto al pixel": controllo assoluto sulla posizione e sull'aspetto di ogni elemento della pagina, tipico della generazione programmatica con librerie come reportlab.

[^latex]: LaTeX (si pronuncia "latek"): sistema di composizione tipografica molto diffuso in ambito scientifico, è lo standard de facto per scrivere paper e tesi con formule matematiche.

[^coldstart]: Tempo di avvio di un processo (LibreOffice, Chromium, un modello in RAM) prima che sia pronto a rispondere alla prima richiesta. Per LibreOffice headless è di 3–5 secondi.

[^headless]: "Headless" (senza testa) indica un programma dotato di interfaccia grafica (LibreOffice, Chrome) che viene eseguito senza mostrarla, pilotato da riga di comando. È la modalità tipica per conversioni batch e screenshot automatici.

[^mathml]: Mathematical Markup Language: formato XML per rappresentare formule matematiche, usato in HTML, EPUB e documenti Office.

[^omml]: Office Math Markup Language: la variante di MathML usata nativamente dai file `.docx` per rappresentare le formule.

[^frontmatter]: Blocco di metadati (titolo, autore, data) posto all'inizio di un file Markdown, delimitato da `---`, che tool come pandoc e i generatori di siti statici leggono per configurare l'output.

[^typst]: Typst è un sistema moderno di composizione tipografica (2023+), più leggero e semplice di LaTeX, che produce PDF di alta qualità. Pandoc può usarlo come engine PDF.

[^jinja2]: Jinja2 è il motore di template più diffuso in Python: permette di inserire logica (`{% for %}`, `{{ variabile }}`) dentro testi che vengono poi "riempiti" con dati a runtime.

[^placeholder]: Segnaposto: testo convenzionale (es. `{{ nome }}`) inserito in un template che verrà sostituito con un valore reale al momento della generazione del documento.

[^spa]: Single Page Application: applicazione web in cui una sola pagina HTML viene aggiornata dinamicamente via JavaScript senza ricaricare il browser (tipico esempio: React, Vue).

[^selfcontained]: File HTML "autosufficiente": un singolo `.html` con CSS, JavaScript e immagini incorporati al suo interno, senza dipendenze esterne. Si può inviare come allegato e funziona ovunque.

---

*Documento generato il 5 agosto 2026 come cornice teorica dell'output per la cartella `ai-io/`,
*compagno duale di [`come-leggono-i-documenti-gli-agenti.md`](./come-leggono-i-documenti-gli-agenti.md).
*Le future guide operative sui singoli tool di output Office vivranno in [`ai-office/`](../ai-office/).*
