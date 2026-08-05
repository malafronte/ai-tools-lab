"""Runner benchmark GLM-OCR via Ollama — ocr-tools/glm-ocr.

Usage:
    .venv\\Scripts\\python.exe scripts/run_glm.py 01
    .venv\\Scripts\\python.exe scripts/run_glm.py 02
    .venv\\Scripts\\python.exe scripts/run_glm.py 03
    .venv\\Scripts\\python.exe scripts/run_glm.py 04
    .venv\\Scripts\\python.exe scripts/run_glm.py post04
    .venv\\Scripts\\python.exe scripts/run_glm.py check
"""
import argparse
import json
import sys
from pathlib import Path

from common import (
    GLM_MODEL,
    INPUT,
    MARKDOWN_PROMPT,
    OUT,
    TRANSCRIBE_PROMPT,
    load_timings,
    pdf_page_images,
    record,
    timer,
    to_png_b64,
    ollama_vision,
)


def log(msg):
    print(f"[GLM] {msg}", flush=True)


def write_json(out_dir: Path, name: str, per_page: list, total: float):
    (out_dir / name).write_text(
        json.dumps({"per_page_seconds": per_page, "total_seconds": round(total, 2)}),
        encoding="utf-8",
    )


def run_01():
    """Scansione tedesca (22 pag) — GLM-OCR per pagina."""
    pdf = INPUT / "01-scanned-doc.pdf"
    pages = pdf_page_images(pdf)
    log(f"01: {len(pages)} pagine renderizzate (150 DPI)")
    out_dir = OUT / "01-scanned-doc"
    out_dir.mkdir(parents=True, exist_ok=True)
    t_all = timer()
    per_page = []
    md_parts = []
    for i, img in enumerate(pages, 1):
        t = timer()
        text = ollama_vision(GLM_MODEL, TRANSCRIBE_PROMPT, [to_png_b64(img)])
        secs = t()
        per_page.append(round(secs, 2))
        md_parts.append(f"## Page {i}\n\n{text}")
        log(f"01 pagina {i}: {secs:.1f} s ({len(text)} caratteri)")
    total = t_all()
    (out_dir / "01-scanned-doc-glm.md").write_text(
        "\n\n".join(md_parts), encoding="utf-8"
    )
    write_json(out_dir, "01-scanned-doc-glm.json", per_page, total)
    record("01-glm-ocr", total, {"pages": len(pages), "per_page": per_page})


def run_02():
    """PDF digitale con tabelle (10 pag) — GLM-OCR in modalità Markdown."""
    pdf = INPUT / "02-structured-pdf-with images-and-tables.pdf"
    pages = pdf_page_images(pdf)
    log(f"02: {len(pages)} pagine renderizzate (150 DPI)")
    out_dir = OUT / "02-structured-pdf"
    out_dir.mkdir(parents=True, exist_ok=True)
    t_all = timer()
    per_page = []
    md_parts = []
    for i, img in enumerate(pages, 1):
        t = timer()
        text = ollama_vision(GLM_MODEL, MARKDOWN_PROMPT, [to_png_b64(img)])
        secs = t()
        per_page.append(round(secs, 2))
        md_parts.append(f"<!-- PAGINA {i} -->\n\n{text}")
        log(f"02 pagina {i}: {secs:.1f} s ({len(text)} caratteri)")
    total = t_all()
    (out_dir / "02-structured-pdf-glm.md").write_text(
        "\n\n".join(md_parts), encoding="utf-8"
    )
    write_json(out_dir, "02-structured-pdf-glm.json", per_page, total)
    record("02-glm-ocr", total, {"pages": len(pages), "per_page": per_page})


def extract_docx(out_dir: Path):
    """Estrae testo nativo e immagini da un DOCX (python-docx + zip)."""
    import zipfile

    import docx

    docx_path = INPUT / "03-structured-word-with-images.docx"
    doc = docx.Document(str(docx_path))
    parts = []
    for para in doc.paragraphs:
        if para.style.name.startswith("Heading"):
            lvl = para.style.name.replace("Heading ", "").strip()
            lvl = lvl[0] if lvl.isdigit() else "1"
            parts.append("#" * int(lvl) + " " + para.text)
        elif para.text.strip():
            parts.append(para.text)
    text_md = "\n\n".join(parts)

    imgs_dir = out_dir / "images"
    imgs_dir.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(str(docx_path)) as z:
        media = sorted(
            n for n in z.namelist() if n.startswith("word/media/")
        )
        for name in media:
            (imgs_dir / Path(name).name).write_bytes(z.read(name))
    return text_md, [p.name for p in sorted(imgs_dir.iterdir())]


def find_cycle(lines: list[str]):
    """Trova un ciclo ripetuto: lines[:c*k] == ciclo * k con k >= 2 (coda ignorata)."""
    n = len(lines)
    if n < 4:
        return None
    for c in range(1, n // 2 + 1):
        k = n // c
        if k < 2:
            break
        full = k * c
        cycle = lines[:c]
        if all(lines[i : i + c] == cycle for i in range(0, full, c)):
            return (c, k)
    return None


def classify_glm(text: str):
    """Classifica l'output di GLM-OCR: 'ok' oppure 'loop' di ripetizione.

    Restituisce (stato, contenuto_deduplicato, metadati_loop).
    """
    lines = [l.strip() for l in text.splitlines() if l.strip()]
    if not lines:
        return "ok", text, None
    cycle = find_cycle(lines)
    if cycle:
        c, k = cycle
        return "loop", "\n".join(lines[:c]), (c, k)
    counter = {}
    for l in lines:
        counter[l] = counter.get(l, 0) + 1
    top = max(counter.values())
    if top >= 4 and top / len(lines) > 0.5:
        return "loop", lines[0], (1, len(lines))
    return "ok", text, None


def run_03():
    """DOCX con 70 immagini — testo nativo (python-docx) + OCR GLM-OCR delle immagini."""
    out_dir = OUT / "03-structured-word"
    out_dir.mkdir(parents=True, exist_ok=True)
    t = timer()
    text_md, image_files = extract_docx(out_dir)
    native_secs = t()
    log(f"03 testo nativo: {native_secs:.1f} s, {len(image_files)} immagini estratte")
    (out_dir / "03-structured-word-glm.md").write_text(text_md, encoding="utf-8")

    raw_records = []
    status = {}
    t_img = timer()
    per_image = {}
    for name in image_files:
        path = out_dir / "images" / name
        t2 = timer()
        b64 = _image_b64(path)
        text = ollama_vision(
            GLM_MODEL, TRANSCRIBE_PROMPT, [b64], num_predict=2048
        ).strip()
        per_image[name] = round(t2(), 2)
        st, dedup, meta = classify_glm(text)
        status[name] = st
        raw_records.append(
            {"image": name, "seconds": per_image[name], "status": st, "raw": text}
        )
        if st == "loop":
            log(f"03 immagine {name}: LOOP di ripetizione (ciclo {meta}, {per_image[name]} s)")
        else:
            log(f"03 immagine {name}: {len(text)} caratteri ({per_image[name]} s)")
    img_secs = t_img()
    (out_dir / "03-structured-word-images-raw.jsonl").write_text(
        "\n".join(json.dumps(r, ensure_ascii=False) for r in raw_records),
        encoding="utf-8",
    )
    record("03-glm-native", native_secs, {"images": len(image_files)})
    record(
        "03-glm-images-ocr",
        img_secs,
        {
            "images": len(image_files),
            "ok": sum(1 for s in status.values() if s == "ok"),
            "loop": sum(1 for s in status.values() if s == "loop"),
            "per_image": per_image,
            "status": status,
        },
    )

    lines = ["# OCR delle immagini estratte dal DOCX", ""]
    for rec in raw_records:
        name = rec["image"]
        st = rec["status"]
        lines.append(f"### {name}  (stato: {st})")
        lines.append("```")
        if st == "loop":
            _, dedup, meta = classify_glm(rec["raw"])
            lines.append(
                f"[DEGENERAZIONE: loop di ripetizione (ciclo {meta}) — contenuto deduplicato]"
            )
            lines.append(dedup)
        else:
            content = rec["raw"].strip()
            lines.append(content if content else "[nessun testo rilevato]")
        lines.append("```")
        lines.append("")
    (out_dir / "03-structured-word-images-ocr.md").write_text(
        "\n".join(lines), encoding="utf-8"
    )
    n_ok = sum(1 for s in status.values() if s == "ok")
    n_loop = sum(1 for s in status.values() if s == "loop")
    log(f"03 riepilogo: {n_ok} ok, {n_loop} loop")


def _image_b64(path: Path) -> str:
    import base64

    return base64.b64encode(path.read_bytes()).decode("ascii")


def run_04():
    """Manoscritto italiano (4 pag) — GLM-OCR per pagina."""
    pdf = INPUT / "04-handwritten-italian-scanned-doc.pdf"
    pages = pdf_page_images(pdf)
    log(f"04: {len(pages)} pagine renderizzate (150 DPI)")
    out_dir = OUT / "04-handwritten-italian"
    out_dir.mkdir(parents=True, exist_ok=True)
    t_all = timer()
    per_page = []
    md_parts = []
    for i, img in enumerate(pages, 1):
        t = timer()
        text = ollama_vision(GLM_MODEL, TRANSCRIBE_PROMPT, [to_png_b64(img)])
        secs = t()
        per_page.append(round(secs, 2))
        md_parts.append(f"## Page {i}\n\n{text}")
        log(f"04 pagina {i}: {secs:.1f} s ({len(text)} caratteri)")
    total = t_all()
    (out_dir / "04-handwritten-italian-glm.md").write_text(
        "\n\n".join(md_parts), encoding="utf-8"
    )
    write_json(out_dir, "04-handwritten-italian-glm.json", per_page, total)
    record("04-glm-ocr", total, {"pages": len(pages), "per_page": per_page})


def run_post04():
    """Post-processing del manoscritto con qwen3.6:35b via Ollama, CON visione.

    Le immagini delle pagine (150 DPI) sono la verità di riferimento, come nel
    runner paddle-ocr (post04) e in minerU-lab/post_process_ocr.py.
    """
    from common import POST_MODEL

    pdf = INPUT / "04-handwritten-italian-scanned-doc.pdf"
    raw = (OUT / "04-handwritten-italian" / "04-handwritten-italian-glm.md").read_text(
        encoding="utf-8"
    )
    model = POST_MODEL
    system = (
        "Sei un revisore esperto di OCR italiano da appunti manoscritti. "
        "Ricevi le immagini delle pagine originali e il testo OCR di GLM-OCR. "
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
    pages = pdf_page_images(pdf)
    images = [to_png_b64(p) for p in pages]
    user = (
        "Di seguito il testo OCR grezzo del manoscritto (4 pagine). Le immagini delle "
        "pagine originali sono allegate nello stesso ordine: usale come riferimento "
        "visivo e correggi il testo OCR confrontando ogni parola con la grafia.\n\n"
        f"{raw}"
    )
    corrected = ollama_vision(model, user, images, system=system)
    secs = t()
    (out_dir / "04-handwritten-italian-post-qwen36-vision.md").write_text(
        corrected, encoding="utf-8"
    )
    record("04-post-qwen36-vision", secs, {"model": model, "vision": True})


def run_check():
    import urllib.request

    with urllib.request.urlopen("http://localhost:11434/api/version", timeout=5) as r:
        print("ollama:", r.read().decode("utf-8").strip())
    print("modello GLM-OCR:", GLM_MODEL)


COMMANDS = {
    "01": run_01,
    "02": run_02,
    "03": run_03,
    "04": run_04,
    "post04": run_post04,
    "check": run_check,
}


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description="Runner benchmark GLM-OCR via Ollama")
    parser.add_argument("cmd", choices=sorted(COMMANDS))
    args = parser.parse_args()
    COMMANDS[args.cmd]()
    print(f"[GLM] timings: {load_timings()}")


if __name__ == "__main__":
    sys.exit(main())
