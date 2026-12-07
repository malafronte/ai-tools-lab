# Cos'è un server MCP e come si configura (Claude Code + opencode)

> Questa introduzione copre Claude Code e opencode. Per la gestione in Codex e
> DeepSeek Harness, con i rispettivi meccanismi di attivazione/disattivazione,
> vedi il [`README.md`](README.md).

## 1. Il problema che risolve

Un agente AI (Claude Code, opencode, desktop app) sa fare bene una cosa: ragionare
e generare testo. Ma non sa **parlare con il resto del mondo**: cercare sul web,
leggere un database, controllare OBS, aprire un diagramma, interrogare una
knowledge base.

Il **Model Context Protocol (MCP)** è il ponte standardizzato tra l'agente e gli
strumenti esterni. Definisce:

- come l'agente **scopre** cosa sa fare un server (`tools/list`);
- come l'agente **chiama** uno strumento (`tools/call`);
- come il server **descrive** i propri strumenti (nome, descrizione, schema dei
  parametri) — ed è proprio questa descrizione che finisce nel contesto del
  modello e occupa token;
- come si scambiano **risorse** (file, documenti) e **prompt** riutilizzabili.

## 2. Anatomia di un server MCP

Un "server MCP" è un programma che parla il protocollo MCP. Ci sono due famiglie:

| Tipo | Come comunica | Esempi |
|---|---|---|
| **stdio (locale)** | Processo avviato dal client; parla su stdin/stdout | gbrain, drawio, excalimate, exa, context7, obs, wigolo |
| **http / streamable-http (remoto)** | Richieste HTTP verso un URL | fal-ai (`https://mcp.fal.ai/mcp`) |

### Configurazione minima

Un server stdio ha bisogno di: un **comando** (cosa eseguire), eventuali
**argomenti**, e variabili d'ambiente per credenziali/opzioni. Un server remoto ha
bisogno di: un **URL** e eventuali **header** (es. `Authorization`).

## 3. Configurazione in Claude Code

I server si registrano con la CLI ufficiale; lo **scope** decide dove vive la
configurazione:

- `user` → `~/.claude.json` (vale per tutti i progetti, livello utente);
- `project` → `.mcp.json` (committabile nel repo, condiviso col team);
- `local` → per il singolo progetto di questa macchina.

### Aggiungere un server stdio

```bash
claude mcp add-json -s user mio-server '{"type":"stdio","command":"npx","args":["-y","pkg-mio-server"],"env":{}}'
```

oppure, in formato interattivo:

```bash
claude mcp add mio-server -- npx -y pkg-mio-server
```

### Aggiungere un server http

```bash
claude mcp add-json -s user fal-ai '{"type":"http","url":"https://mcp.fal.ai/mcp","headers":{"Authorization":"Bearer CHIAVE"}}'
```

### Comandi utili

```bash
claude mcp list          # elenco e stato di salute
claude mcp get <nome>    # dettaglio di un server
claude mcp remove <nome> # rimozione
```

### Dove finisce la configurazione

`~/.claude.json` contiene la sezione `mcpServers` a livello utente:

```json
"mcpServers": {
  "mio-server": {
    "type": "stdio",
    "command": "npx",
    "args": ["-y", "pkg-mio-server"],
    "env": {}
  }
}
```

> ⚠️ `~/.claude.json` è un file di stato interno: contiene anche contatori,
> cronologia e credenziali. **Non committarlo** e fai un backup prima di editarlo
> a mano.

### Disabilitare senza rimuovere

Il toggle nativo del pannello `/mcp` scrive `disabledMcpServers`, ma:
- è **per-progetto** e **non ha effetto sui server a scope user** (issue GitHub
  #78314);
- i tool dei server "disabilitati" possono comunque essere caricati nel contesto
  (bug #11370).

Per un controllo affidabile e identico a opencode si usa il **gate wrapper**
(vedi `README.md` di questa cartella).

## 4. Configurazione in opencode

I server si dichiarano nel config `opencode.json` (progetto o globale
`~/.config/opencode/opencode.json`) sotto la chiave `mcp`.

### Server stdio (locale)

```json
{
  "mcp": {
    "mio-server": {
      "type": "local",
      "command": ["npx", "-y", "pkg-mio-server"],
      "environment": { "CHIAVE": "valore" }
    }
  }
}
```

### Server http (remoto)

```json
{
  "mcp": {
    "fal-ai": {
      "type": "remote",
      "url": "https://mcp.fal.ai/mcp",
      "headers": { "Authorization": "Bearer CHIAVE" }
    }
  }
}
```

### Disabilitare

opencode supporta `"enabled": false` per server (documentato e affidabile):
il server resta configurato ma non viene avviato → 0 tool, 0 token.

```json
"mio-server": { "type": "local", "command": ["npx", "-y", "pkg"], "enabled": false }
```

### Dove finisce la configurazione

`~/.config/opencode/opencode.json` → sezione `mcp`. Config valida = server
visibile. **Dopo ogni modifica va riavviato opencode** (la config si legge
all'avvio).

## 5. Confronto rapido

| Aspetto | Claude Code | opencode |
|---|---|---|
| Config utente | `~/.claude.json` (`mcpServers`) | `~/.config/opencode/opencode.json` (`mcp`) |
| Scope | `user` / `project` / `local` | progetto / globale |
| Forma stdio | `command` + `args` | `command` (array) |
| Forma http | `type: http` + `url` + `headers` | `type: remote` + `url` + `headers` |
| Disabilitare | ⚠️ nativo rotto per user-scope → gate | `enabled: false` (funziona) |
| Riavvio richiesto | nuove sessioni | riavvio di opencode |

## 6. Costo nel contesto

Ogni server attivo inietta nel prompt del modello la **definizione dei propri
tool** (nome + descrizione + schema JSON dei parametri) e, se presente, il blocco
`instructions`. Con più server si sommano: otto server qui misurati pesano
~55.900 token (≈28% di un contesto 200k). Misure aggiornate in
[`CONTEXT-TOKENS.md`](CONTEXT-TOKENS.md), strumento di misura: `mcp-tokens.ps1`.

## 7. Fonti

- Specifica MCP: <https://modelcontextprotocol.io>
- Documentazione Claude Code MCP: <https://code.claude.com/docs/en/mcp>
- Documentazione opencode MCP: <https://opencode.ai/docs/mcp-servers/>
