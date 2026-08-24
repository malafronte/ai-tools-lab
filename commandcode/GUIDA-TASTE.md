# Taste — come Command Code apprende e condivide le preferenze di codifica

> Verificato il **18 agosto 2026** su Windows 11: CLI `cmdc` (npm) con piano GOAT,
> learnings reali e push eseguito dal vivo sul registry Command Code. Gli scenari
> della sezione «Due esempi» usano **repo e namespace interamente fittizi** per
> illustrare i pattern d'uso. Fonte primaria:
> [docs/taste](https://commandcode.ai/docs/taste).

## Cos'è taste e taste-1

**Taste** è il sistema di apprendimento delle preferenze di Command Code, basato sul
modello **`taste-1`** (dichiarato «meta neuro-simbolico» con reinforcement learning
continuo). Il principio: ogni interazione è un segnale —

- ogni **accettazione** di un suggerimento;
- ogni **rifiuto**;
- ogni **modifica manuale** successiva a un output dell'agente;

— che alimenta un profilo delle tue scelte di stile, pattern architetturali, convenzioni
di tooling e micro-decisioni che non documenteresti mai in un file di regole. Il profilo
viene riapplicato nelle sessioni successive: l'agente converge verso *il tuo* modo di
scrivere codice, non verso le best practice generiche.

Le affermazioni quantitative del venditore («10× faster, 2× review, 5× fewer bugs»)
sono claim di marketing, non misure indipendenti; l'effetto reale è cumulativo e
dipende da quanto usi l'agente sullo stesso progetto.

## I tre livelli di persistenza

| Livello | Percorso | Uso | Unità |
|---|---|---|---|
| **Progetto** | `<repo>/.commandcode/taste/` | Learnings specifici di quel codebase | Un pacchetto per categoria |
| **Globale** | `~/.commandcode/taste/` | Gusto personale trasversale a tutti i progetti | Pacchetti riusabili |
| **Remoto** | `commandcode.ai/<utente>/taste` | Backup, sync tra macchine, condivisione/team | Progetto intero o pacchetto singolo |

Struttura tipica dei pacchetti di progetto:

```text
<repo>/
└── .commandcode/
    └── taste/
        ├── taste.md           # file principale (mixed learnings)
        ├── taste/
        │   └── taste.md       # categoria generica
        ├── tooling/
        │   └── taste.md       # preferenze di tooling
        └── typescript/        # …una cartella per categoria appresa
            └── taste.md
```

Il contenuto è **Markdown leggibile**: ogni learning ha una formulazione testuale e un
valore di **confidenza** (0–1) che cresce con l'uso ripetuto — è questo che rende il
merge intelligente possibile (vedi sotto).

### Verifica dal vivo (questa macchina)

In un repo di progetto reale, dopo alcune ore di lavoro assistito:

```text
$ npx taste list          # dalla radice del repo

  taste    (7 learnings, updated 1 hour ago)
  tooling  (5 learnings, updated 1 hour ago)

Total: 2 packages, 12 learnings
```

E il push reale (namespace oscurato):

```text
$ npx taste push --all

✔ Pushed 2 packages to <utente>/<repo> (12 learnings added)
  https://commandcode.ai/<utente>/<repo>
```

## Attivazione e disattivazione

Il learning è **attivo per default**. Si governa a due scope dal pannello `/taste`
(in sessione) o da CLI:

```powershell
npx taste enable             # ON per questo progetto
npx taste disable            # OFF per questo progetto (non salva più nulla)
npx taste disable --user     # OFF di default per TUTTI i progetti
```

Dove finiscono le impostazioni (ordine di priorità):

| Priorità | File | Ambito | Committare? |
|---|---|---|---|
| 1 | `.commandcode/settings.local.json` | solo setup personale | **No** (ignorare) |
| 2 | `.commandcode/settings.json` | questo progetto | **Sì** (condiviso col team) |
| 3 | `~/.commandcode/config.json` | tutti i propri progetti | — |

Disattivare a mano, nel file locale personale:

```json
{ "tasteLearning": false }
```

Con learning disattivato le preferenze esplicite restano valide **solo nella sessione
corrente**: non vengono salvate per il futuro.

## Il ciclo: learn → lint → push / pull

```text
   lavora con l'agente
          │  accept / reject / edit = segnali
          ▼
  .commandcode/taste/  (progetto, Markdown + confidenza)
          │
   ┌──────┴───────┐
   ▼              ▼
 lint (valida)   list (ispeziona)
   │              │
   ▼              ▼
 push ──► remote (commandcode.ai/<utente>)  o  globale (-g)
   ▲
   └── pull ◄── da un teammate, dalla community, da un'altra macchina
```

### Merge intelligente (push e pull)

Il comportamento predefinito **non sostituisce**: — learning nuove → aggiunte; —
learning esistenti con confidenza diversa → aggiornata (prevale la più alta); —
learning identiche → invariate. Con `--overwrite` si forza la sostituzione completa
della destinazione.

### Un taste per progetto o tutto mergiato?

**Entrambi, a seconda di cosa spingi** (verificato sul comportamento documentato):

- `push --all` dal repo → pubblica **il progetto come unità separata** nel namespace
  (es. `<utente>/laboratorio-fisica`, `<utente>/gestionale-scuola`, …). Un taste per progetto:
  chi vuole quel profilo specifico fa `pull <utente>/laboratorio-fisica`.
- `push <pacchetto>` da repo diversi → le learning della stessa categoria **convergono
  nello stesso pacchetto remoto** (es. il `tooling` di due progetti finisce in un unico
  `tooling`), fondendosi per confidenza.
- `-g` → scrive/legge nel **globale** della macchina (`~/.commandcode/taste/`): il
  gusto personale trasversale, senza passare dal cloud.

Il modello di fatto: **apprendimento per progetto, distribuzione compositiva** — puoi
comporre il tuo `tooling` globale + il taste di un progetto specifico, e i pacchetti si
fondono senza sovrascriversi.

## Due esempi di scenario (repo fittizi)

### Esempio 1 — Due progetti distinti: taste separati

Una sviluppatrice lavora su due repo con convenzioni opposte:

```text
simulatore-fisica/          # TypeScript strict, test Vitest, commenti in italiano
gestionale-ordini/          # Python, pytest, docstring Google, nomi inglesi
```

Dopo alcune settimane in entrambi, `npx taste list` in ciascuno mostra pacchetti
diversi, cresciuti separatamente:

```text
# in simulatore-fisica/
  typescript   (9 learnings)   # es. «preferisci interface ai type alias» (0.82)
  testing      (4 learnings)   # es. «colloca i test accanto ai sorgenti» (0.64)

# in gestionale-ordini/
  python       (7 learnings)   # es. «docstring in formato Google, non NumPy» (0.77)
  tooling      (5 learnings)   # es. «usa ruff, mai black» (0.58)
```

Il push mantiene i profili separati:

```powershell
cd simulatore-fisica      ; npx taste push --all   # → <utente>/simulatore-fisica
cd ..\gestionale-ordini   ; npx taste push --all   # → <utente>/gestionale-ordini
```

Su una nuova macchina si ricostruisce la doppia identità con due `pull` mirati:
`npx taste pull <utente>/simulatore-fisica` nel primo repo e
`npx taste pull <utente>/gestionale-ordini` nel secondo. Nessuna contaminazione:
il gusto Python di un repo non filtra nell'altro.

### Esempio 2 — Stessa categoria su più repo: convergenza e composizione

Un team mantiene tre microservizi Node.js con le stesse convenzioni trasversali (es.
«sempre early-return, mai annidare più di due if»). Ogni repo accumula le proprie
learning nel pacchetto `tooling`. Due strategie di distribuzione:

```powershell
# a) pacchetto condiviso sul remoto: da ogni repo il push converge in un unico pacchetto
cd servizi-api          ; npx taste push tooling myteam/tooling
cd ..\servizi-auth      ; npx taste push tooling myteam/tooling   # merge per confidenza
cd ..\servizi-notifiche ; npx taste push tooling myteam/tooling

# b) gusto personale trasversale, senza cloud: versione globale
cd servizi-api          ; npx taste push tooling -g
# in qualunque altro repo della macchina:
npx taste pull tooling -g              # si parte già col gusto di casa
```

Merge per confidenza (caso a): la learning «early-return» presente in due repo con
confidenza 0.55 e 0.70 confluisce nella versione 0.70; la terza repo che la conferma
la rafforza ulteriormente. Una learning presente **solo** nel terzo repo entra comunque
nel pacchetto condiviso: il pacchetto diventa l'unione ragionata del gusto del team su
quella categoria.

Il nuovo collega si compone l'ambiente in due comandi:

```powershell
npx taste pull myteam/tooling          # le convenzioni trasversali del team
npx taste pull <utente>/servizi-api    # + il profilo specifico del servizio assegnato
```

## Riferimento dei comandi

| Comando | Descrizione |
|---|---|
| `npx taste enable` / `disable` | learning ON/OFF (scope progetto; `--user` per tutti) |
| `npx taste list` | pacchetti del progetto (`-g` globali, `--remote` remoti) |
| `npx taste push` | push progetto (`--all`) o pacchetto singolo; `-g` globale; `--overwrite`; `--public` |
| `npx taste pull <ns>/<pkg>` | pull da remoto; `-g` dal globale; `--all -g` tutti i globali; `--overwrite` |
| `npx taste lint` | valida formato (header, confidenza 0–1, UTF-8); da fare prima del push |
| `npx taste open <pkg>` | apre il pacchetto nell'editor (`$EDITOR`) |

Note pratiche:

- `npx taste` e `cmdc taste` sono equivalenti; la docs raccomanda `npx`.
- `push`/`pull` senza `-g` usano il **remoto** (default).
- Il push richiede il login (`cmdc login`).

## Privacy

La FAQ ufficiale è netta: taste «gira sul tuo codebase e conserva i dati di learning
**sulla tua macchina — e solo sulla tua macchina**» ([privacy](https://commandcode.ai/privacy)).
Va tenuta distinta la dimostrazione dai dati: l'output di `taste push` è imputabile a un'azione esplicita dell'utente che vi ha provveduto direttamente. Il contenuto dei `taste.md` è sintesi di preferenze di codifica (pattern, convenzioni), non copia del codebase — ma se un repo è sensibile, il review manuale pre-push è buona pratica: `npx taste open` e si legge tutto.

## Convenzioni git per un team

| Percorso | Committare? | Perché |
|---|---|---|
| `.commandcode/settings.json` | Sì | policy condivisa del progetto (es. learning ON per tutti) |
| `.commandcode/settings.local.json` | No | preferenze personali |
| `.commandcode/taste/` | A scelta | committarlo = distribuire il gusto via Git (alternativa al push remoto); ignorarlo = ogni membro sviluppa il proprio |

Le due strategie di condivisione sono **equivalenti nel risultato** (Git o registry
Command Code): il registry aggiunge `pull` selettivo per pacchetto e namespace
organizzazione; Git resta nel perimetro del repo.

## Errori comuni

| Sintomo | Causa | Fix |
|---|---|---|
| `Error: Specify a taste package name or use --all` | `push` senza argomenti | `npx taste push --all` o `npx taste push <pacchetto>` |
| `taste list` vuoto | Si è nella home o in una cartella senza `.commandcode/taste/` | `cd` nella radice del repo dove si è lavorato |
| `Invalid confidence value (must be between 0 and 1)` al lint | `taste.md` modificato a mano con valori fuori range | Correggere la confidenza o rimuovere la learning |
| Learnings «non salva più nulla» | learning disabilitato (progetto o utente) | `npx taste enable` (ricontrollare `settings.local.json`, priorità 1) |
| `DEP0190 DeprecationWarning` di Node | runner npx, non il comando | ignorable; con `cmdc taste` (globale) non compare |

## Verdetto onesto

**Il meccanismo è ben congegnato e trasparente**: learnings leggibili in Markdown,
confidenza esplicita, merge non distruttivo, tre livelli con compiti chiari e
condivisione opzionale (Git o registry). È il vero fattore differenziale di Command
Code rispetto agli agenti generici.

Riserve:

1. **Qualità del learning non misurabile dall'esterno**: non esiste un modo documentato
   per verificare *quanto* il profilo influenzi un output specifico; l'effetto è
   cumulativo e soggettivo (dopo settimane, «i diff sembrano miei» è la testimonianza
   tipica, non un dato).
2. **Prodotto giovane**: formato dei pacchetti, flag e comportamenti di merge sono
   cambiati più volte; `taste lint` prima di ogni push resta la rete di sicurezza.
3. **Confidenza = sempre più forte**: il merge favorisce la confidenza più alta; una
   preferenza appresa male e poi rafforzata per abitudine non ha un meccanismo di
   decadimento documentato. Il rimedio pratico è rileggere i `taste.md` di tanto in
   tanto (`taste open`) ed eventualmente correggerli a mano.

## Riferimenti

1. Command Code, [Taste](https://commandcode.ai/docs/taste) — modello taste-1, impostazioni, pacchetti, comando reference.
2. Command Code, [CLI Reference — Taste Commands](https://commandcode.ai/docs/reference/cli) — flag e sottocomandi.
3. Command Code, [Privacy](https://commandcode.ai/privacy) — dato di learning locale alla macchina.
