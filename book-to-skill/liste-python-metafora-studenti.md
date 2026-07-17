# Liste in Python — Spiegazione con metafore per studenti delle superiori

Basato sul **Chapter 3: Introducing Lists** di *Python Crash Course, 3rd Ed.* (Eric Matthes).

---

## La metafora principale: lo zaino della scuola

Una **lista** in Python è come lo **zaino che porti a scuola ogni giorno**.

All'inizio è vuoto. Poi ci metti dentro le cose, una alla volta. Puoi
togliere qualcosa, sostituirla, metterne una in una posizione precisa.
E puoi sempre controllare quante cose ci sono dentro.

```python
zaino = []                          # zaino vuoto
zaino.append('libro di matematica') # metti dentro un libro
zaino.append('astuccio')            # aggiungi l'astuccio
zaino.append('merenda')             # aggiungi la merenda
print(zaino)                        # ['libro di matematica', 'astuccio', 'merenda']
```

---

## Le liste hanno un ordine preciso (indice 0)

In Python, il **primo** elemento ha **indice 0**, non 1. Questo confonde
sempre i principianti. La metafora:

> I posti a sedere in un autobus. Il primo sedile è il posto **0**,
> il secondo è il posto **1**, il terzo è il posto **2**.

```python
posti = ['finestrino', 'centrale', 'corridoio']
print(posti[0])  # 'finestrino'  — primo posto
print(posti[1])  # 'centrale'    — secondo posto
print(posti[2])  # 'corridoio'   — terzo posto
```

**Trucco**: se conti dalla **fine**, usi numeri **negativi**.
`-1` è sempre l'ultimo elemento, qualunque sia la lunghezza della lista.

```python
print(posti[-1])  # 'corridoio' — ultimo posto
print(posti[-2])  # 'centrale'  — penultimo
```

---

## Operazioni principali con metafore

### `append()` — Aggiungere in fondo (come nello zaino)

Proprio come metti un quaderno in fondo allo zaino senza spostare gli altri.

```python
playlist = ['Bohemian Rhapsody', 'Stairway to Heaven']
playlist.append('Imagine')
print(playlist)  # ['Bohemian Rhapsody', 'Stairway to Heaven', 'Imagine']
```

### `insert()` — Inserire in una posizione specifica

Come infilarti in un banco tra due compagni già seduti: tutti si spostano
per farti posto.

```python
classifica = ['Marco', 'Sara', 'Giulia']
classifica.insert(1, 'Luca')  # Luca si siede tra Marco e Sara
print(classifica)  # ['Marco', 'Luca', 'Sara', 'Giulia']
```

### `del` — Eliminare definitivamente (cestino)

Come strappare un foglio dal quaderno e buttarlo via. Non lo recuperi più.

```python
lista_spesa = ['pane', 'latte', 'uova', 'nutella']
del lista_spesa[0]  # cancella 'pane' per sempre
print(lista_spesa)  # ['latte', 'uova', 'nutella']
```

### `pop()` — Prendere e togliere (mazzo di carte)

Come pescare una carta dal mazzo: la prendi in mano e non è più nel mazzo.

```python
code_biblioteca = ['Anna', 'Beppe', 'Carlo']
studente = code_biblioteca.pop()
print(f"Tocca a {studente}")  # Tocca a Carlo
print(code_biblioteca)        # ['Anna', 'Beppe']
```

### `remove()` — Togliere per nome (non per posizione)

Come togliere dalla lista della classe uno studente che si è trasferito:
non ti interessa in che banco era, cancellerai il suo nome.

```python
alunni = ['Marco', 'Sara', 'Luca', 'Giulia']
alunni.remove('Luca')
print(alunni)  # ['Marco', 'Sara', 'Giulia']
```

> **Attenzione**: `remove()` cancella **solo la prima occorrenza**.
> Se ci sono due "Luca", ne rimane uno.

---

## Ordinare le liste: `sort()` vs `sorted()`

Metafora della **scrivania**:

- **`sort()`** — Riordini la scrivania **fisicamente**. I fogli cambiano
  posto per sempre. Non tornano come prima.
- **`sorted()`** — Fai una **foto** della scrivania riordinata, ma sulla
  scrivania i fogli restano come erano.

```python
voti = [7, 5, 8, 6, 9]

voti.sort()                    # i voti vengono RIORDINATI PER SEMPRE
print(voti)                    # [5, 6, 7, 8, 9]

# Oppure:
voti = [7, 5, 8, 6, 9]
print(sorted(voti))            # [5, 6, 7, 8, 9] — temporaneo
print(voti)                    # [7, 5, 8, 6, 9] — originale intatto
```

---

## Lunghezza con `len()`

Come contare gli studenti in classe contando le teste.

```python
compagni = ['Anna', 'Beppe', 'Carlo', 'Daria', 'Elena']
print(len(compagni))  # 5
```

---

## Errori tipici (e come spiegarli)

### Off-by-one error (indice sbagliato)

```python
studenti = ['Anna', 'Beppe', 'Carlo']
print(studenti[3])  # ERRORE! IndexError
```

**Metafora**: hai 3 studenti ma chiedi il quarto banco. Il banco non esiste.

**Regola d'oro**: se hai `len(lista)` elementi, gli indici vanno da `0` a
`len(lista) - 1`.

### Confondere `sort()` e `sorted()`

```python
messa_a_disposizione = voti.sort()       # ERRORE: sort() restituisce None
```

**Metafora**: `sort()` cambia fisicamente la lista ma non ti dà nulla in
cambio (`None`). `sorted()` ti dà una copia riordinata senza toccare
l'originale.

### Assegnare invece di copiare

```python
lista_a = [1, 2, 3]
lista_b = lista_a      # NON è una copia! È un altro nome per la stessa lista
lista_b.append(4)
print(lista_a)          # [1, 2, 3, 4] — anche lista_a è cambiata!
```

**Metafora**: metti due etichette "lista_a" e "lista_b" sulla stessa
scatola. Qualunque etichetta usi, apri sempre la stessa scatola.

**Soluzione** — la fetta intera `[:]` crea una copia vera:

```python
lista_b = lista_a[:]   # copia vera, scatola nuova
```

---

## Riepilogo visivo

| Operazione | Codice | Cosa succede | Metafora |
|---|---|---|---|
| Creare vuota | `lista = []` | Lista pronta | Zaino aperto e vuoto |
| Aggiungere in fondo | `lista.append(x)` | `x` finisce in fondo | Mettere nello zaino |
| Inserire | `lista.insert(i, x)` | `x` alla posizione `i` | Inserirsi nel banco |
| Leggere | `lista[i]` | Ottieni l'elemento | Guardare il posto `i` |
| Cancellare | `del lista[i]` | Addio per sempre | Strappare foglio |
| Prendere e togliere | `lista.pop()` | Usi e rimuovi l'ultimo | Pescare una carta |
| Togliere per nome | `lista.remove(x)` | Prima occorrenza di `x` | Cancellare nome da registro |
| Ordinare permanente | `lista.sort()` | Lista riordinata per sempre | Riordinare la scrivania |
| Ordinare temporaneo | `sorted(lista)` | Copia riordinata | Foto della scrivania |
| Invertire | `lista.reverse()` | Ordine capovolto | Leggere la lista al contrario |
| Quanti sono | `len(lista)` | Numero elementi | Contare le teste |

---

*Generato dalla skill `python-crash-course` (Ch 3) installata in questo repository.*
