# Graphify — Guida completa (da zero)

> Versione di riferimento: `graphifyy` **0.9.10** (o più recente). Graphify trasforma codice, docs, paper, immagini e video in un **grafo della conoscenza** (`graph.json`) su cui poi cercare, trovare percorsi e spiegare relazioni.
>
> Questa guida copre: installazione, configurazione del backend LLM, uso dentro gli agent AI, uso standalone da terminale, troubleshooting e ricette pronte.

---

## 0. Modello mentale (30 secondi)

[Graphify](https://github.com/Graphify-Labs/graphify) ha **due motori di estrazione** che scrivono nello stesso grafo:

| Motore | Come lavora | Cosa produce | Serve LLM? |
|---|---|---|---|
| **AST** (tree-sitter) | deterministico, legge la **sintassi del codice** | archi *esatti*: `chi chiama chi`, import, definizioni, implements | ❌ No, gratis |
| **Semantico** (LLM) | legge **prosa, docs, paper, immagini** e fa deduzioni | nodi-concetto, archi inferiti (`conceptually_related_to`, `shares_data_with`…), nomi dei cluster, hyperedges | ✅ Sì |

Poi **algoritmi sul grafo** (Leiden) fanno il *community detection* e **query/path/explain** lo attraversano in BFS/DFS — **nessun LLM**.

➡️ **Conseguenza pratica:** per un repo di puro codice il grafo utile è quasi tutto AST (gratis). Per contenuti prose/docs il LLM è indispensabile perché l'AST non legge il testo naturale.

**Quando consumi token LLM (rilevante per la quota):**
- **Semantic extraction** (il costo dominante) gira **solo** su file docs/papers/immagini. Cartella di **solo codice** → zero costo semantico; cartella con **N doc** → costo proporzionale a N.
- **Community labeling**: `graphify .` (modalità clustered, il default) fa **una piccola chiamata LLM batched** per nominare i cluster **anche su codice puro**, se un backend è configurato. Costo minuscolo (una chiamata, non per-file), ma **non zero**. Senza backend, ricade su nomi deterministici (hub node) → gratis.
- **Zero token garantito su codice**: `graphify update <path>` (no LLM per definizione), oppure `graphify . --no-cluster` (solo grafo AST, niente clustering/labeling).
- **Query/path/explain/affected/clustering(Leiden)**: mai token — sono traversali/algoritmi sul grafo.

Ogni arco semantico è etichettato per fiducia: `EXTRACTED` (esplicito nella fonte) · `INFERRED` (dedotto) · `AMBIGUOUS`. Puoi fidarti dei primi, trattare gli altri come suggerimenti.

---

## 1. Prerequisiti

- **Python 3.10+** e **[uv](https://docs.astral.sh/uv/)** (consigliato). Su Windows: `winget install astral-sh.uv.astral-sh-uv` o `pip install uv`.
- **(Opzionale)** una chiave API di un provider LLM. Serve **solo per l'uso standalone da terminale**. Dentro Claude Code / Opencode / Gemini CLI non ti serve: l'agente ospite fa il lavoro LLM con il suo modello.

---

## 2. Installazione

### 2.1 Installa il tool
```bash
uv tool install graphifyy
```
> ⚠️ **Il pacchetto PyPI si chiama `graphifyy` (doppia Y).** Il comando eseguibile è `graphify`. Non cercare `pip install graphify` (nome diverso).

Verifica:
```bash
graphify --version        # o: graphify --help
which graphify            # C:\Users\<TUO_UTENTE>\.local\bin\graphify.exe
```

### 2.2 Extra opzionali (uno per backend LLM)
Graphify carica il client del provider solo se è installato il rispettivo **extra**. Se manca, al primo uso LLM avrai `... package is required ...`. Esempi:
```bash
uv tool install "graphifyy[openai]" --force      # backend openai, deepseek, kimi, gemini, ollama (OpenAI SDK)
uv tool install "graphifyy[anthropic]" --force   # backend claude
uv tool install "graphifyy[pdf]" --force         # estrazione testo da PDF
uv tool install "graphifyy[office]" --force      # .docx/.xlsx/.pptx
uv tool install "graphifyy[google]" --force      # Google Workspace (.gdoc/.gsheet/.gslides)
uv tool install "graphifyy[video]" --force       # trascrizione video (Whisper)
uv tool install "graphifyy[watch]" --force       # modalit watch su cartella
uv tool install "graphifyy[postgres]" --force    # estrazione schema da DB Postgres
uv tool install "graphifyy[all]" --force         # tutti insieme
```
> `--force` reinstalla il tool nell'ambiente isolato di `uv` aggiungendo l'extra. Senza version specifier ottieni l'**ultima disponibile** (es. `uv tool install "graphifyy[openai]" --force`); per bloccare una versione ai fini di riproducibilità aggiungi il pin (es. `"graphifyy[openai]==0.9.10"`).
>
> ⚠️ **Pin vs latest:** il requisito registrato da `uv` include l'eventuale pin. Con `==X.Y.Z` un successivo `uv tool upgrade graphifyy` viene **bloccato** (uv rispetta il pin); per passare a "latest" reinstalla senza pin. Graphify è pre-1.0, quindi anche un bump di patch (0.9.x→0.9.y) può cambiare flag del CLI o env var: dopo un upgrade ripeti `graphify --help` per accorgerti delle differenze. Config (env var) e skill installate negli agent **non** dipendono dalla versione e sopravvivono all'upgrade.

---

## 3. Configurazione del backend LLM (uso standalone)

Graphify sceglie il backend in automatico in base a **quali chiavi API trovi nell'ambiente**, con questa priorità:

```
gemini → kimi → claude → openai → deepseek → azure → bedrock → ollama
```

### 3.1 Tabella backend + variabili

| Backend | Chiave API | Base URL (default) | Modello (override) | Extra richiesto |
|---|---|---|---|---|
| **openai** | `OPENAI_API_KEY` | `OPENAI_BASE_URL` (`https://api.openai.com/v1`) | `OPENAI_MODEL` o `GRAPHIFY_OPENAI_MODEL` | `[openai]` |
| **deepseek** | `DEEPSEEK_API_KEY` | `DEEPSEEK_BASE_URL` (`https://api.deepseek.com`) | `GRAPHIFY_DEEPSEEK_MODEL` (default `deepseek-v4-flash`) | `[openai]` |
| **claude** | `ANTHROPIC_API_KEY` | `ANTHROPIC_BASE_URL` (`https://api.anthropic.com`) | `ANTHROPIC_MODEL` | `[anthropic]` |
| **gemini** | `GEMINI_API_KEY` / `GOOGLE_API_KEY` | `GEMINI_BASE_URL` | `GRAPHIFY_GEMINI_MODEL` | `[gemini]` o `[openai]` |
| **kimi** | `KIMI_API_KEY` | `KIMI_BASE_URL` (`https://api.moonshot.ai/v1`) | `GRAPHIFY_KIMI_MODEL` | `[openai]` |
| **ollama** (locale) | — | `OLLAMA_BASE_URL` (`http://localhost:11434/v1`) | `GRAPHIFY_OLLAMA_*` | `[ollama]` o `[openai]` |
| **azure** | `AZURE_OPENAI_API_KEY` | `AZURE_OPENAI_ENDPOINT` | `AZURE_OPENAI_DEPLOYMENT` | `[openai]` |
| **bedrock** | credenziali AWS (`AWS_PROFILE`/`AWS_REGION`) | — | `GRAPHIFY_BEDROCK_MODEL` | `[bedrock]` |

> I backend **openai** e **deepseek** puntano a **qualsiasi server OpenAI-compatible** (llama.cpp, vLLM, LM Studio, proxy). Basta impostare la `*_BASE_URL`.

### 3.2 Tre casi concreti (usa i segnaposto)

**Caso A — provider OpenAI ufficiale:**
```bash
export OPENAI_API_KEY="<LA_TUA_OPENAI_API_KEY>"
export OPENAI_MODEL="gpt-4.1-mini"      # opzionale, ha già un default
```

**Caso B — endpoint OpenAI-compatible custom** (es. Opencode Go, DeepSeek ufficiale, LM Studio, vLLM). Importante: la base URL si ferma a `/v1`, perché l'SDK aggiunge `/chat/completions` da solo.
```bash
export DEEPSEEK_API_KEY="<LA_TUA_CHIAVE_CUSTOM>"
export DEEPSEEK_BASE_URL="https://<PROVIDER_HOST>/v1"      # es. https://opencode.ai/zen/go/v1
export GRAPHIFY_DEEPSEEK_MODEL="<modello-servito>"          # es. deepseek-v4-flash
```

**Caso C — solo AST, niente LLM** (codice only, gratis): non impostare nessuna chiave. Usa `graphify update <path>` (vedi §5.3).

### 3.3 Dove mettere le variabili

**Git Bash (Windows) / Linux / macOS** → `~/.bashrc` (o `~/.zshrc`):
```bash
export DEEPSEEK_API_KEY="<LA_TUA_CHIAVE>"
export DEEPSEEK_BASE_URL="https://<PROVIDER_HOST>/v1"
export GRAPHIFY_DEEPSEEK_MODEL="<modello>"
```
Poi: `source ~/.bashrc` (o nuovo terminale).

**PowerShell / cmd (Windows)** → registro utente (visibile ai nuovi processi):
```powershell
setx DEEPSEEK_API_KEY  "<LA_TUA_CHIAVE>"
setx DEEPSEEK_BASE_URL "https://<PROVIDER_HOST>/v1"
setx GRAPHIFY_DEEPSEEK_MODEL "<modello>"
```
Apri una **nuova** finestra di PowerShell dopo i `setx`. (PowerShell **non** legge `.bashrc`.)

### 3.4 Verifica che funzioni (prima di estrarre)
```bash
# 1) le variabili sono caricate?
echo "$DEEPSEEK_BASE_URL / ${DEEPSEEK_API_KEY:+set}"

# 2) l'endpoint risponde e serve il modello? (GET /v1/models, nessun costo token)
curl -s "https://<PROVIDER_HOST>/v1/models" -H "Authorization: Bearer $DEEPSEEK_API_KEY"

# 3) una chiamata chat/completions di prova (copia esatta di ciò che fa graphify)
curl -s "https://<PROVIDER_HOST>/v1/chat/completions" \
  -H "Authorization: Bearer $DEEPSEEK_API_KEY" -H "Content-Type: application/json" \
  -d '{"model":"<modello>","messages":[{"role":"user","content":"rispondi OK"}],"max_tokens":16}'
```

---

## 4. Workflow integrato negli agent AI (Claude Code, Opencode, …)

Graphify non è solo un CLI: si "insegna" agli agent copiando **skill + istruzioni + (opzionale) hook** nelle loro directory di config. **Dentro l'agente non serve la chiave LLM standalone**: è l'agente ospite (Claude, Opencode, Gemini…) che fa il ragionamento semantico e il naming dei cluster con il suo modello; graphify fornisce solo il grafo e gli strumenti per interrogarlo.

Le azioni si dividono in **esplicite** (le chiami tu) e **automatiche** (scattano da sole via hook o da istruzioni always-on).

### 4.1 Cosa installa e a quale scope

```bash
graphify install --platform <piattaforma>          # scope globale (skill nell'home dell'agente)
graphify install --platform <piattaforma> --project # scope di progetto (skill + hook + sezione md locali)
```
Per Claude Code (`--project`) installa tre cose nella cartella del repo:
1. **Skill** → `.claude/skills/graphify/SKILL.md` (le istruzioni che l'agente segue).
2. **Sezione `## graphify` in `CLAUDE.md`** → istruisce l'agente a *consultare il grafo prima di rispondere a domande sul codebase* e a *ricostruirlo dopo modifiche al codice* (always-on, non serve `/graphify`).
3. **Hook `PreToolUse` in `.claude/settings.json`** → il "nudge" automatico (vedi §4.3).

Per gli altri agent principali (sempre con `--project` per wiring locale nel repo):
- **Codex** → skill `.codex/skills/graphify/SKILL.md` + sezione `## graphify` in `AGENTS.md` + hook `PreToolUse` in `.codex/hooks.json` (`Bash` → `graphify hook-check`).
- **Opencode** → skill `.opencode/skills/graphify/SKILL.md` + **plugin** `.opencode/plugins/graphify.js` (registrato in `.opencode/opencode.json`; il plugin implementa l'hook `tool.execute.before`, l'equivalente opencode di PreToolUse) + sezione `## graphify` in `AGENTS.md`.
- **Gemini CLI** → `graphify gemini install`: skill + `GEMINI.md` + hook `BeforeTool` (`read_file|list_directory`).
- **Cursor** → `graphify cursor install`: skill + `.cursor/rules/graphify.mdc` (file di regole, non intercetta i tool).
- **Pi (pi.dev)** → `graphify install --platform pi`: **solo skill** in `.pi/agent/skills/graphify/SKILL.md` (nessun blocco md always-on, nessun hook agent). L'hook git resta disponibile a parte (vedi §4.3b).

Piattaforme supportate: `claude`, `codex`, `opencode`, `aider`, `amp`, `agents`, `claw`, `copilot`, `droid`, `trae`, `trae-cn`, `hermes`, `kiro`, `pi`, `codebuddy`, `antigravity`, `windows`, `gemini`, `cursor`, `kimi`, `kilo`, `devin`. Rimozione globale: `graphify uninstall` (`--purge` cancella anche `graphify-out/`).

### 4.2 Azioni ESPPLICITE (le chiami tu)

In Claude Code digiti `/graphify …`; in Opencode richiami la skill. La skill ha una **fast-path intelligente**: se esiste già `graphify-out/graph.json` e fai una domanda in linguaggio naturale sul codice (es. *"come funziona X?"*, *"cosa chiama Y?"*, *"traccia il flusso dati di Z"*), l'agente **salta la ricostruzione** ed esegue subito `graphify query "<domanda>"`. Comandi tipici che l'agente esegue per te:

```
/graphify                                 # build completo sulla cartella corrente
/graphify <path> --update                 # incrementale: solo file nuovi/cambiati
/graphify query "come viene gestito l'errore?"
/graphify path "AuthModule" "Database"    # percorso tra due concetti
/graphify explain "SwinTransformer"       # spiegazione di un nodo + vicini
```
In un flusso di sviluppo sono i tuoi "superpoteri": prima di un refactor chiedi all'agente di mappare il **blast radius** (`graphify affected "ModuloX"`), per capire l'impatto di una modifica senza leggere tutto a mano.

### 4.3 Azioni AUTOMATICHE (scattano da sole)

**(a) Hook dell'agente — "nudge" su Read/Search (PreToolUse / BeforeTool)**
Quando l'agente sta per leggere file o fare grep, graphify **intercetta** la chiamata e gli suggerisce di usare il grafo. È un **nudge** (`additionalContext`), **mai un blocco**: se qualcosa non torna o non c'è grafo, la chiamata procede normale (*fail-open*). Funziona solo se `graph.json` esiste.
- **Claude Code / Codebuddy** (`PreToolUse` in `.claude/settings.json`):
  - `Bash` → `graphify hook-guard search`: se l'agente lancia `grep`/`rg`/`find`/`ack`/`ag` → nudge "usa graphify invece di greppare".
  - `Read|Glob` → `graphify hook-guard read`: se legge file sorgente → nudge "consulta il grafo".
- **Codex** (`PreToolUse` in `.codex/hooks.json`): matcher `Bash` → `graphify hook-check` (stesso nudge fail-open).
- **Opencode** (`tool.execute.before` nel plugin `graphify.js`): nudge equivalente, iniettato dal plugin registrato in `opencode.json`.
- **Gemini CLI** (`BeforeTool`): `read_file|list_directory` → nudge allegato alla decisione `allow`.
- ➡️ **Effetto sul coding:** l'agente usa il grafo invece di scaricare/leggere file a caso → risposte più precise e **meno token consumati**.

**(b) Hook di git — rebuild automatico ad ogni commit**
```bash
graphify hook install     # installa post-commit (e post-checkout) — tutte le piattaforme
graphify hook status      # verifica
graphify hook uninstall   # rimuove
```
Dopo ogni `git commit` l'hook rileva i **file di codice cambiati** (`git diff HEAD~1`), ri-esegue su di essi la **sola estrazione AST** e ricostruisce `graph.json` + `GRAPH_REPORT.md`. Nessun processo in background, nessun LLM (è AST, gratis). Appende a un eventuale post-commit esistente senza sovrascriverlo.
- ⚠️ **I cambiamenti a doc/immagini sono ignorati dall'hook** → per quelli lancia `/graphify --update` a mano.

**(c) Istruzione always-on (CLAUDE.md / AGENTS.md)**
La sezione `## graphify` dice all'agente di considerare il grafo come fonte primaria per le domande sul codebase. Non serve richiamare `/graphify`: è attiva in ogni sessione.

### 4.4 Loop di apprendimento (il grafo "impara" dall'uso)

Graphify registra l'esito delle query per affinare le risposte future:
```
graphify save-result --question "..." --answer "..." --nodes N1 N2 --outcome useful   # utile
graphify save-result --question "..." --outcome dead_end                              # vicolo cieco
graphify save-result --question "..." --outcome corrected --correction "..."          # risposta sbagliata
graphify reflect            # aggrega gli esiti in graphify-out/reflections/LESSONS.md (deterministico)
```
Inoltre `graphify check-update <path>` è **cron-safe**: controlla il flag `needs_update` e segnala se è pendente una re-estrazione semantica (utile in CI o in un controllo pianificato).

### 4.5 Chi ha cosa (riepilogo)

| Agente | Skill | Always-on (md) | Hook agent (nudge automatico) | Hook git |
|---|---|---|---|---|
| **Claude Code** | ✅ `.claude/skills/` | ✅ `CLAUDE.md` | ✅ PreToolUse `.claude/settings.json` (`Bash`+`Read\|Glob`) | ✅ |
| **Codebuddy** | ✅ `.codebuddy/skills/` | ✅ (md proprio) | ✅ PreToolUse `.codebuddy/` | ✅ |
| **Codex** | ✅ `.codex/skills/` | ✅ `AGENTS.md` | ✅ PreToolUse `.codex/hooks.json` (`Bash`→`hook-check`) | ✅ |
| **Opencode** | ✅ `.opencode/skills/` + **plugin** | ✅ `AGENTS.md` | ✅ plugin `tool.execute.before` | ✅ |
| **Gemini CLI** | ✅ | ✅ `GEMINI.md` | ✅ `BeforeTool` (`read_file\|list_directory`) | ✅ |
| **Cursor** | ✅ | ✅ `.cursor/rules/graphify.mdc` | ❌ (solo regole, niente intercettazione tool) | ✅ |
| **Pi (pi.dev)** | ✅ `.pi/agent/skills/` | ❌ | ❌ | ✅ |

> **Come leggere la tabella:** tutti gli agent possono usare graphify in modo **esplicito** (skill/`/graphify`). La differenza è l'**automatismo**: Claude Code, Codebuddy, Codex, Opencode e Gemini ricevono anche il **nudge** automatico (l'agente viene indirizzato al grafo quando legge/cerca) e un blocco **always-on**; Cursor ha solo le regole always-on; **Pi ha la sola skill** (lo invochi tu, nessun nudge). L'**hook git** è indipendente dall'agente e si installa una volta per repo con `graphify hook install`.

> Gli hook git (`graphify hook install`) sono indipendenti dall'agente: funzionano in qualsiasi repo, una volta sola.

### 4.6 Ricetta: graphify in un normale ciclo di sviluppo

1. **Setup (una volta):** nel repo, `graphify install --platform claude --project` + `graphify hook install`.
2. **Prima domanda:** chiedi all'agente in linguaggio naturale; lui usa il grafo (fast-path, zero token LLM).
3. **Prima di modifiche rischiose:** `graphify affected "<modulo>"` per il blast radius.
4. **Dopo `git commit`:** il grafo AST si aggiorna da solo sui file di codice cambiati.
5. **Dopo aver toccato doc/paper:** `/graphify --update` a mano (l'hook git li ignora).
6. **Periodicamente (opzionale):** `graphify reflect` per consolidare le lezioni apprese.

### 4.7 `graphify-out/` nel repo: committarla o ignorarla? (+ `.claudeignore`)

Domanda frequente: la cartella `graphify-out/` (≥ 1 MB tra `graph.json`, `GRAPH_REPORT.md`, `graph.html`, `manifest.json`, `cache/`…) va committata in git o ignorata? **La risposta ufficiale ([README di Graphify-Labs/graphify](https://github.com/Graphify-Labs/graphify), sezione "Team setup") è: in un repo di *team* va committata, ma gestita con cura — e c'è una subdola trappola per Claude Code.**

**La falsa contraddizione.** Il `.gitignore` del repo di graphify stesso ignora `graphify-out/`, `.graphify_*.json`, ecc. Ma quello è l'ignore per *sviluppare graphify*, dove l'output è un artefatto di test: **non è una raccomandazione per chi usa il tool**. Il README invece dice esplicitamente:

> *"`graphify-out/` is meant to be committed to git so everyone on the team starts with a map."*

**Perché committarla ha senso (setup team).** Il grafo AST si ricostruisce gratis via hook, ma la **parte semantica costa token LLM**: committando `graph.json`, chi clona ha subito la mappa senza ripagare l'estrazione semantica. Il tool è costruito attorno a questa idea — `graphify hook install` registra pure un **git merge driver** che fa l'unione automatica di `graph.json` quando due dev committano in parallelo (mai conflict marker); e `manifest.json` ora usa path relativi, quindi è portatile e il primo checkout altrui non forza un rebuild.

**Cosa committare / cosa ignorare** (dal README):

| Percorso | Commit? | Note |
|---|---|---|
| `graph.json`, `GRAPH_REPORT.md`, `graph.html` | ✅ | la mappa condivisa |
| `manifest.json` | ✅ | portatile (path relativi) → evita rebuild al checkout |
| `graphify-out/cost.json` | ❌ gitignore | locale (dati di costo) |
| `graphify-out/cache/` | ⚠️ opzionale | *"commit for speed, skip to keep repo small"* |

`.gitignore` consigliato dal README per un **setup team**:
```gitignore
graphify-out/cost.json        # local only
# graphify-out/cache/         # optional: commit for speed, skip to keep repo small
```

**⚠️ La trappola Claude Code — `.claudeignore`.** A prescindere dal commit, graphify scrive `graph.json`/`graphify-out/` nel workspace a ogni estrazione. Se quei path non sono ignorati *da Claude Code*, **ogni scrittura invalida la prompt cache** → re-upload completo al turno successivo (a tariffe cache-write). La difesa è `.claudeignore` (NON `.gitignore`): puoi committare il grafo in git e nel contempo dire a Claude Code di non tenerlo d'occhio. Crea un file `.claudeignore` alla radice:
```text
# .claudeignore — esclusi da Claude Code (letture/indicizzazione/prompt cache)
graph.json
graphify-out/
```

**Setup personale / repo pubblico (questo repo).** Per un repo **pubblico e personale** puoi legittimamente scegliere di **ignorare tutto `graphify-out/`** invece di committarlo: è rigenerabile (`graphify .` / hook AST), pesa, e la `cache/` contiene output LLM che puoi non voler esporre pubblicamente. Perdi solo il "clone-and-go" (chi clona rifà l'estrazione semantica spendendo token), cosa che in solitudine non conta. `.gitignore` per ignorare tutto:
```gitignore
# Graphify — grafo locale rigenerabile; IGNORATO in repo pubblico personale.
# Per un setup TEAM togli queste 2 righe e committa graph.json/report/manifest
# (vedi tabella sopra); tieni comunque .claudeignore per la prompt cache.
graphify-out/
graph.json
```
In ogni caso **crea sempre `.claudeignore`** con `graph.json` + `graphify-out/`: protegge la prompt cache a prescindere dalla scelta su git.

**Cambiare idea in futuro** è indolore: togli le due righe da `.gitignore`, lancia `graphify .` (o `/graphify`), `git add graphify-out/`, commit. `manifest.json` è portatile, quindi il primo checkout altrui non forza un rebuild.

**Nota multi-agente: Opencode, Pi e gli altri NON leggono `.claudeignore`.** `.claudeignore` è una **convenzione esclusiva di Claude Code** — Opencode, Pi, Cursor, ecc. lo ignorano (non dà errore, ma non ha alcun effetto). Il **livello universale** che *tutti* gli agent rispettano per il context gathering / file discovery è **`.gitignore`**: con `graphify-out/` già lì dentro, sei coperto su ogni agente senza file aggiuntivi. `.claudeignore` resta un'**estensione Claude-Code-only**, che serve solo per il suo problema specifico di invalidazione della prompt cache sulle scritture del workspace.

Meccanismi di ignore per agente (verificato sulle rispettive doc):

| Agente | Legge `.claudeignore`? | Meccanismo ignore proprio |
|---|---|---|
| **Claude Code** | ✅ (suo) | `.claudeignore` — necessario per la prompt cache |
| **Opencode** | ❌ | `watcher.ignore` in `opencode.json` + `.gitignore` per il file discovery |
| **Pi (pi.dev)** | ❌ | solo `.gitignore` (agente minimale, nessun file ignore dedicato) |
| **Cursor** | ❌ | `.cursorignore` / `.cursorindexignore` |
| **GitHub Copilot** | ❌ | `.copilotignore` |
| **Aider** | ❌ | `.aiderignore` (+ `.gitignore`) |
| **Gemini CLI / Codex** | ❌ | `.gitignore` |

> **In pratica:** per il normale uso (l'agente non deve leggere/indicizzare `graphify-out/`) **non serve nulla oltre a `.gitignore`** su nessun agente. Solo se volessi escludere dei path anche dal **file-watcher** di Opencode (non dal context gathering), aggiungi a `opencode.json`:
> ```json
> { "watcher": { "ignore": ["graphify-out/**"] } }
> ```
> Pi non ha né hook né file ignore dedicati (graphify gli installa **solo la skill**, vedi §4.1/§4.5): per lui `.gitignore` è l'unica leva, ed è sufficiente.

---

## 5. Utilizzo standalone (CLI)

Tutti i comandi che leggono il grafo usano di default `graphify-out/graph.json`.

### 5.1 Costruire il grafo
```bash
graphify .                      # estrazione interattiva: AST + semantico LLM
graphify extract <path>         # headless, uguale pipeline, pensato per CI/script
```
Opzioni utili di `extract`:
- `--backend <B>` forza un backend (es. `deepseek`) anche se altre chiavi sono presenti.
- `--model <M>` override del modello.
- `--mode deep` più archi INFERRED (più costo, più collegamenti semantici).
- `--token-budget N` token per chunk semantico (default 60000).
- `--max-concurrency N` chunk semantici in parallelo (default 4; **1 per LLM locali**).
- `--api-timeout S` timeout richiesta (default 600s).
- `--no-cluster` salta il clustering (solo estrazione grezza).
- `--out DIR` directory di output (default `<path>`).
- `--global` + `--as <tag>` estrai e fondi anche nel grafo globale multi-repo.
- Sorgenti speciali: `--postgres "<DSN>"` (schema DB), `--cargo` (dipendenze Rust), `--google-workspace`.

### 5.2 Interrogare il grafo (nessun LLM, solo traversale)
```bash
graphify query "come viene gestita l'autenticazione?"   # BFS sul grafo
graphify query "..." --dfs --budget 3000                 # DFS, limita token
graphify path "NodoA" "NodoB"                            # percorso più breve tra due nodi
graphify explain "NomeNodo"                              # spiegazione in linguaggio del nodo + vicini
graphify affected "AuthModule"                           # cosa è impattato da X (traversale inversa)
```

### 5.3 Mantenere / aggiornare il grafo
```bash
graphify update <path>          # re-estrae SOLO i file di CODICE (no LLM, veloce, gratis)
graphify watch <path>           # ricostruisce al variare dei file
graphify add <url> --author "Nome"   # scarica un URL in ./raw e lo aggiunge al grafo
```

### 5.4 Cluster e nomi
```bash
graphify cluster-only <path>    # ri-esegue solo il clustering e rigenera il report
graphify label <path>           # (ri)nomina le community con il LLM
graphify label <path> --missing-only    # solo i placeholder "Community N"
```

### 5.5 Grafo globale multi-repo
```bash
graphify global add    <repo>/graphify-out/graph.json --as <tag>
graphify global remove <tag>
graphify global list
graphify global path                          # stampa il percorso del grafo globale
graphify merge-graphs <g1.json> <g2.json> --out merged.json
```

### 5.6 Workflow, visualizzazioni, integrazioni
```bash
graphify save-result --question Q --answer A --nodes N1 N2 --outcome useful
graphify reflect                              # aggrega gli esiti in LESSONS.md (deterministico)
graphify check-update <path>                  # cron-safe: avvisa se serve re-estrazione semantica
graphify tree                                 # HTML collapsible-tree (D3)
graphify export callflow-html                 # HTML Mermaid call-flow/architettura
graphify benchmark                            # risparmio token vs corpus completo
graphify diagnose multigraph                  # rischio collasso archi same-endpoint
graphify hook install                         # git hook post-commit/post-checkout
graphify clone <github-url>                   # clona un repo per poi graphificarlo
```

---

## 6. Variabili d'ambiente di tuning (riferimento)

| Variabile | Effetto |
|---|---|
| `GRAPHIFY_OUT` | directory di output (default `graphify-out`) |
| `GRAPHIFY_FORCE=1` | sovrascrivi `graph.json` anche se il rebuild ha meno nodi (dopo refactor che cancellano codice) |
| `GRAPHIFY_API_TIMEOUT` | timeout richiesta LLM in secondi |
| `GRAPHIFY_MAX_RETRIES` | retry SDK su errori transitori (default 6; ollama forzato a 0) |
| `GRAPHIFY_MAX_OUTPUT_TOKENS` | token di output massimi per chiamata |
| `GRAPHIFY_LLM_TEMPERATURE` | temperatura (override) |
| `GRAPHIFY_DISABLE_THINKING=1` | disabilita il reasoning dei modelli che lo hanno attivo (es. DeepSeek V4 Flash) |
| `GRAPHIFY_TRIAGE_BACKEND` | backend per il triage PR (`graphify prs --triage`) |
| `GRAPHIFY_TRIAGE_MODEL` | modello per il triage |
| `GRAPHIFY_MAX_WORKERS` | subprocess AST in parallelo |
| `GRAPHIFY_REBUILD_TIMEOUT` | timeout rebuild watch (default 600s) |
| `GRAPHIFY_QUERY_LOG_DISABLE=1` | disabilita il logging delle query |

---

## 7. Troubleshooting

| Sintomo | Causa | Fix |
|---|---|---|
| `the 'openai' package is required for this backend` | extra non installato | `uv tool install "graphifyy[openai]" --force` (o `[anthropic]`, ecc.) |
| `API key not set` / `could not resolve backend` | nessuna chiave LLM nell'ambiente | imposta la chiave del backend scelto (§3) |
| `401 Unauthorized` dai provider | base URL sbagliata: punta al default invece del tuo endpoint | imposta la `*_BASE_URL` corretta (fermati a `/v1`) |
| `reply` vuota ma `reasoning_tokens` alti | modello con thinking attivo esaurisce il budget output | `GRAPHIFY_DISABLE_THINKING=1` o più `max_tokens` |
| `zero nodes` su un file | estensione non supportata / file vuoto | controlla formato; alcuni (es. `.json` config) non producono nodi |
| PowerShell non vede le variabili | lette solo da nuovi processi | apri una nuova finestra dopo i `setx` |
| Troppe var duplicate in `.bashrc` | — | tieni una sola `export` per variabile |

---

## 8. Ricette pronte

### Repo di codice (veloce, anche senza LLM)
```bash
graphify .                          # se hai una chiave: AST + semantico
graphify update .                   # se non hai chiave: solo AST, gratis
graphify query "dove viene validato l'input?"
```

### Cartella di documenti / note (LLM indispensabile)
```bash
export DEEPSEEK_API_KEY="<CHIAVE>"; export DEEPSEEK_BASE_URL="https://<HOST>/v1"
uv tool install "graphifyy[openai]" --force
graphify .                          # i .md/.pdf diventano nodi + archi semantici
graphify explain "Concetto X"
```

### Multi-repo (grafo globale)
```bash
graphify extract ./repo-a --global --as backend
graphify extract ./repo-b --global --as frontend
graphify global list
graphify path "API A" "Componente B"   # percorso attraverso repo diversi
```

---

## 9. Appendix — Caso studio: Opencode Go (DeepSeek V4 Flash)

Configurazione reale per usare l'abbonamento **Opencode Go** come backend `deepseek` di graphify. I tre valori chiave (da docs Opencode Go):

- Endpoint (OpenAI-compatible): `https://opencode.ai/zen/go/v1/chat/completions` → **base URL** `https://opencode.ai/zen/go/v1`
- Modello: `deepseek-v4-flash` (già il default del backend `deepseek`)
- Chiave: la tua `OPENCODE_GO_API_KEY`

Git Bash (`~/.bashrc`):
```bash
export DEEPSEEK_API_KEY="<OPENCODE_GO_API_KEY>"
export DEEPSEEK_BASE_URL="https://opencode.ai/zen/go/v1"
export GRAPHIFY_DEEPSEEK_MODEL="deepseek-v4-flash"
```
PowerShell:
```powershell
setx DEEPSEEK_API_KEY  "<OPENCODE_GO_API_KEY>"
setx DEEPSEEK_BASE_URL "https://opencode.ai/zen/go/v1"
setx GRAPHIFY_DEEPSEEK_MODEL "deepseek-v4-flash"
```
Extra richiesto: `uv tool install "graphifyy[openai]" --force`.

> Nota: `deepseek-v4-flash` ha il **thinking attivo di default** → consuma token di output come `reasoning_tokens`. Se le risposte escono vuote o vuoi risparmiare quota: `export GRAPHIFY_DISABLE_THINKING=1`.

---

*Fonti: sorgente `graphify/llm.py` (BACKENDS, `detect_backend`, prompt `_EXTRACTION_SYSTEM`), `graphify/__main__.py` (CLI), help di `graphify --help` / `graphify install` / `graphify extract`.*
