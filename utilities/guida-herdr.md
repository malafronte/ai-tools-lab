# Guida a Herdr — desktop, runtime persistente e app mobile

[Herdr](https://herdr.dev/) è un ambiente open source (licenza Apache 2.0) progettato per eseguire e monitorare più **coding agent** (Claude Code, Codex, Antigravity, Pi e qualunque programma da terminale) affiancati in veri terminali.

La sua idea centrale è la separazione tra **interfaccia** e **runtime**: puoi chiudere la finestra sul PC, aggiornarla o cambiare dispositivo senza interrompere gli agenti in esecuzione.

---

## 1. I componenti da non confondere

Nell'ecosistema Herdr esistono quattro pezzi distinti. Chiarirli subito evita l'equivoco più frequente (scambiare `herdr-core` per la vecchia TUI o aspettarsi di vedere nell'app mobile le sessioni della TUI).

| Componente | Cosa è | Ruolo | Compatibile con Herdr Mobile? |
| --- | --- | --- | --- |
| **`herdr-app`** | App desktop nativa (Windows, macOS, Linux) | Disegna spazi, tab, pane, sidebar e layout personalizzabili via file | Sì (mostra gli spazi creati sul PC) |
| **`herdr-core` (`hc`)** | Daemon/runtime in background | Esegue e mantiene vivi i terminali e gli agenti anche a finestra chiusa | **Sì** (è il server con cui parla l'app mobile) |
| **Herdr Mobile** | App nativa per iPhone, iPad e Android | Si collega via SSH direttamente a `herdr-core`: Inbox unificata e terminali reali | — |
| **Herdr TUI (`herdr`)** | Applicazione terminale originale (progetto separato) | Ha un proprio server indipendente ([herdr.dev/tui](https://herdr.dev/tui/)) | **No** |

> **Possono coesistere?** Sì. **Herdr TUI** e **`herdr-app` + `herdr-core`** possono restare installati sulla stessa macchina senza conflitti. Semplicemente **non condividono le sessioni**: per controllare un agente dal telefono devi avviarlo in `herdr-app` o tramite `hc`.
>
> **Attenzione:** non rimuovere mai `herdr-core` / `hc` pensando sia la vecchia TUI — senza `hc` non funzionano né l'app desktop né l'app mobile.

### Come verificare cosa è installato su Windows

Apri PowerShell 7 (`pwsh`) ed esegui:

```powershell
Get-Command herdr, herdr-app, hc -All -ErrorAction SilentlyContinue | Select-Object Name, Source
herdr-app --version
hc --version
```

- Se compaiono solo **`herdr-app.exe`** e **`hc.exe`**, su Windows nativo hai solo la nuova stack desktop (`%LOCALAPPDATA%\Programs\herdr-app` e `%LOCALAPPDATA%\Programs\herdr-core`).
- Se compare anche **`herdr.exe`**, hai installata anche la vecchia Herdr TUI (eventuali installazioni dentro **WSL** vanno controllate separatamente dentro la distro con `which herdr`).

---

## 2. Il modello: spazi, tab, pane e stato degli agenti

- **Spazio (`space`):** un contesto di lavoro su una macchina (tipicamente un repository o progetto). Se non lo rinomini, prende il nome della cartella del primo terminale.
- **Tab (`tab`):** un'attività dentro uno spazio. Se non la rinomini, è numerata (`1`, `2`, …). Puoi rinominarla con `F2` o doppio clic.
- **Pane:** un terminale (o un pannello *mod*) dentro una tab, eventualmente diviso in verticale o in orizzontale.
- **Stato degli agenti (`OSC 7501`):** `herdr-core` non analizza lo schermo per indovinare cosa stia facendo un agente. Gli agenti che supportano il protocollo aperto **OSC 7501** dichiarano direttamente il proprio stato:
  - **Blocked / Needs you** — attende una conferma o una risposta;
  - **Done** — ha finito mentre guardavi altrove (torna *Idle* quando lo apri);
  - **Working** — sta lavorando;
  - **Idle** — fermo e pronto;
  - **nessuno stato (`null`)** — un normale terminale/shell (es. `pwsh.exe`) che non emette OSC 7501. Compare comunque nella lista dei terminali, ma non come agente nella Inbox.

Anche un tuo script può segnalare lo stato in una sola riga:

```bash
printf '\e]7501;state=blocked:app=my-agent\e\\'
```

### Persistenza e riavvio

- **Chiudere o aggiornare `herdr-app`:** gli agenti continuano a girare dentro `herdr-core`.
- **Riavviare o spegnere il PC (o fermare `herdr-core`):** i programmi in esecuzione si fermano. Al ripristino, i pane mantenuti tornano come shell nella stessa cartella, ma Herdr non riesegue automaticamente il comando originale né riprende un task interrotto.

---

## 3. Installazione su PC

### Windows 10/11 (x64)

Da PowerShell (`curl` e `tar` disponibili; Windows 10 1803 o successivo):

```powershell
irm https://releases.herdr.dev/app/install.ps1 | iex
```

Lo script installa `herdr-app` nel menu Start, aggiunge `%LOCALAPPDATA%\Programs\herdr-app` al `PATH` utente e installa anche **`herdr-core`** (`hc`) se manca. Apri un nuovo terminale dopo l'installazione per aggiornare il `PATH`.

Per disinstallare in futuro `herdr-app`, usa **Impostazioni → App → App installate** (impostazioni, mod e `herdr-core` restano; per togliere anche il runtime occorre chiudere i terminali e rimuovere `%LOCALAPPDATA%\Programs\herdr-core`).

### Linux e macOS *(da documentazione ufficiale)*

```bash
curl -fsSL https://releases.herdr.dev/app/install.sh | sh
```

- Su **macOS (Apple Silicon)** è disponibile anche Homebrew: `brew install --cask herdr-app` (oppure `Herdr.dmg`).
- Su **Linux** (x86_64 e arm64) servono una sessione desktop e un driver Vulkan funzionante.

### Solo `herdr-core` (`hc`) su un server headless *(da documentazione ufficiale)*

Se vuoi installare solo il runtime senza interfaccia grafica:

```bash
# Linux / macOS
curl -fsSL https://releases.herdr.dev/core/install.sh | sh
```

```powershell
# Windows (PowerShell)
irm https://releases.herdr.dev/core/install.ps1 | iex
```

Su Windows, i template e i comandi shell quotati in `hc` richiedono `sh` nel `PATH` (fornito per esempio da Git for Windows).

---

## 4. Installazione su Mobile (iOS, iPadOS, Android)

1. Scarica **Herdr** dall'**App Store** (iPhone e iPad) o **Herdr Mobile** da **Google Play** (Android e foldable). I collegamenti ufficiali sono su [herdr.dev/mobile](https://herdr.dev/mobile/).
2. Non serve creare un account né effettuare registrazioni: non ci sono pubblicità, tracciamento o analytics nell'app mobile ([privacy](https://herdr.dev/privacy/)).
3. Se vuoi provare l'interfaccia prima di collegare il tuo PC, tocca **Try the demo** al primo avvio.
4. Per collegare il tuo PC da remoto tramite **Tailscale** e **SSH**, segui le altre due guide di questa sezione: [Tailscale e OpenSSH su Windows](guida-tailscale-windows-openssh.md) e [Controllo remoto degli agenti](controllo-remoto-agenti-tailscale-herdr.md).

---

## 5. Come si usa su PC

### Scorciatoie predefinite principali (`keys.json`)

| Scorciatoia | Azione |
| --- | --- |
| `Ctrl+Shift+N` | Nuovo spazio |
| `Ctrl+Shift+T` | Nuova tab |
| `Ctrl+Shift+O` | Split verticale (`pane.split:right`) |
| `Ctrl+Shift+E` | Split orizzontale (`pane.split:down`) |
| `Ctrl+Shift+Z` | Zoom del pane corrente |
| `Ctrl+Shift+W` / `Ctrl+Shift+X` | Chiudi tab / chiudi pane |
| `Ctrl+Shift+B` | Mostra/nascondi sidebar |
| `Ctrl+Shift+P` | Command palette |
| `Ctrl+Shift+K` | Picker rapido |
| `Ctrl+Shift+L` | Cambia layout |
| `Ctrl+,` | Impostazioni |
| `Alt+H/J/K/L` (o frecce) | Muovi il focus tra pane |
| `Alt+1…9` / `Ctrl+1…9` | Seleziona spazio / tab |
| `Alt+Up` / `Alt+Down` | Agente precedente / successivo |
| `F2` / `Shift+F2` | Rinomina tab / spazio |
| `Ctrl+Shift+F` | Cerca nello schermo e nello scrollback |
| `Ctrl+Alt+Shift+Esc` | Ripristino di emergenza di layout e `keys.json` (non rimappabile) |

### Comandi CLI più utili

`herdr-app` controlla la finestra; `hc` controlla `herdr-core` (i terminali sottostanti).

```powershell
# Ispezionare finestra, spazi, tab e terminali
herdr-app ls
herdr-app status
herdr-app commands

# Aprire una tab o uno split da riga di comando
herdr-app do pane.split --direction right
herdr-app do tab.new --name "fix login" --argv '["claude"]'

# Gestire i terminali direttamente con herdr-core (hc)
hc ls
hc run --bg --name web npm run dev
hc read web --lines 60
hc attach web          # Ctrl+\ per staccarsi senza chiudere il processo
hc send web "controlla anche i test"
hc update              # aggiorna herdr-core mantenendo vivi i terminali
```

### Configurazione come file locali

`herdr-app` salva l'intera interfaccia in `%USERPROFILE%\.config\herdr-app\` (con ricarica a caldo):

- `AGENTS.md`: documentazione generata a ogni avvio per far personalizzare layout e mod anche agli agenti.
- `settings.json`: zoom, suoni, font, contrasto minimo, `wsl`, opzioni dei layout.
- `keys.json`: scorciatoie da tastiera (`global`, `terminal`, `layout:<name>`, `mod:<name>`).
- `layouts/` e `mods/`: struttura e pannelli JavaScript (GPUI). **Nota:** clona sempre un layout o mod distribuito con `layout.clone` / `mod.clone` prima di modificarlo, perché quelli di sistema vengono ripristinati a ogni avvio.

---

## 6. Scegliere la shell su Windows (`pwsh`, Git Bash, WSL)

Senza configurazioni extra, `herdr-core` avvia **`pwsh`** (PowerShell 7) se presente, altrimenti Windows PowerShell. Ecco come usare **Git Bash** o **WSL**.

### Opzione A — Cambiare la shell predefinita (globale)

Crea il file `%APPDATA%\herdr-core\config.toml` (se `XDG_CONFIG_HOME` non è impostato; altrimenti `$XDG_CONFIG_HOME\herdr-core\config.toml`). Le modifiche valgono dal **prossimo nuovo terminale**, senza riavviare.

```toml
# Git Bash (le virgolette singole in TOML preservano i backslash)
shell = ['C:\Program Files\Git\bin\bash.exe', '--login', '-i']

# Oppure WSL (sostituisci <distro> col nome esatto da: wsl -l -v)
# shell = ['wsl.exe', '-d', '<distro>']
```

### Opzione B — Tenere `pwsh` e aprire Git Bash o WSL con una scorciatoia

Aggiungi nella sezione `"global"` di `%USERPROFILE%\.config\herdr-app\keys.json` due scorciatoie libere. Evita combinazioni `ctrl-alt-*`: su tastiera italiana coincidono con `AltGr` (`@`, `#`, `[`, `]`, `{`, `}`).

```json
"ctrl-shift-g": {
  "command": "terminal.open",
  "args": {
    "argv": ["C:\\Program Files\\Git\\bin\\bash.exe", "--login", "-i"],
    "place": "tab"
  }
},
"ctrl-shift-u": {
  "command": "terminal.open",
  "args": {
    "argv": ["wsl.exe"],
    "place": "tab"
  }
}
```

Cambiando `"place": "tab"` in `"right"` o `"down"` la nuova shell si apre in uno split.

> **Due attenzioni:**
> - Appena modifichi `keys.json` (anche solo uno spazio), Herdr considera il file personale e nelle versioni future non aggiungerà più automaticamente eventuali nuove scorciatoie predefinite.
> - Secondo la documentazione di `herdr-app` (`AGENTS.md`), `tab.new` / `terminal.open` con `argv` avviano il comando dentro la shell interattiva predefinita: su Windows uscendo da `bash` o `wsl` potresti tornare a `pwsh` invece di chiudere la tab.

### Opzione C — Usare WSL come vero ambiente Linux in Herdr

Per lavorare dentro Linux senza un server SSH, hai due modalità native:

1. **Affiancare WSL come macchina separata nella stessa sidebar** (da PowerShell 7 `pwsh`, sostituendo `<distro>` col nome reale da `wsl -l -v`):
   ```powershell
   hc machine add --via 'wsl.exe -d <distro> -e sh -c' --name wsl
   ```
   Tieni sia gli spazi Windows (`pwsh`/Git Bash) sia quelli Linux WSL nello stesso `herdr-app`. Al primo collegamento `hc` può chiedere di installare `herdr-core` dentro la distro.
2. **Usare WSL al posto di Windows per *This computer*:** in `herdr-app` apri **Settings → Machines**, seleziona la distro WSL per *This computer* e riavvia l'app (`app.restart`). L'interfaccia resta su Windows, mentre terminali e `hc` girano dentro WSL.

### Opzione D — Funzione `git-bash` dentro `pwsh`

Per avviare Git Bash occasionalmente dentro un terminale PowerShell già aperto, serve l'operatore di chiamata **`&`** davanti al percorso tra virgolette:

```powershell
& "C:\Program Files\Git\bin\bash.exe" --login -i
```

Senza `&`, PowerShell interpreta la stringa tra virgolette come testo e restituisce un `ParserError` sul token `--login`. Per avere un comando comodo nel tuo `$PROFILE` (`notepad $PROFILE`), usa una **funzione** e non `Set-Alias` (che non accetta argomenti come `--login -i`):

```powershell
function git-bash {
    & 'C:\Program Files\Git\bin\bash.exe' --login -i @args
}
```

- Usa `bin\bash.exe` (resta dentro il terminale Herdr) e non `git-bash.exe` (che aprirebbe una finestra Mintty separata).
- `@args` permette di passare parametri extra, ad esempio `git-bash -c "ls -la"`.
- Non stampa nulla su `stdout`, evitando problemi con eventuali sessioni SSH/RPC.
- Ricarica il profilo nella sessione corrente con `. $PROFILE`.

---

## 7. Velocizzare l'avvio di `pwsh` se hai Conda/Anaconda

Quando ogni nuovo terminale in Herdr impiega un paio di secondi o sembra «passare da Conda» prima di mostrare il prompt, la causa non è Herdr ma il blocco `#region conda initialize` inserito da `conda init` in `%USERPROFILE%\Documents\PowerShell\profile.ps1` (`CurrentUserAllHosts`).

- Se nel tuo `%USERPROFILE%\.condarc` è impostato `auto_activate: false`, **Conda non attiva nemmeno l'ambiente `base`**: esegue semplicemente `conda.exe shell.powershell hook` a ogni apertura di `pwsh` solo per registrare il comando `conda`.
- Se usi soprattutto ambienti Python isolati (`uv` / `.venv`), puoi caricare Conda **solo quando serve** (lazy loading):

1. **Rimuovi l'inizializzazione automatica** da `profile.ps1`:
   ```powershell
   conda init --reverse powershell
   ```
   *(In alternativa puoi commentare o eliminare le righe del blocco `#region conda initialize` in `profile.ps1`.)*

2. **Aggiungi il caricamento lazy** in `%USERPROFILE%\Documents\PowerShell\Microsoft.PowerShell_profile.ps1` (adattando `$condaRoot` se Anaconda è in un altro percorso):
   ```powershell
   function Enable-Conda {
       if (Get-Module -Name Conda) {
           return
       }

       $condaRoot = "$env:USERPROFILE\anaconda3"
       $condaExe = Join-Path $condaRoot 'Scripts\conda.exe'
       $condaModule = Join-Path $condaRoot 'shell\condabin\Conda.psm1'

       if (-not (Test-Path $condaExe) -or -not (Test-Path $condaModule)) {
           Write-Warning "Anaconda non trovata in $condaRoot"
           return
       }

       $env:CONDA_EXE = $condaExe
       $env:_CONDA_EXE = $condaExe
       $env:_CE_M = $null
       $env:_CE_CONDA = $null
       $env:CONDA_PYTHON_EXE = Join-Path $condaRoot 'python.exe'
       $env:_CONDA_ROOT = $condaRoot

       Import-Module $condaModule -Global -ArgumentList @{ ChangePs1 = $true }
   }

   # Opzionale: carica Conda automaticamente al primo comando `conda`
   function global:conda {
       Remove-Item Function:\global:conda -ErrorAction SilentlyContinue
       Enable-Conda
       if (Get-Module -Name Conda) {
           conda @args
       }
   }
   ```

**Perché usare `Import-Module ... -Global` su `Conda.psm1`?** Perché eseguire `(& conda.exe shell.powershell hook) | Invoke-Expression` dentro una funzione carica il modulo solo nello scope locale della funzione, facendolo sparire subito al ritorno. Importando `Conda.psm1` con `-Global`, il modulo e gli alias reali (`conda` → `Invoke-Conda`) restano disponibili nell'intera sessione. Inoltre, se hai un `prompt` personalizzato in `Microsoft.PowerShell_profile.ps1`, caricare Conda dopo la sua definizione consente a `Conda.psm1` di conservarlo e anteporvi `(nome-env) ` quando attivi un ambiente.

---

## 8. Come si usa Herdr Mobile

Dalla documentazione ufficiale ([herdr.dev/mobile](https://herdr.dev/mobile/)):

- **Inbox:** elenca tutti gli agenti su tutte le macchine collegate, ordinati per priorità (*Needs you*, *Done*, *Working*, *Idle*). Un pallino blu indica elementi non ancora letti.
- **Gesti rapidi nella Inbox:** scorri a **destra** per fissare (*pin*) o segnare come letto; scorri a **sinistra** per inviare `Esc`.
- **Terminale reale:** toccando un agente entri nel suo vero terminale, con barra dei tasti modificatori (`Esc`, `Ctrl`, `Tab`, frecce, personalizzabile).
- **Compose e dettatura:** per risposte più lunghe apri **compose** per scrivere, incollare testo/screenshot, allegare foto (caricate sulla tua macchina) o dettare a voce (modello locale scaricato una volta, oppure motore Apple/Google). Viene inviato come unico paste seguito da `Invio`.
- **Trovare terminali che non sono agenti:** scorri verso il basso o tocca la ricerca nella Inbox per aprire **qualsiasi** terminale (anche una semplice shell `pwsh.exe` senza stato OSC 7501).
- **Spazi e pane:** ogni tab degli spazi creati in `herdr-app` viene mostrata come piccola mappa dei suoi pane. Scorri l'intestazione del terminale per passare al pane successivo o tocca la mappa della tab per vederli tutti live. Guardare dal telefono non ridimensiona mai il layout sul desktop.
- **Schermi grandi:** su iPad o Android foldable aperti compaiono affiancati la sidebar e il terminale, come sul computer.

> **Perché toccando uno spazio si apre sempre lo stesso terminale?** Nella Inbox vedi solo gli agenti con stato OSC 7501; toccando lo spazio l'app punta alla tab attiva (o all'agente presente in quello spazio). Se in uno spazio hai più shell aperte (per esempio tab 1, 3 e 4 normali `pwsh` e tab 2 con un agente attivo), usa la **ricerca** o la **mappa delle tab/pane** per scegliere esattamente la tab desiderata. Ancora meglio: tieni **uno spazio per progetto** e rinomina le tab.

---

## 9. Limiti noti e privacy

- **Telemetria desktop:** `herdr-app` invia di default statistiche anonime d'uso una volta al giorno (conteggi, OS, versioni, agenti noti — mai contenuti dei terminali o nomi di file/spazi). Puoi disattivarla in **Settings → Privacy** (o con `telemetry: false` in `settings.json`). L'app mobile non invia alcuna telemetria ([privacy](https://herdr.dev/privacy/)).
- **Sicurezza delle mod:** le mod JavaScript sono codice fidato e non sandboxed; controlla il codice prima di installare mod di terzi.
- **Nomi di shell/distro non universali:** su Windows i percorsi di Git Bash e i nomi delle distro WSL dipendono dall'installazione locale (verifica con `Test-Path "C:\Program Files\Git\bin\bash.exe"` e `wsl -l -v`).

---

## Fonti primarie

- [Herdr](https://herdr.dev/) · [Herdr Mobile](https://herdr.dev/mobile/) · [herdr-core](https://herdr.dev/core/) · [Herdr TUI](https://herdr.dev/tui/) · [Privacy](https://herdr.dev/privacy/)
- [herdrdev/herdr-app (README)](https://github.com/herdrdev/herdr-app) · [docs/commands.md](https://github.com/herdrdev/herdr-app/blob/master/docs/commands.md)
- [herdrdev/herdr-core (README)](https://github.com/herdrdev/herdr-core) · [docs/machines.md](https://github.com/herdrdev/herdr-core/blob/master/docs/machines.md)
