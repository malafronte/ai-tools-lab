# ARL-03 — scenario di accettazione sintetici

Questa cartella contiene soltanto dati sintetici e oracoli indipendenti per il
collaudo del ciclo di review. Non proviene da cronologie, sessioni o
configurazioni reali.

## Contenuto

- `manifest.json` collega ogni criterio T01–T45 a una fixture e a una prova
  identificata.
- Le fixture tematiche contengono `input`, `expected`, motivo della prova e
  riferimenti dei criteri.
- `negative.json` raccoglie i casi che devono essere rifiutati senza scritture.
- `budget-and-economics.json` include il registro economico e gli importi
  attesi calcolati a mano, con unità minime intere e valute separate.
- `seeds.json` fissa seed, conteggi, digest e riepiloghi delle sequenze
  generative.
- `oracle.mjs` è un oracolo di prova indipendente dal runtime. Non importa il
  plugin né legge la home dell'utente.
- `generate-seeded.mjs` riproduce le sequenze e, in caso di proprietà violata,
  produce un caso minimo con seed e indice.

La minimizzazione conserva soltanto eventi che lasciano un log causale non
vuoto, con revisioni contigue da 1, primo evento `campaign_started` ed
`eventId` coerente con la revisione. Il conteggio dei duplicati deriva dalla
canonicalizzazione effettiva del candidato.

## Esecuzione

Dalla radice di `native`:

```text
node --test review-scenarios.test.mjs
node fixtures/review-loop/scenarios/generate-seeded.mjs --seed 7 --count 100 --summary
```

Il generatore e i test non usano rete e non richiedono un modello. Gli
esperimenti con file temporanei usano esclusivamente un `CODEX_HOME`
sintetico sotto la directory temporanea gestita dal test, eliminata al
termine.

## Forma dell'oracolo

Ogni caso ha almeno `id`, `criteria`, `proof`, `input` e `expected`.
`expected` è un valore statico scritto nel dato, non il risultato del runtime
in prova. Le prove generative aggiungono un controllo di proprietà e un digest
stabile, così una modifica alla generazione richiede un aggiornamento
esplicito di `seeds.json`.
