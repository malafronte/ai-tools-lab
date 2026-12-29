# TaskBoard Mini — Piano a dossier leggero (Codex + `cxo`)

Versione di **TaskBoard Mini** che combina la semplicità di un **dossier Markdown leggero** (nessun `.orchestrator/plans/*.json` precompilato né ciclo manuale `cxo plan-run`) con le garanzie operative di **`codex-orchestrator` (`cxo` 4.0.0)**: routing a preset (`openai`, `hybrid`, `external`) tramite `cxo route` in sola lettura, `cxo worktree` con lock dell'integratore, anti-polling `--compact`, review indipendente (`fork_turns="none"`) e dashboard costi/risparmio.

## Cosa cambia rispetto a `codex-web-graph`

- **Qui (`codex-cxo-web-dossier`)**: il piano vive in file Markdown leggibili (`01-SPEC.md`, `02-TICKET.md`, `03-COLLAUDO.md`, `AVANZAMENTO.md`); ideale per progetti *one-shot* veloci da preparare e facili da modificare in corsa.
- **Là ([`../codex-web-graph/`](../codex-web-graph/TUTORIAL.md))**: il piano è un DAG JSON validato deterministicamente da `cxo plan-run` con stato cross-session separato.

Per l'analisi di effort umano e consumo di token leggi [`../../06-confronto-graph-engineering-vs-dossier.md`](../../06-confronto-graph-engineering-vs-dossier.md).

## Ordine di lettura

| Documento | Ruolo |
| --- | --- |
| [`PROMPT-AVVIO.md`](./PROMPT-AVVIO.md) | Mandato operativo pronto per Codex + `cxo` v4 |
| [`01-SPEC.md`](./01-SPEC.md) | Specifica funzionale, API REST, UI e criteri `AC-01..AC-06` |
| [`02-TICKET.md`](./02-TICKET.md) | Piano esecutivo in 4 fasi e 5 ticket (`T-01..T-05`) |
| [`03-COLLAUDO.md`](./03-COLLAUDO.md) | Matrice di accettazione e verifiche `cxo analytics` |
| [`AVANZAMENTO.md`](./AVANZAMENTO.md) | Registro operativo con worktree e contatori di efficienza |

## Avvio rapido

```sh
cp -r codex-cxo-web-dossier ../taskboard-codex-dossier-demo
cd ../taskboard-codex-dossier-demo
git init
git add .
git commit -m "chore: dossier taskboard mini (codex + cxo)"

cxo status
cxo preset use hybrid --project
```

*(Gli alias 3.x `cxo setup verify` e `cxo setup apply project daily` restano compatibili.)*

Poi apri la cartella in Codex e incolla [`PROMPT-AVVIO.md`](./PROMPT-AVVIO.md).
