# Esempi per Automatic Review Loop

Questa cartella raccoglie frammenti e testi di esempio per la review automatica di Codex Orchestrator. Sono dati sintetici e non abilitano alcun provider. Gli esempi di review restano separati dal catalogo dei setup descritto in [README degli esempi](../README.md).

La guida completa è [Automatic Review Loop](../../docs/automatic-review-loop.md). Per capire in quali casi usarlo leggi [Quick start](../../QUICKSTART.md#review-automatica-la-richiesta-iniziale).

| File | Contenuto |
| --- | --- |
| [`prompt.md`](prompt.md) | Prompt target, risposta iniziale attesa, varianti obbligatorie e prompt per i ruoli |
| [`global.json`](global.json) | Frammento di override globale con i valori standard per attivare la review automatica |
| [`project-extended.json`](project-extended.json) | Override di progetto per un lavoro complesso, con più round e più passaggi |
| [`audit.json`](audit.json) | Override di progetto in sola lettura, con un solo round e senza correzioni |
| [`AGENTS.global.md`](AGENTS.global.md) | Istruzioni facoltative da integrare in `$CODEX_HOME/AGENTS.md` |
| [`AGENTS.project.md`](AGENTS.project.md) | Istruzioni facoltative da integrare in `AGENTS.md` del progetto |
| [`scenario-sei-round.md`](scenario-sei-round.md) | Esempio sintetico di campagna con sei round, ritardi della review e regressione |
| [`report-finale.md`](report-finale.md) | Report finali sintetici per una campagna accettata e una incompleta |

## Come applicare i frammenti

I tre file JSON sono override parziali del blocco `reviewLoop`. Non sono file completi di configurazione e non vanno copiati sopra `.orchestrator/config.json` o `$CODEX_HOME/orchestrator/config.json`, perché ciò eliminerebbe gli altri override già presenti. Il comando `cxo import` sostituisce l’intero file dell’ambito. Usalo solo dopo aver unito il frammento alla copia esistente e averne verificato il contenuto.

Il modo più sicuro consiste nel cambiare soltanto le chiavi interessate. Apri un terminale nella radice del progetto, leggi prima lo stato e applica i valori con `set`. I comandi seguenti riproducono [`global.json`](global.json).

```text
cxo status
cxo set global reviewLoop.enabled true
cxo set global reviewLoop.maxRounds 5
cxo set global reviewLoop.maxFixPasses 4
cxo set global reviewLoop.maxFixAttemptsPerFinding 4
```

Per applicare [`project-extended.json`](project-extended.json) solo a questo progetto:

```text
cxo set project reviewLoop.maxRounds 8
cxo set project reviewLoop.maxFixPasses 7
cxo set project reviewLoop.maxFixAttemptsPerFinding 5
cxo set project reviewLoop.maxStalledRounds 2
cxo set project reviewLoop.maxWorkerStarts 60
```

Per un audit persistente in sola lettura usa [`audit.json`](audit.json) come riferimento e imposta le stesse chiavi. Dopo un audit puoi rimuovere gli override con `cxo unset project reviewLoop.autoFix`, `cxo unset project reviewLoop.maxRounds` e `cxo unset project reviewLoop.maxFixPasses`.

Per limitare una singola campagna senza cambiare i file persistenti puoi passare a `review-loop plan` o `review-loop start` il blocco interno del JSON. Per esempio:

```text
cxo review-loop plan C17 --criteria=AC-01,AC-02 --audit --override='{"autoFix":false,"maxRounds":1,"maxFixPasses":0}'
```

Con `global.json`, `project-extended.json` e `audit.json` i comandi `set` sono i più sicuri. Se preferisci modificare i file a mano, conserva ogni chiave esistente, salva una copia prima della modifica e verifica con `cxo show` e `cxo status`. Per ripristinare un valore precedente usa `cxo unset` oppure riapplica il valore salvato.

## Prima di iniziare

- La review automatica è disattivata nei valori di fabbrica. Non modificare la configurazione persistente se l’utente ha chiesto soltanto un audit o una prova singola.
- Un setup come [Flash First](../flash-first.json), [Astra First](../astra-first.json) o [Solo OpenAI](../openai-only.json) decide modelli e provider. Questi esempi `review-loop` non cambiano quel catalogo e non concedono autorizzazioni esterne.
- Con Flash First attivo, `flashWorkersOnly` limita i worker a DeepSeek Flash e `flashReviewLimit` riduce la campagna a due round. Un `--override` non può ampliare quei limiti. Il piano espone le riduzioni effettive.
- Le prove e i riferimenti sono relativi al progetto. Non inserire percorsi personali, prompt, segreti o output di sessioni reali.
- La CLI non avvia worker, non effettua commit o push e non chiama la rete. Il supervisore o l’agente host effettua le deleghe solo quando la risposta contiene `delegate: true`.

[Guida completa](../../docs/automatic-review-loop.md) · [Prompt e ruoli](prompt.md) · [Report finale](report-finale.md)
