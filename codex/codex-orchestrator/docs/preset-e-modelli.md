# Preset e modelli (`cxo` v4.0)

In `cxo` v4.0 esiste un solo concetto di configurazione: il **preset**. Non ci sono più livelli di rischio, consensi extra o controlli interni di policy: il preset scelto dall'utente autorizza direttamente quei modelli.

## I 3 preset inclusi

| Preset | Caso d'uso | `fast` | `standard` | `strong` | `escalation` |
| --- | --- | --- | --- | --- | --- |
| `openai` *(default)* | Solo OpenAI, zero dipendenze esterne | `gpt-6-luna` (`low`) | `gpt-6.2-sol` (`medium`) | `gpt-6.2-sol` (`xhigh`) | `gpt-6.3-astra` (`high`) |
| `hybrid` | Modello OpenAI in chat + worker economici via `codex-router` | `deepseek/deepseek-v4.1-flash` (`low`) | `deepseek/deepseek-v4.1-flash` (`high`) | `deepseek/deepseek-v4.1-flash` (`max`) | `gpt-6.3-astra` (`high`) |
| `external` | Tutto su modelli esterni via `codex-router` | `deepseek/deepseek-v4.1-flash` (`low`) | `deepseek/deepseek-v4.1-flash` (`high`) | `deepseek/deepseek-v4.1-flash` (`max`) | `deepseek/deepseek-v4-pro` (`high`) |

## Schema `config.json` v4

Percorsi letti in ordine (il progetto sovrascrive solo le chiavi presenti):
1. Globale: `~/.codex/orchestrator/config.json`
2. Progetto: `.orchestrator/config.json`

```json
{
  "schemaVersion": 4,
  "enabled": true,
  "preset": "hybrid",
  "maxDepth": 2,
  "parallel": 3,
  "tiers": {
    "fast": {
      "model": "deepseek/deepseek-v4.1-flash",
      "effort": "low",
      "fallbacks": [{ "model": "gpt-6-luna", "effort": "low" }]
    },
    "standard": {
      "model": "deepseek/deepseek-v4.1-flash",
      "effort": "high",
      "fallbacks": [{ "model": "gpt-6.2-sol", "effort": "medium" }]
    },
    "strong": {
      "model": "deepseek/deepseek-v4.1-flash",
      "effort": "max",
      "fallbacks": [{ "model": "gpt-6.3-astra", "effort": "medium" }]
    },
    "escalation": {
      "model": "gpt-6.3-astra",
      "effort": "high",
      "fallbacks": [{ "model": "gpt-6.3-astra", "effort": "xhigh" }]
    }
  },
  "roleDefaults": {
    "explore": "fast",
    "docs": "fast",
    "test": "standard",
    "develop": "standard",
    "debug": "strong",
    "review": "strong",
    "coordinator": "standard"
  },
  "analytics": { "enabled": true }
}
```

## Personalizzazione rapida

```powershell
cxo preset list
cxo preset use hybrid
cxo preset use openai --project
cxo preset set fast openrouter/deepseek-flash-latest low
cxo preset set escalation gpt-6.3-astra xhigh
```

Quando modifichi manualmente una fascia con `cxo preset set`, il campo `preset` passa automaticamente a `"custom"` senza alterare le altre fasce. Puoi cambiare preset anche in chat con `$setup`; per rimuovere l'override di progetto e tornare al globale, elimina `.orchestrator/config.json` nella cartella del progetto.

## Uso con `codex-router`

I modelli nel formato `<provider>/<modello>` (come `deepseek/deepseek-v4.1-flash` o `openrouter/deepseek-flash-latest`) vengono inoltrati tramite `codex-router`. Se passi `--available=<lista>` a `cxo route` e il modello primario non è presente, il motore seleziona automaticamente il primo `fallback` disponibile.

È il prefisso prima dello slash (`/`) a distinguere quale provider viene chiamato quando hai più varianti dello stesso modello:

| Prefisso nello slug | Provider su `codex-router` |
| --- | --- |
| `deepseek/...` | DeepSeek API diretta *(default di `hybrid` ed `external`)* |
| `opencode-go/...` | OpenCode Go |
| `opencode-free/...` | OpenCode Free |
| `openrouter/...` | OpenRouter |

Puoi verificare il provider attivo con `cxo status` e i consumi reali suddivisi per provider con `cxo dashboard` (o `cxo analytics savings --compact`), che legge anche `~/.codex/codex-router/usage-events.jsonl`.

## Migrazione automatica da 3.x

I file `config.json` delle versioni 3.x vengono migrati automaticamente **in memoria** al caricamento senza errori:
- `daily`, `flash-first`, `hybrid` → preset `hybrid`
- `external-only`, `deepseek-only`, `external` → preset `external`
- `openai-only`, `astra-only`, `openai` → preset `openai`

Le vecchie chiavi (`providerPolicy`, `smartDelegation`, `reviewLoop`, `externalCatalog`) vengono ignorate in sicurezza.
