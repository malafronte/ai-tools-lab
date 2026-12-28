#!/usr/bin/env bash
set -euo pipefail

ACTION="up"
SESSION="strata"
GPU="L4"
TPU=""
HIGH_MEM=0
FAMILY="nemochonk"
FAMILY_EXPLICIT=0
MODEL="GSQ-RCO-IQ3_S"
HF_REPO=""
HF_FILE=""
BACKEND="auto"
VISION="auto"
MTP="auto"
KV=""
PARALLEL=0
SOURCE_BUILD=0
CTX=131072
LOCAL_PORT=8081
REMOTE_PORT=8081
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
BUILD_CACHE_DIR="${XDG_CACHE_HOME:-${HOME}/.cache}/colab-strata/build-cache"
CLEAR_CACHE=0
DAYS=7
TODAY=0
NO_FETCH=0
USAGE_LOG_PATH="${XDG_STATE_HOME:-${HOME}/.local/state}/colab-strata/usage-log.jsonl"
INTERVAL_SEC=5
ONCE=0
NO_CLEAR=0
NO_TUNNEL=0
KEEP_ON_EXIT=0
DRY_RUN=0

usage() {
  cat <<'EOF'
Uso: colab-strata.sh [up|attach|status|tunnel|logs|models|stop|sync-codex-router|cache|usage|watch] [opzioni]

Opzioni:
  --session NAME          Nome sessione Colab (default: strata)
  --gpu T4|L4|G4|H100|A100|CPU  Acceleratore (default: L4)
  --tpu v5e1|v6e1         Usa TPU invece di GPU
  --high-mem              Richiede profilo High-RAM
  --family NAME           Famiglia modello Strata (default: nemochonk)
  --model ID              Modello Strata (default: GSQ-RCO-IQ3_S; accetta anche family/model)
  --hf-repo REPO          Repository Hugging Face custom
  --hf-file PATTERN       File/pattern GGUF dentro --hf-repo
  --backend auto|nvidia|cuda|amd|intel  Backend GPU Strata (default: auto)
  --vision auto|on|off|cpu|gpu  Lettura immagini (default: auto)
  --mtp auto|on|off       Draft layer DMTP-5/MTP (default: auto)
  --kv FORMAT             Formato KV cache (bf16, q8_0, q4_0, int8, fp8, fp16, k8v4, k8v8)
  --parallel N            Richieste parallele 1..64 (0 = default Strata)
  --source-build          Compila da sorgente Niko1221/Strata con cache binaria locale
  --ctx N                 Context window in token (default: 131072; 0 = auto)
  --local-port N          Porta locale API/UI (default: 8081)
  --remote-port N         Porta remota API/UI (default: 8081)
  --serve-model-id ID     Alias stabile esposto in /v1/models (default: active)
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
  --sync-codex-router     Aggiorna colab-strata/active in codex-router (user-models.json)
  --restart-codex-router  Ripubblica il catalogo e riavvia il servizio codex-router
  --no-build-cache        Disabilita la cache locale dei binari CUDA (-source-build)
  --rebuild-cache         Forza compilazione pulita su VM e aggiorna la cache locale
  --build-cache-dir PATH  Directory locale per gli archivi .tar.xz della cache binaria
  --clear-cache           Con 'cache', rimuove gli archivi strata-*.tar.xz dalla cache locale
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
    --family) FAMILY="$2"; FAMILY_EXPLICIT=1; shift 2 ;;
    --model) MODEL="$2"; shift 2 ;;
    --hf-repo) HF_REPO="$2"; shift 2 ;;
    --hf-file) HF_FILE="$2"; shift 2 ;;
    --backend) BACKEND="$2"; shift 2 ;;
    --vision) VISION="$2"; shift 2 ;;
    --mtp) MTP="$2"; shift 2 ;;
    --kv) KV="$2"; shift 2 ;;
    --parallel) PARALLEL="$2"; shift 2 ;;
    --source-build) SOURCE_BUILD=1; shift ;;
    --ctx) CTX="$2"; shift 2 ;;
    --local-port) LOCAL_PORT="$2"; shift 2 ;;
    --remote-port) REMOTE_PORT="$2"; shift 2 ;;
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

# Normalizzazione backend cuda -> nvidia
BACKEND="${BACKEND,,}"
if [[ "$BACKEND" == "cuda" ]]; then
  BACKEND="nvidia"
fi

# Supporto sintassi compatta family/model
if [[ "$MODEL" == */* ]]; then
  _pf="${MODEL%%/*}"
  _pm="${MODEL#*/}"
  if [[ -n "$_pf" && -n "$_pm" ]]; then
    if [[ "$FAMILY_EXPLICIT" -eq 0 ]]; then
      FAMILY="$_pf"
    fi
    MODEL="$_pm"
  fi
fi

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
if ! [[ "$PARALLEL" =~ ^[0-9]+$ ]] || [[ "$PARALLEL" -gt 64 ]]; then
  echo "Errore: --parallel deve essere compreso tra 0 e 64." >&2
  exit 2
fi

if [[ "$DRY_RUN" -eq 0 && "$ACTION" != "models" && "$ACTION" != "sync-codex-router" && "$ACTION" != "cache" && ! ( "$ACTION" == "usage" && "$NO_FETCH" -eq 1 ) ]]; then
  command -v colab >/dev/null 2>&1 || { echo "Errore: 'colab' non trovato nel PATH." >&2; exit 1; }
fi
if [[ "$DRY_RUN" -eq 0 && ( "$ACTION" == "tunnel" || ( "$ACTION" == "up" && "$NO_TUNNEL" -eq 0 ) ) ]]; then
  command -v ssh >/dev/null 2>&1 || { echo "Errore: 'ssh' non trovato nel PATH." >&2; exit 1; }
  if [[ ! -f "$SSH_KEY" ]]; then
    echo "Errore: chiave SSH non trovata in $SSH_KEY" >&2
    exit 1
  fi
fi

build_ssh_args() {
  local args=(
    -N
    -L "${LOCAL_PORT}:127.0.0.1:${REMOTE_PORT}"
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
    echo "[colab-strata] Allocazione runtime Colab (${SESSION}, ${hw_label}) - tentativo ${attempt}/${max_attempts}..."
    tmp_out=$(mktemp /tmp/colab-strata-alloc-XXXXXX.log)
    set +e
    COLAB_CLI_ASSIGN_RETRIES=0 colab "${new_args[@]}" 2>&1 | tee "$tmp_out"
    rc=${PIPESTATUS[0]}
    set -e

    if [[ "$rc" -eq 0 ]]; then
      rm -f "$tmp_out"
      return 0
    fi

    if grep -qiE 'Backend rejected accelerator|HTTP 400|unsupported value|Access denied|HTTP 401|HTTP 403|Cannot use' "$tmp_out"; then
      echo "[colab-strata] Errore non ritentabile per ${hw_label}; interruzione dei tentativi." >&2
      rm -f "$tmp_out"
      return 1
    fi
    rm -f "$tmp_out"

    if [[ "$attempt" -lt "$max_attempts" ]]; then
      delay=$(( ALLOC_RETRY_DELAY * attempt ))
      [[ "$delay" -gt 60 ]] && delay=60
      echo "[colab-strata] ${hw_label} non disponibile (tentativo ${attempt}/${max_attempts}). Nuovo tentativo tra ${delay}s..."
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

  STRATA_SESSIONS_OUT="$sessions_out" \
  STRATA_TARGET_SESSION="$SESSION" \
  STRATA_TARGET_ENDPOINT="$ENDPOINT" \
  STRATA_TARGET_GPU="$GPU" \
  python3 - <<'PYEOF'
import json, os, re, sys
from pathlib import Path

raw = os.environ["STRATA_SESSIONS_OUT"].splitlines()
session_name = os.environ["STRATA_TARGET_SESSION"]
endpoint = os.environ["STRATA_TARGET_ENDPOINT"].strip()
gpu_pref = os.environ["STRATA_TARGET_GPU"].strip()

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
            print(f"[colab-strata] Trovate {len(untracked)} VM non tracciate; selezionata l'unica con Hardware={gpu_pref} ({target['endpoint']}).")
        else:
            print("Trovate più VM non tracciate ([?]). Specifica --endpoint <id>:", file=sys.stderr)
            for p in untracked:
                print(f"  - {p['raw']}", file=sys.stderr)
            sys.exit(1)
    else:
        existing = next((p for p in parsed if p["name"] == session_name), None)
        if existing:
            print(f"[colab-strata] La sessione '{session_name}' è già registrata ({existing['endpoint']}).")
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
print(f"[colab-strata] Agganciato endpoint {target['endpoint']} ({target['hw']}, {target['shape']}) alla sessione '{session_name}'.")
PYEOF

  colab status -s "$SESSION"
}

sync_codex_router_config() {
  local base_url="http://127.0.0.1:${LOCAL_PORT}/v1"
  local ctx_tokens="$CTX"
  if [[ "$ctx_tokens" -le 0 ]]; then
    ctx_tokens=131072
  fi
  local auto_compact=$(( ctx_tokens * 85 / 100 ))
  local slug="colab-strata/${SERVE_MODEL_ID}"

  local raw_efforts="$EFFORTS"
  if [[ -z "$raw_efforts" ]]; then
    if [[ -z "$HF_REPO" && "$FAMILY" == "nemochonk" ]]; then
      raw_efforts="low,high,max"
    elif [[ -z "$HF_REPO" && ( "$FAMILY" == qwen4* || "$MODEL" == qwen4* ) ]]; then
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
    filtered_efforts="low,high,max"
  fi
  if [[ ",${filtered_efforts}," == *",high,"* ]]; then
    default_effort="high"
  fi

  local modalities="text,image"
  [[ "$VISION" == "off" ]] && modalities="text"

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
    echo "[DryRun] Sync codex-router -> ${slug} (${base_url}, context=${ctx_tokens}, autoCompact=${auto_compact}, efforts=${filtered_efforts}, default=${default_effort}, modalita=${modalities})"
    if [[ "$RESTART_CODEX_ROUTER" -eq 1 ]]; then
      echo "[DryRun] ${router_bin:-codex-router} ${router_prefix[*]} providers generic edit colab-strata --name \"Colab Strata\" --base-url ${base_url} --allow-private"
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

  if [[ -f "$gp_path" ]] && grep -q '"id"[[:space:]]*:[[:space:]]*"colab-strata"' "$gp_path"; then
    has_provider=1
  fi
  if [[ "$has_provider" -eq 0 ]]; then
    echo "[colab-strata] Registrazione generic provider 'colab-strata' in codex-router..."
    "$router_bin" "${router_prefix[@]}" providers generic add colab-strata \
      --name "Colab Strata" \
      --base-url "$base_url" \
      --adapter openai-chat \
      --allow-private \
      --description "Dynamic local model served via colab-strata SSH tunnel"
  fi

  if [[ -f "$um_path" ]] && grep -q "\"slug\"[[:space:]]*:[[:space:]]*\"${slug}\"" "$um_path"; then
    has_model=1
  fi
  if [[ "$has_model" -eq 0 ]]; then
    echo "[colab-strata] Registrazione modello '${slug}' in codex-router..."
    "$router_bin" "${router_prefix[@]}" providers generic add-model colab-strata "$SERVE_MODEL_ID"
  fi

  STRATA_UM_PATH="$um_path" \
  STRATA_SLUG="$slug" \
  STRATA_MODEL_ID="$SERVE_MODEL_ID" \
  STRATA_BASE_URL="$base_url" \
  STRATA_CTX="$ctx_tokens" \
  STRATA_AUTO_COMPACT="$auto_compact" \
  STRATA_EFFORTS="$filtered_efforts" \
  STRATA_DEFAULT_EFFORT="$default_effort" \
  STRATA_MODALITIES="$modalities" \
  python3 - <<'PYEOF'
import json, os
from pathlib import Path

um_path = Path(os.environ["STRATA_UM_PATH"])
slug = os.environ["STRATA_SLUG"]
model_id = os.environ["STRATA_MODEL_ID"]
base_url = os.environ["STRATA_BASE_URL"]
ctx = int(os.environ["STRATA_CTX"])
auto_compact = int(os.environ["STRATA_AUTO_COMPACT"])
efforts = [e for e in os.environ["STRATA_EFFORTS"].split(",") if e]
default_effort = os.environ["STRATA_DEFAULT_EFFORT"]
modalities = [m for m in os.environ["STRATA_MODALITIES"].split(",") if m]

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

target["displayName"] = f"Colab Strata ({model_id})"
target["description"] = f"Dynamic model served via colab-strata SSH tunnel on {base_url} (default: Mistral 5 Nano NemoChonk-Nano-95B-A7B GSQ-RCO-IQ3_S 128K)."
target["contextWindow"] = ctx
target["autoCompact"] = auto_compact
target["defaultEffort"] = default_effort
target["reasoningLevels"] = [{"effort": e, "description": desc_map[e]} for e in efforts]
target["inputModalities"] = modalities

um_path.write_text(json.dumps(doc, indent=2) + "\n", encoding="utf-8")
print(f"[colab-strata] codex-router aggiornato in user-models.json: {slug} (context={ctx}, efforts={','.join(efforts)}).")
PYEOF

  if [[ "$RESTART_CODEX_ROUTER" -eq 1 ]]; then
    echo "[colab-strata] Ripubblicazione catalogo e riavvio servizio codex-router..."
    "$router_bin" "${router_prefix[@]}" providers generic edit colab-strata \
      --name "Colab Strata" \
      --base-url "$base_url" \
      --allow-private
    echo "[colab-strata] Catalogo codex-router ripubblicato. Riavvia Codex se era già aperto."
  else
    echo "[colab-strata] Nota: servizio codex-router non riavviato. Quando Codex è idle esegui:"
    echo "  $router_bin ${router_prefix[*]} providers generic edit colab-strata --name \"Colab Strata\" --base-url \"$base_url\" --allow-private"
  fi
}

show_or_clear_build_cache() {
  if [[ "$DRY_RUN" -eq 1 ]]; then
    if [[ "$CLEAR_CACHE" -eq 1 ]]; then
      echo "[DryRun] Svuotamento cache binaria CUDA in '${BUILD_CACHE_DIR}' (strata-*.tar.xz e *.tmp)."
    else
      echo "[DryRun] Ispezione cache binaria CUDA in '${BUILD_CACHE_DIR}'."
    fi
    return 0
  fi

  STRATA_CACHE_DIR="$BUILD_CACHE_DIR" STRATA_CLEAR_CACHE="$CLEAR_CACHE" python3 - <<'PYEOF'
import os, time
from pathlib import Path

cache_dir = Path(os.environ["STRATA_CACHE_DIR"])
clear = os.environ["STRATA_CLEAR_CACHE"] == "1"

if not cache_dir.exists():
    if clear:
        print(f"[colab-strata] Nessuna cache da svuotare ({cache_dir} non esiste).")
    else:
        print(f"[colab-strata] Cache binaria CUDA vuota ({cache_dir} non esiste ancora).")
    raise SystemExit(0)

if clear:
    removed = 0
    freed = 0
    for f in cache_dir.iterdir():
        if not f.is_file():
            continue
        if (f.name.startswith("strata-") and f.name.endswith(".tar.xz")) or f.name.endswith(".tmp") or ".part" in f.name:
            freed += f.stat().st_size
            f.unlink(missing_ok=True)
            removed += 1
    print(f"[colab-strata] Cache svuotata in '{cache_dir}': rimossi {removed} file ({freed / (1024*1024):.2f} MB).")
    raise SystemExit(0)

archives = sorted(
    [f for f in cache_dir.glob("strata-*.tar.xz") if f.is_file()],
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
import hashlib, json, os, platform, re, shutil, subprocess
from pathlib import Path

FAMILY = os.environ.get("STRATA_FAMILY", "nemochonk").strip().lower()
BACKEND = os.environ.get("STRATA_BACKEND", "auto").strip().lower()
STRATA_DIR = Path("/content/Strata")
BUILD_SRC_EXTS = {".c", ".cc", ".cpp", ".cu", ".cuh", ".h", ".hpp", ".cmake"}

def run(cmd, cwd=None, check=True):
    print(f"+ {' '.join(cmd)}", flush=True)
    env = os.environ.copy()
    env["PYTHONUNBUFFERED"] = "1"
    proc = subprocess.Popen(cmd, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1, errors="replace", env=env)
    if proc.stdout is not None:
        for line in proc.stdout:
            print(line, end="", flush=True)
    rc = proc.wait()
    if check and rc != 0:
        raise subprocess.CalledProcessError(rc, cmd)
    return rc

def sanitize(val: str) -> str:
    return re.sub(r"[^a-zA-Z0-9._-]+", "-", val.strip().lower()).strip("-._") or "unknown"

def resolve_target_tag() -> str:
    if FAMILY == "nemochonk":
        return "nemochonk"
    if FAMILY in ("hy4-flash", "inkling-2-mini", "glimmer", "deepseek41"):
        return sanitize(FAMILY)[:24]
    return "strata-main"

def detect_gpu_tag() -> str:
    try:
        res = subprocess.run(["nvidia-smi", "--query-gpu=compute_cap", "--format=csv,noheader"], capture_output=True, text=True, timeout=10)
        if res.returncode == 0 and res.stdout.strip():
            caps = sorted({f"sm{ln.strip().replace('.', '')}" for ln in res.stdout.splitlines() if ln.strip()})
            if caps:
                return "_".join(caps)
    except Exception:
        pass
    return "nogpu"

def detect_cuda_tag() -> str:
    for nvcc in (shutil.which("nvcc"), "/usr/local/cuda/bin/nvcc"):
        if not nvcc or not os.path.exists(nvcc):
            continue
        try:
            res = subprocess.run([nvcc, "--version"], capture_output=True, text=True, timeout=10)
            m = re.search(r"release\s+(\d+\.\d+)", (res.stdout or "") + "\n" + (res.stderr or ""))
            if m:
                return f"cuda{m.group(1)}"
        except Exception:
            pass
    return "nocuda"

def detect_cpu_tag() -> str:
    arch = sanitize(platform.machine() or "x86_64")
    wanted = ["avx2", "fma", "f16c", "avx512f", "avx512bw", "avx512vl", "avx512vnni"]
    flags = set()
    try:
        for line in Path("/proc/cpuinfo").read_text(encoding="utf-8", errors="ignore").splitlines():
            if line.lower().startswith("flags"):
                for tok in line.split(":", 1)[1].split():
                    t = tok.strip().lower()
                    flags.add("avx512vnni" if t == "avx512_vnni" else t)
                break
    except Exception:
        pass
    picked = [f for f in wanted if f in flags]
    return f"{arch}-{'-'.join(picked)}" if picked else arch

def detect_os_tag() -> str:
    lib, ver = platform.libc_ver()
    return sanitize(f"{lib}{ver}") if lib and ver else sanitize(platform.system() or "linux")

def compute_src_hash() -> str:
    sub = "engine/src/nemochonk" if FAMILY == "nemochonk" else "engine"
    res = subprocess.run(["git", "-C", str(STRATA_DIR), "ls-tree", "-r", "HEAD", "--", sub], capture_output=True, text=True, check=True)
    entries = []
    for line in res.stdout.splitlines():
        if "\t" not in line:
            continue
        meta, path_str = line.split("\t", 1)
        if Path(path_str).name == "CMakeLists.txt" or Path(path_str).suffix.lower() in BUILD_SRC_EXTS:
            entries.append(f"{meta}\t{path_str}")
    entries.sort()
    return hashlib.sha256("\n".join(entries).encode("utf-8")).hexdigest()[:12]

print("=== Hardware & Disco VM ===", flush=True)
run(["bash", "-lc", "nvidia-smi || true"], check=False)
run(["free", "-h"], check=False)
run(["df", "-h", "/content"], check=False)

if (STRATA_DIR / ".git").exists():
    run(["git", "pull", "--ff-only"], cwd=STRATA_DIR, check=False)
else:
    run(["git", "clone", "--depth", "1", "https://github.com/Niko1221/Strata.git", str(STRATA_DIR)])

target_tag = resolve_target_tag()
cache_key = f"strata-{target_tag}-{sanitize(BACKEND)}-{detect_gpu_tag()}-{detect_cuda_tag()}-{detect_cpu_tag()}-{detect_os_tag()}-{compute_src_hash()}"
build_dir = Path("/content/strata-build") / target_tag
stamp_path = build_dir / ".colab_strata_cache_key"
exe_name = "strata-nemochonk" if target_tag == "nemochonk" else "strata"
already_built = stamp_path.exists() and (build_dir / exe_name).is_file() and stamp_path.read_text(encoding="utf-8").strip() == cache_key

print(f"STRATA_PROBE_JSON:{json.dumps({'cache_key': cache_key, 'already_built': already_built, 'target_tag': target_tag})}", flush=True)
PYEOF
}

upload_build_cache_to_vm() {
  local local_archive="$1"
  local meta
  meta=$(STRATA_ARCHIVE="$local_archive" STRATA_SESSION="$SESSION" python3 - <<'PYEOF'
import hashlib, os, subprocess, tempfile
from pathlib import Path

archive = Path(os.environ["STRATA_ARCHIVE"])
session = os.environ["STRATA_SESSION"]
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
print(f"[colab-strata] Cache hit locale ({archive.name}, {size / (1024*1024):.2f} MB). Upload sulla VM...", flush=True)

if size <= chunk_bytes:
    res = subprocess.run(["colab", "upload", "-s", session, str(archive), "/content/strata-build-cache.tar.xz"])
    print(f"UPLOAD_RESULT:{1 if res.returncode == 0 else 0}|0|{sha256}")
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
            res = subprocess.run(["colab", "upload", "-s", session, str(part_local), f"/content/strata-build-cache.part{parts:03d}"])
            if res.returncode != 0:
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
  STRATA_SAVED_JSON="$saved_json" STRATA_CACHE_DIR="$BUILD_CACHE_DIR" STRATA_SESSION="$SESSION" python3 - <<'PYEOF'
import hashlib, json, os, subprocess, tempfile, uuid
from pathlib import Path

info = json.loads(os.environ["STRATA_SAVED_JSON"])
cache_dir = Path(os.environ["STRATA_CACHE_DIR"])
session = os.environ["STRATA_SESSION"]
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

print(f"[colab-strata] Salvataggio build cache locale ({dest_path.name}, {size_mb:.2f} MB)...", flush=True)
try:
    if parts <= 0:
        rpath = info["remote_path"]
        remote_clean.append(rpath)
        if subprocess.run(["colab", "download", "-s", session, rpath, str(tmp_dest)]).returncode != 0:
            raise SystemExit(0)
    else:
        with tempfile.TemporaryDirectory() as tmpd, tmp_dest.open("wb") as out_f:
            for i in range(parts):
                rpart = f"{info['remote_prefix']}.part{i:03d}"
                remote_clean.append(rpart)
                lpart = Path(tmpd) / f"part{i:03d}"
                if subprocess.run(["colab", "download", "-s", session, rpart, str(lpart)]).returncode != 0:
                    raise SystemExit(0)
                out_f.write(lpart.read_bytes())

    h = hashlib.sha256()
    with tmp_dest.open("rb") as f:
        while True:
            buf = f.read(1024 * 1024)
            if not buf:
                break
            h.update(buf)
    if expected_sha and h.hexdigest().lower() != expected_sha:
        print("[colab-strata] Warning: checksum SHA-256 cache non corrispondente.", flush=True)
        raise SystemExit(0)
    tmp_dest.replace(dest_path)
    print(f"[colab-strata] Build cache salvata in: {dest_path}", flush=True)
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
  STRATA_LOG_PATH="$USAGE_LOG_PATH" \
  STRATA_EV="$event_name" \
  STRATA_SESS="$sess_name" \
  STRATA_GPU="$gpu_label" \
  STRATA_MODEL="$model_label" \
  STRATA_PRE_SNAP="$pre_snap" \
  python3 - <<'PYEOF' || true
import datetime, json, os, re, subprocess
from pathlib import Path

log_path = Path(os.environ["STRATA_LOG_PATH"])
pre_snap = os.environ.get("STRATA_PRE_SNAP", "").strip()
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
        "event": os.environ["STRATA_EV"],
        "session": os.environ["STRATA_SESS"],
        "gpu": os.environ["STRATA_GPU"],
        "model": os.environ["STRATA_MODEL"],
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
  STRATA_LOG_PATH="$USAGE_LOG_PATH" STRATA_SESS="$sess_name" python3 - <<'PYEOF' || true
import json, os
from pathlib import Path

p = Path(os.environ["STRATA_LOG_PATH"])
sess = os.environ["STRATA_SESS"]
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
      echo "[colab-strata] Warning: impossibile interrogare 'colab usage' live; mostro i dati dal registro locale." >&2
    fi
  fi

  STRATA_LOG_PATH="$USAGE_LOG_PATH" STRATA_DAYS="$DAYS" STRATA_TODAY="$TODAY" python3 - <<'PYEOF'
import datetime, json, os
from pathlib import Path

log_path = Path(os.environ["STRATA_LOG_PATH"])
days = int(os.environ["STRATA_DAYS"])
only_today = os.environ["STRATA_TODAY"] == "1"

if not log_path.exists():
    print(f"[colab-strata] Nessun dato in '{log_path}'.")
    raise SystemExit(0)

entries = []
for raw in log_path.read_text(encoding="utf-8").splitlines():
    s = raw.strip()
    if not s:
        continue
    try:
        obj = json.loads(s)
        entries.append({
            "ts": str(obj["ts"]),
            "dt": datetime.datetime.fromisoformat(str(obj["ts"])),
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
    print(f"[colab-strata] Registro vuoto in '{log_path}'.")
    raise SystemExit(0)

entries.sort(key=lambda x: x["dt"])
now = datetime.datetime.now().astimezone()
today_str = now.strftime("%Y-%m-%d")
cutoff_str = (now.date() - datetime.timedelta(days=days - 1)).strftime("%Y-%m-%d")

daily_cu, daily_cnt, daily_end = {}, {}, {}
for i, curr in enumerate(entries):
    d = curr["date"]
    daily_cu.setdefault(d, 0.0)
    daily_cnt[d] = daily_cnt.get(d, 0) + 1
    daily_end[d] = curr["balance"]
    if i > 0 and curr["balance"] < entries[i - 1]["balance"]:
        daily_cu[d] += entries[i - 1]["balance"] - curr["balance"]

latest = entries[-1]
print(f"Consumo Google Colab ({log_path}):")
print(f"  Saldo attuale/ultimo : {latest['balance']:.2f} CU (rate: {latest['rate_hr']:.2f}/hr, attive: {latest['active']}, rilevazione: {latest['ts']})")
print(f"  Consumo oggi ({today_str}) : {daily_cu.get(today_str, 0.0):.2f} CU")
if not only_today:
    print(f"  Consumo ultimi {days} gg  : {sum(v for d, v in daily_cu.items() if d >= cutoff_str):.2f} CU")
    day_keys = sorted((d for d in daily_cu if d >= cutoff_str), reverse=True)
    if day_keys:
        print()
        print("Dettaglio giornaliero:")
        print(f"  {'Data':<12} {'CU usate':>10} {'Eventi':>8} {'Saldo finale':>14}")
        for dk in day_keys:
            print(f"  {dk:<12} {daily_cu[dk]:>10.2f} {daily_cnt[dk]:>8} {daily_end[dk]:>14.2f}")

open_starts, paired = {}, []
for ev in entries:
    if ev["event"] == "start":
        open_starts[ev["session"]] = ev
    elif ev["event"] == "stop" and ev["session"] in open_starts:
        st = open_starts.pop(ev["session"])
        paired.append({
            "date": ev["date"],
            "start": st["dt"].strftime("%H:%M"),
            "end": ev["dt"].strftime("%H:%M"),
            "session": ev["session"],
            "gpu": st["gpu"] or "-",
            "model": st["model"] or "-",
            "cu": max(0.0, st["balance"] - ev["balance"]),
        })

filtered = [s for s in paired if (s["date"] == today_str if only_today else s["date"] >= cutoff_str)]
if filtered:
    print()
    print("Ultime sessioni chiuse:")
    print(f"  {'Data':<10} {'Orario':<11} {'Sessione':<12} {'GPU':<10} {'Modello':<20} {'CU':>8}")
    for s in reversed(filtered[-10:]):
        print(f"  {s['date']:<10} {s['start'] + '-' + s['end']:<11} {s['session']:<12} {s['gpu']:<10} {s['model']:<20} {s['cu']:>8.2f}")
PYEOF
}

watch_colab_strata() {
  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "[DryRun] Monitoraggio 'colab-strata watch' (sessione=${SESSION}, interval=${INTERVAL_SEC}s, once=${ONCE}, noClear=${NO_CLEAR})"
    echo "[DryRun] Canali: colab status -s ${SESSION} + colab exec (IDLE) / colab ssh senza --force (BUSY) + HTTP http://127.0.0.1:${LOCAL_PORT}/health e /v1/models"
    return 0
  fi

  STRATA_SESSION="$SESSION" \
  STRATA_LOCAL_PORT="$LOCAL_PORT" \
  STRATA_REMOTE_PORT="$REMOTE_PORT" \
  STRATA_INTERVAL="$INTERVAL_SEC" \
  STRATA_ONCE="$ONCE" \
  STRATA_NO_CLEAR="$NO_CLEAR" \
  python3 - <<'PYEOF'
import base64, json, os, re, subprocess, time, urllib.request

session = os.environ["STRATA_SESSION"]
local_port = int(os.environ["STRATA_LOCAL_PORT"])
remote_port = int(os.environ["STRATA_REMOTE_PORT"])
interval = int(os.environ["STRATA_INTERVAL"])
once = os.environ["STRATA_ONCE"] == "1"
no_clear = os.environ["STRATA_NO_CLEAR"] == "1"

REMOTE_PY = f'''
import json, os, subprocess, urllib.request
from pathlib import Path
REMOTE_PORT = {remote_port}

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
                return {{"name": parts[0], "util_pct": int(float(parts[1])), "vram_used_mib": int(float(parts[2])), "vram_total_mib": int(float(parts[3])), "temp_c": int(float(parts[4]))}}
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
            low = raw.replace(b"\\x00", b" ").decode("utf-8", "ignore").lower()
            if "nvcc" in low or "cicc" in low or "ptxas" in low:
                found.add("nvcc")
            elif "cmake --build" in low or "ninja" in low:
                found.add("cmake")
            elif "git clone" in low and "strata" in low:
                found.add("git-clone")
            elif "install.sh" in low and "strata" in low:
                found.add("install-strata")
            elif "strata launch" in low:
                found.add("strata-launch")
            elif any(x in low for x in ("strata-nemochonk", "strata-hy4", "strata-inkling", "strata-glimmer", "strata-dsv41")):
                found.add("engine")
            elif "/strata" in low and "serve" in low:
                found.add("strata-serve")
        except Exception:
            pass
    return [k for k in ("install-strata", "git-clone", "cmake", "nvcc", "strata-launch", "strata-serve", "engine") if k in found]

def probe_json(url: str):
    try:
        with urllib.request.urlopen(url, timeout=2) as resp:
            body = resp.read().decode("utf-8", "ignore")
            return resp.status, json.loads(body) if body.strip() else {{}}
    except Exception:
        return 0, None

def read_strata_state():
    base = f"http://127.0.0.1:{{REMOTE_PORT}}"
    hc, hdata = probe_json(base + "/health")
    model_id, state = None, None
    if hc == 200:
        state = "ready"
        if isinstance(hdata, dict):
            st = str(hdata.get("status") or hdata.get("state") or "").lower()
            if st in ("loading", "starting"):
                state = "loading"
            elif st in ("error", "failed"):
                state = "error"
    mc, mdata = probe_json(base + "/v1/models")
    if mc == 200 and isinstance(mdata, dict):
        ids = [x.get("id") for x in (mdata.get("data") or []) if isinstance(x, dict) and x.get("id")]
        if ids:
            model_id = ", ".join(ids[:4])
    return state, model_id

def latest_log_tail(n: int = 3):
    cands = []
    for root in (Path.home() / ".local" / "state" / "strata", Path("/content")):
        if not root.exists():
            continue
        for p in root.rglob("*.log"):
            if p.is_file() and (root != Path("/content") or "strata" in p.name.lower()):
                try:
                    cands.append((p.stat().st_mtime, p))
                except OSError:
                    pass
    if not cands:
        return "", []
    cands.sort(key=lambda x: x[0], reverse=True)
    best = cands[0][1]
    try:
        return best.name, [ln.rstrip() for ln in best.read_text(encoding="utf-8", errors="ignore").splitlines() if ln.strip()][-n:]
    except Exception:
        return best.name, []

ram_u, ram_t = read_mem_gib()
d_u, d_t, d_p = read_disk()
gpu = read_gpu()
models_bytes = dir_size_bytes(Path("/content/strata-models"))
procs = scan_procs()
strata_state, served_id = read_strata_state()

if strata_state == "ready":
    phase = "READY"
elif strata_state == "loading":
    phase = "LOADING_MODEL"
elif strata_state == "error":
    phase = "ERROR"
elif "nvcc" in procs or "cmake" in procs:
    phase = "BUILDING_CUDA"
elif "git-clone" in procs:
    phase = "CLONING_REPO"
elif "install-strata" in procs:
    phase = "INSTALLING_STRATA"
elif "strata-launch" in procs and models_bytes > 0:
    phase = "DOWNLOADING_MODEL"
elif "strata-launch" in procs or "strata-serve" in procs or "engine" in procs:
    phase = "LOADING_MODEL"
elif strata_state == "stopped":
    phase = "STOPPED"
else:
    phase = "VM_IDLE"

log_src, log_tail = latest_log_tail(3)
print("STRATA_WATCH_JSON:" + json.dumps({{
    "phase": phase, "strata_state": strata_state, "served_model_id": served_id,
    "gpu": gpu, "ram_used_gib": ram_u, "ram_total_gib": ram_t,
    "disk_used_gib": d_u, "disk_total_gib": d_t, "disk_pct": d_p,
    "models_bytes": models_bytes, "active_proc": procs,
    "log_source": log_src, "log_tail": log_tail,
}}))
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
            if ln.startswith("STRATA_WATCH_JSON:"):
                return True, channel, "", json.loads(ln[len("STRATA_WATCH_JSON:"):].strip())
        if "429" in txt or "Already-active SSH" in txt:
            return False, channel, "SSH occupata dal tunnel (HTTP 429) mentre il kernel è BUSY", None
        return False, channel, f"telemetria remota non disponibile ({channel} exit={res.returncode})", None
    except Exception as exc:
        return False, "remote", str(exc), None

prev_bytes, prev_ts = None, None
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

        h_up, h_code, _ = probe_http(f"http://127.0.0.1:{local_port}/health")
        api_up, api_code, api_body = probe_http(f"http://127.0.0.1:{local_port}/v1/models")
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
        elif h_up or api_up:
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
                dl_rate = f" ({((cur_b - prev_bytes) / (1024 * 1024)) / (cur_t - prev_ts):.1f} MB/s)"
            prev_bytes, prev_ts = cur_b, cur_t

        if not once and not no_clear:
            print("\033[2J\033[H", end="")

        print(f"=== colab-strata watch [{now_str}] | session: {session} ===")
        if not vm_found:
            print("VM Colab   : non trovata (in attesa di 'colab-strata'...)")
        else:
            print(f"VM Colab   : {vm_ep} | {vm_hw} ({vm_shape}) | kernel={vm_state}")
        print(f"Fase       : {phase}")

        if rem_ok and rem_data:
            g = rem_data.get("gpu")
            if g:
                print(f"GPU        : {g['name']} | util {g['util_pct']}% | VRAM {g['vram_used_mib']}/{g['vram_total_mib']} MiB | {g['temp_c']} C")
            if rem_data.get("ram_used_gib") is not None:
                print(f"RAM / Disco: {rem_data['ram_used_gib']}/{rem_data['ram_total_gib']} GiB RAM | /content {rem_data['disk_used_gib']}/{rem_data['disk_total_gib']} GiB ({rem_data['disk_pct']}%)")
            print(f"Modelli    : {int(rem_data.get('models_bytes') or 0) / (1024 ** 3):.2f} GiB scaricati{dl_rate} | processi: {', '.join(rem_data.get('active_proc') or []) or 'nessuno'}")
            if rem_data.get("strata_state"):
                print(f"Strata     : state={rem_data['strata_state']} | models={rem_data.get('served_model_id') or '-'} (via {rem_ch})")
        elif vm_found and rem_note:
            print(f"Telemetria : {rem_note}")

        print(f"Tunnel LOC : :{local_port} health={'UP (HTTP ' + str(h_code) + ')' if h_up else 'offline'} | API/UI={'UP (HTTP ' + str(api_code) + ')' + api_models if api_up else 'offline'}")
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
    watch_colab_strata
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
Catalogo rapido Strata:
  nemochonk / GSQ-RCO-IQ3_S  | Mistral 5 Nano NemoChonk-Nano-95B-A7B GSQ-RCO IQ3_S (DEFAULT, 37.22 GiB, 99.9% qualità)
  nemochonk / GSQ-RCO-IQ3_XXS| Mistral 5 Nano NemoChonk-Nano-95B-A7B GSQ-RCO IQ3_XXS (34.47 GiB, 99.8% qualità)
  nemochonk / GSQ-RCO-IQ2_S  | Mistral 5 Nano NemoChonk-Nano-95B-A7B GSQ-RCO IQ2_S (31.71 GiB)
  nemochonk / GSQ-RCO-IQ2_XS | Mistral 5 Nano NemoChonk-Nano-95B-A7B GSQ-RCO IQ2_XS (28.95 GiB)
  nemochonk / Compact        | Strata native Compact pack (35.53 GiB)
  nemochonk / Ultra          | Strata native Ultra pack (47.22 GiB, MXFP4)
  qwen4-35b-a3b / Balanced   | Qwen4-35B-A3B Strata Balanced (22.64 GB)
  qwen4-35b-a3b / Compact    | Qwen4-35B-A3B Strata Compact (11.49 GB)
  qwen / Q2_0                | Qwen3.8-Flash-Next ISTA-DASLab Q2_0 (37.6 GB RAM+VRAM)
  qwen / IQ2_XS              | Qwen3.8-Flash-Next ISTA-DASLab IQ2_XS (39.2 GB RAM+VRAM)
  qwen / IQ3_XXS             | Qwen3.8-Flash-Next ISTA-DASLab IQ3_XXS (47.0 GB RAM+VRAM)
  coder / IQ1_M              | Qwen3.8-Flash-Next Coder IQ1_M (29.6 GB shard 1)
  qwen36 / UD-Q4_K_XL        | Qwen3.6-35B-A3B Unsloth UD-Q4_K_XL (22.9 GB)
  inkling-2-mini / SQ-20     | Inkling-2-Mini Strata SQ-20 (19.4 GB)
EOF
    ;;

  status)
    if [[ "$DRY_RUN" -eq 1 ]]; then
      echo "[DryRun] colab status -s $SESSION"
      echo "[DryRun] colab exec -s $SESSION <strata launch --status + strata status --url http://127.0.0.1:${REMOTE_PORT} + /health>"
      exit 0
    fi
    colab status -s "$SESSION"
    printf 'import subprocess, sys\ncmd = "export PATH=\\"$HOME/.local/bin:$PATH\\"; strata launch --status || true; strata status --url http://127.0.0.1:%s || true; curl -fsS http://127.0.0.1:%s/health || true; echo \\"\\""\nsys.exit(subprocess.call(["bash", "-lc", cmd]))\n' "$REMOTE_PORT" "$REMOTE_PORT" | colab exec -s "$SESSION" || true
    ;;

  logs)
    if [[ "$DRY_RUN" -eq 1 ]]; then
      echo "[DryRun] colab exec -s $SESSION <ultime $LINES righe da ~/.local/state/strata/**/*.log o strata logs>"
      exit 0
    fi
    printf 'import pathlib, subprocess, sys\nlines=%s\nroots=[pathlib.Path.home()/".local"/"state"/"strata", pathlib.Path("/content")]\ncands=[]\nfor r in roots:\n  if not r.exists(): continue\n  for p in r.rglob("*.log"):\n    if p.is_file() and (r!=pathlib.Path("/content") or "strata" in p.name.lower()):\n      try: cands.append((p.stat().st_mtime, p))\n      except OSError: pass\nif cands:\n  cands.sort(key=lambda x:x[0], reverse=True)\n  best=cands[0][1]\n  print(f"=== {best} (ultime {lines} righe) ===")\n  for ln in best.read_text(encoding="utf-8", errors="ignore").splitlines()[-lines:]: print(ln)\n  sys.exit(0)\nsys.exit(subprocess.call(["bash","-lc",f"export PATH=\\"$HOME/.local/bin:$PATH\\"; strata logs --lines {lines}"]))\n' "$LINES" | colab exec -s "$SESSION"
    ;;

  stop)
    if [[ "$DRY_RUN" -eq 1 ]]; then
      echo "[DryRun] colab exec -s $SESSION <strata launch --stop>"
      echo "[DryRun] colab stop -s $SESSION"
      echo "[DryRun] Registrazione evento 'stop' in '${USAGE_LOG_PATH}'"
      exit 0
    fi
    PREV_START_BAL=$(last_session_start_balance "$SESSION" || true)
    printf 'import subprocess, sys\nsys.exit(subprocess.call(["bash", "-lc", "export PATH=\\"$HOME/.local/bin:$PATH\\"; strata launch --stop || true"]))\n' | colab exec -s "$SESSION" >/dev/null 2>&1 || true
    if colab stop -s "$SESSION"; then
      STOP_RES=$(record_usage_event "stop" "$SESSION" "" "" || true)
      if [[ "$STOP_RES" == BAL:* && -n "$PREV_START_BAL" ]]; then
        STOP_BAL="${STOP_RES#BAL:}"
        python3 - "$SESSION" "$PREV_START_BAL" "$STOP_BAL" <<'PYEOF'
import sys
sess, sb, eb = sys.argv[1], float(sys.argv[2]), float(sys.argv[3])
print(f"[colab-strata] Consumo sessione '{sess}': {max(0.0, sb - eb):.2f} CU (saldo residuo: {eb:.2f} CU)")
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
    echo "  Browser UI/Monitor: http://127.0.0.1:${LOCAL_PORT}/"
    echo "  OpenAI API        : http://127.0.0.1:${LOCAL_PORT}/v1"
    echo "  Anthropic API     : http://127.0.0.1:${LOCAL_PORT}"
    echo "  Health / Telemetry: http://127.0.0.1:${LOCAL_PORT}/health"
    echo "Premi Ctrl+C per chiudere il tunnel (la VM resta attiva)."
    mapfile -d '' -t SSH_ARGS < <(build_ssh_args)
    exec ssh "${SSH_ARGS[@]}"
    ;;

  up)
    mapfile -d '' -t NEW_ARGS < <(build_colab_new_args "$GPU" "$TPU" "$HIGH_MEM")
    EFFECTIVE_KEEP_ON_EXIT=$(( KEEP_ON_EXIT || ATTACH ))
    MODEL_LABEL="${HF_REPO:-${FAMILY} / ${MODEL}}"

    if [[ "$DRY_RUN" -eq 1 ]]; then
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
      echo "[DryRun] Modello Strata: ${MODEL_LABEL} | ctx=${CTX} | vision=${VISION} | mtp=${MTP} | kv=${KV} | parallel=${PARALLEL} | backend=${BACKEND} | alias=${SERVE_MODEL_ID}"
      if [[ "$SOURCE_BUILD" -eq 1 ]]; then
        cache_mode="ATTIVA (default)"
        if [[ "$NO_BUILD_CACHE" -eq 1 ]]; then
          cache_mode="DISABILITATA (--no-build-cache)"
        elif [[ "$REBUILD_CACHE" -eq 1 ]]; then
          cache_mode="ATTIVA (REBUILD FORZATO --rebuild-cache)"
        fi
        echo "[DryRun] Modalità --source-build attiva | Build cache CUDA: ${cache_mode} | dir=${BUILD_CACHE_DIR}"
      else
        echo "[DryRun] Modalità default: release precompilate firmate di Strata Terminal (install.sh + strata launch --yes --no-tui --port ${REMOTE_PORT})"
      fi
      echo "[DryRun] colab exec -s $SESSION --timeout 0 --env STRATA_FAMILY=$FAMILY --env STRATA_MODEL=$MODEL --env STRATA_CTX=$CTX --env STRATA_REMOTE_PORT=$REMOTE_PORT --env STRATA_SERVE_MODEL_ID=$SERVE_MODEL_ID -f <setup_strata.py>"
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

    START_MODEL_LABEL="${HF_REPO:-${FAMILY}/${MODEL}}"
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
        echo "[colab-strata] ${GPU} non disponibile. Avvio fallback automatico su ${FALLBACK_GPU}..."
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
    TMP_PY=$(mktemp /tmp/colab-strata-setup-XXXXXX.py)
    TMP_PROBE_LOG=$(mktemp /tmp/colab-strata-probe-log-XXXXXX.txt)
    TMP_SETUP_LOG=$(mktemp /tmp/colab-strata-setup-log-XXXXXX.txt)
    cleanup_tmp() { rm -f "$TMP_PY" "$TMP_PROBE" "$TMP_PROBE_LOG" "$TMP_SETUP_LOG"; }
    cleanup_on_setup_exit() {
      local rc=$?
      cleanup_tmp
      if [[ "$SETUP_COMPLETED" -eq 0 && "$rc" -ne 0 ]]; then
        if [[ "$CREATED_FRESH_VM" -eq 1 && "$KEEP_ON_EXIT" -eq 0 ]]; then
          echo ""
          echo "[colab-strata] Setup fallito su VM '${SESSION}' appena creata: arresto automatico per evitare consumi inutili..." >&2
          if colab stop -s "$SESSION"; then
            STOP_RES=$(record_usage_event "stop" "$SESSION" "$START_HW_LABEL" "$START_MODEL_LABEL" || true)
            if [[ "$STOP_RES" == BAL:* && -n "$START_BAL" ]]; then
              STOP_BAL="${STOP_RES#BAL:}"
              python3 - "$SESSION" "$START_BAL" "$STOP_BAL" <<'PYEOF'
import sys
sess, sb, eb = sys.argv[1], float(sys.argv[2]), float(sys.argv[3])
print(f"[colab-strata] Consumo sessione '{sess}': {max(0.0, sb - eb):.2f} CU (saldo residuo: {eb:.2f} CU)")
PYEOF
            fi
          else
            echo "[colab-strata] ATTENZIONE: arresto automatico di '${SESSION}' non riuscito. Fermala manualmente con:" >&2
            echo "  $0 stop --session $SESSION" >&2
          fi
        else
          echo ""
          echo "[colab-strata] Setup fallito: la VM '${SESSION}' è stata lasciata ACCESA." >&2
          echo "  Per fermarla : $0 stop --session $SESSION" >&2
          echo "  Per riprovare: $0 --reuse-session --session $SESSION" >&2
        fi
      fi
    }
    trap cleanup_on_setup_exit EXIT

    CACHE_KEY=""
    TARGET_TAG="nemochonk"
    ALREADY_BUILT=0
    UPLOAD_OK=0
    UPLOAD_PARTS=0
    UPLOAD_SHA=""

    if [[ "$SOURCE_BUILD" -eq 1 && "$NO_BUILD_CACHE" -eq 0 ]]; then
      TMP_PROBE=$(mktemp /tmp/colab-strata-probe-XXXXXX.py)
      write_probe_py "$TMP_PROBE"
      colab exec -s "$SESSION" --timeout 0 --env "STRATA_FAMILY=$FAMILY" --env "STRATA_MODEL=$MODEL" --env "STRATA_BACKEND=$BACKEND" -f "$TMP_PROBE" 2>&1 | tee "$TMP_PROBE_LOG" | grep -v '^STRATA_PROBE_JSON:' || true
      PROBE_JSON=$(grep '^STRATA_PROBE_JSON:' "$TMP_PROBE_LOG" | tail -n 1 | sed 's/^STRATA_PROBE_JSON://' || true)
      if [[ -n "$PROBE_JSON" ]]; then
        CACHE_KEY=$(STRATA_P="$PROBE_JSON" python3 -c 'import json, os; print(json.loads(os.environ["STRATA_P"])["cache_key"])')
        TARGET_TAG=$(STRATA_P="$PROBE_JSON" python3 -c 'import json, os; print(json.loads(os.environ["STRATA_P"])["target_tag"])')
        ALREADY_BUILT=$(STRATA_P="$PROBE_JSON" python3 -c 'import json, os; print(1 if json.loads(os.environ["STRATA_P"]).get("already_built") else 0)')
        LOCAL_ARCHIVE="${BUILD_CACHE_DIR}/${CACHE_KEY}.tar.xz"
        if [[ "$ALREADY_BUILT" -eq 0 && "$REBUILD_CACHE" -eq 0 && -f "$LOCAL_ARCHIVE" ]]; then
          UP_RES=$(upload_build_cache_to_vm "$LOCAL_ARCHIVE")
          IFS='|' read -r UPLOAD_OK UPLOAD_PARTS UPLOAD_SHA <<< "${UP_RES:-0|0|}"
          UPLOAD_OK=${UPLOAD_OK:-0}
          UPLOAD_PARTS=${UPLOAD_PARTS:-0}
        fi
      fi
    fi

    cat > "$TMP_PY" <<'PYEOF'
import hashlib, json, os, shutil, subprocess, sys, tarfile, time, urllib.request
from pathlib import Path

FAMILY = os.environ.get("STRATA_FAMILY", "nemochonk").strip()
MODEL = os.environ.get("STRATA_MODEL", "GSQ-RCO-IQ3_S").strip()
HF_REPO = os.environ.get("STRATA_HF_REPO", "").strip()
HF_FILE = os.environ.get("STRATA_HF_FILE", "").strip()
BACKEND = os.environ.get("STRATA_BACKEND", "auto").strip().lower()
VISION = os.environ.get("STRATA_VISION", "auto").strip().lower()
MTP = os.environ.get("STRATA_MTP", "auto").strip().lower()
KV = os.environ.get("STRATA_KV", "").strip().lower()
PARALLEL = int(os.environ.get("STRATA_PARALLEL", "0") or "0")
CTX = int(os.environ.get("STRATA_CTX", "0") or "0")
REMOTE_PORT = int(os.environ.get("STRATA_REMOTE_PORT", "8081") or "8081")
SERVE_MODEL_ID = os.environ.get("STRATA_SERVE_MODEL_ID", "active").strip()
PRESET_NAME = os.environ.get("STRATA_SESSION", "strata").strip()
SOURCE_BUILD = os.environ.get("STRATA_SOURCE_BUILD", "0") == "1"
SKIP_PREP = os.environ.get("STRATA_SKIP_PREP", "0") == "1"
CACHE_KEY = os.environ.get("STRATA_CACHE_KEY", "").strip()
TARGET_TAG = os.environ.get("STRATA_TARGET_TAG", "nemochonk").strip()
RESTORE_CACHE = os.environ.get("STRATA_RESTORE_CACHE", "").strip()
RESTORE_PARTS = int(os.environ.get("STRATA_RESTORE_PARTS", "0") or "0")
RESTORE_SHA256 = os.environ.get("STRATA_RESTORE_SHA256", "").strip().lower()
SAVE_CACHE = os.environ.get("STRATA_SAVE_CACHE", "0") == "1"

MODELS_DIR = Path("/content/strata-models")
STRATA_DIR = Path("/content/Strata")
BUILD_ROOT = Path("/content/strata-build") / TARGET_TAG
CHUNK_SIZE = 6 * 1024 * 1024

def run(cmd, cwd=None, check=True):
    print(f"+ {' '.join(cmd)}", flush=True)
    env = os.environ.copy()
    env["PYTHONUNBUFFERED"] = "1"
    proc = subprocess.Popen(cmd, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1, errors="replace", env=env)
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
            buf = f.read(1024 * 1024)
            if not buf:
                break
            h.update(buf)
    return h.hexdigest().lower()

def find_strata_bin() -> str:
    lb = Path.home() / ".local" / "bin" / "strata"
    if lb.is_file() and os.access(lb, os.X_OK):
        return str(lb)
    return shutil.which("strata") or ""

if not SKIP_PREP:
    run(["bash", "-lc", "nvidia-smi || true"], check=False)
    run(["free", "-h"], check=False)
    run(["df", "-h", "/content"], check=False)

strata_bin = find_strata_bin()
if not strata_bin:
    run(["bash", "-lc", "curl -fsSL --connect-timeout 15 --max-time 120 https://github.com/Niko1221/Strata/releases/latest/download/install.sh -o /tmp/strata-install.sh && sh /tmp/strata-install.sh"])
    strata_bin = find_strata_bin()
    if not strata_bin:
        raise RuntimeError("Installazione di Strata Terminal fallita: binario 'strata' non trovato.")

MODELS_DIR.mkdir(parents=True, exist_ok=True)

if SOURCE_BUILD:
    restored = False
    if RESTORE_CACHE:
        archive_path = Path(RESTORE_CACHE)
        part_paths = []
        try:
            if RESTORE_PARTS > 0:
                with archive_path.open("wb") as out_f:
                    for i in range(RESTORE_PARTS):
                        pp = Path(f"/content/strata-build-cache.part{i:03d}")
                        part_paths.append(pp)
                        out_f.write(pp.read_bytes())
            if archive_path.exists() and (not RESTORE_SHA256 or sha256_file(archive_path) == RESTORE_SHA256):
                BUILD_ROOT.mkdir(parents=True, exist_ok=True)
                with tarfile.open(archive_path, "r:xz") as tf:
                    for m in tf.getmembers():
                        if m.issym() or m.islnk() or Path(m.name).is_absolute() or ".." in Path(m.name).parts:
                            raise ValueError(f"Membro tar non sicuro: {m.name}")
                    tf.extractall(BUILD_ROOT)
                (BUILD_ROOT / ".colab_strata_cache_key").write_text(CACHE_KEY, encoding="utf-8")
                restored = True
        finally:
            for pp in part_paths:
                pp.unlink(missing_ok=True)
            archive_path.unlink(missing_ok=True)
    if not restored:
        if not (STRATA_DIR / ".git").exists():
            run(["git", "clone", "--depth", "1", "https://github.com/Niko1221/Strata.git", str(STRATA_DIR)])
        if not shutil.which("cmake") or not shutil.which("ninja"):
            run(["bash", "-lc", "apt-get update -qq && apt-get install -y -qq cmake ninja-build build-essential"])
        src_dir = STRATA_DIR / "engine" / "src" / "nemochonk" if FAMILY.lower() == "nemochonk" else STRATA_DIR / "engine"
        BUILD_ROOT.mkdir(parents=True, exist_ok=True)
        cfg = ["cmake", "-S", str(src_dir), "-B", str(BUILD_ROOT), "-G", "Ninja", "-DCMAKE_BUILD_TYPE=Release", "-DCMAKE_CUDA_ARCHITECTURES=native"]
        if FAMILY.lower() != "nemochonk":
            cfg.append("-DSTRATA_ENABLE_CUDA=ON")
        run(cfg)
        run(["cmake", "--build", str(BUILD_ROOT), "-j"])
        if SAVE_CACHE and CACHE_KEY:
            cands = [(BUILD_ROOT / fn, fn) for fn in ("strata-nemochonk", "strata", "BUILD.json") if (BUILD_ROOT / fn).is_file()]
            if cands:
                out_arc = Path("/content/strata-build-cache-out.tar.xz")
                with tarfile.open(out_arc, "w:xz", preset=3) as tf:
                    for p, name in cands:
                        tf.add(p, arcname=name, recursive=False)
                sz = out_arc.stat().st_size
                dig = sha256_file(out_arc)
                parts = 0
                pref = "/content/strata-build-cache-out"
                if sz > CHUNK_SIZE:
                    with out_arc.open("rb") as inf:
                        while True:
                            ch = inf.read(CHUNK_SIZE)
                            if not ch:
                                break
                            Path(f"{pref}.part{parts:03d}").write_bytes(ch)
                            parts += 1
                    out_arc.unlink(missing_ok=True)
                print("STRATA_CACHE_SAVED_JSON:" + json.dumps({"cache_key": CACHE_KEY, "remote_path": str(out_arc), "remote_prefix": pref, "parts": parts, "size_bytes": sz, "sha256": dig}), flush=True)
    run([strata_bin, "components", "add-build", str(BUILD_ROOT)], check=False)

cfg_path = Path.home() / ".config" / "strata" / "run-defaults.json"
cfg_path.parent.mkdir(parents=True, exist_ok=True)
cfg_data = {}
if cfg_path.exists():
    try:
        cfg_data = json.loads(cfg_path.read_text(encoding="utf-8"))
    except Exception:
        cfg_data = {}
if SERVE_MODEL_ID:
    aliases = cfg_data.get("aliases") if isinstance(cfg_data.get("aliases"), list) else []
    if SERVE_MODEL_ID not in aliases:
        aliases.append(SERVE_MODEL_ID)
    cfg_data["aliases"] = aliases
cfg_data.setdefault("anthropic_thinking", "on_request")
cfg_path.write_text(json.dumps(cfg_data, indent=2) + "\n", encoding="utf-8")

launch_cmd = [
    strata_bin, "launch", "--yes", "--no-tui", "--access", "local",
    "--port", str(REMOTE_PORT), "--no-api-key", "--data-dir", str(MODELS_DIR),
    "--save-preset", PRESET_NAME, "--restart",
]
if CTX > 0:
    launch_cmd.extend(["--context", str(CTX)])
if BACKEND and BACKEND != "auto":
    launch_cmd.extend(["--backend", BACKEND])
if VISION and VISION != "auto":
    launch_cmd.extend(["--vision", VISION])
if MTP and MTP != "auto":
    launch_cmd.extend(["--mtp", MTP])
if KV:
    launch_cmd.extend(["--kv", KV])
if PARALLEL > 0:
    launch_cmd.extend(["--parallel", str(PARALLEL)])

if HF_REPO and HF_FILE:
    try:
        import huggingface_hub  # noqa: F401
    except ImportError:
        run([sys.executable, "-m", "pip", "install", "-q", "huggingface_hub"])
    from huggingface_hub import snapshot_download
    custom_dir = MODELS_DIR / "custom"
    custom_dir.mkdir(parents=True, exist_ok=True)
    pats = [HF_FILE] + (["*mmproj*"] if VISION != "off" else [])
    snapshot_download(repo_id=HF_REPO, allow_patterns=pats, local_dir=str(custom_dir))
    matches = sorted(custom_dir.rglob(HF_FILE))
    if not matches:
        raise FileNotFoundError(f"Nessun file corrispondente a '{HF_FILE}' in {custom_dir}")
    launch_cmd.extend(["--model-path", str(matches[0])])
else:
    launch_cmd.extend(["--family", FAMILY, "--model", MODEL])

run(launch_cmd)

base_url = f"http://127.0.0.1:{REMOTE_PORT}"
deadline = time.time() + 180
ready = False
while time.time() < deadline:
    try:
        with urllib.request.urlopen(base_url + "/health", timeout=3) as resp:
            if resp.status == 200:
                ready = True
                break
    except Exception:
        pass
    time.sleep(2)
if not ready:
    run([strata_bin, "launch", "--status"], check=False)
    sys.exit(1)
print("=== Strata PRONTO ===", flush=True)
PYEOF

    EXEC_ARGS=(
      exec -s "$SESSION" --timeout 0
      --env "STRATA_FAMILY=$FAMILY"
      --env "STRATA_MODEL=$MODEL"
      --env "STRATA_BACKEND=$BACKEND"
      --env "STRATA_VISION=$VISION"
      --env "STRATA_MTP=$MTP"
      --env "STRATA_KV=$KV"
      --env "STRATA_PARALLEL=$PARALLEL"
      --env "STRATA_CTX=$CTX"
      --env "STRATA_REMOTE_PORT=$REMOTE_PORT"
      --env "STRATA_SERVE_MODEL_ID=$SERVE_MODEL_ID"
      --env "STRATA_SESSION=$SESSION"
    )
    [[ "$SOURCE_BUILD" -eq 1 ]] && EXEC_ARGS+=(--env "STRATA_SOURCE_BUILD=1")
    if [[ "$SOURCE_BUILD" -eq 1 && "$NO_BUILD_CACHE" -eq 0 && -n "$CACHE_KEY" ]]; then
      EXEC_ARGS+=(--env "STRATA_SKIP_PREP=1" --env "STRATA_CACHE_KEY=$CACHE_KEY" --env "STRATA_TARGET_TAG=$TARGET_TAG")
      if [[ "$UPLOAD_OK" -eq 1 ]]; then
        EXEC_ARGS+=(--env "STRATA_RESTORE_CACHE=/content/strata-build-cache.tar.xz" --env "STRATA_RESTORE_PARTS=$UPLOAD_PARTS" --env "STRATA_RESTORE_SHA256=$UPLOAD_SHA")
      elif [[ "$ALREADY_BUILT" -eq 0 ]]; then
        EXEC_ARGS+=(--env "STRATA_SAVE_CACHE=1")
      fi
    fi
    if [[ -n "$HF_REPO" && -n "$HF_FILE" ]]; then
      EXEC_ARGS+=(--env "STRATA_HF_REPO=$HF_REPO" --env "STRATA_HF_FILE=$HF_FILE")
    fi
    [[ -n "$HF_TOKEN" ]] && EXEC_ARGS+=(--env "HF_TOKEN=$HF_TOKEN")
    EXEC_ARGS+=(-f "$TMP_PY")

    set +e
    colab "${EXEC_ARGS[@]}" 2>&1 | tee "$TMP_SETUP_LOG" | grep -v '^STRATA_CACHE_SAVED_JSON:'
    SETUP_RC=${PIPESTATUS[0]}
    set -e
    if [[ "$SETUP_RC" -ne 0 ]]; then
      exit "$SETUP_RC"
    fi

    SAVED_CACHE_JSON=$(grep '^STRATA_CACHE_SAVED_JSON:' "$TMP_SETUP_LOG" | tail -n 1 | sed 's/^STRATA_CACHE_SAVED_JSON://' || true)
    if [[ -n "$SAVED_CACHE_JSON" ]]; then
      download_build_cache_from_vm "$SAVED_CACHE_JSON"
    fi
    SETUP_COMPLETED=1

    if [[ "$SYNC_CODEX_ROUTER" -eq 1 ]]; then
      sync_codex_router_config
    fi

    if [[ "$NO_TUNNEL" -eq 1 ]]; then
      echo "Strata avviato su '$SESSION'. Apri il tunnel con: $0 tunnel --session $SESSION"
      exit 0
    fi

    USER_INTERRUPTED=0
    SSH_RC=0
    on_signal() { USER_INTERRUPTED=1; }
    cleanup_all() {
      cleanup_tmp
      if [[ "$USER_INTERRUPTED" -eq 0 && "$SSH_RC" -ne 0 ]]; then
        echo ""
        echo "[colab-strata] Il tunnel SSH si è chiuso con errore (exit code ${SSH_RC}): la VM '${SESSION}' è stata lasciata ACCESA per non perdere il modello scaricato."
        echo "  Per riaprire il tunnel: $0 tunnel --session $SESSION"
        echo "  Per fermare la VM     : $0 stop --session $SESSION"
      elif [[ "$EFFECTIVE_KEEP_ON_EXIT" -eq 0 ]]; then
        echo ""
        echo "[colab-strata] Arresto automatico della VM '${SESSION}'..."
        if colab stop -s "$SESSION"; then
          STOP_RES=$(record_usage_event "stop" "$SESSION" "$START_HW_LABEL" "$START_MODEL_LABEL" || true)
          if [[ "$STOP_RES" == BAL:* && -n "$START_BAL" ]]; then
            STOP_BAL="${STOP_RES#BAL:}"
            python3 - "$SESSION" "$START_BAL" "$STOP_BAL" <<'PYEOF'
import sys
sess, sb, eb = sys.argv[1], float(sys.argv[2]), float(sys.argv[3])
print(f"[colab-strata] Consumo sessione '{sess}': {max(0.0, sb - eb):.2f} CU (saldo residuo: {eb:.2f} CU)")
PYEOF
          fi
        fi
      fi
    }
    trap on_signal INT TERM
    trap cleanup_all EXIT

    echo "=== Tunnel SSH privato attivo ==="
    echo "  Browser UI/Monitor: http://127.0.0.1:${LOCAL_PORT}/"
    echo "  OpenAI API        : http://127.0.0.1:${LOCAL_PORT}/v1"
    echo "  Anthropic API     : http://127.0.0.1:${LOCAL_PORT}"
    echo "  Health / Telemetry: http://127.0.0.1:${LOCAL_PORT}/health"
    mapfile -d '' -t SSH_ARGS < <(build_ssh_args)
    set +e
    ssh "${SSH_ARGS[@]}"
    SSH_RC=$?
    set -e
    ;;
esac
