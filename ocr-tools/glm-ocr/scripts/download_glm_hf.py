import sys
import time
from huggingface_hub import snapshot_download, constants

# Download robusto con retry interno di hf_hub; resumable e finalizza
# i file completati (rimuove i .incomplete).
for attempt in range(1, 4):
    try:
        print(f"[download] tentativo {attempt}...", flush=True)
        t0 = time.perf_counter()
        path = snapshot_download(
            "zai-org/GLM-OCR",
            max_workers=4,
            tqdm_class=None,
        )
        print(f"[download] COMPLETATO in {time.perf_counter()-t0:.0f}s -> {path}", flush=True)
        sys.exit(0)
    except Exception as e:
        print(f"[download] tentativo {attempt} fallito: {e}", flush=True)
        time.sleep(5)

sys.exit(1)
