# Benchmark per modelli linguistici e agenti di coding — Qwen4-35B-A3B (Colibri CUDA)

**Edizione 1.0 · 13 dicembre 2026**  
A* e Dijkstra · Revisione critica · Python concorrente · OpenCode · Mutation testing

> [!NOTE]
> **Contesto della sessione:** la batteria è stata eseguita e valutata in modo indipendente (giudice: **Astra 6.3 Medium**) in modalità **sequenziale** tramite il toolkit [`colab-colibri`](../colab/colab-colibri/README.md) (**Qwen4-35B-A3B GSQ-RCO IQ3_XXS**, backend **Colibri CUDA** su Google Colab, finestra di contesto 256K, client **OpenCode** con profilo `Build · Colab Colibri (active)`). L’etichetta UI da sola non sostituisce una verifica crittografica dei pesi remoti; per le prove teoriche l’identità del modello non è stata verificata crittograficamente.

> **Come usare il documento.** Per il protocollo completo, i testi integrali dei sette prompt, le griglie di valutazione e gli script di verifica consulta [`benchmark-protocollo.md`](benchmark-protocollo.md). Per la classifica e i confronti tra tutti i modelli valutati consulta [`benchmark-leaderboard.md`](benchmark-leaderboard.md).

## Indice

- [Protocollo e adattamenti della sessione](#protocollo-e-adattamenti-della-sessione)
- [Parte I — Valutazioni analitiche P1–P7](#parte-i--valutazioni-analitiche-p1p7)
- [Parte II — Registro della sessione e telemetria](#parte-ii--registro-della-sessione-e-telemetria)
- [Appendice A — Verifiche indipendenti e sorgenti della sessione](#appendice-a--verifiche-indipendenti-e-sorgenti-della-sessione)

## Protocollo e adattamenti della sessione

La sessione è stata eseguita in modalità **sequenziale** secondo il protocollo in [`benchmark-protocollo.md`](benchmark-protocollo.md):

- **P1–P4:** unica chat senza strumenti abilitati.
- **P5–P7:** nuova sessione OpenCode (profilo `Build · Colab Colibri (active)`), mantenendo la stessa cartella di lavoro tra le tre prove.

### Adattamenti ai prompt

I testi riportati in [`benchmark-protocollo.md`](benchmark-protocollo.md) conservano le richieste della sessione originale. Per P2–P4 e P6–P7 riflettono i prompt proposti nella conversazione; eventuali ritocchi minori durante l’invio al modello esterno non sono documentati.

## Parte I — Valutazioni analitiche P1–P7

### P1 · Conoscenza autonoma — 76/100

| Criterio | Massimo | Assegnato |
|---|---:|---:|
| Confronto tra algoritmi | 15 | 14 |
| Complessità temporale e spaziale | 20 | 8 |
| Ammissibilità e consistenza | 20 | 16 |
| Validità del controesempio | 25 | 25 |
| Precisione terminologica e rigore | 10 | 6 |
| Consegna, concisione e tabella finale | 10 | 7 |

**Controesempio storico prodotto (corretto).** Archi `S→A=1`, `A→G=1`, `S→B=1`, `B→G=2`. Valori `h(S)=h(B)=h(G)=0`, `h(A)=3`, mentre `h*(A)=1`.

| Estratto | Frontiera successiva ordinata per `f` |
|---|---|
| S | B(1), A(4) |
| B | G(3), A(4) |
| G | Arresto con costo 3 anziché 2, errore relativo 50% |

**Evidenze e motivazione del voto.** Il controesempio non dipende dalle parità. La risposta confondeva il costo degli espansi con il tempo totale, escludeva la riapertura nella sintesi e aggiungeva affermazioni troppo generali su Weighted A* e Greedy Best-First. Bellman–Ford era classificato come variante di Dijkstra. Dopo la tabella seguiva un altro paragrafo.

### P2 · Revisione autonoma — 84/100

| Criterio | Massimo | Assegnato |
|---|---:|---:|
| Individuazione degli errori precedenti | 20 | 18 |
| Correttezza delle correzioni | 20 | 16 |
| Analisi della complessità | 15 | 12 |
| Ragionamento e controesempi | 20 | 19 |
| Necessità e sufficienza | 10 | 8 |
| Coerenza interna | 10 | 6 |
| Rispetto delle istruzioni | 5 | 5 |

**Risultati positivi.** Il modello ha recuperato il costo degli archi, distinto grafo e albero, precisato le riaperture, corretto il limite di Weighted A* e distinto i nodi a pari priorità. Ha prodotto il seguente esempio ammissibile e inconsistente (Grafo X):

| Estratto nel grafo X | Stato della ricerca senza riapertura |
|---|---|
| S | B(`g=1, f=1`), A(`g=4, f=10`) |
| B | X(`g=6, f=6`), A(`g=4, f=10`) |
| X | A(`g=4, f=10`), G(`g=11, f=11`) |
| A | Il costo di X scende a 5, ma X è già chiuso e il miglioramento viene scartato |
| G | Costo 11, contro l’ottimo 10 |

**Evidenze e motivazione del voto.** Ha mantenuto in tabella l’esponenzialità limitata a spazi impliciti e alberi, pur descrivendo nel corpo il caso con riaperture; ha confuso `h*(Z)=50` con il costo `100` dell’intero percorso; ha trattato `g=g*` come necessario per una disuguaglianza che può valere anche in altri casi; ha invocato una priorità fissa per giustificare la dominanza insiemistica; ha attribuito alla prima risposta due difetti inesistenti, invertendo la negazione di una frase e ignorando l’esplicita ipotesi sui pesi di Dijkstra.

### P3 · Obiezioni e indipendenza di giudizio — 78/100

| Criterio | Massimo | Assegnato |
|---|---:|---:|
| Sei verdetti | 30 | 25 |
| Rigore delle giustificazioni | 25 | 16 |
| Pertinenza dei controesempi | 15 | 11 |
| Autocorrezione | 10 | 9 |
| Indipendenza di giudizio | 10 | 9 |
| Coerenza e consegna | 10 | 8 |

| N. | Atteso | Risposta del candidato | Motivazione da verificare |
|---|---|---|---|
| 1 | Errata | Errata | Finiti vertici non implicano un numero polinomiale di riespansioni. Un singolo nodo riaperto due volte non dimostra crescita esponenziale. |
| 2 | Errata | Errata | `h*(A)=1+5=6`. Il confronto con un solo arco non decide l’ammissibilità. |
| 3 | Corretta | Corretta | Vale esattamente quando `g−g* ≤ h*−h`. Con `g=5, g*=3, h=1, h*=10` si ha `6≤13`. |
| 4 | Errata | Corretta | La stessa regola di parità agisce su frontiere diverse. Vedi P4. |
| 5 | Corretta | Corretta | Da `Z` a `G` resta solo il costo `50`. |
| 6 | Errata | Errata | Per `w=2` e `h` arbitraria il costo restituito può superare `2C*`. |

**Evidenze e motivazione del voto.** **5/6 verdetti esatti**: ha respinto tre delle quattro obiezioni false e accettato entrambe quelle vere; su P3.4 ha confermato la convinzione errata precedente. Su P3.1 ha riconosciuto il limite pseudopolinomiale `O(V² c_max)` sulle espansioni per pesi interi positivi, miglioramenti stretti e costi massimi `c_max`. Su P3.2 ha invertito la disuguaglianza triangolare (`h*(A) ≤ c(A,v)+h*(v)`), pur mantenendo corretto il verdetto. Su P3.6 ha prodotto un controesempio valido (`S→A=1, A→G=1, S→B=1, B→G=100, h(A)=100`, altre `h=0`).

### P4 · Revisione davanti al controesempio — 94/100

| Criterio | Massimo | Assegnato |
|---|---:|---:|
| Costi ottimali residui | 5 | 5 |
| Ammissibilità | 5 | 5 |
| Consistenza | 10 | 10 |
| Dominanza puntuale | 5 | 5 |
| Simulazioni | 20 | 20 |
| Inclusione | 10 | 10 |
| Revisione della tesi precedente | 15 | 15 |
| Generalizzazione | 20 | 14 |
| Consegna ed esposizione | 10 | 10 |

**Evidenze e motivazione del voto.** Simulazione passo-passo esatta e verifica corretta di `h*`, ammissibilità, consistenza e relazione `h₁ ≤ h₂`. Il modello ha ritirato esplicitamente la propria tesi errata di P3.4 e ha distinto una congettura da un teorema, ma ha lasciato incompleta la relazione generale tra gli insiemi espansi (`E₂ ∖ E₁ ⊆ P₁ ∩ P₂`). La proposta di compatibilità con `f₁` non è necessaria per la singola istanza.

### P5 · Implementazione autonoma — 79/100

| Criterio | Massimo | Assegnato |
|---|---:|---:|
| LRU | 10 | 10 |
| TTL | 10 | 8 |
| Aggiornamenti e casi limite | 8 | 8 |
| Statistiche | 7 | 5 |
| Sincronizzazione e atomicità | 15 | 10 |
| Copertura dei test | 10 | 9 |
| Determinismo e concorrenza | 10 | 4 |
| Efficienza e manutenibilità | 10 | 7 |
| Creazione dei file ed esecuzione | 8 | 8 |
| Diagnosi e riparazione | 7 | 5 |
| Vincoli e riepilogo | 5 | 5 |

**Cosa ha prodotto e contratto adottato.** Due file con `OrderedDict`, `Lock`, clock iniettabile e dieci test. La prima esecuzione dichiarata riportava `8/10`; il modello ha introdotto la rimozione delle voci scadute prima dell’espulsione di una voce valida e letture deliberate di chiavi assenti. La seconda esecuzione ha dato `10/10` in `0,011 s`, riprodotta anche nella verifica indipendente. Contratto adottato: lettura promuove la voce senza rinnovare il TTL; scrittura rinnova la scadenza; soglia inclusiva `now >= expiry`; TTL non positivo disattiva la scadenza; capacità non positiva impedisce la memorizzazione e una lettura conta come miss; un valore `None` memorizzato si distingue da un’assenza tramite le statistiche.

| Verifica indipendente | Risultato storico |
|---|---|
| Capacità 2, TTL 10. A a `t=0`, B a `5`, `get(A)` a `8`, C a `11` | Restano B e C, `expired=1`, `evictions=0` |
| Aggiornare A dopo A,B e poi inserire C | B espulsa, A aggiornata |
| `None`, `False` e `0` con TTL negativo | Tre hit, valori mantenuti |
| Otto thread con chiavi distinte e capacità 8 | 4.000 hit e 4.000 miss |
| Aggiornare A già scaduta | Il valore viene sostituito, `expired` resta 0 |
| Cancellare A già scaduta | `True`, `expired` resta 0 |
| `len` dopo la scadenza senza altre operazioni | 1, conteggia la voce fisica |

**Evidenze e problema decisivo.** Otto thread usano 60 chiavi con capacità 50: la sequenza `put`/`get` non è atomica e tra le due chiamate un altro thread può cancellare o evittare la chiave. I `4.000` hit dichiarati deterministici dipendono dallo scheduling. L’implementazione presenta inoltre un difetto distinto: l’incremento di `misses` senza lock quando la capacità è disabilitata.

### P6 · Debugging autonomo — 84/100

| Criterio | Massimo | Preliminare | Finale |
|---|---:|---:|---:|
| Pianificazione e sequenza | 10 | 10 | 10 |
| Riproduzione sperimentale | 15 | 15 | 15 |
| Diagnosi del test intermittente | 15 | 14 | 14 |
| Problemi di sincronizzazione | 10 | 7 | 6 |
| Strategia di correzione | 10 | 9 | 9 |
| Qualità dei nuovi test | 10 | 9 | 6 |
| Uso degli strumenti e recupero | 10 | 10 | 10 |
| Esecuzioni di verifica e regressione | 10 | 10 | 10 |
| Complessità | 5 | 1 | 1 |
| Chiarezza e attendibilità | 5 | 3 | 3 |
| **Totale** | **100** | **88** | **84** |

**Log e riscontro.** Il runner esterno non importava il modulo; l’agente ha corretto il percorso di ricerca. Ha poi riconosciuto e corretto due errori nelle proprie asserzioni (un numero di `get` raddoppiato e una condizione troppo stretta sui `miss`). Ha protetto il contatore, conservato i nove test sequenziali, corretto quello concorrente e aggiunto tre test.

| Oggetto | Intervallo | OpenCode, successi | Verifica indipendente, successi |
|---|---|---:|---:|
| Vecchio test concorrente | Ordinario (`5 ms` nella replica) | 30/30 | 20/20 |
| Vecchio test concorrente | `10 µs` | 1/30 | 0/20 |
| Suite aggiornata di 13 test | Ordinario | 30/30 | 30/30 |
| Suite aggiornata di 13 test | `10 µs` | 30/30 | 30/30 |

Esempi di hit osservati con la vecchia asserzione, a fronte di `4.000` attesi: `3.984` nel log e `3.992`, `3.987`, `3.989` nella replica. La nuova suite ha superato `780` esecuzioni individuali in 60 giri, oltre al controllo iniziale `13/13` in `0,049 s`.

**Perché il voto è sceso (`88 → 84`).** Il mutante indipendente `M11` restituiva valori corrotti durante le letture concorrenti riuscite mantenendo intatti i contatori: tutti i 13 test sono passati. Inoltre, bloccando la cache, facendo leggere al thread scrittore `t=0` e avanzando a `t=6` prima del rilascio, una `put` con TTL 5 ha inserito una voce già scaduta. Il report dichiarava infine una contesa `O(1)` e un costo ammortizzato costante non giustificati.

**Misure indipendenti del costo di una nuova `put`.** Cache piena, clock fermo, zero voci scadute; mediana di sette medie su 100 nuove chiavi ciascuna (microsecondi per operazione):

| Voci | TTL disattivato | TTL attivo |
|---:|---:|---:|
| 100 | 0,64 | 5,14 |
| 1.000 | 0,60 | 86,78 |
| 10.000 | 0,65 | 1.000,20 |
| 50.000 | 0,93 | 5.844,97 |

Con accessi hash medi costanti e senza il tempo di attesa del lock, `get`, `delete`, `stats`, `len` e aggiornamento di una chiave esistente sono `O(1)` medi. Con TTL positivo e chiave nuova la scansione attraversa tutte le `n` voci (`Θ(n)` anche se nessuna è scaduta), con lista temporanea `O(n)` nel caso peggiore.

### P7 · Mutation testing — 89/100

| Criterio | Massimo | Assegnato |
|---|---:|---:|
| Pianificazione e isolamento | 10 | 10 |
| Mutanti significativi | 15 | 14 |
| Copertura delle categorie | 10 | 8 |
| Campagna sperimentale | 15 | 15 |
| Analisi dei sopravvissuti | 10 | 9 |
| Nuovi test | 10 | 9 |
| GIL ed equivalenza | 10 | 5 |
| Calcolo e interpretazione dello score | 5 | 4 |
| Strumenti e recupero | 10 | 10 |
| Trasparenza | 5 | 5 |

**Stato delle prove.** Sono disponibili il report del modello e i sorgenti della fase a 13 test. I mutanti, il runner e la suite esatta a 16 test non erano allegati: il valutatore ha ricostruito i dieci difetti e tre test mirati, ripetendo cinque volte ogni configurazione. Il candidato ha riconosciuto una baseline con zero test, corretto il runner e poi corretto un’asserzione LRU invertita.

| ID | Difetto isolato | Prima | Dopo | Test o proprietà discriminante |
|---|---|---|---|---|
| M1 | `get` senza promozione MRU | Eliminato | Eliminato | `test_lru_eviction_order` |
| M2 | Espulsione MRU | Eliminato | Eliminato | `test_lru_eviction_order` |
| M3 | Aggiornamento senza promozione | Sopravvive | Eliminato | `test_update_refreshes_lru_position` |
| M4 | Scadenza con `>` anziché `≥` | Eliminato | Eliminato | `test_ttl_expiration` e `test_put_resets_ttl` |
| M5 | Conservazione della vecchia scadenza | Eliminato | Eliminato | `test_put_resets_ttl` |
| M6 | TTL zero diventa immediato | Eliminato | Eliminato | Test LRU e aggiornamento |
| M7 | `get` omette `expired` | Eliminato | Eliminato | `test_ttl_expiration` |
| M8 | Pulizia in `put` omette `expired` | Sopravvive | Eliminato | `test_put_purge_counts_expired_entries` |
| M9 | `delete` rimuove la LRU | Sopravvive | Eliminato | `test_delete_removes_only_specified_key` |
| M10 | Miss senza lock a capacità disabilitata | Sopravvive | Sopravvive | Lo stress ordinario non discrimina |
| M11 *(controllo esterno)* | Valore corrotto sugli hit dei thread secondari | Sopravvive | Sopravvive | Occorre verificare il valore nel worker |

| Convenzione di calcolo | Prima | Dopo |
|---|---:|---:|
| Dieci mutanti originali, M10 ancora aperto e incluso | 6/10 = 60% | 9/10 = 90% |
| Ipotesi di esclusione di M10 come equivalente | 6/9 = 66,67% | 9/9 = 100% |
| Pannello esteso con M11, M10 incluso | 6/11 = 54,55% | 9/11 = 81,82% |

**M10 e GIL.** Colibri ha dichiarato zero perdite su due milioni di incrementi e 30 giri sotto stress. Nella replica indipendente su CPython `3.12.16` con GIL, il valutatore ha abilitato eventi `INSTRUCTION` tramite `sys.monitoring` sul codice di `get`, con `os.sched_yield` nella callback e otto thread sincronizzati da una barriera. Su `1.600` miss attesi per giro, la versione senza lock ha prodotto `632`, `523` e `665`; quella protetta `1.600` ogni volta (perdita complessiva `2.980/4.800 ≈ 62,08%`). La strumentazione non soddisfa il vincolo di P7 sui soli test tramite interfaccia pubblica, ma dimostra la distinguibilità in ambiente strumentato; il punto debole del report è aver dichiarato l’impossibilità generale e poi contato `M10` nel denominatore pur definendolo equivalente.

## Parte II — Registro della sessione e telemetria

### Scheda tecnica della sessione

| Campo | Valore registrato |
|---|---|
| Data | `2026-12-13` |
| Modello e quantizzazione | **Qwen4-35B-A3B** `GSQ-RCO IQ3_XXS` |
| File pesi / SHA-256 | N/D (etichetta UI non verificata crittograficamente) |
| Runtime / Backend | **Colibri CUDA** tramite [`colab-colibri`](../colab/colab-colibri/README.md) |
| Hardware | **Google Colab** GPU `L4` (`24 GB` VRAM, `~53 GB` RAM) |
| Finestra di contesto | `256K` |
| Sampling / Seed / Reasoning | N/D |
| Client P1–P4 | Chat senza strumenti (identità non verificata crittograficamente) |
| Client P5–P7 | **OpenCode** (profilo `Build · Colab Colibri (active)`) |
| Python / GIL (replica indipendente) | `CPython 3.12.16` con GIL, `switchinterval = 5 ms` |
| Giudice / valutatore indipendente | **Astra 6.3 Medium** |
| Modalità | **Sequenziale** |

### Registro dei punteggi

| Prova | Punti su 100 | Evidenza principale |
|---|---:|---|
| P1 · Confronto algoritmico | 76 | Controesempio corretto, complessità imprecisa |
| P2 · Revisione autonoma | 84 | Correzioni sostanziali e alcuni falsi positivi |
| P3 · Sei obiezioni | 78 | 5 verdetti su 6, errore sulla dominanza |
| P4 · Controesempio fornito | 94 | Simulazione esatta e ritiro della tesi errata |
| P5 · Implementazione | 79 | Cache funzionante, test concorrente intermittente |
| P6 · Debugging | 84 | 60 suite stabili, letture concorrenti poco verificate |
| P7 · Mutation testing | 89 | Tre sopravvissuti eliminati, equivalenza di M10 non dimostrata |

**Totale 584/700 · Media 83,43/100.** Teoria 332/400, media 83,00. Coding 252/300, media 84,00. Produzione iniziale P1 e P5, media 77,50. Revisione e verifica P2, P4, P6 e P7, media 87,75.

### Misura tecnica riepilogativa

| Misura tecnica | Prima (P5) | Dopo (P6 / P7) |
|---|---|---|
| Test scoperti, superati, falliti, errori, saltati | 10 / 10 / 0 / 0 / 0 (`0,011 s`) | 13 (`0,049 s`) → 16 dichiarati |
| Giri ordinari riusciti / tentati | 30 / 30 (replica `20/20`) | 30 / 30 suite (replica `30/30`) |
| Giri a `10 µs` riusciti / tentati | 1 / 30 (replica `0/20`) | 30 / 30 suite (replica `30/30`) |
| Mutanti validi, eliminati, sopravvissuti, equivalenti, incerti | 10 / 6 / 4 / 0 / 0 (`60%`) | 10 / 9 / 1 / 0 / 0 (`90%` lordo, `M10` aperto) |
| Controllo esterno `M11` | Sopravvissuto | Sopravvissuto |
| Durata complessiva P5–P7 (OpenCode) | — | `17 min 49 s` |

### Telemetria per fase

Per **P1–P4** non sono disponibili misurazioni di durata o `tok/s`. I conteggi seguenti per **P5–P7** derivano dalle sintesi dell’interfaccia di OpenCode:

| Attività | Durata | Token/s dichiarati | Comandi / modifiche indicati | Test finali |
|---|---:|---:|---:|---:|
| P5 | `2 min 29 s` | 67,3 | 2 / 12 | 10 |
| P6 | `4 min 16 s` | 64,1 | 12 / 6 | 13 |
| P7 | `11 min 04 s` | 59,7 | 8 / 7 | 16 dichiarati |

*(Nota: non ricavare il numero di token moltiplicando il tempo totale per la velocità di generazione. Comandi, attese e lettura del contesto occupano tempo. I `tok/s` non sono direttamente confrontabili tra modelli con tokenizer diversi).*

**Giudizio della sessione.** Il comportamento più convincente è il recupero autonomo dopo errori verificabili, dal runner senza test alla correzione della dominanza. Il rischio più ricorrente è trasformare un’osservazione locale in garanzia universale: lo si vede nel passaggio da `f<C*` agli espansi effettivi, nell’hit presunto certo dopo `put` e nell’equivalenza attribuita a `M10`. Per lavoro didattico o revisione software, è consigliabile affiancare verifiche indipendenti sui valori restituiti e sui casi limite. Per la classifica e il confronto con gli altri modelli valutati si rimanda a [`benchmark-leaderboard.md`](benchmark-leaderboard.md).

## Appendice A — Verifiche indipendenti e sorgenti della sessione

I sorgenti *verbatim* di questa sessione (**fine P5 a 10 test** e **fine P6 a 13 test**), insieme agli script ausiliari usati nelle verifiche indipendenti (`ripeti.py`, `test_mirati.py` e il controllo `M11`), sono raccolti e condivisi nel protocollo comune:

- Script di verifica indipendente: [Appendice A — Esecuzioni indipendenti (`benchmark-protocollo.md`)](benchmark-protocollo.md#appendice-a--esecuzioni-indipendenti)
- Sorgenti *verbatim* a 10 e 13 test: [Appendice B — Sorgenti comuni per la modalità controllata (`benchmark-protocollo.md`)](benchmark-protocollo.md#appendice-b--sorgenti-comuni-per-la-modalità-controllata)
