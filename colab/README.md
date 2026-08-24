# Google Colab — laboratorio (cos'è, a cosa serve, limiti gratuiti)

Laboratorio su **Google Colab** come ambiente di calcolo cloud per notebook
Python, con attenzione al caso d'uso del laboratorio: riprodurre la pipeline
Manim+TTS (video narrato) **senza una GPU locale** e consentire a un **agente
AI** di operare su Colab. Questa cartella raccoglie cos'è Colab, i suoi limiti
d'uso gratuiti, una guida operativa e i findings sull'interazione con gli
agenti AI (CLI, skill e server MCP) — inclusi i workaround per Windows.

> **Trasparenza**: i limiti d'uso gratuiti di Colab **non sono pubblicati né
> garantiti** da Google (variano nel tempo). In questo README riportiamo la
> fonte ufficiale (FAQ) come riferimento e le cifre osservate/approximate
> come ordine di grandezza, dichiarate come tali.

---

## 1. Cos'è Google Colab

**Google Colaboratory** (Colab) è un servizio gratuito di Google che esegue
**notebook Jupyter nel cloud**, senza installare nulla in locale: serve solo un
browser e un account Google. Ogni sessione gira su una **VM Linux effimera**
(CPU, oppure GPU/TPU quando disponibili) e il lavoro vive in celle di codice
Python eseguibili una per una, con output visibile sotto la cella.

Caratteristiche di base:

- **nessuna installazione**: Python e le librerie principali sono già presenti;
  si installano pacchetti con `!pip install ...`;
- **celle interattive**: si scrive codice in celle, si esegue con
  <kbd>Shift</kbd>+<kbd>Enter</kbd>, l'output compare inline;
- **ambiente effimero**: la VM viene ricreata a ogni sessione → reinstallare i
  pacchetti e riscaricare i modelli a ogni nuova sessione (le celle devono
  essere **idempotenti**);
- **integrazione Google**: Drive, GCS, GitHub, Colab Enterprise, local runtime.

## 2. A cosa serve

Colab è pensato per il **calcolo interattivo** (notebook), non per servizi
sempre-on. Casi d'uso tipici:

- **didattica**: notebook autocontenuti per laboratori (caso del corso: il
  corsista apre il notebook da GitHub con un click e lo esegue);
- **ML/DL sperimentale**: training e tuning su GPU/TPU senza hardware locale;
- **prototipazione e riproducibilità**: pipeline complete (installazione → 
  generazione → render → test) dentro un unico notebook;
- **demo e valutazione** di tool per agenti AI (questo laboratorio).

Per il **progetto MOOC** Colab risolve il vincolo "il corsista non ha una GPU
locale": il notebook installa e avvia **VoiceStudio** nella stessa VM (unico
backend vocale eseguibile su Colab, vedi `agenti-ai.md`), genera la voce,
renderizza le scene Manim, monta video+SRT+fermate ed esegue i test.

## 3. Piani e modello a compute units

| Piano | Costo (indicativo 2026) | Compute units | Note |
| --- | --- | --- | --- |
| **Free** | €/¥ 0 | nessuna | GPU T4 condivisa **non garantita**, limiti dinamici |
| **Pro** | ~9,99 $/mese | ~100/mese | priorità GPU, run fino a 24 h (finché durano le unità) |
| **Pro+** | ~49,99 $/mese | ~500/mese | GPU premium, **background execution**, run continuo fino a 24 h |
| **Pay As You Go** | top-up da ~9,99 $/100 unità | a consumo | ricarica senza abbonamento |

Il sistema a **compute units** (introdotto da Google) significa che si compra
un **budget di calcolo**, non hardware riservato: una unità ≈ ~1 ora di un
runtime base, e consuma di più l'uso di GPU/TPU. **Quando le unità finiscono,
si torna automaticamente alle politiche del tier gratuito.**

## 4. Limiti del tier gratuito

### La fonte ufficiale (FAQ Colab, "Resource Limits")

La [FAQ ufficiale](https://research.google.com/colaboratory/faq.html) è
esplicita: Colab può offrire risorse gratuite proprio perché i limiti **non
sono garantiti e non sono pubblicati** — "usage limits as well as idle timeout
periods, maximum VM lifetime, GPU types available, and other factors vary over
time". I punti fermi dichiarati:

- **GPU ad accesso pesantemente ristretto** nel tier gratuito;
- **massimo 12 ore** di esecuzione per notebook (dipende da disponibilità);
- **idle timeout**: i runtime scadono se restano inattivi;
- **profilo memoria standard** (nessuna memoria alta nel gratuito);
- i tipi di GPU/TPU **variano nel tempo** e non sono garantiti.

### Ordine di grandezza osservato (2026, non ufficiale)

Dai test e dalle sintesi di terze parti (confermate dal confronto con la FAQ):

| Parametro | Free (osservato) | Pro / Pro+ |
| --- | --- | --- |
| GPU | T4 condivisa, **disponibilità non garantita** | T4/L4/A100 in base a disponibilità e unità |
| Durata massima sessione | ~12 h | fino a 24 h (Pro+ continuo, finché ci sono unità) |
| Idle timeout | ~90 min (varia) | più tollerante (idle solo se il codice termina) |
| Memoria | ~12–13 GB RAM | profilo high-RAM (disponibilità) |
| Notebook concorrenti | ~2 | più |
| Background execution | **no** | Pro+ |

### "Giornalieri/settimanali/mensili"?

Google **non pubblica** quote giornaliere/settimanali/mensili del tier gratuito
né uno **schema di reset** fisso: i limiti sono dinamici e dipendono da domanda
e profilo d'uso dell'account. In pratica si osservano finestre "a rotazione"
(più o meno orarie/giornaliere) in cui le GPU vengono negate se l'uso è stato
intenso. Come comportamento operativo consigliato (dalla stessa FAQ):

- usare la GPU **solo quando serve** (Runtime → Change runtime type →
  *Hardware Accelerator* → None per il resto);
- chiudere le schede Colab a lavoro finito;
- per usi prevedibili e ripetibili, considerare **Pay As You Go** (top-up) o
  risorse garantite via **GCP Marketplace / Colab Enterprise**.

## 5. Documenti di questa cartella

| Documento | Scopo |
| --- | --- |
| [`guida-colab.md`](guida-colab.md) | Guida operativa: come funziona Colab, come caricare/eseguire un notebook Python, riferimenti a tutorial e guide ufficiali |
| [`agenti-ai.md`](agenti-ai.md) | Interazione con Colab per agenti AI: findings su CLI/skill/server MCP, autenticazione, limiti e workaround per Windows (WSL) |
| `mcp-colab.md` | Esperimento `colab-mcp` su opencode (installazione, workaround SRE mismatch, configurazione, verifica) |
| `installa-colab-mcp.ps1` | Script idempotente per installare/riparare `colab-mcp` in un venv Python 3.13 (evita gli shim rotti su Windows) |

## 6. Riferimenti

- Colab: <https://colab.research.google.com/>
- FAQ ufficiale (risorse e limiti): <https://research.google.com/colaboratory/faq.html>
- Prezzi piani a pagamento: <https://colab.research.google.com/signup/pricing>
- Notebook ufficiale "Making the most of your Colab subscription":
  <https://colab.research.google.com/notebooks/pro.ipynb>
- Notebook ufficiali di esempio (GPU/TPU/import librerie/IO):
  <https://colab.research.google.com/notebooks/gpu.ipynb>,
  <https://colab.research.google.com/notebooks/tpu.ipynb>,
  <https://colab.research.google.com/notebooks/snippets/importing_libraries.ipynb>,
  <https://colab.research.google.com/notebooks/io.ipynb>
- Local runtime: <https://research.google.com/colaboratory/local-runtimes.html>