# Google Colab — guida operativa (come funziona, come caricare un notebook)

Guida introduttiva a **Google Colab**: come funziona, come si apre e si carica
un **notebook Python**, e come eseguirlo. Chiude con i riferimenti alle guide e
ai tutorial ufficiali e con le note pratiche per il caso del laboratorio
(pipeline Manim+TTS su Colab).

---

## 1. Come funziona Colab

Colab è un servizio di **notebook Jupyter nel cloud**: ogni documento (`.ipynb`)
è un elenco di **celle** — di codice Python o di testo/Markdown — eseguite da un
kernel Python che gira su una **VM Linux effimera** allocata per la sessione.

Modello mentale:

- **Sessione ≈ kernel Jupyter su una VM affittata.** Alla prima esecuzione
  Colab alloca il runtime (CPU o GPU/TPU, se richiesto e disponibile). Il
  kernel **persiste** tra le celle: import, variabili e definizioni restano in
  memoria finché la sessione è viva.
- **Ambiente effimero.** La VM viene distrutta alla chiusura/inattività: a ogni
  nuova sessione vanno reinstallati i pacchetti e riscaricati i modelli →
  le celle di setup vanno scritte **idempotenti** (rieseguibili senza errori).
- **Filesystem di lavoro:** la cartella di lavoro è `/content`. I file caricati
  o scaricati vivono lì; Google Drive va montato esplicitamente
  (`drive.mount`) se serve.
- **Timeout.** La sessione libera scade dopo ~12 h e in caso di inattività
  (~90 min, ordine di grandezza; i dettagli sono nella FAQ — vedi
  [`README.md`](README.md)). Il codice che non termina e non genera output può
  essere considerato "inattivo".

## 2. Aprire un notebook

Colab si apre da un qualsiasi browser (Chrome, Firefox, Safari) con un account
Google. Modi principali:

| Modalità | Come |
| --- | --- |
| **Nuovo notebook vuoto** | <https://colab.research.google.com/> → *New notebook* |
| **Da GitHub** (consigliato) | `https://colab.research.google.com/github/<org>/<repo>/blob/<percorso>.ipynb` — apre il notebook del repo in una vista editabile |
| **Da Google Drive** | caricare il `.ipynb` in Drive e aprirlo con "Apri con Colaboratory" |
| **Upload di un file locale** | File → *Upload notebook* (vedi §3) |
| **Da un notebook locale Jupyter** | esportare come `.ipynb` e caricarlo |

## 3. Caricare un notebook Python dentro Colab

Un notebook Python è un file `.ipynb`. Due modalità equivalenti per caricarlo
"dentro Colab":

### 3.1 Upload del file (File → Upload notebook)

1. Apri <https://colab.research.google.com/>;
2. menu **File → Upload notebook** (oppure, dalla schermata iniziale,
   *Upload*);
3. seleziona il `.ipynb` dal tuo computer: si apre una nuova scheda con il
   notebook caricato;
4. esegui le celle con <kbd>Shift</kbd>+<kbd>Enter</kbd> (la prima esecuzione
   alloca il runtime).

> Nota: il notebook **non viene salvato automaticamente su Drive** finché non
> scegli *File → Save a copy in Drive*. Per i notebook distribuiti dal repo
> conviene invece la modalità GitHub (§3.2), che non richiede upload.

### 3.2 Apertura diretta da GitHub (un click, zero upload)

Se il notebook è versionato su GitHub, basta l'URL:

```
https://colab.research.google.com/github/<org>/<repo>/blob/<percorso>.ipynb
```

Esempio (notebook del corso, variante VoiceStudio):

```
https://colab.research.google.com/github/<org>/mooc-agentic-ai/blob/main/row-material/sezione-3/attività-3-teorema-in-scena-con-manim/manim-voice-studio/colab/produzione_completa_colab.ipynb
```

Colab apre una **copia editabile** del notebook: si può eseguire e modificare
senza riscrivere il file originale sul repo.

### 3.3 Caricare anche i dati/file ausiliari

Se il notebook ha bisogno di altri file (script, JSON, modelli), due opzioni:

- **Upload nella sessione** (cella `files.upload()` di Colab, o File → Upload
  in runtime): i file finiscono nella VM effimera (`/content`);
- **Google Drive montato** (`from google.colab import drive; drive.mount(...)`):
  i file restano su Drive e la VM vi accede.

Nel caso dei notebook del corso, il notebook stesso **scarica e installa tutto**
(VoiceStudio, modelli, script) in modo idempotente: non serve caricare nulla.

## 4. Primo esperimento guidato

1. Apri un nuovo notebook (https://colab.research.google.com/ → *New notebook*).
2. In una cella di codice scrivi:

   ```python
   print("Hello from Colab!")
   ```

   ed esegui con <kbd>Shift</kbd>+<kbd>Enter</kbd> → appare `Hello from Colab!`.
3. Controlla l'hardware assegnato (GPU se disponibile):

   ```python
   import torch
   print("CUDA:", torch.cuda.is_available())
   if torch.cuda.is_available():
       print(torch.cuda.get_device_name(0))
   ```

   Se la GPU non serve, disattivala: **Runtime → Change runtime type →
   Hardware accelerator → None** (vedi i limiti nel `README.md`).
4. Installa un pacchetto nella sessione:

   ```python
   !pip install -q requests
   ```

## 5. Riferimenti: tutorial e guide ufficiali

- **Welcome to Colaboratory** — il tutorial introduttivo incluso in Colab:
  <https://colab.research.google.com/notebooks/welcome.ipynb>
- **Overview of Colaboratory Features**:
  <https://colab.research.google.com/notebooks/basic_features_overview.ipynb>
- **Guide to GPU** (TensorFlow with GPU):
  <https://colab.research.google.com/notebooks/gpu.ipynb>
- **Guide to TPU**:
  <https://colab.research.google.com/notebooks/tpu.ipynb>
- **Importing libraries**:
  <https://colab.research.google.com/notebooks/snippets/importing_libraries.ipynb>
- **Local runtimes** (usare una VM locale come backend Colab):
  <https://research.google.com/colaboratory/local-runtimes.html>
- **FAQ** (risorse, limiti, attività non consentite):
  <https://research.google.com/colaboratory/faq.html>
- **Notebook GitHub demo** (come funziona l'apertura da GitHub):
  <https://colab.research.google.com/github/googlecolab/colabtools/blob/master/notebooks/colab-github-demo.ipynb>

## 6. Note pratiche per il caso del laboratorio

I notebook della pipeline Manim+TTS del corso sono **self-contained**: installano
l'ambiente (Manim + LaTeX + VoiceStudio nella stessa VM), generano la voce,
renderizzano le 4 scene, montano video+SRT+fermate ed eseguono i test. Note
operative:

- **Disco**: l'installazione di VoiceStudio richiede ~17 GB (inclusi torch
  cu128 e il modello OmniVoice); su Colab la VM ha ~100 GB effimeri, quindi
  non è un problema, ma il download va rifatto a ogni sessione → le celle
  sono idempotenti e pre-scaricano i modelli.
- **GPU**: per il render la GPU non è obbligatoria (CPU ok, più lenta); per
  VoiceStudio selezionare `Runtime → Change runtime type → T4 GPU` se
  disponibile, altrimenti gira anche su CPU.
- **Font**: su Colab il testo delle scene usa `FONT_PROSA=DejaVu Serif`
  (Cambria è Windows-only); la matematica (MathTex) è identica.
- **Durata sessione**: pipeline complete di render (`-qh`) possono richiedere
  decine di minuti: restare entro le 12 h del gratuito e preferire `-qm` per i
  collaudi su CPU (dettagli limiti nel `README.md`).
- **Recupero risultato**: i notebook producono uno zip con video/SRT/fermate da
  scaricare, oppure li salvano su Drive se montato.

---

Riferimenti di cartella: [`README.md`](README.md) (cos'è Colab e limiti),
[`agenti-ai.md`](agenti-ai.md) (interazione con Colab per agenti AI).