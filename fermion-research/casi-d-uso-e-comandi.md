# Casi d'uso e Comandi Pronti

Guida rapida per scegliere il comando giusto e copiarlo subito in base allo scenario.

---

## Quale comando scegliere

| Caso d'uso | Comando | UI | Espone API `:8000/v1` | Comportamento VRAM |
| :--- | :--- | :--- | :---: | :--- |
| **Chat browser + OpenCode insieme** | `fermion studio neutrino-2` | Browser (`:8000`) | Sì | Resta in background finché non esegui `fermion studio --stop`. |
| **Solo server API per OpenCode/script** | `fermion serve neutrino-2` | Nessuna (log) | Sì | Resta in primo piano; chiudi con `Ctrl+C`. |
| **Chat veloce nel terminale** | `fermion chat neutrino-2` | Terminale | No (client) | Si aggancia a `:8000` se attivo; altrimenti libera la VRAM con `/exit`. |
| **Agente locale con tool e MCP** | `collider` | Terminale | Usa `:8000` | Riutilizza il server attivo o lo avvia automaticamente. |
| **Prompt singolo in pipeline/script** | `fermion generate neutrino-2 "..."` | stdout | No | Carica, risponde ed esce subito. |

---

## 1. Chat nel browser + API pronta per OpenCode (`studio`)

```bash
# Avvio standard (apre il browser e avvia il server in background)
fermion studio neutrino-2

# Avvio con pieno contesto nativo 131K
fermion studio neutrino-2 --ctx 131k

# Avvio senza aprire automaticamente il browser
fermion studio neutrino-2 --no-open

# Avvio nella stessa shell (consigliato su Windows: niente seconda console vuota, chiudi con Ctrl+C)
fermion studio neutrino-2 --ctx 131k --foreground

# Riavvio pulito del server Studio
fermion studio --restart

# Arresto corretto e liberazione della VRAM (chiudere la scheda NON basta)
fermion studio --stop
```

*(Se hai configurato i wrapper, sostituisci `fermion studio neutrino-2 --ctx 131k` con `neutrino-studio`.)*

> **Nota sulla cronologia delle chat**: Fermion Studio (`studio.html`) e `fermion chat` **non conservano le conversazioni precedenti** e non prevedono una barra laterale né plugin interni (vengono salvati solo tema ed eventuale chiave API). Per avere uno storico persistente con pannello laterale puoi puntare a `http://127.0.0.1:8000/v1` un client OpenAI-compatibile (es. **Open WebUI** via Docker, **Cherry Studio** o **Chatbox**) oppure usare **OpenCode**, che archivia già tutte le sessioni.

---

## 2. Chat locale da terminale (`chat`)

```bash
# Chat interattiva (si collega al server :8000 se già avviato)
fermion chat neutrino-2

# Chat con contesto 131K e reasoning approfondito
fermion chat neutrino-2 --ctx 131k --effort high

# Chat senza thinking (risposte immediate)
fermion chat neutrino-2 --effort none
```

Comandi slash interni alla chat:
- `/effort none|low|medium|high|xhigh` — cambia il livello di ragionamento al volo.
- `/think` — mostra o nasconde il blocco di pensiero.
- `/status` — visualizza uso memoria, cache KV e contesto.
- `/clear` (o `/reset`) — azzera conversazione e cache KV.
- `/exit` — esce dalla chat.

---

## 3. Coding agent con OpenCode

Avvia prima il server in un terminale dedicato:
```bash
# Con wrapper 131K
neutrino-serve

# Oppure direttamente con fermion
fermion serve neutrino-2 --ctx 131k
```

Poi avvia OpenCode in un secondo terminale:
```bash
# Sessione interattiva TUI (scegli il profilo abbinato al server avviato)
opencode --model fermion-research/neutrino-2-131k
opencode --model fermion-research/neutrino-2-256k

# Selezione diretta del livello di reasoning (vale anche per neutrino-2-256k)
opencode --model fermion-research/neutrino-2-131k#off
opencode --model fermion-research/neutrino-2-131k#low
opencode --model fermion-research/neutrino-2-131k#medium
opencode --model fermion-research/neutrino-2-131k#high
opencode --model fermion-research/neutrino-2-131k#xhigh
```

Esecuzione *headless* (one-shot da script):
```powershell
# Windows PowerShell (chiude stdin per evitare attesa su EOF)
$null | opencode run --archived --model fermion-research/neutrino-2-131k#medium "Riassumi la struttura di questo progetto"
```
```bash
# Linux / macOS
opencode run --archived --model fermion-research/neutrino-2-131k#medium "Riassumi la struttura di questo progetto" < /dev/null
```

---

## 4. Agente locale con Fermion Collider

```bash
# Agente interattivo (effort medio di default)
collider

# Task diretto
collider "Controlla i test di questo repository e segnalane gli errori"

# Effort alto per ragionamento complesso
collider --effort high "Analizza questo bug di concorrenza e proponi la fix"

# Collegamento di server MCP esterni
collider --mcp-config ./mcp.json
```

---

## 5. Automazione one-shot, stato e benchmark

```bash
# Risposta singola su stdout (statistiche su stderr)
fermion generate neutrino-2 "Scrivi un esempio di decorator Python" --effort low --max-new 512

# Risposta istantanea senza ragionamento
fermion generate neutrino-2 "Rispondi solo con: OK" --effort none --max-new 32

# Benchmark prefill/decode sulla tua macchina
fermion bench neutrino-2

# Verifica stato server, VRAM e contesto effettivo
curl http://127.0.0.1:8000/health
curl http://127.0.0.1:8000/v1/models
```

---

## 6. Profili rapidi per hardware diversi

### GPU NVIDIA 8 GB — massima velocità (100% VRAM, ~50K–68K ctx)
```bash
fermion serve neutrino-2
```

### GPU NVIDIA 8 GB — pieno contesto nativo 131K (offloading minimo in RAM)
```powershell
# PowerShell
$env:N2_MOE_HOST_LAYERS = "6"
fermion serve neutrino-2 --ctx 131k
```
```bash
# Bash / zsh
N2_MOE_HOST_LAYERS=6 fermion serve neutrino-2 --ctx 131k
```

### GPU NVIDIA 16–24 GB — 131K nativo + richieste parallele
```bash
fermion serve neutrino-2 --ctx 131k --kv auto
```

### GPU AMD / Intel (Vulkan)
```bash
fermion serve neutrino-2 --backend vulkan
```

### Solo CPU (>= 6 GB RAM libera)
```bash
fermion chat neutrino-2 --backend cpu
```

---

## 7. Troubleshooting rapido

| Problema | Causa tipica | Soluzione |
| :--- | :--- | :--- |
| La VRAM resta occupata dopo aver chiuso il browser | `fermion studio` gira in background | Esegui `fermion studio --stop` (o `neutrino-studio --stop`). |
| Porta `8000` già in uso | Un altro server locale usa `:8000` | Chiudilo oppure avvia con `--port 8082` e aggiorna `baseURL` nel client. |
| `400 context_length_exceeded` in OpenCode | `limit.context` in `opencode.json` è più grande del contesto allocato dal server | Controlla `context_window` su `/v1/models` e allinea `limit` (es. `69632` per pure VRAM su 8 GB, `131072` per `--ctx 131k`). |
| `opencode run` si ferma senza chiamare il server | `stdin` lasciato aperto in esecuzione non interattiva | Usa `$null \| opencode run ...` (PowerShell) o `< /dev/null` (Bash). |
| Dubbi su VRAM o peso dei file | Download interrotto o GPU occupata | Esegui `fermion doctor` e `nvidia-smi`. |
