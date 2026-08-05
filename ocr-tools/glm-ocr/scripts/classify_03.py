"""Classificazione definitiva degli output 03 da JSONL raw (segnali forti).

Rileva degenerazioni anche parziali (testo pulito + coda a loop):
- cicli di righe esatti
- dominanza di una singola riga
- frammenti del prompt di trascrizione ripetuti nel testo
- fence ```markdown / triple backtick nel mezzo dell'output

Per gli output parziali tronca al primo marker di degrado (il prefisso è
contenuto reale). Riscrive il MD finale e aggiorna timings.json.
"""
import json
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "output" / "batch-2026-08-04" / "03-structured-word"
RAW = OUT / "03-structured-word-images-raw.jsonl"
MD = OUT / "03-structured-word-images-ocr.md"
TIMINGS = ROOT / "output" / "batch-2026-08-04" / "timings.json"

PROMPT_FRAGMENTS = [
    "Trascrivi fedelmente tutto il testo",
    "Restituisci SOLO il testo trascritto",
    "lingua originale, l'ordine di lettura",
    "senza commenti, senza descrizioni",
    "scrivi [illeggibile]",
    "Trascrivi il testo.",
]


def marker_positions(text: str):
    pos = []
    for frag in PROMPT_FRAGMENTS:
        i = text.find(frag)
        if i >= 0:
            pos.append(i)
    i = text.find("```markdown")
    if i >= 0:
        pos.append(i)
    fence = 0
    j = 0
    while True:
        j = text.find("```", j)
        if j < 0:
            break
        fence += 1
        j += 3
    if fence >= 4:
        pos.append(0)
    return pos


def find_cycle(lines):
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


def classify(text: str):
    """-> (stato, contenuto_finale, meta)"""
    pos = marker_positions(text)
    if pos:
        cut = min(pos)
        clean = text[:cut].strip()
        if len(clean) >= 4:
            return "loop-parziale", clean, ("marker", cut)
        return "loop", clean or text[:200], ("marker", cut)
    lines = [l.strip() for l in text.splitlines() if l.strip()]
    if not lines:
        return "ok", text, None
    cycle = find_cycle(lines)
    if cycle:
        c, k = cycle
        return "loop", "\n".join(lines[:c]), cycle
    counter = {}
    for l in lines:
        counter[l] = counter.get(l, 0) + 1
    top = max(counter.values())
    if top >= 4 and top / len(lines) > 0.5:
        return "loop", lines[0], (1, len(lines))
    return "ok", text, None


recs = [json.loads(l) for l in RAW.read_text(encoding="utf-8").splitlines()]
status = {}
parts = ["# OCR delle immagini estratte dal DOCX", ""]
counts = {"ok": 0, "loop": 0, "loop-parziale": 0}
for r in recs:
    name = r["image"]
    st, content, meta = classify(r["raw"])
    status[name] = st
    counts[st] += 1
    parts.append(f"### {name}  (stato: {st})")
    parts.append("```")
    if st == "loop":
        parts.append(
            f"[DEGENERAZIONE: loop di ripetizione (ciclo {meta}) — contenuto deduplicato]"
        )
        parts.append(content)
    elif st == "loop-parziale":
        parts.append(
            f"[DEGENERAZIONE PARZIALE (posizione {meta[1]}): coda a loop rimossa — "
            "resta il testo iniziale fedele]"
        )
        parts.append(content)
    else:
        parts.append(content if content.strip() else "[nessun testo rilevato]")
    parts.append("```")
    parts.append("")

MD.write_text("\n".join(parts), encoding="utf-8")

timings = json.loads(TIMINGS.read_text(encoding="utf-8"))
entry = timings["03-glm-images-ocr"]
for k in ("ok", "loop", "loop-parziale"):
    entry[k] = counts[k]
entry["status"] = status
TIMINGS.write_text(json.dumps(timings, indent=2, ensure_ascii=False), encoding="utf-8")
print(f"ok: {counts['ok']}, loop: {counts['loop']}, loop-parziale: {counts['loop-parziale']}")
