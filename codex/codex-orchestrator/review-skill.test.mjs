import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { catalog } from './plugins/codex-orchestrator/engine.mjs'

const cli = fileURLToPath(new URL('./plugins/codex-orchestrator/cli.mjs', import.meta.url))
const skills = fileURLToPath(new URL('./plugins/codex-orchestrator/skills/', import.meta.url))
const skill = name => readFileSync(join(skills, name), 'utf8')

// Synthetic host capability map from the plugin catalog. It never contacts a
// provider or the network.
const available = { ...catalog }
const availableJson = JSON.stringify(available)
const usage = { kind: 'measured', tokens: 1200, cost: 0.02, currency: 'USD' }
const campaign = 'demo'

function sandbox(t) {
  const temp = mkdtempSync(join(tmpdir(), 'review-skill-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const home = join(temp, 'home')
  const project = join(temp, 'project')
  mkdirSync(project)
  const app = join(project, 'app.js')
  writeFileSync(app, 'export const version = 1\n')
  const env = {
    ...process.env,
    CODEX_HOME: home,
    CODEX_THREAD_ID: 'fake-supervisor',
    CODEX_AGENT_ID: '',
    CODEX_ORCHESTRATOR_WORKER: '0',
    CODEX_ORCHESTRATOR_SENSITIVE: '0'
  }
  delete env.CODEX_ORCHESTRATOR_AVAILABLE
  let sequence = 0

  function call(args, body, expectedError) {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd: project,
      env,
      input: body === undefined ? undefined : JSON.stringify(body),
      encoding: 'utf8'
    })
    if (expectedError) {
      assert.equal(result.status, 1, args.join(' '))
      assert.match(result.stderr, expectedError)
      return null
    }
    assert.equal(result.status, 0, args.join(' ') + ' ' + result.stderr)
    return JSON.parse(result.stdout)
  }

  const review = (...args) => call(['review-loop', ...args])
  const withAvailable = args => [...args, '--available=' + availableJson]
  const next = (id = campaign) => review('next', id, ...withAvailable([]))
  const status = (id = campaign) => review('status', id)

  function submit(type, body = {}, options = {}) {
    const commandId = options.commandId ?? `skill-${++sequence}`
    const command = {
      type,
      expectedRev: options.expectedRev ?? options.rev,
      commandId,
      ...body
    }
    const result = call(withAvailable(['review-loop', 'submit', options.id ?? campaign]), command)
    return result
  }

  return {
    temp,
    home,
    project,
    app,
    env,
    call,
    review,
    next,
    status,
    submit,
    withAvailable,
    get sequence() { return sequence },
    nextId() { return `skill-${++sequence}` }
  }
}

function fakeHost() {
  const calls = []
  let serial = 0
  return {
    calls,
    spawn({ phase, route, forkTurns, prompt }) {
      const threadId = `${phase}-thread-${++serial}`
      const call = { type: 'spawn', phase, model: route.model, effort: route.effort, forkTurns, prompt, threadId }
      calls.push(call)
      return { ...call, workerThread: threadId }
    },
    interrupt(threadId) {
      calls.push({ type: 'interrupt', threadId })
    },
    send(threadId, message) {
      calls.push({ type: 'send', threadId, message })
    }
  }
}

function hostModel(route) {
  return route.provider === 'openai' ? route.model : `${route.provider}/${route.model}`
}

// This is the protocol described in skills/orchestrate/references/review-loop.md.
// A worker is created only for a fresh worker_reserved response with delegate === true.
function delegate(host, result, phase, prompt) {
  if (result.delegate !== true) return null
  const run = result.snapshot.runs.find(r => r.runId === result.event.runId)
  assert.ok(run?.route, 'route returned by worker_reserved')
  return host.spawn({
    phase,
    route: { ...run.route, model: hostModel(run.route) },
    forkTurns: 'none',
    prompt
  })
}

test('le skill espongono prompt, protocollo, disponibilità e soli percorsi relativi', () => {
  const orchestrate = skill('orchestrate/SKILL.md')
  const protocol = skill('orchestrate/references/review-loop.md')
  const prompts = skill('orchestrate/references/review-prompts.md')
  const config = skill('orchestrator-config/SKILL.md')
  const analytics = skill('orchestrator-analytics/SKILL.md')
  const personalPath = new RegExp('[A-Za-z]:\\\\Us' + 'ers\\\\|\\\\Us' + 'ers\\\\|\\.codex[\\\\/]plugins[\\\\/]cache', 'i')

  for (const text of [orchestrate, protocol, prompts, config, analytics]) {
    assert.doesNotMatch(text, personalPath)
    assert.doesNotMatch(text, /\b(?:sk-[A-Za-z0-9]{8,}|ghp_[A-Za-z0-9]{8,}|AKIA[A-Za-z0-9]{8,})/)
  }

  assert.match(orchestrate, /@Codex Orchestrator implementa questo progetto con review automatica e correzioni fino alla convergenza\./)
  assert.match(orchestrate, /review-loop/)
  assert.match(orchestrate, /--available/)
  assert.match(orchestrate, /delegate === true/)
  assert.match(orchestrate, /references\/review-loop\.md/)
  assert.match(orchestrate, /references\/review-prompts\.md/)
  assert.match(orchestrate, /fork_turns="none"/)
  assert.match(orchestrate, /HELP Hn/)
  assert.match(orchestrate, /REPLY Hn/)
  assert.match(orchestrate, /REPLY H1/)
  assert.match(orchestrate, /Solo pianificazione/)
  assert.match(orchestrate, /Solo review o audit/)
  assert.match(orchestrate, /Usa Smart senza campagna/)
  assert.match(orchestrate, /Solo per un ciclo strutturato esplicito/)
  assert.doesNotMatch(orchestrate, /Solo review o audit.*review-loop start/)
  assert.match(orchestrate, /--audit/)
  assert.match(orchestrate, /Stop dell'utente/)

  assert.match(protocol, /review-loop plan/)
  assert.match(protocol, /review-loop start/)
  assert.match(protocol, /worker_reserved[\s\S]{0,1200}--available/)
  assert.match(protocol, /resume[\s\S]{0,300}--available/)
  assert.match(protocol, /delegate === true/)
  assert.match(protocol, /replayed: true/)
  assert.match(protocol, /snapshot\.routes/)
  assert.match(protocol, /user_stop/)
  assert.match(protocol, /reducedVerification/)
  assert.match(protocol, /HELP Hn/)
  assert.match(protocol, /REPLY Hn/)
  assert.match(protocol, /HELP H1/)
  assert.match(protocol, /N\/D/)

  assert.match(prompts, /@Codex Orchestrator implementa questo progetto con review automatica e correzioni fino alla convergenza\./)
  assert.match(prompts, /Solo pianificazione/)
  assert.match(prompts, /Solo review o audit/)
  assert.match(prompts, /Ripresa/)
  assert.match(prompts, /Stop/)
  assert.match(prompts, /HELP Hn/)
  assert.match(prompts, /REPLY Hn/)
  assert.match(prompts, /HELP H1/)
  assert.match(prompts, /REPLY H1/)
  assert.match(prompts, /Non modificare file o delegare/)
  assert.match(prompts, /Non eseguire comandi review-loop/)

  assert.match(config, /reviewLoop/)
  assert.match(config, /reviewLoop\.maxRounds/)
  assert.match(config, /reviewLoop\.maxFixPasses/)
  assert.match(config, /reviewLoop\.maxFixAttemptsPerFinding/)
  assert.match(config, /--available/)
  assert.match(config, /--audit/)
  assert.match(config, /independentReviewer/)
  assert.match(config, /loop\.maxCorrections/)

  assert.match(analytics, /review-loop report/)
  assert.match(analytics, /analytics reviews/)
  assert.match(analytics, /analytics export reviews\.csv/)
  assert.match(analytics, /orchestrator-feedback/)
  assert.match(analytics, /analytics --help/)
  assert.match(analytics, /N\/D/)
  assert.match(analytics, /review-loop/)
})

test('smoke con host finto segue il protocollo e delega solo con delegate === true', t => {
  const box = sandbox(t)
  const host = fakeHost()
  const config = {
    maxRounds: 2,
    maxFixPasses: 1,
    maxFixAttemptsPerFinding: 1,
    maxWorkerStarts: 10,
    independentReviewer: true,
    freshReviewerContext: true,
    requireRegressionTests: true,
    requireFinalVerification: true,
    autoFix: true
  }
  const configJson = JSON.stringify(config)

  // Explicit planning is read-only: no CODEX_HOME, no state and no worker.
  const plan = box.review('plan', campaign, '--criteria=AC1,AC2',
    '--override=' + configJson, '--available=' + availableJson)
  assert.equal(plan.settings.mode, 'adaptive')
  assert.ok(plan.available.length > 0)
  assert.equal(existsSync(box.home), false)
  assert.equal(host.calls.length, 0)

  const start = box.review('start', campaign, '--criteria=AC1,AC2',
    '--override=' + configJson, '--available=' + availableJson)
  let state = start.snapshot
  assert.equal(state.state, 'working')
  assert.equal(start.delegate, false)
  assert.equal(host.calls.length, 0)

  // A normal campaign with development work must link and reserve the first writer.
  const devRunId = randomUUID()
  const devLink = {
    runId: devRunId, unitId: 'U1', phase: 'development', round: 0, fixPass: 0,
    findingIds: [], fileIds: ['app']
  }
  let result = box.submit('run_linked', devLink, { rev: state.campaignRev })
  state = result.snapshot
  assert.equal(result.delegate, false)
  assert.equal(result.actions[0].type, 'worker_reserved')
  assert.equal(box.next().actions[0].runId, devRunId)

  const devReserveBody = {
    ...devLink,
    reservationId: 'dev-1',
    estimate: usage,
    verificationEstimate: usage
  }
  box.call(['review-loop', 'submit', campaign], {
    type: 'worker_reserved',
    expectedRev: state.campaignRev,
    commandId: box.nextId(),
    ...devReserveBody,
    reservationId: 'dev-without-availability'
  }, /HOST_AVAILABILITY_REQUIRED/)
  assert.equal(box.status().snapshot.campaignRev, state.campaignRev)
  const devCommandId = box.nextId()
  const devReserve = box.submit('worker_reserved', devReserveBody, {
    rev: state.campaignRev, commandId: devCommandId
  })
  state = devReserve.snapshot
  assert.equal(devReserve.delegate, true)
  const devWorker = delegate(host, devReserve, 'development', 'implementa AC1 e AC2 in app.js')
  assert.ok(devWorker)
  assert.equal(host.calls.filter(c => c.type === 'spawn').length, 1)
  assert.equal(devWorker.forkTurns, 'none')

  // One HELP H1 receives one REPLY H1. No polling or repeated reply is allowed.
  assert.equal(box.call(['event', devRunId, '0', 'help', 'H1']).action, 'guide')
  assert.equal(box.call(['event', devRunId, '1', 'reply', 'H1']).action, 'resume')
  host.send(devWorker.workerThread, 'REPLY H1: riduci la prova a app.js e verifica AC1')
  assert.equal(host.calls.filter(c => c.type === 'send').length, 1)
  box.call(['event', devRunId, '2', 'reply', 'H1'], undefined, /duplicata/)

  // The same reservation must be idempotent and must not spawn a second worker.
  const replay = box.submit('worker_reserved', devReserveBody, {
    rev: state.campaignRev - 1, commandId: devCommandId
  })
  assert.equal(replay.replayed, true)
  assert.equal(replay.delegate, false)
  assert.equal(delegate(host, replay, 'development', 'replay'), null)
  assert.equal(host.calls.filter(c => c.type === 'spawn').length, 1)

  writeFileSync(box.app, 'export const version = 2\n')
  result = box.submit('worker_finished', {
    runId: devRunId,
    reservationId: 'dev-1',
    usage,
    outcome: 'delivered',
    workerThread: devWorker.workerThread
  }, { rev: state.campaignRev })
  state = result.snapshot

  result = box.submit('snapshot_sealed', {}, { rev: state.campaignRev })
  state = result.snapshot
  assert.equal(state.state, 'testing')
  assert.ok(state.version)

  result = box.submit('tests_completed', {
    version: state.version,
    round: state.round + 1,
    proofRef: 'tests-r1'
  }, { rev: state.campaignRev })
  state = result.snapshot
  assert.equal(state.state, 'reviewing')
  assert.equal(state.round, 1)
  assert.equal(result.actions[0].type, 'run_linked')

  const reviewRun1 = randomUUID()
  result = box.submit('run_linked', {
    runId: reviewRun1, unitId: 'U1', phase: 'review', round: 1, fixPass: 0,
    findingIds: [], fileIds: []
  }, { rev: state.campaignRev })
  state = result.snapshot
  assert.equal(result.actions[0].type, 'worker_reserved')
  const reviewReserve1 = box.submit('worker_reserved', {
    runId: reviewRun1, unitId: 'U1', phase: 'review', round: 1, fixPass: 0,
    findingIds: [], fileIds: [], reservationId: 'review-1', estimate: usage
  }, { rev: state.campaignRev })
  state = reviewReserve1.snapshot
  assert.equal(reviewReserve1.delegate, true)
  const reviewer1 = delegate(host, reviewReserve1, 'review', 'revisione indipendente R1')
  assert.ok(reviewer1)
  assert.equal(reviewer1.forkTurns, 'none')
  assert.notEqual(reviewer1.workerThread, devWorker.workerThread)

  result = box.submit('worker_finished', {
    runId: reviewRun1,
    reservationId: 'review-1',
    usage,
    outcome: 'delivered',
    workerThread: reviewer1.workerThread
  }, { rev: state.campaignRev })
  state = result.snapshot

  result = box.submit('review_submitted', {
    reviewedVersion: state.version,
    reviewRunId: reviewRun1,
    round: 1,
    findingIds: ['F1'],
    coverage: [
      { cellId: 'AC1', status: 'fail', proofRef: 'proof-f1' },
      { cellId: 'AC2', status: 'pass', proofRef: 'proof-ac2' }
    ]
  }, { rev: state.campaignRev })
  state = result.snapshot
  assert.equal(state.state, 'triage')
  assert.equal(result.actions[0].type, 'finding_registered')

  result = box.submit('run_closed', {
    runId: reviewRun1, outcome: 'verified', findingIds: []
  }, { rev: state.campaignRev })
  state = result.snapshot
  assert.equal(box.call(['state', reviewRun1]).action, 'verified')

  result = box.submit('finding_registered', {
    reviewedVersion: state.version,
    round: 1,
    findingId: 'F1',
    unitId: 'U1',
    criterionId: 'AC1',
    severity: 'P1',
    classification: 'first_seen',
    proofRef: 'proof-f1'
  }, { rev: state.campaignRev })
  state = result.snapshot
  assert.equal(result.actions[0].type, 'triaged')

  result = box.submit('run_closed', {
    runId: devRunId, outcome: 'review_rejected', findingIds: ['F1']
  }, { rev: state.campaignRev })
  state = result.snapshot
  assert.equal(box.call(['state', devRunId]).action, 'review_rejected')
  assert.equal(result.actions[0].type, 'triaged')

  result = box.submit('triaged', {
    reviewedVersion: state.version, findingIds: ['F1']
  }, { rev: state.campaignRev })
  state = result.snapshot
  assert.equal(state.state, 'fixing')
  assert.equal(state.fixPass, 1)
  assert.equal(result.actions[0].type, 'run_linked')

  const fixRunId = randomUUID()
  const beforeFixVersion = state.version
  result = box.submit('run_linked', {
    runId: fixRunId, unitId: 'U1', phase: 'fix', round: state.round, fixPass: state.fixPass,
    findingIds: ['F1'], fileIds: ['app']
  }, { rev: state.campaignRev })
  state = result.snapshot
  assert.equal(result.actions[0].type, 'fix_assigned')
  assert.equal(result.actions[0].findingId, 'F1')

  result = box.submit('fix_assigned', {
    findingId: 'F1',
    fixAttemptId: 'F1-a1',
    runId: fixRunId,
    fixPass: state.fixPass,
    beforeVersion: beforeFixVersion
  }, { rev: state.campaignRev })
  state = result.snapshot
  assert.equal(result.actions[0].type, 'worker_reserved')

  const fixReserve = box.submit('worker_reserved', {
    runId: fixRunId, unitId: 'U1', phase: 'fix', round: state.round, fixPass: state.fixPass,
    findingIds: ['F1'], fileIds: ['app'], reservationId: 'fix-1', estimate: usage,
    verificationEstimate: usage
  }, { rev: state.campaignRev })
  state = fixReserve.snapshot
  assert.equal(fixReserve.delegate, true)
  const fixWorker = delegate(host, fixReserve, 'fix', 'correggi F1 in app.js')
  assert.ok(fixWorker)
  assert.equal(fixWorker.forkTurns, 'none')
  const fixRoute = state.runs.find(r => r.runId === fixRunId).route

  writeFileSync(box.app, 'export const version = 3\n')
  result = box.submit('worker_finished', {
    runId: fixRunId,
    reservationId: 'fix-1',
    usage,
    outcome: 'delivered',
    workerThread: fixWorker.workerThread
  }, { rev: state.campaignRev })
  state = result.snapshot

  result = box.submit('fixes_completed', {
    beforeVersion: beforeFixVersion,
    proofRef: 'fix-r1',
    regressionProofRef: 'regression-r1'
  }, { rev: state.campaignRev })
  state = result.snapshot
  assert.equal(state.state, 'testing')
  assert.notEqual(state.version, beforeFixVersion)

  result = box.submit('tests_completed', {
    version: state.version,
    round: state.round + 1,
    proofRef: 'tests-r2'
  }, { rev: state.campaignRev })
  state = result.snapshot
  assert.equal(state.round, 2)
  assert.equal(state.state, 'reviewing')

  const reviewRun2 = randomUUID()
  result = box.submit('run_linked', {
    runId: reviewRun2, unitId: 'U1', phase: 'review', round: 2, fixPass: 1,
    findingIds: [], fileIds: []
  }, { rev: state.campaignRev })
  state = result.snapshot
  const reviewReserve2 = box.submit('worker_reserved', {
    runId: reviewRun2, unitId: 'U1', phase: 'review', round: 2, fixPass: 1,
    findingIds: [], fileIds: [], reservationId: 'review-2', estimate: usage
  }, { rev: state.campaignRev })
  state = reviewReserve2.snapshot
  assert.equal(reviewReserve2.delegate, true)
  const reviewer2 = delegate(host, reviewReserve2, 'review', 'revisione indipendente R2')
  assert.ok(reviewer2)
  assert.equal(reviewer2.forkTurns, 'none')
  assert.notEqual(reviewer2.workerThread, reviewer1.workerThread)
  assert.notEqual(reviewer2.workerThread, fixWorker.workerThread)

  result = box.submit('worker_finished', {
    runId: reviewRun2,
    reservationId: 'review-2',
    usage,
    outcome: 'delivered',
    workerThread: reviewer2.workerThread
  }, { rev: state.campaignRev })
  state = result.snapshot

  result = box.submit('review_submitted', {
    reviewedVersion: state.version,
    reviewRunId: reviewRun2,
    round: 2,
    findingIds: [],
    coverage: [
      { cellId: 'AC1', status: 'pass', proofRef: 'proof-f1-fixed' },
      { cellId: 'AC2', status: 'pass', proofRef: 'proof-ac2' }
    ]
  }, { rev: state.campaignRev })
  state = result.snapshot
  assert.equal(state.state, 'triage')
  assert.equal(result.actions[0].type, 'finding_evaluated')

  result = box.submit('run_closed', {
    runId: reviewRun2, outcome: 'verified', findingIds: []
  }, { rev: state.campaignRev })
  state = result.snapshot

  result = box.submit('finding_evaluated', {
    reviewedVersion: state.version,
    round: 2,
    findingId: 'F1',
    unitId: 'U1',
    criterionId: 'AC1',
    severity: 'P1',
    classification: 'verified_fixed',
    proofRef: 'proof-f1-fixed',
    fixPass: 1,
    fixAttemptId: 'F1-a1',
    sourceRunId: fixRunId,
    reviewRunId: reviewRun2,
    beforeVersion: beforeFixVersion,
    decision: { reason: 'verified', fromLevel: fixRoute.level, toLevel: fixRoute.level }
  }, { rev: state.campaignRev })
  state = result.snapshot
  assert.equal(result.actions[0].type, 'triaged')

  result = box.submit('run_closed', {
    runId: fixRunId, outcome: 'verified', findingIds: []
  }, { rev: state.campaignRev })
  state = result.snapshot
  assert.equal(box.call(['state', fixRunId]).action, 'verified')
  assert.equal(result.actions[0].type, 'triaged')

  result = box.submit('triaged', {
    reviewedVersion: state.version, findingIds: []
  }, { rev: state.campaignRev })
  state = result.snapshot
  assert.equal(state.state, 'final_check')
  assert.equal(result.actions[0].type, 'final_checked')

  result = box.submit('final_checked', {
    reviewedVersion: state.version,
    passed: true,
    proofRef: 'final-r2'
  }, { rev: state.campaignRev })
  state = result.snapshot
  assert.equal(result.actions[0].type, 'closed')

  result = box.submit('closed', {
    reviewedVersion: state.version,
    outcome: 'accepted',
    reason: 'verified'
  }, { rev: state.campaignRev })
  state = result.snapshot
  assert.equal(state.state, 'accepted')
  assert.deepEqual(result.actions, [])
  assert.equal(state.workerStarts, 4)

  const spawns = host.calls.filter(c => c.type === 'spawn')
  assert.deepEqual(spawns.map(c => c.phase), ['development', 'review', 'fix', 'review'])
  assert.equal(spawns.length, 4)
  assert.ok(spawns.every(c => c.forkTurns === 'none'))
  assert.equal(new Set(spawns.filter(c => c.phase === 'review').map(c => c.threadId)).size, 2)
  assert.equal(spawns.filter(c => c.phase === 'review').some(c => c.threadId === devWorker.workerThread), false)
  assert.equal(state.findings.find(f => f.findingId === 'F1').attempts, 1)
})

test('audit, ripresa con --available e stop restano separati e sicuri', t => {
  const box = sandbox(t)
  const host = fakeHost()
  const original = readFileSync(box.app, 'utf8')
  const auditId = 'audit-demo'
  const auditConfig = JSON.stringify({
    maxRounds: 1,
    maxFixPasses: 0,
    maxFixAttemptsPerFinding: 1,
    independentReviewer: false,
    freshReviewerContext: false
  })

  const plan = box.review('plan', auditId, '--criteria=AC', '--audit',
    '--override=' + auditConfig, '--available=' + availableJson)
  assert.equal(plan.settings.autoFix, false)
  assert.equal(plan.settings.independentReviewer, false)
  assert.equal(existsSync(box.home), false)
  assert.equal(host.calls.length, 0)

  let result = box.review('start', auditId, '--criteria=AC', '--audit',
    '--override=' + auditConfig, '--available=' + availableJson)
  let state = result.snapshot
  assert.equal(state.audit, true)
  assert.equal(state.settings.autoFix, false)
  assert.equal(state.reducedVerification, true)
  assert.equal(state.state, 'testing')
  assert.equal(host.calls.length, 0)

  result = box.submit('snapshot_sealed', {}, { id: auditId, rev: state.campaignRev })
  state = result.snapshot
  result = box.submit('tests_completed', {
    version: state.version, round: 1, proofRef: 'audit-tests'
  }, { id: auditId, rev: state.campaignRev })
  state = result.snapshot
  assert.equal(result.actions[0].type, 'review_submitted')
  assert.equal(result.actions[0].reducedVerification, true)

  result = box.submit('review_submitted', {
    reviewedVersion: state.version,
    reviewRunId: 'manual-audit',
    round: 1,
    findingIds: ['A'],
    coverage: [{ cellId: 'AC', status: 'fail', proofRef: 'audit-proof' }]
  }, { id: auditId, rev: state.campaignRev })
  state = result.snapshot
  assert.equal(state.state, 'triage')

  result = box.submit('finding_registered', {
    reviewedVersion: state.version,
    round: 1,
    findingId: 'A',
    unitId: 'U1',
    criterionId: 'AC',
    severity: 'P1',
    classification: 'first_seen',
    proofRef: 'audit-proof'
  }, { id: auditId, rev: state.campaignRev })
  state = result.snapshot
  assert.equal(result.actions[0].type, 'paused')
  assert.equal(result.actions[0].reason, 'audit_read_only')

  result = box.submit('paused', { reason: 'audit_read_only' }, { id: auditId, rev: state.campaignRev })
  state = result.snapshot
  assert.equal(state.state, 'paused')
  assert.equal(readFileSync(box.app, 'utf8'), original)
  assert.equal(host.calls.length, 0)

  // A fresh resume without host availability is rejected before it can change state.
  box.call(['review-loop', 'resume', auditId, String(state.campaignRev), 'resume-without-availability'],
    undefined, /HOST_AVAILABILITY_REQUIRED/)
  assert.equal(box.status(auditId).snapshot.state, 'paused')

  result = box.call(box.withAvailable(['review-loop', 'resume', auditId,
    String(state.campaignRev), 'resume-with-availability']))
  state = result.snapshot
  assert.equal(result.delegate, false)
  assert.equal(result.replayed, false)
  assert.equal(state.state, 'triage')
  assert.equal(host.calls.length, 0)
  assert.equal(result.actions[0].type, 'paused')
  assert.equal(result.actions[0].reason, 'audit_read_only')

  // User stop is terminal and never starts a worker.
  result = box.review('stop', auditId, String(state.campaignRev), 'stop-1', 'user_stop')
  state = result.snapshot
  assert.equal(state.state, 'cancelled')
  assert.equal(result.delegate, false)
  assert.equal(host.calls.length, 0)
  assert.equal(readFileSync(box.app, 'utf8'), original)
  assert.deepEqual(box.next(auditId).actions, [])
})
