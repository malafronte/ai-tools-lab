# Scenari di configurazione

**Profilo** e **preset** rispondono a due esigenze diverse. Il profilo determina come vengono scelti i modelli per ogni incarico. Il preset applica più impostazioni insieme e può includere un profilo. Per esempio, `openai-only` e `daily` usano entrambi **Adaptive**, ma solo il secondo prevede anche worker esterni. **Smart Delegation** decide quando delegare e si può configurare separatamente.

> @Codex Orchestrator confronta il mio setup con i preset compatibili. Dimmi se basta cambiare profilo. Per ora mostra solo le differenze.

[Guida in chat e conferma delle modifiche](../GUIDA-IN-CHAT.md)

Questa guida raccoglie cinque scenari concreti per adattare `codex-orchestrator` (`cxo`) al tuo abbonamento o al tuo provider. Ogni scenario si usa allo stesso modo in chat, rivolgendoti a `@Codex Orchestrator`, oppure da terminale con `cxo`.

Due regole valgono per tutti gli scenari:

- **Solo OpenAI funziona senza Codex Router.** Per ogni provider non OpenAI serve Codex Router configurato con il servizio che vuoi usare. Consulta [permessi e blocchi](../QUICKSTART.md#permessi-e-blocchi).
- **Il supervisore effettivo è sempre il modello della chat.** I preset principali usano `supervisor: "follow-chat"`, quindi a coordinare è il modello con cui hai aperto la chat. Il campo `recommendedSupervisor` è soltanto un consiglio informativo e non autorizza alcun modello. Per un supervisore esterno serve un consenso separato al contesto.

## Tabella decisionale rapida

| Il tuo caso | Scenario | Preset consigliato | Codex Router | Dati ammessi di fabbrica |
| --- | --- | --- | --- | --- |
| Hai solo l'abbonamento OpenAI | 1 · Solo OpenAI | `openai-only` | No | Tutto resta su OpenAI |
| OpenAI più una chiave API DeepSeek | 2 · OpenAI + API dirette DeepSeek | `daily` o `flash-first` | Sì | Pubblico e codice interno ordinario |
| Hai un abbonamento OpenCode Go | 3 · OpenCode Go | `hybrid-go` o `external-only-go` | Sì | Pubblico; il supervisore esterno richiede un consenso separato |
| Hai una chiave OpenRouter | 4 · OpenRouter | `flash-first-openrouter`, `astra-first-openrouter`, `deepseek-openrouter-public` | Sì | Dipende dal preset: solo pubblico oppure anche interno |
| Usi un altro provider o un modello non in catalogo | 5 · Altro provider esterno | modello personale | Sì | Pubblico e, dopo autorizzazione, privato |

Le etichette umane che userai in chat e nei comandi significano:

| Etichetta | Significato |
| --- | --- |
| `public` | Materiale pubblico, condivisibile senza rischi. |
| `private` | Codice interno ordinario del progetto. |
| `sensitive` | Dati riservati: richiedono provider attendibili. |
| `trivial` · `simple` · `moderate` · `complex` | Quanto è difficile il compito. |
| `low` · `medium` · `high` | Quanta incertezza resta da chiarire. |

I valori numerici storici restano validi (`0`–`2` per rischio e incertezza, `0`–`3` per la complessità). I dettagli sono in [configurazione](configurazione.md) e in [permessi e blocchi](../QUICKSTART.md#permessi-e-blocchi).

## Scenario 1 · Solo abbonamento OpenAI

**Quando.** Vuoi restare solo su OpenAI, senza Codex Router e senza chiavi esterne.

**Come risparmiare.** Il profilo **Adaptive** dosa complessità, rischio e incertezza: le attività semplici vanno a un modello leggero (Luna), quelle complesse salgono ai modelli più capaci (Sol e Astra). Non devi scegliere nulla a mano.

**In chat:**

> @Codex Orchestrator configura questo progetto in Solo OpenAI e mostrami la scala dei modelli. Non avviare deleghe.

**Da terminale:**

```sh
cxo setup verify
cxo setup apply project openai-only --dry-run
cxo setup apply project openai-only
cxo status
```

**Verifica il dosaggio automatico.** Le due simulazioni seguenti non invocano alcun modello:

```sh
cxo plan docs trivial public low documentation    # parte da un modello leggero
cxo plan develop complex private medium coding    # sale ai modelli più capaci
```

Il primo piano resta sui modelli leggeri, il secondo sale verso Sol e Astra. I costi mostrati sono pesi relativi per confrontare le alternative, non una fattura.

## Scenario 2 · OpenAI + API dirette DeepSeek

**Quando.** Hai l'abbonamento OpenAI e una chiave API di DeepSeek. Il modello di riferimento qualità/prezzo è `deepseek/deepseek-v4.1-flash`: lavora bene sul codice ordinario e libera la quota OpenAI per il coordinamento.

**Serve Codex Router** configurato con il provider DeepSeek. Dopo l'importazione autorizza il modello fino al codice privato ordinario:

```sh
cxo trust allow deepseek/deepseek-v4.1-flash --up-to private
```

**Quale preset scegliere.**

- `daily` è il preset quotidiano: Flash copre i livelli L0–L4, Astra resta su L5–L7 e Smart Delegation è attiva.
- `flash-first` riserva tutti i ruoli worker a DeepSeek Flash e lascia alla chat il coordinamento.

**In chat:**

> @Codex Orchestrator passa a daily e autorizza DeepSeek Flash fino a private. Non avviare deleghe.

**Da terminale:**

```sh
cxo setup apply project daily --dry-run
cxo setup apply project daily
cxo trust allow deepseek/deepseek-v4.1-flash --up-to private
cxo trust status
cxo plan develop simple private low feature
```

Per la variante che affida tutto a Flash, sostituisci `daily` con `flash-first` in entrambi i comandi `setup`. Il riferimento resta `deepseek/deepseek-v4.1-flash`.

## Scenario 3 · OpenCode Go

**Quando.** Hai un abbonamento OpenCode Go e vuoi usare `opencode-go/deepseek-v4.1-flash` come modello di riferimento qualità/prezzo, come worker e, se lo desideri, come supervisore esterno.

**Quale preset scegliere.**

- `hybrid-go` usa DeepSeek Flash come supervisore esterno e delega a Flash i livelli leggeri, mantenendo i recuperi OpenAI sui livelli alti.
- `external-only-go` usa esclusivamente modelli esterni autorizzati, anche dopo errori o indisponibilità.

**In chat:**

> @Codex Orchestrator applica hybrid-go con OpenCode Go. Prima di usare il supervisore esterno chiedimi il consenso.

**Da terminale:**

```sh
cxo setup apply project hybrid-go --dry-run
cxo setup apply project hybrid-go
cxo model add opencode-go/deepseek-v4.1-flash low,high,max   # solo se manca dal catalogo
cxo trust allow opencode-go/deepseek-v4.1-flash --up-to private
cxo status
```

Se usi un **supervisore esterno**, il consenso al contesto è separato dall'autorizzazione dei worker e va concesso con un comando esplicito:

```sh
cxo supervisor approve opencode-go/deepseek-v4.1-flash --allow-context
```

Controlla che `blockedReason` sia `null` prima di aprire la chat. Per un supervisore esterno apri una nuova chat con quel modello oppure usa il launcher. Una chat già aperta mantiene il proprio modello.

## Scenario 4 · OpenRouter

**Quando.** Accedi a DeepSeek tramite una chiave OpenRouter. L'ID usato dai preset è `openrouter/deepseek-v4.1-flash-1214`.

**Come scegliere in base ai dati `public`/`private`:**

| Preset | Dati ammessi | A cosa serve |
| --- | --- | --- |
| `deepseek-openrouter-public` | Solo materiale pubblico (rischio 0) | Prova prudente: mai codice interno su OpenRouter |
| `flash-first-openrouter` | Pubblico e codice interno ordinario | Flash esegue, la chat coordina, recupero su Astra |
| `astra-first-openrouter` | Pubblico e codice interno ordinario | Astra coordina e verifica, Flash copre i livelli leggeri |

**In chat:**

> @Codex Orchestrator passa a flash-first-openrouter. È codice interno condivisibile, quindi autorizza DeepSeek fino a private.

**Da terminale:**

```sh
cxo setup apply project flash-first-openrouter --dry-run
cxo setup apply project flash-first-openrouter
cxo trust allow openrouter/deepseek-v4.1-flash-1214 --up-to private
cxo trust status
cxo plan develop simple private low feature
```

Se il materiale è soltanto pubblico, preferisci `deepseek-openrouter-public`: autorizza un solo ID a rischio 0 e non trasmette mai codice interno. Verifica che la sessione esponga l'ID OpenRouter ai **subagenti** con gli effort `low`, `high` e `max`: la presenza nel selettore della chat non lo garantisce.

## Scenario 5 · Altro provider esterno o modello custom

**Quando.** Usi un provider diverso da quelli degli scenari precedenti oppure un modello non presente nel catalogo integrato.

Registrare un modello **non** lo autorizza: sono due passaggi distinti. L'ID deve essere esattamente quello disponibile nella sessione, nel formato `provider/modello`.

**In chat:**

> @Codex Orchestrator registra il modello `provider/modello` con gli effort low, high e max, poi autorizzalo fino a private. Se lo usi come supervisore esterno, chiedimi il consenso al contesto.

**Da terminale:**

```sh
cxo model add <provider/modello> low,high,max      # registra nel catalogo globale
cxo trust allow <provider/modello> --up-to private # autorizza fino al codice interno ordinario
cxo trust status
```

Se il modello diventa il **supervisore esterno**, aggiungi il consenso separato:

```sh
cxo supervisor approve <provider/modello> --allow-context
```

Non inserire mai chiavi API, endpoint o indirizzi nel catalogo: il plugin non gestisce credenziali né routing. Per i dettagli su registrazione, sostituzione e autorizzazione consulta [provider esterni](provider-esterni.md) e [configurazione](configurazione.md).

## Come passare da uno scenario all'altro senza perdere i consensi

Puoi cambiare preset in qualsiasi momento. L'operazione è sicura perché `setup apply` **non** scrive fiducia, revoche, decisioni di policy, approvazioni dei worker o consenso al supervisore: quei dati vivono in archivi separati, fuori dal progetto.

Procedi sempre con un'anteprima, poi applica:

```sh
cxo setup apply project <preset> --dry-run
cxo setup apply project <preset>
cxo setup current
cxo trust status
```

Punti da ricordare:

- **Le revoche restano valide.** Le revoche sono append-only e autorevoli anche dopo un ripristino della configurazione: cambiare preset non le cancella.
- **Un cambio di routing revoca le attivazioni Smart di sessione** dell'ambito, che puoi riconcedere quando vuoi.
- **La fiducia dei provider è legata al percorso reale del progetto.** Se sposti o cloni la cartella, verifica `cxo trust status` prima di inviare dati.
- Per tornare all'eredità globale usa `cxo setup reset project --dry-run`, poi `cxo setup reset project`.

Per il contratto completo di anteprima, impronta e ripristino consulta [configurazione](configurazione.md#10-servizio-di-setup-guidato-e-ripristino) e [UX-SETUP.md](../UX-SETUP.md). Per l'elenco dei preset disponibili usa `cxo setup presets` e `cxo setup list`.
