# Integrazione con OpenCode — usare i modelli del piano GOAT dentro OpenCode

> Caso d'uso specifico, non il percorso main-stream: per l'uso principale di Command
> Code vedi il [README.md](README.md) di questa cartella. Qui si collega OpenCode al
> Provider API per avere i modelli GOAT accanto ai provider già configurati.
>
> Verificato il **18 agosto 2026** su Windows 11, OpenCode 1.18.x, Command Code CLI
> (`cmdc`) con piano **GOAT** attivo.

## Come funziona

OpenCode legge il catalogo provider da `~/.config/opencode/opencode.json`
(schema `https://opencode.ai/config.json`). Command Code espone un **Provider API**
compatibile OpenAI: ogni richiesta passa da `https://api.commandcode.ai/provider/v1`
e scala i crediti del piano GOAT alle tariffe API del modello, con le stesse finestre
d'uso ($14/5h · $35/7 giorni · $70/mese). L'uso è visibile in
[Studio → Usage](https://commandcode.ai/usage).

### Il punto chiave prima di iniziare

- Il Provider API espone **due endpoint con formati diversi e non intercambiabili**:
  `/provider/v1/chat/completions` (formato OpenAI) e `/provider/v1/messages`
  (formato Anthropic). Un modello Claude inviato all'endpoint OpenAI riceve un
  errore 400 che rimanda all'endpoint giusto, e viceversa.
- **Il piano GOAT non include nessun modello Claude**: la tabella "Models included"
  del piano elenca 37 modelli, tutti open-weight o GPT/Gemini/Grok. I modelli
  `claude-*` del catalogo (55 ID totali) richiedono piani Pro/Max o crediti
  pay-as-you-go; con il solo GOAT l'endpoint risponde `403 upgrade_required`.
- Conseguenza pratica: con GOAT **basta un solo provider OpenCode su SDK
  OpenAI-compatible**; il provider su SDK Anthropic resterebbe inutilizzabile.

## Passo 1 — Variabile d'ambiente

OpenCode risolve `{env:COMMANDCODE_API_KEY}` dalla variabile d'ambiente
`COMMANDCODE_API_KEY`. Impostarla a livello utente (PowerShell):

```powershell
# Percorso A — chiave copiata da Studio → Provider
[Environment]::SetEnvironmentVariable("COMMANDCODE_API_KEY", "<LA-TUA-CHIAVE>", "User")

# Percorso B — lettura diretta da auth.json della CLI (non stampa la chiave)
$key = (Get-Content "$env:USERPROFILE\.commandcode\auth.json" -Raw | ConvertFrom-Json).apiKey
[Environment]::SetEnvironmentVariable("COMMANDCODE_API_KEY", $key, "User")
```

> **Problema verificato:** se la variabile non esiste, OpenCode parte lo stesso ma
> ogni richiesta al provider fallisce con `Invalid 'Authorization' header or token`:
> il placeholder si risolve in una stringa vuota e l'header parte malformato. La
> variabile non si propaga ai terminali già aperti: **chiudere e riaprire il
> terminale** dopo averla impostata.

Collaudo rapido della chiave (55 modelli attesi a catalogo completo):

```powershell
curl.exe https://api.commandcode.ai/provider/v1/models `
  -H "Authorization: Bearer $env:COMMANDCODE_API_KEY"
```

## Passo 2 — Provider in `opencode.json`

Nel file **a livello utente** `~/.config/opencode/opencode.json`, aggiungere dentro
`"provider": { }`:

```jsonc
"commandcode": {
  "npm": "@ai-sdk/openai-compatible",
  "name": "Command Code GOAT",
  "options": {
    "baseURL": "https://api.commandcode.ai/provider/v1",
    "apiKey": "{env:COMMANDCODE_API_KEY}"
  },
  "models": {
    "gpt-5.6-sol": { "name": "GPT-5.6 Sol", "limit": { "context": 1100000, "output": 128000 } }
    // …tutti i modelli GOAT, vedi tabella sotto
  }
}
```

Note sulla sintassi (fonte: [docs OpenCode — custom provider](https://opencode.ai/docs/providers/)):

- la chiave radice è `"provider"` (**singolare**), non `"providers"`;
- il package si dichiara con `"npm"` (`@ai-sdk/openai-compatible` per
  `/chat/completions`), non con `"package"`;
- le opzioni stanno in `"options"`, non `"settings"`;
- ogni ID modello è la chiave dell'oggetto; `modelID` non esiste;
- **se si aggiunge `limit`, sia `context` sia `output` sono obbligatori**: OpenCode
  rifiuta l'intera configurazione con `Missing key … limit.output` se manca uno dei
  due. In alternativa, omettere `limit` del tutto è valido — ma allora OpenCode non
  sa quanta finestra di contesto resta e la gestione del context window ne risente.

## Passo 3 — I 37 modelli del piano GOAT

Gli **ID esatti** vanno presi dall'endpoint `/provider/v1/models` (autoritativo per
il routing), non dai nomi commerciali delle pagine. I **contesti** provengono dalla
[pagina ufficiale del piano GOAT](https://commandcode.ai/docs/plans/goat); i
**limiti di output** non sono pubblicati da Command Code e sono integrati da
[models.dev](https://models.dev) (fonte first-party dove disponibile, altrimenti
consenso degli aggregatori) — valori upstream indicativi, non garantiti sul routing
di Command Code.

| ID (endpoint `/models`) | Display | Contesto | Output |
|---|---|--:|--:|
| `gpt-5.6-sol` | GPT-5.6 Sol | 1,1 M | 128 000 |
| `gpt-5.6-luna` | GPT-5.6 Luna | 1,1 M | 128 000 |
| `google/gemini-3.7-flash` | Gemini 3.7 Flash | 1 M | 65 536 |
| `zai-org/GLM-5.3` | GLM-5.3 | 1 M | 131 072 |
| `zai-org/GLM-5.2` | GLM-5.2 | 1 M | 131 072 |
| `zai-org/GLM-5.2-Fast` | GLM-5.2 Fast | 1 M | 131 072 |
| `zai-org/GLM-5.1` | GLM-5.1 | 200 K | 131 072 |
| `zai-org/GLM-5` | GLM-5 | 200 K | 131 072 |
| `deepseek/deepseek-v4-pro` | DeepSeek V4 Pro | 1 M | 393 216 |
| `deepseek/deepseek-v4-flash` | DeepSeek V4 Flash | 1 M | 393 216 |
| `moonshotai/Kimi-K3` | Kimi K3 | 1 M | 131 072 |
| `moonshotai/Kimi-K2.7-Code` | Kimi K2.7 Code | 256 K | 262 144 |
| `moonshotai/Kimi-K2.7-Code-Highspeed` | Kimi K2.7 Code HighSpeed | 262 K | 262 144 |
| `moonshotai/Kimi-K2.6` | Kimi K2.6 | 256 K | 262 144 |
| `moonshotai/Kimi-K2.5` | Kimi K2.5 | 256 K | 32 768 |
| `Qwen/Qwen3.8-Max` | Qwen 3.8 Max | 1 M | 131 072 |
| `Qwen/Qwen3.7-Max` | Qwen 3.7 Max | 1 M | 65 536 |
| `Qwen/Qwen3.7-Plus` | Qwen 3.7 Plus | 1 M | 65 536 |
| `Qwen/Qwen3.7-Flash` | Qwen 3.7 Flash | 1 M | 65 536 |
| `Qwen/Qwen3.6-Max-Preview` | Qwen 3.6 Max Preview | 200 K | 65 536 |
| `Qwen/Qwen3.6-Plus` | Qwen 3.6 Plus | 200 K | 65 536 |
| `MiniMaxAI/MiniMax-M3` | MiniMax M3 | 1 M | 131 072 |
| `MiniMaxAI/MiniMax-M2.7` | MiniMax M2.7 | 200 K | 131 072 |
| `MiniMaxAI/MiniMax-M2.5` | MiniMax M2.5 | 200 K | 131 072 |
| `xiaomi/mimo-v2.5-pro` | MiMo V2.5 Pro | 1 M | 16 384 |
| `xiaomi/mimo-v2.5` | MiMo V2.5 | 1 M | 16 384 |
| `xai/grok-4.6` | Grok 4.6 | 500 K | 500 000 |
| `xai/grok-4.5` | Grok 4.5 | 500 K | 500 000 |
| `tencent/hy3-paid` | Tencent Hy3 | 262 K | 64 000 |
| `nvidia/nemotron-3-ultra-550b-a55b` | Nemotron 3 Ultra | 1 M | 65 536 |
| `thinkingmachines/inkling` | Inkling | 256 K | 16 384 |
| `thinkingmachines/inkling-small` | Inkling Small | 1 M | 16 384 |
| `meta/muse-spark-1.2` | Muse Spark 1.2 | 1 M | 131 072 |
| `meta/muse-spark-1.2-contributor` | Muse Spark 1.2 Contributor | 1 M | 131 072 |
| `stepfun/Step-3.7-Flash` | Step 3.7 Flash | 256 K | 16 384 |
| `stepfun/Step-3.5-Flash` | Step 3.5 Flash | 1 M | 16 384 |
| `poolside/laguna-s-2.1-free` | Laguna S 2.1 (free) | 256 K | 32 768 |

Da notare:

- la voce «Free 256K» della tabella GOAT corrisponde a `poolside/laguna-s-2.1-free`
  (Laguna S 2.1 di Poolside, prezzo 0);
- i crediti mensili **variano per modello** ($20–$70): i modelli con deal già
  negoziato arrivano a $70 (GPT-5.6 Sol, GLM-5.2, Tencent Hy3…), i nuovi partono a
  $20 e salgono da soli quando parte un deal — sempre sulla pagina ufficiale del
  piano la tabella aggiornata;
- Kimi K2.7/K2.6 mostrano output > contesto: è così che li pubblicano i provider
  upstream (budget di output separato dai token di reasoning).

## Passo 4 — Uso e verifica

```powershell
# Dopo aver riaperto il terminale: la config deve caricare senza errori
opencode

# Modello diretto (headless)
opencode -m commandcode/deepseek/deepseek-v4-flash "spiega questa configurazione"

# Dall'interfaccia: /models → provider "Command Code GOAT"
```

## Privacy e ZDR

- La [documentazione privacy](https://commandcode.ai/privacy) dichiara nessun
  addestramento sui dati utente e zero-data-retention verso gli upstream dove
  disponibile.
- Il Provider API supporta l'header `x-cmd-zdr: 1` per forzare instradamento solo
  verso upstream ZDR (la richiesta **fallisce** con 422 se il modello non ne ha
  uno). Da OpenCode si può aggiungere con `"headers": { "x-cmd-zdr": "1" }` nelle
  `options` del provider, sapendo che può cambiare l'upstream che serve la richiesta
  e quindi il prezzo effettivo.

## Troubleshooting

| Sintomo | Causa | Fix |
|---|---|---|
| `Invalid 'Authorization' header or token` | `COMMANDCODE_API_KEY` assente/vuota al momento dell'avvio di OpenCode | Impostare la variabile a livello utente e **riaprire il terminale** |
| OpenCode non parte: `Missing key provider.commandcode.models.….limit.output` | Blocco `limit` con solo `context` | Aggiungere `output` a ogni `limit` (o rimuovere `limit`) |
| `403 upgrade_required` su un modello `claude-*` | Piano GOAT: i Claude richiedono Pro/Max o crediti extra | Non configurare modelli Claude con GOAT, oppure acquistare crediti pay-as-you-go |
| `400` con rimando a `/messages` o `/chat/completions` | Modello inviato all'endpoint del formato sbagliato | Claude solo su SDK Anthropic, tutto il resto su OpenAI-compatible |
| `429 rate_limit_error` | Limite upstream o finestra GOAT esaurita | Attendere il reset della finestra ($14/5h); i modelli free restano disponibili |
| Funziona dal terminale ma **non da VS Code** (terminale integrato o estensione opencode) | `Code.exe` era già in esecuzione prima dell'impostazione della variabile: su Windows ogni processo eredita l'ambiente solo all'avvio, e terminale integrato/estensione sono figli di `Code.exe` | Chiudere **completamente** VS Code (File → Exit, verificare in Gestione attività che non restino processi `Code.exe`) e riaprirlo; se persiste, riavviare Windows |
| Lista modelli diversa da questa tabella | Catalogo dinamico, aggiornato di frequente | Rigenerare la lista da `/provider/v1/models` e riconciliare gli ID |
| Config ignorata del tutto | Chiave `"providers"` plurale, `package`/`settings`/`modelID` (schema non OpenCode) | Usare `provider`/`npm`/`options` come nel Passo 2 |

## Verdetto onesto

**L'integrazione funziona ed è poco lavoro: un provider, una variabile d'ambiente,
37 modelli selezionabili.** Tre riserve da tenere presenti:

1. **I limiti di output non sono documentati da Command Code**: i valori della
   tabella vengono da models.dev (upstream). Sopravvalutarli è benigno (OpenCode
   pianifica output più ambiziosi), sottovalutarli limita la pianificazione; il
   collaudo pratico resta l'unica verifica definitiva.
2. **Con il solo piano GOAT l'SDK Anthropic è inutilizzabile** (nessun Claude
   incluso): configurarlo comunque porta solo errori 403. Va aggiunto se e quando
   si attiva Pro/Max o si acquistano crediti.
3. **Il piano GOAT è pensato per la propria CLI**: la documentazione stessa nota
   che l'harness della CLI (cache hit ~98%, Read tool) fa rendere di più gli stessi
   crediti. L'uso via OpenCode è comodo per chi vive già lì, ma per sessioni lunghe
   il confronto costi/benefici con la CLI va rifatto sul proprio workload reale.

## Riferimenti

1. Command Code, [Provider API](https://commandcode.ai/docs/provider) — endpoint, autenticazione, errori, ZDR.
2. Command Code, [GOAT Plan](https://commandcode.ai/docs/plans/goat) — modelli inclusi, contesti, crediti per modello, finestre d'uso.
3. Command Code, [Provider API — pagina prodotto](https://commandcode.ai/provider/) — piano Provider pay-as-you-go ($15/mese) per uso API intensivo.
4. OpenCode, [Custom provider](https://opencode.ai/docs/providers/) — sintassi `provider`/`npm`/`options`, `limit.context`/`limit.output`, variabili `{env:…}`.
5. models.dev — database community dei limiti per modello (fonte dei soli `output`, non dichiarati da Command Code).
