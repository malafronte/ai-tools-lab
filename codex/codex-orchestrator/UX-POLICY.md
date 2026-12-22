# Policy UX v1 e archivio controlli

## Contratto

`plugins/codex-orchestrator/ux/policy.mjs` implementa il valutatore puro
`evaluatePolicy(input) -> { allowed, reason }`.

`reason` è `null`, `POLICY_DENIED` oppure `IDENTITY_REQUIRED`. I campi
sconosciuti e le versioni future vengono rifiutati con `POLICY_UNKNOWN_FIELD` e
`POLICY_UNSUPPORTED_SCHEMA`. `explainPolicy` espone anche un dettaglio stabile
per diagnostica e audit, senza modificare il contratto pubblico.

Campi principali dell’input:

- `model`, `role` (`worker`, `reviewer`, `supervisor`), `risk` (`0`, `1`, `2`),
  `projectKey` pseudonimo.
- Vincoli configurati: `mode`, `providerMode`, `openaiOnly`, `allowedModels`,
  `maxExternalRisk`, `sensitive`, `blocked` o `blockedReason`, `restrictions`,
  `preset`.
- Stato sicurezza: `trust.legacyProviders`, `trust.decisions`,
  `trust.revocations`, `supervisorConsent`, `identity`, `requireIdentity`.
- `now` UTC per rendere deterministici scadenze e revoche.

Le decisioni hanno forma `{ id, effect, kind, model, provider, role, risk,
projectKey, contextApproved, createdAt, expiresAt, revokedAt, source }` e
ammettono solo valori enumerati o identificativi validati.

Ordine di valutazione:

1. Un diniego pertinente prevale su fiducia legacy, consenso esatto, preset e
   override locale. Anche una decisione `allow` con `revokedAt` produce un
   diniego.
2. `IDENTITY_REQUIRED` interviene quando `requireIdentity` è attivo, la
   condivisione è esterna e manca una prova coerente. Se esiste già un diniego
   pertinente, vince `POLICY_DENIED`.
3. Per i ruoli `worker` e `reviewer` i vincoli sono intersecati: modalità,
   `allowedModels`, `maxExternalRisk` e, per rischio `2` o `sensitive`, fiducia
   sensibile.
4. Per `supervisor` esterno servono modalità esplicita `hybrid` o
   `external-only`, consenso `supervisor-context` legato a progetto e ID esatto
   e `contextApproved: true`. Un permesso `model-role` del worker non autorizza
   la supervisione.
5. `external-only` esclude i modelli OpenAI nativi, anche dai recuperi.

## Fiducia legacy, modelli e ruoli

`legacyProviders` conserva la compatibilità storica per provider e vale solo
per la fiducia sensibile. Copre tutti i modelli di quel provider, ma non una
rotta esterna `openai/...`, che non è OpenAI nativo. `describeLegacyTrust`
mostra esattamente modelli coperti e scoperti.

Una decisione `sensitive-data` esatta richiede un ruolo esplicito. Un permesso
per `deepseek/deepseek-v4.1-flash` come `worker` non autorizza un secondo
modello dello stesso provider, né `reviewer`, né `supervisor`. I dinieghi
esatti per ID e ruolo prevalgono sulle regole legacy.

## Archivio controlli

`plugins/codex-orchestrator/ux/policy-store.mjs` salva lo stato sotto
`CODEX_HOME/orchestrator/ux-policy/v1/`, verificando che `CODEX_HOME` sia fuori
dalla radice del progetto e rifiutando collegamenti. I file di progetto usano
solo la chiave pseudonima `projectKey`.

Formato:

- `global.json` per restrizioni e fiducia globali.
- `projects/<projectKey>.json` per decisioni legate al progetto.
- `revocations.jsonl` append-only per revoche globali o di progetto.

Lo schema è `schemaVersion: 1`, `kind: "cxo-ux-policy-state"`, con `revision`
ottimistica. Le scritture usano lock esclusivo, file temporaneo, `rename`
atomico e rilettura di verifica. In caso di lock occupato l’errore è
`POLICY_BUSY`; in caso di revisione cambiata è `POLICY_CONFLICT`.

Le revoche sono autoritative anche se una configurazione o un backup dello
stato policy vengono ripristinati: la revoca impedisce gli accessi successivi.
Non revoca dati già trasferiti. Una decisione `sensitive-data` in un file di
progetto deve avere lo stesso `projectKey`. Il progetto non può scrivere il
proprio archivio tramite configurazione importata.

`exportPortablePolicy` produce un preset privo di consensi, fiducia, revoche,
identificativi di progetto, istanti e autori.

## Migrazione legacy

`migrateLegacyTrust` legge una sola volta
`orchestrator/sensitive-trust/global.json` e il file di progetto storico, se
presenti, e li converte in `legacyProviders`. Non crea consensi al supervisore
o permessi worker. La migrazione è idempotente: se lo stato v1 esiste già non
viene sovrascritto. Un `providers: null` conserva il significato di reset o
ereditarietà.

## Integrazione motore

`engine.mjs` esporta `enginePolicyInput(c, richiesta)` e usa la stessa
valutazione in `trustedForSensitive`, `routeRowsAt`, `policyBlock` e
`resolveConfig`. Il contesto policy opzionale si passa attraverso il consenso:

```js
resolveConfig(global, project, approval, {
  projectKey,
  policy: {
    legacyProviders,
    decisions,
    revocations,
  },
  now,
  identity,
  requireIdentity,
})
```

Senza `policy` il comportamento storico resta invariato. Con `policy`, i campi
`policyDecisions` e `policyRevocations` entrano nella configurazione risolta e
quindi nell’impronta usata per congelare i run. Una revoca successiva invalida
il run prima di nuovi accessi.

## Adattatori

### Smart

`ux/policy-smart.mjs` esporta `applyPolicyToSmartHost(c, host)` e
`smartPolicyPermissions`. I permessi forniti dall’host vengono solo
intersecati: `externalSend`, `supervisorApproved` e `sensitiveTrusted` non
possono diventare veri per effetto della policy.

Se l’host osserva un supervisore diverso da quello configurato, la valutazione
usa la rotta osservata. Un supervisore esterno osservato senza consenso esatto
resta bloccato da `supervisor_not_allowed`.

### Review

`ux/policy-review.mjs` esporta `reviewPolicyAllows`,
`reviewRoutePolicyAllows` e `reviewRouteModel`. `review/bridge.mjs` filtra le
rotte della campagna con la stessa policy prima di costruire `policy.routes`.

### CLI centrale (UX-12)

`ux/policy-cli.mjs` mette a disposizione:

- `readPolicyAdapter(ctx, { migrate, now })` restituisce `config`, da inoltrare
  come consenso a `resolveConfig`, `trust` nella forma storica e `summary`.
- `trustPolicyCommand(args, ctx)` gestisce `status`, `migrate`,
  `global|project set ...` e `global|project reset`.
- `addPolicyDecisionAdapter(ctx, scope, decision, options)` registra una
  decisione esatta.
- `revokePolicyAdapter(ctx, scope, target, options)` aggiunge una revoca
  idempotente.

`ctx` contiene `{ codexHome, projectKey, projectRoot, now? }`. L’adattatore è
collegato a `P/cli.mjs`.

## Verifica

`ux-policy.test.mjs` copre contratto e oracolo, A05, A06, A07, A08 e A12 con
test Node unitari sintetici eseguiti. Include store temporaneo, lock, revoca
dopo rollback, migrazione legacy, schema futuro, campi ostili, integrazione
motore, Smart, review e adattatore CLI.

Limiti noti: l’archivio non registra dati già condivisi prima di una revoca. I
test sintetici eseguiti non costituiscono certificazione di host reali o
chiamate a provider.

---

# Protocollo assistenza UX v1

## Eventi e ciclo

`ux/assistance.mjs` definisce lo schema chiuso `schemaVersion: 1` per
`help_requested`, `reply_recorded`, `delivery_attempted`, `delivery_result`,
`application_recorded`, `run_control` e `run_outcome`.

Ogni evento contiene identificativi pseudonimi (`projectKey`, `runId`,
`helpId`, `phase`, `eventId`), istante UTC e soli campi enumerati: ruolo,
modello/provider/effort osservati, motivo, blocco, canale, azione del motore,
esito trasporto, applicazione, esito run, provenienza, token/importo
attribuibile e collegamenti dimostrabili. Campi sconosciuti come prompt, log,
testo libero, credenziali o percorsi sono rifiutati con
`ASSISTANCE_UNKNOWN_FIELD`. Non viene chiamato alcun LLM per classificare.

Motivi ammessi: `permissions`, `environment`, `ambiguous_requirement`,
`technical_error`, `insufficient_proof`, `other`, `unknown`.

Fasi e vincoli:

1. La richiesta apre al massimo un’assistenza; gli ID sono progressivi
   (`H1`, `H2`, …, anche oltre H2 se il budget lo consente). H2 prima di H1
   produce `ASSISTANCE_OUT_OF_ORDER`.
2. La risposta è registrata una sola volta, con l’azione decisa dal motore
   (`resume`, `replace`, `takeover`, `blocked`). Duplicati e risposte fuori
   ordine sono respinti.
3. La consegna sceglie `send_message` per un worker attivo,
   `followup_task` per un worker inattivo se supportato e `final_response`
   quando non esistono messaggi intermedi. `planDelivery` restituisce sempre
   `spawn: false`: una risposta non riavvia il worker.
4. `delivery_attempted` precede `delivery_result` (`accepted`, `error`,
   `confirmed`, `unknown`). Dopo un crash, `recoverAssistanceState` marca i
   tentativi non conclusi come `unknown`; `planAssistanceDelivery` restituisce
   `RECONCILE_DELIVERY` e nessun nuovo invio. La riconciliazione osserva
   `confirmed` o `error` sullo stesso tentativo.
5. Una sola applicazione `verified` è ammessa per richiesta e richiede una
   consegna confermata. Una richiesta resta aperta fino a conferma della
   consegna, sostituzione o chiusura.
6. `run_control` gestisce `start`, `pause`, `resume_time`, `resume`, `replace`,
   `stop` ed `end`. Un evento `run_outcome` rende il run terminale. In pausa
   nuove richieste/risposte sono bloccate; dopo stop o fine run una risposta
   tardiva non riapre il lavoro. `applyTimeResume` autorizza esplicitamente il
   solo campo `time`, lasciando invariati tutti gli altri limiti.

Un incidente di permesso non consuma correzioni: `advance` accetta un quinto
argomento opzionale `{ reason: "permissions" }` e una REPLY Hn con quel motivo
torna `resume` conservando `corrections`. I limiti effettivi, incluso
`maxEvents`, restano applicati.

## Archivio assistenza

`ux/assistance-store.mjs` salva gli eventi in
`CODEX_HOME/orchestrator/ux-assistance/v1/events.jsonl`, fuori dal progetto e
senza collegamenti. Scritture, migrazioni e cancellazioni usano lock esclusivo,
file temporaneo, `rename` atomico e rilettura di verifica.

La chiave idempotente è `(projectKey, eventId)`: lo stesso evento è un replay,
lo stesso ID con contenuto diverso dà `ASSISTANCE_ID_CONFLICT`, mentre progetti
diversi possono riusare gli stessi ID senza fondersi. `projectAssistance`
ordina per istante e fase, deduplica i replay e in modalità non stretta
conserva in `rejections` gli eventi incoerenti senza applicarli.

`migrateLegacyAssistance` importa solo righe help/reply complete, ordina gli
eventi, non inventa risposte, consegne o applicazioni e mantiene separati gli
aggregati storici senza ID. `deleteAssistanceRun` e `purgeAssistanceBefore`
attuano cancellazione e conservazione esplicite. La telemetria analitica
resta separata da questi eventi operativi.

## Adattatori e CLI centrale

`ux/assistance-cli.mjs` espone:

- `readAssistanceRun` per stato e cronologia di un run, con `recover: true`
  quando si riprende dopo un’interruzione.
- `syncRunEventAssistance({... , before, after, event, id, metadata, now})` per
  registrare help, reply e transizioni terminali del motore.
- `planAssistanceDelivery` e `recordAssistanceDeliveryAttempt` per scegliere e
  registrare il canale senza avviare worker.
- `recordAssistanceDeliveryResult` (usare `recover: true` nella
  riconciliazione), `recordAssistanceApplication` e
  `recordAssistanceRunControl`.
- `assistanceAdapterStatus`, `migrateAssistanceAdapter`,
  `deleteAssistanceAdapter`, `purgeAssistanceAdapter`.

Il contesto richiede `{ codexHome, projectRoot, projectKey, runId }`. La CLI
centrale resta di proprietà UX-12; deve passare il motivo dell’incidente a
`advance` e chiamare l’adattatore nello stesso punto in cui salva l’evento del
run.

`ux/assistance-smart.mjs` collega `smartDecisionId` e `workerRef` senza copiare
testo o motivi; `smart/cli.mjs` registra l’esito di `complete` quando il
contesto è disponibile.

`ux/assistance-review.mjs` specchia `pause`, `resume_time`/`resume`, `replace`,
`stop`/`end` ed esiti di chiusura dei run; `review/cli.mjs` lo invoca dopo il
commit della campagna. Il registro assistenza non modifica né riapre lo stato
review.

## Verifica UX-07

`ux-assistance.test.mjs` copre A22–A25 con test Node unitari: H1/REPLY H1,
canali attivo/inattivo/finale, H2 prima di H1, duplicati, replay, crash e
riconciliazione, lock concorrente, sostituzione/subentro, limiti effettivi,
pausa/stop/fine run, risposta tardiva, ripresa del solo tempo, migrazione
idempotente, retention, cancellazione, privacy, adattatori Smart/review e
proiezione con import invertito e progetti distinti.
