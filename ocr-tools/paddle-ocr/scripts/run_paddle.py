"""Runner benchmark PaddleOCR 3.7 — ocr-tools/paddle-ocr.

Usage:
    uv run python scripts/run_paddle.py 01
    uv run python scripts/run_paddle.py 02
    uv run python scripts/run_paddle.py 03
    uv run python scripts/run_paddle.py 04
    uv run python scripts/run_paddle.py post04
    uv run python scripts/run_paddle.py check
"""
import argparse
import io
import json
import sys
import urllib.request
from pathlib import Path

from common import INPUT, OUT, load_timings, pdf_page_images, record, timer

DEVICE = "gpu"


def log(msg):
    print(f"[PADDLE] {msg}", flush=True)


def make_ocr(lang: str, **kwargs):
    from paddleocr import PaddleOCR

    return PaddleOCR(
        lang=lang,
        device=DEVICE,
        use_doc_orientation_classify=True,
        use_doc_unwarping=False,
        use_textline_orientation=True,
        text_recognition_batch_size=8,
        **kwargs,
    )


def extract_text(result, with_scores: bool = False) -> str:
    """Raccoglie il testo di un risultato OCR (dict-like in PaddleOCR 3.x)."""
    texts = result["rec_texts"]
    scores = result["rec_scores"]
    lines = []
    for t, s in zip(texts, scores):
        if with_scores:
            lines.append(t if s is None else f"{t}\t[{s:.2f}]")
        else:
            lines.append(t)
    return "\n".join(lines)


def run_01():
    """Scansione tedesca (22 pag) — OCR standard lang=de."""
    pdf = INPUT / "01-scanned-doc.pdf"
    pages = pdf_page_images(pdf, scale=2.0)
    log(f"01: {len(pages)} pagine renderizzate")
    ocr = make_ocr(lang="de")
    out_dir = OUT / "01-scanned-doc"
    out_dir.mkdir(parents=True, exist_ok=True)
    t_all = timer()
    per_page = []
    md_parts = []
    for i, img in enumerate(pages, 1):
        t = timer()
        res = ocr.predict(img)[0]
        secs = t()
        text = extract_text(res)
        per_page.append(round(secs, 2))
        md_parts.append(f"## Page {i}\n\n{text}")
        log(f"01 pagina {i}: {secs:.1f} s")
    total = t_all()
    (out_dir / "01-scanned-doc-paddle.md").write_text(
        "\n\n".join(md_parts), encoding="utf-8"
    )
    res_json = {"per_page_seconds": per_page, "total_seconds": round(total, 2)}
    (out_dir / "01-scanned-doc-paddle.json").write_text(
        json.dumps(res_json, indent=2), encoding="utf-8"
    )
    record("01-paddle-de", total, {"pages": len(pages), "per_page": per_page})


def run_02():
    """PDF digitale con tabelle (10 pag) — PP-StructureV3 → Markdown."""
    from paddleocr import PPStructureV3

    pdf = INPUT / "02-structured-pdf-with images-and-tables.pdf"
    pages = pdf_page_images(pdf, scale=2.0)
    log(f"02: {len(pages)} pagine renderizzate")
    engine = PPStructureV3(
        device=DEVICE,
        use_doc_orientation_classify=True,
        use_doc_unwarping=True,
        use_textline_orientation=True,
        use_table_recognition=True,
        use_formula_recognition=True,
        use_chart_recognition=True,
        use_region_detection=True,
        lang="en",
    )
    out_dir = OUT / "02-structured-pdf"
    out_dir.mkdir(parents=True, exist_ok=True)
    t_all = timer()
    per_page = []
    markdown_parts = []
    for i, img in enumerate(pages, 1):
        t = timer()
        res = engine.predict(img)[0]
        secs = t()
        per_page.append(round(secs, 2))
        md = res.markdown.get("markdown_texts", "")
        markdown_parts.append(f"<!-- PAGINA {i} -->\n\n{md}")
        for rel, img in res.markdown.get("markdown_images", {}).items():
            if img is not None:
                target = out_dir / rel
                target.parent.mkdir(parents=True, exist_ok=True)
                img.save(target)
        log(f"02 pagina {i}: {secs:.1f} s")
    total = t_all()
    (out_dir / "02-structured-pdf-paddle.md").write_text(
        "\n\n".join(markdown_parts), encoding="utf-8"
    )
    (out_dir / "02-structured-pdf-paddle.json").write_text(
        json.dumps({"per_page_seconds": per_page, "total_seconds": round(total, 2)}),
        encoding="utf-8",
    )
    record("02-paddlex-structurev3", total, {"pages": len(pages), "per_page": per_page})


def run_03():
    """DOCX con 68 immagini — doc2md nativo + OCR delle immagini estratte."""
    from paddleocr import doc2md_convert

    docx = INPUT / "03-structured-word-with-images.docx"
    out_dir = OUT / "03-structured-word"
    out_dir.mkdir(parents=True, exist_ok=True)
    t = timer()
    result = doc2md_convert(docx, output=out_dir / "03-structured-word-paddle.md")
    doc2md_secs = t()
    log(f"03 doc2md: {doc2md_secs:.1f} s, {len(result.images)} immagini estratte")

    imgs_dir = out_dir / "images"
    ocr = make_ocr(lang="it")
    image_texts = {}
    t_img = timer()
    img_files = sorted(imgs_dir.glob("*.png")) + sorted(imgs_dir.glob("*.jpg"))
    for p in img_files:
        res = ocr.predict(str(p))[0]
        text = extract_text(res).strip()
        image_texts[p.name] = text
        log(f"03 immagine {p.name}: '{text[:60]}'")
    img_secs = t_img()
    record("03-doc2md", doc2md_secs, {"images": len(result.images)})
    record("03-images-ocr", img_secs, {"images": len(img_files)})

    lines = ["# OCR delle 68 immagini estratte dal DOCX", ""]
    for name, text in image_texts.items():
        lines.append(f"### {name}")
        lines.append("```")
        lines.append(text if text else "[nessun testo rilevato]")
        lines.append("```")
        lines.append("")
    (out_dir / "03-structured-word-images-ocr.md").write_text(
        "\n".join(lines), encoding="utf-8"
    )


def run_04():
    """Manoscritto italiano (4 pag) — OCR standard lang=it."""
    pdf = INPUT / "04-handwritten-italian-scanned-doc.pdf"
    pages = pdf_page_images(pdf, scale=2.0)
    log(f"04: {len(pages)} pagine renderizzate")
    ocr = make_ocr(lang="it")
    out_dir = OUT / "04-handwritten-italian"
    out_dir.mkdir(parents=True, exist_ok=True)
    t_all = timer()
    per_page = []
    md_parts = []
    for i, img in enumerate(pages, 1):
        t = timer()
        res = ocr.predict(img)[0]
        secs = t()
        per_page.append(round(secs, 2))
        md_parts.append(f"## Page {i}\n\n{extract_text(res)}")
        log(f"04 pagina {i}: {secs:.1f} s")
    total = t_all()
    (out_dir / "04-handwritten-italian-paddle.md").write_text(
        "\n\n".join(md_parts), encoding="utf-8"
    )
    (out_dir / "04-handwritten-italian-paddle.json").write_text(
        json.dumps({"per_page_seconds": per_page, "total_seconds": round(total, 2)}),
        encoding="utf-8",
    )
    record("04-paddle-it", total, {"pages": len(pages), "per_page": per_page})


def ollama_chat(model: str, system: str, user: str) -> str:
    body = json.dumps(
        {
            "model": model,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            "stream": False,
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        "http://localhost:11434/api/chat", data=body, headers={"Content-Type": "application/json"}
    )
    with urllib.request.urlopen(req, timeout=900) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    return data["message"]["content"]


def run_post04():
    """Post-processing del manoscritto 04 con qwen3.6:35b via Ollama, CON visione.

    Replica l'approccio di minerU-lab/post_process_ocr.py: al modello vengono
    passate sia le immagini delle pagine manoscritte (rendering 150 DPI) sia il
    testo OCR grezzo, con le immagini come verità di riferimento.
    """
    import base64

    from common import pdf_page_images

    pdf = INPUT / "04-handwritten-italian-scanned-doc.pdf"
    raw = (OUT / "04-handwritten-italian" / "04-handwritten-italian-paddle.md").read_text(
        encoding="utf-8"
    )
    model = "qwen3.6:35b-a3b-mtp-q4_K_M"
    system = (
        "Sei un revisore esperto di OCR italiano da appunti manoscritti. "
        "Ricevi le immagini delle pagine originali e il testo OCR di PaddleOCR. "
        "Le immagini sono la verità di riferimento: confronta ogni parola del testo OCR "
        "con la grafia manoscritta visibile nell'immagine e correggi gli errori. "
        "Correggi le parole OCR confrontandole con l'immagine della pagina e usa il contesto "
        "della frase per disambiguare. Ogni parola nell'output deve essere una parola reale "
        "del vocabolario italiano, un nome proprio o un termine tecnico riconoscibile; se una "
        "parola non è nel vocabolario e non la leggi chiaramente nell'immagine, inserisci "
        "[illeggibile] al suo posto. Conserva la struttura del testo e i numeri/date come "
        "appaiono nell'immagine. Non aggiungere spiegazioni: restituisci solo il testo corretto."
    )
    out_dir = OUT / "04-handwritten-italian"
    t = timer()
    pages = pdf_page_images(pdf, scale=150 / 72)
    images = []
    for i, page in enumerate(pages, 1):
        from PIL import Image

        img = Image.fromarray(page)
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        images.append(base64.b64encode(buf.getvalue()).decode("ascii"))
        log(f"post04 pagina {i}: immagine {len(images[-1]) // 1024} KB base64")

    user = (
        "Di seguito il testo OCR grezzo del manoscritto (4 pagine). Le immagini delle "
        "pagine originali sono allegate nello stesso ordine: usale come riferimento "
        "visivo e correggi il testo OCR confrontando ogni parola con la grafia.\n\n"
        f"{raw}"
    )
    body = json.dumps(
        {
            "model": model,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user, "images": images},
            ],
            "think": False,
            "stream": False,
            "options": {"temperature": 0.0, "num_predict": 4096, "num_ctx": 16384},
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        "http://localhost:11434/api/chat", data=body, headers={"Content-Type": "application/json"}
    )
    with urllib.request.urlopen(req, timeout=1800) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    corrected = data["message"]["content"]
    secs = t()
    (out_dir / "04-handwritten-italian-post-qwen36-vision.md").write_text(
        corrected, encoding="utf-8"
    )
    record("04-post-qwen36-vision", secs, {"model": model, "vision": True})


def run_check():
    import paddle

    print(f"paddle {paddle.__version__}, cuda: {paddle.device.is_compiled_with_cuda()}, device: {paddle.device.get_device()}")
    from paddleocr import PaddleOCR

    print(f"paddleocr {PaddleOCR.__module__} importato")


COMMANDS = {"01": run_01, "02": run_02, "03": run_03, "04": run_04, "post04": run_post04, "check": run_check}


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description="Runner benchmark PaddleOCR")
    parser.add_argument("cmd", choices=sorted(COMMANDS))
    args = parser.parse_args()
    COMMANDS[args.cmd]()
    print(f"[PADDLE] timings: {load_timings()}")


if __name__ == "__main__":
    sys.exit(main())
