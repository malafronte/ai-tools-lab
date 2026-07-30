# Confronto MinerU vs markitdown — Analisi dettagliata

> **Data del confronto**: 30 luglio 2026
> **Benchmark di riferimento MinerU**: [`malafronte/mineru-lab` — `output/batch-2026-07-28/`](https://github.com/malafronte/mineru-lab/tree/main/output/batch-2026-07-28) (28 luglio 2026)
> **Benchmark markitdown**: `markitdown/output/batch-2026-07-30/` (30 luglio 2026)
> **Hardware condiviso**: AMD Ryzen 7 8845HS, 62 GB RAM, NVIDIA RTX 4060 Laptop (8 GB VRAM)

---

## 1. Panoramica

Quattro documenti di tipologia diversa (scansione, PDF digitale, DOCX, manoscritto)
elaborati con entrambi gli strumenti. I file di input sono **identici e condivisi** tra i
due benchmark: si trovano in [`markitdown/input/`](../input/) (ai-tools-lab) e in
[`malafronte/mineru-lab` — `input/`](https://github.com/malafronte/mineru-lab/tree/main/input).
Per ciascuno si confrontano **qualità dell'output** e **tempo di elaborazione**.

| # | Documento | MinerU (metodo) | markitdown (metodo) | Vincitore tempo | Vincitore qualità |
|---|---|---|---|---|---|
| 01 | Scansione tedesco (22 pag) | vlm-engine (167 s) | glm-ocr OCR (226,6 s) | **MinerU** | **parità** |
| 02 | PDF digitale AI Report (10 pag) | hybrid-engine (51 s) | base (4,9 s) | **markitdown** | **MinerU**¹ |
| 03 | DOCX Godot (68 img) | hybrid-engine (16 s) | base (7,0 s) | **markitdown** | **MinerU**¹ |
| 04 | Manoscritto italiano (4 pag) | vlm-engine (21 s) | qwen3.6:35b OCR (293 s) | **MinerU** | **markitdown** |

> ¹ MinerU vince su 02/03 perché descrive le immagini (VLM) e riconosce le tabelle.
> Sul **testo puro**, markitdown base è equivalente o superiore ed è molto più veloce.

---

## 2. Tabella tempi complessiva

### Tempi per documento

| # | Documento | Metodo MinerU | Tempo MinerU | Metodo markitdown | Tempo markitdown | Rapporto |
|---|---|---|---|---|---|---|
| 01 | Scansione (22 pag) | vlm-engine | **167 s** (2'47") | glm-ocr `--ocr-only` | **226,6 s** (3'46") | MinerU 1,4× più veloce |
| 02 | PDF digitale (10 pag) | hybrid-engine high | **51 s** | base | **4,9 s** | markitdown **10,4×** più veloce |
| 03 | DOCX (68 img) | hybrid-engine high | **16 s** | base | **7,0 s** | markitdown **2,3×** più veloce |
| 04 | Manoscritto (4 pag) | vlm-engine | **21 s** | qwen3.6:35b `--ocr-only` | **293 s** (4'53") | MinerU **14×** più veloce |
| | **Totale** | | **255 s** (4'15") | | **531,5 s** (8'52") | |

> **Cold start escluso**: MinerU richiede 120 s di precaricamento VLM all'avvio del container.
> markitdown non ha cold start fisso (il modello Ollama si carica alla prima pagina OCR).

### Tempi totali inclusivi (con overhead)

| Strumento | Tempo elaborazione | Cold start / setup | Totale reale |
|---|---|---|---|
| MinerU (Docker, VLM precaricato) | 255 s | 120 s (avvio container) | **375 s** (6'15") |
| markitdown (OCR su 01+04, base su 02+03) | 240,8 s | ~0 (modelli Ollama caldi) | **~241 s** (4'01") |
| markitdown (OCR su tutti i 4) | 531,5 s + ~28 min (DOCX) | ~0 | **~2210 s** (~37 min) |

> Se si usa markitdown correttamente (base per digitali, OCR solo per scansioni/manoscritti),
> il tempo totale è competitivo: ~4 min vs ~6 min di MinerU.

---

## 3. Confronto per documento

### Documento 01 — Scansione tedesca (libro di tedesco, 22 pagine)

**Descrizione**: PDF scansionato di 22,9 MB, nessun text layer. Ogni pagina è un'immagine
raster di un libro di tedesco per scuole italiane (testo in tedesco e italiano, esercizi,
dialoghi, tabelle di coniugazione).

| Metrica | MinerU vlm-engine | markitdown glm-ocr |
|---|---|---|
| Tempo | **167 s** (2'47") | 226,6 s (3'46") |
| Byte output | 53.138 | 35.234 |
| Modello | MinerU2.5-Pro (VLM dedicato, vLLM) | glm-ocr (LLM vision, 0,9 GB) |
| Layout/immagini | ✅ Immagini estratte e descritte (`Portrait of a smiling young girl...`) | ❌ Immagini ignorate (`--ocr-only`) |
| Tabelle | ✅ Riconosciute come `<table>` HTML | △ Appiattite a testo lineare |
| Qualità testo | ✅ Eccellente | ✅ Eccellente |
| Umlauti (ä, ö, ü, ß) | ✅ Perfetti | ✅ Perfetti |

**Verdetto qualità**: **parità** sul testo. MinerU vince su layout (immagini descritte,
tabelle strutturate). markitdown produce testo puro ma più pulito e compatto.

**Verdetto tempo**: **MinerU vince** (167 s vs 226,6 s). Il VLM dedicato MinerU2.5-Pro con
vLLM e continuous batching è più efficiente del glm-ocr su Ollama (elaborazione seriale
una pagina alla volta).

**Estratto comparato** (pagina 1, stesso brano):

MinerU:
```markdown
# 1 Kommunikationszeit
![](images/84a147cb...jpg)
<details><summary>natural_image</summary>
Portrait of a smiling young girl wearing yellow clothing and headphones
</details>
## Willkommen in meinem Blog!
HÖREN UND LESEN 1 8 Jasmine è una ragazzina tedesca...
```

markitdown glm-ocr:
```markdown
## Page 1
1 Kommunikationszeit
Willkommen in meinem Blog!
HÖREN UND LESEN 1 8 Jasmine è una ragazzina tedesca...
Hallo!!!!! Ich heiße Jasmine, Jasmine Hartmut...
```

---

### Documento 02 — PDF digitale AI Index Report 2026 (10 pagine)

**Descrizione**: PDF digitale di 1,9 MB con text layer, capitolo "Technical Performance"
dell'AI Index Report 2026 di Stanford. Contiene grafici, tabelle e immagini decorative.

| Metrica | MinerU hybrid-engine high | markitdown base |
|---|---|---|
| Tempo | 51 s | **4,9 s** |
| Byte output | 17.725 | 18.472 |
| Text layer | ✅ Estratto nativamente | ✅ Estratto nativamente |
| Tabelle | ✅ Riconosciute come `<table>` HTML | △ Appiattite a pipe-table Markdown |
| Immagini | ✅ Estratte e referenziate | ❌ Ignorate |
| Artefatti text layer | `di^erentiator`, `]nance` | `di(cid:94)erentiator`, `(cid:93)nance` |

**Plugin OCR markitdown (qwen3.5:9b) — FALLIMENTO**:

| Metrica | markitdown plugin (pag 1-5) |
|---|---|
| Tempo | 405,8 s (6,8 min per 5 pagine!) |
| Byte output | 21.881 |
| Qualità testo | ✅ Text layer ok |
| Allucinazioni | ❌ **CRITICHE** — vedi sotto |

Il plugin invia ogni immagine al LLM vision. Sulle immagini decorative (gradienti di
colore senza testo), `qwen3.5:9b` **inventa** contenuto invece di riconoscere l'assenza
di testo:

```markdown
*[Image OCR]
La mia vita è una poesia che non ho mai scritto!
[End OCR]*

*[Image OCR]
SOLIDEA: la nuova linea di prodotto cosmetico per l'età anagrafica...
[End OCR]*
```

Questo testo **non esiste** nel documento. Sono allucinazioni del modello su sfondi
decorativi (gradienti viola/gialli usati come elementi grafici nel report).

**Verdetto**: **markitdown base vince sul tempo** (10,4× più veloce). **MinerU vince sulla
ricchezza** (tabelle HTML, immagini estratte e descritte). Il **plugin OCR è da evitare**
assolutamente sui PDF digitali: 80× più lento del base e produce allucinazioni.

---

### Documento 03 — DOCX Godot Engine (68 immagini)

**Descrizione**: Documento Word di 19,2 MB, guida allo sviluppo di un gioco RPG 2.5D in
C# con Godot Engine. Contiene 68 immagini (screenshot, diagrammi, icone).

| Metrica | MinerU hybrid-engine high | markitdown base |
|---|---|---|
| Tempo | 16 s | **7,0 s** |
| Byte output | 57.459 | 65.395 |
| Testo e titoli | ✅ Perfetti | ✅ Perfetti |
| Sommario | ✅ Con anchor HTML `<a id="...">` | ✅ Con link Markdown `[RPG Game](#_Toc...)` |
| Immagini | ✅ Estratte e referenziate `![](images/...)` | ❌ Ignorate |
| Codice C# | ✅ Preservato | ✅ Preservato |

**Plugin OCR markitdown — non praticabile**:

Il DOCX contiene 68 immagini. Il plugin dovrebbe inviarle tutte al LLM:
68 × ~25 s = **~28 min stimati** (vs 7 s del base, vs 16 s di MinerU).

**Verdetto**: **markitdown base vince sul tempo** (2,3× più veloce). **MinerU vince sulla
ricchezza** (immagini estratte). Sul testo puro, qualità equivalente.

---

### Documento 04 — Manoscritto italiano (appunti sul Purgatorio, 4 pagine)

**Descrizione**: PDF scansionato di 2,1 MB, 4 pagine di appunti a mano in italiano
sulla struttura del Purgatorio dantesco. Nessun text layer (solo OCR embedded degradato).

#### Confronto tempi

| Metodo | Tempo | Byte |
|---|---|---|
| MinerU vlm-engine (solo OCR) | **21 s** | 4.785 |
| MinerU + post-processing qwen3.6:35b | 21 + 232 = **253 s** | 5.410 |
| markitdown base (layer embedded) | 2,5 s | 1.477 (spazzatura) |
| markitdown qwen3.6:35b (OCR diretto) | **293 s** | 4.945 |

#### Confronto qualità — passaggio chiave (Chunk 1: Concilio di Lione del 1274)

| Frammento | MinerU vlm-engine | MinerU corretto | markitdown qwen3.6:35b | Verità |
|---|---|---|---|---|
| Verbo iniziale | `offerme` | `afferma` | `afferma` | **afferma** |
| Peccatori | `pecce toi` | `peccatori` | `pecca-tori` | **peccatori** |
| Gran salto | `GRAN SALTTO VERIZIO 1c` | `GRAN SALTO VERSO IL` | `GRAI SALTO VERSO il` | **GRAN SALTO VERSO IL** |
| Concetto di Purgatorio | `500 caucatto di porgetoesi` | `suo concetto di Purgatorio` | `il suo concetto di Purgatorio` | **suo concetto di Purgatorio** |
| Concilio | `defimise nel lucilio di d'oue` | `definisce nel concilio di Lione` | `si definisce nel Concilio di Firenze` | **concilio di Lione** |
| Fabbro/Fucina | `FABRO NEUA PEOPRIA FUCA` | `FABRO NELLA PROPRIA FUCINA` | `FABRIRO IDEALE FABBRO NELLA PROPRIA FUCINA` | **FABBRO NELLA PROPRIA FUCINA** |
| Suffragi | `suFRA G1 DEI VIRI` | `SUFFRAGI DEI VIVI` | `SOFFRAGI DEI VIVI` | **SUFFRAGI DEI VIVI** |
| Tormento | `REARAU, TORRENTO INTERIORT` | `MORALE, TORMENTO INTERIORE` | `TORMENTO INTERIORE` | **TORMENTO INTERIORE** |

#### Conteggio errori significativi (chunk 1-2, ~2500 caratteri)

| Metodo | Ghost word² | Errori semantici³ | Correzioni azzeccate |
|---|---|---|---|
| MinerU vlm-engine | ~12 | ~8 | — (baseline) |
| MinerU corretto qwen3.6:35b | 0 (chunk 1-2) | 2 | 10 |
| markitdown qwen3.6:35b diretto | ~4 | ~3 | — |

> ² Parole inesistenti generate dall'OCR (`caucatto`, `porgetoesi`, `lucilio`).
> ³ Termini semantically wrong ma plausibili (`Firenze` per `Lione`).

**Verdetto qualità**: **markitdown qwen3.6:35b vince** sull'OCR diretto di MinerU (meno
ghost word, correzioni semantiche migliori). In **parità** con MinerU + post-processing
(che però corregge meglio il Concilio di Lione).

**Verdetto tempo**: **MinerU vince** nettamente sull'OCR diretto (21 s vs 293 s = 14× più
veloce). MinerU usa un VLM dedicato (MinerU2.5-Pro) con vLLM e continuous batching, mentre
markitdown elabora una pagina alla volta con Ollama seriale.

---

## 4. Confronto architetturale

| Aspetto | MinerU | markitdown |
|---|---|---|
| **Tipo** | Pipeline document understanding (layout + OCR + VLM) | Convertitore universale file → Markdown |
| **Backends** | `vlm-engine` (VLM puro), `hybrid-engine` (text layer + VLM), `pipeline` | `markitdown` (converter built-in), `markitdown-ocr` (plugin + LLM vision) |
| **Modello VLM** | MinerU2.5-Pro (dedicato, addestrato per document understanding) | Qualsiasi LLM vision via Ollama (qwen3.5, glm-ocr, qwen3.6:35b...) |
| **Serving** | vLLM con continuous batching (più richieste in parallelo) | Ollama seriale (una richiesta alla volta) |
| **Layout awareness** | ✅ Riconosce colonne, sezioni, figure, tabelle, formule | ❌ Solo struttura logica (titoli, elenchi, testo) |
| **Immagini** | ✅ Estrae, ritaglia e descrive ogni immagine | ❌ Ignora (base) o trascrive (plugin, con rischio allucinazioni) |
| **Tabelle** | ✅ Riconosce e converte in HTML `<table>` | △ Appiattisce a testo o pipe-table Markdown |
| **Formule** | ✅ Converte in LaTeX | ❌ Non supportate |
| **Dipendenza** | Docker + vLLM + GPU (setup complesso, ~120 s cold start) | pipx + Ollama (setup semplice, nessun cold start fisso) |
| **Privacy** | ✅ Tutto locale | ✅ Tutto locale |
| **Deployment** | Container Docker (compose.yaml) | CLI singolo (pipx) |

---

## 5. Quando usare cosa

| Scenario | Strumento | Perché |
|---|---|---|
| **PDF digitale con text layer** | **markitdown base** | 10× più veloce, testo perfetto, zero allucinazioni |
| **DOCX nativo** | **markitdown base** | 2× più veloce, parsing nativo, struttura preservata |
| **Scansione di testo stampato** | **Entrambi** | MinerU più veloce (1,4×) e cattura il layout; markitdown glm-ocr più semplice |
| **Manoscritto italiano** | **MinerU** se serve velocità; **markitdown qwen3.6:35b** se serve qualità | MinerU 14× più veloce; markitdown meno ghost word sull'handwriting |
| **Documento con immagini da descrivere** | **MinerU** | Solo MinerU descrive le immagini (VLM dedicato) |
| **Documento con tabelle complesse** | **MinerU** | MinerU riconosce le tabelle in HTML; markitdown le appiattisce |
| **Documento con formule matematiche** | **MinerU** | Solo MinerU converte in LaTeX |
| **Batch rapido per RAG/agenti** | **markitdown base** | Setup zero, velocità massima, output Markdown pulito |
| **Massima qualità su manoscritto** | **MinerU + post-processing** | OCR veloce + correzione con visione = miglior risultato |

---

## 6. Sintesi dei risultati

### Tabella riassuntiva finale

| # | Documento | MinerU tempo | markitdown tempo | MinerU qualità | markitdown qualità |
|---|---|---|---|---|---|
| 01 | Scansione (22 pag) | **167 s** | 226,6 s | 9/10 (testo + immagini) | 8/10 (solo testo) |
| 02 | PDF digitale (10 pag) | 51 s | **4,9 s** | 9/10 (testo + tabelle) | 7/10 (solo testo) |
| 03 | DOCX (68 img) | 16 s | **7,0 s** | 9/10 (testo + immagini) | 7/10 (solo testo) |
| 04 | Manoscritto (4 pag) | **21 s** | 293 s | 5/10 (rumoroso) | **7/10** (buono) |
| 04+ | Manoscritto + post-proc. | 253 s | 293 s | **8/10** | 7/10 |

### Punti chiave

1. **markitdown base è imbattibile sui documenti digitali** (02, 03): 2-10× più veloce
   di MinerU, con qualità del testo equivalente. Il limite è l'assenza di descrizione
   delle immagini e il riconoscimento limitato delle tabelle.

2. **MinerU vince sulle scansioni per velocità**: il VLM dedicato MinerU2.5-Pro con vLLM
   è più efficiente dei modelli general-purpose su Ollama (elaborazione seriale). Sul
   documento 01: 167 s vs 226,6 s.

3. **markitdown vince sui manoscritti per qualità**: `qwen3.6:35b` legge la grafia
   manoscritta meglio del VLM MinerU (meno ghost word, correzioni semantiche più
   profonde). Ma è 14× più lento (293 s vs 21 s).

4. **Il plugin OCR è dannoso sui documenti digitali**: oltre a essere 80× più lento
   del base, produce allucinazioni gravi (testo inventato su immagini decorative).
   Non va mai usato su PDF/DOCX con text layer.

5. **MinerU + post-processing è il combo migliore per manoscritti**: OCR veloce (21 s)
   + correzione con visione (232 s) = 253 s totali con la qualità più alta. Più veloce
   di markitdown diretto (293 s) e con il Concilio di Lione corretto.

6. **Architettura**: MinerU è un sistema completo di document understanding (layout,
   immagini, tabelle, formule). markitdown è un convertitore universale veloce e semplice,
   che delega l'OCR a un LLM vision esterno quando serve.

---

## 7. File di riferimento

### Output MinerU ([`mineru-lab`/output/batch-2026-07-28/](https://github.com/malafronte/mineru-lab/tree/main/output/batch-2026-07-28))

```
01-scanned-doc/.../vlm/01-scanned-doc.md                    (53.138 byte — 167 s)
02-structured-pdf/.../hybrid_auto/02-structured-pdf...md     (17.725 byte — 51 s)
03-structured-word/.../office/03-structured-word...md        (57.459 byte — 16 s)
04-handwritten-italian/.../vlm/04-handwritten...md           (4.785 byte — 21 s)
04-handwritten-italian/.../vlm/04-handwritten..._corretto.md (5.410 byte — +232 s post)
REPORT-elaborazione.md
REPORT-post-processing-04.md
```

### Output markitdown (`markitdown/output/batch-2026-07-30/`)

```
01-scanned-doc/01-scanned-doc-base.md                       (4 byte — 2,3 s)
01-scanned-doc/01-scanned-doc-ocr-glm.md                    (35.234 byte — 226,6 s)
02-structured-pdf/02-structured-pdf-base.md                  (18.472 byte — 4,9 s)
02-structured-pdf/02-structured-pdf-plugin-pag1-5.md         (21.881 byte — 405,8 s)
03-structured-word/03-structured-word-base.md                (65.395 byte — 7,0 s)
04-handwritten-italian/04-handwritten-italian-base.md        (1.477 byte — 2,5 s)
04-handwritten-italian/04-handwritten-italian-ocr-qwen35b.md (4.945 byte — 293,0 s)
REPORT-elaborazione.md
```
