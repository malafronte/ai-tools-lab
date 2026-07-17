# Classi in Python — Spiegazione per studenti con analogie

Basato sul **Chapter 9: Classes** di *Python Crash Course, 3rd Ed.* (Eric Matthes).
Stile analogico dell'autore: esempi concreti, graduali, dal mondo reale.

---

## Livello 1 — La classe è uno stampino, l'istanza è il biscotto

L'analogia che usa Eric Matthes nel libro:

> **Una classe è uno stampino per biscotti. Le istanze sono i biscotti.**

Lo stampino definisce la **forma** (cuore, stella, albero di Natale).
Con quello stampino puoi fare **migliaia di biscotti**, e ogni biscotto
è un oggetto separato — puoi glassarlo diversamente, aggiungere
codette, o mangiartelo senza che gli altri biscotti spariscano.

```python
# Stampino (classe)
class Biscotto:
    def __init__(self, forma, glassa):
        self.forma = forma
        self.glassatura = glassa

    def descrivi(self):
        return f"Biscotto a forma di {self.forma} con glassa {self.glassatura}"

# Biscotti (istanze)
b1 = Biscotto("cuore", "rosa")
b2 = Biscotto("stella", "gialla")
b3 = Biscotto("albero", "verde")

print(b1.descrivi())   # Biscotto a forma di cuore con glassa rosa
print(b2.descrivi())   # Biscotto a forma di stella con glassa gialla
print(b3.descrivi())   # Biscotto a forma di albero con glassa verde
```

**Classe** = lo stampino (esiste una volta sola, definisce la forma).
**Istanza** = un biscotto vero (ne puoi fare quanti vuoi, ognuno diverso).

---

## Livello 2 — Il cane Dog (l'esempio del libro)

Eric Matthes apre il capitolo con un esempio che chiunque capisce:

```python
class Dog:
    """Un modello semplice di cane."""

    def __init__(self, name, age):
        self.name = name   # ogni cane ha un nome
        self.age = age     # ogni cane ha un'età

    def sit(self):
        print(f"{self.name} is now sitting.")

    def roll_over(self):
        print(f"{self.name} rolled over!")
```

Ora creiamo cani veri (istanze):

```python
willie = Dog('Willie', 6)      # Willie, 6 anni
print(willie.name)              # Willie
willie.sit()                    # Willie is now sitting.

luna = Dog('Luna', 2)           # Luna, 2 anni
print(luna.age)                 # 2
luna.roll_over()                # Luna rolled over!
```

**Perché funziona come metafora didattica:**

| Concetto astratto | Esempio concreto del cane |
|---|---|
| Classe | La definizione "cane" — tutti i cani hanno nome, età, sanno sedersi |
| Istanza | Willie — un cane specifico con nome "Willie" e 6 anni |
| Attributo | `willie.name` = "Willie" — una caratteristica del cane |
| Metodo | `willie.sit()` — un'azione che il cane può compiere |

---

## Livello 3 — Lo smartphone (esempio più vicino ai ragazzi)

Una classe può modellare **qualunque cosa gli studenti usano ogni giorno**:

```python
class Smartphone:
    def __init__(self, marca, modello, batteria=100):
        self.marca = marca
        self.modello = modello
        self.batteria = batteria
        self.acceso = True

    def ricarica(self, percentuale):
        self.batteria = min(100, self.batteria + percentuale)
        print(f"Batteria al {self.batteria}%")

    def spegni(self):
        self.acceso = False
        print(f"{self.marca} {self.modello} spento.")
```

Due studenti, due smartphone diversi:

```python
telefono_anna = Smartphone("iPhone", "16 Pro", 45)
telefono_luca = Smartphone("Samsung", "Galaxy S25", 80)

telefono_anna.ricarica(30)     # Batteria al 75%
telefono_luca.spegni()         # Samsung Galaxy S25 spento.
```

**Stessa classe (`Smartphone`)**, istanze diverse con dati diversi.
Anna può ricaricare il suo iPhone senza influenzare il Samsung di Luca.

---

## Livello 4 — Il costruttore `__init__` (la "ricetta")

Quando crei un'istanza, Python chiama automaticamente il metodo
speciale `__init__`. Eric Matthes lo spiega così:

> `__init__` è il **costruttore** — viene eseguito **automaticamente**
> ogni volta che crei una nuova istanza. Serve per preparare l'oggetto
> con i suoi dati iniziali.

```python
class Studente:
    def __init__(self, nome, cognome, classe):
        """This runs AUTOMATICALLY when you create a student."""
        self.nome = nome
        self.cognome = cognome
        self.classe = classe
        self.voti = []       # default: lista vuota
        self.presenze = 0    # default: 0

    def presente(self):
        self.presenze += 1

    def aggiungi_voto(self, voto):
        self.voti.append(voto)

    def media(self):
        if not self.voti:
            return 0
        return sum(self.voti) / len(self.voti)
```

Creare studenti:

```python
alice = Studente("Alice", "Rossi", "3B")
luca = Studente("Luca", "Bianchi", "3B")

alice.presente()
alice.presente()
alice.aggiungi_voto(8)
alice.aggiungi_voto(7)

luca.presente()
luca.aggiungi_voto(6)

print(f"{alice.nome}: {alice.presenze} presenze, media {alice.media():.1f}")
print(f"{luca.nome}: {luca.presenze} presenze, media {luca.media():.1f}")
```

**Nota**: `self` è sempre il primo parametro di ogni metodo.
Eric Matthes lo chiama "il riferimento all'istanza corrente" —
quando chiami `alice.presente()`, Python passa automaticamente
`alice` come `self`.

---

## Livello 5 — Ereditarietà: "è un" (is-a)

Un concetto che gli studenti capiscono subito con animali o veicoli:

```python
# Classe padre/base
class Animale:
    def __init__(self, nome):
        self.nome = nome

    def verso(self):
        return "..."

# Classe figlia — Cane È UN Animale
class Cane(Animale):
    def verso(self):
        return "Bau!"

# Classe figlia — Gatto È UN Animale
class Gatto(Animale):
    def verso(self):
        return "Miao!"

fido = Cane("Fido")
felix = Gatto("Felix")

print(f"{fido.nome} fa {fido.verso()}")    # Fido fa Bau!
print(f"{felix.nome} fa {felix.verso()}")  # Felix fa Miao!
```

Eric Matthes usa lo stesso schema con `Car` → `ElectricCar`:

```python
class Car:
    def __init__(self, make, model, year):
        self.make = make
        self.model = model
        self.year = year

    def descrivi(self):
        return f"{self.year} {self.make} {self.model}"

class Elettrica(Car):
    def __init__(self, make, model, year):
        super().__init__(make, model, year)   # <-- chiama il costruttore del genitore
        self.batteria = 40                    # attributo extra

tesla = Elettrica("Tesla", "Model 3", 2025)
print(tesla.descrivi())    # 2025 Tesla Model 3  (metodo ereditato!)
print(tesla.batteria)      # 40  (attributo nuovo)
```

**`super().__init__()`** — Eric Matthes lo spiega come:
> "La riga che dice a Python di chiamare il metodo `__init__` della
> classe genitore, così la classe figlia eredita tutti gli attributi
> del genitore senza doverli riscrivere."

---

## Livello 6 — Composizione: "ha un" (has-a)

Non tutto è ereditarietà. A volte un oggetto **contiene** un altro oggetto:

```python
class Processore:
    def __init__(self, modello, velocita_ghz):
        self.modello = modello
        self.velocita = velocita_ghz

class Computer:
    def __init__(self, marca, processore_modello, velocita):
        self.marca = marca
        self.processore = Processore(processore_modello, velocita)  # <-- composizione

pc = Computer("Asus", "Intel i7", 3.5)
print(pc.processore.modello)     # Intel i7
print(pc.processore.velocita)    # 3.5
```

Eric Matthes usa `Battery` dentro `ElectricCar`:

```python
class Battery:
    def __init__(self, size=40):
        self.size = size

    def autonomia(self):
        return self.size * 4  # km

class ElectricCar(Car):
    def __init__(self, make, model, year):
        super().__init__(make, model, year)
        self.batteria = Battery(75)   # composizione!

mia_auto = ElectricCar("Nissan", "Leaf", 2024)
print(mia_auto.batteria.autonomia())  # 300 km
```

**Regola d'oro di Eric Matthes:**
> Usa **ereditarietà** per "è un" (ElectricCar **è una** Car).
> Usa **composizione** per "ha un" (ElectricCar **ha una** Battery).

---

## Riepilogo visuale

| Concetto | Analogo nel mondo reale | Codice |
|---|---|---|
| **Classe** | Stampino per biscotti | `class Biscotto:` |
| **Istanza** | Un biscotto vero | `b = Biscotto("cuore", "rosa")` |
| **Attributo** | Caratteristica (forma, colore) | `b.forma` |
| **Metodo** | Azione (glassare, mangiare) | `b.descrivi()` |
| **`__init__`** | La ricetta che si esegue quando accendi la macchina | `def __init__(self, ...)` |
| **`self`** | "Questo oggetto qui" | primo parametro di ogni metodo |
| **Ereditarietà** | Figlio che assomiglia al genitore + ha qualcosa in più | `class Cane(Animale):` |
| **Composizione** | Computer che *ha* un processore al suo interno | `self.processore = Processore()` |

---

## Glossario minimo per studenti

- **Classe**: il progetto, il blueprint, lo stampino. Si definisce con `class`.
- **Istanza**: l'oggetto concreto creato dalla classe. Si crea chiamando la classe come una funzione.
- **Attributo**: una variabile che appartiene all'istanza. Si accede con `oggetto.attributo`.
- **Metodo**: una funzione che appartiene alla classe. Si chiama con `oggetto.metodo()`.
- **`__init__`**: il metodo che prepara ogni nuova istanza. Eseguito automaticamente.
- **`self`**: il modo in cui un metodo fa riferimento "a se stesso". Python lo passa automaticamente.
- **Ereditarietà**: quando una classe prende tutte le caratteristiche di un'altra e ne aggiunge di nuove.
- **Composizione**: quando una classe contiene un'altra classe come attributo.

---

*Generato dalla skill `python-crash-course` (Ch 9) installata in questo repository.*
