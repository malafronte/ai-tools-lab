#!/usr/bin/env python3
"""Automatic MP4 export of an Excalimate V2 project via the local app build
(Vite dev server) + Playwright.

Starts the dev server if --repo is given and the base URL does not respond,
imports the project into the app, exports MP4 (high quality, 1920x1080 for
16:9 projects) and saves the download to --out.

Usage:
    python export_video.py --project in.excalimate.json --out animation.mp4 \
        [--base-url http://localhost:5173] [--repo C:\\path\\excalimate] \
        [--headless] [--timeout-ms 900000]

Dependencies: playwright (pip) + chromium browser installed
    (python -m playwright install chromium).
"""

import argparse
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright, TimeoutError as PWTimeout

DEFAULT_BASE_URL = "http://localhost:5173"


def log(msg):
    print(msg, file=sys.stderr)


def wait_ready(base_url, timeout_s=90):
    headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                             "AppleWebKit/537.36 (KHTML, like Gecko) "
                             "Chrome/131.0.0.0 Safari/537.36"}
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        try:
            req = urllib.request.Request(base_url, headers=headers)
            with urllib.request.urlopen(req, timeout=10) as r:
                if r.status == 200:
                    return True
        except Exception:
            pass
        time.sleep(2)
    return False


def start_dev_server(repo, port=5173):
    """Start `npm run dev` in the repo (if not already running)."""
    from pathlib import Path as P

    repo = P(repo)
    if not (repo / "package.json").exists():
        sys.exit(f"invalid --repo (missing package.json): {repo}")
    log(f"starting dev server in {repo} ...")
    subprocess.Popen(
        ["npm.cmd", "run", "dev", "--", "--port", str(port), "--strictPort"],
        cwd=str(repo),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=subprocess.CREATE_NO_WINDOW,
    )


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", required=True, help=".excalimate.json V2 project")
    ap.add_argument("--out", required=True, help="destination MP4 file")
    ap.add_argument("--base-url", default=DEFAULT_BASE_URL)
    ap.add_argument("--repo", help="excalimate repo folder (starts npm run dev if needed)")
    ap.add_argument("--headless", action="store_true",
                    help="headless (can crash during the H.264 WebCodecs encode)")
    ap.add_argument("--timeout-ms", type=int, default=900000)
    args = ap.parse_args()

    project_path = Path(args.project).resolve()
    if not project_path.exists():
        sys.exit(f"project not found: {project_path}")
    out_path = Path(args.out).resolve()

    # make sure the local app is reachable
    if not wait_ready(args.base_url, timeout_s=10):
        if not args.repo:
            sys.exit(
                f"local app unreachable at {args.base_url}: start the dev server "
                "(npm run dev in the excalimate repo) or pass --repo for automatic startup")
        start_dev_server(args.repo)
        if not wait_ready(args.base_url, timeout_s=120):
            sys.exit(f"dev server did not start at {args.base_url}")
    log(f"app ready at {args.base_url}")

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=args.headless)
        page = browser.new_page(viewport={"width": 1600, "height": 1000})
        page.set_default_timeout(15000)
        page.on("pageerror", lambda e: log(f"[pageerror] {str(e)[:300]}"))

        page.goto(args.base_url, wait_until="networkidle")

        # privacy consent banner
        try:
            btn = page.get_by_role("button", name="Use required only").first
            if btn.is_visible(timeout=3000):
                btn.click()
                log("consent: 'Use required only'")
        except PWTimeout:
            pass

        # File → Open → project loading
        page.get_by_role("button", name="File", exact=True).click()
        page.get_by_role("menuitem", name="Open").click()
        file_input = page.get_by_label("Open Animation").locator('input[type="file"]')
        file_input.set_input_files(str(project_path))
        log(f"project loaded: {project_path.name}")
        page.get_by_text("Animation loaded").first.wait_for(timeout=30000)

        # Export → Video tab → Export MP4
        page.get_by_role("button", name="Export").click()
        video_tab = page.get_by_role("tab", name="Video")
        if video_tab.get_attribute("aria-selected") != "true":
            video_tab.click()
        export_btn = page.get_by_role("button", name="Export MP4")
        try:
            page.wait_for_function(
                "() => { const b = [...document.querySelectorAll('button')]"
                ".find(x => x.textContent.includes('Export MP4'));"
                " return b && !b.disabled; }",
                timeout=30000,
            )
        except PWTimeout:
            page.screenshot(path=str(out_path.with_suffix(".debug.png")))
            sys.exit("Export MP4 not enabled (preflight failed); debug screenshot saved")

        log("export MP4 in progress (may take several minutes)...")
        with page.expect_download(timeout=args.timeout_ms) as dl_info:
            export_btn.click()
        download = dl_info.value
        out_path.parent.mkdir(parents=True, exist_ok=True)
        download.save_as(str(out_path))
        browser.close()

    if out_path.stat().st_size == 0:
        sys.exit(f"empty file: {out_path}")
    log(f"video saved: {out_path} ({out_path.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
