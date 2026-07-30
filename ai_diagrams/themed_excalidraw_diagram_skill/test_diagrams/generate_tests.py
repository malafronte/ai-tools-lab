"""Genera 4 varianti dello stesso diagramma Excalidraw ("Come funziona la skill")
con 4 temi: light, dark, catppuccin (mocha), nord.

Il diagramma e i suoi elementi sono definiti UNA volta con ruoli colore astratti
(es. "title", "primary", "evidence_bg"); ogni tema risolve i ruoli nei propri hex.
Così le 4 varianti sono strutturalmente identiche e coerenti tra loro.

Palette prese da references/color-palette.md (verificate WCAG: stroke >=3:1, testo >=4.5:1).

Uso:
    python generate_tests.py
produce i 4 file skill_overview_<tema>.excalidraw nella stessa cartella.
"""
from __future__ import annotations
import json
from pathlib import Path

# ----------------------------------------------------------------------------
# PALETTE (verificate WCAG, identiche a references/color-palette.md)
# ----------------------------------------------------------------------------
PALETTES = {
    "light": {
        "canvas": "#ffffff",
        "strokes": {"primary": "#1e3a5f", "secondary": "#1e3a5f", "tertiary": "#1e3a5f",
                    "start": "#c2410c", "end": "#047857", "warning": "#dc2626",
                    "decision": "#b45309", "ai": "#6d28d9", "inactive": "#1e40af", "error": "#b91c1c"},
        "text": {"title": "#1e40af", "subtitle": "#2563eb", "body": "#475569", "white": "#ffffff"},
        "evidence": {"bg": "#1e293b", "border": "#1e293b", "text": "#22c55e"},
    },
    "dark": {
        "canvas": "#1e1e1e",
        "strokes": {"primary": "#60a5fa", "secondary": "#93c5fd", "tertiary": "#bfdbfe",
                    "start": "#fb923c", "end": "#34d399", "warning": "#f87171",
                    "decision": "#fbbf24", "ai": "#a78bfa", "inactive": "#94a3b8", "error": "#f87171"},
        "text": {"title": "#ffffff", "subtitle": "#e2e8f0", "body": "#94a3b8", "white": "#ffffff"},
        "evidence": {"bg": "#0f172a", "border": "#64748b", "text": "#4ade80"},
    },
    "catppuccin": {
        "canvas": "#1e1e2e",
        "strokes": {"primary": "#89b4fa", "secondary": "#74c7ec", "tertiary": "#89dceb",
                    "start": "#fab387", "end": "#a6e3a1", "warning": "#f38ba8",
                    "decision": "#f9e2af", "ai": "#cba6f7", "inactive": "#7f849c", "error": "#f38ba8"},
        "text": {"title": "#cdd6f4", "subtitle": "#bac2de", "body": "#a6adc8", "white": "#cdd6f4"},
        "evidence": {"bg": "#11111b", "border": "#9399b2", "text": "#a6e3a1"},
    },
    "nord": {
        "canvas": "#2e3440",
        "strokes": {"primary": "#81a1c1", "secondary": "#88c0d0", "tertiary": "#8fbcbb",
                    "start": "#d08770", "end": "#a3be8c", "warning": "#bf616a",
                    "decision": "#ebcb8b", "ai": "#b48ead", "inactive": "#81a1c1", "error": "#bf616a"},
        "text": {"title": "#eceff4", "subtitle": "#e5e9f0", "body": "#d8dee9", "white": "#eceff4"},
        "evidence": {"bg": "#3b4252", "border": "#81a1c1", "text": "#a3be8c"},
    },
}
# Nei temi dark i fill sono transparent di default (look pulito). Per il tema light
# i fill dei box si prendono da un dizionario separato (i fill chiari originali).
LIGHT_FILLS = {"primary": "#3b82f6", "secondary": "#60a5fa", "tertiary": "#93c5fd",
               "start": "#fed7aa", "end": "#a7f3d0", "warning": "#fee2e2",
               "decision": "#fef3c7", "ai": "#ddd6fe", "inactive": "#dbeafe", "error": "#fecaca"}

FILE_SUFFIX = {"light": "light", "dark": "dark", "catppuccin": "catppuccin", "nord": "nord"}

# ----------------------------------------------------------------------------
# Risoluzione ruolo -> hex
# ----------------------------------------------------------------------------
def resolve(palette: dict, value: str) -> str:
    if value == "transparent" or value.startswith("#"):
        return value
    if value == "canvas":
        return palette["canvas"]
    if value.startswith("evidence_"):
        return palette["evidence"][value.split("_", 1)[1]]
    if value in palette["strokes"]:
        return palette["strokes"][value]
    if value in palette["text"]:
        return palette["text"][value]
    if value in palette["evidence"]:
        return palette["evidence"][value]
    if value == "white":
        return palette["text"]["white"]
    raise ValueError(f"ruolo colore sconosciuto: {value}")

def fill_for(theme: str, role: str) -> str:
    # dark themes -> transparent; light -> fill chiaro corrispondente
    if theme == "light":
        return LIGHT_FILLS.get(role, "transparent")
    return "transparent"

# ----------------------------------------------------------------------------
# Helper elementi (con ruoli colore, risolti dopo)
# ----------------------------------------------------------------------------
_seed = [1000]
def nxt():
    _seed[0] += 7
    return _seed[0]

def _base(**kw):
    d = {"angle": 0, "backgroundColor": "transparent", "fillStyle": "solid",
         "strokeWidth": 1, "strokeStyle": "solid", "roughness": 0, "opacity": 100,
         "groupIds": [], "frameId": None, "roundness": None,
         "seed": nxt(), "version": 1, "versionNonce": 1, "isDeleted": False,
         "boundElements": None, "updated": 1, "link": None, "locked": False}
    d.update(kw)
    return d

def text(eid, x, y, w, h, txt, color_role, size=16, family=3, align="left", valign="top", container=None):
    return _base(id=eid, type="text", x=x, y=y, width=w, height=h,
                 strokeColor=color_role, x_text=txt, fontSize=size, fontFamily=family,
                 textAlign=align, verticalAlign=valign, containerId=container,
                 originalText=txt, lineHeight=1.25)

def rect(eid, x, y, w, h, stroke_role, fill_role="transparent", sw=2, round=True):
    return _base(id=eid, type="rectangle", x=x, y=y, width=w, height=h,
                 strokeColor=stroke_role, backgroundColor=fill_role, strokeWidth=sw,
                 roundness={"type": 3} if round else None)

def ellipse(eid, x, y, w, h, stroke_role, fill_role="transparent", sw=2):
    return _base(id=eid, type="ellipse", x=x, y=y, width=w, height=h,
                 strokeColor=stroke_role, backgroundColor=fill_role, strokeWidth=sw)

def arrow(eid, x, y, points, stroke_role, sw=2):
    return _base(id=eid, type="arrow", x=x, y=y,
                 width=max(abs(p[0]) for p in points), height=max(abs(p[1]) for p in points),
                 strokeColor=stroke_role, strokeWidth=sw, roundness={"type": 2},
                 startBinding=None, endBinding=None, lastCommittedPoint=None,
                 startArrowhead=None, endArrowhead="arrow", points=points)

def line(eid, x, y, points, stroke_role, sw=2):
    return _base(id=eid, type="line", x=x, y=y,
                 width=max(abs(p[0]) for p in points), height=max(abs(p[1]) for p in points),
                 strokeColor=stroke_role, strokeWidth=sw, roundness={"type": 2},
                 startBinding=None, endBinding=None, lastCommittedPoint=None,
                 startArrowhead=None, endArrowhead=None, points=points)

# Post-produzione: rename x_text -> text e resolve colori
def finalize(el: dict, palette: dict, theme: str) -> dict:
    out = dict(el)
    if "x_text" in out:
        out["text"] = out.pop("x_text")
    out["strokeColor"] = resolve(palette, out["strokeColor"])
    # backgroundColor: se è un ruolo, in dark diventa transparent (eccetto evidence)
    bg = out["backgroundColor"]
    if bg in ("transparent",) or bg.startswith("#"):
        out["backgroundColor"] = bg
    elif bg == "evidence_bg":
        out["backgroundColor"] = palette["evidence"]["bg"]
    elif bg == "canvas":
        out["backgroundColor"] = "transparent"
    else:
        # ruolo shape -> fill del tema
        out["backgroundColor"] = fill_for(theme, bg)
    return out

# ----------------------------------------------------------------------------
# DIAGRAMMA: "Come funziona la skill Excalidraw Diagram"
# Spiega visivamente SKILL.md: filosofia, workflow, pattern, multi-zoom.
# ----------------------------------------------------------------------------
def build_diagram() -> list[dict]:
    E = []

    # ===== TITOLO =====
    E.append(text("title1", 430, 25, 600, 36, "Excalidraw Diagram Skill", "title", size=30))
    E.append(text("title2", 430, 66, 600, 22, "Metodologia, workflow e pattern visivi", "subtitle", size=15))

    # ===== ZONA A — FILOSOFIA (sinistra) =====
    E.append(text("h_filos", 40, 115, 200, 22, "1 · Filosofia", "subtitle", size=18))
    # box centrale ARGUE
    E.append(rect("argue_box", 60, 150, 380, 80, "ai", fill_role="ai", sw=3))
    E.append(text("argue_t1", 80, 162, 200, 32, "ARGUE,", "white", size=28))
    E.append(text("argue_t2", 80, 196, 300, 24, "not DISPLAY", "white", size=20))
    E.append(text("argue_sub", 60, 240, 380, 18, "Ogni forma rispecchia il concetto, niente griglie uniformi", "body", size=13))
    E.append(text("iso", 60, 268, 360, 18, "• Isomorphism Test: senza testo, la struttura comunica?", "body", size=13))
    E.append(text("edu", 60, 290, 360, 18, "• Education Test: se ne impara qualcosa di concreto?", "body", size=13))
    # confronto DISPLAY vs ARGUE
    E.append(rect("disp_box", 60, 322, 150, 40, "inactive", fill_role="inactive", sw=1))
    E.append(text("disp_t", 90, 333, 100, 20, "DISPLAY", "body", size=14, align="center"))
    E.append(rect("argue2_box", 230, 322, 150, 40, "end", fill_role="end", sw=2))
    E.append(text("argue2_t", 260, 333, 100, 20, "ARGUE", "white", size=14, align="center"))

    # ===== Multi-Zoom (sotto filosofia) =====
    E.append(text("h_zoom", 40, 390, 200, 22, "2 · Multi-Zoom", "subtitle", size=18))
    E.append(rect("z1", 60, 425, 110, 55, "tertiary", fill_role="tertiary", sw=2))
    E.append(text("z1t", 75, 437, 80, 40, "L1\nSummary\nflow", "white", size=12, align="center"))
    E.append(rect("z2", 195, 425, 110, 55, "secondary", fill_role="secondary", sw=2))
    E.append(text("z2t", 210, 437, 80, 40, "L2\nSection\nboundaries", "white", size=12, align="center"))
    E.append(rect("z3", 330, 425, 110, 55, "primary", fill_role="primary", sw=2))
    E.append(text("z3t", 345, 437, 80, 40, "L3\nDetail +\nevidence", "white", size=12, align="center"))
    E.append(arrow("zarr1", 170, 452, [[0, 0], [25, 0]], "body", sw=1))
    E.append(arrow("zarr2", 305, 452, [[0, 0], [25, 0]], "body", sw=1))

    # ===== ZONA B — WORKFLOW (centro) =====
    E.append(text("h_flow", 510, 115, 200, 22, "3 · Workflow", "subtitle", size=18))
    steps = [
        ("s1", 530, 150, "1 · Understand", "primary"),
        ("s2", 530, 225, "2 · Map to patterns", "secondary"),
        ("s3", 530, 300, "3 · Generate JSON", "decision"),
        ("s4", 530, 375, "4 · Render & Validate", "warning"),
    ]
    for sid, sx, sy, label, role in steps:
        E.append(rect(sid, sx, sy, 200, 55, role, fill_role=role, sw=2))
        E.append(text(sid + "t", sx + 10, sy + 16, 180, 24, label, "white", size=15))
    # frecce verticali tra step
    E.append(arrow("fa1", 630, 205, [[0, 0], [0, 20]], "body", sw=1))
    E.append(arrow("fa2", 630, 280, [[0, 0], [0, 20]], "body", sw=1))
    E.append(arrow("fa3", 630, 355, [[0, 0], [0, 20]], "body", sw=1))
    # LOOP: da s4 (Render) torna a s3 (Generate) — cycle
    E.append(arrow("loop", 730, 402, [[0, 0], [60, 0], [60, -100], [0, -100], [-5, 0]], "warning", sw=2))
    E.append(text("loop_t", 750, 348, 120, 18, "loop: fix & retry", "warning", size=12))
    # uscita (done)
    E.append(rect("s5", 530, 450, 200, 45, "end", fill_role="end", sw=2))
    E.append(text("s5t", 555, 461, 150, 24, "✓ diagramma consegnato", "white", size=14))
    E.append(arrow("fa4", 630, 430, [[0, 0], [0, 20]], "body", sw=1))

    # ===== ZONA C — PATTERN LIBRARY (destra) =====
    E.append(text("h_pat", 890, 115, 250, 22, "4 · Visual Patterns", "subtitle", size=18))

    # Fan-Out (centro -> 3 frecce)
    E.append(text("p_fan", 900, 150, 120, 18, "Fan-Out", "body", size=13))
    E.append(ellipse("fan_c", 950, 185, 16, 16, "ai", fill_role="ai", sw=2))
    E.append(arrow("fan_a1", 966, 193, [[0, 0], [40, -20]], "ai", sw=1))
    E.append(arrow("fan_a2", 966, 193, [[0, 0], [40, 0]], "ai", sw=1))
    E.append(arrow("fan_a3", 966, 193, [[0, 0], [40, 20]], "ai", sw=1))
    E.append(ellipse("fan_d1", 1006, 173, 8, 8, "ai", sw=1))
    E.append(ellipse("fan_d2", 1006, 193, 8, 8, "ai", sw=1))
    E.append(ellipse("fan_d3", 1006, 213, 8, 8, "ai", sw=1))

    # Convergence (3 -> 1)
    E.append(text("p_conv", 1100, 150, 120, 18, "Convergence", "body", size=13))
    E.append(ellipse("conv_d1", 1120, 173, 8, 8, "end", sw=1))
    E.append(ellipse("conv_d2", 1120, 193, 8, 8, "end", sw=1))
    E.append(ellipse("conv_d3", 1120, 213, 8, 8, "end", sw=1))
    E.append(arrow("conv_a1", 1128, 177, [[0, 0], [40, 16]], "end", sw=1))
    E.append(arrow("conv_a2", 1128, 197, [[0, 0], [40, -4]], "end", sw=1))
    E.append(arrow("conv_a3", 1128, 217, [[0, 0], [40, -24]], "end", sw=1))
    E.append(ellipse("conv_c", 1168, 185, 16, 16, "end", fill_role="end", sw=2))

    # Tree (linee + text gerarchia)
    E.append(text("p_tree", 900, 250, 120, 18, "Tree (lines)", "body", size=13))
    E.append(line("tree_trunk", 950, 290, [[0, 0], [0, 40]], "tertiary", sw=2))
    E.append(line("tree_b1", 950, 300, [[0, 0], [-40, 0]], "tertiary", sw=1))
    E.append(line("tree_b2", 950, 300, [[0, 0], [40, 0]], "tertiary", sw=1))
    E.append(text("tree_n", 935, 270, 30, 18, "●", "tertiary", size=14, align="center"))
    E.append(text("tree_l1", 890, 320, 40, 18, "leaf", "body", size=11))
    E.append(text("tree_l2", 980, 320, 40, 18, "leaf", "body", size=11))

    # Timeline (linea + dots + label)
    E.append(text("p_time", 1100, 250, 120, 18, "Timeline", "body", size=13))
    E.append(line("tl_line", 1115, 305, [[0, 0], [110, 0]], "secondary", sw=2))
    E.append(ellipse("tl_d1", 1119, 301, 8, 8, "secondary", sw=1))
    E.append(ellipse("tl_d2", 1166, 301, 8, 8, "secondary", sw=1))
    E.append(ellipse("tl_d3", 1213, 301, 8, 8, "secondary", sw=1))
    E.append(text("tl_t1", 1105, 315, 40, 16, "t1", "body", size=11, align="center"))
    E.append(text("tl_t2", 1152, 315, 40, 16, "t2", "body", size=11, align="center"))
    E.append(text("tl_t3", 1199, 315, 40, 16, "t3", "body", size=11, align="center"))

    # ===== EVIDENCE ARTIFACT (pannello in basso, esempio concreto) =====
    E.append(text("h_ev", 40, 520, 300, 22, "5 · Evidence artifact (esempio)", "subtitle", size=18))
    E.append(rect("ev_panel", 40, 555, 1240, 90, "evidence_border", fill_role="evidence_bg", sw=1))
    E.append(text("ev_code", 60, 575, 1200, 50,
                  'def render(diagram):\n    svg = export_to_svg(diagram)   # Playwright + Chromium headless',
                  "evidence_text", size=15, family=1))
    E.append(text("ev_note", 60, 625, 1200, 16,
                  "Snippet reali nei diagrammi tecnici → valore didattico, non solo etichette",
                  "body", size=12))

    return E

# ----------------------------------------------------------------------------
# Generazione file
# ----------------------------------------------------------------------------
def main():
    out_dir = Path(__file__).parent
    elements = build_diagram()
    print(f"Diagramma: {len(elements)} elementi definiti con ruoli colore\n")
    for theme, palette in PALETTES.items():
        resolved = [finalize(dict(e), palette, theme) for e in elements]
        doc = {
            "type": "excalidraw", "version": 2, "source": "https://excalidraw.com",
            "elements": resolved,
            "appState": {"viewBackgroundColor": palette["canvas"], "gridSize": None},
            "files": {},
        }
        fname = f"skill_overview_{FILE_SUFFIX[theme]}.excalidraw"
        path = out_dir / fname
        path.write_text(json.dumps(doc, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"  [{theme:<11}] canvas={palette['canvas']}  -> {fname}  ({path.stat().st_size//1024} KB)")

if __name__ == "__main__":
    main()
