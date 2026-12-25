# TaskBoard Mini — Piano a dossier leggero (Codex nativo, senza `cxo`)

Versione **minimale** di **TaskBoard Mini** per **OpenAI Codex CLI senza `cxo`**: non usa `plan-run`, non richiede `.orchestrator/plans/*.json` e non definisce neppure agenti TOML dedicati. Tutto l'indirizzo operativo sta nel **dossier Markdown** (`PROMPT-AVVIO.md` + `01-SPEC.md` + `02-TICKET.md` + `03-COLLAUDO.md` + `AVANZAMENTO.md`).

## Ordine di lettura

| Documento | Ruolo |
| --- | --- |
| [`PROMPT-AVVIO.md`](./PROMPT-AVVIO.md) | Mandato operativo pronto da incollare in chat Codex |
| [`01-SPEC.md`](./01-SPEC.md) | Specifica funzionale, API REST, UI e criteri `AC-01..AC-06` |
| [`02-TICKET.md`](./02-TICKET.md) | Piano esecutivo in 4 fasi e 5 ticket (`T-01..T-05`) |
| [`03-COLLAUDO.md`](./03-COLLAUDO.md) | Matrice di accettazione e criteri della review finale |
| [`AVANZAMENTO.md`](./AVANZAMENTO.md) | Registro operativo aggiornato solo dal Root |
| [`.codex/config.example.toml`](./.codex/config.example.toml) | Timeout lunghi consigliati per evitare il polling di `wait_agent` |

## Avvio rapido

```sh
cp -r codex-native-web-dossier ../taskboard-codex-native-dossier-demo
cd ../taskboard-codex-native-dossier-demo
git init
git add .
git commit -m "chore: dossier taskboard mini (codex nativo)"
```

Per evitare risvegli prematuri su `wait_agent`, copia i parametri di [`.codex/config.example.toml`](./.codex/config.example.toml) in `.codex/config.toml` (o `~/.codex/config.toml`). Poi apri la cartella in Codex e incolla [`PROMPT-AVVIO.md`](./PROMPT-AVVIO.md).

Per il confronto con la versione Graph Engineering e con `cxo` leggi [`../../06-confronto-graph-engineering-vs-dossier.md`](../../06-confronto-graph-engineering-vs-dossier.md).
