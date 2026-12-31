# Dashboard locale dei risparmi (`analytics/`)

La dashboard funziona interamente in locale su `127.0.0.1` e non invia dati verso l'esterno. Il database SQLite vive in `~/.codex/orchestrator/analytics/analytics.db` (schema v5).

## Avviso sul trust

La dashboard verifica l’hook all’apertura, quando torna in primo piano e ogni minuto mentre è visibile. Se Codex richiede un intervento, la barra sopra le schede mostra come procedere. Quando torni alla dashboard dopo aver concesso il Trust, la barra si aggiorna. Puoi controllare lo stesso [stato da terminale](cli.md#diagnostica-dellhook) con `cxo setup verify`.

## Le 7 schede della dashboard v4

- **Panoramica:** riepilogo del risparmio nelle 3 modalità (`openai-only`, `hybrid`, `external-only`), esclusione di `codex-auto-review`, KPI economici e di delega (`chat con delega`, `quota token delegati`, `quota provider esterni`), grafici giornalieri **Root vs Subagenti** e ripartizione per provider/modello.
- **Conversazioni:** elenco delle chat principali con **progetto rilevato automaticamente**, numero di subagenti, modelli usati e dettaglio espandibile con albero delle deleghe **Root → Subagenti → Worker**.
- **Progetti:** riepilogo per repository/cartella rilevati automaticamente dalle sessioni Codex (con normalizzazione dei percorsi Windows `\\?\`), conteggio chat, subagenti, token, equivalente API e modelli usati.
- **Modelli ed effort:** statistiche reali aggregate per provider, modello ed effort con badge del tier del preset attivo, token medi, cache hit, latenza p50, errori/retry ed equivalente API.
- **Costi e risparmio:** confronto pulito rispetto alle baseline standard e ai modelli a pagamento usati, più tabelle di ripartizione dei costi equivalenti per provider e per modello.
- **Suggerimenti:** panoramica del **setup attivo (`cxo` v4)** con i 4 tier (`fast`, `standard`, `strong`, `escalation`) e raccomandazioni deterministiche locali su listini mancanti, disponibilità in `codex-router`, affidabilità/retry, latenza, cache hit e quota eseguita dal modello Root.
- **Impostazioni:** attivazione fonti (`codexNative`, `codexRouter`, `orchestrator` storico), editor `pricing.json`, sincronizzazione listini da OpenRouter e cancellazione selettiva.

## Avvio e arresto

```powershell
cxo dashboard                  # avvia su porta libera e apre il browser
cxo dashboard --no-open        # avvia senza aprire il browser
cxo dashboard --port 4310      # porta fissa
cxo dashboard stop             # arresta il server attivo
```

## Comandi `cxo analytics`

```powershell
cxo analytics status
cxo analytics sync
cxo analytics summary [--project] [--days N|today]
cxo analytics models [--category CAT] [--days N]
cxo analytics savings [--mode openai-only|hybrid|external-only|all] [--baseline CHIAVE] [--days N|today] [--compact]
cxo analytics recommendations [--project] [--days N]
cxo analytics live [--project-root DIR] [--compact]
cxo analytics pricing show
cxo analytics pricing sync-openrouter [--dry-run]
cxo analytics export csv|models.csv|chats.csv|json [--project] [--days N] [--out FILE]
cxo analytics doctor
cxo analytics enable | disable
```

## Deduplica cross-source e progetti

- I percorsi Windows estesi (`\\?\C:\...`) letti da `state_5.sqlite` e dai rollout JSONL vengono normalizzati prima dell'hashing e i progetti mancanti vengono registrati automaticamente (escludendo cartelle temporanee effimere).
- I modelli esterni con prefisso (es. `deepseek/deepseek-v4.1-flash`) conservano il provider reale anziché essere classificati sotto `openai`.
- Le righe duplicate tra `codex-native` e `codex-router` vengono riconciliate 1-a-1 (anche tramite firma esatta token + finestra temporale `±10s`), copiando su `codex-native` la telemetria del router (`duration_ms`, `first_token_ms`, `http_status`, `retries`) e marcando come `superseded` il duplicato.

## Come leggere il banner di copertura e le metriche

Ogni scheda dati include inoltre il pulsante **`? Legenda metriche`** con il glossario contestuale delle colonne e dei KPI visualizzati.

- **Copertura listini prezzi (`pricedPct`):** quota di chiamate nel periodo che hanno una tariffa valida in `pricing.json` *e* un conteggio token presente. Può essere leggermente inferiore al `100%` anche quando tutti i modelli usati hanno un listino, se qualche risposta di `codex-router` arriva senza conteggio token (`null`): la dashboard non inventa mai `0` e mantiene quei record fuori dal denominatore dei prezzi.
- **Attribuzione eventi:** quota di chiamate collegate con certezza a una specifica conversazione (`thread_id`) e al relativo progetto Codex (tipicamente provenienti da `codex-native`). La quota residua proviene da `codex-router` senza un corrispondente rollout salvato in `~/.codex/sessions/` (per esempio esecuzioni `codex exec --ephemeral` o chiamate dirette al router): resta consultabile sotto la voce **«Non attribuito a una chat»** in *Conversazioni* ed è comunque inclusa nei totali globali di *Panoramica*, *Modelli ed effort* e *Costi e risparmio*.
- **Equivalente API:** costo stimato usando i listini locali per 1M token (distinguendo input non-cache, input in cache e output). Non rappresenta una fattura reale se lavori con abbonamento a canone fisso.
- **Risparmio %:** calcolato a parità di token come `(costo riferimento − costo reale) / costo riferimento × 100`. Ad esempio, un risparmio dell’`82,9%` significa che il costo equivalente reale è stato dell’`82,9%` inferiore rispetto al modello di riferimento scelto nella barra in alto.
- **Quota OpenAI risparmiata:** percentuale di token lavorativi (escluso `codex-auto-review`) instradati verso provider esterni rispetto al totale.
- **Root vs Subagenti / Router:** *Root* indica le chiamate del thread principale della chat; *Subagenti / worker* i thread figli delegati; *Altre chiamate (router)* le richieste di `codex-router` non collegate a un thread Codex.
- **Elimina progetto (scheda *Progetti*):** rimuove *solo* i dati analytics del progetto dal database locale `analytics.db` (inclusi i suoi `threads`, chiamate e token) e lo esclude dai futuri `cxo analytics sync`. I file del repository e le chat originali di Codex non vengono mai toccati.

## Esclusione di `codex-auto-review`

Le approvazioni automatiche interne di Codex (`codex-auto-review`) sono escluse dal costo confrontato, dal riferimento e dalle percentuali di risparmio in dashboard, CLI, API ed esportazioni. Le review svolte dai worker continuano a essere conteggiate.

## Listini e fonti opt-in

- **Nessun prezzo inventato:** un modello privo di listino in `pricing.json` resta `N/D`.
- **Aggiornamento da OpenRouter:** usa `cxo analytics pricing sync-openrouter --dry-run` per vedere quali modelli vengono aggiornati, poi rimuovi `--dry-run` per salvare.
- **Fonti locali:** le importazioni da sessioni Codex native (`sources.codexNative`) e da `codex-router` (`sources.codexRouter`) sono attivabili dalla scheda **Impostazioni** della dashboard.
- **Isolamento:** il modulo `analytics/` non viene mai caricato dall'hook `UserPromptSubmit` né da `cxo route`.
