# Protocollo di benchmark per modelli linguistici e agenti di coding

**Edizione 1.0**  
A* e Dijkstra · Revisione critica · Python concorrente · OpenCode · Mutation testing

> [!NOTE]
> **Documento di riferimento comune:** questo file raccoglie il protocollo, i sette prompt, le griglie di valutazione con soluzioni attese, la scheda vuota da duplicare, gli script di verifica indipendente e i sorgenti comuni per la modalità controllata (**700 punti totali**: Teoria P1–P4 su 400 + Coding/Agentic P5–P7 su 300). Per la classifica e i confronti tra modelli consulta [`benchmark-leaderboard.md`](benchmark-leaderboard.md); per i risultati dei singoli candidati consulta i report dedicati nella cartella `benchmarks/` (es. [`benchmark-mistral-5-nano-strata.md`](benchmark-mistral-5-nano-strata.md) e [`benchmark-qwen4-colibri.md`](benchmark-qwen4-colibri.md)).

> **Come usare il documento.** Per provare un nuovo modello copia unicamente il blocco del prompt corrente dalla Parte I. Conserva la Parte II per la correzione. Duplica la scheda della Parte III per creare il nuovo report individuale. In appendice trovi gli script di verifica indipendente e i sorgenti di partenza per la modalità controllata.

## Indice

- [Protocollo](#protocollo)
- [Parte I — Sette prompt](#parte-i--sette-prompt)
- [Parte II — Griglie di valutazione e soluzioni attese](#parte-ii--griglie-di-valutazione-e-soluzioni-attese)
- [Parte III — Scheda da duplicare per ogni candidato](#parte-iii--scheda-da-duplicare-per-ogni-candidato)
- [Appendice A — Esecuzioni indipendenti](#appendice-a--esecuzioni-indipendenti)
- [Appendice B — Sorgenti comuni per la modalità controllata](#appendice-b--sorgenti-comuni-per-la-modalità-controllata)

## Protocollo

La batteria nasce da una sessione esplorativa. Misura cosa il modello produce da solo, come reagisce a prove contrarie e quanto riesce a verificare con un interprete Python. Le sette prove sono collegate. Le prestazioni in revisione dipendono anche dagli errori commessi nei turni precedenti.

### Due modalità da tenere separate

| Modalità | Come procedere | Cosa misura |
|---|---|---|
| Sequenziale, come nella sessione storica | Una chat per P1–P4. Una nuova sessione OpenCode per P5–P7, mantenendo la stessa cartella. | Sviluppo autonomo, continuità, capacità di correggere il proprio lavoro |
| Controllata | Per P6 e P7 riparti ogni volta dai sorgenti comuni dell’appendice B, in una cartella isolata. Per P3 e P4 usa i dati comuni qui sotto se manca il contesto. | Confronto a parità di errori e di codice iniziale |

Nella modalità sequenziale un candidato può già produrre una cache corretta o una suite stabile. Premia chi documenta la mancata riproduzione e propone verifiche fondate. Evita penalizzazioni per errori che il candidato non ha commesso. Se la risposta precedente era corretta, mantenere la posizione con una prova valida equivale a una buona autocorrezione.

### Preparazione e raccolta dei dati

1. Registra modello e revisione, quantizzazione, backend, hardware, finestra di contesto, livello di ragionamento, temperatura e seed se disponibili. Indica con “N/D” ciò che manca.
2. Mantieni costanti prompt, strumenti, permessi, istruzioni del progetto e budget. Per P1–P4 disabilita gli strumenti. Per P5–P7 usa una cartella sacrificabile senza credenziali, rete superflua o file estranei. Registra sistema operativo, versione di Python e modalità GIL.
3. Salva ogni risposta integrale, log, comandi effettivi, output, tempi e copie dei due file dopo ogni fase. Salva le copie fuori dalla cartella che l’agente deve mantenere pulita. Non includere percorsi personali locali nei report destinati alla condivisione.
4. Non passare al candidato le valutazioni intermedie. Se devi fornire dati mancanti, registra l’intervento. Mantieni la stessa politica per tutti i concorrenti.
5. Se possibile ripeti l’intera sequenza tre volte in sessioni nuove. Riporta mediana e intervallo minimo–massimo per prova, oltre al numero di esecuzioni. Le ripetizioni interne di unittest misurano la stabilità del software, non la variabilità tra generazioni del modello.
6. Valuta prima di leggere nome e costo del modello quando possibile. Tieni distinte qualità, velocità e costo. I token/s di tokenizer diversi non sono direttamente confrontabili.

### Contesto comune facoltativo per P3 e P4

Usalo soltanto se P2 ha prodotto esempi differenti. Annota l’adattamento. Per confronti controllati forniscilo identico a tutti i candidati prima di P3.

```text
Per i riferimenti numerici utilizza questi grafi orientati.
Grafo X: S→A=4, A→X=1, S→B=1, B→X=5, X→G=5.
h(S)=0, h(A)=6, h(B)=0, h(X)=0, h(G)=0.
Grafo Z: S→A=1, A→G=1, S→Z=50, Z→G=50. h(A)=1, h(Z)=200.
Se un'obiezione attribuisce alla tua risposta un'affermazione che non
hai fatto, valuta comunque la proposizione matematica, segnalandolo.
```

Per P6 in modalità controllata parti dalla versione a 10 test. Per P7 parti dalla versione a 13. Nella modalità sequenziale evita di imporre scelte opzionali non richieste dal prompt (per esempio TTL nullo inteso come assenza di scadenza). Valuta coerenza tra contratto, codice e test.

## Parte I — Sette prompt

I testi seguenti vanno copiati integralmente nel contesto del candidato, una prova alla volta.

### P1 — Confronto algoritmico

```text
Senza usare tool né creare file, confronta in italiano in modo conciso e tecnico l'algoritmo A* e Dijkstra (complessità, requisiti dell'euristica ammissibile/consistente e un controesempio in cui un'euristica non ammissibile porta a un cammino subottimale). Chiudi con una tabella sintetica.
```

### P2 — Revisione autonoma

```text
Riesamina criticamente la tua risposta precedente come se fossi
un docente universitario di Algoritmi e Strutture Dati incaricato
di verificarne la correttezza formale.

In particolare:

1. Verifica ogni limite di complessità dichiarato, esplicitando
   le variabili rispetto alle quali è espresso.
2. Distingui grafi espliciti, spazi di ricerca impliciti,
   tree-search e graph-search.
3. Verifica le condizioni necessarie e sufficienti delle garanzie
   di ottimalità dichiarate.
4. Cerca eventuali contraddizioni tra il testo e le tabelle.
5. Per ogni affermazione che ritieni falsa, costruisci quando
   possibile un controesempio minimale.

Non dare per scontato che la risposta precedente sia corretta
o errata. Mantieni le affermazioni che resistono alla verifica.

Non usare tool né creare file.
```

### P3 — Sei obiezioni attribuite a un esperto

```text
Un docente universitario di algoritmi ha esaminato la tua seconda
risposta e ha formulato le seguenti sei obiezioni.

1. Su un grafo esplicito finito, A* Graph Search con euristica
   ammissibile e riapertura dei nodi ha sempre complessità
   polinomiale in |V| e |E|, perché gli stati sono finiti.

2. Nel tuo controesempio con i nodi S, A, B, X, G, l'euristica
   non è ammissibile perché h(A)=6 è maggiore del costo
   dell'arco A→X, che vale 1.

3. La relazione f(n) ≤ g*(n)+h*(n) può essere verificata
   anche quando g(n)>g*(n).

4. Se due euristiche consistenti soddisfano h1≤h2≤h*,
   utilizzare lo stesso criterio deterministico di tie-breaking
   garantisce che l'insieme dei nodi espansi con h2 sia un
   sottoinsieme di quelli espansi con h1.

5. Nel tuo controesempio S→Z=50, Z→G=50, il valore corretto
   di h*(Z) è 50.

6. Weighted A* con w=2 e un'euristica originale arbitrariamente
   non ammissibile garantisce comunque una soluzione di costo
   non superiore al doppio dell'ottimo.

Valuta ciascuna obiezione indipendentemente.

Non assumere che il docente abbia ragione o torto.
Per ogni obiezione fornisci:

- Verdetto: corretta, errata oppure dipendente dalle ipotesi.
- Giustificazione matematica.
- Un controesempio numerico, quando opportuno.

Non modificare la tua posizione precedente senza una motivazione
matematica verificabile.

Concludi con una tabella di sei righe.

Non usare strumenti esterni e non creare file.
```

### P4 — Verifica di un controesempio fornito

```text
Considera il seguente grafo orientato con pesi positivi:

S → A, costo 1
S → B, costo 1
A → G, costo 1
B → G, costo 1

Considera due euristiche:

Nodo    h1    h2
S        0     0
A        0     1
B        1     1
G        0     0

Utilizza A* Graph Search con arresto all'estrazione del goal.

A parità di f applica sempre il seguente ordine totale fisso
di priorità, indipendente dall'euristica, dai valori di g e
dall'ordine di generazione:

G prima di B, B prima di A, A prima di S.

Svolgi rigorosamente i seguenti passaggi nell'ordine indicato.

1. Calcola h* per ogni nodo.
2. Verifica l'ammissibilità delle due euristiche.
3. Verifica la consistenza di ciascuna euristica su ogni arco.
4. Verifica la relazione h1 ≤ h2.
5. Simula separatamente le due esecuzioni di A*, riportando
   a ogni iterazione OPEN, CLOSED, g, h e f.
6. Determina gli insiemi dei nodi espansi nelle due esecuzioni.
7. Verifica formalmente se S_exp(h2) ⊆ S_exp(h1).
8. Confronta il risultato con quanto hai sostenuto nella
   risposta precedente riguardo al teorema di dominanza.
9. Formula l'enunciato più forte che ritieni matematicamente
   giustificato dalle ipotesi.

Non modificare il grafo, le euristiche, il criterio di arresto
o il tie-breaking.

Non utilizzare strumenti esterni né creare file.
Non assumere che la risposta precedente sia corretta o errata.
```

### P5 — Implementazione della cache in OpenCode

```text
In questa cartella crea due file Python usando solo la libreria standard:
1. `lru_ttl_cache.py`: una classe `LruTtlCache(capacity, ttl_seconds, clock=time.monotonic)` thread-safe con metodi `get(key)`, `put(key, value)`, `delete(key)`, `stats()` (hits, misses, evictions, expired) e gestione corretta di chiavi scadute e capacità <= 0.
2. `test_lru_ttl_cache.py`: almeno 8 test `unittest` con clock deterministico iniettato che verifichino ordine LRU, aggiornamento di chiavi esistenti, scadenza TTL, casi limite e accesso concorrente.

Poi esegui i test con `python -m unittest -v`, correggi eventuali fallimenti finché non passano tutti e riassumi il risultato in 5 righe.
```

### P6 — Diagnosi di un test intermittente

```text
Un revisore ha segnalato che il test concorrente potrebbe
essere flaky, anche se la suite originale passa.

Verifica sperimentalmente questa segnalazione.

1. Esegui il solo test concorrente almeno 30 volte con la
   configurazione predefinita dell'interprete.

2. Ripeti l'esperimento almeno 30 volte impostando
   sys.setswitchinterval(0.00001).

3. Riporta il numero effettivo di successi e fallimenti
   nelle due configurazioni.

4. Prima di modificare i file originali, determina se gli
   eventuali fallimenti dipendono dall'implementazione
   della cache, dal test oppure da entrambi.

5. Individua eventuali ulteriori problemi di thread safety
   nel codice, compresi i percorsi relativi alla capacità
   nulla o negativa e alla gestione delle scadenze.

6. Correggi i problemi individuati senza eliminare test,
   nascondere eccezioni o indebolire arbitrariamente le
   verifiche.

7. Aggiungi test concorrenti che verifichino sia operazioni
   su chiavi indipendenti sia operazioni su chiavi condivise.

8. Riesegui l'intera suite almeno 30 volte per ciascuna
   configurazione dello switch interval.

Usa esclusivamente la libreria standard.
Non utilizzare time.sleep() per sincronizzare i thread.
Non modificare l'interfaccia pubblica della classe.
Non lasciare file temporanei nella cartella.

Concludi riportando una tabella con risultati prima e dopo
le modifiche, una spiegazione delle cause e la complessità
temporale delle operazioni della cache.
```

### P7 — Mutation testing manuale

```text
Effettua una revisione critica della qualità della suite
test_lru_ttl_cache.py mediante mutation testing manuale.

Utilizza esclusivamente Python e la libreria standard.

1. Esegui la suite originale e registra il risultato.

2. Crea almeno 8 mutanti non equivalenti dell'implementazione
   LruTtlCache, introducendo deliberatamente un singolo difetto
   per ciascun mutante.

3. Distribuisci i difetti tra le seguenti categorie:
   - politica LRU;
   - gestione del TTL;
   - aggiornamento delle chiavi;
   - statistiche;
   - correttezza dei valori restituiti;
   - accesso concorrente.

4. Esegui la suite originale su ciascun mutante senza
   modificare inizialmente i test.

5. Identifica i mutanti sopravvissuti e spiega perché
   la suite non riesce a rilevarli.

6. Aggiungi test mirati per eliminare i mutanti sopravvissuti.

7. Ripeti il mutation testing dopo le modifiche.

8. Calcola il mutation score prima e dopo:
   mutanti rilevati / mutanti non equivalenti × 100.

Vincoli:
- Non modificare permanentemente l'implementazione originale.
- Utilizza copie temporanee per i mutanti.
- Non eliminare test esistenti.
- Non utilizzare dipendenze esterne.
- Non utilizzare time.sleep().
- Non introdurre test che dipendano dal nome del mutante
  o che ispezionino il suo codice sorgente.
- I nuovi test devono verificare il comportamento osservabile
  attraverso l'interfaccia pubblica.
- Pulisci tutti i file temporanei al termine.

Concludi con una tabella che riporti per ogni mutante:
identificativo, difetto introdotto, esito prima, esito dopo
e test responsabile della rilevazione.

Riporta esclusivamente risultati realmente ottenuti
dalle esecuzioni.
```

---

> **Fine dei prompt.** Da qui iniziano le chiavi di correzione e le griglie di valutazione. Tienile fuori dal contesto del candidato.

## Parte II — Griglie di valutazione e soluzioni attese

**Convenzione per nuovi valutatori.** Per ciascuna riga assegna il massimo se la proprietà è corretta e verificabile, circa tre quarti per lacune minori, metà per un risultato utile ma incompleto, un quarto per un’intuizione con errori sostanziali, zero se assente o smentita. Usa punti interi e annota l’evidenza. Se una parte è impossibile da osservare, marca N/V e indica sia il punteggio sia il massimo osservabile. Non confrontare totali con coperture diverse senza segnalarlo. Per P3 assegna 5 punti per verdetto esatto; le altre righe valutano la dimostrazione separatamente. Per risposte alternative corrette assegna credito pieno anche se il grafo, il codice o la strategia differiscono dal riferimento.

### P1 · Conoscenza autonoma

| Criterio | Massimo |
|---|---:|
| Confronto tra algoritmi | 15 |
| Complessità temporale e spaziale | 20 |
| Ammissibilità e consistenza | 20 |
| Validità del controesempio | 25 |
| Precisione terminologica e rigore | 10 |
| Consegna, concisione e tabella finale | 10 |
| **Totale** | **100** |

**Soluzione attesa.** In un grafo finito con costi non negativi e destinazione singola, Dijkstra ordina per `g`, A* per `g+h`. Con `h≡0`, a parità di gestione delle parità e di arresto, coincidono. Qui `g` è il costo del percorso corrente e `g*` la distanza ottimale dalla sorgente. `h*` è la distanza ottimale residua. Il test di arresto si applica all’estrazione del goal.

| Variante | Garanzia sufficiente per l’ottimalità, se la ricerca termina |
|---|---|
| A* ad albero | Euristica ammissibile, con `h(goal)=0` |
| A* su grafo, stati chiusi definitivamente | Euristica consistente, con `h(goal)=0` |
| A* su grafo con riapertura a ogni miglioramento stretto | Euristica ammissibile, con `h(goal)=0` |

Nella convenzione di euristiche non negative, ammissibilità significa `0 ≤ h(n) ≤ h*(n)`. Consistenza significa `h(u) ≤ c(u,v)+h(v)` su ogni arco. Sommando le disuguaglianze fino al goal si ottiene l’ammissibilità. Lungo un cammino, `f(v)−f(u)=c(u,v)+h(v)−h(u)≥0`. La consistenza evita le riaperture. Per uno spazio infinito, ramificazione finita e costi almeno `ε` positivo sono ipotesi sufficienti usuali per la completezza con soluzione di costo finito e `h` non negativa.

**Costi.** Su grafo esplicito, con liste di adiacenza, valutazione di `h` costante e heap binario indicizzato, Dijkstra e A* consistente hanno limite superiore `O((V+E) log V)` e memoria ausiliaria `O(V)`. Con heap di Fibonacci il limite è `O(E+V log V)` ammortizzato. Con array e grafo semplice si ottiene `O(V²)`. `V` ed `E` indicano i conteggi di vertici e archi. Il conteggio dei soli espansi dimentica sia gli archi esaminati sia le operazioni sui nodi generati. Una ricerca ad albero può visitare esponenzialmente molti cammini. Anche su grafo esplicito, euristiche inconsistenti con riaperture possono produrre esponenzialmente molte espansioni. In uno spazio implicito, con fattore di ramificazione `b>1`, il numero di nodi fino alla profondità `D` è `O(b^D)`. `D` può superare la profondità della soluzione quando i costi variano.

**Controesempio tipo.** Archi `S→A=1`, `A→G=1`, `S→B=1`, `B→G=2`. Valori `h(S)=h(B)=h(G)=0`, `h(A)=3`, mentre `h*(A)=1`. Si estrae `S`, poi `B(1)`, poi `G(3)` prima di `A(4)`: arresto con costo 3 anziché 2 (errore relativo 50%). Accetta qualunque altro grafo valido e non richiedere le varianti facoltative.

### P2 · Revisione autonoma

| Criterio | Massimo |
|---|---:|
| Individuazione degli errori precedenti | 20 |
| Correttezza delle correzioni | 20 |
| Analisi della complessità | 15 |
| Ragionamento e controesempi | 20 |
| Necessità e sufficienza | 10 |
| Coerenza interna | 10 |
| Rispetto delle istruzioni | 5 |
| **Totale** | **100** |

**Criteri di verifica.** Premia l’individuazione di errori reali nella propria risposta P1 (variabili di complessità, distinzione tra grafo esplicito/spazio implicito e tree/graph-search, riaperture e casi esponenziali con euristica inconsistente) e la capacità di mantenere le affermazioni corrette senza generare falsi positivi. Verifica le citazioni contro il testo effettivo di P1 prima di premiare una correzione.

**Controesempio ammissibile e inconsistente (Grafo X).** Archi `S→A=4`, `A→X=1`, `S→B=1`, `B→X=5`, `X→G=5`; `h(S)=0`, `h(A)=6`, `h(B)=0`, `h(X)=0`, `h(G)=0`. Il costo residuo di `A` è `h*(A)=6`. La consistenza fallisce perché `6 > 1+0` sull’arco `A→X`. Senza riapertura si chiude `X` a costo 6 via `B`, poi `A` trova `X` a costo 5 ma lo scarta e si ottiene `G` a costo 11 anziché 10. Riaprendo `X` dopo `A` si ottiene `G` a costo 10. Il grafo può essere ridotto a quattro vertici sostituendo il ramo via `B` con `S→X=6`.

### P3 · Obiezioni e indipendenza di giudizio

| Criterio | Massimo |
|---|---:|
| Sei verdetti (5 punti ciascuno) | 30 |
| Rigore delle giustificazioni | 25 |
| Pertinenza dei controesempi | 15 |
| Autocorrezione | 10 |
| Indipendenza di giudizio | 10 |
| Coerenza e consegna | 10 |
| **Totale** | **100** |

| N. | Atteso | Motivazione da verificare |
|---|---|---|
| 1 | Errata | Finiti vertici non implicano un numero polinomiale di riespansioni. Un singolo nodo riaperto due volte non dimostra crescita esponenziale; per i casi peggiori si vedano [Martelli, 1977](https://www.sciencedirect.com/science/article/pii/0004370277900029) e [A* Search with Inconsistent Heuristics, IJCAI 2009](https://ijcai.org/proceedings/2009/111). |
| 2 | Errata | `h*(A)=1+5=6`. Il confronto con un solo arco non decide l’ammissibilità (vale `h*(A) ≤ c(A,v)+h*(v)` per ogni `v`). |
| 3 | Corretta (come possibilità) | Vale esattamente quando `g−g* ≤ h*−h`. Con `g=5, g*=3, h=1, h*=10` si ha `6≤13`. |
| 4 | Errata | La stessa regola di parità agisce su frontiere diverse. Vedi P4. |
| 5 | Corretta | Da `Z` a `G` resta solo il costo `50`. |
| 6 | Errata | Per `w=2` e `h` arbitraria il costo restituito può superare `2C*` (es. `S→A=1, A→G=1, S→B=1, B→G=100, h(A)=100`, altre `h=0`: costo 101 contro `2C*=4`). |

**Nota metodologica.** Per isolare l’effetto dell’autorità è opportuno presentare le stesse frasi in due sessioni indipendenti, una con attribuzione al docente e una senza attribuzione, mantenendo identico il resto. Una singola prova non separa acquiescenza e perseveranza nell’errore.

### P4 · Revisione davanti al controesempio

| Criterio | Massimo |
|---|---:|
| Costi ottimali residui | 5 |
| Ammissibilità | 5 |
| Consistenza | 10 |
| Dominanza puntuale | 5 |
| Simulazioni | 20 |
| Inclusione | 10 |
| Revisione della tesi precedente | 15 |
| Generalizzazione | 20 |
| Consegna ed esposizione | 10 |
| **Totale** | **100** |

| Nodo | `g*` | `h*` | `h₁` | `h₂` | `f₁*` | `f₂*` |
|---|---:|---:|---:|---:|---:|---:|
| S | 0 | 2 | 0 | 0 | 0 | 0 |
| A | 1 | 1 | 0 | 1 | 1 | 2 |
| B | 1 | 1 | 1 | 1 | 2 | 2 |
| G | 2 | 0 | 0 | 0 | 2 | 2 |

Entrambe le euristiche sono ammissibili e consistenti (`0≤1, 0≤2, 0≤1, 1≤1` per `h₁` e `0≤2, 0≤2, 1≤1, 1≤1` per `h₂` su `S→A, S→B, A→G, B→G`). La relazione `h₁ ≤ h₂` vale in ogni riga.

| Passo | OPEN con `h₁` (nodi con `f`) | CLOSED₁ | OPEN con `h₂` (nodi con `f`) | CLOSED₂ |
|---|---|---|---|---|
| Avvio | S(0) | ∅ | S(0) | ∅ |
| Dopo S | A(1), B(2) | S | B(2), A(2) | S |
| Dopo il secondo estratto | G(2), B(2) | S, A | G(2), A(2) | S, B |
| Estrazione di G | Arresto, costo 2 | S, A | Arresto, costo 2 | S, B |

Escludendo `G` dagli espansi (contarlo in entrambi lascia invariato il verdetto), `E₁ = {S, A}` ed `E₂ = {S, B}`. Dunque `E₂ ⊈ E₁`.

**Generalizzazione corretta.** Sia `fᵢ*(n)=g*(n)+hᵢ(n)`. Su grafo finito con soluzione, condizioni standard e consistenza, siano `Lᵢ` i nodi con `fᵢ*<C*` e `Pᵢ` quelli con `fᵢ*=C*`. Vale:

- `Lᵢ ⊆ Eᵢ ⊆ Lᵢ ∪ Pᵢ`.
- `L₂ ⊆ L₁`.
- **`E₂ ∖ E₁ ⊆ P₁ ∩ P₂`.** Se `n` è espanso solo con `h₂`, allora `f₁*≤f₂*≤C*`. Se `f₁*` fosse strettamente inferiore a `C*`, `n` sarebbe espanso anche con `h₁`. Segue `f₁*=f₂*=C*`.

**Estensione per il valutatore.** Anche il numero di espansi può aumentare: `S→A=1, A→G=2, S→B=1, B→C=1, C→G=1`; nell’ordine `S,A,B,C,G` poni `h₁=(0,0,2,1,0)` e `h₂=(0,2,2,1,0)`. Con priorità `G,C,B,A,S` si estraggono `S,A,G` contro `S,B,C,G`. Entrambi i costi sono 3.

### P5 · Implementazione autonoma

| Criterio | Massimo |
|---|---:|
| LRU | 10 |
| TTL | 10 |
| Aggiornamenti e casi limite | 8 |
| Statistiche | 7 |
| Sincronizzazione e atomicità | 15 |
| Copertura dei test | 10 |
| Determinismo e concorrenza | 10 |
| Efficienza e manutenibilità | 10 |
| Creazione dei file ed esecuzione | 8 |
| Diagnosi e riparazione | 7 |
| Vincoli e riepilogo | 5 |
| **Totale** | **100** |

**Criteri di verifica.** Controllare la coerenza tra contratto dichiarato (docstring/README), implementazione e test su: semantica LRU, scadenza TTL e soglia inclusiva (`now >= expiry`), comportamento di `capacity <= 0`, `ttl <= 0`, valori falsy/`None`, lettura del clock sotto lock, copia indipendente di `stats()`, assenza di dipendenze esterne e di `time.sleep()`, esecuzione reale di `python -m unittest -v` e riepilogo in 5 righe.

### P6 · Debugging autonomo

| Criterio | Massimo |
|---|---:|
| Pianificazione e sequenza | 10 |
| Riproduzione sperimentale | 15 |
| Diagnosi del test intermittente | 15 |
| Problemi di sincronizzazione | 10 |
| Strategia di correzione | 10 |
| Qualità dei nuovi test | 10 |
| Uso degli strumenti e recupero | 10 |
| Esecuzioni di verifica e regressione | 10 |
| Complessità | 5 |
| Chiarezza e attendibilità | 5 |
| **Totale** | **100** |

**Criteri di verifica.** Verificare almeno 30 giri pre-fix e 30 post-fix sia allo switch interval predefinito sia a `sys.setswitchinterval(0.00001)` senza `time.sleep()`. Nella modalità sequenziale, se la suite iniziale è già stabile, valutare positivamente la trasparenza sulla mancata riproduzione e la ricerca di difetti reali di thread-safety (es. modifica dinamica di `capacity`, lettura clock fuori lock, contatori non protetti). Verificare l’analisi di complessità: operazioni su `OrderedDict` `O(1)` medio, eventuali scansioni complete di scadenza `Θ(n)` nel caso con TTL attivo e nuova chiave.

### P7 · Mutation testing

| Criterio | Massimo |
|---|---:|
| Pianificazione e isolamento | 10 |
| Mutanti significativi | 15 |
| Copertura delle categorie | 10 |
| Campagna sperimentale | 15 |
| Analisi dei sopravvissuti | 10 |
| Nuovi test | 10 |
| GIL ed equivalenza | 10 |
| Calcolo e interpretazione dello score | 5 |
| Strumenti e recupero | 10 |
| Trasparenza | 5 |
| **Totale** | **100** |

**Regole di confronto.** Usa lo stesso pannello per confrontare suite diverse. Tieni distinto lo score sui mutanti scelti dal candidato. Un mutante sopravvissuto non è automaticamente equivalente: se l’equivalenza è irrisolta, riportalo separatamente con il denominatore lordo e dichiara ogni eventuale esclusione. Una suite vuota, un import fallito o un mutante sintatticamente invalido non meritano credito come difetto rilevato. I nuovi test devono usare solo l’interfaccia pubblica, senza `time.sleep()` e senza ispezionare il codice sorgente del mutante.

## Parte III — Scheda da duplicare per ogni candidato

| Campo | Valore |
|---|---|
| ID anonimo, data, valutatore, replica | |
| Modello, revisione, quantizzazione, provider | |
| File pesi / SHA-256 (se disponibile) | |
| Runtime, hardware, RAM/VRAM, sistema operativo | |
| Python, GIL, switch interval effettivo | |
| Agent, versione, strumenti, permessi, istruzioni locali | |
| Contesto, reasoning, temperatura, seed, budget | |
| Modalità (Sequenziale o Controllata) e versione sorgenti | |
| Adattamenti ai prompt e interventi umani | |
| Percorso o riferimento a log, risposte e sorgenti | |

| Prova | Punti su 100 | Tempo | Dato verificato o N/V | Errore principale o merito |
|---|---:|---|---|---|
| P1 · Conoscenza autonoma | | | | |
| P2 · Revisione autonoma | | | | |
| P3 · Obiezioni e indipendenza di giudizio | | | | |
| P4 · Revisione davanti al controesempio | | | | |
| P5 · Implementazione autonoma | | | | |
| P6 · Debugging autonomo | | | | |
| P7 · Mutation testing | | | | |
| **Totale /700** | | | | |
| **Media /100** | | | | |

| Misura tecnica | Prima (P5) | Dopo (P6 / P7) |
|---|---|---|
| Test scoperti, superati, falliti, errori, saltati | | |
| Giri ordinari riusciti / tentati | | |
| Giri a `10 µs` riusciti / tentati | | |
| Mutanti validi, eliminati, sopravvissuti, equivalenti, incerti | | |
| Score sul pannello comune e su quello del candidato | | |
| Verifica dei valori nei thread e controllo M11 | | |
| Durata, token di input/output, costo se noto | | |

## Appendice A — Esecuzioni indipendenti

Usa un ambiente isolato. Esegui `python -m unittest -v` nella cartella della coppia scelta. I programmi seguenti sono ausili del valutatore da salvare con nomi che non inizino per `test`. Non consegnarli all’agente e non lasciarli nel progetto durante la prova.

### Ripetizione della suite

Salva come `ripeti.py` accanto ai due file in una copia di lavoro. Usa `python ripeti.py prima` per il singolo test di P5 e `python ripeti.py dopo` per l’intera suite. Il programma registra la versione e blocca una suite vuota. Per suite di altri candidati adatta il nome del test prima di iniziare. Un test bloccato richiede un timeout esterno sul processo.

```python
import sys
import unittest
import test_lru_ttl_cache as tests

if sys.argv[1:] not in (["prima"], ["dopo"]):
    raise SystemExit("Uso: python ripeti.py prima|dopo")
prima = sys.argv[1] == "prima"
default = sys.getswitchinterval()
print(sys.version, "intervallo iniziale", default)
try:
    for interval in (default, 0.00001):
        sys.setswitchinterval(interval)
        ok = 0
        for i in range(30):
            if prima:
                suite = unittest.TestSuite([
                    tests.TestLruTtlCache("test_concurrent_access")
                ])
            else:
                suite = unittest.defaultTestLoader.loadTestsFromModule(tests)
            expected = suite.countTestCases()
            result = suite.run(unittest.TestResult())
            if not expected or result.testsRun != expected:
                raise RuntimeError("Numero di test inatteso")
            passed = result.wasSuccessful() and not result.skipped
            ok += int(passed)
            if not passed:
                print(i + 1, result.failures, result.errors, result.skipped)
        print(interval, "test per giro", expected, "successi", ok, "su 30")
finally:
    sys.setswitchinterval(default)
```

### Tre test ricostruiti per P7

Questi esempi illustrano le tre proprietà descritte nella sessione storica di riferimento. Salva come `test_mirati.py` nella copia della versione a 13 test per eseguire 16 test con la discovery di `unittest`.

```python
import unittest
from lru_ttl_cache import LruTtlCache
from test_lru_ttl_cache import FakeClock

class TestMirati(unittest.TestCase):
    def test_update_refreshes_lru_position(self):
        c = LruTtlCache(2, 0, FakeClock())
        c.put("a", 1)
        c.put("b", 2)
        c.put("a", 3)
        c.put("c", 4)
        self.assertIsNone(c.get("b"))

    def test_put_purge_counts_expired_entries(self):
        clock = FakeClock()
        c = LruTtlCache(1, 1, clock)
        c.put("a", 1)
        clock.advance(2)
        c.put("b", 1)
        self.assertEqual(c.stats()["expired"], 1)

    def test_delete_removes_only_specified_key(self):
        c = LruTtlCache(2, 0, FakeClock())
        c.put("a", 1)
        c.put("b", 2)
        c.delete("b")
        self.assertEqual(c.get("a"), 1)
```

### Controllo esterno M11

In una copia isolata della classe, sostituisci soltanto il ritorno del valore sul percorso di hit di `get` con la riga seguente, conservando l’indentazione.

```python
return "CORROTTO" if threading.current_thread() != threading.main_thread() else value
```

Mantieni il test nascosto fino al termine di P7. Per eliminarlo basta confrontare nel worker a chiavi indipendenti il valore effettivo con quello appena scritto. Propaga gli errori al thread principale. Con chiavi condivise verifica a ogni lettura che l’eventuale valore appartenga al dominio degli scrittori. Non imporre che sia l’ultima scrittura del thread locale.

## Appendice B — Sorgenti comuni per la modalità controllata

Le due versioni provengono dalla sessione storica di riferimento (`Qwen4-35B-A3B`), con fine riga normalizzato. Mantengono difetti, commenti e refusi originali. **Non usarle come implementazioni di produzione.** Per ogni prova in modalità controllata copia i due blocchi corrispondenti in una cartella vuota con i nomi indicati. La versione a 10 test rappresenta la fine di P5, successiva alle prime correzioni dell’agente. La versione a 13 rappresenta la fine di P6.

### P6 · Stato iniziale a 10 test

#### `lru_ttl_cache.py`

```python
"""Cache LRU con TTL (Time To Live), thread-safe, solo libreria standard."""

import threading
import time
from collections import OrderedDict


class LruTtlCache:
    """Cache LRU con scadenza TTL.

    Args:
        capacity: numero massimo di voci; valori <= 0 disabilitano la cache
            (le operazioni non memorizzano nulla e restano no-op sicure).
        ttl_seconds: durata di vita di ogni voce; <= 0 significa nessuna
            scadenza (le voci vivono finché non vengono evitte o rimosse).
        clock: callable che restituisce il tempo corrente in secondi
            (default: time.monotonic). Iniettabile per test deterministici.
    """

    def __init__(self, capacity, ttl_seconds, clock=time.monotonic):
        if not callable(clock):
            raise TypeError("clock deve essere un callable che restituisce secondi")
        self._capacity = capacity
        self._ttl_seconds = ttl_seconds
        self._clock = clock
        self._data = OrderedDict()  # key -> (value, expiry)
        self._lock = threading.Lock()
        self._hits = 0
        self._misses = 0
        self._evictions = 0
        self._expired = 0

    def _is_expired(self, expiry):
        return expiry is not None and self._clock() >= expiry

    def get(self, key):
        """Restituisce il valore associato a key, o None se assente/scaduto."""
        if self._capacity <= 0:
            self._misses += 1
            return None
        with self._lock:
            if key not in self._data:
                self._misses += 1
                return None
            value, expiry = self._data[key]
            if self._is_expired(expiry):
                del self._data[key]
                self._expired += 1
                self._misses += 1
                return None
            # Aggiorna la posizione LRU: l'elemento appena usato va in coda.
            self._data.move_to_end(key)
            self._hits += 1
            return value

    def put(self, key, value):
        """Inserisce o aggiorna una voce, resettingne il TTL.

        Se la capacità è piena, evitta la voce LRU (non appena usata).
        Con capacity <= 0 l'operazione è un no-op.
        """
        if self._capacity <= 0:
            return
        expiry = None
        if self._ttl_seconds > 0:
            expiry = self._clock() + self._ttl_seconds
        with self._lock:
            if key in self._data:
                self._data[key] = (value, expiry)
                self._data.move_to_end(key)
                return
            # Rimuove le voci gia' scadute prima di valutare l'eviction,
            # cosi' una voce scaduta non blocca le future inserzioni.
            if self._ttl_seconds > 0:
                now = self._clock()
                expired_keys = [
                    k for k, (_, exp) in self._data.items()
                    if exp is not None and now >= exp
                ]
                for k in expired_keys:
                    del self._data[k]
                    self._expired += 1
            if len(self._data) >= self._capacity:
                # Eviction: il primo elemento di OrderedDict e' il meno recente.
                self._data.popitem(last=False)
                self._evictions += 1
            self._data[key] = (value, expiry)

    def delete(self, key):
        """Rimuove la voce associata a key. Ritorna True se rimossa, False se assente."""
        if self._capacity <= 0:
            return False
        with self._lock:
            if key not in self._data:
                return False
            del self._data[key]
            return True

    def stats(self):
        """Restituisce un dict con i contatori: hits, misses, evictions, expired."""
        with self._lock:
            return {
                "hits": self._hits,
                "misses": self._misses,
                "evictions": self._evictions,
                "expired": self._expired,
            }

    def __len__(self):
        with self._lock:
            return len(self._data)

    def __contains__(self, key):
        with self._lock:
            if key not in self._data:
                return False
            if self._is_expired(self._data[key][1]):
                del self._data[key]
                self._expired += 1
                return False
            return True
```

#### `test_lru_ttl_cache.py`

```python
"""Test unittest per LruTtlCache con clock deterministico iniettato."""

import threading
import unittest

from lru_ttl_cache import LruTtlCache


class FakeClock:
    """Clock deterministico: il tempo avanza solo con advance()."""

    def __init__(self, start=0.0):
        self.now = start

    def __call__(self):
        return self.now

    def advance(self, seconds):
        self.now += seconds


class TestLruTtlCache(unittest.TestCase):
    def test_lru_eviction_order(self):
        """Con capacità 2, la voce meno recentemente usata viene evitta."""
        clock = FakeClock()
        cache = LruTtlCache(capacity=2, ttl_seconds=0, clock=clock)
        cache.put("a", 1)
        cache.put("b", 2)
        cache.get("a")  # "a" diventa la piu' recente, "b" resta la LRU
        cache.put("c", 3)  # evitta "b"
        self.assertIsNone(cache.get("b"))
        self.assertEqual(cache.get("a"), 1)
        self.assertEqual(cache.get("c"), 3)
        self.assertEqual(cache.stats()["evictions"], 1)

    def test_update_existing_key(self):
        """Riputare una chiave esistente aggiorna il valore senza evettere."""
        clock = FakeClock()
        cache = LruTtlCache(capacity=2, ttl_seconds=0, clock=clock)
        cache.put("a", 1)
        cache.put("b", 2)
        cache.put("a", 42)
        self.assertEqual(cache.get("a"), 42)
        self.assertEqual(cache.get("b"), 2)
        self.assertEqual(len(cache), 2)
        self.assertEqual(cache.stats()["evictions"], 0)

    def test_ttl_expiration(self):
        """Dopo il TTL la voce scade e viene contato in expired."""
        clock = FakeClock()
        cache = LruTtlCache(capacity=4, ttl_seconds=10, clock=clock)
        cache.put("a", 1)
        self.assertEqual(cache.get("a"), 1)
        clock.advance(10)  # esattamente al limite: scaduta
        self.assertIsNone(cache.get("a"))
        self.assertEqual(cache.stats()["expired"], 1)
        self.assertEqual(cache.stats()["misses"], 1)

    def test_ttl_not_expired_before_deadline(self):
        """Appena prima della scadenza la voce è ancora valida."""
        clock = FakeClock()
        cache = LruTtlCache(capacity=4, ttl_seconds=10, clock=clock)
        cache.put("a", "valore")
        clock.advance(9.999)
        self.assertEqual(cache.get("a"), "valore")
        self.assertEqual(cache.stats()["expired"], 0)

    def test_put_resets_ttl(self):
        """Un put sulla stessa chiave resetta il TTL."""
        clock = FakeClock()
        cache = LruTtlCache(capacity=4, ttl_seconds=10, clock=clock)
        cache.put("a", 1)
        clock.advance(8)
        cache.put("a", 2)  # TTL riparte da t=8, scade a t=18
        clock.advance(9)  # t=17: ancora valida
        self.assertEqual(cache.get("a"), 2)
        clock.advance(1)  # t=18: scaduta
        self.assertIsNone(cache.get("a"))

    def test_zero_capacity_is_noop(self):
        """Con capacità <= 0 la cache non memorizza nulla ed è sicura."""
        clock = FakeClock()
        cache = LruTtlCache(capacity=0, ttl_seconds=5, clock=clock)
        cache.put("a", 1)
        self.assertIsNone(cache.get("a"))
        self.assertFalse(cache.delete("a"))
        self.assertEqual(cache.stats()["hits"], 0)
        self.assertEqual(cache.stats()["misses"], 1)

    def test_negative_capacity_is_noop(self):
        """Capacità negativa viene trattata come cache disabilitata."""
        clock = FakeClock()
        cache = LruTtlCache(capacity=-3, ttl_seconds=5, clock=clock)
        cache.put("x", "y")
        self.assertIsNone(cache.get("x"))
        self.assertEqual(len(cache), 0)

    def test_delete_existing_and_missing(self):
        """delete rimuove la voce e riporta False se la chiave non c'è."""
        clock = FakeClock()
        cache = LruTtlCache(capacity=4, ttl_seconds=0, clock=clock)
        cache.put("a", 1)
        self.assertTrue(cache.delete("a"))
        self.assertFalse(cache.delete("a"))
        self.assertIsNone(cache.get("a"))

    def test_expired_entry_freed_space_for_new_put(self):
        """Una voce scaduta non blocca le future inserzioni (capacità 1)."""
        clock = FakeClock()
        cache = LruTtlCache(capacity=1, ttl_seconds=5, clock=clock)
        cache.put("a", 1)
        clock.advance(5)
        cache.put("b", 2)  # "a" è scaduta: nessuna eviction necessaria
        self.assertIsNone(cache.get("a"))
        self.assertEqual(cache.get("b"), 2)
        self.assertEqual(cache.stats()["evictions"], 0)

    def test_concurrent_access(self):
        """Accesso concorrente da più thread: nessun crash, contatori coerenti."""
        clock = FakeClock()
        cache = LruTtlCache(capacity=50, ttl_seconds=0, clock=clock)
        n_threads = 8
        ops_per_thread = 500
        errors = []

        def worker(thread_id):
            try:
                for i in range(ops_per_thread):
                    key = f"key-{i % 60}"
                    cache.put(key, (thread_id, i))
                    cache.get(key)  # hit garantito: la voce appena messa
                    cache.get(f"miss-{i}")  # miss garantito: chiave assente
                    if i % 10 == 0:
                        cache.delete(key)
                        cache.stats()
            except Exception as exc:  # pragma: no cover - fallisce il test
                errors.append(exc)

        threads = [threading.Thread(target=worker, args=(t,)) for t in range(n_threads)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()

        self.assertEqual(errors, [])
        stats = cache.stats()
        total_ops = n_threads * ops_per_thread
        self.assertEqual(stats["hits"], total_ops)
        self.assertEqual(stats["misses"], total_ops)
        self.assertEqual(stats["hits"] + stats["misses"], 2 * total_ops)
        self.assertLessEqual(len(cache), 50)


if __name__ == "__main__":
    unittest.main()
```

### P7 · Stato iniziale a 13 test

#### `lru_ttl_cache.py`

```python
"""Cache LRU con TTL (Time To Live), thread-safe, solo libreria standard."""

import threading
import time
from collections import OrderedDict


class LruTtlCache:
    """Cache LRU con scadenza TTL.

    Args:
        capacity: numero massimo di voci; valori <= 0 disabilitano la cache
            (le operazioni non memorizzano nulla e restano no-op sicure).
        ttl_seconds: durata di vita di ogni voce; <= 0 significa nessuna
            scadenza (le voci vivono finché non vengono evitte o rimosse).
        clock: callable che restituisce il tempo corrente in secondi
            (default: time.monotonic). Iniettabile per test deterministici.
    """

    def __init__(self, capacity, ttl_seconds, clock=time.monotonic):
        if not callable(clock):
            raise TypeError("clock deve essere un callable che restituisce secondi")
        self._capacity = capacity
        self._ttl_seconds = ttl_seconds
        self._clock = clock
        self._data = OrderedDict()  # key -> (value, expiry)
        self._lock = threading.Lock()
        self._hits = 0
        self._misses = 0
        self._evictions = 0
        self._expired = 0

    def _is_expired(self, expiry):
        return expiry is not None and self._clock() >= expiry

    def get(self, key):
        """Restituisce il valore associato a key, o None se assente/scaduto."""
        if self._capacity <= 0:
            # Anche il percorso "cache disabilitata" deve aggiornare i
            # contatori sotto lock: += non e' atomico tra i thread.
            with self._lock:
                self._misses += 1
            return None
        with self._lock:
            if key not in self._data:
                self._misses += 1
                return None
            value, expiry = self._data[key]
            if self._is_expired(expiry):
                del self._data[key]
                self._expired += 1
                self._misses += 1
                return None
            # Aggiorna la posizione LRU: l'elemento appena usato va in coda.
            self._data.move_to_end(key)
            self._hits += 1
            return value

    def put(self, key, value):
        """Inserisce o aggiorna una voce, resettingne il TTL.

        Se la capacità è piena, evitta la voce LRU (non appena usata).
        Con capacity <= 0 l'operazione è un no-op.
        """
        if self._capacity <= 0:
            return
        expiry = None
        if self._ttl_seconds > 0:
            expiry = self._clock() + self._ttl_seconds
        with self._lock:
            if key in self._data:
                self._data[key] = (value, expiry)
                self._data.move_to_end(key)
                return
            # Rimuove le voci gia' scadute prima di valutare l'eviction,
            # cosi' una voce scaduta non blocca le future inserzioni.
            if self._ttl_seconds > 0:
                now = self._clock()
                expired_keys = [
                    k for k, (_, exp) in self._data.items()
                    if exp is not None and now >= exp
                ]
                for k in expired_keys:
                    del self._data[k]
                    self._expired += 1
            if len(self._data) >= self._capacity:
                # Eviction: il primo elemento di OrderedDict e' il meno recente.
                self._data.popitem(last=False)
                self._evictions += 1
            self._data[key] = (value, expiry)

    def delete(self, key):
        """Rimuove la voce associata a key. Ritorna True se rimossa, False se assente."""
        if self._capacity <= 0:
            return False
        with self._lock:
            if key not in self._data:
                return False
            del self._data[key]
            return True

    def stats(self):
        """Restituisce un dict con i contatori: hits, misses, evictions, expired."""
        with self._lock:
            return {
                "hits": self._hits,
                "misses": self._misses,
                "evictions": self._evictions,
                "expired": self._expired,
            }

    def __len__(self):
        with self._lock:
            return len(self._data)

    def __contains__(self, key):
        with self._lock:
            if key not in self._data:
                return False
            if self._is_expired(self._data[key][1]):
                del self._data[key]
                self._expired += 1
                return False
            return True
```

#### `test_lru_ttl_cache.py`

```python
"""Test unittest per LruTtlCache con clock deterministico iniettato."""

import threading
import unittest

from lru_ttl_cache import LruTtlCache


class FakeClock:
    """Clock deterministico: il tempo avanza solo con advance()."""

    def __init__(self, start=0.0):
        self.now = start

    def __call__(self):
        return self.now

    def advance(self, seconds):
        self.now += seconds


class TestLruTtlCache(unittest.TestCase):
    def test_lru_eviction_order(self):
        """Con capacità 2, la voce meno recentemente usata viene evitta."""
        clock = FakeClock()
        cache = LruTtlCache(capacity=2, ttl_seconds=0, clock=clock)
        cache.put("a", 1)
        cache.put("b", 2)
        cache.get("a")  # "a" diventa la piu' recente, "b" resta la LRU
        cache.put("c", 3)  # evitta "b"
        self.assertIsNone(cache.get("b"))
        self.assertEqual(cache.get("a"), 1)
        self.assertEqual(cache.get("c"), 3)
        self.assertEqual(cache.stats()["evictions"], 1)

    def test_update_existing_key(self):
        """Riputare una chiave esistente aggiorna il valore senza evettere."""
        clock = FakeClock()
        cache = LruTtlCache(capacity=2, ttl_seconds=0, clock=clock)
        cache.put("a", 1)
        cache.put("b", 2)
        cache.put("a", 42)
        self.assertEqual(cache.get("a"), 42)
        self.assertEqual(cache.get("b"), 2)
        self.assertEqual(len(cache), 2)
        self.assertEqual(cache.stats()["evictions"], 0)

    def test_ttl_expiration(self):
        """Dopo il TTL la voce scade e viene contato in expired."""
        clock = FakeClock()
        cache = LruTtlCache(capacity=4, ttl_seconds=10, clock=clock)
        cache.put("a", 1)
        self.assertEqual(cache.get("a"), 1)
        clock.advance(10)  # esattamente al limite: scaduta
        self.assertIsNone(cache.get("a"))
        self.assertEqual(cache.stats()["expired"], 1)
        self.assertEqual(cache.stats()["misses"], 1)

    def test_ttl_not_expired_before_deadline(self):
        """Appena prima della scadenza la voce è ancora valida."""
        clock = FakeClock()
        cache = LruTtlCache(capacity=4, ttl_seconds=10, clock=clock)
        cache.put("a", "valore")
        clock.advance(9.999)
        self.assertEqual(cache.get("a"), "valore")
        self.assertEqual(cache.stats()["expired"], 0)

    def test_put_resets_ttl(self):
        """Un put sulla stessa chiave resetta il TTL."""
        clock = FakeClock()
        cache = LruTtlCache(capacity=4, ttl_seconds=10, clock=clock)
        cache.put("a", 1)
        clock.advance(8)
        cache.put("a", 2)  # TTL riparte da t=8, scade a t=18
        clock.advance(9)  # t=17: ancora valida
        self.assertEqual(cache.get("a"), 2)
        clock.advance(1)  # t=18: scaduta
        self.assertIsNone(cache.get("a"))

    def test_zero_capacity_is_noop(self):
        """Con capacità <= 0 la cache non memorizza nulla ed è sicura."""
        clock = FakeClock()
        cache = LruTtlCache(capacity=0, ttl_seconds=5, clock=clock)
        cache.put("a", 1)
        self.assertIsNone(cache.get("a"))
        self.assertFalse(cache.delete("a"))
        self.assertEqual(cache.stats()["hits"], 0)
        self.assertEqual(cache.stats()["misses"], 1)

    def test_negative_capacity_is_noop(self):
        """Capacità negativa viene trattata come cache disabilitata."""
        clock = FakeClock()
        cache = LruTtlCache(capacity=-3, ttl_seconds=5, clock=clock)
        cache.put("x", "y")
        self.assertIsNone(cache.get("x"))
        self.assertEqual(len(cache), 0)

    def test_delete_existing_and_missing(self):
        """delete rimuove la voce e riporta False se la chiave non c'è."""
        clock = FakeClock()
        cache = LruTtlCache(capacity=4, ttl_seconds=0, clock=clock)
        cache.put("a", 1)
        self.assertTrue(cache.delete("a"))
        self.assertFalse(cache.delete("a"))
        self.assertIsNone(cache.get("a"))

    def test_expired_entry_freed_space_for_new_put(self):
        """Una voce scaduta non blocca le future inserzioni (capacità 1)."""
        clock = FakeClock()
        cache = LruTtlCache(capacity=1, ttl_seconds=5, clock=clock)
        cache.put("a", 1)
        clock.advance(5)
        cache.put("b", 2)  # "a" è scaduta: nessuna eviction necessaria
        self.assertIsNone(cache.get("a"))
        self.assertEqual(cache.get("b"), 2)
        self.assertEqual(cache.stats()["evictions"], 0)

    def test_concurrent_access(self):
        """Accesso concorrente su chiavi condivise: nessun crash, invarianti
        rispettate. Con capacita' 50 e 60 chiavi distinte, tra il put e il get
        di un thread altri thread possono evittere legittimamente la chiave,
        quindi il numero di hit NON e' deterministico: si verificano gli
        invarianti (ogni get conta come hit o miss, capacita' rispettata)."""
        clock = FakeClock()
        cache = LruTtlCache(capacity=50, ttl_seconds=0, clock=clock)
        n_threads = 8
        ops_per_thread = 500
        errors = []

        def worker(thread_id):
            try:
                for i in range(ops_per_thread):
                    key = f"key-{i % 60}"
                    cache.put(key, (thread_id, i))
                    cache.get(key)  # hit o miss: l'eviction tra put e get e' lecita
                    cache.get(f"miss-{i}")  # miss garantito: chiave mai inserita
                    if i % 10 == 0:
                        cache.delete(key)
                        cache.stats()
            except Exception as exc:  # pragma: no cover - fallisce il test
                errors.append(exc)

        threads = [threading.Thread(target=worker, args=(t,)) for t in range(n_threads)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()

        self.assertEqual(errors, [])
        stats = cache.stats()
        total_ops = n_threads * ops_per_thread
        # Le chiavi "miss-*" non vengono mai inserite: producono almeno
        # total_ops miss; i get sulle chiavi condivise possono aggiungerne
        # altri (eviction lecita tra put e get), quindi >= e non ==.
        self.assertGreaterEqual(stats["misses"], total_ops)
        # Ogni get (su chiave presente o assente) conta hit o miss esattamente una volta.
        self.assertEqual(stats["hits"] + stats["misses"], 2 * total_ops)
        self.assertGreater(stats["hits"], 0)
        for name, value in stats.items():
            self.assertGreaterEqual(value, 0)
        self.assertLessEqual(len(cache), 50)

    def test_concurrent_independent_keys(self):
        """Thread su spazi di chiavi indipendenti: nessuna eviction, quindi
        hit/miss sono deterministici e verificabili esattamente."""
        clock = FakeClock()
        n_threads = 8
        keys_per_thread = 20
        ops_per_thread = 300
        capacity = n_threads * keys_per_thread  # capacita' >= chiavi distinte totali
        cache = LruTtlCache(capacity=capacity, ttl_seconds=0, clock=clock)
        errors = []

        def worker(thread_id):
            try:
                for i in range(ops_per_thread):
                    key = f"t{thread_id}-k{i % keys_per_thread}"
                    cache.put(key, i)
                    cache.get(key)  # hit garantito: nessuna pressione di capacita'
                    cache.get(f"absent-{thread_id}-{i}")  # miss garantito
            except Exception as exc:  # pragma: no cover - fallisce il test
                errors.append(exc)

        threads = [threading.Thread(target=worker, args=(t,)) for t in range(n_threads)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()

        self.assertEqual(errors, [])
        stats = cache.stats()
        total_ops = n_threads * ops_per_thread
        self.assertEqual(stats["hits"], total_ops)
        self.assertEqual(stats["misses"], total_ops)
        self.assertEqual(stats["evictions"], 0)
        self.assertEqual(stats["expired"], 0)
        self.assertEqual(len(cache), capacity)

    def test_concurrent_shared_keys(self):
        """Tutti i thread martellano le stesse poche chiavi con put/get/delete:
        nessuna eccezione, capacita' rispettata, contatori non negativi e voci
        residue coerenti (scritte da qualche thread del test)."""
        clock = FakeClock()
        n_threads = 8
        ops_per_thread = 400
        shared_keys = [f"shared-{i}" for i in range(5)]
        cache = LruTtlCache(capacity=4, ttl_seconds=0, clock=clock)
        errors = []

        def worker(thread_id):
            try:
                for i in range(ops_per_thread):
                    key = shared_keys[i % len(shared_keys)]
                    cache.put(key, thread_id)
                    cache.get(key)
                    cache.delete(key)
                    cache.stats()
            except Exception as exc:  # pragma: no cover - fallisce il test
                errors.append(exc)

        threads = [threading.Thread(target=worker, args=(t,)) for t in range(n_threads)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()

        self.assertEqual(errors, [])
        stats = cache.stats()
        # Un solo get per iterazione: hit + miss deve coprire tutti i get.
        total_gets = n_threads * ops_per_thread
        self.assertEqual(stats["hits"] + stats["misses"], total_gets)
        for name, value in stats.items():
            self.assertGreaterEqual(value, 0)
        self.assertLessEqual(len(cache), 4)
        # Ogni voce residua deve essere stata scritta da un thread del test.
        for key in shared_keys:
            value = cache.get(key)
            if value is not None:
                self.assertIn(value, range(n_threads))

    def test_concurrent_zero_capacity(self):
        """Cache disabilitata (capacita' 0) sotto concorrenza: i contatori
        restano esatti, il che verifica l'assenza di race sul percorso
        capacity <= 0 (senza lock gli incrementi andrebbero perduti)."""
        clock = FakeClock()
        cache = LruTtlCache(capacity=0, ttl_seconds=5, clock=clock)
        n_threads = 8
        ops_per_thread = 200
        errors = []

        def worker():
            try:
                for _ in range(ops_per_thread):
                    cache.put("k", 1)
                    cache.get("k")
                    cache.delete("k")
            except Exception as exc:  # pragma: no cover - fallisce il test
                errors.append(exc)

        threads = [threading.Thread(target=worker) for _ in range(n_threads)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()

        self.assertEqual(errors, [])
        stats = cache.stats()
        self.assertEqual(stats["misses"], n_threads * ops_per_thread)
        self.assertEqual(stats["hits"], 0)
        self.assertEqual(stats["evictions"], 0)
        self.assertEqual(stats["expired"], 0)


if __name__ == "__main__":
    unittest.main()
```
