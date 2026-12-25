# TaskBoard Mini — Piano a dossier leggero (Google Antigravity / `agy`)

Versione di **TaskBoard Mini** progettata **senza Graph Engineering codificato** (nessun `workflow.py`, nessuno schema JSON obbligatorio): il piano vive in un **dossier Markdown strutturato** da consegnare a Gemini in Antigravity.

## Perché scegliere questo approccio

- **Setup immediato**: non devi scrivere né mantenere codice Python di orchestrazione.
- **Massima flessibilità in corsa**: se cambi idea su un requisito, aggiorni due righe in `01-SPEC.md` o `02-TICKET.md`.
- **Stato leggibile da umani e agenti**: `AVANZAMENTO.md` funge da registro unico cross-session.

Per un confronto completo con la versione `run_workflow` ([`../agy-web-graph/`](../agy-web-graph/TUTORIAL.md)) leggi [`../../06-confronto-graph-engineering-vs-dossier.md`](../../06-confronto-graph-engineering-vs-dossier.md).

## Ordine di lettura del dossier

| Documento | Ruolo |
| --- | --- |
| [`PROMPT-AVVIO.md`](./PROMPT-AVVIO.md) | Mandato operativo pronto da incollare in Antigravity |
| [`01-SPEC.md`](./01-SPEC.md) | Specifica funzionale, API REST, UI e criteri `AC-01..AC-06` |
| [`02-TICKET.md`](./02-TICKET.md) | Piano esecutivo in 4 fasi e 5 ticket (`T-01..T-05`) con file ownership |
| [`03-COLLAUDO.md`](./03-COLLAUDO.md) | Matrice di accettazione e criteri della review indipendente |
| [`AVANZAMENTO.md`](./AVANZAMENTO.md) | Registro operativo aggiornato solo dal coordinatore Root |

## Avvio rapido

```sh
cp -r agy-web-dossier ../taskboard-agy-dossier-demo
cd ../taskboard-agy-dossier-demo
git init
git add .
git commit -m "chore: dossier taskboard mini (agy)"
```

Apri la cartella in **Antigravity** e incolla il prompt presente in [`PROMPT-AVVIO.md`](./PROMPT-AVVIO.md).
