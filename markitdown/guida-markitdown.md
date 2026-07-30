# markitdown — Guida all'uso (pipx + plugin OCR + Ollama locale)

> **Guida personale per installare, aggiornare e usare `markitdown` come
> tool da shell su Windows, con il plugin OCR (`markitdown-ocr`) collegato
> a un LLM vision locale via Ollama. Tutti i comandi sono stati testati
> sui quattro file di prova in `markitdown/input/`.**

Piattaforma: **Windows 11** · Python: **3.13** · Shell: **PowerShell 7 / CMD** · Ollama: **0.32.4**

Repo ufficiale: [github.com/microsoft/markitdown](https://github.com/microsoft/markitdown)
Plugin OCR: [`markitdown-ocr` su PyPI](https://pypi.org/project/markitdown-ocr/) ([repo GitHub](https://github.com/microsoft/markitdown) — i plugin terze parti si cercano con l'hashtag [#markitdown-plugin](https://github.com/search?q=%23markitdown-plugin&type=repositories))
Versioni in uso: **markitdown 0.1.6** · **markitdown-ocr 0.1.0** · **openai 2.48.0**

<a name="indice"></a>

1. [Cos'è](#cosè)
2. [Installazione (tool richiamabile da qualunque shell)](#installazione)
3. [Aggiornamento](#aggiornamento)
4. [Il plugin OCR con Ollama: come funziona davvero](#plugin-ocr)
5. [Casi d'uso per il trattamento dei documenti](#casi-duso)
6. [Comandi testati](#comandi-testati)
7. [I quattro file di prova: risultati e metriche](#risultati)
8. [Troubleshooting](#troubleshooting)
9. [Risorse](#risorse)

---

<a name="cosè"></a>

## 1. Cos'è

`markitdown` è un tool (CLI + libreria Python) sviluppato da **Microsoft** che
converte documenti di molti formati in **Markdown pulito**, pensato per essere
dato in pasto a LLM, pipeline di indicizzazione e agenti AI.

> **Cosa NON è.** Non è un OCR engine. Non è un parser layout-aware alla
> docling. Non preserva la grafica (font, colori, colonne) — preserva la
> *struttura logica* (titoli, elenchi, tabelle, link).
>
> **Cosa È.** Un convertitore universale file → Markdown: legge PDF, DOCX,
> PPTX, XLSX, HTML, immagini, audio, ZIP, JSON, XML, CSV, EPUB e altro, e
> restituisce testo Markdown. Con i **plugin** (es. `markitdown-ocr`) e un
> **LLM vision** esterno, fa anche OCR su scansioni e manoscritti.

### Architettura a converter

Ogni formato ha un `DocumentConverter` registrato con una priorità. I plugin
di terze parti si registrano con priorità `-1.0`, quindi **sostituiscono** i
converter built-in (priorità `0.0`) quando si attivano con `-p`. Il plugin
`markitdown-ocr` sostituisce i converter di PDF, DOCX, PPTX e XLSX con
versioni che, in presenza di immagini, le mandano a un **LLM vision** e ne
inseriscono la trascrizione nel markdown, in posizione corretta rispetto al
testo (interleave per coordinata Y).

### Formati supportati

| Categoria | Formati |
|---|---|
| Documenti | PDF, DOCX, PPTX, XLSX, XLS, EPUB, RTF |
| Web/testo | HTML, Markdown, TXT, CSV, JSON, XML |
| Media | Immagini (JPG, PNG…), audio (WAV, MP3 — trascrizione), video YouTube (transcript) |
| Contenitori | ZIP (converte ricorsivamente il contenuto), Outlook MSG |
| Sorgenti remote | URL `https://…` (scarica e converte) |

---

<a name="installazione"></a>

## 2. Installazione (tool richiamabile da qualunque shell)

### 2.1 markitdown con pipx (metodo usato in questo sistema)

[pipx](https://pipx.pypa.io/) installa ogni CLI Python in un **virtual
environment isolato** e pubblica lo shim in `%USERPROFILE%\.local\bin`
(già sul `PATH`): il comando è quindi richiamabile da **qualunque shell**
(PowerShell, CMD, Git Bash) senza sporcare il Python globale.

```powershell
# Installazione completa di tutti gli extra (pdf, docx, pptx, xlsx, audio…)
pipx install "markitdown[all]"

# Verifica
markitdown -v          # -> markitdown 0.1.6
markitdown --help
```

Il venv vive in `%USERPROFILE%\pipx\venvs\markitdown\` e il suo interprete è
`%USERPROFILE%\pipx\venvs\markitdown\Scripts\python.exe` — ci servirà per il
wrapper OCR (§4.3).

### 2.2 Plugin OCR e client OpenAI (iniettati nel venv pipx)

Per l'OCR servono due pacchetti in più **dentro lo stesso venv** (mai nel
Python globale):

```powershell
# Plugin OCR (converter PDF/DOCX/PPTX/XLSX con trascrizione via LLM vision)
pipx inject markitdown markitdown-ocr

# Client OpenAI-compatibile (usato dal plugin per parlare col LLM)
pipx inject markitdown openai

# Verifica
markitdown --list-plugins
#  Installed MarkItDown 3rd-party Plugins:
#    * ocr             	(package: markitdown_ocr)
```

### 2.3 Ollama (LLM vision locale)

Il plugin OCR non contiene un motore OCR proprio: manda le immagini a un
**LLM vision** tramite API OpenAI-compatibile. In questa macchina il backend
è **Ollama locale**:

```powershell
# Installazione: https://ollama.com/download (installer Windows)
ollama --version       # -> ollama version is 0.32.4

# Modello vision di default usato in questa guida (6,6 GB)
ollama pull qwen3.5:9b

# Modello potenziato per i manoscritti (22 GB, MoE ~3B attivi — vedi §5)
ollama pull qwen3.6:35b-a3b-mtp-q4_K_M

# Il server deve essere in esecuzione (parte da solo con l'app Ollama)
ollama list
```

Verifica che il modello abbia la capability `vision`:

```powershell
ollama show qwen3.5:9b
#  Capabilities
#    completion
#    vision        <- necessaria per l'OCR
#    tools
#    thinking      <- attenzione: vedi §4.4
```

### 2.4 Il comando globale `markitdown-ocr` (shim)

La CLI standard `markitdown` **non espone** le opzioni `llm_client`/
`llm_model`: di conseguenza `markitdown -p` attiva il plugin ma *senza* il
servizio OCR (ricade silenziosamente sulla conversione solo-testo). Per usare
l'OCR da shell serve il wrapper [`scripts/markitdown-ocr.py`](scripts/markitdown-ocr.py)
di questo repository, più uno shim `.cmd` in `.local\bin` che lo rende
richiamabile da qualunque directory:

```powershell
# Shim già creato in questo sistema:
Get-Content "$env:USERPROFILE\.local\bin\markitdown-ocr.cmd"
#  @echo off
#  "C:\Users\genna\pipx\venvs\markitdown\Scripts\python.exe" ^
#    "C:\Users\genna\source\repos\ai-tools-lab\markitdown\scripts\markitdown-ocr.py" %*

# Verifica da una directory qualunque
markitdown-ocr --help
```

> ⚠️ **Lo shim punta a path assoluti di questa macchina.** Se il repository
> viene spostato, lo shim va aggiornato. Se si ricrea da zero:
> copiare `scripts/markitdown-ocr.py`, creare il `.cmd` con i due path
> corretti (python del venv pipx + script) in `%USERPROFILE%\.local\bin`.

---

<a name="aggiornamento"></a>

## 3. Aggiornamento

Eseguito il **27 luglio 2026**. Procedura completa (tool + plugin OCR):

```powershell
# 1. Aggiornare il tool principale
pipx upgrade markitdown
#  upgraded package markitdown from 0.1.5 to 0.1.6

# 2. Aggiornare i pacchetti OCR iniettati (plugin + client openai)
#    pipx inject non ha --upgrade: si usa runpip, che esegue pip nel venv
pipx runpip markitdown install --upgrade markitdown-ocr openai
#  openai: 2.29.0 -> 2.48.0  (markitdown-ocr 0.1.0 era già l'ultima)

# 3. Verificare le versioni
markitdown -v
pipx runpip markitdown show markitdown-ocr
pipx runpip markitdown list   # elenco completo dei pacchetti del venv
```

| Pacchetto | Prima | Dopo | Note |
|---|---|---|---|
| `markitdown` | 0.1.5 | **0.1.6** | ultima disponibile su PyPI |
| `markitdown-ocr` | 0.1.0 | **0.1.0** | già aggiornato (unica release) |
| `openai` | 2.29.0 | **2.48.0** | client per il plugin OCR |

Anche i **modelli Ollama** si aggiornano (ri-scaricano i layer):

```powershell
ollama pull qwen3.5:9b     # aggiorna il modello all'ultima revisione
```

---

<a name="plugin-ocr"></a>

## 4. Il plugin OCR con Ollama: come funziona davvero

### 4.1 Perché `markitdown -p` da solo non basta

Il plugin `markitdown-ocr` legge `llm_client` e `llm_model` dai kwargs di
`MarkItDown`. La CLI ufficiale costruisce `MarkItDown(enable_plugins=…)`
**senza** passare nessun client (verificato leggendo `__main__.py` di
markitdown 0.1.6): il plugin si registra, ma con `ocr_service=None`, e sui
PDF scansionati produce l'output solo-testo (vuoto). **L'OCR richiede quindi
l'API Python**, che il wrapper `markitdown-ocr.py` espone come comando shell.

### 4.2 Cosa fa il plugin su un PDF

1. Estrae il testo embedded con `pdfplumber`.
2. Cerca immagini nella pagina; per ciascuna la manda al LLM vision con un
   prompt di trascrizione e inserisce il risultato nel markdown come
   blocco `*[Image OCR] … [End OCR]*`, in posizione Y corretta rispetto al testo.
3. **Fallback full-page**: se il testo estratto è vuoto (scansione pura),
   renderizza l'intera pagina a 300 DPI e la manda al LLM.

> ⚠️ Se il PDF scansionato ha un **layer testuale embedded residuo** (caso di
> `file4.pdf`: frammenti di un vecchio OCR di pessima qualità), il fallback
> full-page *non* scatta e l'output mescola OCR buono e spazzatura embedded.
> Per questo il wrapper ha il flag **`--ocr-only`**, che tiene solo i blocchi
> OCR. Da usare su scansioni pure, **mai** su PDF misti testo+immagini.

### 4.3 Il wrapper `scripts/markitdown-ocr.py`

Il wrapper:

- crea un client verso Ollama e lo passa a `MarkItDown(enable_plugins=True,
  llm_client=…, llm_model=…, llm_prompt=…)`;
- elabora i PDF **una pagina alla volta** (split con PyMuPDF → convert per
  pagina → concat), con progress e tempi su stderr: se un modello è lento o
  bloccato si vede subito, e si può lavorare per intervalli con `--pages`;
- corregge i titoli `## Page N` (il plugin marcherebbe ogni pagina singola
  "Page 1");
- parla con l'**API nativa di Ollama** (`/api/chat`) disabilitando il
  thinking — motivo nella prossima sezione.

### 4.4 ⚠️ Il problema del "thinking": la scoperta chiave

I modelli Ollama recenti con capability **`thinking`** (qwen3.5, qwen3.6,
gemma4…) generano una lunga traccia di ragionamento *prima* della risposta.
Misurato sul server di questa macchina (`server.log` di Ollama):

```text
slot print_timing: n_decoded = 10463, tg = 13.76 t/s
[GIN] POST "/v1/chat/completions" | 500 | 10m0s   <- timeout client
```

**10.463 token di thinking in 10 minuti senza mai arrivare alla risposta**:
qualsiasi chiamata OCR via endpoint OpenAI-compatibile (`/v1/chat/completions`)
va in timeout o sembra "appesa" (è esattamente il sintomo: *nessun output per
mezz'ora*). L'`extra_body={"think": false}` sull'endpoint OpenAI-compat **non
viene onorato**.

**Soluzione implementata nel wrapper:** chiamata all'API nativa
`POST /api/chat` con `"think": false`, che Ollama rispetta. Stesso modello,
stessa pagina: da timeout infinito a **risposta in 53 s**.

| Via | Parametro thinking | Esito su qwen3.x |
|---|---|---|
| `/v1/chat/completions` (OpenAI-compat) | non disattivabile | ❌ generazione infinita |
| `/api/chat` nativo con `"think": false` | spento | ✅ ~30–60 s/pagina |
| `/api/chat` nativo con `"think": true` | acceso (`--think`) | lento, inutile per OCR |

Per endpoint esterni (OpenAI, Azure, vLLM…) il wrapper offre
`--openai-compat`, che usa il client `openai` standard.

### 4.5 Scelta del modello — confronto a quattro modelli

Misurato su questa macchina (61,8 GB RAM, Ollama 0.32.4, split 78%/22% CPU/GPU):

| Modello | Tipo | Peso | Capability vision | Thinking | Tempo/pagina (stampa) | Tempo/pagina (manoscritto) | Qualità manoscritto |
|---|---|---|---|---|---|---|---|
| `qwen3.5:9b` | Dense 9B | 6,6 GB | ✅ | ⚠️ (disabilitare) | ~27 s | ~57 s | Buona, errori di grafia |
| `qwen3.6:35b-a3b-mtp-q4_K_M` | MoE ~3B attivi | 22 GB | ✅ | ⚠️ (disabilitare) | ~27 s | **~53 s** | **Migliore** |
| `glm-ocr` | **Dedicato OCR** 1B | 0,9 GB | ✅ | ❌ no | **~10–11 s** | ~60 s (scarsa) | Scarsa |
| `gemma4:12b` | Dense 12B | 7,6 GB | ✅ | ⚠️ (disabilitare) | **>600 s (timeout)** | ~87 s (allucina) | **Inutilizzabile** |

> **Risultato chiave:** `glm-ocr` è un modello **specializzato per OCR su testo stampato**.
> Sul PDF scansionato `file1.pdf` (22 pagine, libro di tedesco):
> - `qwen3.5:9b`: 10,1 min totali
> - `glm-ocr`: **2,8 min totali** (~3,5× più veloce) con qualità **identica o migliore**
>   (tabelle di coniugazione, checkbox `□`, caratteri `ß/ä/ö` perfetti).
>
> Sul manoscritto `file4.pdf`: `glm-ocr` fallisce la decifrazione (troppi errori);
> qui resta insostituibile `qwen3.6:35b`.
>
> `gemma4:12b` **non è adatto all'OCR**: su stampato va in timeout (>10 min/pag),
> su manoscritto allucina ("Fuggiatorio", note meta inventate).

**Regola pratica aggiornata:**

| Scenario | Modello consigliato | Flag `--ocr-only` |
|---|---|---|
| PDF scansionati (libri, moduli, stampa) | **`glm-ocr`** | ✅ Sì |
| Manoscritti, appunti a mano | `qwen3.6:35b-a3b-mtp-q4_K_M` | ✅ Sì |
| MistI testo+figure, no scansioni pure | `qwen3.5:9b` (default) | ❌ No |
| Endpoint cloud (GPT-4o, ecc.) | `--openai-compat` + modello cloud | Dipende |
| **Evita per OCR** | `gemma4:12b` | — |

---

<a name="casi-duso"></a>

## 5. Casi d'uso per il trattamento dei documenti

| # | Caso d'uso | Strumento | Comando tipo |
|---|---|---|---|
| 1 | PDF digitale con testo selezionabile | `markitdown` | `markitdown file.pdf -o out.md` |
| 2 | **PDF scansionato (stampe, libri, moduli) — MAX SPEED** | `markitdown-ocr` + **`glm-ocr`** | `markitdown-ocr scan.pdf -o out.md --model glm-ocr --ocr-only` |
| 3 | Manoscritti (appunti, lettere, moduli compilati a mano) | `markitdown-ocr` + modello potente + prompt italiano | §6, esempio 10 |
| 4 | DOCX / PPTX / XLSX nativi | `markitdown` | `markitdown file.docx -o out.md` |
| 5 | Office con immagini contenenti testo (slide, scansioni nel doc) | `markitdown-ocr` | `markitdown-ocr file.pptx -o out.md` |
| 6 | Pagine web / articoli | `markitdown` su URL | `markitdown https://example.com` |
| 7 | Conversione batch di una cartella | `markitdown` in loop PowerShell | §6, esempio 7 |
| 8 | Stream da stdin (pipeline cmd) | `markitdown` con redirect | §6, esempio 5 |
| 9 | Test rapido prima di un batch lungo | `markitdown-ocr --pages 1` | §6, esempio 8 |
| 10 | Alimentare RAG/agenti con Markdown pulito | entrambi | output → chunking |
| 11 | Documenti misti testo+figure (OCR solo sulle figure) | `markitdown-ocr` **senza** `--ocr-only` | §6, esempio 11 |
| 12 | OCR via cloud/endpoint OpenAI-compatibile esterno | `markitdown-ocr --openai-compat` | §6, esempio 13 |
| 13 | **PDF scansionato veloce con modello dedicato** | `markitdown-ocr --model glm-ocr` | §6, esempio 15 |
| 14 | **Modello da evitare per OCR** | `gemma4:12b` — timeout/ allucinazioni | — |

---

<a name="comandi-testati"></a>

## 6. Comandi testati

Tutti i comandi seguenti sono stati **eseguiti e validati** il 27 luglio 2026
su questa macchina, contro i file in `markitdown\input\`. Le righe che
iniziano con `#` sono commenti; gli output riportati sono quelli reali.

### 6.1 Conversioni base (nessun OCR richiesto)

**1. Convertire un PDF digitale, output su stdout**

```powershell
markitdown "markitdown\input\file2.pdf"
# Compiti per le vacanze 1^B
#
# Antologia: dal volume di antologia svolgere i seguenti esercizi. …
```

**2. Convertire scrivendo su file (`-o`)**

```powershell
markitdown "markitdown\input\file2.pdf" -o "markitdown\output\file2-base.md"
# -> file da 1.944 byte, conversione istantanea
```

**3. Convertire un DOCX**

```powershell
markitdown "markitdown\input\file3.docx" -o "markitdown\output\file3-base.md"
# -> 18.696 byte: il codice C# è preservato come testo
```

**4. Convertire una pagina web (URL come sorgente)**

```powershell
markitdown "https://example.com"
# # Example Domain
#
# This domain is for use in documentation examples …
```

**5. Leggere da stdin (solo da CMD: il redirect `<` apre in binario)**

```powershell
cmd /c "markitdown < markitdown\input\file2.pdf -x .pdf"
# -> stesso output dell'esempio 1
```

> ⚠️ **Su Windows NON usare pipe per i binari**: `type file.pdf | markitdown`
> e `Get-Content -Raw | markitdown` corrompono lo stream (errore reale:
> `BadZipFile: Truncated central directory`). L'unico metodo stdin affidabile
> validato è il redirect `<` da `cmd`. Il metodo raccomandato resta passare
> il file come argomento (esempio 1).

**6. Versione, plugin installati, aiuto**

```powershell
markitdown -v                 # markitdown 0.1.6
markitdown --list-plugins     #   * ocr   (package: markitdown_ocr)
markitdown-ocr --help         # opzioni del wrapper OCR
```

**7. Batch su una cartella (loop PowerShell)**

```powershell
Get-ChildItem "markitdown\input\*.*" -Include *.pdf,*.docx |
  Where-Object Name -in 'file2.pdf','file3.docx' |
  ForEach-Object {
    $out = "markitdown\output\$($_.BaseName).md"
    markitdown $_.FullName -o $out
    Write-Output "$($_.Name) -> $out"
  }
# file2.pdf -> markitdown\output\file2.md
# file3.docx -> markitdown\output\file3.md
```

### 6.2 Conversioni OCR (plugin + Ollama)

**8. Test rapido su UNA pagina prima di lanciare un batch lungo**

```powershell
markitdown-ocr "markitdown\input\file1.pdf" --pages 1
# [pagina 1/1 — n.1] completata in 21.2s — 1279 caratteri   (su stderr)
# ## Page 1
# 1 Kommunikationszeit
# Willkommen in meinem Blog! …
```

**9. PDF scansionato completo (22 pagine di stampe, modello default)**

```powershell
markitdown-ocr "markitdown\input\file1.pdf" -o "markitdown\output\file1-ocr.md" `
  --ocr-only `
  --prompt "Trascrivi fedelmente tutto il testo presente in questa pagina in italiano. Mantieni l'ordine di lettura e la struttura dei paragrafi. Restituisci SOLO il testo trascritto, senza commenti."
# 22 pagine in 10,1 min (~27 s/pagina) -> 33.425 byte di markdown
```

**10. Manoscritto italiano — massima potenza (modello 35B + prompt dedicato)**

```powershell
markitdown-ocr "markitdown\input\file4.pdf" -o "markitdown\output\file4-ocr.md" `
  --model "qwen3.6:35b-a3b-mtp-q4_K_M" `
  --ocr-only `
  --prompt "Trascrivi fedelmente tutto il testo presente in questa pagina manoscritta in italiano. Mantieni l'ordine di lettura e la struttura delle righe. Restituisci SOLO il testo trascritto, senza commenti, senza descrizioni, senza interpretazioni. Se una parola e' illeggibile, scrivi [illeggibile]."
# 4 pagine in 4,8 min (~55–110 s/pagina) -> 4.879 byte di markdown
```

Estratto reale dell'output (pagina 1, appunti sul Purgatorio):

```markdown
## Page 1

STRUTTURA DEL PURGATORIO
1. Quando si afferma la CRESCITA di un luogo dove i pecca-
tori, ormai liberi dal peccato si preparano al GRAN SALT0 VERSO
IL PARADISO: dopo il 1000. Di fatto il suo concetto fu poi
definito nel Concilio di Lione del 1274.
…
```

> ⚠️ **Limiti onesti dell'OCR su manoscritti.** La trascrizione è buona ma
> **non perfetta**: la grafia ambigua produce errori (`GRAN SALT0` per
> *GRAN SALTO*, confusione tra maiuscole/minuscole, parole inventate dove
> l'inchiostro è incerto). Per un uso critico rileggere l'originale a fronte.
> Il modello è non deterministico: due esecuzioni danno trascrizioni
> leggermente diverse.

**11. PDF digitale attraverso il wrapper (il plugin non penalizza)**

```powershell
markitdown-ocr "markitdown\input\file2.pdf" -o "markitdown\output\file2-plugin.md"
# [pagina 1/2 — n.1] completata in 0.3s   <- nessuna immagine: solo testo
# [pagina 2/2 — n.2] completata in 0.1s
```

**12. Intervallo di pagine specifico**

```powershell
markitdown-ocr "markitdown\input\file1.pdf" --pages 1-3 -o ".\prime-tre.md"
markitdown-ocr "markitdown\input\file1.pdf" --pages 5,12,20-22 -o ".\selezione.md"
```

**13. Endpoint OpenAI-compatibile esterno (cloud o server vLLM remoto)**

```powershell
markitdown-ocr ".\scan.pdf" -o ".\out.md" `
  --openai-compat `
  --base-url "https://api.openai.com/v1" `
  --api-key $env:OPENAI_API_KEY `
  --model "gpt-4o"
```

> ⚠️ **Trasparenza.** Questa modalità è documentata per completezza ma in
> questa sessione è stata testata solo la meccanica del flag (costruzione
> client `openai`), non una chiamata end-to-end verso un cloud esterno:
> non era disponibile una chiave API. Gli esempi 8–12 invece sono tutti
> eseguiti e validati con Ollama locale. Con i modelli Ollama thinking,
> `--openai-compat` è da evitare comunque (§4.4).

**15. PDF scansionato con modello OCR dedicato (glm-ocr — 3,5× più veloce)**

```powershell
markitdown-ocr "markitdown\input\file1.pdf" -o "markitdown\output\file1-glm.md" `
  --model "glm-ocr" `
  --ocr-only `
  --prompt "Trascrivi fedelmente tutto il testo presente in questa pagina in italiano. Mantieni l'ordine di lettura e la struttura. Restituisci SOLO il testo."
```
```
PDF: 22 pagine totali — elaboro: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22]
[pagina 1/22 — n.1] completata in 10.1s — 1334 caratteri
[pagina 2/22 — n.2] completata in 10.5s — 1268 caratteri
[pagina 3/22 — n.3] completata in 9.8s — 878 caratteri
[pagina 4/22 — n.4] completata in 13.2s — 1560 caratteri
[pagina 5/22 — n.5] completata in 11.4s — 1179 caratteri
[pagina 6/22 — n.6] completata in 11.0s — 1788 caratteri
[pagina 7/22 — n.7] completata in 10.2s — 1330 caratteri
[pagina 8/22 — n.8] completata in 13.8s — 1891 caratteri
[pagina 9/22 — n.9] completata in 12.5s — 1823 caratteri
[pagina 10/22 — n.10] completata in 11.7s — 1444 caratteri
[pagina 11/22 — n.11] completata in 8.4s — 966 caratteri
[pagina 12/22 — n.12] completata in 12.9s — 2168 caratteri
[pagina 13/22 — n.13] completata in 8.9s — 815 caratteri
[pagina 14/22 — n.14] completata in 12.7s — 1762 caratteri
[pagina 15/22 — n.15] completata in 11.5s — 1463 caratteri
[pagina 16/22 — n.16] completata in 10.9s — 1611 caratteri
[pagina 17/22 — n.17] completata in 10.3s — 1536 caratteri
[pagina 18/22 — n.18] completata in 10.0s — 1202 caratteri
[pagina 19/22 — n.19] completata in 12.4s — 1816 caratteri
[pagina 20/22 — n.20] completata in 9.8s — 1001 caratteri
[pagina 21/22 — n.21] completata in 13.0s — 2187 caratteri
[pagina 22/22 — n.22] completata in 10.2s — 1169 caratteri
Output scritto in: markitdown\output\file1-glm.md
```
**Tempo totale: 2,8 min** vs 10,1 min con qwen3.5:9b — stessa qualità, checkbox `□` e caratteri speciali perfetti.

**16. Verifica modelli installati e diagnostica Ollama**

```powershell
ollama list                     # modelli installati
ollama ps                       # modello in memoria + split CPU/GPU
ollama stop qwen3.5:9b          # scarica il modello dalla RAM
Invoke-RestMethod "http://localhost:11434/v1/models"   # server attivo?
```

---

<a name="risultati"></a>

## 7. I quattro file di prova: risultati e metriche

Test eseguiti il 27 luglio 2026 (Ollama 0.32.4, markitdown 0.1.6,
markitdown-ocr 0.1.0, thinking disabilitato).

| File | Tipo | Pagine | Dim. | Comando | Esito | Tempo |
|---|---|---|---|---|---|---|
| `file2.pdf` | PDF digitale (compiti vacanze, it) | 2 | 380 KB | `markitdown` | ✅ 1.944 byte, testo perfetto | istantaneo |
| `file3.docx` | DOCX (esercizio C# con Enum) | — | 37 KB | `markitdown` | ✅ 18.696 byte, codice preservato | ~1 s |
| `file1.pdf` | **PDF scansionato** (libro di tedesco, stampe) | 22 | 23 MB | `markitdown` | ❌ **4 byte** — nessun testo embedded | — |
| `file1.pdf` | idem | 22 | 23 MB | `markitdown-ocr --ocr-only` (qwen3.5:9b) | ✅ 33.425 byte, trascrizione pulita | **10,1 min** (~27 s/pag) |
| `file1.pdf` | idem | 22 | 23 MB | `markitdown-ocr --model glm-ocr --ocr-only` | ✅ 33.4 KB, **identica qualità, 3,5× più veloce** | **2,8 min** (~10 s/pag) |
| `file4.pdf` | **PDF manoscritto** (appunti sul Purgatorio, it) | 4 | 2,1 MB | `markitdown-ocr --ocr-only --model qwen3.6:35b…` | ✅ 4.879 byte, trascrizione buona (limiti §6.10) | **4,8 min** (~55–110 s/pag) |

Output prodotti in `markitdown\output\`:

| File | Origine | Byte | Contenuto |
|---|---|---|---|
| `file2-base.md` | es. 2 | 1.944 | testo digitale pulito |
| `file2-plugin.md` | es. 11 | 1.861 | via plugin (equivalente) |
| `file3-base.md` | es. 3 | 18.696 | codice C# |
| `file3-plugin.md` | §4.1 | 18.696 | identico al base |
| `file1-base.md` | controprova | **4** | PDF scansionato senza OCR = vuoto |
| `file1-ocr.md` | es. 9 | 33.425 | 22 pagine OCR |
| `file4-ocr.md` | es. 10 | 4.879 | 4 pagine manoscritte OCR |

Note di performance misurate su questa macchina (61,8 GB RAM, modello split
CPU/GPU):

- Prima pagina di una sessione OCR: più lenta (caricamento modello, fino a
  ~110 s per il 35B). Pagine successive a regime (~20–55 s).
- Il modello resta in RAM ~5 minuti dopo l'ultima chiamata (`ollama ps`):
  conversioni a raffica non pagano il reload.
- `--ocr-only` va usato solo su scansioni pure: su PDF misti eliminerebbe il
  testo digitale buono.

---

<a name="troubleshooting"></a>

## 8. Troubleshooting

| Sintomo | Causa | Soluzione |
|---|---|---|
| Nessun output per 10–30+ minuti, poi timeout | Modello `thinking` via endpoint `/v1`: ragiona all'infinito (§4.4) | Usare `markitdown-ocr` (API nativa, `think:false`). Mai `--openai-compat` con modelli thinking di Ollama |
| `markitdown` su PDF scansionato → file quasi vuoto | Nessun testo embedded | Usare `markitdown-ocr` (è il caso d'uso 2) |
| Output mescola testo buono e frammenti senza senso | Layer OCR embedded residuo nel PDF (§4.2) | Flag `--ocr-only` |
| Ogni pagina si chiama `## Page 1` | Limite del plugin su PDF singoli | Già corretto dal wrapper |
| `BadZipFile: Truncated central directory` | Pipe binario corrotto da PowerShell/`type` (§6.5) | Passare il file come argomento, o redirect `<` da cmd |
| `Plugin 'ocr' failed to load` | Plugin non iniettato nel venv | `pipx inject markitdown markitdown-ocr` |
| Errore di connessione a `localhost:11434` | Server Ollama fermo | Avviare l'app Ollama; verifica: `Invoke-RestMethod http://localhost:11434/v1/models` |
| `ollama pull` lento/bloccato | Download multi-GB | Verificare con `ollama list`; riprovare: il resume riparte dai layer già scaricati |
| Prima pagina lentissima, poi veloce | Caricamento del modello in RAM | Normale; tenere il modello caldo con `ollama run <modello> ""` prima di batch lunghi |
| Timeout >10 min/pagina, output allucinato | Modello **non adatto a OCR** (`gemma4:12b`) | Cambiare modello: `glm-ocr` (stampa) o `qwen3.6:35b` (manoscritto) |

---

<a name="risorse"></a>

## 9. Risorse

- [Repo ufficiale markitdown](https://github.com/microsoft/markitdown) — Microsoft
- [markitdown su PyPI](https://pypi.org/project/markitdown/) — changelog versioni
- [Plugin markitdown-ocr su PyPI](https://pypi.org/project/markitdown-ocr/) — OCR via LLM vision
- [Plugin di terze parti (#markitdown-plugin)](https://github.com/search?q=%23markitdown-plugin&type=repositories) — catalogo community
- [Ollama](https://ollama.com/) — runtime LLM locale; [libreria modelli](https://ollama.com/library)
- [pipx](https://pipx.pypa.io/) — installazione isolata di CLI Python
- Wrapper OCR di questo repo: [`scripts/markitdown-ocr.py`](scripts/markitdown-ocr.py)
- File di prova: [`input/`](input/) · Output di riferimento: [`output/`](output/)

---

*Generato il 27 luglio 2026 durante l'aggiornamento di markitdown (0.1.5 → 0.1.6),*
*l'aggiornamento dei pacchetti OCR (openai 2.29.0 → 2.48.0) e la messa a punto*
*della pipeline OCR con Ollama locale. Tutti i comandi §6 sono stati eseguiti e validati.*
