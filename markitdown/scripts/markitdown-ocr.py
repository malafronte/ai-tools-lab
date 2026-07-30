#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
markitdown-ocr — wrapper da shell per MarkItDown + plugin OCR (LLM vision).

La CLI ufficiale `markitdown` non espone llm_client/llm_model, quindi il
plugin markitdown-ocr non puo' funzionare da riga di comando pura.
Questo wrapper colma il gap e risolve due problemi pratici con Ollama:

1. I modelli "thinking" (qwen3.x, gemma4, ...) generano una traccia di
   ragionamento lunghissima prima della risposta: su una pagina OCR la
   generazione non finisce mai entro il timeout. Soluzione: chiamata
   all'API NATIVA di Ollama (/api/chat) con "think": false.
2. Il plugin si aspetta un client OpenAI-compatibile: qui gliene diamo
   uno minimale (OllamaNativeClient) che parla con /api/chat e restituisce
   un oggetto con choices[0].message.content, come si aspetta il plugin.

Per endpoint OpenAI-compatibili esterni (OpenAI, Azure, vLLM, ...) usare
--openai-compat: in quel caso si usa il client openai standard.

Per i PDF l'elaborazione avviene UNA PAGINA ALLA VOLTA (split con PyMuPDF
+ convert per pagina), con progress e tempi su stderr.

Esempi:
    python markitdown-ocr.py file.pdf
    python markitdown-ocr.py file.pdf --pages 1
    python markitdown-ocr.py file.pdf --pages 1-3 -o out.md
    python markitdown-ocr.py file.docx -o out.md --model qwen3.5:9b
"""

import argparse
import base64
import os
import sys
import tempfile
import time
from types import SimpleNamespace


def log(msg: str) -> None:
    """Progress su stderr, flush immediato."""
    print(msg, file=sys.stderr, flush=True)


# ---------------------------------------------------------------------------
# Client minimale OpenAI-shaped che parla con l'API nativa di Ollama
# ---------------------------------------------------------------------------

class _NativeCompletions:
    """Emula openai.chat.completions.create() verso Ollama /api/chat."""

    def __init__(self, base_url: str, timeout: float, think: bool):
        base = base_url.rstrip("/")
        if base.endswith("/v1"):
            base = base[: -len("/v1")]
        self._endpoint = base + "/api/chat"
        self._timeout = timeout
        self._think = think

    def create(self, model: str, messages: list, **kwargs):
        import httpx

        native_messages = []
        for msg in messages:
            content = msg.get("content")
            images: list[str] = []
            if isinstance(content, list):
                texts = []
                for part in content:
                    ptype = part.get("type")
                    if ptype == "text":
                        texts.append(part.get("text", ""))
                    elif ptype == "image_url":
                        url = part.get("image_url", {}).get("url", "")
                        if ";base64," in url:
                            images.append(url.split(";base64,", 1)[1])
                content = "\n".join(t for t in texts if t)
            native = {"role": msg.get("role", "user"), "content": content or ""}
            if images:
                native["images"] = images
            native_messages.append(native)

        payload = {
            "model": model,
            "messages": native_messages,
            "think": self._think,
            "stream": False,
        }

        resp = httpx.post(self._endpoint, json=payload, timeout=self._timeout)
        if resp.status_code != 200:
            log(f"[errore HTTP {resp.status_code}] {resp.text[:500]}")
            resp.raise_for_status()
        data = resp.json()
        content = (data.get("message") or {}).get("content") or ""
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=content))]
        )


class OllamaNativeClient:
    """Client con la stessa forma di openai.OpenAI, ma verso /api/chat."""

    def __init__(self, base_url: str, timeout: float = 900.0, think: bool = False):
        self.chat = SimpleNamespace(
            completions=_NativeCompletions(base_url, timeout, think)
        )


# ---------------------------------------------------------------------------
# Helper
# ---------------------------------------------------------------------------

def parse_pages(spec: str, page_count: int) -> list[int]:
    """'1-3,5' -> [1,2,3,5] (1-based). Valida contro page_count."""
    pages: list[int] = []
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            a, b = part.split("-", 1)
            start, end = int(a), int(b)
            if start > end:
                start, end = end, start
            pages.extend(range(start, end + 1))
        else:
            pages.append(int(part))
    pages = sorted(set(pages))
    for p in pages:
        if p < 1 or p > page_count:
            raise ValueError(
                f"Pagina {p} fuori intervallo (il documento ha {page_count} pagine)"
            )
    return pages


def build_markitdown(args):
    from markitdown import MarkItDown

    if args.openai_compat:
        from openai import OpenAI

        client = OpenAI(
            base_url=args.base_url,
            api_key=args.api_key,
            timeout=args.timeout,
            max_retries=0,
        )
    else:
        client = OllamaNativeClient(
            base_url=args.base_url,
            timeout=args.timeout,
            think=args.think,
        )

    kwargs = {
        "enable_plugins": True,
        "llm_client": client,
        "llm_model": args.model,
    }
    if args.prompt:
        kwargs["llm_prompt"] = args.prompt

    return MarkItDown(**kwargs)


def fix_page_header(text: str, real_page: int) -> str:
    """Il plugin marca ogni PDF singolo '## Page 1': ripristina il numero reale."""
    import re

    return re.sub(r"## Page \d+", f"## Page {real_page}", text, count=1)


def keep_ocr_blocks_only(text: str) -> str:
    """Tiene solo i blocchi *[Image OCR]...[End OCR]* e i titoli pagina.

    Utile per PDF interamente scansionati, dove il layer testuale embedded
    (se presente) e' spesso un OCR residuo di bassa qualita' che si mescolerebbe
    alla trascrizione del modello vision.
    """
    import re

    kept: list[str] = []
    for line in text.split("\n"):
        if re.match(r"## Page \d+", line):
            kept.append(line)
    blocks = re.findall(
        r"\*\[Image OCR\]\n(.*?)\n\[End OCR\]\*", text, flags=re.DOTALL
    )
    body = "\n\n".join(b.strip() for b in blocks if b.strip())
    if kept and body:
        return kept[0] + "\n\n" + body
    return body or text


def convert_pdf_pages(md, filename: str, pages: list[int], ocr_only: bool) -> str:
    """Converte un PDF una pagina alla volta e concatena il markdown."""
    import fitz  # PyMuPDF

    chunks: list[str] = []
    total = len(pages)
    with tempfile.TemporaryDirectory(prefix="mdocr_") as tmpdir:
        for i, n in enumerate(pages, 1):
            src = fitz.open(filename)
            single = fitz.open()
            single.insert_pdf(src, from_page=n - 1, to_page=n - 1)
            page_path = os.path.join(tmpdir, f"page_{n}.pdf")
            single.save(page_path)
            single.close()
            src.close()

            log(f"[pagina {i}/{total} — n.{n}] OCR in corso...")
            t0 = time.monotonic()
            result = md.convert(page_path)
            dt = time.monotonic() - t0
            text = result.markdown or ""
            text = fix_page_header(text, n)
            if ocr_only:
                text = keep_ocr_blocks_only(text)
            log(f"[pagina {i}/{total} — n.{n}] completata in {dt:.1f}s — {len(text)} caratteri")
            chunks.append(text)
            os.remove(page_path)

    return "\n\n".join(c for c in chunks if c.strip()).strip()


def main() -> int:
    parser = argparse.ArgumentParser(
        prog="markitdown-ocr",
        description=(
            "Converte documenti in Markdown usando MarkItDown con il plugin "
            "OCR (LLM vision). Default: Ollama locale via API nativa con "
            "thinking disabilitato. I PDF sono elaborati una pagina alla volta."
        ),
    )
    parser.add_argument("filename", help="File da convertire (PDF, DOCX, PPTX, XLSX)")
    parser.add_argument(
        "-o", "--output",
        help="File di output Markdown. Se omesso, scrive su stdout.",
    )
    parser.add_argument(
        "--pages",
        default=None,
        help="Pagine da elaborare (solo PDF): es. '1', '1-3', '1,4,7-9'. Default: tutte.",
    )
    parser.add_argument(
        "--model",
        default="qwen3.5:9b",
        help="Modello vision da usare (default: qwen3.5:9b).",
    )
    parser.add_argument(
        "--base-url",
        default="http://localhost:11434/v1",
        help="Endpoint (default: http://localhost:11434/v1).",
    )
    parser.add_argument(
        "--api-key",
        default="ollama",
        help="API key per --openai-compat (Ollama accetta qualsiasi valore).",
    )
    parser.add_argument(
        "--openai-compat",
        action="store_true",
        help=(
            "Usa l'endpoint OpenAI-compatibile (/v1/chat/completions) invece "
            "dell'API nativa Ollama. Necessario per endpoint esterni; con i "
            "modelli 'thinking' di Ollama NON usarlo (generazione infinita)."
        ),
    )
    parser.add_argument(
        "--think",
        action="store_true",
        help="Riattiva il thinking del modello (default: disabilitato, consigliato per OCR).",
    )
    parser.add_argument(
        "--prompt",
        default=None,
        help=(
            "Prompt OCR personalizzato. Se omesso, usa quello di default del "
            "plugin (inglese). Per documenti italiani/manoscritti conviene "
            "passare un prompt in italiano."
        ),
    )
    parser.add_argument(
        "--ocr-only",
        action="store_true",
        help=(
            "Tiene solo i blocchi OCR (ignora il testo embedded nel PDF). "
            "Consigliato per PDF interamente scansionati; NON usarlo per PDF "
            "misti testo+immagini."
        ),
    )
    parser.add_argument(
        "--timeout",
        type=float,
        default=900.0,
        help="Timeout HTTP in secondi per singola pagina (default: 900).",
    )
    args = parser.parse_args()

    if not os.path.isfile(args.filename):
        print(f"ERRORE: file non trovato: {args.filename}", file=sys.stderr)
        return 2

    try:
        md = build_markitdown(args)
    except ImportError as exc:
        print(f"ERRORE: dipendenza mancante ({exc}).", file=sys.stderr)
        return 2

    is_pdf = args.filename.lower().endswith(".pdf")

    try:
        if is_pdf:
            import fitz

            doc = fitz.open(args.filename)
            page_count = doc.page_count
            doc.close()

            if args.pages:
                try:
                    pages = parse_pages(args.pages, page_count)
                except ValueError as exc:
                    print(f"ERRORE: {exc}", file=sys.stderr)
                    return 2
            else:
                pages = list(range(1, page_count + 1))

            log(f"PDF: {page_count} pagine totali — elaboro: {pages}")
            markdown = convert_pdf_pages(md, args.filename, pages, args.ocr_only)
        else:
            if args.pages:
                log("Nota: --pages ignorato (non e' un PDF).")
            log("Conversione in corso...")
            t0 = time.monotonic()
            markdown = md.convert(args.filename).markdown or ""
            log(f"Completata in {time.monotonic() - t0:.1f}s")
    except Exception as exc:
        print(f"ERRORE durante la conversione: {exc}", file=sys.stderr)
        return 1

    if args.output:
        with open(args.output, "w", encoding="utf-8") as f:
            f.write(markdown)
        log(f"Output scritto in: {args.output}")
    else:
        sys.stdout.reconfigure(encoding="utf-8")
        print(markdown)

    return 0


if __name__ == "__main__":
    sys.exit(main())
