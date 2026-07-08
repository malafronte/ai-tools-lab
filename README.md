<div align="center">

# AI Tool Lab

Laboratorio personale di confronto, guide operative e ricette su strumenti di memoria/knowledge per agenti AI: memory layer, knowledge graph, synthesis engine e workflow di integrazione in Claude Code e OpenCode.

[![Memory tools](https://img.shields.io/badge/memory--tools-11%20confrontati-2563EB)](memory-tools/)
[![gbrain](https://img.shields.io/badge/gbrain-ricette%20%7C%20Postgres%20%7C%20dream-512BD4)](gbrain/)
[![graphify](https://img.shields.io/badge/graphify-KG%20builder-7C3AED)](ai-tools/graphify-guida.md)
[![Framework](https://img.shields.io/badge/frameworks-skills%20%7C%20gstack-0F766E)](ai-frameworks-and-skills/)
[![Platform](https://img.shields.io/badge/Windows-Claude%20Code%20%7C%20OpenCode-111827?logo=windows&logoColor=white)](#stack-di-riferimento)
[![License](https://img.shields.io/badge/license-MIT-16A34A)](LICENSE)

[Panoramica](#panoramica) ·
[Strumenti Trattati](#strumenti-trattati) ·
[Stack di Riferimento](#stack-di-riferimento) ·
[Documenti](#documenti) ·
[Come Leggere](#come-leggere) ·
[Limiti Noti](#limiti-noti)

</div>

---

## Panoramica

Questo repository non è un'applicazione. È un **laboratorio documentale** per orientarsi tra gli strumenti di **memoria e knowledge** per agenti AI: confronti allo stesso livello di dettaglio, guide operative passo-passo su Windows e **ricette** concrete (script PowerShell, schema pack, sync via Minions, export Obsidian) per mettere in produzione i tool scelti.

Il filo conduttore è duplice:

1. **Knowledge base didattica** — insegnamento di informatica alle superiori (import di PDF/slide/appunti, grafo di argomenti, interrogazione in linguaggio naturale).
2. **Memoria smart per coding agent** — progetti complessi con molte iterazioni e sessioni diverse: persistenza del contesto, recall automatico di decisioni passate, coesistenza tra più strumenti.

Tutto è calibrato su un setup **Windows 11** con due sottoscrizioni OpenAI-compatible (Opencode Go con DeepSeek, Zai con GLM) e privilegia strumenti **100% locali** e **client-side**.

## Perché Esiste

Nel panorama 2026 degli strumenti di memoria per agenti AI è facile perdersi: benchmark **non confrontabili** tra loro (LongMemEval vs BEAM vs token-reduction), integrazioni dichiarate "native" che in realtà sono solo cloud, plugin che si scoprono archiviati, licenze non-OSI spacciate per open source.

Questo laboratorio esiste per:

- confrontare gli strumenti **allo stesso livello di dettaglio**, con trasparenza metodologica sulle fonti dei benchmark;
- correggere affermazioni diffuse usando le **fonti primarie** (repo, docs, codice, tabelle ufficiali);
- fornire **ricette operative** concrete per Windows, non solo raccomandazioni astratte;
- tenere separati i due use case (didattica vs coding) e i relativi vincitori;
- giudicare ogni tool sul **fit con il profilo reale** (singolo PC Windows, privacy, provider Opencode Go/Zai), non sul punteggio grezzo.

Le raccomandazioni non sono dogma: sono argomentate e dichiarano sempre **per quale profilo** valgono.

## Strumenti Trattati

Un confronto omogeneo di **11 tool**, ordinati per star:

| Tool | Tipo | Note chiave |
| --- | --- | --- |
| **mem0** | Memory layer | LongMemEval 94.8; MCP solo cloud; DeepSeek nativo |
| **Graphiti** | Temporal KG | Bi-temporal tracking unico; richiede Neo4j |
| **supermemory** | Memory + profiles | Self-hosted castrato (no MCP, no connettori) |
| **Cognee** | KG memory | Tutto su Postgres+pgvector; paper + BEAM |
| **gbrain** | Brain + synthesis | `think` + dream cycle; PGLite single-writer |
| **Letta** (MemGPT) | Stateful agents | zAI raccomandato; overkill per i due use case |
| **hindsight** | Biomimetic memory | Provider opencode-go/zai nativi; plugin auto-capture |
| **llm_wiki** | Desktop wiki builder | Migliore per KB didattica; GPL v3 |
| **claude-obsidian** | Obsidian + skills | 15 skill CC; methodology modes |
| **TencentDB Agent Memory** | Layered + symbolic | Mermaid offload; host lock-in OpenClaw/Hermes |
| **OB1** | Infrastructure layer | FSL-1.1 (non vera OSS); Supabase |

Dettaglio e verdetti in [`memory-tools/confronto-memory-tools.md`](memory-tools/confronto-memory-tools.md).

## Stack di Riferimento

Setup di riferimento per tutte le guide operative:

| Sottoscrizione | Endpoint | Modello |
| --- | --- | --- |
| Opencode Go | `https://opencode.ai/zen/go/v1` | `deepseek-v4-flash` |
| Zai (GLM) | `https://api.z.ai/api/coding/paas/v4` | `glm-5.2` / `glm-4.5-flash` |

Entrambi sono **OpenAI-compatible**. Le guide preferiscono strumenti 100% locali (PGLite, pg0, SQLite, Ollama per gli embedding) e integrazioni client-side; ricorrono ai tool server-side (WebSearch/Reader) solo se esplicitamente richiesto. Per l'estrazione LLM in background (daemon di memoria, dream cycle) si raccomanda **DeepSeek diretto** (`api.deepseek.com`) e **non** l'endpoint Opencode Go, soggetto a throttle sui burst.

## Documenti

### Memory & knowledge tools

| Documento | Scopo |
| --- | --- |
| [`memory-tools/confronto-memory-tools.md`](memory-tools/confronto-memory-tools.md) | Confronto omogeneo di 11 tool (tabelle, dettagli, verdetti) |
| [`memory-tools/guida-integrazione-memory-tools.md`](memory-tools/guida-integrazione-memory-tools.md) | Guida operativa: mem0/hindsight in CC/OpenCode, llm_wiki su Windows, coesistenza con gbrain, costi, TencentDB |

### gbrain — ricette e guide

| Documento | Scopo |
| --- | --- |
| [`gbrain/guida-gbrain.md`](gbrain/guida-gbrain.md) | Guida principale a gbrain |
| [`gbrain/guida-gbrain-postgres-e-dreamcycle.md`](gbrain/guida-gbrain-postgres-e-dreamcycle.md) | Backend Postgres Docker + dream cycle (multi-writer, no lock) |
| [`gbrain/g-brain-recipes/`](gbrain/g-brain-recipes/) | Ricette pronte: backup-restore, llm-wiki-index, minions sync, obsidian-vault-export, schema-pack-didattica |
| [`gbrain/gbrain-scripts/`](gbrain/gbrain-scripts/) | Script PowerShell + docker-compose per il dream cycle |

### graphify e framework/skills

| Documento | Scopo |
| --- | --- |
| [`ai-tools/graphify-guida.md`](ai-tools/graphify-guida.md) | Guida a graphify (knowledge graph builder) |
| [`ai-frameworks-and-skills/confronto-gstack-agent-skills-gsd.md`](ai-frameworks-and-skills/confronto-gstack-agent-skills-gsd.md) | Confronto gstack / agent-skills / GSD |
| [`ai-frameworks-and-skills/guida-gstack.md`](ai-frameworks-and-skills/guida-gstack.md) | Guida a gstack (browse/scrape client-side) |

## Quick Start Didattico

Percorso consigliato per orientarsi:

1. Leggere la **premessa metodologica** e la **tabella sintetica** in [`memory-tools/confronto-memory-tools.md`](memory-tools/confronto-memory-tools.md).
2. Scegliere l'use case: **KB didattica** (verdetto §4) o **memoria coding agent** (verdetto §5).
3. Per l'operatività concreto passare a [`memory-tools/guida-integrazione-memory-tools.md`](memory-tools/guida-integrazione-memory-tools.md): installazione su Windows, plugin, costi stimati.
4. Per gbrain: partire da [`gbrain/guida-gbrain.md`](gbrain/guida-gbrain.md), poi le ricette in [`gbrain/g-brain-recipes/`](gbrain/g-brain-recipes/).

## Struttura

```text
.
├── memory-tools/                # Confronto 11 tool + guida integrazione operativa
├── gbrain/
│   ├── guida-gbrain.md           # Guida principale
│   ├── guida-gbrain-postgres-e-dreamcycle.md
│   ├── g-brain-recipes/          # Ricette PowerShell + README per ricetta
│   └── gbrain-scripts/           # Script dream + docker-compose
├── ai-tools/
│   └── graphify-guida.md         # Guida a graphify
├── ai-frameworks-and-skills/    # Confronto e guide su framework/skill
├── .gitignore                    # Ignora graphify-out/, secrets, settings.local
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

</details>

## Come Leggere

Percorso consigliato:

1. [README.md](README.md) — questa panoramica.
2. [`memory-tools/confronto-memory-tools.md`](memory-tools/confronto-memory-tools.md) — confronto completo e verdetti.
3. [`memory-tools/guida-integrazione-memory-tools.md`](memory-tools/guida-integrazione-memory-tools.md) — installazione, plugin, costi.
4. [`gbrain/guida-gbrain.md`](gbrain/guida-gbrain.md) — gbrain in produzione.
5. [`gbrain/guida-gbrain-postgres-e-dreamcycle.md`](gbrain/guida-gbrain-postgres-e-dreamcycle.md) — backend Postgres + dream cycle.
6. [`ai-tools/graphify-guida.md`](ai-tools/graphify-guida.md) — knowledge graph builder.
7. [`ai-frameworks-and-skills/`](ai-frameworks-and-skills/) — framework e skill per agenti.

## Limiti Noti

- **Solo gbrain è testato personalmente nel mio ambiente.** Gli altri 10 tool sono analizzati sulla base della documentazione pubblica; le raccomandazioni si basano su feature dichiarate e benchmark pubblicati, non su test diretti.
- **Benchmark non confrontabili direttamente** tra tool diversi (LongMemEval vs LongMemEval**S** vs BEAM vs token-reduction di TencentDB). Sono indicativi, non definitivi. La sezione 9 del confronto esplicita fonti e tipo di validazione.
- **Setup specifico Windows 11** con Opencode Go + Zai. Per use case, OS o provider diversi le raccomandazioni potrebbero cambiare.
- Le guide privilegiano fonti primarie ma alcuni dettagli operativi (etichette esatte di campo, path di config) sono dedotti da ispezione del codice sorgente e marcati come *"non documentati"* dove è il caso.
- Il panorama evolve velocemente (es. mem0 aprile 2026, TencentDB giugno 2026): verificare eventuali aggiornamenti prima di decidere.

## Riferimenti

### Tool confrontati
- [mem0](https://github.com/mem0ai/mem0) · [Graphiti](https://github.com/getzep/graphiti) · [supermemory](https://github.com/supermemoryai/supermemory) · [Cognee](https://github.com/topoteretes/cognee)
- [gbrain](https://github.com/garrytan/gbrain) · [Letta](https://github.com/letta-ai/letta) · [hindsight](https://github.com/vectorize-io/hindsight)
- [llm_wiki](https://github.com/nashsu/llm_wiki) · [claude-obsidian](https://github.com/AgriciDaniel/claude-obsidian) · [TencentDB Agent Memory](https://github.com/TencentCloud/TencentDB-Agent-Memory) · [OB1](https://github.com/NateBJones-Projects/OB1)

### Benchmark reference
- [mem0 memory-benchmarks](https://github.com/mem0ai/memory-benchmarks) · [Agent Memory Benchmark](https://agentmemorybenchmark.ai) · [MemoryBench (supermemory)](https://supermemory.ai/docs/memorybench/overview) · [LongMemEval](https://github.com/xiaowu0162/LongMemEval)

### Stack
- [OpenCode Go](https://opencode.ai/docs/go/) · [DeepSeek API](https://api-docs.deepseek.com/) · [Z.ai](https://z.ai/) · [Ollama](https://ollama.com/)

## Conclusione

`AI Tool Lab` non cerca "il miglior tool" in assoluto. Cerca il tool giusto **per un profilo reale** (Windows, privacy, Opencode Go/Zai) su due use case distinti (KB didattica + coding agent), con metodo trasparente e ricette verificabili. Il punto non è adottare tutto: è sapere perché si sceglie uno strumento invece di un altro.
</parameter>