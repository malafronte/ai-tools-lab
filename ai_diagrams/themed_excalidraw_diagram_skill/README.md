# Excalidraw Diagram Skill — guida, modifiche e pacchetto modificato

Questa cartella documenta la skill **[excalidraw-diagram-skill](https://github.com/coleam00/excalidraw-diagram-skill)** di `coleam00`, ne descrive l'uso nella versione originale, elenca **tutte le modifiche** applicate localmente e fornisce una **sottocartella con la versione già modificata** pronta da installare.

I diagrammi generati dalla skill sono file `.excalidraw` (JSON standard) che si possono renderizzare e modificare in **Obsidian** (plugin Excalidraw), in **VS Code** (estensione Excalidraw) o sulla piattaforma web **excalidraw.com**.

---

## Indice

1. [Cos'è la skill](#cosè-la-skill)
2. [Come si usa — versione originale](#come-si-usa--versione-originale)
3. [Dove si renderizzano i grafici](#dove-si-renderizzano-i-grafici)
4. [Installazione della versione originale](#installazione-della-versione-originale)
5. [Modifiche applicate localmente](#modifiche-applicate-localmente)
6. [Temi e palette colori (dettaglio)](#temi-e-palette-colori-dettaglio)
7. [Installazione della versione modificata](#installazione-della-versione-modificata)
8. [Struttura di questa cartella](#struttura-di-questa-cartella)

---

## Cos'è la skill

[coleam00/excalidraw-diagram-skill](https://github.com/coleam00/excalidraw-diagram-skill) (≈4.3k★, commit upstream di riferimento `8646fcc` "Better setup") è una **skill per coding agent** (Claude Code, OpenCode e qualunque agente che legga `.claude/skills/` o equivalente) che genera diagrammi Excalidraw a partire da una descrizione in linguaggio naturale.

Il punto distintivo, dichiarato dall'autore: i diagrammi devono **argomentare visivamente**, non solo mostrare informazioni. Ogni forma rispecchia il concetto che rappresenta (fan-out per uno-a-molti, timeline per sequenze, convergence per aggregazione, ecc.) invece di essere una griglia uniforme di card.

Caratteristiche originali:

- **Evidence artifacts**: nei diagrammi tecnici vengono inseriti snippet di codice reali e payload JSON concreti.
- **Validazione visiva integrata**: una pipeline basata su Playwright renderizza il diagramma a PNG, lascia che l'agente *veda* il proprio output e corregga in loop problemi di layout (testi sovrapposti, frecce male allineate, spaziature sbilanciate) prima di consegnarlo.
- **Personalizzabile**: tutti i colori vivono in un unico file (`references/color-palette.md`).

---

## Come si usa — versione originale

1. **Si installa** la skill nella directory delle skill del proprio agente (`.claude/skills/excalidraw-diagram` per Claude Code / OpenCode).
2. **Si configura il renderer** (una tantum):
   ```bash
   cd .claude/skills/excalidraw-diagram/references
   uv sync
   uv run playwright install chromium
   ```
3. **Si chiede al coding agent** di creare un diagramma, in linguaggio naturale:
   > *"Crea un diagramma Excalidraw che mostri come il protocollo AG-UI streamma eventi da un agente AI a una UI frontend"*

La skill gestisce tutto il resto: mappatura dei concetti in pattern visivi, generazione del JSON Excalidraw, rendering a PNG e loop di validazione visiva. Il risultato è un file `.excalidraw` (più l'eventuale PNG di anteprima).

Per personalizzare i colori nella versione originale si edita `references/color-palette.md`: un solo file, tutto il resto della skill è metodologia di design universale.

---

## Dove si renderizzano i grafici

Il file `.excalidraw` prodotto dalla skill è in formato JSON standard e quindi **portabile**. Si può aprire, visualizzare e modificare in tre ambienti:

| Ambiente | Come | Note |
|---|---|---|
| **Obsidian** | Plugin community **Excalidraw** (di Zsolt Viczián, repo `zsviczian/obsidian-excalidraw`) | I file `.excalidraw` si aprono nativamente nel vault, si possono embeddare nelle note Markdown, e il plugin ha l'opzione *«Match Excalidraw theme to Obsidian theme»* che fa seguire lo sfondo al tema del vault. |
| **VS Code** | Estensione **Excalidraw** (cerca «Excalidraw» nel Marketplace) | Editor visuale con preview integrata; utile per modifiche rapide senza lasciare l'editor. |
| **excalidraw.com** | Web app ufficiale su **excalidraw.com** | Si importa/carica il file `.excalidraw` nel browser, si modifica con l'editor completo e si riesporta in PNG/SVG/PDF. Nessuna installazione. |

> La pipeline di **validazione visiva interna della skill** (Playwright → PNG) è invece separata e serve solo all'agente per *auto-correggersi* durante la generazione; non coincide con la visualizzazione finale dell'utente, che avviene in uno dei tre ambienti sopra.

---

## Installazione della versione originale

Dalla repository di coleam00:

```bash
git clone https://github.com/coleam00/excalidraw-diagram-skill.git
cp -r excalidraw-diagram-skill .claude/skills/excalidraw-diagram
```

Poi il setup del renderer (vedi [Come si usa](#come-si-usa--versione-originale)).

---

## Modifiche applicate localmente

La skill installata localmente diverge dall'upstream per **due gruppi di modifiche**, documentate nel file `PATCHES-LOCAL.md` interno al pacchetto. Riassunto:

### A. Patch ambientali (2026-07-26) — pre-esistenti

Per far funzionare il renderer PNG su ambiente Windows + rete specifica:

| File | Modifica | Motivo |
|---|---|---|
| `references/render_template.html` | CDN `esm.sh` → `cdn.jsdelivr.net/npm/@excalidraw/excalidraw@0.18.1/+esm` | `esm.sh` restituiva 404 su `@braintree/sanitize-url` bloccando l'import; jsdelivr serve un bundle reale senza 404 |
| `references/render_excalidraw.py` | timeout caricamento modulo 30s → 120s + listener errori console/pageerror | il caricamento dei ~20 sottomoduli superava i 30s; gli errori non erano visibili |

### B. Supporto multi-tema + accessibilità (2026-07-30)

Aggiunta la gestione di **temi** (light/dark e oltre) con contrasti **verificati WCAG**, e fix del renderer perché non forzzi lo sfondo bianco.

| File | Modifica | Dettaglio |
|---|---|---|
| `references/render_template.html` | Rimosso `appState.exportWithDarkMode = false` e il `background:#ffffff` hardcodato del body | Il renderer ora **rispetta** `appState.viewBackgroundColor` del file (fallback bianco solo se assente). Prima forzava sempre bianco → i diagrammi dark si vedevano rovinati in validazione. |
| `references/color-palette.md` | Riscritto con **4 temi selezionabili** + algoritmo di risoluzione + regola universale del bordo evidence | Temi: `light` (default, invariato nel comportamento), `dark`, `catppuccin-mocha`, `nord`. Risoluzione: keyword nella richiesta → `EXCALIDRAW_THEME` env var → file `~/.config/excalidraw-diagram/theme` → default `light`. |
| `SKILL.md` | Aggiunta sezione **"Theme"** | Istruisce l'agente a risolvere il tema prima di disegnare e a impostare `viewBackgroundColor`. |

**Verifica accessibilità (WCAG 2.1):** ogni palette è stata verificata con uno script Python che calcola il contrast ratio con la formula del W3C. Risultato: **0 fallimenti** sui 4 temi consegnati (stroke ≥ 3:1, testo ≥ 4.5:1). **Catppuccin Latte è stato escluso** perché i suoi colori aurora falliscono 7 volte sul Base `#eff1f5` senza snaturarli. Fix specifici applicati: bordo evidence panel universale (nei temi dark il solo fill è invisibile contro il canvas), subtitle/body del tema light portati da AA-large a AA/AAA pieno, colori Inactive gestiti via strokeStyle dashed.

### Come si cambia tema (versione modificata)

- **Nel prompt** (consigliato, per-diagramma): basta dire *"fammi un diagramma catppuccin"* / *"in tema nord"* / *"scuro"*. La skill rileva la keyword.
- **Per sessione**: `export EXCALIDRAW_THEME=nord` (Bash) · `$env:EXCALIDRAW_THEME = "nord"` (PowerShell).
- **Persistente**: prima riga del file `~/.config/excalidraw-diagram/theme`.
- **Default**: `light` (comportamento invariato se non si chiede altro).

---

## Temi e palette colori (dettaglio)

La versione modificata supporta **quattro temi**, tutti verificati per l'accessibilità (contrast ratio WCAG 2.1: stroke ≥ 3:1, testo ≥ 4.5:1). La palette completa di ciascuno è in `excalidraw-diagram/references/color-palette.md`; qui sotto il dettaglio.

### Panoramica

| Tema | Canvas | Origine della palette | Caratteristica | Contrasto minimo |
|---|---|---|---|---|
| `light` | `#ffffff` | Tailwind CSS | fill chiari + stroke scuri (default, invariato) | stroke 4.83:1 · testo 5.17:1 (AA) |
| `dark` | `#1e1e1e` | Tailwind CSS (varianti 400/500) | fill trasparenti + stroke vivaci | stroke 6.03:1 · testo 6.50:1 (AA) |
| `catppuccin-mocha` | `#1e1e2e` | Catppuccin — flavor Mocha | dark soft, quasi tutto AAA | stroke 4.44:1 · testo 7.37:1 (AAA) |
| `nord` | `#2e3440` | Nord | dark freddo blu/grigio, nativo dark | stroke 3.05:1 · testo 9.25:1 (AAA) |

> **Catppuccin Latte escluso**: i suoi colori aurora falliscono 7 volte il contrasto WCAG sul Base `#eff1f5` senza snaturarli, quindi non è offerto. Per i temi scuri, **Temi Obsidian** omonimi (Catppuccin, Nord) esistono come CSS della community: installandoli, i diagrammi si integrano visivamente con l'app.

### Tema `light` (default — Tailwind)

Canvas `#ffffff`. Stroke scuro + fill chiaro (regola: darker stroke + lighter fill).

| Scopo semantico | Fill | Stroke |
|---|---|---|
| Primary / Neutral | `#3b82f6` | `#1e3a5f` |
| Secondary | `#60a5fa` | `#1e3a5f` |
| Tertiary | `#93c5fd` | `#1e3a5f` |
| Start / Trigger | `#fed7aa` | `#c2410c` |
| End / Success | `#a7f3d0` | `#047857` |
| Warning / Reset | `#fee2e2` | `#dc2626` |
| Decision | `#fef3c7` | `#b45309` |
| AI / LLM | `#ddd6fe` | `#6d28d9` |
| Inactive / Disabled | `#dbeafe` | `#1e40af` (tratteggiato) |
| Error | `#fecaca` | `#b91c1c` |

Testo: Title `#1e40af` · Subtitle `#2563eb` · Body `#475569` · su fill scuro `#ffffff`
Evidence: bg `#1e293b` · border `#1e293b` · text `#22c55e`

### Tema `dark` (Tailwind)

Canvas `#1e1e1e`. **Tutti i fill sono `transparent`** (look pulito), stroke vivaci, `strokeWidth: 2`.

| Scopo semantico | Stroke |
|---|---|
| Primary / Neutral | `#60a5fa` |
| Secondary | `#93c5fd` |
| Tertiary | `#bfdbfe` |
| Start / Trigger | `#fb923c` |
| End / Success | `#34d399` |
| Warning / Reset | `#f87171` |
| Decision | `#fbbf24` |
| AI / LLM | `#a78bfa` |
| Inactive / Disabled | `#94a3b8` (tratteggiato) |
| Error | `#f87171` |

Testo: Title `#ffffff` · Subtitle `#e2e8f0` · Body `#94a3b8`
Evidence: bg `#0f172a` · border `#64748b` · text `#4ade80`
*Per evidenziare una forma: fill con tinta near-black dello stroke (es. Primary → fill `#1e3a5f`).*

### Tema `catppuccin-mocha`

Canvas `#1e1e2e` (Base). Fill trasparenti, stroke Catppuccin Mocha.

| Scopo semantico | Stroke (nome Catppuccin) |
|---|---|
| Primary / Neutral | `#89b4fa` (Blue) |
| Secondary | `#74c7ec` (Sapphire) |
| Tertiary | `#89dceb` (Sky) |
| Start / Trigger | `#fab387` (Peach) |
| End / Success | `#a6e3a1` (Green) |
| Warning / Reset | `#f38ba8` (Red) |
| Decision | `#f9e2af` (Yellow) |
| AI / LLM | `#cba6f7` (Mauve) |
| Inactive / Disabled | `#7f849c` (Overlay1, tratteggiato) |
| Error | `#f38ba8` (Red) |

Testo: Title `#cdd6f4` (Text) · Subtitle `#bac2de` (Subtext1) · Body `#a6adc8` (Subtext0)
Evidence: bg `#11111b` (Crust) · border `#9399b2` (Overlay2) · text `#a6e3a1` (Green)

### Tema `nord`

Canvas `#2e3440` (Nord0). Fill trasparenti, stroke Nord.

| Scopo semantico | Stroke (nome Nord) |
|---|---|
| Primary / Neutral | `#81a1c1` (Nord9) |
| Secondary | `#88c0d0` (Nord8) |
| Tertiary | `#8fbcbb` (Nord7) |
| Start / Trigger | `#d08770` (Nord12) |
| End / Success | `#a3be8c` (Nord14) |
| Warning / Reset | `#bf616a` (Nord11) |
| Decision | `#ebcb8b` (Nord13) |
| AI / LLM | `#b48ead` (Nord15) |
| Inactive / Disabled | `#81a1c1` (Nord9, tratteggiato) |
| Error | `#bf616a` (Nord11) |

Testo: Title `#eceff4` (Nord6) · Subtitle `#e5e9f0` (Nord5) · Body `#d8dee9` (Nord4)
Evidence: bg `#3b4252` (Nord1) · border `#81a1c1` (Nord9) · text `#a3be8c` (Nord14)
*Nota: Warning/Error `#bf616a` è al limite minimo (3.05:1) — è il rosso ufficiale di Nord.*

---

## Installazione della versione modificata

La sottocartella [`excalidraw-diagram/`](./excalidraw-diagram) contiene la skill **già modificata e pronta**. Per installarla in futuro:

**Su Claude Code / OpenCode** (leggono `.claude/skills/`):
```bash
# dalla cartella themed_excalidraw_diagram_skill
cp -r excalidraw-diagram ~/.claude/skills/excalidraw-diagram
```

**PowerShell (Windows):**
```powershell
Copy-Item -Recurse "excalidraw-diagram" "$HOME\.claude\skills\excalidraw-diagram"
```

Poi il setup del renderer (una tantum):
```bash
cd ~/.claude/skills/excalidraw-diagram/references
uv sync
uv run playwright install chromium
```

> Nota su OpenCode: la skill risulta già condivisa via link simbolico `~/.config/opencode/skills/excalidraw-diagram` → `~/.claude/skills/excalidraw-diagram`, quindi una sola installazione vale per entrambi gli agenti.

Dopo l'installazione è **fondamentale conservare `PATCHES-LOCAL.md`**: un `git pull` upstream ripristinerebbe i file allo stato originale e il renderer smetterebbe di funzionare (timeout/404) e i temi verrebbero persi. Il file spiega come riapplicare tutto.

---

## Struttura di questa cartella

```
ai_diagrams/
└── themed_excalidraw_diagram_skill/           # questo progetto
    ├── README.md                              # questo documento
    └── excalidraw-diagram/                    # skill modificata, pronta da installare
        ├── SKILL.md                           # metodologia + sezione Theme (modificata)
        ├── README.md                          # readme originale della skill
        ├── PATCHES-LOCAL.md                   # elenco completo di tutte le patch (ambientali + multi-tema)
        ├── .gitignore
        └── references/
            ├── color-palette.md               # 4 temi verificati WCAG (riscritto)
            ├── element-templates.md           # template JSON elementi (originale)
            ├── json-schema.md                 # riferimento formato Excalidraw (originale)
            ├── render_excalidraw.py           # renderer PNG (timeout+logging, modificato)
            ├── render_template.html           # template browser (CDN + background, modificato)
            └── pyproject.toml                 # dipendenze Python (playwright, originale)
```

Non sono inclusi (si rigenerano o non servono al pacchetto): `.git/`, `.venv/`, `uv.lock`, `__pycache__/`, `*.png`.
