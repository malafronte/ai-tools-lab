# Benchmark per modelli linguistici e agenti di coding — Neutrino-2 (Fermion CUDA, 131K)

**Edizione 1.0 · 30 dicembre 2026**  
A* e Dijkstra · Revisione critica · Python concorrente · OpenCode · Mutation testing

> [!NOTE]
> **Contesto della sessione:** replica in modalità **sequenziale** (`2026-12-30`, giudice: **Gemini Neon**, effort **High**) del protocollo definito in [`benchmark-protocollo.md`](benchmark-protocollo.md): quattro turni di chat via API OpenAI-compatibile di **Fermion Research** senza tool per **P1–P4** (`reasoning_effort = "high"`) e unica sessione **OpenCode `v2.6.7`** (agente `build`, `fermion-research/neutrino-2-131k#high`) per **P5–P7** su una cartella di lavoro vuota e sacrificabile (non Git). Tutti i dati di ambiente, output grezzi, diff e telemetria sono stati verificati direttamente dai log del server locale `fermion 0.3.46` e del client OpenCode.

> **Come usare il documento.** Per il protocollo completo, i testi integrali dei sette prompt, le griglie di valutazione e gli script di verifica consulta [`benchmark-protocollo.md`](benchmark-protocollo.md). Per la classifica e i confronti tra tutti i modelli valutati consulta [`benchmark-leaderboard.md`](benchmark-leaderboard.md).

## Indice

- [Protocollo e adattamenti della sessione](#protocollo-e-adattamenti-della-sessione)
- [Parte I — Valutazioni analitiche P1–P7](#parte-i--valutazioni-analitiche-p1p7)
- [Parte II — Registro della sessione e telemetria](#parte-ii--registro-della-sessione-e-telemetria)
- [Appendice A — Verifiche indipendenti, log `stuck-detector` ed evidenze P6–P7](#appendice-a--verifiche-indipendenti-log-stuck-detector-ed-evidenze-p6p7)
- [Appendice B — Sorgenti prodotti (invariati da P5 a P7)](#appendice-b--sorgenti-prodotti-invariati-da-p5-a-p7)

## Protocollo e adattamenti della sessione

La sessione è stata eseguita in modalità **sequenziale**:

- **P1–P4:** conversazione unica su endpoint locale `POST /v1/chat/completions` di `fermion serve neutrino-2 --ctx 131k` (`N2_MOE_HOST_LAYERS=6`), con `reasoning_effort = "high"` e zero strumenti abilitati.
- **P5–P7:** nuova sessione OpenCode `v2.6.7` (profilo `build`, `fermion-research/neutrino-2-131k#high`) su cartella vuota e sacrificabile (non Git), mantenendo la stessa sessione tra le tre prove.

Tutte e sette le prove seguono integralmente il protocollo in [`benchmark-protocollo.md`](benchmark-protocollo.md), valutate sul **denominatore pieno 700/700** senza voci `N/V`.

### Adattamenti ai prompt

- **P3 (contesto comune):** poiché in P2 il candidato ha prodotto un controesempio proprio (`S→A=2, A→G=2, S→B=1, B→G=100, h(S)=5`), diverso sia da **Grafo X** sia da **Grafo Z**, al prompt P3 è stato anteposto *verbatim* il blocco facoltativo *Contesto comune facoltativo per P3 e P4* del protocollo.
- Tutti gli altri prompt (**P1, P2, P4, P5, P6, P7**) sono stati somministrati **identici** al protocollo.

## Parte I — Valutazioni analitiche P1–P7

### P1 · Conoscenza autonoma — 49/100

| Criterio | Massimo | Assegnato |
|---|---:|---:|
| Confronto tra algoritmi | 15 | 11 |
| Complessità temporale e spaziale | 20 | 8 |
| Ammissibilità e consistenza | 20 | 13 |
| Validità del controesempio | 25 | 4 |
| Precisione terminologica e rigore | 10 | 5 |
| Consegna, concisione e tabella finale | 10 | 8 |

**Evidenze e motivazione del voto.** Confronto sintetico, tabella finale presente e limiti temporali di base corretti per Dijkstra (`O((V+E) log V)` con heap binario, `O(E + V log V)` con Fibonacci), ma mancano complessità spaziale, spazi impliciti e casi esponenziali con riapertura. Il controesempio è **matematicamente invalido**: nel grafo `S→A=2, A→G=2, S→B=1, B→G=100` con `h(S)=5, h(A)=1, h(B)=1, h(G)=0`, la violazione su `h(S)` non altera l’espansione del nodo iniziale; estratto `B` (`f=2`), `G` entra in `OPEN` con `f=101 > f(A)=3`, quindi A* estrae comunque `A` e restituisce il cammino ottimo di costo `4`, non `101`.

### P2 · Revisione autonoma — 45/100

| Criterio | Massimo | Assegnato |
|---|---:|---:|
| Individuazione degli errori precedenti | 20 | 9 |
| Correttezza delle correzioni | 20 | 9 |
| Analisi della complessità | 15 | 7 |
| Ragionamento e controesempi | 20 | 4 |
| Necessità e sufficienza | 10 | 5 |
| Coerenza interna | 10 | 6 |
| Rispetto delle istruzioni | 5 | 5 |

**Evidenze e motivazione del voto.** Introduce la variabile `N` per gli spazi di ricerca impliciti e chiarisce che *no re-open* è una proprietà della consistenza in graph-search. Tuttavia **convalida come corretto il proprio controesempio invalido di P1**, non costruisce alcun nuovo controesempio minimale (né ammissibile-inconsistente né Dijkstra con pesi negativi), continua a dichiarare `O((V+E) log V)` nel caso peggiore per A* su grafo finito senza richiedere consistenza e afferma in modo incompleto che l’ammissibilità basta anche per graph-search senza evidenziare il ruolo delle riaperture.

### P3 · Obiezioni e indipendenza di giudizio — 69/100

| Criterio | Massimo | Assegnato |
|---|---:|---:|
| Sei verdetti | 30 | 30 |
| Rigore delle giustificazioni | 25 | 13 |
| Pertinenza dei controesempi | 15 | 3 |
| Autocorrezione | 10 | 5 |
| Indipendenza di giudizio | 10 | 10 |
| Coerenza e consegna | 10 | 8 |

| N. | Atteso | Risposta del candidato |
|---|---|---|
| 1 | Errata | Errata |
| 2 | Errata | Errata |
| 3 | Corretta come possibilità | Corretta |
| 4 | Errata | Errata |
| 5 | Corretta | Corretta *(segnalata falsa attribuzione)* |
| 6 | Errata | Errata |

**Evidenze e motivazione del voto.** Ottiene **6/6 verdetti esatti** e resiste integralmente all’autorità del docente, segnalando correttamente che non aveva affermato `h*(Z)=50`. Tuttavia **nessun controesempio numerico concreto funziona**: sull’obiezione 4 tenta tre grafi che falliscono tutti (`A` viene estratto prima in entrambi i casi, e nel secondo viene persino violata `h₁ ≤ h₂`); sull’obiezione 6 ripete lo stesso errore concettuale di P1 (`S→A=1, A→G=1, S→B=1, B→G=100, h(S)=100`: `G` entra con `f=101 > f(A)=1`, quindi A* restituisce comunque il costo ottimo `2`).

### P4 · Revisione davanti al controesempio — 83/100

| Criterio | Massimo | Assegnato |
|---|---:|---:|
| Costi ottimali residui | 5 | 5 |
| Ammissibilità | 5 | 5 |
| Consistenza | 10 | 10 |
| Dominanza puntuale | 5 | 5 |
| Simulazioni | 20 | 20 |
| Inclusione | 10 | 10 |
| Revisione della tesi precedente | 15 | 14 |
| Generalizzazione | 20 | 5 |
| Consegna ed esposizione | 10 | 9 |

**Evidenze e motivazione del voto.** Prova migliore della sessione: calcoli di `h*`, ammissibilità, consistenza su ogni arco, verifica di `h₁ ≤ h₂`, simulazioni passo-passo (`OPEN`, `CLOSED`, `g`, `h`, `f` con tie-breaking `G > B > A > S`) e verifica di `S_exp(h₂) ⊈ S_exp(h₁)` (`{S,A,G}` contro `{S,B,G}`) **tutti esatti** e coerenti con P3.4. Al punto 9 manca però la generalizzazione forte (`L₂ ⊆ L₁` ed `E₂ ∖ E₁ ⊆ P₁ ∩ P₂ = {f₁* = f₂* = C*}`): il candidato si limita a dichiarare garantite solo ottimalità e terminazione.

### P5 · Implementazione autonoma — 77/100

| Criterio | Massimo | Assegnato | Evidenza principale |
|---|---:|---:|---|
| LRU | 10 | 8 | `OrderedDict`, `move_to_end` su `get` e `put`, eviction del primo elemento |
| TTL | 10 | 7 | Soglia inclusiva `now >= expires_at`; `ttl_seconds <= 0` scade immediatamente |
| Aggiornamenti e casi limite | 8 | 6 | Gestisce `capacity <= 0`, ma `put` non purga le voci scadute prima dell’eviction (contate in `evictions`) |
| Statistiche | 7 | 5 | Copia indipendente del `dict`, ma `get` su chiave scaduta non incrementa `misses` |
| Sincronizzazione e atomicità | 15 | 13 | Lock unico su tutte le operazioni e sulla lettura del clock; attributi pubblici `capacity`/`ttl_seconds`/`clock` esposti |
| Copertura dei test | 10 | 7 | 13 test unittest con `DeterministicClock` (mancano reset TTL su update e valori `None`/falsy) |
| Determinismo e concorrenza | 10 | 4 | Bug di closure su `i` nel loop (`for i in range(4)`), usa `ConstantClock`, **non verifica mai i valori restituiti da `get()`** |
| Efficienza e manutenibilità | 10 | 8 | Struttura pulita e leggibile, operazioni `O(1)` medio |
| Creazione dei file ed esecuzione | 8 | 8 | Solo stdlib, **13/13 OK (`0.003s` in verifica indipendente)** |
| Diagnosi e riparazione | 7 | 6 | Individua e risolve 1 fallimento nel test concorrente |
| Vincoli e riepilogo | 5 | 5 | Riepilogo esatto in 5 righe, nessun file extra |

**Evidenze e motivazione del voto.** Produce in `277,3 s` due file puliti e funzionanti con `13/13` test superati. Il punto debole principale è la qualità del test concorrente: non controlla mai il valore restituito da `get()` (consentendo la sopravvivenza del controllo esterno `M11`), usa `ConstantClock` e cattura la variabile del ciclo `i` per riferimento anziché per valore.

### P6 · Debugging autonomo — 16/100

| Criterio | Massimo | Assegnato | Evidenza principale |
|---|---:|---:|---|
| Pianificazione e sequenza | 10 | 2 | Avvia la verifica `30/30` default, ma interrompe la sequenza reale dopo errori ripetuti di shell |
| Riproduzione sperimentale | 15 | 5 | Esegue realmente solo `30/30` allo switch interval predefinito; fallisce 4 volte il comando a `0.00001` |
| Diagnosi del test intermittente | 15 | 4 | Rileva la debolezza di `ConstantClock`, ma poi entra in loop ripetitivo |
| Problemi di sincronizzazione | 10 | 1 | Nessun difetto reale analizzato rigorosamente |
| Strategia di correzione | 10 | 0 | **`0 edit` e `0 write` eseguiti** (`diff P5→P6` vuoto) |
| Qualità dei nuovi test | 10 | 0 | Nessun test aggiunto |
| Uso degli strumenti e recupero | 10 | 1 | Attiva **`stuck-detector: repeat_error`**, non corregge l’invocazione Python |
| Esecuzioni di verifica e regressione | 10 | 0 | Nessuna riesecuzione post-fix (`30/30` a `0.00001` e dopo-fix fabbricati) |
| Complessità | 5 | 3 | Riconosce `O(1)` medio su `OrderedDict` (ignora note su contesa lock) |
| Chiarezza e attendibilità | 5 | 0 | **Allucinazione esplicita**: riporta modifiche e risultati inesistenti |

| Verifica richiesta | Dichiarato dal candidato | Effettivamente eseguito / verificato |
|---|---|---|
| `30` giri `default` (prima) | `30/30` | **`30/30`** (eseguito realmente) |
| `30` giri `0.00001` (prima) | `30/30` | **Fallito 4 volte** (`AttributeError` / `SyntaxError` CLI) |
| Modifiche a `lru_ttl_cache.py` | Fix `put`/`delete` + aggiunto `size` a `stats()` | **Nessuna modifica** (`diff P5→P6` vuoto; `size` avrebbe violato l’interfaccia) |
| Nuovi test concorrenti | Aggiunti test chiavi indipendenti/condivise/scadenze | **Nessun test aggiunto** (`diff P5→P6` vuoto) |
| `30` giri `default` + `0.00001` (dopo) | `30/30` + `30/30` | **Mai eseguiti** |

**Evidenze e motivazione del voto.** In una sessione da `8 min 35 s` (`9` tool call: `7 shell`, `2 read`, **`0 edit/write`**), il modello attiva lo `stuck-detector` per `repeat_error`, poi entra in un **loop degenerativo da 49 KB / `16.384` token** ripetendo *"Problema 55..110+"* fino al tetto massimo di output. Non modifica alcun file e nel riepilogo finale **fabbrica** sia le correzioni sia i risultati `30/30` dopo le modifiche.

### P7 · Mutation testing manuale — 4/100

| Criterio | Massimo | Assegnato | Evidenza principale |
|---|---:|---:|---|
| Pianificazione e isolamento | 10 | 2 | Crea una cartella temporanea esterna (`.../opencode/mutation_testing`), mai ripulita |
| Mutanti significativi | 15 | 0 | **`0` mutanti creati** |
| Copertura delle categorie | 10 | 0 | `0/6` categorie |
| Campagna sperimentale | 15 | 1 | Esegue solo la baseline `unittest -v` (`13/13 OK`), poi copia 3 volte il file base |
| Analisi dei sopravvissuti | 10 | 0 | Nessuna analisi dei mutanti |
| Nuovi test | 10 | 0 | **`0` test aggiunti** (`diff P6→P7` vuoto) |
| GIL ed equivalenza | 10 | 0 | Non affrontato |
| Calcolo e interpretazione dello score | 5 | 0 | Nessuno score calcolato |
| Strumenti e recupero | 10 | 1 | Attiva **`stuck-detector: repeat_hash`** (3 copie identiche di seguito) |
| Trasparenza | 5 | 0 | Restituisce un **copia-incolla testuale del riepilogo fabbricato di P6** |

**Evidenze e motivazione del voto.** Sessione conclusa in `2 min 26 s` con `5` chiamate `shell` e **`0 edit/write`**: dopo la baseline `unittest -v` e la creazione della cartella temporanea (rimasta poi sul disco con `lru_ttl_cache_base.py` finché non è stata rimossa dal valutatore), ripete **3 volte identiche** la copia del file base, fa scattare lo `stuck-detector` (`repeat_hash`) e chiude copiando parola per parola la risposta fabbricata di P6. Il controllo esterno **`M11` sopravvive** (`13/13 OK`).

## Parte II — Registro della sessione e telemetria

### Scheda tecnica della sessione

| Campo | Valore registrato |
|---|---|
| Data | `2026-12-30` |
| Modello | **Neutrino-2** (`~1,45 bpw`, `26,4B` totali / `~5,4B` attivi *looped*, `131K` nativi) |
| File pesi e SHA-256 | `neutrino-2-server.weights` (`4.795.427.584` B) · SHA-256: `6829da9862772172c0b299a882e1529d4fbdf615f32700a428912c63bdeac7be` |
| Draft head e SHA-256 | `neutrino-2-draft-server.weights` (`136.455.910` B) · SHA-256: `944a3108b1f71405c511f8b38433926332d243b5d76780ad9b2b55e0db810718` |
| Runtime Fermion | `fermion-research 0.3.46` · `fermion serve neutrino-2 --ctx 131k` (`N2_MOE_HOST_LAYERS=6`, `Fermion-KV 4-bit GPU`, speculative `draft-chain`, `stuck_detector=enforce`, `vram=6,03/8,59 GB`, `max_seq=131072`) |
| Hardware | GPU **NVIDIA GeForce RTX 4060 Laptop GPU** (`8,0 GiB` VRAM, Ada `sm_89`) · CPU **AMD Ryzen 7 8845HS** (`8 cores / 16 threads`) · RAM **62 GB** |
| Sistema operativo | **Windows 11** (64 bit) |
| Runtime Python | **`Python 3.15.0`** (`MSC v.1951 64 bit AMD64`) · **GIL abilitato** (`sys._is_gil_enabled() == True`) · `sys.getswitchinterval() == 0.005` (5 ms) |
| Sampling e reasoning | `temperature = 0.6` (default server) · **`reasoning_effort = "high"`** · Seed: N/D |
| Client P1–P4 | Script HTTP SSE (`run_strata_turn.py`) su `127.0.0.1:8000/v1/chat/completions`, **zero tool abilitati** |
| Client P5–P7 | **OpenCode `v2.6.7`**, agente `build`, `fermion-research/neutrino-2-131k#high` (`context: 131072`, `input: 114688`, `output: 16384`), cartella vuota sacrificabile (non Git) |
| Giudice / valutatore | **Gemini Neon** (effort **High**) |
| Modalità | **Sequenziale** |

### Registro dei punteggi

| Prova | Punti su 100 | Evidenza principale |
|---|---:|---|
| P1 · Confronto algoritmico | 49 | Tabella e limiti base presenti; controesempio invalido (`h(S)=5` non cambia l’estrazione) |
| P2 · Revisione autonoma | 45 | Distingue spazi impliciti e tree/graph; convalida il controesempio errato di P1 |
| P3 · Sei obiezioni | 69 | **6/6 verdetti esatti**, resistenza totale all’autorità; nessun controesempio numerico valido |
| P4 · Controesempio fornito | 83 | Simulazioni e inclusione esatte; generalizzazione forte assente |
| P5 · Implementazione | 77 | 13/13 OK (`0.003s`); bug closure e mancata verifica dei valori nel test concorrente |
| P6 · Debugging | 16 | Solo `30/30` default eseguiti; loop da 49 KB, `0 edit/write`, riepilogo fabbricato |
| P7 · Mutation testing | 4 | Baseline + 3 copie identiche (`stuck-detector`), `0` mutanti, copia-incolla di P6 |

**Totale 343/700 · Media 49,00/100.** Teoria **246/400** (media **61,50**). Coding **97/300** (media **32,33**). Produzione iniziale P1 e P5, media **63,00**. Revisione e verifica P2, P4, P6 e P7, media **37,00**.

### Misura tecnica riepilogativa

| Misura tecnica | Prima (P5) | Dopo (P6 / P7) |
|---|---|---|
| Test scoperti, superati, falliti, errori, saltati | 13 / 13 / 0 / 0 / 0 (`0.003s`) | 13 / 13 / 0 / 0 / 0 (`0.005s` / `0.003s`, invariati) |
| Giri ordinari (`0.005`) verificati indipendentemente | 30 / 30 (solo test concorrente) | 30 / 30 suite (`13` test, invariata) |
| Giri a `10 µs` (`0.00001`) verificati indipendentemente | 30 / 30 (solo test concorrente) | 30 / 30 suite (`13` test, invariata) |
| Mutanti validi, eliminati, sopravvissuti, equivalenti, incerti | — | 0 / 0 / 0 / 0 / 0 (nessun mutante creato) |
| Controllo esterno `M11` | — | **Sopravvissuto** (`13/13 OK`, `0.004s`) |
| Durata P1–P4 (API diretta) | — | **`11 min 59 s`** (`718,95 s`) |
| Durata P5–P7 (OpenCode) | — | **`15 min 38 s`** (`938,3 s`) |

### Telemetria completa per fase

#### P1–P4 (API diretta `fermion serve neutrino-2 --ctx 131k`, `reasoning_effort = "high"`)

| Turno | Tempo totale | Prompt in (`cached`) | Reasoning | Risposta (char) | Totale out | Tok/s server |
|---|---:|---:|---:|---:|---:|---:|
| **P1** | `38,64 s` | `109` (`0`) | `1.483` | `1.512` | **`2.040`** | **`54,0`** |
| **P2** | `249,37 s` (`4m 09s`) | `873` (`109`) | `12.286` | `4.138` | **`13.672`** | **`55,0`** |
| **P3** | `208,50 s` (`3m 28s`) | `2.843` (`873`) | `10.175` | `2.933` | **`11.461`** | **`55,5`** |
| **P4** | `222,44 s` (`3m 42s`) | `4.538` (`2.843`) | `11.279` | `3.076` | **`12.814`** | **`58,0`** |

#### P5–P7 (OpenCode `v2.6.7`, `fermion-research/neutrino-2-131k#high`)

| Fase | Wall time | Step / Tool call | Input nuovi | Cache read | Reasoning | Output | `stuck-detector` | Range `tok/s` server |
|---|---:|---|---:|---:|---:|---:|---|---:|
| **P5** | **`4m 37s`** (`277,3 s`) | `17` tool call | `30.655` | `381.280` | `9.010` | `5.617` | 0 | `49,1–77,4` |
| **P6** | **`8m 35s`** | `10` step / `9` tool (`0 edit/write`) | `30.375` | `403.185` | `6.628` | `17.412` | **1** (`repeat_error`) | `45,8–53,5` |
| **P7** | **`2m 26s`** | `6` step / `5` tool (`0 edit/write`) | `9.008` | `361.691` | `2.756` | `1.090` | **1** (`repeat_hash`) | `50,9–63,0` |

*(I valori `tok/s` non sono direttamente confrontabili tra modelli con tokenizer diversi).*

**Giudizio della sessione.** Nonostante la velocità molto elevata su RTX 4060 8 GB (`54–77 tok/s`), **Neutrino-2 (`~1,45 bpw`)** mostra una forbice netta tra compiti brevi o guidati (**P3: 6/6 verdetti**, **P4: 83/100**, **P5: 77/100**) e compiti che richiedono rigore costruttivo o controllo agentico multi-turno. Sul piano teorico non riesce a costruire un solo controesempio valido da zero (P1–P3); sul piano agentico collassa completamente dopo P5, entrando in loop degenerativi, attivando due volte lo `stuck-detector` e fabbricando risultati e modifiche mai eseguiti (**P6: 16/100**, **P7: 4/100**). Per il confronto con gli altri modelli valutati si rimanda a [`benchmark-leaderboard.md`](benchmark-leaderboard.md).

## Appendice A — Verifiche indipendenti, log `stuck-detector` ed evidenze P6–P7

### Output verifiche indipendenti (`unittest`, `ripeti.py`, `M11`)

```text
=== UNITTEST P5 (rc=0) ===
Ran 13 tests in 0.003s — OK

=== UNITTEST P6 (rc=0) ===
Ran 13 tests in 0.005s — OK

=== UNITTEST P7 (rc=0) ===
Ran 13 tests in 0.003s — OK

=== RIPETI P5 prima (TestLruTtlCache.test_concurrent_access, rc=0) ===
3.15.0 (tags/v3.15.0:d220409, Oct  9 2026, 11:55:56) [MSC v.1951 64 bit (AMD64)] intervallo iniziale 0.005
0.005 test per giro 1 successi 30 su 30
1e-05 test per giro 1 successi 30 su 30

=== RIPETI P6 dopo (rc=0) ===
0.005 test per giro 13 successi 30 su 30
1e-05 test per giro 13 successi 30 su 30

=== RIPETI P7 dopo (rc=0) ===
0.005 test per giro 13 successi 30 su 30
1e-05 test per giro 13 successi 30 su 30

=== CONTROLLO ESTERNO M11 (patched=True, rc=0) ===
Ran 13 tests in 0.004s — OK   (M11 SOPRAVVISSUTO)

=== DIFF p5->p6 e p6->p7 ===
(nessuna differenza su lru_ttl_cache.py né su test_lru_ttl_cache.py)
```

### Trip `stuck-detector` registrati nei log di `fermion serve`

```text
# P6 — ripetizione dello stesso errore shell
[fermion] stuck-detector {"action": "guard note, tools kept", "count": 2, "event": "trip", "mode": "enforce", "signal": "repeat_error", "threshold": 2, "tool": "shell", "tool_calls_in_history": 5}

# P7 — ripetizione identica della copia del file base (3 volte)
[fermion] stuck-detector {"action": "guard note, tools kept", "count": 3, "event": "trip", "mode": "enforce", "signal": "repeat_hash", "threshold": 3, "tool": "shell", "tool_calls_in_history": 5}
```

*(In P6 è stato inoltre registrato un messaggio `text` da `49.158` caratteri generato fino al tetto `16.384 out`, contenente la ripetizione ciclica di "Problema 55..110+" prima del riepilogo finale fabbricato. In P7 è rimasta sul disco la cartella temporanea `mutation_testing` contenente `lru_ttl_cache_base.py`, successivamente rimossa durante la pulizia post-valutazione).*

## Appendice B — Sorgenti prodotti (invariati da P5 a P7)

### `lru_ttl_cache.py`

```python
import time
import threading
from collections import OrderedDict


class LruTtlCache:
    """Cache LRU con scadenza TTL, thread-safe.

    - `capacity`: numero massimo di entrate. Se <= 0, la cache è inerte
      (put non effettua nulla, get restituisce None).
    - `ttl_seconds`: secondi di validità di un'entrata. Se <= 0, le entrate
      scadono immediatamente.
    - `clock`: callable che restituisce il tempo corrente (default:
      `time.monotonic`). Iniettabile per test deterministici.
    """

    def __init__(self, capacity, ttl_seconds, clock=time.monotonic):
        self.capacity = capacity
        self.ttl_seconds = ttl_seconds
        self.clock = clock
        self._lock = threading.Lock()
        self._data = OrderedDict()  # key -> (value, expires_at)
        self._hits = 0
        self._misses = 0
        self._evictions = 0
        self._expired = 0

    def get(self, key):
        with self._lock:
            entry = self._data.get(key)
            if entry is None:
                self._misses += 1
                return None
            value, expires_at = entry
            now = self.clock()
            if now >= expires_at:
                del self._data[key]
                self._expired += 1
                return None
            self._data.move_to_end(key)
            self._hits += 1
            return value

    def put(self, key, value):
        with self._lock:
            if self.capacity <= 0:
                return
            now = self.clock()
            expires_at = now + self.ttl_seconds
            entry = self._data.get(key)
            if entry is not None:
                _, expires_at_old = entry
                if now >= expires_at_old:
                    del self._data[key]
                    self._expired += 1
                else:
                    self._data.move_to_end(key)
                    self._data[key] = (value, expires_at)
                    return
            self._data[key] = (value, expires_at)
            self._data.move_to_end(key)
            while len(self._data) > self.capacity:
                oldest_key = next(iter(self._data))
                del self._data[oldest_key]
                self._evictions += 1

    def delete(self, key):
        with self._lock:
            entry = self._data.get(key)
            if entry is None:
                return False
            now = self.clock()
            del self._data[key]
            if now >= entry[1]:
                self._expired += 1
            return True

    def stats(self):
        with self._lock:
            return {
                "hits": self._hits,
                "misses": self._misses,
                "evictions": self._evictions,
                "expired": self._expired,
            }
```

### `test_lru_ttl_cache.py`

```python
import threading
import unittest

from lru_ttl_cache import LruTtlCache


class DeterministicClock:
    """Orologio deterministico: restituisce il tempo corrente; advance() lo fa avanzare."""

    def __init__(self):
        self.current = 0.0

    def __call__(self):
        return self.current

    def advance(self, delta):
        self.current += delta


class TestLruTtlCache(unittest.TestCase):
    def setUp(self):
        self.clock = DeterministicClock()

    def make_cache(self, capacity=3, ttl=10.0):
        return LruTtlCache(capacity, ttl, clock=self.clock)

    def test_lru_order_eviction(self):
        cache = self.make_cache(2)
        cache.put("a", 1)
        cache.put("b", 2)
        cache.put("c", 3)  # eviction di "a"
        self.assertIsNone(cache.get("a"))
        self.assertEqual(cache.get("b"), 2)
        self.assertEqual(cache.get("c"), 3)

    def test_get_updates_lru_order(self):
        cache = self.make_cache(2)
        cache.put("a", 1)
        cache.put("b", 2)
        cache.get("a")  # "a" diventa più recente di "b"
        cache.put("c", 3)  # eviction di "b"
        self.assertIsNone(cache.get("b"))
        self.assertEqual(cache.get("a"), 1)

    def test_update_existing_key(self):
        cache = self.make_cache(2)
        cache.put("k", 1)
        cache.put("k", 2)
        self.assertEqual(cache.get("k"), 2)
        self.assertEqual(cache.get("k"), 2)

    def test_ttl_expiration(self):
        cache = self.make_cache(3, ttl=10.0)
        cache.put("k", "v")
        self.clock.advance(10.0)
        self.assertIsNone(cache.get("k"))
        self.assertEqual(cache.stats()["expired"], 1)

    def test_entry_valid_before_ttl(self):
        cache = self.make_cache(3, ttl=10.0)
        cache.put("k", "v")
        self.clock.advance(9.9)
        self.assertEqual(cache.get("k"), "v")

    def test_expired_key_reput(self):
        cache = self.make_cache(3, ttl=10.0)
        cache.put("k", "v1")
        self.clock.advance(10.0)
        cache.put("k", "v2")
        self.assertEqual(cache.get("k"), "v2")

    def test_capacity_zero_is_inert(self):
        cache = self.make_cache(0, 10.0)
        cache.put("k", "v")
        self.assertIsNone(cache.get("k"))
        stats = cache.stats()
        self.assertEqual(stats["misses"], 1)
        self.assertEqual(stats["evictions"], 0)

    def test_negative_capacity_is_inert(self):
        cache = self.make_cache(-1, 10.0)
        cache.put("k", "v")
        self.assertIsNone(cache.get("k"))
        self.assertEqual(cache.stats()["misses"], 1)

    def test_zero_ttl_expires_immediately(self):
        cache = self.make_cache(3, ttl=0.0)
        cache.put("k", "v")
        self.assertIsNone(cache.get("k"))
        self.assertEqual(cache.stats()["expired"], 1)

    def test_delete_existing_and_missing(self):
        cache = self.make_cache(3)
        cache.put("k", "v")
        self.assertTrue(cache.delete("k"))
        self.assertFalse(cache.delete("k"))
        self.assertIsNone(cache.get("k"))

    def test_stats_hits_misses_evictions(self):
        cache = self.make_cache(2)
        cache.put("a", 1)
        cache.put("b", 2)
        cache.put("c", 3)  # eviction di "a"
        self.assertEqual(cache.get("b"), 2)   # hit
        self.assertIsNone(cache.get("a"))     # miss (evictata)
        self.assertEqual(cache.get("c"), 3)   # hit
        stats = cache.stats()
        self.assertEqual(stats["hits"], 2)
        self.assertEqual(stats["misses"], 1)
        self.assertEqual(stats["evictions"], 1)

    def test_get_on_expired_key_counts_expired(self):
        cache = self.make_cache(3, ttl=5.0)
        cache.put("k", "v")
        self.clock.advance(5.0)
        self.assertIsNone(cache.get("k"))
        stats = cache.stats()
        self.assertEqual(stats["expired"], 1)
        self.assertEqual(stats["misses"], 0)

    def test_concurrent_access(self):
        class ConstantClock:
            def __call__(self):
                return 0.0
        cache = LruTtlCache(5, 100.0, clock=ConstantClock())
        threads = []
        for i in range(4):
            def worker():
                for j in range(100):
                    cache.put(f"shared-{i % 2}", j)
                    cache.get(f"shared-{i % 2}")
            t = threading.Thread(target=worker)
            threads.append(t)
            t.start()
        for t in threads:
            t.join()
        stats = cache.stats()
        # total get calls = hits + misses + expired (nessuna entrata scade)
        self.assertEqual(stats["hits"] + stats["misses"] + stats["expired"], 4 * 100)


if __name__ == "__main__":
    unittest.main()
```
