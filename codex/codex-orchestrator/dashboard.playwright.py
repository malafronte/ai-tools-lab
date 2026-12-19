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
from pathlib import Path
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
PLUGIN_SERVER = HERE / "plugins" / "codex-orchestrator" / "analytics" / "server" / "http.mjs"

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

        print(json.dumps(result))
        return 0


if __name__ == "__main__":
    sys.exit(main())
