# Command Code — coding agent con taste-1: panoramica, piani, installazione e uso da terminale

> Verificato il **18 agosto 2026** su Windows 11 con piano **GOAT** attivo. Modelli,
> prezzi e quote cambiano spesso: le pagine ufficiali citate in fondo sono la fonte
> aggiornata.

## Cos'è Command Code

[Command Code](https://commandcode.ai/) è un **coding agent da terminale** (con
un'app Desktop in preview) che costruisce progetti full-stack, implementa funzionalità,
corregge bug, scrive test e refattorizza. Il tratto distintivo è **taste-1**, un modello
neuro-simbolico che apprende continuamente le preferenze di codifica — ogni accettazione,
rifiuto e modifica diventa un segnale — e le riapplica nelle sessioni successive. Il
profilo appreso («taste») è **locale alla macchina**, portabile tra progetti e
condivisibile con il team (`npx taste push/pull`).

Il catalogo dichiara 55+ modelli tra frontier e open-weight: Claude, GPT-5.6, Gemini,
Kimi, DeepSeek, GLM, Qwen, MiniMax, Grok, MiMo, Nemotron e altri. L'infrastruttura
dichiara cache hit ~98% e i piani lavorano a **crediti mensili** con moltiplicatori
(claim del venditore: le cifre «10× faster / 2× review / 5× fewer bugs» sono marketing,
non misure indipendenti).

Oltre alla CLI esistono:

- **Desktop App** (preview): chat project-aware, attività tool dal vivo, Changes,
  terminale nativo, anteprime browser, Git — installer dai GitHub Release ufficiali;
- **Studio** (web): billing, usage per-request, API key, gestione team;
- **Provider API**: endpoint compatibili OpenAI e Anthropic per usare i crediti del
  piano da qualsiasi client (vedi [INTEGRAZIONE-OPENCODE.md](INTEGRAZIONE-OPENCODE.md)).

## I piani

| Piano | Prezzo | Crediti inclusi | Note |
|---|---|---|---|
| **Go** | $1/mese (+ fee) | $10 | solo modelli open; **nessun accesso API** |
| **GOAT** | $10/mese (+ fee) | $70 | il piano di questa guida: 37 modelli, finestre $14/5h · $35/7g · $70/mese |
| **Pro** | $20/mese (+ fee) | $80 | aggiunge i modelli premium (Claude, GPT, Gemini) |
| **Max 10× / 20×** | $100 / $200 | $150 / $300 | rate limit più alti, tutti i modelli |
| **Provider** | $15/mese (+ fee) | $15 + pay-as-you-go | pensato per uso API puro, senza markup |
| **Teams** | $40/mese | pool condiviso | un secchio di crediti per tutto il team |

Dettaglio modelli per piano, deal attivi e calcolatore d'uso nella
[pagina pricing](https://commandcode.ai/pricing) e in
[Pricing & Limits](https://commandcode.ai/docs/resources/pricing-limits). I top-up
extra costano il prezzo API del modello, non scadono mai e si accumulano.

## Installazione

### Nota di verifica (importante)

Sulla macchina di questo laboratorio `cmdc` risulta installato **via npm** (shim in
`fnm_multishells`), e **winget non pubblica alcun pacchetto Command Code**: verificato
il 18 agosto 2026 con `winget search commandcode`, `winget search "command code"` e
`winget list` — nessun riscontro. Il canale ufficiale documentato è npm; se in futuro
entra in winget, aggiornare questa sezione. Ci si può confondere perché la guida
all'installazione di Command Code per Windows consiglia **WezTerm** come terminale
(`winget install wez.wezterm`, [wezterm.org/install/windows](https://wezterm.org/install/windows.html)):
WezTerm è il terminale raccomandato, non il canale d'installazione dell'agente.

### CLI (canale ufficiale)

```powershell
npm i -g command-code

# Su Windows il comando è cmdc: "cmd" è già la shell di Windows.
cmdc --version
cmdc update          # aggiornamento
```

Verifica dell'installazione locale:

```powershell
(Get-Command cmdc).Source    # deve puntare alla bin npm (es. fnm/nvm/nodejs)
cmdc status                 # stato autenticazione
```

### Desktop App

Installer firmati (macOS notarizzato; Windows preview, l'exe può non essere firmato)
**solo** dalla pagina [GitHub Releases ufficiale](https://commandcode.ai/docs/desktop).
L'app include il runtime dell'agente: la CLI non è richiesta.

## Quickstart

```powershell
# 1. Login (browser) e scelta del piano
cmdc login

# 2. Prima sessione nella cartella del progetto
cd C:\percorso\progetto
cmdc
```

All'avvio la CLI chiede di fidarsi del progetto (o si usa `cmdc --trust`), propone
l'onboarding del taste e apre la sessione interattiva. Comandi essenziali:

| Comando | A che serve |
|---|---|
| `/model` | scelta/switch modello (anche mid-session) |
| `cmdc --list-models` | catalogo live con ID copiabili |
| `/taste` | pannello impostazioni taste (progetto / utente) |
| `cmdc -c` | continua la sessione più recente della cartella |
| `cmdc -r` | riprendi una sessione dalla cronologia |
| `cmdc -n "nome"` | sessione con nome |
| `cmdc -w spike` | sessione in git worktree isolato |
| `cmdc --plan` | avvio in plan mode (indaga senza modifiche) |
| `cmdc -p "query"` | headless: una risposta su stdout ed esce |
| `cmdc -p "…" -m zai-org/GLM-5.2` | headless su un modello specifico |
| `cmdc --effort high` | livello di reasoning per la sessione |

Avvertenze oneste:

- **`--yolo` disattiva tutti i permessi**: comodo in CI su repo sacrificabili,
  pericoloso altrove. Il default chiede approvazione: tenerlo finché non c'è confidenza.
- **`--max-turns`** limita i giri agentici (default 100): utile in headless per
  contenere i crediti.

Estensioni (cenni): **skills** riutilizzabili (`cmdc skills add <repo-github>`),
**server MCP** (`cmdc mcp`), **mods** (`cmdc mods`), **slash command** custom in
`.commandcode/commands/`.

## Dove vive la configurazione

| Percorso | Contenuto | Conv. git |
|---|---|---|
| `~/.commandcode/` | `auth.json` (chiave), `config.json`, taste globali | — |
| `<progetto>/.commandcode/settings.json` | impostazioni condivise del progetto | committare |
| `<progetto>/.commandcode/settings.local.json` | override personali (es. `tasteLearning: false`) | **ignorare** |
| `<progetto>/.commandcode/taste/` | pacchetti taste appresi del progetto | condivisibili |

Il taste si attiva/disattiva con `npx taste enable|disable` (scope progetto o `--user`);
il learning è **on by default** e i dati restano sulla macchina locale secondo la
[privacy policy](https://commandcode.ai/privacy).

## Privacy

Nessun addestramento sui dati utente dichiarato; zero-data-retention verso gli upstream
dove disponibile. La CLI supporta `CMD_ZDR=1` per forzare instradamento solo ZDR (le
richieste senza upstream ZDR falliscono, anziché degradare). Per l'API esiste l'header
equivalente `x-cmd-zdr: 1`.

## Documentazione in questa cartella

| Documento | Contenuto |
|---|---|
| [`INTEGRAZIONE-OPENCODE.md`](INTEGRAZIONE-OPENCODE.md) | Caso specifico: usare i modelli del piano GOAT dentro OpenCode tramite il Provider API (config `opencode.json`, tabella dei 37 modelli con ID e limiti, troubleshooting) |

## Verdetto onesto

**Il modo principale di usare Command Code è la loro CLI** (`cmdc` su Windows): è lì che
taste-1, l'harness (Read tool, tool call repair, cache ~98%) e i crediti rendono di più —
lo dichiara anche la loro documentazione. L'integrazione con OpenCode esiste perché chi
vive già in OpenCode apprezza avere i modelli GOAT a fianco degli altri provider: è un
caso d'uso di comodità, non il percorso main-stream (dettagli nella guida dedicata).

Riserve da dichiarare:

- **Prodotto giovane e velocissimo**: catalogo, prezzi e flag cambiano di frequente;
  ogni affermazione va ricontrollata sulle pagine ufficiali.
- **Piano Go senza API**: l'accesso API parte da GOAT in su.
- **Le metriche «10×/2×/5×» sono claim del venditore**, non benchmark indipendenti.

## Riferimenti

1. Command Code, [Docs — indice](https://commandcode.ai/docs) — panoramica, Desktop App, modelli.
2. Command Code, [Quickstart](https://commandcode.ai/docs/quickstart).
3. Command Code, [CLI Reference](https://commandcode.ai/docs/reference/cli) — flag, sottocomandi, `/taste`, alias `cmdc` su Windows.
4. Command Code, [Taste](https://commandcode.ai/docs/taste) — come impara, impostazioni, condivisione.
5. Command Code, [Pricing](https://commandcode.ai/pricing) e [GOAT Plan](https://commandcode.ai/docs/plans/goat).
6. Command Code, [Provider API](https://commandcode.ai/docs/provider) e [Privacy](https://commandcode.ai/privacy).
