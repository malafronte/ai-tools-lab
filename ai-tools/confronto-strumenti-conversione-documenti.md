# Confronto degli strumenti di conversione documenti → Markdown

> **Analisi comparativa di MinerU, markitdown, PaddleOCR e GLM-OCR** basata sui
> benchmark eseguiti su **quattro documenti identici** in questo repo
> (`markitdown/`, `ocr-tools/paddle-ocr/`, `ocr-tools/glm-ocr/`) e nel repo
> [`malafronte/mineru-lab`](https://github.com/malafronte/mineru-lab).
>
> **Hardware condiviso di tutti i benchmark**: AMD Ryzen 7 8845HS, 62 GB RAM,
> NVIDIA RTX 4060 Laptop (8 GB VRAM). Windows 11.
>
> **Data di riferimento**: 5 agosto 2026.

---

## Indice

1. [TL;DR — la risposta in 30 secondi](#tldr--la-risposta-in-30-secondi)
2. [Guida rapida: scelta per tipologia di documento](#guida-rapida-scelta-per-tipologia-di-documento)
3. [I quattro strumenti in due righe](#i-quattro-strumenti-in-due-righe)
4. [Metodologia: i quattro documenti di prova](#metodologia-i-quattro-documenti-di-prova)
5. [Analisi per criterio](#analisi-per-criterio)
   - [5.1 Qualità del risultato](#51-qualità-del-risultato)
   - [5.2 Velocità di esecuzione](#52-velocità-di-esecuzione)
   - [5.3 Richieste hardware](#53-richieste-hardware)
   - [5.4 Complessità del setup](#54-complessità-del-setup)
6. [I tre utenti tipo](#i-tre-utenti-tipo)
   - [6.1 Ricercatore AI / ML](#61-ricercatore-ai--ml)
   - [6.2 Sviluppatore software esperto](#62-sviluppatore-software-esperto)
   - [6.3 Utente medio (es. insegnante)](#63-utente-medio-es-insegnante)
7. [Tabella riassuntiva finale](#tabella-riassuntiva-finale)
8. [Trasparenza metodologica e limiti](#trasparenza-metodologica-e-limiti)
9. [Riferimenti](#riferimenti)

---

## TL;DR — la risposta in 30 secondi

> **Non esiste uno strumento "migliore in assoluto"**: ognuno eccelle in un
> compito diverso. La scelta dipende dalla **tipologia di documento da
> convertire** e dall'**hardware disponibile**.

| Operazione | Strumento | Perché |
|---|---|---|
| Convertire PDF/DOCX **nativi** (con testo selezionabile) | **markitdown** | Istantaneo (4,9 s per 10 pagine), CPU-only, zero allucinazioni |
| Trascrivere **scansioni di testo stampato** (libri, moduli) | **PaddleOCR** | ~1 s/pagina su GPU — 7× più veloce di MinerU, qualità equivalente |
| Trascrivere **appunti manoscritti** in italiano | **MinerU + post-processing** (velocità) oppure **PaddleOCR/GLM-OCR + post-processing con visione** (parità qualità) | La qualità alta richiede SEMPRE un LLM vision (qwen3.6:35b) che "rivede" la grafia originale |
| Estrarre **tabelle, formule, descrizioni di immagini** | **MinerU** (semanticamente completo) o **PaddleOCR** (grafici → tabelle dati) | Solo questi due fanno layout analysis strutturata |
| Leggere il **testo dentro le immagini di un DOCX** | **PaddleOCR** | 69/69 immagini in 22,8 s — il più veloce; GLM-OCR SDK+vLLM secondo (63/70 in 112 s) |
| Avere **il setup più semplice** (nessuna GPU garantita) | **GLM-OCR** o **markitdown** | `ollama pull glm-ocr` (2,2 GB) o `pipx install markitdown` |
| **Scansioni + layout + immagini** con un solo strumento (con GPU/Docker) | **GLM-OCR SDK + vLLM** | Pipeline ufficiale: 3,2 s/pagina, 63/70 immagini DOCX, layout analysis — 6,5× più veloce di GLM-OCR via Ollama |

**La regola d'oro**: per i **manoscritti** nessuno strumento produce testo
perfetto da solo. La qualità alta si ottiene solo con un LLM vision (qwen3.6:35b,
~22 GB) che confronta l'OCR grezzo con le immagini originali delle pagine.
Questo vale per tutti e quattro gli strumenti.

---

## Guida rapida: scelta per tipologia di documento

```
Tipologia di documento da convertire
│
├─ Documento NATIVO (PDF con testo selezionabile, DOCX, PPTX, XLSX)
│  └─► markitdown  (istantaneo, CPU, semplicissimo)
│         · se serve anche layout/tabelle → MinerU o PaddleOCR
│
├─ SCAN di testo STAMPATO (libri, riviste, moduli a stampa)
│  └─► PaddleOCR  (~1 s/pagina su GPU, il più veloce)
│         · senza GPU → GLM-OCR (~11 s/pagina) o PaddleOCR CPU (~10 s/pagina)
│         · con GPU + Docker → GLM-OCR SDK+vLLM (~3 s/pagina, layout analysis incluso)
│         · se serve anche layout/immagini descritte → MinerU
│
├─ MANOSCRITTO (appunti a mano, lettere, moduli compilati a penna)
│  └─► OCR veloce + post-processing con visione (qwen3.6:35b)
│         · PaddleOCR → post  (3 s OCR + 184 s post = 187 s totali) ✅ più veloce
│         · GLM-OCR SDK+vLLM → post  (14 s OCR + 159 s post = 173 s totali) △ quasi pari (5/8 termini)
│         · GLM-OCR → post    (43 s OCR + 159 s post = 202 s totali) ✅ qualità pari
│         · MinerU → post     (21 s OCR + 232 s post = 253 s totali) ✅ qualità pari
│         · SENZA post-processing → qualità rumorosa su tutti gli strumenti
│
├─ Documento con TABELLE, FORMULE, GRAFICI
│  └─► MinerU  (tabelle HTML, formule LaTeX, immagini descritte)
│         · se i GRAFICI vanno convertiti in tabelle dati → PaddleOCR (PP-Chart2Table)
│
└─ DOCX con SCREENSHOT/immagini che contengono testo
   └─► PaddleOCR  (doc2md + OCR integrato: 69/69 immagini lette in 23 s)
          · GLM-OCR SDK+vLLM → 63/70 immagini in 112 s (loop residuo 1,4%)
          · GLM-OCR via Ollama → inaffidabile (60% in loop di ripetizione)
          · MinerU estrae le immagini ma non ne legge il testo
          · markitdown base ignora le immagini
```

> **Con una GPU NVIDIA (≥ 6 GB VRAM)** tutti e quattro gli strumenti danno il
> meglio. **Senza GPU** la combinazione consigliata è markitdown (digitali) +
> PaddleOCR 3.2.2 in CPU (scansioni, ~10 s/pagina) + Ollama in RAM per i
> manoscritti. MinerU **non è praticabile** senza GPU (vLLM richiede CUDA).

---

## I quattro strumenti in due righe

| Strumento | Che cos'è | Dove vivono i dati di questo confronto |
|---|---|---|
| **MinerU** | Pipeline di **document understanding** basata su VLM (Vision-Language Model `MinerU2.5-Pro`): analizza layout, estrae tabelle, formule, descrive immagini. Backend `vlm-engine` (VLM puro), `hybrid-engine` (text layer + VLM), `pipeline` (OCR tradizionale). | [`malafronte/mineru-lab`](https://github.com/malafronte/mineru-lab) |
| **markitdown** | **Convertitore universale** file → Markdown di Microsoft. Legge PDF, DOCX, PPTX, XLSX, HTML, immagini, audio. Con il plugin `markitdown-ocr` + un LLM vision via Ollama fa anche OCR su scansioni/manoscritti. | [`markitdown/guida-markitdown.md`](../markitdown/guida-markitdown.md) |
| **PaddleOCR** | OCR CNN-first (`PP-OCRv6`) + pipeline `PP-StructureV3` (layout, tabelle, formule, **grafici → tabelle**) + `doc2md` per Office con OCR integrato delle immagini. | [`ocr-tools/paddle-ocr/README.md`](../ocr-tools/paddle-ocr/README.md) |
| **GLM-OCR** | Modello OCR **multimodale leggero** (1,1B parametri) servito da Ollama o vLLM. Specializzato per testo stampato. Con l'SDK `glmocr` + vLLM aggiunge layout analysis (PP-DocLayoutV3) e OCR a regioni parallele (testato il 5/8/2026); con Ollama la pipeline SDK degenera in loop (non praticabile). | [`ocr-tools/glm-ocr/README.md`](../ocr-tools/glm-ocr/README.md) |

---

## Metodologia: i quattro documenti di prova

Tutti e quattro gli strumenti sono stati testati sugli **stessi quattro file**,
condivisi tra i benchmark, così da garantire un confronto diretto e ripetibile.

| # | Documento | Dimensione | Tipologia | Sfida principale |
|---|---|---|---|---|
| 01 | Scansione libro di tedesco | 22,4 MB, 22 pagine | Scansione pura, nessun text layer | OCR di stampa bilingue (tedesco/italiano), umlauti, tabelle di coniugazione |
| 02 | AI Index Report 2026 (Stanford) | 1,9 MB, 10 pagine | PDF digitale con text layer | Grafici, tabelle dati, immagini decorative |
| 03 | Guida Godot Engine in C# | 18,8 MB | DOCX con 70 immagini | Screenshot di IDE, diagrammi, testo UI dentro le immagini |
| 04 | Appunti manoscritti sul Purgatorio | 2,0 MB, 4 pagine | Manoscritto italiano scansionato | Grafia corsiva, inchiostro degradato, nessun text layer |

I file si trovano in `markitdown/input/` (ai-tools-lab) e in `mineru-lab/input/`
e sono identici. Per ogni documento sono state misurate **qualità dell'output**
ed **effettivo tempo di elaborazione**.

---

## Analisi per criterio

### 5.1 Qualità del risultato

La qualità si valuta su dimensioni diverse: **testo puro**, **layout/tabelle**,
**formule**, **immagini**, **manoscritti**. Nessuno strumento vince su tutte.

#### Testo stampato (documenti 01 e 02)

| Strumento | Documento 01 (scansione tedesca) | Documento 02 (PDF digitale) |
|---|---|---|
| **MinerU** | ✅ Eccellente, umlauti perfetti, layout completo | ✅ Testo perfetto dal text layer, tabelle HTML |
| **PaddleOCR** | ✅ Eccellente (refuso minore: `Bayem` per `Bayern`) | ⚠️ Buono ma con spazi mancanti (`betweent top`) — re-OCRizza il rendering |
| **GLM-OCR** | ✅ **Il più pulito** — zero refusi sui nomi propri, zero allucinazioni sulle figure | ✅ Testo fedele, nessun artefatto di text layer |
| **markitdown** | ✅ Eccellente con `glm-ocr` via plugin | ✅ Perfetto (usa il text layer nativo, 10,4× più veloce) |

> **Punto chiave**: sul testo stampato la qualità è **sostanzialmente pari** per
> tutti. GLM-OCR è il più pulito sui nomi propri; markitdown base è imbattibile
> sui PDF digitali perché usa direttamente il text layer senza re-OCRizzare.

#### Layout, tabelle, formule, immagini (documenti 02 e 03)

| Capacità | MinerU | PaddleOCR | GLM-OCR | markitdown |
|---|---|---|---|---|
| **Layout analysis** (colonne, sezioni) | ✅ Completo | ✅ `PP-StructureV3` | ✅ Con SDK+vLLM (PP-DocLayoutV3) / ❌ in modalità Ollama | ❌ Solo struttura logica (titoli, elenchi) |
| **Tabelle** | ✅ HTML `<table>` | ✅ Pipe-table Markdown (SLANeXt) | ⚠️ Capacità verificata (`<table>` HTML con "Table Recognition:"), ma il layout non etichetta quelle di questo report → appiattite | △ Appiattite a pipe-table |
| **Formule** | ✅ LaTeX | ✅ LaTeX (`PP-FormulaNet`) | n.d. | ❌ Non supportate |
| **Grafici → tabelle dati** | ❌ Descritti a parole | ✅ **`PP-Chart2Table`** (unico) | ❌ Appiattiti in elenchi | ❌ Ignorati |
| **Immagini** | ✅ Estrae + **descrive** (VLM: "Portrait of a smiling young girl…") | ✅ Estrae + **legge il testo interno** (69/69) | ⚠️ Ollama: 28/70 ok (42/70 in loop) / **SDK+vLLM: 63/70 ok in 112 s** | ❌ Ignorate (base) / allucinate (plugin OCR con qwen3.5:9b) |

> **Punti chiave**:
> - **MinerU** è l'unico che **descrive semanticamente** le immagini (VLM dedicato).
> - **PaddleOCR** è l'unico che converte i **grafici in tabelle dati** e legge il
>   **testo dentro le immagini dei DOCX** in tempi praticabili (22,8 s per 69 img).
> - **GLM-OCR** in modalità Ollama ha un limite grave: il 60% delle immagini con
>   poco testo entra in un **loop di ripetizione deterministico e irrecuperabile**.
>   Con **SDK+vLLM** il loop residuo è l'1,4% (63/70 immagini lette in 112 s).
> - **markitdown** con il plugin OCR e `qwen3.5:9b` **allucina** sulle immagini
>   decorative (inventa testo poetico su sfondi colorati).

#### Manoscritto italiano (documento 04)

Nessuno strumento produce testo pulito dal manoscritto grezzo. L'OCR è sempre
**rumoroso**. Esempio sul passaggio chiave "concilio di Lione del 1274":

| OCR grezzo | Output | Verità |
|---|---|---|
| MinerU vlm-engine | `lucilio di d'oue` | concilio di Lione del 1274 |
| PaddleOCR PP-OCRv6 | `loucilio di doove` | concilio di Lione del 1274 |
| GLM-OCR | `concilio di dione del 1274` | concilio di Lione del 1274 |

**La soluzione è il post-processing con visione**: un LLM potente (qwen3.6:35b)
che riceve **sia il testo OCR sia le immagini delle pagine originali** corregge i
termini chiave. Con la visione attiva, **tutti e tre gli OCR arrivano alla stessa
qualità** (concilio di Lione, FABBRO NELLA PROPRIA FUCINA, SOFFERENZA FISICA
recuperati ovunque):

| Flusso completo (OCR + post-processing con visione) | Tempo totale | Qualità |
|---|---|---|
| PaddleOCR + qwen3.6:35b | **186,9 s** | ✅ 8/10 |
| GLM-OCR + qwen3.6:35b | 201,7 s | ✅ 8/10 |
| GLM-OCR SDK+vLLM + qwen3.6:35b | 172,6 s | △ 6/10 (5/8 termini chiave) |
| MinerU + post-processing | 253 s | ✅ 8/10 |
| markitdown qwen3.6:35b diretto (senza OCR intermedio) | 293 s | △ 7/10 |

> ⚠️ **Senza visione il post-processing è inaffidabile**: se il modello correttore
> riceve solo il testo OCR (senza immagini), **inventa contenuto** invece di
> correggere ("Convivio e Commedia" al posto di "concilio di Lione"). È vero per
> tutti gli strumenti.

#### Sintesi qualità

| Criterio | Vincitore | Note |
|---|---|---|
| Testo stampato (purezza) | **GLM-OCR** / markitdown (digitali) | Nessun refuso, zero allucinazioni |
| Layout strutturato | **MinerU** | Analisi più completa e semantica |
| Tabelle | **MinerU** (HTML) / PaddleOCR (Markdown) | GLM-OCR SDK+vLLM sa produrle (`<table>` HTML verificato), ma il layout non le rileva su questo documento |
| Formule | MinerU / PaddleOCR | Entrambi in LaTeX |
| Grafici → dati | **PaddleOCR** | Unico con `PP-Chart2Table` |
| Immagini nei DOCX | **PaddleOCR** | 69/69 in 23 s; GLM-OCR SDK+vLLM secondo: 63/70 in 112 s |
| Manoscritto (grezzo) | parità | Tutti rumorosi |
| Manoscritto (+ post visione) | **parità** | Tutti recuperano i termini chiave |

---

### 5.2 Velocità di esecuzione

Tutti i tempi sono **inferenza pura a modelli caldi su GPU** (RTX 4060 Laptop),
sulla stessa macchina. Non includono il cold start (vedi §5.4).

#### Tempi per documento

| # | Documento | MinerU | PaddleOCR | GLM-OCR | markitdown |
|---|---|---:|---:|---:|---:|
| 01 | Scansione (22 pag) | 167 s | **23,3 s** ✅ | 240,5 s (Ollama) / **70,2 s (SDK+vLLM)** | 226,6 s (glm-ocr) / 606 s (qwen3.5) |
| 02 | PDF digitale (10 pag) | 51 s | 135,5 s | 95,4 s (Ollama) / **31,0 s (SDK+vLLM)** | **4,9 s** ✅ |
| 03 | DOCX (70 img) | 16 s | 38,7 s (con OCR img) | 1101,0 s (Ollama) / **112,2 s (SDK+vLLM)** | **7,0 s** (senza OCR img) |
| 04 | Manoscritto (4 pag) | 21 s | **3,0 s** ✅ | 42,9 s (Ollama) / **14,0 s (SDK+vLLM)** | 293 s |
| 04+ | Manoscritto + post visione | 253 s | **186,9 s** ✅ | 201,7 s (Ollama) / 172,6 s (SDK+vLLM) | 293 s |

#### Quando vince chi

- **PaddleOCR vince sulle scansioni e sul manoscritto**: l'OCR CNN dedicato è
  ~1 s/pagina, 7× più veloce del VLM di MinerU.
- **markitdown base vince sui documenti digitali**: usa il text layer ed è
  10× più veloce di MinerU sul PDF digitale (4,9 s vs 51 s).
- **GLM-OCR con SDK+vLLM è competitivo**: 3-10× più veloce della modalità
  Ollama su tutti i documenti (totale 227,4 s vs 1479,8 s), grazie a layout +
  OCR a regioni parallele. Resta dietro a PaddleOCR sulle scansioni pure
  (70,2 s vs 23,3 s) e sul manoscritto (14,0 s vs 3,0 s).
- **MinerU vince sui DOCX senza considerare le immagini**: 16 s vs 38,7 s di
  PaddleOCR (che però include l'OCR delle 69 immagini).
- **Il dettaglio del DOCX è istruttivo**: GLM-OCR via Ollama impiega 18 minuti
  perché il 60% delle immagini entra in loop di ripetizione; con SDK+vLLM
  legge 63/70 immagini in 112 s (1,6 s/immagine) — il loop residuo è 1/70.
  PaddleOCR sullo stesso DOCX legge 69/69 immagini in 22,8 s senza degenerazioni.

---

### 5.3 Richieste hardware

| Aspetto | MinerU | markitdown | PaddleOCR | GLM-OCR |
|---|---|---|---|---|
| **GPU obbligatoria?** | ✅ **Sì** (vLLM richiede NVIDIA CUDA) | ❌ No | ❌ No (ma consigliata) | ❌ No (Ollama) / ✅ Sì con SDK+vLLM (Docker+WSL2) |
| **VRAM minima** | 8 GB+ (VLM) | — | 4-8 GB (CUDA 11.8/12.6/12.8) | 2,9 GB (Ollama) / ~4 GB (vLLM BF16) |
| **VRAM consigliata** | 8 GB+ | — | 4-8 GB | 2,9 GB (Ollama) / 8 GB (vLLM) |
| **RAM consigliata** | 16 GB+ (container) | 16-32 GB se si usa qwen3.6:35b via Ollama | ≥16 GB per PP-StructureV3; 8 GB per solo OCR | 8 GB (Ollama) / 16 GB+ (vLLM + layout) |
| **Funziona su solo CPU?** | ❌ **No** | ✅ Sì | ✅ Sì (10-17× più lento) | ✅ Sì (Ollama, più lento) / ❌ No con vLLM |
| **Disk modelli** | ~10+ GB (container Docker) | 0,9-22 GB (modelli Ollama) | ~2 GB + ~1,5 GB CUDA | **2,2 GB** (Ollama) / ~2,5 GB BF16 + immagine vLLM ~6 GB (Docker) |

#### Il caso CPU-only

In assenza di una GPU NVIDIA:

- **MinerU è escluso**: vLLM richiede CUDA e un kernel Linux. La versione
  "nativa Windows" usa `transformers` ma richiede comunque una GPU CUDA.
- **PaddleOCR funziona** ma ~10× più lento (scansione: 10,3 s/pagina invece di
  1,0; manoscritto: 7,9 s/pagina invece di 0,75). ⚠️ Usare `paddlepaddle==3.2.2`:
  il wheel 3.3.1 ha un bug CPU noto (`NotImplementedError`, issue
  [`PaddlePaddle/PaddleOCR#18162`](https://github.com/PaddlePaddle/PaddleOCR/issues/18162)).
- **markitdown funziona benissimo sui digitali** (text layer, CPU, 4,9 s); l'OCR
  via Ollama funziona in RAM ma è lento (~5 min per 4 pagine di manoscritto).
- **GLM-OCR funziona** via Ollama anche in CPU (modello 1,1B), più lento ma
  praticabile per volumi modesti.

#### Il "costo" del manoscritto

La vera qualità sul manoscritto richiede **qwen3.6:35b-a3b-mtp** (~22 GB) per il
post-processing con visione. È una risorsa pesante, ma è **comune a tutti gli
approcci**: non c'è scampo. Senza questo modello (o un cloud equivalente come
MiMo-V2.5 con thinking), la qualità del manoscritto resta rumorosa per tutti e
quattro gli strumenti.

---

### 5.4 Complessità del setup

Ordinati dal più semplice al più complesso.

#### 🟢 GLM-OCR — setup minimale (5 minuti)

```powershell
ollama pull glm-ocr:latest   # 2,2 GB, un comando
uv venv .venv && uv pip install -r requirements.txt
```

Niente Docker, niente vLLM, nessun download di modelli aggiuntivi. Il modello è
già nella libreria Ollama. Ideale per partire subito.

> **Per la pipeline completa (layout + OCR a regioni, testata il 5/8/2026)**:
> serve l'SDK `glmocr` + vLLM via Docker/WSL2 (deploy tipo MinerU). Il modello
> Ollama NON supporta l'OCR a regioni dell'SDK (loop di ripetizione sistematici).
> Guida dettagliata (container, fix, uso da CLI):
> [`ocr-tools/glm-ocr/guida-installazione-vllm.md`](../ocr-tools/glm-ocr/guida-installazione-vllm.md).

#### 🟢 markitdown — setup semplice (10 minuti)

```powershell
pipx install "markitdown[all]"
pipx inject markitdown markitdown-ocr openai
ollama pull qwen3.5:9b        # o glm-ocr per le scansioni
```

CLI singola richiamabile da qualunque shell. Per l'OCR serve il wrapper
`scripts/markitdown-ocr.py` con uno shim `.cmd` (documentato nella guida). Lo
splitting per pagina e la correzione del bug "thinking" dei modelli Ollama
recenti sono già gestiti dal wrapper.

#### 🟡 PaddleOCR — setup medio (30 minuti la prima volta)

```powershell
uv venv .venv --python 3.12.13
uv pip install paddlepaddle-gpu --index-url https://www.paddlepaddle.org.cn/packages/stable/cu126/
uv pip install -r requirements.txt
uv pip install "paddlex[ocr]==3.7.2" "paddleocr[doc2md]"
```

Il **primo avvio** di `PP-StructureV3` è lento (~40 min) ma è quasi interamente
**download dei modelli** da HuggingFace (~2 GB: PP-FormulaNet, SLANeXt,
PP-Chart2Table). A modelli scaricati, l'inizializzazione misura ~50 s una tantum
per processo. Esiste anche una CLI pubblica (`paddleocr doc2md`).

⚠️ **Avvertenza**: il wheel `paddlepaddle` 3.3.1 ha un bug CPU (issue #18162). Su
macchina senza GPU installare `paddlepaddle==3.2.2`.

#### 🔴 MinerU — setup complesso (1-2 ore la prima volta)

Due opzioni, entrambe complesse:

- **Docker** (preferita per batch/API): richiede Docker Desktop + WSL2, build
  dell'immagine (10-20 min per il download dei modelli), gestione container,
  cold start di ~120 s, `--gpu-memory-utilization` da calibrare. vLLM è
  Linux-only: su Windows passa attraverso WSL2.
- **Nativa Windows**: venv Python 3.13, swap manuale `torch` CPU → CUDA cu130,
  dipendenze aggiuntive (`albumentations`, `hf_xet`), gestione dei servizi
  (CLI/API/Gradio una modalità alla volta).

**Regola d'oro**: su 8 GB VRAM i servizi che caricano il VLM sono **alternativi**
— non avviarne due contemporaneamente. MinerU e Ollama competono per la stessa
VRAM: il workflow manoscritto è **sequenziale** (parsing → ferma MinerU →
post-processing con Ollama).

Guida completa: [`mineru-opzioni-installazione.md`](https://github.com/malafronte/mineru-lab/blob/main/mineru-opzioni-installazione.md) (Docker) e
[`mineru-installazione-nativa-windows.md`](https://github.com/malafronte/mineru-lab/blob/main/mineru-installazione-nativa-windows.md) (nativa).

---

## I tre utenti tipo

> Non esiste lo strumento migliore in assoluto: esiste lo strumento migliore
> **per le proprie esigenze**. Qui sotto tre profili ricorrenti, con la raccomandazione
> e il perché.

### 6.1 Ricercatore AI / ML

> **Profilo**: prepara corpora per addestramento, fine-tuning o valutazione di
> modelli LLM; costruisce dataset RAG; ha bisogno di output strutturati e
> riproducibili. Ha tipicamente una workstation con GPU. La qualità strutturale
> del dato estratto conta più della velocità.

**Strumento raccomandato: MinerU (backend `hybrid-engine`) come motore principale + PaddleOCR per i volumi OCR.**

| Esigenza del ricercatore | Strumento | Perché |
|---|---|---|
| Corpus strutturato con tabelle HTML, formule LaTeX, descrizioni semantiche delle immagini | **MinerU** `hybrid-engine` `effort=high` | È l'unico che descrive le immagini (VLM dedicato `MinerU2.5-Pro`) e produce `<table>` HTML e formule LaTeX in una sola passata |
| Batch di documenti scansionati per RAG | **PaddleOCR** | ~1 s/pagina su GPU, qualità equivalente a MinerU sul testo, 7× più veloce |
| Scansioni con struttura del documento (RAG semantico) | **GLM-OCR SDK+vLLM** (alternativa) | 3,2 s/pagina + layout analysis con un solo servizio vLLM; qualità testuale eccellente |
| OCR di volumi enormi di testo stampato | **PaddleOCR** PP-OCRv6 | Throughput imbattibile su GPU; per corpora da migliaia di pagine |
| Estrazione di grafici come tabelle dati (per dataset numerici) | **PaddleOCR** `PP-Chart2Table` | Unico strumento che converte i grafici in tabelle |
| Documenti digitali (PDF con text layer) per corpora puliti | **markitdown** base | 10× più veloce di MinerU, testo perfetto, zero allucinazioni |
| Manoscritti storici / appunti per dataset speciali | **MinerU + post-processing** | OCR veloce del VLM + correzione con visione = qualità massima |

**Perché MinerU come motore principale**: il VLM `MinerU2.5-Pro` è addestrato
specificamente per il document understanding (score 95,69 su OmniDocBench). Per
un ricercatore che costruisce dati di addestramento, la capacità di estrarre
**contenuto semantico strutturato** (tabelle, formule, didascalie, relazioni tra
elementi di layout) è il valore aggiunto che nessun altro strumento offre allo
stesso livello. L'API REST + il serving vLLM con continuous batching permettono
di processare decine di documenti in parallelo.

**Perché PaddleOCR come complemento**: quando il volume conta (RAG su migliaia di
pagine) o quando servono i dati numerici dai grafici, PaddleOCR copre i due casi
in cui MinerU è meno efficiente.

**Setup tipico del ricercatore**: workstation Linux o Windows + WSL2 con GPU
NVIDIA ≥ 8 GB VRAM (16 GB+ consigliata per batch concorrenti). Tempo di setup
accettabile (ore, non giorni) rispetto al valore estratto.

---

### 6.2 Sviluppatore software esperto

> **Profilo**: integra la conversione documenti in pipeline, API, servizi; vuole
> controllo, riproducibilità, programmabilità; costruisce prodotti che processano
> documenti dei clienti. Cerca il miglior rapporto velocità/flessibilità.

**Strumento raccomandato: PaddleOCR come backend principale + markitdown per la conversione universale rapida.**

| Esigenza dello sviluppatore | Strumento | Perché |
|---|---|---|
| API/CLI integrabile in un servizio, throughput alto, riproducibilità | **PaddleOCR** | CLI pubblica (`paddleocr doc2md`), Python API, batch interno, ~1 s/pagina; modelli deterministici (a differenza dei VLM) |
| Gestione di DOCX con screenshot (appunti interni, documentazione tecnica) | **PaddleOCR** | `doc2md` + OCR integrato legge 69 immagini in 23 s — caso d'uso ricorrente nello sviluppo |
| Conversione rapida "universale" di qualsiasi formato in Markdown per pipeline | **markitdown** | Un'unica CLI per PDF, DOCX, PPTX, XLSX, HTML, immagini, audio; CPU-only, nessuna GPU richiesta |
| Estrazione di dati strutturati da PDF (tabelle, grafici → JSON/CSV) | **PaddleOCR** `PP-StructureV3` + `PP-Chart2Table` | Unico che trasforma grafici in tabelle dati — prezioso per data extraction |
| Document understanding semantico (descrizione immagini per prodotti AI-first) | **MinerU** via API REST | Lo espone come microservizio con vLLM; descrizioni VLM come valore di prodotto |
| Pipeline OCR su volumi enormi con budget hardware contenuto | **PaddleOCR** su GPU anche modesta (4 GB VRAM) | Rapporto costo/throughput imbattuto |
| Servizio OCR VLM con layout per scansioni (se già su Docker) | **GLM-OCR SDK+vLLM** | Un solo container vLLM: layout + OCR a regioni + API OpenAI-compatible; 63/70 immagini DOCX in 112 s |

**Perché PaddleOCR come backend principale**: per uno sviluppatore la combinazione
di **determinismo** (modelli CNN, non VLM non-deterministici), **velocità**
(~1 s/pagina), **flessibilità** (CLI + Python API + server PaddleX) e
**complettezza funzionale** (OCR + layout + tabelle + grafici + Office nativo)
è la più adatta a costruire servizi riproducibili. Inoltre legge il testo dentro
le immagini dei DOCX — un caso d'uso che si presenta spesso nella documentazione
tecnica aziendale.

**Perché markitdown come "coltellino svizzero"**: quando il servizio deve
accettare qualunque formato in ingresso e produrre Markdown pulito, markitdown è
la scelta più semplice ed efficace. Costa ~5 s per documento, gira in CPU, e non
ha il sovraccarico di Docker/vLLM.

**Setup tipico dello sviluppatore**: container Docker con PaddleOCR + GPU (anche
4 GB VRAM bastano) e un sidecar markitdown CPU. Per servizi che richiedono
comprensione semantica delle immagini, aggiungere MinerU come servizio dedicato.

---

### 6.3 Utente medio (es. insegnante)

> **Profilo**: deve convertire materiali didattici eterogenei — dispense PDF,
> verifiche scansionate, appunti a mano degli studenti, documenti Office.
> **Non ha una GPU dedicata** (o ha un laptop senza CUDA), non vuole Docker, ha
> bisogno di qualcosa che "funzioni e basta". La qualità del manoscritto non
> deve essere editoriale, ma leggibile.

**Strumento raccomandato: markitdown (documenti nativi) + GLM-OCR (scansioni di stampa) + PaddleOCR CPU per i volumi. Per il manoscritto, onestà sui limiti.**

| Esigenza dell'insegnante | Strumento | Perché |
|---|---|---|
| Dispense PDF / DOCX native (la maggior parte dei materiali) | **markitdown base** | Istantaneo (4,9 s), CPU, `pipx install` semplice; niente GPU, niente Docker |
| Verifiche/quiz scansionati (testi a stampa) | **GLM-OCR** via Ollama | `ollama pull glm-ocr` (2,2 GB), setup più semplice in assoluto, qualità di stampa pari o superiore agli altri |
| Moduli compilati a mano / appunti degli studenti | **Onestà**: qualità alta richiede qwen3.6:35b (~22 GB RAM) | Vedi sotto |
| Batch di una cartella di verifiche | **markitdown** in loop PowerShell (digitali) o PaddleOCR CPU (scansioni) | Entrambi CPU-only e sufficienti per volumi didattici |
| (Con GPU) Scansioni + struttura del documento | **GLM-OCR SDK + vLLM** | 3,2 s/pagina con layout analysis; richiede Docker/WSL2 (vedi README glm-ocr) |

#### Il caso delicato: il manoscritto a scuola

L'insegnante che vuole digitalizzare gli appunti a mano degli studenti si scontra
con un limite onesto: **la qualità alta sul manoscritto richiede un modello
grande** (qwen3.6:35b, ~22 GB di RAM) per il post-processing con visione. Su una
macchina senza GPU questo è lento (~5 min per 4 pagine) e richiede molta RAM.

Tre strade oneste:

1. **Accettare la qualità rumorosa dell'OCR grezzo**: PaddleOCR CPU legge 4 pagine
   di manoscritto in ~32 s (8 s/pagina in CPU) ma il testo è rumoroso (`loucilio di
   doove` per "concilio di Lione"). Va bene per indicizzare e cercare, non per
   citazioni.
2. **Usare il cloud per il post-processing**: servizi come OpenCode Go con
   MiMo-V2.5 (thinking integrato) correggono il manoscritto a $0,14-$0,28 per
   milione di token. Per pochi documenti il costo è trascurabile. **Non usarlo
   su materiale sensibile degli studenti** (privacy).
3. **Investire in RAM**: se la macchina ha ≥ 32 GB RAM, qwen3.6:35b via Ollama
   gira anche in CPU (lento, ~5 min/4 pagine, ma qualità alta e tutto locale).

> **Trasparenza**: per l'utente medio senza GPU, il manoscritto è lo scenario
> più difficile. La raccomandazione realistica è: **markitdown + GLM-OCR coprono
> il 90% dei materiali didattici** (digitali e stampa); per il manoscritto,
> valutare caso per caso se serve la qualità editoriale o se basta l'OCR grezzo.

#### Il setup ideale dell'insegnante (5 comandi)

```powershell
# 1. markitdown per i documenti nativi (PDF, DOCX, PPTX)
pipx install "markitdown[all]"

# 2. Ollama + GLM-OCR per le scansioni di stampa
ollama pull glm-ocr:latest

# 3. Plugin OCR di markitdown (per usare GLM-OCR dalla CLI markitdown)
pipx inject markitdown markitdown-ocr openai

# 4. (opzionale) PaddleOCR per batch di scansioni — CPU, paddle 3.2.2
uv venv .venv-cpu --python 3.12.13
uv pip install --python .venv-cpu\Scripts\python.exe "paddlepaddle==3.2.2"
uv pip install --python .venv-cpu\Scripts\python.exe -r paddle-ocr/requirements.txt

# 5. (opzionale, solo per manoscritti di qualità) qwen3.6:35b
ollama pull qwen3.6:35b-a3b-mtp-q4_K_M   # 22 GB, richiede RAM capiente
```

Con questo setup l'insegnante converte:
- PDF/DOCX nativi → `markitdown file.pdf -o out.md` (istantaneo)
- Scansioni di stampa → `markitdown-ocr scan.pdf -o out.md --model glm-ocr --ocr-only` (~11 s/pagina)
- Batch di verifiche → PaddleOCR CPU o loop markitdown

---

## Tabella riassuntiva finale

### Per criterio (voto 1-5)

| Criterio | MinerU | markitdown | PaddleOCR | GLM-OCR |
|---|:---:|:---:|:---:|:---:|
| **Qualità testo stampato** | 5 | 5 (digitali) / 4 (OCR) | 4 | **5** |
| **Qualità layout/tabelle/formule** | **5** | 2 | 4 | 2 (SDK+vLLM: layout ✅, tabelle ⚠️ su questo doc) |
| **Qualità manoscritto (grezzo)** | 3 | 2 | 3 | 3 |
| **Qualità manoscritto (+ post visione)** | **5** | 4 | **5** | 4 (SDK+vLLM) / **5** (Ollama) |
| **Velocità su digitali** | 3 | **5** | 3 | 3 (Ollama) / 4 (SDK+vLLM) |
| **Velocità su scansioni** | 4 | 3 | **5** | 2 (Ollama) / 3 (SDK+vLLM) |
| **Velocità su manoscritto** | 4 | 1 | **5** | 3 (Ollama) / 4 (SDK+vLLM) |
| **Leggerezza hardware** | 1 | 4 | 3 | **5** (Ollama) / 2 (vLLM) |
| **Funzionamento CPU-only** | 0 | 4 | 3 | 4 (Ollama) / 0 (vLLM) |
| **Semplicità setup** | 1 | 4 | 3 | **5** (Ollama) / 2 (vLLM) |
| **Affidabilità / niente degenerazioni** | 5 | 3 (plugin) | **5** | 2 (Ollama, loop) / 4 (SDK+vLLM, 1,4%) |

### Per utente tipo (raccomandazione finale)

| Utente | Setup raccomandato | Perché |
|---|---|---|
| **🧪 Ricercatore AI/ML** | **MinerU** (motore principale, VLM semantico) + **PaddleOCR** (volumi OCR + grafici→tabelle) | Estrazione strutturata completa, batch via vLLM, unica pipeline con descrizioni semantiche delle immagini |
| **💻 Sviluppatore** | **PaddleOCR** (backend deterministico e veloce) + **markitdown** (conversione universale) + **MinerU** (servizio semantico opzionale) | Riproducibilità, API, throughput, doc2md con OCR immagini, miglior rapporto costo/flessibilità |
| **🎓 Utente medio (insegnante)** | **markitdown** (documenti nativi, CPU) + **GLM-OCR** (scansioni di stampa, Ollama) | Setup più semplice, nessuna GPU richiesta, copre il 90% dei materiali didattici; per il manoscritto, valutare RAM/cloud |

---

## Trasparenza metodologica e limiti

Questa analisi si basa su **benchmark reali eseguiti su una singola macchina**
(AMD Ryzen 7 8845HS, 62 GB RAM, RTX 4060 Laptop 8 GB VRAM, Windows 11). I
limiti da tenere presenti:

1. **Hardware specifico**: i tempi sono indicativi. Su hardware diverso (GPU
   più potente, nessuna GPU, più RAM) le gerarchie di velocità possono cambiare.
   La struttura qualitativa delle raccomandazioni resta valida.

2. **Quattro documenti di prova**: il campione è piccolo ma eterogeneo
   (scansione, PDF digitale, DOCX con immagini, manoscritto). Documenti molto
   diversi (es. PDF di sole formule, manoscritti in altre lingue, documenti
   giuridici con note a piè di pagina complesse) potrebbero dare risultati diversi.

3. **Manoscritto italiano**: l'analisi del manoscritto è specifica per la grafia
   corsiva italiana. Manoscritti in altre lingue o con grafie diverse possono
   comportarsi differentemente.

4. **GLM-OCR testato in due modalità (5 agosto 2026)**: oltre alla modalità
   Ollama (a pagina intera), è stata esercitata la pipeline SDK `glmocr`
   (layout PP-DocLayoutV3 + OCR a regioni parallele) con backend **Ollama** e
   **vLLM** (Docker/WSL2). Esito: SDK+Ollama **non praticabile** (le regioni
   degenerano in loop di ripetizione sistematici — il renderer custom di
   Ollama rompe l'EOS sui crop); SDK+vLLM **funziona** ed è 3-10× più veloce
   della modalità Ollama, con layout analysis e loop residui all'1,4%. Limiti
   residui: le tabelle di questo report non vengono etichettate `table` dal
   layout detector a 150 DPI (la capacità di generarle è verificata a parte),
   e sul manoscritto il post-processing recupera 5/8 termini chiave (vs 8/8
   del flusso Ollama). Analisi completa:
   [`ocr-tools/glm-ocr/output/batch-2026-08-05-sdk/ANALISI-SDK.md`](../ocr-tools/glm-ocr/output/batch-2026-08-05-sdk/ANALISI-SDK.md)
   e report
   [`batch-2026-08-05-vllm`](../ocr-tools/glm-ocr/output/batch-2026-08-05-vllm/REPORT-elaborazione.md).

5. **Post-processing del manoscritto**: tutti i benchmark del manoscritto
   "corretto" usano lo stesso modello (`qwen3.6:35b-a3b-mtp`) con le immagini
   delle pagine (visione attiva). La qualità del risultato dipende **dal modello
   correttore**, non dall'OCR di partenza — a parità di visione, tutti gli OCR
   arrivano agli stessi termini chiave.

6. **Cold start non incluso nei tempi**: MinerU richiede ~120 s di avvio del
   container Docker (una tantum); PaddleOCR ~50 s di inizializzazione della
   pipeline (una tantum per processo, più ~40 min di download modelli al primo
   avvio assoluto); GLM-OCR e markitdown hanno cold start trascurabile se il
   modello Ollama è già in RAM.

7. **markitdown plugin OCR con `qwen3.5:9b`** è **sconsigliato** sui PDF
   digitali con immagini decorative: produce allucinazioni gravi (testo
   inventato su sfondi colorati). Il plugin va usato solo su scansioni pure con
   `glm-ocr` o `qwen3.6:35b`, mai sui digitali.

8. **PaddleOCR wheel 3.3.1 su CPU**: bug noto e aperto
   ([`PaddlePaddle/PaddleOCR#18162`](https://github.com/PaddlePaddle/PaddleOCR/issues/18162)).
   Su macchina senza GPU installare `paddlepaddle==3.2.2`.

---

## Riferimenti

### Benchmark di origine (dati grezzi)

| Strumento | Documentazione principale | Report di elaborazione | Confronto formale |
|---|---|---|---|
| **MinerU** | [`mineru-lab/README.md`](https://github.com/malafronte/mineru-lab/blob/main/README.md) | [`output/batch-2026-07-28/REPORT-elaborazione.md`](https://github.com/malafronte/mineru-lab/tree/main/output/batch-2026-07-28) | — (riferimento) |
| **markitdown** | [`markitdown/guida-markitdown.md`](../markitdown/guida-markitdown.md) | [`markitdown/output/`](../markitdown/output/) | [`markitdown/confronto-minerU/CONFRONTO-MINERU-vs-MARKITDOWN.md`](../markitdown/confronto-minerU/CONFRONTO-MINERU-vs-MARKITDOWN.md) |
| **PaddleOCR** | [`ocr-tools/paddle-ocr/README.md`](../ocr-tools/paddle-ocr/README.md) | [`paddle-ocr/output/batch-2026-08-04/REPORT-elaborazione.md`](../ocr-tools/paddle-ocr/output/batch-2026-08-04/REPORT-elaborazione.md) | [`paddle-ocr/confronto-minerU/CONFRONTO-MINERU-vs-PADDLEOCR.md`](../ocr-tools/paddle-ocr/confronto-minerU/CONFRONTO-MINERU-vs-PADDLEOCR.md) |
| **GLM-OCR** | [`ocr-tools/glm-ocr/README.md`](../ocr-tools/glm-ocr/README.md) · [guida installazione vLLM](../ocr-tools/glm-ocr/guida-installazione-vllm.md) | [`glm-ocr/output/batch-2026-08-04/REPORT-elaborazione.md`](../ocr-tools/glm-ocr/output/batch-2026-08-04/REPORT-elaborazione.md) (Ollama) · [`batch-2026-08-05-vllm/REPORT-elaborazione.md`](../ocr-tools/glm-ocr/output/batch-2026-08-05-vllm/REPORT-elaborazione.md) (SDK+vLLM) · [`ANALISI-SDK.md`](../ocr-tools/glm-ocr/output/batch-2026-08-05-sdk/ANALISI-SDK.md) | [`glm-ocr/confronto-minerU/CONFRONTO-MINERU-vs-GLMOCR.md`](../ocr-tools/glm-ocr/confronto-minerU/CONFRONTO-MINERU-vs-GLMOCR.md) |

### Documenti di input (condivisi)

I quattro file di prova sono identici in tutte le cartelle di benchmark e si
trovano in `markitdown/input/`, `ocr-tools/paddle-ocr/input/`,
`ocr-tools/glm-ocr/input/` (ai-tools-lab) e `mineru-lab/input/`.

### Repo ufficiali

- [MinerU](https://github.com/opendatalab/MinerU) — OpenDataLab, VLM document parsing
- [markitdown](https://github.com/microsoft/markitdown) — Microsoft, convertitore universale
- [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) — PaddlePaddle, OCR + document understanding
- [GLM-OCR](https://github.com/zai-org/GLM-OCR) — zai-org, modello OCR multimodale
- [Ollama](https://ollama.com/) — runtime LLM locale

---

*Analisi basata sui benchmark eseguiti tra il 28 luglio e il 5 agosto 2026 sui
quattro documenti di prova condivisi. Tutti i tempi e i voti di qualità derivano
dai report di elaborazione citati nei riferimenti.*
