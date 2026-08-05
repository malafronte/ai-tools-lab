"""Runner benchmark GLM-OCR SDK (layout PP-DocLayoutV3 + OCR a regioni) via Ollama.

Stesse modalità del benchmark run_glm.py (batch-2026-08-04):
- rendering PDF con pypdfium2 a 150 DPI
- stessi 4 documenti in input/
- tempi per pagina / per immagine, output Markdown e JSON
- post-processing del manoscritto con qwen3.6:35b CON visione

La differenza: al posto della chiamata a pagina intera su /api/chat, si usa la
pipeline SDK glmocr: layout detection (PP-DocLayoutV3 su CPU) + OCR delle
regioni in parallelo (max_workers) via /api/generate di Ollama.

Usage:
    .venv\\Scripts\\python.exe scripts/run_sdk.py 01
    .venv\\Scripts\\python.exe scripts/run_sdk.py 02
    .venv\\Scripts\\python.exe scripts/run_sdk.py 03
    .venv\\Scripts\\python.exe scripts/run_sdk.py 04
    .venv\\Scripts\\python.exe scripts/run_sdk.py post04
    .venv\\Scripts\\python.exe scripts/run_sdk.py check
"""
import argparse
import json
import os
import sys
from pathlib import Path

from common import INPUT, POST_MODEL, pdf_page_images, ollama_vision, timer
from run_glm import classify_glm, extract_docx

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(os.environ.get("GLM_SDK_OUT", ROOT / "output" / "batch-2026-08-05-sdk"))
TIMING_FILE = OUT / "timings.json"
CONFIG = Path(os.environ.get("GLM_SDK_CONFIG", ROOT / "config-sdk.yaml"))
CONFIG_IMG = Path(os.environ.get("GLM_SDK_CONFIG_IMG", ROOT / "config-sdk-img.yaml"))


def log(msg):
    print(f"[SDK] {msg}", flush=True)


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


def write_json(out_dir: Path, name: str, data: dict):
    (out_dir / name).write_text(
        json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8"
    )


def _regions_of(result):
    """Estrae la lista regioni dalla PipelineResult SDK (json_result può essere str o list)."""
    jr = result.json_result
    if isinstance(jr, str):
        try:
            pages = json.loads(jr)
        except Exception:
            return []
    elif isinstance(jr, list):
        pages = jr
    else:
        return []
    return pages[0] if pages else []


def _page_summary(result):
    """Riepilogo regioni di una pagina: conteggi per label + lunghezza contenuto."""
    regions = _regions_of(result)
    labels = {}
    total_chars = 0
    for r in regions:
        label = r.get("label", "text")
        labels[label] = labels.get(label, 0) + 1
        content = r.get("content")
        if content:
            total_chars += len(content)
    return regions, labels, total_chars


def warmup(parser, out_dir: Path):
    """Una chiamata su un'immagine bianca: carica layout e modello Ollama."""
    from PIL import Image

    p = out_dir / "pages" / "_warmup.png"
    p.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (100, 140), "white").save(p)
    t = timer()
    try:
        parser.parse(str(p), save_layout_visualization=False)
    except Exception as e:
        log(f"warmup fallito (proseguo): {e}")
    log(f"warmup: {t():.1f} s")


def run_pages(doc_label: str, pdf_name: str, out_dir_name: str, md_name: str, json_name: str):
    """OCR per pagina via SDK: layout + regioni parallele. Stesse modalità run_glm."""
    from glmocr import GlmOcr

    pdf = INPUT / pdf_name
    pages = pdf_page_images(pdf)
    log(f"{doc_label}: {len(pages)} pagine renderizzate (150 DPI)")
    out_dir = OUT / out_dir_name
    pages_dir = out_dir / "pages"
    pages_dir.mkdir(parents=True, exist_ok=True)
    png_paths = []
    for i, img in enumerate(pages, 1):
        p = pages_dir / f"page{i:02d}.png"
        img.save(p, format="PNG")
        png_paths.append(p)

    t_init = timer()
    with GlmOcr(config_path=str(CONFIG), layout_device="cpu") as parser:
        init_secs = t_init()
        log(f"init SDK (layout model): {init_secs:.1f} s")
        warmup(parser, out_dir)
        t_all = timer()
        per_page = []
        regions_per_page = []
        labels_per_page = []
        md_parts = []
        for i, p in enumerate(png_paths, 1):
            t = timer()
            try:
                result = parser.parse(str(p), save_layout_visualization=False)
                text = result.markdown_result or ""
                regions, labels, n_chars = _page_summary(result)
                err = None
            except Exception as e:
                text, regions, labels, n_chars = "", [], {}, 0
                err = str(e)
            secs = t()
            per_page.append(round(secs, 2))
            regions_per_page.append(len(regions))
            labels_per_page.append(labels)
            md_parts.append(f"## Page {i}\n\n{text}")
            log(
                f"{doc_label} pagina {i}: {secs:.1f} s, {len(regions)} regioni, "
                f"{n_chars} caratteri{' [ERRORE: ' + err + ']' if err else ''}"
            )
        total = t_all()
    (out_dir / md_name).write_text("\n\n".join(md_parts), encoding="utf-8")
    write_json(
        out_dir,
        json_name,
        {
            "per_page_seconds": per_page,
            "total_seconds": round(total, 2),
            "init_seconds": round(init_secs, 2),
            "regions_per_page": regions_per_page,
            "labels_per_page": labels_per_page,
        },
    )
    record(
        f"{doc_label}-glm-sdk",
        total,
        {
            "pages": len(pages),
            "per_page": per_page,
            "regions_per_page": regions_per_page,
            "init_seconds": round(init_secs, 2),
        },
    )
    return total


def run_01():
    """Scansione tedesca (22 pag) — SDK: layout + OCR regioni."""
    run_pages(
        "01",
        "01-scanned-doc.pdf",
        "01-scanned-doc",
        "01-scanned-doc-glm-sdk.md",
        "01-scanned-doc-glm-sdk.json",
    )


def run_02():
    """PDF digitale con tabelle (10 pag) — SDK: layout + OCR regioni (tabelle incluse)."""
    from glmocr import GlmOcr

    pdf = INPUT / "02-structured-pdf-with images-and-tables.pdf"
    pages = pdf_page_images(pdf)
    log(f"02: {len(pages)} pagine renderizzate (150 DPI)")
    out_dir = OUT / "02-structured-pdf"
    pages_dir = out_dir / "pages"
    pages_dir.mkdir(parents=True, exist_ok=True)
    png_paths = []
    for i, img in enumerate(pages, 1):
        p = pages_dir / f"page{i:02d}.png"
        img.save(p, format="PNG")
        png_paths.append(p)

    t_init = timer()
    with GlmOcr(config_path=str(CONFIG), layout_device="cpu") as parser:
        init_secs = t_init()
        warmup(parser, out_dir)
        t_all = timer()
        per_page = []
        regions_per_page = []
        labels_per_page = []
        pipe_lines = []
        md_parts = []
        for i, p in enumerate(png_paths, 1):
            t = timer()
            try:
                result = parser.parse(str(p), save_layout_visualization=False)
                text = result.markdown_result or ""
                regions, labels, _ = _page_summary(result)
                err = None
            except Exception as e:
                text, regions, labels = "", [], {}
                err = str(e)
            secs = t()
            per_page.append(round(secs, 2))
            regions_per_page.append(len(regions))
            labels_per_page.append(labels)
            pipe_lines.append(sum(1 for line in text.splitlines() if "|" in line))
            md_parts.append(f"<!-- PAGINA {i} -->\n\n{text}")
            log(
                f"02 pagina {i}: {secs:.1f} s, {len(regions)} regioni, "
                f"{pipe_lines[-1]} righe pipe-table{' [ERRORE: ' + err + ']' if err else ''}"
            )
        total = t_all()
    (out_dir / "02-structured-pdf-glm-sdk.md").write_text(
        "\n\n".join(md_parts), encoding="utf-8"
    )
    write_json(
        out_dir,
        "02-structured-pdf-glm-sdk.json",
        {
            "per_page_seconds": per_page,
            "total_seconds": round(total, 2),
            "init_seconds": round(init_secs, 2),
            "regions_per_page": regions_per_page,
            "labels_per_page": labels_per_page,
            "pipe_lines_per_page": pipe_lines,
        },
    )
    record(
        "02-glm-sdk",
        total,
        {
            "pages": len(pages),
            "per_page": per_page,
            "regions_per_page": regions_per_page,
            "pipe_lines_total": sum(pipe_lines),
        },
    )


def run_03():
    """DOCX con 70 immagini — testo nativo (python-docx) + OCR SDK delle immagini."""
    from glmocr import GlmOcr

    out_dir = OUT / "03-structured-word"
    out_dir.mkdir(parents=True, exist_ok=True)
    t = timer()
    text_md, image_files = extract_docx(out_dir)
    native_secs = t()
    log(f"03 testo nativo: {native_secs:.1f} s, {len(image_files)} immagini estratte")
    (out_dir / "03-structured-word-glm-sdk.md").write_text(text_md, encoding="utf-8")

    raw_records = []
    status = {}
    per_image = {}
    t_init = timer()
    with GlmOcr(config_path=str(CONFIG_IMG), layout_device="cpu") as parser:
        init_secs = t_init()
        log(f"03 init SDK: {init_secs:.1f} s")
        warmup(parser, out_dir)
        t_img = timer()
        for name in image_files:
            path = out_dir / "images" / name
            t2 = timer()
            try:
                result = parser.parse(str(path), save_layout_visualization=False)
                text = result.markdown_result or ""
                regions, labels, _ = _page_summary(result)
                err = None
            except Exception as e:
                text, regions, labels = "", [], {}
                err = str(e)
            secs = round(t2(), 2)
            per_image[name] = secs
            if err:
                st = "errore"
            elif not regions:
                st = "vuoto"
            else:
                st, _, _ = classify_glm(text)
            status[name] = st
            raw_records.append(
                {
                    "image": name,
                    "seconds": secs,
                    "status": st,
                    "n_regions": len(regions),
                    "labels": labels,
                    "markdown": text,
                    "json": result.json_result if not err else None,
                    "error": err,
                }
            )
            log(
                f"03 immagine {name}: {st} ({len(regions)} regioni, {secs} s)"
                + (f", ERRORE: {err}" if err else "")
            )
        img_secs = t_img()
    (out_dir / "03-structured-word-images-raw-sdk.jsonl").write_text(
        "\n".join(json.dumps(r, ensure_ascii=False) for r in raw_records),
        encoding="utf-8",
    )
    record("03-glm-native-sdk", native_secs, {"images": len(image_files)})
    record(
        "03-glm-images-sdk",
        img_secs,
        {
            "images": len(image_files),
            "status": status,
            "per_image": per_image,
            "init_seconds": round(init_secs, 2),
        },
    )

    lines = ["# OCR SDK delle immagini estratte dal DOCX", ""]
    for rec in raw_records:
        name = rec["image"]
        st = rec["status"]
        lines.append(f"### {name}  (stato: {st})")
        lines.append("```")
        if st == "vuoto":
            lines.append("[nessun testo rilevato — nessuna regione di testo]")
        elif st == "loop":
            _, dedup, meta = classify_glm(rec["markdown"])
            lines.append(
                f"[DEGENERAZIONE: loop di ripetizione (ciclo {meta}) — contenuto deduplicato]"
            )
            lines.append(dedup)
        elif st == "ok":
            lines.append(rec["markdown"] or "[nessun testo rilevato]")
        else:
            lines.append(f"[ERRORE: {rec.get('error')}]")
        lines.append("```")
        lines.append("")
    (out_dir / "03-structured-word-images-ocr-sdk.md").write_text(
        "\n".join(lines), encoding="utf-8"
    )
    n_ok = sum(1 for s in status.values() if s == "ok")
    n_loop = sum(1 for s in status.values() if s == "loop")
    n_vuoto = sum(1 for s in status.values() if s == "vuoto")
    log(f"03 riepilogo: {n_ok} ok, {n_loop} loop, {n_vuoto} vuoto")


def run_04():
    """Manoscritto italiano (4 pag) — SDK: layout + OCR regioni."""
    run_pages(
        "04",
        "04-handwritten-italian-scanned-doc.pdf",
        "04-handwritten-italian",
        "04-handwritten-italian-glm-sdk.md",
        "04-handwritten-italian-glm-sdk.json",
    )


def run_post04():
    """Post-processing del manoscritto con qwen3.6:35b via Ollama, CON visione.

    Identico a run_glm.post04 ma legge l'OCR grezzo prodotto dall'SDK.
    """
    pdf = INPUT / "04-handwritten-italian-scanned-doc.pdf"
    raw = (OUT / "04-handwritten-italian" / "04-handwritten-italian-glm-sdk.md").read_text(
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
    from common import to_png_b64

    images = [to_png_b64(p) for p in pages]
    user = (
        "Di seguito il testo OCR grezzo del manoscritto (4 pagine). Le immagini delle "
        "pagine originali sono allegate nello stesso ordine: usale come riferimento "
        "visivo e correggi il testo OCR confrontando ogni parola con la grafia.\n\n"
        f"{raw}"
    )
    corrected = ollama_vision(model, user, images, system=system)
    secs = t()
    (out_dir / "04-handwritten-italian-post-qwen36-vision-sdk.md").write_text(
        corrected, encoding="utf-8"
    )
    record("04-post-qwen36-vision-sdk", secs, {"model": model, "vision": True})


def run_check():
    """Verifica ambiente: Ollama, glmocr, layout model, smoke test end-to-end."""
    import urllib.request

    with urllib.request.urlopen("http://localhost:11434/api/version", timeout=5) as r:
        print("ollama:", r.read().decode("utf-8").strip())
    import glmocr
    import torch
    import transformers

    print(f"glmocr: {glmocr.__version__ if hasattr(glmocr, '__version__') else '0.1.5'}")
    print(f"transformers: {transformers.__version__}  torch: {torch.__version__}")

    from glmocr import GlmOcr

    t_init = timer()
    with GlmOcr(config_path=str(CONFIG), layout_device="cpu") as parser:
        print(f"init SDK (download/load layout model): {t_init():.1f} s")
        out_dir = OUT / "_smoke"
        out_dir.mkdir(parents=True, exist_ok=True)
        warmup(parser, out_dir)
        pdf = INPUT / "04-handwritten-italian-scanned-doc.pdf"
        pages = pdf_page_images(pdf)
        pages_dir = out_dir / "pages"
        pages_dir.mkdir(parents=True, exist_ok=True)
        p = pages_dir / "p1.png"
        pages[0].save(p, format="PNG")
        t = timer()
        result = parser.parse(str(p), save_layout_visualization=False)
        print(f"smoke page1 manoscritto: {t():.1f} s")
        regions = _regions_of(result)
        print(f"regioni rilevate: {len(regions)}")
        for r in regions:
            print(
                f"  - {r.get('label')} bbox={r.get('bbox_2d')} "
                f"len={len(r.get('content') or '')}"
            )
        print("markdown (primi 300 char):")
        print((result.markdown_result or "")[:300])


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
    parser = argparse.ArgumentParser(description="Runner benchmark GLM-OCR SDK via Ollama")
    parser.add_argument("cmd", choices=sorted(COMMANDS))
    args = parser.parse_args()
    COMMANDS[args.cmd]()
    print(f"[SDK] timings: {load_timings()}")


if __name__ == "__main__":
    sys.exit(main())
