# UX-02 · Identità e osservazioni condivise

Modulo puro per confrontare il supervisore previsto con quello osservato in una chat. La stessa api serve Smart e i flussi classici, con Smart attivo o spento, un hook presente o assente e un controllo eseguito da CLI, guida o launcher.

## Proprietà e confini

| File | Responsabilità |
|---|---|
| `plugins/codex-orchestrator/ux/identity.mjs` | Normalizzazione, confronto, esito, chiave di deduplicazione e messaggi italiani |
| `plugins/codex-orchestrator/ux/identity-smart.mjs` | Conversione fra `host.chat` Smart e il contratto canonico |
| `plugins/codex-orchestrator/smart/cli.mjs` | Osservazione dei flag chat e degli input Smart tramite il modulo condiviso |
| `ux-identity.test.mjs` | Prove sintetiche A09–A11, A16 e isolamento CLI |
| `fixtures/ux/CONTRACTS.md`, `fixtures/ux/oracle.json` | Contratto e casi congelati UX-01 |

Il modulo non legge file, non consulta cataloghi, non usa provider predefiniti e non modifica configurazioni, budget, run, worker o richieste H1. Non decide autorizzazioni: l’esito identità viene valutato dalla policy UX-03. Un ID esatto non concede scrittura, delega, invio esterno o concorrenza.

## Identità canonica

Ogni identità ha sei campi.

| Campo | Regola |
|---|---|
| `provider` | Identificativo esatto del provider, senza dedurlo dal modello |
| `model` | Nome esatto del modello, senza alias o normalizzazioni |
| `effort` | Effort esatto esposto dall’host |
| `source` | Origine dell’osservazione, per esempio `host-selector` o `smart-cli` |
| `at` | Istante UTC canonico con millisecondi, per esempio `2026-12-21T09:00:00.000Z` |
| `scope` | Ambito osservato, per esempio `chat` |

I campi assenti o `null` restano `null` in `effective`. Non vengono ricavati dal catalogo. In particolare:

- un modello senza provider resta ambiguo
- un effort ignoto resta distinto da un provider ignoto
- lo stesso alias con provider `deepseek` e `opencode-go` produce identità diverse
- `identityModelId` restituisce l’ID completo `provider/model` oppure `null` se manca uno dei due campi
- il confronto usa sempre la terna esatta `provider`, `model`, `effort`

Un’osservazione è verificabile solo quando tutti e sei i campi sono presenti. L’identità prevista richiede almeno `provider`, `model` ed `effort`. Se manca un campo dell’osservazione o un campo della rotta prevista, l’esito è `unknown`.

## Stati

| Stato | Condizione | Effetto |
|---|---|---|
| `observed` | Terna prevista e osservazione completa coincidono | Nessun avviso |
| `divergent` | Entrambe complete e almeno un campo della terna differisce | Avviso, senza riscrivere il setup salvato |
| `unknown` | Mancano campi previsti o dati di osservazione | Nessuna simulazione del supervisore effettivo, blocco degli accessi che richiedono identità verificata |

`status` indica l’esito del confronto. `effective` contiene l’osservazione normalizzata, compresi i campi mancanti a `null`. `warningKey` è `null` solo per `observed`.

## API pubblica

### `observeIdentity(input)`

Input JSON con campi ammessi:

```js
{
  schemaVersion: 1,
  expected: { provider, model, effort, source, at, scope },
  observed: { provider, model, effort, source, at, scope },
  chatRef: 'chat_synthetic_ux02',
  configVersion: 'cfg_supervisor_v1',
  securityState: 'policy_v1',
  now: '2026-12-21T09:00:00.000Z'
}
```

Tutti i campi in elenco devono essere presenti, salvo `schemaVersion` che vale `1` quando omesso. `expected` e `observed` possono essere `null`. `chatRef`, `configVersion` e `securityState` possono essere `null`.

Risultato esatto:

```js
{
  status: 'observed' | 'divergent' | 'unknown',
  effective: { provider, model, effort, source, at, scope },
  warningKey: 'identity_…' | 'identity_volatile_…' | null
}
```

### Altre esportazioni pure

| Esportazione | Uso |
|---|---|
| `normalizeIdentity(value)` | Applica l’allowlist e restituisce i sei campi con `null` per quelli assenti |
| `identityFromRoute(route, metadata)` | Converte una rotta Smart in identità canonica senza inferenze |
| `identityModelId(identity)` | Restituisce `provider/model` oppure `null` |
| `identityWarning(input)` | Restituisce `null` per `observed`, altrimenti `{ code, key, message }` |
| `dedupeIdentityWarning(previousKey, observation)` | Restituisce `{ emit, warningKey }` |
| `UX_IDENTITY_SCHEMA_VERSION`, `UX_IDENTITY_STATUSES`, `UX_IDENTITY_FIELDS` | Costanti condivise |

Codici di errore stabili con indicazione sanificata:

| Codice | Causa |
|---|---|
| `IDENTITY_UNSUPPORTED_SCHEMA` | `schemaVersion` diversa da `1` |
| `IDENTITY_UNKNOWN_FIELD` | Campo sconosciuto nell’input, nell’identità o nelle opzioni |
| `IDENTITY_MISSING_FIELD` | Campo obbligatorio dell’input assente |
| `IDENTITY_INVALID_FIELD` | Tipo, formato, charset o istante UTC non valido |

### Avvisi

`identityWarning` produce:

| Codice | Contenuto |
|---|---|
| `IDENTITY_UNKNOWN` | Elenca i dati mancanti e dichiara che non viene simulato il supervisore effettivo |
| `IDENTITY_DIVERGENT_EFFORT` | Stesso provider e modello, effort diverso. Conserva gli effort dei worker salvo regola esplicita |
| `IDENTITY_DIVERGENT` | Modello o provider diverso. Segnala il supervisore effettivo, il riferimento previsto e che il setup salvato resta invariato |

I messaggi usano gli ID completi, così provider omonimi restano distinguibili.

## Deduplicazione

Per `divergent` e `unknown`, `warningKey` è un digest SHA-256 deterministico calcolato da:

- stato
- `chatRef` pseudonimo
- `configVersion`
- `securityState`
- rotta prevista
- rotta effettiva
- campi mancanti distinti fra configurazione e osservazione

`source`, `at`, `scope` e `now` non entrano nella chiave quando `chatRef` è presente. Lo stesso cambio resta quindi un solo avviso anche su più turni, hook duplicati o trasporti diversi.

Una nuova identità, configurazione, stato di sicurezza o combinazione di campi mancanti produce una chiave diversa. Con `chatRef` nullo la chiave inizia con `identity_volatile_` e include `now`, perché non esiste una chat stabile su cui deduplicare senza rischiare di sopprimere un avviso in un’altra chat.

Il modulo non salva stato. L’integrazione futura conserva l’ultima chiave per chat nello stato utente esterno al progetto:

```js
const observation = observeIdentity(input)
const warning = identityWarning(input)
const decision = dedupeIdentityWarning(lastWarningKey, observation)

if (decision.emit) mostra(warning)
salvaUltimaChiave(input.chatRef, decision.warningKey)

if (observation.status === 'unknown') {
  bloccaAccessiCheRichiedonoIdentitaVerificata()
}
```

Per rispettare A11, `configVersion` e `securityState` rappresentano la configurazione rilevante per supervisore e sicurezza. Il solo passaggio Smart attivo o spento non deve cambiare la chiave se non cambiano identità, configurazione del supervisore o policy di sicurezza.

## Adattatore Smart

`ux/identity-smart.mjs` espone:

| Esportazione | Comportamento |
|---|---|
| `fromSmartChat(chat, options)` | Converte `chat.configuredRoute`, `chat.route`, `chatRef` e metadati opzionali nell’input di `observeIdentity` |
| `observeSmartChat(chat, options)` | Esegue `observeIdentity(fromSmartChat(...))` |
| `toSmartChat(observation, { expected, chatRef })` | Ricrea i cinque campi `identity`, `idKnown`, `chatRef`, `route`, `configuredRoute` |

Le opzioni ammesse sono `configVersion`, `securityState`, `now`, `source`, `at` e `scope`. Una vecchia `chat` Smart dichiarata `observed` ma priva di provenienza non viene promossa: senza `at`, `source` e `scope` l’esito condiviso è `unknown`.

Nel CLI Smart:

- `--chat-provider` rende esplicito il provider
- un modello con `/` viene diviso in `provider/model`
- un modello senza `/` richiede `--chat-provider`, perché non viene più dedotto OpenAI
- un conflitto fra `--chat-provider` e il prefisso del modello viene rifiutato
- `--chat-model`, `--chat-effort`, `--chat-ref` e `--chat-identity` restano compatibili con il contratto Smart
- i flag del CLI registrano `source=smart-cli`, `scope=chat` e `at=now`
- gli input `input.chat` usano `observeIdentity` con `source=smart-input`
- gli host JSON legacy restano validati dal contratto Smart esistente

## Integrazione successiva

La CLI centrale e gli hook UX-12 devono chiamare la stessa sequenza a ogni ingresso osservabile, prima di deleghe, riprese e accessi esterni. Devono usare la stessa chiave di deduplicazione e lo stesso messaggio in CLI, guida e launcher.

La risposta `divergent` va inoltrata alla policy UX-03. Se la policy è compatibile non serve una conferma superflua. La risposta `unknown` blocca ogni accesso che richiede fiducia verificata e mostra i dati mancanti. Il setup salvato non viene modificato da nessuno degli esiti.

La continuità e l’assistenza UX-07/08 restano responsabili di sospendere nuove assegnazioni, preservare worker, H1 pendenti, budget, tempo, round, correzioni e avvii. UX-02 garantisce che il cambio sia osservabile con una nuova chiave senza mutare alcuno di questi dati.

## Decisioni e prova

| Decisione | Vincolo | Effetto utente | Verifica |
|---|---|---|---|
| Provenienza obbligatoria | Evitare una corrispondenza parziale dichiarata completa | Un’osservazione incompleta mostra `unknown`, non un supervisore simulato | Test contratto e A10 |
| Provider esplicito | Nessun ripiego implicito | Il CLI chiede `--chat-provider` invece di assumere OpenAI | Test A11 con modello ambiguo |
| Chiave stabile senza metadati | Evitare avvisi duplicati da hook o trasporti | Un solo avviso per divergenza stabile | Test A09 e A11 |
| Chiave volatile senza `chatRef` | Non sopprimere avvisi di chat diverse | Gli avvisi senza ID pseudonimo non vengono deduplicati fra loro | Test A09 |
| Nessuna persistenza nel modulo | Rendere osservazione e rollback indipendenti da file o setup | Il preset e il lavoro attivo restano invariati | Test A09, A16 e input congelati |
| ID esatto senza autorizzazione implicita | Separare identità da capacità, consensi e approvazione del supervisore | Un modello noto resta bloccato se mancano permessi, consenso, concorrenza o approvazione del supervisore esterno | Test A11 con host sintetico e supervisore OpenAI |

La suite `ux-identity.test.mjs` copre:

- A09: Astra medium previsto e osservato, poi Sol high, un solo avviso per divergenza stabile, preset invariato
- A10: sola variazione effort, provider omonimi, dati parziali e nessuna equivalenza falsa
- A11: adattatore Smart, stessa chiave fra hook e CLI, controllo con Smart attivo e spento in ambiente sintetico
- A16: purezza sul cambio durante worker attivo e H1 pendente, senza azzerare contatori

I test CLI creano progetto, `CODEX_HOME`, `TEMP` e thread sintetico tramite `spawnSync` con `cwd` temporaneo. Il percorso autorizzato A11 usa lo stesso host sintetico già comprovato in `smart-cli.test.mjs`: supervisore OpenAI `gpt-6.3-astra` con effort `medium`, rotte DeepSeek Flash `low`, `high` e `max` disponibili, capacità `canDelegate`, `canRead`, `canWrite`, `canIsolate`, `canReview` e `parallel=3`, permessi `externalSend` e `supervisorApproved` attivi. La prova con supervisore esterno DeepSeek Flash resta bloccata anche con provider e ID completi, capacità operative e concorrenza dichiarate. Senza capacità di scrittura il piano resta bloccato con `action_forbidden`, senza osservazione con `unknown_identity`. La policy non viene modificata.
