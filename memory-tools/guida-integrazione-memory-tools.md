# Guida operativa: integrazione di mem0, hindsight, llm_wiki, TencentDB e coesistenza con gbrain

Documento companion di `confronto-memory-tools.md`. Sei focus operativi:

1. **mem0 vs hindsight** — come si integra e si usa in Claude Code e OpenCode.
2. **llm_wiki** — installazione passo passo su Windows.
3. **Coesistenza di gbrain con mem0/hindsight.**
4. **Costi di hindsight** — stima mensile e configurazione consigliata (sez. 4).
5. **Costi di gbrain e confronto con hindsight** (sez. 5).
6. **TencentDB Agent Memory** — analisi e (mancata) integrazione in CC/OpenCode, uso combinato con gbrain + graphify (sez. 6).

> **⚠️ Cornice — leggere prima.** Questa guida mostra il *come*
> installare hindsight/mem0; il *se/quando* usarli dipende dall'archetipo
> (vedi [`confronto-memory-tools.md`](confronto-memory-tools.md) sez. 0):
>
> - **Coding agent interattivo (Archetipo A)** → la memoria
>   *auto-iniettata a ogni turno* peggiora il **context rot** (fonte:
>   Anthropic *Effective context engineering*, *Best practices for Claude
>   Code*; arXiv 2307.03172). Default: CLAUDE.md/AGENTS.md piccolo +
>   retrieval on-demand; se serve persistere pattern → **gbrain on-demand
>   e curato**. **Non** usare il plugin auto-capture di hindsight qui.
> - **Agente autonomo / long-horizon (Archetipo B: OpenClaw, Hermes,
>   chatbot, "AI employees")** → qui hindsight (e mem0) sono la scelta
>   giusta. È il loro caso d'uso dichiarato.
>
> I comandi di installazione di hindsight/mem0 valgono quindi per
> l'**Archetipo B**, o per l'uso **manuale on-demand** sull'Archetipo A —
> non come memoria auto-iniettata sul coding agent.

Setup di riferimento: **Windows 11**, shell Git Bash, due sottoscrizioni LLM entrambe OpenAI-compatible:

| Sottoscrizione | Endpoint | Modello |
|---|---|---|
| Opencode Go | `https://opencode.ai/zen/go/v1` | `deepseek-v4-flash` |
| Zai (GLM) | `https://api.z.ai/api/coding/paas/v4` | `glm-5.2` / `glm-4.5-flash` |

> **Data e fonti.** Ricerca di luglio 2026 su fonti primarie (repo GitHub, docs ufficiali). Ogni comando riportato è verificato sulle docs ufficiali; dove un dettaglio non è documentato è segnato esplicitamente come *"non documentato"*.

---

## 1. mem0 vs hindsight — confronto operativo in Claude Code e OpenCode

### 1.1 Modalità di integrazione a confronto

I due tool hanno filosofie opposte:

| | **mem0** | **hindsight** |
|---|---|---|
| Modello prevalente | **Cloud** (MCP hosted) o **library Python** | **Self-hosted** (Docker/pip sul tuo PC) |
| MCP server | Cloud-only (`mcp.mem0.ai/mcp`); self-hosted = solo REST | Locale (`localhost:8888/mcp`), 29 tool |
| Memoria trasparente (zero modifiche agente) | No — l'agente chiama i tool esplicitamente | **Sì** via plugin (hook su Claude Code / eventi su OpenCode) |
| Dove stanno i dati | Cloud (o tuo server se self-host) | **Tuo PC** (pg0 embedded) |
| Provider LLM per l'estrazione | Config dict; DeepSeek nativo ma **embedder da risolvere** | `opencode-go` e `zai` **nativi, zero config** |

**Sintesi:** mem0 vince su *benchmark + ecosistema skill*, hindsight vince su *memoria trasparente + 100% locale + provider nativi* — ma **"memoria trasparente" è un vantaggio solo per l'Archetipo B**. La "memoria trasparente" = auto-iniezione a ogni turno = proprio il pattern che il context rot penalizza sul coding agent interattivo (Archetipo A, confronto sez. 0). hindsight-auto-capture va quindi sull'**Archetipo B** (agenti autonomi); sull'Archetipo A: o niente memoria (CLAUDE.md), o gbrain on-demand, oppure hindsight/mem0 in **modalità manuale** (MCP esplicito / `autoRecall:false`). Le tabelle operative qui sotto descrivono *come* si installa, non *se* installarlo sul coding agent.

### 1.2 mem0 in Claude Code

**Percorso consigliato: cloud MCP.** Serve una API key gratuita su `app.mem0.ai`.

```bash
# Registrazione agente + API key (5 secondi, niente dashboard)
mem0 init --agent        # oppure creala su app.mem0.ai

# Aggiungi l'MCP cloud a Claude Code
claude mcp add --transport http mem0-mcp https://mcp.mem0.ai/mcp
```

Dove finisce la config su Windows: l'MCP viene salvato in `~/.claude.json` (cioè `C:\Users\genna\.claude.json`, **alla root della home**, non dentro `~/.claude/`), chiave `mcpServers`. Per scope di progetto si usa `.mcp.json` nella root del progetto.

Tool esposti all'agente: `add_memory`, `search_memories`, `get_memories`, `get_memory`, `update_memory`, `delete_memory`, `list_entities`, `list_events`, ecc. (11 tool). L'agente **li chiama esplicitamente** quando lo ritiene utile — non c'è cattura automatica.

**Skill aggiuntive** (prompt pack che insegnano all'agente l'SDK/CLI di mem0; utili se * costruisci app con* mem0, meno se lo usi solo come memoria):
```bash
npx skills add https://github.com/mem0ai/mem0 --skill mem0 -g --copy
npx skills add https://github.com/mem0ai/mem0 --skill mem0-cli -g --copy
```
Atterrano in `~/.claude/skills/<name>/SKILL.md`. Su Windows `--copy` invece del symlink (i symlink richiedono admin/Developer Mode).

### 1.3 mem0 in OpenCode

**Skill pack** (mem0 non ha un plugin MCP "nativo opencode", ma le skill funzionano):
```bash
npx skills add https://github.com/mem0ai/mem0 --skill mem0 --agent opencode -g --copy
```
Atterra in `~/.config/opencode/skills/mem0/SKILL.md`. L'agente usa la CLI mem0 (`mem0 add`, `mem0 search`) o l'API HTTP via i suoi tool `bash`.

**Oppure MCP cloud** (più pulito) — in `opencode.json` (progetto) o `~/.config/opencode/opencode.json` (globale):
```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "mem0": {
      "type": "remote",
      "url": "https://mcp.mem0.ai/mcp",
      "enabled": true
    }
  }
}
```

### 1.4 hindsight in Claude Code — due percorsi

hindsight ha un server **locale**. Prima di tutto fai partire il server (§1.6), poi scegli:

**A) Memoria esplicita (MCP, l'agente chiama retain/recall/reflect):**
```bash
claude mcp add --transport http hindsight http://localhost:8888/mcp/
# modalità "single-bank" (niente bank_id su ogni chiamata):
claude mcp add --transport http hindsight http://localhost:8888/mcp/mio-progetto/
```
Equivalente in `.mcp.json`:
```json
{
  "mcpServers": {
    "hindsight": { "type": "http", "url": "http://localhost:8888/mcp/" }
  }
}
```
Tool esposti: `retain`, `recall`, `reflect` + gestione modelli mentali, direttive, documenti, tag, banche (29 tool in multi-bank, 26 in single-bank).

**B) Memoria trasparente (plugin ufficiale, cattura automatica):**
```bash
claude plugin marketplace add vectorize-io/hindsight
claude plugin install hindsight-memory
```
Il plugin usa **hook** di Claude Code: `UserPromptSubmit` → recall automatico (inietta ricordi come contesto invisibile), `Stop` → retain automatico. Avvia un daemon locale su **porta 9077** via `uvx`, oppure punta a un server esterno tramite `~/.hindsight/claude-code.json`:
```json
{ "hindsightApiUrl": "http://localhost:8888" }
```
> ⚠️ Il plugin espone `HINDSIGHT_LLM_PROVIDER` con una lista **più piccola** del server (`openai, anthropic, gemini, groq, ollama, claude-code, …`) — **`opencode-go` e `zai` NON ci sono**. Per usare Opencode Go col plugin: fai girare il server hindsight con `HINDSIGHT_API_LLM_PROVIDER=opencode-go` (§1.6) e punta il plugin a quel server via `hindsightApiUrl`. Oppure usa `HINDSIGHT_LLM_PROVIDER=claude-code` (riusa il tuo login Claude, zero chiavi extra).

### 1.5 hindsight in OpenCode

Plugin ufficiale `@vectorize-io/opencode-hindsight` in `opencode.json`:
```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugin": [["@vectorize-io/opencode-hindsight", {
    "hindsightApiUrl": "http://localhost:8888",
    "bankId": "mio-progetto"
  }]]
}
```
```bash
export HINDSIGHT_API_URL=http://localhost:8888
opencode
```
OpenCode installa il plugin npm da solo. Funzioni: tool `hindsight_retain`/`recall`/`reflect`, **auto-retain su `session.idle`**, **auto-recall a inizio sessione**, e un hook di *compaction* che **preserva i ricordi quando la finestra di contesto viene tagliata** (utile nei progetti lunghi). Per usarlo in modalità solo-manuale: `autoRecall: false`, `autoRetain: false`.

### 1.6 Far girare il server hindsight (prerequisito per 1.4–1.5)

**Opzione 1 — pip bare-metal (la più leggera su Windows, niente Docker):**
```bash
pip install hindsight-api
export HINDSIGHT_API_LLM_PROVIDER=opencode-go     # o zai
export HINDSIGHT_API_LLM_API_KEY=sk-y...           # tua Zen key
hindsight-api          # API su http://localhost:8888, UI su :9999
```
Provider e default **baked-in** (zero config oltre la key):

| Provider | Modello default | Base URL |
|---|---|---|
| `opencode-go` | `deepseek-v4-flash` | `https://opencode.ai/zen/go/v1` |
| `zai` | `glm-4.5-flash` | `https://api.z.ai/api/coding/paas/v4` |

> Per usare `glm-5.2` invece del default `glm-4.5-flash`: `export HINDSIGHT_API_LLM_MODEL=glm-5.2` (compatibilità non verificata sulle docs, ma l'endpoint è OpenAI-compatible).

**Opzione 2 — Docker (più riproducibile):**
```bash
docker run -d --name hindsight --restart unless-stopped \
  -p 8888:8888 -p 9999:9999 \
  -e HINDSIGHT_API_LLM_PROVIDER=opencode-go \
  -e HINDSIGHT_API_LLM_API_KEY=sk-y... \
  -v hindsight-data:/home/hindsight/.pg0 \
  ghcr.io/vectorize-io/hindsight:latest
```
Volume *named* (non bind-mount host) per i permessi UID 1000. In produzione: `HINDSIGHT_API_WORKER_ID=hindsight-prod` per far sopravvivere i task ai restart.

**Verifica:** `curl http://localhost:8888/v1/health` + apri `http://localhost:9999` (Control Plane web UI).

> **Requisito 65k output-token per `retain`** (reale, documentato). `deepseek-v4-flash` è il default del provider `opencode-go` quindi quasi certamente lo soddisfa. Se vedi troncamento nei log (finish-reason `length`): `export HINDSIGHT_API_RETAIN_MAX_COMPLETION_TOKENS=32000` (o 16000) e abbassa `HINDSIGHT_API_RETAIN_CHUNK_SIZE`.

### 1.7 Configurare l'LLM *di mem0* (solo modalità library/self-host)

mem0 ha bisogno di un LLM per estrarre i fatti. **Nella modalità cloud MCP non te ne occupi** (usa i modelli hosted). Conta solo se usi mem0 come **library Python** o **self-host**:

```python
from mem0 import Memory
config = {
  "llm": {
    "provider": "deepseek",
    "config": {
      "model": "deepseek-v4-flash",
      "deepseek_base_url": "https://opencode.ai/zen/go/v1",
      "api_key": "sk-y..."
    }
  }
}
m = Memory.from_config(config)
```
> ⚠️ **Problema embedder:** mem0 richiede anche un modello di embedding (default `text-embedding-3-small` di OpenAI). L'endpoint Opencode Go **molto probabilmente non serve `/v1/embeddings`** (issue nota #4057). Soluzioni: embedding locale via Ollama, oppure una chiave OpenAI solo per gli embedding. Questo vale **solo per library/self-host**, non per cloud MCP.

### 1.8 Tabella di confronto operativo (cosa fare davvero)

| Criterio | mem0 | hindsight |
|---|---|---|
| **Setup minimo per Claude Code** | API key cloud + 1 comando `claude mcp add` | Avvia server + 1 comando `claude mcp add` (oppure plugin) |
| **Setup minimo per OpenCode** | skill o MCP cloud in `opencode.json` | server + plugin in `opencode.json` |
| **Memoria automatica (l'agente non ci pensa)** | ❌ No, chiamate esplicite | ✅ Sì (hook/eventi) |
| **Dati sul tuo PC** | ❌ Cloud (o self-host complesso) | ✅ Sempre locale |
| **Provider Opencode Go/Zai** | DeepSeek nativo (library); embedder da risolvere | ✅ **Nativi, zero config** |
| **Costo token estrazione** | A ogni `add` (esplicito) | A ogni `retain` + hook ( può essere ad alto volume) |
| **Windows** | Node per npx; Docker+Make per self-host | ✅ Supporto completo (pip o Docker) |
| **Maturità integrazione agent** | Skill per CC/Codex/Cursor/OpenCode/OpenClaw | Plugin CC + OpenCode + 50+ integrazioni |

### 1.9 Quale scegliere

La scelta va fatta sull'**archetipo di agente** (confronto sez. 0), non
sul benchmark di recall:

- **Coding agent *interattivo* (Archetipo A)** → **di default nessun
  memory layer**. CLAUDE.md/AGENTS.md piccolo + retrieval on-demand. Se
  proprio vuoi persistere pattern → **gbrain on-demand** (locale, curato,
  no auto-iniezione). hindsight/mem0 **solo in modalità manuale on-demand**
  (MCP esplicito; `autoRecall:false`), e solo se ti serve uno scopo che
  gbrain non copre.
- **Agente *autonomo/long-horizon/conversazionale* (Archetipo B: OpenClaw,
  Hermes, chatbot)** → **hindsight** con auto-capture (qui è giusto così:
  il task è lungo, l'agente deve ricordare e imparare). 100% locale,
  provider `opencode-go`/`zai` nativi. Minore attrito operativo.
- **Fatti espliciti, controllati, cross-sessione, e ti sta bene il cloud**
  → **mem0** MCP cloud (l'agente chiama `add`/`search` quando serve).
  Modello on-demand → accettabile anche sull'Archetipo A **se** accetti il
  cloud.
- **Privacy assoluta / niente cloud, Archetipo B** → **hindsight**
  self-hosted (mem0 self-hosted è fattibile ma più laborioso e senza MCP).

---

## 2. llm_wiki — installazione passo passo (Windows)

### 2.1 Prerequisiti

- **WebView2 Runtime** — richiesto (app Tauri v2). Su Windows 11 è **già installato**; su Win11 LTSC/VM spoglie va installato a mano da Microsoft.
- **Node.js LTS** — serve solo se vuoi buildare l'MCP server da sorgente (`npm install && npm run tauri build`). Per l'uso normale basta l'installer.

### 2.2 Download e installazione

1. Vai su https://github.com/nashsu/llm_wiki/releases/latest
2. Versione corrente: **v0.4.23** (giugno 2026). Scarica uno dei due asset Windows:
   - `LLM.Wiki-0.4.23_x64_en-US.msi` (30 MB) — installer MSI
   - `LLM.Wiki-0.4.23_x64-setup.exe` (21 MB) — installer NSIS
3. (Opzionale) verifica SHA-256 dal release page.
4. Doppio clic sull'MSI. **L'installer non è firmato** → aspettati un avviso SmartScreen "app non riconosciuto": **"More info" → "Run anyway"**.
5. Lancia "LLM Wiki" dal menu Start.

### 2.3 Primo avvio: progetto, purpose.md, schema.md

1. Crea un **nuovo progetto** scegliendo un template: *Research, Reading, Personal Growth, Business, General*. Ogni template preconfigura `purpose.md` e `schema.md`.
2. Scegli la cartella del progetto su disco (es. `C:\Users\genna\Documents\informatica-wiki`).

Layout creato:
```
informatica-wiki/
├── purpose.md          # obiettivi, domande chiave, scope (l'LLM lo legge a ogni ingest/query)
├── schema.md           # regole strutturali della wiki
├── raw/
│   ├── sources/        # documenti importati (immutabili)
│   └── assets/         # immagini locali
├── wiki/
│   ├── index.md        # catalogo contenuti
│   ├── log.md          # storico operazioni
│   ├── overview.md     # sommario globale (auto-aggiornato)
│   └── entities/ concepts/ sources/ queries/ synthesis/ comparisons/
├── .obsidian/          # config vault Obsidian (auto-generato)
└── .llm-wiki/          # config app, cronologia chat, review items
```

Le impostazioni dell'app risiedono in `%APPDATA%\com.llmwiki.app` (dedotto dall'identifier Tauri `com.llmwiki.app`); il **contenuto della wiki è nella cartella progetto**, non lì.

### 2.4 Configurazione del provider LLM (Opencode Go o Zai)

**Settings (icona ingranaggio) → provider "Custom"** (l'opzione OpenAI-compatible). Tre campi:

| Campo | Valore |
|---|---|
| Base URL / Endpoint | vedi sotto |
| API Key | la tua chiave |
| Model name | vedi sotto |

**Opencode Go:**
```
Base URL:  https://opencode.ai/zen/go/v1
API Key:   sk-y...   (tua Zen key)
Model:     deepseek-v4-flash
```

**Zai (GLM):**
```
Base URL:  https://api.z.ai/api/coding/paas/v4   (verifica il prefisso /v1 corretto dal tuo dashboard Zai)
API Key:   <tua Zai key>
Model:     glm-5.2   (oppure glm-4.5-flash)
```

> ⚠️ **Config singola.** llm_wiki usa **un solo provider** per ingest + chat (non c'è split documentato fra "LLM di analisi" e "LLM di chat"). Per usare l'altra sottoscrizione, cambi i campi. Le etichette esatte dei campi non sono documentate nel README (esistenza dei 3 campi: alta confidenza; etichette verbatim: media).

### 2.5 Embeddings / Vector Search (opzionale, default OFF)

- **Settings → Vector Search (opt-in).** Separato dall'LLM di chat: richiede un endpoint OpenAI-compatible `/v1/embeddings` con **key e modello propri**. Non c'è embedder locale di default.
- **Niente GPU** — LanceDB è embedded in Rust su CPU; il calcolo degli embedding avviene sul provider remoto.
- **Beneficio:** recall passa da 58.2% a 71.4%.
- Senza vector search, la query usa ricerca tokenizzata + espansione sul grafo (l'app è pienamente funzionale).
- ⚠️ Verifica che il tuo endpoint serva davvero `/v1/embeddings` prima di abilitarlo (non tutti gli endpoint chat OpenAI-compatible lo espongono).
- 💡 **Embeddings locali gratis**: puoi puntare Vector Search a **Ollama + embeddinggemma** (lo stesso modello di gbrain) invece di un endpoint remoto a pagamento. Ricetta completa in **2.11**.

### 2.6 Import dei documenti

Tre canali (vista Sources): **drag-and-drop**, **file picker**, **import cartella ricorsivo** (preserva la struttura; il path diventa contesto di classificazione, es. `algoritmi > ordinamento`).

| Formato | Come viene parsato |
|---|---|
| PDF | `pdf-extract` Rust (testo); opzionale **MinerU cloud** per tabelle/formule/layout densi |
| DOCX | `docx-rs` → Markdown (heading, liste, tabelle) |
| PPTX | ZIP+XML, slide per slide |
| XLSX/XLS/ODS | `calamine`, tipi cella, multi-foglio |
| Immagini | anteprima nativa |
| Web clip | Readability.js + Turndown.js → Markdown |

**Two-step chain-of-thought ingest** = **2 chiamate LLM per documento** (Step 1 analisi → Step 2 generazione pagine wiki). Quindi costa token. Mitigazioni built-in: **cache SHA256** (file immutabili saltati), **coda persistente** (elaborazione seriale, sopravvive ai restart, retry ×3), timeout 15 min.

> PDF **solo-immagine/scansionati senza layer di testo** non funzionano col parser base (serve MinerU, che però carica il PDF sul loro cloud — attenzione ai dati sensibili). Tempo/costo per documento **non documentati**: aspettati 2 chiamate a contesto pieno per documento nuovo; con `glm-5.2` (flagship) un PDF grande può richiedere 1–3 minuti.

> 💡 **MinerU locale senza cloud** (privacy + niente quota): llm_wiki **non** permette un endpoint MinerU custom, ma puoi lanciare MinerU in Docker (GPU) o via pip (CPU) → produce markdown → import in llm_wiki. Workaround completo in **2.12**.

### 2.7 MCP / HTTP API (integrazione con Claude Code) — opzionale

L'app è pienamente usabile senza. Per far interrogare la wiki a Claude Code/Codex:

- **HTTP API built-in** su `http://127.0.0.1:19828` (solo localhost), **protetta da token** (senza token → 401). Si attiva in **Settings → API + MCP**: *Enable local HTTP API* → *Generate new token*.
- **Skill pronta (raccomandata, basata su HTTP, niente config MCP):**
  ```bash
  npx skills add https://github.com/nashsu/llm_wiki_skill.git --skill llm-wiki
  ```
  È una skill *solo-documentazione*: insegna all'agente a chiamare l'API HTTP con curl/fetch. Token via env `LLM_WIKI_API_TOKEN` (PowerShell: `$env:LLM_WIKI_API_TOKEN="..."`; Git Bash: `export LLM_WIKI_API_TOKEN=...`).
- **MCP server bundle** (in `mcp-server/` del repo): `npm run mcp:build`, poi **Settings → API + MCP mostra uno snippet MCP copiabile con i path corretti per la tua macchina**. Non copiare snippet trovati in giro — usa il pulsante copy in-app.

### 2.8 Compatibilità Obsidian

Confermata: la **cartella progetto** si apre direttamente come vault Obsidian ("Open folder as vault"). L'app usa `[[wikilink]]` e frontmatter YAML, nativi di Obsidian. Il config `.obsidian/` è auto-generato.

### 2.9 Gotcha Windows

- **Comportamento chiusura:** su Windows la X mostra un **dialogo di conferma** prima di uscire (su macOS va in background). Click sulla X = quit-con-conferma, non hide.
- **Path normalization** unificata (backslash → slash) su 22+ file; **safe per filename CJK** (slicing per carattere, non per byte).
- **Conflitto di porte:** API su **19828**, Chrome extension su **19827**. Se un altro processo le occupa l'API non parte. Diagnostica: `netstat -ano | findstr :19828` per trovare il colpevole, poi chiudi/riavvia.
- **Niente GPU** usata dall'app; ingest limitato da latenza API + parser Rust (CPU). Footprint di memoria non documentato.

### 2.10 Verifica rapida end-to-end

1. Installa (2.2), crea progetto template "Research" (2.3).
2. Settings → Custom → incolla Opencode Go (2.4).
3. Sources → importa una cartella di appunti di informatica (2.6); guarda l'Activity Panel (2 chiamate LLM/doc).
4. Apri la wiki in Obsidian (2.8).
5. (Opzionale) Settings → API + MCP → abilita HTTP API + token; installa la skill (2.7) per interrogarla da Claude Code.

### 2.11 Embeddings locali via Ollama (embeddinggemma) — ✅ fattibile

**Verdetto: SÌ.** llm_wiki accetta qualsiasi endpoint OpenAI-compatible `/v1/embeddings` con un campo URL **free-text** (non dropdown), separato dal provider di chat. Ollama espone proprio `/v1/embeddings` e `embeddinggemma` è un modello Ollama di prima classe. Quindi puoi avere **chat = Opencode Go (DeepSeek)** e **embeddings = Ollama embeddinggemma (locale, gratis)** — lo stesso modello che già usi per gbrain.

Verifica luglio 2026 sul sorgente di llm_wiki (`embedding-section.tsx`, `embedding.ts`, `endpoint-normalizer.ts`).

**Setup Ollama (una tantum):**
```bash
ollama pull embeddinggemma      # 622 MB, 300M params, multilingua, 768d
ollama serve                    # o già attivo come servizio
```

**Config in llm_wiki → Settings → (Vector Search / Embeddings):**

| Campo | Valore |
|---|---|
| Enable Vector Search | ON |
| Endpoint | `http://localhost:11434/v1` (l'app aggiunge `/embeddings` in automatico; valori come `…/v1/embeddings` vengono normalizzati) |
| API Key | `ollama` (qualunque stringa non vuota; Ollama la ignora. Anche vuoto funziona) |
| Model | `embeddinggemma` |
| Output Dimensionality | vuoto (usato solo per embedder Google-native) |

Poi **Test Connection** → dovrebbe rispondere `Connected. Returned 768 dimensions in N ms`. Quindi **Re-index all pages** per embeddingsare la wiki esistente.

**Note tecniche:**
- **Dimensione flessibile**: LanceDB ricava la dim dal primo embedding (768). Cambiare embedder in futuro = un click su **Reindex** (droppa e ricostruisce la tabella vector).
- **Origin header auto-iniettato**: llm_wiki aggiunge `Origin: http://localhost` per gli endpoint locali → in genere **non serve toccare `OLLAMA_ORIGINS`** (fix integrato in `embedding.ts`).
- **Chunk size**: embeddinggemma ha contesto 2K — mantieni `Max Chunk Chars` ~1000 (default).

> ⚠️ **Caveat (issue #367 aperta)**: su Windows alcuni utenti segnalano **403** da Ollama embeddings. Il fix dell'Origin header è nei build recenti (`main`), ma **verifica con Test Connection prima di fare un reindex massivo**. Se il 403 persiste, workaround: avvia Ollama con `OLLAMA_ORIGINS=*`.

**Qualità**: embeddinggemma è multilingua, adeguato per materiale di informatica in italiano. Il lift di recall pubblicato (58.2%→71.4%) è misurato con un altro embedder; con embeddinggemma il lift effettivo può differire. Se la recall su italiano ti delude, fai A/B con `nomic-embed-text` (768d, stessa dim → niente reindex per confrontare).

### 2.12 Import PDF complessi via MinerU locale (Docker) — workaround

**Verdetto: integrazione diretta NO; workaround markdown SÌ.** llm_wiki hardcoda `https://mineru.net/api/v4` in `src/lib/mineru.ts` (verificato su v0.4.23 e main) — `MineruConfig` ha solo `{enabled, token, modelVersion}`, nessun URL configurabile. Inoltre l'API self-hosted di MinerU ha una **forma REST diversa** dalla cloud (directory locale vs zip scaricato), quindi non basta patchare l'URL. La via è il **workaround**: MinerU locale produce markdown → lo importi in llm_wiki (che digerisce il markdown nativamente).

**Quando serve (vs parser built-in):** il parser built-in (`pdf-extract`, layer di testo) basta per PDF digitali puliti. Usa MinerU locale per i casi hard: **PDF scansionati/solo-immagine**, **tabelle dense**, **formule/matematica** (MinerU emette LaTeX), **layout multi-colonna**, o contenuti **sensibili** che non vuoi inviare al cloud MinerU.

**MinerU locale — due opzioni:**

*GPU (veloce, per volumi):* immagine Docker ufficiale (build locale, base vLLM). Richiede **NVIDIA 8GB+ VRAM**, Linux/WSL2 (Windows+WSL2 OK, macOS no).
```bash
git clone https://github.com/opendatalab/MinerU.git && cd MinerU
docker build -t mineru:latest -f docker/global/Dockerfile .   # build lento la prima volta (scarica i modelli)
docker run --rm --gpus all --shm-size 32g --ipc=host \
  -v "$(pwd)/pdfs:/in" -v "$(pwd)/out:/out" \
  mineru:latest mineru -p /in/lezione.pdf -o /out -b hybrid-engine
```

*CPU (senza GPU, più lento, niente Docker):* pip in un venv.
```bash
pip install 'mineru[core]'
mineru -p lezione.pdf -o out -b pipeline     # pipeline = backend CPU
```

Output: `out/lezione/lezione.md` + `out/lezione/images/*.jpg` (+ file di debug ignorabili).

**Import in llm_wiki** (due vie equivalenti):
- **Drag-drop**: Sources → Import documents → trascina il `.md` (e la cartella `images/` accanto, così i link relativi si risolvono).
- **Auto-watch**: copia `.md` + `images/` in `<progetto>/raw/sources/lezione/` → llm_wiki li rileva (Source Folder Auto-Watch) e fa il normale ingest two-step.

**Vantaggi vs MinerU cloud**: niente token, niente quota (la cloud ha 200 pagine/file, 200MB/file, quota giornaliera), e **i PDF non lasciano mai il tuo PC**. Trade-off: gestisci tu container/GPU.

> **Gotcha**: i link immagini del markdown di MinerU sono relativi (`images/<hash>.jpg`) — tieni la cartella `images/` insieme al `.md` quando importi. Eventuali tabelle HTML nel markdown vengono comunque gestite dal parser built-in di llm_wiki (Turndown.js); la conversione "pulita" che fa il path cloud MinerU non ce l'hai nel workaround (differenza minore).

---

## 3. Coesistenza di gbrain con mem0/hindsight

### 3.1 Stato attuale del tuo gbrain

Il tuo gbrain è il **PGLite locale v0.42.56.0**, con **5 pagine / 5 chunk** — quindi un brain embedded, single-writer, ancora poco popolato. Configurato con DeepSeek V4 Flash via Opencode Go + embeddinggemma locale (Ollama). `gbrain think` verificato end-to-end.

### 3.2 Possono coesistere? Sì — ma con vincoli reali

Architetturalmente **sì**: gbrain, mem0 e hindsight sono **processi indipendenti con store indipendenti**. gbrain usa PGLite embedded, hindsight usa pg0 embedded, mem0 (cloud) sta sui loro server. **Non si leggono/condividono dati tra loro.** Possono girare contemporaneamente. I vincoli sono operativi, non di compatibilità:

### 3.3 I 5 vincoli concreti

1. **gbrain single-writer PGLite (interno a gbrain).** Solo **un** processo può *scrivere* nello stesso brain alla volta. Se apri gbrain MCP in opencode **e** in Claude Code insieme, il secondo non acquisisce il lock. Questo **non c'entra** con mem0/hindsight (loro non toccano il PGLite di gbrain), ma limita come usi gbrain stesso. mem0/hindsight non hanno questo limite.
2. **Conflitto di porte (solo se tutto self-hosted).**
   - gbrain: nessuna porta (embedded).
   - hindsight: **8888** (API+MCP) / 9999 (UI) — o **9077** (daemon plugin CC).
   - mem0 self-host: **8888** (REST) / 3000 (dashboard).
   - llm_wiki: **19828** / 19827.
   - ⚠️ **hindsight e mem0 self-hosted vogliono entrambi la 8888** → se li self-hosti insieme, cambia porta a uno dei due (`-p 8889:8888`). Con **mem0 cloud** (consigliato) nessun conflitto.
3. **Costo token di estrazione (il vero costo della coesistenza).** Ogni tool chiama l'LLM per estrarre fatti: gbrain `extract_facts` + dream cycle, hindsight `retain` su ogni hook, mem0 `add` esplicito. Averli attivi **insieme** moltiplica le chiamate LLM (vedi sez. 4 — punta hindsight su **DeepSeek diretto**, non sul cap di Opencode Go). Strategia: attiva l'**auto-cattura su un solo tool**, gli altri solo su chiamata esplicita.
4. **Affollamento del contesto MCP.** gbrain (30+ tool) + hindsight (29) + mem0 (11) = **70+ tool MCP** caricati nel contesto di Claude Code. Pesa su token e può confondere il modello su *quale* memoria usare. Carica per-progetto solo quelli che ti servono.
5. **Ridondanza / duplicazione divergente.** `extract_facts` (gbrain) + `retain` (hindsight) + `add` (mem0) catturano tutti i fatti della conversazione → **tre copie** che possono divergere o contraddirsi. Decidi **una sola fonte di verità** per categoria di informazione.

### 3.4 Strategia dei ruoli (come dividere il lavoro)

> **I ruoli vanno assegnati *per archetipo*, non per "tool di coding".**
> La tabella qui sotto descrive la *natura* di ciascun tool; ma su un
> **coding agent interattivo (Archetipo A)** hindsight non dovrebbe avere
> l'auto-capture attivo (context rot). La "memoria di sessione
> trasparente" è un ruolo da riservare all'**Archetipo B** (agenti
> autonomi). Sull'Archetipo A la memoria è **gbrain on-demand**.

Per evitare sovrapposizioni, assegna a ciascun tool un **ruolo non concorrente**:

| Tool | Ruolo | Archetipo | Cosa memorizza |
|---|---|---|---|
| **gbrain** | **Cervello/sintesi on-demand** (long-term) | A + KB | Knowledge base del progetto, pattern/convenzioni, synthesis (`think`), gap analysis. Popolato e interrogato *deliberatamente*. |
| **hindsight** | **Memoria che apprende** (auto-capture) | **B** | Cosa è successo nelle sessioni lunghe, decisioni, feedback → mental models. Via hook, l'agente non ci pensa. *Non* su coding interattivo. |
| **mem0** | **Fatti espliciti** (on-demand, cloud) | A (cloud) / B | Decisioni stabili, preferenze, convenzioni richiamate a comando. |

Oppure, più semplicemente: sul **coding interattivo** basta
**CLAUDE.md + gbrain on-demand** (zero hindsight auto-capture);
hindsight/mem0 entrano solo se fai girare **agenti autonomi (B)** o vuoi
uno store esplicito. È la configurazione con meno attrito, meno costo e
meno context rot.

### 3.5 Due configurazioni consigliate

**Scenario A — Coding interattivo: "CLAUDE.md + gbrain on-demand" (consigliato):**
- **CLAUDE.md/AGENTS.md** piccolo e curato come contesto base.
- **gbrain** come knowledge base del progetto + memoria on-demand di
  pattern (uso deliberato, **un solo client alla volta**).
- hindsight/mem0 **non attivi** sul coding interattivo (nessun
  auto-capture → niente context rot).
- Costo token: gbrain dream cycle + qualche `think`. Basso.

**Scenario B — Agenti autonomi (Archetipo B): "gbrain + hindsight":**
- **gbrain** → knowledge/synthesis del dominio (un client, dream cycle ON).
- **hindsight** → memoria con apprendimento dei tuoi agenti autonomi
  (OpenClaw/Hermes/chatbot), auto-capture ON (qui è corretto).
- **mem0 cloud** opzionale per fatti espliciti cross-sessione (no
  auto-capture). In **modalità cloud** per evitare la collisione di porta
  8888 con hindsight self-hosted.
- Costo token: più alto; giustificato solo se hai davvero agenti
  long-horizon in produzione.

### 3.6 Regole pratiche per farli convivere

- **Un solo tool con auto-capture.** Gli altri solo su chiamata esplicita dell'agente.
- **gbrain: un solo writer.** Scegli un client (opencode *oppure* Claude Code) per gbrain MCP; l'altro non lo usi in scrittura.
- **mem0 in cloud** se hindsight è self-hosted (evita la collisione sulla 8888).
- **Carica gli MCP per-progetto**, non globalmente: il progetto didattica carica solo gbrain; il progetto coding carica hindsight (+ mem0 se serve). Riduci il contesto MCP.
- **Una fonte di verità per categoria:** le decisioni di design vivono in **un** posto (es. gbrain o mem0), non in tutti e tre.

---

## 4. Costi di utilizzo di hindsight

> Verifica luglio 2026 su fonti primarie: opencode.ai/docs/go · api-docs.deepseek.com (pricing/kv_cache/rate_limit) · codice hindsight (`engine/retain/fact_extraction.py`) · vectorize.io/pricing.

### 4.1 I componenti di costo

| Componente | Costo | Note |
|---|---|---|
| **hindsight stesso** | **$0** | MIT, self-host, niente telemetria/limiti |
| **Embedding + reranker** | **$0** | Immagine `:latest` (full): BGE embedder + MiniLM reranker **locali**. ~1–1.5 GB RAM, **CPU-only ok** per uso singolo. (L'immagine `:slim` richiede embedder esterni a pagamento → evitala) |
| **LLM (`retain` / `reflect`)** | **Il vero costo** | Vedi 4.3 |
| **Macchina** | $0 | Docker + ~2 GB RAM, hai già il PC |

### 4.2 Sorpresa n.1 — Opencode Go NON è flat $5, ed è capped + throttled

Correzione alla premessa iniziale: **Opencode Go = "Zen Go"**, costa **$5 il primo mese poi $10/mese**, con **cap in dollari** (prezzati ai tariffari DeepSeek):

- **$60/mese** · **$30/settimana** · **$12/5 ore** di utilizzo.
- Nessun RPM/TPM pubblicato, ma esiste un **throttle per-minuto/concorrenza non documentato** che scatta sotto carico. Issue GitHub confermano che **agent di terze parti** su `opencode-go/deepseek-v4-flash` prendono **HTTP 503**, e plugin in background esauriscono il weekly cap in silenzio.
- Clausola ToS "grey-zone" sui processi in background (rivolta all'abuso, ma l'agente memory ci finisce dentro).

> ⚠️ **Conclusione:** il burst di 100–200 chiamate concorrenti di un `retain` su sessione lunga è **precisamente** ciò che fa scattare il throttle di Go. **Non usare l'endpoint Go per il daemon di memoria hindsight** — riservalo al coding interattivo.

### 4.3 Come consuma token hindsight

- **`retain`** = **N chiamate LLM concorrenti** (una per chunk di ~750 token), via `asyncio.gather` senza limite di parallelismo, **+ un'onda di auto-consolidation dopo ogni retain**. Una sessione di 120K token = ~160 chiamate concorrenti in un colpo.
- **`recall`** = **$0** — solo embedding + BM25 + grafo + rerank, tutti locali. Nessuna generazione LLM.
- **`reflect`** = fino a 10 chiamate, **solo manuale** (non schedulato). Costa solo se lo invochi tu.
- **Frequenza auto-retain:** plugin Claude Code ogni **10 turni** (modalità `full-session` = reinvia tutto il transcript), plugin OpenCode ogni **3 turni** + un retain pre-compaction. `full-session` è l'amplificatore: il costo **cresce** con la lunghezza della sessione.

### 4.4 DeepSeek diretto costa pochissimo

Prezzi `deepseek-v4-flash` su api.deepseek.com (caching automatica, 50× sconto sul prefisso in cache):

| | per 1M token |
|---|---|
| Input (cache miss) | **$0.14** |
| Input (cache hit) | **$0.0028** |
| Output | **$0.28** |

### 4.5 Stima mensile (DeepSeek diretto, single-user coding)

| Scenario | retain/giorno | Costo DeepSeek diretto | Su Opencode Go |
|---|---|---|---|
| **Basso** (sessioni corte ~40K tok, ogni 5+ turni, 2h/giorno) | ~5 | **~$0.5–1/mese** | $0 extra in $, ma throttle possible |
| **Medio** (sessioni 120K tok, ogni 3 turni, 4h/giorno) | ~13 | **~$4–6/mese** | $0 extra in $, **throttle ALTO sui burst** |
| **Pesante** (300K+ tok, ogni turno, 6h/giorno, verbose) | ~25 | **~$15–25/mese** | sfonda il **cap $30/settimana** + throttle certo |

> Confronto: hindsight **Cloud** di Vectorize carica **$10/M token sul retain** (sovrapprezzo 35–70× vs DeepSeek diretto). Self-host vince nettamente.

### 4.6 Configurazione consigliata (costo + affidabilità)

**Non usare Opencode Go per hindsight.** Usa Go per il coding interattivo, e una **chiave DeepSeek diretta** (api.deepseek.com, ricarico pay-as-you-go ~$5–10) per il daemon hindsight:

```bash
# invece di HINDSIGHT_API_LLM_PROVIDER=opencode-go, usa il provider deepseek nativo
export HINDSIGHT_API_LLM_PROVIDER=deepseek           # provider nativo hindsight
export HINDSIGHT_API_LLM_API_KEY=la-tua-deepseek-key  # chiave di api.deepseek.com
# modello default deepseek-v4-flash, base url baked-in
hindsight-api
```
> Verifica il valore provider/flag con `hindsight --help` / docs (`deepseek` è provider nativo di hindsight e gestisce il thinking mode di DeepSeek in modo trasparente). Costo reale: **sotto ~$5/mese** per uso tipico, zero throttle, zero grey-zone ToS.

**Leve di risparmio** (impatto decrescente):

1. `HINDSIGHT_API_ENABLE_AUTO_CONSOLIDATION=false` — toglie l'onda nascosta di chiamate dopo ogni retain (spesso la sorpresa più grossa).
2. Plugin `retainEveryNTurns` ↑ (OpenCode 3→10; Claude Code 10→15).
3. `retainMode` off `full-session` / sessioni più corte — ferma la riesumazione del transcript intero a ogni retain.
4. Mantieni `EXTRACTION_MODE=concise` (verbose moltiplica l'output).
5. `RETAIN_CHUNK_SIZE` ↑ (3000→6000 char) dimezza il numero di chiamate.
6. `RETAIN_BATCH_ENABLED=true` (~50% sconto via Batch API, asincrono).

### 4.7 In sintesi

- **Costo tipico reale: ~$0.5–6/mese** (DeepSeek diretto), indipendente dai $5→$10 di Opencode Go.
- **Non collegare hindsight all'endpoint Go**: il pattern burst-concorrente dei retain è incompatibile col suo throttle non documentato.
- Embedding e reranker sono **gratuiti e locali** (immagine full). `recall` non costa nulla. `reflect` solo se lo chiami tu.

---

## 5. Costi di gbrain e confronto con hindsight

> Verifica luglio 2026: `~/.gbrain/config.json` letta direttamente — `chat_model: deepseek:deepseek-v4-flash`, `provider_base_urls.deepseek: https://opencode.ai/zen/go/v1`, embedding `ollama:embeddinggemma` locale, **nessuna chiave/provider Anthropic**. Comandi dal `gbrain --help` del tuo binario v0.42.56.0.

### 5.1 Precisazione (corregge un'analisi precedente)

Un'analisi statica del codice aveva ipotizzato che i tier di default di gbrain (Sonnet/Haiku/Opus) "shadowassero" il tuo `chat_model` facendoti pagare Anthropic. **Verificato falso sul tuo sistema**: senza `ANTHROPIC_API_KEY` (env o config) gbrain **non può** chiamare `api.anthropic.com` — quelle chiamate fallirebbero con errore di auth, non verrebbero fatturate di nascosto. Poiché gbrain ti funziona, a runtime usa **DeepSeek via Opencode Go** come configurato. L'unica verifica "una-tantum" (a brain idle) è `gbrain models`, per vedere a quale modello risolve ogni tier/fase — ma il provider è DeepSeek.

### 5.2 Componenti di costo di gbrain

| Componente | Costo | Note |
|---|---|---|
| **gbrain stesso** | **$0** | MIT, self-host |
| **Embedding** | **$0** | `embeddinggemma` locale via Ollama (768d, gratis, offline) |
| **`extract_facts`** (per-turno) | ~$0.0005/turno | 1 chiamata DeepSeek flash su un singolo turno |
| **`search`** | **$0** | full-text search, niente LLM |
| **`volunteer_context`** | **$0** | push-based, **zero-LLM** (matching keyword/slug/confidenza) |
| **`put_page` / `capture` / `sync`** | ~$0 | embedding locale + linking **pattern-based, zero LLM** |
| **`query`** (espansione) | piccola | multi-query expansion = 1 piccola chiamata LLM |
| **`think`** | **costoso, on-demand** | multi-hop synthesis (la voce più grande, ma la decidi tu) |
| **dream cycle** (notturno) | modesto | fasi LLM su DeepSeek o skip; separato dalle sessioni (5.5) |
| **Macchina** | $0 | PGLite embedded |

### 5.3 Perché gbrain scala sulle sessioni lunghe

- **`extract_facts` per-turno** = **una** chiamata su **quel singolo turno** (input ~2-3K, output ~0.3K). È **O(turno), costante** — **NON riprocessa il transcript**.
- **`volunteer_context`** (push automatico di contesto rilevante) è **zero-LLM**.
- **Scritture**: embedding locale + archi tipati pattern-based, **zero chiamate LLM**.
- **Query**: `search` gratis; `query` piccola espansione; `think` costosa ma on-demand.

**Conseguenza:** a differenza di hindsight, il costo per-turno di gbrain **non cresce** con la lunghezza della sessione. Una sessione da 30K e una da 300K token costano **circa uguale** in cattura passiva.

### 5.4 Stima mensile gbrain (DeepSeek, single-user coding)

| Scenario | extract_facts | think (on-demand) | dream (notturno) | **Totale mese** |
|---|---|---|---|---|
| **Basso** (~2h/giorno, pochi think) | ~$0.3 | ~$0.1 | ~$0.3 | **~$0.7/mese** |
| **Medio** (~4h/giorno, qualche think) | ~$0.5 | ~$0.3 | ~$0.5 | **~$1.3/mese** |
| **Pesante** (~6h/giorno, think frequenti) | ~$0.8 | ~$1 | ~$1 | **~$2.8/mese** |

(Stime ordine di grandezza su DeepSeek diretto; il dream è la voce più incerta — vedi 5.5.)

### 5.5 Il dream cycle (nota costi)

Le fasi LLM del dream (synthesize, patterns, consolidate) usano i **tier** di gbrain. Sul tuo sistema (DeepSeek keyed, niente Anthropic):
- `patterns` è **hard-gated su `ANTHROPIC_API_KEY`** → salta.
- Le altre fasi girano su DeepSeek (provider keyed) oppure abortiscono/skippano se gbrain richiede il pricing Anthropic per il budget-tracking.
- In **ogni caso niente fatturazione Anthropic** (non c'è la chiave).
- Verifica cosa gira davvero con `gbrain dream --dry-run` e `gbrain models` (a brain idle).

### 5.6 Confronto diretto gbrain vs hindsight

| Aspetto | **gbrain** | **hindsight** |
|---|---|---|
| **Costo per-turno** | Costante (`extract_facts` O(turno)) | **Cresce col transcript** (retain `full-session` riprocessa tutto) |
| **Su sessioni lunghe** | ✅ Scala bene (costo flat) | ⚠️ Il retain diventa caro col crescere del transcript |
| **Cattura automatica** | Dipende dalle skill (non garantita per-turno come hook) | ✅ Garantita via hook (ogni 3-10 turni) |
| **Richness cattura** | Leggera (fatti atomici) | ✅ Ricca (fatti strutturati + consolidation) |
| **Query gratuita** | ✅ `search` (FTS) | ✅ `recall` (embedding+rerank locali) |
| **Sintesi costosa** | `think` (on-demand, tu decidi) | `reflect` (manuale, fino a 10 chiamate) |
| **Manutenzione autonoma** | ✅ dream cycle notturno | Solo reflect manuale |
| **Embedding** | Locale `embeddinggemma` (gratis) | Locale BGE (gratis, full image) |
| **Sessione 120K (DeepSeek)** | **~$0.03-0.05** | **~$0.4** |
| **Mese (DeepSeek)** | **~$0.7-2.8** | **~$4-6** |
| **Provider consigliato** | DeepSeek (già configurato) | DeepSeek diretto (non l'endpoint Go) |

### 5.7 In sintesi

- **Costo: gbrain è più economico**, soprattutto su sessioni lunghe (~$0.03-0.05/sessione vs ~$0.4 hindsight), perché **non riprocessa il transcript**.
- **MA** hindsight cattura in modo **più ricco e automatico** (hook garantiti, consolidation); gbrain cattura più leggero e la cattura dipende dalle skill.
- **Non sono in competizione diretta**: la divisione dei ruoli (sez. 3.4) regge — **hindsight = memoria che apprende sull'Archetipo B** (agenti autonomi), **gbrain = cervello/sintesi on-demand** (`think`, dream cycle, knowledge base; unico memory layer coerente con l'Archetipo A). Sull'Archetipo A, *non* coesistono: gbrain basta, hindsight va escluso dall'auto-capture. Il cumulo hindsight+gbrain ha senso solo se hai agenti autonomi in produzione.

**Leve di risparmio gbrain:**
- Per i lookup routine usa **`search`** (gratis); riserva **`think`** a quando ti serve sintesi/gap-analysis.
- Se `extract_facts` è troppo "chatty", riduci la frequenza del signal-detector o passa a cattura solo manuale.
- Dream: cadenza notturna per coding, settimanale per KB statica (vedi `guida-gbrain-postgres-e-dreamcycle.md` sez. 6.4).

---

## 6. TencentDB Agent Memory — analisi e integrazione (con gbrain + graphify)

> Analisi completa in `confronto-memory-tools.md` §3.10. Qui: il *come* (o il
> *non come*) si integra nel tuo stack, e l'uso combinato con gbrain/graphify.
> Verifica luglio 2026 su repo + README + `package.json` + `openclaw.plugin.json`
> + `SKILL.md`.

### 6.1 Cos'è, in una riga

Memoria per agenti a due pilastri: **(a) memoria simbolica a breve termine**
(comprime i log del task in una canvas Mermaid + offload su file, −33/−61%
token) + **(b) memoria a strati a lungo termine** (piramide L0 Conversation →
L1 Atom → L2 Scenario → L3 Persona, drill-down lossless, white-box Markdown).
TypeScript, MIT, storage locale SQLite + sqlite-vec, backing Tencent. v1.0.0
(giugno 2026), 7.46k ⭐.

### 6.2 Il punto critico — NON si integra in OpenCode/Claude Code

A differenza di hindsight (plugin CC/OpenCode con hook) e mem0 (MCP cloud che
vale per qualunque client), **TencentDB gira solo dentro OpenClaw (plugin
nativo) o Hermes (Gateway)**. Non esiste:

- ❌ plugin OpenCode o Claude Code,
- ❌ server MCP,
- ❌ hook di auto-capture per CC/OpenCode.

Il `SKILL.md` nel repo è uno skill *per ambiente OpenClaw* (in cinese,
`openclaw-memory-tencentdb-setup`), **non** uno skill Claude Code. Quindi per il
tuo stack (OpenCode + Claude Code) **non è drop-in**: l'unica via è l'escape
hatch del Gateway HTTP (6.3).

### 6.3 Escape hatch — Hermes Gateway via HTTP (non supportato, alto attrito)

Il **Hermes Gateway** (`docker/opensource/Dockerfile.hermes`) espone un'API HTTP
su **:8420** con endpoint `GET /health`, `POST /capture`, `POST /search`,
`POST /recall`. È disaccoppiato dal core Hermes (`TdaiCore + HostAdapter`), per
cui in linea di principio puoi far girare solo il Gateway e chiamarlo da
CC/OpenCode:

```bash
# build + run del solo gateway
cd docker/opensource
docker build -f Dockerfile.hermes -t hermes-memory .
docker run -d -p 8420:8420 \
  -e TDAI_LLM_API_KEY="sk-y..." \
  -e TDAI_LLM_BASE_URL="https://opencode.ai/zen/go/v1" \   # OpenAI-compat
  -e TDAI_LLM_MODEL="deepseek-v4-flash" \
  -v hermes_data:/opt/data hermes-memory
curl http://localhost:8420/health     # {"status":"ok"}
```

Poi da Claude Code/OpenCode chiameresti a mano (via `bash`/curl) `/capture` e
`/recall`. **Ma**:

- ❌ **niente auto-capture**: devi innescare tu ogni capture/recall (nessun hook
  come hindsight), o costruirti un hook CC `/Stop` → curl `/capture` a mano.
- ❌ integrazione **non documentata né supportata** (il path ufficiale è
  OpenClaw/Hermes); aggiornamenti possono rompere il contratto HTTP.
- ⚠️ Sicurezza Gateway: opt-in `TDAI_GATEWAY_API_KEY` (Bearer) + CORS; di
  default è localhost aperto.

**Verdetto 6.3:** fattibile come esperimento, ma se vuoi memoria trasparente in
CC/OpenCode hindsight lo fa nativamente con un comando. TencentDB via Gateway
HTTP è reinventare la ruota senza auto-capture.

### 6.4 Embedding — remoto di default, Ollama locale per il 100% locale

Come mem0/llm_wiki, l'embedding di default è un'**API OpenAI-compat remota**
(`embedding.*`). Per il 100% locale punta `embedding.baseUrl` su Ollama (come
già fai per gbrain/llm_wiki con `embeddinggemma`):

```jsonc
"embedding": {
  "enabled": true,
  "provider": "openai",
  "baseUrl": "http://localhost:11434/v1",
  "apiKey": "ollama",
  "model": "embeddinggemma",
  "sendDimensions": false   // embeddinggemma/BGE-M3 non supportano dimensions custom
}
```

`sendDimensions: false` è obbligatorio per i modelli senza Matryoshka (altrimenti
HTTP 400 `does not support matryoshka representation`). BM25 tokenizer default
`zh` (jieba): per italiano imposta `bm25.language: "en"` o affida il recall
all'hybrid.

### 6.5 Uso combinato con gbrain + graphify (la domanda esplicita)

I tre hanno **ruoli non sovrapponibili** — è una combinazione *per ruoli*, non
una concorrenza:

| Tool | Strato / ruolo | Cosa gestisce |
|---|---|---|
| **graphify** | Costruzione del grafo (input → KG) | Codice/doc → knowledge graph (god nodes, community detection, query/path) |
| **gbrain** | Knowledge base + sintesi (long-term) | Pagine Markdown, `think` (synthesis + gap analysis), dream cycle, schema packs |
| **TencentDB** | Memoria *live* del task + persona | Compressione contesto corrente (Mermaid offload) + profilo utente L0→L3 |

In pratica:

- **graphify** costruisce il grafo della *codebase/del materiale* (struttura
  statica, "cosa c'è nel progetto").
- **gbrain** lo cura, lo interroga, lo sintetizza e lo mantiene coerente di
  notte (`think`, dream cycle). È il *cervello* che risponde a domande e
  segnala gap/contraddizioni.
- **TencentDB** gestisce ciò che né graphify né gbrain fanno bene: il
  **contesto del task in corso** (offload Mermaid per non intasare la finestra)
  e **chi sei tu** (persona L3: preferenze, voce, obiettivi ricorrenti).

**Tre store, tre ruoli** — come lo scenario "tre strati" della sez. 3.5 del
confronto. Attenzione ai tre vincoli noti: (1) un solo auto-capture (qui
TencentDB *non* ha auto-capture in CC/OpenCode, quindi il punto è moot finché
stai su quel stack); (2) tre costi di estrazione LLM cumulativi; (3)
ridondanza — `extract_facts` (gbrain) + L1 Atom (TencentDB) catturano entrambi
fatti atomici dalla conversazione → decidi una fonte di verità per categoria.

**Il limite operativo resta il lock-in (6.2):** la combinazione "gbrain +
graphify + TencentDB" ha senso *se adotti OpenClaw o Hermes come host per
almeno una parte dei tuoi agenti*. Finché resti su OpenCode + Claude Code,
TencentDB non entra in modo naturale: la sua nicchia (compressione del
contesto + persona) resta scoperta o va coperta a mano.

### 6.6 Costo (simile agli altri: LLM di estrazione)

- TencentDB stesso: **$0** (MIT, self-host, SQLite locale).
- Embedding: **$0** se su Ollama locale; altrimenti l'endpoint remoto.
- **LLM di estrazione** (L1/L2/L3 + persona): la voce reale, come
  hindsight/mem0. Estrae ogni N turni (default 5) + persona ogni 50 memorie. Su
  DeepSeek diretto il costo è paragonabile a hindsight-basso (~$0.5–2/mese per
  uso singolo), ma **non usare l'endpoint Opencode Go** (stesso problema di
  throttle sui burst del §4.2 hindsight): usa DeepSeek diretto via `TDAI_LLM_*`.
- `recall`: **$0** (BM25 + vector + rerank locali).

### 6.7 Verdetto integrazione

- **Da osservare, non da adottare ora.** Architettura la più interessante del
  lotto (Mermaid offload + layering L0→L3, token-reduction record), ma
  **inutilizzabile nel tuo stack** senza migrare almeno qualche agente su
  OpenClaw/Hermes.
- **Se in futuro adotti OpenClaw/Hermes**: TencentDB diventa candidato primario
  per *memoria live del task + persona*, affiancando (non sostituendo) gbrain
  (sintesi) e graphify (grafo). Tre ruoli puliti.
- **Se resti su OpenCode/Claude Code**: la sua nicchia resta scoperta; hindsight
  copre già la memoria trasparente. Tieni TencentDB in watchlist per la
  *portable memory* (roadmap) che rimuoverebbe il lock-in.

---

## 7. Riepilogo esecutivo

> La colonna destra va letta per **archetipo**: coding interattivo (A) →
> CLAUDE.md + gbrain on-demand; agente autonomo (B) → hindsight.

| Focus | Raccomandazione operativa |
|---|---|
| **Coding interattivo (Archetipo A)** | **Di default nessun memory layer.** CLAUDE.md/AGENTS.md piccolo + retrieval on-demand. Per pattern/convenzioni → **gbrain on-demand** (locale, curato, no auto-iniezione). hindsight/mem0 solo in **modalità manuale** se serve. |
| **Agente autonomo (Archetipo B: OpenClaw/Hermes/chatbot)** | **hindsight** con auto-capture (qui è corretto). mem0 cloud come alternativa on-demand. |
| **mem0 in CC/OpenCode** | MCP cloud (`mcp.mem0.ai/mcp`) + API key `app.mem0.ai`. Modello **on-demand** (l'agente chiama i tool) → accettabile anche sull'Archetipo A se ti sta bene il cloud. |
| **hindsight in CC/OpenCode** | Server locale (pip o Docker). Plugin auto-capture = **solo Archetipo B**; sull'A usare MCP esplicito o `autoRecall:false`. LLM di estrazione: **DeepSeek diretto** per il daemon (sez. 4); `opencode-go` solo per test. |
| **Costo hindsight** | ~$0.5–6/mese (DeepSeek diretto); embedding+reranker locali gratis; **non** usare l'endpoint Go (throttle sui burst). Vedi sez. 4. |
| **Costo gbrain** | ~$0.7–2.8/mese su DeepSeek (gbrain è già su DeepSeek, embedding locale gratis); su sessioni lunghe scala meglio di hindsight (~$0.03-0.05/sessione). Vedi sez. 5. |
| **llm_wiki (didattica)** | MSI v0.4.23, provider Custom Opencode Go, import cartella appunti, apri in Obsidian. |
| **TencentDB Agent Memory** | ❌ **non drop-in** nel tuo stack (host OpenClaw/Hermes; niente plugin/MCP per CC/OpenCode). Escape hatch: Hermes Gateway HTTP :8420, no auto-capture. Embedding remoto di default (Ollama locale per il 100%). Archetipo B (la sua symbolic-memory/contest-compression è rilevante per il context rot, ma serve l'host OpenClaw/Hermes). Vedi sez. 6. |
| **Coesistenza gbrain** | Sì come processi separati; un solo auto-capture (e solo sull'Archetipo B), gbrain in un solo client, mem0 in cloud per evitare collisione porta 8888. |

---

## Fonti primarie

**mem0:** github.com/mem0ai/mem0 · docs.mem0.ai/platform/mem0-mcp · docs.mem0.ai/components/llms/models/deepseek · docs.mem0.ai/open-source/setup (MCP self-host archiviato 24 mar 2026).

**hindsight:** github.com/vectorize-io/hindsight · hindsight.vectorize.io (sdks/integrations/{local-mcp,claude-code,opencode}, developer/{models,configuration,installation}).

**Costi (sez. 4):** opencode.ai/docs/go · api-docs.deepseek.com/quick_start/{pricing,rate_limit} · api-docs.deepseek.com/guides/kv_cache · vectorize.io/pricing · hindsight `engine/retain/fact_extraction.py`.

**llm_wiki:** github.com/nashsu/llm_wiki (README, releases v0.4.23, tauri.conf.json) · github.com/nashsu/llm_wiki_skill (HTTP API contract, troubleshooting porte).

**gbrain:** brain locale verificato via `get_brain_identity` (PGLite v0.42.56.0).

**TencentDB Agent Memory (sez. 6):** github.com/TencentCloud/TencentDB-Agent-Memory (README, `package.json`, `openclaw.plugin.json`, `SKILL.md`, `docker/opensource/Dockerfile.hermes`) · npm `@tencentdb-agent-memory/memory-tencentdb` (v1.0.0, MIT) · API GitHub per metadati repo (7.46k ⭐, creato 2026-04-07, v1.0.0 2026-06-11).

---

## Da fare (se vuoi)

- **Per il coding interattivo**: cura il tuo **CLAUDE.md/AGENTS.md**
  (conciso!) e popola **gbrain** on-demand con le convenzioni del progetto.
  *Non* installare hindsight auto-capture sul coding agent.
- **Prova mem0 cloud MCP** in Claude Code (5 min, modello on-demand):
  `mem0 init --agent` poi `claude mcp add --transport http mem0-mcp https://mcp.mem0.ai/mcp`.
- **Prova hindsight** (10 min, pip bare-metal) **solo se fai agenti autonomi
  (Archetipo B)**: plugin OpenCode/Claude Code con auto-capture ha senso su
  OpenClaw/Hermes/chatbot, non sul coding interattivo.
- **TencentDB Agent Memory** — solo se vuoi sperimentare: l'escape hatch
  Gateway HTTP (sez. 6.3) è alto attrito e non supportato. Più realistico:
  tienilo in watchlist e riprendilo in considerazione se (a) la *portable
  memory* della roadmap viene spedita, o (b) adotti OpenClaw/Hermes come
  host per qualche agente (Archetipo B).
