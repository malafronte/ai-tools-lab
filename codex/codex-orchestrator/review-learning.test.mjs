import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { resolveConfig, plan, advance, catalog } from './plugins/codex-orchestrator/engine.mjs'
import {
  observe, summarize, recommend, selectedRoutes, providerOf, normalizePhase, sampleIdentity,
} from './plugins/codex-orchestrator/learning.mjs'
import {
  projectReviewOutcomes, assignmentOutcome, isServiceMessage,
  isFeedbackEligible, classifyFeedbackSignals,
} from './plugins/codex-orchestrator/review/outcomes.mjs'

const cli = fileURLToPath(new URL('./plugins/codex-orchestrator/cli.mjs', import.meta.url))
const feedbackFixture = JSON.parse(readFileSync(
  new URL('./fixtures/review-loop/scenarios/events-resilience-privacy.json', import.meta.url), 'utf8'))
const phasesFixture = JSON.parse(readFileSync(
  new URL('./fixtures/review-loop/scenarios/budget-and-economics.json', import.meta.url), 'utf8'))

const now = Date.now()
const at = now - 1000
const usage = { kind: 'measured', tokens: 100, currency: 'EUR', cost: 1 }

function sample(overrides = {}) {
  return {
    role: 'develop', category: 'general', score: 1, risk: 0,
    provider: 'openai', phase: 'development', model: 'gpt-6-luna', effort: 'medium',
    stage: 'initial', samples: 5, autonomous: 0, assisted: 0, failed: 5,
    costSamples: 0, totalCost: 0, estimate: 1 / 7, successEstimate: 1 / 7, meanCost: null,
    ...overrides,
  }
}

test('T31 – provider distinto separa lo stesso modello e non contamina il fallback globale', () => {
  const record = (run, provider, outcome) => ({
    run, role: 'develop', category: 'coding', score: 1, risk: 0, phase: 'development',
    routes: [{ provider, model: 'm', effort: 'low' }],
    observations: [{ attempt: 1, at, outcome }],
  })
  const rows = summarize([
    record('r-p1', 'p1', 'autonomous'),
    record('r-p2', 'p2', 'failed'),
  ], 90, now, { m: ['low'] })
  assert.equal(rows.length, 2)
  assert.deepEqual(rows.map(row => row.identity).sort(), ['p1|m|low|development', 'p2|m|low|development'])
  assert.deepEqual(rows.map(row => row.provider).sort(), ['p1', 'p2'])
  assert.equal(rows.find(row => row.provider === 'p1').autonomous, 1)
  assert.equal(rows.find(row => row.provider === 'p1').failed, 0)
  assert.equal(rows.find(row => row.provider === 'p2').failed, 1)
  const qualified = summarize([
    record('r-p1-q', 'p1', 'autonomous'),
    record('r-p2-q', 'p2', 'failed'),
  ], 90, now, { 'p1/m': ['low'], 'p2/m': ['low'] })
  assert.deepEqual(qualified.map(row => row.provider).sort(), ['p1', 'p2'])
  assert.equal(sampleIdentity({ provider: 'p1', model: 'm', effort: 'low', phase: 'development' }),
    'p1|m|low|development')

  const legacy = {
    run: 'legacy', role: 'develop', category: 'general', score: 1, risk: 0,
    routes: [{ model: 'gpt-6-luna', effort: 'low' }],
    observations: [{ attempt: 1, at, outcome: 'autonomous' }],
  }
  const legacyRow = summarize([legacy], 90, now)[0]
  assert.equal(legacyRow.provider, 'openai')
  assert.equal(legacyRow.phase, 'development')
  assert.equal(providerOf('gpt-6-luna'), 'openai')
  assert.equal(providerOf('p1/m'), 'p1')
  assert.equal(normalizePhase(), 'development')
  assert.equal(normalizePhase('review'), 'review')

  const config = resolveConfig({ learning: { minSamples: 5 } })
  const task = plan(config, 'develop', 1, 0, 0)
  const candidate = level => recommend(config, task, [], () => [{ ...sample({ provider: 'p2' }) }])
    .feedback.evidence.find(item => item.level === level)
  assert.equal(candidate(1).samples, 0)
  const wrongPhase = recommend(config, task, [],
    () => [sample({ phase: 'fix' })]).feedback.evidence.find(item => item.level === 1)
  assert.equal(wrongPhase.samples, 0)
  const matching = recommend(config, task, [],
    () => [sample({ provider: 'openai', phase: 'development' })]).feedback.evidence.find(item => item.level === 1)
  assert.equal(matching.samples, 5)
  assert.equal(matching.provider, 'openai')
  assert.equal(matching.phase, 'development')

  // La scorciatoia appresa non deve eliminare rotte dello stesso modello
  // appartenenti a provider diversi.
  const configurable = structuredClone(resolveConfig({
    externalCatalog: [{ id: 'm', efforts: ['low'] }],
    externalModels: ['deepseek/deepseek-v4.1-flash'],
    providerMode: 'hybrid',
  }))
  configurable.profiles.Adaptive.levels[1].model = 'm'
  configurable.profiles.Adaptive.levels[1].effort = 'low'
  const state = plan(configurable, 'develop', 2, 0, 0)
  state.routes = [
    { provider: 'p1', model: 'm', effort: 'low' },
    { provider: 'p2', model: 'm', effort: 'low' },
  ]
  const routes = selectedRoutes(configurable, state, 1)
  assert.equal(providerOf(routes[0]), 'openai')
  assert.ok(routes.some(route => route.provider === 'p1'))
  assert.ok(routes.some(route => route.provider === 'p2'))
})

test('fase distinta, review_rejected terminale e osservazioni neutrali', () => {
  const config = resolveConfig()
  const before = {
    ...plan(config, 'develop', 1, 0, 0),
    run: 'run-review-rejected', phase: 'development',
    routes: [{ provider: 'p1', model: 'm', effort: 'low' }],
  }
  const terminal = advance(config, before, 'review_rejected')
  assert.equal(terminal.action, 'review_rejected')
  assert.throws(() => advance(config, terminal, 'verified'), /Ciclo chiuso/)
  const observed = observe(before, terminal, 'review_rejected', now, 0.5)
  assert.equal(observed.observations.length, 1)
  assert.deepEqual({
    attempt: observed.observations[0].attempt,
    outcome: observed.observations[0].outcome,
    provider: observed.observations[0].provider,
    phase: observed.observations[0].phase,
    model: observed.observations[0].model,
    effort: observed.observations[0].effort,
  }, {
    attempt: 1, outcome: 'failed', provider: 'p1', phase: 'development', model: 'm', effort: 'low',
  })
  const replay = observe(observed, { ...observed, action: 'verified' }, 'verified', now + 50)
  assert.equal(replay.observations.length, 1)
  assert.equal(replay.observations[0].outcome, 'failed')

  const reviewState = {
    ...before,
    run: 'run-review', phase: 'review',
    routes: [{ provider: 'p1', model: 'm', effort: 'low' }],
  }
  const reviewObserved = observe(reviewState, advance(config, reviewState, 'verified'), 'verified', now, 0.2)
  const developmentRow = summarize([observed], 90, now, { m: ['low'] })[0]
  const reviewRow = summarize([reviewObserved], 90, now, { m: ['low'] })[0]
  assert.equal(developmentRow.phase, 'development')
  assert.equal(reviewRow.phase, 'review')
  assert.notEqual(developmentRow.identity, reviewRow.identity)

  const unavailableBefore = { ...before, run: 'run-unavailable' }
  const unavailable = observe(unavailableBefore, advance(config, unavailableBefore, 'unavailable'), 'unavailable', now)
  assert.equal(unavailable.observations.length, 0)
  assert.equal(unavailable.attemptExecutions.length, 1)
  assert.equal(unavailable.attemptExecutions[0].executionStatus, 'unavailable')
  assert.equal(unavailable.attemptExecutions[0].learningEligible, false)
  const stopped = observe(plan(config, 'develop', 1, 0, 0), { ...plan(config, 'develop', 1, 0, 0), action: 'blocked' }, 'stop', now)
  assert.equal(stopped.observations.length, 0)
})

test('idempotenza di observe e summarize con duplicati e stesso tentativo', () => {
  const config = resolveConfig()
  const before = { ...plan(config, 'develop', 1, 0, 0), run: 'run-idempotent', phase: 'development' }
  const next = advance(config, before, 'verified')
  const once = observe(before, next, 'verified', now, 0.1)
  const twice = observe(before, next, 'verified', now, 0.1)
  assert.deepEqual(twice, once)
  assert.equal(once.observations.length, 1)
  assert.equal(once.observations[0].outcome, 'autonomous')
  const rows = summarize([once, structuredClone(once)], 90, now)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].samples, 1)
  assert.equal(rows[0].autonomous, 1)
  assert.equal(rows[0].failed, 0)
  const duplicateAttempt = {
    ...once,
    observations: [...once.observations, { ...once.observations[0], outcome: 'failed' }],
  }
  const stable = summarize([duplicateAttempt], 90, now)
  assert.equal(stable[0].samples, 1)
  assert.equal(stable[0].autonomous, 1)
  assert.equal(stable[0].failed, 0)
})

test('T29 – tre difetti in un lotto producono un solo esito di assegnazione', () => {
  const fixture = phasesFixture.cases.find(item => item.id === 'T29.shared-supervision')
  const runId = fixture.input.runId
  const base = {
    schemaVersion: 1, campaignId: 'C29', at: '2026-01-01T10:00:00Z',
  }
  const assigned = fixture.input.findingOutcomes.map((item, index) => ({
    ...base, eventId: 'C29-E' + (index + 1), campaignRev: index + 1,
    commandId: 'assign-' + index, type: 'fix_assigned', fixAttemptId: item.findingId + '-F1',
    findingId: item.findingId, runId, fixPass: 1, beforeVersion: 'v1',
  }))
  const evaluated = fixture.input.findingOutcomes.map((item, index) => ({
    ...base, eventId: 'C29-E' + (index + 4), campaignRev: index + 4,
    commandId: 'eval-' + index, type: 'finding_evaluated', findingId: item.findingId,
    fixAttemptId: item.findingId + '-F1', sourceRunId: runId, reviewRunId: 'review-1',
    fixPass: 1, beforeVersion: 'v1', reviewedVersion: 'v2', round: 2, severity: 'P1',
    proofRef: 'proof-' + index, classification: item.outcome,
    decision: { reason: 'tested', fromLevel: 3, toLevel: 3 },
  }))
  const close = {
    ...base, eventId: 'C29-E7', campaignRev: 7, commandId: 'close-run',
    type: 'run_closed', runId, outcome: fixture.input.nativeAssignmentOutcome, findingIds: ['F2'],
  }
  const discovered = {
    ...base, eventId: 'C29-E8', campaignRev: 8, commandId: 'new-evidence',
    type: 'finding_registered', findingId: 'F4', unitId: 'U', round: 2,
    criterionId: 'AC', reviewedVersion: 'v2', severity: 'P2', proofRef: 'proof-new',
    classification: 'new_evidence', firstSeenVersion: 'v2', detectableVersion: 'v2',
    cellId: 'AC', lateReason: 'fixture',
  }
  const cancelled = {
    ...base, eventId: 'C29-E9', campaignRev: 9, commandId: 'cancel-run',
    type: 'run_closed', runId: 'run-other', outcome: 'cancelled', findingIds: [],
  }
  const unavailable = {
    ...base, eventId: 'C29-E10', campaignRev: 10, commandId: 'unavailable-run',
    type: 'run_closed', runId: 'run-unavailable', outcome: 'unavailable', findingIds: [],
  }
  const events = [...assigned, ...evaluated, close, discovered, cancelled, unavailable]
  const outcome = projectReviewOutcomes([...events].reverse().concat(events[0], events[3]))
  assert.equal(outcome.replayed, 2)
  assert.equal(outcome.assignments.length, 3)
  const rejected = outcome.assignments.find(item => item.runId === runId)
  assert.equal(rejected.outcome, 'review_rejected')
  assert.equal(rejected.learningOutcome, 'failed')
  assert.deepEqual(rejected.attributedFindingIds, ['F2'])
  assert.equal(outcome.findingOutcomes.length, 3)
  assert.deepEqual(outcome.findingOutcomes.filter(item => item.penalizesPreviousAssignment)
    .map(item => item.findingId), ['F2'])
  assert.deepEqual(outcome.findingOutcomes.filter(item => item.classification === 'verified_fixed')
    .map(item => item.findingId), ['F1', 'F3'])
  assert.equal(outcome.corrections.length, 3)
  assert.ok(outcome.corrections.every(item => item.status === 'evaluated'))
  const newFinding = outcome.findings.find(item => item.findingId === 'F4')
  assert.equal(newFinding.classification, 'new_evidence')
  assert.equal(newFinding.penalizesPreviousFinding, false)
  assert.equal(outcome.assignments.find(item => item.runId === 'run-other').learningOutcome, null)
  assert.equal(outcome.assignments.find(item => item.runId === 'run-other').neutral, true)
  assert.equal(outcome.assignments.find(item => item.runId === 'run-unavailable').learningOutcome, null)
  assert.equal(outcome.reviewer.newEvidence, 1)
  assert.deepEqual(outcome.feedback, [])
  const mismatched = projectReviewOutcomes([...assigned, ...evaluated, { ...close, findingIds: ['F1'] }])
  const unattributed = mismatched.findingOutcomes.find(item => item.findingId === 'F2')
  assert.equal(unattributed.attribution, 'not_attributed')
  assert.equal(unattributed.penalizesPreviousAssignment, false)

  assert.throws(() => assignmentOutcome({ ...close, findingIds: [] }), { code: 'ATTRIBUTION_REQUIRED' })
  assert.throws(() => projectReviewOutcomes([...events, { ...close, outcome: 'verified' }]),
    { code: 'OUTCOME_CONFLICT' })
  const reordered = projectReviewOutcomes(structuredClone(events).sort((a, b) => b.campaignRev - a.campaignRev))
  assert.deepEqual(reordered.assignments, outcome.assignments)
  assert.deepEqual(reordered.findingOutcomes, outcome.findingOutcomes)
  assert.deepEqual(reordered.corrections, outcome.corrections)
})

test('T33 – report automatici e messaggi di servizio non diventano voti utente', () => {
  const fixture = feedbackFixture.cases.find(item => item.id === 'T33.feedback-separation')
  const result = classifyFeedbackSignals(fixture.input.signals)
  for (const [key, value] of Object.entries(fixture.expected)) {
    if (key === 'acceptedUserSignalIds' || key === 'optOutIgnoredIds') continue
    assert.equal(result[key], value, key)
  }
  assert.deepEqual(result.acceptedUserSignalIds, fixture.expected.acceptedUserSignalIds)
  assert.deepEqual(result.optOutIgnoredIds, fixture.expected.optOutIgnoredIds)
  assert.equal(isFeedbackEligible({ id: 'u', source: 'user', explicit: true, consent: true }), true)
  assert.equal(isFeedbackEligible({ id: 'u', source: 'user', explicit: true, consent: false }), false)
  assert.equal(isFeedbackEligible({ id: 'i', source: 'implicit' }, { implicit: false }), false)
  assert.equal(isServiceMessage({ source: 'automatic_review', outcome: 'defects_found' }), true)
  assert.equal(isServiceMessage({
    hook_event_name: 'UserPromptSubmit', session_id: 's', prompt: 'delivery_complete', source: 'service',
  }), true)
  assert.equal(isServiceMessage({ prompt: JSON.stringify({ type: 'review_submitted', campaignId: 'C1' }) }), true)
  assert.equal(isServiceMessage({ hook_event_name: 'UserPromptSubmit', session_id: 's', prompt: 'ottimo lavoro' }), false)
  assert.equal(classifyFeedbackSignals(fixture.input.signals.concat(fixture.input.signals[0])).userVotesRecorded, 1)
  assert.throws(() => classifyFeedbackSignals([
    { id: 'user-1', source: 'user', explicit: true, consent: true },
    { id: 'user-1', source: 'user', explicit: true, consent: false },
  ]), { code: 'FEEDBACK_CONFLICT' })
})

function cliSandbox(t) {
  const temp = mkdtempSync(join(tmpdir(), 'review-learning-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const home = join(temp, 'home')
  const cwd = join(temp, 'A')
  mkdirSync(cwd)
  mkdirSync(join(cwd, '.git'))
  const env = {
    ...process.env, CODEX_HOME: home, CODEX_THREAD_ID: 'synthetic-session',
    CODEX_ORCHESTRATOR_SENSITIVE: '0', CODEX_ORCHESTRATOR_WORKER: '0',
    CODEX_AGENT_ID: '', CODEX_ORCHESTRATOR_AVAILABLE: JSON.stringify(catalog),
  }
  function call(args, body) {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd, env, input: body === undefined ? undefined : JSON.stringify(body), encoding: 'utf8',
    })
    assert.equal(result.status, 0, 'CLI fallita per ' + args[0])
    return result.stdout.trim() ? JSON.parse(result.stdout) : {}
  }
  return { temp, home, cwd, env, call }
}

test('CLI e bridge: review_rejected terminale, provider/fase persistiti e replay idempotente', t => {
  const { cwd, home, call } = cliSandbox(t)
  const run = (...args) => call(['review-loop', ...args])
  let snapshot = run('start', 'demo', '--criteria=AC').snapshot
  const submit = body => {
    const result = call(['review-loop', 'submit', 'demo'], body)
    if (result && !result.replayed) snapshot = result.snapshot
    return result
  }
  const send = (type, extra = {}) => submit({
    type, expectedRev: snapshot.campaignRev, commandId: 'c' + snapshot.campaignRev, ...extra,
  })

  const devRunId = randomUUID()
  const devLink = {
    runId: devRunId, unitId: 'U', phase: 'development', round: 0, fixPass: 0, findingIds: [],
  }
  send('run_linked', devLink)
  send('worker_reserved', { ...devLink, reservationId: 'dev', estimate: usage })
  send('worker_finished', {
    runId: devRunId, reservationId: 'dev', usage, outcome: 'delivered', workerThread: 'developer',
  })

  const reviewedVersion = send('snapshot_sealed').snapshot.version
  send('tests_completed', { version: reviewedVersion, round: 1, proofRef: 'tests' })
  const reviewRunId = randomUUID()
  const reviewLink = {
    runId: reviewRunId, unitId: 'U', phase: 'review', round: 1, fixPass: 0, findingIds: [],
  }
  send('run_linked', reviewLink)
  send('worker_reserved', { ...reviewLink, reservationId: 'review', estimate: usage })
  send('worker_finished', {
    runId: reviewRunId, reservationId: 'review', usage, outcome: 'delivered', workerThread: 'reviewer',
  })
  send('review_submitted', {
    reviewRunId, round: 1, reviewedVersion, findingIds: ['F'],
    coverage: [{ cellId: 'AC', status: 'fail', proofRef: 'proof' }],
  })
  send('run_closed', { runId: reviewRunId, outcome: 'verified', findingIds: [] })
  send('finding_registered', {
    reviewedVersion, round: 1, findingId: 'F', unitId: 'U', criterionId: 'AC',
    severity: 'P1', classification: 'first_seen', proofRef: 'proof',
  })
  const close = send('run_closed', { runId: devRunId, outcome: 'review_rejected', findingIds: ['F'] })
  const { eventId, campaignRev, at: eventAt, ...body } = close.event
  const replay = submit({ ...body, expectedRev: campaignRev - 1 })
  assert.equal(replay.replayed, true)

  const devState = JSON.parse(readFileSync(
    join(cwd, '.orchestrator', 'runs', devRunId + '.json'), 'utf8'))
  assert.equal(devState.action, 'review_rejected')
  assert.equal(devState.reviewOutcome, 'review_rejected')
  assert.equal(typeof devState.finishedAt, 'number')
  assert.equal(devState.observations.length, 1)
  assert.equal(devState.observations[0].outcome, 'failed')
  assert.equal(devState.observations[0].provider, 'openai')
  assert.equal(devState.observations[0].phase, 'development')
  const reviewState = JSON.parse(readFileSync(
    join(cwd, '.orchestrator', 'runs', reviewRunId + '.json'), 'utf8'))
  assert.equal(reviewState.observations.length, 1)
  assert.equal(reviewState.observations[0].outcome, 'autonomous')
  assert.equal(reviewState.observations[0].provider, 'openai')
  assert.equal(reviewState.observations[0].phase, 'review')

  const lines = readFileSync(
    join(cwd, '.orchestrator', 'runs', devRunId + '.events.jsonl'), 'utf8').trim().split('\n')
  assert.equal(lines.filter(line => JSON.parse(line).type === 'review_rejected').length, 1)
  const rows = call(['stats']).rows
  const developer = rows.find(row => row.role === 'develop')
  const reviewer = rows.find(row => row.role === 'review')
  assert.equal(developer.provider, 'openai')
  assert.equal(developer.phase, 'development')
  assert.equal(developer.failed, 1)
  assert.equal(developer.samples, 1)
  assert.equal(reviewer.provider, 'openai')
  assert.equal(reviewer.phase, 'review')
  assert.equal(reviewer.autonomous, 1)
  assert.equal(reviewer.samples, 1)
  const historyDir = join(home, 'orchestrator', 'history')
  const historyFiles = readdirSync(historyDir).filter(name => name.endsWith('.json')).sort()
  assert.equal(historyFiles.length, 2)
  const published = historyFiles.map(name => JSON.parse(readFileSync(join(historyDir, name), 'utf8')))
  assert.deepEqual(published.map(item => item.phase).sort(), ['development', 'review'])
  assert.ok(published.every(item => item.provider === 'openai'))

  // Il marcatore di sessione viene creato dal normale start nella stessa chat.
  call(['start', 'docs', '1', '0', '0'])
  const regular = call(['hook'], {
    hook_event_name: 'UserPromptSubmit', session_id: 'synthetic-session', prompt: 'ottimo lavoro',
  })
  assert.ok(regular.hookSpecificOutput)
  const report = call(['hook'], {
    hook_event_name: 'UserPromptSubmit', session_id: 'synthetic-session',
    prompt: JSON.stringify({ campaignId: 'demo', reviewedVersion }), source: 'service',
  })
  assert.deepEqual(report, {})
  const flagged = call(['hook'], {
    hook_event_name: 'UserPromptSubmit', session_id: 'synthetic-session',
    prompt: 'testo', reviewLoop: true,
  })
  assert.deepEqual(flagged, {})
})
