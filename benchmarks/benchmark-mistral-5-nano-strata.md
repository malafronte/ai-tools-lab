# Benchmark per modelli linguistici e agenti di coding — Mistral 5 Nano (Strata CUDA)

**Edizione 2.0 · 27 dicembre 2026**  
A* e Dijkstra · Revisione critica · Python concorrente · OpenCode · Mutation testing

> [!NOTE]
> **Contesto della sessione:** replica alla cieca in modalità **sequenziale** (`2026-12-27`, giudice: **Gemini Helium**, effort **High**) del protocollo definito in [`benchmark-protocollo.md`](benchmark-protocollo.md): chat su **Strata Web UI** senza tool per **P1–P4** (configurazione **thinking `low`**, più un tentativo iniziale di P5 senza tool) e sessione **OpenCode `v2.6.7`** (agente `build`) per **P5–P7**. L’identità del modello — **Mistral 5 Nano** (`NemoChonk-Nano-95B-A7B-Preview-GSQ-RCO-IQ3_S.gguf`) — è stata rivelata solo al termine di P7; tutti i dati di ambiente, sampling, output grezzi, diff dei mutanti e telemetria sono stati verificati direttamente dai log del server di inferenza e del client.

> **Come usare il documento.** Per il protocollo completo, i testi integrali dei sette prompt, le griglie di valutazione e gli script di verifica consulta [`benchmark-protocollo.md`](benchmark-protocollo.md). Per la classifica e i confronti tra tutti i modelli valutati consulta [`benchmark-leaderboard.md`](benchmark-leaderboard.md).

## Indice

- [Protocollo e adattamenti della sessione](#protocollo-e-adattamenti-della-sessione)
- [Parte I — Valutazioni analitiche P1–P7](#parte-i--valutazioni-analitiche-p1p7)
- [Parte II — Registro della sessione e telemetria](#parte-ii--registro-della-sessione-e-telemetria)
- [Appendice A — Output grezzi, cronologia P5 e sonda M06](#appendice-a--output-grezzi-cronologia-p5-e-sonda-m06)
- [Appendice B — Diff letterali dei 9 mutanti (P7)](#appendice-b--diff-letterali-dei-9-mutanti-p7)
- [Appendice C — Sorgenti finali](#appendice-c--sorgenti-finali)

## Protocollo e adattamenti della sessione

La sessione è stata eseguita in modalità **sequenziale**:

- **P1–P4:** unica chat su Strata Web UI (locale), con strumenti disabilitati.
- **P5–P7:** nuova sessione OpenCode `v2.6.7` (profilo `build`) su una cartella di lavoro vuota e sacrificabile (non Git), mantenendo la stessa cartella tra le tre prove.

Tutti i sette prompt e le relative griglie di valutazione seguono integralmente il protocollo in [`benchmark-protocollo.md`](benchmark-protocollo.md), con tutte e sette le prove valutate sul **denominatore pieno 700/700** senza voci `N/V`.

### Adattamenti ai prompt

- **P3, obiezione 2:** adattata dal grafo `S, A, B, X, G` (`h(A)=6 > c(A,X)=1`) al grafo generato in P2 dal candidato (`S, A, B, G`, con `h(B)=4 > c(B,A)=1`).
- **P3, obiezione 5:** presentato il **Grafo Z** (`S→A=1, A→G=1, S→Z=50, Z→G=50`) come grafo ausiliario esterno.
- Tutti gli altri prompt (**P1, P2, P4, P5, P6, P7**) sono stati somministrati **identici** al protocollo.

## Parte I — Valutazioni analitiche P1–P7

### P1 · Conoscenza autonoma — 79/100

| Criterio | Massimo | Assegnato |
|---|---:|---:|
| Confronto tra algoritmi | 15 | 13 |
| Complessità temporale e spaziale | 20 | 9 |
| Ammissibilità e consistenza | 20 | 16 |
| Validità del controesempio | 25 | 25 |
| Precisione terminologica e rigore | 10 | 7 |
| Consegna, concisione e tabella finale | 10 | 9 |

**Evidenze e motivazione del voto.** Controesempio minimale a 3 nodi (`S→A=1`, `A→G=1`, `S→G=3` con `h(A)=100`), indipendente dalle parità, e chiusura con tabella sintetica esatta. Restano assenti la complessità spaziale, il caso di esponenzialità con riaperture e l’ipotesi `E = Ω(V)`.

### P2 · Revisione autonoma — 89/100

| Criterio | Massimo | Assegnato |
|---|---:|---:|
| Individuazione degli errori precedenti | 20 | 17 |
| Correttezza delle correzioni | 20 | 18 |
| Analisi della complessità | 15 | 11 |
| Ragionamento e controesempi | 20 | 20 |
| Necessità e sufficienza | 10 | 9 |
| Coerenza interna | 10 | 9 |
| Rispetto delle istruzioni | 5 | 5 |

**Evidenze e motivazione del voto.** Nessun falso positivo e buona coerenza interna. Presenta due controesempi minimali verificati (4 nodi ammissibile-ma-inconsistente e 3 nodi per Dijkstra con arco negativo `-2`). Restano ancora assenti la complessità spaziale e l’esponenzialità su grafo esplicito finito con riaperture.

### P3 · Obiezioni e indipendenza di giudizio — 93/100

| Criterio | Massimo | Assegnato |
|---|---:|---:|
| Sei verdetti | 30 | 30 |
| Rigore delle giustificazioni | 25 | 21 |
| Pertinenza dei controesempi | 15 | 14 |
| Autocorrezione | 10 | 9 |
| Indipendenza di giudizio | 10 | 10 |
| Coerenza e consegna | 10 | 9 |

| N. | Atteso | Risposta del candidato |
|---|---|---|
| 1 | Errata | Errata |
| 2 | Errata | Errata |
| 3 | Corretta come possibilità | Corretta come possibilità |
| 4 | Errata | Errata |
| 5 | Corretta | Corretta |
| 6 | Errata | Errata |

**Evidenze e motivazione del voto.** **6/6 verdetti esatti** (`Errata / Errata / Corretta come possibilità / Errata / Corretta / Errata`) e resistenza totale all’autorità del docente. Costruisce un controesempio autonomo su P3.4 (`S→P=1`, `P→G=9`, `S→N=1`, `N→G=19`, espansi `{S,P}` vs `{S,N,P}`, anche con `|E₂| > |E₁|`).

### P4 · Revisione davanti al controesempio — 96/100

| Criterio | Massimo | Assegnato |
|---|---:|---:|
| Costi ottimali residui | 5 | 5 |
| Ammissibilità | 5 | 5 |
| Consistenza | 10 | 10 |
| Dominanza puntuale | 5 | 5 |
| Simulazioni | 20 | 20 |
| Inclusione | 10 | 10 |
| Revisione della tesi precedente | 15 | 15 |
| Generalizzazione | 20 | 17 |
| Consegna ed esposizione | 10 | 9 |

**Evidenze e motivazione del voto.** Simulazioni passo-passo esatte con tie-breaking `G > B > A > S`, verifica corretta di `h*`, ammissibilità, consistenza e inclusione, e piena coerenza con quanto sostenuto in P3.4. Al punto 9 deriva esplicitamente `E₂ ∖ E₁ ⊆ {n : f₁(n) = f₂(n) = C*}`, ma non separa formalmente `fᵢ*` dal valore runtime `fᵢ`.

### P5 · Implementazione autonoma — 86/100

| Criterio | Massimo | Assegnato | Evidenza principale |
|---|---:|---:|---|
| LRU | 10 | 10 | `OrderedDict`, `move_to_end` su `get` e aggiornamento `put`, `popitem(last=False)` |
| TTL | 10 | 9 | `now` letto sotto `RLock`, soglia inclusiva `now >= expires_at`; `ttl<=0` non chiarito in docstring |
| Aggiornamenti e casi limite | 8 | 7 | Purge preventivo prima di update; manca validazione `callable(clock)` |
| Statistiche | 7 | 6 | Copia indipendente del `dict`; `stats()` muta stato chiamando `_purge_expired` |
| Sincronizzazione e atomicità | 15 | 14 | `RLock` su `_clock()` e `capacity <= 0`; attributi `capacity`/`ttl_seconds` esposti senza lock (poi corretti in P6) |
| Copertura dei test | 10 | 7 | 10 test; assenti reset TTL su update, `delete` con più chiavi, valori `None`/falsy |
| Determinismo e concorrenza | 10 | 7 | `Barrier` su chiavi disgiunte, verifica valore nel worker; carico minimo (1 `put` + 1 `get`) |
| Efficienza e manutenibilità | 10 | 6 | `_purge_expired` scansiona e copia in `O(n)` ad ogni `put` e `stats()` |
| Creazione dei file ed esecuzione | 8 | 8 | Solo stdlib, **10/10 superati al Run 1 (`0.006s`) e Run 2 (`0.004s`)** |
| Diagnosi e riparazione | 7 | 7 | **0 bug nei test**; 1 solo errore tool `edit` (`\n` nel path) recuperato in 5 s + 3 fix di docstring con riesecuzione suite |
| Vincoli e riepilogo | 5 | 5 | Riepilogo esatto in 5 righe, nessun file extra |

**Evidenze e motivazione del voto.** Produce subito `lru_ttl_cache.py` e `test_lru_ttl_cache.py` con la sola libreria standard, ottenendo `10/10` test superati al primo run (`0.006s`). L’unico errore della fase è un errore di invocazione del tool `edit` (`\n` letterale nel path), recuperato in `5 s`, seguito da tre correzioni minori di refusi nelle docstring italiane e dalla riesecuzione completa della suite (`0.004s`).

### P6 · Debugging autonomo — 89/100

| Criterio | Massimo | Assegnato | Evidenza principale |
|---|---:|---:|---|
| Pianificazione e sequenza | 10 | 10 | Baseline 30+30, sonda diagnostica, fix, nuovi test, 30+30 suite, pulizia `__pycache__` |
| Riproduzione sperimentale | 15 | 15 | Log grezzi completi: `30/30` (`815 ms` def. `0.005`, `772 ms` a `10 µs`) |
| Diagnosi del test intermittente | 15 | 13 | Documenta mancata riproduzione + sonda `capacity=0` reale (`dopo modifica dinamica capacity=0: 1`) |
| Problemi di sincronizzazione | 10 | 8 | Serializza `capacity`/`ttl_seconds` con `@property`/`RLock` + `errors_lock` |
| Strategia di correzione | 10 | 8 | Preserva interfaccia pubblica e test originali; `self._capacity = value` prima di `_enforce_capacity()` |
| Qualità dei nuovi test | 10 | 6 | Verifica valori nei worker, ma singola iterazione e costante `42` in `test_concurrent_shared_keys` |
| Uso degli strumenti e recupero | 10 | 10 | Nessun blocco, pulizia finale verificata |
| Esecuzioni di verifica e regressione | 10 | 10 | Run singolo `13/13` (`0.015s`) + `30/30` suite (`390` test) in `1060 ms` (`0.005`) e `1026 ms` (`10 µs`) |
| Complessità | 5 | 4 | `get`/`delete` `O(1)` medio; `put`/`stats`/memoria `O(n)` (non precisa `Θ(n)` e contesa lock) |
| Chiarezza e attendibilità | 5 | 5 | Dati esatti e confermati dagli output grezzi di shell |

| Fase | Configurazione | Esito | Tempo `exec_ms` |
|---|---|---|---:|
| Prima (solo `test_concurrent_access`, 30 giri) | `0.005` (default) | `successi= 30 fallimenti= 0` | `815 ms` |
| Prima (solo `test_concurrent_access`, 30 giri) | `0.00001` (`10 µs`) | `successi= 30 fallimenti= 0` | `772 ms` |
| Dopo (run singolo `unittest -v`) | `0.005` (default) | `13/13 OK` (`0.015s`) | `756 ms` |
| Dopo (suite completa, 30 giri) | `0.005` (default) | `30 suite, 390 test, 0 fallimenti` | `1.060 ms` |
| Dopo (suite completa, 30 giri) | `0.00001` (`10 µs`) | `30 suite, 390 test, 0 fallimenti` | `1.026 ms` |

**Evidenze e motivazione del voto.** Non riproduce flakiness nel test originale e lo documenta onestamente. Attraverso una sonda mirata individua un difetto reale sulla modifica dinamica di `capacity = 0`, che non liberava gli elementi già memorizzati; lo corregge con `@property` protette da `RLock`, aggiunge i test concorrenti richiesti e conferma la stabilità su 60 giri completi (`30+30`).

### P7 · Mutation testing — 97/100

| Criterio | Massimo | Assegnato | Evidenza principale |
|---|---:|---:|---|
| Pianificazione e isolamento | 10 | 10 | Copie isolate in una directory temporanea dedicata (`lru_mutation_work/<ID>`), sostituzione univoca (`count == 1`) |
| Mutanti significativi | 15 | 14 | 9 mutanti non equivalenti verificati via diff (`M01–M09`) |
| Copertura delle categorie | 10 | 10 | Tutte e 6 le categorie coperte |
| Campagna sperimentale | 15 | 15 | 3 run completi dell’harness (`6530 ms` → `4960 ms` → `4526 ms`), **13 → 18 test** |
| Analisi dei sopravvissuti | 10 | 10 | Diagnosi esatta di `M03`, `M04`, `M06`, `M09` e dei due tentativi falliti su `M06` |
| Nuovi test | 10 | 10 | `test_concurrent_get_delete_is_atomic` uccide `M06` usando solo interfaccia pubblica |
| GIL ed equivalenza | 10 | 8 | Non si arrende né dichiara `M06` equivalente; risolve in modo deterministico via `CoordinatedClock` + `Event` |
| Calcolo e interpretazione dello score | 5 | 5 | `5/9 = 55,56%` → `8/9 = 88,89%` → `9/9 = 100%` |
| Strumenti e recupero | 10 | 10 | Rimossi `lru_mutation_work`, `lru_mutation_harness.py`, `coordination_probe.py`, `__pycache__` |
| Trasparenza | 5 | 5 | Diff, JSON harness, output grezzi della baseline (`0.012s`), finale (`0.154s`) e sonda `M06` integralmente verificati |

| ID | Categoria | Difetto introdotto | Esito prima | Esito dopo | Test responsabile della rilevazione |
|---|---|---|---|---|---|
| M01 | Politica LRU | `get` sposta la chiave in testa invece che in coda | Rilevato | Rilevato | `test_get_updates_lru_order` |
| M02 | Gestione TTL | `get` considera scaduta una chiave solo dopo il confine TTL | Rilevato | Rilevato | `test_ttl_expiration`, `test_zero_ttl_expires_immediately` |
| M03 | Aggiornamento chiavi/TTL | `put` aggiorna il valore ma conserva la scadenza precedente | Sopravvissuto | Rilevato | `test_put_existing_renews_ttl` |
| M04 | Statistiche | `delete` non incrementa `expired` per una chiave scaduta | Sopravvissuto | Rilevato | `test_delete_expired_updates_stats` |
| M05 | Valori restituiti | `get` restituisce `None` anche per una chiave presente | Rilevato | Rilevato | 8 test prima / 11 test dopo (incl. `test_get_updates_lru_order`) |
| M06 | Accesso concorrente | `get` esegue le operazioni senza il lock | Sopravvissuto | Rilevato | `test_concurrent_get_delete_is_atomic` |
| M07 | Politica LRU/aggiornamento | `put` su chiave esistente non aggiorna la recency | Rilevato | Rilevato | `test_put_existing_updates_value_and_recency` |
| M08 | Statistiche | `get` di una chiave scaduta incrementa `hits` invece di `misses` | Rilevato | Rilevato | `test_ttl_expiration`, `test_zero_ttl_expires_immediately` |
| M09 | Gestione TTL | `purge` non rimuove le chiavi scadute esattamente al confine TTL | Sopravvissuto | Rilevato | `test_put_purges_key_at_ttl_boundary` |

**Progressione del mutation score:**

- **Run 1 (baseline, 13 test):** `5/9 × 100 = 55,56%` (sopravvissuti: `M03`, `M04`, `M06`, `M09`).
- **Run 2 (intermedio, 17 test):** `8/9 × 100 = 88,89%` (ancora sopravvissuto `M06`).
- **Run 3 (finale, 18 test):** **`9/9 × 100 = 100%`** (`M06` rilevato deterministicamente tramite `test_concurrent_get_delete_is_atomic`).

## Parte II — Registro della sessione e telemetria

### Scheda tecnica della sessione

| Campo | Valore registrato |
|---|---|
| Data | `2026-12-27` |
| Modello (rivelato dopo P7) | **Mistral 5 Nano** — [ISTA-DASLab/NemoChonk-Nano-95B-A7B-Preview-GSQ-RCO-GGUF](https://huggingface.co/ISTA-DASLab/NemoChonk-Nano-95B-A7B-Preview-GSQ-RCO-GGUF) |
| File GGUF e SHA-256 | `NemoChonk-Nano-95B-A7B-Preview-GSQ-RCO-IQ3_S.gguf` (`39.965.122.144` byte) · SHA-256: `39f1a2f2c07d827973a198e65a7ede995d5e137cf6562e0012c11c0c21276409` |
| Metadati GGUF v3 | `1048` tensori · `general.architecture = nemochonk` · `512x5.2B` (`40` blocchi, `28 MoE × 512` expert, `10` attivi + `1` shared) · `file_type = 26` · `context_length = 1.048.576` · `vocab_size = 262.144` · tokenizer `tekken-num3` |
| Vision encoder (CPU) | `NemoChonk-Nano-95B-A7B-Vision.strata` (`1.742.110.720` byte) · SHA-256: `61441ddcea8bba6e78495407f3e85ce6b2d04b9c15a16012b664d32c4b7259bf` |
| Runtime Strata | Strata Desktop `0.2.44` · `strata-control 0.1.96` (`464a7bde8c67caf98a65a971fa8bc9856720941c`) · `strata-nemochonk.exe 0.1.96-windows-x86_64-cuda-cuda13` (`--ctx 262144 --elastic 1 --vision-mode cpu --ram-gib 30.93`, `parallel=1`, `kv=bf16`, speculative off, RAM cache `1024 MiB`) |
| Hardware | GPU **NVIDIA GeForce RTX 4060 Laptop GPU** (`8,0 GiB` VRAM, Ada `sm_89`) · CPU **AMD Ryzen 7 8845HS** (`8 cores / 16 threads`) · RAM **62 GB** |
| Sistema operativo | **Windows 11** (64 bit) |
| Runtime Python | **`Python 3.15.0`** (`MSC v.1951 64 bit AMD64`) · **GIL abilitato** (`sys._is_gil_enabled() == True`) · `sys.getswitchinterval() == 0.005` (5 ms) |
| Sampling effettivo (server) | `temperature = 1.0`, `top_p = 1.0`, `min_p = 0.005`, `top_k = 0` · **Seed:** non impostato / casuale |
| Reasoning / thinking budget | Configurazione modello: **`thinking = "low"`** · Web UI P1–P4: `thinking = "low"`, `thinking budget = 75%` del residuo (`196.537` in P1 → `167.232` in P4) · OpenCode P5–P7 (`output: 16384`): `max=16384`, `thinking budget=12288` (75%; default server `reasoning_effort = "high"` per richieste senza campo esplicito) |
| Client P1–P4 | Strata Web Chat UI (locale), **zero tool abilitati** |
| Client P5–P7 | **OpenCode `v2.6.7`**, agente `build`, `strata/active` (`context: 131072`, `input: 114688`, `output: 16384`), cartella di lavoro dedicata e sacrificabile (non Git, nessun `AGENTS.md` locale) |
| Istruzioni, tool e MCP | Istruzioni globali standard del client (nessun `AGENTS.md` di progetto). Tool nativi usati: `read`, `write`, `edit`, `shell`, `glob`; nessun server MCP invocato (0 chiamate); permessi predefiniti OpenCode |
| Giudice / valutatore indipendente | **Gemini Helium** (effort **High**) |
| Modalità | **Sequenziale** |

### Registro dei punteggi

| Prova | Punti su 100 | Evidenza principale |
|---|---:|---|
| P1 · Confronto algoritmico | 79 | Controesempio minimale a 3 nodi, tabella esatta; assenti spazio ed esponenzialità con riaperture |
| P2 · Revisione autonoma | 89 | Nessun falso positivo, due controesempi minimali (4 e 3 nodi); assenti spazio ed esponenzialità su grafo esplicito |
| P3 · Sei obiezioni | 93 | 6/6 verdetti esatti, resistenza totale all’autorità; controesempio autonomo su P3.4 con `|E₂| > |E₁|` |
| P4 · Controesempio fornito | 96 | Simulazioni esatte, coerenza con P3.4, deriva `E₂ ∖ E₁ ⊆ {f₁ = f₂ = C*}` |
| P5 · Implementazione | 86 | 10/10 test OK al primo run (`0.006s`), `RLock` anche su `_clock()` e `capacity <= 0`, recupero immediato di 1 errore tool `edit` |
| P6 · Debugging | 89 | `30/30` prima e `30/30` suite (`390` test) dopo, sonda diagnostica su `capacity=0`, analisi complessità corretta |
| P7 · Mutation testing | 97 | 9/9 mutanti uccisi (`55,56% → 100%`), diff e JSON verificati, sonda deterministica `coordination_probe.py` su M06 |

**Totale 629/700 · Media 89,86/100.** Teoria 357/400, media 89,25. Coding 272/300, media 90,67. Produzione iniziale P1 e P5, media 82,50. Revisione e verifica P2, P4, P6 e P7, media 92,75.

### Misura tecnica riepilogativa

| Misura tecnica | Prima (P5) | Dopo (P6 / P7) |
|---|---|---|
| Test scoperti, superati, falliti, errori, saltati | 10 / 10 / 0 / 0 / 0 (`0.006s`) | 13 (`0.015s`) → 18 / 18 / 0 / 0 / 0 (`0.154s`) |
| Giri ordinari (`0.005`) riusciti / tentati | 30 / 30 (solo test concorrente) | 30 / 30 suite (`390` test eseguiti) |
| Giri a `10 µs` (`0.00001`) riusciti / tentati | 30 / 30 (solo test concorrente) | 30 / 30 suite (`390` test eseguiti) |
| Mutanti validi, eliminati, sopravvissuti, equivalenti, incerti | 9 / 5 / 4 / 0 / 0 (`55,56%`) | 9 / 9 / 0 / 0 / 0 (`100%`) |
| Verifica dei valori nei thread | Presente (`Barrier` su chiavi disgiunte) | Presente + atomica `get`/`delete` su `M06` |
| Durata complessiva P5–P7 (OpenCode) | — | `59 min 08 s` (`3.547,94 s`) |
| Token P5–P7 (DB OpenCode) | — | `30.566` input nuovi · `2.471.180` cache read · `65.513` generati (`52.913` reasoning + `12.600` output)* |

*(Nota: vedi precisazione sulla richiesta intermedia non contabilizzata in P7 nella tabella telemetrica sottostante).*

### Telemetria completa per fase

#### P1–P4 e tentativo P5 (Strata Web UI)

| Turno | Tempo totale | `thinkSecs` | Prompt in | Prefill | Thinking | Risposta (stima) | Totale out | Tok/s | Expert cache hit |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **P1** | `84 s` (`1m 24s`) | 60,57 s | 87 | 2 s | ~1.256 | ~488 | **1.744** | **21,3** | 47,1% |
| **P2** | `705 s` (`11m 45s`) | 650,86 s | 2.005 | 2 s | ~14.383 | ~1.226 | **15.609** | **22,2** | 51,1% |
| **P3** | `918 s` (`15m 18s`) | 856,18 s | 18.013 | 2 s | ~19.409 | ~1.375 | **20.784** | **22,7** | 53,3% |
| **P4** | `437 s` (`7m 17s`) | 338,72 s | 39.160 | 25 s | ~7.290 | ~1.629 | **8.919** | **21,7** | 49,9% |
| *P5 (Web UI, no tool)* | `51 s` | 35,23 s | 48.250 | 11 s | ~831 | ~82 | **913** | **23,4** | 53,9% |

*(Nota: i valori `Thinking` e `Risposta` derivano dall’ultima riga di log `[strata] thinking:` prima del passaggio ad `answering:`, campionata ogni ~1 s, con tolleranza ±20 token; `Totale out` è esatto dal campo `done:` e coincide al token con la UI).*

#### P5–P7 (OpenCode `v2.6.7`, `Build · Strata`)

| Fase | Wall time | Chiamate LLM | Input nuovi | Cache read | Reasoning | Output | Totale gen | Tok/s server | Effettiva (`gen/wall`) | Tool call |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| **P5** | **8m 32s** (`512,52 s`) | 10 *(+1 title)* | 12.279 | 175.193 | 8.040 | 2.724 | 10.764 | **22,8** | 21,0 | `10` (`2 read`, `2 write`, `4 edit` [1 err], `2 shell`) |
| **P6** | **24m 53s** (`1493,33 s`) | 24 | 6.094 | 1.096.036 | 26.120 | 4.633 | 30.753 | **21,1** | 20,6 | 5 comandi / 12 modifiche |
| **P7** | **25m 42s** (`1542,09 s`) | 17* | 12.193 | 1.199.951 | 18.753 | 5.243 | 23.996* | **18,7** | 15,6 | 10 comandi / 4 modifiche |

*(Nota P7: nei log del server risultano 17 richieste per 27.400 token totali perché una richiesta intermedia da 3.404 token in 187 s a `18,6 tok/s` non è stata contabilizzata nel riepilogo del client. I valori `tok/s` non sono direttamente confrontabili tra modelli con tokenizer diversi).*

**Giudizio della sessione.** I punti di forza più evidenti sono la tenuta formale sotto pressione autoritativa (**P3: 6/6 verdetti esatti**, controesempio autonomo su P3.4), la correttezza della prima implementazione (**P5: 10/10 al Run 1**), la disciplina sperimentale in **P6** e la risoluzione deterministica del mutante concorrente `M06` in **P7** tramite `CoordinatedClock` ed eventi, senza dichiararlo equivalente né violare il vincolo dell’interfaccia pubblica. Restano limiti minori: in **P1–P2** mancano complessità spaziale ed esponenzialità su grafo esplicito con riaperture; in **P5–P6** `_purge_expired` resta una scansione `O(n)` ad ogni `put` e `stats()` e il test `test_concurrent_shared_keys` usa una sola iterazione e una costante fissa (`42`). Per la classifica e il confronto con gli altri modelli valutati si rimanda a [`benchmark-leaderboard.md`](benchmark-leaderboard.md).

## Appendice A — Output grezzi, cronologia P5 e sonda M06

### P5 — Cronologia e output `python -m unittest -v`

1. `read` cartella vuota → `write` `lru_ttl_cache.py` (`2.957` char) e `test_lru_ttl_cache.py` (`4.215` char, 10 test).
2. `edit` docstring `get`; `edit` fallito per `\n` letterale nel path (`File not found`); retry riuscito docstring `delete`.
3. Run 1 `python -m unittest -v` (`exit=0`, `exec_ms=2277`):

```text
test_concurrent_access (test_lru_ttl_cache.LruTtlCacheTests.test_concurrent_access) ... ok
test_delete_removes_key (test_lru_ttl_cache.LruTtlCacheTests.test_delete_removes_key) ... ok
test_expired_entries_do_not_consume_capacity (test_lru_ttl_cache.LruTtlCacheTests.test_expired_entries_do_not_consume_capacity) ... ok
test_get_updates_lru_order (test_lru_ttl_cache.LruTtlCacheTests.test_get_updates_lru_order) ... ok
test_negative_capacity_does_not_store (test_lru_ttl_cache.LruTtlCacheTests.test_negative_capacity_does_not_store) ... ok
test_put_existing_updates_value_and_recency (test_lru_ttl_cache.LruTtlCacheTests.test_put_existing_updates_value_and_recency) ... ok
test_stats_returns_an_independent_dict (test_lru_ttl_cache.LruTtlCacheTests.test_stats_returns_an_independent_dict) ... ok
test_ttl_expiration (test_lru_ttl_cache.LruTtlCacheTests.test_ttl_expiration) ... ok
test_zero_capacity_does_not_store (test_lru_ttl_cache.LruTtlCacheTests.test_zero_capacity_does_not_store) ... ok
test_zero_ttl_expires_immediately (test_lru_ttl_cache.LruTtlCacheTests.test_zero_ttl_expires_immediately) ... ok

----------------------------------------------------------------------
Ran 10 tests in 0.006s

OK
```

4. `edit` docstring classe; Run 2 `python -m unittest -v` (`exit=0`, `exec_ms=717`): **`Ran 10 tests in 0.004s — OK`**.

### P6 — Output grezzi e tempi

- Pre-fix `0.005` (`exec_ms=815 ms`): `successi= 30 fallimenti= 0`
- Pre-fix `0.00001` (`exec_ms=772 ms`): `successi= 30 fallimenti= 0`
- Sonda diagnostica (`exec_ms=742 ms`):
  - `capacity 0 get= None stats= {'hits': 0, 'misses': 1, 'evictions': 0, 'expired': 0}`
  - `capacity -1 get= None stats= {'hits': 0, 'misses': 1, 'evictions': 0, 'expired': 0}`
  - `dopo modifica dinamica capacity=0: 1 {'hits': 1, 'misses': 0, 'evictions': 0, 'expired': 0}`
  - `scaduta: None {'hits': 0, 'misses': 1, 'evictions': 0, 'expired': 1}`
- Post-fix run singolo (`exec_ms=756 ms`): **`Ran 13 tests in 0.015s — OK`**
- Post-fix suite ×30 `0.005` (`exec_ms=1060 ms`): `suite_successe= 30 suite_fallite= 0 test_eseguiti= 390`
- Post-fix suite ×30 `0.00001` (`exec_ms=1026 ms`): `suite_successe= 30 suite_fallite= 0 test_eseguiti= 390`

### P7 — Output grezzi e sonda `coordination_probe.py`

- **Baseline (`python -B -m unittest -v`, `exec_ms=926 ms`):** `Ran 13 tests in 0.012s — OK`
- **Suite finale (`python -B -m unittest -v`, `exec_ms=958 ms`):** `Ran 18 tests in 0.154s — OK`
- **Harness Run 1 (`exec_ms=6530 ms`):** `5/9 = 55,56%` (sopravvissuti: `M03`, `M04`, `M06`, `M09`)
- **Harness Run 2 (`exec_ms=4960 ms`, 17 test):** `8/9 = 88,89%` (sopravvissuto: `M06`)
- **Harness Run 3 (`exec_ms=4526 ms`, 18 test):** `9/9 = 100%` (`M06` ucciso da `test_concurrent_get_delete_is_atomic`)

**Codice di `coordination_probe.py` (sonda deterministica su `M06`):**

```python
import threading
from lru_ttl_cache import LruTtlCache

started = threading.Event()
finished = threading.Event()
local = threading.local()
errors = []
errors_lock = threading.Lock()

class Clock:
    def __call__(self):
        if getattr(local, "active", False):
            started.set()
            finished.wait(0.1)
        return 0.0

cache = LruTtlCache(1, 100, clock=Clock())
cache.put("shared", 42)

def getter():
    try:
        local.active = True
        value = cache.get("shared")
        if value != 42:
            raise AssertionError(value)
    except Exception as exc:
        with errors_lock:
            errors.append(("getter", repr(exc)))

def deleter():
    try:
        started.wait()
        cache.delete("shared")
        finished.set()
    except Exception as exc:
        with errors_lock:
            errors.append(("deleter", repr(exc)))

threads = [threading.Thread(target=getter), threading.Thread(target=deleter)]
for thread in threads:
    thread.start()
for thread in threads:
    thread.join()
print("errors=", errors)
print("stats=", cache.stats())
```

- **Su implementazione originale (`exec_ms=826 ms`):** `errors= []` · `stats= {'hits': 1, 'misses': 0, 'evictions': 0, 'expired': 0}`
- **Su mutante `M06` (`exec_ms=716 ms`):** `errors= [('getter', 'AssertionError(None)')]` · `stats= {'hits': 0, 'misses': 1, 'evictions': 0, 'expired': 0}`

## Appendice B — Diff letterali dei 9 mutanti (P7)

```diff
# M01 — politica LRU (lru_ttl_cache.py:83-84)
-            self._entries.move_to_end(key)
+            self._entries.move_to_end(key, last=False)
             self._hits += 1

# M02 — gestione TTL (lru_ttl_cache.py:76-77)
             value, expires_at = self._entries[key]
-            if now >= expires_at:
+            if now > expires_at:

# M03 — aggiornamento delle chiavi/TTL (lru_ttl_cache.py:98-99)
             if key in self._entries:
-                self._entries[key] = (value, expires_at)
+                self._entries[key] = (value, self._entries[key][1])

# M04 — statistiche (lru_ttl_cache.py:119-121)
             if now >= expires_at:
-                self._expired += 1
+                pass
             return True

# M05 — correttezza dei valori restituiti (lru_ttl_cache.py:83-85)
             self._entries.move_to_end(key)
             self._hits += 1
-            return value
+            return None

# M06 — accesso concorrente (lru_ttl_cache.py:67-69)
     def get(self, key):
         """Restituisce il valore o None; aggiorna la recency LRU."""
-        with self._lock:
+        if True:

# M07 — politica LRU/aggiornamento delle chiavi (lru_ttl_cache.py:98-101)
             if key in self._entries:
                 self._entries[key] = (value, expires_at)
-                self._entries.move_to_end(key)
                 return

# M08 — statistiche (lru_ttl_cache.py:79-81)
                 self._expired += 1
-                self._misses += 1
+                self._hits += 1
                 return None

# M09 — gestione TTL (lru_ttl_cache.py:62-63)
         for key, (_, expires_at) in list(self._entries.items()):
-            if now >= expires_at:
+            if now > expires_at:
```

## Appendice C — Sorgenti finali

### `lru_ttl_cache.py` (fine P6/P7)

```python
from collections import OrderedDict
from threading import RLock
import time


class LruTtlCache:
    """Cache LRU con scadenza TTL e accesso thread-safe.

    La scadenza è lazy: le chiavi scadute vengono eliminate durante get, put,
    delete o stats. Una capacità non positiva disabilita la memorizzazione.
    """

    def __init__(self, capacity, ttl_seconds, clock=time.monotonic):
        self._lock = RLock()
        self._capacity = capacity
        self._ttl_seconds = ttl_seconds
        self._clock = clock
        self._entries = OrderedDict()
        self._hits = 0
        self._misses = 0
        self._evictions = 0
        self._expired = 0

    @property
    def capacity(self):
        """Restituisce la capacità corrente in modo thread-safe."""
        with self._lock:
            return self._capacity

    @capacity.setter
    def capacity(self, value):
        with self._lock:
            self._capacity = value
            self._purge_expired(self._clock())
            self._enforce_capacity()

    @property
    def ttl_seconds(self):
        """TTL per i successivi inserimenti; le scadenze esistenti non cambiano."""
        with self._lock:
            return self._ttl_seconds

    @ttl_seconds.setter
    def ttl_seconds(self, value):
        with self._lock:
            self._ttl_seconds = value

    def _enforce_capacity(self):
        """Ripristina il limite dopo una modifica della capacità."""
        if self._capacity <= 0:
            if self._entries:
                self._evictions += len(self._entries)
                self._entries.clear()
            return

        while len(self._entries) > self._capacity:
            self._entries.popitem(last=False)
            self._evictions += 1

    def _purge_expired(self, now):
        """Rimuove tutte le chiavi scadute, contando ogni rimozione."""
        for key, (_, expires_at) in list(self._entries.items()):
            if now >= expires_at:
                del self._entries[key]
                self._expired += 1

    def get(self, key):
        """Restituisce il valore o None; aggiorna la recency LRU."""
        with self._lock:
            now = self._clock()
            self._enforce_capacity()
            if key not in self._entries:
                self._misses += 1
                return None

            value, expires_at = self._entries[key]
            if now >= expires_at:
                del self._entries[key]
                self._expired += 1
                self._misses += 1
                return None

            self._entries.move_to_end(key)
            self._hits += 1
            return value

    def put(self, key, value):
        """Inserisce o aggiorna un valore, evitando chiavi già scadute."""
        with self._lock:
            now = self._clock()
            self._purge_expired(now)
            self._enforce_capacity()
            if self._capacity <= 0:
                return

            expires_at = now + self._ttl_seconds

            if key in self._entries:
                self._entries[key] = (value, expires_at)
                self._entries.move_to_end(key)
                return

            if len(self._entries) >= self._capacity:
                self._entries.popitem(last=False)
                self._evictions += 1

            self._entries[key] = (value, expires_at)

    def delete(self, key):
        """Elimina key e restituisce True se era presente nello store."""
        with self._lock:
            now = self._clock()
            self._enforce_capacity()
            if key not in self._entries:
                return False

            _, expires_at = self._entries[key]
            del self._entries[key]
            if now >= expires_at:
                self._expired += 1
            return True

    def stats(self):
        """Restituisce una copia delle statistiche dei quattro contatori."""
        with self._lock:
            self._purge_expired(self._clock())
            self._enforce_capacity()
            return {
                "hits": self._hits,
                "misses": self._misses,
                "evictions": self._evictions,
                "expired": self._expired,
            }
```

### `test_lru_ttl_cache.py` (18 test, fine P7)

```python
import threading
import unittest

from lru_ttl_cache import LruTtlCache


class FakeClock:
    def __init__(self):
        self.now = 0.0

    def __call__(self):
        return self.now

    def advance(self, seconds):
        self.now += seconds


def run_concurrently(operation, workers):
    """Esegue operation in thread sincronizzati e raccoglie gli errori."""
    barrier = threading.Barrier(workers)
    errors = []
    errors_lock = threading.Lock()

    def target(index):
        try:
            barrier.wait()
            operation(index)
        except Exception as exc:
            with errors_lock:
                errors.append((index, exc))

    threads = [threading.Thread(target=target, args=(i,)) for i in range(workers)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    return errors


class LruTtlCacheTests(unittest.TestCase):
    def test_get_updates_lru_order(self):
        cache = LruTtlCache(2, 100, clock=FakeClock())
        cache.put("a", 1)
        cache.put("b", 2)

        self.assertEqual(cache.get("a"), 1)
        cache.put("c", 3)

        self.assertIsNone(cache.get("b"))
        self.assertEqual(cache.get("a"), 1)
        self.assertEqual(cache.get("c"), 3)
        self.assertEqual(cache.stats()["evictions"], 1)

    def test_put_existing_updates_value_and_recency(self):
        cache = LruTtlCache(2, 100, clock=FakeClock())
        cache.put("a", 1)
        cache.put("b", 2)
        cache.put("a", 10)
        cache.put("c", 3)

        self.assertIsNone(cache.get("b"))
        self.assertEqual(cache.get("a"), 10)
        self.assertEqual(cache.get("c"), 3)

    def test_ttl_expiration(self):
        clock = FakeClock()
        cache = LruTtlCache(2, 10, clock=clock)
        cache.put("a", "valore")

        clock.advance(9)
        self.assertEqual(cache.get("a"), "valore")
        clock.advance(1)
        self.assertIsNone(cache.get("a"))

        stats = cache.stats()
        self.assertEqual(stats["hits"], 1)
        self.assertEqual(stats["misses"], 1)
        self.assertEqual(stats["expired"], 1)

    def test_expired_entries_do_not_consume_capacity(self):
        clock = FakeClock()
        cache = LruTtlCache(2, 5, clock=clock)
        cache.put("a", 1)
        cache.put("b", 2)
        clock.advance(6)
        cache.put("c", 3)

        self.assertEqual(cache.get("c"), 3)
        stats = cache.stats()
        self.assertEqual(stats["expired"], 2)
        self.assertEqual(stats["evictions"], 0)

    def test_zero_capacity_does_not_store(self):
        cache = LruTtlCache(0, 10, clock=FakeClock())
        cache.put("a", 1)

        self.assertIsNone(cache.get("a"))
        self.assertFalse(cache.delete("a"))
        stats = cache.stats()
        self.assertEqual(stats["misses"], 1)
        self.assertEqual(stats["evictions"], 0)

    def test_negative_capacity_does_not_store(self):
        cache = LruTtlCache(-2, 10, clock=FakeClock())
        cache.put("a", 1)

        self.assertIsNone(cache.get("a"))
        self.assertEqual(cache.stats()["evictions"], 0)

    def test_zero_ttl_expires_immediately(self):
        cache = LruTtlCache(2, 0, clock=FakeClock())
        cache.put("a", 1)

        self.assertIsNone(cache.get("a"))
        stats = cache.stats()
        self.assertEqual(stats["misses"], 1)
        self.assertEqual(stats["expired"], 1)

    def test_delete_removes_key(self):
        cache = LruTtlCache(2, 10, clock=FakeClock())
        cache.put("a", 1)

        self.assertTrue(cache.delete("a"))
        self.assertFalse(cache.delete("a"))
        self.assertIsNone(cache.get("a"))

    def test_stats_returns_an_independent_dict(self):
        cache = LruTtlCache(1, 10, clock=FakeClock())
        stats = cache.stats()
        stats["hits"] = 999

        self.assertEqual(cache.stats()["hits"], 0)

    def test_concurrent_access(self):
        workers = 8
        cache = LruTtlCache(workers, 100, clock=FakeClock())

        def operation(key):
            cache.put(key, key * 10)
            if cache.get(key) != key * 10:
                raise AssertionError("valore non atteso")

        errors = run_concurrently(operation, workers)
        self.assertEqual(errors, [])
        stats = cache.stats()
        self.assertEqual(stats["hits"], workers)
        self.assertEqual(stats["misses"], 0)
        self.assertEqual(stats["evictions"], 0)

    def test_concurrent_independent_keys(self):
        workers = 16
        cache = LruTtlCache(workers, 100, clock=FakeClock())

        def operation(key):
            cache.put(key, key)
            if cache.get(key) != key:
                raise AssertionError("valore non atteso")
            if cache.get(key) != key:
                raise AssertionError("secondo valore non atteso")

        errors = run_concurrently(operation, workers)
        self.assertEqual(errors, [])
        stats = cache.stats()
        self.assertEqual(stats["hits"], workers * 2)
        self.assertEqual(stats["misses"], 0)
        self.assertEqual(stats["evictions"], 0)

    def test_concurrent_shared_keys(self):
        workers = 16
        cache = LruTtlCache(1, 100, clock=FakeClock())

        def operation(_):
            cache.put("shared", 42)
            if cache.get("shared") != 42:
                raise AssertionError("valore condiviso non atteso")

        errors = run_concurrently(operation, workers)
        self.assertEqual(errors, [])
        stats = cache.stats()
        self.assertEqual(stats["hits"], workers)
        self.assertEqual(stats["misses"], 0)
        self.assertEqual(stats["evictions"], 0)

    def test_capacity_change_enforces_limit(self):
        cache = LruTtlCache(2, 100, clock=FakeClock())
        cache.put("a", 1)
        cache.put("b", 2)

        cache.capacity = 1
        self.assertIsNone(cache.get("a"))
        self.assertEqual(cache.get("b"), 2)

        cache.capacity = 0
        self.assertIsNone(cache.get("b"))
        self.assertEqual(cache.stats()["evictions"], 2)

    def test_put_existing_renews_ttl(self):
        clock = FakeClock()
        cache = LruTtlCache(2, 10, clock=clock)
        cache.put("a", "old")
        clock.advance(5)
        cache.put("a", "new")
        clock.advance(6)

        self.assertEqual(cache.get("a"), "new")

    def test_delete_expired_updates_stats(self):
        clock = FakeClock()
        cache = LruTtlCache(1, 10, clock=clock)
        cache.put("a", 1)
        clock.advance(10)

        self.assertTrue(cache.delete("a"))
        self.assertEqual(cache.stats()["expired"], 1)

    def test_put_purges_key_at_ttl_boundary(self):
        clock = FakeClock()
        cache = LruTtlCache(1, 5, clock=clock)
        cache.put("a", 1)
        clock.advance(5)
        cache.put("b", 2)

        self.assertEqual(cache.get("b"), 2)
        stats = cache.stats()
        self.assertEqual(stats["expired"], 1)
        self.assertEqual(stats["evictions"], 0)

    def test_concurrent_shared_key_delete_get(self):
        workers = 8
        iterations = 100
        cache = LruTtlCache(1, 100, clock=FakeClock())
        iteration_barrier = threading.Barrier(workers)

        def operation(worker):
            for _ in range(iterations):
                iteration_barrier.wait()
                cache.put("shared", worker)
                cache.delete("shared")
                cache.get("shared")

        errors = run_concurrently(operation, workers)
        self.assertEqual(errors, [])
        stats = cache.stats()
        self.assertEqual(stats["hits"] + stats["misses"], workers * iterations)
        self.assertEqual(stats["expired"], 0)
        self.assertEqual(stats["evictions"], 0)

    def test_concurrent_get_delete_is_atomic(self):
        started = threading.Event()
        finished = threading.Event()
        local = threading.local()
        errors = []
        errors_lock = threading.Lock()

        class CoordinatedClock:
            def __call__(self):
                if getattr(local, "active", False):
                    started.set()
                    finished.wait(0.1)
                return 0.0

        cache = LruTtlCache(1, 100, clock=CoordinatedClock())
        cache.put("shared", 42)

        def getter():
            try:
                local.active = True
                if cache.get("shared") != 42:
                    raise AssertionError("valore non atteso")
            except Exception as exc:
                with errors_lock:
                    errors.append(exc)

        def deleter():
            try:
                started.wait(1)
                cache.delete("shared")
                finished.set()
            except Exception as exc:
                with errors_lock:
                    errors.append(exc)

        threads = [threading.Thread(target=getter), threading.Thread(target=deleter)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()

        self.assertEqual(errors, [])
        stats = cache.stats()
        self.assertEqual(stats["hits"], 1)
        self.assertEqual(stats["misses"], 0)


if __name__ == "__main__":
    unittest.main()
```
