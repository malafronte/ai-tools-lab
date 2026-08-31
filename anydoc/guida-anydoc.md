# anydoc — Guida all'uso (CLI Rust + OCR hosted + skill agent)

> **Guida personale per installare, aggiornare e usare `anydoc` come tool da
> shell su Windows, più la skill agent per Claude Code / OpenCode / Codex.
> Tutti i comandi sono stati testati sui quattro file di prova in
> `anydoc/input/` (stesso corpus di `markitdown/` e del benchmark MinerU).**

Piattaforma: **Windows 11** · Shell: **PowerShell 7 / CMD** · Node: **fnm + npm** (solo per l'installazione)

Repo ufficiale: [github.com/firecrawl/anydoc](https://github.com/firecrawl/anydoc)
Versione in uso: **anydoc 0.2.4** (`@firecrawl/anydoc` su npm) · Licenza: **MIT**

<a name="indice"></a>

1. [Cos'è](#cosè)
2. [Installazione (CLI + skill agent)](#installazione)
3. [Aggiornamento](#aggiornamento)
4. [Come funziona (e perché è diverso da markitdown)](#come-funziona)
5. [Casi d'uso per il trattamento dei documenti](#casi-duso)
6. [Comandi testati](#comandi-testati)
7. [I quattro file di prova: risultati e metriche](#risultati)
8. [Troubleshooting](#troubleshooting)
9. [Risorse](#risorse)

---

<a name="cosè"></a>

## 1. Cos'è

`anydoc` è un convertitore **documenti → Markdown** sviluppato da **Firecrawl**:
binario **Rust nativo** (nessun runtime, nessuna dipendenza), con binding per
Node.js, Python e browser (WASM). Converte Word, PowerPoint, Excel,
OpenDocument, RTF, EPUB, CSV e PDF in **GitHub-Flavored Markdown** pulito,
pensato per LLM, pipeline di indicizzazione e agenti AI. Mediana dichiarata:
**sotto i 5 ms** per documento (il benchmark ufficiale lo misura 4,4 ms,
un ordine di grandezza sotto tutti i concorrenti).

> **Cosa NON è.** Non è un OCR engine: i PDF con pagine scansionate o
> solo-immagine **falliscono** con errore esplicito `NeedsOcr` (exit 3).
> L'OCR è solo opt-in via cloud (`--ocr hosted` → Firecrawl Parse).
> Non preserva la grafica (font, colori, colonne) — preserva la *struttura
> logica* (titoli, elenchi, tabelle, note, equazioni).
>
> **Cosa È.** Un convertitore velocissimo con **fail-fast onesto**: se non
> può produrre un Markdown completo, esce con codice distinto e messaggio
> chiaro, invece di produrre file vuoti o spazzatura (il difetto storico di
> markitdown base sulle scansioni — vedi §7).

### Formati supportati

| Categoria | Formati |
|---|---|
| Word | .doc, .docx, .docm |
| PowerPoint | .ppt, .pps, .pot, .pptx, .pptm, .ppsx, .ppsm |
| Excel | .xls, .xlsx, .xlsm, .xlsb |
| OpenDocument | .odt, .ods, .odp |
| Altro | RTF, EPUB, CSV, PDF (testuale, locale) |

Equazioni OMML (Word/PPT) e MathML (ODF/EPUB) → LaTeX (`$…$` / `$$…$$`).

### Exit codes (il contratto da pipeline)

| Codice | Significato |
|---|---|
| 0 | success |
| 1 | il documento non può essere letto o convertito |
| 2 | errore di uso: opzione sconosciuta, input mancante, `--format` invalido |
| 3 | pagine del PDF richiedono OCR (`NeedsOcr`) |

---

<a name="installazione"></a>

## 2. Installazione (CLI + skill agent)

### 2.1 CLI globale con npm (metodo usato in questo sistema)

Il pacchetto npm scarica il **binario precompilato** per la piattaforma:

```powershell
npm install -g @firecrawl/anydoc

# Verifica
anydoc -V        # -> 0.2.4
anydoc --help
```

Alternativa senza installazione (download on-demand ad ogni uso):

```powershell
npx @firecrawl/anydoc report.docx
```

### 2.2 Skill agent per Claude Code / OpenCode / Codex

anydoc esiste anche come [Agent Skill](https://agentskills.io): insegna
all'agente a convertire i documenti che incontra con la CLI. Installata
globalmente il 1 settembre 2026 con:

```powershell
npx skills add firecrawl/anydoc -g -a claude-code codex opencode -y
```

Esito reale (il tool di skills.sh gestisce le differenze tra client):

```text
~\.agents\skills\convert-documents-to-markdown
  universal:  Codex, OpenCode        (leggono ~/.agents/skills nativamente)
  symlinked:  Claude Code            (junction in ~\.claude\skills\)
Security: Socket 0 alerts · Snyk Low
```

Dopo l'installazione, quando in una sessione l'agente incontra un
.docx/.pptx/.xlsx/.pdf da leggere, usa `anydoc` da solo. Aggiornamento della
skill: `npx skills update convert-documents-to-markdown -g`.

### 2.3 Riferimento completo delle opzioni (anydoc --help, v0.2.4)

```text
anydoc <file> [options]        # Markdown su stdout
anydoc - [options] < file      # input da stdin

  -o, --output <path>    Scrive su file invece che su stdout
  -f, --format <format>  Forza il formato invece di rilevarlo dal contenuto:
                         doc, docx, odt, pdf, ppt, pptx, rtf, epub, xlsx,
                         ods, odp, csv (gli alias xls, docm, ppsx… si
                         risolvono in questi)
  --ocr <mode>           PDF con pagine da OCR:
                         reject (default) -> exit 3
                         hosted -> invia a Firecrawl Parse
  --api-key <key>        Chiave Firecrawl per --ocr hosted
                         (altrimenti env FIRECRAWL_API_KEY, altrimenti keyless)
  --api-url <url>        URL Parse alternativo (altrimenti FIRECRAWL_API_URL,
                         default https://api.firecrawl.dev)
  -h, --help             Aiuto
  -V, --version          Versione

Il formato è rilevato dal contenuto del file; l'estensione è solo il
fallback per i formati senza firma (CSV). stdin non ha estensione: CSV da
stdin richiede --format csv. Le pagine scansionate richiedono OCR, che
anydoc non fa: exit 3, oppure Firecrawl Parse con --ocr hosted.

Exit codes: 0 success · 1 lettura/conversione fallita · 2 errore di uso ·
3 pagine che richiedono OCR

Esempi:
  anydoc report.docx
  anydoc slides.pptx -o slides.md
  anydoc - --format csv < data.csv
  curl -s https://example.com/paper.pdf | anydoc -
  anydoc scan.pdf --ocr hosted
```

---

<a name="aggiornamento"></a>

## 3. Aggiornamento

```powershell
# CLI (binario + pacchetto npm)
npm install -g @firecrawl/anydoc@latest
anydoc -V

# Skill agent
npx skills update convert-documents-to-markdown -g
```

Le release sono taggate `v<versione>` su GitHub e pubblicate in sync su
[npm](https://www.npmjs.com/package/@firecrawl/anydoc),
[crates.io](https://crates.io/crates/anydoc) e
[PyPI](https://pypi.org/project/firecrawl-anydoc/) (i binding Python/Node
seguono la stessa versione del crate Rust).

---

<a name="come-funziona"></a>

## 4. Come funziona (e perché è diverso da markitdown)

### 4.1 Architettura: detection → parser → modello → serializzatore

```text
document bytes
  ├─► format detection    → marker dal CONTENUTO (header PDF, gruppo RTF,
  │                         stream OLE, mimetype ZIP), non dall'estensione
  ├─► format parser       → uno per formato (doc…csv)
  │        └─► Document   → modello condiviso: blocchi, inline, tabelle,
  │                         footnote, asset
  │               └─► GFM serializer → Markdown
  └─► PDF → pdf-inspector → Markdown direttamente (niente OCR)
```

Tutte le decisioni di resa (escape, tabelle, ancore dei titoli, footnote)
vivono in **un solo serializzatore**: una correzione vale per tutti i
formati. La detection dal contenuto rende irrilevanti le estensioni sbagliate
(verificato §6, test 8: un DOCX rinominato `.pdf` si converte identico).

### 4.2 OCR: delega al cloud, opt-in, con fail-fast prima

anydoc legge in locale i PDF con text layer. Se tutte (o parte) le pagine
sono scansionate: exit 3 con elenco pagine. Solo con `--ocr hosted` il
documento **intero** va a [Firecrawl Parse](https://firecrawl.dev/parse), che
restituisce lo stesso Markdown. Dettagli misurati in §6, test 5: **su questo
IP il percorso keyless è bloccato dall'anti-abuse** di Firecrawl → serve
`FIRECRAWL_API_KEY` (gratuita, 1.000 crediti). Con l'OCR hosted il documento
che chiede OCR **lascia la macchina** (Parse non ha selezione pagine).

### 4.3 Confronto filosofico con markitdown (presente in questo lab)

| | anydoc 0.2.4 | markitdown 0.1.6 (+ plugin OCR) |
|---|---|---|
| Runtime | binario Rust, zero dipendenze | Python (pipx, venv, plugin, openai client) |
| Velocità base (stesso corpus) | **1,6 s** per i 4 file | 16,7 s |
| Scansione senza text layer | **exit 3 esplicito** | file vuoto (4 B) o spazzatura (1.477 B) |
| OCR | cloud opt-in (Firecrawl Parse) | **locale** via Ollama (glm-ocr / qwen3.6) |
| Privacy | documento che chiede OCR esce dalla macchina | tutto in locale |
| Immagini nel CLI output | testo alt (byte solo via API `toDocument`) | incorporati base64 nel Markdown |
| stdin binario | ✅ rileva il formato dai byte | richiede `-x .pdf` (estensione) |

**Verdetto operativo**: anydoc per tutte le conversioni base (velocità +
fail-fast + output più pulito); markitdown-ocr quando l'OCR deve restare in
locale. In pipeline: anydoc e si cattura `exit 3` per deviare le scansioni.

---

<a name="casi-duso"></a>

## 5. Casi d'uso per il trattamento dei documenti

| # | Caso d'uso | Strumento | Comando tipo |
|---|---|---|---|
| 1 | PDF digitale / DOCX / PPTX / XLSX / ODF / RTF / EPUB | `anydoc` | `anydoc file.docx -o out.md` |
| 2 | Scansione senza text layer | anydoc segnala (exit 3), poi **markitdown-ocr locale** oppure `--ocr hosted` | `anydoc scan.pdf` → exit 3 → instrada |
| 3 | Pipeline agentica con gestione errori | `anydoc` + exit codes | §6, esempio 10 |
| 4 | File con estensione sbagliata | `anydoc` (detection dai byte) | §6, esempio 8 |
| 5 | CSV / dati tabellari | `anydoc` | `anydoc data.csv` |
| 6 | Stream da stdin (curl, redirect) | `anydoc -` | §6, esempi 6–7 |
| 7 | Batch su cartella | `anydoc` in loop PowerShell | §6, esempio 11 |
| 8 | Agenti che leggono documenti (Claude Code / OpenCode / Codex) | skill agent | già installata (§2.2) |
| 9 | Equazioni Word/ODF in LaTeX | `anydoc` | output `$…$` / `$$…$$` |
| 10 | Byte delle immagini incorporate | **API Node/Python** (`toDocument`), non CLI | repo, `node/README.md` |
| 11 | OCR cloud su scansioni | `anydoc --ocr hosted` + API key | §6, esempio 5 |

---

<a name="comandi-testati"></a>

## 6. Comandi testati

Tutti i comandi seguenti sono stati **eseguiti e validati** il 1 settembre
2026 su questa macchina, contro i file in `anydoc\input\`. Gli output
riportati sono quelli reali (i tempi includono lo spawn del processo,
misurati con `Measure-Command`).

### 6.1 Conversioni base

**1. Versione e aiuto**

```powershell
anydoc -V            # 0.2.4
anydoc --help        # riferimento completo (§2.3)
```

**2. Convertire un PDF digitale, output su file**

```powershell
anydoc "anydoc\input\02-structured-pdf-with images-and-tables.pdf" -o "anydoc\output\batch-2026-09-01\02-structured-pdf.md"
# exit 0 — 1,02 s — 15.822 byte
# gerarchia titoli preservata (#, ###), zero artefatti (cid:…
```

**3. Convertire un DOCX**

```powershell
anydoc "anydoc\input\03-structured-word-with-images.docx" -o "anydoc\output\batch-2026-09-01\03-structured-word.md"
# exit 0 — 0,22 s — 55.715 byte (sommario, titoli, codice C#, URL preservati)
```

**4. Scansione senza text layer: fail-fast con exit 3**

```powershell
anydoc "anydoc\input\01-scanned-doc.pdf"
# anydoc: all 22 pages need OCR        (exit 3, 0,22 s, zero output)

anydoc "anydoc\input\04-handwritten-italian-scanned-doc.pdf"
# anydoc: all 4 pages need OCR         (exit 3, 0,11 s)
```

> ✅ **Questo è il comportamento corretto per le pipeline.** markitdown base
> sugli stessi file produce 4 byte vuoti (01) e 1.477 byte di spazzatura da
> layer residuo (04) **senza alcun segnale d'errore** (report
> 30/07/2026). Con anydoc basta `if ($LASTEXITCODE -eq 3) { … }`.

**5. OCR hosted (richiede API key su questo IP — trasparenza)**

```powershell
anydoc "anydoc\input\04-handwritten-italian-scanned-doc.pdf" --ocr hosted -o out.md
# exit 1 in 0,8 s:
# anydoc: Firecrawl Parse: Unfortunately, your IP address looks suspicious, so
# Firecrawl can't be used without an API key from here. Sign up for a free API
# key at https://firecrawl.dev for 1000 credits ...
```

> ⚠️ Il README dichiara "No signup needed": **da questo IP il percorso
> keyless è bloccato** dall'anti-abuse Firecrawl. Servono
> `FIRECRAWL_API_KEY` o `--api-key`. End-to-end **non testabile** in questa
> sessione (nessuna chiave sulla macchina); verificato fino al gate di
> autenticazione. Da riprovare con chiave gratuita. Privacy: il documento
> che chiede OCR parte **intero** verso il cloud.

**6. stdin binario via redirect di cmd.exe (senza estensione di aiuto)**

```powershell
C:\Windows\system32\cmd.exe /c "anydoc - < ""anydoc\input\03-structured-word-with-images.docx"""
# exit 0 — 55.715 byte, identico alla conversione via file:
# il formato è rilevato dai byte del DOCX (stream ZIP/OLE)
```

> ⚠️ Durante i test del 01/09/2026 il nome `cmd` era **shadowed** dalla CLI
> `command-code` (npm global, disinstallata in giornata — ora `cmd` risolve
> di nuovo a cmd.exe). Su sistemi con la CLI installata, il redirect `<`
> non arriva a cmd: usare **il percorso completo di cmd.exe** — vedi
> Troubleshooting.

**7. stdin CSV da pipe PowerShell (testo)**

```powershell
"a,b,c`n1,2,3" | anydoc - --format csv
# | a | b | c |
# | --- | --- | --- |
# | 1 | 2 | 3 |
```

CSV da stdin richiede sempre `--format csv` (nessuna firma binaria).

**8. Detection dal contenuto: DOCX rinominato `.pdf`**

```powershell
Copy-Item "anydoc\input\03-structured-word-with-images.docx" "$env:TEMP\falso.pdf"
anydoc "$env:TEMP\falso.pdf" -o "anydoc\output\batch-2026-09-01\08-detection-docx-come-pdf.md"
# exit 0 — 0,28 s — 55.715 byte, SHA-256 IDENTICO all'output del file vero
```

**9. Errori di uso (exit 2) e file mancante (exit 1)**

```powershell
anydoc "anydoc\input\non-esiste.docx"
# anydoc: io error: The system cannot find the file specified. (os error 2)   (exit 1)

anydoc "anydoc\input\03-structured-word-with-images.docx" --pippo
# anydoc: unknown option '--pippo' (see anydoc --help)                        (exit 2)

anydoc "anydoc\input\03-structured-word-with-images.docx" --format xyz
# anydoc: invalid format 'xyz'; expected one of: doc, docx, odt, pdf, ppt,    (exit 2)
#         pptx, rtf, epub, xlsx, ods, odp, csv
```

**10. Pipeline con instradamento OCR (pattern consigliato)**

```powershell
anydoc $file -o $out
switch ($LASTEXITCODE) {
  0 { "OK" }
  3 { # scansione: instrada all'OCR locale o hosted
      markitdown-ocr $file --ocr-only --model glm-ocr -o $out }
  default { "errore: $LASTEXITCODE" }
}
```

**11. Batch su una cartella (loop PowerShell con tempi)**

```powershell
Get-ChildItem "anydoc\input\*" -File | ForEach-Object {
  $t = Measure-Command { anydoc $_.FullName -o "anydoc\output\batch-2026-09-01\$($_.BaseName.Substring(0,2)).md" 2>$null }
  "{0}  exit={1}  {2} ms" -f $_.Name, $LASTEXITCODE, [math]::Round($t.TotalMilliseconds)
}
# 01-scanned-doc.pdf                              exit=3    221 ms
# 02-structured-pdf-with images-and-tables.pdf    exit=0   1024 ms
# 03-structured-word-with-images.docx             exit=0    217 ms
# 04-handwritten-italian-scanned-doc.pdf          exit=3    106 ms
```

**12. Pipe binaria PowerShell: rifiuto pulito (differenza con markitdown)**

```powershell
Get-Content -Raw "anydoc\input\03-structured-word-with-images.docx" | anydoc -
# anydoc: unsupported input: unrecognized file content:
#         name the format explicitly          (exit 1)
```

Anche per anydoc vale la regola della guida markitdown (§6.5): la pipe
PowerShell corrompe i binari. Differenza: markitdown ingoia lo stream
corrotto, anydoc **rifiuta con messaggio azionabile**. Il metodo stdin
affidabile resta il redirect `<` da cmd.exe (esempio 6).

---

<a name="risultati"></a>

## 7. I quattro file di prova: risultati e metriche

Test eseguiti il 1 settembre 2026 (anydoc 0.2.4, binario Rust). Confronto con
markitdown 0.1.6 base dal batch del 30 luglio 2026 (stesso hardware, stesso
corpus): report completo in
[`output/batch-2026-09-01/REPORT-elaborazione.md`](output/batch-2026-09-01/REPORT-elaborazione.md).

| File | Tipo | anydoc 0.2.4 | markitdown 0.1.6 base | Rapporto |
|---|---|---|---|---|
| `01-scanned-doc.pdf` | Scansione 22 pag | ❌ **exit 3 in 0,22 s** (`all 22 pages need OCR`) | ❌ 2,3 s → 4 byte vuoti | anydoc fallisce *diciendo perché* |
| `02-structured-pdf...pdf` | PDF digitale 10 pag | ✅ **1,02 s**, 15.822 B | ✅ 4,9 s, 18.472 B | ~4,8× |
| `03-structured-word...docx` | DOCX 68 immagini | ✅ **0,22 s**, 55.715 B | ✅ 7,0 s, 65.395 B | ~31× |
| `04-handwritten...pdf` | Manoscritto 4 pag | ❌ **exit 3 in 0,11 s** | ❌ 2,5 s → 1.477 B spazzatura | anydoc non produce output fuorviante |
| | **Totale base** | **1,6 s** | **16,7 s** | **~10×** |

Note di qualità (dettagli nel report):

- **Titoli e struttura**: anydoc preserva la gerarchia (`#`, `###`) anche
  dove markitdown la appiattisce (02).
- **Artefatti `(cid:…)`: 0 in anydoc** vs 31 righe in markitdown (glifi non
  mappati del text layer: anydoc li riduce a spazio, leggibile).
- **Immagini (03)**: markitdown incorpora 68 base64 (output gonfio);
  anydoc emette testo alt e tiene i byte solo sull'API (`toDocument`) —
  Markdown più leggero per LLM, ma la CLI non estrae immagini.
- **Encoding verificato al byte**: `è`/`più` corretti in entrambi (il `�`
  visto in certe console è artefatto del terminale, non dei file).
- **Tempi warm stabili**: 3 ripetizioni sul file 02 → 1.093/1.027/1.024 ms.

---

<a name="troubleshooting"></a>

## 8. Troubleshooting

| Sintomo | Causa | Soluzione |
|---|---|---|
| `exit 3` + `all N pages need OCR` | Scansione senza text layer (comportamento corretto) | Instradare a markitdown-ocr (locale) o `anydoc --ocr hosted` (cloud) |
| `--ocr hosted` → `your IP address looks suspicious` (§6.5) | Anti-abuse Firecrawl sul percorso keyless | `--api-key` o env `FIRECRAWL_API_KEY` (gratuita, 1.000 crediti su firecrawl.dev) |
| `cmd /c "anydoc - < file"` → `error: too many arguments` | **`cmd` shadowed** da una CLI npm global che espone un bin chiamato `cmd` (caso reale: `command-code`, disinstallato il 01/09/2026) | Rimuovere il pacchetto responsabile (`npm uninstall -g <pkg>`) o usare `C:\Windows\system32\cmd.exe` esplicito |
| Pipe binaria PowerShell → `unsupported input` | `Get-Content -Raw` corrompe i binari (encoding) | Passare il file come argomento o redirect `<` da cmd.exe |
| CSV da stdin → `unrecognized file content` | CSV non ha firma binaria | Aggiungere `--format csv` |
| `unknown option` (exit 2) | Opzione non esistente in v0.2.4 | `anydoc --help`: le opzioni sono solo quelle di §2.3 (niente ricorsione, niente OCR locale) |
| Pagine web → non supportato | anydoc non scarica URL (a differenza di markitdown) | `curl -s <url> -o page.pdf` poi `anydoc page.pdf`, o il tool web del lab (wigolo) |
| Serve il byte delle immagini | La CLI emette solo testo alt | API Node `toDocument()` / Python `to_document()` (repo, `node/README.md`) |

---

<a name="risorse"></a>

## 9. Risorse

- [Repo ufficiale anydoc](https://github.com/firecrawl/anydoc) — Firecrawl, MIT
- [Demo WASM nel browser](https://firecrawl.github.io/anydoc/) — i file non lasciano la macchina
- [anydoc su npm](https://www.npmjs.com/package/@firecrawl/anydoc) — CLI + binding Node
- [firecrawl-anydoc su PyPI](https://pypi.org/project/firecrawl-anydoc/) — binding Python
- [Firecrawl Parse](https://firecrawl.dev/parse) — il servizio OCR usato da `--ocr hosted`
- [Skill su skills.sh](https://skills.sh/firecrawl/anydoc) — valutazioni di sicurezza della skill
- [Agent Skills](https://agentskills.io/clients) — elenco dei client compatibili
- Guida gemella nel lab: [`markitdown/guida-markitdown.md`](../markitdown/guida-markitdown.md) (OCR locale con Ollama)
- Confronto trasversale: [`ai-tools/confronto-strumenti-conversione-documenti.md`](../ai-tools/confronto-strumenti-conversione-documenti.md)
- File di prova: [`input/`](input/) · Output di riferimento: [`output/batch-2026-09-01/`](output/batch-2026-09-01/)

---

*Generato il 1 settembre 2026 durante l'installazione di anydoc 0.2.4 (CLI
npm globale + skill agent per Claude Code, OpenCode e Codex). Tutti i
comandi §6 sono stati eseguiti e validati su questo sistema; il confronto
§7 usa le misure markitdown del batch 30 luglio 2026 sullo stesso corpus e
stesso hardware.*
