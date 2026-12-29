# Configurazione e Integrazioni

Come esporre **Neutrino-2** tramite API OpenAI-compatibile e collegarlo a **OpenCode**, **Fermion Collider**, script Python/cURL e wrapper personalizzati.

---

## 1. Server locale OpenAI-compatibile (`fermion serve`)

```bash
fermion serve neutrino-2
# Studio UI  : http://127.0.0.1:8000/
# OpenAI API : http://127.0.0.1:8000/v1
```

### Endpoint principali
| Metodo | Rotta | Funzione |
| :--- | :--- | :--- |
| `POST` | `/v1/chat/completions` | Chat completions con streaming, `tools`, `tool_choice`, `response_format` JSON e `reasoning_content`. |
| `POST` | `/v1/responses` | OpenAI Responses API (stateless). |
| `POST` | `/v1/completions` | Completamento testuale classico. |
| `GET` | `/v1/models` | Restituisce `id` del modello e finestra di contesto effettiva (`context_window`). |
| `GET` | `/health` | Stato completo (GPU, VRAM, KV cache, `max_seq`, draft head, coda, `stuck_detector`). |
| `GET` | `/` | Interfaccia web **Fermion Studio**. |

### Campi di controllo utili nelle richieste
- `reasoning_effort`: `"none"`, `"low"`, `"medium"` (default), `"high"`, `"xhigh"`.
- `enable_thinking`: `false` disattiva il ragionamento (equivalente a `reasoning_effort: "none"`).
- `thinking_budget`: intero opzionale per limitare i token di pensiero.
- Il server include di default un **loop breaker** per agenti (`--stuck-detector enforce`) che interrompe automaticamente chiamate ripetute agli stessi tool.

### Accesso da Docker o LAN
Di default il server ascolta solo su `127.0.0.1`. Per esporlo a un container (es. Open WebUI) o in rete locale è obbligatoria una chiave:
```bash
fermion serve neutrino-2 --host 0.0.0.0 --api-key "LA-TUA-CHIAVE"
```
Da un container Docker, punta a `http://host.docker.internal:8000/v1`.

---

## 2. Integrazione con OpenCode

Aggiungi il blocco seguente dentro `"providers"` nel tuo file di configurazione OpenCode (`~/.config/opencode/opencode.json`, su Windows `%USERPROFILE%\.config\opencode\opencode.json`):

```json
    "fermion-research": {
      "name": "fermion-research",
      "package": "@opencode/ai/providers/openai-compatible",
      "settings": {
        "baseURL": "http://127.0.0.1:8000/v1",
        "apiKey": "fermion-local"
      },
      "compatibility": {
        "maxTokensField": "max_tokens",
        "reasoningField": "reasoning_content"
      },
      "models": {
        "neutrino-2-131k": {
          "name": "Neutrino-2 131K (local)",
          "modelID": "neutrino-2",
          "capabilities": {
            "tools": true,
            "reasoning": {
              "supported": true,
              "toggle": true,
              "effort": ["off", "low", "medium", "high", "xhigh"]
            },
            "input": ["text"],
            "output": ["text"]
          },
          "variants": [
            { "id": "off", "body": { "reasoning_effort": "none", "enable_thinking": false } },
            { "id": "low", "body": { "reasoning_effort": "low", "enable_thinking": true } },
            { "id": "medium", "body": { "reasoning_effort": "medium", "enable_thinking": true } },
            { "id": "high", "body": { "reasoning_effort": "high", "enable_thinking": true } },
            { "id": "xhigh", "body": { "reasoning_effort": "xhigh", "enable_thinking": true } }
          ],
          "limit": { "context": 131072, "input": 114688, "output": 16384 }
        },
        "neutrino-2-256k": {
          "name": "Neutrino-2 256K (local)",
          "modelID": "neutrino-2",
          "capabilities": {
            "tools": true,
            "reasoning": {
              "supported": true,
              "toggle": true,
              "effort": ["off", "low", "medium", "high", "xhigh"]
            },
            "input": ["text"],
            "output": ["text"]
          },
          "variants": [
            { "id": "off", "body": { "reasoning_effort": "none", "enable_thinking": false } },
            { "id": "low", "body": { "reasoning_effort": "low", "enable_thinking": true } },
            { "id": "medium", "body": { "reasoning_effort": "medium", "enable_thinking": true } },
            { "id": "high", "body": { "reasoning_effort": "high", "enable_thinking": true } },
            { "id": "xhigh", "body": { "reasoning_effort": "xhigh", "enable_thinking": true } }
          ],
          "limit": { "context": 262144, "input": 245760, "output": 16384 }
        }
      }
    }
```

### Allineare `limit` al contesto reale del server
Controlla `context_window` su `http://127.0.0.1:8000/v1/models` e aggiorna `limit` di conseguenza:

| Modalità server | `limit.context` | `limit.input` | `limit.output` |
| :--- | :---: | :---: | :---: |
| 32K (`--ctx 32k`) | `32768` | `24576` | `8192` |
| ~68K (default 8 GB pure VRAM) | `69632` | `53248` | `16384` |
| **131K (`--ctx 131k`)** | **`131072`** | **`114688`** | **`16384`** |

### Note pratiche
- **Conflitto porta `8000`**: se usi già un altro server locale sulla porta `8000`, avvia `fermion serve neutrino-2 --port 8082` e aggiorna `baseURL` in `opencode.json`.
- **Esecuzione headless (`opencode run`)**: da script non interattivi chiudi `stdin` per evitare attese sull'EOF:
  ```powershell
  # PowerShell
  $null | opencode run --archived --model fermion-research/neutrino-2#off "Rispondi solo con: OK"
  ```
  ```bash
  # Bash / zsh
  opencode run --archived --model fermion-research/neutrino-2#off "Rispondi solo con: OK" < /dev/null
  ```

---

## 3. Integrazione con Fermion Collider

`collider` viene installato automaticamente insieme a `fermion-research` ed è l'agente locale open source (Apache-2.0) progettato per Neutrino-2:

```bash
# Modalità interattiva (riutilizza il server attivo su :8000 o lo avvia)
collider

# Task singolo con effort elevato
collider --effort high "Ispeziona questo repository ed esegui i test"

# Collegamento di server MCP esterni
collider --mcp-config ./mcp.json
```

---

## 4. Client Python (OpenAI SDK) e cURL

### Python
```python
from openai import OpenAI

client = OpenAI(
    base_url="http://127.0.0.1:8000/v1",
    api_key="fermion-local",
)

resp = client.chat.completions.create(
    model="neutrino-2",
    messages=[{"role": "user", "content": "Spiega la differenza tra processo e thread."}],
    extra_body={"reasoning_effort": "medium"},
)
print(resp.choices[0].message.content)
```

### cURL
```bash
curl http://127.0.0.1:8000/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "neutrino-2",
    "messages": [{"role": "user", "content": "Rispondi solo con: OK"}],
    "reasoning_effort": "none",
    "max_tokens": 32
  }'
```

---

## 5. Wrapper riutilizzabili in doppia versione (131K e 256K su GPU da 8 GB)

### Windows (`%USERPROFILE%\.local\bin\`)
Crea due serie di file `.cmd` (modifica `N2_MOE_HOST_LAYERS` in base alla tua VRAM libera) e gli alias brevi verso il profilo **131K**:

**Profilo 131K (`N2_MOE_HOST_LAYERS=6 --ctx 131k` — nativo):**
- `neutrino-serve-131k.cmd`:
  ```bat
  @echo off
  setlocal
  set N2_MOE_HOST_LAYERS=6
  fermion serve neutrino-2 --ctx 131k %*
  ```
- `neutrino-studio-131k.cmd`:
  ```bat
  @echo off
  setlocal
  set N2_MOE_HOST_LAYERS=6
  fermion studio neutrino-2 --ctx 131k --foreground %*
  ```
- `neutrino-chat-131k.cmd`:
  ```bat
  @echo off
  setlocal
  set N2_MOE_HOST_LAYERS=6
  fermion chat neutrino-2 --ctx 131k %*
  ```

**Profilo 256K (`N2_MOE_HOST_LAYERS=16 --ctx 256k` — sperimentale oltre `131072`):**
- `neutrino-serve-256k.cmd`:
  ```bat
  @echo off
  setlocal
  set N2_MOE_HOST_LAYERS=16
  fermion serve neutrino-2 --ctx 256k %*
  ```
- `neutrino-studio-256k.cmd`:
  ```bat
  @echo off
  setlocal
  set N2_MOE_HOST_LAYERS=16
  fermion studio neutrino-2 --ctx 256k --foreground %*
  ```
- `neutrino-chat-256k.cmd`:
  ```bat
  @echo off
  setlocal
  set N2_MOE_HOST_LAYERS=16
  fermion chat neutrino-2 --ctx 256k %*
  ```

**Alias brevi (rimandano al profilo 131K):**
- `neutrino-serve.cmd`: `@call "%~dp0neutrino-serve-131k.cmd" %*`
- `neutrino-studio.cmd`: `@call "%~dp0neutrino-studio-131k.cmd" %*`
- `neutrino-chat.cmd`: `@call "%~dp0neutrino-chat-131k.cmd" %*`

*(Nota per Windows: `--foreground` evita l'apertura di una seconda finestra di console vuota creata dal processo staccato di `fermion studio`, mostra i log nella stessa shell e consente di chiudere tutto con `Ctrl+C`.)*

### Linux / macOS (`~/.bashrc` o `~/.zshrc`)
```bash
alias neutrino-serve-131k='N2_MOE_HOST_LAYERS=6 fermion serve neutrino-2 --ctx 131k'
alias neutrino-studio-131k='N2_MOE_HOST_LAYERS=6 fermion studio neutrino-2 --ctx 131k'
alias neutrino-chat-131k='N2_MOE_HOST_LAYERS=6 fermion chat neutrino-2 --ctx 131k'

alias neutrino-serve-256k='N2_MOE_HOST_LAYERS=16 fermion serve neutrino-2 --ctx 256k'
alias neutrino-studio-256k='N2_MOE_HOST_LAYERS=16 fermion studio neutrino-2 --ctx 256k'
alias neutrino-chat-256k='N2_MOE_HOST_LAYERS=16 fermion chat neutrino-2 --ctx 256k'
```
*(Su Apple Silicon o GPU da 16 GB+ puoi omettere `N2_MOE_HOST_LAYERS`.)*
