# Report di elaborazione batch anydoc — 1 settembre 2026

> **anydoc**: 0.2.4 (CLI globale via `npm install -g @firecrawl/anydoc`, binario Rust nativo — nessun runtime)
> **Skill agent**: `convert-documents-to-markdown` (firecrawl/anydoc) installata per Claude Code, OpenCode e Codex
> **Hardware**: AMD Ryzen 7 8845HS, 62 GB RAM, NVIDIA RTX 4060 Laptop (8 GB VRAM) — identico al batch markitdown
> **Corpus**: gli stessi 4 documenti di prova di `markitdown/input/` e del benchmark MinerU (`malafronte/mineru-lab`), copiati in [`input/`](../../input/) per confronto diretto

---

## Documenti elaborati

| # | File | Dimensione | Tipologia | Comportamento atteso |
|---|---|---|---|---|
| 01 | `01-scanned-doc.pdf` | 22,9 MB | Scansione (senza text layer), 22 pagine | ❌ `NeedsOcr` → exit 3 (fail-fast) |
| 02 | `02-structured-pdf-with images-and-tables.pdf` | 1,9 MB | PDF digitale con immagini e tabelle (AI Index 2026), 10 pagine | ✅ conversione locale |
| 03 | `03-structured-word-with-images.docx` | 19,2 MB | Word con 68 immagini (Godot Engine, C#, it) | ✅ conversione locale |
| 04 | `04-handwritten-italian-scanned-doc.pdf` | 2,1 MB | Manoscritto italiano scansionato, 4 pagine | ❌ `NeedsOcr` → exit 3 (fail-fast) |

---

## Tempi di elaborazione (conversioni BASE, CLI anydoc)

Tempi misurati con `Measure-Command`, includono lo spawn del processo; i valori warm
sono stabili (3 ripetizioni sul file 02: 1.093 / 1.027 / 1.024 ms).

| # | File | Tempo (s) | Byte output | Esito |
|---|---|---|---|---|
| 01 | `01-scanned-doc.pdf` | **0,22 s** | 0 | ❌ exit 3 — `anydoc: all 22 pages need OCR` |
| 02 | `02-structured-pdf...pdf` | **1,02 s** | 15.822 | ✅ Testo del text layer estratto, gerarchia titoli preservata |
| 03 | `03-structured-word...docx` | **0,22 s** | 55.715 | ✅ Parsing DOCX nativo, sommario/struttura/codice preservati |
| 04 | `04-handwritten...pdf` | **0,11 s** | 0 | ❌ exit 3 — `anydoc: all 4 pages need OCR` |
| | **Totale base** | **1,6 s** | | vs **16,7 s** di markitdown base (~10×) |

---

## Test funzionali (tutti eseguiti e validati)

| Test | Comando | Risultato |
|---|---|---|
| stdin binario (DOCX senza estensione di aiuto) | `cmd.exe /c "anydoc - < file.docx"` | ✅ exit 0, 55.715 byte — **identico** alla conversione via file (formato rilevato dai byte) |
| stdin CSV da pipe PowerShell | `"a,b`n1,2,3" \| anydoc - --format csv` | ✅ tabella GFM su stdout (CSV da stdin richiede `--format csv`: nessuna firma binaria) |
| **Detection dal contenuto** | DOCX rinominato `falso.pdf` → `anydoc falso.pdf` | ✅ exit 0, 55.715 byte — output **identico** al file vero (stesso SHA-256): il formato è letto dai byte, non dall'estensione |
| File inesistente | `anydoc non-esiste.docx` | ✅ exit 1 — `anydoc: io error: The system cannot find the file specified. (os error 2)` |
| Opzione sconosciuta | `anydoc file.docx --pippo` | ✅ exit 2 — `unknown option '--pippo' (see anydoc --help)` |
| Formato invalido | `anydoc file.docx --format xyz` | ✅ exit 2 — elenca i formati validi |
| Pipe binaria PowerShell | `Get-Content -Raw file.docx \| anydoc -` | ❌ exit 1 — rifiuto **pulito e azionabile**: `unsupported input: unrecognized file content: name the format explicitly` (lo stream è corrotto dalla pipe PS, come da guida markitdown §6.5; anydoc però lo rileva e non produce output silenziosamente sbagliato) |
| OCR hosted keyless | `anydoc 04-...pdf --ocr hosted` | ❌ exit 1 — blocco anti-abuse Firecrawl su questo IP (vedi sotto) |

## OCR hosted (`--ocr hosted`) — finding trasparente

Il manoscritto (2,1 MB) inviato a Firecrawl Parse **senza API key** risponde in 0,8 s con:

```text
anydoc: Firecrawl Parse: Unfortunately, your IP address looks suspicious, so
Firecrawl can't be used without an API key from here. Sign up for a free API
key at https://firecrawl.dev for 1000 credits and higher rate limits for free.
```

- Il README dichiara "No signup needed": **su questo IP il percorso keyless è bloccato**
  dall'anti-abuse di Firecrawl. Per usare `--ocr hosted` serve `FIRECRAWL_API_KEY`
  (gratuita, 1.000 crediti) via `--api-key` o variabile d'ambiente.
- **Non testabile end-to-end in questa sessione**: nessuna chiave disponibile sulla
  macchina (verificati env User/Machine e config della CLI firecrawl). Da ripetere
  con una chiave — la meccanica (rifiuto `NeedsOcr` → invio Parse) è comunque
  verificata fino al gate di autenticazione.
- Nota privacy: con `--ocr hosted` **tutto il documento** che richiede OCR lascia la
  macchina (Parse non ha selezione pagine). Il corpus 01 (22,9 MB, libro di tedesco)
  non è stato inviato proprio per questo: un caricamento di 23 MB keyless non era
  né opportuno né garantito dai limiti.

---

## Confronto diretto con markitdown (stesso corpus, stesse misure)

Dati markitdown da [`markitdown/output/batch-2026-07-30/REPORT-elaborazione.md`](../../markitdown/output/batch-2026-07-30/REPORT-elaborazione.md).

### Conversioni base

| # | File | anydoc 0.2.4 | markitdown 0.1.6 base | Rapporto |
|---|---|---|---|---|
| 01 | scansione | **exit 3 in 0,22 s** (fail-fast chiaro) | 2,3 s → **4 byte vuoti** | anydoc non mente: se non c'è testo non produce nulla, e dice perché |
| 02 | PDF digitale | **1,02 s**, 15.822 B | 4,9 s, 18.472 B | ~4,8× più veloce |
| 03 | DOCX | **0,22 s**, 55.715 B | 7,0 s, 65.395 B | ~31× più veloce |
| 04 | manoscritto | **exit 3 in 0,11 s** (fail-fast chiaro) | 2,5 s → **1.477 B di spazzatura** (layer OCR residuo degradato) | anydoc non produce output fuorviante |

### Qualità dell'output base (02 e 03)

- **02 (PDF)**: anydoc preserva la gerarchia dei titoli (`#`, `###`) e restituisce
  **zero artefatti `(cid:…)`** (markitdown: 31 righe con `(cid:`) — i glifi non
  mappati del text layer diventano spazio invece di rumore. Entrambi ereditano dal
  text layer le legature perse (`di erentiator`): difetto della sorgente, non dei tool.
  Tabelle: 51 righe di tabella (anydoc) vs 57 (markitdown) — differenza nella resa
  delle celle unite, senza perdita di contenuto rilevata a campione.
- **03 (DOCX)**: entrambi preservano sommario, titoli gerarchici, codice C#, URL.
  Differenza netta sulle **68 immagini**: markitdown le incorpora come
  `![alt](data:image/png;base64,…)` (output gonfio: 65 KB), anydoc le rende come
  **testo alt** nel Markdown e tiene i byte grezzi solo sul modello documentale
  dell'API (`to_document()`), non nella CLI. Markdown più pulito e leggero per
  LLM/pipeline; chi serve i byte delle immagini usa l'API Node/Python, non la CLI.
- **Encoding verificato al byte**: le lettere accentate italiane (`è`, `più`) sono
  corrette sia in anydoc sia in markitdown (U+00E8 verificato in output e nel
  `word/document.xml` sorgente — il `�` visibile in certe console è un artefatto
  del terminale, non dei file).

### OCR — due filosofie opposte

| | anydoc | markitdown-ocr |
|---|---|---|
| Dove gira l'OCR | **Cloud** (Firecrawl Parse), opt-in `--ocr hosted` | **Locale** (Ollama: `glm-ocr`, `qwen3.6:35b`) |
| Setup | zero (serve solo la API key se l'IP è flaggato) | plugin + wrapper + modelli Ollama |
| Privacy | il documento esce dalla macchina (intero) | tutto in locale |
| Esito su questo corpus | non testabile end-to-end (IP flaggato, vedi sopra) | 01: 3,8 min con `glm-ocr` · 04: 4,9 min con `qwen3.6:35b` |
| Fail-fast sulle scansioni | ✅ esplicito (exit 3, elenco pagine) | ⚠️ silenzioso (file vuoto/spazzatura) |

**Verdetto operativo per questo laboratorio**: anydoc è lo strumento corretto per
**tutte le conversioni base** (10× più veloce, fail-fast onesto, markdown più pulito);
markitdown-ocr resta lo strumento per l'**OCR locale a privacy-first**. Complementari,
non in competizione: in pipeline si usa anydoc e si cattura l'exit 3 per deviare le
scansioni al percorso OCR (locale con markitdown-ocr, o cloud con `--ocr hosted`
+ API key).

---

## Comandi esatti per replicare i test

> PowerShell 7+ su Windows 11, dalla root del repo `ai-tools-lab`.

```powershell
$in  = "C:\Users\genna\source\repos\ai-tools-lab\anydoc\input"
$out = "C:\Users\genna\source\repos\ai-tools-lab\anydoc\output\batch-2026-09-01"

# Base: 02 e 03 (PDF digitale e DOCX)
anydoc "$in\02-structured-pdf-with images-and-tables.pdf" -o "$out\02-structured-pdf.md"
anydoc "$in\03-structured-word-with-images.docx"          -o "$out\03-structured-word.md"

# Fail-fast sulle scansioni (exit 3, nessun output)
anydoc "$in\01-scanned-doc.pdf"                          # -> all 22 pages need OCR
anydoc "$in\04-handwritten-italian-scanned-doc.pdf"      # -> all 4 pages need OCR

# stdin binario: SOLO con cmd.exe esplicito (durante i test `cmd` era shadowed
# da command-code, disinstallato in giornata — vedi guida §8)
C:\Windows\system32\cmd.exe /c "anydoc - < ""$in\03-structured-word-with-images.docx"""

# OCR hosted (richiede FIRECRAWL_API_KEY su IP flaggati)
anydoc "$in\04-handwritten-italian-scanned-doc.pdf" --ocr hosted -o "$out\04-hosted.md"

# Batch con tempi
Get-ChildItem "$in\*" -File | ForEach-Object {
  $t = Measure-Command { anydoc $_.FullName -o "$out\$($_.BaseName.Substring(0,2)).md" 2>$null }
  "{0}  exit={1}  {2} ms" -f $_.Name, $LASTEXITCODE, [math]::Round($t.TotalMilliseconds)
}
```

---

## Struttura degli output

```text
anydoc/output/batch-2026-09-01/
├── 02-structured-pdf.md                 (15.822 byte — text layer, gerarchia titoli)
├── 03-structured-word.md                (55.715 byte — parsing DOCX nativo)
├── 08-detection-docx-come-pdf.md        (55.715 byte — prova detection: identico per hash al 03)
├── stdin-docx-cmd.md                    (55.715 byte — prova stdin via cmd.exe: identico al 03)
└── REPORT-elaborazione.md               (questo file)
```

## Osservazioni

- **Fail-fast è la feature**: exit code distinti (0/1/2/3) e messaggi per motivo.
  In pipeline basta `if ($LASTEXITCODE -eq 3) { … }` per instradare le scansioni
  all'OCR. markitdown base invece produce file quasi vuoti o spazzatura senza
  alcun segnale.
- **Velocità**: totale base 1,6 s vs 16,7 s (~10×). Coerente col benchmark
  ufficiale (mediana 4,4 ms/documento escluso lo spawn; qui ~200–1.000 ms con spawn).
- **Nessuna dipendenza**: binario Rust nativo, niente Python/venv/pipx da mantenere.
- **Limite strutturale**: zero OCR locale. Se il documento è una scansione, anydoc
  da solo non basta: serve markitdown-ocr (locale) o `--ocr hosted` (cloud, qui
  bloccato keyless dall'anti-abuse IP).
- **Immagini**: nella CLI diventano testo alt; i byte grezzi si recuperano solo via
  API Node/Python (`toDocument`). Per extract di immagini usare l'API o un altro tool.
