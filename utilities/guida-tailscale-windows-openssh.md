# Guida a Tailscale e OpenSSH Server su Windows 11 (con Mobile)

Questa guida descrive come collegare in modo privato un **PC Windows 11** e uno **smartphone** (Android / iOS) con **[Tailscale](https://tailscale.com/)** e abilitare **OpenSSH Server** su Windows — incluse le soluzioni ai problemi tipici delle **versioni recenti di Windows 11** (come il build `26300` / `26H2`) e la configurazione corretta delle **chiavi SSH per account amministratore**.

---

## 1. Cos'è Tailscale e quando serve

[Tailscale](https://tailscale.com/) è una **VPN mesh zero-config** basata su **WireGuard**: unisce i tuoi dispositivi in una rete privata virtuale (*tailnet*), assegnando a ciascuno un indirizzo IP stabile nell'intervallo `100.64.0.0/10` (es. `100.x.y.z`) e un nome **MagicDNS** (es. `<nome-pc>.<tailnet>.ts.net`).

| Dove ti trovi col telefono | Serve Tailscale? |
| --- | --- |
| Stessa rete Wi-Fi di casa | **No**, basta raggiungere l'IP locale del PC via SSH |
| Fuori casa (4G/5G o altra Wi-Fi) | **Sì** (Tailscale o un'altra VPN personale come WireGuard). Evita di esporre la porta `22` su Internet con il port forwarding del router |

---

## 2. Chiarimento chiave per Windows: Tailscale SSH non fa da server

Nella documentazione di molti tool (incluso Herdr) si legge che *Tailscale SSH* consente di collegarsi senza gestire chiavi SSH. **Questa funzione lato server (`tailscale up --ssh`) non è supportata su Windows**: funziona solo su sistemi Unix/Linux/macOS.

| Ruolo su Windows | Supporto |
| --- | --- |
| **Client** (partire da Windows verso un server Linux con Tailscale SSH) | Supportato |
| **Rete privata WireGuard** (collegare telefono e PC Windows) | Supportato |
| **Server Tailscale SSH** (ricevere connessioni senza chiavi su Windows) | **Non supportato** |

Di conseguenza, su Windows la combinazione corretta è:
- **Tailscale** come tunnel/rete privata cifrata tra telefono e PC;
- **OpenSSH Server** (nativo o `Microsoft.OpenSSH.Preview` / Win32-OpenSSH) per accettare connessioni SSH e verificare la chiave pubblica del telefono.

---

## 3. Installare Tailscale su PC e smartphone

### Su PC (Windows 11)

Apri **PowerShell 7 (`pwsh`) come amministratore** ed esegui:

```powershell
winget install --id Tailscale.Tailscale -e
```

*(In alternativa puoi usare l'installer ufficiale da [tailscale.com/download/windows](https://tailscale.com/download/windows). Nel laboratorio è stata verificata la versione `1.106.6`.)*

Poi avvia **Tailscale** dal menu Start ed effettua il login con il tuo account (Google, Microsoft, GitHub o altro provider supportato).

### Su smartphone (Android / iOS)

1. Installa **Tailscale** da Google Play o App Store.
2. Accedi **con lo stesso account** usato sul PC.
3. Attiva la VPN nell'app.

### Verifica della tailnet dal PC

```powershell
& 'C:\Program Files\Tailscale\tailscale.exe' ip -4
& 'C:\Program Files\Tailscale\tailscale.exe' status
```

*(Se hai riaperto un nuovo terminale dopo l'installazione, di solito basta anche `tailscale ip -4` e `tailscale status`.)*

Annota:
- l'**IP Tailscale IPv4** del PC (formato `100.x.y.z`);
- il **nome macchina** (o nome MagicDNS, se abilitato nella tua tailnet).

In `tailscale status` dovresti vedere sia il PC (`windows`) sia lo smartphone (`android` o `ios`) nello stesso elenco.

---

## 4. Installare OpenSSH Server su Windows 11

### Metodo standard (da provare per primo)

In **PowerShell come amministratore**:

```powershell
Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0
Set-Service -Name sshd -StartupType Automatic
Start-Service -Name sshd
```

Se tutto va a buon fine, `sshd` sarà attivo e passerai subito al punto 5 (Firewall).

### Errore frequente sulle versioni recenti di Windows: *"The source files could not be found"*

Su build recenti di Windows 11 — verificato direttamente su **Windows 11 26H2, build `26300.10253`** — oppure quando policy aziendali o server WSUS impediscono il download di *Features on Demand*, `Add-WindowsCapability` può fallire così:

```text
Add-WindowsCapability: The source files could not be found.
Use the "Source" option to specify the location of the files that are required to restore the feature.
```

Di conseguenza anche `Set-Service sshd` e `Start-Service sshd` falliscono perché il servizio `sshd` non è stato creato.

#### Cause più comuni
- **Build Windows molto recente**, per la quale Windows Update / *Features on Demand* non trova il pacchetto corrispondente alla revisione corrente.
- **Policy di gruppo o WSUS** (`HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU` → `UseWUServer = 1`) che bloccano il recupero diretto delle funzionalità facoltative. *(Nel nostro test su Windows 11 26H2 `UseWUServer` non era impostata: il problema dipendeva direttamente dalla sorgente FoD.)*
- **Macchina offline** o senza accesso ai server di aggiornamento Microsoft.

#### Soluzione consigliata (verificata): `Microsoft.OpenSSH.Preview` via `winget`

Questo aggira completamente *Features on Demand* usando il pacchetto ufficiale Microsoft [Win32-OpenSSH](https://github.com/PowerShell/Win32-OpenSSH). Passare `--override "ADDLOCAL=Server"` installa **solo il server** e lascia intatti il client OpenSSH e il servizio `ssh-agent` già presenti su Windows.

In **PowerShell come amministratore**:

```powershell
# 1. Installa solo il componente Server
winget install --id Microsoft.OpenSSH.Preview -e --override "ADDLOCAL=Server"
```

> **Nota sull'installer:** usando `--override` in `winget`, gli argomenti sostituiscono quelli silenziosi predefiniti dell'MSI; potrebbe quindi aprirsi il wizard grafico di installazione. In tal caso prosegui mantenendo selezionato il componente **Server**.

```powershell
# 2. Imposta l'avvio automatico e avvia il servizio sshd
Set-Service -Name sshd -StartupType Automatic
Start-Service -Name sshd

# 3. Verifica lo stato del servizio
Get-Service -Name sshd | Select-Object Name, Status, StartType
```

#### Alternativa senza canale Preview (rilascio stabile)

Se preferisci evitare il pacchetto *Preview*:
1. Scarica `OpenSSH-Win64.zip` dalle release ufficiali di [PowerShell/Win32-OpenSSH](https://github.com/PowerShell/Win32-OpenSSH/releases).
2. Estrai la cartella in `C:\Program Files\OpenSSH`.
3. Da PowerShell **come amministratore**:
   ```powershell
   cd 'C:\Program Files\OpenSSH'
   powershell.exe -ExecutionPolicy Bypass -File .\install-sshd.ps1
   Set-Service -Name sshd -StartupType Automatic
   Start-Service -Name sshd
   ```

*(Per PC gestiti da dominio/WSUS esiste anche l'opzione di abilitare temporaneamente in `gpedit.msc` «Scaricare contenuto per il ripristino e funzionalità facoltative direttamente da Windows Update anziché da WSUS», oppure specificare `-Source` con una ISO matching del build Windows. Su PC personali `winget` è quasi sempre più rapido.)*

---

## 5. Configurare il firewall di Windows (solo rete Tailscale)

Per evitare di esporre la porta TCP `22` sulla LAN o su Wi-Fi pubbliche, conviene limitare la regola in ingresso **al solo intervallo Tailscale (`100.64.0.0/10`)**.

Controlla prima se esiste già una regola:

```powershell
Get-NetFirewallRule -Name '*OpenSSH*','*sshd*' -ErrorAction SilentlyContinue |
    Select-Object Name, DisplayName, Enabled, Action, Profile
```

- **Se non esiste nessuna regola**, creala già ristretta a Tailscale:
  ```powershell
  New-NetFirewallRule `
      -Name 'OpenSSH-Server-In-TCP' `
      -DisplayName 'OpenSSH Server (sshd - Tailscale)' `
      -Enabled True `
      -Direction Inbound `
      -Protocol TCP `
      -Action Allow `
      -LocalPort 22 `
      -RemoteAddress '100.64.0.0/10'
  ```
- **Se `OpenSSH-Server-In-TCP` esiste già**, restringila a Tailscale:
  ```powershell
  Set-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' -Enabled True -RemoteAddress '100.64.0.0/10'
  ```

Per verificare il risultato (incluso il profilo di rete dell'interfaccia `Tailscale`):

```powershell
Get-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' |
    Get-NetFirewallAddressFilter |
    Select-Object RemoteAddress

Get-NetConnectionProfile | Select-Object Name, InterfaceAlias, NetworkCategory
```

Un `RemoteAddress` pari a `100.64.0.0/255.192.0.0` (equivalente a `100.64.0.0/10`) con `Enabled: True` e `Profile: Any` garantisce che SSH sia raggiungibile solo dai dispositivi della tua tailnet, indipendentemente dal fatto che Windows classifichi la Wi-Fi o Tailscale come `Public` o `Private`.

*(Se desideri collegarti anche direttamente via IP LAN di casa senza Tailscale, puoi ampliare la regola o crearne una seconda per la sottorete locale sul profilo `Private`.)*

---

## 6. Autorizzare la chiave pubblica SSH su Windows

È il passaggio che genera più errori su Windows perché **si comporta diversamente da Linux e macOS** quando l'utente appartiene al gruppo `Administrators`.

### Controlla se il tuo account è amministratore

```powershell
whoami
whoami /groups | Select-String 'Administrators|S-1-5-32-544'
```

- **Account standard (nessuna riga `S-1-5-32-544`):** la chiave pubblica va in `%USERPROFILE%\.ssh\authorized_keys`.
- **Account amministratore (presente `BUILTIN\Administrators` / `S-1-5-32-544` — caso tipico sui PC personali):** OpenSSH su Windows **ignora** `%USERPROFILE%\.ssh\authorized_keys` e legge esclusivamente:
  ```text
  C:\ProgramData\ssh\administrators_authorized_keys
  ```

### Script idempotente per account amministratore

In **PowerShell come amministratore**, sostituisci `INCOLLA_QUI_LA_CHIAVE_PUBBLICA` con la sola riga della chiave pubblica (inizia con `ssh-ed25519 ...`; **non** incollare comandi `bash` né chiavi private):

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

#### Perché i SID `*S-1-5-18` e `*S-1-5-32-544`?
- `*S-1-5-18` = `NT AUTHORITY\SYSTEM`
- `*S-1-5-32-544` = `BUILTIN\Administrators`

Funzionano su Windows in **qualsiasi lingua** (evitano errori dovuti a nomi localizzati dei gruppi). Nell'output finale di `icacls` devono comparire **solo** quei due account con permesso `(F)` (Controllo completo): se esistono altri permessi o ereditarietà attiva, `sshd` rifiuta silenziosamente la chiave per motivi di sicurezza.

### Due dettagli importanti su Windows

1. **Account Microsoft e PIN di Windows Hello:** se provi ad autenticarti con password via SSH, il **PIN** non funziona — serve la password vera dell'account Microsoft. Usare una **chiave SSH** evita del tutto questo problema.
2. **Non cambiare `DefaultShell` di OpenSSH se non serve:** di default Windows OpenSSH avvia `cmd.exe`, non PowerShell. Per strumenti come `herdr-core` (che trasportano un protocollo binario su `stdin`/`stdout`) è un **vantaggio**: `cmd.exe` parte istantaneamente e non esegue `profile.ps1` (evitando sia eventuali ritardi come l'hook di Conda sia testo stampato per errore su `stdout`).

---

## 7. Alimentazione e sospensione del PC

Per raggiungere il PC da remoto quando non sei davanti alla scrivania:
- Apri **Impostazioni → Sistema → Alimentazione e batteria → Sospensione** e imposta su **Mai** (almeno quando collegato alla corrente) il tempo di sospensione automatica del PC.
- Un semplice blocco schermo (`Win+L`) o lo spegnimento del **monitor** vanno benissimo: non interrompono né Tailscale né `sshd` né i processi in background.
- La **sospensione** o lo **spegnimento**, invece, chiudono la connessione fino al risveglio.

*(Se usi un portatile e vuoi chiudere il coperchio lasciandolo attivo, imposta «Nessuna azione» alla chiusura del coperchio quando è alimentato a corrente — tenendo conto della ventilazione e della batteria.)*

---

## 8. Checklist finale di verifica

```powershell
# 1. Servizio SSH attivo e automatico
Get-Service -Name sshd | Select-Object Name, Status, StartType

# 2. Tailscale connesso con IP 100.x.y.z
& 'C:\Program Files\Tailscale\tailscale.exe' status

# 3. Firewall attivo e ristretto a 100.64.0.0/10
Get-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' | Select-Object Name, Enabled, Action, Profile
Get-NetFirewallRule -Name 'OpenSSH-Server-In-TCP' | Get-NetFirewallAddressFilter | Select-Object RemoteAddress

# 4. File chiave con permessi corretti (se account amministratore)
icacls 'C:\ProgramData\ssh\administrators_authorized_keys'
```

## 9. Risoluzione rapida dei problemi

| Sintomo | Causa più probabile | Soluzione |
| --- | --- | --- |
| `Add-WindowsCapability: The source files could not be found` | Build Windows recente / *Features on Demand* bloccato o offline | Usa `winget install --id Microsoft.OpenSSH.Preview -e --override "ADDLOCAL=Server"` (sez. 4) |
| Connessione in timeout dal telefono | Tailscale spento su uno dei due dispositivi, firewall bloccato o PC in sospensione | Verifica `tailscale status`, la regola `OpenSSH-Server-In-TCP` (`100.64.0.0/10`) e il servizio `sshd` |
| La chiave SSH viene rifiutata e chiede la password | Chiave messa in `~/.ssh/authorized_keys` su account admin, oppure ACL troppo ampie | Spostala in `C:\ProgramData\ssh\administrators_authorized_keys`, riapplica `icacls` (solo `SYSTEM` e `Administrators`) e riavvia `sshd` |
| `Permission denied` inserendo il PIN Windows | Windows OpenSSH non accetta il PIN di Windows Hello | Usa l'autenticazione con chiave SSH |
| Il client SSH chiude la connessione subito dopo il login | Lo script di shell predefinita stampa testo su `stdout` | Lascia `DefaultShell` su `cmd.exe` o rimuovi output superflui su `stdout` nel profilo |

---

## Fonti primarie

- [Tailscale](https://tailscale.com/) · [Download Windows](https://tailscale.com/download/windows) · [Tailscale SSH](https://tailscale.com/kb/1193/tailscale-ssh)
- [PowerShell/Win32-OpenSSH](https://github.com/PowerShell/Win32-OpenSSH) · [Releases](https://github.com/PowerShell/Win32-OpenSSH/releases)
- [Documentazione Microsoft: OpenSSH Server su Windows](https://learn.microsoft.com/windows-server/administration/openssh/openssh_install_firstuse)
