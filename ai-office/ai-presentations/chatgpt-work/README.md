# chatgpt-work — Presentazioni generate con ChatGPT (variante gpt-work)

> Documentazione degli esperimenti di questo laboratorio sulla generazione di presentazioni
> `.pptx` con **ChatGPT nella variante "gpt-work"** (l'agente OpenAI con strumenti di
> esecuzione). Insieme alla cartella `codex-slides/`, rappresenta la stessa famiglia di
> strumenti: chatGPT nella variante gpt-work oppure nella variante Codex.
> Visione d'insieme: [`../README.md`](../README.md).

## Contesto dell'esperimento

L'obiettivo è stato verificare quanto un agente OpenAI (gpt-work) sia in grado di produrre un
deck di slide `.pptx` nativo e modificabile partendo da:

1. un **documento sorgente in Markdown** (il contenuto narrativo);
2. un **deck di riferimento in `.pptx`** (il template visivo da rispettare).

Il riferimento visivo usato negli esperimenti è un deck prodotto da unPaper in questo
laboratorio ("Come leggono i documenti gli agenti AI", 17 slide, palette avorio/carbone,
Palatino Linotype/Arial, footer AI-IO), mentre il contenuto narrativo proviene da
`ai-io/come-leggono-i-documenti-gli-agenti.md`.

## Cosa è stato prodotto

| File | Descrizione |
|---|---|
| `come-leggono-i-documenti-gli-agenti.pptx` | Deck di 15 slide generato da gpt-work duplicando le slide del template e riscrivendo il testo in place |
| `come-leggono-i-documenti-gli-agenti.pptx.inspect.ndjson` | Ispezione strutturale del deck prodotto (layout, forme, testo) |
| `come-leggono-i-documenti-gli-agenti-ai-15-slide.pptx` | Seconda versione del deck (15 slide) con QA finale completata |
| `come-leggono-i-documenti-gli-agenti-ai-15-slide.pptx.inspect.ndjson` | Ispezione strutturale della seconda versione |
| `come-generano-immagini-e-video-gli-agenti-mooc.pptx` | Deck MOOC (12 slide) su "Come generano immagini e video gli agenti AI", prima versione |
| `come-generano-immagini-e-video-gli-agenti-mooc-v2.pptx` | Deck MOOC riprogettato visivamente (v2) con immagine hero generata dall'AI |
| `come-generano-immagini-e-video-gli-agenti-mooc-v2.pptx.inspect.ndjson` | Ispezione strutturale della v2 |

## Il flusso di lavoro seguito (primo esperimento: replica del template)

L'agente ha lavorato in una cartella di lavoro temporanea (`.tmp-document-agents-ppt/`),
seguendo un processo a fasi. Le cartelle `.tmp-*` contengono artefatti di lavoro (render di
QA, montaggi, dump di layout) e **non sono versionate** nel repo: la descrizione che segue
documenta il processo che le ha prodotte.

1. **Audit del template** (`template-audit.txt`, `inspect-full-template.mjs`,
   `inspect-starter-full.mjs`, `template-starter.pptx.inspect.ndjson`): lettura del deck di
   riferimento per estrarre palette, tipografia, composizioni riusabili e "insertion contract"
   (regole di replica: duplicare le slide sorgente, riscrivere i testi in place, mantenere
   forme decorative, griglie, footer e gerarchia tipografica).
2. **Piano di costruzione** (`create-template-plan.mjs`, `template-frame-map.json`,
   `template-starter.manifest.json`): mappa slide-sorgente → slide-destinazione con ruolo
   narrativo e target di modifica (`rewrite` su shape specifiche per ID).
3. **Build** (`build-deck.mjs`): costruzione del `.pptx` con `pptxgenjs`, duplicando le slide
   del template e riscrivendo il testo dai contenuti Markdown.
4. **QA** (`qa/`): `template-plan-check` e `template-fidelity-check` (entrambi passati) per
   verificare che il piano sia stato rispettato e che la fedeltà al template regga.
5. **QA finale** (`final-qa/`): per ogni slide, render PNG (`slide-01.png`…`slide-15.png`) +
   dump JSON del layout (`slide-01.layout.json`…), `final-inspect.ndjson` e montaggio
   (`deck-montage.webp`) per il confronto visivo.
6. **Log delle deviazioni** (`deviation-log.txt`): documentazione esplicita di ogni scostamento
   strutturale/narrativo dal template (es. la slide 9 riusa una composizione a tre colonne
   invece della tabella densa; la slide 13 riusa la composizione per i tool della pipeline; la
   slide sorgente 16 è assorbita nella conclusione). Palette, font, griglie e footer restano
   invariati.

## Il flusso di lavoro seguito (secondo esperimento: deck MOOC con immagine generata)

Il secondo esperimento (`visual-rebuild/`, `come-generano-immagini-e-video-gli-agenti-mooc*.pptx`)
ha verificato la capacità di **creare un deck da zero con un proprio sistema visivo**:

- **Sorgente contenuti** (`source-notes.txt`): il documento
  `ai-io/come-generano-immagini-e-video-gli-agenti.md`; il deck condensa i sezioni su modelli
  autoregressivi, diffusion, spazi latenti, U-Net/DiT, tecniche di controllo, generazione
  video e orchestrazione degli agenti per un pubblico MOOC.
- **Riferimento brand** (`design-notes.txt`): il deck usa come vocabolario visivo il template
  unPaper `my-template.pptx` (bianco ghiaccio, accento cyan elettrico, verde profondo di
  supporto, arancio per i dettagli, contrasto tipografico editoriale, footer corso compatto).
- **Immagine generata dall'AI** (`hero-diffusion.png`): generata con la generazione di immagini
  di OpenAI appositamente per il deck — illustrazione astratta di concept, non fonte fattuale.
  Questa è la dimostrazione del punto di forza di questo strumento: **iniettare immagini reali
  nelle slide**.
- **Build e revisione** (`build-revised-deck.mjs`): costruzione della v2 con layout riprogettati;
  `final-renders/` (slide-01…12), `final-layouts/`, `final-inspect.ndjson`, `montage.png` e
  `final-export-montage.png` per la verifica visiva.

## Revisione del template (`.tmp-template-review/`)

Cartella di supporto al primo esperimento: contiene `template-contact-sheet.png` (contatto
visivo del template di riferimento) e `slide-renders/` (render delle 17 slide sorgente).
Serve per confrontare visivamente il risultato dell'agente con il template.

## Valutazione dell'esperienza

**Punti di forza verificati**

- Il risultato è un `.pptx` **nativo e pienamente modificabile** in PowerPoint.
- Il sistema è **tutto compreso**: progettazione, generazione del codice, esecuzione, QA e
  correzioni avvengono nello stesso ambiente, senza tool esterni.
- Capacità di **iniettare immagini reali** (generate o fornite) nelle slide.
- Controllo di **ogni singolo dettaglio** delle slide, con QA visiva per-slide (render, layout
  JSON, montaggi) e documentazione esplicita delle deviazioni dal template.

**Limiti osservati**

- **Tempi**: la produzione delle slide richiede spesso molto tempo (pianificazione, build,
  QA, iterazioni) rispetto ad alternative come unPaper.
- **Fedeltà al template**: anche fornendo un template PPTX di riferimento, il risultato non è
  sempre fedele al 100%: l'agente decide deviazioni strutturali/narrative (documentate nei
  `deviation-log.txt`), in genere motivate da leggibilità, ma che comunque allontanano dal
  layout originale.
- Il processo è meno **deterministico** dei flussi a spec (unPaper) e consuma più token AI
  per arrivare al risultato finale.

Per un confronto complessivo e le raccomandazioni: [`../README.md`](../README.md).
