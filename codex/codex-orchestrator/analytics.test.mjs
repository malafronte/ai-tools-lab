import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { resolveAnalyticsPaths, sha256Hex, normalizeFsPath } from './plugins/codex-orchestrator/analytics/paths.mjs'
import { openAnalyticsDb, readSmartAnalyticsRows, deleteByFilter } from './plugins/codex-orchestrator/analytics/storage/db.mjs'
import { saveSettings } from './plugins/codex-orchestrator/analytics/settings.mjs'
import { importCodexRouter } from './plugins/codex-orchestrator/analytics/sources/router.mjs'
import { reconcileLinks } from './plugins/codex-orchestrator/analytics/correlation/reconcile.mjs'
import {
  buildCostContext,
  isAutoReview,
  savePricingConfig,
  getBaselineCatalog,
  loadPricingConfig,
  mapModelToOpenRouterId,
  buildOpenRouterPricingPatch,
} from './plugins/codex-orchestrator/analytics/metrics/costs.mjs'
import {
  parseFilters,
  getCostsView,
  getSavingsModes,
  getOverview,
  getModels,
  getChatDetail,
} from './plugins/codex-orchestrator/analytics/metrics/queries.mjs'
import { generateRecommendations } from './plugins/codex-orchestrator/analytics/recommendations/engine.mjs'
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
    const diagnostic = await fetch(handle.url + '/api/hook-status')
    assert.equal(diagnostic.status, 200)
    assert.equal((await diagnostic.json()).status, 'unknown')
    for (const path of ['/api/hook-trust', '/api/ux/status', '/api/analytics/smart/history']) {
      const res = await fetch(handle.url + path)
      assert.equal(res.status, 404, `GET ${path} atteso 404, ottenuto ${res.status}`)
    }
  } finally {
    if (handle) await handle.close()
    env.cleanup()
  }
})

test('analytics v4: normalizzazione path Windows, deduplica cross-source, subagentTree e suggerimenti preset', async () => {
  const env = makeTempEnv()
  try {
    const winExtended = '\\\\?\\C:\\Users\\demo\\proj'
    const normalized = normalizeFsPath(winExtended)
    assert.equal(normalized.startsWith('\\\\?\\'), false)

    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      const nowIso = new Date().toISOString()
      db.prepare('INSERT INTO projects (id, pseudonym, root_hash, display_name, kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run('proj:demo', 'proj_demo', sha256Hex('demo'), 'demo-proj', 'git', nowIso, nowIso)
      db.prepare('INSERT INTO threads (id, pseudonym, project_id, source, model_provider, started_at, updated_at, is_orchestrated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run('thread:root1', 'chat_root1', 'proj:demo', 'codex-native', 'openai', nowIso, nowIso, 0)
      db.prepare('INSERT INTO threads (id, pseudonym, project_id, parent_thread_id, root_thread_id, source, model_provider, started_at, updated_at, is_orchestrated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run('thread:sub1', 'chat_sub1', null, 'thread:root1', 'thread:root1', 'codex-native', 'openai', nowIso, nowIso, 0)

      // Due righe corrispondenti: codex-native (con thread_id, senza duration_ms) e codex-router (con duration_ms e response_id diverso)
      db.prepare(`INSERT INTO usage (id, source, granularity, project_id, thread_id, response_id, at, provider, model, effort, input_tokens, cached_input_tokens, output_tokens, reasoning_tokens, total_tokens, attribution_status, dedup_key)
        VALUES (?, 'codex-native', 'request', NULL, 'thread:sub1', 'uuid-native-1', ?, 'openai', 'deepseek/deepseek-v4.1-flash', 'high', 1000, 200, 300, 50, 1300, 'thread', 'k-nat-1')`)
        .run('u:nat1', nowIso)
      db.prepare(`INSERT INTO usage (id, source, granularity, project_id, thread_id, response_id, at, provider, model, effort, input_tokens, cached_input_tokens, output_tokens, reasoning_tokens, total_tokens, duration_ms, http_status, retries, attribution_status, dedup_key)
        VALUES (?, 'codex-router', 'request', NULL, NULL, 'sess:1', ?, 'deepseek', 'deepseek/deepseek-v4.1-flash', 'high', 1000, 200, 300, 50, 1300, 4200, 200, 0, 'unattributed', 'k-rtr-1')`)
        .run('u:rtr1', nowIso)

      const recRes = reconcileLinks(db)
      assert.equal(recRes.crossSourceMatches, 1)

      // Provider normalizzato, project_id propagato, telemetria copiata, riga router superseded
      const subThread = db.prepare('SELECT project_id FROM threads WHERE id = ?').get('thread:sub1')
      assert.equal(subThread.project_id, 'proj:demo')
      const natRow = db.prepare('SELECT provider, project_id, duration_ms FROM usage WHERE id = ?').get('u:nat1')
      assert.equal(natRow.provider, 'deepseek')
      assert.equal(natRow.project_id, 'proj:demo')
      assert.equal(natRow.duration_ms, 4200)
      const rtrRow = db.prepare('SELECT attribution_status FROM usage WHERE id = ?').get('u:rtr1')
      assert.equal(rtrRow.attribution_status, 'superseded')

      // Albero subagenti in getChatDetail
      const costCtx = buildCostContext(db, env.codexHome)
      const detail = getChatDetail(db, 'thread:root1', costCtx)
      assert.ok(detail.subagentTree)
      assert.equal(detail.subagentTree.children.length, 1)
      assert.equal(detail.subagentTree.children[0].id, 'thread:sub1')
      assert.equal(detail.subagentTree.children[0].models[0].model, 'deepseek/deepseek-v4.1-flash')

      // Suggerimenti v4 sul setup attivo
      const recs = generateRecommendations(db, { minSamples: 1, codexHome: env.codexHome, costCtx, projectRoot: env.project })
      assert.equal(recs.method, 'deterministic_local_rules_v4')
      assert.ok(recs.setupSummary)
      assert.equal(recs.setupSummary.tiers.length, 4)
      assert.ok(recs.items.some(i => i.kind === 'missing_pricing'))
    } finally {
      db.close()
    }
  } finally {
    env.cleanup()
  }
})

test('analytics v4: index.html espone esattamente le 7 viste v4 senza Modalità Demo', () => {
  const html = fs.readFileSync(join(ANALYTICS_ROOT, 'web', 'index.html'), 'utf8')
  const views = [...html.matchAll(/data-view="([^"]+)"/g)].map(m => m[1])
  assert.deepEqual(views, ['overview', 'chats', 'projects', 'models', 'costs', 'recommendations', 'settings'])
  assert.equal(html.includes('demoModeToggle'), false)
  assert.equal(html.includes('demoBanner'), false)
  assert.equal(html.includes('btnExportModelsCsv'), true)
  assert.equal(html.includes('btnExportChatsCsv'), true)
  assert.equal(html.includes('btnExportJson'), true)
})

test('analytics v4: providerBreakdown, delete progetto rimuove thread e flag baseline', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    savePricingConfig({
      currency: 'USD',
      versions: [
        { provider: '*', model: 'gpt-6.3-astra', currency: 'USD', input_per_m: 8, output_per_m: 40 },
        { provider: '*', model: 'deepseek/deepseek-v4.1-flash', currency: 'USD', input_per_m: 0.13, output_per_m: 0.59 },
        { provider: '*', model: 'codex-auto-review', currency: 'USD', input_per_m: 0, output_per_m: 0 },
      ],
    }, env.codexHome)
    const baselines = getBaselineCatalog(loadPricingConfig(env.codexHome))
    assert.equal(baselines['astra-medium'].hasPricing, true)
    assert.equal(baselines['astra-medium'].isFree, false)
    const autoRevKey = Object.keys(baselines).find(k => baselines[k].model === 'codex-auto-review')
    assert.ok(autoRevKey)
    assert.equal(baselines[autoRevKey].isFree, true)

    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      const nowIso = new Date().toISOString()
      db.prepare('INSERT INTO projects (id, pseudonym, root_hash, display_name, kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run('proj:del', 'proj_del', sha256Hex('del'), 'del-proj', 'git', nowIso, nowIso)
      db.prepare('INSERT INTO threads (id, pseudonym, project_id, source, model_provider, started_at, updated_at, is_orchestrated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run('thread:del1', 'chat_del1', 'proj:del', 'codex-native', 'openai', nowIso, nowIso, 0)
      db.prepare(`INSERT INTO usage (id, source, granularity, project_id, thread_id, at, provider, model, effort, input_tokens, output_tokens, total_tokens, attribution_status, dedup_key)
        VALUES (?, 'codex-native', 'request', 'proj:del', 'thread:del1', ?, 'openai', 'gpt-6.3-astra', 'medium', 10000, 1000, 11000, 'thread', 'k-del-oai')`)
        .run('u:oai1', nowIso)
      db.prepare(`INSERT INTO usage (id, source, granularity, project_id, thread_id, at, provider, model, effort, input_tokens, output_tokens, total_tokens, attribution_status, dedup_key)
        VALUES (?, 'codex-native', 'request', 'proj:del', 'thread:del1', ?, 'deepseek', 'deepseek/deepseek-v4.1-flash', 'high', 10000, 1000, 11000, 'thread', 'k-del-ext')`)
        .run('u:ext1', nowIso)

      const costCtx = buildCostContext(db, env.codexHome)
      const sav = getSavingsModes(db, parseFilters({ baseline: 'astra-medium' }), costCtx, { mode: 'all' })
      assert.ok(sav.providerBreakdown)
      assert.equal(sav.providerBreakdown.openai.turns, 1)
      assert.equal(sav.providerBreakdown.external.turns, 1)
      assert.ok(sav.modes.hybrid.savingsAbsolute > 0)

      const delRes = deleteByFilter(db, { projectId: 'proj:del' })
      assert.equal(delRes.deleted, true)
      assert.equal(delRes.threadsRemoved, 1)
      assert.equal(db.prepare('SELECT COUNT(*) AS c FROM threads WHERE project_id = ?').get('proj:del').c, 0)
      assert.equal(db.prepare('SELECT COUNT(*) AS c FROM threads WHERE id = ?').get('thread:del1').c, 0)
    } finally {
      db.close()
    }
  } finally {
    env.cleanup()
  }
})

test('analytics v4: mapping OpenRouter, preview/changed e regole manuali preservate', () => {
  assert.equal(mapModelToOpenRouterId('openrouter/deepseek-v4.1-flash-1214', 'openrouter'), 'deepseek/deepseek-v4.1-flash-1214')
  assert.equal(mapModelToOpenRouterId('opencode-go-messages/claude-haiku-5-5', 'opencode-go'), 'anthropic/claude-haiku-5.5')
  assert.equal(mapModelToOpenRouterId('opencode-go/step-5-preview', 'opencode-go'), 'stepfun/step-5')

  const openRouterCatalog = [
    { id: 'deepseek/deepseek-v4.1-flash-1214', pricing: { prompt: '0.000000015', completion: '0.00000006', input_cache_read: '0.0000000003' } },
    { id: 'anthropic/claude-haiku-5.5', pricing: { prompt: '0.0000001', completion: '0.0000005', input_cache_read: '0.00000001' } },
    { id: 'stepfun/step-5', pricing: { prompt: '0.000001', completion: '0.0000027', input_cache_read: '0.0000001' } },
  ]
  const existingPricing = {
    version: 1,
    currency: 'USD',
    versions: [
      { provider: '*', model: 'openrouter/deepseek-v4.1-flash-1214', currency: 'USD', input_per_m: 0.098, cache_per_m: 0.00294, output_per_m: 0.42 },
      { provider: 'github-copilot', model: 'github-copilot/mai-code-2', currency: 'USD', input_per_m: 0, cache_per_m: 0, output_per_m: 0 },
    ],
  }
  const patch = buildOpenRouterPricingPatch(openRouterCatalog, {
    observedModels: [
      { provider: 'openrouter', model: 'openrouter/deepseek-v4.1-flash-1214' },
      { provider: 'opencode-go', model: 'opencode-go-messages/claude-haiku-5-5' },
      { provider: 'opencode-go', model: 'opencode-go/step-5-preview' },
      { provider: 'github-copilot', model: 'github-copilot/mai-code-2' },
      { provider: 'openai', model: 'gpt-image-2' },
    ],
    existingPricing,
    nowIso: '2026-12-29T12:00:00.000Z',
  })

  const ds = patch.matchedModels.find(m => m.model === 'openrouter/deepseek-v4.1-flash-1214')
  assert.ok(ds)
  assert.equal(ds.openRouterId, 'deepseek/deepseek-v4.1-flash-1214')
  assert.equal(ds.input_per_m, 0.015)
  assert.equal(ds.changed, true)
  assert.ok(patch.matchedModels.some(m => m.model === 'opencode-go-messages/claude-haiku-5-5' && m.openRouterId === 'anthropic/claude-haiku-5.5'))
  assert.ok(patch.matchedModels.some(m => m.model === 'opencode-go/step-5-preview' && m.openRouterId === 'stepfun/step-5'))
  assert.equal(patch.unmatchedModels.some(m => m.model === 'github-copilot/mai-code-2'), false)
  assert.equal(patch.unmatchedModels.some(m => m.model === 'gpt-image-2'), true)
})

test('analytics v4: export HTTP models.csv, chats.csv e json v4', async () => {
  const env = makeTempEnv()
  let handle = null
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    const nowIso = new Date().toISOString()
    db.prepare('INSERT INTO projects (id, pseudonym, root_hash, display_name, kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run('proj:exp', 'proj_exp', sha256Hex('exp'), 'exp-proj', 'git', nowIso, nowIso)
    db.prepare('INSERT INTO threads (id, pseudonym, project_id, source, model_provider, started_at, updated_at, is_orchestrated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('thread:exp1', 'chat_exp1', 'proj:exp', 'codex-native', 'openai', nowIso, nowIso, 0)
    db.prepare(`INSERT INTO usage (id, source, granularity, project_id, thread_id, at, provider, model, effort, input_tokens, cached_input_tokens, output_tokens, total_tokens, duration_ms, attribution_status, dedup_key)
      VALUES (?, 'codex-native', 'request', 'proj:exp', 'thread:exp1', ?, 'deepseek', 'deepseek/deepseek-v4.1-flash', 'high', 5000, 4000, 1000, 6000, 2100, 'thread', 'k-exp-1')`)
      .run('u:exp1', nowIso)
    db.close()

    handle = await createDashboardServer({ codexHome: env.codexHome, port: 0, extraProjectRoots: [env.project] })
    const modRes = await fetch(handle.url + '/api/export/models.csv?days=30')
    assert.equal(modRes.status, 200)
    assert.match(modRes.headers.get('content-type') || '', /text\/csv/)
    const modCsv = await modRes.text()
    assert.ok(modCsv.startsWith('provider,model,effort,usage_calls,tokens,mean_tokens,cache_hit_pct,latency_p50_ms,'))
    assert.ok(modCsv.includes('deepseek/deepseek-v4.1-flash'))

    const chatRes = await fetch(handle.url + '/api/export/chats.csv?days=30')
    assert.equal(chatRes.status, 200)
    assert.match(chatRes.headers.get('content-type') || '', /text\/csv/)
    const chatCsv = await chatRes.text()
    assert.ok(chatCsv.startsWith('pseudonym,project_name,is_orchestrated,subagent_count,models,'))
    assert.ok(chatCsv.includes('chat_exp1,exp-proj'))

    const jsonRes = await fetch(handle.url + '/api/export/json?days=30')
    assert.equal(jsonRes.status, 200)
    const payload = await jsonRes.json()
    for (const key of ['exportedAt', 'overview', 'savings', 'models', 'projects', 'chats', 'recommendations']) {
      assert.ok(Object.hasOwn(payload, key), `Chiave JSON mancante: ${key}`)
    }
    assert.equal(Object.hasOwn(payload, 'smart'), false)
  } finally {
    if (handle) await handle.close()
    env.cleanup()
  }
})
