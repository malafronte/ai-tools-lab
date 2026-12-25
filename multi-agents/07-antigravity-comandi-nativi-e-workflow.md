# 07 — Google Antigravity (`agy`): comandi nativi, routine di workflow ed esempi didattici

Questa guida approfondisce gli **strumenti nativi** di Google Antigravity (`agy` CLI, App e IDE extensions) basandosi sulla documentazione ufficiale (`antigravity.google/docs`): **slash commands**, **primitive Python di `run_workflow`** e **ricette concrete** per eseguire task singoli, dossier strutturati e grafi espliciti di *Graph Engineering*.

> **Modelli nativi e modalità *Orchestrator***: in Antigravity puoi scegliere il livello del modello (tra i principali modelli Gemini della piattaforma: *Hydrogen* disponibile su tutti i piani, *Carbon* e *Neon* sui piani idonei a pagamento) oppure attivare la modalità **Orchestrator**, che abbina nativamente un *planning model* più capace a un *execution model* più rapido ed economico all'interno della stessa conversazione.

---

## 1. Mappa completa dei comandi nativi (`slash commands`)

### Pianificazione e scoperta dei requisiti

| Comando | Cosa fa | Quando usarlo |
| --- | --- | --- |
| **`/plan`** | Esplora la codebase e redige un piano di implementazione strutturato e revisionabile **prima** di modificare qualsiasi file | Feature nuove, refactoring su più file o quando vuoi approvare la strategia prima della scrittura |
| **`/grill-me`** | Avvia un'intervista socratica (una domanda alla volta, con risposta raccomandata) per far emergere casi limite, vincoli nascosti e trade-off | Richieste ancora ambigue o scelte architetturali aperte. Combinabile direttamente: **`/plan /grill-me <task>`** |

### Esecuzione autonoma e multi-agente

| Comando | Cosa fa | Requisiti / Note |
| --- | --- | --- |
| **`/goal`** | Sposta l'agente in un ciclo di esecuzione autonomo continuo fino al raggiungimento **verificato** dell'obiettivo, senza fermarsi per conferme intermedie | Ideale per task lunghi (es. dossier completi o refactoring estesi) con criteri oggettivi di verifica |
| **`/swarm`** | Crea un team parallelo di worker nominati coordinati su una **message board condivisa** (con `workspace: "share"` o `"branch"` e ruolo verificatore) | Task divisibili in parti indipendenti su file/moduli diversi |
| **`/teamwork`** | Attiva una pipeline collaborativa multi-agente orientata a campagne lunghe, migrazioni e sottosistemi estesi | **Richiede un piano a pagamento** (es. Google AI Pro / Ultra o piano Workspace/Cloud idoneo) |
| **`/boost`** | Attiva un flusso di ragionamento profondo multi-prospettiva con subagenti specializzati (es. investigazione e verifica avanzata) | **Richiede un piano a pagamento**; pensato per bug di concorrenza, race condition o problemi algoritmici complessi |
| **`/run-workflow`** | Esegue uno script Python asincrono di orchestrazione dinamica tramite il tool `run_workflow` | Quando il flusso (loop, `parallel`, `pipeline`, budget, schema JSON) deve essere **codice esplicito** |

### Automazione, contesto, verifica e quote

| Comando | Cosa fa | Note pratiche |
| --- | --- | --- |
| **`/schedule`** | Imposta un timer *one-shot* o un job cron ricorrente in background che risveglia l'agente con un prompt | Utile per monitoraggio periodico o promemoria di check-in su task lunghi |
| **`/compact`** | Riassume la cronologia della conversazione in un checkpoint, liberando context window | Fondamentale nelle sessioni molto lunghe per ridurre latenza, *context rot* e consumo token |
| **`/learn`** | Trasforma correzioni, preferenze e soluzioni emerse nella sessione in **rule** o **skill** persistenti | Evita di ripetere lo stesso errore in conversazioni future |
| **`/browser`** | Delega navigazione web, test UI e debugging live in browser a un subagente dedicato | Ottimo dopo la build di un'app web per controllare layout e flussi reali |
| **`/usage`** *(alias `/quota`)* | Mostra il riepilogo live delle quote (finestre mobili 5 ore e settimanali) e dei limiti per gruppo di modelli | Usalo prima e dopo esecuzioni pesanti come `/swarm` o `/teamwork` |
| **`/credits`** | Mostra saldo e gestione dei **Google One AI Credits** | **Solo account Google personali**; per account Google Workspace i crediti prepagati e i limiti di spesa sono gestiti dall'admin nella **Gemini Admin Console** (`gemini.admin.google.com`) |

---

## 2. Confronto diretto: `/goal` vs `/boost` vs `/swarm` vs `/teamwork` vs `/run-workflow`

Questi cinque comandi non sono sinonimi: cambiano **quanti agenti lavorano in parallelo**, **come si coordinano**, **su quale scala temporale** operano e **che tipo di problema** risolvono meglio.

| Comando | Quanti agenti in parallelo? | Struttura di coordinamento | Orizzonte tipico | Piano |
| --- | --- | --- | --- | --- |
| **`/goal`** | **1 agente principale** in loop continuo *(può delegare subagenti se serve, ma non impone un team parallelo fisso)* | Loop autonomo orientato a un criterio verificabile fino al completamento | Minuti – ore | Tutti i piani *(soggetto a quote)* |
| **`/boost`** | **Multi-agente in profondità (non parallelismo in larghezza)** sullo stesso problema complesso | **Pipeline iterativa/avversariale**: l'orchestratore instrada a subagenti specializzati (*DeepCoder* o *DeepInvestigator*) e alterna implementazione/analisi → sfida critica → fix → controprova | Secondi – ore | **A pagamento** |
| **`/swarm`** | **1 coordinator + `N` worker paralleli nominati + 1 `@verifier` indipendente** | **Message board condivisa**: i worker in stato `waiting` non consumano risorse finché `@menzionati`; supporto a `workspace: "share" | "branch"` | Minuti – ore | Tutti i piani *(consuma più quota)* |
| **`/teamwork`** | **Team strutturato multi-ruolo** *(più worker paralleli + coordinamento + auditor)* | *Scoping interview* iniziale → *Project Orchestrator* + *Sentinel* + worker paralleli con *exclusive file ownership* + review gate in directory isolate | Ore – giorni | **A pagamento** |
| **`/run-workflow`** | **Esattamente quanti decidi nel codice Python** (`1` in `pipeline`, `N` simultanei in `parallel`, limitati da `max_agents`) | **Orchestrazione come codice**: script Python async con output vincolato a `schema` JSON e tetti `with_budget` | Minuti – ore | Tutti i piani *(soggetto a quote)* |

### Use case specifici per ciascun comando

#### `/goal` — autonomia continua verso un obiettivo verificabile
- Chiudere un dossier Markdown completo (`T-01..T-05`) senza conferme intermedie.
- Portare a verde una suite di test (`dotnet test`) attraverso più iterazioni automatiche di diagnosi e fix.
- Implementare una feature ben specificata e chiuderla con una verifica live tramite `/browser`.
- Eseguire un lavoro autonomo lungo su un obiettivo già chiarito.
- *Quando NON usarlo:* se i requisiti sono ancora ambigui — prima fai **`/plan /grill-me`**.

#### `/boost` — profondità avversariale multi-agente sullo stesso problema *(piano a pagamento)*
`/boost` **è multi-agente**, ma non divide il lavoro in larghezza su molti file indipendenti: impiega un orchestratore che indirizza il compito a subagenti specializzati (tipicamente *DeepCoder* per implementazioni complesse o *DeepInvestigator* per root-cause analysis e debugging) in una **pipeline iterativa e avversariale** (implementazione/analisi → sfida critica → fix → controprova). Usalo quando vuoi **più rigore sullo stesso nodo**, non più parallelismo su nodi diversi.

- Diagnosticare e risolvere una *race condition* o un deadlock in `TaskStore.cs`.
- Indagare test intermittenti (*flaky test*) difficili da riprodurre.
- Ottimizzare un algoritmo complesso o delicato ad alto rischio di regressione.
- Eseguire un refactoring critico su un modulo centrale dove serve controprova avversariale.
- *Quando NON usarlo:* per modifiche meccaniche e ripetitive distribuite su 20 file disgiunti — lì convengono **`/swarm`** o **`/run-workflow`** (`parallel`).

#### `/swarm` — parallelismo largo su file o moduli indipendenti
- Aggiungere validazione, logging o endpoint su più file/servizi indipendenti nello stesso momento.
- Sviluppare in parallelo backend Minimal API (`@api`) e frontend (`@ui`) con un verificatore indipendente (`@verifier`).
- Scrivere suite di test parallele su più componenti disgiunti.
- Condurre un'analisi esplorativa parallela su più aree/tracce della codebase.
- *Quando NON usarlo:* quando tutti devono modificare lo **stesso file** (si genererebbero conflitti continui e attese inutili).

#### `/teamwork` — campagne lunghe multi-milestone e multi-ruolo *(piano a pagamento)*
- Migrazioni architetturali o di framework su tutto il repository.
- Grandi refactor articolati in più milestone con gate di revisione formali.
- Costruzione di sottosistemi completi multi-modulo con *exclusive file ownership* e audit dedicati.
- Campagne lunghe di ricerca e ingegneria distribuite su molte ore o giorni.
- *Quando NON usarlo:* per piccoli task da 10–20 minuti — l'overhead iniziale di scoping e coordinamento sarebbe sproporzionato.

#### `/run-workflow` — orchestrazione programmatica deterministica e ripetibile
- Eseguire un audit parallelo ripetibile su ogni file `.cs` del repository (`parallel`) con output JSON validato.
- Applicare una migrazione ordinata file per file senza conflitti (`pipeline`).
- Costruire grafi ibridi (*discovery → fan-out parallelo → fan-in → review loop*) con limiti rigidi (`max_tokens`, `max_agents`, `max_seconds`).
- Realizzare flussi didattici o aziendali che devono comportarsi allo stesso modo a ogni esecuzione.
- *Quando NON usarlo:* per un compito *una tantum* in cui scrivere e testare lo script Python richiede più tempo del compito stesso.

---

## 3. Routine e primitive ufficiali di `run_workflow` (Python)

Quando usi **`/run-workflow`** (o il tool `run_workflow`), Antigravity esegue uno script Python 3 asincrono in un processo dedicato con le seguenti primitive pre-iniettate:

| Primitiva | Funzione | Dettaglio chiave |
| --- | --- | --- |
| **`phase(name)`** | Raggruppa log e agenti sotto una fase nominata nella UI | Rende leggibile lo stato avanzamento del grafo |
| **`agent(prompt, schema, role, type_name, workspace, model)`** | Definisce un nodo agente con output vincolato a **`schema` JSON** (restituito via tool `finish`) | `await agent(...)` è **usa-e-getta**; `a = agent(...); await a(...)` **mantiene il contesto** tra turni (es. revisore persistente) |
| **`parallel(items, fn)`** | Esegue `fn(item)` in **parallelo** preservando l'ordine dei risultati | Se **un** ramo fallisce, l'intera chiamata fallisce e gli altri rami vengono cancellati |
| **`pipeline(items, fn)`** | Esegue `fn(item)` **in sequenza**, un elemento alla volta | Ideale quando ogni passo dipende dallo stato lasciato dal passo precedente |
| **`with_budget(fn, max_tokens, max_agents, max_seconds)`** | Impone tetti globali a token, agenti distinti e durata wall-clock | Solleva `BudgetExceeded` al superamento |
| **`tokens_used(scope)`** | Restituisce `input_tokens`, `output_tokens`, `cache_read_tokens`, `total_tokens` | Utile per telemetria e report finali |
| **`trajectory(last, types, tools, ...)`** | Legge i passi precedenti all'avvio del workflow | Permette di estrarre errori già avvenuti senza rilanciare comandi |
| **`call_tool(name, **args)`** | Invoca direttamente un tool dell'harness dallo script | Solleva `ToolError` in caso di fallimento o permesso negato (`.denied`) |
| **`log(*args)`** | Stampa una riga nei log della UI del workflow | Non confonde il risultato finale del workflow |

### 4 regole tecniche fondamentali da ricordare

1. **Workspace effimeri**: in `run_workflow`, sia `workspace="share"` sia `workspace="branch"` vengono **eliminati** quando l'agente termina. Prima dell'uscita, il worker deve restituire i file o le patch via `finish` (oppure committare/integrare).
2. **`max_agents` e riuso dell'handle**: riutilizzare un handle (`reviewer = agent(...); await reviewer(...)`) conta come **1 solo agente distinto**, mentre ogni `await agent(...)` anonimo viene conteggiato separatamente.
3. **`total_tokens` include `cache_read_tokens`**: nei loop multi-turno con tool, i token letti dalla cache del prefisso dominano spesso il totale. Dimensiona `max_tokens` sul valore `total_tokens` osservato, non solo su input+output freschi.
4. **Controllo budget a fine turno**: `max_tokens` viene verificato al completamento di un turno riuscito (non a metà turno); abbina sempre anche `max_agents` e `max_seconds`.

---

## 4. Come combinare i comandi sui 3 scenari operativi (esempi pronti)

### Scenario A — Task descritto con singolo prompt

Non serve un dossier né uno script Python. Scegli il comando in base al rischio e all'ambiguità:

- **Requisiti ancora vaghi (prima di scrivere codice):**
  ```text
  /plan /grill-me Aggiungi autenticazione JWT e refresh token a TaskBoard.Api (.NET 11)
  ```
- **Bug ostico di concorrenza / race condition (piano a pagamento):**
  ```text
  /boost Verifica perché TaskStore.cs corrompe data/tasks.json quando arrivano due POST simultanei
  ```
- **Esecuzione continua fino a verifica UI dal vivo:**
  ```text
  /goal Aggiungi la modalità scura a src/TaskBoard.Api/wwwroot/, verifica dotnet test verde e controlla la UI con /browser
  ```
- **Persistenza di una correzione appresa:**
  ```text
  /learn Usa sempre textContent al posto di innerHTML nei file JS di wwwroot/ e aggiungi TargetFramework net11.0 nei nuovi .csproj
  ```

---

### Scenario B — Piano di lavoro strutturato a dossier

Quando hai un dossier Markdown come [`examples/agy-web-dossier/`](./examples/agy-web-dossier/README.md) (`README.md`, `PROMPT-AVVIO.md`, `01-SPEC.md`, `02-TICKET.md`, `03-COLLAUDO.md`, `AVANZAMENTO.md`):

- **Modalità continua (minima supervisione):**
  ```text
  /goal Leggi README.md e PROMPT-AVVIO.md ed esegui tutti i ticket T-01..T-05 aggiornando AVANZAMENTO.md fino a dotnet test verde e REVIEW-REPORT.md completato.
  ```
- **Modalità parallela esplicita (`/swarm`):**
  ```text
  /swarm Segui 01-SPEC.md e 02-TICKET.md. Avvia @store su T-01; al termine lancia in parallelo @api (T-02) e @ui (T-03) in workspace isolati, poi @integrator (T-04) e @reviewer read-only (T-05). Aggiorna AVANZAMENTO.md a fine fase.
  ```
- **Campagne lunghe multi-modulo (piano a pagamento):** sostituisci `/swarm` con **`/teamwork`** quando servono più cicli collaborativi di implementazione e review incrociata.
- **Sessioni lunghe**: lancia **`/compact`** tra una macro-fase e l'altra per mantenere snello il contesto.

---

### Scenario C — Graph Engineering esplicito con `run_workflow`

Ecco un esempio didattico compatto che mostra **insieme** `phase`, `parallel`, `pipeline`, `agent` persistente, `with_budget` e `tokens_used` su un progetto `.NET 11` *(per la demo completa di TaskBoard Mini vedi [`examples/agy-web-graph/workflow.py`](./examples/agy-web-graph/workflow.py))*:

```python
# audit_and_fix_workflow.py — Esempio didattico per run_workflow
STRING_LIST = {"type": "array", "items": {"type": "string"}}
AUDIT_SCHEMA = {
    "type": "object",
    "required": ["file", "issues"],
    "properties": {
        "file": {"type": "string"},
        "issues": STRING_LIST,
    },
}


async def run_audit(scope):
    # 1. Discovery dei file C#
    phase("1 - Discovery")
    files = await agent(
        role="File Scout",
        model="flash_lite",
        schema=STRING_LIST,
        prompt="Elenca solo i percorsi relativi dei file .cs dentro src/TaskBoard.Api/.",
    )
    log(f"File trovati: {files}")

    # 2. Fan-out parallelo: audit indipendente di ogni file
    phase("2 - Audit parallelo")
    audits = await parallel(
        files,
        lambda f: agent(
            role=f"Audit {f}",
            model="flash",
            schema=AUDIT_SCHEMA,
            prompt=f"Analizza {f} (sola lettura) cercando problemi di validazione o thread-safety. Se è pulito, issues=[].",
        ),
    )
    to_fix = [a for a in audits if a["issues"]]
    log(f"File con rilievi: {len(to_fix)}")

    # 3. Pipeline sequenziale: applica un fix alla volta per evitare conflitti
    if to_fix:
        phase("3 - Fix in pipeline")
        fixer = agent(
            role="Fixer (.NET 11)",
            model="flash",
            prompt="Applica correzioni minime e mirate senza cambiare le firme pubbliche.",
        )
        await pipeline(
            to_fix,
            lambda item: fixer(
                f"Correggi {item['file']} risolvendo: {item['issues']}. Restituisci un riepilogo breve.",
                {"type": "string"},
            ),
        )
        del fixer

    # 4. Verifica deterministica finale
    phase("4 - Verifica finale")
    test_summary = await agent(
        role="Test Verifier",
        model="flash_lite",
        schema={"type": "string"},
        prompt="Esegui `dotnet test` e riporta solo il conteggio passati/falliti.",
    )
    usage = tokens_used(scope)
    log(f"Test: {test_summary} | Token totali: {usage['total_tokens']}")
    return {"test_summary": test_summary, "tokens": usage}


result = await with_budget(run_audit, max_tokens=150_000, max_agents=10, max_seconds=600)
print(result)
```

---

## 5. Matrice di scelta rapida

| Tipo di compito | Scelta consigliata in Antigravity |
| --- | --- |
| Modifica piccola e chiara (1–2 file) | Prompt diretto (modalità standard o *Orchestrator*) |
| Idea ancora poco definita | **`/plan /grill-me`** |
| Bug difficile / concorrenza / algoritmo complesso | **`/boost`** *(piano a pagamento)* |
| Progetto *one-shot* da 5–20 ticket in dossier | Dossier Markdown + **`/goal`** oppure **`/swarm`** |
| Campagna lunga multi-modulo con review collaborativa | **`/teamwork`** *(piano a pagamento)* |
| Pipeline ripetibile con schema JSON, `parallel`/`pipeline` e budget | **`/run-workflow`** (Python) |
| Verifica UI reale dopo una modifica web | **`/browser`** |
| Controllo quote prima/dopo un run pesante | **`/usage`** (e **`/credits`** su account personali) |
