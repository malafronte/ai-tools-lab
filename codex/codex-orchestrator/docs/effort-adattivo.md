# Effort adattivo

L'effort adattivo è il meccanismo con cui l'orchestratore decide, per ogni unità di lavoro delegata, quale modello e quale livello di ragionamento usare per iniziare, e come salire quando il worker non riesce. È il cuore del profilo **Adaptive**, quello attivo di default.

## 1. Il punteggio di una unità

La [guida ai livelli L0–L7](../examples/README.md#che-cosa-significano-i-livelli-da-l0-a-l7) mostra esempi concreti e il confronto tra setup. La [skill del supervisore](../plugins/codex-orchestrator/skills/orchestrate/SKILL.md#come-stimare-il-livello-di-una-task-unit) usa gli stessi criteri.

Prima di delegare, il supervisore valuta l'unità su tre assi e passa i tre valori a `start`.

| Asse | Intervallo | Significato |
| --- | --- | --- |
| Complessità | 0–3 | `trivial` (0) meccanica, `simple` (1) locale, `moderate` (2) coinvolge più componenti, `complex` (3) progetto articolato |
| Rischio | 0–2 | `public` (0) pubblica e reversibile, `private` (1) interna o con possibili regressioni, `sensitive` (2) sicurezza, perdita di dati, operazioni critiche |
| Incertezza | 0–2 | `low` (0) riproducibile, `medium` (1) ipotesi da validare, `high` (2) evidenze in conflitto |

Il motore calcola `score = complessità + rischio + incertezza`, con un massimo di 7, e impone almeno 4 quando il rischio è 2. Il punteggio resta nello storico. La partenza automatica è limitata a 5 anche con apprendimento attivo. I livelli 6 e 7 richiedono difficoltà verificate o una richiesta esplicita con --level=6 o --level=7. Vedi [strategia e AGENTS.md](../STRATEGIA.md). La scelta viene ripetuta per ogni unità indipendente, perché due parti dello stesso compito possono avere bisogni opposti.

```powershell
cxo plan develop moderate public medium refactor     # score 3
cxo plan review complex sensitive high               # score 7, partenza 5
cxo plan test trivial sensitive low                 # score 4 (rischio 2)
```

[Numeri ed etichette di plan e start](../PIANO.md)

## 2. Gli otto livelli

| Livello | Modello | Effort | Costo relativo | Alternativa esterna predefinita |
| ---: | --- | --- | ---: | --- |
| 0 | GPT-6 Luna | low | 1 | `deepseek/deepseek-v4.1-flash` |
| 1 | GPT-6 Luna | medium | 2 | — |
| 2 | GPT-6.2 Sol | medium | 3 | `zai-coding/glm-5.3` (high) |
| 3 | GPT-6.2 Sol | high | 4 | — |
| 4 | GPT-6.2 Sol | xhigh | 5 | — |
| 5 | GPT-6.3 Astra | medium | 6 | — |
| 6 | GPT-6.3 Astra | high | 7 | — |
| 7 | GPT-6.3 Astra | xhigh | 8 | — |

GPT-6.3 Astra con effort `max` è escluso per scelta: in Adaptive il motore rifiuta qualsiasi voce Astra sopra `xhigh`, anche negli override. La colonna del costo è un peso relativo usato dall'algoritmo di apprendimento, non un prezzo: la CLI non legge le fatture. Il motore può scegliere un modello esterno autorizzato a rischio 0 e, se il setup lo consente, anche a rischio 1 (vedi [Provider esterni](provider-esterni.md)).

## 3. Le rotte e l'escalation

Per ogni unità il motore costruisce una lista ordinata di **rotte**, cioè coppie `{model, effort}`. La prima rotta è il tentativo iniziale; le successive sono i gradini a cui il supervisore ricorre quando il worker fallisce o chiede aiuto per la seconda volta. Le rotte partono dal livello scelto e salgono fino al livello 7, senza ripetere due volte la stessa coppia.

Con i valori predefiniti e soli modelli OpenAI:

| Comando | Livello iniziale | Rotte |
| --- | ---: | --- |
| `start explore trivial public low` | 0 | Luna low → Astra medium → Astra high → Astra xhigh |
| `start debug simple public medium` | 2 | Sol medium → Astra medium → Astra high → Astra xhigh |
| `start docs moderate public medium presentations` | 3 | Sol high → Astra medium → Astra high → Astra xhigh |
| `start debug complex sensitive low` | 5 | Astra medium → Astra high → Astra xhigh |
| `start review complex sensitive high` | 5 | Astra medium → Astra high → Astra xhigh |
| `start review complex sensitive high --level=7` | 7 | Astra xhigh |

[Numeri ed etichette di plan e start](../PIANO.md)

Con Solo OpenAI di fabbrica sono disponibili due assegnazioni. Da L0–L4 si passa direttamente ad Astra medium, mentre da L5 si può passare ad Astra high. Le rotte ulteriori richiedono un budget sufficiente. Una revisione parte da L5 salvo richiesta esplicita superiore. Un nuovo effort richiede sempre un nuovo worker: il motore non cambia l'effort di un worker già attivo. Il dettaglio di eventi e azioni è in [Supervisione e agent loop](supervisione.md).

Se l'apprendimento ha scelto un livello inferiore a quello teorico (vedi sotto), le rotte mettono prima la coppia del livello scelto e poi tornano direttamente al livello teorico: una scorciatoia che fallisce non costa un secondo gradino intermedio.

## 4. I tre profili fissi

Economy, Balanced e Performance usano una tabella fissa per ruolo. Il punteggio viene comunque calcolato e registrato (alimenta le statistiche), ma la scelta iniziale dipende solo dal ruolo. Con i soli modelli OpenAI l'unità ha una sola rotta e, quando fallisce, il supervisore corregge o subentra senza cambiare modello. Se un provider esterno è autorizzato, a rischio 0 entra davanti al modello OpenAI e il motore può passare a quest'ultimo se l'esterno non è disponibile o fallisce.

| Ruolo | Economy | Balanced | Performance |
| --- | --- | --- | --- |
| `explore` | Luna low | Luna low | Sol medium |
| `develop` | Luna low | Luna high | Sol high |
| `test` | Luna low | Luna medium | Sol high |
| `debug` | Luna high | Sol high | Astra xhigh |
| `review` | Sol medium | Astra high | Astra xhigh |
| `docs` | Luna low | Luna low | Sol medium |
| Supervisore (launcher) | Sol medium | Astra high | Astra xhigh |
| Worker simultanei | 2 | 4 | 6 |

Il significato dei ruoli:

| Ruolo | Responsabilità |
| --- | --- |
| `explore` | Esplorazione e analisi del codice in sola lettura |
| `develop` | Implementazione, modifiche, produzione di artefatti |
| `test` | Scrittura ed esecuzione di test |
| `debug` | Diagnosi e correzione di errori |
| `review` | Revisione di codice o di prodotti |
| `docs` | Testi, documentazione, documenti impaginati |

Nell'app e nelle chat aperte normalmente il supervisore è il modello della chat: il profilo lo esprime con `supervisor: "follow-chat"`, mentre `recommendedSupervisor` è soltanto informativo. Il launcher CLI (`start.ps1` o `start.mjs`) imposta il supervisore della tabella e il limite di worker simultanei. I limiti dell'host prevalgono sempre su `parallel`.

## 5. Come assegnare i punteggi

La skill `$orchestrate` chiede al supervisore di:

- rivalutare i tre assi per ogni unità indipendente, invece di ereditare il punteggio dal compito complessivo;
- non alterare il punteggio per forzare un modello;
- mantenere criteri coerenti tra task simili, perché le statistiche confrontano solo task con lo stesso punteggio, ruolo, categoria e rischio;
- usare rischio almeno 1 per codice interno ordinario. Con maxExternalRisk pari a 1 il provider autorizzato può riceverlo. Per materiale sensibile o incerto usa `--sensitive` dopo aver verificato i [provider attendibili](../PROVIDER.md#provider-attendibili).

Il ruolo indica la responsabilità, la categoria la specializzazione del prodotto (per esempio `develop` con `video` per un montaggio, `review` con `video` per la sua verifica). L'elenco completo delle categorie è in [Configurazione](configurazione.md#6-categorie).

## 6. Personalizzare i livelli

Ogni livello di Adaptive è sovrascrivibile a livello globale o di progetto. Gli indici vanno da 0 a 7.

```powershell
cxo set project profiles.Adaptive.levels.1.effort high
cxo set project profiles.Adaptive.levels.2.cost 2.5
cxo set project profiles.Adaptive.levels.3.model gpt-6.2-astra
cxo set global profiles.Performance.roles.test.effort xhigh
cxo set global profiles.Balanced.parallel 2
```

[Significato degli altri parametri numerici](../PIANO.md#altri-numeri-della-cli)

Vincoli verificati dal motore:

- il modello dev'essere un ID OpenAI presente nel catalogo effettivo (integrato oppure aggiunto con `model add`), con un effort ammesso per quel modello;
- in Adaptive ogni voce GPT-6.3 Astra, supervisore incluso, deve stare tra `low` e `xhigh`;
- `parallel` tra 1 e 12; i costi dei livelli non negativi;
- un override a sei livelli viene esteso automaticamente a otto posizioni e l'eventuale Astra `max` al livello 5 viene rimosso, senza modificare i file su disco.

Il catalogo effettivo con gli effort ammessi per ciascun modello è consultabile con `cxo doctor` ed è descritto in [Provider esterni](provider-esterni.md#3-catalogo-dei-modelli). Per registrare un nuovo ID OpenAI o un modello esterno usa `cxo model add`; per sostituire un modello non più disponibile usa `cxo check` e `cxo swap`.

## 7. Dal punteggio alla scelta: apprendimento

Il punteggio è il punto di partenza. Con `learning.enabled` attivo, il motore confronta per lo stesso ruolo e categoria le statistiche del livello teorico, dei livelli inferiori (solo a rischio 0) e di quello immediatamente superiore, e può scegliere un livello diverso quando i dati sono sufficienti. Il meccanismo, le soglie e un esempio numerico sono in [Apprendimento e statistiche](apprendimento.md). Il punteggio registrato resta comunque quello teorico, così che le statistiche restino confrontabili.

Quando la scelta cambia, il supervisore deve spiegarlo indicando la fonte dei dati (`project`, `global` o `global_nearby`), il numero di campioni e la stima di autonomia. Se i dati non bastano, il motore mantiene il livello teorico salvo esplorazione autorizzata. Vedi la [guida operativa](../README.md).

## 8. Effort nella review automatica

[Automatic Review Loop](automatic-review-loop.md) applica l’effort AI singoli difetti, non al round. Per ogni finding ancora aperto il motore parte dalla rotta di base dell’unità compatibile con il ruolo. Solo un ticket con esito `unresolved` o `reopened` e una prova fallita attribuibile può ricevere la rotta ammessa successiva. La decisione registra `findingId`, `fixAttemptId`, versione, livello di partenza, livello scelto e motivo.

Un difetto `first_seen`, `late_missed`, `new_evidence` o `introduced` parte dalla base. Un errore attribuito a più ticket non promuove l’intero gruppo. Se `advance()` ha già promosso per lo stesso incidente H1/H2, il collegamento viene registrato ma l’effort non viene aumentato due volte. Un nuovo livello richiede un worker compatibile nuovo. Se il ticket resta irrisolto per due round consecutivi, il supervisore richiede una diagnosi architetturale e può autorizzare al massimo un tentativo con approccio diverso, se resta capacità.

Le priorità distinguono `P0` (danno grave o perdita di dati), `P1` (errore funzionale centrale), `P2` (difetto circoscritto) e `P3` (rifinitura). P0 è sempre bloccante, P1 e P2 lo sono di default. Le classificazioni operative e tardive sono descritte nella [guida Automatic Review Loop](automatic-review-loop.md#priorità-classificazione-ed-effort). Un `late_missed` conferma una lacuna della review, un `new_evidence` non penalizza retroattivamente e un `duplicate` non consuma un secondo intervento.

In `reviewLoop.mode: adaptive` si preferisce l’effort successivo dello stesso modello quando è autorizzato e disponibile nella sessione. Altrimenti si usa una rotta di recupero configurata. Non si inventano fallback e non si cambia il profilo globale. Il primo avvio automatico resta al massimo L5. L6 e L7 richiedono difficoltà dimostrata sul ticket o richiesta esplicita con motivazione. Se le alternative si esauriscono, il ciclo si sospende o passa al supervisore. Nei profili fissi e in `reviewLoop.mode: fixed` ruolo ed effort restano quelli configurati.

Con **Flash First API diretta**, `flashWorkersOnly` impone DeepSeek Flash a tutti i ruoli worker. I livelli L3–L7 usano Flash `max`, L0–L2 usano low o high secondo la scala. La review usa Flash `max` a L4 e `flashReviewLimit: 2` riduce la campagna a due round. Il supervisore `follow-chat` (il modello della chat) coordina e non sostituisce Flash. Se Flash non è autorizzato, disponibile o ammesso dal rischio, la delega si ferma. Con **Solo OpenAI**, **External Only** e **Hybrid** valgono le rispettive rotte autorizzate, anche per test, revisore, correzioni e sostituti. Per la configurazione e i comandi consulta [Automatic Review Loop](automatic-review-loop.md) e [Provider esterni](provider-esterni.md#provider-e-automatic-review-loop).
