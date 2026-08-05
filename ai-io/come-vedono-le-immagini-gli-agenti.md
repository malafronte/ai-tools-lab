# Come vedono le immagini gli agenti AI — screenshot, foto, pagine renderizzate e video

> **Documento orizzontale** (compagno di [`come-leggono-i-documenti-gli-agenti.md`](./come-leggono-i-documenti-gli-agenti.md))
> sul problema dell'**input visivo**: come fa un LLM, che nella sua essenza è
> un motore di token testuali, a "vedere" uno screenshot, una fotografia, una
> pagina di PDF renderizzata o un video? Cosa succede dentro un modello
> multimodale quando gli si passa un PNG, cosa fa davvero il tool `Read` con
> un'immagine, quali limiti fisici ha la "visione" di un VLM e quali strategie
> (resize, ritaglio, tiling, estrazione frame, OCR di fallback) si usano per
> portare il contenuto visivo dentro la finestra di contesto.

Piattaforma di riferimento: **Windows 11** · Stack: **Claude Code / OpenCode** · Provider: **Opencode Go (DeepSeek) + Zai (GLM)** · Runtime LLM locale: **Ollama 0.32.4** · Cattura schermo: **PowerShell `CaptureScreen` + Win+Shift+S** · Render PDF/diagrammi: **PyMuPDF + Chromium headless**

<a name="indice"></a>

1. [Il problema fondamentale: un LLM non ha occhi](#il-problema)
2. [Cosa significa "vedere" per un VLM](#cosa-significa-vedere)
3. [Cosa fa il tool nativo `Read` con un'immagine](#tool-nativo-read)
4. [Tassonomia delle fonti visive](#tassonomia)
5. [Strategia 1 — Immagine raster diretta (PNG/JPG)](#immagine-diretta)
6. [Strategia 2 — Screenshot di sistema (cattura dello schermo)](#screenshot-sistema)
7. [Strategia 3 — Rendering di pagina (PDF/HTML/drawio → immagine)](#rendering-pagina)
8. [Strategia 4 — Estrazione frame da video](#frame-video)
9. [Strategia 5 — Tiling, crop e mosaico (per il dettaglio)](#tiling-crop)
10. [Pre-processing: risoluzione, DPI, formato, peso](#preprocessing)
11. [Come l'immagine entra nel prompt (vision encoder e patch)](#vision-encoder)
12. [Token budget visivi e finestra di contesto](#token-budget)
13. [Casi d'uso tipici](#casi-uso)
14. [VLM vs OCR engine: quando serve l'uno o l'altro](#vlm-vs-ocr)
15. [Tabella riassuntiva per fonte visiva](#tabella-fonti)
16. [Tabella riassuntiva per strumento](#tabella-strumenti)
17. [Albero di decisione per l'agente](#albero-decisione)
18. [Cross-reference ai tool del repo](#cross-reference)
19. [Limiti noti e trasparenza metodologica](#limiti)
20. [Glossario](#glossario)
21. [Riferimenti](#riferimenti)

---

<a name="il-problema"></a>

## 1. Il problema fondamentale: un LLM non ha occhi

Un agente AI basato su LLM è, nella sua essenza, un **motore che consuma token**. Non dispone di retina, di corteccia visiva, di un sistema ottico. Quando si dice che "l'agente vede lo screenshot", si sta usando una scorciatoia linguistica che nasconde un passaggio tecnologico tutt'altro che banale: **l'immagine deve essere trasformata in una sequenza di token che il modello possa elaborare**.

Per il **testo** il ponte è semplice: byte in codifica UTF‑8[^utf8] → tokenizer[^tokenizer] → token[^token]. Per le **immagini** il ponte è più complesso e si compone di tre fasi:

1. **Codifica**: il file binario (`.png`, `.jpg`) viene letto e decodificato in una matrice di pixel.
2. **Tokenizzazione visiva**: un componente del modello chiamato *vision encoder* (tipicamente un ViT, Vision Transformer) suddivide l'immagine in blocchetti regolari detti **patch** e trasforma ogni patch in un vettore numeroso, equivalente visivo di un token di testo.
3. **Innesto nel contesto**: i vettori delle patch vengono inseriti nella sequenza di input, in mezzo o accanto ai token di testo del prompt, e il modello li elabora come se fossero parole.

> **L'idea chiave, spesso fraintesa.** Dire "il modello guarda l'immagine" è
> improprio. Il modello non guarda proprio nulla: riceve in pasto un gruppo
> di vettori che *rappresentano* l'immagine. La qualità di quella
> rappresentazione — e quindi ciò che il modello "vede" — dipende dalla
> **risoluzione dell'input**, dal **numero di patch** allocate, dal **formato**
> e dal **pre‑processing**. Una stessa fotografia passata come PNG a 150 DPI o
> come JPG pesantemente compresso produce **due rappresentazioni diverse** e
> può indurre il modello a leggere correttamente un cartello nella prima e a
> sbagliarlo nella seconda.

### Perché "passare un'immagine" non è un'operazione unica

A differenza del testo — dove `ciao` è sempre la stessa sequenza di byte — un'immagine può arrivare al modello attraverso percorsi molto diversi:

- **allegato diretto** al messaggio (immagine raster codificata in base64 o riferimento server‑side);
- **pagina di PDF renderizzata** a bitmap prima dell'invio (caso Claude Code e di molte API);
- **screenshot catturato dal sistema operativo** e scritto su disco;
- **frame estratto da un video** con ffmpeg;
- **foto scattata con il telefono** e caricata come file.

Ciascuno di questi percorsi introduce variabili proprie (risoluzione nativa, eventuale ricampionamento, formato di trasporto, eventuale resize lato API) che cambiano ciò che il modello effettivamente riceve.

> ⚠️ **Conseguenza pratica.** Se due agenti, con due tool diversi, "leggono la
> stessa immagine" possono estrarne contenuti differenti. Non è un bug: è che
> stanno consumando due rappresentazioni diverse della stessa sorgente.
> Quando si confrontano due modelli su un compito visivo, bisogna prima
> assicurarsi che l'input **arrivi identico** a entrambi.

---

<a name="cosa-significa-vedere"></a>

## 2. Cosa significa "vedere" per un VLM

Un modello moderno si dice **multimodale** quando accetta in input più nature di dato. Per la "visione" servono due componenti:

| Componente | Ruolo | Cosa fa concretamente |
|---|---|---|
| **Vision encoder** | Trasforma l'immagine in vettori | Tipicamente un Vision Transformer (ViT)[^vit] addestrato in stile CLIP[^clip] o con obiettivi di masking; produce una sequenza di embedding[^embedding], uno per patch[^patch] |
| **Projector / connector**[^projector] | Allinea gli embedding visivi allo spazio dei token testuali | Un modulo (MLP[^mlp], Q‑Former[^qformer], cross‑attention[^crossattention]) che "traduce" i vettori del vision encoder nel formato atteso dal trunk linguistico del modello |

Solo alcuni modelli sono multimodali. La tabella seguente riassume i più rilevanti per questo setup.

| Modello | Tipo | Dove | Note di visione |
|---|---|---|---|
| **GPT‑5.6 Sol / Terra / Luna** | Cloud | OpenAI API | Eccellente su testo nell'immagine, figure, UI |
| **Gemini 3 Pro / 3.5 Flash** | Cloud | Google AI Studio / Vertex | Contesto lunghissimo, **native audio + video + immagine** |
| **Claude Fable 5 / Opus 5 / Sonnet 5** (vision) | Cloud | Anthropic API | Eccellente reasoning visivo, trascrizione, analisi UI |
| **GLM‑5.1** (vision) | Cloud / self‑host | Z.ai / HuggingFace | Buono su CJK[^cjk] + inglese |
| **Qwen 3.5 / Qwen 3.6** (vision, `qwen3.6:35b`) | Open weights[^openweights] | HF / Ollama | Forte su OCR e CJK, buono su manoscritti |
| **Llama 4 Scout / Maverick** | Open weights | HF / Ollama | Llama multimodale |
| **`glm-ocr`** | Open weights dedicato | Ollama | Specializzato OCR su stampa, ~10 s/pagina |

Un LLM **solo‑testo** (DeepSeek base, GLM base, la maggior parte dei modelli locali senza variante vision) **non consuma immagini**: se gli si passa un PNG, il runtime[^runtime] deve prima convertirlo in testo (via OCR) oppure il messaggio viene scartato con un errore.

Da questo derivano tre conseguenze operative:

1. **Per far leggere un'immagine a un agente serve un modello vision.** Verificare la capability del provider (es. OpenCode deve puntare a un modello multimodale, altrimenti il `Read` di un PNG non ha effetto).
2. **Per il testo dentro un'immagine** ci sono due vie: o un VLM che lo legge direttamente, o un OCR engine come fallback per modelli solo‑testo.
3. **Per audio e video** solo pochi modelli (Gemini, GPT‑4o) accettano input nativo; per gli altri serve pre‑processing (`whisper` per l'audio, `ffmpeg` per i frame).

La distinzione **solo‑testo vs multimodale** è il primo filtro quando si sceglie come far "vedere" qualcosa a un agente.

---

<a name="tool-nativo-read"></a>

## 3. Cosa fa il tool nativo `Read` con un'immagine

I coding agent principali (Claude Code, OpenCode, Cursor, Cline, Continue) espongono un tool di lettura file che, davanti a un'immagine, si comporta in modo diverso rispetto a un file di testo. Il comportamento tipico è:

### ✅ Cosa il `Read` gestisce senza aiuti esterni

| Famiglia | Esempi | Cosa succede davvero |
|---|---|---|
| **Immagini raster** | `.png`, `.jpg`, `.jpeg`, `.gif` (primo frame), `.webp`, `.bmp` | Il file viene letto come byte, codificato (tipicamente in base64[^base64]) e passato al modello come **allegato visivo**. Il modello lo elabora solo se è multimodale |
| **PDF con pagine** | `.pdf` | Alcuni runtime (Claude Code) **renderizzano** ogni pagina come bitmap a ~150 DPI e la passano al modello come immagine, oltre a estrarre il text layer |
| **SVG / formati vettoriali** | `.svg` | Trattati come XML di testo (non come immagine vera); per la "vista" vanno prima rasterizzati |

### ❌ Cosa il `Read` NON gestisce nativamente

| Famiglia | Perché | Soluzione |
|---|---|---|
| **Video** `.mp4`, `.mkv`, `.mov`, `.webm` | Nessun runtime di coding agent invia direttamente un video al modello | Estrarre frame con `ffmpeg` ( Strategia 4 ) |
| **Audio** `.mp3`, `.wav`, `.m4a` | Come sopra, salvo Gemini/GPT‑4o con API native | Trascrizione con `whisper` |
| **Diagrammi vettoriali** `.drawio`, `.fig`, `.ai`, `.psd` | Sono formati proprietari XML/binari non rasterizzati | Convertire in PNG via CLI[^cli] di draw.io, o usare l'MCP[^mcp] `drawio-skill` ( [`ai-diagrams/drawio/`](../ai-diagrams/drawio/) ) |
| **Immagini grandi ad altissima risoluzione** | Passano, ma il modello le **ricampiona** internamente perdendo dettaglio fine | Tiling o crop ( Strategia 5 ) |
| **File Office** come "immagini di anteprima" | Il tool non genera anteprime | Convertire via `libreoffice --headless` → PDF → immagine |

### Il caso "PDF" meritava una nota a parte (ed è già trattato altrove)

Il PDF è il caso più sfuggente perché **può essere letto come testo, come immagine o come entrambi**. Quel dettaglio — insieme alla distinzione fra PDF digitale, scansionato, misto — è trattato in modo estensivo nel documento compagno [`come-leggono-i-documenti-gli-agenti.md`](./come-leggono-i-documenti-gli-agenti.md) §3. Qui ci interessa solo il **caso visivo**: quando il runtime decide di renderizzare le pagine come bitmap, sta applicando la Strategia 3 (rendering di pagina) descritta oltre.

> ⚠️ **Sintomo tipico**: si passa un'immagine a un agente e si ottiene una
> risposta generica ("non vedo bene il dettaglio") oppure il modello ignora
> completamente il contenuto visivo. Le cause più comuni sono: (a) il modello
> puntato non è multimodale, (b) l'immagine è troppo piccola o troppo compressa,
> (c) il runtime ha fatto un resize aggressivo lato client. Verificare prima
> la capability del modello, poi la risoluzione effettiva dell'input.

---

<a name="tassonomia"></a>

## 4. Tassonomia delle fonti visive

Per parlare in modo preciso di "ciò che il modello vede" conviene distinguere **cinque grandi famiglie di sorgente visiva**, ciascuna con caratteristiche, vincoli e strumenti propri.

```
┌─────────────────────────────────────────────────────────────────────┐
│              SORGENTE VISIVA (ciò che vogliamo far "vedere")          │
└───────────────────────────────┬─────────────────────────────────────┘
                                 │
   ┌──────────┬──────────┬───────┴────────┬──────────┬──────────┐
   ▼          ▼          ▼                ▼          ▼          ▼
┌──────┐  ┌──────┐  ┌──────────┐    ┌──────────┐  ┌──────┐  ┌──────────┐
│ FOTO │  │ SCAN │  │ SCREEN-  │    │ RENDER   │  │VIDEO │  │ IMMAGINE │
│ raster│ │raster│  │ SHOT     │    │ DI PAGINA│  │FRAME │  │ GENERATA │
│ diretta│ │      │  │ (OS)     │    │ (PDF/HTM │ │      │  │ (AI/diag)│
└──────┘  └──────┘  └──────────┘    └──────────┘  └──────┘  └──────────┘
   │          │          │                │          │          │
   └──────────┴──────────┴────────┬───────┴──────────┴──────────┘
                                   ▼
                ┌──────────────────────────────────┐
                │  VISION ENCODER (ViT/CLIP)       │
                │  → patch → token visivi          │
                │  → innesto nella sequenza prompt │
                └──────────────────────────────────┘
```

| # | Famiglia | Esempi | Difficoltà tipica |
|---|---|---|---|
| 1 | **Immagine raster diretta** | Foto, icona, disegno scannerizzato, schermata salvata come PNG | Bassa, ma attenzione a risoluzione e compressione |
| 2 | **Screenshot di sistema** | Cattura dello schermo attivo, finestra, area selezionata | Bassa su singolo schermo, alta su layout multi‑monitor con dati sensibili |
| 3 | **Rendering di pagina** | Pagina di PDF, slide PPTX, diagramma `.drawio`, pagina HTML | Media: serve il renderer giusto e la risoluzione corretta |
| 4 | **Frame da video** | Tutorial registrato, registrazione di una sessione UI | Alta: choice dei frame, densità,rumore di compressione video |
| 5 | **Immagine generata da AI / diagramma** | Output di Excalidraw, Excalimate, Midjourney, un grafico matplotlib | Bassa sul piano tecnico, alta sul piano semantico (cosa rappresenta?) |

Le sezioni 5–9 entrano nel dettaglio di ciascuna.

---

<a name="immagine-diretta"></a>

## 5. Strategia 1 — Immagine raster diretta (PNG/JPG)

È il caso più semplice: si ha già un file `.png` o `.jpg` su disco e lo si passa al modello.

### 5.1 Formati supportati

| Formato | Supporto tipico | Note |
|---|---|---|
| **PNG** | Universale | Lossless[^lossless], ottimo per screenshot, UI, diagrammi, testo |
| **JPG / JPEG** | Universale | Lossy, ottimo per foto; introduce artefatti attorno al testo |
| **WebP** | Quasi tutti | Più efficiente di PNG/JPG; attenzione al supporto nei tool di codifica base64 |
| **GIF** | Primo frame | L'animazione viene ignorata |
| **BMP** | Quasi tutti | Senza perdita ma file enorme; sconsigliato |
| **TIFF** | Variabile | Talvolta non supportato dai runtime; meglio convertire in PNG |
| **HEIC/HEIF** | Raro | Formato Apple; va convertito in JPG prima dell'invio |

### 5.2 Scelta del formato in pratica

- **Screenshot, UI, testo, diagrammi tecnici** → **PNG** (niente artefatti attorno ai contorni netti).
- **Fotografie, scene naturali** → **JPG** (peso minore, qualità visiva adeguata).
- **Immagini con trasparenza** → **PNG** o **WebP** (JPG non supporta alpha).

> 💡 **Regola pratica.** Se l'immagine contiene **testo piccolo** che il modello
> deve leggere (etichette, codice a schermo, valori numerici), usare **sempre
> PNG**. La compressione JPG introduce intorno ai caratteri un alone che
> confonde il vision encoder e degrada fortemente la lettura.

### 5.3 Dimensioni consigliate

Non esiste un'unica risposta, perché ogni famiglia di modelli ha una propria **risoluzione nativa** del vision encoder (spesso fra 336×336 e 1344×1344 pixel, con suddivisione in patch di 14×14 o 32×32). In prima approssimazione:

- **minimo assoluto** per testo leggibile: larghezza ≥ 768 pixel;
- **consigliato** per testo denso/UI: larghezza 1280–1920 pixel;
- **soglia di saturazione** oltre la quale il runtime scarta informazione: ~2048–4096 pixel di lato, a seconda del modello.

Oltre la soglia di saturazione, inviare un'immagine più grande non aumenta il dettaglio percepito: l'immagine viene ricampionata verso il basso dal vision encoder.

---

<a name="screenshot-sistema"></a>

## 6. Strategia 2 — Screenshot di sistema (cattura dello schermo)

Lo screenshot è il caso d'uso più frequente per i coding agent: l'utente (o l'agente stesso, in un loop di QA) vuole far "vedere" al modello lo stato attuale di un'app, di un browser, di un IDE.

### 6.1 Come si cattura uno screenshot su Windows 11

| Metodo | Comando / scorciatoia | Output |
|---|---|---|
| **Snipping Tool (area)** | `Win + Shift + S` | PNG negli Appunti, da incollare in un file |
| **Stamp schermo intero** | `PrtScn` | Immagine negli Appunti |
| **Stamp finestra attiva** | `Alt + PrtScn` | Immagine negli Appunti |
| **Salva automaticamente** | `Win + PrtScn` | File in `~/Pictures/Screenshots/` |
| **PowerShell** | `Add-Type` con `System.Drawing.Graphics.CopyFromScreen` | File su disco, scriptabile |
| **Playwright / Puppeteer** | `page.screenshot({ path: ... })` | Screenshot headless di una pagina web |
| **MCP screenshot tool** | `playwright-cli`, `gstack-browse`, `gstack-qa` | Screenshot programmabile dall'agente |

### 6.2 Template PowerShell: catturare lo schermo intero in un file

```powershell
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
$bmp.Save("$env:TEMP\screenshot.png", [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
```

Lo script produce un PNG a risoluzione nativa del monitor, pronto da passare al `Read` dell'agente. È il pattern che usano i tool MCP di screenshot quando devono produrre un file su disco.

### 6.3 Cattura di una singola finestra

Per limitare lo screenshot alla finestra attiva (riducendo rumore e dati sensibili):

```powershell
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Win {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
}
"@
$h = [Win]::GetForegroundWindow()
$r = New-Object Win+RECT
[void][Win]::GetWindowRect($h, [ref]$r)
# ...poi CopyFromScreen su ($r.Left, $r.Top) con size ($r.Right-$r.Left, $r.Bottom-$r.Top)
```

### 6.4 Avvertenza critica: dati sensibili nello screenshot

Uno screenshot è, per definizione, una **cattura integrale** di ciò che è sullo schermo nell'istante dello scatto. Questo include:

- **token di sessione** nelle barre degli indirizzi o nei cookie visibili;
- **credenziali** in form compilati;
- **dati personali** (nomi, email, codici fiscali) in tabelle aperte;
- **path locali** che rivelano la struttura del filesystem dell'utente.

Quando l'immagine viaggia verso un modello cloud (GPT‑4o, Gemini, Claude), quei dati escono dal disco locale. È responsabilità di chi costruisce il workflow:

1. **ritagliare** le aree sensibili prima dell'invio (crop via ImageMagick);
2. **offuscarle** con un rettangolo nero o sfocatura;
3. **preferire modelli locali** (Ollama + Qwen‑Vision) quando il contenuto è riservato.

> ⚠️ **Errore tipico.** Lasciare nella stessa schermata un terminale con
> variabili d'ambiente visibili (`AWS_SECRET_ACCESS_KEY=...`) e passare lo
> screenshot integro a un modello cloud. È una fuga di credenziali silenziosa
> quanto efficiente.

---

<a name="rendering-pagina"></a>

## 7. Strategia 3 — Rendering di pagina (PDF/HTML/drawio → immagine)

Quando la sorgente non è già un'immagine ma un **formato che ha una rappresentazione visiva** (pagina di PDF, slide, diagramma, pagina HTML), serve un **renderer** che produca la bitmap. È il pattern cardine di tutti i workflow "page‑as‑image".

### 7.1 Renderer per PDF

| Strumento | Tipo | Punti di forza |
|---|---|---|
| **PyMuPDF** (`fitz`) | Libreria Python | Velocissimo, controllo fine dei DPI |
| **pdftoppm** (poppler) | CLI | Standard de facto, semplice |
| **ImageMagick** `convert` | CLI | Universale, ma interno usa Ghostscript |
| **pdfium** | Libreria | Motore di Chrome, alta fedeltà |

Esempio PyMuPDF a 200 DPI:

```python
import fitz  # PyMuPDF
doc = fitz.open("documento.pdf")
page = doc[0]
mat = fitz.Matrix(200/72, 200/72)  # fattore di scala per 200 DPI
pix = page.get_pixmap(matrix=mat)
pix.save("pagina-0.png")
```

### 7.2 DPI: il parametro che decide tutto

| DPI | Uso | Leggibilità testo per un VLM |
|---|---|---|
| 72 | Anteprime | Insufficiente per testo piccolo |
| 96 | Default web | Sufficiente per titoli, debole per note a piè di pagina |
| 150 | Default di molti runtime | Buono per testo stampato di media taglia |
| 200 | OCR visivo leggero | Buono anche per testo minore |
| 300 | Stampa / archiviazione | Eccellente, ma raddoppia i byte |

> 💡 **Regola pratica.** Per far leggere a un VLM il testo di una pagina A4,
> **200 DPI sono il punto di equilibrio**: leggibili i caratteri di 9–10 pt e
> il peso del PNG resta gestibile (400–800 KB/pagina). Scendere a 150 DPI è
> accettabile per titoli e testo grande; salire a 300 DPI serve solo se si
> vuole preservare il dettaglio di figure tecniche.

### 7.3 Renderer per diagrammi (`.drawio`, `.excalidraw`)

I formati vettoriali dei diagrammi non sono immagini: sono descrizioni strutturate (XML o JSON). Per "farli vedere" al modello servono due vie:

1. **Renderer nativo** (rasterizzazione): draw.io CLI `drawio --export --format png file.drawio`, Excalidraw via browser headless.
2. **Lettura strutturata** (senza immagini): usare il MCP `drawio-skill` che espone `drawio_list_pages` e `drawio_get_page` per leggere il contenuto testuale e strutturale del diagramma, senza passare per i pixel. Vedi [`ai-diagrams/drawio/README.md`](../ai-diagrams/drawio/README.md).

La seconda via è preferibile quando il modello è solo‑testo o quando interessa la **struttura** (nodi, archi, etichette) più dell'**aspetto** (colori, layout). La prima via è necessaria quando l'aspetto visivo è essenziale (es. confronto estetico fra due mockup).

### 7.4 Renderer per pagine HTML / app web

Per "fotografare" una pagina web si usa un browser headless[^headless]. Le opzioni principali:

| Strumento | Tipo | Note |
|---|---|---|
| **Playwright** | Libreria / CLI | Standard per test E2E[^e2e], screenshot di pagina intera o viewport |
| **Puppeteer** | Libreria | Stesso filone di Playwright, legato a Chrome |
| **gstack-browse / gstack-qa** | MCP + skill | Loop di QA guidato da screenshot, descritti in [`gstack/`](../gstack/) |
| **Chromium headless** | CLI | `chromium --headless --screenshot=out.png URL` |

Playwright, in particolare, è la spina dorsale della skill `playwright-cli` e di tutti i workflow di QA visivo basati su browser.

---

<a name="frame-video"></a>

## 8. Strategia 4 — Estrazione frame da video

Il video è una sorgente visiva **temporale**: una sequenza di immagini a una data frequenza (fps[^fps]). Solo pochissimi modelli (Gemini 3, GPT‑5.6 in alcune modalità) accettano il video come input nativo. Per tutti gli altri, il workflow è:

1. **Estrarre** uno o più frame rappresentativi con `ffmpeg`.
2. **Passare** i frame al modello come immagini separate (eventualmente in mosaico).
3. **Trascrivere l'audio** con `whisper` se contiene informazione complementare.

### 8.1 Comandi ffmpeg essenziali

```bash
# Un singolo frame a t=12.5s
ffmpeg -ss 00:00:12.5 -i input.mp4 -frames:v 1 frame-12s.png

# Un frame ogni 10 secondi (per riassunto di un tutorial)
ffmpeg -i input.mp4 -vf "fps=1/10" frame-%03d.png

# Un frame ogni I-frame (massima qualità, minimo numero)
ffmpeg -i input.mp4 -vf "select='eq(pict_type,I)'" -vsync vfn frame-%03d.png

# Ridimensionare a larghezza 1280 (per rientrare nel budget del modello)
ffmpeg -i input.mp4 -vf "fps=1/10,scale=1280:-1" frame-%03d.png
```

### 8.2 Scelta dei frame

| Obiettivo | Strategia | Comando |
|---|---|---|
| Riassunto di un tutorial | Un frame ogni N secondi | `fps=1/N` |
| Analisi di un momento specifico | Frame singolo al timestamp | `-ss T -frames:v 1` |
| Confronto prima/dopo | Due frame a due timestamp noti | due estrazioni `-ss` |
| Massima informazione con minimo rumore | Solo keyframe (I‑frame)[^keyframe] | `select='eq(pict_type,I)'` |
| Rallentatore / debug di un bug visivo | Densità alta (es. 4 fps) su un segmento breve | `-ss A -to B -vf fps=4` |

### 8.3 Limiti onesti del "video via frame"

- **Continuità temporale persa**: estraendo un frame ogni 10 secondi si perdono tutti i micro‑eventi intermedi (un tooltip apparso per 2 secondi, un errore lampeggiante).
- **Audio perso**: l'informazione sonora (una voce che spiega, un suono di errore) non è nei frame. Va affiancata con `whisper` su una traccia estratta:
  ```bash
  ffmpeg -i input.mp4 -vn -acodec pcm_s16le audio.wav
  whisper audio.wav --language it --output_format txt
  ```
- **Volume di token**: 30 frame di un video a 1280×720 sono decine di migliaia di token visivi. Si satura rapidamente la finestra di contesto.

---

<a name="tiling-crop"></a>

## 9. Strategia 5 — Tiling, crop e mosaico (per il dettaglio)

Quando un'immagine è **grande e densa di dettaglio** (uno screenshot di un dashboard complesso, una mappa tecnica, un poster accademico), inviarla intera al modello significa accettare che il vision encoder la ricampioni verso il basso, **perdendo il dettaglio fine**.

Due strategie alternative:

### 9.1 Tiling (suddivisione in tessere)

L'immagine viene suddivisa in una griglia di tessere (es. 3×3 o 4×4), ogni tessera viene inviata separatamente al modello, e le risposte vengono ricomposte.

```python
from PIL import Image
img = Image.open("grande.png")
W, H = img.size
n = 3  # griglia 3x3
for i in range(n):
    for j in range(n):
        tile = img.crop((W*j//n, H*i//n, W*(j+1)//n, H*(i+1)//n))
        tile.save(f"tile-{i}-{j}.png")
```

**Pro**: ogni tessera mantiene la risoluzione nativa, il dettaglio fine è preservato.
**Contro**: si moltiplicano le chiamate al modello (costo e latenza), e il modello perde la **vista d'insieme**.

### 9.2 Crop mirato (ritaglio di un'area d'interesse)

Quando si sa già quale zona interessa (es. "il menu in alto a destra"), si ritaglia solo quella.

```bash
# ImageMagick: ritaglia 400x300 a partire da (x=800, y=200)
magick grande.png -crop 400x300+800+200 +repage area.png
```

**Pro**: massima risoluzione sulla zona d'interesse, una sola chiamata.
**Contro**: richiede di sapere in anticipo dove guardare.

### 9.3 Mosaico (composizione di più immagini)

Quando si vogliono mostrare più frame/immagini in un unico messaggio, si compongono in una griglia.

```bash
# Montaggio 2x2 di quattro frame in una sola immagine
magick montage frame-001.png frame-002.png frame-003.png frame-004.png \
    -tile 2x2 -geometry 640x360+5+5 mosaico.png
```

Utile per confronti prima/dopo o per riassunti video, riduce il numero di chiamate al modello a spese del dettaglio per singola cella.

---

<a name="preprocessing"></a>

## 10. Pre-processing: risoluzione, DPI, formato, peso

La qualità della "vista" del modello si decide in larga parte **prima** dell'invio, in fase di pre‑processing. Una checklist operativa.

### 10.1 Catena tipica di pre-processing

```
SORGENTE  →  DECODE  →  RESIZE  →  FORMATO  →  CODIFICA  →  INVIO
 (.png)     (PIL/im)   (DPI/scale) (PNG/JPG)   (base64)    (API)
```

### 10.2 Tabella delle trasformazioni utili

| Trasformazione | Strumento | Quando serve |
|---|---|---|
| **Ridimensionamento** | `magick convert in.png -resize 1280x in.png` | Immagine troppo grande per il budget del modello |
| **Ricampionamento a DPI fissi** | `pdftoppm -r 200` / PyMuPDF Matrix | Rendering di PDF/Office |
| **Conversione di formato** | `magick convert in.tif out.png` | TIFF/HEIC/BMP → PNG |
| **Ritaglio** | `magick convert in.png -crop WxH+X+Y out.png` | Isolare una zona d'interesse |
| **Conversione in scala di grigi** | `magick convert in.png -colorspace Gray out.png` | Ridurre peso quando il colore è rumore |
| **Aumento del contrasto** | `magick convert in.png -level 10%,90% out.png` | Migliorare leggibilità di testo sbiadito |
| **Binarizzazione** | `magick convert in.png -threshold 50% out.png` | Pre‑OCR su testo stampato |
| **Rotazione / deskew** | `magick convert in.png -deskew 40% out.png` | Raddrizzare scansioni storte |

> 💡 **Anti‑pattern.** Applicare filtri aggressivi (sharpen forte, saturazione
> massima) **peggiora** la resa del vision encoder, perché introduce artefatti
> che il modello interpreta come contenuto. La regola d'oro è: **intervento
> minimo**. Solo se la sorgente è di per sé degradata (scan a basso DPI,
> fotografia sfocata) ha senso un pre‑processing pesante.

---

<a name="vision-encoder"></a>

## 11. Come l'immagine entra nel prompt (vision encoder e patch)

Per parlare con precisione di ciò che "vede" un VLM serve entrare per un momento nel motore. Il flusso interno, semplificato, è:

```
┌──────────────────────────────────────────────────────────────┐
│ IMMAGINE (matrice di pixel HxWxC)                             │
└──────────────────────────────┬───────────────────────────────┘
                               ▼
┌──────────────────────────────────────────────────────────────┐
│ VISION ENCODER (ViT)                                          │
│   • suddivide in patch di P×P pixel (tipicamente 14×14 o 32×32)│
│   • ogni patch → embedding (vettore di N dimensioni)          │
│   • aggiunge positional encoding (dove si trova la patch)     │
└──────────────────────────────┬───────────────────────────────┘
                               ▼
┌──────────────────────────────────────────────────────────────┐
│ PROJECTOR / CONNECTOR                                         │
│   • allinea gli embedding visivi allo spazio dei token testuali│
│   • può comprimere (es. Q‑Former) N patch in M token visivi   │
└──────────────────────────────┬───────────────────────────────┘
                               ▼
┌──────────────────────────────────────────────────────────────┐
│ TRUNK LINGUISTICO (LLM)                                       │
│   riceve la sequenza  [token testuali] + [token visivi]       │
│   e genera il completamento come in un normale LLM            │
└──────────────────────────────────────────────────────────────┘
```

### 11.1 Patch: l'atomo della visione

Una **patch** è un quadratino di pixel (es. 14×14) trattato come una unità. Da un'immagine 448×448 si ottengono quindi 32×32 = 1024 patch, ciascuna diventata un token visivo. Da qui discende una conseguenza importante:

> **La "risoluzione" percepita dal modello è fissata dal numero di patch, non
> dai pixel dell'immagine originale.** Più pixel si concentrano in una patch,
> meno dettaglio vede il modello in quella zona.

### 11.2 Variable‑size e adaptive tiling

I modelli più recenti (Gemini 3, Qwen 3.5/3.6 ad alta risoluzione, Claude Sonnet 5) usano schemi **adattivi**: invece di ricampionare tutto a una griglia fissa, **suddividono l'immagine in tile** e processano ogni tile alla massima risoluzione nativa, poi fondono. Questo permette di leggere testo piccolo in immagini grandi — ma aumenta linearmente il numero di token visivi e quindi il costo.

### 11.3 Posizione e ordine

Le patch mantengono un **positional encoding**[^positional]: il modello sa in quale punto dell'immagine si trova ciascuna. Questo è essenziale per compiti come "leggere da sinistra a destra" o "descrivi la zona in alto a destra". Tuttavia, algoritmi di compressione aggressivi del projector possono **mescolare** informazione spaziale, il che spiega perché certi VLM confondano la posizione di etichette vicine.

---

<a name="token-budget"></a>

## 12. Token budget visivi e finestra di contesto

Ogni patch (o gruppo di patch) consuma un **token** della finestra di contesto del modello. Una immagine, quindi, ha un **costo in token** che può sorprendere.

### 12.1 Ordini di grandezza del costo visivo

| Famiglia di modello | Risoluzione tipica | Token per immagine (ordine di grandezza) |
|---|---|---|
| VLM classico (CLIP‑style fisso) | 336×336 o 224×224 | 200–1 000 |
| VLM ad alta risoluzione (Qwen‑VL, GLM‑4V) | tile adattivi | 1 000–6 000 |
| GPT‑4o | tile adattivi con detail: high | 800–3 000 |
| Gemini 3 Pro | tile adattivi | 250–1 500 |
| Claude Sonnet 5 (vision) | tile adattivi | 1 000–4 000 |

### 12.2 Conseguenze operative

1. **Una decina di immagini ad alta risoluzione saturano facilmente decine di migliaia di token**: occhio al budget complessivo della sessione.
2. **Video via frame**: 30 frame a 1 500 token l'uno = 45 000 token solo di input visivo. È spesso più efficiente estrarre 3–6 frame chiave invece di 30.
3. **Modelli locali con context limitato** (4k–8k): anche una sola immagine ad alta risoluzione può saturare la finestra. Per uso locale, ridimensionare a ~768–1024 pixel di lato.
4. **Costo**: i provider tariffano i token visivi come quelli testuali. Passare immagini "per sicurezza" gonfia la bolletta in modo invisibile.

> 💡 **Euristica.** Se il task può essere risolto con **una** immagine
> ragionevolmente ridimensionata, evitare di inserirne cinque "per essere
> sicuri". La precisione del modello non migliora con la ridondanza, ma il
> costo e il rischio di distrazione sì.

---

<a name="casi-uso"></a>

## 13. Casi d'uso tipici

La "vista" di un agente AI è utile in una rosa precisa di scenari. Vale la pena enumerarli per chiarezza.

| Caso d'uso | Cosa fa l'agente | Tool tipico |
|---|---|---|
| **QA visivo di una web app** | Naviga, cattura screenshot, confronta con atteso, segnala diff | `gstack-qa`, `gstack-browse`, `playwright-cli` |
| **Design review** | Valida coerenza visiva, spaziature, gerarchia tipografica | `gstack-design-review`, `gstack-ios-design-review` |
| **Lettura di manoscritti / moduli** | Trascrive testo manoscritto o stampato degradato | `qwen3.6:35b` via Ollama, GPT‑5.6, Gemini 3 |
| **Analisi di una figura tecnica** | Descrive un diagramma, riconosce componenti | VLM generalista (Claude vision, Gemini) |
| **Estrazione dati da fatture/ricevute** | Riconosce campi strutturati in un modulo | Azure Document Intelligence, Google Document AI, VLM + prompt strutturato |
| **Debugging di UI** | Confronta screenshot di "prima" e "dopo" un fix | Strategia 5 (mosaico) + VLM |
| **Trascrizione di slide / poster** | Legge testo, descrive immagini | `markitdown-ocr` con VLM, MinerU |
| **Riassunto di un video tutorial** | Estrae frame chiave, trascrive audio, sintetizza | `ffmpeg` + `whisper` + VLM (Strategia 4) |
| **Descrizione di diagrammi generati** | Commenta un Excalidraw/Excalimate renderizzato | Skill Excalimate + VLM |
| **Accessibilità (alt‑text[^alttext] automatico)** | Descrive un'immagine per chi non può vederla | VLM con prompt descrittivo |

### 13.1 Esempio concreto: QA visivo di una pagina web

```
Utente: "Verifica che la pagina di login abbia il pulsante 'Accedi'
         visibile e allineato a destra."

Agente:
  1. usa playwright-cli per navigare all'URL
  2. cattura screenshot a 1440x900
  3. passa lo screenshot al VLM con prompt:
     "Descrivi la posizione e l'aspetto del pulsante 'Accedi'.
      È visibile? È allineato a destra?"
  4. legge la risposta, la confronta con l'atteso, segnala esito
```

Questo è esattamente il flusso implementato dalle skill `gstack-qa` e `gstack-design-review`, descritte in [`gstack/`](../gstack/).

---

<a name="vlm-vs-ocr"></a>

## 14. VLM vs OCR engine: quando serve l'uno o l'altro

Per il sottocaso particolare del **testo dentro un'immagine** esiste una via alternativa al VLM puro: l'**OCR engine** specializzato. La scelta dipende da qualità, costo, latenza e natura del contenuto.

| Scenario | Vince | Perché |
|---|---|---|
| PDF scansionato, **stampa pulita**, 100+ pagine, massima velocità | **GLM‑OCR** o **PaddleOCR** | 3–10× più veloci dei VLM generalisti, qualità pari sul testo stampato |
| Manoscritto italiano | **VLM potente** (`qwen3.6:35b` o cloud Gemini 3 / GPT‑5.6) | Capisce contesto e grafia meglio di engine specializzati su stampa |
| Figure, diagrammi, foto da descrivere | **VLM** | L'OCR engine restituisce solo il testo, ignora il contenuto visivo |
| Formule matematiche | **VLM** o engine con modulo dedicato (PaddleOCR PP‑Structure) | Le formule non sono testo lineare |
| Tabella complessa | **PaddleOCR PP‑StructureV3** o **MinerU** o **VLM** | Tabella = griglia, non sequenza |
| Batch notturno locale, costo zero | **OCR engine locale** | Niente token, niente cloud |
| Qualità massima, costo non un problema | **VLM cloud** (GPT‑4o / Gemini) | Ragionamento superiore |
| Modello solo‑testo come backend | **OCR engine** come pre‑processing | Converte l'immagine in testo per un LLM non vision |

Il documento compagno [`come-leggono-i-documenti-gli-agenti.md`](./come-leggono-i-documenti-gli-agenti.md) §6 e §7 entra nel dettaglio degli engine e dei VLM specifici; le due guidesi completano a vicenda.

---

<a name="tabella-fonti"></a>

## 15. Tabella riassuntiva per fonte visiva

Per ogni famiglia di sorgente, cosa funziona, con quale strategia e con quali accortezze.

| Sorgente | `Read` nativo | Pre‑processing | VLM | OCR alternativo | Strategia consigliata |
|---|---|---|---|---|---|
| Foto `.jpg` diretta | ✅ (se modello vision) | resize se > 2048px | ✅ | Tesseract se serve solo testo | `Read` |
| Icona / screenshot `.png` | ✅ | nessuno | ✅ | — | `Read` |
| Scan a basso DPI | ✅ | upscaling leggero + contrasto | ⚠️ | PaddleOCR | OCR se testo, VLM se figura |
| Scan ad alto DPI (300+) | ✅ | nessuno | ✅ | ✅ | VLM per qualità, OCR per velocità |
| Manoscritto | ✅ | deskew, contrasto | ✅ `qwen3.6:35b` | ⚠️ | VLM |
| Screenshot schermo intero | ✅ | crop se dati sensibili | ✅ | — | `Read` dopo crop |
| Screenshot finestra singola | ✅ | nessuno | ✅ | — | `Read` |
| Pagina PDF (rendering) | ⚠️ | render a 200 DPI | ✅ | ✅ | Strategia 3 + VLM o OCR |
| Slide PPTX | ❌ | `libreoffice --headless` → PDF → PNG | ✅ | — | Strategia 3 |
| Diagramma `.drawio` | ❌ (XML grezzo) | `drawio --export` o MCP | ✅ | — | MCP `drawio-skill` o render + VLM |
| Diagramma Excalidraw | ❌ (JSON) | export PNG via app | ✅ | — | Strategia 3 |
| Video `.mp4` | ❌ | `ffmpeg` estrazione frame | ✅ (su frame) | — | Strategia 4 |
| Audio `.mp3` | ❌ | `whisper` → testo | (Gemini nativo) | — | Trascrizione |
| Immagini ad altissima risoluzione | ✅ | tiling o crop | ✅ | ✅ | Strategia 5 |
| Immagine generata da AI (mockup) | ✅ | nessuno | ✅ | — | `Read` |

---

<a name="tabella-strumenti"></a>

## 16. Tabella riassuntiva per strumento

| Strumento | Tipo | Installazione tipica | Quando usarlo |
|---|---|---|---|
| `Read` nativo | Tool del coding agent | incluso | Passare direttamente immagini raster |
| `Add-Type` PowerShell | Script | incluso in Windows 11 | Catturare schermo intero o finestra |
| Win+Shift+S | Snipping Tool | incluso in Windows 11 | Cattura manuale di un'area |
| `pdftoppm` (poppler) | CLI | `winget install poppler` | Renderizzare PDF a PNG |
| `PyMuPDF` (`fitz`) | Libreria Python | `pip install pymupdf` | Render PDF con controllo DPI fine |
| `drawio` CLI | CLI | `winget install drawio` | Esportare `.drawio` in PNG/SVG |
| `magick` (ImageMagick) | CLI | `winget install ImageMagick` | Resize, crop, mosaic, conversione formato |
| `ffmpeg` | CLI | `winget install ffmpeg` | Estrazione frame da video, estrazione audio |
| `whisper` | Libreria / CLI | `pip install openai-whisper` | Trascrizione audio |
| `playwright-cli` | Skill | vedi skill locale | Screenshot di pagine web headless |
| `gstack-browse`, `gstack-qa` | Skill MCP | vedi [`gstack/`](../gstack/) | Loop di QA visivo su web app |
| `officecli` (skill) | CLI | vedi skill locale | Rendering Office → PDF → immagine |
| `markitdown-ocr` | Wrapper | `pipx install markitdown-ocr` | OCR visivo via VLM (page‑as‑image) |
| `glm-ocr` | Modello Ollama | `ollama pull glm-ocr` | OCR specializzato su stampa |
| `qwen3.6:35b` | Modello Ollama | `ollama pull qwen3.6:35b` | VLM locale per manoscritti e figure |

---

<a name="albero-decisione"></a>

## 17. Albero di decisione per l'agente

Quando l'agente (o l'utente) ha qualcosa di "visivo" da far elaborare al modello, questo è l'albero decisionale raccomandato.

```
                ┌── è già un'immagine raster? ────── SI ──→ Read nativo
                │                                  (PNG/JPG ≤ 2048px, modello vision)
                │
                │── è uno screenshot da catturare? ── SI ──→ Snipping Tool / PowerShell
                │                                            → Read (dopo crop se sensibile)
                │
   SORGENTE ────┤── è una pagina PDF? ────────────── SI ──→ Render a 200 DPI (PyMuPDF/pdftoppm)
   VISIVA        │                                          → Read o OCR
                │
                ├── è una slide Office? ──────────── SI ──→ libreoffice --headless → PDF
                │                                          → render → Read
                │
                ├── è un diagramma .drawio? ───────── SI ──→ drawio --export → PNG
                │                                          oppure MCP drawio_get_page (struttura)
                │
                ├── è un video? ───────────────────── SI ──→ ffmpeg: frame chiave + whisper (audio)
                │                                          → Read frame
                │
                ├── è un'immagine troppo grande/densa? SI ─→ tiling o crop mirato
                │                                          → Read per ogni tessera
                │
                └── il modello è solo‑testo? ──────── SI ──→ OCR engine (glm-ocr / PaddleOCR)
                                                            → Read del testo estratto
```

### Regole pratiche

1. **Verificare prima la capability del modello.** Se il backend è solo‑testo (es. DeepSeek base, GLM base), nessuna immagine gli arriverà mai: va fatto OCR prima. Verificare anche la sezione 2 dell'AGENTS.md del runtime.
2. **Privilegiare il tool più semplice.** Il `Read` di un PNG è gratuito e istantaneo; il rendering + OCR è secondi o minuti.
3. **Pensare al budget di token.** Un'immagine vale centinaia o migliaia di token. Più immagini = contesto che si esaurisce.
4. **Sanificare gli screenshot.** Ritagliare o offuscare dati sensibili prima di inviarli a un modello cloud.
5. **Dichiarare i limiti del dettaglio.** Se l'immagine è stata ricampionata (resize, JPG compresso, low DPI), ammettere che il dettaglio fine può essere perso; per uso critico rigenerare l'input a risoluzione più alta.
6. **Per il video, scegliere pochi frame chiave.** Meglio 4 frame ben scelti che 30 frame che saturano la finestra.

---

<a name="cross-reference"></a>

## 18. Cross-reference ai tool del repo

Questo documento è la cornice teorica sull'input visivo. Le guide operative sono nelle altre cartelle:

| Topic | Documento |
|---|---|
| Documento compagno sull'input testuale/non testuale | [`come-leggono-i-documenti-gli-agenti.md`](./come-leggono-i-documenti-gli-agenti.md) |
| Documento compagno sull'output | [`come-scrivono-i-documenti-gli-agenti.md`](./come-scrivono-i-documenti-gli-agenti.md) |
| markitdown + plugin OCR via VLM (page‑as‑image) | [`markitdown/guida-markitdown.md`](../markitdown/guida-markitdown.md) |
| Wrapper OCR batch con VLM | [`markitdown/scripts/markitdown-ocr.py`](../markitdown/scripts/markitdown-ocr.py) |
| PaddleOCR (OCR veloce su GPU, layout, tabelle) | [`ocr-tools/paddle-ocr/README.md`](../ocr-tools/paddle-ocr/README.md) |
| GLM‑OCR (modello OCR specializzato su stampa) | [`ocr-tools/glm-ocr/`](../ocr-tools/glm-ocr/) |
| Confronto PaddleOCR vs MinerU | [`ocr-tools/paddle-ocr/confronto-minerU/CONFRONTO-MINERU-vs-PADDLEOCR.md`](../ocr-tools/paddle-ocr/confronto-minerU/CONFRONTO-MINERU-vs-PADDLEOCR.md) |
| draw.io (lettura ed export di diagrammi) | [`ai-diagrams/drawio/README.md`](../ai-diagrams/drawio/README.md) |
| Excalidraw (export PNG, screenshot del canvas) | [`ai-diagrams/excalidraw/README.md`](../ai-diagrams/excalidraw/README.md) |
| Excalimate (rendering di scene animate in PNG/MP4) | [`ai-diagrams/excalimate/README.md`](../ai-diagrams/excalimate/README.md) |
| Skill gstack per QA visivo su web | [`gstack/`](../gstack/) (`gstack-qa`, `gstack-design-review`, `gstack-browse`) |
| Skill officecli (rendering Office → PDF → immagine) | skill `officecli` installata localmente |
| Skill playwright-cli (screenshot browser headless) | skill `playwright-cli` installata localmente |

---

<a name="limiti"></a>

## 19. Limiti noti e trasparenza metodologica

- **Tool nativi descritti**: il `Read` tool qui descritto è quello di **Claude Code / OpenCode**. Altri coding agent (Cursor, Aider, Cline, Continue) hanno tool simili ma con dettagli diversi (gestione PDF, formati supportati, ricampionamento lato client). Verificare la documentazione del proprio runtime.
- **Modelli citati**: le considerazioni su risoluzione nativa, numero di patch e token budget sono **generali e di ordine di grandezze**. Ogni famiglia di VLM ha scelte progettuali proprie (CLIP, SigLIP[^siglip], Q‑Former, tile adattivi) che cambiano i numeri esatti. Per dettagli verificaci si rimanda ai paper originali (sez. 21).
- **Nessun test sistematico diretto**: in questo laboratorio sono stati **usati** modelli vision (`qwen3.6:35b`, `glm-ocr`, `qwen3.5:9b` via Ollama; Claude 5 vision, Gemini 3, GPT‑5.6 via cloud) nei benchmark documentati in [`markitdown/`](../markitdown/) e [`ocr-tools/`](../ocr-tools/), ma **non è stato eseguito un test controllato** di "cosa vede il modello" al variare di DPI e formato su un set fisso di immagini. Le indicazioni numeriche (es. "200 DPI come punto di equilibrio") sono di buona pratica consolidata, non measurements di questo repo.
- **Non determinismo**: i VLM producono output leggermente diversi tra esecuzioni, anche con seed fissato. Per compiti critici (accessibilità, trascrizione legale) fare mediana di più run e/o controllo a fronte.
- **Allucinazioni visive**: i VLM possono "vedere" testo o oggetti che non ci sono, specialmente in zone sfocate o a basso contrasto. Non considerare la descrizione di un'immagine come un fatto, ma come una **ipotesi** da verificare quando pertinente.
- **Bias e Squilibri**: i vision encoder riflettono i dataset di addestramento. Possono avere prestazioni disuguali su lingue, etnie, contesti culturali. Per compiti sensibili (riconoscimento di persone, interpretazione di segnali stradali non occidentali, modulo etnografici) valutare modelli e prompt con cura.
- **Privacy e dati sensibili**: ogni immagine inviata a un modello cloud lascia il disco locale. Le considerazioni etiche e normative (GDPR, segreto industriale, dati sanitari) **non sono affrontate in profondità** in questo documento: sono responsabilità di chi costruisce il workflow.
- **Evoluzione del panorama**: i modelli vision migliorano rapidamente. Le indicazioni qui (es. "200 DPI", "PNG meglio di JPG per testo") sono aggiornate ad agosto 2026 ma potrebbero essere superate da nuovi schemi adattivi o nuovi encoder.

---

<a name="glossario"></a>

## 20. Glossario

| Termine | Definizione |
|---|---|
| **VLM** | Vision Language Model — LLM multimodale che consuma anche immagini |
| **Multimodale** | Modello che accetta input di natura diversa (testo + immagine + audio + video) |
| **Vision encoder** | Componente del VLM che trasforma un'immagine in una sequenza di vettori; tipicamente un ViT |
| **ViT** | Vision Transformer — architettura transformer applicata alle immagini |
| **Patch** | Blocchetto di pixel (es. 14×14 o 32×32) trattato come unità atomica dal vision encoder |
| **Positional encoding** | Informazione aggiunta agli embedding per preservare la posizione spaziale |
| **Projector / connector** | Modulo che allinea gli embedding visivi allo spazio dei token testuali (MLP, Q‑Former, cross‑attention) |
| **Token visivo** | Token consumato dalla finestra di contesto ma generato da una patch di immagine |
| **DPI** | Dots Per Inch — risoluzione di rendering; OCR e lettura visiva vogliono ≥ 150–200 DPI |
| **Tiling** | Suddivisione di un'immagine grande in tessere più piccole da inviare separatamente |
| **Crop** | Ritaglio di un'area d'interesse da un'immagine più grande |
| **Mosaico** | Composizione di più immagini in una griglia per invio singolo |
| **Keyframe (I‑frame)** | Frame di un video codificato in modo indipendente; massimo dettaglio |
| **OCR** | Optical Character Recognition — riconoscimento di testo da immagine raster |
| **Page‑as‑image** | Pattern che renderizza una pagina (PDF/Office) come bitmap e la invia a un VLM |
| **Allucinazione visiva** | Output del VLM che descrive elementi non presenti nell'immagine |
| **Cold start** | Tempo di caricamento di un modello in RAM/VRAM prima della prima inferenza |

---

<a name="riferimenti"></a>

## 21. Riferimenti

### Modelli vision citati

- [GPT‑5.6](https://platform.openai.com/docs/models) · [Gemini](https://ai.google.dev/gemini-api) · [Claude (Anthropic)](https://www.anthropic.com/claude)
- [GLM‑5.1 (Z.ai)](https://z.ai/) · [Qwen 3.5/3.6](https://github.com/QwenLM/Qwen-VL) · [Llama 4](https://llama.com/)
- [`glm-ocr`](https://ollama.com/library/glm-ocr) · [`qwen3.6`](https://ollama.com/library/qwen3.6) via Ollama

### Tool di rendering e pre-processing

- [PyMuPDF](https://pymupdf.readthedocs.io/) · [poppler (`pdftoppm`)](https://poppler.freedesktop.org/) · [pdfium](https://github.com/bblanchon/pdfium-binaries)
- [ImageMagick](https://imagemagick.org/) · [ffmpeg](https://ffmpeg.org/) · [Pillow (PIL)](https://python-pillow.org/)
- [draw.io CLI](https://github.com/jgraph/drawio-desktop) · guida locale: [`ai-diagrams/drawio/README.md`](../ai-diagrams/drawio/README.md)
- [Playwright](https://playwright.dev/) · [Puppeteer](https://pptr.dev/)

### Tool di acquisizione e QA visivo

- [Snipping Tool (Microsoft)](https://support.microsoft.com/windows/snipping-tool) · [PowerShell `System.Drawing`](https://learn.microsoft.com/dotnet/api/system.drawing)
- Skill locali: `gstack-qa`, `gstack-browse`, `gstack-design-review`, `playwright-cli`, `officecli` — vedi [`gstack/`](../gstack/) e skill installate localmente

### OCR e pipeline ibride (rimando al documento compagno)

- [markitdown (Microsoft)](https://github.com/microsoft/markitdown) · guida locale: [`markitdown/guida-markitdown.md`](../markitdown/guida-markitdown.md)
- [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) · guida locale: [`ocr-tools/paddle-ocr/README.md`](../ocr-tools/paddle-ocr/README.md)
- [MinerU](https://github.com/opendatalab/MinerU) · confronto locale: [`markitdown/confronto-minerU/`](../markitdown/confronto-minerU/)
- [docling (IBM)](https://github.com/DS4SD/docling) · uso locale: [`book-to-skill/guida-book-to-skill.md`](../book-to-skill/guida-book-to-skill.md)
- [whisper (OpenAI)](https://github.com/openai/whisper) · [Tesseract](https://github.com/tesseract-ocr/tesseract)

### Riferimenti tecnici sulla visione nei LLM

- Dosovitskiy et al., *An Image is Worth 16x16 Words: Transformers for Image Recognition at Scale* (ViT, 2020)
- Radford et al., *Learning Transferable Visual Models From Natural Language Supervision* (CLIP, 2021)
- Liu et al., *Visual Instruction Tuning* (LLaVA, 2023)
- Bai et al., *Qwen‑VL: A Versatile Vision‑Language Model* (2023)
- Documentazione dei singoli provider (OpenAI, Google, Anthropic, Z.ai) per i dettagli implementativi dei rispettivi vision encoder

---

<a name="note-termini"></a>

## Note ai termini tecnici

Le note che seguono spiegano, in forma discorsiva e per chi non ha familiarità con l'architettura di LLM e agenti AI, gli acronimi e i termini tecnici usati nel testo. Sono richiamate nel corpo del documento tramite marker numerati.

[^utf8]: UTF‑8 è la codifica universale del testo: ogni lettera, accento o simbolo viene trasformato in una sequenza standardizzata di byte, leggibile su qualsiasi sistema.

[^tokenizer]: Il tokenizer è il programma che spezza il testo in *token*. Le frasi non arrivano al modello come parole intere, ma come sequenze di questi frammenti.

[^token]: Unità simbolica (sotto‑parola) prodotta dal tokenizer e consumata dall'LLM come fosse una "parola" del suo vocabolario interno. È l'atomo di tutto ciò che il modello elabora.

[^vit]: Vision Transformer: architettura che applica alle immagini la stessa idea alla base dei transformer — la famiglia di modelli dietro a tutti gli LLM moderni (GPT, Claude, Gemini, Llama). È il "cervello visivo" della maggior parte dei VLM.

[^clip]: Contrastive Language‑Image Pre‑training: metodo di addestramento che allinea testo e immagini in uno stesso spazio, insegnando al modello che la frase "un gatto" e la foto di un gatto devono stare vicine. È la base di molti vision encoder.

[^embedding]: Vettore numerico (una lista di centinaia o migliaia di numeri) che rappresenta il "significato" di un token o di una porzione di immagine. Elementi simili (due foto di gatti, due sinonimi) hanno embedding simili.

[^patch]: Quadratino di pixel (tipicamente 14×14 o 32×32) in cui l'immagine viene suddivisa prima di essere processata dal vision encoder. Ogni patch diventa un token visivo.

[^projector]: Modulo che "traduce" gli embedding prodotti dal vision encoder nel formato atteso dal trunk linguistico dell'LLM. Senza questo ponte i due sottosistemi non riuscirebbero a parlarsi.

[^mlp]: Multi‑Layer Perceptron: rete neurale classica a strati, usata come modulo semplice per proiettare i vettori visivi nello spazio dei token testuali.

[^qformer]: Q‑Former è un modulo di collegamento introdotto in BLIP‑2: comprime le informazioni visive (centinaia di vettori dal vision encoder) in un piccolo numero di token che il trunk linguistico può elaborare in modo efficiente.

[^crossattention]: Cross‑attention è il meccanismo con cui un blocco della rete "guarda" (calcola l'attenzione su) una sequenza diversa dalla propria. Permette, ad esempio, ai token testuali di guardare le patch dell'immagine.

[^cjk]: CJK è la sigla che indica collettivamente le lingue cinese, giapponese e coreana, che condividono sistemi di scrittura con migliaia di caratteri e pongono sfide specifiche a modelli e OCR.

[^openweights]: "Open weights" indica un modello i cui parametri (i "pesi" della rete) sono pubblicati liberamente e spesso scaricabili per uso locale. Diverso da "open source" in senso stretto, perché il codice di addestramento e i dati possono non essere pubblicati.

[^runtime]: Il runtime è l'ambiente software che fa da tramite tra l'utente, il filesystem e il modello. Claude Code, OpenCode, Cursor sono runtime diversi che espongono tool simili (`Read`, `Write`) con dettagli propri.

[^base64]: Base64 è una codifica che trasforma qualsiasi file binario (immagine, audio) in una lunga stringa di testo. Permette di "incapsulare" un'immagine dentro un messaggio JSON o HTML senza ricorrere a file separati.

[^cli]: Command‑Line Interface: programma che si usa da terminale testuale, digitando comandi, senza interfaccia grafica.

[^mcp]: Model Context Protocol: standard aperto che permette a un agente AI di invocare strumenti esterni (server MCP) come se fossero funzioni del proprio runtime. Permette di estendere le capacità di un agente senza modificare il modello.

[^lossless]: Lossless (senza perdita): il file ricodificato è identico all'originale, byte per byte. Lossy (con perdita): si riduce il peso scartando informazione ritenuta meno importante, introducendo però artefatti visivi.

[^headless]: "Headless" (senza testa) indica un programma che gira senza mostrare finestra grafica e può essere pilotato via script. È la modalità tipica per catturare screenshot automatici di pagine web.

[^fps]: Frames Per Second: numero di fotogrammi al secondo del video. Più alto = movimento più fluido, ma anche più frame da processare per l'analisi.

[^keyframe]: Fotogramma (I‑frame) codificato in modo indipendente, senza riferirsi ai fotogrammi precedenti. In un video compresso offre la massima qualità ed è il punto di partenza naturale per estrarre immagini statiche.

[^e2e]: End‑to‑End: test che simula un intero percorso utente (dal login al risultato finale) invece di verificare una singola funzione isolata.

[^alttext]: Alt‑text (testo alternativo): descrizione testuale di un'immagine, letta dai lettori di schermo per chi non può vederla. Generarla automaticamente è uno dei casi d'uso classici dei VLM.

[^positional]: Positional encoding è l'informazione aggiunta agli embedding per dire al modello dove si trova ciascuna patch o ciascun token. Senza di essa il modello confonderebbe l'ordine delle parole o la posizione degli elementi nell'immagine.

[^siglip]: SigLIP è una variante di CLIP che usa una funzione di perdita sigmoid anziché softmax; è il vision encoder alla base di diversi modelli recenti (es. PaliGemma).

---

*Documento generato il 5 agosto 2026 come cornice teorica sull'input visivo per la cartella `ai-io/`.*
*Si rinvia al compagno [`come-leggono-i-documenti-gli-agenti.md`](./come-leggono-i-documenti-gli-agenti.md) per la trattazione estesa dei formati*
*documentali (PDF, Office, EPUB) e delle pipeline ibride di conversione.*
