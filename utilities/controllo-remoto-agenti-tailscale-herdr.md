# Controllare agenti AI remoti sul PC dal cellulare con Tailscale e Herdr

Questa guida unisce **[Herdr](guida-herdr.md)** e **[Tailscale + OpenSSH Server](guida-tailscale-windows-openssh.md)** per mostrare, passo dopo passo e con un esempio illustrativo realistico, come **monitorare, rispondere e pilotare dal cellulare** le sessioni dei coding agent (Claude Code, Codex, Antigravity, Pi o qualsiasi CLI da terminale) che girano sul tuo PC Windows 11.

---

## 1. Perché questa combinazione funziona bene

```mermaid
flowchart LR
    subgraph Mobile["Smartphone (ovunque)"]
        HM["Herdr Mobile"]
        TSM["App Tailscale"]
    end
    subgraph VPN["Rete privata (tailnet)"]
        WG["Tunnel WireGuard cifrato\n100.64.0.0/10"]
    end
    subgraph PC["PC Windows 11 (acceso)"]
        TSW["Tailscale Windows"]
        FW["Firewall TCP 22\nsolo 100.64.0.0/10"]
        SSHD["OpenSSH Server (sshd)\nchiave pubblica ed25519"]
        HC["herdr-core (hc)\nterminali persistenti"]
        APP["herdr-app (opzionale\nuna volta avviati gli spazi)"]
        AG["Agenti AI (OSC 7501)\nClaude Code, Codex, Antigravity..."]
    end

    HM --> TSM --> WG --> TSW --> FW --> SSHD --> HC --> AG
    APP <--> HC
```

| Vantaggio | Perché conta nella pratica |
| --- | --- |
| **Nessun relay cloud di terze parti** | Il traffico va direttamente dal telefono al PC tramite WireGuard + SSH; nessun account Herdr richiesto |
| **Nessuna porta esposta su Internet** | Niente port forwarding sul router: il firewall accetta la porta `22` solo dall'intervallo privato Tailscale (`100.64.0.0/10`) |
| **Sessioni persistenti** | Gli agenti vivono in `herdr-core` (`hc`): puoi chiudere `herdr-app` o disconnettere il telefono senza interromperli |
| **Interfaccia pensata per il telefono** | Invece di leggere testo minuscolo in una shell grezza, la **Inbox** evidenzia subito chi è in attesa (*Needs you*), chi ha finito (*Done*) e chi sta lavorando (*Working*), con `compose`, allegati foto e dettatura vocale |

---

## 2. Sequenza di collegamento (primo setup)

```mermaid
sequenceDiagram
    participant U as Utente
    participant M as Herdr Mobile
    participant T as Tailscale (WireGuard)
    participant W as Windows (sshd + hc)

    U->>M: Inserisce Address (100.x.y.z), User, Port 22
    M->>T: Avvia connessione SSH
    T->>W: Inoltra TCP 22 (regola firewall 100.64.0.0/10)
    W-->>M: Presenta fingerprint host SSH
    U->>M: Conferma fingerprint
    M-->>U: Propone "Sign in once" o "Add the key yourself"
    U->>M: Sceglie "Add the key yourself" e copia la chiave pubblica
    U->>W: Aggiunge la chiave in administrators_authorized_keys + icacls + restart sshd
    M->>W: Autenticazione con chiave ed25519
    W->>M: Sessione diretta con herdr-core (Inbox, spazi, terminali)
```

---

## 3. Procedura end-to-end (dal PC vuoto al telefono connesso)

### Passo 1 — Prerequisiti sui due dispositivi

1. **Herdr** installato su PC (`herdr-app` + `herdr-core`) e smartphone (**Herdr** / **Herdr Mobile**): vedi [guida-herdr.md](guida-herdr.md).
2. **Tailscale** installato su PC e smartphone (stesso account) e **OpenSSH Server (`sshd`)** attivo con regola firewall limitata a `100.64.0.0/10`: vedi [guida-tailscale-windows-openssh.md](guida-tailscale-windows-openssh.md).

*(Ricorda: se `Add-WindowsCapability` fallisce sulle build recenti di Windows 11 con *"The source files could not be found"*, usa `winget install --id Microsoft.OpenSSH.Preview -e --override "ADDLOCAL=Server"`, come documentato nella guida Tailscale sez. 4.)*

### Passo 2 — Verifica rapida sul PC prima di aprire l'app mobile

Da PowerShell:

```powershell
# Verifica che herdr-core risponda e che l'ambiente SSH/Tailscale sia pronto
hc --version
herdr-app --version
Get-Service -Name sshd | Select-Object Name, Status, StartType
& 'C:\Program Files\Tailscale\tailscale.exe' ip -4
& 'C:\Program Files\Tailscale\tailscale.exe' status
whoami
whoami /groups | Select-String 'Administrators|S-1-5-32-544'
```

Prendi nota di tre valori:
- **Address:** l'IP Tailscale del PC (`100.x.y.z`, oppure il nome MagicDNS mostrato da `tailscale status`);
- **User:** il tuo nome utente Windows (`<tuo-utente-windows>`);
- **Port:** `22`.

### Passo 3 — Aggiungi il PC in Herdr Mobile

Apri **Herdr Mobile** (con **Tailscale attivo** sul telefono) e inserisci nella schermata iniziale di connessione:

- **Address:** `<ip-tailscale-pc>` (es. `100.x.y.z`) oppure `<nome-pc>.<tailnet>.ts.net`
- **User:** `<tuo-utente-windows>`
- **Port:** `22`

> **Nota importante:** in questa prima schermata **non compare ancora nessuna chiave SSH** — è normale. L'app chiede prima l'indirizzo, poi verifica il fingerprint dell'host e solo nel passaggio successivo propone come autenticarsi.

### Passo 4 — Scegli `Add the key yourself`

Dopo aver confermato il fingerprint del PC, Herdr Mobile propone due opzioni:

1. **`Sign in once`** — Herdr prova ad aggiungere la chiave usando una volta la password.
2. **`Add the key yourself`** — Herdr mostra la chiave pubblica/comando e **non vede mai la tua password**.

**Scegli sempre l'opzione 2 (`Add the key yourself`).** Su Windows ci sono due ragioni concrete:
- Herdr non gestisce né transita la tua password (e con account Microsoft dovresti comunque inserire la password dell'account, non il PIN di Windows Hello).
- Su un account **amministratore**, i comandi automatici pensati per Linux/macOS spesso falliscono o scrivono in `~/.ssh/authorized_keys`, che OpenSSH su Windows **ignora** per gli amministratori.

Copia **solo la chiave pubblica** (la riga che inizia con `ssh-ed25519 ...` — controlla sempre che non sia una chiave privata; **non** eseguire su PowerShell un eventuale comando `bash`/`sh` proposto dall'app).

### Passo 5 — Autorizza la chiave pubblica sul PC Windows

Se il tuo account è **amministratore** (verifica fatta al Passo 2), esegui in **PowerShell come amministratore**:

```powershell
$pubKey = 'INCOLLA_QUI_LA_CHIAVE_PUBBLICA'
$authFile = 'C:\ProgramData\ssh\administrators_authorized_keys'

if (-not (Test-Path $authFile) -or -not (Select-String -Path $authFile -Pattern $pubKey -SimpleMatch -Quiet)) {
    Add-Content -Path $authFile -Value $pubKey -Encoding ascii
}

icacls $authFile /inheritance:r
icacls $authFile /grant '*S-1-5-18:F'
icacls $authFile /grant '*S-1-5-32-544:F'
Restart-Service sshd

icacls $authFile
```

Output atteso:

```text
C:\ProgramData\ssh\administrators_authorized_keys BUILTIN\Administrators:(F)
                                                  NT AUTHORITY\SYSTEM:(F)

Successfully processed 1 files; Failed processing 0 files
```

*(Se invece il tuo è un account Windows **standard**, non amministratore, inserisci la chiave in `%USERPROFILE%\.ssh\authorized_keys`.)*

### Passo 6 — Completa la connessione ed entra nella Inbox

Torna su **Herdr Mobile** e completa la verifica: dovresti entrare direttamente nella **Inbox** del PC.

- Se sul PC non hai ancora avviato agenti che supportano **OSC 7501**, è normale vedere la Inbox vuota o con pochi elementi.
- Per una prova immediata, sul PC apri **`herdr-app`**, crea uno spazio (es. `demo-progetto`) e avvia un agente (Claude Code, Codex, Antigravity o Pi): lo vedrai comparire sul telefono in tempo reale.

### Passo 7 — Collaudo fuori casa (4G/5G)

Per verificare che il collegamento funzioni davvero in mobilità (non solo sulla rete domestica):
1. Sul telefono **disattiva il Wi-Fi** (passando a 4G/5G).
2. Controlla che **Tailscale** resti attivo sullo smartphone.
3. Riapri **Herdr Mobile** ed entra in un terminale sul PC: se leggi l'output e puoi scrivere un comando, il tunnel remoto funziona anche fuori casa.

---

## 4. Scenario illustrativo: gestire una sessione di refactoring mentre sei fuori

Immagina di dover lanciare un task lungo su un progetto prima di uscire dalla postazione.

### A. Preparazione sul PC (2 minuti)

1. Apri **`herdr-app`** e crea **uno spazio dedicato al repository** (es. `webapp-api`).
2. Crea due tab con nomi chiari (`F2`):
   - `1` → `refactor-auth` (dove avvii il coding agent, es. Claude Code o Codex);
   - `2` → `dev-server` (normale shell `pwsh` o Git Bash per test manuali / log).
3. Affida il task all'agente e controlla che in `herdr-app` compaia lo stato **`Working`**.
4. Verifica che Windows **non vada in sospensione** (Impostazioni → Alimentazione e batteria → Sospensione: *Mai* quando collegato alla corrente). Puoi bloccare lo schermo con `Win+L` e anche chiudere la finestra di `herdr-app`: l'agente continua a girare dentro `herdr-core`.

### B. Controllo dal cellulare (fuori casa)

1. Apri **Tailscale** (se non è già attivo in background) e poi **Herdr Mobile**.
2. Nella **Inbox** trovi l'agente `refactor-auth` raggruppato in base al suo stato:
   - **`Working`**: sta ancora eseguendo il compito (puoi aprire il terminale live per dare un'occhiata all'output, senza ridimensionare il desktop).
   - **`Needs you` / `Blocked`** (pallino blu non letto): l'agente ha bisogno di una conferma o di una scelta.
   - **`Done`**: ha terminato il task mentre eri via.
3. **Rispondere o sbloccare l'agente:**
   - Per scelte rapide (`y`, `Invio`, `Esc`, frecce): usa direttamente il terminale live e la barra tasti (`Esc`, `Ctrl`, `Tab`, frecce). Dalla Inbox puoi anche fare swipe a sinistra per inviare `Esc` o a destra per *pin* / segnare come letto.
   - Per istruzioni più articolate: tocca **compose**, scrivi o detta a voce (o allega uno screenshot) e invia — il testo arriva all'agente come un unico blocco seguito da `Invio`.
4. **Controllare anche la shell `dev-server` (non-agente):**
   - Le normali shell `pwsh.exe` o `bash.exe` non emettono `OSC 7501`, quindi non finiscono come agenti nella Inbox.
   - Dalla Inbox **tira verso il basso o tocca la ricerca** per aprire qualsiasi terminale attivo, oppure usa la **mappa delle tab/pane** dello spazio `webapp-api` e seleziona `dev-server`.

### Perché toccando uno spazio si può riaprire sempre la stessa tab?

È un comportamento facile da fraintendere alla prima prova. Ad esempio, se hai un solo spazio `~` con quattro tab — tre normali shell `pwsh.exe` (`status: null`, `active: false`) e una tab con un agente OSC 7501 (`status: "idle"`, `active: true`) — toccare lo spazio apre sempre quella tab dell'agente: sia perché è la **tab attiva**, sia perché è l'**unico terminale con stato agente**.

Due abitudini risolvono tutto:
- Usare **uno spazio per progetto** (anziché accumulare tutti i progetti dentro `~`) e **rinominare le tab** (`F2`).
- Su mobile, passare dalla **ricerca** o dalla **mappa delle tab/pane** quando vuoi aprire una shell che non compare nella Inbox.

---

## 5. Sicurezza operativa e manutenzione

- **Esposizione minima:** la regola firewall `OpenSSH-Server-In-TCP` limitata a `100.64.0.0/10` impedisce qualsiasi tentativo SSH da Internet o dalla Wi-Fi locale non-Tailscale.
- **Chiavi pubbliche vs private:** la chiave `ssh-ed25519 ... herdr-mobile` che copi in `administrators_authorized_keys` è la chiave **pubblica**. Non esportare, inviare o pubblicare mai chiavi private.
- **Smarrimento o cambio del telefono:**
  1. Rimuovi il dispositivo dal pannello di amministrazione di **Tailscale**.
  2. Elimina la riga corrispondente da `C:\ProgramData\ssh\administrators_authorized_keys` e lancia `Restart-Service sshd`.
- **Chiudere `herdr-app` vs spegnere il PC:** chiudere la finestra lascia vivi gli agenti in `herdr-core`; spegnere, riavviare o sospendere il PC interrompe le sessioni.
- **Aggiornamenti:** `hc update` aggiorna `herdr-core` mantenendo attive le sessioni correnti; verifica occasionalmente anche gli aggiornamenti di `herdr-app`, `Tailscale` e `Microsoft.OpenSSH.Preview` (`winget upgrade`).

---

## 6. Risoluzione rapida dei problemi end-to-end

| Sintomo | Causa probabile | Soluzione |
| --- | --- | --- |
| Non vedo nessuna chiave SSH nella prima schermata di Herdr Mobile | Comportamento normale | Compila `Address`, `User`, `Port: 22` e procedi: la chiave compare dopo il fingerprint |
| In Herdr Mobile vedo solo un terminale e non le altre shell | Le shell `pwsh`/`bash` non emettono OSC 7501 | Usa la **ricerca** nella Inbox o la **mappa tab/pane** |
| Toccando lo spazio riapre sempre la stessa tab | La tab ha `active: true` ed/o è l'unico agente nello spazio | Verifica con `herdr-app ls` su PC; seleziona la tab desiderata da ricerca/mappa o organizza uno spazio per progetto |
| `Add the key yourself` mostra un comando bash | Istruzione pensata per Linux/macOS | Copia solo `ssh-ed25519 ...` e usalo nello script PowerShell per `administrators_authorized_keys` (Passo 5) |
| Funziona in Wi-Fi ma non in 4G/5G | Tailscale spento sul telefono o sessione scaduta | Riapri l'app Tailscale sullo smartphone e verifica `tailscale status` sul PC |
| Non risponde più dopo qualche ora di assenza | PC andato in sospensione | Imposta la sospensione automatica su *Mai* (collegato alla corrente) |
| `hc` non trovato o handshake interrotto subito | `PATH` utente non include `herdr-core` o profilo shell scrive su `stdout` | Verifica `Get-Command hc` e lascia `DefaultShell` di OpenSSH su `cmd.exe` |

---

## 7. Stato di verifica e limiti dichiarati

- **Verificato dal vivo** (19 dicembre 2026):
  - Windows 11 26H2 (build `26300.10253`), utente membro di `BUILTIN\Administrators`.
  - `herdr-app 0.1.21` e `hc 0.1.23` installati e operativi; diagnostica reale di spazi/tab con `herdr-app ls` e `hc ls`.
  - `Tailscale 1.106.6` su PC e app **Tailscale** + **Herdr Mobile** su **Android** collegati nella stessa tailnet.
  - Fallback `Microsoft.OpenSSH.Preview` via `winget` (`ADDLOCAL=Server`), regola firewall ristretta a `100.64.0.0/10`, chiave pubblica `ed25519` in `C:\ProgramData\ssh\administrators_authorized_keys` con ACL `SYSTEM:(F)` e `Administrators:(F)` e accesso confermato alla **Inbox** di Herdr Mobile.
- **Non verificato direttamente in questo laboratorio:**
  - Client **iOS/iPadOS** e host **macOS/Linux** (descritti dalla documentazione ufficiale).
  - Prova sul campo in **4G/5G** fuori dalla Wi-Fi domestica (prevista come collaudo finale al Passo 7).
  - Chiusura/comportamento di `bash` o `wsl` lanciati tramite scorciatoia `terminal.open` con `argv` su Windows.

---

## Fonti primarie

- [Herdr](https://herdr.dev/) · [Herdr Mobile](https://herdr.dev/mobile/) · [herdr-core](https://herdr.dev/core/) · [docs/machines.md](https://github.com/herdrdev/herdr-core/blob/master/docs/machines.md)
- [Tailscale](https://tailscale.com/) · [Tailscale SSH](https://tailscale.com/kb/1193/tailscale-ssh)
- [PowerShell/Win32-OpenSSH](https://github.com/PowerShell/Win32-OpenSSH) · [OpenSSH Server su Windows (Microsoft Learn)](https://learn.microsoft.com/windows-server/administration/openssh/openssh_install_firstuse)
