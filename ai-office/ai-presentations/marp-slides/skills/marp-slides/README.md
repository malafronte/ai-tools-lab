# MARP Slides — skill modificata (lab ai-tools)

Skill per creare presentazioni con [MARP](https://marp.app) — SVG charts,
dashboard components, temi scuri/chiari, 22 deck di esempio e **7 template
aggiuntivi** con riferimenti didattici.

Questa è una **versione modificata** della skill originale
[`robonuggets/marp-slides`](https://github.com/robonuggets/marp-slides) (MIT),
rielaborata nel laboratorio ai-tools-lab (agosto 2026) dopo l'uso reale con la
CLI Marp e l'estensione VS Code. Le modifiche sono documentate sotto.

## Contenuto

```text
marp-slides/
├── SKILL.md              # La skill modificata — regole, componenti, design system
├── examples/             # 22 deck di riferimento originali (quality bar)
└── templates/            # NOVITÀ: template e riferimenti aggiuntivi
    ├── README.md         # Indice dei template e link alle raccolte community
    └── softaworks/
        ├── template-basic.md      # Tema beige, seminari/lezioni
        ├── template-minimal.md    # Tema bianco, talk accademici
        ├── template-colorful.md   # Tema pop, eventi creativi
        ├── template-dark.md       # Tema scuro con glow, tech
        ├── template-gradient.md   # Gradienti per slide, visual
        ├── template-tech.md       # Stile GitHub, tutorial codice
        ├── template-business.md   # Tema business, proposte/report
        └── references/            # 7 doc didattici (sintassi, immagini, temi CSS, best practices…)
```

## Differenze rispetto all'originale

1. **Regola d'oro `--html`**: il prerequisito di export in `SKILL.md` ora usa
   `npx @marp-team/marp-cli slides.md --html --pdf --allow-local-files`.
   Senza `--html` la CLI Marp **non** rispetta `html: true` del frontmatter e
   gli SVG/HTML escono come testo letterale (bug riscontrato e documentato).
2. **Sezione "Extra Templates & References"**: la skill ora istruisce l'agente
   sui 7 template aggiuntivi in `templates/softaworks/` e sui riferimenti
   didattici, oltre agli esempi originali.
3. **Regole di leggibilità per i temi scuri**: divieto di font-weight 100/200
   per il body (Raleway 100-200 del dark starter originale si legge male su
   nero); minimo `font-weight: 400` per `section`/`h2` e colori corpo `#bbb`
   o più chiari, mai `#999` o più scuri.
4. **Template softaworks**: 7 temi completi con CSS embedded
   (licenza MIT, da `softaworks/agent-toolkit`), con i riferimenti didattici
   originali. Attenzione: i placeholder nei template sono in giapponese e i
   font sono orientati al giapponese (Noto Sans JP/Meiryo): per l'italiano
   sostituire contenuti e, se serve, i font nel CSS.

## Installazione

### Claude Code

```powershell
# dal progetto: copia la cartella skill in .claude/skills/
Copy-Item -Recurse .\skills\marp-slides .claude\skills\marp-slides
```

### OpenCode

```powershell
Copy-Item -Recurse .\skills\marp-slides .opencode\skills\marp-slides
```

Dopo la copia **riavviare** l'agente (le skill vengono caricate all'avvio).
La skill si attiva sui trigger: `marp`, `slides`, `presentation`, `deck`.

### Prerequisiti (esterni alla skill)

- **Marp for VS Code** con impostazioni:
  ```json
  {
    "markdown.marp.enableHtml": true,
    "markdown.marp.allowLocalFiles": true
  }
  ```
- **CLI Marp** (per l'export): `npm install -g @marp-team/marp-cli`
  (o `npx @marp-team/marp-cli ...` senza installazione globale).
  Per PDF/PPTX serve un browser (Chrome/Edge, rilevato automaticamente).

## Export (regole d'oro)

```bash
# HTML — pulito
npx @marp-team/marp-cli slides.md --html --allow-local-files

# PDF — pulito
npx @marp-team/marp-cli slides.md --html --pdf --allow-local-files

# PowerPoint — pulito
npx @marp-team/marp-cli slides.md --html --pptx --allow-local-files
```

Il flag `--html` è **obbligatorio** per tutti gli export: senza, i tag
HTML/SVG compaiono come testo letterale nelle slide.

## Licenza

MIT (originale robonuggets + template softaworks). I riferimenti didattici e
le modifiche di SKILL.md sono documentati in questo README.
