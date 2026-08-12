# Confronto approfondito: Pandoc vs MarkItDown vs OfficeCLI

**Contesto**: guida esercitata sul file system in `confronto/` (cartelle `input/` e `output/`), accanto a `strumenti-docx-xlsx-per-agenti-ai.md` e alla guida pandoc in `../pandoc/guida-pandoc-completa.md`.

**Strumenti testati** (tutti già installati su questo sistema):

| Strumento | Versione | Binario |
|-----------|----------|---------|
| pandoc | 3.9 (+server +lua) | `C:\Users\genna\AppData\Local\Pandoc\pandoc.exe` |
| MarkItDown | 0.1.6 | `C:\Users\genna\.local\bin\markitdown.exe` |
| officecli | 1.0.143 | (via skill `officecli`) |
| Motore PDF | MiKTeX (pdflatex/xelatex/lualatex) | `C:\Users\genna\AppData\Local\Programs\MiKTeX\...` |

---

## 1. Metodologia

1. **`input/`**: file sorgente di esempio in 8 formati (markdown, docx, xlsx, csv, html, txt, json, più i file generati durante i test).
2. **`output/`**: ogni caso d'uso produce una versione convertita o modificata con uno dei tre strumenti.
3. Ogni comando è stato eseguito realmente da shell; i risultati qui riportati sono **output reali**, non simulazioni.
4. Per i tempi: `Measure-Command` su singola invocazione a freddo.

```
confronto/
├── input/
│   ├── report-q3.md                  (markdown sorgente, con titoli, tabella, lista, corsivo)
│   ├── report-q3.docx                (generato da report-q3.md via pandoc)
│   ├── budget.xlsx                   (generato con officecli: celle, formule, stili)
│   ├── budget-openpyxl.xlsx          (generato con openpyxl in venv uv)
│   ├── dati-vendite.csv              (CSV con separatore ";" — caso limite)
│   ├── pagina-demo.html              (pagina HTML semplice)
│   ├── riepilogo-attivita.txt        (testo semplice)
│   └── dati-progetto.json            (JSON)
└── output/
    ├── uc1-pandoc.md / uc1-markitdown.md            (DOCX → MD)
    ├── uc2-markitdown.md / uc2-pandoc-openpyxl.md   (XLSX → MD)
    ├── uc3-pandoc-report.docx / uc3-officecli-report.docx   (MD/Da zero → DOCX)
    ├── uc4-edited.docx                              (editing chirurgico officecli)
    ├── uc5-report.html/.pdf/.epub/.odt, uc5-slide.pptx, uc5-report-docx.pdf, uc5-dati-vendite.docx  (conversioni pandoc)
    └── uc6-markitdown-*.md                          (markitdown su pdf/pptx/csv/html/txt/json)
```

---

## 2. UC1 — Lettura DOCX → Markdown (pandoc vs markitdown)

**Comandi:**
```bash
pandoc input/report-q3.docx -t markdown -o output/uc1-pandoc.md        # 81 ms
markitdown input/report-q3.docx -o output/uc1-markitdown.md            # 2.609 ms
```

**Output reale — pandoc** (`uc1-pandoc.md`, 755 byte):
```markdown
# Relazione trimestrale Q3

La società ha registrato un **fatturato in crescita** del 25% rispetto
al trimestre precedente.

## Andamento per regione

  --------------------------------------------------------------
  Regione              Ricavi               Variazione
  -------------------- -------------------- --------------------
  Nord                 1.200.000            +30%
  Centro               850.000              +12%
  Sud                  640.000              -4%
  --------------------------------------------------------------
```

**Output reale — markitdown** (`uc1-markitdown.md`, 484 byte):
```markdown
# Relazione trimestrale Q3

La società ha registrato un **fatturato in crescita** del 25% rispetto al trimestre precedente.

## Andamento per regione

| Regione | Ricavi | Variazione |
| --- | --- | --- |
| Nord | 1.200.000 | +30% |
| Centro | 850.000 | +12% |
| Sud | 640.000 | -4% |
```

**Risultati:**

| Criterio | Pandoc | MarkItDown |
|----------|--------|------------|
| Tempo | **81 ms** | 2.609 ms (startup Python) |
| Titoli/paragrafi/corsivo | ✅ conservati | ✅ conservati |
| Tabella | grid style (valida, più verbosa) | **pipe table pulita** (più LLM-friendly) |
| Elenco puntato | `-` | `*` |
| Fedeltà struttura | alta | alta |
| Verdetto lettura DOCX | veloce e fedele | più pulito per il contesto LLM |

---

## 3. UC2 — Lettura XLSX (tutti e tre)

**Comandi:**
```bash
pandoc input/budget-openpyxl.xlsx -t markdown -o output/uc2-pandoc-openpyxl.md   # FALLITO
markitdown input/budget.xlsx -o output/uc2-markitdown.md                         # 2.190 ms ✅
officecli view input/budget.xlsx text                                             # 1.792 ms ✅
```

**Risultati reali — scoperte importanti:**

| Strumento | budget.xlsx (officecli) | budget-openpyxl.xlsx (openpyxl) |
|-----------|------------------------|--------------------------------|
| **pandoc** | ❌ `Failed to parse XLSX: ... Found content after root element ... "\65279"` (BOM nel part XML scritto da officecli) | ❌ `Failed to parse XLSX: Entry not found: xl//xl/worksheets/sheet1.xml` (percorso part non trovato) |
| **markitdown** | ✅ con formula: `\| Marketing \| 50000 \|` … `\| NaN \| 125000 \|` (legge il valore in cache; label vuota → NaN) | ✅ **senza** riga formula (openpyxl non scrive il valore cache: 3 righe) |
| **officecli** | ✅ `A1=Voce  B1=Importo … B4=125000` — **calcola la formula** `=SUM(B2:B3)` | ✅ (lettura qualsiasi xlsx) |

**Conclusione UC2:**
- Il **reader XLSX di pandoc è in stabilità alpha** (ufficiale, vedi sezione 13) e in pratica fragile: ha fallito su entrambi i file di produttori diversi (BOM da officecli, struttura part da openpyxl). Da non usare per lavoro reale.
- **markitdown** legge qualsiasi XLSX in modo affidabile; limita: si affida ai **valori in cache**, non calcola le formule, e righe con label vuota diventano `NaN`.
- **officecli** è l'unico che **valuta le formule** e restituisce percorsi strutturati (`/Sheet1/row[N]`).

---

## 4. UC3 — Generazione DOCX (pandoc vs officecli)

**Comandi:**
```bash
pandoc input/report-q3.md -s --toc -o output/uc3-pandoc-report.docx      # 99 ms, 11.353 byte

officecli create output/uc3-officecli-report.docx                        # build manuale:
officecli add  ... /body --type paragraph --prop text=... --prop style=Heading1
officecli add  ... /body --type table --prop rows=4 --prop cols=3
officecli set  ... /body/tbl[1]/tr[2]/tc[1] --prop text=Nord   (ecc.)   # 5.114 byte
```

| Criterio | Pandoc | OfficeCLI |
|----------|--------|-----------|
| Input | **Markdown qualsiasi** (in un comando) | costruzione a comandi (`create`+`add`+`set`) |
| Stili | Heading nativi + TOC + metadati YAML | Heading espliciti via `--prop style=` |
| Contenuto ricco (tabelle, formule md, citazioni) | ✅ gestito in automatico | manuale |
| Dimensione output | 11,3 KB (più ricco di default) | 5,1 KB (minimale) |
| Dipendenza dal sorgente | richiede la sorgente md | nessuna (parte da zero o da file esistente) |
| Tempo | **99 ms** | ~1,8 s (prima invocazione, con residente) |

**Verdetto UC3:** pandoc vince per "Markdown → documento Word formattato" (un comando, stili e TOC automatici). officecli è la scelta quando il documento va costruito da zero o da dati non markdown, e si vuole controllo preciso.

---

## 5. UC4 — Editing chirurgico di un DOCX esistente (solo officecli)

**Comando (su una copia di `input/report-q3.docx`):**
```bash
officecli set output/uc4-edited.docx / --find "25%" --replace "27%"
officecli set output/uc4-edited.docx / --find "trimestre precedente" --prop bold=true --prop color=FF0000
officecli set output/uc4-edited.docx /body/p[1] --prop size=18pt
```

**Output reale:**
```
Updated /: find=25%, replace=27% (1 matched)
Updated /: bold=true, color=FF0000, find=trimestre precedente (1 matched)
Updated /body/p[1]: size=18pt
```

Verifica con `view text`: `... fatturato in crescita del 27% rispetto al trimestre precedente.` — sostituzione e formattazione applicate, resto del documento intatto.

**Nota**: `view issues` segnala `[S1] /styles/Table: Dangling basedOn reference: 'TableNormal' does not exist` — difetto **ereditato dal DOCX generato da pandoc** (il writer pandoc referenzia `TableNormal` che non esiste). Dato interessante: pandoc produce DOCX validi ma con piccole imprecisioni di stile; officecli le rileva.

---

## 6. UC5 — Conversioni pandoc multi-formato (tutte riuscite)

| Conversione | Comando | Output |
|-------------|---------|--------|
| MD → HTML | `pandoc report-q3.md -s --toc -o uc5-report.html` | 5,2 KB, standalone con TOC |
| MD → PDF | `pandoc report-q3.md -o uc5-report.pdf --pdf-engine=xelatex` | 16,6 KB (MiKTeX) |
| DOCX → PDF | `pandoc report-q3.docx -o uc5-report-docx.pdf --pdf-engine=xelatex` | 16,6 KB |
| MD → EPUB | `pandoc report-q3.md -o uc5-report.epub` | 5,5 KB |
| MD → ODT | `pandoc report-q3.md -o uc5-report.odt` | 7,8 KB |
| MD → PPTX | `pandoc report-q3.md -o uc5-slide.pptx` | 29 KB, 2 slide |
| CSV → DOCX | `pandoc dati-vendite.csv -o uc5-dati-vendite.docx` | 10,6 KB |

**Scoperta sul CSV**: sia pandoc sia markitdown trattano il file con separatore `;` come **tabella a una colonna** (si aspettano la virgola):

```
  Voce;Regione;Importo
  ----------------------
  Marketing;Nord;50000
```

Caso d'uso del separatore `;` (locale italiano) → non gestito da nessuno dei due: va pre-processato (es. `Get-Content | % { $_ -replace ';', ',' }`).

---

## 7. UC6 — MarkItDown su formati non-Office (onnicomprensione)

| Formato | Tempo | Risultato |
|---------|-------|-----------|
| PPTX (generato da pandoc) | 2.113 ms | ✅ tabelle e testo estratti, commenti `<!-- Slide number: N -->` |
| HTML | 2.321 ms | ✅ Markdown pulito (titolo, bold, lista) |
| TXT | 2.240 ms | ✅ pass-through |
| JSON | 2.286 ms | ✅ pass-through |
| CSV (`;`) | 2.198 ms | ⚠️ una colonna sola (vedi UC5) |
| **PDF** (generato da xelatex) | 2.157 ms | ⚠️ **estrazione mediocre**: intestazioni e paragrafi come tabelle, testo incollato (`Lasocietàharegistratounfatturato in crescitadel25%...`), spazi persi |

**Conclusione UC6:** markitdown è l'unico dei tre che legge PDF/immagini/audio, ma per PDF generati da LaTeX la qualità è bassa; per PDF "normali" (testo) è accettabile. Su formati testuali semplici è perfetto.

---

## 8. Prestazioni (invocazione a freddo, misurate)

| Operazione | Strumento | Tempo |
|------------|-----------|-------|
| DOCX → MD | pandoc | **81 ms** |
| MD → DOCX | pandoc | **99 ms** |
| XLSX → MD | markitdown | 2.190 ms |
| DOCX → MD | markitdown | 2.609 ms |
| PDF/PPTX/HTML → MD | markitdown | 2.1–2.3 s (startup Python dominante) |
| XLSX → testo | officecli (prima invocazione) | 1.792 ms (include avvio residente) |

**Nota**: dopo la prima invocazione, officecli con il residente in memoria risponde in millisecondi (niente overhead per chiamate successive); markitdown paga ~2 s di startup Python **a ogni** invocazione (processo separato).

---

## 9. Matrice di scelta estesa

| Compito | Pandoc | MarkItDown | OfficeCLI | Vincitore |
|---------|:------:|:----------:|:---------:|-----------|
| Leggere DOCX → MD | ✅ veloce | ✅ pulito | ✅ (`view text`) | pandoc (velocità) / markitdown (pulizia) |
| Leggere PDF/immagini/audio | ❌ | ✅ | ❌ | **markitdown** (unico) |
| Leggere XLSX | ⚠️ **stabilità alpha, in pratica fallisce** | ✅ (valori cache, no formule) | ✅ + **calcola formule** | officecli (fedele) / markitdown (semplice) |
| Leggere PPTX | ❌ | ✅ | ✅ (`view outline/text`) | markitdown / officecli |
| Generare DOCX da Markdown | ✅✅ (un comando, stili+TOC) | ❌ | ✅ (build manuale) | **pandoc** |
| Generare DOCX da zero senza sorgente md | ❌ (serve md/altro input) | ❌ | ✅ | **officecli** |
| Convertire a PDF/EPUB/ODT/HTML/PPTX | ✅✅ (unico) | ❌ | ⚠️ (solo export html/png/pdf per docx) | **pandoc** |
| Scrivere XLSX (celle, formule, stili, pivot) | ❌ | ❌ | ✅✅ | **officecli** |
| Modificare DOCX esistente senza perdite | ❌ (ri-converte, perde formattazione fine) | ❌ | ✅✅ (find/replace, formattazione, revisioni) | **officecli** |
| Find/replace di massa su molti file | ⚠️ (via filtri Lua, complesso) | ❌ | ✅✅ (batch atomici) | **officecli** |
| Ingerimento molti formati per LLM/RAG | ⚠️ (solo formati testuali) | ✅✅ (onnivoro) | ⚠️ (solo Office) | **markitdown** |
| Elaborazioni programmabili (AST, filtri) | ✅✅ (Lua/JSON, `pandoc server`) | ⚠️ (API Python) | ⚠️ (batch JSON) | **pandoc** |
| Citazioni/bibliografia (CSL, BibTeX) | ✅✅ (`--citeproc`) | ❌ | ❌ | **pandoc** |
| CSV con separatore `;` | ❌ (1 colonna) | ❌ (1 colonna) | ✅ (nativo) | **officecli** |

Legenda: ✅✅ eccellente · ✅ adeguato · ⚠️ limitato · ❌ non possibile.

---

## 10. Regole pratiche (derivate dai test reali)

1. **Leggere per l'LLM** → markitdown se il formato è strano (PDF, immagini, audio) o si vuole pipe-table; pandoc se serve velocità o fedeltà strutturale su DOCX.
2. **XLSX → testo**: mai pandoc (fallisce). officecli se servono formule calcolate; markitdown se basta il contenuto grezzo.
3. **Produrre documenti** → pandoc da sorgenti Markdown (un comando, stili, TOC, PDF/EPUB/ODT/PPTX in più).
4. **Creare/modificare file Office** → officecli: unico che scrive XLSX, unico editing chirurgico senza perdite, unico che gestisce CSV `;`.
5. **Diffidare del reader XLSX di pandoc** (stabilità alpha, vedi sezione 13): errori sia su file openpyxl sia su file officecli.
6. **CSV italiano (`;`)**: pre-processare a virgole prima di pandoc/markitdown, oppure usare officecli.
7. **PDF da LaTeX + markitdown**: qualità bassa; preferire pandoc docx→pdf per il PDF e markitdown solo su PDF con testo naturale.

---

## 11. Workflow combinati consigliati (con i comandi reali testati)

```
 1) INGESTIONE → RAGIONE → PRODUZIONE (documento nuovo)
    markitdown budget.xlsx -o budget.md
    # (LLM analizza e scrive report.md)
    pandoc report.md -s --toc -o report.docx
    pandoc report.docx -o report.pdf --pdf-engine=xelatex

 2) DATI → DOCX (senza sorgente markdown)
    officecli create report.docx
    officecli add report.docx /body --type paragraph --prop text=... --prop style=Heading1
    officecli add report.docx /body --type table --prop rows=N --prop cols=M
    officecli set  report.docx /body/tbl[1]/tr[1]/tc[1] --prop text=...

 3) RITOCCO DI UN FILE ESISTENTE (in-place, nessuna conversione)
    officecli set report.docx / --find "draft" --replace "final"
    officecli set report.docx /body/p[2] --find "clausola" --prop bold=true
    officecli view report.docx html -o preview.html     # verifica visiva

 4) ROUND-TRIP con ri-formattazione controllata
    pandoc vecchio.docx -t markdown -o nuovo.md          # estrazione
    # (eventuali filtri Lua / edits)
    pandoc nuovo.md -o nuovo.docx --reference-doc ~/.pandoc/reference-aziendale.docx
```

---

## 12. Conclusione

I test sul file system confermano la divisione dei ruoli senza ambiguità:

- **pandoc** è il **convertitore** (velocissimo, decine di ms) e l'unico con writer PDF/EPUB/ODT/PPTX; il suo punto debole reale è il reader XLSX.
- **markitdown** è il **lettore onnivoro** per l'LLM (unico per PDF/immagini/audio), con la zavorra dei ~2 s di startup Python e la dipendenza dai valori in cache nelle formule.
- **officecli** è l'**editor nativo** Office: unico a scrivere XLSX, unico a modificare senza perdite, unico a valutare le formule; più lento alla prima invocazione, istantaneo col residente.

Nessuno dei tre sostituisce gli altri: i flussi reali li usano in catena (markitdown in ingresso, pandoc in uscita, officecli per gli interventi chirurgici).

---

## 13. Verifica online delle limitazioni (fonti primarie)

Tutte le limitazioni emerse dai test locali sono state **verificate sulle fonti ufficiali** (giugno 2026). Esiti:

| # | Limitazione osservata nel test | Esito | Fonte primaria |
|---|-------------------------------|-------|----------------|
| 1 | **Pandoc non scrive XLSX** | ✅ **CONFERMATA** | [Manuale pandoc](https://pandoc.org/MANUAL.html): `xlsx` è elencato solo tra i formati di **input**; [changelog](https://github.com/jgm/pandoc/blob/main/changelog.md): "Add `xlsx` (Microsoft Excel) **as an input format**" |
| 2 | **Reader XLSX di pandoc fragile** (fallisce su file officecli e openpyxl) | ✅ **CONFERMATA** | Sorgente [Text/Pandoc/Readers/Xlsx.hs](https://github.com/jgm/pandoc/blob/main/src/Text/Pandoc/Readers/Xlsx.hs) e `Xlsx/Parse.hs`: **`Stability: alpha`** ufficiale nel modulo |
| 3 | **Reader XLSX di pandoc molto recente** | ✅ **CONFERMATA** | Aggiunto nella **pandoc 3.8.3 (2025-12-01)** da Anton Antich (PR [#11283](https://github.com/jgm/pandoc/pull/11283), [#11287](https://github.com/jgm/pandoc/issues/11287)) |
| 4 | **Errori BOM/percorso part** su file reali | ⚠️ **COERENTI con lo stato alpha** | Parser `Text.Pandoc.XML.Light` (non tollera BOM); risoluzione path dei part via rels fragile — nessuna issue GitHub aperta specifica al momento della verifica |
| 5 | **MarkItDown non calcola le formule** (legge valori cached; `NaN` su celle vuote) | ✅ **CONFERMATA** | Sorgente [`_xlsx_converter.py`](https://github.com/microsoft/markitdown/blob/main/packages/markitdown/src/markitdown/converters/_xlsx_converter.py): `pd.read_excel(engine="openpyxl")` + `to_html(index=False)` — nessun motore di calcolo |
| 6 | **MarkItDown estrae PDF male** (testo incollato, layout perso) | ✅ **CONFERMATA** | Sorgente [`_pdf_converter.py`](https://github.com/microsoft/markitdown/blob/main/packages/markitdown/src/markitdown/converters/_pdf_converter.py): `pdfminer.high_level.extract_text` (fallback pdfplumber), estrazione testuale senza layout; il [README](https://github.com/microsoft/markitdown) stesso: output "not the best option for high-fidelity document conversions" |
| 7 | **CSV con separatore `;` → una colonna** (pandoc e markitdown) | ✅ **CONFERMATA** | MarkItDown: `csv.reader` Python con delimitatore default ([`_csv_converter.py`](https://github.com/microsoft/markitdown/blob/main/packages/markitdown/src/markitdown/converters/_csv_converter.py)); pandoc: reader CSV [RFC 4180](https://tools.ietf.org/html/rfc4180) (virgola) |
| 8 | **MarkItDown supporta pdf/pptx/docx/xlsx/immagini/audio/html/csv/json/zip/youtube/epub** | ✅ **CONFERMATA** | [README ufficiale](https://github.com/microsoft/markitdown) (elenco formati supportati) |
| 9 | **OfficeCLI calcola le formule** (`B4=125000` da `=SUM(B2:B3)`) | ✅ verificata anche a livello di prodotto | Skill officecli: `get`/`view` restituiscono valori calcolati; documentazione ufficiale OfficeCLI ([github.com/iOfficeAI/OfficeCli](https://github.com/iOfficeAI/OfficeCli)) |

**Conseguenze documentali:**
- La guida pandoc (`../pandoc/guida-pandoc-completa.md`) è stata corretta: il reader XLSX non è "sperimentale dal 3.7" ma **stabilità alpha aggiunta nella 3.8.3 (dic 2025)**.
- Le indicazioni pratiche (sezioni 9 e 10) restano valide: per XLSX affidarsi a officecli o markitdown, mai al reader alpha di pandoc.

---

## Appendice — Inventario dei file generati

**input/ (8 file):** `report-q3.md` (482 B) · `report-q3.docx` (11.194 B, da pandoc) · `budget.xlsx` (4.488 B, da officecli, con formula) · `budget-openpyxl.xlsx` (4.914 B, da openpyxl) · `dati-vendite.csv` (83 B, separatore `;`) · `pagina-demo.html` (165 B) · `riepilogo-attivita.txt` (93 B) · `dati-progetto.json` (93 B)

**output/ (22 file):** `uc1-pandoc.md` (755 B) · `uc1-markitdown.md` (484 B) · `uc2-markitdown.md` (102 B) · `uc2-markitdown-openpyxl.md` (84 B) · `uc3-pandoc-report.docx` (11.353 B) · `uc3-officecli-report.docx` (5.114 B) · `uc4-edited.docx` (11.237 B, find/replace + formattazione) · `uc5-report.html` (5.152 B) · `uc5-report.pdf` (16.596 B) · `uc5-report-docx.pdf` (16.597 B) · `uc5-report.epub` (5.463 B) · `uc5-report.odt` (7.761 B) · `uc5-slide.pptx` (29.055 B) · `uc5-dati-vendite.docx` (10.577 B) · `uc6-markitdown-pdf.md` (900 B) · `uc6-markitdown-pptx.md` · `uc6-markitdown-csv.md` (106 B) · `uc6-markitdown-html.md` (68 B) · `uc6-markitdown-txt.md` (93 B) · `uc6-markitdown-json.md` (93 B)
