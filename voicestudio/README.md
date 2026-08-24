# VoiceStudio — studio vocale open-source, local-first (TTS con clonazione della voce)

[VoiceStudio](https://github.com/debpalash/VoiceStudio) (in precedenza
**OmniVoice-Studio**) è uno **studio vocale desktop open-source** per la
sintesi vocale e l'editing della voce: clonazione della voce a partire da una
clip, *voice design* da descrizione testuale, doppiaggio video, dettatura,
trascrizione e creazione di audiolibri — tutto **in locale**, senza account,
senza API key, senza abbonamento né metering d'uso.

Questa cartella raccoglie la documentazione sul progetto e sulla sua
**installazione e uso su questo setup** (Windows 11, installazione binaria
ufficiale, motore TTS **VoxCPM2** con clonazione della voce). È scritta nello
stile delle altre guide del laboratorio `ai-tools-lab`: verifica diretta
sull'installazione reale, trasparenza sui limiti, e confronti allo stesso
livello di dettaglio.

| Documento | Scopo |
| --- | --- |
| [`README.md`](README.md) | Guida principale: presentazione, architettura, installazione, quick start, guida di riferimento, troubleshooting |
| [`confronto-voicestudio-vs-voicebox.md`](confronto-voicestudio-vs-voicebox.md) | Confronto feature tra **VoiceStudio** e **Voicebox**, l'altro studio vocale locale usato in questo laboratorio |

---

## Sommario

[Panoramica](#panoramica) ·
[Perché VoiceStudio](#perché-voicestudio) ·
[Installazione su Windows](#installazione-su-windows) ·
[Quick Start](#quick-start) ·
[Guida di Riferimento](#guida-di-riferimento) ·
[Uso con agenti AI (API, MCP, skill)](#uso-con-agenti-ai-api-mcp-skill) ·
[Uso su Google Colab](#uso-su-google-colab) ·
[Troubleshooting](#troubleshooting) ·
[Limiti Noti](#limiti-noti) ·
[Riferimenti](#riferimenti)

---

## Panoramica

VoiceStudio è un'applicazione desktop **local-first** che unisce in un unico
studio le principali operazioni sulla voce sintetica:

- **Voice Cloning** — clona una voce da una clip di **~3 secondi**, zero-shot,
  in **646 lingue** (il modello di sintesi di default è `k2-fsa/OmniVoice`).
- **Voice Design** — crea una voce da una **descrizione testuale** (genere,
  età, accento, intonazione, stile, dialetto) senza alcun campione audio.
- **Video Dubbing** — trascrive → traduce → rigenera la voce → esporta in MP4,
  interamente in locale.
- **Audiobook / Stories** — import di EPUB/PDF, editor a più voci, export `.m4b`.
- **Dictation** — widget di dettatura (`Ctrl`/`Cmd`+`Spazio`) in qualunque app.
- **Trascrizione** (ASR), **isolation vocale** (Demucs), **diarizzazione**
  parlante (Pyannote + WhisperX), **batch queue**, **watermark AI** (AudioSeal).

Tutto il flusso core gira sulla tua macchina. I servizi di rete (worker GPU
remoti, backend remoto, endpoint ASR OpenAI-compatibile) sono **opt-in espliciti**.

> **Attenzione: beta attiva.** Il progetto dichiara esplicitamente che *"le cose
> possono rompersi tra una release e l'altra"*; per le correzioni più recenti
> consiglia di girare da sorgente. La versione installata in questo laboratorio
> è la **0.5.0** (release del 2026-08-13, la "release di rinominazione").

### Scheda tecnica sintetica

| Voce | Valore |
| --- | --- |
| **Repo** | `https://github.com/debpalash/VoiceStudio` |
| **Autore** | Debpalash (modello TTS core: Han Zhu) |
| **Licenza** | **AGPL-3.0** (free, anche per uso commerciale; licenza commerciale opzionale per l'embedding closed-source). Il modello TTS `omnivoice/` resta Apache-2.0 upstream |
| **Versione installata** | 0.5.0 |
| **Piattaforme** | macOS · Windows · Linux (installer binario) · Docker · sorgente |
| **Architettura** | Shell **Tauri v2** (Rust) + UI **React** + backend **Python/FastAPI** sidecar su `localhost:3900` |
| **Engine TTS** | **16** (VoiceStudio/OmniVoice di default + CosyVoice 3, GPT-SoVITS, **VoxCPM2**, MOSS-TTS-Nano, KittenTTS, MLX-Audio, Sherpa-ONNX, IndexTTS 2.5, OmniVoice GGUF, OmniVoice subprocess, PocketTTS, Supertonic 3, MOSS-TTS-v1.5, dots.tts, Confucius4-TTS) |
| **Engine ASR** | **11** (WhisperX di default + Faster-Whisper, MLX Whisper, PyTorch Whisper, Parakeet TDT, Moonshine, FunASR, sherpa-onnx, ecc.) |
| **Lingue TTS** | 646 |
| **GPU** | CUDA · Apple Silicon MPS · ROCm (Linux, opt-in) · CPU (obbligatoria minima 4 GB VRAM; con ≤8 GB offload automatico del TTS su CPU) |

---

## Perché VoiceStudio

Nel contesto di questo laboratorio VoiceStudio interessa per tre motivi:

1. **È local-first e gratuito** — il flusso core non richiede account, API key
   né quota: i dati (testi, audio, voci, progetti) non lasciano la macchina.
2. **Espone più interfacce da agente AI** — API **OpenAI-compatibile** su
   `localhost:3900/v1`, **server MCP** (tool per agenti: `generate_speech`,
   `clone_voice`, `transcribe`, ecc.) e **skill** per Claude Code / Codex /
   opencode via `npx skills add debpalash/omnivoice-studio`.
3. **Gira anche su Colab** — a differenza di Voicebox (solo desktop), il
   progetto pubblica un notebook ufficiale che avvia l'app completa — web UI
   inclusa — su una T4 gratuita. È esattamente l'uso fatto in questo laboratorio
   (vedi [Uso su Google Colab](#uso-su-google-colab)).

---

## Installazione su Windows

### Installazione binaria (quella usata in questo laboratorio)

Il modo più semplice è l'**installer ufficiale MSI** (x64) dalla pagina
[Releases](https://github.com/debpalash/VoiceStudio/releases/latest). Su questo
setup l'app è stata installata in:

```
C:\Program Files\VoiceStudio\
├── omnivoice-studio.exe      # avvio dell'app
├── uv.exe                    # gestore Python incluso (runtime bootstrap)
├── ffmpeg.exe / ffprobe.exe  # audio/video
└── _up_\                     # venv Python "gestito" dell'app
```

Al **primo avvio** l'app esegue un bootstrap: installa `uv` + un **venv Python
isolato** e scarica il modello TTS di default. I dati di runtime e i modelli
vivono in cartelle dedicate (non nella cartella di programma):

| Cosa | Percorso (su questo setup) |
| --- | --- |
| Config impostazioni | `%APPDATA%\com.debpalash.omnivoice-studio\config.json` |
| Progetto backend (sorgente) | `%LOCALAPPDATA%\com.debpalash.omnivoice-studio\project\` |
| Cache modelli HuggingFace | `%LOCALAPPDATA%\OmniVoice\hf_cache\` |
| Dati utente (voci, output, DB) | `%APPDATA%\OmniVoice\` (`voices\`, `outputs\`, `omnivoice.db`, `omnivoice.log`) |

> **Nota sulla rinominazione.** VoiceStudio si chiamava *OmniVoice-Studio*: il
> bundle identifier, la cartella dati e i percorsi Docker sono rimasti
> `com.debpalash.omnivoice-studio` / `OmniVoice`. Non "ripulire" queste cartelle
> credendo siano residue di un'altra app.

**Verifica dell'installazione.** Dopo l'avvio, la barra di stato mostra il
motore TTS attivo. In questo laboratorio il motore attivo è **VoxCPM2**
(`prefs.json` → `"tts_backend": "voxcpm2"`) e il modello risulta residente in
memoria (nei log: *"single-engine eviction: freed ['omnivoice'] (keeping
voxcpm2)"* e *"Loading VoxCPM2 from openbmb/VoxCPM2"*).

### Requisiti di sistema

| | **Minimo** | **Consigliato** |
| --- | --- | --- |
| **OS** | Windows 10, macOS 13.3+ (Apple Silicon), Ubuntu 24.04+ | 64-bit moderno |
| **RAM** | 8 GB | 16 GB+ |
| **VRAM (GPU)** | 4 GB (con ≤8 GB offload TTS su CPU) | 8 GB+ (NVIDIA RTX 3060+) |
| **Disco** | 10 GB liberi (modelli + cache) | 20 GB+ SSD |
| **Python** | 3.10+ (gestito da `uv`) | 3.11–3.12 |
| **GPU** | Opzionale — la CPU basta | CUDA · MPS · ROCm (solo Linux) |

### Installazione da sorgente (per la beta / per fix recenti)

Il progetto è sviluppato con **`uv`**. Il README ufficiale dichiara che, essendo
una beta attiva, *"per le correzioni più recenti gira da sorgente"*:

```powershell
git clone https://github.com/debpalash/VoiceStudio
cd VoiceStudio
uv sync --extra supertonic    # extra opzionali secondo necessità
uv run python backend/main.py
```

> **Python: ambienti isolati.** La guida di laboratorio richiede di non
> inquinare l'ambiente globale: `uv` crea e usa il venv di progetto
> automaticamente, quindi è già in linea con la prassi del repo.

---

## Quick Start

1. **Avvia** VoiceStudio (menu Start → VoiceStudio).
2. **Clone una voce**: nella workspace **Voice**, registra o carica una clip di
   **5–15 secondi** di parlato continuo e naturale (vedi [Suggerimenti per la
   clonazione](#suggerimenti-per-la-clonazione)).
3. **Scegli il motore TTS**: in **Model Catalogue → Engines** seleziona
   **VoxCPM2** (o usa `Ctrl`/`Cmd`+`E` da qualsiasi workspace). La scelta vale
   ovunque avvenga la sintesi.
4. **Genera**: scrivi il testo e premi *Generate*. Se il motore supporta
   l'istruzione, puoi guidare emozione/intonazione inline.
5. **Esporta**: l'output è salvabile come file audio; le voci sono esportabili
   come profilo portabile `.ovsvoice`.

### Suggerimenti per la clonazione

VoiceStudio usa la clonazione **zero-shot**: la clip è un *prompt* su cui il
modello si condiziona, non viene mai usata per il training. Il README ufficiale
è esplicito: **ciò che conta è la qualità della clip, non la sua lunghezza**.
Per un clone fedele:

- registra **5–15 secondi** di parlato continuo e naturale;
- parla **vicino al microfono**, in una stanza **silenziosa**, senza riverbero
  né musica;
- **un solo parlante**, nello **stile e nel ritmo** che vuoi clonare (il clone
  copia la tua *dizione*, non solo il timbro).

Il target del pipeline di doppiaggio è ~8 s con hard-cap a 15 s.

---

## Guida di Riferimento

### Architettura

Una shell **Tauri v2** (Rust) racchiude una UI **React** e un **backend
Python/FastAPI** che gira come sidecar locale su `localhost:3900`. Tutto gira
sulla tua macchina per default; le uniche vie di rete sono quelle in cui fai
opt-in (worker GPU remoti, backend remoto, endpoint ASR OpenAI-compatibile).

```
┌───────────────────────────────────────────────────────────────────┐
│  Tauri v2 shell — Rust                                             │
│  stato finestra · hotkey dettatura globale · tray · auto-update    │
│  bootstrap primo avvio (uv + venv Python)                          │
├───────────────────────────────────────────────────────────────────┤
│  Frontend — React + Vite                                           │
│  Studio · Dub · Stories · Audiobook · Gallery · Catalogue ·        │
│  Dictation · Batch · Diagnostics   —  Zustand store · WS bus       │
│                      IPC / HTTP + WS                               │
├───────────────────────────────────────────────────────────────────┤
│  Backend — FastAPI sidecar @ localhost:3900                        │
│  100+ endpoint REST · streaming SSE + WebSocket ·                  │
│  SQLite + Alembic (omnivoice_data/) · API OpenAI-compatibile       │
├──────────┬──────────┬──────────┬──────────┬────────────────────────┤
│ TTS ×16  │ ASR ×11  │ Demucs   │ Pyannote │ AudioSeal              │
│ clone /  │ WhisperX │ vocal    │ speaker  │ watermark              │
│ design   │ +10      │ isolation│ diarizz. │ embed / detect         │
├──────────┴──────────┴──────────┴──────────┴────────────────────────┤
│  Routing engine — preflight GPU per engine, nessun fallback CPU    │
│  silenzioso · CUDA · MPS · ROCm (Linux) · CPU (auto-detect)        │
└───────────────────────────────────────────────────────────────────┘
```

### Motori TTS (16) — i rilevanti per questo laboratorio

| Engine | Lingue | Clone | Instruct | Windows | Licenza |
|--------|:------:|:-----:|:--------:|:-------:|:-------:|
| **VoiceStudio** (default, k2-fsa/OmniVoice) | 600+ | ✅ | ✅ | ✅ CUDA/CPU | Built-in |
| **VoxCPM2** | 30 | ✅ | ✅ | ✅ CUDA/CPU | Apache-2.0 |
| **CosyVoice 3** | 9+18 dialetti | ✅ | ✅ | ✅ CUDA/CPU | Apache-2.0 |
| **GPT-SoVITS** | 5 | ✅ | — | ✅ CUDA/CPU | MIT |
| **MOSS-TTS-Nano** | 20 | ✅ | — | ✅ CUDA/CPU | Apache-2.0 |
| **KittenTTS** | Inglese | — | — | ✅ CPU | MIT |
| **IndexTTS 2.5** | ZH·EN·JA·ES·AR | ✅ | — | ✅ CUDA | Bilibili¹ |
| **PocketTTS** | EN·FR·DE·PT·IT·ES | ✅ | — | ✅ CPU | CC-BY-4.0 (gated) |

¹ IndexTTS 2.5 richiede una licenza scritta Bilibili oltre certe soglie di
utenza/fatturato — rivedere la licenza del modello prima di abilitare il sidecar.

> **Clone importa oltre alla generazione singola**: il **Video Dubbing** (e ogni
> job Batch con voce fissata) richiede la clonazione da reference audio per
> preservare l'identità del parlante. Scegliere un engine *senza* clone
> (KittenTTS, Sherpa-ONNX, Supertonic 3) come motore attivo fa fallire quei job
> **subito** con un messaggio chiaro, invece di sostituire silenziosamente la
> voce.

> **CUDA** = GPU-accelerato · **MPS** = Apple Silicon Metal · **CPU** = ovunque,
> più lento sui modelli grandi · ⚡ = lazy-registered (installato al primo uso).

### VoxCPM2 — il motore TTS attivo

**VoxCPM2** (`openbmb/VoxCPM2`, OpenBMB) è il motore di sintesi configurato come
attivo in questo laboratorio (vedi `prefs.json`). Punti salienti verificati
nell'installazione:

- **30 lingue**, clonazione **zero-shot** e supporto **instruct** (guida di
  emozione/intonazione inline);
- **48 kHz di uscita** "studio" (contro i 24 kHz di OmniVoice) — il log della
  codebase nota esplicitamente che VoxCPM2 renderizza a 48 kHz;
- **Voice Design** unico: crea voci da una descrizione testuale
  (`generate_from_description()`);
- licenza **Apache-2.0**;
- richiede il pacchetto Python **`voxcpm>=2.0.3`** (la 2.0.3 ha corretto la
  qualità audio su Apple Silicon; è anche il floor indicato nell'app). In questa
  installazione è presente **`voxcpm==2.0.3`** nel venv di progetto.

Nell'adapter (`backend/services/tts_backend.py`, classe `VoxCPM2Backend`):
- la clip di riferimento viene **preparata** (trim del silenzio ai bordi +
  cap a 30 s) prima di essere passata al modello;
- il checkpoint è selezionabile con la variabile
  `OMNIVOICE_VOXCPM_MODEL` (default `openbmb/VoxCPM2`);
- se `voxcpm` non è installato (o è vecchio) l'engine mostra un **hint di
  installazione/upgrade** chiaro invece di crashare.

### API OpenAI-compatibile

VoiceStudio espone un **drop-in replacement** di OpenAI/ElevenLabs audio:
basta cambiare `base_url`, senza chiave né modifiche al codice:

```diff
- base_url="https://api.openai.com/v1"
+ base_url="http://localhost:3900/v1"
```

| Endpoint | Cosa fa |
| --- | --- |
| `POST /v1/audio/speech` | TTS — testo in; `mp3`/`opus`/`aac`/`flac`/`wav`/`pcm` out. `model`: `tts-1`/`tts-1-hd` (engine attivo) o uno specifico (`voxcpm2`, `cosyvoice`, …). `voice`: ID profilo clonato, `default`, o nome OpenAI (`alloy`, …). Supporta `speed` |
| `POST /v1/audio/transcriptions` | STT — file audio in; `json`/`text`/`verbose_json`/`srt`/`vtt` out (`verbose_json` aggiunge i word-level timing). `whisper-1` mappa sul tuo engine ASR attivo |
| `GET /v1/audio/voices` | Estensione VoiceStudio — elenca i profili voce e gli engine, così i client possono scoprire i tuoi cloni |

Esempio con la tua voce clonata:

```python
from openai import OpenAI
client = OpenAI(base_url="http://localhost:3900/v1", api_key="none")  # stringa qualsiasi, nessuno la verifica

# Trova i tuoi cloni: GET /v1/audio/voices elenca gli ID profilo
with client.audio.speech.with_streaming_response.create(
        model="tts-1", voice="<profile-id>", input="Fatto sulla mia macchina.") as r:
    r.stream_to_file("speech.wav")

# STT
print(client.audio.transcriptions.create(model="whisper-1", file=open("clip.wav", "rb")).text)
```

> L'intera superficie REST (100+ endpoint) è consultabile dentro l'app:
> **Settings → OpenAPI Reference** (Scalar-powered), o il pulsante `{}` in
> footer. Il backend è **loopback-only e non autenticato** di default; per
> chiamarlo da un'altra macchina serve un PIN di condivisione o una API key.

### Modelli e cache

Il catalogo modelli è gestito da `backend/config/models.yaml` (sorgente di
verità) e dal **Model Catalogue** nell'app. Su questo setup la cache HF
(`%LOCALAPPDATA%\OmniVoice\hf_cache\`) contiene, tra gli altri:

- `k2-fsa/OmniVoice` (il TTS di default, ~2,4 GB);
- `openbmb/VoxCPM2` (il motore attivo);
- `KittenML/kitten-tts-mini-0.8`;
- modelli ASR: `openai/whisper-large-v3-turbo`, `Systran/faster-whisper-large-v3`,
  `csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8`.

I profili voce clonati sono salvati come WAV in
`%APPDATA%\OmniVoice\voices\` e referenziati dal DB `omnivoice.db`.

---

## Uso con agenti AI (API, MCP, skill)

VoiceStudio è pensato per essere pilotato da agenti AI in tre modi
complementari:

1. **API OpenAI-compatibile** — vedi sopra; qualunque SDK OpenAI punta a
   `localhost:3900/v1`.
2. **Server MCP** — il backend espone tool per agenti. In standalone:
   ```powershell
   uv run python -m backend.mcp_server          # trasporto stdio (Claude Desktop)
   uv run python -m backend.mcp_server --sse    # trasporto SSE (agenti remoti)
   ```
   Tool esposti: `generate_speech` (testo → WAV, clone o design),
   `clone_voice` (audio base64 → nuovo profilo), `transcribe` (audio → testo),
   `list_voices`, `list_languages`, `list_personalities`, `check_health`.
   Risorse esposte: `voice://{profile_id}`, `history://recent`.
3. **Skill per agenti** — un comando installa la skill per Claude Code, Codex,
   Cursor, Grok, Kimi e **opencode**:
   ```sh
   npx skills add debpalash/omnivoice-studio
   ```
   Installa due skill: **`omnivoice`** (genera parlato — incluse le tue voci
   clonate — e trascrive audio, gratuito e offline) e **`oss-maintainer`**.

---

## Uso su Google Colab

A differenza di Voicebox (solo desktop), VoiceStudio pubblica un **notebook
ufficiale** che avvia l'app completa — **web UI inclusa** — su una T4 gratuita
di Colab, senza tunnel né API key:

- Notebook ufficiale: `notebooks/OmniVoice_Studio_Colab.ipynb` (badge *Open in
  Colab* nel README del progetto).

Questo è l'uso che ha motivato la scelta di VoiceStudio in questo laboratorio:
un progetto Colab che realizza **presentazioni animate di concetti matematici
con Manim** e **traccia audio sintetica con la propria voce** usando VoiceStudio
con **VoxCPM2**. Su Colab il flusso tipico è:

1. aprire il notebook su una runtime con GPU (T4);
2. installare VoiceStudio da sorgente con `uv` (o usare il notebook ufficiale);
3. caricare la clip di riferimento della voce e clonarla (o usare il voice
   design);
4. generare i segmenti audio con VoxCPM2 a 48 kHz;
5. rendere le scene Manim e unire video + traccia audio.

> **Nota sull'hardware Colab.** La T4 gratuita ha 16 GB di VRAM: VoxCPM2 e
> OmniVoice ci stanno, ma se la memoria è scarsa l'app suggerisce di scaricare
> un engine non in uso (log: *"Low GPU memory … Loading another model may run
> out of VRAM"*). Il Model Catalogue permette di liberare il modello residente.

---

## Troubleshooting

> Prima di ogni intervento: **Settings → About → "Run self-check"** (oppure
> `uv run python backend/main.py --diagnose --deep`), poi leggerne l'esito.
> "Save diagnostic bundle" impacchetta i log ripuliti per un bug report.

### 1. Il motore VoxCPM2 non parte dopo l'installazione del modello (il problema riscontrato in questo laboratorio)

**Sintomo.** Il modello `openbmb/VoxCPM2` risulta installato (vedi la cache HF),
ma l'engine non parte: l'app segnala che `voxcpm` non è disponibile o carica un
engine diverso.

**Causa.** L'adapter VoxCPM2 non è un modello "a sé", ma richiede il **pacchetto
Python** `voxcpm` installato nell'ambiente Python dell'app. L'hint mostrato
nell'app è:

```
pip install "voxcpm>=2.0.3"
```

Su un'installazione **binaria**, il backend gira dentro un **venv Python
"gestito"** dall'app (`C:\Program Files\VoiceStudio\_up_\...`). Il problema è
documentato nella stessa codebase: un `pip install` lanciato *dall'interfaccia*
(o da un terminale non allineato) può finire **nell'interprete sbagliato** —
l'app dice esplicitamente, per un caso analogo, che *"the UI's `pip install`
hint landed in the wrong interpreter on a managed venv"*. Quindi il modello c'è,
ma l'engine non lo vede.

**Soluzione usata in questo laboratorio.** Il workaround pratico è stato
**clonare il repo di VoxCPM2** (`openbmb/VoxCPM2`) e usarlo in modo diretto,
aggirando l'hint che atterra nell'interprete sbagliato. Il pacchetto
**`voxcpm==2.0.3`** è ora presente nel venv di progetto
(`%LOCALAPPDATA%\com.debpalash.omnivoice-studio\project\.venv\Lib\site-packages\voxcpm`),
e l'engine parte correttamente.

**Verifica.** Nei log (`%APPDATA%\OmniVoice\omnivoice.log`) devono comparire
righe del tipo:

```
Loading VoxCPM2 from openbmb/VoxCPM2
single-engine eviction: freed ['omnivoice'] (keeping voxcpm2)
```

e `prefs.json` deve contenere `"tts_backend": "voxcpm2"`.

**Prevenzione (da sorgente).** Lavorando da sorgente con `uv`, il pacchetto va
aggiunto al venv di progetto e non all'interprete globale:

```powershell
uv pip install "voxcpm>=2.0.3"
```

### 2. Aggiornamenti che "cancellano" gli engine aggiunti

La release 0.5.0 ha corretto un problema per cui un aggiornamento dell'app
cancellava gli engine opzionali installati via `pip` nell'ambiente dell'app
(VoxCPM2, KittenTTS) perché il sync delle dipendenze rimuoveva tutto ciò che non
era nel lockfile. Ora gli aggiornamenti di routine **lasciano intatte** le tue
aggiunte; il percorso di riparazione ("Clean & Retry") ripristina lo stato
esatto noto-buono. Se dopo un aggiornamento VoxCPM2 sparisce, riinstallare il
pacchetto come al punto 1.

### 3. VRAM insufficiente

Sintomo: *"Low GPU memory: X GB free. Loading another model may run out of
VRAM"*. Con ≤8 GB di VRAM l'app offloada automaticamente il TTS su CPU. Se vuoi
tenere più engine residenti, nel **Model Catalogue → Models** scarica quelli non
in uso. I modelli rimangono in VRAM anche quando non sono l'engine attivo (per
uno switch immediato) e vengono etichettati "not active — safe to unload".

### 4. Engine "clone-less" e doppiaggio/batch che falliscono

Scegliendo un engine senza clonazione (KittenTTS, Sherpa-ONNX, Supertonic 3) il
**Video Dubbing** o un batch con voce fissata fallisce subito con un messaggio
che elenca gli engine che supportano il clone — non c'è un fallback silenzioso.

### 5. Download modelli lenti o bloccati

VoiceStudio usa `huggingface_hub` con il percorso di download **Xet**
(`hf-xet`, parallel byte-range) per i modelli supportati. Su reti limitate o
dietro proxy si può:
- configurare un **mirror HF** (`hf_endpoint_auto` in `prefs.json` ha già
  rilevato `https://hf-mirror.com` come alternativa raggiungibile);
- impostare endpoint/mirror nelle impostazioni del Model Catalogue.

### 6. Lo script/guida di disinstallazione

VoiceStudio è completamente locale: disinstallare significa eliminare l'app più
le cartelle dati. Su Windows:
`scripts\uninstall.ps1` — prima stampa ogni cartella con la dimensione (dry-run),
poi elimina con `--yes`. I percorsi completi sono in `docs/install/uninstall.md`.

---

## Limiti Noti

- **Beta attiva.** Le API e le feature possono cambiare tra release; alcuni
  percorsi (es. worker GPU remoti che mandano i job dal pulsante Synthesize)
  risultano ancora in sviluppo.
- **macOS Intel non supportato** per il backend locale (PyTorch non pubblica più
  wheel per Intel-Mac): solo backend remoto.
- **AMD ROCm** è Linux-only e opt-in; su **Windows** le GPU AMD/Ryzen AI sono
  solo CPU.
- **Clonazione zero-shot, non fine-tuning.** Il clone copia la *dizione* e il
  timbro dalla clip, ma non "addestra" la tua voce; clip più lunghe non
  migliorano la fedeltà oltre una soglia breve. Per fedeltà "allenata" serve
  il fine-tuning offline (documentato in `docs/data_preparation.md` +
  `docs/training.md`), non un pulsante nell'app.
- **Engine pesanti** (MOSS-TTS-v1.5 ~16 GB, dots.tts ~9 GB, Confucius4) girano
  in venv isolati da un clone locale; dots.tts non ha supporto Windows.
- **Privacy/telemetria**: nessun dato inviato finché non dai un consenso
  esplicito (schermata al primo avvio); se accetti, vengono inviate statistiche
  anonime e prive di contenuti (engine, lingua, tempi, *conteggi*, non il testo
  né l'audio), limitate da una allowlist nel codice.
- **Licenza AGPL-3.0**: uso commerciale gratuito, ma se **modifichi** VoiceStudio
  e lo offri ad altri via rete devi condividere la sorgente modificata alle
  stesse condizioni.

---

## Riferimenti

- Repo: `https://github.com/debpalash/VoiceStudio`
- Sito/documentazione: `https://voicestudio.sh` · `https://voicestudio.sh/docs`
- Release usata: `v0.5.0` (2026-08-13)
- Modello TTS di default: `k2-fsa/OmniVoice` (upstream Apache-2.0)
- Motore attivo in laboratorio: `openbmb/VoxCPM2` (OpenBMB, Apache-2.0)
- Confronto con Voicebox: [`confronto-voicestudio-vs-voicebox.md`](confronto-voicestudio-vs-voicebox.md)
- Installazione/riparazione backend CUDA di Voicebox: [`../voicebox/voicebox-cuda-install/README.md`](../voicebox/voicebox-cuda-install/README.md)
