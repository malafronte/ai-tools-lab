# Integrazione con Agenti AI (Antigravity, Codex, OpenCode)

Guida pratica per integrare **Google Colab** nei tre principali coding agent locali senza duplicare skill su disco e senza appesantire il contesto quando Colab non serve.

---

## 1. Antigravity (`agy`)

Il repository ufficiale `googlecolab/google-colab-cli` include un plugin Antigravity pronto con la skill **`colab-operator`** e il server MCP **`colab-mcp`**.

### Installazione (con workaround Windows)
Su Linux/macOS:
```bash
agy plugin install https://github.com/googlecolab/google-colab-cli
```
Su **Windows**, `agy plugin install` diretto da URL GitHub può fallire durante la copia finale con `rename ... Access is denied` per lock temporanei di Windows Defender/indexer sul repository clonato. In quel caso, clona in temporanea ed estrai i 4 file del plugin:

```powershell
git clone --depth 1 https://github.com/googlecolab/google-colab-cli.git "$env:TEMP\google-colab-cli"
$dst = "$env:TEMP\google-colab-plugin"
New-Item -ItemType Directory -Force -Path "$dst\skills\colab-operator" | Out-Null
Copy-Item "$env:TEMP\google-colab-cli\.antigravity-plugin\plugin.json" "$dst\plugin.json"
Copy-Item "$env:TEMP\google-colab-cli\mcp_config.json" "$dst\mcp_config.json"
Copy-Item "$env:TEMP\google-colab-cli\README.md" "$dst\README.md"
Copy-Item "$env:TEMP\google-colab-cli\skills\colab-operator\SKILL.md" "$dst\skills\colab-operator\SKILL.md"
agy plugin validate $dst
agy plugin install $dst
```

### Permessi MCP consigliati in Antigravity UI
In **Settings > General > Global Permissions > MCP Tools** aggiungi:
```text
google-colab_colab-mcp/*
```
*(Il prefisso `mcp(...)` nella UI è già implicito e non va inserito nella casella di testo).*

---

## 2. OpenAI Codex (`codex`)

`colab.exe` è disponibile nel `PATH` globale, quindi Codex può usarlo subito. Per attivare anche **`colab-operator` + `colab-mcp`** solo quando serve:

### A) Plugin on-demand in `local-library-marketplace`
Crea `~/.codex/local-library-marketplace/plugins/google-colab/`:
- `.codex-plugin/plugin.json`:
  ```json
  {
    "name": "google-colab",
    "version": "1.0.0",
    "description": "Provision and operate Google Colab runtimes via colab CLI and colab-mcp on demand.",
    "skills": "./skills/",
    "mcpServers": "./.mcp.json",
    "interface": {
      "displayName": "Google Colab",
      "shortDescription": "Colab CLI skill (colab-operator) + colab-mcp server on demand",
      "category": "Developer Tools"
    }
  }
  ```
- `.mcp.json`:
  ```json
  {
    "mcpServers": {
      "colab-mcp": {
        "command": "uvx",
        "args": ["git+https://github.com/googlecolab/colab-mcp"]
      }
    }
  }
  ```
- Junction Windows verso la skill già installata (zero duplicazione):
  ```powershell
  New-Item -ItemType Junction `
    -Path "$env:USERPROFILE\.codex\local-library-marketplace\plugins\google-colab\skills" `
    -Target "$env:USERPROFILE\.gemini\config\plugins\google-colab\skills"
  ```
- Registra la voce `google-colab` nel `marketplace.json` del marketplace locale e attivala/disattivala al bisogno:
  ```powershell
  codex plugin add google-colab@local-library
  codex plugin remove google-colab@local-library
  ```

### B) Regole sandbox mirate (`~/.codex/rules/default.rules`)
Nel sandbox `workspace-write` di Codex, `colab` richiede l'accesso a rete e `~/.config/colab-cli`. Per far lavorare Codex in autonomia una volta avviata la VM, consenti tutti i sottocomandi tranne `new` e `run` (che restano su `prompt` perché allocano VM a consumo):

```starlark
prefix_rule(
    pattern=[
        ["colab", "colab.exe"],
        [
            "auth", "download", "drivemount", "edit", "exec", "help",
            "install", "log", "logout", "ls", "pay", "readme", "repl",
            "restart-kernel", "rm", "sessions", "skill", "ssh", "status",
            "stop", "update", "upload", "url", "usage", "version",
            "whoami", "--help", "-h",
        ],
    ],
    decision="allow",
    justification="Consente i comandi Google Colab CLI operativi e diagnostici fuori sandbox.",
)
prefix_rule(
    pattern=[["colab", "colab.exe"], ["new", "run"]],
    decision="prompt",
    justification="Richiede approvazione esplicita prima di allocare una VM Colab a consumo.",
)
```

Verifica con:
```powershell
codex execpolicy check --pretty --rules "$env:USERPROFILE\.codex\rules\default.rules" -- colab exec -s job -f train.py
```

---

## 3. OpenCode v2 (`opencode`)

In **OpenCode v2** (Windows), l'invocazione diretta di `uvx git+https://github.com/googlecolab/colab-mcp` o dello shim `colab-mcp.exe` può generare `AssertionError: SRE module mismatch`. Lo script [`scripts/installa-colab-mcp.ps1`](scripts/installa-colab-mcp.ps1) installa `colab-mcp` in un venv Python 3.13 isolato (`%USERPROFILE%\.local\colab-mcp-venv`) ed espone il comando diretto `python.exe -c "from colab_mcp import main; main()"`.

### Tre modi per usare `colab-operator` + `colab-mcp` on-demand in OpenCode

1. **Per singolo progetto (`opencode.json` nella root del repo)** — *nota schema v2: negli override di un server MCP vanno inclusi anche `type` e `command`*:
   ```json
   {
     "$schema": "https://opencode.ai/config.json",
     "skills": [
       "C:/Users/<utente>/.gemini/config/plugins/google-colab/skills"
     ],
     "mcp": {
       "servers": {
         "colab-mcp": {
           "type": "local",
           "command": [
             "C:\\Users\\<utente>\\.local\\colab-mcp-venv\\Scripts\\python.exe",
             "-c",
             "from colab_mcp import main; main()"
           ],
           "disabled": false
         }
       }
     }
   }
   ```
2. **Toggle globale (`scripts/colab-opencode.ps1`)**:
   ```powershell
   colab-opencode status          # stato attuale (skill + mcp)
   colab-opencode on              # crea junction colab-operator + abilita colab-mcp + reload
   colab-opencode on -CliOnly     # abilita solo la skill CLI (mcp resta spento)
   colab-opencode off             # rimuove junction + disabilita colab-mcp + reload
   ```
3. **Sessione isolata senza modificare `opencode.json` globale (`scripts/opencode-colab.ps1`)**:
   ```powershell
   opencode-colab                 # avvia opencode --standalone con skill + colab-mcp
   opencode-colab --cli-only      # avvia opencode --standalone con sola skill colab-operator
   ```
