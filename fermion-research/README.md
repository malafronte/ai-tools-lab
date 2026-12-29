# Fermion Research — Neutrino-2

> Guida pratica e pubblica per installare, configurare e usare **[Neutrino-2](https://www.fermionresearch.com/research/neutrino-2/)** in locale con **`fermion-research`**: chat nel browser (Fermion Studio), chat da terminale, server OpenAI-compatibile, agente **Fermion Collider** e integrazione con **OpenCode**.

---

## Cos'è Neutrino-2

**Neutrino-2** è un modello di reasoning da **26,4 miliardi di parametri** con architettura *looped*, compresso da [Fermion Research](https://www.fermionresearch.com/research/neutrino-2/) fino a **4,80 GB** (~10,87× più piccolo dei pesi 16-bit da 52,14 GB e ~4× più piccolo della release ufficiale da 19,53 GB di `Inkling-2-Mini`).

Punti chiave dichiarati dalla scheda tecnica ufficiale:
- **Qualità**: mantiene il **98,8%** dell'accuratezza media su nove benchmark rispetto alla release ufficiale (86,97% vs 88,01%), pareggiando `MATH-500` e superandola su `HumanEval+`, `BFCL` e `MGSM`.
- **Contesto nativo**: **`131.072` token (131K)** grazie a **Fermion-KV** (cache KV compressa a 4-bit / v5).
- **Speculative decoding**: draft head dedicata (~130 MB) che accelera la generazione senza cambiare l'output (verifica token per token).
- **Runtime unico (`fermion-research`)**: una sola installazione fornisce CLI (`fermion`), UI web (`fermion studio`), server API OpenAI-compatibile (`fermion serve`) e agente locale con supporto MCP (`collider`).

---

## Architettura d'insieme

```mermaid
flowchart TD
    U["Utente"] -->|"Browser UI"| ST["Fermion Studio (http://127.0.0.1:8000/)"]
    U -->|"Terminale"| CH["fermion chat neutrino-2"]
    U -->|"Coding agent"| OC["OpenCode (fermion-research/neutrino-2)"]
    U -->|"Agente MCP"| CO["Fermion Collider (collider)"]
    U -->|"SDK / cURL"| API["Client OpenAI-compatibili"]

    ST --> SRV["fermion serve neutrino-2 (:8000/v1)"]
    CH -->|"Riutilizza se attivo"| SRV
    OC -->|"POST /v1/chat/completions"| SRV
    CO -->|"Tool calling + MCP"| SRV
    API --> SRV

    subgraph BE["Backend nativi di fermion-research"]
        direction TD
        CUDA["NVIDIA CUDA (Windows / Linux)"]
        METAL["Apple Silicon Metal 4 (macOS)"]
        VK["AMD / Intel GPU (--backend vulkan)"]
        CPU["Solo CPU (--backend cpu)"]
    end

    SRV --> BE
```

---

## Requisiti hardware

| Piattaforma | Requisiti e note |
| :--- | :--- |
| **Windows 10/11 o Linux + GPU NVIDIA** | Architettura Turing o successiva (RTX 20/30/40/50, T4, L4, A100, H100). Con **6 GB VRAM**: offloading automatico in RAM (contesto ridotto). Con **8 GB VRAM**: ~32K–68K interamente in VRAM, oppure **131K nativo** con offloading parziale in RAM (`N2_MOE_HOST_LAYERS`). Con **16 GB+ VRAM**: pieno 131K interamente in GPU. |
| **Apple Silicon (macOS)** | Chip serie M con **16 GB+** di memoria unificata (Metal 4). Consigliato `--kv auto` (Balanced a 32K/65K, Compact a 131K). |
| **GPU AMD / Intel** | Supporto tramite `--backend vulkan` (Vulkan 1.2/1.3, Linux x86_64 e Windows x64). |
| **Solo CPU** | Supportato tramite `--backend cpu` con almeno **6 GB di RAM libera** (velocità scalata sui core disponibili). |

> **Spazio su disco**: ~6 GB complessivi (pacchetto `fermion-research`, pesi da ~4,80 GB, draft head da ~130 MB e, su Windows NVIDIA, libreria `cuBLAS` da ~553 MB).

---

## Licenze (trasparenza)

| Componente | Licenza | Termini principali |
| :--- | :--- | :--- |
| **CLI `fermion` e agente `collider`** | **Apache-2.0** | Open source, uso libero. |
| **Pesi `Neutrino-2` e runtime nativi** | **Fermion Community License 1.1** | Gratuiti per uso personale, ricerca, didattica e aziende con < 1M USD di ricavi e < 1M USD di finanziamenti (registrazione una tantum). Licenza commerciale richiesta oltre tali soglie. |

Verifica sempre i termini aggiornati sulla [scheda ufficiale del modello](https://huggingface.co/FermionResearch/Neutrino-2) prima dell'uso in produzione aziendale.

---

## Struttura di questa cartella

| File | Contenuto |
| :--- | :--- |
| [`guida-installazione.md`](guida-installazione.md) | Installazione isolata con `uv tool` (Windows/Linux/macOS), percorsi cache, `fermion doctor`, gestione VRAM/contesto (incluso 131K su 8 GB), aggiornamento e disinstallazione. |
| [`configurazione-e-integrazioni.md`](configurazione-e-integrazioni.md) | Server OpenAI-compatibile (`fermion serve`), configurazione **OpenCode**, **Fermion Collider**, client Python/cURL e script wrapper riutilizzabili. |
| [`casi-d-uso-e-comandi.md`](casi-d-uso-e-comandi.md) | Tabella decisionale (`studio` vs `chat` vs `serve` vs `collider` vs `generate`), comandi pronti copia-e-incolla per ogni scenario e troubleshooting rapido. |

---

## Quick Start in 60 secondi

```bash
# 1. Installa in ambiente Python isolato con uv (consigliato)
uv tool install fermion-research

# 2. Verifica hardware, backend e stato dei pesi
fermion doctor

# 3. Avvia Fermion Studio (chat nel browser + API su http://127.0.0.1:8000/v1)
#    Al primo avvio scarica e verifica via SHA-256 i pesi (~4,8 GB) e la draft head (~130 MB)
fermion studio neutrino-2

# 4. Quando hai finito, chiudi il server e libera la VRAM
fermion studio --stop
```

---

## Riferimenti ufficiali

- Articolo di rilascio: [fermionresearch.com/research/neutrino-2/](https://www.fermionresearch.com/research/neutrino-2/)
- Documentazione ufficiale: [fermionresearch.com/docs/](https://www.fermionresearch.com/docs/)
- Pesi su Hugging Face: [FermionResearch/Neutrino-2](https://huggingface.co/FermionResearch/Neutrino-2)
- Pacchetto PyPI: [fermion-research](https://pypi.org/project/fermion-research/)
- Agente open source: [fermionresearch/collider](https://github.com/fermionresearch/collider)
