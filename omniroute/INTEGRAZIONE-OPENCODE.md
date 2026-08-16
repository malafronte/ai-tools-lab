# Integrazione con OpenCode

OpenCode legge il catalogo provider da `~/.config/opencode/opencode.json`
(schema: `https://opencode.ai/config.json`). OmniRoute si espone come provider
OpenAI-compatible standard: ogni richiesta passa dal `/v1` di OmniRoute, quindi OpenCode
eredita automaticamente Auto-Combo, circuit breakers, policy chiavi e osservabilità.

> **Problema verificato: OmniRoute 3.8.49 + OpenCode 1.18.18.** `omniroute
> setup-opencode` può stampare `✔ opencode.json updated`, ma genera alcuni blocchi
> `limit` incompleti, per esempio `{ "context": 128000 }` senza `output`. OpenCode
> rifiuta allora l'intero file con `Missing key provider.omniroute.models.….limit.output`.
> Il server, la chiave e gli altri provider non sono la causa. La correzione è stata
> integrata a monte per la release 3.8.50 ([PR #8869](https://github.com/diegosouzapw/OmniRoute/pull/8869)); finché `omniroute --version` non riporta almeno `3.8.50`, usa l'**Opzione B**.

Se hai già eseguito il generatore difettoso, rimuovi soltanto il blocco
`"provider" → "omniroute"` dal file: OpenCode tornerà ad avviarsi e gli altri provider
rimarranno invariati. Non eliminare l'intero oggetto `"provider"` né rigenerare il
catalogo con la 3.8.49.

## Opzione A — Comando ufficiale (solo da OmniRoute 3.8.50 in poi)

Con il server in esecuzione su `localhost:20128`:

```powershell
# Controlla prima la versione: con 3.8.49 passa all'Opzione B.
omniroute --version

# Backup prudenziale prima di rigenerare il solo provider OmniRoute.
Copy-Item "$env:USERPROFILE\.config\opencode\opencode.json" `
  "$env:USERPROFILE\.config\opencode\opencode.json.backup-$(Get-Date -Format 'yyyyMMdd-HHmmss')"

# Scrive/aggiorna il provider "omniroute" in ~/.config/opencode/opencode.json
# (merge non distruttivo: altri provider e commenti vengono conservati)
omniroute setup-opencode
```

Varianti utili:

```powershell
# Solo alcuni modelli (sottostringhe separate da virgola)
omniroute setup-opencode --only glm,kimi

# Anteprima di ciò che scriverebbe, senza toccare il disco
omniroute setup-opencode --dry-run

# Porta diversa
omniroute setup-opencode --port 20128
```

Risultato nel file di config (forma tipica):

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "provider": {
    "omniroute": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "OmniRoute",
      "options": {
        "baseURL": "http://localhost:20128/v1",
        "apiKey": "<your-key>"
      },
      "models": { /* catalogo completo dei modelli del server */ }
    }
  }
}
```

Uso da OpenCode:

```powershell
opencode -m omniroute/auto/coding "implementa il task e aggiorna i test"
opencode -m omniroute/auto/best-free "spiegami questo file pubblico"
opencode -m omniroute/auto/best-reasoning "analizza le cause e proponi un piano"
```

`auto/coding` e `auto/best-free` sono ID virtuali: il primo cerca candidati
adatti al coding, il secondo solo candidati free disponibili. Non sono modelli
né attivano abbonamenti; controlla il provider effettivo in Request Logs. Per
la differenza fra template, ID diretti e combo personali con fallback vedi
[AUTO-COMBO-E-ROUTING.md](AUTO-COMBO-E-ROUTING.md).

## Opzione B — Config manuale (consigliata con OmniRoute 3.8.49)

Nel tuo `~/.config/opencode/opencode.json`, aggiungi `omniroute` allo stesso livello
degli altri provider. Incolla questo blocco **dentro** `"provider": { }`, ricordando
la virgola se c'è un provider prima o dopo:

```jsonc
"omniroute": {
  "npm": "@ai-sdk/openai-compatible",
  "name": "OmniRoute",
  "options": {
    "baseURL": "http://localhost:20128/v1",
    "apiKey": "sk_omniroute"
  },
  "models": {
    "auto/coding": { "name": "Auto — coding" },
    "auto/best-reasoning": { "name": "Auto — reasoning" },
    "auto/best-free": { "name": "Auto — free (solo dati non sensibili)" }
  }
}
```

Note:

- **`baseURL` deve finire con esattamente un `/v1`** (o essere la root: il generatore
  normalizza). Il bug più comune delle config pre-v3.8 è il doppio suffisso
  `/v1/v1/...` → 404 su tutto.
- **`apiKey`**: con `REQUIRE_API_KEY=false` (default locale) va bene il placeholder
  `sk_omniroute`; con `REQUIRE_API_KEY=true` serve una chiave vera creata in
  Dashboard → API Keys.
- **`models`**: esponi solo gli ID che vuoi selezionare in OpenCode, per esempio
  `"auto/coding"`, `"auto/best-reasoning"`, `"auto/best-free"` o modelli diretti da
  `/v1/models` (la dashboard mostra lo stesso catalogo). Un ID esposto qui non rende il
  relativo provider automaticamente disponibile.
- **Non aggiungere `limit`** a questi tre modelli. Per un provider custom OpenCode non ne
  ha bisogno; se il blocco esiste, lo schema corrente pretende sia `limit.context` sia
  `limit.output`. L'assenza completa di `limit` è valida e aggira il bug del generatore.

Con questo blocco la prova minima è:

```powershell
opencode -m omniroute/auto/coding
```

Per iniziare senza subscription prova invece `omniroute/auto/best-free`; può fallire se
non esiste in quel momento alcun candidato no-auth idoneo, ma la configurazione di
OpenCode rimane valida.

### Passare di nuovo al generatore dopo l'aggiornamento

Quando un aggiornamento effettivamente installato mostra `3.8.50` o superiore, puoi
tornare all'Opzione A. Conserva il blocco manuale o un backup prima di rigenerare:

```powershell
npm install -g omniroute@latest
omniroute --version
# Se il numero è almeno 3.8.50:
omniroute setup-opencode
opencode
```

Se la versione resta 3.8.49, non eseguire l'ultimo comando: il workaround manuale è
quello corretto.

## Opzione C — Generatore programmatico (solo se scripti la config)

```powershell
npm install --save-dev @omniroute/opencode-provider
```

```ts
import { buildOmniRouteOpenCodeConfig } from "@omniroute/opencode-provider";

const config = buildOmniRouteOpenCodeConfig({
  baseURL: "http://localhost:20128",
  apiKey: "sk_omniroute",
  models: ["auto", "claude-opus-4-5-thinking"],
  modelLabels: { auto: "Auto-Combo" },
});
```

Da usare solo in pipeline CI/monorepo: per un uso manuale bastano A o B.

## Modelli consigliati

Il catalogo di default del generatore ufficiale espone 4 modelli
(`claude-opus-4-5-thinking`, `claude-sonnet-4-5-thinking`, `gemini-3.1-pro-high`,
`gemini-3-flash`). Aggiungi gli ID virtuali che vuoi usare, per esempio `auto/coding`
e `auto/best-free`, oltre a eventuali ID diretti. Il catalogo esposto non garantisce
che ogni candidato sia attivo o appropriato per dati privati.

## Configurazione MCP e regole per gli agenti

Per un uso coerente con il resto del repo, il provider va aggiunto anche a
`opencode.json` del progetto (ad esempio `<progetto>\.opencode\`), se
esiste, e la variabile `OMNIROUTE_API_KEY` va documentata in `AGENTS.md` del progetto se
i flussi richiedono una chiave esplicita. Con `auto` e server locale questo non serve:
il placeholder è sufficiente.

## Troubleshooting

| Sintomo | Causa | Fix |
|---|---|---|
| `Missing key provider.omniroute.models.….limit.output` | Generatore di OmniRoute 3.8.49: ha scritto un `limit` senza `output` | Rimuovi solo `provider.omniroute`, poi applica l'Opzione B; non rieseguire `setup-opencode` finché la versione non è ≥ 3.8.50 |
| `404` con URL contenente `/v1/v1/` | Config pre-v3.8 con doppio suffisso | Correggi manualmente `baseURL` a `http://localhost:20128/v1` |
| `401 Invalid API key` | `REQUIRE_API_KEY=true` e chiave sconosciuta | Crea la chiave in Dashboard, o passa a `REQUIRE_API_KEY=false` + `sk_omniroute` |
| Lista modelli vuota in OpenCode | I modelli sono nascosti nella visibilità del provider | Passa `models: ["auto", ...]` |
| Errore `cannot read property 'models'` | OpenCode troppo vecchio per lo schema v1 | Aggiorna OpenCode |

## Riferimenti

- Guida ufficiale: `docs/frameworks/OPENCODE.md` del repo OmniRoute
- Comando: `omniroute setup-opencode` (vedi `docs/guides/CLI-INTEGRATIONS.md`)
- Plugin npm: `@omniroute/opencode-provider`
- Regressione del generatore e correzione: [OmniRoute PR #8869](https://github.com/diegosouzapw/OmniRoute/pull/8869)
