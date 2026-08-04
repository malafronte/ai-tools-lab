#!/usr/bin/env python3
"""library.py - Search, download and merge Excalidraw community libraries.

Integrates libraries.excalidraw.com (github.com/excalidraw/excalidraw-libraries,
MIT) with the themed_excalidraw_diagram_skill workflow:

    uv run python references/library.py search "network topology"
    uv run python references/library.py fetch --source dwelle/network-topology-icons.excalidrawlib
    uv run python references/library.py merge --input diagram.excalidraw \\
        --library libraries/network-topology-icons.excalidrawlib \\
        --items 0,2 --at 100,100 --theme light --alias "#000000=primary"

Why merge instead of libraryItems: the renderer uses exportToSvg(), which only
renders 'elements' + 'files' and ignores libraryItems. Library items must be
flattened into 'elements' (this script re-ids them to avoid collisions and can
re-map their colors to a skill theme via --alias).

Caveats:
- The public catalog is IT/architecture/math/charts-heavy: there is no weather or
  nature library. When no library matches the diagram topic, draw the symbols by
  hand (roughness 0, theme colors) instead.
- Image-based items (type "image" + fileId) need the binary in the diagram's
  "files"; most community libraries are vector-only. A warning is printed when an
  item references files that are not available.
- Library colors are NOT theme slots: use --alias to map them to the target
  theme, or keep them as-is (logos usually keep their brand colors).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import urllib.request
from pathlib import Path

from retheme_excalidraw import PALETTES, slot_fill, slot_stroke

CATALOG_URL = "https://raw.githubusercontent.com/excalidraw/excalidraw-libraries/main/libraries.json"
LIB_BASE_URL = "https://raw.githubusercontent.com/excalidraw/excalidraw-libraries/main/libraries"


def cache_dir() -> Path:
    return Path(__file__).resolve().parent / "libraries"


# ---------------------------------------------------------------------------
# Catalog
# ---------------------------------------------------------------------------
def catalog_path() -> Path:
    return cache_dir() / "catalog.json"


def load_catalog(force: bool = False) -> list:
    cache_dir().mkdir(parents=True, exist_ok=True)
    if not force and catalog_path().exists():
        return json.loads(catalog_path().read_text(encoding="utf-8"))
    with urllib.request.urlopen(CATALOG_URL, timeout=30) as r:
        data = json.loads(r.read().decode("utf-8"))
    catalog_path().write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    return data


def cmd_search(args) -> int:
    catalog = load_catalog(args.refresh)
    tokens = [t.lower() for t in re.findall(r"[a-z0-9]+", args.query)]
    scored = []
    for entry in catalog:
        hay = " ".join([
            entry.get("name", ""),
            entry.get("description", ""),
            " ".join(entry.get("itemNames", []) or []),
        ]).lower()
        score = sum(1 for t in tokens if t in hay)
        if entry.get("name"):
            for t in tokens:
                if t in entry["name"].lower():
                    score += 2
        if score:
            scored.append((score, entry))
    scored.sort(key=lambda x: (-x[0], x[1]["name"].lower()))
    if not scored:
        print(f"No library matched '{args.query}' in the catalog "
              f"({len(catalog)} entries). The catalog is IT/architecture/"
              "math/charts focused - consider drawing the symbols by hand.")
        return 1
    print(f"{len(scored)} match(es) for '{args.query}' (top {args.top}):\n")
    for score, e in scored[:args.top]:
        names = ", ".join(e.get("itemNames", []) or [])[:160]
        eid = e.get("id") or "-"
        print(f"  {score:3d}  {e.get('name','(senza nome)')}  [id {eid}]")
        print(f"        {e.get('description','')[:140]}")
        if names:
            print(f"        items: {names}")
        print(f"        source: {e.get('source')}")
    return 0


# ---------------------------------------------------------------------------
# Fetch
# ---------------------------------------------------------------------------
def lib_url(source: str) -> str:
    return f"{LIB_BASE_URL}/{source.lstrip('/')}"


def resolve_source(catalog, entry_id: str | None, source: str | None) -> str | None:
    if source:
        return source
    if entry_id:
        for e in catalog:
            if e.get("id") == entry_id:
                return e.get("source")
        print(f"error: no library with id '{entry_id}' in the catalog "
              f"(refresh it with --refresh if it is new)", file=sys.stderr)
        return None
    return None


def cmd_fetch(args) -> int:
    cache_dir().mkdir(parents=True, exist_ok=True)
    catalog = load_catalog(args.refresh)
    source = resolve_source(catalog, args.id, args.source)
    if not source:
        print("error: pass --source <author/name.excalidrawlib> or --id <catalog-id>", file=sys.stderr)
        return 2
    dest = cache_dir() / source.split("/")[-1]
    if dest.exists() and not args.force:
        print(dest)
        print(f"(already cached; use --force to re-download from {lib_url(source)})")
        return 0
    with urllib.request.urlopen(lib_url(source), timeout=60) as r:
        dest.write_bytes(r.read())
    print(dest)
    return 0


# ---------------------------------------------------------------------------
# Merge
# ---------------------------------------------------------------------------
def _item_lists(lib: dict):
    """Normalize items to (list-of-elements, names) for both library formats:
    old v1 ('library' = list of element-arrays) and new v2 ('libraryItems' =
    list of {"elements": [...], "name": ...})."""
    raw = lib.get("libraryItems") or lib.get("library") or []
    top_names = lib.get("itemNames") or []
    items, names = [], []
    for i, it in enumerate(raw):
        if isinstance(it, dict) and isinstance(it.get("elements"), list):
            items.append(it["elements"])
            names.append(it.get("name") or (top_names[i] if i < len(top_names) else f"item{i}"))
        elif isinstance(it, list):
            items.append(it)
            names.append(top_names[i] if i < len(top_names) else f"item{i}")
    return items, names


def _normalize_colors(elements: list) -> None:
    """Fix malformed colors found in some community libraries."""
    for el in elements:
        for key in ("strokeColor", "backgroundColor"):
            col = el.get(key)
            if not col:
                continue
            if isinstance(col, str) and re.fullmatch(r"#[0-9a-fA-F]{4}", col) and col[-1] == "0":
                el[key] = "transparent"


def _select_items(items: list, names: list, selection: list[str]) -> list:
    out = []
    for sel in selection:
        if sel == "all":
            return list(range(len(items)))
        if sel.isdigit():
            idx = int(sel)
            if idx < 0 or idx >= len(items):
                print(f"error: item index {idx} out of range (0-{len(items)-1})", file=sys.stderr)
                return None
            out.append(idx)
        else:
            if sel not in names:
                print(f"error: item name '{sel}' not found. Available: {names or '(no names in file)'}", file=sys.stderr)
                return None
            out.append(names.index(sel))
    return sorted(set(out))


def _remap_ids(elements: list, prefix: str) -> None:
    mapping = {}
    for el in elements:
        old = el.get("id")
        if old:
            mapping[old] = f"{prefix}{old}"

    def remap_ref(ref):
        if ref and ref.get("elementId") in mapping:
            ref = dict(ref)
            ref["elementId"] = mapping[ref["elementId"]]
        return ref

    for el in elements:
        if el.get("id") in mapping:
            el["id"] = mapping[el["id"]]
        el["groupIds"] = [mapping.get(g, g) for g in el.get("groupIds", [])]
        if el.get("containerId") in mapping:
            el["containerId"] = mapping[el["containerId"]]
        if el.get("boundElements"):
            el["boundElements"] = [
                {**b, "id": mapping.get(b.get("id"), b.get("id"))}
                if b.get("id") in mapping else b
                for b in el["boundElements"]
            ]
        if el.get("boundElementIds"):
            el["boundElementIds"] = [mapping.get(b, b) for b in el["boundElementIds"]]
        for key in ("startBinding", "endBinding"):
            if el.get(key):
                el[key] = remap_ref(el[key])


def _bbox(elements: list):
    min_x = min_y = float("inf")
    max_x = max_y = float("-inf")
    for el in elements:
        x, y = el.get("x", 0), el.get("y", 0)
        if el.get("type") in ("arrow", "line") and el.get("points"):
            pts = el["points"]
            xs = [x + p[0] for p in pts]
            ys = [y + p[1] for p in pts]
            min_x, max_x = min(min_x, min(xs)), max(max_x, max(xs))
            min_y, max_y = min(min_y, min(ys)), max(max_y, max(ys))
        else:
            w, h = el.get("width", 0), el.get("height", 0)
            min_x, max_x = min(min_x, x), max(max_x, x + abs(w))
            min_y, max_y = min(min_y, y), max(max_y, y + abs(h))
    return min_x, min_y, max_x, max_y


def _alias_map(aliases: str | None):
    out = {}
    if not aliases:
        return out
    for chunk in aliases.split(","):
        if "=" not in chunk:
            continue
        color, target = chunk.split("=", 1)
        out[color.strip().lower()] = (target.strip().lower(), target.strip().startswith("#"))
    return out


def _apply_aliases(el, aliases: dict, theme: str) -> None:
    for key, role in (("strokeColor", "stroke"), ("backgroundColor", "fill")):
        col = el.get(key)
        if not col or col == "transparent":
            continue
        entry = aliases.get(col.lower())
        if not entry:
            continue
        target, is_hex = entry
        if is_hex:
            el[key] = "#" + target.lstrip("#")
        else:
            el[key] = (slot_fill(PALETTES[theme], target) if role == "fill"
                       else slot_stroke(PALETTES[theme], target))


def cmd_merge(args) -> int:
    diagram = json.loads(Path(args.input).read_text(encoding="utf-8"))
    lib = json.loads(Path(args.library).read_text(encoding="utf-8"))
    items, names = _item_lists(lib)
    if not items:
        print(f"error: no library items found in {args.library}", file=sys.stderr)
        return 2
    selected = _select_items(items, names, ",".join(args.items).split(","))
    if selected is None:
        return 2
    aliases = _alias_map(args.alias)
    if args.theme and args.theme not in PALETTES:
        print(f"error: unknown theme '{args.theme}'. Valid: {', '.join(PALETTES)}", file=sys.stderr)
        return 2

    for i in selected:
        item = items[i]
        if not item:
            continue
        _normalize_colors(item)
        min_x, min_y, _, _ = _bbox(item)
        dx, dy = args.at[0] - min_x, args.at[1] - min_y
        merged = []
        for el in item:
            el = dict(el)
            el["x"] = el.get("x", 0) + dx
            el["y"] = el.get("y", 0) + dy
            if args.theme:
                _apply_aliases(el, aliases, args.theme)
            merged.append(el)
        _remap_ids(merged, f"lib{i}_")
        diagram.setdefault("elements", []).extend(merged)
        # warn about image-based items whose binary data is not available
        for el in merged:
            if el.get("type") == "image":
                fid = el.get("fileId")
                if not fid or fid not in (diagram.get("files") or {}):
                    print(f"warning: item {i} uses image file '{fid}' which is not in the "
                          "diagram 'files'; it will not render. Image data must be added manually.")

    out = Path(args.output) if args.output else Path(args.input).with_name(
        f"{Path(args.input).stem}_merged.excalidraw")
    out.write_text(json.dumps(diagram, ensure_ascii=False, indent=2), encoding="utf-8")
    print(out)
    return 0


# ---------------------------------------------------------------------------
def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    sub = ap.add_subparsers(dest="command", required=True)

    p_s = sub.add_parser("search", help="Search the community library catalog")
    p_s.add_argument("query", help="Topic keywords, e.g. 'network topology'")
    p_s.add_argument("--top", type=int, default=8, help="Max results (default 8)")
    p_s.add_argument("--refresh", action="store_true", help="Re-download the catalog")
    p_s.set_defaults(func=cmd_search)

    p_f = sub.add_parser("fetch", help="Download a .excalidrawlib into the cache")
    p_f.add_argument("--source", help="Catalog 'source', e.g. 'author/name.excalidrawlib'")
    p_f.add_argument("--id", help="Catalog id (resolved to source)")
    p_f.add_argument("--force", action="store_true", help="Re-download even if cached")
    p_f.add_argument("--refresh", action="store_true", help="Refresh the catalog first")
    p_f.set_defaults(func=cmd_fetch)

    p_m = sub.add_parser("merge", help="Flatten library items into an .excalidraw file")
    p_m.add_argument("--input", required=True, help="Source .excalidraw diagram")
    p_m.add_argument("--library", required=True, help="Path to a .excalidrawlib file")
    p_m.add_argument("--items", required=True, nargs="+",
                     help="Item indexes or names, comma-separated (or 'all'); e.g. --items 9,8")
    p_m.add_argument("--at", nargs=2, type=float, required=True,
                     help="Placement X Y (top-left of the item bounding box)")
    p_m.add_argument("--theme", choices=list(PALETTES), help="Re-map colors to a skill theme")
    p_m.add_argument("--alias", help="Color mappings 'color=slot' or 'color=#hex', comma-separated")
    p_m.add_argument("--output", help="Output path (default: <input>_merged.excalidraw)")
    p_m.set_defaults(func=cmd_merge)

    args = ap.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
