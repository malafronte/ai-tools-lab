"""Helper condivisi per il benchmark GLM-OCR."""
import base64
import io
import json
import time
import urllib.request
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
INPUT = ROOT / "input"
OUT = ROOT / "output" / "batch-2026-08-04"
TIMING_FILE = OUT / "timings.json"

OLLAMA_URL = "http://localhost:11434/api/chat"
GLM_MODEL = "glm-ocr:latest"
POST_MODEL = "qwen3.6:35b-a3b-mtp-q4_K_M"

TRANSCRIBE_PROMPT = (
    "Trascrivi fedelmente tutto il testo presente in questa pagina, mantenendo la "
    "lingua originale, l'ordine di lettura e la struttura (titoli, paragrafi, righe). "
    "Restituisci SOLO il testo trascritto, senza commenti, senza descrizioni, senza "
    "interpretazioni. Se una parola è illeggibile, scrivi [illeggibile]."
)

MARKDOWN_PROMPT = (
    "Converti il contenuto di questa pagina in Markdown: preserva titoli, paragrafi "
    "e tabelle (come tabelle Markdown), elenchi e la struttura originale. "
    "Restituisci SOLO il Markdown."
)


def pdf_page_images(pdf_path: Path, scale: float = 150 / 72):
    """Rende ogni pagina di un PDF in un'immagine PIL (RGB) usando pypdfium2."""
    import pypdfium2 as pdfium

    pdf = pdfium.PdfDocument(str(pdf_path))
    images = []
    for page in pdf:
        bitmap = page.render(scale=scale)
        images.append(bitmap.to_pil().convert("RGB"))
    pdf.close()
    return images


def to_png_b64(image: Image.Image) -> str:
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("ascii")


def ollama_vision(
    model: str,
    prompt: str,
    images_b64: list[str],
    system: str | None = None,
    timeout: int = 1800,
    num_predict: int = 8192,
):
    """Chiamata all'API nativa di Ollama /api/chat con immagini (think off).

    Replica la modalità usata dal wrapper markitdown-ocr e dal runner
    paddle-ocr: /api/chat con 'think': False e 'stream': False.
    """
    messages = []
    if system:
        messages.append({"role": "system", "content": system})
    messages.append({"role": "user", "content": prompt, "images": images_b64})
    body = json.dumps(
        {
            "model": model,
            "messages": messages,
            "think": False,
            "stream": False,
            "options": {"temperature": 0.0, "num_predict": num_predict, "num_ctx": 32768},
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        OLLAMA_URL, data=body, headers={"Content-Type": "application/json"}
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    return data["message"]["content"]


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
