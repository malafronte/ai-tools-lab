import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { appendEvent } from './plugins/codex-orchestrator/review/store.mjs'
import { resolveAnalyticsPaths, projectRootHash } from './plugins/codex-orchestrator/analytics/paths.mjs'
import { loadSettings } from './plugins/codex-orchestrator/analytics/settings.mjs'
import { openAnalyticsDb } from './plugins/codex-orchestrator/analytics/storage/db.mjs'
import { getReviews, parseReviewFilters, reviewReport } from './plugins/codex-orchestrator/analytics/metrics/reviews.mjs'
import { isRunStale } from './plugins/codex-orchestrator/analytics/metrics/economics.mjs'
import { getDemoPayload } from './plugins/codex-orchestrator/analytics/demo.mjs'
import { serializeReviews } from './plugins/codex-orchestrator/analytics/metrics/export.mjs'
import { savePricingConfig } from './plugins/codex-orchestrator/analytics/metrics/costs.mjs'
import { runAnalyticsCli } from './plugins/codex-orchestrator/analytics/index.mjs'
import { runFullSync, createDashboardServer } from './plugins/codex-orchestrator/analytics/server/http.mjs'

const CLI_PATH = fileURLToPath(new URL('./plugins/codex-orchestrator/cli.mjs', import.meta.url))

test('R1, esiti per ticket e denominatori con dati incompleti', () => {
  const events = [{ type: 'review_submitted', round: 1, reviewedVersion: 'v1' }]
  for (const [i, classification] of ['first_seen', 'first_seen', 'late_missed', 'introduced', 'new_evidence', 'invalid', 'duplicate'].entries()) {
    events.push({ type: 'finding_registered', findingId: String(i), criterionId: 'AC', severity: 'P1',
      classification, round: i < 2 ? 1 : 2, detectableVersion: 'v1', proofRef: 'proof' })
  }
  for (const findingId of ['0', '1', '2']) {
    events.push({ type: 'fix_assigned', findingId, fixAttemptId: findingId })
    events.push({ type: 'finding_evaluated', findingId, fixAttemptId: findingId, round: 3, decision: { fromLevel: 3 },
      classification: findingId === '2' ? 'unresolved' : 'verified_fixed', proofRef: 'proof' })
  }
  events.push({ type: 'finding_registered', findingId: '0', classification: 'reopened', round: 4 })
  const c = { campaignId: '=SUM(A1)', quality: 'complete', pendingRuns: 0, events, state: 'incomplete', allocations: [] }
  const report = reviewReport([c, { ...c, pendingRuns: 1, state: 'accepted' }, { ...c, events: [], state: 'cancelled' }])
  const { kpis } = report
  assert.equal(kpis.completeness.value, 2 / 3)
  assert.equal(kpis.firstFix.value, 1 / 3)
  assert.equal(kpis.precision.value, 5 / 6)
  assert.equal(kpis.persistence.value, 1 / 3)
  assert.equal(kpis.acceptance.value, 0)
  assert.equal(kpis.cancelled, 1)
  assert.equal(kpis.unknown, 1)
  assert.equal(kpis.late.length, 3)
  const csv = serializeReviews(reviewReport([c]), 'review-findings.csv')
  assert.equal(csv.trim().split('\r\n').length, 7)
  assert.match(csv, /'=SUM/)
  assert.doesNotMatch(csv, /tokens|observed/)
  assert.equal(reviewReport([]).kpis.acceptance.value, null)
  assert.equal(isRunStale({ status: 'review_rejected', started_at: '2000-01-01' }), false)
})

test('T29/T30/T38 · sync, quote canoniche prima dei filtri, CLI, HTTP ed export', async t => {
  const temp = fs.mkdtempSync(join(tmpdir(), 'arl-metrics-'))
  const home = join(temp, 'home'), root = join(temp, 'project')
  const old = process.env.CODEX_HOME
  process.env.CODEX_HOME = home
  let db, server
  t.after(async () => {
    await server?.close()
    db?.close()
    if (old === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = old
    fs.rmSync(temp, { recursive: true, force: true })
  })
  fs.mkdirSync(root)
  const trace = JSON.parse(fs.readFileSync(new URL('./fixtures/review-loop/contracts/transitions.json', import.meta.url)))
  const now = Date.now()
  const at = i => new Date(now - (10 - i) * 1000).toISOString()
  const projectKey = projectRootHash(root)
  for (const [i, { event }] of trace.entries()) appendEvent({ home, projectKey, campaignId: 'C1', event: { ...event, at: at(i) } })
  await runFullSync(home, [root])
  const cli = (...args) => runAnalyticsCli('analytics', args, { root })
  assert.equal((await cli('reviews')).kpis.acceptance.value, null)
  db = await openAnalyticsDb(resolveAnalyticsPaths(home).analyticsDir)
  const { id } = db.prepare('SELECT id FROM projects').get()
  const rid = trace[3].event.reviewRunId
  for (const run of [rid, 'z-parallel']) db.prepare(`INSERT INTO runs
    (run_id,project_id,thread_id,profile,role,category,status,started_at,finished_at)
    VALUES (?,?,'th','Adaptive','review','coding','verified',?,?)`).run(run, id, at(1), at(5))
  db.prepare("INSERT INTO attempts(run_id,attempt,stage,outcome,execution_status) VALUES (?,1,'initial','autonomous','executed')").run(rid)
  const insert = db.prepare(`INSERT INTO usage (id,source,granularity,project_id,thread_id,run_id,attempt,at,provider,model,effort,total_tokens)
    VALUES (?,'codex-native','request',?,'th',?,1,?,'openai','sample','medium',?)`)
  insert.run('EUR', id, rid, at(2), 8)
  insert.run('USD', id, null, at(3), 12)
  await runFullSync(home, [root])
  const read = () => getReviews(db, parseReviewFilters({ role: 'review' }),
    { priceUsage: u => ({ nano: u.id === 'EUR' ? 1000000000 : u.id === 'USD' ? 3000000000 : null, currency: u.id }) }, loadSettings(home))
  const report = read()
  assert.equal(report.total, 1)
  assert.equal(report.kpis.acceptance.value, 1)
  assert.deepEqual(report.kpis.phases.map(p => [p.phase, p.tokens, p.observed]), [['review', 8, 1], ['supervision', 6, 1.5]])
  assert.deepEqual(report.kpis.costs.map(c => c.costPerAccepted), [1, 1.5])
  insert.run('unknown', id, rid, at(4), 2)
  assert.ok(read().kpis.costs.every(c => c.costPerAccepted === null))
  server = await createDashboardServer({ codexHome: home })
  const get = path => fetch(server.url + '/api/' + path)
  const data = await cli('reviews', '--project')
  assert.deepEqual(await (await get('reviews')).json(), JSON.parse(JSON.stringify(data)))
  assert.equal((await get('reviews?pageSize=-1')).status, 400)
  assert.equal((await get('reviews/not-here')).status, 404)
  assert.equal((await get('reviews/' + data.campaigns[0].campaignId)).status, 200)
  assert.equal((await cli('reviews', '--page=2')).campaigns.length, 0)
  for (const format of ['reviews.csv', 'review-findings.csv', 'reviews.json']) {
    const file = join(temp, format)
    await cli('export', format, '--out', file)
    const text = await (await get('export/' + format)).text()
    assert.equal(text, fs.readFileSync(file, 'utf8'))
    assert.ok(!text.includes(rid))
  }
})

test('demo isolata, costi e filtri validati', () => {
  const { reviews } = getDemoPayload()
  assert.equal(reviews.total, 2)
  assert.equal(reviews.kpis.acceptance.value, 1)
  assert.equal(reviews.campaigns[1].costs[0].tokens, 100000)
  for (const input of [{ severity: 'P9' }, { state: 'private' }, { page: -1 }, { days: 'x' }])
    assert.throws(() => parseReviewFilters(input))
})

test('T29 · review_rejected importato come terminale tecnico distinto', async t => {
  const temp = fs.mkdtempSync(join(tmpdir(), 'arl-rejected-'))
  const home = join(temp, 'home'), root = join(temp, 'project')
  const runsDir = join(root, '.orchestrator', 'runs')
  const old = process.env.CODEX_HOME
  process.env.CODEX_HOME = home
  let db
  t.after(() => {
    db?.close()
    if (old === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = old
    fs.rmSync(temp, { recursive: true, force: true })
  })
  fs.mkdirSync(runsDir, { recursive: true })
  const runId = randomUUID()
  const start = Date.now() - 2000, finish = Date.now() - 1000
  fs.writeFileSync(join(runsDir, runId + '.json'), JSON.stringify({
    run: runId, role: 'develop', category: 'coding', profile: 'Adaptive', phase: 'development',
    rev: 3, attempt: 1, action: 'review_rejected', reviewOutcome: 'review_rejected', telemetryVersion: 2,
    startedAt: start, updatedAt: finish, finishedAt: finish,
    routes: [{ model: 'gpt-6-luna', effort: 'medium' }],
    observations: [{ attempt: 1, outcome: 'failed', at: finish }],
    attemptExecutions: [{ attempt: 1, executionStatus: 'executed', event: 'review_rejected', at: finish }],
  }))
  await runFullSync(home, [root])
  db = await openAnalyticsDb(resolveAnalyticsPaths(home).analyticsDir, { readOnly: true })
  const run = db.prepare('SELECT status, final_action, finished_at FROM runs WHERE run_id = ?').get(runId)
  assert.equal(run.status, 'review_rejected')
  assert.equal(run.final_action, 'review_rejected')
  assert.equal(run.finished_at, new Date(finish).toISOString())
  const attempt = db.prepare('SELECT outcome, execution_status FROM attempts WHERE run_id = ?').get(runId)
  assert.deepEqual({ ...attempt }, { outcome: 'failed', execution_status: 'executed' })
  assert.equal(isRunStale({ status: run.status, started_at: '2000-01-01' }), false)
})

test('T38 · CLI, HTTP, JSON e CSV coincidono con difetti multipli e due valute', async t => {
  const temp = fs.mkdtempSync(join(tmpdir(), 'arl-parity-'))
  const home = join(temp, 'home'), root = join(temp, 'project')
  const old = process.env.CODEX_HOME
  process.env.CODEX_HOME = home
  let db, server
  t.after(async () => {
    await server?.close()
    db?.close()
    if (old === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = old
    fs.rmSync(temp, { recursive: true, force: true })
  })
  fs.mkdirSync(root)
  savePricingConfig({
    currency: 'EUR',
    versions: [
      { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 10, output_per_m: 10,
        valid_from: '2026-01-01T00:00:00.000Z' },
      { provider: 'openrouter', model: 'deepseek-v4.1-flash', currency: 'USD', input_per_m: 20,
        output_per_m: 20, valid_from: '2026-01-01T00:00:00.000Z' },
    ],
  }, home)
  const projectKey = projectRootHash(root)
  const now = Date.now(), c1Base = now - 600000, c2Base = now - 300000
  const trace = JSON.parse(fs.readFileSync(new URL('./fixtures/review-loop/contracts/transitions.json', import.meta.url)))
  for (const [i, { event }] of trace.entries()) {
    appendEvent({ home, projectKey, campaignId: 'C1',
      event: { ...event, at: new Date(c1Base + i * 1000).toISOString() } })
  }

  const started = structuredClone(trace[0].event)
  const events = []
  const add = (type, fields = {}) => {
    const rev = events.length + 1
    const event = { schemaVersion: 1, campaignId: 'C2', campaignRev: rev, eventId: 'C2-E' + rev,
      commandId: 'c2-' + rev, type, at: new Date(c2Base + rev * 1000).toISOString(), ...fields }
    events.push(event)
  }
  add('campaign_started', { audit: false, criterionIds: ['AC1', 'AC2'], policyRef: 'policy-c2',
    settings: structuredClone(started.settings), origins: structuredClone(started.origins) })
  add('run_linked', { runId: 'dev-c2', unitId: 'U1', phase: 'development', round: 0, fixPass: 0, findingIds: [] })
  add('snapshot_sealed', { version: 's1' })
  add('tests_completed', { version: 's1', round: 1, proofRef: 'tests-c2-r1' })
  add('run_linked', { runId: 'rev-c2-1', unitId: 'U1', phase: 'review', round: 1, fixPass: 0,
    findingIds: [], workerThread: 'reviewer-1' })
  add('review_submitted', { reviewedVersion: 's1', reviewRunId: 'rev-c2-1', round: 1,
    coverage: [{ cellId: 'AC1', status: 'fail', proofRef: 'proof-r1-ac1' },
      { cellId: 'AC2', status: 'fail', proofRef: 'proof-r1-ac2' }], findingIds: ['F1', 'F2'] })
  add('run_closed', { runId: 'rev-c2-1', outcome: 'verified', findingIds: [] })
  add('finding_registered', { findingId: 'F1', unitId: 'U1', criterionId: 'AC1', round: 1,
    reviewedVersion: 's1', severity: 'P1', classification: 'first_seen', proofRef: 'proof-f1',
    detectableVersion: 's1' })
  add('finding_registered', { findingId: 'F2', unitId: 'U1', criterionId: 'AC2', round: 1,
    reviewedVersion: 's1', severity: 'P2', classification: 'first_seen', proofRef: 'proof-f2',
    detectableVersion: 's1' })
  add('triaged', { reviewedVersion: 's1', findingIds: ['F1', 'F2'] })
  add('fix_assigned', { findingId: 'F1', fixAttemptId: 'F1-A1', runId: 'fix-c2-1', fixPass: 1, beforeVersion: 's1' })
  add('fix_assigned', { findingId: 'F2', fixAttemptId: 'F2-A1', runId: 'fix-c2-1', fixPass: 1, beforeVersion: 's1' })
  add('run_linked', { runId: 'fix-c2-1', unitId: 'U1', phase: 'fix', round: 1, fixPass: 1, findingIds: ['F1', 'F2'] })
  add('fixes_completed', { beforeVersion: 's1', version: 's2', proofRef: 'proof-fix1' })
  add('tests_completed', { version: 's2', round: 2, proofRef: 'tests-c2-r2' })
  add('run_linked', { runId: 'rev-c2-2', unitId: 'U1', phase: 'review', round: 2, fixPass: 1,
    findingIds: [], workerThread: 'reviewer-2' })
  add('review_submitted', { reviewedVersion: 's2', reviewRunId: 'rev-c2-2', round: 2,
    coverage: [{ cellId: 'AC1', status: 'pass', proofRef: 'proof-r2-ac1' },
      { cellId: 'AC2', status: 'fail', proofRef: 'proof-r2-ac2' }], findingIds: ['F1', 'F2', 'F3'] })
  add('run_closed', { runId: 'rev-c2-2', outcome: 'verified', findingIds: [] })
  add('finding_evaluated', { findingId: 'F1', unitId: 'U1', criterionId: 'AC1', round: 2,
    reviewedVersion: 's2', severity: 'P1', classification: 'verified_fixed', proofRef: 'eval-f1',
    fixPass: 1, fixAttemptId: 'F1-A1', sourceRunId: 'fix-c2-1', reviewRunId: 'rev-c2-2',
    beforeVersion: 's1', decision: { reason: 'verified', fromLevel: 3, toLevel: 3 } })
  add('finding_evaluated', { findingId: 'F2', unitId: 'U1', criterionId: 'AC2', round: 2,
    reviewedVersion: 's2', severity: 'P2', classification: 'unresolved', proofRef: 'eval-f2',
    fixPass: 1, fixAttemptId: 'F2-A1', sourceRunId: 'fix-c2-1', reviewRunId: 'rev-c2-2',
    beforeVersion: 's1', decision: { reason: 'same_test_failed', fromLevel: 3, toLevel: 5 } })
  add('run_closed', { runId: 'fix-c2-1', outcome: 'review_rejected', findingIds: ['F2'] })
  add('run_closed', { runId: 'dev-c2', outcome: 'review_rejected', findingIds: ['F1', 'F2'] })
  add('finding_registered', { findingId: 'F3', unitId: 'U1', criterionId: 'AC2', round: 2,
    reviewedVersion: 's2', severity: 'P1', classification: 'late_missed', proofRef: 'proof-f3',
    detectableVersion: 's1' })
  add('triaged', { reviewedVersion: 's2', findingIds: ['F2', 'F3'] })
  add('fix_assigned', { findingId: 'F2', fixAttemptId: 'F2-A2', runId: 'fix-c2-2', fixPass: 2, beforeVersion: 's2' })
  add('fix_assigned', { findingId: 'F3', fixAttemptId: 'F3-A1', runId: 'fix-c2-2', fixPass: 2, beforeVersion: 's2' })
  add('run_linked', { runId: 'fix-c2-2', unitId: 'U1', phase: 'fix', round: 2, fixPass: 2, findingIds: ['F2', 'F3'] })
  add('fixes_completed', { beforeVersion: 's2', version: 's3', proofRef: 'proof-fix2' })
  add('tests_completed', { version: 's3', round: 3, proofRef: 'tests-c2-r3' })
  add('run_linked', { runId: 'rev-c2-3', unitId: 'U1', phase: 'review', round: 3, fixPass: 2,
    findingIds: [], workerThread: 'reviewer-3' })
  add('review_submitted', { reviewedVersion: 's3', reviewRunId: 'rev-c2-3', round: 3,
    coverage: [{ cellId: 'AC1', status: 'pass', proofRef: 'proof-r3-ac1' },
      { cellId: 'AC2', status: 'pass', proofRef: 'proof-r3-ac2' }], findingIds: ['F2', 'F3'] })
  add('run_closed', { runId: 'rev-c2-3', outcome: 'verified', findingIds: [] })
  add('finding_evaluated', { findingId: 'F2', unitId: 'U1', criterionId: 'AC2', round: 3,
    reviewedVersion: 's3', severity: 'P2', classification: 'verified_fixed', proofRef: 'eval-f2b',
    fixPass: 2, fixAttemptId: 'F2-A2', sourceRunId: 'fix-c2-2', reviewRunId: 'rev-c2-3',
    beforeVersion: 's2', decision: { reason: 'verified', fromLevel: 5, toLevel: 5 } })
  add('finding_evaluated', { findingId: 'F3', unitId: 'U1', criterionId: 'AC2', round: 3,
    reviewedVersion: 's3', severity: 'P1', classification: 'verified_fixed', proofRef: 'eval-f3',
    fixPass: 2, fixAttemptId: 'F3-A1', sourceRunId: 'fix-c2-2', reviewRunId: 'rev-c2-3',
    beforeVersion: 's2', decision: { reason: 'verified', fromLevel: 3, toLevel: 3 } })
  add('run_closed', { runId: 'fix-c2-2', outcome: 'verified', findingIds: [] })
  add('triaged', { reviewedVersion: 's3', findingIds: [] })
  add('final_checked', { reviewedVersion: 's3', passed: true, proofRef: 'final-proof' })
  add('closed', { outcome: 'accepted', reason: 'verified', reviewedVersion: 's3' })
  for (const event of events) appendEvent({ home, projectKey, campaignId: 'C2', event })

  await runFullSync(home, [root])
  db = await openAnalyticsDb(resolveAnalyticsPaths(home).analyticsDir)
  const { id: projectId } = db.prepare('SELECT id FROM projects').get()
  const runSpecs = [
    ['review1', 'review', 'verified', 'openai', 'gpt-6-luna', 'medium', 100, c1Base + 4000],
    ['dev-c2', 'develop', 'verified', 'openai', 'gpt-6-luna', 'medium', 100, c2Base + 5000],
    ['rev-c2-1', 'review', 'verified', 'openrouter', 'deepseek-v4.1-flash', 'high', 50, c2Base + 6000],
    ['fix-c2-1', 'develop', 'review_rejected', 'openai', 'gpt-6-luna', 'medium', 100, c2Base + 7000],
    ['rev-c2-2', 'review', 'verified', 'openrouter', 'deepseek-v4.1-flash', 'high', 50, c2Base + 8000],
    ['fix-c2-2', 'develop', 'verified', 'openai', 'gpt-6-luna', 'medium', 100, c2Base + 9000],
    ['rev-c2-3', 'review', 'verified', 'openrouter', 'deepseek-v4.1-flash', 'high', 50, c2Base + 10000],
  ]
  const insertRun = db.prepare(`INSERT INTO runs
    (run_id,project_id,profile,role,category,status,started_at,finished_at)
    VALUES (?,?,'Adaptive',?,'coding',?,?,?)`)
  const insertAttempt = db.prepare(`INSERT INTO attempts
    (run_id,attempt,stage,outcome,execution_status) VALUES (?,1,'initial',?,'executed')`)
  const insertUsage = db.prepare(`INSERT INTO usage
    (id,source,granularity,project_id,run_id,attempt,at,provider,model,effort,input_tokens,output_tokens,total_tokens)
    VALUES (?,'codex-native','request',?,?,1,?,?,?,?,?,0,?)`)
  for (const [runId, role, status, provider, model, effort, tokens, usageAt] of runSpecs) {
    const isC1 = runId === 'review1'
    const start = isC1 ? c1Base : c2Base
    const finish = isC1 ? c1Base + 7000 : c2Base + 40000
    insertRun.run(runId, projectId, role, status, new Date(start).toISOString(), new Date(finish).toISOString())
    insertAttempt.run(runId, status === 'review_rejected' ? 'failed' : 'autonomous')
    insertUsage.run('usage-' + runId, projectId, runId, new Date(usageAt).toISOString(),
      provider, model, effort, tokens, tokens)
  }
  await runFullSync(home, [root])

  const cli = (...args) => runAnalyticsCli('analytics', args, { root })
  const first = await cli('reviews', '--project')
  const spawnCli = (...args) => {
    const result = spawnSync(process.execPath, [CLI_PATH, 'analytics', ...args], {
      cwd: root, env: { ...process.env, CODEX_HOME: home }, encoding: 'utf8',
    })
    assert.equal(result.status, 0, result.stderr || result.stdout)
    return result.stdout
  }
  assert.deepEqual(JSON.parse(spawnCli('reviews', '--project')), JSON.parse(JSON.stringify(first)))
  assert.equal(first.schemaVersion, 1)
  assert.equal(first.total, 2)
  assert.equal(first.kpis.acceptance.value, 1)
  assert.equal(first.kpis.completeness.value, 2 / 3)
  assert.equal(first.kpis.firstFix.value, 2 / 3)
  assert.equal(first.kpis.precision.value, 1)
  assert.equal(first.kpis.persistence.value, 1 / 4)
  assert.equal(first.kpis.late.length, 1)
  assert.equal(first.kpis.cancelled, 0)
  assert.equal(first.kpis.unknown, 0)
  const byCurrency = [...first.kpis.costs].sort((a, b) => a.currency.localeCompare(b.currency))
  assert.deepEqual(byCurrency.map(c => [c.currency, c.tokens, c.observed, c.coverage, c.costPerAccepted]), [
    ['EUR', 400, 0.004, 1, 0.002],
    ['USD', 150, 0.003, 1, 0.0015],
  ])
  const phases = first.kpis.phases
    .map(p => [p.phase, p.currency, p.tokens, p.observed])
    .sort((a, b) => a.join(':').localeCompare(b.join(':')))
  assert.deepEqual(phases, [
    ['development', 'EUR', 100, 0.001],
    ['fix', 'EUR', 200, 0.002],
    ['review', 'EUR', 100, 0.001],
    ['review', 'USD', 150, 0.003],
  ])
  const c2 = first.campaigns.find(c => c.costs.some(cost => cost.currency === 'USD'))
  assert.ok(c2 && c2.complete)
  assert.equal(c2.coverage, 1)
  assert.equal(c2.findings.length, 3)

  server = await createDashboardServer({ codexHome: home })
  const get = path => fetch(server.url + '/api/' + path)
  assert.deepEqual(await (await get('reviews')).json(), JSON.parse(JSON.stringify(first)))
  const detail = await cli('reviews', '--campaign-id=' + c2.campaignId, '--project')
  assert.equal(detail.total, 1)
  assert.deepEqual(await (await get('reviews/' + c2.campaignId)).json(), JSON.parse(JSON.stringify(detail)))
  const providerFiltered = await cli('reviews', '--provider=openrouter', '--project')
  assert.equal(providerFiltered.total, 1)
  assert.deepEqual(await (await get('reviews?provider=openrouter')).json(), JSON.parse(JSON.stringify(providerFiltered)))
  const page2 = await cli('reviews', '--page=2', '--page-size=1', '--project')
  assert.equal(page2.page, 2)
  assert.equal(page2.campaigns.length, 1)
  assert.deepEqual(await (await get('reviews?page=2&pageSize=1')).json(), JSON.parse(JSON.stringify(page2)))

  for (const format of ['reviews.csv', 'review-findings.csv', 'reviews.json']) {
    const file = join(temp, format)
    await cli('export', format, '--project', '--out', file)
    const text = await (await get('export/' + format)).text()
    assert.equal(text, fs.readFileSync(file, 'utf8'))
    for (const runId of runSpecs.map(r => r[0])) assert.ok(!text.includes(runId))
    assert.ok(!text.includes(root))
  }
  assert.equal(spawnCli('export', 'reviews.csv', '--project'), await (await get('export/reviews.csv')).text())
  const reviewCsv = fs.readFileSync(join(temp, 'reviews.csv'), 'utf8').trim().split('\r\n')
  assert.equal(reviewCsv.length, 4)
  assert.equal((reviewCsv[0].match(/tokens/g) || []).length, 1)
  const usdRow = reviewCsv.find(line => line.includes(',USD,') && line.includes('0.003'))
  assert.ok(usdRow)
  const findingsCsv = fs.readFileSync(join(temp, 'review-findings.csv'), 'utf8').trim().split('\r\n')
  assert.equal(findingsCsv.length, 4)
  assert.equal((findingsCsv[0].match(/tokens|observed/g) || []).length, 0)
})
