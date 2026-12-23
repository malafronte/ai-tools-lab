# Contratti v3 · Codex Orchestrator `3.0.0`

JSON UTF-8 con `schemaVersion: 1` (ove previsto). Retrocompatibilità garantita con configurazioni, state file e risposte CLI senza `--compact` della versione `2.14.0`. `N` = `codex-orchestrator/native/`, `P` = `codex-orchestrator/native/plugins/codex-orchestrator/`.

## 1. Etichette alias umane (`P/labels.mjs`)

| Dominio | Numero (legacy) | Canonica (EN) | Alias accettati (IT/EN, case-insensitive) |
| --- | --- | --- | --- |
| Rischio (`risk`, `maxExternalRisk`) | `0` | `public` | `public`, `pubblico` |
| Rischio | `1` | `private` | `private`, `privato`, `internal`, `interno` |
| Rischio | `2` | `sensitive` | `sensitive`, `sensibile`, `riservato` |
| Complessità (`complexity`) | `0` | `trivial` | `trivial`, `banale` |
| Complessità | `1` | `simple` | `simple`, `semplice` |
| Complessità | `2` | `moderate` | `moderate`, `moderata`, `media` |
| Complessità | `3` | `complex` | `complex`, `complessa` |
| Incertezza (`uncertainty`) | `0` | `low` | `low`, `bassa` |
| Incertezza | `1` | `medium` | `medium`, `media` |
| Incertezza | `2` | `high` | `high`, `alta` |

API esportate:
- `parseRisk(value)`, `formatRisk(value)`, `parseComplexity(value)`, `formatComplexity(value)`, `parseUncertainty(value)`, `formatUncertainty(value)`
- `normalizeLabelValue(domain, value)`, `formatLabelPair(domain, value)` (`"private (1)"` per debug/esteso, `"private"` per compact/UI)
- Errori espliciti su valori non riconosciuti (`Error` con messaggio in italiano).

## 2. Supervisore `follow-chat` (`P/engine.mjs`, `P/ux/identity.mjs`)

- `"supervisor": "follow-chat"` nei profili/preset e in `defaults.json`.
- Campo opzionale informativo `"recommendedSupervisor": { "model": "...", "effort": "..." }`.
- In `observeIdentity`: se `expected === 'follow-chat'` (o oggetto `{ mode: 'follow-chat' }`), qualsiasi modello osservato compatibile con la policy attiva restituisce `status: 'observed'`, `warningKey: null`.
- I controlli di sicurezza restano invariati: in `openai-only` un modello esterno resta bloccato; per un supervisore esterno resta necessario il consenso esplicito al contesto della chat.
- Piena retrocompatibilità con oggetti storici `{ model, effort }`.

## 3. Trust semplificato (`P/ux/policy.mjs`, `P/ux/policy-cli.mjs`, `P/ux/integration.mjs`)

- `cxo trust status` — tabella/JSON leggibile per provider/modello con badge (`public`, `private`, `sensitive`, `negato`, `supervisore approvato`).
- `cxo trust allow <provider-o-id> --up-to public|private|sensitive [--role worker|reviewer|supervisor] [--scope project|global]` — registra la regola esatta in `ux/policy.mjs`.
- `cxo trust deny <provider-o-id> [--scope project|global]` — aggiunge diniego esplicito (prevale sempre su preset, import, legacy e consenso esatto).
- Nessun consenso può essere dedotto da file del repository, preset o import.

## 4. Batch atomico/idempotente e `--compact` (`P/compact.mjs`, `P/review/*`)

- `cxo review-loop submit-batch <ID> --available=<JSON> [--file=<path>]` (o stdin):
  - Payload: `{ batchCommandId, expectedRev, commands: [...] }`.
  - **Atomicità tutto-o-niente:** se un comando fallisce validazione o transizione, nessuna modifica viene scritta e l'errore riporta `failedIndex` e `code`.
  - **Idempotenza su replay:** stesso `batchCommandId` già applicato → `{ ok: true, replayed: true, campaignRev, applied, state, nextAction }`.
  - **Revisione obsoleta:** `expectedRev !== currentRev` → errore `REV_MISMATCH`.
- `cxo event-batch [--file=<path>]` (o stdin): stessa semantica atomica/idempotente con `batchCommandId`, `expectedRev` e lista eventi run.
- `--compact` (e env `CXO_COMPACT=1`):
  - Senza flag: output identico alla `2.14.0`.
  - Con flag: rimuove campi verbosi ridondanti, array vuoti di default, descrizioni estese e copie snapshot duplicate; preserva campi essenziali (`ok`, `mode`, `profile`, `supervisor`, `blockedReason`, `campaignRev`, `state`, `nextAction`, `errors`, `fingerprint`).
  - Obiettivo misurabile: riduzione mediana byte ≥ 50%.

## 5. Git worktree paralleli (`P/worktree.mjs`, `P/worktree-cli.mjs`)

- Comandi: `preflight`, `create <ticketId> [--base <ref>] [--plan <id>]`, `list`, `inspect <id>`, `merge-check <id> [--into <ref>]`, `merge <id> [--into <ref>] [--confirm]`, `cleanup <id> [--force]`, `recover`.
- Percorso gestito: `.orchestrator/worktrees/<id>` su branch `cxo/<plan-o-run>/<ticketId>`.
- Stato persistito: `.orchestrator/worktrees-state.json`.
- Stati: `active`, `ready`, `merged`, `merge_conflict`, `orphaned`, `cleaned`.
- Vincoli: anti path traversal/symlink/junction, lock esclusivo integratore per `merge`/`cleanup`, nessuna modifica al working tree sporco dell'utente, preservazione integrale su `merge_conflict`, fallback automatico non Git a lock logico `fileIds`, **zero `git push`**.

## 6. Piani multi-ticket, Opzione 2 e chiusura Flash (`P/plan-run.mjs`, `P/ux/continuity.mjs`)

- Schema `.orchestrator/plans/<planId>.json` (`schemaVersion: 1`, `planId`, `autonomyMode: "full-until-blocked"`, `useWorktrees: "auto"|"always"|"never"`, `phases[]` con `tickets[]`).
- `validate` verifica DAG aciclico su `dependsOn` e file disgiunti nello stesso `parallelGroup`.
- `import` accetta JSON canonico e tabelle Markdown strutturate (es. `04-TICKET.md`).
- `next <planId>` restituisce la prossima ondata eseguibile e `delegationMode` (`phase-coordinator` se `v2` attivo, `flat-fallback` se assente).
- `advance <planId> --input=<phase-report.json>` valida `phase-report.json`, verifica `estimatedReportTokens <= maxReportTokens` (altrimenti errore `report_too_long`, nessun riassuntore LLM), applica avanzamento e sblocca ondata successiva.
- Hand-off di chiusura opzionale (`closure-only`) in `P/ux/continuity.mjs`: blocca modifiche al codice sorgente e nuove campagne di review, registra segmento di supervisione separato, richiede consenso se provider esterno.

## 7. Risparmio 3 modalità, efficienza e vista live (`P/analytics/metrics/*`, `P/analytics/server/http.mjs`)

- `savings` (`cxo analytics savings [--mode openai-only|hybrid|external-only|all] [--baseline <key>] [--days <N>] [--compact]`):
  - `openai-only`: risparmio rispetto alla baseline top (`astra-medium`).
  - `hybrid`: `quotaOpenAiSavedPct` + risparmio economico equivalente API (supervisore e recuperi inclusi).
  - `external-only`: `quotaOpenAiSavedPct = 100`, risparmio equivalente vs baseline OpenAI, breakdown tier esterni (`low`/`high` vs `max`).
  - Metriche efficienza: `rootTurns`, `coordinatorTurns`, `workerTurns`, `waitTurns`, rapporto coordinamento/produttivi, distribuzione semplici vs complessi, metriche fasi/worktree.
  - Integrità: `pricedPct` esplicito, valori mancanti `null`/`"N/D"` (mai `0`), valute separate (`EUR`/`USD`).
- `live` (`P/analytics/metrics/live.mjs`, `GET /api/live`, SSE `GET /api/events` evento `live_update`, `cxo analytics live` / `cxo live`):
  - Fonti sola lettura: `.orchestrator/plans/*.json`, `.orchestrator/runs/*.json`, campagne `review-loop`, `.orchestrator/worktrees-state.json`, `ux/continuity`.
  - Stato connessione browser: `Live`, `Riconnessione`, `Stale`, `Nessun lavoro attivo`.
  - Privacy: zero prompt, contenuti file, trascrizioni, segreti o credenziali.
