import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

import {
  resolveAnalyticsPaths,
  registerProjectSafe,
  sha256Hex,
  hashRawId,
  writeJsonAtomic0600,
} from './plugins/codex-orchestrator/analytics/paths.mjs'
import {
  openAnalyticsDb,
  deleteProjectData,
  deleteByFilter,
} from './plugins/codex-orchestrator/analytics/storage/db.mjs'
import { loadSettings, saveSettings } from './plugins/codex-orchestrator/analytics/settings.mjs'
import { importOrchestrator } from './plugins/codex-orchestrator/analytics/sources/orchestrator.mjs'
import { importCodexNative } from './plugins/codex-orchestrator/analytics/sources/codex.mjs'
import { importCodexRouter } from './plugins/codex-orchestrator/analytics/sources/router.mjs'
import { reconcileLinks, computeCoverage } from './plugins/codex-orchestrator/analytics/correlation/reconcile.mjs'
import {
  calculateApiEquivalentNanodollars,
  nanoToUnits,
  savePricingConfig,
  saveSubscriptions,
  buildCostContext,
  simulateSavings,
} from './plugins/codex-orchestrator/analytics/metrics/costs.mjs'
import {
  wilson95,
  parseFilters,
  getOverview,
  getChats,
  getChatDetail,
  getProjects,
  getModels,
  getOrchestration,
  getCostsView,
} from './plugins/codex-orchestrator/analytics/metrics/queries.mjs'
import {
  generateRecommendations,
  simulateRecommendationReadOnly,
} from './plugins/codex-orchestrator/analytics/recommendations/engine.mjs'
import {
  createDashboardServer,
  probeExistingServer,
  prepareDashboardStart,
  sanitizeCsvCell,
  toCsv,
  runFullSync,
} from './plugins/codex-orchestrator/analytics/server/http.mjs'
import {
  exportModelsCsv,
  exportStrategiesCsv,
  exportModelMetricsCsv,
  buildModelCsvRows,
} from './plugins/codex-orchestrator/analytics/metrics/export.mjs'

const CLI_PATH = fileURLToPath(new URL('./plugins/codex-orchestrator/cli.mjs', import.meta.url))

function makeTempEnv() {
  const base = fs.mkdtempSync(join(os.tmpdir(), 'cxo-dash-test-'))
  const codexHome = join(base, '.codex')
  const projectA = join(base, 'proj-a')
  const projectB = join(base, 'sub', 'proj-a') // Progetto omonimo!
  fs.mkdirSync(codexHome, { recursive: true })
  fs.mkdirSync(projectA, { recursive: true })
  fs.mkdirSync(projectB, { recursive: true })
  return {
    base,
    codexHome,
    projectA,
    projectB,
    cleanup: () => {
      try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) } catch {}
    },
  }
}

function runCli(args, { cwd, codexHome, threadId = null }) {
  const env = { ...process.env, CODEX_HOME: codexHome }
  if (threadId) env.CODEX_THREAD_ID = threadId
  else delete env.CODEX_THREAD_ID
  const res = spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd,
    env,
    encoding: 'utf8',
  })
  assert.equal(res.status, 0, `CLI fallita (${args.join(' ')}): ${res.stderr}\n${res.stdout}`)
  return JSON.parse(res.stdout)
}

test('DASH-04: schema SQLite, migrazione e permessi isolati', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name)
    for (const expected of ['schema_meta', 'projects', 'threads', 'runs', 'attempts', 'events', 'usage', 'links', 'charges', 'feedback_summary', 'imports', 'pricing_versions', 'scenarios', 'exclusions']) {
      assert.ok(tables.includes(expected), `Tabella mancante: ${expected}`)
    }
    const v = db.prepare("SELECT value FROM schema_meta WHERE key='schema_version'").get().value
    assert.equal(v, '5')
    db.close()

    // Riapertura idempotente
    const db2 = await openAnalyticsDb(paths.analyticsDir)
    const v2 = db2.prepare("SELECT value FROM schema_meta WHERE key='schema_version'").get().value
    assert.equal(v2, '5')
    db2.close()
  } finally {
    env.cleanup()
  }
})

test('DASH-05: due chat simultanee nello stesso progetto e immutabilità metadati setup', async () => {
  const env = makeTempEnv()
  try {
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })
    runCli(['setup', 'apply', 'project', 'openai-only'], { cwd: env.projectA, codexHome: env.codexHome })

    const r1 = runCli(['start', 'develop', 'simple', 'private', 'low', 'coding'], {
      cwd: env.projectA,
      codexHome: env.codexHome,
      threadId: 'thread-chat-1',
    })
    const r2 = runCli(['start', 'develop', 'simple', 'private', 'low', 'documentation'], {
      cwd: env.projectA,
      codexHome: env.codexHome,
      threadId: 'thread-chat-2',
    })
    assert.notEqual(r1.run, r2.run)

    runCli(['event', r1.run, String(r1.rev), 'verified', '--worker-thread=wk-1', '--turn=turn-1', '--cost=2'], {
      cwd: env.projectA,
      codexHome: env.codexHome,
      threadId: 'thread-chat-1',
    })
    runCli(['event', r2.run, String(r2.rev), 'help', 'H1', '--worker-thread=wk-2'], {
      cwd: env.projectA,
      codexHome: env.codexHome,
      threadId: 'thread-chat-2',
    })

    const summary = await runFullSync(env.codexHome, [env.projectA])
    assert.equal(summary.skipped, false)

    // Seconda sync identica: stessi totali
    await runFullSync(env.codexHome, [env.projectA])

    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      const runs = db.prepare('SELECT run_id, thread_id, setup_name, setup_origin FROM runs ORDER BY started_at').all()
      assert.equal(runs.length, 2)
      assert.notEqual(runs[0].thread_id, runs[1].thread_id)
      assert.equal(runs[0].setup_name, 'openai-only')
      assert.equal(runs[0].setup_origin, 'setup')

      const evCount = db.prepare('SELECT count(*) as c FROM events WHERE run_id = ?').get(r1.run).c
      assert.equal(evCount, 2) // start + verified (nessun duplicato dopo seconda sync)
    } finally {
      db.close()
    }
  } finally {
    env.cleanup()
  }
})

test('DASH-06/07: deduplica locale vs globale, cumulative/delta Codex e Router cache', async () => {
  const env = makeTempEnv()
  try {
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })
    const r = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], {
      cwd: env.projectA,
      codexHome: env.codexHome,
      threadId: 'thread-exp-a',
    })
    runCli(['event', r.run, String(r.rev), 'verified'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'thread-exp-a' })

    // Crea una copia globale dello stesso tentativo + un campione globale orfano
    const paths = resolveAnalyticsPaths(env.codexHome)
    fs.mkdirSync(paths.historyDir, { recursive: true })
    const dupHash = sha256Hex([r.run, 1])
    writeJsonAtomic0600(join(paths.historyDir, `${dupHash}.json`), {
      role: 'develop', category: 'coding', score: 1, risk: 0, model: 'gpt-6.3-luna', effort: 'medium',
      stage: 'initial', at: Date.now(), outcome: 'autonomous', cost: 1,
    })
    const orphanHash = sha256Hex(['other-run-id', 1])
    writeJsonAtomic0600(join(paths.historyDir, `${orphanHash}.json`), {
      role: 'docs', category: 'documentation', score: 0, risk: 0, model: 'gpt-6.3-luna', effort: 'low',
      stage: 'initial', at: Date.now(), outcome: 'autonomous', cost: 0.5,
    })

    // Fixture Codex rollout con duplicato cumulativo (100, 100, 160) e reset (50) + riga incompleta
    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    const sessFile = join(sessDir, 'rollout-synthetic.jsonl')
    const lines = [
      JSON.stringify({ timestamp: '2026-12-19T10:00:00Z', type: 'session_meta', payload: { id: 'thread-exp-a', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: '2026-12-19T10:00:01Z', type: 'turn_context', payload: { turn_id: 't1', model: 'gpt-6.3-astra', effort: 'medium' } }),
      JSON.stringify({ timestamp: '2026-12-19T10:00:02Z', type: 'token_usage_record', payload: { response_id: 'resp-1', turn_id: 't1', model: 'gpt-6.3-astra', usage: { input_tokens: 100, cached_input_tokens: 40, output_tokens: 20, total_tokens: 120 } } }),
      // Notifica duplicata dello stesso response_id: deve essere ignorata
      JSON.stringify({ timestamp: '2026-12-19T10:00:03Z', type: 'token_usage_record', payload: { response_id: 'resp-1', turn_id: 't1', model: 'gpt-6.3-astra', usage: { input_tokens: 100, cached_input_tokens: 40, output_tokens: 20, total_tokens: 120 } } }),
      // Contatore cumulativo 100 -> 100 (dup) -> 160 (delta +60) -> 50 (reset, nuovo segmento +50)
      JSON.stringify({ timestamp: '2026-12-19T10:01:00Z', type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 100 }, last_token_usage: { total_tokens: 100 } } } }),
      JSON.stringify({ timestamp: '2026-12-19T10:01:01Z', type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 100 }, last_token_usage: { total_tokens: 100 } } } }),
      JSON.stringify({ timestamp: '2026-12-19T10:01:02Z', type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 160 }, last_token_usage: { total_tokens: 60 } } } }),
      JSON.stringify({ timestamp: '2026-12-19T10:02:00Z', type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 50 }, last_token_usage: { total_tokens: 50 } } } }),
    ]
    fs.writeFileSync(sessFile, lines.join('\n') + '\n{"incomplete":', 'utf8')

    // Fixture Codex Router: usage-events.jsonl + cache-requests.jsonl con ricevuta OR che aggiorna stesso ID
    fs.mkdirSync(paths.routerDir, { recursive: true })
    fs.writeFileSync(join(paths.routerDir, 'usage-events.jsonl'), [
      JSON.stringify({ at: '2026-12-19T10:05:00Z', requestId: 'req-r1', provider: 'deepseek', model: 'deepseek-v4.1-flash', status: 200, inputTokens: 1000, cachedInputTokens: 400, outputTokens: 200, reasoningTokens: 60, totalTokens: 1200, durationMs: 850, retries: 1 }),
      JSON.stringify({ at: '2026-12-19T10:05:00Z', requestId: 'req-r1', provider: 'deepseek', model: 'deepseek-v4.1-flash', status: 200, inputTokens: 1000, cachedInputTokens: 400, outputTokens: 200, reasoningTokens: 60, totalTokens: 1200, durationMs: 850, retries: 1 }),
    ].join('\n') + '\n', 'utf8')
    fs.writeFileSync(join(paths.routerDir, 'cache-requests.jsonl'), [
      JSON.stringify({ id: 'cache-uuid-1', at: '2026-12-19T10:05:00Z', provider: 'openrouter', model: 'deepseek/v4.1', inputTokens: 1000, cachedInputTokens: 400, status: 200, source: 'API' }),
      JSON.stringify({ id: 'cache-uuid-1', at: '2026-12-19T10:05:02Z', provider: 'openrouter', model: 'deepseek/v4.1', inputTokens: 1000, cachedInputTokens: 400, costUsd: 0.004, savingsUsd: 0.0012, status: 200, source: 'OpenRouter generation' }),
    ].join('\n') + '\n', 'utf8')

    const settings = saveSettings({
      enabled: true,
      sources: { orchestrator: true, codexNative: true, codexRouter: true },
    }, env.codexHome)

    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      const oStats = importOrchestrator({ db, codexHome: env.codexHome, settings, extraProjectRoots: [env.projectA] })
      assert.equal(oStats.globalSamplesSkippedDuplicate, 1)
      assert.equal(oStats.globalSamplesImported, 1)

      const cStats = await importCodexNative({ db, codexHome: env.codexHome, settings })
      assert.equal(cStats.resetsDetected, 1)
      const tcSum = db.prepare("SELECT SUM(total_tokens) AS s FROM usage WHERE source='codex-native' AND granularity='turn_delta'").get().s
      assert.equal(tcSum, 210) // 100 + 60 + 50 (MAI 100+100+160+50 né negativi!)
      const respCount = db.prepare("SELECT COUNT(*) AS c FROM usage WHERE response_id='resp-1'").get().c
      assert.equal(respCount, 1)

      const rStats = importCodexRouter({ db, codexHome: env.codexHome, settings })
      assert.equal(rStats.usageImported, 1)
      assert.equal(rStats.usageDuplicatesSkipped, 1)
      const cacheCount = db.prepare("SELECT COUNT(*) AS c FROM usage WHERE source='codex-router-cache'").get().c
      assert.equal(cacheCount, 1)
      const charge = db.prepare('SELECT amount_nanodollars, cache_discount_nanodollars FROM charges').get()
      assert.equal(charge.amount_nanodollars, 4000000)
      assert.equal(charge.cache_discount_nanodollars, 1200000)

      reconcileLinks(db)
      const cov = computeCoverage(db)
      assert.equal(cov.unattributedEvents, 1) // req-r1 del Router non ha thread_id
    } finally {
      db.close()
    }
  } finally {
    env.cleanup()
  }
})

test('DASH-11/12: formula economica esatta del dossier, prezzo ignoto=null e abbonamento fisso', async () => {
  // Caso sintetico del dossier 03-DATI-E-METRICHE.md:
  // I = 1000, C = 400, O = 200 (inclusi 60 di reasoning). Prezzi: 2 / 0.5 / 8 per milione.
  // Risultato atteso: 0.003 unità esatte.
  const nano = calculateApiEquivalentNanodollars(
    { input_tokens: 1000, cached_input_tokens: 400, output_tokens: 200, reasoning_tokens: 60, reasoning_included: 1 },
    { input_per_m: 2, cache_per_m: 0.5, output_per_m: 8, per_request: 0 }
  )
  assert.equal(nanoToUnits(nano), 0.003)

  // Prezzo sconosciuto: null (MAI 0)
  assert.equal(calculateApiEquivalentNanodollars({ input_tokens: 1000, output_tokens: 100 }, null), null)

  // Abbonamento fisso: risparmio monetario sul canone nullo (0)
  const env = makeTempEnv()
  try {
    savePricingConfig({
      currency: 'USD',
      versions: [
        { provider: 'openai', model: 'gpt-6.3-astra', input_per_m: 10, cache_per_m: 2.5, output_per_m: 40, valid_from: '2026-01-01T00:00:00Z' },
        { provider: 'openai', model: 'gpt-6-luna', input_per_m: 1, cache_per_m: 0.25, output_per_m: 4, valid_from: '2026-01-01T00:00:00Z' },
      ],
    }, env.codexHome)
    saveSubscriptions({
      accounts: [{ id: 'oa', provider: 'openai', regime: 'openai-subscription', monthlyFee: 20 }],
    }, env.codexHome)

    const ctx = buildCostContext(null, env.codexHome)
    const sav = simulateSavings(
      [{ source: 'codex-native', provider: 'openai', model: 'gpt-6-luna', at: '2026-12-19T12:00:00Z', input_tokens: 1000000, cached_input_tokens: 0, output_tokens: 0, reasoning_included: 1 }],
      ctx,
      'astra-medium'
    )
    assert.equal(sav.actualEquivalent, 1)
    assert.equal(sav.baselineEquivalent, 10)
    assert.equal(sav.savingsAbsolute, 9)
    assert.equal(sav.savingsPct, 90)
    assert.equal(sav.fixedSubscriptionMonetarySavings, 0)

    // Aggravio (risparmio negativo) quando modello attuale costa più del riferimento
    const neg = simulateSavings(
      [{ source: 'codex-native', provider: 'openai', model: 'gpt-6.3-astra', at: '2026-12-19T12:00:00Z', input_tokens: 1000000, cached_input_tokens: 0, output_tokens: 0, reasoning_included: 1 }],
      ctx,
      'luna-medium'
    )
    assert.equal(neg.isCostIncrease, true)
    assert.ok(neg.savingsAbsolute < 0)
  } finally {
    env.cleanup()
  }
})

test('DASH-08/09/10 & Esperimento E: progetti omonimi, H1, escalation, Wilson 95% e N/D', async () => {
  const env = makeTempEnv()
  try {
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })
    // Progetto omonimo in percorso diverso
    runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome })
    runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectB, codexHome: env.codexHome })

    // Esperimento E: worker in difficoltà -> H1 -> reply -> failed -> sostituzione -> verified
    const rE = runCli(['start', 'debug', 'moderate', 'private', 'medium', 'bugfix'], {
      cwd: env.projectA,
      codexHome: env.codexHome,
      threadId: 'thread-exp-e',
    })
    const s1 = runCli(['event', rE.run, String(rE.rev), 'help', 'H1'], { cwd: env.projectA, codexHome: env.codexHome })
    const s2 = runCli(['event', rE.run, String(s1.rev), 'reply', 'H1'], { cwd: env.projectA, codexHome: env.codexHome })
    const s3 = runCli(['event', rE.run, String(s2.rev), 'failed'], { cwd: env.projectA, codexHome: env.codexHome })
    runCli(['event', rE.run, String(s3.rev), 'verified'], { cwd: env.projectA, codexHome: env.codexHome })

    await runFullSync(env.codexHome, [env.projectA, env.projectB])
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      const ctx = buildCostContext(db, env.codexHome)
      const projView = getProjects(db, parseFilters({}), ctx)
      assert.equal(projView.items.length, 2) // Due progetti omonimi distinti!
      assert.notEqual(projView.items[0].rootHashShort, projView.items[1].rootHashShort)

      const orch = getOrchestration(db, parseFilters({}), ctx)
      assert.equal(orch.helpH1, 1)
      assert.equal(orch.escalations, 1)
      assert.equal(orch.failedAttempts, 1)

      // Wilson con denominatore 0 -> null (N/D)
      assert.equal(wilson95(0, 0), null)
      const w = wilson95(9, 10)
      assert.ok(w.rate === 90 && w.low < w.rate && w.high > w.rate)
    } finally {
      db.close()
    }
  } finally {
    env.cleanup()
  }
})

test('DASH-16/17: raccomandazioni deterministiche con astensione su pochi dati e simulazione read-only', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      db.prepare("INSERT INTO runs (run_id, profile, role, category, risk, score, effective_level, started_at, status, total_attempts) VALUES ('r1', 'Adaptive', 'develop', 'refactor', 0, 2, 2, '2026-12-19T10:00:00Z', 'verified', 1)").run()
      db.prepare("INSERT INTO attempts (run_id, attempt, stage, observed_model, observed_effort, outcome, reported_cost) VALUES ('r1', 1, 'initial', 'kimi/k2', 'medium', 'autonomous', 1)").run()

      const recs = generateRecommendations(db, { minSamples: 10 })
      assert.equal(recs.llmCalls, 0)
      assert.ok(recs.items.some(i => i.kind === 'insufficient_data'))

      const sim = simulateRecommendationReadOnly(db, recs.items[0])
      assert.equal(sim.readOnly, true)
      assert.equal(sim.policyModified, false)
      assert.equal(sim.l6l7Unlocked, false)
    } finally {
      db.close()
    }
  } finally {
    env.cleanup()
  }
})

test('DASH-13/15: sicurezza server HTTP, CSRF, Host, path traversal, CSV injection e tombstone cancellazione', async () => {
  // Prevenzione CSV formula injection
  assert.equal(sanitizeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)")
  assert.equal(sanitizeCsvCell('+cmd'), "'+cmd")
  const csv = toCsv([{ a: '=1+1', b: 'ok' }], [{ key: 'a', label: 'a' }, { key: 'b', label: 'b' }])
  assert.ok(csv.includes("'=1+1"))

  const env = makeTempEnv()
  const srv = await createDashboardServer({ codexHome: env.codexHome, port: 0 })
  try {
    // Disabilita keep-alive per chiusura pulita del socket.
    const reqHttp = (method, path) => new Promise((resolvePromise, reject) => {
      import('node:http').then(({ default: http }) => {
        const req = http.request({ hostname: '127.0.0.1', port: srv.port, path, method, agent: false }, res => {
          res.resume()
          res.on('end', () => resolvePromise(res.statusCode))
        })
        req.on('error', reject)
        req.end()
      })
    })

    assert.equal(await reqHttp('GET', '/api/health'), 200)
    const trav = await reqHttp('GET', '/../../etc/passwd')
    assert.ok([403, 404].includes(trav))
    assert.equal(await reqHttp('POST', '/api/sync'), 403)
    assert.equal(await reqHttp('GET', '/vendor/echarts/echarts.min.js'), 200)

    // Tombstone cancellazione: dopo deleteProjectData la risincronizzazione non reimporta il progetto
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })
    runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome })
    await runFullSync(env.codexHome, [env.projectA])
    const paths = resolveAnalyticsPaths(env.codexHome)
    let db = await openAnalyticsDb(paths.analyticsDir)
    const proj = db.prepare('SELECT id FROM projects').get()
    assert.ok(proj)
    deleteProjectData(db, proj.id)
    db.close()

    await runFullSync(env.codexHome, [env.projectA])
    db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    assert.equal(db.prepare('SELECT count(*) as c FROM projects').get().c, 0)
    db.close()
  } finally {
    await srv.close()
    env.cleanup()
  }
})

test('DASH-19: benchmark sync su 500 record di utilizzo sintetici', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    fs.mkdirSync(paths.routerDir, { recursive: true })
    const rows = []
    for (let i = 0; i < 500; i++) {
      rows.push(JSON.stringify({
        at: '2026-12-19T12:00:00Z',
        requestId: `bench-${i}`,
        provider: i % 2 === 0 ? 'openai' : 'deepseek',
        model: i % 2 === 0 ? 'gpt-6.3-luna' : 'deepseek-v4.1-flash',
        status: 200,
        inputTokens: 1000 + i,
        cachedInputTokens: 300,
        outputTokens: 200,
        totalTokens: 1200 + i,
        durationMs: 500 + (i % 400),
      }))
    }
    fs.writeFileSync(join(paths.routerDir, 'usage-events.jsonl'), rows.join('\n') + '\n', 'utf8')
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: false, codexRouter: true } }, env.codexHome)

    const t0 = Date.now()
    const res = await runFullSync(env.codexHome)
    const elapsed = Date.now() - t0
    assert.equal(res.skipped, false)
    assert.ok(elapsed < 5000, `Sync troppo lento: ${elapsed}ms`)

    const dbSize = fs.statSync(paths.db).size
    assert.ok(dbSize > 0)
  } finally {
    env.cleanup()
  }
})

test('DASH-01..03 / DASH-19: esperimenti sintetici A, B, C e D', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    // Esperimento B: Orchestrazione Solo OpenAI con 2 worker + revisione (parent e worker separati)
    const runW1 = runCli(['start', 'develop', 'simple', 'private', 'low', 'coding'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'chat-exp-b',
    })
    runCli(['event', runW1.run, String(runW1.rev), 'verified', '--worker-thread=wk-exp-b1'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'chat-exp-b',
    })
    const runW2 = runCli(['start', 'test', 'simple', 'private', 'low', 'unit-test'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'chat-exp-b',
    })
    runCli(['event', runW2.run, String(runW2.rev), 'verified', '--worker-thread=wk-exp-b2'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'chat-exp-b',
    })
    const runRev = runCli(['start', 'review', 'moderate', 'private', 'low', 'coding'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'chat-exp-b',
    })
    runCli(['event', runRev.run, String(runRev.rev), 'verified', '--worker-thread=wk-exp-b3'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'chat-exp-b',
    })

    // Rollout sintetici per Esperimento A (chat normale 2 turni senza Task Unit inventate) e B (supervisore + worker)
    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    fs.writeFileSync(join(sessDir, 'exp-a.jsonl'), [
      JSON.stringify({ timestamp: '2026-12-19T09:00:00Z', type: 'session_meta', payload: { id: 'chat-exp-a', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: '2026-12-19T09:00:01Z', type: 'turn_context', payload: { turn_id: 'a-t1', model: 'gpt-6.3-sol', effort: 'medium' } }),
      JSON.stringify({ timestamp: '2026-12-19T09:00:02Z', type: 'token_usage_record', payload: { response_id: 'a-r1', turn_id: 'a-t1', model: 'gpt-6.3-sol', usage: { input_tokens: 500, cached_input_tokens: 100, output_tokens: 100, total_tokens: 600 } } }),
      JSON.stringify({ timestamp: '2026-12-19T09:01:00Z', type: 'turn_context', payload: { turn_id: 'a-t2', model: 'gpt-6.3-sol', effort: 'medium' } }),
      JSON.stringify({ timestamp: '2026-12-19T09:01:02Z', type: 'token_usage_record', payload: { response_id: 'a-r2', turn_id: 'a-t2', model: 'gpt-6.3-sol', usage: { input_tokens: 700, cached_input_tokens: 300, output_tokens: 150, total_tokens: 850 } } }),
    ].join('\n') + '\n', 'utf8')

    // Esperimento C e D: traffico Router (DeepSeek senza thread_id + ricevuta cache OpenRouter)
    fs.mkdirSync(paths.routerDir, { recursive: true })
    fs.writeFileSync(join(paths.routerDir, 'usage-events.jsonl'), [
      JSON.stringify({ at: '2026-12-19T09:10:00Z', requestId: 'exp-c-ds', provider: 'deepseek', model: 'deepseek-v4.1-flash', status: 200, inputTokens: 1200, cachedInputTokens: 600, outputTokens: 250, totalTokens: 1450, durationMs: 700 }),
      JSON.stringify({ at: '2026-12-19T09:15:00Z', requestId: 'exp-d-ext', provider: 'openrouter', model: 'kimi/k2', status: 200, inputTokens: 900, cachedInputTokens: 0, outputTokens: 180, totalTokens: 1080, durationMs: 1100 }),
    ].join('\n') + '\n', 'utf8')
    fs.writeFileSync(join(paths.routerDir, 'cache-requests.jsonl'), [
      JSON.stringify({ id: 'exp-d-cache', at: '2026-12-19T09:15:02Z', provider: 'openrouter', model: 'kimi/k2', inputTokens: 900, cachedInputTokens: 0, costUsd: 0.0021, savingsUsd: 0.0005, status: 200, source: 'OpenRouter generation' }),
    ].join('\n') + '\n', 'utf8')

    saveSettings({
      enabled: true,
      sources: { orchestrator: true, codexNative: true, codexRouter: true },
    }, env.codexHome)

    await runFullSync(env.codexHome, [env.projectA])
    const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      const ctx = buildCostContext(db, env.codexHome)
      const chats = getChats(db, parseFilters({}), ctx)

      // Caso A: chat normale presente con 2 chiamate, 1450 token e 0 Task Unit inventate
      const chatA = chats.items.find(c => c.usageCount === 2 && c.tokens === 1450)
      assert.ok(chatA, 'Esperimento A: chat normale non trovata')
      assert.equal(chatA.taskCount, 0)

      // Caso B: 3 Task Unit (2 worker + 1 revisione) aggregate senza duplicazioni
      const bRuns = db.prepare('SELECT count(*) as c FROM runs').get().c
      assert.equal(bRuns, 3)

      // Caso C/D: richieste Router restano separate nel gruppo non attribuito a chat, e la cache non aggiunge richieste
      const unattr = chats.items.find(c => c.id === '__unattributed__')
      assert.ok(unattr, 'Esperimento C/D: voce non attribuita mancante')
      assert.equal(unattr.usageCount, 2)
      assert.equal(unattr.tokens, 2530)

      // Verifica che overview conti 4 chiamate totali (2 Codex A + 2 Router C/D) senza sommare cache-requests
      const ov = getOverview(db, parseFilters({}), ctx)
      assert.equal(ov.kpis.modelCalls, 4)
      assert.equal(ov.costPanels.providerReported.amount, 0.0021)
      assert.equal(ov.costPanels.cacheDiscount.amount, 0.0005)
    } finally {
      db.close()
    }
  } finally {
    env.cleanup()
  }
})

test('FIX-01..05: isolamento --project, dedup token_usage_record vs token_count, hash chat unico, disable e cancellazione completa', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    // FIX-03 & FIX-08: stesso thread ID in CLI e Codex rollout + stato terminale 'verified' e finishedAt non nullo
    const rA = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'shared-thread-123',
    })
    runCli(['event', rA.run, String(rA.rev), 'verified', '--worker-thread=shared-wk-1'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'shared-thread-123',
    })

    // FIX-02: una sola risposta da 100 token rappresentata SIA da token_usage_record SIA da event_msg:token_count
    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    fs.writeFileSync(join(sessDir, 'dedup-fix02.jsonl'), [
      JSON.stringify({ timestamp: '2026-12-19T12:00:00Z', type: 'session_meta', payload: { id: 'shared-thread-123', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: '2026-12-19T12:00:01Z', type: 'turn_context', payload: { turn_id: 't1', model: 'gpt-6-luna', effort: 'low' } }),
      JSON.stringify({ timestamp: '2026-12-19T12:00:02Z', type: 'token_usage_record', payload: { response_id: 'r-100', turn_id: 't1', model: 'gpt-6-luna', usage: { input_tokens: 80, cached_input_tokens: 0, output_tokens: 20, total_tokens: 100 } } }),
      JSON.stringify({ timestamp: '2026-12-19T12:00:03Z', type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 }, last_token_usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 } } } }),
    ].join('\n') + '\n', 'utf8')

    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    await runFullSync(env.codexHome, [env.projectA])

    // FIX-01: progetto B sconosciuto con --project restituisce 0 task e 0 token
    const bSummary = runCli(['analytics', 'summary', '--project'], { cwd: env.projectB, codexHome: env.codexHome })
    assert.equal(bSummary.kpis.taskUnitsTotal, 0)
    assert.equal(bSummary.kpis.totalTokens, 0)

    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      const ctx = buildCostContext(db, env.codexHome)
      // FIX-02: 1 sola chiamata e 100 token (MAI 200!)
      const ov = getOverview(db, parseFilters({}), ctx)
      assert.equal(ov.kpis.modelCalls, 1)
      assert.equal(ov.kpis.totalTokens, 100)

      // FIX-03: lo stesso thread ID (shared-thread-123) produce esattamente UN solo record in threads.
      // (Se l'evento 'verified' ha già impostato worker_thread_id sul tentativo, reconcile collega parent_thread_id.)
      const sharedHashPrefix = sha256Hex('shared-thread-123').slice(0, 24)
      const sharedCount = db.prepare("SELECT count(*) as c FROM threads WHERE id = ?").get(`thread:${sharedHashPrefix}`).c
      assert.equal(sharedCount, 1)

      // FIX-07: filtro categoria 'documentation' con soli task 'coding' -> 0 task e 0 token
      const docOv = getOverview(db, parseFilters({ category: 'documentation' }), ctx)
      assert.equal(docOv.kpis.taskUnitsTotal, 0)
      assert.equal(docOv.kpis.totalTokens, 0)

      // FIX-08: stato terminale 'verified' e finished_at non nullo
      const runRow = db.prepare('SELECT status, final_action, finished_at FROM runs WHERE run_id = ?').get(rA.run)
      assert.equal(runRow.status, 'verified')
      assert.equal(runRow.final_action, 'verified')
      assert.ok(runRow.finished_at)

      // FIX-09: planned_model separato da observed_model
      const attRow = db.prepare('SELECT planned_model, observed_model, attribution_source FROM attempts WHERE run_id = ?').get(rA.run)
      assert.ok(attRow.planned_model)
      assert.equal(attRow.observed_model, null)
      assert.equal(attRow.attribution_source, 'planned_only')

      // FIX-05: deleteByFilter({ projectId }) non lancia errore transazione annidata
      const proj = db.prepare('SELECT id FROM projects').get()
      assert.equal(deleteByFilter(db, { projectId: proj.id }).deleted, true)

      // FIX-05: deleteByFilter({ all: true }) + nuovo sync lascia 0 run e 0 usage
      deleteByFilter(db, { all: true })
    } finally {
      db.close()
    }

    await runFullSync(env.codexHome, [env.projectA])
    const dbAfter = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      assert.equal(dbAfter.prepare('SELECT count(*) as c FROM runs').get().c, 0)
      assert.equal(dbAfter.prepare('SELECT count(*) as c FROM usage').get().c, 0)
    } finally {
      dbAfter.close()
    }

    // FIX-04: dopo disable, start/event non scrivono .events.jsonl
    runCli(['analytics', 'disable'], { cwd: env.projectA, codexHome: env.codexHome })
    const rDis = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome })
    assert.equal(fs.existsSync(join(env.projectA, '.orchestrator', 'runs', `${rDis.run}.events.jsonl`)), false)
  } finally {
    env.cleanup()
  }
})

test('FIX-10..12: baseline dinamiche reali, errore baseline ignota, valute miste e simulazione storica raccomandazioni', async () => {
  const env = makeTempEnv()
  try {
    savePricingConfig({
      currency: 'USD',
      versions: [
        { provider: 'openai', model: 'gpt-6.2-sol', input_per_m: 3, cache_per_m: 0.75, output_per_m: 12, valid_from: '2026-01-01T00:00:00Z' },
        { provider: 'openai', model: 'gpt-6-luna', input_per_m: 0.5, cache_per_m: 0.1, output_per_m: 2, valid_from: '2026-01-01T00:00:00Z' },
      ],
    }, env.codexHome)
    const ctx = buildCostContext(null, env.codexHome)

    // FIX-10: baseline usa ID reale gpt-6.2-sol / gpt-6-luna e lancia errore se sconosciuta
    const sav = simulateSavings(
      [{ source: 'codex-native', provider: 'openai', model: 'gpt-6-luna', at: '2026-12-19T12:00:00Z', input_tokens: 1000000, cached_input_tokens: 0, output_tokens: 0, reasoning_included: 1 }],
      ctx,
      'sol-medium'
    )
    assert.equal(sav.baselineModel, 'gpt-6.2-sol')
    assert.equal(sav.actualEquivalent, 0.5)
    assert.equal(sav.baselineEquivalent, 3)
    assert.throws(() => simulateSavings([], ctx, 'baseline-inesistente'), /Baseline sconosciuta/)

    // FIX-12: stratificazione per score (L0 vs L5 separati) e simulazione storica reale
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      for (let i = 0; i < 10; i++) {
        db.prepare("INSERT INTO runs (run_id, profile, role, category, risk, score, effective_level, started_at, status, total_attempts) VALUES (?, 'Adaptive', 'develop', 'coding', 0, 2, 2, '2026-12-19T10:00:00Z', 'verified', 1)").run(`l2-luna-${i}`)
        db.prepare("INSERT INTO attempts (run_id, attempt, stage, planned_model, planned_effort, observed_model, observed_effort, outcome, reported_cost) VALUES (?, 1, 'initial', 'gpt-6-luna', 'medium', 'gpt-6-luna', 'medium', 'autonomous', 1)").run(`l2-luna-${i}`)
        db.prepare("INSERT INTO runs (run_id, profile, role, category, risk, score, effective_level, started_at, status, total_attempts) VALUES (?, 'Adaptive', 'develop', 'coding', 0, 2, 2, '2026-12-19T10:00:00Z', 'verified', 1)").run(`l2-sol-${i}`)
        db.prepare("INSERT INTO attempts (run_id, attempt, stage, planned_model, planned_effort, observed_model, observed_effort, outcome, reported_cost) VALUES (?, 1, 'initial', 'gpt-6.2-sol', 'medium', 'gpt-6.2-sol', 'medium', 'autonomous', 3)").run(`l2-sol-${i}`)
      }
      const recs = generateRecommendations(db, { minSamples: 10 })
      const eff = recs.items.find(r => r.kind === 'efficiency_candidate')
      assert.ok(eff, 'Raccomandazione di efficienza mancante a parità di score')
      const sim = simulateRecommendationReadOnly(db, eff)
      assert.equal(sim.readOnly, true)
      assert.equal(sim.tasksAnalyzed, 20)
      assert.equal(sim.current.expectedCost, 3)
      assert.equal(sim.proposed.expectedCost, 1)
      assert.equal(sim.confidence, 'Media')
      assert.ok(sim.estimatedSavingsPct > 60)
    } finally {
      db.close()
    }
  } finally {
    env.cleanup()
  }
})

// =========================================================================
// Suite di regressione indipendente post seconda review (REG-01 → REG-14)
// =========================================================================

test('REG-01: T1 dettagliato + T1 duplicato token_count + T2 valido token_count = 2 chiamate, 150 token', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    fs.writeFileSync(join(sessDir, 'reg01.jsonl'), [
      JSON.stringify({ timestamp: '2026-12-19T10:00:00Z', type: 'session_meta', payload: { id: 'reg01-chat', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: '2026-12-19T10:00:01Z', type: 'turn_context', payload: { turn_id: 'T1', model: 'gpt-6-luna', effort: 'low' } }),
      JSON.stringify({ timestamp: '2026-12-19T10:00:02Z', type: 'token_usage_record', payload: { response_id: 'reg01-r1', turn_id: 'T1', model: 'gpt-6-luna', usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 } } }),
      JSON.stringify({ timestamp: '2026-12-19T10:00:03Z', type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 }, last_token_usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 } } } }),
      JSON.stringify({ timestamp: '2026-12-19T10:01:00Z', type: 'turn_context', payload: { turn_id: 'T2', model: 'gpt-6-luna', effort: 'low' } }),
      JSON.stringify({ timestamp: '2026-12-19T10:01:02Z', type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 120, output_tokens: 30, total_tokens: 150 }, last_token_usage: { input_tokens: 40, output_tokens: 10, total_tokens: 50 } } } }),
    ].join('\n') + '\n', 'utf8')
    saveSettings({ enabled: true, sources: { orchestrator: false, codexNative: true, codexRouter: false } }, env.codexHome)
    await runFullSync(env.codexHome, [env.projectA])
    const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      const ov = getOverview(db, parseFilters({}), buildCostContext(db, env.codexHome))
      assert.equal(ov.kpis.modelCalls, 2)
      assert.equal(ov.kpis.totalTokens, 150)
    } finally { db.close() }
  } finally { env.cleanup() }
})

// ==================== REV10 — Test-first regression suite ====================

test('REV10-01: un task parzialmente confrontabile è escluso per intero dal confronto (task B: -100%)', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    const tOld = '2026-12-10T10:00:00.000Z'
    const tMid = '2026-12-16T10:00:00.000Z'
    const tNew = '2026-12-18T10:00:00.000Z'
    savePricingConfig({
      currency: 'EUR',
      versions: [
        { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z' },
        { provider: 'openai', model: 'gpt-6.2-sol', currency: 'EUR', input_per_m: 7.0, output_per_m: 7.0, valid_from: '2026-12-15T00:00:00.000Z', valid_to: '2026-12-17T23:59:59.000Z' },
        { provider: 'openai', model: 'gpt-6.2-sol', currency: 'EUR', input_per_m: 28.0, output_per_m: 28.0, valid_from: '2026-12-18T00:00:00.000Z' },
      ],
    }, env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    // Task A: due richieste; la prima (10 dic) non ha listino baseline Sol, la seconda (18 dic) sì.
    const rA = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r10-01-sA' })
    runCli(['event', rA.run, String(rA.rev), 'verified', '--worker-thread=r10-01-wA'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r10-01-sA' })
    // Task B: richiesta singola completamente confrontabile (16 dic: Sol 7 EUR/M -> 0,0007 EUR).
    const rB = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r10-01-sB' })
    runCli(['event', rB.run, String(rB.rev), 'verified', '--worker-thread=r10-01-wB'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r10-01-sB' })

    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    fs.writeFileSync(join(sessDir, 'r10-01-wA.jsonl'), [
      JSON.stringify({ timestamp: tOld, type: 'session_meta', payload: { id: 'r10-01-wA', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: tOld, type: 'token_usage_record', payload: { response_id: 'r1001-a1', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 } } }),
      JSON.stringify({ timestamp: tNew, type: 'token_usage_record', payload: { response_id: 'r1001-a2', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 } } }),
    ].join('\n') + '\n', 'utf8')
    fs.writeFileSync(join(sessDir, 'r10-01-wB.jsonl'), [
      JSON.stringify({ timestamp: tMid, type: 'session_meta', payload: { id: 'r10-01-wB', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: tMid, type: 'token_usage_record', payload: { response_id: 'r1001-b1', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 50, output_tokens: 50, total_tokens: 100 } } }),
    ].join('\n') + '\n', 'utf8')

    await runFullSync(env.codexHome, [env.projectA])
    const savSol = runCli(['analytics', 'savings', '--mode=per_verified_task', '--baseline=sol-medium'], { cwd: env.projectA, codexHome: env.codexHome })
    const savLuna = runCli(['analytics', 'savings', '--mode=per_verified_task', '--baseline=luna-medium'], { cwd: env.projectA, codexHome: env.codexHome })
    const cSol = savSol.comparisons.find(c => c.baseline === 'sol-medium')
    const cLuna = savLuna.comparisons.find(c => c.baseline === 'luna-medium')

    assert.equal(cSol.verifiedTasks, 2)
    assert.equal(cSol.costedVerifiedTasks, 2)
    assert.equal(cSol.comparableRuns, 1, 'Solo il task B è interamente confrontabile')
    assert.equal(cSol.comparableVerifiedTasks, 1)
    assert.equal(cSol.comparableFailedRuns, 0)
    assert.equal(cSol.comparableStoppedRuns, 0)
    assert.equal(cSol.comparisonTaskCoveragePct, 50)
    assert.equal(cSol.comparableActualCostTotal, 0.0014, 'Solo le richieste del task B contribuiscono al costo corrente confrontabile')
    assert.equal(cSol.comparableBaselineCostTotal, 0.0007, 'Solo le richieste del task B contribuiscono al costo baseline confrontabile')
    assert.equal(cSol.comparableActualCostPerVerifiedTask, 0.0014)
    assert.equal(cSol.comparableBaselineCostPerVerifiedTask, 0.0007)
    assert.equal(cSol.savingsAbsolute, -0.0007)
    assert.equal(cSol.savingsPct, -100, 'Il campione confrontabile mostra un aggravio del 100%, non un risparmio')
    assert.equal(cSol.isCostIncrease, true)
    assert.equal(cSol.observedCostPerVerifiedTask, 0.0035, 'Costo osservato complessivo a 0,0070 EUR su 2 task verificati')
    assert.equal(cSol.actualEquivalent, 0.0035)
    assert.ok(Math.abs((cSol.comparableBaselineCostPerVerifiedTask - cSol.comparableActualCostPerVerifiedTask) - cSol.savingsAbsolute) < 1e-9)
    assert.equal(Math.round((cSol.savingsAbsolute / cSol.comparableBaselineCostPerVerifiedTask) * 1000) / 10, cSol.savingsPct)

    // Con baseline uguale al modello corrente tutti i task sono confrontabili e il risparmio è zero.
    assert.equal(cLuna.observedCostPerVerifiedTask, 0.0035, 'Il costo osservato non cambia al variare della baseline')
    assert.equal(cLuna.comparableRuns, 2)
    assert.equal(cLuna.comparableVerifiedTasks, 2)
    assert.equal(cLuna.comparisonTaskCoveragePct, 100)
    assert.equal(cLuna.comparableActualCostTotal, 0.007)
    assert.equal(cLuna.comparableBaselineCostTotal, 0.007)
    assert.equal(cLuna.comparableActualCostPerVerifiedTask, 0.0035)
    assert.equal(cLuna.comparableBaselineCostPerVerifiedTask, 0.0035)
    assert.equal(cLuna.savingsAbsolute, 0)
    assert.equal(cLuna.savingsPct, 0)
    assert.equal(cLuna.isCostIncrease, false)
  } finally { env.cleanup() }
})

test('REV10-02: esecuzioni confrontabili distinte da risultati verificati; i fallimenti concorrono al numeratore', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    savePricingConfig({
      currency: 'EUR',
      versions: [
        { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z' },
        { provider: 'openai', model: 'gpt-6.2-sol', currency: 'EUR', input_per_m: 28.0, output_per_m: 28.0, valid_from: '2026-01-01T00:00:00.000Z' },
      ],
    }, env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    // Task A: verificato (200 token = 0,0028 EUR; baseline Sol 0,0056 EUR).
    const rA = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r10-02-sA' })
    runCli(['event', rA.run, String(rA.rev), 'verified', '--worker-thread=r10-02-wA'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r10-02-sA' })
    // Task B: interrotto definitivamente con stop (100 token = 0,0014 EUR; baseline Sol 0,0028 EUR).
    const rB = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r10-02-sB' })
    runCli(['event', rB.run, String(rB.rev), 'stop', '--worker-thread=r10-02-wB'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r10-02-sB' })

    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    const nowIso = new Date().toISOString()
    fs.writeFileSync(join(sessDir, 'r10-02-wA.jsonl'), [
      JSON.stringify({ timestamp: nowIso, type: 'session_meta', payload: { id: 'r10-02-wA', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: nowIso, type: 'token_usage_record', payload: { response_id: 'r1002-a', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 } } }),
    ].join('\n') + '\n', 'utf8')
    fs.writeFileSync(join(sessDir, 'r10-02-wB.jsonl'), [
      JSON.stringify({ timestamp: nowIso, type: 'session_meta', payload: { id: 'r10-02-wB', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: nowIso, type: 'token_usage_record', payload: { response_id: 'r1002-b', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 50, output_tokens: 50, total_tokens: 100 } } }),
    ].join('\n') + '\n', 'utf8')

    await runFullSync(env.codexHome, [env.projectA])
    const savSol = runCli(['analytics', 'savings', '--mode=per_verified_task', '--baseline=sol-medium'], { cwd: env.projectA, codexHome: env.codexHome })
    const savLuna = runCli(['analytics', 'savings', '--mode=per_verified_task', '--baseline=luna-medium'], { cwd: env.projectA, codexHome: env.codexHome })
    const cSol = savSol.comparisons.find(c => c.baseline === 'sol-medium')
    const cLuna = savLuna.comparisons.find(c => c.baseline === 'luna-medium')

    assert.equal(cSol.verifiedTasks, 1)
    assert.equal(cSol.costedVerifiedTasks, 1)
    assert.equal(cSol.costedStrategyTasks, 2, 'Verified + interrotto sono due esecuzioni concluse valorizzate')
    assert.equal(cSol.comparableRuns, 2, 'Entrambe le esecuzioni sono confrontabili')
    assert.equal(cSol.comparableVerifiedTasks, 1, 'Solo il task verificato è un risultato verificato confrontabile')
    assert.equal(cSol.comparableFailedRuns, 0)
    assert.equal(cSol.comparableStoppedRuns, 1)
    assert.equal(cSol.comparisonTaskCoveragePct, 100)
    assert.equal(cSol.comparableActualCostTotal, 0.0042)
    assert.equal(cSol.comparableBaselineCostTotal, 0.0084)
    assert.equal(cSol.comparableActualCostPerVerifiedTask, 0.0042)
    assert.equal(cSol.comparableBaselineCostPerVerifiedTask, 0.0084)
    assert.equal(cSol.observedCostPerVerifiedTask, 0.0042)
    assert.equal(cSol.savingsAbsolute, 0.0042)
    assert.equal(cSol.savingsPct, 50)
    assert.equal(cSol.isCostIncrease, false)

    // Baseline identica alla strategia corrente: costi confrontabili identici e differenza zero.
    assert.equal(cLuna.comparableRuns, 2)
    assert.equal(cLuna.comparableVerifiedTasks, 1)
    assert.equal(cLuna.comparableActualCostTotal, 0.0042)
    assert.equal(cLuna.comparableBaselineCostTotal, 0.0042)
    assert.equal(cLuna.comparableActualCostPerVerifiedTask, 0.0042)
    assert.equal(cLuna.comparableBaselineCostPerVerifiedTask, 0.0042)
    assert.equal(cLuna.observedCostPerVerifiedTask, 0.0042)
    assert.equal(cLuna.savingsAbsolute, 0)
    assert.equal(cLuna.savingsPct, 0)
    assert.equal(cLuna.isCostIncrease, false)

    // Conteggio esplicito di esecuzioni concluse: verificata + fallita + interrotta.
    const ctx = buildCostContext(null, env.codexHome)
    const mk = (runId) => ({
      run_id: runId, allocatedRunId: runId, source: 'codex-native', attribution_status: 'run',
      provider: 'openai', model: 'gpt-6-luna', effort: 'medium', at: nowIso,
      input_tokens: 50, output_tokens: 50, total_tokens: 100,
    })
    const direct = simulateSavings([mk('r-ver'), mk('r-fail'), mk('r-stop')], ctx, 'sol-medium', {
      mode: 'per_verified_task',
      taskContext: {
        verifiedTasks: 1,
        costedVerifiedTasks: 1,
        costedStrategyTasks: 3,
        runStatusById: { 'r-ver': 'verified', 'r-fail': 'failed', 'r-stop': 'stopped' },
      },
    })
    assert.equal(direct.comparableRuns, 3)
    assert.equal(direct.comparableVerifiedTasks, 1)
    assert.equal(direct.comparableFailedRuns, 1)
    assert.equal(direct.comparableStoppedRuns, 1)
    assert.equal(direct.comparableActualCostTotal, 0.0042)
    assert.equal(direct.comparableBaselineCostTotal, 0.0084)
    assert.equal(direct.comparableActualCostPerVerifiedTask, 0.0042)
    assert.equal(direct.comparableBaselineCostPerVerifiedTask, 0.0084)
    assert.equal(direct.savingsPct, 50)
  } finally { env.cleanup() }
})

test('REV10-03/08: migrazione SQLite v5 ricostruisce lo stato operativo da v2 e v3 senza alterare gli esiti', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: false, codexRouter: false } }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })
    // Tentativo 1 unavailable, tentativo 2 verificato.
    const r = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r10-03-sup' })
    const u1 = runCli(['event', r.run, String(r.rev), 'unavailable'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r10-03-sup' })
    assert.equal(u1.action, 'replace')
    runCli(['event', r.run, String(u1.rev), 'verified'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r10-03-sup' })

    // Installazione nuova: già alla prima sync gli stati operativi sono corretti.
    await runFullSync(env.codexHome, [env.projectA])
    let db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      assert.equal(db.prepare("SELECT value FROM schema_meta WHERE key='schema_version'").get().value, '5')
      const atts = db.prepare('SELECT attempt, outcome, execution_status FROM attempts WHERE run_id = ? ORDER BY attempt').all(r.run)
      assert.equal(atts.length, 2)
      assert.equal(atts[0].outcome, null)
      assert.equal(atts[0].execution_status, 'unavailable')
      assert.equal(atts[1].outcome, 'autonomous')
      assert.equal(atts[1].execution_status, 'executed')
    } finally { db.close() }

    const readStates = async () => {
      const d = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
      try {
        return {
          version: d.prepare("SELECT value FROM schema_meta WHERE key='schema_version'").get().value,
          atts: d.prepare('SELECT attempt, outcome, execution_status FROM attempts WHERE run_id = ? ORDER BY attempt').all(r.run),
          events: d.prepare('SELECT count(*) AS c FROM events WHERE run_id = ?').get(r.run).c,
        }
      } finally { d.close() }
    }

    // Simula un database v2 preesistente: nessuna colonna execution_status e checkpoint già avanzati.
    let raw = new DatabaseSync(paths.db)
    raw.exec('ALTER TABLE attempts DROP COLUMN execution_status')
    raw.prepare("UPDATE schema_meta SET value = '2' WHERE key = 'schema_version'").run()
    raw.close()
    db = await openAnalyticsDb(paths.analyticsDir)
    db.close()
    let st = await readStates()
    assert.equal(st.version, '5')
    assert.equal(st.atts[0].execution_status, 'unavailable', 'v2 -> v5: stato unavailable ricostruito dagli eventi')
    assert.equal(st.atts[1].execution_status, 'executed', 'v2 -> v5: stato executed ricostruito dagli eventi')
    assert.equal(st.atts[0].outcome, null, 'Gli esiti di apprendimento non vengono alterati')
    assert.equal(st.atts[1].outcome, 'autonomous')

    // Due sincronizzazioni successive con file invariati: nessuna variazione.
    await runFullSync(env.codexHome, [env.projectA])
    await runFullSync(env.codexHome, [env.projectA])
    const stAfterSync = await readStates()
    assert.deepEqual(stAfterSync.atts, st.atts)
    assert.equal(stAfterSync.events, st.events)

    // Simula un database già migrato alla v3 con execution_status mancante.
    raw = new DatabaseSync(paths.db)
    raw.exec('UPDATE attempts SET execution_status = NULL')
    raw.prepare("UPDATE schema_meta SET value = '3' WHERE key = 'schema_version'").run()
    raw.close()
    db = await openAnalyticsDb(paths.analyticsDir)
    db.close()
    st = await readStates()
    assert.equal(st.version, '5')
    assert.equal(st.atts[0].execution_status, 'unavailable', 'v3 -> v5: stato mancante recuperato')
    assert.equal(st.atts[1].execution_status, 'executed')
    assert.equal(st.atts[1].outcome, 'autonomous')

    // Storico privo di evidenze sufficienti (nessun evento registrato): stato sconosciuto (NULL).
    raw = new DatabaseSync(paths.db)
    raw.prepare("INSERT INTO runs (run_id, profile, role, category, status, started_at, updated_at, finished_at) VALUES ('legacy-run-unknown', 'Adaptive', 'develop', 'coding', 'verified', ?, ?, ?)")
      .run('2026-01-01T10:00:00.000Z', '2026-01-01T10:00:00.000Z', '2026-01-01T10:00:00.000Z')
    raw.prepare("INSERT INTO attempts (run_id, attempt, stage, outcome, execution_status, source_scope) VALUES ('legacy-run-unknown', 1, 'initial', 'autonomous', NULL, 'project')").run()
    raw.prepare("UPDATE schema_meta SET value = '3' WHERE key = 'schema_version'").run()
    raw.close()
    db = await openAnalyticsDb(paths.analyticsDir)
    db.close()
    const unknownDb = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      const legacy = unknownDb.prepare("SELECT outcome, execution_status FROM attempts WHERE run_id = 'legacy-run-unknown'").get()
      assert.equal(legacy.execution_status, null, 'Senza eventi lo stato operativo resta sconosciuto')
      assert.equal(legacy.outcome, 'autonomous', 'L esito di apprendimento resta invariato')
    } finally { unknownDb.close() }
  } finally { env.cleanup() }
})

test('REV10-04: attività ancora in corso separate dal costo per risultato verificato (0,0042 totale, 0,0014 in corso, 0,0028 concluso)', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    savePricingConfig({
      currency: 'EUR',
      versions: [
        { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z' },
      ],
    }, env.codexHome)
    saveSettings({ enabled: true, minSamples: 3, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    // Task A: verificato e concluso (200 token = 0,0028 EUR).
    const rA = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r10-04-sA' })
    runCli(['event', rA.run, String(rA.rev), 'verified', '--worker-thread=r10-04-wA'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r10-04-sA' })
    // Task B: ancora attivo (evento help non terminale) con 100 token già spesi = 0,0014 EUR.
    const rB = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r10-04-sB' })
    runCli(['event', rB.run, String(rB.rev), 'help', 'H1', '--worker-thread=r10-04-wB'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r10-04-sB' })
    // Tre Task Unit attive con un primo tentativo fallito: non sono esecuzioni concluse.
    const activeFailedRuns = []
    for (let i = 1; i <= 3; i++) {
      const t = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: `r10-04-sC${i}` })
      runCli(['event', t.run, String(t.rev), 'failed', '--worker-thread=r10-04-wC' + i], { cwd: env.projectA, codexHome: env.codexHome, threadId: `r10-04-sC${i}` })
      activeFailedRuns.push(t)
    }

    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    const nowIso = new Date().toISOString()
    fs.writeFileSync(join(sessDir, 'r10-04-wA.jsonl'), [
      JSON.stringify({ timestamp: nowIso, type: 'session_meta', payload: { id: 'r10-04-wA', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: nowIso, type: 'token_usage_record', payload: { response_id: 'r1004-a', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 } } }),
    ].join('\n') + '\n', 'utf8')
    fs.writeFileSync(join(sessDir, 'r10-04-wB.jsonl'), [
      JSON.stringify({ timestamp: nowIso, type: 'session_meta', payload: { id: 'r10-04-wB', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: nowIso, type: 'token_usage_record', payload: { response_id: 'r1004-b', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 50, output_tokens: 50, total_tokens: 100 } } }),
    ].join('\n') + '\n', 'utf8')

    await runFullSync(env.codexHome, [env.projectA])
    const savings = runCli(['analytics', 'savings', '--mode=per_verified_task', '--baseline=luna-medium'], { cwd: env.projectA, codexHome: env.codexHome })
    const comp = savings.comparisons.find(c => c.baseline === 'luna-medium')
    const models = runCli(['analytics', 'models'], { cwd: env.projectA, codexHome: env.codexHome })
    const lunaRow = models.items.find(m => m.model === 'gpt-6-luna' && m.effort === 'medium' && m.stage === 'initial')

    assert.equal(savings.panels.apiEquivalent.amount, 0.0042, 'Spesa osservata complessiva include le attività in corso')
    assert.equal(savings.economics.verifiedTasks, 1)
    assert.equal(savings.economics.costedVerifiedTasks, 1)
    assert.equal(savings.economics.costedStrategyTasks, 1, 'Solo le esecuzioni concluse entrano nel costo strategia')
    assert.equal(savings.economics.strategyCost, 0.0028)
    assert.equal(savings.economics.activeTasks, 4)
    assert.equal(savings.economics.activeCostedTasks, 1)
    assert.equal(savings.economics.activeCost, 0.0014, 'Spesa delle attività ancora in corso')

    assert.equal(comp.observedCostPerVerifiedTask, 0.0028, 'Il costo per risultato usa solo le esecuzioni concluse')
    assert.equal(comp.actualCostPerVerifiedTask, 0.0028)
    assert.equal(comp.effectiveCostPerVerifiedTask, 0.0028)
    assert.equal(comp.activeCost, 0.0014)
    assert.equal(comp.activeTasks, 4)
    assert.equal(comp.comparableRuns, 1)
    assert.equal(comp.comparableActualCostPerVerifiedTask, 0.0028)
    assert.equal(comp.savingsAbsolute, 0)
    assert.equal(comp.savingsPct, 0)

    assert.equal(lunaRow.strategyCostPerVerifiedTask, 0.0028, 'Anche Modelli esclude la spesa delle attività in corso')
    assert.equal(models.economics.activeCost, 0.0014)

    // Apprendimento e raccomandazioni usano solo esecuzioni concluse: i 3 fallimenti attivi non generano avvisi.
    const recs = runCli(['analytics', 'recommendations', '--project'], { cwd: env.projectA, codexHome: env.codexHome })
    const activeWarnings = recs.items.filter(i => i.kind === 'high_recovery')
    assert.equal(activeWarnings.length, 0, `Le Task Unit attive non devono generare raccomandazioni: ${JSON.stringify(activeWarnings)}`)

    const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      const proj = db.prepare('SELECT id FROM projects LIMIT 1').get()
      const rec = {
        id: 'rec:test-active', kind: 'high_recovery', scope: 'project', projectId: proj.id,
        fromIso: null, category: 'coding', role: 'develop', score: rA.score, risk: rA.risk, proposedPatch: null,
      }
      const sim = simulateRecommendationReadOnly(db, rec)
      assert.equal(sim.tasksAnalyzed, 1, 'Solo il task verificato concluso è analizzato dalla simulazione')
      assert.equal(sim.current.samples, 1)
      assert.equal(sim.current.successPct, 100)
    } finally { db.close() }
  } finally { env.cleanup() }
})

test('REV10-05: stesso modello tramite due provider conserva il percorso multiprovider esplicito', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    savePricingConfig({
      currency: 'USD',
      versions: [
        { provider: 'opencode-go', model: 'deepseek-v4.1-flash', currency: 'USD', input_per_m: 10.0, output_per_m: 10.0, valid_from: '2026-01-01T00:00:00.000Z' },
        { provider: 'openrouter', model: 'deepseek-v4.1-flash', currency: 'USD', input_per_m: 20.0, output_per_m: 20.0, valid_from: '2026-01-01T00:00:00.000Z' },
      ],
    }, env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    const r = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r10-05-sup' })
    runCli(['event', r.run, String(r.rev), 'verified', '--worker-thread=r10-05-wk'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r10-05-sup' })

    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    const t0 = new Date().toISOString()
    const t1 = new Date(Date.now() + 1000).toISOString()
    fs.writeFileSync(join(sessDir, 'r10-05.jsonl'), [
      JSON.stringify({ timestamp: t0, type: 'session_meta', payload: { id: 'r10-05-wk', cwd: env.projectA, model_provider: 'opencode-go' } }),
      JSON.stringify({ timestamp: t0, type: 'token_usage_record', payload: { response_id: 'r1005-1', model: 'deepseek-v4.1-flash', model_provider: 'opencode-go', effort: 'high', usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 } } }),
      JSON.stringify({ timestamp: t1, type: 'token_usage_record', payload: { response_id: 'r1005-2', model: 'deepseek-v4.1-flash', model_provider: 'openrouter', effort: 'high', usage: { input_tokens: 25, output_tokens: 25, total_tokens: 50 } } }),
    ].join('\n') + '\n', 'utf8')

    await runFullSync(env.codexHome, [env.projectA])
    const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      const att = db.prepare('SELECT confidence FROM attempts WHERE run_id = ? AND attempt = 1').get(r.run)
      assert.equal(att.confidence, 'mixed_providers')
    } finally { db.close() }

    const models = runCli(['analytics', 'models'], { cwd: env.projectA, codexHome: env.codexHome })
    assert.ok(Array.isArray(models.mixedStrategies) && models.mixedStrategies.length === 1, `Attesa 1 strategia mista: ${JSON.stringify(models.mixedStrategies)}`)
    const ms = models.mixedStrategies[0]
    const expectedPath = 'opencode-go · deepseek-v4.1-flash · high → openrouter · deepseek-v4.1-flash · high'
    assert.equal(ms.strategyPath, expectedPath, 'La distinzione tra i provider non deve scomparire')
    assert.deepEqual(ms.strategySteps.map(s => `${s.provider}|${s.model}|${s.effort}`), [
      'opencode-go|deepseek-v4.1-flash|high',
      'openrouter|deepseek-v4.1-flash|high',
    ])
    assert.deepEqual(ms.strategySteps.map(s => s.accessChannel), ['api', 'api'])
    assert.equal(ms.verifiedTasks, 1)
    assert.equal(ms.costedVerifiedTasks, 1)
    assert.equal(ms.tokens, 250)
    assert.equal(ms.strategyCost, 0.003)
    assert.equal(ms.observedStrategyCostPerVerifiedTask, 0.003)
    assert.equal(ms.effectiveStrategyCostPerVerifiedTask, 0.003)
    const indiv = models.items.filter(m => m.model === 'deepseek-v4.1-flash')
    assert.ok(indiv.length >= 2)
    assert.ok(indiv.every(m => m.strategyCostPerVerifiedTask === null), 'Nessun costo strategia attribuito a singoli provider')

    const recs = runCli(['analytics', 'recommendations', '--project'], { cwd: env.projectA, codexHome: env.codexHome })
    assert.ok(Array.isArray(recs.mixedStrategies) && recs.mixedStrategies.length === 1)
    assert.equal(recs.mixedStrategies[0].path, expectedPath)
    assert.deepEqual(recs.mixedStrategies[0].strategySteps.map(s => `${s.provider}|${s.model}|${s.effort}`), [
      'opencode-go|deepseek-v4.1-flash|high',
      'openrouter|deepseek-v4.1-flash|high',
    ])
  } finally { env.cleanup() }
})

test('REV10-06/07: importi della tabella simulazioni coerenti nello stesso campione e relazioni matematiche', async () => {
  const env = makeTempEnv()
  try {
    const tOld = '2026-12-10T10:00:00.000Z'
    const tMid = '2026-12-16T10:00:00.000Z'
    const tNew = '2026-12-18T10:00:00.000Z'
    savePricingConfig({
      currency: 'EUR',
      versions: [
        { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z' },
        { provider: 'openai', model: 'gpt-6.2-sol', currency: 'EUR', input_per_m: 7.0, output_per_m: 7.0, valid_from: '2026-12-15T00:00:00.000Z', valid_to: '2026-12-17T23:59:59.000Z' },
        { provider: 'openai', model: 'gpt-6.2-sol', currency: 'EUR', input_per_m: 28.0, output_per_m: 28.0, valid_from: '2026-12-18T00:00:00.000Z' },
      ],
    }, env.codexHome)
    const ctx = buildCostContext(null, env.codexHome)
    const row = (runId, at, tokens) => ({
      run_id: runId, allocatedRunId: runId, source: 'codex-native', attribution_status: 'run',
      provider: 'openai', model: 'gpt-6-luna', effort: 'medium', at,
      input_tokens: tokens / 2, output_tokens: tokens / 2, total_tokens: tokens,
    })
    const sim = simulateSavings(
      [row('A', tOld, 200), row('A', tNew, 200), row('B', tMid, 100)],
      ctx,
      'sol-medium',
      {
        mode: 'per_verified_task',
        taskContext: {
          verifiedTasks: 2,
          costedVerifiedTasks: 2,
          costedStrategyTasks: 2,
          runStatusById: { A: 'verified', B: 'verified' },
        },
      }
    )
    // Il costo osservato generale (0,0035) è separato dal costo corrente del campione confrontabile (0,0014).
    assert.equal(sim.observedCostPerVerifiedTask, 0.0035)
    assert.equal(sim.comparableActualCostPerVerifiedTask, 0.0014)
    assert.equal(sim.comparableBaselineCostPerVerifiedTask, 0.0007)
    assert.equal(sim.savingsAbsolute, -0.0007)
    assert.equal(sim.savingsPct, -100)
    // Relazioni matematiche verificate sui valori dello stesso campione.
    const diff = sim.comparableBaselineCostPerVerifiedTask - sim.comparableActualCostPerVerifiedTask
    assert.ok(Math.abs(diff - sim.savingsAbsolute) < 1e-9, `Costo alternativo - costo corrente = risparmio (${diff} vs ${sim.savingsAbsolute})`)
    const pct = Math.round((sim.savingsAbsolute / sim.comparableBaselineCostPerVerifiedTask) * 1000) / 10
    assert.equal(pct, sim.savingsPct, 'Risparmio assoluto / costo alternativo = risparmio percentuale')

    const appJs = fs.readFileSync(fileURLToPath(new URL('./plugins/codex-orchestrator/analytics/web/app.js', import.meta.url)), 'utf8')
    assert.ok(appJs.includes('comparableActualCostPerVerifiedTask'), 'La UI deve usare il costo corrente dello stesso campione')
    assert.ok(appJs.includes('comparableBaselineCostPerVerifiedTask'), 'La UI deve usare il costo alternativo dello stesso campione')
    assert.ok(appJs.includes('observedCostPerVerifiedTask'), 'Il costo osservato generale resta un indicatore separato')
    assert.ok(appJs.includes('activeCost'), 'La spesa delle attività in corso resta visibile separatamente')
  } finally { env.cleanup() }
})

test('REG-02: stessa richiesta osservata da Codex nativo e Codex Router viene deduplicata', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    fs.writeFileSync(join(sessDir, 'reg02.jsonl'), [
      JSON.stringify({ timestamp: '2026-12-19T11:00:00Z', type: 'session_meta', payload: { id: 'reg02-chat', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: '2026-12-19T11:00:01Z', type: 'turn_context', payload: { turn_id: 'T1', model: 'gpt-6-luna', effort: 'low' } }),
      JSON.stringify({ timestamp: '2026-12-19T11:00:02Z', type: 'token_usage_record', payload: { response_id: 'shared-resp-99', turn_id: 'T1', model: 'gpt-6-luna', usage: { input_tokens: 200, output_tokens: 50, total_tokens: 250 } } }),
    ].join('\n') + '\n', 'utf8')
    fs.mkdirSync(paths.routerDir, { recursive: true })
    fs.writeFileSync(join(paths.routerDir, 'usage-events.jsonl'), JSON.stringify({
      at: '2026-12-19T11:00:03Z', requestId: 'shared-resp-99', provider: 'openai', model: 'gpt-6-luna', status: 200, inputTokens: 200, outputTokens: 50, totalTokens: 250,
    }) + '\n', 'utf8')
    saveSettings({ enabled: true, sources: { orchestrator: false, codexNative: true, codexRouter: true } }, env.codexHome)
    await runFullSync(env.codexHome, [env.projectA])
    const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      const ov = getOverview(db, parseFilters({}), buildCostContext(db, env.codexHome))
      assert.equal(ov.kpis.modelCalls, 1)
      assert.equal(ov.kpis.totalTokens, 250)
    } finally { db.close() }
  } finally { env.cleanup() }
})

test('REG-03: due worker consecutivi con fallimento e sostituzione mantengono tentativo e modello osservato distinti', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })
    const r = runCli(['start', 'debug', 'moderate', 'private', 'medium', 'bugfix'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'reg03-sup',
    })
    const s1 = runCli(['event', r.run, String(r.rev), 'failed', '--worker-thread=reg03-w1'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'reg03-sup',
    })
    runCli(['event', r.run, String(s1.rev), 'verified', '--worker-thread=reg03-w2'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'reg03-sup',
    })

    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    fs.writeFileSync(join(sessDir, 'w1.jsonl'), [
      JSON.stringify({ timestamp: '2026-12-19T12:00:00Z', type: 'session_meta', payload: { id: 'reg03-w1', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: '2026-12-19T12:00:02Z', type: 'token_usage_record', payload: { response_id: 'w1-r1', model: 'gpt-6-luna', usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 } } }),
    ].join('\n') + '\n', 'utf8')
    fs.writeFileSync(join(sessDir, 'w2.jsonl'), [
      JSON.stringify({ timestamp: '2026-12-19T12:01:00Z', type: 'session_meta', payload: { id: 'reg03-w2', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: '2026-12-19T12:01:02Z', type: 'token_usage_record', payload: { response_id: 'w2-r1', model: 'gpt-6.2-sol', usage: { input_tokens: 300, output_tokens: 80, total_tokens: 380 } } }),
    ].join('\n') + '\n', 'utf8')

    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    await runFullSync(env.codexHome, [env.projectA])
    const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      const atts = db.prepare('SELECT attempt, outcome, worker_thread_id, observed_model, confidence FROM attempts WHERE run_id = ? ORDER BY attempt').all(r.run)
      assert.equal(atts.length, 2)
      assert.equal(atts[0].outcome, 'failed')
      assert.equal(atts[0].observed_model, 'gpt-6-luna')
      assert.equal(atts[0].confidence, 'verified')
      assert.equal(atts[1].outcome, 'autonomous')
      assert.equal(atts[1].observed_model, 'gpt-6.2-sol')
      assert.equal(atts[1].confidence, 'verified')
    } finally { db.close() }
  } finally { env.cleanup() }
})

test('REG-04 & REG-05: ordine deterministico snapshot prima di events e backfill rieseguibile', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })
    const r = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'reg04-sup',
    })
    runCli(['event', r.run, String(r.rev), 'verified', '--worker-thread=reg04-w1'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'reg04-sup',
    })
    await runFullSync(env.codexHome, [env.projectA])
    // Azzera worker_thread_id e riesegui sync/reconcile per verificare REG-05 (backfill idempotente)
    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      db.prepare('UPDATE attempts SET worker_thread_id = NULL WHERE run_id = ?').run(r.run)
      reconcileLinks(db)
      const row = db.prepare('SELECT worker_thread_id FROM attempts WHERE run_id = ? AND attempt = 1').get(r.run)
      assert.ok(row.worker_thread_id)
    } finally { db.close() }
  } finally { env.cleanup() }
})

test('REG-06: task completato durante disattivazione resta escluso dopo enable + sync', async () => {
  const env = makeTempEnv()
  try {
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })
    runCli(['analytics', 'disable'], { cwd: env.projectA, codexHome: env.codexHome })
    const r = runCli(['start', 'docs', 'simple', 'public', 'low', 'documentation'], {
      cwd: env.projectA, codexHome: env.codexHome,
    })
    runCli(['event', r.run, String(r.rev), 'verified'], { cwd: env.projectA, codexHome: env.codexHome })
    runCli(['analytics', 'enable'], { cwd: env.projectA, codexHome: env.codexHome })
    await runFullSync(env.codexHome, [env.projectA])

    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      assert.equal(db.prepare('SELECT count(*) as c FROM runs').get().c, 0)
    } finally { db.close() }
  } finally { env.cleanup() }
})

test('REG-07 & REG-08: raccomandazioni isolate per progetto e periodo (nessun leak in repository nuovo)', async () => {
  const env = makeTempEnv()
  try {
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })
    const r = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome })
    const s1 = runCli(['event', r.run, String(r.rev), 'help', 'H1'], { cwd: env.projectA, codexHome: env.codexHome })
    const s2 = runCli(['event', r.run, String(s1.rev), 'reply', 'H1'], { cwd: env.projectA, codexHome: env.codexHome })
    runCli(['event', r.run, String(s2.rev), 'verified'], { cwd: env.projectA, codexHome: env.codexHome })
    await runFullSync(env.codexHome, [env.projectA])

    const bRecs = runCli(['analytics', 'recommendations', '--project'], { cwd: env.projectB, codexHome: env.codexHome })
    assert.equal(bRecs.items.length, 0)

    const aRecs = runCli(['analytics', 'recommendations', '--project', '--days', '30'], { cwd: env.projectA, codexHome: env.codexHome })
    assert.ok(aRecs.items.length >= 1)
    assert.ok(aRecs.items.every(i => i.scope === 'project' && i.days === 30))
  } finally { env.cleanup() }
})

test('REG-09: simulazione tra EUR e USD rifiuta il confronto senza tasso di cambio', async () => {
  const env = makeTempEnv()
  try {
    savePricingConfig({
      currency: 'USD',
      versions: [
        { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 1, cache_per_m: 0.25, output_per_m: 4, valid_from: '2026-01-01T00:00:00Z' },
        { provider: 'openai', model: 'gpt-6.2-sol', currency: 'USD', input_per_m: 3, cache_per_m: 0.75, output_per_m: 12, valid_from: '2026-01-01T00:00:00Z' },
      ],
    }, env.codexHome)
    const ctx = buildCostContext(null, env.codexHome)
    const res = simulateSavings(
      [{ source: 'codex-native', provider: 'openai', model: 'gpt-6-luna', at: '2026-12-19T12:00:00Z', input_tokens: 1000000, cached_input_tokens: 0, output_tokens: 0, reasoning_included: 1 }],
      ctx,
      'sol-medium'
    )
    assert.equal(res.currencyMismatch, true)
    assert.equal(res.currency, 'MIXED')
    assert.equal(res.savingsAbsolute, null)
    assert.equal(res.savingsPct, null)
  } finally { env.cleanup() }
})

test('REG-10 & REG-11: per_verified_task con zero task -> N/D; con task verificati divide per verifiedTasks', async () => {
  const env = makeTempEnv()
  try {
    savePricingConfig({
      currency: 'USD',
      versions: [
        { provider: 'openai', model: 'gpt-6-luna', currency: 'USD', input_per_m: 1, cache_per_m: 0.25, output_per_m: 4, valid_from: '2026-01-01T00:00:00Z' },
        { provider: 'openai', model: 'gpt-6.2-sol', currency: 'USD', input_per_m: 2, cache_per_m: 0.5, output_per_m: 8, valid_from: '2026-01-01T00:00:00Z' },
      ],
    }, env.codexHome)
    const ctx = buildCostContext(null, env.codexHome)
    const rows = [{ source: 'codex-native', provider: 'openai', model: 'gpt-6-luna', at: '2026-12-19T12:00:00Z', input_tokens: 1000000, cached_input_tokens: 0, output_tokens: 0, reasoning_included: 1 }]

    const zero = simulateSavings(rows, ctx, 'sol-medium', { mode: 'per_verified_task', taskContext: { verifiedTasks: 0 } })
    assert.equal(zero.actualEquivalent, null)
    assert.equal(zero.savingsPct, null)

    const two = simulateSavings(rows, ctx, 'sol-medium', { mode: 'per_verified_task', taskContext: { verifiedTasks: 2, failedAttempts: 1, supervisorTokens: 500 } })
    assert.equal(two.actualCostPerVerifiedTask, 0.5)
    assert.equal(two.baselineCostPerVerifiedTask, 1)
    assert.equal(two.savingsPct, 50)
  } finally { env.cleanup() }
})

test('REG-12: modello pianificato diverso dal modello osservato vengono entrambi preservati', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })
    const r = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'reg12-sup',
    })
    runCli(['event', r.run, String(r.rev), 'verified', '--worker-thread=reg12-w1'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'reg12-sup',
    })
    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    fs.writeFileSync(join(sessDir, 'reg12.jsonl'), [
      JSON.stringify({ timestamp: '2026-12-19T13:00:00Z', type: 'session_meta', payload: { id: 'reg12-w1', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: '2026-12-19T13:00:02Z', type: 'token_usage_record', payload: { response_id: 'reg12-r1', model: 'gpt-6.2-sol', usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 } } }),
    ].join('\n') + '\n', 'utf8')
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    await runFullSync(env.codexHome, [env.projectA])
    const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      const att = db.prepare('SELECT planned_model, observed_model, confidence FROM attempts WHERE run_id = ?').get(r.run)
      assert.equal(att.planned_model, 'gpt-6-luna')
      assert.equal(att.observed_model, 'gpt-6.2-sol')
      assert.equal(att.confidence, 'verified')
    } finally { db.close() }
  } finally { env.cleanup() }
})

test('REG-13: historical_effort senza campioni storici restituisce null con motivazione', async () => {
  const env = makeTempEnv()
  try {
    savePricingConfig({
      currency: 'USD',
      versions: [
        { provider: 'openai', model: 'gpt-6-luna', currency: 'USD', input_per_m: 1, cache_per_m: 0.25, output_per_m: 4, valid_from: '2026-01-01T00:00:00Z' },
        { provider: 'openai', model: 'gpt-6.2-sol', currency: 'USD', input_per_m: 3, cache_per_m: 0.75, output_per_m: 12, valid_from: '2026-01-01T00:00:00Z' },
      ],
    }, env.codexHome)
    const ctx = buildCostContext(null, env.codexHome)
    const rows = [{ source: 'codex-native', provider: 'openai', model: 'gpt-6-luna', effort: 'low', at: '2026-12-19T12:00:00Z', input_tokens: 1000, cached_input_tokens: 0, output_tokens: 100, reasoning_included: 1 }]
    const res = simulateSavings(rows, ctx, 'sol-high', { mode: 'historical_effort' })
    assert.equal(res.actualEquivalent, null)
    assert.ok(res.reason && res.reason.includes('Campioni storici insufficienti'))
  } finally { env.cleanup() }
})

test('REG-14: controllo end-to-end delle 3 modalità economiche via CLI', async () => {
  const env = makeTempEnv()
  try {
    for (const mode of ['constant_tokens', 'historical_effort', 'per_verified_task']) {
      const out = runCli(['analytics', 'savings', `--mode=${mode}`], { cwd: env.projectA, codexHome: env.codexHome })
      assert.equal(out.mode, mode)
      assert.ok(Array.isArray(out.comparisons))
    }
  } finally { env.cleanup() }
})

// =========================================================================
// Suite di regressione test-first terza review (REV3-01 → REV3-09)
// =========================================================================

test('REV3-01: disattivazione tramite HTTP POST /api/settings registra disabledIntervals e blocca import retroattivo', async () => {
  const env = makeTempEnv()
  const srv = await createDashboardServer({ codexHome: env.codexHome, port: 0, extraProjectRoots: [env.projectA] })
  try {
    const httpReq = (method, path, body = null, headers = {}) => new Promise((resolvePromise, reject) => {
      import('node:http').then(({ default: http }) => {
        const data = body ? JSON.stringify(body) : null
        const req = http.request({
          hostname: '127.0.0.1',
          port: srv.port,
          path,
          method,
          agent: false,
          headers: {
            ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}),
            ...headers,
          },
        }, res => {
          const chunks = []
          res.on('data', c => chunks.push(c))
          res.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8')
            resolvePromise({ status: res.statusCode, headers: res.headers, body: text ? JSON.parse(text) : {} })
          })
        })
        req.on('error', reject)
        if (data) req.write(data)
        req.end()
      })
    })

    const sess = await httpReq('GET', '/api/session')
    assert.equal(sess.status, 200)
    const authHeaders = {
      'X-CSRF-Token': sess.body.csrfToken,
      Cookie: `cxo_session=${encodeURIComponent(sess.body.csrfToken)}`,
    }

    const dis = await httpReq('POST', '/api/settings', { enabled: false }, authHeaders)
    assert.equal(dis.status, 200)
    assert.equal(dis.body.settings.disabledIntervals.length, 1)
    assert.equal(dis.body.settings.disabledIntervals[0].until, null)

    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })
    const r = runCli(['start', 'docs', 'simple', 'public', 'low', 'documentation'], { cwd: env.projectA, codexHome: env.codexHome })
    runCli(['event', r.run, String(r.rev), 'verified'], { cwd: env.projectA, codexHome: env.codexHome })

    const en = await httpReq('POST', '/api/settings', { enabled: true }, authHeaders)
    assert.equal(en.status, 200)
    assert.ok(en.body.settings.disabledIntervals[0].until)

    const syn = await httpReq('POST', '/api/sync', {}, authHeaders)
    assert.equal(syn.status, 200)

    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      assert.equal(db.prepare('SELECT count(*) as c FROM runs').get().c, 0)
    } finally { db.close() }
  } finally {
    await srv.close()
    env.cleanup()
  }
})

test('REV3-02: due richieste nello stesso turno T1 conservano il consumo residuo (150 token)', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    fs.writeFileSync(join(sessDir, 'rev3-02.jsonl'), [
      JSON.stringify({ timestamp: '2026-12-19T10:00:00Z', type: 'session_meta', payload: { id: 'rev302-chat', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: '2026-12-19T10:00:01Z', type: 'turn_context', payload: { turn_id: 'T1', model: 'gpt-6-luna', effort: 'low' } }),
      JSON.stringify({ timestamp: '2026-12-19T10:00:02Z', type: 'token_usage_record', payload: { response_id: 'rev302-r1', turn_id: 'T1', model: 'gpt-6-luna', usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 } } }),
      JSON.stringify({ timestamp: '2026-12-19T10:00:03Z', type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 }, last_token_usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 } } } }),
      JSON.stringify({ timestamp: '2026-12-19T10:00:05Z', type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 120, output_tokens: 30, total_tokens: 150 }, last_token_usage: { input_tokens: 40, output_tokens: 10, total_tokens: 50 } } } }),
    ].join('\n') + '\n', 'utf8')
    saveSettings({ enabled: true, sources: { orchestrator: false, codexNative: true, codexRouter: false } }, env.codexHome)
    await runFullSync(env.codexHome, [env.projectA])
    const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      const ov = getOverview(db, parseFilters({}), buildCostContext(db, env.codexHome))
      assert.equal(ov.kpis.modelCalls, 2)
      assert.equal(ov.kpis.totalTokens, 150)
    } finally { db.close() }
  } finally { env.cleanup() }
})

test('REV3-03: richieste distinte Codex e Router con stesso modello e totale restano entrambe attive', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    fs.writeFileSync(join(sessDir, 'rev3-03.jsonl'), [
      JSON.stringify({ timestamp: '2026-12-19T11:00:00Z', type: 'session_meta', payload: { id: 'rev303-chat', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: '2026-12-19T11:00:01Z', type: 'turn_context', payload: { turn_id: 'T1', model: 'gpt-6.3-astra', effort: 'medium' } }),
      JSON.stringify({ timestamp: '2026-12-19T11:00:02Z', type: 'token_usage_record', payload: { response_id: 'resp1', turn_id: 'T1', model: 'gpt-6.3-astra', usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 } } }),
    ].join('\n') + '\n', 'utf8')
    fs.mkdirSync(paths.routerDir, { recursive: true })
    fs.writeFileSync(join(paths.routerDir, 'usage-events.jsonl'), JSON.stringify({
      at: '2026-12-19T11:00:03Z', requestId: 'distinct-request', provider: 'other-prov', model: 'gpt-6.3-astra', status: 200, inputTokens: 10, outputTokens: 90, totalTokens: 100,
    }) + '\n', 'utf8')
    saveSettings({ enabled: true, sources: { orchestrator: false, codexNative: true, codexRouter: true } }, env.codexHome)
    await runFullSync(env.codexHome, [env.projectA])
    const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      const ov = getOverview(db, parseFilters({}), buildCostContext(db, env.codexHome))
      assert.equal(ov.kpis.modelCalls, 2)
      assert.equal(ov.kpis.totalTokens, 200)
      const sup = db.prepare("SELECT count(*) as c FROM usage WHERE attribution_status = 'superseded'").get().c
      assert.equal(sup, 0)
    } finally { db.close() }
  } finally { env.cleanup() }
})

test('REV3-04: /api/costs per_verified_task esclude conversazioni Codex estranee all orchestrazione', async () => {
  const env = makeTempEnv()
  const srv = await createDashboardServer({ codexHome: env.codexHome, port: 0, extraProjectRoots: [env.projectA] })
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })
    const r = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'orch-chat-only',
    })
    runCli(['event', r.run, String(r.rev), 'verified'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'orch-chat-only',
    })

    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    fs.writeFileSync(join(sessDir, 'unrelated.jsonl'), [
      JSON.stringify({ timestamp: '2026-12-19T12:00:00Z', type: 'session_meta', payload: { id: 'unrelated-chat-999', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: '2026-12-19T12:00:02Z', type: 'token_usage_record', payload: { response_id: 'unrel-r1', model: 'gpt-6.3-astra', usage: { input_tokens: 100, output_tokens: 50, total_tokens: 150 } } }),
    ].join('\n') + '\n', 'utf8')

    savePricingConfig({
      currency: 'EUR',
      versions: [
        { provider: 'openai', model: 'gpt-6.3-astra', currency: 'EUR', input_per_m: 10, cache_per_m: 2.5, output_per_m: 22, valid_from: '2026-01-01T00:00:00Z' },
      ],
    }, env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    await runFullSync(env.codexHome, [env.projectA])

    const body = await new Promise((resolvePromise, reject) => {
      import('node:http').then(({ default: http }) => {
        http.get({ hostname: '127.0.0.1', port: srv.port, path: '/api/costs?mode=per_verified_task', agent: false }, res => {
          const chunks = []
          res.on('data', c => chunks.push(c))
          res.on('end', () => resolvePromise(JSON.parse(Buffer.concat(chunks).toString('utf8'))))
        }).on('error', reject)
      })
    })
    assert.equal(body.taskContext.verifiedTasks, 1)
    assert.equal(body.taskContext.supervisorTokens, 0)
    assert.equal(body.taskContext.unrelatedTokens, 150)
    const astra = body.comparisons.find(c => c.baseline === 'astra-medium')
    assert.equal(astra.actualCostPerVerifiedTask, null)
  } finally {
    await srv.close()
    env.cleanup()
  }
})

test('REV3-05: cxo analytics recommendations --mode=project e --mode=adaptive risolvono il progetto corrente', async () => {
  const env = makeTempEnv()
  try {
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })
    const r = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome })
    const s1 = runCli(['event', r.run, String(r.rev), 'help', 'H1'], { cwd: env.projectA, codexHome: env.codexHome })
    const s2 = runCli(['event', r.run, String(s1.rev), 'reply', 'H1'], { cwd: env.projectA, codexHome: env.codexHome })
    runCli(['event', r.run, String(s2.rev), 'verified'], { cwd: env.projectA, codexHome: env.codexHome })
    await runFullSync(env.codexHome, [env.projectA])

    const projRecs = runCli(['analytics', 'recommendations', '--mode=project'], { cwd: env.projectA, codexHome: env.codexHome })
    assert.equal(projRecs.scope, 'project')
    assert.ok(projRecs.items.length >= 1)

    const adapRecs = runCli(['analytics', 'recommendations', '--mode=adaptive'], { cwd: env.projectA, codexHome: env.codexHome })
    assert.equal(adapRecs.mode, 'adaptive')
    assert.equal(adapRecs.scope, 'project')
    assert.ok(adapRecs.items.length >= 1)
  } finally { env.cleanup() }
})

test('REV3-06: POST /api/recommendations/simulate conserva filtro days dalla richiesta', async () => {
  const env = makeTempEnv()
  const srv = await createDashboardServer({ codexHome: env.codexHome, port: 0, extraProjectRoots: [env.projectA] })
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    const oldDate = new Date(Date.now() - 90 * 86400 * 1000).toISOString()
    const recentDate = new Date(Date.now() - 2 * 86400 * 1000).toISOString()
    try {
      for (let i = 0; i < 6; i++) {
        db.prepare("INSERT INTO runs (run_id, profile, role, category, risk, score, effective_level, started_at, status, total_attempts) VALUES (?, 'Adaptive', 'develop', 'coding', 0, 2, 2, ?, 'verified', 1)").run(`old-${i}`, oldDate)
        db.prepare("INSERT INTO attempts (run_id, attempt, stage, planned_model, planned_effort, observed_model, observed_effort, outcome, reported_cost) VALUES (?, 1, 'initial', 'gpt-6-luna', 'medium', 'gpt-6-luna', 'medium', 'autonomous', 2)").run(`old-${i}`)
      }
      for (let i = 0; i < 10; i++) {
        db.prepare("INSERT INTO runs (run_id, profile, role, category, risk, score, effective_level, started_at, status, total_attempts) VALUES (?, 'Adaptive', 'develop', 'coding', 0, 2, 2, ?, 'verified', 1)").run(`rec-${i}`, recentDate)
        db.prepare("INSERT INTO attempts (run_id, attempt, stage, planned_model, planned_effort, observed_model, observed_effort, outcome, reported_cost) VALUES (?, 1, 'initial', 'gpt-6-luna', 'medium', 'gpt-6-luna', 'medium', 'autonomous', 1)").run(`rec-${i}`)
        db.prepare("INSERT INTO runs (run_id, profile, role, category, risk, score, effective_level, started_at, status, total_attempts) VALUES (?, 'Adaptive', 'develop', 'coding', 0, 2, 2, ?, 'verified', 1)").run(`rec-s-${i}`, recentDate)
        db.prepare("INSERT INTO attempts (run_id, attempt, stage, planned_model, planned_effort, observed_model, observed_effort, outcome, reported_cost) VALUES (?, 1, 'initial', 'gpt-6.2-sol', 'medium', 'gpt-6.2-sol', 'medium', 'autonomous', 3)").run(`rec-s-${i}`)
      }
    } finally { db.close() }

    const httpReq = (method, path, body = null, headers = {}) => new Promise((resolvePromise, reject) => {
      import('node:http').then(({ default: http }) => {
        const data = body ? JSON.stringify(body) : null
        const req = http.request({
          hostname: '127.0.0.1', port: srv.port, path, method, agent: false,
          headers: { ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}), ...headers },
        }, res => {
          const chunks = []
          res.on('data', c => chunks.push(c))
          res.on('end', () => resolvePromise(JSON.parse(Buffer.concat(chunks).toString('utf8'))))
        })
        req.on('error', reject)
        if (data) req.write(data)
        req.end()
      })
    })
    const sess = await httpReq('GET', '/api/session')
    const authHeaders = { 'X-CSRF-Token': sess.csrfToken, Cookie: `cxo_session=${encodeURIComponent(sess.csrfToken)}` }
    const recs = await httpReq('GET', '/api/recommendations?days=7')
    const eff = recs.items.find(i => i.kind === 'efficiency_candidate')
    assert.ok(eff)
    const sim = await httpReq('POST', '/api/recommendations/simulate', { id: eff.id, days: 7, scope: 'global', mode: 'global' }, authHeaders)
    assert.equal(sim.tasksAnalyzed, 20)
  } finally {
    await srv.close()
    env.cleanup()
  }
})

test('REV3-07: costo atteso delle raccomandazioni usa denominatore coerente con copertura parziale', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      db.prepare("INSERT INTO runs (run_id, profile, role, category, risk, score, effective_level, started_at, status, total_attempts) VALUES ('c1', 'Adaptive', 'develop', 'coding', 0, 2, 2, '2026-12-19T10:00:00Z', 'verified', 1)").run()
      db.prepare("INSERT INTO attempts (run_id, attempt, stage, planned_model, planned_effort, observed_model, observed_effort, outcome, reported_cost, confidence) VALUES ('c1', 1, 'initial', 'gpt-6-luna', 'medium', 'gpt-6-luna', 'medium', 'autonomous', 1, 'verified')").run()
      for (let i = 2; i <= 4; i++) {
        db.prepare("INSERT INTO runs (run_id, profile, role, category, risk, score, effective_level, started_at, status, total_attempts) VALUES (?, 'Adaptive', 'develop', 'coding', 0, 2, 2, '2026-12-19T10:00:00Z', 'verified', 1)").run(`c${i}`)
        db.prepare("INSERT INTO attempts (run_id, attempt, stage, planned_model, planned_effort, observed_model, observed_effort, outcome, reported_cost, confidence) VALUES (?, 1, 'initial', 'gpt-6-luna', 'medium', 'gpt-6-luna', 'medium', 'autonomous', NULL, 'verified')").run(`c${i}`)
      }
      const sim = simulateRecommendationReadOnly(db, {
        id: 't-rev307', kind: 'efficiency_candidate', category: 'coding', role: 'develop', score: 2, risk: 0, scope: 'global',
        proposedPatch: { replaces: { model: 'gpt-6-luna', effort: 'medium' } },
      })
      assert.equal(sim.current.expectedCost, 1)
      assert.equal(sim.current.costCoveragePct, 25)
    } finally { db.close() }
  } finally { env.cleanup() }
})

test('REV3-08: web/app.js usa formatMoney con valuta effettiva invece di fmtUsd fisso', () => {
  const appPath = fileURLToPath(new URL('./plugins/codex-orchestrator/analytics/web/app.js', import.meta.url))
  const code = fs.readFileSync(appPath, 'utf8')
  assert.ok(code.includes('function formatMoney('), 'Manca formatMoney')
  assert.ok(code.includes('Intl.NumberFormat'), 'Manca Intl.NumberFormat per valuta')
})

test('REV3-09: baseline sconosciuta rifiutata esplicitamente e baseline personalizzata inclusa in comparisons', async () => {
  const env = makeTempEnv()
  try {
    savePricingConfig({
      currency: 'USD',
      versions: [
        { provider: 'deepseek', model: 'deepseek/deepseek-v4.1-flash', currency: 'USD', input_per_m: 0.2, cache_per_m: 0.05, output_per_m: 0.8, valid_from: '2026-01-01T00:00:00Z' },
      ],
    }, env.codexHome)
    const badRes = spawnSync(process.execPath, [CLI_PATH, 'analytics', 'savings', '--baseline=bogus'], {
      cwd: env.projectA,
      env: { ...process.env, CODEX_HOME: env.codexHome },
      encoding: 'utf8',
    })
    assert.equal(badRes.status, 1)
    assert.ok((badRes.stderr || '').includes('Baseline sconosciuta'))

    const okRes = runCli(['analytics', 'savings', '--baseline=deepseek-deepseek-deepseek-v4-1-flash'], {
      cwd: env.projectA, codexHome: env.codexHome,
    })
    assert.ok(okRes.comparisons.some(c => c.baseline === 'deepseek-deepseek-deepseek-v4-1-flash'))
  } finally { env.cleanup() }
})

// =========================================================================
// Suite di regressione e proprietà generali quarta review (REV4-01 → REV4-08)
// =========================================================================

test('REV4-01: idempotenza 10 sync consecutive con richieste identiche nello stesso turno (200 token)', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    fs.writeFileSync(join(sessDir, 'rev4-01.jsonl'), [
      JSON.stringify({ timestamp: '2026-12-19T10:00:00Z', type: 'session_meta', payload: { id: 'rev401-chat', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: '2026-12-19T10:00:01Z', type: 'turn_context', payload: { turn_id: 'T1', model: 'gpt-6-luna', effort: 'low' } }),
      JSON.stringify({ timestamp: '2026-12-19T10:00:02Z', type: 'token_usage_record', payload: { response_id: 'rev401-rA', turn_id: 'T1', model: 'gpt-6-luna', usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 } } }),
      JSON.stringify({ timestamp: '2026-12-19T10:00:03Z', type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 }, last_token_usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 } } } }),
      JSON.stringify({ timestamp: '2026-12-19T10:00:05Z', type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 160, output_tokens: 40, total_tokens: 200 }, last_token_usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 } } } }),
    ].join('\n') + '\n', 'utf8')
    saveSettings({ enabled: true, sources: { orchestrator: false, codexNative: true, codexRouter: false } }, env.codexHome)

    for (let i = 1; i <= 10; i++) {
      await runFullSync(env.codexHome, [env.projectA])
      const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
      try {
        const ov = getOverview(db, parseFilters({}), buildCostContext(db, env.codexHome))
        assert.equal(ov.kpis.modelCalls, 2, `Sync #${i}: attese 2 chiamate, ottenute ${ov.kpis.modelCalls}`)
        assert.equal(ov.kpis.totalTokens, 200, `Sync #${i}: attesi 200 token, ottenuti ${ov.kpis.totalTokens}`)
      } finally { db.close() }
    }
  } finally { env.cleanup() }
})

test('REV4-02: esclusione progetto rispettata anche su sessione Codex già aperta e riattivazione successiva', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    const projHash = sha256Hex(env.projectA)
    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    const sessFile = join(sessDir, 'rev4-02.jsonl')
    fs.writeFileSync(sessFile, [
      JSON.stringify({ timestamp: '2026-12-19T10:00:00Z', type: 'session_meta', payload: { id: 'rev402-chat', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: '2026-12-19T10:00:01Z', type: 'turn_context', payload: { turn_id: 'T1', model: 'gpt-6-luna', effort: 'low' } }),
      JSON.stringify({ timestamp: '2026-12-19T10:00:02Z', type: 'token_usage_record', payload: { response_id: 'initial-ok', turn_id: 'T1', model: 'gpt-6-luna', usage: { input_tokens: 50, output_tokens: 10, total_tokens: 60 } } }),
    ].join('\n') + '\n', 'utf8')

    saveSettings({ enabled: true, sources: { orchestrator: false, codexNative: true, codexRouter: false } }, env.codexHome)
    await runFullSync(env.codexHome, [env.projectA])

    // Escludi il progetto e appendi una nuova riga SENZA session_meta / turn_context
    saveSettings({ excludedProjects: [projHash] }, env.codexHome)
    fs.appendFileSync(sessFile, JSON.stringify({
      timestamp: '2026-12-19T10:05:00Z', type: 'token_usage_record',
      payload: { response_id: 'excluded-new', turn_id: 'T1', model: 'gpt-6-luna', usage: { input_tokens: 40, output_tokens: 10, total_tokens: 50 } },
    }) + '\n', 'utf8')
    await runFullSync(env.codexHome, [env.projectA])

    const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      const exclCount = db.prepare("SELECT count(*) as c FROM usage WHERE response_id = 'excluded-new'").get().c
      assert.equal(exclCount, 0, 'excluded-new non deve essere importato dopo esclusione progetto')
    } finally { db.close() }

    // Riattiva il progetto e appendi included-after
    saveSettings({ excludedProjects: [] }, env.codexHome)
    fs.appendFileSync(sessFile, JSON.stringify({
      timestamp: '2026-12-19T10:10:00Z', type: 'token_usage_record',
      payload: { response_id: 'included-after', turn_id: 'T1', model: 'gpt-6-luna', usage: { input_tokens: 30, output_tokens: 10, total_tokens: 40 } },
    }) + '\n', 'utf8')
    await runFullSync(env.codexHome, [env.projectA])

    const db2 = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      assert.equal(db2.prepare("SELECT count(*) as c FROM usage WHERE response_id = 'excluded-new'").get().c, 0)
      assert.equal(db2.prepare("SELECT count(*) as c FROM usage WHERE response_id = 'included-after'").get().c, 1)
    } finally { db2.close() }
  } finally { env.cleanup() }
})

test('REV4-03: consumi precedenti all avvio del task sulla stessa chat restano unrelated', async () => {
  const env = makeTempEnv()
  const srv = await createDashboardServer({ codexHome: env.codexHome, port: 0, extraProjectRoots: [env.projectA] })
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })
    const r = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'chat-mixed-time',
    })
    runCli(['event', r.run, String(r.rev), 'verified'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'chat-mixed-time',
    })

    const yesterdayIso = new Date(Date.now() - 86400 * 1000).toISOString()
    const duringRunIso = new Date().toISOString()
    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    fs.writeFileSync(join(sessDir, 'rev4-03.jsonl'), [
      JSON.stringify({ timestamp: yesterdayIso, type: 'session_meta', payload: { id: 'chat-mixed-time', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: yesterdayIso, type: 'token_usage_record', payload: { response_id: 'old-pre-orch', model: 'gpt-6.3-astra', usage: { input_tokens: 100, output_tokens: 50, total_tokens: 150 } } }),
      JSON.stringify({ timestamp: duringRunIso, type: 'token_usage_record', payload: { response_id: 'sup-during', model: 'gpt-6.3-astra', usage: { input_tokens: 40, output_tokens: 20, total_tokens: 60 } } }),
    ].join('\n') + '\n', 'utf8')

    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    await runFullSync(env.codexHome, [env.projectA])

    const body = await new Promise((resolvePromise, reject) => {
      import('node:http').then(({ default: http }) => {
        http.get({ hostname: '127.0.0.1', port: srv.port, path: '/api/costs?mode=per_verified_task', agent: false }, res => {
          const chunks = []
          res.on('data', c => chunks.push(c))
          res.on('end', () => resolvePromise(JSON.parse(Buffer.concat(chunks).toString('utf8'))))
        }).on('error', reject)
      })
    })
    assert.equal(body.taskContext.supervisorTokens, 60)
    assert.equal(body.taskContext.unrelatedTokens, 150)
  } finally {
    await srv.close()
    env.cleanup()
  }
})

test('REV4-04: costo effettivo per risultato verificato include i fallimenti definitivi (M1=$10, M2=$2 -> +80%)', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      db.prepare("INSERT INTO runs (run_id, profile, role, category, risk, score, effective_level, started_at, status, total_attempts) VALUES ('m1-ok', 'Adaptive', 'develop', 'coding', 0, 2, 2, '2026-12-19T10:00:00Z', 'verified', 1)").run()
      db.prepare("INSERT INTO attempts (run_id, attempt, stage, planned_model, planned_effort, observed_model, observed_effort, outcome, reported_cost, confidence) VALUES ('m1-ok', 1, 'initial', 'm1', 'medium', 'm1', 'medium', 'autonomous', 1, 'verified')").run()
      db.prepare("INSERT INTO runs (run_id, profile, role, category, risk, score, effective_level, started_at, status, total_attempts) VALUES ('m1-fail', 'Adaptive', 'develop', 'coding', 0, 2, 2, '2026-12-19T10:01:00Z', 'failed', 1)").run()
      db.prepare("INSERT INTO attempts (run_id, attempt, stage, planned_model, planned_effort, observed_model, observed_effort, outcome, reported_cost, confidence) VALUES ('m1-fail', 1, 'initial', 'm1', 'medium', 'm1', 'medium', 'failed', 9, 'verified')").run()
      db.prepare("INSERT INTO runs (run_id, profile, role, category, risk, score, effective_level, started_at, status, total_attempts) VALUES ('m2-ok', 'Adaptive', 'develop', 'coding', 0, 2, 2, '2026-12-19T10:02:00Z', 'verified', 1)").run()
      db.prepare("INSERT INTO attempts (run_id, attempt, stage, planned_model, planned_effort, observed_model, observed_effort, outcome, reported_cost, confidence) VALUES ('m2-ok', 1, 'initial', 'm2', 'medium', 'm2', 'medium', 'autonomous', 2, 'verified')").run()

      const sim = simulateRecommendationReadOnly(db, {
        id: 't-rev404', kind: 'efficiency_candidate', category: 'coding', role: 'develop', score: 2, risk: 0, scope: 'global',
        proposedPatch: { replaces: { model: 'm1', effort: 'medium' }, preferredModel: 'm2', preferredEffort: 'medium' },
      })
      assert.equal(sim.current.meanSuccessfulCost, 1)
      assert.equal(sim.current.expectedCost, 10)
      assert.equal(sim.proposed.expectedCost, 2)
      assert.equal(sim.estimatedSavingsPct, 80)
    } finally { db.close() }
  } finally { env.cleanup() }
})

test('REV4-05: conflitto cross-source con stesso response_id ma campi incompatibili resta attivo e marcato conflict', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    fs.writeFileSync(join(sessDir, 'rev4-05.jsonl'), [
      JSON.stringify({ timestamp: '2026-12-19T11:00:00Z', type: 'session_meta', payload: { id: 'rev405-chat', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: '2026-12-19T11:00:02Z', type: 'token_usage_record', payload: { response_id: 'resp1', model: 'gpt-6.3-astra', usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 } } }),
    ].join('\n') + '\n', 'utf8')
    fs.mkdirSync(paths.routerDir, { recursive: true })
    fs.writeFileSync(join(paths.routerDir, 'usage-events.jsonl'), JSON.stringify({
      at: '2026-12-19T11:00:03Z', requestId: 'resp1', provider: 'other-prov', model: 'other-model', status: 200, inputTokens: 10, outputTokens: 90, totalTokens: 100,
    }) + '\n', 'utf8')
    saveSettings({ enabled: true, sources: { orchestrator: false, codexNative: true, codexRouter: true } }, env.codexHome)
    await runFullSync(env.codexHome, [env.projectA])

    const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      const rRow = db.prepare("SELECT attribution_status FROM usage WHERE source = 'codex-router'").get()
      assert.equal(rRow.attribution_status, 'conflict')
      const ov = getOverview(db, parseFilters({}), buildCostContext(db, env.codexHome))
      assert.equal(ov.kpis.modelCalls, 2)
      assert.equal(ov.kpis.totalTokens, 200)
    } finally { db.close() }
  } finally { env.cleanup() }
})

test('REV4-06: propagazione valuta in tutte le viste API e rimozione fmtUsd da web/app.js', async () => {
  const appPath = fileURLToPath(new URL('./plugins/codex-orchestrator/analytics/web/app.js', import.meta.url))
  const code = fs.readFileSync(appPath, 'utf8')
  assert.equal(code.includes('fmtUsd('), false, 'web/app.js non deve più invocare fmtUsd')

  const env = makeTempEnv()
  try {
    savePricingConfig({
      currency: 'EUR',
      versions: [{ provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 1, cache_per_m: 0.25, output_per_m: 4, valid_from: '2026-01-01T00:00:00Z' }],
    }, env.codexHome)
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      const ctx = buildCostContext(db, env.codexHome)
      assert.equal(getChats(db, parseFilters({}), ctx).currency, 'EUR')
      assert.equal(getProjects(db, parseFilters({}), ctx).currency, 'EUR')
      assert.equal(getModels(db, parseFilters({}), ctx).currency, 'EUR')
    } finally { db.close() }
  } finally { env.cleanup() }
})

test('REV4-07: filtro categoria preserva esattamente la supervisione dello stesso run', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })
    const r = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'chat-cat-sup',
    })
    runCli(['event', r.run, String(r.rev), 'verified'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'chat-cat-sup',
    })

    const oldIso = new Date(Date.now() - 86400 * 1000).toISOString()
    const nowIso = new Date().toISOString()
    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    fs.writeFileSync(join(sessDir, 'rev4-07.jsonl'), [
      JSON.stringify({ timestamp: oldIso, type: 'session_meta', payload: { id: 'chat-cat-sup', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: oldIso, type: 'token_usage_record', payload: { response_id: 'pre-cat', model: 'gpt-6.3-astra', usage: { input_tokens: 100, output_tokens: 50, total_tokens: 150 } } }),
      JSON.stringify({ timestamp: nowIso, type: 'token_usage_record', payload: { response_id: 'in-cat', model: 'gpt-6.3-astra', usage: { input_tokens: 40, output_tokens: 20, total_tokens: 60 } } }),
    ].join('\n') + '\n', 'utf8')

    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    await runFullSync(env.codexHome, [env.projectA])

    const allRes = runCli(['analytics', 'savings', '--mode=per_verified_task'], { cwd: env.projectA, codexHome: env.codexHome })
    const catRes = runCli(['analytics', 'savings', '--mode=per_verified_task', '--category', 'coding'], { cwd: env.projectA, codexHome: env.codexHome })
    assert.equal(allRes.taskContext.supervisorTokens, 60)
    assert.equal(catRes.taskContext.supervisorTokens, 60)
  } finally { env.cleanup() }
})

test('REV4-08: benchmark O(N) riconciliazione su 2000 request e 2000 turn_delta', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      db.exec('BEGIN IMMEDIATE;')
      const ins = db.prepare(`
        INSERT INTO usage (id, source, granularity, thread_id, turn_id, at, input_tokens, output_tokens, total_tokens, attribution_status, dedup_key)
        VALUES (?, 'codex-native', ?, ?, ?, ?, 80, 20, 100, 'thread', ?)
      `)
      for (let i = 0; i < 2000; i++) {
        const tid = `t-${i % 100}`
        const turn = `turn-${Math.floor(i / 100)}`
        const at = '2026-12-19T12:00:00.000Z'
        ins.run(`req-${i}`, 'request', tid, turn, at, `dk-req-${i}`)
        ins.run(`td-${i}`, 'turn_delta', tid, turn, at, `dk-td-${i}`)
      }
      db.exec('COMMIT;')

      const t0 = Date.now()
      reconcileLinks(db)
      reconcileLinks(db)
      const elapsed = Date.now() - t0
      assert.ok(elapsed < 2000, `Riconciliazione troppo lenta: ${elapsed}ms`)
      const active = db.prepare("SELECT count(*) as c FROM usage WHERE attribution_status != 'superseded'").get().c
      assert.equal(active, 2000)
    } finally { db.close() }
  } finally { env.cleanup() }
})

// ==================== REV5 — Test-first regression suite ====================

test('REV5-01/02: coerenza token tra Overview, Chats e ChatDetail (worker aggregati, zero superseded)', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })
    const r = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'rev5-sup-chat',
    })
    runCli(['event', r.run, String(r.rev), 'verified', '--worker-thread=rev5-wk-chat'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'rev5-sup-chat',
    })

    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    const t1 = '2026-12-19T12:00:00.000Z'
    const t2 = '2026-12-19T12:00:02.000Z'
    fs.writeFileSync(join(sessDir, 'rev5-wk.jsonl'), [
      JSON.stringify({ timestamp: t1, type: 'session_meta', payload: { id: 'rev5-wk-chat', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: t1, type: 'turn_context', payload: { turn_id: 'turn-1', model: 'gpt-6.2-sol', effort: 'medium', cwd: env.projectA } }),
      JSON.stringify({ timestamp: t1, type: 'token_usage_record', payload: { response_id: 'r1', turn_id: 'turn-1', model: 'gpt-6.2-sol', usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 } } }),
      JSON.stringify({ timestamp: t1, type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 }, last_token_usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 } } } }),
      JSON.stringify({ timestamp: t2, type: 'token_usage_record', payload: { response_id: 'r2', turn_id: 'turn-1', model: 'gpt-6.2-sol', usage: { input_tokens: 60, output_tokens: 40, total_tokens: 100 } } }),
    ].join('\n') + '\n', 'utf8')

    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    await runFullSync(env.codexHome, [env.projectA])

    const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      const costCtx = buildCostContext(db, env.codexHome)
      const filters = parseFilters({})
      const overview = getOverview(db, filters, costCtx)
      const chats = getChats(db, filters, costCtx)
      const rootThreadId = `thread:${hashRawId('rev5-sup-chat').slice(0, 24)}`
      const chatRow = chats.items.find(c => c.id === rootThreadId)
      const detail = getChatDetail(db, rootThreadId, costCtx)

      assert.equal(overview.kpis.totalTokens, 200, 'Overview deve riportare 200 token')
      assert.ok(chatRow, 'Chat principale presente in getChats()')
      assert.equal(chatRow.tokens, 200, 'getChats() deve includere i token del worker')
      assert.equal(chatRow.workerTokens, 200, 'getChats() deve esporre workerTokens')
      assert.equal(chatRow.supervisorTokens, 0, 'getChats() deve esporre supervisorTokens')
      assert.ok(detail, 'Dettaglio chat disponibile')
      assert.equal(detail.supervisorTotals.tokens, 0)
      assert.equal(detail.workerTotals.tokens, 200, 'getChatDetail() non deve includere i record superseded')
      assert.equal(detail.workerTotals.calls, 2, 'getChatDetail() deve contare 2 chiamate attive, non 3')
      assert.equal(detail.totals.tokens, 200)
    } finally { db.close() }
  } finally { env.cleanup() }
})

test('REV5-03: contatori cumulativi Codex durante esclusione e riattivazione progetto', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    const projHash = sha256Hex(env.projectA)
    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    const logPath = join(sessDir, 'rev5-cumul.jsonl')

    // Fase 1: progetto attivo, 200 token
    fs.writeFileSync(logPath, [
      JSON.stringify({ timestamp: '2026-12-19T10:00:00.000Z', type: 'session_meta', payload: { id: 'rev5-cum-1', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: '2026-12-19T10:00:05.000Z', type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 150, output_tokens: 50, total_tokens: 200 }, last_token_usage: { input_tokens: 150, output_tokens: 50, total_tokens: 200 } } } }),
    ].join('\n') + '\n', 'utf8')
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false }, excludedProjects: [] }, env.codexHome)
    await runFullSync(env.codexHome, [env.projectA])

    // Fase 2: progetto escluso, +300 token (cumulativo 500) + sync intermedia
    saveSettings({ excludedProjects: [projHash] }, env.codexHome)
    fs.appendFileSync(logPath, JSON.stringify({
      timestamp: new Date(Date.now() + 10).toISOString(),
      type: 'event_msg',
      payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 350, output_tokens: 150, total_tokens: 500 }, last_token_usage: { input_tokens: 200, output_tokens: 100, total_tokens: 300 } } },
    }) + '\n', 'utf8')
    await runFullSync(env.codexHome, [env.projectA])

    // Fase 3: progetto riattivato, +50 token (cumulativo 550) SENZA last_token_usage
    saveSettings({ excludedProjects: [] }, env.codexHome)
    fs.appendFileSync(logPath, JSON.stringify({
      timestamp: new Date(Date.now() + 50).toISOString(),
      type: 'event_msg',
      payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 390, output_tokens: 160, total_tokens: 550 } } },
    }) + '\n', 'utf8')
    await runFullSync(env.codexHome, [env.projectA])

    const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      const rows = db.prepare("SELECT total_tokens, input_tokens, output_tokens FROM usage WHERE source = 'codex-native' ORDER BY at ASC").all()
      const total = rows.reduce((a, r) => a + r.total_tokens, 0)
      assert.equal(total, 250, `Totale atteso 250 (200+50), ottenuto ${total}: ${JSON.stringify(rows)}`)
      assert.equal(rows[rows.length - 1].total_tokens, 50, 'La riga post-riattivazione deve valere 50, non 350')
    } finally { db.close() }

    // Caso B: esclusione + riattivazione con reset del contatore e senza sync intermedia
    const logPathB = join(sessDir, 'rev5-cumul-b.jsonl')
    fs.writeFileSync(logPathB, [
      JSON.stringify({ timestamp: '2026-12-19T11:00:00.000Z', type: 'session_meta', payload: { id: 'rev5-cum-b', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: '2026-12-19T11:00:05.000Z', type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 } } } }),
    ].join('\n') + '\n', 'utf8')
    await runFullSync(env.codexHome, [env.projectA])

    saveSettings({ excludedProjects: [projHash] }, env.codexHome)
    const exclTs = new Date().toISOString()
    await new Promise(r => setTimeout(r, 20))
    saveSettings({ excludedProjects: [] }, env.codexHome)
    const reactTs = new Date(Date.now() + 20).toISOString()

    fs.appendFileSync(logPathB, [
      JSON.stringify({ timestamp: exclTs, type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 280, output_tokens: 120, total_tokens: 400 } } } }),
      JSON.stringify({ timestamp: reactTs, type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 310, output_tokens: 130, total_tokens: 440 }, last_token_usage: { input_tokens: 30, output_tokens: 10, total_tokens: 40 } } } }),
    ].join('\n') + '\n', 'utf8')
    await runFullSync(env.codexHome, [env.projectA])

    const dbB = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      const tidB = `thread:${hashRawId('rev5-cum-b').slice(0, 24)}`
      const rowsB = dbB.prepare("SELECT total_tokens FROM usage WHERE thread_id = ? ORDER BY at ASC").all(tidB)
      const totalB = rowsB.reduce((a, r) => a + r.total_tokens, 0)
      assert.equal(totalB, 140, `Caso B atteso 140 (100+40), ottenuto ${totalB}: ${JSON.stringify(rowsB)}`)
    } finally { dbB.close() }
  } finally { env.cleanup() }
})

test('REV5-04: riutilizzo worker indipendente dall\'ordine di sincronizzazione (incrementale vs completa)', async () => {
  const runExperiment = async (incremental) => {
    const env = makeTempEnv()
    try {
      const paths = resolveAnalyticsPaths(env.codexHome)
      runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })
      saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)

      const sessDir = join(paths.sessionsDir, '2026', '12')
      fs.mkdirSync(sessDir, { recursive: true })
      const logPath = join(sessDir, 'reused-wk.jsonl')
      fs.writeFileSync(logPath, [
        JSON.stringify({ timestamp: '2026-12-19T12:00:00.000Z', type: 'session_meta', payload: { id: 'reused-wk-1', cwd: env.projectA, model_provider: 'openai' } }),
        JSON.stringify({ timestamp: '2026-12-19T12:00:05.000Z', type: 'token_usage_record', payload: { response_id: 'rw-1', model: 'gpt-6.2-sol', usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 } } }),
      ].join('\n') + '\n', 'utf8')

      const r1 = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'sup-rw' })
      runCli(['event', r1.run, String(r1.rev), 'verified', '--worker-thread=reused-wk-1'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'sup-rw' })

      if (incremental) await runFullSync(env.codexHome, [env.projectA])

      fs.appendFileSync(logPath, JSON.stringify({
        timestamp: '2026-12-19T12:00:06.000Z',
        type: 'token_usage_record',
        payload: { response_id: 'rw-2', model: 'gpt-6.3-astra', usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 } },
      }) + '\n', 'utf8')
      const r2 = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'sup-rw' })
      runCli(['event', r2.run, String(r2.rev), 'verified', '--worker-thread=reused-wk-1'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'sup-rw' })

      await runFullSync(env.codexHome, [env.projectA])

      const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
      try {
        const costCtx = buildCostContext(db, env.codexHome)
        const costs = getCostsView(db, parseFilters({ mode: 'per_verified_task' }), costCtx)
        const att = db.prepare('SELECT observed_model, confidence FROM attempts ORDER BY run_id, attempt').all()
        return {
          workerTokens: costs.taskContext.workerTokens,
          unrelatedTokens: costs.taskContext.unrelatedTokens,
          coverage: costs.taskContext.attributionCoveragePct,
          attempts: att,
        }
      } finally { db.close() }
    } finally { env.cleanup() }
  }

  const inc = await runExperiment(true)
  const full = await runExperiment(false)
  assert.deepEqual(inc, full, `Incrementale e completa devono produrre attribuzione identica: inc=${JSON.stringify(inc)} full=${JSON.stringify(full)}`)
  assert.equal(inc.workerTokens, 0, 'Worker riutilizzato senza disambiguazione deve risultare ambiguo')
  assert.equal(inc.unrelatedTokens, 200)
  assert.ok(inc.attempts.every(a => a.observed_model === null), 'observed_model deve essere azzerato se l\'attribuzione diventa ambigua')
})

test('REV5-05: benchmark O(N) peggior caso con 4000 request e 4000 turn_delta identici nello stesso turno', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      db.exec('BEGIN IMMEDIATE;')
      const ins = db.prepare(`
        INSERT INTO usage (id, source, granularity, thread_id, turn_id, at, input_tokens, output_tokens, total_tokens, attribution_status, dedup_key)
        VALUES (?, 'codex-native', ?, 'same-thread', 'same-turn', '2026-12-19T12:00:00.000Z', 80, 20, 100, 'thread', ?)
      `)
      for (let i = 0; i < 4000; i++) {
        ins.run(`req-same-${i}`, 'request', `dk-rs-${i}`)
        ins.run(`td-same-${i}`, 'turn_delta', `dk-ts-${i}`)
      }
      // 10 turn_delta legittimi extra che NON devono essere eliminati
      for (let i = 0; i < 10; i++) {
        ins.run(`td-extra-${i}`, 'turn_delta', `dk-te-${i}`)
      }
      db.exec('COMMIT;')

      const t0 = Date.now()
      reconcileLinks(db)
      const elapsed = Date.now() - t0
      assert.ok(elapsed < 500, `Riconciliazione caso peggiore troppo lenta: ${elapsed}ms (atteso < 500ms)`)
      const active = db.prepare("SELECT count(*) as c FROM usage WHERE attribution_status != 'superseded'").get().c
      const superseded = db.prepare("SELECT count(*) as c FROM usage WHERE attribution_status = 'superseded'").get().c
      assert.equal(superseded, 4000)
      assert.equal(active, 4010)
    } finally { db.close() }
  } finally { env.cleanup() }
})

test('REV5-06: propagazione valuta effettiva EUR/USD/MIXED in tutte le viste con listino globale USD', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    savePricingConfig({
      currency: 'USD',
      versions: [
        { provider: 'prov-eur', model: 'model-eur', currency: 'EUR', input_per_m: 1.0, output_per_m: 2.0 },
        { provider: 'openai', model: 'model-usd', currency: 'USD', input_per_m: 2.0, output_per_m: 4.0 },
      ],
    }, env.codexHome)

    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      const p1Id = `proj:${sha256Hex(env.projectA).slice(0, 16)}`
      const p2Id = `proj:${sha256Hex(env.projectB).slice(0, 16)}`
      const insProj = db.prepare("INSERT INTO projects (id, pseudonym, root_hash, display_name, kind, included, created_at, updated_at) VALUES (?, ?, ?, ?, 'folder', 1, '2026-12-19T10:00:00Z', '2026-12-19T10:00:00Z')")
      insProj.run(p1Id, 'proj_eur', sha256Hex(env.projectA), 'Proj EUR')
      insProj.run(p2Id, 'proj_mix', sha256Hex(env.projectB), 'Proj MIX')
      db.prepare("INSERT INTO threads (id, pseudonym, project_id, source, started_at, updated_at) VALUES ('t-eur', 'Chat EUR', ?, 'codex-native', '2026-12-19T10:00:00Z', '2026-12-19T10:00:00Z')").run(p1Id)
      db.prepare("INSERT INTO threads (id, pseudonym, project_id, source, started_at, updated_at) VALUES ('t-mix', 'Chat MIX', ?, 'codex-native', '2026-12-19T10:00:00Z', '2026-12-19T10:00:00Z')").run(p2Id)

      const ins = db.prepare(`
        INSERT INTO usage (id, source, granularity, project_id, thread_id, at, provider, model, input_tokens, output_tokens, total_tokens, attribution_status, dedup_key)
        VALUES (?, 'codex-native', 'request', ?, ?, '2026-12-19T10:01:00Z', ?, ?, 500000, 500000, 1000000, 'thread', ?)
      `)
      ins.run('u-eur-1', p1Id, 't-eur', 'prov-eur', 'model-eur', 'dk-eur-1')
      ins.run('u-mix-1', p2Id, 't-mix', 'prov-eur', 'model-eur', 'dk-mix-1')
      ins.run('u-mix-2', p2Id, 't-mix', 'openai', 'model-usd', 'dk-mix-2')

      const costCtx = buildCostContext(db, env.codexHome)
      const projects = getProjects(db, parseFilters({}), costCtx)
      const projEur = projects.items.find(p => p.id === p1Id)
      const projMix = projects.items.find(p => p.id === p2Id)
      assert.equal(projEur.currency, 'EUR', 'Progetto solo EUR deve mostrare EUR')
      assert.equal(projEur.apiEquivalent, 1.5)
      assert.equal(projMix.currency, 'MIXED', 'Progetto misto deve mostrare MIXED')
      assert.equal(projMix.apiEquivalent, null)
      assert.equal(projMix.byCurrency.EUR, 1.5)
      assert.equal(projMix.byCurrency.USD, 3.0)

      const chats = getChats(db, parseFilters({}), costCtx)
      const chatEur = chats.items.find(c => c.id === 't-eur')
      const chatMix = chats.items.find(c => c.id === 't-mix')
      assert.equal(chatEur.currency, 'EUR')
      assert.equal(chatMix.currency, 'MIXED')
      assert.equal(chatMix.apiEquivalent, null)

      const models = getModels(db, parseFilters({}), costCtx)
      const modEur = models.items.find(m => m.model === 'model-eur')
      const modUsd = models.items.find(m => m.model === 'model-usd')
      assert.equal(modEur.currency, 'EUR')
      assert.equal(modUsd.currency, 'USD')
      assert.equal(models.currency, 'MIXED')
    } finally { db.close() }
  } finally { env.cleanup() }
})

test('REV5-07: timeout sui run aperti/inattivi (stale) impedisce assorbimento indefinito dei token', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      const p1Id = `proj:${sha256Hex(env.projectA).slice(0, 16)}`
      const staleStart = new Date(Date.now() - 48 * 3600 * 1000).toISOString()
      const nowIso = new Date().toISOString()
      db.prepare("INSERT INTO projects (id, pseudonym, root_hash, display_name, kind, included, created_at, updated_at) VALUES (?, 'proj_stale', ?, 'Proj Stale', 'folder', 1, ?, ?)").run(p1Id, sha256Hex(env.projectA), staleStart, nowIso)
      db.prepare("INSERT INTO threads (id, pseudonym, project_id, source, started_at, updated_at, is_orchestrated) VALUES ('t-stale', 'Chat Stale', ?, 'codex-native', ?, ?, 1)").run(p1Id, staleStart, nowIso)
      db.prepare("INSERT INTO runs (run_id, project_id, thread_id, profile, role, category, status, started_at, updated_at, finished_at) VALUES ('run-stale', ?, 't-stale', 'Adaptive', 'develop', 'coding', 'active', ?, ?, NULL)").run(p1Id, staleStart, staleStart)
      db.prepare("INSERT INTO events (run_id, rev, attempt, event_type, at) VALUES ('run-stale', 1, 1, 'start', ?)").run(staleStart)
      db.prepare("INSERT INTO usage (id, source, granularity, project_id, thread_id, at, provider, model, input_tokens, output_tokens, total_tokens, attribution_status, dedup_key) VALUES ('u-after-stale', 'codex-native', 'request', ?, 't-stale', ?, 'openai', 'gpt-6.3-astra', 100, 50, 150, 'thread', 'dk-stale-after')").run(p1Id, nowIso)

      const costCtx = buildCostContext(db, env.codexHome)
      const orch = getOrchestration(db, parseFilters({}), costCtx)
      assert.equal(orch.supervisorVsWorker.supervisorTokens, 0, 'Consumi odierni non devono essere assorbiti da un run stale di 48h fa')
      assert.equal(orch.supervisorVsWorker.unrelatedTokens, 150)
      assert.equal(orch.staleRuns, 1, 'Il run aperto e inattivo deve essere contato in staleRuns')

      const detail = getChatDetail(db, 't-stale', costCtx)
      assert.equal(detail.tree[0].isStale, true)
    } finally { db.close() }
  } finally { env.cleanup() }
})

test('REV5-08: Golden Reference Dataset coerente tra singola sync, incrementale e 10 sync consecutive', async () => {
  const fixturePath = fileURLToPath(new URL('./fixtures/golden-analytics-dataset.json', import.meta.url))
  const golden = JSON.parse(fs.readFileSync(fixturePath, 'utf8'))

  const verifyGolden = (db, codexHome, alphaProjId, betaProjId) => {
    const costCtx = buildCostContext(db, codexHome)
    const overview = getOverview(db, parseFilters({}), costCtx)
    const chats = getChats(db, parseFilters({}), costCtx)
    const projects = getProjects(db, parseFilters({}), costCtx)
    const rootOrch = `thread:${hashRawId(golden.threads.chatOrch).slice(0, 24)}`
    const detailOrch = getChatDetail(db, rootOrch, costCtx)

    assert.equal(overview.kpis.totalTokens, golden.expected.totalActiveTokens)

    const pAlpha = projects.items.find(p => p.id === alphaProjId)
    const pBeta = projects.items.find(p => p.id === betaProjId)
    assert.equal(pAlpha.currency, golden.expected.alpha.currency)
    assert.equal(pAlpha.tokens, golden.expected.alpha.tokens)
    assert.equal(pBeta.currency, golden.expected.beta.currency)
    assert.equal(pBeta.mixedCurrencies, golden.expected.beta.mixedCurrencies)
    assert.equal(pBeta.tokens, golden.expected.beta.tokens)

    const chatOrch = chats.items.find(c => c.id === rootOrch)
    assert.equal(chatOrch.tokens, golden.expected.chatOrch.totalTokens)
    assert.equal(chatOrch.supervisorTokens, golden.expected.chatOrch.supervisorTokens)
    assert.equal(chatOrch.workerTokens, golden.expected.chatOrch.workerTokens)
    assert.equal(chatOrch.recoveryTokens, golden.expected.chatOrch.recoveryTokens)
    assert.equal(chatOrch.currency, golden.expected.chatOrch.currency)

    assert.equal(detailOrch.supervisorTotals.tokens, golden.expected.chatOrch.supervisorTokens)
    assert.equal(detailOrch.workerTotals.tokens, golden.expected.chatOrch.workerTokens)
    assert.equal(detailOrch.totals.tokens, golden.expected.chatOrch.totalTokens)
    assert.equal(detailOrch.workerTotals.calls, golden.expected.chatOrch.workerCalls)

    const rootStale = `thread:${hashRawId(golden.threads.chatStale).slice(0, 24)}`
    const staleDetail = getChatDetail(db, rootStale, costCtx)
    assert.equal(staleDetail.tree[0].isStale, true)

    const conflicts = db.prepare("SELECT count(*) as c FROM usage WHERE attribution_status = 'conflict'").get().c
    assert.equal(conflicts, golden.expected.codexRouter.conflictCount)
  }

  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    savePricingConfig(golden.pricing, env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: true } }, env.codexHome)

    // Crea i run dell'orchestratore
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })
    const rMain = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: golden.threads.chatOrch })
    runCli(['event', rMain.run, String(rMain.rev), 'failed', '--turn=gt-1', '--worker-thread=' + golden.threads.workerMain], { cwd: env.projectA, codexHome: env.codexHome, threadId: golden.threads.chatOrch })
    const rMainState = JSON.parse(fs.readFileSync(join(env.projectA, '.orchestrator', 'runs', `${rMain.run}.json`), 'utf8'))
    runCli(['event', rMain.run, String(rMainState.rev), 'verified', '--turn=gt-2', '--worker-thread=' + golden.threads.workerMain], { cwd: env.projectA, codexHome: env.codexHome, threadId: golden.threads.chatOrch })

    // Run riutilizzato in beta
    const rReused1 = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectB, codexHome: env.codexHome, threadId: 'golden-sup-beta' })
    runCli(['event', rReused1.run, String(rReused1.rev), 'verified', '--worker-thread=' + golden.threads.workerReused], { cwd: env.projectB, codexHome: env.codexHome, threadId: 'golden-sup-beta' })
    const rReused2 = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectB, codexHome: env.codexHome, threadId: 'golden-sup-beta' })
    runCli(['event', rReused2.run, String(rReused2.rev), 'verified', '--worker-thread=' + golden.threads.workerReused], { cwd: env.projectB, codexHome: env.codexHome, threadId: 'golden-sup-beta' })

    // Run stale in beta
    const rStale = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectB, codexHome: env.codexHome, threadId: golden.threads.chatStale })
    const staleFile = join(env.projectB, '.orchestrator', 'runs', `${rStale.run}.json`)
    const staleObj = JSON.parse(fs.readFileSync(staleFile, 'utf8'))
    staleObj.createdAt = golden.timestamps.staleStart
    staleObj.startedAt = golden.timestamps.staleStart
    staleObj.updatedAt = golden.timestamps.staleStart
    fs.writeFileSync(staleFile, JSON.stringify(staleObj, null, 2), 'utf8')
    const staleEvFile = join(env.projectB, '.orchestrator', 'runs', `${rStale.run}.events.jsonl`)
    if (fs.existsSync(staleEvFile)) {
      const evLines = fs.readFileSync(staleEvFile, 'utf8').trim().split('\n').filter(Boolean).map(l => {
        const o = JSON.parse(l)
        o.at = golden.timestamps.staleStart
        return JSON.stringify(o)
      })
      fs.writeFileSync(staleEvFile, evLines.join('\n') + '\n', 'utf8')
    }

    // Sessioni Codex sintetiche
    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    fs.writeFileSync(join(sessDir, 'golden-alpha.jsonl'), [
      JSON.stringify({ timestamp: golden.timestamps.activeStart, type: 'session_meta', payload: { id: golden.threads.chatOrch, cwd: env.projectA, model_provider: 'provider-eur' } }),
      JSON.stringify({ timestamp: golden.timestamps.activeStart, type: 'token_usage_record', payload: { response_id: 'g-sup-1', model: 'alpha-eur', usage: { input_tokens: 30, output_tokens: 20, total_tokens: 50 } } }),
    ].join('\n') + '\n', 'utf8')
    fs.writeFileSync(join(sessDir, 'golden-worker.jsonl'), [
      JSON.stringify({ timestamp: golden.timestamps.activeStart, type: 'session_meta', payload: { id: golden.threads.workerMain, cwd: env.projectA, model_provider: 'provider-eur' } }),
      JSON.stringify({ timestamp: golden.timestamps.activeStart, type: 'turn_context', payload: { turn_id: 'gt-1', model: 'alpha-eur', cwd: env.projectA } }),
      JSON.stringify({ timestamp: golden.timestamps.activeStart, type: 'token_usage_record', payload: { response_id: 'g-wk-1', turn_id: 'gt-1', model: 'alpha-eur', usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 } } }),
      JSON.stringify({ timestamp: golden.timestamps.activeStart, type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 }, last_token_usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 } } } }),
      JSON.stringify({ timestamp: golden.timestamps.activeEnd, type: 'token_usage_record', payload: { response_id: 'g-wk-2', turn_id: 'gt-2', model: 'alpha-eur', usage: { input_tokens: 60, output_tokens: 40, total_tokens: 100 } } }),
    ].join('\n') + '\n', 'utf8')
    fs.writeFileSync(join(sessDir, 'golden-beta.jsonl'), [
      JSON.stringify({ timestamp: golden.timestamps.activeStart, type: 'session_meta', payload: { id: golden.threads.workerReused, cwd: env.projectB, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: golden.timestamps.activeStart, type: 'token_usage_record', payload: { response_id: 'g-rw-1', model: 'beta-usd', usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 } } }),
      JSON.stringify({ timestamp: golden.timestamps.activeEnd, type: 'token_usage_record', payload: { response_id: 'g-rw-2', model: 'beta-usd', usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 } } }),
    ].join('\n') + '\n', 'utf8')
    fs.writeFileSync(join(sessDir, 'golden-stale.jsonl'), [
      JSON.stringify({ timestamp: golden.timestamps.todayOrdinary, type: 'session_meta', payload: { id: golden.threads.chatStale, cwd: env.projectB, model_provider: 'provider-eur' } }),
      JSON.stringify({ timestamp: golden.timestamps.todayOrdinary, type: 'token_usage_record', payload: { response_id: 'g-stale-ord', model: 'alpha-eur', usage: { input_tokens: 80, output_tokens: 40, total_tokens: 120 } } }),
    ].join('\n') + '\n', 'utf8')
    fs.writeFileSync(join(sessDir, 'golden-stand.jsonl'), [
      JSON.stringify({ timestamp: golden.timestamps.activeStart, type: 'session_meta', payload: { id: golden.threads.chatStandalone, cwd: env.projectB, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: golden.timestamps.activeStart, type: 'token_usage_record', payload: { response_id: 'g-stand-1', model: 'beta-usd', usage: { input_tokens: 100, output_tokens: 70, total_tokens: 170 } } }),
    ].join('\n') + '\n', 'utf8')

    // Codex Router: 1 duplicato esatto di g-stand-1 + 1 conflitto sullo stesso response_id con provider/split diversi
    fs.mkdirSync(paths.routerDir, { recursive: true })
    fs.writeFileSync(join(paths.routerDir, 'usage-events.jsonl'), [
      JSON.stringify({ requestId: 'g-stand-1', at: golden.timestamps.activeStart, provider: 'openai', model: 'beta-usd', inputTokens: 100, outputTokens: 70, totalTokens: 170 }),
      JSON.stringify({ requestId: 'g-sup-1', at: golden.timestamps.activeStart, provider: 'other-prov', model: 'beta-usd', inputTokens: 10, outputTokens: 90, totalTokens: 100 }),
    ].join('\n') + '\n', 'utf8')

    await runFullSync(env.codexHome, [env.projectA, env.projectB])
    const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      const pA = db.prepare('SELECT id FROM projects WHERE root_hash = ?').get(sha256Hex(env.projectA)).id
      const pB = db.prepare('SELECT id FROM projects WHERE root_hash = ?').get(sha256Hex(env.projectB)).id
      verifyGolden(db, env.codexHome, pA, pB)
    } finally { db.close() }

    // 10 sync consecutive idempotenti
    for (let i = 0; i < 10; i++) {
      await runFullSync(env.codexHome, [env.projectA, env.projectB])
    }
    const db10 = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      const pA = db10.prepare('SELECT id FROM projects WHERE root_hash = ?').get(sha256Hex(env.projectA)).id
      const pB = db10.prepare('SELECT id FROM projects WHERE root_hash = ?').get(sha256Hex(env.projectB)).id
      verifyGolden(db10, env.codexHome, pA, pB)
    } finally { db10.close() }
  } finally { env.cleanup() }
})

// ==================== REV6 — Test-first regression suite ====================

test('REV6-01: getModels() unifica tentativi, consumi e costo per successo sulla stessa riga (0,0028 EUR)', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    savePricingConfig({
      currency: 'EUR',
      versions: [
        { provider: 'openai', model: 'gpt-6.3-astra', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0 },
      ],
    }, env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)

    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })
    const r = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'rev6-01-sup',
    })
    runCli(['event', r.run, String(r.rev), 'verified', '--worker-thread=rev6-01-wk'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'rev6-01-sup',
    })

    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    const nowIso = new Date().toISOString()
    fs.writeFileSync(join(sessDir, 'rev6-01.jsonl'), [
      JSON.stringify({ timestamp: nowIso, type: 'session_meta', payload: { id: 'rev6-01-wk', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: nowIso, type: 'token_usage_record', payload: { response_id: 'r6-1', model: 'gpt-6.3-astra', effort: 'medium', usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 } } }),
      JSON.stringify({ timestamp: nowIso, type: 'token_usage_record', payload: { response_id: 'r6-2', model: 'gpt-6.3-astra', effort: 'medium', usage: { input_tokens: 60, output_tokens: 40, total_tokens: 100 } } }),
    ].join('\n') + '\n', 'utf8')

    await runFullSync(env.codexHome, [env.projectA])
    const cliModels = runCli(['analytics', 'models'], { cwd: env.projectA, codexHome: env.codexHome })

    const initRow = cliModels.items.find(m => m.model === 'gpt-6.3-astra' && m.stage === 'initial')
    const usageRow = cliModels.items.find(m => m.model === 'gpt-6.3-astra' && m.stage === 'usage')
    assert.equal(usageRow, undefined, 'Non deve esistere una riga separata stage=usage')
    assert.ok(initRow, 'Deve esistere la riga stage=initial per gpt-6.3-astra')
    assert.equal(initRow.attempts, 1)
    assert.equal(initRow.autonomous, 1)
    assert.equal(initRow.tokens, 200)
    assert.equal(initRow.usageCalls, 2)
    assert.equal(initRow.currency, 'EUR')
    assert.equal(initRow.apiEquivalent, 0.0028)
    assert.equal(initRow.costPerSuccess, 0.0028)
    assert.equal(initRow.costPerAttemptSuccess, 0.0028)
    assert.equal(initRow.strategyCostPerVerifiedTask, 0.0028)
    assert.ok(Array.isArray(cliModels.summaryByModel), 'Deve esporre summaryByModel con stage=all')
    const allRow = cliModels.summaryByModel.find(m => m.model === 'gpt-6.3-astra' && m.stage === 'all')
    assert.ok(allRow)
    assert.equal(allRow.tokens, 200)
    assert.equal(allRow.costPerSuccess, 0.0028)
  } finally { env.cleanup() }
})

test('REV6-02: isolamento completo dei feedback per progetto, periodo, categoria e fase', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)

    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })
    const r = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'rev6-02-sup',
    })
    const runSnap = JSON.parse(fs.readFileSync(join(env.projectA, '.orchestrator', 'runs', `${r.run}.json`), 'utf8'))
    const chosenModel = runSnap.routes[0].model
    const chosenEffort = runSnap.routes[0].effort
    runCli(['event', r.run, String(r.rev), 'verified', '--worker-thread=rev6-02-wk'], {
      cwd: env.projectA, codexHome: env.codexHome, threadId: 'rev6-02-sup',
    })
    await runFullSync(env.codexHome, [env.projectA])

    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      const pA = db.prepare('SELECT id FROM projects WHERE root_hash = ?').get(sha256Hex(env.projectA)).id
      const pB = `proj:${sha256Hex(env.projectB).slice(0, 16)}`
      const nowIso = new Date().toISOString()
      db.prepare("INSERT INTO projects (id, pseudonym, root_hash, display_name, kind, included, created_at, updated_at) VALUES (?, 'proj_b_fb', ?, 'Proj B', 'folder', 1, ?, ?)").run(pB, sha256Hex(env.projectB), nowIso, nowIso)
      const insFb = db.prepare('INSERT INTO feedback_summary (id, project_id, run_id, category, dimension, rating, source, weight, model, effort, role, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      // Feedback estraneo: progetto B, 2021, documentation
      insFb.run('fb-foreign', pB, null, 'documentation', 'overall', 1, 'direct', 1.0, chosenModel, chosenEffort, 'develop', '2021-01-01T00:00:00.000Z')
      // Feedback stessa repo ma categoria writing
      insFb.run('fb-writing', pA, null, 'writing', 'overall', 1, 'direct', 1.0, chosenModel, chosenEffort, 'develop', nowIso)
      // Feedback valido coding (esplicito + implicito)
      insFb.run('fb-valid-exp', pA, r.run, 'coding', 'overall', 5, 'direct', 1.0, chosenModel, chosenEffort, 'develop', nowIso)
      insFb.run('fb-valid-imp', pA, null, 'coding', 'overall', 4, 'implicit', 0.4, chosenModel, chosenEffort, 'develop', nowIso)
    } finally { db.close() }

    const resNoValid = runCli(['analytics', 'models', '--project', '--days', '7', '--category', 'documentation'], {
      cwd: env.projectA, codexHome: env.codexHome,
    })
    assert.ok(resNoValid.items.every(m => m.satisfactionSamples === 0), 'Nessun feedback estraneo su progetto A / ultimi 7gg / documentation')

    const resCoding = runCli(['analytics', 'models', '--project', '--days', '7', '--category', 'coding'], {
      cwd: env.projectA, codexHome: env.codexHome,
    })
    const initRow = resCoding.items.find(m => m.model === chosenModel && m.stage === 'initial')
    assert.ok(initRow, 'Riga initial presente')
    assert.equal(initRow.satisfactionSamples, 2, 'Solo i 2 feedback validi coding di progetto A')
    assert.equal(initRow.explicitSamples, 1)
    assert.equal(initRow.explicitSatisfaction, 5)
    assert.equal(initRow.implicitSamples, 1)
    assert.equal(initRow.implicitSatisfaction, 4)
    assert.equal(initRow.satisfaction, 4.71)
  } finally { env.cleanup() }
})

test('REV6-03: task eseguito durante esclusione progetto non entra né da locale né da storico globale', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    const projAHash = sha256Hex(fs.realpathSync(env.projectA))
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: false, codexRouter: false }, excludedProjects: [] }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    // 1. Task ammesso (develop / coding)
    const r1 = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r6-03-t1' })
    runCli(['event', r1.run, String(r1.rev), 'verified'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r6-03-t1' })
    await runFullSync(env.codexHome, [env.projectA])

    // 2. Esclusione progetto A + nuovo task (documentation) che scrive anche nello storico globale
    saveSettings({ excludedProjects: [projAHash] }, env.codexHome)
    await new Promise(res => setTimeout(res, 20))
    const r2 = runCli(['start', 'develop', 'simple', 'public', 'low', 'documentation'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r6-03-t2' })
    runCli(['event', r2.run, String(r2.rev), 'verified'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r6-03-t2' })
    await runFullSync(env.codexHome, [env.projectA])

    const during = runCli(['analytics', 'summary'], { cwd: env.projectA, codexHome: env.codexHome })
    assert.equal(during.kpis.taskUnitsTotal, 1, 'Durante esclusione il task escluso NON deve entrare nemmeno da storico globale')

    // 3. Riattivazione progetto A + sync: deve restare 1 solo task (nessun duplicato né rientro retroattivo)
    await new Promise(res => setTimeout(res, 20))
    saveSettings({ excludedProjects: [] }, env.codexHome)
    await runFullSync(env.codexHome, [env.projectA])

    const after = runCli(['analytics', 'summary'], { cwd: env.projectA, codexHome: env.codexHome })
    assert.equal(after.kpis.taskUnitsTotal, 1, `Atteso 1 task totale dopo riattivazione, ottenuto ${after.kpis.taskUnitsTotal}`)
    assert.equal(after.kpis.taskUnitsCompleted, 1)
    assert.equal(after.kpis.evaluatedAttempts, 1)
  } finally { env.cleanup() }
})

test('REV6-04: campione globale già importato viene riconciliato e sostituito quando arriva l\'esecuzione locale', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: false, codexRouter: false } }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    const r1 = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r6-04-t1' })
    runCli(['event', r1.run, String(r1.rev), 'verified'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r6-04-t1' })

    // Sync 1: solo storico globale (simula che projectA non sia ancora registrato localmente)
    fs.rmSync(paths.projects, { force: true })
    await runFullSync(env.codexHome, [])
    const db1 = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    const gCount = db1.prepare("SELECT count(*) as c FROM attempts WHERE source_scope = 'global'").get().c
    db1.close()
    assert.ok(gCount >= 1, 'Sync globale deve aver importato il campione sintetico')

    // Sync 2: ora arriva anche il progetto locale projectA
    await runFullSync(env.codexHome, [env.projectA])
    const db2 = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      const runs = db2.prepare('SELECT run_id, profile FROM runs').all()
      const atts = db2.prepare('SELECT run_id, source_scope FROM attempts').all()
      assert.equal(runs.length, 1, `Deve esistere una sola esecuzione dopo riconciliazione locale, trovati: ${JSON.stringify(runs)}`)
      assert.equal(runs[0].run_id, r1.run)
      assert.equal(atts.length, 1)
      assert.equal(atts[0].source_scope, 'project')
    } finally { db2.close() }
  } finally { env.cleanup() }
})

test('REV6-05: getChatDetail() e /api/chats/:id rispettano il filtro temporale (200 a 30gg, 270 su tutto lo storico)', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)

    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      const nowIso = new Date().toISOString()
      const oldIso = new Date(Date.now() - 40 * 86400 * 1000).toISOString()
      const pA = `proj:${sha256Hex(env.projectA).slice(0, 16)}`
      db.prepare("INSERT INTO projects (id, pseudonym, root_hash, display_name, kind, included, created_at, updated_at) VALUES (?, 'proj_r605', ?, 'Proj R605', 'folder', 1, ?, ?)").run(pA, sha256Hex(env.projectA), oldIso, nowIso)
      db.prepare("INSERT INTO threads (id, pseudonym, project_id, source, started_at, updated_at, is_orchestrated) VALUES ('t-r605-sup', 'Chat R605', ?, 'codex-native', ?, ?, 1)").run(pA, oldIso, nowIso)
      db.prepare("INSERT INTO threads (id, pseudonym, project_id, parent_thread_id, root_thread_id, source, started_at, updated_at, is_orchestrated) VALUES ('t-r605-wk', 'Worker R605', ?, 't-r605-sup', 't-r605-sup', 'codex-native', ?, ?, 1)").run(pA, oldIso, nowIso)
      db.prepare("INSERT INTO runs (run_id, project_id, thread_id, profile, role, category, status, started_at, updated_at, finished_at) VALUES ('run-old', ?, 't-r605-sup', 'Adaptive', 'develop', 'coding', 'verified', ?, ?, ?)").run(pA, oldIso, oldIso, oldIso)
      db.prepare("INSERT INTO runs (run_id, project_id, thread_id, profile, role, category, status, started_at, updated_at, finished_at) VALUES ('run-new', ?, 't-r605-sup', 'Adaptive', 'develop', 'coding', 'verified', ?, ?, ?)").run(pA, nowIso, nowIso, nowIso)
      const insU = db.prepare("INSERT INTO usage (id, source, granularity, project_id, thread_id, run_id, attempt, at, provider, model, input_tokens, output_tokens, total_tokens, attribution_status, dedup_key) VALUES (?, 'codex-native', 'request', ?, 't-r605-wk', ?, 1, ?, 'openai', 'gpt-6.3-astra', ?, 0, ?, 'run', ?)")
      insU.run('u-r605-old', pA, 'run-old', oldIso, 70, 70, 'dk-r605-old')
      insU.run('u-r605-new', pA, 'run-new', nowIso, 200, 200, 'dk-r605-new')
    } finally { db.close() }

    const srv = await createDashboardServer({ codexHome: env.codexHome, port: 0 })
    try {
      const ov30 = await (await fetch(`${srv.url}/api/overview?days=30`)).json()
      const ch30 = await (await fetch(`${srv.url}/api/chats?days=30`)).json()
      const dt30 = await (await fetch(`${srv.url}/api/chats/t-r605-sup?days=30`)).json()
      assert.equal(ov30.kpis.totalTokens, 200)
      assert.equal(ch30.items.find(c => c.id === 't-r605-sup').tokens, 200)
      assert.equal(dt30.totals.tokens, 200, 'Dettaglio a 30 giorni deve riportare 200 token, non 270')
      assert.equal(dt30.workerTotals.tokens, 200)
      assert.equal(dt30.tree.length, 1, 'Dettaglio a 30 giorni deve mostrare solo la TU recente')

      const chAll = await (await fetch(`${srv.url}/api/chats`)).json()
      const dtAll = await (await fetch(`${srv.url}/api/chats/t-r605-sup`)).json()
      assert.equal(chAll.items.find(c => c.id === 't-r605-sup').tokens, 270)
      assert.equal(dtAll.totals.tokens, 270)
      assert.equal(dtAll.tree.length, 2)
    } finally { await srv.close() }
  } finally { env.cleanup() }
})

test('REV6-06: Overview distingue conversazioni principali e thread dei subagenti (1 chat, 5 worker)', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      const nowIso = new Date().toISOString()
      const pA = `proj:${sha256Hex(env.projectA).slice(0, 16)}`
      db.prepare("INSERT INTO projects (id, pseudonym, root_hash, display_name, kind, included, created_at, updated_at) VALUES (?, 'proj_r606', ?, 'Proj R606', 'folder', 1, ?, ?)").run(pA, sha256Hex(env.projectA), nowIso, nowIso)
      db.prepare("INSERT INTO threads (id, pseudonym, project_id, source, started_at, updated_at, is_orchestrated) VALUES ('t-main', 'Main', ?, 'codex-native', ?, ?, 1)").run(pA, nowIso, nowIso)
      for (let i = 1; i <= 5; i++) {
        db.prepare("INSERT INTO threads (id, pseudonym, project_id, parent_thread_id, root_thread_id, source, started_at, updated_at, is_orchestrated) VALUES (?, ?, ?, 't-main', 't-main', 'codex-native', ?, ?, 1)").run(`t-wk-${i}`, `Wk ${i}`, pA, nowIso, nowIso)
        db.prepare("INSERT INTO usage (id, source, granularity, project_id, thread_id, at, provider, model, input_tokens, output_tokens, total_tokens, attribution_status, dedup_key) VALUES (?, 'codex-native', 'request', ?, ?, ?, 'openai', 'gpt-6-luna', 10, 10, 20, 'thread', ?)").run(`u-wk-${i}`, pA, `t-wk-${i}`, nowIso, `dk-wk-${i}`)
      }
      const costCtx = buildCostContext(db, env.codexHome)
      const ov = getOverview(db, parseFilters({}), costCtx)
      const chats = getChats(db, parseFilters({}), costCtx)
      assert.equal(ov.kpis.chatsObserved, 1, 'chatsObserved deve contare solo le conversazioni principali')
      assert.equal(ov.kpis.mainChatsObserved, 1)
      assert.equal(ov.kpis.subagentThreadsObserved, 5)
      assert.equal(ov.kpis.totalThreadsObserved, 6)
      assert.equal(chats.items.length, 1)
      assert.equal(chats.items[0].workerTokens, 100)
    } finally { db.close() }
  } finally { env.cleanup() }
})

test('REV6-07: worker condiviso tra due conversazioni principali produce gerarchia e viste identiche indipendentemente dall\'ordine di sync', async () => {
  const runCase = async (incremental) => {
    const env = makeTempEnv()
    try {
      const paths = resolveAnalyticsPaths(env.codexHome)
      saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
      runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

      const sessDir = join(paths.sessionsDir, '2026', '12')
      fs.mkdirSync(sessDir, { recursive: true })
      fs.writeFileSync(join(sessDir, 'shared-wk.jsonl'), [
        JSON.stringify({ timestamp: '2026-12-19T12:00:00.000Z', type: 'session_meta', payload: { id: 'shared-wk-x', cwd: env.projectA, model_provider: 'openai' } }),
        JSON.stringify({ timestamp: '2026-12-19T12:00:02.000Z', type: 'token_usage_record', payload: { response_id: 'sw-1', model: 'gpt-6.2-sol', usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 } } }),
      ].join('\n') + '\n', 'utf8')

      const rA = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'conv-parent-a' })
      runCli(['event', rA.run, String(rA.rev), 'verified', '--worker-thread=shared-wk-x'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'conv-parent-a' })
      if (incremental) await runFullSync(env.codexHome, [env.projectA])

      const rB = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'conv-parent-b' })
      runCli(['event', rB.run, String(rB.rev), 'verified', '--worker-thread=shared-wk-x'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'conv-parent-b' })
      await runFullSync(env.codexHome, [env.projectA])

      const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
      try {
        const wkId = `thread:${hashRawId('shared-wk-x').slice(0, 24)}`
        const wkThread = db.prepare('SELECT parent_thread_id, root_thread_id FROM threads WHERE id = ?').get(wkId)
        const costCtx = buildCostContext(db, env.codexHome)
        const chats = getChats(db, parseFilters({}), costCtx)
        const ov = getOverview(db, parseFilters({}), costCtx)
        return {
          wkParent: wkThread.parent_thread_id,
          wkRoot: wkThread.root_thread_id,
          chatIds: chats.items.map(c => c.id).sort(),
          chatTokens: Object.fromEntries(chats.items.map(c => [c.id, c.tokens])),
          chatsObserved: ov.kpis.chatsObserved,
          subagents: ov.kpis.subagentThreadsObserved,
          totalTokens: ov.kpis.totalTokens,
        }
      } finally { db.close() }
    } finally { env.cleanup() }
  }

  const inc = await runCase(true)
  const full = await runCase(false)
  assert.deepEqual(inc, full, `Incrementale e completa devono avere gerarchia e viste identiche:\ninc=${JSON.stringify(inc)}\nfull=${JSON.stringify(full)}`)
  assert.equal(inc.wkParent, null)
  assert.equal(inc.wkRoot, null)
  assert.ok(inc.chatIds.includes('__ambiguous_workers__'), 'Consumi del worker ambiguo devono finire in __ambiguous_workers__')
  assert.equal(inc.chatTokens.__ambiguous_workers__, 200)
})

test('REV6-08: Golden Reference Dataset progressivo (T0->T12) identico a singola sync completa', async () => {
  const buildAndRunProgressive = async (syncEveryStep) => {
    const env = makeTempEnv()
    try {
      const paths = resolveAnalyticsPaths(env.codexHome)
      const projAHash = sha256Hex(fs.realpathSync(env.projectA))
      const sessDir = join(paths.sessionsDir, '2026', '12')
      fs.mkdirSync(sessDir, { recursive: true })
      fs.mkdirSync(paths.routerDir, { recursive: true })
      savePricingConfig({
        currency: 'USD',
        versions: [
          { provider: 'openai', model: 'gpt-6.3-astra', currency: 'EUR', input_per_m: 10, output_per_m: 10 },
          { provider: 'openai', model: 'gpt-6.2-sol', currency: 'USD', input_per_m: 2, output_per_m: 4 },
        ],
      }, env.codexHome)
      saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: true }, excludedProjects: [] }, env.codexHome)
      runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

      const stepSync = async () => { if (syncEveryStep) await runFullSync(env.codexHome, [env.projectA]) }
      // T0: DB vuoto
      await stepSync()
      // T1: chat principale
      const t1 = '2026-12-19T10:00:00.000Z'
      fs.writeFileSync(join(sessDir, 'g-sup.jsonl'), JSON.stringify({ timestamp: t1, type: 'session_meta', payload: { id: 'prog-sup-1', cwd: env.projectA, model_provider: 'openai' } }) + '\n', 'utf8')
      await stepSync()
      // T2: prima delega
      const r1 = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'prog-sup-1' })
      await stepSync()
      // T3: consumi worker
      fs.writeFileSync(join(sessDir, 'g-wk.jsonl'), [
        JSON.stringify({ timestamp: t1, type: 'session_meta', payload: { id: 'prog-wk-1', cwd: env.projectA, model_provider: 'openai' } }),
        JSON.stringify({ timestamp: t1, type: 'token_usage_record', payload: { response_id: 'pw-1', turn_id: 'pt-1', model: 'gpt-6.2-sol', usage: { input_tokens: 60, output_tokens: 40, total_tokens: 100 } } }),
      ].join('\n') + '\n', 'utf8')
      await stepSync()
      // T4: fallimento worker
      runCli(['event', r1.run, String(r1.rev), 'failed', '--turn=pt-1', '--worker-thread=prog-wk-1'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'prog-sup-1' })
      await stepSync()
      // T5: recupero con secondo modello
      const r1State = JSON.parse(fs.readFileSync(join(env.projectA, '.orchestrator', 'runs', `${r1.run}.json`), 'utf8'))
      runCli(['event', r1.run, String(r1State.rev), 'verified', '--turn=pt-2', '--worker-thread=prog-wk-1'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'prog-sup-1' })
      fs.appendFileSync(join(sessDir, 'g-wk.jsonl'), JSON.stringify({ timestamp: '2026-12-19T10:01:00.000Z', type: 'token_usage_record', payload: { response_id: 'pw-2', turn_id: 'pt-2', model: 'gpt-6.3-astra', usage: { input_tokens: 50, output_tokens: 50, total_tokens: 100 } } }) + '\n', 'utf8')
      await stepSync()
      // T6: arrivo ritardato Router (1 duplicato + 1 conflitto)
      fs.writeFileSync(join(paths.routerDir, 'usage-events.jsonl'), [
        JSON.stringify({ requestId: 'pw-1', at: t1, provider: 'openai', model: 'gpt-6.2-sol', inputTokens: 60, outputTokens: 40, totalTokens: 100 }),
        JSON.stringify({ requestId: 'pw-2', at: '2026-12-19T10:01:00.000Z', provider: 'other', model: 'gpt-6.3-astra', inputTokens: 10, outputTokens: 90, totalTokens: 100 }),
      ].join('\n') + '\n', 'utf8')
      await stepSync()
      // T8-T10: esclusione, attività esclusa, riattivazione
      saveSettings({ excludedProjects: [projAHash] }, env.codexHome)
      await new Promise(res => setTimeout(res, 15))
      const rExcl = runCli(['start', 'develop', 'simple', 'public', 'low', 'documentation'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'prog-sup-excl' })
      runCli(['event', rExcl.run, String(rExcl.rev), 'verified'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'prog-sup-excl' })
      await stepSync()
      await new Promise(res => setTimeout(res, 15))
      saveSettings({ excludedProjects: [] }, env.codexHome)
      await stepSync()
      // T11: cambio listino
      savePricingConfig({
        currency: 'USD',
        versions: [
          { provider: 'openai', model: 'gpt-6.3-astra', currency: 'EUR', input_per_m: 14, output_per_m: 14 },
          { provider: 'openai', model: 'gpt-6.2-sol', currency: 'USD', input_per_m: 3, output_per_m: 6 },
        ],
      }, env.codexHome)
      await stepSync()
      // T12: seconda conversazione che riutilizza prog-wk-1
      const r2 = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'prog-sup-2' })
      runCli(['event', r2.run, String(r2.rev), 'verified', '--worker-thread=prog-wk-1'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'prog-sup-2' })

      await runFullSync(env.codexHome, [env.projectA])
      const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
      try {
        const costCtx = buildCostContext(db, env.codexHome)
        const ov = getOverview(db, parseFilters({}), costCtx)
        const ch = getChats(db, parseFilters({}), costCtx)
        const md = getModels(db, parseFilters({}), costCtx)
        return {
          totalTokens: ov.kpis.totalTokens,
          tasks: ov.kpis.taskUnitsTotal,
          chatsObserved: ov.kpis.chatsObserved,
          subagents: ov.kpis.subagentThreadsObserved,
          chatIds: ch.items.map(c => c.id).sort(),
          modelKeys: md.items.map(m => `${m.model}:${m.stage}:${m.tokens}:${m.attempts}`).sort(),
        }
      } finally { db.close() }
    } finally { env.cleanup() }
  }

  const progressive = await buildAndRunProgressive(true)
  const single = await buildAndRunProgressive(false)
  assert.deepEqual(progressive, single, `T0->T12 progressivo e singola sync devono coincidere:\nprog=${JSON.stringify(progressive)}\nsing=${JSON.stringify(single)}`)
  assert.equal(progressive.tasks, 2, 'Il task eseguito durante l\'esclusione non deve comparire')
  assert.equal(progressive.totalTokens, 300, 'pw-1 (100) + pw-2 (100) + conflict router (100) = 300')
})

// ==================== REV7 — Test-first regression suite ====================

test('REV7-01/02: ciclo di vita completo feedback (implicit→direct→edit→archive→restore→delete) via CLI reale', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: false, codexRouter: false } }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })
    const r = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r7-fb-sup' })
    const snap = JSON.parse(fs.readFileSync(join(env.projectA, '.orchestrator', 'runs', `${r.run}.json`), 'utf8'))
    const model = snap.routes[0].model
    runCli(['event', r.run, String(r.rev), 'verified'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r7-fb-sup' })

    const getSat = () => {
      const res = runCli(['analytics', 'models', '--project', '--category', 'coding'], { cwd: env.projectA, codexHome: env.codexHome })
      const row = res.items.find(m => m.model === model && m.stage === 'initial')
      return {
        satisfaction: row?.satisfaction ?? null,
        samples: row?.satisfactionSamples ?? 0,
        explicitSamples: row?.explicitSamples ?? 0,
        implicitSamples: row?.implicitSamples ?? 0,
      }
    }

    // 1. Feedback implicito voto 1
    const fb1 = runCli(['feedback', 'project', 'implicit', 'coding', 'overall', '1', 'nota implicita', r.run], { cwd: env.projectA, codexHome: env.codexHome })
    await runFullSync(env.codexHome, [env.projectA])
    assert.deepEqual(getSat(), { satisfaction: 1, samples: 1, explicitSamples: 0, implicitSamples: 1 })

    // 2. Sostituzione con feedback diretto voto 5 (mantiene lo stesso id)
    await new Promise(res => setTimeout(res, 15))
    const fb2 = runCli(['feedback', 'project', 'direct', 'coding', 'overall', '5', 'ottimo lavoro', r.run], { cwd: env.projectA, codexHome: env.codexHome })
    assert.equal(fb2.id, fb1.id)
    await runFullSync(env.codexHome, [env.projectA])
    assert.deepEqual(getSat(), { satisfaction: 5, samples: 1, explicitSamples: 1, implicitSamples: 0 })

    // 3. Modifica voto da 5 a 3
    await new Promise(res => setTimeout(res, 15))
    runCli(['preferences', 'project', 'edit', fb1.id, '3', 'voto rivisto'], { cwd: env.projectA, codexHome: env.codexHome })
    await runFullSync(env.codexHome, [env.projectA])
    assert.deepEqual(getSat(), { satisfaction: 3, samples: 1, explicitSamples: 1, implicitSamples: 0 })

    // 4. Archiviazione -> escluso dalle statistiche attive
    runCli(['preferences', 'project', 'archive', fb1.id], { cwd: env.projectA, codexHome: env.codexHome })
    await runFullSync(env.codexHome, [env.projectA])
    assert.deepEqual(getSat(), { satisfaction: null, samples: 0, explicitSamples: 0, implicitSamples: 0 })

    // 5. Ripristino -> torna attivo con voto 3
    runCli(['preferences', 'project', 'restore', fb1.id], { cwd: env.projectA, codexHome: env.codexHome })
    await runFullSync(env.codexHome, [env.projectA])
    assert.deepEqual(getSat(), { satisfaction: 3, samples: 1, explicitSamples: 1, implicitSamples: 0 })

    // 6. Eliminazione definitiva -> rimosso dal DB analytics
    runCli(['preferences', 'project', 'delete', fb1.id], { cwd: env.projectA, codexHome: env.codexHome })
    await runFullSync(env.codexHome, [env.projectA])
    assert.deepEqual(getSat(), { satisfaction: null, samples: 0, explicitSamples: 0, implicitSamples: 0 })
    const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      assert.equal(db.prepare('SELECT count(*) as c FROM feedback_summary').get().c, 0)
    } finally { db.close() }
  } finally { env.cleanup() }
})

test('REV7-03: task senza telemetria non dimezza artificialmente il costo per successo (copertura 50%)', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    savePricingConfig({
      currency: 'EUR',
      versions: [
        { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0 },
      ],
    }, env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    // Task 1: con telemetria (200 token = 0,0028 EUR)
    const r1 = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r7-03-s1' })
    runCli(['event', r1.run, String(r1.rev), 'verified', '--worker-thread=r7-03-w1'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r7-03-s1' })
    // Task 2: verificato ma SENZA telemetria
    const r2 = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r7-03-s2' })
    runCli(['event', r2.run, String(r2.rev), 'verified', '--worker-thread=r7-03-w2'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r7-03-s2' })

    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    const nowIso = new Date().toISOString()
    fs.writeFileSync(join(sessDir, 'r7-03.jsonl'), [
      JSON.stringify({ timestamp: nowIso, type: 'session_meta', payload: { id: 'r7-03-w1', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: nowIso, type: 'token_usage_record', payload: { response_id: 'r703-1', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 } } }),
    ].join('\n') + '\n', 'utf8')

    await runFullSync(env.codexHome, [env.projectA])
    const res = runCli(['analytics', 'models'], { cwd: env.projectA, codexHome: env.codexHome })
    const row = res.items.find(m => m.model === 'gpt-6-luna' && m.stage === 'initial')
    assert.ok(row, 'Riga initial per gpt-6-luna presente')
    assert.equal(row.attempts, 2)
    assert.equal(row.costedVerifiedAttempts, 1)
    assert.equal(row.costCoveragePct, 50)
    assert.equal(row.observedCostPerSuccess, 0.0028, 'Non deve dimezzare il costo medio osservato a 0.0014')
    assert.equal(row.effectiveCostPerSuccess, null, 'Con copertura 50% il costo effettivo completo deve essere null')
    assert.equal(row.costPerSuccess, 0.0028)
    assert.equal(row.observedStrategyCostPerVerifiedTask, 0.0028)
    assert.equal(row.effectiveStrategyCostPerVerifiedTask, null)
    assert.equal(row.strategyCostCoveragePct, 50)
  } finally { env.cleanup() }
})

test('REV7-04: costo strategia nella vista Modelli include la supervisione (coerente con Costi: 0,0042 EUR)', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    savePricingConfig({
      currency: 'EUR',
      versions: [
        { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0 },
        { provider: 'openai', model: 'gpt-6.3-astra', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0 },
      ],
    }, env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    const r = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r7-04-sup' })
    runCli(['event', r.run, String(r.rev), 'verified', '--worker-thread=r7-04-wk'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r7-04-sup' })

    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    const nowIso = new Date().toISOString()
    fs.writeFileSync(join(sessDir, 'r7-04-wk.jsonl'), [
      JSON.stringify({ timestamp: nowIso, type: 'session_meta', payload: { id: 'r7-04-wk', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: nowIso, type: 'token_usage_record', payload: { response_id: 'r704-w', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 } } }),
    ].join('\n') + '\n', 'utf8')
    fs.writeFileSync(join(sessDir, 'r7-04-sup.jsonl'), [
      JSON.stringify({ timestamp: nowIso, type: 'session_meta', payload: { id: 'r7-04-sup', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: nowIso, type: 'token_usage_record', payload: { response_id: 'r704-s', model: 'gpt-6.3-astra', effort: 'medium', usage: { input_tokens: 50, output_tokens: 50, total_tokens: 100 } } }),
    ].join('\n') + '\n', 'utf8')

    await runFullSync(env.codexHome, [env.projectA])
    const models = runCli(['analytics', 'models'], { cwd: env.projectA, codexHome: env.codexHome })
    const costs = runCli(['analytics', 'savings', '--mode=per_verified_task'], { cwd: env.projectA, codexHome: env.codexHome })
    const row = models.items.find(m => m.model === 'gpt-6-luna' && m.stage === 'initial')
    assert.ok(row)
    assert.equal(row.costPerAttemptSuccess, 0.0028)
    assert.equal(row.strategyCostPerVerifiedTask, 0.0042, 'Deve includere i €0,0014 del supervisore')
    assert.equal(row.effectiveStrategyCostPerVerifiedTask, 0.0042)
    assert.equal(row.strategyBreakdown.workerCost, 0.0028)
    assert.equal(row.strategyBreakdown.supervisorCost, 0.0014)
    assert.equal(row.strategyBreakdown.strategyCost, 0.0042)
    assert.equal(costs.economics.strategyCost, 0.0042)
  } finally { env.cleanup() }
})

test('REV7-05: cambio modello ed effort nello stesso worker preserva Luna medium (200) e Astra high (50)', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    const r = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r7-05-sup' })
    runCli(['event', r.run, String(r.rev), 'verified', '--worker-thread=r7-05-wk'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r7-05-sup' })

    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    const t0 = new Date().toISOString()
    fs.writeFileSync(join(sessDir, 'r7-05.jsonl'), [
      JSON.stringify({ timestamp: t0, type: 'session_meta', payload: { id: 'r7-05-wk', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: t0, type: 'turn_context', payload: { turn_id: 't1', model: 'gpt-6-luna', effort: 'medium', cwd: env.projectA } }),
      JSON.stringify({ timestamp: t0, type: 'token_usage_record', payload: { response_id: 'r705-1', model: 'gpt-6-luna', usage: { input_tokens: 60, output_tokens: 40, total_tokens: 100 } } }),
      JSON.stringify({ timestamp: t0, type: 'token_usage_record', payload: { response_id: 'r705-2', model: 'gpt-6-luna', usage: { input_tokens: 60, output_tokens: 40, total_tokens: 100 } } }),
      JSON.stringify({ timestamp: t0, type: 'token_usage_record', payload: { response_id: 'r705-3', model: 'gpt-6.3-astra', effort: 'high', usage: { input_tokens: 30, output_tokens: 20, total_tokens: 50 } } }),
    ].join('\n') + '\n', 'utf8')

    await runFullSync(env.codexHome, [env.projectA])
    const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      const usage = db.prepare("SELECT model, effort, total_tokens FROM usage WHERE source = 'codex-native' ORDER BY response_id").all()
      assert.equal(usage.length, 3)
      assert.equal(usage[2].model, 'gpt-6.3-astra')
      assert.equal(usage[2].effort, 'high', 'Effort payload.effort=high deve essere preservato')
      const costCtx = buildCostContext(db, env.codexHome)
      const models = getModels(db, parseFilters({}), costCtx)
      const luna = models.items.find(m => m.model === 'gpt-6-luna' && m.effort === 'medium' && m.stage === 'initial')
      const astra = models.items.find(m => m.model === 'gpt-6.3-astra' && m.effort === 'high' && m.stage === 'initial')
      assert.ok(luna, 'Riga Luna medium presente')
      assert.ok(astra, 'Riga Astra high presente')
      assert.equal(luna.tokens, 200)
      assert.equal(luna.usageCalls, 2)
      assert.equal(astra.tokens, 50)
      assert.equal(astra.usageCalls, 1)
      assert.ok(luna.mixedModelAttempts >= 1 || astra.mixedModelAttempts >= 1, 'Tentativo multi-modello deve essere segnalato')
    } finally { db.close() }
  } finally { env.cleanup() }
})

test('REV7-06: repository escluso e successivamente irraggiungibile non reimporta campioni globali (con e senza sync intermedia)', async () => {
  const runScenario = async (syncBeforeMove) => {
    const env = makeTempEnv()
    try {
      const projAHash = sha256Hex(fs.realpathSync(env.projectA))
      saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: false, codexRouter: false }, excludedProjects: [] }, env.codexHome)
      runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

      // 1. Task 1 ammesso (develop)
      const r1 = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r7-06-t1' })
      runCli(['event', r1.run, String(r1.rev), 'verified'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r7-06-t1' })
      await runFullSync(env.codexHome, [env.projectA])

      // 2. Escludi progetto A + esegui Task 2 (docs)
      saveSettings({ excludedProjects: [projAHash] }, env.codexHome)
      await new Promise(res => setTimeout(res, 15))
      const r2 = runCli(['start', 'docs', 'simple', 'public', 'low', 'documentation'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r7-06-t2' })
      runCli(['event', r2.run, String(r2.rev), 'verified'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r7-06-t2' })
      if (syncBeforeMove) await runFullSync(env.codexHome, [env.projectA])

      // 3. Sposta/rendi irraggiungibile la directory del progetto A
      const movedPath = join(env.base, 'moved-proj-a')
      fs.renameSync(env.projectA, movedPath)

      // 4. Nuova sync: il task docs escluso NON deve comparire dallo storico globale!
      await runFullSync(env.codexHome, [env.projectA])
      const summary = runCli(['analytics', 'summary'], { cwd: movedPath, codexHome: env.codexHome })
      assert.equal(summary.kpis.taskUnitsTotal, 1, `syncBeforeMove=${syncBeforeMove}: atteso 1 task, ottenuto ${summary.kpis.taskUnitsTotal}`)
    } finally { env.cleanup() }
  }

  await runScenario(true)
  await runScenario(false)
})

// ==================== REV8 — Test-first regression suite ====================

test('REV8-01: denominatore coerente anche in savings --mode=per_verified_task (copertura task 50%, nessun dimezzamento)', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    savePricingConfig({
      currency: 'EUR',
      versions: [
        { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0 },
      ],
    }, env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    const r1 = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r8-01-s1' })
    runCli(['event', r1.run, String(r1.rev), 'verified', '--worker-thread=r8-01-w1'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r8-01-s1' })
    const r2 = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r8-01-s2' })
    runCli(['event', r2.run, String(r2.rev), 'verified', '--worker-thread=r8-01-w2'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r8-01-s2' })

    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    const nowIso = new Date().toISOString()
    fs.writeFileSync(join(sessDir, 'r8-01.jsonl'), [
      JSON.stringify({ timestamp: nowIso, type: 'session_meta', payload: { id: 'r8-01-w1', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: nowIso, type: 'token_usage_record', payload: { response_id: 'r801-1', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 } } }),
    ].join('\n') + '\n', 'utf8')

    await runFullSync(env.codexHome, [env.projectA])
    const models = runCli(['analytics', 'models'], { cwd: env.projectA, codexHome: env.codexHome })
    const savings = runCli(['analytics', 'savings', '--mode=per_verified_task', '--baseline=luna-medium'], { cwd: env.projectA, codexHome: env.codexHome })
    const comp = savings.comparisons.find(c => c.baseline === 'luna-medium')
    const mRow = models.items.find(m => m.model === 'gpt-6-luna' && m.stage === 'initial')

    assert.equal(mRow.costPerSuccess, 0.0028)
    assert.equal(comp.verifiedTasks, 2)
    assert.equal(comp.costedVerifiedTasks, 1)
    assert.equal(comp.taskCostCoveragePct, 50)
    assert.equal(comp.coveragePct, 50)
    assert.equal(comp.requestCoveragePct, 100)
    assert.equal(comp.observedCostPerVerifiedTask, 0.0028, 'Non deve dimezzare il costo osservato a 0.0014')
    assert.equal(comp.actualCostPerVerifiedTask, 0.0028)
    assert.equal(comp.effectiveCostPerVerifiedTask, null, 'Con copertura 50% il costo effettivo deve essere null')
  } finally { env.cleanup() }
})

test('REV8-02: task recuperato con costo del recupero sconosciuto risulta parzialmente valorizzato (copertura 0%)', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    savePricingConfig({
      currency: 'EUR',
      versions: [
        { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0 },
        { provider: 'openai', model: 'gpt-6.3-astra', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0 },
      ],
    }, env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    const r = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r8-02-sup' })
    runCli(['event', r.run, String(r.rev), 'failed', '--worker-thread=r8-02-w1'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r8-02-sup' })
    const snap = JSON.parse(fs.readFileSync(join(env.projectA, '.orchestrator', 'runs', `${r.run}.json`), 'utf8'))
    runCli(['event', r.run, String(snap.rev), 'verified', '--worker-thread=r8-02-w2'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r8-02-sup' })

    // Solo il primo worker (Luna, fallito) ha telemetria; il secondo (Astra, recupero) non ha telemetria.
    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    const nowIso = new Date().toISOString()
    fs.writeFileSync(join(sessDir, 'r8-02.jsonl'), [
      JSON.stringify({ timestamp: nowIso, type: 'session_meta', payload: { id: 'r8-02-w1', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: nowIso, type: 'token_usage_record', payload: { response_id: 'r802-1', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 } } }),
    ].join('\n') + '\n', 'utf8')

    await runFullSync(env.codexHome, [env.projectA])
    const savings = runCli(['analytics', 'savings', '--mode=per_verified_task', '--baseline=luna-medium'], { cwd: env.projectA, codexHome: env.codexHome })
    const models = runCli(['analytics', 'models'], { cwd: env.projectA, codexHome: env.codexHome })
    const lunaRow = models.items.find(m => m.model === 'gpt-6-luna' && m.stage === 'initial')

    assert.equal(savings.economics.executedAttempts, 2)
    assert.equal(savings.economics.attemptsWithTelemetry, 1)
    assert.equal(savings.economics.fullyCostedAttempts, 1)
    assert.equal(savings.economics.attemptCoveragePct, 50)
    assert.equal(savings.economics.verifiedTasks, 1)
    assert.equal(savings.economics.costedVerifiedTasks, 0, 'Un task con recupero privo di telemetria NON è completamente valorizzato')
    assert.equal(savings.economics.partiallyCostedVerifiedTasks, 1)
    assert.equal(savings.economics.costCoveragePct, 0)
    assert.equal(savings.economics.knownPartialCost, 0.0028)
    assert.equal(savings.economics.effectiveStrategyCost, null)
    assert.equal(lunaRow.effectiveStrategyCostPerVerifiedTask, null)
    assert.equal(lunaRow.observedStrategyCostPerVerifiedTask, null)
  } finally { env.cleanup() }
})

test('REV8-03: supervisione condivisa ripartita PRIMA dei filtri categoria (coding + writing = globale)', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    savePricingConfig({
      currency: 'EUR',
      versions: [
        { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0 },
        { provider: 'openai', model: 'gpt-6.3-astra', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0 },
      ],
    }, env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    // Due task contemporanei sulla stessa chat: coding e writing
    const rCoding = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r8-03-sup' })
    const rWriting = runCli(['start', 'docs', 'simple', 'public', 'low', 'writing'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r8-03-sup' })
    runCli(['event', rCoding.run, String(rCoding.rev), 'verified', '--worker-thread=r8-03-wk-c'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r8-03-sup' })
    runCli(['event', rWriting.run, String(rWriting.rev), 'verified', '--worker-thread=r8-03-wk-w'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r8-03-sup' })

    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    const nowIso = new Date().toISOString()
    fs.writeFileSync(join(sessDir, 'r8-03-c.jsonl'), [
      JSON.stringify({ timestamp: nowIso, type: 'session_meta', payload: { id: 'r8-03-wk-c', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: nowIso, type: 'token_usage_record', payload: { response_id: 'r803-c', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 } } }),
    ].join('\n') + '\n', 'utf8')
    fs.writeFileSync(join(sessDir, 'r8-03-w.jsonl'), [
      JSON.stringify({ timestamp: nowIso, type: 'session_meta', payload: { id: 'r8-03-wk-w', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: nowIso, type: 'token_usage_record', payload: { response_id: 'r803-w', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 50, output_tokens: 50, total_tokens: 100 } } }),
    ].join('\n') + '\n', 'utf8')
    fs.writeFileSync(join(sessDir, 'r8-03-sup.jsonl'), [
      JSON.stringify({ timestamp: nowIso, type: 'session_meta', payload: { id: 'r8-03-sup', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: nowIso, type: 'token_usage_record', payload: { response_id: 'r803-s', model: 'gpt-6.3-astra', effort: 'medium', usage: { input_tokens: 150, output_tokens: 150, total_tokens: 300 } } }),
    ].join('\n') + '\n', 'utf8')

    await runFullSync(env.codexHome, [env.projectA])
    const sAll = runCli(['analytics', 'savings', '--mode=per_verified_task', '--baseline=luna-medium'], { cwd: env.projectA, codexHome: env.codexHome })
    const sCod = runCli(['analytics', 'savings', '--mode=per_verified_task', '--category', 'coding', '--baseline=luna-medium'], { cwd: env.projectA, codexHome: env.codexHome })
    const sWri = runCli(['analytics', 'savings', '--mode=per_verified_task', '--category', 'writing', '--baseline=luna-medium'], { cwd: env.projectA, codexHome: env.codexHome })

    assert.equal(sAll.economics.strategyCost, 0.0084)
    assert.equal(sCod.economics.workerCost, 0.0028)
    assert.equal(sCod.economics.sharedSupervisorCost, 0.0021)
    assert.equal(sCod.economics.strategyCost, 0.0049, `Coding atteso 0.0049, ottenuto ${sCod.economics.strategyCost}`)
    assert.equal(sWri.economics.workerCost, 0.0014)
    assert.equal(sWri.economics.sharedSupervisorCost, 0.0021)
    assert.equal(sWri.economics.strategyCost, 0.0035, `Writing atteso 0.0035, ottenuto ${sWri.economics.strategyCost}`)
    assert.equal(Math.round((sCod.economics.strategyCost + sWri.economics.strategyCost) * 1e6) / 1e6, sAll.economics.strategyCost)
  } finally { env.cleanup() }
})

test('REV8-04: stesso modello con effort differenti nello stesso tentativo viene marcato mixed_efforts senza merito individuale', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    const r = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r8-04-sup' })
    runCli(['event', r.run, String(r.rev), 'verified', '--worker-thread=r8-04-wk'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r8-04-sup' })

    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    const t0 = new Date().toISOString()
    fs.writeFileSync(join(sessDir, 'r8-04.jsonl'), [
      JSON.stringify({ timestamp: t0, type: 'session_meta', payload: { id: 'r8-04-wk', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: t0, type: 'turn_context', payload: { turn_id: 't1', model: 'gpt-6-luna', effort: 'medium', cwd: env.projectA } }),
      JSON.stringify({ timestamp: t0, type: 'token_usage_record', payload: { response_id: 'r804-1', model: 'gpt-6-luna', usage: { input_tokens: 60, output_tokens: 40, total_tokens: 100 } } }),
      JSON.stringify({ timestamp: t0, type: 'token_usage_record', payload: { response_id: 'r804-2', model: 'gpt-6-luna', usage: { input_tokens: 60, output_tokens: 40, total_tokens: 100 } } }),
      JSON.stringify({ timestamp: t0, type: 'token_usage_record', payload: { response_id: 'r804-3', model: 'gpt-6-luna', effort: 'high', usage: { input_tokens: 30, output_tokens: 20, total_tokens: 50 } } }),
    ].join('\n') + '\n', 'utf8')

    await runFullSync(env.codexHome, [env.projectA])
    const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      const att = db.prepare('SELECT confidence FROM attempts WHERE run_id = ? AND attempt = 1').get(r.run)
      assert.equal(att.confidence, 'mixed_efforts', 'Un cambio di effort deve marcare mixed_efforts, non verified')
      const models = getModels(db, parseFilters({}), buildCostContext(db, env.codexHome))
      const med = models.items.find(m => m.model === 'gpt-6-luna' && m.effort === 'medium' && m.stage === 'initial')
      const high = models.items.find(m => m.model === 'gpt-6-luna' && m.effort === 'high' && m.stage === 'initial')
      assert.equal(med.tokens, 200)
      assert.equal(med.autonomous, 0)
      assert.equal(med.mixedEffortAttempts, 1)
      assert.equal(high.tokens, 50)
      assert.equal(high.autonomous, 0, 'Non deve attribuire il successo autonomo individuale a Luna High')
      assert.equal(high.mixedEffortAttempts, 1)
    } finally { db.close() }
  } finally { env.cleanup() }
})

test('REV8-05: tentativi multimodello e multi-effort sono esclusi dalle raccomandazioni individuali ed esposti in mixedStrategies', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    const r1 = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r8-05-s1' })
    runCli(['event', r1.run, String(r1.rev), 'verified', '--worker-thread=r8-05-w1'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r8-05-s1' })
    const r2 = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r8-05-s2' })
    runCli(['event', r2.run, String(r2.rev), 'verified', '--worker-thread=r8-05-w2'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r8-05-s2' })

    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    const t0 = new Date().toISOString()
    fs.writeFileSync(join(sessDir, 'r8-05-1.jsonl'), [
      JSON.stringify({ timestamp: t0, type: 'session_meta', payload: { id: 'r8-05-w1', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: t0, type: 'turn_context', payload: { turn_id: 't1', model: 'gpt-6-luna', effort: 'medium', cwd: env.projectA } }),
      JSON.stringify({ timestamp: t0, type: 'token_usage_record', payload: { response_id: 'r805-1', model: 'gpt-6-luna', usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 } } }),
      JSON.stringify({ timestamp: new Date(Date.now() + 1000).toISOString(), type: 'token_usage_record', payload: { response_id: 'r805-2', model: 'gpt-6.3-astra', effort: 'high', usage: { input_tokens: 30, output_tokens: 20, total_tokens: 50 } } }),
    ].join('\n') + '\n', 'utf8')
    fs.writeFileSync(join(sessDir, 'r8-05-2.jsonl'), [
      JSON.stringify({ timestamp: t0, type: 'session_meta', payload: { id: 'r8-05-w2', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: t0, type: 'turn_context', payload: { turn_id: 't2', model: 'gpt-6-luna', effort: 'medium', cwd: env.projectA } }),
      JSON.stringify({ timestamp: t0, type: 'token_usage_record', payload: { response_id: 'r805-3', model: 'gpt-6-luna', usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 } } }),
      JSON.stringify({ timestamp: new Date(Date.now() + 1000).toISOString(), type: 'token_usage_record', payload: { response_id: 'r805-4', model: 'gpt-6-luna', effort: 'high', usage: { input_tokens: 30, output_tokens: 20, total_tokens: 50 } } }),
    ].join('\n') + '\n', 'utf8')

    await runFullSync(env.codexHome, [env.projectA])
    const recs = runCli(['analytics', 'recommendations', '--project'], { cwd: env.projectA, codexHome: env.codexHome })
    assert.equal(recs.items.length, 0, `I tentativi misti non devono generare raccomandazioni individuali: ${JSON.stringify(recs.items)}`)
    assert.ok(Array.isArray(recs.mixedStrategies) && recs.mixedStrategies.length === 2, `Attese 2 strategie miste separate, ottenuto: ${JSON.stringify(recs.mixedStrategies)}`)
    assert.equal(recs.mixedExcludedCount, 2)
  } finally { env.cleanup() }
})

// ==================== REV9 — Test-first regression suite ====================

test('REV9-01: fallimenti definitivi e stop inclusi nel costo strategia per_verified_task (distinto da meanSuccessfulTaskCost)', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    savePricingConfig({
      currency: 'EUR',
      versions: [
        { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0 },
      ],
    }, env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    // Task A: verificato (200 token = 0,0028 EUR)
    const rA = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r9-01-s1' })
    runCli(['event', rA.run, String(rA.rev), 'verified', '--worker-thread=r9-01-w1'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r9-01-s1' })

    // Task B: interrotto definitivamente con stop (100 token = 0,0014 EUR)
    const rB = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r9-01-s2' })
    runCli(['event', rB.run, String(rB.rev), 'stop', '--worker-thread=r9-01-w2'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r9-01-s2' })

    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    const nowIso = new Date().toISOString()
    fs.writeFileSync(join(sessDir, 'r9-01-w1.jsonl'), [
      JSON.stringify({ timestamp: nowIso, type: 'session_meta', payload: { id: 'r9-01-w1', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: nowIso, type: 'token_usage_record', payload: { response_id: 'r901-a', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 } } }),
    ].join('\n') + '\n', 'utf8')
    fs.writeFileSync(join(sessDir, 'r9-01-w2.jsonl'), [
      JSON.stringify({ timestamp: nowIso, type: 'session_meta', payload: { id: 'r9-01-w2', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: nowIso, type: 'token_usage_record', payload: { response_id: 'r901-b', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 50, output_tokens: 50, total_tokens: 100 } } }),
    ].join('\n') + '\n', 'utf8')

    await runFullSync(env.codexHome, [env.projectA])
    const savings = runCli(['analytics', 'savings', '--mode=per_verified_task', '--baseline=luna-medium'], { cwd: env.projectA, codexHome: env.codexHome })
    const comp = savings.comparisons.find(c => c.baseline === 'luna-medium')

    assert.equal(savings.economics.strategyCost, 0.0042)
    assert.equal(savings.panels.apiEquivalent.amount, 0.0042)
    assert.equal(comp.observedCostPerVerifiedTask, 0.0042, 'Deve includere il fallimento definitivo da 0,0014 EUR')
    assert.equal(comp.actualCostPerVerifiedTask, 0.0042)
    assert.equal(comp.effectiveCostPerVerifiedTask, 0.0042)
    assert.equal(comp.meanSuccessfulTaskCost, 0.0028, 'Il costo medio delle sole esecuzioni riuscite resta distinto (0,0028 EUR)')
  } finally { env.cleanup() }
})

test('REV9-02: quote supervisione condivisa applicate a overview, pannello costi, modelli, grafici ed export (350+250=600, 0,0049+0,0035=0,0084)', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    savePricingConfig({
      currency: 'EUR',
      versions: [
        { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0 },
        { provider: 'openai', model: 'gpt-6.3-astra', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0 },
      ],
    }, env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    const rCod = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r9-02-sup' })
    const rWri = runCli(['start', 'docs', 'simple', 'public', 'low', 'writing'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r9-02-sup' })
    runCli(['event', rCod.run, String(rCod.rev), 'verified', '--worker-thread=r9-02-wc'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r9-02-sup' })
    runCli(['event', rWri.run, String(rWri.rev), 'verified', '--worker-thread=r9-02-ww'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r9-02-sup' })

    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    const nowIso = new Date().toISOString()
    fs.writeFileSync(join(sessDir, 'r9-02-c.jsonl'), [
      JSON.stringify({ timestamp: nowIso, type: 'session_meta', payload: { id: 'r9-02-wc', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: nowIso, type: 'token_usage_record', payload: { response_id: 'r902-c', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 } } }),
    ].join('\n') + '\n', 'utf8')
    fs.writeFileSync(join(sessDir, 'r9-02-w.jsonl'), [
      JSON.stringify({ timestamp: nowIso, type: 'session_meta', payload: { id: 'r9-02-ww', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: nowIso, type: 'token_usage_record', payload: { response_id: 'r902-w', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 50, output_tokens: 50, total_tokens: 100 } } }),
    ].join('\n') + '\n', 'utf8')
    fs.writeFileSync(join(sessDir, 'r9-02-s.jsonl'), [
      JSON.stringify({ timestamp: nowIso, type: 'session_meta', payload: { id: 'r9-02-sup', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: nowIso, type: 'token_usage_record', payload: { response_id: 'r902-s', model: 'gpt-6.3-astra', effort: 'medium', usage: { input_tokens: 150, output_tokens: 150, total_tokens: 300 } } }),
    ].join('\n') + '\n', 'utf8')

    await runFullSync(env.codexHome, [env.projectA])
    const ovAll = runCli(['analytics', 'summary'], { cwd: env.projectA, codexHome: env.codexHome })
    const ovCod = runCli(['analytics', 'summary', '--category', 'coding'], { cwd: env.projectA, codexHome: env.codexHome })
    const ovWri = runCli(['analytics', 'summary', '--category', 'writing'], { cwd: env.projectA, codexHome: env.codexHome })
    const costCod = runCli(['analytics', 'savings', '--category', 'coding', '--mode=per_verified_task', '--baseline=luna-medium'], { cwd: env.projectA, codexHome: env.codexHome })
    const costWri = runCli(['analytics', 'savings', '--category', 'writing', '--mode=per_verified_task', '--baseline=luna-medium'], { cwd: env.projectA, codexHome: env.codexHome })
    const modCod = runCli(['analytics', 'models', '--category', 'coding'], { cwd: env.projectA, codexHome: env.codexHome })
    const modWri = runCli(['analytics', 'models', '--category', 'writing'], { cwd: env.projectA, codexHome: env.codexHome })
    const expCod = runCli(['analytics', 'export', 'json', '--category', 'coding'], { cwd: env.projectA, codexHome: env.codexHome })

    assert.equal(ovAll.kpis.totalTokens, 600)
    assert.equal(ovCod.kpis.totalTokens, 350, `Overview coding atteso 350 token, ottenuto ${ovCod.kpis.totalTokens}`)
    assert.equal(ovWri.kpis.totalTokens, 250, `Overview writing atteso 250 token, ottenuto ${ovWri.kpis.totalTokens}`)
    assert.equal(ovCod.kpis.totalTokens + ovWri.kpis.totalTokens, ovAll.kpis.totalTokens)

    assert.equal(ovCod.kpis.apiEquivalent, 0.0049, `Overview API coding atteso 0.0049, ottenuto ${ovCod.kpis.apiEquivalent}`)
    assert.equal(ovWri.kpis.apiEquivalent, 0.0035, `Overview API writing atteso 0.0035, ottenuto ${ovWri.kpis.apiEquivalent}`)
    assert.equal(costCod.panels.apiEquivalent.amount, 0.0049, `Costs panel coding atteso 0.0049, ottenuto ${costCod.panels.apiEquivalent.amount}`)
    assert.equal(costWri.panels.apiEquivalent.amount, 0.0035, `Costs panel writing atteso 0.0035, ottenuto ${costWri.panels.apiEquivalent.amount}`)
    assert.equal(Math.round((costCod.panels.apiEquivalent.amount + costWri.panels.apiEquivalent.amount) * 1e6) / 1e6, 0.0084)

    const modCodTok = modCod.items.reduce((s, m) => s + (m.tokens || 0), 0)
    const modWriTok = modWri.items.reduce((s, m) => s + (m.tokens || 0), 0)
    assert.equal(modCodTok, 350)
    assert.equal(modWriTok, 250)
    assert.equal(expCod.overview.kpis.totalTokens, 350)
    assert.equal(expCod.overview.kpis.apiEquivalent, 0.0049)
    assert.equal(ovCod.series.dailyTokens.reduce((s, d) => s + d.tokens, 0), 350)
  } finally { env.cleanup() }
})

test('REV9-03: cambiare baseline con listino incompleto NON altera il costo osservato (copertura confronto 50%)', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    const tOld = '2026-12-10T10:00:00.000Z'
    const tNew = '2026-12-18T10:00:00.000Z'
    savePricingConfig({
      currency: 'EUR',
      versions: [
        { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z' },
        { provider: 'openai', model: 'gpt-6.2-sol', currency: 'EUR', input_per_m: 28.0, output_per_m: 28.0, valid_from: '2026-12-15T00:00:00.000Z' },
      ],
    }, env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    const r1 = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r9-03-s1' })
    runCli(['event', r1.run, String(r1.rev), 'verified', '--worker-thread=r9-03-w1'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r9-03-s1' })
    const r2 = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r9-03-s2' })
    runCli(['event', r2.run, String(r2.rev), 'verified', '--worker-thread=r9-03-w2'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r9-03-s2' })

    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    fs.writeFileSync(join(sessDir, 'r9-03-w1.jsonl'), [
      JSON.stringify({ timestamp: tOld, type: 'session_meta', payload: { id: 'r9-03-w1', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: tOld, type: 'token_usage_record', payload: { response_id: 'r903-1', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 } } }),
    ].join('\n') + '\n', 'utf8')
    fs.writeFileSync(join(sessDir, 'r9-03-w2.jsonl'), [
      JSON.stringify({ timestamp: tNew, type: 'session_meta', payload: { id: 'r9-03-w2', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: tNew, type: 'token_usage_record', payload: { response_id: 'r903-2', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 50, output_tokens: 50, total_tokens: 100 } } }),
    ].join('\n') + '\n', 'utf8')

    await runFullSync(env.codexHome, [env.projectA])
    const savLuna = runCli(['analytics', 'savings', '--mode=per_verified_task', '--baseline=luna-medium'], { cwd: env.projectA, codexHome: env.codexHome })
    const savSol = runCli(['analytics', 'savings', '--mode=per_verified_task', '--baseline=sol-medium'], { cwd: env.projectA, codexHome: env.codexHome })
    const cLuna = savLuna.comparisons.find(c => c.baseline === 'luna-medium')
    const cSol = savSol.comparisons.find(c => c.baseline === 'sol-medium')

    assert.equal(cLuna.observedCostPerVerifiedTask, 0.0021)
    assert.equal(cSol.observedCostPerVerifiedTask, 0.0021, 'Cambiare baseline non deve alterare il costo osservato per task')
    assert.equal(cSol.actualCostPerVerifiedTask, 0.0021)
    assert.equal(cSol.actualEquivalent, 0.0021)
    assert.equal(cSol.taskCostCoveragePct, 100)
    assert.equal(cSol.comparableVerifiedTasks, 1)
    assert.equal(cSol.comparisonTaskCoveragePct, 50)
    assert.equal(cSol.comparableActualCostPerVerifiedTask, 0.0014)
    assert.equal(cSol.comparableBaselineCostPerVerifiedTask, 0.0028)
    assert.equal(cSol.savingsPct, 50)
  } finally { env.cleanup() }
})

test('REV9-04: evento unavailable reale distingue tentativo indisponibile da tentativo eseguito (copertura 100%, costo 0,0028 EUR)', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    savePricingConfig({
      currency: 'EUR',
      versions: [
        { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0 },
        { provider: 'openai', model: 'gpt-6.3-astra', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0 },
      ],
    }, env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    // Attempt 1: unavailable (non eseguito); Attempt 2: verified (200 token = 0,0028 EUR)
    const r = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r9-04-sup' })
    const u1 = runCli(['event', r.run, String(r.rev), 'unavailable'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r9-04-sup' })
    assert.equal(u1.action, 'replace')
    assert.equal(u1.attempt, 2)
    runCli(['event', r.run, String(u1.rev), 'verified', '--worker-thread=r9-04-w2'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r9-04-sup' })

    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    const nowIso = new Date().toISOString()
    fs.writeFileSync(join(sessDir, 'r9-04-w2.jsonl'), [
      JSON.stringify({ timestamp: nowIso, type: 'session_meta', payload: { id: 'r9-04-w2', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: nowIso, type: 'token_usage_record', payload: { response_id: 'r904-w2', model: 'gpt-6.3-astra', effort: 'medium', usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 } } }),
    ].join('\n') + '\n', 'utf8')

    await runFullSync(env.codexHome, [env.projectA])
    const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      const a1 = db.prepare('SELECT outcome, execution_status FROM attempts WHERE run_id = ? AND attempt = 1').get(r.run)
      assert.equal(a1.outcome, null, 'Learning outcome resta null per unavailable')
      assert.equal(a1.execution_status, 'unavailable', 'Stato operativo deve essere unavailable')
    } finally { db.close() }

    const savings = runCli(['analytics', 'savings', '--mode=per_verified_task', '--baseline=astra-medium'], { cwd: env.projectA, codexHome: env.codexHome })
    assert.equal(savings.economics.executedAttempts, 1, 'Solo il secondo tentativo è stato eseguito')
    assert.equal(savings.economics.unavailableAttempts, 1)
    assert.equal(savings.economics.attemptsWithTelemetry, 1)
    assert.equal(savings.economics.attemptCoveragePct, 100)
    assert.equal(savings.economics.costedVerifiedTasks, 1)
    assert.equal(savings.economics.taskCostCoveragePct, 100)
    assert.equal(savings.economics.effectiveStrategyCost, 0.0028)
    // REV9-07: struttura economica canonica per Task Unit, riusata da tutte le viste.
    const taskUnit = savings.taskUnits.find(u => u.runId === r.run)
    assert.ok(taskUnit, 'Task Unit economica mancante')
    assert.equal(taskUnit.status, 'verified')
    assert.equal(taskUnit.attempts.planned, 2)
    assert.equal(taskUnit.attempts.executed, 1)
    assert.equal(taskUnit.attempts.unavailable, 1)
    assert.equal(taskUnit.attempts.fullyCosted, 1)
    assert.equal(taskUnit.costs.effectiveTotal, 0.0028)
    assert.equal(taskUnit.costs.currency, 'EUR')
    assert.equal(taskUnit.coverage.requests, 100)
    assert.equal(taskUnit.coverage.attempts, 100)
    assert.equal(taskUnit.coverage.task, 100)
  } finally { env.cleanup() }
})

test('REV9-05: richiesta condivisa con token dispari conserva esattamente token e importi senza artefatti di arrotondamento', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    savePricingConfig({
      currency: 'EUR',
      versions: [
        { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0 },
        { provider: 'openai', model: 'gpt-6.3-astra', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0 },
      ],
    }, env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    const rCod = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r9-05-sup' })
    const rWri = runCli(['start', 'docs', 'simple', 'public', 'low', 'writing'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r9-05-sup' })
    runCli(['event', rCod.run, String(rCod.rev), 'verified', '--worker-thread=r9-05-wc'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r9-05-sup' })
    runCli(['event', rWri.run, String(rWri.rev), 'verified', '--worker-thread=r9-05-ww'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r9-05-sup' })

    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    const nowIso = new Date().toISOString()
    fs.writeFileSync(join(sessDir, 'r9-05-c.jsonl'), [
      JSON.stringify({ timestamp: nowIso, type: 'session_meta', payload: { id: 'r9-05-wc', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: nowIso, type: 'token_usage_record', payload: { response_id: 'r905-c', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 } } }),
    ].join('\n') + '\n', 'utf8')
    fs.writeFileSync(join(sessDir, 'r9-05-w.jsonl'), [
      JSON.stringify({ timestamp: nowIso, type: 'session_meta', payload: { id: 'r9-05-ww', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: nowIso, type: 'token_usage_record', payload: { response_id: 'r905-w', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 50, output_tokens: 50, total_tokens: 100 } } }),
    ].join('\n') + '\n', 'utf8')
    // Richiesta condivisa microscopica: 1 input + 1 output = 2 token = 0,000028 EUR -> 0,000014 EUR a testa!
    fs.writeFileSync(join(sessDir, 'r9-05-s.jsonl'), [
      JSON.stringify({ timestamp: nowIso, type: 'session_meta', payload: { id: 'r9-05-sup', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: nowIso, type: 'token_usage_record', payload: { response_id: 'r905-s', model: 'gpt-6.3-astra', effort: 'medium', usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } }),
    ].join('\n') + '\n', 'utf8')

    await runFullSync(env.codexHome, [env.projectA])
    const sAll = runCli(['analytics', 'savings', '--mode=per_verified_task', '--baseline=luna-medium'], { cwd: env.projectA, codexHome: env.codexHome })
    const sCod = runCli(['analytics', 'savings', '--mode=per_verified_task', '--category', 'coding', '--baseline=luna-medium'], { cwd: env.projectA, codexHome: env.codexHome })
    const sWri = runCli(['analytics', 'savings', '--mode=per_verified_task', '--category', 'writing', '--baseline=luna-medium'], { cwd: env.projectA, codexHome: env.codexHome })
    const cCod = sCod.comparisons.find(c => c.baseline === 'luna-medium')
    const cWri = sWri.comparisons.find(c => c.baseline === 'luna-medium')

    assert.equal(sCod.economics.strategyCost, 0.002814)
    assert.equal(cCod.observedCostPerVerifiedTask, 0.002814, `Coding simulato deve essere 0.002814 (non 0.002828), ottenuto ${cCod.observedCostPerVerifiedTask}`)
    assert.equal(sWri.economics.strategyCost, 0.001414)
    assert.equal(cWri.observedCostPerVerifiedTask, 0.001414, `Writing simulato deve essere 0.001414 (non 0.001428), ottenuto ${cWri.observedCostPerVerifiedTask}`)
    assert.equal(sCod.panels.apiEquivalent.amount, 0.002814)
    assert.equal(sWri.panels.apiEquivalent.amount, 0.001414)
    assert.equal(Math.round((sCod.panels.apiEquivalent.amount + sWri.panels.apiEquivalent.amount) * 1e9) / 1e9, sAll.panels.apiEquivalent.amount)
  } finally { env.cleanup() }
})

test('REV9-06: strategia multi-effort Luna medium -> Luna high non assegna il costo strategia a Luna high ma a mixedStrategies', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    savePricingConfig({
      currency: 'EUR',
      versions: [
        { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0 },
      ],
    }, env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    const r = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r9-06-sup' })
    runCli(['event', r.run, String(r.rev), 'verified', '--worker-thread=r9-06-wk'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r9-06-sup' })

    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    const t0 = new Date().toISOString()
    const t1 = new Date(Date.now() + 1000).toISOString()
    fs.writeFileSync(join(sessDir, 'r9-06.jsonl'), [
      JSON.stringify({ timestamp: t0, type: 'session_meta', payload: { id: 'r9-06-wk', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: t0, type: 'turn_context', payload: { turn_id: 't1', model: 'gpt-6-luna', effort: 'medium', cwd: env.projectA } }),
      JSON.stringify({ timestamp: t0, type: 'token_usage_record', payload: { response_id: 'r906-1', model: 'gpt-6-luna', usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 } } }),
      JSON.stringify({ timestamp: t1, type: 'token_usage_record', payload: { response_id: 'r906-2', model: 'gpt-6-luna', effort: 'high', usage: { input_tokens: 25, output_tokens: 25, total_tokens: 50 } } }),
    ].join('\n') + '\n', 'utf8')

    await runFullSync(env.codexHome, [env.projectA])
    const models = runCli(['analytics', 'models'], { cwd: env.projectA, codexHome: env.codexHome })
    const med = models.items.find(m => m.model === 'gpt-6-luna' && m.effort === 'medium' && m.stage === 'initial')
    const high = models.items.find(m => m.model === 'gpt-6-luna' && m.effort === 'high' && m.stage === 'initial')

    assert.equal(med.strategyCostPerVerifiedTask, null)
    assert.equal(high.strategyCostPerVerifiedTask, null, 'Il costo del percorso misto NON deve essere attribuito alla riga individuale Luna high')
    assert.ok(Array.isArray(models.mixedStrategies) && models.mixedStrategies.length === 1, `Attesa 1 strategia mista, trovato: ${JSON.stringify(models.mixedStrategies)}`)
    const ms = models.mixedStrategies[0]
    assert.equal(ms.strategyPath, 'gpt-6-luna medium → gpt-6-luna high')
    assert.equal(ms.verifiedTasks, 1)
    assert.equal(ms.tokens, 250)
    assert.equal(ms.observedStrategyCostPerVerifiedTask, 0.0035)
    assert.equal(ms.effectiveStrategyCostPerVerifiedTask, 0.0035)
  } finally { env.cleanup() }
})

// ==================== REV11 — Test-first regression suite ====================

test('REV11-01/T01-T03: costo osservato canonico in EUR invariato al cambio di baseline (anche incompatibile o assente)', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    savePricingConfig({
      currency: 'USD',
      versions: [
        { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z' },
        { provider: 'openai', model: 'gpt-6.2-sol', currency: 'USD', input_per_m: 28.0, output_per_m: 28.0, valid_from: '2026-01-01T00:00:00.000Z' },
      ],
    }, env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    // Due task verificati: 200 + 300 token Luna in EUR = 0,0070 EUR; costo osservato 0,0035 EUR/task.
    const rA = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r11-01-sA' })
    runCli(['event', rA.run, String(rA.rev), 'verified', '--worker-thread=r11-01-wA'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r11-01-sA' })
    const rB = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r11-01-sB' })
    runCli(['event', rB.run, String(rB.rev), 'verified', '--worker-thread=r11-01-wB'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r11-01-sB' })

    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    const nowIso = new Date().toISOString()
    fs.writeFileSync(join(sessDir, 'r11-01-wA.jsonl'), [
      JSON.stringify({ timestamp: nowIso, type: 'session_meta', payload: { id: 'r11-01-wA', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: nowIso, type: 'token_usage_record', payload: { response_id: 'r1101-a', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 } } }),
    ].join('\n') + '\n', 'utf8')
    fs.writeFileSync(join(sessDir, 'r11-01-wB.jsonl'), [
      JSON.stringify({ timestamp: nowIso, type: 'session_meta', payload: { id: 'r11-01-wB', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: nowIso, type: 'token_usage_record', payload: { response_id: 'r11-01-b', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 150, output_tokens: 150, total_tokens: 300 } } }),
    ].join('\n') + '\n', 'utf8')

    await runFullSync(env.codexHome, [env.projectA])
    const savLuna = runCli(['analytics', 'savings', '--mode=per_verified_task', '--baseline=luna-medium'], { cwd: env.projectA, codexHome: env.codexHome })
    const savSol = runCli(['analytics', 'savings', '--mode=per_verified_task', '--baseline=sol-medium'], { cwd: env.projectA, codexHome: env.codexHome })
    const savAstra = runCli(['analytics', 'savings', '--mode=per_verified_task', '--baseline=astra-medium'], { cwd: env.projectA, codexHome: env.codexHome })
    const cLuna = savLuna.comparisons.find(c => c.baseline === 'luna-medium')
    const cSol = savSol.comparisons.find(c => c.baseline === 'sol-medium')
    const cAstra = savAstra.comparisons.find(c => c.baseline === 'astra-medium')

    // T01: valuta predefinita USD, prezzi effettivi in EUR -> il costo osservato resta EUR.
    for (const [label, comp] of [['Luna EUR', cLuna], ['Sol USD', cSol], ['Astra senza listino', cAstra]]) {
      assert.equal(comp.observedCostPerVerifiedTask, 0.0035, `${label}: costo osservato`)
      assert.equal(comp.observedCurrency, 'EUR', `${label}: valuta del costo osservato`)
      assert.equal(comp.observedStrategyCost, 0.007, `${label}: costo osservato totale`)
      assert.equal(comp.observedByCurrency?.EUR, 0.007, `${label}: dettaglio valuta osservata`)
      assert.equal(comp.verifiedTaskCoveragePct, 100, `${label}: copertura verificati`)
      assert.equal(comp.strategyCoveragePct, 100, `${label}: copertura strategia`)
      assert.equal(comp.effectiveCostPerVerifiedTask, 0.0035, `${label}: costo effettivo`)
    }
    // T03: baseline senza listino -> confronto assente ma osservato intatto.
    assert.equal(cAstra.comparisonAvailable, false)
    assert.equal(cAstra.comparisonCurrency, null)
    assert.equal(cAstra.comparableRuns, 0)
    assert.equal(cAstra.savingsPct, null)
    assert.equal(cAstra.currencyMismatch, false)
    assert.ok(cAstra.reason && cAstra.reason.includes('baseline'))
    // T02: baseline in valuta incompatibile (Sol USD vs Luna EUR) -> task esclusi, osservato intatto.
    assert.equal(cSol.comparisonAvailable, false)
    assert.equal(cSol.comparisonCurrency, null)
    assert.equal(cSol.comparableRuns, 0)
    assert.equal(cSol.comparableActualCostPerVerifiedTask, null)
    assert.equal(cSol.comparableBaselineCostPerVerifiedTask, null)
    assert.equal(cSol.savingsAbsolute, null)
    assert.equal(cSol.savingsPct, null)
    assert.equal(cSol.currencyMismatch, true)
    // Baseline compatibile: confronto completo in EUR.
    assert.equal(cLuna.comparisonAvailable, true)
    assert.equal(cLuna.comparisonCurrency, 'EUR')
    assert.equal(cLuna.currencyMismatch, false)
    assert.equal(cLuna.comparableRuns, 2)
    assert.equal(cLuna.comparableVerifiedTasks, 2)
    assert.equal(cLuna.comparableActualCostPerVerifiedTask, 0.0035)
    assert.equal(cLuna.comparableBaselineCostPerVerifiedTask, 0.0035)
    assert.equal(cLuna.savingsAbsolute, 0)
    assert.equal(cLuna.savingsPct, 0)

    // KPI canonico a livello vista Costi, indipendente dalla baseline.
    for (const sav of [savLuna, savSol, savAstra]) {
      assert.equal(sav.observed.strategyCost, 0.007)
      assert.equal(sav.observed.currency, 'EUR')
      assert.equal(sav.observed.costPerVerifiedTask, 0.0035)
      assert.equal(sav.observed.effectiveStrategyCost, 0.007)
      assert.equal(sav.observed.effectiveCostPerVerifiedTask, 0.0035)
      assert.equal(sav.observed.verifiedTaskCoveragePct, 100)
      assert.equal(sav.observed.strategyCoveragePct, 100)
      assert.equal(sav.observed.unpricedConcludedRuns, 0)
      assert.equal(sav.economics.observedStrategyCost, 0.007)
      assert.equal(sav.economics.observedStrategyCurrency, 'EUR')
      assert.equal(sav.economics.effectiveStrategyCost, 0.007)
    }
  } finally { env.cleanup() }
})

test('REV11-01(unit): task con valuta incompatibile esclusi dal confronto, preservati quelli nella stessa valuta', async () => {
  const env = makeTempEnv()
  try {
    savePricingConfig({
      currency: 'USD',
      versions: [
        { provider: 'usdprov', model: 'work-usd', currency: 'USD', input_per_m: 10.0, output_per_m: 10.0, valid_from: '2026-01-01T00:00:00.000Z' },
        { provider: 'usdprov', model: 'base-usd', currency: 'USD', input_per_m: 20.0, output_per_m: 20.0, valid_from: '2026-01-01T00:00:00.000Z' },
        { provider: 'eurprov', model: 'work-eur', currency: 'EUR', input_per_m: 10.0, output_per_m: 10.0, valid_from: '2026-01-01T00:00:00.000Z' },
      ],
    }, env.codexHome)
    const ctx = buildCostContext(null, env.codexHome)
    const row = (runId, provider, model, currency) => ({
      run_id: runId, allocatedRunId: runId, source: 'codex-native', attribution_status: 'run',
      provider, model, effort: 'medium', at: '2026-12-18T10:00:00.000Z', input_tokens: 50, output_tokens: 50, total_tokens: 100,
    })
    const sim = simulateSavings(
      [row('E1', 'eurprov', 'work-eur', 'EUR'), row('U1', 'usdprov', 'work-usd', 'USD'), row('U2', 'usdprov', 'work-usd', 'USD')],
      ctx,
      'usdprov-base-usd',
      {
        mode: 'per_verified_task',
        taskContext: {
          verifiedTasks: 3, costedVerifiedTasks: 3, costedStrategyTasks: 3,
          runStatusById: { E1: 'verified', U1: 'verified', U2: 'verified' },
        },
      }
    )
    assert.equal(sim.comparisonAvailable, true)
    assert.equal(sim.comparisonCurrency, 'USD', 'Preserva i task confrontabili nella valuta della baseline')
    assert.equal(sim.comparableRuns, 2, 'Il task E1 in EUR è escluso dal confronto')
    assert.equal(sim.comparableVerifiedTasks, 2)
    assert.equal(sim.comparableActualCostPerVerifiedTask, 0.001)
    assert.equal(sim.comparableBaselineCostPerVerifiedTask, 0.002)
    assert.equal(sim.savingsAbsolute, 0.001)
    assert.equal(sim.savingsPct, 50)
    assert.equal(sim.excludedForCurrencyRuns, 1)
    assert.equal(sim.currencyMismatch, true)
    assert.equal(sim.observedCurrency, 'MIXED')
    assert.equal(sim.observedCostPerVerifiedTask, null)
  } finally { env.cleanup() }
})

test('REV11-02/T04-T05: costo effettivo N/D se un esecuzione conclusa (interruzione o fallimento) non ha prezzo', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    savePricingConfig({
      currency: 'EUR',
      versions: [
        // Prezzo Luna valido solo fino al 15 dicembre: il task interrotto del 18 dicembre resta senza prezzo.
        { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z', valid_to: '2026-12-15T23:59:59.000Z' },
      ],
    }, env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    // Task A: verificato e valorizzato (400 token Luna = 0,0056 EUR).
    const rA = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r11-02-sA' })
    runCli(['event', rA.run, String(rA.rev), 'verified', '--worker-thread=r11-02-wA'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r11-02-sA' })
    // Task B: interrotto definitivamente, con telemetria ma senza prezzo.
    const rB = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r11-02-sB' })
    runCli(['event', rB.run, String(rB.rev), 'stop', '--worker-thread=r11-02-wB'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r11-02-sB' })

    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    fs.writeFileSync(join(sessDir, 'r11-02-wA.jsonl'), [
      JSON.stringify({ timestamp: '2026-12-10T10:00:00.000Z', type: 'session_meta', payload: { id: 'r11-02-wA', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: '2026-12-10T10:00:00.000Z', type: 'token_usage_record', payload: { response_id: 'r1102-a', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 200, output_tokens: 200, total_tokens: 400 } } }),
    ].join('\n') + '\n', 'utf8')
    fs.writeFileSync(join(sessDir, 'r11-02-wB.jsonl'), [
      JSON.stringify({ timestamp: '2026-12-18T10:00:00.000Z', type: 'session_meta', payload: { id: 'r11-02-wB', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: '2026-12-18T10:00:00.000Z', type: 'token_usage_record', payload: { response_id: 'r1102-b', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 50, output_tokens: 50, total_tokens: 100 } } }),
    ].join('\n') + '\n', 'utf8')

    await runFullSync(env.codexHome, [env.projectA])
    const savings = runCli(['analytics', 'savings', '--mode=per_verified_task', '--baseline=luna-medium'], { cwd: env.projectA, codexHome: env.codexHome })
    const comp = savings.comparisons.find(c => c.baseline === 'luna-medium')
    const models = runCli(['analytics', 'models'], { cwd: env.projectA, codexHome: env.codexHome })
    const lunaRow = models.items.find(m => m.model === 'gpt-6-luna' && m.effort === 'medium' && m.stage === 'initial')

    // T04: successo valorizzato + interruzione senza prezzo.
    assert.equal(savings.economics.executedAttempts, 2)
    assert.equal(savings.economics.attemptsWithTelemetry, 2)
    assert.equal(savings.economics.fullyCostedAttempts, 1)
    assert.equal(savings.economics.attemptCoveragePct, 50)
    assert.equal(savings.economics.verifiedTasks, 1)
    assert.equal(savings.economics.costedVerifiedTasks, 1)
    assert.equal(savings.economics.verifiedTaskCoveragePct, 100, 'I task verificati sono tutti valorizzati')
    assert.equal(savings.economics.concludedTasks, 2)
    assert.equal(savings.economics.costedStrategyTasks, 1)
    assert.equal(savings.economics.unpricedConcludedRuns, 1)
    assert.equal(savings.economics.strategyCoveragePct, 50, 'Solo 1 delle 2 esecuzioni concluse è valorizzata')
    assert.equal(savings.economics.observedStrategyCost, 0.0056)
    assert.equal(savings.economics.observedStrategyCurrency, 'EUR')
    assert.equal(savings.economics.effectiveStrategyCost, null, 'Costo effettivo N/D con un esecuzione conclusa non valorizzata')
    assert.equal(savings.economics.strategyCost, 0.0056, 'Il costo osservato noto resta disponibile')
    assert.equal(comp.observedStrategyCost, 0.0056)
    assert.equal(comp.observedCurrency, 'EUR')
    assert.equal(comp.observedCostPerVerifiedTask, 0.0056)
    assert.equal(comp.effectiveCostPerVerifiedTask, null)
    assert.equal(comp.verifiedTaskCoveragePct, 100)
    assert.equal(comp.strategyCoveragePct, 50)
    assert.equal(comp.unpricedConcludedRuns, 1)
    assert.equal(savings.observed.strategyCost, 0.0056)
    assert.equal(savings.observed.currency, 'EUR')
    assert.equal(savings.observed.costPerVerifiedTask, 0.0056)
    assert.equal(savings.observed.effectiveStrategyCost, null)
    assert.equal(savings.observed.effectiveCostPerVerifiedTask, null)
    assert.equal(savings.observed.strategyCoveragePct, 50)
    assert.equal(savings.observed.unpricedConcludedRuns, 1)

    // Modelli: stessa regola per la strategia Luna medium.
    assert.equal(lunaRow.strategyCostPerVerifiedTask, 0.0056)
    assert.equal(lunaRow.observedStrategyCostPerVerifiedTask, 0.0056)
    assert.equal(lunaRow.effectiveStrategyCostPerVerifiedTask, null)
    assert.equal(lunaRow.strategyConcludedTasks, 2)
    assert.equal(lunaRow.strategyCostedConcludedTasks, 1)
    assert.equal(lunaRow.strategyCoveragePct, 50)
    assert.equal(lunaRow.strategyCostCoveragePct, 50)
    assert.equal(lunaRow.verifiedTaskCoveragePct, 100)
    assert.equal(lunaRow.unpricedConcludedRuns, 1)
    assert.equal(lunaRow.observedStrategyCost, 0.0056)
    assert.equal(lunaRow.observedStrategyCurrency, 'EUR')
    assert.equal(lunaRow.effectiveStrategyCost, null)
    assert.equal(lunaRow.strategyBreakdown.effectiveStrategyCost, null)
    assert.equal(lunaRow.strategyBreakdown.strategyCoveragePct, 50)

    // Esportazioni: JSON e CSV portano gli stessi indicatori.
    const expJson = runCli(['analytics', 'export', 'json'], { cwd: env.projectA, codexHome: env.codexHome })
    const expRow = expJson.models.items.find(m => m.model === 'gpt-6-luna' && m.effort === 'medium' && m.stage === 'initial')
    assert.equal(expRow.effectiveStrategyCostPerVerifiedTask, null)
    assert.equal(expRow.strategyCoveragePct, 50)
    assert.equal(expJson.overview.kpis.strategyCoveragePct, 50)
    assert.equal(expJson.overview.kpis.effectiveStrategyCost, null)
    assert.equal(expJson.overview.kpis.unpricedConcludedRuns, 1)
    const csvRes = spawnSync(process.execPath, [CLI_PATH, 'analytics', 'export', 'csv'], {
      cwd: env.projectA, env: { ...process.env, CODEX_HOME: env.codexHome, CODEX_THREAD_ID: '' }, encoding: 'utf8',
    })
    assert.equal(csvRes.status, 0, csvRes.stderr)
    assert.ok(csvRes.stdout.includes('strategy_coverage_pct'))
    assert.ok(csvRes.stdout.includes('effective_strategy_cost_per_verified_task'))
    assert.ok(csvRes.stdout.includes('strategy_unpriced_concluded_runs'))

    // T05: aggiunge un fallimento concluso senza prezzo -> copertura strategia < 100%.
    const raw = new DatabaseSync(paths.db)
    const nowIso = new Date().toISOString()
    raw.prepare("INSERT INTO runs (run_id, profile, role, category, status, started_at, updated_at, finished_at) VALUES ('r11-02-fail', 'Adaptive', 'develop', 'coding', 'failed', ?, ?, ?)").run(nowIso, nowIso, nowIso)
    raw.prepare("INSERT INTO attempts (run_id, attempt, stage, provider, planned_model, planned_effort, observed_model, observed_effort, attribution_source, confidence, outcome, execution_status, source_scope) VALUES ('r11-02-fail', 1, 'initial', 'openai', 'gpt-6-luna', 'medium', 'gpt-6-luna', 'medium', 'codex-native', 'verified', 'failed', 'executed', 'project')").run()
    raw.close()
    const savingsFail = runCli(['analytics', 'savings', '--mode=per_verified_task', '--baseline=luna-medium'], { cwd: env.projectA, codexHome: env.codexHome })
    const modelsFail = runCli(['analytics', 'models'], { cwd: env.projectA, codexHome: env.codexHome })
    const lunaFail = modelsFail.items.find(m => m.model === 'gpt-6-luna' && m.effort === 'medium' && m.stage === 'initial')
    assert.equal(savingsFail.economics.concludedTasks, 3)
    assert.equal(savingsFail.economics.costedStrategyTasks, 1)
    assert.equal(savingsFail.economics.unpricedConcludedRuns, 2)
    assert.equal(savingsFail.economics.strategyCoveragePct, 33.3)
    assert.equal(savingsFail.economics.verifiedTaskCoveragePct, 100)
    assert.equal(savingsFail.economics.effectiveStrategyCost, null)
    assert.equal(savingsFail.economics.observedStrategyCost, 0.0056)
    assert.equal(lunaFail.strategyConcludedTasks, 3)
    assert.equal(lunaFail.strategyCostedConcludedTasks, 1)
    assert.equal(lunaFail.strategyCoveragePct, 33.3)
    assert.equal(lunaFail.unpricedConcludedRuns, 2)
    assert.equal(lunaFail.effectiveStrategyCostPerVerifiedTask, null)
    assert.equal(lunaFail.observedStrategyCostPerVerifiedTask, 0.0056)
  } finally { env.cleanup() }
})

test('REV11-03/T06: solo interruzioni confrontabili -> risparmio percentuale N/D (mai 50% con importi N/D)', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    const tOld = '2026-12-10T10:00:00.000Z'
    const tNew = '2026-12-18T10:00:00.000Z'
    savePricingConfig({
      currency: 'EUR',
      versions: [
        { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z' },
        { provider: 'openai', model: 'gpt-6.2-sol', currency: 'EUR', input_per_m: 28.0, output_per_m: 28.0, valid_from: '2026-12-15T00:00:00.000Z' },
      ],
    }, env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    // Task A: verificato ma parzialmente confrontabile (la prima richiesta è precedente al listino Sol).
    const rA = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r11-03-sA' })
    runCli(['event', rA.run, String(rA.rev), 'verified', '--worker-thread=r11-03-wA'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r11-03-sA' })
    // Task B: interrotto ma completamente confrontabile.
    const rB = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r11-03-sB' })
    runCli(['event', rB.run, String(rB.rev), 'stop', '--worker-thread=r11-03-wB'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r11-03-sB' })

    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    fs.writeFileSync(join(sessDir, 'r11-03-wA.jsonl'), [
      JSON.stringify({ timestamp: tOld, type: 'session_meta', payload: { id: 'r11-03-wA', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: tOld, type: 'token_usage_record', payload: { response_id: 'r1103-a1', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 } } }),
      JSON.stringify({ timestamp: tNew, type: 'token_usage_record', payload: { response_id: 'r1103-a2', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 } } }),
    ].join('\n') + '\n', 'utf8')
    fs.writeFileSync(join(sessDir, 'r11-03-wB.jsonl'), [
      JSON.stringify({ timestamp: tNew, type: 'session_meta', payload: { id: 'r11-03-wB', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: tNew, type: 'token_usage_record', payload: { response_id: 'r1103-b1', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 50, output_tokens: 50, total_tokens: 100 } } }),
    ].join('\n') + '\n', 'utf8')

    await runFullSync(env.codexHome, [env.projectA])
    const savSol = runCli(['analytics', 'savings', '--mode=per_verified_task', '--baseline=sol-medium'], { cwd: env.projectA, codexHome: env.codexHome })
    const savLuna = runCli(['analytics', 'savings', '--mode=per_verified_task', '--baseline=luna-medium'], { cwd: env.projectA, codexHome: env.codexHome })
    const cSol = savSol.comparisons.find(c => c.baseline === 'sol-medium')
    const cLuna = savLuna.comparisons.find(c => c.baseline === 'luna-medium')

    assert.equal(cSol.verifiedTasks, 1)
    assert.equal(cSol.costedStrategyTasks, 2)
    assert.equal(cSol.comparableRuns, 1, 'Solo il task interrotto è confrontabile')
    assert.equal(cSol.comparableStoppedRuns, 1)
    assert.equal(cSol.comparableFailedRuns, 0)
    assert.equal(cSol.comparableVerifiedTasks, 0, 'Nessun risultato verificato nel campione confrontabile')
    assert.equal(cSol.comparisonAvailable, true)
    assert.equal(cSol.comparableActualCostTotal, 0.0014)
    assert.equal(cSol.comparableBaselineCostTotal, 0.0028)
    assert.equal(cSol.comparableSavingsTotal, 0.0014, 'Il risparmio aggregato del campione resta disponibile separatamente')
    assert.equal(cSol.comparableActualCostPerVerifiedTask, null)
    assert.equal(cSol.comparableBaselineCostPerVerifiedTask, null)
    assert.equal(cSol.baselineEquivalent, null)
    assert.equal(cSol.savingsAbsolute, null)
    assert.equal(cSol.savingsPct, null, 'Senza risultati verificati confrontabili il risparmio percentuale è N/D')
    assert.equal(cSol.isCostIncrease, false)
    assert.equal(cSol.comparisonTaskCoveragePct, 50)
    assert.ok(cSol.reason && cSol.reason.includes('Nessun risultato verificato confrontabile'), cSol.reason)
    assert.equal(cSol.observedCurrency, 'EUR')
    assert.equal(cSol.observedCostPerVerifiedTask, 0.007, 'Costo osservato: 0,0056 del verificato + 0,0014 dello stop')
    // Con baseline identica al modello corrente e un risultato verificato confrontabile il 50% torna valido.
    assert.equal(cLuna.comparableRuns, 2)
    assert.equal(cLuna.comparableVerifiedTasks, 1)
    assert.equal(cLuna.savingsPct, 0)
    assert.equal(cLuna.savingsAbsolute, 0)
  } finally { env.cleanup() }
})

test('REV11-04/T07-T08: stesso percorso su provider distinti produce due strategie separate in Modelli e Raccomandazioni', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    savePricingConfig({
      currency: 'USD',
      versions: [
        { provider: 'opencode-go', model: 'deepseek-v4.1-flash', currency: 'USD', input_per_m: 10.0, output_per_m: 10.0, valid_from: '2026-01-01T00:00:00.000Z' },
        { provider: 'openrouter', model: 'deepseek-v4.1-flash', currency: 'USD', input_per_m: 20.0, output_per_m: 20.0, valid_from: '2026-01-01T00:00:00.000Z' },
      ],
    }, env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    const rA = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r11-04-sA' })
    runCli(['event', rA.run, String(rA.rev), 'verified', '--worker-thread=r11-04-wA'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r11-04-sA' })
    const rB = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r11-04-sB' })
    runCli(['event', rB.run, String(rB.rev), 'verified', '--worker-thread=r11-04-wB'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r11-04-sB' })

    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    const t0 = new Date().toISOString()
    const t1 = new Date(Date.now() + 1000).toISOString()
    // Task A: stesso modello/effort su OpenCode Go (medium -> high).
    fs.writeFileSync(join(sessDir, 'r11-04-wA.jsonl'), [
      JSON.stringify({ timestamp: t0, type: 'session_meta', payload: { id: 'r11-04-wA', cwd: env.projectA, model_provider: 'opencode-go' } }),
      JSON.stringify({ timestamp: t0, type: 'token_usage_record', payload: { response_id: 'r1104-a1', model: 'deepseek-v4.1-flash', effort: 'medium', usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 } } }),
      JSON.stringify({ timestamp: t1, type: 'token_usage_record', payload: { response_id: 'r1104-a2', model: 'deepseek-v4.1-flash', effort: 'high', usage: { input_tokens: 25, output_tokens: 25, total_tokens: 50 } } }),
    ].join('\n') + '\n', 'utf8')
    // Task B: stesso modello/effort su OpenRouter (medium -> high).
    fs.writeFileSync(join(sessDir, 'r11-04-wB.jsonl'), [
      JSON.stringify({ timestamp: t0, type: 'session_meta', payload: { id: 'r11-04-wB', cwd: env.projectA, model_provider: 'openrouter' } }),
      JSON.stringify({ timestamp: t0, type: 'token_usage_record', payload: { response_id: 'r1104-b1', model: 'deepseek-v4.1-flash', effort: 'medium', usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 } } }),
      JSON.stringify({ timestamp: t1, type: 'token_usage_record', payload: { response_id: 'r1104-b2', model: 'deepseek-v4.1-flash', effort: 'high', usage: { input_tokens: 25, output_tokens: 25, total_tokens: 50 } } }),
    ].join('\n') + '\n', 'utf8')

    await runFullSync(env.codexHome, [env.projectA])
    const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
    try {
      for (const runId of [rA.run, rB.run]) {
        const att = db.prepare('SELECT confidence FROM attempts WHERE run_id = ? AND attempt = 1').get(runId)
        assert.equal(att.confidence, 'mixed_efforts')
      }
    } finally { db.close() }

    const pathA = 'opencode-go · deepseek-v4.1-flash · medium → opencode-go · deepseek-v4.1-flash · high'
    const pathB = 'openrouter · deepseek-v4.1-flash · medium → openrouter · deepseek-v4.1-flash · high'
    const models = runCli(['analytics', 'models'], { cwd: env.projectA, codexHome: env.codexHome })
    assert.equal(models.mixedStrategies.length, 2, `Attese 2 strategie distinte: ${JSON.stringify(models.mixedStrategies)}`)
    const mA = models.mixedStrategies.find(ms => ms.strategyPath === pathA)
    const mB = models.mixedStrategies.find(ms => ms.strategyPath === pathB)
    assert.ok(mA && mB, `Etichette con provider attese: ${models.mixedStrategies.map(ms => ms.strategyPath).join(' | ')}`)
    assert.notEqual(mA.strategyKey, mB.strategyKey)
    assert.deepEqual(mA.strategySteps.map(s => s.provider), ['opencode-go', 'opencode-go'])
    assert.deepEqual(mB.strategySteps.map(s => s.provider), ['openrouter', 'openrouter'])
    assert.equal(mA.tasks, 1)
    assert.equal(mB.tasks, 1)
    assert.equal(mA.verifiedTasks, 1)
    assert.equal(mB.verifiedTasks, 1)
    assert.equal(mA.tokens, 250)
    assert.equal(mB.tokens, 250)
    assert.equal(mA.observedStrategyCostPerVerifiedTask, 0.0025)
    assert.equal(mB.observedStrategyCostPerVerifiedTask, 0.005)
    assert.equal(mA.effectiveStrategyCostPerVerifiedTask, 0.0025)
    assert.equal(mB.effectiveStrategyCostPerVerifiedTask, 0.005)

    const recs = runCli(['analytics', 'recommendations', '--project'], { cwd: env.projectA, codexHome: env.codexHome })
    assert.equal(recs.mixedStrategies.length, 2, `Attesi 2 gruppi distinti nelle raccomandazioni: ${JSON.stringify(recs.mixedStrategies)}`)
    const rA2 = recs.mixedStrategies.find(ms => ms.path === pathA)
    const rB2 = recs.mixedStrategies.find(ms => ms.path === pathB)
    assert.ok(rA2 && rB2, `Percorsi distinti attesi nelle raccomandazioni: ${recs.mixedStrategies.map(ms => ms.path).join(' | ')}`)
    assert.equal(rA2.samples, 1)
    assert.equal(rB2.samples, 1)
    assert.notEqual(rA2.strategyKey, rB2.strategyKey)
    assert.deepEqual(rA2.strategySteps.map(s => s.provider), ['opencode-go', 'opencode-go'])
    assert.deepEqual(rB2.strategySteps.map(s => s.provider), ['openrouter', 'openrouter'])
  } finally { env.cleanup() }
})

test('REV11-02(miste): strategia mista con un esecuzione conclusa non valorizzata resta con costo effettivo N/D e copertura 50%', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    savePricingConfig({
      currency: 'EUR',
      versions: [
        // Prezzo Luna valido solo fino al 15 dicembre: il task interrotto del 18 dicembre ha telemetria ma nessun prezzo.
        { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z', valid_to: '2026-12-15T23:59:59.000Z' },
      ],
    }, env.codexHome)
    saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: true, codexRouter: false } }, env.codexHome)
    runCli(['init', 'global'], { cwd: env.projectA, codexHome: env.codexHome })

    // Task A: verificato, strategia mista Luna medium -> high interamente valorizzata (250 token = 0,0035 EUR).
    const rA = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r11-02m-sA' })
    runCli(['event', rA.run, String(rA.rev), 'verified', '--worker-thread=r11-02m-wA'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r11-02m-sA' })
    // Task B: interrotto, stessa strategia mista Luna medium -> high ma senza prezzo.
    const rB = runCli(['start', 'develop', 'simple', 'public', 'low', 'coding'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r11-02m-sB' })
    runCli(['event', rB.run, String(rB.rev), 'stop', '--worker-thread=r11-02m-wB'], { cwd: env.projectA, codexHome: env.codexHome, threadId: 'r11-02m-sB' })

    const sessDir = join(paths.sessionsDir, '2026', '12')
    fs.mkdirSync(sessDir, { recursive: true })
    fs.writeFileSync(join(sessDir, 'r11-02m-wA.jsonl'), [
      JSON.stringify({ timestamp: '2026-12-10T10:00:00.000Z', type: 'session_meta', payload: { id: 'r11-02m-wA', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: '2026-12-10T10:00:00.000Z', type: 'token_usage_record', payload: { response_id: 'r1102m-a1', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 } } }),
      JSON.stringify({ timestamp: '2026-12-10T10:00:01.000Z', type: 'token_usage_record', payload: { response_id: 'r1102m-a2', model: 'gpt-6-luna', effort: 'high', usage: { input_tokens: 25, output_tokens: 25, total_tokens: 50 } } }),
    ].join('\n') + '\n', 'utf8')
    fs.writeFileSync(join(sessDir, 'r11-02m-wB.jsonl'), [
      JSON.stringify({ timestamp: '2026-12-18T10:00:00.000Z', type: 'session_meta', payload: { id: 'r11-02m-wB', cwd: env.projectA, model_provider: 'openai' } }),
      JSON.stringify({ timestamp: '2026-12-18T10:00:00.000Z', type: 'token_usage_record', payload: { response_id: 'r1102m-b1', model: 'gpt-6-luna', effort: 'medium', usage: { input_tokens: 100, output_tokens: 100, total_tokens: 200 } } }),
      JSON.stringify({ timestamp: '2026-12-18T10:00:01.000Z', type: 'token_usage_record', payload: { response_id: 'r1102m-b2', model: 'gpt-6-luna', effort: 'high', usage: { input_tokens: 25, output_tokens: 25, total_tokens: 50 } } }),
    ].join('\n') + '\n', 'utf8')

    await runFullSync(env.codexHome, [env.projectA])
    const models = runCli(['analytics', 'models'], { cwd: env.projectA, codexHome: env.codexHome })
    assert.equal(models.mixedStrategies.length, 1)
    const ms = models.mixedStrategies[0]
    assert.equal(ms.strategyPath, 'gpt-6-luna medium → gpt-6-luna high')
    assert.equal(ms.tasks, 2)
    assert.equal(ms.verifiedTasks, 1)
    assert.equal(ms.costedVerifiedTasks, 1)
    assert.equal(ms.concludedTasks, 2)
    assert.equal(ms.costedConcludedTasks, 1)
    assert.equal(ms.unpricedConcludedRuns, 1)
    assert.equal(ms.strategyCoveragePct, 50)
    assert.equal(ms.observedStrategyCost, 0.0035)
    assert.equal(ms.observedStrategyCostPerVerifiedTask, 0.0035)
    assert.equal(ms.effectiveStrategyCostPerVerifiedTask, null, 'Un esecuzione conclusa senza prezzo rende N/D il costo effettivo della strategia mista')

    const savings = runCli(['analytics', 'savings', '--mode=per_verified_task', '--baseline=luna-medium'], { cwd: env.projectA, codexHome: env.codexHome })
    assert.equal(savings.economics.concludedTasks, 2)
    assert.equal(savings.economics.costedStrategyTasks, 1)
    assert.equal(savings.economics.unpricedConcludedRuns, 1)
    assert.equal(savings.economics.strategyCoveragePct, 50)
    assert.equal(savings.economics.observedStrategyCost, 0.0035)
    assert.equal(savings.economics.effectiveStrategyCost, null)
    const comp = savings.comparisons.find(c => c.baseline === 'luna-medium')
    assert.equal(comp.observedCostPerVerifiedTask, 0.0035)
    assert.equal(comp.effectiveCostPerVerifiedTask, null)
    assert.equal(comp.strategyCoveragePct, 50)
    assert.equal(comp.unpricedConcludedRuns, 1)
  } finally { env.cleanup() }
})

// ==================== REV12 — Test-first regression suite ====================

function round6(v) {
  return v === null || v === undefined ? null : Math.round(v * 1e6) / 1e6
}

function approx(actual, expected, eps = 1e-9) {
  assert.ok(Number.isFinite(actual), `Valore non finito: ${actual}`)
  assert.ok(Math.abs(actual - expected) <= eps, `Atteso ${expected}, ottenuto ${actual}`)
}

function insertRunRow(db, {
  runId, status = 'verified', projectId = null, role = 'develop', category = 'coding',
  risk = 0, score = 2, startedAt = '2026-12-19T10:00:00.000Z', finishedAt = startedAt,
}) {
  db.prepare(`
    INSERT INTO runs (
      run_id, project_id, profile, role, category, risk, score, effective_level,
      started_at, updated_at, finished_at, status, total_attempts
    ) VALUES (?, ?, 'Adaptive', ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `).run(runId, projectId, role, category, risk, score, score, startedAt, finishedAt, finishedAt, status)
}

function insertAttemptRow(db, {
  runId, attempt = 1, stage = 'initial', provider = 'openai', model,
  effort = 'medium', outcome = 'autonomous', confidence = 'verified',
  executionStatus = 'executed', plannedModel = model, plannedEffort = effort,
  observedModel = model, observedEffort = effort,
}) {
  db.prepare(`
    INSERT INTO attempts (
      run_id, attempt, stage, provider, planned_model, planned_effort,
      observed_model, observed_effort, outcome, execution_status,
      attribution_source, confidence, source_scope
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'codex-native', ?, 'project')
  `).run(runId, attempt, stage, provider, plannedModel, plannedEffort, observedModel, observedEffort, outcome, executionStatus, confidence)
}

function insertUsageRow(db, {
  id, runId, attempt = 1, provider, model, effort = 'medium', at,
  inputTokens = 50, outputTokens = 50, projectId = null, threadId = null,
}) {
  const total = inputTokens + outputTokens
  db.prepare(`
    INSERT INTO usage (
      id, source, granularity, project_id, thread_id, run_id, attempt, at,
      provider, model, effort, input_tokens, output_tokens, total_tokens,
      attribution_status, dedup_key
    ) VALUES (?, 'codex-native', 'request', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'run', ?)
  `).run(id, projectId, threadId, runId, attempt, at, provider, model, effort, inputTokens, outputTokens, total, `dk-${id}`)
}

test('REV12-01/T01-T03: percorso strategico completo per run, nessuna doppia attribuzione e più recuperi misti', async () => {
  const env = makeTempEnv()
  try {
    savePricingConfig({
      currency: 'EUR',
      versions: [
        { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z' },
        { provider: 'openai', model: 'gpt-6.3-astra', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z' },
        { provider: 'openai', model: 'gpt-6.2-sol', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z' },
      ],
    }, env.codexHome)
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      const base = '2026-12-19T10:00:00.000Z'
      const ts = offset => new Date(Date.parse(base) + offset * 1000).toISOString()

      // T01: tentativo iniziale ordinario fallito + recupero misto low -> high riuscito.
      insertRunRow(db, { runId: 'r12-t01', startedAt: base })
      insertAttemptRow(db, { runId: 'r12-t01', attempt: 1, stage: 'initial', model: 'gpt-6-luna', effort: 'medium', outcome: 'failed' })
      insertAttemptRow(db, { runId: 'r12-t01', attempt: 2, stage: 'replacement', model: 'gpt-6-luna', effort: 'medium', outcome: 'assisted', confidence: 'mixed_efforts' })
      insertUsageRow(db, { id: 'u12-t01-1', runId: 'r12-t01', attempt: 1, provider: 'openai', model: 'gpt-6-luna', effort: 'medium', at: ts(0), inputTokens: 100, outputTokens: 100 })
      insertUsageRow(db, { id: 'u12-t01-2', runId: 'r12-t01', attempt: 2, provider: 'openai', model: 'gpt-6-luna', effort: 'low', at: ts(1), inputTokens: 50, outputTokens: 50 })
      insertUsageRow(db, { id: 'u12-t01-3', runId: 'r12-t01', attempt: 2, provider: 'openai', model: 'gpt-6-luna', effort: 'high', at: ts(2), inputTokens: 50, outputTokens: 50 })

      // T02: tentativo iniziale misto + recupero ordinario con un terzo modello.
      insertRunRow(db, { runId: 'r12-t02', startedAt: base })
      insertAttemptRow(db, { runId: 'r12-t02', attempt: 1, stage: 'initial', model: 'gpt-6-luna', effort: 'medium', outcome: 'failed', confidence: 'mixed_models' })
      insertAttemptRow(db, { runId: 'r12-t02', attempt: 2, stage: 'replacement', model: 'gpt-6.2-sol', effort: 'medium', outcome: 'assisted' })
      insertUsageRow(db, { id: 'u12-t02-1', runId: 'r12-t02', attempt: 1, provider: 'openai', model: 'gpt-6-luna', effort: 'medium', at: ts(10), inputTokens: 50, outputTokens: 50 })
      insertUsageRow(db, { id: 'u12-t02-2', runId: 'r12-t02', attempt: 1, provider: 'openai', model: 'gpt-6.3-astra', effort: 'high', at: ts(11), inputTokens: 50, outputTokens: 50 })
      insertUsageRow(db, { id: 'u12-t02-3', runId: 'r12-t02', attempt: 2, provider: 'openai', model: 'gpt-6.2-sol', effort: 'medium', at: ts(12), inputTokens: 50, outputTokens: 50 })

      // T03: due recuperi misti successivi nella stessa esecuzione.
      insertRunRow(db, { runId: 'r12-t03', startedAt: base })
      insertAttemptRow(db, { runId: 'r12-t03', attempt: 1, stage: 'initial', model: 'gpt-6-luna', effort: 'medium', outcome: 'failed' })
      insertAttemptRow(db, { runId: 'r12-t03', attempt: 2, stage: 'replacement', model: 'gpt-6-luna', effort: 'medium', outcome: 'assisted', confidence: 'mixed_efforts' })
      insertAttemptRow(db, { runId: 'r12-t03', attempt: 3, stage: 'replacement', model: 'gpt-6-luna', effort: 'medium', outcome: 'autonomous', confidence: 'mixed_models' })
      insertUsageRow(db, { id: 'u12-t03-1', runId: 'r12-t03', attempt: 1, provider: 'openai', model: 'gpt-6-luna', effort: 'medium', at: ts(20), inputTokens: 100, outputTokens: 100 })
      insertUsageRow(db, { id: 'u12-t03-2', runId: 'r12-t03', attempt: 2, provider: 'openai', model: 'gpt-6-luna', effort: 'low', at: ts(21), inputTokens: 50, outputTokens: 50 })
      insertUsageRow(db, { id: 'u12-t03-3', runId: 'r12-t03', attempt: 2, provider: 'openai', model: 'gpt-6-luna', effort: 'high', at: ts(22), inputTokens: 50, outputTokens: 50 })
      insertUsageRow(db, { id: 'u12-t03-4', runId: 'r12-t03', attempt: 3, provider: 'openai', model: 'gpt-6-luna', effort: 'low', at: ts(23), inputTokens: 50, outputTokens: 50 })
      insertUsageRow(db, { id: 'u12-t03-5', runId: 'r12-t03', attempt: 3, provider: 'openai', model: 'gpt-6.3-astra', effort: 'medium', at: ts(24), inputTokens: 50, outputTokens: 50 })

      const ctx = buildCostContext(db, env.codexHome)
      const models = getModels(db, parseFilters({}), ctx)
      const byPath = path => models.mixedStrategies.find(ms => ms.strategyPath === path)

      const p1 = byPath('gpt-6-luna medium → gpt-6-luna low → gpt-6-luna high')
      assert.ok(p1, `T01: percorso completo mancante: ${models.mixedStrategies.map(ms => ms.strategyPath)}`)
      assert.equal(p1.tasks, 1)
      assert.equal(p1.verifiedTasks, 1)
      assert.equal(p1.tokens, 400)
      approx(p1.observedStrategyCost, 0.0056)

      const p2 = byPath('gpt-6-luna medium → gpt-6.3-astra high → gpt-6.2-sol medium')
      assert.ok(p2, `T02: percorso completo mancante: ${models.mixedStrategies.map(ms => ms.strategyPath)}`)
      assert.equal(p2.tasks, 1)
      assert.equal(p2.tokens, 300)
      approx(p2.observedStrategyCost, 0.0042)

      const p3 = byPath('gpt-6-luna medium → gpt-6-luna low → gpt-6-luna high → gpt-6-luna low → gpt-6.3-astra medium')
      assert.ok(p3, `T03: percorso completo mancante: ${models.mixedStrategies.map(ms => ms.strategyPath)}`)
      assert.equal(p3.tasks, 1, 'Più recuperi misti dello stesso run restano una sola esecuzione')
      assert.equal(p3.tokens, 600)
      approx(p3.observedStrategyCost, 0.0084)

      const ordinaryTotal = models.items
        .filter(m => m.stage === 'initial')
        .reduce((sum, m) => sum + (m.observedStrategyCost || 0), 0)
      const mixedTotal = models.mixedStrategies.reduce((sum, ms) => sum + (ms.observedStrategyCost || 0), 0)
      approx(ordinaryTotal, 0, 1e-12)
      approx(ordinaryTotal + mixedTotal, models.economics.observedStrategyCost)
      approx(mixedTotal, 0.0056 + 0.0042 + 0.0084)
      assert.equal(models.economics.observedStrategyCurrency, 'EUR')
      const totalTokens = models.mixedStrategies.reduce((sum, ms) => sum + ms.tokens, 0)
      assert.equal(totalTokens, 400 + 300 + 600)

      const recs = generateRecommendations(db, { minSamples: 10 })
      assert.equal(recs.items.length, 0, `I run con recuperi misti non devono generare raccomandazioni ordinarie: ${JSON.stringify(recs.items)}`)
      assert.equal(recs.mixedStrategies.length, 3)
      for (const ms of recs.mixedStrategies) {
        assert.equal(ms.samples, 1, `Ogni run deve contare una sola volta in ${ms.path}`)
        assert.ok(recs.mixedStrategies.some(x => x.path === p1.strategyPath || x.path === p2.strategyPath || x.path === p3.strategyPath))
      }
      assert.ok(recs.mixedStrategies.some(x => x.path === p1.strategyPath))
      assert.ok(recs.mixedStrategies.some(x => x.path === p2.strategyPath))
      assert.ok(recs.mixedStrategies.some(x => x.path === p3.strategyPath))
    } finally {
      db.close()
    }
  } finally { env.cleanup() }
})

test('REV12-02/T04-T05: task multivaluta conserva tutti gli importi e riconcilia strategia ordinaria e mista', async () => {
  const env = makeTempEnv()
  try {
    savePricingConfig({
      currency: 'USD',
      versions: [
        { provider: 'eurprov', model: 'work-eur', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z' },
        { provider: 'usdprov', model: 'work-usd', currency: 'USD', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z' },
      ],
    }, env.codexHome)
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      const base = '2026-12-19T10:00:00.000Z'
      const ts = offset => new Date(Date.parse(base) + offset * 1000).toISOString()

      // Task A: richieste EUR + USD nello stesso tentativo (0,0028 EUR + 0,0056 USD).
      insertRunRow(db, { runId: 'r12-a', startedAt: base })
      insertAttemptRow(db, { runId: 'r12-a', attempt: 1, provider: 'eurprov', model: 'work-eur', outcome: 'autonomous', confidence: 'mixed_models' })
      insertUsageRow(db, { id: 'u12-a-eur', runId: 'r12-a', provider: 'eurprov', model: 'work-eur', at: ts(0), inputTokens: 100, outputTokens: 100 })
      insertUsageRow(db, { id: 'u12-a-usd', runId: 'r12-a', provider: 'usdprov', model: 'work-usd', at: ts(1), inputTokens: 200, outputTokens: 200 })
      // Task B: esecuzione monovaluta EUR (0,0014 EUR).
      insertRunRow(db, { runId: 'r12-b', startedAt: base })
      insertAttemptRow(db, { runId: 'r12-b', attempt: 1, provider: 'eurprov', model: 'work-eur', outcome: 'autonomous' })
      insertUsageRow(db, { id: 'u12-b-eur', runId: 'r12-b', provider: 'eurprov', model: 'work-eur', at: ts(2), inputTokens: 50, outputTokens: 50 })

      const ctx = buildCostContext(db, env.codexHome)
      const costs = getCostsView(db, parseFilters({ mode: 'per_verified_task', baseline: 'eurprov-work-eur' }), ctx)
      const eco = costs.economics
      const overview = getOverview(db, parseFilters({}), ctx)

      assert.equal(eco.concludedTasks, 2)
      assert.equal(eco.costedStrategyTasks, 2, 'Il task multivaluta completamente valorizzato non è un task senza costo completo')
      assert.equal(eco.singleCurrencyCostedTasks, 1)
      assert.equal(eco.multiCurrencyCostedTasks, 1)
      assert.equal(eco.unpricedConcludedRuns, 0)
      assert.equal(eco.strategyCoveragePct, 100)
      assert.equal(eco.verifiedTaskCoveragePct, 100)
      assert.equal(eco.observedStrategyCurrency, 'MIXED')
      assert.equal(eco.observedStrategyCost, null)
      assert.equal(eco.strategyCost, null)
      assert.equal(eco.effectiveStrategyCost, null)
      assert.deepEqual(eco.currency, 'MIXED')
      approx(eco.observedStrategyByCurrency.EUR, 0.0042)
      approx(eco.observedStrategyByCurrency.USD, 0.0056)
      approx(eco.byCurrency.EUR, 0.0042)
      approx(eco.byCurrency.USD, 0.0056)
      approx(eco.effectiveStrategyByCurrency.EUR, 0.0042)
      approx(eco.effectiveStrategyByCurrency.USD, 0.0056)
      assert.ok(costs.observed.byCurrency.EUR > 0 && costs.observed.byCurrency.USD > 0)
      assert.equal(costs.observed.strategyCost, null)
      assert.equal(costs.observed.currency, 'MIXED')
      assert.equal(overview.kpis.strategyCost, null)
      assert.equal(overview.kpis.strategyCurrency, 'MIXED')
      approx(overview.kpis.strategyByCurrency.EUR, 0.0042)
      approx(overview.kpis.strategyByCurrency.USD, 0.0056)

      const unitA = costs.taskUnits.find(t => t.runId === 'r12-a')
      const unitB = costs.taskUnits.find(t => t.runId === 'r12-b')
      assert.equal(unitA.costs.pricingStatus, 'fully_priced_multi_currency')
      assert.equal(unitA.costs.knownTotal, null)
      approx(unitA.costs.byCurrency.EUR, 0.0028)
      approx(unitA.costs.byCurrency.USD, 0.0056)
      assert.equal(unitB.costs.pricingStatus, 'fully_priced_single_currency')
      approx(unitB.costs.knownTotal, 0.0014)
      approx(unitB.costs.byCurrency.EUR, 0.0014)

      const comp = costs.comparisons.find(c => c.baseline === 'eurprov-work-eur')
      assert.ok(comp)
      assert.equal(comp.comparisonCurrency, 'EUR')
      assert.equal(comp.comparableRuns, 1, 'Il task multivaluta è escluso dal confronto in una singola valuta')
      assert.equal(comp.currencyMismatch, true)
      approx(comp.comparableActualCostTotal, 0.0014)

      const models = getModels(db, parseFilters({}), ctx)
      const csvOut = toCsv(models.items, [
        { key: 'provider', label: 'provider' },
        { key: 'model', label: 'model' },
        { key: 'strategySingleCurrencyCostedTasks', label: 'strategy_single_currency_costed_tasks' },
        { key: 'strategyMultiCurrencyCostedTasks', label: 'strategy_multi_currency_costed_tasks' },
        { key: 'observedStrategyCurrency', label: 'observed_strategy_currency' },
      ])
      assert.ok(csvOut.includes('strategy_single_currency_costed_tasks'))
      assert.ok(csvOut.includes('strategy_multi_currency_costed_tasks'))
      assert.ok(csvOut.includes('observed_strategy_currency'))
      assert.equal(models.mixedStrategies.length, 1)
      const ms = models.mixedStrategies[0]
      assert.equal(ms.tasks, 1)
      assert.equal(ms.tokens, 600)
      assert.equal(ms.currency, 'MIXED')
      assert.equal(ms.costedConcludedTasks, 1)
      assert.equal(ms.singleCurrencyCostedTasks, 0)
      assert.equal(ms.multiCurrencyCostedTasks, 1)
      assert.equal(ms.unpricedConcludedRuns, 0)
      assert.equal(ms.strategyCoveragePct, 100)
      assert.equal(ms.observedStrategyCost, null)
      approx(ms.observedStrategyByCurrency.EUR, 0.0028)
      approx(ms.observedStrategyByCurrency.USD, 0.0056)
      approx(ms.observedStrategyCostPerVerifiedTaskByCurrency.EUR, 0.0028)
      approx(ms.observedStrategyCostPerVerifiedTaskByCurrency.USD, 0.0056)
      approx(ms.effectiveStrategyByCurrency.EUR, 0.0028)
      approx(ms.effectiveStrategyByCurrency.USD, 0.0056)

      const ordinary = models.items.find(m => m.provider === 'eurprov' && m.model === 'work-eur' && m.effort === 'medium' && m.stage === 'initial')
      assert.ok(ordinary)
      assert.equal(ordinary.strategySingleCurrencyCostedTasks, 1)
      assert.equal(ordinary.strategyMultiCurrencyCostedTasks, 0)
      approx(ordinary.observedStrategyByCurrency.EUR, 0.0014)
      approx(ordinary.effectiveStrategyByCurrency.EUR, 0.0014)

      // Invariante: ordinario + misto per valuta = totale strategico canonico.
      for (const cur of ['EUR', 'USD']) {
        const sum = (ordinary.observedStrategyByCurrency?.[cur] || 0) + (ms.observedStrategyByCurrency?.[cur] || 0)
        approx(sum, eco.observedStrategyByCurrency[cur])
      }
      assert.ok(models.items.every(m => m.provider !== 'usdprov' || m.model !== 'work-usd' || m.stage !== 'initial' || m.observedStrategyCost === null))
    } finally {
      db.close()
    }
  } finally { env.cleanup() }
})

test('REV12-03/T06-T07: raccomandazioni ordinarie separate per provider e fallback adattivo senza contaminazione', async () => {
  const env = makeTempEnv()
  try {
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      const base = '2026-12-19T10:00:00.000Z'
      const ts = offset => new Date(Date.parse(base) + offset * 1000).toISOString()
      let n = 0
      const addRun = ({ runId, provider, outcome, projectId = null }) => {
        insertRunRow(db, { runId, projectId, startedAt: ts(n++), status: 'verified' })
        insertAttemptRow(db, { runId, attempt: 1, provider, model: 'deepseek-v4.1-flash', effort: 'medium', outcome })
      }

      // T06: stesso modello/effort su due provider, 10 campioni ciascuno.
      for (const provider of ['opencode-go', 'openrouter']) {
        for (let i = 0; i < 10; i++) {
          addRun({ runId: `r12-t06-${provider}-${i}`, provider, outcome: i < 3 ? 'assisted' : 'autonomous' })
        }
      }

      const recs = generateRecommendations(db, { minSamples: 10 })
      const high = recs.items.filter(i => i.kind === 'high_recovery')
      assert.equal(high.length, 2, `Attesi due gruppi distinti per provider: ${JSON.stringify(recs.items)}`)
      const go = high.find(i => i.provider === 'opencode-go')
      const or = high.find(i => i.provider === 'openrouter')
      assert.ok(go && or)
      assert.equal(go.evidence.samples, 10)
      assert.equal(or.evidence.samples, 10)
      assert.notEqual(go.id, or.id)
      assert.ok(go.title.includes('opencode-go') && or.title.includes('openrouter'))
      assert.ok(go.summary.includes('opencode-go') && or.summary.includes('openrouter'))
      assert.equal(go.proposedPatch.replaces.provider, 'opencode-go')
      assert.equal(or.proposedPatch.replaces.provider, 'openrouter')
      const simGo = simulateRecommendationReadOnly(db, go)
      assert.equal(simGo.current.samples, 10, 'La simulazione deve usare solo il provider della raccomandazione')
      assert.equal(simGo.tasksAnalyzed, 20)

      // T07: il fallback globale non deve mescolare provider diversi.
      db.prepare(`
        INSERT INTO projects (id, pseudonym, root_hash, display_name, kind, included, created_at, updated_at)
        VALUES ('p12', 'p12', 'h12', 'Progetto REV12', 'folder', 1, ?, ?)
      `).run(base, base)
      insertRunRow(db, { runId: 'p12-project', projectId: 'p12', startedAt: base, status: 'verified' })
      addRun({ runId: 'r12-t07-local-1', provider: 'local-provider', outcome: 'autonomous', projectId: 'p12' })
      addRun({ runId: 'r12-t07-local-2', provider: 'local-provider', outcome: 'autonomous', projectId: 'p12' })
      for (let i = 0; i < 10; i++) {
        addRun({ runId: `r12-t07-global-${i}`, provider: 'global-provider', outcome: 'autonomous' })
      }
      const adaptive = generateRecommendations(db, {
        minSamples: 10, mode: 'adaptive', scope: 'project', projectId: 'p12',
      })
      const local = adaptive.items.find(i => i.provider === 'local-provider')
      assert.ok(local, `Raccomandazione locale attesa: ${JSON.stringify(adaptive.items)}`)
      assert.equal(local.kind, 'insufficient_data')
      assert.equal(local.evidence.samples, 2)
      assert.equal(local.provider, 'local-provider')
      assert.ok(local.evidence.samples < 10, 'Il gruppo globale di un altro provider non deve essere usato come fallback')
      assert.ok(['project', 'global_fallback'].includes(local.dataSource))
      assert.ok(!adaptive.items.some(i => i.provider === 'global-provider' && i.evidence?.samples === 10 && i.scope === 'project'))
    } finally {
      db.close()
    }
  } finally { env.cleanup() }
})

test('REV12-04/T08-T09: copertura richieste coerente con il campione confrontabile e distinta dai listini', async () => {
  const env = makeTempEnv()
  try {
    // T08: una sola richiesta su quattro con listino baseline disponibile -> copertura 25%.
    savePricingConfig({
      currency: 'EUR',
      versions: [
        { provider: 'eurprov', model: 'work-eur', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z' },
        { provider: 'baseprov', model: 'base', currency: 'EUR', input_per_m: 28.0, output_per_m: 28.0, valid_from: '2026-12-15T00:00:00.000Z' },
      ],
    }, env.codexHome)
    const ctx = buildCostContext(null, env.codexHome)
    const row = (runId, at, provider = 'eurprov', model = 'work-eur', currencyTag = '') => ({
      id: `u-${runId}${currencyTag}`,
      run_id: runId,
      allocatedRunId: runId,
      source: 'codex-native',
      attribution_status: 'run',
      provider,
      model,
      effort: 'medium',
      at,
      input_tokens: 50,
      output_tokens: 50,
      total_tokens: 100,
    })
    const rows8 = [
      row('R1', '2026-12-10T10:00:00.000Z'),
      row('R2', '2026-12-11T10:00:00.000Z'),
      row('R3', '2026-12-12T10:00:00.000Z'),
      row('R4', '2026-12-16T10:00:00.000Z'),
    ]
    const sim8 = simulateSavings(rows8, ctx, 'baseprov-base', {
      mode: 'per_verified_task',
      taskContext: {
        verifiedTasks: 4,
        costedVerifiedTasks: 4,
        costedStrategyTasks: 4,
        runStatusById: { R1: 'verified', R2: 'verified', R3: 'verified', R4: 'verified' },
        costedAttributedUsageRows: rows8,
        attributedUsageRows: rows8,
      },
    })
    assert.equal(sim8.totalRequests, 4)
    assert.equal(sim8.comparableRequests, 1)
    assert.equal(sim8.requestCoveragePct, 25)
    assert.equal(sim8.pricingCoveragePct, 25)
    assert.equal(sim8.comparableRuns, 1)
    assert.equal(sim8.comparisonAvailable, true)

    // T09: tutte le richieste con prezzi noti ma valute incompatibili -> copertura confronto 0%, non 100%.
    savePricingConfig({
      currency: 'EUR',
      versions: [
        { provider: 'eurprov', model: 'work-eur', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z' },
        { provider: 'baseprov', model: 'base', currency: 'USD', input_per_m: 28.0, output_per_m: 28.0, valid_from: '2026-01-01T00:00:00.000Z' },
      ],
    }, env.codexHome)
    const ctxUsd = buildCostContext(null, env.codexHome)
    const rows9 = ['C1', 'C2', 'C3', 'C4'].map((r, i) => row(r, `2026-12-1${i}T10:00:00.000Z`))
    const sim9 = simulateSavings(rows9, ctxUsd, 'baseprov-base', {
      mode: 'per_verified_task',
      taskContext: {
        verifiedTasks: 4,
        costedVerifiedTasks: 4,
        costedStrategyTasks: 4,
        runStatusById: { C1: 'verified', C2: 'verified', C3: 'verified', C4: 'verified' },
        costedAttributedUsageRows: rows9,
        attributedUsageRows: rows9,
      },
    })
    assert.equal(sim9.totalRequests, 4)
    assert.equal(sim9.comparableRequests, 0)
    assert.equal(sim9.requestCoveragePct, 0)
    assert.equal(sim9.pricingCoveragePct, 100, 'I listini sono disponibili su tutte le richieste, ma il confronto non è possibile')
    assert.equal(sim9.comparableRuns, 0)
    assert.equal(sim9.comparisonAvailable, false)
    assert.equal(sim9.currencyMismatch, true)
    assert.equal(sim9.savingsPct, null)
  } finally { env.cleanup() }
})

test('REV12-05/T10-T11: solo esecuzioni interrotte o fallite -> totali confrontabili disponibili e costo per successo N/D', async () => {
  for (const scenario of [
    { runStatus: 'stopped', outcome: 'failed', counter: 'comparableStoppedRuns' },
    { runStatus: 'failed', outcome: 'failed', counter: 'comparableFailedRuns' },
  ]) {
    const env = makeTempEnv()
    try {
      savePricingConfig({
        currency: 'EUR',
        versions: [
          { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z' },
          { provider: 'baseprov', model: 'base', currency: 'EUR', input_per_m: 28.0, output_per_m: 28.0, valid_from: '2026-01-01T00:00:00.000Z' },
        ],
      }, env.codexHome)
      const paths = resolveAnalyticsPaths(env.codexHome)
      const db = await openAnalyticsDb(paths.analyticsDir)
      try {
        const base = '2026-12-19T10:00:00.000Z'
        for (const suffix of ['a', 'b']) {
          const runId = `r12-${scenario.runStatus}-${suffix}`
          insertRunRow(db, { runId, status: scenario.runStatus, startedAt: base })
          insertAttemptRow(db, { runId, attempt: 1, provider: 'openai', model: 'gpt-6-luna', outcome: scenario.outcome })
          insertUsageRow(db, {
            id: `u12-${scenario.runStatus}-${suffix}`, runId, provider: 'openai', model: 'gpt-6-luna',
            at: base, inputTokens: 125, outputTokens: 125,
          })
        }
        const ctx = buildCostContext(db, env.codexHome)
        const costs = getCostsView(db, parseFilters({ mode: 'per_verified_task', baseline: 'baseprov-base' }), ctx)
        const comp = costs.comparisons.find(c => c.baseline === 'baseprov-base')
        assert.equal(costs.economics.concludedTasks, 2)
        assert.equal(costs.economics.verifiedTasks, 0)
        assert.equal(costs.economics.costedVerifiedTasks, 0)
        assert.equal(costs.economics.costedStrategyTasks, 2)
        assert.equal(costs.economics.strategyCoveragePct, 100)
        approx(costs.economics.observedStrategyCost, 0.007)
        approx(costs.economics.effectiveStrategyCost, 0.007)
        assert.equal(costs.observed.strategyCost, 0.007)
        assert.equal(costs.observed.costPerVerifiedTask, null)

        assert.ok(comp)
        assert.equal(comp.comparableRuns, 2)
        assert.equal(comp[scenario.counter], 2)
        assert.equal(comp.comparableVerifiedTasks, 0)
        assert.equal(comp.comparisonAvailable, true)
        approx(comp.comparableActualCostTotal, 0.007)
        approx(comp.comparableBaselineCostTotal, 0.014)
        approx(comp.comparableSavingsTotal, 0.007)
        assert.equal(comp.comparableActualCostPerVerifiedTask, null)
        assert.equal(comp.comparableBaselineCostPerVerifiedTask, null)
        assert.equal(comp.savingsAbsolute, null)
        assert.equal(comp.savingsPct, null)
        assert.equal(comp.meanSuccessfulTaskCost, null)
        assert.equal(comp.observedCostPerVerifiedTask, null)
        assert.equal(comp.effectiveCostPerVerifiedTask, null)
        assert.equal(comp.comparisonTaskCoveragePct, 100)
        assert.ok(comp.reason && comp.reason.includes('Nessun risultato verificato confrontabile'), comp.reason)
      } finally {
        db.close()
      }
    } finally { env.cleanup() }
  }
})

test('REV12-06/T12: sceglie la valuta con risultati verificati anche se un\'altra ha più esecuzioni', async () => {
  const env = makeTempEnv()
  try {
    savePricingConfig({
      currency: 'USD',
      versions: [
        { provider: 'usdprov', model: 'work-usd', currency: 'USD', input_per_m: 10.0, output_per_m: 10.0, valid_from: '2026-01-01T00:00:00.000Z' },
        { provider: 'eurprov', model: 'work-eur', currency: 'EUR', input_per_m: 10.0, output_per_m: 10.0, valid_from: '2026-01-01T00:00:00.000Z' },
        { provider: 'baseprov', model: 'base', currency: 'USD', input_per_m: 20.0, output_per_m: 20.0, valid_from: '2026-01-01T00:00:00.000Z', valid_to: '2026-06-01T00:00:00.000Z' },
        { provider: 'baseprov', model: 'base', currency: 'EUR', input_per_m: 20.0, output_per_m: 20.0, valid_from: '2026-06-02T00:00:00.000Z' },
      ],
    }, env.codexHome)
    const ctx = buildCostContext(null, env.codexHome)
    const rows = []
    const status = {}
    for (let i = 0; i < 10; i++) {
      const id = `U${i}`
      status[id] = 'stopped'
      rows.push({
        id: `u-${id}`, run_id: id, allocatedRunId: id, source: 'codex-native', attribution_status: 'run',
        provider: 'usdprov', model: 'work-usd', effort: 'medium', at: '2026-02-10T10:00:00.000Z',
        input_tokens: 50, output_tokens: 50, total_tokens: 100,
      })
    }
    for (let i = 0; i < 8; i++) {
      const id = `E${i}`
      status[id] = 'verified'
      rows.push({
        id: `u-${id}`, run_id: id, allocatedRunId: id, source: 'codex-native', attribution_status: 'run',
        provider: 'eurprov', model: 'work-eur', effort: 'medium', at: '2026-07-10T10:00:00.000Z',
        input_tokens: 50, output_tokens: 50, total_tokens: 100,
      })
    }
    const sim = simulateSavings(rows, ctx, 'baseprov-base', {
      mode: 'per_verified_task',
      taskContext: {
        verifiedTasks: 8,
        costedVerifiedTasks: 8,
        costedStrategyTasks: 18,
        runStatusById: status,
        observedStrategyCost: null,
        observedStrategyCurrency: 'MIXED',
        observedStrategyByCurrency: { USD: 0.01, EUR: 0.008 },
        costedAttributedUsageRows: rows,
        attributedUsageRows: rows,
      },
    })
    assert.equal(sim.comparisonCurrency, 'EUR', 'Deve preferire gli 8 verificati EUR alle 10 interruzioni USD')
    assert.equal(sim.comparableRuns, 8)
    assert.equal(sim.comparableVerifiedTasks, 8)
    assert.equal(sim.comparableStoppedRuns, 0)
    assert.equal(sim.savingsPct, 50)
    assert.equal(sim.excludedForCurrencyRuns, 10)
    assert.equal(sim.requestCoveragePct, 44.4)
  } finally { env.cleanup() }
})

// ==================== REV13 — Test-first regression suite ====================

test('REV13-01/T01-T02: esito finale del run guida le strategie miste recuperate (verified/stopped)', async () => {
  const env = makeTempEnv()
  try {
    savePricingConfig({
      currency: 'EUR',
      versions: [
        { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z' },
        { provider: 'openai', model: 'gpt-6.3-astra', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z' },
        { provider: 'openai', model: 'gpt-6.2-sol', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z' },
      ],
    }, env.codexHome)
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      const base = '2026-12-19T10:00:00.000Z'
      const ts = offset => new Date(Date.parse(base) + offset * 1000).toISOString()

      // T01: tentativo iniziale misto fallito + recupero ordinario riuscito.
      insertRunRow(db, { runId: 'r13-t01', status: 'verified', startedAt: base })
      insertAttemptRow(db, { runId: 'r13-t01', attempt: 1, stage: 'initial', model: 'gpt-6-luna', effort: 'medium', outcome: 'failed', confidence: 'mixed_efforts' })
      insertAttemptRow(db, { runId: 'r13-t01', attempt: 2, stage: 'replacement', model: 'gpt-6-luna', effort: 'high', outcome: 'assisted' })
      insertUsageRow(db, { id: 'u13-t01-1', runId: 'r13-t01', attempt: 1, provider: 'openai', model: 'gpt-6-luna', effort: 'medium', at: ts(0) })
      insertUsageRow(db, { id: 'u13-t01-2', runId: 'r13-t01', attempt: 1, provider: 'openai', model: 'gpt-6-luna', effort: 'low', at: ts(1) })
      insertUsageRow(db, { id: 'u13-t01-3', runId: 'r13-t01', attempt: 2, provider: 'openai', model: 'gpt-6-luna', effort: 'high', at: ts(2) })

      // T02: tentativo iniziale misto fallito + recupero interrotto -> stato finale stopped.
      insertRunRow(db, { runId: 'r13-t02', status: 'stopped', startedAt: base })
      insertAttemptRow(db, { runId: 'r13-t02', attempt: 1, stage: 'initial', model: 'gpt-6-luna', effort: 'medium', outcome: 'failed', confidence: 'mixed_models' })
      insertAttemptRow(db, { runId: 'r13-t02', attempt: 2, stage: 'replacement', model: 'gpt-6.2-sol', effort: 'medium', outcome: 'stopped' })
      insertUsageRow(db, { id: 'u13-t02-1', runId: 'r13-t02', attempt: 1, provider: 'openai', model: 'gpt-6-luna', effort: 'medium', at: ts(10) })
      insertUsageRow(db, { id: 'u13-t02-2', runId: 'r13-t02', attempt: 1, provider: 'openai', model: 'gpt-6.3-astra', effort: 'high', at: ts(11) })
      insertUsageRow(db, { id: 'u13-t02-3', runId: 'r13-t02', attempt: 2, provider: 'openai', model: 'gpt-6.2-sol', effort: 'medium', at: ts(12) })

      const ctx = buildCostContext(db, env.codexHome)
      const models = getModels(db, parseFilters({}), ctx)
      const path1 = 'gpt-6-luna medium → gpt-6-luna low → gpt-6-luna high'
      const path2 = 'gpt-6-luna medium → gpt-6.3-astra high → gpt-6.2-sol medium'
      const m1 = models.mixedStrategies.find(ms => ms.strategyPath === path1)
      const m2 = models.mixedStrategies.find(ms => ms.strategyPath === path2)
      assert.ok(m1 && m2, `Strategie miste mancanti: ${models.mixedStrategies.map(ms => ms.strategyPath).join(' | ')}`)
      assert.equal(m1.verifiedTasks, 1, 'Il run verificato recuperato resta un successo in Modelli')
      assert.equal(m2.verifiedTasks, 0, 'Il run interrotto non è un successo in Modelli')

      const recs = generateRecommendations(db, { minSamples: 10 })
      const r1 = recs.mixedStrategies.find(ms => ms.path === path1)
      const r2 = recs.mixedStrategies.find(ms => ms.path === path2)
      assert.ok(r1 && r2, `Strategie miste mancanti nelle raccomandazioni: ${recs.mixedStrategies.map(ms => ms.path).join(' | ')}`)
      assert.equal(r1.samples, 1)
      assert.equal(r1.verifiedCount, 1, 'REV13-01: un recupero riuscito deve risultare verificato')
      assert.equal(r1.failedCount, 0)
      assert.equal(r1.stoppedCount, 0)
      assert.equal(r2.samples, 1)
      assert.equal(r2.verifiedCount, 0)
      assert.equal(r2.failedCount, 0)
      assert.equal(r2.stoppedCount, 1, 'REV13-01: un recupero interrotto deve risultare stopped')
    } finally {
      db.close()
    }
  } finally { env.cleanup() }
})

test('REV13-02/T03-T05: i tentativi indisponibili sono esclusi da percorso eseguito e attribuzione economica', async () => {
  const env = makeTempEnv()
  try {
    savePricingConfig({
      currency: 'EUR',
      versions: [
        { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z' },
        { provider: 'openai', model: 'gpt-6.3-astra', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z' },
        { provider: 'openai', model: 'gpt-6.2-sol', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z' },
      ],
    }, env.codexHome)
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      const base = '2026-12-19T10:00:00.000Z'
      const ts = offset => new Date(Date.parse(base) + offset * 1000).toISOString()
      const unavailable = (db, opts) => insertAttemptRow(db, {
        ...opts,
        outcome: null,
        executionStatus: 'unavailable',
        confidence: 'unverified',
        observedModel: null,
        observedEffort: null,
      })

      // T03: iniziale indisponibile + sostituto ordinario Luna high eseguito.
      insertRunRow(db, { runId: 'r13-t03', status: 'verified', startedAt: base })
      unavailable(db, { runId: 'r13-t03', attempt: 1, stage: 'initial', provider: 'openai', model: 'gpt-6-luna', effort: 'medium' })
      insertAttemptRow(db, { runId: 'r13-t03', attempt: 2, stage: 'replacement', provider: 'openai', model: 'gpt-6-luna', effort: 'high', outcome: 'autonomous' })
      insertUsageRow(db, { id: 'u13-t03-1', runId: 'r13-t03', attempt: 2, provider: 'openai', model: 'gpt-6-luna', effort: 'high', at: ts(1) })

      // T04: iniziale indisponibile + sostituto misto Luna low -> Luna high.
      insertRunRow(db, { runId: 'r13-t04', status: 'verified', startedAt: base })
      unavailable(db, { runId: 'r13-t04', attempt: 1, stage: 'initial', provider: 'openai', model: 'gpt-6-luna', effort: 'medium' })
      insertAttemptRow(db, {
        runId: 'r13-t04', attempt: 2, stage: 'replacement', provider: 'openai', model: 'gpt-6-luna',
        plannedEffort: 'high', effort: 'medium', outcome: 'autonomous', confidence: 'mixed_efforts',
      })
      insertUsageRow(db, { id: 'u13-t04-1', runId: 'r13-t04', attempt: 2, provider: 'openai', model: 'gpt-6-luna', effort: 'low', at: ts(2) })
      insertUsageRow(db, { id: 'u13-t04-2', runId: 'r13-t04', attempt: 2, provider: 'openai', model: 'gpt-6-luna', effort: 'high', at: ts(3) })

      // T05: più modelli indisponibili consecutivi, poi sostituto Sol medium eseguito.
      insertRunRow(db, { runId: 'r13-t05', status: 'verified', startedAt: base })
      unavailable(db, { runId: 'r13-t05', attempt: 1, stage: 'initial', provider: 'openai', model: 'gpt-6-luna', effort: 'medium' })
      unavailable(db, { runId: 'r13-t05', attempt: 2, stage: 'replacement', provider: 'openai', model: 'gpt-6.3-astra', effort: 'high' })
      insertAttemptRow(db, { runId: 'r13-t05', attempt: 3, stage: 'replacement', provider: 'openai', model: 'gpt-6.2-sol', effort: 'medium', outcome: 'autonomous' })
      insertUsageRow(db, { id: 'u13-t05-1', runId: 'r13-t05', attempt: 3, provider: 'openai', model: 'gpt-6.2-sol', effort: 'medium', at: ts(4) })

      const ctx = buildCostContext(db, env.codexHome)
      const models = getModels(db, parseFilters({}), ctx)
      const item = (model, effort, stage) => models.items.find(m =>
        m.provider === 'openai' && m.model === model && m.effort === effort && m.stage === stage)

      // T03: nessuna attribuzione al modello iniziale indisponibile, costo al primo eseguito.
      const t03Initial = item('gpt-6-luna', 'medium', 'initial')
      assert.ok(t03Initial, 'La riga del tentativo indisponibile resta visibile per affidabilità operativa')
      assert.equal(t03Initial.unavailableAttempts, 3, 'I tre run T03-T05 hanno un tentativo iniziale Luna medium indisponibile')
      assert.equal(t03Initial.attempts, 0)
      assert.equal(t03Initial.observedStrategyCost, null, 'Nessun costo strategico al modello mai eseguito')
      assert.equal(t03Initial.observedStrategyCostPerVerifiedTask, null)
      assert.equal(t03Initial.strategyBreakdown, null)

      const t03Executed = item('gpt-6-luna', 'high', 'replacement')
      assert.ok(t03Executed)
      approx(t03Executed.observedStrategyCost, 0.0014)
      approx(t03Executed.observedStrategyCostPerVerifiedTask, 0.0014)
      approx(t03Executed.effectiveStrategyCostPerVerifiedTask, 0.0014)
      assert.equal(t03Executed.strategyTasks, 1)
      assert.equal(t03Executed.strategyVerifiedTasks, 1)
      assert.equal(t03Executed.strategyUnavailableAttempts, 1)
      assert.deepEqual(t03Executed.strategyPlannedPath, ['gpt-6-luna medium', 'gpt-6-luna high'])
      assert.deepEqual(t03Executed.strategyExecutedPath, ['gpt-6-luna high'])

      // T04: percorso eseguito identico tra Modelli e Raccomandazioni (senza il modello indisponibile).
      const mixedPath = 'gpt-6-luna low → gpt-6-luna high'
      const ms = models.mixedStrategies.find(x => x.strategyPath === mixedPath)
      assert.ok(ms, `Strategia mista eseguita mancante: ${models.mixedStrategies.map(x => x.strategyPath).join(' | ')}`)
      assert.equal(ms.tasks, 1)
      assert.equal(ms.verifiedTasks, 1)
      assert.equal(ms.unavailableAttempts, 1)
      assert.deepEqual(ms.plannedPath, ['gpt-6-luna medium', 'gpt-6-luna high'])
      assert.deepEqual(ms.executedPath, ['gpt-6-luna low', 'gpt-6-luna high'])
      const recs = generateRecommendations(db, { minSamples: 10 })
      const rec = recs.mixedStrategies.find(x => x.path === mixedPath)
      assert.ok(rec, `Strategia mista eseguita mancante nelle raccomandazioni: ${recs.mixedStrategies.map(x => x.path).join(' | ')}`)
      assert.equal(rec.path, ms.strategyPath)
      assert.equal(rec.samples, 1)
      assert.equal(rec.verifiedCount, 1)

      // T05: nessuna attribuzione economica ai due modelli indisponibili.
      const t05Initial = item('gpt-6.3-astra', 'high', 'replacement')
      assert.ok(t05Initial)
      assert.equal(t05Initial.unavailableAttempts, 1)
      assert.equal(t05Initial.observedStrategyCost, null)
      const t05InitialLuna = item('gpt-6-luna', 'medium', 'initial')
      assert.equal(t05InitialLuna.observedStrategyCost, null)
      const t05Executed = item('gpt-6.2-sol', 'medium', 'replacement')
      assert.ok(t05Executed)
      approx(t05Executed.observedStrategyCost, 0.0014)
      assert.equal(t05Executed.strategyUnavailableAttempts, 2)
      assert.equal(models.mixedStrategies.some(x => x.strategyPath.includes('gpt-6.2-sol')), false)

      assert.equal(models.economics.unavailableAttempts, 4)
      assert.equal(models.economics.executedAttempts, 3)
      assert.equal(models.economics.attemptsWithTelemetry, 3)
      approx(models.economics.effectiveStrategyCost, 0.0014 + 0.0028 + 0.0014)
    } finally {
      db.close()
    }
  } finally { env.cleanup() }
})

test('REV13-03/T06-T08: costo per successo multivaluta separato dal costo totale e N/D senza successi', async () => {
  const env = makeTempEnv()
  try {
    savePricingConfig({
      currency: 'USD',
      versions: [
        { provider: 'mprov', model: 'multi-work', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z', valid_to: '2026-11-30T23:59:59.000Z' },
        { provider: 'mprov', model: 'multi-work', currency: 'USD', input_per_m: 42.0, output_per_m: 42.0, valid_from: '2026-12-01T00:00:00.000Z' },
        { provider: 'mprov', model: 'no-success-work', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z', valid_to: '2026-11-30T23:59:59.000Z' },
        { provider: 'mprov', model: 'no-success-work', currency: 'USD', input_per_m: 42.0, output_per_m: 42.0, valid_from: '2026-12-01T00:00:00.000Z' },
      ],
    }, env.codexHome)
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      const eurAt = '2026-10-15T10:00:00.000Z'
      const usdAt = '2026-12-15T10:00:00.000Z'
      const insertMultiUse = (runId, model, inputTokens, outputTokens, suffix) => {
        insertUsageRow(db, { id: `u13-${suffix}-eur`, runId, attempt: 1, provider: 'mprov', model, effort: 'medium', at: eurAt, inputTokens, outputTokens })
        insertUsageRow(db, { id: `u13-${suffix}-usd`, runId, attempt: 1, provider: 'mprov', model, effort: 'medium', at: usdAt, inputTokens, outputTokens })
      }

      // T06: due successi dello stesso modello/effort, ciascuno con un consumo EUR (0,0014) e USD (0,0042).
      for (const n of [1, 2]) {
        insertRunRow(db, { runId: `r13-t06-${n}`, status: 'verified' })
        insertAttemptRow(db, { runId: `r13-t06-${n}`, attempt: 1, provider: 'mprov', model: 'multi-work', effort: 'medium', outcome: 'autonomous' })
        insertMultiUse(`r13-t06-${n}`, 'multi-work', 50, 50, `t06-${n}`)
      }

      const ctx = buildCostContext(db, env.codexHome)
      let models = getModels(db, parseFilters({}), ctx)
      let item = models.items.find(m => m.provider === 'mprov' && m.model === 'multi-work' && m.effort === 'medium' && m.stage === 'initial')
      assert.ok(item)
      assert.equal(item.attempts, 2)
      assert.equal(item.verifiedAttempts, 2)
      assert.equal(item.costedVerifiedAttempts, 2)
      assert.equal(item.currency, 'MIXED')
      assert.equal(item.mixedCurrencies, true)
      assert.equal(item.observedCostPerSuccess, null)
      assert.equal(item.costPerSuccess, null)
      approx(item.byCurrency.EUR, 0.0028)
      approx(item.byCurrency.USD, 0.0084)
      approx(item.observedCostPerSuccessByCurrency.EUR, 0.0014, 1e-12)
      approx(item.observedCostPerSuccessByCurrency.USD, 0.0042, 1e-12)
      approx(item.effectiveCostPerSuccessByCurrency.EUR, 0.0014, 1e-12)
      approx(item.effectiveCostPerSuccessByCurrency.USD, 0.0042, 1e-12)
      const summary = models.summaryByModel.find(m => m.provider === 'mprov' && m.model === 'multi-work' && m.effort === 'medium')
      assert.ok(summary)
      approx(summary.observedCostPerSuccessByCurrency.EUR, 0.0014, 1e-12)
      approx(summary.observedCostPerSuccessByCurrency.USD, 0.0042, 1e-12)
      approx(summary.effectiveCostPerSuccessByCurrency.EUR, 0.0014, 1e-12)
      approx(summary.effectiveCostPerSuccessByCurrency.USD, 0.0042, 1e-12)

      // T07: aggiunge un fallimento valorizzato: il totale cresce, il costo per successo resta sui soli successi.
      insertRunRow(db, { runId: 'r13-t07-fail', status: 'failed' })
      insertAttemptRow(db, { runId: 'r13-t07-fail', attempt: 1, provider: 'mprov', model: 'multi-work', effort: 'medium', outcome: 'failed' })
      insertMultiUse('r13-t07-fail', 'multi-work', 100, 100, 't07')
      models = getModels(db, parseFilters({}), ctx)
      item = models.items.find(m => m.provider === 'mprov' && m.model === 'multi-work' && m.effort === 'medium' && m.stage === 'initial')
      assert.ok(item)
      assert.equal(item.attempts, 3)
      assert.equal(item.verifiedAttempts, 2)
      assert.equal(item.failed, 1)
      assert.equal(item.costedVerifiedAttempts, 2)
      approx(item.byCurrency.EUR, 0.0056, 1e-12)
      approx(item.byCurrency.USD, 0.0168, 1e-12)
      approx(item.observedCostPerSuccessByCurrency.EUR, 0.0014, 1e-12)
      approx(item.observedCostPerSuccessByCurrency.USD, 0.0042, 1e-12)
      approx(item.effectiveCostPerSuccessByCurrency.EUR, 0.0014, 1e-12)
      approx(item.effectiveCostPerSuccessByCurrency.USD, 0.0042, 1e-12)

      // T08: nessun successo multivaluta -> costo per successo N/D, totali per valuta conservati.
      insertRunRow(db, { runId: 'r13-t08', status: 'failed' })
      insertAttemptRow(db, { runId: 'r13-t08', attempt: 1, provider: 'mprov', model: 'no-success-work', effort: 'medium', outcome: 'failed' })
      insertMultiUse('r13-t08', 'no-success-work', 50, 50, 't08')
      models = getModels(db, parseFilters({}), ctx)
      const noSuccess = models.items.find(m => m.provider === 'mprov' && m.model === 'no-success-work' && m.effort === 'medium' && m.stage === 'initial')
      assert.ok(noSuccess)
      assert.equal(noSuccess.verifiedAttempts, 0)
      assert.equal(noSuccess.costedVerifiedAttempts, 0)
      assert.equal(noSuccess.currency, 'MIXED')
      approx(noSuccess.byCurrency.EUR, 0.0014, 1e-12)
      approx(noSuccess.byCurrency.USD, 0.0042, 1e-12)
      assert.equal(noSuccess.observedCostPerSuccess, null)
      assert.equal(noSuccess.observedCostPerSuccessByCurrency, null)
      assert.equal(noSuccess.effectiveCostPerSuccess, null)
      assert.equal(noSuccess.effectiveCostPerSuccessByCurrency, null)
    } finally {
      db.close()
    }
  } finally { env.cleanup() }
})

test('REV13-04/T09-T11: CSV CLI e HTTP identici, con strategie miste e importi multivaluta per valuta', async () => {
  const env = makeTempEnv()
  try {
    savePricingConfig({
      currency: 'USD',
      versions: [
        { provider: 'mprov', model: 'multi-work', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z', valid_to: '2026-11-30T23:59:59.000Z' },
        { provider: 'mprov', model: 'multi-work', currency: 'USD', input_per_m: 42.0, output_per_m: 42.0, valid_from: '2026-12-01T00:00:00.000Z' },
      ],
    }, env.codexHome)
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      const eurAt = '2026-10-15T10:00:00.000Z'
      const usdAt = '2026-12-15T10:00:00.000Z'
      // Strategia ordinaria multivaluta: due successi, ciascuno EUR 0,0014 + USD 0,0042.
      for (const n of [1, 2]) {
        insertRunRow(db, { runId: `r13-csv-o${n}`, status: 'verified' })
        insertAttemptRow(db, { runId: `r13-csv-o${n}`, attempt: 1, provider: 'mprov', model: 'multi-work', effort: 'medium', outcome: 'autonomous' })
        insertUsageRow(db, { id: `u13-csv-o${n}-eur`, runId: `r13-csv-o${n}`, attempt: 1, provider: 'mprov', model: 'multi-work', effort: 'medium', at: eurAt })
        insertUsageRow(db, { id: `u13-csv-o${n}-usd`, runId: `r13-csv-o${n}`, attempt: 1, provider: 'mprov', model: 'multi-work', effort: 'medium', at: usdAt })
      }
      // Strategia mista multivaluta: low in EUR (0,0014) -> high in USD (0,0042).
      insertRunRow(db, { runId: 'r13-csv-m', status: 'verified' })
      insertAttemptRow(db, {
        runId: 'r13-csv-m', attempt: 1, stage: 'initial', provider: 'mprov', model: 'multi-work',
        effort: 'medium', outcome: 'autonomous', confidence: 'mixed_efforts',
      })
      insertUsageRow(db, { id: 'u13-csv-m-eur', runId: 'r13-csv-m', attempt: 1, provider: 'mprov', model: 'multi-work', effort: 'low', at: eurAt })
      insertUsageRow(db, { id: 'u13-csv-m-usd', runId: 'r13-csv-m', attempt: 1, provider: 'mprov', model: 'multi-work', effort: 'high', at: usdAt })
    } finally {
      db.close()
    }

    const csvRes = spawnSync(process.execPath, [CLI_PATH, 'analytics', 'export', 'csv'], {
      cwd: env.projectA, env: { ...process.env, CODEX_HOME: env.codexHome, CODEX_THREAD_ID: '' }, encoding: 'utf8',
    })
    assert.equal(csvRes.status, 0, csvRes.stderr)
    const cliCsv = csvRes.stdout

    const srv = await createDashboardServer({ codexHome: env.codexHome, port: 0, extraProjectRoots: [env.projectA] })
    let httpCsv
    try {
      httpCsv = await new Promise((resolvePromise, reject) => {
        import('node:http').then(({ default: http }) => {
          const req = http.request({
            hostname: '127.0.0.1', port: srv.port, path: '/api/export/csv', method: 'GET', agent: false,
            headers: { Host: `127.0.0.1:${srv.port}` },
          }, res => {
            const chunks = []
            res.on('data', c => chunks.push(c))
            res.on('end', () => resolvePromise({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }))
          })
          req.on('error', reject)
          req.end()
        })
      })
    } finally {
      await srv.close()
    }
    assert.equal(httpCsv.status, 200)
    // T09: stesse colonne e stessi valori, byte per byte.
    assert.equal(httpCsv.body, cliCsv)

    const parseCsvText = (text) => {
      const records = []
      let row = []
      let cell = ''
      let inQuotes = false
      for (let i = 0; i < text.length; i++) {
        const ch = text[i]
        if (inQuotes) {
          if (ch === '"') {
            if (text[i + 1] === '"') { cell += '"'; i++ } else inQuotes = false
          } else cell += ch
        } else if (ch === '"') inQuotes = true
        else if (ch === ',') { row.push(cell); cell = '' }
        else if (ch === '\r') { /* ignorato: newline gestito su \n */ }
        else if (ch === '\n') { row.push(cell); records.push(row); row = []; cell = '' }
        else cell += ch
      }
      if (cell.length || row.length) { row.push(cell); records.push(row) }
      const header = records[0]
      return records.slice(1).filter(r => r.length > 1 || r[0]).map(r => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])))
    }
    const rows = parseCsvText(cliCsv)
    const header = Object.keys(rows[0])
    for (const col of [
      'strategy_id', 'strategy_type', 'strategy_key', 'strategy_path', 'currency',
      'observed_cost_total', 'observed_cost_per_success', 'effective_cost_total', 'effective_cost_per_success',
      'observed_strategy_by_currency', 'effective_strategy_by_currency',
      'observed_cost_per_success_by_currency', 'effective_cost_per_success_by_currency',
      'planned_path', 'executed_path', 'unavailable_attempts',
      'observed_strategy_currency', 'strategy_single_currency_costed_tasks', 'strategy_multi_currency_costed_tasks',
    ]) {
      assert.ok(header.includes(col), `Colonna CSV mancante: ${col}`)
    }

    const ordinary = rows.filter(r => r.strategy_type === 'ordinary' && r.model === 'multi-work' && r.stage === 'initial')
    assert.equal(ordinary.length, 2, `Attese due righe per valuta della strategia ordinaria: ${JSON.stringify(ordinary)}`)
    assert.deepEqual(ordinary.map(r => r.currency).sort(), ['EUR', 'USD'])
    const ordEur = ordinary.find(r => r.currency === 'EUR')
    const ordUsd = ordinary.find(r => r.currency === 'USD')
    assert.equal(ordEur.strategy_id, ordUsd.strategy_id)
    approx(Number(ordEur.observed_cost_total), 0.0028, 1e-12)
    approx(Number(ordEur.observed_cost_per_success), 0.0014, 1e-12)
    approx(Number(ordUsd.observed_cost_total), 0.0084, 1e-12)
    approx(Number(ordUsd.observed_cost_per_success), 0.0042, 1e-12)
    assert.deepEqual(JSON.parse(ordEur.observed_strategy_by_currency), { EUR: 0.0028, USD: 0.0084 })
    assert.deepEqual(JSON.parse(ordUsd.observed_strategy_by_currency), { EUR: 0.0028, USD: 0.0084 })
    assert.deepEqual(JSON.parse(ordEur.observed_cost_per_success_by_currency), { EUR: 0.0014, USD: 0.0042 })
    assert.deepEqual(JSON.parse(ordUsd.observed_cost_per_success_by_currency), { EUR: 0.0014, USD: 0.0042 })

    // T10: strategia mista esportata con percorso, importi e identificativo stabile.
    const mixed = rows.filter(r => r.strategy_type === 'mixed')
    assert.equal(mixed.length, 2, `Attese due righe per valuta della strategia mista: ${JSON.stringify(mixed)}`)
    assert.deepEqual(mixed.map(r => r.currency).sort(), ['EUR', 'USD'])
    const mixEur = mixed.find(r => r.currency === 'EUR')
    const mixUsd = mixed.find(r => r.currency === 'USD')
    assert.equal(mixEur.strategy_path, 'multi-work low → multi-work high')
    assert.equal(mixUsd.strategy_path, mixEur.strategy_path)
    assert.equal(mixEur.strategy_id, mixUsd.strategy_id)
    assert.notEqual(mixEur.strategy_id, ordEur.strategy_id)
    assert.equal(mixEur.executed_path, 'multi-work low → multi-work high')
    assert.equal(mixEur.planned_path, 'multi-work medium')
    assert.equal(mixEur.unavailable_attempts, '0')
    assert.equal(mixEur.strategy_multi_currency_costed_tasks, '1')
    // T11: conservazione importi per valuta (tolte le variabili condivise).
    approx(Number(mixEur.observed_cost_total), 0.0014, 1e-12)
    approx(Number(mixEur.observed_cost_per_success), 0.0014, 1e-12)
    approx(Number(mixEur.effective_cost_total), 0.0014, 1e-12)
    approx(Number(mixEur.effective_cost_per_success), 0.0014, 1e-12)
    approx(Number(mixUsd.observed_cost_total), 0.0042, 1e-12)
    approx(Number(mixUsd.observed_cost_per_success), 0.0042, 1e-12)
    approx(Number(mixUsd.effective_cost_total), 0.0042, 1e-12)
    approx(Number(mixUsd.effective_cost_per_success), 0.0042, 1e-12)
  } finally { env.cleanup() }
})

function parseCsvRowsForTest(text) {
  const records = []
  let row = []
  let cell = ''
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++ } else inQuotes = false
      } else cell += ch
    } else if (ch === '"') inQuotes = true
    else if (ch === ',') { row.push(cell); cell = '' }
    else if (ch === '\r') { /* newline gestito su \n */ }
    else if (ch === '\n') { row.push(cell); records.push(row); row = []; cell = '' }
    else cell += ch
  }
  if (cell.length || row.length) { row.push(cell); records.push(row) }
  const header = records[0]
  return records.slice(1).filter(r => r.length > 1 || r[0]).map(r => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])))
}

const REV14_EUR_LUNA_PRICING = {
  currency: 'EUR',
  versions: [
    { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z' },
    { provider: 'openai', model: 'gpt-6.3-astra', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z' },
    { provider: 'openai', model: 'gpt-6.2-sol', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z' },
  ],
}

test('REV14-01/T01-T02: strategie ordinarie e miste con lo stesso modello non duplicano token e costi nel CSV', async () => {
  const env = makeTempEnv()
  try {
    savePricingConfig(REV14_EUR_LUNA_PRICING, env.codexHome)
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      const base = '2026-12-19T10:00:00.000Z'
      const ts = offset => new Date(Date.parse(base) + offset * 1000).toISOString()

      // Task A (mista): Luna Medium 200 + Luna Low 100 + Luna High 100 = 400 token, 0,0056 EUR.
      insertRunRow(db, { runId: 'r14-01-a', status: 'verified', startedAt: base })
      insertAttemptRow(db, {
        runId: 'r14-01-a', attempt: 1, stage: 'initial', provider: 'openai', model: 'gpt-6-luna',
        effort: 'medium', outcome: 'failed', confidence: 'mixed_efforts',
      })
      insertUsageRow(db, { id: 'u14-01-a-med', runId: 'r14-01-a', attempt: 1, provider: 'openai', model: 'gpt-6-luna', effort: 'medium', at: ts(0), inputTokens: 100, outputTokens: 100 })
      insertUsageRow(db, { id: 'u14-01-a-low', runId: 'r14-01-a', attempt: 1, provider: 'openai', model: 'gpt-6-luna', effort: 'low', at: ts(1), inputTokens: 50, outputTokens: 50 })
      insertUsageRow(db, { id: 'u14-01-a-high', runId: 'r14-01-a', attempt: 1, provider: 'openai', model: 'gpt-6-luna', effort: 'high', at: ts(2), inputTokens: 50, outputTokens: 50 })

      // Task B (ordinaria): Luna Medium 100 token, 0,0014 EUR.
      insertRunRow(db, { runId: 'r14-01-b', status: 'verified', startedAt: base })
      insertAttemptRow(db, {
        runId: 'r14-01-b', attempt: 1, stage: 'initial', provider: 'openai', model: 'gpt-6-luna',
        effort: 'medium', outcome: 'autonomous', confidence: 'verified',
      })
      insertUsageRow(db, { id: 'u14-01-b-med', runId: 'r14-01-b', attempt: 1, provider: 'openai', model: 'gpt-6-luna', effort: 'medium', at: ts(3), inputTokens: 50, outputTokens: 50 })

      const ctx = buildCostContext(db, env.codexHome)
      const models = getModels(db, parseFilters({}), ctx)
      approx(models.economics.observedStrategyCost, 0.0070, 1e-12)
      approx(models.economics.executedStrategyTokens, 500, 1e-9)

      const mixed = models.mixedStrategies.find(ms => ms.strategyPath === 'gpt-6-luna medium → gpt-6-luna low → gpt-6-luna high')
      assert.ok(mixed, `Strategia mista mancante: ${models.mixedStrategies.map(ms => ms.strategyPath).join(' | ')}`)
      assert.equal(mixed.tokens, 400)
      assert.equal(mixed.strategyTokens, 400)
      approx(mixed.observedStrategyCost, 0.0056, 1e-12)

      const ordinary = models.items.find(m => m.provider === 'openai' && m.model === 'gpt-6-luna' && m.effort === 'medium' && m.stage === 'initial')
      assert.ok(ordinary)
      assert.equal(ordinary.strategyTasks, 1)
      assert.equal(ordinary.strategyTokens, 100)
      assert.equal(ordinary.strategyAttempts, 1)
      approx(ordinary.observedStrategyCost, 0.0014, 1e-12)

      const csv = exportModelsCsv(models)
      assert.equal(csv, exportStrategiesCsv(models))
      const rows = parseCsvRowsForTest(csv)
      const ordRows = rows.filter(r => r.strategy_type === 'ordinary')
      const mixRows = rows.filter(r => r.strategy_type === 'mixed')
      assert.equal(ordRows.length, 1)
      assert.equal(mixRows.length, 1)
      assert.equal(ordRows[0].strategy_tokens, '100')
      assert.equal(ordRows[0].strategy_attempts, '1')
      assert.equal(ordRows[0].tokens, '100')
      assert.equal(ordRows[0].attempts, '1')
      approx(Number(ordRows[0].observed_cost_total), 0.0014, 1e-12)
      approx(Number(ordRows[0].observed_strategy_cost), 0.0014, 1e-12)
      assert.equal(mixRows[0].strategy_tokens, '400')
      approx(Number(mixRows[0].observed_cost_total), 0.0056, 1e-12)
      approx(Number(mixRows[0].observed_strategy_cost), 0.0056, 1e-12)
      approx(rows.reduce((s, r) => s + Number(r.observed_cost_total || 0), 0), 0.0070, 1e-12)
      assert.equal(rows.reduce((s, r) => s + Number(r.strategy_tokens || 0), 0), 500)

      const metricsRows = parseCsvRowsForTest(exportModelMetricsCsv(models))
      const byModelEffort = Object.fromEntries(metricsRows.map(r => [`${r.model}:${r.effort}`, r]))
      assert.equal(byModelEffort['gpt-6-luna:medium'].tokens, '300')
      assert.equal(byModelEffort['gpt-6-luna:low'].tokens, '100')
      assert.equal(byModelEffort['gpt-6-luna:high'].tokens, '100')
      assert.equal(metricsRows.reduce((s, r) => s + Number(r.tokens || 0), 0), 500)
    } finally {
      db.close()
    }
  } finally { env.cleanup() }
})

test('REV14-02/T03-T04: tentativo indisponibile con telemetria separa costo e percorso tra Modelli e Raccomandazioni', async () => {
  const env = makeTempEnv()
  try {
    savePricingConfig(REV14_EUR_LUNA_PRICING, env.codexHome)
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      const base = '2026-12-19T10:00:00.000Z'
      const ts = offset => new Date(Date.parse(base) + offset * 1000).toISOString()
      insertRunRow(db, { runId: 'r14-02-a', status: 'verified', startedAt: base })
      insertAttemptRow(db, {
        runId: 'r14-02-a', attempt: 1, stage: 'initial', provider: 'openai', model: 'gpt-6-luna',
        effort: 'medium', outcome: null, executionStatus: 'unavailable', confidence: 'unverified',
        observedModel: null, observedEffort: null,
      })
      insertAttemptRow(db, {
        runId: 'r14-02-a', attempt: 2, stage: 'replacement', provider: 'openai', model: 'gpt-6-luna',
        effort: 'high', outcome: 'assisted', confidence: 'mixed_efforts',
      })
      // Consumo reale collegato al tentativo indisponibile (200 token = 0,0028 EUR).
      insertUsageRow(db, { id: 'u14-02-unavail', runId: 'r14-02-a', attempt: 1, provider: 'openai', model: 'gpt-6-luna', effort: 'medium', at: ts(0), inputTokens: 100, outputTokens: 100 })
      // Recupero misto eseguito Luna Low -> Luna High (200 token = 0,0028 EUR).
      insertUsageRow(db, { id: 'u14-02-low', runId: 'r14-02-a', attempt: 2, provider: 'openai', model: 'gpt-6-luna', effort: 'low', at: ts(1), inputTokens: 50, outputTokens: 50 })
      insertUsageRow(db, { id: 'u14-02-high', runId: 'r14-02-a', attempt: 2, provider: 'openai', model: 'gpt-6-luna', effort: 'high', at: ts(2), inputTokens: 50, outputTokens: 50 })

      const ctx = buildCostContext(db, env.codexHome)
      const models = getModels(db, parseFilters({}), ctx)
      const eco = models.economics
      assert.equal(eco.plannedAttempts, 2)
      assert.equal(eco.executedAttempts, 1)
      assert.equal(eco.unavailableAttempts, 1)
      assert.equal(eco.unknownAttempts, 0)
      assert.equal(eco.fullyCostedAttempts, 1)
      assert.equal(eco.observedStrategyCost, 0.0028)
      approx(eco.executedStrategyCost, 0.0028, 1e-12)
      approx(eco.effectiveStrategyCost, 0.0028, 1e-12)
      approx(eco.observedTotalCost, 0.0056, 1e-12)
      approx(eco.unavailableAttemptCost, 0.0028, 1e-12)
      assert.equal(eco.unavailableAttemptsWithUsage, 1)

      const costs = getCostsView(db, parseFilters({ mode: 'per_verified_task' }), ctx)
      const unit = costs.taskUnits.find(t => t.runId === 'r14-02-a')
      assert.ok(unit)
      assert.deepEqual(unit.attempts, {
        planned: 2, executed: 1, unavailable: 1, unknown: 0,
        unavailableWithUsage: 1, unknownWithUsage: 0,
        withTelemetry: 1, fullyCosted: 1,
      })
      assert.equal(unit.costs.worker, null)
      approx(unit.costs.recovery, 0.0028, 1e-12)
      approx(unit.costs.knownTotal, 0.0028, 1e-12)
      approx(unit.costs.executedStrategyCost, 0.0028, 1e-12)
      approx(unit.costs.effectiveTotal, 0.0028, 1e-12)
      approx(unit.costs.observedTotalCost, 0.0056, 1e-12)
      approx(unit.costs.unavailableAttemptCost, 0.0028, 1e-12)
      assert.deepEqual(unit.costs.byCurrency, { EUR: 0.0028 })
      assert.deepEqual(unit.costs.unavailableAttemptByCurrency, { EUR: 0.0028 })
      assert.deepEqual(unit.costs.observedTotalByCurrency, { EUR: 0.0056 })

      const mixedPath = 'gpt-6-luna low → gpt-6-luna high'
      const ms = models.mixedStrategies.find(x => x.strategyPath === mixedPath)
      assert.ok(ms, `Percorso eseguito atteso mancante: ${models.mixedStrategies.map(x => x.strategyPath).join(' | ')}`)
      assert.equal(ms.tokens, 200)
      assert.equal(ms.verifiedTasks, 1)
      assert.equal(ms.unavailableAttempts, 1)
      assert.deepEqual(ms.executedPath, ['gpt-6-luna low', 'gpt-6-luna high'])
      approx(ms.observedStrategyCost, 0.0028, 1e-12)

      const recs = generateRecommendations(db, { minSamples: 10 })
      const rec = recs.mixedStrategies.find(x => x.path === mixedPath)
      assert.ok(rec, `Percorso mancante nelle raccomandazioni: ${recs.mixedStrategies.map(x => x.path).join(' | ')}`)
      assert.equal(rec.samples, 1)
      assert.equal(rec.verifiedCount, 1)
      assert.equal(rec.failedCount, 0)
      assert.equal(rec.stoppedCount, 0)
      assert.equal(rec.strategyKey, ms.strategyKey, 'Modelli e Raccomandazioni devono condividere la stessa identità strategica')
      assert.equal(models.items.some(i => i.model === 'gpt-6-luna' && i.effort === 'medium' && i.strategyTasks !== null), false)
    } finally {
      db.close()
    }
  } finally { env.cleanup() }
})

test('REV14-03/T05-T06: strategie miste interrotte presenti nelle raccomandazioni', async () => {
  const env = makeTempEnv()
  try {
    savePricingConfig(REV14_EUR_LUNA_PRICING, env.codexHome)
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      const base = '2026-12-19T10:00:00.000Z'
      const ts = offset => new Date(Date.parse(base) + offset * 1000).toISOString()

      // T05: singolo tentativo misto interrotto.
      insertRunRow(db, { runId: 'r14-03-t05', status: 'stopped', startedAt: base })
      insertAttemptRow(db, {
        runId: 'r14-03-t05', attempt: 1, stage: 'initial', provider: 'openai', model: 'gpt-6-luna',
        effort: 'medium', outcome: 'stopped', confidence: 'mixed_efforts',
      })
      insertUsageRow(db, { id: 'u14-03-t05-med', runId: 'r14-03-t05', attempt: 1, provider: 'openai', model: 'gpt-6-luna', effort: 'medium', at: ts(0), inputTokens: 50, outputTokens: 50 })
      insertUsageRow(db, { id: 'u14-03-t05-low', runId: 'r14-03-t05', attempt: 1, provider: 'openai', model: 'gpt-6-luna', effort: 'low', at: ts(1), inputTokens: 50, outputTokens: 50 })

      // T06: modello iniziale indisponibile + recupero misto interrotto.
      insertRunRow(db, { runId: 'r14-03-t06', status: 'stopped', startedAt: base })
      insertAttemptRow(db, {
        runId: 'r14-03-t06', attempt: 1, stage: 'initial', provider: 'openai', model: 'gpt-6-luna',
        effort: 'medium', outcome: null, executionStatus: 'unavailable', confidence: 'unverified',
        observedModel: null, observedEffort: null,
      })
      insertAttemptRow(db, {
        runId: 'r14-03-t06', attempt: 2, stage: 'replacement', provider: 'openai', model: 'gpt-6-luna',
        effort: 'high', outcome: 'stopped', confidence: 'mixed_efforts',
      })
      insertUsageRow(db, { id: 'u14-03-t06-low', runId: 'r14-03-t06', attempt: 2, provider: 'openai', model: 'gpt-6-luna', effort: 'low', at: ts(2), inputTokens: 50, outputTokens: 50 })
      insertUsageRow(db, { id: 'u14-03-t06-high', runId: 'r14-03-t06', attempt: 2, provider: 'openai', model: 'gpt-6-luna', effort: 'high', at: ts(3), inputTokens: 50, outputTokens: 50 })

      const ctx = buildCostContext(db, env.codexHome)
      const models = getModels(db, parseFilters({}), ctx)
      const recs = generateRecommendations(db, { minSamples: 10 })
      const p1 = 'gpt-6-luna medium → gpt-6-luna low'
      const p2 = 'gpt-6-luna low → gpt-6-luna high'
      const r1 = recs.mixedStrategies.find(x => x.path === p1)
      const r2 = recs.mixedStrategies.find(x => x.path === p2)
      const m1 = models.mixedStrategies.find(x => x.strategyPath === p1)
      const m2 = models.mixedStrategies.find(x => x.strategyPath === p2)
      assert.ok(r1, `T05: strategia interrotta mancante nelle raccomandazioni: ${recs.mixedStrategies.map(x => x.path).join(' | ')}`)
      assert.ok(r2, `T06: strategia interrotta dopo indisponibilità mancante: ${recs.mixedStrategies.map(x => x.path).join(' | ')}`)
      assert.equal(r1.samples, 1)
      assert.equal(r1.verifiedCount, 0)
      assert.equal(r1.failedCount, 0)
      assert.equal(r1.stoppedCount, 1)
      assert.equal(r2.samples, 1)
      assert.equal(r2.verifiedCount, 0)
      assert.equal(r2.failedCount, 0)
      assert.equal(r2.stoppedCount, 1)
      assert.ok(m1 && m2)
      assert.equal(m1.verifiedTasks, 0)
      assert.equal(m2.verifiedTasks, 0)
      assert.equal(r1.strategyKey, m1.strategyKey)
      assert.equal(r2.strategyKey, m2.strategyKey)
      assert.equal(recs.items.some(i => ['high_recovery', 'insufficient_data', 'efficiency_candidate'].includes(i.kind) && i.provider === 'openai'), false)
    } finally {
      db.close()
    }
  } finally { env.cleanup() }
})

test('REV14-04/T07-T08: telemetria incompleta e stato sconosciuto usano la stessa rappresentazione canonica', async () => {
  const env = makeTempEnv()
  try {
    savePricingConfig(REV14_EUR_LUNA_PRICING, env.codexHome)
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      const base = '2026-12-19T10:00:00.000Z'
      const ts = offset => new Date(Date.parse(base) + offset * 1000).toISOString()

      // T07: tentativo eseguito e fallito senza telemetria + recupero misto riuscito.
      insertRunRow(db, { runId: 'r14-04-t07', status: 'verified', startedAt: base })
      insertAttemptRow(db, {
        runId: 'r14-04-t07', attempt: 1, stage: 'initial', provider: 'openai', model: 'gpt-6-luna',
        effort: 'medium', outcome: 'failed', confidence: 'verified',
      })
      insertAttemptRow(db, {
        runId: 'r14-04-t07', attempt: 2, stage: 'replacement', provider: 'openai', model: 'gpt-6-luna',
        effort: 'high', outcome: 'assisted', confidence: 'mixed_efforts',
      })
      insertUsageRow(db, { id: 'u14-04-t07-low', runId: 'r14-04-t07', attempt: 2, provider: 'openai', model: 'gpt-6-luna', effort: 'low', at: ts(1), inputTokens: 50, outputTokens: 50 })
      insertUsageRow(db, { id: 'u14-04-t07-high', runId: 'r14-04-t07', attempt: 2, provider: 'openai', model: 'gpt-6-luna', effort: 'high', at: ts(2), inputTokens: 50, outputTokens: 50 })

      // T08: riga storica sintetica con stato operativo sconosciuto e nessun esito.
      insertRunRow(db, { runId: 'r14-04-t08', status: 'verified', startedAt: base })
      insertAttemptRow(db, {
        runId: 'r14-04-t08', attempt: 1, stage: 'initial', provider: 'openai', model: 'gpt-6.2-sol',
        effort: 'medium', outcome: null, executionStatus: null, confidence: 'unverified',
      })

      const ctx = buildCostContext(db, env.codexHome)
      const models = getModels(db, parseFilters({}), ctx)
      const eco = models.economics
      assert.equal(eco.plannedAttempts, 3)
      assert.equal(eco.executedAttempts, 2)
      assert.equal(eco.unavailableAttempts, 0)
      assert.equal(eco.unknownAttempts, 1)
      assert.equal(eco.executedAttempts + eco.unavailableAttempts + eco.unknownAttempts, eco.plannedAttempts)

      const expectedPath = 'gpt-6-luna medium → gpt-6-luna low → gpt-6-luna high'
      const ms = models.mixedStrategies.find(x => x.strategyPath === expectedPath)
      assert.ok(ms, `T07: percorso canonico mancante in Modelli: ${models.mixedStrategies.map(x => x.strategyPath).join(' | ')}`)
      assert.deepEqual(ms.executedPath, ['gpt-6-luna medium', 'gpt-6-luna low', 'gpt-6-luna high'])
      const recs = generateRecommendations(db, { minSamples: 10 })
      const rec = recs.mixedStrategies.find(x => x.path === expectedPath)
      assert.ok(rec, `T07: percorso canonico mancante nelle Raccomandazioni: ${recs.mixedStrategies.map(x => x.path).join(' | ')}`)
      assert.equal(rec.strategyKey, ms.strategyKey)
      assert.equal(rec.samples, 1)
      assert.equal(rec.verifiedCount, 1)

      const unknownItem = models.items.find(i => i.provider === 'openai' && i.model === 'gpt-6.2-sol' && i.effort === 'medium' && i.stage === 'initial')
      assert.ok(unknownItem, 'T08: il tentativo sconosciuto resta visibile per affidabilità operativa')
      assert.equal(unknownItem.unknownAttempts, 1)
      assert.equal(unknownItem.attempts, 0)
      assert.equal(unknownItem.strategyTasks, null)
      assert.equal(unknownItem.observedStrategyCost, null)
    } finally {
      db.close()
    }
  } finally { env.cleanup() }
})

test('REV14-05/T09-T10: distribuzione dei percorsi effettivi e consumi strategici completi', async () => {
  const env = makeTempEnv()
  try {
    savePricingConfig(REV14_EUR_LUNA_PRICING, env.codexHome)
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      const base = '2026-12-19T10:00:00.000Z'
      const ts = offset => new Date(Date.parse(base) + offset * 1000).toISOString()

      // T09 Task A: Luna Medium -> Luna High (recuperato).
      insertRunRow(db, { runId: 'r14-05-t09-a', status: 'verified', startedAt: base })
      insertAttemptRow(db, { runId: 'r14-05-t09-a', attempt: 1, stage: 'initial', provider: 'openai', model: 'gpt-6-luna', effort: 'medium', outcome: 'failed' })
      insertAttemptRow(db, { runId: 'r14-05-t09-a', attempt: 2, stage: 'replacement', provider: 'openai', model: 'gpt-6-luna', effort: 'high', outcome: 'assisted' })
      insertUsageRow(db, { id: 'u14-05-t09-a-med', runId: 'r14-05-t09-a', attempt: 1, provider: 'openai', model: 'gpt-6-luna', effort: 'medium', at: ts(0), inputTokens: 50, outputTokens: 50 })
      insertUsageRow(db, { id: 'u14-05-t09-a-high', runId: 'r14-05-t09-a', attempt: 2, provider: 'openai', model: 'gpt-6-luna', effort: 'high', at: ts(1), inputTokens: 50, outputTokens: 50 })

      // T09 Task B: Luna Medium verificato direttamente.
      insertRunRow(db, { runId: 'r14-05-t09-b', status: 'verified', startedAt: base })
      insertAttemptRow(db, { runId: 'r14-05-t09-b', attempt: 1, stage: 'initial', provider: 'openai', model: 'gpt-6-luna', effort: 'medium', outcome: 'autonomous' })
      insertUsageRow(db, { id: 'u14-05-t09-b-med', runId: 'r14-05-t09-b', attempt: 1, provider: 'openai', model: 'gpt-6-luna', effort: 'medium', at: ts(2), inputTokens: 50, outputTokens: 50 })

      // T10 Task C: Luna High come modello iniziale.
      insertRunRow(db, { runId: 'r14-05-t10-c', status: 'verified', startedAt: base })
      insertAttemptRow(db, { runId: 'r14-05-t10-c', attempt: 1, stage: 'initial', provider: 'openai', model: 'gpt-6-luna', effort: 'high', outcome: 'autonomous' })
      insertUsageRow(db, { id: 'u14-05-t10-c-high', runId: 'r14-05-t10-c', attempt: 1, provider: 'openai', model: 'gpt-6-luna', effort: 'high', at: ts(3), inputTokens: 50, outputTokens: 50 })

      // T10 Task D: Luna Medium indisponibile -> Luna High primo modello disponibile.
      insertRunRow(db, { runId: 'r14-05-t10-d', status: 'verified', startedAt: base })
      insertAttemptRow(db, {
        runId: 'r14-05-t10-d', attempt: 1, stage: 'initial', provider: 'openai', model: 'gpt-6-luna',
        effort: 'medium', outcome: null, executionStatus: 'unavailable', confidence: 'unverified',
        observedModel: null, observedEffort: null,
      })
      insertAttemptRow(db, { runId: 'r14-05-t10-d', attempt: 2, stage: 'replacement', provider: 'openai', model: 'gpt-6-luna', effort: 'high', outcome: 'autonomous' })
      insertUsageRow(db, { id: 'u14-05-t10-d-high', runId: 'r14-05-t10-d', attempt: 2, provider: 'openai', model: 'gpt-6-luna', effort: 'high', at: ts(4), inputTokens: 50, outputTokens: 50 })

      const ctx = buildCostContext(db, env.codexHome)
      const models = getModels(db, parseFilters({}), ctx)
      approx(models.economics.observedStrategyCost, 0.0070, 1e-12)
      assert.equal(models.economics.executedStrategyTokens, 500)

      // T09: stessa strategia iniziale Luna Medium con due percorsi effettivi diversi.
      const mediumInit = models.items.find(m => m.model === 'gpt-6-luna' && m.effort === 'medium' && m.stage === 'initial')
      assert.ok(mediumInit)
      assert.equal(mediumInit.strategyTasks, 2)
      assert.equal(mediumInit.strategyVerifiedTasks, 2)
      assert.equal(mediumInit.strategyTokens, 300)
      assert.equal(mediumInit.strategyAttempts, 3)
      assert.equal(mediumInit.strategyDirectSuccessCount, 1)
      assert.equal(mediumInit.strategyRecoveredSuccessCount, 1)
      assert.equal(mediumInit.strategyRecoveryRatePct, 50)
      const dist = mediumInit.strategyExecutedPaths
      assert.equal(Array.isArray(dist) && dist.length, 2)
      const directEntry = dist.find(e => e.path.length === 1 && e.path[0] === 'gpt-6-luna medium')
      const recoveredEntry = dist.find(e => e.path.length === 2 && e.path[0] === 'gpt-6-luna medium' && e.path[1] === 'gpt-6-luna high')
      assert.ok(directEntry && recoveredEntry, 'Distribuzione percorsi mancante')
      assert.equal(directEntry.tasks, 1)
      assert.equal(directEntry.verified, 1)
      assert.equal(recoveredEntry.tasks, 1)
      assert.equal(recoveredEntry.verified, 1)
      assert.deepEqual(mediumInit.strategyBreakdown.executedPaths, dist)
      approx(mediumInit.observedStrategyCost, 0.0042, 1e-12)

      // T10: stesso modello Luna High come iniziale e come sostituto dopo indisponibilità.
      const highInit = models.items.find(m => m.model === 'gpt-6-luna' && m.effort === 'high' && m.stage === 'initial')
      assert.ok(highInit)
      assert.equal(highInit.strategyTasks, 2)
      assert.equal(highInit.strategyTokens, 200)
      assert.equal(highInit.strategyAttempts, 2)
      approx(highInit.observedStrategyCost, 0.0028, 1e-12)
      assert.equal(highInit.strategyUnavailableAttempts, 1)
      assert.equal(highInit.strategyDirectSuccessCount, 2)
      assert.equal(highInit.strategyRecoveredSuccessCount, 0)
      assert.equal(highInit.strategyRecoveryRatePct, 0)

      // CSV strategico: consumi strategici completi e riconciliazione con il motore economico.
      const rows = parseCsvRowsForTest(exportModelsCsv(models))
      const medRow = rows.find(r => r.strategy_type === 'ordinary' && r.model === 'gpt-6-luna' && r.effort === 'medium' && r.stage === 'initial')
      const highRow = rows.find(r => r.strategy_type === 'ordinary' && r.model === 'gpt-6-luna' && r.effort === 'high' && r.stage === 'initial')
      assert.ok(medRow && highRow, `Righe strategiche mancanti: ${JSON.stringify(rows.map(r => [r.strategy_type, r.effort, r.stage]))}`)
      assert.equal(medRow.strategy_tasks, '2')
      assert.equal(medRow.strategy_tokens, '300')
      assert.equal(medRow.strategy_attempts, '3')
      assert.equal(medRow.direct_success_count, '1')
      assert.equal(medRow.recovered_success_count, '1')
      assert.equal(medRow.recovery_rate_pct, '50')
      approx(Number(medRow.observed_cost_total), 0.0042, 1e-12)
      approx(Number(medRow.observed_strategy_cost), 0.0042, 1e-12)
      const csvPaths = JSON.parse(medRow.executed_paths)
      assert.equal(csvPaths.length, 2)
      assert.ok(csvPaths.some(p => JSON.stringify(p.path) === JSON.stringify(['gpt-6-luna medium'])))
      assert.ok(csvPaths.some(p => JSON.stringify(p.path) === JSON.stringify(['gpt-6-luna medium', 'gpt-6-luna high'])))

      assert.equal(highRow.strategy_tasks, '2')
      assert.equal(highRow.strategy_tokens, '200')
      assert.equal(highRow.strategy_attempts, '2')
      approx(Number(highRow.observed_cost_total), 0.0028, 1e-12)
      approx(Number(highRow.observed_strategy_cost), 0.0028, 1e-12)
      const distinct = new Map(rows.map(r => [r.strategy_id, Number(r.strategy_tokens || 0)]))
      assert.equal([...distinct.values()].reduce((a, b) => a + b, 0), 500)
      approx(rows.reduce((s, r) => s + Number(r.observed_cost_total || 0), 0), 0.0070, 1e-12)
    } finally {
      db.close()
    }
  } finally { env.cleanup() }
})

test('REV14-06/T11-T12: riconciliazione CSV, JSON e dashboard e indipendenza dall\'ordine dei run', async () => {
  const env = makeTempEnv()
  try {
    savePricingConfig({
      currency: 'USD',
      versions: [
        { provider: 'eurprov', model: 'work-eur', currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z' },
        { provider: 'usdprov', model: 'work-usd', currency: 'USD', input_per_m: 42.0, output_per_m: 42.0, valid_from: '2026-01-01T00:00:00.000Z' },
      ],
    }, env.codexHome)
    const paths = resolveAnalyticsPaths(env.codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      const eurAt = '2026-10-15T10:00:00.000Z'
      const usdAt = '2026-12-15T10:00:00.000Z'
      insertRunRow(db, { runId: 'r14-11-eur', status: 'verified' })
      insertAttemptRow(db, { runId: 'r14-11-eur', attempt: 1, provider: 'eurprov', model: 'work-eur', effort: 'medium', outcome: 'autonomous' })
      insertUsageRow(db, { id: 'u14-11-eur', runId: 'r14-11-eur', attempt: 1, provider: 'eurprov', model: 'work-eur', effort: 'medium', at: eurAt, inputTokens: 50, outputTokens: 50 })

      insertRunRow(db, { runId: 'r14-11-usd', status: 'verified' })
      insertAttemptRow(db, { runId: 'r14-11-usd', attempt: 1, provider: 'usdprov', model: 'work-usd', effort: 'medium', outcome: 'autonomous' })
      insertUsageRow(db, { id: 'u14-11-usd', runId: 'r14-11-usd', attempt: 1, provider: 'usdprov', model: 'work-usd', effort: 'medium', at: usdAt, inputTokens: 50, outputTokens: 50 })

      insertRunRow(db, { runId: 'r14-11-mix', status: 'verified' })
      insertAttemptRow(db, {
        runId: 'r14-11-mix', attempt: 1, provider: 'eurprov', model: 'work-eur', effort: 'low',
        outcome: 'assisted', confidence: 'mixed_models',
      })
      insertUsageRow(db, { id: 'u14-11-mix-eur', runId: 'r14-11-mix', attempt: 1, provider: 'eurprov', model: 'work-eur', effort: 'low', at: eurAt, inputTokens: 50, outputTokens: 50 })
      insertUsageRow(db, { id: 'u14-11-mix-usd', runId: 'r14-11-mix', attempt: 1, provider: 'usdprov', model: 'work-usd', effort: 'high', at: usdAt, inputTokens: 50, outputTokens: 50 })

      const ctx = buildCostContext(db, env.codexHome)
      const models = getModels(db, parseFilters({}), ctx)
      const eco = models.economics
      approx(eco.observedStrategyByCurrency.EUR, 0.0028, 1e-12)
      approx(eco.observedStrategyByCurrency.USD, 0.0084, 1e-12)
      assert.equal(eco.executedStrategyTokens, 400)
      assert.equal(eco.observedTotalTokens, 400)

      const rows = parseCsvRowsForTest(exportModelsCsv(models))
      const sumByCurrency = cur => rows.filter(r => r.currency === cur).reduce((s, r) => s + Number(r.observed_cost_total || 0), 0)
      approx(sumByCurrency('EUR'), 0.0028, 1e-12)
      approx(sumByCurrency('USD'), 0.0084, 1e-12)
      const distinct = new Map(rows.map(r => [r.strategy_id, Number(r.strategy_tokens || 0)]))
      assert.equal([...distinct.values()].reduce((a, b) => a + b, 0), 400)
      const metricsRows = parseCsvRowsForTest(exportModelMetricsCsv(models))
      assert.equal(metricsRows.reduce((s, r) => s + Number(r.tokens || 0), 0), 400)

      // CLI e HTTP: strategie e modelli esportano gli stessi contenuti.
      const cliStrategies = spawnSync(process.execPath, [CLI_PATH, 'analytics', 'export', 'strategies.csv'], {
        cwd: env.projectA, env: { ...process.env, CODEX_HOME: env.codexHome, CODEX_THREAD_ID: '' }, encoding: 'utf8',
      })
      assert.equal(cliStrategies.status, 0, cliStrategies.stderr)
      assert.equal(cliStrategies.stdout, exportStrategiesCsv(models))
      const cliModels = spawnSync(process.execPath, [CLI_PATH, 'analytics', 'export', 'models.csv'], {
        cwd: env.projectA, env: { ...process.env, CODEX_HOME: env.codexHome, CODEX_THREAD_ID: '' }, encoding: 'utf8',
      })
      assert.equal(cliModels.status, 0, cliModels.stderr)
      assert.equal(cliModels.stdout, exportModelMetricsCsv(models))

      const srv = await createDashboardServer({ codexHome: env.codexHome, port: 0, extraProjectRoots: [env.projectA] })
      const get = path => new Promise((resolvePromise, reject) => {
        import('node:http').then(({ default: http }) => {
          const req = http.request({
            hostname: '127.0.0.1', port: srv.port, path, method: 'GET', agent: false,
            headers: { Host: `127.0.0.1:${srv.port}` },
          }, res => {
            const chunks = []
            res.on('data', c => chunks.push(c))
            res.on('end', () => resolvePromise({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }))
          })
          req.on('error', reject)
          req.end()
        })
      })
      try {
        const httpCsv = await get('/api/export/csv')
        assert.equal(httpCsv.status, 200)
        assert.equal(httpCsv.body, cliStrategies.stdout)
        const httpModels = await get('/api/export/models.csv')
        assert.equal(httpModels.status, 200)
        assert.equal(httpModels.body, cliModels.stdout)
        const apiModels = JSON.parse((await get('/api/models')).body)
        approx(apiModels.economics.observedStrategyByCurrency.EUR, 0.0028, 1e-12)
        approx(apiModels.economics.observedStrategyByCurrency.USD, 0.0084, 1e-12)
        const apiCosts = JSON.parse((await get('/api/costs?mode=per_verified_task')).body)
        approx(apiCosts.economics.observedStrategyByCurrency.EUR, 0.0028, 1e-12)
        approx(apiCosts.economics.observedStrategyByCurrency.USD, 0.0084, 1e-12)
      } finally {
        await srv.close()
      }
    } finally {
      db.close()
    }
  } finally { env.cleanup() }

  // T12: dataset combinato con identificativi e ordine di inserimento permutati.
  const runVariant = async (variant) => {
    const vEnv = makeTempEnv()
    try {
      savePricingConfig(REV14_EUR_LUNA_PRICING, vEnv.codexHome)
      const vPaths = resolveAnalyticsPaths(vEnv.codexHome)
      const vDb = await openAnalyticsDb(vPaths.analyticsDir)
      try {
        const base = '2026-12-19T10:00:00.000Z'
        const ts = offset => new Date(Date.parse(base) + offset * 1000).toISOString()
        const ids = variant === 1
          ? ['a-ordinary', 'b-recovered', 'c-mixed', 'd-unavail', 'e-stopped']
          : ['z-unavail', 'y-stopped', 'x-mixed', 'w-recovered', 'v-ordinary']
        const [ordinaryId, recoveredId, mixedId, unavailId, stoppedId] = ids
        const logical = [
          () => {
            insertRunRow(vDb, { runId: ordinaryId, status: 'verified', startedAt: base })
            insertAttemptRow(vDb, { runId: ordinaryId, attempt: 1, stage: 'initial', provider: 'openai', model: 'gpt-6-luna', effort: 'medium', outcome: 'autonomous' })
            insertUsageRow(vDb, { id: `u-${variant}-1`, runId: ordinaryId, attempt: 1, provider: 'openai', model: 'gpt-6-luna', effort: 'medium', at: ts(0), inputTokens: 50, outputTokens: 50 })
          },
          () => {
            insertRunRow(vDb, { runId: recoveredId, status: 'verified', startedAt: base })
            insertAttemptRow(vDb, { runId: recoveredId, attempt: 1, stage: 'initial', provider: 'openai', model: 'gpt-6-luna', effort: 'medium', outcome: 'failed' })
            insertAttemptRow(vDb, { runId: recoveredId, attempt: 2, stage: 'replacement', provider: 'openai', model: 'gpt-6-luna', effort: 'high', outcome: 'assisted' })
            insertUsageRow(vDb, { id: `u-${variant}-2a`, runId: recoveredId, attempt: 1, provider: 'openai', model: 'gpt-6-luna', effort: 'medium', at: ts(1), inputTokens: 50, outputTokens: 50 })
            insertUsageRow(vDb, { id: `u-${variant}-2b`, runId: recoveredId, attempt: 2, provider: 'openai', model: 'gpt-6-luna', effort: 'high', at: ts(2), inputTokens: 50, outputTokens: 50 })
          },
          () => {
            insertRunRow(vDb, { runId: mixedId, status: 'verified', startedAt: base })
            insertAttemptRow(vDb, { runId: mixedId, attempt: 1, stage: 'initial', provider: 'openai', model: 'gpt-6-luna', effort: 'medium', outcome: 'failed', confidence: 'mixed_efforts' })
            insertUsageRow(vDb, { id: `u-${variant}-3a`, runId: mixedId, attempt: 1, provider: 'openai', model: 'gpt-6-luna', effort: 'medium', at: ts(3), inputTokens: 50, outputTokens: 50 })
            insertUsageRow(vDb, { id: `u-${variant}-3b`, runId: mixedId, attempt: 1, provider: 'openai', model: 'gpt-6-luna', effort: 'low', at: ts(4), inputTokens: 50, outputTokens: 50 })
          },
          () => {
            insertRunRow(vDb, { runId: unavailId, status: 'verified', startedAt: base })
            insertAttemptRow(vDb, {
              runId: unavailId, attempt: 1, stage: 'initial', provider: 'openai', model: 'gpt-6-luna',
              effort: 'medium', outcome: null, executionStatus: 'unavailable', confidence: 'unverified',
              observedModel: null, observedEffort: null,
            })
            insertAttemptRow(vDb, { runId: unavailId, attempt: 2, stage: 'replacement', provider: 'openai', model: 'gpt-6-luna', effort: 'high', outcome: 'assisted' })
            insertUsageRow(vDb, { id: `u-${variant}-4a`, runId: unavailId, attempt: 1, provider: 'openai', model: 'gpt-6-luna', effort: 'medium', at: ts(5), inputTokens: 50, outputTokens: 50 })
            insertUsageRow(vDb, { id: `u-${variant}-4b`, runId: unavailId, attempt: 2, provider: 'openai', model: 'gpt-6-luna', effort: 'high', at: ts(6), inputTokens: 50, outputTokens: 50 })
          },
          () => {
            insertRunRow(vDb, { runId: stoppedId, status: 'stopped', startedAt: base })
            insertAttemptRow(vDb, { runId: stoppedId, attempt: 1, stage: 'initial', provider: 'openai', model: 'gpt-6-luna', effort: 'medium', outcome: 'stopped', confidence: 'mixed_efforts' })
            insertUsageRow(vDb, { id: `u-${variant}-5a`, runId: stoppedId, attempt: 1, provider: 'openai', model: 'gpt-6-luna', effort: 'medium', at: ts(7), inputTokens: 50, outputTokens: 50 })
            insertUsageRow(vDb, { id: `u-${variant}-5b`, runId: stoppedId, attempt: 1, provider: 'openai', model: 'gpt-6-luna', effort: 'low', at: ts(8), inputTokens: 50, outputTokens: 50 })
          },
        ]
        const executionOrder = variant === 1 ? [0, 1, 2, 3, 4] : [4, 3, 2, 1, 0]
        for (const idx of executionOrder) logical[idx]()
        const ctx = buildCostContext(vDb, vEnv.codexHome)
        const models = getModels(vDb, parseFilters({}), ctx)
        const recs = generateRecommendations(vDb, { minSamples: 10 })
        return {
          economics: models.economics,
          items: models.items.map(i => ({
            provider: i.provider, model: i.model, effort: i.effort, stage: i.stage,
            attempts: i.attempts, tokens: i.tokens, usageCalls: i.usageCalls,
            unavailableAttempts: i.unavailableAttempts, unknownAttempts: i.unknownAttempts,
            mixedAttempts: i.mixedAttempts, strategyTasks: i.strategyTasks,
            strategyVerifiedTasks: i.strategyVerifiedTasks, strategyTokens: i.strategyTokens,
            strategyAttempts: i.strategyAttempts, observedStrategyCost: i.observedStrategyCost,
            observedStrategyByCurrency: i.observedStrategyByCurrency,
            effectiveStrategyByCurrency: i.effectiveStrategyByCurrency,
            strategyExecutedPaths: i.strategyExecutedPaths,
            strategyDirectSuccessCount: i.strategyDirectSuccessCount,
            strategyRecoveredSuccessCount: i.strategyRecoveredSuccessCount,
            strategyRecoveryRatePct: i.strategyRecoveryRatePct,
            strategyUnavailableAttempts: i.strategyUnavailableAttempts,
            strategyUnknownAttempts: i.strategyUnknownAttempts,
          })),
          mixedStrategies: models.mixedStrategies,
          recsMixed: recs.mixedStrategies,
          recsItems: recs.items.map(i => ({ id: i.id, kind: i.kind, provider: i.provider, model: i.model, effort: i.effort, evidence: i.evidence })),
        }
      } finally {
        vDb.close()
      }
    } finally { vEnv.cleanup() }
  }
  const snapA = await runVariant(1)
  const snapB = await runVariant(2)
  assert.deepEqual(snapA, snapB, 'L\'aggregazione deve essere indipendente dagli identificativi e dall\'ordine dei run')
})

test('REV14-07/T13: invarianti canoniche su dataset generativi con seed riproducibile', async () => {
  const makeRng = (seed) => {
    let t = seed >>> 0
    return () => {
      t += 0x6D2B79F5
      let r = Math.imul(t ^ (t >>> 15), 1 | t)
      r ^= r + Math.imul(r ^ (r >>> 7), 61 | r)
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296
    }
  }
  const providers = [
    { provider: 'eurprov', models: ['gpt-6-luna', 'gpt-6-sol', 'gpt-6-astra'], efforts: ['low', 'medium', 'high'] },
    { provider: 'usdprov', models: ['u-luna', 'u-sol', 'u-astra'], efforts: ['low', 'medium', 'high'] },
  ]
  const pricing = {
    currency: 'EUR',
    versions: [
      ...providers[0].models.map(model => ({ provider: 'eurprov', model, currency: 'EUR', input_per_m: 14.0, output_per_m: 14.0, valid_from: '2026-01-01T00:00:00.000Z' })),
      ...providers[1].models.map(model => ({ provider: 'usdprov', model, currency: 'USD', input_per_m: 42.0, output_per_m: 42.0, valid_from: '2026-01-01T00:00:00.000Z' })),
    ],
  }
  for (const seed of [7, 42, 2026]) {
    const env = makeTempEnv()
    try {
      savePricingConfig(pricing, env.codexHome)
      const paths = resolveAnalyticsPaths(env.codexHome)
      const db = await openAnalyticsDb(paths.analyticsDir)
      try {
        const rng = makeRng(seed)
        const pick = arr => arr[Math.floor(rng() * arr.length)]
        const base = '2026-12-19T10:00:00.000Z'
        let clock = 0
        const ts = () => new Date(Date.parse(base) + (clock++) * 1000).toISOString()
        const randomStep = () => {
          const p = pick(providers)
          return { provider: p.provider, model: pick(p.models), effort: pick(p.efforts) }
        }

        for (let i = 0; i < 24; i++) {
          const runId = `gen-${seed}-${String(i).padStart(2, '0')}`
          const status = pick(['verified', 'verified', 'verified', 'failed', 'stopped'])
          insertRunRow(db, { runId, status, startedAt: base })
          const attemptCount = 1 + Math.floor(rng() * 3)
          for (let att = 1; att <= attemptCount; att++) {
            const stage = att === 1 ? 'initial' : 'replacement'
            const planned = randomStep()
            const stateRoll = rng()
            const state = stateRoll < 0.72 ? 'executed' : (stateRoll < 0.88 ? 'unavailable' : 'unknown')
            if (state === 'unavailable') {
              insertAttemptRow(db, {
                runId, attempt: att, stage, provider: planned.provider, model: planned.model, effort: planned.effort,
                outcome: null, executionStatus: 'unavailable', confidence: 'unverified',
                observedModel: null, observedEffort: null,
              })
              if (rng() < 0.3) {
                const step = randomStep()
                insertUsageRow(db, {
                  id: `u-${seed}-${i}-${att}-unavail`, runId, attempt: att, provider: step.provider, model: step.model,
                  effort: step.effort, at: ts(), inputTokens: 50, outputTokens: 50,
                })
              }
              continue
            }
            if (state === 'unknown') {
              insertAttemptRow(db, {
                runId, attempt: att, stage, provider: planned.provider, model: planned.model, effort: planned.effort,
                outcome: null, executionStatus: null, confidence: 'unverified',
                observedModel: planned.model, observedEffort: planned.effort,
              })
              if (rng() < 0.3) {
                const step = randomStep()
                insertUsageRow(db, {
                  id: `u-${seed}-${i}-${att}-unknown`, runId, attempt: att, provider: step.provider, model: step.model,
                  effort: step.effort, at: ts(), inputTokens: 50, outputTokens: 50,
                })
              }
              continue
            }
            const outcome = pick(['autonomous', 'assisted', 'assisted', 'failed', 'failed', 'stopped'])
            const usageCount = rng() < 0.76 ? 1 + Math.floor(rng() * 3) : 0
            const steps = Array.from({ length: usageCount }, () => randomStep())
            const distinctModels = new Set(steps.map(s => s.model))
            const distinctProviders = new Set(steps.map(s => s.provider))
            const distinctEfforts = new Set(steps.map(s => s.effort))
            const mixedModel = distinctModels.size > 1
            const mixedProvider = distinctProviders.size > 1
            const mixedEffort = distinctEfforts.size > 1
            const confidence = mixedModel
              ? 'mixed_models'
              : (mixedProvider ? 'mixed_providers' : (mixedEffort ? 'mixed_efforts' : 'verified'))
            const first = steps[0]
            insertAttemptRow(db, {
              runId, attempt: att, stage, provider: planned.provider, model: planned.model, effort: planned.effort,
              outcome, executionStatus: 'executed', confidence,
              observedModel: first ? first.model : planned.model,
              observedEffort: first ? first.effort : planned.effort,
            })
            for (let k = 0; k < steps.length; k++) {
              const step = steps[k]
              insertUsageRow(db, {
                id: `u-${seed}-${i}-${att}-${k}`, runId, attempt: att, provider: step.provider, model: step.model,
                effort: step.effort, at: ts(), inputTokens: 50, outputTokens: 50,
              })
            }
          }
        }

        const ctx = buildCostContext(db, env.codexHome)
        const models = getModels(db, parseFilters({}), ctx)
        const recs = generateRecommendations(db, { minSamples: 1000 })
        const eco = models.economics

        // Invariante stato dei tentativi.
        assert.equal(eco.plannedAttempts, eco.executedAttempts + eco.unavailableAttempts + eco.unknownAttempts, `seed ${seed}: planned != executed + unavailable + unknown`)
        // Invariante conservazione dei token.
        assert.equal(
          eco.observedTotalTokens,
          eco.executedStrategyTokens + eco.unavailableAttemptTokens + eco.unknownAttemptTokens + eco.unreconciledAttemptTokens + eco.unattributedTokens,
          `seed ${seed}: token non conservati`,
        )
        // Invariante conservazione dei costi per valuta.
        const currencies = new Set([
          ...Object.keys(eco.observedTotalByCurrency || {}),
          ...Object.keys(eco.observedStrategyByCurrency || {}),
          ...Object.keys(eco.unavailableAttemptByCurrency || {}),
          ...Object.keys(eco.unknownAttemptByCurrency || {}),
        ])
        for (const cur of currencies) {
          const expected = (eco.observedStrategyByCurrency?.[cur] || 0)
            + (eco.unavailableAttemptByCurrency?.[cur] || 0)
            + (eco.unknownAttemptByCurrency?.[cur] || 0)
            + (eco.unreconciledAttemptByCurrency?.[cur] || 0)
          approx(eco.observedTotalByCurrency?.[cur] || 0, expected, 1e-9)
        }

        // Invariante esportazioni: CSV strategico riconciliato con il motore economico.
        const rows = parseCsvRowsForTest(exportModelsCsv(models))
        for (const cur of Object.keys(eco.observedStrategyByCurrency || {})) {
          const csvSum = rows.filter(r => r.currency === cur).reduce((s, r) => s + Number(r.observed_cost_total || 0), 0)
          approx(csvSum, eco.observedStrategyByCurrency[cur], 1e-9)
        }
        const csvTokenByStrategy = new Map(rows.map(r => [r.strategy_id, Number(r.strategy_tokens || 0)]))
        assert.equal([...csvTokenByStrategy.values()].reduce((a, b) => a + b, 0), eco.executedStrategyTokens, `seed ${seed}: token strategici CSV non riconciliati`)

        // Invarianti identità strategica, esito finale e conteggi tra Modelli e Raccomandazioni.
        const modelByKey = new Map()
        for (const ms of models.mixedStrategies) {
          const cur = modelByKey.get(ms.strategyKey) || { tasks: 0, verified: 0, failed: 0, stopped: 0, path: ms.strategyPath }
          cur.tasks += ms.tasks
          cur.verified += ms.verifiedTasks
          cur.failed += ms.failedTasks
          cur.stopped += ms.stoppedTasks
          modelByKey.set(ms.strategyKey, cur)
        }
        const recByKey = new Map()
        for (const rec of recs.mixedStrategies) {
          const cur = recByKey.get(rec.strategyKey) || { samples: 0, verified: 0, failed: 0, stopped: 0, path: rec.path }
          cur.samples += rec.samples
          cur.verified += rec.verifiedCount
          cur.failed += rec.failedCount
          cur.stopped += rec.stoppedCount
          recByKey.set(rec.strategyKey, cur)
        }
        assert.equal(recByKey.size, modelByKey.size, `seed ${seed}: strategie miste diverse tra viste`)
        for (const [key, rec] of recByKey) {
          const ms = modelByKey.get(key)
          assert.ok(ms, `seed ${seed}: strategyKey ${key} mancante in Modelli`)
          assert.equal(rec.path, ms.path, `seed ${seed}: etichette percorso divergenti`)
          assert.equal(rec.samples, ms.tasks, `seed ${seed}: campioni divergenti per ${key}`)
          assert.equal(rec.verified, ms.verified, `seed ${seed}: verificati divergenti per ${key}`)
          assert.equal(rec.failed, ms.failed, `seed ${seed}: falliti divergenti per ${key}`)
          assert.equal(rec.stopped, ms.stopped, `seed ${seed}: interrotti divergenti per ${key}`)
        }
      } finally {
        db.close()
      }
    } finally { env.cleanup() }
  }
})


async function withRev15Data(check) {
  const env = makeTempEnv()
  try {
    savePricingConfig(REV14_EUR_LUNA_PRICING, env.codexHome)
    const db = await openAnalyticsDb(resolveAnalyticsPaths(env.codexHome).analyticsDir)
    try {
      const model = 'gpt-6-luna'
      const at = '2026-12-19T10:00:00.000Z'
      const ctx = buildCostContext(db, env.codexHome)
      const addRun = (runId, stages) => {
        insertRunRow(db, { runId, status: 'verified', startedAt: at })
        stages.forEach(([outcome, ...efforts], i) => {
          const attempt = i + 1
          insertAttemptRow(db, {
            runId, attempt, model, stage: i ? 'replacement' : 'initial',
            effort: efforts[0] || 'medium', outcome,
            executionStatus: outcome === null ? 'unavailable' : 'executed',
            confidence: efforts.length > 1 ? 'mixed_efforts' : 'verified',
          })
          efforts.forEach((effort, j) => insertUsageRow(db, {
            id: [runId, i, j].join('-'), runId, attempt, provider: 'openai', model, effort, at,
          }))
        })
      }
      const csv = () => parseCsvRowsForTest(exportStrategiesCsv(getModels(db, parseFilters({}), ctx)))
      check({ db, ctx, addRun, csv, model, at })
    } finally { db.close() }
  } finally { env.cleanup() }
}

test('REV15: il recupero dipende dai tentativi eseguiti anche se la terna resta identica', () =>
  withRev15Data(({ addRun, csv }) => {
    addRun('retry', [['failed', 'medium'], ['autonomous', 'medium']])
    addRun('direct', [['autonomous', 'low', 'high']])
    const rows = csv()
    const counts = type => {
      const row = rows.find(r => r.strategy_type === type)
      return [row.strategy_attempts, row.direct_success_count, row.recovered_success_count, row.recovery_rate_pct]
    }
    assert.deepEqual(counts('ordinary'), ['2', '0', '1', '100'])
    assert.deepEqual(counts('mixed'), ['1', '1', '0', '0'])
  }))

test('REV15: percentuali CSV circoscritte alle esecuzioni della strategia', () =>
  withRev15Data(({ addRun, csv }) => {
    addRun('normal', [['autonomous', 'medium']])
    addRun('mixed', [['failed', 'medium'], ['assisted', 'low', 'high']])
    const rows = csv()
    const rates = type => {
      const row = rows.find(r => r.strategy_type === type)
      return [row.evaluated_attempts, row.autonomous_pct, row.assisted_pct, row.failed_pct]
    }
    assert.deepEqual(rates('ordinary'), ['1', '100', '0', '0'])
    assert.deepEqual(rates('mixed'), ['2', '0', '50', '50'])
  }))

test('REV15: identità CSV invariata quando il primo modello disponibile cambia fase', () =>
  withRev15Data(({ addRun, csv }) => {
    addRun('fallback', [[null], ['autonomous', 'high']])
    const [before] = csv()
    addRun('initial', [['autonomous', 'high']])
    const [after] = csv()
    assert.equal(after.strategy_tasks, '2')
    assert.equal(after.strategy_id, before.strategy_id)
    assert.equal(after.strategy_key, before.strategy_key)
    assert.equal(after.direct_success_count, '2')
  }))

test('REV15: le richieste senza tentativo restano osservate ma da riconciliare', () =>
  withRev15Data(({ db, ctx, addRun, model, at }) => {
    addRun('partial', [['failed', 'medium'], ['autonomous', 'high']])
    db.exec("UPDATE usage SET attempt = NULL WHERE attempt = 1")
    insertUsageRow(db, { id: 'zero', runId: 'partial', attempt: 0, provider: 'openai', model, effort: 'low', at })
    const view = getCostsView(db, parseFilters({ mode: 'per_verified_task' }), ctx)
    const [task] = view.taskUnits
    assert.equal(task.tokens.unreconciled, 200)
    assert.equal(task.tokens.strategy, 100)
    assert.equal(task.tokens.observed, 300)
    assert.equal(task.attempts.withTelemetry, 1)
    assert.equal(task.costs.effectiveTotal, null)
    approx(task.costs.unreconciledAttemptCost, 0.0028)
    assert.equal(getModels(db, parseFilters({}), ctx).mixedStrategies.length, 0)
  }))

test('dashboard: riusa soltanto la versione corrente con pagina e asset disponibili', async t => {
  const env = makeTempEnv()
  t.after(() => env.cleanup())
  const { codexHome } = env
  const srv = await createDashboardServer({ codexHome })
  t.after(() => srv.close())
  srv.writeServerState()
  const file = resolveAnalyticsPaths(codexHome).server
  const health = await (await fetch(srv.url + '/api/health')).json()
  assert.ok(health.version)
  assert.equal(health.version, srv.state.version)
  assert.equal((await prepareDashboardStart(codexHome)).port, srv.port)
  writeJsonAtomic0600(file, { ...srv.state, version: '0.0.1' })
  assert.equal(await probeExistingServer(codexHome), null)
  srv.writeServerState()
  const [handler] = srv.server.listeners('request')
  let missing = '/'
  srv.server.removeListener('request', handler)
  srv.server.on('request', (req, res) => {
    if (req.url === missing) return res.writeHead(404).end()
    return handler(req, res)
  })
  for (missing of ['/', '/app.js', '/styles.css', '/vendor/echarts/echarts.min.js']) {
    assert.equal(await probeExistingServer(codexHome), null, missing)
  }
  assert.equal(fs.existsSync(file), true, 'la verifica non deve cancellare lo stato')
})

test('dashboard: sostituisce un server precedente con health 200 anche senza index.html', async t => {
  const env = makeTempEnv()
  const { codexHome } = env
  const child = spawn(process.execPath, ['-e', `
    const server = require('node:http').createServer((req, res) => {
      res.setHeader('Content-Type', 'application/json')
      if (req.url === '/api/health') return res.end(JSON.stringify({
        ok: true, service: 'codex-orchestrator-dashboard', port: server.address().port
      }))
      if (req.url === '/api/session') return res.end(JSON.stringify({ csrfToken: 'synthetic' }))
      res.writeHead(404).end()
    })
    server.listen(0, '127.0.0.1', () => process.send(server.address().port))
  `], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] })
  t.after(() => {
    if (child.exitCode === null && !child.signalCode) child.kill()
    env.cleanup()
  })
  const [port] = await once(child, 'message', { signal: AbortSignal.timeout(5000) })
  const file = resolveAnalyticsPaths(codexHome).server
  const state = { pid: child.pid, port, tokenHash: sha256Hex('synthetic') }
  writeJsonAtomic0600(file, { ...state, tokenHash: 'unrelated' })
  assert.equal(await prepareDashboardStart(codexHome), null)
  assert.equal(child.killed, false)
  writeJsonAtomic0600(file, state)
  assert.equal(await probeExistingServer(codexHome), null)
  assert.equal((await fetch('http://127.0.0.1:' + port + '/')).status, 404)
  const exited = once(child, 'exit', { signal: AbortSignal.timeout(5000) })
  assert.equal(await prepareDashboardStart(codexHome), null)
  await exited
  assert.equal(fs.existsSync(file), false)
  const replacement = await createDashboardServer({ codexHome, port })
  t.after(() => replacement.close())
  replacement.writeServerState()
  assert.equal((await probeExistingServer(codexHome)).port, port)
  assert.equal((await fetch(replacement.url)).status, 200)
})
