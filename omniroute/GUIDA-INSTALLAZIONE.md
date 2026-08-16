# Guida all'installazione su Windows

Setup di riferimento: **Windows 11, Node v24.16.0, npm 11.13.0** (verificato il 16/08/2026).

## 1. Prerequisiti

- Node.js ≥ 18 (consigliato ≥ 20; testato con v24.16.0) con npm.
- Verifica con:

```powershell
node --version
npm --version
```

## 2. Installazione (npm globale)

```powershell
npm install -g omniroute
```

> Installazione globale deliberata: OmniRoute è un **server/CLI cross-progetto** (come
> `ruff` o `httpie`), non una libreria importata dal codice: la posizione in `node_modules`
> globali è corretta e non viola l'isolamento per-progetto.

Verifica:

```powershell
omniroute --version
```

## 3. Avvio del server

```powershell
omniroute serve
```

In alternativa, il comando senza sottocomando avvia la dashboard (`http://localhost:20128`).

Il server ascolta su `http://localhost:20128`:

| Superficie | URL | Per chi |
|---|---|---|
| OpenAI-compatible | `http://localhost:20128/v1` | OpenCode, Codex, Cursor, Cline, curl… |
| Anthropic | `http://localhost:20128` (root) | Claude Code (`ANTHROPIC_BASE_URL`) |
| Gemini | `http://localhost:20128/v1beta` | Client Gemini-native |
| Dashboard | `http://localhost:20128` (browser) | Config, provider, analytics, free tiers |

### Avvio in background su Windows

Per lasciare il server in esecuzione e riutilizzare subito la stessa finestra
PowerShell, avvialo esplicitamente come daemon:

```powershell
omniroute serve --daemon --no-open
```

`--daemon` stacca il processo dalla console; `--no-open` evita soltanto l'apertura
automatica del browser. Dopo il comando il prompt ritorna: non significa che il
server sia stato fermato. Verifica invece che sia in ascolto:

```powershell
omniroute status
Test-NetConnection localhost -Port 20128 | Select-Object TcpTestSucceeded
```

Il risultato di `TcpTestSucceeded` deve essere `True`. Per vedere le richieste e
gli errori senza fermare il daemon:

```powershell
omniroute logs --follow
```

`Ctrl+C` in questa seconda finestra interrompe **solo la visualizzazione dei
log**; il server daemon continua a funzionare. Per spegnerlo usa `omniroute stop`
(vedi §7).

## 4. Verifica di funzionamento e primi candidati no-auth

Il server e il catalogo sono disponibili subito; in alcune versioni sono presenti anche
candidati senza API key personale. Non interpretarlo però come garanzia che una sorgente
gratuita sia in quel momento disponibile, ufficiale o adatta a prompt privati. La pagina
**Providers** indica le fonti abilitate, mentre **Request Logs** mostra il provider scelto.

```powershell
curl http://localhost:20128/v1/chat/completions `
  -H "Content-Type: application/json" `
  -d '{"model":"auto/best-free","messages":[{"role":"user","content":"Ciao! Rispondi in una riga."}]}'
```

Se la risposta contiene un `choices[0].message.content`, gateway e almeno un candidato sono
funzionanti. Se non risponde, controlla prima **Dashboard → Providers**, **Free tiers** e
**Request Logs**: un catalogo visibile non rende un provider automaticamente idoneo. La guida
completa, inclusi limiti e uso in Claude Code/OpenCode, è
[AUTO-COMBO-E-ROUTING.md](AUTO-COMBO-E-ROUTING.md).

## 5. Configurazione iniziale (consigliata)

1. Apri la dashboard: `http://localhost:20128`.
2. **Provider** → collega i provider che vuoi usare; per iniziare puoi anche verificare le
   eventuali schede *Free/No API key*. Per i provider con API key, incollala lì — viene
   cifrata localmente AES-256-GCM.
3. **Combos** → prova un template `auto/...`, oppure crea una combo con provider espliciti e
   fallback controllati. Vedi [AUTO-COMBO-E-ROUTING.md](AUTO-COMBO-E-ROUTING.md).
4. **API Keys** (opzionale) → se imposti `REQUIRE_API_KEY=true` (per esporre il server a
   un VPS), crea una chiave per ogni client.

### 5.1 Scegliere il primo percorso di routing

| Se sei… | Imposta come `model` | Aspettativa corretta |
|---|---|---|
| Alle prime armi, senza abbonamenti né API key | `auto/best-free` | prova con candidati no-auth effettivamente disponibili; solo dati non sensibili |
| Utente con più provider già collegati | `auto/coding`, `auto/best-reasoning` o `auto/fast` | OmniRoute sceglie dinamicamente fra i candidati abilitati |
| Utente con priorità e fallback precisi | ID della tua combo personale | definisci un percorso top → fallback con `priority`, oppure pesi con `weighted` |
| Utente che deve fissare un modello | `<provider>/<modello>` | nessuna scelta dinamica: sai esattamente quale backend viene richiesto |

La guida [AUTO-COMBO-E-ROUTING.md](AUTO-COMBO-E-ROUTING.md) spiega tutti e tre i
percorsi, come escludere provider che non vuoi usare e come verificare il routing nei log.
Contiene inoltre esempi PowerShell completi per Claude Code, OpenCode e Codex: prova senza
subscription, auto-combo per coding/reasoning e una combo personale con fallback.

> **Claude Code standalone su Windows:** se `omniroute launch` risponde
> `'claude.cmd' is not recognized`, non reinstallare Claude Code. È il limite del
> launcher con l'installazione `claude.exe`; segui il workaround PowerShell
> copiabile in [INTEGRAZIONE-CLAUDE-CODE.md](INTEGRAZIONE-CLAUDE-CODE.md#limite-della-build-windows-con-claude-code-standalone-claudeexe).

### 5.2 Link della documentazione integrata: URL validi

Nella dashboard alcune versioni mostrano link con questi slug:
`/docs/getting-started/quick-start`, `/docs/getting-started/auto-combo-guide` e
`/docs/getting-started/providers-guide`. Nell'installazione locale verificata
(v3.8.49) **non corrispondono a pagine di documentazione distribuite**.

Il server può rispondere comunque con HTTP `200`: restituisce il contenitore della
web app delle docs, non la guida richiesta. Perciò una pagina vuota o senza il testo
atteso non indica un problema di provider, configurazione o avvio del gateway.

Usa questi percorsi, che sono quelli effettivamente presenti nel menu della
documentazione:

| Se cercavi | Apri questo URL |
|---|---|
| Quick start | [http://localhost:20128/docs/guides/SETUP_GUIDE](http://localhost:20128/docs/guides/SETUP_GUIDE) |
| Auto-combo e routing | [http://localhost:20128/docs/routing/AUTO-COMBO](http://localhost:20128/docs/routing/AUTO-COMBO) |
| Riferimento provider | [http://localhost:20128/docs/reference/PROVIDER_REFERENCE](http://localhost:20128/docs/reference/PROVIDER_REFERENCE) |

Questo è un difetto dei link/slug della UI di OmniRoute, non un errore del tuo setup.
Puoi controllare se un aggiornamento lo corregge con `omniroute update --check`, ma
non presumere che l'aggiornamento cambi quei collegamenti finché non lo verifichi.

## 6. Aggiornamento

```powershell
omniroute update            # chiede conferma; applica --include=optional
omniroute update --apply    # senza conferma
omniroute update --check    # esce con 1 se c'è una versione più recente
```

> `--include=optional` è applicato sempre dall'updater: garantisce che le dipendenze native
> (`better-sqlite3`, `keytar`, `tls-client`, stack SLM di LLMLingua) sopravvivano anche se
> il tuo `.npmrc` ha `omit=optional`.

## 7. Spegnere, riavviare e gestire il server

### Come si spegne

1. **Server in background (`--daemon`) — comando dedicato**:

   ```powershell
   omniroute stop
   ```

2. **Server in primo piano nella sua finestra terminale**: premi `Ctrl+C` nella
   finestra dove hai lanciato `omniroute` / `omniroute serve`. Se invece hai
   usato `--daemon`, non esiste più una console del server a cui inviare `Ctrl+C`:
   usa `omniroute stop` da qualunque PowerShell.

3. **Finestra dei log**: `Ctrl+C` dopo `omniroute logs --follow` chiude il comando
   dei log ma non spegne il server.

4. **Ultima spiaggia** (se non trovi il processo): termina il processo Node dalla sua
   finestra o via Task Manager (cerca il processo node/omniroute). Su Windows, se il
   processo si è staccato dalla console:

   ```powershell
   # elenca i processi node in ascolto sulla porta 20128
   Get-NetTCPConnection -LocalPort 20128 -State Listen | Select-Object -ExpandProperty OwningProcess
   # poi termina con il PID trovato
   Stop-Process -Id <PID> -Force
   ```

   Verifica che sia davvero spento:

   ```powershell
   Test-NetConnection localhost -Port 20128 | Select-Object TcpTestSucceeded   # deve essere False
   ```

> ⚠️ **Se hai attivato l'avvio automatico** (`omniroute autostart enable`), il server
> riparte al login di Windows: per spegnerlo definitivamente usa
> `omniroute autostart disable` prima di `omniroute stop`.

### Comandi di gestione del ciclo di vita

| Comando | Effetto |
|---|---|
| `omniroute` / `omniroute serve` | Avvia il server in primo piano (porta predefinita 20128; `Ctrl+C` lo interrompe) |
| `omniroute serve --daemon --no-open` | Avvia in background senza tenere occupata la console né aprire il browser |
| `omniroute stop` | Spegne il server in esecuzione |
| `omniroute restart` | Riavvio (utile dopo le modifiche alle variabili d'ambiente) |
| `omniroute status` | Stato runtime: uptime, richieste, provider |
| `omniroute dashboard` / `omniroute open` | Apre la dashboard nel browser |
| `omniroute logs --follow` | Log live delle richieste |
| `omniroute autostart enable/disable/status` | Gestisce l'avvio automatico al login di Windows |

> **Daemon ≠ autostart.** `--daemon` avvia OmniRoute in background solo adesso.
> `omniroute autostart enable` fa invece avviare OmniRoute automaticamente ai
> successivi login di Windows. Attivalo solo se vuoi che il gateway sia sempre
> disponibile; per disabilitarlo usa `omniroute autostart disable`.

### Riavvio dopo una modifica alle variabili d'ambiente

Le variabili d'ambiente di OmniRoute (es. `STREAM_IDLE_TIMEOUT_MS`, `REQUIRE_API_KEY`) si
leggono all'avvio: dopo averle modificate serve `omniroute restart` (o `stop` + avvio).

## 8. Verifica dello stato

```powershell
omniroute doctor            # diagnostica del server (se disponibile nella tua versione)
```

## 9. Altre modalità (riferimento rapido)

| Modalità | Comando |
|---|---|
| Docker | `docker run -p 20128:20128 diegosouzapw/omniroute` |
| Da sorgente | `git clone https://github.com/diegosouzapw/OmniRoute && npm install && npm run dev` |
| Desktop (Electron) | `npm run electron:build` (da sorgente) |

> **Consiglio per questo setup:** per ora usare la modalità npm globale con server locale:
> è la più semplice, la più aggiornata e non richiede Docker. La modalità remote
> (VPS/Tailnet) è documentata in `docs/guides/REMOTE-MODE.md` del repo OmniRoute.

## 10. Note di sicurezza

- Server locale: non esporlo su rete pubblica senza `REQUIRE_API_KEY=true` e token scoped.
- Le chiavi dei provider vivono cifrate nel tuo profilo: non copiare `~/.omniroute/` in
  backup non cifrati.
- Su reti condivise considera l'opzione MITM trasparente (TPROXY) solo se i tuoi CLI
  ignorano le variabili proxy: è un'opzione avanzata, leggere
  `docs/security/MITM-TPROXY-DECRYPT.md` prima di usarla.
