# Codex Orchestrator (`cxo`) v4.0

**Codex Orchestrator** è un plugin nativo per **OpenAI Codex** che sceglie e coordina automaticamente il modello e il livello di ragionamento più adatti a ciascun compito, aiutandoti a lavorare più velocemente e a contenere i costi.

A ogni turno il modello della chat valuta tre possibilità. Può rispondere direttamente, delegare una parte del lavoro oppure affidare un compito completo a un subagente. Se una parte ha un risultato verificabile, può procedere in parallelo o beneficia di una verifica indipendente e ha una rotta di delega, la chat avvia il subagente appena la individua. Il modello principale coordina il lavoro, integra i contributi e verifica il risultato.

Funziona subito con i soli modelli **OpenAI**. Quando vuoi delegare parte del lavoro a modelli esterni economici (come DeepSeek su OpenRouter o altri provider), si appoggia a **[Codex Router (guida in questo repository)](../../codex-router/README.md)** ([progetto ufficiale `duolahypercho/codex-router`](https://github.com/duolahypercho/codex-router)). Include inoltre una dashboard locale per tenere sotto controllo consumi e risparmi.

## Esempi di utilizzo in Codex (chat diretta e piani articolati)

Prima di provare questi esempi, completa l'[Installazione rapida](#installazione-rapida) del plugin, poi apri **Settings → Hooks → codex-orchestrator → UserPromptSubmit** in Codex (oppure `/hooks` nella CLI) per fare **Trust** dell'hook e avvia una nuova chat. Solo da quel momento puoi scrivere normalmente in chat senza nominare `cxo` né `$orchestrate`: il modello della chat decide se risolvere direttamente o delegare in base al preset attivo. Usa `$orchestrate`, `$setup` o `$analytics` solo quando vuoi un'azione esplicita.

### A. Chat diretta — 3 prompt naturali per attivare la delega automatica

Prova questi tre esempi con il preset **`hybrid`**. La scelta dipende dal contesto e dai modelli disponibili. Nella scheda **Conversazioni** della dashboard puoi verificare se è stato avviato un subagente.

#### 1. Esplorazione codebase → delega su `fast` (`deepseek/deepseek-v4.1-flash`, effort `low`)

*(Apri la chat sul repository del plugin, oppure su un qualunque tuo progetto adattando il percorso della cartella.)*

```text
Esplora la cartella plugins/codex-orchestrator e fammi una mappa sintetica dei moduli principali, del ruolo di ciascuno e di come interagiscono tra loro, senza modificare alcun file.
```

#### 2. Review indipendente → delega su `strong` (`deepseek/deepseek-v4.1-flash`, effort `max`, `fork_turns="none"`)

```text
Fai una review indipendente in sola lettura di plugins/codex-orchestrator/routing.mjs e config.mjs: segnala eventuali edge case, errori di validazione o comportamenti non ovvi.
```

#### 3. Due analisi in parallelo → 2 worker simultanei su `deepseek/deepseek-v4.1-flash`

```text
Svolgi queste due verifiche in parallelo senza modificare file:
1. Estrai l'elenco completo di comandi e flag gestiti in plugins/codex-orchestrator/cli.mjs.
2. Confrontalo con docs/cli.md e segnala eventuali comandi o opzioni mancanti nella documentazione.
```

A ogni richiesta l’hook calcola in memoria le opzioni di `cxo route`. Il modello sceglie ruolo e complessità per ciascuna parte. Se la parte ha un risultato verificabile, può procedere in parallelo o beneficia di una verifica indipendente e la rotta prevede la delega, il modello avvia il worker prima di svolgerla. Il routing ordinario avviene senza messaggi dedicati né processi aggiuntivi.

### B. Piano di lavoro articolato multi-ticket di prova (`demo-v4`)

*(Apri Codex in una cartella vuota di prova, per esempio `cxo-v4-demo`, oppure lascia che inizializzi lì il repository Git.)*

#### 1. Primo prompt — Chiedi all'agente di preparare il piano di lavoro

```text
Voglio creare una piccola libreria Node.js di prova in questa cartella (`text-utils` con funzioni `slugify`, `truncate` e `wordCount`), un README in italiano, i test automatici e una review finale.

Non scrivere ancora il codice: prepara prima un piano di lavoro multi-ticket per Codex Orchestrator (`cxo`) salvandolo nel progetto e validalo, prevedendo implementazione e documentazione in parallelo, poi i test e infine una review indipendente. Mostrami il piano prima di iniziare.
```

#### 2. Secondo prompt — Chiedi all'agente di eseguire il piano con `cxo`

```text
Esegui il piano di lavoro fino in fondo con Codex Orchestrator usando worktree Git separati per i task in parallelo (senza fare `git push`) e chiudi con una review indipendente (massimo 2 round se emergono problemi reali). Tieni il riepilogo in chat sobrio: indica solo i task delegati, i modelli usati e l'esito finale.
```

<details>
<summary>Esempio del piano generato dall'agente (<code>.orchestrator/plans/demo-v4.json</code>)</summary>

```json
{
  "schemaVersion": 1,
  "planId": "demo-v4",
  "title": "Mini libreria text-utils con test e autoreview",
  "autonomyMode": "full-until-blocked",
  "useWorktrees": "always",
  "phases": [
    {
      "phaseId": "P1",
      "title": "Implementazione parallela e documentazione",
      "tickets": [
        {
          "ticketId": "T-01",
          "title": "Crea src/text-utils.mjs con slugify(str), truncate(str, max) e wordCount(str) gestendo accenti e spazi multipli",
          "role": "develop",
          "complexity": "low",
          "files": ["src/text-utils.mjs"]
        },
        {
          "ticketId": "T-02",
          "title": "Crea README.md in italiano con esempi d'uso per slugify, truncate e wordCount",
          "role": "docs",
          "complexity": "low",
          "files": ["README.md"]
        }
      ]
    },
    {
      "phaseId": "P2",
      "title": "Verifica automatica",
      "tickets": [
        {
          "ticketId": "T-03",
          "title": "Crea test/text-utils.test.mjs (node:test) coprendo casi limite, accenti e stringhe vuote ed esegui node --test",
          "role": "test",
          "complexity": "medium",
          "dependsOn": ["T-01", "T-02"],
          "files": ["test/text-utils.test.mjs"]
        }
      ]
    },
    {
      "phaseId": "P3",
      "title": "Autoreview indipendente",
      "tickets": [
        {
          "ticketId": "T-04",
          "title": "Review indipendente di src/text-utils.mjs, README.md e test/text-utils.test.mjs: segnala bug, incoerenze tra codice e doc o edge case mancanti",
          "role": "review",
          "complexity": "medium",
          "dependsOn": ["T-03"]
        }
      ]
    }
  ]
}
```

</details>

#### Cosa aspettarti di vedere (con il preset `hybrid`)

- Dopo il **primo prompt**, hai solo il piano salvato e validato in `.orchestrator/plans/demo-v4.json`, pronto per eventuali modifiche prima di partire.
- Con il **secondo prompt**, nessuna richiesta di consenso o blocco interno prima di delegare:
  - **Fase P1:** `T-01` e `T-02` lanciati in parallelo su due worktree distinti (`deepseek/deepseek-v4.1-flash`, effort `low`), poi uniti su `main` e ripuliti.
  - **Fase P2:** `T-03` su `deepseek/deepseek-v4.1-flash` (`high`) con test verdi.
  - **Fase P3 (autoreview):** `T-04` con `fork_turns="none"` su `deepseek/deepseek-v4.1-flash` (`max`). Se vuoi invece forzare `gpt-6.3-astra` (`high`) come revisore indipendente, cambia solo `"complexity": "high"` su `T-04`.
- **Alla fine:** lancia `cxo dashboard` (o `$analytics`) per verificare le richieste tracciate nella dashboard risparmi.

### C. Dashboard e risparmi (da chat o da terminale)

**Da chat Codex:**

```text
$analytics mostrami i risparmi suddivisi per provider e apri la dashboard locale
```

**Da terminale (CLI):**

```powershell
cxo dashboard
cxo analytics savings --mode all --compact
```

La dashboard gira in locale su `127.0.0.1` usando `~/.codex/orchestrator/analytics/analytics.db` (schema v5) ed esclude automaticamente `codex-auto-review` dai risparmi.

> Vuoi approfondire piani DAG, worktree paralleli o invocare direttamente i comandi CLI? Vedi [docs/piani-e-worktree.md](docs/piani-e-worktree.md) e [docs/cli.md](docs/cli.md).

## Installazione rapida

### Opzione A — Da agente AI (1 prompt, fa tutto l'agente)

Il modo più semplice è far puntare il tuo agente AI (**Codex**, **Claude Code**, **OpenCode** o **Antigravity**) direttamente alla pagina [INSTALL.md](INSTALL.md) del repository: l'agente legge il runbook, clona il repo se serve, esegue l'installer, verifica con `cxo status` e ti dice gli ultimi due clic da fare in Codex.

**Se non hai ancora clonato il repository:**

```text
Leggi https://github.com/malafronte/ai-tools-lab/blob/main/codex/codex-orchestrator/INSTALL.md e segui tutte le istruzioni per installare Codex Orchestrator (cxo) v4 sul mio PC, verifica con `cxo status` e dimmi i passi finali da fare in Codex.
```

**Se hai già clonato il repository:** indica il percorso locale `codex/codex-orchestrator/INSTALL.md`. Puoi aggiungere subito in coda anche il preset che preferisci (es. *«...e imposta il preset `hybrid` globalmente»*).

### Opzione B — Da terminale (CLI)

```powershell
node install.mjs          # oppure .\install.ps1 su Windows
cxo status                # verifica preset e fasce attive
```

Esegui `cxo setup verify` dopo ogni aggiornamento. Se leggi `modified`, verifica il comando in **Settings → Hooks → codex-orchestrator → UserPromptSubmit** e scegli **Trust**. Consulta la [tabella degli stati](docs/cli.md#diagnostica-dellhook) per gli altri esiti. La dashboard lo controlla all’apertura, quando torna in primo piano e ogni minuto finché la pagina è visibile. Anche `start.mjs` avvisa prima di avviare una sessione. Se Codex blocca l’hook, l’avviso resta disponibile tramite questi canali.

Poi apri una nuova chat in Codex e approva l'hook `UserPromptSubmit` in **Settings → Hooks** (`/hooks`): da quel momento **non serve richiamare il plugin a ogni messaggio** perché Root è il modello della chat e delega da solo secondo il preset attivo. Usa esplicitamente le **3 skill** (`$orchestrate`, `$setup`, `$analytics`) solo per comandi mirati. Vedi [INSTALL.md](INSTALL.md) per prerequisiti, opzioni, aggiornamento, rimozione e rollback.

## I 3 preset inclusi e come personalizzarli

| Preset | Quando usarlo | `fast` | `standard` | `strong` | `escalation` |
| --- | --- | --- | --- | --- | --- |
| **`openai`** *(default)* | Solo OpenAI, zero dipendenze esterne | `gpt-6-luna` (`low`) | `gpt-6.2-sol` (`medium`) | `gpt-6.2-sol` (`xhigh`) | `gpt-6.3-astra` (`high`) |
| **`hybrid`** | Chat OpenAI + worker economici via `codex-router` | `deepseek/deepseek-v4.1-flash` (`low`) | `deepseek/deepseek-v4.1-flash` (`high`) | `deepseek/deepseek-v4.1-flash` (`max`) | `gpt-6.3-astra` (`high`) |
| **`external`** | Tutto su modelli esterni via `codex-router` | `deepseek/deepseek-v4.1-flash` (`low`) | `deepseek/deepseek-v4.1-flash` (`high`) | `deepseek/deepseek-v4.1-flash` (`max`) | `deepseek/deepseek-v4-pro` (`high`) |

> **Nota su `codex-router`:** il preset **`openai`** funziona subito senza dipendenze esterne. I preset **`hybrid`** ed **`external`**, i modelli nel formato `<provider>/<modello>` e la telemetria dei costi esterni nella dashboard si appoggiano a **[Codex Router (guida in questo repository)](../../codex-router/README.md)** ([progetto ufficiale `duolahypercho/codex-router`](https://github.com/duolahypercho/codex-router)).

### Cambiare preset o configurare un profilo con i tuoi modelli (da agente AI o da CLI)

**Da agente AI / chat Codex (senza terminale):**

*Cambiare preset globale:*

```text
$setup cambia il preset globale di Codex Orchestrator su `hybrid` (così tengo OpenAI in chat e delego i worker via codex-router) e mostrami `cxo status`.
```

*Cambiare preset solo per il progetto corrente (`.orchestrator/config.json`):*

```text
$setup per questo progetto voglio usare solo modelli OpenAI: imposta il preset `openai` solo a livello di progetto e verifica lo stato effettivo.
```

*Configurare un profilo personalizzato con i tuoi modelli sulle 4 fasce:*

```text
$setup configura un profilo personalizzato globale con questi modelli:
- `fast`: `openrouter/deepseek-v4.1-flash` (`low`)
- `standard`: `openrouter/deepseek-v4.1-flash` (`high`)
- `strong`: `opencode-go/deepseek-v4-pro` (`max`)
- `escalation`: `gpt-6.3-astra` (`high`)
Applica le modifiche con `cxo preset set` e mostrami `cxo status`.
```

*Setup guidato partendo dai tuoi provider/modelli (con anteprima):*

```text
$setup aiutami a configurare Codex Orchestrator per questo progetto: ho disponibili OpenAI (`gpt-6.3-astra`, `gpt-6.2-sol`) e DeepSeek su OpenRouter (`openrouter/deepseek-v4.1-flash`). Proponimi le 4 fasce (`fast`, `standard`, `strong`, `escalation`), mostrami l'anteprima e dopo la mia conferma applicala solo a questo progetto.
```

*Tornare al preset globale:*

```text
$setup rimuovi l'override di progetto (.orchestrator/config.json) e torna al preset globale.
```

**Da terminale (CLI):**

```powershell
cxo preset use hybrid                                           # preset globale
cxo preset use openai --project                                 # solo per il progetto corrente
cxo preset set fast openrouter/deepseek-flash-latest low        # cambia una singola fascia
cxo status                                                      # verifica preset e fasce attive
```

L'override di progetto viene salvato in `.orchestrator/config.json` e sovrascrive solo le chiavi presenti; per tornare al preset globale basta eliminarlo.

## Dettagli tecnici in sintesi

- **Sola lettura in chat:** `cxo route` e l'hook `UserPromptSubmit` non scrivono su disco, non aprono SQLite e non chiamano `codex app-server`.
- **Nessun blocco interno:** il preset scelto dall'utente vale già come autorizzazione esplicita per quei modelli.
- **Gerarchia pulita (profondità massima 2):** `Root → Coordinatore di fase → Worker`, con `flat-fallback` automatico a profondità `1`.
- **Lavori strutturati e analytics:** supporto a piani DAG (`cxo plan-run`), Git worktree paralleli (`cxo worktree`), `--compact` e dashboard locale (`cxo dashboard`, schema SQLite v5, esclusione automatica di `codex-auto-review`).

## Documentazione

- [QUICKSTART.md](QUICKSTART.md) — Primi 5 minuti con OpenAI e `codex-router`
- [INSTALL.md](INSTALL.md) — Installazione (da agente AI o CLI), aggiornamento, rimozione e rollback
- [CHANGELOG.md](CHANGELOG.md) — Cronologia delle versioni
- [docs/esempi-e-faq.md](docs/esempi-e-faq.md) — Come funziona in chat, prompt pronti, mini piano di prova e FAQ
- [docs/preset-e-modelli.md](docs/preset-e-modelli.md) — I 3 preset, personalizzazione fasce e migrazione da 3.x
- [docs/piani-e-worktree.md](docs/piani-e-worktree.md) — Dossier leggero, DAG, profondità 2 e anti-polling
- [docs/dashboard.md](docs/dashboard.md) — Dashboard risparmi, `codex-auto-review` e listini
- [docs/cli.md](docs/cli.md) — Riferimento sintetico di tutti i comandi CLI
- [Codex Router (guida in questo repository)](../../codex-router/README.md) — Setup opzionale per i preset `hybrid` ed `external`
