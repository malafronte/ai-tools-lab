# Confronto e analisi di compatibilità: cinque framework di skill per AI coding agent + il livello principi di Karpathy

> **Framework di metodologia/skill per AI coding agent** — confronto, compatibilità di co-installazione globale, orchestrazione via `CLAUDE.md`/`AGENTS.md`, e valutazione per **progetti capstone in contesto scolastico** (studenti Periti Informatici).
>
> **Data:** 7 luglio 2026 (aggiornato) · **Repo analizzati (default branch):**
>
> | # | Framework | Repo | Stato |
> |---|---|---|---|
> | 1 | **gstack** | `garrytan/gstack` (main) | *già installato* |
> | 2 | **agent-skills** | `addyosmani/agent-skills` (main) | candidato |
> | 3 | **GSD Core** | `open-gsd/gsd-core` (next, v1.7.0-rc.3) | candidato |
> | 4 | **Superpowers** | `obra/superpowers` (main) | candidato |
> | 5 | **Matt Pocock's skills** | `mattpocock/skills` (main) | candidato |
> | — | **Karpathy's AI coding rules** | `forrestchang/andrej-karpathy-skills` (main) | *livello principi* (CLAUDE.md) |
>
> Licenze: tutti **MIT**. ★ = stelle GitHub al momento del fetch (2026-07-07); sono un segnale di adozione/comunità, non di qualità, e fluttuano.

---

## 0. TL;DR — sintesi esecutiva

| | **gstack** ★120k | **agent-skills** ★71k | **GSD Core** ★6k | **Superpowers** ★248k | **Matt Pocock** ★159k |
|---|---|---|---|---|---|
| **In una frase** | "Fabbrica software" opinionata: 23 specialisti + 8 power-tool in un team virtuale | 24 skill production-grade organizzate per fase del ciclo di vita (SDLC) | Framework di meta-prompting + context-engineering + spec-driven che combatte il *context rot* | Metodologia completa **subagent-driven**: ragionamento iniziale, worktree, TDD rigido, review a due stadi | Toolkit **leggero e componibile** "dalla directory `.claude` di un ingegnere", non un process-owner |
| **Autore** | Garry Tan (YC CEO) | Addy Osmani (Google) | community `open-gsd` | Jesse Vincent (obra) | Matt Pocock (Total TypeScript) |
| **Metodologia** | Sprint a ruoli: Think→Plan→Build→Review→Test→Ship→Reflect | SDLC: Define→Plan→Build→Verify→Review→Ship + meta-skill router | Phase-loop: Discuss→Plan→Execute→Verify→Ship per fase/milestone | Workflow automatico: brainstorm→worktree→plan→subagent-exec→TDD→review→finish | Componibile, basato su grilling + TDD + deep-modules; **non possiede il processo** |
| **Natura tecnica** | TypeScript + binary + daemon browser (pesante) | **Puro Markdown**, zero dipendenze | npm package + installer + hook + fresh-context subagent | Skill Markdown + worktree git + sottosistemi | **Puro Markdown**, zero dipendenze, model-agnostic |
| **TDD** | soft (ship-with-tests) | red-green-refactor (Beyoncé Rule) | verify-step (copertura requisiti) | **rigidissimo**: cancella codice scritto prima dei test | red-green-refactor (`/tdd`) |
| **Cross-agent** | 10 | 8+ | 9+ | **10** (marketplace ufficiale Anthropic) | qualunque (model-agnostic) |
| **Namespace comandi** | `/review` `/ship` `/spec`… (collisionabile; `--prefix`) | `/spec` `/review` `/ship`… (collisionabile) | **tutti `/gsd-*`** (mai collisione) | skill auto-trigger (es. `brainstorming`, `writing-plants`); bassa collisione | `/grill-me` `/tdd` `/code-review`… (per lo più unici) |
| **Semplicità d'adozione** | media-difficile (dip. pesanti) | **massima** | difficile (più concetti) | media (plugin, ma più disciplina) | **massima** |
| **Enforcement** | forte su ship+sicurezza | medio-forte (gate + anti-razionalizzazione) | **massimo** (gate fail-closed strutturali) | forte (workflow "obbligatori", review bloccante) | medio (disciplina nelle skill, tu resti al controllo) |
| **Best for capstone** | *polish* operativo (QA browser, design, deploy) | **insegnare best-practice** trasparenti | **risultato verificabile/valutabile** | **sprint lunghi autonomi** | **componibilità + didattica architetturale** |

**Karpathy's rules (★188k)** non è un framework concorrente ma un **livello di principi** (un `CLAUDE.md` da unire al tuo): 4 regole — *Think Before Coding, Simplicity First, Surgical Changes, Goal-Driven Execution* — che mappano 1:1 sui 4 failure-mode dell'LLM (assunzioni sbagliate, sovracomplessità, modifiche ortogonali, imperativo-vs-dichiarativo). **Va aggiunto al `CLAUDE.md`/`AGENTS.md` a prescindere dal framework scelto**: zero collisioni, zero dipendenze, base universale.

**Verdetto rapido (co-installazione):** tutti e cinque **possono coesistere globalmente**, a condizione di (1) gstack in modalità `--prefix`, e (2) **non attivare due "router di metodologia" contemporaneamente** (agent-skills, Superpowers e Matt si sovrappongono su TDD/filosofia → scegline **uno** come router, prendi dagli altri à la carte). GSD è sempre sicuro (`/gsd-*`). Karpathy si *unisce* al CLAUDE.md, non si "installa" come router.

---

## 1. Contesto d'uso e criteri di valutazione

Il caso d'uso è: **progetti capstone per Periti Informatici** in contesto scolastico. Due obiettivi in tensione:

1. **Imparare le best-practice** (specifica, TDD, code review, sicurezza, versioning, architettura, documentazione) — non solo "far generare codice all'AI".
2. **Produrre un risultato concreto e di qualità verificabile** — qualcosa che funziona davvero, non una demo.

**Criteri (indicatori) usati in tutto il documento:**

- **C1 — Didattica delle best-practice:** il framework *insegna* il *perché*, o esegue in scatola nera? Lo studente può **leggere e capire** le regole?
- **C2 — Efficacia operativa:** porta a un output reale, testato, deployabile?
- **C3 — Verificabilità del risultato:** esistono artefatti (test, report, stato) **ispezionabili/valutabili dall'insegnante**?
- **C4 — Enforcement:** quanto è *difficile* per uno studente saltare una pratica? Gate strutturale o consiglio?
- **C5 — Semplicità d'adozione:** curva di apprendimento e fragilità in laboratorio (Windows, macchine condivise, niente account a pagamento).
- **C6 — Allineamento metodologico:** la filosofia insegna *disciplina incrementale* o spinge al sovra-sviluppo?
- **C7 — Costo in token (efficienza):** quanto costa, in token, usare il framework? Overhead fisso per sessione e costo variabile per task. Esistono dati oggettivi documentati (v. §7)?

---

## 2. Analisi individuale

### 2.1 gstack — *la fabbrica software opinionata* ★120k

**Cos'è.** Il setup personale di Claude Code di Garry Tan. Una **squadra virtuale di 23 specialisti + 8 power-tool**, tutti slash command e Markdown: CEO che ripensa il prodotto, eng manager che blocca l'architettura, designer che scova l'"AI slop", reviewer che trova bug di produzione, QA che apre un browser reale, CSO con audit OWASP+STRIDE, release engineer che_shippa la PR.

**Metodologia.** Sprint a ruoli `Think → Plan → Build → Review → Test → Ship → Reflect`; ogni skill alimenta la successiva (`/office-hours` → design doc → `/plan-ceo-review` → … → `/review` → `/ship`). Pipeline `/autoplan` (CEO→design→eng review con principi decisionali).

**Ethos (iniettato nel preambolo di ogni skill):** **"Boil the Ocean"** (completezza = quasi gratis con l'AI → fai sempre la cosa completa), **"Search Before Building"** (3 layer di conoscenza), **"User Sovereignty"** (l'AI raccomanda, l'utente decide).

**Punti di forza.** 🟢 Operatività "con gli occhi": `/qa`, `/browse` (Chromium reale, click, screenshot, fix + regression test). 🟢 Pipeline design: `/design-consultation` → `/design-shotgun` (4-6 mockup) → `/design-html` (HTML/CSS production con layout Pretext). 🟢 Secondo parere multi-AI (`/codex`). 🟢 Sicurezza seria (`/cso` OWASP+STRIDE, gate 8/10+). 🟢 `/ship` bootstrap dei test + audit copertura + PR. 🟢 Guardrail `/careful`/`/freeze`/`/guard`. 🟢 Mobile/iOS QA.

**Punti di debolezza.** 🔴 Ethos "Boil the Ocean" **in tensione** con la didattica dell'incrementalità e **direttamente in conflitto** con la regola Karpathy *Simplicity First*. 🔴 Dipendenze pesanti (Bun+Node+Playwright; bug Bun su Windows #4253) → fragile in laboratorio. 🔴 Tanti moving parts. 🔴 Comandi collisionabili (`/review`, `/ship`, `/spec`) salvo `--prefix`. 🟡 Molto opinionato/legato alla persona; framing su "shipping velocissimo in LOC".

**Enforcement (C4).** Forte su *ship-with-tests* e sicurezza distruttiva; workflow-driven (bypassabile saltando la catena).

**Semplicità (C5).** Media-difficile.

---

### 2.2 agent-skills — *ingegneria production-grade come skill Markdown* ★71k

**Cos'è.** 24 skill (23 di ciclo di vita + 1 meta-skill `using-agent-skills`) che codificano i flussi dei senior engineer. **Puro Markdown, zero dipendenze.**

**Metodologia.** Ciclo di vita del prodotto in fasi SDLC, ciascuna con un comando 1:1: `/spec` `/plan` `/build` `/test` `/review` `/code-simplify` `/ship` (+ `/webperf`). Meta-skill che instrada al task giusto. `/build auto` pianifica + implementa ogni task in un passaggio approvato, mantenendo verifica test-driven.

**Anatomia di ogni skill (design didattico forte):** Frontmatter → Overview → When to Use → **Processo step-by-step** → **Common Rationalizations** (scusa + confutazione) → **Red Flags** → **Verification** (prove richieste; "seems right" non basta). Radicate in *Software Engineering at Google* e nell'eng-practices guide di Google: Hyrum's Law, Beyoncé Rule, test pyramid (80/15/5), trunk-based, change sizing ~100 righe, Chesterton's Fence, Shift Left, feature flags.

**Punti di forza.** 🟢 **Trasparenza didattica (C1 top):** lo studente legge ogni regola; le tabelle anti-razionalizzazione insegnano il *perché*. 🟢 Pratiche "da manuale SE" col nome. 🟢 TDD enforced (Beyoncé Rule). 🟢 Verification gate non negoziabile. 🟢 Zero dipendenze, massima portabilità cross-IDE, installabile à la carte. 🟢 Checklist di riferimento pronte.

**Punti di debolezza.** 🔴 Comandi collisionabili con gstack (`/spec`, `/review`, `/ship`). 🟡 Meno "operativo" di gstack (browser via DevTools MCP; niente mobile). 🟡 Personas = prompt Markdown, non sottosistemi fresh-context. 🟡 Enforcement testuale (mediamente forte).

**Enforcement (C4).** Medio-forte. **Semplicità (C5).** Massima.

---

### 2.3 GSD Core — *Git. Ship. Done. — context engineering + spec-driven* ★6k

**Cos'è.** Framework di meta-prompting, context-engineering e spec-driven che guida l'agente in un **phase-loop disciplinato**. Tesi centrale: risolve il **context rot** (degrado di qualità mentre l'AI riempie la context window) facendo girare ricerca/pianificazione/esecuzione in **fresh-context subagent**. npm package + installer (comandi, skill, hook, agenti).

**Metodologia — il phase-loop (ripetuto per ogni fase di una milestone):**

```
Discuss → (UI design, opz.) → Plan → Execute → Verify → Ship
```

- **Discuss** — decisioni di implementazione *prima* di pianificare → `CONTEXT.md`.
- **Plan** — ricerca + scomposizione in fresh-context subagent (researcher → planner → plan-checker).
- **Execute** — ogni esecutore con **200k token puliti**; commit atomici; task ordinati in **onde di dipendenza**.
- **Verify** — copertura **requisiti** + **decisioni** + allineamento all'obiettivo. *Done ≠ "esecuzione finita senza errori"*.
- **Ship** — PR, archiviazione artefatti, `STATE.md`, ricomincia.

**Artefatti strutturati** in `.planning/`: `PROJECT.md`, `REQUIREMENTS.md`, `ROADMAP.md`, `STATE.md`, `CONTEXT.md`, `PLAN.md`, `RESEARCH.md`, `VERIFICATION.md`. Scala: 86+ skill, 6 namespace-router, 30+ agent persona. Probe di **edge-completeness** (8 categorie) e **prohibition-completeness** (must-NOT). Primitive leggere `/gsd-quick`, `/gsd-fast`.

**Punti di forza.** 🟢 **Namespace pulito** (tutto `/gsd-*` → zero collisioni). 🟢 **Verificabilità massima (C3 top):** artefatti ispezionabili, valutabili dall'insegnante. 🟢 **Enforcement strutturale fail-closed (C4 top):** `STATE.md` non marca "complete" senza `VERIFICATION.md status=passed`. 🟢 Combatte il #1 fallimento AI-coding studentesco (context rot → lavoro a metà). 🟢 Spec discipline sofisticata (edge + prohibition probe). 🟢 "When in doubt, split".

**Punti di debolezza.** 🔴 **Curva più ripida (C5):** milestone/fasi/.planning/router. 🟡 Rischio burocrazia per task piccoli (mitigato `/gsd-quick`). 🟡 Richiede Node+npm. 🟡 Meno "batterie" su design/browser. 🟡 `CONTEXT.md` a predicati, opaco per nuovi arrivati.

**Enforcement (C4).** **Massimo.** **Semplicità (C5).** Difficile.

---

### 2.4 Superpowers — *metodologia completa subagent-driven* ★248k

**Cos'è.** "A complete software development methodology for your coding agents, built on composable skills + initial instructions." Scommette su **autonomia e ragionamento iniziale**: brainstorming socratico prima del codice, **sottosistemi in contesto fresco** che eseguono i task con **review a due stadi** (conformità alla spec, poi qualità del codice), **git worktree** per isolare il lavoro parallelo. Disponibile anche nel **marketplace plugin ufficiale di Anthropic** (`/plugin install superpowers@claude-plugins-official`).

**Metodologia — workflow base in 7 step (si attivano automaticamente, "mandatory workflows not suggestions"):**

1. **brainstorming** — raffina l'idea a domande, presenta il design a chunk digeribili.
2. **using-git-worktrees** — workspace isolato su nuovo branch, test baseline pulito.
3. **writing-plans** — task da 2-5 min, file path esatti, codice completo, step di verifica.
4. **subagent-driven-development** / **executing-plans** — un fresh subagent per task + review a due stadi (spec, poi qualità).
5. **test-driven-development** — RED-GREEN-REFACTOR rigido; **cancella il codice scritto prima dei test**.
6. **requesting-code-review** — review contro il piano per severità; i critici **bloccano**.
7. **finishing-a-development-branch** — verifica test, merge/PR/keep/discard, cleanup worktree.

Enfatizza **true red/green TDD, YAGNI, DRY**. Può lavorare in autonomia per ore restando sul piano.

**Punti di forza.** 🟢 **Autonomia lunga e sicura** (subagent + worktree + review a due stadi) — il migliore per "lascia fare e torna a un risultato rivisto". 🟢 **TDD rigidissimo** (cancella codice pre-test) → allinea perfettamente a *Goal-Driven Execution* di Karpathy. 🟢 Isolamento del lavoro parallelo (worktree). 🟢 **Review a due stadi in parallelo** (spec ⊥ qualità, non si inquinano a vicenda). 🟢 Cross-agent esteso (10 runtime, marketplace ufficiale). 🟢 Auto-trigger: non devi ricordare i comandi.

**Punti di debolezza.** 🔴 **Menù filosofico sovrapponibile** con agent-skills e Matt Pocock (TDD/lifecycle): **non va usato come secondo router** accanto a uno di quelli. 🟡 Meno "batterie operative" di gstack (niente QA browser reale pesante, niente design pipeline, niente deploy/canary nativi). 🟡 Meno trasparenza *didattica* delle tabelle anti-razionalizzazione di agent-skills. 🟡 Tier commerciale/enterprise (segno di maturità, ma da sapere). 🟡 Skill-name potenzialmente sovrapponibile (es. `test-driven-development` esiste anche in agent-skills).

**Enforcement (C4).** Forte: workflow "obbligatori" + review critica bloccante. **Semplicità (C5).** Media (install plugin, ma più disciplina da rispettare).

---

### 2.5 Matt Pocock's skills — *toolkit leggero e componibile* ★159k

**Cos'è.** "Skills for Real Engineers. Straight from my `.claude` directory." Non una metodologia che *possiede* il processo, ma un **set di skill piccole, adattabili, componibili, model-agnostic**, "basate su decenni di esperienza di ingegneria — non vibe coding." Matt Pocock dichiara esplicitamente di **voler essere il complemento/alternativa** a chi possiede il processo: *"Approaches like GSD, BMAD, and Spec-Kit try to help by owning the process. But while doing so, they take away your control and make bugs in the process hard to resolve."* → filosofia **"tu resti al controllo"**.

**Metodologia — 4 failure-mode che risolve (con citazioni dai libri canonici):**

1. **"L'agente non ha fatto ciò che volevo"** (misalignment) → **grilling**. *The Pragmatic Programmer*: "No-one knows exactly what they want." Skill: `/grill-me`, `/grill-with-docs` (le più popolari).
2. **"L'agente è troppo verboso"** (manca un linguaggio condiviso) → **ubiquitous language / `CONTEXT.md`**. *Domain-Driven Design* (Eric Evans): shared language che rende variabili/funzioni/file coerenti e riduce i token di pensiero.
3. **"Il codice non funziona"** (feedback loop assenti) → **tipi statici, browser, test** + **red-green-refactor**. Skill: `/tdd`, `/diagnosing-bugs`. *The Pragmatic Programmer*: "The rate of feedback is your speed limit."
4. **"Abbiamo costruito una palla di fango"** (entropia accelerata dall'AI) → **curare il design ogni giorno**. *Extreme Programming* (Kent Beck) + *A Philosophy of Software Design* (Ousterhout, "deep modules"). Skill: `/improve-codebase-architecture` (consigliato ogni pochi giorni), `/codebase-design`, `/domain-modeling`, `/to-prd`, `/to-issues` (vertical slices).

**Distinzione architetturale delle skill:** **User-invoked** (orchestratori: `/ask-matt` router, `/grill-me`, `/grill-with-docs`, `/triage`, `/improve-codebase-architecture`, `/to-prd`, `/to-issues`) vs **Model-invoked** (disciplina riutilizzabile, auto-raggiungibile: `/tdd`, `/diagnosing-bugs`, `/research`, `/prototype`, `/domain-modeling`, `/codebase-design`, `/code-review`). Una user-invoked può invocarne una model-invoked, **mai** un'altra user-invoked.

**Punti di forza.** 🟢 **Didattica architetturale (C1, unico):** unico framework che insegna esplicitamente *deep modules*, *ubiquitous language*, *vertical slices* con le citazioni dai libri canonici — competenze che un perito informatico *deve* avere e che gli altri trattano poco. 🟢 **Componibile e leggero** ("works with any model", niente process-owner) → coesiste bene con tutto, pensato per essere hackerato. 🟢 **`/grill-with-docs`** = grilling + costruzione di `CONTEXT.md`/ADR inline (tecnica definita "la più bella del repo"). 🟢 **`/code-review` a due assi in parallelo** (Standards ⊥ Spec) come Superpowers. 🟢 `/improve-codebase-architecture` con report HTML visuale — rarissimo e utilissimo in classe. 🟢 Puro Markdown, zero dipendenze.

**Punti di debolezza.** 🟡 **Non possiede il processo:** non hai i gate strutturali di GSD, né la pipeline operativa di gstack. È un complemento, non un backbone. 🟡 **Claude Code-first** di fatto (installabile ovunque come Markdown, ma ottimizzato per quell'ecosistema). 🟡 Enforcement "morbido" per scelta (tu decidi). 🟡 `/code-review` concettualmente vicino al `/review` di gstack/agent-skills (stringa diversa → no collisione dura, ma ambiguità semantica in co-installazione).

**Enforcement (C4).** Medio (disciplina nelle skill; tu resti al controllo — *by design*). **Semplicità (C5).** **Massima** (Markdown, `npx skills add`, model-agnostic).

> **Nota di tensionedidattica:** Matt Pocock **critica esplicitamente** i framework che "possiedono il processo" (cita GSD). In un capstone, questo è un trade-off reale: la *leggerezza e il controllo* di Matt vs i *gate valutabili* di GSD. Si risolve componendoli (v. §6): GSD come *processo/verificabilità*, Matt come *libreria di skill ingegneristiche*.

---

### 2.6 Karpathy's AI coding rules — *livello principi universale* ★188k

**Cos'è.** Non un framework/skill-package, ma **un singolo `CLAUDE.md`** (con `CURSOR.md` e una skill `karpathy-guidelines`) che codifica le osservazioni di Andrej Karpathy sui *pitfall* del coding con LLM. Si **unisce** al tuo `CLAUDE.md`/`AGENTS.md`. Bias verso la cautela; per task banali, usare giudizio.

**Le 4 regole (e i failure-mode che risolvono):**

| # | Regola | Sintesi | Failure-mode Karpathy |
|---|---|---|---|
| 1 | **Think Before Coding** | Stato le assunzioni esplicitamente; se ci sono interpretazioni multiple le presento, non scelgo in silenzio; spingo indietro se serve; se poco chiaro, **mi fermo e chiedo**. | Assunzioni sbagliate |
| 2 | **Simplicity First** | Minimo codice che risolve il problema; niente feature speculativi, niente astrazioni per codice monouso, niente "flessibilità" non richiesta. *Se 200 righe potrebbero essere 50, riscrivi.* "Un senior lo direbbe sovracomplicato?" | Sovracomplessità |
| 3 | **Surgical Changes** | Tocca solo il necessario; non "migliorare" codice adiacente; matcha lo stile; ogni riga cambiata deve *tracciare direttamente* alla richiesta. | Modifiche ortogonali |
| 4 | **Goal-Driven Execution** | Definisci criteri di successo; trasforma i task in **obiettivi verificabili** ("aggiungi validazione" → "scrivi test per input invalidi, poi falli passare"); loop fino a verificato. | Imperativo vs dichiarativo |

**Verifica che funzionano:** meno modifiche non necessarie nei diff, meno rewrite da sovracomplessità, domande di chiarimento *prima* degli errori anziché dopo.

**Perché integrarlo (sempre).** 🟢 **Universale e gratuito:** è testo in `CLAUDE.md`, zero collisioni, zero dipendenze, vale per qualunque framework/agente. 🟢 **Linguaggio comune minimo** per tutta la classe — i 4 failure-mode diventano vocabolario condiviso. 🟢 **Completamento universale:** ogni framework ha *qualcosa* che copre ciascuna regola, ma **nessuno le copre tutte in modo altrettanto esplicito e conciso** (v. §3.5). 🟢 Allinea i framework tra loro su una base comune.

**Tensione da segnalare.** 🔴 *Simplicity First* (Karpathy) **vs** *Boil the Ocean* (gstack) sono **direzionalmente opposte**: una dice "minimo codice, niente di speculativo", l'altra "fai sempre la cosa completa, i 70LOC in più costano secondi". In classe **devi scegliere quale vince** (v. §4 e §6: si raccomanda Karpathy come default per studenti, con gstack limitato a capability operative).

---

### 2.7 Matrice di copertura dei 4 failure-mode di Karpathy

Come ciascun framework copre le 4 regole (🟢 = meccanismo esplicito/dedicato · 🟡 = parziale/indiretto · 🔴 = assente o in tensione):

| Failure-mode (regola) | gstack | agent-skills | GSD | Superpowers | Matt Pocock |
|---|:--:|:--:|:--:|:--:|:--:|
| **Assunzioni sbagliate** (Think Before Coding) | 🟢 `/office-hours`, Confusion Protocol | 🟢 `interview-me`, `spec-driven-development` | 🟢 `discuss-phase`, `spec-phase` (probe edge/prohibition) | 🟢 `brainstorming` socratico | 🟢 `/grill-me`, `/grill-with-docs` |
| **Sovracomplessità** (Simplicity First) | 🔴 *Boil the Ocean = opposto* | 🟢 `code-simplification` (Chesterton's Fence, Rule of 500) | 🟡 phase-splitting (indiretto) | 🟢 YAGNI/DRY espliciti | 🟢 `codebase-design`, `/improve-code-architecture` (deep modules) |
| **Modifiche ortogonali** (Surgical Changes) | 🟢 `/review` (ferma drive-by) | 🟢 change sizing ~100 righe, review 5-assi | 🟡 scope di fase | 🟢 review conformità al piano | 🟢 `/code-review` asse Standards |
| **Imperativo vs dichiarativo** (Goal-Driven Execution) | 🟢 `/ship` (test-first, obiettivi verificabili) | 🟢 TDD, Beyoncé Rule, verification gate | 🟢 verify-step (copertura requisiti) | 🟢 TDD rigido (cancella pre-test) | 🟢 `/tdd` red-green-refactor |

**Lettura:** tutti coprono bene 3 regole su 4; la differenza chiave è la **seconda (Simplicity First)**, dove gstack è in aperta tensione col proprio ethos. Aggiungere il `CLAUDE.md` di Karpathy rende questa base **esplicita e uniforme** per la classe, qualunque sia il framework scelto.

---

## 3. Compatibilità e co-installazione globale (5 framework + Karpathy)

> **Posso installare globalmente i cinque in contemporanea? — Sì**, con due accortezze. Dettaglio sotto.

### 3.1 Conflitti di namespace — mappa completa

**(a) Slash-comandi:**

| Comando | gstack (`--no-prefix`) | agent-skills | GSD | Superpowers | Matt Pocock |
|---|:--:|:--:|:--:|:--:|:--:|
| `/review` | ⚠️ | ⚠️ | — | — | — (`/code-review`) |
| `/ship` | ⚠️ | ⚠️ | — | — | — |
| `/spec` | ⚠️ | ⚠️ | — | — | — (`/to-prd`) |
| `/plan` | — | ⚠️ | — | — | — |
| `/build` | — | ⚠️ | — | — | — |
| `/test` | — | ⚠️ | — | — | — (`/tdd`) |
| `/tdd` | — | — | — | — | sì (unico) |
| `/grill-me` | — | — | — | — | sì (unico) |
| `/code-review` | — | — | — | — | sì (unico) |
| `/research` | — | — | — | — | sì (unico) |
| `/qa`, `/browse` | sì (gstack) | — | — | — | — |

- **Collisione dura: gstack ⟷ agent-skills** su `/review`, `/ship`, `/spec`.
- **GSD, Superpowers, Matt Pocock: nessuna collisione dura di comando.** Superpowers è prevalentemente **skill auto-trigger** (bassa superficie di comando); Matt usa nomi per lo più unici.
- **Mitigazione:** gstack `--prefix` (`/gstack-*`) → collisione gstack⟷agent-skills azzerata.

**(b) Skill-name (più sottile):**
- agent-skills e **Superpowers condividono** il nome `test-driven-development` (e concetti affini). Se entrambi installati come pacchetti, c'è **sovrapponibilità di skill** → non due router insieme.
- gstack skill sono `gstack-*`; GSD `gsd-*`; Matt `engineering/*`, `productivity/*` → nomi distinti.
- Karpathy: una sola skill `karpathy-guidelines` → **nessuna collisione**.

### 3.2 Meccanismi di installazione (tutti globali)

| Framework | Come (globale) | Dove |
|---|---|---|
| **gstack** | `git clone … ~/.claude/skills/gstack && ./setup` (o `--prefix`) | `~/.claude/skills/gstack` + per-skill + `~/.codex`, `~/.cursor`… |
| **agent-skills** | `/plugin marketplace add … && /plugin install` · o `npx skills add …` | plugin; `.claude/commands/`, `skills/` |
| **GSD** | `npx @opengsd/gsd-core@latest` | `commands/gsd/`, `skills/`, `hooks/`, `agents/` |
| **Superpowers** | `/plugin install superpowers@claude-plugins-official` (o marketplace obra) | plugin + hook session-start |
| **Matt Pocock** | `npx skills@latest add mattpocock/skills` + `/setup-matt-pocock-skills` | skill dirs + config issue-tracker/labels |
| **Karpathy** | copia del testo del `CLAUDE.md` nel tuo `CLAUDE.md`/`AGENTS.md` (o plugin `karpathy-guidelines`) | in linea nel file di istruzioni |

Tutti supportano l'installazione **globale utente**; il modello a plugin di Claude Code ammette più plugin. La sola frizione reale è la collisione di nomi (§3.1) e la **competizione di router** (§3.3).

### 3.3 La regola del "router unico" (la più importante)

agent-skills, Superpowers e Matt Pocock **si sovrappongono su filosofia e TDD**. Il `docs/comparison.md` di agent-skills è esplicito: *non far girare due di questi come "router attivo" contemporaneamente* — i meta-skill si contendono nomi-comando e logica di routing, e mescolano filosofie TDD diverse, dando comportamento imprevedibile. **Scegline UNO come router/skills principale; prendi dagli altri à la carte.**

Matt Pocock fa eccezione parziale: è **componibile per design** (skill piccole, "non possiede il processo"), quindi si presta meglio di altri a essere usato *in aggiunta*. Ma il suo `/tdd` e quello di agent-skills/Superpowers sono la *stessa pratica* → non duplicarla.

### 3.4 Hook

GSD (`hooks/hooks.json`), agent-skills, Superpowers (hook session-start), gstack (guardrail). Hook multipli **possono** coesistere; verificare `~/.claude/settings.json` per `PreToolUse`/`PostToolUse` sovrapposti dopo l'installazione multipla (rischio basso).

### 3.5 Verdetto di co-installazione

**✅ Co-installabili globalmente in contemporanea** con:
1. gstack in `--prefix` (`/gstack-*`), **oppure** agent-skills senza registrarne i comandi corti.
2. **Un solo router** scelto tra {agent-skills, Superpowers, Matt Pocock}.
3. GSD (sempre sicuro) — come *processo* o come *opzione*.
4. Karpathy **unito al `CLAUDE.md`** (mai come router).

**Configurazione consigliata (zero collisioni + un solo router):** vedi §6.

---

## 4. Orchestrazione via `CLAUDE.md` / `AGENTS.md`

`CLAUDE.md` (convenzione Claude Code) e `AGENTS.md` (standard cross-agent: Cursor, Codex, OpenCode, Cline…) sono il **meccanismo nativo** per dire all'agente *quale skill usare e quando*. In classe conviene scrivere `AGENTS.md` + un `CLAUDE.md` che lo referenzia.

### 4.1 Principi

1. **Karpathy come base universale** in cima al file (vale per tutti, sempre).
2. **Un solo router di processo** (consigliato: GSD) + **un solo router di skill-ingegneristiche** (consigliato: agent-skills **oppure** Matt Pocock).
3. **Capability operative on-demand** (gstack-prefix).
4. **Tabella di routing** esplicita + disambiguazione dei comandi in collisione.
5. **Barra di verifica unificata** (§4.3).
6. **Risolvere la tensione Simplicity-First vs Boil-the-Ocean** a favore di Karpathy per gli studenti (gstack come capability, non come ethos).

### 4.2 Esempio — `AGENTS.md` per capstone (Karpathy + GSD router + agent-skills + gstack-prefix)

```markdown
# AGENTS.md — Regole operative del progetto capstone

## 0. PRINCIPI DI BASE (Karpathy) — sempre, prima di tutto
1. Think Before Coding: stato le assunzioni; se ambiguo PRESENTO le opzioni, non scelgo in silenzio; mi fermo e chiedo se poco chiaro.
2. Simplicity First: minimo codice che risolve il problema. Niente feature speculativi, niente astrazioni monouso.
   Se 200 righe possono essere 50, riscrivi. "Un senior lo direbbe sovracomplicato?"
3. Surgical Changes: tocco solo il necessario; non miglioro codice adiacente; ogni riga cambiata traccia alla richiesta.
4. Goal-Driven Execution: trasformo i task in obiettivi verificabili (test-first); loop fino a verifica passata.
NOTA: Simplicity First VINCE su qualunque "boil the ocean" — lo slice minimo verificabile batte il "completo ovunque".

## 1. ROUTER DI PROCESSO (GSD) — il ciclo di vita obbligatorio
/gsd-spec-phase → /gsd-discuss-phase → /gsd-plan-phase → /gsd-execute-phase → /gsd-verify-work → /gsd-ship
Done = VERIFICATION.md status=passed (copertura requisiti + decisioni). Nessuna eccezione.

## 2. SKILL DI INGEGNERIA (agent-skills) — carica prima di /gsd-execute-phase
- Logica/algoritmi → test-driven-development (red-green-refactor, Beyoncé Rule)
- API/interfacce → api-and-interface-design (contract-first, Hyrum's Law)
- UI → frontend-ui-engineering (WCAG 2.1 AA)
- Pre-merge → code-review-and-quality (5 assi, sizing ~100 righe)
- Sempre → git-workflow-and-versioning (trunk-based, commit come save-point)

## 3. SKILL COMPLEMENTARI (Matt Pocock, à la carte) — opzionali, non duplicano agent-skills
- Allineamento + linguaggio condiviso → /grill-with-docs (prima di spec-phase, se l'idea è confusa)
- Rescue "palla di fango" → /improve-codebase-architecture (ogni pochi giorni)
- Bug ostico → /diagnosing-bugs

## 4. CAPABILITY OPERATIVE (gstack, modalità --prefix) — on-demand
- QA browser reale sull'app deployata → /gstack-qa <url>
- Audit sicurezza OWASP+STRIDE → /gstack-cso
- Design system / mockup / HTML → /gstack-design-consultation, /gstack-design-html
- Deploy + canary → /gstack-land-and-deploy, /gstack-canary
- Secondo parere (OpenAI) → /gstack-codex

## 5. DISAMBIGUAZIONE COMANDI
- "/review" → SEMPRE agent-skills (/review). gstack = /gstack-review.
- "/ship"   → SEMPRE /gsd-ship. gstack = /gstack-ship.
- "/spec"   → SEMPRE /gsd-spec-phase. agent-skills /spec e gstack /spec: NON usarli.

## 6. COSA NON SI FA
- Niente "done" senza VERIFICATION.md status=passed.
- Niente "boil the ocean": prevale Simplicity First + "when in doubt, split".
- "Aggiungo i test dopo" NON è una scusa valida.
- Non force-push / rm -rf / DROP senza /gstack-careful attivo.
```

### 4.3 Barra di verifica unificata

Fai convergere i livelli sull'unica domanda "è verificabilmente fatto?":
- **Karpathy** = *criterio minimo* (obiettivi verificabili, surgical, semplice).
- **GSD** = *gate strutturale* (`VERIFICATION.md status=passed`).
- **agent-skills/Matt** = *criteri ingegneristici* (test passanti, Beyoncé Rule, sizing, deep modules).
- **gstack** = *prova runtime* (browser, security audit, deploy+canary).

Definendo "done = gate GSD AND criteri agent-skills AND (per UI/security) prova gstack" si ottiene uno **standard di valutazione unico**, ispezionabile dall'insegnante.

---

## 5. Valutazione sul contesto scolastico (capstone periti informatici)

### 5.1 Didattica delle best-practice (C1)
1. **agent-skills** (top per ampiezza + tabelle anti-razionalizzazione) — **pareggio con Matt Pocock** (top per *profondità* architetturale: deep modules, ubiquitous language, citazioni dai libri canonici). Per un perito che deve imparare *architettura*, Matt è più ricco; per *ampiezza* del ciclo di vita, agent-skills.
2. **Matt Pocock / agent-skills** (ex aequo al primo posto, per sfumature diverse).
3. **Karpathy** — base concisa e universale, perfetto *punto di partenza* per tutta la classe.
4. **GSD** — insegna processo/spec, non il contenuto ingegneristico delle singole pratiche.
5. **Superpowers** — meno *spiegato*, più *eseguito*.
6. **gstack** — strumento da produttore, non manuale; ethos in tensione.

### 5.2 Concretezza operativa (C2)
1. **gstack** (browser reale, QA, design shippabile, deploy/canary, security).
2. **Superpowers** (autonomia lunga + worktree + review a due stadi = output *rivisto*).
3. **GSD** (output strutturato e verificato, meno "wow" operativo).
4. agent-skills / Matt Pocock (solidi sul processo, meno "occhi").

### 5.3 Verificabilità/ispezionabilità (C3)
1. **GSD** (artefatti `.planning/`, gate fail-closed, valutabile dall'insegnante).
2. **agent-skills/Matt** (test/review/ADR/`CONTEXT.md` — buoni artefatti).
3. **Superpowers** (piani + review documentati).
4. **gstack** (report QA/security, ma meno "stato di processo").

### 5.4 Enforcement (C4)
1. **GSD** (gate strutturale fail-closed).
2. **Superpowers** (workflow obbligatori + review bloccante).
3. **agent-skills** (gate + anti-razionalizzazione).
4. **gstack** (ship-with-tests + guardrail).
5. **Matt Pocock** (disciplina nelle skill; tu resti al controllo — *by design*).

### 5.5 Semplicità d'adozione in laboratorio (C5)
1. **agent-skills / Matt Pocock / Karpathy** (Markdown, plug-and-play, cross-IDE, zero binari).
2. **Superpowers** (plugin, ma più disciplina).
3. **GSD** (più concetti; ripaga in verificabilità).
4. **gstack** (Bun+Playwright su Windows = punto debole in lab).

### 5.6 Allineamento metodologico (C6)
- **Karpathy, agent-skills, Matt Pocock, GSD, Superpowers:** tutti *disciplina incrementale* (Simplicity First / slice minimo / split / YAGNI). ✅
- **gstack:** "boil the ocean" → **in tensione** con C6; usalo come capability, non come ethos.

---

## 6. Raccomandazione finale (menu a 5 + Karpathy)

### Stack consigliato per capstone di Periti Informatici

**Livello 0 — Principi (sempre):** il `CLAUDE.md`/`AGENTS.md` di **Karpathy**. Base universale, gratuita, zero collisioni, linguaggio comune per la classe.

**Livello 1 — Router di processo/verificabilità:** **GSD Core**. Per i gate strutturali valutabili e perché combatte il fallimento nº1 dell'AI-coding studentesco (lavoro a metà/feature allucinate). *Alternativa più leggera per il primo anno:* saltare GSD e usare agent-skills come router.

**Livello 2 — Best-practice ingegneristiche (sceglierne UNO come libreria principale):**
- **agent-skills** se vuoi ampiezza di ciclo di vita + le tabelle anti-razionalizzazione (ottimo per *imparare il perché*), **oppure**
- **Matt Pocock** se vuoi enfasi su *architettura* (deep modules, ubiquitous language, vertical slices) e componibilità. → **Consiglio pratico:** agent-skills come libreria principale + **borrow di Matt** `/grill-with-docs`, `/improve-codebase-architecture`, `/diagnosing-bugs` (sono unici e fortissimi in classe).

**Livello 3 — Capability operative on-demand:** **gstack in `--prefix`** (`/gstack-*`), selettivo: `/gstack-qa`, `/gstack-cso`, `/gstack-design-*`, `/gstack-land-and-deploy`. **Non** come router, **non** come ethos ("boil the ocean" disattivato esplicitamente).

**Livello 4 — Opzionale (studenti avanzati / sprint lunghi):** **Superpowers** per chi vuole affidare sprint autonomi di ore e tornare a un risultato *rivisto a due stadi*. **Non** in parallelo con agent-skills come router (stessa filosofia TDD): scegline uno.

**Orchestrazione:** `AGENTS.md` (§4.2) con Karpathy in cima, GSD come loop, la libreria di skill scelta, gstack-prefix come capacità, barra di verifica unificata (§4.3).

**Costo token (v. §7 per i dati):** l'overhead fisso è trascurabile (poche migliaia di token/sessione; ~0,6k per Karpathy/Matt); il costo reale è **variabile e cresce con subagent + verifica** (GSD, Superpowers). Lever di risparmio: separare modello di pianificazione (costoso) da implementazione (economico), scegliere l'altitudine giusta per task (`/gsd-quick` vs loop completo), progressive disclosure.

### Alternative semplificate

- **Primo anno / base debole:** Karpathy + **solo agent-skills** come router + gstack-prefix per la QA finale. Massima didattica, minima infrastruttura.
- **Enfasi architettura:** Karpathy + **solo Matt Pocock** (`/grill-with-docs`, `/tdd`, `/improve-codebase-architecture`, `/code-review`) + gstack-prefix. Componibile, "tu al controllo".
- **Massima autonomia:** Karpathy + **Superpowers** (router unico) + gstack-prefix.

### Cosa NON fare
- ❌ Due router attivi insieme (agent-skills + Superpowers, o + Matt come *router*).
- ❌ gstack default + agent-skills default senza `--prefix` (collisioni `/review`/`/ship`/`/spec`).
- ❌ gstack come ethos primario per studenti ("boil the ocean") — viola *Simplicity First* di Karpathy.
- ❌ Duplicare la stessa pratica TDD con skill di pacchetti diversi (`/tdd` Matt + `test-driven-development` agent-skills + Superpowers TDD): scegline una.

---

## 7. Costo in token — dati oggettivi e modello di costo

> **Nota di metodo (onestà).** La stima si basa **solo su dati oggettivi e documentati**: (a) l'unico esperimento controllato cross-framework pubblicato, (b) figure di token dichiarate nei README/docs dei repo, (c) misurazioni dirette dei file di istruzione fatte in questa analisi (`curl … | wc -c`). Dove non esistono dati, lo si dice esplicitamente. Conversioni byte→token: euristica **~4 caratteri/token** (il tokenizer reale varia ~3,5–4 per Markdown inglese); i **conteggi di byte sono esatti**.

### 7.1 Cosa esiste e cosa NON esiste

- ✅ **ESISTE** un solo esperimento controllato cross-framework pubblicato (Om Mishra, agent-skills vs Superpowers) — singolo task, non benchmark.
- ✅ **ESISTONO** figure di token documentate dai repo (in particolare GSD: ~120 vs ~2.150 token per il listing delle skill; finestre fresh-context da 200k).
- ✅ **ESISTONO** misurazioni dirette dell'overhead fisso (§7.4).
- ❌ **NON ESISTONO** benchmark controllati su tutti e cinque i framework, né un numero "token-per-feature" pubblicato per gstack, Matt Pocock o Karpathy.
- ❌ Le ★ GitHub **non** sono dati di consumo (solo di adozione).

### 7.2 L'unico confronto controllato pubblicato (Om Mishra)

Stesso modello (Sonnet 4.6), stessa repo, stesso prompt in Claude Code — solo il framework di skill cambia:

| | **agent-skills** | **Superpowers** |
|---|---|---|
| Tempo a codice | ~8 min | ~12 min |
| Passaggi di validazione | 7 (inclusa suite completa) | 5 |
| **Efficienza in token** | **"effettivamente identica"** | **"effettivamente identica"** |
| Replan | 1 volta | 1 volta |
| Trovata extra | bug di compatibilità *fuori-feature* | — |

**Conclusione di Om Mishra:** a parità di efficienza token, la differenza è *dove* i token vengono spesi — agent-skills in **validazione larga** (7 vs 5 passaggi, ne colse una fuori-feature), Superpowers in **ragionamento architetturale iniziale**. Caveat dell'autore: singolo task di un singolo sviluppatore, non benchmark.

Osservazione chiave (valida per tutti i framework): *"the real cost in AI-assisted development isn't the model — it's the documents you feed into it"*; pratica consigliata **separare pianificazione (modello reasoning costoso, es. Opus) da implementazione (modello economico, es. Sonnet su 250k)** — approccio condiviso sia da GSD (subagent specializzati) sia da Om Mishra.

### 7.3 Figure di token documentate dai framework stessi

**GSD Core (il più trasparente sul costo token):**
- Skill listing: **~120 token** per i 6 namespace-router vs **~2.150 token** per un listing "piatto" di 86 skill → i router esistono *proprio* per abbattere il costo di listing. (fonte: `docs/COMMANDS.md`)
- Ogni esecutore/researcher/planner parte con **finestra fresh da 200k token** caricata solo di ciò che serve. (fonte: `docs/explanation/context-engineering.md`)
- Segnali `effort:` nel frontmatter: `max` per skill orchestratori pesanti (`plan-phase`, `execute-phase`, `autonomous`), `low` per quick-status (`progress`, `stats`) → budget token esplicito per skill.
- Hook di lifecycle (`PreCompact`, `Stop`, `SubagentStop`) che **misurano il consumo** di contesto e avvisano prima dell'esaurimento: *"the measurement is as close to authoritative as possible"*.
- **Onestà documentata sui trade-off:** *"The phase loop introduces real friction… takes more elapsed time"* e *"Spawning multiple subagents with fresh context is slower than a single in-context edit"* — la doc ammette overhead e latenza.

**agent-skills:**
- **Progressive disclosure:** il `SKILL.md` è solo il punto d'ingresso; le reference si caricano solo quando servono → *"keeping token usage minimal"*.
- Eval a 3 tier con costo dichiarato: Tier 1 (strutturale) e Tier 2 (trigger/routing) **Free** (CI, zero token); solo Tier 3 (behavioral) **spende token**. (fonte: `evals/README.md`)

**Matt Pocock:**
- Rationale documentato di risparmio: il *linguaggio condiviso* (`CONTEXT.md`/ubiquitous language) fa sì che l'agente *"spenda meno token di pensiero, perché ha accesso a un linguaggio più conciso"*.
- Skill **model-invoked** caricate solo al bisogno; split user/model-invoked limita ciò che entra in contesto.

**gstack / Superpowers:** nessuna figura di token pubblicata (solo fatti strutturali inferibili, §7.5).

### 7.4 Overhead fisso per-sessione — misurato in questa analisi

Byte dei file di istruzione (`curl … | wc -c`, esatti) → token stimati. È ciò che entra nel contesto **sempre** (CLAUDE.md/AGENTS.md) o **all'attivazione** della skill/meta-skill:

| File di istruzione | Byte | ~Token | Quando entra in contesto |
|---|---:|---:|---|
| **Karpathy** `CLAUDE.md` (4 regole) | 2.357 | ~0,6k | ogni sessione (se unito al tuo CLAUDE.md) |
| **Matt Pocock** `CLAUDE.md` | 2.588 | ~0,6k | ogni sessione |
| **agent-skills** `CLAUDE.md` | 3.681 | ~0,9k | ogni sessione |
| **gstack** `ETHOS.md` (Boil the Ocean, ecc.) | 7.892 | ~2,0k | **iniettato nel preambolo di OGNI skill** (per-skill) |
| **Superpowers** `CLAUDE.md` | 8.852 | ~2,2k | ogni sessione (bootstrap) |
| **agent-skills** meta-skill `using-agent-skills` | 10.337 | ~2,6k | quando il router è attivo |
| **GSD** listing 6 namespace-router | — | ~0,1k | listing (vs ~2,1k del flat a 86 skill) |

> ⚠️ Caveat: il `CONTEXT.md` del *repo* GSD pesa 229 KB, ma è il **glossario interno del repo GSD stesso** (descrive i suoi moduli di codice), **non** un costo per-sessione dell'utente. Il `CONTEXT.md` di un *tuo* progetto GSD è piccolo. Non va contato come overhead utente.

**Lettura:** l'overhead fisso è nell'ordine delle **poche migliaia di token** per sessione — **trascurabile rispetto a una finestra da 200k–250k**. Il vero discriminante non è l'overhead fisso, ma il **costo variabile per task** (§7.5).

### 7.5 Modello di costo strutturale (dove vanno davvero i token)

| Componente di costo | gstack | agent-skills | GSD | Superpowers | Matt Pocock |
|---|---|---|---|---|---|
| **Overhead fisso/sessione** | medio (ethos ~2k/skill) | basso (~0,9k + meta ~2,6k) | basso (listing ~0,1k) | medio (~2,2k) | basso (~0,6k) |
| **Costo variabile/task** | basso–medio (in-sessione) | basso (in-sessione) | **alto** (N subagent fresh 200k + round-trip) | **alto** (subagent + worktree + review 2-stadi) | basso (in-sessione) |
| **Rot-risk su task lunghi** | medio | medio | **basso** (fresh-context) | **basso** (fresh-context) | medio |
| **Costo della qualità** | medio (QA browser → screenshot/output) | medio-alto (7 passaggi validazione) | alto (verify + gate) | medio-alto (review 2-stadi) | medio (grilling) |
| **Costo multi-modello** | **sì** (`/codex` ≈ raddoppia il costo del passo; routing Sonnet/Opus) | no | no | no | no |

**Sintesi del modello:**
- **Fisso vs variabile:** overhead fisso = poche migliaia di token (trascurabile); costo variabile = dominante, **cresce con subagent + verifica**.
- **Subagent = più token totali ma meno rot:** GSD e Superpowers spendono *di più* per fase (più finestre fresh + round-trip), ma evitano il degrado che su task lunghi costa *rietich*. Su task piccoli è overkill (per questo esistono `/gsd-quick`, `/gsd-fast`).
- **Costo della qualità = investimento:** più passaggi di validazione = più token *ora*, meno rework *dopo* (agent-skills 7 vs Superpowers 5; agent-skills colse un bug in più). Per un capstone "verificabile", pagarli conviene.
- **Multi-modello = moltiplicatore:** gstack `/codex` fa girare un secondo modello → ~**2× il costo** di quel passo di review (ma dà secondo parere indipendente). Il routing gstack Sonnet(azioni)/Opus(analisi) è invece un **lever di risparmio**.

### 7.6 Implicazioni per il capstone (e cosa NON aspettarsi)

- **Baseline quasi gratuita:** regole Karpathy (~0,6k token/sessione) — trascurabile, sempre conveniente.
- **Skill layer a basso overhead:** Matt Pocock o agent-skills (componibile, progressive disclosure) — overhead minimo, costo dominato dal task stesso.
- **Token-intensivi (giustificati dalla complessità):** GSD e Superpowers — paghi subagent + verifica; **overkill per task piccoli** → usare primitive leggere (`/gsd-quick`) quando il task sta in un prompt breve.
- **gstack:** variabile — economico per skill semplici, **costoso per QA browser** (screenshot/output tool gonfiano il contesto) e per `/codex` (secondo modello).
- **Lever universali di risparmio:** (1) separare pianificazione (modello costoso) da implementazione (modello economico); (2) scegliere l'altitudine giusta per task (quick vs full loop); (3) progressive disclosure (caricare reference solo al bisogno).

**Cosa NON fare / NON aspettarsi:**
- ❌ Non esiste un numero "X token per feature" valido per tutti e cinque: dipende da task, modello, finestra, verbosità.
- ❌ Non usare le ★ GitHub come proxy del consumo.
- ❌ Non confrontare il costo di un task col loop GSD completo con uno "in-sessione" senza contare il rework/rot che il loop previene.

---

## 8. Sintesi visiva — matrice di decisione (C1–C7)

| Criterio (capstone) | Vincitore | Perché |
|---|---|---|
| C1 Insegnare best-practice | **agent-skills ≈ Matt Pocock** | ampiezza+anti-razionalizzazione / profondità architetturale (deep modules, libri canonici) |
| C2 Output concreto operativo | **gstack** | browser reale, QA, design shippabile, deploy |
| C3 Risultato verificabile/ispezionabile | **GSD** | artefatti `.planning/`, gate fail-closed |
| C4 Enforcement best-practice | **GSD** | gate strutturale su stato |
| C5 Semplicità d'adozione in lab | **agent-skills = Matt = Karpathy** | zero dipendenze, cross-IDE |
| C6 Disciplina incrementale | **Karpathy + agent-skills/Matt/GSD/Superpowers** | tutti tranne gstack ("boil the ocean") |
| C7 Costo token (overhead fisso) | **Karpathy ≈ Matt** | ~0,6k token/sessione; trascurabile vs finestra 200k–250k |
| — Autonomia / sprint lunghi | **Superpowers** | subagent + worktree + review a due stadi |
| — Base principi universale | **Karpathy** | `CLAUDE.md`, zero collisioni, sempre |
| — Efficienza token documentata | **GSD** (trasparenza) + **agent-skills = Superpowers** (Om Mishra) | GSD pubblica figure; i due a parità in test controllato |
| — Zero collisioni di co-installazione | **GSD** (sempre `/gsd-*`) | — |

---

## 9. Riferimenti

- **gstack** — https://github.com/garrytan/gstack · `ETHOS.md`, `ARCHITECTURE.md`, `docs/skills.md` · `git clone … ~/.claude/skills/gstack && ./setup` (`--prefix` in co-installazione)
- **agent-skills** — https://github.com/addyosmani/agent-skills · `docs/comparison.md`, `docs/skill-anatomy.md` · `/plugin marketplace add …` + `/plugin install`, o `npx skills add addyosmani/agent-skills`
- **GSD Core** — https://github.com/open-gsd/gsd-core · https://opengsd.net · `docs/explanation/the-phase-loop.md`, `docs/explanation/context-engineering.md`, `docs/COMMANDS.md` · `npx @opengsd/gsd-core@latest`
- **Superpowers** — https://github.com/obra/superpowers · `/plugin install superpowers@claude-plugins-official` (marketplace Anthropic) o `obra/superpowers-marketplace`
- **Matt Pocock's skills** — https://github.com/mattpocock/skills · `npx skills@latest add mattpocock/skills` + `/setup-matt-pocock-skills`
- **Karpathy's AI coding rules** — https://github.com/forrestchang/andrej-karpathy-skills · blog: https://www.aibuilderclub.com/blog/karpathy-claude-md-rules · `CLAUDE.md` (4 regole) da unire al proprio file di istruzioni
- Confronto esterno citato: *Superpowers vs Agent-Skills* (Om Mishra) — https://www.linkedin.com/pulse/superpowers-vs-agent-skills-faster-shipping-safer-reasoning-om-mishra-dzakf

---

*Documento generato il 7 luglio 2026 (v3 — aggiunta della sezione §7 "Costo in token" con dati oggettivi e del criterio C7) per valutare framework di metodologia/skill per AI coding agent in contesto capstone scolastico (Periti Informatici). Dati ricavati dai README, dalla documentazione, dagli alberi dei repository citati, dall'esperimento Om Mishra e da misurazioni dirette dei file di istruzione (fetch del 2026-07-07). Indicatori di valutazione C1–C7.*
