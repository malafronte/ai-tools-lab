# Analisi di OmniRoute (v3.8.50)

> Analisi basata sulla documentazione ufficiale del repo
> `diegosouzapw/OmniRoute` (branch `release/v3.8.50`, MIT, 450+ contributor).
> Data analisi: agosto 2026.

## 1. Inquadramento

OmniRoute è un **gateway AI self-hosted** ("The Free AI Gateway"): un server Node.js che
espone un endpoint unico **OpenAI-compatible** a `http://localhost:20128/v1`, dietro il quale
router automatici scelgono il provider e il modello migliori per ogni richiesta, con fallback
in cascata e compressione del contesto. È pensato per **coding agent e CLI** (Claude Code,
OpenCode, Codex, Cursor, Cline, Copilot…) ma serve qualunque client OpenAI-compatible.

### Numeri dichiarati (v3.8.50, dal README ufficiale)

| Metrica | Valore |
|---|---|
| Provider | 340 |
| Modelli documentati | 1.202 |
| Provider con tier gratuito | 90+ (56 gratuiti per sempre) |
| Token gratuiti aggregati/mese | ~1,51 miliardi (pool deduplicati, cataloghi documentati) |
| Strategie di routing | 19 |
| Template auto-combo integrati | 17 nella dashboard della versione verificata; il catalogo evolve |
| Motori di compressione | 12 componibili |
| Risparmio token dichiarato | 15–95% (media ~89% su sessioni tool-heavy) |
| CLIs/agenti compatibili | 33 tool (25 CLI Code + 8 CLI Agent) |

Il progetto dichiara un ricalcolo **onesto** del budget gratuito: ogni pool condiviso è
contato una sola volta, i provider con termi di servizio dubbi sono segnalati, e i crediti
una-tantum del primo mese sono mostrati separatamente. I numeri vengono ri-auditati ogni due
settimane e possono muoversi in entrambe le direzioni.

## 2. Architettura

```text
OpenCode / Claude Code / Codex / Cursor / Cline / qualunque client OpenAI-compatible
        │
        ▼
http://localhost:20128/v1   (oppure / per Anthropic-surface, /v1beta per Gemini)
        │
OmniRoute Server (npm: omniroute)
        ├── Smart Router (19 strategie + Auto-Combo a 14 fattori)
        ├── Compression engine (RTK + Caveman, 12 motori componibili)
        ├── 3 strati di resilienza (circuit breaker / cooldown / model lockout)
        ├── Dashboard web (/dashboard, budget free tier, analytics)
        ├── MCP server integrato (109 tool), A2A, memoria opzionale, guardrails
        └── Provider pool (340 provider, chiavi cifrate AES-256-GCM)
```

- **Superfici wire**: OpenAI (`/v1`), Anthropic (root, per Claude Code), Gemini (`/v1beta`).
- **Routing**: ogni combo è una catena di modelli; se quota/costi/errori superano la soglia,
  la richiesta scivola silenziosamente al passo successivo.
- **Resilienza a 3 strati indipendenti**: circuit breaker per provider (408/5xx, con soglie
  diverse per OAuth/API-key/locale), cooldown per connessione/chiave (backoff esponenziale,
  rispetto di `Retry-After`), lockout per singolo modello (429 o 404 locali bloccano solo
  quel modello, mai l'intera connessione).
- **Privacy**: local-first. Le chiavi sono cifrate AES-256-GCM, niente telemetria verso terzi;
  memoria e guardrails sono opt-in.

## 3. Funzionalità chiave

### 3.1 Auto-combo: `auto/...`

Un ID `auto/...` è una **combo virtuale**, risolta a ogni richiesta fra i provider abilitati,
in quota e idonei. Il catalogo visualizzato non garantisce che una fonte risponda, che sia
ufficiale o che possa ricevere dati riservati. Le etichette `premium`, `pro` e perfino nomi
come `auto/claude-opus` esprimono una policy di selezione, non la garanzia di un modello o di
una subscription specifici.

I template includono `auto/best-coding`, `auto/best-reasoning`, `auto/fast`,
`auto/best-free` e varianti `pro`; l'elenco completo e il loro uso pratico sono in
[AUTO-COMBO-E-ROUTING.md](AUTO-COMBO-E-ROUTING.md). Per routing deterministico si deve
richiamare l'ID diretto `<provider>/<modello>`; per una policy controllata si crea una combo
personale `priority` (ordine/fallback) o `weighted` (ripartizione tra candidati).

### 3.2 Le 19 strategie di routing

`priority`, `fill-first`, `weighted`, `round-robin`, `p2c`, `least-used`, `random`,
`strict-random`, `cost-optimized`, `headroom`, `reset-window`, `reset-aware`,
`context-relay`, `context-optimized`, `cache-optimized`, `lkgp`, `auto`, `fusion`
(pannello di modelli + giudice che sintetizza), `pipeline` (l'output di un target è
l'input del successivo).

### 3.3 Compressione

RTK (filter dei token ridondanti nel ragionamento degli strumenti) + Caveman (compact di
istruzioni) impilati; 12 motori componibili (LLMLingua-2, due-tier Ultra, omniglyph, GCF…).
Risparmio dichiarato 15–95%, con guardia anti-inflazione di default.

### 3.4 Dashboard e telemetria

- Budget dei tier gratuiti live (`/dashboard/free-tiers`), usato/rimanente.
- Analytics: uso, quote, risparmi, latenza p95, costo onesto ($0 per i provider in abbonamento).
- Header `X-OmniRoute-Decision` su ogni risposta: strategia, provider, latenza.
- Onboarding per Claude Code e per gli altri CLI direttamente dalla dashboard.

### 3.5 Extra da gateway "moderno"

MCP server integrato (109 tool), protocollo A2A (OmniConductor), memoria persistente opt-in,
guardrails anti prompt-injection (red-team suite), credenziali-masking, MITM trasparente
(TPROXY) per CLI che ignorano le variabili proxy, endpoint media (`/v1/ocr`,
`/v1/audio/translations`, generazione immagini/video/audio), Redis locale one-click,
remote mode (VPS/Tailnet) con token scoped, plugin OpenCode e VS Code Copilot Chat.

## 4. Installazione disponibile (tutte le modalità)

| Piattaforma | Comando | Note |
|---|---|---|
| npm globale | `npm install -g omniroute` | Un comando, qualsiasi OS |
| Docker | `docker run … diegosouzapw/omniroute` | Multi-arch AMD64 + ARM64 |
| Desktop | `npm run electron:build` | Finestra nativa + tray (Windows/macOS/Linux) |
| ARM | pacchetto arm64 nativo | Raspberry Pi, Apple Silicon |
| Android | `pkg install nodejs && npx -y omniroute` | Termux, 24/7, senza root |
| PWA | "Aggiungi a schermata Home" | Fullscreen, offline |
| Plugin OpenCode | `@omniroute/opencode-provider` | Integrazione nativa |
| Da sorgente | `npm install && npm run dev` | Per contribuire |

## 5. Compatibilità CLIs

Claude Code · Codex CLI · Cline · Kilo Code · Zoo Code · Continue · Aider · ForgeCode ·
jcode · DeepSeek TUI · CodeWhale · **OpenCode** · Factory Droid · Copilot CLI · Cursor CLI ·
Smelt · Pi · Grok Build · Hermes Agent · OpenClaw · Goose · Open Interpreter · Warp AI ·
Agent Deck · Kiro · Command Code · Antigravity · Windsurf · AMP — **e ogni tool
OpenAI-compatible**.

> Nota su **Antigravity**: l'IDE non accetta base URL custom; l'unico ponte documentato
> verso OmniRoute è il MITM **AgentBridge** (host `daily-cloudcode-pa.googleapis.com`,
> `cloudcode-pa.googleapis.com`); Antigravity funziona anche come **provider** OAuth
> (usare la subscription attraverso il gateway). Per la CLI `agy` non esiste oggi
> un'integrazione documentata. Dettagli: [`INTEGRAZIONE-ANTIGRAVITY.md`](INTEGRAZIONE-ANTIGRAVITY.md).

## 6. Punti di forza

1. **Catalogo e opzioni no-auth per iniziare**: permettono prove senza chiavi, ma una risposta
   dipende da candidati realmente disponibili e da policy esterne.
2. **Fallback automatico tra candidati configurati**: utile per non interrompere una sessione,
   ma dipende dalle connessioni effettivamente abilitate, dalle quote e dalle loro policy.
3. **Un solo endpoint per ogni tool**: il config di OpenCode e Claude Code è un'indirizzo + un token.
4. **Compressione del contesto**: utile in particolare a sessioni di coding lunghe.
5. **Trasparenza**: routing decisionale esposto via header, cataloghi ricalcolati onestamente,
   cifratura locale delle chiavi, niente upload di prompt.
6. **MIT + 450+ contributor**: progetto vivo, aggiornamenti frequenti, roadmap dichiarata.

## 7. Limiti e rischi

| Limite/rischio | Dettaglio |
|---|---|
| Qualità non uniforme dei provider gratuiti | Disponibilità e latenza dei tier gratuiti cambiano spesso; `auto` mitiga, non elimina. |
| Dipendenze native | `better-sqlite3`, `keytar`, `tls-client`: su Windows richiedono `--include=optional` (l'updater lo fa da solo; un npm config con `omit=optional` li perderebbe). |
| Documentazione in rapida evoluzione | Guide di terzi obsolete (es. config OpenCode con doppio `/v1/v1` pre-v3.8). Le guide di questa cartella seguono v3.8.50. |
| Overlay "Radar" a pagamento | Catalogo opzionale firmato per provider più freschi: opt-in, GET-only, ma è un'offerta commerciale separata dal core gratuito. |
| Budget gratuito non garantito | Il numero ~1,51B token/mese è un aggregato del catalogo *documentato*: i provider possono ritirarsi in qualsiasi momento. |
| Superficie d'attacco | Un proxy che parla per 340 provider e gestisce chiavi: da esporre solo con remote-mode scoped tokens e, idealmente, dietro rete fidata. |
| Consumo risorse locali | Server Node persistente + eventuali modelli di compressione SLM: verificare l'ingombro su macchine leggere. |

## 8. Concorrenza (sintesi dal README ufficiale)

OmniRoute si confronta con **9router, OpenRouter, CLIProxyAPI e LiteLLM** su 13 capacità
(provider, strategie, compressione, MCP, A2A, memoria, guardrails, TLS stealth, i18n…).
Secondo la tabella del progetto, è l'unico con il set completo; i concorrenti hanno
combinazioni parziali. Analisi comparativa completa:
`docs/comparison/OMNIROUTE_VS_ALTERNATIVES.md` del repo.

## 9. Riferimenti ufficiali usati

| Documento | URL |
|---|---|
| README principale | `github.com/diegosouzapw/OmniRoute` |
| OpenCode integration | `docs/frameworks/OPENCODE.md` |
| Claude Code configuration | `docs/guides/CLAUDE-CODE-CONFIGURATION.md` |
| CLI integrations | `docs/guides/CLI-INTEGRATIONS.md` |
| Auto-Combo engine | `docs/routing/AUTO-COMBO.md` |
| Resilience guide | `docs/architecture/RESILIENCE_GUIDE.md` |
| Free tiers methodology | `docs/reference/FREE_TIERS.md` |
| Provider reference | `docs/reference/PROVIDER_REFERENCE.md` |
