"""Helper condivisi per il benchmark PaddleOCR."""
import json
import time
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
INPUT = ROOT / "input"
OUT = ROOT / "output" / "batch-2026-08-04"
TIMING_FILE = OUT / "timings.json"


def pdf_page_images(pdf_path: Path, scale: float = 2.0):
    """Rende ogni pagina di un PDF in un array numpy (RGB) usando pypdfium2."""
    import pypdfium2 as pdfium

    pdf = pdfium.PdfDocument(str(pdf_path))
    images = []
    for page in pdf:
        bitmap = page.render(scale=scale)
        img = bitmap.to_pil().convert("RGB")
        images.append(np.array(img))
    pdf.close()
    return images


def load_timings() -> dict:
    if TIMING_FILE.exists():
        return json.loads(TIMING_FILE.read_text(encoding="utf-8"))
    return {}


def save_timings(timings: dict):
    TIMING_FILE.parent.mkdir(parents=True, exist_ok=True)
    TIMING_FILE.write_text(
        json.dumps(timings, indent=2, ensure_ascii=False), encoding="utf-8"
    )


def record(name: str, seconds: float, extra: dict | None = None):
    timings = load_timings()
    entry = {"seconds": round(seconds, 3)}
    if extra:
        entry.update(extra)
    timings[name] = entry
    save_timings(timings)
    print(f"[TIMING] {name}: {seconds:.1f} s")


def timer():
    start = time.perf_counter()

    def stop():
        return time.perf_counter() - start

    return stop
