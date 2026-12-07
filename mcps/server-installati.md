# Server MCP installati su questa macchina

Elenco dei server MCP configurati nei client supportati — **Claude Code**
(`~/.claude.json`), **opencode** (`~/.config/opencode/opencode.json`), **Codex**
(`~/.codex/config.toml`) e **DeepSeek Harness**
(`~/.dsh/profiles/desktop/cordis.patch.yml`) — con repo GitHub, cosa fanno e
perché sono utili. Tutti i comandi reali sono quelli usati nella configurazione.

Riferimenti utili: [cos'è un server MCP](introduzione-mcp.md) ·
[quanto pesano in token](CONTEXT-TOKENS.md) ·
[come gestirli con mcpctl](README.md)

---

## gbrain

- **Repo**: <https://github.com/garrytan/gbrain>
- **Tipo**: stdio (locale) — comando: `gbrain serve`
- **Cos'è**: "Garry's Opinionated OpenClaw/Hermes Agent Brain" — knowledge base
  personale per agenti AI: ingestion di pagine markdown, ricerca ibrida
  (vettoriale + keyword), grafo di relazioni tipizzate, schema packs, timeline e
  "dream cycle" (sintesi automatica dei fatti raccolti). Backend PGLite o
  Postgres.
- **Perché è utile**: memoria persistente a lungo termine per l'agente: si
  interroga con `gbrain query` (o tramite i ~100 tool MCP), si naviga il grafo
  delle relazioni e si generano report. Utile per KB didattiche e progetti lunghi
  con molte sessioni.
- **Nota**: è il server più pesante in assoluto nel contesto (~14.900 token,
  ~102 tool).

## fal-ai

- **Sito/endpoint**: <https://mcp.fal.ai/mcp> · <https://fal.ai>
- **Tipo**: http (remoto)
- **Cos'è**: server MCP ospitato di fal.ai, piattaforma serverless per modelli ML
  (immagini, video, TTS, LLM, 3D, editing). Espone tool per cercare il catalogo
  modelli (`search_models`), leggerne lo schema (`get_model_schema`), lanciare
  job (`run_model`) e recuperarne i risultati, con prezzi per chiamata.
- **Perché è utile**: generare immagini/video/audio direttamente da un agente
  senza scrivere codice API: "crea un'immagine di un gatto cyberpunk" →
  l'agente sceglie il modello, lo lancia e restituisce l'URL del risultato.
- **Nota**: richiede chiave API (nel repo c'è solo il template
  `servers/fal-ai.example.json`). Gestito con `mcpctl` come server http.

## drawio

- **Repo**: <https://github.com/jgraph/drawio-mcp>
- **Tipo**: stdio (locale) — comando: `npx -y @drawio/mcp`
- **Cos'è**: server MCP ufficiale di draw.io: apre diagrammi nell'editor draw.io,
  legge/modifica pagine di file `.drawio`, genera diagrammi da Mermaid o da XML
  (con guide XML/Mermaid integrate), cerca shape nelle librerie.
- **Perché è utile**: l'agente può creare o modificare diagrammi reali
  (flowchart, architetture, ERD, BPMN) e l'utente li vede nell'editor draw.io —
  ottimo per documentazione tecnica e lezioni.
- **Nota**: solo 7 tool, ma due incorporano guide XML/Mermaid integrali:
  secondo server più pesante (~12.900 token).

## excalimate

- **Repo**: <https://github.com/excalimate/excalimate> (sottocartella `mcp-server`)
- **Tipo**: stdio (locale) — comando: `npx -y @excalimate/mcp-server --stdio`
- **Cos'è**: server MCP per creare diagrammi Excalidraw e **animarli** con
  keyframe (reveal sequenziali, camera pan/zoom, export MP4/WebM/GIF). Si abbina
  ad app.excalimate.com per la preview live.
- **Perché è utile**: trasforma un diagramma statico in un'animazione o in un
  video narrato: "anima questo diagramma con un reveal sequenziale" →
  l'agente crea la scena, i keyframe e la timeline.
- **Nota**: ~35 tool, ~5.700 token.

## exa

- **Repo**: <https://github.com/exa-labs/exa-mcp-server>
- **Tipo**: stdio (locale) — comando: `npx -y exa-mcp-server`
- **Cos'è**: server MCP per la ricerca web di Exa (semantica + keyword): ricerca,
  lettura di pagine in markdown pulito, ricerca "simile a un sito" (find similar).
- **Perché è utile**: ricerca web di qualità per l'agente con contenuti già
  puliti; utile per research e per trovare pagine simili a una di riferimento.
- **Nota**: richiede chiave API. Leggerissimo (~440 token, 2 tool).

## context7

- **Repo**: <https://github.com/upstash/context7>
- **Tipo**: stdio (locale) — comando: `npx -y @upstash/context7-mcp`
- **Cos'è**: server MCP che fornisce **documentazione aggiornata delle librerie**
  (API, esempi, versioni) su richiesta: risolve la libreria, poi estrae i
  passaggi rilevanti dal suo indice di docs.
- **Perché è utile**: quando l'agente deve usare una libreria/framework e serve
  la doc aggiornata (API syntax, migrazioni, config) invece di fare affidamento
  solo sul training.
- **Nota**: richiede chiave API (free tier). ~1.300 token, 2 tool.

## obs

- **Repo**: <https://github.com/royshil/obs-mcp>
- **Tipo**: stdio (locale) — comando: `npx -y obs-mcp@latest`
- **Cos'è**: server MCP per **OBS Studio** via protocollo WebSocket: controlla
  scene, sorgenti, streaming/registrazione, transizioni, audio, screenshot.
- **Perché è utile**: l'agente può pilotare OBS (cambiare scena durante una
  lezione o una registrazione, avviare/fermare lo streaming, catturare
  screenshot) senza intervento manuale.
- **Nota**: ~125 tool getter/setter piccoli → terzo server più pesante
  (~9.600 token). Richiede OBS avviato con WebSocket server attivo.

## wigolo

- **Repo**: <https://github.com/KnockOutEZ/wigolo>
- **Tipo**: stdio (locale) — comando: `wigolo-mcp mcp`
- **Cos'è**: "the go-to web for your AI coding agent" — web intelligence
  **local-first**: ricerca multi-motore con rerank locale, fetch con escalation a
  browser headless, crawl, estrazione strutturata, cache persistente,
  find-similar, research e agent autonomi. **Nessuna API key, $0/query**, tutto
  in locale (`~/.wigolo/`).
- **Perché è utile**: dà all'agente una superficie web completa senza costi né
  cloud: cercare, leggere pagine (anche anti-bot/SPA), estrarre dati strutturati,
  monitorare pagine. Concorrente dichiarato di Firecrawl + Tavily + Exa.
- **Dove è configurato**: OpenCode, Claude Code, Codex e DeepSeek Harness
  (profilo `desktop`). In DSH il server si chiama `wigolo` e i tool hanno
  prefisso `mcp__wigolo__`.
- **Nota**: ~10 tool + blocco istruzioni (~9.000 token). È il server **attivo di
  default** in questa configurazione.

## open-design

- **Sito**: <https://open-design.ai> · app desktop locale
- **Tipo**: stdio (locale) — server MCP del daemon OpenDesign
- **Cos'è**: espone i progetti e gli artifact di OpenDesign a un agente: legge il
  progetto/file attivo, cerca e legge file, recupera un artifact completo con i
  suoi asset, crea/modifica file e artifact, elenca skill/plugin/agent e avvia
  run di design.
- **Perché è utile**: collega il lavoro visuale di OpenDesign al coding agent:
  “implementa questo design nel repo” senza export manuale, oppure “genera una
  schermata coerente con il design system” e poi recuperane i file.
- **Dove è configurato**: opencode, Codex e DeepSeek Harness (profilo `desktop`);
  non in Claude Code. In DSH l'entry è `mcp-open-design` e i tool hanno prefisso
  `mcp__open-design__`.

---

## Riepilogo

| Server | Tipo | Tool | Token (~4 ch/tok) | Chiave API | Repo |
|---|---|---|---|---|---|
| gbrain | stdio | 102 | ~14.900 | no | garrytan/gbrain |
| drawio | stdio | 7 | ~12.900 | no | jgraph/drawio-mcp |
| obs | stdio | 125 | ~9.600 | no (password OBS) | royshil/obs-mcp |
| wigolo | stdio | 10 | ~9.000 | no | KnockOutEZ/wigolo |
| excalimate | stdio | 35 | ~5.700 | no | excalimate/excalimate |
| fal-ai | http | 11 | ~2.100 | sì | fal.ai (hosted) |
| context7 | stdio | 2 | ~1.300 | sì (free) | upstash/context7 |
| exa | stdio | 2 | ~440 | sì | exa-labs/exa-mcp-server |
| open-design | stdio | 22 | n.d. | no | open-design.ai |

Stato corrente della macchina: **wigolo** e **open-design** sono attivi nei client
in cui sono configurati; gli altri server sono configurati ma dietro il gate,
quindi a costo zero nel contesto. Usa `mcpctl status` per la matrice aggiornata.
