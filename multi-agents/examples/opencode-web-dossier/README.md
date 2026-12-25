# TaskBoard Mini — Piano a dossier leggero (OpenCode)

Versione **minimale** di **TaskBoard Mini (ASP.NET Core Minimal API, `.NET 11` / `net11.0`)** per chi usa **solo OpenCode** senza agenti custom né `PLAN.json`: tutto l'indirizzo operativo sta nel **dossier Markdown** (`PROMPT-AVVIO.md`, `01-SPEC.md`, `02-TICKET.md`, `03-COLLAUDO.md`, `AVANZAMENTO.md`).

Per la versione con DAG e agenti custom in `.opencode/agents/` vedi [`../opencode-web-graph/TUTORIAL.md`](../opencode-web-graph/TUTORIAL.md). Per i plugin consigliati leggi [`../../../opencode/README.md`](../../../opencode/README.md).

## Ordine di lettura

| Documento | Ruolo |
| --- | --- |
| [`PROMPT-AVVIO.md`](./PROMPT-AVVIO.md) | Mandato operativo pronto da incollare in OpenCode |
| [`01-SPEC.md`](./01-SPEC.md) | Specifica funzionale, Minimal API, UI e criteri `AC-01..AC-06` |
| [`02-TICKET.md`](./02-TICKET.md) | Piano esecutivo in 4 fasi e 5 ticket (`T-01..T-05`) |
| [`03-COLLAUDO.md`](./03-COLLAUDO.md) | Matrice di accettazione con `dotnet test` |
| [`AVANZAMENTO.md`](./AVANZAMENTO.md) | Registro operativo aggiornato solo dall'agente primary |

## Avvio rapido

```sh
cp -r opencode-web-dossier ../taskboard-opencode-dossier-demo
cd ../taskboard-opencode-dossier-demo
git init
git add .
git commit -m "chore: dossier taskboard mini net11 (opencode)"
dotnet --version
```

Apri la cartella in OpenCode e incolla il prompt in [`PROMPT-AVVIO.md`](./PROMPT-AVVIO.md).
