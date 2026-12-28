#!/usr/bin/env bash
set -euo pipefail

ACTION="up"
SESSION="colibri"
GPU="L4"
TPU=""
HIGH_MEM=0
MODEL="qwen4-35b-iq3"
HF_REPO=""
HF_FILE=""
BACKEND="auto"
CTX=262144
LOCAL_PORT=8000
REMOTE_PORT=8000
UI_PORT=8790
SERVE_MODEL_ID="active"
SSH_KEY="${HOME}/.ssh/id_ed25519"
HF_TOKEN="${HF_TOKEN:-}"
LINES=50
REUSE_SESSION=0
ATTACH=0
ENDPOINT=""
ALLOC_RETRIES=4
ALLOC_RETRY_DELAY=15
FALLBACK_GPU=""
FALLBACK_HIGH_MEM=0
EFFORTS=""
SYNC_CODEX_ROUTER=0
RESTART_CODEX_ROUTER=0
NO_BUILD_CACHE=0
REBUILD_CACHE=0
BUILD_CACHE_DIR="${XDG_CACHE_HOME:-${HOME}/.cache}/colab-colibri/build-cache"
CLEAR_CACHE=0
DAYS=7
TODAY=0
NO_FETCH=0
USAGE_LOG_PATH="${XDG_STATE_HOME:-${HOME}/.local/state}/colab-colibri/usage-log.jsonl"
INTERVAL_SEC=5
ONCE=0
NO_CLEAR=0
NO_TUNNEL=0
KEEP_ON_EXIT=0
DRY_RUN=0

usage() {
  cat <<'EOF'
Uso: colab-colibri.sh [up|attach|status|tunnel|logs|models|stop|sync-codex-router|cache|usage|watch] [opzioni]

Opzioni:
  --session NAME          Nome sessione Colab (default: colibri)
  --gpu T4|L4|G4|H100|A100|CPU  Acceleratore (default: L4)
  --tpu v5e1|v6e1         Usa TPU invece di GPU
  --high-mem              Richiede profilo High-RAM
  --model ID              Modello catalogo Colibri (default: qwen4-35b-iq3)
  --hf-repo REPO          Repository Hugging Face custom
  --hf-file PATTERN       File/pattern GGUF dentro --hf-repo
  --backend auto|cuda|vulkan|cpu  Backend Colibri (default: auto)
  --ctx N                 Context window in token (default: 262144; 0 = auto)
  --local-port N          Porta locale API (default: 8000)
  --remote-port N         Porta remota API (default: 8000)
  --ui-port N             Porta locale Web UI (default: 8790; 0 = disabilita)
  --serve-model-id ID     model_id esposto da Colibri (default: active)
  --ssh-key PATH          Chiave SSH locale (default: ~/.ssh/id_ed25519)
  --hf-token TOKEN        Token Hugging Face opzionale
  --lines N               Numero righe per 'logs' (default: 50)
  --reuse-session         Riusa la sessione Colab esistente
  --attach                Aggancia una VM Colab già attiva (es. avviata da browser)
  --endpoint ID           Endpoint specifico da agganciare con attach/--attach
  --alloc-retries N       Numero di retry su errori temporanei (default: 4)
  --alloc-retry-delay N   Attesa base in secondi tra retry (default: 15)
  --fallback-gpu GPU      GPU di ripiego se la primaria fallisce (es. T4)
  --fallback-high-mem     Richiede High-RAM anche sul fallback (automatico su T4)
  --efforts LIST          Livelli reasoning separati da virgola per sync-codex-router
  --sync-codex-router     Aggiorna colab-colibri/active in codex-router (user-models.json)
  --restart-codex-router  Ripubblica il catalogo e riavvia il servizio codex-router
  --no-build-cache        Disabilita la cache locale dei binari CUDA compilati (attiva di default)
  --rebuild-cache         Forza compilazione pulita su VM e aggiorna la cache locale
  --build-cache-dir PATH  Directory locale per gli archivi .tar.xz della cache binaria
  --clear-cache           Con 'cache', rimuove gli archivi colibri-*.tar.xz dalla cache locale
  --days N                Finestra in giorni per 'usage' (default: 7)
  --today                 Mostra solo il consumo di oggi con 'usage'
  --no-fetch              Con 'usage', legge solo il registro locale senza chiamare 'colab usage'
  --usage-log PATH        Percorso file JSONL per lo storico consumi
  --interval N            Intervallo in secondi per 'watch' (default: 5, min: 2)
  --once                  Con 'watch', esegue una sola rilevazione ed esce
  --no-clear              Con 'watch', non pulisce lo schermo ad ogni aggiornamento
  --no-tunnel             Non apre il tunnel SSH dopo lo start
  --keep-on-exit          Non ferma la VM alla chiusura del tunnel
  --dry-run               Stampa i comandi senza allocare VM
  -h, --help              Mostra questo aiuto
EOF
}

if [[ $# -gt 0 ]]; then
  case "$1" in
    up|attach|status|tunnel|logs|models|stop|sync-codex-router|cache|usage|watch)
      ACTION="$1"
      shift
      ;;
  esac
fi

while [[ $# -gt 0 ]]; do
  case "$1" in
    --session) SESSION="$2"; shift 2 ;;
    --gpu) GPU="$2"; shift 2 ;;
    --tpu) TPU="$2"; shift 2 ;;
    --high-mem) HIGH_MEM=1; shift ;;
    --model) MODEL="$2"; shift 2 ;;
    --hf-repo) HF_REPO="$2"; shift 2 ;;
    --hf-file) HF_FILE="$2"; shift 2 ;;
    --backend) BACKEND="$2"; shift 2 ;;
    --ctx) CTX="$2"; shift 2 ;;
    --local-port) LOCAL_PORT="$2"; shift 2 ;;
    --remote-port) REMOTE_PORT="$2"; shift 2 ;;
    --ui-port) UI_PORT="$2"; shift 2 ;;
    --serve-model-id) SERVE_MODEL_ID="$2"; shift 2 ;;
    --ssh-key) SSH_KEY="$2"; shift 2 ;;
    --hf-token) HF_TOKEN="$2"; shift 2 ;;
    --lines) LINES="$2"; shift 2 ;;
    --reuse-session) REUSE_SESSION=1; shift ;;
    --attach) ATTACH=1; shift ;;
    --endpoint) ENDPOINT="$2"; shift 2 ;;
    --alloc-retries) ALLOC_RETRIES="$2"; shift 2 ;;
    --alloc-retry-delay) ALLOC_RETRY_DELAY="$2"; shift 2 ;;
    --fallback-gpu) FALLBACK_GPU="$2"; shift 2 ;;
    --fallback-high-mem) FALLBACK_HIGH_MEM=1; shift ;;
    --efforts) EFFORTS="$2"; shift 2 ;;
    --sync-codex-router) SYNC_CODEX_ROUTER=1; shift ;;
    --restart-codex-router) RESTART_CODEX_ROUTER=1; shift ;;
    --no-build-cache) NO_BUILD_CACHE=1; shift ;;
    --rebuild-cache) REBUILD_CACHE=1; shift ;;
    --build-cache-dir) BUILD_CACHE_DIR="$2"; shift 2 ;;
    --clear-cache) CLEAR_CACHE=1; shift ;;
    --days) DAYS="$2"; shift 2 ;;
    --today) TODAY=1; shift ;;
    --no-fetch) NO_FETCH=1; shift ;;
    --usage-log) USAGE_LOG_PATH="$2"; shift 2 ;;
    --interval) INTERVAL_SEC="$2"; shift 2 ;;
    --once) ONCE=1; shift ;;
    --no-clear) NO_CLEAR=1; shift ;;
    --no-tunnel) NO_TUNNEL=1; shift ;;
    --keep-on-exit) KEEP_ON_EXIT=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Opzione sconosciuta: $1" >&2; usage; exit 2 ;;
  esac
done

if [[ ( -n "$HF_REPO" && -z "$HF_FILE" ) || ( -z "$HF_REPO" && -n "$HF_FILE" ) ]]; then
  echo "Errore: --hf-repo e --hf-file vanno specificati insieme." >&2
  exit 2
fi
if ! [[ "$ALLOC_RETRIES" =~ ^[0-9]+$ ]]; then
  echo "Errore: --alloc-retries deve essere un intero >= 0." >&2
  exit 2
fi
if ! [[ "$ALLOC_RETRY_DELAY" =~ ^[1-9][0-9]*$ ]]; then
  echo "Errore: --alloc-retry-delay deve essere un intero >= 1." >&2
  exit 2
fi
if [[ "$REUSE_SESSION" -eq 1 && "$ATTACH" -eq 1 ]]; then
  echo "Errore: non puoi usare insieme --reuse-session e --attach." >&2
  exit 2
fi
if [[ "$NO_BUILD_CACHE" -eq 1 && "$REBUILD_CACHE" -eq 1 ]]; then
  echo "Errore: non puoi usare insieme --no-build-cache e --rebuild-cache." >&2
  exit 2
fi
if ! [[ "$DAYS" =~ ^[1-9][0-9]*$ ]]; then
  echo "Errore: --days deve essere un intero >= 1." >&2
  exit 2
fi
if ! [[ "$INTERVAL_SEC" =~ ^[0-9]+$ ]] || [[ "$INTERVAL_SEC" -lt 2 ]]; then
  echo "Errore: --interval deve essere un intero >= 2." >&2
  exit 2
fi

if [[ "$ACTION" != "sync-codex-router" && "$ACTION" != "cache" && ! ( "$ACTION" == "usage" && "$NO_FETCH" -eq 1 ) ]]; then
  command -v colab >/dev/null 2>&1 || { echo "Errore: 'colab' non trovato nel PATH." >&2; exit 1; }
fi
if [[ "$ACTION" == "up" || "$ACTION" == "tunnel" || "$ACTION" == "status" || "$ACTION" == "logs" || "$ACTION" == "models" || "$ACTION" == "stop" ]]; then
  command -v ssh >/dev/null 2>&1 || { echo "Errore: 'ssh' non trovato nel PATH." >&2; exit 1; }
fi

if [[ ( "$ACTION" == "tunnel" || ( "$ACTION" == "up" && "$NO_TUNNEL" -eq 0 ) ) && "$DRY_RUN" -eq 0 ]]; then
  if [[ ! -f "$SSH_KEY" ]]; then
    echo "Errore: chiave SSH non trovata in $SSH_KEY" >&2
    exit 1
  fi
fi

build_ssh_args() {
  local args=(-N -L "${LOCAL_PORT}:127.0.0.1:${REMOTE_PORT}")
  if [[ "$UI_PORT" -gt 0 ]]; then
    args+=(-L "${UI_PORT}:127.0.0.1:8790")
  fi
  args+=(
    -F /dev/null
    -i "$SSH_KEY"
    -o StrictHostKeyChecking=no
    -o UserKnownHostsFile=/dev/null
    -o ServerAliveInterval=30
    -o ServerAliveCountMax=3
    -o "ProxyCommand=colab ssh --proxy-mode --force -s ${SESSION} -i \"${SSH_KEY}\""
    root@colab-runtime
  )
  printf '%s\0' "${args[@]}"
}

build_colab_new_args() {
  local target_gpu="$1"
  local target_tpu="$2"
  local use_high_mem="$3"
  local args=(new -s "$SESSION")
  if [[ -n "$target_tpu" ]]; then
    args+=(--tpu "$target_tpu")
  elif [[ "$target_gpu" != "CPU" ]]; then
    args+=(--gpu "$target_gpu")
  fi
  if [[ "$use_high_mem" -eq 1 ]]; then
    args+=(--high-mem)
  fi
  printf '%s\0' "${args[@]}"
}

allocate_colab_with_retry() {
  local target_gpu="$1"
  local target_tpu="$2"
  local use_high_mem="$3"
  local max_attempts=$(( ALLOC_RETRIES + 1 ))
  local hw_label="$target_gpu"
  if [[ -n "$target_tpu" ]]; then
    hw_label="TPU $target_tpu"
  elif [[ "$target_gpu" == "CPU" ]]; then
    [[ "$use_high_mem" -eq 1 ]] && hw_label="CPU High-RAM" || hw_label="CPU"
  elif [[ "$use_high_mem" -eq 1 && "$target_gpu" != "L4" ]]; then
    hw_label="$target_gpu High-RAM"
  fi

  local new_args=()
  mapfile -d '' -t new_args < <(build_colab_new_args "$target_gpu" "$target_tpu" "$use_high_mem")

  local attempt tmp_out rc delay
  for (( attempt=1; attempt<=max_attempts; attempt++ )); do
    echo "[colab-colibri] Allocazione runtime Colab (${SESSION}, ${hw_label}) - tentativo ${attempt}/${max_attempts}..."
    tmp_out=$(mktemp /tmp/colab-alloc-XXXXXX.log)
    set +e
    COLAB_CLI_ASSIGN_RETRIES=0 colab "${new_args[@]}" 2>&1 | tee "$tmp_out"
    rc=${PIPESTATUS[0]}
    set -e

    if [[ "$rc" -eq 0 ]]; then
      rm -f "$tmp_out"
      return 0
    fi

    if grep -qiE 'Backend rejected accelerator|HTTP 400|unsupported value|Access denied|HTTP 401|HTTP 403|Cannot use' "$tmp_out"; then
      echo "[colab-colibri] Errore non ritentabile per ${hw_label}; interruzione dei tentativi." >&2
      rm -f "$tmp_out"
      return 1
    fi
    rm -f "$tmp_out"

    if [[ "$attempt" -lt "$max_attempts" ]]; then
      delay=$(( ALLOC_RETRY_DELAY * attempt ))
      [[ "$delay" -gt 60 ]] && delay=60
      echo "[colab-colibri] ${hw_label} non disponibile (tentativo ${attempt}/${max_attempts}). Nuovo tentativo tra ${delay}s..."
      sleep "$delay"
    fi
  done
  return 1
}

attach_colab_session() {
  local sessions_out
  if ! sessions_out=$(colab sessions 2>&1); then
    echo "Errore durante 'colab sessions': $sessions_out" >&2
    return 1
  fi

  COLIBRI_SESSIONS_OUT="$sessions_out" \
  COLIBRI_TARGET_SESSION="$SESSION" \
  COLIBRI_TARGET_ENDPOINT="$ENDPOINT" \
  COLIBRI_TARGET_GPU="$GPU" \
  python3 - <<'PYEOF'
import json
import os
import re
import sys
from pathlib import Path

raw = os.environ["COLIBRI_SESSIONS_OUT"].splitlines()
session_name = os.environ["COLIBRI_TARGET_SESSION"]
endpoint = os.environ["COLIBRI_TARGET_ENDPOINT"].strip()
gpu_pref = os.environ["COLIBRI_TARGET_GPU"].strip()

pat = re.compile(
    r"^\[(?P<name>[^\]]+)\]\s+(?P<endpoint>\S+)\s+\|\s+Hardware:\s+(?P<hw>[^|]+?)\s+\|\s+Shape:\s+(?P<shape>[^|]+?)\s+\|\s+Variant:\s+(?P<variant>[^|]+?)(?:\s+\|\s+Status:.*)?$"
)
parsed = []
for line in raw:
    m = pat.match(line.strip())
    if m:
        parsed.append({k: v.strip() for k, v in m.groupdict().items()} | {"raw": line.strip()})

if not parsed:
    print("Nessuna sessione Colab attiva trovata sul server.", file=sys.stderr)
    sys.exit(1)

target = None
if endpoint:
    target = next((p for p in parsed if p["endpoint"] == endpoint), None)
    if not target:
        print(f"Endpoint '{endpoint}' non trovato tra le sessioni attive.", file=sys.stderr)
        sys.exit(1)
else:
    untracked = [p for p in parsed if p["name"] == "?"]
    if len(untracked) == 1:
        target = untracked[0]
    elif len(untracked) > 1:
        by_gpu = [p for p in untracked if p["hw"] == gpu_pref]
        if len(by_gpu) == 1:
            target = by_gpu[0]
            print(f"[colab-colibri] Trovate {len(untracked)} VM non tracciate; selezionata l'unica con Hardware={gpu_pref} ({target['endpoint']}).")
        else:
            print("Trovate più VM non tracciate ([?]). Specifica --endpoint <id>:", file=sys.stderr)
            for p in untracked:
                print(f"  - {p['raw']}", file=sys.stderr)
            sys.exit(1)
    else:
        existing = next((p for p in parsed if p["name"] == session_name), None)
        if existing:
            print(f"[colab-colibri] La sessione '{session_name}' è già registrata ({existing['endpoint']}).")
            sys.exit(0)
        print("Nessuna VM orfana ([?]) trovata; specifica --endpoint <id> o usa --reuse-session.", file=sys.stderr)
        sys.exit(1)

acc = "NONE" if target["hw"] == "CPU" else target["hw"]
shape_val = "HIGH_RAM" if target["shape"] == "High-RAM" else "STANDARD"
sessions_path = Path.home() / ".config" / "colab-cli" / "sessions.json"
sessions_path.parent.mkdir(parents=True, exist_ok=True)
data = {}
if sessions_path.exists():
    txt = sessions_path.read_text(encoding="utf-8").strip()
    if txt:
        data = json.loads(txt)

data[session_name] = {
    "name": session_name,
    "token": "",
    "url": "",
    "endpoint": target["endpoint"],
    "token_expires_at": None,
    "variant": target["variant"],
    "accelerator": acc,
    "machine_shape": shape_val,
}
sessions_path.write_text(json.dumps(data, indent=2), encoding="utf-8")
print(f"[colab-colibri] Agganciato endpoint {target['endpoint']} ({target['hw']}, {target['shape']}) alla sessione '{session_name}'.")
PYEOF

  colab status -s "$SESSION"
}

sync_codex_router_config() {
  local base_url="http://127.0.0.1:${LOCAL_PORT}/v1"
  local ctx_tokens="$CTX"
  if [[ "$ctx_tokens" -le 0 ]]; then
    ctx_tokens=262144
  fi
  local auto_compact=$(( ctx_tokens * 85 / 100 ))
  local slug="colab-colibri/${SERVE_MODEL_ID}"

  local raw_efforts="$EFFORTS"
  if [[ -z "$raw_efforts" ]]; then
    if [[ -z "$HF_REPO" && "$MODEL" == qwen4* ]]; then
      raw_efforts="low,high,xhigh"
    else
      raw_efforts="low,medium,high,xhigh"
    fi
  fi

  local filtered_efforts=""
  local default_effort=""
  IFS=',' read -ra _parts <<< "$raw_efforts"
  for _p in "${_parts[@]}"; do
    _v="${_p// /}"
    _v="${_v,,}"
    case "$_v" in
      minimal|low|medium|high|xhigh|max|ultra)
        if [[ ",${filtered_efforts}," != *",${_v},"* ]]; then
          filtered_efforts="${filtered_efforts:+${filtered_efforts},}${_v}"
          default_effort="$_v"
        fi
        ;;
      off|none|"")
        ;;
      *)
        echo "Errore: valore effort non valido '$_v'." >&2
        return 2
        ;;
    esac
  done
  if [[ -z "$filtered_efforts" ]]; then
    filtered_efforts="low,high,xhigh"
  fi
  if [[ ",${filtered_efforts}," == *",high,"* ]]; then
    default_effort="high"
  fi

  local router_bin=""
  local router_prefix=()
  local mr_bin="${MODEL_ROUTER_HOME:-${HOME}/.local/share/codex-router}/bin/model-router"
  if [[ -x "$mr_bin" ]]; then
    router_bin="$mr_bin"
    router_prefix=(codex)
  elif command -v codex-router >/dev/null 2>&1; then
    router_bin="$(command -v codex-router)"
  fi

  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "[DryRun] Sync codex-router -> ${slug} (${base_url}, context=${ctx_tokens}, autoCompact=${auto_compact}, efforts=${filtered_efforts}, default=${default_effort})"
    if [[ "$RESTART_CODEX_ROUTER" -eq 1 ]]; then
      echo "[DryRun] ${router_bin:-codex-router} ${router_prefix[*]} providers generic edit colab-colibri --name \"Colab Colibri\" --base-url ${base_url} --allow-private"
    fi
    return 0
  fi

  if [[ -z "$router_bin" ]]; then
    echo "Errore: codex-router non trovato né in '${mr_bin}' né nel PATH." >&2
    return 1
  fi

  local cr_dir="${HOME}/.codex/codex-router"
  local gp_path="${cr_dir}/generic-providers.json"
  local um_path="${cr_dir}/user-models.json"
  local has_provider=0
  local has_model=0

  if [[ -f "$gp_path" ]] && grep -q '"id"[[:space:]]*:[[:space:]]*"colab-colibri"' "$gp_path"; then
    has_provider=1
  fi
  if [[ "$has_provider" -eq 0 ]]; then
    echo "[colab-colibri] Registrazione generic provider 'colab-colibri' in codex-router..."
    "$router_bin" "${router_prefix[@]}" providers generic add colab-colibri \
      --name "Colab Colibri" \
      --base-url "$base_url" \
      --adapter openai-chat \
      --allow-private \
      --description "Dynamic local model served via colab-colibri SSH tunnel"
  fi

  if [[ -f "$um_path" ]] && grep -q "\"slug\"[[:space:]]*:[[:space:]]*\"${slug}\"" "$um_path"; then
    has_model=1
  fi
  if [[ "$has_model" -eq 0 ]]; then
    echo "[colab-colibri] Registrazione modello '${slug}' in codex-router..."
    "$router_bin" "${router_prefix[@]}" providers generic add-model colab-colibri "$SERVE_MODEL_ID"
  fi

  COLIBRI_UM_PATH="$um_path" \
  COLIBRI_SLUG="$slug" \
  COLIBRI_MODEL_ID="$SERVE_MODEL_ID" \
  COLIBRI_BASE_URL="$base_url" \
  COLIBRI_CTX="$ctx_tokens" \
  COLIBRI_AUTO_COMPACT="$auto_compact" \
  COLIBRI_EFFORTS="$filtered_efforts" \
  COLIBRI_DEFAULT_EFFORT="$default_effort" \
  python3 - <<'PYEOF'
import json
import os
from pathlib import Path

um_path = Path(os.environ["COLIBRI_UM_PATH"])
slug = os.environ["COLIBRI_SLUG"]
model_id = os.environ["COLIBRI_MODEL_ID"]
base_url = os.environ["COLIBRI_BASE_URL"]
ctx = int(os.environ["COLIBRI_CTX"])
auto_compact = int(os.environ["COLIBRI_AUTO_COMPACT"])
efforts = [e for e in os.environ["COLIBRI_EFFORTS"].split(",") if e]
default_effort = os.environ["COLIBRI_DEFAULT_EFFORT"]

desc_map = {
    "minimal": "Least thinking",
    "low": "Brief reasoning",
    "medium": "Balanced reasoning",
    "high": "Deep reasoning",
    "xhigh": "Extended reasoning",
    "max": "Maximum reasoning",
    "ultra": "Maximum reasoning",
}

doc = json.loads(um_path.read_text(encoding="utf-8"))
target = next((m for m in doc.get("models", []) if m.get("slug") == slug), None)
if target is None:
    raise SystemExit(f"Modello '{slug}' non trovato in {um_path}")

target["displayName"] = f"Colab Colibri ({model_id})"
target["description"] = f"Dynamic model served via colab-colibri SSH tunnel on {base_url} (default: Qwen4-35B-A3B 256K)."
target["contextWindow"] = ctx
target["autoCompact"] = auto_compact
target["defaultEffort"] = default_effort
target["reasoningLevels"] = [{"effort": e, "description": desc_map[e]} for e in efforts]

um_path.write_text(json.dumps(doc, indent=2) + "\n", encoding="utf-8")
print(f"[colab-colibri] codex-router aggiornato in user-models.json: {slug} (context={ctx}, efforts={','.join(efforts)}).")
PYEOF

  if [[ "$RESTART_CODEX_ROUTER" -eq 1 ]]; then
    echo "[colab-colibri] Ripubblicazione catalogo e riavvio servizio codex-router..."
    "$router_bin" "${router_prefix[@]}" providers generic edit colab-colibri \
      --name "Colab Colibri" \
      --base-url "$base_url" \
      --allow-private
    echo "[colab-colibri] Catalogo codex-router ripubblicato. Riavvia Codex se era già aperto."
  else
    echo "[colab-colibri] Nota: servizio codex-router non riavviato. Quando Codex è idle esegui:"
    echo "  $router_bin ${router_prefix[*]} providers generic edit colab-colibri --name \"Colab Colibri\" --base-url \"$base_url\" --allow-private"
  fi
}

show_or_clear_build_cache() {
  if [[ "$DRY_RUN" -eq 1 ]]; then
    if [[ "$CLEAR_CACHE" -eq 1 ]]; then
      echo "[DryRun] Svuotamento cache binaria CUDA in '${BUILD_CACHE_DIR}' (colibri-*.tar.xz e *.tmp)."
    else
      echo "[DryRun] Ispezione cache binaria CUDA in '${BUILD_CACHE_DIR}'."
    fi
    return 0
  fi

  COLIBRI_CACHE_DIR="$BUILD_CACHE_DIR" COLIBRI_CLEAR_CACHE="$CLEAR_CACHE" python3 - <<'PYEOF'
import os
import time
from pathlib import Path

cache_dir = Path(os.environ["COLIBRI_CACHE_DIR"])
clear = os.environ["COLIBRI_CLEAR_CACHE"] == "1"

if not cache_dir.exists():
    if clear:
        print(f"[colab-colibri] Nessuna cache da svuotare ({cache_dir} non esiste).")
    else:
        print(f"[colab-colibri] Cache binaria CUDA vuota ({cache_dir} non esiste ancora).")
    raise SystemExit(0)

if clear:
    removed = 0
    freed = 0
    for f in cache_dir.iterdir():
        if not f.is_file():
            continue
        if (f.name.startswith("colibri-") and f.name.endswith(".tar.xz")) or f.name.endswith(".tmp") or ".part" in f.name:
            freed += f.stat().st_size
            f.unlink(missing_ok=True)
            removed += 1
    print(f"[colab-colibri] Cache svuotata in '{cache_dir}': rimossi {removed} file ({freed / (1024*1024):.2f} MB).")
    raise SystemExit(0)

archives = sorted(
    [f for f in cache_dir.glob("colibri-*.tar.xz") if f.is_file()],
    key=lambda p: p.stat().st_mtime,
    reverse=True,
)
print(f"Cache binaria CUDA ({cache_dir}):")
if not archives:
    print("  (nessun archivio presente)")
    raise SystemExit(0)
total = 0
for a in archives:
    st = a.stat()
    total += st.st_size
    ts = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(st.st_mtime))
    print(f"  - {a.name}  ({st.st_size / (1024*1024):.2f} MB, {ts})")
print(f"Totale: {len(archives)} archivio/i, {total / (1024*1024):.2f} MB")
PYEOF
}

write_probe_py() {
  local out_path="$1"
  cat > "$out_path" <<'PYEOF'
import hashlib
import json
import os
import platform
import re
import shutil
import subprocess
import sys
from pathlib import Path

MODEL = os.environ.get("COLIBRI_MODEL", "qwen4-35b-iq3")
HF_REPO = os.environ.get("COLIBRI_HF_REPO", "").strip()
BACKEND = os.environ.get("COLIBRI_BACKEND", "auto")

COLIBRI_DIR = Path("/content/colibri")
C_DIR = COLIBRI_DIR / "c"
BUILD_SRC_EXTS = {".c", ".cc", ".cpp", ".cu", ".cuh", ".h", ".hpp", ".s", ".inc", ".def"}


def run(cmd, cwd=None, check=True):
    print(f"+ {' '.join(cmd)}", flush=True)
    env = os.environ.copy()
    env["PYTHONUNBUFFERED"] = "1"
    proc = subprocess.Popen(
        cmd,
        cwd=cwd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
        errors="replace",
        env=env,
    )
    if proc.stdout is not None:
        for line in proc.stdout:
            print(line, end="", flush=True)
    rc = proc.wait()
    if check and rc != 0:
        raise subprocess.CalledProcessError(rc, cmd)
    return rc


def sanitize(val: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9._-]+", "-", val.strip().lower()).strip("-._")
    return s or "unknown"


def resolve_target_tag() -> str:
    if HF_REPO:
        repo_name = HF_REPO.rstrip("/").split("/")[-1]
        return f"custom-{sanitize(repo_name)[:24]}"
    m = MODEL.strip().lower()
    if m.startswith("qwen4") or m.startswith("qwen38"):
        return "qwen38"
    if m.startswith("qwen36"):
        return "qwen36"
    if m.startswith("deepseek-v4"):
        return "deepseek-v4"
    if m.startswith("glm53"):
        return "glm53"
    if m.startswith("olmoe"):
        return "olmoe"
    return sanitize(m)[:32]


def detect_gpu_tag() -> str:
    try:
        res = subprocess.run(
            ["nvidia-smi", "--query-gpu=compute_cap", "--format=csv,noheader"],
            capture_output=True,
            text=True,
            timeout=10,
        )
        if res.returncode == 0 and res.stdout.strip():
            caps = []
            for line in res.stdout.splitlines():
                cap = line.strip().replace(".", "")
                if cap and cap not in caps:
                    caps.append(f"sm{cap}")
            if caps:
                return "_".join(sorted(caps))
    except Exception:
        pass
    return "nogpu"


def detect_cuda_tag() -> str:
    candidates = []
    nvcc_path = shutil.which("nvcc")
    if nvcc_path:
        candidates.append(nvcc_path)
    default_nvcc = "/usr/local/cuda/bin/nvcc"
    if os.path.exists(default_nvcc) and default_nvcc not in candidates:
        candidates.append(default_nvcc)
    for nvcc in candidates:
        try:
            res = subprocess.run([nvcc, "--version"], capture_output=True, text=True, timeout=10)
            out = (res.stdout or "") + "\n" + (res.stderr or "")
            m = re.search(r"release\s+(\d+\.\d+)", out)
            if m:
                return f"cuda{m.group(1)}"
        except Exception:
            pass
    return "nocuda"


def detect_cpu_tag() -> str:
    arch = sanitize(platform.machine() or "x86_64")
    wanted = ["avx2", "fma", "avx512f", "avx512bw", "avx512vl", "avx512vnni", "avx_vnni"]
    flags_present = set()
    try:
        cpuinfo = Path("/proc/cpuinfo").read_text(encoding="utf-8", errors="ignore")
        for line in cpuinfo.splitlines():
            if line.lower().startswith("flags"):
                for tok in line.split(":", 1)[1].split():
                    t = tok.strip().lower()
                    if t == "avx512_vnni":
                        t = "avx512vnni"
                    flags_present.add(t)
                break
    except Exception:
        pass
    picked = [f for f in wanted if f in flags_present]
    if picked:
        return f"{arch}-{'-'.join(picked)}"
    return arch


def detect_os_tag() -> str:
    lib, ver = platform.libc_ver()
    if lib and ver:
        return sanitize(f"{lib}{ver}")
    return sanitize(platform.system() or "linux")


def compute_src_hash() -> str:
    res = subprocess.run(
        ["git", "-C", str(COLIBRI_DIR), "ls-tree", "-r", "HEAD", "--", "c"],
        capture_output=True,
        text=True,
        check=True,
    )
    entries = []
    for line in res.stdout.splitlines():
        if "\t" not in line:
            continue
        meta, path_str = line.split("\t", 1)
        name = Path(path_str).name
        suffix_l = Path(path_str).suffix.lower()
        if name.startswith("Makefile") or suffix_l in BUILD_SRC_EXTS:
            entries.append(f"{meta}\t{path_str}")
    entries.sort()
    payload = "\n".join(entries).encode("utf-8")
    return hashlib.sha256(payload).hexdigest()[:12]


def is_elf_file(path: Path) -> bool:
    try:
        with path.open("rb") as f:
            return f.read(4) == b"\x7fELF"
    except OSError:
        return False


def has_built_elf() -> bool:
    if not C_DIR.exists():
        return False
    res = subprocess.run(
        ["git", "-C", str(COLIBRI_DIR), "ls-files", "--others", "c"],
        capture_output=True,
        text=True,
    )
    if res.returncode != 0:
        return False
    for rel in res.stdout.splitlines():
        p = COLIBRI_DIR / rel.strip()
        if p.is_file() and is_elf_file(p):
            return True
    return False


print("=== Hardware & Disco VM ===", flush=True)
run(["bash", "-lc", "nvidia-smi || true"], check=False)
run(["free", "-h"], check=False)
run(["df", "-h", "/content"], check=False)

if (COLIBRI_DIR / ".git").exists():
    print("=== Aggiornamento repository colibri ===", flush=True)
    run(["git", "checkout", "--", "c/resource_plan.py"], cwd=COLIBRI_DIR, check=False)
    run(["git", "pull", "--ff-only"], cwd=COLIBRI_DIR, check=False)
else:
    print("=== Clone repository colibri ===", flush=True)
    run(["git", "clone", "--depth", "1", "https://github.com/JustVugg/colibri.git", str(COLIBRI_DIR)])

rp_path = C_DIR / "resource_plan.py"
if rp_path.exists():
    rp_text = rp_path.read_text(encoding="utf-8")
    old_block = (
        "    memberships = _read_cgroup_memberships(proc_cgroup_path)\n"
        "    mounts = _read_cgroup_mounts(proc_mountinfo_path)"
    )
    new_block = (
        "    try:\n"
        "        memberships = _read_cgroup_memberships(proc_cgroup_path)\n"
        "        mounts = _read_cgroup_mounts(proc_mountinfo_path)\n"
        "    except CgroupError:\n"
        "        return None"
    )
    if old_block in rp_text and "except CgroupError:\n        return None" not in rp_text:
        rp_path.write_text(rp_text.replace(old_block, new_block, 1), encoding="utf-8")
        print("[colab-colibri] Applicata patch cgroup Colab su c/resource_plan.py", flush=True)
    elif "except CgroupError:\n        return None" in rp_text:
        print("[colab-colibri] Patch cgroup Colab già presente su c/resource_plan.py", flush=True)

target_tag = resolve_target_tag()
backend_tag = sanitize(BACKEND)
gpu_tag = detect_gpu_tag()
cuda_tag = detect_cuda_tag()
cpu_tag = detect_cpu_tag()
os_tag = detect_os_tag()
src_hash = compute_src_hash()
cache_key = f"colibri-{target_tag}-{backend_tag}-{gpu_tag}-{cuda_tag}-{cpu_tag}-{os_tag}-{src_hash}"

stamp_path = C_DIR / ".colab_colibri_cache_key"
already_built = False
if stamp_path.exists():
    try:
        if stamp_path.read_text(encoding="utf-8").strip() == cache_key and has_built_elf():
            already_built = True
    except OSError:
        pass

probe = {
    "cache_key": cache_key,
    "already_built": already_built,
    "target_tag": target_tag,
    "gpu_tag": gpu_tag,
    "cuda_tag": cuda_tag,
    "cpu_tag": cpu_tag,
    "os_tag": os_tag,
    "src_hash": src_hash,
}
print(f"COLIBRI_PROBE_JSON:{json.dumps(probe)}", flush=True)
PYEOF
}

upload_build_cache_to_vm() {
  local local_archive="$1"
  local meta
  meta=$(COLIBRI_ARCHIVE="$local_archive" COLIBRI_SESSION="$SESSION" python3 - <<'PYEOF'
import hashlib
import os
import subprocess
import tempfile
from pathlib import Path

archive = Path(os.environ["COLIBRI_ARCHIVE"])
session = os.environ["COLIBRI_SESSION"]
chunk_bytes = 6 * 1024 * 1024

h = hashlib.sha256()
with archive.open("rb") as f:
    while True:
        buf = f.read(1024 * 1024)
        if not buf:
            break
        h.update(buf)
sha256 = h.hexdigest().lower()
size = archive.stat().st_size
print(f"[colab-colibri] Cache hit locale ({archive.name}, {size / (1024*1024):.2f} MB). Upload sulla VM...", flush=True)

if size <= chunk_bytes:
    remote = "/content/colibri-build-cache.tar.xz"
    res = subprocess.run(["colab", "upload", "-s", session, str(archive), remote])
    if res.returncode != 0:
        print(f"[colab-colibri] Warning: upload cache fallito (exit code {res.returncode}); proseguo con compilazione normale.", flush=True)
        print(f"UPLOAD_RESULT:0|0|{sha256}")
        raise SystemExit(0)
    print(f"UPLOAD_RESULT:1|0|{sha256}")
    raise SystemExit(0)

parts = 0
with tempfile.TemporaryDirectory() as tmpd:
    with archive.open("rb") as f:
        while True:
            chunk = f.read(chunk_bytes)
            if not chunk:
                break
            part_local = Path(tmpd) / f"part{parts:03d}"
            part_local.write_bytes(chunk)
            part_remote = f"/content/colibri-build-cache.part{parts:03d}"
            res = subprocess.run(["colab", "upload", "-s", session, str(part_local), part_remote])
            if res.returncode != 0:
                print(f"[colab-colibri] Warning: upload chunk {parts} fallito (exit code {res.returncode}); proseguo con compilazione normale.", flush=True)
                print(f"UPLOAD_RESULT:0|0|{sha256}")
                raise SystemExit(0)
            parts += 1
print(f"UPLOAD_RESULT:1|{parts}|{sha256}")
PYEOF
  ) || true
  echo "$meta" | grep -v '^UPLOAD_RESULT:' || true
  local line
  line=$(echo "$meta" | grep '^UPLOAD_RESULT:' | tail -n 1 || true)
  echo "${line#UPLOAD_RESULT:}"
}

download_build_cache_from_vm() {
  local saved_json="$1"
  COLIBRI_SAVED_JSON="$saved_json" COLIBRI_CACHE_DIR="$BUILD_CACHE_DIR" COLIBRI_SESSION="$SESSION" python3 - <<'PYEOF'
import hashlib
import json
import os
import subprocess
import tempfile
import uuid
from pathlib import Path

info = json.loads(os.environ["COLIBRI_SAVED_JSON"])
cache_dir = Path(os.environ["COLIBRI_CACHE_DIR"])
session = os.environ["COLIBRI_SESSION"]
cache_key = info.get("cache_key", "").strip()
if not cache_key:
    raise SystemExit(0)

cache_dir.mkdir(parents=True, exist_ok=True)
dest_path = cache_dir / f"{cache_key}.tar.xz"
tmp_dest = cache_dir / f"{cache_key}.tar.xz.{uuid.uuid4().hex}.tmp"
parts = int(info.get("parts") or 0)
expected_sha = str(info.get("sha256") or "").lower()
size_mb = float(info.get("size_bytes") or 0) / (1024 * 1024)
remote_clean = []

print(f"[colab-colibri] Salvataggio build cache locale ({dest_path.name}, {size_mb:.2f} MB)...", flush=True)
try:
    if parts <= 0:
        rpath = info["remote_path"]
        remote_clean.append(rpath)
        res = subprocess.run(["colab", "download", "-s", session, rpath, str(tmp_dest)])
        if res.returncode != 0:
            print(f"[colab-colibri] Warning: download cache fallito (exit code {res.returncode}).", flush=True)
            raise SystemExit(0)
    else:
        with tempfile.TemporaryDirectory() as tmpd, tmp_dest.open("wb") as out_f:
            for i in range(parts):
                rpart = f"{info['remote_prefix']}.part{i:03d}"
                remote_clean.append(rpart)
                lpart = Path(tmpd) / f"part{i:03d}"
                res = subprocess.run(["colab", "download", "-s", session, rpart, str(lpart)])
                if res.returncode != 0:
                    print(f"[colab-colibri] Warning: download chunk {i} fallito (exit code {res.returncode}).", flush=True)
                    raise SystemExit(0)
                out_f.write(lpart.read_bytes())

    h = hashlib.sha256()
    with tmp_dest.open("rb") as f:
        while True:
            buf = f.read(1024 * 1024)
            if not buf:
                break
            h.update(buf)
    actual_sha = h.hexdigest().lower()
    if expected_sha and actual_sha != expected_sha:
        print(f"[colab-colibri] Warning: checksum SHA-256 cache non corrispondente ({actual_sha} != {expected_sha}).", flush=True)
        raise SystemExit(0)

    tmp_dest.replace(dest_path)
    print(f"[colab-colibri] Build cache salvata in: {dest_path}", flush=True)
except Exception as exc:
    print(f"[colab-colibri] Warning: impossibile salvare la build cache locale ({exc}).", flush=True)
finally:
    tmp_dest.unlink(missing_ok=True)
    for rf in remote_clean:
        subprocess.run(["colab", "rm", "-s", session, rf], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
PYEOF
}

capture_usage_snapshot() {
  python3 - <<'PYEOF' || true
import re, subprocess
try:
    res = subprocess.run(["colab", "usage"], capture_output=True, text=True, timeout=20)
    if res.returncode != 0:
        raise RuntimeError("colab usage failed")
    out = (res.stdout or "") + "\n" + (res.stderr or "")
    m_bal = re.search(r"Current balance:\s*([0-9]+(?:\.[0-9]+)?)\s*compute units", out, re.I)
    if not m_bal:
        raise RuntimeError("balance not found")
    m_rate = re.search(r"Usage rate:\s*([0-9]+(?:\.[0-9]+)?)/hr", out, re.I)
    m_act = re.search(r"Active assignments:\s*([0-9]+)", out, re.I)
    bal = round(float(m_bal.group(1)), 4)
    rate = round(float(m_rate.group(1)), 4) if m_rate else 0.0
    active = int(m_act.group(1)) if m_act else 0
    print(f"{bal:.4f}|{rate:.4f}|{active}")
except Exception:
    pass
PYEOF
}

record_usage_event() {
  local event_name="$1"
  local sess_name="$2"
  local gpu_label="${3:-}"
  local model_label="${4:-}"
  local pre_snap="${5:-}"
  COLIBRI_LOG_PATH="$USAGE_LOG_PATH" \
  COLIBRI_EV="$event_name" \
  COLIBRI_SESS="$sess_name" \
  COLIBRI_GPU="$gpu_label" \
  COLIBRI_MODEL="$model_label" \
  COLIBRI_PRE_SNAP="$pre_snap" \
  python3 - <<'PYEOF' || true
import datetime
import json
import os
import re
import subprocess
from pathlib import Path

log_path = Path(os.environ["COLIBRI_LOG_PATH"])
ev = os.environ["COLIBRI_EV"]
sess = os.environ["COLIBRI_SESS"]
gpu = os.environ["COLIBRI_GPU"]
model = os.environ["COLIBRI_MODEL"]
pre_snap = os.environ.get("COLIBRI_PRE_SNAP", "").strip()

try:
    if pre_snap and "|" in pre_snap:
        b_s, r_s, a_s = pre_snap.split("|", 2)
        bal = round(float(b_s), 4)
        rate = round(float(r_s), 4)
        active = int(a_s)
    else:
        res = subprocess.run(["colab", "usage"], capture_output=True, text=True, timeout=20)
        if res.returncode != 0:
            raise RuntimeError("colab usage failed")
        out = (res.stdout or "") + "\n" + (res.stderr or "")
        m_bal = re.search(r"Current balance:\s*([0-9]+(?:\.[0-9]+)?)\s*compute units", out, re.I)
        if not m_bal:
            raise RuntimeError("balance not found")
        m_rate = re.search(r"Usage rate:\s*([0-9]+(?:\.[0-9]+)?)/hr", out, re.I)
        m_act = re.search(r"Active assignments:\s*([0-9]+)", out, re.I)
        bal = round(float(m_bal.group(1)), 4)
        rate = round(float(m_rate.group(1)), 4) if m_rate else 0.0
        active = int(m_act.group(1)) if m_act else 0
    now = datetime.datetime.now().astimezone()
    entry = {
        "ts": now.isoformat(timespec="seconds"),
        "date": now.strftime("%Y-%m-%d"),
        "event": ev,
        "session": sess,
        "gpu": gpu,
        "model": model,
        "balance": bal,
        "rate_hr": rate,
        "active": active,
    }
    log_path.parent.mkdir(parents=True, exist_ok=True)
    with log_path.open("a", encoding="utf-8") as f:
        f.write(json.dumps(entry, separators=(",", ":")) + "\n")
    print(f"BAL:{bal:.4f}")
except Exception:
    pass
PYEOF
}

last_session_start_balance() {
  local sess_name="$1"
  COLIBRI_LOG_PATH="$USAGE_LOG_PATH" COLIBRI_SESS="$sess_name" python3 - <<'PYEOF' || true
import json
import os
from pathlib import Path

p = Path(os.environ["COLIBRI_LOG_PATH"])
sess = os.environ["COLIBRI_SESS"]
if not p.exists():
    raise SystemExit(0)
for line in reversed(p.read_text(encoding="utf-8").splitlines()):
    s = line.strip()
    if not s:
        continue
    try:
        obj = json.loads(s)
    except Exception:
        continue
    if obj.get("session") == sess:
        if obj.get("event") == "start":
            print(f"{float(obj['balance']):.4f}")
            break
        if obj.get("event") == "stop":
            break
PYEOF
}

show_usage_report() {
  if [[ "$DRY_RUN" -eq 1 ]]; then
    local fetch_label="attivo (interroga colab usage e salva snapshot)"
    [[ "$NO_FETCH" -eq 1 ]] && fetch_label="disabilitato (--no-fetch)"
    echo "[DryRun] Report consumi Colab (${USAGE_LOG_PATH}) | fetch=${fetch_label} | days=${DAYS} | today=${TODAY}"
    return 0
  fi

  if [[ "$NO_FETCH" -eq 0 ]]; then
    local snap_res
    snap_res=$(record_usage_event "snapshot" "$SESSION" "" "" || true)
    if [[ "$snap_res" != BAL:* ]]; then
      echo "[colab-colibri] Warning: impossibile interrogare 'colab usage' live; mostro i dati dal registro locale." >&2
    fi
  fi

  COLIBRI_LOG_PATH="$USAGE_LOG_PATH" COLIBRI_DAYS="$DAYS" COLIBRI_TODAY="$TODAY" python3 - <<'PYEOF'
import datetime
import json
import os
from pathlib import Path

log_path = Path(os.environ["COLIBRI_LOG_PATH"])
days = int(os.environ["COLIBRI_DAYS"])
only_today = os.environ["COLIBRI_TODAY"] == "1"

if not log_path.exists():
    print(f"[colab-colibri] Nessun dato in '{log_path}'.")
    raise SystemExit(0)

entries = []
for raw in log_path.read_text(encoding="utf-8").splitlines():
    s = raw.strip()
    if not s:
        continue
    try:
        obj = json.loads(s)
        dt = datetime.datetime.fromisoformat(str(obj["ts"]))
        entries.append({
            "ts": str(obj["ts"]),
            "dt": dt,
            "date": str(obj["date"]),
            "event": str(obj.get("event", "")),
            "session": str(obj.get("session", "")),
            "gpu": str(obj.get("gpu", "")),
            "model": str(obj.get("model", "")),
            "balance": float(obj["balance"]),
            "rate_hr": float(obj.get("rate_hr", 0.0)),
            "active": int(obj.get("active", 0)),
        })
    except Exception:
        pass

if not entries:
    print(f"[colab-colibri] Registro vuoto in '{log_path}'.")
    raise SystemExit(0)

entries.sort(key=lambda x: x["dt"])
now = datetime.datetime.now().astimezone()
today_str = now.strftime("%Y-%m-%d")
cutoff_str = (now.date() - datetime.timedelta(days=days - 1)).strftime("%Y-%m-%d")

daily_cu = {}
daily_cnt = {}
daily_end = {}
for i, curr in enumerate(entries):
    d = curr["date"]
    daily_cu.setdefault(d, 0.0)
    daily_cnt[d] = daily_cnt.get(d, 0) + 1
    daily_end[d] = curr["balance"]
    if i > 0:
        prev = entries[i - 1]
        if curr["balance"] < prev["balance"]:
            daily_cu[d] += prev["balance"] - curr["balance"]

today_cu = daily_cu.get(today_str, 0.0)
window_cu = sum(v for d, v in daily_cu.items() if d >= cutoff_str)
latest = entries[-1]

print(f"Consumo Google Colab ({log_path}):")
print(f"  Saldo attuale/ultimo : {latest['balance']:.2f} CU (rate: {latest['rate_hr']:.2f}/hr, attive: {latest['active']}, rilevazione: {latest['ts']})")
print(f"  Consumo oggi ({today_str}) : {today_cu:.2f} CU")
if not only_today:
    print(f"  Consumo ultimi {days} gg  : {window_cu:.2f} CU")
    day_keys = sorted((d for d in daily_cu if d >= cutoff_str), reverse=True)
    if day_keys:
        print()
        print("Dettaglio giornaliero:")
        print(f"  {'Data':<12} {'CU usate':>10} {'Eventi':>8} {'Saldo finale':>14}")
        for dk in day_keys:
            print(f"  {dk:<12} {daily_cu[dk]:>10.2f} {daily_cnt[dk]:>8} {daily_end[dk]:>14.2f}")

open_starts = {}
paired = []
for ev in entries:
    if ev["event"] == "start":
        open_starts[ev["session"]] = ev
    elif ev["event"] == "stop" and ev["session"] in open_starts:
        st = open_starts.pop(ev["session"])
        cu = max(0.0, st["balance"] - ev["balance"])
        paired.append({
            "date": ev["date"],
            "start": st["dt"].strftime("%H:%M"),
            "end": ev["dt"].strftime("%H:%M"),
            "session": ev["session"],
            "gpu": st["gpu"] or "-",
            "model": st["model"] or "-",
            "cu": cu,
        })

filtered = [s for s in paired if (s["date"] == today_str if only_today else s["date"] >= cutoff_str)]
if filtered:
    print()
    print("Ultime sessioni chiuse:")
    print(f"  {'Data':<10} {'Orario':<11} {'Sessione':<12} {'GPU':<10} {'Modello':<16} {'CU':>8}")
    for s in reversed(filtered[-10:]):
        print(f"  {s['date']:<10} {s['start'] + '-' + s['end']:<11} {s['session']:<12} {s['gpu']:<10} {s['model']:<16} {s['cu']:>8.2f}")
PYEOF
}

watch_colab_colibri() {
  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "[DryRun] Monitoraggio 'colab-colibri watch' (sessione=${SESSION}, interval=${INTERVAL_SEC}s, once=${ONCE}, noClear=${NO_CLEAR})"
    echo "[DryRun] Canali: colab status -s ${SESSION} + colab exec (IDLE) / colab ssh senza --force (BUSY) + HTTP http://127.0.0.1:${LOCAL_PORT}/v1/models"
    return 0
  fi

  COLIBRI_SESSION="$SESSION" \
  COLIBRI_LOCAL_PORT="$LOCAL_PORT" \
  COLIBRI_UI_PORT="$UI_PORT" \
  COLIBRI_INTERVAL="$INTERVAL_SEC" \
  COLIBRI_ONCE="$ONCE" \
  COLIBRI_NO_CLEAR="$NO_CLEAR" \
  python3 - <<'PYEOF'
import base64
import json
import os
import re
import subprocess
import sys
import time
import urllib.request

session = os.environ["COLIBRI_SESSION"]
local_port = int(os.environ["COLIBRI_LOCAL_PORT"])
ui_port = int(os.environ["COLIBRI_UI_PORT"])
interval = int(os.environ["COLIBRI_INTERVAL"])
once = os.environ["COLIBRI_ONCE"] == "1"
no_clear = os.environ["COLIBRI_NO_CLEAR"] == "1"

REMOTE_PY = r'''
import json, os, subprocess, sys
from pathlib import Path

def read_mem_gib():
    tot = avail = 0
    try:
        for line in Path("/proc/meminfo").read_text(encoding="utf-8", errors="ignore").splitlines():
            if line.startswith("MemTotal:"):
                tot = int(line.split()[1]) * 1024
            elif line.startswith("MemAvailable:"):
                avail = int(line.split()[1]) * 1024
    except Exception:
        return None, None
    return (None, None) if tot <= 0 else (round((tot - avail) / (1024 ** 3), 1), round(tot / (1024 ** 3), 1))

def read_disk():
    try:
        st = os.statvfs("/content")
        total, free = st.f_blocks * st.f_frsize, st.f_bavail * st.f_frsize
        used = total - free
        return round(used / (1024 ** 3), 1), round(total / (1024 ** 3), 1), round((used / total) * 100.0, 1) if total > 0 else 0.0
    except Exception:
        return None, None, None

def read_gpu():
    try:
        res = subprocess.run(["nvidia-smi", "--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu", "--format=csv,noheader,nounits"], capture_output=True, text=True, timeout=3)
        if res.returncode == 0 and res.stdout.strip():
            parts = [p.strip() for p in res.stdout.splitlines()[0].split(",")]
            if len(parts) >= 5:
                return {"name": parts[0], "util_pct": int(float(parts[1])), "vram_used_mib": int(float(parts[2])), "vram_total_mib": int(float(parts[3])), "temp_c": int(float(parts[4]))}
    except Exception:
        pass
    return None

def dir_size_bytes(path: Path) -> int:
    total = 0
    if not path.exists():
        return 0
    for root, _, files in os.walk(path):
        for fn in files:
            try:
                total += (Path(root) / fn).stat().st_size
            except OSError:
                pass
    return total

def scan_procs():
    found = set()
    for p in Path("/proc").iterdir():
        if not p.name.isdigit():
            continue
        try:
            raw = (p / "cmdline").read_bytes()
            if not raw:
                continue
            low = raw.replace(b"\x00", b" ").decode("utf-8", "ignore").lower()
            if "nvcc" in low or "cicc" in low or "ptxas" in low:
                found.add("nvcc")
            elif "/usr/bin/make" in low or "make -c /content/colibri" in low:
                found.add("make")
            elif "git clone" in low and "colibri" in low:
                found.add("git-clone")
            elif "c/coli setup" in low:
                found.add("coli-setup")
            elif "c/coli start" in low:
                found.add("coli-start")
            elif "/content/colibri/c/qwen" in low or "/content/colibri/c/deepseek" in low or "/content/colibri/c/glm" in low:
                found.add("engine")
        except Exception:
            pass
    return [k for k in ("nvcc", "make", "git-clone", "coli-setup", "coli-start", "engine") if k in found]

def read_coli_status():
    coli = Path("/content/colibri/c/coli")
    if not coli.exists():
        return None, None
    try:
        res = subprocess.run([sys.executable, str(coli), "status", "--json"], cwd="/content/colibri", capture_output=True, text=True, timeout=4)
        if res.returncode == 0 and res.stdout.strip():
            srv = json.loads(res.stdout).get("server") or {}
            return srv.get("state"), srv.get("model_id")
    except Exception:
        pass
    return None, None

def tail_lines(path: Path, n: int = 3):
    if not path.exists():
        return []
    try:
        return [ln.rstrip() for ln in path.read_text(encoding="utf-8", errors="ignore").splitlines() if ln.strip()][-n:]
    except Exception:
        return []

ram_u, ram_t = read_mem_gib()
d_u, d_t, d_p = read_disk()
gpu = read_gpu()
models_bytes = dir_size_bytes(Path("/content/colibri-models"))
procs = scan_procs()
coli_state, served_id = read_coli_status()

if coli_state == "ready":
    phase = "READY"
elif coli_state == "loading":
    phase = "LOADING_MODEL"
elif coli_state == "error":
    phase = "ERROR"
elif "nvcc" in procs or "make" in procs:
    phase = "BUILDING_CUDA"
elif "git-clone" in procs:
    phase = "CLONING_REPO"
elif "coli-setup" in procs and models_bytes > 0:
    phase = "DOWNLOADING_MODEL"
elif "coli-setup" in procs:
    phase = "SETUP_COLIBRI"
elif "coli-start" in procs:
    phase = "STARTING_SERVER"
elif coli_state == "stopped":
    phase = "STOPPED"
else:
    phase = "VM_IDLE"

log_path = Path("/root/.local/share/colibri/logs/build-cuda.log" if phase == "BUILDING_CUDA" else "/root/.local/share/colibri/logs/serve.log")
log_src = log_path.name
print("COLIBRI_WATCH_JSON:" + json.dumps({
    "phase": phase, "coli_state": coli_state, "served_model_id": served_id,
    "gpu": gpu, "ram_used_gib": ram_u, "ram_total_gib": ram_t,
    "disk_used_gib": d_u, "disk_total_gib": d_t, "disk_pct": d_p,
    "models_bytes": models_bytes, "active_proc": procs,
    "log_source": log_src, "log_tail": tail_lines(log_path, 3),
}))
'''

encoded_py = base64.b64encode(REMOTE_PY.encode("utf-8")).decode("ascii")
cmd_py = f"import base64; exec(base64.b64decode('{encoded_py}').decode('utf-8'))"
status_re = re.compile(r"^\[[^\]]+\]\s+(\S+)\s+\|\s+Hardware:\s+([^|]+?)\s+\|\s+Shape:\s+([^|]+?)\s+\|\s+Variant:\s+[^|]+?(?:\s+\|\s+Status:\s+(\S+))?$")

def probe_http(url: str):
    try:
        with urllib.request.urlopen(url, timeout=2) as resp:
            return True, resp.status, resp.read().decode("utf-8", "ignore")
    except Exception:
        return False, 0, ""

def fetch_remote(vm_status: str):
    try:
        if vm_status == "IDLE":
            channel = "colab exec"
            res = subprocess.run(["colab", "exec", "-s", session, "--timeout", "15"], input=cmd_py, capture_output=True, text=True, timeout=25)
        else:
            channel = "colab ssh"
            res = subprocess.run(["colab", "ssh", "-s", session, "--", f'python3 -c "{cmd_py}"'], capture_output=True, text=True, timeout=20)
        txt = (res.stdout or "") + "\n" + (res.stderr or "")
        for ln in reversed(txt.splitlines()):
            if ln.startswith("COLIBRI_WATCH_JSON:"):
                return True, channel, "", json.loads(ln[len("COLIBRI_WATCH_JSON:"):].strip())
        if "429" in txt or "Already-active SSH" in txt:
            return False, channel, "SSH occupata dal tunnel (HTTP 429) mentre il kernel è BUSY", None
        return False, channel, f"telemetria remota non disponibile ({channel} exit={res.returncode})", None
    except Exception as exc:
        return False, "remote", str(exc), None

prev_bytes = None
prev_ts = None

try:
    while True:
        now_str = time.strftime("%H:%M:%S")
        st_res = subprocess.run(["colab", "status", "-s", session], capture_output=True, text=True, timeout=15)
        st_txt = (st_res.stdout or "") + "\n" + (st_res.stderr or "")
        st_line = next((ln.strip() for ln in st_txt.splitlines() if ln.strip().startswith("[")), None)
        vm_found = (st_res.returncode == 0 and st_line is not None)
        vm_ep, vm_hw, vm_shape, vm_state = "-", "-", "-", "OFFLINE"
        if vm_found:
            m = status_re.match(st_line)
            if m:
                vm_ep, vm_hw, vm_shape = m.group(1).strip(), m.group(2).strip(), m.group(3).strip()
                vm_state = (m.group(4) or "IDLE").strip().upper()
            else:
                vm_state = "IDLE"

        api_up, api_code, api_body = probe_http(f"http://127.0.0.1:{local_port}/v1/models")
        ui_up, ui_code, _ = probe_http(f"http://127.0.0.1:{ui_port}/") if ui_port > 0 else (False, 0, "")
        api_models = ""
        if api_up and api_body:
            try:
                ids = [x.get("id", "") for x in json.loads(api_body).get("data", []) if x.get("id")]
                if ids:
                    api_models = f" (models: {', '.join(ids)})"
            except Exception:
                pass

        rem_ok, rem_ch, rem_note, rem_data = (fetch_remote(vm_state) if vm_found else (False, "", "", None))
        if not vm_found:
            phase = "WAITING_VM"
        elif rem_ok and rem_data:
            phase = rem_data.get("phase", "VM_READY")
        elif api_up:
            phase = "READY"
        elif vm_state == "BUSY":
            phase = "VM_BUSY"
        else:
            phase = "VM_READY"

        dl_rate = ""
        if rem_ok and rem_data and rem_data.get("models_bytes") is not None:
            cur_b = int(rem_data["models_bytes"])
            cur_t = time.monotonic()
            if prev_bytes is not None and prev_ts is not None and (cur_t - prev_ts) > 0.5 and cur_b > prev_bytes:
                mbps = ((cur_b - prev_bytes) / (1024 * 1024)) / (cur_t - prev_ts)
                dl_rate = f" ({mbps:.1f} MB/s)"
            prev_bytes, prev_ts = cur_b, cur_t

        if not once and not no_clear:
            print("\033[2J\033[H", end="")

        print(f"=== colab-colibri watch [{now_str}] | session: {session} ===")
        if not vm_found:
            print("VM Colab   : non trovata (in attesa di 'colab-colibri'...)")
        else:
            print(f"VM Colab   : {vm_ep} | {vm_hw} ({vm_shape}) | kernel={vm_state}")
        print(f"Fase       : {phase}")

        if rem_ok and rem_data:
            g = rem_data.get("gpu")
            if g:
                print(f"GPU        : {g['name']} | util {g['util_pct']}% | VRAM {g['vram_used_mib']}/{g['vram_total_mib']} MiB | {g['temp_c']} C")
            if rem_data.get("ram_used_gib") is not None:
                print(f"RAM / Disco: {rem_data['ram_used_gib']}/{rem_data['ram_total_gib']} GiB RAM | /content {rem_data['disk_used_gib']}/{rem_data['disk_total_gib']} GiB ({rem_data['disk_pct']}%)")
            mod_gib = int(rem_data.get("models_bytes") or 0) / (1024 ** 3)
            procs = ", ".join(rem_data.get("active_proc") or []) or "nessuno"
            print(f"Modelli    : {mod_gib:.2f} GiB scaricati{dl_rate} | processi: {procs}")
            if rem_data.get("coli_state"):
                print(f"Colibri    : state={rem_data['coli_state']} | model_id={rem_data.get('served_model_id') or '-'} (via {rem_ch})")
        elif vm_found and rem_note:
            print(f"Telemetria : {rem_note}")

        api_lbl = f"UP (HTTP {api_code}){api_models}" if api_up else "offline"
        ui_lbl = "disabilitata" if ui_port <= 0 else (f"UP (HTTP {ui_code})" if ui_up else "offline")
        print(f"Tunnel LOC : API :{local_port} {api_lbl} | UI :{ui_port} {ui_lbl}")

        if rem_ok and rem_data and rem_data.get("log_tail"):
            print(f"Ultime righe ({rem_data.get('log_source')}):")
            for ln in rem_data["log_tail"]:
                print(f"  {ln}")

        if once:
            break
        print(f"\nAggiornamento ogni {interval}s (Ctrl+C per uscire)...")
        time.sleep(interval)
except KeyboardInterrupt:
    print("\nMonitoraggio terminato.")
PYEOF
}

case "$ACTION" in
  sync-codex-router)
    sync_codex_router_config
    ;;

  cache)
    show_or_clear_build_cache
    ;;

  usage)
    show_usage_report
    ;;

  watch)
    watch_colab_colibri
    ;;

  attach)
    if [[ "$DRY_RUN" -eq 1 ]]; then
      echo "[DryRun] Attach di una VM Colab attiva alla sessione '$SESSION' (endpoint=${ENDPOINT:-auto})"
      echo "[DryRun] Aggiornamento ~/.config/colab-cli/sessions.json + colab status -s $SESSION"
      exit 0
    fi
    attach_colab_session
    echo "Sessione '$SESSION' pronta. Esegui: $0 --reuse-session --session $SESSION"
    ;;

  models)
    cat <<'EOF'
Catalogo rapido Colibri:
  qwen4-35b-iq3           | Qwen4-35B-A3B GSQ-RCO IQ3_XXS (DEFAULT, 38 GB download, 14 GB GPU)
  qwen4-35b               | Qwen4-35B-A3B UD-Q4_K_XL (37 GB download)
  qwen36-35b              | Qwen3.6-35B-A3B (23 GB download)
  qwen3-coder             | Qwen3-Coder-30B-A3B UD-Q4_K_XL (17.7 GB download)
  qwen3-coder-q3          | Qwen3-Coder-30B-A3B UD-Q3_K_XL (13.8 GB download)
  flint                   | Flint 40B MoE UD-Q4_K_XL (25 GB download)
  qwen38-flash-next-iq2xs | Qwen3.8-Flash-Next 125B UD-IQ2_XS (80 GB download)
  deepseek-v4-flash       | DeepSeek V4 Flash 284B (167 GB download)
EOF
    ;;

  status)
    if [[ "$DRY_RUN" -eq 1 ]]; then
      echo "[DryRun] colab status -s $SESSION"
      echo "[DryRun] colab exec -s $SESSION <python3 /content/colibri/c/coli status>"
      exit 0
    fi
    colab status -s "$SESSION"
    printf 'import subprocess, sys\nsys.exit(subprocess.call(["python3", "/content/colibri/c/coli", "status"]))\n' | colab exec -s "$SESSION" || true
    ;;

  logs)
    if [[ "$DRY_RUN" -eq 1 ]]; then
      echo "[DryRun] colab exec -s $SESSION <python3 /content/colibri/c/coli logs -n $LINES>"
      exit 0
    fi
    printf 'import subprocess, sys\nsys.exit(subprocess.call(["python3", "/content/colibri/c/coli", "logs", "-n", "%s"]))\n' "$LINES" | colab exec -s "$SESSION"
    ;;

  stop)
    if [[ "$DRY_RUN" -eq 1 ]]; then
      echo "[DryRun] colab exec -s $SESSION <python3 /content/colibri/c/coli stop>"
      echo "[DryRun] colab stop -s $SESSION"
      echo "[DryRun] Registrazione evento 'stop' in '${USAGE_LOG_PATH}'"
      exit 0
    fi
    PREV_START_BAL=$(last_session_start_balance "$SESSION" || true)
    printf 'import subprocess, sys\nsys.exit(subprocess.call(["python3", "/content/colibri/c/coli", "stop"]))\n' | colab exec -s "$SESSION" >/dev/null 2>&1 || true
    if colab stop -s "$SESSION"; then
      STOP_RES=$(record_usage_event "stop" "$SESSION" "" "" || true)
      if [[ "$STOP_RES" == BAL:* && -n "$PREV_START_BAL" ]]; then
        STOP_BAL="${STOP_RES#BAL:}"
        python3 - "$SESSION" "$PREV_START_BAL" "$STOP_BAL" <<'PYEOF'
import sys
sess, sb, eb = sys.argv[1], float(sys.argv[2]), float(sys.argv[3])
print(f"[colab-colibri] Consumo sessione '{sess}': {max(0.0, sb - eb):.2f} CU (saldo residuo: {eb:.2f} CU)")
PYEOF
      fi
    else
      exit $?
    fi
    ;;

  tunnel)
    if [[ "$DRY_RUN" -eq 1 ]]; then
      echo "[DryRun] ssh -N -L ${LOCAL_PORT}:127.0.0.1:${REMOTE_PORT} ... root@colab-runtime"
      exit 0
    fi
    echo "Tunnel SSH privato attivo verso sessione '${SESSION}':"
    [[ "$UI_PORT" -gt 0 ]] && echo "  Browser Chat : http://127.0.0.1:${UI_PORT}/"
    echo "  OpenAI API   : http://127.0.0.1:${LOCAL_PORT}/v1"
    echo "  Anthropic API: http://127.0.0.1:${LOCAL_PORT}"
    echo "Premi Ctrl+C per chiudere il tunnel (la VM resta attiva)."
    mapfile -d '' -t SSH_ARGS < <(build_ssh_args)
    exec ssh "${SSH_ARGS[@]}"
    ;;

  up)
    mapfile -d '' -t NEW_ARGS < <(build_colab_new_args "$GPU" "$TPU" "$HIGH_MEM")
    EFFECTIVE_KEEP_ON_EXIT=$(( KEEP_ON_EXIT || ATTACH ))

    if [[ "$DRY_RUN" -eq 1 ]]; then
      START_MODEL_LABEL="${HF_REPO:-$MODEL}"
    START_HW_LABEL="$GPU"
    if [[ -n "$TPU" ]]; then
      START_HW_LABEL="TPU-${TPU}"
    elif [[ "$HIGH_MEM" -eq 1 && "$GPU" != "L4" ]]; then
      START_HW_LABEL="${GPU}-HighMem"
    fi
    START_BAL_RES=$(record_usage_event "start" "$SESSION" "$START_HW_LABEL" "$START_MODEL_LABEL" || true)
    START_BAL=""
    [[ "$START_BAL_RES" == BAL:* ]] && START_BAL="${START_BAL_RES#BAL:}"

    if [[ "$ATTACH" -eq 1 ]]; then
        echo "[DryRun] Attach di una VM Colab attiva alla sessione '$SESSION' (endpoint=${ENDPOINT:-auto}) (--attach)"
      elif [[ "$REUSE_SESSION" -eq 0 ]]; then
        echo "[DryRun] colab ${NEW_ARGS[*]} (tentativi=$(( ALLOC_RETRIES + 1 )), delayBase=${ALLOC_RETRY_DELAY}s)"
        if [[ -n "$FALLBACK_GPU" && "$FALLBACK_GPU" != "$GPU" && -z "$TPU" ]]; then
          FB_HM=$FALLBACK_HIGH_MEM
          [[ "$FALLBACK_GPU" == "T4" ]] && FB_HM=1
          mapfile -d '' -t FB_ARGS < <(build_colab_new_args "$FALLBACK_GPU" "" "$FB_HM")
          echo "[DryRun] Fallback se non disponibile: colab ${FB_ARGS[*]}"
        fi
      else
        echo "[DryRun] Riuso sessione esistente '$SESSION' (--reuse-session)"
      fi
      model_label="${HF_REPO:-$MODEL}"
      cache_mode="ATTIVA (default)"
      if [[ "$NO_BUILD_CACHE" -eq 1 ]]; then
        cache_mode="DISABILITATA (--no-build-cache)"
      elif [[ "$REBUILD_CACHE" -eq 1 ]]; then
        cache_mode="ATTIVA (REBUILD FORZATO --rebuild-cache)"
      fi
      echo "[DryRun] Build cache CUDA: ${cache_mode} | dir=${BUILD_CACHE_DIR}"
      if [[ "$NO_BUILD_CACHE" -eq 1 ]]; then
        echo "[DryRun] colab exec -s $SESSION --timeout 0 --env COLIBRI_MODEL=$model_label --env COLIBRI_BACKEND=$BACKEND --env COLIBRI_CTX=$CTX --env COLIBRI_REMOTE_PORT=$REMOTE_PORT --env COLIBRI_SERVE_MODEL_ID=$SERVE_MODEL_ID -f <setup_colibri.py>"
      else
        echo "[DryRun] Fase 1 (Probe)  : colab exec -s $SESSION --timeout 0 --env COLIBRI_MODEL=$model_label --env COLIBRI_BACKEND=$BACKEND -f <probe_colibri.py>"
        echo "[DryRun] Fase 2 (Upload) : se cache_key presente in '${BUILD_CACHE_DIR}', upload su VM (diretto <=6MB o chunked)"
        echo "[DryRun] Fase 3 (Setup)  : colab exec -s $SESSION --timeout 0 --env COLIBRI_SKIP_PREP=1 --env COLIBRI_MODEL=$model_label --env COLIBRI_BACKEND=$BACKEND --env COLIBRI_CTX=$CTX --env COLIBRI_REMOTE_PORT=$REMOTE_PORT --env COLIBRI_SERVE_MODEL_ID=$SERVE_MODEL_ID -f <setup_colibri.py>"
        echo "[DryRun] Fase 4 (Save)   : se compilato su VM, download in '${BUILD_CACHE_DIR}' con verifica SHA-256"
      fi
      if [[ "$SYNC_CODEX_ROUTER" -eq 1 ]]; then
        sync_codex_router_config
      fi
      if [[ "$NO_TUNNEL" -eq 1 ]]; then
        echo "[DryRun] --no-tunnel attivo."
      else
        echo "[DryRun] ssh -N -L ${LOCAL_PORT}:127.0.0.1:${REMOTE_PORT} ... root@colab-runtime"
        if [[ "$EFFECTIVE_KEEP_ON_EXIT" -eq 0 ]]; then
          echo "[DryRun] Alla chiusura (Ctrl+C): colab stop -s $SESSION"
        elif [[ "$ATTACH" -eq 1 ]]; then
          echo "[DryRun] --attach attivo: la VM esterna non verrà fermata alla chiusura del tunnel."
        fi
      fi
      exit 0
    fi

    START_MODEL_LABEL="${HF_REPO:-$MODEL}"
    ACTUAL_GPU="$GPU"
    ACTUAL_TPU="$TPU"
    ACTUAL_HIGH_MEM="$HIGH_MEM"
    CREATED_FRESH_VM=0
    SETUP_COMPLETED=0

    PRE_START_SNAP=$(capture_usage_snapshot || true)

    if [[ "$ATTACH" -eq 1 ]]; then
      attach_colab_session
    elif [[ "$REUSE_SESSION" -eq 0 ]]; then
      if allocate_colab_with_retry "$GPU" "$TPU" "$HIGH_MEM"; then
        CREATED_FRESH_VM=1
      elif [[ -n "$FALLBACK_GPU" && "$FALLBACK_GPU" != "$GPU" && -z "$TPU" ]]; then
        FB_HM=$FALLBACK_HIGH_MEM
        [[ "$FALLBACK_GPU" == "T4" ]] && FB_HM=1
        echo "[colab-colibri] ${GPU} non disponibile. Avvio fallback automatico su ${FALLBACK_GPU}..."
        if allocate_colab_with_retry "$FALLBACK_GPU" "" "$FB_HM"; then
          ACTUAL_GPU="$FALLBACK_GPU"
          ACTUAL_TPU=""
          ACTUAL_HIGH_MEM="$FB_HM"
          CREATED_FRESH_VM=1
        else
          echo "Allocazione VM fallita." >&2
          exit 1
        fi
      else
        echo "Allocazione VM fallita dopo tutti i tentativi configurati." >&2
        exit 1
      fi
    fi

    START_HW_LABEL="$ACTUAL_GPU"
    if [[ -n "$ACTUAL_TPU" ]]; then
      START_HW_LABEL="TPU-${ACTUAL_TPU}"
    elif [[ "$ACTUAL_HIGH_MEM" -eq 1 && "$ACTUAL_GPU" != "L4" ]]; then
      START_HW_LABEL="${ACTUAL_GPU}-HighMem"
    fi
    START_BAL_RES=$(record_usage_event "start" "$SESSION" "$START_HW_LABEL" "$START_MODEL_LABEL" "$PRE_START_SNAP" || true)
    START_BAL=""
    [[ "$START_BAL_RES" == BAL:* ]] && START_BAL="${START_BAL_RES#BAL:}"

    TMP_PROBE=""
    TMP_PY=$(mktemp /tmp/colab-colibri-setup-XXXXXX.py)
    TMP_PROBE_LOG=$(mktemp /tmp/colab-colibri-probe-log-XXXXXX.txt)
    TMP_SETUP_LOG=$(mktemp /tmp/colab-colibri-setup-log-XXXXXX.txt)
    cleanup_tmp() { rm -f "$TMP_PY" "$TMP_PROBE" "$TMP_PROBE_LOG" "$TMP_SETUP_LOG"; }
    cleanup_on_setup_exit() {
      local rc=$?
      cleanup_tmp
      if [[ "$SETUP_COMPLETED" -eq 0 && "$rc" -ne 0 ]]; then
        if [[ "$CREATED_FRESH_VM" -eq 1 && "$KEEP_ON_EXIT" -eq 0 ]]; then
          echo ""
          echo "[colab-colibri] Setup fallito su VM '${SESSION}' appena creata: arresto automatico per evitare consumi inutili..." >&2
          if colab stop -s "$SESSION"; then
            STOP_RES=$(record_usage_event "stop" "$SESSION" "$START_HW_LABEL" "$START_MODEL_LABEL" || true)
            if [[ "$STOP_RES" == BAL:* && -n "$START_BAL" ]]; then
              STOP_BAL="${STOP_RES#BAL:}"
              python3 - "$SESSION" "$START_BAL" "$STOP_BAL" <<'PYEOF'
import sys
sess, sb, eb = sys.argv[1], float(sys.argv[2]), float(sys.argv[3])
print(f"[colab-colibri] Consumo sessione '{sess}': {max(0.0, sb - eb):.2f} CU (saldo residuo: {eb:.2f} CU)")
PYEOF
            fi
          else
            echo "[colab-colibri] ATTENZIONE: arresto automatico di '${SESSION}' non riuscito. Fermala manualmente con:" >&2
            echo "  $0 stop --session $SESSION" >&2
          fi
        else
          echo ""
          echo "[colab-colibri] Setup fallito: la VM '${SESSION}' è stata lasciata ACCESA." >&2
          echo "  Per fermarla : $0 stop --session $SESSION" >&2
          echo "  Per riprovare: $0 --reuse-session --session $SESSION" >&2
        fi
      fi
    }
    trap cleanup_on_setup_exit EXIT

    PROBE_JSON=""
    CACHE_KEY=""
    ALREADY_BUILT=0
    UPLOAD_OK=0
    UPLOAD_PARTS=0
    UPLOAD_SHA=""

    if [[ "$NO_BUILD_CACHE" -eq 0 ]]; then
      TMP_PROBE=$(mktemp /tmp/colab-colibri-probe-XXXXXX.py)
      write_probe_py "$TMP_PROBE"
      PROBE_ARGS=(
        exec -s "$SESSION" --timeout 0
        --env "COLIBRI_MODEL=$MODEL"
        --env "COLIBRI_BACKEND=$BACKEND"
      )
      if [[ -n "$HF_REPO" && -n "$HF_FILE" ]]; then
        PROBE_ARGS+=(--env "COLIBRI_HF_REPO=$HF_REPO")
      fi
      PROBE_ARGS+=(-f "$TMP_PROBE")

      echo "[colab-colibri] Analisi ambiente VM e verifica build cache CUDA..."
      colab "${PROBE_ARGS[@]}" 2>&1 | tee "$TMP_PROBE_LOG" | grep -v '^COLIBRI_PROBE_JSON:' || true
      PROBE_JSON=$(grep '^COLIBRI_PROBE_JSON:' "$TMP_PROBE_LOG" | tail -n 1 | sed 's/^COLIBRI_PROBE_JSON://' || true)
      if [[ -z "$PROBE_JSON" ]]; then
        echo "Errore: impossibile leggere i metadati della VM dalla fase probe." >&2
        exit 1
      fi
      CACHE_KEY=$(COLIBRI_P="$PROBE_JSON" python3 -c 'import json, os; print(json.loads(os.environ["COLIBRI_P"])["cache_key"])')
      ALREADY_BUILT=$(COLIBRI_P="$PROBE_JSON" python3 -c 'import json, os; print(1 if json.loads(os.environ["COLIBRI_P"]).get("already_built") else 0)')

      LOCAL_ARCHIVE="${BUILD_CACHE_DIR}/${CACHE_KEY}.tar.xz"
      if [[ "$ALREADY_BUILT" -eq 1 ]]; then
        echo "[colab-colibri] Binario CUDA già presente sulla VM (${CACHE_KEY})."
      elif [[ "$REBUILD_CACHE" -eq 0 && -f "$LOCAL_ARCHIVE" ]]; then
        UP_RES=$(upload_build_cache_to_vm "$LOCAL_ARCHIVE")
        IFS='|' read -r UPLOAD_OK UPLOAD_PARTS UPLOAD_SHA <<< "${UP_RES:-0|0|}"
        UPLOAD_OK=${UPLOAD_OK:-0}
        UPLOAD_PARTS=${UPLOAD_PARTS:-0}
      elif [[ "$REBUILD_CACHE" -eq 1 ]]; then
        echo "[colab-colibri] --rebuild-cache attivo: compilazione pulita e aggiornamento cache (${CACHE_KEY})."
      else
        echo "[colab-colibri] Cache miss (${CACHE_KEY}): compilazione sulla VM e salvataggio locale al termine."
      fi
    fi

    cat > "$TMP_PY" <<'PYEOF'
import hashlib
import json
import os
import subprocess
import sys
import tarfile
import time
from pathlib import Path

MODEL = os.environ.get("COLIBRI_MODEL", "qwen4-35b-iq3")
HF_REPO = os.environ.get("COLIBRI_HF_REPO", "").strip()
HF_FILE = os.environ.get("COLIBRI_HF_FILE", "").strip()
BACKEND = os.environ.get("COLIBRI_BACKEND", "auto")
CTX = int(os.environ.get("COLIBRI_CTX", "0") or "0")
REMOTE_PORT = int(os.environ.get("COLIBRI_REMOTE_PORT", "8000") or "8000")
SERVE_MODEL_ID = os.environ.get("COLIBRI_SERVE_MODEL_ID", "active").strip()

SKIP_PREP = os.environ.get("COLIBRI_SKIP_PREP", "0") == "1"
CACHE_KEY = os.environ.get("COLIBRI_CACHE_KEY", "").strip()
RESTORE_CACHE = os.environ.get("COLIBRI_RESTORE_CACHE", "").strip()
RESTORE_PARTS = int(os.environ.get("COLIBRI_RESTORE_PARTS", "0") or "0")
RESTORE_SHA256 = os.environ.get("COLIBRI_RESTORE_SHA256", "").strip().lower()
SAVE_CACHE = os.environ.get("COLIBRI_SAVE_CACHE", "0") == "1"

if SERVE_MODEL_ID:
    os.environ["COLI_MODEL_ID"] = SERVE_MODEL_ID

COLIBRI_DIR = Path("/content/colibri")
C_DIR = COLIBRI_DIR / "c"
MODELS_DIR = Path("/content/colibri-models")
CHUNK_SIZE = 6 * 1024 * 1024


def run(cmd, cwd=None, check=True):
    print(f"+ {' '.join(cmd)}", flush=True)
    env = os.environ.copy()
    env["PYTHONUNBUFFERED"] = "1"
    proc = subprocess.Popen(
        cmd,
        cwd=cwd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
        errors="replace",
        env=env,
    )
    if proc.stdout is not None:
        for line in proc.stdout:
            print(line, end="", flush=True)
    rc = proc.wait()
    if check and rc != 0:
        raise subprocess.CalledProcessError(rc, cmd)
    return rc


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while True:
            chunk = f.read(1024 * 1024)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest().lower()


def is_elf_file(path: Path) -> bool:
    try:
        with path.open("rb") as f:
            return f.read(4) == b"\x7fELF"
    except OSError:
        return False


def max_source_mtime() -> float:
    latest = 0.0
    res = subprocess.run(["git", "-C", str(COLIBRI_DIR), "ls-files", "c"], capture_output=True, text=True)
    if res.returncode == 0:
        for rel in res.stdout.splitlines():
            p = COLIBRI_DIR / rel.strip()
            try:
                st = p.stat()
                if st.st_mtime > latest:
                    latest = st.st_mtime
            except OSError:
                pass
    return latest


def restore_build_cache() -> bool:
    archive_path = Path(RESTORE_CACHE)
    part_paths = []
    try:
        if RESTORE_PARTS > 0:
            with archive_path.open("wb") as out_f:
                for i in range(RESTORE_PARTS):
                    part_p = Path(f"/content/colibri-build-cache.part{i:03d}")
                    part_paths.append(part_p)
                    out_f.write(part_p.read_bytes())
        if not archive_path.exists():
            print("[colab-colibri] Warning: archivio cache assente su VM; procedo con compilazione normale.", flush=True)
            return False
        if RESTORE_SHA256:
            actual = sha256_file(archive_path)
            if actual != RESTORE_SHA256:
                print(f"[colab-colibri] Warning: SHA-256 cache non valido ({actual} != {RESTORE_SHA256}); ricompilo.", flush=True)
                return False

        c_root = C_DIR.resolve()
        extracted_files = []
        with tarfile.open(archive_path, "r:xz") as tf:
            members = tf.getmembers()
            for m in members:
                if m.issym() or m.islnk() or m.ischr() or m.isblk() or m.isfifo():
                    raise ValueError(f"Tipo membro tar non sicuro: {m.name}")
                rel = Path(m.name)
                if rel.is_absolute() or ".." in rel.parts:
                    raise ValueError(f"Percorso tar non sicuro: {m.name}")
                dest = (c_root / rel).resolve()
                if dest != c_root and c_root not in dest.parents:
                    raise ValueError(f"Percorso fuori da c/: {m.name}")
            for m in members:
                rel = Path(m.name)
                dest = c_root / rel
                if m.isdir():
                    dest.mkdir(parents=True, exist_ok=True)
                    continue
                if not m.isreg():
                    continue
                dest.parent.mkdir(parents=True, exist_ok=True)
                src_f = tf.extractfile(m)
                if src_f is None:
                    continue
                with src_f, dest.open("wb") as out_f:
                    while True:
                        buf = src_f.read(1024 * 1024)
                        if not buf:
                            break
                        out_f.write(buf)
                mode = m.mode & 0o777
                if mode:
                    os.chmod(dest, mode)
                extracted_files.append(dest)

        if not extracted_files:
            return False

        max_src = max_source_mtime()
        now = time.time()
        if now <= max_src + 0.05:
            time.sleep(max(0.05, (max_src + 0.15) - now))
            now = time.time()
        t_obj = min(max(max_src + 0.01, now - 0.05), now)
        t_bin = min(max(t_obj + 0.01, now - 0.01), now)

        for p in extracted_files:
            if p.suffix in {".o", ".d", ".a", ".so"}:
                os.utime(p, (t_obj, t_obj))
            elif is_elf_file(p) or os.access(p, os.X_OK):
                os.utime(p, (t_bin, t_bin))
            else:
                os.utime(p, (t_obj, t_obj))

        if CACHE_KEY:
            (C_DIR / ".colab_colibri_cache_key").write_text(CACHE_KEY, encoding="utf-8")
        print(f"[colab-colibri] Ripristinati {len(extracted_files)} file di build CUDA dalla cache locale.", flush=True)
        return True
    except Exception as exc:
        print(f"[colab-colibri] Warning: ripristino cache fallito ({exc}); ricompilo normalmente.", flush=True)
        return False
    finally:
        for p in part_paths:
            p.unlink(missing_ok=True)
        archive_path.unlink(missing_ok=True)


def pack_build_cache():
    if not CACHE_KEY:
        return
    try:
        res = subprocess.run(
            ["git", "-C", str(COLIBRI_DIR), "ls-files", "--others", "c"],
            capture_output=True,
            text=True,
            check=True,
        )
        candidates = []
        has_elf = False
        for rel_line in res.stdout.splitlines():
            rel_s = rel_line.strip()
            if not rel_s:
                continue
            p = COLIBRI_DIR / rel_s
            if not p.is_file():
                continue
            rel_c = p.relative_to(C_DIR)
            if rel_c.name == ".colab_colibri_cache_key":
                continue
            if any(part in {"__pycache__", "tests", ".git"} or (part.startswith(".") and part != ".build-config") for part in rel_c.parts):
                continue
            if p.suffix.lower() in {".pyc", ".tmp", ".log"}:
                continue
            if is_elf_file(p):
                has_elf = True
            candidates.append((p, rel_c.as_posix()))

        if not candidates or not has_elf:
            return

        out_archive = Path("/content/colibri-build-cache-out.tar.xz")
        out_archive.unlink(missing_ok=True)
        with tarfile.open(out_archive, "w:xz", preset=3) as tf:
            for p, arcname in sorted(candidates, key=lambda x: x[1]):
                tf.add(p, arcname=arcname, recursive=False)

        size_bytes = out_archive.stat().st_size
        digest = sha256_file(out_archive)
        (C_DIR / ".colab_colibri_cache_key").write_text(CACHE_KEY, encoding="utf-8")

        parts = 0
        remote_prefix = "/content/colibri-build-cache-out"
        if size_bytes > CHUNK_SIZE:
            with out_archive.open("rb") as in_f:
                idx = 0
                while True:
                    chunk = in_f.read(CHUNK_SIZE)
                    if not chunk:
                        break
                    Path(f"{remote_prefix}.part{idx:03d}").write_bytes(chunk)
                    idx += 1
                parts = idx
            out_archive.unlink(missing_ok=True)

        info = {
            "cache_key": CACHE_KEY,
            "remote_path": str(out_archive),
            "remote_prefix": remote_prefix,
            "parts": parts,
            "size_bytes": size_bytes,
            "sha256": digest,
            "file_count": len(candidates),
        }
        print(f"COLIBRI_CACHE_SAVED_JSON:{json.dumps(info)}", flush=True)
    except Exception as exc:
        print(f"[colab-colibri] Warning: impacchettamento cache fallito ({exc}).", flush=True)


if not SKIP_PREP:
    print("=== Hardware & Disco VM ===", flush=True)
    run(["bash", "-lc", "nvidia-smi || true"], check=False)
    run(["free", "-h"], check=False)
    run(["df", "-h", "/content"], check=False)

    if (COLIBRI_DIR / ".git").exists():
        run(["git", "checkout", "--", "c/resource_plan.py"], cwd=COLIBRI_DIR, check=False)
        run(["git", "pull", "--ff-only"], cwd=COLIBRI_DIR, check=False)
    else:
        run(["git", "clone", "--depth", "1", "https://github.com/JustVugg/colibri.git", str(COLIBRI_DIR)])

    rp_path = C_DIR / "resource_plan.py"
    if rp_path.exists():
        rp_text = rp_path.read_text(encoding="utf-8")
        old_block = (
            "    memberships = _read_cgroup_memberships(proc_cgroup_path)\n"
            "    mounts = _read_cgroup_mounts(proc_mountinfo_path)"
        )
        new_block = (
            "    try:\n"
            "        memberships = _read_cgroup_memberships(proc_cgroup_path)\n"
            "        mounts = _read_cgroup_mounts(proc_mountinfo_path)\n"
            "    except CgroupError:\n"
            "        return None"
        )
        if old_block in rp_text and "except CgroupError:\n        return None" not in rp_text:
            rp_path.write_text(rp_text.replace(old_block, new_block, 1), encoding="utf-8")
            print("[colab-colibri] Applicata patch cgroup Colab su c/resource_plan.py", flush=True)

restored_ok = False
if RESTORE_CACHE:
    restored_ok = restore_build_cache()

MODELS_DIR.mkdir(parents=True, exist_ok=True)
setup_cmd = [
    sys.executable, "c/coli", "setup", "--yes", "--backend", BACKEND,
    "--host", "127.0.0.1", "--port", str(REMOTE_PORT), "--no-start",
]
if CTX > 0:
    setup_cmd.extend(["--ctx", str(CTX)])

if HF_REPO and HF_FILE:
    try:
        import huggingface_hub  # noqa: F401
    except ImportError:
        run([sys.executable, "-m", "pip", "install", "-q", "huggingface_hub"])
    from huggingface_hub import snapshot_download
    custom_dir = MODELS_DIR / "custom"
    custom_dir.mkdir(parents=True, exist_ok=True)
    snapshot_download(repo_id=HF_REPO, allow_patterns=[HF_FILE, "*mmproj*"], local_dir=str(custom_dir))
    matches = sorted(custom_dir.rglob(HF_FILE))
    if not matches:
        raise FileNotFoundError(f"Nessun file corrispondente a '{HF_FILE}' in {custom_dir}")
    first_gguf = matches[0]
    before_dirs = {p.name for p in custom_dir.iterdir() if p.is_dir()}
    run([sys.executable, "c/coli", "import", str(first_gguf)], cwd=COLIBRI_DIR)
    after_dirs = [p for p in custom_dir.iterdir() if p.is_dir() and p.name not in before_dirs]
    model_dir = after_dirs[0] if after_dirs else first_gguf.parent
    setup_cmd.extend(["--model-dir", str(model_dir)])
else:
    setup_cmd.extend(["--model", MODEL, "--dir", str(MODELS_DIR)])

run(setup_cmd, cwd=COLIBRI_DIR)

if SAVE_CACHE and not restored_ok:
    pack_build_cache()

if SERVE_MODEL_ID:
    setup_json_path = Path.home() / ".local" / "share" / "colibri" / "setup.json"
    if setup_json_path.exists():
        cfg = json.loads(setup_json_path.read_text(encoding="utf-8"))
        env_map = cfg.setdefault("env", {})
        env_map["COLI_MODEL_ID"] = SERVE_MODEL_ID
        if "model_id" in cfg:
            cfg["model_id"] = SERVE_MODEL_ID
        setup_json_path.write_text(json.dumps(cfg, indent=2), encoding="utf-8")

run([sys.executable, "c/coli", "stop"], cwd=COLIBRI_DIR, check=False)
run([sys.executable, "c/coli", "start", "--background", "--no-browser"], cwd=COLIBRI_DIR)

deadline = time.time() + 300
ready = None
last_state = None
while time.time() < deadline:
    res = subprocess.run([sys.executable, "c/coli", "status", "--json"], cwd=COLIBRI_DIR, capture_output=True, text=True)
    if res.returncode == 0 and res.stdout.strip():
        try:
            data = json.loads(res.stdout)
            srv = data.get("server") or {}
            st = srv.get("state")
            if st != last_state:
                print(f"[colibri] server.state = {st}", flush=True)
                last_state = st
            if st == "ready":
                ready = data
                break
            if st in ("error", "stopped"):
                break
        except json.JSONDecodeError:
            pass
    time.sleep(3)

if not ready:
    run([sys.executable, "c/coli", "logs", "-n", "40"], cwd=COLIBRI_DIR, check=False)
    sys.exit(1)

print("=== Colibri PRONTO ===", flush=True)
PYEOF

    EXEC_ARGS=(
      exec -s "$SESSION" --timeout 0
      --env "COLIBRI_MODEL=$MODEL"
      --env "COLIBRI_BACKEND=$BACKEND"
      --env "COLIBRI_CTX=$CTX"
      --env "COLIBRI_REMOTE_PORT=$REMOTE_PORT"
      --env "COLIBRI_SERVE_MODEL_ID=$SERVE_MODEL_ID"
    )
    if [[ "$NO_BUILD_CACHE" -eq 0 && -n "$CACHE_KEY" ]]; then
      EXEC_ARGS+=(--env "COLIBRI_SKIP_PREP=1" --env "COLIBRI_CACHE_KEY=$CACHE_KEY")
      if [[ "$UPLOAD_OK" -eq 1 ]]; then
        EXEC_ARGS+=(
          --env "COLIBRI_RESTORE_CACHE=/content/colibri-build-cache.tar.xz"
          --env "COLIBRI_RESTORE_PARTS=$UPLOAD_PARTS"
          --env "COLIBRI_RESTORE_SHA256=$UPLOAD_SHA"
        )
      elif [[ "$ALREADY_BUILT" -eq 0 ]]; then
        EXEC_ARGS+=(--env "COLIBRI_SAVE_CACHE=1")
      fi
    fi
    if [[ -n "$HF_REPO" && -n "$HF_FILE" ]]; then
      EXEC_ARGS+=(--env "COLIBRI_HF_REPO=$HF_REPO" --env "COLIBRI_HF_FILE=$HF_FILE")
    fi
    [[ -n "$HF_TOKEN" ]] && EXEC_ARGS+=(--env "HF_TOKEN=$HF_TOKEN")
    EXEC_ARGS+=(-f "$TMP_PY")

    set +e
    colab "${EXEC_ARGS[@]}" 2>&1 | tee "$TMP_SETUP_LOG" | grep -v '^COLIBRI_CACHE_SAVED_JSON:'
    SETUP_RC=${PIPESTATUS[0]}
    set -e
    if [[ "$SETUP_RC" -ne 0 ]]; then
      exit "$SETUP_RC"
    fi

    SAVED_CACHE_JSON=$(grep '^COLIBRI_CACHE_SAVED_JSON:' "$TMP_SETUP_LOG" | tail -n 1 | sed 's/^COLIBRI_CACHE_SAVED_JSON://' || true)
    if [[ -n "$SAVED_CACHE_JSON" ]]; then
      download_build_cache_from_vm "$SAVED_CACHE_JSON"
    fi
    SETUP_COMPLETED=1

    if [[ "$SYNC_CODEX_ROUTER" -eq 1 ]]; then
      sync_codex_router_config
    fi

    if [[ "$NO_TUNNEL" -eq 1 ]]; then
      echo "Colibri avviato su '$SESSION'. Apri il tunnel con: $0 tunnel --session $SESSION"
      exit 0
    fi

    USER_INTERRUPTED=0
    SSH_RC=0
    on_signal() {
      USER_INTERRUPTED=1
    }
    cleanup_all() {
      cleanup_tmp
      if [[ "$USER_INTERRUPTED" -eq 0 && "$SSH_RC" -ne 0 ]]; then
        echo ""
        echo "[colab-colibri] Il tunnel SSH si è chiuso con errore (exit code ${SSH_RC}): la VM '${SESSION}' è stata lasciata ACCESA per non perdere il modello scaricato."
        echo "  Per riaprire il tunnel: $0 tunnel --session $SESSION"
        echo "  Per fermare la VM     : $0 stop --session $SESSION"
      elif [[ "$EFFECTIVE_KEEP_ON_EXIT" -eq 0 ]]; then
        echo ""
        echo "[colab-colibri] Arresto automatico della VM '${SESSION}'..."
        if colab stop -s "$SESSION"; then
          STOP_RES=$(record_usage_event "stop" "$SESSION" "$START_HW_LABEL" "$START_MODEL_LABEL" || true)
          if [[ "$STOP_RES" == BAL:* && -n "$START_BAL" ]]; then
            STOP_BAL="${STOP_RES#BAL:}"
            python3 - "$SESSION" "$START_BAL" "$STOP_BAL" <<'PYEOF'
import sys
sess, sb, eb = sys.argv[1], float(sys.argv[2]), float(sys.argv[3])
print(f"[colab-colibri] Consumo sessione '{sess}': {max(0.0, sb - eb):.2f} CU (saldo residuo: {eb:.2f} CU)")
PYEOF
          fi
        fi
      fi
    }
    trap on_signal INT TERM
    trap cleanup_all EXIT

    echo "=== Tunnel SSH privato attivo ==="
    [[ "$UI_PORT" -gt 0 ]] && echo "  Browser Chat : http://127.0.0.1:${UI_PORT}/"
    echo "  OpenAI API   : http://127.0.0.1:${LOCAL_PORT}/v1"
    echo "  Anthropic API: http://127.0.0.1:${LOCAL_PORT}"
    mapfile -d '' -t SSH_ARGS < <(build_ssh_args)
    set +e
    ssh "${SSH_ARGS[@]}"
    SSH_RC=$?
    set -e
    ;;
esac
