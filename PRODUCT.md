# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Il titolare del laboratorio (insegnante di informatica che conduce tutti gli esperimenti e scrive le guide) e, come pubblico didattico confermato, i suoi studenti delle superiori, che consultano il lab come materiale di riferimento. Gli studenti non sono esperti: i documenti devono restare comprensibili a un lettore in formazione senza banalizzare i contenuti. Il pubblico GitHub generico è secondario.

## Product Purpose

Non è un'applicazione: è un **laboratorio documentale** che orienta tra gli strumenti per agenti AI — memoria/knowledge, knowledge graph, agent skill/framework — più le aree operative (documenti → markdown, diagrammi e video, web retrieval, presentazioni AI). Esiste perché nel panorama 2026 i benchmark non sono confrontabili tra loro e molte affermazioni diffuse sono errate. Il successo: un lettore (il titolare o uno studente) capisce **quale strumento scegliere per il proprio profilo** e **come metterlo in produzione su Windows** seguendo una ricetta replicabile.

## Positioning

Confronti **allo stesso livello di dettaglio** con verifica sulle **fonti primarie** (repo, docs, codice, tabelle ufficiali), benchmark reali misurati sugli stessi documenti di prova, e verdetti **per profilo** invece che per punteggio grezzo: ogni raccomandazione dichiara per quale profilo vale, e i due archetipi di agente (coding interattivo vs autonomo) restano separati perché la memoria serve in modo opposto ai due.

## Operating Context

- Setup di riferimento: **Windows 11**; preferenza confermata per strumenti **100% locali e client-side**.
- Le guide documentano due sottoscrizioni OpenAI-compatible (Opencode Go → DeepSeek, Zai → GLM) come setup di riferimento dei test già condotti; **non** confermate come vincolo per i lavori futuri.
- Consumo: rendering GitHub del Markdown (README, guide, tabelle). Nessun build system.
- Lingua di tutti i contenuti: **italiano**, vincolante, con accenti corretti.

## Capabilities and Constraints

Quattro fili conduttori confermati: (1) knowledge base didattica, (2) memoria per agenti con la distinzione coding interattivo vs autonomo, (3) libri → skill interrogabili, (4) preparazione dei contenuti (OCR/conversione, diagrammi e video). Aree operative documentate: web retrieval (wigolo e concorrenti), presentazioni AI, gateway AI (OmniRoute/OpenRouter), gestione server MCP.

Vincoli durevoli:

- **Mai inventare testimonianze, clienti, benchmark o dati**: solo evidenze misurate nel repo e fonti primarie; le assenze vanno dichiarate.
- Copyright: la skill `python-crash-course` (opera derivata dal libro di Matthes) e i media generati (wav/mp4) restano **esclusi da git**; il PDF originale del libro non entra mai nel repo.
- Licenza del repo: MIT.

## Brand Commitments

Nome: **AI Tools Lab**. Nessun logo o identità visiva confermata. Tono documentale sobrio e argomentato — «le raccomandazioni non sono dogma» — con verdetti onesti che dichiarano anche i limiti degli strumenti scelti. Lingua italiana vincolante per i contenuti.

## Evidence on Hand

Benchmark e report reali misurati nel repo: `markitdown/output/`, `ocr-tools/paddle-ocr/output/`, `ocr-tools/glm-ocr/output/` (gli stessi 4 documenti di prova), `wigolo/output/` (claim C1–C7 e confronto testa a testa con servizi a pagamento), i confronti MinerU per ogni tool OCR, gli esperimenti di `ai-office/` sulle presentazioni. Assenze da non fabbricare: nessuna testimonianza, nessun cliente, nessuna menzione stampa, nessuna metrica non misurata direttamente.

## Product Principles

1. **Stessa profondità per ogni tool confrontato** — la comparabilità viene prima della completezza.
2. **Fonti primarie contro le affermazioni diffuse** — ogni claim verificato su repo/docs/codice, con trasparenza metodologica.
3. **Verdetti per profilo, mai punteggi grezzi** — ogni raccomandazione dichiara per chi vale.
4. **Replicabilità su Windows** — ricette concrete testate, non raccomandazioni astratte.
5. **Leggibile anche dagli studenti** — italiano corretto, struttura didattica, onestà sui limiti.

## Accessibility & Inclusion

I lettori confermati includono studenti delle superiori: linguaggio accessibile a non esperti e struttura/navigazione pensate per chi incontra l'argomento per la prima volta. Nessuno standard formale (WCAG o altro) è stato richiesto.
