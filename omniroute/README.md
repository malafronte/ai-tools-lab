# OmniRoute — AI gateway gratuito: analisi, installazione e integrazione con OpenCode e Claude Code

## Cos'è OmniRoute

[OmniRoute](https://github.com/diegosouzapw/OmniRoute) è un **AI gateway open source (MIT)**:
un server locale che espone **un solo endpoint compatibile OpenAI** (`http://localhost:20128/v1`)
dietro cui si muovono **340 provider e oltre 1.200 modelli documentati** (90+ con tier gratuito,
56 gratuiti per sempre). Una fresh install espone subito il catalogo e le auto-combo, incluse
alcune opzioni senza credenziali. Questo non garantisce però che ogni sorgente gratuita sia
disponibile, ufficiale o appropriata per dati privati: provider, quote e policy vanno verificati
prima nei log e nella dashboard.

Il modello d'uso è identico per tutti i client: Claude Code, OpenCode, Codex, Cursor, Cline,
Copilot e qualsiasi strumento OpenAI-compatible puntano a `http://localhost:20128/v1` e
OmniRoute instrada ogni richiesta verso il provider più adatto, con **fallback automatico**
se una quota finisce o un provider fallisce.

## Perché interessa questo setup

| Esigenza | Cosa fa OmniRoute |
|---|---|
| Imparare senza credenziali | `auto/best-free` può usare candidati no-auth disponibili; prova solo con dati non sensibili |
| Ridurre le interruzioni | fallback configurabili fra candidati abilitati e 3 strati di resilienza |
| Risparmiare token | Compressione RTK + Caveman: 15–95% di token risparmiati (media ~89% su sessioni tool-heavy) |
| Un solo config per tutti i tool | Stesso endpoint per OpenCode, Claude Code, Codex, Cursor, Cline… |
| Routing per capacità | template `auto/...` e combo personali (`priority` o `weighted`) per coding, reasoning e fallback |
| Privacy | Local-first: chiavi cifrate AES-256-GCM, niente telemetria verso terzi |

## Documentazione in questa cartella

| Documento | Contenuto |
|---|---|
| [`ANALISI.md`](ANALISI.md) | Analisi dettagliata del progetto: architettura, funzionalità, punti di forza, limiti e rischi |
| [`GUIDA-INSTALLAZIONE.md`](GUIDA-INSTALLAZIONE.md) | Installazione su Windows (npm globale), avvio, verifica di funzionamento, aggiornamento e **spegnimento/riavvio del server** |
| [`AUTO-COMBO-E-ROUTING.md`](AUTO-COMBO-E-ROUTING.md) | Come funzionano `auto/...`, percorso senza subscription per chi inizia e combo personali con top tier/fallback |
| [`INTEGRAZIONE-OPENCODE.md`](INTEGRAZIONE-OPENCODE.md) | Collegare OpenCode a OmniRoute: workaround manuale sicuro per il generatore difettoso della v3.8.49, aggiornamento e modelli consigliati |
| [`INTEGRAZIONE-CLAUDE-CODE.md`](INTEGRAZIONE-CLAUDE-CODE.md) | Collegare Claude Code: `launch`, profili, variabili d'ambiente e configurazioni Z.AI/OmniRoute senza interferenze |
| [`INTEGRAZIONE-CODEX.md`](INTEGRAZIONE-CODEX.md) | Collegare Codex CLI: `config.toml`, profili, `launch-codex`, sessioni lunghe |
| [`INTEGRAZIONE-GITHUB-COPILOT.md`](INTEGRAZIONE-GITHUB-COPILOT.md) | Collegare la subscription GitHub Copilot con OAuth: verifica, quote, policy e limiti single-user |
| [`INTEGRAZIONE-ANTIGRAVITY.md`](INTEGRAZIONE-ANTIGRAVITY.md) | Antigravity IDE (AgentBridge MITM), Antigravity come provider OAuth, stato della CLI `agy` |
| [`RISCHI-TOS-PROVIDER.md`](RISCHI-TOS-PROVIDER.md) | Verifica dei limiti d'uso per subscription e API: separa OAuth locale personale (supporto da verificare) da cookie/sessione web (da evitare), con analisi di ChatGPT, GLM, Kimi e Copilot |
| [`CHECKLIST-TEST.md`](CHECKLIST-TEST.md) | Piano di test passo-passo per validare l'installazione e le integrazioni |

## Quick start (3 comandi)

```powershell
# 1. Installa il server (globale, come CLI cross-progetto)
npm install -g omniroute

# 2. Avvia il server
omniroute serve        # oppure: omniroute (con dashboard su http://localhost:20128)

# 3. Verifica del gateway e dei candidati attualmente disponibili
curl http://localhost:20128/v1/chat/completions `
  -H "Content-Type: application/json" `
  -d '{"model":"auto/best-free","messages":[{"role":"user","content":"Hello!"}]}'
```

Poi, per questo setup:

```powershell
# OpenCode con OmniRoute 3.8.49: aggiungi il provider manuale descritto in
# INTEGRAZIONE-OPENCODE.md, poi avvia una combo:
opencode -m omniroute/auto/coding

# Claude Code: avvia claude puntando a OmniRoute (iniezione env, nessun file scritto)
omniroute launch

# Codex CLI: avvia codex puntando a OmniRoute (iniezione env)
omniroute launch-codex

# Antigravity IDE: MITM via AgentBridge — scheda /dashboard/tools/agent-bridge
# (hosts + trust CA + mapping modelli; dettagli in INTEGRAZIONE-ANTIGRAVITY.md)
```

Quando hai finito:

```powershell
omniroute stop          # spegne il server (dettagli in GUIDA-INSTALLAZIONE.md §7)
```

## Verdetto onesto

**OmniRoute mantiene la promessa centrale: dà un gateway unico con routing e fallback
automatico. Le fonti gratuite possono essere un buon laboratorio, ma non sono una garanzia di
continuità né un sostituto automatico di un provider ufficiale.**
Le affermazioni di marketing (340 provider, ~1,51 miliardi di token gratuiti/mese) sono
aggregati del catalogo **documentato**, ricalcolati onestamente dal progetto e visibili in
dashboard (`/dashboard/free-tiers`): non sono garanzie, i provider possono togliere i tier
gratuiti in qualsiasi momento.

Le cautele da dichiarare:

- **Qualità variabile dei provider gratuiti** — la disponibilità e la latenza cambiano
  spesso; `auto` mitiga ma non elimina il problema.
- **Catalogo ≠ autorizzazione o disponibilità** — un ID visibile o una combo `auto/...`
  non attivano una subscription e non dimostrano che l'uso del percorso sia consentito;
  per la scelta pratica vedi [`AUTO-COMBO-E-ROUTING.md`](AUTO-COMBO-E-ROUTING.md) e per
  le subscription [`RISCHI-TOS-PROVIDER.md`](RISCHI-TOS-PROVIDER.md).
- **Telemetria del progetto** — il client OmniRoute non carica prompt né traffico (local-first),
  ma il catalogo "Radar" è un overlay opzionale a pagamento: va trattato come tale.
- **Documentazione vasta ma giovane** — il progetto rilascia molto spesso (v3.8.x); alcune
  guide di terzi risultano già obsolete (es. il doppio suffisso `/v1/v1` in config OpenCode
  vecchie). Nella dashboard della v3.8.49 alcuni link `docs/getting-started/...` restituiscono
  soltanto la shell della web app: i tre URL corretti sono riportati in
  [`GUIDA-INSTALLAZIONE.md`](GUIDA-INSTALLAZIONE.md#52-link-della-documentazione-integrata-url-validi).
- **Generatore OpenCode della v3.8.49** — `omniroute setup-opencode` può creare blocchi
  `limit` incompatibili con OpenCode 1.18.x. Finché la versione installata non è almeno
  3.8.50, usa il provider minimale senza `limit` in
  [`INTEGRAZIONE-OPENCODE.md`](INTEGRAZIONE-OPENCODE.md).
- **Dipendenze native su Windows** — `better-sqlite3`, `keytar`, `tls-client` richiedono
  `--include=optional` negli aggiornamenti (l'updater di OmniRoute lo applica da solo).

---
