// Collaudo generativo ARL-15: genera scenari riproducibili, un oracle
// indipendente dal riduttore (calcola decisioni, esiti, tentativi e costi dalle
// sole regole documentate) e pilota il runtime reale tramite nextActions.
import { reducerSandbox } from './review-loop-harness.mjs'

export function mulberry32(seed) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6D2B79F5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

const pick = (random, values) => values[Math.floor(random() * values.length)]

export function generateRuntimeScenario(seed, index) {
  const random = mulberry32((seed * 0x9E3779B1 + (index + 1) * 0x85EBCA6B) >>> 0)
  const mode = index % 3 === 0 ? 'fixed' : 'adaptive'
  const maxRounds = pick(random, [2, 3, 4, 5])
  const maxFixPasses = Math.min(maxRounds - 1, pick(random, [1, 2, 3, 4]))
  const maxFixAttemptsPerFinding = pick(random, [1, 2, 3, 4])
  const provider = pick(random, ['prov-alpha', 'prov-beta'])
  const model = pick(random, ['mod-one', 'mod-two'])
  const baseEffort = pick(random, ['low', 'medium', 'high'])
  const baseLevel = pick(random, [2, 3])
  let routes
  if (mode === 'fixed') {
    routes = [{ provider, model, effort: baseEffort, level: baseLevel }]
  } else if (baseLevel === 2) {
    routes = [
      { provider, model, effort: 'low', level: 2 },
      { provider, model, effort: 'medium', level: 4 },
      { provider, model, effort: 'high', level: 5 }
    ]
  } else {
    routes = [
      { provider, model, effort: 'low', level: 3 },
      { provider, model, effort: 'medium', level: 5 },
      { provider, model, effort: 'high', level: 5 }
    ]
  }
  const count = 1 + Math.floor(random() * 3)
  const findings = []
  for (let i = 0; i < count; i++) {
    const severity = pick(random, ['P1', 'P2', 'P2', 'P3'])
    const firstRound = i > 0 && maxRounds >= 3 && index % 4 !== 3 && random() < 0.35 ? 2 : 1
    const plan = severity === 'P3' ? [] : pick(random, [
      ['fixed'],
      ['failed', 'fixed'],
      ['failed', 'fixed'],
      ['failed', 'failed', 'fixed'],
      ['failed', 'failed', 'failed'],
      ['failed', 'failed', 'failed', 'failed']
    ])
    findings.push({ id: 'F' + (i + 1), severity, firstRound, plan })
  }
  if (!findings.some(item => item.severity !== 'P3')) {
    findings[0].severity = 'P1'
    findings[0].plan = pick(random, [['fixed'], ['failed', 'fixed']])
  }
  const usages = []
  for (let i = 0; i < 64; i++) {
    const currency = random() < 0.5 ? 'EUR' : 'USD'
    const tokens = 40 + Math.floor(random() * 18) * 20
    const cents = tokens * (currency === 'EUR' ? 1 : 2)
    usages.push({ kind: 'measured', tokens, cost: cents / 100, currency })
  }
  return {
    seed, index, mode, maxRounds, maxFixPasses, maxFixAttemptsPerFinding,
    routes, findings, usages,
    unavailableReview: index % 7 === 0,
    settings: {
      mode, maxRounds, maxFixPasses, maxFixAttemptsPerFinding,
      maxStalledRounds: 10, maxReviewRetries: 1, maxWorkerStarts: 60,
      autoFix: true, independentReviewer: true, freshReviewerContext: true,
      blockingSeverities: ['P0', 'P1', 'P2'],
      budget: {
        maxTokens: pick(random, [16000, 32000, 64000]),
        maxCost: null, currency: null, maxMinutes: 120, onUnknown: 'warn'
      }
    }
  }
}

/**
 * Oracle indipendente: deriva l'esito atteso e la sequenza di decisioni
 * dalle sole regole documentate (limiti, scala di rotte, classificazioni).
 */
export function predictScenario(scenario) {
  const { mode, maxRounds, maxFixPasses, maxFixAttemptsPerFinding, routes, findings } = scenario
  const byId = new Map(findings.map(f => [f.id, f]))
  const state = new Map(findings.map(f => [f.id, {
    attempts: 0, failures: 0, planIdx: 0, routeIdx: 0,
    discovered: false, status: 'open', routeExhausted: false
  }]))
  const evaluations = []
  const assignments = []
  const order = []
  const reports = []
  const discoveredRound = new Map()
  let round = 1
  let fixPass = 0
  let outcome = null
  let reason = null
  let pending = []
  while (outcome === null) {
    const fresh = findings.filter(f => f.firstRound === round).map(f => f.id)
    for (const id of fresh) {
      state.get(id).discovered = true
      discoveredRound.set(id, round)
      order.push(id)
    }
    const unresolvedPending = []
    for (const id of pending) {
      const ticket = byId.get(id)
      const s = state.get(id)
      const planned = ticket.plan[s.planIdx] ?? ticket.plan.at(-1) ?? 'failed'
      s.planIdx++
      const classification = planned === 'fixed' ? 'verified_fixed' : 'unresolved'
      const fromLevel = routes[s.routeIdx].level
      let toLevel = fromLevel
      let decisionReason
      if (classification === 'verified_fixed') {
        s.status = 'verified'
        decisionReason = 'verified'
      } else {
        s.failures++
        unresolvedPending.push(id)
        if (round >= maxRounds) {
          decisionReason = 'round_limit'
        } else if (fixPass >= maxFixPasses) {
          decisionReason = 'fix_pass_limit'
        } else if (s.attempts >= maxFixAttemptsPerFinding) {
          decisionReason = 'finding_attempt_limit'
        } else if (mode === 'fixed') {
          decisionReason = 'fixed_mode'
        } else if (s.routeIdx + 1 < routes.length) {
          s.routeIdx++
          toLevel = routes[s.routeIdx].level
          decisionReason = 'unresolved_same_finding'
        } else {
          s.routeExhausted = true
          decisionReason = 'routes_exhausted'
        }
      }
      evaluations.push({
        findingId: id, round, classification,
        decision: { reason: decisionReason, fromLevel, toLevel }
      })
    }
    const reportFindingIds = [...unresolvedPending, ...fresh]
    const coverageFailed = reportFindingIds.some(id => byId.get(id).severity !== 'P3')
    const coverage = [{
      cellId: 'AC', status: coverageFailed ? 'fail' : 'pass', proofRef: 'proof-r' + round
    }]
    reports.push({ round, findingIds: reportFindingIds, coverage })
    const tickets = order.filter(id => byId.get(id).severity !== 'P3'
      && state.get(id).status === 'open' && state.get(id).discovered)
    if (tickets.length === 0) {
      outcome = 'accepted'
      reason = 'verified'
      break
    }
    if (round >= maxRounds) { outcome = 'incomplete'; reason = 'round_limit'; break }
    if (fixPass >= maxFixPasses) { outcome = 'incomplete'; reason = 'fix_pass_limit'; break }
    if (tickets.some(id => state.get(id).attempts >= maxFixAttemptsPerFinding)) {
      outcome = 'incomplete'; reason = 'finding_attempt_limit'; break
    }
    if (tickets.some(id => state.get(id).routeExhausted)) {
      outcome = 'paused'; reason = 'routes_exhausted'; break
    }
    fixPass++
    pending = []
    for (const id of tickets) {
      const s = state.get(id)
      s.attempts++
      const route = routes[s.routeIdx]
      assignments.push({
        round, fixPass, findingId: id, level: route.level, effort: route.effort,
        attemptId: id + '-A' + fixPass, beforeVersion: 'v' + round
      })
      pending.push(id)
    }
    round++
  }
  const reviewRuns = round + (scenario.unavailableReview ? 1 : 0)
  const workerStarts = reviewRuns + assignments.length
  const usage = scenario.usages.slice(0, workerStarts)
  const ledger = {}
  for (const row of usage) {
    ledger[row.currency] ??= { tokens: 0, cents: 0, runs: 0 }
    ledger[row.currency].tokens += row.tokens
    ledger[row.currency].cents += Math.round(row.cost * 100)
    ledger[row.currency].runs++
  }
  const promotions = evaluations.filter(e => e.decision.toLevel > e.decision.fromLevel)
    .map(e => ({ findingId: e.findingId, round: e.round, ...e.decision }))
  return {
    outcome, reason, roundsUsed: round, fixPassesUsed: fixPass,
    reviewRuns, workerStarts, assignments, evaluations, promotions, usage, ledger,
    reports,
    findings: findings.map(f => {
      const s = state.get(f.id)
      const last = [...evaluations].reverse().find(e => e.findingId === f.id)
      const discovered = s.discovered
      return {
        findingId: f.id, severity: f.severity, discovered,
        discoveredRound: discoveredRound.get(f.id) ?? null,
        attempts: s.attempts, failures: s.failures,
        classification: !discovered ? null : last?.classification
          ?? (discoveredRound.get(f.id) === 1 ? 'first_seen' : 'new_evidence')
      }
    })
  }
}

/**
 * Pilota il riduttore reale fino allo stato terminale o alla pausa prevista,
 * rispondendo alle azioni con il solo falso host sintetico.
 */
export function runScenario(scenario) {
  const oracle = predictScenario(scenario)
  const h = reducerSandbox(null, { settings: scenario.settings, routes: scenario.routes, hosts: 80 })
  let usageIndex = 0
  let substituted = false
  const expectedEvaluations = oracle.evaluations
  let expectedEvaluationIndex = 0
  const reviewRunIds = new Map()
  let guard = 0
  while (guard++ < 400) {
    const action = h.next
    if (!action) break
    const s = h.s
    if (action.type === 'snapshot_sealed') {
      h.send('snapshot_sealed', { version: 'v' + (s.round + 1) })
    } else if (action.type === 'tests_completed') {
      h.send('tests_completed', { version: s.version, round: s.round + 1, proofRef: 'tests-r' + (s.round + 1) })
    } else if (action.type === 'run_linked' && action.phase === 'review') {
      const runId = 'review-' + scenario.seed + '-' + scenario.index + '-' + s.round + '-' + guard
      reviewRunIds.set(s.round, runId)
      h.send('run_linked', {
        runId, unitId: 'U1', phase: 'review', round: s.round, fixPass: s.fixPass, findingIds: []
      })
    } else if (action.type === 'run_linked' && action.phase === 'fix') {
      const findingId = action.findingIds[0]
      const runId = 'fix-' + scenario.seed + '-' + scenario.index + '-' + s.fixPass + '-' + findingId
      h.send('run_linked', {
        runId, unitId: 'U1', phase: 'fix', round: s.round, fixPass: s.fixPass,
        findingIds: [findingId], route: action.route
      })
    } else if (action.type === 'fix_assigned') {
      h.send('fix_assigned', {
        findingId: action.findingId, runId: action.runId, fixPass: s.fixPass,
        fixAttemptId: action.findingId + '-A' + s.fixPass, beforeVersion: s.version
      })
    } else if (action.type === 'worker_reserved') {
      const run = s.runs.find(r => r.runId === action.runId)
      const usage = scenario.usages[usageIndex++]
      const reservation = {
        runId: run.runId, unitId: run.unitId, phase: run.phase, round: run.round,
        fixPass: run.fixPass, findingIds: run.findingIds, reservationId: 'res-' + run.runId,
        estimate: usage
      }
      if (['development', 'fix'].includes(run.phase)) reservation.verificationEstimate = usage
      h.send('worker_reserved', reservation)
      const unavailable = run.phase === 'review' && scenario.unavailableReview && !substituted
      if (unavailable) substituted = true
      h.send('worker_finished', {
        runId: run.runId, reservationId: reservation.reservationId, usage,
        outcome: unavailable ? 'unavailable' : 'delivered', workerThread: 'wt-' + run.runId
      })
      if (unavailable) h.send('run_closed', { runId: run.runId, outcome: 'unavailable', findingIds: [] })
    } else if (action.type === 'review_submitted') {
      const round = s.round
      const report = oracle.reports[round - 1]
      h.send('review_submitted', {
        reviewedVersion: s.version, reviewRunId: action.reviewRunId, round,
        findingIds: report.findingIds, coverage: report.coverage
      })
      h.send('run_closed', { runId: action.reviewRunId, outcome: 'verified', findingIds: [] })
    } else if (action.type === 'finding_evaluated') {
      const expected = expectedEvaluations[expectedEvaluationIndex++]
      const attempt = s.attempts.find(a => a.fixAttemptId === action.fixAttemptId)
      const ticket = s.findings.find(f => f.findingId === action.findingId)
      h.send('finding_evaluated', {
        findingId: action.findingId, unitId: ticket.unitId, criterionId: ticket.criterionId,
        severity: ticket.severity, round: s.round, reviewedVersion: s.version,
        classification: expected.classification, proofRef: 'eval-' + action.findingId + '-' + s.round,
        fixPass: s.fixPass, fixAttemptId: action.fixAttemptId, sourceRunId: attempt.runId,
        reviewRunId: reviewRunIds.get(s.round), beforeVersion: attempt.beforeVersion,
        decision: expected.decision
      })
      h.send('run_closed', {
        runId: attempt.runId,
        outcome: expected.classification === 'unresolved' ? 'review_rejected' : 'verified',
        findingIds: expected.classification === 'unresolved' ? [action.findingId] : []
      })
    } else if (action.type === 'finding_registered') {
      const scenarioFinding = scenario.findings.find(f => f.id === action.findingId)
      const round = s.round
      const base = {
        findingId: scenarioFinding.id, unitId: 'U1', criterionId: 'AC', round,
        reviewedVersion: s.version, severity: scenarioFinding.severity,
        classification: round === 1 ? 'first_seen' : 'new_evidence',
        proofRef: 'proof-' + scenarioFinding.id
      }
      if (round > 1) Object.assign(base, {
        firstSeenVersion: 'v' + round, detectableVersion: 'v' + round,
        cellId: 'AC', lateReason: 'new-fixture'
      })
      h.send('finding_registered', base)
    } else if (action.type === 'triaged') {
      h.send('triaged', { reviewedVersion: s.version, findingIds: action.findingIds })
    } else if (action.type === 'fixes_completed') {
      h.send('fixes_completed', {
        beforeVersion: s.version, version: 'v' + (s.round + 1),
        proofRef: 'fix-r' + s.round, regressionProofRef: 'regression-r' + s.round
      })
    } else if (action.type === 'final_checked') {
      h.send('final_checked', { reviewedVersion: s.version, passed: true, proofRef: 'final-' + s.version })
    } else if (action.type === 'closed') {
      h.send('closed', {
        ...(s.version ? { reviewedVersion: s.version } : {}),
        outcome: action.outcome, reason: action.reason ?? (action.outcome === 'accepted' ? 'verified' : 'stopped')
      })
    } else if (action.type === 'paused') {
      h.send('paused', { reason: action.reason })
      break
    } else if (action.type === 'run_closed') {
      const run = s.runs.find(r => r.runId === action.runId)
      throw new Error('azione run_closed non prevista nello scenario: ' + run?.phase)
    } else {
      throw new Error('azione non gestita: ' + action.type)
    }
  }
  if (guard >= 400) throw new Error('loop senza uscita nello scenario')
  return { harness: h, oracle, evaluationsUsed: expectedEvaluationIndex }
}
