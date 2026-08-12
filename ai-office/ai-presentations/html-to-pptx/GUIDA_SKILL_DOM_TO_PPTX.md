# Guida Alla Skill `dom-to-pptx`

Questa guida descrive il flusso riproducibile per convertire deck HTML in file PPTX editabili e apribili in Microsoft PowerPoint senza richieste di riparazione. Le cartelle `input/` e `output/` sono solo la convenzione predefinita del progetto: il wrapper accetta anche file e directory arbitrari.

La skill distribuibile è [`skills/dom-to-pptx/SKILL.md`](skills/dom-to-pptx/SKILL.md). Il convertitore supportato dalla skill è [`export.mjs`](export.mjs).

## Panoramica

Il pacchetto [dom-to-pptx su npm](https://www.npmjs.com/package/dom-to-pptx) converte elementi HTML in contenuto PowerPoint editabile. In questo progetto il suo CLI da solo non è sufficiente per un output da consegnare: alcuni file XML formalmente validi causavano una riparazione o un blocco di PowerPoint.

Il wrapper `export.mjs` usa il CLI, prepara il DOM per le caratteristiche di questi deck e normalizza il pacchetto OOXML generato. Non sostituirlo con un comando diretto a `dom-to-pptx` per l'output finale.

## Contenuto Del Modulo

| Percorso | Scopo |
| --- | --- |
| `input/` | HTML sorgente predefinito, un file per deck. Non è obbligatorio usare questa cartella. |
| `output/` | Destinazione predefinita dei PPTX. Non è obbligatorio usare questa cartella. |
| `export.mjs` | Convertitore supportato: prepara il DOM, invoca `dom-to-pptx` e normalizza OOXML. |
| `skills/dom-to-pptx/SKILL.md` | Skill portabile da installare in OpenCode o Claude Code. |
| `.opencode/package.json` | Dipendenze Node locali, incluso `dom-to-pptx`. |
| `.opencode/package-lock.json` | Versioni riproducibili delle dipendenze. |

## Prerequisiti

- Un clone completo del repository. La skill da sola non include `export.mjs`, gli input o le dipendenze.
- Node.js LTS e npm. Non installare le dipendenze Node globalmente.
- Google Chrome o un browser Chromium che il convertitore possa avviare.
- Microsoft PowerPoint desktop per il test di apertura obbligatorio. Il test COM descritto qui è disponibile su Windows.
- `officecli` per la validazione strutturale e le statistiche dei PPTX.

Il manifest attuale dichiara `dom-to-pptx` con la serie `^2.1.1`; il lockfile del repository blocca l'installazione verificata. Per informazioni sull'API e sugli aggiornamenti del pacchetto, consulta [la pagina npm ufficiale](https://www.npmjs.com/package/dom-to-pptx).

## Installazione

Esegui dalla root del clone:

```powershell
npm ci --prefix .opencode
```

`npm ci` usa il lockfile esistente e non modifica `package.json`. Non usare `npm install -g` e non rigenerare il lockfile durante una normale installazione.

### OpenCode

Installa la skill nel workspace:

```powershell
New-Item -ItemType Directory -Force .opencode/skills | Out-Null
Copy-Item ai-office/ai-presentations/html-to-pptx/skills/dom-to-pptx .opencode/skills -Recurse -Force
```

Riavvia o ricarica OpenCode affinché rilevi la skill `dom-to-pptx`.

### Claude Code

Installa la stessa skill nel workspace:

```powershell
New-Item -ItemType Directory -Force .claude/skills | Out-Null
Copy-Item ai-office/ai-presentations/html-to-pptx/skills/dom-to-pptx .claude/skills -Recurse -Force
```

In questa installazione il file attivo è già `.claude/skills/dom-to-pptx/SKILL.md` e contiene la stessa versione della skill distribuita. Riavvia Claude Code o apri una nuova sessione dopo un aggiornamento della skill.

## Flusso Di Lavoro Tipico

1. Crea o modifica un HTML in qualsiasi percorso. Ogni elemento `.slide` deve diventare una slide PPTX.
2. Durante l'iterazione, esporta solo il deck modificato.
3. Esamina il PPTX prodotto e correggi l'HTML o il wrapper quando necessario.
4. Prima della consegna, riesporta tutti i deck.
5. Esegui la validazione, il controllo del contenuto e l'apertura reale in PowerPoint per ogni PPTX.

### Esportare Un Solo Deck

```powershell
node ai-office/ai-presentations/html-to-pptx/export.mjs come-leggono-i-documenti.html
```

Poiché questo nome viene risolto nella cartella `input/` predefinita, il file generato sarà `output/come-leggono-i-documenti.pptx`.

### Esportare Tutti I Deck

```powershell
node ai-office/ai-presentations/html-to-pptx/export.mjs
```

Non manca alcun parametro: senza argomenti il wrapper trova ed esporta ogni file `.html` direttamente in `input/`, scrivendo nella cartella `output/`. Usa questa modalità prima di condividere i risultati, perché una correzione al wrapper può influire su tutti i deck.

Per esportare più deck selezionati senza rigenerare l'intero set, passa i nomi dei file relativi a `input/`:

```powershell
node ai-office/ai-presentations/html-to-pptx/export.mjs come-leggono-i-documenti.html come-leggono-i-documenti-swiss-modern.html
```

### Esportare Senza La Struttura `input/` E `output/`

Il comando accetta uno o più file HTML, oppure una directory contenente file HTML diretti:

```powershell
node ai-office/ai-presentations/html-to-pptx/export.mjs C:\presentazioni\overview.html --output C:\presentazioni\build
node ai-office/ai-presentations/html-to-pptx/export.mjs C:\presentazioni
```

`--output` (o `-o`) crea e usa la directory indicata per tutti i PPTX. Senza `--output`, un file esterno a `input/` genera il proprio PPTX accanto al sorgente; una directory esterna genera un PPTX accanto a ogni HTML diretto. Le sottodirectory non vengono attraversate. Se più input con lo stesso nome file devono condividere `--output`, rinomina i sorgenti o esportali separatamente: il wrapper rifiuta sovrascritture silenziose.

### Validare Tutti I PPTX

```powershell
Get-ChildItem ai-office/ai-presentations/html-to-pptx/output -Filter *.pptx |
  ForEach-Object { officecli validate $_.FullName --json }
```

### Ispezionare Un Deck

```powershell
officecli view ai-office/ai-presentations/html-to-pptx/output/come-leggono-i-documenti.pptx stats --json
```

Il numero di slide deve corrispondere agli elementi `.slide` del sorgente. Controlla anche text box, immagini e font dichiarati. Se hai usato una destinazione diversa da `output/`, sostituisci il percorso nel comando con il PPTX generato.

### Testare L'Apertura In PowerPoint

Apri e chiudi ogni PPTX in Microsoft PowerPoint tramite COM con un timeout di 30 secondi. Il test deve concludersi senza dialoghi di riparazione, errori o blocchi. Chiudi soltanto l'istanza PowerPoint avviata dal test, senza terminare processi PowerPoint già aperti dall'utente.

Su piattaforme senza automazione COM, apri manualmente ciascun file nel client PowerPoint di destinazione. La validazione `officecli` non sostituisce questa verifica.

## Regole Per L'HTML

- Mantieni il canvas della slide a `1920x1080` e usa un elemento `.slide` per ogni slide.
- Non applicare `transform: scale()` o `translate()` al contenuto esportato.
- Preferisci flexbox, grid, posizionamento assoluto, sfondi, bordi, gradienti lineari e ombre.
- Non basarti su hover, animazioni o stato interattivo per contenuto che deve comparire nel PPTX.
- Usa immagini con URL risolvibili o percorsi relativi all'HTML; le risorse remote devono soddisfare il CORS del browser headless.
- Per layout visivi a colonne preferisci grid o flexbox. Usa le tabelle HTML soltanto quando la semantica tabellare è necessaria.
- Non creare elenchi numerati con `content: counter(...)`. Usa `ol`, testo esplicito o elementi DOM reali.
- I font web sono ammessi per il rendering HTML, ma il wrapper rimuove l'embed font per evitare la riparazione di PowerPoint. Verifica sempre il fallback sul computer di destinazione.
- Aggiungi `data-pptx-notes="..."` solo per note del relatore effettivamente necessarie; riesegui il test di apertura quando sono presenti.

## Comportamento Del Wrapper

`export.mjs` applica automaticamente queste correzioni:

- Rende visibili tutte le slide, inclusi i contenuti `.reveal`, e rimuove le animazioni di presentazione per il browser headless.
- Disattiva controlli e contatori del player che non devono diventare oggetti PowerPoint.
- Evita l'esportazione letterale di contatori CSS come `counter(st, decimal-leading-zero)`.
- Appiattisce le tabelle in celle posizionate per evitare righe di altezza zero.
- Rimuove font binari incorporati, `p:embeddedFontLst` e relazioni font che causavano riparazioni di PowerPoint.
- Rimuove note vuote e relazioni OOXML correlate quando il deck non contiene note del relatore.
- Mantiene le note richieste e corregge l'ordine di `p:notesMasterIdLst` quando sono presenti.

## Checklist Di Consegna

- Il comando `node .../export.mjs` è terminato senza errori.
- Ogni PPTX previsto esiste nella destinazione scelta o, senza opzioni, in `output/`.
- `officecli validate` passa per ogni file.
- Il conteggio delle slide coincide con il sorgente HTML.
- Ogni PPTX si apre e si chiude in PowerPoint senza riparazioni né timeout.
- Il confronto visivo copre tutte le slide: visibilità, testo troncato, elementi fuori canvas, tabelle, elenchi, immagini, allineamenti, decorazioni e fallback font.

Non considerare completata una conversione se PowerPoint richiede una riparazione, anche se il pacchetto passa la validazione XML.

## Diagnosi Dei Problemi Noti

| Sintomo | Causa probabile | Azione corretta |
| --- | --- | --- |
| Esportata solo la prima slide | Il player nasconde le slide inattive. | Verifica di aver usato `export.mjs`, che rende visibili tutte le `.slide`. |
| Righe tabella alte zero o testo sovrapposto | Limite del percorso tabella nativo upstream. | Modifica la preparazione DOM in `export.mjs`, poi riesporta tutti i deck. |
| `counter(...)` appare come testo | Pseudo-elemento CSS convertito letteralmente. | Usa marker HTML reali e conserva la soppressione del pseudo-elemento nel wrapper. |
| PowerPoint ripara o blocca il file | Font embedded o note/relazioni OOXML non coerenti. | Usa il wrapper; ispeziona `ppt/presentation.xml`, le relazioni e `[Content_Types].xml`; poi riesporta. |
| Font diverso su un altro computer | L'embed font è rimosso intenzionalmente. | Installa il font richiesto sul computer di destinazione oppure accetta e verifica il fallback. |

Senza note del relatore, il pacchetto finale non deve contenere `ppt/notesMasters/`, `ppt/notesSlides/`, relazioni `notesMaster` o `notesSlide`, override di note, `ppt/fonts/`, relazioni font o `p:embeddedFontLst`.

## Aggiornare Il Convertitore O La Skill

Quando aggiorni `dom-to-pptx` o modifichi `export.mjs`:

1. Aggiorna le dipendenze localmente e conserva il lockfile risultante.
2. Riesporta tutti i deck.
3. Esegui l'intera checklist di consegna.
4. Aggiorna insieme le tre copie della skill:

   - `ai-office/ai-presentations/html-to-pptx/skills/dom-to-pptx/SKILL.md`
   - `.opencode/skills/dom-to-pptx/SKILL.md`
   - `.claude/skills/dom-to-pptx/SKILL.md`

5. Mantieni questa guida allineata al comportamento effettivo del wrapper.
