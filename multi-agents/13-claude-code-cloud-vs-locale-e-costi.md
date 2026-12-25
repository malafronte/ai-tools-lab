# 13 — Claude Code: Cloud (Web) vs Locale e costi

Quando si progetta un workflow con **Claude Code** — soprattutto se coinvolge subagenti, Git worktree o **Agent Teams** — è essenziale scegliere bene **dove gira la sessione** (**CLI/IDE locale** oppure **Web/Cloud**) e **come viene fatturata** (**abbonamento** oppure **API key pay-as-you-go**).

> **Avvertenza sui prezzi:** listini, limiti mobili, inclusioni dei piani e tariffe per token possono cambiare nel tempo. Verifica sempre i dettagli aggiornati sulle pagine ufficiali di Anthropic su [`claude.com/pricing`](https://claude.com/pricing) e nella documentazione di [`code.claude.com/docs`](https://code.claude.com/docs).

---

## 1. Esecuzione Locale (CLI / IDE) vs Cloud / Web (`claude.ai`) a confronto

La **CLI locale** è il runtime primario e più completo di Claude Code; le sessioni **Web / Cloud** sono utili per continuità e accesso da browser su repository remoti, ma hanno limiti netti rispetto alla tua postazione.

| Dimensione | Esecuzione **Locale** (CLI / IDE) | Sessioni **Web / Cloud** (`claude.ai`) |
| --- | --- | --- |
| **Dove gira l'ambiente** | Sulla tua macchina fisica (filesystem, SDK `.NET 11`, terminale e CPU/RAM locali) | In un ambiente cloud/browser gestito |
| **Continuità a PC spento/chiuso** | No: chiudendo il terminale o spegnendo il PC il processo locale si ferma | **Sì**: puoi lavorare e monitorare task dal browser senza dipendere dal runtime locale |
| **Modifiche non committate / DB locali / `.env`** | **Accesso diretto** a tutto il working tree, servizi su `localhost`, database e file `.env` locali | **Non visibili**: non può leggere lo stato locale non committato della tua macchina |
| **Server MCP `stdio` locali** | **Supportati** (avvio diretto di processi MCP locali sulla macchina) | **Non supportati**: funzionano solo integrazioni remote/approvate |
| **Git worktree paralleli (`--worktree`)** | **Pieno supporto nativo** su repository locali | Limitato al contesto cloud/remoto della sessione |
| **Script headless e CI/CD (`claude -p`)** | **Sì**, integrabile in Bash, PowerShell, GitHub Actions o runner aziendali | Non pensata per orchestrazione shell locale |
| **Hooks locali e toolchain** | **Pieno controllo** su toolchain locale (`dotnet test`, formatter, script personalizzati) | Dipendente dall'ambiente cloud disponibile |

---

## 2. Piani, quote e costi reali (Abbonamento vs API a consumo)

Un primo punto da chiarire subito è che **Claude Code non è incluso nel piano Free** di Claude. Per usarlo servono un **abbonamento a pagamento** (con pool condiviso rispetto a Claude web) oppure una **Anthropic API key** con fatturazione a consumo (*pay-as-you-go*).

### Panoramica dei piani (valori indicativi)

| Piano / Modalità | Fascia indicativa | Modello di quote / fatturazione | Note chiave |
| --- | --- | --- | --- |
| **Free** | `$0 / mese` | **Non incluso** | Claude Code non è utilizzabile sul piano gratuito |
| **Claude Pro** | `~$20 / mese` *(o `~$17 / mese` annuale)* | **Pool condiviso con Claude web**; finestre mobili di **5 ore** + tetti settimanali | Adatto a sessioni locali mirate, single-agent e piccoli dossier |
| **Claude Max** | `~$100 / mese` | Capacità **~5× rispetto a Pro** + crediti API piattaforma inclusi | Pensato per sviluppo quotidiano intenso e uso regolare di subagenti |
| **Claude Ultra** | `~$200 / mese` | Capacità **~10× rispetto a Pro**, senza limiti mobili a 5 ore per account verificati + crediti API piattaforma | Pensato per sessioni molto lunghe e **Agent Teams** paralleli |
| **Claude Team** | Standard `~$20–$25` · Premium `~$100–$125` per seat/mese | Licenza aziendale per team con gestione centralizzata | Permette governance e scelta differenziata tra sviluppatori occasionali e intensivi |
| **Claude Enterprise** | Seat base + consumo API | Fatturazione a consumo API + SSO, audit e controlli enterprise | Per organizzazioni che richiedono conformità e budgeting dedicato |
| **Pay-as-you-go (API key)** | **Puro consumo a token** | Tariffe per input, output e **prompt caching** (letture da cache a una frazione dell'input standard) | Massima flessibilità in CI/script `claude -p`; uso quotidiano intenso si attesta spesso intorno a **`~$13 / giorno attivo`** (~`$150–$250 / mese`), ma può salire molto con agenti paralleli non limitati |

### Perché Subagents vs Agent Teams e Prompt Caching cambiano drasticamente la spesa

La differenza tra un workflow sostenibile e un picco improvviso di costi dipende soprattutto da **tre fattori architetturali**:

1. **Subagents con riepilogo vs Agent Teams**:
   - I **Subagents** isolano i log di ricerca, build e test dentro una context window separata e riportano **solo un breve riepilogo** al parent. Il costo resta controllabile anche su più ticket.
   - Gli **Agent Teams** aprono sessioni parallele complete per ciascun teammate, con scambio diretto di messaggi *peer-to-peer*. A parità di durata, moltiplicano molto rapidamente il consumo di token e quote.
2. **Prompt Caching**:
   - Nelle esecuzioni API, Claude Code beneficia fortemente della cache del prefisso (`CLAUDE.md`, definizioni tool, cronologia stabile): le letture dalla cache costano molto meno rispetto all'input fresco. Al contrario, invalidare continuamente il contesto o lasciare crescere cronologie disordinate fa lievitare i costi.
3. **Monitoraggio continuo con `/cost`**:
   - Il comando **`/cost`** mostra token e costo stimato della sessione corrente: usarlo prima e dopo deleghe parallele evita sorprese sia su API key sia nel dimensionamento dell'abbonamento.

---

## 3. Quando conviene il Locale, quando il Cloud/Web e quando l'API a consumo

```mermaid
flowchart TD
    Q1{"Devi usare file non committati, DB locali, .env, dotnet SDK locale o MCP stdio?"}
    Q1 -->|"Sì"| Q2{"È lavoro interattivo quotidiano o scripting/CI controllato?"}
    Q1 -->|"No"| Q3{"Ti serve continuità da browser su repo remoto senza dipendere dal tuo PC?"}
    Q2 -->|"Interattivo quotidiano"| LOC["Locale CLI/IDE + Abbonamento (Pro / Max / Ultra)"]
    Q2 -->|"Scripting / CI (claude -p)"| API["Headless Locale/CI + API key (con budget cap)"]
    Q3 -->|"Sì"| WEB["Sessioni Web / Cloud (claude.ai)"]
    Q3 -->|"No"| LOC
```

### Conviene il **Locale (CLI / IDE) con abbonamento** quando:
- Lavori ogni giorno sul codice della tua macchina con **`.NET 11` SDK**, database locali, `localhost`, `.env` o modifiche non committate.
- Usi **server MCP `stdio` locali**, **Hooks** su toolchain locale o **`--worktree`** per parallelizzare più ticket.
- Vuoi un **costo mensile prevedibile** (Pro / Max / Ultra) invece di seguire ogni singolo token fatturato.

### Conviene il **Cloud / Web** quando:
- Il codice è già su un repository remoto riproducibile e non ti servono servizi o MCP `stdio` locali.
- Vuoi avviare o consultare sessioni dal browser senza mantenere attiva la tua postazione locale.

### Conviene l'**API key pay-as-you-go** quando:
- Devi automatizzare **`claude -p`** in pipeline CI/CD, script di audit o DAG deterministici esterni.
- Fai un uso saltuario molto basso oppure, al contrario, vuoi integrare Claude Code in contesti aziendali **Enterprise** con tracciamento per progetto e limiti di spesa rigorosi.

---

## 4. Checklist pratica in 5 punti per non bruciare quote o budget API

1. **Pulisci e compatta regolarmente il contesto**: usa **`/compact`** tra una macro-fase e l'altra (e **`/clear`** quando cambi task) per non ripagare ogni turno decine di migliaia di token ormai inutili.
2. **Controlla `/cost` prima e dopo ogni fase pesante**: misura sempre il delta prodotto da subagenti o sessioni parallele, soprattutto se lavori su chiave API.
3. **Preferisci Subagents con riepilogo agli Agent Teams**: attiva `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1` solo quando i worker devono davvero dialogare *peer-to-peer* su una feature complessa; in tutti gli altri casi i subagenti isolati offrono un rapporto qualità/costo nettamente migliore.
4. **Sposta i controlli ripetitivi negli Hooks**: fai eseguire `dotnet build`, `dotnet format` e `dotnet test` da **Hooks deterministici** anziché far rilanciare cicli manuali al modello.
5. **Allinea modalità di fatturazione e pattern d'uso**: usa un abbonamento (**Pro / Max / Ultra**) per lo sviluppo interattivo quotidiano e riserva l'**API key** ai workflow `claude -p` automatici con limiti di spesa e timeout chiari.
