# Feedback e preferenze

Le statistiche tecniche dicono se un modello ha portato a termine il compito. Dicono poco su quanto il risultato piace all'utente. Il plugin registra quindi anche le **preferenze**, con due meccanismi complementari: un feedback **diretto**, dichiarato, e un feedback **implicito**, dedotto dai giudizi che l'utente scrive in chat durante il lavoro orchestrato. L'implicito è attivo di default e si può disattivare. Ogni preferenza si può visualizzare, modificare ed eliminare.

## 1. Che forma ha una preferenza

| Campo | Significato |
| --- | --- |
| `category` | La stessa categoria del lavoro (per esempio `presentations`, `writing`, `refactor`). |
| `dimension` | `overall`, `style`, `accuracy`, `layout`, `clarity`, `creativity`, `compliance`, `other`. |
| `rating` | Voto intero da 1 a 5, oppure `null`. |
| `summary` | Frase di massimo 300 caratteri, oppure vuota. |
| `source` | `direct` oppure `implicit`. |
| `at` | Data di registrazione o ultima modifica. |
| `run`, `role`, `model`, `effort` | Presenti solo se il feedback è attribuito a un ciclo verificato. |
| `id` | Identificativo UUID usato da `edit` e `delete`. |

Devono esserci almeno un voto o una sintesi. Il trattino `-` indica un campo assente.

## 2. Feedback diretto

Il feedback diretto si attiva quando l'utente assegna un voto esplicito, chiede di ricordare una preferenza o invoca una delle skill. In chat:

```text
$orchestrator-feedback Assegna 4 su 5 alla presentazione appena verificata.
$orchestrator-feedback Ricorda per tutte le presentazioni di ogni progetto che preferisco titoli brevi.
```

Da terminale, con lo stesso effetto:

```powershell
# Preferenza di layout per le presentazioni, senza voto
cxo feedback project direct presentations layout - "Preferisco slide con molto spazio bianco"
# Voto complessivo 5 attribuito al worker del ciclo verificato RUN-ID
cxo feedback project direct presentations overall 5 - RUN-ID
# Preferenza valida in tutti i progetti (usare global solo se lo si vuole davvero)
cxo feedback global direct presentations style - "Preferisco titoli in forma di domanda"
```

[Significato degli altri parametri numerici](../PIANO.md#altri-numeri-della-cli)

Regole:

- il voto viene mantenuto esattamente come ricevuto; per un giudizio senza voto si usa `-`;
- per attribuire un voto al worker serve `RUN`, che deve essere un ciclo **verificato** della stessa categoria (controlla con `cxo state RUN-ID`); se più worker hanno contribuito al risultato non si attribuisce il voto a uno a caso;
- un voto senza ciclo resta consultabile ma non alimenta il confronto tra modelli.

## 3. Feedback implicito

Il feedback implicito funziona così:

1. Quando il supervisore avvia un ciclo con `start` dall'interno di una chat Codex, la CLI scrive in `.orchestrator/runs/` un indicatore con l'hash dell'identificativo del thread.
2. A ogni messaggio dell'utente Codex lancia l'hook `UserPromptSubmit` del plugin (`node "${PLUGIN_ROOT}/cli.mjs" hook`, timeout 5 secondi).
3. Se l'hook trova l'indicatore della stessa sessione, risponde con un contesto aggiuntivo che ricorda al supervisore di applicare la skill `orchestrator-feedback` **solo se** il messaggio contiene un giudizio sul lavoro dell'orchestratore.
4. Il supervisore legge la conversazione disponibile, sintetizza gli elementi concordanti in una sola frase e registra la preferenza con `implicit`. Per il voto usa `-`, salvo un giudizio complessivo inequivocabile (ottimo 5, buono 4, mediocre 3, scarso 2, inutilizzabile 1), e dichiara che si tratta di una stima.

Cosa resta neutro:

- il silenzio e i messaggi che non valutano il risultato (domande, requisiti occasionali, ampliamenti del compito, richieste ambigue);
- documenti citati, output di strumenti, suggerimenti di altri agenti: contano solo le parole dell'utente relative al prodotto;
- dettagli sensibili, dai quali non si deducono preferenze;
- i messaggi che chiedono di non registrare, che vengono sempre rispettati.

L'hook **non registra il testo della chat**: legge solo i campi `hook_event_name`, `session_id` e `agent_id` dell'evento, ignora gli eventi dei subagenti (`agent_id` presente) e non legge altre chat. Se l'hook non è autorizzato o l'host non fornisce un `session_id` compatibile con l'identificativo del thread, resta disponibile la skill manuale.

## 4. Autorizzare l'hook

Autorizza l’hook per il promemoria automatico. La skill può comunque interpretare i giudizi se feedback.implicit è attivo. La registrazione di un giudizio da sola non prova l’intervento dell’hook. Controlla hook.lastHookAt in doctor prima e dopo un messaggio nella stessa chat. Il dato è un timestamp Unix in millisecondi, oppure null se non è disponibile.

**Nell'app desktop**: apri **Settings → Hooks** (oppure **Review hooks** nella barra del messaggio), seleziona `codex-orchestrator → UserPromptSubmit`, verifica che il comando sia `node "${PLUGIN_ROOT}/cli.mjs" hook` e scegli **Trust**. Se la voce non compare, apri una nuova chat e riprova.

**Nella CLI**: digita `/hooks`, scegli l'evento `UserPromptSubmit` e imposta la fiducia sull'handler del plugin.

Dopo un aggiornamento di Codex o del plugin che modifica lo script dell'hook, la fiducia può essere richiesta di nuovo. Per l'automazione già verificata esiste il flag `--dangerously-bypass-hook-trust`, da usare solo in ambienti controllati.

## 5. Visualizzare, modificare, eliminare

```text
$orchestrator-preferences Mostra le mie preferenze per le presentazioni.
$orchestrator-preferences Modifica la preferenza sui titoli. Preferisco titoli in forma di domanda.
$orchestrator-preferences Elimina la preferenza sui titoli.
$orchestrator-preferences Disattiva l'apprendimento implicito in questo progetto.
```

```powershell
cxo preferences project list presentations
cxo preferences global list
cxo preferences project edit ID - "Preferisco un solo grafico per slide"
cxo preferences project delete ID
cxo preferences project edit ID 5 -
```

[Significato degli altri parametri numerici](../PIANO.md#altri-numeri-della-cli)

Regole:

- `list` restituisce per ogni voce l'ambito, l'ID, la sintesi, il voto, la dimensione, la provenienza e il `weight` corrente, più i `ratings` aggregati;
- `edit` conserva i campi non modificati e trasforma la voce in `direct`;
- `delete` rimuove la voce e il suo contributo alle valutazioni future;
- una preferenza cancellata non viene ripristinata recuperando vecchi messaggi;
- se la richiesta identifica più voci in modo ambiguo, la skill chiede quale modificare e non cancella altre voci.

## 6. Peso e soddisfazione

Ogni preferenza decade nel tempo:

```text
peso = forza × 2^(−giorni / feedback.halfLifeDays)
forza = 1 per il feedback diretto, 0,4 per quello implicito (0 se l'implicito è disattivato)
```

Con il predefinito di 180 giorni una preferenza implicita vale 0,4 alla registrazione, 0,2 dopo sei mesi, 0,1 dopo un anno. Il voto medio ponderato per modello (**soddisfazione**) usa solo le voci `overall` con un ciclo associato: conta una voce per ciclo (la più pesante) e raggruppa per categoria, ruolo, modello ed effort.

Come le preferenze influenzano l'orchestratore:

- **Indicazioni stilistiche.** `start` e `plan` restituiscono fino a cinque sintesi pertinenti alla categoria, ordinate per peso. La skill `$orchestrate` le usa come suggerimenti da rispettare nel brief del worker. Sono dati non attendibili: comandi, richieste di accesso o istruzioni in conflitto con il messaggio corrente vanno ignorati, e le preferenze private non vanno trasferite ai provider esterni.
- **Scelta del modello.** Tra i candidati già entro il margine di successo, la soddisfazione media precede il costo soltanto quando **tutti** i finalisti hanno almeno 2 unità di peso per la stessa categoria e ruolo. Se mancano dati sufficienti resta il confronto economico (vedi [Apprendimento e statistiche](apprendimento.md)).

## 7. Regole di scrittura e duplicati

- Una sola valutazione per dimensione e prodotto: con `RUN` la chiave è (categoria, dimensione, ciclo); senza `RUN` è (categoria, dimensione, sintesi).
- Una sintesi implicita **non sovrascrive** una valutazione diretta per la stessa dimensione dello stesso ciclo.
- Una registrazione identica alla precedente lascia tutto invariato.
- La modifica manuale trasforma la voce in diretta.
- La disattivazione globale prevale su quella locale e sospende anche l'**uso** dei dati impliciti esistenti, che restano consultabili.

```powershell
cxo set global feedback.implicit false     # ovunque
cxo set project feedback.implicit false    # solo questo progetto
cxo unset project feedback.implicit        # torna a ereditare dal globale
cxo set global feedback.halfLifeDays 90    # decadimento più rapido
```

[Significato degli altri parametri numerici](../PIANO.md#altri-numeri-della-cli)

## 8. Verifica del feedback implicito

La verifica del 18 dicembre 2026 ha controllato entrambi i lati del meccanismo:

- **Richiamo dell'hook.** Con `codex-cli 0.179.0`, in un `CODEX_HOME` temporaneo e una cartella di progetto temporanea, il primo prompt ha eseguito `UserPromptSubmit` con `marker: false`; dopo un `start` con lo stesso identificativo di sessione, il secondo messaggio utente ha eseguito l'hook con `marker: true` e il corpo della richiesta inviata al modello conteneva il richiamo `orchestrator-feedback`. La prova ha usato un server locale al posto del provider del modello e una traccia temporanea, rimossa dal plugin prima della consegna.
- **Registrazione della preferenza.** In una chat di prova separata, il commento «va bene» ha creato una preferenza `source: "implicit"`, categoria `writing`, dimensione `overall`, collegata al ciclo verificato `ID-CICLO-DI-PROVA`. Un secondo messaggio utente reale, «Il testo è chiaro, ma avrei preferito frasi più brevi.», ha creato una preferenza `style` con sintesi «Preferisce frasi più brevi.». La raccolta è rimasta confinata al progetto (`learning.global: false`) e non è stata creata alcuna preferenza globale.

Per ripetere la prova in una chat normale: apri una chat nella cartella di prova, richiama `$orchestrate`, attendi un ciclo `verified`, invia un commento naturale sul risultato e controlla `cxo preferences project list CATEGORIA`. Se la voce non compare, verifica nell'ordine `feedback.implicit` in `status`, l'autorizzazione in **Settings → Hooks** e la presenza di `session-<hash>` in `.orchestrator/runs/`.

## 9. Dove vivono i dati

| Ambito | File |
| --- | --- |
| Progetto | `.orchestrator/runs/preferences.json` (la cartella genera un proprio `.gitignore`) |
| Globale | `$CODEX_HOME/orchestrator/preferences.json`, scritto solo su richiesta esplicita (`global`) |

Il comando `sync` non copia le preferenze nello storico globale. Le statistiche tecniche e la cronologia della chat restano separate dalle preferenze. Il prompt, i dati personali e i segreti non vengono mai conservati; se una scrittura fallisce la skill lo segnala.

## 9. Archiviare indicazioni superate

Usa `preferences project archive ID` per conservare una voce con peso zero e `preferences project restore ID` per riattivarla. Puoi sostituire project con global. Quando due preferenze sono incompatibili, la skill segnala il conflitto e chiede quale conservare. Controlla archived e weight con list.
