---
name: analytics
description: "Alias legacy di compatibilità: rimanda a orchestrator-analytics per statistiche aggregate, risparmio e Smart Delegation; non compete nei trigger semantici."
---

# Analytics e Smart Delegation

> **Alias legacy di compatibilità.** Questa skill esiste solo per retrocompatibilità e rimanda a **`orchestrator-analytics`**, la skill canonica per statistiche, risparmio, stato live e Smart Delegation. Non compete nei trigger semantici: quando la richiesta riguarda analisi, risparmio, dashboard o stato live, instrada a `orchestrator-analytics`. Il contenuto Smart Delegation qui sotto resta valido.

Usa questa skill quando l'utente chiede metriche aggregate, copertura, costi equivalenti o una lettura delle decisioni Smart Delegation.

## Fonti e privacy

- Leggi solo aggregati attraverso i comandi `analytics` e gli endpoint locali protetti. Non aprire direttamente sessioni, trascrizioni, database o registri router.
- La fonte Smart è opt-in (`sources.smart: false` per impostazione predefinita). Non abilitarla, riattivare la raccolta o forzare una sincronizzazione senza richiesta esplicita.
- Se la raccolta è disabilitata o la fonte Smart è spenta, dichiara il dato mancante e spiega che la demo è disponibile esplicitamente. Non trasformare un valore assente in zero.
- Non inviare dati a servizi remoti e non esportare identificativi reali, prompt, percorsi o contenuti delle conversazioni.

## Comandi

Risolvi `CLI` come `cli.mjs` del plugin oppure usa `cxo` se disponibile.

```text
node "<CLI>" analytics smart [--project [ID]] [--days 30] [--setup VERSION] [--category CAT] [--json]
node "<CLI>" analytics export smart.csv [stessi filtri] [--out FILE]
node "<CLI>" analytics export smart.json [stessi filtri] [--out FILE]
node "<CLI>" analytics smart --demo [--csv]
```

`--project` senza ID usa il progetto corrente. Preferisci `--days 30` come intervallo abituale e passa filtro progetto, setup e categoria identici tra CLI e HTTP.

## API locale

- `GET /api/analytics/smart?project=ID&days=30&setup=VERSION&category=CAT` restituisce una `AnalyticsProjection` JSON.
- `GET /api/export/smart.csv` e `GET /api/export/smart.json` accettano gli stessi filtri e restano in sola lettura.
- `GET /api/demo` include la proprietà `smart` costruita da dati sintetici deterministici, senza leggere o modificare il database reale.

Gli endpoint conservano i controlli locali su Host e Origin. Non aggirare queste protezioni. Le esportazioni CSV usano l'ordine canonico `SMART_EXPORT_COLUMNS`, una riga per decisione e la protezione contro le formule.

## Assistenza H1/H2

Usa gli stessi principi di privacy e la vista canonica condivisa fra CLI, API, dashboard ed export. I comandi disponibili sono:

```text
node "<CLI>" analytics assistance status --json
node "<CLI>" analytics assistance summary [--from ISO] [--to ISO] [--project KEY] [--model ID] [--role RUOLO] [--setup VERSION] [--h H1|H2|H3|other] [--reason MOTIVO] [--supervisor REF] [--json]
node "<CLI>" analytics assistance requests [stessi filtri] [--json]
node "<CLI>" analytics assistance summary --demo --json
node "<CLI>" analytics assistance export requests.csv|summary.csv|json|portable.json [stessi filtri] [--out FILE]
```

`analytics assistance` filtra l'intervallo con `--from` e `--to` ISO UTC (`to` escluso); non usa `--days`. Se l'utente chiede gli ultimi N giorni, convertili in istanti UTC per i due filtri.

- Per rispondere a «Quante H2 hanno ricevuto risposta?» esegui `node "<CLI>" analytics assistance summary --h H2 --json` e leggi `summary.replies.H2` rispetto a `summary.requests.H2`. Se il campione ha dati, riporta anche `summary.successAfter.H2.display` e distingui una risposta registrata da una consegna confermata.
- Usa `summary.requests`, `summary.replies`, `summary.deliveries`, `summary.successAfter`, `summary.latency`, `summary.costs` e `summary.coverage` senza ricalcolare i valori. Un denominatore zero, un prezzo mancante o un costo non attribuibile danno `N/D`.
- Gli endpoint equivalenti sono `GET /api/ux/status`, `GET /api/ux/assistance`, `/api/ux/assistance/summary`, `/api/ux/assistance/requests`, `GET /api/ux/demo` e `/api/ux/export/{json,portable.json,requests.csv,summary.csv}`. Richiedono il cookie di sessione locale della dashboard.
- Il JSON portabile è un riepilogo aggregato senza identificativi. Non usarlo come backup e non esportare il CSV richieste come portabile. La demo resta riconoscibile da `demo: true`.

## Come leggere i numeri

- Distingui consumo OpenAI osservato, token esterni, riferimento esplicito, riduzione stimata e differenza economica.
- Mostra sempre copertura ed esclusioni (`nonEquivalent`, `incompleteAttribution`, `noReference`, `active`). Una richiesta bloccata non è un'esecuzione.
- Conserva i segni negativi. Se manca un riferimento confrontabile o un prezzo completo nella stessa valuta, riporta `N/D` e mantieni visibili i totali osservati.
- Non convertire valute e non sommare due volte lo stesso utilizzo condiviso.
- Ricorda che la quota dell'abbonamento non è misurata dai token equivalenti.
