# book-to-skill — Guida all'uso (project-local)

> **Guida personale per installare e usare `book-to-skill` come skill
> project-local in questo repository, con un caso reale di conversione
> (Python Crash Course, 3rd Ed.).**

Piattaforma: **Windows 11** · Python: **3.13** · Agenti target: **Claude Code, OpenCode, GitHub Copilot CLI, Amp**

Repo originale: [github.com/virgiliojr94/book-to-skill](https://github.com/virgiliojr94/book-to-skill)
Skill generata: `python-crash-course` (installata in `.agents/skills/` e `.claude/skills/`)

<a name="indice"></a>

1. [Cos'è](#cosè)
2. [Installazione](#installazione)
3. [Conversione di un libro: il caso Python Crash Course](#conversione-di-un-libro-il-caso-python-crash-course)
4. [Struttura della skill generata](#struttura-della-skill-generata)
5. [Utilizzo della skill generata](#utilizzo-della-skill-generata)
6. [Ambiente virtuale e dipendenze](#ambiente-virtuale-e-dipendenze)
7. [Esempi e materiale didattico](#esempi-e-materiale-didattico)
8. [Risorse](#risorse)

---

<a name="cosè"></a>

## 1. Cos'è

`book-to-skill` non è un'applicazione standalone — è una **skill per agenti AI** che trasforma libri, documenti e raccolte di fonti in **skill strutturate**, pronte per essere interrogate da Claude Code, OpenCode, GitHub Copilot CLI o Amp mentre lavori.

L'autore, [virgiliojr94](https://github.com/virgiliojr94), l'ha costruita sullo standard aperto [Agent Skills](https://github.com/agentskills/agentskills). Il repository originale è su GitHub: [virgiliojr94/book-to-skill](https://github.com/virgiliojr94/book-to-skill).

> **Cosa NON è.** Non è RAG (retrieval a query-time su chunk embedded).
> Non è un riassunto del libro. Non è un dump del PDF nel contesto.
>
> **Cosa È.** Un'analisi *una tantum* che estrae la struttura del libro
> (framework, modelli mentali, anti-pattern, tecniche) e la organizza
> in capitoli **caricati on-demand**. La skill risiede su disco e il
> contesto paga solo il capitolo che serve — non l'intero libro a ogni
> turno. Risparmio misurato: **24×–51× meno token** rispetto al dump
> del libro nel contesto ([fonte](https://github.com/virgiliojr94/book-to-skill#-the-discovery-loop-tax)).

### Formati supportati

PDF, EPUB, DOCX, TXT, Markdown, reStructuredText, AsciiDoc, HTML, RTF, MOBI/AZW/AZW3.

### Due modalità di estrazione

| Modalità | Tool | Velocità | Qualità |
|---|---|---|---|
| **Testo** (`--mode text`) | `pdftotext` → `pypdf` → `pdfminer` | ⚡ immediata | Perde tabelle, blocchi di codice |
| **Tecnica** (`--mode technical`) | `docling` (layout-aware) | ~1.5s/pagina | Preserva tabelle, codice, formule in markdown |

La skill chiede all'utente quale modalità usare prima di estrarre (Step 1.5 del workflow).

---

<a name="installazione"></a>

## 2. Installazione

### 2.1 Generale (qualsiasi progetto)

`book-to-skill` va clonato in una **skill root** riconosciuta dall'agente:

| Agente | Path globale | Path project-local |
|---|---|---|
| **GitHub Copilot CLI** | `~/.copilot/skills/` | `.github/skills/` · `.claude/skills/` · `.agents/skills/` |
| **Claude Code** | `~/.claude/skills/` | `.claude/skills/` |
| **Amp** | `~/.agents/skills/` | `.agents/skills/` |
| **OpenCode** | `~/.agents/skills/` | `.agents/skills/` |

```bash
# Installazione globale (Claude Code)
git clone https://github.com/virgiliojr94/book-to-skill.git ~/.claude/skills/book-to-skill

# Installazione globale (cross-agent: Copilot CLI + Amp + OpenCode)
git clone https://github.com/virgiliojr94/book-to-skill.git ~/.agents/skills/book-to-skill
```

L'agente rileva la skill al prossimo avvio. GitHub Copilot CLI richiede `/skills reload`.

### 2.2 Project-local (questo repository)

In **AI Tools Lab** la skill è installata come **project-local** in due percorsi,
così da essere scoperta da Claude Code e da agenti cross-agent (OpenCode, Copilot CLI):

```bash
# Installazione project-local (eseguita in questo repo)
git clone https://github.com/virgiliojr94/book-to-skill.git .agents/skills/book-to-skill
git clone https://github.com/virgiliojr94/book-to-skill.git .claude/skills/book-to-skill
```

Dopo il clone, i `.git/` interni sono stati rimossi per tracciare i file
direttamente nel repository principale (niente submodule). Le due directory
sono sincronizzate — ogni modifica a `.agents/skills/book-to-skill/` va
replicata in `.claude/skills/book-to-skill/`.

> ⚠️ **La skill è project-local, non globale.** È scoperta solo quando
> l'agente lavora in questo repository. Non interferisce con eventuali
> installazioni globali di book-to-skill in `~/.claude/skills/`.

---

<a name="conversione-di-un-libro-il-caso-python-crash-course"></a>

## 3. Conversione di un libro: il caso Python Crash Course

Il 17 luglio 2026 è stato convertito **Python Crash Course, 3rd Edition**
di Eric Matthes (No Starch Press, 2023, 554 pagine, ISBN 978-1-7185-0270-3).
Questo è il resoconto passo-passo dell'operazione.

### 3.1 Input

| Campo | Valore |
|---|---|
| File | `book-to-skill/input/python-crash-course.pdf` |
| Formato | PDF |
| Dimensione | 7.97 MB |
| Pagine | 554 |
| Capitoli reali | 20 (2 parti: Part I Basics ch1–11, Part II Projects ch12–20) |

### 3.2 Dipendenze e ambiente

Il libro è tecnico (contiene blocchi di codice Python, tabelle di metodi,
sintassi). La modalità tecnica di book-to-skill richiede **docling**,
che a sua volta richiede **torch**, **transformers**, **scipy**, **opencv**
e decine di altre dipendenze (~2.5 GB installati).

> ⚠️ **Docling NON va installato nell'ambiente Python globale.**
> Sporca l'ambiente di sistema, crea conflitti di versione e non è
> riproducibile. Va sempre usato un virtual environment isolato.

Per rispettare la policy di questo repository (ambiente isolato, riproducibile),
è stato creato un `virtualenv` dedicato nella cartella `book-to-skill/`:

```bash
# 1. Creare il virtual environment (dentro book-to-skill/)
python -m venv book-to-skill/.venv

# 2. Installare docling dentro il venv
book-to-skill/.venv/Scripts/pip install docling
# Tempo: ~10 minuti (torch da solo pesa 122 MB)
# Spazio occupato dal venv: ~2.5 GB
```

> **Nota per Windows.** Su Windows il comando di attivazione è
> `book-to-skill\.venv\Scripts\activate` (CMD) o
> `book-to-skill/.venv/Scripts/activate` (Git Bash).
> Le guide in questo repo usano la sintassi Git Bash (slash).

Verifica pre-estrazione con il flag `--check` integrato di book-to-skill:

```bash
book-to-skill/.venv/Scripts/python .agents/skills/book-to-skill/scripts/extract.py --check
```

Output rilevante:

```
PDF (text-heavy)
    ✗ python: pypdf
    ✗ python: pdfminer.six
    ✓ system: pdftotext (poppler-utils)
    → ready

PDF (technical: tables, code, formulas)
    ✗ python: docling                     ← <-- mancante, va installato
    → fallback available

MOBI / AZW / AZW3
    ✓ system: ebook-convert (Calibre)
    → ready
```

### 3.3 Estrazione

```bash
book-to-skill/.venv/Scripts/python .agents/skills/book-to-skill/scripts/extract.py \
  "book-to-skill/input/python-crash-course.pdf" \
  --mode technical --install-missing no
```

Tempo di estrazione: **~12 minuti** (docling ≈1.5s/pagina × 554 pagine, principalmente CPU).

Risultato:

| Metrica | Valore |
|---|---|
| Parole estratte | 182,536 |
| Token stimati | ~243K |
| Capitoli rilevati (raw) | 677 (falsi positivi — ogni sotto-intestazione) |
| Capitoli reali | 20 (identificati via scansione ToC) |
| ToC automatica | non rilevata (il PDF non aveva un TOC machine-readable) |

File generati in `%TEMP%\book_skill_work\`:

| File | Contenuto |
|---|---|
| `full_text.txt` | Testo unificato di tutte le fonti (243K token) |
| `metadata.json` | Statistiche aggregate (pagine, parole, token, fonti) |

> ⚠️ **677 capitoli rilevati è un falso positivo.** Docling tratta ogni
> heading `##` come potenziale capitolo. Il rilevamento automatico
> funziona bene con libri che hanno "Chapter N" esplicito; Python Crash
> Course usa un formato diverso (`## 1`, `## GETTING STARTED`, ecc.).
> La mappatura reale (20 capitoli) è stata fatta manualmente leggendo
> il Brief Contents del libro.

### 3.4 Stima costo (pre-generazione)

```
📖 Sources detected: 1 source
📄 Pages: 554 | Words: 182,536 | Total tokens: ~243K

💰 Estimated token cost:
   Input  (reading + prompts): ~316K tokens
   Output (skill files, ~20 chap): ~63K tokens
   Total: ~379K tokens

   Claude Sonnet 4.5 → ~$5.20 USD
   Claude Haiku 4.5  → ~$1.10 USD

📁 Files to generate:
   SKILL.md + 20 chapter files + glossary + patterns + cheatsheet
```

### 3.5 Generazione della skill

La generazione è stata fatta in **parallelo** usando 5 sotto-agenti:

| Agente | Compito | File generati |
|---|---|---|
| Agente 1 | File di supporto | `glossary.md`, `patterns.md`, `cheatsheet.md` |
| Agente 2 | Capitoli 1–5 | `ch01`–`ch05` |
| Agente 3 | Capitoli 6–10 | `ch06`–`ch10` |
| Agente 4 | Capitoli 11–15 | `ch11`–`ch15` |
| Agente 5 | Capitoli 16–20 | `ch16`–`ch20` |

**Strategia:** il testo estratto (`full_text.txt`, 243K token) è stato
suddiviso in 20 file separati (`chapters_raw/chNN-slug.txt`) usando
i confini di capitolo identificati manualmente. Ogni agente ha letto
solo i 5 file di competenza, senza mai caricare l'intero libro in
contesto — applicando il principio REPL-style della skill (Step 2.6).

Parametri di generazione:

| Parametro | Valore |
|---|---|
| `BOOK_TYPE` | `technical` |
| `DEPTH` | `study` (scelta utente: "Tutto") |
| Budget per capitolo | 2,000–3,000 token |
| Template | Core Idea → Frameworks → Concetti → Mental Models → Anti-pattern → Codice → Tabelle → Worked Example → Takeaways → Connects To |

### 3.6 Output finale

Dopo la generazione, i file sono stati copiati in entrambe le skill root
project-local:

```
.agents/skills/python-crash-course/    ← cross-agent
.claude/skills/python-crash-course/    ← Claude Code
```

---

<a name="struttura-della-skill-generata"></a>

## 4. Struttura della skill generata

```
python-crash-course/
├── SKILL.md                              # 12 KB — master file: core frameworks + indici
├── chapters/
│   ├── ch01-getting-started.md           #  4 KB
│   ├── ch02-variables-and-simple-data-types.md  #  7 KB
│   ├── ch03-introducing-lists.md         #  7 KB
│   ├── ch04-working-with-lists.md        #  8 KB
│   ├── ch05-if-statements.md             #  9 KB
│   ├── ch06-dictionaries.md              #  6 KB
│   ├── ch07-user-input-and-while-loops.md #  8 KB
│   ├── ch08-functions.md                 #  9 KB
│   ├── ch09-classes.md                   #  9 KB
│   ├── ch10-files-and-exceptions.md      # 10 KB
│   ├── ch11-testing-your-code.md         #  6 KB
│   ├── ch12-a-ship-that-fires-bullets.md #  8 KB
│   ├── ch13-aliens.md                    #  8 KB
│   ├── ch14-scoring.md                   #  9 KB
│   ├── ch15-generating-data.md           # 10 KB
│   ├── ch16-downloading-data.md          #  8 KB
│   ├── ch17-working-with-apis.md         #  8 KB
│   ├── ch18-getting-started-with-django.md #  9 KB
│   ├── ch19-user-accounts.md             #  9 KB
│   └── ch20-styling-and-deploying.md     # 11 KB
├── glossary.md                           #  5 KB — 50+ termini
├── patterns.md                           #  6 KB — 18 pattern
└── cheatsheet.md                         #  5 KB — tabelle decisionali
```

**Totale: ~160 KB su disco, ma il contesto paga solo il necessario.**
Caricare la skill senza argomenti costa ~4K token (core frameworks).
Chiedere un capitolo specifico costa ~4K (core) + ~2.5K (capitolo) = ~6.5K token.
Mai 243K tutti insieme.

### Cosa contiene ogni file

| File | Scopo | Token |
|---|---|---|
| `SKILL.md` | Core frameworks (9 modelli mentali), chapter index, topic index (42 voci), istruzioni d'uso | ~4K |
| `chNN-*.md` | Un capitolo: idea centrale, framework introdotti, concetti chiave, modelli mentali, anti-pattern, esempi di codice reali (sintassi preservata), tabelle di riferimento, worked example, takeaways, connessioni ad altri capitoli | 2–3K |
| `glossary.md` | 50+ termini in ordine alfabetico con definizione e riferimento al capitolo | ~1.2K |
| `patterns.md` | 18 pattern (try-except, pytest, game loop, MVT Django, list comprehension, refactoring, ecc.) | ~1.4K |
| `cheatsheet.md` | Regole decisionali ("Use X when Y"), alberi di scelta, soglie, code smells | ~1.2K |

---

<a name="utilizzo-della-skill-generata"></a>

## 5. Utilizzo della skill generata

La skill si invoca con il prefisso `/python-crash-course` seguito da
un topic, un framework, un numero di capitolo, o nessun argomento.

### Pattern d'uso

```
/python-crash-course                    # carica i core frameworks
/python-crash-course liste              # spiega le liste (carica ch03)
/python-crash-course classi             # spiega classi e OOP (carica ch09)
/python-crash-course django             # spiega Django (carica ch18)
/python-crash-course ch05               # carica il capitolo 5 (if statements)
/python-crash-course "what chapters?"   # elenca tutti i capitoli
```

### Casi d'uso documentati

Vedi [`book-to-skill/esempi-utilizzo-python-crash-course.md`](esempi-utilizzo-python-crash-course.md)
per 12 esempi completi in due scenari:

| Scenario | Esempi | File collegati |
|---|---|---|
| **Didattico** (5 esempi) | Spiegare liste con metafore, creare esercizi progressivi, analogie per OOP, correggere anti-pattern, preparare test automatici | [`liste-python-metafora-studenti.md`](liste-python-metafora-studenti.md) · [`classi-python-metafora-studenti.md`](classi-python-metafora-studenti.md) |
| **Professionale** (7 esempi) | Refactoring, strutturare Django, debug file I/O, scegliere strutture dati, code review, report matplotlib, spiegare game loop | — |

---

<a name="ambiente-virtuale-e-dipendenze"></a>

## 6. Ambiente virtuale e dipendenze

### 6.1 Perché un virtual environment separato

`docling` e le sue dipendenze (torch, transformers, scipy, opencv, rapidocr)
sono un intero ecosistema machine learning che:

- Pesa **~2.5 GB** installato
- Porta **90+ pacchetti** (torch 122 MB, scipy 37 MB, opencv 44 MB, numpy 12 MB…)
- Non serve a nient'altro in questo repository
- Creerebbe conflitti di versione con altri progetti Python

Installarlo nell'ambiente globale violerebbe la policy di isolamento
del repository (documentata in [`AGENTS.md`](../../.config/opencode/AGENTS.md)).

### 6.2 Setup

```bash
# Creare il venv (dentro book-to-skill/)
python -m venv book-to-skill/.venv

# Installare docling
book-to-skill/.venv/Scripts/pip install docling

# Verificare
book-to-skill/.venv/Scripts/python .agents/skills/book-to-skill/scripts/extract.py --check
```

Il `book-to-skill/.venv/` è già coperto dal pattern `.venv/` della root
`.gitignore` (che corrisponde a qualsiasi directory `.venv` a ogni
profondità — verificato con `git check-ignore`).

> ⚠️ Su Windows, il venv usa `python.exe` e `pip.exe` dentro
> `book-to-skill\.venv\Scripts\`. Da Git Bash i comandi vanno eseguiti con
> `./book-to-skill/.venv/Scripts/python` (slash forward, senza estensione —
> Git Bash risolve l'estensione `.exe`).

### 6.3 Riferimenti nel progetto

| Percorso | Contenuto |
|---|---|
| `book-to-skill/.venv/` | Ambiente isolato con docling + dipendenze |
| `.agents/skills/book-to-skill/` | Skill book-to-skill (cross-agent) |
| `.claude/skills/book-to-skill/` | Skill book-to-skill (Claude Code) |
| `.agents/skills/python-crash-course/` | Skill generata (cross-agent) |
| `.claude/skills/python-crash-course/` | Skill generata (Claude Code) |

---

<a name="esempi-e-materiale-didattico"></a>

## 7. Esempi e materiale didattico

La directory `book-to-skill/` contiene anche materiale didattico generato
usando la skill `python-crash-course`:

| File | Descrizione | Basato su |
|---|---|---|
| [`esempi-utilizzo-python-crash-course.md`](esempi-utilizzo-python-crash-course.md) | 12 esempi concreti (5 didattici + 7 professionali) di utilizzo della skill | Tutti i capitoli |
| [`liste-python-metafora-studenti.md`](liste-python-metafora-studenti.md) | Metafore per spiegare le liste a studenti delle superiori (zaino, autobus, scrivania, mazzo di carte) | Ch 3 |
| [`classi-python-metafora-studenti.md`](classi-python-metafora-studenti.md) | 6 livelli graduali di analogie per spiegare classi e OOP (stampino, cane, smartphone, studente, animali, auto elettrica) | Ch 9 |
| `input/` | File PDF usati come input per la conversione | — |

Ogni file didattico segue lo stile di Eric Matthes: parte da un'analogia
concreta dal mondo reale, mostra il codice, e solo dopo ricollega il
tutto al concetto astratto.

---

<a name="risorse"></a>

## 8. Risorse

- [Repo originale book-to-skill](https://github.com/virgiliojr94/book-to-skill) — virgiliojr94
- [Standard Agent Skills](https://github.com/agentskills/agentskills) — specifica aperta
- [Python Crash Course, 3rd Ed.](https://nostarch.com/python-crash-course-3rd-edition) — No Starch Press (ISBN 978-1-7185-0270-3)
- [Sito dell'autore (Eric Matthes)](https://ehmatthes.github.io/pcc_3e/) — risorse online del libro

---

*Generato il 17 luglio 2026 durante la conversione di Python Crash Course.*
*Ultima modifica: 17 luglio 2026.*
