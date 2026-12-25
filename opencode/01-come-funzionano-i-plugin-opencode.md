# 01 — Come funzionano i plugin e gli agenti custom in OpenCode

OpenCode offre un'architettura estensibile basata su due mattoni complementari:

1. **Plugin TypeScript/JavaScript** (per aggiungere *hook*, *custom tools*, integrazioni e automazioni di ciclo di vita).
2. **Agenti custom Markdown** (per definire ruoli *primary* o *subagent* con modello, prompt di sistema e permessi granulari).

---

## 1. I 3 modi per installare e caricare un plugin

### Metodo A — CLI (`opencode plugin add`)

È la via più rapida per installare un plugin pubblicato su npm o su GitHub:

```sh
# Da npm
opencode plugin add @acme/opencode-plugin@latest

# Da repository GitHub
opencode plugin add github:acme/opencode-plugin
```

### Metodo B — Configurazione dichiarativa (`opencode.json` / `opencode.jsonc`)

Puoi dichiarare i plugin nel file di progetto (`./opencode.jsonc`) o globale (`~/.config/opencode/opencode.jsonc`). OpenCode scarica e carica i pacchetti indicati all'avvio:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    "opencode-swarm",
    "@nevermore93/opencode-worktree",
    "./plugins/mio-plugin-locale",
    {
      "package": "@acme/opencode-plugin",
      "options": {
        "strict": true
      }
    }
  ]
}
```

> **Nota di compatibilità:** la configurazione moderna usa la chiave **`"plugins"`** (plurale). Alcuni README di plugin community meno recenti riportano ancora la chiave singolare `"plugin"`: verifica sempre quale forma richiede la tua versione di OpenCode.

### Metodo C — Discovery automatica locale

Qualsiasi file o cartella plugin TypeScript/JavaScript posizionato in:

- `.opencode/plugins/` (livello **progetto**)
- `~/.config/opencode/plugins/` (livello **globale**)

viene caricato automaticamente all'avvio, senza doverlo elencare in `opencode.jsonc`.

---

## 2. Anatomia di un plugin con `@opencode/plugin`

Un plugin server-side usa l'SDK `@opencode/plugin` per inizializzarsi e agganciarsi agli eventi di sessione o ai tool:

```ts
// .opencode/plugins/env-protection/index.ts
import { Plugin } from "@opencode/plugin"

export default Plugin.define({
  id: "env-protection",
  async setup(ctx) {
    return {
      tool: {
        execute: {
          before: async (input, output) => {
            // Blocca la lettura di file .env prima che il tool venga eseguito
            if (input.tool === "read" && output.args?.path?.includes(".env")) {
              throw new Error("Accesso ai file .env bloccato dalla policy del progetto.")
            }
          },
        },
      },
    }
  },
})
```

Con lo stesso meccanismo `setup(ctx)` può:

- **Registrare custom tools** con schema di input tipizzato (ad esempio wrapper verso `dotnet test`, script di validazione DAG o comandi `git worktree`).
- **Intercettare hook di ciclo di vita** (`before`/`after` sull'esecuzione dei tool) per imporre policy di sicurezza, audit log o validazione di output.
- **Integrare server MCP** e comandi custom.

---

## 3. Agenti custom in `.opencode/agents/*.md`

Senza scrivere una sola riga di TypeScript, puoi definire team specializzati creando file Markdown con frontmatter YAML dentro `.opencode/agents/`:

- **`mode: primary`**: agente principale con cui dialoghi (es. `orchestrator.md`, `build`, `plan`).
- **`mode: subagent`**: worker invocabile dal primary o tramite `@nome` in una **child session isolata e asincrona**.
- **`model`**: assegna un modello/provider specifico (es. modello capace per il coordinatore, modello economico per exploration o test).
- **`permissions`**: array granulare di regole `allow` / `deny` (es. negare `edit` al revisore).

### Esempio: subagente `reviewer.md` in sola lettura

```markdown
---
description: Revisore indipendente in sola lettura che verifica diff e criteri di accettazione
mode: subagent
permissions:
  - action: edit
    resource: "*"
    effect: deny
---
Sei un revisore indipendente. Non modificare alcun file.
Analizza le modifiche rispetto ai criteri di accettazione, segnala solo
difetti reali ordinati per severità e fornisci evidenze concrete.
```

Questo schema riproduce nativamente il ruolo `reviewer` (`read-only`, contesto pulito) che in Codex richiede `.codex/agents/reviewer.toml` o il Review Loop di `cxo`.
