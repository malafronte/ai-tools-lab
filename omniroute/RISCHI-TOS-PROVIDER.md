# Sottoscrizioni e gateway — limiti d'uso verificati

> Verifica aggiornata il 16 agosto 2026 sulle condizioni e guide **pubbliche e
> primarie** di OpenAI, Z.AI e Kimi. Questa nota distingue il fatto che un
> collegamento funzioni tecnicamente dal fatto che sia espressamente previsto dal
> piano. Non è consulenza legale: se un workflow è importante, chiedere conferma
> scritta al provider prima di affidargli una subscription.

## 1. Risposta breve

OmniRoute implementa collegamenti tecnici per ChatGPT/Codex, GLM Coding Plan e
Kimi Code. Questo, da solo, non prova che ogni piano autorizzi OmniRoute come
client o proxy.

| Piano | Uso diretto ufficialmente documentato | Uso tramite OmniRoute | Verdetto operativo |
|---|---|---|---|
| **ChatGPT Plus/Pro** | Codex CLI, desktop app e IDE extension con login ChatGPT | `codex` usa OAuth; `chatgpt-web` usa cookie | 🟡 L'OAuth personale verso un gateway locale non equivale a una sessione web copiata. Il caso esplicitamente documentato è Codex con un proxy; OpenCode → OmniRoute non è nominato, quindi la compatibilità non è garantita. Cookie: evitare. |
| **GLM Coding Plan** | Claude Code, Codex, OpenCode e altri tool elencati da Z.AI | `glm` con API key del piano | 🟡 Il piano è limitato ai tool/ambienti supportati e OmniRoute non è nominato. |
| **Kimi Code** | Kimi Code CLI, Claude Code e Roo Code | `kimi-coding` (OAuth) / `kimi-coding-apikey` | ⚠️ Kimi avverte che piattaforme non autorizzate possono portare a restrizioni; OmniRoute non è nella lista pubblica. |
| **GitHub Copilot** | Client Copilot e applicazioni che usano il Copilot SDK con OAuth dell'utente | `github` (`gh`) con OAuth | ✅ GitHub documenta l'uso di Copilot attraverso un'app con la subscription dell'utente. Usare una connessione per identità, senza condivisione o aggiramento quote. |
| **Kimi Web / ChatGPT Web** | App web del provider | Provider a cookie | ❌ Evitare: è un percorso non documentato, fragile e richiede di consegnare un segreto di sessione. |

### Due distinzioni essenziali

1. **Il client finale conta.** Usare direttamente GLM in Claude Code è un uso
   previsto da Z.AI; far passare la stessa chiamata da un gateway aggiunge un
   componente che il provider può considerare un ambiente non supportato.
2. **OAuth non è cookie.** Un'autorizzazione OAuth locale, personale e revocabile
   è diversa dal copiare il segreto della sessione web di ChatGPT. L'assenza del
   nome “OpenCode” nella documentazione OpenAI lascia una questione di supporto e
   compatibilità, non trasforma l'OAuth in una violazione dimostrata. I cookie non
   sono una scorciatoia equivalente e vanno esclusi.

## 2. Criterio di valutazione

| Percorso | Stato contrattuale tipico | Indicazione pratica |
|---|---|---|
| API della piattaforma sviluppatori con la propria API key | È il canale pensato per uso programmatico | ✅ In genere è la scelta più lineare per un gateway personale. Restano rate limit e divieti di rivendita/condivisione. |
| Coding plan collegato **direttamente** a un tool nominato dal provider | Espressamente supportato | ✅ Usarlo secondo la guida del provider. |
| Coding plan instradato da un gateway non nominato | Non si può dedurre il permesso dalla sola compatibilità tecnica | 🟡 Chiedere conferma scritta al provider; isolare la chiave e non condividere l'accesso. |
| OAuth ChatGPT/Codex verso un gateway locale personale | OpenAI documenta Codex con login ChatGPT e la configurazione di un LLM proxy; non documenta singolarmente tutti i client a monte | 🟡 Non è prova che ogni client sia supportato, ma non è assimilabile a un cookie. Rispettare quote, misure di protezione e uso single-user. |
| GitHub Copilot in un'app con OAuth dell'utente | GitHub documenta il Copilot SDK per questo modello; consumo e quota sono dell'utente autenticato | ✅ Idoneo anche a un gateway locale personale, se la connessione è OAuth e resta single-user. |
| Sessione web/cookie trasformata in API | Non è il flusso di autenticazione documentato per gli agenti | ❌ Evitare per ragioni contrattuali, di sicurezza e di affidabilità. |

### OAuth locale e cookie: cosa cambia davvero

| Aspetto | OAuth | Cookie/sessione web |
|---|---|---|
| Cosa si consegna al gateway | Un'autorizzazione rilasciata dal provider, normalmente revocabile e gestita nel flusso di login | Il segreto di una sessione del browser, copiato o importato |
| Relazione con un proxy locale | Un proxy può essere parte di un flusso documentato: OpenAI lo prevede per Codex | Il proxy impersona la sessione web; non è il percorso di integrazione pubblicamente documentato |
| Conclusione pratica | ✅/🟡 Idoneo per uso personale locale se il piano e il client sono compatibili; “non nominato” significa supporto non garantito, non un divieto automatico | ❌ Non usare: rischio maggiore per segreto di sessione, fragilità e conformità |

Un OAuth corretto **non autorizza automaticamente qualsiasi utilizzo**: il provider
può limitare il piano a specifici client o ambienti. Ma neppure un gateway locale
trasforma automaticamente il suo uso in una violazione. Occorre distinguere due
domande: “il provider supporta questo client?” e “sto riutilizzando una sessione
web o aggirando limiti?”. Per ChatGPT, la prima resta aperta per OpenCode tramite
OmniRoute; la seconda ha risposta negativa se usi solo OAuth, mantieni il gateway
privato e rispetti le quote.

## 3. Per provider

### OpenAI — ChatGPT Plus/Pro e Codex

- OpenAI indica esplicitamente che Codex CLI, desktop app e IDE extension possono
  usare il **login ChatGPT** per l'accesso incluso nel piano, in alternativa a una
  API key fatturata a consumo. Vedi [Authentication](https://developers.openai.com/codex/auth).
- La documentazione di Codex prevede inoltre `requires_openai_auth = true` per un
  custom provider e afferma che è utile quando si accedono modelli OpenAI tramite
  un **LLM proxy server**. Vedi [Custom model providers](https://learn.chatgpt.com/docs/config-file/config-advanced#custom-model-providers).
- Queste pagine rendono errata l'affermazione che **ogni** uso di una subscription
  ChatGPT dietro un proxy sia, “in sostanza”, una violazione dei termini. Il caso
  documentato con precisione è `Codex autenticato con ChatGPT → proxy locale →
  OpenAI`. Non estendono espressamente il supporto a ogni client esterno: la
  documentazione riguarda Codex, non OpenCode. Questa differenza è una lacuna di
  compatibilità pubblica, non l'equivalenza con un accesso via cookie.
- I [Termini di utilizzo](https://openai.com/policies/terms-of-use/) vietano tra
  l'altro l'estrazione automatica di dati o output e l'aggiramento di rate limit,
  restrizioni o misure di protezione. Non condividere l'account, non esporre il
  gateway al pubblico e non tentare di aggirare quote.
- OmniRoute dichiara il provider `codex` con OAuth, ma dichiara anche provider
  separati `chatgpt-web`/`chatgpt-web-codex` basati su cookie. Il primo usa il
  tipo di autorizzazione rilevante per il flusso Codex; i secondi riutilizzano una
  sessione web e vanno esclusi da questo ragionamento.

**Conclusione.** Per un'istanza OmniRoute **solo locale e personale**, `codex`
con OAuth non va classificato come un percorso a cookie né come una violazione
automatica: il proxy locale è un modello che OpenAI documenta per Codex. Il
percorso `OpenCode → OmniRoute → ChatGPT` non è tecnicamente identico al client
Codex configurato con proxy e non ha un'approvazione pubblica nominativa; perciò
è corretto indicarlo come **supporto non garantito / rischio contrattuale basso
ma non nullo**, purché non si condivida l'account, non si esponga il gateway e
non si aggirino quote o misure di protezione. Se serve una garanzia formale,
usare l'API OpenAI a consumo o chiedere conferma a OpenAI. I provider a cookie
restano da evitare.

### Z.AI — GLM Coding Plan

- Z.AI elenca fra i tool supportati **Claude Code, Codex e OpenCode** e pubblica
  gli endpoint Anthropic/OpenAI del Coding Plan. Vedi [Supported Tools and
  Endpoints](https://docs.z.ai/devpack/tool/others). Usare il piano direttamente
  in Claude Code o OpenCode è quindi il comportamento atteso.
- La FAQ di Z.AI precisa però che i benefici del piano sono *strictly limited* ai
  tool e agli ambienti ufficialmente supportati. OmniRoute non compare nella
  lista pubblica; la sua compatibilità OpenAI/Anthropic non equivale a un
  riconoscimento contrattuale. Vedi [GLM Coding Plan FAQ](https://docs.z.ai/devpack/faq).
- È stata rimossa la pretesa che Z.AI classifichi le richieste “non-coding”, le
  throttli e applichi un ban permanente dopo tre violazioni: non è stata trovata
  una fonte primaria che la sostenga. La limitazione ufficiale riguarda il
  **tool/ambiente supportato**, non una regola pubblica “tre prompt non-coding”.
- Una combo dedicata `coding` può comunque essere una buona scelta tecnica per
  non sprecare quote e per rendere il routing prevedibile; non va presentata come
  obbligo ToS o come meccanismo di prevenzione ban documentato.

**Conclusione.** Il tuo GLM Coding Plan è correttamente usabile in Claude Code e
OpenCode. Per usarne la quota in OmniRoute, chiedere a Z.AI se un proxy locale
single-user che serve esclusivamente un client già supportato rientra nel suo
“supported product environment”; fino a risposta, classificarlo come **non
esplicitamente approvato**, non come sicuramente vietato.

### Kimi — Kimi Code e Kimi API

- Kimi tratta Kimi Code come beneficio della membership e permette di creare una
  API key per il suo endpoint coding. La guida per i tool terzi autorizza
  pubblicamente **Kimi Code CLI, Claude Code e Roo Code**.
- La stessa guida avverte che l'uso della chiave con piattaforme o tool non
  autorizzati può essere considerato una violazione e portare a accesso limitato.
  Vedi [Using with third-party coding agents](https://www.kimi.com/help/kimi-code/third-party-agents).
- Perciò non è corretto scrivere che “non esiste una clausola anti-proxy”. La
  formulazione ufficiale non nomina OmniRoute, ma la sua lista è chiusa per gli
  utenti e include un avvertimento esplicito per le altre piattaforme.
- OmniRoute dichiara supporto tecnico del piano Kimi e una relazione di supporto
  open-source con Kimi. Senza una pagina di Kimi che accordi una deroga agli
  utenti finali, ciò non basta a dimostrare che il piano personale possa essere
  instradato tramite OmniRoute.
- Non assumere che una membership “chat” non includa Kimi Code: verificare nella
  console Kimi se il beneficio Code è attivo e quali modelli/quota appartengono
  al proprio tier. Se è attivo, usarlo direttamente nei tre client autorizzati.

**Conclusione.** Per Claude Code, configurare Kimi direttamente secondo la guida
Kimi. Per un gateway generico usare la [Kimi Open Platform](https://platform.kimi.com/)
a consumo, oppure ottenere una conferma scritta che includa OmniRoute.

### GitHub Copilot — subscription OAuth ✅

- Nel catalogo OmniRoute il provider è **GitHub Copilot**: id `github`, alias
  `gh`, autenticazione OAuth. Il collegamento si fa dalla dashboard con
  **Providers → Add Provider → GitHub Copilot → Connect with OAuth**.
- GitHub documenta espressamente il Copilot SDK per applicazioni in cui ogni
  utente autorizza l'app con il proprio account GitHub; le chiamate usano e
  consumano la subscription Copilot di quell'utente. Il modello copre account
  individuali, organizzazioni ed enterprise. Vedi [GitHub OAuth setup](https://docs.github.com/en/copilot/how-tos/copilot-sdk/setup/github-oauth)
  e [Authentication](https://docs.github.com/en/copilot/how-tos/copilot-sdk/auth/authenticate).
- Per questo un'istanza OmniRoute **locale e personale**, collegata via OAuth al
  tuo account, è un uso coerente con l'architettura pubblicamente documentata.
  GitHub non nomina OmniRoute nella documentazione: è corretto dire “percorso
  OAuth documentato”, non “integrazione certificata da GitHub”.
- Ogni account deve mantenere la propria connessione e la propria quota. Non
  prestare l'accesso Copilot a terzi, non esporre il gateway al pubblico e non
  aggirare rate limit, premium request o policy aziendali. Se il piano è
  Business/Enterprise, SSO e policy dell'amministratore restano applicabili.
- Gli agenti cloud partner (Claude e Codex) descritti da GitHub sono una
  funzionalità distinta: non sono necessari per usare Copilot come provider
  locale di OmniRoute.

**Conclusione.** GitHub Copilot è il caso più lineare fra le subscription qui
documentate: collegalo a OmniRoute con OAuth, usalo solo per il tuo account e
lascia che il fallback gestisca un eventuale `429`. Guida pratica:
[INTEGRAZIONE-GITHUB-COPILOT.md](INTEGRAZIONE-GITHUB-COPILOT.md).

### Altri provider nel catalogo

| Provider | Percorso raccomandato | Nota |
|---|---|---|
| Antigravity | Non instradare l'OAuth attraverso un gateway | Il catalogo OmniRoute segnala un divieto esplicito di proxy/terze parti; resta un caso distinto e più netto. |
| Z.AI API / Moonshot API / DeepSeek API | API key della piattaforma sviluppatori | Sono percorsi API separati dai rispettivi coding/chat plan; verificare sempre quota, regione e termini correnti. |
| OpenRouter / OpenCode Go | API key personale | Non condividere né rivendere l'accesso; leggere i termini del servizio e dei modelli a valle. |

## 4. Riepilogo operativo per questo setup

| Subscription o accesso | Collegamento più prudente | Stato nell'uso via OmniRoute |
|---|---|---|
| **OpenCode Go** | Provider `opencode-go` con la propria API key | ✅ API personale; rispettare rate limit e divieti di condivisione. |
| **DeepSeek API** | Provider `deepseek` con API key | ✅ API della piattaforma; non usare `deepseek-web` a cookie. |
| **GLM Coding Plan** | Configurazione diretta in Claude Code o OpenCode | 🟡 Il gateway non è nella lista Z.AI: chiedere conferma prima di usarne la quota nel routing. |
| **Kimi membership con beneficio Code** | Kimi Code CLI, Claude Code o Roo Code con API key Kimi Code | ⚠️ OmniRoute non è nella lista pubblica; usare Kimi API a consumo nel gateway finché non c'è conferma. |
| **GitHub Copilot** | Provider `github` / alias `gh` con OAuth | ✅ Percorso OAuth per app documentato da GitHub; una connessione per utente, senza condivisione di quota. |
| **ChatGPT Plus/Pro** | Provider `codex` con OAuth, solo su gateway locale e personale | 🟡 Il proxy locale è documentato per Codex. Per OpenCode non c'è supporto pubblico nominativo, ma OAuth non è cookie: non condividere, non esporre e non aggirare le quote. |
| **Gemini Plus** | App/client ufficiale o API Gemini/Vertex per il gateway | ⚠️ Non usare sessioni web come API. |

**Stack consigliato.** Tieni GLM e Kimi configurati direttamente nei client
esplicitamente supportati; usa OmniRoute con API key sviluppatore per il routing
generico. Per ChatGPT usa esclusivamente il provider Codex OAuth in locale,
mai un provider a cookie; evita combo pubbliche o multi-utente e considera
OpenCode un'integrazione non garantita, non una scorciatoia di sessione web.

## 5. Fonti e limiti della verifica

Le fonti primarie prevalgono su post di blog, forum e segnalazioni di ban. Le
notizie non verificate sono state rimosse dalle conclusioni.

- [OpenAI — Authentication for Codex](https://developers.openai.com/codex/auth)
- [OpenAI — Custom model providers](https://learn.chatgpt.com/docs/config-file/config-advanced#custom-model-providers)
- [OpenAI — Terms of Use](https://openai.com/policies/terms-of-use/)
- [Z.AI — GLM Coding Plan: tool supportati ed endpoint](https://docs.z.ai/devpack/tool/others)
- [Z.AI — GLM Coding Plan FAQ](https://docs.z.ai/devpack/faq)
- [Kimi — Using with third-party coding agents](https://www.kimi.com/help/kimi-code/third-party-agents)
- [GitHub Copilot SDK — GitHub OAuth setup](https://docs.github.com/en/copilot/how-tos/copilot-sdk/setup/github-oauth)
- [GitHub Copilot SDK — Authentication](https://docs.github.com/en/copilot/how-tos/copilot-sdk/auth/authenticate)
- [GitHub — termini aggiuntivi per Copilot](https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features#github-copilot)
- [OmniRoute — provider reference](https://github.com/diegosouzapw/OmniRoute/blob/release/v3.8.50/docs/reference/PROVIDER_REFERENCE.md) — evidenza dell'integrazione tecnica, non dell'autorizzazione contrattuale del provider.
