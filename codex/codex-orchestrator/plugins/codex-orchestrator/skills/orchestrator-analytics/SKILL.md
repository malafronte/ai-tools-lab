---
name: orchestrator-analytics
description: "Consulta statistiche aggregate, copertura, costi equivalenti API e suggerimenti locali di Codex Orchestrator senza leggere log grezzi o prompt privati."
---

# Analytics di Codex Orchestrator

Usa questa skill quando l'utente chiede un'analisi dell'utilizzo, delle performance dei modelli, del risparmio stimato o dell'efficienza dell'orchestrazione (ad esempio: «Analizza gli ultimi 30 giorni e dimmi se conviene continuare con Astra First oppure passare a Flash First»).

## Principi di sicurezza e privacy

- Interroga **esclusivamente** i comandi aggregati `analytics` della CLI (`cxo` o `node "<CLI>"`).
- **Non** leggere mai file di sessione grezzi (`sessions/*.jsonl`), database di Codex (`*.sqlite`), log (`router.log`), prompt o trascrizioni.
- La raccolta, le aggregazioni e le raccomandazioni statistiche della CLI sono deterministiche e richiedono **zero chiamate LLM aggiuntive**.
- Non modificare mai configurazioni, `providerPolicy`, `sensitive-trust`, consensi o limiti L6–L7 senza richiesta esplicita dell'utente.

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
