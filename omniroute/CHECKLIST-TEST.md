# Checklist di test — OmniRoute su questo setup

Piano di verifica passo-passo per validare installazione, gateway e integrazioni
con OpenCode e Claude Code. Setup verificato: OmniRoute v3.8.49, Windows 11, Node 24;
la checklist indica quando una correzione richiede OmniRoute v3.8.50 o superiore.

## Fase 0 — Prerequisiti

- [ ] `node --version` ≥ 20 (qui: v24.16.0)
- [ ] `npm --version` (qui: 11.13.0)
- [ ] Server OmniRoute installato: `omniroute --version`
- [ ] Porta 20128 libera: `Test-NetConnection localhost -Port 20128` → `TcpTestSucceeded: False` (prima dell'avvio)

## Fase 1 — Installazione e zero-config

```powershell
npm install -g omniroute
omniroute serve
```

- [ ] Avvio pulito del server (nessun errore di dipendenze native, es. `better-sqlite3`)
- [ ] Dashboard raggiungibile: aprire `http://localhost:20128`
- [ ] **Test zero-config** (senza alcuna chiave configurata):

```powershell
curl http://localhost:20128/v1/chat/completions `
  -H "Content-Type: application/json" `
  -d '{"model":"auto","messages":[{"role":"user","content":"Rispondi in una riga: funziona?"}}'
```

- [ ] La risposta contiene `choices[0].message.content`
- [ ] L'header `X-OmniRoute-Decision` nomina strategia/provider/latenza usati
- [ ] `/v1/models` elenca i modelli: `curl http://localhost:20128/v1/models` (o dashboard)
- [ ] `/dashboard/free-tiers` carica il budget dei tier gratuiti

## Fase 2 — Integrazione OpenCode

### 2.1 Setup del provider

- [ ] Con OmniRoute **3.8.49**, non eseguire `omniroute setup-opencode`: per alcuni
      modelli genera `limit.context` senza il `limit.output` obbligatorio e OpenCode
      non parte.
- [ ] Aggiungere manualmente il blocco `provider.omniroute` con i soli modelli
      `auto/coding`, `auto/best-reasoning` e `auto/best-free`, senza blocchi `limit`,
      come da [`INTEGRAZIONE-OPENCODE.md`](INTEGRAZIONE-OPENCODE.md).
- [ ] Verificare `baseURL = http://localhost:20128/v1` (esattamente **un** `/v1`) e
      che gli altri provider rimangano intatti.
- [ ] Solo con OmniRoute **≥ 3.8.50**, dopo backup, `omniroute setup-opencode` è di nuovo
      utilizzabile: la correzione a monte è [PR #8869](https://github.com/diegosouzapw/OmniRoute/pull/8869).

### 2.2 Test con OpenCode

- [ ] `opencode -m omniroute/auto/coding "scrivimi una funzione fibonacci in python"` risponde
- [ ] La risposta arriva da un provider (verificabile via header/telemetria)
- [ ] Se configurati modelli specifici: `opencode -m omniroute/<modello> "..."` funziona
- [ ] Lista modelli visibile nel selettore di OpenCode (se usi `models: [...]` espliciti)

### 2.3 Contro-prova

- [ ] `opencode -m omniroute/auto/coding` con server **spento** → errore chiaro (connessione
      rifiutata), non un 404 confuso `/v1/v1/...` (distinguere config errata da server spento)

## Fase 3 — Integrazione Claude Code

### 3.1 Launch (zero config)

- [ ] `omniroute launch` apre una sessione `claude` collegata al gateway
- [ ] In sessione: una richiesta semplice ottiene risposta

### 3.2 Config persistente

- [ ] Blocco `env` in `~/.claude/settings.json`:
      `ANTHROPIC_BASE_URL=http://localhost:20128` (senza `/v1`),
      `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY=1`
- [ ] `claude` (lanciato direttamente) usa il gateway
- [ ] `/model` nel picker mostra i modelli del gateway (id `claude*`/`anthropic*`)

### 3.3 Modelli non-Claude

- [ ] `ANTHROPIC_MODEL=glm/glm-5.2 claude` (o equivalente) risponde (via env)
- [ ] Opzionale: Feature Flag `EXPOSE_CC_DISCOVERY_ALIASES` → il picker mostra
      alias `claude/…` per modelli non-Claude; selezionarne uno risponde
- [ ] Se il modello ha finestra ≠ 200K: `CLAUDE_CODE_AUTO_COMPACT_WINDOW` impostata sotto
      la finestra reale

### 3.4 Profili

- [ ] `omniroute setup-claude --dry-run` mostra i profili che verrebbe creato (senza scrivere)
- [ ] `omniroute setup-claude` crea `~/.claude/profiles/<nome>/settings.json`
- [ ] `omniroute launch --profile <nome>` usa quel modello
- [ ] `echo $env:CLAUDE_CONFIG_DIR` dentro la sessione punta a `~/.claude/profiles/<nome>`

## Fase 4 — Integrazione Codex CLI

### 4.1 Config base

- [ ] `~/.codex/config.toml` contiene `[model_providers.omniroute]` con
      `base_url = "http://localhost:20128/v1"` e `wire_api = "responses"` (mai `"chat"`)
- [ ] `OMNIROUTE_API_KEY` esiste come variabile d'ambiente (placeholder `local` ok per
      server locale senza auth): `echo $env:OMNIROUTE_API_KEY`

### 4.2 Test con Codex

- [ ] `codex "spiega in una riga cosa fa questo file"` risponde tramite il gateway
- [ ] `codex --profile <nome>` carica il profilo (se generato) — attenzione: il file
      deve esistere come `~/.codex/<nome>.config.toml`, senza prefisso `profile-`

### 4.3 Launcher e profili generati

- [ ] `omniroute setup-codex --dry-run` mostra i profili che verrebbe creato (senza scrivere)
- [ ] `omniroute setup-codex` crea `~/.codex/*.config.toml` dal catalogo live
- [ ] `omniroute launch-codex` esegue codex con l'health-check del server

## Fase 5 — Integrazione Antigravity (AgentBridge, opzionale ma utile)

> Prerequisito: IDE Antigravity installato e connesso con l'account Google.

- [ ] Dashboard → `/dashboard/tools/agent-bridge` → scheda Antigravity:
      server MITM avviato (`Start Server`) e certificato generato
- [ ] Wizard: DNS abilitato → le righe `127.0.0.1 daily-cloudcode-pa.googleapis.com`
      e `127.0.0.1 cloudcode-pa.googleapis.com` sono in
      `C:\Windows\System32\drivers\etc\hosts`
- [ ] `ipconfig /flushdns` eseguito
- [ ] Trust del certificato: `certutil -addstore -f Root $env:USERPROFILE\.omniroute\mitm\ca.crt`
- [ ] `NODE_EXTRA_CA_CERTS` impostata e **IDE riavviato da quella shell** (non dal
      menu Start), uscita completa prima
- [ ] Un messaggio inviato nell'IDE compare nel Traffic Inspector con `source` MITM
      e il mapping modelli lo instrada a un modello OmniRoute (verificare in
      `call_logs`: provider, model, target_format — **non** chiedere al modello chi è)
- [ ] Disattivazione: `Stop Server` ferma l'intercetto; verificare che l'IDE torni a
      parlare direttamente con Google senza errori

### Test aggiuntivo: Antigravity come provider

- [ ] `Dashboard → Providers → Antigravity → Connect` completa l'OAuth
      (loopback locale: ok su questa macchina)
- [ ] Il modello `antigravity/…` appare nel catalogo e risponde via
      `curl -d '{"model":"antigravity/<modello>",…}' http://localhost:20128/v1/chat/completions`
- [ ] (Solo se server remoto in futuro) `npx omniroute login antigravity` dal
      laptop, vedi INTEGRAZIONE-ANTIGRAVITY.md §2

### Nota su `agy`

- [ ] Verifica dello stato attuale: `agy --help` non mostra flag per base URL
      custom (a oggi non documentato); se un giorno apparisse, configurare
      `http://localhost:20128/v1` + `sk_omniroute` come per OpenCode.

## Fase 6 — Gestione del server: stop, riavvio, stato

- [ ] `omniroute status` mostra lo stato runtime (uptime, richieste, provider)
- [ ] `omniroute stop` spegne il server
- [ ] Dopo lo stop: `Test-NetConnection localhost -Port 20128` → `TcpTestSucceeded: False`
- [ ] `omniroute` (o `serve`) riavvia il server
- [ ] `omniroute restart` funziona a server acceso
- [ ] Alternativa in primo piano: `Ctrl+C` nella console del server spegne
- [ ] (Da verificare una sola volta) `omniroute autostart status`: se `enable`, decidere
      consapevolmente se tenere l'avvio automatico al login di Windows

## Fase 7 — Resilienza (solo se hai più provider collegati)

- [ ] Esaurisci/limita la quota di un provider: la combo passa al successivo senza errore
      visibile al client
- [ ] Header di decisione cambia provider dopo il fallback
- [ ] Dashboard mostra lo stato del circuito (se la UI lo espone)

## Fase 8 — Pulizia e manutenzione

- [ ] `omniroute update --check` → nessun aggiornamento o aggiornamento pianificato
- [ ] Se hai testato il Modo 2 di Claude Code: rimuovi il blocco `env` da
      `~/.claude/settings.json` (o lascialo: è la config che intendi tenere)
- [ ] Se il test ha scritto `opencode.json` sperimentale: ripristina il file originale
      (o tieni il provider `omniroute` se lo vuoi stabile)
- [ ] Verificare che `git status` nel repo non mostri modifiche inattese
      (le config testate stanno fuori dal repo)

## Registrazione dei risultati

Compilare una tabella di esito (es. in `omniroute/ESITO-TEST.md` se si vuole
documentare il test nel repo):

| Fase | Test | Esito (OK/FAIL/parziale) | Note |
|---|---|---|---|
| 1 | zero-config curl | | |
| 2 | opencode -m omniroute/auto/coding | | |
| 3 | omniroute launch | | |
| 4 | codex via gateway | | |
| 5 | AgentBridge Antigravity (MITM) | | |
| 6 | omniroute stop / restart | | |
| … | … | | |
