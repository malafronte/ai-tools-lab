#!/usr/bin/env python3
"""retheme_excalidraw.py - Convert an Excalidraw diagram from one skill theme to another.

Reads a .excalidraw file produced with themed_excalidraw_diagram_skill and remaps
every color from a source theme palette to a target theme palette, preserving the
semantic meaning of each element: shapes keep their semantic slot (primary, start,
end, warning, ...), evidence panels stay evidence panels, text keeps its hierarchy
level (title / subtitle / body), dots stay markers and the canvas background is
remapped too. It is the programmatic counterpart of the "Theme" section of the
skill: use it to reuse a diagram under a different theme without redrawing it.

    uv run python references/retheme_excalidraw.py input.excalidraw --to light

Palettes below mirror references/color-palette.md - keep them in sync.

Known limitations (colors it cannot map are preserved and reported):
- Colors that belong to NO theme slot (e.g. a custom accent like catppuccin Teal
  #94e2d5) are left unchanged; pass --alias "color=slot" to map them.
- A colored panel is always treated as an evidence panel (dark in light/nord,
  crust/panel in catppuccin/dark): it keeps its border and white-ish text. If you
  want a panel styled differently (e.g. a light warning banner), edit the result.
"""

from __future__ import annotations

import argparse
import json
import sys

# ---------------------------------------------------------------------------
# Palettes (mirror references/color-palette.md)
# semantic: slot -> (fill, stroke); evidence: (bg, border, text)
# ---------------------------------------------------------------------------
PALETTES: dict[str, dict] = {
    "light": {
        "canvas": "#ffffff",
        "semantic": {
            "primary": ("#3b82f6", "#1e3a5f"),
            "secondary": ("#60a5fa", "#1e3a5f"),
            "tertiary": ("#93c5fd", "#1e3a5f"),
            "start": ("#fed7aa", "#c2410c"),
            "end": ("#a7f3d0", "#047857"),
            "warning": ("#fee2e2", "#dc2626"),
            "decision": ("#fef3c7", "#b45309"),
            "ai": ("#ddd6fe", "#6d28d9"),
            "inactive": ("#dbeafe", "#1e40af"),
            "error": ("#fecaca", "#b91c1c"),
        },
        "title": "#1e40af",
        "subtitle": "#2563eb",
        "body": "#475569",
        "inside_fill": "#ffffff",
        "evidence": ("#1e293b", "#1e293b", "#22c55e"),
        "structural": ("#1e3a5f", "#64748b"),
        "marker": "#3b82f6",
        "surface_tint": None,
    },
    "dark": {
        "canvas": "#1e1e1e",
        "semantic": {
            "primary": ("transparent", "#60a5fa"),
            "secondary": ("transparent", "#93c5fd"),
            "tertiary": ("transparent", "#bfdbfe"),
            "start": ("transparent", "#fb923c"),
            "end": ("transparent", "#34d399"),
            "warning": ("transparent", "#f87171"),
            "decision": ("transparent", "#fbbf24"),
            "ai": ("transparent", "#a78bfa"),
            "inactive": ("transparent", "#94a3b8"),
            "error": ("transparent", "#f87171"),
        },
        "title": "#ffffff",
        "subtitle": "#e2e8f0",
        "body": "#94a3b8",
        "inside_fill": "#ffffff",
        "evidence": ("#0f172a", "#64748b", "#4ade80"),
        "structural": ("#94a3b8", "#60a5fa"),
        "marker": "#60a5fa",
        "surface_tint": "#1e3a5f",
    },
    "catppuccin-mocha": {
        "canvas": "#1e1e2e",
        "semantic": {
            "primary": ("transparent", "#89b4fa"),
            "secondary": ("transparent", "#74c7ec"),
            "tertiary": ("transparent", "#89dceb"),
            "start": ("transparent", "#fab387"),
            "end": ("transparent", "#a6e3a1"),
            "warning": ("transparent", "#f38ba8"),
            "decision": ("transparent", "#f9e2af"),
            "ai": ("transparent", "#cba6f7"),
            "inactive": ("transparent", "#7f849c"),
            "error": ("transparent", "#f38ba8"),
        },
        "title": "#cdd6f4",
        "subtitle": "#bac2de",
        "body": "#a6adc8",
        "inside_fill": "#cdd6f4",
        "evidence": ("#11111b", "#9399b2", "#a6e3a1"),
        "structural": ("#a6adc8", "#89b4fa"),
        "marker": "#89b4fa",
        "surface_tint": "#313244",
    },
    "nord": {
        "canvas": "#2e3440",
        "semantic": {
            "primary": ("transparent", "#81a1c1"),
            "secondary": ("transparent", "#88c0d0"),
            "tertiary": ("transparent", "#8fbcbb"),
            "start": ("transparent", "#d08770"),
            "end": ("transparent", "#a3be8c"),
            "warning": ("transparent", "#bf616a"),
            "decision": ("transparent", "#ebcb8b"),
            "ai": ("transparent", "#b48ead"),
            "inactive": ("transparent", "#81a1c1"),
            "error": ("transparent", "#bf616a"),
        },
        "title": "#eceff4",
        "subtitle": "#e5e9f0",
        "body": "#d8dee9",
        "inside_fill": "#eceff4",
        "evidence": ("#3b4252", "#81a1c1", "#a3be8c"),
        "structural": ("#d8dee9", "#81a1c1"),
        "marker": "#81a1c1",
        "surface_tint": "#3b4252",
    },
}

VALID_THEMES = tuple(PALETTES.keys())

FILL_ORDER = [
    "start", "end", "warning", "decision", "ai", "error",
    "primary", "secondary", "tertiary", "inactive",
    "evidence_bg", "surface_tint", "marker",
    "title", "subtitle", "body",
]
STROKE_ORDER = [
    "start", "end", "warning", "decision", "ai", "error",
    "primary", "secondary", "tertiary", "inactive",
    "structural_a", "structural_b", "marker", "evidence_border",
    "evidence_text", "title", "subtitle", "body",
]


def build_index(pal: dict) -> dict:
    """color -> list of (kind, slot) for every color the palette declares."""
    idx: dict[str, list] = {}

    def add(color, kind, slot):
        if color and color != "transparent":
            idx.setdefault(color.lower(), []).append((kind, slot))

    add(pal["canvas"], "canvas", "canvas")
    for slot, (fill, stroke) in pal["semantic"].items():
        add(fill, "fill", slot)
        add(stroke, "stroke", slot)
    add(pal["title"], "text", "title")
    add(pal["subtitle"], "text", "subtitle")
    add(pal["body"], "text", "body")
    add(pal["inside_fill"], "text", "inside_fill")
    eb, ebd, etx = pal["evidence"]
    add(eb, "evidence_bg", "evidence_bg")
    add(ebd, "evidence_border", "evidence_border")
    add(etx, "evidence_text", "evidence_text")
    add(pal["structural"][0], "stroke", "structural_a")
    add(pal["structural"][1], "stroke", "structural_b")
    add(pal["marker"], "fill", "marker")
    add(pal["marker"], "stroke", "marker")
    add(pal["surface_tint"], "fill", "surface_tint")
    return idx


def resolve(idx: dict, color: str, role: str) -> str | None:
    """Return the slot a color belongs to in the source palette (or None)."""
    if not color or color == "transparent":
        return None
    entries = idx.get(color.lower())
    if not entries:
        return None
    order = FILL_ORDER if role == "fill" else STROKE_ORDER
    for slot in order:
        for _, s in entries:
            if s == slot:
                return slot
    return entries[0][1]


def luminance(hex_color: str) -> float:
    """Approximate perceived lightness in [0,1]. Transparent -> 1.0 (light)."""
    if not hex_color or hex_color == "transparent":
        return 1.0
    h = hex_color.lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    try:
        r, g, b = (int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
    except ValueError:
        return 1.0
    return 0.299 * r + 0.587 * g + 0.114 * b


def slot_fill(pal: dict, slot: str) -> str:
    if slot in pal["semantic"]:
        return pal["semantic"][slot][0]
    if slot == "evidence_bg":
        return pal["evidence"][0]
    if slot == "marker":
        return pal["marker"]
    if slot == "surface_tint":
        return pal["surface_tint"] or "transparent"
    return "transparent"


def slot_stroke(pal: dict, slot: str) -> str:
    if slot in pal["semantic"]:
        return pal["semantic"][slot][1]
    if slot == "structural_a":
        return pal["structural"][0]
    if slot == "structural_b":
        return pal["structural"][1]
    if slot == "marker":
        return pal["marker"]
    if slot == "evidence_border":
        return pal["evidence"][1]
    if slot == "evidence_text":
        return pal["evidence"][2]
    if slot == "canvas":
        return pal["canvas"]
    if slot in ("title", "subtitle", "body", "inside_fill"):
        return pal[slot]
    return None


def bbox(el) -> tuple:
    return (el["x"], el["y"], el["x"] + el["width"], el["y"] + el["height"])


def containers_of(doc) -> list:
    out = []
    for el in doc["elements"]:
        bg = el.get("backgroundColor")
        if el["type"] in ("rectangle", "ellipse") and bg and bg != "transparent":
            out.append(el)
    return out


def find_container(el, containers) -> dict | None:
    x0, y0, x1, y1 = bbox(el)
    best, best_area = None, None
    for c in containers:
        cx0, cy0, cx1, cy1 = bbox(c)
        if cx0 <= x0 and cy0 <= y0 and cx1 >= x1 and cy1 >= y1:
            area = (cx1 - cx0) * (cy1 - cy0)
            if best_area is None or area < best_area:
                best_area, best = area, c
    return best


def map_text(el, container, src, tgt, src_idx, aliases) -> str:
    color = el.get("strokeColor")
    if not color or color == "transparent":
        return color

    alias = aliases.get(color.lower())
    if alias:
        return alias[1](tgt)  # literal already resolved in parse_aliases

    if container:
        cbg = container.get("backgroundColor", "")
        if color.lower() == src["evidence"][2].lower():
            return tgt["evidence"][2]
        slot = resolve(src_idx, cbg, "fill")
        if slot == "evidence_bg":
            return tgt["inside_fill"]
        tgt_fill = slot_fill(tgt, slot) if slot else cbg
        if luminance(tgt_fill) < 0.5:
            return tgt["inside_fill"]
        if slot in tgt["semantic"]:
            return tgt["semantic"][slot][1]
        return tgt["body"]

    if color.lower() == src["title"].lower():
        return tgt["title"]
    if color.lower() == src["subtitle"].lower():
        return tgt["subtitle"]
    if color.lower() == src["body"].lower():
        return tgt["body"]
    slot = resolve(src_idx, color, "stroke")
    mapped = slot_stroke(tgt, slot) if slot else None
    return mapped if mapped else color


def map_shape(el, src, tgt, src_idx, aliases) -> tuple:
    bg, st = el.get("backgroundColor"), el.get("strokeColor")
    new_bg, new_st = bg, st

    alias = aliases.get((bg or "").lower()) if bg else None
    if alias:
        new_bg = alias[1](tgt)
    elif bg and bg != "transparent":
        slot = resolve(src_idx, bg, "fill")
        if slot is None:
            slot = resolve(src_idx, bg, "stroke")
        if slot == "surface_tint":
            if tgt.get("surface_tint"):
                new_bg = tgt["surface_tint"]
            else:
                sslot = resolve(src_idx, st, "stroke") if st else None
                new_bg = (tgt["semantic"][sslot][0]
                          if sslot in tgt["semantic"]
                          else tgt["semantic"]["primary"][0])
        elif slot in tgt["semantic"]:
            new_bg = tgt["semantic"][slot][0]
            if new_bg == "transparent" and tgt.get("surface_tint"):
                new_bg = tgt["surface_tint"]
        elif slot == "marker":
            new_bg = tgt["marker"]
        elif slot == "evidence_bg":
            new_bg = tgt["evidence"][0]
        else:
            new_bg = slot_fill(tgt, slot) if slot else bg

    alias = aliases.get((st or "").lower()) if st else None
    if alias:
        new_st = alias[1](tgt)
    elif st and st != "transparent":
        slot = resolve(src_idx, st, "stroke")
        mapped = slot_stroke(tgt, slot) if slot else None
        new_st = mapped if mapped else st

    is_dot = (el["type"] == "ellipse" and el["width"] <= 20 and el["height"] <= 20
              and bg and bg == st)
    if is_dot and (bg or "").lower() == src["marker"].lower():
        new_bg = new_st = tgt["marker"]

    return new_bg, new_st


def detect_source_theme(doc) -> str | None:
    bg = doc.get("appState", {}).get("viewBackgroundColor", "")
    if not bg:
        return None
    for name, pal in PALETTES.items():
        if pal["canvas"].lower() == bg.lower():
            return name
    return None


def parse_aliases(text: str):
    """'#94e2d5=secondary,#f00=#ff0000' -> {color: (slot, resolver)}."""
    out = {}
    for chunk in text.split(","):
        if "=" not in chunk:
            continue
        color, target = chunk.split("=", 1)
        color = color.strip().lower()
        if target.strip().startswith("#"):
            lit = target.strip().lower()
            out[color] = (lit, lambda tgt, lit=lit: lit)
        else:
            slot = target.strip()
            out[color] = (slot, lambda tgt, slot=slot: slot_stroke(tgt, slot))
    return out


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(
        description="Re-theme a themed_excalidraw_diagram_skill diagram to another theme.",
        epilog=f"Themes: {', '.join(VALID_THEMES)}",
    )
    ap.add_argument("input", help="Path to the source .excalidraw file")
    ap.add_argument("--to", required=True, choices=VALID_THEMES, help="Target theme")
    ap.add_argument("--from", dest="src_theme", choices=VALID_THEMES, help="Source theme (auto-detected from the canvas color if omitted)")
    ap.add_argument("--output", help="Output path (default: <input> with -<target>.excalidraw)")
    ap.add_argument("--alias", help="Extra color mappings: 'color=slot' or 'color=#hex', comma-separated")
    args = ap.parse_args(argv)

    src_name = args.src_theme
    doc = json.load(open(args.input, encoding="utf-8"))
    if src_name is None:
        src_name = detect_source_theme(doc)
        if src_name is None:
            print(f"error: cannot auto-detect source theme; pass --from", file=sys.stderr)
            return 2
    if src_name == args.to:
        print(f"warning: source and target themes are both '{args.to}' (no-op)")
    src, tgt = PALETTES[src_name], PALETTES[args.to]
    src_idx = build_index(src)
    aliases = parse_aliases(args.alias) if args.alias else {}

    containers = containers_of(doc)
    unmapped = set()

    for el in doc["elements"]:
        etype = el["type"]
        if etype == "text":
            cont = find_container(el, containers)
            el["strokeColor"] = map_text(el, cont, src, tgt, src_idx, aliases)
        else:
            container = find_container(el, containers)
            evidence_panel = False
            if container:
                cbg = container.get("backgroundColor", "")
                evidence_panel = resolve(src_idx, cbg, "fill") == "evidence_bg"
            if etype in ("line", "arrow") and evidence_panel:
                el["strokeColor"] = tgt["inside_fill"]
            else:
                for col in (el.get("backgroundColor"), el.get("strokeColor")):
                    if col and col != "transparent" \
                            and col.lower() not in aliases \
                            and resolve(src_idx, col, "fill") is None \
                            and resolve(src_idx, col, "stroke") is None \
                            and col.lower() != src["canvas"].lower():
                        unmapped.add(col)
                new_bg, new_st = map_shape(el, src, tgt, src_idx, aliases)
                el["backgroundColor"] = new_bg
                el["strokeColor"] = new_st

    doc["appState"]["viewBackgroundColor"] = tgt["canvas"]

    out = args.output
    if not out:
        base = args.input
        if base.lower().endswith(".excalidraw"):
            base = base[:-len(".excalidraw")]
        out = f"{base}-{args.to}.excalidraw"
    with open(out, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=2)

    print(f"Converted {args.input} ({src_name}) -> {out} ({args.to})")
    if unmapped:
        print("warning: preserved colors not in any source-theme slot:",
              ", ".join(sorted(unmapped)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
