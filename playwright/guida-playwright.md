# Playwright — guida operativa su Windows

Questa guida separa **CLI dell'agente**, **libreria Python** e **browser**.
Per il confronto tra usi e punti di forza parti dal [README](README.md);
per OpenCode e Codex vedi [agenti-ai.md](agenti-ai.md).

## 1. Prerequisiti e controllo iniziale

Servono PowerShell 7, Node.js per la CLI e `uv` per gestire il Python isolato.
La CLI Microsoft dichiara Node.js 18 o successivo; il laboratorio usa Node 24.

```powershell
Get-Command node, bun, uv -ErrorAction SilentlyContinue
node --version
uv --version

Get-Command playwright-cli, playwright-python -ErrorAction SilentlyContinue
```

Se Playwright è già predisposto, **non reinstallarlo alla cieca**:

```powershell
pwsh -NoProfile -File .\playwright\scripts\verifica-playwright.ps1
pwsh -NoProfile -File .\playwright\scripts\verifica-playwright.ps1 -LaunchBrowser
```

Il secondo comando avvia Chromium su `about:blank`, poi lo chiude. Non visita
siti, non usa cookie personali e non scarica pacchetti. `ready: true` e codice
di uscita `0` indicano che le componenti controllate sono pronte. Un problema
produce `ready: false`, una lista `issues` e codice `1`.

## 2. Come installare la CLI globale

È un'utility condivisa tra progetti: qui l'installazione globale è intenzionale.
Non è l'installazione globale di una libreria usata dal codice di un'applicazione.

Il laboratorio usa Bun:

```powershell
bun add --global @playwright/cli@0.1.22
playwright-cli --version
playwright-cli --help
```

Alternativa ufficiale, **al posto di Bun**, se si gestiscono le utility con npm:

```powershell
npm install -g @playwright/cli@0.1.22
```

Scegli un solo gestore per questa utility. Per una nuova release sostituisci
la versione dopo aver consultato il repository ufficiale; `@latest` sceglie la
release disponibile in quel momento, non quella collaudata in questa guida.

Se il comando non viene trovato, verifica che la directory dei binari globali
del gestore sia nel `PATH`, quindi riapri terminale e agente. Non riscrivere
l'intero `PATH` con un comando copiato da un esempio.

La CLI può usare Chrome o Edge installati sul PC:

```powershell
playwright-cli -s=lab open about:blank --browser=chrome
playwright-cli -s=lab close
```

Non installare Chrome/Edge sopra quelli di sistema solo per riparare un errore
di discovery. La libreria Python usa normalmente le proprie revisioni Chromium.

## 3. Come predisporre il Python condiviso

L'obiettivo è un ambiente riutilizzabile da qualsiasi progetto **senza toccare
i pacchetti del Python di sistema**. Python 3.15.0 e le dipendenze bloccate in
questa cartella sono stati verificati insieme su Windows.

### 3.1 Runtime e venv

```powershell
uv python install 3.15.0

$runtime = Join-Path $HOME '.local/share/playwright-python'
$venv = Join-Path $runtime '.venv'
$python = Join-Path $venv 'Scripts/python.exe'

New-Item -ItemType Directory -Path $runtime -Force | Out-Null
if (-not (Test-Path -LiteralPath $python)) {
    uv venv --python 3.15.0 $venv
    if ($LASTEXITCODE -ne 0) { throw 'Creazione del venv fallita' }
}

& $python --version
```

Se l'ambiente esiste con un'altra versione, fermati prima di sostituirlo:
verifica compatibilità e conserva un backup. Il comando di creazione non è una
procedura automatica di migrazione di un ambiente già utilizzato.

### 3.2 Libreria e browser

```powershell
uv pip sync --python $python --require-hashes .\playwright\requirements.txt
if ($LASTEXITCODE -ne 0) { throw 'Installazione delle dipendenze fallita' }

$env:PLAYWRIGHT_SKIP_BROWSER_GC = '1'
& $python -m playwright install chromium
& $python -m playwright --version
```

`requirements.txt` blocca anche le dipendenze indirette e i loro hash. La cache
browser predefinita su Windows è `%LOCALAPPDATA%/ms-playwright`: **non va copiata
nel repository o in ogni progetto**. Revisioni diverse possono coesistere.

`PLAYWRIGHT_SKIP_BROWSER_GC=1` disattiva la pulizia automatica dei browser
considerati non più usati. È una precauzione utile quando più tool condividono
la cache. Non eseguire `playwright uninstall --all` come rimedio generico.

### 3.3 Launcher nel PATH

Per evitare un percorso lungo a ogni comando, il lab usa il wrapper
[`playwright-python.cmd`](scripts/playwright-python.cmd):

```powershell
$bin = Join-Path $HOME '.local/bin'
$launcher = Join-Path $bin 'playwright-python.cmd'
New-Item -ItemType Directory -Path $bin -Force | Out-Null

if (-not (Test-Path -LiteralPath $launcher)) {
    Copy-Item .\playwright\scripts\playwright-python.cmd $launcher
}

# Dopo aver aggiunto $bin al PATH utente, se necessario:
Get-Command playwright-python
playwright-python --version
playwright-python -m playwright --version
```

Il wrapper richiama soltanto il Python del venv condiviso e imposta la protezione
della cache browser. Non attiva il venv nella shell e non sostituisce `python`.
Se un launcher esiste già, confrontalo con quello del repository invece di
sovrascriverlo senza controlli.

### 3.4 Ambiente locale a un progetto

Per un'applicazione o una suite di test destinata ad altri sviluppatori,
preferisci invece **il venv e le dipendenze dichiarate nel progetto**. Non
spostare tutti i suoi pacchetti nel runtime condiviso solo per comodità.

Con Node.js rispetta il gestore e il lockfile già presenti. Playwright Test è
una dipendenza locale della suite; la CLI agente globale non la sostituisce.
Con Python, il plugin `pytest-playwright` è opzionale e serve a scrivere test:
non è richiesto dallo script di screenshot incluso qui.

## 4. Primo flusso con la CLI

In tre passi proverai un form locale, senza account o servizi esterni.

### Passo 1: servi la pagina di esempio

In un terminale separato, dalla radice del repository:

```powershell
playwright-python -m http.server 8765 --bind 127.0.0.1 --directory .\playwright\esempi
```

Mantieni aperto il terminale; `Ctrl+C` fermerà il server. Se la porta è occupata,
scegline un'altra e modifica l'URL nei comandi successivi. Il bind sul loopback
evita di esporre il server alla rete locale.

### Passo 2: apri la pagina e compila il form

In un secondo terminale:

```powershell
playwright-cli -s=lab open http://127.0.0.1:8765/pagina-locale.html --browser=chrome
playwright-cli -s=lab snapshot
playwright-cli -s=lab fill '#nome' 'Ada'
playwright-cli -s=lab click 'button[type=submit]'
playwright-cli -s=lab snapshot
```

Nello snapshot vedrai **«Ciao, Ada!»**. Puoi usare `--headed` su `open` per
vedere la finestra. La CLI è headless per impostazione predefinita: controlla
il browser senza aprire una finestra visibile.

### Passo 3: salva un'evidenza e chiudi

```powershell
New-Item -ItemType Directory -Path .\playwright\output -Force | Out-Null
playwright-cli -s=lab screenshot --filename=playwright/output/form-compilato.png
playwright-cli -s=lab close
```

Hai costruito un primo controllo ripetibile: aprire una pagina, inserire un dato,
verificare una risposta e salvare un'immagine. Il server si chiude nel primo
terminale con `Ctrl+C`. Gli output sono ignorati da Git.

## 5. Riferimento rapido della CLI

I comandi seguenti si riferiscono alla sessione `lab`. Prima di usare un elemento
individuato tramite riferimento, acquisisci uno snapshot aggiornato.

| Operazione | Comando |
| --- | --- |
| Navigare | `playwright-cli -s=lab goto https://example.com/` |
| Leggere lo stato | `playwright-cli -s=lab snapshot` |
| Limitare lo snapshot | `playwright-cli -s=lab snapshot --depth=3` |
| Cercare un controllo | `playwright-cli -s=lab find 'Conferma'` |
| Compilare tramite CSS | `playwright-cli -s=lab fill '#nome' 'Ada'` |
| Premere un tasto | `playwright-cli -s=lab press Enter` |
| Screenshot | `playwright-cli -s=lab screenshot --filename=playwright/output/pagina.png` |
| PDF, dove supportato | `playwright-cli -s=lab pdf --filename=playwright/output/pagina.pdf` |
| Leggere il titolo come valore | `playwright-cli -s=lab --raw eval 'document.title'` |
| Log di console | `playwright-cli -s=lab console` |
| Richieste osservate | `playwright-cli -s=lab requests` |
| Ridimensionare | `playwright-cli -s=lab resize 1280 720` |
| Elencare sessioni | `playwright-cli list` |
| Chiudere solo questa sessione | `playwright-cli -s=lab close` |

Lo snapshot può esporre riferimenti come `e3` o `e15`. **Non sono selettori
permanenti**: dopo navigazioni o cambiamenti del DOM, rileggi lo snapshot.
Per gli script ripetibili preferisci locator basati su ruolo, etichetta o test ID.

Per le opzioni effettive della versione installata:

```powershell
playwright-cli open --help
playwright-cli screenshot --help
```

## 6. Come usare la libreria Python

Puoi catturare la stessa pagina locale con lo script incluso:

```powershell
playwright-python .\playwright\scripts\esempio-screenshot.py `
  --url http://127.0.0.1:8765/pagina-locale.html `
  --expect-title 'Playwright - prova locale' `
  --output .\playwright\output\pagina-python.png
```

Il comando stampa JSON con titolo, URL finale, versione del browser e file
prodotto. `--expect-title` esegue una vera verifica del titolo: un errore termina
il programma con codice diverso da zero. `--full-page` cattura anche la parte
fuori dal viewport; `--headed` mostra la finestra; `--channel chrome` usa Chrome
di sistema al posto del Chromium gestito.

Il nucleo dell'API è:

```python
from playwright.sync_api import expect, sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    try:
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        page.goto("http://127.0.0.1:8765/pagina-locale.html")
        page.get_by_label("Nome").fill("Ada")
        page.get_by_role("button", name="Conferma").click()
        expect(page.get_by_role("status")).to_have_text("Ciao, Ada!")
    finally:
        browser.close()
```

Questa libreria è disponibile solo usando l'interprete in cui è stata installata.
Il comando `python script.py` può selezionare un altro ambiente: è il motivo per
cui il lab espone il launcher dedicato `playwright-python`.

## 7. Rendering HTML/SVG e integrazioni del lab

Playwright può aprire un documento HTML locale e catturare un elemento, per
esempio `page.locator('svg').screenshot(path='figura.png')`. Deve trovare tutti
gli asset necessari; font remoti e immagini esterne possono introdurre richieste
di rete e differenze di rendering.

Gli script di `diagram-design`, se la skill è installata globalmente, possono
usare lo stesso ambiente:

```powershell
$export = Join-Path $HOME '.agents/skills/diagram-design/scripts/export_png.py'
playwright-python $export '.\diagramma.html' '.\playwright\output\diagramma.png'
```

Questo export è una funzione della skill `diagram-design`, **non un comando
nativo di Playwright**. Allo stesso modo, Playwright è una dipendenza delle
pipeline [Excalidraw](../ai-diagrams/excalidraw/README.md) ed
[Excalimate](../ai-diagrams/excalimate/README.md), non il loro motore di
animazione o di sintesi vocale.

Nelle catture di un elemento il rettangolo CSS può iniziare su una coordinata
frazionaria: il browser può includere un pixel in più per coprirlo interamente.
Per immagini a dimensione tassativa controlla il PNG risultante, non soltanto
il `viewBox` dell'SVG.

## 8. Aggiornamenti e compatibilità

1. Registra le versioni con `playwright-cli --version`,
   `playwright-python --version` e `playwright-python -m playwright --version`.
2. Prova nuovi runtime e pacchetti in un ambiente separato.
3. Ricrea l'ambiente di destinazione solo dopo i test; non copiare un venv tra
   cartelle, perché launcher e metadati possono contenere percorsi assoluti.
4. Installa il browser richiesto dalla libreria aggiornata, mantenendo la
   protezione `PLAYWRIGHT_SKIP_BROWSER_GC=1`.
5. Esegui il verificatore con `-LaunchBrowser` e una cattura reale.

`uv self update` aggiorna anche il catalogo incluso dei runtime scaricabili.
`uv python list 3.15 --all-versions` mostra quali release il gestore conosce.
Installare un Python nuovo **non migra** automaticamente i venv esistenti.

Per aggiornare deliberatamente il lock di questa cartella:

```powershell
uv pip compile --python 3.15.0 --generate-hashes `
  .\playwright\requirements.in --output-file .\playwright\requirements.txt
```

Per cambiare la versione di Playwright modifica prima `requirements.in` e prova
la nuova risoluzione. Non estendere automaticamente Python 3.15 a skill con
vincoli come `<3.14` o senza wheel delle dipendenze necessarie.

## 9. Risoluzione dei problemi

| Sintomo | Controllo / rimedio |
| --- | --- |
| `playwright-cli` non riconosciuto | Controlla bin globali e PATH, poi riapri terminale/agente |
| `ModuleNotFoundError: playwright` | Usa `playwright-python`, oppure il Python esatto del venv; non installare nel Python globale |
| Il browser richiesto non esiste | Esegui `playwright-python -m playwright install chromium`, non una reinstallazione indiscriminata di tutti i tool |
| `ready: false` ma Python funziona | Leggi i singoli campi JSON: il verificatore controlla anche CLI e browser |
| Timeout su un click | Controlla selector, visibilità, overlay e stato applicativo; non aumentare soltanto gli `sleep` |
| Screenshot con font diversi | Aspetta `document.fonts.ready`, controlla rete/font o usa font di sistema |
| Un pixel in più nella cattura SVG | Verifica rettangolo CSS e arrotondamento ai pixel; vedi sezione 7 |
| La CLI non apre un `file://` | Per il tutorial usa il server HTTP limitato a `127.0.0.1`, senza disabilitare le protezioni generali |
| Dopo l'update una vecchia pipeline perde il browser | Controlla revisioni richieste e protezione GC; non cancellare tutta la cache |
| Browser aziendale non avviabile | Valuta le policy o il Chromium gestito; non aggirare policy e permessi |

Per una suite persistente, consulta anche il [runner pytest ufficiale](https://playwright.dev/python/docs/test-runners)
o [Playwright Test per Node.js](https://playwright.dev/docs/intro). Questa guida
non aggiunge un test runner all'applicazione dell'utente.

## 10. Riferimenti

- [CLI e skill ufficiali](https://github.com/microsoft/playwright-cli).
- [Libreria Python](https://playwright.dev/python/docs/library).
- [Browser, canali, cache e pulizia](https://playwright.dev/python/docs/browsers).
- [Attese automatiche](https://playwright.dev/docs/actionability).
- [Locator](https://playwright.dev/docs/locators).
