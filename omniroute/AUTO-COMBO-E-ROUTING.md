# Auto-combo e routing: dalla prima prova al setup avanzato

Questa guida spiega cosa accade quando nel campo `model` si usa un ID
`auto/...`, come usare OmniRoute per muovere i primi passi **senza una
sottoscrizione**, e come costruire un routing affidabile quando si hanno già
provider, API key o abbonamenti personali.

> Catalogo, quote e policy cambiano nel tempo. Controlla sempre dashboard e log
> della tua istanza prima di usare un modello per lavoro reale.

## Concetto fondamentale: un'auto-combo non è un modello

Un ID come `auto/best-coding` è un **modello virtuale**. Non identifica una
singola rete neurale e non attiva da solo una subscription. A ogni richiesta il
router cerca le connessioni utilizzabili in quel momento e decide quale backend
provare.

```text
Claude Code / OpenCode / Codex / altro client
             │  model: auto/best-coding
             ▼
        OmniRoute
             │  filtra: connessioni abilitate + credenziali/quota + capacità
             │  valuta: salute, errori, latenza, costo/tier e policy della combo
             ▼
  modello effettivo di un provider idoneo ──► fallback se non disponibile
```

Quindi:

- vedere molti ID in `/v1/models` significa che il **catalogo** è esposto; non
  prova che ogni ID possa rispondere ora;
- collegare ChatGPT, GLM, Kimi o Copilot rende la relativa connessione candidata
  solo se è abilitata, autorizzata e in quota;
- una combo non trasferisce quota da un provider a un altro;
- se non esiste alcun candidato valido, la richiesta fallisce: `auto/*` non può
  inventare un provider funzionante;
- la scelta può cambiare fra due richieste identiche. È utile per gestire guasti
  e quote, ma non è adatto quando serve riproducibilità assoluta.

### Il nome della combo esprime un'intenzione, non una garanzia

La dashboard mostra, ad esempio, `auto/claude-opus` e `auto/claude-sonnet`.
Quei nomi sono etichette di una policy di routing: **non garantiscono** che la
chiamata usi sempre Claude Opus/Sonnet, né che usi un modello Anthropic. Anche
`pro` e `premium` indicano una preferenza della combo, non concedono crediti o
accesso premium.

Se occorre esattamente un modello, usa l'ID completo mostrato da **Models** o da
`GET /v1/models`, nella forma `<provider>/<modello>`, anziché un ID `auto/...`.

## I template integrati

Nella versione verificata, **Combos** visualizza 17 template integrati. Non
occorre crearli nel database, ma possono instradare solo verso provider già
effettivamente utilizzabili.

| ID | Intenzione dichiarata | Quando provarlo |
|---|---|---|
| `auto/best-coding` | coding, tier premium/balanced | coding con priorità alla qualità |
| `auto/best-reasoning` | reasoning profondo, premium | analisi o piani complessi |
| `auto/best-fast` | rapidità, fast/balanced | richieste brevi e interattive |
| `auto/best-vision` | vision, premium/balanced | immagini e documenti visuali |
| `auto/best-chat` | chat, balanced/premium | conversazione generica |
| `auto/best-coding-fast` | coding + rapidità | iterazioni di coding rapide |
| `auto/pro-coding` | coding premium, priorità | percorso coding “prima il top” |
| `auto/pro-reasoning` | reasoning premium, priorità | percorso reasoning “prima il top” |
| `auto/pro-vision` | vision premium, priorità | vision con candidati premium |
| `auto/pro-chat` | chat premium, priorità | chat con candidati premium |
| `auto/pro-fast` | fast, priorità | latenza bassa con fallback ordinato |
| `auto/coding` | coding, balanced/fast/premium | scelta pratica per un agente di codice |
| `auto/fast` | fast | chat o task a bassa latenza |
| `auto/chat` | chat, balanced/fast | conversazione generica economica |
| `auto/claude-opus` | reasoning/coding premium | solo etichetta d'intento |
| `auto/claude-sonnet` | coding/reasoning/chat | solo etichetta d'intento |
| `auto/best-free` | coding/chat/fast, tier free | apprendimento e test non sensibili |

Le parole *weighted* e *priority* visibili in dashboard descrivono il modo in
cui il template considera i candidati:

- **priority** cerca prima il candidato in cima alla catena; passa al successivo
  se il primo non è idoneo, è in errore o non ha quota;
- **weighted** distribuisce le richieste fra candidati idonei secondo pesi e
  segnali dinamici. Non conserva un ordine deterministico.

Categorie e tier sono metadati per il routing; non sono una verifica del piano
posseduto dall'utente.

## Percorso A — iniziare senza subscription

È un caso d'uso valido per imparare Claude Code, OpenCode, Codex o un altro
agente senza acquistare subito un piano. Significa **nessuna API key personale e
nessuna subscription propria**; non significa che tutti i backend siano
ufficiali, illimitati o adatti a dati privati.

OmniRoute può mostrare fonti senza credenziali, fra cui in alcune versioni
OpenCode Free (`oc/...`), Felo (`felo/...`) e altre integrazioni pubbliche. Una
parte usa endpoint web o meccanismi automatizzati e può avere badge *caution* o
*avoid*. La disponibilità può cambiare senza preavviso.

### Prima richiesta: controllo consapevole

1. Avvia OmniRoute e apri **Dashboard → Providers**.
2. Cerca le schede *Free*, *No API key* o equivalenti. Se la sorgente desiderata
   è disabilitata, abilitala dalla dashboard; non incollare cookie del browser
   per trasformarla in un provider “gratuito”.
3. In **Dashboard → Free tiers** leggi limiti e badge di rischio. Se è marcata
   *avoid*, non usarla per codice, prompt, file o dati personali.
4. Apri **Request Logs** oppure esegui `omniroute logs --follow`: qui vedi il
   provider scelto e il motivo di un eventuale fallback.

Per una prova didattica innocua:

```powershell
curl http://localhost:20128/v1/chat/completions `
  -H "Content-Type: application/json" `
  -d '{"model":"auto/best-free","messages":[{"role":"user","content":"Spiega in due frasi che cosa fa un ciclo for."}]}'
```

Un errore non dimostra automaticamente che l'installazione sia errata: può
significare che nessun candidato gratuito è disponibile, che un servizio esterno
ha cambiato quota/policy, oppure che una scheda è disabilitata. Controlla prima i
log e il catalogo di quella istanza.

### Usarlo in un agente AI

Il valore da cambiare è sempre il **model**, non l'URL del server:

| Agente | Percorso pratico per una prova senza subscription |
|---|---|
| OpenCode | Dopo `omniroute setup-opencode`, esegui `opencode -m omniroute/auto/best-free "spiegami questo file"`. |
| Claude Code | Configura nella shell le variabili del gateway, inclusa `ANTHROPIC_MODEL="auto/best-free"`, poi avvia `claude`. `omniroute launch` va bene solo se la tua installazione espone `claude.cmd`. |
| Codex o client OpenAI-compatible | Mantieni base URL `http://localhost:20128/v1`, il token locale previsto dalla relativa guida e scegli `auto/best-free` come model. |
| Altro agente | Configura il provider OpenAI-compatible verso `/v1` e imposta `model` a `auto/best-free`. |

### Esempio completo — Claude Code senza subscription

Prerequisiti: il server OmniRoute deve essere già in esecuzione e nel
`settings.json` attivo non devono rimanere endpoint o token del provider diretto
(vedi [INTEGRAZIONE-CLAUDE-CODE.md](INTEGRAZIONE-CLAUDE-CODE.md)). Apri una nuova
PowerShell nella cartella di esercizio e usa:

```powershell
# Pulisce solo la sessione corrente da endpoint/token di un provider diretto.
Get-ChildItem Env: | Where-Object Name -like 'ANTHROPIC_*' |
  ForEach-Object { Remove-Item -LiteralPath "Env:$($_.Name)" }

# Equivalente manuale dell'ambiente che il launcher crea per un gateway locale.
$env:ANTHROPIC_BASE_URL = "http://localhost:20128"
$env:ANTHROPIC_AUTH_TOKEN = "omniroute-no-auth"
$env:CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY = "1"
$env:CLAUDE_CODE_AUTO_COMPACT_WINDOW = "190000"

# Questo valore vive solo nella PowerShell corrente.
# La combo cercherà candidati free disponibili: non usarla con dati sensibili.
$env:ANTHROPIC_MODEL = "auto/best-free"

# PowerShell risolve claude.exe (oppure claude.cmd) dal PATH.
claude
```

Se il gateway richiede una API key, sostituisci `omniroute-no-auth` con la chiave
vera. Il workaround è necessario anche quando `omniroute launch` fallisce con
`'claude.cmd' is not recognized`: quel launcher cerca il wrapper npm e non
riesce a eseguire l'installer standalone `claude.exe`.

> Rimuovere `ANTHROPIC_*` dalla shell non basta se gli stessi valori diretti sono
> nel `settings.json` attivo: Claude Code applica le variabili del file al suo
> avvio e queste prevalgono. Conserva la configurazione Z.AI nel file di backup
> e lascia neutro il file attivo prima di usare questo esempio.

Una volta dentro Claude Code, prova un task innocuo, per esempio: “Spiegami la
struttura di questo repository senza modificare file.” Mantieni aperta un'altra
PowerShell con i log:

```powershell
omniroute logs --follow
```

Nel log controlla il provider effettivo e gli eventuali fallback. Quando chiudi
Claude Code, se vuoi riportare la shell allo stato neutro:

```powershell
Get-ChildItem Env: | Where-Object Name -like 'ANTHROPIC_*' |
  ForEach-Object { Remove-Item -LiteralPath "Env:$($_.Name)" }
```

### Esempio completo — OpenCode senza subscription

Esegui il setup una volta sola: aggiunge il provider `omniroute` alla
configurazione di OpenCode senza cambiare gli altri provider.

```powershell
# Una volta sola, con OmniRoute già avviato
omniroute setup-opencode

# Nella cartella di esercizio: chiede alla combo free un task non sensibile
opencode -m omniroute/auto/best-free "Spiega la struttura di questo progetto; non modificare file."
```

Per verificare quale backend ha servito l'agente, apri dashboard → **Request
Logs** oppure, da un'altra PowerShell:

```powershell
omniroute logs --follow
```

Se OpenCode non riconosce l'ID, riesegui `omniroute setup-opencode` oppure
aggiungi `auto/best-free` nel blocco `models` della configurazione, come
mostrato in [INTEGRAZIONE-OPENCODE.md](INTEGRAZIONE-OPENCODE.md).

### Esempio completo — Codex senza subscription

Codex usa un provider personalizzato definito in `%USERPROFILE%\.codex\config.toml`.
Se hai già un file, **unisci** queste chiavi alla configurazione esistente: non
sostituire impostazioni personali non correlate.

```toml
# %USERPROFILE%\.codex\config.toml
model = "auto/best-free"
model_provider = "omniroute"
model_reasoning_effort = "medium"

[model_providers.omniroute]
name = "OmniRoute locale"
base_url = "http://localhost:20128/v1"
env_key = "OMNIROUTE_API_KEY"
requires_openai_auth = false
wire_api = "responses"
```

Per un gateway locale senza `REQUIRE_API_KEY=true`, Codex richiede comunque che
la variabile indicata da `env_key` esista; il suo valore può essere un placeholder
non vuoto. Impostala soltanto per la PowerShell corrente:

```powershell
$env:OMNIROUTE_API_KEY = "local"
codex "Spiega la struttura di questo repository senza modificare file."
```

`auto/best-free` è una prova didattica, non un modello garantito. Per osservare
il backend realmente scelto usa **Request Logs** o:

```powershell
omniroute logs --follow
```

In alternativa, per non modificare `config.toml`, il launcher di OmniRoute può
passare una scelta di modello a Codex per una sola esecuzione:

```powershell
omniroute launch-codex -- --model auto/best-free "Spiega questo progetto senza modificare file."
```

Per i dettagli della configurazione e dell'autenticazione locale vedi
[INTEGRAZIONE-CODEX.md](INTEGRAZIONE-CODEX.md).

Le guide specifiche restano la fonte per URL, token e file di configurazione:
[OpenCode](INTEGRAZIONE-OPENCODE.md),
[Claude Code](INTEGRAZIONE-CLAUDE-CODE.md) e
[Codex](INTEGRAZIONE-CODEX.md).

> **Regola prudente:** usa questo percorso solo con prompt didattici, repository
> pubblici o dati fittizi. Per segreti, codice aziendale, dati personali o
> automazioni importanti, passa a un provider con API ufficiale o a OAuth la cui
> autorizzazione sia verificata. Vedi
> [RISCHI-TOS-PROVIDER.md](RISCHI-TOS-PROVIDER.md).

### Limiti reali del percorso gratuito

- Non è una demo di un modello premium senza costo: i limiti sono decisi dai
  servizi a valle, non da OmniRoute.
- Qualità e finestra di contesto possono cambiare fra richieste.
- Il fallback aumenta la probabilità che l'agente continui, ma può cambiare
  qualità, formato delle tool call o comportamento del modello.
- Per un agente che modifica file, inizia con una cartella di esercizio, leggi il
  diff e mantieni approvazioni manuali per comandi e scritture.

## Percorso B — usare auto-combo con subscription o API proprie

Per chi possiede già provider o piani, le auto-combo sono un livello di comodità:
colleghi percorsi consentiti e chiedi una capacità (`coding`, `reasoning`,
`fast`) senza fissare in ogni agente un solo modello.

1. In **Providers**, collega solo account/API che vuoi rendere candidati. La
   capacità tecnica di un OAuth non equivale automaticamente a supporto
   contrattuale: verifica prima la policy del provider.
2. Disabilita le fonti che non vuoi mai usare, comprese quelle no-auth o con
   avvisi. Un provider disabilitato non deve essere un fallback silenzioso.
3. Usa, ad esempio, `auto/coding` per OpenCode e `auto/best-reasoning` per una
   sessione Claude Code dedicata all'analisi.
4. Controlla **Request Logs** dopo alcune richieste: provider effettivo, latenza,
   errori e fallback sono la base per affinare la selezione.

Questo approccio va bene quando accetti che il router decida fra più modelli
idonei. Se vuoi una risposta riproducibile o una quota precisa, scegli l'ID
diretto `<provider>/<modello>` e rinuncia al fallback automatico di quella
richiesta.

| Lavoro dell'agente | Prima scelta | Cosa verificare nei log |
|---|---|---|
| Implementazione/refactoring | `auto/coding` o `auto/best-coding` | tool calling e contesto sufficiente |
| Architettura/debug difficile | `auto/best-reasoning` | qualità prima della latenza |
| Correzioni piccole | `auto/fast` o `auto/best-coding-fast` | tempo di risposta e stabilità |
| Chat/documentazione | `auto/chat` | costo o quota sotto controllo |
| Esperimenti non sensibili | `auto/best-free` | nessun provider indesiderato |

Non impostare `auto/claude-opus` come scorciatoia per ottenere Claude Opus: se
vuoi proprio quel modello, configura il provider autorizzato e usa il suo ID
esplicito.

### Esempio completo — Claude Code e OpenCode con auto-combo

Con provider consentiti già collegati, separa i compiti assegnando un ID virtuale
diverso a ogni sessione. Non è necessario cambiare l'URL del gateway.

```powershell
# Claude Code: dopo aver impostato BASE_URL e AUTH_TOKEN come nell'esempio
# precedente, scegli una sessione dedicata a progettazione, debug difficile e piani.
$env:ANTHROPIC_MODEL = "auto/best-reasoning"
claude
```

```powershell
# OpenCode: una sessione dedicata a implementazione e test
opencode -m omniroute/auto/coding "Implementa il task, aggiorna i test e mostrami il diff."

# OpenCode: iterazione rapida su un problema piccolo
opencode -m omniroute/auto/fast "Individua la causa del test fallito e proponi la correzione."
```

In entrambi i casi il modello effettivo può cambiare a ogni richiesta; guarda i
log prima di assumere che sia stato usato un provider specifico. Chiudi la
sessione Claude Code e rimuovi `ANTHROPIC_MODEL` dalla shell prima di passare a
un'altra policy.

### Esempio completo — Codex con auto-combo

Se il provider `omniroute` è già configurato in `config.toml`, la scelta del
model può essere temporanea: non serve duplicare il blocco del provider.

```powershell
# Coding: usa candidati abilitati adatti a implementazione e test
codex --model auto/coding "Implementa il task, aggiorna i test e mostrami il diff."

# Reasoning: una sessione separata per piano, architettura o debug difficile
codex --model auto/best-reasoning "Analizza il problema, proponi un piano e attendi conferma prima di modificare file."
```

Per una scelta persistente ma separata dal default, crea un profilo Codex. Il
provider resta nella configurazione base; il profilo contiene solo ciò che
cambia:

```toml
# %USERPROFILE%\.codex\reasoning.config.toml
model = "auto/best-reasoning"
model_reasoning_effort = "high"
```

```powershell
codex --profile reasoning "Esamina questa codebase e proponi un piano di refactoring."
```

Questo non obbliga il router a usare un provider specifico: verifica sempre nei
log il modello effettivamente risolto.

## Percorso C — combo personale con top tier e fallback

Le combo integrate sono generiche. Una **combo personalizzata** è preferibile
quando hai una policy precisa: due provider top per reasoning, un modello top
per coding e un fallback API affidabile, senza fonti web gratuite inattese.

Nella dashboard vai a **Combos**, crea una nuova combo e usa gli ID completi
visibili in **Models**. Copia il nome/ID assegnato dalla dashboard nel campo
`model` dell'agente: non inventarlo.

### Scegliere la strategia

| Se vuoi… | Strategia | Effetto atteso |
|---|---|---|
| Un vero piano A → B → C | `priority` | prova il primo; passa al successivo su indisponibilità, quota o errore |
| Dividere carico e quote fra candidati equivalenti | `weighted` | distribuisce le richieste fra candidati idonei con pesi regolabili |
| Un modello fisso senza sorpresa | nessuna combo | configura l'ID diretto del modello |

Per il primo setup avanzato, `priority` è più leggibile: dai log si capisce
subito perché l'agente ha cambiato modello.

### Esempio: reasoning top con fallback controllato

Sostituisci i segnaposto con gli ID esatti del tuo catalogo; non sono nomi da
copiare letteralmente.

| Ordine | Candidato della combo `reasoning-top` | Criterio |
|---:|---|---|
| 1 | `<provider-premium-a>/<modello-reasoning>` | modello preferito per piani e analisi profonde |
| 2 | `<provider-premium-b>/<modello-reasoning>` | secondo modello di qualità comparabile |
| 3 | `<provider-api-affidabile>/<modello>` | fallback ufficiale con quota/costo controllabili |

Imposta `priority`: una quota esaurita del primo piano non blocca l'agente, ma
non manda il prompt a una fonte gratuita imprevista.

### Esempio: coding top, veloce e di emergenza

| Ordine | Candidato della combo `coding-top` | Criterio |
|---:|---|---|
| 1 | `<provider-coding-a>/<modello-coding>` | massima qualità su modifiche e tool calling |
| 2 | `<provider-coding-b>/<modello-coding>` | alternativa premium indipendente |
| 3 | `<provider-api>/<modello-fast>` | fallback economico/rapido per non fermare il task |

Prima di considerarla pronta, invia una richiesta di prova e verifica che il
primo modello sia davvero quello usato. Poi testa il fallback in modo controllato
e senza segreti.

### Esempio completo — la stessa combo personale in entrambi gli agenti

Supponi che in **Combos** tu abbia creato e salvato una combo con ID
`coding-top`. Il nome è soltanto un esempio: sostituiscilo con l'ID esatto che
la dashboard mostra dopo il salvataggio.

```powershell
# Claude Code: con l'ambiente del gateway già impostato, stessa policy top → fallback
$env:ANTHROPIC_MODEL = "coding-top"
claude
```

```powershell
# OpenCode: la stessa policy, passando il prefisso del provider OmniRoute
opencode -m omniroute/coding-top "Analizza il task, implementalo e aggiorna i test."
```

Il prefisso `omniroute/` nel comando OpenCode identifica il provider locale;
`coding-top` è invece l'ID della tua combo all'interno di OmniRoute. Se hai
scelto un altro nome, usa quello. Dopo il primo task confronta i Request Logs:
devi vedere il primo candidato della tua catena e, solo quando necessario, i
fallback successivi.

### Esempio completo — combo personale in Codex

Con la stessa combo `coding-top` dell'esempio precedente e il provider
`omniroute` già presente in `config.toml`, puoi usare un override per un singolo
task:

```powershell
codex --model coding-top "Analizza il task, implementalo, aggiorna i test e mostrami il diff."
```

Oppure rendi la policy riutilizzabile con un profilo:

```toml
# %USERPROFILE%\.codex\coding-top.config.toml
model = "coding-top"
model_reasoning_effort = "high"
```

```powershell
codex --profile coding-top "Implementa il task usando la combo personale configurata."
```

`coding-top` deve corrispondere esattamente al nome/ID salvato nella dashboard.
Se nel tuo catalogo è esposto con un altro ID, usa quello sia in `model` sia nel
comando. Il profilo Codex sovrappone queste sole chiavi alla configurazione base,
perciò non richiede di duplicare URL e credenziali.

### Variante weighted: rispettare una quota mensile

Se due modelli sono equivalenti ma uno ha più budget, usa `weighted`, per
esempio con pesi 70/30. È una distribuzione orientativa: quota, salute, errori e
capacità possono deviare dal rapporto. Se il requisito è “mai usare B finché A
funziona”, usa `priority`.

### Checklist di una combo robusta

- Inserisci solo modelli con tool calling e finestra di contesto compatibili con
  l'agente.
- Usa provider indipendenti per i primi due fallback: tre modelli dietro la
  stessa quota non sono vera ridondanza.
- Decidi esplicitamente se un provider no-auth può ricevere i prompt; se la
  risposta è no, disabilitalo in **Providers** e non aggiungerlo alla combo.
- Conserva un fallback API con costo noto per lavoro importante.
- Dai alla combo un nome funzionale, ad esempio `reasoning-top`, `coding-top` o
  `coding-economy`, invece di chiamarla solo `best`.
- Rivedi periodicamente log e limiti di quota: una combo è una policy viva.

## Più agenti, un solo gateway

| Agente/sessione | Model suggerito | Motivo |
|---|---|---|
| Claude Code per progettazione | `reasoning-top` o `auto/best-reasoning` | privilegia l'analisi |
| OpenCode per implementare | `coding-top` o `auto/coding` | separa coding e reasoning |
| Terminale per test veloci | `auto/fast` | evita di consumare il tier top |
| Ambiente di studio isolato | `auto/best-free` | senza subscription, con dati non sensibili |

Per Claude Code non lasciare nello stesso `settings.json` le variabili di un
provider diretto e quelle del gateway. Mantieni una configurazione neutra e
avvia con `omniroute launch` se esiste il wrapper `claude.cmd`; con l'installer
standalone `claude.exe`, usa l'ambiente temporaneo e `claude` descritti in
[INTEGRAZIONE-CLAUDE-CODE.md](INTEGRAZIONE-CLAUDE-CODE.md). Per OpenCode, il
prefisso del provider è normalmente `omniroute/`, quindi l'uso diventa per
esempio `omniroute/auto/coding`.

## Verifica e diagnosi

```powershell
# Gateway in esecuzione?
omniroute status

# ID dichiarati dal catalogo attuale
Invoke-RestMethod http://localhost:20128/v1/models |
  Select-Object -ExpandProperty data |
  Select-Object -ExpandProperty id

# Segui le decisioni mentre fai una prova
omniroute logs --follow
```

In **Request Logs** cerca l'ID richiesto (`auto/...` o la tua combo) e il
modello/provider effettivamente selezionato. Se compare un candidato inatteso,
non correggere alla cieca l'agente: disabilita il provider indesiderato o
modifica ordine e pesi della combo.

## Decisione rapida

| Situazione | Scelta iniziale |
|---|---|
| Sto imparando e non ho piani né API key | `auto/best-free`, solo dati non sensibili |
| Ho più provider e mi basta il candidato disponibile | template `auto/...` per capacità |
| Ho un top tier da usare prima | combo personale `priority` |
| Voglio distribuire richieste fra quote indipendenti | combo personale `weighted` |
| Devo usare esattamente un modello | ID diretto `<provider>/<modello>` |

Per l'avvio del server vedi [GUIDA-INSTALLAZIONE.md](GUIDA-INSTALLAZIONE.md).
Per le subscription personali e la distinzione OAuth/cookie, consulta
[RISCHI-TOS-PROVIDER.md](RISCHI-TOS-PROVIDER.md).
