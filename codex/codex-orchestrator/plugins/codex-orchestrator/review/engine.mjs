// The log contains only supervisor commands and references to private evidence.
// No clock, host, filesystem, native-run mutation or configuration read on replay.
import { isDeepStrictEqual as equal } from 'node:util'
import { isId, nextState, TERMINAL_STATES, toEvent } from './contracts.mjs'
import { checkBudget } from './budget.mjs'
import { applyResumeBudgetRestrictions } from './config.mjs'
import { assessCoverage, validateCoverage } from './coverage.mjs'
import { classifyFinding, resolveFinding } from './findings.mjs'
import { decideRoute } from './policy.mjs'
import { advanceReviewLink } from './bridge.mjs'
import { validateReviewLink } from '../smart/contracts.mjs'

function check(condition, code) {
  if (!condition) throw Object.assign(new Error(code), { code })
}

const writer = run => ['development', 'fix'].includes(run.phase)
const uncertain = run => ['unknown', 'timeout'].includes(run.outcome)
const pending = run => run.reservationId && (!run.outcome || uncertain(run))
const sameIds = (a, b) => a.length === b.length && a.every(id => b.includes(id))
const findRun = (s, id) => s.runs.find(r => r.runId === id)
const findTicket = (s, id) => s.findings.find(f => f.findingId === id)
const open = f => !['verified_fixed', 'invalid', 'out_of_scope'].includes(f.classification)
const blockers = s => s.findings.filter(f => open(f) && s.settings.blockingSeverities.includes(f.severity))
const activeAttempts = s => s.attempts.filter(a => a.fixPass === s.fixPass && !a.void)
const tagged = (s, id) => activeAttempts(s).find(a => a.findingId === id)
const optionalRows = rows => rows.length ? rows : undefined
const estimateRows = s => s.runs.filter(pending).flatMap(r => [
  ...(!r.usage ? [r.estimate] : []), ...(r.verificationEstimate ? [r.verificationEstimate] : [])
])
const spentRows = s => [...s.charges, ...s.runs.filter(r => r.usage).map(r => r.usage)]

function budget(s, settings, at, reservation) {
  const estimates = []
  if (reservation) {
    estimates.push(reservation.estimate)
    if (writer(reservation)) {
      // Hold headroom for testing and verification on top of the writer.
      estimates.push(reservation.verificationEstimate ?? reservation.estimate)
    }
  }
  return checkBudget({
    settings, spent: optionalRows(spentRows(s)), reserved: optionalRows(estimateRows(s)),
    elapsedMinutes: (Date.parse(at) - Date.parse(s.startedAt)) / 60000,
    estimate: optionalRows(estimates), workerStarts: reservation ? s.workerStarts : 0
  })
}

// The caller supplies already intersected, current host restrictions. They can
// veto a new action, but never alter replay of a previously committed event.
export function checkRestrictions(s, command, settings, at) {
  if (!s || ['paused', 'worker_finished', 'budget_updated', 'run_closed'].includes(command.type)
      || (command.type === 'closed' && command.outcome !== 'accepted')) return
  const reserve = command.type === 'worker_reserved'
  const state = s.resumeState ?? s.state
  check(settings.enabled, 'review_loop_disabled')
  const result = budget(s, settings, at, reserve ? command : null)
  check(result.allowed, result.reason)
  check(s.round <= settings.maxRounds && (state !== 'testing' || s.round < settings.maxRounds), 'round_limit')
  check(s.fixPass <= settings.maxFixPasses, 'fix_pass_limit')
  check(s.reviewRetries <= settings.maxReviewRetries, 'review_incomplete')
  if (command.type === 'resumed') check(s.workerStarts < settings.maxWorkerStarts, 'worker_start_limit')
  if (state === 'fixing' || (command.type === 'triaged' && command.findingIds.length)) {
    check(!s.audit && settings.autoFix, 'auto_fix_disabled')
    check(s.round < settings.maxRounds, 'round_limit')
    if (state !== 'fixing') check(s.fixPass < settings.maxFixPasses, 'fix_pass_limit')
    for (const id of state === 'fixing' ? s.batch : command.findingIds) {
      const completed = state === 'fixing' && tagged(s, id)?.delivered
      const used = findTicket(s, id)?.attempts ?? 0
      check(used - Number(Boolean(completed)) < settings.maxFixAttemptsPerFinding, 'finding_attempt_limit')
    }
    if (command.type === 'triaged') {
      const { stopped, diagnosisIds } = stallStatus(s, settings.maxStalledRounds, command.progressRef)
      check(!stopped, 'stalled_stop')
      if (diagnosisIds.length)
        check(command.diagnosisRef && command.approachRef, 'architectural_diagnosis_required')
    }
  }
  if (state === 'final_check' || command.type === 'triaged') {
    const required = blockers({ ...s, settings }).map(f => f.findingId)
    check(required.every(id => command.findingIds?.includes(id)), 'BLOCKING_FINDINGS')
  }
}

function reviewIdentity(s, run) {
  if (s.settings.independentReviewer || s.settings.freshReviewerContext || run.targeted)
    check(run.workerThread, 'REVIEWER_REQUIRED')
  for (const other of s.runs) {
    if (other === run || !run.workerThread || other.workerThread !== run.workerThread) continue
    if (s.settings.independentReviewer) check(!writer(other), 'REVIEWER_CONFLICT')
    if (s.settings.freshReviewerContext || run.targeted) check(other.phase !== 'review', 'REVIEWER_CONFLICT')
  }
}

function linkRun(s, link) {
  check(!findRun(s, link.runId), 'RUN_CONFLICT')
  const targeted = link.phase === 'review' && s.state === 'triage'
  const phases = { development: 'working', fix: 'fixing', review: 'reviewing', test: 'testing' }
  check(link.phase === 'supervision' || targeted || phases[link.phase] === s.state, 'PHASE_MISMATCH')
  if (writer(link)) check(!s.audit, 'audit_read_only')
  if (link.phase === 'fix') {
    check(link.findingIds.length && link.findingIds.every(id =>
      s.batch.includes(id) && findTicket(s, id).unitId === link.unitId && !tagged(s, id)), 'INVALID_ASSIGNMENT')
    const route = findTicket(s, link.findingIds[0]).route
    check(route && link.findingIds.every(id => equal(findTicket(s, id).route, route)), 'ROUTE_MISMATCH')
    if (link.route) check(equal(route, link.route), 'ROUTE_MISMATCH')
    link.route = route
  } else check(!link.route || link.route.level <= 5, 'promotion_not_authorized')
  if (targeted) check(s.gaps.length && sameIds(link.findingIds, s.gaps), 'INVALID_RECHECK')
  s.runs.push({ ...link, targeted, linkedState: s.state })
}

function advanceSmartLinks(s, e) {
  for (const run of s.runs) {
    let link = run.smartReviewLink
    if (!link) continue
    const isRun = e.runId === run.runId
      || (e.reservationId !== undefined && e.reservationId === run.reservationId)
    if (e.type === 'run_linked' || e.type === 'worker_reserved') {
      if (run.phase !== 'review' || link.state !== 'requested') continue
      link = advanceReviewLink(link, { type: 'start', reviewerRunRef: run.runId })
    } else if (e.type === 'worker_finished' && run.phase === 'review' && isRun) {
      if (e.outcome === 'delivered' && link.state === 'running')
        link = advanceReviewLink(link, { type: 'deliver', reviewerRunRef: run.runId })
      else if (e.outcome !== 'delivered' && !['completed', 'blocked', 'stopped'].includes(link.state))
        link = advanceReviewLink(link, 'stop')
    } else if (e.type === 'fix_assigned' && link.state === 'delivered') {
      link = advanceReviewLink(link, 'request_correction')
      link = advanceReviewLink(link, 'next_round')
    } else if (e.type === 'closed') {
      if (e.outcome === 'accepted' && link.state === 'delivered'
          && (run.reportAccepted || s.report?.acceptanceReady))
        link = advanceReviewLink(link, 'complete')
      else if (!['completed', 'blocked', 'stopped'].includes(link.state))
        link = advanceReviewLink(link, 'stop')
    }
    run.smartReviewLink = validateReviewLink(link)
  }
}

function reserve(s, e) {
  const run = findRun(s, e.runId)
  check(run && !run.closed && !run.reservationId && !s.runs.some(r => r.reservationId === e.reservationId),
    'RESERVATION_CONFLICT')
  check(s.state === run.linkedState && e.phase === run.phase && e.unitId === run.unitId
    && e.round === run.round && e.fixPass === run.fixPass && sameIds(run.findingIds, e.findingIds)
    && sameIds(run.fileIds ?? [], e.fileIds ?? []), 'RUN_MISMATCH')
  if (e.route && run.route) check(equal(run.route, e.route), 'ROUTE_MISMATCH')
  if (e.route) run.route = e.route
  if (run.phase !== 'fix') check(!run.route || run.route.level <= 5, 'promotion_not_authorized')
  if (writer(run)) {
    check(!s.runs.some(r => pending(r) && writer(r)), 'VERIFY_WORKER')
    check(s.workerStarts + 1 + Number(s.settings.independentReviewer) <= s.settings.maxWorkerStarts, 'worker_start_limit')
    if (run.phase === 'fix') check(run.findingIds.every(id => tagged(s, id)?.runId === run.runId), 'INVALID_ASSIGNMENT')
    run.verificationEstimate = e.verificationEstimate ?? e.estimate
  }
  if (run.targeted) {
    check(s.reviewRetries < s.settings.maxReviewRetries, 'review_incomplete')
    s.reviewRetries++
  }
  if (run.phase === 'review') check(!s.runs.some(r => pending(r) && r.phase === 'review'), 'VERIFY_WORKER')
  run.reservationId = e.reservationId
  run.estimate = e.estimate
  s.workerStarts++
}

function finish(s, e) {
  const run = findRun(s, e.runId)
  check(run && pending(run) && run.reservationId === e.reservationId, 'RESERVATION_CONFLICT')
  if (uncertain(run)) check(s.state === 'paused' && !uncertain(e), 'VERIFY_WORKER')
  if (e.workerThread) {
    check(!run.workerThread || run.workerThread === e.workerThread, 'THREAD_MISMATCH')
    run.workerThread = e.workerThread
  }
  run.outcome = e.outcome
  run.usage = e.usage
  if (uncertain(run)) return
  for (const attempt of s.attempts.filter(a => a.runId === run.runId)) {
    if (run.outcome === 'delivered') {
      attempt.delivered = true
      findTicket(s, attempt.findingId).attempts++
    } else attempt.void = true
  }
}

function closeRun(s, e) {
  const run = findRun(s, e.runId)
  check(run && !run.closed && !pending(run), 'RUN_CONFLICT')
  if (e.outcome === 'unavailable') check(run.outcome === 'unavailable', 'RUN_MISMATCH')
  if (e.outcome === 'verified' || e.outcome === 'review_rejected') {
    check(run.outcome === 'delivered', 'NO_DELIVERY')
    if (run.phase === 'review') check(run.reportAccepted || run.rechecked, 'UNVERIFIED_REPORT')
    if (run.phase === 'test') check(run.tested, 'UNVERIFIED_TEST')
    if (run.phase === 'fix') {
      const attempts = s.attempts.filter(a => a.runId === run.runId)
      check(attempts.every(a => ['verified_fixed', 'unresolved'].includes(a.result)), 'PENDING_EVALUATION')
      const failed = attempts.filter(a => a.result === 'unresolved').map(a => a.findingId)
      check((e.outcome === 'review_rejected') === Boolean(failed.length) &&
        sameIds(failed, e.findingIds), 'ATTRIBUTION_MISMATCH')
    } else if (run.phase === 'development') {
      check(s.report && !missingFindings(s).length, 'UNVERIFIED_DELIVERY')
      const failed = s.findings.filter(f => f.unitId === run.unitId && f.initialBlocker).map(f => f.findingId)
      check((e.outcome === 'review_rejected') === Boolean(failed.length) &&
        sameIds(failed, e.findingIds), 'ATTRIBUTION_MISMATCH')
    } else check(e.outcome === 'verified', 'ATTRIBUTION_MISMATCH')
  }
  if (e.outcome === 'takeover') s.takeover = true
  if (!run.reservationId) {
    for (const a of s.attempts) if (a.runId === run.runId) a.void = true
  }
  run.closed = e.outcome
}

function routing(s, f, diagnosis) {
  // Closing a ticket records the level that delivered the fix. There is
  // no next assignment, and the historical base remains available on reopen.
  if (f.classification === 'verified_fixed') {
    const { level } = f.route
    return { route: null, decision: { reason: 'verified', fromLevel: level, toLevel: level } }
  }
  return decideRoute({
    finding: f, routes: s.routes, settings: s.settings,
    context: {
      baseRoute: f.baseRoute, currentRoute: f.route, round: s.round, fixPass: s.fixPass,
      attemptsForFinding: f.attempts, audit: s.audit, demonstratedDifficulty: f.failures > 0,
      incidentAlreadyPromoted: f.promotedPass === s.fixPass,
      ...(diagnosis ? { diagnosis, stalledRounds: s.settings.maxStalledRounds } : {})
    }
  })
}

function register(s, f) {
  const kind = f.classification
  check(!f.reviewRunId || f.reviewRunId === s.report.reviewRunId, 'RUN_MISMATCH')
  check(!s.seen.includes(f.findingId), 'DUPLICATE_FINDING')
  const resolved = resolveFinding(f, s.findings, kind === 'duplicate' ? { confirmedDuplicateOf: f.relatedId } : {})
  const ticket = findTicket(s, resolved.canonicalId)
  const prior = s.reports.find(r => r.reviewedVersion === f.detectableVersion)
  const context = {
    criterionIds: s.criterionIds, previousFinding: ticket, priorCellStatus: prior?.coverage.find(c =>
      c.cellId === (f.cellId ?? f.criterionId))?.status, lateMissed: kind === 'late_missed',
    newEvidence: kind === 'new_evidence', confirmedDuplicate: kind === 'duplicate',
    invalid: kind === 'invalid', blocked: kind === 'blocked', flaky: kind === 'flaky', unknown: kind === 'unknown'
  }
  if (['late_missed', 'introduced', 'new_evidence'].includes(kind)) {
    check(s.round > 1 && f.firstSeenVersion && f.detectableVersion && f.cellId && f.lateReason, 'MISSING_PROVENANCE')
    if (kind === 'introduced') {
      check(f.relatedId && findTicket(s, f.relatedId) && s.reports.length, 'MISSING_PROVENANCE')
      context.passedOnVersion = s.reports.at(-1).reviewedVersion
      context.failedOnVersion = s.version
      context.distinctCause = true
    }
  }
  check(!['verified_fixed', 'unresolved'].includes(kind) && (kind !== 'first_seen' || !s.reports.length)
    && classifyFinding(f, context) === kind, 'CLASSIFICATION_MISMATCH')
  if (ticket) {
    check(ticket.criterionId === f.criterionId && ticket.unitId === f.unitId, 'ALIAS_CONFLICT')
    check(kind === 'duplicate' || (kind === 'reopened' && ticket.classification === 'verified_fixed'), 'ALIAS_CONFLICT')
    ticket.aliases = resolved.aliases
    ticket.proofs.push(f.proofRef)
    if (f.severity < ticket.severity) ticket.severity = f.severity
    if (kind === 'reopened') {
      ticket.classification = kind
      ticket.proofRef = f.proofRef
      ticket.round = s.round
      ticket.reviewedVersion = s.version
      ticket.route = ticket.baseRoute
    }
  } else {
    check(!['duplicate', 'reopened'].includes(kind), 'UNKNOWN_FINDING')
    const fresh = { ...f, aliases: resolved.aliases, attempts: 0, failures: 0, consecutiveFailures: 0, proofs: [f.proofRef] }
    // A later successful fix must not retroactively verify the original delivery.
    fresh.initialBlocker = !s.reports.length && kind === 'first_seen' && s.settings.blockingSeverities.includes(f.severity)
    const result = routing(s, fresh)
    fresh.route = fresh.baseRoute = result.route
    fresh.decision = result.decision
    s.findings.push(fresh)
    if (kind === 'late_missed') {
      s.lateRounds.push(s.round)
      if (f.severity <= 'P1' || s.lateRounds.includes(s.round - 1)) s.gaps.push(f.findingId)
    }
  }
  s.seen.push(f.findingId)
}

function evaluate(s, e) {
  const a = tagged(s, e.findingId)
  const f = findTicket(s, e.findingId)
  check(a?.delivered && !a.result && a.fixAttemptId === e.fixAttemptId && a.runId === e.sourceRunId
    && a.beforeVersion === e.beforeVersion && s.report.reviewRunId === e.reviewRunId, 'INVALID_EVALUATION')
  check(f.unitId === e.unitId && f.criterionId === e.criterionId && f.severity === e.severity,
    'ATTRIBUTION_MISMATCH')
  const { classification, proofRef, round, reviewedVersion } = e
  check(['unresolved', 'verified_fixed', 'flaky', 'unknown', 'blocked'].includes(classification), 'INVALID_EVALUATION')
  Object.assign(f, { classification, proofRef, round, reviewedVersion })
  f.proofs.push(proofRef)
  if (classification === 'unresolved') f.failures++
  f.consecutiveFailures = classification === 'unresolved' ? f.consecutiveFailures + 1 : 0
  const result = routing(s, f)
  check(result.decision.fromLevel === e.decision.fromLevel && result.decision.toLevel === e.decision.toLevel,
    'ROUTE_MISMATCH')
  f.route = result.route
  f.decision = result.decision
  a.result = classification
  s.seen.push(f.findingId)
}

function missingFindings(s) {
  return s.report.findingIds.filter(id => !s.seen.includes(id))
}

function stallStatus(s, limit, progress) {
  const batch = activeAttempts(s)
  const failed = batch.filter(a => a.result === 'unresolved').map(a => findTicket(s, a.findingId))
  const stalledRounds = !failed.length || progress || batch.some(a => a.result === 'verified_fixed')
    ? 0 : s.stalledRounds + 1
  // Closing a sibling is progress for the batch, but cannot erase repeated
  // failures on this ticket (C in round four of the six-round scenario).
  const stopped = !progress && (stalledRounds > limit || failed.some(f =>
    f.consecutiveFailures > limit || f.alternativePass === s.fixPass))
  const diagnosisIds = progress ? [] : failed.filter(f =>
    stalledRounds === limit || f.consecutiveFailures === limit).map(f => f.findingId)
  return { stalledRounds, stopped, diagnosisIds }
}

function triage(s, e) {
  check(!missingFindings(s).length, 'MISSING_FINDING')
  check(activeAttempts(s).every(a => a.result), 'PENDING_EVALUATION')
  const ids = blockers(s).map(f => f.findingId)
  check(sameIds(e.findingIds, ids), 'BLOCKING_FINDINGS')
  if (s.gaps.length) {
    const run = findRun(s, e.recheckRunId)
    check(run?.targeted && run.outcome === 'delivered' && run.round === s.round
      && sameIds(run.findingIds, s.gaps) && e.recheckProofRef, 'RECHECK_REQUIRED')
    reviewIdentity(s, run)
    run.rechecked = e.recheckProofRef
    s.gaps = []
  }
  if (!ids.length) {
    check(s.report.acceptanceReady && !s.finalFailed, 'INCOMPLETE_EVIDENCE')
    return
  }
  check(s.workerStarts + 1 + Number(s.settings.independentReviewer) <= s.settings.maxWorkerStarts, 'worker_start_limit')
  const { stalledRounds, diagnosisIds } = stallStatus(s, s.settings.maxStalledRounds, e.progressRef)
  s.stalledRounds = stalledRounds
  if (e.progressRef) {
    check(!s.progressRefs.includes(e.progressRef), 'PROGRESS_ALREADY_RECORDED')
    s.progressRefs.push(e.progressRef)
    for (const a of activeAttempts(s)) findTicket(s, a.findingId).consecutiveFailures = 0
  }
  if (diagnosisIds.length) {
    s.diagnoses.push({ round: s.round, findingIds: diagnosisIds, diagnosisRef: e.diagnosisRef, approachRef: e.approachRef })
    for (const id of diagnosisIds) {
      const f = findTicket(s, id)
      const route = findRun(s, tagged(s, id).runId).route
      const alternative = routing(s, { ...f, route }, e.diagnosisRef)
      check(alternative.decision.toLevel === f.decision.toLevel, 'ROUTE_MISMATCH')
      Object.assign(f, alternative, { alternativePass: s.fixPass + 1 })
    }
  }
  for (const id of ids) {
    const f = findTicket(s, id)
    check(f.route, f.decision.reason)
  }
  s.batch = ids
  s.fixPass++
  s.finalFailed = false
  s.finalProof = null
}

function review(s, e) {
  const run = findRun(s, e.reviewRunId)
  if (run) {
    check(run.phase === 'review' && run.round === s.round && run.outcome === 'delivered'
      && !run.closed && !run.rejected, 'UNVERIFIED_REPORT')
  }
  if (e.type === 'review_rejected') {
    if (run) run.rejected = e.reason
    if (e.reason === 'version_changed') {
      s.obsoleteVersion = s.version
      s.version = null
    } else {
      check(run || !s.settings.independentReviewer, 'REVIEWER_REQUIRED')
      s.reviewRetries++
    }
    return
  }
  if (s.settings.independentReviewer) check(run, 'REVIEWER_REQUIRED')
  if (run) {
    reviewIdentity(s, run)
    run.reportAccepted = true
  }
  const options = { requiredIds: s.criterionIds, version: s.version }
  validateCoverage(e.coverage, options)
  const { acceptanceReady } = assessCoverage(e.coverage, options)
  if (s.report) s.reports.push(s.report)
  s.report = { ...e, acceptanceReady }
  s.seen = []
}

function apply(s, e) {
  if (s.runs.some(pending)) {
    check(['run_linked', 'worker_reserved', 'worker_finished', 'budget_updated', 'paused',
      'run_closed', 'route_changed', 'fix_assigned'].includes(e.type), 'VERIFY_WORKER')
  }
  if (s.takeover || s.runs.some(uncertain)) {
    check(['worker_finished', 'budget_updated', 'paused', 'run_closed', 'closed'].includes(e.type),
      s.takeover ? 'TAKEOVER' : 'VERIFY_WORKER')
  }
  let resumedSettings = s.settings
  if (e.type === 'resumed' && e.settings) {
    for (const key of Object.keys(s.settings))
      if (key !== 'budget') check(equal(s.settings[key], e.settings[key]), 'SETTINGS_CHANGE_NOT_AUTHORIZED')
    check(Object.keys(e.settings).length === Object.keys(s.settings).length
      && Object.keys(e.settings).every(key => Object.hasOwn(s.settings, key)), 'SETTINGS_CHANGE_NOT_AUTHORIZED')
    const reconciled = applyResumeBudgetRestrictions(s.settings, e.settings, e.budgetAuthorization ?? false)
    check(reconciled.reductions.length === 0 && equal(reconciled.effective, e.settings),
      'BUDGET_CHANGE_NOT_AUTHORIZED')
    resumedSettings = e.settings
  }
  checkRestrictions(s, e, resumedSettings, e.at)
  const { schemaVersion, campaignRev, campaignId, eventId, commandId, at, type, ...body } = e
  switch (type) {
    case 'run_linked':
      linkRun(s, body)
      break
    case 'worker_reserved': return reserve(s, body)
    case 'worker_finished':
      finish(s, body)
      break
    case 'run_closed': return closeRun(s, body)
    case 'budget_updated': {
      if (!e.reservationId) s.charges.push(e.usage)
      else {
        const run = s.runs.find(r => r.reservationId === e.reservationId)
        check(run?.usage && !pending(run), 'RESERVATION_CONFLICT')
        check(run.usage.kind !== 'measured' || equal(run.usage, e.usage)
          || (['cost', 'tokens', 'currency'].every(key => run.usage[key] === null || run.usage[key] === e.usage)
            && e.usage.kind === 'measured'), 'USAGE_CONFLICT')
        run.usage = e.usage
      }
      break
    }
    case 'snapshot_sealed':
      check(s.state !== 'fixing' && !s.version && s.obsoleteVersion !== e.version, 'VERSION_MISMATCH')
      check(!s.runs.some(r => r.phase === 'development') ||
        s.runs.some(r => r.phase === 'development' && r.outcome === 'delivered'), 'NO_DELIVERY')
      s.version = e.version
      if (e.rootVersions) s.rootVersions = structuredClone(e.rootVersions)
      else delete s.rootVersions
      break
    case 'tests_completed':
      check(s.version, 'MISSING_SNAPSHOT')
      for (const run of s.runs) {
        if (run.phase === 'test' && run.round === s.round && run.outcome === 'delivered') run.tested = e.proofRef
      }
      s.testProof = e.proofRef
      s.round++
      s.reviewRetries = 0
      break
    case 'review_rejected':
    case 'review_submitted': return review(s, e)
    case 'finding_registered': return register(s, body)
    case 'finding_evaluated': return evaluate(s, body)
    case 'triaged': return triage(s, body)
    case 'fix_assigned': {
      const run = findRun(s, e.runId)
      check(run?.phase === 'fix' && !run.closed && !run.reservationId && run.fixPass === s.fixPass
        && run.findingIds.includes(e.findingId) && !tagged(s, e.findingId)
        && !s.attempts.some(a => a.fixAttemptId === e.fixAttemptId), 'INVALID_ASSIGNMENT')
      s.attempts.push(body)
      break
    }
    case 'fixes_completed':
      check(s.batch.every(id => tagged(s, id)?.delivered), 'NO_DELIVERY')
      if (s.batch.some(id => findTicket(s, id).classification === 'introduced'))
        check(e.regressionProofRef, 'REGRESSION_PROOF_REQUIRED')
      s.version = e.version
      if (e.rootVersions) s.rootVersions = structuredClone(e.rootVersions)
      else delete s.rootVersions
      s.testProof = null
      break
    case 'route_changed': {
      const f = findTicket(s, e.findingId)
      check(f && f.unitId === e.unitId && e.route && s.routes.some(route => equal(route, e.route))
        && e.decision.toLevel === e.route.level && e.decision.fromLevel === f.route?.level, 'ROUTE_MISMATCH')
      if (e.incidentId) {
        check(!s.incidents.includes(e.incidentId) && s.state === 'fixing' && tagged(s, f.findingId)
          && !tagged(s, f.findingId).delivered && f.promotedPass !== s.fixPass, 'INCIDENT_CONFLICT')
        const expected = routing(s, { ...f, classification: 'unresolved' })
        check(equal(expected.route, e.route), 'ROUTE_MISMATCH')
        s.incidents.push(e.incidentId)
        f.promotedPass = s.fixPass
      } else check(equal(f.route, e.route), 'ROUTE_MISMATCH')
      f.route = e.route
      break
    }
    case 'paused':
      s.resumeState = s.state
      s.reason = e.reason
      break
    case 'resumed': {
      if (e.settings) {
        s.settings = structuredClone(e.settings)
        if (s.baseline) {
          const originalMaxMinutes = s.baseline.budget.maxMinutes
          s.baseline = {
            ...s.baseline,
            budget: { ...structuredClone(e.settings.budget), maxMinutes: originalMaxMinutes }
          }
        }
      } else check(e.budgetAuthorization === undefined, 'BUDGET_CHANGE_NOT_AUTHORIZED')
      delete s.resumeState
      delete s.reason
      break
    }
    case 'final_checked':
      check(!s.finalProof && s.report?.acceptanceReady && s.testProof && !blockers(s).length,
        'INCOMPLETE_EVIDENCE')
      s.finalFailed = !e.passed
      if (e.passed) s.finalProof = e.proofRef
      break
    case 'closed':
      if (e.outcome === 'accepted') {
        check(s.finalProof && s.testProof && s.report?.reviewedVersion === s.version &&
          s.report.acceptanceReady && !blockers(s).length && !s.takeover, 'INCOMPLETE_EVIDENCE')
      }
      check(s.runs.every(r => r.closed), 'OPEN_RUNS')
      s.reason = e.reason
      break
    default: check(false, 'UNKNOWN_TYPE')
  }
  advanceSmartLinks(s, e)
}

function action(s) {
  const worker = s.runs.find(pending)
  if (worker) return { type: 'verify_worker', reservationId: worker.reservationId, runId: worker.runId }
  const pause = reason => ({ type: 'paused', reason })
  const stop = reason => {
    const run = s.runs.find(r => !r.closed)
    return run ? { type: 'run_closed', runId: run.runId } : { type: 'closed', outcome: 'incomplete', reason }
  }
  if (s.takeover) return stop('takeover')
  if (s.state === 'paused') return { type: 'resumed', resumeState: s.resumeState }
  if (!s.budget.allowed) return pause(s.budget.reason)
  if (s.reviewRetries > s.settings.maxReviewRetries) return pause('review_incomplete')
  const unreserved = s.runs.find(r => !r.reservationId && !r.closed && r.linkedState === s.state &&
    r.round === s.round && r.fixPass === s.fixPass)
  if (unreserved) {
    if (unreserved.phase === 'fix') {
      const findingId = unreserved.findingIds.find(id => !tagged(s, id))
      if (findingId) return { type: 'fix_assigned', findingId, runId: unreserved.runId }
    }
    return s.workerStarts >= s.settings.maxWorkerStarts ? stop('worker_start_limit')
      : { type: 'worker_reserved', runId: unreserved.runId }
  }
  switch (s.state) {
    case 'working': return { type: 'snapshot_sealed' }
    case 'testing':
      if (s.round >= s.settings.maxRounds) return stop('round_limit')
      return { type: s.version ? 'tests_completed' : 'snapshot_sealed' }
    case 'reviewing': {
      const run = s.runs.find(r => r.phase === 'review' && r.round === s.round &&
        !r.closed && !r.rejected && r.outcome === 'delivered')
      if (run) return { type: 'review_submitted', reviewRunId: run.runId }
      if (!s.settings.independentReviewer) return { type: 'review_submitted', reducedVerification: true }
      return s.workerStarts >= s.settings.maxWorkerStarts ? stop('worker_start_limit')
        : { type: 'run_linked', phase: 'review' }
    }
    case 'triage': {
      const attempt = activeAttempts(s).find(a => !a.result)
      if (attempt) return { type: 'finding_evaluated', findingId: attempt.findingId, fixAttemptId: attempt.fixAttemptId }
      const missing = missingFindings(s)
      if (missing.length) return { type: 'finding_registered', findingId: missing[0] }
      const tickets = blockers(s)
      if (tickets.length) {
        if (s.audit || !s.settings.autoFix) return pause(s.audit ? 'audit_read_only' : 'auto_fix_disabled')
        if (s.round >= s.settings.maxRounds) return stop('round_limit')
        if (s.fixPass >= s.settings.maxFixPasses) return stop('fix_pass_limit')
        if (tickets.some(f => f.attempts >= s.settings.maxFixAttemptsPerFinding)) return stop('finding_attempt_limit')
        if (s.workerStarts + 1 + Number(s.settings.independentReviewer) > s.settings.maxWorkerStarts) return stop('worker_start_limit')
        const { stopped, diagnosisIds } = stallStatus(s, s.settings.maxStalledRounds)
        if (stopped) return stop('persistent_stall')
        if (diagnosisIds.length)
          return { type: 'diagnosis', reason: 'architectural_diagnosis_required', findingIds: diagnosisIds }
        const blocked = tickets.find(f => !f.route)
        if (blocked) return pause(blocked.decision.reason)
      } else if (s.finalFailed || !s.report.acceptanceReady) return pause('INCOMPLETE_EVIDENCE')
      if (s.gaps.length && !s.runs.some(r => r.targeted && r.round === s.round && r.outcome === 'delivered')) {
        if (s.reviewRetries >= s.settings.maxReviewRetries) return pause('review_incomplete')
        return { type: 'run_linked', phase: 'review', findingIds: s.gaps }
      }
      return { type: 'triaged', findingIds: tickets.map(f => f.findingId) }
    }
    case 'fixing': {
      const id = s.batch.find(id => !tagged(s, id)?.delivered)
      return id ? { type: 'run_linked', phase: 'fix', findingIds: [id], route: findTicket(s, id).route }
        : { type: 'fixes_completed' }
    }
    case 'final_check': {
      if (!s.finalProof) return { type: 'final_checked' }
      const run = s.runs.find(r => !r.closed)
      return run ? { type: 'run_closed', runId: run.runId } : { type: 'closed', outcome: 'accepted' }
    }
  }
}

export function nextActions(snapshot) {
  return TERMINAL_STATES.includes(snapshot.state) ? [] : [structuredClone(action(snapshot))]
}

// Lotto di comandi con semantica tutto-o-niente, idempotenza per
// `batchCommandId` e rifiuto esplicito (REV_MISMATCH) su revisione obsoleta.
// La funzione è pura: applica l'intera sequenza in memoria a partire da
// `previous` e non scrive nulla. Il chiamante persiste solo in caso di `ok`.
// Riutilizzabile (P/cli.mjs in V3-09) anche per altre macchine a stati
// tramite `apply`, `revisionOf`, `stateOf`, `nextActionOf` e `commandDefaults`.
export function runEventBatch({
  previous = null,
  expectedRev,
  batchCommandId,
  commands,
  at = new Date().toISOString(),
  apply = reduceCampaign,
  commandDefaults = {},
  replayed = false,
  revisionOf = snapshot => snapshot?.campaignRev ?? snapshot?.rev ?? 0,
  stateOf = snapshot => snapshot?.state ?? snapshot?.action ?? null,
  nextActionOf = snapshot => (snapshot?.state ? nextActions(snapshot)[0] ?? null : null),
} = {}) {
  const currentRev = revisionOf(previous)
  if (replayed) {
    return { ok: true, replayed: true, applied: 0, campaignRev: currentRev,
      state: stateOf(previous), nextAction: nextActionOf(previous) }
  }
  const failure = (code, error, failedIndex = null) => ({ ok: false, error, code, failedIndex })
  if (!isId(batchCommandId)) return failure('INVALID_BATCH', 'batchCommandId non valido')
  if (!Array.isArray(commands) || commands.length === 0) {
    return failure('INVALID_BATCH', 'commands vuoto o non valido')
  }
  if (!Number.isSafeInteger(expectedRev) || expectedRev !== currentRev) {
    return { ok: false, error: 'REV_MISMATCH', code: 'REV_MISMATCH', failedIndex: null,
      expectedRev, campaignRev: currentRev }
  }
  let s = previous
  const events = []
  const snapshots = []
  for (const [index, command] of commands.entries()) {
    if (!(command !== null && typeof command === 'object' && !Array.isArray(command)
        && isId(command.commandId))) {
      return failure('INVALID_BATCH', 'Comando non valido', index)
    }
    if (commands.slice(0, index).some(row => row?.commandId === command.commandId)) {
      return failure('INVALID_BATCH', 'commandId duplicato nel lotto', index)
    }
    if (command.expectedRev !== undefined && command.expectedRev !== currentRev + index) {
      return failure('INVALID_BATCH', 'expectedRev non coerente', index)
    }
    try {
      const result = apply(s, { ...commandDefaults, ...command, expectedRev: currentRev + index }, at, index)
      check(result && Array.isArray(result.events) && result.events.length > 0 && result.snapshot,
        'INVALID_BATCH')
      events.push(...result.events.map(event => structuredClone(event)))
      snapshots.push(result.snapshot)
      s = result.snapshot
    } catch (error) {
      return failure(error?.code ?? 'INVALID_COMMAND', error?.message ?? String(error), index)
    }
  }
  return { ok: true, replayed: false, applied: events.length, campaignRev: revisionOf(s),
    state: stateOf(s), nextAction: nextActionOf(s), snapshot: s, events, snapshots }
}

export function reduceCampaign(previous, command, at) {
  const before = previous ?? { campaignId: command?.campaignId, state: 'draft', campaignRev: 0, round: 0, fixPass: 0 }
  const event = toEvent(command, before, at)
  const state = nextState(before, event)
  const s = structuredClone(before)
  if (event.type === 'campaign_started') {
    check(event.settings.enabled, 'review_loop_disabled')
    const { type, commandId, eventId, ...start } = structuredClone(event)
    Object.assign(s, { routes: [], sensitive: false, ...start, startedAt: at, workerStarts: 0, reviewRetries: 0,
      stalledRounds: 0, findings: [], attempts: [], incidents: [], charges: [], runs: [], reports: [],
      gaps: [], lateRounds: [], diagnoses: [], progressRefs: [], version: null, reducedVerification: !start.settings.independentReviewer })
  } else {
    check(Date.parse(at) >= Date.parse(s.at), 'INVALID_TIMESTAMP')
    apply(s, structuredClone(event))
  }
  Object.assign(s, { state, campaignRev: event.campaignRev, at })
  s.budget = budget(s, s.settings, at)
  return { events: [event], snapshot: s, actions: nextActions(s) }
}
