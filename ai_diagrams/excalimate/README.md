# Excalimate — da diagramma Excalidraw a video narrato

Documentazione completa della pipeline **diagramma → animazione → video narrato** basata su [excalimate/excalimate](https://github.com/excalimate/excalimate): le due skill personalizzate (`excalimate-animate-excalidraw` e `excalimate-narrated-video`), il MCP server, il TTS locale (VoiceBox), l'export video e il mux con FFmpeg.

> **TL;DR** — Il flusso completo è: l'utente ha un **argomento** con dei **documenti sorgente** (markdown, link web, cartella di file) → crea uno o più **file Excalidraw** (`.excalidraw`) → la skill **`excalimate-animate-excalidraw`** li trasforma in **animazioni mute** (progetti Excalimate V2 `.excalimate.json`, variante standard o cinematica) → la skill **`excalimate-narrated-video`** scrive il **testo narrato per ogni sezione** (usando i documenti sorgente originali), genera l'**audio** sezione per sezione tramite le **API di VoiceBox** (installato localmente, con voce clonata) e il MCP server, e infine produce il **video MP4 sincronizzato** con **FFmpeg**.

---

## Indice

- [Excalimate — da diagramma Excalidraw a video narrato](#excalimate--da-diagramma-excalidraw-a-video-narrato)
  - [Indice](#indice)
  - [1. La pipeline in sintesi](#1-la-pipeline-in-sintesi)
  - [2. Cos'è Excalimate](#2-cosè-excalimate)
    - [Architettura](#architettura)
    - [Differenza con gli altri tool Excalidraw](#differenza-con-gli-altri-tool-excalidraw)
    - [Il flusso V2: Magic → Sequence → Studio](#il-flusso-v2-magic--sequence--studio)
    - [Export e formati](#export-e-formati)
  - [3. Le due skill personalizzate](#3-le-due-skill-personalizzate)
    - [3.1 `excalimate-animate-excalidraw`](#31-excalimate-animate-excalidraw)
    - [3.2 `excalimate-narrated-video`](#32-excalimate-narrated-video)
  - [4. Il workflow tipico, passo per passo](#4-il-workflow-tipico-passo-per-passo)
    - [Passo 0 — Preparazione dei sorgenti](#passo-0--preparazione-dei-sorgenti)
    - [Passo 1 — Creazione dei file Excalidraw](#passo-1--creazione-dei-file-excalidraw)
    - [Passo 2 — Animazioni mute (skill `excalimate-animate-excalidraw`)](#passo-2--animazioni-mute-skill-excalimate-animate-excalidraw)
    - [Passo 3 — Video narrato (skill `excalimate-narrated-video`)](#passo-3--video-narrato-skill-excalimate-narrated-video)
    - [Passo 4 — Verifica e iterazione](#passo-4--verifica-e-iterazione)
  - [5. Skill `excalimate-animate-excalidraw` — guida completa](#5-skill-excalimate-animate-excalidraw--guida-completa)
    - [5.1 Prerequisiti](#51-prerequisiti)
    - [5.2 Invocazione e parametri](#52-invocazione-e-parametri)
      - [Parametri che puoi specificare](#parametri-che-puoi-specificare)
    - [5.3 Il workflow in 9 step](#53-il-workflow-in-9-step)
      - [Step 1 — Lettura e analisi](#step-1--lettura-e-analisi)
      - [Step 2 — Stripping elementi](#step-2--stripping-elementi)
      - [Step 3 — Rettangolo sfondo](#step-3--rettangolo-sfondo)
      - [Step 4 — Creazione scena](#step-4--creazione-scena)
      - [Step 4b — Camera frame (ENTRAMBE le varianti)](#step-4b--camera-frame-entrambe-le-varianti)
      - [Step 5 — Animazione reveal](#step-5--animazione-reveal)
      - [Step 6 — Clip range](#step-6--clip-range)
      - [Step 7 — Validazione](#step-7--validazione)
      - [Step 7b — Riallineamento degli `index` (ordine elementi) PRIMA di salvare](#step-7b--riallineamento-degli-index-ordine-elementi-prima-di-salvare)
      - [Step 8 — Camera cinematica (solo su richiesta)](#step-8--camera-cinematica-solo-su-richiesta)
      - [Step 9 — Export](#step-9--export)
    - [5.4 Output e visualizzazione](#54-output-e-visualizzazione)
    - [5.5 Cosa fa l'agente in base ai parametri](#55-cosa-fa-lagente-in-base-ai-parametri)
    - [5.6 Centratura, output e dimensioni del diagramma](#56-centratura-output-e-dimensioni-del-diagramma)
      - [Come avviene la centratura](#come-avviene-la-centratura)
      - [Quale output scegliere](#quale-output-scegliere)
      - [Dimensioni input ottimali per Full HD](#dimensioni-input-ottimali-per-full-hd)
    - [5.7 Regole critiche apprese dalla pratica](#57-regole-critiche-apprese-dalla-pratica)
    - [5.8 Troubleshooting](#58-troubleshooting)
  - [6. Skill `excalimate-narrated-video` — guida completa](#6-skill-excalimate-narrated-video--guida-completa)
    - [6.1 Prerequisiti e dipendenze](#61-prerequisiti-e-dipendenze)
      - [Requisiti minimi — la skill funziona anche senza la build locale](#requisiti-minimi--la-skill-funziona-anche-senza-la-build-locale)
      - [Opzionali (ognuno migliora un pezzo della pipeline)](#opzionali-ognuno-migliora-un-pezzo-della-pipeline)
      - [VoiceBox (il TTS locale)](#voicebox-il-tts-locale)
      - [Setup del venv per l'export automatico](#setup-del-venv-per-lexport-automatico)
    - [6.2 Parametri](#62-parametri)
    - [6.3 Fase 0 — Preflight](#63-fase-0--preflight)
    - [6.4 Fase 1 — `script.json` (testo narrato)](#64-fase-1--scriptjson-testo-narrato)
      - [Modalità di inserimento testo](#modalità-di-inserimento-testo)
      - [Linee guida di scrittura (livello)](#linee-guida-di-scrittura-livello)
    - [6.5 Fase 2 — TTS (VoiceBox / OpenAI / ElevenLabs)](#65-fase-2--tts-voicebox--openai--elevenlabs)
    - [6.6 Fase 3 — Retime dell'animazione sui timestamp speech](#66-fase-3--retime-dellanimazione-sui-timestamp-speech)
    - [6.7 Fase 4 — Validazione](#67-fase-4--validazione)
    - [6.8 Fase 5 — Export video (automatico; la build locale NON è obbligatoria)](#68-fase-5--export-video-automatico-la-build-locale-non-è-obbligatoria)
    - [6.9 Fase 6 — Mux audio+video con FFmpeg](#69-fase-6--mux-audiovideo-con-ffmpeg)
    - [6.10 Pipeline in un colpo solo](#610-pipeline-in-un-colpo-solo)
    - [6.11 Troubleshooting](#611-troubleshooting)
  - [7. La pipeline video+audio — concetti e proposta originale](#7-la-pipeline-videoaudio--concetti-e-proposta-originale)
    - [7.1 Architettura](#71-architettura)
    - [7.2 Script narrato](#72-script-narrato)
    - [7.3 Text-to-Speech](#73-text-to-speech)
    - [7.4 Timestamp](#74-timestamp)
    - [7.5 Retime](#75-retime)
    - [7.6 Export e mux](#76-export-e-mux)
    - [7.7 Considerazioni pratiche](#77-considerazioni-pratiche)
  - [8. Installazione locale dell'app Excalimate](#8-installazione-locale-dellapp-excalimate)
    - [8.1 Cosa fa l'app web (app.excalimate.com)](#81-cosa-fa-lapp-web-appexcalimatecom)
      - [Chi fa il lavoro di rendering?](#chi-fa-il-lavoro-di-rendering)
    - [8.2 Opzioni di installazione locale](#82-opzioni-di-installazione-locale)
    - [8.3 Requisiti](#83-requisiti)
    - [8.4 Step di installazione](#84-step-di-installazione)
    - [8.5 Note pratiche](#85-note-pratiche)
  - [9. FFmpeg, Lottie e i formati di animazione](#9-ffmpeg-lottie-e-i-formati-di-animazione)
    - [9.1 Le animazioni in generale](#91-le-animazioni-in-generale)
    - [9.2 Lottie](#92-lottie)
    - [9.3 Lottie e le animazioni nel contesto di Excalimate](#93-lottie-e-le-animazioni-nel-contesto-di-excalimate)
    - [9.4 FFmpeg](#94-ffmpeg)
      - [Installazione su Windows](#installazione-su-windows)
      - [Comandi essenziali applicati al nostro flusso](#comandi-essenziali-applicati-al-nostro-flusso)
    - [9.5 Riepilogo del flusso completo](#95-riepilogo-del-flusso-completo)
  - [10. Il MCP server: configurazione, tool e live preview](#10-il-mcp-server-configurazione-tool-e-live-preview)
    - [10.1 Le tre modalità d'uso](#101-le-tre-modalità-duso)
    - [10.2 Installazione e configurazione](#102-installazione-e-configurazione)
    - [10.3 I 35 tool MCP](#103-i-35-tool-mcp)
    - [10.4 Sicurezza del server HTTP](#104-sicurezza-del-server-http)
    - [10.5 Variabili d'ambiente e limiti](#105-variabili-dambiente-e-limiti)
  - [11. Work log e lesson learned](#11-work-log-e-lesson-learned)
    - [11.1 Installazione (MCP server e skill)](#111-installazione-mcp-server-e-skill)
    - [11.2 Animazione base e cinematica](#112-animazione-base-e-cinematica)
    - [11.3 Problemi risolti e lesson learned](#113-problemi-risolti-e-lesson-learned)
    - [11.4 Strumenti MCP utilizzati](#114-strumenti-mcp-utilizzati)
  - [12. Esempi e test](#12-esempi-e-test)
    - [12.1 `esempi/` — skill\_overview\_catppuccin](#121-esempi--skill_overview_catppuccin)
    - [12.2 `tests/` — ciclo dell'acqua](#122-tests--ciclo-dellacqua)
  - [13. Prompt di esempio](#13-prompt-di-esempio)
    - [Per la skill `excalimate-animate-excalidraw`](#per-la-skill-excalimate-animate-excalidraw)
    - [Per la skill `excalimate-narrated-video`](#per-la-skill-excalimate-narrated-video)
    - [Richieste di documentazione (storiche, hanno generato questa guida)](#richieste-di-documentazione-storiche-hanno-generato-questa-guida)
  - [14. Limiti, considerazioni e verdetto](#14-limiti-considerazioni-e-verdetto)
    - [Limiti e considerazioni](#limiti-e-considerazioni)
    - [Verdetto: quando conviene davvero](#verdetto-quando-conviene-davvero)
  - [15. Riferimenti](#15-riferimenti)
    - [Progetto](#progetto)
    - [Skill e tool collegati](#skill-e-tool-collegati)
    - [Documenti correlati nel repo](#documenti-correlati-nel-repo)

---

## 1. La pipeline in sintesi

```
                        ┌──────────────────────────────────────────────────┐
 ARGOMENTO             │ 1. excalidraw-diagram (disegno)                  │
 + documenti sorgente  │    → uno o più file .excalidraw                   │
 (markdown, link,      └──────────────────────┬───────────────────────────┘
  cartella di file)                            ▼
                        ┌──────────────────────────────────────────────────┐
                        │ 2. SKILL: excalimate-animate-excalidraw         │
                        │    → progetto animato .excalimate.json (V2)      │
                        │    (variante standard: reveal sequenziale        │
                        │     o cinematica: reveal + pan/zoom)             │
                        └──────────────────────┬───────────────────────────┘
                                               ▼
                        ┌──────────────────────────────────────────────────┐
                        │ 3. SKILL: excalimate-narrated-video              │
                        │    a. script.json (testo narrato per sezione,    │
                        │       sintetizzato dai documenti sorgente)       │
                        │    b. TTS via API VoiceBox locale (voce clonata) │
                        │       → *.wav per sezione + narration.wav        │
                        │       + sections.json (timestamp misurati)       │
                        │    c. retime dell'animazione sui timestamp       │
                        │       → <progetto>_narrated.excalimate.json      │
                        │    d. export MP4 (app locale o online)           │
                        │       → animation.mp4                            │
                        │    e. mux audio+video con FFmpeg                 │
                        │       → final.mp4 (video narrato sincronizzato)  │
                        └──────────────────────────────────────────────────┘
```

I tre ingredienti principali:

| Componente | Ruolo | Dove |
|---|---|---|
| **MCP server** `@excalimate/mcp-server` | Espone i 35 tool `excalimate_*` con cui l'agente crea scene, animazioni e camera | Configurato in `opencode.json` / `.claude/mcp.json`, avviato con `npx` |
| **Skill `excalimate-animate-excalidraw`** | Trasforma un `.excalidraw` statico in un progetto animato V2 | `.claude/skills/` + copia nel repo in `skills/` |
| **Skill `excalimate-narrated-video`** | Produce il video MP4 narrato (script → TTS → retime → export → mux) | `.claude/skills/` + copia nel repo in `skills/` |

Dipendenze di sistema per l'ultimo passo: **VoiceBox** (TTS locale con voce clonata, REST API su `127.0.0.1:17493`), **Python ≥ 3.9** (solo stdlib per gli script TTS/retime), **FFmpeg** (mux audio+video), **Node.js** (validazione col codec ufficiale), **Playwright + Chromium** nel venv della skill (export automatico), e opzionalmente **l'app Excalimate in locale** (`excalimate/excalimate` + `npm install`) per l'export offline.

---

## 2. Cos'è Excalimate

**[excalimate/excalimate](https://github.com/excalimate/excalimate)** (pacchetto npm `@excalimate/mcp-server`, **46★**, 52 commit, **v0.5.0**, licenza **MIT**) è un progetto community che si descrive così:

> *Turn hand-drawn Excalidraw diagrams into keyframe animations — timeline editor, camera animation, sequence reveals, and an MCP server for AI-driven creation with real-time live preview.*

La differenza fondamentale rispetto a tutti gli altri tool Excalidraw (la skill [`themed_excalidraw_diagram_skill`](../themed_excalidraw_diagram_skill/), l'[MCP ufficiale](../excalidraw_mcp/) e [yctimlin](../yctimlin_mcp_excalidraw/) — che producono tutti diagrammi *fermi*): **il prodotto finale non è un'immagine statica ma un'animazione**. Si parte dall'editor Excalidraw completo, si animano gli elementi con un **motore keyframe** proprietario (opacità, posizione, scala, rotazione, *draw progress* per le frecce), si aggiunge una **camera** con pan/zoom cinematografici, e si esporta in **MP4/WebM/GIF/SVG animato/Lottie/dotLottie**.

- **App ospitata**: [app.excalimate.com](https://app.excalimate.com) (SPA statica, tutto il rendering nel browser del cliente)
- **Nessuna API key**: il server MCP non ospita un modello e non invia il contenuto della scena a servizi AI
- ⚠️ Progetto **0.x** (non GA stabile), gran parte del codice scritto con AI (cauzione esplicitata nel README ufficiale), community giovane

### Architettura

```
excalimate/
├── src/                        # React web app (Vite + TypeScript)
│   ├── components/             # UI (Mantine + Tailwind CSS)
│   ├── core/                   # Animation engine, interpolation, playback
│   ├── stores/                 # Zustand state management
│   ├── services/               # Export pipeline, encryption, file I/O
│   └── hooks/                  # MCP live, hotkeys, auto-save
├── mcp-server/                 # MCP server (Node.js + Express)
│   └── src/server/             # Modular tool registrations
├── packages/
│   ├── project-schema/         # Shared V2 project codec and validation
│   ├── animation-core/         # Shared deterministic action compiler/runtime
│   ├── player-runtime/         # Hosted player package, sanitizer, playback
│   └── export-runtime/         # Unified export sampling and workers
├── skills/                     # AI skill definitions (16 skill ufficiali)
└── docs/                       # Design guidelines, plans
```

La separazione `packages/*` è la chiave dell'architettura V2: lo **stesso schema** (`@excalimate/project-schema`) e lo **stesso motore deterministico** (`@excalimate/animation-core`) alimentano sia la web app sia il MCP server — un'animazione creata via AI (MCP) è **identica** a quella creata a mano nell'app.

Stack: React 19 · Excalidraw 0.18 · Zustand · motore keyframe custom · export WebCodecs (MP4/WebM) + gif.js + SVG · Web Crypto API (AES-256-GCM) · Node.js/Express/MCP SDK · Vite 7 · Cloudflare Pages/Workers/R2.

### Differenza con gli altri tool Excalidraw

| Aspetto | Skill Excalidraw | MCP ufficiale | yctimlin | **Excalimate** |
|---|---|---|---|---|
| **Prodotto** | file `.excalidraw` (statico) | immagine nella chat | file `.excalidraw` (statico) | **animazione** (video/GIF/SVG animato) |
| **Editor** | nessuno (solo JSON) | Excalidraw embedded | canvas server locale | Excalidraw 0.18 completo + timeline |
| **Animazione** | ❌ | ❌ | ❌ | ✅ keyframe + camera |
| **Export** | `.excalidraw` | PNG/SVG/`.excalidraw` | `.excalidraw`/`.excalidraw.md` | **MP4/WebM/GIF/SVG/Lottie/dotLottie** |
| **Funziona in OpenCode** | ✅ | ❌ | ✅ | ✅ |
| **Live preview AI** | ❌ | ✅ (embedded) | screenshot | ✅ (SSE verso app) |

**In sintesi**: Excalimate è **complementare**, non alternativo: gli altri fanno diagrammi fermi, Excalimate li fa **muovere**. Se serve un video esplicativo, una GIF animata o un reveal sequenziale → Excalimate.

### Il flusso V2: Magic → Sequence → Studio

La web app offre un **creator progressivo** a tre livelli:

1. **Magic Canvas** — auto-animate (ricetta deterministica sulla topologia), preset (fade, draw, pop, slide direzionale), Smart Transition. Un clic per un'animazione decente.
2. **Sequence** — riordina le azioni e regola il timing in **linguaggio naturale** (*after* / *with* l'azione precedente).
3. **Studio** — la timeline avanzata: keyframe custom, clip range, camera, controlli per-traccia.

Principio **action-first**: preferire le **azioni strutturate** (`auto_animate`, `apply_animation_preset`, `upsert_action_sequence`, `create_camera_move`) ai keyframe grezzi. Le azioni gestite rifiutano di sovrascrivere keyframe custom (li marcano `customized`) e usano lo stesso core deterministico dell'app.

### Export e formati

| Formato | Tecnologia | Uso tipico |
|---|---|---|
| **MP4** | WebCodecs + `mp4-muxer` | ✅ **il formato della pipeline video narrato** (mux con ffmpeg) |
| **WebM** | WebCodecs + `webm-muxer` | video web, peso ridotto |
| **GIF** | `gif.js` | animazione loop senza audio, docs/chat |
| **SVG animato** | SVG nativo | vettoriale scalabile, embedded |
| **Lottie** | `@dotlottie/dotlottie-js` | animazione multipiattaforma (web/mobile) |
| **dotLottie** | `@dotlottie/dotlottie-js` | Lottie compresso, runtime ospitato |

> **Punto chiave**: la stessa animazione può essere consegnata in due "mondi": **video** (MP4/WebM, da montare con la narrazione via FFmpeg) oppure **vettoriale** (SVG/Lottie/dotLottie, da incorporare in app/web con un player).

---

## 3. Le due skill personalizzate

Sono state create **due skill** per coprire il flusso completo, installate in `.claude/skills/` (e sincronizzate nel repo in [`skills/`](skills/)):

| Skill | Input | Output | Si occupa di |
|---|---|---|---|
| **`excalimate-animate-excalidraw`** | un file `.excalidraw` statico | un progetto animato `.excalimate.json` (V2) | stripping elementi, sfondo, camera frame, reveal sequenziale, variante cinematica con pan/zoom, export V2 valido |
| **`excalimate-narrated-video`** | un progetto `.excalimate.json` V2 animato + i documenti sorgente (o testo fornito) | un **video MP4 narrato** (`final.mp4`) sincronizzato con l'animazione | script narrato per sezione, TTS (VoiceBox locale di default, con voce clonata), retime dell'animazione sui timestamp speech, export video automatico (Playwright + app locale/online), mux FFmpeg |

### 3.1 `excalimate-animate-excalidraw`

Trasforma un diagramma Excalidraw statico in un progetto animato Excalimate con:

- **Reveal sequenziale**: gli elementi appaiono uno alla volta seguendo l'ordine logico di presentazione (azioni `fade` gestite via `upsert_action_sequence`)
- **Variante cinematica** (opzionale): pan e zoom della camera che seguono le sezioni come farebbe un presentatore umano (keyframe camera con scale < 1.0 = zoom IN)
- **Output importabile** in [app.excalimate.com](https://app.excalimate.com) per playback ed export video
- **Dimensione configurabile** con default **Full HD 1920×1080** (la risoluzione di export segue il camera frame)

Guida completa: [sezione 5](#5-skill-excalimate-animate-excalidraw--guida-completa).

### 3.2 `excalimate-narrated-video`

Chiude la pipeline in tre fasi (il workflow che la skill `excalimate-animate-excalidraw` apre):

1. dal diagramma animato + documentazione (o testo fornito) produce il **testo narrato per ogni sezione** dell'animazione (`script.json`)
2. genera l'**audio per ogni sezione** tramite il **TTS locale VoiceBox** (API REST su `127.0.0.1:17493`, voce clonata; engine di default **Chatterbox**, alternativa Qwen3-TTS) — oppure OpenAI/ElevenLabs per chi non può eseguire VoiceBox
3. **retime** l'animazione sui timestamp speech misurati, **esporta** il video (automatico con Playwright, fallback manuale) e fa il **mux** con FFmpeg → `final.mp4`

I timestamp sono **esatti per costruzione** (generazione per sezione + durata misurata), quindi non serve l'allineamento word-level (Whisper) previsto in altre varianti di pipeline.

Guida completa: [sezione 6](#6-skill-excalimate-narrated-video--guida-completa).

---

## 4. Il workflow tipico, passo per passo

Scenario di riferimento: l'utente ha un **argomento** che vuole trasformare in un video didattico, di cui possiede i **file sorgente** — markdown, link web, o una cartella di documenti.

### Passo 0 — Preparazione dei sorgenti

Raccogliere la documentazione dell'argomento (es. un file `.md`, un link web, una cartella di note). Sarà usata due volte: per disegnare i diagrammi e, in seguito, per sintetizzare la narrazione.

### Passo 1 — Creazione dei file Excalidraw

Si creano **uno o più file Excalidraw** (`.excalidraw`) che rappresentano l'argomento: un diagramma per concetto, sezione o livello di dettaglio. Si può disegnare nell'editor Excalidraw (app o VS Code) oppure farli generare all'agente con la skill diagrammatica appropriata. Esempi reali in questo repo:

- `esempi/skill_overview_catppuccin.excalidraw` — panoramica di una skill, tema Catppuccin Mocha, 75 elementi in 5 sezioni + titolo
- `ai_diagrams/excalidraw/tests/ciclo_acqua_test/ciclo_acqua_catppuccin.excalidraw` — il ciclo dell'acqua (fonte dei test in `tests/`)

### Passo 2 — Animazioni mute (skill `excalimate-animate-excalidraw`)

A partire dai file Excalidraw vengono create le **animazioni mute**: progetti `.excalimate.json` V2 con reveal sequenziale (variante standard) e, opzionalmente, camera cinematica con pan/zoom. Esempio di prompt (vedi [sezione 13](#13-prompt-di-esempio)):

> "Anima `ciclo_acqua_catppuccin.excalidraw` in versione cinematica"

### Passo 3 — Video narrato (skill `excalimate-narrated-video`)

Usando **anche i riferimenti ai documenti iniziali** che hanno generato i file Excalidraw:

1. **Script** — la skill genera il testo da utilizzare per ogni sezione che verrà descritta nell'animazione (`script.json`): un paragrafo per ogni gruppo di reveal, seguendo l'ordine di presentazione, sintetizzando (non copiando) i documenti sorgente. Livelli: `brief` / `normal` (default) / `detailed`.
2. **TTS** — tramite le API di **VoiceBox** (che deve essere **installato localmente** — vedi [dipendenze](#61-prerequisiti-e-dipendenze)) viene generato l'**audio per ogni sezione** con la voce clonata dell'utente; gli audio vengono concatenati con pause misurate → `narration.wav` + `sections.json` (timestamp assoluti per sezione).
3. **Retime** — l'animazione viene ricalcolata sui timestamp speech (azioni `absolute`, camera che arriva 250 ms prima del contenuto, apertura su vista totale, pullback finale).
4. **Export** — il progetto retimato viene esportato in MP4 (automatico via Playwright con l'app locale o online; fallback manuale).
5. **Mux** — FFmpeg unisce `animation.mp4` + `narration.wav` → **`final.mp4`** (video narrato sincronizzato).

### Passo 4 — Verifica e iterazione

Controllo a orecchio della sincronizzazione; se il pacing non convince si itera dalla fase 1 (testo) o 3 (pause/retime) **senza rigenerare l'audio** (`--skip-existing`).

---

## 5. Skill `excalimate-animate-excalidraw` — guida completa

Guida pratica per animare un diagramma Excalidraw (`.excalidraw`) con Excalimate, usando la skill installata in `.claude/skills/excalimate-animate-excalidraw/` (copia nel repo: [`skills/excalimate-animate-excalidraw/`](skills/excalimate-animate-excalidraw/)).

### 5.1 Prerequisiti

| Requisito | Stato |
|-----------|-------|
| `@excalimate/mcp-server` configurato in `opencode.json` | ✅ già fatto |
| `@excalimate/mcp-server` configurato in `.claude/mcp.json` (Claude Code) | ✅ già fatto |
| Tool `excalimate_*` disponibili nella sessione | ⚠️ richiede **riavvio di OpenCode/Claude Code** dopo la config |
| Skill installata in `.claude/skills/excalimate-animate-excalidraw/` | ✅ già fatto |

**Verifica rapida**: chiedi all'agente di chiamare `excalimate_read_me` — se risponde con la documentazione V2, il server è attivo.

### 5.2 Invocazione e parametri

La skill si attiva con richieste in linguaggio naturale. Esempi:

```
"Anima il diagramma foo.excalidraw"
"Prendi bar.excalidraw e crea una presentazione animata"
"Crea una versione cinematica con pan e zoom di baz.excalidraw"
```

#### Parametri che puoi specificare

| Parametro | Valori | Default |
|-----------|--------|---------|
| `output_size` | `1920×1080` (Full HD) / `1280×720` / `3840×2160` / custom | **`1920×1080` (Full HD)** |
| `cinematic` | `sì` / `no` | `no` (solo reveal) |
| `zoom_level` | `gentle` (meno zoom) / `moderate` (più zoom) | `gentle` |
| `reading_time` | ms finali di lettura | 3000 |
| `stagger` | ms tra elementi dello stesso gruppo | 80 |
| `transition_speed` | ms per transizione camera | 600 |

> `output_size` imposta la larghezza del camera frame (16:9) e **la risoluzione di export segue il camera frame**: Full HD di default in entrambe le varianti (standard e cinematica). Il rettangolo sfondo e gli zoom vengono calcolati su questa dimensione.

Esempi con parametri:

```
"Anima diagram.excalidraw in versione cinematica con zoom gentle"
"Creare presentazione da skill_overview_catppuccin.excalidraw, cinematic, 3s di lettura finale"
```

### 5.3 Il workflow in 9 step

#### Step 1 — Lettura e analisi
L'agente legge il file `.excalidraw` e identifica: struttura logica (sezioni/gruppi), ID elementi, bounding box dei gruppi, colore sfondo, tipi di elemento.

#### Step 2 — Stripping elementi
Gli elementi Excalidraw vengono ridotti al formato minimo accettato da Excalimate (`id`, `type`, `x`, `y`, `width`, `height`, `strokeColor`, `backgroundColor`, `fillStyle`, `strokeWidth`, `opacity: 100`, `groupIds`, `angle` + campi specifici per text/arrow/line). Dettagli in `references/element-and-background.md` della skill.

#### Step 3 — Rettangolo sfondo
L'`appState.viewBackgroundColor` di Excalidraw **non viene renderizzato** da Excalimate. Serve un rettangolo sfondo manuale come primo elemento. Le dimensioni dipendono da `output_size` (default **1920×1080 Full HD**):
- **Standard**: copre l'area visibile della camera (`x = CX - W/2`, `y = CY - H/2`, `w = W`, `h = H`)
- **Cinematic**: copre l'**unione di tutte le aree visibili** durante pan/zoom + margine

#### Step 4 — Creazione scena
```
clear_scene → create_scene (sfondo + titolo) → add_elements per sezione
```

#### Step 4b — Camera frame (ENTRAMBE le varianti)
`set_camera_frame` con la dimensione di output configurata — **anche per la variante standard** (altrimenti vale il default server 1280×720):

```
set_camera_frame { x: centroide_contenuto, y: centroide_contenuto, width: OUTPUT_WIDTH, aspectRatio: "16:9" }
```

- Il centro della camera frame va messo sul **centroide del contenuto** (`((minX+maxX)/2, (minY+maxY)/2)` degli elementi, escluso lo sfondo) — è così che il diagramma risulta centrato nell'output
- La **risoluzione di export segue il camera frame** (width × 16:9)

#### Step 5 — Animazione reveal
`upsert_action_sequence` con azioni `fade`:
- Prima azione: `startMode: "absolute"`, `startMs: 200-500`
- Azioni successive: `startMode: "absolute"` con tempi espliciti (per sincronizzare con la camera) **oppure** `afterPrevious` (chaining automatico)
- Durata per gruppo: 400-700 ms · Stagger: 70-150 ms

#### Step 6 — Clip range
`set_clip_range` con +2-3 s finali di lettura.

#### Step 7 — Validazione
`validate_project` → deve restituire `valid V2`.

#### Step 7b — Riallineamento degli `index` (ordine elementi) PRIMA di salvare
Il MCP server assegna `index` sequenziali (`a0`, `a1`, … `aN`). Il formato Excalidraw `fractional-indexing` **rifiuta chiavi la cui parte frazionaria termina con `0`**: con più di ~62 elementi le chiavi diventano a 3+ caratteri e invalide (`a90`, `a100`, `a110`, …) → l'app mostra un *infinite spinner* sull'import. Eseguire sempre il re-index sul file composto:

```
cd tools && npm install          # one-time (installa @excalimate/project-schema + fractional-indexing)
node tools\reindex_project.mjs <project>.excalimate.json     # fix + validate, rifiuta di salvare se invalido
node tools\validate_project.mjs <project>.excalimate.json    # deve stampare VALID
```

#### Step 8 — Camera cinematica (solo su richiesta)
`add_camera_keyframes_batch` sui keyframe creati dallo Step 4b:
- **Scale < 1.0 = zoom IN** (mai > 1.0 tranne la vista totale)
- **Apertura**: hold esplicito della vista totale per 2-2.7 s (stessi valori del t=0 a t≈2400) prima di qualsiasi movimento — senza, la camera deriva
- Zoom sul titolo opzionale (500-600 ms) solo dopo l'hold
- Camera arriva **200-300 ms prima** del contenuto della sezione
- **Hold keyframes** (stessa posizione a tempi diversi) per sezioni lunghe > 1500 ms
- Transizioni: pan 500-700 ms, **pullback finale ~3 s totali** (hold ~1 s + zoom out lento 1.5-2.5 s) — mai terminare bruscamente

#### Step 9 — Export
```
save_checkpoint → get_scene → get_timeline → compone il file V2
```
Il file V2 richiede: `version: "2.0.0"` (stringa!), `metadata` completo, `scene: {elements, appState, files}`, `timeline`, `playback: {clipStart, clipEnd, cameraFrame}`, `authoring`. Dettagli in `references/v2-project-format.md` della skill.

### 5.4 Output e visualizzazione

**File prodotti**: `.excalimate.json` (progetto V2 animato), accanto al file sorgente o in una cartella `esempi/`.

**Per vedere l'animazione**:
1. Vai su [app.excalimate.com](https://app.excalimate.com)
2. **File → Import** → seleziona il `.excalimate.json`
3. Premi **Play** nella timeline
4. Per video/GIF: **Export** nell'app (richiede browser — il server MCP non può esportare video)

### 5.5 Cosa fa l'agente in base ai parametri

| Richiesta | Comportamento |
|-----------|---------------|
| "anima" (semplice) | Reveal fade sequenziale, camera fissa, output Full HD (1920×1080) di default |
| "cinematica" / "pan e zoom" | Reveal + camera che segue le sezioni, sfondo oversize calcolato sull'output (Full HD di default) |
| "output 4k" / "1280×720" | Regola il camera frame (e quindi la risoluzione di export) alla dimensione richiesta |
| "zoom gentle" | Comfort factor 1.3× sul minimo necessario (meno zoom, più margine, testo ben leggibile) |
| "zoom moderate" | Comfort factor 1.05× (zoom più stretto, rischio elementi tagliati se il bounding box è verificato male) |
| "sincronizzata con audio" | Passa a timing assoluto allineato ai timestamp speech (vedi [sezione 7](#7-la-pipeline-videoaudio--concetti-e-proposta-originale)) |

> Nota: le scale degli zoom **dipendono dalla dimensione di output** (es. su Full HD le sezioni stanno tipicamente in 0.25-0.55, non 0.55-0.78 come col vecchio frame 1340). La skill le calcola dalla formula `max(bw/(W×0.8), bh/(H×0.8)) × comfort_factor`.

### 5.6 Centratura, output e dimensioni del diagramma

#### Come avviene la centratura

Il camera frame è una **finestra in coordinate di scena**: `(x, y)` è il **centro** della finestra, `width` ne è la larghezza (altezza = width × 9/16). Il diagramma risulta centrato nell'output perché il **centro della finestra coincide con il centroide del contenuto** (`set_camera_frame { x: centroide, y: centroide, width: output }`). Il contenuto non viene mai spostato — è la finestra che si allinea a lui. Le aree vuote attorno al contenuto dentro la finestra sono coperte dal rettangolo sfondo (per questo `__bg__` copre la *finestra*, non solo il contenuto).

#### Quale output scegliere

| Output | Quando |
|--------|--------|
| **1920×1080 (default)** | Video/presentazioni e pipeline narrata. Miglior compromesso qualità/tempo/RAM |
| **1280×720** | Presentazioni leggere, export veloce, o contenuti che già riempiono il frame a Full HD |
| **3840×2160** | Solo se il deliverable finale è 4K (≈4× RAM e tempo di export) |

#### Dimensioni input ottimali per Full HD

Conta il **bounding box degli elementi** (la "canvas" del file `.excalidraw` non è autorevole):

- **Ottimale**: contenuto ≈ **1600-1920 unità di scena** di larghezza, aspect ~16:9 → la vista totale riempie il frame, zoom minimi sulle sezioni
- **Buono**: 1280-1600 (riempie 67-83%) — è il caso del diagramma Catppuccin (1300×660)
- **Piccolo** (< 1000): tanto sfondo vuoto e zoom profondi → preferire output 1280×720 o allargare la canvas
- **Più grande dell'output**: la vista totale taglia il contenuto → output più grande o presentazione a pan

**Testo**: a scale 1.0, `fontSize` ≈ pixel di output (font 30px rende ~30px a vista totale). Contenuti 1300-1600 wide con font 12-30px sono il punto dolce per Full HD: il testo dei dettagli diventa leggibile quando la camera zooma nelle sezioni.

### 5.7 Regole critiche apprese dalla pratica

1. **Direzione della scala camera**: `scale < 1.0` = zoom IN (viewport più piccolo, contenuto più grande); `scale > 1.0` = zoom OUT. Mai usare scale > 1.0 tranne la vista totale iniziale/finale (1.0).
2. **Opacità elementi**: mai impostare `opacity` sugli elementi (deve restare `100`); la visibilità si controlla solo via keyframe di animazione (proprietà opacity, valori 0-1).
3. **Rettangolo sfondo**: sempre presente come primo elemento; dimensioni per la finestra visibile (standard) o per l'unione delle aree visibili di tutti i keyframe camera (cinematica) — altrimenti bordi bianchi nei pan/zoom.
4. **Hold keyframes**: senza hold espliciti, `easeInOut` causa un lento *drift* della camera tra keyframe distanti. Serve un hold per ogni sezione > 1500 ms e **un hold esplicito a ~2400 ms con i valori full-view prima del primo movimento camera** (i keyframe a t=0 da soli NON tengono ferma la camera).
5. **Export solo browser**: il server MCP non può generare video/GIF (WebCodecs è un'API browser). L'output CLI è solo il progetto V2 JSON.
6. **Estrazione checkpoint**: `save_checkpoint` salva solo in memoria server → per esportare: `get_scene` + `get_timeline` + composizione manuale del documento V2 (vedi Step 7).
7. **Validità degli `index`**: oltre ~62 elementi i key sequenziali diventano invalidi → sempre `tools/reindex_project.mjs` (Step 7b).

### 5.8 Troubleshooting

| Problema | Causa | Soluzione |
|----------|-------|-----------|
| `Unsupported project version "missing"` | `version` non è la stringa `"2.0.0"` | Verificare che sia `"2.0.0"` (stringa, non numero) |
| Cornice bianca ai bordi (video) | Sfondo troppo piccolo per le posizioni camera | Allargare `__bg__` all'unione delle aree visibili + margine |
| Elementi tagliati | Zoom troppo aggressivo | Aumentare scale (es. 0.73+), ricalcolare framing sui bounding box |
| Testo illeggibile all'inizio | Camera arriva troppo tardi o transizione veloce | Camera prima del contenuto, hold più lunghi, zoom gentile |
| Camera che "deriva" durante una sezione | Nessun hold keyframe con gap > 1500 ms | Aggiungere hold keyframe |
| Import: *infinite spinner* | Chiavi `index` invalide (>62 elementi) | `node tools\reindex_project.mjs <project>.excalimate.json` |
| Export video non parte | Il server MCP non rende video | Usare app.excalimate.com (browser) o la skill `excalimate-narrated-video` |
| Tool `excalimate_*` non trovati | MCP non ricaricato | Riavviare OpenCode/Claude Code |

---

## 6. Skill `excalimate-narrated-video` — guida completa

La skill chiude il workflow a tre fasi: **`excalidraw-diagram`** (crea il diagramma dalla documentazione) → **`excalimate-animate-excalidraw`** (anima il diagramma) → **questa skill** (dal progetto animato + documentazione produce il **video MP4 narrato** con la voce clonata locale, sincronizzata a reveal e camera).

Input minimi: un `.excalimate.json` V2 valido + il testo della narrazione (generato dall'agente, chiesto all'utente, o da file). Opzionale: la documentazione originale per la sintesi automatica.

Installazione: `.claude/skills/excalimate-narrated-video/` (copia nel repo: [`skills/excalimate-narrated-video/`](skills/excalimate-narrated-video/)). Struttura: `SKILL.md` (istruzioni complete), `README.md` (guida rapida), `references/` (`script-format.md`, `tts-backends.md`, `retime-algorithms.md`, `export-and-mux.md`), `scripts/` (`tts_generate.py`, `retime_project.py`, `export_video.py`), `tools/` (`validate_project.mjs`), `.venv/` (Playwright).

### 6.1 Prerequisiti e dipendenze

#### Requisiti minimi — la skill funziona anche senza la build locale

| Dipendenza | Requisito | Come verificare |
|---|---|---|
| **Backend TTS** (uno dei) | **VoiceBox locale** (consigliato: gratis, voce clonata, offline) **oppure** OpenAI (`OPENAI_API_KEY` + voice) **oppure** ElevenLabs (`ELEVENLABS_API_KEY` + `voice_id`) | per VoiceBox: `GET /health` e `GET /profiles` rispondono |
| **Voce per il backend** | VoiceBox: profilo (spesso già presente nell'app; altrimenti da un campione o preset). OpenAI: nome voce. ElevenLabs: `voice_id` | VoiceBox: `GET /profiles` |
| **Python ≥ 3.9** | Solo stdlib, nessuna installazione | `python --version` |
| **ffmpeg** | per il mux audio+video | `ffmpeg -version` |
| **Progetto Excalimate** | `.excalimate.json` V2 valido, prodotto dalla skill `excalimate-animate-excalidraw` | validazione (vedi Fase 4) |

> **Scegli il backend in base all'hardware**: VoiceBox (Chatterbox o Qwen3-TTS) richiede GPU/VRAM adeguate; su macchine limitate usare i backend cloud (OpenAI/ElevenLabs) — la pipeline resta identica. Le API key vanno passate come variabili d'ambiente, mai salvate nei file di progetto.

> Con i soli requisiti minimi la pipeline produce tutto tranne il video: `script.json` → TTS → `sections.json` → retime → validazione → **export manuale** (Fase 5) → mux.

#### Opzionali (ognuno migliora un pezzo della pipeline)

| Dipendenza | Cosa abilita | Come verificare |
|---|---|---|
| **Node.js** | validazione automatica col codec ufficiale (`tools/validate_project.mjs`) — senza: controlli manuali | `node --version` |
| **Venv della skill con Playwright + Chromium** | **export MP4 automatico** (locale o online) — senza: export manuale | `.\.venv\Scripts\python.exe -c "import playwright"` |
| **Build locale dell'app** (repo `excalimate/excalimate` + `npm install`) | **export automatico locale** (versione pinnata, offline) — senza: **export automatico online** (`--base-url https://app.excalimate.com`, richiede rete) o manuale | `Invoke-WebRequest http://localhost:5173` risponde |

**Nessun componente opzionale è richiesto.** L'ordine di preferenza dell'export (Fase 5) è: locale automatico → online automatico → manuale.

#### VoiceBox (il TTS locale)

**VoiceBox** è l'app di TTS locale consigliata ([github.com/jamiepine/voicebox](https://github.com/jamiepine/voicebox)): REST API su `127.0.0.1:17493` (`/docs` per lo schema OpenAPI), clonazione della voce da un campione, gratuita e offline (richiede GPU adeguata). Endpoint usati dalla pipeline: `GET /health`, `GET /profiles`, `POST /generate`, `GET /generate/{id}/status` (SSE), `GET /audio/{id}`.

**Engine TTS supportati** (parametro `engine` in `script.json`):

| Engine | Note |
|---|---|
| **`chatterbox`** (default) | **Chatterbox Multilingual** — 23 lingue, miglior italiano naturale con voce clonata, nessun `model_size`. Default della skill dalla versione 2026-08 |
| `qwen` | Qwen3-TTS (1.7B / 0.6B) — timbro più fedele alla voce di riferimento, italiano supportato |
| `qwen_custom_voice`, `luxtts`, `chatterbox_turbo`, `tada`, `kokoro` | altri engine VoiceBox |

> Esperienza reale (dalle sessioni): la versione **chatterbox**, pur con un timbro vocale leggermente meno fedele alla voce clonata, **gestisce meglio l'italiano** — per questo è diventata il default, mantenendo la possibilità di cambiare engine (`"engine": "qwen"`).

#### Setup del venv per l'export automatico

```powershell
cd .claude\skills\excalimate-narrated-video
uv venv .venv
uv pip install --python .venv playwright
.\.venv\Scripts\python.exe -m playwright install chromium
```

### 6.2 Parametri

| Parametro | Valori | Default |
|---|---|---|
| **narration_level** | `brief` / `normal` / `detailed` | `normal` — decide quanto testo per sezione (video più corto o più lungo) |
| **narration_source** | `auto` (dalla documentazione) / `console` (testo utente) / `file` (JSON) | `auto` |
| **language** | codice lingua VoiceBox (`it`, `en`, ...) | `it` |
| **voice_profile** | nome profilo (risolto via `/profiles`) o id | il default della coda di generazione |
| **tts_backend** | `voicebox` / `openai` / `elevenlabs` | `voicebox` (locale; cloud per hardware limitato o senza VoiceBox) |
| **engine / model_size** | `chatterbox` (default), `qwen` + `1.7B`/`0.6B`, `qwen_custom_voice`, `luxtts`, `chatterbox_turbo`, `tada`, `kokoro` | `chatterbox` — per tornare a Qwen: `engine: "qwen"` con `model_size` |
| **pause_between_sections_ms** | 200-800 | 400 |
| **output_dir** | cartella per audio, script e video | accanto al progetto, sottocartella `voce/` |

### 6.3 Fase 0 — Preflight

Da eseguire in ordine. **Obbligatorio** (fermarsi al primo errore):

```powershell
# 1. VoiceBox API (obbligatorio: senza, il TTS non parte)
Invoke-RestMethod http://127.0.0.1:17493/profiles          # elenca i profili voce
# 2. ffmpeg (obbligatorio per il mux)
ffmpeg -version | Select-Object -First 1
# 3. python (obbligatorio per gli script)
python --version
```

**Opzionale** (verificare e annotare; ognuno abilita un pezzo):

```powershell
# 4. validazione col codec ufficiale (se node è disponibile; altrimenti controlli manuali)
cd tools && npm install   # one-time
node tools/validate_project.mjs <project>.excalimate.json
# 5. export automatico (se il venv playwright è presente)
.\.venv\Scripts\python.exe -c "import playwright"
# 6. app locale per l'export automatico locale (se il repo è installato)
Invoke-WebRequest http://localhost:5173 -UseBasicParsing
```

Al termine dichiarare la configurazione risultante, es. "Export: online automatic (no local build, venv OK) · Validation: official codec".

Per il progetto in input, leggere `authoring.actions` e annotare: **l'id di ogni azione**, i gruppi logici di reveal (una sezione di narrazione = uno o più gruppi di azioni consecutivi) e l'ordine di presentazione. **Le sezioni di narrazione DEVONO seguire lo stesso ordine dei reveal.**

### 6.4 Fase 1 — `script.json` (testo narrato)

Formato canonico (`script.json`), scritto dall'agente o fornito dall'utente:

```json
{
  "title": "Titolo del video",
  "language": "it",
  "voice_profile": "My Voice",
  "engine": "chatterbox",
  "pause_between_sections_ms": 400,
  "sections": [
    {
      "id": "title",
      "text": "Questa è la panoramica della skill Excalidraw Diagram.",
      "suggested_duration_ms": 4000,
      "action_ids": ["reveal-title"]
    },
    {
      "id": "philosophy",
      "text": "La filosofia centrale è: ARGUE, non DISPLAY...",
      "action_ids": ["s1-header", "s1-argue", "s1-detail", "s1-compare"]
    }
  ]
}
```

- `voice_profile`: nome del profilo (consigliato) o `voice_profile_id` (uuid) — **solo backend voicebox**. Se manca, `tts_generate.py` fallisce con un messaggio chiaro.
- `engine`: engine VoiceBox, default **`chatterbox`**. `"engine": "qwen"` quando si preferisce un timbro più vicino alla voce di riferimento.
- `model_size`: **solo** per gli engine a varianti di dimensione — `qwen` (`1.7B`/`0.6B`) e `tada` (`1B`/`3B`). Ignorato da `chatterbox` e dagli altri.
- `tts_backend`: `voicebox` (default) / `openai` / `elevenlabs` (anche via CLI con `--backend`).
- `voice`: nome voce OpenAI (`alloy`, `nova`, `shimmer`, ...) o `voice_id` ElevenLabs — **solo backend cloud**.
- **`action_ids`**: richiesti in pratica — elenca le azioni del progetto che appartengono a quella sezione, in ordine di reveal. **Ogni azione del progetto deve comparire in esattamente una sezione.** Fallback supportato: `action_id_prefixes` (es. `["s1-"]`).
- `suggested_duration_ms`: stima, ignorata dalla pipeline (la durata reale è misurata dall'audio).
- **La PRIMA sezione è l'intro/titolo**: la camera resta sulla vista totale durante la sua narrazione (gestito automaticamente dal retime).

#### Modalità di inserimento testo

**A) `auto` (default)** — l'agente scrive il testo sintetizzando la documentazione fornita dall'utente, una sezione alla volta, seguendo le linee guida sotto. Richiede che l'utente fornisca la documentazione (file o testo) usata per il diagramma.

**B) `console`** — l'agente chiede all'utente, sezione per sezione, il testo da usare. Mostra l'elenco delle sezioni (con `action_ids` e cosa rappresentano) e raccoglie i testi prima di scrivere `script.json`.

**C) `file`** — l'utente fornisce un JSON nello stesso formato di `script.json`. Validarlo (presenza di `sections[].id`, `text`, `action_ids`; id azioni esistenti; copertura completa) prima di procedere.

#### Linee guida di scrittura (livello)

| Livello | Lunghezza per sezione | Video risultante |
|---|---|---|
| `brief` | 1 frase (~20-40 parole) | corto: ~8-12 s per sezione |
| `normal` | 1-2 frasi (~40-80 parole) | medio (default) |
| `detailed` | 2-4 frasi, con esempi e dettagli (~80-160 parole) | lungo |

Regole:
- **Sintetizzare, mai copiare** interi paragrafi della documentazione.
- Usare la **terminologia esatta del diagramma** (il testo parla di ciò che si vede).
- Frasi brevi e semplici: il TTS rende meglio; evitare parentesi lunghe e acronimi ambigui (scrivere i nomi per esteso o come li leggerebbe un madrelingua, es. "Qwen" → "Cuen").
- Il tempo di lettura di ogni sezione deve essere compatibile con gli elementi rivelati (la narrazione non deve "correre" avanti ai reveal — in dubbio, frasi più corte).
- Lingua: la stessa del diagramma, salvo richieste diverse. `language` in `script.json` deve combaciare col profilo.

### 6.5 Fase 2 — TTS (VoiceBox / OpenAI / ElevenLabs)

Genera un audio per sezione, concatena con pause e misura i timestamp assoluti. **Il resto della pipeline non dipende dal backend** (consuma solo `narration.wav` + `sections.json`).

```powershell
# VoiceBox locale (default; voce clonata, gratis, offline)
python scripts\tts_generate.py --script script.json --outdir . --skip-existing

# OpenAI (per chi non può eseguire VoiceBox in locale, es. hardware limitato)
$env:OPENAI_API_KEY = "sk-..."     # richiesta; mai committarla
python scripts\tts_generate.py --script script.json --outdir . --backend openai

# ElevenLabs
$env:ELEVENLABS_API_KEY = "..."    # richiesta; mai committarla
python scripts\tts_generate.py --script script.json --outdir . --backend elevenlabs
```

Output (identico per tutti i backend):
- `<section_id>.wav` — audio per sezione (WAV PCM mono 16-bit)
- `narration.wav` — concatenato con `pause_between_sections_ms` di silenzio + 300 ms di lead-in e 500 ms di coda
- `sections.json` — `{sections: [{id, text, duration_ms, start_ms, end_ms, action_ids}], total_ms, sample_rate, lead_in_ms, tail_ms, tts_backend}`

Dettagli per backend:
- **voicebox**: `POST /generate` (`profile_id`, `text`, `language`, `engine`; `model_size` solo per `qwen`/`tada`), polling di `/generate/{id}/status` (SSE) fino a `completed`, `GET /audio/{id}`. Auto-chunking a 800 caratteri con crossfade 50 ms per testi lunghi (gestito da VoiceBox). Engine default: **chatterbox**.
- **openai**: `POST https://api.openai.com/v1/audio/speech` (sincrono) con `model` (default `tts-1-hd`), `voice`, `input`, `response_format: "pcm"` — lo script avvolge il PCM 24 kHz in WAV. Costo a carattere; il testo narrato va al cloud.
- **elevenlabs**: `POST /v1/text-to-speech/{voice_id}` (sincrono) con `model_id` (default `eleven_multilingual_v2`), `output_format: "pcm_24000"`. Costo per crediti/piano; il testo narrato va al cloud.

`--skip-existing` riusa i WAV già presenti (utile per iterare sul retime senza rigenerare la voce).

> I timestamp sono **esatti per costruzione** (generazione per sezione + durata misurata): l'allineamento word-level con Whisper previsto in altre varianti di pipeline non serve.

### 6.6 Fase 3 — Retime dell'animazione sui timestamp speech

```powershell
python scripts\retime_project.py --project <project>.excalimate.json --sections sections.json --out <project>_narrated.excalimate.json
```

Cosa fa:
- **Azioni**: per ogni sezione, l'intervallo temporale delle sue azioni (incluso lo stagger) viene riscalato proporzionalmente alla durata parlata; `startMode` forzato a `absolute`; keyframe opacity rigenerati (2 per elemento) con ownership/parametri validi per lo schema.
- **Camera**: i keyframe sono raggruppati per shot (posizione costante) e mappati in ordine alle sezioni: arrivo 250 ms prima del contenuto, hold fino a 300 ms prima della fine del parlato, apertura su vista totale durante l'intro, hold finale 1 s dopo l'ultima parola + pullback lento fino a `total_ms + 3000` (clip end). Gli shot che collidono con l'apertura (es. lo zoom sul titolo) vengono assorbiti. **L'hold di apertura termina 400 ms PRIMA dell'arrivo del primo shot** così nessun keyframe condivide lo stesso tempo (keyframe same-time con valori diversi fanno derivare il renderer durante l'intro — vedi [11.3](#113-problemi-risolti-e-lesson-learned)).
- `clipEnd = total_ms + 3000`, `timeline.duration = clipEnd + 1000`.

Vincolo del retime: **l'ordine delle sezioni di `script.json` deve combaciare con l'ordine degli shot camera** (la camera segue i reveal). Se il progetto ha più shot che sezioni o una struttura non sequenziale, l'agente deve correggere lo script (o le sezioni) prima di procedere; il retime avvisa con `WARNING` in caso di shot extra.

### 6.7 Fase 4 — Validazione

```powershell
cd tools && npm install          # one-time
node tools\validate_project.mjs <project>_narrated.excalimate.json
```

Deve stampare `VALID`. Il validatore usa il codec ufficiale `@excalimate/project-schema`. Se Node non è disponibile, eseguire i controlli strutturali a mano (version `"2.0.0"` stringa, scene object, playback clipStart/clipEnd, keyframe ordinati, coerenza ownership).

### 6.8 Fase 5 — Export video (automatico; la build locale NON è obbligatoria)

L'export MP4 usa WebCodecs (solo browser). Albero di decisione:

```
1. Venv Playwright disponibile?
   ├─ sì → app locale raggiungibile (localhost:5173)?
   │        ├─ sì → EXPORT AUTOMATICO LOCALE (consigliato: pinnato, offline)
   │        └─ no → EXPORT AUTOMATICO ONLINE (--base-url https://app.excalimate.com,
   │                richiede rete; stesso client, output identico)
   └─ no → EXPORT MANUALE nel browser (app locale se presente, altrimenti
           app.excalimate.com)
```

**Prerequisiti per l'export automatico** (solo il venv Playwright; la build locale è un'opzione in più): venv della skill con Playwright + Chromium (vedi [6.1](#61-prerequisiti-e-dipendenze)); opzionalmente il repo `excalimate/excalimate` clonato (es. `C:\Users\genna\source\repos\excalimate`) con `npm install` eseguito.

**Export automatico** (lo script avvia `npm run dev` se si passa `--repo` e il server non è attivo):

```powershell
# modalità locale (consigliata)
.\.venv\Scripts\python.exe scripts\export_video.py `
    --project <project>_narrated.excalimate.json `
    --out <output_dir>\animation.mp4 `
    --repo C:\Users\genna\source\repos\excalimate

# modalità online (senza build locale)
.\.venv\Scripts\python.exe scripts\export_video.py `
    --project <project>_narrated.excalimate.json `
    --out <output_dir>\animation.mp4 `
    --base-url https://app.excalimate.com
```

Lo script: carica il progetto nell'app, apre Export → Video → Export MP4 (alta qualità, 1920×1080 per progetti 16:9), cattura il download e salva `animation.mp4`. Richiede una sessione desktop (la modalità headless può crashare durante l'encode H.264 WebCodecs; `--headless` resta disponibile). Nell'uso online: Cloudflare serve solo asset statici, import/export restano client-side (il contenuto non lascia mai la macchina; analytics rifiutate via consent), ma richiede rete e i selettori possono rompersi se il sito cambia.

**Export manuale** (senza venv Playwright):
1. App locale (se installata, `http://localhost:5173`) o [app.excalimate.com](https://app.excalimate.com)
2. File → Import → progetto retimato → Play → Export → MP4 1920×1080 → salva `animation.mp4` in `output_dir`

> In ogni caso, la verifica a orecchio della sincronizzazione avviene dopo il mux (l'export è muto).

### 6.9 Fase 6 — Mux audio+video con FFmpeg

```powershell
# SENZA -shortest: il video (clipEnd) è più lungo dell'audio (total_ms+tail)
# e deve continuare muto con il pullback finale.
ffmpeg -y -i animation.mp4 -i narration.wav -c:v copy -c:a aac -b:a 192k -movflags +faststart final.mp4
```

Verifica:

```powershell
ffprobe -v error -show_entries format=duration -show_entries stream=codec_type,codec_name final.mp4
```

- video ≥ audio (altrimenti estendere il clip range e ri-esportare)
- due stream: video + audio AAC

Deliverable finale: **`final.mp4`** (video narrato sincronizzato). L'utente verifica la sincronizzazione; se il pacing è sbagliato si itera dalla Fase 1 (testo) o Fase 3 (pause/costanti del retime) **senza rigenerare l'audio** (`--skip-existing`).

### 6.10 Pipeline in un colpo solo

```powershell
# 0. one-time: dipendenze validatore + venv export
cd tools && npm install
cd .. && uv venv .venv && uv pip install --python .venv playwright
.\.venv\Scripts\python.exe -m playwright install chromium

# 1. script narrato (scritto dall'agente; vedi Fase 1 per formato e livelli)
#    script.json in output_dir

# 2. TTS + timestamp misurati (scegliere UN backend)
python scripts\tts_generate.py --script script.json --outdir <output_dir>          # VoiceBox locale
# oppure, per hardware limitato / senza VoiceBox:
#   $env:OPENAI_API_KEY = "sk-..." ; python scripts\tts_generate.py --script script.json --outdir <output_dir> --backend openai
#   $env:ELEVENLABS_API_KEY = "..." ; python scripts\tts_generate.py --script script.json --outdir <output_dir> --backend elevenlabs

# 3. retime dell'animazione sui timestamp speech
python scripts\retime_project.py --project <project>.excalimate.json `
    --sections <output_dir>\sections.json `
    --out <project>_narrated.excalimate.json

# 4. validazione col codec ufficiale
node tools\validate_project.mjs <project>_narrated.excalimate.json

# 5. EXPORT MP4 — automatico (build locale; avvia npm run dev se serve)
.\.venv\Scripts\python.exe scripts\export_video.py `
    --project <project>_narrated.excalimate.json `
    --out <output_dir>\animation.mp4 `
    --repo C:\path\to\excalimate
#    variante online (senza build locale):
#      --base-url https://app.excalimate.com
#    fallback manuale: app locale o https://app.excalimate.com → Import → Play → Export

# 6. mux audio+video
ffmpeg -y -i <output_dir>\animation.mp4 -i <output_dir>\narration.wav `
    -c:v copy -c:a aac -b:a 192k -movflags +faststart <output_dir>\final.mp4
```

**Limiti noti**: l'export automatico preferisce la build locale (versione pinnata e deterministica; ~1-2 GB); senza build funziona anche contro app.excalimate.com con i caveat di rete; serve una sessione desktop. Il retime presuppone che **l'ordine delle sezioni di narrazione combaci con l'ordine degli shot camera del progetto**. Nessun sottotitolo (SRT) né effetti post-generazione: fuori scope per la v1.

### 6.11 Troubleshooting

| Problema | Causa | Soluzione |
|---|---|---|
| `POST /generate` rifiuta la connessione | VoiceBox non avviato / backend non pronto | Avviare l'app; attendere il caricamento (il backend parte tardi); `GET /health` |
| `openai backend: set the ... variable` | `OPENAI_API_KEY`/`ELEVENLABS_API_KEY` non impostate | Impostare la variabile d'ambiente prima dello script (mai nei file) |
| HTTP 401/403 dai backend cloud | chiave invalida o scaduta | Controllare la chiave; ElevenLabs usa l'header `xi-api-key` |
| HTTP 429 dai backend cloud | rate limit / crediti esauriti | Attendere o ridurre il numero di sezioni; controllare il piano |
| `profile 'X' not found` | nome errato o profilo non ancora creato | `GET /profiles` e usare l'id o il nome esatto |
| `actions not assigned to any section` | `action_ids` mancanti o incompleti in script.json | Aggiungere/estendere `action_ids` coprendo TUTTE le azioni |
| `INVALID: ... time: Number must be >= 0` | keyframe camera con tempo negativo | Shot che arriva prima dell'inizio: ristrutturare le sezioni o rimuovere gli shot extra nel progetto |
| Il video finisce mentre l'audio continua | clipEnd < durata audio | `total_ms` in sections.json deve includere pause e coda; rigenerare sections.json |
| `Page crashed` durante l'export automatico | encode H.264 WebCodecs instabile in headless | usare la modalità headed (default dello script) o ridurre la risoluzione del progetto |
| `Export MP4 not enabled` | preflight fallito (WebCodecs/risorse) | lo script salva uno screenshot debug `.debug.png`; controllare i messaggi preflight nella UI |
| `local app unreachable` | dev server spento | lo script lo avvia con `--repo <cartella repo excalimate>`; verificare `npm install` nel repo |
| Fuori sincrono (voce in ritardo/anticipo) | timing azioni non allineato al parlato | Rigenerare sections.json (senza TTS, `--skip-existing`) e ri-retimare; controllare gli `start_ms` delle sezioni |
| Nessun audio nel video | aperto `animation.mp4` (export muto) invece di `final.mp4` | Il mux (Fase 6) produce `final.mp4` con la traccia AAC |
| `node: cannot find package @excalimate/project-schema` | dipendenze tools non installate | `cd tools && npm install` |

---

## 7. La pipeline video+audio — concetti e proposta originale

Questa sezione documenta i **concetti** della pipeline video narrato (la proposta originale da cui è nata la skill `excalimate-narrated-video`, che oggi **automatizza** questi passi — script → TTS → timestamp → retime → export → mux). È il riferimento per capire il *perché* di ogni fase.

### 7.1 Architettura

```
┌─────────────┐     ┌──────────┐     ┌───────────────┐     ┌──────────────┐     ┌──────────────┐     ┌──────────┐
│  1. Script  │────▶│ 2. TTS   │────▶│ 3. Timestamps │────▶│ 4. Retime    │────▶│ 5. Export  │────▶│ 6. Mux   │
│  narrato    │     │ audio    │     │ per sezione   │     │ animazione   │     │ video      │     │ finale   │
└─────────────┘     └──────────┘     └───────────────┘     └──────────────┘     └────────────┘     └──────────┘
   testo per          audio MP3        JSON con            keyframe timing     MP4/WebM           MP4 con
   ogni sezione                        tempi sezione       allineato allo      (browser)          audio
                                                                speech                              sincronizzato
```

Con la skill `excalimate-narrated-video`, gli step 1-4 e 6 sono **automatizzati**; l'export (step 5) è automatico via Playwright o manuale nel browser.

### 7.2 Script narrato

Per ogni sezione del diagramma si scrive un paragrafo di narrazione, strutturato per sezioni che corrispondono ai gruppi di reveal dell'animazione. Esempio (diagramma Catppuccin):

```
[titolo] Questa è la panoramica della skill Excalidraw Diagram.
[filosofia] La filosofia centrale è ARGUE, non DISPLAY. Ogni forma deve
    rispecchiare il concetto che rappresenta. Due test guidano la qualità:
    l'Isomorphism Test e l'Education Test.
[multi-zoom] Il metodo Multi-Zoom definisce tre livelli di dettaglio:
    L1 per il sommario, L2 per i confini delle sezioni, L3 per i dettagli
    con evidenza.
[workflow] Il workflow ha quattro fasi: capire la richiesta, mappare ai
    pattern visivi, generare il JSON, renderizzare e validare. Se la
    validazione fallisce, si torna indietro con un loop di fix e retry.
[visual-patterns] I pattern visivi principali sono quattro: Fan-Out per
    le ramificazioni, Convergence per le sintesi, Tree per le gerarchie,
    e Timeline per le sequenze temporali.
[evidence] Nei diagrammi tecnici, inserire snippet di codice reale nel
    pannello evidence aggiunge valore didattico, non solo etichette.
```

**Output**: `script.json` con struttura `{ section_id, text, suggested_duration_ms }` (+ `action_ids`).

### 7.3 Text-to-Speech

| Servizio | Qualità | Costo | Note |
|----------|---------|-------|------|
| **OpenAI TTS** (`tts-1-hd`) | Alta | ~$15/1M chars | Voci naturali, API REST semplice, italiano incluso |
| **ElevenLabs** | Molto alta | ~$5-22/mese | Clonazione voce da campione 30s, italiano incluso |
| **Piper** (locale) | Buona | Gratuito | ONNX, CPU/GPU, 50+ voci, veloce |
| **Coqui TTS** (locale) | Alta | Gratuito | Clonazione voce (XTTS), GPU consigliata |
| **VoiceBox** (locale) | Alta | Gratuito | Supporta l'italiano (Chatterbox Multilingual, o Qwen3-TTS per un timbro più fedele — clonazione vocale inclusa) |
| **Azure Cognitive Services** | Alta | Pay-per-use | SSML, voci multilingua, neurale |

Nel nostro setup: **VoiceBox locale con voce clonata**. Flusso: registrare un campione (30-60 s) → addestrare il profilo → generare l'audio per ogni sezione → concatenare con pause naturali (200-400 ms). Output: `narration.mp3` + `sections.json` (mapping section_id → start_ms/end_ms nel file concatenato). La skill automatizza tutto questo con `tts_generate.py` (engine default **chatterbox**).

### 7.4 Timestamp

Gli approcci classici per estrarre i timestamp dal TTS:

| Strumento | Precisione | Setup | Note |
|-----------|------------|-------|------|
| **`stable-ts`** | Word-level | `pip install stable-ts` | Wrapper Whisper, output JSON con timestamp per parola |
| **`whisper-timestamped`** | Word-level | `pip install whisper-timestamped` | Cross-attention, molto preciso |
| **Montreal Forced Aligner** | Phone-level | Docker/conda | Allineamento forzato con testo noto |
| **OpenAI Whisper API** | Segment-level | API REST | Meno preciso (segmenti, non parole) |

> **Nota della skill**: con la generazione per sezione + durata misurata, i timestamp sono **esatti per costruzione** — l'allineamento word-level non serve. Il metodo Whisper/stabile-ts resta utile se si parte da un audio già esistente senza conoscere i confini di sezione.

Mapping sezioni → timestamp (esempio dal ciclo dell'acqua, `tests/voce/sections.json`):

```json
{
  "sections": [
    {"id": "intro", "start_ms": 0, "end_ms": 18720, "action_ids": ["a_title", "a_cycle"]},
    {"id": "sole", "start_ms": 19120, "end_ms": 30720, "action_ids": ["b_sun", "b_suntext"]}
  ],
  "total_ms": 179620
}
```

### 7.5 Retime

I keyframe dell'animazione vengono ricalcolati per allinearsi ai timestamp della narrazione:

| | Animazione attuale | Con speech sync |
|---|---|---|
| **Fade-in** | `startMode: "absolute"` con tempi fissi | Stesso meccanismo, `startMs` dai timestamp dello speech |
| **Camera** | Keyframe a tempi fissi | Stessi keyframe, tempi dai timestamp delle sezioni |
| **Clip range** | Fissato | Uguale alla durata totale dell'audio + 3000 ms finali |
| **Pause** | Gap fissi tra sezioni | Pausa naturale = gap nell'audio |

La versione cinematica usa **già** `startMode: "absolute"` per tutte le azioni (mai `afterPrevious` in presenza di camera sincronizzata) — il passaggio allo speech sync richiede solo di sostituire i tempi, non il meccanismo. **Importante**: la durata del fade è FISSA (~400-600 ms), non tutta la durata della frase narrata — il testo continua mentre gli elementi restano visibili.

Regole della camera (identiche alla skill di animazione):
- `OPENING_HOLD_MS = 2500` — vista totale iniziale con titolo, anche con narrazione
- arrivo camera = `section.start_ms - 200/250` (arriva prima del contenuto)
- hold fino a `section.end_ms - 300` (lascia 300 ms di coda)
- finale: hold ~1000 ms dopo l'ultima parola + pullback lento 1500-2000 ms
- clip range: `end = speech_total_ms + 3000`

### 7.6 Export e mux

L'export video richiede il browser (WebCodecs/gif.js) — non automatizzabile via CLI MCP. Workflow: import del progetto V2 retimato in app.excalimate.com → Export → MP4 1920×1080 (oppure automatico con la skill, Fase 5).

Mux con FFmpeg:

```bash
# Installazione (Windows): winget install ffmpeg
# Mux semplice
ffmpeg -i animation.mp4 -i narration.mp3 -c:v copy -c:a aac -shortest final_video.mp4

# Con fade-out audio negli ultimi 2 secondi
ffmpeg -i animation.mp4 -i narration.mp3 \
  -c:v copy -c:a aac \
  -af "afade=t=out:st=DURATA-2:d=2" \
  -shortest final_video.mp4
```

Verifica sincronizzazione: `ffprobe -v error -show_entries format=duration final_video.mp4` — la durata del video deve essere ≥ durata dell'audio (altrimenti estendere il clip range o aggiungere un freeze frame finale).

### 7.7 Considerazioni pratiche

- **Iterazione**: se il timing non è perfetto, basta ri-generare i timestamp (step 3) e ri-retimare (step 4). L'audio TTS non va rigenerato se il testo non cambia. Il video va ri-exportato solo se cambia il clip range o i keyframe.
- **Vista totale iniziale**: anche con la narrazione, mantenere l'apertura con vista totale 2-3 s (la narrazione del titolo scorre mentre si vede tutto il diagramma).
- **Sottotitoli (opzionale)**: dai timestamp word-level si può generare un file SRT (`stable-ts` supporta `to_srt()`); hardcode con `ffmpeg -i video.mp4 -vf subtitles=subtitles.srt out.mp4`. Fuori scope per la v1 della skill.
- **Qualità audio**: sample rate 22050 Hz minimo, 44100 Hz raccomandato (VoiceBox: 24000 Hz).
- **Pause naturali**: 200-400 ms di silenzio tra le sezioni nell'audio TTS.

---

## 8. Installazione locale dell'app Excalimate

Documentazione su come eseguire **l'intera applicazione Excalimate in locale** — editor, player, timeline, camera e **export video** — senza passare da [app.excalimate.com](https://app.excalimate.com), con pro/contro, requisiti e step di installazione.

### 8.1 Cosa fa l'app web (app.excalimate.com)

`app.excalimate.com` è la **versione ospitata** dell'applicazione open source contenuta nel repo `excalimate/excalimate`. È una **SPA statica** (React 19 + Vite 7 + TypeScript): tutto il codice gira **nel browser del visitatore**, il server (Cloudflare Pages) si limita a servire i file statici.

| Area | Cosa fa |
|------|---------|
| **Editor Excalidraw** | Disegno completo: forme, testo, frecce, connessioni, layer |
| **V2 Creator** | Tre livelli progressivi: Magic, Sequence, Studio |
| **Timeline** | Tracce per-elemento, keyframe, interpolazione, clip markers, scrubbing |
| **Camera** | Pan/zoom keyframe con controllo aspect ratio |
| **Player** | Playback dell'animazione con controlli responsive |
| **Export** | MP4, WebM, GIF, SVG animato, Lottie, dotLottie, immagini |
| **Live preview MCP** | Se collegata a un MCP server (HTTP), mostra in tempo reale i cambiamenti dell'AI (SSE) |
| **Sharing** | Link condivisibili: progetto cifrato client-side (AES-GCM), chiave nel fragment URL, blob opaco su Cloudflare R2 |

#### Chi fa il lavoro di rendering?

**La macchina del cliente, al 100%.** Il server non renderizza nessun frame: Cloudflare serve solo asset statici; il server MCP (se usato) è un processo separato sulla tua macchina che non partecipa al rendering.

| Risorsa | Uso | Note |
|---------|-----|------|
| **CPU** | Interpolazione keyframe, sampling frame, gif.js (GIF), muxing | Il GIF è il più oneroso (encoder JS puro); MP4/WebM usano WebCodecs (nativo, molto più veloce) |
| **GPU** | WebCodecs può usare encoder **hardware** (es. H.264) nei browser Chromium | Solo se browser+driver la supportano; altrimenti fallback software |
| **RAM** | Frame campionati in memoria durante l'export | Scene grandi / alta risoluzione → più RAM (l'export può usare centinaia di MB) |
| **Browser** | WebCodecs (MP4/WebM), OffscreenCanvas, Web Workers | Chromium (Chrome/Edge) raccomandato; Safari parziale; per il GIF qualsiasi browser moderno |

**Implicazione pratica**: l'export MP4/WebM più veloce si ottiene con **Chrome/Edge** (WebCodecs + eventuale encoder hardware). L'export GIF è sempre CPU-bound e più lento.

### 8.2 Opzioni di installazione locale

| Opzione | Player | Editor | Export video | Live preview MCP | Offline | Sforzo |
|---------|:------:|:------:|:------------:|:----------------:|:-------:|--------|
| **A — dev build** (`npm run dev`) ✅ CONSIGLIATA | ✅ | ✅ | ✅ | ✅ | ✅ | Basso |
| **B — prod build + statico** | ✅ | ✅ | ✅ | ✅ (con server HTTP) | ✅ | Basso |
| **C — deploy Cloudflare** | ✅ | ✅ | ✅ | ✅ | ❌ | Medio |
| **D — player-runtime embed** | ✅ | ❌ | ✅ (export-runtime) | ❌ | ✅ | Medio-alto |
| **E — headless Playwright** | ✅ (headless) | ✅ | ✅ automatizzato | ❌ | ✅ | Medio |

**Opzione A — dev build (consigliata)**: app completa identica all'ospitata, hot-reload, live preview MCP funzionante (gli allowed-origins del server includono `localhost:5173`). Contro: serve Node.js + npm install (~1-2 GB), dev più lenta della prod build.

**Opzione B — prod build**: `npm run build` e servire `dist/` con qualsiasi static server. Prestazioni di produzione, offline, pronto per l'automazione headless (Playwright). Contro: va ricostruita a ogni modifica.

**Opzione C — deploy Cloudflare**: deploy della stessa app sul tuo account (percorso "ufficiale" del repo, wrangler). Contro: non più locale, richiede account + chiavi API.

**Opzione D — player-only embedded**: pagina minima che monta solo `player-runtime` + `export-runtime`. Contro: va buildato da sorgente (workspace del monorepo), integrazione manuale, nessun editor.

**Opzione E — headless automation (Playwright + build locale)**: automatizza import → play → export dentro Chromium headless — **risolve il collo di bottiglia manuale della pipeline video+audio** ed è il meccanismo usato da `export_video.py` della skill. Contro: scripting delicato; in headless WebCodecs è spesso encoder software.

### 8.3 Requisiti

| Requisito | Dettaglio |
|-----------|-----------|
| **Node.js** | ≥ 20.19 (requisito di Vite 7). Sulla tua macchina: v24.16.0 ✅ |
| **npm** | incluso con Node (v11.13.0 sulla tua macchina ✅) |
| **Git** | per clonare il repo |
| **Browser** | per l'export MP4/WebM: Chromium-based (Chrome/Edge) raccomandato (WebCodecs). GIF: qualsiasi browser moderno |
| **Disco** | ~1-2 GB per `node_modules` (Excalidraw + dipendenze) |
| **RAM** | 4 GB+ consigliati; export lunghi → più RAM per i frame |
| **GPU** | opzionale — accelera l'encoder WebCodecs H.264 se il browser la usa |
| **MCP server (opzionale)** | `@excalimate/mcp-server` in modalità HTTP per la live preview pairing |

### 8.4 Step di installazione

**Opzione A — dev build (percorso rapido):**

```bash
git clone https://github.com/excalimate/excalimate.git
cd excalimate
npm install
npm run dev
# → http://localhost:5173
```

1. Apri `http://localhost:5173`
2. **File → Import** → seleziona il tuo `.excalimate.json`
3. Play / Export come sull'app ospitata, ma tutto locale

**Live preview MCP (opzionale):**
```bash
npx @excalimate/mcp-server          # HTTP mode, porta 3001
# copia l'URL di pairing stampato → File → Preferences nell'app locale → Live
```

**Opzione B — build di produzione:**

```bash
npm run build                       # genera dist/
npx vite preview                    # server statico locale (o qualsiasi altro)
# oppure: python -m http.server -d dist 8000
```

**Opzione C — deploy Cloudflare (solo se serve accesso remoto):**

```bash
npm run build
npx wrangler pages deploy dist      # o il flusso wrangler del repo
```

**Opzione E — export headless con Playwright (sintesi):**

1. Build locale (opzione A o B)
2. Script Playwright: apri `localhost:5173` → import progetto → export MP4 → salva
3. FFmpeg per il mux con l'audio (vedi [sezione 6.9](#69-fase-6--mux-audiovideo-con-ffmpeg))

### 8.5 Note pratiche

- **Estetica**: l'app locale è identica all'ospitata (stesso bundle) — nessuna differenza di output
- **Richieste esterne residue**: anche in locale l'app può fare chiamate minori (runtime dotLottie da unpkg, eventuali font non bundled, star-count GitHub). Per l'**offline totale** servono configurazioni aggiuntive; i font Excalidraw principali sono bundled
- **Analytics**: la versione ospitata usa PostHog/Cloudflare analytics; la build locale **non** li usa
- **Privacy**: l'export locale non invia nulla da nessuna parte — il progetto e il video restano sulla tua macchina
- **Consiglio**: per il flusso video narrato (TTS → timestamp → retime → export → mux) la combinazione **A + E** copre tutto in locale

---

## 9. FFmpeg, Lottie e i formati di animazione

Spiegazione di base su come funzionano le animazioni, che cos'è Lottie, e che cos'è e come si installa FFmpeg — tutti e tre legati al flusso di lavoro Excalimate (animazione → export → video con audio).

### 9.1 Le animazioni in generale

Un'animazione è una **sequenza di stati nel tempo**: proprietà (posizione, opacità, scala, rotazione, colore…) che cambiano da un istante all'altro e vengono **renderizzate** a intervalli regolari (i *frame*).

| Concetto | Spiegazione |
|----------|-------------|
| **Keyframe** | Un "fotogramma chiave": valore di una proprietà a un certo tempo. Es. `opacity: 0` a t=0 e `opacity: 1` a t=500ms |
| **Interpolazione (tweening)** | Il motore calcola i valori intermedi tra due keyframe (es. a t=250ms l'opacità è ~0.5) |
| **Easing** | La *curva* con cui avviene l'interpolazione: `linear`, `easeIn`, `easeOut`, `easeInOut` |
| **Timeline** | La linea temporale che organizza i keyframe di tutti gli elementi |
| **Frame rate (fps)** | Quanti frame renderizzati al secondo (es. 30, 60). Più fps = più fluido, più pesante |
| **Loop** | Ripetizione ciclica dell'animazione |

| Formato | Tipo | Peso | Scalabilità | Trasparenza | Uso tipico |
|---------|------|------|-------------|-------------|------------|
| **GIF** | Raster, palette 256 colori | Grande | ❌ (raster) | ✅ | Icone, meme, docs leggeri |
| **Video (MP4/WebM)** | Raster compresso (H.264/VP9) | Medio | ❌ | ❌ (MP4) / ✅ (WebM alpha) | Video narrati, presentazioni, social |
| **SVG animato** | Vettoriale | Piccolo | ✅ infinito | ✅ | Embed in pagine web, docs |
| **Lottie** | Vettoriale (JSON) | Piccolo | ✅ infinito | ✅ | App, web, micro-interazioni |
| **CSS/JS animation** | Codice | Minimo | ✅ | ✅ | Micro-interazioni web |
| **Sprite sheet** | Raster | Medio | ❌ | ✅ | Videogiochi |

### 9.2 Lottie

**Lottie** è un **formato di animazione vettoriale basato su JSON**, creato da Airbnb nel 2017. Nasce da After Effects: il plugin **Bodymovin** esporta un'animazione come file JSON (istruzioni di rendering), riprodotto a runtime da player Lottie (lottie-web, lottie-android, lottie-ios, lottie-react-native…).

- Il file JSON contiene **istruzioni** (forme, tracciati, colori, keyframe, easing) — NON immagini
- Al runtime, il player **disegna vettorialmente** ogni frame (niente decoder video)
- Risultato: file piccoli, infinitamente scalabili, con trasparenza nativa

**dotLottie** (`.lottie`) è un **contenitore**: il JSON Lottie + eventuali asset (immagini, font) compressi in un unico file zip-like. Vantaggi: un solo file, più leggero in rete, caricamento più rapido.

**Pro**: leggero (JSON vettoriale, spesso pochi KB) · scalabile all'infinito · trasparenza nativa · controllabile via codice (play/pause/loop/velocità/colore a runtime).
**Contro**: richiede un **player runtime** · animazioni complesse con effetti raster (blur, texture) non si esportano bene · l'ecosistema è pensato per AE/Bodymovin.

### 9.3 Lottie e le animazioni nel contesto di Excalimate

Excalimate anima **elementi Excalidraw** (rettangoli, testi, frecce…) con:
- **Tracce keyframe** per proprietà: `opacity`, `translateX/Y`, `scaleX/Y`, `rotation`, `drawProgress` (per le frecce: effetto "disegno progressivo")
- **Azioni gestite** (`upsert_action_sequence`): ricette deterministiche (fade, draw, pop, slide…) compilate dal motore `animation-core`
- **Camera**: pan/zoom keyframe indipendente dagli elementi
- **Timeline** con clip range e interpolazione con easing

| Formato di export | Tecnologia | Caratteristiche | Uso nel nostro flusso |
|---------|------------|-----------------|-----------------------|
| **MP4** | WebCodecs + mp4-muxer | Video standard, encoder nativo (veloce) | ✅ **Il formato della pipeline video narrato** (mux con ffmpeg) |
| **WebM** | WebCodecs + webm-muxer | Web-friendly, alpha possibile | Video web, trasparenza |
| **GIF** | gif.js (JS puro) | Compatibilità massima, pesante, lento | Docs/chat dove serve solo un loop |
| **SVG animato** | SVG nativo | Vettoriale, leggero | Embed in pagine/docs |
| **Lottie** | `@dotlottie/dotlottie-js` | Vettoriale JSON | Embed in **app/web** con player Lottie |
| **dotLottie** | `@dotlottie/dotlottie-js` | Lottie compresso | Stessa cosa, file singolo più leggero |

**Punto chiave**: la stessa animazione Excalimate può essere consegnata in due "mondi" diversi:
- **Video** (MP4/WebM) → da montare con audio narrazione via **FFmpeg** → file video autonomo (presentazioni, social)
- **Vettoriale** (SVG animato / Lottie / dotLottie) → da incorporare in una pagina web o app con un player → interattivo, scalabile, leggero

**Dove entra FFmpeg**: FFmpeg **non fa parte** di Excalimate (l'export è WebCodecs nel browser). Entra in gioco nella **pipeline video con audio** (sezione 7):

```
Excalimate (browser) → animation.mp4 → FFmpeg → final_video.mp4
                                           ↑
                          TTS → narration.mp3
```

### 9.4 FFmpeg

**FFmpeg** è una suite open-source a riga di comando per l'**elaborazione di contenuti multimediali** (audio, video, immagini) — il "coltellino svizzero" del multimedia.

| Comando | Cosa fa |
|---------|---------|
| **`ffmpeg`** | Elabora/converte/muxa (il lavoro vero) |
| **`ffprobe`** | **Ispeziona** un file: codec, durata, risoluzione, bitrate |
| **`ffplay`** | Riproduce un file per test rapidi |

Cosa fa, concretamente: conversione (MP4 → WebM, MP3 → WAV…), mux/demux (unisce video + audio o li separa), transcodifica (cambio codec, risoluzione, fps, bitrate), filtri (fade-in/out, scale, sottotitoli, crop, velocità), estrazione (audio con `-vn`, frame singoli con `-ss` + `-frames:v 1`), assemblaggio (immagini → video, concat), streaming (HLS, RTMP).

#### Installazione su Windows

```powershell
# Opzione 1 — winget (consigliata)
winget install ffmpeg
#   → build Gyan.dev, aggiunge ffmpeg.exe al PATH
#   → apri un nuovo terminale (il PATH si aggiorna al riavvio della shell)
ffmpeg -version

# Opzione 2 — Chocolatey
choco install ffmpeg -y

# Opzione 3 — Scoop
scoop install ffmpeg

# Opzione 4 — Manuale
# 1. Scarica il build da https://www.gyan.dev/ffmpeg/builds/ (release essentials) o BtbN
# 2. Estrai lo zip (es. in C:\tools\ffmpeg)
# 3. Aggiungi C:\tools\ffmpeg\bin al PATH di sistema
# 4. Riavvia il terminale e verifica con ffmpeg -version
```

Verifica: `ffmpeg -version` e `ffprobe -version`.

#### Comandi essenziali applicati al nostro flusso

**Mux video + audio** (il caso d'uso principale — unisci l'animazione muta con la narrazione):

```bash
ffmpeg -i animation.mp4 -i narration.mp3 -c:v copy -c:a aac -shortest final_video.mp4
```

**Con fade-out audio negli ultimi 2 secondi** (durata totale es. 27.1s):

```bash
ffmpeg -i animation.mp4 -i narration.mp3 \
  -c:v copy -c:a aac \
  -af "afade=t=out:st=25.1:d=2" \
  -shortest final_video.mp4
```

**Ispezionare durata/codec di un file**:

```bash
ffprobe -v error -show_entries format=duration final_video.mp4
ffprobe -v error -show_entries stream=codec_name,width,height -of default=noprint_wrappers=1 final_video.mp4
```

**Hardcodare i sottotitoli** (SRT generati dai timestamp Whisper):

```bash
ffmpeg -i video.mp4 -vf "subtitles=subtitles.srt" out.mp4
```

**Estrarre l'audio** da un video:

```bash
ffmpeg -i video.mp4 -vn -c:a libmp3lame audio.mp3
```

**Convertire MP4 → GIF**:

```bash
ffmpeg -i video.mp4 -vf "fps=15,scale=640:-1" output.gif
```

**Concatenare due video** (stesso codec/risoluzione):

```bash
ffmpeg -f concat -safe 0 -i lista.txt -c copy merged.mp4
# lista.txt: file 'part1.mp4' / file 'part2.mp4'
```

### 9.5 Riepilogo del flusso completo

```
1. Diagramma .excalidraw
2. Excalimate (MCP/skill) → progetto V2 animato (.excalimate.json)
3. Export in browser (locale o app.excalimate.com) → animation.mp4
   (oppure: SVG animato / Lottie / dotLottie per embed vettoriali)
4. TTS (VoiceBox: Chatterbox/Qwen3-TTS) → narration.mp3
5. FFmpeg: mux video + audio (+ sottotitoli, fade) → final_video.mp4
```

---

## 10. Il MCP server: configurazione, tool e live preview

### 10.1 Le tre modalità d'uso

1. **Web app manuale** — vai su [app.excalimate.com](https://app.excalimate.com), disegni e animi a mano con il timeline editor. Zero installazione.
2. **MCP server + AI (HTTP, live preview)** — avvii `npx @excalimate/mcp-server`, colleghi il tuo coding agent, e l'AI crea/anima mentre **guardi i cambiamenti apparire in tempo reale** nell'app tramite SSE. Modalità raccomandata.
3. **MCP server + AI (stdio, no live preview)** — per client che supportano solo stdio. L'AI lavora "alla cieca", poi salvi un checkpoint (`save_checkpoint`) e lo importi nell'app per renderizzare/condividere. È la modalità configurata per OpenCode in questo repo.

### 10.2 Installazione e configurazione

**Prerequisiti**: Node.js (per il MCP server; `npx` per il quick start). Per l'uso hosted: solo un browser.

**Opzione 1 — MCP HTTP in OpenCode (consigliata: live preview):**

```bash
npx @excalimate/mcp-server
# -> MCP server listening on http://127.0.0.1:3001/mcp
```

```jsonc
// ~/.config/opencode/opencode.json
{
  "mcp": {
    "excalimate": {
      "type": "remote",
      "url": "http://127.0.0.1:3001/mcp"
    }
  }
}
```

Dopo l'inizializzazione della sessione, il server stampa la **preview pairing URL**; copiala in **File → Preferences** su `app.excalimate.com` e clicca **Live**. ⚠️ In modalità HTTP il server va **avviato a parte** (OpenCode non fa spawn dei server `remote`).

**Opzione 2 — MCP stdio in OpenCode (semplice, no live preview) — quella in uso:**

```jsonc
{
  "mcp": {
    "excalimate": {
      "type": "local",
      "command": ["npx", "-y", "@excalimate/mcp-server", "--stdio"]
    }
  }
}
```

Niente live preview: l'AI crea scene/animazioni, tu salvi con `save_checkpoint` e importi il progetto V2 nell'app per renderizzare/condividere.

**Opzione 3 — VS Code / Copilot (HTTP, live preview)**: in `.vscode/mcp.json` con `"type": "http", "url": "http://localhost:3001/mcp"`.

**Opzione 4 — Claude Desktop (stdio, no live preview)**: in `claude_desktop_config.json` con `command: "npx"`, `args: ["@excalimate/mcp-server", "--stdio"]`.

**Build da sorgente:**

```bash
git clone https://github.com/excalimate/excalimate.git
cd excalimate
npm install
npm run build --workspace @excalimate/project-schema
npm run build --workspace @excalimate/animation-core
npm run build --workspace @excalimate/mcp-server
cd mcp-server
node dist/index.js          # HTTP mode
node dist/index.js --port 4000
node dist/index.js --stdio  # stdio mode
```

### 10.3 I 35 tool MCP

**V2 Action Tools (consigliati prima dei keyframe grezzi):**

| Tool | Descrizione |
|------|-------------|
| `auto_animate` | Analizza scope/style espliciti e compila la ricetta deterministica condivisa |
| `apply_animation_preset` | Applica un preset strutturato (fade, draw, pop, slide direzionale) |
| `upsert_action_sequence` | Aggiunge/aggiorna azioni gestite tipizzate |
| `get_action_sequence` | Restituisce azioni e revisioni di authoring |
| `create_camera_move` | Crea un'azione camera V2 gestita |
| `validate_project` | Valida il contenuto con il codec V2 condiviso |

**Scene Tools:** `read_me` · `get_examples` · `create_scene` · `add_elements` · `remove_elements` · `update_elements` · `get_scene` · `clear_scene` · `delete_items`

**Animation Tools:** `add_keyframe` · `add_keyframes_batch` · `remove_keyframe` · `create_sequence` · `set_clip_range` · `get_timeline` · `clear_animation`

**Camera Tools:** `set_camera_frame` · `add_camera_keyframe` · `add_camera_keyframes_batch`

**Inspection Tools:** `are_items_in_line` · `is_camera_centered` · `items_visible_in_camera` · `animations_of_item`

**Checkpoint Tools:** `save_checkpoint` · `load_checkpoint` · `list_checkpoints`

**Sharing Tools (deprecato):** `share_project` — restituisce `isError: true` e non legge né carica contenuto: indirizza a `save_checkpoint`, import V2 e al flusso di sharing autenticato dal browser.

**Workflow d'esempio** (dal README ufficiale):

```
1. read_me
2. create_scene { elements: [...] }
3. auto_animate { scope: { elementIds: ["box1","arrow1","box2"] }, style: { intensity: "balanced" } }
4. get_action_sequence
5. validate_project
6. set_clip_range { start: 0, end: 5000 }
7. save_checkpoint { id: "demo" }
```

### 10.4 Sicurezza del server HTTP

Bind di default `127.0.0.1` (loopback). Esporre in rete richiede token esplicito e allowlist:

```bash
excalimate-mcp \
  --host 192.168.1.20 \
  --auth-token "almeno-16-caratteri" \
  --allowed-hosts 192.168.1.20 \
  --allowed-origins https://app.excalimate.com
```

Controlli su Origin, Host, autenticazione e Fetch Metadata su `/mcp`, `/live`, `/state`. Il server rifiuta Host style DNS-rebinding.

### 10.5 Variabili d'ambiente e limiti

| Setting | Default | Environment |
|---|---:|---|
| Bind host | `127.0.0.1` | `EXCALIMATE_HOST` |
| Allowed browser origins | local Vite + domini Excalimate | `EXCALIMATE_ALLOWED_ORIGINS` |
| Allowed Host values | nomi loopback / host bind | `EXCALIMATE_ALLOWED_HOSTS` |
| JSON body limit | 1 MiB | `EXCALIMATE_BODY_LIMIT_BYTES` |
| Request timeout | 30 s | `EXCALIMATE_REQUEST_TIMEOUT_MS` |
| Sessioni MCP concorrenti | 16 | `EXCALIMATE_MAX_SESSIONS` |
| Client SSE preview | 32 | `EXCALIMATE_MAX_SSE_CLIENTS` |
| Session idle TTL | 30 min | `EXCALIMATE_SESSION_TTL_MS` |

Esistono anche limiti sulle risorse di progetto: numero di elementi, tracce, keyframe, stringhe, nesting, tempi di animazione, dimensione totale dello stato, rate di mutazione per-sessione.

---

## 11. Work log e lesson learned

Cronaca del processo completo: installazione, creazione delle animazioni, problemi risolti e competenze acquisite.

### 11.1 Installazione (MCP server e skill)

- **MCP server**: `@excalimate/mcp-server` v0.5.0 (npm, via `npx`), config in `~/.config/opencode/opencode.json` (tipo `local`, stdio). **Critico**: i 35 tool MCP sono disponibili solo dopo **riavvio di OpenCode** — configurare a sessione in corso non li espone.
- **Skill AI ufficiali (16)**: scaricate dal repo `excalimate/excalimate` (tarball GitHub), installate in `.claude/skills/excalimate-*`: `excalimate-core`, `excalimate-animated-presentations`, `excalimate-animation-patterns`, `excalimate-architecture-diagrams`, `excalimate-comparison-diagrams`, `excalimate-data-pipelines`, `excalimate-diagram-theming`, `excalimate-er-diagrams`, `excalimate-explainer-animations`, `excalimate-export-optimization`, `excalimate-flowcharts`, `excalimate-mind-maps`, `excalimate-network-topologies`, `excalimate-org-charts`, `excalimate-sequence-diagrams`, `excalimate-timeline-roadmaps`.
- **Skill personalizzate (2)**: `excalimate-animate-excalidraw` ed `excalimate-narrated-video`, create e iterate nelle sessioni di lavoro, sincronizzate nel repo in [`skills/`](skills/).

### 11.2 Animazione base e cinematica

**Animazione base** (da `skill_overview_catppuccin.excalidraw`): `clear_scene → create_scene (bg + titolo) → add_elements ×4 → upsert_action_sequence (21 azioni fade) → set_clip_range → validate_project → save_checkpoint → get_scene + get_timeline → export V2`.

Invece di 251 keyframe grezzi, una singola chiamata `upsert_action_sequence` definisce **21 azioni `fade`** incatenate con `startMode: "afterPrevious"` (il server calcola i tempi assoluti). Ordine logico: titolo → Filosofia (4) → Multi-Zoom (3) → Workflow (5) → Visual Patterns (5) → Evidence (3).

Numeri: **76 elementi** (75 + 1 sfondo Catppuccin), **75 tracce** opacity gestite, **21 azioni**, 14 s di reveal + 3 s di lettura = **17 s** (clip 0-17000 ms).

**Animazione cinematica**: partendo dal checkpoint della base, si aggiungono keyframe camera con `add_camera_keyframes_batch` seguendo la stessa sequenza logica (la camera atterra su ogni sezione quando viene rivelata). Esempio di shot plan (12 posizioni, 48 keyframe, frame 1340):

| Tempo | Shot | Scale | translateX | translateY | Note |
|-------|------|-------|------------|------------|------|
| 0 | Overview | 1.0 | 0 | 0 | Vista totale iniziale |
| 700 | Titolo | 0.75 | 50 | -240 | Zoom lento sul titolo (700 ms) |
| 1100 | HOLD titolo | 0.75 | 50 | -240 | Hold 400 ms per leggere |
| 1700 | Filosofia | 0.68 | -410 | -92 | Pan a sinistra |
| 3200 | HOLD Filosofia | 0.68 | -410 | -92 | Hold durante il contenuto |
| 3900 | Multi-Zoom | 0.68 | -410 | 105 | Pan in giù |
| 4400 | Workflow | 0.65 | 0 | -25 | Pan al centro |
| 7400 | HOLD Workflow | 0.65 | 0 | -25 | Hold (sezione lunga) |
| 7900 | Patterns | 0.66 | 410 | -102 | Pan a destra |
| 12000 | HOLD Patterns | 0.66 | 410 | -102 | Hold (sezione lunga) |
| 12400 | Evidence | 0.95 | 10 | 252 | Pan in basso, zoom out |
| 14300 | Overview | 1.0 | 0 | 0 | Zoom out finale |

### 11.3 Problemi risolti e lesson learned

**4.1 — Formato file V2 (`@excalimate/project-schema`)**: il file esportato con struttura manuale produceva `Unsupported project version "missing"`. Causa: `readVersion()` legge `version` come **stringa** — deve essere letteralmente `"2.0.0"`, non il numero `2`. Struttura corretta: `scene` è un **oggetto** `{elements, appState, files}` (non array piatto); `playback` usa `clipStart`/`clipEnd` (non `clipRange`); `metadata` richiede `id`, `name`, `createdAt`, `updatedAt` (ISO datetime); i campi di timeline/authoring/playback sono `.strict()`; gli elementi della scena sono `.passthrough()`.

**4.2 — Scala camera: direzione invertita**: con `scale > 1` il diagramma rimpiccioliva (zoom out). In Excalimate `scale` rappresenta la **dimensione del viewport**: `scale < 1.0` = zoom IN; `scale > 1.0` = zoom OUT. Usare 0.55-0.75 per lo zoom in; mai superare 1.0 tranne la vista totale.

**4.3 — Framing: elementi tagliati**: zoom eccessivo (scale 0.55-0.58) con translate non calcolati sui bounding box reali. Per ogni sezione: bounding box → centro `((minX+maxX)/2, (minY+maxY)/2)` → translate = centro_sezione − centro_camera_base → scala minima `max(bw/base_w, bh/base_h)` con margine → verificare che `centro ± visible_dimension/2` contenga tutto il bounding box.

**4.4 — Camera drift su sezioni lunghe**: con `easeInOut` tra keyframe distanti > 1500 ms la camera si muoveva lentamente durante tutta la sezione. Soluzione: **hold keyframe** — due keyframe alla stessa posizione a tempi diversi creano un periodo di stazionamento. Necessario per sezioni con gap > 1500 ms. **Vale anche per l'apertura**: i keyframe a t=0 non tengono ferma la camera — serve un hold esplicito a ~2400 ms con i valori full-view (regola critica 4 della skill, [5.7](#57-regole-critiche-apprese-dalla-pratica)).

**4.5 — Velocità e leggibilità**: zoom iniziale 700 ms (da 200 ms), hold titolo 400 ms, transizioni 500-700 ms, zoom finale 1900 ms (slow zoom out cinematografico).

**4.6/4.7 — Sfondo bianco ai bordi**: nella versione base il rettangolo sfondo (1300×660) era più piccolo dell'area visibile del camera frame 16:9 (1340×754) → allargato a coprire tutta l'area visibile. Nella versione cinematica il bordo riappariva durante i pan/zoom → lo sfondo deve coprire l'**unione di tutte le aree visibili** di tutte le posizioni camera + margine (es. `x:-400, y:-300, width:2200, height:1400`). Nota: lo sfondo oversize serve **solo per la versione cinematica**; nella standard è innocuo ma inutile.

**4.8 — `appState.viewBackgroundColor` non renderizzato**: impostarlo nel file V2 non ha effetto — l'unico approccio che funziona è il rettangolo sfondo oversize (impostare comunque `viewBackgroundColor` come fallback futuro).

**4.8-bis — Estrazione del progetto V2 dal server**: `save_checkpoint` salva in memoria server, non produce un file; `load_checkpoint` restituisce solo un messaggio di testo. Soluzione: `get_scene` + `get_timeline` separati, poi composizione del documento V2 con uno script Node.js.

**4.9 — Export video non automatizzabile**: il server MCP non può generare video/GIF — il rendering avviene nel browser via WebCodecs/gif.js. Workflow: import in app.excalimate.com → Play → Export (manuale). **Risolto in seguito** dalla skill `excalimate-narrated-video` con l'export automatico Playwright.

**4.10 — Keyframe same-time (dal video narrato)**: nel retime, l'end dell'opening e l'arrivo del primo shot condividevano lo stesso timestamp (t=18870) con valori diversi → il renderer interpolava per TUTTO l'intro verso il primo shot (frame bianchi in alto/sinistra). Soluzione: l'hold di apertura termina **400 ms prima** dell'arrivo del primo shot (`OPENING_TRANSITION_MS = 400` in `retime_project.py`) — nessun keyframe condivide lo stesso tempo.

**4.11 — Engine TTS default**: Qwen3-TTS era il default; il confronto reale ha mostrato che **Chatterbox Multilingual gestisce meglio l'italiano** (timbro meno fedele alla voce, ma prosodia superiore) → default cambiato a `chatterbox`, con la possibilità di tornare a `qwen` via `script.json`.

**4.12 — Validità degli `index` (ordine elementi)**: oltre ~62 elementi i key sequenziali del server diventano chiavi Excalidraw invalide (parte frazionaria che termina con `0`, es. `a90`, `a100`) → l'app mostra un *infinite spinner*. Sempre eseguire `tools/reindex_project.mjs` (Step 7b).

### 11.4 Strumenti MCP utilizzati

| Tool | Uso |
|------|-----|
| `clear_scene` | Reset canvas |
| `create_scene` | Crea scena iniziale (bg + elementi base) |
| `add_elements` | Aggiunge elementi per sezione |
| `upsert_action_sequence` | Azioni fade (afterPrevious o absolute) |
| `set_clip_range` | Durata animazione |
| `set_camera_frame` | Posizione/dimensione camera base |
| `add_camera_keyframes_batch` | Keyframe camera (pan+zoom) |
| `validate_project` | Verifica V2 |
| `save_checkpoint` | Persistenza stato server |
| `get_scene` | Estrazione elementi per export |
| `get_timeline` | Estrazione timeline per export |
| `read_me` | Riferimento formato elementi e azioni |
| `get_examples` | Esempi few-shot |
| `update_elements` | Modifica proprietà (es. resize sfondo) |

---

## 12. Esempi e test

### 12.1 `esempi/` — skill_overview_catppuccin

Esempio completo del diagramma di panoramica della skill Excalidraw (tema Catppuccin Mocha), creato con i tool MCP nativi. File:

| File | Descrizione |
|------|-------------|
| `skill_overview_catppuccin.excalidraw` | Diagramma statico originale |
| `skill_overview_catppuccin_animated.excalimate.json` | Animazione base (reveal sequenziale, 17 s, 1340×754) |
| `skill_overview_catppuccin_cinematic.excalimate.json` | Animazione cinematica (reveal + pan/zoom, 27.1 s, 1340×754) |
| `skill_overview_catppuccin_cinematic_fhd.excalimate.json` | Cinematica **Full HD 1920×1080** (27.1 s — creata con la skill aggiornata) |
| `skill_overview_catppuccin_narrato.excalimate.json` | Progetto retimato sul parlato (pipeline narrata) |
| `skill_overview_catppuccin_narrato_gen.excalimate.json` / `_narrato_v2.excalimate.json` | Varianti del retime (genealogia dell'iterazione) |
| `voce/` | Audio e video della pipeline narrata: `script.json`, `sections.json`, `narration.wav`, `*.wav` per sezione, `animation*.mp4` (auto/online/skill), `final*.mp4`, `retime_project.py` |

Timeline della presentazione base (14 s): titolo → Filosofia (ARGUE not DISPLAY, Isomorphism/Education Test, DISPLAY vs ARGUE) → Multi-Zoom (L1/L2/L3) → Workflow (4 step + loop fix&retry + consegna) → Visual Patterns (Fan-Out, Convergence, Tree, Timeline) → Evidence (pannello + snippet + nota). Dettagli completi in [`esempi/README.md`](esempi/README.md).

### 12.2 `tests/` — ciclo dell'acqua

Test end-to-end della **pipeline narrata completa** sul diagramma del ciclo dell'acqua (sorgente: `ai_diagrams/excalidraw/tests/ciclo_acqua_test/ciclo_acqua_catppuccin.excalidraw`). File:

| File | Descrizione |
|------|-------------|
| `ciclo_acqua_catppuccin.excalimate.json` | Animazione base (prodotta dalla skill `excalimate-animate-excalidraw`) |
| `ciclo_acqua_catppuccin_narrated.excalimate.json` | Progetto retimato sui timestamp speech |
| `voce/` | **Versione Qwen3-TTS**: `script.json` (13 sezioni, voce "My Voice", engine `qwen` 1.7B), `sections.json` (timestamp misurati, totale 179.6 s), `*.wav` per sezione, `narration.wav`, `animation.mp4`, `final.mp4` |
| `voice-chatterbox/` | **Versione Chatterbox** (default attuale): stessa struttura, engine `chatterbox` — miglior gestione dell'italiano |

Script di esempio (da `tests/voce/script.json`):

```json
{
  "title": "Il Ciclo dell'Acqua",
  "language": "it",
  "voice_profile": "My Voice",
  "engine": "qwen",
  "model_size": "1.7B",
  "pause_between_sections_ms": 400,
  "sections": [
    {
      "id": "intro",
      "text": "Il ciclo dell'acqua è uno dei cicli vitali del pianeta: l'acqua si sposta in continuazione tra le riserve dell'idrosfera, cambiando stato fisico. Non c'è un inizio né una fine: evaporazione, condensazione, precipitazione, infiltrazione e scorrimento si ripetono senza sosta, e nessuna molecola si perde mai.",
      "suggested_duration_ms": 11000,
      "action_ids": ["a_title", "a_cycle"]
    },
    {
      "id": "sole",
      "text": "Tutto comincia dal Sole, l'energia motrice del ciclo. Senza il raffreddamento dell'evaporazione, l'effetto serra porterebbe la temperatura superficiale a sessantasette gradi.",
      "suggested_duration_ms": 6000,
      "action_ids": ["b_sun", "b_suntext"]
    }
  ]
}
```

E il corrispondente `sections.json` misurato (estratto):

```json
{
  "sections": [
    {"id": "intro", "duration_ms": 18720, "action_ids": ["a_title", "a_cycle"], "start_ms": 0, "end_ms": 18720},
    {"id": "sole", "duration_ms": 11600, "action_ids": ["b_sun", "b_suntext"], "start_ms": 19120, "end_ms": 30720}
  ],
  "total_ms": 179620,
  "pause_between_sections_ms": 400,
  "sample_rate": 24000,
  "lead_in_ms": 300,
  "tail_ms": 500,
  "tts_backend": "voicebox"
}
```

Nota: le sezioni di narrazione seguono l'ordine dei reveal; la prima sezione (intro) corrisponde alla vista totale iniziale.

---

## 13. Prompt di esempio

Prompt reali usati nelle sessioni di lavoro, da usare come riferimento per invocare le skill.

### Per la skill `excalimate-animate-excalidraw`

```
"Anima il diagramma foo.excalidraw"
"Prendi bar.excalidraw e crea una presentazione animata"
"Crea una versione cinematica con pan e zoom di baz.excalidraw"
"Anima diagram.excalidraw in versione cinematica con zoom gentle"
"Creare presentazione da skill_overview_catppuccin.excalidraw, cinematic, 3s di lettura finale"
```

Richieste di iterazione sulla qualità (dalla sessione `ses_04c4`):

> "vorrei che rifacessi l'ultima animazione dando più tempo (un paio di secondi almeno) tra il momento in cui si vede l'immagine con tutto il titolo iniziale le successive scene. metti anche un maggiore tempo di easeout finale perché dopo la scritta finale poi il video termina subito"

> "rifai l'ultima animazione perché non credo che ci sia il tempo di ease finale e iniziale che avevo chiesto"

Richieste di configurazione/aggiornamento (dalla sessione `ses_04c4`):

> "controlla che la skill che abbiamo creato excalimate-animate-excalidraw nella variante standard non utilizzi una dimensione fissa della canvas 1340x754 ma permetta di generare una dimensione dell'animazione configurabile e in default in full hd. stessa cosa anche per la modalità cinematic"

> "spiegami come avviene la centratura del diagramma rispetto alla canvas di output di excalimate"

> "ok, aggiungi questi dettagli nella documentazione della skill con anche suggerimenti su quale output selezionare e/o su quali dimensioni di input sarebbero ottimali per il diagramma excalidraw per ottenere renderizzazioni ottimali in fullhd, etc."

### Per la skill `excalimate-narrated-video`

Pipeline completa in un colpo solo (dalla sessione `ses_039c`):

> "ora usa la skill excalimate-animate-excalidraw per avere una versione cinematic di @ai_diagrams/excalidraw/tests/ciclo_acqua_test/ciclo_acqua_catppuccin.excalidraw poi usa la skill excalimate-narrated-video per avere il video cinematico dell'animazione con lo stesso testo che abbiamo usato nella generazione video precedente. Usa il default chatterbox, quindi potresti riusare i file che già sono stati prodotti. il risultato del video deve essere messo nella cartella voce-chatterbox-cinematic dentro @ai_diagrams/excalimate/tests"

Cambio engine TTS mantenendo la voce clonata (dalla sessione `ses_039c`):

> "ok, funziona. ora vorrei una versione del video narrato con il TTS chatterbox di voicebox. usa sempre la mia voce (My Voice) ma come engine usa chatterbox le cui caratteristiche puoi vedere invocando le api di voicebox. Mantieni la vecchia versione fatta con audio TTS generato da Qwen TTS e crea la nuova versione in voice-chatterbox. usa le skill appropriate"

Aggiornamento del default della skill (dalla sessione `ses_039c`):

> "la versione chatterbox anche se ha un timbro vocale meno fedele alla mia voce riesce a gestire meglio l'italiano. Aggiorna la skill per far usare di default chatterbox ma mantieni la possibilità per l'utente di cambiare modello. verifica che le skill excalidraw-animate-excalidraw e excalidraw-narrated-video abbiano i fix che hanno consentito di ottenere un buon risultato in questa chat"

### Richieste di documentazione (storiche, hanno generato questa guida)

> "dovresti creare anche una documentazione su come si usa la skill che permette di animare un diagramma excalidraw con excalimate"

> "ricontrolla @proposta_video_audio.md"

> "se volessi implementare il rendering dell'animazione (e il player) direttamente in locale senza passare per https://app.excalimate.com/ come potrei fare?"

> "crea un documento dettagliato con tutte le opzioni di installazione dell'app locale con i pro e i contro e con i requisiti e gli step necessari per l'installazione. Spiega anche bene cosa fa l'applicazione web https://app.excalimate.com/ e quali risorse (quella della macchina client?) utilizza per il rendering video."

> "spiega bene cosa fa e come si installa ffmpeg. Spiega bene Lottie e le animazioni in generale e nel contesto di excalimate"

> "poi ti devi assicurare che le versioni delle skill che sono in questo repo riflettano le skill installate localmente. le skill in questo repo sono nelle cartelle @ai_diagrams/excalimate/skills/excalimate-animate-excalidraw e in @ai_diagrams/excalimate/skills/excalimate-narrated-video"

---

## 14. Limiti, considerazioni e verdetto

### Limiti e considerazioni

- **Progetto 0.x, non GA stabile**: API e tool possono cambiare. Codice scritto in gran parte con AI (cauzione del README ufficiale). Adozione limitata (46★, 52 commit) — community giovane, longevità non garantita.
- **Export solo browser**: il server MCP produce solo il progetto V2 JSON; video/GIF richiedono la web app (o l'export automatico della skill narrata).
- **Live preview richiede browser**: senza browser, niente preview in tempo reale (modalità stdio).
- **Hardware per il TTS locale**: VoiceBox (Chatterbox/Qwen3-TTS) richiede GPU/VRAM adeguate; in alternativa backend cloud (OpenAI/ElevenLabs) con la stessa pipeline.
- **Retime presuppone l'ordine**: l'ordine delle sezioni di narrazione deve combaciare con l'ordine degli shot camera del progetto.
- **Scene molto grandi**: molti elementi/keyframe possono andare a sbattere contro i limiti di risorsa del server (elementi, tracce, keyframe, dimensione stato, rate di mutazione).
- **Estetica hand-drawn** di Excalidraw: coerente per animazioni informali/spiegazioni; per tecnica/Office resta draw.io.
- **Dipendenze esterne**: la web app ospitata carica risorse da Cloudflare/unpkg/GitHub; per l'offline totale serve la build locale.

### Verdetto: quando conviene davvero

**Excalimate è l'unico tool della famiglia Excalidraw che produce animazioni/video.** Conviene quando il prodotto finale deve **muoversi**:

- ✅ **Video esplicativi** di un'architettura o flusso (reveal sequenziale di componenti) — con la pipeline narrata: **video didattici con voce clonata e sincronizzazione perfetta**
- ✅ **GIF animate** per documentazione, README, chat
- ✅ **SVG animato** embedded in pagine/docs · **Lottie/dotLottie** per app/web
- ✅ **Camera pan/zoom** per walkthrough cinematografici di diagrammi complessi
- ✅ **Presentazioni animate** dove l'estetica hand-drawn è appropriata

**Non conviene quando**:

- ❌ Serve un diagramma **statico** per Obsidian/Office → skill Excalidraw, yctimlin, o draw.io
- ❌ Serve output **PowerPoint nativo** → draw.io (`drawio2pptx.py`)
- ❌ Serve **stabilità/GA** per produzione critica → progetto 0.x, giovane
- ❌ Si è **offline senza browser** → la live preview e l'export manuale richiedono il browser

---

## 15. Riferimenti

### Progetto

- **Repo**: [github.com/excalimate/excalimate](https://github.com/excalimate/excalimate)
- **App**: [app.excalimate.com](https://app.excalimate.com) · **Landing**: [excalimate.com](https://excalimate.com)
- **npm**: [`@excalimate/mcp-server`](https://www.npmjs.com/package/@excalimate/mcp-server)
- **MCP Server Docs**: [mcp-server/README.md](https://github.com/excalimate/excalimate/blob/main/mcp-server/README.md)
- **Glama**: [glama.ai/mcp/servers/excalimate/excalimate](https://glama.ai/mcp/servers/excalimate/excalimate)
- **Documentazione V2** (docs/ nel repo): v2-release, v2-user-guide, hosted-player, mcp-v2, security-and-sharing, accessibility, export-runtime
- **Licenza**: MIT · **Ispirazione**: [excalidraw-animate](https://github.com/dai-shi/excalidraw-animate)

### Skill e tool collegati

- [`skills/excalimate-animate-excalidraw/`](skills/excalimate-animate-excalidraw/) — skill (e `references/`) per animare un `.excalidraw`
- [`skills/excalimate-narrated-video/`](skills/excalimate-narrated-video/) — skill (SKILL.md, README.md, `references/`, `scripts/`, `tools/`) per il video narrato
- **VoiceBox**: [github.com/jamiepine/voicebox](https://github.com/jamiepine/voicebox) — REST API `127.0.0.1:17493` (`/docs` per lo schema OpenAPI)
- **FFmpeg**: [ffmpeg.org](https://ffmpeg.org) · build Windows: [gyan.dev](https://www.gyan.dev/ffmpeg/builds/)
- **Lottie**: [lottiefiles.com](https://lottiefiles.com) · dotLottie: [dotlottie.io](https://dotlottie.io)

### Documenti correlati nel repo

- [`esempi/README.md`](esempi/README.md) — esempio `skill_overview_catppuccin` (come è stata creata l'animazione base)
- [`../confronto_excalidraw_vs_drawio.md`](../confronto_excalidraw_vs_drawio.md) — confronto Excalidraw (statico) vs draw.io per destinazioni Office
- [`../themed_excalidraw_diagram_skill/`](../themed_excalidraw_diagram_skill/) — skill file-first per diagrammi Excalidraw statici (4 temi)
- [`../excalidraw_mcp/`](../excalidraw_mcp/) — MCP ufficiale (MCP Apps, non funziona in OpenCode)
- [`../yctimlin_mcp_excalidraw/`](../yctimlin_mcp_excalidraw/) — canvas server locale per diagrammi statici (26 tool, Obsidian-native)
- [`../drawio/`](../drawio/) — stack draw.io (skill + MCP) per diagrammi Office/PPT
- `../session-ses_04c4.md` e `../session-ses_039c.md` — sessioni di lavoro da cui sono nate skill, test e questa documentazione
