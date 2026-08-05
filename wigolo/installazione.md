# Installazione di wigolo su Windows 11 — log del 5 agosto 2026

> Ambiente: Windows 11, Node v24.16.0, npm 11.13.0, wigolo 0.2.1 (npm).
> Log grezzi completi: `output/batch-2026-08-05/raw/02-init.txt` (init),
> `03-warmup-all.txt` (retry via npx), `04-warmup-local.txt` (warmup da install locale),
> `05-doctor.txt` (doctor finale).
> Contesto teorico e claim: vedi `README.md` e `output/batch-2026-08-05/REPORT-elaborazione.md`.

---

## 1. Prerequisiti

| Voce | Valore | Esito |
|---|---|---|
| OS | Windows 11 | ✅ |
| Node | 24.16.0 (requisito ≥ 20) | ✅ |
| Disco libero | ~707 GB (richiesti ~1,5 GB) | ✅ |
| Python | 3.13.9 (opzionale per wigolo, usato per le baseline) | ✅ |
| Ollama | 0.32.5 con `qwen3.5:4b` (per la sintesi LLM keyless) | ✅ |

Nessuna API key impostata nell'ambiente (verificato: `TAVILY_*`, `EXA_*`, `GEMINI_*`,
`OPENAI_*`, `ANTHROPIC_*` assenti) — coerentemente con l'obiettivo di test keyless.

---

## 2. Tentativo ufficiale: `npx wigolo init`

Comando: `npx -y wigolo init` (durata: 520,8 s, exit 0)

Esito: **setup parziale 2/6**, con 3 componenti falliti:

```
  ✓ Node.js 24.16.0
  ✓ Python 3.13.9 (python)
  ✓ Disk: 674265 MB free

[wigolo init] Installing browser engine (chromium)...
[wigolo init] playwright failed: browser download timed out (slow or restricted network).
[wigolo init] Downloading ML reranker model (cross-encoder)...
[wigolo init] reranker failed: Cannot find package 'onnxruntime-common'
[wigolo init] Installing browser engine (firefox)...          ✓
[wigolo init] Installing browser engine (webkit)...           ✓
[wigolo init] Downloading semantic embeddings model (fastembed)...
[wigolo init] embeddings failed: Cannot find package '...onnxruntime-node/index.js'

  Setup: 2/6 ready
    ✓ browser            (parziale: chromium mancante al primo giro)
    ✓ search(core)
    ○ embeddings         — downloads on first use
    ⚠ ML reranker        — relevance reranking off
```

Analisi:

1. **Chromium**: timeout di download transitorio. Il README dichiara che "a failed
   component download never fails setup" e che i download riprendono: confermato al retry
   (sezione 3).
2. **Reranker + embeddings**: errore deterministico `Cannot find package 'onnxruntime-common'`
   (risp. `onnxruntime-node`). Il pacchetto viene eseguito dalla cache di `npx`
   (`%LOCALAPPDATA%\npm-cache\_npx\<hash>\node_modules\wigolo\`) dove **mancano queste
   dipendenze native** — bug del percorso `npx -y` su questo sistema, non della rete.
   Si ripresenta identico in `warmup --all` via npx.
3. Nota positiva: `init` ha rilevato Ollama su `localhost:11434` e ha suggerito
   `WIGOLO_LLM_PROVIDER=ollama` per la sintesi senza chiavi.

---

## 3. Retry come da README: `npx wigolo warmup --all`

Comando: `npx -y wigolo warmup --all` (durata: 162,3 s, exit 0)

- Chromium: **ok** (conferma ripresa dei download falliti).
- Reranker: **fallito di nuovo** (stesso errore `onnxruntime-common`).
- Embeddings: **fallito di nuovo** (stesso errore `onnxruntime-node`).

Conclusione: il problema non è transitorio, è il contesto `npx`. Si procede con
l'installazione locale.

---

## 4. Workaround: installazione locale (risolutiva)

```powershell
mkdir wigolo/node-test
cd wigolo/node-test
# package.json: { "name": "wigolo-test", "private": true, "type": "commonjs" }
npm install wigolo --no-audit --no-fund    # 384 pacchetti, ~5 min
npx wigolo warmup --all                    # 247,9 s — TUTTO OK
```

Esito warmup da install locale:

```
  Browser:       ok
  ML reranker:   ok (Xenova/ms-marco-MiniLM-L-6-v2)
  Firefox:       ok
  WebKit:        ok
  Embeddings:    ok (BGE-small-en-v1.5, dim 384)
```

Tutti i comandi successivi del batch usano `node node_modules\wigolo\dist\index.js <tool>`
(equivalente al binario `wigolo`), evitando la risoluzione `npx` verso la cache globale.

---

## 5. `npx wigolo doctor` (da install locale)

Esito: **Overall: OK** — estratti chiave:

```
Data dir:        C:\Users\genna\.wigolo   (writable)
Browser engine:  chromium OK  firefox OK  webkit OK
ML reranker:     installed (cross-encoder)
Embeddings:      installed (fastembed BGE-small-en-v1.5)
LLM:             anthropic/openai/gemini/groq no key · Local LLM server detected
                 at http://localhost:11434 (Ollama)
Search engines:  18 adapter core, di cui 16 ok, 2 disabled (brave, github-code: richiedono key)
Core sqlite-vec: v0.1.9 loaded
Local cache:     27 URLs (dopo il batch di test)
Telemetry:       opt-in disabled
Overall:         OK
```

Note minori:

- `doctor` riporta "Python 3: not available" mentre `init` aveva rilevato Python 3.13.9:
  probabile ricerca del binario `python3` (su Windows il comando è `python`). Nessun impatto.
- `doctor` via `npx` puro (prima del workaround) mostrava le stesse mancanze di `init`.

---

## 6. Ingombro su disco

| Voce | Dimensione |
|---|---|
| `~/.wigolo` (modelli + cache + DB) | 222 MB |
| `%LOCALAPPDATA%\ms-playwright` (chromium + firefox + webkit) | 1.174 MB |
| **Totale runtime** | **~1,4 GB** (claim README: ~1,5 GB — ok) |
| `wigolo/node-test/node_modules` (solo installazione CLI, non runtime) | 707 MB |

---

## 7. Configurazione LLM locale (per research/agent)

```powershell
$env:WIGOLO_LLM_PROVIDER = "ollama"
$env:WIGOLO_LLM_MODEL     = "qwen3.5:4b"   # override del modello auto-picked
```

Ollama auto-pick senza `WIGOLO_LLM_MODEL` sceglierebbe `qwen3.6:35b` (priorità per prefisso),
troppo pesante per questo laptop; con `qwen3.5:4b` la sintesi di `agent` funziona (23 s).
Limite noto: la sintesi di `research` supera il timeout LLM fisso di 60 s — vedi
`REPORT-elaborazione.md` (C5).

---

## 8. Conclusione operativa

- **Percorso ufficiale `npx wigolo init` NON funziona end-to-end su Windows 11/Node 24**
  per le dipendenze native nel contesto `npx` (reranker/embeddings). Exit 0 ma setup 2/6.
- **Percorso funzionante**: `npm install wigolo` locale + `wigolo warmup --all` + `doctor` OK.
- Da segnalare agli autori (issue): `onnxruntime-common`/`onnxruntime-node` assenti
  nell'installazione `npx -y` su Windows.
