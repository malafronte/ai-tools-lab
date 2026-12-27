# Provider esterni

**Solo OpenAI funziona senza Codex Router. Per i provider non OpenAI di questa guida occorre Codex Router.** Consulta i [permessi richiesti](../QUICKSTART.md#permessi-e-blocchi). Il [progetto di esempio con e senza Codex Router](../examples/progetto-router.md) confronta sei Task Unit e offre setup per OpenAI, OpenCode Go e modelli Free.

Il plugin consente provider esterni esplicitamente autorizzati. Di fabbrica non sono presenti ID autorizzati e il blocco globale è disattivato. Per importare un setup senza modificare gli altri progetti leggi [precedenza e consenso](../PROVIDER.md).

[Daily](../examples/daily.json) è un preset Hybrid con `supervisor: "follow-chat"`: a coordinare è il modello della chat in uso e `recommendedSupervisor` suggerisce Astra medium soltanto a titolo informativo. Autorizza DeepSeek Flash via API diretta fino al rischio 1 e abilita Smart Delegation, ma non concede fiducia per dati sensibili, consenso al supervisore o automazioni. Flash copre L0–L4, Astra L5–L7, la review usa Flash max a L4 e un Flash escluso non viene sostituito da Astra nei livelli o nella review che lo richiedono.

Prima di configurare i worker scegli [OpenAI Only, Hybrid o External Only](../PROVIDER.md#tre-modalità-di-delega). Per il supervisore segui la [procedura di autorizzazione del contesto](../PROVIDER.md#autorizzare-un-supervisore-esterno).

Gli esempi di review automatica in [`examples/review-loop`](../examples/review-loop/README.md) non autorizzano alcun provider. Restano separati dai setup e usano soltanto le rotte già consentite dalla configurazione attiva.

## Dove leggere le autorizzazioni

Lo stato della policy vive in `$CODEX_HOME/orchestrator/ux-policy/v1/`, fuori dal progetto: `global.json` per restrizioni e fiducia globali, `projects/<projectKey>.json` per le decisioni del progetto e `revocations.jsonl` per le revoche append-only. `cxo policy status` e `cxo trust status` mostrano lo stato effettivo. La cartella storica `$CODEX_HOME/orchestrator/sensitive-trust/` viene letta dalla migrazione idempotente `cxo trust migrate` e resta disponibile per compatibilità. Consulta [struttura, precedenza ed esempi JSON](../PROVIDER.md#dove-vengono-salvati-i-provider-attendibili) oppure [esegui i tre workflow in un ambiente temporaneo](../examples/fiducia-provider.md).

## 1. I tre livelli che governano un worker esterno

| Livello | Dove si configura | Cosa decide |
| --- | --- | --- |
| **Catalogo** | Catalogo integrato in `engine.mjs` più `externalCatalog` globale | Quali ID OpenAI nuovi o `provider/modello` esistono e con quali effort. |
| **Autorizzazione** | `openaiOnly` e `externalModels` (la lista del progetto autorizzato sostituisce quella globale) | Quali modelli esterni possono ricevere lavoro. |
| **Associazione** | Campi `external` ed `externalEffort` di ruoli e livelli in `defaults.json` o negli override | Quale modello esterno è l'alternativa di un dato livello o ruolo. |

Un modello esterno entra in gioco solo se tutti e tre i livelli lo consentono. Registrare un modello nel catalogo **non** lo autorizza.

## 2. La regola del rischio

La soglia maxExternalRisk può essere 0 (predefinita) o 1 (setup Daily e Flash). Per rischio 2 e `--sensitive` vale la [lista dei provider attendibili](../PROVIDER.md#provider-attendibili), inizialmente solo OpenAI. Il filtro vale anche per i recuperi, per le rotte scelte da Smart Delegation e per il revisore. Le associazioni per livello e i permessi restano necessari.

Con soglia 0 e Adaptive, autorizzando `zai-coding/glm-5.3` e `deepseek/deepseek-v4.1-flash`:

```text
explore trivial public low        deepseek-v4.1-flash/low → luna/low → luna/medium → glm-5.3/high → sol/medium → sol/high → sol/xhigh → astra/medium → astra/high → astra/xhigh
debug simple public medium          glm-5.3/high → sol/medium → sol/high → sol/xhigh → astra/medium → astra/high → astra/xhigh
develop simple public low refactor  luna/medium → glm-5.3/high → sol/medium → sol/high → sol/xhigh → astra/medium → astra/high → astra/xhigh
develop moderate private medium feature   sol/xhigh → astra/medium → astra/high → astra/xhigh        (rischio 1: nessun esterno)
debug complex sensitive low          astra/medium → astra/high → astra/xhigh                       (rischio 2: nessun esterno)
```

[Come leggere i tre valori dopo il ruolo](../PIANO.md)

Il livello 1 non ha alternativa esterna predefinita e il livello 0 usa Flash perché è l'alternativa configurata per quel livello: le associazioni sono visibili in `defaults.json` e modificabili.

Il supervisore classifica il codice privato ordinario con rischio almeno 1. Per credenziali, segreti, dati personali o dubbi di riservatezza usa --sensitive. Se non può isolare i contenuti evita la delega esterna.

## Etichette, preset e percorso guidato

### Etichette umane

In chat e nei comandi descrivi un'attività con etichette in chiaro. Restano equivalenti ai numeri storici e compatibili con le configurazioni precedenti.

| Dominio | Etichette | Numeri equivalenti |
| --- | --- | --- |
| Rischio | `public` · `private` · `sensitive` | 0 · 1 · 2 |
| Complessità | `trivial` · `simple` · `moderate` · `complex` | 0 · 1 · 2 · 3 |
| Incertezza | `low` · `medium` · `high` | 0 · 1 · 2 |

Il rischio `public` è condivisibile, `private` è il codice interno ordinario e `sensitive` richiede provider attendibili. Complessità e incertezza, sommate al rischio, danno il livello L0–L7 della scala dei worker.

### I quattro preset principali

| Preset | Modalità | Chi coordina | Chi esegue |
| --- | --- | --- | --- |
| `openai-only` | Solo OpenAI | Modello della chat | Modelli OpenAI |
| `daily` | Ibrida | Modello della chat | Flash sul semplice, OpenAI sul difficile |
| `flash-first` | Ibrida | Modello della chat | DeepSeek Flash via API diretta |
| `external-only` | Solo Esterni | Supervisore esterno Flash max (consenso separato) | Solo modelli esterni |

Un preset autorizza rotte e associazioni ma non concede fiducia né consenso: la fiducia per i dati sensibili e il consenso al supervisore esterno restano separati.

### Percorso guidato a tre scelte

In chat la skill `$orchestrator-setup` chiede in sequenza **ambito** (globale o progetto), **modalità** (Solo OpenAI, Ibrido, Solo esterni) e **preset** compatibile. Da terminale usi lo stesso servizio con anteprima e impronta:

```powershell
cxo setup verify
cxo setup prepare --scope project --preset daily
cxo setup apply --scope project --preset daily --fingerprint HASH --confirm
```

### Comandi rapidi per la fiducia

```powershell
cxo trust status
cxo trust allow <provider-o-id> --up-to public|private|sensitive [--role worker|reviewer|supervisor] [--scope project|global]
cxo trust deny <provider-o-id> [--scope project|global]
```

`trust allow` registra una regola esatta per rischio, ruolo e ambito; `--up-to` fissa il livello massimo di dati consentito. `trust deny` aggiunge un diniego esplicito, che prevale su preset, import, fiducia legacy e consenso esatto. `trust status` mostra le liste globale, locale ed effettiva con l'origine. Per scegliere in base al tuo abbonamento o provider consulta [scenari di configurazione](scenari-di-configurazione.md).

## 3. Catalogo dei modelli

Modelli integrati ed effort ammessi:

| ID | Effort |
| --- | --- |
| `gpt-6-luna` | low, medium, high, xhigh, max |
| `gpt-6.2-sol`, `gpt-6.3-astra`, `gpt-6.2-astra`, `gpt-6.1-terra`, `gpt-6.1-sol` | low, medium, high, xhigh, max, ultra |
| `zai-coding/glm-5.3` | low, high, max |
| `deepseek/deepseek-v4.1-flash` | low, high, max |
| `openrouter/deepseek-v4.1-flash-1214`, `openrouter/deepseek-flash-latest` | low, high, max |
| `opencode-go/deepseek-v4.1-flash` | low, high, max |
| `deepseek/deepseek-v4-pro` (legacy) | low, high, max |
| `opencode-go/deepseek-v4-pro` (legacy) | high, max |

**Modello di riferimento qualità/prezzo.** Il riferimento per i worker esterni è `deepseek/deepseek-v4.1-flash`, con `opencode-go/deepseek-v4.1-flash` come equivalente su OpenCode Go. I modelli `deepseek/deepseek-v4-pro` e `opencode-go/deepseek-v4-pro` sono esclusivamente **legacy**: non aggiornati da oltre un anno e superati da V4.1 Flash. Non presentare un altro modello come più capace di Flash: il confronto si fa su etichette umane e disponibilità osservata.

Il catalogo riflette i modelli disponibili nell'account dell'autore nel dicembre 2026. In Adaptive ogni voce GPT-6.3 Astra è limitata a `xhigh`. L'elenco effettivo (integrato più personale) si consulta con `cxo doctor` e va confrontato con i modelli realmente disponibili nella sessione (lo strumento `list_agent_models`): la skill verifica questa disponibilità prima di avviare un worker e, se la combinazione manca, avvisa l'utente e registra `unavailable` durante il ciclo.

### Nuovi modelli e modelli non più disponibili

Il catalogo è estendibile a runtime, senza modificare `engine.mjs`:

- un **nuovo ID OpenAI** senza `/` (per esempio `gpt-6.4-luna`) si registra con `model add` e può essere usato dai profili come qualsiasi modello integrato;
- un **modello esterno** `provider/modello` si registra con `model add` e resta soggetto ad autorizzazione e associazione (sezioni 4 e 5);
- se un modello configurato **non è più disponibile** nella sessione, `check` lo riporta in `missing` per profilo e la skill chiede all'utente come procedere prima di delegare;
- `swap` sostituisce il vecchio ID con uno nuovo già presente nel catalogo, aggiornando tutti i profili dell'ambito scelto e mappando gli effort quando i nomi cambiano.

Lo stesso flusso vale per i modelli non OpenAI: se un provider o un modello esterno non è più disponibile, `check` lo segnala e `swap` lo sostituisce con un altro modello autorizzato nel catalogo.

## 4. Registrare un modello personale

```powershell
cxo model add gpt-6.4-luna low,medium,high 1.25      # nuovo ID OpenAI, costo relativo facoltativo
cxo model add provider/modello-42 fast,deep 0.75   # costo relativo facoltativo
cxo model list
```

[Significato degli altri parametri numerici](../PIANO.md#altri-numeri-della-cli)

Regole:

- l'ID deve essere esattamente quello disponibile nella sessione: un nuovo ID OpenAI senza `/` oppure `provider/modello`; gli effort sono quelli dichiarati dal modello o dal provider;
- il catalogo personale è solo globale;
- non inserire mai chiavi API, endpoint o indirizzi del servizio: il plugin non gestisce credenziali né routing, che devono essere già configurati in Codex (per esempio con un provider custom o un router locale);
- `model remove` toglie il modello anche dalla lista autorizzata; elimina prima le associazioni `external` o `model` negli override globali e di progetto, oppure usa `swap`, altrimenti la configurazione risulta invalida.

## 4-bis. Verificare e sostituire un modello non disponibile

Passa alla CLI l'elenco dei modelli disponibili nella sessione, nel formato `ID=EFFORT[,EFFORT...]`:

```powershell
cxo check gpt-6-luna=low,medium,high gpt-6.2-sol=low,medium,high,xhigh gpt-6.3-astra=low,medium,high,xhigh
```

La risposta contiene `ok` per il profilo attivo, `missing` con profilo, ruolo o livello, modello ed effort mancanti, e `available` con quanto dichiarato. Se `ok` è `false`, l'orchestratore mostra i mancanti all'utente e propone un sostituto. Dopo aver verificato che il sostituto esiste nella sessione e averlo eventualmente registrato con `model add`:

```powershell
# OpenAI: sostituisce un ID OpenAI in tutti i profili
cxo swap global gpt-6-luna gpt-6.4-luna medium=high

# Esterno: sostituisce un provider con un altro e mappa gli effort
cxo swap global zai-coding/glm-5.3 provider/modello-42 low=fast high=deep max=deep

# Solo un progetto
cxo swap project gpt-6.3-astra gpt-6.4-luna low=low medium=medium high=high xhigh=high
```

Senza mappature `swap` conserva gli effort con lo stesso nome; se il nuovo modello non li supporta, indica `vecchio=nuovo` per ciascuno. `swap global` scrive nel file globale, `swap project` solo nel progetto. Dopo la sostituzione ripeti `check`.

Per swap project l’ID di destinazione deve già essere autorizzato nel progetto, direttamente o per eredità.

Una sostituzione rimuove il vecchio ID dalla lista esplicita dell’ambito e non concede permessi al nuovo. Autorizzalo separatamente se necessario.

## 5. Autorizzare e associare

Questo esempio presuppone la registrazione del paragrafo 4. Le sostituzioni del paragrafo 4-bis sono indipendenti.

```powershell
# 1. Autorizzazione solo nel progetto, per il modello registrato al paragrafo 4
cxo set project providerPolicy.allowedModels provider/modello-42
cxo set project providerPolicy.maxExternalRisk 0

# 2. Blocco locale temporaneo
cxo set project providerPolicy.openaiOnly true
cxo plan explore trivial public low
cxo unset project providerPolicy.openaiOnly

# 3. Associazione di un livello Adaptive a un modello personale
cxo assign project profiles.Adaptive.levels.1 provider/modello-42 fast

# 4. Associazione di un ruolo di un profilo fisso (modello già registrato)
cxo assign project profiles.Balanced.roles.test provider/modello-42 deep
```

[Numeri ed etichette di plan e start](../PIANO.md) · [Significato degli altri parametri numerici](../PIANO.md#altri-numeri-della-cli)

Note:

- `set` su `externalModels` **sostituisce** l'intera lista: includi anche gli altri ID che vuoi mantenere;
- senza `externalEffort` si usa l'effort della voce OpenAI del livello; imposta `externalEffort` se il provider usa nomi diversi;
- per rimuovere un'alternativa esterna imposta `external` a `null`, prima di scegliere un effort incompatibile con quella;
- non indebolire una restrizione globale per soddisfare una richiesta locale.
- un nuovo ID OpenAI registrato con `model add` non richiede `externalModels`: si usa direttamente in `profiles`, per esempio `cxo set global profiles.Balanced.roles.test.model gpt-6.4-luna`.

## Provider e Automatic Review Loop

[Automatic Review Loop](automatic-review-loop.md) usa la stessa policy per sviluppo, test, revisore indipendente, correzioni e sostituti. Un ruolo `review`, `fix`, `test` o `development` non può ricevere un modello che la modalità, il rischio, la fiducia, l’associazione o la disponibilità non ammettono.

- **Solo OpenAI**: tutti i ruoli e i recuperi restano OpenAI. La review non introduce modelli esterni.
- **Hybrid**: i ruoli usano le rotte autorizzate del profilo. Un supervisore esterno richiede sempre il consenso al contesto descritto in [PROVIDER.md](../PROVIDER.md#autorizzare-un-supervisore-esterno).
- **External Only**: non è ammesso alcun fallback OpenAI, compresi test, revisore, escalation e sostituti. Se manca una rotta esterna ammessa, la campagna si sospende.
- **Dati sensibili**: aggiungi `-s` a `review-loop plan` o `start`. La protezione vale per l’intera campagna e viene congelata. Una revoca durante la pausa o un cambio di sensibilità bloccano `resume` con `POLICY_CHANGED`. Per i dati di rischio 2 servono i [provider attendibili](../PROVIDER.md#provider-attendibili).
- **Flash First API diretta**: `flashWorkersOnly: true` consente ai ruoli worker soltanto DeepSeek Flash. La chat coordina (`supervisor: "follow-chat"`) e non subentra come worker. `flashReviewLimit: 2` limita a due le review nella stessa chat e nello stesso progetto e riduce il ciclo a due round, un passaggio di correzione, un tentativo per difetto e zero retry. Se Flash non è autorizzato, disponibile o ammesso per il rischio, la delega si ferma. La variante OpenRouter mantiene l’ID e la scala del proprio setup.
- **Daily**: `flashWorkersOnly` resta falso, ma L0–L4 usano soltanto DeepSeek Flash e non ripiegano su Astra; L5–L7 restano Astra. `flashReviewLimit: 2` riduce la review a due round e un passaggio di correzione e la affida a Flash max a L4. Un Flash escluso per rischio, fiducia o disponibilità sospende i livelli Flash e la review senza subentro di Astra. Smart Delegation usa la stessa policy e non introduce permessi: una decisione `blocked` non aggira il veto, `direct` non trasmette un nuovo contesto e `split`/`delegate` richiedono capacità, identità, disponibilità e consenso coerenti con il piano.

Gli esempi non modificano `providerPolicy`, `allowedModels`, `maxExternalRisk`, `trust` o `supervisor approve`. Per provare una rotta usa `review-loop plan` o `review-loop start` con la disponibilità corrente, senza inviare il codice a un modello durante la sola pianificazione. Non disattivare una protezione o cambiare il setup per aggirare un rifiuto della policy.

## Smart Delegation e consenso di sessione

[Ambiti del consenso Smart](../GUIDA-IN-CHAT.md#attivare-smart-delegation) · Il consenso di progetto o globale, anche permanente, lascia invariati i permessi di accesso ai dati.

`smartDelegation.enabled` e `activation` non sono autorizzazioni a inviare dati. Daily propone `enabled: true` con `activation: "invoked"` e richiede che il supervisore effettivo sia autorizzato come nel resto del plugin. `session` registra un consenso circoscritto a progetto e `chatRef` pseudonimo con scadenza in `$CODEX_HOME/orchestrator/smart/activations.json`; `auto` richiede opt-in esplicito e un host compatibile. Un file di repository, un clone o un import non trasferiscono questo consenso. Senza ID chat affidabile resta disponibile solo la richiesta corrente. Usa `cxo smart off` per bloccare la chat, `cxo smart off --scope global` per bloccare ovunque e `cxo smart status` per verificare `origin`, `activation`, `availability`, `blockedReason` e `manualFallback`. Un cambio di setup da Daily a Solo OpenAI non conserva Flash, revisore o consenso di sessione del preset.

## Decisioni esatte, revoche e ripristino

Oltre alla lista dei provider attendibili, la policy UX v1 registra decisioni esatte per modello e ruolo (`sensitive-data`, `model-role`) e consensi al supervisore (`supervisor-context`). I comandi `cxo policy allow|deny|revoke global|project JSON` gestiscono queste decisioni. Un diniego prevale su fiducia legacy, consenso esatto, preset e override locali. Una decisione `allow` con `revokedAt` produce comunque un diniego.

```powershell
cxo policy status
cxo policy allow project '{"kind":"sensitive-data","model":"deepseek/deepseek-v4.1-flash","role":"worker"}'
cxo policy deny project '{"model":"deepseek/deepseek-v4.1-flash","role":"reviewer"}'
cxo policy revoke global '{"provider":"deepseek"}'
cxo trust migrate
```

Una decisione `sensitive-data` vale per l’ID esatto e per il ruolo indicato, non per l’intero provider. Per esempio, un permesso `worker` per `deepseek/deepseek-v4.1-flash` non autorizza un altro modello DeepSeek, il ruolo `reviewer` o il ruolo `supervisor`. I dinieghi esatti prevalgono sulle regole legacy. `legacyProviders` copre tutti i modelli di quel provider per la sola fiducia sensibile, ma non una rotta esterna `openai/...`.

Lo stato è scritto con lock esclusivo, file temporaneo, rename atomico e rilettura di verifica. In caso di lock occupato l’errore è `POLICY_BUSY`, in caso di revisione cambiata `POLICY_CONFLICT`. Le revoche sono autorevoli anche se una configurazione o un backup dello stato policy vengono ripristinati e impediscono gli accessi successivi, senza revocare dati già trasferiti. Un progetto non può scrivere il proprio archivio tramite una configurazione importata. `cxo setup restore` non modifica fiducia, decisioni, revoche o consensi. Vedi [UX-POLICY.md](../UX-POLICY.md) e [Riferimento CLI](riferimento-cli.md#policy-fiducia-e-revoche).

## 6. Cosa resta sotto il controllo dell'host

Il filtro del plugin controlla gli ID che il motore propone. Non controlla ciò che fa Codex del resto: un proxy personalizzato, una chat già aperta, gli strumenti e il traffico di rete restano sotto il controllo dell'host. Con soli modelli OpenAI il launcher CLI aggiunge `model_provider = "openai"` al profilo, così la sessione parte dal provider OpenAI; per lavori riservati verifica comunque endpoint e provider effettivi prima di aprire il progetto.

La CLI blocca un supervisore non attendibile per il lavoro sensibile. La chat riceve il messaggio prima della skill. Verifica `trust status`, `status -s` e l’endpoint effettivo prima di inviare dati. [Esempio con provider aziendale](../examples/README.md#esempio-con-un-provider-aziendale).
