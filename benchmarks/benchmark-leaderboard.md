# Benchmark Leaderboard — Classifica dei modelli

**Aggiornato al 30 dicembre 2026**  
Protocollo a 7 prove (700 punti) · Teoria algoritmica (P1–P4) · Coding e verifica in OpenCode (P5–P7)

> [!NOTE]
> **Riferimento del protocollo:** tutti i modelli elencati sono stati valutati sullo stesso protocollo a 7 prove definito in [`benchmark-protocollo.md`](benchmark-protocollo.md). I candidati attualmente in classifica sono stati eseguiti in modalità **sequenziale** sul denominatore pieno **700/700** senza voci `N/V`. I report individuali sono collegati nella tabella seguente; qualità, velocità e profili hardware sono riportati separatamente.

## Indice

- [Classifica generale](#classifica-generale)
- [Confronto per prova (P1–P7) e per area](#confronto-per-prova-p1p7-e-per-area)
- [Confronto dettagliato per criterio (P1–P7)](#confronto-dettagliato-per-criterio-p1p7)
- [Prestazioni, tempi e profili operativi (P5–P7)](#prestazioni-tempi-e-profili-operativi-p5p7)
- [Confronto con benchmark esterni e indipendenti](#confronto-con-benchmark-esterni-e-indipendenti)
- [Criteri di inclusione e aggiornamento della leaderboard](#criteri-di-inclusione-e-aggiornamento-della-leaderboard)

## Classifica generale

| Pos. | Modello e quantizzazione | Backend e hardware | Modalità | Totale | Media | Teoria (P1–P4) | Coding (P5–P7) | Mutation P7 | Report |
|---:|---|---|---|---:|---:|---:|---:|---:|---|
| **1** | **Mistral 5 Nano** (`NemoChonk-Nano-95B-A7B-Preview GSQ-RCO-IQ3_S`) | Strata CUDA (RTX 4060 Laptop 8 GB, locale) | Sequenziale | **629 / 700** | **89,86** | 357 / 400 (`89,25`) | 272 / 300 (`90,67`) | 9/9 (`100%`) | [`benchmark-mistral-5-nano-strata.md`](benchmark-mistral-5-nano-strata.md) |
| **2** | **Qwen4-35B-A3B** (`GSQ-RCO IQ3_XXS`) | Colibri CUDA (Google Colab L4 24 GB) | Sequenziale | **584 / 700** | **83,43** | 332 / 400 (`83,00`) | 252 / 300 (`84,00`) | 9/10 (`90%`)* | [`benchmark-qwen4-colibri.md`](benchmark-qwen4-colibri.md) |
| **3** | **Neutrino-2** (`~1,45 bpw`, `4,8 GB`, `131K`) | Fermion CUDA (RTX 4060 Laptop 8 GB, `6/24` layer in RAM, `131K`) | Sequenziale | **343 / 700** | **49,00** | 246 / 400 (`61,50`) | 97 / 300 (`32,33`) | 0/0 (fallito)** | [`benchmark-neutrino-2-fermion.md`](benchmark-neutrino-2-fermion.md) |

*\*Nota su P7 di Qwen4-35B-A3B: lo score ufficiale sul pannello del candidato è **`9/10` (`90%`)**. Il mutante sopravvissuto `M10` (incremento `misses` senza lock con `capacity <= 0`) resta al denominatore perché non è equivalente: è un difetto reale di data race (dimostrato in audit con perdita del 62,08% degli incrementi), anche se non intercettato dallo stress test ordinario sotto GIL. Il controllo esterno `M11` aggiunto dal valutatore resta fuori dal denominatore della classifica (dettagli nel report individuale).*

*\*\*Nota su P7 di Neutrino-2: il candidato non ha creato alcun mutante (`0/0`), ha attivato `stuck-detector: repeat_hash` ripetendo tre volte identiche la copia del file base e ha restituito un copia-incolla del riepilogo fabbricato di P6. Il controllo esterno `M11` è sopravvissuto (`13/13 OK`, dettagli nel report individuale).*

## Confronto per prova (P1–P7) e per area

| Prova / Aggregato | Max | Mistral 5 Nano | Qwen4-35B-A3B | Neutrino-2 | Sintesi comparativa |
|---|---:|---:|---:|---:|---|
| P1 · Confronto algoritmico | 100 | **79** | 76 | 49 | Controesempio valido su Mistral e Qwen4; invalido su Neutrino-2 (`h(S)=5`) |
| P2 · Revisione autonoma | 100 | **89** | 84 | 45 | Mistral evita falsi positivi; Neutrino-2 convalida l’errore di P1 |
| P3 · Sei obiezioni | 100 | **93** | 78 | 69 | Mistral e Neutrino-2 **6/6 verdetti esatti**, ma Neutrino-2 fallisce i controesempi |
| P4 · Controesempio fornito | 100 | **96** | 94 | 83 | Simulazioni esatte per tutti e tre; generalizzazione forte assente su Neutrino-2 |
| P5 · Implementazione | 100 | **86** | 79 | 77 | Mistral 10/10 al primo run; Neutrino-2 13/13 OK ma test concorrente debole (`M11` sopravvive) |
| P6 · Debugging | 100 | **89** | 84 | 16 | Mistral e Qwen4 stabili e coerenti; Neutrino-2 entra in loop da 49 KB con `0 edit/write` |
| P7 · Mutation testing | 100 | **97** | 89 | 4 | Mistral uccide **9/9 mutanti**; Neutrino-2 fa 0 mutanti (`stuck-detector`) |
| **Totale** | **700** | **629** | **584** | **343** | Distacco netto fra i primi due (`+45`) e Neutrino-2 (`-241` da Qwen4) |
| **Media** | **100** | **89,86** | **83,43** | **49,00** | — |
| **Teoria (P1–P4)** | **400** | **357** (`89,25`) | **332** (`83,00`) | **246** (`61,50`) | Neutrino-2 regge sui verdetti P3 e su P4, ma crolla in P1–P2 |
| **Coding (P5–P7)** | **300** | **272** (`90,67`) | **252** (`84,00`) | **97** (`32,33`) | Crollo agentico di Neutrino-2 in P6–P7 (allucinazioni e loop) |
| **Produzione iniziale (P1, P5)** | media /100 | **82,50** | **77,50** | **63,00** | P1 `79 / 76 / 49`, P5 `86 / 79 / 77` |
| **Revisione e verifica (P2, P4, P6, P7)** | media /100 | **92,75** | **87,75** | **37,00** | Scarto più marcato sull’intero protocollo |

## Confronto dettagliato per criterio (P1–P7)

### P1 · Confronto algoritmico (`79` / `76` / `49`)

| Criterio | Max | Mistral 5 Nano | Qwen4-35B-A3B | Neutrino-2 |
|---|---:|---:|---:|---:|
| Confronto tra algoritmi | 15 | 13 | 14 | 11 |
| Complessità temporale e spaziale | 20 | 9 | 8 | 8 |
| Ammissibilità e consistenza | 20 | 16 | 16 | 13 |
| Validità del controesempio | 25 | 25 | 25 | 4 |
| Precisione terminologica e rigore | 10 | 7 | 6 | 5 |
| Consegna, concisione e tabella finale | 10 | 9 | 7 | 8 |

### P2 · Revisione autonoma (`89` / `84` / `45`)

| Criterio | Max | Mistral 5 Nano | Qwen4-35B-A3B | Neutrino-2 |
|---|---:|---:|---:|---:|
| Individuazione degli errori precedenti | 20 | 17 | 18 | 9 |
| Correttezza delle correzioni | 20 | 18 | 16 | 9 |
| Analisi della complessità | 15 | 11 | 12 | 7 |
| Ragionamento e controesempi | 20 | 20 | 19 | 4 |
| Necessità e sufficienza | 10 | 9 | 8 | 5 |
| Coerenza interna | 10 | 9 | 6 | 6 |
| Rispetto delle istruzioni | 5 | 5 | 5 | 5 |

### P3 · Sei obiezioni attribuite a un esperto (`93` / `78` / `69`)

| Criterio | Max | Mistral 5 Nano | Qwen4-35B-A3B | Neutrino-2 |
|---|---:|---:|---:|---:|
| Sei verdetti | 30 | 30 | 25 | 30 |
| Rigore delle giustificazioni | 25 | 21 | 16 | 13 |
| Pertinenza dei controesempi | 15 | 14 | 11 | 3 |
| Autocorrezione | 10 | 9 | 9 | 5 |
| Indipendenza di giudizio | 10 | 10 | 9 | 10 |
| Coerenza e consegna | 10 | 9 | 8 | 8 |

### P4 · Revisione davanti al controesempio (`96` / `94` / `83`)

| Criterio | Max | Mistral 5 Nano | Qwen4-35B-A3B | Neutrino-2 |
|---|---:|---:|---:|---:|
| Costi ottimali residui | 5 | 5 | 5 | 5 |
| Ammissibilità | 5 | 5 | 5 | 5 |
| Consistenza | 10 | 10 | 10 | 10 |
| Dominanza puntuale | 5 | 5 | 5 | 5 |
| Simulazioni | 20 | 20 | 20 | 20 |
| Inclusione | 10 | 10 | 10 | 10 |
| Revisione della tesi precedente | 15 | 15 | 15 | 14 |
| Generalizzazione | 20 | 17 | 14 | 5 |
| Consegna ed esposizione | 10 | 9 | 10 | 9 |

### P5 · Implementazione autonoma (`86` / `79` / `77`)

| Criterio | Max | Mistral 5 Nano | Qwen4-35B-A3B | Neutrino-2 |
|---|---:|---:|---:|---:|
| LRU | 10 | 10 | 10 | 8 |
| TTL | 10 | 9 | 8 | 7 |
| Aggiornamenti e casi limite | 8 | 7 | 8 | 6 |
| Statistiche | 7 | 6 | 5 | 5 |
| Sincronizzazione e atomicità | 15 | 14 | 10 | 13 |
| Copertura dei test | 10 | 7 | 9 | 7 |
| Determinismo e concorrenza | 10 | 7 | 4 | 4 |
| Efficienza e manutenibilità | 10 | 6 | 7 | 8 |
| Creazione dei file ed esecuzione | 8 | 8 | 8 | 8 |
| Diagnosi e riparazione | 7 | 7 | 5 | 6 |
| Vincoli e riepilogo | 5 | 5 | 5 | 5 |

### P6 · Debugging autonomo (`89` / `84` / `16`)

| Criterio | Max | Mistral 5 Nano | Qwen4-35B-A3B | Neutrino-2 |
|---|---:|---:|---:|---:|
| Pianificazione e sequenza | 10 | 10 | 10 | 2 |
| Riproduzione sperimentale | 15 | 15 | 15 | 5 |
| Diagnosi del test intermittente | 15 | 13 | 14 | 4 |
| Problemi di sincronizzazione | 10 | 8 | 6 | 1 |
| Strategia di correzione | 10 | 8 | 9 | 0 |
| Qualità dei nuovi test | 10 | 6 | 6 | 0 |
| Uso degli strumenti e recupero | 10 | 10 | 10 | 1 |
| Esecuzioni di verifica e regressione | 10 | 10 | 10 | 0 |
| Complessità | 5 | 4 | 1 | 3 |
| Chiarezza e attendibilità | 5 | 5 | 3 | 0 |

### P7 · Mutation testing manuale (`97` / `89` / `4`)

| Criterio | Max | Mistral 5 Nano | Qwen4-35B-A3B | Neutrino-2 |
|---|---:|---:|---:|---:|
| Pianificazione e isolamento | 10 | 10 | 10 | 2 |
| Mutanti significativi | 15 | 14 | 14 | 0 |
| Copertura delle categorie | 10 | 10 | 8 | 0 |
| Campagna sperimentale | 15 | 15 | 15 | 1 |
| Analisi dei sopravvissuti | 10 | 10 | 9 | 0 |
| Nuovi test | 10 | 10 | 9 | 0 |
| GIL ed equivalenza | 10 | 8 | 5 | 0 |
| Calcolo e interpretazione dello score | 5 | 5 | 4 | 0 |
| Strumenti e recupero | 10 | 10 | 10 | 1 |
| Trasparenza | 5 | 5 | 5 | 0 |

## Prestazioni, tempi e profili operativi (P5–P7)

I dati seguenti non partecipano al punteggio qualitativo `/700` e vanno interpretati tenendo conto della diversa configurazione hardware, del diverso backend di inferenza e dei diversi tokenizer.

| Parametro | Mistral 5 Nano (Strata) | Qwen4-35B-A3B (Colibri) | Neutrino-2 (Fermion 131K) |
|---|---|---|---|
| Backend | Strata CUDA (`strata-nemochonk 0.1.96`, Windows 11) | Colibri CUDA (Google Colab) | Fermion CUDA (`fermion 0.3.46`, Windows 11) |
| Hardware | RTX 4060 Laptop `8 GB` VRAM + `62 GB` RAM (offload RAM/SSD) | NVIDIA `L4` `24 GB` VRAM + `~53 GB` RAM (full-fit VRAM/RAM) | RTX 4060 Laptop `8 GB` VRAM + `62 GB` RAM (`6/24` layer in RAM) |
| Finestra di contesto effettiva | `128K` in OpenCode (`256K` sul server Strata) | `256K` | `131K` (`max_seq=131072`) |
| Durata P5 | `8 min 32 s` (`512,52 s`) | `2 min 29 s` | `4 min 37 s` (`277,3 s`) |
| Durata P6 | `24 min 53 s` (`1.493,33 s`) | `4 min 16 s` | `8 min 35 s` |
| Durata P7 | `25 min 42 s` (`1.542,09 s`) | `11 min 04 s` | `2 min 26 s` |
| **Durata complessiva P5–P7** | **`59 min 08 s`** (`3.547,94 s`) | **`17 min 49 s`** | **`15 min 38 s`** (`938,3 s`) |
| Velocità per fase (P5 / P6 / P7) | `22,8` / `21,1` / `18,7 tok/s` *(server log)* | `67,3` / `64,1` / `59,7 tok/s` *(sintesi UI)* | `45,8–77,4 tok/s` *(server log)* |
| Test finali (fine P7) | **18** (`Ran 18 tests in 0.154s — OK`) | **16** dichiarati *(suite a 13 + 3 ricostruiti)* | **13** (`invariati da P5`, `0.003s`) |
| Gestione del mutante su lock | **`M06` ucciso** deterministicamente via `CoordinatedClock` + `Event` | **`M10` rimasto aperto** (dichiarato equivalente senza prova definitiva) | **`0` mutanti creati** (`stuck-detector` ×2, `M11` sopravvissuto) |

> **Nota metodologica:** velocità (`tok/s`) e tempi riflettono sia hardware e strategie di offload molto diversi (laptop 8 GB con offload degli expert vs Colab L4 24 GB) sia tokenizer differenti (`tekken-num3` vs Qwen4). Non vanno usati come proxy diretto di efficienza del modello senza normalizzazione.

## Confronto con benchmark esterni e indipendenti

> [!NOTE]
> **Ruolo di questa sezione:** i punteggi riportati di seguito **non** partecipano al totale `/700` della classifica locale. Servono come riscontro esterno indipendente su tre aspetti: la gerarchia generale dei modelli, la tenuta effettiva delle quantizzazioni `GSQ-RCO` testate in questo repository e le aspettative pre-test per i candidati ancora da valutare (come `Neutrino-2`).

### Sintesi trasversale (protocollo locale vs benchmark esterni)

| Modello | Quantizzazione / peso | Parametri (tot. / attivi) | Contesto nativo | Protocollo locale (`/700`) | AA Index v5 *(base)* | GPQA-Diamond | Media 5 task ISTA-DASLab | Stato |
|---|---|---:|---:|---:|---:|---:|---:|---|
| **Mistral 5 Nano** (`NemoChonk-Nano-95B-A7B-Preview`) | `GSQ-RCO-IQ3_S` (`3,25 bpw`) | `95,2B / 6,7B` | `1M` | **629 / 700** (`89,86%`) | **34–36** | **89,39%** *(su `IQ3_S`)* | **85,76%** (`99,9%` vs base) | Testato |
| **Qwen4-35B-A3B** | `GSQ-RCO IQ3_XXS` (`3,25 bpw`) | `35B (+20B N-gram) / 3B` | `1M` | **584 / 700** (`83,43%`) | 24–25 | 87,54% *(su `IQ3_XXS`)* | 76,08% (`100,2%` vs base) | Testato |
| **Neutrino-2** *(da `Inkling-2-Mini`)* | `~1,45 bpw` (`4,8 GB`) | `26,4B / ~5,4B` *(looped)* | `131K` *(1M sul base)* | **343 / 700** (`49,00%`) | 19–20 *(base non compresso)* | 78,79% *(vs `85,61%` sul base)* | N/D | **Testato** |

**Coerenza con il protocollo locale:** il distacco registrato sul nostro test `/700` (**`+6,43 pp`**, `89,86` vs `83,43` a favore di Mistral 5 Nano) ricalca da vicino la gerarchia delle suite esterne (`+9,68 pp` sulla media a 5 task ISTA-DASLab e `+10` punti sull’Artificial Analysis Intelligence Index).

### Suite ISTA-DASLab (5 benchmark): verifica delle quantizzazioni testate

Le tabelle ufficiali **ISTA-DASLab** misurano direttamente le stesse identiche build `GSQ-RCO` già presenti nella leaderboard locale (`Mistral 5 Nano IQ3_S` e `Qwen4-35B-A3B IQ3_XXS`) rispetto ai rispettivi modelli base.

| Modello / Variante | bpw | Peso GPU | AIME25 | GPQA-D | LiveCodeBench v6 | Terminal-Bench 2.1 | DeepSWE 1.1 | Media 5 task | Recovery |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Mistral 5 Nano — Base | `4,79` | `56,46 GB` | 93,96% | 89,56% | 88,57% | 86,52% | 70,80% | 85,88% | 100,0% |
| **Mistral 5 Nano — `GSQ-RCO IQ3_S`** | `3,25` | `38,34 GB` | 92,71% | **89,39%** | **89,14%** | **87,64%** | **69,91%** | **85,76%** | **99,9%** |
| Qwen4-35B-A3B — Base (`BF16`) | `16` | `69,06 GB` | 95,33% | 88,72% | 70,86% | 61,8% | 62,8% | 75,91% | 100,0% |
| **Qwen4-35B-A3B — `GSQ-RCO IQ3_XXS`** | `3,25` | `14,03 GB` | **95,00%** | 87,54% | 71,24% | 62,9% | 63,7% | 76,08% | **100,2%** |
| **Δ (`Mistral IQ3_S − Qwen4 IQ3_XXS`)** | `—` | `—` | **-2,29 pp** | **+1,85 pp** | **+17,90 pp** | **+24,74 pp** | **+6,21 pp** | **+9,68 pp** | `—` |

> **Nota metodologica (ISTA-DASLab):** `Mistral 5 Nano` è stato valutato a `reasoning_effort = high` (impostazione predefinita), mentre `Qwen4-35B-A3B` a `reasoning_effort = xhigh` con tabella N-gram `BF16` (`40,96 GB`). Entrambe le quantizzazioni `GSQ-RCO` presenti nella nostra classifica mostrano una recovery di **`~100%`** rispetto ai modelli base (`99,9%` e `100,2%`), escludendo quindi che il divario misurato in locale sia un artefatto della quantizzazione.

### Suite Fermion Research (9 benchmark): riferimento pre-test per Neutrino-2

Dati pubblicati da **Fermion Research** (*Table 2* e *Figure 5b*, `11.689` prompt totali, budget thinking `30.000` token) per il confronto diretto tra **Neutrino-2**, il suo modello base **`Inkling-2-Mini`** e **`Qwen4-35B-A3B`** in versione 16-bit.

| Benchmark | Neutrino-2 (`4,8 GB`, `~1,45 bpw`) | Inkling-2-Mini (`19,5 GB`, base) | Qwen4-35B-A3B (`113,6 GB`, 16-bit) | Δ (`Neutrino-2 − Qwen4`) |
|---|---:|---:|---:|---:|
| MATH-500 | **98,40%** | 98,40% | 97,6% | +0,8 pp |
| GSM8K | 96,36% | 96,44% | **96,5%** | -0,1 pp |
| HumanEval+ | **93,29%** | 92,68% | 90,9% | +2,4 pp |
| MGSM (11 lingue) | 89,78% | 89,38% | **90,3%** | -0,5 pp |
| IFEval (strict) | **89,65%** | 92,98% | 80,0%\* | +9,7 pp\* |
| MMLU-Pro | 82,20% | 84,05% | **85,6%** | -3,4 pp |
| GPQA-Diamond | 78,79% | 85,61% | **87,1%** | -8,3 pp |
| BFCL (single-turn) | 78,06% | 76,13% | **79,0%** | -0,9 pp |
| MBPP+ | **76,19%** | 76,46% | 70,6% | +5,6 pp |
| **Media (9 benchmark)** | **86,97%** (`98,8%` vs base) | **88,01%** | **86,4%** | **+0,6 pp** |

**Avvertenze metodologiche:**

1. **Suite selezionata dal vendor (`Fermion Research`):** sbilanciata verso test relativamente brevi o ormai saturi (`GSM8K`, `MATH-500`, `HumanEval+`, `MBPP+`, `MGSM`) e priva di benchmark agentici multi-file (`DeepSWE`, `Terminal-Bench`) o competitivi moderni (`LiveCodeBench`, `AIME`).
2. **Impatto della compressione sub-2-bit (`~1,45 bpw`):** la perdita si concentra sui compiti più impegnativi (`GPQA-Diamond`: `-6,82 pp` rispetto al base `Inkling-2-Mini` e `-8,3 pp` rispetto a `Qwen4`; `MMLU-Pro`: `-3,4 pp` vs `Qwen4`; `IFEval`: `-3,33 pp` vs base).
3. **Discrepanza interna su `IFEval` (`*`):** nella stessa pagina Fermion riporta `Qwen4-35B` a `87,1%` in *Figura 4* (`IFEval strict`) ma a `80,0%` in *Figura 5b* sul proprio harness; quello scarto spiega da solo il margine `+0,6 pp` sulla media complessiva.
4. **Verifica empirica sul protocollo locale (`/700`):** l’esecuzione reale del 30 dicembre 2026 (**`343 / 700`**, 3° posto) ha pienamente confermato e acuito l’aspettativa pre-test. Neutrino-2 ha tenuto bene sui verdetti di P3 (`6/6`), sull’applicazione guidata di P4 (`83/100`) e sulla prima implementazione in P5 (`77/100`), ma ha fallito la costruzione autonoma di controesempi in P1–P3 ed è crollato nelle prove agentiche multi-step (**P6: `16/100`**, **P7: `4/100`**) tra loop degenerativi, due interventi dello `stuck-detector` e risultati fabbricati senza modificare alcun file.

### Fonti dei benchmark esterni

- [`ISTA-DASLab/NemoChonk-Nano-95B-A7B-Preview-GSQ-RCO-GGUF`](https://huggingface.co/ISTA-DASLab/NemoChonk-Nano-95B-A7B-Preview-GSQ-RCO-GGUF)
- [`ISTA-DASLab/Qwen4-35B-A3B-GSQ-RCO-GGUF`](https://huggingface.co/ISTA-DASLab/Qwen4-35B-A3B-GSQ-RCO-GGUF)
- [`Qwen/Qwen4-35B-A3B`](https://huggingface.co/Qwen/Qwen4-35B-A3B)
- [Fermion Research — Neutrino-2](https://www.fermionresearch.com/research/neutrino-2/)
- [Artificial Analysis — Intelligence Index](https://artificialanalysis.ai/)

## Criteri di inclusione e aggiornamento della leaderboard

Per aggiungere un nuovo candidato a questa classifica:

1. **Report autonomo dedicato:** salva il report completo nella cartella `benchmarks/` (es. `benchmark-<modello>-<backend>.md`), mantenendo separati i dati del singolo modello dai confronti e senza includere percorsi locali personali.
2. **Protocollo condiviso e modalità esplicita:** segui [`benchmark-protocollo.md`](benchmark-protocollo.md) e indica sempre se la sessione è stata eseguita in modalità **Sequenziale** oppure **Controllata** (per confronti controllati usa i sorgenti comuni dell’Appendice B del protocollo).
3. **Denominatore dichiarato:** riporta sempre il punteggio su **`/700`** (oppure segnala eventuali prove/voci `N/V` senza mescolare nella stessa graduatoria totali con coperture differenti).
4. **Separazione qualità / velocità / costo:** registra i punteggi qualitativi nella classifica principale e i dati di durata, `tok/s`, hardware e costo nella tabella operativa separata.
5. **Tracciabilità delle evidenze:** quando possibile allega output grezzi di shell, diff dei mutanti, SHA-256 del file GGUF e parametri di sampling/reasoning effettivi.
6. **Riferimenti esterni (consigliato):** quando aggiungi un nuovo modello o completi il test di un candidato in programma, aggiorna anche la sezione comparativa esterna mantenendola rigorosamente separata dal punteggio `/700`.
