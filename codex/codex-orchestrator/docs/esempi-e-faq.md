# Esempi d'uso, prompt pronti e FAQ (`cxo` v4.0)

Guida pratica per capire subito come lavora **Codex Orchestrator (`cxo`) v4.0** nella chat di tutti i giorni, come passare da un preset all'altro, come riconoscere il provider usato su `codex-router` e come lanciare deleghe e piani multi-ticket con review indipendente.

---

## FAQ rapide

### L'orchestratore è il modello della chat?

**Sì.** L'orchestratore principale (**Root**) è sempre il modello della chat aperta in Codex:

- **In una chat normale:** usa il modello configurato in `~/.codex/config.toml` (o quello scelto manualmente nella chat).
- **Avviando con `start.mjs` / `start.ps1`:** imposta come modello della chat la fascia `escalation` del preset attivo (`gpt-6.3-astra` `high` in `openai`/`hybrid`; `deepseek/deepseek-v4-pro` `high` in `external`).

La gerarchia (profondità massima `2`) è:

1. **Root (modello della chat):** riceve il prompt, interroga `cxo route`, delega i task, sintetizza la risposta ed è l'unico a scrivere lo stato globale del piano.
2. **Coordinatore di fase** *(solo nei piani `cxo plan-run` con `multi_agent_v2`)*: subagente dedicato alla singola fase con contesto pulito (`fork_turns="none"`), instradato sulla fascia `standard`.
3. **Worker:** subagenti delegati sulle fasce `fast`, `standard`, `strong` o `escalation` in base a ruolo e complessità.

Quando `cxo route` coincide già con il modello della chat e non servono contesto pulito né parallelismo, restituisce `action: "direct"` e risolve direttamente Root senza lanciare subagenti.

### Devo richiamare esplicitamente il plugin in chat?

**Di norma no.** Una volta approvato l'hook `UserPromptSubmit` in **Settings → Hooks** (o `/hooks` in CLI), a ogni messaggio Codex inietta automaticamente il promemoria di 3 righe con il preset attivo, `maxDepth: 2` e la regola di consultare `cxo route` prima di `spawn_agent`.

Richiama esplicitamente una skill solo quando vuoi un'azione mirata:
- **`$setup`** per cambiare preset o personalizzare una fascia dalla chat;
- **`$analytics`** per consultare i risparmi o aprire la dashboard;
- **`$orchestrate`** solo se vuoi forzare una delega, un piano `plan-run` o worktree paralleli.

### Come passo da un preset all'altro (globale o per progetto) e come lo personalizzo?

`cxo` legge prima `~/.codex/orchestrator/config.json` (globale) e poi `.orchestrator/config.json` (progetto, che sovrascrive solo le chiavi presenti):

```powershell
cxo preset list                                    # elenca openai, hybrid, external
cxo preset use openai                              # cambia il preset globale
cxo preset use hybrid                              # torna a hybrid globalmente
cxo preset use external                            # solo modelli esterni via codex-router

cxo preset use openai --project                    # imposta il preset solo per questo progetto
cxo status                                         # mostra il preset effettivo (globale + progetto)

# Modifica una singola fascia (il campo preset passa automaticamente a "custom")
cxo preset set fast opencode-go/deepseek-v4.1-flash low
cxo preset set strong opencode-go/deepseek-v4-pro max --project
cxo preset set escalation gpt-6.3-astra xhigh
```

- **Da chat:** puoi usare `$setup` (es. *«`$setup` passa al preset `openai` per questo progetto»*).
- **Per rimuovere l'override di progetto** e tornare al globale, elimina `.orchestrator/config.json` nella cartella del progetto.
- **Per ripristinare un preset predefinito**, riesegui `cxo preset use <openai|hybrid|external>`.

### Come capisco quale provider DeepSeek viene usato se ne ho diversi?

Con `codex-router`, è il **prefisso prima dello slash (`/`)** nello slug del modello a indicare esattamente quale provider viene chiamato:

| Prefisso nello slug | Provider su `codex-router` | Esempi tipici |
| --- | --- | --- |
| `deepseek/...` | DeepSeek API diretta *(default di `hybrid` ed `external`)* | `deepseek/deepseek-v4.1-flash`, `deepseek/deepseek-v4-pro` |
| `opencode-go/...` | OpenCode Go | `opencode-go/deepseek-v4.1-flash`, `opencode-go/deepseek-v4-pro` |
| `opencode-free/...` | OpenCode Free | `opencode-free/deepseek-v4.1-flash-free` |
| `openrouter/...` | OpenRouter | `openrouter/deepseek-v4.1-flash`, `openrouter/deepseek-flash-latest` |

Per verificare quale provider è attivo o è stato effettivamente usato:
- **Prima / durante la chat:** `cxo status`, `cxo route ...` e l'annuncio sobrio di delega mostrano sempre lo slug completo `<provider>/<modello>`.
- **Dopo le chiamate:** `cxo dashboard` (oppure `cxo analytics savings --compact`) separa richieste e costi per singolo provider (`deepseek`, `opencode-go`, `openrouter`, `opencode-free`, `openai`, ecc.) leggendo anche `~/.codex/codex-router/usage-events.jsonl`.

### Come invoco una review indipendente (autoreview) su un piano di lavoro?

In v4.0 il vecchio motore rigido `review-loop` della 3.x è stato rimosso: la review indipendente passa dal ruolo **`review`**, che delega sempre con contesto pulito (**`fork_turns="none"`**). *(Non va confusa con `codex-auto-review`, che è il meccanismo interno di Codex per l'auto-approvazione dei comandi `--approve-for-me`.)*

- **Review singola in chat:**
  > *«Prima di implementare, fai una review indipendente del piano delegando un revisore a contesto pulito (`review`). Segnala solo buchi, rischi reali o ambiguità e aggiorna il piano.»*
- **Autoreview multi-round (max 2–3 round):**
  > *«Fai un ciclo di autoreview sul piano (massimo 3 round): a ogni round delega una review indipendente con `fork_turns="none"`, correggi solo i problemi reali/bloccanti e fermati appena non ci sono più rilievi critici.»*
- **In un piano `cxo plan-run`:** aggiungi un ticket con `"role": "review"` e `"dependsOn"` sui ticket da controllare (vedi l'esempio `demo-v4.json` più sotto).
  - `complexity: "medium"` → fascia `strong` (in `hybrid`: `deepseek/deepseek-v4.1-flash`, `max`).
  - `complexity: "high"` (o `--escalate`) → fascia `escalation` (in `hybrid`: `gpt-6.3-astra`, `high`).

---

## Prompt naturali per attivare la delega automatica

Con il preset **`hybrid`** attivo e una chat aperta su un modello OpenAI (es. `gpt-6.3-astra`), questi prompt non nominano `$orchestrate` né `cxo`, ma dovrebbero far scattare la delega automatica a un modello diverso:

### 1. Esplorazione codebase (`fast`, `low`)

```text
Esplora la cartella plugins/codex-orchestrator e fammi una mappa sintetica dei moduli principali, del ruolo di ciascuno e di come interagiscono tra loro, senza modificare alcun file.
```

### 2. Review indipendente in sola lettura (`strong`, `max`, `fork_turns="none"`)

```text
Fai una review indipendente in sola lettura di plugins/codex-orchestrator/routing.mjs e config.mjs: segnala eventuali edge case, errori di validazione o comportamenti non ovvi.
```

### 3. Due analisi in parallelo (2 worker simultanei)

```text
Svolgi queste due verifiche in parallelo senza modificare file:
1. Estrai l'elenco completo di comandi e flag gestiti in plugins/codex-orchestrator/cli.mjs.
2. Confrontalo con docs/cli.md e segnala eventuali comandi o opzioni mancanti nella documentazione.
```

---

## Mini piano multi-ticket di prova (`demo-v4`)

Esempio sicuro e autosufficiente per provare in un solo colpo delega parallela, `cxo plan-run`, `cxo worktree` e autoreview finale a contesto pulito.

### Prompt da incollare in una cartella di prova

```text
Voglio provare il flusso completo di orchestrazione v4 su un piccolo progetto Node.js di prova in questa cartella (inizializza git con un commit iniziale se non è già un repo, senza fare alcun git push).

Usa il piano multi-ticket qui sotto salvandolo in `.orchestrator/plans/demo-v4.json`, validalo con `cxo plan-run validate demo-v4` ed eseguilo fino in fondo:
- Fase P1 in parallelo usando `cxo worktree` separati per `T-01` e `T-02`, poi verifica con `merge-check`, unisci su `main` con `--into main --confirm` e fai `cleanup`.
- Fase P2 (`T-03`) dopo il merge della P1: scrivi ed esegui `node --test`.
- Fase P3 (`T-04`): esegui un'autoreview indipendente (`role: "review"`, contesto pulito `fork_turns="none"`). Se emergono finding reali/bloccanti, correggili e fai al massimo un secondo round di verifica; fermati appena non ci sono più rilievi bloccanti.

Tieni l'output in chat sobrio: indica solo i task delegati, modello/effort usati, gerarchia e l'esito finale dei test e della review.
```

### JSON del piano (`.orchestrator/plans/demo-v4.json`)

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

### Cosa aspettarti (con il preset `hybrid`)

- **P1:** `T-01` e `T-02` eseguiti in parallelo su due worktree distinti (`deepseek/deepseek-v4.1-flash`, effort `low`), poi verificati, uniti su `main` e ripuliti.
- **P2:** `T-03` su `deepseek/deepseek-v4.1-flash` (`high`) con suite `node --test` verde.
- **P3:** `T-04` con `fork_turns="none"` su `deepseek/deepseek-v4.1-flash` (`max`). Cambiando `"complexity": "high"` su `T-04`, la review sale alla fascia `escalation` (`gpt-6.3-astra`, `high`).
- **Verifica finale:** lancia `cxo dashboard` (o `$analytics`) per controllare i consumi suddivisi per provider.
