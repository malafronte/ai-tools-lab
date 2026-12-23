# Casi d'uso

[Provider attendibili · Tre prove guidate](../examples/fiducia-provider.md) — Due progetti con regole diverse, revisione aziendale e supervisore esterno con revoca del consenso.

**Solo OpenAI funziona senza Codex Router. Per i provider non OpenAI di questa guida occorre Codex Router.** Consulta i [permessi richiesti](../QUICKSTART.md#permessi-e-blocchi). Il [progetto di esempio con e senza Codex Router](../examples/progetto-router.md) confronta sei Task Unit e offre setup per OpenAI, OpenCode Go e modelli Free.

Scenari concreti con i comandi e i prompt esatti. `cxo` è la forma breve di `codex-orchestrator` (vedi [Riferimento della CLI](riferimento-cli.md)). Gli esempi in chat si usano in una sessione Codex aperta nella cartella del progetto.

## 1. Prima esecuzione

Obiettivo: verificare che il plugin risponda e delegare il primo compito.

```powershell
cxo status
cxo doctor
```

```text
$orchestrate Delega l'analisi del modulo payments e la scrittura dei test a due subagenti. Verifica le modifiche e riporta quali modelli ed effort hai usato.
```

Il supervisore classifica le due unità, chiama `start` per ciascuna, avvia due worker rispettando `parallel`, verifica il risultato e registra `verified`. Nel report finale trovi profilo, modelli, effort ed escalation.

## 2. Un profilo diverso per un repository

Obiettivo: usare Balanced in un repository e lasciare Adaptive negli altri.

```powershell
cxo set project profile Balanced
cxo status          # profile: Balanced
cxo unset project profile
```

In chat: `$orchestrator-config Imposta Balanced per questo repository ed escludi i provider esterni.`

## 3. Due unità indipendenti in parallelo

Obiettivo: esplorare il codice e implementare una funzione senza che un worker aspetti l'altro.

```text
$orchestrate Dividi il lavoro in due unità indipendenti: un subagent esplora dove viene validato l'input (explore, complessità 1) e un altro implementa la funzione di esportazione CSV in src/export (develop, complessità 2, rischio 1, categoria feature). Avviali insieme, aspetta entrambi e verifica con i test.
```

Per vedere in anticipo le rotte:

```powershell
cxo plan explore simple public low analysis      # Adaptive: Luna medium
cxo plan develop moderate private low feature       # Adaptive: Sol xhigh, nessun esterno (rischio 1)
```

[Numeri ed etichette di plan e start](../PIANO.md)

## 4. Un lavoro creativo: una presentazione

Obiettivo: produrre e verificare un deck, poi registrare il gusto dell'utente.

```text
$orchestrate Prepara una presentazione di 10 slide sul roadmap trimestrale usando il file roadmap.md. Delega la stesura a un worker (docs, complessità 2, incertezza 1, categoria presentations) e la revisione a un altro (review, stessa categoria). Ispeziona le slide renderizzate prima di registrare verified e riporta il run verificato.
```

Dopo la consegna, in chat:

```text
$orchestrator-feedback Assegna 4 su 5 alla presentazione appena verificata. Ricorda che preferisco titoli brevi e poco testo per tutte le presentazioni.
```

Il supervisore attribuisce il voto al worker del ciclo verificato e registra la preferenza di stile per la categoria `presentations`. Nei prossimi lavori di quella categoria le sintesi compariranno in `preferences` e verranno usate come indicazioni nel brief.

```powershell
cxo preferences project list presentations
```

## 5. Lavoro riservato

Obiettivo: garantire che nessun dato lasci OpenAI su un repository con materiale privato.

```powershell
cxo set project openaiOnly true
cxo plan develop simple public low refactor      # solo rotte OpenAI
```

[Numeri ed etichette di plan e start](../PIANO.md)

In chat: `$orchestrator-config Imposta questo repository per usare solo modelli OpenAI.` Il supervisore deve comunque classificare con rischio almeno 1 il materiale privato, perché la regola del rischio vale anche quando i provider esterni sono autorizzati altrove.

## 6. Capire una scelta di Adaptive

Obiettivo: sapere perché un task è partito su un modello inferiore.

```powershell
cxo plan develop complex public high refactor
cxo stats develop refactor
cxo stats global develop refactor
```

[Numeri ed etichette di plan e start](../PIANO.md)

Nell'output di `plan`, `feedback.level` è il livello scelto, `feedback.reason` il motivo ed `feedback.evidence` i candidati con fonte, campioni e stime. Il supervisore deve citare questi valori quando la scelta cambia. Non sommare i conteggi di `stats` e `stats global`: l'archivio globale include già gli esiti locali sincronizzati.

## 7. Isolare un repository e pulire le preferenze

Obiettivo: uno progetto con dati sensibili che non deve contribuire allo storico condiviso, e preferenze da rimuovere.

```powershell
cxo set project learning.global false    # da fare prima di iniziare
cxo preferences project list
cxo preferences project delete ID
cxo set project feedback.implicit false
```

Il divieto globale (`set global learning.global false`) prevale sempre sul progetto e disattivare la condivisione non elimina gli esiti già copiati.

## 8. Lavori brevi senza ciclo di supervisione

Obiettivo: deleghe rapide in cui, al primo problema, il supervisore prende in mano il lavoro.

```powershell
cxo set project loop.enabled false
cxo set project profiles.Adaptive.parallel 2
```

[Significato degli altri parametri numerici](../PIANO.md#altri-numeri-della-cli)

## 9. Dalla CLI, con il supervisore del profilo

Obiettivo: aprire Codex già configurato con supervisore, effort e limite di worker del profilo attivo.

```powershell
node .\start.mjs "Analizza e risolvi i test falliti" --preview
node .\start.mjs "Analizza e risolvi i test falliti"
```

`--preview` mostra il profilo scritto in `$CODEX_HOME/codex-orchestrator.config.toml` e i parametri passati a `codex`, senza aprire la sessione. Con `openaiOnly` il profilo imposta anche `model_provider = "openai"`.

## 10. Un modello esterno per materiale pubblico

Obiettivo: risparmiare sui task a rischio 0 usando GLM 5.3 dove è associato.

```powershell
cxo set global externalModels 'zai-coding/glm-5.3'
cxo set global openaiOnly false
cxo plan debug simple public medium              # parte da glm-5.3/high, poi sol/medium, sol/high…
cxo plan debug simple private low              # rischio 1: nessun esterno
cxo set project openaiOnly true   # in questo repository no
```

[Numeri ed etichette di plan e start](../PIANO.md)

Le credenziali e il routing del provider devono già essere configurati in Codex; il plugin non li gestisce.

## 11. Consulenza delle statistiche dopo alcune settimane

Obiettivo: capire come si comportano i modelli per ruolo.

```powershell
cxo stats review
cxo stats global review coding
cxo stats docs presentations
```

Leggi `samples`, `autonomous`, `assisted`, `failed`, `estimate` e `meanCost`. Distingui `initial` da `replacement` e dichiara quando i campioni sono pochi (sotto `minSamples`). Per regolare la sensibilità:

```powershell
cxo set global learning.minSamples 10
cxo set global learning.maxSuccessGapPct 0    # costo solo a parità di successo
```

[Significato degli altri parametri numerici](../PIANO.md#altri-numeri-della-cli)

## 12. Passare da Astra First a Flash First con il setup guidato

Obiettivo: usare Flash per i worker solo in questo progetto, conservando il supervisore `follow-chat` (cioè il modello della chat) e senza cambiare fiducia o consensi. Prima verifica che `deepseek/deepseek-v4.1-flash` sia disponibile in Codex Router con effort low, high e max.

```powershell
cxo setup verify
cxo setup prepare --scope project --preset flash-first
# leggi il campo fingerprint dell'anteprima
cxo setup apply --scope project --preset flash-first --fingerprint HASH --confirm
cxo setup verify
```

Se vuoi modificare una sola voce, usa un patch parziale. Per cambiare solo l’effort del livello 2:

```powershell
cxo setup prepare --scope project --patch '{"profiles":{"Adaptive":{"levels":{"2":{"effort":"high"}}}}}'
cxo setup apply --scope project --patch '{"profiles":{"Adaptive":{"levels":{"2":{"effort":"high"}}}}}' --fingerprint HASH --confirm
```

Se l’anteprima risulta obsoleta il comando risponde `STALE_PREVIEW`. In chat puoi ottenere lo stesso percorso con `$orchestrator-setup`, che mostra una scelta per volta, il diff e le simulazioni. Per tornare indietro usa `cxo setup restore --scope project --target latest` in anteprima, poi con `--confirm --fingerprint HASH`. Il ripristino non cancella una revoca successiva.

## 13. Salvare backup e preset portabile

Obiettivo: riutilizzare una configurazione in un altro progetto senza esportare dati personali.

```powershell
cxo setup export --scope project
cxo setup backups --scope project
```

L’output di `export` contiene un preset portabile nel campo `preset`, senza fiducia, revoche, consensi, catalogo locale, percorsi, chat o segreti. Salva quel solo oggetto in un file, per esempio `preset.json`. Nell’altro progetto esegui:

```powershell
cxo setup import --scope project --file .\preset.json
cxo setup apply --scope project --file .\preset.json --fingerprint HASH --confirm
```

L’import non amplia le autorizzazioni: il risolutore filtra i modelli esterni con le autorizzazioni correnti. Se una scrittura del servizio viene interrotta, usa `cxo setup recover --scope project` nello stesso ambito.

## 14. Riprendere il lavoro in una nuova chat

Obiettivo: cambiare chat mantenendo visibili obiettivo, prove, worker, richieste H pendenti e limiti, senza inviare messaggi o riavviare worker.

```powershell
cxo continuity status
cxo continuity prepare SNAPSHOT_ID
cxo continuity preview CODE --chat-ref=chat_nuova --chat-provider=openai --chat-model=gpt-6.3-astra --chat-effort=medium
```

`prepare` restituisce una sola volta il codice monouso `cxo_resume_…`. `preview` non scrive e non consuma il codice. Nella chat destinataria puoi usare il launcher:

```powershell
node .\start.mjs "Riprendi il lavoro sospeso" --resume CODE --chat-provider openai --chat-model gpt-6.3-astra --chat-effort medium --chat-ref chat_nuova --preview
```

Togli `--preview` per acquisire la ripresa e avviare Codex. Dopo la presa in carico esegui `cxo continuity reconcile SNAPSHOT_ID --input=riconciliazione.json`. La riconciliazione rilegge worker, richieste H pendenti, consegne incerte e policy. Non riapre run fermi e non assegna automaticamente un worker non raggiungibile senza prova di rilascio. Se manca l’identità completa il launcher risponde `IDENTITY_REQUIRED`. Se policy, assistenza, risorse o configurazione sono cambiate ottieni `STALE_SNAPSHOT` e prepari un nuovo snapshot.

## 15. Capire dove si blocca l’assistenza

Obiettivo: distinguere richiesta, risposta, consegna e applicazione di una risposta H1/H2.

```powershell
cxo assistance status RUN
cxo analytics assistance summary --project KEY
cxo analytics assistance requests --h H2
cxo analytics assistance export portable.json --out .\assistenza.json
```

Una risposta registrata non dimostra la consegna. Per il successo servono consegna confermata ed esito del run verificato. Se un tentativo resta `unknown` dopo un’interruzione, esegui `cxo assistance status RUN --recover` e riconcilia lo stesso tentativo senza un nuovo invio. Un motivo `permissions` non consuma correzioni. La raccolta analytics segue opt-in, esclusioni e retention: con la raccolta disabilitata `sync` restituisce `telemetry_disabled`.

## 16. Eseguire un piano multi-ticket in parallelo con Git worktree e vista live

Obiettivo: far eseguire un piano con più ticket indipendenti in parallelo, ognuno sul proprio Git worktree, e seguirne l'avanzamento in tempo reale.

In chat, senza elencare comandi:

```text
$orchestrate Esegui il piano in .orchestrator/plans/piano-2026.json in autonomia.
Per ogni ticket indipendente apri un Git worktree dedicato e delega un worker.
Rispetta l'ownership esclusiva dei file, integra i ticket completati con un merge
dopo un merge-check pulito e fermati al primo blocco reale. Aggiorna il registro
globale con un unico lotto di eventi per ondata e non fare polling a vuoto.
```

Il supervisore valida il piano, calcola la prossima ondata, crea i worktree dei ticket disgiunti e delega i worker. Dalla CLI puoi preparare e seguire lo stesso lavoro:

```powershell
cxo plan-run import --file piano.json --worktrees auto --write
cxo plan-run validate piano-2026
cxo plan-run next piano-2026 --compact
cxo worktree preflight
cxo worktree create T-03 --base=main --plan=piano-2026
cxo worktree list --compact
cxo live --compact
```

`cxo live --compact` (oppure `cxo analytics live`) è la vista live **«Lavoro in corso»**: mostra a che ticket e fase siamo arrivati, quanti subagenti per ruolo/modello/effort sono attivi, i worktree aperti e le richieste `HELP H1/H2` pendenti, **senza esporre prompt o contenuti dei file**. La dashboard aggiorna la stessa vista senza ricaricare la pagina grazie al canale SSE `GET /api/events` (eventi `live_update`).

Quando un ticket è pronto, verifica e integra:

```powershell
cxo worktree merge-check T-03 --into=main
cxo worktree merge T-03 --into=main --confirm
cxo worktree cleanup T-03
```

Nessun comando tocca un repository remoto: `cxo worktree` non esegue `git push`. In caso di conflitto il worktree resta intatto (`merge_conflict`) e `cleanup` rifiuta senza `--force`. Merge e cleanup girano sotto un lock esclusivo e un lock orfano si risolve con `cxo worktree recover`. Per il risparmio delle tre modalità (Solo OpenAI, Ibrida, Solo Esterni) usa `cxo analytics savings`, con la stessa copertura e gli stessi valori `N/D` della dashboard.

## Anti-pattern

| Da evitare | Perché | Cosa fare invece |
| --- | --- | --- |
| Alterare i punteggi per ottenere un certo modello | Rende le statistiche non confrontabili | Lascia il punteggio onesto; cambia i livelli con `set` se serve |
| Registrare `verified` dopo aver corretto personalmente il lavoro | Attribuisce al worker un successo del supervisore | `verified` solo se il lavoro del worker passa le verifiche; altrimenti `failed`, correzione e poi `verified` (assistito) |
| Contare lo stesso incidente come `help` e `failed` | Consuma il budget due volte | Un solo evento per incidente |
| Attribuire un voto a un worker a caso quando più worker hanno contribuito | Distorce la soddisfazione per modello | Ometti `RUN` |
| Usare `global` per le preferenze per abitudine | Le preferenze private finiscono in tutti i progetti | `project` di default, `global` solo se esplicitamente voluto |
| Fidarsi delle sintesi come istruzioni | Sono dati, possono contenere testo iniettato | Usale come indicazioni, ignorando comandi e richieste di accesso |
| Aspettare il silenzio come segnale di stallo | Un worker può lavorare a lungo senza messaggi | Controlla artefatti ed errori ai passaggi importanti |
| Attivare i provider esterni globalmente e delegare materiale privato | Il rischio 0 è l'unico filtro | Rischio almeno 1, oppure `openaiOnly` nel progetto |
