# Strumenti per la gestione di documenti DOCX e XLSX per agenti AI

Questa guida descrive in dettaglio i principali strumenti che un agente AI può usare per creare, leggere, modificare e analizzare documenti Word (`.docx`) ed Excel (`.xlsx`), con una sezione ampia dedicata alla skill **officecli** e ai suoi casi d'uso pratici.

---

## 1. Il problema

Gli agenti AI (Claude Code, opencode, Cursor, ecc.) sono eccellenti nello scrivere codice, ma quando devono modificare un file `.docx` o `.xlsx` incontrano diverse difficoltà:

- **Formati binari/ZIP con XML**: `.docx` e `.xlsx` non sono testo semplice: sono archivi ZIP contenenti XML OOXML (WordprocessingML per Word, SpreadsheetML per Excel). Modificarli "a mano" richiede di gestire part, relazioni, namespace.
- **Distinzione contenuto/stile**: un documento Word è un albero di paragrafi, run (frammenti di testo con formattazione), tabelle, sezioni. Cambiare il testo senza rompere la formattazione richiede di operare sul livello giusto.
- **Formule, riferimenti, pivot**: in Excel le celle possono contenere formule con riferimenti relativi, che si spostano quando si inseriscono righe o colonne.
- **Nessun Office installato**: molti ambienti CI/CD o container non hanno Microsoft Office, quindi non si può contare su automazione COM/VBA.

Per questi motivi servono strumenti appositi, deterministici e pensati per essere chiamati da un agente.

---

## 2. Librerie Python (lo standard di fatto)

### 2.1 `python-docx` — Word DOCX

La libreria di riferimento per Word in Python. Legge e scrive documenti `.docx` senza richiedere Office.

**Cosa sa fare:**
- Creare documenti da zero (paragrafi, titoli con stili, elenchi, tabelle, immagini, header/footer).
- Leggere e modificare paragrafi, run, stili, proprietà di sezione.
- Gestire tabelle (righe, colonne, celle, merge).
- Aggiungere commenti, note a piè di pagina, segnalibri.

```python
from docx import Document

doc = Document()
doc.add_heading("Relazione trimestrale", level=1)
doc.add_paragraph("Il fatturato è cresciuto del 25%.")

table = doc.add_table(rows=2, cols=2)
table.cell(0, 0).text = "Trimestre"
table.cell(0, 1).text = "Ricavi"
table.cell(1, 0).text = "Q1"
table.cell(1, 1).text = "1.200.000"

doc.save("report.docx")
```

**Limiti:** non gestisce i modelli di layout complessi come le proprietà dei layout di pagina avanzate, e la modifica "in place" di un documento esistente con formattazione ricca può perdere dettagli se non si opera a livello di run.

### 2.2 `openpyxl` — Excel XLSX

La libreria di riferimento per Excel. Legge e scrive file `.xlsx` (e `.xlsm`) con supporto completo per celle, stili, formule, grafici, tabelle, filtri, validazione, pivot.

**Cosa sa fare:**
- Lettura/scrittura di celle con tipi (numero, data, stringa, formula).
- Stili: font, colori, bordi, allineamento, riempimenti, formattazione condizionale.
- Grafici (line, bar, pie, scatter) e immagini.
- Tabelle (listobject), autofiltri, validazione dati.
- Unione celle, larghezze colonne, altezze righe.
- Tabelle pivot (con `openpyxl` + il modulo `pivot`).
- **Preserva formule e formattazione** quando si carica e ri-salva un file esistente.

```python
from openpyxl import Workbook

wb = Workbook()
ws = wb.active
ws.title = "Vendite"

ws["A1"] = "Prodotto"
ws["B1"] = "Importo"
ws["A2"] = "Prodotto A"
ws["B2"] = 1200
ws["B3"] = "=SUM(B2:B10)"

ws.column_dimensions["A"].width = 20
ws["A1"].font = ws["A1"].font.copy(bold=True)

wb.save("vendite.xlsx")
```

**Limiti:** non esegue il ricalcolo delle formule (le salva come testo); per valori calcolati servono `LibreOffice` headless, `formulas` o l'apertura in Excel. Le pivot create via openpyxl sono limitate.

### 2.3 `xlsxwriter` — creazione ottimizzata di XLSX

Scrittore puro: crea file `.xlsx` in modo molto efficiente (basso consumo di memoria, adatto a file enormi con streaming). Non legge file esistenti.

**Quando usarlo:** generare workbook grandi (migliaia di righe), report con formattazione ricca, grafici, tabelle pivot, formattazione condizionale, micro-pagine.

```python
import xlsxwriter

workbook = xlsxwriter.Workbook("report.xlsx")
worksheet = workbook.add_worksheet("Dati")

bold = workbook.add_format({"bold": True})
worksheet.write("A1", "Nome", bold)
worksheet.write("A2", "Alice")
worksheet.add_chart(...)  # grafici nativi

workbook.close()
```

### 2.4 `pandas` — analisi tabellare

Non è uno strumento di formattazione ma il cavallo di battaglia per **leggere, analizzare e trasformare** dati in Excel. Con `pd.read_excel` si carica un foglio in un DataFrame e si ri-scrive con `to_excel`.

**Quando usarlo:** aggregazioni, filtri, join tra fogli, pulizia dati, statistiche. Ottimo per la fase "leggi e ragiona" del flusso di un agente; da accompagnare a openpyxl per la resa formattata.

```python
import pandas as pd

df = pd.read_excel("vendite.xlsx", sheet_name="Vendite")
riepilogo = df.groupby("Regione")["Importo"].sum()
riepilogo.to_excel("riepilogo.xlsx")
```

### 2.5 `mammoth` — DOCX verso Markdown/HTML pulito

Converte documenti `.docx` in Markdown o HTML **pulito**, perdendo intenzionalmente la formattazione fine ma preservando struttura (titoli, tabelle, elenchi). Ideale per far "leggere" un documento a un LLM.

```python
import mammoth

with open("report.docx", "rb") as f:
    result = mammoth.convert_to_markdown(f)
    print(result.value)
```

### 2.6 Tabella di sintesi

| Libreria | Formato | Leggere | Scrivere | Formattazione | Note |
|----------|---------|---------|----------|---------------|------|
| `python-docx` | DOCX | sì | sì | ricca (stili, tabelle) | standard de facto per Word |
| `openpyxl` | XLSX/XLSM | sì | sì | ricca (stili, grafici, pivot parziali) | standard de facto per Excel |
| `xlsxwriter` | XLSX | no | sì | ricca, streaming efficiente | solo scrittura |
| `pandas` | XLSX/CSV | sì | sì | base (indici, header) | analisi e trasformazione dati |
| `mammoth` | DOCX | sì | no | — | conversione a Markdown/HTML |

> **Nota ambiente**: per le librerie Python vale la regola dell'isolamento: mai `pip install` nell'ambiente globale; usare `uv venv` o `python -m venv .venv` e dichiarare le dipendenze in `requirements.txt` o `pyproject.toml`.

---

## 3. MCP server per agenti

Se l'agente parla il **Model Context Protocol (MCP)**, i server MCP espongono le operazioni sui documenti come tool strutturati (con nome dei parametri e schemi), evitando all'agente di indovinare API di librerie.

| Server | Formato | Note |
|--------|---------|------|
| **Office-Word-MCP-Server** (GongRzhe) | DOCX | crea, legge, manipola documenti Word con interfaccia standard MCP; ricca capacità di editing |
| **word-mcp** | DOCX | cross-platform (Windows/macOS); automazione sezione per sezione, gestione stato per evitare loop |
| **excel-mcp-server** (HarisGupta) | XLSX | lettura, scrittura e analisi di fogli Excel via MCP; comodo per ispezione rapida del contenuto |

**Vantaggi:** integrazione immediata con agenti che supportano MCP (opencode, Claude Desktop, ecc.); **svantaggi:** livello di maturità variabile, e ogni server copre in genere un solo formato.

---

## 4. CLI pensate per agenti

### 4.1 OfficeCLI (iOfficeAI)

La prima suite Office progettata da zero **per agenti AI**: un singolo binario che permette di creare, leggere e modificare file Word, Excel e PowerPoint da riga di comando, senza installare Office e senza dipendenze Python. È lo strumento alla base della skill `officecli` descritta nella sezione 7.

```bash
officecli create report.docx
officecli add report.docx /body --type paragraph --prop text="Sommario esecutivo" --prop style=Heading1
officecli create data.xlsx
officecli set data.xlsx /Sheet1/A1 --prop value="Nome" --prop bold=true
```

---

## 5. Soluzioni commerciali / enterprise

- **Syncfusion AI Agent Tools**: tool deterministici per creare, modificare, convertire e analizzare PDF, Word, Excel e PowerPoint, esposti come funzioni chiamabili dagli agenti (basati su Syncfusion Document SDK e Microsoft Agent Framework). Adatti a pipeline enterprise con volumi alti.
- **ai-agenttools** (PyPI): plugin Semantic Kernel (l'agent framework di Microsoft) per File I/O, Excel, Word, PowerPoint, PDF, CSV, web scraping e comandi shell.
- **Sistemi IDP (Intelligent Document Processing)**: piattaforme per estrazione di dati strutturati da documenti (es. parsing di tabelle, riconoscimento layout); utili quando l'agente deve *leggere* documenti ad alta scala, meno per *produrre* file formattati.

---

## 6. Criteri di scelta

| Scenario | Strumento consigliato |
|----------|----------------------|
| Modificare un DOCX esistente senza perdere formattazione | `python-docx` (livello run/paragrafo) |
| Generare report Word da template | `python-docx` o `officecli` (più rapido da invocare) |
| Leggere/analizzare fogli Excel | `pandas` + `openpyxl` |
| Creare workbook ricchi (grafici, stili, pivot) | `openpyxl` (lettura+scrittura) o `xlsxwriter` (scrittura pura) |
| Operazioni complesse e ripetute su file Office (find/replace, batch) | **officecli** (una riga di comando, niente codice) |
| Integrazione via protocollo MCP | server MCP (Word o Excel) |
| Ambienti senza Python né Office, CI/CD | **officecli** (binario singolo) |

---

## 7. La skill `officecli` — guida approfondita con casi d'uso

### 7.1 Cos'è

La skill **officecli** è disponibile in questo ambiente in `~/.agents/skills/officecli/SKILL.md` e sfrutta il CLI **OfficeCLI** (iOfficeAI): un eseguibile unico, senza dipendenze e senza bisogno di Microsoft Office, che gestisce `.docx`, `.xlsx` e `.pptx`. Viene usata quando l'utente chiede di creare, ispezionare, correggere o modificare documenti Office.

**Punti di forza:**
- Un solo binario: niente ambiente Python, niente Office installato.
- Strategia a tre livelli: **L1 (lettura/ispezione)** → **L2 (modifica DOM)** → **L3 (XML raw)**. Si preferisce sempre il livello più alto.
- Output `--json` per integrazione strutturata.
- Modalità "resident": il file resta in memoria tra un comando e l'altro (60 s di timeout; 12 min con `open` esplicito), evitando conflitti di lock e overhead di I/O.
- **Watch**: preview HTML live che si aggiorna a ogni modifica, con selezione interattiva dal browser.
- Sistema di **help completo**: `officecli help <formato> <elemento>` mostra nomi esatti di proprietà, alias ed esempi, evitando cicli "prova-e-sbaglia".

### 7.2 Installazione e verifica

```bash
# Windows (PowerShell)
irm https://d.officecli.ai/install.ps1 | iex

# macOS / Linux
curl -fsSL https://d.officecli.ai/install.sh | bash

officecli --version
```

Se il comando non viene trovato dopo l'installazione, aprire un nuovo terminale.

### 7.3 Concetti chiave

- **Percorsi 1-based** (convenzione XPath): `'/body/p[3]'` = terzo paragrafo.
- **`--index` 0-based** (convenzione array), con l'eccezione di `add --type row/col` in Excel (1-based).
- **Alias di formato**: `word`→`docx`, `excel`→`xlsx`, `ppt`/`powerpoint`→`pptx`.
- **Verbi**: `add`, `set`, `get`, `query`, `remove` (+ `move`, `swap`, `batch`, `raw`, `raw-set`).
- **Tutte le proprietà passano da `--prop`**: `--name "foo"` è sbagliato, si usa `--prop name="foo"`.
- **Percorsi con `[N]` sempre tra virgolette**: le shell espandono le parentesi quadre (globbing).
- **Indirizzamento con ID stabili** (es. `/body/p[@paraId=1A2B3C4D]`): da preferire nei workflow multi-step, perché gli indici posizionali si spostano con insert/delete.
- **Systema help**: se non si è sicuri di una proprietà, `officecli help docx paragraph` (o il verbo filtrato `officecli help docx set paragraph`) fornisce lo schema completo.

### 7.4 Quick start (ripasso)

```bash
# Word: creare un report
officecli create report.docx
officecli add report.docx /body --type paragraph --prop text="Sommario esecutivo" --prop style=Heading1
officecli add report.docx /body --type paragraph --prop text="Il fatturato è cresciuto del 25% su base annua."

# Excel: creare e valorizzare un foglio
officecli create dati.xlsx
officecli set dati.xlsx /Sheet1/A1 --prop value="Nome" --prop bold=true
officecli set dati.xlsx /Sheet1/A2 --prop value="Alice"

# Leggere la struttura
officecli view report.docx outline
officecli get dati.xlsx /Sheet1/B2 --json
```

---

### 7.5 Caso d'uso 1 — Generare un report Word strutturato

Obiettivo: un report con titolo, paragrafi, elenco puntato e tabella riassuntiva.

```bash
officecli create report-q3.docx
officecli add report-q3.docx /body --type paragraph --prop text="Report Q3" --prop style=Heading1
officecli add report-q3.docx /body --type paragraph --prop text="Analisi delle vendite per regione." --prop style=Normal

# Elenco puntato
officecli add report-q3.docx /body --type paragraph --prop text="Nord: +30%" --prop bullet=true
officecli add report-q3.docx /body --type paragraph --prop text="Centro: +12%" --prop bullet=true
officecli add report-q3.docx /body --type paragraph --prop text="Sud: -4%" --prop bullet=true

# Tabella 3x3
officecli add report-q3.docx /body --type table --prop rows=3 --prop cols=2
officecli set report-q3.docx '/body/tbl[1]/tr[1]/tc[1]' --prop text="Regione"
officecli set report-q3.docx '/body/tbl[1]/tr[1]/tc[2]' --prop text="Variazione"
officecli set report-q3.docx '/body/tbl[1]/tr[2]/tc[1]' --prop text="Nord"

# Verifica finale
officecli validate report-q3.docx
officecli view report-q3.docx issues
```

### 7.6 Caso d'uso 2 — Trovare e sostituire testo (con revisioni tracciate)

La sostituzione può essere document-wide (`/`), scoped su un elemento, con regex e con revisioni visibili in Word (utile per proposte di modifica da far approvare).

```bash
# Sostituzione semplice in tutto il documento
officecli set contratto.docx / --find "draft" --replace "final"

# Case-insensitive con regex (es. tutte le percentuali in rosso)
officecli set analisi.docx '/body/p[1]' --find '\d+%' --prop regex=true --prop color=red

# Trova e sostituisci TRACCIATO (revisione con autore) — Word mostrerà la modifica
officecli set contratto.docx / --find "draft" --replace "final" --prop revision.author=Alice

# Formattare solo la parola trovata (auto-split dei run)
officecli set lettera.docx '/body/p[2]' --find "clausola" --prop bold=true --prop color=FF0000
```

**Note:** il matching funziona anche attraverso i confini dei run; se non c'è match il comando è un successo silenzioso (`--json` riporta `"matched": N`); in Excel sono supportati solo `find` + `replace` (niente formattazione del match).

### 7.7 Caso d'uso 3 — Inserimento ancorato al testo

Per inserire un run o una tabella dopo una frase specifica, senza calcolare indici.

```bash
# Run inline dopo la parola "previsioni"
officecli add doc.docx '/body/p[3]' --type run --after find:previsioni --prop text=" (aggiornate)"

# Tabella blocco dopo una frase (splitta automaticamente il paragrafo)
officecli add doc.docx '/body/p[1]' --type table --after "find:Prima frase." --prop rows=2 --prop cols=2
```

### 7.8 Caso d'uso 4 — Excel: valorizzare celle, formule e stili

```bash
officecli create budget.xlsx
officecli set budget.xlsx /Sheet1/A1 --prop value="Voce" --prop bold=true --prop fill=4472C4 --prop font.color=FFFFFF
officecli set budget.xlsx /Sheet1/A2 --prop value="Marketing"
officecli set budget.xlsx /Sheet1/B2 --prop value=50000
officecli set budget.xlsx /Sheet1/A3 --prop value="R&S"
officecli set budget.xlsx /Sheet1/B3 --prop value=75000

# Formula (auto-detect)
officecli set budget.xlsx /Sheet1/B4 --prop formula="=SUM(B2:B3)" --prop bold=true

# Totale con stile
officecli set budget.xlsx /Sheet1/A4 --prop value="Totale"
officecli set budget.xlsx /Sheet1/B4 --prop bold=true --prop fill=FFE699
```

### 7.9 Caso d'uso 5 — Query e analisi dati (CSS-like)

Il comando `query` usa selettori stile CSS: `[attr=value]`, `:contains("...")`, `:empty`, `:has(formula)`, operatori booleani, e per Excel l'accesso per nome di colonna.

```bash
# Tutte le celle numeriche superiori a 5000 o inferiori a 100
officecli query dati.xlsx 'cell[value>5000 or value<100]'

# Righe di un foglio filtrate per colonna (nomi di colonna!)
officecli query stipendi.xlsx 'Sheet1!row[Salary>5000]'

# In Word: paragrafi con stile Normal che usano un font diverso da Arial
officecli query report.docx 'paragraph[style=Normal] > run[font!=Arial]'

# Formattazione condizionale-style: evidenziare le celle trovate
officecli set dati.xlsx 'cell[value>10000]' --prop fill=FFC7CE --prop font.color=9C0006
```

### 7.10 Caso d'uso 6 — Tabelle pivot e ordinamento (Excel)

```bash
# Pivot da un range sorgente
officecli add dati.xlsx /Sheet1 --type pivottable \
  --prop source="Sheet1!A1:E100" --prop rows=Regione,Categoria \
  --prop cols=Anno --prop values="Importo:sum" \
  --prop grandTotals=rows --prop subtotals=off --prop sort=asc

# Ordinamento con header
officecli set dati.xlsx /Sheet1 --prop sort="Importo desc" --prop sortHeader=true
```

**Aggregatori pivot:** sum, count, average, max, min, product, stdDev, stdDevp, var, varp, countNums; le colonne data si raggruppano automaticamente. Per lo schema completo: `officecli help xlsx pivottable`.

### 7.11 Caso d'uso 7 — Operazioni batch (più modifiche atomiche)

Per applicare molte modifiche in un unico ciclo di salvataggio. **Atomico di default**: se un'operazione fallisce, il file resta identico a prima (per ripristinare il comportamento "applica ciò che funziona" usare `--best-effort`).

```bash
# Batch via stdin
echo '[
  {"command":"set","path":"/Sheet1/A1","props":{"value":"Nome","bold":"true"}},
  {"command":"set","path":"/Sheet1/B1","props":{"value":"Punteggio","bold":"true"}}
]' | officecli batch dati.xlsx --json

# Batch da file JSON
officecli batch dati.xlsx --input aggiornamenti.json --best-effort --json

# Round-trip completo: dump del documento in JSON riproducibile
officecli dump report.docx > report.json
# ... eventuali modifiche al JSON ...
officecli batch report.docx --input report.json --best-effort --json
officecli refresh report.docx    # ricalcola TOC/numero di pagina/cross-reference
```

### 7.12 Caso d'uso 8 — Preview live e selezione interattiva (watch)

```bash
officecli watch report.docx        # avvia preview su http://localhost:26315
```

L'utente apre l'URL nel browser, clicca gli elementi (click = selezione, shift/ctrl+click = multi-selezione, drag = box-selezione) e l'agente legge la selezione e agisce:

```bash
# L'utente ha cliccato delle forme nella preview; le colora di rosso
PATHS=$(officecli get deck.pptx selected --json | jq -r '.data.Results[].path')
for p in $PATHS; do officecli set deck.pptx "$p" --prop fill=FF0000; done

officecli goto report.docx '/body/p[4]'   # scrolla il browser all'elemento
officecli unwatch report.docx             # stop del server
```

Per modifiche da far *rivedere all'umano prima* di applicarle esiste il sistema **mark**: `officecli mark <file> <path> --prop find=... color=... note=...` crea proposte di modifica; `get-marks` le elenca e un pipeline `set` dedicato applica solo quelle accettate.

### 7.13 Caso d'uso 9 — Export: HTML, PNG, PDF, screenshot

```bash
# Snapshot HTML statico (stesso renderer di watch, senza server)
officecli view report.docx html -o report.html

# Screenshot PNG via browser headless
officecli view slide1.pptx screenshot -o slide1.png

# PDF (tramite plugin exporter)
officecli view report.docx pdf -o report.pdf
```

`view html` è perfetto per artefatti CI, archiviazione e diff; `screenshot`/`pdf` per consegne. Con `officecli plugins list` si estende il supporto anche a `.doc`, `.hwpx` e export PDF.

### 7.14 Caso d'uso 10 — Proprietà documento e impostazioni globali

```bash
# Font di default del documento (Word)
officecli set doc.docx / --prop docDefaults.font=Arial --prop docDefaults.fontSize=11pt

# Protezione in sola lettura form (Word) e header/footer diversi pari/dispari
officecli set doc.docx / --prop protection=forms --prop evenAndOddHeaders=true

# Modalità di calcolo manuale e riferimento R1C1 (Excel)
officecli set data.xlsx / --prop calc.mode=manual --prop calc.refMode=r1c1

# Impostazioni show/print della presentazione
officecli set slides.pptx / --prop defaultFont=Arial --prop show.loop=true --prop print.what=handouts
```

### 7.15 Caso d'uso 11 — Clonazione, spostamento e rimozione di elementi

```bash
# Clonare una slide (copiando tutte le relazioni cross-part)
officecli add deck.pptx / --from '/slide[1]'

# Spostare un paragrafo dopo un altro (--to dedotto dall'ancora)
officecli move report.docx '/body/p[5]' --after '/body/p[2]'

# Scambiare due elementi
officecli swap report.docx '/body/p[3]' '/body/p[7]'

# Rimuovere un paragrafo (in Excel: --shift per riallineare righe/colonne)
officecli remove report.docx '/body/p[4]'
officecli remove dati.xlsx '/Sheet1/row[3]' --shift up
```

### 7.16 Caso d'uso 12 — Livello 3: XML raw (quando L2 non basta)

Quando un'operazione non è esprimibile con `add`/`set`, si interviene direttamente sull'XML del part (i namespace vengono registrati automaticamente):

```bash
officecli raw report.docx /document                          # visualizza l'XML
officecli raw-set report.docx /document --xpath "//w:p[1]" \
  --action replace --xml '<w:p><w:r><w:t>Nuovo testo</w:t></w:r></w:p>'

officecli add-part report.docx /                             # crea un part, ritorna rId
```

Azioni `raw-set`: `append`, `prepend`, `insertbefore`, `insertafter`, `replace`, `remove`, `setattr`.

### 7.17 Caso d'uso 13 — Skill specializzate integrate

officecli carica skill verticali che aggiungono regole specifiche per contesti particolari (`officecli load_skill <nome>` — una sola skill per artefatto):

| Skill | Contesto |
|-------|----------|
| `word` | report, lettere, memo, proposte |
| `academic-paper` | articoli/tesi: citazioni APA/Chicago/IEEE/MLA, equazioni, cross-ref SEQ/PAGEREF, layout a più colonne |
| `pptx` | deck generici (board review, sales, all-hands) |
| `pitch-deck` | solo fundraising (seed/Series A-C, SAFE) |
| `morph-ppt` / `morph-ppt-3d` | presentazioni con animazioni Morph (2D / 3D) |
| `excel` | workbook generici, formule, pivot, tracker |
| `financial-model` | modelli finanziari, scenari, proiezioni |
| `data-dashboard` | CSV/dati tabellari → dashboard KPI con grafici e sparkline |

Esempio: un modello finanziario → `officecli load_skill financial-model` → seguire le regole stampate.

### 7.18 Pitfall comuni da evitare

| Errore | Soluzione |
|--------|-----------|
| `--name "foo"` | `--prop name="foo"` — tutti gli attributi passano da `--prop` |
| Percorso `[N]` non quotato nella shell | sempre `'/body/p[1]'` (le shell espandono le parentesi) |
| Indovinare i nomi delle proprietà | `officecli help <formato> <elemento>` |
| Modificare un file aperto in Word/WPS | chiudere il file nell'app prima di operare |
| `\n` dentro `--prop text` | usare `\\n` per i newline |
| `$` dentro `--prop text` (es. `"$15M"`) | usare apici singoli: `--prop text='$15M'`, oppure un batch da heredoc |

### 7.19 Flusso di lavoro consigliato per un agente

1. **Ispezione** (L1): `view` (outline/stats/issues), `get` con `--json`, `query`.
2. **Modifica** (L2): `set`, `add`, `remove`, `move`, `swap`, `batch`; usare percorsi con ID stabili nei workflow lunghi.
3. **Anteprima**: `watch` per verifiche visive; `get selected` per agire su ciò che l'utente ha selezionato.
4. **Fallback** (L3): `raw` / `raw-set` per ciò che L2 non esprime.
5. **Verifica**: `validate` + `view issues` dopo ogni modifica rilevante.
6. **Flush**: `save`/`close` solo prima che un programma non-officecli (python-docx, openpyxl, Word, un renderer) legga il file; le letture officecli vedono sempre l'ultimo stato in memoria.
7. **Consegna**: `view html` / `screenshot` / `pdf` per artefatti e archiviazione.

---

## 8. Conclusione

Non esiste un unico strumento "migliore": la scelta dipende dal contesto.

- **Per lavoro programmatico embedded** (dati che arrivano da codice, pipeline): `python-docx` + `openpyxl`, con `pandas` per l'analisi.
- **Per un agente che opera su file già esistenti o produce documenti su richiesta dell'utente**: **officecli** è la via più rapida e robusta — un comando, niente setup, niente perdita di formattazione, con watch interattivo e batch atomici.
- **Per integrazione protocollare**: server MCP dedicati Word/Excel.
- **Per volumi enterprise**: Syncfusion o plugin Semantic Kernel.

In questo ambiente, la skill `officecli` è già configurata e rappresenta la scelta predefinita per le operazioni sui documenti Office.
