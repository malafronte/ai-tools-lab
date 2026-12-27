# Configurare Codex Orchestrator in chat

## Che differenza c’è tra profilo e preset?

Il **profilo** è la regola con cui Codex sceglie il modello e il livello di ragionamento per un incarico. **Adaptive** valuta ogni compito in base a complessità, rischio e incertezza. **Economy**, **Balanced** e **Performance** usano invece assegnazioni per ruolo, per esempio sviluppo, test o revisione.

Il **preset** è un insieme di impostazioni pronte da applicare. Può scegliere il profilo, stabilire quali provider usare, indicare chi coordina la chat e impostare limiti o preferenze Smart. Applicarlo può sostituire personalizzazioni nello stesso ambito.

**Un esempio concreto.** Sia `openai-only` sia `daily` usano il profilo **Adaptive**. Con il primo lavorano solo modelli OpenAI. Il secondo prevede anche DeepSeek Flash per i compiti leggeri e abilita Smart su richiesta. Passando dall’uno all’altro puoi quindi cambiare provider senza cambiare profilo. Se chiedi solo «Usa Adaptive», i provider già autorizzati restano gli stessi.

**Smart Delegation** risponde a un’altra domanda. Conviene rispondere direttamente, delegare o suddividere il lavoro? Puoi attivarla anche con Solo OpenAI. Per la modalità automatica serve un consenso separato.

## Chiedi una guida passo per passo

Dopo l’installazione apri una nuova chat nella cartella del progetto. Seleziona **@Codex Orchestrator** dal menu delle menzioni oppure richiama la skill `$orchestrator-setup`. Puoi rispondere con il nome dell’opzione, usare il selettore o scrivere il numero mostrato in quel momento.

> @Codex Orchestrator guidami nella configurazione. Prima dimmi quali impostazioni eredito e quali valgono solo per questo progetto. Fammi una domanda alla volta.

## Un esempio di prima configurazione

| Chi parla | Conversazione di esempio |
|---|---|
| Agente | Il progetto eredita una configurazione ibrida. Vuoi usare solo OpenAI, combinare OpenAI e altri provider o usare solo provider esterni? |
| Tu | Solo OpenAI, per tutti i progetti. |
| Agente | Preferisci che coordini il modello della chat o vuoi usare sempre Astra? |
| Tu | Segui la chat. Mostrami cosa cambierebbe con OpenAI Only. |
| Agente | Il preset globale esclude i provider esterni e segue la chat. Ti mostro le differenze rispetto ai livelli attuali, le simulazioni e l’impronta dell’anteprima. |
| Tu | Confermo questa anteprima. Applica e verifica. |

Le opzioni dipendono dai modelli disponibili e dalle regole globali. Con **Solo OpenAI** salti la domanda sui dati da condividere con altri provider. Se scegli la modalità ibrida, indica se ammetti materiale pubblico o anche codice privato. I dati sensibili e la condivisione della chat con un supervisore esterno richiedono autorizzazioni distinte.

Controlla soprattutto **ambito**, **supervisore** e **modelli assegnati ai livelli**. Un preset può sostituire personalizzazioni. Puoi rispondere «spiega», «indietro» o «annulla» prima del salvataggio. Se nel frattempo cambia la configurazione, chiedi una nuova anteprima.

## Cambiare una scelta

| Obiettivo | Messaggio da copiare |
|---|---|
| Confrontare due profili | «Confronta Adaptive e Balanced per questo progetto. Mostrami chi svilupperebbe e chi farebbe la revisione. Per ora simula soltanto.» |
| Cambiare solo profilo | «Passa ad Adaptive solo in questo progetto. Mantieni i provider autorizzati e segnalami le impostazioni che perderebbero effetto.» |
| Cambiare preset | «Confronta Daily e Flash First con il mio preset. Se sono compatibili, prepara l’anteprima di Daily per questo progetto.» |
| Capire un blocco | «Perché questo progetto non può usare Flash? Controlla il limite globale, la disponibilità e le autorizzazioni senza modificarli.» |
| Tornare alle impostazioni globali | «Mostrami cosa perderei eliminando le personalizzazioni del progetto. Aspetta la mia conferma prima del ripristino.» |

## Attivare Smart Delegation

> @Codex Orchestrator guidami nella configurazione globale di Smart Delegation. Mantieni Solo OpenAI e aiutami a scegliere quando delegare, quanti agenti usare e quanto devono essere lunghi i rapporti.

1. **Scegli quando valutare la delega.** Su richiesta esplicita, per la sessione o in automatico. Se vuoi estendere il consenso a più chat, scegli automatica.
2. **Indica i limiti.** Per esempio «Massimo 3 avvii totali per richiesta, distribuiti su 2 ondate». Anche un sostituto conta come avvio.
3. **Scegli la soglia.** «Mantieni 1.500 token di risparmio netto stimato nella chat e 600 token per rapporto». Il risparmio di contesto tiene conto di coordinamento, rapporto e verifica. Il consumo complessivo può aumentare.
4. **Controlla e conferma l’anteprima.** Il salvataggio configura Smart. Per autorizzare l’automazione scegli poi **una** delle opzioni seguenti.

| Dove e per quanto | In chat | Da terminale |
|---|---|---|
| Questa chat per 12 ore | «Autorizzo la modalità automatica solo qui per 12 ore.» | `cxo smart activate auto --ttl-hours=12` |
| Tutte le chat del progetto | «Autorizzo Smart in questo progetto fino a revoca.» | `cxo smart activate auto --scope project --permanent` |
| Tutti i progetti per un giorno | «Autorizzo Smart globalmente per 24 ore.» | `cxo smart activate auto --scope global --ttl-hours=24` |
| Tutti i progetti fino a revoca | «Autorizzo Smart Delegation automatica globale permanente fino a revoca esplicita.» | `cxo smart activate auto --scope global --permanent` |

Per il promemoria automatico controlla **Settings → Hooks** o `/hooks` nella CLI. Verifica e autorizza **codex-orchestrator → UserPromptSubmit**. L’hook ricorda all’agente di valutare la richiesta. Una domanda semplice può ricevere una risposta diretta. Restano necessari una chat identificabile, strumenti disponibili e permessi adeguati.

## Verificare o revocare

> Mostrami il consenso effettivo in questa chat e quelli registrati per progetto e globalmente. Cosa succederà alla scadenza della sessione?

Con `cxo smart status` controlla `activation.scope` e `activation.grants`. Se la sessione scade ma `activation.grants.global.permanent` è vero e il consenso globale è attivo, la chat eredita il consenso globale salvo regole di progetto. I blocchi espliciti prevalgono.

| In chat | Da terminale |
|---|---|
| «Disattiva Smart solo in questa chat.» | `cxo smart off` |
| «Escludi questo progetto dall’automazione globale.» | `cxo smart off --scope project` |
| «Rimuovi l’esclusione del progetto e verifica cosa eredita.» | `cxo smart clear-activation --scope project` |
| «Revoca Smart ovunque e blocca anche i consensi locali.» | `cxo smart off --scope global` |

Rimuovere una regola con `clear-activation` può rendere di nuovo efficace un altro consenso. Per interrompere l’automazione usa `off`.

## Ripetere il setup da terminale

Per il primo esempio usa questi comandi in sequenza. Fermati dopo `prepare` per leggere l’anteprima. Sostituisci `IMPRONTA` con il valore restituito solo se approvi le modifiche.

```sh
cxo setup verify
cxo setup prepare --scope global --preset openai-only
cxo setup apply --scope global --preset openai-only --fingerprint IMPRONTA --confirm
cxo setup verify
cxo smart status
```

Per una modifica circoscritta usa `project` al posto di `global` sia in anteprima sia in applicazione. Per cambiare soltanto il profilo, prepara ad esempio `cxo setup prepare --scope project --patch '{"profile":"Adaptive"}'` e usa lo stesso patch quando confermi.

[Primi passi](QUICKSTART.md) · [Preset e ripristino](UX-SETUP.md) · [Panoramica](README.md)
