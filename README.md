<div align="center">

# AI Tools Lab

Laboratorio personale di confronto, guide operative e ricette su strumenti per agenti AI: memoria e knowledge layer, knowledge graph, agent skills, conversione libri→skill e workflow di integrazione in Claude Code, OpenCode e Codex.

[![Memory tools](https://img.shields.io/badge/memory--tools-11%20confrontati-2563EB)](memory-tools/)
[![gbrain](https://img.shields.io/badge/gbrain-ricette%20%7C%20Postgres%20%7C%20dream-512BD4)](gbrain/)
[![graphify](https://img.shields.io/badge/graphify-KG%20builder-7C3AED)](graphify/graphify-guida.md)
[![notebooklm](https://img.shields.io/badge/notebooklm-API%20%7C%20skill-4285F4)](notebooklm-py/guida-notebooklm.md)
[![Framework](https://img.shields.io/badge/frameworks-skills%20%7C%20gstack-0F766E)](ai-tools/)
[![book-to-skill](https://img.shields.io/badge/book--to--skill-libri%20%E2%86%92%20skill-DC2626)](book-to-skill/guida-book-to-skill.md)
[![llm_wiki](https://img.shields.io/badge/llm__wiki-desktop%20wiki%20builder-3B82F6)](llm_wiki/README.md)
[![ai-diagrams](https://img.shields.io/badge/ai--diagrams-Excalidraw%20%7C%20draw.io%20%7C%20Excalimate-7C3AED)](ai-diagrams/confronto_excalidraw_vs_drawio.md)
[![markitdown](https://img.shields.io/badge/markitdown-docs%20%E2%86%92%20Markdown-16A34A)](markitdown/guida-markitdown.md)
[![anydoc](https://img.shields.io/badge/anydoc-docs%20%E2%86%92%20Markdown%20(Rust)-F97316)](anydoc/guida-anydoc.md)
[![paddle-ocr](https://img.shields.io/badge/paddle--ocr-OCR%20benchmark%20%7C%20MinerU-E11D48)](ocr-tools/paddle-ocr/README.md)
[![glm-ocr](https://img.shields.io/badge/glm--ocr-OCR%201%2C1B%20%7C%20Ollama-DB2777)](ocr-tools/glm-ocr/README.md)
[![wigolo](https://img.shields.io/badge/wigolo-web%20intelligence%20%7C%20test-8B5CF6)](wigolo/README.md)
[![playwright](https://img.shields.io/badge/playwright-browser%20%7C%20CLI%20%7C%20agenti-2EAD33)](playwright/README.md)
[![omniroute](https://img.shields.io/badge/omniroute-AI%20gateway%20%7C%20free-4C1D95)](omniroute/README.md)
[![openrouter](https://img.shields.io/badge/openrouter-gateway%20cloud%20%7C%20free-7C3AED)](openrouter/README.md)
[![mcp-gate](https://img.shields.io/badge/mcp--gate-gestione%20server%20MCP%20%7C%20gate-0D9488)](mcps/README.md)
[![ai-presentations](https://img.shields.io/badge/ai--presentations-unPaper%20%7C%20frontend--slides%20%7C%20OfficeCLI-DB2777)](ai-office/ai-presentations/README.md)
[![pandoc](https://img.shields.io/badge/pandoc-convertitore%20universale-4C566A)](pandoc/guida-pandoc-completa.md)
[![colab](https://img.shields.io/badge/colab-Colab%20CLI%20%7C%20Colibri%20MoE%20%7C%20agenti-34A853)](colab/README.md)
[![ai-io](https://img.shields.io/badge/ai--io-docs%20I%2FO%20agenti-0EA5E9)](ai-io/come-leggono-i-documenti-gli-agenti.md)
[![agy](https://img.shields.io/badge/agy-orchestrator%20plugins%20%7C%20Codex%20%7C%20OpenCode%20%7C%20%2Freview-059669)](agy/README.md)
[![codex](https://img.shields.io/badge/codex-orchestrator%20plugin%20%7C%20effort%20adattivo%20%7C%20apprendimento%20%7C%20feedback-1F6FEB)](codex/codex-orchestrator/README.md)
[![utilities](https://img.shields.io/badge/utilities-Herdr%20%7C%20Tailscale%20%7C%20SSH-0F172A)](utilities/README.md)
<a href="#progetti-trattati"><img src="https://img.shields.io/badge/Windows-Claude%20Code%20%7C%20OpenCode%20%7C%20Codex%20%7C%20Antigravity-111827" alt="Platform" height="16"></a>
[![License](https://img.shields.io/badge/license-MIT-16A34A)](LICENSE)

[Panoramica](#panoramica) ·
[Progetti Trattati](#progetti-trattati) ·
[Quick Start](#quick-start-didattico) ·
[Struttura](#struttura) ·
[Cronologia](#cronologia) ·
[Limiti Noti](#limiti-noti) ·
[Riferimenti](#riferimenti)

</div>

---

## Panoramica

Questo repository non è un'applicazione. È un **laboratorio documentale** per orientarsi tra gli strumenti per agenti AI — **memoria/knowledge**, **knowledge graph**, **agent skills e framework**, più quattro aree operative (**documenti → markdown**, **diagrammi e video con agenti AI**, **web retrieval per agenti** — wigolo e i servizi a pagamento concorrenti — e **presentazioni AI** — da unPaper a OfficeCLI) — con confronti allo stesso livello di dettaglio, guide operative passo-passo su Windows e **ricette** concrete (script PowerShell, schema pack, sync via Minions, export Obsidian) per mettere in produzione i tool scelti.

Il filo conduttore è quadruplice:

1. **Knowledge base didattica** — insegnamento di informatica alle superiori (import di PDF/slide/appunti, grafo di argomenti, interrogazione in linguaggio naturale).
2. **Memoria per agenti AI** — progetti complessi con molte iterazioni e sessioni diverse: persistenza del contesto, recall di decisioni passate, coesistenza tra più strumenti.
3. **Skill per agenti** — conversione di libri e documenti tecnici in skill interrogabili mentre programmi (Python Crash Course → `python-crash-course`): framework, anti-pattern, capitoli on-demand. 24×–51× meno token del dump del libro nel contesto.
4. **Preparazione dei contenuti** — conversione documenti → markdown pulito (markitdown + OCR locale) e generazione di diagrammi (Excalidraw temato, draw.io, animazioni Excalimate fino al video narrato) come materiale per le lezioni e le knowledge base.

> **Rielaborazione di luglio 2026 — la distinzione che orienta davvero.**
> I due use case **non sono simmetrici** rispetto alla context window, e la
> memoria serve in modo opposto a due archetipi di agente:
>
> - **Coding agent interattivo (Claude Code, OpenCode)** → la context
>   window va tenuta *scarica* per evitare il **context rot**
>   (documentato: Anthropic *Effective context engineering* / *Best
>   practices for Claude Code*; arXiv *Lost in the Middle*). La codebase
>   satura già il contesto; una memoria che si *auto-inietta a ogni turno*
>   è potenzialmente **dannosa**. Pattern endorsement: CLAUDE.md/AGENTS.md
>   piccolo + retrieval on-demand + memoria **on-demand e curata**
>   (gbrain). → hindsight/mem0 **non** sono la raccomandazione per il coding.
> - **Agente autonomo / long-horizon (OpenClaw, Hermes, chatbot, "AI
>   employees")** → task lunghi in autonomia, la memoria esterna è la
>   **tecnologia abilitante**. → qui **hindsight** (e mem0) sono la scelta
>   giusta. È il loro caso d'uso dichiarato.
>
> Dettaglio e fonti verificate in [`memory-tools/confronto-memory-tools.md`](memory-tools/confronto-memory-tools.md) sez. 0.

Tutto è calibrato su un setup **Windows 11** con due sottoscrizioni OpenAI-compatible (Opencode Go con DeepSeek, Zai con GLM) e privilegia strumenti **100% locali** e **client-side**.

## Perché Esiste

Nel panorama 2026 degli strumenti per agenti AI è facile perdersi: benchmark **non confrontabili** tra loro (LongMemEval vs BEAM vs token-reduction), integrazioni dichiarate "native" che in realtà sono solo cloud, plugin che si scoprono archiviati, licenze non-OSI spacciate per open source. Il repo è nato come confronto di memory tool, ma si è esteso a knowledge graph, agent skills, conversione di libri in skill, documenti → markdown e diagrammi/video generati con l'AI.

Questo laboratorio esiste per:

- confrontare gli strumenti **allo stesso livello di dettaglio**, con trasparenza metodologica sulle fonti dei benchmark;
- correggere affermazioni diffuse usando le **fonti primarie** (repo, docs, codice, tabelle ufficiali);
- fornire **ricette operative** concrete per Windows, non solo raccomandazioni astratte;
- tenere separati gli use case (KB didattica, coding agent, libri come skill, preparazione dei contenuti) **e i due archetipi di agente** (coding interattivo vs autonomo), con i relativi vincitori — la memoria serve in modo opposto ai due archetipi (context rot vs memoria abilitante);
- giudicare ogni tool sul **fit con il profilo reale** (singolo PC Windows, privacy, provider Opencode Go/Zai), non sul punteggio grezzo.

Le raccomandazioni non sono dogma: sono argomentate e dichiarano sempre **per quale profilo** valgono.

## Progetti Trattati

### memory-tools — memoria e knowledge per agenti AI

Confronto omogeneo di **11 tool di memoria e knowledge** per agenti AI, ordinati per star. Il verdetto di fondo: **gbrain** per il coding interattivo (memoria on-demand e curata), **hindsight** per gli agenti autonomi/long-horizon, **llm_wiki** per la KB didattica.

| Tool | Tipo | Note chiave |
| --- | --- | --- |
| **mem0** | Memory layer | LongMemEval 94.8; MCP solo cloud; DeepSeek nativo |
| **Graphiti** | Temporal KG | Bi-temporal tracking unico; richiede Neo4j |
| **supermemory** | Memory + profiles | Self-hosted castrato (no MCP, no connettori) |
| **Cognee** | KG memory | Tutto su Postgres+pgvector; paper + BEAM |
| **gbrain** | Brain + synthesis | `think` + dream cycle; memoria on-demand/curata per il coding interattivo; PGLite single-writer |
| **Letta** (MemGPT) | Stateful agents | zAI raccomandato; overkill per i due use case |
| **hindsight** | Biomimetic memory | Caso d'uso ideale = agenti autonomi/conversazionali (non coding interattivo); provider opencode-go/zai nativi |
| **llm_wiki** | Desktop wiki builder | Migliore per KB didattica; GPL v3 |
| **claude-obsidian** | Obsidian + skills | 15 skill CC; methodology modes |
| **TencentDB Agent Memory** | Layered + symbolic | Mermaid offload; host lock-in OpenClaw/Hermes |
| **OB1** | Infrastructure layer | FSL-1.1 (non vera OSS); Supabase |

| Documento | Scopo |
| --- | --- |
| [`memory-tools/confronto-memory-tools.md`](memory-tools/confronto-memory-tools.md) | Confronto omogeneo di 11 tool (tabelle, dettagli, verdetti) |
| [`memory-tools/guida-integrazione-memory-tools.md`](memory-tools/guida-integrazione-memory-tools.md) | Guida operativa: mem0/hindsight in CC/OpenCode, llm_wiki su Windows, coesistenza con gbrain, costi, TencentDB |

### gbrain — brain + synthesis per il coding interattivo

Lo strumento scelto per la memoria del coding agent: `think` + dream cycle, backend PGLite o Postgres, con **memoria on-demand e curata** che non satura la context window.

| Documento | Scopo |
| --- | --- |
| [`gbrain/guida-gbrain.md`](gbrain/guida-gbrain.md) | Guida principale a gbrain |
| [`gbrain/guida-gbrain-postgres-e-dreamcycle.md`](gbrain/guida-gbrain-postgres-e-dreamcycle.md) | Backend Postgres Docker + dream cycle (multi-writer, no lock) |
| [`gbrain/g-brain-recipes/`](gbrain/g-brain-recipes/) | Ricette pronte: backup-restore, llm-wiki-index, minions sync, obsidian-vault-export, schema-pack-didattica |
| [`gbrain/gbrain-scripts/`](gbrain/gbrain-scripts/) | Script PowerShell + docker-compose per il dream cycle |

### graphify — knowledge graph builder

Knowledge graph per codebase: analisi statica → grafo navigabile con god nodes, community detection e query/path/explain. Con nota multi-agente su `.ignore`.

| Documento | Scopo |
| --- | --- |
| [`graphify/graphify-guida.md`](graphify/graphify-guida.md) | Guida a graphify (knowledge graph builder) |

### notebooklm-py — API Python + skill per Google NotebookLM

[notebooklm-py](https://github.com/teng-lin/notebooklm-py) (teng-lin, MIT) è una **API Python non ufficiale + CLI + skill agente** per NotebookLM (Gemini Notebook): accesso programmatico completo al servizio — notebook, sorgenti (URL, YouTube, file, Drive, testo), chat con citazioni, ricerca web/Drive e generazione di artefatti (podcast, video, slide deck, infografiche, quiz, flashcards, report, mind map) — incluse capacità che la web UI non espone (export di quiz/flashcard in JSON/Markdown/HTML, mind map come JSON gerarchico, slide deck modificabili in PPTX, download batch, salvataggio dei dialoghi come note, condivisione programmatica).

**Stato attuale (agosto 2026):** CLI installata globalmente (`uv tool`), skill installata per Claude Code, Agent Skills e OpenCode; **login completato con account Google** e flusso di elenco verificato dal vivo (19 notebook). La guida documenta in dettaglio i **workflow tipici e i casi d'uso** (§6): analisi di documenti con fonti miste, audio overview, slide deck, video, mappa mentale, report, flashcard, quiz, infografica, tabelle dati e chat verso un notebook specifico, con parametri verificati sui flag reali della CLI 0.8.0.

**Nota sui limiti (memoria per agenti):** NotebookLM è un deposito tematico interrogabile con citazioni (zero token nel contesto, persistenza sul cloud), **non un "second brain"** per l'agente: il recupero passa da un modello generativo (non deterministico), la chat ha uno stato, esistono rate limit e i dati vivono nel cloud. Per la memoria vera dell'agente questo repo raccomanda **gbrain** (coding interattivo, memoria on-demand) e **llm_wiki** (KB didattica) — vedi le sezioni rispettive e la §6.16 della guida.

| Documento | Scopo |
| --- | --- |
| [`notebooklm-py/guida-notebooklm.md`](notebooklm-py/guida-notebooklm.md) | Guida: installazione globale, autenticazione, uso con agenti, **workflow tipici e casi d'uso**, limiti |
| [`notebooklm-py/scripts/`](notebooklm-py/scripts/) | Script di sperimentazione (ricerca deep → sintesi con citazioni) |

### gstack & agent skills — framework e skill per agenti

Suite di skill client-side (browse, scrape, QA, design review, ship, retro) a confronto con i framework alternativi (agent-skills, GSD).

| Tool / Skill | Tipo | Note chiave |
| --- | --- | --- |
| **gstack** | Agent skill suite | Browse, scrape, QA, design review, ship, retro; client-side |

| Documento | Scopo |
| --- | --- |
| [`ai-tools/confronto-gstack-agent-skills-gsd.md`](ai-tools/confronto-gstack-agent-skills-gsd.md) | Confronto gstack / agent-skills / GSD |
| [`gstack/guida-gstack.md`](gstack/guida-gstack.md) | Guida a gstack (browse/scrape client-side) |

### ai-tools — confronti trasversali (framework/skill e conversione documenti)

Due analisi comparative che attraversano le aree del repo, con raccomandazioni per profili reali:

- **Framework e skill per agenti** (`confronto-gstack-agent-skills-gsd.md`): confronto di **gstack** (installato), **agent-skills** (Addy Osmani), **GSD Core** (open-gsd), **Superpowers** (obra) e **Matt Pocock's skills**, più le **AI coding rules di Karpathy** come livello di principi da aggiungere al CLAUDE.md a prescindere dal framework; valutati su 7 criteri (didattica delle best-practice, efficacia operativa, verificabilità del risultato, enforcement, semplicità d'adozione, allineamento metodologico, costo in token) per il caso d'uso dei progetti capstone scolastici. Verdetto: tutti e cinque possono coesistere globalmente, a condizione di non attivare due "router di metodologia" contemporaneamente.
- **Strumenti di conversione documenti** (`confronto-strumenti-conversione-documenti.md`): benchmark trasversale di **MinerU, markitdown, PaddleOCR e GLM-OCR** sugli stessi 4 documenti di prova (scansione, PDF digitale, DOCX con immagini, manoscritto italiano) su quattro dimensioni — qualità del risultato, velocità, richieste hardware, complessità del setup — con raccomandazioni per tre utenti tipo (ricercatore AI/ML, sviluppatore software, insegnante). È il punto di partenza consigliato per orientarsi tra le guide di `markitdown/` e `ocr-tools/`.

| Documento | Scopo |
| --- | --- |
| [`ai-tools/confronto-gstack-agent-skills-gsd.md`](ai-tools/confronto-gstack-agent-skills-gsd.md) | Confronto gstack / agent-skills / GSD Core / Superpowers / Matt Pocock + regole di Karpathy, con 7 criteri e verdetto di co-installazione |
| [`ai-tools/confronto-strumenti-conversione-documenti.md`](ai-tools/confronto-strumenti-conversione-documenti.md) | Benchmark trasversale MinerU / markitdown / PaddleOCR / GLM-OCR sui 4 documenti di prova, con raccomandazioni per 3 utenti tipo |

### book-to-skill — libri come skill interrogabili

Conversione di PDF/EPUB/DOCX in skill strutturate per agenti (standard Agent Skills): 24×–51× meno token del dump del libro nel contesto.

| Tool / Skill | Tipo | Note chiave |
| --- | --- | --- |
| **book-to-skill** | Libri → agent skill | Conversione di PDF/EPUB/DOCX in skill interrogabili; 24×–51× meno token del dump; standard Agent Skills |
| **python-crash-course** | Skill generata | Python Crash Course 3rd Ed. convertito in 20 capitoli on-demand (solo su disco, non pubblicata) |

| Documento | Scopo |
| --- | --- |
| [`book-to-skill/guida-book-to-skill.md`](book-to-skill/guida-book-to-skill.md) | Guida principale: installazione, conversione (caso Python Crash Course), setup venv+docling |
| [`book-to-skill/esempi-utilizzo-python-crash-course.md`](book-to-skill/esempi-utilizzo-python-crash-course.md) | 12 esempi (didattici + professionali) di utilizzo della skill generata |
| [`book-to-skill/liste-python-metafora-studenti.md`](book-to-skill/liste-python-metafora-studenti.md) | Metafore per spiegare le liste Python a studenti (Ch 3) |
| [`book-to-skill/classi-python-metafora-studenti.md`](book-to-skill/classi-python-metafora-studenti.md) | 6 livelli di analogie per spiegare classi e OOP a studenti (Ch 9) |

> ⚖️ **Copyright e fair use.** Il PDF originale **non** è nel repository.
> La skill generata `python-crash-course` (capitoli, glossary, patterns,
> cheatsheet) è esclusa da git (`.gitignore`) perché è un'opera derivata
> dal libro di Eric Matthes. I file in `book-to-skill/` sono materiale
> didattico **originale** (metafore, analogie, esempi d'uso scritti con
> parole mie). Come recita il README di book-to-skill: *«Treat it like
> handwritten study notes: yours, for personal use.»* La skill vive solo
> sul mio disco, interrogabile in locale dagli agenti, mai pubblicata.

### llm_wiki — desktop wiki builder per la KB didattica

App desktop (nash_su) che realizza il **pattern LLM Wiki di Karpathy**: un LLM costruisce e mantiene progressivamente un wiki persistente dai tuoi documenti — ingest a due passaggi (analisi + generazione), query con citazioni, lint periodico. Migliore per la KB didattica (GPL v3). Documentato con guida completa in italiano, i dettagli tecnici di pipeline e modalità di ricerca/chat, e l'estensione Chrome (Web Clipper) che cattura pagine web in markdown pulito.

| Documento | Scopo |
| --- | --- |
| [`llm_wiki/README.md`](llm_wiki/README.md) | Guida completa: pattern di Karpathy, installazione, ingest, ricerca, embedding, Obsidian, API locale/MCP/skill |
| [`llm_wiki/docs/pipeline-ingest-e-ricerca.md`](llm_wiki/docs/pipeline-ingest-e-ricerca.md) | Dettagli tecnici del pipeline di ingest e del sistema di ricerca in 5 modalità |
| [`llm_wiki/docs/modalita-ricerca-chat.md`](llm_wiki/docs/modalita-ricerca-chat.md) | Analisi del backend Rust: modalità di retrieval (standard/smart/faithful) e livelli di qualità |
| [`llm_wiki/extension/web_clipper/`](llm_wiki/extension/web_clipper/) | Estensione Chrome: Readability.js + Turndown.js → markdown → auto-ingest |

### ai-diagrams — diagrammi con agenti AI

Tre stack per generare diagrammi con l'AI, con guide, skill installate e risultati reali (file + render):

- **Excalidraw** (`excalidraw/`) — skill temata (`themed_excalidraw_diagram_skill`, fork di coleam00) con **4 temi verificati WCAG 2.1**, loop di auto-validazione render → view → fix, re-theming programmatico e fusione di librerie community; guide dei due MCP server (ufficiale `excalidraw-mcp`, community `yctimlin/mcp_excalidraw`) e guida export/import verso Office e Obsidian.
- **draw.io** (`drawio/`) — guida a `drawio-skill` (Agents365-ai: 11 preset, 10k+ shape, import da codice/IaC/SQL, export **nativo PowerPoint**) e al MCP ufficiale `@drawio/mcp` (funziona in OpenCode), con 4 esempi reali (ciclo dell'acqua, piramide trofica, architettura 3-tier, pipeline CI/CD) e le note tecniche sugli export.
- **Excalimate** (`excalimate/`) — pipeline **diagramma → animazione → video narrato**: skill `excalimate-animate-excalidraw` (animazioni mute con camera) e `excalimate-narrated-video` (TTS locale VoiceBox + mux FFmpeg), progetti d'esempio e test. I media generati (wav/mp4) sono esclusi da git.

Completa il quadro il [confronto Excalidraw vs draw.io](ai-diagrams/confronto_excalidraw_vs_drawio.md): complementari, con il vincitore netto draw.io per l'export PowerPoint.

| Documento | Scopo |
| --- | --- |
| [`ai-diagrams/confronto_excalidraw_vs_drawio.md`](ai-diagrams/confronto_excalidraw_vs_drawio.md) | Quando usare Excalidraw o draw.io (con focus export PowerPoint) |
| [`ai-diagrams/excalidraw/README.md`](ai-diagrams/excalidraw/README.md) | Skill themata, guide MCP, import/export, test (4 temi, ciclo dell'acqua, librerie) |
| [`ai-diagrams/drawio/README.md`](ai-diagrams/drawio/README.md) | Skill drawio-skill + MCP ufficiale, prerequisiti Windows, esempi |
| [`ai-diagrams/excalimate/README.md`](ai-diagrams/excalimate/README.md) | Pipeline animazione + video narrato, skill, workflow passo-passo |

> 🔭 **Punto di partenza — analisi comparativa dei 4 strumenti di conversione.**
> Prima di scendere nelle guide per singolo strumento, la sintesi trasversale è in
> [`ai-tools/confronto-strumenti-conversione-documenti.md`](ai-tools/confronto-strumenti-conversione-documenti.md):
> confronto di **MinerU, markitdown, PaddleOCR e GLM-OCR** sugli stessi 4 documenti
> di prova (scansione, PDF digitale, DOCX con immagini, manoscritto italiano) su
> quattro dimensioni — qualità del risultato, velocità, richieste hardware e
> complessità del setup — con raccomandazioni per tre utenti tipo (ricercatore
> AI/ML, sviluppatore software, utente medio). È il punto di partenza consigliato
> per orientarsi tra le guide OCR / conversione che seguono.

### markitdown — documenti → Markdown per LLM

Tool Microsoft (CLI + libreria Python, pipx) che converte PDF, DOCX, PPTX, XLSX, EPUB, HTML, immagini e audio in **markdown pulito** per LLM e pipeline di indicizzazione. Documentato con installazione su Windows (pipx + plugin `markitdown-ocr` + **LLM vision locale via Ollama**), wrapper OCR per batch, comandi testati su 4 documenti reali (incluso un manoscritto in italiano) e il **benchmark confronto vs MinerU**.

| Documento | Scopo |
| --- | --- |
| [`markitdown/guida-markitdown.md`](markitdown/guida-markitdown.md) | Guida completa: installazione pipx, plugin OCR con Ollama, casi d'uso, risultati e metriche |
| [`markitdown/confronto-minerU/CONFRONTO-MINERU-vs-MARKITDOWN.md`](markitdown/confronto-minerU/CONFRONTO-MINERU-vs-MARKITDOWN.md) | Benchmark markitdown vs MinerU sui PDF didattici |
| [`markitdown/scripts/markitdown-ocr.py`](markitdown/scripts/markitdown-ocr.py) | Wrapper OCR: batch di file con report dei risultati |

### anydoc — documenti → Markdown in Rust (fail-fast + OCR cloud opt-in)

Convertitore **Firecrawl** in Rust nativo (binario npm, zero dipendenze) che trasforma Word, PowerPoint, Excel, OpenDocument, RTF, EPUB, CSV e PDF (testuali) in **GitHub-Flavored Markdown**: mediana dichiarata sotto i 5 ms/documento, formato rilevato **dal contenuto** (le estensioni sbagliate non contano) e **fail-fast onesto** sulle scansioni (`NeedsOcr` → exit 3) invece di file vuoti o spazzatura. L'OCR è solo opt-in via cloud (`--ocr hosted` → Firecrawl Parse, richiede API key su IP flaggati — finding verificato). Testato sugli stessi 4 documenti del corpus markitdown/MinerU: **~10× più veloce** delle conversioni base markitdown (1,6 s vs 16,7 s), zero artefatti `(cid:…)`, gerarchia dei titoli preservata, immagini come testo alt (byte solo via API). Installato anche come **skill agent** per Claude Code, OpenCode e Codex. Verdetto del lab: complementare a markitdown — anydoc per le conversioni base, markitdown-ocr per l'OCR locale privacy-first.

| Documento | Scopo |
| --- | --- |
| [`anydoc/guida-anydoc.md`](anydoc/guida-anydoc.md) | Guida completa: CLI + opzioni, skill agent, architettura, comandi testati, confronto con markitdown |
| [`anydoc/output/batch-2026-09-01/REPORT-elaborazione.md`](anydoc/output/batch-2026-09-01/REPORT-elaborazione.md) | Report batch: tempi, test funzionali (stdin, detection, errori), finding OCR hosted, confronto metrico |

### ai-io — il ponte tra LLM e mondo esterno (5 documenti orizzontali)

Cinque documenti **orizzontali** (cornice teorica) che coprono i due lati del ponte tra LLM e filesystem/mondo esterno — testo, documenti, immagini, web e generazione multimediale — con tabelle riassuntive per formato e per strumento, alberi di decisione per l'agente, limiti noti e trasparenza metodologica, glossario, riferimenti e cross-reference alle guide operative nelle altre cartelle:

- **Input documentale** (`come-leggono...`): perché un LLM non "legge" nativamente un PDF o un `.docx`, cosa fanno davvero i tool nativi (il `Read` di Claude Code / OpenCode: testo + immagini + PDF), e le strategie per i formati binari in lettura — **parser strutturali**, **OCR engine** (Tesseract, PaddleOCR, GLM‑OCR), **VLM / LLM vision**, **pipeline ibride** (markitdown, MinerU, docling, unstructured).
- **Output documentale** (`come-scrivono...`, il duale): come un LLM che produce solo token di testo genera `.docx`, `.xlsx`, `.pptx`, `.pdf` o `.epub`; cosa può scrivere direttamente il `Write`, e le **cinque strategie di output** (scrittura diretta, librerie native, conversione da Markdown via pandoc, template + fill, Office engine LibreOffice).
- **Input visivo** (`come-vedono...`): come un VLM "vede" un PNG, cosa fa davvero il `Read` con un'immagine, i limiti fisici della visione multimodale (token budget, patch) e le **strategie per portare il contenuto visivo nel contesto** — immagine diretta, screenshot, rendering di pagina (PDF/HTML/drawio → immagine), estrazione frame da video, tiling/crop/mosaico, OCR di fallback — con pre-processing (risoluzione, DPI, peso) e confronto VLM vs OCR engine.
- **Web retrieval** (`come-recuperano...`): perché `WebFetch` e `curl` sono tool di *HTTP fetch* e non di *information retrieval*; i cinque limiti del "fai da te" lato client; la tassonomia fetch/crawl/search/retrieval; i servizi specializzati **Firecrawl, Exa, Tavily, Context7** (e altri: Brave, SerpApi, SearXNG, Jina, Bing); confronto tecnico webfetch vs curl vs servizi; integrazione **MCP**; caching e costi. È la cornice teorica dei benchmark di `wigolo/`.
- **Output multimediale** (`come-generano...`): come un agente genera immagini e video da un prompt testuale; il confronto **transformer autoregressivi vs diffusion** (Stable Diffusion, Flux, DALL‑E, Sora, Veo); l'architettura text-to-image (CLIP/T5, VAE, U-Net vs DiT, scheduler); le tecniche di controllo (img2img, inpainting, ControlNet, IP‑Adapter); i tool cloud e locali (**Ollama + ComfyUI/Diffusers**) e come un agente invoca un modello generativo, con albero di decisione.

| Documento | Scopo |
| --- | --- |
| [`ai-io/come-leggono-i-documenti-gli-agenti.md`](ai-io/come-leggono-i-documenti-gli-agenti.md) | Cornice teorica dell'**input documentale**: come un agente AI legge PDF, Office e formati non testuali; tassonomia delle strategie e albero di decisione |
| [`ai-io/come-scrivono-i-documenti-gli-agenti.md`](ai-io/come-scrivono-i-documenti-gli-agenti.md) | Cornice teorica dell'**output documentale** (duale): come un agente AI genera Markdown, Office, PDF ed e-book; cinque strategie e albero di decisione |
| [`ai-io/come-vedono-le-immagini-gli-agenti.md`](ai-io/come-vedono-le-immagini-gli-agenti.md) | Cornice teorica dell'**input visivo**: come un VLM "vede" le immagini, limiti della visione multimodale, strategie di pre-processing e albero di decisione |
| [`ai-io/come-recuperano-informazioni-web-gli-agenti.md`](ai-io/come-recuperano-informazioni-web-gli-agenti.md) | Cornice teorica del **web retrieval**: fetch vs information retrieval, limiti del "fai da te", servizi specializzati, MCP, costi; cornice dei benchmark di wigolo |
| [`ai-io/come-generano-immagini-e-video-gli-agenti.md`](ai-io/come-generano-immagini-e-video-gli-agenti.md) | Cornice teorica dell'**output multimediale**: autoregressivo vs diffusion, architettura text-to-image/video, tool cloud e locali, albero di decisione |

### ocr-tools/paddle-ocr — benchmark OCR locale (PaddleOCR vs MinerU)

Laboratorio su [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) (v3.7, GPU: venv uv + PaddlePaddle 3.3.1 CUDA 12.6): OCR standard PP-OCRv6 (~1 s/pagina), pipeline PP-StructureV3 (layout, tabelle, formule, **grafici→tabelle**), `doc2md` per Office con **OCR integrato delle immagini** e post-processing del manoscritto con `qwen3.6:35b` via Ollama (**con visione**). Benchmark sugli stessi 4 documenti di markitdown/MinerU: report di elaborazione e confronto formale **vs MinerU**.

| Documento | Scopo |
| --- | --- |
| [`ocr-tools/paddle-ocr/README.md`](ocr-tools/paddle-ocr/README.md) | Setup (venv uv + GPU), installazione, comandi di replica del benchmark |
| [`ocr-tools/paddle-ocr/output/batch-2026-08-04/REPORT-elaborazione.md`](ocr-tools/paddle-ocr/output/batch-2026-08-04/REPORT-elaborazione.md) | Report di elaborazione batch: tempi, qualità per documento, metodi |
| [`ocr-tools/paddle-ocr/confronto-minerU/CONFRONTO-MINERU-vs-PADDLEOCR.md`](ocr-tools/paddle-ocr/confronto-minerU/CONFRONTO-MINERU-vs-PADDLEOCR.md) | Benchmark PaddleOCR vs MinerU sui 4 documenti condivisi |

### ocr-tools/glm-ocr — benchmark OCR locale (GLM-OCR vs MinerU)

Laboratorio su [GLM-OCR](https://github.com/zai-org/GLM-OCR) (zai-org, modello OCR multimodale da 1,1B parametri, 94,62 su OmniDocBench V1.5) servito da **Ollama** sugli stessi 4 documenti di markitdown/MinerU/PaddleOCR. Setup minimale (`ollama pull glm-ocr:latest`, 2,2 GB), qualità di testo eccellente sullo stampato (zero refusi sui nomi propri, zero allucinazioni sulle figure), con analisi del **loop di ripetizione** deterministico su immagini senza testo sufficiente e post-processing del manoscritto con `qwen3.6:35b` via Ollama (**con visione**).

| Documento | Scopo |
| --- | --- |
| [`ocr-tools/glm-ocr/README.md`](ocr-tools/glm-ocr/README.md) | Setup (Ollama + venv uv), installazione, comandi di replica del benchmark |
| [`ocr-tools/glm-ocr/output/batch-2026-08-04/REPORT-elaborazione.md`](ocr-tools/glm-ocr/output/batch-2026-08-04/REPORT-elaborazione.md) | Report di elaborazione batch: tempi, qualità per documento, analisi loop immagini |
| [`ocr-tools/glm-ocr/confronto-minerU/CONFRONTO-MINERU-vs-GLMOCR.md`](ocr-tools/glm-ocr/confronto-minerU/CONFRONTO-MINERU-vs-GLMOCR.md) | Benchmark GLM-OCR vs MinerU sui 4 documenti condivisi |

### wigolo — web intelligence local-first per agenti (test, benchmark e guida MCP)

[wigolo](https://github.com/KnockOutEZ/wigolo) (AGPL-3.0, public beta) è un **MCP server + REST + SDK** (TypeScript/Python) local-first con **10 tool** — `search` (18 motori + rank fusion + reranker locale), `fetch` (escalation automatica a browser headless), `crawl`, `extract` (schema JSON + JSON-LD), `cache` ibrida, `find_similar`, `research`/`agent` con sintesi citata, `diff`/`watch` — a **$0 per query, senza API key** per le funzioni core (~1,5 GB di modelli e browser locali). La cartella contiene il **test indipendente** su questo setup (Windows 11, Node 24.16): installazione, funzionamento dei 10 tool, trasparenza dell'output, e il **benchmark testa a testa su 5 query** contro curl+parsing, WebFetch-equivalente (markitdown), Jina Reader, **Firecrawl, Tavily ed Exa**, più un benchmark dedicato per la documentazione di librerie vs **Context7**.

**Verdetto in sintesi**: wigolo **mantiene le promesse** — a costo zero pareggia con i servizi a pagamento sul retrieval web generico (5/5 query usabili, come Firecrawl/Tavily/Exa), con trasparenza superiore (`evidence_score` decomponibile, `source_span` byte-pinned, fallimenti etichettati) e cache persistente. Le eccezioni misurate: **Exa** è migliore sulla freschezza delle notizie (unico a trovare la release corrente), **Context7** è su un altro livello per la documentazione di librerie (~4× più veloce, fonti ufficiali), l'install via `npx` è da sistemare su Windows. La cartella include anche la **guida all'uso in Claude Code e OpenCode** (configurazione MCP, casi d'uso e istruzioni pronte per AGENTS.md/CLAUDE.md).

| Documento | Scopo |
| --- | --- |
| [`wigolo/README.md`](wigolo/README.md) | Introduzione, verdetto onesto, guida MCP per Claude Code/OpenCode e istruzioni per AGENTS.md/CLAUDE.md |
| [`wigolo/installazione.md`](wigolo/installazione.md) | Log di installazione commentati (`init` → `warmup` → `doctor`), workaround Windows, ingombro disco |
| [`wigolo/output/batch-2026-08-05/REPORT-elaborazione.md`](wigolo/output/batch-2026-08-05/REPORT-elaborazione.md) | Report completo delle claim C1–C7 con evidenze |
| [`wigolo/confronto/CONFRONTO-wigolo-vs-webfetch-vs-jina.md`](wigolo/confronto/CONFRONTO-wigolo-vs-webfetch-vs-jina.md) | Benchmark A/B su 5 query: wigolo vs curl, WebFetch, Jina, Firecrawl, Tavily, Exa |
| [`wigolo/output/batch-2026-08-05/context7-docs-benchmark/REPORT-context7.md`](wigolo/output/batch-2026-08-05/context7-docs-benchmark/REPORT-context7.md) | Benchmark dedicato "coding docs": wigolo vs Context7 su 5 domande di librerie |

### playwright — automazione browser, CLI e agenti AI

[Playwright](https://playwright.dev/) (Microsoft) controlla un browser reale per
verificare interfacce, compilare form e produrre screenshot. La cartella distingue
la **CLI globale `playwright-cli` con skill per OpenCode/Codex**, il **runtime
Python condiviso in un venv isolato** e le suite di test locali ai progetti.
Include installazione Windows, comandi, discovery verificabile dagli agenti,
una pagina locale di prova e script per diagnosticare il setup e catturare PNG.
Il setup documentato usa Python **3.15.0**, Playwright Python **1.64.0** e CLI
**0.1.22**. Non è un motore di ricerca e non sostituisce il retrieval di Wigolo.

| Documento | Scopo |
| --- | --- |
| [`playwright/README.md`](playwright/README.md) | Cos'è Playwright, punti di forza, scelta tra CLI, libreria, test runner e MCP |
| [`playwright/guida-playwright.md`](playwright/guida-playwright.md) | Installazione Windows, CLI, Python isolato, tutorial e risoluzione problemi |
| [`playwright/agenti-ai.md`](playwright/agenti-ai.md) | Skill globali per OpenCode/Codex, discovery, prompt e sicurezza |
| [`playwright/scripts/`](playwright/scripts/) | Verificatore JSON, launcher Python e script di screenshot |

### omniroute — AI gateway gratuito per agenti (analisi, installazione e integrazione)

[OmniRoute](https://github.com/diegosouzapw/OmniRoute) (MIT) è un **AI gateway self-hosted**: un server locale che espone **un solo endpoint OpenAI-compatible** (`http://localhost:20128/v1`) dietro cui girano **340 provider e 1.200+ modelli documentati** (90+ con tier gratuito, 56 gratuiti per sempre), con **zero-config** (la combo `auto` risponde subito senza chiavi, grazie ai provider gratuiti pre-collegati), **fallback automatico** su quota esaurita, **19 strategie di routing** e compressione del contesto (RTK + Caveman, 15–95% di token risparmiati). La cartella contiene l'**analisi** del progetto (architettura, funzionalità, limiti e rischi), la **guida all'installazione su Windows** (incluso **spegnimento/riavvio del server**), e le **guide di integrazione per il setup di questo repo** — OpenCode (provider `omniroute` in `opencode.json`, comando `setup-opencode`), Claude Code (`omniroute launch`, profili `CLAUDE_CONFIG_DIR`, variabili `ANTHROPIC_*`), Codex CLI (`config.toml`, profili, `launch-codex`) e **Antigravity** (IDE via AgentBridge MITM, provider OAuth, stato della CLI `agy`) — più una **checklist di test** per la validazione.

| Documento | Scopo |
| --- | --- |
| [`omniroute/README.md`](omniroute/README.md) | Cos'è OmniRoute, quick start e verdetto onesto |
| [`omniroute/ANALISI.md`](omniroute/ANALISI.md) | Analisi dettagliata: architettura, 19 strategie, compressione, limiti e rischi |
| [`omniroute/GUIDA-INSTALLAZIONE.md`](omniroute/GUIDA-INSTALLAZIONE.md) | Installazione su Windows, avvio, verifica zero-config, aggiornamento, **stop/restart del server** |
| [`omniroute/INTEGRAZIONE-OPENCODE.md`](omniroute/INTEGRAZIONE-OPENCODE.md) | OpenCode: `setup-opencode`, config manuale per questo repo, modelli consigliati |
| [`omniroute/INTEGRAZIONE-CLAUDE-CODE.md`](omniroute/INTEGRAZIONE-CLAUDE-CODE.md) | Claude Code: `launch`, profili per modello, variabili d'ambiente, troubleshooting |
| [`omniroute/INTEGRAZIONE-CODEX.md`](omniroute/INTEGRAZIONE-CODEX.md) | Codex CLI: `config.toml`, profili, `launch-codex`, sessioni lunghe |
| [`omniroute/INTEGRAZIONE-ANTIGRAVITY.md`](omniroute/INTEGRAZIONE-ANTIGRAVITY.md) | Antigravity IDE (AgentBridge MITM), provider OAuth, stato della CLI `agy` |
| [`omniroute/RISCHI-TOS-PROVIDER.md`](omniroute/RISCHI-TOS-PROVIDER.md) | Rischi ToS/ban per provider a subscription e API: Antigravity, ChatGPT Plus/Pro, GLM Coding Plan, Kimi Coding Plan, Z.AI, DeepSeek, OpenRouter, OpenCode Go |
| [`omniroute/CHECKLIST-TEST.md`](omniroute/CHECKLIST-TEST.md) | Piano di test passo-passo per installazione e integrazioni |

### codex-router — modelli esterni e cache in Codex

[Setup per Windows](codex-router/README.md) con profili per OpenRouter, DeepSeek API, Z.ai Coding Plan e GitHub Copilot. La [guida operativa](codex-router/GUIDA.md) descrive il fallback di Flash Latest, gli strumenti MCP differiti e il pannello locale dei consumi.

### openrouter — gateway cloud diretto per coding agent

[OpenRouter](https://openrouter.ai/) è un gateway cloud multi-provider: Claude
Code, OpenCode e Codex possono collegarsi direttamente con una API key, senza
avviare OmniRoute o un proxy locale. La documentazione mantiene volutamente i
due percorsi separati: **OmniRoute** è il gateway self-hosted su
`localhost:20128`; **OpenRouter** usa le API cloud del servizio. La guida
spiega endpoint e autenticazione specifici di ogni client, il passaggio tra
profili/provider e l'uso prudente dei modelli gratuiti: un ID `:free` fissato
per sessioni ripetibili oppure `openrouter/free` per sperimentazioni brevi con
modello selezionato dinamicamente.

| Documento | Scopo |
| --- | --- |
| [`openrouter/README.md`](openrouter/README.md) | Punto di ingresso, scelta rapida del client e distinzione fra modello free fissato e router dinamico |
| [`openrouter/GUIDA-OPENROUTER.md`](openrouter/GUIDA-OPENROUTER.md) | Configurazione Windows completa per Claude Code, OpenCode e Codex; modelli gratuiti, contesto, sicurezza e troubleshooting |

### ai-office — presentazioni AI e strumenti documentali

Laboratorio sulla **generazione di presentazioni (slide) con l'AI** (`ai-office/ai-presentations/`,
con la panoramica comparativa nel [README](ai-office/ai-presentations/README.md)) e sul confronto
degli **strumenti documentali per agenti** (`ai-office/office/`). La valutazione complessiva,
supportata dagli esperimenti condotti nel repo, raccomanda **unPaper** come strumento migliore
(qualità dei risultati e conversione in `.pptx` nativo molto veloce e diretta, grazie al formato
HTML a spec), con **frontend-slides** come alternativa molto valida per presentazioni HTML
(12 preset + 34 bold template, estrazione del brand da un sito web via `design-system`); le due
skill possono essere usate in sinergia (HTML + PPTX). Seguono ChatGPT/Codex (sistema tutto
compreso, iniezione di immagini, controllo di ogni dettaglio — ma tempi lunghi e fedeltà al
template non sempre al 100%), OfficeCLI (ottimo per generare, leggere e modificare PPTX in modo
programmatico; estetica inferiore), la skill `dom-to-pptx` (conversione generica HTML→PPTX
funzionante ma lenta e token-intensive) e Marp (valutazione meno favorevole). UnPaper espone
anche la funzione di **estrazione del layout/template da un deck PPTX o HTML** per riusarlo in
nuove presentazioni (`unpaper import` / `templatize` → template aziendale validato
`slides-brand.html`).

| Documento | Scopo |
| --- | --- |
| [`ai-office/ai-presentations/README.md`](ai-office/ai-presentations/README.md) | Panoramica comparativa degli strumenti per presentazioni AI + flussi di lavoro consigliati |
| [`ai-office/ai-presentations/unPaper/unPaper.md`](ai-office/ai-presentations/unPaper/unPaper.md) | unPaper: formato HTML a spec, skill `unpaper-deck`, CLI/MCP, pattern library, template aziendale |
| [`ai-office/ai-presentations/html-slides/analisi-metodologia-html-slides.md`](ai-office/ai-presentations/html-slides/analisi-metodologia-html-slides.md) | Skill `frontend-slides`/`design-system`: metodologia, template, variazioni del laboratorio |
| [`ai-office/ai-presentations/officecli-slides/guida-officecli-slides.md`](ai-office/ai-presentations/officecli-slides/guida-officecli-slides.md) | OfficeCLI: creazione/lettura/modifica di PPTX da riga di comando |
| [`ai-office/ai-presentations/html-to-pptx/GUIDA_SKILL_DOM_TO_PPTX.md`](ai-office/ai-presentations/html-to-pptx/GUIDA_SKILL_DOM_TO_PPTX.md) | Skill `dom-to-pptx` modificata: conversione HTML generico → PPTX editabile |
| [`ai-office/ai-presentations/marp-slides/guida-marp.md`](ai-office/ai-presentations/marp-slides/guida-marp.md) | Marp: Markdown → HTML/PDF/PPTX, limiti dell'export PowerPoint |
| [`ai-office/ai-presentations/chatgpt-work/README.md`](ai-office/ai-presentations/chatgpt-work/README.md) | Esperimenti ChatGPT (gpt-work): replica template, deck MOOC con immagine generata |
| [`ai-office/ai-presentations/codex-slides/README.md`](ai-office/ai-presentations/codex-slides/README.md) | Esperimenti Codex: rebuild di un deck da template con QA di fedeltà |
| [`ai-office/office/strumenti-docx-xlsx-per-agenti-ai.md`](ai-office/office/strumenti-docx-xlsx-per-agenti-ai.md) | Confronto degli strumenti per documenti docx/xlsx per agenti AI |
| [`ai-office/office/confronto-pandoc-markitdown-officecli.md`](ai-office/office/confronto-pandoc-markitdown-officecli.md) | Confronto operativo pandoc vs markitdown vs officecli |

### mcps — gestione centralizzata dei server MCP (mcpctl)

Meccanismo a livello utente per **disabilitare/riabilitare i server MCP in entrambi i tool**
(opencode e Claude Code) mantenendo le configurazioni originali intatte, senza wrapper (la
lezione appresa: un wrapper che esce subito genera `MCP error -32000`). Nasce dalla misurazione
del peso reale: otto server MCP combinati iniettano **~55.900 token** nel contesto del modello,
con un solo server attivo il consumo crolla a ~9.000 token. Claude Code non onora
`disabledMcpServers` a scope user (issue #78314) e ha bug noti (#44026, #11370), quindi il modo
affidabile è `claude mcp remove/add-json`; in opencode basta `enabled: false`. La cartella
include anche l'introduzione a MCP, l'elenco dei server usati con repo e descrizione, il
misuratore del peso in token (`mcp-tokens.ps1`) e il template di definizione server.

| Documento | Scopo |
| --- | --- |
| [`mcps/README.md`](mcps/README.md) | mcpctl: gestione centralizzata dei server MCP (status/enable/disable/add) |
| [`mcps/introduzione-mcp.md`](mcps/introduzione-mcp.md) | Cos'è un server MCP e come si configura in opencode e Claude Code |
| [`mcps/server-installati.md`](mcps/server-installati.md) | I server usati nel laboratorio, con repo GitHub e descrizione |
| [`mcps/CONTEXT-TOKENS.md`](mcps/CONTEXT-TOKENS.md) | Peso in token di ogni server nel contesto del modello |

### pandoc — convertitore universale di documenti

[Pandoc](https://pandoc.org/) è il convertitore universale di documenti scritto in Haskell
(converte fra decine di formati in molte direzioni: Markdown → DOCX, DOCX → PDF, EPUB →
Markdown, CSV → DOCX…). La guida del laboratorio è scritta in ottica agenti AI (opencode,
Claude Code): installazione su Windows (pandoc 3.9 già installato), comandi, configurazione
persistente (defaults file, reference-doc, filtri), integrazione in `AGENTS.md` e in una skill,
tabelle di conversione e diagrammi. Si distingue da MarkItDown (unidirezionale, tutto →
Markdown per LLM) e OfficeCLI (editing nativo OOXML in-place): pandoc non modifica file Office
né estrae solo testo, **converte tra formati**.

| Documento | Scopo |
| --- | --- |
| [`pandoc/guida-pandoc-completa.md`](pandoc/guida-pandoc-completa.md) | Guida completa a pandoc per agenti AI: installazione, comandi, defaults, filtri, skill |

### voicebox — installazione/riparazione del backend CUDA su Windows

Guida e script PowerShell per installare o riparare il **backend CUDA di Voicebox** (TTS
locale usato dalla pipeline Excalimate di `ai-diagrams/`) quando il downloader interno
dell'app non completa il download: il backend arriva come due archivi da GitHub Releases
(~987 MB + ~1,97 GB) e il downloader usa `httpx` con timeout di 30 s e **nessun resume**,
cancellando il file parziale in caso di errore — su connessioni instabili il runtime NVIDIA
non arriva mai e il backend crasha all'import di PyTorch (`WinError 126`). Lo script scarica
gli archivi manualmente con ripresa e li installa al posto giusto.

| Documento | Scopo |
| --- | --- |
| [`voicebox/voicebox-cuda-install/README.md`](voicebox/voicebox-cuda-install/README.md) | Causa root del problema e procedura di installazione/riparazione |
| [`voicebox/voicebox-cuda-install/Install-VoiceboxCudaBackend.ps1`](voicebox/voicebox-cuda-install/Install-VoiceboxCudaBackend.ps1) | Script di installazione manuale del backend CUDA |

### voicestudio — studio vocale local-first (TTS con clonazione della voce)

[VoiceStudio](https://github.com/debpalash/VoiceStudio) (ex OmniVoice-Studio, AGPL-3.0) è uno **studio vocale desktop local-first**: clonazione della voce da clip (~3 s, zero-shot, 646 lingue), *voice design* da descrizione testuale, doppiaggio video, dettatura, trascrizione e audiolibri — tutto in locale, senza account né API key. Shell Tauri v2 + backend Python/FastAPI su `localhost:3900`, con **16 engine TTS** e **11 ASR**. Documentato su questo setup (Windows 11, installer MSI, motore attivo **VoxCPM2** con clonazione della voce, 48 kHz), incluse l'integrazione con agenti (API OpenAI-compatibile + server MCP + skill), l'**uso su Colab** (notebook ufficiale su T4) e il **confronto feature con Voicebox**.

| Documento | Scopo |
| --- | --- |
| [`voicestudio/README.md`](voicestudio/README.md) | Presentazione, architettura, installazione, quick start, guida di riferimento, troubleshooting (incl. il problema venv di VoxCPM2) |
| [`voicestudio/confronto-voicestudio-vs-voicebox.md`](voicestudio/confronto-voicestudio-vs-voicebox.md) | Confronto feature VoiceStudio vs Voicebox + verdetto del laboratorio |

### colab — Google Colab CLI, agenti AI e inferenza MoE (`colab-colibri`)

Laboratorio completo su **Google Colab** per coding agent e inferenza remota su GPU cloud: installazione nativa (anche su Windows via `uv tool`) di **`google-colab-cli`**, server **`colab-mcp`**, integrazione *on-demand* per **Antigravity**, **Codex** e **OpenCode** (senza appesantire il contesto quando non serve) e il toolkit **`colab-colibri`** (Windows PowerShell/CMD + Linux/macOS Bash) per eseguire modelli MoE locali (predefinito **`Qwen4-35B-A3B GSQ-RCO IQ3_XXS`**, contesto **256K**) su GPU **`L4`** (con retry visibili e fallback automatico **`T4 High-RAM`**, oppure `-Attach` a VM aperta da browser), esponendo API OpenAI/Anthropic e Web UI via tunnel SSH privato (`--force` e protezione VM su errore) per **OpenCode**, **Claude Code**, **Codex (`codex-router`)** e **Antigravity**.

| Documento | Scopo |
| --- | --- |
| [`colab/README.md`](colab/README.md) | Panoramica dell'area Colab, componenti e quick start |
| [`colab/guida-colab-cli.md`](colab/guida-colab-cli.md) | Installazione, OAuth2, gestione sessioni/exec/file/SSH e consumi compute units |
| [`colab/integrazione-agenti-ai.md`](colab/integrazione-agenti-ai.md) | Integrazione on-demand in Antigravity, Codex (plugin + regole sandbox) e OpenCode |
| [`colab/colab-colibri/README.md`](colab/colab-colibri/README.md) | Guida completa a `colab-colibri` (L4/T4, retry+fallback, `-Attach`, cache binaria CUDA di default, `usage`, `watch`, OpenCode/Codex/Claude Code/Antigravity) |
| [`colab/colab-colibri/test-cache-cuda-l4.md`](colab/colab-colibri/test-cache-cuda-l4.md) | Architettura cache binaria CUDA (`.tar.xz`, chunking, SHA-256, `mtime`) e test end-to-end su `L4` cold vs warm (`29 min 01 s` → `6 min 46 s`) |
| [`colab/colab-colibri/casi-d-uso.md`](colab/colab-colibri/casi-d-uso.md) | 15 casi d'uso pronti (PowerShell + Bash, Hugging Face custom, `codex-router`, `opencode-orchestrator`, gestione cache, `usage`, `watch`) |
| [`colab/colab-colibri/benchmark-qwen4-colibri.md`](colab/colab-colibri/benchmark-qwen4-colibri.md) | Benchmark indipendente a 7 prove (giudice **Astra 6.3 Medium**; teoria + Python concorrente + mutation testing, `584/700`) con protocollo replicabile e sorgenti |
| [`colab/colab-colibri/opencode.provider.example.json`](colab/colab-colibri/opencode.provider.example.json) | Frammento provider `colab-colibri/active` (256K, varianti effort) per OpenCode |
| [`colab/colab-colibri/codex-router.example.json`](colab/colab-colibri/codex-router.example.json) | Configurazione `generic_provider` e `user_model` per esporre `colab-colibri/active` in Codex tramite `codex-router` |
| [`colab/colab-colibri/scripts/`](colab/colab-colibri/scripts/) | Script `colab-colibri.ps1`, `.cmd`, `.sh` e `install.ps1` |
| [`colab/scripts/`](colab/scripts/) | Wrapper OpenCode on-demand (`colab-opencode`, `opencode-colab`) e script installazione `colab-mcp` |

### agy — plugin orchestratori per Antigravity (Codex CLI, OpenCode CLI e `/review`)

Pacchetto esportabile e cross-platform (licenza MIT) di due plugin per **Google Antigravity** — **`codex-orchestrator`** (9 tool MCP, con preset `colab-colibri` via `codex-router`) e **`opencode-orchestrator`** (17 tool MCP, incluso supporto headless a comandi slash `/review`, skill, plugin RPC via OpenCode v2 HTTP API, alias `colibri` e preset `colab-colibri`) — più la skill standalone **`/review`** (`agy/skills/review/SKILL.md`), che consente di eseguire code review in sola lettura nativamente in Antigravity o delegando/incrociando su Codex (3 modalità CLI) e OpenCode (2 modalità). Il progetto nasce in linea con i recenti [Termini di servizio di Antigravity](https://antigravity.google/terms/) (Sezione 6), che consentono esplicitamente l'interoperabilità bidirezionale tramite le interfacce ufficiali di estensione senza modificare il runtime né estrarre credenziali. Include selezione per chiamata di `provider`, `model`, `reasoning_effort`/`variant` (es. `#xhigh`), modelli `free` con discovery live, subagent proxy (`codex-worker` / `opencode-worker`), `marketplace.json`, installer Python (`install.py` per plugin e skill), guida `INSTALL.md` e casi d'uso completi in `agy/docs/`.

| Documento | Scopo |
| --- | --- |
| [`agy/README.md`](agy/README.md) | Panoramica, riferimento ai Termini di servizio di Antigravity, architettura, confronto e verdetto onesto |
| [`agy/INSTALL.md`](agy/INSTALL.md) | Runbook deterministico per far installare i plugin e la skill `/review` a Gemini dentro Antigravity |
| [`agy/install.py`](agy/install.py) | Installer cross-platform (`uv sync`, `pytest`, `agy plugin validate --strict`, installazione skill `/review`) |
| [`agy/marketplace.json`](agy/marketplace.json) | Catalogo dei due plugin orchestratori |
| [`agy/skills/review/SKILL.md`](agy/skills/review/SKILL.md) | Skill `/review` standalone per Antigravity: code review in stile Codex/OpenCode con delega opzionale |
| [`agy/docs/review-skill.md`](agy/docs/review-skill.md) | Guida ed esempi d'uso della skill `/review` con Antigravity nativo, `codex-orchestrator` e `opencode-orchestrator` |
| [`agy/docs/codex-orchestrator.md`](agy/docs/codex-orchestrator.md) | Guida completa a `codex-orchestrator` (`config.json`, precedenza, 9 tool MCP, workflow, diagnostica) |
| [`agy/docs/codex-casi-d-uso.md`](agy/docs/codex-casi-d-uso.md) | 11 casi d'uso pratici, diagrammi, 3 modalità di code review, `colab-colibri` via `codex-router` e anti-pattern |
| [`agy/docs/opencode-orchestrator.md`](agy/docs/opencode-orchestrator.md) | Guida completa a `opencode-orchestrator` (`provider/model#variant`, modelli `free`, 17 tool MCP, API v2 headless) |
| [`agy/docs/opencode-casi-d-uso.md`](agy/docs/opencode-casi-d-uso.md) | 11 casi d'uso pratici, diagrammi, comandi/skill/plugin headless, `colab-colibri` e anti-pattern |

### codex — plugin orchestratore per Codex (effort adattivo, apprendimento, feedback)

Con la versione 2.13.0 puoi scegliere il setup [Daily](codex/codex-orchestrator/examples/daily.json) per usare Smart Delegation. La [dashboard](codex/codex-orchestrator/docs/dashboard-analytics.md#smart-delegation) mostra le decisioni per progetto e i costi per valuta. Il setup attivo resta invariato quando aggiorni il plugin.

Plugin locale (licenza MIT) per **OpenAI Codex** — **`codex-orchestrator`** — che trasforma la chat principale in un orchestratore di subagenti nativi: sei skill (`$orchestrate`, `$orchestrator-config`, `$orchestrator-feedback`, `$analytics`, `$orchestrator-analytics`, `$orchestrator-preferences`), un hook `UserPromptSubmit` e un motore Node.js senza dipendenze. Il profilo predefinito **Adaptive** sceglie modello ed effort per ogni unità in base a un punteggio di complessità, rischio e incertezza (otto livelli da GPT-6 Luna `low` a GPT-6.3 Astra `xhigh`), adatta i recuperi dopo gli errori con un agent loop H1/H2 a budget e impara dagli esiti (storico per progetto e globale, costo atteso) e dai giudizi dell'utente (feedback diretto e implicito, disattivabile, consultabile e cancellabile). I provider esterni sono esclusi di default. Include il marketplace `orchestrator-local`, l'installer `install.mjs`, i comandi `codex-orchestrator` e `cxo` con [setup inclusi](codex/codex-orchestrator/examples/README.md#uso-in-un-progetto), il launcher CLI basato sui profili di configurazione di Codex (`-p`), una suite di test automatici e guide dettagliate in `codex/codex-orchestrator/docs/`.

| Documento | Scopo |
| --- | --- |
| [`codex/codex-orchestrator/README.md`](codex/codex-orchestrator/README.md) | Panoramica, architettura, profili, livelli, privacy, differenze dal plugin omonimo per Antigravity, verdetto onesto |
| [`codex/codex-orchestrator/INSTALL.md`](codex/codex-orchestrator/INSTALL.md) | Runbook per far installare il plugin a Codex con un solo prompt, più la procedura manuale |
| [`codex/codex-orchestrator/install.mjs`](codex/codex-orchestrator/install.mjs) | Installer cross-platform (test, marketplace, plugin, override globale, verifica) |
| [`codex/codex-orchestrator/docs/effort-adattivo.md`](codex/codex-orchestrator/docs/effort-adattivo.md) | Punteggio, otto livelli, rotte ed escalation, profili fissi, personalizzazione |
| [`codex/codex-orchestrator/docs/apprendimento.md`](codex/codex-orchestrator/docs/apprendimento.md) | Esiti, statistiche, storico locale e globale, algoritmo di raccomandazione, costi |
| [`codex/codex-orchestrator/docs/feedback-preferenze.md`](codex/codex-orchestrator/docs/feedback-preferenze.md) | Feedback diretto e implicito, hook, pesi, soddisfazione, gestione delle preferenze |
| [`codex/codex-orchestrator/docs/supervisione.md`](codex/codex-orchestrator/docs/supervisione.md) | Agent loop: eventi, azioni, transizioni, protocollo H1/H2, budget, registro |
| [`codex/codex-orchestrator/docs/`](codex/codex-orchestrator/docs/configurazione.md) | Configurazione, provider esterni, riferimento CLI, installazione, casi d'uso, risoluzione dei problemi |

### utilities — controllo remoto degli agenti (Herdr, Tailscale e OpenSSH)

Guide operative pensate per la pubblicazione online su come monitorare e controllare dal cellulare le sessioni dei coding agent in esecuzione su **Windows 11**, senza aprire porte sul router né passare da relay cloud di terze parti. Combinano **[Herdr](https://herdr.dev/)** (`herdr-app 0.1.21` + `herdr-core` / `hc 0.1.23` + **Herdr Mobile**), **[Tailscale](https://tailscale.com/)** (`1.106.6`) e **OpenSSH Server** (`Microsoft.OpenSSH.Preview` via `winget`, workaround verificato su Windows 11 26H2 build `26300.10253` per l'errore *«The source files could not be found»* di `Add-WindowsCapability`). Coprono anche la configurazione delle shell Windows (`pwsh`, Git Bash, WSL), il caricamento lazy di Conda in PowerShell e le regole di sicurezza (`100.64.0.0/10`, `administrators_authorized_keys` con SID universali).

| Documento | Scopo |
| --- | --- |
| [`utilities/README.md`](utilities/README.md) | Panoramica, architettura Mermaid, setup verificato (19 dicembre 2026) e limiti noti |
| [`utilities/guida-herdr.md`](utilities/guida-herdr.md) | Cos'è Herdr (`herdr-app` / `hc` / Mobile / TUI), installazione, uso, shell Windows (`pwsh`, Git Bash, WSL) e avvio lazy di Conda |
| [`utilities/guida-tailscale-windows-openssh.md`](utilities/guida-tailscale-windows-openssh.md) | Setup Tailscale (PC e mobile) e OpenSSH Server su Windows 11 recente, firewall `100.64.0.0/10`, chiavi admin e sospensione |
| [`utilities/controllo-remoto-agenti-tailscale-herdr.md`](utilities/controllo-remoto-agenti-tailscale-herdr.md) | Flusso integrato end-to-end, onboarding `Add the key yourself`, scenario illustrativo e troubleshooting |

## Quick Start Didattico

Percorso consigliato per orientarsi:

1. Leggere la **sez. 0 (coding agent vs agente autonomo)** e la **tabella sintetica** in [`memory-tools/confronto-memory-tools.md`](memory-tools/confronto-memory-tools.md) — è la cornice che orienta tutte le scelte.
2. Scegliere l'archetipo/use case: **KB didattica** (verdetto §4) · **memoria per coding interattivo → gbrain on-demand** (verdetto §5) · **memoria per agente autonomo → hindsight** (sez. 6.3).
3. Per l'operatività concreto passare a [`memory-tools/guida-integrazione-memory-tools.md`](memory-tools/guida-integrazione-memory-tools.md): installazione su Windows, plugin, costi stimati.
4. Per gbrain: partire da [`gbrain/guida-gbrain.md`](gbrain/guida-gbrain.md), poi le ricette in [`gbrain/g-brain-recipes/`](gbrain/g-brain-recipes/).
5. Per le skill su agenti (libri convertiti in conoscenza interrogabile): [`book-to-skill/guida-book-to-skill.md`](book-to-skill/guida-book-to-skill.md) con il caso reale di Python Crash Course.

## Struttura

```text
.
├── memory-tools/                # Confronto 11 tool + guida integrazione operativa
├── gbrain/
│   ├── guida-gbrain.md           # Guida principale
│   ├── guida-gbrain-postgres-e-dreamcycle.md
│   ├── g-brain-recipes/          # Ricette PowerShell + README per ricetta
│   └── gbrain-scripts/           # Script dream + docker-compose
├── graphify/
│   └── graphify-guida.md         # Guida a graphify
├── ai-tools/                    # Confronto framework/skill + analisi comparativa strumenti di conversione
├── gstack/                      # Guida a gstack (browse/scrape client-side)
├── book-to-skill/
│   ├── guida-book-to-skill.md    # Guida principale book-to-skill
│   ├── esempi-utilizzo-python-crash-course.md
│   ├── liste-python-metafora-studenti.md
│   ├── classi-python-metafora-studenti.md
│   └── input/                    # PDF sorgente per la conversione
├── llm_wiki/                     # Guida llm_wiki + docs tecnici + web clipper
├── ai-diagrams/
│   ├── confronto_excalidraw_vs_drawio.md
│   ├── excalidraw/               # Skill temata + guide MCP + test
│   ├── drawio/                   # Skill drawio-skill + MCP + esempi
│   └── excalimate/               # Pipeline animazione + video narrato
├── markitdown/                   # Guida + confronto MinerU + wrapper OCR
├── anydoc/                       # Guida anydoc (CLI Rust docs→Markdown) + report batch + confronto markitdown
├── notebooklm-py/                # Guida (workflow e casi d'uso) + sperimentazione API/skill NotebookLM
├── ai-io/                        # Cornice teorica: input/output documenti, input visivo, web retrieval, generazione multimediale
├── ocr-tools/
│   ├── paddle-ocr/               # Benchmark PaddleOCR (OCR + PP-StructureV3 + Ollama)
│   └── glm-ocr/                  # Benchmark GLM-OCR (modello 1,1B via Ollama)
├── wigolo/                       # Test/benchmark wigolo (web intelligence local-first) + guida MCP
├── playwright/                   # Browser automation: CLI, Python isolato, skill, verifica e screenshot
├── omniroute/                    # Analisi + guide integrazione AI gateway OmniRoute (OpenCode/Claude Code)
├── openrouter/                   # Guida gateway cloud OpenRouter (Claude Code/OpenCode/Codex + modelli free)
├── mcps/                         # Gestione centralizzata server MCP (gate) + guide
├── ai-office/
│   ├── ai-presentations/         # Presentazioni AI: unPaper, frontend-slides, OfficeCLI, dom-to-pptx, Marp, ChatGPT/Codex
│   └── office/                   # Strumenti documentali per agenti (confronto pandoc/markitdown/officecli)
├── pandoc/                       # Guida completa a pandoc (convertitore universale) per agenti AI
├── voicebox/                     # Installazione/riparazione backend CUDA di Voicebox (script PowerShell)
├── voicestudio/                  # VoiceStudio: studio vocale local-first (guida + confronto vs Voicebox)
├── colab/                        # Google Colab CLI, agenti AI on-demand e inferenza MoE con Colibri
│   ├── guida-colab-cli.md        # Installazione, OAuth2, sessioni, exec, file e SSH
│   ├── integrazione-agenti-ai.md # Antigravity, Codex (plugin + regole sandbox), OpenCode on-demand
│   ├── colab-colibri/            # Toolkit PS1/CMD/Bash, casi d'uso, template OpenCode & codex-router
│   └── scripts/                  # Wrapper OpenCode on-demand e installazione colab-mcp
├── agy/                          # Plugin Antigravity portatili + skill /review + installer
│   ├── plugins/                  # codex-orchestrator (9 tool MCP) e opencode-orchestrator (17 tool MCP)
│   ├── skills/review/            # Skill /review standalone per Antigravity (nativa + delega Codex/OpenCode)
│   ├── docs/                     # Guide complete, 11+11 casi d'uso e guida review-skill.md
│   └── install.py                # Installer cross-platform (plugin + skill /review)
├── utilities/                    # Guide controllo remoto agenti: Herdr, Tailscale e OpenSSH su Windows + mobile
│   ├── README.md                 # Indice della sezione, architettura e setup verificato
│   ├── guida-herdr.md            # Herdr desktop/core/mobile, shell Windows (pwsh/Git Bash/WSL) e Conda lazy
│   ├── guida-tailscale-windows-openssh.md # Tailscale, OpenSSH su Windows 11 recente, firewall e chiavi admin
│   └── controllo-remoto-agenti-tailscale-herdr.md # Guida integrata end-to-end e scenario illustrativo
├── .claudeignore                 # File esclusi dalla prompt cache di Claude Code
├── LICENSE
└── README.md
```

## Cronologia

<details>
<summary><strong>Apri la cronologia essenziale del progetto</strong></summary>

### 1. Confronto iniziale (10 tool)

Prima versione di `memory-tools/confronto-memory-tools.md`: analisi di 10 strumenti di memoria/knowledge per i due use case (KB didattica + coding agent), con tabelle di compatibilità per Opencode Go e Zai.

### 2. Guide operative

`memory-tools/guida-integrazione-memory-tools.md` corregge due affermazioni del confronto (l'LLM Wrapper di hindsight è una classe Python nel proprio codice, non un proxy HTTP; l'MCP ufficiale di mem0 è solo cloud) e aggiunge installazione passo-passo di llm_wiki su Windows, coesistenza con gbrain, stima costi di hindsight e gbrain.

### 3. gbrain in produzione

[`gbrain/guida-gbrain-postgres-e-dreamcycle.md`](gbrain/guida-gbrain-postgres-e-dreamcycle.md) documenta la migrazione da PGLite single-writer a Postgres Docker (multi-writer, no lock) e la semplificazione del dream cycle per uso didattico. Le ricette in [`gbrain/g-brain-recipes/`](gbrain/g-brain-recipes/) automatizzano backup, sync, export Obsidian e schema pack.

### 4. Integrazione di TencentDB Agent Memory (luglio 2026)

Confronto esteso a **11 tool** con l'aggiunta di TencentDB Agent Memory (architettura a layering L0→L3 + memoria simbolica Mermaid, token-reduction record su task lunghi). Analisi del blocco critico: host lock-in OpenClaw/Hermes (niente plugin/MCP per OpenCode/Claude Code), benchmark su asse diverso (non confrontabili con LongMemEval), e valutazione d'uso combinato con gbrain + graphify per ruoli.

### 5. book-to-skill: libri come skill interrogabili (luglio 2026)

Installazione project-local di [`book-to-skill`](https://github.com/virgiliojr94/book-to-skill) (virgiliojr94) in `.agents/skills/` e `.claude/skills/`. Conversione di **Python Crash Course, 3rd Ed.** (Eric Matthes, 554 pagine, 243K token) in skill strutturata (`python-crash-course`): estrazione con docling in venv isolato (~12 min, 90+ pacchetti, 2.5 GB), generazione parallela (5 sotto-agenti) di SKILL.md + 20 capitoli + glossary + patterns + cheatsheet. Materiale didattico: metafore per liste (Ch 3) e classi/OOP (Ch 9), 12 esempi tra uso didattico e professionale. Tutto documentato in [`book-to-skill/guida-book-to-skill.md`](book-to-skill/guida-book-to-skill.md).

### 6. llm_wiki: documentazione tecnica e web clipper (luglio 2026)

[`llm_wiki/`](llm_wiki/README.md) documenta l'app desktop di nash_su che implementa il pattern di Karpathy: guida completa in italiano, i due documenti tecnici (pipeline ingest e ricerca, modalità di ricerca/chat del backend Rust) e l'estensione Chrome Web Clipper (Readability.js + Turndown.js) per catturare pagine web in markdown pulito con auto-ingest via API locale.

### 7. ai-diagrams: skill e MCP per diagrammi (luglio 2026)

[`ai-diagrams/`](ai-diagrams/confronto_excalidraw_vs_drawio.md) copre tre stack: la **skill Excalidraw temata** (fork di coleam00 con 4 temi WCAG e patch Windows, test sui 4 temi + caso didattico + fusione librerie), le guide dei due **MCP server** Excalidraw, lo stack **draw.io** (skill Agents365-ai + MCP ufficiale, con 4 esempi esportati) e la pipeline **Excalimate** (animazioni con camera e video narrati con TTS locale). Chiusa dal confronto formale Excalidraw vs draw.io con verdetto sull'export PowerPoint.

### 8. markitdown: documenti → markdown con OCR locale (luglio 2026)

[`markitdown/`](markitdown/guida-markitdown.md) documenta il tool Microsoft: installazione con pipx (venv isolato), plugin `markitdown-ocr` con LLM vision **locale via Ollama** (niente cloud), wrapper OCR per batch (`scripts/markitdown-ocr.py`), risultati e metriche su 4 documenti di prova (scansione, PDF strutturato con tabelle, Word con immagini, manoscritto italiano) e il benchmark confronto **vs MinerU** in [`markitdown/confronto-minerU/`](markitdown/confronto-minerU/CONFRONTO-MINERU-vs-MARKITDOWN.md).

### 9. ocr-tools/paddle-ocr: benchmark OCR locale vs MinerU (agosto 2026)

[`ocr-tools/paddle-ocr/`](ocr-tools/paddle-ocr/README.md) documenta il benchmark su PaddleOCR 3.7 (GPU: venv uv + PaddlePaddle 3.3.1): PP-OCRv6 a ~1 s/pagina (7× più veloce di MinerU su scansioni e manoscritto), PP-StructureV3 (layout, tabelle, formule, grafici→tabelle con PP-Chart2Table), `doc2md` con OCR integrato delle 69 immagini del DOCX, e post-processing del manoscritto con `qwen3.6:35b` via Ollama **con visione** (parità di qualità con MinerU+post, più veloce: 187 s vs 253 s). Report di elaborazione in [`output/batch-2026-08-04/REPORT-elaborazione.md`](ocr-tools/paddle-ocr/output/batch-2026-08-04/REPORT-elaborazione.md) e confronto vs MinerU in [`confronto-minerU/CONFRONTO-MINERU-vs-PADDLEOCR.md`](ocr-tools/paddle-ocr/confronto-minerU/CONFRONTO-MINERU-vs-PADDLEOCR.md).

### 10. ai-io: cornice teorica su lettura e scrittura dei documenti (agosto 2026)

[`ai-io/`](ai-io/come-leggono-i-documenti-gli-agenti.md) contiene due documenti orizzontali che danno cornice alle guide operative su markitdown, PaddleOCR, book-to-skill e ai-diagrams. [`come-leggono-i-documenti-gli-agenti.md`](ai-io/come-leggono-i-documenti-gli-agenti.md) affronta l'**input**: perché un LLM non "legge" nativamente PDF/Office, cosa fanno i tool nativi (`Read`: testo + immagini + PDF), e la tassonomia delle quattro strategie per i formati binari (parser strutturali, OCR engine, VLM, pipeline ibride). [`come-scrivono-i-documenti-gli-agenti.md`](ai-io/come-scrivono-i-documenti-gli-agenti.md) è il duale sull'**output**: come un LLM che produce solo token genera `.docx`/`.xlsx`/`.pptx`/`.pdf`/`.epub`, cosa scrive direttamente il `Write`, e le cinque strategie (scrittura diretta, librerie native, conversione via pandoc, template + fill, Office engine LibreOffice). Tabelle riassuntive per formato e per strumento, alberi di decisione, limiti e trasparenza metodologica, glossario e riferimenti.

### 11. wigolo: test indipendente e benchmark web retrieval (agosto 2026)

[`wigolo/`](wigolo/README.md) documenta il primo test indipendente di [wigolo](https://github.com/KnockOutEZ/wigolo) su questo setup: installazione (con il bug di `npx` su Windows per le dipendenze `onnxruntime-*`, risolto con install locale), funzionamento di **10/10 tool**, verifica della trasparenza dell'output (`evidence_score` decomponibile, `source_span`, fallimenti etichettati), costo $0 e cache persistente confermati, limite anti-bot misurato (`blocked_by_challenge` su g2.com). Il **benchmark su 5 query** contro curl+parsing, WebFetch (markitdown), Jina Reader, Firecrawl, Tavily ed Exa conferma la parità funzionale a $0, con le eccezioni dichiarate: **Exa** migliore sulla freschezza delle notizie (unico a trovare la release corrente), **Context7** migliore sulla documentazione di librerie (benchmark dedicato "coding docs", ~4× più veloce). Completa la cartella la **guida all'uso in Claude Code e OpenCode**: configurazione MCP (con shim `%USERPROFILE%` su Windows), casi d'uso e blocco di istruzioni per AGENTS.md/CLAUDE.md. La sezione 18 del documento ai-io è stata aggiornata con gli esiti del test.

### 12. notebooklm-py: login, workflow e casi d'uso (agosto 2026)

[`notebooklm-py/`](notebooklm-py/guida-notebooklm.md) passa da installazione a uso reale: completato il **login con account Google** (`notebooklm auth check --test` ok, elenco di 19 notebook verificato dal vivo), verificata la CLI 0.8.0 sui flag reali e aggiunta alla guida la sezione **Workflow tipici e casi d'uso** (§6): modello a notebook (dove finiscono i documenti, contesto attivo e persistenza tra sessioni), prerequisiti comuni, fonti miste, e il dettaglio parametro-per-parametro di audio overview, slide deck, video, mappa mentale, report, flashcard, quiz, infografica, tabelle dati, chat verso un notebook specifico e gestione (elenco e cancellazione di notebook, fonti e artefatti). Documentato anche il limite: NotebookLM **non è un "second brain"** per l'agente (recupero non deterministico, chat stateful, dati nel cloud) — per la memoria vera il repo rimanda a **gbrain** e **llm_wiki** (§6.16 della guida).

### 13. ai-io: input visivo, web retrieval e generazione multimediale (agosto 2026)

[`ai-io/`](ai-io/come-vedono-le-immagini-gli-agenti.md) si estende da 2 a **5 documenti orizzontali**. [`come-vedono-le-immagini-gli-agenti.md`](ai-io/come-vedono-le-immagini-gli-agenti.md) copre l'**input visivo**: cosa fa davvero il tool `Read` con un PNG, i limiti fisici della visione VLM (token budget, patch), le strategie per portare il contenuto visivo nel contesto (immagine diretta, screenshot, rendering di pagina, estrazione frame da video, tiling/crop/mosaico, OCR di fallback) e il pre-processing (risoluzione, DPI, peso). [`come-recuperano-informazioni-web-gli-agenti.md`](ai-io/come-recuperano-informazioni-web-gli-agenti.md) è la cornice teorica del **web retrieval**: perché webfetch e curl sono HTTP fetch e non information retrieval, i cinque limiti del "fai da te" lato client, i servizi specializzati (Firecrawl, Exa, Tavily, Context7 e altri), l'integrazione MCP e i costi — è la cornice dei benchmark di `wigolo/`. [`come-generano-immagini-e-video-gli-agenti.md`](ai-io/come-generano-immagini-e-video-gli-agenti.md) copre l'**output multimediale**: autoregressivo vs diffusion (Stable Diffusion, Flux, DALL‑E, Sora, Veo), architettura text-to-image (CLIP/T5, VAE, U‑Net vs DiT, scheduler), tecniche di controllo (img2img, inpainting, ControlNet, IP‑Adapter), tool cloud e locali (Ollama + ComfyUI/Diffusers) e come un agente invoca un modello generativo.

### 14. ai-tools: confronti trasversali (agosto 2026)

[`ai-tools/`](ai-tools/confronto-gstack-agent-skills-gsd.md) documenta le due analisi comparative trasversali del repo: il **confronto dei framework e skill per agenti** (gstack, agent-skills, GSD Core, Superpowers, Matt Pocock's skills + regole di Karpathy) valutato su 7 criteri per il caso d'uso dei capstone scolastici, con il verdetto di co-installazione (un solo "router di metodologia" attivo); e il **benchmark dei 4 strumenti di conversione documenti** (MinerU, markitdown, PaddleOCR, GLM-OCR) sugli stessi 4 documenti di prova su quattro dimensioni (qualità, velocità, hardware, setup), con raccomandazioni per tre utenti tipo — punto di partenza per `markitdown/` e `ocr-tools/`.

### 15. mcps: gestione centralizzata dei server MCP (agosto 2026)

[`mcps/`](mcps/README.md) introduce **mcpctl**, il meccanismo a livello utente per disabilitare/riabilitare i server MCP in opencode e Claude Code senza wrapper. Nasce dalla misurazione del peso in token dei server (`CONTEXT-TOKENS.md`): otto server combinati iniettano ~55.900 token nel contesto. Documentati anche i bug di Claude Code sul `disabledMcpServers` a scope user (#78314, #44026, #11370) e la lezione imparata sull'errore `MCP error -32000` dei wrapper. Completa la cartella l'introduzione a MCP, l'elenco dei server installati e il template `servers\*.example.json`.

### 16. ai-office: presentazioni AI (agosto 2026)

[`ai-office/ai-presentations/`](ai-office/ai-presentations/README.md) è il laboratorio sulla **generazione di presentazioni con l'AI**: analisi e confronto di unPaper (+ skill `unpaper-deck` modificata con modalità guidata, verifica locale e template aziendale), la skill `frontend-slides`/`design-system` (con 34 bold template clonati in locale, export PDF con copia statica e export PPTX snapshot), ChatGPT (gpt-work) e Codex (replica di template e deck MOOC con immagine generata dall'AI), OfficeCLI (6 deck nativi da riferimento HTML o template PPTX), la skill `dom-to-pptx` modificata (wrapper `export.mjs` con normalizzazione OOXML) e Marp. Verdetto: **unPaper** come strumento migliore (conversione in PPTX nativo veloce e deterministica, estrazione di layout/template da deck esistenti), **frontend-slides** come alternativa molto valida per l'HTML, in sinergia tra loro; Marp valutato meno utile. Aggiunte anche le guide di `ai-office/office/` sugli strumenti documentali (docx/xlsx) per agenti.

### 17. pandoc e voicebox: guida completa e backend CUDA (agosto 2026)

[`pandoc/guida-pandoc-completa.md`](pandoc/guida-pandoc-completa.md) documenta il convertitore universale in ottica agenti AI (installazione, comandi, defaults file, filtri, skill) e [`voicebox/voicebox-cuda-install/`](voicebox/voicebox-cuda-install/README.md) fornisce la guida e lo script PowerShell per installare/riparare manualmente il backend CUDA di Voicebox quando il downloader interno fallisce (due archivi da ~3 GB, timeout 30 s senza resume, crash `WinError 126`).

### 18. Allineamento del repository e alleggerimento della storia (agosto 2026)

Committate le **skill modificate** per le presentazioni (frontend-slides, design-system, dom-to-pptx, marp-slides in `.claude/skills/` e `.opencode/skills/`), poi il repo è stato alleggerito con `git filter-repo`: rimossi dalla storia le cartelle temporanee `.tmp-*` (~12 MB di render di QA) e il clone locale di `beautiful-html-templates` (~34 MB, rigenerabile con `git clone`), con pack ridotto da ~201 a ~151,5 MiB, `reflog expire` + `gc` per eliminare gli oggetti orfani e force push. Le guide aggiornate dichiarano che questi artefatti non sono versionati e il `.gitignore` li esclude dalle prossime commit.

### 19. omniroute: analisi e integrazione dell'AI gateway gratuito (agosto 2026)

[`omniroute/`](omniroute/README.md) documenta **OmniRoute** (v3.8.50, MIT): analisi dell'architettura (un endpoint OpenAI-compatible `localhost:20128/v1`, 340 provider, 19 strategie di routing, auto-fallback a 4 livelli, compressione RTK+Caveman, 3 strati di resilienza), guida all'installazione su Windows (npm globale, verifica zero-config, aggiornamento con `--include=optional`, **spegnimento/riavvio del server**) e guide di integrazione per questo setup: **OpenCode** (provider `omniroute` in `opencode.json` via `setup-opencode` o config manuale con `models.auto`), **Claude Code** (`omniroute launch`, profili `CLAUDE_CONFIG_DIR` per modello, variabili `ANTHROPIC_*`, alias di discovery `claude/…`), **Codex CLI** (`config.toml` con `wire_api="responses"`, profili `~/.codex/<nome>.config.toml`, `launch-codex`, tuning per sessioni lunghe) e **Antigravity** (IDE via AgentBridge MITM con trust CA Windows, provider OAuth con helper `npx omniroute login antigravity`, stato onesto della CLI `agy` — a oggi senza integrazione documentata), più la checklist di test per la validazione end-to-end. Il README root e l'indice "Come Leggere" sono stati allineati.

### 20. openrouter: integrazione cloud diretta con coding agent (agosto 2026)

[`openrouter/`](openrouter/README.md) aggiunge una guida distinta per usare
**OpenRouter** direttamente da Windows con **Claude Code**, **OpenCode** e
**Codex**. Documenta gli endpoint diversi per client, la gestione sicura delle
API key, i modelli gratuiti fissati `:free`, il router dinamico
`openrouter/free`, le context window e il passaggio pulito da/verso OmniRoute.
L'obiettivo è offrire sia un percorso di apprendimento senza sottoscrizioni dei
provider sia una configurazione prevedibile per chi usa modelli a pagamento.

### 21. playwright: CLI, runtime Python e discovery per agenti (ottobre 2026)

[`playwright/`](playwright/README.md) documenta l'installazione globale della CLI
Microsoft e della skill condivisa da OpenCode e Codex, affiancata al runtime
Python in un venv separato. Le guide distinguono le tre componenti, spiegano
come verificarne la presenza e includono un form locale e script riutilizzabili.
Python 3.15.0 e Playwright 1.64.0 sono stati verificati con avvio browser e PNG;
le altre pipeline mantengono runtime precedenti quando i vincoli lo richiedono.

### 22. agy: plugin orchestratori portatili e skill `/review` per Antigravity (dicembre 2026)

[`agy/`](agy/README.md) introduce due plugin esportabili e cross-platform per **Google Antigravity** (**`codex-orchestrator`** con 9 tool MCP e **`opencode-orchestrator`** con 17 tool MCP, esteso con supporto headless a comandi slash `/review`, skill e plugin RPC via OpenCode v2 HTTP API) e la skill standalone **`/review`** ([`agy/skills/review/SKILL.md`](agy/skills/review/SKILL.md)), costruiti sulle interfacce ufficiali consentite dalla Sezione 6 dei [Termini di servizio di Antigravity](https://antigravity.google/terms/): server MCP locali `stdio` via `uv run --quiet` su `${PLUGIN_ROOT}`, skill operative, subagent proxy (`codex-worker` / `opencode-worker`), rule `AGENTS.md`, controllo di `provider/model#variant` (`#xhigh`), selezione modelli `free`, lavoro parallelo su Git worktree, `marketplace.json`, installer `install.py` (plugin + skill), guida `INSTALL.md` e raccolte di casi d'uso in [`agy/docs/`](agy/docs/review-skill.md). Entrambi i plugin passano `agy plugin validate --strict`, i test unitari `pytest` (7+11) e l'handshake MCP `stdio`.

### 23. colab e colab-colibri: Colab CLI, inferenza MoE (Qwen4-35B) e integrazione orchestratori (dicembre 2026)

[`colab/`](colab/README.md) è stato riscritto attorno a **`google-colab-cli`** nativo su Windows/macOS/Linux, `colab-mcp` e integrazioni *on-demand* per Antigravity, Codex e OpenCode. Il nuovo sotto-progetto [`colab/colab-colibri/`](colab/colab-colibri/README.md) automatizza la creazione di VM GPU Colab (`L4` con retry visibili e fallback automatico `T4 High-RAM`, oppure `-Attach` a VM aperta da browser), applica la patch cgroup Colab su `c/resource_plan.py`, include una **cache binaria CUDA locale attiva di default** (`.tar.xz` con verifica SHA-256 e riallineamento `mtime`, validata su `L4` in [`test-cache-cuda-l4.md`](colab/colab-colibri/test-cache-cuda-l4.md): `29 min 01 s` cold → `6 min 46 s` warm), compila e avvia **Colibri** (`Qwen4-35B-A3B GSQ-RCO IQ3_XXS`, contesto 256K) ed espone API OpenAI/Anthropic e Web UI tramite tunnel SSH privato resiliente (`--force` e protezione VM su errore). Completano il rilascio [`codex-router.example.json`](colab/colab-colibri/codex-router.example.json), `sync-codex-router` (PS1 + Bash), i preset `colab-colibri` in entrambi i plugin orchestratori di [`agy/`](agy/README.md) e il benchmark indipendente [`benchmark-qwen4-colibri.md`](colab/colab-colibri/benchmark-qwen4-colibri.md) (giudice **Astra 6.3 Medium**, `584/700`).

### 24. codex: plugin orchestratore per Codex con effort adattivo e apprendimento (dicembre 2026)

[`codex/codex-orchestrator/`](codex/codex-orchestrator/README.md) è il plugin nativo per **OpenAI Codex** nato dallo stesso bisogno dei plugin di [`agy/`](agy/README.md) — un modello più capace pianifica e verifica, modelli meno costosi eseguono — ma che orchestra direttamente i **subagenti nativi di Codex** con sei skill e un motore Node.js senza dipendenze né server MCP. Caratteristiche: quattro profili (**Adaptive** predefinito, Economy, Balanced, Performance), **effort adattivo** su otto livelli (GPT-6 Luna → GPT-6.2 Sol → GPT-6.3 Astra fino a `xhigh`, con `max` escluso per costo), **apprendimento** dagli esiti verificati con statistiche per ruolo, categoria, punteggio e rischio e storico locale e globale (una sola popolazione scelta tra `project`, `global` e `global_nearby`; costo atteso = worker + assistenza + recupero), **feedback diretto e implicito** (hook `UserPromptSubmit`, pesi che decadono, soddisfazione per modello), **agent loop H1/H2** ispirato a `Cord.md` e al paper [*Stop Wasting Your Tokens*](https://arxiv.org/abs/2510.26585) con budget di correzioni, tentativi ed eventi, **provider esterni** esclusi di default e ammessi fino al rischio 1 con autorizzazione esplicita, catalogo personale `provider/modello`, override globale e per progetto. Il pacchetto include il marketplace `orchestrator-local`, l'installer `install.mjs` (collaudato in un `CODEX_HOME` vuoto con `codex-cli 0.179.0`), il launcher CLI basato sui profili `-p` di Codex, test automatici e dieci guide in [`codex/codex-orchestrator/docs/`](codex/codex-orchestrator/docs/).

### 25. utilities: Herdr, Tailscale e controllo remoto degli agenti da mobile (dicembre 2026)

[`utilities/`](utilities/README.md) raccoglie tre guide operative (con segnaposto neutri, pronte per la pubblicazione online) per installare e integrare **Herdr** (`herdr-app 0.1.21`, `hc 0.1.23`, **Herdr Mobile**), **Tailscale** (`1.106.6`) e **OpenSSH Server** su **Windows 11 26H2** (build `26300.10253`). Include il workaround `winget install --id Microsoft.OpenSSH.Preview -e --override "ADDLOCAL=Server"` per l'errore di `Add-WindowsCapability`, il chiarimento che Tailscale SSH server non è supportato su Windows, la regola firewall limitata a `100.64.0.0/10`, la configurazione idempotente di `administrators_authorized_keys` con SID universali, il flusso `Add the key yourself` di Herdr Mobile, la gestione di shell multiple (`pwsh`, Git Bash, WSL), il caricamento lazy di Conda in PowerShell e uno scenario illustrativo completo di controllo remoto.

</details>

## Come Leggere

Percorso consigliato:

1. [README.md](README.md) — questa panoramica.
2. [`memory-tools/confronto-memory-tools.md`](memory-tools/confronto-memory-tools.md) — confronto completo e verdetti.
3. [`memory-tools/guida-integrazione-memory-tools.md`](memory-tools/guida-integrazione-memory-tools.md) — installazione, plugin, costi.
4. [`gbrain/guida-gbrain.md`](gbrain/guida-gbrain.md) — gbrain in produzione.
5. [`gbrain/guida-gbrain-postgres-e-dreamcycle.md`](gbrain/guida-gbrain-postgres-e-dreamcycle.md) — backend Postgres + dream cycle.
6. [`graphify/graphify-guida.md`](graphify/graphify-guida.md) — knowledge graph builder.
7. [`ai-tools/`](ai-tools/) — framework e skill per agenti + benchmark degli strumenti di conversione documenti.
8. [`book-to-skill/guida-book-to-skill.md`](book-to-skill/guida-book-to-skill.md) — convertire libri in skill per agenti.
9. [`llm_wiki/README.md`](llm_wiki/README.md) — wiki desktop auto-costruito per la KB didattica.
10. [`ai-diagrams/confronto_excalidraw_vs_drawio.md`](ai-diagrams/confronto_excalidraw_vs_drawio.md) — diagrammi con agenti AI (Excalidraw / draw.io / Excalimate).
11. [`markitdown/guida-markitdown.md`](markitdown/guida-markitdown.md) — documenti → markdown con OCR locale.
12. [`ocr-tools/paddle-ocr/README.md`](ocr-tools/paddle-ocr/README.md) — benchmark OCR locale (PaddleOCR + Ollama, vs MinerU).
13. [`ocr-tools/glm-ocr/README.md`](ocr-tools/glm-ocr/README.md) — benchmark OCR locale (GLM-OCR 1,1B via Ollama, vs MinerU).
14. [`ai-tools/confronto-strumenti-conversione-documenti.md`](ai-tools/confronto-strumenti-conversione-documenti.md) — **analisi comparativa dei 4 strumenti di conversione** (MinerU, markitdown, PaddleOCR, GLM-OCR): qualità, velocità, hardware, setup + raccomandazioni per 3 utenti tipo.
15. [`notebooklm-py/guida-notebooklm.md`](notebooklm-py/guida-notebooklm.md) — API/skill per NotebookLM (Gemini Notebook).
16. [`ai-io/come-leggono-i-documenti-gli-agenti.md`](ai-io/come-leggono-i-documenti-gli-agenti.md) — cornice teorica dell'**input documentale**: come un agente legge PDF, Office e formati non testuali.
17. [`ai-io/come-scrivono-i-documenti-gli-agenti.md`](ai-io/come-scrivono-i-documenti-gli-agenti.md) — cornice teorica dell'**output documentale** (duale): come un agente genera Markdown, Office, PDF ed e-book.
18. [`ai-io/come-vedono-le-immagini-gli-agenti.md`](ai-io/come-vedono-le-immagini-gli-agenti.md) — cornice teorica dell'**input visivo**: come un VLM vede le immagini e come portarne il contenuto nel contesto.
19. [`ai-io/come-recuperano-informazioni-web-gli-agenti.md`](ai-io/come-recuperano-informazioni-web-gli-agenti.md) — cornice teorica del **web retrieval**: fetch vs information retrieval, servizi specializzati, MCP, costi.
20. [`ai-io/come-generano-immagini-e-video-gli-agenti.md`](ai-io/come-generano-immagini-e-video-gli-agenti.md) — cornice teorica dell'**output multimediale**: autoregressivo vs diffusion, come l'agente invoca i modelli generativi.
21. [`wigolo/README.md`](wigolo/README.md) — test e benchmark di wigolo (web intelligence local-first a $0) con guida all'uso in Claude Code/OpenCode.
22. [`mcps/README.md`](mcps/README.md) — mcpctl: gestione centralizzata dei server MCP in opencode e Claude Code (peso in token, enable/disable).
23. [`ai-office/ai-presentations/README.md`](ai-office/ai-presentations/README.md) — panoramica comparativa degli strumenti per **presentazioni AI** (unPaper, frontend-slides, ChatGPT/Codex, OfficeCLI, dom-to-pptx, Marp) + flussi di lavoro consigliati.
24. [`pandoc/guida-pandoc-completa.md`](pandoc/guida-pandoc-completa.md) — pandoc, il convertitore universale di documenti, in ottica agenti AI.
25. [`voicebox/voicebox-cuda-install/README.md`](voicebox/voicebox-cuda-install/README.md) — installazione/riparazione del backend CUDA di Voicebox su Windows.
26. [`omniroute/README.md`](omniroute/README.md) — analisi di **OmniRoute** (AI gateway gratuito: 340 provider, zero-config, fallback automatico) + guida installazione Windows (con stop/restart del server) e integrazione con OpenCode, Claude Code, Codex CLI e Antigravity.
27. [`openrouter/README.md`](openrouter/README.md) — integrazione diretta con **OpenRouter** per Claude Code, OpenCode e Codex, inclusi modelli gratuiti e distinzione da OmniRoute.
28. [`playwright/README.md`](playwright/README.md) — automazione browser, installazione CLI/Python, skill per OpenCode e Codex, discovery e screenshot.
29. [`agy/README.md`](agy/README.md) — plugin orchestratori portatili per Antigravity (`codex-orchestrator` e `opencode-orchestrator`), skill `/review`, casi d'uso, interoperabilità ai sensi dei ToS e installazione assistita.
30. [`colab/README.md`](colab/README.md) e [`colab/colab-colibri/README.md`](colab/colab-colibri/README.md) — `google-colab-cli`, integrazioni on-demand per agenti e inferenza MoE (`Qwen4-35B-A3B`, 256K) su Colab con tunnel SSH privato per OpenCode, Claude Code, Codex (`codex-router`) e Antigravity.
31. [`codex/codex-orchestrator/README.md`](codex/codex-orchestrator/README.md) — plugin orchestratore per Codex: effort adattivo su otto livelli, apprendimento dagli esiti, feedback diretto e implicito, agent loop H1/H2, provider esterni, installazione assistita, Daily, Smart Delegation e guide operative.
32. [`utilities/README.md`](utilities/README.md) — **Herdr**, **Tailscale + OpenSSH Server** su Windows 11 e guida integrata per controllare dal cellulare gli agenti AI in esecuzione sul PC, con shell Windows (`pwsh`, Git Bash, WSL) e caricamento lazy di Conda.

## Limiti Noti

- **Playwright:** verificati runtime, browser, screenshot e un form locale senza autenticazione. Non sono stati eseguiti benchmark CLI/MCP, test CAPTCHA/MFA o collaudi di account personali; i dettagli sono in [`playwright/`](playwright/README.md).
- **Utilities (Herdr + Tailscale):** setup verificato su Windows 11 26H2 (build `26300.10253`) + Android (accesso alla Inbox confermato tramite Tailscale e `Microsoft.OpenSSH.Preview`). Le sezioni su macOS, Linux e iOS derivano dalla documentazione ufficiale; il collaudo fuori Wi-Fi in 4G/5G è documentato come passo finale in [`utilities/`](utilities/README.md).
- **gbrain, graphify, book-to-skill, llm_wiki, ai-diagrams (Excalidraw/draw.io/Excalimate), markitdown, ocr-tools/paddle-ocr, ocr-tools/glm-ocr, notebooklm-py (login, elenco e flusso chat), wigolo, unPaper, frontend-slides, OfficeCLI, dom-to-pptx, ChatGPT/Codex, pandoc, voicebox e mcpctl sono testati personalmente nel mio ambiente** — con ricette eseguite, artefatti reali (esempi, render, test) e comandi verificati su questa macchina. Gli altri tool di memoria del confronto (mem0, Graphiti, supermemory, Cognee, Letta, hindsight, claude-obsidian, TencentDB, OB1) sono invece analizzati sulla base della documentazione pubblica; le raccomandazioni si basano su feature dichiarate e benchmark pubblicati, non su test diretti. Per wigolo: benchmark su 5 query in una giornata da IP domestico — indicativo, non statistico; parità vs Tavily/Exa verificata solo sul piano `/search` free tier. Per ChatGPT/Codex: gli esperimenti sono relativi alle sessioni documentate nelle cartelle `chatgpt-work/` e `codex-slides/`, non a un benchmark sistematico.
- **Benchmark non confrontabili direttamente** tra tool diversi (LongMemEval vs LongMemEval**S** vs BEAM vs token-reduction di TencentDB). Sono indicativi, non definitivi. La sezione 9 del confronto esplicita fonti e tipo di validazione.
- **Setup specifico Windows 11** con Opencode Go + Zai. Per use case, OS o provider diversi le raccomandazioni potrebbero cambiare.
- Le guide privilegiano fonti primarie ma alcuni dettagli operativi (etichette esatte di campo, path di config) sono dedotti da ispezione del codice sorgente e marcati come *"non documentati"* dove è il caso.
- Il panorama evolve velocemente (es. mem0 aprile 2026, TencentDB giugno 2026): verificare eventuali aggiornamenti prima di decidere.
- **Fonti sull'archetipo coding vs agente autonomo**: le citazioni su context rot / context engineering / agenti long-horizon sono **verbatim e verificate** (HTTP 200) da fonti primarie Anthropic + arXiv 2307.03172. **Gap dichiarato:** i nomi di prodotto *OpenClaw* e *Hermes* non sono stati verificati con ricerca web indipendente; la loro collocazione come host dell'archetipo autonomo è tratta dalla **documentazione primaria di hindsight** (blog/sitemap ufficiali) e dalla sez. 3.10 del confronto (TencentDB), non da fonti terze. Dettaglio e URL nel confronto sez. 8.

## Riferimenti

### Tool confrontati
- [mem0](https://github.com/mem0ai/mem0) · [Graphiti](https://github.com/getzep/graphiti) · [supermemory](https://github.com/supermemoryai/supermemory) · [Cognee](https://github.com/topoteretes/cognee)
- [gbrain](https://github.com/garrytan/gbrain) · [Letta](https://github.com/letta-ai/letta) · [hindsight](https://github.com/vectorize-io/hindsight)
- [llm_wiki](https://github.com/nashsu/llm_wiki) · [claude-obsidian](https://github.com/AgriciDaniel/claude-obsidian) · [TencentDB Agent Memory](https://github.com/TencentCloud/TencentDB-Agent-Memory) · [OB1](https://github.com/NateBJones-Projects/OB1)

### Benchmark reference
- [mem0 memory-benchmarks](https://github.com/mem0ai/memory-benchmarks) · [Agent Memory Benchmark](https://agentmemorybenchmark.ai) · [MemoryBench (supermemory)](https://supermemory.ai/docs/memorybench/overview) · [LongMemEval](https://github.com/xiaowu0162/LongMemEval)

### Stack
- [OpenCode Go](https://opencode.ai/docs/go/) · [DeepSeek API](https://api-docs.deepseek.com/) · [Z.ai](https://z.ai/) · [OpenRouter](https://openrouter.ai/) · [Ollama](https://ollama.com/)

### Skill e framework
- [book-to-skill](https://github.com/virgiliojr94/book-to-skill) — virgiliojr94 · [Agent Skills standard](https://github.com/agentskills/agentskills) · [Python Crash Course (No Starch Press)](https://nostarch.com/python-crash-course-3rd-edition)

### Knowledge base e documenti
- [llm_wiki](https://github.com/nashsu/llm_wiki) — nash_su · [llm_wiki skill per agenti](https://github.com/nashsu/llm_wiki_skill)
- [markitdown (Microsoft)](https://github.com/microsoft/markitdown) · [plugin markitdown-ocr (PyPI)](https://pypi.org/project/markitdown-ocr/)

### Diagrammi con agenti AI
- [excalidraw-diagram-skill (coleam00)](https://github.com/coleam00/excalidraw-diagram-skill) · [excalidraw-mcp (ufficiale)](https://github.com/excalidraw/excalidraw-mcp) · [mcp_excalidraw (yctimlin)](https://github.com/yctimlin/mcp_excalidraw)
- [drawio-skill (Agents365-ai)](https://github.com/Agents365-ai/drawio-skill) · [drawio-mcp (jgraph)](https://github.com/jgraph/drawio-mcp)
- [Excalimate](https://github.com/excalimate/excalimate) · [draw.io desktop](https://github.com/jgraph/drawio-desktop/releases)

### Web retrieval per agenti
- [wigolo (KnockOutEZ)](https://github.com/KnockOutEZ/wigolo) — test diretto in [`wigolo/`](wigolo/README.md)
- [Firecrawl](https://firecrawl.dev) · [Tavily](https://tavily.com) · [Exa](https://exa.ai) · [Context7](https://context7.com) · [Jina Reader](https://jina.ai/reader/)

### Automazione browser
- [Playwright](https://playwright.dev/) · [CLI ufficiale con skill](https://github.com/microsoft/playwright-cli) · [Playwright Python](https://playwright.dev/python/docs/library) · [Playwright MCP](https://github.com/microsoft/playwright-mcp)

### Orchestrazione Antigravity
- [Google Antigravity Terms of Service](https://antigravity.google/terms/) · [Antigravity Build Plugins](https://antigravity.google/docs/build-plugins) · [`agy/`](agy/README.md)

### Orchestrazione in Codex
- [*Stop Wasting Your Tokens* (arXiv 2510.26585)](https://arxiv.org/abs/2510.26585) — sistemi multi-agente supervisionati, supervisione selettiva e riduzione del contesto · [Codex CLI](https://learn.chatgpt.com/docs/codex/cli) · [Codex Hooks](https://learn.chatgpt.com/docs/hooks) · [`codex/codex-orchestrator/`](codex/codex-orchestrator/README.md)

### Google Colab e inferenza MoE
- [google-colab-cli](https://github.com/googlecolab/google-colab-cli) · [Colibri (JustVugg)](https://github.com/JustVugg/colibri) · [codex-router](https://github.com/duolahypercho/codex-router) · [`colab/colab-colibri/`](colab/colab-colibri/README.md)

### Controllo remoto degli agenti (Herdr, Tailscale, OpenSSH)
- [Herdr](https://herdr.dev/) · [Herdr Mobile](https://herdr.dev/mobile/) · [herdr-core](https://herdr.dev/core/) · [herdrdev/herdr-app](https://github.com/herdrdev/herdr-app) · [herdrdev/herdr-core](https://github.com/herdrdev/herdr-core)
- [Tailscale](https://tailscale.com/) · [Tailscale SSH](https://tailscale.com/kb/1193/tailscale-ssh) · [PowerShell/Win32-OpenSSH](https://github.com/PowerShell/Win32-OpenSSH) · [`utilities/`](utilities/README.md)

### Fonti: coding agent vs agente autonomo
- [Lost in the Middle (Liu et al. 2023, arXiv)](https://arxiv.org/abs/2307.03172) — degradazione nei contesti lunghi
- [Effective context engineering for AI agents (Anthropic)](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) — definisce "context rot"; modello ibrido Claude Code; "agentic memory"
- [Best practices for Claude Code (Anthropic)](https://www.anthropic.com/engineering/claude-code-best-practices) — contesto che si riempie, CLAUDE.md conciso
- [Effective harnesses for long-running agents (Anthropic)](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents) — archetipo long-horizon
- [Harness design for long-running app dev (Anthropic)](https://www.anthropic.com/engineering/harness-design-long-running-apps) — "context anxiety", run di ore
- [README ufficiale di hindsight](https://github.com/vectorize-io/hindsight) — caso d'uso ideale dichiarato (agenti conversazionali + autonomi / AI employees)

## Conclusione

`AI Tools Lab` non cerca "il miglior tool" in assoluto. Cerca il tool giusto **per un profilo reale** (Windows, privacy, Opencode Go/Zai) sugli use case trattati (KB didattica, coding agent, libri come skill, documenti → markdown, diagrammi e video), con metodo trasparente e ricette verificabili. Il punto non è adottare tutto: è sapere perché si sceglie uno strumento invece di un altro.
