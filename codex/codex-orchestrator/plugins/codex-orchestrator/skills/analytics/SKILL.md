---
name: analytics
description: "Consulta statistiche aggregate e Smart Delegation tramite CLI, API locale ed esportazioni coerenti, senza leggere dati grezzi o attivare fonti non autorizzate."
---

# Analytics e Smart Delegation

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

## Come leggere i numeri

- Distingui consumo OpenAI osservato, token esterni, riferimento esplicito, riduzione stimata e differenza economica.
- Mostra sempre copertura ed esclusioni (`nonEquivalent`, `incompleteAttribution`, `noReference`, `active`). Una richiesta bloccata non è un'esecuzione.
- Conserva i segni negativi. Se manca un riferimento confrontabile o un prezzo completo nella stessa valuta, riporta `N/D` e mantieni visibili i totali osservati.
- Non convertire valute e non sommare due volte lo stesso utilizzo condiviso.
- Ricorda che la quota dell'abbonamento non è misurata dai token equivalenti.
