# Template Marp aggiuntivi

Questa cartella contiene **template e riferimenti aggiuntivi** per la skill
`marp-slides`, oltre ai 22 deck di esempio in `examples/`.

## `templates/softaworks/` — 7 temi (da softaworks/agent-toolkit, MIT)

Temi completi con CSS embedded (nessun file esterno necessario), pronti da
usare con la CLI Marp o l'estensione VS Code:

| Template | Stile | Uso consigliato |
|---|---|---|
| `template-basic.md` | Beige, testo navy, titoli blu, linee decorative | Seminari, lezioni, presentazioni generiche |
| `template-minimal.md` | Bianco, margini ampi, font leggeri | Contenuti densi, talk accademici |
| `template-colorful.md` | Gradienti rosa, accenti arcobaleno | Eventi per giovani, progetti creativi |
| `template-dark.md` | Nero, accenti ciano/viola con glow | Tech, serali, look moderno |
| `template-gradient.md` | Gradiente diverso per slide, testo bianco | Presentazioni visual, creative |
| `template-tech.md` | Stile GitHub (sfondo scuro, header `#`), Fira Code | Tutorial di programmazione, meetup tech |
| `template-business.md` | Bianco, titoli navy, bordo superiore, tabelle | Proposte business, report |

### Attenzione

- I template sono scritti con **testo placeholder in giapponese** e font
  ottimizzati per quella lingua (Noto Sans JP/Meiryo): per l'italiano
  sostituire sia i contenuti sia, se serve, i font nel CSS.
- Usano il blocco `<style>` (sintassi Marpit nativa) e **non richiedono**
  `html: true`.
- Per l'export da CLI ricordare comunque la regola d'oro: il flag `--html`
  (vedi `guida-marp.md` nella cartella principale del progetto).

## `templates/softaworks/references/` — riferimenti didattici

Documentazione di supporto originale della skill softaworks:

- `marp-syntax.md` — sintassi Marp/Marpit (direttive, frontmatter, paginazione)
- `image-patterns.md` — sintassi immagini (`![bg]`, filtri, split)
- `theme-css-guide.md` — creare temi CSS Marpit personalizzati
- `best-practices.md` — linee guida di qualità per slide "belle"
- `theme-selection.md` — come scegliere il tema giusto per il contenuto
- `advanced-features.md` — math, emoji, liste frammentate, CLI, VS Code
- `official-themes.md` — temi ufficiali (default, gaia, uncover)

## Altre raccolte di temi (non installate, per riferimento)

- [MARP Template Library](https://yoanbernabeu.github.io/MARP-Template-Library/) — libreria di temi CSS navigabile (yoanbernabeu)
- [marp-community-themes](https://rnd195.github.io/marp-community-themes/) — galleria di temi community (rnd195)
- [GitHub topics: marp-themes](https://github.com/topics/marp-themes) — elenco aggiornato di repo tematiche
