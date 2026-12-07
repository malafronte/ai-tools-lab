"""Cattura una pagina con il runtime Playwright scelto dall'utente."""

import argparse
import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def positive_integer(value):
    number = int(value)
    if number <= 0:
        raise argparse.ArgumentTypeError("Il valore deve essere positivo")
    return number


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="about:blank")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--expect-title")
    parser.add_argument("--width", type=positive_integer, default=1280)
    parser.add_argument("--height", type=positive_integer, default=720)
    parser.add_argument("--full-page", action="store_true")
    parser.add_argument("--headed", action="store_true")
    parser.add_argument("--channel", choices=("chrome", "msedge"))
    args = parser.parse_args()

    output = args.output.resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    launch_options = {"headless": not args.headed}
    if args.channel:
        launch_options["channel"] = args.channel

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(**launch_options)
        try:
            page = browser.new_page(
                viewport={"width": args.width, "height": args.height}
            )
            page.goto(args.url, wait_until="domcontentloaded")
            if args.expect_title:
                expect(page).to_have_title(args.expect_title)
            page.evaluate("document.fonts.ready")
            page.screenshot(path=str(output), full_page=args.full_page)
            print(json.dumps({
                "url": page.url,
                "title": page.title(),
                "browser_version": browser.version,
                "output": str(output),
                "bytes": output.stat().st_size,
            }, ensure_ascii=False, indent=2))
        finally:
            browser.close()


if __name__ == "__main__":
    main()
