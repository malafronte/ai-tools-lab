# 02 — Progetti multi-ticket, DAG persistente, coordinatori di fase e Git worktree

Questa guida risponde a due domande complementari: **come si imposta un progetto con più ticket e più agenti affinché proceda con la minima supervisione umana** (in qualsiasi harness), e **che cosa significano tecnicamente** *DAG con stato persistente cross-session*, *coordinatori di fase* e *Git worktree paralleli gestiti automaticamente*.

---

## Parte A — Come sviluppare un progetto multi-ticket con minima supervisione umana

Che si lavori in Codex, OpenCode o Antigravity, l'autonomia affidabile non nasce da un prompt «fai tutto tu», ma da cinque regole strutturali applicate dall'orchestratore:

### 1. Scomposizione in Task Unit disgiunte

- Ogni ticket dichiara **file di competenza esclusiva** (*file ownership*): due worker che girano in parallelo non devono mai modificare gli stessi file.
- Ogni ticket definisce **criteri di accettazione oggettivi e verificabili** (test unitari, build, lint, comandi di verifica concreti), non descrizioni vaghe.
- Le dipendenze tra ticket sono dichiarate esplicitamente (`dependsOn`) prima di iniziare.

### 2. Separazione netta dei ruoli

| Ruolo | Responsabilità | Permessi tipici |
| --- | --- | --- |
| **Root / Orchestratore** | Valida il piano, avvia le ondate, integra i merge e aggiorna lo stato globale (**unico writer** del registro) | Lettura, orchestrazione, merge controllati |
| **Worker foglia** | Esegue un singolo ticket senza delegare ulteriormente; restituisce diff sintetico, test e poche evidenze | Scrittura confinata al ticket / worktree |
| **Revisore / Tester indipendente** | Controlla una versione congelata dei file in **contesto pulito** (senza bias della scrittura) | Sola lettura (`read-only`, `edit` negato) |

### 3. Difesa della context window (anti-*context-rot*)

Un orchestratore che accumula nei propri messaggi interi log di build e interi file di sorgente perde precisione dopo pochi ticket. Per evitarlo:

- Passa a ogni worker solo il **brief mirato** del ticket, i file rilevanti e i criteri di accettazione.
- Imponi **report compatti** al ritorno (es. tetto in token e massimo 5 evidenze per rapporto).
- Se un rapporto supera il limite, non lanciare un altro LLM per riassumerlo: conserva errori/rischi e chiedi solo il riferimento mancante.

### 4. Anti-polling obbligatorio

- Dopo aver avviato `N` worker paralleli, **non interrogare lo stato in ciclo stretto**.
- Attendi la notifica reattiva del completamento oppure usa una singola attesa per ondata.
- Aggrega le registrazioni e le verifiche di più ticket completati nella stessa ondata in **un solo turno** e in un'unica operazione batch atomica.

#### Perché nasce il polling: modelli push/reattivo vs `wait_agent` in Codex

1. **Modello push/reattivo (OpenCode e Antigravity)**:
   - Il parent lancia i subagenti e **termina il proprio turno**, senza chiamare alcun tool di attesa attivo.
   - È l'harness a risvegliare automaticamente il parent quando un subagente completa o invia un messaggio: finché i worker lavorano, il parent consuma **zero turni e zero token**.

2. **Modello ibrido di OpenAI Codex (`wait_agent` + mailbox `v2`) e perché può degenerare in polling**:
   - In Codex l'attesa passa tramite il tool esplicito `wait_agent` con un timeout configurato.
   - Con `multi_agent_v2`, `wait_agent` si sottoscrive alla **mailbox del parent** (dove arrivano completamenti, messaggi inter-agente e notifiche `<subagent_notification>`): se un worker finisce dopo 20 secondi, `wait_agent` ritorna **subito** dopo 20 secondi, senza attendere la scadenza del timeout.
   - **Il punto critico (polling involontario)**: se invece un worker impiega 8 minuti (per esempio per una build o una suite di test) ma il timeout di `wait_agent` è breve (es. 30–120 secondi), alla scadenza `wait_agent` ritorna comunque *senza novità*. Il parent si risveglia, rilegge l'intera conversazione, vede che il worker è ancora in corso e richiama di nuovo `wait_agent`. Ripetuto più volte, questo meccanismo genera **turni a vuoto (`waitTurns`)** che bruciano token di input e accelerano il *context rot*.

3. **Come evitarlo nella pratica**:
   - **Timeout lunghi in `~/.codex/config.toml`** sotto `[features.multi_agent_v2]` (ad esempio `min_wait_timeout_ms` a 10 minuti e `default_wait_timeout_ms` a 25 minuti): non rallenta i task veloci (la mailbox risveglia comunque subito il parent), ma elimina i risvegli a vuoto sui task lunghi. Lo snippet completo è in [`01-harness-nativi-confronto.md`](./01-harness-nativi-confronto.md).
   - **Attesa per ondata**: avvia insieme tutti i worker indipendenti dell'ondata, attendi il completamento del lotto senza turni di «controllo progressi» e registra gli esiti in un solo batch (come imposto da `cxo`, che traccia esplicitamente i `waitTurns`).

### 5. Escalation strutturata e guard-rail di autonomia

- Prevedi un protocollo chiaro di richiesta aiuto (es. `H1`/`H2` in `cxo`) quando un worker incontra un blocco o un dubbio non risolvibile localmente.
- Imposta **limiti espliciti** a round, tentativi, budget di token e numero di worker.
- In caso di conflitto di merge, fallimento ripetuto o ambiguità sui requisiti, **fermati in modo non distruttivo** preservando branch e worktree.
- Nessuna operazione remota automatica: `git push` e pubblicazioni restano sempre subordinate a un comando esplicito dell'utente.

---

## Parte B — Che cos'è un DAG con stato persistente cross-session

Un **DAG** (*Directed Acyclic Graph*, grafo orientato aciclico) modella le dipendenze tra i ticket di un piano:

- **Nodi**: i singoli ticket (es. `T-01`, `T-02`, `T-03`).
- **Archi orientati (*Directed*)**: le dipendenze `dependsOn` (es. `T-01 → T-02` significa che `T-02` può partire solo quando `T-01` è completato e verificato).
- **Aciclico (*Acyclic*)**: non possono esistere dipendenze circolari (es. `T-01` aspetta `T-02` e `T-02` aspetta `T-01`), garantendo l'assenza di deadlock.

```mermaid
flowchart LR
    T1["T-01: Schema DB"] --> T2["T-02: API Backend"]
    T1 --> T3["T-03: Modelli UI"]
    T2 --> T4["T-04: Integrazione E2E"]
    T3 --> T4
    T4 --> T5["T-05: Review finale"]
```

Nell'esempio sopra:

- **Ondata 1**: `T-01` (sequenziale, prerequisito).
- **Ondata 2**: `T-02` e `T-03` **in parallelo** (dipendono solo da `T-01` e toccano file disgiunti).
- **Ondata 3**: `T-04` (attende entrambi i rami).
- **Ondata 4**: `T-05` (review finale).

### Perché serve lo «stato persistente cross-session»

La memoria di una chat non è un database affidabile: la sessione può esaurire la context window, interrompersi per un errore di rete, chiudersi a fine giornata o essere ripresa il giorno dopo.

Con uno **stato persistente su disco fuori dalla chat** (ad esempio file JSON in `.orchestrator/plans/<planId>.json` o database SQLite locale):

1. Ogni ticket ha uno stato durevole (`pending`, `ready`, `running`, `done`, `blocked`, `failed`).
2. Se chiudi la chat a metà dell'ondata 2, in una nuova sessione l'orchestratore legge il file di stato e riprende esattamente da lì senza rifare `T-01`.
3. Il ciclo tipico di governo del DAG si riduce a tre operazioni deterministiche:
   - **`validate`**: controlla che non ci siano cicli e che i ticket nello stesso gruppo parallelo non abbiano file sovrapposti.
   - **`next`**: calcola la prossima ondata di ticket i cui prerequisiti risultano tutti soddisfatti.
   - **`advance`**: valida il rapporto di chiusura dell'ondata, aggiorna in modo atomico lo stato persistito e sblocca l'ondata successiva.

---

## Parte C — Che cosa sono i Coordinatori di fase

Quando un piano conta molti ticket suddivisi in macro-fasi, far gestire ogni dettaglio direttamente alla chat principale (**Root**) porta rapidamente a saturare il contesto.

Il pattern **Coordinatori di fase** introduce un livello intermedio a tre piani (in `cxo` chiamato **Opzione 2**):

```mermaid
flowchart TD
    R["Root (unico writer del registro globale)"]
    C1["Coordinatore di fase 1 (contesto pulito)"]
    C2["Coordinatore di fase 2 (contesto pulito)"]
    WA["Worker A (ticket T-02, worktree A)"]
    WB["Worker B (ticket T-03, worktree B)"]
    WC["Worker C (ticket T-04, worktree C)"]

    R -->|"brief fase + budget"| C1
    R -->|"brief fase + budget"| C2
    C1 --> WA
    C1 --> WB
    C2 --> WC
    C1 -->|"phase-report.json compatto"| R
    C2 -->|"phase-report.json compatto"| R
```

Proprietà chiave:

- **Isolamento del contesto**: ogni coordinatore parte pulito (es. `fork_turns="none"` in Codex, nuova child session in OpenCode, `agent(...)` dedicato in un workflow Antigravity).
- **Profondità limitata**: `Root → Coordinatore → Worker foglia`. I worker foglia non delegano mai ulteriormente.
- **Unico writer del registro**: il coordinatore *non* modifica lo stato globale del piano; raccoglie i risultati dei worker, gestisce le richieste di aiuto locali e restituisce al Root un unico **`phase-report.json`** compatto.
- **Degrado controllato (`flat-fallback`)**: se l'harness o il modello non supporta la delega annidata (ad esempio assenza di `multi_agent_v2` in Codex), l'orchestratore scende automaticamente a profondità 1 (`Root → Worker`) mantenendo validi DAG, anti-polling e batch atomici.

---

## Parte D — Git worktree paralleli gestiti automaticamente

Far lavorare due agenti in parallelo **sulla stessa cartella** causa sovrascritture, file temporanei conflittuali e test falsati. Il solo *file-locking cooperativo* aiuta, ma dipende dalla disciplina del modello.

I **Git worktree** risolvono il problema alla radice a livello di filesystem: lo stesso repository locale espone più directory di lavoro indipendenti, ciascuna sul proprio branch dedicato, condividendo la stessa storia Git.

### Ciclo di vita gestito automaticamente

1. **`preflight`**: verifica che `git` sia disponibile, che la cartella sia un repository valido con almeno un commit e che non ci siano collisioni.
2. **`create`**: crea una cartella isolata (es. `.orchestrator/worktrees/<id>`) su un branch dedicato al ticket, partendo dal commit base (`HEAD` o `--base`).
3. **Esecuzione isolata**: il worker legge, modifica e lancia i test esclusivamente nel proprio worktree.
4. **`inspect`**: produce un riepilogo sintetico del diff e verifica che il worktree sia in stato coerente.
5. **`merge-check`** *(dry-run)*: controlla in sola lettura se il merge nel branch di destinazione produrrebbe conflitti, senza alterare nulla.
6. **`merge`**: esegue il merge **solo in assenza di conflitti** e **sotto un lock esclusivo** (un solo integratore alla volta).
7. **`cleanup` / `recover`**: rimuove il worktree e i metadati a merge avvenuto (preservando il branch) oppure recupera worktree orfani dopo un arresto anomalo.

### Invarianti di sicurezza essenziali

- **Protezione del working tree sporco dell'utente**: la creazione del worktree parte dal commit base senza toccare, accodare, stasare o sovrascrivere eventuali modifiche non committate presenti nella cartella principale.
- **`merge_conflict` non distruttivo**: se emerge un conflitto, branch e worktree restano intatti, lo stato diventa `merge_conflict`, la rimozione silenziosa viene bloccata e il conflitto viene riportato al Root come blocco esplicito da risolvere.
- **Zero operazioni remote**: il ciclo di worktree non esegue `push`, `fetch`, `pull` o `clone`.
- **Fallback non Git (`logical-file-locks`)**: se la directory non è un repository Git, il coordinamento passa alla serializzazione logica sui file dichiarati condivisi, segnalando esplicitamente il fallback.

---

## Approfondimenti nel repository

- [`../codex/codex-orchestrator/docs/orchestrazione-avanzata.md`](../codex/codex-orchestrator/docs/orchestrazione-avanzata.md)
- [`../codex/codex-orchestrator/docs/worktree-paralleli.md`](../codex/codex-orchestrator/docs/worktree-paralleli.md)
