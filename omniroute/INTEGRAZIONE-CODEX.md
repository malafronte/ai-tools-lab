# Integrazione con Codex CLI

Codex CLI si collega a OmniRoute come **backend OpenAI-compatible** via `~/.codex/config.toml`.
OmniRoute espone la superficie OpenAI a `/v1` e usa il **Responses API** (`wire_api = "responses"`),
traducendo automaticamente verso il protocollo nativo di ogni provider (DeepSeek, GLM, Kimi, ecc.):
non serve alcun proxy di traduzione aggiuntivo.

> ⚠️ **`wire_api = "chat"` è deprecato e fa crashare Codex all'avvio** (da v0.138):
> usare `"responses"` oppure omettere il campo (il default è già `"responses"`).

## Opzione A — Config manuale (`~/.codex/config.toml`)

Da incollare in `%USERPROFILE%\.codex\config.toml` (adattando host e modello):

```toml
model                          = "cx/gpt-5.5"
model_provider                 = "omniroute"
model_reasoning_effort         = "xhigh"
model_context_window           = 400000
model_auto_compact_token_limit = 350000
tool_output_token_limit        = 32768

[model_providers.omniroute]
name                 = "OmniRoute"
base_url             = "http://localhost:20128/v1"
env_key              = "OMNIROUTE_API_KEY"
requires_openai_auth = false
wire_api             = "responses"
```

E la chiave come variabile d'ambiente (mai nel config.toml):

```powershell
# PowerShell: rendila permanente per le sessioni future
setx OMNIROUTE_API_KEY "local"     # poi riaprire il terminale

# oppure solo per la sessione corrente
$env:OMNIROUTE_API_KEY = "local"
```

> **Chiave segnaposto ok.** Codex verifica solo che la variabile **esista** prima della
> prima richiesta. Per un OmniRoute locale senza autenticazione basta un placeholder
> non vuoto (`local`); per un server protetto/remoto serve una chiave vera.

### Campi token (contesto e compattazione)

| Campo | Descrizione |
|---|---|
| `model_context_window` | Budget totale di token del modello attivo |
| `model_auto_compact_token_limit` | Soglia di compattazione automatica — **max 90%** della finestra (valori oltre sono ignorati); regola pratica: 85–88% |
| `tool_output_token_limit` | Cap di token **storici** per output di tool (non è il max di output!) |
| `model_max_output_tokens` | ⚠️ Non esiste nello schema di Codex: viene ignorato silenziosamente. Non usarlo |

### Prefisso `cx/` per i modelli Codex

I modelli Codex in OmniRoute hanno il prefisso `cx/`: `cx/gpt-5.5`, `cx/gpt-5.4`,
`cx/gpt-5.4-mini`, `cx/gpt-5.1-codex-mini`. Gli altri provider usano il proprio prefisso
(`kmc/`, `glm/`, `ds/`, `ollamacloud/`, `opencode-go/`, `mistral/`).

### Reasoning effort

| Valore | Uso |
|---|---|
| `none` / `low` | Task banali (rename, format) |
| `medium` | Default server quando non specificato |
| `high` | Refactoring, debug |
| `xhigh` | Architettura, analisi profonda |

Per invocazione singola: `codex -c model_reasoning_effort=low "rename variable x to count"`.
Aggiungere anche `model_reasoning_summary = "detailed"` per renderizzare il pensiero nel desktop.

> **Thinking Budget su OmniRoute**: su Dashboard → Settings → AI → Thinking Budget deve
> essere **`passthrough`**, altrimenti `auto` svuota i pannelli di ragionamento di Codex
> (la compressione e la prompt cache continuano comunque a funzionare).

### Esempi di model per auto-combo e combo personali

Dopo aver configurato una sola volta il provider `omniroute` qui sopra, cambia
solo `model`. L'override `--model` vale per il singolo avvio e non modifica il
file:

```powershell
# Laboratorio senza subscription: solo prompt e repository non sensibili
codex --model auto/best-free "Spiega la struttura di questo progetto senza modificare file."

# Provider autorizzati già collegati: coding e reasoning in sessioni separate
codex --model auto/coding "Implementa il task, aggiorna i test e mostrami il diff."
codex --model auto/best-reasoning "Analizza il bug e proponi un piano prima di modificare file."

# Combo personale: sostituisci coding-top con l'ID mostrato dalla dashboard
codex --model coding-top "Implementa il task usando la mia catena top e fallback."
```

`auto/best-free`, `auto/coding` e `auto/best-reasoning` sono ID virtuali: il
provider effettivo può cambiare in base a candidati abilitati, quota e salute.
`coding-top` nell'ultimo esempio è invece il nome di una combo personale. Per
verificare il routing, lascia aperto `omniroute logs --follow` o consulta
Dashboard → **Request Logs**.

### Profili Codex per non cambiare il default

Un profilo è un file separato che si sovrappone a `config.toml`. Mantieni il
blocco `[model_providers.omniroute]` nella configurazione base e crea, per
esempio:

```toml
# %USERPROFILE%\.codex\free-lab.config.toml
model = "auto/best-free"
model_reasoning_effort = "medium"
```

```toml
# %USERPROFILE%\.codex\coding-top.config.toml
model = "coding-top" # l'ID esatto della tua combo salvata
model_reasoning_effort = "high"
```

Poi scegli esplicitamente il profilo:

```powershell
codex --profile free-lab "Spiega questo file pubblico."
codex --profile coding-top "Implementa il task e aggiorna i test."
```

Questa separazione evita di sovrascrivere il tuo modello/preferenze Codex
predefiniti. Per l'alternativa senza modificare file usa:

```powershell
omniroute launch-codex -- --model auto/best-free "Spiega questo progetto senza modificare file."
```

La documentazione ufficiale di Codex conferma che i provider personalizzati
definiscono `base_url`, autenticazione e wire API e che i profili sono file
separati sovrapposti alla configurazione base.

## Opzione B — Profili per modello

Ogni profilo è un file piatto `~/.codex/<nome>.config.toml` che sovrascrive il base.
**Naming rule (v0.137+):** niente prefisso `profile-` — `codex -p glm52` risolve
`~/.codex/glm52.config.toml`; se il file non esiste, il default viene applicato in silenzio.

```powershell
# Genera un profilo per ogni modello del catalogo live
omniroute setup-codex

# Solo alcuni provider / anteprima / directory custom
omniroute setup-codex --only glm,kimi
omniroute setup-codex --dry-run
omniroute setup-codex --codex-home D:\dev\.codex

# Uso
codex --profile kimi-k27 "analizza questa codebase"
codex -p glm52 "architecture review"
```

Profili di esempio (dal catalogo ufficiale):

| Profilo | Modello | Contesto | Uso |
|---|---|---|---|
| `kimi-k27` | `kmc/kimi-k2.7` | 128k | Qualità di pensiero massima |
| `glm52` | `glm/glm-5.2` | 128k | GLM thinking |
| `deepseek` | `ds/deepseek-v4-pro` | 1M | Contesto enorme |
| `deepseek-flash` | `ollamacloud/deepseek-v4-flash` | 64k | Task rapidi |
| `gemini-flash` | `ollamacloud/gemini-3-flash-preview` | 1M | Velocissimo, contesto enorme |
| `gemma4` | `ollamacloud/gemma4:31b` | 32k | Conveniente |

## Opzione C — `omniroute launch-codex` (zero file)

Fa l'health-check del server e poi esegue `codex` iniettando il provider:

```powershell
omniroute launch-codex                     # contro il server locale
omniroute launch-codex --profile kimi-k27  # con un profilo specifico
omniroute launch-codex --remote http://<host-remoto>:20128/v1 --api-key <api-key>
omniroute launch-codex --profile glm52 -- --yolo "fixa questo bug"
```

## Sessioni lunghe (Codex multi-ora)

Due default di OmniRoute possono sabotare sessioni lunghe:

| Sintomo | Causa | Rimedio |
|---|---|---|
| La sessione cambia account/continuità prompt-cache persa tra i turni | `sessionAffinityTtlMs` è `0` (off) | Dashboard → Settings → Routing → Session affinity → TTL sopra la durata attesa del task (max 24h) |
| La connessione muore durante il ragionamento | Watchdog idle stream a 10 minuti (`STREAM_IDLE_TIMEOUT_MS=600000`) | Alzare o disattivare: `STREAM_IDLE_TIMEOUT_MS=0` e `FETCH_BODY_TIMEOUT_MS=0` (poi riavviare OmniRoute) |

Diagnosi dai log: `grep "Idle timeout: no data from"`.

## Troubleshooting

| Errore | Fix |
|---|---|
| `Error: wire_api = "chat" is no longer supported` | Togliere `wire_api = "chat"` (o impostare `"responses"`) |
| `model not found` | Verificare il modello in OmniRoute col prefisso giusto (`omniroute models list` o dashboard) |
| `ERROR: Missing environment variable: OMNIROUTE_API_KEY` | Esportare la variabile (placeholder `local` per server locale senza auth) e riaprire la shell |
| `Connection refused` | Server OmniRoute non in esecuzione, o host/porta errati nel `base_url` |
| `-p <nome>` ignorato in silenzio | Il file deve esistere come `~/.codex/<nome>.config.toml` (senza prefisso `profile-`) |
| Crash vicino al limite di contesto | Impostare esplicitamente `model_context_window` e `model_auto_compact_token_limit` |

## Riferimenti

- Guida ufficiale: `docs/guides/CODEX-CLI-CONFIGURATION.md` del repo OmniRoute
- Comandi: `omniroute setup-codex` / `omniroute launch-codex` (tabella in `docs/guides/CLI-INTEGRATIONS.md`)
- Thinking budget: `docs/guides/THINKING_BUDGET.md`
- [OpenAI Docs — Advanced Configuration](https://learn.chatgpt.com/docs/config-file/config-advanced#custom-model-providers): provider personalizzati e profili Codex
