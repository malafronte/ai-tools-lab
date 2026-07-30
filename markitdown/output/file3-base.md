Esercizio Polveri con Enum

using System;

namespace GestionePolveri

{

    // Definizione dell'Enum fuori dal Main o fuori dalla classe Program

    // I valori partono automaticamente da 0 (Lunedi=0, Martedi=1, ecc.)

    public enum GiorniSettimana

    {

        Lunedi,

        Martedi,

        Mercoledi,

        Giovedi,

        Venerdi,

        Sabato,

        Domenica

    }

    class Program

    {

        static void Main(string[] args)

        {

            // Definizione array

            double[] polveri = new double[7];

            // --- 1. CARICAMENTO LIVELLI INQUINANTI ---

            Console.WriteLine("=== INSERIMENTO DATI ===");

            // Utilizziamo polveri.Length che corrisponde al numero di giorni

            for (int i = 0; i < polveri.Length; i++)

            {

                bool corretto = false;

                double livello;

                do

                {

                    // MODIFICA: Casting diretto (GiorniSettimana)i per stampare il nome del giorno

                    Console.Write($"Inserisci il livello di polveri per {(GiorniSettimana)i}: ");

                    corretto = double.TryParse(Console.ReadLine(), out livello);

                    if (!corretto)

                    {

                        Console.WriteLine(">> Errore: Devi inserire un numero.");

                    }

                    else if (livello < 0 || livello > 200.0)

                    {

                        Console.WriteLine(">> Errore: Inserisci un valore compreso tra 0 e 200.0 mcg.");

                    }

                } while (!corretto || livello < 0 || livello > 200.0);

                polveri[i] = livello;

            }

            // --- 2. CALCOLO MEDIA SETTIMANALE ---

            double somma = 0;

            foreach (var livelloGiornaliero in polveri)

            {

                somma += livelloGiornaliero;

            }

            double media = somma / polveri.Length;

            Console.WriteLine($"\n--------------------------------------------");

            Console.WriteLine($"Livello medio settimanale: {media:F2} mcg");

            // --- 3. GIORNO CON LIVELLO MASSIMO ---

            double valoreMassimo = polveri[0];

            int indiceMax = 0;

            for (int i = 1; i < polveri.Length; i++)

            {

                if (polveri[i] > valoreMassimo)

                {

                    valoreMassimo = polveri[i];

                    indiceMax = i;

                }

            }

            // MODIFICA: Rimossa la switch lunga.

            // Convertiamo direttamente l'indice nel valore Enum corrispondente.

            GiorniSettimana giornoMax = (GiorniSettimana)indiceMax;

            Console.WriteLine($"Picco massimo registrato: {giornoMax} con {valoreMassimo} mcg");

            // --- 4. GIORNI SOPRA LA MEDIA (CONTEGGIO) ---

            int contaGiorni = 0;

            for (int i = 0; i < polveri.Length; i++)

            {

                if (polveri[i] > media)

                {

                    contaGiorni++;

                }

            }

            Console.WriteLine($"Giorni con valori superiori alla media: {contaGiorni}");

            // --- 5. ELENCO DETTAGLIATO GIORNI SOPRA LA MEDIA ---

            if (contaGiorni > 0)

            {

                Console.WriteLine("\nDettaglio giorni critici (sopra la media):");

                for (int i = 0; i < polveri.Length; i++)

                {

                    if (polveri[i] > media)

                    {

                        // MODIFICA: Anche qui rimossa la switch.

                        // Il casting (GiorniSettimana)i stampa automaticamente "Lunedi", "Martedi", ecc.

                        Console.WriteLine($"- {(GiorniSettimana)i}: {polveri[i]} mcg");

                    }

                }

            }

            else

            {

                Console.WriteLine("\nNessun giorno ha superato la media settimanale.");

            }

            // Pausa finale

            Console.WriteLine("\nPremi un tasto per terminare...");

            Console.ReadKey();

        }

    }

}

**Sportello Bancomat**

Questo programma simula un semplice **Sportello Bancomat**. Include:

1. Un enum per definire le operazioni possibili.
2. Un ciclo do-while per mantenere il programma in esecuzione finché l'utente non sceglie di uscire.
3. Enum.TryParse per convertire l'input (stringa) nell'enumeratore in modo sicuro.
4. Uno switch per gestire la logica delle varie opzioni.

**Codice C#**

using System;

namespace EsempioMenuConsole

{

    // 1. Definizione dell'Enum per le opzioni del menu

    // Assegnamo '1' al primo valore per facilitare la scelta numerica dell'utente

    public enum OpzioneMenu

    {

        VisualizzaSaldo = 1,

        Deposita,

        Preleva,

        Esci

    }

    class Program

    {

        static void Main(string[] args)

        {

            // Variabile per memorizzare la scelta corrente convertita in Enum

            OpzioneMenu sceltaUtente;

            // Variabile di esempio per simulare un conto

            decimal saldo = 1000.00m;

            Console.WriteLine("=== BENVENUTO ALLO SPORTELLO BANCOMAT ===");

            // 2. Ciclo do-while: esegue il blocco almeno una volta e ripete finché non si sceglie 'Esci'

            do

            {

                // Disegna il menu a video

                Console.WriteLine("\nScegli un'operazione:");

                Console.WriteLine($"{(int)OpzioneMenu.VisualizzaSaldo} - Visualizza Saldo");

                Console.WriteLine($"{(int)OpzioneMenu.Deposita} - Deposita Denaro");

                Console.WriteLine($"{(int)OpzioneMenu.Preleva} - Preleva Denaro");

                Console.WriteLine($"{(int)OpzioneMenu.Esci} - Esci");

                Console.Write("Inserisci la tua scelta: ");

                // Lettura dell'input come stringa

                string input = Console.ReadLine();

                // 3. Conversione da Stringa a Enum con TryParse

                // Parametri:

                // - input: la stringa digitata dall'utente

                // - true: ignora la distinzione tra maiuscole/minuscole (utile se l'utente scrive "esci" invece di "4")

                // - out sceltaUtente: se la conversione riesce, mette qui il risultato

                bool conversioneRiuscita = Enum.TryParse(input, true, out sceltaUtente);

                // Controllo validità:

                // Se la conversione fallisce O se il numero è fuori dai valori definiti nell'Enum

                if (!conversioneRiuscita || !Enum.IsDefined(typeof(OpzioneMenu), sceltaUtente))

                {

                    Console.WriteLine(">> Errore: Opzione non valida. Riprova.");

                    // Resettiamo la scelta a un valore neutro per non uscire dal ciclo accidentalmente

                    sceltaUtente = 0;

                    continue; // Torna all'inizio del ciclo

                }

                // 4. Switch case basato sull'Enum

                switch (sceltaUtente)

                {

                    case OpzioneMenu.VisualizzaSaldo:

                        Console.WriteLine($"\n>> Il tuo saldo attuale è: {saldo:C}");

                        break;

                    case OpzioneMenu.Deposita:

                        Console.Write("\nQuanto vuoi depositare? ");

                        if (decimal.TryParse(Console.ReadLine(), out decimal deposito) && deposito > 0)

                        {

                            saldo += deposito;

                            Console.WriteLine($">> Deposito effettuato. Nuovo saldo: {saldo:C}");

                        }

                        else

                        {

                            Console.WriteLine(">> Importo non valido.");

                        }

                        break;

                    case OpzioneMenu.Preleva:

                        Console.Write("\nQuanto vuoi prelevare? ");

                        if (decimal.TryParse(Console.ReadLine(), out decimal prelievo) && prelievo > 0)

                        {

                            if (prelievo <= saldo)

                            {

                                saldo -= prelievo;

                                Console.WriteLine($">> Prelievo effettuato. Nuovo saldo: {saldo:C}");

                            }

                            else

                            {

                                Console.WriteLine(">> Fondi insufficienti!");

                            }

                        }

                        else

                        {

                            Console.WriteLine(">> Importo non valido.");

                        }

                        break;

                    case OpzioneMenu.Esci:

                        Console.WriteLine("\n>> Grazie per aver usato il nostro servizio. Arrivederci!");

                        break;

                    // Il default non dovrebbe essere raggiunto grazie al controllo 'Enum.IsDefined' sopra,

                    // ma è buona norma lasciarlo.

                    default:

                        Console.WriteLine("\n>> Scelta non riconosciuta.");

                        break;

                }

            } while (sceltaUtente != OpzioneMenu.Esci);

            // Attende un tasto prima di chiudere la finestra

            Console.WriteLine("\nPremi un tasto per chiudere...");

            Console.ReadKey();

        }

    }

}

**Punti chiave del codice**

1. OpzioneMenu (Enum):

Definisce chiaramente le opzioni. Impostando VisualizzaSaldo = 1, gli altri elementi verranno numerati automaticamente in sequenza (2, 3, 4). Questo rende il menu più naturale per l'utente (che preme 1 invece di 0).

1. Enum.TryParse:

Questa è la parte cruciale che hai richiesto.

* + Accetta sia il **numero** (es. "4") sia il **nome** (es. "Esci").
  + Grazie al parametro ignoreCase: true, l'utente può scrivere "esci", "ESCI" o "Esci" e funzionerà ugualmente.
  + Restituisce true se la stringa può essere convertita nel tipo dell'Enum, evitando le eccezioni che genererebbe un Enum.Parse classico.

1. Validazione Extra (Enum.IsDefined):

TryParse ha un comportamento particolare: se l'utente digita "99", TryParse potrebbe convertirlo con successo in un oggetto Enum con valore 99, anche se non esiste l'opzione "99" nel tuo codice. L'aggiunta di Enum.IsDefined garantisce che l'utente abbia inserito esattamente uno dei valori previsti (1, 2, 3 o 4).

1. Ciclo do-while:

La condizione while (sceltaUtente != OpzioneMenu.Esci); si trova alla fine, garantendo che il menu venga mostrato almeno una volta e si ripeta finché l'utente non seleziona esplicitamente l'opzione di uscita.

**Esercizio 1: Il Distributore Automatico (Array paralleli + Enum come indice)**

**Obiettivo didattico:** Capire la corrispondenza tra il valore intero di un enum e l'indice di un array.

Traccia:

Crea un programma che simuli un distributore di bevande.

1. Definisci un enum chiamato TipoBevanda con i valori: Acqua, Caffe, Tè, Succo.
2. Nel Main, crea due array paralleli di dimensione 4 (o usa Enum.GetNames(...).Length se lo sanno usare, altrimenti dimensione fissa):
   * double[] prezzi: contiene i prezzi delle bevande.
   * int[] scorte: contiene il numero di lattine disponibili per ogni bevanda (inizializzalo con valori a piacere, es. 5 per tipo).
3. Mostra un menu all'utente usando i nomi dell'enum e il relativo prezzo (recuperato dall'array prezzi usando il casting (int)nomeEnum).
4. Chiedi all'utente cosa vuole comprare (input stringa convertito con Enum.TryParse).
5. Se la bevanda è disponibile (scorte > 0), decrementa la scorta e comunica l'acquisto e il prezzo. Altrimenti, comunica che è esaurita.
6. Il tutto in un ciclo do-while finché l'utente non decide di smettere.

Punto chiave:

Scrivere qualcosa come: prezzi[(int)sceltaUtente] per ottenere il prezzo corretto senza fare una lunga serie di if.

**Esercizio 2: La Sala Cinema (Matrici + Enum come tipo di dato)**

**Obiettivo didattico:** Utilizzare un enum come tipo di dato all'interno di una matrice per rappresentare stati diversi.

Traccia:

Crea un programma per gestire le prenotazioni di una piccola sala cinema (es. 5 file x 5 poltrone).

1. Definisci un enum chiamato StatoPosto con i valori: Libero, Occupato, Guasto.
2. Crea una matrice StatoPosto[,] sala di dimensioni 5x5.
3. All'avvio, inizializza la sala:
   * Tutti i posti Libero.
   * Imposta manualmente un paio di posti come Guasto (es. posizione 0,0 e 4,4).
   * Imposta un paio di posti come Occupato.
4. All'interno di un ciclo, mostra la mappa della sala a video:
   * Usa due cicli for annidati.
   * Usa uno switch per stampare un simbolo diverso in base allo stato: [ L ] per Libero, [ X ] per Occupato, [ ! ] per Guasto.
5. Chiedi all'utente di inserire Fila e Colonna per prenotare.
6. Controlla se il posto scelto è Libero. In tal caso, cambia lo stato nella matrice a Occupato. Se è già occupato o guasto, dai un errore.

**Soluzioni**

**Soluzione Esercizio 1 (Distributore)**

C#

using System;

public enum TipoBevanda

{

Acqua, // 0

Caffe, // 1

Te, // 2

Succo, // 3

Esci // 4

}

class Program

{

static void Main(string[] args)

{

// Array paralleli indicizzati tramite l'Enum

double[] prezzi = { 1.00, 0.50, 1.20, 1.50, 0.0 }; // L'ultimo prezzo è dummy per "Esci"

int[] scorte = { 5, 5, 2, 0, 0 };

TipoBevanda scelta;

do

{

Console.Clear();

Console.WriteLine("=== DISTRIBUTORE ===");

// Stampiamo il menu dinamicamente

// Nota: lo studente può farlo anche riga per riga se il ciclo su enum è troppo complesso

Console.WriteLine($"0 - Acqua ({prezzi[(int)TipoBevanda.Acqua]} euro)");

Console.WriteLine($"1 - Caffè ({prezzi[(int)TipoBevanda.Caffe]} euro)");

Console.WriteLine($"2 - Tè ({prezzi[(int)TipoBevanda.Te]} euro)");

Console.WriteLine($"3 - Succo ({prezzi[(int)TipoBevanda.Succo]} euro)");

Console.WriteLine("4 - Esci");

Console.Write("\nScegli bevanda: ");

string input = Console.ReadLine();

// Parsing

if (Enum.TryParse(input, out scelta) && Enum.IsDefined(typeof(TipoBevanda), scelta))

{

if (scelta == TipoBevanda.Esci) break;

// Uso l'enum come indice dell'array

int indice = (int)scelta;

if (scorte[indice] > 0)

{

Console.WriteLine($"Hai scelto: {scelta}. Inserire {prezzi[indice]:C}");

scorte[indice]--; // Decremento scorta

Console.WriteLine("Erogazione in corso... Fatto!");

}

else

{

Console.WriteLine($"Mi dispiace, {scelta} è esaurito.");

}

}

else

{

Console.WriteLine("Selezione non valida.");

}

Console.WriteLine("Premi un tasto per continuare...");

Console.ReadKey();

} while (scelta != TipoBevanda.Esci);

}

}

**Soluzione Esercizio 2 (Cinema Matrix)**

C#

using System;

public enum StatoPosto

{

Libero,

Occupato,

Guasto

}

class Program

{

static void Main(string[] args)

{

// Matrice di Enum

StatoPosto[,] sala = new StatoPosto[5, 5];

// Inizializzazione manuale di alcuni casi particolari

sala[0, 0] = StatoPosto.Guasto;

sala[2, 2] = StatoPosto.Occupato;

sala[2, 3] = StatoPosto.Occupato;

while (true)

{

Console.Clear();

Console.WriteLine("=== SCHERMO CINEMA ===");

// Stampa matrice

for (int i = 0; i < 5; i++) // Righe

{

for (int j = 0; j < 5; j++) // Colonne

{

switch (sala[i, j])

{

case StatoPosto.Libero:

Console.Write("[ L ] ");

break;

case StatoPosto.Occupato:

Console.ForegroundColor = ConsoleColor.Red;

Console.Write("[ X ] ");

Console.ResetColor();

break;

case StatoPosto.Guasto:

Console.ForegroundColor = ConsoleColor.DarkGray;

Console.Write("[ ! ] ");

Console.ResetColor();

break;

}

}

Console.WriteLine(); // A capo fine riga

}

Console.WriteLine("\nInserisci Riga (0-4) o -1 per uscire:");

if (int.TryParse(Console.ReadLine(), out int riga) && riga == -1) break;

Console.WriteLine("Inserisci Colonna (0-4):");

int.TryParse(Console.ReadLine(), out int col);

// Controllo range array

if (riga >= 0 && riga < 5 && col >= 0 && col < 5)

{

// Logica con Enum

if (sala[riga, col] == StatoPosto.Libero)

{

sala[riga, col] = StatoPosto.Occupato;

Console.WriteLine("Prenotazione effettuata!");

}

else

{

Console.WriteLine($"Impossibile prenotare. Il posto è {sala[riga, col]}.");

}

}

else

{

Console.WriteLine("Coordinate non valide.");

}

Console.ReadKey();

}

}

}