# OpenRouter con gli agenti di coding

Guida operativa per usare direttamente **OpenRouter** da Windows con:

- [Claude Code](GUIDA-OPENROUTER.md#claude-code);
- [OpenCode](GUIDA-OPENROUTER.md#opencode);
- [Codex CLI](GUIDA-OPENROUTER.md#codex-cli).

La configurazione qui descritta è **diretta**: l'agente invia le richieste a
OpenRouter e non richiede OmniRoute, un server locale o un proxy. È quindi una
soluzione alternativa a OmniRoute, non una sua estensione.

## Da dove iniziare

1. Crea una API key con restrizioni appropriate in [OpenRouter API Keys](https://openrouter.ai/settings/keys).
2. Scegli il client che vuoi configurare nella [guida completa](GUIDA-OPENROUTER.md).
3. Per sperimentare senza crediti, leggi prima la sezione [Modelli gratuiti](GUIDA-OPENROUTER.md#modelli-gratuiti).

| Obiettivo | Scelta consigliata |
| --- | --- |
| Iniziare subito e cambiare modello dalla TUI | **OpenCode**: `/connect`, poi `/models` |
| Usare Claude Code con un modello scelto esplicitamente | configurazione `settings.json` con modello `:free` o a pagamento |
| Usare Codex con OpenRouter | provider `openrouter` in `~/.codex/config.toml` |
| Zero costo, demo e apprendimento | un modello `:free` **fissato**; `openrouter/free` solo per esperimenti brevi |

> **Regola pratica.** Per un agente che modifica file è preferibile fissare un
> modello preciso (per esempio un ID che termina in `:free`). Il router
> `openrouter/free` seleziona casualmente un modello gratuito compatibile: è
> comodo per provare, ma qualità, context window e disponibilità possono
> cambiare tra una richiesta e l'altra.

## Documentazione e stato dei modelli

I nomi dei modelli, la disponibilità dei tier gratuiti, i rate limit e le
finestre di contesto cambiano spesso. Prima di copiare un ID nella propria
configurazione, cercarlo nel [catalogo OpenRouter](https://openrouter.ai/models)
e verificare le capacità richieste: tool calling, reasoning, immagini e
context window. La guida è stata verificata il **16 agosto 2026** sulle
documentazioni ufficiali di OpenRouter.

Per istruzioni, esempi completi, troubleshooting e convivenza con OmniRoute,
vedi [GUIDA-OPENROUTER.md](GUIDA-OPENROUTER.md).
