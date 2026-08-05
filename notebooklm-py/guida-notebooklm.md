# notebooklm-py — Guida all'uso (CLI globale + skill per agenti)

> **Guida personale per installare e usare `notebooklm-py` come CLI globale e
> skill per agenti (Claude Code e OpenCode), con lo stato della
> sperimentazione in corso in questo repo. I comandi di installazione e
> verifica sono stati eseguiti e validati; l'autenticazione è stata
> completata con account Google (vedi §4) e i flussi di lavoro descritti
> nella §6 sono pronti per la sperimentazione.**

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
6. [Workflow tipici e casi d'uso](#workflow-tipici-e-casi-duso)
7. [Sperimentazione (stato attuale)](#sperimentazione)
8. [Comandi rapidi](#comandi-rapidi)
9. [Limiti noti](#limiti)
10. [Risorse](#risorse)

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

**Stato attuale: login eseguito con account Google (verificato con
`auth check --test`).** Il primo accesso apre un browser Google OAuth
(scaricando Chromium ~170 MB al primo utilizzo) e va fatto manualmente:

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

- **Operazioni lunghe senza bloccare**: lanciare `notebooklm generate ...
  --json`, leggere il `task_id` e affidare l'attesa a un subagent
  (`notebooklm artifact wait <id> -n <notebook_id> --timeout 1200`, poi
  `notebooklm download audio ./x.mp3 -a <id> -n <notebook_id>`).
- **Attesa sorgenti**: le sorgenti vanno indicizzate prima di chat/
  generazione (`notebooklm source wait <id>` o loop su
  `notebooklm source list --json`).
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

## 6. Workflow tipici e casi d'uso

Questa sezione descrive i flussi di lavoro più utili della skill e i relativi
casi d'uso, con il dettaglio dei parametri supportati dalla CLI 0.8.0. Si applica sia all'uso manuale da terminale sia all'orchestrazione da parte di un agente (OpenCode, Claude Code).

<a name="modello-notebook"></a>

### 6.1 Modello a notebook: destinazione dei documenti e riuso tra sessioni

Per usare correttamente i flussi è necessario prima comprendere il modello a
notebook:

- **I notebook vivono sull'account Google.** Si creano con
  `notebooklm create "Titolo"` (o con `notebooklm create "Titolo" --use`
  per crearli e renderli subito attivi); sono visibili anche nella web UI di
  NotebookLM/Gemini Notebook e restano disponibili tra sessioni e tra
  macchine, finché non vengono eliminati.
- **Non esiste un notebook "fisso" di destinazione per i documenti.** Ogni
  documento caricato con `notebooklm source add` finisce nel notebook
  *attivo* in quel momento: quello selezionato con `notebooklm use <id>`,
  oppure quello indicato esplicitamente con l'opzione `-n <id>` (o con la
  variabile d'ambiente `NOTEBOOKLM_NOTEBOOK`). La precedenza di risoluzione
  è: flag `-n` > variabile `NOTEBOOKLM_NOTEBOOK` > contesto attivo (`use`).
- **Il contesto attivo persiste localmente.** È salvato in
  `~/.notebooklm/profiles/<profilo>/context.json`; su una stessa macchina e
  con lo stesso profilo rimane valido tra sessioni, quindi il notebook
  selezionato con `use` resta attivo al riavvio. Non sopravvive però in
  ambienti sandbox che si azzerano, e più agenti paralleli che condividono
  un profilo possono sovrascriversi il file di contesto.
- **Il pattern raccomandato è sempre esplicito:** recuperare l'ID con
  `notebooklm list` e poi passare `-n <id>` su ogni comando (oppure
  `notebooklm use <id>` in contesti a singolo agente).

In sintesi: la skill non inserisce i documenti in un notebook predefinito;
se non viene specificato nulla, il documento finisce nel notebook del
contesto corrente. Per l'analisi di un documento il flusso consigliato
prevede la creazione di un notebook dedicato, e i notebook creati tramite la
skill si ritrovano nelle sessioni successive con `list` + `use`/`-n`.

<a name="prerequisiti"></a>

### 6.2 Prerequisiti comuni a tutti i flussi

- **Autenticazione verificata:** `notebooklm auth check --test --json` deve
  riportare `"status": "ok"` e `"checks.token_fetch": true`.
- **Notebook di destinazione:** `notebooklm create "..." --use` oppure
  `notebooklm use <id>`; in alternativa `-n <id>` su ogni comando.
  `notebooklm status` mostra il contesto attivo.
- **Le fonti vanno attese dopo il caricamento.** Chat e generazioni
  richiedono fonti indicizzate: `notebooklm source list --json` con
  `status: ready`, oppure `notebooklm source wait <id>`. Tempi tipici: da
  ~30 secondi a ~10 minuti per sorgente.
- **La generazione è asincrona per impostazione predefinita.**
  `notebooklm generate ...` senza `--wait` restituisce subito un `task_id`;
  per attendere il completamento si usa `--wait` (con `--timeout` e
  `--interval`) oppure `notebooklm artifact wait <id> -n <notebook>` da un
  subagent.
  Timeout predefiniti: 1200 s (audio), 1800 s (video), 3600 s (cinematic),
  300 s (quiz, flashcard, slide deck, infografica, tabella dati, report).
- **Prompt lunghi:** `--prompt-file percorso.txt` (mutualmente esclusivo
  con l'argomento posizionale) evita i limiti di lunghezza della riga di
  comando.
- **Rate limit:** `--retry N` riprova automaticamente con backoff
  esponenziale.

**Fonti miste.** `notebooklm source add` rileva il tipo automaticamente
(`url`, `file`, `youtube`, `text`):

| Tipo | Comando | Note |
|---|---|---|
| Pagina web | `notebooklm source add "https://..."` | gli host interni sono rifiutati per sicurezza (`--allow-internal` per forzarli) |
| File locale | `notebooklm source add ./documento.pdf` | PDF, testo, Markdown, Word, EPUB, audio, video, immagini; `--title` per un titolo personalizzato |
| YouTube | `notebooklm source add "https://youtube.com/..."` | basta l'URL del video |
| Testo incollato | `notebooklm source add "testo..."` | con `--title` per dargli un nome |
| Google Drive | `notebooklm source add-drive <id_file> "Titolo" --mime-type google-doc\|google-slides\|google-sheets\|pdf` | documento Drive per ID |
| Ricerca web | `notebooklm source add-research "query" --mode fast\|deep` | importa automaticamente le fonti trovate |

Limite di fonti per notebook: 50 (Standard), 100 (Plus), 300 (Pro),
600 (Ultra).

**Panoramica degli artefatti generabili** (dettagli nelle sottosezioni):

| Artefatto | Comando | Parametri chiave | Download |
|---|---|---|---|
| Audio overview | `notebooklm generate audio "<prompt>"` | `--format`, `--length`, `--language`, `-s` | `.mp3` |
| Slide deck | `notebooklm generate slide-deck "<prompt>"` | `--format`, `--length`, `--language`, `-s` (stile nel prompt) | `.pdf` / `.pptx` |
| Video | `notebooklm generate video "<prompt>"` | `--format`, `--style`, `--style-prompt`, `--language`, `-s` | `.mp4` |
| Mappa mentale | `notebooklm generate mind-map` | `--instructions`, `--kind`, `--language`, `-s` | `.json` |
| Report | `notebooklm generate report "<prompt>"` | `--format`, `--append`, `--language`, `-s` | `.md` |
| Flashcard | `notebooklm generate flashcards "<prompt>"` | `--quantity`, `--difficulty`, `-s` (senza `--language`) | `.json` / `.md` / `.html` |
| Quiz | `notebooklm generate quiz "<prompt>"` | `--quantity`, `--difficulty`, `-s` (senza `--language`) | `.json` / `.md` / `.html` |
| Infografica | `notebooklm generate infographic "<prompt>"` | `--orientation`, `--detail`, `--style`, `--language`, `-s` | `.png` |
| Tabella dati | `notebooklm generate data-table "<prompt>"` | `--language`, `-s` (prompt obbligatorio) | `.csv` |

<a name="analisi-documenti"></a>

### 6.3 Analisi di documenti caricati (fonti miste)

Caso d'uso principale: analizzare uno o più documenti caricati (PDF, URL,
YouTube, Drive, testo) con domande e citazioni, senza copiare i contenuti
nel contesto dell'agente ("zero-token research offload").

Flusso completo:

1. `notebooklm create "Analisi: <progetto>" --use` — notebook dedicato
2. `notebooklm source add ./documento.pdf` — file locale
3. `notebooklm source add "https://sito-di-riferimento.it"` — più tipi di
   fonte nello stesso notebook
4. `notebooklm source wait <id>` per ogni sorgente (o loop su
   `notebooklm source list --json` finché tutte hanno `status: ready`)
5. `notebooklm ask "Quali sono i punti chiave?" --json` — risposta con
   citazioni `[1]`, `[2]` e riferimenti alle fonti
6. `notebooklm ask "Quali sono gli argomenti principali?"` — per default la
   chat prosegue la stessa conversazione
7. `notebooklm ask "Sintetizza il documento" --save-as-note
   --note-title "Sintesi"` — salva la risposta come nota
8. `notebooklm history` per rileggere il dialogo; `notebooklm history
   --save` per salvarlo come nota

<a name="audio-overview"></a>

### 6.4 Audio overview (podcast)

`notebooklm generate audio "<prompt>" [opzioni]`

| Parametro | Valori | Note |
|---|---|---|
| Prompt | posizionale o `--prompt-file` | descrive tono e contenuti (es. "approfondimento sui capitoli 3 e 4") |
| `--format` | `deep-dive` (default), `brief`, `critique`, `debate` | stile della conversazione tra i conduttori |
| `--length` | `short`, `default`, `long` | durata dell'episodio |
| `--language` | codice lingua (es. `it`) | override della lingua globale per il singolo comando |
| `-s <id>` | ripetibile | limita la generazione alle fonti indicate |
| `-n <id>` | ID notebook | altrimenti il contesto attivo |

Esempio completo:

```
notebooklm generate audio "Approfondimento sulle conclusioni dello studio" --format deep-dive --length short --language it --wait
notebooklm download audio ./podcast.mp3
```

Nota sulla lingua: `notebooklm language set <codice>` è un'impostazione
**globale** per tutti i notebook dell'account; `--language` la sovrascrive
solo per il comando corrente. `notebooklm language list` elenca le 80+
lingue supportate.

<a name="presentazioni"></a>

### 6.5 Presentazioni (slide deck)

`notebooklm generate slide-deck "<prompt>" [opzioni]`

| Parametro | Valori | Note |
|---|---|---|
| Prompt | posizionale o `--prompt-file` | descrive contenuto, struttura e numero di slide; **stile e orientamento si guidano dal prompt** (es. "deck verticale 9:16 per mobile", "esattamente 8 pagine") perché non esiste un flag `--style` |
| `--format` | `detailed` (default), `presenter` | `presenter` include le note del relatore |
| `--length` | `default`, `short` | numero complessivo di slide |
| `--language` | codice lingua | override della lingua globale |
| `-s <id>` | ripetibile | fonti specifiche |

Download: `notebooklm download slide-deck ./presentazione.pdf` oppure
`--format pptx` per il file modificabile. Le singole slide si rivedono con
`notebooklm generate revise-slide "sposta il titolo in alto"
--artifact <id> --slide 0`; la revisione non cambia l'orientamento della
slide.

<a name="overview-video"></a>

### 6.6 Overview video

`notebooklm generate video "<prompt>" [opzioni]`

| Parametro | Valori | Note |
|---|---|---|
| Prompt | posizionale o `--prompt-file` | contenuto e tono (es. "spiegazione divertente per bambini di 5 anni") |
| `--format` | `explainer` (default), `brief`, `cinematic`, `short` | `cinematic` = documentario con filmati Veo 3; `short` = video breve verticale |
| `--style` | `auto`, `custom`, `classic`, `whiteboard`, `kawaii`, `anime`, `watercolor`, `retro-print`, `heritage`, `paper-craft` | stile visivo; ignorato da `cinematic` e `short` (stile fisso) |
| `--style-prompt` | testo libero | obbligatorio con `--style custom` (es. "diagrammi disegnati a mano") |
| `--language` | codice lingua | override della lingua globale |
| `-s <id>` | ripetibile | fonti specifiche |

`--format cinematic` richiede l'abbonamento Google AI Ultra, ignora
`--style`, impiega ~30–40 minuti (timeout predefinito 3600 s) ed è
disponibile anche come alias `notebooklm generate cinematic-video`.
Download: `notebooklm download video ./video.mp4`.

<a name="mappa-mentale"></a>

### 6.7 Mappa mentale

`notebooklm generate mind-map [opzioni]`

| Parametro | Valori | Note |
|---|---|---|
| `--instructions` | testo libero | il prompt che guida la generazione; la mappa mentale è l'unico tipo **senza argomento posizionale** |
| `--kind` | `interactive` (default), `note-backed` | `interactive` = artefatto di studio, atteso fino al completamento; `note-backed` = albero JSON sincrono |
| `--language` | codice lingua | override della lingua globale |
| `-s <id>` | ripetibile | fonti specifiche |

`--instructions` è applicato in modo affidabile dal tipo `interactive`; con
`note-backed` il server può ignorarlo. Esportazione:
`notebooklm download mind-map ./mappa.json` (JSON gerarchico, adatto a
strumenti di visualizzazione).

<a name="report"></a>

### 6.8 Report

`notebooklm generate report "<prompt>" [opzioni]`

| Formato (`--format`) | Descrizione |
|---|---|
| `briefing-doc` (default) | documento di riepilogo, stile briefing |
| `study-guide` | guida allo studio |
| `blog-post` | articolo in stile blog |
| `custom` | report personalizzato: il prompt posizionale è obbligatorio e definisce tutto |

| Parametro | Note |
|---|---|
| `--append` | aggiunge istruzioni extra al prompt incorporato dei formati predefiniti; **non ha effetto con `--format custom`** |
| `--language` | override della lingua globale |
| `-s <id>` | fonti specifiche |

I quattro formati corrispondono ai modelli della web UI; i formati proposti
automaticamente dall'intelligenza artificiale di NotebookLM nella web UI non
sono esposti come formati distinti nella CLI: si replicano con
`--format custom` e un prompt descrittivo. Per farsi suggerire il prompt
adatto al notebook si usa `notebooklm suggest-prompts` (con `--mode` per
scegliere la superficie: 1 audio deep-dive, 2 audio brief, 3 video
explainer, 4 domande di chat, 5 audio critique, 6 audio debate, 8 quiz,
9 flashcard, 10 video short). Download:
`notebooklm download report ./report.md`.

<a name="flashcard"></a>

### 6.9 Flashcard

`notebooklm generate flashcards "<prompt>" [opzioni]`

| Parametro | Valori | Note |
|---|---|---|
| Prompt | posizionale o `--prompt-file` | descrive l'argomento (es. "solo termini di vocabolario") |
| `--quantity` | `fewer`, `standard` (default), `more` | quantità relativa: **il numero esatto di schede non è configurabile**; un numero preciso si può richiedere nel prompt, ma senza garanzia |
| `--difficulty` | `easy`, `medium` (default), `hard` | livello di difficoltà |
| `-s <id>` | ripetibile | fonti specifiche |

Nota: `flashcards`, `quiz` e `revise-slide` **non accettano `--language`**;
il contenuto segue le fonti e l'impostazione globale. Download:
`notebooklm download flashcards ./schede.md --format markdown` (oppure
`json`/`html`).

<a name="quiz"></a>

### 6.10 Quiz

`notebooklm generate quiz "<prompt>" [opzioni]`

| Parametro | Valori | Note |
|---|---|---|
| Prompt | posizionale o `--prompt-file` | descrive l'argomento (es. "testa i concetti chiave") |
| `--quantity` | `fewer`, `standard` (default), `more` | numero di domande come quantità relativa (nessun conteggio esatto garantito) |
| `--difficulty` | `easy`, `medium` (default), `hard` | livello di difficoltà |
| `-s <id>` | ripetibile | fonti specifiche |

Anche `quiz` non accetta `--language`. `notebooklm suggest-prompts --mode 8`
fornisce prompt suggeriti per i quiz. Download:
`notebooklm download quiz ./quiz.json --format json` (oppure
`markdown`/`html`).

<a name="infografica"></a>

### 6.11 Infografica

`notebooklm generate infographic "<prompt>" [opzioni]`

| Parametro | Valori | Note |
|---|---|---|
| Prompt | posizionale o `--prompt-file` | descrive l'infografica (es. "includi statistiche e risultati chiave") |
| `--orientation` | `landscape` (default), `portrait`, `square` | orientamento |
| `--detail` | `concise`, `standard` (default), `detailed` | livello di dettaglio |
| `--style` | `auto`, `sketch-note`, `professional`, `bento-grid`, `editorial`, `instructional`, `bricks`, `clay`, `anime`, `kawaii`, `scientific` | stile visivo |
| `--language` | codice lingua | override della lingua globale |
| `-s <id>` | ripetibile | fonti specifiche |

Download: `notebooklm download infographic ./infografica.png`.

<a name="tabelle-dati"></a>

### 6.12 Tabelle dati

`notebooklm generate data-table "<prompt>" [opzioni]`

| Parametro | Note |
|---|---|
| Prompt | **obbligatorio**: descrive la tabella da creare (es. "confronto dei concetti chiave"); posizionale o `--prompt-file` |
| `--language` | override della lingua globale |
| `-s <id>` | fonti specifiche |

Download: `notebooklm download data-table ./tabella.csv`.

<a name="chat"></a>

### 6.13 Chat verso un notebook specifico

`notebooklm ask "<domanda>" [opzioni]`

| Parametro | Note |
|---|---|
| `-n <id>` | notebook di destinazione; per default il contesto attivo |
| *(nessun flag)* | la chat **riprende automaticamente l'ultima conversazione** del notebook |
| `-c <id>` | prosegue una conversazione specifica |
| `--new` | **distruttivo**: cancella la conversazione corrente lato server (i turni non sono recuperabili) prima della nuova domanda; richiede conferma, o `--yes` in modalità non interattiva |
| `-s <id>` (ripetibile) | risponde usando solo le fonti indicate |
| `--json` | risposta strutturata con citazioni e `source_id` dei riferimenti |
| `--save-as-note` | salva la risposta come nota, con i link alle citazioni quando presenti; `-t <titolo>` per un titolo personalizzato |
| `--prompt-file` | domanda lunga letta da file |

Comandi di supporto: `notebooklm suggest-prompts` per domande suggerite dal
notebook; `notebooklm history` per lo storico (`-l N` per i turni,
`--show-all` per il contenuto completo, `--save` per salvarlo come nota);
`notebooklm configure` per i modi di chat predefiniti (`default`,
`learning-guide`, `concise`, `detailed`), per la persona (`--persona`, fino
a 10.000 caratteri) e per la verbosità (`--response-length longer|shorter`).

<a name="pattern"></a>

### 6.14 Attese, download e pattern consigliati

- **Attesa artefatti:** `notebooklm artifact list --json` per lo stato;
  `notebooklm artifact wait <id> -n <notebook>` per bloccare fino al
  completamento (exit code 2 = timeout). Regola pratica: appena generato si
  usa   `notebooklm artifact poll <task_id>` (check singolo), una volta presente
  in `notebooklm artifact list` si usa `wait`.
- **Download:** `notebooklm download <tipo> <percorso>` con selezione
  `-a <id>`, `--all`, `--latest`, `--name`; i formati per tipo sono: slide
  `pdf`/`pptx`, quiz e flashcard `json`/`markdown`/`html`, tabella `csv`,
  mappa mentale `json`, report `md`, infografica `png`, audio `mp3`, video
  `mp4`.
- **Operazioni lunghe senza bloccare la conversazione:** lanciare
  `notebooklm generate ... --json`, leggere il `task_id` e affidare
  l'attesa a un subagent (`notebooklm artifact wait <task_id> -n <notebook>
  --timeout 1200`, poi `notebooklm download <tipo> <percorso> -a <id>
  -n <notebook>`).
- **Isolamento tra agenti paralleli:** passare sempre `-n <id>` esplicito,
  oppure usare profili separati (`notebooklm profile create <nome>` e
  `-p <nome>`, o la variabile `NOTEBOOKLM_PROFILE`) per evitare che più
  agenti si sovrascrivano il file di contesto.
- **Lingua:** impostazione globale con `notebooklm language set it`;
  `--language` è l'override per singolo comando (non disponibile su quiz,
  flashcard e revise-slide).
- **Rate limit:** audio, video, quiz, flashcard, infografiche e slide deck
  possono fallire; `--retry N` riprova automaticamente, altrimenti si
  attende 5–10 minuti prima di riprovare.

<a name="gestione"></a>

### 6.15 Elenco e cancellazione di notebook, fonti e artefatti

**Elenco dei notebook dell'account**

`notebooklm list [opzioni]`

| Opzione | Note |
|---|---|
| `--json` | output strutturato: `notebooks[]` con `id`, `title`, `is_owner`, `created_at` |
| `--limit N` | mostra al massimo N notebook |
| `--no-truncate` | non tronca la colonna Titolo |

Esempio: `notebooklm list --json` — gli ID elencati servono poi con
`notebooklm use <id>` o con l'opzione `-n <id>`.

**Elenco delle fonti di un notebook specifico**

`notebooklm source list [opzioni]`

| Opzione | Note |
|---|---|
| `-n <id>` | notebook di destinazione; per default il contesto attivo |
| `--json` | output strutturato: `sources[]` con `id`, `title`, `type`, `status` (indica anche se la fonte è pronta) |
| `--limit N` | limita il numero di fonti mostrate |
| `--no-truncate` | non tronca i titoli |
| `--label <id\|nome>` | elenca solo le fonti di un'etichetta |

**Elenco degli artefatti prodotti (audio overview, quiz, ecc.)**

`notebooklm artifact list [opzioni]`

| Opzione | Note |
|---|---|
| `-n <id>` | notebook di destinazione; per default il contesto attivo |
| `--type [all\|audio\|video\|slide-deck\|quiz\|flashcard\|infographic\|data-table\|mind-map\|report]` | filtra per tipo di artefatto (default: `all`) |
| `--json` | output strutturato: `artifacts[]` con `id`, `title`, `type`, `status` |
| `--limit N` / `--no-truncate` | come per le fonti |

Esempi:

```
notebooklm artifact list -n <id_notebook> --type audio --json
notebooklm artifact list -n <id_notebook> --type quiz
```

**Cancellazione di un notebook**

`notebooklm delete -n <id> [opzioni]` — elimina il notebook con tutti i
suoi contenuti (fonti, note, conversazioni, artefatti). Per default chiede
conferma; `-y` la salta in modalità non interattiva; con `--json` il flag
`-y` è comunque obbligatorio. Se viene cancellato il notebook attivo, il
contesto locale (`context.json`) viene ripulito automaticamente.

**Eliminazione di un artefatto in un notebook**

`notebooklm artifact delete <id_artefatto> -n <id_notebook> [opzioni]` —
elimina l'artefatto indicato (audio, quiz, flashcard, ecc.); anche in questo
caso la conferma è richiesta per default (o `-y`). Nota: la cancellazione di
una mappa mentale svuota il suo contenuto ma mantiene la voce in
`artifact list` — le mappe mentali sono memorizzate insieme alle note e
Google può ripulirle in seguito.

Per la cancellazione delle singole fonti esiste inoltre
`notebooklm source delete <id>` (o `notebooklm source delete-by-title
"Titolo esatto"`).

> ⚠️ **Comandi distruttivi.** `delete`, `artifact delete` e `source delete`
> rientrano nei comandi che la skill non esegue senza conferma esplicita
> dell'utente (vedi §5, regole di autonomia).

<a name="memoria-persistente"></a>

### 6.16 NotebookLM come memoria persistente: cosa è e cosa non è

L'idea di usare un notebook come memoria persistente dell'agente è
suggestiva: le decisioni si salvano come note (`ask --save-as-note`,
`history --save`, `note create`) e la chat del notebook fa da motore di
ricerca (`ask` con citazioni), con il vantaggio di tenere i contenuti fuori
dal contesto dell'agente (zero token) e di persistere tra sessioni e
macchine.

Va però chiarito che **NotebookLM non è un "second brain" in senso
stretto**, per queste ragioni:

1. **Il recupero non è deterministico.** Ogni lettura passa da un modello
   generativo (la chat): non c'è garanzia che una domanda restituisca
   sempre e solo il contenuto esatto memorizzato.
2. **La chat ha uno stato.** `ask` riprende automaticamente l'ultima
   conversazione; le interrogazioni di memoria si accumulano in un unico
   dialogo e `--new` è distruttivo (cancella la conversazione lato server).
3. **Tempi di indicizzazione.** Una nota appena salvata potrebbe non essere
   subito interrogabile.
4. **Limitazioni della piattaforma.** Rate limit di Google, limite di fonti
   per notebook (50 su Standard), lingua globale.
5. **Dati nel cloud.** Il notebook vive sull'account Google, non in locale,
   e le credenziali (`storage_state.json`) sono bearer.

Per una memoria vera dell'agente — recupero affidabile, dati locali, nessun
rate limit — servono strumenti pensati per questo, entrambi documentati in
questo repo:

- **LLM Wiki** ([`llm_wiki/README.md`](../llm_wiki/README.md)): knowledge
  base locale con ricerca semantica immediata;
- **gbrain** ([`gbrain/guida-gbrain.md`](../gbrain/guida-gbrain.md)):
  brain persistente per agenti con trust policy e sincronizzazione.

La divisione dei ruoli consigliata: la **memoria di lavoro** (decisioni,
preferenze, stato dei progetti) sta negli strumenti locali; NotebookLM
resta il **deposito tematico** dei contenuti analizzati e degli artefatti
generati (podcast, quiz, report, infografiche), interrogabile quando serve.
L'esperimento #4 della §7 rimane comunque valido per verificare nella
pratica l'affidabilità del flusso nota → interrogazione.

## 7. Sperimentazione (stato attuale)

Fasi previste, in ordine:

| # | Esperimento | Comando tipo | Stato |
|---|---|---|---|
| 1 | **Zero-token research offload** — fonti → analisi server-side, l'agente orchestra | `scripts/ricerca-e-sintesi.ps1` | ⏳ attende login |
| 2 | **Quiz di autovalutazione** — NotebookLM genera l'eval set dalle fonti | `notebooklm generate quiz` + `notebooklm download quiz --format markdown` | ⏳ |
| 3 | **Podcast da ricerca** | `notebooklm generate audio` + `notebooklm download audio` | ⏳ |
| 4 | **Memoria persistente** — salvataggio decisioni come note | `notebooklm ask --save-as-note` | ⏳ |
| 5 | **Fulltext e citazioni** — verifica `find_citation_context` | `notebooklm source fulltext` | ⏳ |

Tutti gli esperimenti producono output in `notebooklm-py/output/` e vengono
documentati qui, seguendo il pattern delle altre guide del repo.

### Script inclusi

- [`scripts/ricerca-e-sintesi.ps1`](scripts/ricerca-e-sintesi.ps1) — crea un
  notebook, lancia una ricerca deep, attende l'importazione e fa tre domande
  di sintesi salvando le risposte come note (demo del flusso "zero-token").

---

<a name="comandi-rapidi"></a>

## 8. Comandi rapidi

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

## 9. Limiti noti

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

## 10. Risorse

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
Login completato; la sezione sperimentazione si aggiorna man mano che gli
esperimenti della §7 vengono eseguiti.*
