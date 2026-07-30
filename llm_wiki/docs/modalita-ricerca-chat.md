# Modalità di ricerca nella chat di LLM Wiki

> Documentazione basata sull'analisi del codice sorgente del backend Rust (`src-tauri/src/agent/`)
> e del frontend React (`src/`) del repository <https://github.com/nashsu/llm_wiki>.

---

## Indice

1. [Architettura: come funziona la chat](#1-architettura-come-funziona-la-chat)
2. [I due selettori ortogonali](#2-i-due-selettori-ortogonali)
3. [L'LLM viene sempre invocato](#3illlm-viene-sempre-invocato)
4. [Modalità di retrieval](#4-modalità-di-retrieval)
   - [4.1 Standard retrieval](#41-standard-retrieval)
   - [4.2 Smart retrieval](#42-smart-retrieval)
   - [4.3 Raw sources only (Faithful)](#43-raw-sources-only-faithful)
5. [Livelli di qualità](#5-livelli-di-qualità-fast--standard--deep)
   - [5.1 Fast](#51-fast)
   - [5.2 Standard](#52-standard-default)
   - [5.3 Deep](#53-deep)
6. [Tabelle complete dei budget](#6-tabelle-complete-dei-budget)
7. [Ricerca semantica vettoriale](#7-ricerca-semantica-vettoriale)
8. [Gli strumenti dell'Agent](#8-gli-strumenti-dellagent)
9. [Il ciclo iterativo dell'Agent](#9-il-ciclo-iterativo-dellagent)
10. [Esempi pratici](#10-esempi-pratici)
11. [Combinazioni consigliate](#11-combinazioni-consigliate)

---

## 1. Architettura: come funziona la chat

Quando scrivi una domanda nella chat, **non** viene fatto un semplice "cerca nel database e mostra i risultati". LLM Wiki usa un **Agent runtime** scritto in Rust (`src-tauri/src/agent/runtime.rs`) che orchestri un ciclo di strumenti (tool loop):

```
  ┌─────────────────────────────────────────────────────────┐
  │                    QUERY DELL'UTENTE                     │
  └──────────────────────────┬──────────────────────────────┘
                             │
                             ▼
              ┌──────────────────────────┐
              │   AgentRuntime avvia     │
              │   il tool loop           │
              └────────────┬─────────────┘
                           │
          ┌────────────────┼────────────────┐
          │                │                │
          ▼                ▼                ▼
   ┌──────────┐    ┌────────────┐   ┌───────────────┐
   │ LLM      │───▶│ Strumento  │──▶│ Osservazione  │
   │ decide   │    │ (tool call)│   │ (risultato)   │
   │ cosa     │    └────────────┘   └───────┬───────┘
   │ cercare  │                             │
   └──────────┘                             │
          ▲                                  │
          │     l'LLM valuta: ho abbastanza? │
          └──────────────────────────────────┘
                             │ NO → nuovo tool call
                             │ SI → genera risposta
                             ▼
              ┌──────────────────────────┐
              │   RISPOSTA CON CITAZIONI  │
              │   [1], [2], [3]           │
              └──────────────────────────┘
```

Il ciclo si ripete finché l'LLM non decide di avere abbastanza evidenza per rispondere, oppure finché non raggiunge il **budget di iterazioni** impostato dal livello di qualità scelto.

---

## 2. I due selettori ortogonali

L'interfaccia della chat offre **due selettori indipendenti**. Ogni richiesta invia entrambi i valori al backend:

```
ChatAgentMode:        "fast" | "standard" | "deep"       → livello di qualità
ChatRetrievalMode:    "standard" | "smart" | "faithful"   → strategia di retrieval
```

Nel codice Rust (`src-tauri/src/agent/types.rs`):

```rust
pub enum AgentMode { Fast, Standard, Deep, LocalFirst }
pub enum AgentRetrievalMode { Standard, Smart, Faithful }
```

| Selettore | Cosa controlla | Domanda che risponde a |
|---|---|---|
| **Modalità di retrieval** | **Quali strumenti** l'agent può usare e **come** cerca | "Da dove attingo le informazioni?" |
| **Livello di qualità** | **Quante iterazioni** e **quanto contesto** raccogliere | "Quanto a fondo devo cercare?" |

Essendo ortogonali, puoi combinare qualsiasi modalità con qualsiasi livello (es. Smart + Deep, oppure Faithful + Fast).

---

## 3. L'LLM viene sempre invocato

**In ogni configurazione, l'LLM viene invocato** per generare la risposta finale. Non esiste una modalità "solo ricerca, senza LLM".

L'LLM viene invocato in **ogni iterazione** del tool loop. In una sessione Deep + Smart, l'LLM può essere chiamato **10-20 volte** prima di produrre la risposta finale.

L'**unico caso** in cui l'LLM non viene invocato è se **non hai configurato nessun LLM** nelle impostazioni — in quel caso il sistema va in modalità degradata e restituisce solo la concatenazione grezza dei risultati degli strumenti, senza elaborazione.

Anche la modalità **Raw sources only** invoca l'LLM: semplicemente gli passa **solo** estratti dei documenti originali, vietandogli di usare le pagine wiki generate o il grafo delle relazioni.

---

## 4. Modalità di retrieval

### 4.1 Standard retrieval

**Etichetta UI**: "standard retrieval"
**Valore enum**: `AgentRetrievalMode::Standard`
**Default**: sì

#### Cosa fa

Il model planner (o l'agent loop) decide quali strumenti chiamare in **un singolo passaggio di deliberazione**. Tutti gli strumenti di ricerca sono disponibili:

- `wiki.search` — ricerca nelle pagine wiki generate
- `source.search` — ricerca nei documenti originali (`raw/sources/`)
- `graph.search` — attraversamento del grafo delle relazioni
- `web.search` — ricerca web (se configurato: Tavily, SerpApi, SearXNG)
- `anytxt.search` — ricerca full-text su AnyTXT (se abilitato)

#### Caratteristiche

- Firma di dedup: **JSON canonico esatto** (le query devono essere identiche carattere per carattero per essere considerate duplicati)
- Nessun ciclo iterativo esplicito — l'agent pianifica e poi esegue
- Comportamento conservativo e prevedibile

#### Quando usarla

Domande dirette in cui sai approssimativamente cosa cerchi. È la modalità più rapida e prevedibile.

---

### 4.2 Smart retrieval

**Etichetta UI**: "smart retrieval"
**Valore enum**: `AgentRetrievalMode::Smart`

#### Cosa fa

Attiva un **ciclo iterativo di evidenza**. L'LLM cerca, valuta cosa manca, fa una nuova ricerca mirata, ripete finché ha abbastanza prove — oppure finché le guardie di sicurezza lo fermano.

Il prompt di sistema iniettato per Smart mode (`build_agent_loop_system`, `runtime.rs:2916-2920`):

> *"Tratta il retrieval come un ciclo di evidenza limitato: dopo ogni osservazione, identifica solo l'evidenza irrisolta mancante, poi emetti una ricerca rivista concisa o rispondi. Preferisci leggere/seguire le pagine già scoperte prima di ampliare la query. Non ripetere query equivalenti. Fermati appena l'evidenza disponibile supporta una risposta con citazioni."*

#### Due guardie di sicurezza

**1. No-progress guard**

Se **2 ricerche consecutive** non aggiungono nuove evidenze (`consecutive_no_gain_retrievals >= 2`), il runtime forza `force_final_next = true` e l'LLM **deve** rispondere con quello che ha.

```
Iterazione 1: wiki.search("transformer attention")  → 5 pagine trovate ✅
Iterazione 2: wiki.search("attention mechanism")     → stesse 5 pagine, nessuna nuova ❌
Iterazione 3: wiki.search("self-attention QKV")      → stesse 5 pagine, nessuna nuova ❌
              → consecutive_no_gain = 2 → force_final_next = true
              → LLM deve rispondere ora
```

**2. Query dedup normalizzata**

A differenza di Standard (che usa JSON canonico esatto), Smart **normalizza** le query prima di confrontarle:
- Conversione in minuscolo
- Split su spazi e punteggiatura
- Confronto dei token risultanti

Questo significa che `"Transformer Architecture"` e `"transformer architecture"` vengono riconosciuti come la stessa ricerca e la seconda viene **scartata come duplicato**.

L'evidenza viene contata per **coppie uniche** `(kind, path)` — ad esempio `(wiki, wiki/concepts/self-attention.md)` conta come 1, indipendentemente da quante volte viene trovata.

#### Quando usarla

Domande complesse che richiedono connect-the-dots tra più pagine. L'agent itera per colmare le lacune di evidenza una alla volta.

---

### 4.3 Raw sources only (Faithful)

**Etichetta UI**: "raw sources only"
**Valore enum**: `AgentRetrievalMode::Faithful`

#### Cosa fa

La modalità più restrittiva. Risponde **esclusivamente** dal testo dei documenti originali (`raw/sources/`), ignorando completamente le pagine wiki generate dall'LLM.

#### Restrizioni implementate nel codice

**1. Solo `source.search` è permesso**

Il controllo dei permessi (`require_tool_permission`, `runtime.rs:3524-3533`) blocca tutti gli altri strumenti:

```rust
if request.retrieval_mode == AgentRetrievalMode::Faithful
    && matches!(tool, "wiki.search" | "wiki.read_page"
                     | "graph.search" | "web.search" | "anytxt.search")
{
    return Err("{tool} is unavailable in faithful-source mode; use source.search");
}
```

**2. Strumenti web e AnyTXT disattivati**

Vengono rimossi dal set di strumenti disponibili prima ancora che il ciclo inizi.

**3. Contesto di progetto rimosso**

```rust
if retrieval_mode == AgentRetrievalMode::Faithful {
    project.overview = None;   // overview.md è conoscenza generata dall'LLM
    project.schema = None;     // schema.md può contenere descrizioni di dominio
}
```

Né il sommario globale né le regole strutturali vengono passati all'LLM — solo testo grezzo dalle fonti.

**4. Ricerca forzata all'inizio**

Una `source.search` viene eseguita **automaticamente** prima che l'agent decida qualsiasi cosa, per garantire che ci sia sempre materiale grezzo disponibile.

**5. Prompt di sistema rigoroso**

> *"Rispondi solo da estratti di fonti grezze restituiti da source.search o file sorgente allegati. Mantieni le citazioni testuali esatte e cita il percorso della fonte accanto a ogni citazione o claim fattuale. Le pagine wiki generate, il contesto del grafo, i risultati web, i risultati AnyTXT e la conoscenza di background non supportata NON sono evidenza in questa modalità."*

#### Quando usarla

- Serve una **citazione esatta** dal documento originale
- Vuoi verificare un fatto senza l'interpretazione/rielaborazione dell'LLM
- Contesti legali, accademici o di compliance dove solo la fonte originale conta

#### Esempio

```
Domanda: "Qual è l'esatto numero di parametri di GPT-3?"

Standard/Smart → legge wiki/entities/gpt-3.md (riassunto LLM)
                → "circa 175 miliardi di parametri"

Raw sources    → legge direttamente raw/sources/gpt-3-paper.pdf
                → "175 billion parameters (Table 2.1, Section 2)"
                → cita il percorso del file e la sezione
```

> **Nota importante**: in modalità Raw sources only, la **ricerca semantica vettoriale non ha effetto**, perché `wiki.search` (l'unico strumento che usa gli embedding) è bloccato. Si usa solo `source.search`, che fa ricerca tokenizzata.

---

## 5. Livelli di qualità (Fast / Standard / Deep)

I livelli di qualità controllano il **budget di iterazioni** dell'agent loop e **quanto in profondità** va la raccolta di evidenza. Sono definiti in `agent_loop_iteration_budget` e `agent_loop_retrieval_budget` (`runtime.rs`).

### 5.1 Fast

**Valore enum**: `AgentMode::Fast`

#### Caratteristiche

- **Salta il model planner** (`should_plan_tools_with_model` restituisce `false`)
- Vocabolario minimo: 4 iterazioni dell'agent (8 con skills)
- Budget retrieval più basso
- **Latenza minima**, costo minore

#### Cosa significa "salta il planner"

In Standard e Deep, prima del ciclo agent c'è una **chiamata LLM preliminare** (`plan_tools_with_model`) che decide la strategia di ricerca. Fast salta questo passo e va diretto al recupero, risparmiando tempo e token.

#### Quando usarlo

Domande semplici dove sai che la risposta è in una pagina specifica. Es. "Cos'è il self-attention?"

---

### 5.2 Standard (default)

**Valore enum**: `AgentMode::Standard`

#### Caratteristiche

- Usa il model planner per decidere la strategia
- 8 iterazioni dell'agent (16 con skills)
- Budget retrieval bilanciato
- Equilibrio tra qualità e velocità

#### Quando usarlo

La maggior parte delle domande. È il default per un motivo.

---

### 5.3 Deep

**Valore enum**: `AgentMode::Deep`

#### Caratteristiche

Amplia automaticamente la raccolta di evidenza su **tutte le fonti disponibili**:

| Azione automatica | Dettaglio |
|---|---|
| `source.search` | Eseguita sempre, oltre alla normale `wiki.search` |
| `web.search` | Eseguita se il provider web è configurato |
| `anytxt.search` | Eseguita se AnyTXT è abilitato |
| Lettura pagine wiki complete | Fino a **2 pagine intere** (2000 caratteri ciascuna) per grounding più profondo |
| Eventi `deep_research.run` | Emetti nel flusso per tracciare l'attività |

12 iterazioni dell'agent (20 con skills) — il budget più alto.

#### Corrispondenza con l'API

Il README conferma per l'endpoint `POST /api/v1/projects/{id}/chat`:

> *"`mode: "deep"` broadens evidence collection"*

#### Quando usarlo

Domande ampie che richiedono sintesi da più fonti. Es. "Quali sono le differenze architetturali tra BERT, GPT-3 e T5 e quali sono i loro trade-off?"

---

## 6. Tabelle complete dei budget

### Iterazioni dell'agent loop

| Livello | Iterazioni base | Con skills attive |
|---|---|---|
| **Fast** | 4 | 8 |
| **Standard** | 8 | 16 |
| **Deep** | 12 | 20 |

### Ricerche permesse (retrieval budget)

Il numero massimo di tool call di ricerca nell'agent loop:

| Retrieval mode | Fast | Standard | Deep |
|---|---|---|---|
| **Standard** | 2 | 4 | 8 |
| **Smart** | 3 | 4 | 6 |
| **Faithful** | 2 | 3 | 5 |

> Le skills attive aggiungono **+4** al budget retrieval base (`runtime.rs:2838-2839`).

### Token strutturati massimi

| Livello | Max token output |
|---|---|
| Fast | 8.192 |
| Standard | 8.192 |
| Deep | 8.192 (16.384 con skills) |

---

## 7. Ricerca semantica vettoriale

La ricerca semantica (vector search) è **un'impostazione globale** nelle Settings, non un selettore della chat. È **ortogonale** sia alla modalità di retrieval che al livello di qualità.

### Cosa controlla

Influenza **solo** lo strumento `wiki.search`. Quando abilitata, `wiki.search` esegue **retrieval ibrido**:

```
wiki.search(query)
    │
    ├── Phase 1: Tokenized search (sempre)
    │   splitting parole + stop words removal + titolo bonus (+10)
    │
    ├── Phase 1.5: Vector semantic search (se abilitata)
    │   cosine similarity su LanceDB
    │   trova pagine semanticamente correlate anche senza parole in comune
    │
    └── Phase 2: Graph expansion (sempre)
        2-hop traversal con 4-signal relevance model
```

I risultati delle tre fasi vengono **fusi**: le pagine che appaiono in più fasi ricevono un boost di punteggio.

### Abilitata vs disabilitata

| | Disabilitata | Abilitata |
|---|---|---|
| `wiki.search` usa | Tokenizzata + grafo | Tokenizzata + vettoriale + grafo |
| Recall (benchmark README) | 58,2% | 71,4% |
| Trova sinonimi | No | Sì |
| Costo aggiuntivo | Nessuno | Embedding API (gratis con Gemini free tier) |
| Latenza aggiuntiva | Nessuna | Minima (LanceDB è embedded in Rust) |

### Dove NON ha effetto

La ricerca semantica **non ha alcun effetto** in questi casi:

- **Raw sources only** — `wiki.search` è bloccato, si usa solo `source.search` (che non usa embedding)
- Quando il modello di embedding non è configurato o non raggiungibile

### Risultati restituiti e evento intermedio in chat

Quando l'agent esegue `wiki.search`, lo strumento restituisce un riepilogo che in Smart mode viene **mostrato come evento intermedio** nella chat. Esempio reale:

```
5 result(s), 5 new, mode=hybrid, tokenHits=31, vectorHits=10, graphHits=1
```

#### Significato di ogni campo

| Campo | Significato |
|---|---|
| **`5 result(s)`** | Numero di pagine wiki uniche restituite dopo aver fuso e de-duplicato tutte le fasi di ricerca |
| **`5 new`** | Tutte e 5 sono **evidenza nuova** — non erano state trovate nelle iterazioni precedenti del ciclo Smart. Questo valore alimenta la **no-progress guard**: se fosse `0 new` per 2 ricerche consecutive, l'agent verrebbe forzato a rispondere |
| **`mode=hybrid`** | La ricerca ha combinato tokenizzata + vettoriale + grafo. Se vector search fosse disabilitata, mostrerebbe una modalità diversa (es. `tokenized`) |
| **`tokenHits=31`** | La fase tokenizzata ha trovato **31 occorrenze** di parole chiave (non pagine — match multipli nella stessa pagina si sommano). 31 hit su 5 pagine = in media ~6 match per pagina |
| **`vectorHits=10`** | La fase vettoriale (cosine similarity su LanceDB) ha trovato **10 pagine** semanticamente simili sopra la soglia. Di queste, alcune coincidono con quelle tokenizzate (e ricevono boost di punteggio), altre sono scoperte nuove |
| **`graphHits=1`** | L'espansione del grafo (2-hop, 4-signal model) ha trovato **1 pagina aggiuntiva** collegata via wikilink o source overlap, non trovata dalle altre due fasi |

#### Flusso interno di quella singola chiamata

```
wiki.search("query")
│
├── Phase 1 (tokenizzata):     31 keyword hits  ─┐
├── Phase 1.5 (vettoriale):    10 pagine simili  ─┼── merge + dedup ──▶ 5 pagine uniche
└── Phase 2 (grafo):            1 pagina via link ─┘                     (tutte nuove)
```

Il fatto che `vectorHits=10` sia maggiore di `5 result(s)` significa che molte delle pagine trovate semanticamente coincidevano con quelle già trovate dalla ricerca tokenizzata (overlap = boost di punteggio), e solo alcune sono sopravvissute alla fusione finale.

#### Connessione con la no-progress guard di Smart mode

Il campo `new` è il segnale più importante per il ciclo iterativo:

```
Iterazione 1: wiki.search(...) → "5 result(s), 5 new"  → consecutive_no_gain = 0 ✅
Iterazione 2: wiki.search(...) → "3 result(s), 0 new"  → consecutive_no_gain = 1 ⚠️
Iterazione 3: wiki.search(...) → "2 result(s), 0 new"  → consecutive_no_gain = 2 🛑
              → force_final_next = true → LLM deve rispondere con l'evidenza disponibile
```

### Cosa succede senza ricerca semantica

Senza vector search, `wiki.search` usa **solo** ricerca tokenizzata + espansione grafo (salta la Phase 1.5). L'app continua a funzionare normalmente: l'LLM viene invocato, l'agent loop gira, gli strumenti si attivano.

| Aspetto | Vector search OFF | Vector search ON |
|---|---|---|
| Match per **parole esatte** | ✅ | ✅ |
| Match per **sinonimi / parafrasi** | ❌ | ✅ |
| Recall complessivo | 58,2% | 71,4% |
| Embedding salvati in LanceDB | No | Sì |

#### Esempio pratico

```
Query: "come fa il modello a concentrarsi sulle parole importanti?"

OFF: ricerca tokenizzata non trova nulla — nessuna pagina contiene quelle parole.
     L'agent deve riformulare la query (in Smart mode) o rispondere "non ho trovato info".

ON:  cosine similarity trova wiki/concepts/self-attention.md anche se non
     condivide nessuna parola con la query.
```

#### Compensazione parziale in Smart mode

In modalità **Smart**, l'LLM può compensare parzialmente l'assenza di vector search: dopo aver visto risultati scarsi, riformula la query usando sinonimi o termini tecnici. Ma questo richiede **più iterazioni** (più chiamate LLM, più lento) ed è **meno affidabile** — dipende dalla capacità del modello di indovinare i termini giusti.

### Prestazioni: la ricerca semantica rallenta le query?

Un timore comune è che la vector search renda le query più lente. In realtà il costo è **trascurabile a query time** e significativo **solo al reindex**:

| Fase | Con vector search | Senza | Impatto |
|---|---|---|---|
| **Ingest / reindex** | Lento: N chiamate API embedding in sequenza (una per pagina) | Istantaneo | **Significativo** |
| **Query in chat** | +1 chiamata embedding per la query (~100–300ms Gemini, ~1–2s Ollama locale) + ricerca ANN in LanceDB (millisecondi) | Istantaneo | **Marginale** |

Su una risposta LLM che impiega già 3–10 secondi, aggiungere 200ms per l'embedding della query è impercettibile. Il costo reale lo si paga **una sola volta** al reindex, non ad ogni domanda.

---

## 8. Gli strumenti dell'Agent

L'Agent runtime ha a disposizione questi strumenti. La disponibilità dipende dalla modalità di retrieval:

| Strumento | Cosa fa | Standard | Smart | Faithful |
|---|---|---|---|---|
| `wiki.search` | Ricerca ibrida nelle pagine wiki generate | ✅ | ✅ | ❌ bloccato |
| `wiki.read_page` | Legge una pagina wiki completa | ✅ | ✅ | ❌ bloccato |
| `source.search` | Ricerca tokenizzata nei documenti originali | ✅ | ✅ | ✅ (unico permesso) |
| `graph.search` | Attraversamento grafo con 4-signal model | ✅ | ✅ | ❌ bloccato |
| `web.search` | Ricerca web (Tavily/SerpApi/SearXNG) | ✅ se configurato | ✅ se configurato | ❌ disattivato |
| `anytxt.search` | Ricerca full-text su AnyTXT | ✅ se abilitato | ✅ se abilitato | ❌ disattivato |

### Modello di rilevanza a 4 segnali (per graph.search e wiki.search)

| Segnale | Peso | Cosa misura |
|---|---|---|
| Source overlap | x4.0 | Pagine derivate dallo stesso documento (`sources[]` nel frontmatter) |
| Direct link | x3.0 | Pagine collegate da `[[wikilink]]` |
| Adamic-Adar | x1.5 | Pagine con vicini comuni (più rari = segnale più forte) |
| Type affinity | x1.0 | Bonus per pagine dello stesso tipo |

---

## 9. Il ciclo iterativo dell'Agent

L'agent loop (`run_agent_loop`, `runtime.rs:1800-1816`) è il cuore del sistema di chat. Ecco il flusso dettagliato:

```
START
  │
  ▼
┌─────────────────────────────────┐
│ 1. Assembla contesto iniziale   │
│    - purpose.md                 │
│    - index.md                   │
│    - overview.md (se non Faithful)│
│    - schema.md (se non Faithful) │
│    - system prompt (varia per   │
│      modalità retrieval)        │
└───────────────┬─────────────────┘
                │
                ▼
┌─────────────────────────────────┐
│ 2. (Deep only) Pre-retrieval    │
│    automatico:                  │
│    - wiki.search                │
│    - source.search              │
│    - web.search (se configurato)│
│    - anytxt.search (se abilitato)│
└───────────────┬─────────────────┘
                │
                ▼
┌─────────────────────────────────┐
│ 3. Invia contesto + query       │
│    all'LLM                      │
└───────────────┬─────────────────┘
                │
                ▼
        ┌──────────────┐
        │ LLM decide:  │
        │ tool call o  │
        │ risposta?    │
        └──────┬───────┘
               │
      ┌────────┴────────┐
      │                 │
      ▼ tool call       ▼ risposta
┌───────────┐   ┌───────────────────┐
│ 4. Esegui │   │ 7. Restituisci    │
│ il tool   │   │    risposta con   │
│ (search,  │   │    citazioni      │
│ read, …)  │   │    [1], [2], [3]  │
└─────┬─────┘   └───────────────────┘
      │                END
      ▼
┌───────────────────────┐
│ 5. Aggiungi risultato │
│    al contesto         │
│    (observation)       │
└───────────┬───────────┘
            │
            ▼
┌───────────────────────┐
│ 6. Controlla:          │
│    - iterazioni < max? │──NO──▶ forza risposta finale
│    - retrieval < max?  │
│    - (Smart) no-progress?│
│    - (Smart) query dup?  │
└───────────┬───────────┘
            │ SI → torna al punto 3
            │
            ▼
       (ciclo ripete)
```

### Guardie specifiche di Smart mode

| Guardia | Condizione | Azione |
|---|---|---|
| No-progress | 2 ricerche consecutive senza nuova evidenza | Forza risposta finale |
| Query dedup | Query normalizzata già vista | Salta, non riesegue |
| Evidence cap | Limite di coppie uniche `(kind, path)` raggiunto | Forza risposta finale |

---

## 10. Esempi pratici

### Esempio 1 — Domanda semplice

```
Modalità: Standard retrieval + Fast
Vector search: ON

Domanda: "Cos'è il multi-head attention?"

Flusso:
  1. (Fast salta il planner)
  2. wiki.search("multi-head attention")
     → tokenizzata: match esatto nel titolo (+10)
     → vettoriale: cosine sim 0.92
     → grafo: 3 pagine collegate
  3. LLM riceve la pagina wiki/concepts/multi-head-attention.md
  4. LLM risponde subito (1 iterazione)

Risposta: "Il multi-head attention [1] esegue attention parallela su
più teste, permettendo al modello di concentrarsi su diverse parti
della sequenza simultaneamente..."
```

### Esempio 2 — Domanda concettuale complessa

```
Modalità: Smart retrieval + Standard
Vector search: ON

Domanda: "In che modo i Transformer risolvono il problema del contesto
a lungo termine che affliggeva gli LSTM?"

Flusso:
  1. Planner: decide di cercare in wiki, poi nei source
  2. wiki.search("transformer long term context LSTM")
     → vettoriale: self-attention.md (0.88), transformer-architecture.md (0.85)
  3. Iterazione 2: LLM legge i risultati, nota lacuna
     → "manca confronto diretto con LSTM"
  4. wiki.search("LSTM vanishing gradient transformer comparison")
     → grafo: trova lstm-limitations.md, vanishing-gradient.md
  5. Iterazione 3: source.search("long range dependency")
     → trova il paragrafo originale nel PDF
  6. Iterazione 4: LLM ha abbastanza evidenza → risponde

Risposta: "I Transformer risolvono il problema del contesto a lungo
termine attraverso il meccanismo di self-attention [1], che calcola
direttamente le dipendenze tra tutte le posizioni della sequenza in
parallel (complessità O(n²) ma a percorso costante), eliminando il
problema del vanishing gradient che affligge gli LSTM [2]..."

Fonti: [1] wiki/concepts/self-attention.md
       [2] wiki/concepts/vanishing-gradient.md
       [3] raw/sources/attention-is-all-you-need.pdf
```

### Esempio 3 — Citazione esatta

```
Modalità: Raw sources only + Standard
Vector search: indifferente (wiki.search è bloccato)

Domanda: "Qual è la formula esatta del positional encoding nel paper
dei Transformer?"

Flusso:
  1. source.search forzata all'inizio
  2. source.search("positional encoding formula")
     → trova sezione 3.5 in attention-is-all-you-need.pdf
  3. overview.md e schema.md RIMOSSI dal contesto
  4. LLM riceve solo l'estratto del PDF
  5. LLM risponde con citazione testuale esatta

Risposta: "La formula del positional encoding è:

  PE(pos, 2i)   = sin(pos / 10000^(2i/d_model))
  PE(pos, 2i+1) = cos(pos / 10000^(2i/d_model))

[Fonte: raw/sources/attention-is-all-you-need.pdf, Sezione 3.5]"
```

### Esempio 4 — Ricerca approfondita multi-fonte

```
Modalità: Smart retrieval + Deep
Vector search: ON
Web search: configurato (Tavily)

Domanda: "Confronta l'architettura di BERT, GPT-3 e T5 evidenziando
pre-emption, obiettivi di training e casi d'uso ottimali"

Flusso:
  1. Pre-retrieval automatico (Deep):
     - wiki.search → trova bert.md, gpt-3.md, t5.md
     - source.search → trova i 3 paper originali
     - web.search → trova 2 articoli di confronto recenti
  2. LLM legge 2 pagine wiki complete (2000 char ciascuna)
  3. Iterazione 2: LLM nota che manca info su T5
     → wiki.search("T5 text-to-text training objective")
  4. Iterazione 3: wiki.read_page("wiki/entities/t5.md")
  5. Iterazione 4-6: LLM integra evidenza da più fonti
  6. LLM produce confronto strutturato

Risposta: tabella comparativa con 3 colonne (BERT, GPT-3, T5) e
citazioni da [1]-[8] tra wiki, source originali e web.
```

### Esempio 5 — Quando Smart viene fermato dalla no-progress guard

```
Modalità: Smart retrieval + Standard

Domanda: "Qual è il tasso di errore di GPT-3 nel benchmark SuperGLUE?"

Flusso:
  1. wiki.search("GPT-3 SuperGLUE error rate") → 2 pagine
  2. wiki.search("GPT-3 benchmark performance")   → stesse 2 pagine ❌
  3. source.search("GPT-3 SuperGLUE")             → stesso estratto ❌
     → consecutive_no_gain = 2 → force_final_next = true
  4. LLM risponde con l'evidenza disponibile

Risposta: "Il wiki non contiene il tasso di errore esatto. Dai risultati
disponibili [1], GPT-3 raggiunge un punteggio di 71.8 su SuperGLUE nel
setting few-shot, ma il tasso di errore specifico non è riportato nella
pagina wiki. Suggerisco di consultare direttamente il paper [2] o di
usare Deep Research per trovare il dato."
```

---

## 11. Combinazioni consigliate

### Matrice decisionale

| Scenario | Retrieval | Qualità | Vector | Note |
|---|---|---|---|---|
| Domanda rapida su concetto noto | Standard | Fast | ON | Latenza minima, 1-2 iterazioni |
| Domanda concettuale | Standard o Smart | Standard | ON | Default equilibrato |
| Domanda complessa multi-fonte | Smart | Deep | ON | Massima copertura, più lento |
| Citazione esatta dal documento | Raw sources | Standard | indifferente | Solo testo originale |
| Verifica fattuale | Raw sources | Standard | indifferente | Nessuna rielaborazione LLM |
| Esplorazione di un nuovo argomento | Smart | Deep | ON | + web.search se configurato |
| Wiki molto grande, risposta veloce | Standard | Fast | ON | Salta il planner |

### Linee guida

**Scegli la modalità di retrieval in base a COSA vuoi come evidenza:**

- Pagine wiki generate (rielaborazione LLM) → **Standard** o **Smart**
- Solo documenti originali (citazioni esatte) → **Raw sources only**
- Incerto → parti con Standard, passa a Smart se la risposta non ti soddisfa

**Scegli il livello di qualità in base a QUANTO a fondo cercare:**

- Domanda mirata → **Fast**
- Domanda normale → **Standard**
- Domanda ampia, sintesi multi-fonte → **Deep**

**Vector search: lasciala sempre ON** (tranne che in Raw sources, dove è ininfluente). Il salto di recall dal 58% al 71% è gratuito o quasi.

### Costo stimato per sessione (indicativo)

Ogni iterazione dell'agent loop = 1 chiamata LLM. Il numero di chiamate dipende dalla combinazione:

| Combinazione | Chiamate LLM tipiche |
|---|---|
| Standard + Fast | 1-2 |
| Standard + Standard | 3-5 |
| Smart + Standard | 4-8 |
| Smart + Deep | 8-15 |

> Con Gemini free tier o modelli locali (Ollama), il costo è zero. Con API a pagamento (OpenAI, Anthropic), una sessione Smart + Deep costa tipicamente pochi centesimi.
