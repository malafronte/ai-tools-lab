# UX-04 e UX-05 · Servizio di setup, guida e installazione

**Profilo** e **preset** rispondono a due esigenze diverse. Il profilo determina come vengono scelti i modelli per ogni incarico. Il preset applica più impostazioni insieme e può includere un profilo. Per esempio, `openai-only` e `daily` usano entrambi **Adaptive**, ma solo il secondo prevede anche worker esterni. **Smart Delegation** decide quando delegare e si può configurare separatamente.

[Prova il percorso in chat](GUIDA-IN-CHAT.md) con `$orchestrator-setup`. L’agente e la CLI usano lo stesso servizio per preparare, verificare e applicare le modifiche.

## Percorso breve, etichette e preset

Il percorso guidato è ridotto a **tre scelte**, una per volta, senza esporre chiavi JSON tecniche al primo passaggio:

1. **Dove possono lavorare i worker?** Solo OpenAI, Ibrido (consigliato) o Solo esterni.
2. **Che tipo di dati possono vedere i modelli esterni?** `public`, `private` o `sensitive`. La scelta è saltata quando al passo 1 si è scelto Solo OpenAI.
3. **Quale preset applicare?** I quattro preset principali.

Le etichette umane sostituiscono i numeri storici ovunque:

| Dominio | Etichette |
|---|---|
| Rischio dati | `public` / `private` / `sensitive` |
| Complessità | `trivial` / `simple` / `moderate` / `complex` |
| Incertezza | `low` / `medium` / `high` |

I numeri `0`/`1`/`2` (e `3` per la complessità) restano accettati in retrocompatibilità, ma la guida mostra solo le etichette.

| Preset principale | Modalità | A cosa serve |
|---|---|---|
| `openai-only` | Solo OpenAI | Tutto internamente, nessun invio esterno. |
| `daily` | Ibrido | Flash per i worker leggeri, OpenAI per il coordinamento. |
| `flash-first` | Ibrido | DeepSeek Flash per i worker, supervisione della chat. |
| `external-only` | Solo esterni | Supervisione e worker su provider esterni autorizzati. |

I preset principali usano `supervisor: "follow-chat"`: a coordinare è il modello della chat in uso e `recommendedSupervisor` (per esempio GPT-6.3 Astra medium) resta un consiglio facoltativo e informativo, non un modello cablato. In Solo OpenAI un modello esterno resta bloccato anche se compare come consiglio; per un supervisore esterno serve il consenso esplicito al contesto. La forma storica dell'oggetto `{ model, effort }` resta valida.

I permessi si gestiscono con i comandi rapidi `trust`, separati dal cambio preset:

```text
cxo trust status
cxo trust allow <provider-o-id> --up-to public|private|sensitive [--role worker|reviewer|supervisor] [--scope project|global]
cxo trust deny <provider-o-id> [--scope project|global]
```

`cxo setup apply` non modifica mai fiducia, revoche, decisioni policy, approvazioni o consenso al supervisore: un preset o un import non concedono permessi. [Dettagli sui provider](PROVIDER.md).

## Proprietà e file

| Percorso | Responsabilità |
|---|---|
| `plugins/codex-orchestrator/ux/setup.mjs` | Rilevamento, preparazione, applicazione, ripristino, export, import, backup, journal e recupero |
| `plugins/codex-orchestrator/ux/setup-cli.mjs` | Adattatore strutturato pronto per la CLI centrale UX-12 |
| `plugins/codex-orchestrator/ux/setup-guide.mjs` | Macchina a stati pura per il dialogo numerato, annullabile e riprendibile |
| `plugins/codex-orchestrator/skills/orchestrator-setup/SKILL.md` | Percorso breve e avanzato per l’utente |
| `plugins/codex-orchestrator/skills/orchestrator-config/SKILL.md` | Percorso esperto allineato allo stesso contratto |
| `install.mjs` | Messaggio finale, invito a `$orchestrator-setup` e distinzione fra anteprima e installazione |
| `ux-setup.test.mjs` | Prove sintetiche A01–A08 e A30 per il confine setup |

Gli altri moduli `ux/identity*.mjs`, `ux/policy*.mjs`, `engine.mjs` e `cli.mjs` restano di proprietà dei rispettivi ticket.

## API di `ux/setup.mjs`

Ogni input accetta `schemaVersion: 1` quando indicato. I campi sconosciuti vengono rifiutati con `SETUP_UNKNOWN_FIELD`. Il contesto comune è `{ schemaVersion, codexHome, projectRoot, projectKey, now, sensitive, env }`. `projectRoot` è obbligatorio per l’ambito `project`. `now` è un istante UTC con millisecondi. `env` permette al chiamante di passare in modo esplicito `CODEX_ORCHESTRATOR_SENSITIVE`, senza leggere l’ambiente reale dentro le funzioni pure.

### `detectSetup(input)` e `verifySetup(input)`

Sono in sola lettura. Restituiscono:

- setup attivo, origine `factory`, `global` o `project`, preset globale e locale
- riepilogo della configurazione risolta e dei limiti globali
- policy sintetica, revoche e sorgente della fiducia
- preset catalogati con compatibilità, capacità richieste e motivi di indisponibilità
- differenze rispetto al preset attivo
- motivi di blocco e modelli mancanti rispetto a `available`
- fatti su Smart, parallelismo, protocollo H1/H2 e limiti effettivi review
- presenza di un journal da recuperare per progetto o globale

`available` accetta la mappa `{ "modello-o-provider/modello": ["effort", …] }` oppure l’elenco di rotte usato da Smart. Non viene dedotto dal catalogo. Senza `available`, le simulazioni sono dichiarate come tali.

### `prepareSetup(input)`

Input: `{ scope: "global" | "project", preset?, patch?, available? }` più il contesto. `preset` può essere il nome di un preset catalogato oppure un oggetto portabile già validato. `patch` è un oggetto parziale. Possono essere indicati insieme e vengono composti nell’ordine, preservando le proprietà non toccate.

La risposta contiene almeno:

```js
{
  schemaVersion: 1,
  scope: 'project',
  action: 'patch' | 'preset' | 'import',
  proposed: { setup, profile, mode, supervisor, parallel, /* … */ },
  before: { /* riepilogo risolto */ },
  after: { /* riepilogo risolto */ },
  diff: [{
    field, path, before, after, beforeSet, afterSet,
    beforeOrigin, origin, effectiveOrigin,
    effectiveBefore, effectiveAfter,
    effect: 'effective' | 'ineffective' | 'blocked',
    reason, note, revokes
  }],
  fingerprint,
  preconditions,
  simulations: [/* public, private, sensitive, review */],
  effects: { smart, parallel, help, review, automaticCeiling, requestedLevels, consumptions },
  revocations,
  authorizationRequirements,
  blockingReasons,
  applicable,
  preserved: { policy: true, revocations: true, trust: true, providerApprovals: true, supervisorConsent: true },
  writes: false
}
```

`fingerprint` è SHA-256 del diff, delle precondizioni, della configurazione candidata, delle simulazioni e delle revoche previste. `preconditions` distingue configurazioni, stato di sicurezza, disponibilità e catalogo. `diff` conserva l’origine di ogni campo e spiega le scelte inefficaci, per esempio una modifica L2 bloccata dalla regola Flash First o un livello di un profilo non attivo.

Le simulazioni coprono compito pubblico semplice, compito privato complesso, compito sensibile e review indipendente. Non creano run, worker, prenotazioni o budget e non concedono consensi. Con disponibilità esplicita, una rotta mancante blocca il piano senza sostituzioni implicite.

### `applySetup(input)`

Input aggiuntivi obbligatori: `fingerprint` e `confirm: true`. Il servizio acquisisce un lock per ambito sotto `CODEX_HOME`, recupera un eventuale journal, rilegge configurazione, policy, autorizzazioni, controlli e disponibilità, rigenera il preview e confronta l’impronta. Una divergenza produce `STALE_PREVIEW`. Una conferma ripetuta sullo stesso contenuto è idempotente e non crea un secondo backup.

Prima della scrittura salva un backup privato con la sola configurazione precedente. Scrive un journal prima di sostituire il file, scrive la configurazione con file temporaneo e rename atomico, rilegge il contenuto e verifica l’impronta. In caso di errore ripristina la configurazione precedente. Se il routing cambia revoca le attivazioni Smart di sessione dell’ambito. Non scrive mai trust, decisioni policy, revoche, approvazioni provider o consensi del supervisore.

La risoluzione legge lo store policy UX v1 tramite `policy-store.mjs`. Se lo store non contiene `legacyProviders`, legge in sola lettura anche gli eventuali file storici in `orchestrator/sensitive-trust`, senza migrarli o riscriverli. Le revoche esplicite e i dinieghi puntuali restano autorevoli.

### `restoreSetup(input)` e `resetSetup(input)`

`target` vale `latest`, `backup` con `backupId`, oppure `inherited` per l’ambito progetto. Senza `confirm: true` restituisce un’anteprima `dryRun` con diff, simulazioni e impronta. Con conferma rilegge le stesse precondizioni, ripristina il backup e mantiene intatte le revoche e la policy correnti. Un backup di configurazione non contiene dati di fiducia o consenso. Per `inherited`, un setup personalizzato richiede di scegliere un backup o di modificare chiavi singole.

### `exportPreset`, `parsePortablePreset`, `importPortablePreset`, `readPortablePresetFile`

`exportPreset({ scope? })` produce:

```js
{
  schemaVersion: 1,
  kind: 'cxo-setup-preset',
  basedOn,
  profile,
  providerPolicy: { mode, openaiOnly, allowedModels, maxExternalRisk },
  profiles: { /* solo profilo attivo */ },
  loop: { maxAttempts },
  smartDelegation: { /* attivazione forzata a "invoked" */ }
}
```

L’export esclude catalogo locale, feedback, learning, controlli di sessione, fiducia, decisioni policy, revoche, approvazioni, percorsi assoluti, project key, chat ref, credenziali e segreti. `parsePortablePreset` rifiuta schema futuro, tipo errato, campi sconosciuti e campi di sicurezza. Un’attivazione Smart `auto` o `session` viene declassata a `invoked` con avviso.

Un preset portabile importato nell’ambito progetto può descrivere modelli esterni, ma il risolutore li filtra con le autorizzazioni correnti. Un import globale non può aggiungere modelli a `externalModels` globale. Un preset catalogato applicato esplicitamente all’ambito globale conserva la semantica storica della configurazione globale, sempre con conferma del diff. In nessuno dei due casi vengono modificati gli archivi di fiducia, policy o consenso.

### `listBackups`, `recoverSetup`, `setupPaths`

`setupPaths({ ...contesto, scope? })` restituisce i percorsi locali, il lock, il journal e la cartella backup dell’ambito. `listBackups` legge solo metadati e verifica l’hash del contenuto. `recoverSetup` completa un journal già scritto oppure ripristina il backup. Un journal incoerente produce `SETUP_JOURNAL_INVALID` e non viene eseguito.

## Stato locale, backup e journal

Tutto lo stato temporaneo e i backup stanno in:

```text
$CODEX_HOME/orchestrator/ux-setup/v1/
  backups/<global|projectKey>/<backupId>.json
  journals/<global|projectKey>.json
  locks/<global|projectKey>.lock
```

`CODEX_HOME` deve stare fuori dalla radice del progetto. I file di configurazione, backup e journal non possono essere collegamenti simbolici o hard link. Le directory private vengono create con permessi `0700` e i file con `0600` quando la piattaforma li supporta. `projectKey` deriva dal percorso reale del progetto ed è già usato da Smart.

Il lock impedisce due writer del servizio nello stesso ambito. La doppia protezione basata su impronta rileva anche scritture esterne concorrenti. Un lock rimasto dopo un’interruzione forzata richiede verifica manuale. Il journal copre interruzioni tra backup, scrittura e verifica e non contiene dati di policy.

## Decisioni di progetto

| Vincolo | Scelta | Effetto | Ripristino |
|---|---|---|---|
| Stato temporaneo fuori dal repository | Backup, journal e lock in `$CODEX_HOME`, preferenze guida solo in memoria | Un clone non eredita consensi o passaggi | Rimuovere la cartella dell’ambito o riapplicare una configurazione |
| Revoca diversa dal cambio preset | Il cambio routing revoca le attivazioni Smart di sessione, senza toccare revoche policy | Restano i blocchi e i consensi di progetto e globali | Controllare le regole efficaci con `cxo smart status` |
| Disponibilità non dedotta | `available` è un input distinto dal catalogo | Un modello catalogato ma assente blocca il piano | Fornire disponibilità aggiornata e ripetere il preview |
| Doppio writer e conferma | Lock ambito più impronta completa del diff e delle precondizioni | Conflitti e conferme obsolete vengono respinti | Rigenerare il preview e confermare l’impronta corrente |
| Identità non osservabile | Il setup non simula il supervisore effettivo | La guida mostra il limite tramite UX-02 | Osservazione dell’host o nuova chat verificata |

## Adattatore CLI per UX-12

`ux/setup-cli.mjs` non stampa, non legge `process.argv` e non termina il processo. Esporta `runSetupCli(args, ctx)` e `setupCliCommand`, più `setupDetectAdapter`, `setupPrepareAdapter`, `setupApplyAdapter`, `setupRestoreAdapter`. Accetta un `ctx` esplicito con `codexHome`, `projectRoot`, `projectKey`, `now`, `sensitive` ed `env`.

Comandi supportati:

```text
setup verify [--available JSON]
setup presets [--available JSON]
setup prepare --scope global|project (--preset NOME | --patch JSON | --file PRESET.json) [--available JSON]
setup apply --scope global|project (--preset NOME | --patch JSON | --file PRESET.json) --fingerprint HASH --confirm
setup restore --scope global|project [--target latest|backup|inherited] [--backup ID] [--confirm --fingerprint HASH]
setup reset --confirm --fingerprint HASH
setup export [--scope global|project]
setup import --scope global|project --file PRESET.json [--available JSON]
setup backups --scope global|project
setup recover --scope global|project
setup paths [--scope global|project]
```

Per `import` e `prepare --file` il file deve essere regolare, non collegato e sotto 512 KiB. `@file` è accettato per `--patch` e `--available`. L’adattatore restituisce gli errori con `code` stabile, per esempio `STALE_PREVIEW`, `SETUP_BUSY`, `SETUP_BLOCKED`, `SETUP_CONFIRMATION_REQUIRED`, `SETUP_INVALID_CONFIG`, `SETUP_INVALID_PROJECT_CONFIG`, `SETUP_UNSAFE_PATH`, `SETUP_CONSENT_FORBIDDEN`, `SETUP_UNSUPPORTED_SCHEMA`, `SETUP_BACKUP_NOT_FOUND`, `SETUP_JOURNAL_INVALID` e `SETUP_RECOVERY_REQUIRED`.

## Guida `$orchestrator-setup`

`ux/setup-guide.mjs` espone `createGuideState`, `reduceGuide`, `guideView` e `guideIsBrief`. La macchina a stati non legge file. Le azioni sono `choose`, `back`, `skip`, `explain`, `cancel` e `resume`. Ogni schermata espone scelte numerate, descrizione, spiegazione e indicazione di `indietro`, `salta`, `spiega` e `annulla`.

Il percorso breve `Configura` con ambito, modalità, preset e conferma occupa cinque decisioni comprese la conferma. Se l’utente indica già Solo OpenAI, la modalità viene saltata e il filtro mostra solo preset OpenAI. `cancel` conserva le risposte già date e `resume` riparte dalla decisione interrotta. Un valore già specificato non viene richiesto di nuovo.

La skill `orchestrator-setup` descrive il percorso breve, il percorso avanzato, gli esempi in linguaggio naturale, la conferma obbligatoria dell’impronta, le autorizzazioni separate e il comportamento dopo installazione o aggiornamento. `orchestrator-config` rimanda allo stesso contratto per l’uso esperto.

## Installer

`install.mjs` esporta `completionMessage({ version, updated, dryRun, verifyCommand })` e lo usa al termine di `install`.

- Dopo un’installazione reale mostra `Installato codex-orchestrator@orchestrator-local <versione>`, il comando `Verifica: codex-orchestrator status` e la frase «Avvia $orchestrator-setup per configurare il plugin o rivedere le tue scelte.»
- In un aggiornamento segnala che il setup esistente è stato conservato.
- In `--dry-run` mostra solo righe `[ANTEPRIMA]`, dichiara che nessuna modifica è stata eseguita e non stampa il messaggio di installazione riuscita.
- L’installer non avvia chat, hook, automazioni o chiamate remote. `init global` continua a non sovrascrivere una configurazione esistente.

## Verifica prevista

La suite `ux-setup.test.mjs` usa solo directory temporanee, profili sintetici, `codexHome` e `projectRoot` espliciti. Non legge `~/.codex`, configurazioni reali o il repository corrente. Copre:

- A01, messaggio installer, aggiornamento e dry run senza scritture
- A02, guida numerata Solo OpenAI, annullamento, ripresa, ritorno e limite di cinque schermate
- A03, ID esatti, due provider per Flash e rotta mancante bloccata
- A04, diff parziale, modifica inefficace, livelli multipli, profili a ruoli, effort incompatibile e tetto L5
- A05, blocco globale, file ostile, import senza ampliamento di consenso ed export portabile
- A06, revoca puntuale, fiducia e nessun trasferimento fra provider
- A07, anteprima obsoleta, lock, doppia conferma, backup, journal e ripristino con revoche
- A08, simulazioni pubbliche, private, sensibili e review senza consumi, con Smart, parallelismo, H e limiti review
- Adattatore CLI two-phase e adapter diretti

Dopo la scrittura dei file è stata eseguita soltanto la verifica sintattica con `node --check`. L’esecuzione della suite e dell’integrazione appartiene al controllo centralizzato.
