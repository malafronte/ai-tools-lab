#!/usr/bin/env python3
"""
Build a 16:9 PPTX from a deck of full-slide PNG screenshots.

Usage:
    python build-pptx.py <slides_dir> <output.pptx>

Each PNG (sorted by filename) becomes a full-bleed slide in the deck.
Approach identical to Marp's --pptx: the PPTX is a static snapshot of images.
Requires: python-pptx (vedi requirements.txt)
"""

import sys
from pathlib import Path

from pptx import Presentation
from pptx.util import Inches


def main() -> None:
    if len(sys.argv) != 3:
        print(__doc__)
        sys.exit(1)

    slides_dir = Path(sys.argv[1])
    output = Path(sys.argv[2])

    images = sorted(
        slides_dir.glob("*.png"), key=lambda p: int("".join(filter(str.isdigit, p.stem)) or 0)
    )
    if not images:
        print(f"Nessuna immagine .png in {slides_dir}")
        sys.exit(1)

    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    blank = prs.slide_layouts[6]

    for img in images:
        slide = prs.slides.add_slide(blank)
        slide.shapes.add_picture(str(img), 0, 0, width=prs.slide_width, height=prs.slide_height)

    prs.save(str(output))
    print(f"OK: {len(images)} slide -> {output}")


if __name__ == "__main__":
    main()
