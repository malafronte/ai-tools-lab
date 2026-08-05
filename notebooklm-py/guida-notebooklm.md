# notebooklm-py — Guida all'uso (CLI globale + skill per agenti)

> **Guida personale per installare e usare `notebooklm-py` come CLI globale e
> skill per agenti (Claude Code e OpenCode), con lo stato della
> sperimentazione in corso in questo repo. I comandi di installazione e
> verifica sono stati eseguiti e validati; i flussi di lavoro dipendono
> dall'autenticazione, non ancora effettuata (vedi §4).**

Data: **5 agosto 2026** · Piattaforma: **Windows 11** · Shell: **PowerShell 7**

Versioni in uso: **notebooklm-py 0.8.0** · **uv 0.10.9** · **skill v0.8.0** (scope user)

Repo ufficiale: [github.com/teng-lin/notebooklm-py](https://github.com/teng-lin/notebooklm-py) · PyPI: [`notebooklm-py`](https://pypi.org/project/notebooklm-py/) · Licenza MIT

> **Nota (luglio 2026):** Google ha rinominato **NotebookLM** in **Gemini
> Notebook**. È lo stesso prodotto, i link esistenti reindirizzano e la
> libreria continua a funzionare invariata; il pacchetto conserva il nome
> `notebooklm-py`.

<a name="indice"></a>

1. [Cos'è](#cosè)
2. [Perché installazione globale e non per-repo](#perché-globale)
3. [Installazione](#installazione)
4. [Autenticazione e verifica](#autenticazione)
5. [Uso con Claude Code e OpenCode](#uso-agenti)
6. [Sperimentazione (stato attuale)](#sperimentazione)
7. [Comandi rapidi](#comandi-rapidi)
8. [Limiti noti](#limiti)
9. [Risorse](#risorse)

---

<a name="cosè"></a>

## 1. Cos'è

`notebooklm-py` è una **API Python non ufficiale** + **CLI** + **skill agente**
per Google NotebookLM: accesso programmatico completo alle funzionalità del
servizio — incluse capacità che la web UI non espone — tramite Python, shell
e agenti AI (Claude Code, Codex, OpenClaw, OpenCode).

### Cosa sa fare

| Categoria | Capacità |
|---|---|
| **Notebook** | creare, elencare, rinominare, eliminare |
| **Sorgenti** | URL, YouTube, file (PDF, testo, Markdown, Word, EPUB, audio, video, immagini), Google Drive, testo incollato; refresh, guida e fulltext |
| **Chat** | domande con **citazioni** sulle sorgenti, storico, persona, domande suggerite |
| **Note** | creare, elencare, rinominare, eliminare; salvare risposte e storico chat come note |
| **Ricerca** | agenti di ricerca web/Drive (modalità `fast`/`deep`) con importazione automatica |
| **Generazione** | Audio Overview (podcast), video, slide deck, infografiche, quiz, flashcards, report, data table, mind map |
| **Download** | tutti gli artefatti in locale (MP3, MP4, PDF, PPTX, PNG, CSV, JSON, Markdown); export batch (`--all`) |
| **Condivisione** | link pubblici/privati, permessi (viewer/editor) |

### Oltre la web UI

- download batch di tutti gli artefatti di un tipo;
- export di quiz/flashcard in JSON/Markdown/HTML (la web UI mostra solo la vista interattiva);
- mind map come JSON gerarchico (per strumenti di visualizzazione);
- data table come CSV;
- slide deck anche come PPTX modificabile;
- revisione di singole slide con prompt in linguaggio naturale;
- fulltext delle sorgenti indicizzate;
- salvataggio di interi dialoghi come note;
- condivisione programmatica dei permessi.

> ⚠️ **Libreria non ufficiale — usare a proprio rischio.** Usa API Google
> **non documentate** che possono cambiare senza preavviso. Non affiliata a
> Google. Soggetta a rate limit. Indicata per prototipi, ricerca e progetti
> personali.

---

<a name="perché-globale"></a>

## 2. Perché installazione globale e non per-repo

Decisione presa il 5 agosto 2026: **CLI e skill installate a livello
globale**, documentazione e sperimentazione nel repo (`notebooklm-py/`).

Motivazioni:

1. **La skill è un involucro sottile attorno a una CLI globale.** `notebooklm`
   deve comunque stare sul `PATH` di sistema (`uv tool install`, regola CLI di
   questo repo). Se la skill vivesse nel repo, ogni altro progetto avrebbe la
   skill ma non il CLI (o viceversa): skill e CLI devono stare allo stesso
   scope.
2. **È uno strumento cross-progetto.** NotebookLM è un servizio di conoscenza
   personale usabile da qualsiasi progetto, come `llm-wiki` o `gstack`, che
   già vivono globali. La skill non contiene nulla di specifico di questo repo.
3. **Il tool installa già globalmente di default:** `notebooklm skill install`
   punta a `~/.claude/skills` e `~/.agents/skills` — è il design previsto
   dall'autore. Per OpenCode basta copiarla in `~/.config/opencode/skills`.
4. **Il repo segue già questo pattern:** gbrain, llm_wiki, graphify sono
   strumenti globali con guida e ricette versionate nel repo.

**Quando invece avrebbe senso per-repo:** pinning di una versione per
progetto, condivisione con collaboratori via git, o contenuti skill
specifici del repo. Nessuno di questi casi si applica qui.

---

<a name="installazione"></a>

## 3. Installazione

### 3.1 CLI con `uv tool` (eseguito)

```powershell
# Installazione isolata con extra [browser] (serve per il login interattivo)
uv tool install "notebooklm-py[browser]"

# Verifica
notebooklm --version        # NotebookLM CLI, version 0.8.0 (8fb61cb1)
```

Installa tre eseguibili: `notebooklm` (CLI), `notebooklm-mcp` (server MCP) e
`notebooklm-server` (REST server locale).

Aggiornamento:

```powershell
uv tool upgrade notebooklm-py
```

> ⚠️ **Non installare da branch `main` del repo GitHub** (`pip install
> git+...`): può contenere modifiche non rilasciate. Usare sempre PyPI o un
> tag di release.

### 3.2 Skill per agenti (eseguito)

```powershell
# Installa in ~/.claude/skills/notebooklm e ~/.agents/skills/notebooklm
notebooklm skill install
#   Installed NotebookLM skill
#     Version: 0.8.0
#     Scope:   user
#     Claude Code: C:\Users\genna\.claude\skills\notebooklm\SKILL.md
#     Agent Skills: C:\Users\genna\.agents\skills\notebooklm\SKILL.md
```

**OpenCode** (non gestito dal comando): copia manuale nella directory delle
skill globali:

```powershell
Copy-Item -Recurse -Force "$env:USERPROFILE\.claude\skills\notebooklm" `
  "$env:USERPROFILE\.config\opencode\skills\notebooklm"
```

Alternativa equivalente via ecosistema skill:

```powershell
npx skills add teng-lin/notebooklm-py
```

La skill è un singolo file `SKILL.md` (708 righe, v0.8.0) contenente:
installazione, prerequisiti di autenticazione, regole di autonomia (cosa
eseguire senza conferma vs cosa chiedere prima), quick reference completa,
formati JSON di output, gestione errori ed exit code.

### 3.3 Dove vive ogni cosa

| Componente | Path | Scope |
|---|---|---|
| CLI `notebooklm` | venv `uv tool` (sul `PATH`) | globale |
| Skill Claude Code | `~/.claude/skills/notebooklm/` | globale |
| Skill Agent Skills | `~/.agents/skills/notebooklm/` | globale |
| Skill OpenCode | `~/.config/opencode/skills/notebooklm/` | globale |
| Credenziali | `~/.notebooklm/` (dopo il login) | globale |
| Documentazione | `notebooklm-py/guida-notebooklm.md` (questo repo) | per-repo |
| Sperimentazione | `notebooklm-py/scripts/` (questo repo) | per-repo |

---

<a name="autenticazione"></a>

## 4. Autenticazione e verifica

**Stato attuale: login NON ancora eseguito.** Il primo accesso apre un
browser Google OAuth (scaricando Chromium ~170 MB al primo utilizzo) e va
fatto manualmente:

```powershell
notebooklm login                        # flusso interattivo (browser)
# alternativa: riusare i cookie di un browser già loggato
# notebooklm login --browser-cookies chrome
```

Verifica dell'autenticazione — **usare sempre `--test`** (fa una chiamata di
rete, non si limita a leggere il file dei cookie):

```powershell
notebooklm auth check --test --json
# richiede: "status": "ok"  E  "checks.token_fetch": true

notebooklm list --json                  # elenco notebook (JSON valido)
```

Diagnostica generale:

```powershell
notebooklm doctor                       # stato profilo, auth, config
notebooklm doctor --fix                 # crea la directory del profilo
```

> ⚠️ **Sicurezza credenziali.** `storage_state.json` e
> `NOTEBOOKLM_AUTH_JSON` sono **credenziali bearer**: chi le possiede può
> agire come il proprio account Google. File con permessi `0600`, mai
> committare, non stamparle nei log.

Mantenimento sessione (per cron/scheduler):

```powershell
notebooklm auth refresh --quiet         # keepalive una tantum (SIDTS)
```

---

<a name="uso-agenti"></a>

## 5. Uso con Claude Code e OpenCode

La skill si attiva su richiesta esplicita (`/notebooklm`, "usa notebooklm")
o per intento ("crea un podcast su X", "riassumi questi URL", "genera un
quiz dalla mia ricerca", "aggiungi queste fonti a NotebookLM").

### Regole di autonomia (sintesi della SKILL.md)

**Esegue senza conferma:** `status`, `auth check/inspect/refresh`, `list`,
`source list`, `artifact list`, `language *`, `use`, `create`, `ask` (senza
`--save-as-note`), `suggest-prompts`, `history`, `source add`, `profile *`,
`doctor`.

**Chiede prima di eseguire:** `delete` e comandi distruttivi (richiedono
`--yes`), `generate *` (lunghi, possono fallire), `download *` (scrive su
disco), `wait` in conversazione principale, `ask --save-as-note` / `history
--save` (scrivono note).

### Pattern consigliati dalla skill

- **Operazioni lunghe senza bloccare**: lanciare `generate ... --json`,
  leggere il `task_id` e affidare l'attesa a un subagent
  (`artifact wait <id> -n <notebook_id> --timeout 1200`, poi
  `download audio ./x.mp3 -a <id> -n <notebook_id>`).
- **Attesa sorgenti**: le sorgenti vanno indicizzate prima di chat/
  generazione (`source wait <id>` o loop su `source list --json`).
- **Sicurezza parallela**: più agenti sullo stesso profilo si pestano i
  piedi sul context condiviso → passare sempre il notebook esplicito
  (`-n <id>`) invece di `use`, oppure isolare con `NOTEBOOKLM_PROFILE`.
- **Prompt lunghi**: usare `--prompt-file path.txt` (mutualmente esclusivo
  con l'argomento posizionale).

### MCP (opzionale, non configurato)

`notebooklm-mcp` è disponibile come eseguibile: espone la stessa funzionalità
come server MCP (stdio locale, o remoto dietro tunnel per claude.ai/ChatGPT).
Non è stato configurato in questa fase: la skill CLI copre l'uso da agenti.

---

<a name="sperimentazione"></a>

## 6. Sperimentazione (stato attuale)

Fasi previste, in ordine:

| # | Esperimento | Comando tipo | Stato |
|---|---|---|---|
| 1 | **Zero-token research offload** — fonti → analisi server-side, l'agente orchestra | `scripts/ricerca-e-sintesi.ps1` | ⏳ attende login |
| 2 | **Quiz di autovalutazione** — NotebookLM genera l'eval set dalle fonti | `generate quiz` + `download quiz --format markdown` | ⏳ |
| 3 | **Podcast da ricerca** | `generate audio` + `download audio` | ⏳ |
| 4 | **Memoria persistente** — salvataggio decisioni come note | `ask --save-as-note` | ⏳ |
| 5 | **Fulltext e citazioni** — verifica `find_citation_context` | `source fulltext` | ⏳ |

Tutti gli esperimenti producono output in `notebooklm-py/output/` e vengono
documentati qui, seguendo il pattern delle altre guide del repo.

### Script inclusi

- [`scripts/ricerca-e-sintesi.ps1`](scripts/ricerca-e-sintesi.ps1) — crea un
  notebook, lancia una ricerca deep, attende l'importazione e fa tre domande
  di sintesi salvando le risposte come note (demo del flusso "zero-token").

---

<a name="comandi-rapidi"></a>

## 7. Comandi rapidi

| Task | Comando |
|---|---|
| Autenticazione | `notebooklm login` |
| Verifica auth (rete) | `notebooklm auth check --test --json` |
| Elenca notebook | `notebooklm list` |
| Crea notebook | `notebooklm create "Titolo"` |
| Contesto | `notebooklm use <id>` · `notebooklm status` |
| Aggiungi sorgente | `notebooklm source add "https://..."` / `./file.pdf` |
| Ricerca web (fast/deep) | `notebooklm source add-research "query" [--mode deep] [--no-wait]` |
| Chat | `notebooklm ask "domanda"` (`--json` per le citazioni) |
| Chat → nota | `notebooklm ask "..." --save-as-note` |
| Genera podcast | `notebooklm generate audio "istruzioni" [--wait]` |
| Genera quiz | `notebooklm generate quiz --difficulty hard` |
| Genera slide deck | `notebooklm generate slide-deck` |
| Stato artefatti | `notebooklm artifact list` |
| Download | `notebooklm download audio ./out.mp3` · `quiz --format markdown ./quiz.md` |
| Export batch | `notebooklm download quiz --all` |
| Lingua artefatti | `notebooklm language list` · `notebooklm language set it` |
| Diagnostica | `notebooklm doctor [--fix]` |

**Exit code:** `0` successo · `1` errore (sorgente/artefatto non trovato,
rate limit) · `2` timeout (solo comandi `wait`).

---

<a name="limiti"></a>

## 8. Limiti noti

- **Rate limit di Google**: audio, video, quiz, flashcards, infografiche e
  slide deck possono fallire. Operazioni affidabili: notebook, sorgenti,
  chat, mind map, study guide, report, data table. Workaround: riprovare
  dopo 5–10 minuti o usare la web UI.
- **API non documentate**: Google può cambiare gli endpoint interni in
  qualsiasi momento (errore "RPC protocol error" → aggiornare la CLI).
- **Tempi di generazione** (indicativi): sorgenti 30 s–10 min · ricerca deep
  15–30+ min · quiz/flashcard 5–15 min · report 5–15 min · audio 10–20 min ·
  video 15–45 min.
- **Limiti sorgenti per notebook**: Standard 50, Plus 100, Pro 300, Ultra
  600 (non imposti dalla CLI, ma dall'account).
- **Lingua**: impostazione **globale** per tutti i notebook (override per
  comando con `--language`).
- Il rebranding "Gemini Notebook" non cambia il funzionamento.

---

<a name="risorse"></a>

## 9. Risorse

- [Repo ufficiale notebooklm-py](https://github.com/teng-lin/notebooklm-py) — GitHub
- [`SKILL.md` ufficiale](https://github.com/teng-lin/notebooklm-py/blob/main/SKILL.md) — fonte della skill installata
- [CLI reference](https://github.com/teng-lin/notebooklm-py/blob/main/docs/cli-reference.md) — documentazione completa dei comandi
- [Python API](https://github.com/teng-lin/notebooklm-py/blob/main/docs/python-api.md)
- [MCP guide](https://github.com/teng-lin/notebooklm-py/blob/main/docs/mcp-guide.md)
- [Troubleshooting](https://github.com/teng-lin/notebooklm-py/blob/main/docs/troubleshooting.md)
- [Quota & tier limits](https://github.com/teng-lin/notebooklm-py/blob/main/docs/quota-limits.md)
- [Installation guide](https://github.com/teng-lin/notebooklm-py/blob/main/docs/installation.md)
- Skill locale installata: `~/.claude/skills/notebooklm/SKILL.md`

---

*Generato il 5 agosto 2026 durante l'installazione di notebooklm-py 0.8.0
(CLI via uv tool + skill globali per Claude Code, Agent Skills e OpenCode).
Sezione sperimentazione da completare dopo l'autenticazione.*
