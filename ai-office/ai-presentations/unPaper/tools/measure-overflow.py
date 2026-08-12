"""Misura l'overflow di ogni slide di un deck unPaper.

Esegue la pagina con gli script DISABILITATI (condizione del convertitore:
l'autofit non vale) e confronta il fondo del contenuto (.fit-i) con il fondo
dell'area utile (.fit). Un valore positivo = il contenuto invade il footer.

Uso:
    python measure-overflow.py <deck.html> [--browser msedge]

Richiede: playwright (venv) + un Chromium/Edge locale.
Esempio con il venv della skill excalimate-narrated-video:
    .venv\\Scripts\\python.exe measure-overflow.py deck.html
"""
import argparse
import sys

from playwright.sync_api import sync_playwright


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("deck", help="percorso del deck HTML")
    ap.add_argument("--browser", default="msedge", help="canale Chromium (msedge, chrome)")
    args = ap.parse_args()

    url = "file:///" + args.deck.replace("\\", "/")
    bad = []
    with sync_playwright() as p:
        b = p.chromium.launch(channel=args.browser)
        ctx = b.new_context(java_script_enabled=False, viewport={"width": 1280, "height": 720})
        pg = ctx.new_page()
        pg.goto(url)
        data = pg.evaluate(
            """() => {
              const out = [];
              document.querySelectorAll('.slide-frame').forEach((f, i) => {
                const fit = f.querySelector('.fit');
                const inner = fit.querySelector('.fit-i');
                out.push({i: i+1, o: Math.round(inner.getBoundingClientRect().bottom - fit.getBoundingClientRect().bottom)});
              });
              return out;
            }"""
        )
        for d in data:
            flag = "  <-- OVERFLOW" if d["o"] > 1 else ""
            print("slide %2d: overflow %+dpx%s" % (d["i"], d["o"], flag))
            if d["o"] > 1:
                bad.append(d["i"])
        b.close()

    if bad:
        print("OVERFLOW su slide: %s" % bad)
        return 1
    print("ALL OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
