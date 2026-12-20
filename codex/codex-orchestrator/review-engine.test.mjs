import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveReviewConfig } from './plugins/codex-orchestrator/review/config.mjs'
import { nextActions, reduceCampaign, checkRestrictions } from './plugins/codex-orchestrator/review/engine.mjs'
import { submitCommand, readCampaign } from './plugins/codex-orchestrator/review/store.mjs'
import { createFakeHost } from './plugins/codex-orchestrator/review/contracts.mjs'

const routes = [3, 5, 6, 7].map(level => ({ provider: 'p', model: 'm', effort: 'e' + level, level }))
const usage = { kind: 'measured', tokens: 10, cost: 0.1, currency: 'EUR' }
const at = '2026-01-01T10:00:00Z'
const coverage = [{ cellId: 'AC', status: 'pass', proofRef: 'proof' }]
const finding = (findingId, classification = 'first_seen') => ({
  findingId, classification, proofRef: 'proof' + findingId, unitId: 'u', criterionId: 'AC', severity: 'P1'
})

function sandbox(t, options = {}, audit = false, authorized = routes) {
  const temp = mkdtempSync(join(tmpdir(), 'review-engine-'))
  const home = join(temp, 'home')
  const old = process.env.CODEX_HOME
  process.env.CODEX_HOME = home
  t.after(() => {
    if (old === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = old
    rmSync(temp, { recursive: true, force: true })
  })
  for (const root of ['A', 'B']) mkdirSync(join(temp, root))
  const store = { home, projectKey: 'A', campaignId: 'C', reduceCampaign }
  const host = createFakeHost(Array.from({ length: 40 }, () => ({ outcome: 'delivered', usage })))
  let s = null
  const log = []
  function send(type, args = {}) {
    const expectedRev = s?.campaignRev ?? 0
    const command = { type, schemaVersion: 1, campaignId: 'C', commandId: 'c' + expectedRev, expectedRev, ...args }
    const before = structuredClone(s)
    const result = reduceCampaign(s, command, at)
    assert.deepEqual(before, s)
    assert.deepEqual(result.actions, nextActions(result.snapshot))
    assert.equal(result.events.length, 1)
    log.push(command)
    s = result.snapshot
    return s
  }
  function link(phase, runId, findingIds = []) {
    const body = { phase, runId, unitId: 'u', round: s.round, fixPass: s.fixPass, findingIds }
    send('run_linked', body)
    for (const findingId of phase === 'fix' ? findingIds : []) {
      send('fix_assigned', { findingId, runId, beforeVersion: s.version, fixPass: s.fixPass, fixAttemptId: runId + findingId })
    }
    send('worker_reserved', { ...body, reservationId: runId, estimate: usage })
    return { runId, reservationId: runId }
  }
  function delegate(...args) {
    const ref = link(...args)
    send('worker_finished', { ...ref, workerThread: ref.runId, ...host.delegate(ref.reservationId) })
  }
  function tests() {
    if (!s.version) send('snapshot_sealed', { version: 'v1' })
    send('tests_completed', { round: s.round + 1, version: s.version, proofRef: 'test' })
  }
  const current = () => ({ reviewedVersion: s.version, round: s.round })
  function review(findingIds = [], cells = coverage) {
    tests()
    const reviewRunId = 'R' + s.round
    delegate('review', reviewRunId)
    send('review_submitted', { ...current(), reviewRunId, findingIds, coverage: cells })
    send('run_closed', { runId: reviewRunId, outcome: 'verified', findingIds: [] })
  }
  function register(id, kind, extra = {}) {
    return send('finding_registered', { ...current(), ...finding(id, kind), ...extra })
  }
  function triage(findingIds = [], extra = {}) {
    return send('triaged', { reviewedVersion: s.version, findingIds, ...extra })
  }
  function fix(ids, extra = {}) {
    triage(ids, extra)
    for (const id of ids) delegate('fix', 'F' + s.fixPass + id, [id])
    send('fixes_completed', { beforeVersion: s.version, version: 'v' + (s.round + 1), proofRef: 'fix', regressionProofRef: 'reg' })
  }
  function evaluate(id, fromLevel, toLevel = fromLevel, failed = false) {
    const sourceRunId = 'F' + s.fixPass + id
    send('finding_evaluated', {
      ...current(), ...finding(id, failed ? 'unresolved' : 'verified_fixed'),
      fixPass: s.fixPass, beforeVersion: 'v' + s.fixPass, fixAttemptId: sourceRunId + id,
      sourceRunId, reviewRunId: 'R' + s.round, decision: { reason: 'tested', fromLevel, toLevel }
    })
    send('run_closed', { runId: sourceRunId, outcome: failed ? 'review_rejected' : 'verified', findingIds: failed ? [id] : [] })
  }
  function accept() {
    triage()
    const reviewedVersion = s.version
    const close = () => send('closed', { reviewedVersion, outcome: 'accepted', reason: 'verified' })
    assert.throws(close, { code: 'INCOMPLETE_EVIDENCE' })
    send('final_checked', { reviewedVersion, passed: true, proofRef: 'final' })
    close()
    assert.equal(s.state, 'accepted')
    assert.deepEqual(nextActions(s), [])
  }
  function replay() {
    for (const command of log) submitCommand({ ...store, command, at })
    assert.deepEqual(readCampaign(store).snapshot, s)
    assert.equal(submitCommand({ ...store, command: log.at(-1), at }).replayed, true)
    assert.equal(readCampaign({ ...store, projectKey: 'B' }).snapshot, null)
  }
  const { effective: settings, origins } = resolveReviewConfig({}, {}, {
    enabled: true, autoFix: true, maxRounds: 6, maxFixPasses: 5, ...options
  })
  send('campaign_started', { audit, settings, origins, routes: authorized, available: authorized,
    baseline: resolveReviewConfig({}, {}).effective, criterionIds: ['AC'], policyRef: 'policy' })
  return { send, link, delegate, tests, current, review, register, triage, fix, evaluate, accept, replay,
    get s() { return s }, get next() { return nextActions(s)[0] } }
}

function sixRounds(t, persistent = false) {
  const h = sandbox(t)
  h.review(['A', 'B'])
  h.register('A')
  h.register('B')
  h.fix(['A', 'B'])
  h.review(['A', 'C'])
  h.evaluate('A', 3, 5, true)
  h.evaluate('B', 3)
  h.register('C', 'late_missed', { firstSeenVersion: 'v1', detectableVersion: 'v1', cellId: 'AC', lateReason: 'missed' })
  assert.throws(() => h.triage(['A', 'C']), { code: 'RECHECK_REQUIRED' })
  h.delegate('review', 'target', ['C'])
  h.fix(['A', 'C'], { recheckRunId: 'target', recheckProofRef: 'proof' })
  h.send('run_closed', { runId: 'target', outcome: 'verified', findingIds: [] })
  h.review(['C', 'D'])
  assert.throws(() => h.evaluate('A', 3), { code: 'ROUTE_MISMATCH' })
  h.evaluate('A', 5)
  assert.equal(h.s.findings[0].baseRoute.level, 3)
  assert.deepEqual(h.s.findings[0].decision, { reason: 'verified', fromLevel: 5, toLevel: 5 })
  h.evaluate('C', 3, 5, true)
  h.register('D', 'introduced', { relatedId: 'C', firstSeenVersion: 'v3', detectableVersion: 'v3', cellId: 'AC', lateReason: 'patch' })
  h.fix(['C', 'D'])
  h.review(['C'])
  h.evaluate('C', 5, 6, true)
  h.evaluate('D', 3)
  assert.deepEqual(h.next.findingIds, ['C'])
  assert.throws(() => h.triage(['C']), { code: 'architectural_diagnosis_required' })
  h.fix(['C'], { diagnosisRef: 'diagnosis-C', approachRef: 'alternative-C' })
  assert.equal(h.s.stalledRounds, 0)
  assert.equal(h.s.diagnoses.length, 1)
  assert.deepEqual(h.s.diagnoses[0].findingIds, ['C'])
  h.review(['E'])
  h.evaluate('C', 6)
  h.register('E', 'new_evidence', { firstSeenVersion: 'v5', detectableVersion: 'v5', cellId: 'AC', lateReason: 'fixture' })
  h.fix(['E'])
  h.review(persistent ? ['E'] : [])
  h.evaluate('E', 3, 3, persistent)
  return h
}

test('sei round, otto interventi, promozione solo per A e C, riesame e replay', t => {
  const h = sixRounds(t)
  h.accept()
  assert.deepEqual(h.s.findings.map(f => f.attempts), [2, 1, 3, 1, 1])
  assert.deepEqual(h.s.runs.filter(r => r.phase === 'fix').map(r => r.route.level), [3, 3, 5, 3, 5, 3, 6, 3])
  assert.equal(h.s.round, 6)
  assert.equal(h.s.fixPass, 5)
  h.replay()
})

test('ultimo round con E ancora aperto, nessuna sesta correzione senza verifica', t => {
  const h = sixRounds(t, true)
  assert.deepEqual(h.next, { type: 'closed', outcome: 'incomplete', reason: 'round_limit' })
  assert.throws(() => h.triage(['E']), { code: 'round_limit' })
  h.send('closed', h.next)
  assert.equal(h.s.fixPass, 5)
  assert.equal(h.s.findings.at(-1).classification, 'unresolved')
})

test('quattro interventi su un solo ID, un alias non azzera il contatore', t => {
  const h = sandbox(t, { maxStalledRounds: 4 })
  h.review(['A', 'alias'])
  h.register('A', 'first_seen', { reproId: 'test' })
  h.register('alias', 'duplicate', { relatedId: 'A' })
  assert.deepEqual(h.s.findings[0].aliases, ['alias'])
  for (const [from, to] of [[3, 5], [5, 6], [6, 7], [7, 7]]) {
    h.fix(['A'])
    h.review(['A'])
    h.evaluate('A', from, to, true)
  }
  assert.equal(h.s.findings[0].attempts, 4)
  assert.equal(h.next.reason, 'finding_attempt_limit')
  assert.throws(() => h.triage(['A']), { code: 'finding_attempt_limit' })
  h.send('closed', { outcome: 'incomplete', reason: h.next.reason })
})

test('diagnosi e approccio diverso una sola volta prima dello stop', t => {
  const h = sandbox(t, { mode: 'fixed' })
  h.review(['A'])
  h.register('A')
  for (let n = 0; n < 3; n++) {
    if (n === 2) assert.throws(() => h.triage(['A']), { code: 'architectural_diagnosis_required' })
    h.fix(['A'], n === 2 ? { diagnosisRef: 'cause', approachRef: 'alternative' } : {})
    h.review(['A'])
    h.evaluate('A', 3, 3, true)
  }
  assert.equal(h.s.diagnoses.length, 1)
  assert.equal(h.next.reason, 'persistent_stall')
  assert.throws(() => h.triage(['A']), { code: 'stalled_stop' })
  h.send('closed', h.next)
})

test('una prova di progresso non si può riutilizzare per azzerare lo stallo', t => {
  const h = sandbox(t, { mode: 'fixed' })
  h.review(['A'])
  h.register('A')
  h.fix(['A'])
  h.review(['A'])
  h.evaluate('A', 3, 3, true)
  h.fix(['A'], { progressRef: 'new-test' })
  h.review(['A'])
  h.evaluate('A', 3, 3, true)
  assert.throws(() => h.triage(['A'], { progressRef: 'new-test' }), { code: 'PROGRESS_ALREADY_RECORDED' })
  assert.equal(h.s.findings[0].consecutiveFailures, 1)
})

test('stop durante una correzione, riconciliazione del worker e nessun nuovo avvio', t => {
  const h = sandbox(t)
  h.review(['A'])
  h.register('A')
  h.triage(['A'])
  const ref = h.link('fix', 'F1A', ['A'])
  const stop = { outcome: 'cancelled', reason: 'user_stop' }
  h.send('paused', { reason: 'user_stop' })
  assert.throws(() => h.link('fix', 'F1bis', ['A']), { code: 'INVALID_STATE' })
  assert.throws(() => h.send('closed', stop), { code: 'VERIFY_WORKER' })
  h.send('worker_finished', { ...ref, outcome: 'cancelled', usage })
  assert.throws(() => h.send('closed', stop), { code: 'OPEN_RUNS' })
  h.send('run_closed', { runId: ref.runId, outcome: 'cancelled', findingIds: [] })
  h.send('closed', stop)
  assert.equal(h.s.state, 'cancelled')
  assert.equal(h.s.findings[0].attempts, 0)
  assert.equal(h.s.workerStarts, 2)
  assert.deepEqual(nextActions(h.s), [])
})

test('scala esaurita a L5, la diagnosi consente un solo approccio diverso a L5', t => {
  const h = sandbox(t, {}, false, routes.slice(0, 2))
  h.review(['A'])
  h.register('A')
  h.fix(['A'])
  h.review(['A'])
  h.evaluate('A', 3, 5, true)
  h.fix(['A'])
  h.review(['A'])
  h.evaluate('A', 5, 5, true)
  h.fix(['A'], { diagnosisRef: 'cause', approachRef: 'alternative' })
  assert.equal(h.s.runs.at(-1).route.level, 5)
  h.review(['A'])
  h.evaluate('A', 5, 5, true)
  assert.equal(h.next.reason, 'persistent_stall')
})

test('la verifica differita del run iniziale mantiene il difetto già corretto', t => {
  const h = sandbox(t)
  h.delegate('development', 'dev')
  h.review(['A'])
  h.register('A')
  h.fix(['A'])
  h.review()
  h.evaluate('A', 3)
  assert.throws(() => h.send('run_closed', { runId: 'dev', outcome: 'verified', findingIds: [] }),
    { code: 'ATTRIBUTION_MISMATCH' })
  h.send('run_closed', { runId: 'dev', outcome: 'review_rejected', findingIds: ['A'] })
  h.accept()
})

test('takeover ferma nuove assegnazioni e richiede di chiudere ogni run collegato', t => {
  const h = sandbox(t)
  h.delegate('development', 'dev')
  h.send('run_linked', { phase: 'development', runId: 'second', unitId: 'u', round: 0, fixPass: 0, findingIds: [] })
  h.send('run_closed', { runId: 'dev', outcome: 'takeover', findingIds: [] })
  assert.throws(() => h.link('development', 'retry'), { code: 'TAKEOVER' })
  assert.throws(() => h.send('closed', { outcome: 'incomplete', reason: 'takeover' }), { code: 'OPEN_RUNS' })
  assert.deepEqual(h.next, { type: 'run_closed', runId: 'second' })
  h.send('run_closed', { runId: 'second', outcome: 'cancelled', findingIds: [] })
  h.send('closed', h.next)
  assert.equal(h.s.state, 'incomplete')
})

test('audit senza scritture, verifica finale e copertura obbligatoria', t => {
  const h = sandbox(t, {}, true)
  assert.throws(() => h.link('development', 'dev'))
  h.review([], [{ cellId: 'AC', status: 'blocked', reason: 'dependency' }])
  assert.throws(() => h.triage(), { code: 'INCOMPLETE_EVIDENCE' })
  h.send('closed', { outcome: 'cancelled', reason: 'stop' })
  assert.throws(() => h.send('paused', { reason: 'retry' }), { code: 'INVALID_STATE' })
})

test('audit pulito con report obsoleto e nuova fotografia', t => {
  const h = sandbox(t, {}, true)
  h.tests()
  h.delegate('review', 'old')
  h.send('review_rejected', { ...h.current(), reviewRunId: 'old', reason: 'version_changed' })
  h.send('run_closed', { runId: 'old', outcome: 'blocked', findingIds: [] })
  assert.throws(() => h.send('snapshot_sealed', { version: 'v1' }))
  h.send('snapshot_sealed', { version: 'v2' })
  h.review()
  h.accept()
})

test('primo dossier valido dopo una versione obsoleta, P3 visibile senza intervento', t => {
  const h = sandbox(t)
  h.tests()
  h.delegate('review', 'old')
  h.send('review_rejected', { ...h.current(), reviewRunId: 'old', reason: 'version_changed' })
  h.send('run_closed', { runId: 'old', outcome: 'blocked', findingIds: [] })
  h.send('snapshot_sealed', { version: 'v2' })
  h.review(['note'])
  h.register('note', 'first_seen', { severity: 'P3' })
  h.accept()
  assert.equal(h.s.findings[0].attempts, 0)
  assert.equal(h.s.fixPass, 0)
})

test('integrazione sulla stessa versione, pausa dopo esaurimento dei retry', t => {
  const h = sandbox(t)
  h.tests()
  for (const reviewRunId of ['incomplete', 'retry']) {
    h.delegate('review', reviewRunId)
    const report = { ...h.current(), reviewRunId }
    assert.throws(() => h.send('review_submitted', { ...report, coverage: [], findingIds: [] }))
    h.send('review_rejected', { ...report, reason: 'missing_coverage' })
    h.send('run_closed', { runId: reviewRunId, outcome: 'blocked', findingIds: [] })
  }
  assert.equal(h.s.version, 'v1')
  assert.equal(h.s.round, 1)
  assert.equal(h.s.workerStarts, 2)
  assert.equal(h.s.fixPass, 0)
  assert.deepEqual(h.next, { type: 'paused', reason: 'review_incomplete' })
  h.send('paused', h.next)
  assert.throws(() => h.send('resumed', { resumeState: 'reviewing' }), { code: 'review_incomplete' })
})

test('la riserva per la verifica non è disponibile a un altro worker parallelo', t => {
  const h = sandbox(t, { budget: { maxTokens: 25 } })
  h.link('development', 'dev')
  assert.throws(() => h.link('supervision', 'observer'), { code: 'insufficient_budget' })
  assert.equal(h.s.workerStarts, 1)
})

test('ritorno incerto, pausa, riconciliazione senza doppio consumo', t => {
  const h = sandbox(t)
  const ref = h.link('development', 'dev')
  h.send('worker_finished', { ...ref, outcome: 'timeout', usage })
  assert.equal(h.next.type, 'verify_worker')
  h.send('paused', { reason: 'timeout' })
  assert.throws(() => h.send('resumed', { resumeState: 'working' }), { code: 'VERIFY_WORKER' })
  h.send('worker_finished', { ...ref, outcome: 'delivered', usage })
  h.send('resumed', { resumeState: 'working' })
  h.send('budget_updated', { reservationId: 'dev', usage })
  assert.equal(h.s.workerStarts, 1)
  checkRestrictions(h.s, { type: 'snapshot_sealed' }, { ...h.s.settings, budget: { maxTokens: 10 } }, at)
  assert.throws(() => checkRestrictions(h.s, { type: 'snapshot_sealed' },
    { ...h.s.settings, budget: { maxTokens: 9 } }, at), { code: 'insufficient_budget' })
  h.replay()
})
