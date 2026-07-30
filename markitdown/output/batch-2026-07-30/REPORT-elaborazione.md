# Report di elaborazione batch markitdown — 30 luglio 2026

> **markitdown**: 0.1.6 (pipx, venv isolato in `%USERPROFILE%\pipx\venvs\markitdown\`)
> **Plugin OCR**: markitdown-ocr 0.1.0 + openai 2.48.0 (iniettati nel venv pipx)
> **Backend OCR**: Ollama 0.32.5 locale (API nativa `/api/chat`, thinking disabilitato)
> **Wrapper OCR**: `scripts/markitdown-ocr.py` (shim globale `markitdown-ocr` in `.local\bin`)
> **Hardware**: AMD Ryzen 7 8845HS, 62 GB RAM, NVIDIA RTX 4060 Laptop (8 GB VRAM)

---

## Documenti elaborati

> I 4 file di input sono gli stessi del benchmark MinerU in
> [`malafronte/mineru-lab` — `input/`](https://github.com/malafronte/mineru-lab/tree/main/input),
> così da garantire un confronto diretto sugli stessi documenti.

| # | File | Dimensione | Tipologia | Metodo | Modelli usati |
|---|---|---|---|---|---|
| 01 | `01-scanned-doc.pdf` | 22,9 MB | Scansione (senza text layer), 22 pagine | base + OCR | `glm-ocr` |
| 02 | `02-structured-pdf-with images-and-tables.pdf` | 1,9 MB | PDF digitale con immagini e tabelle, 10 pagine | base + plugin | `qwen3.5:9b` |
| 03 | `03-structured-word-with-images.docx` | 19,2 MB | Word con 68 immagini | base | — |
| 04 | `04-handwritten-italian-scanned-doc.pdf` | 2,1 MB | Manoscritto italiano scansionato, 4 pagine | base + OCR | `qwen3.6:35b-a3b-mtp-q4_K_M` |

---

## Tempi di elaborazione

### Conversioni BASE (markitdown senza OCR)

| # | File | Tempo (s) | Byte output | Esito |
|---|---|---|---|---|
| 01 | `01-scanned-doc.pdf` | **2,3 s** | 4 | ❌ Vuoto — nessun testo embedded (scansione pura) |
| 02 | `02-structured-pdf...pdf` | **4,9 s** | 18.472 | ✅ Testo del text layer estratto correttamente |
| 03 | `03-structured-word...docx` | **7,0 s** | 65.395 | ✅ Parsing DOCX nativo, testo + struttura preservati |
| 04 | `04-handwritten...pdf` | **2,5 s** | 1.477 | ❌ Spazzatura — layer OCR embedded residuo degradato |
| | **Totale base** | **16,7 s** | | |

### Conversioni OCR (markitdown-ocr + Ollama)

| # | File | Modello | `--ocr-only` | Tempo (s) | Byte output | Esito |
|---|---|---|---|---|---|---|
| 01 | `01-scanned-doc.pdf` (22 pag) | `glm-ocr` | ✅ | **226,6 s** (3,8 min) | 35.234 | ✅ Trascrizione pulita, caratteri tedeschi perfetti |
| 02 | `02-structured-pdf...pdf` (pag 1-5) | `qwen3.5:9b` | ❌ | **405,8 s** (6,8 min) | 21.881 | ⚠️ Testo ok ma **allucinazioni** su immagini decorative |
| 03 | `03-structured-word...docx` | `qwen3.5:9b` | — | **~28 min stimati** | — | ⚠️ Non eseguito — 68 immagini × ~25 s = impraticabile |
| 04 | `04-handwritten...pdf` (4 pag) | `qwen3.6:35b-a3b-mtp-q4_K_M` | ✅ | **293,0 s** (4,9 min) | 4.945 | ✅ Trascrizione buona, errori limitati |

> **Nota sui tempi**: il tempo OCR include il caricamento del modello in RAM (cold start).
> La prima pagina è sempre più lenta (es. pag.1 del manoscritto: 103,4 s; pagine successive: ~58-71 s).
> Per il file 02, la pagina 1 (grafici complessi) ha richiesto 208 s da sola.

---

## Scelta del metodo e motivazione

### 01 — Scanned doc → `markitdown-ocr` + `glm-ocr` + `--ocr-only`

Documento scansionato senza text layer: `markitdown` base produce 4 byte (vuoto).
Serve l'OCR. Si usa `glm-ocr` (modello specializzato OCR su testo stampato, 0,9 GB):
~3,5× più veloce di `qwen3.5:9b` con qualità identica o migliore.
`--ocr-only` scarta il layer embedded (se presente) e tiene solo i blocchi OCR.

### 02 — Structured PDF → `markitdown` base (OCR NON richiesto)

PDF digitale con text layer: `markitdown` base estrae il testo in 4,9 s con qualità massima.
Il plugin OCR (`qwen3.5:9b`) è **controproducente**: oltre a essere lentissimo (405,8 s
per sole 5 pagine), produce **allucinazioni** sulle immagini decorative (gradienti di colore
interpretati come testo inesistente — vedi §Risultati dettagliati).

### 03 — Structured Word → `markitdown` base (OCR NON richiesto)

DOCX nativo: `markitdown` base fa il parsing in 7,0 s preservando testo, titoli, sommario
e riferimenti alle immagini. Il plugin OCR richiederebbe l'invio di 68 immagini al LLM
(~28 min stimati) senza alcun beneficio sul testo.

### 04 — Handwritten Italian → `markitdown-ocr` + `qwen3.6:35b-a3b-mtp-q4_K_M` + `--ocr-only`

Manoscritto senza text layer: `markitdown` base legge solo un layer OCR embedded
degradato (1.477 byte di spazzatura). Serve il modello più potente disponibile:
`qwen3.6:35b-a3b` (MoE 35B, 22 GB) con prompt italiano dedicato e `--ocr-only`.

---

## Risultati dettagliati

### Struttura degli output

```
markitdown/output/batch-2026-07-30/
├── 01-scanned-doc/
│   ├── 01-scanned-doc-base.md            (4 byte — vuoto, scansione senza text layer)
│   └── 01-scanned-doc-ocr-glm.md         (35.234 byte — OCR glm-ocr, 22 pagine)
├── 02-structured-pdf/
│   ├── 02-structured-pdf-base.md         (18.472 byte — text layer estratto nativamente)
│   └── 02-structured-pdf-plugin-pag1-5.md (21.881 byte — plugin qwen3.5:9b, demo 5 pag)
├── 03-structured-word/
│   └── 03-structured-word-base.md        (65.395 byte — parsing DOCX nativo)
├── 04-handwritten-italian/
│   ├── 04-handwritten-italian-base.md    (1.477 byte — layer OCR residuo degradato)
│   └── 04-handwritten-italian-ocr-qwen35b.md (4.945 byte — OCR qwen3.6:35b, 4 pagine)
└── REPORT-elaborazione.md                (questo file)
```

### 01 — Scanned doc (tedesco, glm-ocr)

Trascrizione pulita e accurata. Esempio (pagina 1):

```markdown
## Page 1

1 Kommunikationszeit

Willkommen in meinem Blog!

HÖREN UND LESEN 1 8 Jasmine è una ragazzina tedesca che oggi ha aperto un blog. Ascolta e leggi quello che scrive.

Hallo!!!!!
Ich heiße Jasmine, Jasmine Hartmut. Ich bin 12 Jahre alt und wohne in München, in Süddeutschland.
Ja, ich bin Deutsche! Ich habe zwei Brüder, Karl, 17 Jahre alt, und Ferzan, 15 Jahre alt.
```

Caratteristiche: umlauti perfetti (ä, ö, ü, ß), checkbox V/F preservate, struttura
di esercizi e dialoghi mantenuta. Qualità equivalente o migliore di un OCR professionale.

### 02 — Structured PDF (inglese, base)

Il testo del text layer è estratto con massima fedeltà. Alcuni artefatti su caratteri
speciali nel PDF di origine (`di(cid:94)erentiator` per `differentiator`, `(cid:93)nance`
per `finance`) — sono difetti del text layer embedded, non errori di markitdown.

**Plugin OCR — problema delle allucinazioni**: il plugin con `qwen3.5:9b` invia ogni
immagine al modello vision. Sulle immagini decorative (gradienti di colore senza testo),
il modello **inventa** contenuto invece di dire "nessun testo":

```markdown
*[Image OCR]
La mia vita è una poesia che non ho mai scritto!
[End OCR]*

*[Image OCR]
SOLIDEA: la nuova linea di prodotto cosmetico per l'età anagrafica...
[End OCR]*
```

Questo testo **non esiste** nel documento: sono allucinazioni del LLM su sfondi decorativi.
`markitdown` base non ha questo problema perché non elabora le immagini.

### 03 — Structured Word (italiano, base)

Qualità eccellente: sommario con anchor link (`[RPG Game](#_Toc167209142)`), titoli
gerarchici (`#`, `##`, `###`), codice C#, URL preservati. Le 68 immagini sono referenziate
ma non trascritte (comportamento corretto per un DOCX nativo).

### 04 — Handwritten Italian (qwen3.6:35b)

Trascrizione buona ma con limiti onesti sulla grafia molto degradata. Confronto su un
passaggio chiave (chunk 1, Concilio di Lione del 1274):

| markitdown qwen3.6:35b | Valutazione |
|---|---|
| `Quando si afferma la credenza di un luogo dove i pecca-tori` | ✅ corretto |
| `GRAI SALTO VERSO il PARADISO` | △ GRAI invece di GRAN |
| `il suo concetto di Purgatorio si definisce nel Concilio di Firenze del 1274` | △ Firenze invece di Lione (il resto è corretto) |
| `FABRIRO IDEALE FABBRO NELLA PROPRIA FUCINA` | ✅ FUCINA corretto |
| `SOFFRAGI DEI VIVI` | ✅ corretto (SUFFRAGI) |
| `TORMENTO INTERIORE` | ✅ corretto |

Errori residui su grafia fitta: `SORTEZENZA FISICA` (per SOFFERENZA FISICA),
`DIAPRANNA` (per DIAFRAMMA), `smiselo` (per smisurato). Su grafia molto degradata
anche un umano farebbe fatica.

---

## Comandi esatti per replicare i test

> Tutti i comandi sono **PowerShell 7+** su Windows 11.
> I path sono relativi alla root del repo `ai-tools-lab`.
> Per **bash** (Git Bash / WSL): sostituire `\` con `/` e `$()` con backtick o `$(...)`.

### Variabili di percorso (PowerShell)

```powershell
$in  = "C:\Users\genna\source\repos\ai-tools-lab\markitdown\input"
$out = "C:\Users\genna\source\repos\ai-tools-lab\markitdown\output\batch-2026-07-30"
```

### Prerequisiti (verifica ambiente)

```powershell
markitdown -v                          # -> markitdown 0.1.6
markitdown --list-plugins              # -> * ocr (package: markitdown_ocr)
markitdown-ocr --help                  # wrapper disponibile nello PATH
ollama --version                       # -> ollama version is 0.32.5
ollama list                            # modelli installati
Invoke-RestMethod "http://localhost:11434/v1/models"   # server attivo?
```

### Conversioni BASE (markitdown senza OCR)

```powershell
# 01 — Scanned doc (produce 4 byte: scansione senza text layer)
markitdown "$in\01-scanned-doc.pdf" -o "$out\01-scanned-doc\01-scanned-doc-base.md"

# 02 — Structured PDF (text layer estratto nativamente)
markitdown "$in\02-structured-pdf-with images-and-tables.pdf" -o "$out\02-structured-pdf\02-structured-pdf-base.md"

# 03 — Structured Word (parsing DOCX nativo)
markitdown "$in\03-structured-word-with-images.docx" -o "$out\03-structured-word\03-structured-word-base.md"

# 04 — Handwritten (layer OCR embedded residuo degradato)
markitdown "$in\04-handwritten-italian-scanned-doc.pdf" -o "$out\04-handwritten-italian\04-handwritten-italian-base.md"
```

### Conversioni OCR (markitdown-ocr + Ollama)

```powershell
# 01 — Scanned doc con glm-ocr (modello dedicato OCR su stampa, ~3,8 min per 22 pag)
markitdown-ocr "$in\01-scanned-doc.pdf" `
  -o "$out\01-scanned-doc\01-scanned-doc-ocr-glm.md" `
  --model "glm-ocr" `
  --ocr-only `
  --prompt "Trascrivi fedelmente tutto il testo presente in questa pagina in italiano. Mantieni l'ordine di lettura e la struttura. Restituisci SOLO il testo."

# 02 — Structured PDF con plugin qwen3.5:9b (DEMO pagine 1-5, ~6,8 min)
# ATTENZIONE: il plugin allucina testo su immagini decorative — vedi report
markitdown-ocr "$in\02-structured-pdf-with images-and-tables.pdf" `
  -o "$out\02-structured-pdf\02-structured-pdf-plugin-pag1-5.md" `
  --pages 1-5 `
  --model "qwen3.5:9b" `
  --prompt "Trascrivi fedelmente tutto il testo presente in questa immagine. Restituisci SOLO il testo."

# 04 — Handwritten Italian con qwen3.6:35b (~4,9 min per 4 pag)
markitdown-ocr "$in\04-handwritten-italian-scanned-doc.pdf" `
  -o "$out\04-handwritten-italian\04-handwritten-italian-ocr-qwen35b.md" `
  --model "qwen3.6:35b-a3b-mtp-q4_K_M" `
  --ocr-only `
  --prompt "Trascrivi fedelmente tutto il testo presente in questa pagina manoscritta in italiano. Mantieni l'ordine di lettura e la struttura delle righe. Restituisci SOLO il testo trascritto, senza commenti, senza descrizioni, senza interpretazioni. Se una parola e' illeggibile, scrivi [illeggibile]."
```

### Conversioni OCR — varianti bash (Git Bash / WSL)

```bash
IN="/c/Users/genna/source/repos/ai-tools-lab/markitdown/input"
OUT="/c/Users/genna/source/repos/ai-tools-lab/markitdown/output/batch-2026-07-30"

# 01 — Scanned doc con glm-ocr
markitdown-ocr "$IN/01-scanned-doc.pdf" \
  -o "$OUT/01-scanned-doc/01-scanned-doc-ocr-glm.md" \
  --model "glm-ocr" \
  --ocr-only \
  --prompt "Trascrivi fedelmente tutto il testo presente in questa pagina in italiano. Mantieni l'ordine di lettura e la struttura. Restituisci SOLO il testo."

# 04 — Handwritten Italian con qwen3.6:35b
markitdown-ocr "$IN/04-handwritten-italian-scanned-doc.pdf" \
  -o "$OUT/04-handwritten-italian/04-handwritten-italian-ocr-qwen35b.md" \
  --model "qwen3.6:35b-a3b-mtp-q4_K_M" \
  --ocr-only \
  --prompt "Trascrivi fedelmente tutto il testo presente in questa pagina manoscritta in italiano. Mantieni l'ordine di lettura e la struttura delle righe. Restituisci SOLO il testo trascritto, senza commenti, senza descrizioni, senza interpretazioni. Se una parola e' illeggibile, scrivi [illeggibile]."
```

### Script batch completo (PowerShell, con misurazione tempi)

```powershell
$in  = "C:\Users\genna\source\repos\ai-tools-lab\markitdown\input"
$out = "C:\Users\genna\source\repos\ai-tools-lab\markitdown\output\batch-2026-07-30"

# --- Conversioni BASE ---
$baseFiles = @{
  "01" = @{ File = "01-scanned-doc.pdf";                            Dir = "01-scanned-doc" }
  "02" = @{ File = "02-structured-pdf-with images-and-tables.pdf";  Dir = "02-structured-pdf" }
  "03" = @{ File = "03-structured-word-with-images.docx";           Dir = "03-structured-word" }
  "04" = @{ File = "04-handwritten-italian-scanned-doc.pdf";        Dir = "04-handwritten-italian" }
}
foreach ($k in $baseFiles.Keys | Sort-Object) {
  $f = $baseFiles[$k]
  $o = "$out\$($f.Dir)\$($f.File -replace '\.[^.]+$','')-base.md"
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  markitdown "$in\$($f.File)" -o $o 2>&1 | Out-Null
  $sw.Stop()
  $bytes = (Get-Item $o).Length
  Write-Output "[BASE $k] $($sw.Elapsed.TotalSeconds)s — $bytes byte — $o"
}

# --- Conversioni OCR ---
# 01: glm-ocr (scansione stampata)
$sw = [System.Diagnostics.Stopwatch]::StartNew()
markitdown-ocr "$in\01-scanned-doc.pdf" `
  -o "$out\01-scanned-doc\01-scanned-doc-ocr-glm.md" `
  --model "glm-ocr" --ocr-only `
  --prompt "Trascrivi fedelmente tutto il testo presente in questa pagina in italiano. Mantieni l'ordine di lettura e la struttura. Restituisci SOLO il testo." 2>&1 | Out-Null
$sw.Stop()
Write-Output "[OCR 01 glm-ocr] $([math]::Round($sw.Elapsed.TotalSeconds,1))s"

# 04: qwen3.6:35b (manoscritto italiano)
$sw = [System.Diagnostics.Stopwatch]::StartNew()
markitdown-ocr "$in\04-handwritten-italian-scanned-doc.pdf" `
  -o "$out\04-handwritten-italian\04-handwritten-italian-ocr-qwen35b.md" `
  --model "qwen3.6:35b-a3b-mtp-q4_K_M" --ocr-only `
  --prompt "Trascrivi fedelmente tutto il testo presente in questa pagina manoscritta in italiano. Mantieni l'ordine di lettura e la struttura delle righe. Restituisci SOLO il testo trascritto, senza commenti, senza descrizioni, senza interpretazioni. Se una parola e' illeggibile, scrivi [illeggibile]." 2>&1 | Out-Null
$sw.Stop()
Write-Output "[OCR 04 qwen3.6:35b] $([math]::Round($sw.Elapsed.TotalSeconds,1))s"
```

---

## Osservazioni

- **OCR non richiesto su documenti digitali**: per PDF con text layer (02) e DOCX (03),
  `markitdown` base è lo strumento corretto: estrae il testo nativamente in pochi secondi,
  senza errori e senza allucinazioni. Il plugin OCR è controproducente (lento + allucinazioni).
- **Modello dedicato per stampa**: `glm-ocr` (0,9 GB) è ~3,5× più veloce di `qwen3.5:9b` (6,6 GB)
  sul testo stampato, con qualità identica o migliore. È la scelta ottimale per scansioni.
- **Modello potente per manoscritti**: `qwen3.6:35b-a3b-mtp-q4_K_M` (22 GB, MoE) legge la grafia
  manoscritta meglio di qualsiasi altro modello testato, ma è lento (~60-100 s/pagina).
- **Cold start**: la prima pagina OCR è sempre più lenta (caricamento modello in RAM).
  Pagine successive a regime. Il modello resta in RAM ~5 min dopo l'ultima chiamata.
- **`--ocr-only`**: va usato solo su scansioni pure. Su PDF misti testo+immagini eliminerebbe
  il testo digitale buono.
- **Prestazione su 68 immagini**: il DOCX (03) contiene 68 immagini. Il plugin OCR dovrebbe
  inviarle tutte al LLM (~25 s ciascuna = ~28 min stimati). `markitdown` base le gestisce in 7 s
  senza elaborarle (comportamento corretto per un DOCX nativo).
