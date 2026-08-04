# Esempio: animazione di `skill_overview_catppuccin.excalidraw`

Animazione del diagramma di panoramica della skill Excalidraw (tema Catppuccin Mocha), creata con i **35 tool MCP nativi** di Excalimate (`@excalimate/mcp-server` v0.5.0) integrati in OpenCode.

---

## File in questa cartella

| File | Descrizione |
|------|-------------|
| `skill_overview_catppuccin.excalidraw` | Diagramma statico originale |
| `skill_overview_catppuccin_animated.excalimate.json` | **Progetto V2 animato** — importabile in [app.excalimate.com](https://app.excalimate.com) |

---

## Come è stata creata l'animazione

Tutto tramite chiamate dirette ai tool MCP (nessuno script intermedio):

```
clear_scene → create_scene (sfondo+titolo) → add_elements ×4 (sezioni 1-5)
→ upsert_action_sequence (21 azioni fade) → set_clip_range → validate_project
→ save_checkpoint → get_scene + get_timeline → export V2
```

### L'approccio V2: `upsert_action_sequence` con `afterPrevious`

Invece di keyframe grezzi, ho usato il modello di **azioni gestite** raccomandato da Excalimate. Una sola chiamata `upsert_action_sequence` definisce **21 azioni `fade`** incatenate con `startMode: "afterPrevious"` — ogni azione inizia quando finisce la precedente, creando un flusso da presentazione:

```
Titolo → [Filosofia ×4] → [Multi-Zoom ×3] → [Workflow ×5] → [Visual Patterns ×5] → [Evidence ×3]
```

Il server calcola automaticamente i tempi assoluti e genera i keyframe. Risultato: **75 tracce gestite**, **21 azioni**, **0 keyframe scritti a mano**.

### Timeline della presentazione (14 secondi)

| Tempo | Azione | Elementi rivelati |
|-------|--------|-------------------|
| 200ms | `reveal-title` | title1, title2 |
| 850ms | `s1-header` | "1 · Filosofia" |
| 1250ms | `s1-argue` | argue_box, "ARGUE,", "not DISPLAY" |
| 1890ms | `s1-detail` | subtext + Isomorphism/Education Test |
| 2440ms | `s1-compare` | DISPLAY vs ARGUE |
| 3140ms | `s2-header-l1` | "2 · Multi-Zoom" + L1 |
| 3780ms | `s2-l2` | L2 + freccia |
| 4330ms | `s2-l3` | L3 + freccia |
| 4880ms | `s3-header-s1` | "3 · Workflow" + Step 1 |
| 5520ms | `s3-step2` | Step 2 + freccia |
| 6070ms | `s3-step3` | Step 3 + freccia |
| 6620ms | `s3-step4-loop` | Step 4 + freccia + loop |
| 7520ms | `s3-final` | "✓ consegnato" + freccia |
| 8120ms | `s4-header` | "4 · Visual Patterns" |
| 8420ms | `s4-fan` | Fan-Out (8 elementi, stagger 70ms) |
| 9510ms | `s4-conv` | Convergence (8 elementi) |
| 10600ms | `s4-tree` | Tree (7 elementi) |
| 11520ms | `s4-time` | Timeline (8 elementi) |
| 12610ms | `s5-header` | "5 · Evidence artifact" |
| 12910ms | `s5-panel` | pannello codice |
| 13310ms | `s5-code` | snippet + nota |

### Numeri

- **76 elementi** nella scena (75 dal file + 1 sfondo Catppuccin `#1e1e2e`)
- **75 tracce** di animazione (un elemento — il sfondo — non è animato)
- **21 azioni gestite** (tutte `fade` con `afterPrevious` chaining)
- **Durata**: 14 secondi (0–14000ms)
- Validazione: `Project is valid V2`

---

## Come vedere l'animazione

1. Vai su [app.excalimate.com](https://app.excalimate.com)
2. **File → Import** → seleziona `skill_overview_catppuccin_animated.excalimate.json`
3. Premi **Play** nella timeline

Per export video/GIF/SVG: usa il pulsante Export nell'app (richiede browser per il rendering via WebCodecs/gif.js).

> ⚠️ L'export video **non è possibile da CLI MCP** — il rendering avviene nel browser.

---

## Limitazioni

1. **Sfondo**: l'`appState.viewBackgroundColor` di Excalidraw non è supportato da Excalimate — aggiunto un rettangolo sfondo manuale `#1e1e2e`. Dimensione: 1340×754 per la versione standard (camera statica), **2200×1400** per la versione cinematica (copre l'unione di tutte le aree visibili durante i pan/zoom)
2. **Export richiede browser**: il server MCP produce solo il progetto V2 JSON, non video/GIF
3. **Live preview non testata**: richiede server in modalità HTTP + browser pairing
4. **Validazione visuale non possibile**: il modello glm-5.2 non è multimodale — la validazione è solo strutturale (`validate_project` → V2 OK)
