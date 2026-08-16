# Integrazione con Antigravity (IDE) e Antigravity CLI (agy)

> Stato: Antigravity IDE integrato via **AgentBridge (MITM)** — è l'unico percorso
> supportato perché l'IDE **non accetta base URL custom** (`baseUrlSupport: none`,
> `configType: mitm` nella tabella CLI ufficiale v3.8.50). Antigravity è anche un
> **provider** collegabile a OmniRoute — ma con **rischio ToS reale** (flag `avoid`:
> il ToS di Google vieta l'accesso OAuth via proxy/terze parti, vedi §2). Per la CLI
> `agy` al momento **non esiste un'integrazione documentata** (vedi §3).

## 1. L'IDE Antigravity → OmniRoute (AgentBridge, MITM)

AgentBridge è il proxy MITM di OmniRoute: intercetta l'HTTPS dell'IDE a livello TLS
(senza toccare la config dell'IDE), riscrive la richiesta verso il router OmniRoute e
applica mapping dei modelli, combo, circuit breakers e telemetria.

```
Antigravity IDE ──HTTPS 443──▶ hosts: 127.0.0.1 daily-cloudcode-pa.googleapis.com
                                   │
                                   ▼
                    MITM server (porta 443) ──▶ OmniRoute router (20128) ──▶ provider
```

- **Host intercettati**: `daily-cloudcode-pa.googleapis.com`, `cloudcode-pa.googleapis.com`
- **Auth dell'IDE**: Firebase OAuth (i token di refresh vivono in locale; AgentBridge li
  vede nei Bearer ma li maschera nei log)
- **Dashboard**: `/dashboard/tools/agent-bridge` → scheda **Antigravity**

### Setup (wizard a 3 passi nella scheda Antigravity)

1. **Verifica prerequisiti** — server OmniRoute attivo, certificato generato, IDE rilevato
   (auto-detection su `~/.config/antigravity/`).
2. **Abilita DNS** — aggiunge le righe `127.0.0.1 <host>` al file hosts. Su Windows:
   - File hosts: `C:\Windows\System32\drivers\etc\hosts` (aprire come amministratore)
   - Svuotare la cache DNS: `ipconfig /flushdns`
   - **Riavviare l'IDE** perché la nuova risoluzione abbia effetto
3. **Mapping modelli** (opzionale ma consigliato) — tabella sorgente → target:

   | Sorgente (quello che manda l'IDE) | Target (modello OmniRoute) |
   |---|---|
   | `gemini-3.1-pro-low` | `auto` o un modello/combo a scelta |
   | `gemini-pro-agent` | `claude-sonnet-4-7` (esempio) |
   | `gemini-3.1-flash-lite` | `claude-haiku-4-7` (esempio) |
   | `*` (wildcard) | fallback per qualunque modello non riconosciuto |

   > **Antigravity 2 manda sul filo id tipo `gemini-3.1-pro-low`, `gemini-pro-agent`,
   > `gemini-3.1-flash-lite`** — non i nomi mostrati in UI. Trucco ufficiale: invia un
   > messaggio senza mapping, leggi nel Traffic Inspector l'id `model:` esatto che l'IDE
   > ha mandato, e mappa quel valore letterale.

### Trust del certificato su Windows

1. **Trust nel sistema** (o pulsante "Trust Cert" nella dashboard, che lancia il comando):

   ```powershell
   certutil -addstore -f Root $env:USERPROFILE\.omniroute\mitm\ca.crt
   ```

2. **`NODE_EXTRA_CA_CERTS` — passo obbligatorio per Antigravity.** Il frontend Electron
   dell'IDE usa un runtime Node **che ignora il trust store di sistema**: senza questo
   passo l'IDE appare "disconnesso" / mostra "connection error" anche se il backend
   autentica (log MITM con `200`). Servono **entrambe** le cose:

   ```powershell
   $env:NODE_EXTRA_CA_CERTS = "$env:USERPROFILE\.omniroute\mitm\ca.crt"
   antigravity     # avviare DA QUESTA shell, non dal menu Start!
   ```

   > Uscire completamente dall'IDE prima di riavviarlo (il singleton di Electron fa
   > sì che un secondo avvio si limiti a portare in primo piano il processo esistente,
   > ignorando il nuovo ambiente). Valido anche per eventuali install multiple
   > (system install vs "Full" install utente: processi indipendenti, ognuno va
   > rilanciato con la CA iniettata).

### Nota sull'identità del modello

Dopo il remap, l'IDE continua a rispondere "Sono alimentato da Gemini" — l'identità è
nel system prompt dell'IDE, non nel modello. Per verificare quale backend ha davvero
risposto, guardare `call_logs` / `proxy_logs` (provider, model, target_format), non
chiedere al modello chi è.

### Stop/cleanup

- Stop del server MITM: scheda AgentBridge → **Stop Server** (la CA resta installata
  di proposito per evitare ripetuti prompt admin; per rimuoverla: **Remove CA**).
- Stato orfano dopo un crash (spoof DNS, CA, proxy): **Repair** nella scheda
  Maintenance & Diagnostics.
- **Bypass list** predefinita (banche, `*.gov.*`, Okta/Auth0/Microsoft/Apple) e custom:
  il traffico in bypass passa come tunnel TCP trasparente, **mai decifrato**.

## 2. Antigravity come provider (usare la subscription attraverso OmniRoute)

> ⚠️ **Leggere prima — rischio ToS.** La ricerca per-provider di OmniRoute stesso
> (docs/reference/FREE_TIERS.md, ri-auditata ogni due settimane) segna `agy` con il flag
> **`avoid`**, il più severo del catalogo: *"Google Antigravity ToS explicitly prohibits
> using third-party software, tools, or services (including proxies) to access the
> service via OAuth"*. Collegare Antigravity come provider a OmniRoute è esattamente
> questo scenario (accesso OAuth + routing attraverso un gateway di terze parti): le
> possibili conseguenze includono **sospensione o revoca dell'accesso dell'account
> Google**. Il flag è advisory ("informational, not legal advice — you decide"): OmniRoute
> lo espone ma non blocca il routing. Uso personale single-user è meno esposto della
> rivendita/multi-tenant, ma la violazione dei termini c'è comunque, e l'enforcement di
> Google non è pubblico. Per i modelli Gemini senza questo rischio, il percorso pulito è
> il provider `gemini` (AI Studio, API key: flag `caution`) o `vertex` (Google Cloud):
> termini da sviluppatore, non OAuth consumer. Verifica comparata di tutti i provider
> (inclusi GLM Coding Plan, Kimi Coding Plan, ChatGPT Plus/Pro, OpenCode Go):
> [`RISCHI-TOS-PROVIDER.md`](RISCHI-TOS-PROVIDER.md). Questo documento non è consulenza legale.

Oltre a fare da backend all'IDE, OmniRoute può **usare la tua subscription Antigravity**
come provider: la colleghi una volta e poi i suoi modelli entrano nelle combo/`auto`
per OpenCode, Claude Code, Codex, ecc.

```text
Dashboard → Providers → Antigravity → Connect   (OAuth Firebase di Google)
```

**Su installazione remota (VPS):** il consenso Google usa un redirect loopback
(`http://127.0.0.1:<port>/callback`) che su un server remoto non è raggiungibile dal
tuo browser — il login si blocca. Rimedi ufficiali:

```powershell
# Opzione A — helper locale (consigliata): OAuth sulla TUA macchina, poi push
omniroute connect <host-remoto>            # contesto remoto (una volta)
npx omniroute login antigravity           # consenso Google in locale, credenziale inviata al remoto

# Senza accesso al VPS: stampa il blob da incollare nella dashboard remota
npx omniroute login antigravity --no-push
#   omniroute-cred-v1.eyJ2IjoxLCJ...
#   → Providers → Antigravity → Connect → Step 2: incollare il blob
```

```powershell
# Opzione B — tunnel SSH del portale
ssh -L 20128:127.0.0.1:20128 user@your-vps
# poi aprire http://localhost:20128 nel browser locale e collegare normalmente
```

> Il blob `omniroute-cred-v1.…` contiene un refresh token: trattarlo come una password.
> Sul percorso push il plaintext non viene mai stampato; in ogni caso viene salvato
> cifrato at-rest.

## 3. Antigravity CLI (`agy`) — stato onesto

`agy` è la TUI di Antigravity (stesso motore agentico del desktop, in terminale).

```powershell
# Installazione (Windows PowerShell)
irm https://antigravity.google/cli/install.ps1 | iex
agy --version          # es. 1.0.7
```

- **Login**: Google OAuth (browser + codice) o progetto Google Cloud — è un ecosistema
  **Google-first**; il modello di auth non prevede base URL custom.
- **Config**: `~/.gemini/antigravity-cli/settings.json` (tema, modello, workspace fidati).
- **Uso**: `agy` (interattivo), `agy -p "prompt"` (non interattivo), `agy models`
  (modelli disponibili), `agy --model "Gemini 3.5 Flash (High)"`, `/config` in TUI.

**Verità verificata nelle fonti ufficiali (v3.8.50 + codelab Google, agy 1.0.7):**
- La tabella CLI di OmniRoute **non elenca `agy`** e non esiste un comando
  `setup-*` per Antigravity CLI.
- La documentazione Google di `agy` **non documenta** endpoint custom / BYOK
  OpenAI-compatible (nessun equivalente di `ANTHROPIC_BASE_URL` o
  `OPENAI_BASE_URL` finora).

Quindi oggi, per questo setup:

| Percorso | Consigliato? | Note |
|---|---|---|
| Usare `agy` con il suo account Google | ✅ | Zero attrito; OmniRoute resta il gateway degli altri tool |
| Puntare `agy` a OmniRoute (`http://localhost:20128/v1`) | ⚠️ Non verificato | Richiederebbe che `agy` supporti provider custom: controllare `agy --help` e le release; se comparirà un flag BYOK, il config sarà identico a OpenCode (baseURL `/v1` + `sk_omniroute`) |
| IDE Antigravity → AgentBridge | ✅ (percorso ufficiale) | Vedi §1 |
| Subscription Antigravity come provider | ✅ (percorso ufficiale) | Vedi §2 |

## 4. Riepilogo per questo setup

| Cosa vuoi fare | Come | Rischio ToS |
|---|---|---|
| Usare i modelli di OmniRoute dentro l'IDE Antigravity | AgentBridge (§1): server MITM + hosts + CA (`certutil` + `NODE_EXTRA_CA_CERTS`) + mapping modelli | ⚠️ Medio — uso personale, ma resta un proxy verso Google (flag `avoid` per `agy` nel catalogo OmniRoute) |
| Usare la subscription Antigravity negli altri tool | Provider → Antigravity → Connect (§2) | ⚠️ Alto — vietato esplicitamente dal ToS di Antigravity (accesso OAuth via terze parti) |
| Usare `agy` da terminale | Installare e loggare con Google (§3); oggi **non** c'è un ponte documentato verso OmniRoute | ✅ Nessuno aggiuntivo |
| Usare Gemini senza rischi | Provider `gemini` (AI Studio) o `vertex` (Google Cloud) | ✅ Termini da sviluppatore (`caution`, non `avoid`) |

## 5. Troubleshooting

| Sintomo | Causa | Fix |
|---|---|---|
| IDE "logged out" / "connection error" con log MITM `200` | Frontend Electron ignora il trust store di sistema | `NODE_EXTRA_CA_CERTS` + riavvio dell'IDE **dalla shell**, non dal menu Start (uscita completa prima) |
| TLS error dopo il trust | Cert non installato o IDE non riavviato | `certutil -addstore -f Root …` e riavviare l'IDE |
| DNS non propagato | hosts non letto / cache | `ipconfig /flushdns`, verificare `C:\Windows\System32\drivers\etc\hosts` |
| Porta 443 occupata | Altro processo (server web, VPN) | Su Windows: chiudere il processo o configurare una porta diversa in AgentBridge |
| Le richieste falliscono tutte | Nessun provider collegato | `/dashboard/providers` → collega almeno un provider |
| Il modello risponde ma "dice" di essere Gemini | Identità dal system prompt dell'IDE | Verificare il backend reale in `call_logs` / `proxy_logs` |

## Riferimenti

- `docs/frameworks/AGENTBRIDGE.md` — MITM completo (setup, trust, mapping, sicurezza)
- `docs/security/MITM-TPROXY-DECRYPT.md` — modalità TPROXY Linux (solo per chi ne ha bisogno)
- `docs/guides/REMOTE-MODE.md` → "Connecting Antigravity on a remote install"
- `docs/reference/CLI-TOOLS.md` — tabella catalog (Antigravity: `baseUrlSupport: none`, `configType: mitm`)
- `docs/reference/FREE_TIERS.md` — ToS attention table: flag `avoid` per `agy` + metodologia dei flag (advisory, non un gate di routing)
- Codelab ufficiale: `codelabs.developers.google.com/antigravity-cli-hands-on` (installa e usa `agy`)
