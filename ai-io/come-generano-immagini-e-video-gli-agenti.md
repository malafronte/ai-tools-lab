# Come generano immagini e video gli agenti AI — diffusion, transformer autoregressivi e architetture ibride

> **Documento orizzontale** (compagno di [`come-leggono-i-documenti-gli-agenti.md`](./come-leggono-i-documenti-gli-agenti.md),
> [`come-scrivono-i-documenti-gli-agenti.md`](./come-scrivono-i-documenti-gli-agenti.md) e
> [`come-vedono-le-immagini-gli-agenti.md`](./come-vedono-le-immagini-gli-agenti.md)) sul problema dell'**output
> visivo generativo**: come fanno i modelli di AI a *creare* un'immagine o un
> video a partire da un prompt testuale? Qual è la differenza fra i transformer
> autoregressivi che generano token di testo (GPT, Claude, Gemini) e i modelli
> diffusion che generano pixel (Stable Diffusion, Flux, DALL‑E, Sora, Veo)?
> E perché il dibattito tecnico sull'una o l'altra architettura non è
> accademico: cambia radicalmente costo, latenza, qualità e il modo in cui un
> agente AI li invoca.

Piattaforma di riferimento: **Windows 11** · Stack: **Claude Code / OpenCode** · Provider: **Opencode Go (DeepSeek) + Zai (GLM)** · Runtime locale: **Ollama 0.32.4 + ComfyUI / Diffusers** · Hardware: **NVIDIA RTX 4060 Laptop 8 GB VRAM**

<a name="indice"></a>

1. [Il problema: generare pixel, non token](#il-problema)
2. [Due paradigmi a confronto: autoregressivo e diffusion](#due-paradigmi)
3. [Come genera testo un transformer autoregressivo (riferimento)](#autoregressivo)
4. [Perché l'autoregressivo puro non basta per le immagini](#perche-non-basta)
5. [Il paradigma diffusion: dal rumore all'immagine](#diffusion)
6. [Architettura di un sistema text‑to‑image](#architettura-t2i)
7. [Text encoder e conditioning: CLIP e T5](#text-encoder)
8. [Latent diffusion e VAE](#latent-diffusion)
9. [Denoiser: U‑Net vs DiT (Diffusion Transformer)](#denoiser)
10. [Scheduler e sampling: DDIM, Euler, Flow Matching](#scheduler)
11. [Tecniche di controllo: img2img, inpainting, ControlNet, IP‑Adapter](#controllo)
12. [Generazione video: dal frame alle temporal attention](#video)
13. [Modelli autoregressivi nativi per le immagini (VQ‑GAN, unified models)](#ar-immagini)
14. [Confronto tecnico diffusion vs autoregressivo](#confronto)
15. [Tabella riassuntiva per famiglia di modello](#tabella-famiglie)
16. [Tool cloud e locali](#tool)
17. [Come un agente AI invoca un modello generativo](#agente)
18. [Albero di decisione per l'agente](#albero-decisione)
19. [Cross-reference ai tool del repo](#cross-reference)
20. [Limiti noti e trasparenza metodologica](#limiti)
21. [Glossario](#glossario)
22. [Riferimenti](#riferimenti)

---

<a name="il-problema"></a>

## 1. Il problema: generare pixel, non token

I documenti precedenti di questa cartella hanno trattato l'LLM[^llm] come **motore di token di testo**:

- in **lettura** ([`come-leggono-i-documenti-gli-agenti.md`](./come-leggono-i-documenti-gli-agenti.md)) il ponte trasforma un file in token di testo (o patch visive per i VLM[^multimodale]);
- in **scrittura** ([`come-scrivono-i-documenti-gli-agenti.md`](./come-scrivono-i-documenti-gli-agenti.md)) il modello genera token di testo che un converter impacchetta in PDF/DOCX/EPUB;
- in **visione** ([`come-vedono-le-immagini-gli-agenti.md`](./come-vedono-le-immagini-gli-agenti.md)) il modello *consuma* immagini ma non le *produce*.

Manca all'appello una capacità che oggi sembra scontata ma che tecnologicamente è la più distante dal testo: **generare un'immagine o un video a partire da una descrizione**. DALL‑E, Midjourney, Stable Diffusion, Flux, Imagen, e per il video Sora, Veo, Kling, Runway, Wan, sono tutti esempi di questa famiglia. Il presente documento risponde alla domanda: come fanno, dentro la scatola nera?

> **L'idea chiave, spesso fraintesa.** Generare testo e generare immagini
> sono problemi con **natura matematica diversa**. Il testo è una sequenza
> discreta (un vocabolario finito di token, uno dopo l'altro); le immagini
> sono array continui di pixel (milioni di valori numerici fra 0 e 255).
> L'architettura che funziona bene per l'uno (il transformer autoregressivo,
> un token alla volta) è storicamente meno adatta all'altra, perché
> richiederebbe di generare milioni di "token visivi" in sequenza. Per le
> immagini si è imposta un'altra famiglia di architetture — i **modelli
> diffusion** — che lavorano in parallelo sull'intera griglia di pixel,
> ripulendola dal rumore per passi successivi.

### Perché questa distinzione conta per un agente AI

Un agente (Claude Code, OpenCode, Cursor) **non genera immagini nativamente**: il suo LLM produce solo testo. Quando l'utente chiede "genera un'immagine di…", l'agente deve:

1. **invocare un modello esterno** (via API cloud o modello locale su GPU[^gpu]);
2. **passare un prompt testuale** (spesso dopo riscrittura/arricchimento);
3. **ricevere un'immagine** in risposta (tipicamente PNG o JPEG via URL o base64);
4. **salvarla su disco** e riferirla nel flusso di lavoro.

La generazione di video è concettualmente identica ma con latenze, costi e complessità molto maggiori.

La scelta del modello, del provider e della tecnica (diffusion con quanti passi, autoregressivo, batch) **cambia radicalmente** il costo, la qualità e i tempi. Comprendere la differenza fra i paradigmi è quindi prerequisito per costruire workflow generativi sensati.

---

<a name="due-paradigmi"></a>

## 2. Due paradigmi a confronto: autoregressivo e diffusion

Esistono **due grandi famiglie** di architetture per la generazione di contenuti, più una terza via ibrida emergente.

```
┌──────────────────────────────────────────────────────────────────────┐
│                  GENERAZIONE DI CONTENUTO                              │
└───────────────────────────────────┬──────────────────────────────────┘
                                    │
          ┌─────────────────────────┼─────────────────────────┐
          ▼                         ▼                         ▼
   ┌──────────────┐         ┌──────────────┐         ┌──────────────┐
   │ AUTOREGRESSIVO│         │  DIFFUSION   │         │  IBRIDO /    │
   │              │         │              │         │  UNIFIED     │
   │ un token     │         │ rumore →     │         │              │
   │ alla volta,  │         │ denoising    │         │ testo AR +   │
   │ condizionato │         │ iterativo    │         │ immagini     │
   │ sui preced.  │         │ su tutto il  │         │ diffusion    │
   │              │         │ latent       │         │ nello stesso │
   │ (testo: GPT, │         │              │         │ modello      │
   │  Claude…)    │         │ (img: SD,    │         │              │
   │              │         │  Flux,       │         │ (Chameleon,  │
   │              │         │  DALL‑E)     │         │  Show-o,     │
   │              │         │              │         │  GPT-5.6 img) │
   └──────────────┘         └──────────────┘         └──────────────┘
```

| Paradigma | Cosa genera | Come | Esempi |
|---|---|---|---|
| **Autoregressivo** (AR) | Sequenze discrete (testo, codice, a volte "token visivi") | Un token alla volta, campionando dal vocabolario, condizionato su tutti i token già generati | GPT‑4, Claude, Gemini (testo); DALL‑E 1, Parti, CM3leon (immagini) |
| **Diffusion** | Array continui (pixel o latent) | Parte da rumore casuale e lo "denoisa" per N passi, aggiustando tutti i pixel contemporaneamente | Stable Diffusion, Flux, DALL‑E 2/3, Imagen, Midjourney, Sora, Veo |
| **Ibrido / unified** | Entrambi | Lo stesso modello fa testo autoregressivo e immagini (con modulo diffusion o token visivi) | Chameleon, Show‑o, Anole; GPT‑4o (image generation integrata); Gemini con Imagen |

Le sezioni 3–5 spiegano i primi due in dettaglio; la 13 torna sull'autoregressivo per immagini.

---

<a name="autoregressivo"></a>

## 3. Come genera testo un transformer autoregressivo (riferimento)

Per capire la generazione delle immagini per *differenza* conviene prima fissare come funziona il riferimento noto: un transformer[^transformer] autoregressivo[^autoregressivo] che genera testo.

### 3.1 Idea: predire il token successivo

Il modello è addestrato su un obiettivo semplice: dato un prefisso di testo, **predire il token[^token] successivo**. A inferenza, si parte dal prompt e si genera un token alla volta, aggiungendo ciascun token al prefisso e ripetendo.

```
Prompt: "Il cielo è"
  → modello: P("azzurro" | "Il cielo è") = 0.83
  → scelgo "azzurro"
Prefisso: "Il cielo è azzurro"
  → modello: P("," | "Il cielo è azzurro") = 0.45
  → scelgo ","
... e così via, un token alla volta
```

### 3.2 Meccanismo tecnico

| Componente | Ruolo |
|---|---|
| **Tokenizzazione** | Il testo viene spezzato in token (sotto‑parole) dal tokenizer |
| **Embedding** | Ogni token è rappresentato da un vettore |
| **Self‑attention** | Ogni token "guarda" tutti i precedenti per calcolare il contesto |
| **KV cache**[^kvcache] | Per non ricalcolare da zero l'attenzione a ogni passo, si cached le chiavi/valori dei token già processati |
| **Linear head + softmax** | L'ultimo layer assegna una probabilità a ogni token del vocabolario |
| **Sampling** | Si "sceglie" il prossimo token in base alla distribuzione (greedy, beam, o sampling con temperature[^temperature], top‑k, top‑p) |

### 3.3 Tre proprietà chiave (che il diffusion non condivide)

1. **Sequenziale per costruzione**: il token N+1 dipende da tutti gli precedenti. Non si possono generare due token in parallelo (se non con schema complessi tipo speculative decoding).
2. **Lunghezza variabile**: il modello decide quando fermarsi (token di EOS). Può generare 10 token o 10 000.
3. **Spazio discreto**: il vocabolario è finito (32 000 – 200 000 token), e ogni scelta è un'operazione di selezione, non di regressione continua.

Queste tre proprietà sono perfette per il **testo**. Per le immagini, sono un problema.

---

<a name="perche-non-basta"></a>

## 4. Perché l'autoregressivo puro non basta per le immagini

Un'immagine 1024×1024 RGB ha 1024 × 1024 × 3 = oltre 3 milioni di valori numerici. Generarli un "token visivo" alla volta significherebbe milioni di passi sequenziali, ciascuno con costo crescente per via della self‑attention sui token già prodotti. Anche riducendo drasticamente la risoluzione tramite tokenizzazione visiva[^vqgan], si arriva facilmente a migliaia di passi.

I problemi sono tre:

1. **Costo quadratico dell'attention**: se per generare un'immagine servono N passi autoregressivi e a ogni passo si calcola l'attenzione su tutti i token passati, il costo cresce come O(N²). Per N = 10 000 diventa proibitivo.
2. **Natura continua del pixel**: un pixel RGB è una terna di reali, non un simbolo. Trattarlo come vocabolario discreto significa perdere sfumature (il "rosso" ha infinite sfumature, non è un token).
3. **Coerenza globale**: in un testo, ogni token è relativamente indipendente dai successivi; in un'immagine, ogni pixel dipende da tutti gli altri *anche non ancora generati*. La natura "uno alla volta" dell'autoregressivo rende difficile mantenere coerenza fra zone lontane dell'immagine.

> ⚠️ **Precisazione.** Esistono modelli autoregressivi per immagini — DALL‑E
> 1 (2021), Parti, CM3leon, e più recentemente Chameleon e i modelli
> "unified" — che trattano le immagini come sequenze di token visivi
> discreti. Storicamente hanno perso il confronto qualitativo con la
> diffusion, ma stanno tornando di moda (sez. 13). Il punto qui è che
> l'autoregressivo puro *non è la scelta dominante* per le immagini, non
> che sia impossibile.

La famiglia che si è imposta è un'altra: i **modelli diffusion**.

---

<a name="diffusion"></a>

## 5. Il paradigma diffusion: dal rumore all'immagine

L'idea dei modelli diffusion (Denoising Diffusion Probabilistic Models, DDPM, 2020) è controintuita ma potente: invece di generare l'immagine direttamente, si parte da **puro rumore casuale** e lo si "ripulisce" per gradi fino a ottenere un'immagine coerente con il prompt.

### 5.1 I due processi

```
              FORWARD PROCESS (training only)
              ───────────────────────────────
   immagine   ─rumore──►  ─rumore──► ... ─rumore──►  PURO RUMORE
   pulita     t=0         t=0.3          t=0.9       t=1
                                                            ▲
                                                            │ si parte da qui
                                                            │ a generazione
              REVERSE PROCESS (generazione / inference)
              ─────────────────────────────────────────────
   PURO RUMORE  ─denoise─► ─denoise─► ... ─denoise─►  IMMAGINE
   t=1          t=0.9         t=0.6        t=0          PULITA
                 passo 1       passo 2      passo N
```

- **Forward process** (usato solo in addestramento): si prende un'immagine pulita e le si aggiunge rumore gaussiano per T passi, fino a ridurla a puro rumore. Si addestra il modello a *invertire* ogni singolo passo.
- **Reverse process** (usato a generazione): si parte da puro rumore e, in N passi successivi, si applica il modello di denoising[^denoising] per arrivare a un'immagine.

### 5.2 Perché funziona

Il modello impara, per ogni livello di rumore, a riconoscere "cosa c'è sotto il rumore" coerente con il prompt testuale. È lo stesso principio per cui l'occhio umano riconosce una faccia in una fotografia sfocata: il cervello "proietta" sul rumore una struttura plausibile. Nel caso della diffusion, questa proiezione è guidata dal **prompt testuale** (condizionamento) e dalla **struttura appresa** dal modello (le regole di come sono fatte le immagini reali).

### 5.3 Numero di passi e trade‑off

Aumentare il numero di passi (N) migliora la qualità ma allunga la latenza:

| Passi | Latenza tipica (GPU consumer) | Qualità |
|---|---|---|
| 4–8 (modello "distillato" tipo SDXL Turbo / Flux Schnell) | 0.2–0.5 s | Buona per anteprime |
| 20–30 (default SDXL / Flux) | 1–3 s | Ottima |
| 50–100 (massima qualità, vecchi SD 1.5) | 5–15 s | Leggermente migliore ma con rendimenti decrescenti |

> 💡 **Punto chiave.** A differenza dell'autoregressivo (dove ogni passo
> genera *un nuovo elemento*), nel diffusion **ogni passo aggiorna l'intero
> latent contemporaneamente**. Non si "aggiungono pixel", si *aggiustano
> tutti i pixel* verso una versione leggermente meno rumorosa. È per questo
> che 30 passi bastano per un'immagine completa, mentre l'autoregressivo
> avrebbe bisogno di migliaia di "passi‑token".

---

<a name="architettura-t2i"></a>

## 6. Architettura di un sistema text‑to‑image

Un sistema moderno text‑to‑image (Stable Diffusion, Flux, DALL‑E) **non è un solo modello**: è un pipeline di componenti specializzati.

```
┌─────────────────────────────────────────────────────────────────────┐
│                       TEXT‑TO‑IMAGE PIPELINE                          │
└─────────────────────────────────────────────────────────────────────┘

  PROMPT TESTUALE
  "un gatto samurai a inchiostro"
        │
        ▼
┌────────────────────┐
│  TEXT ENCODER      │  CLIP-L, CLIP-G, T5-XXL, ecc.
│  (testo → vettori) │  produce embedding del prompt
└─────────┬──────────┘
          │
          ▼
┌────────────────────┐     ┌──────────────────────┐
│  LATENT NOISE      │ ◄── │ rumore gaussiano     │
│  (tensor iniziale) │     │ casuale              │
└─────────┬──────────┘     └──────────────────────┘
          │
          ▼
┌──────────────────────────────────────────────────────────────┐
│  DENOISER  +  SCHEDULER  (loop per N passi)                   │
│                                                                │
│  ad ogni passo:                                                │
│    • il denoiser (U‑Net o DiT) guarda il latent + il prompt   │
│      e predice il rumore da rimuovere                          │
│    • lo scheduler decide quanto "denoizzare" in questo passo  │
│    • il latent viene aggiornato                                │
└─────────┬──────────────────────────────────────────────────────┘
          │  (latent "denoised")
          ▼
┌────────────────────┐
│  VAE DECODER       │  latent → pixel
└─────────┬──────────┘
          │
          ▼
     IMMAGINE PNG/JPG
```

| Componente | Cosa fa | Esempi |
|---|---|---|
| **Text encoder** | Traduce il prompt in vettori numerici che condizioneranno la generazione | CLIP‑L, CLIP‑G, OpenCLIP, T5‑XXL |
| **Latent space + VAE** | Riduce le dimensioni: invece di lavorare sui pixel, si lavora in uno spazio compresso | VAE SDXL, VAE Flux |
| **Denoiser** | Il modello vero e proprio: predice il rumore da togliere a ogni passo | U‑Net (SD 1.5, SDXL), DiT (SD3, Flux) |
| **Scheduler** | Decide la "ricetta" di denoising (quanto Rumore togliere a ogni passo) | DDIM, Euler a, DPM++ 2M, Flow Match |
| **CFG**[^cfg] | Classifier‑Free Guidance: bilancia fedeltà al prompt vs qualità visiva | CFG scale 4.5–7.5 tipico |

Le sezioni 7–10 entrano nel dettaglio di ciascun componente.

---

<a name="text-encoder"></a>

## 7. Text encoder e conditioning: CLIP e T5

Il **text encoder** è il ponte fra il prompt testuale e lo spazio visivo. Senza di esso il modello non saprebbe cosa generare.

### 7.1 CLIP: il pioniere

CLIP[^clip] (Contrastive Language‑Image Pre‑training, OpenAI 2021) è addestrato su 400 milioni di coppie (testo, immagine) con un obiettivo semplice: avvicinare nello spazio vettoriale la descrizione testuale di un'immagine all'immagine stessa. Risultato: CLIP produce vettori che "capiscono" la relazione fra parole e concetti visivi.

Stable Diffusion 1.x e SDXL usano varianti di CLIP (CLIP‑L, CLIP‑G, OpenCLIP ViT‑H).

### 7.2 T5: per prompt lunghi e complessi

T5[^t5] (Text‑to‑Text Transfer Transformer, Google 2019) è un LLM encoder‑decoder addestrato su compiti testuali. Usato come text encoder in modelli come Imagen, PixArt, SD3 e Flux, gestisce **prompt lunghi e dettagliati** meglio di CLIP (che si ferma a 77 token). Flux e SD3 usano T5‑XXL (4.7 miliardi di parametri) per consentire descrizioni molto dettagliate.

### 7.3 Cosa cambia per l'utente

| Encoder | Max token prompt | Punti di forza | Modelli tipici |
|---|---|---|---|
| CLIP‑L | 77 | Veloce, leggero | SD 1.5 |
| CLIP‑L + CLIP‑G | 77 | Più espressivo | SDXL |
| OpenCLIP ViT‑H | 77 | Buona qualità | SD 2.x |
| T5‑XXL | ~256–512 | Prompt lunghi, dettagli precisi | SD3, Flux, PixArt, Imagen |

> 💡 **Conseguenza pratica.** Un modello con solo CLIP "perde" tutto ciò che
> sta oltre i 77 token di prompt. Per prompt molto dettagliati (specifiche di
> layout, palette, stile, composizione) meglio modelli con T5. È uno dei
> motivi per cui Flux e SD3.5 seguono meglio prompt articolati rispetto a
> SDXL.

---

<a name="latent-diffusion"></a>

## 8. Latent diffusion e VAE

Lavorare direttamente sui pixel di un'immagine 1024×1024×3 sarebbe costoso. L'idea vincente di **Latent Diffusion** (Rombach et al., 2022 — la base di Stable Diffusion) è: comprimere l'immagine in uno **spazio latente**[^latent] molto più piccolo, fare lì la diffusion, e decomprimere alla fine.

### 8.1 Il ruolo del VAE

Il **VAE**[^vae] (Variational Autoencoder) è composto da due parti:

- **Encoder**: immagine → latent (compressione, tipicamente ×8 in ogni dimensione)
- **Decoder**: latent → immagine (decompressione)

Un'immagine 512×512×3 (786 432 valori) diventa un latent 64×64×4 (16 384 valori): **48× meno dati** da processare a ogni passo di diffusion.

### 8.2 Il vantaggio computazionale

Lavorare nel latent significa che il denoiser deve processare tensori piccoli. È il motivo per cui Stable Diffusion 1.5 girava già nel 2022 su GPU consumer con 8 GB di VRAM[^vram], mentre i modelli precedenti (DALL‑E 1, Imagen) richiedevano datacenter.

### 8.3 Limiti del VAE

- **Perdita informativa**: la compressione non è lossless; dettagli fini (testo piccolo, linee sottili) possono degradarsi.
- **Risoluzione nativa fissata**: il VAE di SDXL è ottimizzato per ~1024×1024; usare risoluzioni diverse richiede accorgimenti (tiling del VAE, multi‑diffusion).

---

<a name="denoiser"></a>

## 9. Denoiser: U‑Net vs DiT (Diffusion Transformer)

Il **denoiser** è il cuore del modello diffusion: è la rete neurale che, a ogni passo, guarda il latent e il prompt e predice il rumore da rimuovere. Storicamente era un **U‑Net**; oggi prevale il **DiT**.

### 9.1 U‑Net (Stable Diffusion 1.5, 2.x, SDXL)

L'architettura U‑Net[^unet] ha una forma a "U": l'immagine viene sottocampionata (downsampling) in strati successivi, processata a risoluzione più bassa, poi upsampled a risoluzione originale con connessioni "skip" che preservano i dettagli fini.

```
input ──┬── conv ──► [H×W]     ──down──► [H/2×W/2]  ──down──► [H/4×W/4]
        │                         │                       │
        │                       (bottleneck, maggiore
        │                        contesto semantico)
        │                         │                       │
output ◄─ ─ ─ ─ ─ ─ ─ skip ─ ─ ─┤◄──up──── ◄──up──── ────┘
```

Punti di forza: efficiente, ben compreso, milioni di checkpoint disponibili.
Limiti: l'inductive bias dell'U‑Net (la geometria a U) limita la scalabilità.

### 9.2 DiT — Diffusion Transformer (SD3, Flux, Sora, Veo)

L'idea del **DiT**[^dit] (Diffusion Transformer, Peebles & Xie, 2022) è sostituire l'U‑Net con un transformer puro, trattando le patch del latent come token (esattamente come fa un ViT per le immagini in input). Si scalano molto meglio con più parametri.

| Caratteristica | U‑Net | DiT |
|---|---|---|
| Architettura | Convoluzionale + attention | Transformer puro |
| Scalabilità | Limitata | Ottima (le performance migliorano con i parametri) |
| Patch / token | — | Patch del latent come token |
| Modelli | SD 1.5, SDXL, DALL‑E 2 | SD3, SD3.5, Flux, Sora, Veo, PixArt |

> 💡 **Perché conta.** Il passaggio da U‑Net a DiT (2022–2024) è paragonabile,
> per la generazione visiva, al passaggio da RNN/LSTM a transformer nel NLP
> (2017). Ha permesso la grande ondata di modelli del 2024 (Flux, SD3, Sora,
> Veo) con qualità e coerenza molto superiori.

---

<a name="scheduler"></a>

## 10. Scheduler e sampling: DDIM, Euler, Flow Matching

Lo **scheduler**[^scheduler] è l'algoritmo che decide, a ogni passo, **quanto rumore togliere e in che modo**. Cambiare scheduler può cambiare drammaticamente qualità e tempi.

### 10.1 Famiglie principali

| Famiglia | Idea | Esempi | Quando usarlo |
|---|---|---|---|
| **DDIM**[^ddim] | Solver deterministico derivato dalla teoria | DDIM | Compatibilità storica,Editing |
| **Euler / Euler a** | Integrazione numerica semplice, veloce | Euler a, Euler ancestral | Default per molti casi, ottimo rapporto qualità/tempo |
| **DPM family** | Solver di ordine superiore, ottimizzati | DPM++ 2M Karras, DPM++ SDE Karras | Massima qualità con pochi passi (20–30) |
| **UniPC** | Solver unificato | UniPC | Veloce, ottimo per 15–25 passi |
| **Flow Matching / Rectified Flow**[^flowmatching] | Paradigma nuovo (2022–2023), risolve ODE di flusso | Flow Match (default Flux, SD3) | Modelli addestrati con flow matching (Flux, SD3.5) |

### 10.2 Il nuovo trend: Flow Matching

I modelli più recenti (Flux di Black Forest Labs, SD3, SD3.5) non sono più addestrati con la classica "noises schedule" del DDPM, ma con **Flow Matching** (o *Rectified Flow*). L'idea è addestrare il modello a seguire un flusso che porta, in linea retta, dal rumore all'immagine, invece che per piccoli passi probabilistici. Risultato:

- **meno passi** necessari a parità di qualità (8–20 invece di 30–50);
- **determinismo** maggiore se si fissa il seed;
- **migliore interpolazione** fra due prompt.

> ⚠️ **Avvertenza.** Uno scheduler progettato per DDPM (es. DPM++ 2M) non
> funziona bene su un modello addestrato con Flow Matching, e viceversa.
> ComfyUI e Diffusers scelgono automaticamente lo scheduler corretto in base
> al checkpoint[^checkpoint], ma se lo si cambia manualmente ci si può
> trovare di fronte a immagini grigie o rumorose senza motivo apparente.

---

<a name="controllo"></a>

## 11. Tecniche di controllo: img2img, inpainting, ControlNet, IP‑Adapter

Generare un'immagine da zero (text‑to‑image) è solo l'inizio. In molti workflow l'utente vuole **controllare** la generazione: partire da un'immagine esistente, preservare una struttura, usare uno stile di riferimento, riempire una zona specifica.

### 11.1 Tecniche principali

| Tecnica | Cosa fa | Esempio d'uso |
|---|---|---|
| **Text‑to‑image** (t2i) | Genera da un prompt | "un gatto samurai" |
| **Image‑to‑image** (img2img) | Parte da un'immagine + un prompt, la "riscrive" | Trasformare uno schizzo in un render |
| **Inpainting**[^inpainting] | Ricalcola solo una zona (maschera) di un'immagine | Sostituire il cielo, rimuovere un oggetto |
| **Outpainting** | Estende l'immagine oltre i bordi | Ampliare un paesaggio |
| **ControlNet**[^controlnet] | Condiziona la generazione su una mappa strutturale (contorni, profondità, posa) | Mantenere la posa di una persona |
| **IP‑Adapter** | Condiziona su un'immagine di riferimento (stile, soggetto) | Generare varianti dello stesso personaggio |
| **LoRA**[^lora] | Micro‑modelli aggiuntivi che specializzano il modello base | Stile di un artista, personaggio specifico |

### 11.2 ControlNet in breve

ControlNet (Zhang et al., 2023) è una rete "gemella" al denoiser principale che prende in input una mappa strutturale (es. i contorni di Canny, una mappa di profondità Depth, una stima della posa OpenPose) e **guida** la generazione perché rispetti quella struttura. È lo strumento chiave per workflow professionali: design, advertising, generazione di UI con layout definito.

### 11.3 LoRA: personalizzare a basso costo

Un **LoRA** (Low‑Rank Adaptation) è una piccola "patch" di pesi (tipicamente 10–500 MB) che si somma al modello base per specializzarlo su un soggetto, uno stile o un concetto. Si addestra con poche immagini (10–30) in pochi minuti su GPU consumer. È il meccanismo che ha reso Stable Diffusion così popolare per comunità e creator.

---

<a name="video"></a>

## 12. Generazione video: dal frame alle temporal attention

La generazione video è, concettualmente, una **estensione temporale** della diffusion su immagini: invece di generare un singolo latent 2D, si genera un latent 3D (spazio + tempo). Le sfide sono però molto più dure.

### 12.1 Tre approcci architetturali

| Approccio | Idea | Esempi |
|---|---|---|
| **Frame‑by‑frame** (concatenazione) | Si genera il primo frame t2i, poi si fa image‑to‑video sui successivi, mantenendo coerenza | Stable Video Diffusion, Pika |
| **Latent video diffusion** (3D) | Il latent ha dimensione (T, H, W, C) e il denoiser ha anche temporal attention | Sora, Veo, Kling, HunyuanVideo, CogVideoX, Wan |
| **Autoregressivo a frame** | Si generano i frame uno dopo l'altro come token (raro per video lungo) | Alcuni modelli di ricerca |

### 12.2 Il ruolo della temporal attention

Per mantenere **coerenza temporale** (un oggetto che si muove resta lo stesso, una persona vestita di rosso non diventa blu nel frame successivo) il DiT estende la self‑attention con **temporal attention**: i token della stessa posizione spaziale nei vari frame si "parlano" lungo l'asse tempo. Senza questo meccanismo il video sfarfalla (flickering) e perde consistenza.

### 12.3 Parametri tipici

| Parametro | Range tipico (agosto 2026) | Note |
|---|---|---|
| **Risoluzione** | 480p, 720p, raramente 1080p | La VRAM cresce col quadrato della risoluzione |
| **Durata** | 5–10 secondi (modelli locali), fino a 60+ (Sora/Veo) | Detta dal numero di frame totali |
| **FPS**[^fps] | 24 (cinema), 30, fino a 60 | Più FPS = più frame = più costo |
| **Passi di diffusion** | 20–50 per clip | Alcuni modelli distillati arrivano a 4–8 |
| **VRAM richiesta** | 12 GB (LTX‑Video) – 80 GB (HunyuanVideo non quantizzato) | Versioni quantizzate (GGUF, NF4) riducono drasticamente |

### 12.4 Modelli text‑to‑video rilevanti (agosto 2026)

| Modello | Origine | Tipo | Punti di forza |
|---|---|---|---|
| **Sora / Sora 2** | OpenAI | Cloud | Coerenza temporale, simulazione fisica |
| **Veo 3 / Veo 3.1** | Google | Cloud | Qualità cinematografica, audio nativo in Veo 3 |
| **Kling 1.5 / 2.0** | Kuaishou | Cloud | Lunga durata, iperrealismo |
| **Runway Gen‑3 / Gen‑4** | Runway | Cloud | Controllo camera, editing |
| **Pika 2.0** | Pika Labs | Cloud | Effetti, warp selettivo |
| **Hailuo (MiniMax)** | MiniMax | Cloud | Buona coerenza, motion dinamico |
| **Luma Ray 2** | Luma AI | Cloud | Realismo, controllo motion |
| **Seedance** | ByteDance | Cloud | Qualità alta, dancing/motion |
| **HunyuanVideo** | Tencent | Open weights 13B | Primo T2V open di qualità, VRAM pesante |
| **CogVideoX** | Zhipu/Tsinghua | Open weights | Versione 5B/30B, multi‑task |
| **Wan 2.1 / 2.2** | Alibaba | Open weights | 1.3B/14B, ottima qualità, supporto audio |
| **LTX‑Video** | Lightricks | Open weights | Veloce, leggero (gira anche su 8 GB) |
| **Mochi‑1** | Genmo | Open weights | Asimmetrico, open, buon motion |
| **AnimateDiff** | community | Modulo per SD | Anima checkpoint SD1.5/SDXL esistenti |

### 12.5 Audio nel video

Il nuovo fronte (2025–2026) è l'**audio nativo**: Veo 3 genera audio sincronizzato (effetti, dialoghi), Wan 2.2 ha modulo audio. Storicamente l'audio veniva aggiunto in post‑produzione con TTS (come nella skill [`excalimate-narrated-video`](../ai-diagrams/excalimate/skills/excalimate-narrated-video/)) o con generatori di effetti sonori.

---

<a name="ar-immagini"></a>

## 13. Modelli autoregressivi nativi per le immagini (VQ‑GAN, unified models)

Nonostante il dominio diffusion, l'autoregressivo per immagini **non è morto**. Merita una trattazione perché sta tornando di moda.

### 13.1 VQ‑GAN / VQ‑VAE: tokenizzare le immagini

Per usare l'autoregressivo sulle immagini serve prima una **tokenizzazione visiva**[^vqgan]: una rete (VQ‑VAE, VQ‑GAN) che comprime un'immagine in una griglia di "token visivi" discreti, ognuno dei quali rappresenta una tessera (es. 16×16 pixel). L'immagine diventa così una sequenza di ID di token (come parole in un testo), e si può generare con un transformer autoregressivo standard.

### 13.2 I pionieri (2021–2023)

- **DALL‑E 1** (OpenAI, 2021): autoregressivo su token VQ‑GAN, poi raffinato con CLIP reranking.
- **Parti** (Google, 2022): autoregressivo gerarchico (da grosso a fino).
- **CM3leon** (Meta, 2023): autoregressivo multi‑modale.

Questi modelli hanno stabilito la fattibilità tecnica ma perso il confronto qualitativo con la diffusion (DALL‑E 2, 2022, è diffusion).

### 13.3 Il ritorno: modelli "unified" (2024–2026)

L'idea nuova è il modello **unified**: un unico transformer che gestisce sia token di testo sia token visivi, autoregressivo per entrambi. Vantaggi:

- **architettura unica** per input e output multi‑modali;
- **streaming** (l'immagine si "srotola" mentre viene generata);
- **ragionamento** sulle immagini sfruttando le capacità logiche del LLM.

Esempi: **Chameleon** (Meta), **Show‑o** (Show Lab), **Anole**, e parzialmente **Gemini 3** e **GPT‑5.6** (che integrano generazione di immagini nel modello, sebbene con dettagli tecnici non del tutto pubblichi).

> ⚠️ **Cosa non è del tutto chiaro (agosto 2026).** La natura esatta di
> sistemi come GPT‑5.6 image generation non è del tutto pubblica: alcuni
> indizi suggeriscono un approccio autoregressivo su token visivi, altri un
> modulo diffusion integrato. Per l'utente finale conta poco; per chi
> confronta architetture, sì.

---

<a name="confronto"></a>

## 14. Confronto tecnico diffusion vs autoregressivo

Questa sezione è il cuore del dibattito tecnico. La tabella riassume le differenze per chi deve scegliere un modello o comprendere i trade‑off.

| Dimensione | Autoregressivo (testo, GPT‑style) | Diffusion (immagini, SD/Flux) | Autoregressivo per immagini (VQ‑GAN) |
|---|---|---|---|
| **Spazio di output** | Discreto (vocabolario finito) | Continuo (latent reale) | Discreto (codici visivi) |
| **Lunghezza output** | Variabile (token di stop) | Fissa (risoluzione del latent) | Fissa (grid di token visivi) |
| **Modalità di generazione** | Un token alla volta, sequenziale | Tutto il latent aggiornato a ogni passo | Un token visivo alla volta, sequenziale |
| **Numero di passi** | = lunghezza sequenza (centinaia/migliaia) | 4–50 (configurabile) | = numero di token visivi (migliaia) |
| **Costo per passo** | Cresce con la KV cache | Costante (o quasi) | Cresce con la sequenza |
| **Parallelismo** | Basso (sequenziale per natura) | Alto (TUTTI i pixel aggiornati insieme) | Basso |
| **Coerenza globale** | Media (dipende dal contesto) | Alta (il modello vede sempre tutto) | Media |
| **Controllo fine** | Tramite prompt, system message | Tramite prompt, CFG, ControlNet, LoRA | Tramite prompt, mask |
| **Determinismo** | Alto con greedy/beam, medio con sampling | Alto a seed fissato,_CFG fissato | Come AR testo |
| **Addestramento** | Next‑token prediction | Denoising (rumore → pulito) | Next‑visual‑token prediction |
| **Inference latency** | Lineare nella lunghezza | Sub‑lineare (numero passi fisso) | Quadratica nella lunghezza |
| **Storicità** | Standard per testo dal 2018 | Standard per immagini dal 2022 | Minoritario per immagini |

### 14.1 Il punto chiave: il parallelismo

Il vantaggio più profondo della diffusion sull'autoregressivo (per le immagini) è il **parallelismo**: a ogni passo, **tutti** i pixel vengono aggiornati simultaneamente, quindi la GPU lavora sempre "a pieno ritmo". Nell'autoregressivo, ogni passo produce solo un token (o uno scarsissimo gruppo) e tutto il resto del modello è "in attesa".

È per questo che 30 passi di diffusion bastano per un'immagine completa, mentre l'autoregressivo avrebbe bisogno di migliaia di passi‑token per coprire la stessa quantità di informazione.

### 14.2 Quando vince l'uno o l'altro

| Scenario | Paradigma vincente | Perché |
|---|---|---|
| Generazione di testo | AR | Lo spazio discreto è naturale per le parole; la lunghezza variabile è essenziale |
| Generazione di immagini | Diffusion | Spazio continuo, coerenza globale, parallelismo |
| Generazione di video | Diffusion (con temporal attention) | Stesso motivo + coerenza temporale |
| Immagini "ragionate" (es. con testo dentro) | AR unified (trend emergente) | Sfrutta la capacità logica del LLM |
| Massima qualità visiva | Diffusion | Storicamente superiore, gap ancora presente |
| Streaming / interattività | AR | Output incrementale fin dal primo token |

---

<a name="tabella-famiglie"></a>

## 15. Tabella riassuntiva per famiglia di modello

| Famiglia | Paradigma | Esempi (agosto 2026) | Open weights? |
|---|---|---|---|
| **LLM testuali** | AR | GPT‑5.6, Claude 5, Gemini 3, DeepSeek V4, GLM‑5, Llama 4, Qwen 3.5/3.6 | Alcuni sì (Llama, Qwen, DeepSeek, GLM, gpt‑oss) |
| **VLM** | AR (vision via ViT) | GPT‑4o vision, Claude vision, Gemini vision, Qwen‑VL, Llama 3.2 V | Alcuni sì |
| **Text‑to‑image diffusion (U‑Net)** | Diffusion | SD 1.5, SD 2.1, SDXL, DALL‑E 2 | Sì (SD, SDXL) |
| **Text‑to‑image diffusion (DiT)** | Diffusion | SD3, SD3.5, Flux.1 (dev/schnell/pro), PixArt, GPT Image 2, DALL‑E 3, Imagen 4 / Gemini 3 Pro Image, Midjourney v7 | Alcuni sì (SD3.5, Flux dev/schnell) |
| **Text‑to‑video diffusion** | Diffusion + temporal | Sora, Veo, Kling, Runway, HunyuanVideo, CogVideoX, Wan, LTX‑Video, Mochi | Alcuni sì (HunyuanVideo, CogVideoX, Wan, LTX, Mochi) |
| **Image AR (VQ‑GAN based)** | AR | DALL‑E 1, Parti, CM3leon (storici) | Raramente |
| **Unified multi‑modal** | AR (+ modulo diffusion) | Chameleon, Show‑o, Anole, GPT‑5.6 img, Gemini 3 + Imagen | Raramente |
| **Audio / music diffusion** | Diffusion (spettrogramma) | Stable Audio, MusicGen (AR), ElevenLabs | Alcuni sì |

---

<a name="tool"></a>

## 16. Tool cloud e locali

### 16.1 Servizi cloud (per uso via API)

| Servizio | Cosa offre | Modello tipico |
|---|---|---|
| **OpenAI API** | text‑to‑image, image edit | GPT‑4o image, DALL‑E 3 |
| **Google Vertex / AI Studio** | text‑to‑image, text‑to‑video | Gemini 3 Pro Image, Imagen 4, Veo 3 / 3.1 |
| **Anthropic** | (non offre image generation nativa) | — |
| **Replicate** | qualsiasi modello open, via API unificata | Flux, SDXL, HunyuanVideo, Wan, ecc. |
| **fal.ai** | inferenza ultra‑veloce | Flux, SDXL, video models |
| **Together AI** | image + video | Flux, Kolors |
| **Stability AI API** | famiglia Stable | SD3.5, SVD |
| **Midjourney** | image via Discord / web | Midjourney v7 |
| **Ideogram** | text‑rendering eccellente | Ideogram 2.0 |
| **Recraft** | design‑oriented, vettoriale | Recraft v3 |
| **RunwayML** | video editing + generation | Gen‑3/Gen‑4 |
| **Pika** | video | Pika 2.0 |
| **Luma** | video | Ray 2 |
| **Kling** (web) | video | Kling 2.0 |

### 16.2 Tool locali per image generation

| Tool | Tipo | Punti di forza | Documentazione |
|---|---|---|---|
| **ComfyUI** | UI nodale + runtime | Massimo controllo, workflow esportabili, supporto di tutto | comfyui.org |
| **AUTOMATIC1111 (A1111)** | Web UI classica | Semplice, milioni di estensioni | github.com/AUTOMATIC1111/stable-diffusion-webui |
| **Forge** | Fork A1111 | Più veloce, meno VRAM | github.com/lllyasviel/stable-diffusion-webui-forge |
| **Fooocus** | UI semplificata | Semplice come Midjourney, ottimi default | github.com/lllyasviel/Fooocus |
| **InvokeAI** | UI pro | Workflow artistico, buona UX | invoke.ai |
| **SwarmUI** | UI modulare | Backend ComfyUI, UI più classica | github.com/mcmonkeyprojects/SwarmUI |
| **Diffusers** | Libreria Python | API pulita, pipeline HF | github.com/huggingface/diffusers |

### 16.3 Quantizzazione per VRAM limitata

Su GPU consumer con 8 GB di VRAM (come il setup di riferimento) si usano versioni **quantizzate** dei modelli:

| Formato | Cosa è | Quando usarlo |
|---|---|---|
| **FP16 / BF16**[^fp16] | Half precision, default | Massima qualità, VRAM ~×2 base |
| **FP8 (GPTQ)** | 8‑bit | ~×2 risparmio vs FP16 |
| **NF4**[^nf4] | 4‑bit NormalFloat (bitsandbytes) | SD3.5 / Flux girano su 8–12 GB |
| **GGUF**[^gguf] | Formato llm.cpp esteso a diffusion | Flux GGUF, buona qualità anche su CPU |

### 16.4 Tool locali per video

| Tool | Cosa | Note |
|---|---|---|
| **ComfyUI** | Workflow video (HunyuanVideo, Wan, LTX, Mochi) | Setup di riferimento per video open |
| **Diffusers** | Pipeline text‑to‑video | Semplice, meno flessibile |
| **Wan2GP** | Wrapper GPU‑poor per Wan | Per chi ha meno di 16 GB VRAM |

---

<a name="agente"></a>

## 17. Come un agente AI invoca un modello generativo

Per un agente come OpenCode o Claude Code, la generazione visiva è sempre **una chiamata esterna**. Le tre vie principali.

### 17.1 Via API cloud

```bash
# Esempio: text‑to‑image con OpenAI (GPT Image 2)
curl https://api.openai.com/v1/images/generations \
  -H "Authorization: Bearer $OPENAI_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "gpt-image-2",
    "prompt": "un gatto samurai a inchiostro, stile giapponese",
    "n": 1,
    "size": "1024x1024"
  }'
```

L'agente:

1. costruisce il prompt (spesso riscritto/espanso);
2. invia la richiesta HTTP[^api];
3. riceve un URL o un base64;
4. salva l'immagine su disco (`curl -o out.png $URL` o decodifica base64).

### 17.2 Via modello locale (ComfyUI API)

ComfyUI espone una API HTTP locale (default `http://127.0.0.1:8188`). L'agente può:

1. caricare un workflow `.json` (esportato dalla UI);
2. riempire i parametri (prompt, seed, passi);
3. fare `POST /prompt` per accodare la generazione;
4. polling su `/history/{id}` per ottenere il nome del file generato;
5. scaricarlo da `/view?filename=...`.

### 17.3 Via Diffusers (Python inline)

Per un controllo programmatico diretto, l'agente può generare ed eseguire uno script Python:

```python
from diffusers import FluxPipeline
import torch

pipe = FluxPipeline.from_pretrained("black-forest-labs/FLUX.1-dev", torch_dtype=torch.bfloat16)
pipe.to("cuda")
img = pipe("un gatto samurai a inchiostro", num_inference_steps=28, guidance_scale=3.5).images[0]
img.save("gatto.png")
```

### 17.4 Considerazioni pratiche per l'agente

- **Latenza**: una generazione locale può richiedere da 1 a 60 secondi a seconda del modello e della GPU. L'agente deve gestire questa attesa senza timeout.
- **Costo**: API cloud tariffano per immagine/video ($0.02–$0.20/image, $0.50–$5/secondo di video). Per volumi alti il locale vince.
- **Determinismo**: fissare il seed per output riproducibili, importante per testing e regression.
- **Privacy**: i prompt inviati a un cloud lasciano il disco. Per contenuti sensibili preferire il locale.

---

<a name="albero-decisione"></a>

## 18. Albero di decisione per l'agente

Quando l'utente chiede "genera un'immagine / un video", questo è l'albero decisionale raccomandato.

```
                ┌── serve un'immagine "tecnica" (diagramma, schema, mockup)? ── SI ──→
                │       strumenti strutturati (draw.io, Excalidraw, Excalimate)
                │       — vedi ai-diagrams/ — NON modelli generativi
                │
                │── serve un'immagine "creativa" (foto, illustrazione, render)?
                │     │
                │     ├── qualità massima, niente vincolo di costo ── SI ──→ API cloud
                │     │       (DALL‑E 3, Imagen, Midjourney, Flux Pro)
                │     │
                │     ├── privacy / riproducibilità / costo zero ── SI ──→ modello locale
                │     │       (Flux dev NF4 / SDXL su ComfyUI)
                │     │
                │     └── prompt molto dettagliato (>77 token) ── SI ──→ modello con T5
                │               (Flux, SD3.5)
                │
   OUTPUT ──────┤
                │── serve un video?
                │     │
                │     ├── qualità cinema, budget ── SI ──→ Sora / Veo / Kling (cloud)
                │     ├── sperimentazione locale ── SI ──→ Wan 2.2 GGUF / LTX‑Video
                │     └── animazione di un diagramma esistente ── SI ──→ Excalimate
                │               (skill locale, AI‑safe, no diffusion video)
                │
                │── serve "ragionamento" sull'immagine (testo dentro, logica)?
                │     → modello unified / GPT‑4o image gen
                │
                └── serve audio per il video?
                      → TTS locale (VoiceBox/Chatterbox) — skill excalimate-narrated-video
```

### Regole pratiche

1. **Distinguere "tecnico" da "creativo".** Per diagrammi, architetture, mockup di UI, **preferire strumenti strutturati** (draw.io, Excalidraw, Excalimate) ai modelli generativi: sono deterministici, editabili, accessibili. La generazione AI è per contenuti naturali o artistici.
2. **Privilegiare il locale quando il contenuto è sensibile** o quando serve riproducibilità rigorosa (seed fissato).
3. **Per i prompt lunghi**, scegliere modelli con T5 (Flux, SD3.5) invece dei soli CLIP (SDXL).
4. **Dichiarare sempre i limiti.** Le immagini generate possono contenere errori anatomici, testo illeggibile, bias di rappresentazione. Per uso professionale (advertising, editoria) sempre post‑revisione umana.
5. **Per il video, valutare durata e VRAM.** Su 8 GB di VRAM, i modelli praticabili sono LTX‑Video (veloce), Wan 2.2 GGUF (qualità), Mochi‑1 quantizzato. Senza quantizzazione, quasi tutti richiedono 24+ GB.
6. **Fissare il seed.** Per test di regressione e confronti A/B, sempre.

---

<a name="cross-reference"></a>

## 19. Cross-reference ai tool del repo

Questo documento è la cornice teorica sulla **generazione visiva**. Le guide operative e gli strumenti strutturati sono nelle altre cartelle:

| Topic | Documento |
|---|---|
| Documento compagno sull'**input testuale** | [`come-leggono-i-documenti-gli-agenti.md`](./come-leggono-i-documenti-gli-agenti.md) |
| Documento compagno sull'**output testuale** | [`come-scrivono-i-documenti-gli-agenti.md`](./come-scrivono-i-documenti-gli-agenti.md) |
| Documento compagno sulla **visione** (consumo di immagini) | [`come-vedono-le-immagini-gli-agenti.md`](./come-vedono-le-immagini-gli-agenti.md) |
| Diagrammi strutturati con draw.io (alternativa deterministica) | [`ai-diagrams/drawio/README.md`](../ai-diagrams/drawio/README.md) |
| Diagrammi Excalidraw (manuale + AI assist) | [`ai-diagrams/excalidraw/README.md`](../ai-diagrams/excalidraw/README.md) |
| Excalimate (animazioni, presentazioni, export MP4) | [`ai-diagrams/excalimate/README.md`](../ai-diagrams/excalimate/README.md) |
| Pipeline video narrato (TTS + ffmpeg) | [`ai-diagrams/excalimate/skills/excalimate-narrated-video/README.md`](../ai-diagrams/excalimate/skills/excalimate-narrated-video/README.md) |
| Skill locali per animazioni | skill `animated-presentations`, `animation-patterns`, `architecture-diagrams` |
| Skill di generazione multipla varianti UI | skill `gstack-design-shotgun` |

---

<a name="limiti"></a>

## 20. Limiti noti e trasparenza metodologica

- **Natura divulgativa del documento**: le spiegazioni su diffusion, scheduler e architetture sono **semplificate** per accessibilità. La teoria completa (SDE, ODE, ELBO, score matching) richiede background matematico; si rinvia ai paper (sez. 22).
- **Nessun benchmark diretto in questo laboratorio** sui modelli citati: il repo documenta principalmente parsing, OCR e visione. I dettagli su Flux, Sora, Veo, Kling, ecc. sono **conoscenza generale** aggiornata ad agosto 2026.
- **Evoluzione rapidissima**: i modelli di image/video generation migliorano mensilmente. Le indicazioni qui ("Flux meglio di SDXL", "Sora leader in coerenza") sono una fotografia temporanea e potranno cambiare.
- **Dettagli non pubblici**: la natura esatta dei modelli closed (Sora 2, Veo 3.1, GPT‑5.6 image gen) non è del tutto nota. Le descrizioni si basano su paper when disponibili (es. Sora technical report) e osservazioni empiriche.
- **Hardware di riferimento**: il setup (RTX 4060 Laptop 8 GB VRAM) **non è sufficiente** per la maggior parte dei modelli video allo stato nativo. Le indicazioni su cosa "gira in locale" presuppongono quantizzazione (NF4/GGUF) e accorgimenti (tiling del VAE, offload CPU).
- **Bias e rappresentazione**: i modelli generativi riflettono i dataset di addestramento. Possono stereotipare genere, etnia, età. Per contenuti pubblici sempre pre‑revisione.
- **Questioni di diritto d'autore**: molti modelli sono addestrati su corpora con contenuti protetti; lo status legale delle immagini generate è variabile per giurisdizione. Non affrontato in profondità qui.
- **Non determinismo**: anche a seed fissato, versioni diverse di un modello o di un runtime possono dare risultati leggermente diversi.

---

<a name="glossario"></a>

## 21. Glossario

| Termine | Definizione |
|---|---|
| **LLM** | Large Language Model — modello che consuma token di testo e ne genera altri (autoregressivo) |
| **AR** | Autoregressivo: genera un elemento alla volta, condizionato sui precedenti |
| **Diffusion** | Famiglia di modelli che parte da rumore e lo "denoisa" per passi fino all'output |
| **Latent** | Spazio compresso in cui avviene la diffusion (pratica del latent diffusion) |
| **VAE** | Variational Autoencoder — encoder/decoder che mappa immagine ↔ latent |
| **U‑Net** | Architettura convoluzionale a "U" storicamente usata come denoiser |
| **DiT** | Diffusion Transformer — denoiser basato su transformer puro (scalabile) |
| **Patch** | Quadratino di pixel (o di latent) trattato come token dal transformer |
| **Scheduler** | Algoritmo che decide quanto rumore togliere a ogni passo di diffusion |
| **CFG** | Classifier‑Free Guidance — bilancia fedeltà al prompt e qualità |
| **Denoising** | Processo di rimozione del rumore; ogni passo del diffusion è un passo di denoising |
| **Flow Matching** | Paradigma di addestramento che apprende un flusso continuo rumore→immagine |
| **Text encoder** | Componente che traduce il prompt in vettori (CLIP, T5) |
| **ControlNet** | Rete gemella che condiziona la generazione su una mappa strutturale |
| **LoRA** | Low‑Rank Adaptation — piccola patch di pesi che specializza il modello base |
| **Inpainting** | Ricalcolo di una zona mascherata di un'immagine |
| **VQ‑GAN / VQ‑VAE** | Tokenizzatore visivo: trasforma un'immagine in una griglia di codici discreti |
| **Token visivo** | Codice discreto che rappresenta una tessera di immagine (per modelli AR su immagini) |
| **Unified model** | Modello singolo che gestisce testo + immagini (AR o misto AR/diffusion) |
| **FPS** | Frames Per Second — numero di fotogrammi al secondo di un video |
| **Temporal attention** | Self‑attention lungo l'asse tempo, per coerenza frame‑to‑frame |
| **GGUF / NF4 / FP8** | Formati di quantizzazione per ridurre VRAM |
| **VRAM** | Video RAM — memoria della GPU, vincola quale modello si può caricare |
| **Seed** | Numero che inizializza il generatore di rumore; fissato = output riproducibile |

---

<a name="riferimenti"></a>

## 22. Riferimenti

### Paper fondazionali

- Vaswani et al., *Attention Is All You Need* (Transformer, 2017)
- Ho et al., *Denoising Diffusion Probabilistic Models* (DDPM, 2020)
- Song et al., *Denoising Diffusion Implicit Models* (DDIM, 2020)
- Rombach et al., *High‑Resolution Image Synthesis with Latent Diffusion Models* (Stable Diffusion, 2022)
- Ramesh et al., *Zero‑Shot Text‑to‑Image Generation* (DALL‑E 1, 2021); Ramesh et al., *Hierarchical Text‑Conditional Image Generation with CLIP Latents* (DALL‑E 2, 2022)
- Saharia et al., *Photorealistic Text‑to‑Image Diffusion Models with Deep Language Understanding* (Imagen, 2022)
- Peebles & Xie, *Scalable Diffusion Models with Transformers* (DiT, 2022)
- Lipman et al., *Flow Matching for Generative Modeling* (2022); Liu et al., *Rectified Flow* (2022)
- Zhang & Agrawala, *Adding Conditional Control to Text‑to‑Image Diffusion Models* (ControlNet, 2023)
- Hu et al., *LoRA: Low‑Rank Adaptation of Large Language Models* (2021)
- Esser et al., *Scaling Rectified Flow Transformers for High‑Fidelity Image/Video Synthesis* (SD3 technical report, 2024)
- Brooks et al., *Sora technical report* (OpenAI, 2024)

### Modelli e progetti (open weights salvo dove diversamente indicato)

- [Stable Diffusion (Stability AI)](https://stability.ai/) · [SDXL](https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0) · [SD3.5](https://huggingface.co/stabilityai/stable-diffusion-3.5-large)
- [Flux (Black Forest Labs)](https://blackforestlabs.ai/) — [dev/schnell su HF](https://huggingface.co/black-forest-labs)
- [HunyuanVideo (Tencent)](https://huggingface.co/tencent/HunyuanVideo) · [CogVideoX (Zhipu)](https://huggingface.co/THUDM/CogVideoX-5b) · [Wan (Alibaba)](https://huggingface.co/Wan-AI) · [LTX‑Video (Lightricks)](https://huggingface.co/Lightricks/LTX-Video) · [Mochi‑1 (Genmo)](https://huggingface.co/genmo/mochi-1)
- [PixArt (Huawei)](https://github.com/PixArt-alpha/PixArt-alpha) · [Kolors (Kuaishou)](https://huggingface.co/Kwai-Kolors/Kolors)
- [ComfyUI](https://github.com/comfyanonymous/ComfyUI) · [AUTOMATIC1111](https://github.com/AUTOMATIC1111/stable-diffusion-webui) · [Forge](https://github.com/lllyasviel/stable-diffusion-webui-forge) · [Fooocus](https://github.com/lllyasviel/Fooocus) · [InvokeAI](https://github.com/invoke-ai/InvokeAI) · [SwarmUI](https://github.com/mcmonkeyprojects/SwarmUI)
- [Diffusers (HuggingFace)](https://github.com/huggingface/diffusers)

### Servizi cloud

- [OpenAI Images API](https://platform.openai.com/docs/api-reference/images) · [Google Vertex AI (Imagen, Veo)](https://cloud.google.com/vertex-ai/generative-ai/docs/image/overview) · [Midjourney](https://www.midjourney.com/) · [Ideogram](https://ideogram.ai/) · [Recraft](https://www.recraft.ai/)
- [Replicate](https://replicate.com/) · [fal.ai](https://fal.ai/) · [Together AI](https://www.together.ai/) · [Runway](https://runwayml.com/) · [Pika](https://pika.art/) · [Luma](https://lumalabs.ai/) · [Kling](https://klingai.com/)

### Risorse di apprendimento

- [HuggingFace Diffusers Course](https://github.com/huggingface/diffusion-models-class)
- [The Illustrated Stable Diffusion (Jay Alammar)](https://jalammar.github.io/illustrated-stable-diffusion/)
- [Lilian Weng, What are Diffusion Models?](https://lilianweng.github.io/posts/2021-07-11-diffusion-models/)
- [ComfyUI Examples](https://comfyanonymous.github.io/ComfyUI_examples/)

### Cross‑reference interni al repo

- [Cornice teorica dell'input testuale](./come-leggono-i-documenti-gli-agenti.md) — `ai-io/`
- [Cornice teorica dell'output testuale](./come-scrivono-i-documenti-gli-agenti.md) — `ai-io/`
- [Cornice teorica della visione](./come-vedono-le-immagini-gli-agenti.md) — `ai-io/`
- [Diagrammi strutturati con draw.io](../ai-diagrams/drawio/README.md) — `ai-diagrams/drawio/`
- [Excalimate (animazioni, presentazioni, video)](../ai-diagrams/excalimate/README.md) — `ai-diagrams/excalimate/`

---

<a name="note-termini"></a>

## Note ai termini tecnici

Le note che seguono spiegano, in forma discorsiva e per chi non ha familiarità con l'architettura di LLM e agenti AI, gli acronimi e i termini tecnici usati nel testo. Sono richiamate nel corpo del documento tramite marker e integrano il glossario (sez. 21) con spiegazioni più estese.

[^llm]: Large Language Model: modello di intelligenza artificiale addestrato su enormi quantità di testo per prevedere il token successivo. GPT, Claude, Gemini, Llama, GLM e DeepSeek sono tutti LLM.

[^multimodale]: Modello che accetta (e talvolta produce) input di natura diversa — testo, immagini, audio, video — invece di limitarsi al solo testo.

[^gpu]: Graphics Processing Unit: processore originariamente progettato per la grafica, oggi usato per accelerare i calcoli delle reti neurali. L'inferenza dei modelli generativi avviene quasi sempre su GPU.

[^transformer]: Architettura di rete neurale introdotta da Google nel 2017, alla base di tutti gli LLM moderni e (in forma "Diffusion Transformer") anche dei moderni modelli di generazione visiva.

[^autoregressivo]: Un modello autoregressivo genera l'output *un elemento alla volta*, condizionato su tutti gli elementi già prodotti. È il meccanismo con cui GPT/Claude generano una parola dopo l'altra.

[^token]: Unità simbolica (sotto‑parola) prodotta dal tokenizer e consumata dall'LLM come fosse una "parola" del suo vocabolario interno. È l'atomo di tutto ciò che il modello elabora e produce.

[^kvcache]: KV cache: memoria in cui il modello conserva le chiavi e i valori dei token già processati, per non doverli ricalcolare a ogni nuovo token. È ciò che rende veloce la generazione autoregressiva dopo il prompt iniziale.

[^temperature]: Parametro (0–2 circa) che controlla quanto la scelta del prossimo token sia "creativa" (valori alti) o "deterministica" (valori bassi). A 0 il modello sceglie sempre il token più probabile.

[^diffusion]: Famiglia di modelli generativi che partono da puro rumore casuale e lo "ripuliscono" iterativamente fino a ottenere un'immagine (o un video) coerente con il prompt.

[^denoising]: Processo di rimozione del rumore. Ogni passo del modello diffusion è un passo di denoising: si toglie una piccola quantità di rumore dal latent per avvicinarlo all'immagine finale.

[^cfg]: Classifier‑Free Guidance: tecnica che bilancia due versioni della predizione — una condizionata al prompt e una no — per spingere l'immagine a essere più fedele alla descrizione. Il "CFG scale" (tipicamente 4–8) ne regola l'intensità.

[^clip]: Contrastive Language‑Image Pre‑training: modello di OpenAI (2021) addestrato ad avvicinare nello spazio vettoriale la descrizione testuale di un'immagine e l'immagine stessa. Usato come text encoder in molti modelli diffusion.

[^t5]: Text‑to‑Text Transfer Transformer: LLM encoder‑decoder di Google (2019), adottato come text encoder in modelli come Imagen, PixArt, SD3 e Flux perché gestisce prompt lunghi e dettagliati.

[^latent]: Spazio "compresso" in cui un'immagine viene rappresentata da un tensor piccolo (es. 64×64×4 invece di 512×512×3). La latent diffusion lavora in questo spazio per risparmiare calcolo.

[^vae]: Variational Autoencoder: coppia di reti (encoder + decoder) che mappa un'immagine nel latent e viceversa. Permette alla diffusion di lavorare in spazi piccoli e quindi su GPU modeste.

[^unet]: Architettura di rete neurale a forma di "U" originariamente inventata per segmentazione biomedica (2015), poi adottata come denoiser nei primi modelli diffusion (SD 1.x, SDXL).

[^dit]: Diffusion Transformer: variante in cui il denoiser è un transformer puro (anziché un U‑Net). Scalando meglio con i parametri, ha sostituito l'U‑Net nei modelli recenti (SD3, Flux, Sora).

[^scheduler]: Algoritmo che, in un modello diffusion, decide la "ricetta" di denoising: quanto rumore togliere a ogni passo e in che ordine. Cambiare scheduler cambia qualità e tempi.

[^ddim]: Denoising Diffusion Implicit Model: solver deterministico proposto nel 2020 che ha reso pratica la generazione diffusion con pochi passi (50 invece di 1000).

[^flowmatching]: Flow Matching (e la variante Rectified Flow): paradigma di addestramento (2022–2023) che fa imparare al modello un flusso continuo dal rumore all'immagine. Permette di ridurre drasticamente il numero di passi necessari a generare (8–20 invece di 30–50).

[^inpainting]: Tecnica di modifica di un'immagine in cui solo una zona (definita da una maschera) viene ricalcolata, lasciando invariate le aree circostanti.

[^controlnet]: Architettura "gemella" al denoiser principale che prende in input una mappa strutturale (contorni, profondità, posa di un corpo, mappa di profondità) e guida la generazione a rispettarla. Fondamentale per workflow professionali.

[^lora]: Low‑Rank Adaptation: tecnica per specializzare un modello base su un soggetto, uno stile o un concetto aggiungendo solo una piccola patch di pesi (decine di MB). Si addestra con poche immagini in pochi minuti.

[^vqgan]: VQ‑GAN (Vector Quantized Generative Adversarial Network): rete che comprime un'immagine in una griglia di codici discreti (i "token visivi"). Permette di trattare le immagini come sequenze di token e quindi di generarle con un transformer autoregressivo.

[^fps]: Frames Per Second: numero di fotogrammi al secondo di un video. Il cinema è a 24 FPS, la TV a 25/30, l'alta fluidità a 60. Più FPS = movimento più fluido, ma più frame da generare.

[^api]: Application Programming Interface: insieme di definizioni che permette a un programma di chiamare un altro. In questo contesto, l'agente chiama via HTTP l'API di un provider (OpenAI, Replicate, fal.ai) o di un server locale (ComfyUI).

[^vram]: Video RAM: memoria dedicata della GPU. Determina quali modelli si possono caricare. Un laptop tipico ha 8–12 GB; una workstation AI, 24–80 GB.

[^fp16]: Half precision (16 bit per parametro invece dei 32 standard). Dimezza la VRAM richiesta con perdita minima di qualità. BF16 è una variante con range numerico più adatto alle reti neurali.

[^nf4]: NF4 (NormalFloat 4‑bit): formato di quantizzazione a 4 bit introdotto da bitsandbytes (QLoRA). Riduce la VRAM richiesta a circa 1/4 rispetto a FP16, permettendo di caricare modelli grandi su GPU modeste.

[^gguf]: Formato di file binario originariamente introdotto per i LLM (llama.cpp) e poi esteso ai modelli diffusion. Permette di caricare versioni quantizzate (Q4, Q5, Q8) con un buon compromesso qualità/VRAM, e in alcuni casi anche su CPU.

[^checkpoint]: In AI, un *checkpoint* è un file che contiene i pesi addestrati di un modello. "Scaricare un checkpoint" significa scaricare i parametri del modello pronto per l'inferenza.

[^prompt]: Testo (o insieme di input) che si dà a un modello per guidarne la generazione. Nel text‑to‑image è la descrizione dell'immagine desiderata.

---

*Documento generato il 5 agosto 2026 come cornice teorica sulla generazione visiva per la cartella `ai-io/`. *
*Si rinvia ai compagni [`come-leggono-i-documenti-gli-agenti.md`](./come-leggono-i-documenti-gli-agenti.md),*
*[`come-scrivono-i-documenti-gli-agenti.md`](./come-scrivono-i-documenti-gli-agenti.md)*
*e [`come-vedono-le-immagini-gli-agenti.md`](./come-vedono-le-immagini-gli-agenti.md)*
*per la trattazione dell'input/output testuale e della visione.*
