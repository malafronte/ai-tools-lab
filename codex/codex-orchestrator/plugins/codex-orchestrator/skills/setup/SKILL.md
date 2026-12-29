---
name: setup
description: "Configura Codex Orchestrator (`cxo`) v4 scegliendo o personalizzando i 3 preset (`openai`, `hybrid`, `external`) e i modelli di `codex-router`."
---

# Codex Orchestrator · `setup`

In `cxo` v4 esiste **un solo concetto: il preset**. Quando scegli un preset o modifichi una fascia, autorizzi direttamente l'uso di quei modelli sul progetto.

## I 3 preset inclusi

| Preset | Quando usarlo | `fast` | `standard` | `strong` | `escalation` |
| --- | --- | --- | --- | --- | --- |
| `openai` *(default)* | Solo OpenAI, zero dipendenze esterne | `gpt-6-luna` (`low`) | `gpt-6.2-sol` (`medium`) | `gpt-6.2-sol` (`xhigh`) | `gpt-6.3-astra` (`high`) |
| `hybrid` | Chat OpenAI + worker economici via `codex-router` | `deepseek/deepseek-v4.1-flash` (`low`) | `deepseek/deepseek-v4.1-flash` (`high`) | `deepseek/deepseek-v4.1-flash` (`max`) | `gpt-6.3-astra` (`high`) |
| `external` | Tutto su modelli esterni via `codex-router` | `deepseek/deepseek-v4.1-flash` (`low`) | `deepseek/deepseek-v4.1-flash` (`high`) | `deepseek/deepseek-v4.1-flash` (`max`) | `deepseek/deepseek-v4-pro` (`high`) |

## File di configurazione

- **Globale:** `~/.codex/orchestrator/config.json`
- **Progetto (opzionale):** `.orchestrator/config.json` (sovrascrive solo le chiavi presenti)

Le configurazioni 3.x esistenti vengono migrate automaticamente in memoria al caricamento.

## Comandi essenziali

```text
cxo status [--compact]
cxo preset list
cxo preset use <openai|hybrid|external> [--project]
cxo preset set <fast|standard|strong|escalation> <modello> <effort> [--project]
cxo on [--project]
cxo off [--project]
```

## Personalizzazione rapida e `codex-router`

Per puntare una fascia a un altro modello (es. tramite `codex-router` o OpenRouter):

```text
cxo preset set fast openrouter/deepseek-flash-latest low
cxo preset set escalation gpt-6.3-astra xhigh
```

Una modifica manuale di fascia imposta automaticamente `preset: "custom"` lasciando invariate tutte le altre fasce.

Per attivare il preset solo nel repository corrente aggiungi `--project`.
Per compatibilità con esempi precedenti è disponibile anche l'alias `cxo setup apply [global|project] <nome>` e `cxo setup verify`.
