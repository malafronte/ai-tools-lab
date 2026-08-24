# Esperimento — `colab-mcp` su opencode (Windows)

Risultato del test del server MCP ufficiale
[`googlecolab/colab-mcp`](https://github.com/googlecolab/colab-mcp) per far
operare un agente su una sessione Google Colab, su **Windows 11**. Setup
effettuato il 23/08/2026.

**Esito**: il server MCP **parte e risponde** all'handshake (initialize + 
`tools/list`) con l'invocazione corretta; il tool esposto è
`open_colab_browser_connection`. **Verifica dal vivo (dopo il riavvio di
opencode)**: la connessione alla sessione Colab aperta nel browser è
riuscita e l'agente ha aggiunto ed eseguito una cella di smoke test
(OK, Python 3.13.15, runtime CPU). L'uso reale richiede una sessione Colab
aperta nel browser (vedi §5).

---

## 1. Perché colab-mcp

Tra le opzioni dei findings ([`agenti-ai.md`](agenti-ai.md)) `colab-mcp` è
l'unica che su Windows evita gcloud/OAuth (riusa la sessione Colab già
autenticata nel browser) ed è ufficiale Google. La CLI `google-colab-cli` è
Linux/macOS-only.

## 2. Installazione — il problema "SRE module mismatch" su Windows

L'installazione con i metodi "canonici" fallisce su Windows per un problema di
**shim Python**:

- `uvx git+https://github.com/googlecolab/colab-mcp` → lo shim
  `colab-mcp.exe` generato da uv esegue un Python la cui stdlib non combacia →
  `AssertionError: SRE module mismatch` (miscela tra la `Lib` di cpython-3.12 e
  l'estensione `_sre` caricata);
- lo stesso vale per l'entry point `colab-mcp.exe` installato in un venv (lo
  shim punta a un Python sbagliato);
- `python -m colab_mcp` non è valido (manca `__main__`).

**La via che funziona** (Python ≥ 3.13, richiesto dal pacchetto 1.0.1):

```powershell
uv venv --python 3.13 "$env:USERPROFILE\.local\colab-mcp-venv"
uv pip install --python "$env:USERPROFILE\.local\colab-mcp-venv\Scripts\python.exe" git+https://github.com/googlecolab/colab-mcp
```

e avvio **con il python del venv**, saltando lo shim:

```powershell
"$env:USERPROFILE\.local\colab-mcp-venv\Scripts\python.exe" -c "from colab_mcp import main; main()"
```

> **Per un'installazione ripetibile (consigliata)**: usa lo script
> idempotente [`installa-colab-mcp.ps1`](installa-colab-mcp.ps1) di questa
> cartella — crea/aggiorna il venv 3.13, installa `colab-mcp`, verifica
> l'import e stampa comando + frammento di config:

> ```powershell
> pwsh -NoProfile -ExecutionPolicy Bypass -File .\installa-colab-mcp.ps1
> ```

## 3. Configurazione in opencode

Aggiunto alla config globale (`~/.config/opencode/opencode.json`) nella
sezione `mcp`:

```json
"colab-mcp": {
  "type": "local",
  "command": [
    "C:\\Users\\genna\\.local\\colab-mcp-venv\\Scripts\\python.exe",
    "-c",
    "from colab_mcp import main; main()"
  ],
  "enabled": true
}
```

> Il comando deve usare il **python del venv** (non `uvx`, non `colab-mcp.exe`):
> sono gli shim che causano l'SRE mismatch su Windows.

## 4. Verifica (handshake MCP reale)

Testato con un client MCP stdio minimale (initialize → initialized →
`tools/list`):

```
initialize OK -> server: ColabMCP 2.14.5 | protocol: 2025-06-18
tools/list OK -> 1 tool:
   - open_colab_browser_connection - Opens a connection to a Google Colab
     browser session and unlocks notebook execution for the local agent.
```

Nota sul test: sotto stdio su Windows il server è **sensibile ai tempi**
(l'handshake va inviato dopo ~1 s dall'avvio, non appena spawnato): nel mio
primo harness troppo veloce il server usciva con un errore sul write — con la
pausa di 1–1,5 s l'handshake è stabile.

### Diagnosi rapida (se i problemi riappaiono)

| Sintomo | Causa | Rimedio |
| --- | --- | --- |
| `AssertionError: SRE module mismatch` | hai usato lo shim (`uvx ...` o `colab-mcp.exe`) | usare il **python del venv**: `"...\colab-mcp-venv\Scripts\python.exe" -c "from colab_mcp import main; main()"` |
| `No module named colab_mcp.__main__` | hai usato `python -m colab_mcp` | usare `-c "from colab_mcp import main; main()"` |
| `... does not satisfy Python>=3.13` | venv con Python < 3.13 | ricreare il venv con `uv venv --python 3.13` |
| il server esce subito sotto stdio (write `Errno 22`) | handshake inviato troppo presto | attendere ~1 s prima di inviare `initialize` |
| `uv non trovato` | prerequisito mancante | installare uv: <https://docs.astral.sh/uv/> |
| il tool non compare in opencode dopo la config | config non ricaricata | **riavviare opencode** (la config MCP si legge all'avvio) |

Riepilogo della regola d'oro: su Windows avviare **sempre** con
`python.exe -c "from colab_mcp import main; main()"` del venv 3.13 — mai con
`uvx` né con `colab-mcp.exe`.

## 5. Limitazioni e note operative

- **Serve una sessione Colab nel browser**: il tool `open_colab_browser_connection`
  si aggancia a una sessione Colab aperta (l'utente apre il notebook e avvia la
  connessione). Senza quella sessione il server risponde ma non ha nulla da
  pilotare.
- **Client**: colab-mcp richiede il supporto di `notifications/tools/list_changed`
  nel client (dichiarati: Gemini CLI, Claude Code, Windsurf). **opencode non è
  tra i client dichiarati**: l'handshake funziona, ma il pieno supporto (lista
  tool dinamica) va verificato dopo il riavvio di opencode con la nuova config.
- **Token/contesto**: il server aggiunge ~1 tool e il suo peso nel contesto è
  minimo; come per ogni server MCP, va tenuto `enabled: true` solo quando serve
  (gestione centralizzata: `../mcps/`).
- **Riavviare opencode**: la config MCP si carica all'avvio — dopo la modifica
  di `opencode.json` serve un riavvio.

## 6. Riferimenti

- Repo: <https://github.com/googlecolab/colab-mcp>
- Findings e alternative (CLI ufficiale, WSL): [`agenti-ai.md`](agenti-ai.md)
- FAQ Colab: <https://research.google.com/colaboratory/faq.html>