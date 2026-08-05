# Come recuperano informazioni dal web gli agenti AI — webfetch, curl, crawler e perché esistono Firecrawl, Exa, Tavily, Context7

> **Documento orizzontale** (compagno di [`come-leggono-i-documenti-gli-agenti.md`](./come-leggono-i-documenti-gli-agenti.md),
> [`come-scrivono-i-documenti-gli-agenti.md`](./come-scrivono-i-documenti-gli-agenti.md),
> [`come-vedono-le-immagini-gli-agenti.md`](./come-vedono-le-immagini-gli-agenti.md)
> e [`come-generano-immagini-e-video-gli-agenti.md`](./come-generano-immagini-e-video-gli-agenti.md))
> sul problema del **recupero di informazioni dal web**: quali tool nativi
> hanno gli agenti (webfetch, WebSearch, curl via bash), perché sembrano
> bastare e invece **non bastano**, e perché sono nati servizi a pagamento
> come Firecrawl, Exa, Tavily e Context7 che fanno — apparentemente — la
> stessa cosa. La risposta breve: webfetch e curl sono tool di *HTTP fetch*,
> non di *information retrieval*; la differenza conta, e il documento spiega
> perché.

Piattaforma di riferimento: **Windows 11** · Stack: **Claude Code / OpenCode** · Provider: **Opencode Go (DeepSeek) + Zai (GLM)** · Tool nativo web: **`WebFetch` + `bash` con `curl`** · Browser locale: **Playwright (skill `playwright-cli`, `gstack-browse`)**

<a name="indice"></a>

1. [Il problema: il web come sorgente informativa](#il-problema)
2. [Tassonomia: fetch, crawl, search, retrieval](#tassonomia)
3. [Tool nativi: cosa ha già un agente](#tool-nativi)
4. [Cosa fa davvero il `WebFetch` (e i suoi limiti)](#webfetch)
5. [Cinque limiti del "fai da te" lato client](#cinque-limiti)
6. [Servizi specializzati: il perché di un mercato](#servizi-specializzati)
7. [Firecrawl — scraping LLM‑ready a scala](#firecrawl)
8. [Exa — motore di ricerca semantico neural](#exa)
9. [Tavily — search engine costruito per gli agenti](#tavily)
10. [Context7 — documentazione live per coding agent](#context7)
11. [Altri servizi rilevanti (Brave, SerpApi, SearXNG, Jina, Bing)](#altri-servizi)
12. [Confronto tecnico: webfetch vs curl vs servizi](#confronto)
13. [Tabella riassuntiva per servizio](#tabella-servizi)
14. [MCP: come si integrano negli agenti](#mcp-integrazione)
15. [Caching, costi e modalità di pagamento](#costi)
16. [Albero di decisione per l'agente](#albero-decisione)
17. [Cross-reference ai tool del repo](#cross-reference)
18. [Limiti noti e trasparenza metodologica](#limiti)
19. [Glossario](#glossario)
20. [Riferimenti](#riferimenti)

---

<a name="il-problema"></a>

## 1. Il problema: il web come sorgente informativa

Un agente AI basato su LLM[^llm] ha una conoscenza **fissata alla data di fine addestramento**. Per un modello con cutoff di gennaio 2026, qualsiasi evento successivo (una nuova release di una libreria, un cambiamento di un'API, una notizia dell'ultima ora) semplicemente **non esiste** nei suoi parametri. Per colmare questa lacuna, l'agente deve **recuperare informazioni dal web** durante l'esecuzione.

Questo sembra banale — in fondo basta un `curl` — ma in pratica solleva domande meno ovvie:

- perché esistono aziende (Firecrawl, Exa, Tavily, Context7) che vendono API per "leggere il web" quando `curl` è gratis dal 1997?
- perché i coding agent come Claude Code e OpenCode hanno un tool `WebFetch` nativo, eppure molti workflow professionali lo affiancano con MCP[^mcp] server di questi servizi a pagamento?
- cosa fanno di diverso rispetto a un `wget` o a un `requests.get(url)`?

> **L'idea chiave, spesso fraintesa.** "Recuperare informazioni dal web" è in
> realtà un'operazione che si scompone in **quattro fasi distinte**, e gli
> strumenti nativi (webfetch, curl) coprono solo la prima. Le altre tre —
> trovare le pagine giuste, estrarne il contenuto utile, prepararlo per un
> LLM — sono il vero business dei servizi specializzati. Pagare quelle API
> non è "pagare per fare una richiesta HTTP": è pagare per non dover
> manutenere un'infrastruttura complessa (anti‑bot, JS rendering, parser,
> indici semantici) che va mantenuta 24/7 contro un web che cambia ogni
> giorno.

---

<a name="tassonomia"></a>

## 2. Tassonomia: fetch, crawl, search, retrieval

Prima di parlare di strumenti, conviene fissare il vocabolario. "Recuperare informazioni dal web" copre in realtà quattro operazioni diverse, ciascuna con tool propri.

| Operazione | Cosa è | Esempio | Tool tipico |
|---|---|---|---|
| **Fetch** | Scarica il contenuto grezzo di **un URL noto** | "Dammi l'HTML di `https://example.com/foo`" | `curl`, `WebFetch`, `wget` |
| **Crawl / Scrape** | Visita **molte pagine** di un sito seguendo i link, le scarica e ne estrae contenuti | "Scarica tutta la documentazione di `python-docx`" | Spider, Scrapy, Firecrawl, `wget --recursive` |
| **Search** | Trova gli URL pertinenti a **una query**, fra miliardi di pagine | "Cerca le ultime notizie su 'GLM‑5.1'" | Google, Bing, Brave, Tavily, Exa |
| **Retrieval** | Recupera il contenuto "pronto per l'LLM" (pulito, tokenizzato, semanticamente rilevante) | "Dammi i 3 paragrafi più pertinenti a questa domanda" | Tavily answer, Exa contents, RAG[^rag] custom |

Un `WebFetch` nativo fa solo la **prima** (fetch). I servizi a pagamento coprono le altre tre. È qui che sta la differenza.

```
                    ┌───────────────────┐
   QUERY/URL ─────► │  SEARCH (opz.)    │  trova gli URL
                    └─────────┬─────────┘
                              ▼
                    ┌───────────────────┐
                    │  FETCH            │  scarica HTML/raw
                    └─────────┬─────────┘
                              ▼
                    ┌───────────────────┐
                    │  EXTRACT          │  HTML → testo pulito
                    └─────────┬─────────┘
                              ▼
                    ┌───────────────────┐
                    │  CHUNK / RANK     │  taglia e ordina per rilevanza
                    └─────────┬─────────┘
                              ▼
                    ┌───────────────────┐
                    │  CONTESTO LLM     │  token pronti per il prompt
                    └───────────────────┘
```

Un tool nativo si ferma tipicamente al primo o al secondo gradino. Un servizio specializzato consegna direttamente l'ultimo.

---

<a name="tool-nativi"></a>

## 3. Tool nativi: cosa ha già un agente

I coding agent moderni (Claude Code, OpenCode, Cursor, Cline, Continue) espongono un set di tool che permette già un certo accesso al web. La tabella riassume i più comuni.

| Tool | Dove | Cosa fa | Limiti tipici |
|---|---|---|---|
| **`WebFetch` / `webfetch`** | OpenCode, Claude Code | HTTP GET a un URL, conversione automatica in markdown | URL noto, no JS rendering, contenuto tagliato, occasionalmente bloccato |
| **`WebSearch`** | Claude.ai, alcuni runtime | Ricerca web integrata, ritorna lista di URL + snippet | Non sempre disponibile via API; copertura variabile |
| **`bash`/`powershell` con `curl`/`Invoke‑WebRequest`** | qualsiasi agente con shell | Massimo controllo HTTP: header, auth, POST, multipart | Solo HTTP raw: niente JS, niente parsing |
| **`Read` su file scaricato** | tutti | Legge file locali prodotti da un curl precedente | Richiede pipeline manuale |
| **MCP server installati** | qualsiasi agente che supporti MCP | Espone tool custom (Brave Search, Tavily, Firecrawl, ecc.) | Va configurato, spesso serve API key |

### 3.1 Il pattern "curl + Read"

L'approccio più elementare, che funziona davvero per molte pagine statiche:

```bash
curl -sL https://example.com/docs/intro.html -o /tmp/intro.html
```

seguito da `Read` del file da parte dell'agente. Per siti semplici (HTML statico, server‑side rendering[^ssr], niente paywall) **funziona ed è gratis**. La domanda legittima è: perché non basta sempre?

---

<a name="webfetch"></a>

## 4. Cosa fa davvero il `WebFetch` (e i suoi limiti)

Il tool `WebFetch` di OpenCode/Claude Code fa, dietro le quinte, qualcosa di più di un semplice curl:

1. **HTTP GET** dell'URL (segue redirect).
2. **Decodifica** della risposta (gestione charset, gzip, brotli).
3. **Parsing HTML** e rimozione di script, navigazione, footer evidenti.
4. **Conversione in markdown** tramite una libreria tipo `html2text` o `readability`.
5. **Troncamento** a una soglia di lunghezza (per non saturare il contesto dell'LLM).
6. **Restituzione** come stringa di testo al modello.

In molti casi questo basta. La documentazione ufficiale di una libreria, un articolo di blog, una pagina Wikipedia, una pagina man: sono tutti casi in cui `WebFetch` produce output utilizzabile. **Però** il tool ha limiti strutturali che lo rendono inadatto a un gran numero di scenari reali.

### 4.1 Limiti onesti del `WebFetch`

| Limite | Effetto pratico |
|---|---|
| **Niente JavaScript** | Le SPA[^spa] (React, Vue, Svelte, Next.js client) tornano HTML vuoto o quasi |
| **Niente anti‑bot evasion** | Siti protetti da Cloudflare, Datadome, PerimeterX restituiscono pagina di sfida o HTTP 403 |
| **Niente autenticazione** | Non può accedere a pagine dietro login (Reddit, Twitter, paywall) |
| **Pulizia grezza** | Il markdown contiene spesso rumore: cookie banner, moduli di newsletter, "related posts" |
| **Niente estrazione strutturata** | Tabelle complesse, listati di codice, metadata schema.org vengono spesso rovinati |
| **Niente ricerca** | Se non si conosce già l'URL esatto, `WebFetch` non sa dove andare |
| **Lunghezza troncata** | Documenti lunghi vengono tagliati; l'LLM vede solo l'inizio |
| **Rate limits impliciti** | Richieste ravvicinate dallo stesso IP possono essere throttle o ban |

Da questi limiti nasce l'intero mercato dei servizi specializzati.

---

<a name="cinque-limiti"></a>

## 5. Cinque limiti del "fai da te" lato client

Se si vuole costruire un agente che legga il web in modo affidabile, cinque problemi rendono l'approccio "curl + parsing artigianale" fragile e costoso in termini di tempo di sviluppo.

### 5.1 JavaScript rendering (le SPA)

Moltissimi siti moderni sono **single‑page application**: il server invia un HTML scheletro plus un bundle JavaScript che, una volta eseguito nel browser, popola il DOM[^dom] con il contenuto vero. Esempi estremi: app React/Vue, dashboard, documentazione costruita con Docusaurus/Docsify/Mintlify, la maggior parte dei SaaS moderni.

`curl` di queste pagine restituisce:

```html
<!DOCTYPE html>
<html>
  <body>
    <div id="root"></div>
    <script src="/app.bundle.js"></script>
  </body>
</html>
```

Per ottenere il contenuto reale serve un **browser headless** (Playwright, Puppeteer, Chromium). Questo significa:

- installare Chromium (~300 MB);
- gestire l'avvio e l'arresto di un processo browser;
- attendere il rendering (1–5 secondi a pagina);
- gestire memoria e stabilità (i browser leakano);
- mantenere il tutto aggiornato.

I servizi a pagamento lo fanno loro, a scala industriale.

### 5.2 Anti-bot e protezioni

Siti ad alto traffico e alto valore (e‑commerce, social, news con paywall, forum) usano sistemi anti‑bot aggressivi: Cloudflare, Datadome, Akamai, PerimeterX, reCAPTCHA Enterprise. Questi sistemi identificano e bloccano richieste che non hanno le caratteristiche di un browser reale: assenza di header `User‑Agent` e `Accept‑Language`, fingerprinting TLS anomalo, assenza di esecuzione JS, pattern di navigazione "robotici".

Un `curl` diretto contro un sito protetto ottiene tipicamente:

```
HTTP/2 403
cf-ray: ...
server: cloudflare
```

Per aggirare queste protezioni in proprio servirebbero: rotazione di IP residenziali, browser headless "stealth" con fingerprint realistici, risoluzione di challenge JS, gestione di cookie di sessione. È un'industria (grigia) intera. I servizi a pagamento lo fanno, con costi e legalità variabili.

### 5.3 Pulizia HTML → markdown LLM-ready

L'HTML di una pagina reale è pieno di rumore: banner cookie, navigation, sidebar, "related articles", footer, script di analytics, modali, ads. Un `curl` restituisce tutto; se l'LLM riceve questo blob, spreca token[^token] preziosi (e confonde il proprio ragionamento) con contenuto irrilevante.

La **conversione HTML → markdown di qualità** richiede:

- un parser robusto (`lxml`, `BeautifulSoup`, `html5lib`);
- euristiche di "readability" (identificare il contenuto principale, scartare nav/footer);
- gestione di tabelle, listati di codice, blockquote, immagini con alt‑text;
- normalizzazione di entità HTML, spazi non breaking, caratteri speciali;
- gestione di sitemap e paginazione.

Farlo bene richiede manutenzione continua, perché il web cambia. I servizi dedicati investono esattamente in questo.

### 5.4 Ricerca vs fetch

Il problema più sottile. `WebFetch` richiede un **URL noto**. Se l'utente chiede "qual è l'ultima versione di Flask?" o "chi ha vinto le elezioni in X ieri?", l'agente non sa quale URL fetchare. Deve **cercare**.

Motore di ricerca significa:
- un **indice** di miliardi di pagine (costoso da costruire e mantenere);
- un **ranking** (PageRank, BM25, learning‑to‑rank);
- gestione di **query natural language** ("intent");
- **freshness** (risultati aggiornati).

Costruirsi il proprio motore di ricerca è fuori scala per chiunque. Quindi o si usa Google Search API (cara, $5 per 1000 query), Bing API (limitata), oppure servizi specializzati che offrono ricerca **ottimizzata per LLM** (Tavily, Exa).

### 5.5 Affidabilità, manutenzione, scala

Infine, anche ammesso di risolvere i punti precedenti in proprio, rimane il problema della **manutenzione**: gli HTML dei siti cambiano, le protezioni anti‑bot si aggiornano, i browser headless vanno aggiornati, i parser si rompono. Un'infrastruttura di crawling artigianale richiede ore di ingegneria al mese solo per restare al passo. I servizi specializzati ammortizzano questo costo su tutti i loro clienti.

> 💡 **Sintesi economica.** Se un agente deve leggere **una pagina al giorno**
> da **un sito amichevole**, `WebFetch` o `curl` bastano. Se deve leggere
> **centinaia di pagine** da **siti diversi**, alcuni protetti, alcuni SPA,
> con qualità di output che non degrada nel tempo, il tempo di sviluppo e
> manutenzione di una soluzione "fai da te" supera rapidamente il costo di
> una API a pagamento.

---

<a name="servizi-specializzati"></a>

## 6. Servizi specializzati: il perché di un mercato

Esiste un ecosistema florido di servizi che si posizionano fra l'agente e il web. Pur avendo modalità e prezzi diversi, condividono l'idea di base: **incapsulare la complessità del web reale dietro un'API pulita**, ottimizzata per essere consumata da un LLM.

| Servizio | Categoria | Cosa fa meglio |
|---|---|---|
| **Firecrawl** | Scraping LLM‑ready | Converte siti (anche SPA) in markdown pulito, a scala |
| **Exa** | Ricerca semantica neural | Cerca per concetto, non per keyword; ottimo per "trova pagine simili a…" |
| **Tavily** | Search engine per AI | Ricerca + sintesi della risposta in un unico endpoint |
| **Context7** | Docs live per coding agent | Recupera documentazione ufficiale sempre aggiornata di librerie |
| **Brave Search API** | Ricerca classica | Indice indipendente da Google/Bing, prezzo accessibile |
| **Jina Reader** | Fetch + clean | `/https://...` ritorna markdown pulito, free tier generoso |
| **SerpApi** | Wrapper SERP | Incapsula risultati di Google/Bing in JSON |
| **Bing Web Search API** | Ricerca classica | Indice Microsoft, prestazioni buone |

Le sezioni seguenti entrano nel dettaglio dei primi quattro, che rappresentano il dibattito attuale.

---

<a name="firecrawl"></a>

## 7. Firecrawl — scraping LLM‑ready a scala

**Firecrawl** (Mendable AI) è probabilmente il servizio più citato quando si parla di "leggere il web per un LLM". Il suo positioning è esplicito: trasformare qualsiasi sito web in **markdown pulito ottimizzato per LLM**, gestendo in automatico JavaScript, anti‑bot, paginazione e crawl completo.

### 7.1 Endpoint principali

| Endpoint | Cosa fa | Esempio d'uso |
|---|---|---|
| `POST /v1/scrape` | Singola URL → markdown | "Dammi il contenuto di questa pagina" |
| `POST /v1/crawl` | Crawl di un intero sito (segue link, rispetto `robots.txt`) | "Scarica tutta la docs di React" |
| `POST /v1/map` | Mappa tutti gli URL di un sito senza scaricarli | " dammi la lista di tutte le pagine di `example.com`" |
| `POST /v1/extract` | Estrazione strutturata (JSON) con schema | "Estrai prezzo, titolo, rating da una pagina prodotto" |

### 7.2 Cosa fa meglio di `curl`

- **JS rendering** integrato: le SPA tornano markdown popolato, non scheletri vuoti.
- **Anti‑bot evasion** di base (rotazione di IP, fingerprint realistici).
- **Pulizia aggressive**: rimuove nav, footer, ads, cookie banner; identifica il "main content".
- **Estrazione strutturata** dichiarativa (schema JSON): ottimo per pipeline dati.
- **Crawl completo** con gestione di paginazione, sitemap, `robots.txt`.
- **Affidabilità**: parser costantemente aggiornati dai loro ingegneri.

### 7.3 Modelli di costo

Firecrawl ha un **free tier** limitato (typico: 500 crediti/mese) e piani a pagamento a partire da circa $20/mese per qualche migliaio di richieste. I casi d'uso enterprise (crawl massivi, milioni di pagine) hanno pricing personalizzato. Il costo è giustificato dall'infrastruttura di browser, proxy e parser che sta dietro.

---

<a name="exa"></a>

## 8. Exa — motore di ricerca semantico neural

**Exa** (ex Metaphor) è concettualmente diverso da Firecrawl: non è uno scraper ma un **motore di ricerca**. La differenza chiave: Exa usa **embeddings neurali** invece del solo matching per keyword.

### 8.1 Idea: ricerca per concetto

Una ricerca classica (Google, Bing) funziona per **keyword matching**: trova pagine che contengono le parole della query. Exa indicizza le pagine web con **embeddings** — vettori numerici che ne catturano il significato — e permette ricerche per **concetto**:

```
query testuale  ─►  embedding della query
                              │
                              ▼
              confronto con embeddings di miliardi di pagine
                              │
                              ▼
              pagine semanticamente più vicine (anche se non
              contengono le stesse parole della query)
```

Esempio: la query "come gestire la concorrenza in Rust" trova pagine che parlano di "async runtime, tokio, message passing, ownership across threads" anche se non contengono letteralmente la frase "gestire la concorrenza".

### 8.2 Endpoint principali

| Endpoint | Cosa fa |
|---|---|
| `POST /search` | Ricerca per query testuale (semantica) |
| `POST /contents` | Recupera contenuti puliti di una lista di URL |
| `POST /findSimilar` | Trova pagine simili a un URL dato (utile per " damsene altre come questa") |
| `POST /answer` | Risposta sintetizzata (search + LLM) |

### 8.3 Quando vince Exa

Exa è forte quando:
- la query è **concettuale** e non si sa quali keyword usare;
- serve **esplorazione** ("trova pagine simili a questa che mi è piaciuta");
- si vuole evitare il "SEO spam" di Google (Exa ha indice indipendente e curated).

È meno forte quando:
- serve **freshness assoluta** (notizie dell'ultima ora): l'indice neurale ha latenza di aggiornamento;
- si cerca per **keyword esatta** (es. codice di errore `EINVAL xyz`): un motore classico può essere più diretto.

---

<a name="tavily"></a>

## 9. Tavily — search engine costruito per gli agenti

**Tavily** si presenta come "the search engine for AI agents". La sua proposta è diversa da Exa: invece di un indice neurale proprietario, Tavily usa indici classici (multi‑source) ma **post‑processa i risultati** in modo che siano immediatamente consumabili da un LLM.

### 9.1 Cosa fa l'endpoint `/search`

Una chiamata `POST /search` con `{"query": "..."}` ritorna:

- `results`: lista di risultati, ciascuno con `url`, `title`, `content` (già pulito in testo, non snippet micro);
- `answer` (opzionale): una **sintesi** generata da un LLM interno di Tavily che integra i risultati — l'agente può usare direttamente questa come risposta, o come punto di partenza;
- parametri opzionali: `max_results`, `search_depth` (`basic` vs `advanced`), `include_answer`, `topic` (`general` vs `news`).

### 9.2 Perché si paga

Tavily incapsula:
- **multi‑source search** (unica API per più indici);
- **content extraction** automatica delle top pagine (non solo snippet);
- **LLM synthesis** della risposta (chiama un LLM interno, pagato da loro);
- **MCP server ufficiale** già pronto;
- **SDK Python/TypeScript** con gestione retry, rate limits, errori.

Rispetto a un agente che fa "cerca su Google API → fetcha i primi 5 URL → estrai testo → sintetizza con LLM", Tavily comprime tutto in una chiamata. Il risparmio in token di contesto e in tempo di sviluppo può giustificare il costo.

### 9.3 Limiti onesti

- **Freshness**: come tutti gli indici, non è in tempo reale; per notizie dell'ultima ora meglio fonti dirette (RSS, API specifiche).
- **Bias delle fonti**: dipende da quali indici usa "sotto il cofano"; per argomenti di nicchia può perdere pagine rilevanti.
- **Costo per query**: tipicamente $0.01–0.03 per query base, di più per `advanced` o `answer`.

---

<a name="context7"></a>

## 10. Context7 — documentazione live per coding agent

**Context7** risolve un problema molto specifico ma critico per i coding agent: l'**allucinazione sulle API**. Un LLM addestrato a gennaio 2026 non può conoscere un metodo introdotto in una release di marzo 2026; se gli si chiede di scrivere codice che usa quella libreria, può inventare firme inesistenti.

### 10.1 Cosa fa

Context7 espone un MCP server che, dato il nome di una libreria (`react`, `next`, `langchain`, `python-docx`, …), recupera la **documentazione ufficiale più recente** e la restituisce come contesto nel prompt del coding agent. Il flusso:

```
agente scrive: "usa useEffect di React"
        │
        ▼
Context7 MCP risolve "react" → pacchetto docs
        │
        ▼
restituisce contesto: "useEffect(callback, deps?) — effetto collaterale
                      dopo il render. cleanup opzionale ritornando una
                      funzione. …"
        │
        ▼
agente scrive codice coerente con la docs attuale
```

### 10.2 Cosa risolve

- **Allucinazioni API**: l'agente vede la sintassi corretta attuale, non quella memorizzata (eventualmente datata o inventata).
- **Versioning**: può specificare la versione della libreria, evitando di mischiare API di versioni diverse.
- **Contesto minimale**: recupera solo la sezione pertinente della docs, non tutta (risparmio di token).

### 10.3 Perché non basta `WebFetch` sulla docs

In teoria si potrebbe fare `WebFetch` su `https://react.dev/reference/useEffect`. In pratica:
- la docs di React è una SPA (Docusaurus), `WebFetch` torna HTML scheletro;
- trovare la sezione giusta richiede conoscenza della struttura del sito;
- le docs cambiano URL e forma nel tempo;
- per librerie minori la docs è dispersa su GitHub, Read the Docs, pagine man, blog.

Context7 mantiene un indice di docs ufficiali, le versiona, le indicizza per sezione. È un "RAG specialistico per documentazione tecnica".

---

<a name="altri-servizi"></a>

## 11. Altri servizi rilevanti (Brave, SerpApi, SearXNG, Jina, Bing)

Per completare il quadro.

| Servizio | Tipo | Punti di forza | Quando usarlo |
|---|---|---|---|
| **Brave Search API** | Motore di ricerca | Indice indipendente (non Google/Bing), prezzo accessibile (~$5/mese per 2k query), privacy‑first | Quando serve un'API search "neutra" e **non** LLM‑optimized |
| **SerpApi** | Wrapper SERP | Incapsula risultati di Google/Bing/Yahoo in JSON strutturato (organic, ads, news, maps) | Quando serve replicare esattamente il risultato di un motore tradizionale |
| **SearXNG** | Meta‑motore self‑hosted | Open source, aggrega più motori, niente API key | Quando si vuole zero costo e zero lock‑in, pagando con latenza e manutenzione |
| **Jina Reader** (`r.jina.ai`) | Fetch + clean | Basta prefissare URL con `https://r.jina.ai/https://...` per avere markdown pulito; free tier generoso | Per fetch "one‑shot" semplice, alternativa leggera a Firecrawl |
| **Bing Web Search API** | Motore di ricerca | Indice Microsoft, buon copertura | Quando Google API è cara e si vuole fallback solido |
| **Google Custom Search JSON API** | Motore di ricerca | Indice Google, configurabile | Affordable per volumi bassi (100 query/giorno gratis), caro oltre |
| **Scrapy + Playwright** (self‑hosted) | Framework di crawling | Massimo controllo, open source | Quando si vuole costruire pipeline interna, accettando costo di sviluppo |
| **wigolo** (AGPL‑3.0, self‑host) | Local‑first all‑in‑one (MCP + REST + SDK TS/Py) | 10 tool unificati: `search` (18 engine + rank fusion + reranker locale), `fetch` (router tiered con browser headless), `crawl`, `extract` (schema JSON + JSON‑LD), `cache` ibrida (keyword + vettoriale), `find_similar`, `research`/`agent` loop, `diff`/`watch`; embeddings e modelli locali (~1,5 GB su disco); $0/query, niente API key per le funzioni core | Quando si vuole un'alternativa self‑hosted a Firecrawl+Tavily+Exa combinati, accettando 1,5 GB di disco, manutenzione dei modelli locali e IP reputazione (datacenter penalizzato); **public beta — test indipendente 2026‑08‑05: 10/10 tool ok, install `npx` da sistemare su Windows, parità vs Firecrawl/Tavily/Exa confermata, freshness debole sulle notizie tranne Exa** — vedi [`wigolo/`](../wigolo/) |

> 💡 **Cross‑reference.** In questo repo, `llm_wiki/` documenta una pipeline
> di **deep research** che usa Tavily / SerpApi / SearXNG per alimentare il
> wiki: vedi [`llm_wiki/docs/pipeline-ingest-e-ricerca.md`](../llm_wiki/docs/pipeline-ingest-e-ricerca.md).

---

<a name="confronto"></a>

## 12. Confronto tecnico: webfetch vs curl vs servizi

La tabella risponde direttamente alla domanda "perché non posso fare da solo?".

| Dimensione | `curl` | `WebFetch` | Firecrawl / Jina | Exa / Tavily | Context7 | wigolo (self‑host) |
|---|---|---|---|---|---|---|
| **Costo** | gratis | gratis | free tier + piani | free tier + piani | free tier + piani | $0/query |
| **JS rendering** | ❌ | ❌ | ✅ | parziale | n/a (docs) | ✅ (browser headless locale) |
| **Anti‑bot evasion** | ❌ | ❌ | ✅ | n/a | n/a | ⚠️ base (IP datacenter penalizzato) |
| **HTML → markdown pulito** | manuale | sì, grezzo | ✅ ottimo | ✅ | ✅ (formato docs) | ✅ |
| **Estrazione strutturata** | manuale | ❌ | ✅ (schema JSON) | parziale | n/a | ✅ (schema JSON + JSON‑LD) |
| **Crawl multi‑pagina** | manuale | ❌ | ✅ | n/a | n/a | ✅ |
| **Ricerca per keyword** | ❌ | ❌ | ❌ | ✅ | ❌ | ✅ (18 engine + rank fusion) |
| **Ricerca semantica** | ❌ | ❌ | ❌ | ✅ (Exa) | parziale | ⚠️ locale su cache, non sul web intero |
| **Risposta sintetizzata** | ❌ | ❌ | ❌ | ✅ (Tavily answer) | ❌ | ✅ (`research`/`agent`, LLM opzionale) |
| **Freshness** | alta (live) | alta | alta | media | alta (docs viventi) | alta (motori pubblici) |
| **Manutenzione** | alta (a carico tuo) | bassa (a carico del runtime) | nessuna | nessuna | nessuna | alta (modelli + browser locali) |
| **Affidabilità contro anti‑bot** | bassa | bassa | alta | alta | alta | media (datacenter IP debole) |
| **Setup iniziale** | immediato | immediato | MCP o SDK | MCP o SDK | MCP | medio (~1,5 GB download) |
| **Cache persistente** | n/a | ❌ | parziale | ❌ | ❌ | ✅ (keyword + vettoriale) |
| **Buono per** | una pagina statica nota | una pagina statica nota | scraping/crawl professionale | ricerca per LLM | coding agent | coding agent personale, ricerca individuale |

### 12.1 La regola pratica

1. **Una pagina, statica, URL noto** → `WebFetch` o `curl`. Gratis, sufficiente.
2. **Tante pagine, o sito protetto, o SPA** → Firecrawl/Jina. Paghi per non impazzire.
3. **Non sai quale URL** → Exa/Tavily. Paghi per la ricerca.
4. **Coding agent che usa librerie aggiornate** → Context7. Paghi per non allucinare.
5. **Volume enorme, budget zero** → Scrapy + Playwright self‑hosted, oppure **wigolo** per un tutto‑in‑uno con MCP nativo e cache ibrida; in entrambi i casi accettando costo di setup, manutenzione dei modelli locali e (per wigolo) IP reputazione datacenter.

---

<a name="tabella-servizi"></a>

## 13. Tabella riassuntiva per servizio

| Servizio | Categoria | Free tier | Piano base | MCP ufficiale | Self‑host possibile |
|---|---|---|---|---|---|
| **Firecrawl** | Scraping LLM‑ready | ~500 crediti/mese | ~$20/mese | ✅ | ❌ (edizione enterprise a parte) |
| **Exa** | Ricerca semantica | ~1000 ricerche/mese | ~$20/mese | ✅ | ❌ |
| **Tavily** | Search for AI | 1000–5000 query/mese | ~$30/mese | ✅ | ❌ |
| **Context7** | Docs live | generoso (uso personale) | ~$10/mese | ✅ | ❌ |
| **Brave Search API** | Ricerca classica | 2000 query/mese | $5/mese | ✅ | ❌ |
| **Jina Reader** | Fetch + clean | molto generoso | ~$20/mese | ✅ | ❌ |
| **SerpApi** | Wrapper SERP | 100/mese | $75/mese | ❌ (HTTP) | ❌ |
| **SearXNG** | Meta‑motore | illimitato | gratuito | ❌ | ✅ (self‑host) |
| **wigolo** | Local‑first all‑in‑one (AGPL‑3.0) | illimitato ($0/query) | gratuito | ✅ | ✅ (self‑host) |
| **Bing Web Search API** | Ricerca classica | 1000/mese | $3/mese + overage | ❌ | ❌ |
| **Google Custom Search API** | Ricerca classica | 100/giorno | $5 per 1000 query | ❌ | ❌ |

I prezzi sono **ordini di grandezza indicativi** (agosto 2026); le offerte cambiano mensilmente.

---

<a name="mcp-integrazione"></a>

## 14. MCP: come si integrano negli agenti

Il **Model Context Protocol** (MCP, specifica aperta Anthropic 2024) è diventato lo standard de facto per esporre tool esterni agli agenti. Tutti i servizi citati offrono un **MCP server ufficiale**, installabile in pochi minuti.

### 14.1 Pattern tipico di configurazione

In OpenCode (file `opencode.json` o MCP config equivalente):

```json
{
  "mcp": {
    "tavily": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "tavily-mcp@latest"],
      "env": { "TAVILY_API_KEY": "tvly-..." }
    },
    "firecrawl": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "firecrawl-mcp"],
      "env": { "FIRECRAWL_API_KEY": "fc-..." }
    },
    "context7": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@upstash/context7-mcp"]
    }
  }
}
```

Da quel momento l'agente ha a disposizione tool come `tavily_search`, `firecrawl_scrape`, `resolve_library_id` (Context7) come se fossero nativi.

### 14.2 Vantaggi rispetto a chiamate `curl` manuali

- **Scopribilità**: il modello vede il tool nella propria lista e sa quando usarlo.
- **Gestione API key centralizzata**: niente segreti nel codice.
- **Error handling strutturato**: il server MCP ritorna JSON semantic errori, non log da parseare.
- **Caching, retry, rate limiting** gestiti dal server, non dal modello.
- **Streaming** per risposte lunghe.

### 14.3 Svantaggi

- Dipendenza da un servizio esterno a pagamento.
- Latenza aggiuntiva (un hop in più).
- Configurazione iniziale (chiavi, permessi, versioni).

---

<a name="costi"></a>

## 15. Caching, costi e modalità di pagamento

### 15.1 Dove si spende davvero

Il costo di un agente che fa deep research non è il LLM, spesso, ma il **recupero web**:

| Voce | Costo tipico |
|---|---|
| LLM cloud (GPT‑5.6, Claude Opus 5) | $5–$30 per MTok di output |
| Firecrawl scrape | $0.001–0.01 per pagina |
| Tavily search (advanced + answer) | $0.02–0.05 per query |
| Exa search + contents | $0.001 per result + contents |
| Browser headless locale | $0 (ma elettricità + manutenzione) |

Per un'**ora di deep research** (50 pagine lette, 20 ricerche, sintesi finale), il costo delle API web può superare quello del LLM.

### 15.2 Caching

Tutti i servizi supportano qualche forma di caching. Per workflow ripetitivi (es. "docs di React che non cambia da settimane"), conviene:

- **cache locale** dei risultati Firecrawl/Jina su disco (chiave = URL hash);
- **persistenza nel wiki** (vedi [`llm_wiki/`](../llm_wiki/)) per risultati Tavily/Exa già sintetizzati;
- **http cache** con `Cache‑Control` per le API che lo supportano.

### 15.3 Modelli di prezzo

| Modello | Quando conviene |
|---|---|
| **Free tier** | Sviluppo, test, uso personale leggero |
| **Pay‑as‑you‑go** | Volumi variabili, prototipi |
| **Abbonamento mensile** | Uso costante, previsione di spesa |
| **On‑premise / enterprise** | Volumi altissimi, requisiti di privacy |

---

<a name="albero-decisione"></a>

## 16. Albero di decisione per l'agente

Quando l'utente chiede qualcosa che richiede accesso al web, questo è l'albero decisionale raccomandato.

```
                ┌── conosco già l'URL esatto? ──────────── SI ──→
                │     ├─ è una pagina statica (HTML)?  SI ──→ WebFetch o curl
                │     ├─ è una SPA / JS‑heavy?          SI ──→ Firecrawl o Jina Reader
                │     └─ è dietro anti‑bot / paywall?   SI ──→ Firecrawl / browser locale
                │
                │── non conosco l'URL, serve cercare?
                │     ├─ query concettuale ("trova roba su X")    ──→ Exa (semantica)
                │     ├─ query keyword / notizia                  ──→ Tavily / Brave
                │     └─ serve risposta sintetizzata in un colpo  ──→ Tavily answer
                │
   DOMANDA ─────┤
                │── è una domanda su API/libreria di programmazione?
                │     ──→ Context7 (docs live) + fallback WebFetch
                │
                │── serve crawl di un intero sito?
                │     ├─ poche pagine, URL noti    ──→ loop di WebFetch
                │     ├─ tante pagine, struttura   ──→ Firecrawl crawl
                │     └─ budget zero, alta qualità del codice ──→ Scrapy self‑host
                │
                │── il sito è dietro login / auth?
                │     ──→ browser locale con sessione (Playwright, skill gstack-browse)
                │
                └── il costo è un problema e l'accuratezza non critica?
                      ├─ task singolo, una pagina      ──→ WebFetch + SearXNG self‑hosted
                      └─ vuole tutto‑in‑uno con MCP    ──→ wigolo (10 tool, $0/query, 1,5 GB disco,
                                                           cache ibrida; claim di parità da validare)
```

### Regole pratiche

1. **Partire dal tool nativo**. Se `WebFetch` risolve, stop. Aggiungere servizi esterni solo se serve davvero.
2. **Distinguere fetch da search**. La maggior parte degli utenti (e degli agenti) confonde le due: webfetch è gratis ma non cerca.
3. **Per coding, Context7 prima di WebFetch**. Le docs live battono la memoria dell'LLM.
4. **Cachare sempre**. Lo stesso URL richiesto due volte non deve costare due volte.
5. **Dichiarare i limiti**. I servizi possono avere bias, latenze, freschezza variabile. Per uso critico (notizie, dati finanziari, medical) sempre verificare con fonte primaria.
6. **Attenzione a ToS e `robots.txt`**. Crawl massivo contro i termini di servizio di un sito è legalmente grigio; i servizi professionisti gestiscono questi aspetti, il "fai da te" no.
7. **Valutare wigolo se la bolletta API è il collo di bottiglia**. Unifica search/fetch/crawl/extract/cache in locale a $0/query; il test indipendente di questo repo (agosto 2026, vedi [`wigolo/`](../wigolo/)) conferma 10/10 tool funzionanti, trasparenza alta e parità funzionale vs Firecrawl, Tavily ed Exa (testa a testa su 5 query), ma segnala: installazione `npx` da sistemare su Windows, freshness debole sulle query notizia (limite di wigolo, Firecrawl e Tavily — **non di Exa**, l'unico testato a trovare la point release corrente; per le notizie usare Exa) e anti-bot base senza proxy; l'IP datacenter di una VPS self‑hosted non passa sfide anti‑bot che un IP domestico supera; i modelli locali vanno mantenuti aggiornati. Per uso enterprise valutare proxy residenziali opt‑in e test diretto sul carico reale.

---

<a name="cross-reference"></a>

## 17. Cross-reference ai tool del repo

| Topic | Documento |
|---|---|
| Cornice teorica sull'**input** testuale/non testuale | [`come-leggono-i-documenti-gli-agenti.md`](./come-leggono-i-documenti-gli-agenti.md) |
| Cornice teorica sull'**output** | [`come-scrivono-i-documenti-gli-agenti.md`](./come-scrivono-i-documenti-gli-agenti.md) |
| Cornice teorica sulla **visione** | [`come-vedono-le-immagini-gli-agenti.md`](./come-vedono-le-immagini-gli-agenti.md) |
| Cornice teorica sulla **generazione** visiva | [`come-generano-immagini-e-video-gli-agenti.md`](./come-generano-immagini-e-video-gli-agenti.md) |
| Pipeline di deep research con Tavily/SerpApi/SearXNG | [`llm_wiki/docs/pipeline-ingest-e-ricerca.md`](../llm_wiki/docs/pipeline-ingest-e-ricerca.md) |
| Modalità ricerca chat nel wiki | [`llm_wiki/docs/modalita-ricerca-chat.md`](../llm_wiki/docs/modalita-ricerca-chat.md) |
| Browser locale per QA su pagine autenticate | skill `gstack-browse`, `gstack-qa` (vedi [`gstack/`](../gstack/)) |
| Screenshot e automazione browser | skill `playwright-cli` installata localmente |
| Test diretto di wigolo su questo setup (claim di parità) | [`wigolo/README.md`](../wigolo/README.md) — `wigolo/` |

---

<a name="limiti"></a>

## 18. Limiti noti e trasparenza metodologica

- **Nessun test sistematico diretto**: in questo laboratorio **non è stato eseguito un benchmark formale** dei servizi citati (Firecrawl, Exa, Tavily, Context7). Le considerazioni su punti di forza e limiti sono **conoscenza operativa consolidata** aggiornata ad agosto 2026, non misurazioni di questo repo.
- **Prezzi variabili**: le cifre citate sono ordini di grandezza. Ogni servizio cambia offerta mensilmente; per cifre esatte consultare la pagina pricing ufficiale.
- **Evoluzione rapidissima**: nuovi entranti (es. You.com API, Perplexity API, Metaphor→Exa) e cambiamenti di pricing sono continui. Una fotografia di agosto 2026 sarà parzialmente superata a dicembre.
- **Questioni legali**: il crawl del web solleva questioni di ToS, copyright, `robots.txt`, GDPR. Non affrontate in profondità qui. Per uso commerciale consultare sempre i termini del sito target.
- **Bias degli indici**: ogni motore di ricerca (Google, Bing, Exa, Tavily) ha un proprio bias di copertura e ranking. Per ricerche sensibili (politica, salute) sempre triangolare fonti.
- **Privacy**: i prompt inviati a Tavily/Exa (con `answer` o `findSimilar`) passano per i loro server. Per contenuti sensibili preferire Context7 (docs) o fetch diretto.
- **Tool nativi descritti**: `WebFetch` qui descritto è quello di **OpenCode / Claude Code**. Altri runtime (Cursor, Cline, Aider) hanno tool simili con dettagli diversi.
- **wigolo testato direttamente in questo laboratorio (5 agosto 2026)**: la cartella [`wigolo/`](../wigolo/) contiene il test indipendente su questo setup (Windows 11, RTX 4060 Laptop 8 GB VRAM, Node 24.16). Esiti principali: installazione via `npx wigolo init` **parzialmente funzionante** su Windows (reranker/embeddings falliscono nel contesto `npx` per dipendenze `onnxruntime-*` mancanti; risolta con `npm install` locale + `wigolo warmup --all`); **10/10 tool funzionanti** con output JSON strutturato e trasparente (`evidence_score` decomponibile, `source_span` byte-pinned, fallimenti etichettati tipo `blocked_by_challenge`, telemetria motori); costo $0 confermato per le funzioni core (LLM opzionale via Ollama locale); cache persistente confermata (ri-query istantanea); limite anti-bot confermato (challenge Cloudflare etichettate, non risolte). Confronto testa a testa su 5 query: **parità funzionale confermata vs Firecrawl, Tavily ed Exa** (5/5 search per tutti e quattro, stesso protocollo; i servizi cloud più veloci — Tavily 1,1–1,6 s — e più maturi anti-bot, wigolo più trasparente, con cache e a $0). Su query notizia (Q2: point release corrente di PostgreSQL) è stato misurato un **freshness gap** in wigolo (18.1), Firecrawl (18.0) e Tavily (major 18), ma **non in Exa**, l'unico a restituire la 18.4 corrente con date: il gap è un limite di 3 tool su 4, non della classe. Il benchmark interno dell'autore (singola query in Claude Fable 5) va quindi inteso come: vantaggio vs tool nativi confermato da test indipendente, parità vs servizi pagati verificata per tutti e tre i concorrenti dichiarati, con Exa migliore sulla freschezza delle notizie. Dettagli, tempi e evidenze in [`wigolo/output/batch-2026-08-05/REPORT-elaborazione.md`](../wigolo/output/batch-2026-08-05/REPORT-elaborazione.md).

---

<a name="glossario"></a>

## 19. Glossario

| Termine | Definizione |
|---|---|
| **Fetch** | Scaricare il contenuto grezzo di un URL noto |
| **Crawl / Scrape** | Visitare sistematicamente molte pagine di un sito, seguendo i link |
| **Search** | Trovare gli URL pertinenti a una query, fra miliardi di pagine |
| **Retrieval** | Recuperare contenuto "pronto per LLM", pulito e rilevante |
| **SPA** | Single‑Page Application: sito che carica un HTML scheletro e popola il DOM via JavaScript |
| **SSR** | Server‑Side Rendering: il server produce HTML completo; leggibile anche senza JS |
| **DOM** | Document Object Model: rappresentazione ad albero di una pagina HTML manipolabile da JavaScript |
| **Headless browser** | Browser senza interfaccia grafica, pilotabile via script (Chromium, Playwright, Puppeteer) |
| **Anti‑bot** | Sistema che rileva e blocca richieste automatizzate (Cloudflare, Datadome, ecc.) |
| **Embeddings** | Vettori numerici che rappresentano il "significato" di un testo (o immagine); stanno alla base della ricerca semantica |
| **Ricerca semantica** | Ricerca basata sul significato (via embeddings), non su keyword esatte |
| **Keyword search** | Ricerca basata sulla corrispondenza letterale delle parole |
| **RAG** | Retrieval‑Augmented Generation: tecnica in cui si recuperano pezzi rilevanti da un archivio e li si inseriscono nel prompt |
| **MCP** | Model Context Protocol: standard aperto per esporre tool esterni agli agenti AI |
| **SERP** | Search Engine Results Page: la pagina dei risultati di un motore di ricerca |
| **`robots.txt`** | File che un sito espone per indicare cosa è lecitamente crawlable |
| **Rate limit** | Limite massimo di richieste per unità di tempo imposto da un server |
| **Proxy** | Server intermediario che inoltra richieste; usato per rotazione IP nei crawl |
| **llms.txt** | Standard emergente (2024) per esporre contenuti in formato LLM‑friendly alla radice di un sito |

---

<a name="riferimenti"></a>

## 20. Riferimenti

### Tool nativi e runtime

- [OpenCode (documentazione)](https://opencode.ai/docs/) · [Claude Code](https://docs.anthropic.com/en/docs/claude-code) · [Cursor](https://docs.cursor.com/)
- [Model Context Protocol (specifica)](https://modelcontextprotocol.io/) · [lista server MCP](https://github.com/modelcontextprotocol/servers)

### Servizi citati

- [Firecrawl](https://www.firecrawl.dev/) · [Firecrawl MCP](https://github.com/mendableai/firecrawl-mcp-server)
- [Exa](https://exa.ai/) · [Exa MCP](https://github.com/exa-labs/exa-mcp-server)
- [Tavily](https://tavily.com/) · [Tavily MCP](https://github.com/tavily-ai/tavily-mcp)
- [Context7](https://context7.com/) · [Context7 MCP](https://github.com/upstash/context7)
- [Brave Search API](https://api.search.brave.com/) · [Jina Reader](https://r.jina.ai/) · [SerpApi](https://serpapi.com/)
- [wigolo (KnockOutEZ, AGPL‑3.0)](https://github.com/KnockOutEZ/wigolo) · [docs ufficiali](https://knockoutez.github.io/wigolo/docs/)
- [SearXNG (self‑host)](https://docs.searxng.org/) · [Scrapy](https://scrapy.org/) · [Playwright](https://playwright.dev/)

### Standard e specifiche

- [llms.txt (proposta)](https://llmstxt.org/) · [robots.txt (RFC 9309)](https://www.rfc-editor.org/rfc/rfc9309)
- [sitemap.xml (sitemaps.org)](https://www.sitemaps.org/)

### Risorse di apprendimento

- [HuggingFace Agents Course](https://huggingface.co/learn/agents-course/)
- [Anthropic: Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)
- [LangChain Retrieval concepts](https://python.langchain.com/docs/concepts/retrieval/)

### Cross‑reference interni al repo

- [Pipeline deep research nel wiki (Tavily/SerpApi/SearXNG)](../llm_wiki/docs/pipeline-ingest-e-ricerca.md) — `llm_wiki/`
- [Modalità ricerca chat nel wiki](../llm_wiki/docs/modalita-ricerca-chat.md) — `llm_wiki/`
- [Cornice teorica dell'input testuale](./come-leggono-i-documenti-gli-agenti.md) — `ai-io/`
- [Cornice teorica dell'output testuale](./come-scrivono-i-documenti-gli-agenti.md) — `ai-io/`
- [Cornice teorica della visione](./come-vedono-le-immagini-gli-agenti.md) — `ai-io/`
- [Cornice teorica della generazione visiva](./come-generano-immagini-e-video-gli-agenti.md) — `ai-io/`

---

<a name="note-termini"></a>

## Note ai termini tecnici

Le note che seguono spiegano, in forma discorsiva e per chi non ha familiarità con l'architettura di LLM e agenti AI, gli acronimi e i termini tecnici usati nel testo. Sono richiamate nel corpo del documento tramite marker e integrano il glossario (sez. 19) con spiegazioni più estese.

[^llm]: Large Language Model: modello di intelligenza artificiale addestrato su enormi quantità di testo per prevedere il token successivo. GPT‑5.6, Claude 5, Gemini 3, Llama 4, GLM‑5, DeepSeek V4 sono tutti LLM.

[^mcp]: Model Context Protocol: standard aperto introdotto da Anthropic (2024) che permette a un agente AI di invocare strumenti esterni (server MCP) come se fossero funzioni del proprio runtime. Ha reso standard l'integrazione di servizi come Tavily, Firecrawl, Context7 in qualsiasi agente.

[^rag]: Retrieval‑Augmented Generation: tecnica in cui, prima di rispondere, si recuperano da un archivio i pezzi di documento più pertinenti alla domanda e li si inseriscono nel prompt. Permette all'LLM di "consultare" una knowledge base invece di affidarsi solo alla memoria.

[^token]: Unità simbolica (sotto‑parola) prodotta dal tokenizer e consumata dall'LLM come fosse una "parola" del suo vocabolario interno. Paghi i servizi LLM "a token".

[^ssr]: Server‑Side Rendering: il server produce HTML completo, leggibile anche senza eseguire JavaScript. Tipico di siti tradizionali, blog, documentazione statica. Contrapposto a SPA.

[^spa]: Single‑Page Application: sito in cui il server invia solo uno scheletro HTML e un bundle JavaScript che, eseguito nel browser, popola la pagina. Esempi tipici: React, Vue, Svelte. Per leggerle serve un browser, non basta `curl`.

[^dom]: Document Object Model: rappresentazione ad albero di una pagina HTML che il browser costruisce e che il JavaScript può leggere e modificare. È la struttura viva della pagina.

[^runtime]: L'ambiente software che fa da tramite tra l'utente, il filesystem, il web e il modello. Claude Code, OpenCode, Cursor sono runtime diversi che espongono tool simili (`Read`, `Write`, `WebFetch`) con dettagli propri.

[^api]: Application Programming Interface: insieme di definizioni che permette a un programma di chiamare un altro. Qui, l'agente chiama via HTTP l'API di un servizio (Firecrawl, Tavily, ecc.) o di un server MCP locale.

[^cli]: Command‑Line Interface: programma che si usa da terminale testuale, digitando comandi, senza interfaccia grafica.

[^embeddings]: Vettori numerici (liste di centinaia o migliaia di numeri) che rappresentano il "significato" di un testo (o immagine). Testi simili nel significato hanno embeddings simili. Sono alla base della ricerca semantica.

[^semantic]: Ricerca semantica: trova documenti per significato, non per keyword esatta. Esempio: cerca "come mangiano le piante" e trova pagine che parlano di "fotosintesi clorofilliana".

[^keyword]: Ricerca per keyword: trova documenti che contengono letteralmente le parole della query. È il modello classico di Google/Bing.

[^pagerank]: PageRank: algoritmo storico di Google (1998) che ranka le pagine in base alla quantità e qualità dei link in entrata. È uno dei tanti segnali usati oggi.

[^proxy]: Server intermediario che inoltra richieste HTTP tra il client e il server finale. Nei crawl massivi si usano pool di proxy con IP rotanti per distribuire le richieste e non farsi banare.

[^headless]: "Headless" (senza testa) indica un browser eseguito senza mostrare interfaccia grafica, pilotabile via script. Es: Chromium headless via Playwright o Puppeteer. Fondamentale per leggere le SPA.

[^chromium]: Chromium è il motore open source alla base di Google Chrome, Microsoft Edge, Brave. Headless è lo standard de facto per il rendering automatico delle pagine web.

[^html]: HyperText Markup Language: il linguaggio di marcatura con cui sono scritte le pagine web. Definisce struttura (titoli, paragrafi, link, immagini) ma non l'aspetto (CSS) né l'interattività (JavaScript).

[^markdown]: Markdown: formato testuale leggero per scrivere documenti con titoli, liste, link, codice. È il formato "naturale" in cui gli LLM producono e consumano testo strutturato.

[^json]: JSON (JavaScript Object Notation): formato testuale per scambi di dati strutturati (oggetti, array, numeri, stringhe). È la "lingua" delle API moderne.

[^yaml]: YAML (YAML Ain't Markup Language): formato di configurazione testuale, più leggibile di JSON per file scritti a mano (config, frontmatter).

[^sse]: Server‑Sent Events: protocollo HTTP in cui il server "spinge" eventi al client senza che questo debba richiederli. Usato per streaming di risposte LLM.

[^websocket]: WebSocket: protocollo bidirezionale che mantiene una connessione TCP aperta tra client e server, permettendo comunicazioni in entrambe le direzioni in tempo reale.

[^sitemap]: File `sitemap.xml` che un sito espone per indicare ai motori di ricerca tutte le URL rilevanti da indicizzare.

[^robotstxt]: File `robots.txt` che un sito espone alla radice per indicare quali parti del sito sono lecitamente crawlable da parte di bot automatici. È una convenzione, non una legge, ma rispettarla è buona pratica.

[^ratelimit]: Rate limit: numero massimo di richieste che un server accetta da un client in un certo intervallo di tempo. Oltre la soglia, risponde con 429 Too Many Requests o bana l'IP.

[^llmstxt]: Standard emergente (2024): un file `llms.txt` alla radice di un sito che espone i contenuti principali in formato Markdown compatto, esplicitamente pensato per essere consumato da LLM e agenti.

[^prompt]: Testo (o insieme di input) che si dà a un modello per guidarne la generazione. Nel contesto di ricerca web, il prompt è tipicamente la domanda dell'utente + i contenuti recuperati.

[^reranking]: Reranking: fase in cui i risultati di una prima ricerca (veloce, magari keyword) vengono ri‑ordinati da un modello più accurato (un LLM o un cross‑encoder) in base alla reale pertinenza.

[^vector]: Vector database: database specializzato in memorizzare e cercare embeddings (vettori) per similarità. Esempi: Pinecone, Qdrant, Weaviate, Chroma, pgvector.

---

*Documento generato il 5 agosto 2026 come cornice teorica sul recupero di informazioni dal web per la cartella `ai-io/`.*
*Si rinvia ai compagni [`come-leggono-i-documenti-gli-agenti.md`](./come-leggono-i-documenti-gli-agenti.md),*
*[`come-scrivono-i-documenti-gli-agenti.md`](./come-scrivono-i-documenti-gli-agenti.md),*
*[`come-vedono-le-immagini-gli-agenti.md`](./come-vedono-le-immagini-gli-agenti.md)*
*e [`come-generano-immagini-e-video-gli-agenti.md`](./come-generano-immagini-e-video-gli-agenti.md)*
*per la trattazione delle altre dimensioni di I/O degli agenti AI.*
