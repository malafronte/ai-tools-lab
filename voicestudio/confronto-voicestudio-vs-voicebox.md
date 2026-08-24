# VoiceStudio vs Voicebox — confronto feature

VoiceStudio e Voicebox sono i due **studi vocali local-first** usati in questo
laboratorio. Entrambi fanno clonazione della voce, sintesi, e girano in locale,
ma hanno filosofia, motori e casi d'uso diversi. Questo confronto li mette allo
stesso livello di dettaglio, coerente con lo stile del laboratorio.

| | **VoiceStudio** | **Voicebox** |
| --- | --- | --- |
| **Repo / autore** | [`debpalash/VoiceStudio`](https://github.com/debpalash/VoiceStudio) | [`jamiepine/voicebox`](https://github.com/jamiepine/voicebox) |
| **Ex "alias"** | OmniVoice-Studio | — |
| **Licenza** | **AGPL-3.0** (+ licenza commerciale opzionale) | GPL-3.0 (open-source) |
| **Approccio** | Studio "tutto-in-uno": clone, design, doppiaggio, audiolibri, dettatura, batch | Studio focalizzato su clonazione + sintesi + dettatura, con feature DAW-like |
| **Versioni in laboratorio** | 0.5.0 (2026-08-13) | 0.5.0 (backend CUDA) |
| **Piatteforme** | macOS · Windows · Linux · Docker · sorgente | macOS · Windows · Linux |
| **Gira su Colab?** | ✅ Notebook ufficiale (web UI su T4 gratuita) | ❌ Solo desktop |
| **Architettura** | Tauri v2 (Rust) + React + backend **FastAPI** su `localhost:3900` | Tauri + backend locale |

---

## Confronto per feature

### Motori e sintesi

| Feature | **VoiceStudio** | **Voicebox** |
| --- | --- | --- |
| **Engine TTS** | **16** (VoiceStudio/OmniVoice di default; VoxCPM2, CosyVoice 3, GPT-SoVITS, MOSS-TTS, KittenTTS, IndexTTS, PocketTTS, Supertonic, …) | Basato su **Qwen3-TTS** (backend CUDA/CPU nel lab) |
| **Engine ASR** | **11** (WhisperX di default, Parakeet, Moonshine, FunASR, sherpa-onnx, …) | Whisper-based |
| **Clonazione voce** | ✅ zero-shot da **~3 s** | ✅ sì |
| **Voice Design (da testo)** | ✅ unico (genere, età, accento, intonazione, stile, dialetto) | ❌ solo da reference audio |
| **Instruct / emozioni** | ✅ su engine che lo supportano (VoxCPM2, CosyVoice, OmniVoice) | Parziale |
| **Frequenza di uscita** | Fino a **48 kHz** (VoxCPM2) / 24 kHz (OmniVoice) | Variabile (backend CUDA) |
| **Lingue TTS** | **646** | Meno (dipende da Qwen3-TTS) |
| **Engine estendibili** | ✅ subclass `TTSBackend` (~50 righe) | ⚠️ meno permissivo |

### Editing e flussi di lavoro

| Feature | **VoiceStudio** | **Voicebox** |
| --- | --- | --- |
| **Video Dubbing** | ✅ completamente locale (transcribe → translate → re-voice → MP4) | Parziale/limitato |
| **Audiobook / Stories** | ✅ editor EPUB/PDF → `.m4b`, cast multi-voce | ❌ |
| **Dettatura** | ✅ widget globale (`Ctrl`+`Spazio`) + pulizia LLM locale | ✅ sì |
| **Isolation vocale** | ✅ (Demucs) | ❌ |
| **Diarizzazione parlante** | ✅ (Pyannote + WhisperX) | ❌ |
| **Batch queue** | ✅ (50 file, barre di progresso) | Limitato |
| **Watermark AI** | ✅ (AudioSeal) | ❌ |
| **Profili voce portabili** | ✅ export `.ovsvoice` | Parziale |

### Integrazione con agenti AI

| Feature | **VoiceStudio** | **Voicebox** |
| --- | --- | --- |
| **API OpenAI-compatibile** | ✅ `localhost:3900/v1` (`/v1/audio/speech`, `/v1/audio/transcriptions`, `/v1/audio/voices`) | ✅ simile |
| **Server MCP** | ✅ (`generate_speech`, `clone_voice`, `transcribe`, `list_voices`, `list_languages`, `list_personalities`, `check_health`) | ✅ (esiste `voicebox-mcp.exe` in installazione) |
| **Skill per agenti** | ✅ `npx skills add debpalash/omnivoice-studio` (Claude Code, Codex, Cursor, opencode) | Manuale |
| **Backend remoto / worker GPU** | ✅ worker GPU remoti con join code + QR | Limitato |

### Privacy, GPU e distribuzione

| Feature | **VoiceStudio** | **Voicebox** |
| --- | --- | --- |
| **Local-first di default** | ✅ core su macchina; online opt-in | ✅ |
| **GPU** | CUDA · MPS · ROCm (Linux) · CPU; offload automatico con ≤8 GB | CUDA · CPU (backend CUDA installato a parte nel lab) |
| **Telemetria** | Nessuna finché non dai consenso esplicito; comunque anonima e priva di contenuti | Minimal |
| **Requisiti minimi** | 8 GB RAM, 4 GB VRAM, 10 GB disco | Simili |
| **Installazione binaria** | ✅ MSI/AppImage/DMG | ✅ (nel lab: installazione + backend CUDA separato) |

---

## Quando scegliere l'uno o l'altro

**Scegli VoiceStudio se:**
- ti serve un **doppiaggio video** o **audiolibri/multi-voce** completamente in
  locale;
- vuoi **16 motori TTS** e poter passare tra loro (incluso **VoxCPM2** con voice
  design e 48 kHz);
- vuoi un **voice design da descrizione testuale** senza clip;
- vuoi **girare su Colab** o su una macchina senza GPU (offload automatico);
- vuoi **l'integrazione più ricca con agenti** (API + MCP + skill ufficiali);
- accetti la **licenza AGPL-3.0** e lo stato di **beta attiva**.

**Scegli Voicebox se:**
- vuoi un **backend CUDA robusto** (il laboratorio ha documentato
  l'installazione/riparazione del backend CUDA separato) e una pipeline di
  **clonazione + sintesi** essenziale e focalizzata, senza il "tutto-in-uno";
- preferisci un progetto più **maturo/stabile** per la sintesi pura, basato su
  Qwen3-TTS;
- non ti servono doppiaggio video, audiolibri, diarizzazione o isolation vocale;
- non ti serve girare su Colab.

---

## Verdetto del laboratorio

VoiceStudio e Voicebox sono **complementari** più che antagonisti:

- **Voicebox** è il punto di riferimento per una **sintesi vocale locale solida**
  con clonazione — la sua pipeline CUDA (e il relativo script di
  installazione/riparazione in questo repo) è matura. È la scelta conservativa
  per chi vuole solo "clone + genera".
- **VoiceStudio** copre un **perimetro molto più ampio** (doppiaggio, audiolibri,
  dettatura, batch, watermark, diarizzazione, 16 engine) ed è l'unico dei due a
  poter girare **su Colab**. È la scelta giusta quando serve l'**ecosistema
  completo** e l'**integrazione con agenti AI** (API + MCP + skill).

In questo laboratorio la scelta operativa è ricaduta su **VoiceStudio con
VoxCPM2**: la qualità percepita della clonazione (timbro ed espressioni vocali)
è molto buona, e la possibilità di usarlo in **Colab** per il progetto di
presentazioni animate Manim con traccia audio sintetica della propria voce non è
disponibile in Voicebox.

> **Trasparenza.** Le voci "feature" di Voicebox non documentate direttamente
> dall'installazione locale (es. doppiaggio/audiolibri) sono riportate come non
> disponibili o limitate in base alla natura del progetto (studio di sintesi
> focalizzato, non editor multi-flusso). Per i dettagli puntuali di Voicebox
> riferirsi al repo upstream e alla guida CUDA del laboratorio.
