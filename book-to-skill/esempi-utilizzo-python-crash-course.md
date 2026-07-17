# Esempi di utilizzo della skill `python-crash-course`

> **Skill**: `python-crash-course` — Knowledge base da "Python Crash Course, 3rd Ed." di Eric Matthes.
>
> La skill è installata come project-local in `.agents/skills/python-crash-course/` e
> `.claude/skills/python-crash-course/`. Scoperta automaticamente in questo repository.
>
> In ogni esempio, il comando va inviato all'agente (Claude Code, OpenCode, GitHub Copilot CLI, Amp…)
> dopo aver caricato la skill con `/python-crash-course` (o direttamente se la skill è già attiva).

---

## Scenario didattico — spiegare concetti a studenti

### 1. Spiegare liste come preparazione a una lezione

```
/python-crash-course spiegami le liste in Python con una metafora
che posso usare con studenti delle superiori. Usa il capitolo 3.
```

**Perché funziona**: la skill carica `ch03` e restituisce la spiegazione
dell'autore (liste dinamiche, indici, append/pop/remove) riformulata
per il tuo contesto didattico.

---

### 2. Creare un esercizio guidato su if-elif-else

```
/python-crash-course crea un esercizio progressivo su if-elif-else
per una classe che ha già visto variabili e liste. Tre livelli:
base (voto scolastico), intermedio (accesso utente),
avanzato (gioco di testo con scelte multiple). Basati sul ch05.
```

**Perché funziona**: la skill conosce la progressione del libro
e adatta gli esempi al livello dichiarato, mantenendo la
struttura didattica di Eric Matthes (esercizi graduali,
TRY IT YOURSELF).

---

### 3. Analogia per classi e OOP

```
/python-crash-course quale analogia usa Eric Matthes per spiegare
le classi? Devo far capire a studenti che non hanno mai programmato
la differenza tra classe e istanza.
```

**Perché funziona**: attinge al `ch09` e ai mental model del libro
("Classes Model Real-World Entities"), restituendo l'analogia
esatta (es. cani, ristoranti, utenti) che l'autore usa nel libro.

---

### 4. Correggere errori comuni (anti-patterns)

```
/python-crash-course uno studente ha scritto:
   my_list = [1,2,3]
   for i in range(len(my_list)):
       my_list[i] = my_list[i] * 2
In che modo il libro suggerirebbe di riscriverlo? Quali anti-pattern
sta violando?
```

**Perché funziona**: la skill ha sezioni "Anti-patterns" esplicite
in ogni capitolo. L'agente può citare la regola precisa del libro
e suggerire la riscrittura idiomatica (es. list comprehension).

---

### 5. Preparare una batteria di test per un compito

```
/python-crash-course devo preparare 3 test automatici per un compito
sulle funzioni. I test devono verificare:
- return corretto
- gestione valori di default
- comportamento con *args
Usa il ch08 e i pattern di test del ch11.
```

**Perché funziona**: combina due capitoli — la conoscenza delle
funzioni (ch08) con il framework di test (ch11) che il libro
insegna, producendo test didatticamente validi.

---

## Scenario professionale — sviluppo software

### 6. Refactoring di codice legacy

```
/python-crash-course ho una funzione di 150 righe che:
1. Legge un CSV
2. Pulisce i dati
3. Calcola statistiche
4. Salva un report
Come la rifattorizzeresti usando i principi del capitolo 8
(funzioni a singola responsabilità) e del capitolo 10
(files ed eccezioni)?
```

**Perché funziona**: la skill fornisce i principi di
**Single-Responsibility Function** (ch08) e **Exceptions for
Graceful Recovery** (Core Frameworks), più il worked example
della stampa 3D che mostra esattamente questo pattern di
refactoring.

---

### 7. Strutturare un progetto Django

```
/python-crash-course devo iniziare un progetto Django per un
gestionale eventi. Quale struttura di modelli, viste e template
suggerirebbe il libro? Parti dai pattern dei capitoli 18-20.
```

**Perché funziona**: i capitoli 18-20 costruiscono un progetto
Django completo (Learning Log) con modelli, admin, forms,
autenticazione, Bootstrap e deploy. La skill estrae
l'architettura MTV e le convenzioni dell'autore.

---

### 8. Debug di un errore di file I/O

```
/python-crash-course questo codice solleva FileNotFoundError:
   file = open('data.csv', 'r')
   contents = file.read()
Come lo riscriverei usando i pattern del capitolo 10 (with e
try-except)? Includi anche la gestione di EncodingError.
```

**Perché funziona**: la skill carica le best practice del libro
(`with` statement, try-except-else, specific exception types)
e le applica al codice reale dello sviluppatore.

---

### 9. Scegliere la struttura dati giusta

```
/python-crash-course devo memorizzare:
- I punteggi dei giocatori (ID → punteggio)
- La cronologia delle mosse (in ordine)
- I tipi di potere disponibili (senza duplicati)
Che struttura dati usare per ciascuno? Usa le decision rules
del cheatsheet.
```

**Perché funziona**: il cheatsheet della skill contiene una
"Data Structure Decision Tree" e regole come "Use a list when
order matters; use a dict when you need lookup by key; use a
set for unique items". Risposta immediata e referenziata.

---

### 10. Review di codice con lenti del libro

```
/python-crash-course fai una code review di questa funzione
applicando i principi di PEP 8 (ch04), single responsibility
(ch08), e gestione eccezioni (ch10):
   def calc(a,b,c):
   x=a+b
   y=x*c
   print(y)
```

**Perché funziona**: la skill incrocia le regole di stile
(PEP 8, ch04), i principi di progettazione (ch08) e le
best practice di robustezza (ch10) — tre capitoli in una
sessione, come farebbe un reviewer esperto.

---

### 11. Automatizzare un report con matplotlib

```
/python-crash-course devo generare un report giornaliero con
un grafico a linee (andamento vendite) e uno a barre
(confronto reparti). Usa i pattern di matplotlib dal ch15
e il salvataggio su file dal ch10.
```

**Perché funziona**: combina la creazione di plot (ch15 —
`plt.subplots()`, `ax.plot()`, `ax.bar()`) con la gestione
file robusta (ch10 — `pathlib`, try-except).

---

### 12. Spiegare il game loop di Pygame a un collega

```
/python-crash-course un collega junior non capisce perché in
Pygame il movimento sembra "a scatti" senza clock.tick(60).
Spiegagli il game loop pattern del ch12 e come il framerate
control lo risolve.
```

**Perché funziona**: la skill ha il worked example del gioco
Alien Invasion (ch12-14) con la spiegazione esplicita del
game loop, event handling, e sprite groups.

---

## Note finali

- **Le skill caricano capitoli on-demand**: chiedere un topic
  preciso costa ~3.000 token invece dei ~243.000 del libro intero.
- **Ogni risposta è referenziata**: puoi sempre chiedere
  "da quale capitolo arriva questa informazione?".
- **Le skill sono componibili**: in una repo con più skill
  (es. *designing-data-intensive-apps*, *clean-architecture*),
  puoi chiedere confronti tra approcci di autori diversi.
