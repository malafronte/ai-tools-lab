import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

import { catalog, resolveConfig, plan, advance } from './plugins/codex-orchestrator/engine.mjs'
import { resolveReviewConfig } from './plugins/codex-orchestrator/review/config.mjs'
import {
  advanceReviewLink,
  authorize,
  authorizeReviewLink,
  buildWorkerBrief,
  checkReport,
  createReviewLink
} from './plugins/codex-orchestrator/review/bridge.mjs'
import { projectReviewOutcomes } from './plugins/codex-orchestrator/review/outcomes.mjs'
import {
  validateReviewLink,
  validateSmartEvent
} from './plugins/codex-orchestrator/smart/contracts.mjs'

const cli = fileURLToPath(new URL('./plugins/codex-orchestrator/cli.mjs', import.meta.url))
const skills = fileURLToPath(new URL('./plugins/codex-orchestrator/skills/', import.meta.url))
const skill = name => readFileSync(join(skills, name), 'utf8')
const available = JSON.stringify({ ...catalog })
const flashRoute = { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'max' }
const usage = { kind: 'measured', tokens: 100, cost: 0.01, currency: 'USD' }

function assertCode(fn, code) {
  assert.throws(fn, error => {
    assert.equal(error.code, code)
    return true
  })
}

function linkInput(extra = {}) {
  return {
    reviewId: 'review_demo_1',
    decisionId: 'decision_demo_1',
    authorRunRef: 'run_author_1',
    route: flashRoute,
    kind: 'native',
    ...extra
  }
}

function sandbox(t) {
  const temp = mkdtempSync(join(tmpdir(), 'smart-protocol-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const home = join(temp, 'home')
  const project = join(temp, 'project')
  mkdirSync(project)
  const app = join(project, 'app.js')
  writeFileSync(app, 'export const version = 1\n')
  const env = {
    ...process.env,
    CODEX_HOME: home,
    CODEX_THREAD_ID: 'synthetic-supervisor',
    CODEX_AGENT_ID: '',
    CODEX_ORCHESTRATOR_WORKER: '0',
    CODEX_ORCHESTRATOR_SENSITIVE: '0'
  }
  delete env.CODEX_ORCHESTRATOR_AVAILABLE

  function call(args, body, options = {}) {
    const merged = { ...env, ...(options.env ?? {}) }
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd: project,
      env: merged,
      input: body === undefined ? undefined : JSON.stringify(body),
      encoding: 'utf8'
    })
    if (options.error) {
      assert.equal(result.status, 1, args.join(' '))
      assert.match(result.stderr, options.error)
      return null
    }
    assert.equal(result.status, 0, args.join(' ') + ' ' + result.stderr)
    return JSON.parse(result.stdout)
  }

  return { temp, home, project, app, env, call }
}

test('le risorse della skill collegano brief, H1/H2, ReviewLink e trascrizioni sintetiche', () => {
  const orchestrate = skill('orchestrate/SKILL.md')
  const protocol = skill('orchestrate/references/review-loop.md')
  const prompts = skill('orchestrate/references/review-prompts.md')
  const smart = skill('orchestrate/references/smart-delegation.md')
  const config = skill('orchestrator-config/SKILL.md')
  const personal = new RegExp('[A-Za-z]:\\\\Us' + 'ers\\\\|\\\\Us' + 'ers\\\\|\\.codex[\\\\/]plugins[\\\\/]cache', 'i')

  for (const text of [orchestrate, protocol, prompts, smart, config]) {
    assert.doesNotMatch(text, personal)
    assert.doesNotMatch(text, /\b(?:sk-[A-Za-z0-9]{8,}|ghp_[A-Za-z0-9]{8,}|AKIA[A-Za-z0-9]{8,})/)
  }

  for (const [name, text] of [['orchestrate', orchestrate], ['smart', smart], ['config', config]]) {
    assert.match(text, /smart plan/, name)
    assert.match(text, /reportTokenLimit|maxReportTokens/, name)
    assert.match(text, /report_too_long/, name)
    assert.match(text, /HELP H1|HELP Hn/, name)
    assert.match(text, /REPLY Hn|REPLY H1/, name)
    assert.match(text, /budgetBucket:\s*["']?review/, name)
    assert.match(text, /due round/, name)
    assert.match(text, /un passaggio di correzione/, name)
  }
  assert.match(orchestrate, /non crea worker, run fittizi o directory/)
  assert.match(orchestrate, /prenotazione (?:Smart|registrata)/i)
  assert.match(orchestrate, /delegate === true/)
  assert.match(orchestrate, /massimo cinque evidenze/)
  assert.match(orchestrate, /non si comprime con un altro LLM|non avvia un riassuntore/)
  assert.match(orchestrate, /nuova osservazione del revisore non penalizza l'esecutore/)
  assert.match(orchestrate, /Non riprendere dopo uno stop/)
  assert.match(smart, /readOnly: true/)
  assert.match(smart, /automaticRepeats: 0/)
  assert.match(smart, /fork_turns="none"/)
  assert.match(smart, /non chiede un riassunto a un altro modello|non avvia un riassuntore/)
  assert.match(smart, /HELP H1/)
  assert.match(smart, /REPLY H1/)
  assert.match(smart, /HELP H2/)
  assert.match(smart, /report_too_long/)
  assert.match(smart, /REVIEW_TERMINAL/)
  assert.match(smart, /audit_read_only/)
  assert.match(protocol, /budgetBucket: "review"/)
  assert.match(protocol, /massimo cinque evidenze/)
  assert.match(protocol, /nuova osservazione del revisore non penalizza/)
  assert.match(prompts, /massimo cinque evidenze/)
  assert.match(prompts, /stima dichiarata dei token/)
  assert.match(config, /maxWorkersPerRequest/)
  assert.match(config, /automaticRepeats:0/)
  assert.match(config, /non ripiega su Astra/)
  assert.match(config, /loop\.maxCorrections/)
})

test('Daily limita la review a due round, una correzione e zero retry', () => {
  const resolved = resolveReviewConfig({}, {}, {
    enabled: true,
    maxRounds: 5,
    maxFixPasses: 4,
    maxFixAttemptsPerFinding: 4,
    maxReviewRetries: 3
  }, 2)
  assert.equal(resolved.effective.enabled, true)
  assert.equal(resolved.effective.maxRounds, 2)
  assert.equal(resolved.effective.maxFixPasses, 1)
  assert.equal(resolved.effective.maxFixAttemptsPerFinding, 1)
  assert.equal(resolved.effective.maxReviewRetries, 0)
  assert.deepEqual(resolved.reductions.map(item => item.field), [
    'maxRounds', 'maxReviewRetries', 'maxFixPasses', 'maxFixAttemptsPerFinding'
  ])

  const under = resolveReviewConfig({}, {}, {
    maxRounds: 1,
    maxFixPasses: 0,
    maxFixAttemptsPerFinding: 1,
    maxReviewRetries: 0
  }, 2)
  assert.equal(under.effective.maxRounds, 1)
  assert.equal(under.effective.maxFixPasses, 0)
  assert.deepEqual(under.reductions, [])

  for (const invalid of [-1, 1.5, 3]) {
    assertCode(() => resolveReviewConfig({}, {}, {}, invalid), 'INVALID_FIELD')
  }
})

test('ReviewLink valida collegamento, due round e contesto pulito senza riapertura', () => {
  let link = createReviewLink(linkInput({ kind: 'review_loop' }))
  assert.deepEqual(validateReviewLink(link), link)
  assert.equal(link.readOnly, true)
  assert.equal(link.budgetBucket, 'review')
  assert.equal(link.automaticRepeats, 0)
  assert.equal(link.maxRounds, 2)
  assert.equal(link.maxCorrectionPasses, 1)
  assert.equal(link.freshContext, true)
  assert.equal(link.reviewerRunRef, null)

  link = advanceReviewLink(link, { type: 'start', reviewerRunRef: 'run_review_1' })
  assert.equal(link.state, 'running')
  link = advanceReviewLink(link, 'deliver')
  assert.equal(link.state, 'delivered')
  link = advanceReviewLink(link, 'request_correction')
  assert.equal(link.state, 'correction_pending')
  link = advanceReviewLink(link, 'next_round')
  assert.deepEqual(
    { state: link.state, round: link.round, used: link.correctionPassesUsed, reviewer: link.reviewerRunRef },
    { state: 'requested', round: 2, used: 1, reviewer: null }
  )
  link = advanceReviewLink(link, { type: 'start', reviewerRunRef: 'run_review_2' })
  link = advanceReviewLink(link, 'deliver')
  link = advanceReviewLink(link, 'complete')
  assert.equal(link.state, 'completed')
  assertCode(() => advanceReviewLink(link, 'next_round'), 'REVIEW_TERMINAL')

  let noReviewer = advanceReviewLink(createReviewLink(linkInput()), 'start')
  assertCode(() => advanceReviewLink(noReviewer, 'deliver'), 'MISSING_FIELD')
  noReviewer = advanceReviewLink(noReviewer, { type: 'deliver', reviewerRunRef: 'run_review_1' })
  assert.equal(advanceReviewLink(noReviewer, 'complete').state, 'completed')

  for (const bad of [
    linkInput({ readOnly: false }),
    linkInput({ budgetBucket: 'worker' }),
    linkInput({ automaticRepeats: 1 }),
    linkInput({ maxRounds: 3 }),
    linkInput({ maxCorrectionPasses: 2 }),
    linkInput({ reviewerRunRef: 'run_author_1', state: 'running' })
  ]) {
    assert.throws(() => createReviewLink(bad), error =>
      ['INVALID_FIELD', 'INVALID_RELATION'].includes(error.code))
  }

  const stopped = advanceReviewLink(createReviewLink(linkInput()), 'stop')
  assert.equal(stopped.state, 'stopped')
  assertCode(() => advanceReviewLink(stopped, 'start'), 'REVIEW_TERMINAL')
})

test('authorize e authorizeReviewLink applicano rotta, identità e sola lettura', () => {
  const route = { provider: 'openai', model: 'gpt-6.2-sol', effort: 'medium', level: 4 }
  const policy = { routes: { review: [route] } }
  const snapshot = {
    settings: { independentReviewer: true, freshReviewerContext: true },
    available: [route],
    findings: [],
    audit: false,
    runs: [{ runId: 'native-review-1', phase: 'review' }]
  }
  const command = { type: 'worker_reserved', runId: 'native-review-1', smartRunRef: 'run_review_1' }
  const matching = createReviewLink(linkInput({
    route: { provider: 'openai', model: 'gpt-6.2-sol', effort: 'medium' },
    reviewerRunRef: 'run_review_1',
    state: 'running'
  }))
  assert.equal(authorize(snapshot, command, policy, matching), undefined)
  assert.equal(authorizeReviewLink(matching, {
    run: snapshot.runs[0],
    route,
    settings: snapshot.settings,
    smartRunRef: 'run_review_1'
  }), matching)

  assert.throws(() => authorizeReviewLink(matching, {
    run: snapshot.runs[0],
    route: { ...route, effort: 'high' },
    smartRunRef: 'run_review_1'
  }), /ROUTE_MISMATCH/)
  assert.throws(() => authorizeReviewLink(matching, {
    run: snapshot.runs[0],
    route,
    smartRunRef: 'run_other'
  }), error => error.code === 'REVIEW_LINK_MISMATCH')

  const reduced = createReviewLink(linkInput({
    route: { provider: 'openai', model: 'gpt-6.2-sol', effort: 'medium' },
    independent: false,
    freshContext: false,
    reviewerRunRef: 'run_review_1',
    state: 'running'
  }))
  assert.throws(() => authorizeReviewLink(reduced, {
    run: snapshot.runs[0],
    route,
    settings: snapshot.settings,
    smartRunRef: 'run_review_1'
  }), error => error.code === 'REVIEW_INDEPENDENCE_REQUIRED')

  const corrected = createReviewLink(linkInput({
    route: { provider: 'openai', model: 'gpt-6.2-sol', effort: 'medium' },
    reviewerRunRef: 'run_review_2',
    state: 'delivered',
    round: 2,
    correctionPassesUsed: 1
  }))
  assert.throws(() => authorizeReviewLink(corrected, {
    run: { runId: 'native-review-2', phase: 'review' },
    route,
    settings: snapshot.settings,
    smartRunRef: 'run_review_2',
    audit: true
  }), error => error.code === 'AUDIT_READ_ONLY')
})

test('brief e rapporto impongono cinque evidenze, stima e nessun riassuntore', () => {
  const brief = buildWorkerBrief({
    objective: 'Verificare la fixture sintetica',
    files: ['app.js'],
    constraints: ['non modificare altri file'],
    proofs: ['test unitario'],
    reportTokenLimit: 600,
    nextHelpId: 'H2',
    readOnly: true
  })
  assert.match(brief, /sola lettura: non modificare file e non delegare/)
  assert.match(brief, /massimo cinque evidenze/)
  assert.match(brief, /stima dei token/)
  assert.match(brief, /HELP H2/)
  assert.match(brief, /REPLY H2 una sola volta/)
  assert.match(brief, /non chiedere un riassunto a un altro modello/)

  const long = checkReport({
    tokenEstimate: 720,
    tokenLimit: 600,
    evidenceCount: 5,
    missingProofs: ['proof_3'],
    nextHelpId: 'H1'
  })
  assert.equal(long.withinLimit, false)
  assert.deepEqual(long.reasons, ['report_too_long'])
  assert.equal(long.compressWithModel, false)
  assert.equal(long.preserveErrorsAndRisks, true)
  assert.equal(long.hardCap, false)
  assert.equal(long.retainedEvidenceCount, 5)
  assert.deepEqual(long.targetedHelp, { id: 'H1', onlyMissingProofs: true, once: true })

  const overflow = checkReport({ tokenEstimate: 100, tokenLimit: 100, evidenceCount: 6 })
  assert.equal(overflow.evidenceWithinLimit, false)
  assert.equal(overflow.retainedEvidenceCount, 6)
  assert.deepEqual(overflow.reasons, [])
  assertCode(() => checkReport({ tokenLimit: 600, evidenceCount: 2 }), 'MISSING_REPORT_ESTIMATE')

  const finish = {
    schemaVersion: 1,
    eventId: 'dec_report_1-E2',
    type: 'finished',
    requestGroupId: 'req_report_1',
    decisionId: 'dec_report_1',
    revision: 2,
    at: '2026-12-21T10:00:00Z',
    supervisorRef: 'sup_1',
    algorithmVersion: 'smart-v1',
    configVersion: 'daily-v1',
    runRef: 'run_report_1',
    reservationId: 'res_report_1',
    outcome: 'verified',
    verification: 'verified',
    reasons: ['completed', 'report_too_long'],
    report: { tokenEstimate: 720, tokenLimit: 600, withinLimit: false },
    evidenceCount: 5,
    observedExternalTokens: 1000,
    coverage: 'complete'
  }
  assert.equal(validateSmartEvent(finish), finish)
})

test('transizioni H1/H2: risposta unica, identificativi consecutivi e run terminale', () => {
  const config = resolveConfig()
  let state = plan(config, 'develop', 1, 1, 0, 'coding')
  assert.equal(state.action, 'spawn')
  state = advance(config, state, 'help', 'H1')
  assert.deepEqual({ action: state.action, help: state.help, pending: state.pending, rev: state.rev },
    { action: 'guide', help: 1, pending: 'H1', rev: 1 })
  assert.throws(() => advance(config, state, 'reply', 'H2'))
  state = advance(config, state, 'reply', 'H1')
  assert.deepEqual({ action: state.action, pending: state.pending, corrections: state.corrections },
    { action: 'resume', pending: null, corrections: 1 })
  assert.throws(() => advance(config, state, 'reply', 'H1'))
  state = advance(config, state, 'help', 'H2')
  assert.equal(state.pending, 'H2')
  state = advance(config, state, 'reply', 'H2')
  assert.equal(state.action, 'replace')
  assert.equal(state.corrections, 2)
  state = advance(config, state, 'help', 'H3')
  assert.equal(state.action, 'takeover')
  assert.throws(() => advance(config, state, 'help', 'H4'), /Ciclo chiuso/)

  const stopped = advance(config, plan(config, 'develop', 1, 1, 0, 'coding'), 'stop')
  assert.equal(stopped.action, 'blocked')
  assert.throws(() => advance(config, stopped, 'help', 'H1'), /Ciclo chiuso/)

  const daily = resolveConfig({}, JSON.parse(readFileSync(
    new URL('./plugins/codex-orchestrator/setups/daily.json', import.meta.url), 'utf8')))
  let review = plan(daily, 'review', 0, 0, 0, 'general')
  assert.equal(review.initialLevel, 4)
  review = advance(daily, review, 'help', 'H1')
  review = advance(daily, review, 'reply', 'H1')
  assert.equal(review.action, 'resume')
})

test('una nuova osservazione non attribuita non penalizza l’esecutore', () => {
  const at = '2026-12-21T11:00:00Z'
  const events = [
    {
      eventId: 'campaign-1-E1',
      campaignId: 'campaign-1',
      campaignRev: 1,
      commandId: 'start',
      schemaVersion: 1,
      type: 'campaign_started',
      at,
      audit: false,
      criterionIds: ['AC1'],
      policyRef: 'policy_1',
      settings: {},
      origins: {},
      routes: [],
      available: []
    },
    {
      eventId: 'campaign-1-E2',
      campaignId: 'campaign-1',
      campaignRev: 2,
      commandId: 'review-link',
      schemaVersion: 1,
      type: 'run_linked',
      at,
      runId: 'review-1',
      unitId: 'unit-1',
      phase: 'review',
      round: 1,
      fixPass: 0,
      findingIds: []
    },
    {
      eventId: 'campaign-1-E3',
      campaignId: 'campaign-1',
      campaignRev: 3,
      commandId: 'review-submit',
      schemaVersion: 1,
      type: 'review_submitted',
      at,
      reviewedVersion: 'v1',
      reviewRunId: 'review-1',
      round: 1,
      findingIds: ['F1'],
      coverage: [{ cellId: 'AC1', status: 'fail', proofRef: 'proof-f1' }]
    },
    {
      eventId: 'campaign-1-E4',
      campaignId: 'campaign-1',
      campaignRev: 4,
      commandId: 'finding-F1',
      schemaVersion: 1,
      type: 'finding_registered',
      at,
      findingId: 'F1',
      unitId: 'unit-1',
      criterionId: 'AC1',
      round: 1,
      reviewedVersion: 'v1',
      severity: 'P1',
      classification: 'new_evidence',
      proofRef: 'proof-f1',
      lateReason: 'prova_aggiuntiva'
    }
  ]
  const projected = projectReviewOutcomes(events)
  assert.deepEqual(projected.findingOutcomes, [])
  assert.deepEqual(projected.assignments, [])
  assert.deepEqual(projected.feedback, [])
  assert.equal(projected.reviews.length, 1)
  assert.equal(projected.reviewer.reportsAccepted, 1)
})

test('CLI sintetica: audit in sola lettura, stop terminale e worker senza poteri', t => {
  const box = sandbox(t)
  const original = readFileSync(box.app, 'utf8')
  const override = JSON.stringify({
    maxRounds: 1,
    maxFixPasses: 0,
    maxFixAttemptsPerFinding: 1,
    independentReviewer: false,
    freshReviewerContext: false
  })

  const planResult = box.call([
    'review-loop', 'plan', 'audit_demo', '--criteria=AC', '--audit',
    '--override=' + override, '--available=' + available
  ])
  assert.equal(planResult.audit, true)
  assert.equal(existsSync(box.home), false)

  let result = box.call([
    'review-loop', 'start', 'audit_demo', '--criteria=AC', '--audit',
    '--override=' + override, '--available=' + available
  ])
  let state = result.snapshot
  assert.equal(state.state, 'testing')
  assert.equal(state.audit, true)

  box.call(['review-loop', 'submit', 'audit_demo'], {
    type: 'run_linked',
    expectedRev: state.campaignRev,
    commandId: 'audit-write',
    runId: randomUUID(),
    unitId: 'unit-1',
    phase: 'development',
    round: 0,
    fixPass: 0,
    findingIds: [],
    fileIds: ['app']
  }, { error: /audit_read_only|PHASE_MISMATCH/ })
  assert.equal(box.call(['review-loop', 'status', 'audit_demo']).snapshot.campaignRev, state.campaignRev)

  result = box.call(['review-loop', 'stop', 'audit_demo', String(state.campaignRev), 'stop-1', 'user_stop'])
  state = result.snapshot
  assert.equal(state.state, 'cancelled')
  assert.equal(result.delegate, false)
  assert.deepEqual(result.actions, [])
  box.call(['review-loop', 'resume', 'audit_demo', String(state.campaignRev), 'resume-after-stop',
    '--available=' + available], undefined, { error: /INVALID_STATE|INVALID_FIELD|POLICY|review/ })
  assert.equal(box.call(['review-loop', 'status', 'audit_demo']).snapshot.state, 'cancelled')
  assert.equal(readFileSync(box.app, 'utf8'), original)

  box.call([
    'review-loop', 'start', 'worker_demo', '--criteria=AC', '--audit',
    '--override=' + override, '--available=' + available
  ], undefined, { env: { CODEX_ORCHESTRATOR_WORKER: '1' }, error: /SUPERVISOR_REQUIRED/ })
  box.call(['review-loop', 'status', 'worker_demo'], undefined, { error: /CAMPAIGN_NOT_FOUND/ })

  const started = box.call(['start', 'develop', '1', '1', '0', 'coding'])
  const run = started.run
  let native = box.call(['event', run, '0', 'help', 'H1'])
  assert.equal(native.action, 'guide')
  assert.equal(native.pending, 'H1')
  native = box.call(['event', run, '1', 'reply', 'H1'])
  assert.equal(native.action, 'resume')
  box.call(['event', run, '2', 'reply', 'H1'], undefined, { error: /Richiesta pendente|duplicata/ })
  native = box.call(['event', run, '2', 'help', 'H2'])
  assert.equal(native.pending, 'H2')
  native = box.call(['event', run, '3', 'reply', 'H2'])
  assert.equal(native.action, 'replace')
  native = box.call(['event', run, '4', 'help', 'H3'])
  assert.equal(native.action, 'takeover')
  box.call(['event', run, '5', 'help', 'H4'], undefined, { error: /Ciclo chiuso/ })
})

test('CLI sintetica: un run collegato accetta H1 una volta e resta fermo in pausa', t => {
  const box = sandbox(t)
  const review = (...args) => box.call(['review-loop', ...args])
  let state = review('start', 'linked_demo', '--criteria=AC', '--available=' + available).snapshot
  const runId = randomUUID()
  const link = {
    runId,
    unitId: 'unit-linked',
    phase: 'development',
    round: 0,
    fixPass: 0,
    findingIds: [],
    fileIds: ['app']
  }
  let result = box.call(['review-loop', 'submit', 'linked_demo', '--available=' + available], {
    type: 'run_linked',
    expectedRev: state.campaignRev,
    commandId: 'link-1',
    ...link
  })
  state = result.snapshot
  result = box.call(['review-loop', 'submit', 'linked_demo', '--available=' + available], {
    type: 'worker_reserved',
    expectedRev: state.campaignRev,
    commandId: 'reserve-1',
    ...link,
    reservationId: 'res-1',
    estimate: usage
  })
  state = result.snapshot
  assert.equal(result.delegate, true)

  result = box.call(['event', runId, '0', 'help', 'H1'])
  assert.equal(result.action, 'guide')
  result = box.call(['event', runId, '1', 'reply', 'H1'])
  assert.equal(result.action, 'resume')
  box.call(['event', runId, '2', 'reply', 'H1'], undefined, { error: /Richiesta pendente|duplicata/ })
  assert.equal(review('status', 'linked_demo').snapshot.campaignRev, state.campaignRev)

  result = review('pause', 'linked_demo', String(state.campaignRev), 'pause-1', 'user_pause')
  state = result.snapshot
  assert.equal(state.state, 'paused')
  box.call(['event', runId, '2', 'help', 'H2'], undefined, { error: /INVALID_STATE|paused|Richiesta/ })
  assert.equal(review('status', 'linked_demo').snapshot.state, 'paused')
})

test('F4 · ReviewLink e verifica rapporto attraversano il runtime review reale', t => {
  const box = sandbox(t)
  const args = ['review-loop', 'start', 'smart_runtime', '--criteria=AC',
    '--available=' + available]
  const planned = box.call(['review-loop', 'plan', 'smart_runtime', '--criteria=AC',
    '--available=' + available])
  let result = box.call(args)
  let state = result.snapshot
  const submit = (command, extra = []) => {
    result = box.call(['review-loop', 'submit', 'smart_runtime', '--available=' + available, ...extra], command)
    state = result.snapshot
  }
  const developer = randomUUID()
  const developerLink = {
    runId: developer, unitId: 'unit-1', phase: 'development', round: 0,
    fixPass: 0, findingIds: [], fileIds: ['app']
  }
  submit({ type: 'run_linked', expectedRev: state.campaignRev, commandId: 'dev-link', ...developerLink })
  submit({ type: 'worker_reserved', expectedRev: state.campaignRev, commandId: 'dev-reserve',
    ...developerLink, reservationId: 'res-dev', estimate: usage })
  submit({ type: 'worker_finished', expectedRev: state.campaignRev, commandId: 'dev-done',
    runId: developer, reservationId: 'res-dev', usage, outcome: 'delivered' })
  submit({ type: 'snapshot_sealed', expectedRev: state.campaignRev, commandId: 'seal' })
  const version = state.version
  submit({ type: 'tests_completed', expectedRev: state.campaignRev, commandId: 'tests',
    version, round: 1, proofRef: 'proof-tests' })

  const reviewer = randomUUID()
  const reviewRoute = planned.roles.review[0]
  const link = createReviewLink({
    reviewId: 'review-runtime',
    decisionId: 'decision-runtime',
    authorRunRef: developer,
    route: {
      provider: reviewRoute.provider,
      model: reviewRoute.model,
      effort: reviewRoute.effort,
    },
  })
  const invalid = createReviewLink({
    reviewId: 'review-invalid',
    decisionId: 'decision-runtime',
    authorRunRef: developer,
    route: { ...link.route, effort: link.route.effort === 'max' ? 'high' : 'max' },
  })
  const revBefore = state.campaignRev
  box.call(['review-loop', 'submit', 'smart_runtime', '--available=' + available,
    '--review-link=' + JSON.stringify(invalid)], {
    type: 'run_linked', expectedRev: revBefore, commandId: 'review-invalid',
    runId: randomUUID(), unitId: 'unit-review', phase: 'review', round: 1,
    fixPass: 0, findingIds: [],
  }, { error: /ROUTE_MISMATCH/ })
  assert.equal(box.call(['review-loop', 'status', 'smart_runtime']).snapshot.campaignRev, revBefore)

  submit({ type: 'run_linked', expectedRev: state.campaignRev, commandId: 'review-link',
    runId: reviewer, unitId: 'unit-review', phase: 'review', round: 1,
    fixPass: 0, findingIds: [] }, ['--review-link=' + JSON.stringify(link)])
  assert.equal(state.runs.find(run => run.runId === reviewer).smartReviewLink.state, 'running')
  submit({ type: 'worker_reserved', expectedRev: state.campaignRev, commandId: 'review-reserve',
    runId: reviewer, unitId: 'unit-review', phase: 'review', round: 1,
    fixPass: 0, findingIds: [], reservationId: 'res-review', estimate: usage,
    route: { ...reviewRoute } })
  submit({ type: 'worker_finished', expectedRev: state.campaignRev, commandId: 'review-done',
    runId: reviewer, reservationId: 'res-review', usage, outcome: 'delivered',
    workerThread: 'thread-reviewer' })
  assert.equal(state.runs.find(run => run.runId === reviewer).smartReviewLink.state, 'delivered')
  submit({ type: 'review_submitted', expectedRev: state.campaignRev, commandId: 'report',
    reviewedVersion: version, reviewRunId: reviewer, round: 1, findingIds: [],
    coverage: [{ cellId: 'AC', status: 'pass', proofRef: 'proof-pass' }]
  }, ['--report-check=' + JSON.stringify({
    tokenEstimate: 720, tokenLimit: 600, evidenceCount: 5,
    missingProofs: ['proof-3'], nextHelpId: 'H1',
  })])
  assert.deepEqual(state.report.reportCheck.reasons, ['report_too_long'])
  assert.deepEqual(state.report.reportCheck.targetedHelp,
    { id: 'H1', onlyMissingProofs: true, once: true })
  assert.equal(state.report.reportCheck.compressWithModel, false)

  submit({ type: 'run_closed', expectedRev: state.campaignRev, commandId: 'review-closed',
    runId: reviewer, outcome: 'verified', findingIds: [] })
  submit({ type: 'run_closed', expectedRev: state.campaignRev, commandId: 'dev-closed',
    runId: developer, outcome: 'takeover', findingIds: [] })
  result = box.call(['review-loop', 'stop', 'smart_runtime', String(state.campaignRev),
    'stop-review', 'user_stop'])
  state = result.snapshot
  assert.equal(state.runs.find(run => run.runId === reviewer).smartReviewLink.state, 'stopped')
  box.call(['review-loop', 'resume', 'smart_runtime', String(state.campaignRev),
    'resume-after-stop', '--available=' + available], undefined,
  { error: /INVALID_STATE|INVALID_FIELD|POLICY|review/ })
  assert.equal(box.call(['review-loop', 'status', 'smart_runtime']).snapshot.state, 'cancelled')
})
