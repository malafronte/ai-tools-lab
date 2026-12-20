import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { checkBudget } from './plugins/codex-orchestrator/review/budget.mjs'
import {
  decideRoute,
  explainRouteDecision
} from './plugins/codex-orchestrator/review/policy.mjs'

const fixture = name => JSON.parse(readFileSync(
  new URL(`./fixtures/review-loop/scenarios/${name}.json`, import.meta.url),
  'utf8'
))
const scenarioCase = (name, id) => {
  const found = fixture(name).cases.find(item => item.id === id)
  assert(found, `missing fixture case ${name}/${id}`)
  return found
}

const scaleRoutes = Object.freeze([
  { provider: 'prov-a', model: 'model-base', effort: 'medium', level: 3 },
  { provider: 'prov-a', model: 'model-recovery', effort: 'high', level: 5 },
  { provider: 'prov-top', model: 'model-top', effort: 'medium', level: 6 },
  { provider: 'prov-top', model: 'model-top', effort: 'xhigh', level: 7 }
])

const baseSetting = (overrides = {}) => ({
  enabled: true,
  mode: 'adaptive',
  maxRounds: 8,
  maxFixPasses: 7,
  maxFixAttemptsPerFinding: 5,
  maxStalledRounds: 2,
  maxReviewRetries: 1,
  maxWorkerStarts: 40,
  independentReviewer: true,
  freshReviewerContext: true,
  requireRegressionTests: true,
  requireFinalVerification: true,
  autoFix: true,
  blockingSeverities: ['P0', 'P1', 'P2'],
  budget: {
    maxTokens: 300000,
    maxCost: null,
    currency: null,
    maxMinutes: 120,
    onUnknown: 'warn'
  },
  ...overrides
})

const finding = (classification, extra = {}) => ({
  findingId: 'F1',
  unitId: 'unit1',
  criterionId: 'AC1',
  round: 1,
  reviewedVersion: 'v1',
  severity: 'P1',
  classification,
  proofRef: 'proof1',
  ...extra
})

const expectCode = (fn, code) => assert.throws(fn, error => {
  assert.equal(error.code, code)
  return true
})

test('ARL-07 – R1-R6 promuove soltanto A e C e lascia invariati B, D ed E', () => {
  const oracle = scenarioCase('six-round-adaptive', 'six-rounds.oracle')
  const { settings, scale, rounds } = oracle.input
  const expected = oracle.expected
  const routes = scaleRoutes.filter(route => scale.authorizedLevels.includes(route.level))
  const previousLevel = new Map()
  const failures = new Map()
  const attempts = new Map()
  const lastRoute = new Map()
  const paths = new Map()
  const observedExercises = {}

  for (const round of rounds) {
    for (const observation of round.observations) {
      if (observation.classification === 'unresolved') {
        failures.set(observation.findingId, (failures.get(observation.findingId) ?? 0) + 1)
      } else if (observation.classification === 'verified_fixed') {
        failures.set(observation.findingId, 0)
      }
    }
    for (const assignment of round.fixPass?.assignments ?? []) {
      const observation = round.observations.find(item => item.findingId === assignment.findingId)
      const id = assignment.findingId
      const context = {
        round: round.round,
        fixPass: round.fixPass.pass - 1,
        baseLevel: scale.base,
        previousLevel: previousLevel.get(id) ?? scale.base,
        attemptsForFinding: attempts.get(id) ?? 0,
        consecutiveStalledRounds: observation.classification === 'unresolved'
          ? failures.get(id)
          : 0,
        currentRoute: lastRoute.get(id)
      }
      if (round.diagnosis?.findingId === id) context.diagnosis = round.diagnosis
      if (assignment.reason === 'demonstrated_difficulty_after_diagnosis') {
        context.demonstratedDifficulty = true
      }
      if (assignment.differentApproach) context.differentApproach = true
      const input = {
        finding: finding(observation.classification, {
          findingId: id,
          round: round.round,
          severity: observation.severity,
          proofRef: observation.proofRef,
          reviewedVersion: round.version
        }),
        routes,
        settings,
        context
      }
      const before = structuredClone(input)
      const result = decideRoute(input)
      assert.deepEqual(input, before)
      assert.deepEqual(result.decision, {
        reason: assignment.reason,
        fromLevel: assignment.fromLevel,
        toLevel: assignment.toLevel
      }, `${id} al round ${round.round}`)
      assert.equal(result.route.level, assignment.toLevel)
      assert.equal(result.route.provider, routes.find(route => route.level === assignment.toLevel).provider)
      previousLevel.set(id, assignment.toLevel)
      lastRoute.set(id, result.route)
      attempts.set(id, (attempts.get(id) ?? 0) + 1)
      observedExercises[id] = (observedExercises[id] ?? 0) + 1
      if (assignment.toLevel > assignment.fromLevel) {
        const path = paths.get(id) ?? [assignment.fromLevel]
        path.push(assignment.toLevel)
        paths.set(id, path)
      }
    }
  }

  assert.deepEqual(observedExercises, expected.interventionsByFinding)
  assert.deepEqual([...paths.keys()].sort(), [...expected.promotedFindings].sort())
  assert.deepEqual(Object.fromEntries(paths), expected.promotionPaths)
  assert.deepEqual(Object.fromEntries(previousLevel), {
    A: 5, B: 3, C: 6, D: 3, E: 3
  })
  assert.equal([...attempts.values()].reduce((sum, value) => sum + value, 0),
    expected.totalFixInterventions)

  // Un round avanzato non autorizza di per sé L6/L7.
  const roundSix = decideRoute({
    finding: finding('unresolved', { findingId: 'C', round: 6, proofRef: 'repro-C-r6' }),
    routes,
    settings,
    context: {
      round: 6,
      fixPass: 5,
      previousLevel: 5,
      attemptsForFinding: 3,
      currentRoute: routes.find(route => route.level === 5)
    }
  })
  assert.equal(roundSix.route, null)
  assert.deepEqual(roundSix.decision, {
    reason: 'promotion_not_authorized',
    fromLevel: 5,
    toLevel: 5
  })
})

test('ARL-07 – T09 isola i finding: A sale, B è chiuso, C non eredita la penalità di A', () => {
  const item = scenarioCase('review-quality', 'T09.route-isolation')
  const { baseLevel, nextAllowedLevels, findings } = item.input
  const routes = scaleRoutes.filter(route => nextAllowedLevels.includes(route.level))
  const decisions = {}
  for (const entry of findings) {
    if (entry.status === 'verified_fixed') {
      decisions[entry.findingId] = decideRoute({
        finding: finding('verified_fixed', { findingId: entry.findingId }),
        routes,
        settings: baseSetting(),
        context: {}
      })
      continue
    }
    const context = {
      round: item.input.round,
      baseLevel,
      previousLevel: entry.previousLevel,
      attemptsForFinding: entry.status === 'unresolved' ? 1 : 0,
      consecutiveStalledRounds: entry.status === 'unresolved' ? 1 : 0
    }
    // C arriva mentre l'unità ha già una rotta più alta per A: deve comunque
    // partire dalla base del proprio ticket.
    if (entry.findingId === 'C') {
      context.previousLevel = 5
      context.currentRoute = routes.find(route => route.level === 5)
    }
    decisions[entry.findingId] = decideRoute({
      finding: finding(entry.status, {
        findingId: entry.findingId,
        proofRef: entry.findingId === 'C' ? 'repro-C' : 'repro-A'
      }),
      routes,
      settings: baseSetting(),
      context
    })
  }

  assert.deepEqual(decisions.A.decision, {
    reason: item.expected.A.reason,
    fromLevel: baseLevel,
    toLevel: item.expected.A.nextLevel
  })
  assert.equal(decisions.A.route.level, item.expected.A.nextLevel)
  assert.equal(decisions.B.route, null)
  assert.equal(decisions.B.decision.reason, 'verified')
  assert.equal(decisions.C.route.level, item.expected.C.nextLevel)
  assert.equal(decisions.C.route.provider, 'prov-a')
  assert.equal(decisions.C.route.model, 'model-base')
  assert.equal(decisions.C.decision.fromLevel, 3)
  assert.equal(decisions.C.decision.toLevel, 3)
  assert.equal(decisions.C.decision.reason, 'never_fixed_base')
  assert.equal(decisions.C.decision.toLevel, decisions.A.decision.fromLevel)
})

test('ARL-07 – T15 quattro ticket nuovi restano alla base senza promozioni per round', () => {
  const item = scenarioCase('review-quality', 'T15.new-tickets-no-round-promotion')
  const levels = {}
  const attempts = {}
  const promotions = []
  for (const round of item.input.rounds) {
    const result = decideRoute({
      finding: finding('first_seen', {
        findingId: round.findingId,
        round: round.round,
        proofRef: `proof-${round.findingId}`
      }),
      routes: scaleRoutes,
      settings: baseSetting(),
      context: { round: round.round, baseLevel: item.input.baseLevel }
    })
    levels[round.findingId] = result.route.level
    attempts[round.findingId] = 1
    if (result.decision.toLevel > result.decision.fromLevel) promotions.push(round.findingId)
  }
  assert.deepEqual(levels, item.expected.levels)
  assert.deepEqual(attempts, item.expected.attemptsByFinding)
  assert.deepEqual(promotions, item.expected.promotions)
})

test('ARL-07 – T14 diagnosi a soglia, una sola alternativa e stop allo stallo successivo', () => {
  const item = scenarioCase('governance-and-recovery', 'T14.stall-diagnosis')
  const { settings } = item.input
  const routes = scaleRoutes
  const first = decideRoute({
    finding: finding('first_seen', { findingId: 'X', proofRef: 'repro-X' }),
    routes, settings,
    context: { round: 1, baseLevel: 3 }
  })
  assert.equal(first.route.level, 3)

  const escalated = decideRoute({
    finding: finding('unresolved', { findingId: 'X', proofRef: 'repro-X' }),
    routes, settings,
    context: { round: 2, previousLevel: 3, attemptsForFinding: 1, consecutiveStalledRounds: 1 }
  })
  assert.equal(escalated.route.level, 5)
  assert.equal(escalated.decision.reason, 'unresolved_same_finding')

  const needsDiagnosis = decideRoute({
    finding: finding('unresolved', { findingId: 'X', proofRef: 'repro-X' }),
    routes, settings,
    context: { round: 3, previousLevel: 5, attemptsForFinding: 2, consecutiveStalledRounds: 2 }
  })
  assert.equal(needsDiagnosis.route, null)
  assert.equal(needsDiagnosis.decision.reason, 'architectural_diagnosis_required')

  const alternative = decideRoute({
    finding: finding('unresolved', { findingId: 'X', proofRef: 'repro-X' }),
    routes, settings,
    context: {
      round: 3, previousLevel: 5, attemptsForFinding: 2, consecutiveStalledRounds: 2,
      diagnosis: { findingId: 'X', kind: 'architectural', proofRef: 'diagnosis-X' }
    }
  })
  assert.equal(alternative.route.level, 5)
  assert.equal(alternative.decision.reason, 'architectural_alternative')
  assert.equal(alternative.decision.toLevel, alternative.decision.fromLevel)

  const stop = decideRoute({
    finding: finding('unresolved', { findingId: 'X', proofRef: 'repro-X' }),
    routes, settings,
    context: {
      round: 4, previousLevel: 5, attemptsForFinding: 3, consecutiveStalledRounds: 3,
      diagnosis: { findingId: 'X', kind: 'architectural', proofRef: 'diagnosis-X' },
      alternativeAttemptUsed: true
    }
  })
  assert.equal(stop.route, null)
  assert.equal(stop.decision.reason, 'stalled_stop')
  assert.equal(stop.decision.toLevel, stop.decision.fromLevel)
})

test('ARL-07 – T19 indisponibilità, rotte esaurite e L6/L7 senza autorizzazione', () => {
  const item = scenarioCase('config-and-scope', 'T19.route-unavailable')
  const settings = baseSetting()

  const missing = item.input.attempts.find(attempt => attempt.id === 'missing-base')
  const missingResult = decideRoute({
    finding: finding('first_seen', { proofRef: 'repro-missing' }),
    routes: missing.available,
    settings,
    context: {
      round: missing.round,
      baseLevel: missing.baseLevel,
      baseRoute: { provider: 'prov-a', model: 'model-missing', effort: 'medium', level: 3 }
    }
  })
  assert.equal(missingResult.route.level, 3)
  assert.equal(missingResult.route.model, 'model-a')
  assert.equal(missingResult.decision.fromLevel, 3)
  assert.equal(missingResult.decision.toLevel, 3)
  assert.equal(missingResult.decision.reason, 'same_level_alternative')

  const exhausted = item.input.attempts.find(attempt => attempt.id === 'exhausted')
  const exhaustedResult = decideRoute({
    finding: finding('first_seen', { proofRef: 'repro-exhausted' }),
    routes: exhausted.available,
    settings,
    context: { round: exhausted.round, baseLevel: exhausted.baseLevel }
  })
  assert.equal(exhaustedResult.route, null)
  assert.equal(exhaustedResult.decision.reason, 'routes_exhausted')

  for (const id of ['l6-round-one', 'l7-round-one']) {
    const attempt = item.input.attempts.find(entry => entry.id === id)
    const result = decideRoute({
      finding: finding('first_seen', { proofRef: `proof-${id}` }),
      routes: scaleRoutes,
      settings,
      context: {
        round: attempt.round,
        baseLevel: attempt.baseLevel,
        requestedLevel: attempt.requestedLevel,
        demonstratedDifficulty: attempt.demonstratedDifficulty,
        explicitRequest: attempt.explicitRequest
      }
    })
    assert.equal(result.route, null)
    assert.equal(result.decision.reason, 'promotion_not_authorized')
    assert.equal(result.decision.toLevel, attempt.baseLevel)
    assert.equal(result.decision.fromLevel, attempt.baseLevel)
  }

  // Anche una rotta L6 nella lista autorizzata resta esclusa senza evidenza.
  const highOnly = decideRoute({
    finding: finding('first_seen', { proofRef: 'proof-high' }),
    routes: scaleRoutes.filter(route => route.level >= 6),
    settings,
    context: { round: 1, baseLevel: 3 }
  })
  assert.equal(highOnly.route, null)
  assert.equal(highOnly.decision.reason, 'promotion_not_authorized')

  const requestedHigh = decideRoute({
    finding: finding('first_seen', { proofRef: 'proof-explicit' }),
    routes: scaleRoutes,
    settings,
    context: { round: 1, baseLevel: 3, requestedLevel: 6, explicitRequest: true }
  })
  assert.equal(requestedHigh.route.level, 6)
  assert.equal(requestedHigh.decision.reason, 'explicit_request')

  const failedAtCeiling = decideRoute({
    finding: finding('unresolved', { proofRef: 'proof-ceiling' }),
    routes: scaleRoutes,
    settings,
    context: {
      round: 2, previousLevel: 5, attemptsForFinding: 1, consecutiveStalledRounds: 1
    }
  })
  assert.equal(failedAtCeiling.route, null)
  assert.equal(failedAtCeiling.decision.reason, 'promotion_not_authorized')
})

test('ARL-07 – T20 profilo fisso conserva ruolo ed effort e non promuove', () => {
  const item = scenarioCase('config-and-scope', 'T20.profile-modes')
  const fixed = item.input.modes.find(mode => mode.id === 'fixed')
  const exactRoute = { provider: 'external', model: 'fix-model', effort: 'medium', level: 3 }
  const routes = [
    exactRoute,
    { provider: 'external', model: 'stronger-model', effort: 'high', level: 5 }
  ]
  const result = decideRoute({
    finding: finding('unresolved', { proofRef: 'proof-fixed' }),
    routes,
    settings: baseSetting({ mode: 'fixed' }),
    context: {
      round: 2, baseLevel: 3, previousLevel: 3, baseRoute: exactRoute,
      currentRoute: exactRoute, attemptsForFinding: 1
    }
  })
  assert.equal(result.route.provider, 'external')
  assert.equal(result.route.model, fixed.roles.fix.split('/')[1])
  assert.equal(result.route.effort, 'medium')
  assert.equal(result.decision.fromLevel, 3)
  assert.equal(result.decision.toLevel, 3)
  assert.equal(result.decision.reason, 'fixed_mode')

  const unavailable = decideRoute({
    finding: finding('unresolved', { proofRef: 'proof-fixed' }),
    routes: routes.slice(1),
    settings: baseSetting({ mode: 'fixed' }),
    context: {
      round: 2, baseLevel: 3, previousLevel: 3, baseRoute: exactRoute,
      currentRoute: exactRoute, attemptsForFinding: 1
    }
  })
  assert.equal(unavailable.route, null)
  assert.equal(unavailable.decision.reason, 'routes_exhausted')
})

test('ARL-07 – profilo fisso non autorizza L6/L7 al primo avvio senza richiesta esplicita', () => {
  const settings = baseSetting({ mode: 'fixed' })
  const ceiling = { provider: 'external', model: 'model-ceiling', effort: 'high', level: 5 }
  const allowedCeiling = decideRoute({
    finding: finding('first_seen', { proofRef: 'proof-fixed-l5' }),
    routes: [ceiling],
    settings,
    context: { round: 1, baseLevel: 3 }
  })
  assert.deepEqual(allowedCeiling.route, ceiling)
  assert.equal(allowedCeiling.decision.reason, 'fixed_mode')

  for (const level of [6, 7]) {
    const highRoute = { provider: 'external', model: `model-l${level}`, effort: 'xhigh', level }
    for (const context of [
      { round: 1, baseLevel: 3 },
      { round: 1, baseLevel: 3, baseRoute: highRoute }
    ]) {
      const denied = decideRoute({
        finding: finding('first_seen', { proofRef: `proof-fixed-l${level}` }),
        routes: [highRoute],
        settings,
        context
      })
      assert.equal(denied.route, null, `L${level} ${JSON.stringify(context)}`)
      assert.equal(denied.decision.reason, 'promotion_not_authorized')
      assert.equal(denied.decision.toLevel, denied.decision.fromLevel)
    }

    const explicit = decideRoute({
      finding: finding('first_seen', { proofRef: `proof-fixed-explicit-l${level}` }),
      routes: [highRoute],
      settings,
      context: { round: 1, baseLevel: 3, explicitRequest: true }
    })
    assert.deepEqual(explicit.route, highRoute)
    assert.equal(explicit.decision.reason, 'fixed_mode')

    const demonstrated = decideRoute({
      finding: finding('unresolved', { proofRef: `proof-fixed-difficulty-l${level}` }),
      routes: [highRoute],
      settings,
      context: {
        round: 2,
        baseLevel: 3,
        previousLevel: level,
        currentRoute: highRoute,
        attemptsForFinding: 1,
        demonstratedDifficulty: true
      }
    })
    assert.deepEqual(demonstrated.route, highRoute)
    assert.equal(demonstrated.decision.reason, 'fixed_mode')
  }
})

test('ARL-07 – preferisce l’effort successivo stesso provider/modello e separa i provider', () => {
  const routes = [
    { provider: 'provider-eu', model: 'model-a', effort: 'medium', level: 3 },
    { provider: 'provider-us', model: 'model-a', effort: 'high', level: 5 },
    { provider: 'provider-eu', model: 'model-b', effort: 'high', level: 5 },
    { provider: 'provider-eu', model: 'model-a', effort: 'high', level: 4 }
  ]
  const nextEffort = decideRoute({
    finding: finding('unresolved', { proofRef: 'proof-effort' }),
    routes,
    settings: baseSetting(),
    context: {
      round: 2, previousLevel: 3, attemptsForFinding: 1, consecutiveStalledRounds: 1,
      currentRoute: routes[0]
    }
  })
  assert.deepEqual(nextEffort.route, routes[3])
  assert.equal(nextEffort.decision.reason, 'unresolved_same_finding')

  // Lo stesso nome modello su un altro provider non è lo stesso modello.
  const separated = [
    { provider: 'provider-eu', model: 'model-a', effort: 'medium', level: 3 },
    { provider: 'provider-us', model: 'model-a', effort: 'high', level: 5 },
    { provider: 'provider-eu', model: 'model-a', effort: 'high', level: 6 }
  ]
  const result = decideRoute({
    finding: finding('unresolved', { proofRef: 'proof-provider' }),
    routes: separated,
    settings: baseSetting(),
    context: {
      round: 2, previousLevel: 3, attemptsForFinding: 1, consecutiveStalledRounds: 1,
      currentRoute: separated[0]
    }
  })
  assert.equal(result.route.provider, 'provider-us')
  assert.equal(result.route.level, 5)
  assert.equal(result.decision.reason, 'unresolved_same_finding')
})

test('ARL-07 – L3→L5 con stesso provider/modello/effort non è una promozione', () => {
  const settings = baseSetting()
  const base = { provider: 'provider-eu', model: 'model-a', effort: 'high', level: 3 }
  const nominal = { provider: 'provider-eu', model: 'model-a', effort: 'high', level: 5 }
  const baseContext = {
    round: 2,
    previousLevel: 3,
    attemptsForFinding: 1,
    consecutiveStalledRounds: 1,
    currentRoute: base
  }

  for (const routes of [[base, nominal], [nominal, base]]) {
    const result = decideRoute({
      finding: finding('unresolved', { proofRef: 'proof-nominal' }),
      routes,
      settings,
      context: baseContext
    })
    assert.equal(result.route, null, JSON.stringify(routes))
    assert.equal(result.decision.reason, 'routes_exhausted')
    assert.equal(result.decision.fromLevel, 3)
    assert.equal(result.decision.toLevel, 3)
  }

  const explained = explainRouteDecision({
    finding: finding('unresolved', { proofRef: 'proof-nominal' }),
    routes: [base, nominal],
    settings,
    context: baseContext
  })
  assert(explained.excluded.some(item => item.route.level === 5
    && item.reason === 'not_more_capable'))

  // La diagnosi con difficoltà dimostrata non trasforma l'etichetta in capacità.
  const diagnosed = decideRoute({
    finding: finding('unresolved', { proofRef: 'proof-nominal-diagnosed' }),
    routes: [base, nominal],
    settings,
    context: {
      ...baseContext,
      round: 3,
      attemptsForFinding: 2,
      consecutiveStalledRounds: 2,
      diagnosis: { findingId: 'F1' },
      demonstratedDifficulty: true
    }
  })
  assert.deepEqual(diagnosed.route, base)
  assert.equal(diagnosed.decision.reason, 'architectural_alternative')
  assert.equal(diagnosed.decision.fromLevel, 3)
  assert.equal(diagnosed.decision.toLevel, 3)

  // Un vero aumento di effort resta una promozione ammessa.
  const real = { provider: 'provider-eu', model: 'model-a', effort: 'xhigh', level: 5 }
  const promoted = decideRoute({
    finding: finding('unresolved', { proofRef: 'proof-real-effort' }),
    routes: [base, nominal, real],
    settings,
    context: baseContext
  })
  assert.deepEqual(promoted.route, real)
  assert.equal(promoted.decision.reason, 'unresolved_same_finding')
  assert.equal(promoted.decision.fromLevel, 3)
  assert.equal(promoted.decision.toLevel, 5)
})

test('ARL-07 – T17 limiti per ID, passaggio e round non si aggirano con alias', () => {
  const item = scenarioCase('governance-and-recovery', 'T17.attempt-limit-alias')
  const { settings, priorInterventions } = item.input
  const result = decideRoute({
    finding: finding('unresolved', {
      findingId: item.input.aliasForThirdAttempt,
      proofRef: 'proof-alias'
    }),
    routes: scaleRoutes,
    settings: baseSetting({
      maxRounds: settings.maxRounds,
      maxFixPasses: settings.maxFixPasses,
      maxFixAttemptsPerFinding: settings.maxFixAttemptsPerFinding
    }),
    context: {
      round: 3,
      previousLevel: 5,
      fixPass: 2,
      attemptsForFinding: priorInterventions.length,
      consecutiveStalledRounds: 1
    }
  })
  assert.equal(result.route, null)
  assert.equal(result.decision.reason, 'finding_attempt_limit')
  assert.equal(result.decision.toLevel, result.decision.fromLevel)

  const roundLimit = decideRoute({
    finding: finding('first_seen', { proofRef: 'proof-round' }),
    routes: scaleRoutes,
    settings: baseSetting({ maxRounds: 1, maxFixPasses: 0 }),
    context: { round: 1, baseLevel: 3 }
  })
  assert.equal(roundLimit.route, null)
  assert.equal(roundLimit.decision.reason, 'round_limit')

  const passLimit = decideRoute({
    finding: finding('first_seen', { proofRef: 'proof-pass' }),
    routes: scaleRoutes,
    settings: baseSetting({ maxFixPasses: 0 }),
    context: { round: 1, baseLevel: 3, fixPass: 0 }
  })
  assert.equal(passLimit.route, null)
  assert.equal(passLimit.decision.reason, 'fix_pass_limit')

  const samePass = decideRoute({
    finding: finding('first_seen', { findingId: 'A', proofRef: 'proof-pass' }),
    routes: scaleRoutes,
    settings: baseSetting(),
    context: { round: 1, baseLevel: 3, currentPassAssignments: ['A'] }
  })
  assert.equal(samePass.route, null)
  assert.equal(samePass.decision.reason, 'one_attempt_per_pass')
})

test('ARL-07 – T18 H1/H2 già promosso e decisione registrata non si duplicano', () => {
  const settings = baseSetting()
  const baseRoute = scaleRoutes[0]
  const input = {
    finding: Object.freeze(finding('unresolved', { proofRef: 'proof-h1' })),
    routes: Object.freeze(scaleRoutes.map(route => Object.freeze(route))),
    settings: Object.freeze(settings),
    context: Object.freeze({
      round: 2,
      previousLevel: 3,
      attemptsForFinding: 1,
      consecutiveStalledRounds: 1,
      currentRoute: baseRoute,
      incidentId: 'inc-1',
      promotedIncidents: ['inc-1']
    })
  }
  const first = decideRoute(input)
  const second = decideRoute(input)
  assert.deepEqual(first, second)
  assert.deepEqual(first.route, baseRoute)
  assert.deepEqual(first.decision, {
    reason: 'h1h2_already_promoted',
    fromLevel: 3,
    toLevel: 3
  })

  const recordedDecision = {
    reason: 'unresolved_same_finding',
    fromLevel: 3,
    toLevel: 5
  }
  const reused = decideRoute({
    finding: finding('unresolved', { findingId: 'A', fixAttemptId: 'A-F1', reviewedVersion: 'v2' }),
    routes: scaleRoutes,
    settings,
    context: {
      round: 2,
      previousLevel: 3,
      previousDecision: recordedDecision,
      fixAttemptId: 'A-F1',
      version: 'v2'
    }
  })
  assert.deepEqual(reused.decision, recordedDecision)
  assert.equal(reused.route.level, 5)
  const reusedWithOldRoute = decideRoute({
    finding: finding('unresolved', { findingId: 'A', fixAttemptId: 'A-F1', reviewedVersion: 'v2' }),
    routes: scaleRoutes,
    settings,
    context: {
      round: 2,
      previousLevel: 3,
      previousRoute: baseRoute,
      previousDecision: recordedDecision,
      fixAttemptId: 'A-F1',
      version: 'v2'
    }
  })
  assert.deepEqual(reusedWithOldRoute, reused)
  assert.deepEqual(decideRoute({
    finding: finding('unresolved', { findingId: 'A', fixAttemptId: 'A-F1', reviewedVersion: 'v2' }),
    routes: scaleRoutes,
    settings,
    context: {
      round: 2, previousLevel: 3, previousDecision: recordedDecision,
      fixAttemptId: 'A-F1', version: 'v2'
    }
  }), reused)

  const revoked = decideRoute({
    finding: finding('unresolved', { findingId: 'A' }),
    routes: scaleRoutes.filter(route => route.level !== 5),
    settings,
    context: { round: 2, previousLevel: 3, previousDecision: recordedDecision }
  })
  assert.equal(revoked.route, null)
  assert.equal(revoked.decision.reason, 'recorded_route_unavailable')

  const historicalStop = decideRoute({
    finding: finding('unresolved', { findingId: 'F1' }),
    routes: scaleRoutes,
    settings,
    context: {
      round: 4,
      previousLevel: 5,
      fixAttemptId: 'F1-F2',
      version: 'v4',
      evaluations: [{
        findingId: 'F1',
        fixAttemptId: 'F1-F2',
        reviewedVersion: 'v4',
        decision: { reason: 'stalled_stop', fromLevel: 5, toLevel: 5 }
      }]
    }
  })
  assert.equal(historicalStop.route, null)
  assert.equal(historicalStop.decision.reason, 'stalled_stop')

  const evaluatedAgain = decideRoute({
    finding: finding('unresolved', { findingId: 'A', proofRef: 'proof-again' }),
    routes: scaleRoutes,
    settings,
    context: {
      round: 2, previousLevel: 3, attemptsForFinding: 1, sameFixEvaluated: true,
      currentRoute: baseRoute
    }
  })
  assert.equal(evaluatedAgain.route.level, 3)
  assert.equal(evaluatedAgain.decision.reason, 'decision_reused')
})

test('ARL-07 – T44/T45 classi prudenti, P3, audit e gate di avvio', () => {
  const settings = baseSetting()
  for (const classification of ['flaky', 'blocked', 'unknown']) {
    const result = decideRoute({
      finding: finding(classification, { proofRef: 'proof-prudent' }),
      routes: scaleRoutes,
      settings,
      context: { round: 1, baseLevel: 3 }
    })
    assert.equal(result.route, null)
    assert.equal(result.decision.reason, 'diagnosis_required')
  }
  for (const mutate of [
    { proofRef: null },
    {}
  ]) {
    const base = finding('first_seen', { proofRef: 'proof-missing' })
    const changed = { ...base, ...mutate }
    if (mutate.proofRef === undefined && Object.keys(mutate).length === 0) delete changed.proofRef
    const result = decideRoute({
      finding: changed,
      routes: scaleRoutes,
      settings,
      context: { round: 1, baseLevel: 3 }
    })
    assert.equal(result.route, null)
    assert.equal(result.decision.reason, 'diagnosis_required')
  }
  const dependency = decideRoute({
    finding: finding('first_seen', { proofRef: 'proof-dep' }),
    routes: scaleRoutes,
    settings,
    context: { round: 1, baseLevel: 3, dependencyMissing: true }
  })
  assert.equal(dependency.decision.reason, 'diagnosis_required')

  const p3 = decideRoute({
    finding: finding('first_seen', { severity: 'P3', proofRef: 'suggestion-1' }),
    routes: scaleRoutes,
    settings,
    context: { round: 1, baseLevel: 3 }
  })
  assert.equal(p3.route, null)
  assert.equal(p3.decision.reason, 'non_blocking_finding')

  for (const [classification, reason] of [
    ['duplicate', 'duplicate'],
    ['invalid', 'invalid'],
    ['out_of_scope', 'out_of_scope'],
    ['verified_fixed', 'verified']
  ]) {
    const result = decideRoute({
      finding: finding(classification, { proofRef: 'proof-no-route' }),
      routes: scaleRoutes,
      settings,
      context: { round: 1, baseLevel: 3 }
    })
    assert.equal(result.route, null)
    assert.equal(result.decision.reason, reason)
  }

  assert.equal(decideRoute({
    finding: finding('first_seen', { proofRef: 'proof-audit' }),
    routes: scaleRoutes,
    settings,
    context: { round: 1, baseLevel: 3, audit: true }
  }).decision.reason, 'audit_read_only')
  assert.equal(decideRoute({
    finding: finding('first_seen', { proofRef: 'proof-nofix' }),
    routes: scaleRoutes,
    settings: baseSetting({ autoFix: false }),
    context: { round: 1, baseLevel: 3 }
  }).decision.reason, 'auto_fix_disabled')
  assert.equal(decideRoute({
    finding: finding('first_seen', { proofRef: 'proof-off' }),
    routes: scaleRoutes,
    settings: baseSetting({ enabled: false }),
    context: { round: 1, baseLevel: 3 }
  }).decision.reason, 'review_loop_disabled')

  const introduced = explainRouteDecision({
    finding: finding('introduced', { proofRef: 'regression-D' }),
    routes: scaleRoutes,
    settings,
    context: { round: 2, baseLevel: 3 }
  })
  assert.equal(introduced.route.level, 3)
  assert.equal(introduced.decision.reason, 'introduced_base')
  assert.equal(introduced.constraints.regressionTestRequired, true)
})

test('ARL-07 – decisione esplicata con prova, stima, alternative escluse e vincoli', () => {
  const routes = [
    { provider: 'prov-eu', model: 'model-a', effort: 'medium', level: 3 },
    { provider: 'prov-eu', model: 'model-a', effort: 'high', level: 4 },
    { provider: 'prov-eu', model: 'model-a', effort: 'xhigh', level: 5 }
  ]
  const estimates = {
    [JSON.stringify(['prov-eu', 'model-a', 'high', 4])]: {
      tokens: 1500, cost: null, currency: null, kind: 'estimated'
    },
    [JSON.stringify(['prov-eu', 'model-a', 'xhigh', 5])]: {
      tokens: 1000, cost: null, currency: null, kind: 'estimated'
    }
  }
  const input = {
    finding: finding('unresolved', { findingId: 'A', proofRef: 'proof-A' }),
    routes,
    settings: baseSetting({
      budget: { maxTokens: 10000, maxCost: null, currency: null, maxMinutes: 120, onUnknown: 'warn' }
    }),
    context: {
      round: 2,
      previousLevel: 3,
      attemptsForFinding: 1,
      currentRoute: routes[0],
      spent: { tokens: 7000, cost: null, currency: null, kind: 'measured' },
      reserved: { tokens: 2000, cost: null, currency: null, kind: 'measured' },
      estimates
    }
  }
  const before = structuredClone(input)
  const explained = explainRouteDecision(input)
  assert.deepEqual(input, before)
  assert.deepEqual(Object.keys(decideRoute(input)), ['route', 'decision'])
  assert.deepEqual(Object.keys(decideRoute(input).decision), ['reason', 'fromLevel', 'toLevel'])
  assert.deepEqual(Object.keys(explained.route), ['provider', 'model', 'effort', 'level'])

  assert.equal(explained.route.level, 5)
  assert.equal(explained.decision.fromLevel, 3)
  assert.equal(explained.decision.toLevel, 5)
  assert.equal(explained.proofRef, 'proof-A')
  assert.deepEqual(explained.estimate, estimates[JSON.stringify([
    'prov-eu', 'model-a', 'xhigh', 5
  ])])
  assert(explained.excluded.some(item => item.route.level === 4
    && item.reason === 'insufficient_budget'))
  assert.match(explained.decision.reason, /^[A-Za-z0-9][A-Za-z0-9_-]*$/)
  assert.equal(explained.constraints.maxRounds, 8)
  assert.equal(explained.constraints.fixPassUsed, 0)
  assert.equal(explained.constraints.attemptsUsed, 1)

  const duplicate = decideRoute({
    finding: finding('first_seen', { proofRef: 'proof-dup' }),
    routes: [routes[0], { ...routes[0] }, routes[1]],
    settings: baseSetting(),
    context: { round: 1, baseLevel: 3 }
  })
  assert.equal(duplicate.route.level, 3)
})

test('ARL-07 – budget blocca la policy prima della delega e lascia passare solo il warning', () => {
  const routes = scaleRoutes.slice(0, 2)
  const baseInput = {
    finding: finding('unresolved', { proofRef: 'proof-budget' }),
    routes,
    settings: baseSetting({
      budget: { maxTokens: 10000, maxCost: null, currency: null, maxMinutes: 30, onUnknown: 'warn' }
    }),
    context: {
      round: 2,
      previousLevel: 3,
      previousLevelForTest: undefined,
      attemptsForFinding: 1,
      spent: { tokens: 7000, cost: null, currency: null, kind: 'measured' },
      reserved: { tokens: 2000, cost: null, currency: null, kind: 'measured' }
    }
  }
  delete baseInput.context.previousLevelForTest
  const denied = decideRoute({
    ...baseInput,
    context: {
      ...baseInput.context,
      estimate: { tokens: 1500, cost: null, currency: null, kind: 'estimated' }
    }
  })
  assert.equal(denied.route, null)
  assert.equal(denied.decision.reason, 'insufficient_budget')
  assert.equal(denied.decision.fromLevel, 3)
  assert.equal(denied.decision.toLevel, 3)

  const allowed = decideRoute({
    ...baseInput,
    context: {
      ...baseInput.context,
      estimate: { tokens: 1000, cost: null, currency: null, kind: 'estimated' }
    }
  })
  assert.equal(allowed.route.level, 5)

  const monetary = decideRoute({
    finding: finding('first_seen', { proofRef: 'proof-money' }),
    routes,
    settings: baseSetting({
      budget: { maxTokens: null, maxCost: 50, currency: 'EUR', maxMinutes: 30, onUnknown: 'pause' }
    }),
    context: {
      round: 1,
      baseLevel: 3,
      spent: { tokens: 100, cost: 5, currency: 'EUR', kind: 'measured' },
      reserved: { tokens: 0, cost: 0, currency: 'EUR', kind: 'estimated' },
      estimate: { tokens: 50, cost: null, currency: null, kind: 'estimated' }
    }
  })
  assert.equal(monetary.route, null)
  assert.equal(monetary.decision.reason, 'monetary_budget_unverifiable')

  const warning = explainRouteDecision({
    finding: finding('first_seen', { proofRef: 'proof-warning' }),
    routes,
    settings: baseSetting({
      budget: { maxTokens: null, maxCost: null, currency: null, maxMinutes: 30, onUnknown: 'warn' }
    }),
    context: {
      round: 1,
      baseLevel: 3,
      spent: { tokens: 50, cost: null, currency: null, kind: 'measured' },
      reserved: { tokens: 0, cost: null, currency: null, kind: 'estimated' }
    }
  })
  assert.equal(warning.route.level, 3)
  assert.equal(warning.budget.reason, 'unknown_cost')
  assert.equal(warning.budget.allowed, true)

  assert.equal(decideRoute({
    ...baseInput,
    context: { ...baseInput.context, elapsedMinutes: 30 }
  }).decision.reason, 'time_budget_exhausted')
  assert.equal(decideRoute({
    finding: finding('first_seen', { proofRef: 'proof-starts' }),
    routes,
    settings: baseSetting({ maxWorkerStarts: 2 }),
    context: { round: 1, baseLevel: 3, workerStarts: 2 }
  }).decision.reason, 'worker_start_limit')
})

test('ARL-07 – input malformati e rotte non separate rifiutano con codice stabile', () => {
  const settings = baseSetting()
  const validFinding = finding('first_seen')
  expectCode(() => decideRoute({
    finding: validFinding,
    routes: [{ provider: 'p', model: 'vendor/model', effort: 'high', level: 3 }],
    settings,
    context: {}
  }), 'INVALID_FIELD')
  expectCode(() => decideRoute({
    finding: validFinding,
    routes: [{ model: 'm', effort: 'high', level: 3 }],
    settings,
    context: {}
  }), 'INVALID_FIELD')
  expectCode(() => decideRoute({
    finding: validFinding,
    routes: [{ provider: 'p', model: 'm', effort: 'high', level: 8 }],
    settings,
    context: {}
  }), 'INVALID_FIELD')
  expectCode(() => decideRoute({
    finding: { ...validFinding, severity: 'PX' },
    routes: scaleRoutes,
    settings,
    context: {}
  }), 'INVALID_FIELD')
  expectCode(() => decideRoute({
    finding: validFinding,
    routes: scaleRoutes,
    settings: baseSetting({ mode: 'turbo' }),
    context: {}
  }), 'INVALID_FIELD')
  expectCode(() => decideRoute({
    finding: validFinding,
    routes: scaleRoutes,
    settings: baseSetting({ blockingSeverities: ['P1', 'P2'] }),
    context: {}
  }), 'INVALID_FIELD')
  expectCode(() => decideRoute({
    finding: validFinding,
    routes: scaleRoutes,
    settings,
    context: { requestedLevel: 9 }
  }), 'INVALID_FIELD')
  expectCode(() => decideRoute({
    finding: validFinding,
    routes: scaleRoutes,
    settings,
    context: { stalledRounds: -1 }
  }), 'INVALID_FIELD')
})

const measurement = {
  tokensOnly: (tokens, kind = 'estimated') => ({ tokens, cost: null, currency: null, kind }),
  money: (cost, currency, tokens = 0, kind = 'estimated') => ({
    tokens, cost, currency, kind
  }),
  unknown: () => ({ tokens: null, cost: null, currency: null, kind: 'unknown' })
}

test('budget – T27 token, riserve, confine esatto e prenotazioni parallele', () => {
  const item = scenarioCase('budget-and-economics', 'T27.token-budget')
  const input = item.input
  const expected = item.expected
  const settings = baseSetting({
    budget: {
      maxTokens: input.maxTokens, maxCost: null, currency: null,
      maxMinutes: null, onUnknown: 'warn'
    }
  })
  const spent = measurement.tokensOnly(input.spentTokens, 'measured')
  const reserved = measurement.tokensOnly(input.reservedTokens, 'measured')

  const rejected = checkBudget({
    settings,
    spent,
    reserved,
    estimate: measurement.tokensOnly(input.newRequestTokens),
    workerStarts: 0
  })
  assert.equal(rejected.allowed, expected.requestAllowed)
  assert.equal(rejected.reason, expected.requestReason)

  const accepted = checkBudget({
    settings,
    spent,
    reserved,
    estimate: measurement.tokensOnly(input.allowedRequestTokens),
    workerStarts: 0
  })
  assert.equal(accepted.allowed, expected.allowedRequestAllowed)

  // Due prenotazioni concorrenti sono valutate insieme sommando le riserve già
  // presenti; non vengono azzerate né contate due volte.
  const startReserved = 0
  const first = checkBudget({
    settings, spent,
    reserved: measurement.tokensOnly(startReserved),
    estimate: measurement.tokensOnly(input.parallelReservations[0])
  })
  const cumulative = startReserved + input.parallelReservations[0]
  const second = checkBudget({
    settings, spent,
    reserved: measurement.tokensOnly(cumulative),
    estimate: measurement.tokensOnly(input.parallelReservations[1])
  })
  assert.equal(first.allowed, true)
  assert.equal(second.allowed, true)
  assert.equal(cumulative + input.parallelReservations[1], expected.parallelReservationTotal)
  assert.equal(expected.parallelReservationAcceptedTogether, true)
  const later = checkBudget({
    settings, spent,
    reserved: measurement.tokensOnly(expected.parallelReservationTotal),
    estimate: measurement.tokensOnly(input.newRequestTokens)
  })
  assert.equal(later.allowed, false)
})

test('budget – T28 costo ignoto e valute restano separati senza conversione', () => {
  const item = scenarioCase('budget-and-economics', 'T28.unknown-and-currencies')
  const { budget, ledger, unboundedVariant } = item.input
  const expected = item.expected
  const spentRows = ledger.map(row => ({
    tokens: row.tokens,
    cost: row.costMinor === null ? null : row.costMinor / 100,
    currency: row.currency,
    kind: row.kind
  }))
  const complete = {
    maxTokens: null, maxCost: budget.maxCost, currency: budget.currency,
    maxMinutes: null, onUnknown: budget.onUnknown
  }
  const capped = checkBudget({
    settings: baseSetting({ budget: complete }),
    spent: spentRows,
    reserved: measurement.money(0, budget.currency, 0, 'estimated'),
    estimate: measurement.money(0, budget.currency, 0, 'estimated')
  })
  assert.equal(capped.allowed, expected.allowed)
  assert.equal(capped.reason, expected.reason)

  // Lo stesso dato ignoto in EUR non diventa zero né può essere sommato a USD.
  const crossCurrency = checkBudget({
    settings: baseSetting({ budget: complete }),
    spent: measurement.money(5, 'USD', 100, 'measured'),
    reserved: measurement.money(0, 'EUR', 0, 'estimated'),
    estimate: measurement.money(0, 'EUR', 0, 'estimated')
  })
  assert.equal(crossCurrency.allowed, false)
  assert.equal(crossCurrency.reason, 'monetary_budget_unverifiable')
  assert.deepEqual(expected.convertedCurrencies, [])

  const warning = checkBudget({
    settings: baseSetting({
      budget: {
        maxTokens: null, maxCost: unboundedVariant.maxCost,
        currency: unboundedVariant.currency, maxMinutes: null,
        onUnknown: unboundedVariant.onUnknown
      }
    }),
    spent: spentRows,
    reserved: measurement.unknown(),
    estimate: measurement.unknown()
  })
  assert.equal(warning.allowed, expected.unboundedVariantAllowed)
  assert.equal(warning.reason, expected.unboundedVariantWarning)
  assert.notEqual(warning.reason, 'ok')

  const pausedUnknown = checkBudget({
    settings: baseSetting({
      budget: {
        maxTokens: null, maxCost: null, currency: null,
        maxMinutes: null, onUnknown: 'pause'
      }
    }),
    spent: measurement.tokensOnly(50, 'measured')
  })
  assert.equal(pausedUnknown.allowed, false)
  assert.equal(pausedUnknown.reason, 'unknown_cost')
})

test('budget – a tetto token raggiunto una stima ignota non passa con warn', () => {
  const settings = baseSetting({
    budget: { maxTokens: 100, maxCost: null, currency: null, maxMinutes: null, onUnknown: 'warn' }
  })
  const spent = { tokens: 100, cost: 0, currency: 'EUR', kind: 'measured' }
  const unknown = { tokens: null, cost: null, currency: null, kind: 'unknown' }
  const unknownTokensOnly = { tokens: null, cost: 0, currency: 'EUR', kind: 'estimated' }
  const denied = { allowed: false, reason: 'insufficient_budget' }

  assert.deepEqual(checkBudget({ settings, spent, estimate: unknown }), denied)
  assert.deepEqual(checkBudget({
    settings,
    spent,
    reserved: measurement.tokensOnly(0, 'measured'),
    estimate: unknown
  }), denied)
  assert.deepEqual(checkBudget({ settings, spent, estimate: unknownTokensOnly }), denied)
  assert.deepEqual(checkBudget({
    settings,
    spent: { tokens: 101, cost: 0, currency: 'EUR', kind: 'measured' },
    estimate: unknown
  }), denied)

  // Sotto il tetto il warning resta ammesso e segnalato.
  const under = checkBudget({
    settings,
    spent: { tokens: 99, cost: 0, currency: 'EUR', kind: 'measured' },
    estimate: unknownTokensOnly
  })
  assert.equal(under.allowed, true)
  assert.equal(under.reason, 'unknown_usage')

  const pauseSettings = baseSetting({
    budget: { maxTokens: 100, maxCost: null, currency: null, maxMinutes: null, onUnknown: 'pause' }
  })
  const paused = checkBudget({
    settings: pauseSettings,
    spent: { tokens: 99, cost: 0, currency: 'EUR', kind: 'measured' },
    estimate: unknownTokensOnly
  })
  assert.equal(paused.allowed, false)
  assert.equal(paused.reason, 'unknown_usage')

  // Una stima nota che riempie esattamente il residuo resta valida, e i
  // controlli amministrativi senza nuova stima non vengono bloccati al tetto.
  assert.equal(checkBudget({
    settings,
    spent: { tokens: 90, cost: 0, currency: 'EUR', kind: 'measured' },
    estimate: { tokens: 10, cost: 0, currency: 'EUR', kind: 'estimated' }
  }).allowed, true)
  assert.deepEqual(checkBudget({ settings, spent }), { allowed: true, reason: 'ok' })

  // La policy rifiuta la delega anche quando la stima ignota arriva dal contesto.
  const route = decideRoute({
    finding: finding('first_seen', { proofRef: 'proof-unknown-budget' }),
    routes: scaleRoutes,
    settings,
    context: { round: 1, baseLevel: 3, spent, estimate: unknown }
  })
  assert.equal(route.route, null)
  assert.equal(route.decision.reason, 'insufficient_budget')
})

test('budget – token, tempo, costo e avvii sono soglie indipendenti', () => {
  const tokenSettings = baseSetting({
    maxWorkerStarts: 5,
    budget: { maxTokens: 100, maxCost: null, currency: null, maxMinutes: null, onUnknown: 'warn' }
  })
  assert.equal(checkBudget({
    settings: tokenSettings,
    spent: measurement.tokensOnly(50, 'measured'),
    reserved: measurement.tokensOnly(25, 'measured'),
    estimate: measurement.tokensOnly(25)
  }).allowed, true)
  assert.equal(checkBudget({
    settings: tokenSettings,
    spent: measurement.tokensOnly(50, 'measured'),
    reserved: measurement.tokensOnly(25, 'measured'),
    estimate: measurement.tokensOnly(26)
  }).reason, 'insufficient_budget')
  assert.equal(checkBudget({
    settings: tokenSettings,
    spent: [measurement.tokensOnly(150, 'measured'), measurement.unknown()]
  }).reason, 'insufficient_budget')

  const costSettings = baseSetting({
    budget: { maxTokens: null, maxCost: 10, currency: 'EUR', maxMinutes: null, onUnknown: 'pause' }
  })
  const zero = measurement.money(0, 'EUR')
  const boundary = checkBudget({
    settings: costSettings,
    spent: measurement.money(3, 'EUR', 10, 'measured'),
    reserved: measurement.money(2, 'EUR', 10, 'measured'),
    estimate: measurement.money(5, 'EUR', 10, 'estimated')
  })
  assert.equal(boundary.allowed, true)
  assert.equal(checkBudget({
    settings: costSettings,
    spent: measurement.money(3, 'EUR', 10, 'measured'),
    reserved: measurement.money(2, 'EUR', 10, 'measured'),
    estimate: measurement.money(5.01, 'EUR', 10, 'estimated')
  }).reason, 'insufficient_budget')

  const timeSettings = baseSetting({
    budget: { maxTokens: null, maxCost: null, currency: null, maxMinutes: 5, onUnknown: 'warn' }
  })
  assert.equal(checkBudget({ settings: timeSettings, elapsedMinutes: 4.999 }).allowed, true)
  assert.equal(checkBudget({ settings: timeSettings, elapsedMinutes: 5 }).reason,
    'time_budget_exhausted')

  const startsSettings = baseSetting({ maxWorkerStarts: 3 })
  assert.equal(checkBudget({ settings: startsSettings, workerStarts: 2 }).allowed, true)
  assert.equal(checkBudget({ settings: startsSettings, workerStarts: 3 }).reason,
    'worker_start_limit')

  // Disattivare il solo costo non disattiva il tetto token.
  const onlyCostOff = baseSetting({
    budget: { maxTokens: 1000, maxCost: null, currency: null, maxMinutes: 10, onUnknown: 'warn' }
  })
  assert.equal(checkBudget({
    settings: onlyCostOff,
    spent: { tokens: 1500, cost: null, currency: null, kind: 'measured' }
  }).reason, 'insufficient_budget')
  assert.equal(checkBudget({
    settings: onlyCostOff,
    spent: { tokens: 500, cost: null, currency: null, kind: 'measured' },
    elapsedMinutes: 1
  }).allowed, true)
})

test('budget – T41 restrizione sopravvenuta e ingressi puri non modificano i contatori', () => {
  const item = scenarioCase('config-and-scope', 'T41.live-restriction')
  const current = item.input.current
  const updated = item.input.updatedSettings
  const settings = Object.freeze(baseSetting({
    maxRounds: updated.maxRounds,
    budget: {
      maxTokens: updated.maxTokens, maxCost: null, currency: null,
      maxMinutes: 120, onUnknown: 'warn'
    }
  }))
  const spent = Object.freeze(measurement.tokensOnly(current.tokensSpent, 'measured'))
  const reserved = Object.freeze(measurement.tokensOnly(0, 'measured'))
  const estimate = Object.freeze(measurement.tokensOnly(item.input.nextEstimateTokens))
  const denied = checkBudget({ settings, spent, reserved, estimate })
  assert.equal(denied.allowed, item.expected.nextDelegationAllowed)
  assert.equal(denied.reason, 'insufficient_budget')
  assert.equal(spent.tokens, current.tokensSpent)
  assert.equal(current.round, item.expected.roundCounter)
  assert.equal(current.fixPass, item.expected.fixPassCounter)

  const exactRemaining = checkBudget({
    settings, spent, reserved,
    estimate: measurement.tokensOnly(item.expected.tokensRemaining)
  })
  assert.equal(exactRemaining.allowed, true)
})

test('budget – validazione atomica, unità ambigue e dati sconosciuti', () => {
  const settings = baseSetting({
    budget: { maxTokens: 100, maxCost: null, currency: null, maxMinutes: 10, onUnknown: 'warn' }
  })
  for (const invalid of [
    null, [], true, 4, 'budget',
    { budget: null },
    { budget: { maxTokens: 0 } },
    { budget: { maxTokens: -1 } },
    { budget: { maxTokens: 1.5 } },
    { budget: { maxMinutes: 0 } },
    { budget: { maxMinutes: Infinity } },
    { budget: { maxCost: 0, currency: 'EUR' } },
    { budget: { maxCost: -1, currency: 'EUR' } },
    { budget: { maxCost: NaN, currency: 'EUR' } },
    { budget: { maxCost: Infinity, currency: 'EUR' } },
    { budget: { maxCost: 5, currency: null } },
    { budget: { maxCost: 5, currency: 'eur' } },
    { budget: { maxCost: 5, currency: 'EURO' } },
    { budget: { maxTokens: 100, onUnknown: 'ignore' } },
    { maxWorkerStarts: 0 },
    { maxWorkerStarts: 201 },
    { maxWorkerStarts: 1.5 }
  ]) expectCode(() => checkBudget({ settings: invalid }), 'INVALID_FIELD')

  for (const bad of [
    { tokens: -1, cost: null, currency: null, kind: 'measured' },
    { tokens: 1.5, cost: null, currency: null, kind: 'measured' },
    { tokens: 1, cost: -1, currency: 'EUR', kind: 'measured' },
    { tokens: 1, cost: NaN, currency: 'EUR', kind: 'measured' },
    { tokens: 1, cost: Infinity, currency: 'EUR', kind: 'measured' },
    { tokens: 1, cost: 2, currency: null, kind: 'measured' },
    { tokens: 1, cost: null, currency: 'eur', kind: 'measured' },
    { tokens: 1, cost: null, currency: null, kind: 'unknown' },
    { tokens: null, cost: null, currency: null, kind: 'mystery' }
  ]) {
    const code = bad.kind === 'mystery' ? 'INVALID_FIELD' : 'INVALID_FIELD'
    expectCode(() => checkBudget({ settings, spent: bad }), code)
  }
  expectCode(() => checkBudget({ settings, spent: [] }), 'INVALID_FIELD')
  expectCode(() => checkBudget({ settings, spent: 'oops' }), 'INVALID_FIELD')
  expectCode(() => checkBudget({ settings, spent: { ...measurement.unknown(), script: 'x' } }),
    'UNKNOWN_FIELD')
  expectCode(() => checkBudget({
    settings,
    spent: { tokens: 1, cost: null, currency: null }
  }), 'MISSING_FIELD')
  expectCode(() => checkBudget({ settings, elapsedMinutes: -1 }), 'INVALID_FIELD')
  expectCode(() => checkBudget({ settings, elapsedMinutes: NaN }), 'INVALID_FIELD')
  expectCode(() => checkBudget({ settings, workerStarts: -1 }), 'INVALID_FIELD')
  expectCode(() => checkBudget({ settings, workerStarts: 1.5 }), 'INVALID_FIELD')

  // Con costo ignoto e limite monetario disabilitato, warn ammette e segnala;
  // pause rifiuta senza assimilare il dato ignoto a zero.
  const unknown = measurement.unknown()
  const warnSettings = baseSetting({
    budget: { maxTokens: null, maxCost: null, currency: null, maxMinutes: null, onUnknown: 'warn' }
  })
  const warned = checkBudget({
    settings: warnSettings,
    spent: Object.freeze({ ...unknown }),
    reserved: Object.freeze(measurement.tokensOnly(0, 'estimated')),
    estimate: Object.freeze(measurement.tokensOnly(0, 'estimated'))
  })
  assert.deepEqual(warned, { allowed: true, reason: 'unknown_cost' })
  const paused = checkBudget({
    settings: baseSetting({
      budget: { maxTokens: null, maxCost: null, currency: null, maxMinutes: null, onUnknown: 'pause' }
    }),
    spent: unknown
  })
  assert.deepEqual(paused, { allowed: false, reason: 'unknown_cost' })

  const tokenUnknownWarn = checkBudget({
    settings: warnSettings,
    spent: { tokens: null, cost: 2, currency: 'EUR', kind: 'measured' }
  })
  assert.equal(tokenUnknownWarn.allowed, true)
})
