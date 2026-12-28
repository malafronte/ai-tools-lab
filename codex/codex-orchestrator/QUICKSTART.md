# Quick start · Primi passi con Codex Orchestrator

> **Dopo la prima installazione e ogni aggiornamento**, controlla **Settings → Hooks → codex-orchestrator → UserPromptSubmit** in Codex oppure digita `/hooks` nella CLI. Se Codex richiede una revisione, verifica `node "${PLUGIN_ROOT}/cli.mjs" hook` e scegli **Trust** solo se riconosci il comando. Un aggiornamento dello script può richiedere una nuova approvazione. Senza trust manca il promemoria automatico anche con consenso Smart permanente. La CLI resta utilizzabile. [Guida ufficiale agli hook](https://developers.openai.com/codex/hooks).

Controlla `hookTrust` con `cxo setup verify` o `cxo smart doctor`. Nella dashboard apri **Impostazioni → Verifica di nuovo**. Se appare `unknown`, verifica direttamente in Codex prima di considerare attiva l’automazione.

Tre passi per passare dall'installazione al lavoro orchestrato, in chat o da terminale. In chat ti rivolgi a `@Codex Orchestrator`; da terminale usi `cxo`.

**Profilo** e **preset** rispondono a due esigenze diverse. Il profilo determina come vengono scelti i modelli per ogni incarico. Il preset applica più impostazioni insieme e può includere un profilo. Per esempio, `openai-only` e `daily` usano entrambi **Adaptive**, ma solo il secondo prevede anche worker esterni. **Smart Delegation** decide quando delegare e si può configurare separatamente.

[Segui il dialogo guidato](GUIDA-IN-CHAT.md) oppure procedi con i tre passi qui sotto.

## Un nuovo progetto in tre passi

### Passo 1 · Installa e verifica

In Codex, dalla cartella del pacchetto, puoi chiedere «Installa Codex Orchestrator con l’installer locale e verifica che sia attivo». Dopo l’installazione apri una nuova chat nel progetto.

Se preferisci i comandi, apri il terminale nella cartella del pacchetto che contiene `install.mjs`, esegui l'installer e poi controlla lo stato dalla radice del progetto da configurare.

```sh
node ./install.mjs
cxo status
```

L'installazione è una sola per ambiente: ogni progetto aperto con lo stesso `CODEX_HOME` eredita le impostazioni globali, salvo override locali. Se `cxo` non è riconosciuto, riapri il terminale oppure richiama il comando `codex-orchestrator`.

### Passo 2 · Scegli come lavorare

> @Codex Orchestrator guidami nel setup. Voglio usare Solo OpenAI per tutti i progetti. Per ora mostrami l’anteprima.

Se vuoi che coordini il modello della chat, scegli **OpenAI Only**. Controlla il confronto con le impostazioni attuali e conferma l’anteprima per salvare. Per cambiare unicamente il profilo chiedi invece «Usa Adaptive solo in questo progetto e mantieni i provider configurati».

Da terminale puoi preparare la stessa anteprima globale e poi applicarla sostituendo `IMPRONTA` con il valore ottenuto.

```sh
cxo setup verify
cxo setup prepare --scope global --preset openai-only
cxo setup apply --scope global --preset openai-only --fingerprint IMPRONTA --confirm
cxo setup verify
```

**Vuoi che l’agente valuti ogni richiesta?** Chiedi «Guidami nella configurazione di Smart Delegation automatica». Dopo aver confermato le impostazioni, scegli [ambito e durata del consenso](GUIDA-IN-CHAT.md#attivare-smart-delegation). Controlla il risultato con `cxo smart status`.

Se usi provider esterni, l’agente ti chiede anche quali dati possono ricevere. Queste sono le etichette che puoi incontrare.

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
