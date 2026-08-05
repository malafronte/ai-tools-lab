# Confronto MinerU vs GLM-OCR — Analisi dettagliata

> **Data del confronto**: 5 agosto 2026
> **Benchmark di riferimento MinerU**: [`malafronte/mineru-lab` - `output/batch-2026-07-28/`](https://github.com/malafronte/mineru-lab/tree/main/output/batch-2026-07-28) (28 luglio 2026)
> **Benchmark GLM-OCR**: `ocr-tools/glm-ocr/output/batch-2026-08-04/` (5 agosto 2026)
> **Hardware condiviso**: AMD Ryzen 7 8845HS, 62 GB RAM, NVIDIA RTX 4060 Laptop (8 GB VRAM)
> **Nota**: i tempi MinerU includono il cold start del container (~120 s); quelli GLM-OCR
> sono a modello caldo (Ollama, 100% GPU). Per i numeri di PaddleOCR e markitdown sui
> medesimi documenti, vedi i relativi confronti in questo repo.
>
> **Aggiornamento 5 agosto 2026 (sera) — pipeline SDK + vLLM**: GLM-OCR è stato
> testato anche con l'SDK `glmocr` (layout PP-DocLayoutV3 + OCR a regioni
> parallele) servito da **vLLM** (Docker/WSL2): totale benchmark **227,4 s**
> (vs 1479,8 s via Ollama, 6,5× più veloce; vs 255 s MinerU). Dettagli nel
> report [`output/batch-2026-08-05-vllm/REPORT-elaborazione.md`](../../glm-ocr/output/batch-2026-08-05-vllm/REPORT-elaborazione.md).
> Con questa pipeline la colonna GLM-OCR di questo confronto cambia così:

---

## 1. Panoramica

Quattro documenti di tipologia diversa (scansione, PDF digitale, DOCX, manoscritto)
elaborati con entrambi gli strumenti. I file di input sono **identici e condivisi**
tra i due benchmark: si trovano in [`ocr-tools/glm-ocr/input/`](../input/) e in
[`malafronte/mineru-lab` — `input/`](https://github.com/malafronte/mineru-lab/tree/main/input).
Per ciascuno si confrontano **qualità dell'output** e **tempo di elaborazione**.

| # | Documento | MinerU (metodo) | GLM-OCR (metodo) | Vincitore tempo | Vincitore qualità |
|---|---|---|---|---|---|
| 01 | Scansione tedesco (22 pag) | vlm-engine (167 s) | Ollama: 240,5 s / **SDK+vLLM: 70,2 s** | MinerU (1,9× vs vLLM) / **GLM-OCR 2,4×** con vLLM | **parità** |
| 02 | PDF digitale AI Report (10 pag) | hybrid-engine (51 s) | Ollama: 95,4 s / **SDK+vLLM: 31,0 s** | **GLM-OCR SDK+vLLM** (1,6×) | **MinerU**¹ |
| 03 | DOCX Godot (70 img) | hybrid-engine (16 s) | Ollama: 1101,0 s / **SDK+vLLM: 112,2 s** | **MinerU** (7× vs vLLM) | **MinerU**² (ma vLLM: 63/70) |
| 04 | Manoscritto italiano (4 pag) | vlm-engine (21 s) | Ollama: 42,9 s / **SDK+vLLM: 14,0 s** | **GLM-OCR SDK+vLLM** (1,5×) | **parità** (grezzo) |
| 04+ | Manoscritto + post-proc. (visione) | 253 s totali | Ollama: **201,7 s** / SDK+vLLM: 14,0 + 158,6 = **172,6 s** | **GLM-OCR** | **parità** |

> ¹ MinerU vince su 02 perché produce `<table>` HTML dalle tabelle del report e
> descrive i grafici; GLM-OCR (modalità Ollama a pagina intera) appiattisce tutto
> in testo lineare. Con SDK+vLLM il modello SA generare `<table>` HTML (verificato
> inviando un crop di tabella con "Table Recognition:"), ma il layout detector non
> etichetta le tabelle di questo report come regioni `table` a 150 DPI: l'output
> resta appiattito. MinerU resta il più completo su layout/tabelle/formule.
>
> ² GLM-OCR via Ollama entra in **loop di ripetizione** su 42/70 immagini del DOCX
> (27 loop puri + 15 parziali): solo 28/70 immagini vengono trascritte fedelmente.
> Con **SDK+vLLM**: 63/70 ok, 6 vuoto (immagini senza testo, saltate) e **1 loop
> residuo (1,4%)** in 112,2 s — 9,8× più veloce di Ollama. MinerU non legge le
> immagini ma non degenera mai.

---

## 2. Tabella tempi complessiva

### Tempi per documento (inferenza pura, modelli caldi)

| # | Documento | Metodo MinerU | Tempo MinerU | Metodo GLM-OCR | Tempo GLM-OCR | Rapporto |
|---|---|---|---|---|---|---|
| 01 | Scansione (22 pag) | vlm-engine | **167 s** (2'47") | OCR per pagina | **240,5 s** (4'00") | MinerU **1,4×** più veloce |
| 02 | PDF digitale (10 pag) | hybrid-engine high | **51 s** | OCR per pagina | **95,4 s** (1'35") | MinerU **1,9×** più veloce |
| 03 | DOCX (70 img) | hybrid-engine high | **16 s** | python-docx + OCR img | **1101,0 s** (18'21") | MinerU **68×** più veloce |
| 04 | Manoscritto (4 pag) | vlm-engine | **21 s** | OCR per pagina | **42,9 s** | MinerU **2×** più veloce |
| | **Totale** | | **255 s** (4'15") | | **1479,8 s** (24'40") | MinerU **5,8×** più veloce |

> 04+ post-processing (a parità di modalità, con visione): MinerU + qwen3.6:35b =
> 253 s totali (21 + 232); GLM-OCR + qwen3.6:35b vision = 42,9 + 158,8 = **201,7 s**
> totali — **parità di qualità** (entrambi recuperano "concilio di Lione" e
> "FABBRO NELLA PROPRIA FUCINA"), GLM-OCR il più veloce dei tre benchmark
> (201,7 s vs 253 s MinerU vs 186,9 s PaddleOCR con OCR in 3 s).

### Tempi totali inclusivi (con overhead / cold start)

| Strumento | Tempo elaborazione | Cold start / setup | Totale reale |
|---|---|---|---|
| MinerU (Docker, VLM precaricato) | 255 s | 120 s (avvio container) | **375 s** (6'15") |
| GLM-OCR (Ollama, GPU) | 1479,8 s | ~1 s (modello 2,9 GB già in RAM) | **~25 min** |

> Il cold start di GLM-OCR è trascurabile (modello piccolo già residente); il
> costo è nell'inferenza, dominato dall'OCR delle 70 immagini del DOCX.

---

## 3. Confronto per documento

### Documento 01 — Scansione tedesca (libro di tedesco, 22 pagine)

| Metrica | MinerU vlm-engine | GLM-OCR per pagina |
|---|---|---|
| Tempo | **167 s** (2'47") | 240,5 s (1,4× più lento) |
| Byte output | 53.138 | 35.261 |
| Modello | MinerU2.5-Pro (VLM dedicato, vLLM) | GLM-OCR 1,1B (Ollama, 100% GPU) |
| Layout/immagini | ✅ Immagini estratte e descritte | ❌ Nessuna estrazione immagini |
| Tabelle | ✅ Riconosciute come `<table>` HTML | ❌ Testo lineare |
| Qualità testo | ✅ Eccellente | ✅ Eccellente — **nessun refuso** (`Bayern` corretto, Paddle aveva `Bayem`) |
| Umlauti (ä, ö, ü, ß) | ✅ Perfetti | ✅ Perfetti |

**Verdetto qualità**: **parità** sul testo — GLM-OCR è addirittura più pulito sui
nomi propri; MinerU vince su layout (immagini descritte, tabelle strutturate).

**Verdetto tempo**: **MinerU vince** (167 s vs 240,5 s). Il VLM con vLLM e
continuous batching è più efficiente del modello 1,1B servito da Ollama in
singola pagina. Rispetto agli altri benchmark: PaddleOCR resta il più veloce
(23,3 s, 10×).

### Documento 02 — PDF digitale AI Index Report 2026 (10 pagine)

| Metrica | MinerU hybrid-engine high | GLM-OCR per pagina |
|---|---|---|
| Tempo | **51 s** | 95,4 s (1,9× più lento) |
| Byte output | 17.725 | 15.053 |
| Text layer | ✅ Estratto nativamente | ❌ OCR su rendering pagina |
| Tabelle | ✅ `<table>` HTML | ❌ **0 righe di tabella** (appiattite in testo) |
| Grafici | ✅ Estratti e descritti (VLM) | ❌ Ridotti a elenchi di testo (timeline, card modelli) |
| Immagini | ✅ Estratte e referenziate | ❌ Non estratte |
| Artefatti | `di^erentiator`, `]nance` (text layer) | Nessun artefatto di spazi; testi fedeli |
| Allucinazioni su figure | ✅ Nessuna | ✅ Nessuna (a differenza di qwen3.5:9b di markitdown) |

**Verdetto qualità**: **MinerU vince** — il layout analysis mancante di GLM-OCR
in modalità Ollama è il fattore decisivo: tabelle e grafici diventano testo
lineare. Sul testo puro la resa è fedele quanto MinerU (senza gli artefatti del
text layer, tra l'altro).

**Verdetto tempo**: **MinerU vince** (51 s vs 95,4 s). Anche PaddleOCR
PP-StructureV3 (135,5 s) era più lento di MinerU qui; GLM-OCR è più veloce di
Paddle su questo documento.

### Documento 03 — DOCX Godot Engine (70 immagini)

| Metrica | MinerU hybrid-engine high | GLM-OCR python-docx + OCR |
|---|---|---|
| Tempo | **16 s** | 0,9 s + 1101,0 s = **1101,0 s** |
| Byte output | 57.459 | 58.185 (testo) + 30.121 (OCR immagini) + raw jsonl |
| Testo e titoli | ✅ Perfetti | ✅ Buoni (tabelle DOCX appiattite; 58.185 vs 65.395 di markitdown) |
| Immagini | ✅ Estratte e referenziate `![](images/...)` | ✅ Estratte (70) e inviate all'OCR |
| OCR delle immagini | ❌ Non legge le immagini | ⚠️ **28/70 fedeli**; **42/70 degenerate** (loop di ripetizione) |
| Degenerazioni | ❌ Nessuna | ❌ 27 loop + 15 parziali (60%) |

**Verdetto qualità**: **MinerU vince** per affidabilità: non legge le immagini ma
non degenera mai. GLM-OCR trascrive fedelmente le screenshot quando il testo è
sufficiente (`Create New Node`, `Project Settings (project.godot)`, `C# v2.28.11`),
ma su 60% delle immagini entra in **loop di ripetizione deterministico**
(ripete il prompt o una frase dell'immagine; verificato: indipendente da prompt,
temperatura, resize, crop, letterbox — anche un'immagine bianca innesca il loop).

**Verdetto tempo**: **MinerU vince nettamente** (16 s vs 18'21"). Il modello OCR
1,1B impiega ~22 s per immagine (generazione bloccata a 2048 token) e PaddleOCR
sullo stesso DOCX leggeva 69/69 immagini in 22,8 s senza degenerazioni — il
confronto PaddleOCR vs GLM-OCR su questo documento è impietoso.

### Documento 04 — Manoscritto italiano (appunti sul Purgatorio, 4 pagine)

#### Confronto tempi

| Metodo | Tempo | Byte |
|---|---|---|
| MinerU vlm-engine (solo OCR) | **21 s** | 4.785 |
| MinerU + post-processing qwen3.6:35b (visione) | 21 + 232 = **253 s** | 5.410 |
| GLM-OCR (solo OCR) | 42,9 s | 4.975 |
| GLM-OCR + post-processing qwen3.6:35b (visione) | 42,9 + 158,8 = **201,7 s** | 4.966 |
| (riferimento) PaddleOCR + post (visione) | 3,0 + 183,9 = 186,9 s | 3.847 |

> **Nota metodologica**: `post_process_ocr.py` di minerU-lab passa le immagini
> delle pagine al modello (visione attiva di default, rendering 150 DPI); il
> confronto equo usa quindi la modalità **con visione** per entrambi.

#### Confronto qualità — OCR grezzo (passaggi chiave)

| Frammento | MinerU vlm-engine | GLM-OCR | Verità |
|---|---|---|---|
| Concilio | `lucilio di d'oue` | `concilio di dione del 1274` | **concilio di Lione del 1274** |
| Gran salto | `GRAN SALTTO VERIZIO 1c` | `GRAN SALTO VERSO il PARADISO` ✅ | **GRAN SALTO VERSO IL** |
| Fabbro/Fucina | `FABRO NEUA PEOPRIA FUCA` | `FABBRO NEVA PROPRIA FUCINA` | **FABBRO NELLA PROPRIA FUCINA** |
| Suffragi | `suFRA G1 DEI VIRI` | `SUPRA GI DEI VINI` | **SUFFRAGI DEI VIVI** |
| Tormento | `REARAU, TORRENTO INTERIORT` | `TORRENTO INTERIORE` | **TORMENTO INTERIORE** |
| Diaframma | n.d. | `DIAFRAMMA fra il bene e il male` ✅ | **DIAFRAMMA** |

#### Post-processing con qwen3.6:35b — qualità della correzione (visione)

| Frammento | MinerU corretto (232 s) | GLM-OCR corretto, visione (158,8 s) | Verità |
|---|---|---|---|
| Concilio | ✅ `definisce nel concilio di Lione` | ✅ `si definisce nel concilio di Lione del 1274` | **concilio di Lione del 1274** |
| Fabbro/Fucina | ✅ `FABBRO NELLA PROPRIA FUCINA` | ✅ `FABBRO NELLA PROPRIA FUCINA` | **FABBRO NELLA PROPRIA FUCINA** |
| Gran salto | ✅ `GRAN SALTO VERSO IL` | ✅ `GRAN SALTO VERSO il PARADISO` | **GRAN SALTO VERSO IL PARADISO** |
| Tormento | ✅ `MORALE, TORMENTO INTERIORE` | ✅ `MORALE, TORMENTO INTERIORE` | **TORMENTO INTERIORE** |
| Sofferenza | ✅ `sofferenza fisica` | ✅ `SOFFERENZA FISICA` | **SOFFERENZA FISICA** |
| Suffragi | ✅ `SUFFRAGI DEI VIVI` | ✅ `SUFFRAGGI DEI VIVI` | **SUFFRAGGI DEI VIVI** |
| Arbitrio | n.d. | ✅ `LIBERA ARBITRIO` | **LIBERA ARBITRIO** |

**Verdetto qualità (visione)**: **parità** — con le immagini delle pagine, lo
stesso qwen3.6:35b recupera i termini chiave da entrambi gli OCR; il grezzo
GLM-OCR è anzi leggermente più fedele su "Gran salto" e "Diaframma".

**Verdetto tempo**: **GLM-OCR vince** sul flusso completo con correzione visione
(201,7 s vs 253 s, a modello caldo).

---

## 4. Confronto architetturale

| Aspetto | MinerU | GLM-OCR (via Ollama) |
|---|---|---|
| **Tipo** | Pipeline document understanding (layout + OCR + VLM) | Modello OCR multimodale singolo (encoder-decoder GLM-V + CogViT, 0,9B/1,1B) |
| **Backends** | `vlm-engine` (VLM puro), `hybrid-engine` (text layer + VLM), `pipeline` | Ollama `/api/chat` (modello singolo); l'SDK `glmocr` aggiunge layout PP-DocLayoutV3 + OCR a regioni |
| **Modello OCR** | MinerU2.5-Pro (VLM dedicato, addestrato per document understanding) | GLM-OCR 1,1B F16 (2,9 GB VRAM), MTP + RL, 94.62 OmniDocBench V1.5 |
| **Serving** | vLLM con continuous batching (parallelo) | Ollama, 100% GPU, seriale per pagina/immagine |
| **Text layer** | ✅ Usato quando presente (hybrid) | ❌ Sempre OCR su immagine (PDF renderizzato) |
| **Layout awareness** | ✅ Colonne, sezioni, figure, tabelle, formule | ❌ In modalità Ollama singola; ✅ solo via SDK (layout detection) |
| **Immagini** | ✅ Estrae, ritaglia e **descrive** (VLM) | ✅ Trascrive il testo interno (solo se sufficiente); ❌ descrizioni |
| **Grafici** | ✅ Descritti a parole (VLM) | ❌ Appiattiti in elenchi di testo |
| **Tabelle** | ✅ HTML `<table>` | ❌ Nessuna (0 righe su 10 pagine) |
| **Formule** | ✅ LaTeX | n.d. (non testate; il modello supporta formula OCR) |
| **Office (DOCX/PPTX/XLSX)** | ✅ via conversione | ❌ Nessun parser nativo (serve python-docx esterno) |
| **Degenerazioni** | ❌ Nessuna nei test | ⚠️ **Loop di ripetizione** su immagini con poco/niente testo (60% del DOCX) |
| **Dipendenza** | Docker + vLLM + GPU (setup complesso, ~120 s cold start) | Solo Ollama (modello già in libreria, nessun download aggiuntivo, ~1 s cold start) |
| **Privacy** | ✅ Tutto locale | ✅ Tutto locale |
| **Deployment** | Container Docker (compose.yaml) | `ollama pull glm-ocr:latest` + API locale |

---

## 5. Quando usare cosa

| Scenario | Strumento | Perché |
|---|---|---|
| **Scansione di testo stampato** | **GLM-OCR o MinerU** | Qualità paritaria (anzi GLM-OCR senza refusi sui nomi); MinerU più veloce (1,4×), GLM-OCR con setup minimale. PaddleOCR resta il più veloce (10×) |
| **PDF digitale con tabelle/grafici** | **MinerU** | Layout analysis completa: tabelle HTML, figure descritte. GLM-OCR in modalità Ollama appiattisce tutto |
| **PDF digitale di solo testo** | **GLM-OCR** | Resa fedele, nessun artefatto del text layer, setup minimale |
| **DOCX con screenshot/immagini** | **PaddleOCR** | 69/69 immagini in 22,8 s senza degenerazioni; GLM-OCR legge solo il 40% (loop sul resto), MinerU non le legge |
| **Immagini isolate con testo sufficiente** | **GLM-OCR** | Trascrizioni fedeli del testo UI, ~4-10 s per immagine |
| **Immagini decorative / senza testo** | **Nessuno dei due (MinerU ok)** | GLM-OCR entra in loop di ripetizione; PaddleOCR restituisce "[nessun testo rilevato]" |
| **Manoscritto (solo OCR grezzo)** | **MinerU o GLM-OCR** | GLM-OCR più fedele su alcuni passaggi, MinerU 2× più veloce; PaddleOCR 7× più veloce di MinerU |
| **Manoscritto (con correzione)** | **GLM-OCR + post con visione** | Parità di qualità con MinerU+post e il flusso più veloce (201,7 s vs 253 s); la visione è indispensabile |
| **Batch rapido per RAG** | **PaddleOCR / MinerU** | PaddleOCR ~1 s/pagina; MinerU più veloce di GLM-OCR sui documenti interi |
| **Setup semplice e locale** | **GLM-OCR** | `ollama pull glm-ocr:latest` (2,2 GB) e si parte; niente Docker/vLLM/modelli extra |
| **Massima qualità su manoscritto** | **GLM-OCR + post-processing** | OCR veloce + correzione che recupera i termini chiave |

---

## 6. Sintesi dei risultati

### Tabella riassuntiva finale

| # | Documento | MinerU tempo | GLM-OCR tempo | MinerU qualità | GLM-OCR qualità |
|---|---|---|---|---|---|
| 01 | Scansione (22 pag) | **167 s** | 240,5 s | 9/10 (testo + layout) | 9/10 (testo perfetto, layout piatto) |
| 02 | PDF digitale (10 pag) | **51 s** | 95,4 s | **9/10** (testo + tabelle + figure) | 6/10 (testo fedele, tabelle appiattite) |
| 03 | DOCX (70 img) | **16 s** | 1101,0 s | 8/10 (testo + immagini) | 4/10 (testo ok; OCR immagini 40% utile) |
| 04 | Manoscritto (4 pag) | **21 s** | 42,9 s | 5/10 (rumoroso) | 5/10 (rumoroso, parità) |
| 04+ | Manoscritto + post-proc. (visione) | 253 s | **201,7 s** | **8/10** (recupera Lione/FUCINA) | **8/10** (recupera Lione/FUCINA) |

### Punti chiave

1. **GLM-OCR è un OCR di testo eccellente, non una pipeline di document
   understanding**: sulla stampa (01) la qualità è pari o superiore a MinerU
   (nessun refuso sui nomi propri) e il setup è il più semplice del benchmark
   (solo `ollama pull`). Ma in modalità Ollama manca la layout analysis:
   **zero tabelle, figure appiattite** (02).

2. **Il loop di ripetizione è il limite più grave**: su 42/70 immagini del DOCX
   (60%) il modello ripete all'infinito il prompt o una frase dell'immagine.
   È deterministico e irrecuperabile (verificati prompt alternativi, temperatura,
   crop, resize, letterbox) e si attiva quando l'immagine ha poco o nessun testo
   (anche un'immagine bianca). Sulle immagini con testo sufficiente la
   trascrizione è fedele.

3. **MinerU vince ovunque sui tempi**: 1,4×-68× più veloce, grazie a vLLM
   (continuous batching) e alla scelta del metodo giusto per documento
   (text layer su PDF digitali, nessuna OCR su DOCX). Il flusso GLM-OCR
   diventa competitivo solo sul **manoscritto con post-processing**: 201,7 s
   totali vs 253 s di MinerU, con parità di qualità (Lione, FUCINA recuperati).

4. **Il modello è eccezionalmente leggero**: 1,1B parametri (2,9 GB VRAM)
   contro i modelli vLLM di MinerU; il costo inferenziale (~11 s/pagina a 150
   DPI) è però superiore a quello dell'OCR CNN di PaddleOCR (~1 s/pagina).

5. **Manoscritto — la visione resta decisiva**: con le immagini delle pagine,
   il post-processing qwen3.6:35b recupera da GLM-OCR gli stessi termini chiave
   che recupera da MinerU; il grezzo GLM-OCR è anzi più fedele su "GRAN SALTO
   VERSO IL PARADISO" e "DIAFRAMMA".

6. **Architettura**: MinerU è un sistema VLM-first completo (layout, tabelle,
   formule, descrizioni); GLM-OCR è un modello OCR ad altissima efficienza con
   una pipeline SDK opzionale che non è stata esercitata in questo benchmark
   (test "puro" con Ollama). Per l'uso con tabelle/layout serve l'SDK
   `glmocr` con PP-DocLayoutV3 — possibile evoluzione di questo test.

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

### Output GLM-OCR (`ocr-tools/glm-ocr/output/batch-2026-08-04/`)

```
01-scanned-doc/01-scanned-doc-glm.md                      (35.261 byte — 240,5 s)
02-structured-pdf/02-structured-pdf-glm.md                (15.053 byte — 95,4 s)
03-structured-word/03-structured-word-glm.md              (58.185 byte — 0,9 s)
03-structured-word/03-structured-word-images-ocr.md       (30.121 byte — +1100,1 s)
03-structured-word/03-structured-word-images-raw.jsonl    (raw per immagine)
03-structured-word/images/                                (70 immagini estratte)
04-handwritten-italian/04-handwritten-italian-glm.md      (4.975 byte — 42,9 s)
04-handwritten-italian/04-handwritten-italian-post-qwen36-vision.md (4.966 byte — +158,8 s con visione, ✅)
timings.json
REPORT-elaborazione.md
```
