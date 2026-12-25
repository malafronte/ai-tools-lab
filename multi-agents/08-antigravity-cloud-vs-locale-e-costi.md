# 08 — Google Antigravity (`agy`): Cloud (Remote Agents) vs Locale e costi

Quando si progetta un lavoro con Antigravity è fondamentale decidere **dove girano gli agenti**: in **locale** sulla propria macchina oppure nel **cloud** tramite **Remote Agents**. Questa guida mette a confronto i due modelli su architettura, limiti pratici, compatibilità con MCP, piani, quote e costi reali (basandosi sulla documentazione ufficiale `antigravity.google/docs`).

> **Avvertenza sui prezzi:** listini, quote e disponibilità dei piani possono cambiare nel tempo. Verifica sempre i dettagli aggiornati sulle pagine ufficiali [`plans.md`](https://antigravity.google/docs/plans.md), [`models.md`](https://antigravity.google/docs/models.md), [`workspace.md`](https://antigravity.google/docs/workspace.md) e [`pay-as-you-go.md`](https://antigravity.google/docs/pay-as-you-go.md).

---

## 1. Esecuzione Locale vs Remote Agents (Cloud) a confronto

| Dimensione | Esecuzione **Locale** (App / `agy` CLI / IDE) | **Remote Agents (Cloud)** |
| --- | --- | --- |
| **Dove gira l'ambiente** | Sulla tua macchina fisica (filesystem, CPU, RAM e terminale locali) | In un container cloud isolato gestito da Google |
| **Continuità a PC spento/chiuso** | No: se chiudi il portatile o spegni il PC, l'agente si ferma | **Sì**: continua in background anche se chiudi il browser o metti il PC in sospensione |
| **Modifiche non committate / DB / `.env` locali** | **Accesso diretto** a tutto il working tree locale e ai servizi su `localhost` | **Non visibili**: il container parte solo da ciò che è nel repository remoto collegato |
| **Server MCP `stdio` locali** *(es. `agy/plugins/codex-orchestrator` e `opencode-orchestrator`)* | **Supportati** (spawn locale del processo Python/CLI) | **Non supportati**: richiedono MCP remoti (`Streamable HTTP`) |
| **Sorgente del codice** | Qualsiasi cartella locale (anche senza remote Git) | Repository **GitHub** collegato o cartelle **Google Drive** |
| **Controllo cross-device** | Legato alla postazione attiva | Gestibile anche da web/mobile (`antigravity.google/remote`) con notifiche |
| **Requisiti di riproducibilità** | Minimi (sfrutta SDK, tool e credenziali già presenti sul PC) | **Alti**: il repo deve avere manifest e comandi di build/test riproducibili nel container |
| **Governance Google Workspace** | Controllabile dall'admin (modelli, permessi, policy) | **`Hosted Remote Agents` disattivato di default** (*fail-closed*): va abilitato esplicitamente dall'admin nella Gemini Admin Console |
| **Supporto BYOK (API key Gemini personale)** | **Sì**, solo su account Google personali per conversazioni locali | Non disponibile su account Workspace/Team/Enterprise |

---

## 2. Come funzionano costi, quote e AI Credits (Locale vs Cloud)

Punto fondamentale: per gli utenti individuali **non esiste una tariffa separata di "noleggio VM cloud"**. Sia gli agenti locali sia i Remote Agents attingono **allo stesso piano di quote / AI Credits** dell'account.

Tuttavia, **il consumo effettivo cambia moltissimo in base al pattern di lavoro**: workflow cloud lunghi, notturni, paralleli (`/swarm`, `/teamwork`, `/goal` continui) o con livelli di ragionamento elevati erodono la quota molto più velocemente di una sessione locale interattiva.

### Panoramica dei piani (distinzione netta Personali vs Workspace/Cloud)

| Tipo account / Piano | Fascia indicativa | Modello quote e crediti | Note chiave |
| --- | --- | --- | --- |
| **Personale · Free** | `$0 / mese` | Quota base settimanale | Modelli base (es. Gemini 4 Hydrogen); niente `/boost` né `/teamwork` |
| **Personale · Google AI Pro** | `~$19,99 / mese` | Reset mobile **5 ore + tetto settimanale**; opzione *AI Credit Overages* (`/credits`) | Sblocca modelli avanzati, `/boost`, `/teamwork` e accesso a modelli terze parti nei piani pagati |
| **Personale · Google AI Ultra** | `~$99,99` (5×) o `~$199,99 / mese` (20×) | Quote molto più ampie con reset 5 ore + settimanale | Pensato per workflow `/swarm` e agenti paralleli intensivi |
| **Workspace · Starter Quota** *(senza licenza)* | Incluso nel dominio (se non disabilitato) | Quota iniziale limitata | Nessun accesso ai crediti consumer Google One |
| **Workspace · Team Standard / Team Premium** *(Gemini for business)* | A seat (1–200 utenti, gestito in `admin.google.com`) | Quote Gemini **per utente** (Standard ≈ 1× Pro, Premium = 5× Standard; non in pool tra utenti) | Eventuali overage e modelli terze parti usano **solo crediti prepagati PAYG dell'organizzazione** gestiti dall'admin su `gemini.admin.google.com` |
| **Workspace PAYG** | `$0` costo seat, puro consumo | Nessuna quota base; fatturazione a token a prezzi API | Gestito in `gemini.admin.google.com` |
| **Google Cloud Project PAYG** (`aiplatform.googleapis.com`) e **Gemini Enterprise** | Consumo API o licenza enterprise | Termini di servizio Google Cloud, telemetria disattivata | In Gemini Enterprise le quote dei seat sono in pool |

> **Regola importante su Google Workspace**: per gli account Workspace/Team **non** si usano mai Google One, `one.google.com/ai/credits` né il comando CLI `/credits` (che riguarda solo account Google personali). Per monitorare le quote in `agy` CLI usa sempre **`/usage`**.

### Perché la scelta del modello incide tanto sul budget

- Le quote dei modelli Gemini principali operano su un **pool condiviso pesato rispetto ai rapporti di costo API**: un modello leggero/veloce (es. tier `flash` / *Hydrogen*) consente un volume molto più alto rispetto a un modello flagship sullo stesso budget.
- Nei workflow multi-turno (`run_workflow` e `/swarm`), **`cache_read_tokens`** pesa nel conteggio `total_tokens`: mantenere prompt brevi, usare `/compact` e instradare i compiti meccanici sui modelli leggeri protegge la quota sia in locale sia nel cloud.

---

## 3. Quando conviene il Locale e quando conviene il Cloud

```mermaid
flowchart TD
    Q1{"Ti servono MCP stdio locali (es. agy/plugins), DB locali, .env o file non committati?"}
    Q1 -->|"Sì"| LOC["Locale (App / agy CLI / IDE)"]
    Q1 -->|"No"| Q2{"Il progetto è su GitHub con build/test riproducibili e vuoi farlo girare a PC chiuso?"}
    Q2 -->|"Sì"| CLD["Cloud (Remote Agents)"]
    Q2 -->|"No"| Q3{"Stai lavorando dal vivo con modifiche rapide, lezioni o BYOK personale?"}
    Q3 -->|"Sì"| LOC
    Q3 -->|"No"| HYB["Ibrido: pianifica in locale (/plan), lancia task lunghi in cloud"]
```

### Conviene il **Locale** quando:
- Lavori con **ponti MCP `stdio` locali** (come `agy/plugins/codex-orchestrator` e `agy/plugins/opencode-orchestrator`).
- Hai modifiche non ancora pushate, database locali, server su `localhost` o file `.env` riservati.
- Fai **didattica interattiva** in classe o debug dal vivo con `/browser`.
- Vuoi usare **BYOK** (la tua Gemini API key personale) su account consumer.

### Conviene il **Cloud (Remote Agents)** quando:
- Il repository è su **GitHub**, è pulito e ha comandi di build/test riproducibili (es. `dotnet test`).
- Devi avviare un **task lungo asincrono** (refactoring, suite di test, documentazione) e chiudere il portatile o controllarlo da telefono.
- Vuoi isolare l'esecuzione dal tuo PC senza appesantire CPU/RAM locali.

---

## 4. Checklist pratica per non bruciare quote o crediti

1. **Pianifica prima di lanciare**: usa `/plan /grill-me` prima di un `/goal` o di uno `/swarm` per evitare di far rifare all'agente un'intera fase.
2. **Usa tier differenziati**: lascia i modelli leggeri (`flash_lite`, `flash`) a discovery, test runner e report meccanici; riserva i modelli di punta a pianificazione e review finale.
3. **Metti sempre un tetto ai workflow**: in `run_workflow` avvolgi il codice con `with_budget(..., max_tokens=..., max_agents=..., max_seconds=...)`.
4. **Controlla `/usage` regolarmente** e usa `/compact` tra una macro-fase e l'altra nelle sessioni lunghe.
5. **Tieni sotto controllo gli overage**: attiva *AI Credit Overages* (account personali) o i limiti di spesa prepagati (Workspace admin) **solo** se sai quanto può consumare un task autonomo lungo.
