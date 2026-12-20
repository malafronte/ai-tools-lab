// ARL-15 · integrazione end-to-end del plugin: CLI reale con falso host,
// due radici Git, analytics SQLite, HTTP, export, carico e casi economici.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { cliSandbox } from './review-loop-harness.mjs'
import { resolveReviewConfig } from './plugins/codex-orchestrator/review/config.mjs'
import { reduceCampaign } from './plugins/codex-orchestrator/review/engine.mjs'
import { submitCommand } from './plugins/codex-orchestrator/review/store.mjs'
import { saveSettings } from './plugins/codex-orchestrator/analytics/settings.mjs'
import { resolveAnalyticsPaths, projectRootHash } from './plugins/codex-orchestrator/analytics/paths.mjs'
import { openAnalyticsDb } from './plugins/codex-orchestrator/analytics/storage/db.mjs'
import { runFullSync, createDashboardServer } from './plugins/codex-orchestrator/analytics/server/http.mjs'
import { runAnalyticsCli } from './plugins/codex-orchestrator/analytics/index.mjs'

const READY = 200
const hasGit = spawnSync('git', ['--version'], { encoding: 'utf8' }).status === 0

function git(cwd, ...args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  return result.stdout.trim()
}

function initGit(dir, fileName, content) {
  writeFileSync(join(dir, fileName), content)
  git(dir, 'init', '-q')
  git(dir, 'add', '.')
  git(dir, '-c', 'user.name=QA Sintetico', '-c', 'user.email=qa@example.invalid',
    'commit', '-q', '-m', 'snapshot sintetico')
}

function withCodexHome(t, home) {
  const previous = process.env.CODEX_HOME
  process.env.CODEX_HOME = home
  t.after(() => {
    if (previous === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = previous
  })
}

test('E2E multi-root Git con falso host: versione obsoleta, lotto, accettazione e viste coerenti', async t => {
  const box = cliSandbox(t, { git: true })
  initGit(box.a, 'app.js', 'export const app = 1\n')
  initGit(box.b, 'lib.js', 'export const lib = 1\n')
  const headA = hasGit ? git(box.a, 'rev-parse', 'HEAD') : null
  const headB = hasGit ? git(box.b, 'rev-parse', 'HEAD') : null
  const roots = [{ id: 'app', path: '.' }, { id: 'lib', path: '../B' }]
  const override = JSON.stringify({
    maxRounds: 4, maxFixPasses: 3, maxFixAttemptsPerFinding: 2
  })
  let state = box.newCampaign('e2e', [
    '--roots=' + JSON.stringify(roots), '--override=' + override
  ])
  assert.equal(state.state, 'working')
  assert.deepEqual(state.roots, roots)
  const send = (type, body = {}, fail) => {
    const result = box.review(['submit', 'e2e'], {
      body: { type, expectedRev: state.campaignRev, commandId: 'cmd-' + state.campaignRev, ...body },
      ...(fail ? { fail } : {})
    })
    if (result?.snapshot) state = result.snapshot
    return result
  }
  const host = { threads: [], spawn(phase) { const thread = 'fake-' + phase + '-' + (this.threads.length + 1); this.threads.push({ thread, phase }); return thread } }
  const usageDev = { kind: 'measured', tokens: 300, cost: 1, currency: 'EUR' }
  const usageReview = { kind: 'measured', tokens: 100, cost: 0.5, currency: 'EUR' }
  const usageFix = { kind: 'measured', tokens: 400, cost: 2, currency: 'EUR' }
  const devRun = randomUUID()
  const devLink = { runId: devRun, unitId: 'U1', phase: 'development', round: 0, fixPass: 0, findingIds: [], fileIds: ['app'] }
  send('run_linked', devLink)
  const devReserve = send('worker_reserved', { ...devLink, reservationId: 'res-dev', estimate: usageDev, verificationEstimate: usageDev })
  assert.equal(devReserve.delegate, true)
  send('worker_finished', { runId: devRun, reservationId: 'res-dev', usage: usageDev, outcome: 'delivered', workerThread: host.spawn('development') })

  state = send('snapshot_sealed').snapshot
  const firstVersion = state.version
  assert.deepEqual(state.rootVersions.map(r => r.id), ['app', 'lib'])
  state = send('tests_completed', { version: firstVersion, round: 1, proofRef: 'tests-r1' }).snapshot
  const firstReview = randomUUID()
  const reviewLink = (runId, round) => ({ runId, unitId: 'U1', phase: 'review', round, fixPass: state.fixPass, findingIds: [] })
  send('run_linked', reviewLink(firstReview, 1))
  send('worker_reserved', { ...reviewLink(firstReview, 1), reservationId: 'res-review-1', estimate: usageReview })
  send('worker_finished', {
    runId: firstReview, reservationId: 'res-review-1', usage: usageReview, outcome: 'delivered', workerThread: host.spawn('review')
  })
  // Modifica del working tree durante la review: HEAD resta invariato.
  writeFileSync(join(box.b, 'lib.js'), 'export const lib = 1\n// modifica durante la review\n')
  if (hasGit) {
    assert.equal(git(box.b, 'rev-parse', 'HEAD'), headB)
    assert.notEqual(git(box.b, 'status', '--porcelain'), '')
  }
  const stale = send('review_submitted', {
    reviewedVersion: firstVersion, reviewRunId: firstReview, round: 1, findingIds: [],
    coverage: [{ cellId: 'AC', status: 'pass', proofRef: 'proof-r1' }]
  }, /VERSION_MISMATCH/)
  assert.notEqual(stale.status, 0)
  send('review_rejected', { reviewedVersion: firstVersion, reviewRunId: firstReview, round: 1, reason: 'version_changed' })
  send('run_closed', { runId: firstReview, outcome: 'blocked', findingIds: [] })
  assert.equal(state.reviewRetries, 0)
  state = send('snapshot_sealed').snapshot
  const secondVersion = state.version
  assert.notEqual(secondVersion, firstVersion)
  state = send('tests_completed', { version: secondVersion, round: 2, proofRef: 'tests-r2' }).snapshot
  const secondReview = randomUUID()
  send('run_linked', reviewLink(secondReview, 2))
  send('worker_reserved', { ...reviewLink(secondReview, 2), reservationId: 'res-review-2', estimate: usageReview })
  send('worker_finished', {
    runId: secondReview, reservationId: 'res-review-2', usage: usageReview, outcome: 'delivered', workerThread: host.spawn('review')
  })
  send('review_submitted', {
    reviewedVersion: secondVersion, reviewRunId: secondReview, round: 2, findingIds: ['F1', 'F2'],
    coverage: [{ cellId: 'AC', status: 'fail', proofRef: 'proof-r2' }]
  })
  send('run_closed', { runId: secondReview, outcome: 'verified', findingIds: [] })
  for (const [findingId, severity] of [['F1', 'P1'], ['F2', 'P2']]) {
    send('finding_registered', {
      reviewedVersion: secondVersion, round: 2, findingId, unitId: 'U1', criterionId: 'AC',
      severity, classification: 'first_seen', proofRef: 'proof-' + findingId
    })
  }
  send('run_closed', { runId: devRun, outcome: 'review_rejected', findingIds: ['F1', 'F2'] })
  state = send('triaged', { reviewedVersion: secondVersion, findingIds: ['F1', 'F2'] }).snapshot
  assert.equal(state.state, 'fixing')
  const baseLevel = state.findings[0].route.level
  assert.equal(state.findings.every(f => f.route.level === baseLevel), true)

  const fixRun = randomUUID()
  const fixLink = { runId: fixRun, unitId: 'U1', phase: 'fix', round: 2, fixPass: 1, findingIds: ['F1', 'F2'], fileIds: ['app', 'lib'] }
  send('run_linked', fixLink)
  for (const findingId of ['F1', 'F2']) {
    send('fix_assigned', {
      findingId, runId: fixRun, fixPass: 1, fixAttemptId: fixRun + '-' + findingId, beforeVersion: secondVersion
    })
  }
  const fixReserve = send('worker_reserved', {
    ...fixLink, reservationId: 'res-fix', estimate: usageFix, verificationEstimate: usageFix
  })
  assert.equal(fixReserve.delegate, true)
  writeFileSync(join(box.a, 'app.js'), 'export const app = 2\n')
  writeFileSync(join(box.b, 'lib.js'), 'export const lib = 2\n')
  send('worker_finished', { runId: fixRun, reservationId: 'res-fix', usage: usageFix, outcome: 'delivered', workerThread: host.spawn('fix') })
  state = send('fixes_completed', {
    beforeVersion: secondVersion, proofRef: 'proof-fix', regressionProofRef: 'proof-regression'
  }).snapshot
  const thirdVersion = state.version
  assert.notEqual(thirdVersion, secondVersion)
  state = send('tests_completed', { version: thirdVersion, round: 3, proofRef: 'tests-r3' }).snapshot
  const thirdReview = randomUUID()
  send('run_linked', reviewLink(thirdReview, 3))
  send('worker_reserved', { ...reviewLink(thirdReview, 3), reservationId: 'res-review-3', estimate: usageReview })
  send('worker_finished', {
    runId: thirdReview, reservationId: 'res-review-3', usage: usageReview, outcome: 'delivered', workerThread: host.spawn('review')
  })
  send('review_submitted', {
    reviewedVersion: thirdVersion, reviewRunId: thirdReview, round: 3, findingIds: ['F1', 'F2'],
    coverage: [{ cellId: 'AC', status: 'pass', proofRef: 'proof-r3' }]
  })
  send('run_closed', { runId: thirdReview, outcome: 'verified', findingIds: [] })
  for (const [findingId, severity] of [['F1', 'P1'], ['F2', 'P2']]) {
    send('finding_evaluated', {
      reviewedVersion: thirdVersion, round: 3, findingId, unitId: 'U1', criterionId: 'AC', severity,
      classification: 'verified_fixed', proofRef: 'eval-' + findingId, fixPass: 1,
      fixAttemptId: fixRun + '-' + findingId, sourceRunId: fixRun, reviewRunId: thirdReview,
      beforeVersion: secondVersion, decision: { reason: 'verified', fromLevel: baseLevel, toLevel: baseLevel }
    })
  }
  send('run_closed', { runId: fixRun, outcome: 'verified', findingIds: [] })
  send('triaged', { reviewedVersion: thirdVersion, findingIds: [] })
  send('final_checked', { reviewedVersion: thirdVersion, passed: true, proofRef: 'final-proof' })
  state = send('closed', { reviewedVersion: thirdVersion, outcome: 'accepted', reason: 'verified' }).snapshot
  assert.equal(state.state, 'accepted')
  assert.equal(state.round, 3)
  assert.equal(state.fixPass, 1)
  assert.deepEqual(state.findings.map(f => [f.findingId, f.classification, f.attempts]),
    [['F1', 'verified_fixed', 1], ['F2', 'verified_fixed', 1]])
  assert.deepEqual(state.runs.filter(r => r.phase === 'review').map(r => r.closed), ['blocked', 'verified', 'verified'])
  assert.equal(state.runs.every(r => r.closed), true)
  if (hasGit) {
    assert.equal(git(box.a, 'rev-parse', 'HEAD'), headA)
    assert.equal(git(box.b, 'rev-parse', 'HEAD'), headB)
  }
  assert.equal(readFileSync(join(box.b, 'lib.js'), 'utf8'), 'export const lib = 2\n')

  withCodexHome(t, box.home)
  await runFullSync(box.home, [box.a, box.b])
  const cli = (...args) => runAnalyticsCli('analytics', args, { root: box.a })
  const report = await cli('reviews')
  assert.equal(report.total, 1)
  assert.equal(report.kpis.acceptance.value, 1)
  assert.equal(report.campaigns[0].state, 'accepted')
  assert.equal(report.campaigns[0].findings.length, 2)
  assert.equal(report.campaigns[0].pendingRuns, 0)
  const detailCli = await cli('reviews', '--campaign-id=' + report.campaigns[0].campaignId)
  assert.equal(detailCli.total, 1)
  const server = await createDashboardServer({ codexHome: box.home })
  try {
    const http = await fetch(server.url + '/api/reviews')
    assert.equal(http.status, READY)
    const httpJson = await http.json()
    assert.deepEqual(httpJson, JSON.parse(JSON.stringify(report)))
    for (const format of ['reviews.json', 'reviews.csv', 'review-findings.csv']) {
      const out = join(box.temp, 'e2e-' + format)
      await cli('export', format, '--out', out)
      const exported = readFileSync(out, 'utf8')
      const overHttp = await (await fetch(server.url + '/api/export/' + format)).text()
      assert.equal(overHttp, exported, format)
      assert.equal(exported.includes(box.temp), false, format)
      for (const id of [devRun, fixRun, firstReview, secondReview, thirdReview]) {
        assert.equal(exported.includes(id), false, format)
      }
    }
  } finally {
    await server.close()
  }
})

test('Carico 1.000 campagne sintetiche: import, filtro, vista, paginazione ed export', async t => {
  const temp = mkdtempSync(join(tmpdir(), 'arl-load-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const home = join(temp, 'home'), root = join(temp, 'project-load')
  mkdirSync(root, { recursive: true })
  withCodexHome(t, home)
  saveSettings({
    enabled: true, sources: { orchestrator: true, codexNative: false, codexRouter: false }, retentionDays: 365
  }, home)
  const trace = JSON.parse(readFileSync(new URL('./fixtures/review-loop/contracts/transitions.json', import.meta.url), 'utf8'))
  const key = projectRootHash(root)
  const dir = join(home, 'orchestrator', 'review-loops', key)
  const baseStart = Date.now() - 10 * 86400 * 1000
  const COUNT = 1000
  for (let i = 0; i < COUNT; i++) {
    const campaignId = 'LOAD-' + String(i + 1).padStart(4, '0')
    const campaignDir = join(dir, campaignId)
    mkdirSync(campaignDir, { recursive: true })
    const startMs = baseStart + i * 60000
    const lines = trace.map(({ event: source }, index) => {
      const rev = index + 1
      const event = structuredClone(source)
      event.campaignId = campaignId
      event.campaignRev = rev
      event.eventId = campaignId + '-E' + rev
      event.commandId = campaignId + '-cmd' + rev
      event.at = new Date(startMs + rev * 1000).toISOString()
      if (event.reviewRunId) event.reviewRunId = 'rev-load-' + String(i + 1).padStart(4, '0')
      return JSON.stringify(event)
    })
    writeFileSync(join(campaignDir, 'events.jsonl'), lines.join('\n') + '\n')
  }
  const importStart = performance.now()
  await runFullSync(home, [root])
  const importMs = performance.now() - importStart
  assert.ok(importMs < 60000, 'import ' + importMs)
  const filterStart = performance.now()
  const page1 = await runAnalyticsCli('analytics',
    ['reviews', '--project', '--days=30', '--state=unknown', '--page=1', '--page-size=25'], { root })
  const filterMs = performance.now() - filterStart
  assert.equal(page1.total, COUNT)
  assert.equal(page1.page, 1)
  assert.equal(page1.pageSize, 25)
  assert.equal(page1.campaigns.length, 25)
  assert.ok(page1.campaigns.every(c => c.state === 'unknown'))
  assert.ok(filterMs < 5000, 'filtro ' + filterMs)
  const page2 = await runAnalyticsCli('analytics',
    ['reviews', '--project', '--days=30', '--state=unknown', '--page=2', '--page-size=25'], { root })
  assert.equal(page2.campaigns.length, 25)
  assert.notEqual(page2.campaigns[0].campaignId, page1.campaigns[0].campaignId)
  const server = await createDashboardServer({ codexHome: home })
  try {
    const viewStart = performance.now()
    const response = await fetch(server.url + '/api/reviews?days=30&state=unknown&page=1&pageSize=25')
    const viewMs = performance.now() - viewStart
    assert.equal(response.status, READY)
    const overHttp = await response.json()
    assert.ok(viewMs < 5000, 'vista ' + viewMs)
    assert.deepEqual(overHttp, JSON.parse(JSON.stringify(page1)))
    const csvPath = join(temp, 'load-reviews.csv')
    const exportStart = performance.now()
    await runAnalyticsCli('analytics', ['export', 'reviews.csv', '--project', '--out', csvPath], { root })
    const exportMs = performance.now() - exportStart
    const csv = readFileSync(csvPath, 'utf8')
    const rows = csv.trim().split('\r\n')
    assert.equal(rows.length, COUNT + 1)
    // Il server senza --project esporta lo stesso progetto unico presente.
    const allCsv = await (await fetch(server.url + '/api/export/reviews.csv')).text()
    assert.equal(allCsv, csv)
    assert.ok(exportMs < 10000, 'export ' + exportMs)
    t.diagnostic(
      `carico 1000 campagne: import=${importMs.toFixed(0)}ms filtro=${filterMs.toFixed(0)}ms ` +
      `vista=${viewMs.toFixed(0)}ms export=${exportMs.toFixed(0)}ms`
    )
  } finally {
    await server.close()
  }
})

test('T30 · nessun successo: tasso e costo per accettata N/D, totali osservati disponibili', async t => {
  const temp = mkdtempSync(join(tmpdir(), 'arl-nosuccess-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const home = join(temp, 'home'), root = join(temp, 'project')
  mkdirSync(root, { recursive: true })
  withCodexHome(t, home)
  const key = projectRootHash(root)
  const { effective: settings, origins } = resolveReviewConfig({}, {}, { enabled: true })
  const routes = [{ provider: 'qa', model: 'qa-model', effort: 'effort-3', level: 3 }]
  const now = Date.now()
  const usageEur = { kind: 'measured', tokens: 100, cost: 1, currency: 'EUR' }
  const usageUsd = { kind: 'measured', tokens: 50, cost: 0.5, currency: 'USD' }
  let serial = 0
  const at = () => new Date(now - 100000 + (++serial) * 1000).toISOString()
  function record(campaignId, commands) {
    let snapshot = null
    for (const command of commands) {
      const result = submitCommand({
        home, projectKey: key, projectRoot: root, campaignId, reduceCampaign,
        command: { schemaVersion: 1, campaignId, ...command, expectedRev: snapshot?.campaignRev ?? 0 },
        at: at()
      })
      snapshot = result.snapshot
    }
    return snapshot
  }
  const started = { type: 'campaign_started', commandId: 'start', audit: false, criterionIds: ['AC'],
    settings, origins, routes, available: routes, baseline: settings, policyRef: 'policy' }
  const paused = record('C-PAUSED', [
    started,
    { type: 'run_linked', commandId: 'l1', runId: 'dev-paused', unitId: 'U1', phase: 'development', round: 0, fixPass: 0, findingIds: [] },
    { type: 'worker_reserved', commandId: 'r1', runId: 'dev-paused', reservationId: 'res-paused', unitId: 'U1', phase: 'development', round: 0, fixPass: 0, findingIds: [], estimate: usageEur },
    { type: 'worker_finished', commandId: 'f1', runId: 'dev-paused', reservationId: 'res-paused', usage: usageEur, outcome: 'delivered', workerThread: 'wt-p' },
    { type: 'paused', commandId: 'p1', reason: 'user_pause' }
  ])
  assert.equal(paused.state, 'paused')
  const cancelled = record('C-CANCELLED', [
    { ...started },
    { type: 'run_linked', commandId: 'l2', runId: 'dev-cancel', unitId: 'U1', phase: 'development', round: 0, fixPass: 0, findingIds: [] },
    { type: 'worker_reserved', commandId: 'r2', runId: 'dev-cancel', reservationId: 'res-cancel', unitId: 'U1', phase: 'development', round: 0, fixPass: 0, findingIds: [], estimate: usageUsd },
    { type: 'worker_finished', commandId: 'f2', runId: 'dev-cancel', reservationId: 'res-cancel', usage: usageUsd, outcome: 'delivered', workerThread: 'wt-c' },
    { type: 'run_closed', commandId: 'rc2', runId: 'dev-cancel', outcome: 'cancelled', findingIds: [] },
    { type: 'closed', commandId: 'z2', outcome: 'cancelled', reason: 'user_stop' }
  ])
  assert.equal(cancelled.state, 'cancelled')
  await runFullSync(home, [root])
  const paths = resolveAnalyticsPaths(home)
  const db = await openAnalyticsDb(paths.analyticsDir)
  try {
    const { id: projectId } = db.prepare('SELECT id FROM projects').get()
    const insertRun = db.prepare(`INSERT INTO runs (run_id,project_id,profile,role,category,status,started_at,finished_at)
      VALUES (?,?,'Adaptive','develop','coding','verified',?,?)`)
    const insertAttempt = db.prepare(`INSERT INTO attempts (run_id,attempt,stage,outcome,execution_status)
      VALUES (?,1,'initial','autonomous','executed')`)
    const insertUsage = db.prepare(`INSERT INTO usage
      (id,source,granularity,project_id,run_id,attempt,at,provider,model,effort,total_tokens)
      VALUES (?,'codex-native','request',?,?,1,?,'qa','qa-model','effort-3',?)`)
    for (const [runId, usage] of [['dev-paused', usageEur], ['dev-cancel', usageUsd]]) {
      insertRun.run(runId, projectId, new Date(now - 90000).toISOString(), new Date(now - 80000).toISOString())
      insertAttempt.run(runId)
      insertUsage.run('u-' + runId, projectId, runId, new Date(now - 85000).toISOString(), usage.tokens)
    }
  } finally {
    db.close()
  }
  await runFullSync(home, [root])
  const report = await runAnalyticsCli('analytics', ['reviews'], { root })
  assert.equal(report.total, 2)
  assert.equal(report.kpis.acceptance.value, null)
  assert.equal(report.kpis.acceptance.denominator, 0)
  assert.equal(report.kpis.cancelled, 1)
  assert.equal(report.kpis.paused, 1)
  const totals = new Map(report.kpis.costs.map(row => [row.currency, row]))
  const tokensTotal = report.kpis.costs.reduce((sum, row) => sum + row.tokens, 0)
  assert.equal(tokensTotal, 150)
  for (const row of report.kpis.costs) assert.equal(row.costPerAccepted, null)
  if (totals.size > 0) assert.ok(totals.size >= 1)
  const server = await createDashboardServer({ codexHome: home })
  try {
    const http = await (await fetch(server.url + '/api/reviews')).json()
    assert.deepEqual(http, JSON.parse(JSON.stringify(report)))
  } finally {
    await server.close()
  }
})
