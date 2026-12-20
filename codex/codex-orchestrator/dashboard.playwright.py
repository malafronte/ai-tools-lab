#!/usr/bin/env python3
"""
Suite di collaudo permanente end-to-end in Chromium headless (Playwright)
per Codex Orchestrator Dashboard (REV6-09).

Avvia un server locale effimero 127.0.0.1:0 con un CODEX_HOME temporaneo
isolato e dati sintetici (zero accesso a dati personali o provider reali).
Verifica tutte le 9 viste, filtri temporali sul dettaglio chat, conteggio
conversazioni principali vs subagenti, costo per successo EUR nella vista
Modelli, valute EUR/MIXED nei Progetti e modalità Demo read-only.
"""

from __future__ import annotations

import json
import hashlib
import os
import re
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
PLUGIN_SERVER = HERE / "plugins" / "codex-orchestrator" / "analytics" / "server" / "http.mjs"
PLUGIN_CLI = HERE / "plugins" / "codex-orchestrator" / "cli.mjs"
REVIEW_FIXTURE = HERE / "fixtures" / "review-loop" / "dashboard-fixture.mjs"
ALL_VIEWS = [
    "overview", "chats", "projects", "models", "tasks",
    "costs", "orchestration", "reviews", "recommendations", "settings",
]
VIEWPORTS = [(1440, 850), (1024, 850), (390, 850)]

BOOTSTRAP_JS = r"""
import fs from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const codexHome = process.env.TEST_CODEX_HOME
const serverPath = process.env.TEST_SERVER_PATH
const mod = await import(pathToFileURL(serverPath).href)
const pathsMod = await import(pathToFileURL(join(serverPath, '..', '..', 'paths.mjs')).href)
const dbMod = await import(pathToFileURL(join(serverPath, '..', '..', 'storage', 'db.mjs')).href)
const costsMod = await import(pathToFileURL(join(serverPath, '..', '..', 'metrics', 'costs.mjs')).href)
const settingsMod = await import(pathToFileURL(join(serverPath, '..', '..', 'settings.mjs')).href)

const paths = pathsMod.resolveAnalyticsPaths(codexHome)
settingsMod.saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, codexHome)
const nowIso = new Date().toISOString()
const oldIso = new Date(Date.now() - 40 * 86400 * 1000).toISOString()
const gammaT2 = new Date(Date.now() - 38 * 86400 * 1000).toISOString()
const gammaT3 = new Date(Date.now() - 37 * 86400 * 1000).toISOString()
const gammaBaseFrom = new Date(Date.now() - 39 * 86400 * 1000).toISOString()
const gammaStopAt = new Date(Date.now() - 36 * 86400 * 1000).toISOString()
const gammaStopUntil = new Date(Date.now() - 36 * 86400 * 1000 + 3600 * 1000).toISOString()
costsMod.savePricingConfig({
  currency: 'USD',
  versions: [
    { provider: 'openai', model: 'gpt-6.3-astra', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0 },
    { provider: 'openai', model: 'gpt-6.2-sol', currency: 'USD', input_per_m: 2.0, output_per_m: 4.0 },
    // REV10: listino dedicato allo scenario Gamma (stesso campione, attività in corso, task parziale).
    { provider: 'gammaprov', model: 'gamma-work', currency: 'EUR', input_per_m: 10.0, output_per_m: 10.0, valid_from: '2026-01-01T00:00:00.000Z' },
    { provider: 'gammaprov', model: 'gamma-base', currency: 'EUR', input_per_m: 20.0, output_per_m: 20.0, valid_from: gammaBaseFrom },
    // REV11: task interrotto confrontabile in una finestra temporale ristretta (baseline diversa).
    { provider: 'gammaprov', model: 'gamma-stop-task', currency: 'EUR', input_per_m: 10.0, output_per_m: 10.0, valid_from: '2026-01-01T00:00:00.000Z' },
    { provider: 'gammaprov', model: 'gamma-base-stop', currency: 'EUR', input_per_m: 20.0, output_per_m: 20.0, valid_from: gammaStopAt, valid_to: gammaStopUntil },
  ],
}, codexHome)

const db = await dbMod.openAnalyticsDb(paths.analyticsDir)
const pAlpha = 'proj:' + pathsMod.sha256Hex('alpha').slice(0, 16)
const pBeta = 'proj:' + pathsMod.sha256Hex('beta').slice(0, 16)
const pGamma = 'proj:' + pathsMod.sha256Hex('gamma').slice(0, 16)

db.prepare('INSERT INTO projects (id,pseudonym,root_hash,display_name,kind,included,created_at,updated_at) VALUES (?,?,?,?,?,1,?,?)')
  .run(pAlpha, 'proj_alpha', pathsMod.sha256Hex('alpha'), 'Alpha EUR', 'folder', oldIso, nowIso)
db.prepare('INSERT INTO projects (id,pseudonym,root_hash,display_name,kind,included,created_at,updated_at) VALUES (?,?,?,?,?,1,?,?)')
  .run(pBeta, 'proj_beta', pathsMod.sha256Hex('beta'), 'Beta Mixed', 'folder', oldIso, nowIso)

// 1 conversazione principale con 5 worker distinti
db.prepare('INSERT INTO threads (id,pseudonym,project_id,source,started_at,updated_at,is_orchestrated) VALUES (?,?,?,?,?,?,1)')
  .run('pw-main', 'Chat Principale PW', pAlpha, 'codex-native', oldIso, nowIso)
for (let i = 1; i <= 5; i++) {
  db.prepare('INSERT INTO threads (id,pseudonym,project_id,parent_thread_id,root_thread_id,source,started_at,updated_at,is_orchestrated) VALUES (?,?,?,?,?,?,?,?,1)')
    .run(`pw-wk-${i}`, `Worker ${i}`, pAlpha, 'pw-main', 'pw-main', 'codex-native', oldIso, nowIso)
}

// 1 Task Unit recente verificata (Astra Medium, 200 token = 0,0028 EUR) + 1 storica (40 giorni fa, 70 token)
db.prepare('INSERT INTO runs (run_id,project_id,thread_id,profile,role,category,status,started_at,updated_at,finished_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
  .run('pw-run-new', pAlpha, 'pw-main', 'Adaptive', 'develop', 'coding', 'verified', nowIso, nowIso, nowIso)
db.prepare('INSERT INTO attempts (run_id,attempt,stage,worker_thread_id,planned_model,planned_effort,observed_model,observed_effort,provider,outcome,attribution_source,confidence,source_scope) VALUES (?,1,?,?,?,?,?,?,?,?,?,?,?)')
  .run('pw-run-new', 'initial', 'pw-wk-1', 'gpt-6.3-astra', 'medium', 'gpt-6.3-astra', 'medium', 'openai', 'autonomous', 'codex-native', 'verified', 'project')

db.prepare('INSERT INTO runs (run_id,project_id,thread_id,profile,role,category,status,started_at,updated_at,finished_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
  .run('pw-run-old', pAlpha, 'pw-main', 'Adaptive', 'develop', 'coding', 'verified', oldIso, oldIso, oldIso)
db.prepare('INSERT INTO attempts (run_id,attempt,stage,worker_thread_id,planned_model,planned_effort,observed_model,observed_effort,provider,outcome,attribution_source,confidence,source_scope) VALUES (?,1,?,?,?,?,?,?,?,?,?,?,?)')
  .run('pw-run-old', 'initial', 'pw-wk-2', 'gpt-6.3-astra', 'medium', 'gpt-6.3-astra', 'medium', 'openai', 'autonomous', 'codex-native', 'verified', 'project')

const insU = db.prepare('INSERT INTO usage (id,source,granularity,project_id,thread_id,run_id,attempt,at,provider,model,effort,input_tokens,output_tokens,total_tokens,attribution_status,dedup_key) VALUES (?,?,?,?,?,?,1,?,?,?,?,?,?,?,?,?)')
// 5 worker attivi recenti: 5 * 40 = 200 token totali (0,0028 EUR per Astra Medium)
for (let i = 1; i <= 5; i++) {
  insU.run(`pw-u-${i}`, 'codex-native', 'request', pAlpha, `pw-wk-${i}`, 'pw-run-new', nowIso, 'openai', 'gpt-6.3-astra', 'medium', 20, 20, 40, 'run', `pw-dk-${i}`)
}
insU.run('pw-u-old', 'codex-native', 'request', pAlpha, 'pw-wk-2', 'pw-run-old', oldIso, 'openai', 'gpt-6.3-astra', 'medium', 40, 30, 70, 'run', 'pw-dk-old')

// Progetto Beta misto EUR + USD (non attribuito a pw-main)
insU.run('pw-u-b1', 'codex-native', 'request', pBeta, null, null, nowIso, 'openai', 'gpt-6.3-astra', 'medium', 500000, 0, 500000, 'unattributed', 'pw-dk-b1')
insU.run('pw-u-b2', 'codex-native', 'request', pBeta, null, null, nowIso, 'openai', 'gpt-6.2-sol', 'medium', 500000, 0, 500000, 'unattributed', 'pw-dk-b2')

// Feedback esplicito recente per coding Astra Medium
db.prepare('INSERT INTO feedback_summary (id,project_id,run_id,category,dimension,rating,source,weight,model,effort,role,at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
  .run('pw-fb-1', pAlpha, 'pw-run-new', 'coding', 'overall', 5, 'direct', 1.0, 'gpt-6.3-astra', 'medium', 'develop', nowIso)

// REV10: progetto Gamma (storico, oltre 30 giorni) con:
// - G1 verificato ma parzialmente confrontabile (prima richiesta senza listino baseline);
// - G2 verificato e interamente confrontabile;
// - G3 ancora attivo con spesa già sostenuta.
db.prepare('INSERT INTO projects (id,pseudonym,root_hash,display_name,kind,included,created_at,updated_at) VALUES (?,?,?,?,?,1,?,?)')
  .run(pGamma, 'proj_gamma', pathsMod.sha256Hex('gamma'), 'Gamma Storico', 'folder', oldIso, nowIso)
db.prepare('INSERT INTO threads (id,pseudonym,project_id,source,started_at,updated_at,is_orchestrated) VALUES (?,?,?,?,?,?,0)')
  .run('pw-gamma-chat', 'Chat Gamma', pGamma, 'codex-native', oldIso, nowIso)

const insRun = db.prepare('INSERT INTO runs (run_id,project_id,thread_id,profile,role,category,status,started_at,updated_at,finished_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
const insAtt = db.prepare('INSERT INTO attempts (run_id,attempt,stage,worker_thread_id,planned_model,planned_effort,observed_model,observed_effort,provider,outcome,execution_status,attribution_source,confidence,source_scope) VALUES (?,1,?,?,?,?,?,?,?,?,?,?,?,?)')
const insGammaU = db.prepare('INSERT INTO usage (id,source,granularity,project_id,thread_id,run_id,attempt,at,provider,model,effort,input_tokens,output_tokens,total_tokens,attribution_status,dedup_key) VALUES (?,?,?,?,?,?,1,?,?,?,?,?,?,?,?,?)')

insRun.run('pw-run-g1', pGamma, 'pw-gamma-chat', 'Adaptive', 'develop', 'coding', 'verified', oldIso, gammaT2, gammaT2)
insAtt.run('pw-run-g1', 'initial', 'pw-gamma-w1', 'gamma-work', 'medium', 'gamma-work', 'medium', 'gammaprov', 'autonomous', 'executed', 'codex-native', 'verified', 'project')
insGammaU.run('pw-g1-a1', 'codex-native', 'request', pGamma, 'pw-gamma-chat', 'pw-run-g1', oldIso, 'gammaprov', 'gamma-work', 'medium', 50, 50, 100, 'run', 'pw-dk-g1a')
insGammaU.run('pw-g1-a2', 'codex-native', 'request', pGamma, 'pw-gamma-chat', 'pw-run-g1', gammaT2, 'gammaprov', 'gamma-work', 'medium', 50, 50, 100, 'run', 'pw-dk-g1b')

insRun.run('pw-run-g2', pGamma, 'pw-gamma-chat', 'Adaptive', 'docs', 'writing', 'verified', gammaT3, gammaT3, gammaT3)
insAtt.run('pw-run-g2', 'initial', 'pw-gamma-w2', 'gamma-work', 'medium', 'gamma-work', 'medium', 'gammaprov', 'autonomous', 'executed', 'codex-native', 'verified', 'project')
insGammaU.run('pw-g2-a1', 'codex-native', 'request', pGamma, 'pw-gamma-chat', 'pw-run-g2', gammaT3, 'gammaprov', 'gamma-work', 'medium', 50, 50, 100, 'run', 'pw-dk-g2a')

insRun.run('pw-run-g3', pGamma, 'pw-gamma-chat', 'Adaptive', 'develop', 'coding', 'active', gammaT3, gammaT3, null)
insAtt.run('pw-run-g3', 'initial', 'pw-gamma-w3', 'gamma-work', 'medium', 'gamma-work', 'medium', 'gammaprov', null, 'executed', 'codex-native', 'unverified', 'project')
insGammaU.run('pw-g3-a1', 'codex-native', 'request', pGamma, 'pw-gamma-chat', 'pw-run-g3', gammaT3, 'gammaprov', 'gamma-work', 'medium', 25, 25, 50, 'run', 'pw-dk-g3a')

// REV11: G4 interrotto e valorizzato (100 token * 10 EUR/M = 0,001 EUR); G5 interrotto
// con telemetria ma senza listino (costo sconosciuto).
insRun.run('pw-run-g4', pGamma, 'pw-gamma-chat', 'Adaptive', 'develop', 'coding', 'stopped', gammaStopAt, gammaStopAt, gammaStopAt)
insAtt.run('pw-run-g4', 'initial', 'pw-gamma-w4', 'gamma-stop-task', 'medium', 'gamma-stop-task', 'medium', 'gammaprov', 'stopped', 'executed', 'codex-native', 'verified', 'project')
insGammaU.run('pw-g4-a1', 'codex-native', 'request', pGamma, 'pw-gamma-chat', 'pw-run-g4', gammaStopAt, 'gammaprov', 'gamma-stop-task', 'medium', 50, 50, 100, 'run', 'pw-dk-g4a')

insRun.run('pw-run-g5', pGamma, 'pw-gamma-chat', 'Adaptive', 'docs', 'writing', 'stopped', gammaStopAt, gammaStopAt, gammaStopAt)
insAtt.run('pw-run-g5', 'initial', 'pw-gamma-w5', 'gamma-unpriced', 'medium', 'gamma-unpriced', 'medium', 'gammaprov', 'stopped', 'executed', 'codex-native', 'unverified', 'project')
insGammaU.run('pw-g5-a1', 'codex-native', 'request', pGamma, 'pw-gamma-chat', 'pw-run-g5', gammaStopAt, 'gammaprov', 'gamma-unpriced', 'medium', 50, 50, 100, 'run', 'pw-dk-g5a')

db.close()

const srv = await mod.createDashboardServer({ codexHome, port: 0 })
console.log(JSON.stringify({ url: srv.url }))
process.stdin.resume()
process.on('SIGTERM', async () => { await srv.close(); process.exit(0) })
"""

MULTI_BOOTSTRAP_JS = r"""
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'

const codexHome = process.env.TEST_CODEX_HOME
const serverPath = process.env.TEST_SERVER_PATH
const mod = await import(pathToFileURL(serverPath).href)
const pathsMod = await import(pathToFileURL(join(serverPath, '..', '..', 'paths.mjs')).href)
const dbMod = await import(pathToFileURL(join(serverPath, '..', '..', 'storage', 'db.mjs')).href)
const costsMod = await import(pathToFileURL(join(serverPath, '..', '..', 'metrics', 'costs.mjs')).href)
const settingsMod = await import(pathToFileURL(join(serverPath, '..', '..', 'settings.mjs')).href)

const paths = pathsMod.resolveAnalyticsPaths(codexHome)
settingsMod.saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, codexHome)
const now = Date.now()
const iso = ms => new Date(ms).toISOString()
const eurFrom = iso(now - 60 * 86400 * 1000)
const eurTo = iso(now - 15 * 86400 * 1000)
const usdFrom = iso(now - 14 * 86400 * 1000)
const eurAt = iso(now - 20 * 86400 * 1000)
const usdAt = iso(now - 5 * 86400 * 1000)
const startIso = iso(now - 21 * 86400 * 1000)
costsMod.savePricingConfig({
  currency: 'USD',
  versions: [
    { provider: 'mprov', model: 'multi-work', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: eurFrom, valid_to: eurTo },
    { provider: 'mprov', model: 'multi-work', currency: 'USD', input_per_m: 42.0, output_per_m: 42.0, valid_from: usdFrom },
  ],
}, codexHome)

const db = await dbMod.openAnalyticsDb(paths.analyticsDir)
const pId = 'proj:' + pathsMod.sha256Hex('multi').slice(0, 16)
db.prepare('INSERT INTO projects (id,pseudonym,root_hash,display_name,kind,included,created_at,updated_at) VALUES (?,?,?,?,?,1,?,?)')
  .run(pId, 'proj_multi', pathsMod.sha256Hex('multi'), 'Progetto Multivaluta', 'folder', startIso, iso(now))
const insRun = db.prepare('INSERT INTO runs (run_id,project_id,thread_id,profile,role,category,status,started_at,updated_at,finished_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
const insAtt = db.prepare('INSERT INTO attempts (run_id,attempt,stage,provider,planned_model,planned_effort,observed_model,observed_effort,outcome,execution_status,attribution_source,confidence,source_scope) VALUES (?,1,?,?,?,?,?,?,?,?,?,?,?)')
const insU = db.prepare('INSERT INTO usage (id,source,granularity,project_id,thread_id,run_id,attempt,at,provider,model,effort,input_tokens,output_tokens,total_tokens,attribution_status,dedup_key) VALUES (?,?,?,?,?,?,1,?,?,?,?,?,?,?,?,?)')
for (let n = 0; n < 2; n++) {
  const runId = `pw-multi-run-${n}`
  insRun.run(runId, pId, null, 'Adaptive', 'develop', 'coding', 'verified', startIso, startIso, startIso)
  insAtt.run(runId, 'initial', 'mprov', 'multi-work', 'medium', 'multi-work', 'medium', 'autonomous', 'executed', 'codex-native', 'verified', 'project')
  insU.run(`pw-multi-u-${n}-eur`, 'codex-native', 'request', pId, null, runId, eurAt, 'mprov', 'multi-work', 'medium', 50, 50, 100, 'run', `pw-multi-dk-${n}a`)
  insU.run(`pw-multi-u-${n}-usd`, 'codex-native', 'request', pId, null, runId, usdAt, 'mprov', 'multi-work', 'medium', 50, 50, 100, 'run', `pw-multi-dk-${n}b`)
}
db.close()

const srv = await mod.createDashboardServer({ codexHome, port: 0 })
console.log(JSON.stringify({ url: srv.url }))
process.stdin.resume()
process.on('SIGTERM', async () => { await srv.close(); process.exit(0) })
"""

import csv
import io


def _norm_text(text: str) -> str:
    return re.sub(r"\s+", " ", text.replace("\xa0", " ").replace("\u202f", " ")).strip()


def _parse_intl_money(text: str) -> float:
    cleaned = _norm_text(text).replace("−", "-").replace(" ", "")
    cleaned = re.sub(r"[^0-9,.\-]", "", cleaned)
    cleaned = cleaned.replace(".", "").replace(",", ".")
    return float(cleaned)


def _parse_pct(text: str) -> float:
    match = re.search(r"(-?\d+(?:[.,]\d+)?)\s*%", text)
    if not match:
        raise AssertionError(f"Percentuale non trovata: {text!r}")
    return float(match.group(1).replace(",", "."))


def _assert_percentages_valid(scope, label: str) -> None:
    text = _norm_text(scope.inner_text())
    for match in re.finditer(r"(-?\d+(?:[.,]\d+)?)\s*%", text):
        value = float(match.group(1).replace(",", "."))
        assert 0.0 <= value <= 100.0, f"Percentuale impossibile {value} in {label}: {match.group(0)}"


def _assert_no_overflow(page, label: str) -> None:
    sw = page.evaluate("[document.documentElement.scrollWidth, window.innerWidth]")
    assert sw[0] <= sw[1], f"Overflow orizzontale {label}: {sw}"


def _start_review_fixture(tmp_root: Path, scenario: str, extra_env: dict | None = None):
    home = tmp_root / ".codex"
    home.mkdir(parents=True, exist_ok=True)
    env = os.environ.copy()
    env["TEST_CODEX_HOME"] = str(home)
    env["TEST_SCENARIO"] = scenario
    if scenario == "main":
        env["TEST_ROOT_A"] = str(tmp_root / "project-a")
        env["TEST_ROOT_B"] = str(tmp_root / "project-b")
    elif scenario == "load":
        env["TEST_ROOT_LOAD"] = str(tmp_root / "project-load")
    if extra_env:
        env.update({k: str(v) for k, v in extra_env.items()})
    proc = subprocess.Popen(
        ["node", str(REVIEW_FIXTURE)],
        cwd=str(HERE),
        env=env,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    line = proc.stdout.readline().strip()
    if not line:
        err = proc.stderr.read()
        proc.kill()
        raise RuntimeError(f"Fixture {scenario} non avviata: {err}")
    return proc, json.loads(line), home


def _stop_review_fixture(proc) -> None:
    proc.terminate()
    try:
        proc.wait(timeout=5)
    except subprocess.TimeoutExpired:
        proc.kill()


def _wait_review_summary(page, fragment: str, timeout: int = 6000) -> None:
    page.wait_for_function(
        "(frag) => (document.querySelector('#reviewSummaryCount')?.textContent || '').includes(frag)",
        arg=fragment,
        timeout=timeout,
    )


def _act_wait_review_response(page, action, timeout: int = 8000) -> None:
    with page.expect_response(lambda resp: "/api/reviews?" in resp.url, timeout=timeout) as info:
        action()
    assert info.value.status == 200, info.value.status
    page.wait_for_timeout(100)


def _open_view(page, view: str) -> None:
    mobile = page.viewport_size["width"] <= 900
    if mobile:
        hidden = page.evaluate("getComputedStyle(document.getElementById('navList')).display === 'none'")
        if hidden:
            page.locator("#btnMenuToggle").click()
            page.wait_for_timeout(60)
    page.locator(f'button[data-view="{view}"]').click()
    if view == "reviews":
        page.wait_for_selector("#reviewCampaignTable, #reviewEmptyState")
        page.wait_for_timeout(120)
    else:
        page.wait_for_timeout(180)


def _campaign_cells(page, campaign_id: str) -> list[str]:
    row = page.locator(f'#reviewCampaignTable tbody tr[data-campaign-id="{campaign_id}"]')
    assert row.count() == 1, f"Riga campagna {campaign_id[:8]} attesa 1, trovata {row.count()}"
    return [_norm_text(row.locator("td").nth(i).inner_text()) for i in range(row.locator("td").count())]


def _cost_rows(page) -> dict[str, list[str]]:
    result: dict[str, list[str]] = {}
    rows = page.locator("#reviewCostTable tbody tr")
    for i in range(rows.count()):
        cells = [_norm_text(rows.nth(i).locator("td").nth(j).inner_text()) for j in range(5)]
        result[cells[0]] = cells[1:]
    return result


def verify_review_main(tmp_root: Path, result: dict) -> None:
    """Scenario Review Loop completo: T36, T37, T38, tastiera, filtri, Demo e link."""
    root = tmp_root / "reviews-main"
    root.mkdir()
    proc, info, home = _start_review_fixture(root, "main")
    url = info["url"]
    ids = info["campaignIds"]
    fids = info["findingIds"]
    projs = info["projects"]
    root_a = root / "project-a"
    console_errors: list[str] = []
    page_errors: list[str] = []
    bad_responses: list[str] = []
    export_requests: list[str] = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1440, "height": 850}, accept_downloads=True)
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda exc: page_errors.append(str(exc)))
            page.on("response", lambda resp: bad_responses.append(f"{resp.status} {resp.url}") if resp.status >= 400 else None)
            page.on("request", lambda req: export_requests.append(req.url) if "/api/export/" in req.url else None)

            page.goto(url, wait_until="networkidle")
            page.wait_for_selector("text=Conversazioni principali")

            # T36: raggiungimento della vista Review Loop con tastiera (Tab + Invio).
            page.locator('button[data-view="orchestration"]').focus()
            page.keyboard.press("Tab")
            focused = page.evaluate("document.activeElement?.getAttribute('data-view')")
            assert focused == "reviews", f"Tab da orchestration deve portare a reviews, trovato {focused}"
            page.keyboard.press("Enter")
            page.wait_for_selector("#reviewCampaignTable")
            _wait_review_summary(page, "4 campagne")
            assert page.locator('button[data-view="reviews"]').get_attribute("aria-current") == "page"
            assert _norm_text(page.locator("#breadcrumb").inner_text()) == "Globale / Review Loop"

            # T37: KPI con denominatori espliciti, due valute e N/D.
            kpi_value = lambda name: _norm_text(page.locator(f'[data-kpi="{name}"] .kpi-value').inner_text())
            kpi_sub = lambda name: _norm_text(page.locator(f'[data-kpi="{name}"] .kpi-sub').inner_text())
            assert kpi_value("acceptance") == "50,0%", kpi_value("acceptance")
            assert "1/2 chiuse" in kpi_sub("acceptance") and "sospese 1" in kpi_sub("acceptance") and "sconosciute 1" in kpi_sub("acceptance")
            assert kpi_value("firstFix") == "66,7%" and "2/3" in kpi_sub("firstFix")
            assert kpi_value("completeness") == "75,0%" and "3/4" in kpi_sub("completeness")
            assert kpi_value("precision") == "100,0%" and "4/4" in kpi_sub("precision")
            assert kpi_value("persistence") == "25,0%" and "1/4" in kpi_sub("persistence")
            assert kpi_value("findings") == "0 / 0"
            assert kpi_value("late") == "1" and "Omissione dimostrata: 1" in kpi_sub("late")
            assert "N/D" in kpi_value("costPerAccepted") and "€" not in kpi_value("costPerAccepted")
            _assert_percentages_valid(page.locator("#content"), "unfiltered")

            cost_rows = _cost_rows(page)
            assert set(cost_rows) == {"valuta mancante", "EUR", "USD"}, cost_rows
            missing = cost_rows["valuta mancante"]
            assert missing[0] == "200" and "N/D" in missing[1] and missing[2] == "25,0%" and "N/D" in missing[3], missing
            eur = cost_rows["EUR"]
            assert eur[0] == "350" and "€" in eur[1] and abs(_parse_intl_money(eur[1]) - 0.0035) < 1e-9, eur
            assert eur[2] == "25,0%" and "N/D" in eur[3], eur
            usd = cost_rows["USD"]
            assert usd[0] == "150" and ("USD" in usd[1] or "$" in usd[1]) and abs(_parse_intl_money(usd[1]) - 0.003) < 1e-9, usd
            assert usd[2] == "25,0%" and "N/D" in usd[3], usd

            phase_rows = []
            phase_locs = page.locator("#reviewPhaseTable tbody tr")
            for i in range(phase_locs.count()):
                phase_rows.append([_norm_text(phase_locs.nth(i).locator("td").nth(j).inner_text()) for j in range(4)])
            def has_phase(phase_key: str, currency: str, tokens: str, amount: float | None) -> bool:
                for row in phase_rows:
                    if phase_key not in row[0] or row[1] != currency or row[2] != tokens:
                        continue
                    if amount is None:
                        if "N/D" in row[3]:
                            return True
                    elif abs(_parse_intl_money(row[3]) - amount) < 1e-9:
                        return True
                return False
            assert has_phase("development", "EUR", "100", 0.001), phase_rows
            assert has_phase("fix", "EUR", "200", 0.002), phase_rows
            assert has_phase("review", "USD", "150", 0.003), phase_rows
            assert has_phase("development", "N/D", "200", None), phase_rows
            assert has_phase("review", "EUR", "50", 0.0005), phase_rows
            late_text = _norm_text(page.locator("#reviewLateTable").inner_text())
            assert "Omissione dimostrata" in late_text and "late_missed" in late_text and "P1" in late_text, late_text

            campaign_table_text = _norm_text(page.locator("#reviewCampaignTable").inner_text())
            assert "C-ACC-A" not in campaign_table_text, "Gli ID campagna devono essere pseudonimizzati nella UI"
            acc_cells = _campaign_cells(page, ids["accepted"])
            assert "Accettata" in acc_cells[1] and "accepted" in acc_cells[1] and "Motivo: Verificato" in acc_cells[1], acc_cells
            assert "3 / 5" in acc_cells[2] and "residui: 2" in acc_cells[2]
            assert "0" in acc_cells[3] and "su 3 ticket" in acc_cells[3]
            assert "0,003" in acc_cells[4] and "€" in acc_cells[4] and "300 token" in acc_cells[4], acc_cells[4]
            assert "0,003" in acc_cells[4] and ("USD" in acc_cells[4] or "$" in acc_cells[4]) and "150 token" in acc_cells[4], acc_cells[4]
            assert "N/D" not in acc_cells[4]
            assert "100,0%" in acc_cells[5] and "Completa" in acc_cells[5]
            assert "Completa" in acc_cells[6] and "complete" in acc_cells[6]
            inc_cells = _campaign_cells(page, ids["incomplete"])
            assert "Incompleta" in inc_cells[1] and "incomplete" in inc_cells[1]
            assert "N/D" in inc_cells[4] and "0,0%" in inc_cells[5] and "Parziale" in inc_cells[5]
            assert "dati incompleti" in inc_cells[6]
            pend_cells = _campaign_cells(page, ids["pending"])
            assert "Sconosciuta" in pend_cells[1] and "unknown" in pend_cells[1] and "Dati non affidabili" in pend_cells[1], pend_cells[1]
            assert "N/D" in pend_cells[4] and "run pendenti: 1" in pend_cells[6], pend_cells
            paused_cells = _campaign_cells(page, ids["paused"])
            assert "Sospesa" in paused_cells[1] and "paused" in paused_cells[1], paused_cells[1]
            assert "Costo sconosciuto" in paused_cells[1] and "unknown_cost" in paused_cells[1]
            assert "N/D" in paused_cells[4] and "valuta mancante" in paused_cells[4] and "100 token" in paused_cells[4], paused_cells[4]
            assert "0,0005" in paused_cells[4] and "€" in paused_cells[4] and "50 token" in paused_cells[4]
            assert "50,0%" in paused_cells[5] and "Parziale" in paused_cells[5]

            # Dettaglio campagna da tastiera, focus trap, Escape e ripristino focus.
            trigger = page.locator(f'[data-review-campaign="{ids["accepted"]}"]')
            trigger.focus()
            page.keyboard.press("Enter")
            page.wait_for_selector("#reviewDetailDialog[open]")
            page.wait_for_selector("#reviewDetailFindings")
            page.wait_for_timeout(120)
            assert page.evaluate("document.activeElement?.id") == "btnCloseReviewDetail"
            detail_text = _norm_text(page.locator("#reviewDetailBody").inner_text())
            assert "Accettata" in detail_text and "accepted" in detail_text
            assert "3 / 5" in detail_text and "residui: 2" in detail_text and "su 3 ticket registrati" in detail_text
            assert "0,003" in detail_text and "€" in detail_text and ("USD" in detail_text or "$" in detail_text)
            assert "copertura campagne: 100,0% · completa" in detail_text
            assert "Nessun consumo sconosciuto" in detail_text
            assert "max 300,0 K token" in detail_text and "max costo N/D" in detail_text
            assert "http://" not in detail_text and "https://" not in detail_text
            round_cards = page.locator("#reviewDetailRounds .round-card")
            assert round_cards.count() == 3, round_cards.count()
            round2 = _norm_text(round_cards.nth(1).inner_text())
            assert "Round 2" in round2 and "Nuovi 1" in round2 and "Persistenti 1" in round2 and "Chiusi 1" in round2, round2
            assert "Tardivi 1" in round2 and "Escalation" in round2 and "L3 → L5" in round2 and "same_test_failed" in round2, round2
            tickets = page.locator("#reviewDetailFindings article.ticket-card")
            assert tickets.count() == 3, tickets.count()
            seen_ticket_ids = {tickets.nth(i).get_attribute("data-finding-id") for i in range(tickets.count())}
            assert seen_ticket_ids == {fids["f1"], fids["f2"], fids["f3"]}, seen_ticket_ids
            t_f2 = _norm_text(page.locator(f'#reviewDetailFindings article.ticket-card[data-finding-id="{fids["f2"]}"]').inner_text())
            assert "L3 → L5" in t_f2 and "L5 → L5" in t_f2 and "unresolved" in t_f2 and "verified_fixed" in t_f2, t_f2
            assert "same_test_failed" in t_f2 and "Stesso test fallito" in t_f2
            assert page.locator(f'#reviewDetailFindings article.ticket-card[data-finding-id="{fids["f2"]}"] .attempts-table tbody tr').count() == 2
            t_f3 = _norm_text(page.locator(f'#reviewDetailFindings article.ticket-card[data-finding-id="{fids["f3"]}"]').inner_text())
            assert "late_missed" in t_f3 and "Omissione dimostrata" in t_f3
            assert page.locator(f'#reviewDetailFindings article.ticket-card[data-finding-id="{fids["f3"]}"] .attempts-table tbody tr').count() == 1
            roles_text = _norm_text(page.locator("#reviewDetailRoles").inner_text())
            for token in ["review", "openrouter", "deepseek-v4.1-flash", "high", "develop", "openai", "gpt-6-luna", "medium", "€"]:
                assert token in roles_text, f"Ruolo/fase mancante nel dettaglio: {token}"
            assert ("USD" in roles_text or "$" in roles_text)
            assert page.locator("#reviewProofsTable tbody tr").count() >= 6
            for _ in range(8):
                page.keyboard.press("Tab")
                inside = page.evaluate("document.getElementById('reviewDetailDialog').contains(document.activeElement)")
                assert inside, "Il focus deve restare nel dialog modale"
            page.keyboard.press("Shift+Tab")
            assert page.evaluate("document.getElementById('reviewDetailDialog').contains(document.activeElement)"), (
                "Anche Shift+Tab deve restare nel dialog modale"
            )
            page.keyboard.press("Escape")
            page.wait_for_function("!document.getElementById('reviewDetailDialog').open")
            focused_campaign = page.evaluate("document.activeElement?.getAttribute('data-review-campaign')")
            assert focused_campaign == ids["accepted"], f"Focus non ripristinato sul pulsante Dettaglio: {focused_campaign}"
            trigger.click()
            page.wait_for_selector("#reviewDetailDialog[open]")
            page.wait_for_selector("#reviewDetailFindings")
            page.locator("#btnCloseReviewDetail").click()
            page.wait_for_function("!document.getElementById('reviewDetailDialog').open")

            # T37: filtri combinati e stato vuoto con azzeramento.
            _act_wait_review_response(page, lambda: page.locator("#reviewProject").select_option(projs["a"]))
            _wait_review_summary(page, "3 campagne")
            assert "Progetto:" in _norm_text(page.locator("#reviewActiveScopes").inner_text())
            _act_wait_review_response(page, lambda: page.locator("#reviewState").select_option("accepted"))
            _wait_review_summary(page, "1 campagne")
            _act_wait_review_response(page, lambda: page.locator("#reviewSeverity").select_option("P1"))
            page.locator("#reviewRole").fill("review")
            page.locator("#reviewCategory").fill("coding")
            page.locator("#reviewProvider").fill("openrouter")
            page.locator("#reviewModel").fill("deepseek-v4.1-flash")
            page.locator("#reviewEffort").fill("high")
            _act_wait_review_response(page, lambda: page.locator("#reviewApply").click())
            page.wait_for_function("document.querySelector('#reviewRole')?.value === 'review' && document.querySelector('#reviewEffort')?.value === 'high'")
            _wait_review_summary(page, "1 campagne")
            assert kpi_value("acceptance") == "100,0%" and "1/1 chiuse" in kpi_sub("acceptance")
            assert kpi_value("completeness") == "66,7%" and "2/3" in kpi_sub("completeness")
            assert kpi_value("precision") == "100,0%" and "3/3" in kpi_sub("precision")
            assert kpi_value("persistence") == "25,0%" and "1/4" in kpi_sub("persistence")
            assert "0,003" in kpi_value("costPerAccepted") and "€" in kpi_value("costPerAccepted") and ("USD" in kpi_value("costPerAccepted") or "$" in kpi_value("costPerAccepted")), kpi_value("costPerAccepted")
            filtered_costs = _cost_rows(page)
            assert set(filtered_costs) == {"EUR", "USD"}, filtered_costs
            assert filtered_costs["EUR"][0] == "300" and filtered_costs["EUR"][2] == "100,0%", filtered_costs["EUR"]
            assert abs(_parse_intl_money(filtered_costs["EUR"][3]) - 0.003) < 1e-9, filtered_costs["EUR"]
            assert filtered_costs["USD"][0] == "150" and filtered_costs["USD"][2] == "100,0%", filtered_costs["USD"]
            assert abs(_parse_intl_money(filtered_costs["USD"][3]) - 0.003) < 1e-9, filtered_costs["USD"]
            assert _norm_text(page.locator("#reviewSummaryCount").inner_text()).endswith("filtri attivi")
            _assert_percentages_valid(page.locator("#content"), "combined filters")

            page.locator("#reviewEffort").fill("low")
            _act_wait_review_response(page, lambda: page.locator("#reviewApply").click())
            page.wait_for_selector("#reviewEmptyState")
            _wait_review_summary(page, "0 campagne")
            empty_text = _norm_text(page.locator("#reviewEmptyState").inner_text())
            assert "Nessuna campagna corrisponde ai filtri" in empty_text and page.locator("#reviewEmptyReset").count() == 1
            for name in ["acceptance", "firstFix", "completeness", "precision", "persistence", "costPerAccepted"]:
                assert kpi_value(name) == "N/D", f"KPI {name} senza denominatore deve essere N/D: {kpi_value(name)}"
            assert "0/0 chiuse" in kpi_sub("acceptance")
            assert "Nessun importo valorizzato nel campione" in _norm_text(page.locator("#reviewCostTable").inner_text())
            _assert_percentages_valid(page.locator("#content"), "empty filters")
            _act_wait_review_response(page, lambda: page.locator("#reviewEmptyReset").click())
            _wait_review_summary(page, "4 campagne")
            assert page.locator("#reviewState").input_value() == "" and page.locator("#reviewRole").input_value() == ""

            # T37: dati mancanti / N/D e denominatori nulli.
            _act_wait_review_response(page, lambda: page.locator("#reviewState").select_option("paused"))
            _wait_review_summary(page, "1 campagne")
            page.wait_for_selector(f'#reviewCampaignTable tbody tr[data-campaign-id="{ids["paused"]}"]')
            for name in ["acceptance", "firstFix", "persistence"]:
                assert kpi_value(name) == "N/D", f"KPI {name} con filtro paused deve essere N/D: {kpi_value(name)}"
            paused_cost_kpi = kpi_value("costPerAccepted")
            assert paused_cost_kpi and all(part.strip() == "N/D" for part in paused_cost_kpi.split("·")), paused_cost_kpi
            assert "€" not in paused_cost_kpi and "$" not in paused_cost_kpi and "USD" not in paused_cost_kpi
            assert kpi_value("completeness") == "100,0%" and "1/1" in kpi_sub("completeness")
            assert kpi_value("precision") == "100,0%" and "1/1" in kpi_sub("precision")
            assert "0/0 chiuse" in kpi_sub("acceptance") and "sospese 1" in kpi_sub("acceptance")
            assert kpi_value("findings") == "0 / 0" and kpi_value("late") == "0"
            paused_costs = _cost_rows(page)
            assert set(paused_costs) == {"valuta mancante", "EUR"}, paused_costs
            assert paused_costs["valuta mancante"][0] == "100" and "N/D" in paused_costs["valuta mancante"][1], paused_costs
            assert paused_costs["EUR"][0] == "50" and abs(_parse_intl_money(paused_costs["EUR"][1]) - 0.0005) < 1e-9, paused_costs
            assert paused_costs["EUR"][2] == "0,0%" and "N/D" in paused_costs["EUR"][3], paused_costs
            _assert_percentages_valid(page.locator("#content"), "paused filter")

            _act_wait_review_response(page, lambda: page.locator("#reviewState").select_option("unknown"))
            page.wait_for_selector(f'#reviewCampaignTable tbody tr[data-campaign-id="{ids["pending"]}"]')
            assert kpi_value("acceptance") == "N/D" and "sconosciute 1" in kpi_sub("acceptance")
            assert "Nessun importo valorizzato nel campione" in _norm_text(page.locator("#reviewCostTable").inner_text())
            unknown_cells = _campaign_cells(page, ids["pending"])
            assert "Dati non affidabili" in unknown_cells[1] and "run pendenti: 1" in unknown_cells[6]
            _assert_percentages_valid(page.locator("#content"), "unknown filter")
            _act_wait_review_response(page, lambda: page.locator("#reviewReset").click())
            _wait_review_summary(page, "4 campagne")

            # Collegamento dal progetto.
            _open_view(page, "projects")
            page.wait_for_selector('button[data-review-scope="project"]')
            assert page.locator('button[data-review-scope="project"]').count() == 2
            page.locator(f'button[data-review-scope="project"][data-project-id="{projs["a"]}"]').click()
            page.wait_for_selector("#reviewCampaignTable")
            _wait_review_summary(page, "3 campagne")
            rows = page.locator("#reviewCampaignTable tbody tr")
            shown_ids = {rows.nth(i).get_attribute("data-campaign-id") for i in range(rows.count())}
            assert shown_ids == {ids["accepted"], ids["incomplete"], ids["pending"]}, shown_ids
            chips = page.locator("#reviewActiveScopes .scope-chip")
            assert any(chips.nth(i).get_attribute("title") == projs["a"] for i in range(chips.count()))
            page.locator('[data-review-clear-scope="projectId"]').click()
            _wait_review_summary(page, "4 campagne")

            # Collegamento dalla chat.
            _open_view(page, "chats")
            page.wait_for_selector('button[data-chat-id="th-alpha"]')
            page.locator('button[data-chat-id="th-alpha"]').click()
            page.wait_for_selector("#chatDetail:not(.hidden)")
            page.wait_for_selector('#chatDetail [data-review-scope="thread"]')
            page.locator('#chatDetail [data-review-scope="thread"]').click()
            page.wait_for_selector("#reviewCampaignTable")
            _wait_review_summary(page, "2 campagne")
            rows = page.locator("#reviewCampaignTable tbody tr")
            shown_ids = {rows.nth(i).get_attribute("data-campaign-id") for i in range(rows.count())}
            assert shown_ids == {ids["accepted"], ids["incomplete"]}, shown_ids
            assert "Chat: th-alpha" in _norm_text(page.locator("#reviewActiveScopes").inner_text())
            page.locator('[data-review-clear-scope="threadId"]').click()
            _wait_review_summary(page, "4 campagne")

            # Collegamento dalla Task Unit nella chat.
            _open_view(page, "chats")
            page.wait_for_selector('button[data-chat-id="th-alpha"]')
            page.locator('button[data-chat-id="th-alpha"]').click()
            page.wait_for_selector('#chatDetail [data-review-scope="run"][data-run-id="dev-a"]')
            page.locator('#chatDetail [data-review-scope="run"][data-run-id="dev-a"]').click()
            page.wait_for_selector("#reviewCampaignTable")
            _wait_review_summary(page, "1 campagne")
            assert page.locator(f'#reviewCampaignTable tbody tr[data-campaign-id="{ids["accepted"]}"]').count() == 1
            chips_text = _norm_text(page.locator("#reviewActiveScopes").inner_text())
            assert "Chat: th-alpha" in chips_text and "Task Unit: dev-a" in chips_text, chips_text
            page.locator("#reviewReset").click()
            _wait_review_summary(page, "4 campagne")

            # Filtri data e "Tutto lo storico".
            now_utc = datetime.now(timezone.utc)
            from_date = (now_utc - timedelta(days=2)).strftime("%Y-%m-%d")
            to_date = (now_utc + timedelta(days=1)).strftime("%Y-%m-%d")
            future_date = (now_utc + timedelta(days=3)).strftime("%Y-%m-%d")
            page.locator("#reviewFrom").fill(from_date)
            page.locator("#reviewTo").fill(to_date)
            _act_wait_review_response(page, lambda: page.locator("#reviewApply").click())
            _wait_review_summary(page, "4 campagne")
            page.locator("#reviewFrom").fill(future_date)
            page.locator("#reviewTo").fill("")
            _act_wait_review_response(page, lambda: page.locator("#reviewApply").click())
            page.wait_for_selector("#reviewEmptyState")
            _wait_review_summary(page, "0 campagne")
            page.locator("#reviewEmptyReset").click()
            _wait_review_summary(page, "4 campagne")
            page.locator("#filterDays").select_option("")
            _wait_review_summary(page, "5 campagne")
            assert page.locator(f'#reviewCampaignTable tbody tr[data-campaign-id="{ids["old"]}"]').count() == 1
            assert kpi_value("acceptance") == "66,7%" and "2/3 chiuse" in kpi_sub("acceptance"), kpi_sub("acceptance")
            all_costs = _cost_rows(page)
            assert all_costs["EUR"][0] == "350" and abs(_parse_intl_money(all_costs["EUR"][1]) - 0.0035) < 1e-9, all_costs
            assert all_costs["USD"][0] == "250" and abs(_parse_intl_money(all_costs["USD"][1]) - 0.005) < 1e-9, all_costs
            _assert_percentages_valid(page.locator("#content"), "all history")
            page.locator("#filterDays").select_option("30")
            _wait_review_summary(page, "4 campagne")
            assert page.locator(f'#reviewCampaignTable tbody tr[data-campaign-id="{ids["old"]}"]').count() == 0

            # T38: parità UI/HTTP/CLI per CSV campagne, CSV difetti e JSON.
            _act_wait_review_response(page, lambda: page.locator("#reviewReset").click())
            _wait_review_summary(page, "4 campagne")
            cli_env = os.environ.copy()
            cli_env["CODEX_HOME"] = str(home)
            exported: dict[str, bytes] = {}
            for fmt in ["reviews.csv", "review-findings.csv", "reviews.json"]:
                http_resp = page.request.get(f"{url}/api/export/{fmt}?days=30")
                assert http_resp.status == 200, (fmt, http_resp.status)
                http_bytes = http_resp.body()
                exported[fmt] = http_bytes
                with page.expect_download(timeout=8000) as dl_info:
                    page.locator(f'[data-review-export="{fmt}"]').click()
                download = dl_info.value
                ui_path = root / f"ui-{fmt}"
                download.save_as(str(ui_path))
                assert download.suggested_filename == fmt, download.suggested_filename
                assert ui_path.read_bytes() == http_bytes, f"Export UI {fmt} diverso da HTTP"
                cli_path = root / f"cli-{fmt}"
                cli_proc = subprocess.run(
                    ["node", str(PLUGIN_CLI), "analytics", "export", fmt, "--days", "30", "--out", str(cli_path)],
                    cwd=str(root_a), env=cli_env, capture_output=True, text=True, timeout=60,
                )
                assert cli_proc.returncode == 0, f"CLI export {fmt} fallito: {cli_proc.stderr}"
                assert cli_path.read_bytes() == http_bytes, f"Export CLI {fmt} diverso da HTTP"
                page.wait_for_timeout(120)

            reviews_csv_text = exported["reviews.csv"].decode("utf-8")
            assert "\r\n" in reviews_csv_text
            reviews_csv_rows = list(csv.DictReader(io.StringIO(reviews_csv_text)))
            header = reviews_csv_text.split("\r\n", 1)[0].split(",")
            assert header.count("tokens") == 1 and header.count("observed") == 1, header
            assert len(reviews_csv_rows) == 6, len(reviews_csv_rows)
            by_campaign: dict[str, list[dict]] = {}
            for row in reviews_csv_rows:
                by_campaign.setdefault(row["campaignId"], []).append(row)
            assert set(by_campaign) == {ids["accepted"], ids["incomplete"], ids["paused"], ids["pending"]}
            acc_rows = by_campaign[ids["accepted"]]
            assert len(acc_rows) == 2 and {r["currency"] for r in acc_rows} == {"EUR", "USD"}, acc_rows
            assert sum(int(r["campaignCount"]) for r in acc_rows) == 1
            by_cur = {r["currency"]: r for r in acc_rows}
            assert by_cur["EUR"]["tokens"] == "300" and by_cur["EUR"]["observed"] == "0.003" and by_cur["EUR"]["coverage"] == "1" and by_cur["EUR"]["complete"] == "true"
            assert by_cur["USD"]["tokens"] == "150" and by_cur["USD"]["observed"] == "0.003" and by_cur["USD"]["coverage"] == "1" and by_cur["USD"]["complete"] == "true"
            assert all(r["state"] == "accepted" and r["quality"] == "complete" for r in acc_rows)
            paused_rows = by_campaign[ids["paused"]]
            assert len(paused_rows) == 2 and {r["currency"] for r in paused_rows} == {"", "EUR"}
            assert sum(int(r["campaignCount"]) for r in paused_rows) == 1
            paused_by_cur = {r["currency"]: r for r in paused_rows}
            assert paused_by_cur["EUR"]["tokens"] == "50" and paused_by_cur["EUR"]["observed"] == "0.0005" and paused_by_cur["EUR"]["coverage"] == "0.5" and paused_by_cur["EUR"]["complete"] == "false"
            assert paused_by_cur[""]["tokens"] == "100" and paused_by_cur[""]["observed"] == "" and paused_by_cur[""]["complete"] == "false"
            inc_rows = by_campaign[ids["incomplete"]]
            assert len(inc_rows) == 1 and inc_rows[0]["state"] == "incomplete" and inc_rows[0]["currency"] == "" and inc_rows[0]["tokens"] == "100" and inc_rows[0]["observed"] == "" and inc_rows[0]["complete"] == "false"
            pend_rows = by_campaign[ids["pending"]]
            assert len(pend_rows) == 1 and pend_rows[0]["state"] == "unknown" and pend_rows[0]["tokens"] == "" and pend_rows[0]["observed"] == "" and pend_rows[0]["complete"] == "false"
            assert "C-ACC-A" not in reviews_csv_text and str(root) not in reviews_csv_text

            findings_csv_text = exported["review-findings.csv"].decode("utf-8")
            findings_rows = list(csv.DictReader(io.StringIO(findings_csv_text)))
            findings_header = findings_csv_text.split("\r\n", 1)[0].split(",")
            assert "tokens" not in findings_header and "observed" not in findings_header, findings_header
            assert len(findings_rows) == 4, len(findings_rows)
            assert len({r["findingId"] for r in findings_rows}) == 4, "Difetti duplicati nell'export"
            acc_findings = {r["findingId"]: r for r in findings_rows if r["campaignId"] == ids["accepted"]}
            assert set(acc_findings) == {fids["f1"], fids["f2"], fids["f3"]}, set(acc_findings)
            assert acc_findings[fids["f1"]]["attemptCount"] == "1" and acc_findings[fids["f1"]]["status"] == "verified_fixed"
            assert acc_findings[fids["f2"]]["attemptCount"] == "2" and acc_findings[fids["f2"]]["status"] == "verified_fixed"
            assert acc_findings[fids["f3"]]["attemptCount"] == "1" and acc_findings[fids["f3"]]["initial"] == "late_missed" and acc_findings[fids["f3"]]["lateCause"] == "late_missed" and acc_findings[fids["f3"]]["round"] == "2"
            paused_finding = [r for r in findings_rows if r["campaignId"] == ids["paused"]]
            assert len(paused_finding) == 1 and paused_finding[0]["status"] == "first_seen"
            for raw in ["dev-a", "rev-a-1", "fix-a-1", "pending-ghost-a", "paused-b-run"]:
                assert raw not in findings_csv_text, f"ID run grezzo esportato: {raw}"
            assert str(root) not in findings_csv_text

            json_data = json.loads(exported["reviews.json"].decode("utf-8"))
            assert json_data["schemaVersion"] == 1 and json_data["total"] == 4 and len(json_data["campaigns"]) == 4
            assert {c["campaignId"] for c in json_data["campaigns"]} == {ids["accepted"], ids["incomplete"], ids["paused"], ids["pending"]}
            api_kpis = page.request.get(f"{url}/api/reviews?days=30&page=1&pageSize=25").json()["kpis"]
            assert json_data["kpis"] == api_kpis, "KPI reviews.json diversi da /api/reviews"
            json_text = exported["reviews.json"].decode("utf-8")
            assert str(root) not in json_text and "pending-ghost-a" not in json_text
            json_acc = next(c for c in json_data["campaigns"] if c["campaignId"] == ids["accepted"])
            json_acc_costs = {c["currency"]: c for c in json_acc["costs"]}
            assert abs(json_acc_costs["EUR"]["observed"] - 0.003) < 1e-9 and json_acc_costs["EUR"]["tokens"] == 300
            assert abs(json_acc_costs["USD"]["observed"] - 0.003) < 1e-9 and json_acc_costs["USD"]["tokens"] == 150
            json_paused = next(c for c in json_data["campaigns"] if c["campaignId"] == ids["paused"])
            assert any(c["currency"] is None and c["observed"] is None and c["tokens"] == 100 for c in json_paused["costs"])
            assert any(c["currency"] == "EUR" and abs(c["observed"] - 0.0005) < 1e-9 for c in json_paused["costs"])

            # Modalità Demo read-only: viste, filtro, dettaglio ed export locale senza rete.
            export_before_demo = len(export_requests)
            page.locator("#demoModeToggle").check()
            page.wait_for_selector("#demoBanner:not(.hidden)")
            _wait_review_summary(page, "2 campagne")
            assert "MODALITÀ DEMO" in _norm_text(page.locator("#demoBanner").inner_text())
            demo_rows = page.locator("#reviewCampaignTable tbody tr")
            assert demo_rows.count() == 2
            assert {demo_rows.nth(i).get_attribute("data-campaign-id") for i in range(2)} == {"demo-open", "demo-done"}
            assert kpi_value("acceptance") == "100,0%" and "1/1 chiuse" in kpi_sub("acceptance")
            demo_cost_text = _norm_text(page.locator("#reviewCostTable").inner_text())
            assert ("USD" in demo_cost_text or "$" in demo_cost_text) and "valuta mancante" in demo_cost_text, demo_cost_text
            page.locator("#reviewState").select_option("paused")
            _wait_review_summary(page, "1 campagne")
            assert page.locator('#reviewCampaignTable tbody tr[data-campaign-id="demo-open"]').count() == 1
            assert kpi_value("acceptance") == "N/D"
            page.locator('[data-review-campaign="demo-open"]').click()
            page.wait_for_selector("#reviewDetailDialog[open]")
            page.wait_for_selector("#reviewDetailFindings")
            demo_detail = _norm_text(page.locator("#reviewDetailBody").inner_text())
            assert "demo-open" in _norm_text(page.locator("#reviewDetailTitle").inner_text())
            assert "demo-A" in demo_detail and "Sospesa" in demo_detail and "paused" in demo_detail, demo_detail[:400]
            assert "unknown_cost" in demo_detail and "Costo sconosciuto" in demo_detail
            page.keyboard.press("Escape")
            page.wait_for_function("!document.getElementById('reviewDetailDialog').open")
            with page.expect_download(timeout=8000) as demo_csv_info:
                page.locator('[data-review-export="reviews.csv"]').click()
            demo_csv_path = root / "demo-reviews.csv"
            demo_csv_info.value.save_as(str(demo_csv_path))
            demo_csv_text = demo_csv_path.read_text(encoding="utf-8")
            assert "demo-open" in demo_csv_text and "demo-done" not in demo_csv_text, demo_csv_text[:200]
            page.locator("#reviewReset").click()
            _wait_review_summary(page, "2 campagne")
            with page.expect_download(timeout=8000) as demo_json_info:
                page.locator('[data-review-export="reviews.json"]').click()
            demo_json_path = root / "demo-reviews.json"
            demo_json_info.value.save_as(str(demo_json_path))
            demo_json = json.loads(demo_json_path.read_text(encoding="utf-8"))
            assert demo_json["total"] == 2 and {c["campaignId"] for c in demo_json["campaigns"]} == {"demo-open", "demo-done"}
            with page.expect_download(timeout=8000) as demo_findings_info:
                page.locator('[data-review-export="review-findings.csv"]').click()
            demo_findings_path = root / "demo-findings.csv"
            demo_findings_info.value.save_as(str(demo_findings_path))
            assert "demo-A" in demo_findings_path.read_text(encoding="utf-8")
            assert len(export_requests) == export_before_demo, "In Demo non devono partire export HTTP"
            page.locator("#demoModeToggle").uncheck()
            page.wait_for_selector("#demoBanner.hidden", state="attached")
            _wait_review_summary(page, "4 campagne")
            _act_wait_review_response(page, lambda: page.locator("#reviewReset").click())
            _wait_review_summary(page, "4 campagne")
            assert len(export_requests) == export_before_demo

            # T36: tre viewport, tutte le viste senza overflow, dettaglio e menu mobile.
            for width, height in VIEWPORTS:
                page.set_viewport_size({"width": width, "height": height})
                page.wait_for_timeout(120)
                for view in ["overview", "chats", "projects", "models", "tasks", "costs",
                             "orchestration", "recommendations", "settings", "reviews"]:
                    _open_view(page, view)
                    _assert_no_overflow(page, f"{view} {width}x{height}")
                    if width <= 900:
                        menu_state = page.evaluate("getComputedStyle(document.getElementById('navList')).display")
                        assert menu_state == "none", f"Il menu deve collassare dopo la navigazione ({view})"
                        assert page.locator("#btnMenuToggle").get_attribute("aria-expanded") == "false"
                page.wait_for_selector(f'[data-review-campaign="{ids["accepted"]}"]')
                page.locator(f'[data-review-campaign="{ids["accepted"]}"]').click()
                page.wait_for_selector("#reviewDetailDialog[open]")
                page.wait_for_selector("#reviewDetailFindings")
                page.wait_for_timeout(150)
                _assert_no_overflow(page, f"dettaglio {width}x{height}")
                rect = page.evaluate("""() => {
                    const r = document.getElementById('reviewDetailDialog').getBoundingClientRect();
                    return [r.left, r.right, r.top, r.bottom, window.innerWidth, window.innerHeight];
                }""")
                assert rect[0] >= -1 and rect[2] >= -1 and rect[1] <= rect[4] + 1 and rect[3] <= rect[5] + 1, rect
                page.keyboard.press("Escape")
                page.wait_for_function("!document.getElementById('reviewDetailDialog').open")

            # Tastiera su mobile: menu, voce Review Loop e collasso.
            page.set_viewport_size({"width": 390, "height": 850})
            page.wait_for_timeout(120)
            page.locator("#btnMenuToggle").focus()
            page.keyboard.press("Enter")
            page.wait_for_timeout(80)
            assert page.locator("#btnMenuToggle").get_attribute("aria-expanded") == "true"
            assert page.evaluate("getComputedStyle(document.getElementById('navList')).display") != "none"
            page.locator('button[data-view="reviews"]').focus()
            page.keyboard.press("Enter")
            page.wait_for_selector("#reviewCampaignTable")
            page.wait_for_timeout(120)
            assert page.locator("#btnMenuToggle").get_attribute("aria-expanded") == "false"
            assert page.evaluate("getComputedStyle(document.getElementById('navList')).display") == "none"
            _assert_no_overflow(page, "mobile keyboard reviews")
            page.set_viewport_size({"width": 1440, "height": 850})
            browser.close()
        assert not console_errors, f"Errori console Review Loop: {console_errors}"
        assert not page_errors, f"Eccezioni pagina Review Loop: {page_errors}"
        assert not bad_responses, f"Risposte HTTP >= 400 Review Loop: {bad_responses}"
        result["reviewsChecked"] = True
        result["reviewViewports"] = [f"{w}x{h}" for w, h in VIEWPORTS]
        result["reviewsImportMs"] = round(float(info.get("importMs") or 0), 1)
    finally:
        _stop_review_fixture(proc)


def verify_review_empty(tmp_root: Path, result: dict) -> None:
    """Dataset privo di campagne: stato vuoto, istruzioni e export senza righe fittizie."""
    root = tmp_root / "reviews-empty"
    root.mkdir()
    proc, info, _home = _start_review_fixture(root, "empty")
    url = info["url"]
    console_errors: list[str] = []
    page_errors: list[str] = []
    bad_responses: list[str] = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1440, "height": 850}, accept_downloads=True)
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda exc: page_errors.append(str(exc)))
            page.on("response", lambda resp: bad_responses.append(f"{resp.status} {resp.url}") if resp.status >= 400 else None)
            page.goto(url, wait_until="networkidle")
            page.wait_for_selector("text=Conversazioni principali")
            _open_view(page, "reviews")
            page.wait_for_selector("#reviewEmptyState")
            empty_text = _norm_text(page.locator("#reviewEmptyState").inner_text())
            for token in ["Nessuna campagna Review Loop disponibile", "reviewLoop", "cxo analytics sync", "Tutto lo storico"]:
                assert token in empty_text, f"Stato vuoto incompleto ({token}): {empty_text}"
            api_empty = page.request.get(f"{url}/api/reviews?days=30")
            assert api_empty.status == 200
            payload = api_empty.json()
            assert payload["total"] == 0 and payload["campaigns"] == [] and payload["kpis"]["acceptance"]["value"] is None
            reviews_csv = page.request.get(f"{url}/api/export/reviews.csv?days=30")
            assert reviews_csv.status == 200
            rows = [line for line in reviews_csv.text().splitlines() if line.strip()]
            assert len(rows) == 1 and "tokens" in rows[0] and "campaignId" in rows[0], rows
            findings_csv = page.request.get(f"{url}/api/export/review-findings.csv?days=30")
            assert findings_csv.status == 200
            frows = [line for line in findings_csv.text().splitlines() if line.strip()]
            assert len(frows) == 1 and "findingId" in frows[0], frows
            reviews_json = page.request.get(f"{url}/api/export/reviews.json?days=30").json()
            assert reviews_json["total"] == 0 and reviews_json["campaigns"] == []
            with page.expect_download(timeout=8000) as dl_info:
                page.locator('[data-review-export="reviews.csv"]').click()
            dl_path = root / "empty-reviews.csv"
            dl_info.value.save_as(str(dl_path))
            assert [line for line in dl_path.read_text(encoding="utf-8").splitlines() if line.strip()] == rows
            browser.close()
        assert not console_errors, f"Errori console stato vuoto: {console_errors}"
        assert not page_errors, f"Eccezioni pagina stato vuoto: {page_errors}"
        assert not bad_responses, f"Risposte HTTP >= 400 stato vuoto: {bad_responses}"
        result["reviewEmptyChecked"] = True
    finally:
        _stop_review_fixture(proc)


def verify_review_load(tmp_root: Path, result: dict) -> None:
    """Prova di carico locale con 1.000 campagne sintetiche: import, filtro e apertura vista."""
    root = tmp_root / "reviews-load"
    root.mkdir()
    proc, info, _home = _start_review_fixture(root, "load", {"TEST_LOAD_COUNT": "1000"})
    url = info["url"]
    assert info["count"] == 1000, info.get("count")
    console_errors: list[str] = []
    page_errors: list[str] = []
    bad_responses: list[str] = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1440, "height": 850})
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda exc: page_errors.append(str(exc)))
            page.on("response", lambda resp: bad_responses.append(f"{resp.status} {resp.url}") if resp.status >= 400 else None)

            api_start = time.perf_counter()
            api_resp = page.request.get(f"{url}/api/reviews?days=30&state=unknown&page=1&pageSize=25")
            api_ms = (time.perf_counter() - api_start) * 1000.0
            assert api_resp.status == 200
            api_data = api_resp.json()
            assert api_data["total"] == 1000 and len(api_data["campaigns"]) == 25, api_data["total"]

            page.goto(url, wait_until="networkidle")
            page.wait_for_selector("text=Conversazioni principali")
            open_start = time.perf_counter()
            page.locator('button[data-view="reviews"]').click()
            page.wait_for_selector("#reviewCampaignTable")
            page.wait_for_function(
                "(frag) => (document.querySelector('#reviewSummaryCount')?.textContent || '').includes(frag)",
                arg="1000 campagne",
            )
            open_ms = (time.perf_counter() - open_start) * 1000.0
            summary = _norm_text(page.locator("#reviewSummaryCount").inner_text())
            assert "1000 campagne" in summary and "pagina 1 di 40" in summary, summary
            rows = page.locator("#reviewCampaignTable tbody tr")
            assert rows.count() == 25, rows.count()
            assert page.locator("#reviewPrev").is_disabled()
            assert not page.locator("#reviewNext").is_disabled()
            first_before = rows.nth(0).get_attribute("data-campaign-id")
            _assert_no_overflow(page, "load 1440x850")

            ui_filter_start = time.perf_counter()
            page.locator("#reviewPageSize").select_option("50")
            page.wait_for_function(
                "(frag) => (document.querySelector('#reviewSummaryCount')?.textContent || '').includes(frag)",
                arg="pagina 1 di 20",
            )
            ui_filter_ms = (time.perf_counter() - ui_filter_start) * 1000.0
            assert page.locator("#reviewCampaignTable tbody tr").count() == 50
            page.locator("#reviewNext").click()
            page.wait_for_function(
                "(frag) => (document.querySelector('#reviewSummaryCount')?.textContent || '').includes(frag)",
                arg="pagina 2 di 20",
            )
            assert not page.locator("#reviewPrev").is_disabled()
            first_after = page.locator("#reviewCampaignTable tbody tr").nth(0).get_attribute("data-campaign-id")
            assert first_after != first_before
            page.locator("#reviewCampaignTable tbody tr").nth(0).locator("[data-review-campaign]").click()
            page.wait_for_selector("#reviewDetailDialog[open]")
            page.wait_for_selector("#reviewDetailProofs")
            detail_text = _norm_text(page.locator("#reviewDetailBody").inner_text())
            assert "Cronologia per round" in detail_text and "Tabella delle prove disponibili" in detail_text
            page.keyboard.press("Escape")
            page.wait_for_function("!document.getElementById('reviewDetailDialog').open")
            browser.close()
        assert not console_errors, f"Errori console carico 1000: {console_errors}"
        assert not page_errors, f"Eccezioni pagina carico 1000: {page_errors}"
        assert not bad_responses, f"Risposte HTTP >= 400 carico 1000: {bad_responses}"
        import_ms = float(info.get("importMs") or 0)
        assert import_ms < 60000, f"Importazione 1.000 campagne troppo lenta: {import_ms:.1f} ms"
        assert open_ms < 10000, f"Apertura vista con 1.000 campagne troppo lenta: {open_ms:.1f} ms"
        assert api_ms < 5000, f"Filtro API con 1.000 campagne troppo lento: {api_ms:.1f} ms"
        assert ui_filter_ms < 10000, f"Filtro UI con 1.000 campagne troppo lento: {ui_filter_ms:.1f} ms"
        result["load1000"] = {
            "campaigns": 1000,
            "importMs": round(import_ms, 1),
            "apiFilterMs": round(api_ms, 1),
            "openViewMs": round(open_ms, 1),
            "uiFilterMs": round(ui_filter_ms, 1),
        }
    finally:
        _stop_review_fixture(proc)


def main() -> int:
    def parse_it_money(text: str) -> float:
        cleaned = text.replace("−", "-").replace("\xa0", "").replace("\u202f", "").replace(" ", "")
        cleaned = re.sub(r"[^0-9,.\-]", "", cleaned)
        cleaned = cleaned.replace(".", "").replace(",", ".")
        return float(cleaned)

    def parse_it_pct(text: str) -> float:
        cleaned = re.sub(r"[^0-9,.\-]", "", text.replace("\xa0", "").replace("\u202f", "").replace(" ", ""))
        return float(cleaned.replace(",", "."))

    with tempfile.TemporaryDirectory(prefix="cxo-pw-test-") as tmp:
        codex_home = str(Path(tmp) / ".codex")
        Path(codex_home).mkdir(parents=True, exist_ok=True)
        env = os.environ.copy()
        env["TEST_CODEX_HOME"] = codex_home
        env["TEST_SERVER_PATH"] = str(PLUGIN_SERVER)

        proc = subprocess.Popen(
            ["node", "--input-type=module", "-e", BOOTSTRAP_JS],
            env=env,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        try:
            line = proc.stdout.readline().strip()
            if not line:
                err = proc.stderr.read()
                raise RuntimeError(f"Server non avviato: {err}")
            info = json.loads(line)
            url = info["url"]

            console_errors: list[str] = []
            page_errors: list[str] = []
            bad_responses: list[str] = []

            with sync_playwright() as p:
                browser = p.chromium.launch(headless=True)
                page = browser.new_page(viewport={"width": 1440, "height": 900})
                page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
                page.on("pageerror", lambda exc: page_errors.append(str(exc)))
                page.on("response", lambda resp: bad_responses.append(f"{resp.status} {resp.url}") if resp.status >= 400 else None)

                page.goto(url, wait_until="networkidle")
                page.wait_for_selector("text=Conversazioni principali")

                # 1. Panoramica: 1 conversazione principale, 5 subagenti e valute miste separate
                ov_text = page.locator("#content").inner_text()
                assert "Conversazioni principali" in ov_text, ov_text
                assert "5 subagenti" in ov_text, ov_text
                assert "€" in ov_text and ("$" in ov_text or "USD" in ov_text), f"Valute miste devono mostrare sia EUR sia USD:\n{ov_text}"
                assert "conversione non configurata" in ov_text, ov_text

                # 2. Naviga tutte le 9 viste
                tabs = [
                    "overview", "chats", "projects", "models",
                    "tasks", "costs", "orchestration", "recommendations", "settings",
                ]
                for tab in tabs:
                    page.locator(f'button[data-view="{tab}"]').click()
                    page.wait_for_timeout(200)

                # 3. Verifica Chats con filtro 30 giorni vs Tutto lo storico (REV6-05)
                page.locator('button[data-view="chats"]').click()
                page.wait_for_selector('button[data-chat-id="pw-main"]')
                page.locator('button[data-chat-id="pw-main"]').click()
                page.wait_for_selector("#chatDetail:not(.hidden)")
                det30 = page.locator("#chatDetail").inner_text()
                assert "200 token" in det30, f"Atteso 200 token a 30gg nel dettaglio, trovato:\n{det30}"
                assert "270 token" not in det30, f"Non deve comparire 270 a 30gg:\n{det30}"

                # Passa a "Tutto lo storico"
                page.locator("#filterDays").select_option("")
                page.wait_for_timeout(250)
                page.wait_for_selector('button[data-chat-id="pw-main"]')
                page.locator('button[data-chat-id="pw-main"]').click()
                page.wait_for_selector("#chatDetail:not(.hidden)")
                det_all = page.locator("#chatDetail").inner_text()
                assert "270 token" in det_all, f"Atteso 270 token su tutto lo storico, trovato:\n{det_all}"

                # 4. Verifica vista Modelli (REV6-01, REV6-02, REV7-03/07)
                page.locator("#filterDays").select_option("30")
                page.locator('button[data-view="models"]').click()
                page.wait_for_selector("#content td:has-text('gpt-6.3-astra')")
                mod_text = page.locator("#content").inner_text()
                assert "initial" in mod_text, mod_text
                assert "0,0028" in mod_text, f"Atteso costo/succ. 0,0028 EUR nella vista Modelli:\n{mod_text}"
                assert "100,0% (1/1)" in mod_text, f"Attesa copertura economica 100,0% (1/1):\n{mod_text}"
                assert "5/5" in mod_text, f"Atteso feedback 5/5 nella vista Modelli:\n{mod_text}"

                # 5. Verifica vista Progetti (EUR + MIXED)
                page.locator('button[data-view="projects"]').click()
                page.wait_for_selector("text=Alpha EUR")
                proj_text = page.locator("#content").inner_text()
                assert "€" in proj_text, f"Atteso simbolo € per Alpha EUR:\n{proj_text}"
                assert "Beta Mixed" in proj_text, proj_text

                # 6. Verifica coerenza economica tra Modelli e Costi (per_verified_task) + export CSV/JSON
                costs_resp = page.request.get(f"{url}/api/costs?days=30&mode=per_verified_task&baseline=openai-gpt-6-3-astra")
                assert costs_resp.status == 200
                costs_json = costs_resp.json()
                assert costs_json["economics"]["verifiedTasks"] == 1
                assert costs_json["economics"]["costedVerifiedTasks"] == 1
                assert costs_json["economics"]["strategyCost"] == 0.0028
                assert costs_json["economics"]["taskCostCoveragePct"] == 100.0
                csv_resp = page.request.get(f"{url}/api/export/csv?days=30")
                assert csv_resp.status == 200 and "gpt-6.3-astra" in csv_resp.text()
                strategies_resp = page.request.get(f"{url}/api/export/strategies.csv?days=30")
                assert strategies_resp.status == 200 and strategies_resp.text() == csv_resp.text()
                models_csv_resp = page.request.get(f"{url}/api/export/models.csv?days=30")
                assert models_csv_resp.status == 200 and "provider,model,effort" in models_csv_resp.text()
                assert "strategy_tokens" in csv_resp.text() and "executed_paths" in csv_resp.text()
                json_resp = page.request.get(f"{url}/api/export/json?days=30")
                assert json_resp.status == 200 and json_resp.json().get("models") is not None

                # 6b. REV10-06/07 e REV11: tabella Costi per_verified_task sullo stesso campione,
                # indicatori canonici separati (osservato / effettivo / attività in corso),
                # relazioni matematiche sui valori renderizzati, coerenza degli N/D e KPI
                # osservato invariato al cambio di baseline (anche incompatibile).
                page.locator("#filterDays").select_option("")
                page.wait_for_timeout(200)
                page.locator('button[data-view="costs"]').click()
                page.wait_for_timeout(200)
                page.locator("#costModeSelect").select_option("per_verified_task")
                page.wait_for_timeout(300)
                page.locator("#filterBaseline").select_option("gammaprov-gamma-base")
                page.wait_for_timeout(300)

                costs_table_text = page.locator("#content").inner_text()
                assert "Costo corrente (campione)" in costs_table_text, costs_table_text
                assert "Costo alternativo (campione)" in costs_table_text, costs_table_text
                assert "Spesa attività in corso" in costs_table_text, costs_table_text
                assert "Costo effettivo per task verificato" in costs_table_text, costs_table_text

                api_costs = page.request.get(f"{url}/api/costs?mode=per_verified_task&baseline=gammaprov-gamma-base")
                assert api_costs.status == 200
                costs_api_json = api_costs.json()
                gamma_comp = next(c for c in costs_api_json["comparisons"] if c["baseline"] == "gammaprov-gamma-base")
                econ = costs_api_json["economics"]
                assert econ["activeCost"] == 0.0005, econ
                assert econ["activeTasks"] == 1
                assert econ["verifiedTasks"] == 4
                assert econ["costedVerifiedTasks"] == 4
                assert econ["verifiedTaskCoveragePct"] == 100.0
                assert econ["concludedTasks"] == 6
                assert econ["costedStrategyTasks"] == 5
                assert econ["unpricedConcludedRuns"] == 1
                assert econ["strategyCoveragePct"] == 83.3
                assert abs(econ["observedStrategyCost"] - 0.00778) < 1e-9, econ
                assert econ["observedStrategyCurrency"] == "EUR"
                assert econ["effectiveStrategyCost"] is None, "Una esecuzione conclusa senza prezzo rende N/D il costo effettivo"
                # KPI canonico della vista Costi, indipendente dalla baseline.
                assert costs_api_json["observed"]["currency"] == "EUR"
                assert abs(costs_api_json["observed"]["strategyCost"] - 0.00778) < 1e-9
                assert abs(costs_api_json["observed"]["costPerVerifiedTask"] - 0.001945) < 1e-9
                assert costs_api_json["observed"]["effectiveStrategyCost"] is None
                assert costs_api_json["observed"]["effectiveCostPerVerifiedTask"] is None
                assert costs_api_json["observed"]["strategyCoveragePct"] == 83.3
                assert costs_api_json["observed"]["unpricedConcludedRuns"] == 1
                assert gamma_comp["comparableRuns"] == 3
                assert gamma_comp["comparableVerifiedTasks"] == 2
                assert gamma_comp["comparableStoppedRuns"] == 1
                assert gamma_comp["comparisonTaskCoveragePct"] == 60.0
                assert abs(gamma_comp["observedCostPerVerifiedTask"] - 0.001945) < 1e-9, gamma_comp
                assert gamma_comp["observedCurrency"] == "EUR"
                assert gamma_comp["comparisonCurrency"] == "EUR"
                assert abs(gamma_comp["comparableActualCostPerVerifiedTask"] - 0.0024) < 1e-9, gamma_comp
                assert abs(gamma_comp["comparableBaselineCostPerVerifiedTask"] - 0.004) < 1e-9, gamma_comp
                assert abs(gamma_comp["savingsAbsolute"] - 0.0016) < 1e-9, gamma_comp
                assert gamma_comp["savingsPct"] == 40.0, gamma_comp
                assert abs(gamma_comp["observedCostPerVerifiedTask"] - gamma_comp["comparableActualCostPerVerifiedTask"]) > 1e-6

                observed_text_gamma = page.locator("#observedCostPerVerifiedTask").inner_text()
                active_text_gamma = page.locator("#activeSpend").inner_text()
                observed_ui = parse_it_money(observed_text_gamma)
                active_ui = parse_it_money(active_text_gamma)
                assert abs(observed_ui - 0.001945) <= 2e-6, f"Costo osservato renderizzato errato: {observed_ui}"
                assert "€" in observed_text_gamma, f"Valuta EUR mancante nel KPI osservato: {observed_text_gamma}"
                assert abs(active_ui - 0.0005) <= 2e-6, f"Spesa attività in corso renderizzata errata: {active_ui}"
                effective_text = page.locator("#effectiveStrategyCostPerVerifiedTask").inner_text()
                assert "N/D" in effective_text, f"Costo effettivo atteso N/D: {effective_text}"
                content_gamma = page.locator("#content").inner_text()
                assert "Copertura strategia 83,3%" in content_gamma, content_gamma
                assert "1 esecuzioni concluse senza costo completo" in content_gamma, content_gamma

                def verify_cost_rows() -> tuple[int, dict]:
                    rows = page.locator("#costComparisonTable tbody tr")
                    checked = 0
                    found = {}
                    for i in range(rows.count()):
                        row = rows.nth(i)
                        scenario = row.locator("td").nth(0).inner_text()
                        baseline_key = row.get_attribute("data-baseline")
                        actual_txt = row.locator('[data-col="actual"]').inner_text()
                        baseline_txt = row.locator('[data-col="baseline"]').inner_text()
                        savings_txt = row.locator('[data-col="savings"]').inner_text()
                        pct_txt = row.locator('[data-col="savings-pct"]').inner_text()
                        coverage_txt = row.locator('[data-col="coverage"]').inner_text()
                        cells = (actual_txt, baseline_txt, savings_txt, pct_txt)
                        nd_flags = ["N/D" in t for t in cells]
                        # T09: nessuna riga può mostrare percentuale numerica con importi N/D.
                        assert all(nd_flags) or not any(nd_flags), (
                            f"[{scenario}] incoerenza N/D nella tabella Costi: "
                            f"{actual_txt} | {baseline_txt} | {savings_txt} | {pct_txt}"
                        )
                        found[baseline_key] = {
                            "scenario": scenario, "cells": cells, "coverage": coverage_txt,
                            "all_nd": all(nd_flags),
                        }
                        if all(nd_flags):
                            continue
                        actual_v = parse_it_money(actual_txt)
                        baseline_v = parse_it_money(baseline_txt)
                        savings_v = parse_it_money(savings_txt)
                        pct_v = parse_it_pct(pct_txt)
                        # Costo alternativo - costo corrente = risparmio assoluto (tolleranza di arrotondamento UI).
                        assert abs((baseline_v - actual_v) - savings_v) <= 5e-6, (
                            f"[{scenario}] costo alternativo - costo corrente != risparmio: {baseline_txt} - {actual_txt} != {savings_txt}"
                        )
                        # Risparmio assoluto / costo alternativo = risparmio percentuale.
                        if baseline_v > 0:
                            expected_pct = round(savings_v / baseline_v * 100, 1)
                            assert abs(expected_pct - pct_v) <= 0.25, (
                                f"[{scenario}] risparmio assoluto / costo alternativo != percentuale: {expected_pct} vs {pct_txt}"
                            )
                        checked += 1
                    return checked, found

                checked_numeric_rows, found_rows = verify_cost_rows()
                assert checked_numeric_rows >= 1, "Nessuna riga numerica verificata nella tabella Costi"
                gamma_row = found_rows.get("gammaprov-gamma-base")
                assert gamma_row is not None and not gamma_row["all_nd"], "Riga dello scenario Gamma non trovata o N/D"
                actual_v = parse_it_money(gamma_row["cells"][0])
                baseline_v = parse_it_money(gamma_row["cells"][1])
                savings_v = parse_it_money(gamma_row["cells"][2])
                pct_v = parse_it_pct(gamma_row["cells"][3])
                assert abs(actual_v - 0.0024) <= 2e-6, f"Riga Gamma: costo corrente {gamma_row['cells'][0]}"
                assert abs(baseline_v - 0.004) <= 2e-6, f"Riga Gamma: costo alternativo {gamma_row['cells'][1]}"
                assert abs(savings_v - 0.0016) <= 2e-6, f"Riga Gamma: risparmio {gamma_row['cells'][2]}"
                assert abs(pct_v - 40.0) <= 0.2, f"Riga Gamma: percentuale {gamma_row['cells'][3]}"
                assert "60,0%" in gamma_row["coverage"] and "3/5 task" in gamma_row["coverage"], (
                    f"Riga Gamma: copertura {gamma_row['coverage']}"
                )

                # T10: cambio baseline nell'interfaccia -> KPI osservato e spesa in corso invariati.
                page.locator("#filterBaseline").select_option("sol-medium")
                page.wait_for_timeout(350)
                assert page.locator("#observedCostPerVerifiedTask").inner_text() == observed_text_gamma, (
                    "Il KPI del costo osservato deve restare invariato al cambio baseline"
                )
                assert page.locator("#activeSpend").inner_text() == active_text_gamma
                checked_sol, found_sol = verify_cost_rows()
                sol_row = found_sol.get("sol-medium")
                assert sol_row is not None and sol_row["all_nd"], f"Baseline Sol in USD: riga attesa N/D, trovata {sol_row}"

                # REV11-03 / T06: baseline con SOLO un task interrotto confrontabile -> nessun risultato
                # verificato confrontabile, percentuale N/D e messaggio esplicito.
                page.locator("#filterBaseline").select_option("gammaprov-gamma-base-stop")
                page.wait_for_timeout(350)
                assert page.locator("#observedCostPerVerifiedTask").inner_text() == observed_text_gamma
                checked_stop, found_stop = verify_cost_rows()
                stop_row = found_stop.get("gammaprov-gamma-base-stop")
                assert stop_row is not None and stop_row["all_nd"], f"Baseline solo-stop: riga attesa N/D, trovata {stop_row}"
                assert "20,0%" in stop_row["coverage"] and "1/5 task" in stop_row["coverage"], (
                    f"Riga solo-stop: copertura attesa 20,0% (1/5 task), trovata {stop_row['coverage']}"
                )
                assert "Nessun risultato verificato confrontabile" in page.locator("#content").inner_text(), (
                    "Messaggio esplicito mancante per il campione senza risultati verificati confrontabili"
                )
                assert checked_sol >= 0 and checked_stop >= 0
                api_stop = page.request.get(f"{url}/api/costs?mode=per_verified_task&baseline=gammaprov-gamma-base-stop")
                stop_comp = next(c for c in api_stop.json()["comparisons"] if c["baseline"] == "gammaprov-gamma-base-stop")
                assert stop_comp["comparableRuns"] == 1
                assert stop_comp["comparableVerifiedTasks"] == 0
                assert stop_comp["savingsPct"] is None

                # Somma dei costi attribuiti alle categorie = costo globale del progetto Gamma.
                gamma_id = "proj:" + hashlib.sha256(b"gamma").hexdigest()[:16]
                def fetch_costs(**params) -> dict:
                    query = "&".join(f"{k}={v}" for k, v in params.items())
                    resp = page.request.get(f"{url}/api/costs?{query}")
                    assert resp.status == 200
                    return resp.json()
                g_all = fetch_costs(projectId=gamma_id, mode="constant_tokens")
                g_coding = fetch_costs(projectId=gamma_id, mode="constant_tokens", category="coding")
                g_writing = fetch_costs(projectId=gamma_id, mode="constant_tokens", category="writing")
                total_global = g_all["panels"]["apiEquivalent"]["amount"]
                sum_categories = g_coding["panels"]["apiEquivalent"]["amount"] + g_writing["panels"]["apiEquivalent"]["amount"]
                assert abs(total_global - 0.0045) < 1e-9, f"Totale Gamma atteso 0,0045 EUR, ottenuto {total_global}"
                assert abs(sum_categories - total_global) < 1e-9, (
                    f"Somma categorie ({sum_categories}) != costo globale ({total_global})"
                )

                # Ripristina il filtro a 30 giorni per le verifiche successive (Demo e responsive).
                page.locator('button[data-view="overview"]').click()
                page.wait_for_selector("text=Conversazioni principali")
                page.locator("#filterDays").select_option("30")
                page.wait_for_timeout(300)

                # 7. Verifica modalità Demo realmente read-only
                demo_toggle = page.locator("#demoModeToggle")
                demo_toggle.check()
                page.wait_for_timeout(200)
                page.locator('button[data-view="settings"]').click()
                page.wait_for_timeout(200)
                body_text = page.locator("body").inner_text()
                assert "MODALITÀ DEMO" in body_text or "Demo" in body_text
                assert page.locator("#btnSaveSettings").count() == 0 or page.locator("#btnSaveSettings").is_disabled()
                assert page.locator("#btnSavePricing").count() == 0 or page.locator("#btnSavePricing").is_disabled()
                assert page.locator("#btnPurgeAll").count() == 0 or page.locator("#btnPurgeAll").is_disabled()
                demo_toggle.uncheck()
                page.locator('button[data-view="overview"]').click()
                page.wait_for_selector("text=Conversazioni principali")

                # 8. Verifica responsive automatico su 3 viewport (1440, 1024, 390)
                for width, height in [(1440, 850), (1024, 850), (390, 850)]:
                    page.set_viewport_size({"width": width, "height": height})
                    page.wait_for_timeout(150)
                    overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth")
                    assert not overflow, f"Overflow orizzontale rilevato a {width}x{height}"
                    if width <= 900:
                        nav_hidden = page.evaluate("getComputedStyle(document.getElementById('navList')).display === 'none'")
                        assert nav_hidden, "Su smartphone la nav deve essere collassata di default"
                        page.locator("#btnMenuToggle").click()
                        page.wait_for_timeout(100)
                        nav_open = page.evaluate("getComputedStyle(document.getElementById('navList')).display !== 'none'")
                        assert nav_open, "Il pulsante Menu deve aprire la navigazione su smartphone"
                        page.locator("#btnMenuToggle").click()

                browser.close()

            assert not console_errors, f"Errori console: {console_errors}"
            assert not page_errors, f"Eccezioni pagina: {page_errors}"
            assert not bad_responses, f"Risposte HTTP >= 400: {bad_responses}"
            result = {
                "ok": True,
                "viewsChecked": 9,
                "viewportsChecked": ["1440x850", "1024x850", "390x850"],
                "consoleErrors": 0,
                "pageErrors": 0,
                "badResponses": 0,
            }
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()

        # REV13-05/T12: scenario isolato multivaluta per verificare nel browser che
        # il costo per successo mostri i valori unitari per valuta (0,0014 EUR e
        # 0,0042 USD) e non i totali del modello (0,0028 EUR e 0,0084 USD).
        multi_home = str(Path(tmp) / ".codex-multi")
        Path(multi_home).mkdir(parents=True, exist_ok=True)
        env_multi = os.environ.copy()
        env_multi["TEST_CODEX_HOME"] = multi_home
        env_multi["TEST_SERVER_PATH"] = str(PLUGIN_SERVER)
        proc_multi = subprocess.Popen(
            ["node", "--input-type=module", "-e", MULTI_BOOTSTRAP_JS],
            env=env_multi,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        try:
            line_multi = proc_multi.stdout.readline().strip()
            if not line_multi:
                err_multi = proc_multi.stderr.read()
                raise RuntimeError(f"Server multivaluta non avviato: {err_multi}")
            url_multi = json.loads(line_multi)["url"]

            multi_console_errors: list[str] = []
            multi_page_errors: list[str] = []
            multi_bad_responses: list[str] = []
            with sync_playwright() as p:
                browser = p.chromium.launch(headless=True)
                page = browser.new_page(viewport={"width": 1440, "height": 900})
                page.on("console", lambda msg: multi_console_errors.append(msg.text) if msg.type == "error" else None)
                page.on("pageerror", lambda exc: multi_page_errors.append(str(exc)))
                page.on("response", lambda resp: multi_bad_responses.append(f"{resp.status} {resp.url}") if resp.status >= 400 else None)

                models_resp = page.request.get(f"{url_multi}/api/models?days=30")
                assert models_resp.status == 200
                models_json = models_resp.json()
                multi_row = next(
                    m for m in models_json["items"]
                    if m["provider"] == "mprov" and m["model"] == "multi-work"
                    and m["effort"] == "medium" and m["stage"] == "initial"
                )
                assert multi_row["currency"] == "MIXED", multi_row
                assert multi_row["observedCostPerSuccess"] is None, multi_row
                assert abs(multi_row["byCurrency"]["EUR"] - 0.0028) < 1e-9, multi_row
                assert abs(multi_row["byCurrency"]["USD"] - 0.0084) < 1e-9, multi_row
                assert abs(multi_row["observedCostPerSuccessByCurrency"]["EUR"] - 0.0014) < 1e-9, multi_row
                assert abs(multi_row["observedCostPerSuccessByCurrency"]["USD"] - 0.0042) < 1e-9, multi_row

                page.goto(url_multi, wait_until="networkidle")
                page.wait_for_selector("text=Conversazioni principali")
                page.locator('button[data-view="models"]').click()
                page.wait_for_selector("#content td:has-text('multi-work')")
                headers = page.locator("#content table").first.locator("thead th").all_inner_texts()
                cost_idx = next(i for i, h in enumerate(headers) if h.strip() == "Costo/succ.")
                row_loc = page.locator("#content table").first.locator("tbody tr").filter(has_text="multi-work").first
                cost_cell = row_loc.locator("td").nth(cost_idx).inner_text()
                assert "0,0014" in cost_cell and "0,0042" in cost_cell, (
                    f"Costo/succ. multivaluta atteso 0,0014 EUR + 0,0042 USD, trovato: {cost_cell}"
                )
                assert "0,0028" not in cost_cell and "0,0084" not in cost_cell, (
                    f"Costo/succ. multivaluta non deve mostrare i totali del modello: {cost_cell}"
                )
                assert "€" in cost_cell and ("$" in cost_cell or "USD" in cost_cell), cost_cell
                browser.close()
            assert not multi_console_errors, f"Errori console scenario multivaluta: {multi_console_errors}"
            assert not multi_page_errors, f"Eccezioni pagina scenario multivaluta: {multi_page_errors}"
            assert not multi_bad_responses, f"Risposte HTTP >= 400 scenario multivaluta: {multi_bad_responses}"
            result["multicurrencyChecked"] = True
        finally:
            proc_multi.terminate()
            try:
                proc_multi.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc_multi.kill()

        verify_review_main(Path(tmp), result)
        verify_review_empty(Path(tmp), result)
        verify_review_load(Path(tmp), result)

        print(json.dumps(result))
        return 0


if __name__ == "__main__":
    sys.exit(main())
