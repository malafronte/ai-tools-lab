# Riferimento CLI (`cxo` v4.0)

Senza argomenti, `cxo` esegue `cxo status`. Per l’aiuto generale usa `cxo help`, `cxo --help` o `cxo -h`. L’installazione genera anche il launcher `codex-orchestrator`, che espone gli stessi comandi e flag di `cxo`. Le famiglie che offrono un aiuto proprio lo indicano nelle sezioni dedicate.

`--compact` si può usare in qualsiasi posizione, anche prima del comando. `CXO_COMPACT=1` e `CXO_COMPACT=true` hanno lo stesso effetto. La modalità compatta si applica ai risultati JSON formattati da `cxo`, con l’eccezione di `hook`, che usa sempre il formato ordinario. Le esportazioni scritte direttamente su file o su stdout usano il formato richiesto.

Negli esempi, le parentesi quadre indicano argomenti facoltativi, quelle tonde raggruppano le alternative obbligatorie e la barra verticale separa le alternative. I flag booleani si passano da soli, per esempio `--project` per scegliere lo scope di configurazione.

`CXO_DEBUG=1` include lo stack negli errori su stderr. `hook` restituisce un oggetto JSON vuoto in caso di errore.

## Stato e configurazione

| Comando | Scopo |
| --- | --- |
| `cxo status` | Mostra preset attivo, fasce configurate, `enabled`, `maxDepth`, `parallel` e `hookStatus`. |
| `cxo on [--project]` / `cxo off [--project]` | Attiva o disattiva l’orchestrazione. Lo scope predefinito è globale. |
| `cxo preset [list]` | Elenca i preset inclusi (`openai`, `hybrid`, `external`) e mostra quello corrente. |
| `cxo preset use NOME [--project]` | Applica un preset. Con `--project` scrive in `.orchestrator/config.json`, altrimenti usa la configurazione globale. |
| `cxo preset set FASCIA MODELLO EFFORT [--project]` | Modifica una fascia nello scope scelto e imposta `preset: "custom"`. |
| `cxo hook` | Legge da stdin l’evento `UserPromptSubmit` e restituisce il contesto dell’hook in sola lettura. |

Le fasce per `preset set` sono `fast`, `standard`, `strong` ed `escalation`. I valori di effort sono `low`, `medium`, `high`, `xhigh`, `max` e `ultra`.

## Alias di compatibilità

Gli alias per gli esempi storici di `multi-agents` sono disponibili sotto `cxo setup`. Senza sottocomando, `setup` esegue `verify`.

| Alias | Equivalente v4 |
| --- | --- |
| `cxo setup verify` | Restituisce JSON ed esce con codice 0 per un hook corrente autorizzato o gestito, 1 se la verifica fallisce o è inconcludente. `cxo status` mostra gli stessi avvisi e resta utilizzabile. |
| `cxo setup current` | `cxo status` |
| `cxo setup list` | `cxo preset list` |
| `cxo setup apply [global\|project] NOME [--dry-run]` | Applica il preset nello scope indicato, con `global` come predefinito. `--dry-run` mostra la configurazione risultante e il percorso di destinazione. |

Sia `preset use` sia `setup apply` accettano questi alias dei preset 3.x.

| Preset | Alias |
| --- | --- |
| `openai` | `openai-only`, `astra-only` |
| `hybrid` | `daily`, `flash-first`, `flash-first-openrouter`, `astra-first`, `astra-first-openrouter`, `hybrid-azienda`, `hybrid-go` |
| `external` | `external-only-go`, `deepseek-only`, `deepseek-api-public`, `deepseek-openrouter-public`, `go-deepseek`, `go-glm-kimi`, `free-public` |

## Routing

```text
cxo route RUOLO [low|medium|high] [--chat-model=MODELLO] [--chat-effort=EFFORT] [--available=MODELLI] [--fresh] [--parallel] [--escalate]
```

`route` restituisce una decisione `direct` o `delegate` in sola lettura. I ruoli sono `explore`, `docs`, `test`, `develop`, `debug`, `review` e `coordinator`. La complessità predefinita è `medium`. La chat invoca il comando per ciascuna parte candidata alla delega, dalla cartella del progetto. La delega parziale combina queste decisioni su parti diverse della stessa richiesta. Per esempio, la chat può svolgere lo sviluppo in `direct` e avviare in parallelo una verifica autonoma sulle guide con `delegate`.

`--chat-model`, `--chat-effort` e `--available` accettano sia `--nome=VALORE` sia `--nome VALORE`. Per `--available` il valore può essere una lista di modelli separati da virgole, un array JSON di modelli o un oggetto JSON che associa ciascun modello a un array di effort. Se nessun candidato è disponibile nella lista fornita, la chat prosegue con `direct`.

## Diagnostica dell’hook

`cxo setup verify` interroga Codex tramite `hooks/list`. Il campo `ok` indica se il comando dell’hook è quello previsto ed è autorizzato. Il campo `enabled` indica se CXO è attivo nella configurazione effettiva del progetto.

| `hookStatus` | Cosa fare |
| --- | --- |
| `trusted`, `managed` | Il comando è autorizzato dall’utente o gestito da Codex. Verifica anche `enabled`. |
| `untrusted`, `modified` | Apri **Settings → Hooks → codex-orchestrator → UserPromptSubmit** o `/hooks`. Controlla il comando e scegli **Trust** se lo riconosci. |
| `outdated` | Il comando punta a uno script diverso da `hooks/user-prompt-submit.mjs`. Aggiorna il plugin installato. |
| `disabled` | Riattiva l’hook nelle impostazioni di Codex. |
| `missing` | Verifica che il marketplace locale mostri il plugin installato e attivo. |
| `unknown` | La verifica è inconcludente. Controlla direttamente `/hooks` e la disponibilità di `codex` nel PATH. |

Per gli script usa il codice di uscita di `cxo setup verify` (0 o 1). Per consultare la configurazione usa `cxo status`. La diagnostica scrive gli avvisi su stderr e il JSON su stdout.

## Piani multi-ticket

```text
cxo plan-run validate (PLAN_ID | --file=PATH | --input=JSON)
cxo plan-run import (--input=TESTO | --file=PATH) [--format=json|markdown] [--plan-id=ID] [--autonomy=full-until-blocked] [--worktrees=auto|always|never] [--write]
cxo plan-run next PLAN_ID [--state=JSON | --state-file=PATH] [--capabilities=JSON]
cxo plan-run advance PLAN_ID (--report=JSON | --report-file=PATH) [--state=JSON | --state-file=PATH] [--capabilities=JSON] [--write-state]
```

- `validate` richiede una sola fonte. `PLAN_ID` identifica un piano salvato e `--input` contiene il JSON del piano.
- `import` richiede una sola fonte e usa `json` come formato predefinito. `--plan-id`, `--autonomy` e `--worktrees` si applicano all’importazione Markdown. `--write` salva il piano in `.orchestrator/plans/PLAN_ID.json`.
- `next` calcola la prossima ondata di ticket. `advance` richiede una sola fonte per il rapporto di fase e, con `--write-state`, salva lo stato in `.orchestrator/plans/PLAN_ID.state.json` quando l’avanzamento riesce.
- `next` e `advance` creano lo stato iniziale in assenza dei flag di stato. Se si passano entrambi, prevale `--state`. `--capabilities` accetta un oggetto JSON con i campi booleani `multiAgentV2` e `coordinatorCanSpawn`.

Le opzioni con valore richiedono `--nome=VALORE`. Il parser rifiuta opzioni sconosciute o duplicate. `cxo plan-run` senza sottocomando mostra l’aiuto, come `cxo plan-run help`, `cxo plan-run --help` e `cxo plan-run -h`.

## Worktree Git

```text
cxo worktree preflight
cxo worktree create TICKET [--base=REF] [--plan=NOME]
cxo worktree list
cxo worktree inspect ID
cxo worktree merge-check ID --into=BRANCH
cxo worktree merge ID --into=BRANCH --confirm
cxo worktree cleanup ID [--force]
cxo worktree recover
```

`worktree` gestisce worktree Git locali. `create` usa `HEAD` come base e `adhoc` come nome del piano se omessi. `merge-check` verifica il merge verso il branch indicato e `merge` richiede anche `--confirm`. `cleanup` rimuove un worktree già integrato o, con `--force`, anche uno ancora da integrare. Il branch resta disponibile.

`--base`, `--plan` e `--into` accettano anche la forma `--nome VALORE`. `--` termina la scansione delle opzioni di `worktree`. Il parser rifiuta opzioni sconosciute, duplicate o non ammesse per il sottocomando. Senza argomenti, oppure con un token `help`, `--help` o `-h` in qualsiasi posizione, `cxo worktree` mostra l’aiuto.

## Dashboard e analytics

```text
cxo dashboard [--no-open] [--port N]
cxo dashboard stop
cxo live [--project-root DIR]
```

`dashboard` avvia la dashboard locale dei risparmi e apre il browser salvo `--no-open`. `--port N` e `--port=N` sono equivalenti. La porta predefinita è `0`, che lascia scegliere una porta libera. `stop` va subito dopo `dashboard`. `cxo live` è un alias di `cxo analytics live`.

Senza sottocomando, `cxo analytics` esegue `status`. Per `analytics`, `dashboard` e `live`, i flag `--help` e `-h` negli argomenti mostrano l’aiuto di analytics. Le opzioni con valore accettano `--nome VALORE` e `--nome=VALORE`. L’aiuto integrato elenca anche `--json`, che il parser ignora. I risultati ordinari sono già in JSON.

| Comando | Opzioni e comportamento |
| --- | --- |
| `cxo analytics status` | Mostra lo stato della raccolta, del database e della dashboard. |
| `cxo analytics sync` | Sincronizza le fonti della raccolta. |
| `cxo analytics doctor` | Mostra i controlli diagnostici. |
| `cxo analytics enable` / `cxo analytics disable` | Riattiva o sospende la raccolta locale. |
| `cxo analytics summary` | `--project`, `--days N\|today`, `--category CAT`, `--baseline ID`. |
| `cxo analytics models` | `--project`, `--days N\|today`, `--category CAT`. |
| `cxo analytics savings` | `--project`, `--days N\|today`, `--category CAT`, `--baseline ID`, `--mode MODALITÀ`. |
| `cxo analytics live` | `--project-root DIR`. Mostra il lavoro in corso nel progetto selezionato. |
| `cxo analytics pricing [show]` | Mostra la configurazione dei prezzi. |
| `cxo analytics pricing sync-openrouter` | `--dry-run`. Recupera il listino di OpenRouter e lo salva localmente, oppure mostra l’esito previsto con `--dry-run`. |
| `cxo analytics recommendations` | `--project`, `--days N`, `--mode project\|global\|adaptive`. |
| `cxo analytics smart` | `--project [ID]`, `--days N\|today`, `--setup VERSIONE`, `--category CAT`, `--demo`, `--csv`, `--out FILE`. |
| `cxo analytics reviews` | Accetta i filtri elencati sotto. |
| `cxo analytics export [FORMATO]` | Esporta i dati. Formati e opzioni sono elencati sotto. |

Per i report generali, `--project` seleziona il progetto corrente. In Smart, `--project` da solo seleziona il progetto corrente e `--project ID` o `--project=ID` sceglie un progetto esplicito. `live` usa il progetto corrente quando `--project-root` è omesso.

Per `savings`, i valori di `--mode` sono `openai-only`, `hybrid`, `external-only` e `all` (predefinito), oltre alle modalità di simulazione `constant_tokens`, `historical_effort` e `per_verified_task`.

Il parser condiviso legge anche `--mode` per `summary`, `models` ed export generico, e `--baseline` per `models` ed export CSV generico. In questi report, i rispettivi valori non incidono sul risultato.

Per `smart`, il formato predefinito è JSON. `--csv` o un percorso `--out` con estensione `.csv` seleziona CSV. `--demo` usa dati dimostrativi e tralascia i filtri sui dati raccolti.

### Filtri delle revisioni

| Filtro | Opzioni |
| --- | --- |
| Progetto | `--project` per il progetto corrente oppure `--project-id ID`. |
| Periodo | `--days N` (intero da 1 a 3650), `--from DATA`, `--to DATA`. |
| Campagna e stato | `--campaign ID` o `--campaign-id ID`, `--state STATO` (valori ammessi: `draft`, `working`, `testing`, `reviewing`, `triage`, `fixing`, `final_check`, `paused`, `accepted`, `cancelled`, `incomplete`, `unknown`), `--severity P0\|P1\|P2\|P3`. |
| Esecuzione e thread | `--run-id ID`, `--thread-id ID`. |
| Dimensioni | `--role RUOLO`, `--category CAT`, `--provider PROVIDER`, `--model MODELLO`, `--effort EFFORT`. |
| Paginazione | `--page N`, `--page-size N`. I valori predefiniti sono pagina 1 e 25 risultati per pagina. |

### Formati di esportazione

`cxo analytics export` senza argomenti usa JSON. Per passare opzioni, indica sempre il formato subito dopo `export`, per esempio `cxo analytics export json --project`. Tutti i formati accettano `--out FILE`.

| Formato | Contenuto e opzioni |
| --- | --- |
| `json` (predefinito) | Esporta un oggetto JSON con `exportedAt`, `overview`, `savings`, `models`, `projects`, `chats` e `recommendations`, senza la sezione Smart. Accetta `--out FILE`, `--project` (booleano, per il progetto corrente), `--days N\|today`, `--category CAT` e `--baseline ID` (incide sui valori di risparmio; una baseline sconosciuta genera errore). `--mode` viene letto dal parser condiviso ma non incide sul risultato. Non interpreta `--project=ID` e ignora `--setup VERSIONE`; per la sezione Smart usa `smart.csv` o `smart.json`. |
| `csv`, `strategies.csv` | Esporta le strategie in CSV. Accetta `--project`, `--days N\|today` e `--category CAT`. |
| `models.csv`, `models` | Esporta le metriche dei modelli in CSV. Accetta `--project`, `--days N\|today` e `--category CAT`. |
| `chats.csv`, `chats` | Esporta le chat in CSV. Accetta `--out FILE`, `--project` (senza ID, per il progetto corrente), `--days N\|today` e `--category CAT`. `--baseline ID` modifica la colonna `savings_pct`; `--mode` viene letto dal parser condiviso ma non incide sul risultato. |
| `smart.csv`, `smart.json` | Accetta `--project [ID]`, `--days N\|today`, `--setup VERSIONE`, `--category CAT` e `--demo`. Con `--demo`, anche `--csv` o un percorso `--out` con estensione `.csv` può selezionare CSV. |
| `reviews.csv`, `review-findings.csv`, `reviews.json` | Accetta i filtri delle revisioni e include tutti i risultati filtrati anche quando si passano flag di paginazione. |

Il ramo di esportazione generico tratta un formato sconosciuto come CSV delle strategie.
