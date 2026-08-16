# Integrazione con Claude Code

Claude Code parla il protocollo **Anthropic Messages API** e si collega a un gateway
solo via **variabili d'ambiente** (non ha un flag `--base-url`). OmniRoute espone la
superficie Anthropic alla **root** (`http://localhost:20128`, senza `/v1`).

## Variabili d'ambiente

| Variabile | Scopo |
|---|---|
| `ANTHROPIC_BASE_URL` | Root del gateway. **Mai** con suffisso `/v1` (Claude Code aggiunge `/v1/messages`) |
| `ANTHROPIC_AUTH_TOKEN` | Inviato come `Authorization: Bearer …` — usare il token/chiave di OmniRoute |
| `ANTHROPIC_API_KEY` | Alternativa, inviata come `x-api-key` (se presenti entrambe, vince `ANTHROPIC_AUTH_TOKEN`) |
| `ANTHROPIC_MODEL` | Forza un modello specifico (sovrascrive il default del picker `/model`) |
| `CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY` | `1` → il picker `/model` elenca i modelli `claude*`/`anthropic*` da `/v1/models` |
| `CLAUDE_CODE_MAX_OUTPUT_TOKENS` | Cap token di output per risposta (es. `65536`) |
| `CLAUDE_CODE_AUTO_COMPACT_WINDOW` | Soglia di token per l'auto-compattazione |

> Le variabili vengono lette **una volta all'avvio**: riavviare Claude Code dopo ogni modifica.

## Evitare interferenze tra Z.AI diretto e OmniRoute

Claude Code usa le stesse variabili `ANTHROPIC_*` sia per collegarsi direttamente
a Z.AI sia per raggiungere OmniRoute. Per questo i due percorsi non vanno messi
insieme nel medesimo `settings.json`: per una sessione deve esistere **un solo
backend**.

| Variabili | Z.AI diretto | OmniRoute |
|---|---|---|
| `ANTHROPIC_BASE_URL` | Endpoint Anthropic-compatibile di Z.AI | `http://localhost:20128`, iniettato da `omniroute launch` |
| `ANTHROPIC_AUTH_TOKEN` | Chiave Z.AI | Token/chiave di OmniRoute, iniettato da `omniroute launch` |
| `ANTHROPIC_API_KEY` | Eventuale alternativa alla chiave Z.AI | Eventuale alternativa al token di OmniRoute; non impostarla insieme al token salvo necessità |
| `ANTHROPIC_DEFAULT_OPUS_MODEL`, `...SONNET...`, `...HAIKU...`, `ANTHROPIC_MODEL` | ID modello validi per Z.AI | ID del catalogo OmniRoute, ad esempio `glm/glm-5.2` |
| `API_TIMEOUT_MS`, `CLAUDE_CODE_AUTO_COMPACT_WINDOW`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` | Possono rimanere | Possono rimanere, purché la finestra di contesto sia appropriata al modello scelto |

Se nello stesso file restano endpoint o token Z.AI mentre si lancia
`omniroute launch`, Claude Code può continuare a chiamare Z.AI direttamente
oppure ricevere token e ID modello non coerenti con il backend. Il risultato può
sembrare un problema di OmniRoute, ma è una configurazione sovrapposta.

**Non basta sovrascriverle nella PowerShell.** Claude Code applica le voci
`env` di `settings.json` al proprio avvio e, se la stessa variabile esiste anche
nella shell, prevale il valore del file. Perciò una `ANTHROPIC_BASE_URL` Z.AI
ancora attiva nel file annulla il base URL di OmniRoute impostato per la sessione.
È il comportamento documentato ufficialmente da Claude Code:
[Environment variables — Precedence](https://code.claude.com/docs/en/env-vars).

### Configurazione semplice: OmniRoute come backend predefinito

È la scelta consigliata se per il momento vuoi usare sempre OmniRoute da Claude
Code:

1. Conserva la configurazione diretta Z.AI in un file di archivio, ad esempio
   `~/.claude/settings.json.zai.json`. Claude Code legge solo il file chiamato
   esattamente `settings.json`.
2. Nel `~/.claude/settings.json` attivo **rimuovi** (non lasciare vuote) queste
   chiavi se contengono i valori diretti Z.AI:
   `ANTHROPIC_BASE_URL`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_API_KEY`,
   `ANTHROPIC_MODEL`, `ANTHROPIC_DEFAULT_OPUS_MODEL`,
   `ANTHROPIC_DEFAULT_SONNET_MODEL` e `ANTHROPIC_DEFAULT_HAIKU_MODEL`.
3. Lascia pure le variabili non di trasporto, ad esempio timeout,
   auto-compattazione e disabilitazione del traffico non essenziale.
4. Collega/configura il provider GLM nella dashboard OmniRoute, poi avvia ogni
   nuova sessione con:

   ```powershell
   omniroute launch
   ```

`launch` fa l'health-check e fornisce a Claude Code il base URL e il token del
gateway per quella sessione. Non avviare semplicemente `claude` se il file attivo
non contiene la configurazione OmniRoute.

Esempio di `env` neutro, adatto al gateway (i valori sono solo indicativi):

```jsonc
{
  "env": {
    "API_TIMEOUT_MS": "600000",
    "CLAUDE_CODE_AUTO_COMPACT_WINDOW": "190000",
    "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1"
  }
}
```

In pratica puoi **conservare** nel file attivo `API_TIMEOUT_MS`,
`CLAUDE_CODE_AUTO_COMPACT_WINDOW`,
`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` e altre opzioni che non identificano
un provider. Devi invece rimuovere dal file attivo, spostandole nel backup
`settings.json.zai.json`, le variabili che scelgono endpoint, credenziali o
modello diretto: `ANTHROPIC_BASE_URL`, `ANTHROPIC_AUTH_TOKEN`,
`ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` e tutti gli
`ANTHROPIC_DEFAULT_*_MODEL` configurati per Z.AI.

### Alternare Z.AI diretto e OmniRoute senza modifiche manuali

Se in futuro vorrai conservare entrambi i percorsi, usa profili separati invece
di cambiare le stesse variabili globali. Ci sono due concetti distinti:

- `--only glm` è un **filtro del provider**: dice a `setup-claude` di creare
  profili solo per i modelli offerti dal provider GLM.
- `--profile <nome>` seleziona un **profilo di un modello specifico**. Non esiste
  necessariamente un profilo chiamato `glm`: GLM è un provider con più modelli.
  Il nome effettivo è generato dal catalogo disponibile nella tua installazione.

In forma compatta, la sequenza è:

```text
--only glm  →  tutti i modelli del provider GLM  →  un profilo per modello  →  --profile <uno-di-quei-profili>
```

Prima visualizza i profili che verrebbero creati, senza scrivere file:

```powershell
# Mostra i nomi reali dei profili GLM che il catalogo locale genererebbe
omniroute setup-claude --only glm --dry-run
```

Se nell'output compare, per esempio, un profilo `glm52` per un modello GLM 5.2,
crealo e avvialo così:

```powershell
# Crea i profili dei modelli GLM. Il token non viene scritto nei profili.
omniroute setup-claude --only glm

# Seleziona il nome mostrato dal dry-run; "glm52" è solo un esempio.
omniroute launch --profile glm52
```

Non copiare alla lettera `glm52` se il tuo `--dry-run` mostra un nome diverso.
Dopo la creazione puoi anche vedere i nomi effettivi delle cartelle:

```powershell
Get-ChildItem "$env:USERPROFILE\.claude\profiles" -Directory |
  Select-Object -ExpandProperty Name
```

Per un modello diverso si ripete soltanto l'ultimo comando con il suo nome:

```powershell
# Esempio: usa il profilo chiamato <altro-profilo> nella tua installazione
omniroute launch --profile <altro-profilo>
```

Mantieni la configurazione Z.AI diretta nel suo profilo/configurazione separata e
avvia `claude` normalmente solo in quel contesto. Non usare `omniroute launch`
per la sessione Z.AI diretta. I profili OmniRoute usano un `CLAUDE_CONFIG_DIR`
separato, così impostazioni, credenziali, cache e cronologia non si mescolano.

> Il passaggio di GLM Coding Plan attraverso OmniRoute è una scelta tecnica
> separata dalla sua autorizzazione contrattuale: per il quadro aggiornato vedi
> [RISCHI-TOS-PROVIDER.md](RISCHI-TOS-PROVIDER.md#zai--glm-coding-plan).

## Modo 1 — `omniroute launch` (zero file, consigliato per iniziare)

```powershell
# Server locale: inietta base URL + token, health-check, poi esegue `claude`
omniroute launch

# Profilo specifico: sostituisci <nome-generato> con un nome mostrato dal dry-run
omniroute launch --profile <nome-generato>
```

Non scrive alcun file di config: inietta solo le env. È la via più pulita per testare.

### Limite della build Windows con Claude Code standalone (`claude.exe`)

Nella build verificata di OmniRoute, `launch` su Windows esegue il wrapper npm
`claude.cmd`. Se Claude Code è stato installato con l'installer standalone e
PowerShell trova invece, per esempio, `C:\Users\<utente>\.local\bin\claude.exe`,
`omniroute launch` termina con:

```text
'claude.cmd' is not recognized as an internal or external command
```

Non è un errore di base URL né di token: è un'incompatibilità del launcher con
quella forma di installazione. Inoltre `launch` pulisce le variabili ereditate
`ANTHROPIC_*`, quindi una `ANTHROPIC_MODEL` impostata **prima** del comando non
può selezionare un'auto-combo.

Fino a un aggiornamento di OmniRoute che gestisca anche `claude.exe`, avvia
Claude Code direttamente nella stessa PowerShell con l'ambiente del gateway.
Prima, però, il `settings.json` **attivo** deve essere neutro: cancellare le
variabili dalla sola shell non prevale sui valori del file. Questi comandi non
modificano `settings.json` né le variabili permanenti di Windows:

#### Workaround PowerShell — procedura completa

1. Avvia OmniRoute in un'altra PowerShell (`omniroute serve --daemon --no-open`)
   e verifica `omniroute status`.
2. Nella PowerShell da cui vuoi aprire Claude Code, esegui il blocco seguente.
   L'ultima riga apre Claude Code attraverso OmniRoute.

```powershell
# Pulisce solo la sessione PowerShell corrente da eventuali impostazioni dirette.
Get-ChildItem Env: | Where-Object Name -like 'ANTHROPIC_*' |
  ForEach-Object { Remove-Item -LiteralPath "Env:$($_.Name)" }

# Gateway locale senza REQUIRE_API_KEY=true.
$env:ANTHROPIC_BASE_URL = "http://localhost:20128"
$env:ANTHROPIC_AUTH_TOKEN = "omniroute-no-auth"
$env:CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY = "1"
$env:CLAUDE_CODE_AUTO_COMPACT_WINDOW = "190000"

# Scegli l'ID OmniRoute per questa sola sessione.
$env:ANTHROPIC_MODEL = "auto/best-free"

# PowerShell risolve correttamente claude.exe nel PATH.
claude
```

Se hai attivato `REQUIRE_API_KEY=true`, sostituisci `omniroute-no-auth` con una
vera chiave OmniRoute. Per una combo o un modello diverso cambia soltanto la
riga `ANTHROPIC_MODEL` prima di avviare `claude`, per esempio:

```powershell
$env:ANTHROPIC_MODEL = "auto/coding"          # coding
$env:ANTHROPIC_MODEL = "auto/best-reasoning"  # reasoning
$env:ANTHROPIC_MODEL = "coding-top"           # tua combo personale
claude
```

3. In un'altra PowerShell osserva `omniroute logs --follow` oppure apri
   Dashboard → **Request Logs**: controlla il provider effettivamente scelto.
4. Alla chiusura di Claude Code, se vuoi riportare la shell allo stato neutro,
   elimina tutte le variabili del gateway solo da quella shell:

```powershell
Get-ChildItem Env: | Where-Object Name -like 'ANTHROPIC_*' |
  ForEach-Object { Remove-Item -LiteralPath "Env:$($_.Name)" }
```

Chiudere la finestra PowerShell ha lo stesso effetto. Il workaround non cambia
il file `settings.json`, non reinstalla Claude Code e non richiede di creare un
wrapper `claude.cmd` artificiale.

## Modo 2 — Config manuale in `settings.json`

Questa è un'alternativa persistente a `omniroute launch`: fa usare OmniRoute a
ogni avvio normale di `claude`. Non mescolare in questo stesso file endpoint,
token o default model Z.AI diretti. Aggiungere al tuo `~/.claude/settings.json`
(o `settings.json` del progetto):

```jsonc
{
  "env": {
    "ANTHROPIC_BASE_URL": "http://localhost:20128",
    "ANTHROPIC_AUTH_TOKEN": "<chiave OmniRoute o sk_omniroute>",
    "CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY": "1"
  }
}
```

Poi lanciare `claude` normalmente. Per scegliere il modello, in sessione: `/model`
(mostra i modelli `claude*`/`anthropic*` del gateway) oppure via env:
`ANTHROPIC_MODEL=glm/glm-5.2`.

Lo stesso campo accetta un ID virtuale di OmniRoute. Per esempio, per una prova
didattica senza subscription nella sola PowerShell corrente:

```powershell
# Presuppone che BASE_URL e AUTH_TOKEN del gateway siano già impostati come nel
# riquadro “Limite della build Windows con Claude Code standalone”.
$env:ANTHROPIC_MODEL = "auto/best-free"
claude
```

`auto/best-free` non è un modello gratuito garantito: risolve i candidati free
realmente disponibili e può fallire se non ne esiste uno idoneo. Usalo solo con
dati non sensibili. Per `auto/coding`, combo personali `priority`/`weighted` e
fallback controllati vedi [AUTO-COMBO-E-ROUTING.md](AUTO-COMBO-E-ROUTING.md).

### Scoperta modelli non-Claude (alias `claude/…`)

Il discovery di Claude Code filtra per prefisso `claude`/`anthropic`: un `glm/…` o
`kimi/…` non apparirà mai nel picker. OmniRoute può **rispecchiare** ogni modello (e combo)
sotto id `claude/…` (es. `claude/kimi/kimi-k2.6`), che il picker accetta; al momento del
routing il prefisso viene rimosso. È **spento di default**: attivarlo da
Dashboard → Settings → Feature Flags → `EXPOSE_CC_DISCOVERY_ALIASES` (o per provider/modello
singoli dai toggle dedicati).

> ⚠️ **Window mismatch**: Claude Code assume 200K di contesto per ogni id che non riconosce.
> Per modelli con finestra diversa (es. Kimi K2 a 256K), impostare
> `CLAUDE_CODE_AUTO_COMPACT_WINDOW` sotto la finestra reale, altrimenti
> l'auto-compattazione scatta nel punto sbagliato.

### Tier dei modelli (facoltativo)

```powershell
$env:ANTHROPIC_DEFAULT_OPUS_MODEL   = "glm/glm-5.2"
$env:ANTHROPIC_DEFAULT_SONNET_MODEL = "kmc/kimi-k2.6"
$env:ANTHROPIC_DEFAULT_HAIKU_MODEL  = "glm/glm-4.7-flash"
```

Senza queste, un singolo `ANTHROPIC_MODEL` vale per tutto.

## Modo 3 — Profili per modello (`omniroute setup-claude`)

Genera un profilo per ogni modello del catalogo live, in
`~/.claude/profiles/<nome>/settings.json` (meccanismo idiomatico di Claude Code:
`CLAUDE_CONFIG_DIR` separato per profilo, con credenziali/storia/cache indipendenti).

```powershell
omniroute setup-claude                 # profili da catalogo locale
omniroute setup-claude --only glm,kimi # solo alcuni provider
omniroute setup-claude --dry-run       # anteprima senza scrivere
omniroute launch --profile <nome-generato> # usa un profilo (inietta il token)
```

`--only` accetta uno o più **provider** separati da virgola; non indica il nome
da usare in `--profile`. Per evitare di indovinare il nome di un profilo, esegui
prima `omniroute setup-claude --only <provider> --dry-run` e poi passa a
`launch --profile` uno dei nomi mostrati. I nomi possono cambiare con il
catalogo e con la versione di OmniRoute. Per usare i profili, quindi, il
comando completo richiede sempre i due passaggi: prima la generazione con
`setup-claude`, poi la selezione con `launch --profile`.

Esempio di profilo generato:

```jsonc
// Esempio: ~/.claude/profiles/<nome-generato>/settings.json
{
  "$schema": "https://json.schemastore.org/claude-code-settings.json",
  "model": "glm/glm-5.2",
  "effortLevel": "xhigh",
  "env": {
    "ANTHROPIC_BASE_URL": "http://localhost:20128",
    "ANTHROPIC_MODEL": "glm/glm-5.2",
    "CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY": "1",
    "CLAUDE_CODE_AUTO_COMPACT_WINDOW": "190000"
  }
}
```

> **Il token non viene mai scritto nel profilo.** Si inietta con
> `omniroute launch --profile <nome>` oppure esportando `ANTHROPIC_AUTH_TOKEN` e
> lanciando `claude` con `CLAUDE_CONFIG_DIR=~/.claude/profiles/<nome>`.

## Riepilogo per questo setup

| Azione | Comando |
|---|---|
| Prova immediata | `omniroute launch` se esiste `claude.cmd`; con Claude standalone `.exe`, usare l'ambiente temporaneo del Modo 1 e poi `claude` |
| Config persistente | blocco `env` in `~/.claude/settings.json` (Modo 2) |
| Più modelli con profili separati | `omniroute setup-claude` + `omniroute launch --profile <nome>` |
| Scoperta modelli non-Claude nel picker | Feature Flag `EXPOSE_CC_DISCOVERY_ALIASES` |

## Troubleshooting

| Sintomo | Causa | Fix |
|---|---|---|
| Claude Code ignora il gateway | `ANTHROPIC_BASE_URL` con `/v1` | Togliere il suffisso e riavviare (`omniroute launch` lo fa da solo) |
| Picker `/model` vuoto | Discovery non attivo o versione vecchia | Richiede Claude Code v2.1.219+ e `CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY=1`; per id non-`claude*` usare `ANTHROPIC_MODEL` |
| `400 Ambiguous model 'claude-…'` | Id senza prefisso che matcha sia il provider Claude Code (`cc/…`) sia Claude (`claude/…`) | Fissare `ANTHROPIC_MODEL=cc/…` con prefisso, o attivare *Prefer Claude Code for unprefixed Claude models* (default off) |
| Errori di autenticazione | Il profilo non contiene token | `omniroute launch --profile` o `export ANTHROPIC_AUTH_TOKEN` |
| `'claude.cmd' is not recognized` | Claude standalone installato come `claude.exe`, ma `launch` cerca il wrapper npm `.cmd` | Usare l'ambiente temporaneo del Modo 1 e avviare `claude` direttamente; non serve reinstallare Claude Code |
| Profili non isolati | `CLAUDE_CONFIG_DIR` errato | Verificare `echo $env:CLAUDE_CONFIG_DIR` dentro la sessione |

## Riferimenti

- Guida ufficiale: `docs/guides/CLAUDE-CODE-CONFIGURATION.md` del repo OmniRoute
- Tabella comandi: `docs/guides/CLI-INTEGRATIONS.md` (comandi `setup-claude`, `launch`)
- Remote mode: `docs/guides/REMOTE-MODE.md` (`omniroute connect <host>` per VPS/Tailnet)
