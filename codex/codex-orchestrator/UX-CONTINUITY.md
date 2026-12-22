# Continuità, preferenze e ripresa tra chat

Questa guida copre UX-08 e i criteri A09–A16, A25 e A29. Il modulo non invia messaggi, non avvia worker, non modifica configurazioni e non applica da solo una preferenza al selettore dell’host. Lo stato macchina e il documento leggibile vivono in `CODEX_HOME`, fuori dal repository.

## Proprietà dei file

| File | Responsabilità |
|---|---|
| `plugins/codex-orchestrator/ux/continuity.mjs` | Contratto puro, validazione chiusa, transizioni, preferenze, segmenti e documento sanificato |
| `plugins/codex-orchestrator/ux/continuity-store.mjs` | Persistenza atomica, lock esclusivo, codici monouso, controllo concorrente e recupero |
| `plugins/codex-orchestrator/ux/continuity-cli.mjs` | Adattatore per CLI centrale e launcher; compone identità, policy, assistenza e risorse esistenti |
| `start.mjs` | Verifica dell’identità, anteprima, presa in carico della ripresa, preferenza esplicita e avvio |
| `ux-continuity.test.mjs` | Prove sintetiche A09–A16, A25 e A29 su profili temporanei separati |

La CLI centrale `plugins/codex-orchestrator/cli.mjs` è collegata alle funzioni esportate da questo modulo (integrazione UX-12).

## Ciclo e transizioni

Lo stato persistito ha `schemaVersion: 1`, `kind: "cxo-ux-continuity-snapshot"` e segue il ciclo:

`suspended → prepared → claimed → reconciled`

`stopped` e `expired` sono terminali. Non esistono transizioni inverse, riprese implicite o riassegnazioni automatiche. Ogni transizione incrementa `revision` e usa un’impronta SHA-256 dello snapshot; il codice di ripresa è legato allo snapshot anche tramite HMAC-SHA256.

Errori stabili principali:

- `STALE_SNAPSHOT` per impronta alterata, progetto diverso o revisioni di configurazione, policy, assistenza o risorse non più correnti.
- `OWNER_CONFLICT` per un secondo destinatario, un destinatario diverso da quello indicato nello snapshot o un secondo proprietario concorrente.
- `CONTINUITY_TERMINAL` per arresto o run terminale.
- `CONTINUITY_EXPIRED` per codice o snapshot scaduti.
- `CONTINUITY_CODE_INVALID` e `CONTINUITY_CODE_REVOKED` per codice sconosciuto o revocato.
- `CONTINUITY_EVIDENCE_MISSING` e `CONTINUITY_RELEASE_UNPROVEN` quando manca la prova di riconciliazione o di liberazione dei file di un worker non raggiungibile.
- `IDENTITY_REQUIRED` e `POLICY_DENIED` dalla stessa valutazione policy usata da CLI, guida e launcher.

## Snapshot e privacy

Lo snapshot contiene solo campi enumerati e identificativi pseudonimi:

- `projectKey`, `snapshotId`, `createdAt`, `expiresAt`, `risk`;
- `objective` con categoria chiusa e riferimento opaco, mai testo libero;
- `supervisor` con rotta configurata, rotta effettiva e provenienza della preferenza;
- `source` con versioni di configurazione e revisioni di policy, assistenza e risorse;
- attività, file logici con percorso relativo e impronta, prove, run, campagne, review, worker, richieste H pendenti, risorse, budget, limiti e destinatario.

I percorsi assoluti, il traversal, i link, i campi sconosciuti, le trascrizioni, i prompt, le credenziali, i consensi e le decisioni di fiducia vengono rifiutati o esclusi. I file logici devono essere relativi, senza `..`, unità o due punti. Il documento restituito da `renderContinuityDocument` non contiene il codice di ripresa.

## Archivio e concorrenza

Il file unico è `CODEX_HOME/orchestrator/ux-continuity/v1/state.json`. La directory è verificata fuori dal progetto e priva di collegamenti. Ogni aggiornamento usa lock esclusivo, file temporaneo, rename atomico e rilettura di verifica. Un lock occupato restituisce `CONTINUITY_BUSY`.

Il registro dei codici salva solo `codeHash`, `snapshotMac`, revisioni, uso e revoca. Il codice `cxo_resume_…` è restituito una sola volta al momento della preparazione e non compare nello stato su disco. La presa in carico aggiorna snapshot e consumo del codice nella stessa scrittura atomica. Una seconda chat ottiene `OWNER_CONFLICT`. Lo stesso destinatario può recuperare una presa in carico già avvenuta senza nuova acquisizione; dopo un crash lo stato è o precedente o già acquisito, mai doppio.

L’identità della chat viene confrontata con `observeIdentity` di UX-02. La deduplicazione degli avvisi è salvata per `(chatRef, configVersion, securityState)`: un hook duplicato o un nuovo turno con la stessa divergenza non produce un secondo avviso. Senza `chatRef` resta la chiave volatile prevista dal contratto identità. In anteprima la deduplicazione è calcolata in sola lettura e non viene persistita.

## Preferenze temporanee e permanenti

Le preferenze sono separate da configurazione e consenso:

- `permanent` conserva una sola rotta scelta esplicitamente.
- `activity` e `session` vivono in `temporary` e non sovrascrivono mai `permanent`.
- La scadenza temporale o la fine dell’attività rimuove la preferenza temporanea e imposta `requiresIdentityRecheck: true`.
- La revoca esplicita restituisce lo stesso obbligo di nuova verifica.
- `appliedToApp` è sempre `false`: il modulo non modifica il selettore dell’host. Il launcher applica una rotta preferita solo con `--use-preference` e dopo verifica dell’identità osservata.

Le preferenze non sono consensi. Policy, trust e budget vengono sempre riletti dalle fonti correnti.

## Adattatore per UX-12

`plugins/codex-orchestrator/ux/continuity-cli.mjs` esporta:

- `createContinuityAdapter(ctx, { draft, expiresAt, now, configVersion, policyConstraints })`
- `suspendContinuityAdapter(ctx, { draft, now, configVersion, policyConstraints })`
- `prepareContinuityAdapter(ctx, { snapshotId, expiresAt, resumeCode?, now })`
- `previewContinuityResumeAdapter(ctx, { code, projectKey, recipientRef, chatRef, observed, configVersion, policyConstraints, now })`
- `claimContinuityResumeAdapter(ctx, …stessi campi, eventId?)`
- `reconcileContinuityResumeAdapter(ctx, { snapshotId, owner, workerEvidence, timeResume, eventId, policyConstraints, configVersion, now })`
- `setContinuityPreferenceAdapter`, `resolveContinuityPreferenceAdapter`, `revokeContinuityPreferenceAdapter`
- `observeContinuityAdapter`, `evaluateSupervisorRouteAdapter`
- `openContinuitySegmentAdapter`, `closeContinuitySegmentAdapter`
- `readContinuitySnapshotAdapter`, `stopContinuityAdapter`, `expireContinuityAdapter`, `revokeContinuityCodeAdapter`, `continuityAdapterStatus`

Contesto: `{ codexHome, projectRoot, projectKey?, now? }`. Se `projectKey` manca viene derivata la stessa chiave pseudonima `project_<sha256>` usata da CLI e assistenza. L’adattatore legge la policy con `readPolicyAdapter`, gli eventi H con `loadAssistanceEvents` e `assistanceRunState`, e normalizza gli stati risorsa di `ux-resources.mjs`.

Per il collegamento centrale:

1. Derivare `policyConstraints` e `configVersion` dallo stato risolto con `policyConstraintsFromStatus(status)` e `continuityConfigVersion(status)` e passarle sia alla creazione sia a `start.mjs`/anteprima. In questo modo il confronto delle revisioni è coerente.
2. `createContinuityAdapter` prepara lo snapshot e restituisce `resumeCode` una sola volta. Mostrare il documento e consegnare il codice solo alla chat destinataria; non inserirlo in log o export portabili.
3. `previewContinuityResumeAdapter` non scrive: verifica codice, scadenza, progetto, impronta, revisioni correnti, identità e policy, poi restituisce `canClaim` o un errore sanificato. `claimContinuityResumeAdapter` esegue la presa in carico atomica e, per lo stesso destinatario, restituisce `recovered: true` dopo un’interruzione.
4. `reconcileContinuityResumeAdapter` rilegge worker, assistenza e policy. Restituisce `reconciliation` anche se il run resta in pausa o ha una consegna incerta: non esegue invii, non riassegna worker e non riapre run terminali.
5. `start.mjs` accetta `--resume <codice>`, `--chat-provider`, `--chat-model`, `--chat-effort`, `--chat-ref`, `--principal`, `--require-identity`, `--use-preference` e `--activity`. Con `--preview` non scrive profilo, non consuma il codice e non richiama l’avvio di Codex.

Esempio di input per la riconciliazione:

```js
{
  snapshotId: 'rsm_…',
  owner: {
    recipientRef: 'chat_new_1',
    chatRef: 'chat_new_1',
    identity: { status: 'observed', provider: 'openai', model: 'gpt-6.3-astra', effort: 'medium' }
  },
  workerEvidence: [{
    workerRef: 'worker_1',
    reachable: false,
    released: true,
    releaseProof: { proofId: 'proof_release_1', source: 'host', observedAt: '2026-12-21T10:40:00.000Z' },
    checkedAt: '2026-12-21T10:40:00.000Z'
  }],
  timeResume: [{ runId: 'run_1', authorized: true, field: 'time', timeLimit: 180 }],
  eventId: 'reconcile_1',
  now: '2026-12-21T10:40:00.000Z'
}
```

`releaseProof.source` è `host` oppure `resource-coordinator`. Un worker raggiungibile conserva proprietario e stato; uno non raggiungibile viene marcato `released` solo con prova esplicita, senza assegnarlo al nuovo destinatario. La riassegnazione resta un’operazione successiva del coordinatore risorse e rispetta i contatori di nuovi avvii.

## Assistenza, pausa, stop e limiti

Le richieste H pendenti vengono confrontate con lo stato autorevole dell’assistenza. Una H1 aperta resta aperta. Una consegna `attempted`, `accepted` o `unknown` viene conservata e segnalata con `deliveryReconcileRequired: true`, senza reinvio. Un run in pausa resta in pausa. Stop, fine run e stop terminale non vengono riaperti e una risposta tardiva resta rifiutata dal protocollo assistenza.

`timeResume` è l’unica estensione ammessa e richiede `authorized: true`, `field: "time"` e un `timeLimit` positivo non inferiore al precedente. Tutti gli altri limiti e contatori restano invariati. Campi aggiuntivi vengono rifiutati con `CONTINUITY_UNKNOWN_FIELD`.

## Segmenti di supervisione

Ogni segmento registra progetto, eventuale snapshot, chat, rotta osservata, inizio, fine, token e costo con valuta. I consumi vengono raggruppati per `provider`, `model` ed `effort`. Le valute restano separate e i token mancanti sono segnalati da `tokensComplete: false`; non avvengono conversioni o attribuzioni al modello sbagliato.

## Verifica

La suite usa solo directory temporanee, `CODEX_HOME` sintetico, `cwd` esplicita e thread sintetico:

```text
node --test ux-continuity.test.mjs
```

Copre:

- A09–A11: identità divergente, solo effort, provider incompleto, avviso deduplicato, launcher con Smart attivo o spento.
- A12: fiducia Flash solo worker, consenso di progetto errato, modalità solo esterni.
- A13: preferenze per attività, sessione e permanente, scadenza, fine attività e revoca.
- A14 e A29: documento sanificato, assenza del codice e di marcatori sintetici dallo stato, attesa dell’identità e nessuna trasmissione automatica.
- A15: snapshot alterato, scaduto, duplicato, progetto errato, destinatario designato, due destinatari, presa in carico concorrente e recupero.
- A16 e A25: worker raggiungibile o non raggiungibile, prova di rilascio, H1 pendente, consegna incerta, stop, run terminale, risposta tardiva e ripresa del solo tempo.

## Decisioni e limiti residui

| Decisione | Vincolo | Effetto | Verifica |
|---|---|---|---|
| Stato in `CODEX_HOME` | Tenere fuori dal repository dati operativi | Nessuna configurazione di progetto viene modificata | Test su profilo temporaneo |
| Codice monouso con HMAC | Evitare replay, sostituzioni e snapshot alterati | Una sola presa in carico; stesso destinatario recuperabile | A15 |
| Revisione delle fonti prima della presa in carico | Cambi di policy, configurazione o assistenza non devono passare inosservati | `STALE_SNAPSHOT` e nuovo snapshot | A15 |
| Riconciliazione senza invii | Evitare doppio writer e doppio invio | H1 e consegna incerta restano osservabili | A16, A25 |
| Nessuna riassegnazione implicita | La liberazione dei file e i nuovi avvii restano del coordinatore risorse | Worker marcato `released` solo con prova | A16 |
| Verifica identità a ogni uso | Un’identità parziale non autorizza accessi | `IDENTITY_REQUIRED` e istruzioni esplicite | A10, A11, A14 |

Limiti noti:

- La CLI centrale è collegata alle funzioni esportate da questo modulo.
- Il launcher non può osservare da sé il modello di una chat nuova. Riceve l’identità osservata tramite i flag `--chat-*` o un adattatore host e non la deduce dal catalogo. Senza prova blocca riprese e preferenze che richiedono verifica.
- La disponibilità di modello, provider ed effort resta una precondizione dell’host e della policy; il modulo non effettua chiamate a pagamento o scansioni di credenziali.
- Il modulo non cambia il selettore dell’app e non promette il ritorno automatico. In assenza di selettore si usa una chat nuova verificata o il launcher compatibile.
- I test sintetici automatici sono stati eseguiti. Non vengono dichiarati rilascio né certificazione di host reali.
