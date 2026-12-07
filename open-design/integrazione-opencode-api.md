# OpenCode Go come provider API in OpenDesign

Oltre all'agent CLI, OpenDesign può usare OpenCode tramite un **provider API
OpenAI-compatible**. In questa configurazione il modello non viene eseguito da
una CLI locale: OpenDesign invia le richieste HTTP al provider.

> In questa pagina “API native OpenCode” indica l'API OpenAI-compatible di
> **OpenCode Go**, non il server locale `opencode serve`. Il server locale di
> OpenCode è un'altra interfaccia e non viene usato direttamente da questo
> setup.

## 1. Architettura

```text
OpenDesign (provider API OpenAI-compatible)
        |
        |  http://127.0.0.1:8787/v1
        v
Proxy locale opendesign-go-proxy.mjs
        |
        |  https://opencode.ai/inference/go/openai/v1
        v
OpenCode Go
```

Il proxy è necessario perché OpenCode Go richiede l'header:

```text
x-opencode-session: <id>
```

Se OpenDesign chiama direttamente l'endpoint OpenCode Go senza questo header,
riceve un errore simile a:

```text
400 Request is missing x-opencode-session and cannot be routed efficiently
```

Il proxy aggiunge l'header e mantiene un identificatore di sessione stabile.

## 2. Componenti

| Componente | Percorso / valore |
|---|---|
| Proxy Node | `C:\Users\genna\.local\bin\opendesign-go-proxy.mjs` |
| Controllo PowerShell | `C:\Users\genna\.local\bin\opendesign-go-proxy.ps1` |
| Endpoint locale | `http://127.0.0.1:8787/v1` |
| Health | `http://127.0.0.1:8787/health` |
| Log | `%LOCALAPPDATA%\OpenDesign-GoProxy\proxy.log` |
| File sessione | `%LOCALAPPDATA%\OpenDesign-GoProxy\session-id` |
| Upstream OpenAI | `https://opencode.ai/inference/go/openai/v1` |
| Upstream modelli | `https://opencode.ai/inference/go/v1/models` |

> Il proxy usa l'endpoint `/inference/go`. In altre note del repository può
> comparire `/zen/go/v1`: è un endpoint diverso/storico. Per questo setup fa
> fede il codice di `opendesign-go-proxy.mjs`.

## 3. Avvio e controllo del proxy

Il proxy **non viene avviato automaticamente**. Va avviato prima di usare il
provider API.

```powershell
$ctl = "$env:USERPROFILE\.local\bin\opendesign-go-proxy.ps1"

# stato
pwsh -NoProfile -ExecutionPolicy Bypass -File $ctl status

# avvio
pwsh -NoProfile -ExecutionPolicy Bypass -File $ctl start

# riavvio
pwsh -NoProfile -ExecutionPolicy Bypass -File $ctl restart

# arresto
pwsh -NoProfile -ExecutionPolicy Bypass -File $ctl stop
```

Health check:

```powershell
Invoke-RestMethod http://127.0.0.1:8787/health
```

Risposta attesa:

```json
{
  "ok": true,
  "upstream": "https://opencode.ai/inference/go",
  "sessionId": "...",
  "uptimeSeconds": 123
}
```

Lo script di controllo verifica che il processo sulla porta 8787 sia realmente
il proxy atteso prima di fermarlo. Se la porta è occupata da un altro processo,
non lo termina.

## 4. Endpoint supportati

Il proxy inoltra:

| Richiesta locale | Destinazione |
|---|---|
| `GET /v1/models` | `.../inference/go/v1/models` |
| `POST /v1/chat/completions` | `.../inference/go/openai/v1/chat/completions` |
| `POST /v1/responses` | `.../inference/go/openai/v1/responses` |
| altre `/v1/...` | `.../inference/go/openai/v1/...` |

`/health` è gestito localmente e non viene inoltrato.

## 5. Sessione e autenticazione

### Sessione

Il proxy cerca un identificatore di sessione nei seguenti header, in ordine:

1. `x-opencode-session`
2. `x-od-session-id`
3. `x-od-conversation-id`
4. `x-session-id`

Se non ne trova nessuno, usa l'ID stabile salvato in:

```text
%LOCALAPPDATA%\OpenDesign-GoProxy\session-id
```

L'ID può essere forzato con:

```powershell
$env:OD_GO_SESSION_ID = "sessione-personalizzata"
```

La porta può essere cambiata con:

```powershell
$env:OD_GO_PROXY_PORT = 8788
```

### Autenticazione

Il proxy **non contiene e non salva una API key**. Inoltra l'header
`Authorization` ricevuto dal client.

Quindi la API key OpenCode Go deve essere configurata nel client OpenDesign
(provider API), non nel proxy.

Non inserire la chiave in questo repository, nei log o in un file condiviso.

## 6. Configurazione in OpenDesign

Nella UI di OpenDesign, sezione dei provider/modelli:

1. Aggiungere un provider **OpenAI-compatible** (i nomi esatti possono variare
   con la versione dell'app).
2. Base URL:
   ```text
   http://127.0.0.1:8787/v1
   ```
3. API key: la chiave dell'account OpenCode Go.
4. Modello:
   ```text
   deepseek-v4.1-flash
   ```
5. Eseguire il test di connessione e il caricamento modelli.

I log del daemon devono mostrare richieste del tipo:

```text
[provider:models] openai 127.0.0.1 37 models
[test:provider] openai 127.0.0.1 model=deepseek-v4.1-flash ... 200
```

Se compare `401` o `Invalid credential`, la chiave usata da OpenDesign non è
valida o non è quella dell'account OpenCode Go.

## 7. Perché non chiamare direttamente OpenCode Go

OpenCode Go non è un semplice endpoint OpenAI-compatible senza stato: richiede
l'header di sessione per instradare le richieste. OpenDesign, come provider
OpenAI generico, non lo invia.

Il proxy risolve questo senza modificare OpenDesign:

- espone un endpoint OpenAI-compatible;
- aggiunge `x-opencode-session`;
- inoltra il corpo e gli header;
- restituisce la risposta streaming o JSON così com'è.

## 8. Verifica manuale

Con il proxy attivo:

```powershell
# health
Invoke-RestMethod http://127.0.0.1:8787/health

# elenco modelli (sostituire il placeholder con la propria chiave)
$key = "<OPENCODE_GO_KEY>"
Invoke-RestMethod `
  -Uri "http://127.0.0.1:8787/v1/models" `
  -Headers @{ Authorization = "Bearer $key" }
```

Per una prova chat completa si può usare `curl` o `Invoke-RestMethod` con
`/v1/chat/completions` e il modello `deepseek-v4.1-flash`.

## 9. Differenza tra provider API e agent CLI

| Aspetto | Agent CLI OpenCode | Provider API OpenCode Go |
|---|---|---|
| Esecuzione | processo `opencode run` locale | richiesta HTTP dal daemon OpenDesign |
| Modello | `opencode-go/deepseek-v4.1-flash` | `deepseek-v4.1-flash` |
| Autenticazione | account/CLI OpenCode | API key nel provider OpenDesign |
| Header sessione | gestito dalla CLI | aggiunto dal proxy |
| Tool e filesystem | gestiti dall'agente CLI | dipende dal provider e dal flusso OpenDesign |
| Shim v2 | necessario con OpenDesign 0.25.0 | non necessario |

Le due configurazioni possono coesistere, ma vanno tenute distinte: cambiare il
modello dell'agent CLI non cambia il provider API e viceversa.

## 10. API locale di OpenCode

OpenCode 2.x dispone anche di un server locale:

```powershell
opencode serve
opencode api --help
```

Quel server espone l'API v2 di OpenCode ed è pensato per il client OpenCode e
per integrazioni che parlano quel protocollo. **Non è** un endpoint
OpenAI-compatible e non va confuso con OpenCode Go: OpenDesign non può
puntarci direttamente come provider OpenAI.

In questo setup:

- l'**agent CLI** usa OpenCode tramite `opencode run` e lo shim v2;
- il **provider API** usa OpenCode Go tramite il proxy `/v1`;
- il server locale `opencode serve` non è usato da OpenDesign.

Se in futuro si vorrà usare il server locale, servirà un adattatore dedicato
(API v2 o ACP), non una semplice Base URL OpenAI.

## 11. Log e diagnostica

```powershell
Get-Content "$env:LOCALAPPDATA\OpenDesign-GoProxy\proxy.log" -Tail 50
```

Ogni riga riporta metodo, path locale, path upstream, status, durata e se
l'header `Authorization` era presente. Non viene registrata la chiave.

Se il proxy risponde `502`, l'upstream non è raggiungibile o ha chiuso la
connessione. Se risponde `401`, il problema è la chiave inoltrata. Se risponde
`404`, il path richiesto non è tra quelli supportati.
