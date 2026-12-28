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
UX_DASHBOARD_FIXTURE = HERE / "fixtures" / "ux" / "dashboard-fixture.mjs"
UX_DASHBOARD_BENCHMARK = HERE / "fixtures" / "ux" / "dashboard-benchmark.mjs"
UX_BASELINE_BENCHMARK = HERE / "fixtures" / "ux" / "benchmark.mjs"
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

# V3-08: scenario vista live "Lavoro in corso". Scrive un piano sintetico con
# 8 ticket (2 completati, 2 in corso, 1 bloccato con HELP H1, 3 in coda),
# run e worktree in una directory di progetto isolata, quindi avvia il server
# dashboard con quella radice. Il percorso del file di stato viene stampato
# per consentire al test di aggiornare un ticket da `running` a `verified`.
LIVE_BOOTSTRAP_JS = r"""
import fs from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

const codexHome = process.env.TEST_CODEX_HOME
const projectRoot = process.env.TEST_PROJECT_ROOT
const serverPath = process.env.TEST_SERVER_PATH
const mod = await import(pathToFileURL(serverPath).href)
const settingsMod = await import(pathToFileURL(join(serverPath, '..', '..', 'settings.mjs')).href)

settingsMod.saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, codexHome)

const minutesAgo = m => new Date(Date.now() - m * 60000).toISOString()
const writeJson = (file, value) => {
  fs.mkdirSync(dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', 'utf8')
}

const planId = 'pw-live'
const tickets = [
  ['T-01', 'Contratti iniziali', 'F0', 'completed'],
  ['T-02', 'Alias etichettati', 'F1', 'completed'],
  ['T-03', 'Aggiornamento SSE', 'F1', 'running'],
  ['T-04', 'Pannello risparmio', 'F1', 'running'],
  ['T-05', 'HELP e blocchi', 'F1', 'blocked'],
  ['T-06', 'Vista vuota', 'F2', 'pending'],
  ['T-07', 'Responsive', 'F2', 'pending'],
  ['T-08', 'Documentazione', 'F3', 'pending'],
]
const phases = [...new Set(tickets.map(t => t[2]))]
const plansDir = join(projectRoot, '.orchestrator', 'plans')
const runsDir = join(projectRoot, '.orchestrator', 'runs')
const statePath = join(plansDir, `${planId}.state.json`)

writeJson(join(plansDir, `${planId}.json`), {
  schemaVersion: 1,
  planId,
  title: 'Piano live Playwright',
  autonomyMode: 'full-until-blocked',
  useWorktrees: 'always',
  phases: phases.map(phaseId => ({
    phaseId,
    tickets: tickets.filter(t => t[2] === phaseId).map(t => ({
      ticketId: t[0], title: t[1], dependsOn: [], parallelGroup: null,
      files: [`src/${t[0].toLowerCase()}.mjs`],
    })),
  })),
})
writeJson(statePath, {
  schemaVersion: 1,
  planId,
  tickets: Object.fromEntries(tickets.map(t => [t[0], t[3]])),
  blocks: [{ code: 'permission_denied', ticketId: 'T-05' }],
})

const runFixture = (runId, ticketId, phase, action, workerThread, updatedAt) => ({
  run: runId,
  profile: 'Adaptive',
  role: 'develop',
  category: 'coding',
  complexity: 2,
  risk: 1,
  uncertainty: 1,
  score: 3,
  rev: 2,
  attempt: 1,
  action,
  workerThread,
  ticketId,
  phase,
  routes: [{ model: 'deepseek/deepseek-v4.1-flash', effort: 'max' }],
  supervisor: { model: 'gpt-6.3-astra', effort: 'medium' },
  mode: 'hybrid',
  startedAt: Date.now() - 30 * 60000,
  updatedAt: Date.parse(updatedAt),
})
writeJson(join(runsDir, 'run-t03.json'), runFixture('run-t03', 'T-03', 'F1', 'spawn', 'pw-worker-t03', minutesAgo(2)))
writeJson(join(runsDir, 'run-t04.json'), runFixture('run-t04', 'T-04', 'F1', 'spawn', 'pw-worker-t04', minutesAgo(3)))
writeJson(join(runsDir, 'run-t05.json'), runFixture('run-t05', 'T-05', 'F1', 'blocked', 'pw-worker-t05', minutesAgo(1)))
fs.writeFileSync(join(runsDir, 'run-t05.events.jsonl'), [
  JSON.stringify({ v: 2, run: 'run-t05', rev: 0, type: 'start', attempt: 1, action: 'spawn', at: Date.parse(minutesAgo(4)) }),
  JSON.stringify({
    v: 2, run: 'run-t05', rev: 1, type: 'help', helpId: 'H1', action: 'guide', attempt: 1,
    workerThreadHash: 'c'.repeat(64), turnId: null, cost: null, blocking: true, at: Date.parse(minutesAgo(1)),
  }),
].join('\n') + '\n', 'utf8')
writeJson(join(projectRoot, '.orchestrator', 'worktrees-state.json'), {
  schemaVersion: 1,
  worktrees: [
    {
      id: 'wt-t03', ticketId: 'T-03', branch: 'cxo/pw-live/T-03', plan: planId,
      baseCommit: null, status: 'active', createdAt: minutesAgo(10), updatedAt: minutesAgo(2),
    },
    {
      id: 'wt-t05', ticketId: 'T-05', branch: 'cxo/pw-live/T-05', plan: planId,
      baseCommit: null, status: 'active', createdAt: minutesAgo(9), updatedAt: minutesAgo(1),
    },
  ],
})

const srv = await mod.createDashboardServer({ codexHome, port: 0, extraProjectRoots: [projectRoot] })
console.log(JSON.stringify({ url: srv.url, statePath, projectRoot }))
process.stdin.resume()
process.on('SIGTERM', async () => { await srv.close(); process.exit(0) })
"""

# V3-08: scenario isolato senza alcun lavoro attivo (stato vuoto pulito).
LIVE_EMPTY_BOOTSTRAP_JS = r"""
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'

const codexHome = process.env.TEST_CODEX_HOME
const projectRoot = process.env.TEST_PROJECT_ROOT
const serverPath = process.env.TEST_SERVER_PATH
const mod = await import(pathToFileURL(serverPath).href)
fs.mkdirSync(projectRoot, { recursive: true })
fs.mkdirSync(codexHome, { recursive: true })
const srv = await mod.createDashboardServer({ codexHome, port: 0, extraProjectRoots: [projectRoot] })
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
            assert "Copertura costi: 100,0% · completa" in detail_text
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
            if not page.locator('#reviewFiltersPanel').is_visible():
                page.click('#btnToggleReviewFilters')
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
            if not page.locator('#reviewFiltersPanel').is_visible():
                page.click('#btnToggleReviewFilters')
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
            page.wait_for_selector('#chatDetail:not(.hidden):not(:has-text("Caricamento"))')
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
            if not page.locator('#reviewFiltersPanel').is_visible():
                page.click('#btnToggleReviewFilters')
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

            page.wait_for_selector("#hookTrustBanner:not(.hidden)")
            assert "non verificato" in page.locator("#hookTrustLabel").inner_text()
            with page.expect_response(lambda response: response.url.endswith("/api/hook-trust")):
                page.locator("#checkHookTrust").click()
            assert "UserPromptSubmit" in page.locator("#hookTrustAdvice").inner_text()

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
            if not page.locator('#reviewFiltersPanel').is_visible():
                page.click('#btnToggleReviewFilters')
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


SMART_EXPORT_COLUMNS = [
    "decisionId", "requestGroupId", "projectRef", "conversationRef",
    "action", "reasons", "category", "role", "complexity", "risk", "uncertainty",
    "level", "provider", "model", "effort", "setupVersion", "verification",
    "coverage", "observedOpenAiTokens", "referenceOpenAiTokens", "externalTokens",
    "deltaTokens", "comparable", "excludedReason", "costsByCurrency", "projectKey",
]

SMART_BOOTSTRAP_JS = r"""
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const codexHome = process.env.TEST_CODEX_HOME
const serverPath = process.env.TEST_SERVER_PATH
const mod = await import(pathToFileURL(serverPath).href)
const pathsMod = await import(pathToFileURL(join(serverPath, '..', '..', 'paths.mjs')).href)
const dbMod = await import(pathToFileURL(join(serverPath, '..', '..', 'storage', 'db.mjs')).href)
const settingsMod = await import(pathToFileURL(join(serverPath, '..', '..', 'settings.mjs')).href)

const paths = pathsMod.resolveAnalyticsPaths(codexHome)
settingsMod.saveSettings({
  enabled: true,
  sources: { orchestrator: false, codexNative: false, codexRouter: false, smart: true },
}, codexHome)
const nowMs = Date.now()
const baseIso = new Date(nowMs - 60 * 60 * 1000).toISOString()
const updatedIso = new Date(nowMs).toISOString()
const at = offset => new Date(nowMs - 60 * 60 * 1000 + offset * 1000).toISOString()

const db = await dbMod.openAnalyticsDb(paths.analyticsDir)
const insertProject = db.prepare(
  'INSERT INTO projects (id,pseudonym,root_hash,display_name,kind,included,created_at,updated_at) VALUES (?,?,?,?,?,1,?,?)'
)
insertProject.run('proj:alpha', 'proj_alpha', pathsMod.sha256Hex('smart-alpha'), 'Alpha Test', 'folder', baseIso, updatedIso)
const addHistory = db.prepare('INSERT INTO smart_history(id,at,project_key,chat,kind,action) VALUES (?,?,?,?,?,?)')
const projectKey = 'project_'+pathsMod.sha256Hex('smart-alpha').slice(0,32)
addHistory.run('h1',baseIso,projectKey,'chat_'+'a'.repeat(32),'hook',null)
addHistory.run('h2',updatedIso,projectKey,'chat_'+'b'.repeat(32),'plan','direct')
insertProject.run('proj:beta', 'proj_beta', pathsMod.sha256Hex('smart-beta'), 'Beta Sicurezza', 'folder', baseIso, updatedIso)

const insertDecision = db.prepare(`
  INSERT INTO smart_decisions (
    project_key, decision_id, request_group_id, supervisor_ref, algorithm_version,
    setup_version, action, reasons_json, score, level, provider, model, effort,
    confidence, role, category, complexity, risk, uncertainty, independent,
    estimates_json, estimate_provenance, estimate_coverage, coverage, created_at,
    updated_at, last_revision, terminal, final_event_id, outcome, verification,
    finished_at, observed_external_tokens, project_id, project_ref, conversation_ref,
    observed_openai_tokens, reference_openai_tokens, external_tokens,
    costs_by_currency_json, correlation_status
  ) VALUES (
    ?, ?, ?, 'sup_demo', 'smart-v1', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0,
    '{}', ?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'resolved'
  )
`)

function add(row) {
  const route = row.route || null
  insertDecision.run(
    row.projectKey, row.decisionId, row.requestGroupId,
    row.setupVersion, row.action, JSON.stringify(row.reasons), row.score ?? 0, row.level ?? null,
    route?.provider ?? null, route?.model ?? null, route?.effort ?? null,
    row.confidence || (route ? 'estimated' : 'unknown'),
    row.role, row.category, row.complexity, row.risk, row.uncertainty,
    row.provenance || (route ? 'input_inventory' : 'none'),
    row.coverage, row.coverage,
    row.at, row.at,
    `${row.decisionId}-E1`, row.outcome ?? null, row.verification,
    row.finishedAt || row.at, row.observedExternalTokens ?? row.externalTokens ?? null,
    row.projectId, row.projectRef, row.conversationRef ?? null,
    row.observedOpenAiTokens ?? null, row.referenceOpenAiTokens ?? null, row.externalTokens ?? null,
    JSON.stringify(row.costsByCurrency || {})
  )
}

const flashHigh = { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'high' }
const eurComplete = (observedOpenAi, external, referenceOpenAi) => ({
  EUR: { observedOpenAi, external, referenceOpenAi, complete: true },
})
const eurPartial = (observedOpenAi, external) => ({
  EUR: { observedOpenAi, external, referenceOpenAi: null, complete: false },
})
const alpha = {
  projectKey: 'proj_alpha', projectId: 'proj:alpha', projectRef: 'proj_alpha',
  conversationRef: 'chat_alpha', setupVersion: 'daily-v1', role: 'test',
  category: 'unit-test', complexity: 1, risk: 1, level: 2, route: flashHigh,
  verification: 'verified', coverage: 'complete', outcome: 'verified',
}

// Fixture A/B/C: totali canonici 6500 osservati, 10600 esterni, 12000 riferimento,
// 5500 osservati confrontabili, delta 6500, riduzione 54,17%, copertura 2/3.
add({
  ...alpha, decisionId: 'req_A', requestGroupId: 'group_A', at: at(0), score: 2,
  action: 'delegate', reasons: ['isolated_context', 'net_context_above_threshold'],
  uncertainty: 0, observedOpenAiTokens: 3000, referenceOpenAiTokens: 10000,
  externalTokens: 8500, observedExternalTokens: 8500, costsByCurrency: eurComplete(0.03, 0.02, 0.1),
})
add({
  ...alpha, decisionId: 'req_B', requestGroupId: 'group_B', at: at(1), score: 2,
  action: 'delegate', reasons: ['repetitive_batch'], uncertainty: 1,
  observedOpenAiTokens: 2500, referenceOpenAiTokens: 2000, externalTokens: 1500,
  observedExternalTokens: 1500, costsByCurrency: eurComplete(0.025, 0.015, 0.02),
})
add({
  ...alpha, decisionId: 'req_C', requestGroupId: 'group_C', at: at(2), score: 2,
  action: 'delegate', reasons: ['isolated_context'], uncertainty: 0, coverage: 'partial',
  observedOpenAiTokens: 1000, referenceOpenAiTokens: null, externalTokens: 600,
  observedExternalTokens: 600, costsByCurrency: eurPartial(0.01, 0.006),
})

// Decisione diretta su altro progetto e chat: non diventa un worker.
add({
  projectKey: 'proj_beta', projectId: 'proj:beta', projectRef: 'proj_beta',
  conversationRef: 'chat_beta', setupVersion: 'solo-openai-v1', role: 'docs',
  category: 'documentation', complexity: 0, risk: 0, uncertainty: 0, level: null, route: null,
  decisionId: 'req_D', requestGroupId: 'group_D', at: at(3), score: 0, action: 'direct',
  reasons: ['no_delegation_or_change'], verification: 'not_verified', coverage: 'complete',
  outcome: null, observedOpenAiTokens: 800, referenceOpenAiTokens: null, externalTokens: 0,
  observedExternalTokens: 0, costsByCurrency: eurPartial(0.008, 0),
})

// Suddivisione verificata ma senza riferimento: resta fuori dal campione di confronto.
add({
  projectKey: 'proj_alpha', projectId: 'proj:alpha', projectRef: 'proj_alpha',
  conversationRef: 'chat_alpha', setupVersion: 'daily-v1', role: 'test',
  category: 'integration-test', complexity: 2, risk: 1, uncertainty: 0, level: 3,
  route: { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'max' },
  decisionId: 'req_E', requestGroupId: 'group_E', at: at(4), score: 4, action: 'split',
  reasons: ['separable_heavy_collection'], verification: 'verified', coverage: 'complete',
  outcome: 'verified', observedOpenAiTokens: 2000, referenceOpenAiTokens: null,
  externalTokens: 3200, observedExternalTokens: 3200, costsByCurrency: eurPartial(0.02, 0.032),
})

// Blocco su chat non attribuita: nessun tentativo artificiale.
add({
  projectKey: 'proj_beta', projectId: 'proj:beta', projectRef: 'proj_beta',
  conversationRef: null, setupVersion: 'daily-v2', role: 'develop', category: 'security',
  complexity: 2, risk: 2, uncertainty: 1, level: null, route: null,
  decisionId: 'req_F', requestGroupId: 'group_F', at: at(5), score: 5, action: 'blocked',
  reasons: ['risk_exceeds_limit', 'consent_missing'], verification: 'not_verified',
  coverage: 'none', outcome: 'blocked', observedOpenAiTokens: null,
  referenceOpenAiTokens: null, externalTokens: 0, observedExternalTokens: null,
  costsByCurrency: {},
})

// Seconda chat dello stesso progetto per verificare l'approfondimento.
add({
  ...alpha, decisionId: 'req_G', requestGroupId: 'group_G', at: at(6), score: 1,
  conversationRef: 'chat_gamma', category: 'analysis', role: 'explore', risk: 0,
  action: 'delegate', reasons: ['net_context_above_threshold'], uncertainty: 0,
  observedOpenAiTokens: 400, referenceOpenAiTokens: 1000, externalTokens: 900,
  observedExternalTokens: 900,
  costsByCurrency: {
    ...eurComplete(0.004, 0.006, 0.01),
    USD: { observedOpenAi: 0.005, external: 0.007, referenceOpenAi: 0.012, complete: true },
  },
})
db.close()

const srv = await mod.createDashboardServer({ codexHome, port: 0 })
console.log(JSON.stringify({ url: srv.url }))
process.stdin.resume()
process.on('SIGTERM', async () => { await srv.close(); process.exit(0) })
"""

SMART_COMPOSITE_BOOTSTRAP_JS = r"""
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const codexHome = process.env.TEST_CODEX_HOME
const serverPath = process.env.TEST_SERVER_PATH
const mod = await import(pathToFileURL(serverPath).href)
const pathsMod = await import(pathToFileURL(join(serverPath, '..', '..', 'paths.mjs')).href)
const dbMod = await import(pathToFileURL(join(serverPath, '..', '..', 'storage', 'db.mjs')).href)
const settingsMod = await import(pathToFileURL(join(serverPath, '..', '..', 'settings.mjs')).href)

const paths = pathsMod.resolveAnalyticsPaths(codexHome)
settingsMod.saveSettings({
  enabled: true,
  sources: { orchestrator: false, codexNative: false, codexRouter: false, smart: true },
}, codexHome)
const nowMs = Date.now()
const baseIso = new Date(nowMs - 60 * 60 * 1000).toISOString()
const updatedIso = new Date(nowMs).toISOString()
const at = offset => new Date(nowMs - 60 * 60 * 1000 + offset * 1000).toISOString()

const db = await dbMod.openAnalyticsDb(paths.analyticsDir)
const insertProject = db.prepare(
  'INSERT INTO projects (id,pseudonym,root_hash,display_name,kind,included,created_at,updated_at) VALUES (?,?,?,?,?,1,?,?)'
)
insertProject.run(
  'proj:alpha', 'proj_alpha', pathsMod.sha256Hex('smart-composite-alpha'),
  'Alpha Composito', 'folder', baseIso, updatedIso
)
insertProject.run(
  'proj:beta', 'proj_beta', pathsMod.sha256Hex('smart-composite-beta'),
  'Beta Composito', 'folder', baseIso, updatedIso
)

const insertDecision = db.prepare(`
  INSERT INTO smart_decisions (
    project_key, decision_id, request_group_id, supervisor_ref, algorithm_version,
    setup_version, action, reasons_json, score, level, provider, model, effort,
    confidence, role, category, complexity, risk, uncertainty, independent,
    estimates_json, estimate_provenance, estimate_coverage, coverage, created_at,
    updated_at, last_revision, terminal, final_event_id, outcome, verification,
    finished_at, observed_external_tokens, project_id, project_ref, conversation_ref,
    observed_openai_tokens, reference_openai_tokens, external_tokens,
    costs_by_currency_json, correlation_status
  ) VALUES (
    ?, ?, ?, 'sup_composite', 'smart-v1', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0,
    '{}', ?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'resolved'
  )
`)

function add(row) {
  const route = row.route || null
  insertDecision.run(
    row.projectKey, row.decisionId, row.requestGroupId,
    row.setupVersion, row.action, JSON.stringify(row.reasons), row.score ?? 0, row.level ?? null,
    route?.provider ?? null, route?.model ?? null, route?.effort ?? null,
    row.confidence || (route ? 'estimated' : 'unknown'),
    row.role, row.category, row.complexity, row.risk, row.uncertainty,
    row.provenance || (route ? 'input_inventory' : 'none'),
    row.coverage, row.coverage,
    row.at, row.at,
    `${row.projectKey}_${row.decisionId}-E1`, row.outcome ?? null, row.verification,
    row.finishedAt || row.at, row.observedExternalTokens ?? row.externalTokens ?? null,
    row.projectId, row.projectRef, row.conversationRef ?? null,
    row.observedOpenAiTokens ?? null, row.referenceOpenAiTokens ?? null,
    row.externalTokens ?? null, JSON.stringify(row.costsByCurrency || {})
  )
}

const flashHigh = { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'high' }
const usdComplete = (observedOpenAi, external, referenceOpenAi) => ({
  USD: { observedOpenAi, external, referenceOpenAi, complete: true },
})
const alpha = {
  projectKey: 'proj_key_alpha', projectId: 'proj:alpha', projectRef: 'proj_alpha',
  conversationRef: 'chat_alpha', setupVersion: 'daily-v1', role: 'test',
  category: 'unit-test', complexity: 1, risk: 1, uncertainty: 0, level: 2, route: flashHigh,
  verification: 'verified', coverage: 'complete', outcome: 'verified',
}
add({
  ...alpha, decisionId: 'dec_same', requestGroupId: 'req_same', at: at(0), score: 2,
  action: 'delegate', reasons: ['isolated_context'], observedOpenAiTokens: 100,
  referenceOpenAiTokens: 200, externalTokens: 20, observedExternalTokens: 20,
  costsByCurrency: usdComplete(0.1, 0.01, 0.2),
})
add({
  ...alpha, projectKey: 'proj_key_beta', projectId: 'proj:beta', projectRef: 'proj_beta',
  conversationRef: 'chat_beta', decisionId: 'dec_same', requestGroupId: 'req_same',
  at: at(1), score: 2, action: 'delegate', reasons: ['isolated_context'],
  observedOpenAiTokens: 200, referenceOpenAiTokens: 400, externalTokens: 40,
  observedExternalTokens: 40, costsByCurrency: usdComplete(0.2, 0.02, 0.4),
})
add({
  ...alpha, decisionId: 'dec_eur_only', requestGroupId: 'req_eur', at: at(2), score: 2,
  coverage: 'partial', action: 'delegate', reasons: ['isolated_context'],
  observedOpenAiTokens: 200, referenceOpenAiTokens: null, externalTokens: 30,
  observedExternalTokens: 30,
  costsByCurrency: {
    EUR: { observedOpenAi: 0.2, external: 0.03, referenceOpenAi: null, complete: false },
  },
})
db.close()

const srv = await mod.createDashboardServer({ codexHome, port: 0 })
console.log(JSON.stringify({ url: srv.url }))
process.stdin.resume()
process.on('SIGTERM', async () => { await srv.close(); process.exit(0) })
"""

SMART_BULK_BOOTSTRAP_JS = r"""
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const codexHome = process.env.TEST_CODEX_HOME
const serverPath = process.env.TEST_SERVER_PATH
const mod = await import(pathToFileURL(serverPath).href)
const pathsMod = await import(pathToFileURL(join(serverPath, '..', '..', 'paths.mjs')).href)
const dbMod = await import(pathToFileURL(join(serverPath, '..', '..', 'storage', 'db.mjs')).href)
const settingsMod = await import(pathToFileURL(join(serverPath, '..', '..', 'settings.mjs')).href)

const paths = pathsMod.resolveAnalyticsPaths(codexHome)
settingsMod.saveSettings({
  enabled: true,
  sources: { orchestrator: false, codexNative: false, codexRouter: false, smart: true },
}, codexHome)
const nowIso = new Date().toISOString()
const oldIso = new Date(Date.now() - 60 * 86400 * 1000).toISOString()
const db = await dbMod.openAnalyticsDb(paths.analyticsDir)
db.prepare('INSERT INTO projects (id,pseudonym,root_hash,display_name,kind,included,created_at,updated_at) VALUES (?,?,?,?,?,1,?,?)')
  .run('proj:bulk', 'proj_bulk', pathsMod.sha256Hex('smart-bulk'), 'Carico sintetico 1000', 'folder', oldIso, nowIso)
const insert = db.prepare(`
  INSERT INTO smart_decisions (
    project_key, decision_id, request_group_id, supervisor_ref, algorithm_version,
    setup_version, action, reasons_json, score, level, provider, model, effort,
    confidence, role, category, complexity, risk, uncertainty, independent,
    estimates_json, estimate_provenance, estimate_coverage, coverage, created_at,
    updated_at, last_revision, terminal, final_event_id, outcome, verification,
    finished_at, observed_external_tokens, project_id, project_ref, conversation_ref,
    observed_openai_tokens, reference_openai_tokens, external_tokens,
    costs_by_currency_json, correlation_status
  ) VALUES (
    ?, ?, ?, 'sup_demo', 'smart-v1', 'daily-v1', 'delegate', ?, 2, 2,
    'deepseek', 'deepseek-v4.1-flash', 'high', 'estimated', 'test', 'unit-test', 1, 1, 0, 0,
    '{}', 'input_inventory', 'complete', 'complete', ?, ?, 1, 1, ?, 'verified', 'verified',
    ?, 1200, 'proj:bulk', 'proj_bulk', 'chat_bulk',
    1000, 3000, 1200, ?, 'resolved'
  )
`)
const costs = JSON.stringify({
  EUR: { observedOpenAi: 0.01, external: 0.02, referenceOpenAi: 0.03, complete: true },
})
const seedStart = timeNow()
db.exec('BEGIN')
for (let i = 0; i < 1000; i++) {
  const suffix = String(i).padStart(4, '0')
  insert.run(
    'proj_bulk', `smart_${suffix}`, `group_${suffix}`,
    JSON.stringify(['isolated_context', 'net_context_above_threshold']),
    nowIso, nowIso, `smart_${suffix}-E1`, nowIso, costs,
  )
}
db.exec('COMMIT')
const seedMs = timeNow() - seedStart
db.close()
function timeNow() { return Number(process.hrtime.bigint() / 1000000n) }

const srv = await mod.createDashboardServer({ codexHome, port: 0 })
console.log(JSON.stringify({ url: srv.url, seedMs }))
process.stdin.resume()
process.on('SIGTERM', async () => { await srv.close(); process.exit(0) })
"""

SMART_EMPTY_BOOTSTRAP_JS = r"""
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const codexHome = process.env.TEST_CODEX_HOME
const serverPath = process.env.TEST_SERVER_PATH
const mod = await import(pathToFileURL(serverPath).href)
const settingsMod = await import(pathToFileURL(join(serverPath, '..', '..', 'settings.mjs')).href)
settingsMod.saveSettings({
  enabled: true,
  sources: { orchestrator: false, codexNative: false, codexRouter: false, smart: false },
}, codexHome)
const srv = await mod.createDashboardServer({ codexHome, port: 0 })
console.log(JSON.stringify({ url: srv.url }))
process.stdin.resume()
process.on('SIGTERM', async () => { await srv.close(); process.exit(0) })
"""


def _start_smart_fixture(tmp_root: Path, name: str, script: str):
    root = tmp_root / name
    root.mkdir(parents=True, exist_ok=True)
    home = root / ".codex"
    home.mkdir(parents=True, exist_ok=True)
    env = os.environ.copy()
    env["TEST_CODEX_HOME"] = str(home)
    env["CODEX_HOME"] = str(home)
    env["TEST_SERVER_PATH"] = str(PLUGIN_SERVER)
    proc = subprocess.Popen(
        ["node", "--input-type=module", "-e", script],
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
        raise RuntimeError(f"Fixture Smart {name} non avviata: {err}")
    return proc, json.loads(line), home, root


def _guard_local_requests(page) -> list[str]:
    external: list[str] = []
    def handler(route):
        url = route.request.url
        if url.startswith(("http://127.0.0.1:", "http://localhost:", "blob:", "data:")):
            route.continue_()
        else:
            external.append(url)
            route.abort()
    page.route("**/*", handler)
    return external


def _smart_wait_ready(page, timeout: int = 10000) -> None:
    page.wait_for_selector("#smartAnswer, #smartEmptyState, .smart-error", timeout=timeout)


def _smart_click_nav(page, view: str) -> None:
    nav_hidden = page.evaluate(
        "getComputedStyle(document.getElementById('navList')).display === 'none'"
    )
    if nav_hidden:
        page.locator("#btnMenuToggle").click()
        page.wait_for_timeout(60)
    page.locator(f'button[data-view="{view}"]').click()
    if view == "smart":
        _smart_wait_ready(page)
    elif view == "overview":
        page.wait_for_selector("#overviewSmartCard")
    elif view == "orchestration":
        page.wait_for_selector("#orchestrationSmartCard")
    elif view == "costs":
        page.wait_for_selector("#costsSmartCard")
    elif view == "tasks":
        page.wait_for_selector("#tasksSmartCard")
    else:
        page.wait_for_timeout(180)


def _smart_number(text: str) -> float:
    cleaned = _norm_text(text).replace("−", "-").replace("+", "")
    match = re.search(r"-?\d[\d.]*(?:,\d+)?", cleaned)
    assert match, f"Numero non trovato: {text!r}"
    return float(match.group(0).replace(".", "").replace(",", "."))


def _smart_percent(text: str) -> float:
    cleaned = _norm_text(text).replace("−", "-")
    match = re.search(r"-?\d+(?:,\d+)?", cleaned)
    assert match and "%" in cleaned, f"Percentuale non trovata: {text!r}"
    return float(match.group(0).replace(",", "."))


def _smart_filter_category(page, value: str) -> None:
    page.locator("#smartCategory").select_option(value)
    page.wait_for_selector("#smartAnswer, #smartEmptyState")


def _smart_filter_project(page, value: str) -> None:
    page.locator("#smartProject").select_option(value)
    page.wait_for_selector("#smartAnswer, #smartEmptyState")


def verify_smart_main(tmp_root: Path, result: dict) -> None:
    """SD-12: percorso Flash sui test, A/B/C, filtri, export, tooltip, dialog, viste integrate e responsive."""
    proc, _info, _home, root = _start_smart_fixture(tmp_root, "smart-main", SMART_BOOTSTRAP_JS)
    url = _info["url"]
    console_errors: list[str] = []
    page_errors: list[str] = []
    bad_responses: list[str] = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1440, "height": 850}, accept_downloads=True)
            external_requests = _guard_local_requests(page)
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda exc: page_errors.append(str(exc)))
            page.on("response", lambda resp: bad_responses.append(f"{resp.status} {resp.url}") if resp.status >= 400 else None)

            page.goto(url, wait_until="domcontentloaded")
            page.wait_for_selector("text=Conversazioni principali")
            page.wait_for_selector("#overviewSmartCard")
            overview_card = _norm_text(page.locator("#overviewSmartCard").inner_text())
            assert "Riduzione stimata token OpenAI" in overview_card
            assert "54,62%" in overview_card and "14.700" in overview_card, overview_card
            assert "La quota dell'abbonamento non è misurata" in overview_card

            # Tastiera: Review Loop → Tab → Smart Delegation; caricamento visibile e annunciato.
            page.locator('button[data-view="reviews"]').focus()
            page.keyboard.press("Tab")
            focused_view = page.evaluate("document.activeElement?.getAttribute('data-view')")
            assert focused_view == "smart", focused_view
            page.evaluate("""() => {
                const original = window.fetch.bind(window);
                let delayed = false;
                window.fetch = (...args) => {
                    const url = String(args[0] || '');
                    if (!delayed && url.includes('/api/analytics/smart?')) {
                        delayed = true;
                        return new Promise(resolve => setTimeout(() => resolve(original(...args)), 400));
                    }
                    return original(...args);
                };
            }""")
            page.keyboard.press("Enter")
            page.wait_for_selector('#smartView[aria-busy="true"]')
            assert "Caricamento Smart Delegation" in _norm_text(page.locator("#smartView").inner_text())
            _smart_wait_ready(page)
            assert page.locator('button[data-view="smart"]').get_attribute("aria-current") == "page"
            assert _norm_text(page.locator("#breadcrumb").inner_text()) == "Globale / Smart Delegation"
            assert "Ho risparmiato con Flash sui test?" in _norm_text(page.locator("#smartAnswer").inner_text())

            page.wait_for_selector('#historyChat')
            assert page.locator('#historyChat option').count() == 2
            assert 'direct' in page.locator('#smartHistory').inner_text()
            page.select_option('#historyChat', index=1)
            page.wait_for_selector('#smartHistory strong:has-text("promemoria generato")')
            assert 'Piano valutato' not in page.locator('#smartHistory').inner_text()

            # Vista globale: tutte le azioni compatte.
            global_text = _norm_text(page.locator("#smartView").inner_text())
            assert "Diretta" in global_text and "Delega" in global_text
            assert "Suddivisione" in global_text and "Blocco" in global_text
            assert "La quota dell'abbonamento non è misurata" in global_text
            assert page.locator("#smartDecisionTable tbody tr").count() == 7
            assert page.locator('#smartDecisionTable tr[data-action="direct"]').count() == 1
            assert page.locator('#smartDecisionTable tr[data-action="blocked"]').count() == 1
            assert page.locator('#smartDecisionTable tr[data-action="split"]').count() == 1
            global_currency_rows = page.locator("#smartCostsTable tbody tr")
            assert global_currency_rows.count() == 2
            assert [
                global_currency_rows.nth(i).get_attribute("data-currency") for i in range(2)
            ] == ["EUR", "USD"], "Le valute devono restare separate e senza somma MIXED"

            # Apertura dalla scheda Panoramica tramite pulsante.
            _smart_click_nav(page, "overview")
            assert page.locator("#overviewSmartCard [data-open-smart-view]").is_visible()
            page.locator("#overviewSmartCard [data-open-smart-view]").click()
            _smart_wait_ready(page)
            assert _norm_text(page.locator("#breadcrumb").inner_text()) == "Globale / Smart Delegation"

            # Filtri coerenti: progetto Alpha e categoria unit-test isolano esattamente A/B/C.
            _smart_filter_project(page, "proj:alpha")
            page.wait_for_selector('#smartDecisionTable tr[data-decision-id="req_G"]')
            assert page.locator("#smartDecisionTable tbody tr").count() == 5
            _smart_filter_category(page, "unit-test")
            page.wait_for_selector('[data-kpi="smartReduction"] .kpi-value:has-text("54,17%")')
            assert page.locator("#smartDecisionTable tbody tr").count() == 3
            assert page.locator("#smartCostsTable tbody tr").count() == 1
            assert page.locator('#smartCostsTable tr[data-currency="EUR"]').count() == 1
            assert page.locator('#smartDecisionTable tr[data-decision-id="req_A"]').count() == 1
            assert page.locator('#smartDecisionTable tr[data-decision-id="req_B"]').count() == 1
            assert page.locator('#smartDecisionTable tr[data-decision-id="req_C"]').count() == 1

            # Corrispondenza numerica HTML / JSON / CSV sullo stesso filtro.
            api_resp = page.request.get(f"{url}/api/analytics/smart?days=30&project=proj%3Aalpha&category=unit-test")
            assert api_resp.status == 200
            projection = api_resp.json()
            summary = projection["summary"]
            assert summary["observedOpenAiTokens"] == 6500, summary
            assert summary["externalTokens"] == 10600, summary
            assert summary["comparableReferenceOpenAiTokens"] == 12000, summary
            assert summary["comparableObservedOpenAiTokens"] == 5500, summary
            assert summary["deltaTokens"] == 6500, summary
            assert abs(summary["reductionPct"] - 54.166666666666664) < 1e-9, summary
            assert summary["comparableRequests"] == 2 and summary["eligibleConcludedRequests"] == 3
            assert abs(summary["coverage"] - 2 / 3) < 1e-9

            export_json_resp = page.request.get(f"{url}/api/export/smart.json?days=30&project=proj%3Aalpha&category=unit-test")
            assert export_json_resp.status == 200
            assert export_json_resp.json() == projection, "Export JSON e endpoint devono usare la stessa proiezione"

            export_csv_resp = page.request.get(f"{url}/api/export/smart.csv?days=30&project=proj%3Aalpha&category=unit-test")
            assert export_csv_resp.status == 200
            csv_reader = csv.DictReader(io.StringIO(export_csv_resp.text()))
            assert csv_reader.fieldnames == SMART_EXPORT_COLUMNS, csv_reader.fieldnames
            csv_rows = list(csv_reader)
            assert len(csv_rows) == 3 and [r["decisionId"] for r in csv_rows] == ["req_A", "req_B", "req_C"]
            by_id = {r["decisionId"]: r for r in csv_rows}
            assert by_id["req_A"]["observedOpenAiTokens"] == "3000"
            assert by_id["req_A"]["deltaTokens"] == "7000"
            assert by_id["req_B"]["observedOpenAiTokens"] == "2500"
            assert by_id["req_B"]["referenceOpenAiTokens"] == "2000"
            assert by_id["req_B"]["deltaTokens"] == "-500"
            assert by_id["req_C"]["referenceOpenAiTokens"] == ""
            assert by_id["req_C"]["deltaTokens"] == ""
            assert by_id["req_C"]["comparable"] == "false"
            assert by_id["req_C"]["excludedReason"] == "no_comparison"
            csv_observed = sum(int(r["observedOpenAiTokens"]) for r in csv_rows)
            csv_external = sum(int(r["externalTokens"]) for r in csv_rows)
            csv_ref = sum(int(r["referenceOpenAiTokens"]) for r in csv_rows if r["comparable"] == "true")
            csv_comparable_observed = sum(int(r["observedOpenAiTokens"]) for r in csv_rows if r["comparable"] == "true")
            csv_delta = sum(int(r["deltaTokens"]) for r in csv_rows if r["comparable"] == "true")
            assert (csv_observed, csv_external, csv_ref, csv_comparable_observed, csv_delta) == (6500, 10600, 12000, 5500, 6500)

            # Valore assente distinto da zero nel CSV canonico globale.
            global_csv_resp = page.request.get(f"{url}/api/export/smart.csv?days=30")
            assert global_csv_resp.status == 200
            global_csv = {row["decisionId"]: row for row in csv.DictReader(io.StringIO(global_csv_resp.text()))}
            assert global_csv["req_D"]["externalTokens"] == "0"
            assert global_csv["req_F"]["observedOpenAiTokens"] == ""
            assert global_csv["req_C"]["referenceOpenAiTokens"] == ""

            # HTML: stessi numeri, segno negativo, parziale e N/D.
            assert _norm_text(page.locator('[data-kpi="smartReduction"] .kpi-value').inner_text()) == "54,17%"
            assert _norm_text(page.locator('[data-kpi="smartReference"] .kpi-value').inner_text()) == "12.000"
            assert _norm_text(page.locator('[data-kpi="smartCoverage"] .kpi-value').inner_text()) == "66,67%"
            assert _norm_text(page.locator('[data-kpi="smartCounts"] .kpi-value').inner_text()) == "3"
            assert _norm_text(page.locator('[data-kpi="smartExternal"] .kpi-value').inner_text()) == "10.600"
            assert _norm_text(page.locator('[data-kpi="smartOutcomes"] .kpi-value').inner_text()) == "3/3"
            observed_all_ui = _norm_text(page.locator("#smartObservedAll").inner_text())
            reference_ui = _norm_text(page.locator("#smartReferenceTotal").inner_text())
            comparable_observed_ui = _norm_text(page.locator("#smartObservedComparable").inner_text())
            delta_ui = _norm_text(page.locator("#smartDeltaTokens").inner_text())
            assert observed_all_ui == "6500", (observed_all_ui, _norm_text(page.locator("#smartComparison").inner_text()))
            assert reference_ui == "12.000", reference_ui
            assert comparable_observed_ui == "5500", comparable_observed_ui
            assert delta_ui == "+6500", delta_ui
            assert page.locator("#smartCoverage").get_attribute("data-coverage-status") == "partial"
            assert "2/3" in _norm_text(page.locator("#smartCoverage").inner_text())
            assert "Campione parziale" in _norm_text(page.locator("#smartMinimumCoverage").inner_text())
            assert "Riferimento assente: 1" in _norm_text(page.locator("#smartCoverage").inner_text())

            row_b = page.locator('#smartDecisionTable tr[data-decision-id="req_B"]')
            row_b_delta = _norm_text(row_b.locator("td").nth(7).inner_text())
            assert "−500 token" in row_b_delta and "−25,00%" in row_b_delta, row_b_delta
            assert row_b.locator(".smart-delta").first.get_attribute("data-sign") == "negative"
            row_c = page.locator('#smartDecisionTable tr[data-decision-id="req_C"]')
            assert row_c.get_attribute("data-comparable") == "false"
            assert "N/D" in _norm_text(row_c.inner_text()) and "non confrontabile" in _norm_text(row_c.inner_text())

            eur_row = page.locator('#smartCostsTable tr[data-currency="EUR"]')
            assert abs(_parse_intl_money(eur_row.locator('[data-col="observed"]').inner_text()) - 0.065) < 2e-6
            assert abs(_parse_intl_money(eur_row.locator('[data-col="external"]').inner_text()) - 0.041) < 2e-6
            assert abs(_parse_intl_money(eur_row.locator('[data-col="reference"]').inner_text()) - 0.12) < 2e-6
            assert abs(_parse_intl_money(eur_row.locator('[data-col="strategy"]').inner_text()) - 0.09) < 2e-6
            assert abs(_parse_intl_money(eur_row.locator('[data-col="economic-delta"]').inner_text()) - 0.03) < 2e-6
            assert abs(_smart_percent(eur_row.locator('[data-col="economic-delta-pct"]').inner_text()) - 25.0) < 0.01

            # Tooltip raggiungibile da tastiera, associato via aria-describedby, chiuso con Escape.
            help_btn = page.locator('.smart-help[aria-describedby="smartReductionTip"]')
            help_btn.focus()
            page.keyboard.press("Enter")
            tip = page.locator("#smartReductionTip")
            assert help_btn.get_attribute("aria-expanded") == "true"
            tip_info = page.evaluate(
                """() => {
                    const el = document.getElementById('smartReductionTip');
                    const cs = getComputedStyle(el);
                    const btn = el.previousElementSibling;
                    return [cs.visibility, cs.opacity, cs.display, el.textContent, el.getBoundingClientRect().toJSON(),
                        btn?.outerHTML, el.matches('.smart-help[aria-expanded="true"] + .smart-tooltip'),
                        [...document.styleSheets].flatMap(s => { try { return [...s.cssRules].map(r => r.cssText); } catch { return []; } })
                            .filter(t => t.includes('smart-tooltip') || t.includes('aria-expanded')).slice(-8)];
                }"""
            )
            assert tip.is_visible() and "100 × (ΣB − ΣA) / ΣB" in _norm_text(tip.inner_text()), tip_info
            page.keyboard.press("Escape")
            tip.wait_for(state="hidden")
            assert help_btn.get_attribute("aria-expanded") == "false"

            # Dialog tastiera con focus intrappolato e ripristinato.
            detail_trigger = row_b.locator("[data-smart-detail]")
            detail_trigger.focus()
            page.keyboard.press("Enter")
            page.wait_for_selector("#smartDetailDialog[open]")
            assert page.evaluate("document.activeElement?.id") == "btnCloseSmartDetail"
            detail_text = _norm_text(page.locator("#smartDetailBody").inner_text())
            assert "req_B" in detail_text and "−500" in detail_text and "Confrontabile" in detail_text
            page.keyboard.press("Tab")
            assert page.evaluate("document.getElementById('smartDetailDialog').contains(document.activeElement)")
            page.keyboard.press("Escape")
            page.locator("#smartDetailDialog").wait_for(state="hidden")
            assert page.evaluate("document.activeElement?.getAttribute('data-smart-detail')") == "req_B"

            # Campione insufficiente: integrazione con split senza riferimento -> N/D e copertura 0%.
            page.locator('[data-smart-question="integration-test"]').click()
            page.wait_for_selector('#smartCoverage[data-coverage-status="insufficient"]')
            assert _norm_text(page.locator('[data-kpi="smartReduction"] .kpi-value').inner_text()) == "N/D"
            assert "Campione insufficiente" in _norm_text(page.locator("#smartMinimumCoverage").inner_text())

            # Filtro senza corrispondenze -> stato vuoto con azzeramento.
            page.locator("#smartProject").select_option("proj:beta")
            page.wait_for_selector('#smartEmptyState[data-empty-kind="filtered"]')
            empty_text = _norm_text(page.locator("#smartEmptyState").inner_text())
            assert "Nessuna decisione corrisponde ai filtri selezionati" in empty_text
            assert "non sono obbligatorie per usare Daily" in empty_text
            page.locator("#smartResetEmpty").click()
            page.wait_for_selector("#smartDecisionTable")
            assert page.locator("#smartDecisionTable tbody tr").count() == 7

            # Approfondimento per progetto e chat: la tabella filtra, i totali canonici non vengono ricalcolati in locale.
            _smart_filter_project(page, "proj:alpha")
            page.wait_for_selector('#smartDecisionTable tr[data-decision-id="req_G"]')
            assert page.locator("#smartDecisionTable tbody tr").count() == 5
            assert _norm_text(page.locator('[data-kpi="smartCounts"] .kpi-value').inner_text()) == "5"
            page.locator("#smartConversation").select_option("chat_gamma")
            page.wait_for_selector('#smartDecisionTable tr[data-decision-id="req_G"]')
            page.locator('#smartDecisionTable tr[data-decision-id="req_A"]').wait_for(state="detached")
            assert page.locator('#smartDecisionTable tr[data-decision-id="req_G"]').count() == 1
            assert "Filtro approfondimento" in _norm_text(page.locator("#smartDecisions").inner_text())
            assert "I totali canonici" in _norm_text(page.locator("#smartRequests").inner_text())
            assert _norm_text(page.locator('[data-kpi="smartCounts"] .kpi-value').inner_text()) == "5"
            page.locator("#smartClearConversation").click()
            page.wait_for_selector('#smartDecisionTable tr[data-decision-id="req_A"]')
            assert page.locator("#smartDecisionTable tbody tr").count() == 5
            page.locator("#smartReset").click()
            page.wait_for_selector('#smartDecisionTable tr[data-decision-id="req_G"]')
            assert page.locator("#smartDecisionTable tbody tr").count() == 7

            # Integrazione nelle viste esistenti.
            _smart_click_nav(page, "orchestration")
            orchestration_card = _norm_text(page.locator("#orchestrationSmartCard").inner_text())
            assert "Diretta" in orchestration_card and "Delega" in orchestration_card
            assert "Suddivisione" in orchestration_card and "Blocco" in orchestration_card
            assert "5/7" in orchestration_card and "60,00%" in orchestration_card, orchestration_card

            _smart_click_nav(page, "costs")
            costs_card = _norm_text(page.locator("#costsSmartCard").inner_text())
            assert "54,62%" in costs_card and "La quota dell'abbonamento non è misurata" in costs_card
            assert "EUR" in costs_card and "Valute separate senza conversione" in costs_card

            _smart_click_nav(page, "tasks")
            spec_card = page.locator("#tasksSmartCard")
            spec_text = _norm_text(spec_card.inner_text())
            assert "Campioni equivalenti" in spec_text
            assert "nessun suggerimento viene applicato automaticamente" in spec_text
            assert "non modifica lo storico dei worker" in spec_text
            assert "Latenza, rielaborazioni e recuperi" in spec_text
            unit_group = spec_card.locator("#smartSpecializationsTable tbody tr").filter(has_text="Test unitari (unit-test)")
            assert unit_group.count() == 1, spec_text
            unit_cells = [_norm_text(unit_group.locator("td").nth(i).inner_text()) for i in range(10)]
            assert "L2 · C1 · R1" in unit_cells[2], unit_cells
            assert "deepseek/deepseek-v4.1-flash" in unit_cells[3], unit_cells
            assert unit_cells[4] == "2" and unit_cells[5] == "2/2", unit_cells
            assert "3250 token" in unit_cells[6] and unit_cells[7] == "1", unit_cells
            assert unit_cells[8] == "10.000" and "0,035" in unit_cells[9] and "€" in unit_cells[9], unit_cells

            # Demo: solo A/B/C sintetici, filtro coerente, export locale senza toccare il DB reale.
            page.locator("#demoModeToggle").check()
            _smart_click_nav(page, "smart")
            assert page.locator("#demoBanner:not(.hidden)").count() == 1
            assert page.locator("#smartDecisionTable tbody tr").count() == 3
            assert page.locator('#smartDecisionTable tr[data-decision-id="req_G"]').count() == 0
            assert _norm_text(page.locator('[data-kpi="smartReduction"] .kpi-value').inner_text()) == "54,17%"
            with page.expect_download() as download_info:
                page.locator("#btnSmartExportCsv").click()
            demo_csv_path = root / "smart-demo.csv"
            download_info.value.save_as(demo_csv_path)
            demo_rows = list(csv.DictReader(io.StringIO(demo_csv_path.read_text(encoding="utf-8"))))
            assert len(demo_rows) == 3 and sum(int(r["observedOpenAiTokens"]) for r in demo_rows) == 6500
            with page.expect_download() as download_info_json:
                page.locator("#btnSmartExportJson").click()
            demo_json_path = root / "smart-demo.json"
            download_info_json.value.save_as(demo_json_path)
            demo_projection = json.loads(demo_json_path.read_text(encoding="utf-8"))
            assert len(demo_projection["rows"]) == 3 and demo_projection["summary"]["decisions"] == 3
            _smart_filter_category(page, "integration-test")
            page.wait_for_selector('#smartEmptyState[data-empty-kind="filtered"]')
            page.locator("#smartResetEmpty").click()
            page.wait_for_selector("#smartDecisionTable")
            assert page.locator("#smartDecisionTable tbody tr").count() == 3
            page.locator("#demoModeToggle").uncheck()
            page.wait_for_selector('#smartDecisionTable tr[data-decision-id="req_G"]')
            assert page.locator("#smartDecisionTable tbody tr").count() == 7

            # Responsive Smart + viste integrate a 1440, 1024 e 390.
            for width, height in [(1440, 850), (1024, 850), (390, 850)]:
                page.set_viewport_size({"width": width, "height": height})
                _smart_click_nav(page, "smart")
                _smart_wait_ready(page)
                _assert_no_overflow(page, f"Smart {width}x{height}")
                if width <= 900:
                    assert page.evaluate(
                        "getComputedStyle(document.getElementById('navList')).display === 'none'"
                    ), "La navigazione mobile deve richiudersi dopo la scelta"
                    assert page.locator("#smartApply").is_visible()
                    assert page.locator("#smartProject").is_visible()
                else:
                    assert page.locator("#smartDecisionTable").is_visible()

            page.set_viewport_size({"width": 390, "height": 850})
            for view, card_id in [
                ("overview", "#overviewSmartCard"),
                ("orchestration", "#orchestrationSmartCard"),
                ("costs", "#costsSmartCard"),
                ("tasks", "#tasksSmartCard"),
            ]:
                _smart_click_nav(page, view)
                page.wait_for_selector(card_id)
                _assert_no_overflow(page, f"{view} Smart 390x850")

            browser.close()
        assert not external_requests, f"Richieste esterne inattese: {external_requests}"
        assert not console_errors, f"Errori console Smart: {console_errors}"
        assert not page_errors, f"Eccezioni pagina Smart: {page_errors}"
        assert not bad_responses, f"Risposte HTTP >= 400 Smart: {bad_responses}"
        result["smartChecked"] = True
        result["smartA11y"] = {"keyboard": True, "tooltip": True, "dialogFocus": True, "responsive": True}
    finally:
        _stop_review_fixture(proc)


def verify_smart_empty(tmp_root: Path, result: dict) -> None:
    """SD-12: archivio vuoto, spiegazione fonti opzionali e passaggio esplicito alla Demo."""
    proc, info, _home, _root = _start_smart_fixture(tmp_root, "smart-empty", SMART_EMPTY_BOOTSTRAP_JS)
    url = info["url"]
    console_errors: list[str] = []
    page_errors: list[str] = []
    bad_responses: list[str] = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1440, "height": 850})
            external = _guard_local_requests(page)
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda exc: page_errors.append(str(exc)))
            page.on("response", lambda resp: bad_responses.append(f"{resp.status} {resp.url}") if resp.status >= 400 else None)
            page.goto(url, wait_until="domcontentloaded")
            page.wait_for_selector("text=Conversazioni principali")
            _smart_click_nav(page, "smart")
            page.wait_for_selector('#smartEmptyState[data-empty-kind="no-data"]')
            _smart_click_nav(page, "settings")
            page.wait_for_selector("#srcSmart")
            before = page.request.get(f"{url}/api/settings").json()["settings"]["sources"]
            page.locator("#srcSmart").set_checked(not before["smart"])
            with page.expect_response(lambda r: "/api/settings" in r.url and r.request.method == "POST") as saved:
                page.click("#btnSaveSettings")
            assert saved.value.json()["settings"]["sources"] == {**before, "smart": not before["smart"]}
            _smart_click_nav(page, "smart")
            page.wait_for_selector('#smartEmptyState[data-empty-kind="no-data"]')
            empty_text = _norm_text(page.locator("#smartEmptyState").inner_text())
            assert "Nessun dato Smart Delegation disponibile" in empty_text
            assert "fonti locali opzionali" in empty_text
            assert "non sono obbligatorie per usare Daily" in empty_text
            assert "La raccolta analytics" in empty_text
            page.locator("#smartOpenDemo").click()
            page.wait_for_selector("#smartDecisionTable")
            assert page.locator("#demoModeToggle").is_checked()
            assert page.locator("#demoBanner:not(.hidden)").count() == 1
            assert page.locator("#smartDecisionTable tbody tr").count() == 3
            assert _norm_text(page.locator('[data-kpi="smartReduction"] .kpi-value').inner_text()) == "54,17%"
            real_after = page.request.get(f"{url}/api/analytics/smart?days=30")
            assert real_after.status == 200 and real_after.json()["summary"]["decisions"] == 0
            browser.close()
        assert not external, f"Richieste esterne inattese: {external}"
        assert not console_errors, f"Errori console empty Smart: {console_errors}"
        assert not page_errors, f"Eccezioni pagina empty Smart: {page_errors}"
        assert not bad_responses, f"Risposte HTTP >= 400 empty Smart: {bad_responses}"
        result["smartEmptyChecked"] = True
    finally:
        _stop_review_fixture(proc)


def verify_smart_load(tmp_root: Path, result: dict) -> None:
    """SD-12/T31: 1000 richieste sintetiche, tempi API/vista/filtro e paginazione."""
    proc, info, _home, _root = _start_smart_fixture(tmp_root, "smart-load", SMART_BULK_BOOTSTRAP_JS)
    url = info["url"]
    console_errors: list[str] = []
    page_errors: list[str] = []
    bad_responses: list[str] = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1440, "height": 850})
            external = _guard_local_requests(page)
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda exc: page_errors.append(str(exc)))
            page.on("response", lambda resp: bad_responses.append(f"{resp.status} {resp.url}") if resp.status >= 400 else None)

            api_start = time.perf_counter()
            api_resp = page.request.get(f"{url}/api/analytics/smart?days=30&category=unit-test")
            api_ms = (time.perf_counter() - api_start) * 1000.0
            assert api_resp.status == 200
            api_data = api_resp.json()
            assert api_data["summary"]["decisions"] == 1000, api_data["summary"]
            assert api_data["summary"]["uniqueRequests"] == 1000

            page.goto(url, wait_until="domcontentloaded")
            page.wait_for_selector("text=Conversazioni principali")
            open_start = time.perf_counter()
            _smart_click_nav(page, "smart")
            page.wait_for_selector('#smartDecisionCount:has-text("1000")')
            open_ms = (time.perf_counter() - open_start) * 1000.0
            assert page.locator("#smartDecisionTable tbody tr").count() == 25
            assert "Pagina 1 di 40" in _norm_text(page.locator("#smartPageInfo").inner_text())
            assert page.locator("#smartPrev").is_disabled()
            assert not page.locator("#smartNext").is_disabled()
            _assert_no_overflow(page, "load Smart 1440x850")
            page.locator("#smartNext").click()
            page.wait_for_selector('#smartPageInfo:has-text("Pagina 2 di 40")')
            assert page.locator("#smartDecisionTable tbody tr").count() == 25
            assert page.locator("#smartPageInfo").is_visible()

            filter_start = time.perf_counter()
            _smart_filter_category(page, "integration-test")
            page.wait_for_selector('#smartEmptyState[data-empty-kind="filtered"]')
            ui_filter_ms = (time.perf_counter() - filter_start) * 1000.0
            assert ui_filter_ms < 10000, f"Filtro UI 1000 richieste troppo lento: {ui_filter_ms:.1f} ms"
            browser.close()
        assert not external, f"Richieste esterne inattese: {external}"
        assert not console_errors, f"Errori console load Smart: {console_errors}"
        assert not page_errors, f"Eccezioni pagina load Smart: {page_errors}"
        assert not bad_responses, f"Risposte HTTP >= 400 load Smart: {bad_responses}"
        assert api_ms < 5000, f"API Smart 1000 richieste troppo lenta: {api_ms:.1f} ms"
        assert open_ms < 10000, f"Apertura vista Smart 1000 richieste troppo lenta: {open_ms:.1f} ms"
        seed_ms = float(info.get("seedMs") or 0)
        assert seed_ms < 60000, f"Seed sintetico 1000 richieste troppo lento: {seed_ms:.1f} ms"
        result["smartLoad1000"] = {
            "requests": 1000,
            "fixtureSeedMs": round(seed_ms, 1),
            "apiFilterMs": round(api_ms, 1),
            "openViewMs": round(open_ms, 1),
            "uiFilterMs": round(ui_filter_ms, 1),
        }
    finally:
        _stop_review_fixture(proc)


def verify_smart_composite(tmp_root: Path, result: dict) -> None:
    """R2-F5a/F5b/G1: stessa decisione e richiesta su progetti distinti, dettaglio e valute."""
    proc, info, _home, _root = _start_smart_fixture(
        tmp_root, "smart-composite", SMART_COMPOSITE_BOOTSTRAP_JS
    )
    url = info["url"]
    console_errors: list[str] = []
    page_errors: list[str] = []
    bad_responses: list[str] = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1440, "height": 850})
            external = _guard_local_requests(page)
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda exc: page_errors.append(str(exc)))
            page.on("response", lambda resp: bad_responses.append(f"{resp.status} {resp.url}") if resp.status >= 400 else None)

            page.goto(url, wait_until="networkidle")
            _smart_click_nav(page, "smart")
            _smart_wait_ready(page)
            assert page.locator("#smartDecisionTable tbody tr").count() == 3
            assert _norm_text(page.locator('[data-kpi="smartCounts"] .kpi-value').inner_text()) == "3"

            same_rows = page.locator('#smartDecisionTable tr[data-decision-id="dec_same"]')
            assert same_rows.count() == 2
            alpha_row = page.locator(
                '#smartDecisionTable tr[data-decision-id="dec_same"][data-project-key="proj_key_alpha"]'
            )
            beta_row = page.locator(
                '#smartDecisionTable tr[data-decision-id="dec_same"][data-project-key="proj_key_beta"]'
            )
            assert alpha_row.count() == 1 and beta_row.count() == 1
            alpha_cost = _norm_text(alpha_row.locator("td").nth(9).inner_text())
            beta_cost = _norm_text(beta_row.locator("td").nth(9).inner_text())
            assert alpha_cost == "0,01 USD", alpha_cost
            assert beta_cost == "0,02 USD", beta_cost
            assert alpha_cost.count("USD") == 1 and beta_cost.count("USD") == 1

            alpha_row.locator("[data-smart-detail]").click()
            page.wait_for_selector("#smartDetailDialog[open]")
            alpha_detail = _norm_text(page.locator("#smartDetailBody").inner_text())
            assert "Alpha Composito" in alpha_detail and "proj_key_alpha" in alpha_detail
            alpha_cost_rows = page.locator("#smartDetailBody table tbody tr")
            assert alpha_cost_rows.count() == 1
            alpha_cells = [_norm_text(text) for text in alpha_cost_rows.first.locator("td").all_inner_texts()]
            assert alpha_cells[0] == "USD"
            assert abs(_parse_intl_money(alpha_cells[1]) - 0.10) < 1e-9, alpha_cells
            assert abs(_parse_intl_money(alpha_cells[2]) - 0.01) < 1e-9, alpha_cells
            assert abs(_parse_intl_money(alpha_cells[3]) - 0.20) < 1e-9, alpha_cells
            assert alpha_cells[1].count("USD") == 1 and alpha_cells[2].count("USD") == 1
            page.keyboard.press("Escape")
            page.wait_for_function("!document.getElementById('smartDetailDialog').open")

            beta_row.locator("[data-smart-detail]").click()
            page.wait_for_selector("#smartDetailDialog[open]")
            beta_detail = _norm_text(page.locator("#smartDetailBody").inner_text())
            assert "Beta Composito" in beta_detail and "proj_key_beta" in beta_detail
            assert "Alpha Composito" not in beta_detail
            beta_cost_rows = page.locator("#smartDetailBody table tbody tr")
            assert beta_cost_rows.count() == 1
            beta_cells = [_norm_text(text) for text in beta_cost_rows.first.locator("td").all_inner_texts()]
            assert beta_cells[0] == "USD"
            assert abs(_parse_intl_money(beta_cells[1]) - 0.20) < 1e-9, beta_cells
            assert abs(_parse_intl_money(beta_cells[2]) - 0.02) < 1e-9, beta_cells
            assert abs(_parse_intl_money(beta_cells[3]) - 0.40) < 1e-9, beta_cells
            assert beta_cells[1].count("USD") == 1 and beta_cells[2].count("USD") == 1
            page.keyboard.press("Escape")
            page.wait_for_function("!document.getElementById('smartDetailDialog').open")

            eur_row = page.locator('#smartDecisionTable tr[data-decision-id="dec_eur_only"]')
            eur_row.locator("[data-smart-detail]").click()
            page.wait_for_selector("#smartDetailDialog[open]")
            eur_detail = _norm_text(page.locator("#smartDetailBody").inner_text())
            eur_cost_rows = page.locator("#smartDetailBody table tbody tr")
            assert eur_cost_rows.count() == 1
            eur_cells = [_norm_text(text) for text in eur_cost_rows.first.locator("td").all_inner_texts()]
            assert eur_cells[0] == "EUR"
            assert abs(_parse_intl_money(eur_cells[1]) - 0.20) < 1e-9, eur_cells
            assert abs(_parse_intl_money(eur_cells[2]) - 0.03) < 1e-9, eur_cells
            assert eur_cells[3] == "N/D", eur_cells
            assert "USD" not in eur_detail
            page.keyboard.press("Escape")
            page.wait_for_function("!document.getElementById('smartDetailDialog').open")

            request_rows = page.locator("#smartRequestTable tbody tr")
            assert request_rows.count() == 3
            shared_requests = page.locator(
                '#smartRequestTable tbody tr[data-request-group="req_same"]'
            )
            assert shared_requests.count() == 2
            shared_projects = {
                shared_requests.nth(index).get_attribute("data-project-key")
                for index in range(2)
            }
            assert shared_projects == {"proj_key_alpha", "proj_key_beta"}

            _smart_filter_project(page, "proj:alpha")
            page.wait_for_function(
                "document.querySelectorAll('#smartDecisionTable tbody tr').length === 2"
            )
            assert page.locator("#smartDecisionTable tbody tr").count() == 2
            assert page.locator(
                '#smartDecisionTable tr[data-decision-id="dec_same"][data-project-key="proj_key_alpha"]'
            ).count() == 1
            assert page.locator(
                '#smartDecisionTable tr[data-decision-id="dec_same"][data-project-key="proj_key_beta"]'
            ).count() == 0
            assert _norm_text(page.locator('[data-kpi="smartCounts"] .kpi-value').inner_text()) == "2"
            browser.close()
        assert not external, f"Richieste esterne inattese: {external}"
        assert not console_errors, f"Errori console Smart composite: {console_errors}"
        assert not page_errors, f"Eccezioni pagina Smart composite: {page_errors}"
        assert not bad_responses, f"Risposte HTTP >= 400 Smart composite: {bad_responses}"
        result["smartCompositeChecked"] = True
    finally:
        _stop_review_fixture(proc)

def _start_ux_fixture(tmp_root: Path, name: str, scenario: str):
    root = tmp_root / name
    root.mkdir(parents=True, exist_ok=True)
    home = root / ".codex"
    home.mkdir(parents=True, exist_ok=True)
    env = os.environ.copy()
    env["TEST_CODEX_HOME"] = str(home)
    env["CODEX_HOME"] = str(home)
    env["TEST_UX_SCENARIO"] = scenario
    proc = subprocess.Popen(
        ["node", str(UX_DASHBOARD_FIXTURE)],
        cwd=str(root),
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
        raise RuntimeError(f"Fixture UX {scenario} non avviata: {err}")
    return proc, json.loads(line), home, root


def _ux_click_orchestration(page) -> None:
    mobile = page.viewport_size["width"] <= 900
    if mobile:
        hidden = page.evaluate(
            "getComputedStyle(document.getElementById('navList')).display === 'none'"
        )
        if hidden:
            page.locator("#btnMenuToggle").click()
            page.wait_for_timeout(60)
    page.locator('button[data-view="orchestration"]').click()
    page.wait_for_selector("#assistanceSection", timeout=10000)


def _ux_ready(page, requests_count: int | None = None, timeout: int = 12000) -> None:
    page.wait_for_selector(
        '#assistanceSection[data-ux-state="ready"]',
        timeout=timeout,
    )
    if requests_count is not None:
        page.wait_for_function(
            """(expected) => {
              const node = document.querySelector('[data-assistance-kpi="requests"] .kpi-value')
              return node && node.textContent.trim() === String(expected)
            }""",
            arg=requests_count,
            timeout=timeout,
        )


def verify_ux_assistance(tmp_root: Path, result: dict) -> None:
    """UX-11/A27-A30: Assistenza reale sintetica, filtri, export, dettaglio, Demo e responsive."""
    proc, info, _home, _root = _start_ux_fixture(tmp_root, "ux-assistance-main", "oracle")
    url = info["url"]
    console_errors: list[str] = []
    page_errors: list[str] = []
    bad_responses: list[str] = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(
                viewport={"width": 1440, "height": 850},
                accept_downloads=True,
            )
            external = _guard_local_requests(page)
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda exc: page_errors.append(str(exc)))
            page.on("response", lambda resp: bad_responses.append(f"{resp.status} {resp.url}") if resp.status >= 400 else None)

            page.goto(url, wait_until="domcontentloaded")
            page.wait_for_selector("text=Conversazioni principali")
            _ux_click_orchestration(page)
            _ux_ready(page, 5)

            def kpi(name: str) -> str:
                return _norm_text(page.locator(f'[data-assistance-kpi="{name}"]').inner_text())

            assert "Richieste identificate 5" in kpi("requests"), kpi("requests")
            assert "H1 4" in kpi("requests") and "H2 1" in kpi("requests")
            assert "ignoti 1" in kpi("requests")
            replies_text = kpi("replies")
            assert "Risposte registrate 4" in replies_text, replies_text
            assert "H1 3" in replies_text and "H2 1" in replies_text
            deliveries_text = kpi("deliveries")
            assert "Consegne confermate 3" in deliveries_text, deliveries_text
            assert "ignote 1" in deliveries_text and "pendenti 1" in deliveries_text
            assert "1/3" in kpi("success-h1"), kpi("success-h1")
            assert "1/1" in kpi("success-h2"), kpi("success-h2")
            assert "Ostacoli di permesso 1" in kpi("permission"), kpi("permission")
            assert "Sostituzioni 1" in kpi("replacements"), kpi("replacements")
            assert "Subentri 0" in kpi("takeovers"), kpi("takeovers")
            assert "1 min" in kpi("latency"), kpi("latency")
            assert "N/D" in kpi("costs"), kpi("costs")
            assert "Supervisori con risposta 1" in kpi("supervisors"), kpi("supervisors")

            reasons = _norm_text(page.locator('[data-assistance-panel="reasons"]').inner_text())
            assert "Permessi permissions 1" in reasons, reasons
            assert "Errore tecnico technical_error 1" in reasons, reasons
            assert "Prova insufficiente insufficient_proof 1" in reasons, reasons
            flow = _norm_text(page.locator('[data-assistance-panel="flow"]').inner_text())
            assert "1. Richiesta 5" in flow and "2. Risposta 4" in flow, flow
            assert "3. Consegna confermata 3" in flow and "4. Run verificato 3" in flow, flow
            assert page.locator('[data-assistance-panel="help"] summary').count() == 1
            assert "Dettaglio aggregati storici (1)" in _norm_text(
                page.locator('[data-assistance-panel="help"] summary').inner_text()
            )
            coverage_text = _norm_text(page.locator(".assistance-coverage").inner_text())
            assert "Policy" in coverage_text and "Segmenti di supervisione" in coverage_text

            detail_buttons = page.locator("[data-assistance-detail]")
            assert detail_buttons.count() == 5, detail_buttons.count()
            first_detail = detail_buttons.first
            first_detail.focus()
            page.keyboard.press("Enter")
            page.wait_for_selector("#assistanceDetailDialog[open]")
            assert "Dettaglio assistenza" in page.locator("#assistanceDetailTitle").inner_text()
            assert page.locator("#assistanceDetailBody [data-assistance-detail-stage]").count() == 4
            detail_text = _norm_text(page.locator("#assistanceDetailBody").inner_text())
            assert "Richiesta" in detail_text and "Risposta" in detail_text
            assert "Consegna" in detail_text and "Verifica" in detail_text
            assert "non dimostra causalità" in detail_text
            assert "Nessun testo libero, prompt" in detail_text
            for _ in range(4):
                page.keyboard.press("Tab")
                assert page.evaluate(
                    "document.getElementById('assistanceDetailDialog').contains(document.activeElement)"
                ), "Il focus è uscito dal dialogo Assistenza"
            page.keyboard.press("Escape")
            page.wait_for_function("!document.getElementById('assistanceDetailDialog').open")
            assert page.evaluate(
                "document.activeElement?.hasAttribute('data-assistance-detail') || false"
            ), "Il focus non è tornato al pulsante che ha aperto il dettaglio"

            # Filtro H2: la risposta della UI deriva dalla stessa API canonica.
            page.locator("#assistanceHelp").select_option("H2")
            with page.expect_response(
                lambda resp: "/api/ux/assistance?" in resp.url and resp.ok
            ) as filtered_info:
                page.locator("#assistanceApply").click()
            assert "help=H2" in filtered_info.value.url, filtered_info.value.url
            _ux_ready(page, 1)
            assert page.locator("[data-assistance-detail]").count() == 1
            assert "H2" in _norm_text(page.locator("[data-assistance-request]").inner_text())
            assert "N/D" in kpi("success-h1"), kpi("success-h1")
            assert "1/1" in kpi("success-h2"), kpi("success-h2")

            with page.expect_response(
                lambda resp: "/api/ux/assistance?" in resp.url and resp.ok
            ):
                page.locator("#assistanceReset").click()
            _ux_ready(page, 5)

            page.locator("#assistanceReason").select_option("permissions")
            with page.expect_response(
                lambda resp: "/api/ux/assistance?" in resp.url and resp.ok
            ) as reason_info:
                page.locator("#assistanceApply").click()
            assert "reason=permissions" in reason_info.value.url, reason_info.value.url
            _ux_ready(page, 1)
            assert "Permessi" in _norm_text(page.locator("[data-assistance-request]").inner_text())

            with page.expect_response(
                lambda resp: "/api/ux/assistance?" in resp.url and resp.ok
            ):
                page.locator("#assistanceReset").click()
            _ux_ready(page, 5)

            with page.expect_download() as download_info:
                page.locator('[data-assistance-export="summary.csv"]').click()
            download = download_info.value
            assert download.suggested_filename == "codex-ux-summary-csv.csv", download.suggested_filename

            # Collegamento facoltativo a Smart Delegation e ritorno.
            page.locator('[data-open-smart-view="true"]').first.click()
            _smart_wait_ready(page)
            _ux_click_orchestration(page)
            _ux_ready(page, 5)

            # Demo riconoscibile, senza mescolare dati reali e sintetici.
            with page.expect_response(
                lambda resp: "/api/ux/demo" in resp.url and resp.ok
            ):
                page.locator("#demoModeToggle").check()
            _ux_ready(page, 5)
            demo_banner = _norm_text(page.locator(".assistance-demo-note").inner_text())
            assert "Demo sintetica" in demo_banner and "campione UX A–E" in demo_banner
            assert "Richieste identificate 5" in kpi("requests")
            with page.expect_response(
                lambda resp: "/api/ux/assistance?" in resp.url and resp.ok
            ):
                page.locator("#demoModeToggle").uncheck()
            page.wait_for_selector(".assistance-demo-note", state="detached")
            _ux_ready(page, 5)

            # Tre viewport di accettazione, senza overflow orizzontale.
            for width, height in VIEWPORTS:
                page.set_viewport_size({"width": width, "height": height})
                page.wait_for_timeout(150)
                overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth")
                assert not overflow, f"Overflow Assistenza a {width}x{height}"
                if width <= 900:
                    hidden = page.evaluate(
                        "getComputedStyle(document.getElementById('navList')).display === 'none'"
                    )
                    assert hidden, "Navigazione mobile non collassata"
                    page.locator("#btnMenuToggle").click()
                    page.wait_for_timeout(80)
                    assert page.evaluate(
                        "getComputedStyle(document.getElementById('navList')).display !== 'none'"
                    )
                    page.locator("#btnMenuToggle").click()
            page.locator("[data-assistance-detail]").first.click()
            page.wait_for_selector("#assistanceDetailDialog[open]")
            box = page.locator("#assistanceDetailDialog").bounding_box()
            assert box is not None and box["x"] >= 0 and box["x"] + box["width"] <= 391, box
            assert not page.evaluate("document.documentElement.scrollWidth > window.innerWidth")
            page.keyboard.press("Escape")
            page.wait_for_function("!document.getElementById('assistanceDetailDialog').open")

            assert not external, f"Richieste esterne Assistenza: {external}"
            assert not console_errors, f"Errori console Assistenza: {console_errors}"
            assert not page_errors, f"Eccezioni pagina Assistenza: {page_errors}"
            assert not bad_responses, f"Risposte HTTP >= 400 Assistenza: {bad_responses}"

            # Errore applicativo recuperabile: intervallo invertito, poi reset riuscito.
            page.set_viewport_size({"width": 1440, "height": 850})
            page.locator("#assistanceFrom").fill("2026-12-31")
            page.locator("#assistanceTo").fill("2026-12-01")
            with page.expect_response(
                lambda resp: "/api/ux/assistance?" in resp.url
            ) as invalid_info:
                page.locator("#assistanceApply").click()
            assert invalid_info.value.status == 400, invalid_info.value.status
            page.wait_for_selector("#assistanceErrorState")
            error_text = _norm_text(page.locator("#assistanceErrorState").inner_text())
            assert "Impossibile caricare i dati di assistenza" in error_text
            assert "Intervallo filtri non valido" in error_text, error_text
            with page.expect_response(
                lambda resp: "/api/ux/assistance?" in resp.url and resp.ok
            ):
                page.locator("#assistanceErrorState [data-assistance-reset]").click()
            _ux_ready(page, 5)
            browser.close()
        result["uxAssistanceChecked"] = True
        result["uxAssistanceViewports"] = ["1440x850", "1024x850", "390x850"]
    finally:
        _stop_review_fixture(proc)


def verify_ux_assistance_states(tmp_root: Path, result: dict) -> None:
    """Stati vuoto, demo esplicita, import parziale e fonte disattivata."""
    for name, scenario in [
        ("ux-assistance-empty", "empty"),
        ("ux-assistance-partial", "partial"),
        ("ux-assistance-extended", "extended"),
        ("ux-assistance-disabled", "disabled"),
    ]:
        proc, info, _home, _root = _start_ux_fixture(tmp_root, name, scenario)
        console_errors: list[str] = []
        page_errors: list[str] = []
        bad_responses: list[str] = []
        try:
            with sync_playwright() as p:
                browser = p.chromium.launch(headless=True)
                page = browser.new_page(viewport={"width": 1024, "height": 850})
                external = _guard_local_requests(page)
                page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
                page.on("pageerror", lambda exc: page_errors.append(str(exc)))
                page.on("response", lambda resp: bad_responses.append(f"{resp.status} {resp.url}") if resp.status >= 400 else None)
                page.goto(info["url"], wait_until="domcontentloaded")
                page.wait_for_selector("text=Conversazioni principali")
                _ux_click_orchestration(page)
                if scenario == "empty":
                    page.wait_for_selector('#assistanceSection[data-ux-state="empty"]')
                    empty_text = _norm_text(page.locator("#assistanceEmptyState").inner_text())
                    assert "Nessun evento di assistenza disponibile" in empty_text, empty_text
                    assert page.locator("#assistanceOpenDemo").count() == 1
                    with page.expect_response(
                        lambda resp: "/api/ux/demo" in resp.url and resp.ok
                    ):
                        page.locator("#assistanceOpenDemo").click()
                    _ux_ready(page, 5)
                    assert "Demo sintetica" in _norm_text(
                        page.locator(".assistance-demo-note").inner_text()
                    )
                elif scenario == "partial":
                    _ux_ready(page, 5)
                    partial_text = _norm_text(
                        page.locator('[data-assistance-partial="true"]').inner_text()
                    )
                    assert "Import parziale" in partial_text, partial_text
                    assert "Anomalie fonte 1" in partial_text, partial_text
                    assert "Richieste identificate 5" in _norm_text(
                        page.locator('[data-assistance-kpi="requests"]').inner_text()
                    )
                elif scenario == "extended":
                    _ux_ready(page, 9)
                    extended_text = _norm_text(
                        page.locator('[data-assistance-partial="true"]').inner_text()
                    )
                    assert "Import parziale" in extended_text, extended_text
                    assert "eventi rifiutati 2" in extended_text, extended_text
                    assert "tempi negativi 1" in extended_text, extended_text
                    requests_text = _norm_text(
                        page.locator('[data-assistance-kpi="requests"]').inner_text()
                    )
                    assert "H1 6" in requests_text and "H2 2" in requests_text
                    assert "altri 1" in requests_text, requests_text
                    latency_text = _norm_text(
                        page.locator('[data-assistance-kpi="latency"]').inner_text()
                    )
                    assert "1 negativi" in latency_text, latency_text
                    assert page.locator('#assistanceHelp option[value="H3"]').count() == 1
                    page.locator("#assistanceHelp").select_option("H3")
                    with page.expect_response(
                        lambda resp: "/api/ux/assistance?" in resp.url and resp.ok
                    ) as h3_info:
                        page.locator("#assistanceApply").click()
                    assert "help=H3" in h3_info.value.url, h3_info.value.url
                    _ux_ready(page, 1)
                    h3_card = _norm_text(page.locator("[data-assistance-request]").inner_text())
                    h3_card_folded = h3_card.casefold()
                    assert "h3" in h3_card_folded and "risposta registrata" in h3_card_folded, h3_card
                    assert "non tentata" in h3_card_folded, h3_card
                    with page.expect_response(
                        lambda resp: "/api/ux/assistance?" in resp.url and resp.ok
                    ):
                        page.locator("#assistanceReset").click()
                    _ux_ready(page, 9)
                else:
                    page.wait_for_selector('#assistanceSection[data-ux-state="empty"]')
                    disabled_text = _norm_text(page.locator("#assistanceEmptyState").inner_text())
                    assert "Raccolta assistenza non attiva" in disabled_text, disabled_text
                    assert page.locator('[data-open-view="settings"]').count() == 1
                    assert page.locator('[data-assistance-kpi="requests"]').count() == 0
                assert not external, f"Richieste esterne {scenario}: {external}"
                assert not console_errors, f"Errori console {scenario}: {console_errors}"
                assert not page_errors, f"Eccezioni pagina {scenario}: {page_errors}"
                assert not bad_responses, f"Risposte HTTP {scenario}: {bad_responses}"
                browser.close()
        finally:
            _stop_review_fixture(proc)
    result["uxAssistanceStatesChecked"] = ["empty", "demo", "partial", "extended-h3", "disabled"]


def _run_ux_benchmark(script: Path, workdir: Path) -> dict:
    workdir.mkdir(parents=True, exist_ok=True)
    codex_home = workdir / ".codex-benchmark"
    codex_home.mkdir(parents=True, exist_ok=True)
    env = os.environ.copy()
    env["CODEX_HOME"] = str(codex_home)
    completed = subprocess.run(
        ["node", str(script)],
        cwd=str(workdir),
        env=env,
        capture_output=True,
        text=True,
        timeout=240,
        check=False,
    )
    assert completed.returncode == 0, f"Benchmark fallito {script.name}: {completed.stderr}"
    lines = [line for line in completed.stdout.splitlines() if line.strip()]
    assert lines, f"Benchmark senza output JSON: {script.name}"
    return json.loads(lines[-1])


def verify_ux_assistance_performance(tmp_root: Path, result: dict) -> None:
    """A31: 1000 run sintetici, tre misure e confronto mediano con la baseline."""
    baseline = _run_ux_benchmark(
        UX_BASELINE_BENCHMARK,
        tmp_root / "ux-benchmark-baseline",
    )
    current = _run_ux_benchmark(
        UX_DASHBOARD_BENCHMARK,
        tmp_root / "ux-benchmark-current",
    )
    assert current.get("kind") == "cxo-ux-a31-benchmark", current
    assert current.get("runs") == 1000, current
    assert current.get("samples") == 3 and len(current.get("results", [])) == 3, current
    assert len(baseline.get("median", [])) == 3, baseline
    assert len(current.get("median", [])) == 3, current
    metrics = current.get("ms") or ["import", "view", "filter"]
    comparison = {}
    for index, metric in enumerate(metrics):
        base_value = float(baseline["median"][index])
        current_value = float(current["median"][index])
        assert base_value > 0 and current_value >= 0, (metric, base_value, current_value)
        ratio = round(current_value / base_value, 3) if base_value > 0 else None
        comparison[metric] = {
            "baselineMs": base_value,
            "currentMs": current_value,
            "ratio": ratio,
            "regression": bool(ratio is not None and ratio > 1.0),
        }
    result["uxAssistancePerformance"] = {
        "runs": 1000,
        "samples": 3,
        "baseline": baseline,
        "current": current,
        "comparison": comparison,
    }


def _start_live_fixture(root: Path, name: str, bootstrap: str):
    """Avvia un server effimero per la vista live con fixture sintetiche isolate."""
    home = root / ".codex"
    project_root = root / "project-live"
    home.mkdir(parents=True, exist_ok=True)
    project_root.mkdir(parents=True, exist_ok=True)
    env = os.environ.copy()
    env["TEST_CODEX_HOME"] = str(home)
    env["TEST_PROJECT_ROOT"] = str(project_root)
    env["TEST_SERVER_PATH"] = str(PLUGIN_SERVER)
    proc = subprocess.Popen(
        ["node", "--input-type=module", "-e", bootstrap],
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
        raise RuntimeError(f"Server vista live {name} non avviato: {err}")
    return proc, json.loads(line), project_root


def _age_live_fixture(project_root: Path, minutes: int = 12) -> None:
    """Invecchia i file di stato del progetto live per il badge "Stale"."""
    old_dt = datetime.now(timezone.utc) - timedelta(minutes=minutes)
    old_iso = old_dt.isoformat().replace("+00:00", "Z")
    old_ms = int(old_dt.timestamp() * 1000)
    old_epoch = old_dt.timestamp()
    plans_dir = project_root / ".orchestrator" / "plans"
    runs_dir = project_root / ".orchestrator" / "runs"
    worktrees_path = project_root / ".orchestrator" / "worktrees-state.json"
    for path in sorted(runs_dir.glob("*.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        data["startedAt"] = old_ms - 60000
        data["updatedAt"] = old_ms
        path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    for path in sorted(runs_dir.glob("*.events.jsonl")):
        lines = []
        for line in path.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            event = json.loads(line)
            event["at"] = old_ms
            lines.append(json.dumps(event))
        path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    if worktrees_path.exists():
        data = json.loads(worktrees_path.read_text(encoding="utf-8"))
        for worktree in data.get("worktrees", []):
            worktree["createdAt"] = old_iso
            worktree["updatedAt"] = old_iso
        worktrees_path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    for path in sorted(plans_dir.glob("*.json")):
        os.utime(path, (old_epoch, old_epoch))


def verify_live_view(tmp_root: Path, result: dict) -> None:
    """V3-08: vista live, SSE live_update, risparmio 3 modalità, badge e responsive."""
    root = tmp_root / "live-view"
    root.mkdir()
    proc, info, _project_root = _start_live_fixture(root, "live", LIVE_BOOTSTRAP_JS)
    try:
        url = info["url"]
        state_path = Path(info["statePath"])
        assert state_path.exists(), f"File di stato live mancante: {state_path}"

        console_errors: list[str] = []
        page_errors: list[str] = []
        bad_responses: list[str] = []
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1440, "height": 850})
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda exc: page_errors.append(str(exc)))
            page.on("response", lambda resp: bad_responses.append(f"{resp.status} {resp.url}") if resp.status >= 400 else None)

            page.goto(url, wait_until="networkidle")
            page.wait_for_selector("text=Conversazioni principali")

            # 1. Pannello "Risparmio 3 modalità" in cima alla Panoramica.
            panel = page.locator("#savingsModesPanel")
            panel.wait_for(state="visible")
            assert page.evaluate("document.querySelector('#content').firstElementChild?.id") == "savingsModesPanel", (
                "Il pannello del risparmio deve stare in cima alla dashboard"
            )
            approvals = page.locator("#autoReviewPanel")
            assert approvals.is_visible()
            assert approvals.locator("dd").all_text_contents() == ["0", "0", "N/D", "N/D"]
            assert "codex-auto-review" in approvals.inner_text()
            assert "DeepSeek" in approvals.inner_text()
            panel_text = _norm_text(panel.inner_text())
            for fragment in [
                "Risparmio 3 modalità", "Solo OpenAI", "Ibrida", "Solo Esterni",
                "Quota OpenAI risparmiata", "Risparmio economico equivalente API",
                "pricedPct", "Turni Root", "Turni coordinatore", "Turni worker", "Turni in attesa",
            ]:
                assert fragment in panel_text, f"Frammento mancante nel pannello risparmio: {fragment}\n{panel_text}"
            # Perimetro vuoto: N/D esplicito, mai 0.
            assert "N/D" in panel_text, panel_text
            for mode_key in ("openai-only", "hybrid", "external-only"):
                quota = _norm_text(page.locator(f"#savingsQuota-{mode_key}").inner_text())
                assert quota == "N/D", f"Quota attesa N/D su perimetro vuoto ({mode_key}): {quota!r}"

            api_savings = page.request.get(f"{url}/api/savings?mode=all")
            assert api_savings.status == 200, api_savings.status
            savings_json = api_savings.json()
            assert set(savings_json["modes"].keys()) == {"openai-only", "hybrid", "external-only"}, savings_json["modes"].keys()
            assert savings_json["modes"]["hybrid"]["savingsAbsolute"] is None, savings_json["modes"]["hybrid"]
            assert savings_json["modes"]["hybrid"]["quotaOpenAiSavedPct"] is None
            assert savings_json["modes"]["hybrid"]["pricedPct"] is None
            assert savings_json["mode"] == "all"

            # 2. Vista live: badge "Live", avanzamento 2/8, tabella e riepiloghi.
            _open_view(page, "live")
            page.locator("#liveConnectionBadge").wait_for(state="visible")
            page.wait_for_function(
                "(label) => document.querySelector('#liveConnectionBadge')?.textContent === label",
                arg="Live",
                timeout=8000,
            )
            page.wait_for_function(
                "(fragment) => (document.querySelector('#liveProgressCount')?.textContent || '').includes(fragment)",
                arg="2/8",
                timeout=8000,
            )
            rows = page.locator("#liveTicketTable tbody tr")
            assert rows.count() == 8, f"Righe ticket attese 8, trovate {rows.count()}"
            t03 = page.locator('#liveTicketTable tbody tr[data-ticket-id="T-03"]')
            assert t03.get_attribute("data-status") == "running"
            assert "in corso" in _norm_text(t03.inner_text())
            t05_row = page.locator('#liveTicketTable tbody tr[data-ticket-id="T-05"]')
            assert "HELP H1" in _norm_text(t05_row.inner_text()), _norm_text(t05_row.inner_text())
            live_text = page.locator("#content").inner_text()
            for fragment in [
                "Subagenti invocati", "HELP aperti (1)", "H1",
                "Ticket del piano (8)", "proofRef", "Worktree / Branch", "2 completati", "2 in corso", "1 bloccati", "3 in coda",
            ]:
                assert fragment in live_text, f"Frammento mancante nella vista live: {fragment}\n{live_text}"
            subagents_total = _norm_text(page.locator("#liveSubagentsTotal").inner_text())
            assert subagents_total == "3", f"Subagenti attesi 3, trovati {subagents_total}"

            # 3. SSE live_update: T-03 da running a verified, 2/8 → 3/8 senza ricaricare.
            page.evaluate("window.__cxoLiveMarker = 'no-reload'")
            state = json.loads(state_path.read_text(encoding="utf-8"))
            assert state["tickets"]["T-03"] == "running", state["tickets"]
            state["tickets"]["T-03"] = "verified"
            state_path.write_text(json.dumps(state, indent=2) + "\n", encoding="utf-8")
            page.wait_for_function(
                "(fragment) => (document.querySelector('#liveProgressCount')?.textContent || '').includes(fragment)",
                arg="3/8",
                timeout=12000,
            )
            assert page.locator('#liveTicketTable tbody tr[data-ticket-id="T-03"]').get_attribute("data-status") == "verified"
            assert "verificato" in _norm_text(page.locator('#liveTicketTable tbody tr[data-ticket-id="T-03"]').inner_text())
            assert page.evaluate("window.__cxoLiveMarker === 'no-reload'"), (
                "L'aggiornamento live non deve ricaricare la pagina"
            )
            assert page.locator("#liveConnectionBadge").inner_text() == "Live"

            # 4. Badge "Riconnessione" quando il canale SSE cade, poi "Live" alla ripresa.
            page.context.set_offline(True)
            page.wait_for_function(
                "(label) => document.querySelector('#liveConnectionBadge')?.textContent === label",
                arg="Riconnessione",
                timeout=8000,
            )
            page.context.set_offline(False)
            page.wait_for_function(
                "(label) => document.querySelector('#liveConnectionBadge')?.textContent === label",
                arg="Live",
                timeout=20000,
            )

            # 5. Badge "Stale" quando l'ultima attività supera la soglia.
            _age_live_fixture(_project_root)
            page.wait_for_function(
                "(label) => document.querySelector('#liveConnectionBadge')?.textContent === label",
                arg="Stale",
                timeout=12000,
            )

            # 6. Responsive 1440×850, 1024×850, 390×850 (senza overflow orizzontale).
            for width, height in VIEWPORTS:
                page.set_viewport_size({"width": width, "height": height})
                page.wait_for_timeout(150)
                _assert_no_overflow(page, f"vista live {width}x{height}")
                if width <= 900:
                    nav_hidden = page.evaluate(
                        "getComputedStyle(document.getElementById('navList')).display === 'none'"
                    )
                    assert nav_hidden, "Su smartphone la nav deve essere collassata di default"
                    _open_view(page, "live")
                    page.wait_for_timeout(150)
                    assert page.locator("#liveProgressCount").count() == 1
                    _assert_no_overflow(page, f"vista live {width}x{height} dopo riapertura")

            browser.close()

        offline_noise = [msg for msg in console_errors if "ERR_INTERNET_DISCONNECTED" not in msg]
        assert not offline_noise, f"Errori console vista live: {offline_noise}"
        assert not page_errors, f"Eccezioni pagina vista live: {page_errors}"
        assert not bad_responses, f"Risposte HTTP >= 400 vista live: {bad_responses}"
        result["liveViewChecked"] = True
    finally:
        _stop_review_fixture(proc)


def verify_live_empty(tmp_root: Path, result: dict) -> None:
    """V3-08: stato vuoto pulito senza alcun lavoro attivo."""
    root = tmp_root / "live-empty"
    root.mkdir()
    proc, info, _project_root = _start_live_fixture(root, "empty", LIVE_EMPTY_BOOTSTRAP_JS)
    try:
        url = info["url"]
        console_errors: list[str] = []
        page_errors: list[str] = []
        bad_responses: list[str] = []
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1440, "height": 850})
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda exc: page_errors.append(str(exc)))
            page.on("response", lambda resp: bad_responses.append(f"{resp.status} {resp.url}") if resp.status >= 400 else None)

            page.goto(url, wait_until="networkidle")
            page.wait_for_selector("text=Conversazioni principali")
            assert page.evaluate("document.getElementById('liveBanner').classList.contains('hidden')"), (
                "Il banner live deve restare nascosto senza lavoro attivo"
            )
            _open_view(page, "live")
            page.locator("#liveConnectionBadge").wait_for(state="visible")
            page.wait_for_function(
                "(label) => document.querySelector('#liveConnectionBadge')?.textContent === label",
                arg="Nessun lavoro attivo",
                timeout=8000,
            )
            empty_text = _norm_text(page.locator("#content").inner_text())
            assert "Nessun piano attivo" in empty_text, empty_text
            assert page.locator("#liveTicketTable").count() == 0, "Nessuna tabella ticket nello stato vuoto"
            assert page.locator("#liveProgressCount").count() == 0, "Nessun contatore di avanzamento nello stato vuoto"
            browser.close()

        assert not console_errors, f"Errori console stato vuoto: {console_errors}"
        assert not page_errors, f"Eccezioni pagina stato vuoto: {page_errors}"
        assert not bad_responses, f"Risposte HTTP >= 400 stato vuoto: {bad_responses}"
        result["liveViewEmptyChecked"] = True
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
                page.wait_for_selector('#chatDetail:not(.hidden):not(:has-text("Caricamento"))')
                det30 = page.locator("#chatDetail").inner_text()
                assert "200 token" in det30, f"Atteso 200 token a 30gg nel dettaglio, trovato:\n{det30}"
                assert "270 token" not in det30, f"Non deve comparire 270 a 30gg:\n{det30}"

                # Passa a "Tutto lo storico"
                page.locator("#filterDays").select_option("")
                page.wait_for_timeout(250)
                page.wait_for_selector('button[data-chat-id="pw-main"]')
                page.locator('button[data-chat-id="pw-main"]').click()
                page.wait_for_selector('#chatDetail:not(.hidden):not(:has-text("Caricamento"))')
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
        verify_smart_main(Path(tmp), result)
        verify_smart_composite(Path(tmp), result)
        verify_smart_empty(Path(tmp), result)
        verify_smart_load(Path(tmp), result)
        verify_ux_assistance(Path(tmp), result)
        verify_ux_assistance_states(Path(tmp), result)
        verify_ux_assistance_performance(Path(tmp), result)
        verify_live_view(Path(tmp), result)
        verify_live_empty(Path(tmp), result)

        print(json.dumps(result))
        return 0


if __name__ == "__main__":
    sys.exit(main())
