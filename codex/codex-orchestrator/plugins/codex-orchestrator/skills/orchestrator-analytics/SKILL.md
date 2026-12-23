---
name: orchestrator-analytics
description: "Risponde a «quanto ho risparmiato», «apri la dashboard», «analizza i consumi», «confronta modalità Solo OpenAI, Ibrida e Solo Esterni», «stato live», «a che ticket siamo arrivati», «quanti subagenti», «HELP H1/H2» con statistiche aggregate, copertura, costi equivalenti API e review automatica di Codex Orchestrator, senza leggere log grezzi o prompt privati."
---

# Analytics di Codex Orchestrator

Usa questa skill quando l'utente chiede un'analisi dell'utilizzo, delle performance dei modelli, del risparmio stimato o dell'efficienza dell'orchestrazione (ad esempio: «Analizza gli ultimi 30 giorni e dimmi se conviene continuare con Astra First oppure passare a Flash First»).

## Principi di sicurezza e privacy

- Interroga **esclusivamente** i comandi aggregati `analytics` della CLI (`cxo` o `node "<CLI>"`).
- **Non** leggere mai file di sessione grezzi (`sessions/*.jsonl`), database di Codex (`*.sqlite`), log (`router.log`), prompt o trascrizioni.
- La raccolta, le aggregazioni e le raccomandazioni statistiche della CLI sono deterministiche e richiedono **zero chiamate LLM aggiuntive**.
- Non modificare mai configurazioni, `providerPolicy`, `sensitive-trust`, consensi o limiti L6–L7 senza richiesta esplicita dell'utente.

## Review automatica, costi e feedback

- Per il riepilogo tecnico di una campagna usa i comandi in sola lettura `review-loop status ID`, `review-loop next ID --available=<JSON>` e `review-loop report ID`. `report` espone stato, round, difetti, tentativi, copertura, avvii e costi registrati. Non equivale a una valutazione dell'utente e non va registrato come feedback diretto o implicito.
- I report del revisore, i messaggi tra worker e supervisore, le correzioni riuscite e i difetti rilevati sono dimensioni tecniche distinte. Non trasformare un report automatico, un messaggio di servizio o il silenzio in un voto dell'utente. Usa `orchestrator-feedback` solo per parole dell'utente o per una richiesta esplicita di memorizzare un voto.
- Per gli aggregati della review automatica usa `analytics reviews [--project] [--days N] [--campaign ID] [--state STATE] [--severity P1] [--page N] [--page-size N] [--json]` e, per l'esportazione, `analytics export reviews.csv|review-findings.csv|reviews.json [--project] [--days N] [--out FILE]`. Verifica sempre `analytics --help` e usa soltanto sottocomandi e opzioni presenti. Il dettaglio non aggregato di una campagna si legge con `review-loop report ID`.
- CLI, API e dashboard condividono lo schema versionato `schemaVersion: 1` con `total`, `page`, `pageSize`, `kpis` e `campaigns`. Gli endpoint sono `GET /api/reviews`, `GET /api/reviews/:id`, `GET /api/export/reviews.csv`, `GET /api/export/review-findings.csv`, `GET /api/export/reviews.json` e `GET /api/demo`. In demo il campo `reviews` usa lo stesso serializzatore e `demo: true` segnala dati sintetici non scritti in SQLite. `reviews.csv` ha una riga per campagna e valuta; `review-findings.csv` una riga per difetto e non duplica token o importi.
- Per l'assistenza H1/H2 usa la stessa vista canonica: `analytics assistance summary [--from ISO] [--to ISO] [--project KEY] [--model ID] [--role RUOLO] [--setup VERSION] [--h H1|H2|H3|other] [--reason MOTIVO] [--supervisor REF] [--json]`, `analytics assistance requests [stessi filtri] [--json]`, `analytics assistance demo --json` e `analytics assistance export requests.csv|summary.csv|json|portable.json`. Per «Quante H2 hanno ricevuto risposta?» esegui `analytics assistance summary --h H2 --json` e cita `summary.replies.H2` su `summary.requests.H2`, poi `summary.successAfter.H2.display`. Distingui risposta, consegna confermata e successo. `--from` e `--to` sono ISO UTC con fine esclusa: questo sottocomando non accetta uno storico `--days`. API e dashboard usano `GET /api/ux/assistance` e gli stessi filtri; la demo espone `/api/ux/demo` con `demo: true`.
- Mantieni separati costo misurato, stimato e sconosciuto. Un costo mancante o una valuta non comparabile resta `N/D` e non diventa zero. Non convertire automaticamente EUR e USD e non usare un costo noto per riempire un dato ignoto. Con `analytics` disabilitata o un progetto escluso non riattivare la raccolta: i limiti locali di round, tempo e avvii del ciclo restano operativi.
- La raccolta, la retention e la cancellazione degli eventi `review-loop` seguono le impostazioni e le esclusioni di `analytics`. Non forzare `sync` globale, `enable` o modifiche alle retention senza richiesta esplicita. Non aggirare un purge o un'esclusione leggendo direttamente file di sessione, database o log.
- Gli [esempi review-loop](../../../../examples/review-loop/README.md) e la guida collegata descrivono schema JSON, CSV, API e demo senza aggiungere chiamate LLM.

## Risparmio e stato live «Lavoro in corso»

- Per il confronto economico tra modalità usa `cxo analytics savings [--mode openai-only|hybrid|external-only|all] [--baseline CHIAVE] [--days N] [--compact] [--json]`: risponde a «quanto ho risparmiato» e a «confronta modalità Solo OpenAI, Ibrida e Solo Esterni».
- Per lo stato live del lavoro usa `cxo analytics live [--project-root DIR] [--compact] [--json]` e l'alias `cxo live`: mostra ticket e fasi del piano corrente, subagenti invocati per ruolo/modello/effort, worktree attivi e richieste `HELP H1` o `H2` aperte, senza dati sensibili. Gli stessi dati sono esposti da `GET /api/live` e dagli eventi incrementali `live_update` via SSE `GET /api/events`.

## Flusso consigliato

Risolvi `CLI` come percorso assoluto di `../../cli.mjs` rispetto a questa skill (oppure usa `cxo` se disponibile nella shell).

1. Verifica stato delle fonti e copertura:
   ```text
   node "<CLI>" analytics status --json
   ```
2. Leggi il riepilogo del periodo richiesto (es. ultimi 30 giorni):
   ```text
   node "<CLI>" analytics summary --days 30 --json
   ```
3. Per confronti per modello ed effort o per categoria:
   ```text
   node "<CLI>" analytics models --days 30 --json
   ```
4. Per confronto economico rispetto a un riferimento:
   ```text
   node "<CLI>" analytics savings --baseline astra-medium --days 30 --json
   ```
5. Per suggerimenti statistici locali e casi con campione insufficiente:
   ```text
   node "<CLI>" analytics recommendations --days 30 --json
   ```

## Come rispondere all'utente

- Cita sempre la **copertura** delle attribuzioni (eventi attribuiti / osservati, quota con prezzi configurati, fonti attive).
- Distingui sempre:
  - **addebiti osservati**, **costo riportato dal provider**, **equivalente API** da listino e **sconto cache** (separato dal risparmio di orchestrazione);
  - **canone fisso** di abbonamento (un minor consumo equivalente non riduce il canone già pagato);
  - **dati reali** vs **stime/ipotesi** (`N/D` quando un denominatore è zero o manca un listino).
- Evita conclusioni forti su modelli o categorie con campioni inferiori alla soglia minima.
- Per consultare i grafici interattivi, suggerisci `cxo dashboard` (o `cxo dashboard stop` per arrestare il server locale).
