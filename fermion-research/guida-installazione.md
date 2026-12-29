# Guida all'Installazione di Neutrino-2 (`fermion-research`)

Questa guida utilizza **`uv tool`** per installare `fermion-research` in un ambiente Python isolato, evitando di inquinare il Python di sistema.

---

## 1. Installazione (Windows, Linux, macOS)

### Metodo consigliato: `uv tool`
```bash
uv tool install fermion-research
```
Se devi aggiornare in seguito:
```bash
uv tool upgrade fermion-research
# oppure:
fermion update
```

Gli eseguibili installati (`fermion`, `collider`, `phonon`, `phonon-1`, `phonon-2`) vengono collegati in `~/.local/bin` (su Windows `%USERPROFILE%\.local\bin`). Verifica che questa cartella sia nel `PATH`.

### Alternativa isolata: `uv venv`
Utile se preferisci tenere l'installazione in una cartella di progetto specifica:
```bash
uv venv .venv
# Linux / macOS:
source .venv/bin/activate
# Windows PowerShell:
# .\.venv\Scripts\Activate.ps1
uv pip install fermion-research
```

### Nota importante per Windows (`fermion-research >= 0.3.46`)
- Il pacchetto distribuisce wheel native `win_amd64` per **Python 3.10–3.15**.
- **Non è più necessario installare PyTorch** né il CUDA Toolkit completo né Visual Studio.
- Al primo avvio su GPU NVIDIA, `fermion` scarica automaticamente **`cuBLAS`** (~553 MB, verificato SHA-256) in `~/.fermion/cuda/`. Per ambienti offline è disponibile l'extra `fermion-research[cuda]`.

---

## 2. Verifica dell'installazione

```bash
fermion --version
fermion doctor
```

Cosa controlla `fermion doctor`:
- compatibilità hardware e backend disponibili (`cuda`, `metal`, `vulkan`, `cpu`);
- memoria GPU libera e finestra di contesto stimata per `fermion serve`;
- presenza e verifica dei pesi locali e della draft head;
- disponibilità della porta `8000`.

---

## 3. Primo avvio e percorsi di archiviazione

Al primo utilizzo (`fermion generate`, `fermion chat`, `fermion serve` o `fermion studio`), il runtime scarica e verifica via SHA-256:
1. I pesi di **Neutrino-2** (`~4,80 GB` su NVIDIA/CPU, `~4,84 GB` su Apple Silicon).
2. La **draft head** per lo speculative decoding (`~130 MB`).
3. Su Windows NVIDIA: **cuBLAS** (`~553 MB`, solo la prima volta).

| Contenuto | Percorso predefinito | Personalizzazione |
| :--- | :--- | :--- |
| Pesi del modello e draft head | `~/.fermion/models/` (Windows: `%USERPROFILE%\.fermion\models\`) | Variabile d'ambiente `FERMION_MODEL_DIR` |
| Libreria cuBLAS (Windows) | `~/.fermion/cuda/` (Windows: `%USERPROFILE%\.fermion\cuda\`) | Scaricata automaticamente |
| Stato e log di Fermion Studio | `~/.fermion/` | Generati automaticamente |

---

## 4. Gestione della VRAM e del contesto (es. GPU da 8 GB)

Il file `config.json` di Neutrino-2 dichiara come contesto nativo:
```json
"max_position_embeddings": 131072
```

Il flag `--ctx` accetta anche valori superiori (es. `256k`), ma oltre `131072` si esce dalla finestra nativa e aumenta sensibilmente l'uso di memoria.

### Strategie consigliate su una GPU da 8 GB

| Strategia | Variabile / Flag | Comportamento | Quando sceglierla |
| :--- | :--- | :--- | :--- |
| **Pure VRAM (default)** | `fermion serve neutrino-2` | `0/24` layer in RAM, ~`50K–68K` token con Fermion-KV 4-bit e draft head attiva | Massima velocità quando ~68K token bastano. |
| **Pure VRAM esteso** | `--kv fkv5 --no-spec` | `0/24` layer in RAM, fino a ~`88K` token su Ampere/Ada/Blackwell (senza draft head) | Zero offloading in RAM con contesto un po' più ampio. |
| **131K nativo (bilanciato)** | `N2_MOE_HOST_LAYERS=6` (o `7`) + `--ctx 131k` | `6–7/24` layer MoE in RAM di sistema (~0,9–1,1 GB), resto su GPU, draft head attiva | **Consigliata per coding agent (OpenCode)**: pieno contesto nativo 131K con ottimo margine di VRAM. |
| **256K forzato** | `N2_MOE_HOST_LAYERS=15..17` + `--ctx 256k` | Oltre metà dei layer in RAM (~2,4–2,7 GB) | Solo test sperimentali; più lento e oltre il limite nativo `131072`. |

> **Nota**: se hai 16 GB o più di VRAM (o un Mac Apple Silicon con 16 GB+ unificati), `--ctx 131k` non richiede offloading manuale in RAM.

---

## 5. Disinstallazione pulita

```bash
uv tool uninstall fermion-research
```
Se vuoi liberare anche i ~5,5 GB di pesi e cuBLAS:
```bash
# Linux / macOS
rm -rf ~/.fermion

# Windows PowerShell
Remove-Item -Recurse -Force "$env:USERPROFILE\.fermion"
```
