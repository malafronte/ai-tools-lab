# Pandoc — guida completa per agenti AI

Questa guida documenta **pandoc**, il convertitore universale di documenti, in ottica di utilizzo da parte di agenti AI (opencode, Claude Code, ecc.): installazione, comandi, utilizzo della CLI, configurazione persistente (defaults file, reference-doc, filtri), integrazione in `AGENTS.md` e in una skill, con sezioni dedicate a tabelle di conversione dettagliate e diagrammi.

> **Stato ambiente corrente**: pandoc **3.9** già installato su Windows in `C:\Users\genna\AppData\Local\Pandoc\pandoc.exe`, build con `+server` e `+lua`.

---

## 1. Cos'è pandoc

Pandoc è un **convertitore universale di documenti** scritto in Haskell. Riceve un documento in un formato, lo converte in un *document model* interno (AST: Abstract Syntax Tree) e lo serializza in qualsiasi formato di output supportato.

**Cosa lo distingue da un editor o da un estrattore:**
- **Non modifica** file Office in-place (per quello esiste officecli).
- **Non estrae solo testo** per gli LLM (per quello esiste MarkItDown).
- **Converte fra decine di formati**, in molte direzioni: Markdown → DOCX, DOCX → Markdown, DOCX → PDF, Markdown → HTML, EPUB → Markdown, CSV → DOCX, e così via.

**Differenza chiave rispetto a MarkItDown e OfficeCLI (in breve):**

| | Pandoc | MarkItDown | OfficeCLI |
|---|---|---|---|
| Finalità | conversione tra formati | lettura per LLM (→ Markdown) | editing nativo OOXML |
| Direzione | bidirezionale (molte coppie) | unidirezionale (tutto → Markdown) | in-place (nessuna conversione) |
| XLSX | ✅ lettura (alpha, nuova in 3.8.3) / ❌ scrittura | ✅ lettura | ✅ lettura e scrittura |

*(Il confronto dettagliato verrà sviluppato nella cartella `ai-office/office`.)*

---

## 2. Installazione

### 2.1 Windows

```powershell
# Opzione 1: installer ufficiale
# Scaricare pandoc-3.x-windows-x86_64.msi da https://github.com/jgm/pandoc/releases

# Opzione 2: winget
winget install --id JohnMacFarlane.Pandoc

# Opzione 3: Chocolatey
choco install pandoc
```

**Nota**: su questo sistema pandoc è già installato in `C:\Users\genna\AppData\Local\Pandoc\pandoc.exe` (installazione utente, senza privilegi admin). Verificare con:

```bash
pandoc --version
# pandoc 3.9
# Features: +server +lua
# Scripting engine: Lua 5.4
```

### 2.2 macOS

```bash
brew install pandoc
```

### 2.3 Linux (Debian/Ubuntu)

```bash
sudo apt install pandoc        # versione spesso datata
# oppure binario statico da GitHub Releases (consigliato)
```

### 2.4 Verifica delle funzionalità della build

```bash
pandoc --version                    # versione e features (+server, +lua, +ffi, +web...)
pandoc --list-input-formats         # formati che può leggere
pandoc --list-output-formats        # formati che può scrivere
pandoc --list-extensions            # estensioni markdown disponibili
pandoc --list-highlight-languages   # linguaggi per l'evidenziazione sintassi
```

> Le features `+server` e `+lua` della build installata abilitano rispettivamente la **modalità server HTTP** (sezione 10) e i **filtri Lua** (sezione 9).

---

## 3. Modello mentale: l'hub di conversione

```
                          ┌─────────────┐
         Markdown ───────►│             │──────► DOCX
         HTML ───────────►│             │──────► PDF
         DOCX ───────────►│   PANDOC    │──────► EPUB
         EPUB ───────────►│  (AST)      │──────► HTML
         LaTeX ──────────►│             │──────► Markdown
         ODT ────────────►│             │──────► PPTX
         CSV ────────────►│             │──────► ODT
         XLSX (lettura) ─►│             │──────► RTF / rst / org / ...
         JSON ───────────►│             │──────► JSON / native
                          └─────────────┘
```

1. Pandoc **legge** il file di input (con l'estensione o `-f` specifica il formato).
2. Costruisce l'**AST** (rappresentazione astratta del documento, indipendente dal formato).
3. **Scrive** il file di output (con l'estensione o `-t` specifica il formato).

Su questa base si innestano tutte le trasformazioni: filtri Lua/JSON che manipolano l'AST, template di output, variabili e metadati, citazioni bibliografiche.

---

## 4. Utilizzo della CLI — comandi di base

### 4.1 Sintassi generale

```bash
pandoc [opzioni] [file di input...]
```

- Se l'input non è specificato, pandoc legge da **stdin**.
- Se l'output non è specificato, scrive su **stdout**.
- Il formato si deduce **dall'estensione** dei file, oppure si forza con `-f`/`-t` (o `--from`/`--to`).

### 4.2 Esempi di conversione base

```bash
# Markdown → DOCX (il caso d'uso più comune)
pandoc report.md -o report.docx

# DOCX → Markdown (per far leggere un documento a un LLM)
pandoc report.docx -t markdown -o report.md

# Markdown → HTML standalone (pagina completa, non frammento)
pandoc report.md -s -o report.html

# Markdown → PDF (serve un motore: vedi sezione 8)
pandoc report.md -o report.pdf --pdf-engine=weasyprint

# Markdown → EPUB (ebook)
pandoc libro.md -o libro.epub

# DOCX → PDF (round-trip completo)
pandoc report.docx -o report.pdf

# CSV → DOCX (tabella in un documento Word)
pandoc dati.csv -o dati.docx

# XLSX → Markdown (lettura stabilità alpha: ogni foglio diventa una tabella)
pandoc budget.xlsx -t markdown -o budget.md

# Input da stdin, output su stdout
echo "# Titolo" | pandoc -f markdown -t html
```

### 4.3 Flag essenziali

| Flag | Significato |
|------|-------------|
| `-f, --from FORMATO` | formato di input (forza, ignora estensione) |
| `-t, --to FORMATO` | formato di output |
| `-o FILE` | file di output (default: stdout) |
| `-s, --standalone` | output "completo" (con header/boilerplate, non frammento) |
| `--toc, --table-of-contents` | genera indice (richiede `-s`) |
| `--toc-depth=N` | profondità dell'indice (default 3) |
| `--number-sections` | numera i capitoli/paragrafi |
| `-M, --metadata KEY=VAL` | metadato (es. `-M title="Report"`) |
| `-V, --variable KEY=VAL` | variabile per template (es. `-V geometry:margin=2cm`) |
| `--metadata-file FILE` | metadati da file YAML |
| `--reference-doc FILE` | modello per output docx/odt/pptx (sezione 7) |
| `--lua-filter FILE` | filtro Lua (sezione 9) |
| `--filter FILE` | filtro JSON esterno |
| `--citeproc` | elabora citazioni e bibliografia (sezione 8.3) |
| `--pdf-engine=ENGINE` | motore per PDF (sezione 8.1) |
| `--resource-path=PATH` | cartelle per risorse (immagini) |
| `--highlight-style=STYLE` | stile di evidenziazione sintassi (es. `tango`, `kate`) |
| `--shift-heading-level-by=N` | alza/abbassa di N i livelli dei titoli |
| `--wrap=auto|none|preserve` | andata a capo nell'output testo |
| `--verbose` | log dettagliato |

### 4.4 Estensioni markdown (sintassi arricchita)

Pandoc implementa il proprio markdown "pandoc" e permette di attivare/disattivare estensioni:

```bash
pandoc nota.md -t docx -f markdown+smart+tex_math_dollars
pandoc nota.md -t docx -f markdown-smart          # toglie le estensioni
```

Estensioni utili: `smart` (virgolette e trattini tipografici), `tex_math_dollars` (formule `$...$`), `footnotes`, `tables`, `citations`, `strikeout`, `superscript`/`subscript`, `task_lists`, `pipe_tables`.

---

## 5. Tabelle dettagliate di conversione

### 5.1 Formati di input supportati (lettura) — verificati con `pandoc --list-input-formats` su questa build (3.9)

| Formato | Estensione tipica | Note |
|---------|-------------------|------|
| `markdown` (+ varianti) | `.md`, `.markdown` | formato nativo; varianti: `commonmark`, `commonmark_x`, `gfm`, `markdown_github`, `markdown_mmd`, `markdown_phpextra`, `markdown_strict` |
| `docx` | `.docx` | Word; legge testo, tabelle, titoli, immagini (estratte in cartella media), note |
| `html` | `.html`, `.htm` | incluso `html5`/`html4` |
| `latex` | `.tex` | LaTeX/TeX |
| `epub` | `.epub` | ebook (epub 2/3) |
| `odt` | `.odt` | OpenDocument Text |
| `rtf` | `.rtf` | Rich Text Format |
| `rst` | `.rst` | reStructuredText |
| `org` | `.org` | Emacs Org-mode |
| `textile` | `.textile` | |
| `mediawiki` | `.wiki` | MediaWiki |
| `docbook` | `.xml` | DocBook |
| `jats` | `.xml` | JATS (articoli scientifici) |
| `ipynb` | `.ipynb` | Jupyter notebook |
| `csv` / `tsv` | `.csv`, `.tsv` | dati tabellari → tabelle |
| **`xlsx`** | `.xlsx` | **stabilità alpha** (nuovo nella **3.8.3**, dic 2025): legge i fogli come tabelle (ogni foglio → una tabella); in pratica fragile su file reali (vedi sezione 14) |
| `json` / `native` | `.json` | AST di pandoc (round-trip senza perdita) |
| `typst` | `.typ` | Typst |
| `asciidoc` | `.adoc` | |
| `djot` | `.djot` | |
| `opml`, `man`, `t2t`, `tikiwiki`, `twiki`, `vimwiki`, `xwiki`, `zimwiki`, `creole`, `fb2`, `haddock`, `mdoc`, `muse`, `pod`, `bits`, `xml` | vari | formati minori |
| `bibtex`, `biblatex`, `ris`, `csljson`, `endnotexml` | `.bib`, `.ris` | **solo bibliografie** (non documenti completi) |

### 5.2 Formati di output supportati (scrittura) — verificati su questa build (3.9)

| Formato | Estensione | Uso tipico |
|---------|-----------|------------|
| `markdown` (e varianti) | `.md` | round-trip, documentazione |
| `html` / `html5` | `.html` | pagine web, condivisione |
| `docx` | `.docx` | **il più usato**: report Word da Markdown |
| `pdf` | `.pdf` | richiede `--pdf-engine` (sezione 8.1) |
| `pptx` | `.pptx` | presentazioni (slide da titoli, con layout predefiniti) |
| `odt` / `opendocument` | `.odt` | alternativa open a Word |
| `epub` / `epub2` / `epub3` | `.epub` | ebook |
| `latex` | `.tex` | pubblicazione scientifica |
| `beamer` | `.tex` | slide LaTeX |
| `revealjs` | `.html` | slide HTML (reveal.js) |
| `dzslides`, `s5`, `slideous`, `slidy` | `.html` | altre engine di slide HTML |
| `rtf` | `.rtf` | compatibilità vecchi editor |
| `rst`, `org`, `textile`, `mediawiki`, `docbook`, `docbook4/5`, `jats` (3 varianti), `tei` | vari | formati tecnici/accademici |
| `ipynb` | `.ipynb` | Jupyter |
| `typst` | `.typ` | Typst |
| `context` | `.tex` | ConTeXt |
| `man` / `ms` / `mdoc` | `.1` ecc. | pagine man Unix |
| `asciidoc`, `asciidoc_legacy`, `asciidoctor` | `.adoc` | |
| `bbcode` (6 varianti) | `.bbcode` | forum |
| `markua` | `.md` | Leanpub |
| `icml` | `.icml` | Adobe InDesign |
| `chunkedhtml` | directory | HTML spezzato in più file |
| `json` / `native` | `.json` | AST (per filtri o round-trip) |
| `ansi` | — | output colorato in terminale |
| `plain` | `.txt` | testo semplice senza formattazione |
| `biblatex`, `bibtex`, `csljson` | `.bib` | solo bibliografie |
| `vimwiki`, `xwiki`, `zimwiki`, `jira`, `haddock`, `opml`, `tikiwiki`, `twiki`, `texinfo`, `fb2`, `muse`, `xml` | vari | formati minori |

### 5.3 Matrice dei percorsi di conversione consigliati

| Da \ A | Markdown | DOCX | PDF | HTML | EPUB | PPTX | XLSX |
|--------|----------|------|-----|------|------|------|------|
| **Markdown** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ |
| **DOCX** | ✅ | ✅ (ri-formatta) | ✅ | ✅ | ✅ | ⚠️ | ❌ |
| **XLSX** | ✅ (sperim.) | ✅ (come tabella) | ✅ | ✅ | ✅ | ❌ | ❌ |
| **HTML** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ |
| **EPUB** | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ |
| **LaTeX** | ✅ | ✅ | ✅ | ✅ | ✅ | ⚠️ | ❌ |
| **CSV/TSV** | ✅ | ✅ | ✅ | ✅ | ⚠️ | ⚠️ | ❌ |
| **JSON (AST)** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ |

Legenda: ✅ supportato e affidabile · ⚠️ possibile ma con limitazioni · ❌ non supportato.

**Attenzione alla colonna XLSX**: pandoc **non scrive** `.xlsx` in nessuna direzione (la voce in `--list-input-formats` copre solo la *lettura*, stabilità alpha — vedi sezione 14 per la verifica). Per produrre file Excel serve openpyxl/xlsxwriter o officecli.

### 5.4 Limiti qualitativi della conversione DOCX

La conversione DOCX ↔ altri formati è **strutturale**, non perfetta:

| Cosa si conserva | Cosa si perde |
|------------------|---------------|
| Titoli, paragrafi, elenchi, tabelle | Formattazione fine (spaziature esatte, layout) |
| Note a piè di pagina, citazioni | Header/footer complessi, filigrane |
| Testo, grassetto/corsivo/monospace | Stili personalizzati (in parte, con reference-doc) |
| Immagini (estratta nei file collegati) | Elementi di disegno avanzati, textbox nidificati |
| Metadati (titolo, autore) | Contenuti non testuali (macro, campi VBA) |

Per **modificare** un DOCX preservando tutto, la via corretta resta officecli (editing DOM); pandoc serve per *convertire*.

---

## 6. Diagrammi — cosa può fare pandoc

### 6.1 Il flusso agente tipico: lettura di un documento per l'LLM

```
┌────────────┐   pandoc file.docx -t markdown   ┌───────────────┐   ┌───────────┐
│ report.docx│ ───────────────────────────────► │ report.md    │──►│ LLM/agente│
└────────────┘                                   └───────────────┘   │ (contesto)│
                                                                     └───────────┘
```

### 6.2 Generazione di documenti Word da Markdown (pipeline di scrittura)

```
┌──────────┐   ┌──────────────────┐   ┌─────────────────┐   ┌──────────┐
│  MD      │──►│  pandoc + filtri │──►│ reference-doc   │──►│  DOCX    │
│ (sorgente│   │  Lua (AST)       │   │ (modello stile) │   │  finale  │
│  di     │   └──────────────────┘   └─────────────────┘   └──────────┘
│ verità) │   --toc --number-sections -M lang=it-IT
└──────────┘
```

### 6.3 Grafo dei formati principali (hub & spoke)

```
                                    ┌──► DOCX ────► (Word)
                                    │
                    ┌──────────────►├──► ODT  ────► (LibreOffice)
                    │               │
  ┌──────┐          │               ├──► PPTX ───► (PowerPoint)
  │  MD  ├──────────┤               │
  └──────┘          │               ├──► PDF  ───► (via motore)
  ┌──────┐          │               │
  │ DOCX ├──────────┤               ├──► EPUB ───► (ebook)
  └──────┘          │               │
  ┌──────┐          │   ┌───────┐   ├──► HTML ───► (web / revealjs slide)
  │  PDF ├──────────┼──►│ PANDOC├───┤
  └──────┘          │   └───────┘   ├──► LaTeX ──► (pubblicazione)
  ┌──────┐          │               │
  │ EPUB ├──────────┤               ├──► RTF/rst/org/...
  └──────┘          │               │
  ┌──────┐          │               └──► JSON (AST) ──► filtri esterni
  │ XLSX ├──────────┤                    │
  └──────┘ (lettura │                    └──► native (round-trip)
   alpha)    │
  ┌──────┐          │
  │ CSV  ├──────────┘
  └──────┘
```

### 6.4 Diagramma di lettura vs scrittura per i formati Office

```
Formato      Leggere (input)          Scrivere (output)
───────      ──────────────           ────────────────
DOCX      ●●●●●●●●●●              ●●●●●●●●●●
ODT       ●●●●●●●●●              ●●●●●●●●●
PPTX      (via docx/epub)         ●●●●●●●●
XLSX      ●●●● (alpha, 3.8.3+)        ○ (non supportato)
CSV       ●●●●●●●●●●              ●●●●●●●●●●
```

- **DOCX**: pieno supporto in entrambe le direzioni — il formato Office principale di pandoc.
- **XLSX**: solo lettura, stabilità alpha (fogli → tabelle), nessuna scrittura.
- **PPTX**: scrittura (da titoli/struttura markdown), lettura indiretta.

### 6.5 Pipeline PDF (con motori)

```
         ┌─────────────┐
         │ pdflatex    │──► PDF (classico, LaTeX)
         │ lualatex    │──► PDF (Unicode, font OpenType)
         │ xelatex     │──► PDF (Unicode, font di sistema)
Markdown ├─┤ typst      │──► PDF (moderno, veloce)
   ─────► │ weasyprint  │──► PDF (HTML/CSS, nessuna installazione LaTeX)
         │ wkhtmltopdf │──► PDF (WebKit)
         │ prince      │──► PDF (commerciale)
         └─────────────┘
```

---

## 7. Configurazione persistente — defaults file

Invece di ripetere decine di flag, si crea un **defaults file YAML** (convenzione: `~/.pandoc/defaults.yaml` o `default-docx.yaml`) e si invoca con `pandoc -d file.yaml`.

### 7.1 Esempio: `~/.pandoc/default-docx.yaml`

```yaml
from: markdown+smart+tex_math_dollars
to: docx
standalone: true
toc: true
toc-depth: 2
number-sections: false
reference-doc: ~/.pandoc/reference-aziendale.docx
highlight-style: tango
metadata:
  lang: it-IT
  author: "AI Agent"
variables:
  # variabili per template (se applicabili)
resource-path:
  - .
  - assets
```

```bash
pandoc -d default-docx.yaml report.md -o report.docx
```

### 7.2 Ordine di precedenza delle opzioni

1. Defaults file (`-d`) → 2. flag da riga di comando (sovrascrivono) → 3. metadati nel documento (front-matter YAML).

Front-matter YAML in cima al Markdown:

```markdown
---
title: "Report trimestrale"
author: "Ufficio Analisi"
date: 2026-08-11
lang: it-IT
---

# Primo capitolo
```

---

## 8. Reference-doc, template, PDF, citazioni

### 8.1 Reference-doc (modello di stile per DOCX/ODT/PPTX)

La chiave per output Word "belli": si genera un modello, lo si personalizza una volta in Word e lo si riusa per tutte le conversioni.

```bash
# 1. Genera il modello con gli stili di default
pandoc -o ~/.pandoc/reference-aziendale.docx --print-default-data-file reference.docx

# 2. Aprire il file in Word, modificare gli stili
#    (Normal, Heading 1..6, Table, First Paragraph, ecc.), salvare

# 3. Usarlo in ogni conversione
pandoc report.md -o report.docx --reference-doc ~/.pandoc/reference-aziendale.docx
```

Per ODT: `--print-default-data-file reference.odt`; per PPTX: `reference.pptx`.

### 8.2 Template e variabili

Ogni formato di output ha un template (per i formati testo); si personalizza:

```bash
pandoc --print-default-template html > mio-template.html
pandoc report.md -o report.html --template mio-template.html -V title-page=true
```

Le variabili si passano con `-V KEY=VAL` o nel defaults file sotto `variables:`.

### 8.3 Motori PDF

```bash
pandoc report.md -o report.pdf --pdf-engine=weasyprint     # consigliato senza LaTeX
pandoc report.md -o report.pdf --pdf-engine=xelatex        # LaTeX classico
pandoc report.md -o report.pdf --pdf-engine=typst          # Typst (veloce)
pandoc report.md -o report.pdf --pdf-engine=wkhtmltopdf    # WebKit
```

> Su Windows senza MiKTeX/TeX Live installati, **weasyprint** (Python: `pip install weasyprint` in venv) o **typst** sono i motori più semplici.

### 8.4 Citazioni e bibliografia (citeproc)

```bash
pandoc articolo.md -o articolo.docx --citeproc \
  --bibliography=refs.bib --csl=apa.csl
```

- `--citeproc` elabora `@citazioni` nel testo e genera la bibliografia.
- Stili: file CSL (APA, Chicago, IEEE, MLA...).
- `--csl` opzionale (default: Chicago author-date).

---

## 9. Filtri Lua e JSON

I filtri manipolano l'**AST** tra la lettura e la scrittura — il modo pandoc di "programmare" trasformazioni.

### 9.1 Filtro Lua (build attuale: `+lua`)

Esempio `~/.pandoc/filtri.lua` — evidenzia in rosso ogni occorrenza di una parola:

```lua
local parola = "TODO"

function Str(el)
  if el.text == parola then
    return pandoc.Span(el, {color = {r=255, g=0, b=0}})
  end
  return el
end
```

```bash
pandoc report.md -o report.docx --lua-filter ~/.pandoc/filtri.lua
```

### 9.2 Filtri JSON (linguaggi esterni)

```bash
pandoc report.md -o report.html --filter mio-filtro.py
```

Il filtro legge l'AST JSON da stdin e restituisce l'AST modificato su stdout.

### 9.3 Round-trip AST per trasformazioni complesse

```bash
pandoc report.docx -t json -o report.json    # estrai AST
# (trasformazioni programmatiche sul JSON...)
pandoc report.json -f json -t docx -o report.docx
```

---

## 10. Modalità server (per integrazione agente/MCP)

La build ha `+server`: pandoc espone un'**API JSON HTTP** su localhost — utile per integrare pandoc come servizio in un agente senza spawnare processi.

```bash
pandoc server                        # serve su http://127.0.0.1:3030
pandoc server --port 8080
```

```bash
# Richiesta di conversione via curl
curl -X POST http://127.0.0.1:3030 -H "Content-Type: application/json" -d '{
  "text": "# Titolo\n\nTesto di prova",
  "from": "markdown",
  "to": "docx",
  "output": "report.docx"
}'
```

Il server valida che i formati richiesti non siano "dangerosi" (non esegue codice arbitrario via filtri a meno di configurazione esplicita) e mantiene lo stato tra chiamate.

---

## 11. Configurazione per agenti (AGENTS.md, skill, MCP)

### 11.1 Blocco da aggiungere ad `AGENTS.md` del progetto

```markdown
## Pandoc (conversione documenti)

Pandoc 3.9 è installato su Windows (`C:\Users\genna\AppData\Local\Pandoc\pandoc.exe`, features `+server +lua`).

Regole d'uso:
- `pandoc <in> -t markdown -o <out>.md` per leggere DOCX (contesto LLM).
- `pandoc <in>.md -o <out>.docx` per generare Word da Markdown.
- Usare il defaults file: `pandoc -d ~/.pandoc/default-docx.yaml <in>.md -o <out>.docx`.
- **Non scrive .xlsx** (solo lettura, stabilità alpha): per Excel usare openpyxl/officecli.
- PDF: usare `--pdf-engine=weasyprint` (nessun LaTeX richiesto).
- Per l'editing di DOCX esistenti (find/replace, formattazione) NON usare pandoc: usare officecli.
- Quando i nomi delle opzioni sono incerti: `pandoc --help` o `man pandoc` (formati: `pandoc --list-input-formats` / `--list-output-formats`).
```

### 11.2 Esempio di skill `pandoc` (da salvare, es. `~/.config/opencode/skills/pandoc/SKILL.md` o `.agents/skills/pandoc/SKILL.md`)

```markdown
---
name: pandoc
description: Convert documents between formats (Markdown, DOCX, HTML, PDF, EPUB, ODT, PPTX, CSV...) using pandoc. Use when the user wants to convert a document, generate DOCX/PDF/HTML from Markdown, or read a DOCX as Markdown for LLM context.
---

# pandoc

Universal document converter (installed: pandoc 3.9, +server +lua).

## Conversion direction

- `pandoc file.docx -t markdown -o file.md`   # read DOCX for LLM
- `pandoc file.md -o file.docx`               # generate Word
- `pandoc file.md -o file.pdf --pdf-engine=weasyprint`
- `pandoc file.xlsx -t markdown -o file.md`   # xlsx reading (alpha, fragile)
- NEVER write .xlsx: pandoc has no xlsx writer.

## Conventions

- `-s/--standalone` + `--toc` for complete documents.
- Style: `--reference-doc ~/.pandoc/reference-aziendale.docx`.
- Defaults: `pandoc -d ~/.pandoc/default-docx.yaml ...` when available.
- Filters: `--lua-filter file.lua` (Lua 5.4 supported).
- Check formats: `pandoc --list-input-formats` / `pandoc --list-output-formats`.
```

### 11.3 Opzioni MCP

| Opzione | Descrizione |
|---------|-------------|
| **Server HTTP nativo** | `pandoc server` — API JSON su localhost (sezione 10); nessuna dipendenza |
| **pandoc-mcp (community)** | server MCP che espone i comandi pandoc come tool strutturati per agenti MCP |
| **Wrapper skill/CLI** | la via più semplice in questo ambiente: chiamare il binario direttamente (già configurato, nessun setup) |

Per questo ambiente la scelta consigliata è **CLI diretta** (già installata) più eventualmente un defaults file; il server HTTP è utile se si vuole uno stato persistente tra conversioni.

### 11.4 Checklist di configurazione consigliata

```bash
# 1. Verifica installazione
pandoc --version

# 2. Genera il reference-doc e personalizzalo in Word
pandoc -o ~/.pandoc/reference-aziendale.docx --print-default-data-file reference.docx

# 3. Crea il defaults file (sezione 7.1)
#    ~/.pandoc/default-docx.yaml

# 4. (Opzionale) filtri Lua
#    ~/.pandoc/filtri.lua

# 5. (Opzionale) server per agenti
#    pandoc server --port 3030

# 6. Documenta le regole in AGENTS.md (sezione 11.1)
```

---

## 12. Cheat sheet rapido

```bash
# Conversioni essenziali
pandoc report.md -o report.docx                            # MD → Word
pandoc report.docx -t markdown -o report.md                # Word → MD (LLM)
pandoc report.md -s -o report.html                         # MD → HTML completo
pandoc report.md -o report.pdf --pdf-engine=weasyprint     # MD → PDF
pandoc report.docx -o report.pdf                           # Word → PDF
pandoc budget.xlsx -t markdown -o budget.md                # Excel → MD (sperim.)
pandoc dati.csv -o dati.docx                               # CSV → Word
pandoc libro.md -o libro.epub                              # MD → ebook
pandoc note.md -o slides.pptx                              # MD → PowerPoint
pandoc note.md -t revealjs -s -o slides.html               # MD → slide HTML

# Opzioni ricorrenti
pandoc -d ~/.pandoc/default-docx.yaml report.md -o report.docx
pandoc report.md -o report.docx --reference-doc ~/.pandoc/reference-aziendale.docx
pandoc articolo.md -o articolo.docx --citeproc --bibliography=refs.bib --csl=apa.csl
pandoc report.md -o report.docx --lua-filter ~/.pandoc/filtri.lua

# Ispezione
pandoc --list-input-formats
pandoc --list-output-formats
pandoc --print-default-data-file reference.docx > reference.docx
pandoc --print-default-template html
```

---

## 13. Limiti e regole d'oro

| Limite | Conseguenza pratica |
|--------|---------------------|
| **Nessun writer XLSX** | Excel si produce con openpyxl/xlsxwriter/officecli |
| Lettura XLSX **stabilità alpha** (nuova in 3.8.3) | tabelle semplici sì (a volte); in pratica fallisce su file reali (vedi sezione 14) |
| Conversione DOCX **strutturale** | formattazione fine non garantita (usare reference-doc) |
| **Non è un editor** | modifiche in-place a file esistenti → officecli |
| PDF richiede motore | senza LaTeX: weasyprint o typst |
| `-o` senza estensione riconosciuta | serve `-t` esplicito |
| Immagini nei DOCX convertiti | salvate in cartella `media/` accanto all'output (flag `--extract-media=DIR` per controllarla) |

**Regole d'oro per un agente:**
1. Se il formato non è certo, chiedere a pandoc stesso: `pandoc --list-input-formats` / `--list-output-formats`.
2. Sempre `-s` + `--toc` per documenti completi.
3. Personalizzare lo stile una sola volta nel reference-doc, poi riusarlo.
4. Per Excel in uscita e per l'editing di Office: usare gli altri strumenti (openpyxl, officecli), non pandoc.
5. Verificare il risultato con un round-trip: `pandoc out.docx -t markdown | head`.

---

## 14. Verifica online delle limitazioni (fonti primarie)

Le limitazioni documentate in questa guida sono state **verificate sulle fonti ufficiali** (giugno 2026), non solo per test locale. Esiti per ciascuna limitazione:

| # | Limitazione (dal test locale) | Esito | Fonte primaria |
|---|-------------------------------|-------|----------------|
| 1 | **Nessun writer XLSX** — pandoc non scrive mai `.xlsx` | ✅ **CONFERMATA** | [Manuale ufficiale](https://pandoc.org/MANUAL.html): `xlsx` compare solo nell'elenco dei formati di **input** (`--from`), mai in quello di output; [changelog](https://github.com/jgm/pandoc/blob/main/changelog.md): "Add `xlsx` (Microsoft Excel) **as an input format**" |
| 2 | **Reader XLSX fragile** — fallisce su file reali (officecli e openpyxl) | ✅ **CONFERMATA** | Sorgente ufficiale [Text/Pandoc/Readers/Xlsx.hs](https://github.com/jgm/pandoc/blob/main/src/Text/Pandoc/Readers/Xlsx.hs): header del modulo dichiara **`Stability: alpha`** (idem in `Xlsx/Parse.hs`) |
| 3 | **Reader XLSX recente** — aggiunto di recente | ✅ **CONFERMATA (con correzione)** | Changelog: il reader XLSX è stato aggiunto nella **pandoc 3.8.3 (2025-12-01)** da Anton Antich (PR [#11283](https://github.com/jgm/pandoc/pull/11283), [#11287](https://github.com/jgm/pandoc/issues/11287)). *Nota: la prima versione di questa guida indicava "dal 3.7": errato, corretto a 3.8.3* |
| 4 | **Errori concreti su file reali** (BOM `\65279` su file officecli; `Entry not found: xl//xl/worksheets/sheet1.xml` su file openpyxl) | ⚠️ **COERENTI** | Il parser usa `Text.Pandoc.XML.Light` (xml-light), che non tollera il BOM nei part XML; la risoluzione dei path dei part (via rels) è la parte più fragile di un reader alpha. Nessuna issue GitHub aperta specifica al momento della verifica, ma la fragilità è coerente con lo stato alpha ufficiale |
| 5 | **CSV: solo separatore virgola** (file con `;` → una colonna) | ✅ **CONFERMATA** | Il reader CSV di pandoc segue [RFC 4180](https://tools.ietf.org/html/rfc4180) (virgola); nessuna opzione per delimitatori alternativi nel reader CSV |
| 6 | (Limite di qualità) conversione DOCX strutturale | ✅ CONFERMATA per natura | Manuale: la conversione DOCX è "round-trip" strutturale; l'uso del `--reference-doc` è la via documentata per il controllo degli stili |

**Nota su MarkItDown** (limiti verificati con le fonti di Microsoft, sviluppati nel confronto in `ai-office/office`):
- **Non calcola le formule XLSX**: il converter usa `pd.read_excel(engine="openpyxl")` e serializza con `to_html(index=False)` — legge solo i valori salvati nel file, nessun calcolo ([`_xlsx_converter.py`](https://github.com/microsoft/markitdown/blob/main/packages/markitdown/src/markitdown/converters/_xlsx_converter.py)).
- **PDF via pdfminer**: estrazione testuale semplice (`pdfminer.high_level.extract_text`, fallback pdfplumber), senza analisi di layout ([`_pdf_converter.py`](https://github.com/microsoft/markitdown/blob/main/packages/markitdown/src/markitdown/converters/_pdf_converter.py)); il [README ufficiale](https://github.com/microsoft/markitdown) avverte che l'output "may not be the best option for high-fidelity document conversions".
- **CSV solo virgola**: `csv.reader` di Python con delimitatore di default ([`_csv_converter.py`](https://github.com/microsoft/markitdown/blob/main/packages/markitdown/src/markitdown/converters/_csv_converter.py)).
- **Formati supportati**: PDF, PowerPoint, Word, Excel, immagini (EXIF+OCR), audio, HTML, CSV/JSON/XML, ZIP, YouTube, EPUB ([README](https://github.com/microsoft/markitdown)).

---

## 15. Quando usare pandoc, quando MarkItDown, quando officecli

### 14.1 Panoramica dei tre strumenti

| | **Pandoc** | **MarkItDown** (Microsoft) | **OfficeCLI** |
|---|---|---|---|
| Tipo | convertitore universale | estrattore/lettore per LLM | editor nativo OOXML |
| Direzione | bidirezionale tra decine di formati | unidirezionale: qualsiasi file → Markdown | nessuna: modifica in-place |
| Formati di destinazione | md, docx, pdf, html, epub, latex, pptx, odt, rtf... | solo Markdown | docx/xlsx/pptx (più export html/png/pdf) |
| Fattore distintivo | fedeltà *strutturale* tra formati | **onnivoro**: legge anche immagini (OCR), audio (trascrizione), zip | fedeltà *assoluta* al file Office originale |
| XLSX | lettura (sperim.) / nessuna scrittura | lettura (fogli → tabelle md) | lettura e scrittura complete |
| Costo di setup | binario singolo | `pip install markitdown` (venv) | binario singolo |

### 14.2 Albero decisionale

```
Domanda iniziale: cosa deve fare l'agente col documento?

│
├──► DEVE LEGGERE/INGERIRE contenuto (soprattutto a volume)?
│     └──► MARKITDOWN
│          · qualsiasi file → Markdown per contesto LLM/RAG
│          · pdf, immagini (OCR), audio (trascrizione), docx, xlsx, pptx, zip
│          · la fedeltà al file originale non serve: basta il contenuto
│          (Per un singolo DOCX semplice va bene anche pandoc, ma
│           markitdown copre molto di più: pdf, immagini, audio)
│
├──► DEVE CONVERTIRE tra formati (MD→DOCX, DOCX→PDF, MD→HTML...)?
│     └──► PANDOC
│          · produrre un documento "deliverable" da una sorgente testuale
│          · stile controllato (reference-doc), citazioni, TOC, filtri
│          · round-trip DOCX ↔ Markdown
│          (Ma NON per: scrivere xlsx, editare file esistenti)
│
└──► DEVE CREARE/MODIFICARE un file OFFICE preservandolo?
      └──► OFFICECLI
           · find/replace, formattazione, tabelle, grafici, pivot
           · batch atomici, watch interattivo, revisioni tracciate
           · è l'unico dei tre che può scrivere XLSX
```

### 14.3 Criteri dettagliati per scenario

| Scenario | Strumento | Perché |
|----------|-----------|--------|
| Ingerire un PDF, un'immagine o un audio nel contesto dell'agente | **MarkItDown** | gli altri due non leggono questi formati |
| Indicizzare molti file (RAG, ricerca) | **MarkItDown** | output uniforme Markdown, pensato per volume |
| Leggere un singolo DOCX per farne un riassunto | MarkItDown (o pandoc) | entrambi vanno bene; markitdown più semplice, pandoc più fedele con `-t markdown` |
| Generare un report Word ben formattato da Markdown | **Pandoc** | `--reference-doc`, `--toc`, `--citeproc` |
| Convertire DOCX → PDF/HTML/EPUB per distribuzione | **Pandoc** | unico dei tre con writer PDF/EPUB |
| Modificare un DOCX esistente senza perdere formattazione | **OfficeCLI** | editing DOM a livello run/paragrafo |
| Trovare e sostituire testo in 10 contratti | **OfficeCLI** | `set / --find --replace`, batch, revisioni tracciate |
| Creare o modificare un foglio Excel (formule, pivot, stili) | **OfficeCLI** | unico che scrive XLSX |
| Aggiungere un grafico o una pivot a un workbook | **OfficeCLI** | `add --type chart/pivottable` |
| Generare un XLSX da dati | **OfficeCLI** (o openpyxl) | pandoc e markitdown non scrivono xlsx |
| Produrre slide PowerPoint da una struttura | **Pandoc** | `pandoc note.md -o slides.pptx` / `-t revealjs` |
| Ritoccare una presentazione esistente | **OfficeCLI** | editing shape/slide con watch |
| Analizzare dati di un foglio (aggregazioni, statistiche) | **MarkItDown** + pandas | markitdown per l'estrazione, pandas per l'analisi |
| Conversione di massa di documenti legacy (rtf, doc, odt → docx) | **Pandoc** | `-f rtf -t docx`; per `.doc` legacy serve plugin/LibreOffice |

### 14.4 Workflow combinati tipici (i tre si usano insieme)

```
 1) INGESTIONE → RAGIONE → PRODUZIONE
    ┌───────────────┐   ┌───────────┐   ┌──────────────┐
    │ MarkItDown    │   │ LLM/agente│   │ Pandoc       │
    │ pdf+docx+xlsx │──►│ analizza  │──►│ md → docx    │
    │ → markdown    │   │ scrive md │   │ (styled, toc)│
    └───────────────┘   └───────────┘   └──────────────┘

 2) EDIZIONE DI FILE ESISTENTI
    ┌───────────────────────────────────┐
    │ OfficeCLI: get/query → set/batch  │  (nessuna conversione,
    │ watch per verifica visiva         │   il file resta nativo)
    └───────────────────────────────────┘

 3) ROUND-TRIP
    docx ──pandoc──► md ──(LLM elabora)──► md ──pandoc──► docx (con reference-doc)
    (per modifiche di contenuto "scritte" su un documento nuovo,
     non per modifiche chirurgiche su quello esistente)

 4) DATI → DOCUMENTO
    xlsx ──markitdown──► tabelle md ──pandoc──► docx finale
```

**Regola pratica:**
- *Leggere* → **MarkItDown** (onnivoro) o pandoc (fedele, testuale).
- *Convertire* → **Pandoc** (unico con PDF/EPUB/HTML e writer DOCX stilizzato).
- *Scrivere/modificare Office* → **OfficeCLI** (unico che scrive XLSX e edita senza perdite).
- Nei flussi reali di un agente si usano in **catena**: markitdown in ingresso, pandoc in uscita, officecli per gli interventi chirurgici sui file Office.

---

## 16. Prossimo passo

Il confronto approfondito tra **pandoc**, **MarkItDown** e **officecli** (con casi d'uso esercitati sul file system e matrice di scelta estesa) sarà sviluppato nella cartella `ai-office/office`, accanto alla guida degli strumenti per DOCX/XLSX.
