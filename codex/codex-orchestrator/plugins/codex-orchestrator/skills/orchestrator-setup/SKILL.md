---
name: orchestrator-setup
description: "Conduce la configurazione guidata di Codex Orchestrator, del plugin e delle scelte principali, con simulazioni, diff e ripristino sicuro."
---

## Ingresso e confine

Usa questa skill per configurare il plugin, modificare una scelta, creare un preset portabile o ripristinare una configurazione. `$orchestrator-config` resta il percorso per gli utenti esperti. Le due skill usano lo stesso validatore, lo stesso risolutore e lo stesso motore di applicazione.

Risolvi la CLI come percorso assoluto di `../../cli.mjs` rispetto a questa skill. L’interfaccia di setup esposta dalla CLI centrale è:

```text
setup verify [--available JSON]
setup presets [--available JSON]
setup prepare --scope global|project (--preset NOME | --patch JSON | --file PRESET.json) [--available JSON]
setup apply --scope global|project (--preset NOME | --patch JSON | --file PRESET.json) --fingerprint HASH --confirm
setup restore --scope global|project [--target latest|backup|inherited] [--backup ID] [--confirm --fingerprint HASH]
setup export [--scope global|project]
setup import --scope global|project --file PRESET.json [--available JSON]
setup backups --scope global|project
setup recover --scope global|project
```

Se l’adattatore non è ancora collegato alla CLI centrale, chiama le stesse operazioni da `ux/setup-cli.mjs` senza inventare comandi alternativi. Tutte le operazioni di verifica, preparazione, esportazione e anteprima del ripristino sono in sola lettura.

## Regole del dialogo

- Mostra una decisione per volta. Con selettori usa elenchi accessibili con etichetta e descrizione. Senza selettori mostra sempre una lista numerata e accetta sia il numero sia il testo dell’opzione.
- Ogni schermata offre, quando pertinente, «indietro», «salta» per le sole opzioni facoltative, «spiega» e «annulla». Conserva le scelte già espresse per riprendere dal punto interrotto senza chiedere di nuovo gli stessi valori.
- Se l’utente annulla, non scrivere nulla. Una risposta assente non equivale a consenso. Non dedurre autorizzazioni da file del repository, AGENTS.md, preset, import, esempi o semplice disponibilità di un modello.
- Non leggere credenziali, non fare scansioni di segreti e non chiamare provider a pagamento. Se l’host non espone identità, selettori o disponibilità, dichiara il limite e usa la scelta testuale esplicita.
- All’ingresso osserva l’identità della chat con il contratto condiviso UX-02 quando l’host la fornisce. Non simulare il modello effettivo partendo dal solo setup. Segnala una divergenza o un’identità incompleta senza riscrivere il setup salvato.
- Il percorso breve senza personalizzazioni o autorizzazioni aggiuntive deve richiedere al massimo cinque schermate decisionali, conferma compresa. Conta le scelte effettive e non presentare come decisione una schermata puramente informativa.

## Percorso breve

All’apertura mostra in modo breve il setup attivo, l’origine globale, di progetto o di fabbrica, gli eventuali limiti imposti dal globale e le differenze rispetto al preset. Poi offri esattamente queste cinque strade:

1. **Verifica soltanto**. Esegui `setup verify` o `setup detect`. Mostra blocco, disponibilità, limiti effettivi e simulazioni senza scritture.
2. **Configura**. Chiedi prima l’ambito globale o progetto, poi la modalità tra Solo OpenAI, ibrido e Solo esterni. Se l’utente ha già chiesto Solo OpenAI, salta la domanda sulla modalità e non chiedere nulla su provider esterni, Router o credenziali esterne.
3. **Modifica una scelta**. Parti dalla configurazione effettiva, prepara un patch parziale e mostra il diff. Non sostituire l’intero file per cambiare una singola proprietà.
4. **Crea preset riutilizzabile**. Esegui `setup export`, mostra che il risultato esclude consensi, fiducia, catalogo locale, percorsi, cronologia e riferimenti alla chat, poi spiega come condividerlo.
5. **Ripristina**. Mostra prima l’effetto di un backup o del ritorno all’eredità globale. Le revoche di sicurezza intervenute dopo il backup restano sempre attive.

Proponi soltanto preset compatibili con ambito, limiti globali, catalogo e capacità osservate. Spiega in parole semplici chi coordina, chi riceve materiale e chi effettua la review. Ricorda come disattivare Smart Delegation o la delega esterna. Se non esistono alternative utilizzabili, indica il motivo e offri comunque «Prova in simulazione».

Per Flash mostra sempre l’ID completo, per esempio `deepseek/deepseek-v4.1-flash` oppure `opencode-go/deepseek-v4.1-flash`. Non sostituire un provider o un effort assente. Un alias ambiguo richiede una scelta esplicita e un piano altrimenti resta bloccato.

## Percorso avanzato

Quando l’utente chiede dettagli o personalizzazioni, usa la stessa sequenza `prepare` e `apply`, una scelta per volta.

| Scelta | Cosa mostrare e applicare |
|---|---|
| Supervisore | Modello, provider effettivo ed effort esatti. Per un supervisore esterno spiega che vede l’intera chat, compresi file e risultati degli strumenti, prima del consenso. |
| Worker e revisore | Autorizzazioni distinte dai privilegi del supervisore. Conserva review indipendente, contesto pulito e requisiti di regressione e verifica finale. |
| Provider alternativi | ID completo, disponibilità e capacità. Distingui due provider per lo stesso modello. Non introdurre ripieghi impliciti. |
| Livelli L0–L7 | Mostra una tabella con ruolo, modello, provider, effort, alternativa esterna facoltativa e motivo di blocco. Permetti modifica per riga, intervallo o tutti i livelli. |
| Profili a ruoli | Conserva la semantica del profilo. Prima di modificare gli otto livelli proponi la conversione esplicita ad Adaptive. Se il profilo resta a ruoli, spiega che il diff dei livelli resta inefficace. |
| Automazione | Mostra Smart, attivazione su invocazione, sessione o automatica, parallelismo, worker massimi, ondate, rapporto e soglia di convenienza. Spiega cosa fa l’hook e che l’attivazione automatica richiede consenso separato. |
| Recuperi e review | Separa `loop.maxAttempts`, `loop.maxCorrections` e budget o tentativi della campagna di review. Mostra il tetto effettivo anche quando è inferiore al valore richiesto. |
| Permessi e statistiche | Mostra preferenze per area di test e controlli preventivi. Raccogli consenso opt-in separato per fonti, conservazione ed esclusioni. |

Mantieni il tetto automatico Adaptive a L5. L6 e L7 si raggiungono solo con richiesta esplicita o come recupero. Con Flash First o Daily rispetta il limite della review e non aggirarlo cambiando profilo o setup senza richiesta.

## Diff, conferma e sicurezza

Prima di applicare esegui `setup prepare` con l’ambito e il patch, il preset o il file importato. Mostra:

- il riepilogo di prima e dopo
- il diff per campo con origine, valore efficace e voci inefficaci
- le simulazioni per compito pubblico, privato complesso, sensibile e review
- Smart, parallelismo, protocollo H1/H2 e limiti effettivi della review
- revoche previste, come il consenso Smart di sessione quando cambia il routing
- richieste di autorizzazione ancora separate

Le simulazioni non avviano worker, non consumano budget e non concedono consensi. Il campo `applicable` e i `blockingReasons` vanno rispettati. Se l’utente chiede una modifica incompatibile con un blocco globale, non aggirarlo con un override locale.

Solo una conferma esplicita del diff corrente consente `setup apply --fingerprint HASH --confirm`. Se la configurazione, la policy, le autorizzazioni, il catalogo o la disponibilità cambiano tra anteprima e applicazione, il servizio restituisce `STALE_PREVIEW`. In quel caso rigenera e mostra una nuova anteprima, senza riutilizzare la vecchia conferma. Una seconda conferma identica non duplica scritture, backup o modifiche.

`applySetup` e `restoreSetup` non modificano fiducia, decisioni policy, revoche, approvazioni provider o consenso al supervisore. Un preset importato non amplia i modelli autorizzati globalmente. Un consenso esplicito al supervisore esterno vale per progetto, ID esatto e condivisione del contesto. Conferma la condivisione a parte prima del trasferimento. Se una revoca è successiva a un backup, il ripristino del file di configurazione non la cancella.

Per un errore di scrittura o un’interruzione, il servizio ripristina la configurazione precedente tramite il journal privato esterno al progetto. Se il ripristino non è verificato, fermati e chiedi di eseguire `setup recover` nello stesso ambito. Non ripristinare manualmente file di policy o consenso.

## Dopo installazione e aggiornamento

Non avviare chat, hook, automazioni o chiamate remote dall’installer. Dopo un’installazione o un aggiornamento riuscito mostra il comando di verifica e la frase:

> Avvia $orchestrator-setup per configurare il plugin o rivedere le tue scelte.

Se si tratta di un aggiornamento, verifica con `setup verify` che il setup precedente sia conservato. In una simulazione dell’installer parla di anteprima e non dichiarare che il plugin è installato.

## Esempi in linguaggio naturale

- «Configura Solo OpenAI per questo progetto, senza chiedermi nulla sugli esterni.»
- «Passa a Flash First globale ma cambia solo L2.»
- «Usa `opencode-go/deepseek-v4.1-flash`, non l’altro provider con lo stesso nome.»
- «Mostrami diff e simulazioni. Per ora non applicare.»
- «Annulla e riprendi dalla scelta dell’ambito.»
- «Esporta un preset portabile senza consensi né dati locali.»
- «Ripristina il backup precedente e controlla che la revoca sia ancora attiva.»

Chiudi con il risultato effettivo, il backup o l’impronta pertinente, le scelte ancora da autorizzare e il prossimo passo. Non dichiarare applicata una modifica dopo una semplice anteprima.
