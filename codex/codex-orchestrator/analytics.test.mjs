import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { resolveAnalyticsPaths, sha256Hex } from './plugins/codex-orchestrator/analytics/paths.mjs'
import { openAnalyticsDb, readSmartAnalyticsRows } from './plugins/codex-orchestrator/analytics/storage/db.mjs'
import { saveSettings } from './plugins/codex-orchestrator/analytics/settings.mjs'
import { importCodexRouter } from './plugins/codex-orchestrator/analytics/sources/router.mjs'
import {
  buildCostContext,
  isAutoReview,
  savePricingConfig,
} from './plugins/codex-orchestrator/analytics/metrics/costs.mjs'
import {
  parseFilters,
  getCostsView,
  getSavingsModes,
  getOverview,
  getModels,
} from './plugins/codex-orchestrator/analytics/metrics/queries.mjs'
import { createDashboardServer } from './plugins/codex-orchestrator/analytics/server/http.mjs'

const NATIVE_ROOT = fileURLToPath(new URL('.', import.meta.url))
const ANALYTICS_ROOT = join(NATIVE_ROOT, 'plugins', 'codex-orchestrator', 'analytics')
const CLI_PATH = join(NATIVE_ROOT, 'plugins', 'codex-orchestrator', 'cli.mjs')

function makeTempEnv() {
  const base = fs.mkdtempSync(join(os.tmpdir(), 'cxo-v4-analytics-'))
  const codexHome = join(base, '.codex')
  const project = join(base, 'proj')
  fs.mkdirSync(codexHome, { recursive: true })
  fs.mkdirSync(project, { recursive: true })
  return {
    base,
    codexHome,
    project,
    cleanup: () => {
      try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) } catch {}
    },
  }
}

function listMjsFiles(dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...listMjsFiles(full))
    else if (entry.name.endsWith('.mjs')) out.push(full)
  }
  return out
}

function runCli(args, { cwd, codexHome }) {
  const res = spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd,
    env: { ...process.env, CODEX_HOME: codexHome },
    encoding: 'utf8',
  })
  assert.equal(res.status, 0, `CLI fallita (${args.join(' ')}): ${res.stderr}\n${res.stdout}`)
  return JSON.parse(res.stdout)
}

test('analytics: zero import verso smart/, review/, ux/ o engine.mjs', () => {
  const files = listMjsFiles(ANALYTICS_ROOT)
  assert.ok(files.length >= 15, `Attesi almeno 15 file .mjs in analytics/, trovati ${files.length}`)
  const forbidden = /from\s+['"](?:\.\.\/)+(?:smart\/|review\/|ux\/|engine\.mjs)/
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8')
    assert.equal(forbidden.test(src), false, `Import legacy vietato in ${file}`)
  }
})

test('analytics: schema SQLite v5 e apertura idempotente', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name)
    for (const expected of ['schema_meta', 'projects', 'threads', 'runs', 'attempts', 'events', 'usage', 'charges', 'imports', 'pricing_versions', 'smart_decisions', 'review_campaigns']) {
      assert.ok(tables.includes(expected), `Tabella mancante: ${expected}`)
    }
    assert.equal(db.prepare("SELECT value FROM schema_meta WHERE key='schema_version'").get().value, '5')
    db.close()

    const db2 = await openAnalyticsDb(paths.analyticsDir)
    assert.equal(db2.prepare("SELECT value FROM schema_meta WHERE key='schema_version'").get().value, '5')
    db2.close()
  } finally {
    env.cleanup()
  }
})

test('analytics: import codex-router ed esclusione codex-auto-review dai risparmi', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    fs.mkdirSync(paths.routerDir, { recursive: true })
    const nowIso = new Date().toISOString()
    const events = [
      {
        at: nowIso,
        requestId: 'resp-worker-1',
        provider: 'deepseek',
        model: 'deepseek/deepseek-v4.1-flash',
        reasoningEffort: 'high',
        inputTokens: 10000,
        outputTokens: 2000,
        totalTokens: 12000,
        httpStatus: 200,
      },
      {
        at: nowIso,
        requestId: 'resp-autoreview-1',
        provider: 'openai',
        model: 'codex-auto-review',
        reasoningEffort: 'low',
        inputTokens: 50000,
        outputTokens: 5000,
        totalTokens: 55000,
        httpStatus: 200,
      },
    ]
    fs.writeFileSync(
      join(paths.routerDir, 'usage-events.jsonl'),
      events.map(e => JSON.stringify(e)).join('\n') + '\n',
      'utf8',
    )

    assert.equal(isAutoReview({ model: 'codex-auto-review' }), true)
    assert.equal(isAutoReview({ model: 'deepseek/deepseek-v4.1-flash' }), false)

    const savedSettings = saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: true } }, env.codexHome)
    savePricingConfig({
      currency: 'USD',
      versions: [
        {
          provider: 'openai',
          model: 'gpt-6.3-astra',
          currency: 'USD',
          input_per_m: 10,
          output_per_m: 30,
        },
        {
          provider: 'deepseek',
          model: 'deepseek/deepseek-v4.1-flash',
          currency: 'USD',
          input_per_m: 0.2,
          output_per_m: 0.6,
        },
      ],
    }, env.codexHome)

    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      const imported = importCodexRouter({ db, codexHome: env.codexHome, settings: savedSettings })
      assert.equal(imported.usageImported, 2)

      const costCtx = buildCostContext(db, env.codexHome)
      const filters = parseFilters({ baseline: 'astra-medium', mode: 'constant_tokens', savingsMode: 'all' })
      const overview = getOverview(db, filters, costCtx)
      const models = getModels(db, filters, costCtx)
      const costs = getCostsView(db, filters, costCtx)
      const savings = getSavingsModes(db, filters, costCtx, { mode: 'all' })

      assert.ok(overview)
      assert.ok(models)
      assert.ok(costs)
      assert.ok(savings.modes)
      const selected = costs.comparisons.find(c => c.baselineKey === 'astra-medium') || costs.comparisons[0]
      assert.ok(selected, 'Confronto baseline mancante')
      assert.equal(selected.totalRequests, 1)
      assert.equal(selected.comparableRequests, 1)
      assert.equal(selected.baselineEquivalent, 0.16)
      assert.equal(selected.actualEquivalent, 0.0032)
    } finally {
      db.close()
    }
  } finally {
    env.cleanup()
  }
})

test('analytics: lettura compatibile con tabelle storiche smart_decisions e review_campaigns', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      const nowIso = new Date().toISOString()
      const projectKey = 'proj_hist_1'
      db.prepare(
        'INSERT INTO projects (id, pseudonym, root_hash, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run('p1', projectKey, sha256Hex('hist'), 'Hist', nowIso, nowIso)
      db.prepare(
        `INSERT INTO smart_decisions (
          project_key, decision_id, request_group_id, supervisor_ref, algorithm_version, setup_version,
          action, reasons_json, role, category, complexity, risk, uncertainty, independent,
          estimates_json, estimate_provenance, estimate_coverage, coverage, created_at, updated_at,
          last_revision, verification, project_id, project_ref
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        projectKey, 'dec_1', 'grp_1', 'sup_1', 'v1', 'daily-v1',
        'delegate', '["isolated_context"]', 'explore', 'analysis', 1, 1, 0, 0,
        '{}', 'estimated', 'complete', 'complete', nowIso, nowIso,
        1, 'verified', 'p1', projectKey,
      )
      const rows = readSmartAnalyticsRows(db)
      assert.equal(rows.length, 1)
      assert.equal(rows[0].decisionId, 'dec_1')
      assert.equal(rows[0].action, 'delegate')

      db.prepare(
        'INSERT INTO review_campaigns (campaign_id, project_id, started_at, updated_at, state, revision, quality, log_digest) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      ).run('camp_1', 'p1', nowIso, nowIso, 'accepted', 1, 'complete', sha256Hex('log'))
      const count = db.prepare('SELECT count(*) as c FROM review_campaigns').get().c
      assert.equal(count, 1)
    } finally {
      db.close()
    }
  } finally {
    env.cleanup()
  }
})

test('analytics: server HTTP e CLI (--compact) con endpoint UX/trust rimossi', async () => {
  const env = makeTempEnv()
  let handle = null
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    db.close()

    const liveCompact = runCli(['analytics', 'live', '--compact'], { cwd: env.project, codexHome: env.codexHome })
    assert.equal(liveCompact.kind, 'cxo-analytics-live-snapshot')

    const savingsCompact = runCli(['analytics', 'savings', '--compact'], { cwd: env.project, codexHome: env.codexHome })
    assert.equal(Object.hasOwn(savingsCompact, 'comparisons'), false)
    assert.equal(Object.hasOwn(savingsCompact, 'baselines'), false)

    handle = await createDashboardServer({ codexHome: env.codexHome, port: 0, extraProjectRoots: [env.project] })
    for (const path of ['/', '/app.js', '/styles.css', '/api/health', '/api/session', '/api/overview', '/api/savings', '/api/models', '/api/live', '/api/settings']) {
      const res = await fetch(handle.url + path)
      assert.equal(res.status, 200, `GET ${path} atteso 200, ottenuto ${res.status}`)
    }
    for (const path of ['/api/hook-trust', '/api/ux/status', '/api/analytics/smart/history']) {
      const res = await fetch(handle.url + path)
      assert.equal(res.status, 404, `GET ${path} atteso 404, ottenuto ${res.status}`)
    }
  } finally {
    if (handle) await handle.close()
    env.cleanup()
  }
})
