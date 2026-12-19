# Effort adattivo

L'effort adattivo è il meccanismo con cui l'orchestratore decide, per ogni unità di lavoro delegata, quale modello e quale livello di ragionamento usare per iniziare, e come salire quando il worker non riesce. È il cuore del profilo **Adaptive**, quello attivo di default.

## 1. Il punteggio di una unità

Prima di delegare, il supervisore valuta l'unità su tre assi e passa i tre valori a `start`.

| Asse | Intervallo | Significato |
| --- | --- | --- |
| Complessità | 0–3 | 0 meccanica, 1 locale, 2 coinvolge più componenti, 3 progetto articolato |
| Rischio | 0–2 | 0 pubblica e reversibile, 1 interna o con possibili regressioni, 2 sicurezza, perdita di dati, operazioni critiche |
| Incertezza | 0–2 | 0 riproducibile, 1 ipotesi da validare, 2 evidenze in conflitto |

Il motore calcola `score = complessità + rischio + incertezza`, con un massimo di 7, e impone almeno 4 quando il rischio è 2. Il punteggio resta nello storico. La partenza automatica è limitata a 5 anche con apprendimento attivo. I livelli 6 e 7 richiedono difficoltà verificate o una richiesta esplicita con --level=6 o --level=7. Vedi [strategia e AGENTS.md](../STRATEGIA.md). La scelta viene ripetuta per ogni unità indipendente, perché due parti dello stesso compito possono avere bisogni opposti.

```powershell
node $cli plan develop 2 0 1 refactor     # score 3
node $cli plan review 3 2 2               # score 7, partenza 5
node $cli plan test 0 2 0                 # score 4 (rischio 2)
```

## 2. Gli otto livelli

| Livello | Modello | Effort | Costo relativo | Alternativa esterna predefinita |
| ---: | --- | --- | ---: | --- |
| 0 | GPT-6 Luna | low | 1 | `deepseek/deepseek-v4.1-flash` |
| 1 | GPT-6 Luna | medium | 2 | — |
| 2 | GPT-6 Luna | high | 3 | `zai-coding/glm-5.3` |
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
| `start explore 0 0 0` | 0 | Luna low → Luna medium → Luna high → Sol high → Sol xhigh → Astra medium → Astra high → Astra xhigh |
| `start debug 1 0 1` | 2 | Luna high → Sol high → Sol xhigh → Astra medium → Astra high → Astra xhigh |
| `start docs 2 0 1 presentations` | 3 | Sol high → Sol xhigh → Astra medium → Astra high → Astra xhigh |
| `start debug 3 2 0` | 5 | Astra medium → Astra high → Astra xhigh |
| `start review 3 2 2` | 7 | Astra medium → Astra high → Astra xhigh |
| `start review 3 2 2 --level=7` | 7 | Astra xhigh |

Una verifica fallita porta alla rotta successiva: un task con punteggio 5 parte su Astra medium, una verifica fallita passa ad Astra high, una seconda ad Astra xhigh. Dopo due correzioni inefficaci il supervisore subentra direttamente (`takeover`). Un nuovo effort richiede sempre un nuovo worker: il motore non cambia l'effort di un worker già attivo. Il dettaglio di eventi e azioni è in [Supervisione e agent loop](supervisione.md).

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

Nell'app e nelle chat aperte normalmente il supervisore è il modello della chat. Il launcher CLI (`start.ps1` o `start.mjs`) imposta il supervisore della tabella e il limite di worker simultanei. I limiti dell'host prevalgono sempre su `parallel`.

## 5. Come assegnare i punteggi

La skill `$orchestrate` chiede al supervisore di:

- rivalutare i tre assi per ogni unità indipendente, invece di ereditare il punteggio dal compito complessivo;
- non alterare il punteggio per forzare un modello;
- mantenere criteri coerenti tra task simili, perché le statistiche confrontano solo task con lo stesso punteggio, ruolo, categoria e rischio;
- usare rischio almeno 1 per codice interno ordinario. Con maxExternalRisk pari a 1 il provider autorizzato può riceverlo. Per materiale sensibile o incerto usa --sensitive e non delegare all’esterno.

Il ruolo indica la responsabilità, la categoria la specializzazione del prodotto (per esempio `develop` con `video` per un montaggio, `review` con `video` per la sua verifica). L'elenco completo delle categorie è in [Configurazione](configurazione.md#categorie).

## 6. Personalizzare i livelli

Ogni livello di Adaptive è sovrascrivibile a livello globale o di progetto. Gli indici vanno da 0 a 7.

```powershell
node $cli set project profiles.Adaptive.levels.1.effort high
node $cli set project profiles.Adaptive.levels.2.cost 2.5
node $cli set project profiles.Adaptive.levels.3.model gpt-6.2-astra
node $cli set global profiles.Performance.roles.test.effort xhigh
node $cli set global profiles.Balanced.parallel 2
```

Vincoli verificati dal motore:

- il modello dev'essere un ID OpenAI presente nel catalogo effettivo (integrato oppure aggiunto con `model add`), con un effort ammesso per quel modello;
- in Adaptive ogni voce GPT-6.3 Astra, supervisore incluso, deve stare tra `low` e `xhigh`;
- `parallel` tra 1 e 12; i costi dei livelli non negativi;
- un override scritto con la versione 1.0 (sei livelli) viene esteso automaticamente a otto posizioni e l'eventuale Astra `max` al livello 5 viene rimosso, senza modificare i file su disco.

Il catalogo effettivo con gli effort ammessi per ciascun modello è consultabile con `node $cli doctor` ed è descritto in [Provider esterni](provider-esterni.md#3-catalogo-dei-modelli). Per registrare un nuovo ID OpenAI o un modello esterno usa `node $cli model add`; per sostituire un modello non più disponibile usa `node $cli check` e `node $cli swap`.

## 7. Dal punteggio alla scelta: apprendimento

Il punteggio è il punto di partenza. Con `learning.enabled` attivo, il motore confronta per lo stesso ruolo e categoria le statistiche del livello teorico, dei livelli inferiori (solo a rischio 0) e di quello immediatamente superiore, e può scegliere un livello diverso quando i dati sono sufficienti. Il meccanismo, le soglie e un esempio numerico sono in [Apprendimento e statistiche](apprendimento.md). Il punteggio registrato resta comunque quello teorico, così che le statistiche restino confrontabili.

Quando la scelta cambia, il supervisore deve spiegarlo indicando la fonte dei dati (`project`, `global` o `global_nearby`), il numero di campioni e la stima di autonomia. Se i dati non bastano, il motore mantiene il livello teorico salvo esplorazione autorizzata. Vedi la [guida operativa](../README.md).
