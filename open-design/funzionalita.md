# Funzionalità di OpenDesign

OpenDesign è un workspace desktop **local-first** per progettare e generare
artefatti web con l'aiuto di agenti AI. Il risultato tipico è un artefatto
HTML/SVG/JSX/CSS visualizzabile nel browser e modificabile come normale codice
sorgente.

La versione documentata è **OpenDesign 0.25.0**.

## 1. Modello di lavoro

OpenDesign non è solo una chat: organizza il lavoro in **progetti** e
**artefatti**, e può orchestrare agenti diversi.

Sono supportate due modalità principali:

- **Agente CLI locale**: OpenDesign avvia un agente installato sulla macchina
  (Claude Code, Codex, OpenCode, DeepSeek Harness e altri) e gli passa il
  progetto, il prompt e il contesto operativo.
- **Provider API**: OpenDesign chiama direttamente un endpoint
  OpenAI-compatible o un provider integrato, senza avviare una CLI locale.

Le due modalità condividono progetti, artefatti e cronologia, ma hanno
configurazioni e credenziali separate.

## 2. Progetti e artefatti

- Un **progetto** contiene metadati, file sorgente e uno o più artefatti.
- Un **artefatto** ha un file di ingresso e può importare CSS, JavaScript,
  immagini e altri asset.
- La lettura di un artefatto può restituire in un colpo solo il file di ingresso
  e tutti i file collegati.
- I file possono essere letti, cercati, creati, sovrascritti ed eliminati.
- Il progetto attualmente aperto nell'app è esposto come **contesto attivo**:
  l'agente può leggere il progetto e il file selezionato senza chiedere il
  percorso.

## 3. Generazione e run

Il flusso tipico è:

1. Si descrive il risultato desiderato.
2. OpenDesign prepara un **brief** strutturato.
3. Un **run** commissiona la generazione all'agente scelto.
4. Il run può durare da pochi minuti a circa 30 minuti.
5. Al termine viene prodotto un `previewUrl` e i file dell'artefatto.
6. L'artefatto può essere ispezionato, modificato e rigenerato.

I run possono essere annullati. Lo stato e i file vengono recuperati tramite
API o interfaccia.

## 4. Design system

OpenDesign può associare al progetto un **design system** con:

- palette e token;
- tipografia;
- spaziature e regole di layout;
- voce e linee guida del brand;
- componenti e pattern ricorrenti.

La specifica del design system è esposta anche come risorsa MCP
(`od://design-systems/<id>/DESIGN.md`) per gli agenti che supportano le risorse
MCP.

## 5. Skill e plugin

OpenDesign ha un sistema di estensioni basato su:

- **skill**: procedure e conoscenze impacchettate, spesso con un file
  `SKILL.md`;
- **plugin**: workflow completi che possono includere atomi, scenari,
  pipeline e integrazioni;
- **plugin marketplace**: installazione e aggiornamento di plugin locali o
  remoti.

I plugin possono aggiungere capacità come import di codice, generazione di
asset, review, test, publishing e altre fasi di una pipeline di design.

## 6. Server MCP

OpenDesign espone un server MCP locale che permette a un altro agente di
lavorare sui progetti OpenDesign senza esportare manualmente uno ZIP.

### Tool esposti

La versione `0.2.0` del server espone **22 tool**, raggruppati così:

| Gruppo | Tool |
|---|---|
| Brief | `collect_brief`, `confirm_brief` |
| Progetti | `list_projects`, `get_project`, `get_active_context`, `create_project`, `delete_project` |
| File di progetto | `get_file`, `get_artifact`, `list_files`, `search_files`, `write_file`, `create_artifact`, `delete_file` |
| Generazione | `start_run`, `get_run`, `cancel_run` |
| Discovery | `list_skills`, `list_plugins`, `list_agents` |
| Cloud | `start_vela_login`, `get_vela_login_status` |

### Risorse MCP

Oltre ai tool, il server espone risorse come:

```text
od://design-systems/<id>/DESIGN.md
od://skills/<id>/SKILL.md
```

### Trasporto

Il server MCP viene avviato con:

```text
daemon-cli.mjs mcp
```

Supporta:

- discovery tramite sidecar/named pipe;
- `--daemon-url <url>`;
- variabile `OD_DAEMON_URL`;
- fallback storico su `http://127.0.0.1:7456`;
- bootstrap dell'app in modalità headless tramite variabili `OD_MCP_*`.

In ambienti sandbox che bloccano le named pipe, il discovery può non funzionare:
in quel caso va passato esplicitamente `--daemon-url` con la porta corrente del
daemon. Su questa macchina il daemon è su `http://127.0.0.1:60833`.

Per la gestione dei server MCP lato client (OpenCode, Claude Code, Codex,
DeepSeek Harness) vedere anche [`../mcps/README.md`](../mcps/README.md).

## 7. Contesto attivo e file

Il contesto attivo permette di:

- sapere quale progetto è aperto;
- sapere quale file è selezionato;
- leggere l'artefatto completo senza una sequenza di richieste file per file;
- scrivere nuovi file e crearne di nuovi nel progetto;
- cercare simboli, classi, testi o componenti nel progetto.

## 8. Cloud

OpenDesign può collegarsi a **OpenDesign Cloud**. Il login cloud è opzionale e
serve per funzionalità che richiedono un account, non per il lavoro puramente
locale.

## 9. CLI e modalità headless

L'installazione include un daemon e una CLI. Il daemon espone un'API HTTP locale
usata dall'app e dal server MCP. La CLI può:

- avviare il server MCP;
- interrogare il daemon;
- gestire progetti e file;
- avviare o monitorare run;
- funzionare senza aprire una finestra Electron, quando richiesto.

## 10. Limiti

- OpenDesign produce nativamente **HTML/SVG/JSX/CSS** visualizzabili nel
  browser, non direttamente `.pptx`, `.docx` o `.pdf`.
- Per ottenere formati binari bisogna esportare o convertire l'artefatto con
  strumenti esterni.
- Il server MCP è locale e richiede che il daemon OpenDesign sia attivo.
- L'integrazione con una CLI dipende dal contratto della versione CLI installata:
  OpenDesign 0.25.0 è stato scritto per OpenCode 1.18.x, non per OpenCode 2.x.
  Per questo è necessario lo shim descritto in
  [integrazione-opencode-cli.md](integrazione-opencode-cli.md).
