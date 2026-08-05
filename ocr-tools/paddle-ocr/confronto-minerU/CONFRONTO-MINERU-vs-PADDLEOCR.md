# Confronto MinerU vs PaddleOCR — Analisi dettagliata

> **Data del confronto**: 4 agosto 2026
> **Benchmark di riferimento MinerU**: [`malafronte/mineru-lab` — `output/batch-2026-07-28/`](https://github.com/malafronte/mineru-lab/tree/main/output/batch-2026-07-28) (28 luglio 2026)
> **Benchmark PaddleOCR**: `ocr-tools/paddle-ocr/output/batch-2026-08-04/` (4 agosto 2026)
> **Hardware condiviso**: AMD Ryzen 7 8845HS, 62 GB RAM, NVIDIA RTX 4060 Laptop (8 GB VRAM)

---

## 1. Panoramica

Quattro documenti di tipologia diversa (scansione, PDF digitale, DOCX, manoscritto)
elaborati con entrambi gli strumenti. I file di input sono **identici e condivisi** tra
i due benchmark: si trovano in [`ocr-tools/paddle-ocr/input/`](../input/) e in
[`malafronte/mineru-lab` — `input/`](https://github.com/malafronte/mineru-lab/tree/main/input).
Per ciascuno si confrontano **qualità dell'output** e **tempo di elaborazione**.

| # | Documento | MinerU (metodo) | PaddleOCR (metodo) | Vincitore tempo | Vincitore qualità |
|---|---|---|---|---|---|
| 01 | Scansione tedesco (22 pag) | vlm-engine (167 s) | PP-OCRv6 `de` (23,3 s) | **PaddleOCR** (7,2×) | **parità** |
| 02 | PDF digitale AI Report (10 pag) | hybrid-engine (51 s) | PP-StructureV3 (135,5 s) | **MinerU** (2,7×) | **parità** |
| 03 | DOCX Godot (68 img) | hybrid-engine (16 s) | doc2md + OCR immagini (38,7 s) | **MinerU** (2,4×) | **PaddleOCR**¹ |
| 04 | Manoscritto italiano (4 pag) | vlm-engine (21 s) | PP-OCRv6 `it` (3,0 s) | **PaddleOCR** (7×) | **parità** (grezzo) |

> ¹ PaddleOCR vince su 03 perché oltre al testo nativo **trascrive il contenuto delle 69
> immagini** (OCR integrato): MinerU le estrae ma non le legge.

---

## 2. Tabella tempi complessiva

### Tempi per documento (inferenza pura, modelli caldi)

| # | Documento | Metodo MinerU | Tempo MinerU | Metodo PaddleOCR | Tempo PaddleOCR | Rapporto |
|---|---|---|---|---|---|---|
| 01 | Scansione (22 pag) | vlm-engine | **167 s** (2'47") | PP-OCRv6 `de` | **23,3 s** | PaddleOCR **7,2×** più veloce |
| 02 | PDF digitale (10 pag) | hybrid-engine high | **51 s** | PP-StructureV3 | **135,5 s** | MinerU **2,7×** più veloce |
| 03 | DOCX (68 img) | hybrid-engine high | **16 s** | doc2md + OCR img | **38,7 s** | MinerU **2,4×** più veloce |
| 04 | Manoscritto (4 pag) | vlm-engine | **21 s** | PP-OCRv6 `it` | **3,0 s** | PaddleOCR **7×** più veloce |
| | **Totale** | | **255 s** (4'15") | | **200,5 s** (3'21") | |

> 04+ post-processing (a parità di modalità, con visione): MinerU + qwen3.6:35b =
> 253 s totali (21 + 232); PaddleOCR + qwen3.6:35b vision = 3,0 + 183,9 = **186,9 s**
> totali — **parità di qualità** (entrambi recuperano "concilio di Lione" e
> "FABBRO NELLA PROPRIA FUCINA"), PaddleOCR leggermente più veloce a modello caldo.
> Attenzione: senza visione il post di PaddleOCR degrada (604,7 s, 2 errori semantici) —
> vedi §3.

### Tempi totali inclusivi (con overhead / cold start)

| Strumento | Tempo elaborazione | Cold start / setup | Totale reale |
|---|---|---|---|
| MinerU (Docker, VLM precaricato) | 255 s | 120 s (avvio container) | **375 s** (6'15") |
| PaddleOCR (GPU, modelli caldi) | 200,5 s | ~50 s (inizializzazione PP-StructureV3) | **~4 min** a modelli scaricati |

> Il cold start di MinerU è una tantum per container (120 s). Per PaddleOCR distinguere:
> il **primo avvio assoluto** di PP-StructureV3 è lungo (~40 min) ma è quasi interamente
> **download dei modelli** (~2 GB da HuggingFace: PP-FormulaNet 17 min, SLANeXt 7 min,
> Chart2Table ~10+ min); a modelli già scaricati, l'inizializzazione (incluso il
> caricamento in GPU del LLM PP-Chart2Table) misura **~50 s**, una tantum per processo.

---

## 3. Confronto per documento

### Documento 01 — Scansione tedesca (libro di tedesco, 22 pagine)

| Metrica | MinerU vlm-engine | PaddleOCR PP-OCRv6 `de` |
|---|---|---|
| Tempo | 167 s (2'47") | **23,3 s** (7,2× più veloce) |
| Byte output | 53.138 | 34.627 |
| Modello | MinerU2.5-Pro (VLM dedicato, vLLM) | PP-OCRv6 det+rec (CNN, GPU) |
| Layout/immagini | ✅ Immagini estratte e descritte (`Portrait of a smiling young girl...`) | ❌ Nessuna estrazione immagini (OCR standard) |
| Tabelle | ✅ Riconosciute come `<table>` HTML | ❌ Testo lineare, colonne interleavate |
| Qualità testo | ✅ Eccellente | ✅ Eccellente (refuso `Bayem` per `Bayern`) |
| Umlauti (ä, ö, ü, ß) | ✅ Perfetti | ✅ Perfetti |

**Verdetto qualità**: **parità** sul testo (confidenza media 0,99). MinerU vince su layout
(immagini descritte, tabelle strutturate); PaddleOCR non fa layout analysis in modalità
OCR standard — il testo della colonna laterale è interleavato con quello principale.

**Verdetto tempo**: **PaddleOCR vince nettamente** (23,3 s vs 167 s). Un OCR CNN dedicato
su GPU batte il VLM per il testo stampato di un fattore 7.

### Documento 02 — PDF digitale AI Index Report 2026 (10 pagine)

| Metrica | MinerU hybrid-engine high | PaddleOCR PP-StructureV3 |
|---|---|---|
| Tempo | **51 s** | 135,5 s (2,7× più lento) |
| Byte output | 17.725 | 16.269 + 8 immagini |
| Text layer | ✅ Estratto nativamente | ❌ OCR su rendering pagina (niente text layer) |
| Tabelle | ✅ Riconosciute come `<table>` HTML | ✅ Pipe-table Markdown (50 righe) |
| Grafici | ✅ Estratti e descritti (VLM) | ✅ **Convertiti in tabelle dati** (PP-Chart2Table) |
| Immagini | ✅ Estratte e referenziate | ✅ 8 immagini estratte in `imgs/` |
| Artefatti | `di^erentiator`, `]nance` (text layer) | Spazi mancanti: `betweent top`, `dist tance` (OCR) |
| Pagine con grafici | n.d. | 36-64 s/pagina (LLM Chart2Table) |

**Verdetto qualità**: **parità** — MinerU è più fedele sul testo (text layer senza spazi
mancanti), PaddleOCR converte i grafici in tabelle (funzione che MinerU non ha). Entrambi
riconoscono tabelle e immagini; le formule non sono presenti nel documento.

**Verdetto tempo**: **MinerU vince** (51 s vs 135,5 s). Il VLM con vLLM è più efficiente
del modello LLM Chart2Table che PaddleOCR carica per i grafici. Su un PDF digitale
*senza grafici* PaddleOCR sarebbe competitivo (1,3-5 s/pagina).

### Documento 03 — DOCX Godot Engine (68 immagini)

| Metrica | MinerU hybrid-engine high | PaddleOCR doc2md + OCR |
|---|---|---|
| Tempo | **16 s** | 15,9 s (doc2md) + 22,8 s (OCR 69 img) = **38,7 s** |
| Byte output | 57.459 | 64.603 + 20.550 (OCR immagini) |
| Testo e titoli | ✅ Perfetti | ✅ Perfetti |
| Sommario | ✅ Con anchor HTML `<a id="...">` | ✅ Con anchor link (`[RPG Game](#_Toc167209142)`) |
| Immagini | ✅ Estratte e referenziate `![](images/...)` | ✅ Estratte **e trascritte** (OCR: `Create New Node`, `C# Dev Kit`, `Export Mesh Library`...) |
| Codice C# | ✅ Preservato | ✅ Preservato |

**Verdetto qualità**: **PaddleOCR vince**: oltre all'estrazione nativa (equivalente a
MinerU), trascrive il testo di tutte le 69 immagini in 22,8 s (~0,3 s/immagine). È l'unico
strumento del benchmark che fa OCR delle immagini di un DOCX in tempi praticabili
(markitdown: ~28 min stimati; MinerU: non le legge).

**Verdetto tempo**: **MinerU vince** (16 s vs 38,7 s) — ma solo se non si vuole il
contenuto delle immagini. Con l'OCR immagini incluso, il costo extra di PaddleOCR è
contenuto.

### Documento 04 — Manoscritto italiano (appunti sul Purgatorio, 4 pagine)

#### Confronto tempi

| Metodo | Tempo | Byte |
|---|---|---|
| MinerU vlm-engine (solo OCR) | **21 s** | 4.785 |
| MinerU + post-processing qwen3.6:35b (visione) | 21 + 232 = **253 s** | 5.410 |
| PaddleOCR PP-OCRv6 `it` | **3,0 s** (7× più veloce di MinerU) | 4.440 |
| PaddleOCR + post-processing qwen3.6:35b (visione) | 3 + 183,9 = **186,9 s** | 3.847 |
| PaddleOCR + post-processing solo testo (per contrasto) | 3 + 601,7 = **604,7 s** | 3.618 |

> **Nota metodologica**: `post_process_ocr.py` di minerU-lab passa le immagini delle
> pagine al modello (visione attiva di default, rendering 150 DPI); anche il plugin OCR
> di markitdown invia la pagina come immagine. Il confronto equo usa quindi la modalità
> **con visione** per entrambi. La riga "solo testo" documenta cosa succede senza
> immagini.

#### Confronto qualità — passaggio chiave (Concilio di Lione del 1274)

| Frammento | MinerU vlm-engine | PaddleOCR grezzo | Verità |
|---|---|---|---|
| Verbo iniziale | `offerme` | `defimise wel` | **afferma/definisce** |
| Concilio | `lucilio di d'oue` | `loucilio di doove` | **concilio di Lione** |
| Gran salto | `GRAN SALTTO VERIZIO 1c` | n.d. (frasi diverse) | **GRAN SALTO VERSO IL** |
| Fabbro/Fucina | `FABRO NEUA PEOPRIA FUCA` | `DEALE FABBRO NECA PROPRIA FJCUNA` | **FABBRO NELLA PROPRIA FUCINA** |
| Suffragi | `suFRA G1 DEI VIRI` | `Suttes GI DEI VIVI` | **SUFFRAGI DEI VIVI** |
| Tormento | `REARAU, TORRENTO INTERIORT` | `TORreNTo INTERioeE` | **TORMENTO INTERIORE** |

#### Post-processing con qwen3.6:35b — qualità della correzione

**Modalità con visione (confronto equo)** — il modello riceve le immagini delle 4 pagine
a 150 DPI oltre al testo OCR (come fa minerU-lab `post_process_ocr.py`):

| Frammento | MinerU corretto (232 s) | PaddleOCR corretto, visione (183,9 s) | Verità |
|---|---|---|---|
| Concilio | ✅ `definisce nel concilio di Lione` | ✅ `si definisce nel concilio di Lione del 1274` | **concilio di Lione del 1274** |
| Fabbro/Fucina | ✅ `FABBRO NELLA PROPRIA FUCINA` | ✅ `FABRO IDEALE FABBRO NELLA PROPRIA FUCINA` | **FABBRO NELLA PROPRIA FUCINA** |
| Gran salto | ✅ `GRAN SALTO VERSO IL` | ✅ `GRAN SALTO verso IL PARADISO` | **GRAN SALTO VERSO IL PARADISO** |
| Tormento | ✅ `MORALE, TORMENTO INTERIORE` | ✅ `MORALE, TORMENTO INTERIORE` | **TORMENTO INTERIORE** |
| Sofferenza | ✅ `sofferenza fisica` | ✅ `SOFFERENZA FISICA` | **SOFFERENZA FISICA** |
| Suffragi | ✅ `SUFFRAGI DEI VIVI` | ✅ `SUFFRAGI DEI VIVI` | **SUFFRAGI DEI VIVI** |

**Modalità solo testo (per contrasto, solo PaddleOCR)** — il modello riceve solo l'OCR:

| Frammento | PaddleOCR corretto, solo testo (601,7 s) | Verità |
|---|---|---|
| Concilio | ❌ `definita da Dante nel Convivio e nella Commedia (inizi XIV sec.)` | **concilio di Lione del 1274** |
| Fabbro/Fucina | ❌ `un PADRE che ama la propria creatura` | **FABBRO NELLA PROPRIA FUCINA** |
| Suffragi | △ `preghiere dei vivi` (parafrasi) | **SUFFRAGI DEI VIVI** |

**Verdetto qualità (visione)**: **parità** — con le immagini delle pagine, lo stesso
qwen3.6:35b recupera i termini chiave da entrambi gli OCR. La differenza rispetto al
confronto precedente è interamente spiegata dalla **visione**: senza immagini il modello
interpreta invece di correggere ("Convivio e Commedia", "PADRE"), non da una peggiore
qualità dell'OCR PaddleOCR (che pure conteneva `loucilio 1274` e `FABBRO`).

**Verdetto tempo**: **PaddleOCR vince** sull'OCR grezzo (3 s vs 21 s) e sul flusso
completo con correzione visione (186,9 s vs 253 s, a modello caldo; il post di MinerU
usa chunk più piccoli e più chiamate).

---

## 4. Confronto architetturale

| Aspetto | MinerU | PaddleOCR (PaddleX) |
|---|---|---|
| **Tipo** | Pipeline document understanding (layout + OCR + VLM) | OCR + pipeline document understanding (PP-StructureV3) |
| **Backends** | `vlm-engine` (VLM puro), `hybrid-engine` (text layer + VLM), `pipeline` | `PaddleOCR` (OCR standard), `PPStructureV3` (layout+tabelle+formule+chart), `doc2md` (Office) |
| **Modello OCR** | MinerU2.5-Pro (VLM dedicato, addestrato per document understanding) | PP-OCRv6 (det+rec CNN, dedicato, ~1 s/pagina) |
| **Serving** | vLLM con continuous batching (parallelo) | Paddle Inference GPU (batch interno, seriale per pagina) |
| **Text layer** | ✅ Usato quando presente (hybrid) | ❌ Sempre OCR su immagine (il PDF viene renderizzato) |
| **Layout awareness** | ✅ Colonne, sezioni, figure, tabelle, formule | ✅ PP-StructureV3 (layout + region detection) |
| **Immagini** | ✅ Estrae, ritaglia e **descrive** (VLM) | ✅ Estrae e ritaglia; **OCR il testo interno** (niente descrizioni semantiche) |
| **Grafici** | ❌ Descritti a parole (VLM) | ✅ **Convertiti in tabelle dati** (PP-Chart2Table) |
| **Tabelle** | ✅ HTML `<table>` | ✅ Pipe-table Markdown (da SLANeXt) |
| **Formule** | ✅ LaTeX | ✅ LaTeX (PP-FormulaNet) |
| **Office (DOCX/PPTX/XLSX)** | ✅ via conversione | ✅ `doc2md` nativo (docx/xlsx/pptx) + OCR immagini |
| **Dipendenza** | Docker + vLLM + GPU (setup complesso, ~120 s cold start) | pip + PaddlePaddle GPU (setup semplice; primo avvio ~40 min per il download modelli, poi ~50 s di inizializzazione) |
| **Privacy** | ✅ Tutto locale | ✅ Tutto locale (modelli da HuggingFace, poi offline) |
| **Deployment** | Container Docker (compose.yaml) | Python venv / CLI `paddleocr` / server PaddleX |

### Requisiti hardware/software — il confronto non è solo sui tempi

Un confronto corretto tra strumenti deve chiarire **quali risorse servono per farli
girare e con quali risultati attesi**. I tre strumenti hanno profili molto diversi:

| Aspetto | MinerU | markitdown | PaddleOCR |
|---|---|---|---|
| **GPU obbligatoria?** | ✅ **Sì** (vLLM richiede NVIDIA CUDA; senza GPU non praticabile) | ❌ No (solo CPU; i modelli LLM vision girano in RAM via Ollama) | ❌ No (CPU funziona, vedi misure) |
| **GPU consigliata** | 8 GB+ VRAM | — | 4-8 GB VRAM (CUDA 11.8/12.6/12.8) |
| **RAM consigliata** | 16 GB+ (container con VLM) | 16-32 GB solo se si usa qwen3.6:35b via Ollama | ≥16 GB per PP-StructureV3 (LLM Chart2Table in RAM); 8 GB per il solo OCR |
| **Solo CPU — fattibile?** | ❌ No | ✅ Sì (velocità eccellente sui digitali; OCR LLM lento ma funziona) | ✅ Sì, ma ~10-17× più lento (vedi sotto) |
| **Risultati attesi su CPU** | — | Testo: 2-7 s/documento; OCR manoscritto: ~5 min/4 pag | OCR: ~8-10 s/pagina; struttura testo: ~24 s/pagina; **grafici: ~6,6 min/pagina** |
| **Setup** | Docker + vLLM (complessità alta) | pipx + Ollama (basso) | pip + paddlepaddle (basso) |
| **Disk modelli** | ~10+ GB (container) | 0,9-22 GB (modelli Ollama) | ~2 GB (struttura) + ~1,5 GB CUDA |

**Misura CPU di PaddleOCR** (stessa macchina del benchmark, wheel `paddlepaddle==3.2.2`,
Ryzen 7 8845HS): scansione 10,3 s/pagina (GPU ~1,0), manoscritto 7,9 s/pagina (GPU 0,75),
struttura su pagina testo 23,7 s (GPU 1,4), struttura su pagina con grafici **396 s**
(GPU 36). Funzionalità e qualità **identiche** alla GPU — cambia solo il tempo.

> ⚠️ **Avvertenza CPU (bug noto)**: i wheel `paddlepaddle` 3.3.1 (CPU e GPU) falliscono
> l'inferenza su CPU con `NotImplementedError: ConvertPirAttribute2RuntimeAttribute`
> (bug PIR+oneDNN, [`PaddlePaddle/PaddleOCR#18162`](https://github.com/PaddlePaddle/PaddleOCR/issues/18162),
> ancora aperto, segnalato anche su Linux). Su macchina senza GPU installare
> **`paddlepaddle==3.2.2`**. MinerU non ha equivalente CPU (vLLM); markitdown è il terzo
> strumento che su CPU-only continua a dare il meglio sui documenti digitali (text layer).

---

## 5. Quando usare cosa

| Scenario | Strumento | Perché |
|---|---|---|
| **Scansione di testo stampato** | **PaddleOCR** | 7× più veloce di MinerU (23 s vs 167 s), qualità equivalente |
| **Manoscritto (solo OCR grezzo)** | **PaddleOCR** | 3 s per 4 pagine, qualità grezza paragonabile a MinerU |
| **Manoscritto (con correzione)** | **PaddleOCR + post con visione** | Con le immagini delle pagine, la qualità eguaglia MinerU+post (Lione, FUCINA recuperati) ed è più veloce (187 s vs 253 s). La visione è indispensabile: senza, il correttore inventa contenuto |
| **PDF digitale con text layer** | **MinerU** (o markitdown base) | MinerU usa il text layer (testo perfetto, 2,7× più veloce di PP-StructureV3); markitdown è ancora più rapido (4,9 s) |
| **PDF con grafici da tabellare** | **PaddleOCR** | PP-Chart2Table converte i grafici in tabelle dati — unico nel benchmark |
| **DOCX con screenshot/immagini** | **PaddleOCR** | `doc2md` + OCR integrato trascrive le 69 immagini in 23 s |
| **Immagini da descrivere semanticamente** | **MinerU** | Il VLM descrive il contenuto ("Portrait of a smiling young girl..."); PaddleOCR legge solo il testo interno |
| **Formule matematiche** | **Entrambi** | MinerU e PP-StructureV3 convertono in LaTeX |
| **Batch rapido per RAG** | **PaddleOCR** | ~1 s/pagina su scansioni; zero dipendenze LLM per i documenti di testo |
| **Solo CPU (nessuna GPU)** | **markitdown** per i digitali, **PaddleOCR (3.2.2)** per le scansioni | MinerU è escluso (vLLM vuole NVIDIA). markitdown usa il text layer in pochi secondi; PaddleOCR OCR a ~8-10 s/pagina. Evitare su CPU i PDF ricchi di grafici (6,6 min/pagina con Chart2Table) |
| **Massima qualità su manoscritto** | **MinerU + post-processing** | OCR veloce + correzione che recupera i termini chiave |

---

## 6. Sintesi dei risultati

### Tabella riassuntiva finale

| # | Documento | MinerU tempo | PaddleOCR tempo | MinerU qualità | PaddleOCR qualità |
|---|---|---|---|---|---|
| 01 | Scansione (22 pag) | 167 s | **23,3 s** | 9/10 (testo + layout) | 8/10 (testo, layout piatto) |
| 02 | PDF digitale (10 pag) | **51 s** | 135,5 s | 9/10 (testo + tabelle) | 8/10 (spazi mancanti; grafici→tabelle) |
| 03 | DOCX (68 img) | **16 s** | 38,7 s | 8/10 (testo + immagini) | **9/10** (testo + immagini + OCR immagini) |
| 04 | Manoscritto (4 pag) | 21 s | **3,0 s** | 5/10 (rumoroso) | 5/10 (rumoroso, parità) |
| 04+ | Manoscritto + post-proc. (visione) | 253 s | **186,9 s** | **8/10** (recupera Lione/FUCINA) | **8/10** (recupera Lione/FUCINA) |

### Punti chiave

1. **PaddleOCR è il più veloce sul testo**: ~1 s/pagina su GPU (PP-OCRv6) — 7× più veloce
   di MinerU sulle scansioni e sul manoscritto. È lo strumento giusto per batch di
   documenti scansionati.

2. **MinerU vince sui PDF digitali**: usa il text layer (testo perfetto senza artefatti
   di spazi) ed è 2,7× più veloce di PP-StructureV3 (51 s vs 135,5 s), che invece
   re-OCRizza il rendering della pagina.

3. **Il punto di forza unico di PaddleOCR è il DOCX**: `doc2md` + OCR integrato legge il
   testo dentro le immagini (69/69 screenshot in 22,8 s). MinerU le estrae e descrive
   solo con VLM; markitdown non è praticabile (~28 min stimati).

4. **Grafici → tabelle**: PP-Chart2Table trasforma i grafici in tabelle dati, una
   funzionalità che né MinerU né markitdown offrono. Il costo: modello LLM in memoria
   (inizializzazione ~50 s a modelli scaricati; il **primo avvio** è lento — ~40 min —
   ma quasi tutto è download dei modelli; 36-64 s sulle pagine con grafici).

5. **Post-processing del manoscritto — la visione è decisiva**: il confronto equo
   (entrambi con le immagini delle pagine, come fa `post_process_ocr.py` di minerU-lab)
   dà **parità di qualità** (concilio di Lione e FABBRO NELLA PROPRIA FUCINA recuperati
   da entrambi) e PaddleOCR leggermente più veloce (186,9 s vs 253 s). Senza visione il
   correttore inventa contenuto ("Convivio e Commedia", "PADRE") indipendentemente
   dall'OCR di partenza — il testo più rumoroso spinge il modello a interpretare invece
   di correggere.

6. **Architettura**: MinerU è un sistema VLM-first (descrive le immagini, usa il text
   layer); PaddleOCR è un OCR CNN-first (velocissimo, legge il testo ovunque, converte
   grafici in tabelle, gestisce nativamente gli Office). Si completano a vicenda:
   PaddleOCR per volume/velocità, MinerU per comprensione semantica.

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

### Output PaddleOCR (`ocr-tools/paddle-ocr/output/batch-2026-08-04/`)

```
01-scanned-doc/01-scanned-doc-paddle.md                      (34.627 byte — 23,3 s)
02-structured-pdf/02-structured-pdf-paddle.md                (16.269 byte — 135,5 s)
02-structured-pdf/imgs/                                      (8 immagini estratte)
03-structured-word/03-structured-word-paddle.md              (64.603 byte — 15,9 s)
03-structured-word/03-structured-word-images-ocr.md          (20.550 byte — +22,8 s)
03-structured-word/images/                                   (69 immagini estratte)
04-handwritten-italian/04-handwritten-italian-paddle.md      (4.440 byte — 3,0 s)
04-handwritten-italian/04-handwritten-italian-post-qwen36.md (3.618 byte — +601,7 s solo testo, NON affidabile)
04-handwritten-italian/04-handwritten-italian-post-qwen36-vision.md (3.847 byte — +183,9 s con visione, ✅)
timings.json
REPORT-elaborazione.md
```
