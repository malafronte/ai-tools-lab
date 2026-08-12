# Peso in token dei server MCP nel contesto

Misurazione **reale**, non stimata a occhio: per ogni server viene eseguito
l'handshake MCP (`initialize` + `tools/list`) e vengono contati i caratteri di
**nome + descrizione + schema JSON di ogni tool**, più le **istruzioni** (blocco
`instructions` che il server inietta nel prompt, quando presente).

Script: `mcp-tokens.ps1` (in questa cartella)

```powershell
pwsh -NoProfile -File .\mcp-tokens.ps1
# opzione: -Detailed  per il dettaglio tool per tool
```

## Tabella (misurata il 08/08/2026)

| Server | Tipo | Tool | Tool (ch) | Istruzioni (ch) | Totale (ch) | Token (~4 ch/tok) |
|---|---:|---:|---:|---:|---:|---:|
| gbrain | stdio | 102 | 59.417 | 0 | 59.417 | **14.854** |
| drawio | stdio | 7 | 51.662 | 0 | 51.662 | **12.916** |
| obs | stdio | 125 | 38.420 | 0 | 38.420 | **9.605** |
| wigolo | stdio | 10 | 32.915 | 2.985 | 35.900 | **8.975** |
| excalimate | stdio | 35 | 22.776 | 0 | 22.776 | **5.694** |
| fal-ai | http | 11 | 8.572 | 0 | 8.572 | **2.143** |
| context7 | stdio | 2 | 4.465 | 636 | 5.101 | **1.275** |
| exa | stdio | 2 | 1.749 | 0 | 1.749 | **437** |
| **TOTALE** | | **294** | | | **223.597** | **~55.900** |

## Lettura dei numeri

- **~4 caratteri per token** è la conversione standard per JSON/schemi
  (variante ottimistica ~3,5: totale ~63.900 token). Il costo esatto dipende dal
  tokenizer del modello.
- Il totale **55.900 token** rappresenta il solo overhead delle definizioni dei
  tool: ~**28% di un contesto da 200k**, ~**44% di uno da 128k** — *prima ancora
  di scrivere una parola*.
- I numeri misurati includono il testo letterale che i server espongono
  (descrizioni, schema dei parametri), che è esattamente ciò che finisce nel
  system prompt.

## Classifica: chi pesa di più

1. **gbrain** — 14.854 tok (26,6%) — 102 tool con descrizioni molto estese
   (ogni tool ha una doc multilinea + schema dettagliato).
2. **drawio** — 12.916 tok (23,1%) — solo 7 tool, ma due di essi
   (`open_drawio_xml` e `open_drawio_mermaid`) incorporano guide XML/Mermaid
   integrali: ~40.000 caratteri da soli.
3. **obs** — 9.605 tok (17,2%) — 125 tool getter/setter piccoli (l'overhead è nel
   numero).
4. **wigolo** — 8.975 tok (16,1%) — 10 tool + blocco istruzioni di ~3.000 ch.
5. **excalimate** — 5.694 tok (10,2%) — 35 tool con descrizioni medie.
6. **fal-ai** — 2.143 tok (3,8%).
7. **context7** — 1.275 tok (2,3%).
8. **exa** — 437 tok (0,8%).

## Esempio: solo un server attivo

| | Token |
|---|---:|
| wigolo attivo | ~8.975 |
| 7 server dietro il gate | 0 |
| **Totale** | **~8.975** (~4,5% di 200k) |

## Perché i server disattivati costano 0

Il toggle di `mcpctl` usa i meccanismi nativi dei client: in opencode il server
con `enabled: false` non viene avviato, in Claude Code viene rimosso dalla
configurazione. In entrambi i casi il client MCP non riceve alcun tool → nulla
viene iniettato nel prompt. Nessun errore visibile (`-32000` incluso).

## Nota sulla differenza tra conteggio e impatto

Il conteggio sopra riguarda le **definizioni** (schema). A runtime i token
consumati includono anche il system prompt, la cronologia e gli output dei tool:
i ~55.900 token sono la parte fissa e inevitabile — quella che si può controllare
scegliendo quali server tenere attivi.

## Come aggiornare la misurazione

```powershell
pwsh -NoProfile -File .\mcp-tokens.ps1 -Detailed
```

Eseguire dopo l'aggiunta di un nuovo server (`mcpctl add ...`) per verificare il
suo peso prima di decidere se tenerlo attivo di default.
