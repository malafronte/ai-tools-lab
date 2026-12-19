# Utilities — Herdr, Tailscale e controllo remoto degli agenti

Documentazione operativa pensata per la pubblicazione online e per l'uso pratico su **Windows 11** + **smartphone** (Android / iOS): come installare e configurare **[Herdr](https://herdr.dev/)**, **[Tailscale](https://tailscale.com/)** e **OpenSSH Server**, e come combinarli per monitorare e pilotare da remoto le sessioni dei coding agent (Claude Code, Codex, Antigravity, Pi e qualsiasi CLI da terminale) senza aprire porte sul router né passare da relay cloud di terze parti.

> **Principio di sicurezza del lab.** La guida usa **segnaposto neutri** (`<tuo-utente-windows>`, `<ip-tailscale-pc>`, `INCOLLA_QUI_LA_CHIAVE_PUBBLICA`) al posto di indirizzi, nomi host o chiavi reali. Non pubblicare mai chiavi private, indirizzi IP della propria tailnet o file `authorized_keys`.

## Da dove iniziare

| Obiettivo | Guida |
| --- | --- |
| Capire cos'è Herdr, installarlo su PC e mobile, personalizzare shell (`pwsh` / Git Bash / WSL) e avvio di Conda | [guida-herdr.md](guida-herdr.md) |
| Installare Tailscale e OpenSSH Server su Windows 11 (incl. build recenti), configurare firewall e chiave SSH | [guida-tailscale-windows-openssh.md](guida-tailscale-windows-openssh.md) |
| Unire i due servizi per controllare gli agenti sul PC dal cellulare, passo per passo con scenario illustrativo | [controllo-remoto-agenti-tailscale-herdr.md](controllo-remoto-agenti-tailscale-herdr.md) |

Se parti da zero, segui l'ordine della tabella: prima **Herdr**, poi **Tailscale + OpenSSH**, infine la **guida integrata** per collegare lo smartphone e verificare il flusso completo.

## Architettura in breve

```mermaid
flowchart TD
    Phone["Smartphone (Herdr Mobile)"] -->|"SSH su tunnel WireGuard"| TS["Tailscale (100.64.0.0/10)"]
    TS -->|"TCP 22 (firewall dedicato)"| SSHD["Windows OpenSSH Server (sshd)"]
    SSHD -->|"protocollo su stdin/stdout"| HC["herdr-core (hc)"]
    HC --> Agents["Agenti e terminali (OSC 7501)"]
    HC <--> App["Herdr Desktop (herdr-app)"]
```

- **Tailscale** collega PC e telefono in una rete privata cifrata (mesh WireGuard), evitando port forwarding e IP pubblici esposti.
- **OpenSSH Server (`sshd`)** autentica lo smartphone tramite **chiave pubblica SSH**.
- **`herdr-core` (`hc`)** mantiene vivi i terminali e gli agenti anche chiudendo la finestra di `herdr-app`.
- **Herdr Mobile** si collega direttamente a `herdr-core` via SSH: nessun account Herdr e nessun server intermedio.

## Setup di riferimento verificato

Riferimento: **19 dicembre 2026**, ambiente Windows 11 locale + client Android.

| Componente | Versione / dettaglio |
| --- | --- |
| Sistema operativo PC | Windows 11 **26H2** (build `26300.10253`, account utente nel gruppo `Administrators`) |
| Herdr Desktop | `herdr-app` **0.1.21** |
| Herdr Core | `hc` **0.1.23** |
| Tailscale | **1.106.6** (installato via `winget`) |
| OpenSSH Server su Windows | `Microsoft.OpenSSH.Preview` via `winget` (`ADDLOCAL=Server`), perché `Add-WindowsCapability` ha restituito errore su sorgenti non trovate |
| Client mobile verificato | Herdr Mobile su **Android** + app **Tailscale** |

La tabella descrive la configurazione effettivamente provata su Windows 11 + Android; le istruzioni per **macOS**, **Linux** e **iOS/iPadOS** riportano quanto indicato dalla documentazione ufficiale e non sono state testate direttamente in questo laboratorio.

## Limiti noti e note metodologiche

- **Tailscale SSH server non disponibile su Windows:** l'autenticazione SSH integrata senza chiavi (`tailscale up --ssh`) vale solo su sistemi Unix/Linux/macOS; su Windows si usa il server OpenSSH nativo o Win32-OpenSSH sopra il tunnel Tailscale.
- **Herdr TUI vs nuova app desktop:** l'app mobile parla solo con `herdr-core` (`hc`), il runtime di `herdr-app`. Le sessioni avviate nella vecchia **Herdr TUI** (`herdr`) non compaiono nell'app mobile.
- **Sospensione del PC:** chiudere la finestra di `herdr-app` lascia vivi gli agenti, ma sospendere o spegnere il PC interrompe sia la connessione sia i processi in esecuzione.
- **Collaudo su rete mobile esterna:** la connessione end-to-end e l'accesso alla Inbox sono stati verificati su Android; il test con Wi-Fi disattivato in **4G/5G** è incluso come verifica finale nella guida integrata.

## Contenuto della cartella

| File | Scopo |
| --- | --- |
| [README.md](README.md) | Indice della sezione, architettura sintetica, setup verificato e limiti noti |
| [guida-herdr.md](guida-herdr.md) | Cos'è Herdr, installazione PC e mobile, uso di spazi/tab/pane, shell Windows (`pwsh`, Git Bash, WSL), avvio lazy di Conda |
| [guida-tailscale-windows-openssh.md](guida-tailscale-windows-openssh.md) | Installazione di Tailscale (PC e mobile), OpenSSH Server su build Windows recenti, firewall, `administrators_authorized_keys` e alimentazione |
| [controllo-remoto-agenti-tailscale-herdr.md](controllo-remoto-agenti-tailscale-herdr.md) | Integrazione completa end-to-end, flusso in Herdr Mobile (`Add the key yourself`), scenario illustrativo, sicurezza e troubleshooting |

## Fonti primarie

- [Herdr](https://herdr.dev/) · [Herdr Mobile](https://herdr.dev/mobile/) · [herdr-core](https://herdr.dev/core/) · [Herdr TUI](https://herdr.dev/tui/) · [Privacy Herdr](https://herdr.dev/privacy/)
- [herdrdev/herdr-app](https://github.com/herdrdev/herdr-app) · [herdrdev/herdr-core](https://github.com/herdrdev/herdr-core) · [docs/machines.md](https://github.com/herdrdev/herdr-core/blob/master/docs/machines.md)
- [Tailscale](https://tailscale.com/) · [Tailscale Download](https://tailscale.com/download/windows) · [PowerShell/Win32-OpenSSH](https://github.com/PowerShell/Win32-OpenSSH)
