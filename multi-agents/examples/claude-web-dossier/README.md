# TaskBoard Mini — Piano a dossier leggero (Claude Code)

Versione di **TaskBoard Mini** progettata **senza Graph Engineering codificato** (nessun `PLAN.json`, nessuno script orchestratore esterno): il piano vive in un **dossier Markdown strutturato** affiancato da `CLAUDE.md` per Claude Code.

## Perché scegliere questo approccio

- **Setup immediato**: niente script Bash o file JSON di orchestrazione da mantenere.
- **Massima flessibilità in corsa**: se cambi idea su un requisito, aggiorni due righe in `01-SPEC.md` o `02-TICKET.md`.
- **Contesto pulito**: i subagenti nativi restituiscono solo un riepilogo alla sessione principale, proteggendo la *context window* e contenendo la spesa.
- **Stato leggibile da umani e agenti**: `AVANZAMENTO.md` funge da registro unico cross-session.

Per un confronto completo con la versione strutturata ([`../claude-web-graph/`](../claude-web-graph/TUTORIAL.md)) leggi [`../../06-confronto-graph-engineering-vs-dossier.md`](../../06-confronto-graph-engineering-vs-dossier.md) e la guida dedicata [`../../12-claude-code-comandi-subagenti-e-workflow.md`](../../12-claude-code-comandi-subagenti-e-workflow.md).

## Ordine di lettura del dossier

| Documento | Ruolo |
| --- | --- |
| [`CLAUDE.md`](./CLAUDE.md) | Istruzioni persistenti di progetto caricate automaticamente da Claude Code |
| [`PROMPT-AVVIO.md`](./PROMPT-AVVIO.md) | Mandato operativo pronto da incollare in `claude` |
| [`01-SPEC.md`](./01-SPEC.md) | Specifica funzionale, API REST, UI e criteri `AC-01..AC-06` |
| [`02-TICKET.md`](./02-TICKET.md) | Piano esecutivo in 4 fasi e 5 ticket (`T-01..T-05`) con file ownership |
| [`03-COLLAUDO.md`](./03-COLLAUDO.md) | Matrice di accettazione e criteri della review indipendente |
| [`AVANZAMENTO.md`](./AVANZAMENTO.md) | Registro operativo aggiornato solo dalla sessione principale |

## Avvio rapido

```sh
cp -r claude-web-dossier ../taskboard-claude-dossier-demo
cd ../taskboard-claude-dossier-demo
git init
git add .
git commit -m "chore: dossier taskboard mini (claude code)"
claude
```

Incolla poi il prompt presente in [`PROMPT-AVVIO.md`](./PROMPT-AVVIO.md). A fine sessione puoi controllare il consumo con **`/cost`**.
