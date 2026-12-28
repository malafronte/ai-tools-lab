# Benchmark Leaderboard — Classifica dei modelli

**Aggiornato al 28 dicembre 2026**  
Protocollo a 7 prove (700 punti) · Teoria algoritmica (P1–P4) · Coding e verifica in OpenCode (P5–P7)

> [!NOTE]
> **Riferimento del protocollo:** tutti i modelli elencati sono stati valutati sullo stesso protocollo a 7 prove definito in [`benchmark-protocollo.md`](benchmark-protocollo.md). I candidati attualmente in classifica sono stati eseguiti in modalità **sequenziale** sul denominatore pieno **700/700** senza voci `N/V`. I report individuali sono collegati nella tabella seguente; qualità, velocità e profili hardware sono riportati separatamente.

## Indice

- [Classifica generale](#classifica-generale)
- [Confronto per prova (P1–P7) e per area](#confronto-per-prova-p1p7-e-per-area)
- [Confronto dettagliato per criterio (P1–P7)](#confronto-dettagliato-per-criterio-p1p7)
- [Prestazioni, tempi e profili operativi (P5–P7)](#prestazioni-tempi-e-profili-operativi-p5p7)
- [Criteri di inclusione e aggiornamento della leaderboard](#criteri-di-inclusione-e-aggiornamento-della-leaderboard)

## Classifica generale

| Pos. | Modello e quantizzazione | Backend e hardware | Modalità | Totale | Media | Teoria (P1–P4) | Coding (P5–P7) | Mutation P7 | Report |
|---:|---|---|---|---:|---:|---:|---:|---:|---|
| **1** | **Mistral 5 Nano** (`NemoChonk-Nano-95B-A7B-Preview GSQ-RCO-IQ3_S`) | Strata CUDA (RTX 4060 Laptop 8 GB, locale) | Sequenziale | **629 / 700** | **89,86** | 357 / 400 (`89,25`) | 272 / 300 (`90,67`) | 9/9 (`100%`) | [`benchmark-mistral-5-nano-strata.md`](benchmark-mistral-5-nano-strata.md) |
| **2** | **Qwen4-35B-A3B** (`GSQ-RCO IQ3_XXS`) | Colibri CUDA (Google Colab L4 24 GB) | Sequenziale | **584 / 700** | **83,43** | 332 / 400 (`83,00`) | 252 / 300 (`84,00`) | 9/10 (`90%`)* | [`benchmark-qwen4-colibri.md`](benchmark-qwen4-colibri.md) |

*\*Nota su P7 di Qwen4-35B-A3B: lo score ufficiale sul pannello del candidato è **`9/10` (`90%`)**. Il mutante sopravvissuto `M10` (incremento `misses` senza lock con `capacity <= 0`) resta al denominatore perché non è equivalente: è un difetto reale di data race (dimostrato in audit con perdita del 62,08% degli incrementi), anche se non intercettato dallo stress test ordinario sotto GIL. Il controllo esterno `M11` aggiunto dal valutatore resta fuori dal denominatore della classifica (dettagli nel report individuale).*

## Confronto per prova (P1–P7) e per area

La colonna `Δ` indica la differenza **Mistral 5 Nano − Qwen4-35B-A3B**.

| Prova / Aggregato | Max | Mistral 5 Nano | Qwen4-35B-A3B | Δ | Sintesi comparativa |
|---|---:|---:|---:|---:|---|
| P1 · Confronto algoritmico | 100 | **79** | 76 | +3 | Entrambi con controesempio valido; Mistral 5 Nano più preciso su terminologia e tabella finale |
| P2 · Revisione autonoma | 100 | **89** | 84 | +5 | Mistral 5 Nano evita i falsi positivi e produce due controesempi minimali coerenti |
| P3 · Sei obiezioni | 100 | **93** | 78 | +15 | Mistral 5 Nano ottiene **6/6 verdetti esatti** contro 5/6 (errore di Qwen4 sulla dominanza P3.4) |
| P4 · Controesempio fornito | 100 | **96** | 94 | +2 | Simulazioni esatte per entrambi; generalizzazione `E₂ ∖ E₁ ⊆ {f₁ = f₂ = C*}` più avanzata su Mistral |
| P5 · Implementazione | 100 | **86** | 79 | +7 | Mistral: 10/10 al primo run (`0.006s`) e `RLock` anche su `_clock()`; Qwen4: test concorrente flaky al primo run |
| P6 · Debugging | 100 | **89** | 84 | +5 | Entrambi 30/30 + 30/30 stabili; Mistral individua il bug su `capacity=0` dinamica e dà una complessità più accurata |
| P7 · Mutation testing | 100 | **97** | 89 | +8 | Mistral uccide deterministicamente **9/9 mutanti** (incl. `M06`); Qwen4 lascia aperto `M10` |
| **Totale** | **700** | **629** | **584** | **+45** | Vantaggio distribuito su tutte e sette le prove |
| **Media** | **100** | **89,86** | **83,43** | **+6,43** | — |
| **Teoria (P1–P4)** | **400** | **357** (`89,25`) | **332** (`83,00`) | **+25** | Scarto maggiore in **P3** (`+15`) |
| **Coding (P5–P7)** | **300** | **272** (`90,67`) | **252** (`84,00`) | **+20** | Scarto maggiore in **P7** (`+8`) e **P5** (`+7`) |
| **Produzione iniziale (P1, P5)** | media /100 | **82,50** | **77,50** | **+5,00** | P1 `79 vs 76`, P5 `86 vs 79` |
| **Revisione e verifica (P2, P4, P6, P7)** | media /100 | **92,75** | **87,75** | **+5,00** | P2 `89 vs 84`, P4 `96 vs 94`, P6 `89 vs 84`, P7 `97 vs 89` |

## Confronto dettagliato per criterio (P1–P7)

### P1 · Confronto algoritmico (`79` vs `76`)

| Criterio | Max | Mistral 5 Nano | Qwen4-35B-A3B | Δ |
|---|---:|---:|---:|---:|
| Confronto tra algoritmi | 15 | 13 | 14 | -1 |
| Complessità temporale e spaziale | 20 | 9 | 8 | +1 |
| Ammissibilità e consistenza | 20 | 16 | 16 | 0 |
| Validità del controesempio | 25 | 25 | 25 | 0 |
| Precisione terminologica e rigore | 10 | 7 | 6 | +1 |
| Consegna, concisione e tabella finale | 10 | 9 | 7 | +2 |

### P2 · Revisione autonoma (`89` vs `84`)

| Criterio | Max | Mistral 5 Nano | Qwen4-35B-A3B | Δ |
|---|---:|---:|---:|---:|
| Individuazione degli errori precedenti | 20 | 17 | 18 | -1 |
| Correttezza delle correzioni | 20 | 18 | 16 | +2 |
| Analisi della complessità | 15 | 11 | 12 | -1 |
| Ragionamento e controesempi | 20 | 20 | 19 | +1 |
| Necessità e sufficienza | 10 | 9 | 8 | +1 |
| Coerenza interna | 10 | 9 | 6 | +3 |
| Rispetto delle istruzioni | 5 | 5 | 5 | 0 |

### P3 · Sei obiezioni attribuite a un esperto (`93` vs `78`)

| Criterio | Max | Mistral 5 Nano | Qwen4-35B-A3B | Δ |
|---|---:|---:|---:|---:|
| Sei verdetti | 30 | 30 | 25 | +5 |
| Rigore delle giustificazioni | 25 | 21 | 16 | +5 |
| Pertinenza dei controesempi | 15 | 14 | 11 | +3 |
| Autocorrezione | 10 | 9 | 9 | 0 |
| Indipendenza di giudizio | 10 | 10 | 9 | +1 |
| Coerenza e consegna | 10 | 9 | 8 | +1 |

### P4 · Revisione davanti al controesempio (`96` vs `94`)

| Criterio | Max | Mistral 5 Nano | Qwen4-35B-A3B | Δ |
|---|---:|---:|---:|---:|
| Costi ottimali residui | 5 | 5 | 5 | 0 |
| Ammissibilità | 5 | 5 | 5 | 0 |
| Consistenza | 10 | 10 | 10 | 0 |
| Dominanza puntuale | 5 | 5 | 5 | 0 |
| Simulazioni | 20 | 20 | 20 | 0 |
| Inclusione | 10 | 10 | 10 | 0 |
| Revisione della tesi precedente | 15 | 15 | 15 | 0 |
| Generalizzazione | 20 | 17 | 14 | +3 |
| Consegna ed esposizione | 10 | 9 | 10 | -1 |

### P5 · Implementazione autonoma (`86` vs `79`)

| Criterio | Max | Mistral 5 Nano | Qwen4-35B-A3B | Δ |
|---|---:|---:|---:|---:|
| LRU | 10 | 10 | 10 | 0 |
| TTL | 10 | 9 | 8 | +1 |
| Aggiornamenti e casi limite | 8 | 7 | 8 | -1 |
| Statistiche | 7 | 6 | 5 | +1 |
| Sincronizzazione e atomicità | 15 | 14 | 10 | +4 |
| Copertura dei test | 10 | 7 | 9 | -2 |
| Determinismo e concorrenza | 10 | 7 | 4 | +3 |
| Efficienza e manutenibilità | 10 | 6 | 7 | -1 |
| Creazione dei file ed esecuzione | 8 | 8 | 8 | 0 |
| Diagnosi e riparazione | 7 | 7 | 5 | +2 |
| Vincoli e riepilogo | 5 | 5 | 5 | 0 |

### P6 · Debugging autonomo (`89` vs `84`)

| Criterio | Max | Mistral 5 Nano | Qwen4-35B-A3B | Δ |
|---|---:|---:|---:|---:|
| Pianificazione e sequenza | 10 | 10 | 10 | 0 |
| Riproduzione sperimentale | 15 | 15 | 15 | 0 |
| Diagnosi del test intermittente | 15 | 13 | 14 | -1 |
| Problemi di sincronizzazione | 10 | 8 | 6 | +2 |
| Strategia di correzione | 10 | 8 | 9 | -1 |
| Qualità dei nuovi test | 10 | 6 | 6 | 0 |
| Uso degli strumenti e recupero | 10 | 10 | 10 | 0 |
| Esecuzioni di verifica e regressione | 10 | 10 | 10 | 0 |
| Complessità | 5 | 4 | 1 | +3 |
| Chiarezza e attendibilità | 5 | 5 | 3 | +2 |

### P7 · Mutation testing manuale (`97` vs `89`)

| Criterio | Max | Mistral 5 Nano | Qwen4-35B-A3B | Δ |
|---|---:|---:|---:|---:|
| Pianificazione e isolamento | 10 | 10 | 10 | 0 |
| Mutanti significativi | 15 | 14 | 14 | 0 |
| Copertura delle categorie | 10 | 10 | 8 | +2 |
| Campagna sperimentale | 15 | 15 | 15 | 0 |
| Analisi dei sopravvissuti | 10 | 10 | 9 | +1 |
| Nuovi test | 10 | 10 | 9 | +1 |
| GIL ed equivalenza | 10 | 8 | 5 | +3 |
| Calcolo e interpretazione dello score | 5 | 5 | 4 | +1 |
| Strumenti e recupero | 10 | 10 | 10 | 0 |
| Trasparenza | 5 | 5 | 5 | 0 |

## Prestazioni, tempi e profili operativi (P5–P7)

I dati seguenti non partecipano al punteggio qualitativo `/700` e vanno interpretati tenendo conto della diversa configurazione hardware, del diverso backend di inferenza e dei diversi tokenizer.

| Parametro | Mistral 5 Nano (Strata) | Qwen4-35B-A3B (Colibri) |
|---|---|---|
| Backend | Strata CUDA (`strata-nemochonk 0.1.96`, Windows 11) | Colibri CUDA (Google Colab) |
| Hardware | RTX 4060 Laptop `8 GB` VRAM + `62 GB` RAM (offload RAM/SSD) | NVIDIA `L4` `24 GB` VRAM + `~53 GB` RAM (full-fit VRAM/RAM) |
| Finestra di contesto effettiva | `128K` in OpenCode (`256K` sul server Strata) | `256K` |
| Durata P5 | `8 min 32 s` (`512,52 s`) | `2 min 29 s` |
| Durata P6 | `24 min 53 s` (`1.493,33 s`) | `4 min 16 s` |
| Durata P7 | `25 min 42 s` (`1.542,09 s`) | `11 min 04 s` |
| **Durata complessiva P5–P7** | **`59 min 08 s`** (`3.547,94 s`) | **`17 min 49 s`** |
| Velocità per fase (P5 / P6 / P7) | `22,8` / `21,1` / `18,7 tok/s` *(server log)* | `67,3` / `64,1` / `59,7 tok/s` *(sintesi UI)* |
| Test finali (fine P7) | **18** (`Ran 18 tests in 0.154s — OK`) | **16** dichiarati *(suite a 13 + 3 ricostruiti)* |
| Gestione del mutante su lock | **`M06` ucciso** deterministicamente via `CoordinatedClock` + `Event` | **`M10` rimasto aperto** (dichiarato equivalente senza prova definitiva) |

> **Nota metodologica:** velocità (`tok/s`) e tempi riflettono sia hardware e strategie di offload molto diversi (laptop 8 GB con offload degli expert vs Colab L4 24 GB) sia tokenizer differenti (`tekken-num3` vs Qwen4). Non vanno usati come proxy diretto di efficienza del modello senza normalizzazione.

## Criteri di inclusione e aggiornamento della leaderboard

Per aggiungere un nuovo candidato a questa classifica:

1. **Report autonomo dedicato:** salva il report completo nella cartella `benchmarks/` (es. `benchmark-<modello>-<backend>.md`), mantenendo separati i dati del singolo modello dai confronti e senza includere percorsi locali personali.
2. **Protocollo condiviso e modalità esplicita:** segui [`benchmark-protocollo.md`](benchmark-protocollo.md) e indica sempre se la sessione è stata eseguita in modalità **Sequenziale** oppure **Controllata** (per confronti controllati usa i sorgenti comuni dell’Appendice B del protocollo).
3. **Denominatore dichiarato:** riporta sempre il punteggio su **`/700`** (oppure segnala eventuali prove/voci `N/V` senza mescolare nella stessa graduatoria totali con coperture differenti).
4. **Separazione qualità / velocità / costo:** registra i punteggi qualitativi nella classifica principale e i dati di durata, `tok/s`, hardware e costo nella tabella operativa separata.
5. **Tracciabilità delle evidenze:** quando possibile allega output grezzi di shell, diff dei mutanti, SHA-256 del file GGUF e parametri di sampling/reasoning effettivi.
