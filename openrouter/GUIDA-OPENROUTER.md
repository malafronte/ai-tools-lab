# Guida completa: OpenRouter con Claude Code, OpenCode e Codex

> **Ambiente:** Windows 11 e PowerShell 7.
> **Verificata:** 16 agosto 2026 sulle guide ufficiali di OpenRouter.

OpenRouter è un gateway cloud: una API key può collegare un coding agent a molti
modelli e provider.

~~~text
Claude Code / OpenCode / Codex  ──API──>  OpenRouter  ──>  modello/provider
~~~

Questa è una configurazione **diretta**. Non richiede OmniRoute, un proxy
locale, né il server su localhost:20128. Se si usa invece OmniRoute, seguire la
sua guida e non sovrapporre endpoint e credenziali in modo involontario.

## Indice

1. [Prima di iniziare](#prima-di-iniziare)
2. [Modelli gratuiti](#modelli-gratuiti)
3. [Claude Code](#claude-code)
4. [OpenCode](#opencode)
5. [Codex CLI](#codex-cli)
6. [Passare da OpenRouter a OmniRoute o ad altri provider](#passare-da-openrouter-a-omniroute-o-ad-altri-provider)
7. [Verifica e troubleshooting](#verifica-e-troubleshooting)
8. [Sicurezza, privacy e limiti](#sicurezza-privacy-e-limiti)

## Prima di iniziare

### Crea una API key

Apri [OpenRouter API Keys](https://openrouter.ai/settings/keys), crea una chiave
e copiala una sola volta. Anche i modelli gratuiti richiedono una API key: la
gratuità riguarda l'inferenza, non l'autenticazione.

Non incollare mai la chiave reale in file del repository, screenshot o chat. Se
la chiave è esposta, revocala e creane una nuova.

### Modello fissato o router dinamico?

| Scelta | Esempio | Comportamento | Uso consigliato |
| --- | --- | --- | --- |
| Modello free fissato | **nvidia/nemotron-3-ultra-550b-a55b:free** | Richiede sempre lo stesso modello/tier, finché disponibile | Coding agent e test ripetibili |
| Free Models Router | **openrouter/free** | Filtra i modelli free compatibili e ne seleziona uno casualmente | Demo, apprendimento, prompt brevi |

Il router gratuito può filtrare per tool calling, immagini e output strutturato,
ma non permette di scegliere il modello effettivo. Se il risultato deve essere
ripetibile, fissare un ID con suffisso **:free**.

### Trova un modello compatibile

Nel [catalogo OpenRouter](https://openrouter.ai/models) filtra i modelli
gratuiti e verifica, per ogni ID, almeno tool calling, context window e
disponibilità. Esempi da ricontrollare prima dell'uso:

~~~text
nvidia/nemotron-3-ultra-550b-a55b:free
nvidia/nemotron-3-super-120b-a12b:free
meta-llama/llama-3.3-70b-instruct:free
~~~

L'elenco non è permanente: modelli gratuiti, provider e limiti possono cambiare
o essere momentaneamente saturi.

## Modelli gratuiti

### Cosa si può fare senza una sottoscrizione

Con un account OpenRouter e una API key, Claude Code, OpenCode e Codex possono
usare un modello free senza una sottoscrizione del relativo fornitore. È un
ottimo modo per imparare a usare un agente, esplorare una codebase, fare
esercizi o piccoli prototipi.

Non equivale però a una sottoscrizione premium:

- rate limit e disponibilità dei modelli free sono bassi e variabili;
- la latenza può aumentare nelle ore di punta;
- **openrouter/free** può usare modelli diversi tra una richiesta e l'altra;
- un modello non Anthropic può non supportare ogni funzione specifica di
  Claude Code;
- non è una base affidabile per dati riservati o produzione senza fallback.

### Percorso consigliato per chi inizia

1. Scegli un ID **:free** che nella pagina del modello dichiari il tool calling.
2. Configuralo in **un solo** client, preferibilmente OpenCode.
3. Esegui task brevi e controlla modello, token ed errori nella pagina
   [Activity](https://openrouter.ai/activity).
4. Solo dopo prova **openrouter/free** per vedere il comportamento dinamico.

Questo separa i problemi di autenticazione da quelli di modello e routing.

### Router dinamico openrouter/free

Il valore da inviare è esattamente:

~~~text
openrouter/free
~~~

OpenRouter analizza le capacità richieste, filtra i modelli free disponibili e
ne sceglie uno casualmente. La risposta e la pagina Activity mostrano poi quale
modello è stato realmente usato. È gratuito, ma il fornitore segnala rate limit,
disponibilità variabile, latenza più alta e assenza di controllo sul modello.

Per questo:

- in **Claude Code**, limitarlo a sessioni brevi;
- in **OpenCode**, selezionarlo dal model picker se compare;
- in **Codex**, usarlo direttamente come valore di **model**;
- per attività ricorrenti, preferire sempre un modello **:free** fissato.

### Context window: limite effettivo, non teorico

Il massimo architetturale pubblicizzato per un modello non coincide sempre con
la context window resa disponibile dal provider free in quel momento. In Claude
Code usare questa relazione:

~~~text
CLAUDE_CODE_MAX_CONTEXT_TOKENS <= context window effettiva del modello/provider
CLAUDE_CODE_AUTO_COMPACT_WINDOW < CLAUDE_CODE_MAX_CONTEXT_TOKENS
~~~

Per esempio, **soltanto se** la pagina del modello/provider riporta circa 262k
token effettivi, una configurazione prudente è:

~~~json
"CLAUDE_CODE_MAX_CONTEXT_TOKENS": "262144",
"CLAUDE_CODE_AUTO_COMPACT_WINDOW": "200000"
~~~

Non riusare questi valori con **openrouter/free**: il modello può cambiare. Per
sessioni lunghe, fissare un modello e verificare la sua capacità attuale.

## Claude Code

### Integrazione diretta

Claude Code usa l'interfaccia Anthropic-compatibile di OpenRouter, senza proxy
locale. OpenRouter specifica che la massima compatibilità è garantita con il
provider Anthropic di prima parte; un modello di un altro provider resta utile
per esperimenti, ma alcune funzioni proprie di Claude Code possono comportarsi
diversamente.

L'endpoint corretto per Claude Code è:

~~~text
https://openrouter.ai/api
~~~

Non aggiungere **/v1** a **ANTHROPIC_BASE_URL**. La chiave deve essere in
**ANTHROPIC_AUTH_TOKEN**; **ANTHROPIC_API_KEY** deve essere esplicitamente vuota
per evitare che Claude Code tenti una credenziale Anthropic diretta.

### Configurazione globale

Apri **C:\Users\<utente>\.claude\settings.json**. Conserva impostazioni già
presenti, come **permissions**, plugin e **statusLine**; unisci invece i
seguenti campi al tuo oggetto **env** esistente. Non creare un secondo oggetto
**env**.

~~~jsonc
{
  "env": {
    "ANTHROPIC_BASE_URL": "https://openrouter.ai/api",
    "ANTHROPIC_AUTH_TOKEN": "sk-or-v1-INSERISCI-LA-TUA-CHIAVE",
    "ANTHROPIC_API_KEY": "",
    "CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY": "1",

    "ANTHROPIC_DEFAULT_FABLE_MODEL": "nvidia/nemotron-3-ultra-550b-a55b:free",
    "ANTHROPIC_DEFAULT_OPUS_MODEL": "nvidia/nemotron-3-ultra-550b-a55b:free",
    "ANTHROPIC_DEFAULT_SONNET_MODEL": "nvidia/nemotron-3-ultra-550b-a55b:free",
    "ANTHROPIC_DEFAULT_HAIKU_MODEL": "nvidia/nemotron-3-super-120b-a12b:free",
    "CLAUDE_CODE_SUBAGENT_MODEL": "nvidia/nemotron-3-super-120b-a12b:free",

    "CLAUDE_CODE_MAX_CONTEXT_TOKENS": "262144",
    "CLAUDE_CODE_AUTO_COMPACT_WINDOW": "200000"
  },
  "model": "nvidia/nemotron-3-ultra-550b-a55b:free"
}
~~~

L'esempio presuppone che l'effettivo provider free offra almeno 262.144 token.
Controllalo prima nella pagina del modello: se il catalogo indica meno, riduci
questi valori o rimuovi **CLAUDE_CODE_MAX_CONTEXT_TOKENS**.

Le variabili **FABLE**, **OPUS**, **SONNET**, **HAIKU** e **SUBAGENT**
rappresentano classi di task di Claude Code. Nell'esempio il modello più capace
gestisce i task principali e quello più leggero i task rapidi/subagent. Per un
setup più semplice, si può impostare lo stesso ID in tutte e cinque.

### Configurazione per un solo progetto

Per non modificare tutti i progetti, crea
**<progetto>\.claude\settings.local.json** e inserisci le stesse variabili nel
suo oggetto **env**. Il file deve restare fuori da Git: contiene una credenziale
personale.

Un comune file **.env** del progetto non è letto automaticamente
dall'installazione nativa di Claude Code, quindi non basta per attivare
OpenRouter.

### Avvio e verifica

1. Chiudi tutte le sessioni di Claude Code e riaprile dopo aver salvato il file.
2. Se esisteva un vecchio login OAuth Anthropic e compaiono conflitti, esegui
   **/logout** una volta nella TUI, poi chiudi e riapri **claude**.
3. Esegui **/status**: deve mostrare **Auth token: ANTHROPIC_AUTH_TOKEN** e
   **Anthropic base URL: https://openrouter.ai/api**.
4. Esegui **/model** per controllare i modelli disponibili e manda un prompt
   minimo.
5. Controlla la pagina Activity di OpenRouter.

Per testare **openrouter/free**, sostituisci tutti gli ID modello dell'esempio
con quel valore; non mantenere però una context window dimensionata per un altro
modello.

## OpenCode

### Metodo raccomandato: /connect

OpenCode integra OpenRouter come provider nativo. Questo metodo non impone di
salvare la chiave nel file di configurazione.

~~~powershell
Set-Location C:\percorso\del\progetto
opencode
~~~

Poi, nella TUI:

~~~text
/connect
~~~

1. Cerca e scegli **OpenRouter**.
2. Scegli l'autenticazione tramite API key e incolla la chiave.
3. Esegui **/models**.
4. Seleziona inizialmente un modello **:free** fissato.

Le credenziali create con **/connect** sono condivise dalla TUI e dall'app
desktop. Se dopo la connessione i modelli non compaiono, chiudi completamente
OpenCode e riaprilo: il catalogo viene caricato all'avvio.

### Modello predefinito in opencode.json

Il file può essere globale in
**C:\Users\<utente>\.config\opencode\opencode.json** oppure locale nella root
del progetto. Aggiungi i campi al JSON esistente: non incollare un secondo file
completo sotto al primo.

~~~jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "provider": {
    "openrouter": {
      "models": {
        "nvidia/nemotron-3-ultra-550b-a55b:free": {},
        "nvidia/nemotron-3-super-120b-a12b:free": {}
      }
    }
  },
  "model": "openrouter/nvidia/nemotron-3-ultra-550b-a55b:free"
}
~~~

Nella sezione **models** si usa lo slug OpenRouter esatto. Nel valore superiore
**model**, OpenCode compone **provider_id/model_id**; per questo compare il
prefisso aggiuntivo **openrouter/**.

Per scegliere il modello solo per un avvio:

~~~powershell
opencode --model "openrouter/nvidia/nemotron-3-ultra-550b-a55b:free"
~~~

### openrouter/free in OpenCode

Apri **/models** e cerca **Free Models Router** o **openrouter/free**. Se
appare, sceglilo nel picker: OpenCode compone automaticamente il suo ID interno.

Per una configurazione persistente, verifica prima nel picker o nella
documentazione della versione installata la forma dell'ID composto: i modelli
provider hanno forma **provider_id/model_id**, mentre il router contiene già
**openrouter** nel proprio slug. Questa verifica evita di salvare alla cieca un
ID ambiguo come **openrouter/openrouter/free**. Per il lavoro ordinario, un ID
**:free** fissato rimane la scelta più prevedibile.

## Codex CLI

### 1. Salva la chiave come variabile utente Windows

In PowerShell sostituisci il segnaposto, quindi chiudi e riapri il terminale o
riavvia Codex. **setx** non aggiorna la sessione già aperta.

~~~powershell
setx OPENROUTER_API_KEY "sk-or-v1-INSERISCI-LA-TUA-CHIAVE"
~~~

La chiave viene salvata nel profilo Windows dell'utente; non copiarla in file
versionati.

### 2. Configura C:\Users\<utente>\.codex\config.toml

Aggiungi il provider una sola volta. Sostituisci il modello con un ID effettivo
del catalogo OpenRouter.

~~~toml
model_provider = "openrouter"
model = "nvidia/nemotron-3-ultra-550b-a55b:free"

[model_providers.openrouter]
name = "openrouter"
base_url = "https://openrouter.ai/api/v1"

[model_providers.openrouter.auth]
command = "powershell"
args = ["-NoProfile", "-Command", "Write-Output $env:OPENROUTER_API_KEY"]
~~~

Su Windows **powershell** è intenzionale. Il blocco **auth** a comando è
preferibile a **env_key = OPENROUTER_API_KEY**: quest'ultimo può autenticare,
ma non far scaricare a Codex il catalogo OpenRouter, con warning di metadata
sconosciuti per i modelli non OpenAI.

**model_reasoning_effort** è una preferenza pensata per i modelli Codex; non
aggiungerla soltanto perché si usa Codex, poiché un modello terzo può ignorarla
o interpretarla diversamente.

### 3. Avvia e prova

~~~powershell
Set-Location C:\percorso\del\progetto
codex
~~~

Se il modello non esiste o non è accessibile, copia lo slug esatto dalla pagina
OpenRouter e controlla che il tier **:free** sia ancora presente.

### Router gratuito dinamico in Codex

In Codex non c'è un prefisso aggiuntivo nel valore di **model**. Per provare il
router gratuito sostituisci soltanto questa riga:

~~~toml
model = "openrouter/free"
~~~

Mantieni il blocco **[model_providers.openrouter]**. Non usarlo come
configurazione stabile per un task lungo o per una valutazione ripetibile.

## Passare da OpenRouter a OmniRoute o ad altri provider

### Claude Code

Le variabili **ANTHROPIC_*** sono risolte all'avvio. Se settings.json contiene i
valori OpenRouter, la sessione usa OpenRouter; se contiene valori
OmniRoute/zAI/altro gateway, usa quello. Non lasciare base URL e token in
conflitto.

Un approccio semplice è conservare profili distinti fuori dal repository:

~~~text
C:\Users\<utente>\.claude\settings.json                 ← configurazione attiva
C:\Users\<utente>\.claude\settings.json.openrouter.json  ← copia/profilo OpenRouter
C:\Users\<utente>\.claude\settings.json.omniroute.json   ← copia/profilo OmniRoute
~~~

Prima di cambiare quello attivo, crea una copia di backup. Non creare due
oggetti **env** nello stesso JSON: il file può diventare invalido o una chiave
può sovrascrivere l'altra.

### OpenCode

OpenCode può mantenere più provider in un unico opencode.json. Scegli il
modello del provider desiderato:

~~~text
openrouter/<model-id>  → chiamata diretta a OpenRouter
omniroute/<model-id>   → chiamata a OmniRoute, se configurato
~~~

Gestire la chiave OpenRouter con **/connect**, non nella sezione **provider**
del JSON: così i modelli possono restare nel config senza esporre credenziali.

### Codex

In Codex **model_provider** identifica il provider attivo. Per alternare
OpenRouter e un gateway locale bisogna cambiare **model_provider** e la sezione
**[model_providers.<nome>]**, oppure usare profili/configurazioni separate. Non
basta cambiare **model**, altrimenti l'ID è inviato all'endpoint sbagliato.

## Verifica e troubleshooting

| Sintomo | Controllo / soluzione |
| --- | --- |
| Claude Code chiede login Anthropic o non trova un modello | Verifica **ANTHROPIC_AUTH_TOKEN**, **ANTHROPIC_API_KEY** uguale a stringa vuota e **/status**. Se esiste una vecchia sessione OAuth, esegui **/logout**, chiudi e riapri. |
| In Claude Code è stato usato /v1 | Correggi in **https://openrouter.ai/api**; /v1 serve a Codex, non all'interfaccia Anthropic di Claude Code. |
| OpenCode non mostra OpenRouter | Dopo **/connect**, chiudi completamente l'app e riaprila; poi usa **/models**. |
| opencode.json non è valido | Deve esserci un solo oggetto JSON radice: unisci i campi alla configurazione esistente. |
| Codex mostra Unknown model | Usa il blocco **auth** con comando PowerShell, non soltanto **env_key**. |
| Codex non vede la chiave dopo setx | Chiudi terminale e tutte le istanze Codex, poi apri una nuova sessione. |
| Errore di context length | Riduci il task o avvia una nuova sessione. Imposta il limite Claude Code solo dopo aver controllato il contesto reale del modello/provider. |
| Un modello :free smette di funzionare | Ricontrolla il catalogo, cambia ID o prova temporaneamente **openrouter/free**. |

La verifica completa è doppia: il client indica il modello atteso e la pagina
[OpenRouter Activity](https://openrouter.ai/activity) mostra richiesta,
modello/provider effettivo, token ed errori.

## Sicurezza, privacy e limiti

- Le API key sono bearer token: chi le possiede può usare i crediti associati.
  Creane una per scopo e ruotala se viene esposta.
- OpenRouter dichiara che prompt e completion non sono registrati per
  impostazione predefinita, ma inoltra le richieste al provider che serve il
  modello. Prima di inviare codice privato, segreti o dati personali controlla
  le policy del provider/modello e le impostazioni di privacy dell'account.
- I modelli free non offrono un SLA: prevedi rate limit, indisponibilità e
  qualità/velocità variabile. Per un lavoro importante conserva un fallback.
- Le richieste dirette a OpenRouter compaiono nella sua Activity, non nei log
  di OmniRoute.

## Riferimenti ufficiali

- [OpenRouter — Claude Code integration](https://openrouter.ai/docs/cookbook/coding-agents/claude-code-integration)
- [OpenRouter — OpenCode integration](https://openrouter.ai/docs/cookbook/coding-agents/opencode-integration)
- [OpenRouter — Codex CLI integration](https://openrouter.ai/docs/cookbook/coding-agents/codex-cli)
- [OpenRouter — Free Models Router](https://openrouter.ai/docs/guides/routing/routers/free-router)
- [OpenRouter — FAQ: modelli, privacy, rate limit](https://openrouter.ai/docs/faq)
- [OpenRouter — catalogo modelli](https://openrouter.ai/models)
