# codex-slides — Presentazioni generate con Codex

> Documentazione degli esperimenti di questo laboratorio sulla generazione di presentazioni
> `.pptx` con **Codex** (la variante a riga di comando dell'agente OpenAI). Insieme alla
> cartella `chatgpt-work/`, rappresenta la stessa famiglia di strumenti: chatGPT nella variante
> gpt-work oppure nella variante Codex.
> Visione d'insieme: [`../README.md`](../README.md).

## Contesto dell'esperimento

Stessa impostazione del corrispondente esperimento in `chatgpt-work/`: verificare quanto Codex
sia in grado di produrre un deck di slide `.pptx` nativo e modificabile partendo da:

1. un **documento sorgente in Markdown** (il contenuto narrativo,
   `ai-io/come-leggono-i-documenti-gli-agenti.md`);
2. un **deck di riferimento in `.pptx`** (il template visivo da rispettare, prodotto da unPaper
   in questo laboratorio: "Come leggono i documenti gli agenti AI — ripasso", 17 slide 16:9,
   palette avorio/carbone/mattoni/oro, Palatino Linotype per i display, Arial per il corpo,
   griglia editoriale con footer AI-IO).

L'obiettivo era ottenere un deck di **15 slide** che riusasse il sistema visivo del template
senza riprodurre i suoi contenuti: ogni titolo, testo, valore, etichetta e nota relatore è
stato riscritto a partire dal solo Markdown.

## Cosa è stato prodotto

| File | Descrizione |
|---|---|
| `output/come-leggono-i-documenti-gli-agenti-ai-15-slide.pptx` | Il deck finale di 15 slide generato da Codex |
| `output/come-leggono-i-documenti-gli-agenti-ai-15-slide.pptx.inspect.ndjson` | Ispezione strutturale del deck finale (master, layout, forme, testo) |

## Il flusso di lavoro seguito

Codex ha lavorato in cartelle di lavoro temporanee, in due passate. Le cartelle `.tmp-*`
contengono artefatti di lavoro (render, layout, audit) e **non sono versionate** nel repo:
la descrizione che segue documenta il processo che le ha prodotte.

### Passata 1 — `.tmp-outline-inspection/` (ispezione e prima build)

1. **Audit del template** (`inspect_reference.mjs`, `template-audit.txt`,
   `template-starter.pptx.inspect.ndjson`): lettura del deck di riferimento — 17 slide sorgente,
   master e layout preservati, pattern riusabili (cover, tesi, confronto metriche, tabella, card
   a tre colonne, matrice, processo, albero di decisione, chiusura), tipografia e palette,
   "insertion contract" (duplicare le slide 1–10, 12–15 e 17; riscrivere in place; nessun nuovo
   primitivo narrativo; le slide 11 e 16 assorbite nelle sezioni OCR e di chiusura).
2. **Piano di costruzione** (`template-frame-map.json`, `template-starter.manifest.json`):
   mappa slide per slide con ruoli narrativi e contenuti riscritti.
3. **Build** (`build_final_deck.mjs`): costruzione del `.pptx` con `pptxgenjs`, duplicando le
   slide del template e riscrivendo il testo.
4. **QA** (`qa/`): `template-plan-check` e `template-fidelity-check` (entrambi passati) per
   verificare conformità al piano e fedeltà al template.
5. **Verifica visiva**: `reference-montage.png` (montaggio del template), `final-montage.webp`
   e `final-contact-sheet.png` (montaggi del risultato), `final-renders/` (slide-01…15),
   `final-layout/` (slide-01…15 layout JSON) e `final-inspect.ndjson` per il confronto
   slide-per-slide.
6. **Log delle deviazioni** (`deviation-log.txt`): scostamenti documentati (es. slide 9
   accorciata e allargata la nota sotto la tabella; slide 10 assorbe il caveat di verifica;
   slide 15 usa il layout scuro di chiusura incorporando le 5 regole pratiche della sorgente).
   Master, layout, font, palette e footer **non vengono ristilizzati**.

### Passata 2 — `.tmp-rebuild/` (riscrittura completa del deck)

Seconda esecuzione con un approccio di riscrittura più radicale:

1. **Audit del template** (`template-audit.txt`): elementi intenzionalmente mantenuti (palette,
   font, griglia editoriale, composizioni) e intenzionalmente sostituiti (ogni titolo, valore,
   corpo, etichetta, nota relatore).
2. **Probe tecnico** (`probe_table_api.mjs`): verifica dell'API tabelle di `pptxgenjs` prima
   della build (per evitare sorprese con la tabella della slide dedicata).
3. **Build** (`build_rewritten_deck.mjs`): riscrittura di tutte le 15 slide duplicando e
   modificando quelle selezionate del riferimento; nessun nuovo primitivo visivo.
4. **Render** (`render_final.mjs`), `final-renders/` (slide-01…15), `final-layout/`,
   `final-inspect.ndjson`, `deviation-log.txt` ("No new visual primitives are planned. All 15
   output slides duplicate and edit selected slides from the reference deck.").
5. **QA** (`qa/`): `template-fidelity-check` e `template-plan-check` (passati).

## Valutazione dell'esperienza

**Punti di forza verificati**

- Output `.pptx` **nativo e modificabile**, costruito da script deterministici (`pptxgenjs`).
- Rispetto rigoroso del sistema visivo del template (palette, font, griglia, composizioni),
  con controlli automatici di fedeltà passati e documentazione esplicita di ogni deviazione.
- Il contenuto del deck deriva **solo** dal Markdown fornito: nessun testo del template
  originale viene riutilizzato nei contenuti visibili.

**Limiti osservati**

- **Tempi**: come per la variante gpt-work, la produzione è lenta — ogni passata richiede
  audit, piano, build, render e QA, con diverse iterazioni prima del risultato finale.
- **Fedeltà al template non garantita al 100%**: anche se i check automatici passano, il
  modello decide scostamenti strutturali (documentati nei `deviation-log.txt`); la
  corrispondenza visiva esatta con il template fornito non è mai un vincolo assoluto.
- Il flusso richiede **token AI e tempo di macchina** per iterare, molto più di un flusso a
  spec come unPaper.

Per un confronto complessivo e le raccomandazioni: [`../README.md`](../README.md).
