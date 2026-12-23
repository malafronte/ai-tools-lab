# Quick start · Primi passi con Codex Orchestrator

Tre passi per passare dall'installazione al lavoro orchestrato, in chat o da terminale. In chat ti rivolgi a `@Codex Orchestrator`; da terminale usi `cxo`.

## Un nuovo progetto in tre passi

### Passo 1 · Installa e verifica

Apri il terminale nella cartella del pacchetto che contiene `install.mjs`, esegui l'installer e poi controlla lo stato dalla radice del progetto da configurare.

```sh
node ./install.mjs
cxo status
```

L'installazione è una sola per ambiente: ogni progetto aperto con lo stesso `CODEX_HOME` eredita le impostazioni globali, salvo override locali. Se `cxo` non è riconosciuto, riapri il terminale oppure richiama il comando `codex-orchestrator`.

### Passo 2 · Scegli come lavorare

Puoi configurare tutto in chat con `@Codex Orchestrator`, oppure da terminale con `cxo setup`. In entrambi i casi decidi soltanto **dove lavorano i worker** e **quale livello di dati** possono trattare.

Vuoi adattare subito `cxo` al tuo caso? Segui **[docs/scenari-di-configurazione.md](docs/scenari-di-configurazione.md)** per Solo OpenAI, API dirette DeepSeek, OpenCode Go oppure OpenRouter, con ricette pronte per la chat e per la CLI.

In chat:

> @Codex Orchestrator configura questo progetto. Dimmi quali modelli sono disponibili e non avviare deleghe.

Da terminale:

```sh
cxo setup verify
cxo setup apply project daily
cxo setup current
```

Rispondi sempre con etichette in chiaro: indicano da dove parte il lavoro e quali dati puoi condividere.

| Etichetta | Significato |
|---|---|
| `public` | Materiale pubblico, condivisibile senza rischi. |
| `private` | Codice interno ordinario del progetto. |
| `sensitive` | Dati riservati: richiedono provider attendibili. |
| `trivial` · `simple` · `moderate` · `complex` | Quanto è difficile il compito. |
| `low` · `medium` · `high` | Quanta incertezza resta da chiarire. |

### Passo 3 · Lavora, segui l'avanzamento, verifica il risparmio

In chat descrivi il lavoro e lascia che il supervisore scelga i worker:

> @Codex Orchestrator usa il setup attivo per implementare [descrivi la modifica]. Suddividi il lavoro, esegui i test e riportami il risultato con modello ed effort osservati.

Per un piano di più ticket apri la dashboard e segui la vista **Lavoro in corso**, che mostra ticket, worker, worktree e stato in tempo reale:

```sh
cxo dashboard
cxo live --compact
cxo analytics savings --compact
```

Lo stesso comando `--compact` produce una lettura essenziale, comoda per seguire il lavoro senza riempire il terminale. Il risparmio è confrontato con una base di riferimento nelle tre modalità **Solo OpenAI**, **Ibrida** e **Solo Esterni**; i valori di costo sono stime, non una fattura.

Per fermare o riprendere il lavoro aperto puoi chiedere in chat di sospendere la campagna e riportare stato, prove mancanti e prossima azione sicura.

## Permessi e blocchi

**Solo OpenAI** funziona senza Codex Router. **Per i provider non OpenAI occorre Codex Router** configurato con il servizio che vuoi usare. Di fabbrica i dati `sensitive` restano su OpenAI; il consenso ai dati sensibili è separato dall'autorizzazione dei worker e dal consenso al supervisore esterno. Per autorizzare un provider esterno fino a un certo livello:

```sh
cxo trust status
cxo trust allow deepseek --up-to private
```

## Review automatica: la richiesta iniziale

Con il progetto aperto, incolla questo prompt in chat:

> @Codex Orchestrator implementa questo progetto con review automatica e correzioni fino alla convergenza.

Il supervisore prepara criteri e piano, coordina lo sviluppo, affida la review a un revisore indipendente e ripete la verifica solo su prove concrete. La guida completa è in [AUTOMATIC-REVIEW-LOOP.md](AUTOMATIC-REVIEW-LOOP.md).
