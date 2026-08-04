# Esportare e importare diagrammi Excalidraw — formati e conversioni

Guida pratica ai formati di **export** di Excalidraw e alle **conversioni** verso altre applicazioni (PowerPoint, Word, Obsidian, PDF), con focus sul caso d'uso più richiesto: ottenere in PowerPoint parti **modificabili** e non un'immagine flattenata.

> **TL;DR** — Excalidraw esporta nativamente in **PNG, SVG, PDF e `.excalidraw`** (JSON). Non esiste export PPTX diretto. Per avere parti modificabili in PowerPoint la via migliore è **SVG → Inserisci in PowerPoint → Converti in forma**. *Test pratico riuscito*: l'immagine viene rispettata fedelmente, con la sola accortezza del font (dimensione diversa, facilmente sistemabile).

---

## Indice

1. [Formati di export nativi](#formati-di-export-nativi)
2. [Esportare solo una selezione](#esportare-solo-una-selezione)
3. [Import in PowerPoint con parti modificabili](#import-in-powerpoint-con-parti-modificabili)
4. [Esito pratico: test reale in PowerPoint](#esito-pratico-test-reale-in-powerpoint)
5. [Altre destinazioni comuni](#altre-destinazioni-comuni)
6. [Limiti noti](#limiti-noti)
7. [Riferimenti](#riferimenti)

---

## Formati di export nativi

Dal dialog **Export** di Excalidraw (icona Save, o menu → Export):

| Formato | Estensione | Tipo | Uso tipico |
|---|---|---|---|
| **PNG** | `.png` | Raster | Documenti, slide, web (bitmap, non scalabile) |
| **SVG** | `.svg` | Vettoriale | Destinazioni che devono restare nitide o essere trasformate in forme (PowerPoint, Figma, web) |
| **PDF** | `.pdf` | Vettoriale + testo | Stampa, documentazione |
| **Excalidraw** | `.excalidraw` | Sorgente JSON | Round-trip completo in Excalidraw / Obsidian |

Opzioni comuni nel dialog:
- **Background**: trasparente o con sfondo
- **Embed scene**: codifica il sorgente nel PNG/SVG (permette di reimportare e modificare)
- **Scale** (PNG): fattore di scala per la risoluzione

> Non esiste **export diretto a PPTX, DOCX o VSDX**. Per destinazioni Office serve una conversione (vedi sotto).

---

## Esportare solo una selezione

Quando serve un'immagine di una **parte** del diagramma e non dell'intera scena:

### Metodo A — Copia in nuova scena (sempre affidabile, qualsiasi versione)

1. Seleziona gli elementi (trascinamento o `Ctrl+clic` per selezione multipla)
2. `Ctrl+C`
3. Nuova scena vuota: menu → **New scene** (oppure `Ctrl+Alt+N`)
4. `Ctrl+V`
5. Esporta la nuova scena: menu → **Export** → PNG o SVG

### Metodo B — Opzione nel dialog Export (versioni recenti)

Con elementi selezionati, apri il dialog Export (`Ctrl+Shift+E` o icona Save): in alcune build compare un'opzione per limitare l'export alla selezione attiva. Se non la vedi, usa il **Metodo A** che è garantito su ogni versione.

---

## Import in PowerPoint con parti modificabili

Questo è il caso d'uso critico: serve un diagramma in cui ogni forma, freccia e testo restino **modificabili singolarmente** in PowerPoint, e non un'unica immagine incollata.

Excalidraw non esporta in PPTX, quindi si passa per **SVG** e si sfrutta una feature di PowerPoint (Microsoft 365 / 2019+):

### Procedura

1. In Excalidraw: seleziona (o esporta tutta la scena) → **Export → SVG** (con *Embed scene* se vuoi poter reimportare)
2. In PowerPoint: scheda **Inserisci → Immagini → Questo dispositivo** → scegli il file `.svg`
3. Click destro sull'SVG inserito → **Converti in forma** (in inglese *Convert to Shape*); in alternativa **Group → Ungroup** e conferma quando PowerPoint chiede *«Vuoi convertirlo in forme di Microsoft Office?»*
4. Al termine ogni elemento diventa una **forma vettoriale nativa** (Freeform) selezionabile e modificabile singolarmente

### Cosa succede agli elementi

| Elemento Excalidraw | Risultato in PowerPoint |
|---|---|
| Rettangoli, ellissi, poligoni | Forme Freeform modificabili ✅ |
| Frecce e connettori | Spesso linea + punta separate (da riaggregare con Group se serve) ⚠️ |
| Testo | Di norma **mantenuto come testo editabile** (vedi [Esito pratico](#esito-pratico-test-reale-in-powerpoint)) — la dimensione può differire per sostituzione font |
| Gruppi / stili complessi | Si possono perdere in parte ⚠️ |
| Hand-drawn style (font "mano") | Mantenuto come forma/testo; la resa esatta dipende dai font disponibili in PowerPoint |

---

## Esito pratico: test reale in PowerPoint

Test effettuato con il **metodo della selezione** (selezione in Excalidraw → export SVG → import in PowerPoint → **Converti in forma**):

- ✅ **Funziona**. La conversione è andata a buon fine.
- ✅ **Immagine rispettata abbastanza fedelmente**: layout, forme e struttura del diagramma sono stati preservati.
- ⚠️ **Unico difetto**: il **font aveva dimensione diversa** (effetto della sostituzione del font "mano" di Excalidraw con un font disponibile in PowerPoint). **Sistemabile** selezionando le caselle di testo e ridimensionandole / reimpostando il font.

**Conclusione pratica**: il metodo SVG → *Converti in forma* è una via **valida e usabile** per portare diagrammi Excalidraw in PowerPoint come oggetti modificabili. Meglio del previsto per il testo (rimane editabile, non diventa contorno). L'unica sistemazione manuale necessaria nel test è stata la dimensione del font.

> **Quando invece serve un round-trip perfetto** (tutto nativo, zero sistemhe manuali): Excalidraw non è lo strumento ottimale. In quel caso conviene usare **draw.io** (export diretto a **VSDX**, oggetti nativi Office) oppure ridisegnare il diagramma con le forme native di PowerPoint.

---

## Altre destinazioni comuni

| Destinazione | Metodo consigliato | Note |
|---|---|---|
| **Obsidian** | Plugin [Excalidraw](https://github.com/zsviczian/obsidian-excalidraw-plugin) (file `.excalidraw`) | Round-trip completo, embed PNG/SVG nelle note |
| **Word** | SVG → *Converti in forma* (come PowerPoint) oppure PNG | Stessa dinamica di PowerPoint per le forme modificabili |
| **PDF** | Export diretto da Excalidraw (menu → Export → PDF) | Vettoriale, testo selezionabile |
| **Web / Markdown** | SVG inline o PNG | SVG resta nitido a qualsiasi zoom |
| **draw.io / Visio** | draw.io importa SVG; per VSDX meglio draw.io nativo | Non c'è export diretto da Excalidraw |

---

## Limiti noti

- **Nessun export PPTX/DOCX/VSDX nativo**: serve sempre la via SVG per destinazioni Office.
- **Sostituzione font**: il font "mano" di Excalidraw (Virgil) non è installato su tutti i sistemi; nelle conversioni PowerPoint/Word può essere sostituito, alterando le dimensioni del testo (sistemabile manualmente).
- **Frecce**: possono frammentarsi in linea + punta (da riaggruppare).
- **Round-trip modificabile al 100%**: non è il punto di forza di Excalidraw, pensato per output visivo (PNG/SVG). Per round-trip Office, draw.io è più adatto.

---

## Riferimenti

- **Excalidraw (editor)**: [excalidraw.com](https://excalidraw.com)
- **Repository Excalidraw**: [github.com/excalidraw/excalidraw](https://github.com/excalidraw/excalidraw)
- **Plugin Excalidraw per Obsidian** (Zsolt Viczián): [github.com/zsviczian/obsidian-excalidraw-plugin](https://github.com/zsviczian/obsidian-excalidraw-plugin)
- **Microsoft 365 — Convertire un'SVG in forme di Office**: funzione *Converti in forma* / *Convert to Shape* (click destro sull'SVG inserito) disponibile in PowerPoint e Word Microsoft 365 / 2019+

---

### Documenti correlati in `ai_diagrams/`

- [`excalidraw_mcp/README.md`](excalidraw_mcp/README.md) — guida all'MCP server ufficiale (app interattiva embedded nella chat)
- [`themed_excalidraw_diagram_skill/README.md`](themed_excalidraw_diagram_skill/README.md) — skill con 4 temi WCAG e generazione di file `.excalidraw`
