# Guida gstack — Windows (Git Bash) · opencode + Claude Code

Guida personale per installare e aggiornare [gstack](https://github.com/garrytan/gstack) su questa macchina, registrato per **opencode** e **Claude Code** in parallelo.

- **Piattaforma:** Windows 10/11 con Git Bash (MINGW64)
- **Clone di gstack:** `C:\Users\genna\gstack` (== `~/gstack` in Git Bash)
- **Remote:** `https://github.com/garrytan/gstack.git` · branch `main`
- **Versione attuale:** v1.58.5.0
- **Naming skill:** `skill_prefix: true` → Claude Code usa `/gstack-*`; in opencode i `name` sono allineati a `gstack-*` (skill on-demand)

---

## 1. Modello di installazione

gstack segue il modello **clone-as-install**: il repository clonato in `~/gstack` **è** l'installazione. Lo script `./setup` registra le skill per ogni host (Claude Code, opencode, Codex, …) creando delle **copie** dei file `SKILL.md` nelle directory dedicate di ciascun tool.

Su **Windows** le "registrazioni" sono **copie fisiche** (non symlink, perché Git Bash senza Developer Mode non li supporta in modo affidabile). Conseguenza importante:

> ⚠️ Dopo ogni `git pull` in `~/gstack` **devi rilanciare `./setup`** per refreshare le copie nelle directory dei tool. Altrimenti le skill rimangono alla versione precedente.

### Percorsi coinvolti

| Percorso | Cosa contiene |
|---|---|
| `~/gstack` | Clone del repo (sorgente di verità) |
| `~/.claude/skills/gstack/` | Runtime Claude Code: `bin/`, `browse/dist/browse`, `VERSION`, skill sorgente |
| `~/.claude/skills/gstack-*/` | Wrapper per-skill per Claude Code (`SKILL.md` copiato) |
| `~/.claude/skills/_gstack-command/` | Alias per il comando root `/gstack` |
| `~/.config/opencode/skills/gstack-*/` | Skill per opencode |
| `~/.gstack/` | Stato e config (file di stato, `config.yaml` creato al primo `set`) |

### Nomi dei comandi / skill — ATTENZIONE: modello diverso tra i due tool

Il `name:` nel frontmatter del `SKILL.md` determina come la skill viene invocata, ma i due tool la risolvono in modo **diverso**:

- **Claude Code** → slash-command. Il comando è `/<name>`. Con `skill_prefix: true` (stato **attuale**) i `name:` sono patchati a `gstack-*`, quindi i comandi sono **`/gstack-ship`, `/gstack-qa`, `/gstack-review`…** Le directory wrapper sono `~/.claude/skills/gstack-*/`.
- **opencode** → **NON sono slash-command**. Le skill in `~/.config/opencode/skills/<dir>/SKILL.md` sono **skill on-demand** che l'agente carica via `skill({ name })`; la regola di opencode è che `name` deve coincidere col nome directory. gstack ha `prefixable: false` per opencode → **non prefixa i `name:`**. Le directory sono già `gstack-*`; i `name:` sono stati **allineati manualmente a `gstack-*`** (v. §5) per coerenza e anti-collisione.

> ⚠️ `skill_prefix` (`gstack-config`) e il flag `--prefix` di `./setup` agiscono **solo su Claude Code**. Per opencode i `name:` vanno allineati a mano (non è durevole: va rifatto dopo ogni `./setup --host opencode`).

Per passare dai comandi short (`/ship`) ai prefixati (`/gstack-ship`) in Claude Code: `./setup --prefix` (oppure `gstack-config set skill_prefix true` + `./setup`). Su Windows vedi il caveat del worktree guard in §4.

---

## 2. Installazione (una tantum)

Già completata. Documentata per riferimento / ripristino.

```bash
# 1. Clona il repo (se non esiste)
git clone https://github.com/garrytan/gstack.git ~/gstack
cd ~/gstack

# 2. Installa bun se mancante (gstack lo richiede)
#    Vedi https://bun.sh — su Windows: powershell -c "irm bun.sh/install.ps1|iex"

# 3. Lancia il setup dal terminale Git Bash INTERATTIVO
./setup
```

Il setup:
1. Esegue `bun install` e rigenera i `SKILL.md` da template
2. Compila il binary `browse`
3. Copia `~/gstack` → `~/.claude/skills/gstack/` (runtime completo)
4. Crea i wrapper `~/.claude/skills/gstack-*/` per Claude Code
5. Crea i wrapper `~/.config/opencode/skills/gstack-*/` per opencode
6. Può mostrare prompt interattivi (prefix choice, plan-tune hooks)

> ⚠️ **Esegui `./setup` sempre dal terminale Git Bash interattivo** (MINGW64). I prompt interni leggono da `/dev/tty`: se lanciato tramite un agent/tool non interattivo lo script **si blocca**. In quei casi usa `./setup --no-plan-tune-hooks </dev/null`.

### Verifica post-installazione

```bash
# Claude Code: devono esserci ~54 wrapper gstack-* + il runtime
ls ~/.claude/skills/ | grep -c '^gstack-'
~/.claude/skills/gstack/bin/gstack-config list    # runtime funzionante?
cat ~/.claude/skills/gstack/VERSION               # versione installata

# opencode: devono esserci le skill gstack-*
ls ~/.config/opencode/skills/ | grep -c '^gstack-'
```

Poi **riavvia Claude Code / opencode** se erano aperti: le skill si caricano all'avvio.

---

## 3. Aggiornamenti

### Flusso standard

```bash
cd ~/gstack
git pull          # scarica la nuova versione
./setup           # refresha le copie in ~/.claude/skills/ e ~/.config/opencode/skills/
```

Su Windows è **obbligatorio** rilanciare `./setup` dopo il `git pull`, altrimenti Claude Code e opencode continuano a usare le copie vecchie.

> ⚠️ **Windows + Claude Code**: il solo `./setup` **salta la registrazione Claude** (worktree guard, vedi §4). Per propagare davvero gli aggiornamenti a Claude Code serve spostare il runtime prima del setup: `mv ~/.claude/skills/gstack ~/.claude/skills/gstack.bak && cd ~/gstack && ./setup --prefix`. opencode invece si aggiorna normalmente col solo `./setup --host opencode` (ma i `name:` vanno ri-allineati a `gstack-*`, vedi §5).

### Verifica che l'aggiornamento sia applicato

```bash
cat ~/gstack/VERSION
cat ~/.claude/skills/gstack/VERSION     # deve coincidere con sopra
~/.claude/skills/gstack/bin/gstack-config list | grep -i version
```

Se le VERSION non coincidono, il setup non ha refreshato le copie → rilancialo.

### Aggiornamento automatico (opzionale)

gstack può controllare da solo la disponibilità di aggiornamenti (`update_check: true` di default) e, se abilitato, auto-aggiornarsi:

```bash
gstack-config set auto_upgrade true     # dopo git pull rilancia setup in automatico
```

Con `auto_upgrade: false` (default) ti viene solo segnalato l'aggiornamento disponibile e decidi tu quando lanciarlo.

---

## 4. Risoluzione problemi

### Le skill non appaiono in Claude Code

Claude Code scopre i comandi da `~/.claude/skills/<dir>/SKILL.md`. Se vedi solo `gstack/` e nessun `gstack-*`, mancano i wrapper:

```bash
ls ~/.claude/skills/ | grep '^gstack'
```

Se mancano, il setup è stato interrotto prima del linking. Soluzione pulita:

```bash
rm -rf ~/.claude/skills/gstack
cd ~/gstack && ./setup
```

(Questo rimuove il runtime e lo ricrea completo + wrapper. opencode non viene toccato.)

### Il setup si blocca

Sintomo: nessun output dopo `[gen-llms-txt] …` e il processo `bash ./setup` resta appeso.

Causa: un prompt `read … </dev/tty` in attesa di input (di solito i plan-tune hooks).

Soluzioni:
- Da terminale interattivo: rispondi al prompt (`y`/`N`).
- Via tool/agent: `./setup --no-plan-tune-hooks </dev/null`.

### Installazione globale rotta

Se `~/.claude/skills/gstack/` esiste ma manca `bin/`, `VERSION` o `browse/dist/browse`, le skill crashano a runtime. Verifica:

```bash
ls ~/.claude/skills/gstack/bin/gstack-config ~/.claude/skills/gstack/browse/dist/browse
cat ~/.claude/skills/gstack/VERSION
```

Se qualcosa manca → `rm -rf ~/.claude/skills/gstack && cd ~/gstack && ./setup`.

### Il setup salta la registrazione Claude (Windows) — IMPORTANTE

Sintomo nel log: `~/.claude/skills/gstack already exists as a separate global install. Skipping Claude skill registration`. I wrapper non vengono aggiornati e i `name:` non vengono patchati.

Causa: il "worktree guard" di `./setup` vede il runtime `~/.claude/skills/gstack` (su Windows è una **copia fisica**, non symlink) come installazione "separata" da `~/gstack` e salta la registrazione per non inquinare. Conseguenza: su Windows **ogni `./setup` dopo il primo salta la registrazione Claude** — quindi i `git pull` NON si propagano a Claude Code col solo `./setup`.

Cura: spostare/rimuovere il runtime prima di rilanciare setup. Il runtime è solo una copia del source `~/gstack` (ricreata intatta); `~/.gstack/` (config/stato) non viene toccato.

```bash
# Sposta il runtime in backup (mv, non distruttivo) poi setup
mv ~/.claude/skills/gstack ~/.claude/skills/gstack.bak
cd ~/gstack && ./setup --prefix --host claude     # ricrea il runtime + registra
# verifica i name: nei wrapper (devono essere gstack-* con skill_prefix=true)
grep -m1 '^name:' ~/.claude/skills/gstack-ship/SKILL.md
# pulizia backup: spostalo fuori da ~/.claude/skills/ (altrimenti viene scoperto come skill)
mv ~/.claude/skills/gstack.bak ~/.claude/gstack-runtime-backup
```

> Nota: in `~/.claude/settings.json` c'è una regola deny `Bash(rm -rf *)`, quindi l'agente Claude Code **non può eseguire `rm -rf`** direttamente — usa `mv` per spostare, oppure esegui `rm` tu dal terminale.

### Le skill sono vecchie dopo un `git pull`

Hai dimenticato di rilanciare `./setup`. Su Windows le copie non si aggiornano da sole, e per Claude Code serve anche spostare il runtime (vedi sopra):

```bash
cd ~/gstack && ./setup                    # opencode
mv ~/.claude/skills/gstack ~/.claude/skills/gstack.bak && cd ~/gstack && ./setup --prefix --host claude   # Claude Code
```

---

## 5. Configurazione

`gstack-config` gestisce le preferenze. Valori attivi:

```bash
gstack-config list        # mostra tutti i valori (default + override)
gstack-config get <key>   # legge una chiave
gstack-config set <key> <value>
```

Chiavi rilevanti:

| Chiave | Default | Significato |
|---|---|---|
| `skill_prefix` | `false` | `false` = comandi short (`/ship`); `true` = prefixati (`/gstack-ship`). **Solo Claude Code.** Stato attuale: `true`. |
| `telemetry` | `off` | `off` / `anonymous` / `community` |
| `auto_upgrade` | `false` | `true` = setup automatico dopo `git pull` |
| `update_check` | `true` | controlla nuove versioni all'avvio |
| `proactive` | `true` | l'agente suggerisce proattivamente le skill |

### Cambiare il naming (short vs prefixato) — Claude Code

Il flag `--prefix` / `--no-prefix` di `./setup` persiste automaticamente `skill_prefix`, oppure si usa `gstack-config set`.

```bash
# Passa a /gstack-ship, /gstack-qa, ... (stato attuale)
cd ~/gstack && ./setup --prefix --host claude      # patcha i name: a gstack-* e ricrea i wrapper

# Torna ai nomi corti /ship, /qa, ...
cd ~/gstack && ./setup --no-prefix --host claude
```

> ⚠️ **Su Windows** `./setup` lanciato da `~/gstack` **salta la registrazione Claude** (worktree guard: vede il runtime `~/.claude/skills/gstack` — una copia fisica — come "installazione separata"). Sintomo nel log: `already exists as a separate global install. Skipping Claude skill registration`. Cura: spostare/rimuovere il runtime PRIMA del setup (vedi §4).

In alternativa rapida (solo wrapper, senza rigenerare): `gstack-relink` — ma su Windows può lasciare i `name:` short nei wrapper (copia fatta prima del patch), quindi **preferire `./setup --prefix`**.

### Allineamento `name` in opencode (manuale, anti-collisione)

opencode **non** è toccato da `skill_prefix`/`--prefix` (le sue skill sono on-demand, e gstack ha `prefixable: false`). Per avere `name` coerenti con le directory `gstack-*` (e così evitare collisioni con altri skill pack on-demand che definiscono gli stessi `name` corti):

```bash
# allinea name: -> nome directory per ogni ~/.config/opencode/skills/gstack-*/SKILL.md
cd ~/.config/opencode/skills
for d in gstack-*/; do
  b="${d%/}"; f="$d/SKILL.md"; [ -f "$f" ] || continue
  sed -i "0,/^name:.*/s/^name:.*/name: $b/" "$f"
done
```

Non è durevole: **ripetere dopo ogni `./setup --host opencode`** (il setup rigenera i `name:` corti).

---

## 6. Riferimenti rapidi

```bash
# Versione installata
cat ~/gstack/VERSION

# Config
gstack-config list

# Aggiorna  (su Windows: vedi §4 — serve mv/rm del runtime prima di ./setup per Claude Code)
cd ~/gstack && git pull && ./setup

# Verifica installazione Claude Code
ls ~/.claude/skills/ | grep '^gstack-'
~/.claude/skills/gstack/bin/gstack-config list

# Verifica installazione opencode
ls ~/.config/opencode/skills/ | grep '^gstack-'

# Re-registrazione completa Claude Code (se tutto va male)
rm -rf ~/.claude/skills/gstack && cd ~/gstack && ./setup --no-plan-tune-hooks
```

### Comandi principali

**Claude Code** (slash-command, stato attuale prefixato `/gstack-*`):

`/gstack` (router) · `/gstack-ship` · `/gstack-review` · `/gstack-qa` · `/gstack-investigate` · `/gstack-office-hours` · `/gstack-plan-ceo-review` · `/gstack-plan-eng-review` · `/gstack-health` · `/gstack-browse` · `/gstack-context-save` · `/gstack-context-restore`

**opencode** (skill on-demand via `skill({ name })`, non slash-command): stessi `name` `gstack-*` (es. `gstack-ship`, `gstack-qa`, `gstack-review`…).
