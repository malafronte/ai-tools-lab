# Guida completa a `google-colab-cli`

Riferimento operativo per [`googlecolab/google-colab-cli`](https://github.com/googlecolab/google-colab-cli) (`>= 0.8.1`) su **Linux, macOS e Windows**.

---

## 1. Installazione isolata (consigliata)

Usare [`uv`](https://docs.astral.sh/uv/) per mantenere la CLI e le sue dipendenze isolate dal Python di sistema:

```bash
uv tool install google-colab-cli
colab version
colab --help
```

Aggiornamento e rimozione:
```bash
uv tool upgrade google-colab-cli
uv tool uninstall google-colab-cli
```

> **Nota su Windows**: il `README.md` storico del repository riporta ancora *Linux/macOS only*, ma dalla versione **`0.8.1`** (che ha rimosso il vecchio comando `console` basato su `termios`) la CLI si installa e si avvia nativamente anche su Windows (`colab.exe` in `%USERPROFILE%\.local\bin`). Per usare `colab ssh`, abilita il client **OpenSSH** di Windows e assicurati di avere una chiave in `~/.ssh/id_ed25519` (oppure usa `-i <chiave>`). Se incontri limiti specifici in un workflow complesso, puoi comunque eseguirla dentro **WSL2**.

---

## 2. Modello mentale

- **Sessione = VM allocata + kernel Jupyter vivo**: `colab new` crea una VM a consumo di compute unit; `colab stop` la termina.
- **Stato persistente del kernel**: chiamate successive a `colab exec` o `colab repl` si ricollegano allo *stesso* kernel remoto (import, variabili e funzioni restano in memoria finché non esegui `colab restart-kernel` o `colab stop`).
- **Directory predefinita `/content`**: `exec`, `repl`, `run` e `ssh` partono da `/content`.
- **Selezione automatica sessione**: se hai una sola sessione attiva, `-s <nome>` può essere omesso; negli script e con agenti AI è sempre meglio esplicitarlo.

---

## 3. Autenticazione

Le opzioni globali vanno **prima** del sottocomando:

### A) OAuth2 utente (`--auth oauth2`, predefinito)
Al primo comando (`colab usage` o `colab sessions`) avvia il flusso OAuth2 copia-incolla via browser e salva il token nel keyring del sistema operativo. Per cambiare account:
```bash
colab logout
```

### B) Application Default Credentials (`--auth adc`)
Consigliata per ambienti *headless*, CI o automazioni senza browser. Il backend richiede esplicitamente tutti e quattro gli scope seguenti:
```bash
gcloud auth application-default login \
  --scopes=openid,https://www.googleapis.com/auth/cloud-platform,https://www.googleapis.com/auth/userinfo.email,https://www.googleapis.com/auth/colaboratory

colab --auth adc sessions
```

### Verifica rapida e differenza con `colab auth`
- `colab whoami` *(comando diagnostico)* mostra email attiva, scope, audience e scadenza del token CLI.
- `colab auth -s <nome>` **non** autentica la CLI locale: inietta credenziali GCP *dentro la VM* per far funzionare BigQuery o Google Cloud Storage nel codice remoto.

---

## 4. Opzioni globali e indice comandi

### Opzioni globali
- `--auth {oauth2,adc}` — strategia di autenticazione
- `-c, --client-oauth-config PATH` — JSON credenziali client OAuth2 custom
- `--config PATH` — file di stato sessioni alternativo (utile per isolare esecuzioni parallele)
- `--logtostderr` — invia i log su `stderr`
- `--public-api / --no-public-api` — seleziona Colab Public API (`COLAB_CLI_PUBLIC_API`)

### Gestione sessioni
| Comando | Descrizione |
| :--- | :--- |
| `colab new [-s NOME] [--gpu GPU] [--tpu TPU] [--high-mem]` | Alloca una VM (`GPU`: `T4`, `L4`, `G4`, `H100`, `A100`; `TPU`: `v5e1`, `v6e1`). |
| `colab sessions` | Elenca le sessioni attive sul backend e ripulisce voci locali obsolete. |
| `colab status [-s NOME]` | Mostra hardware, machine shape, stato (`IDLE`/`BUSY`) e ultima esecuzione. |
| `colab restart-kernel [-s NOME]` | Riavvia il kernel Python mantenendo la VM accesa. |
| `colab stop [-s NOME] [--all]` | Ferma la sessione (o tutte con `--all`) e rilascia le risorse. |
| `colab url [-s NOME] [--open]` | Stampa o apre nel browser l'URL collegato alla sessione CLI. |

### Esecuzione e shell
| Comando | Descrizione |
| :--- | :--- |
| `colab run [--gpu ...] [--keep] [--env K=V] SCRIPT [ARGS...]` | Alloca VM nuova, esegue `SCRIPT` con `sys.argv`, rilascia la VM al termine. Separa `[colab]` su `stderr` e output su `stdout`. |
| `colab exec [-s NOME] [-f FILE] [--timeout SEC] [--env K=V] [--output-image PATH]` | Esegue codice da `stdin`, `.py` o `.ipynb` (salva `<nome>_output.ipynb`). Usa `--timeout 0` per comandi lunghi senza output IOPub continuo. |
| `colab repl [-s NOME]` | REPL interattiva (o piped `stdin` fino a `EOF`). |
| `colab ssh [-s NOME] [--proxy-mode] [-i KEY] [--force] [-- CMD ...]` | Shell SSH over WebSocket, comando one-shot (`-- CMD`) oppure bridge `ProxyCommand` per tunnel e IDE. |

### File, pacchetti e utilità
| Comando | Descrizione |
| :--- | :--- |
| `colab ls / upload / download / rm / edit` | Operazioni sui file della VM (`/content/...`). |
| `colab install [-s NOME] [-r FILE \| PKG...]` | Installa pacchetti sulla VM (`uv pip install --system`, fallback `pip`). |
| `colab drivemount [-s NOME] [PATH]` | Monta Google Drive su `/content/drive` (richiede TTY interattivo). |
| `colab log [-s NOME] [-n N] [-t TYPE] [-o FILE]` | Esporta log e cronologia in `.ipynb`, `.md`, `.txt` o `.jsonl`. |
| `colab usage` / `colab pay` | Mostra saldo compute units / apre la pagina abbonamento. |
| `colab readme` / `colab skill` / `colab update` | Stampa docs integrati o controlla aggiornamenti. |

---

## 5. Risoluzione problemi comuni

| Errore / Sintomo | Causa probabile | Soluzione |
| :--- | :--- | :--- |
| `HTTP 503` su `colab new --gpu L4` | Capacità temporaneamente esaurita o ToS mai accettati su account nuovo | Verifica con `colab new -s test && colab stop -s test`. Se CPU funziona, è solo capacità momentanea dell'acceleratore (prova `--gpu T4 --high-mem` o riprova dopo poco). |
| `TimeoutError: no message from the kernel for 30s` | `--timeout` predefinito a 30s su `colab exec` durante build/download lunghi | Passa `--timeout 0` e inoltra l'output dei sottoprocessi tramite `print(..., flush=True)`. |
| `401` / `403` da CLI | Token scaduto o scope ADC incompleti | Controlla con `colab whoami`; ripeti `colab logout` + `colab usage` oppure `gcloud auth application-default login` con tutti i 4 scope. |
| `429` su `colab ssh` | Limite connessioni SSH concorrenti raggiunto | Usa `colab ssh -s <nome> --force` oppure ripiega su `colab exec`. |
