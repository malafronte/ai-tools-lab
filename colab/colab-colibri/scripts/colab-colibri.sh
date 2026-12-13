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
NO_TUNNEL=0
KEEP_ON_EXIT=0
DRY_RUN=0

usage() {
  cat <<'EOF'
Uso: colab-colibri.sh [up|attach|status|tunnel|logs|models|stop|sync-codex-router] [opzioni]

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
  --no-tunnel             Non apre il tunnel SSH dopo lo start
  --keep-on-exit          Non ferma la VM alla chiusura del tunnel
  --dry-run               Stampa i comandi senza allocare VM
  -h, --help              Mostra questo aiuto
EOF
}

if [[ $# -gt 0 ]]; then
  case "$1" in
    up|attach|status|tunnel|logs|models|stop|sync-codex-router)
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

if [[ "$ACTION" != "sync-codex-router" ]]; then
  command -v colab >/dev/null 2>&1 || { echo "Errore: 'colab' non trovato nel PATH." >&2; exit 1; }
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

case "$ACTION" in
  sync-codex-router)
    sync_codex_router_config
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
      exit 0
    fi
    printf 'import subprocess, sys\nsys.exit(subprocess.call(["python3", "/content/colibri/c/coli", "stop"]))\n' | colab exec -s "$SESSION" >/dev/null 2>&1 || true
    colab stop -s "$SESSION"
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
      echo "[DryRun] colab exec -s $SESSION --timeout 0 --env COLIBRI_MODEL=${HF_REPO:-$MODEL} --env COLIBRI_BACKEND=$BACKEND --env COLIBRI_CTX=$CTX --env COLIBRI_REMOTE_PORT=$REMOTE_PORT --env COLIBRI_SERVE_MODEL_ID=$SERVE_MODEL_ID -f <setup_colibri.py>"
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

    if [[ "$ATTACH" -eq 1 ]]; then
      attach_colab_session
    elif [[ "$REUSE_SESSION" -eq 0 ]]; then
      if ! allocate_colab_with_retry "$GPU" "$TPU" "$HIGH_MEM"; then
        if [[ -n "$FALLBACK_GPU" && "$FALLBACK_GPU" != "$GPU" && -z "$TPU" ]]; then
          FB_HM=$FALLBACK_HIGH_MEM
          [[ "$FALLBACK_GPU" == "T4" ]] && FB_HM=1
          echo "[colab-colibri] ${GPU} non disponibile. Avvio fallback automatico su ${FALLBACK_GPU}..."
          allocate_colab_with_retry "$FALLBACK_GPU" "" "$FB_HM" || { echo "Allocazione VM fallita." >&2; exit 1; }
        else
          echo "Allocazione VM fallita dopo tutti i tentativi configurati." >&2
          exit 1
        fi
      fi
    fi

    TMP_PY=$(mktemp /tmp/colab-colibri-setup-XXXXXX.py)
    cleanup_tmp() { rm -f "$TMP_PY"; }
    trap cleanup_tmp EXIT

    cat > "$TMP_PY" <<'PYEOF'
import json
import os
import subprocess
import sys
import time
from pathlib import Path

MODEL = os.environ.get("COLIBRI_MODEL", "qwen4-35b-iq3")
HF_REPO = os.environ.get("COLIBRI_HF_REPO", "").strip()
HF_FILE = os.environ.get("COLIBRI_HF_FILE", "").strip()
BACKEND = os.environ.get("COLIBRI_BACKEND", "auto")
CTX = int(os.environ.get("COLIBRI_CTX", "0") or "0")
REMOTE_PORT = int(os.environ.get("COLIBRI_REMOTE_PORT", "8000") or "8000")
SERVE_MODEL_ID = os.environ.get("COLIBRI_SERVE_MODEL_ID", "active").strip()

if SERVE_MODEL_ID:
    os.environ["COLI_MODEL_ID"] = SERVE_MODEL_ID

COLIBRI_DIR = Path("/content/colibri")
MODELS_DIR = Path("/content/colibri-models")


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


print("=== Hardware & Disco VM ===", flush=True)
run(["bash", "-lc", "nvidia-smi || true"], check=False)
run(["free", "-h"], check=False)
run(["df", "-h", "/content"], check=False)

if (COLIBRI_DIR / ".git").exists():
    run(["git", "checkout", "--", "c/resource_plan.py"], cwd=COLIBRI_DIR, check=False)
    run(["git", "pull", "--ff-only"], cwd=COLIBRI_DIR, check=False)
else:
    run(["git", "clone", "--depth", "1", "https://github.com/JustVugg/colibri.git", str(COLIBRI_DIR)])

rp_path = COLIBRI_DIR / "c" / "resource_plan.py"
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
    if [[ -n "$HF_REPO" && -n "$HF_FILE" ]]; then
      EXEC_ARGS+=(--env "COLIBRI_HF_REPO=$HF_REPO" --env "COLIBRI_HF_FILE=$HF_FILE")
    fi
    [[ -n "$HF_TOKEN" ]] && EXEC_ARGS+=(--env "HF_TOKEN=$HF_TOKEN")
    EXEC_ARGS+=(-f "$TMP_PY")

    colab "${EXEC_ARGS[@]}"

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
        colab stop -s "$SESSION" || true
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
