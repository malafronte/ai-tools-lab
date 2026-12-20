// Adaptive routing and per-finding decisions for the review loop.
//
// The caller supplies routes that the engine has already authorized. Provider
// and model stay separate fields, and no route is synthesised from labels or
// external models. decideRoute() returns exactly { route, decision } following
// contracts v1; explainRouteDecision() exposes the supporting audit data
// (proof, estimate, excluded alternatives and applied constraints).
//
// Useful context keys: baseRoute/baseLevel, currentRoute/previousRoute,
// previousLevel, round, fixPass, attemptsForFinding, consecutiveStalledRounds,
// diagnosis, demonstratedDifficulty, explicitRequest, incidentAlreadyPromoted
// (or promotedIncidents), previousDecision/evaluations, and budget
// { spent, reserved, estimate, elapsedMinutes, workerStarts }. Optional
// estimates keyed by JSON.stringify([provider, model, effort, level]) or
// estimateForRoute(route, finding) support a route-specific cost check without
// changing the authorized routes.

import { checkBudget } from './budget.mjs'

const AUTOMATIC_CEILING = 5
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/
const VERSION = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,255}$/
const LEVELS = new Set([0, 1, 2, 3, 4, 5, 6, 7])
const SEVERITIES = new Set(['P0', 'P1', 'P2', 'P3'])
const CLASSIFICATIONS = new Set([
  'first_seen', 'unresolved', 'late_missed', 'new_evidence', 'introduced',
  'reopened', 'duplicate', 'invalid', 'out_of_scope', 'blocked', 'flaky',
  'unknown', 'verified_fixed'
])
const REPEATED_CORRECTION = new Set(['unresolved', 'reopened'])
const WITHOUT_ROUTE = new Map([
  ['verified_fixed', 'verified'],
  ['duplicate', 'duplicate'],
  ['invalid', 'invalid'],
  ['out_of_scope', 'out_of_scope'],
  ['blocked', 'diagnosis_required'],
  ['flaky', 'diagnosis_required'],
  ['unknown', 'diagnosis_required']
])
const STOP_REASONS = new Set([
  'verified', 'duplicate', 'invalid', 'out_of_scope', 'diagnosis_required',
  'stalled_stop', 'promotion_not_authorized', 'routes_exhausted',
  'architectural_diagnosis_required', 'round_limit', 'fix_pass_limit',
  'finding_attempt_limit', 'one_attempt_per_pass', 'non_blocking_finding',
  'review_loop_disabled', 'auto_fix_disabled', 'audit_read_only',
  'recorded_route_unavailable'
])
const FIRST_REASONS = Object.freeze({
  first_seen: 'first_seen_base',
  late_missed: 'never_fixed_base',
  introduced: 'introduced_base',
  new_evidence: 'new_evidence_base'
})

function fail(code, field) {
  const error = new Error(`${code} at ${field}`)
  error.code = code
  error.field = field
  throw error
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

const integerBetween = (value, min, max) =>
  Number.isSafeInteger(value) && value >= min && value <= max

function normalizeSettings(settings) {
  if (!isPlainObject(settings)) fail('INVALID_FIELD', 'settings')
  const present = key => Object.hasOwn(settings, key)

  for (const key of ['enabled', 'autoFix', 'independentReviewer', 'freshReviewerContext',
    'requireRegressionTests', 'requireFinalVerification']) {
    if (present(key) && typeof settings[key] !== 'boolean') fail('INVALID_FIELD', key)
  }
  const mode = present('mode') ? settings.mode : 'adaptive'
  if (mode !== 'adaptive' && mode !== 'fixed') fail('INVALID_FIELD', 'mode')

  const ranges = {
    maxRounds: [1, 30, 5],
    maxFixPasses: [0, 29, 4],
    maxFixAttemptsPerFinding: [1, 20, 4],
    maxStalledRounds: [1, 10, 2],
    maxWorkerStarts: [1, 200, 40]
  }
  const limits = {}
  for (const [key, [min, max, fallback]] of Object.entries(ranges)) {
    if (!present(key)) {
      limits[key] = fallback
      continue
    }
    if (!integerBetween(settings[key], min, max)) fail('INVALID_FIELD', key)
    limits[key] = settings[key]
  }

  let blockingSeverities = ['P0', 'P1', 'P2']
  if (present('blockingSeverities')) {
    const values = settings.blockingSeverities
    if (!Array.isArray(values) || values.length === 0
        || !values.every(value => typeof value === 'string' && /^P[0-3]$/.test(value))
        || new Set(values).size !== values.length || !values.includes('P0')) {
      fail('INVALID_FIELD', 'blockingSeverities')
    }
    blockingSeverities = [...values]
  }

  const bareBudgetKeys = ['maxTokens', 'maxCost', 'currency', 'maxMinutes', 'onUnknown']
  let budget
  if (present('budget')) budget = settings.budget
  else if (bareBudgetKeys.some(present)) {
    budget = Object.fromEntries(bareBudgetKeys.filter(present).map(key => [key, settings[key]]))
  }

  return {
    enabled: present('enabled') ? settings.enabled : true,
    autoFix: present('autoFix') ? settings.autoFix : true,
    mode,
    ...limits,
    blockingSeverities,
    budget,
    budgetSettings: budget === undefined
      ? { maxWorkerStarts: limits.maxWorkerStarts }
      : { budget, maxWorkerStarts: limits.maxWorkerStarts },
    independentReviewer: present('independentReviewer') ? settings.independentReviewer : true,
    freshReviewerContext: present('freshReviewerContext') ? settings.freshReviewerContext : true,
    requireRegressionTests: present('requireRegressionTests') ? settings.requireRegressionTests : true,
    requireFinalVerification: present('requireFinalVerification') ? settings.requireFinalVerification : true
  }
}

function normalizeFinding(finding) {
  if (!isPlainObject(finding)) fail('INVALID_FIELD', 'finding')
  let classification = finding.classification ?? finding.status
  if (classification === undefined && finding.firstCorrection === true) classification = 'first_seen'
  if (!CLASSIFICATIONS.has(classification)) fail('INVALID_FIELD', 'finding.classification')

  const severity = finding.severity ?? 'P1'
  if (!SEVERITIES.has(severity)) fail('INVALID_FIELD', 'finding.severity')
  if (finding.previousLevel !== undefined && !LEVELS.has(finding.previousLevel))
    fail('INVALID_FIELD', 'finding.previousLevel')
  for (const key of ['findingId', 'unitId', 'criterionId', 'fixAttemptId', 'incidentId']) {
    if (finding[key] !== undefined && (typeof finding[key] !== 'string' || !ID.test(finding[key])))
      fail('INVALID_FIELD', `finding.${key}`)
  }
  if (finding.round !== undefined && !integerBetween(finding.round, 1, 30))
    fail('INVALID_FIELD', 'finding.round')
  if (finding.reviewedVersion !== undefined
      && (typeof finding.reviewedVersion !== 'string' || !VERSION.test(finding.reviewedVersion)))
    fail('INVALID_FIELD', 'finding.reviewedVersion')

  let proofMissing = true
  if (Object.hasOwn(finding, 'proofRef')
      && finding.proofRef !== null && finding.proofRef !== '') {
    if (typeof finding.proofRef !== 'string' || !ID.test(finding.proofRef))
      fail('INVALID_FIELD', 'finding.proofRef')
    proofMissing = false
  }

  return {
    findingId: finding.findingId ?? null,
    classification,
    severity,
    previousLevel: finding.previousLevel,
    proofRef: typeof finding.proofRef === 'string' ? finding.proofRef : null,
    proofMissing,
    round: finding.round,
    fixAttemptId: finding.fixAttemptId,
    reviewedVersion: finding.reviewedVersion,
    incidentId: finding.incidentId
  }
}

function normalizeRoute(route, field = 'route') {
  if (!isPlainObject(route)) fail('INVALID_FIELD', field)
  const { provider, model, effort, level } = route
  if (typeof provider !== 'string' || !VERSION.test(provider))
    fail('INVALID_FIELD', `${field}.provider`)
  if (typeof model !== 'string' || !VERSION.test(model))
    fail('INVALID_FIELD', `${field}.model`)
  if (typeof effort !== 'string' || !ID.test(effort))
    fail('INVALID_FIELD', `${field}.effort`)
  if (!LEVELS.has(level)) fail('INVALID_FIELD', `${field}.level`)
  return { provider, model, effort, level }
}

const routeKey = route => JSON.stringify([route.provider, route.model, route.effort, route.level])
const copyRoute = route => (route ? { ...route } : null)

function normalizeRoutes(routes) {
  if (!Array.isArray(routes)) fail('INVALID_FIELD', 'routes')
  const seen = new Set()
  const records = []
  const excluded = []
  routes.forEach((raw, index) => {
    const route = normalizeRoute(raw, `routes[${index}]`)
    const key = routeKey(route)
    if (seen.has(key)) {
      excluded.push({ route, reason: 'duplicate_route' })
      return
    }
    seen.add(key)
    records.push({ route, key, index })
  })
  return { records, excluded }
}

// Context routes are optional hints. Prefer a complete route, otherwise match
// the supplied fields among already authorized routes at the declared level.
function readContextRoute(value, records) {
  if (value === undefined || value === null) return null
  if (!isPlainObject(value)) fail('INVALID_FIELD', 'context.route')
  const hasFullShape = ['provider', 'model', 'effort', 'level'].every(key => Object.hasOwn(value, key))
  if (hasFullShape) return normalizeRoute(value, 'context.route')
  if (!LEVELS.has(value.level)) fail('INVALID_FIELD', 'context.route.level')
  const match = records.find(({ route }) =>
    route.level === value.level
    && (value.provider === undefined || route.provider === value.provider)
    && (value.model === undefined || route.model === value.model)
    && (value.effort === undefined || route.effort === value.effort))
  return match ? { ...match.route } : null
}

function normalizeDecision(decision) {
  if (!isPlainObject(decision)) return null
  const { reason, fromLevel, toLevel } = decision
  if (typeof reason !== 'string' || !ID.test(reason) || !LEVELS.has(fromLevel) || !LEVELS.has(toLevel))
    return null
  return { reason, fromLevel, toLevel }
}

function isPromotedIncident(context, finding) {
  if (context.incidentAlreadyPromoted === true || context.h1h2AlreadyPromoted === true
      || context.promotedByAdvance === true || context.advancePromotedIncident === true) return true
  const incidentId = context.incidentId ?? finding.incidentId ?? context.h1h2IncidentId
    ?? context.lastIncidentId
  const promoted = context.promotedIncidents ?? context.h1h2PromotedIncidents
  if (incidentId !== undefined && promoted !== undefined && promoted !== null) {
    if (Array.isArray(promoted) && promoted.includes(incidentId)) return true
    if (promoted instanceof Set && promoted.has(incidentId)) return true
    if (isPlainObject(promoted) && promoted[incidentId] === true) return true
  }
  const promotions = context.h1h2Promotions
  if (finding.findingId !== null && promotions !== undefined && promotions !== null) {
    if (Array.isArray(promotions) && promotions.includes(finding.findingId)) return true
    if (promotions instanceof Set && promotions.has(finding.findingId)) return true
    if (isPlainObject(promotions) && promotions[finding.findingId] === true) return true
  }
  return false
}

function recordedDecision(context, finding, records) {
  const explicit = context.previousDecision !== undefined
    ? context.previousDecision
    : context.recordedDecision
  let routeHint
  let recordRoute
  let recordHasRoute = false
  if (explicit !== undefined) {
    const decision = normalizeDecision(explicit)
    if (!decision) fail('INVALID_FIELD', 'context.previousDecision')
    routeHint = context.recordedRoute ?? context.decisionRoute ?? context.storedRoute
    recordRoute = routeHint
    recordHasRoute = routeHint !== undefined
  } else {
    const history = context.evaluations ?? context.decisions ?? context.history
    if (!Array.isArray(history)) return null
    const attemptId = context.fixAttemptId ?? finding.fixAttemptId ?? context.attemptId
    const version = context.version ?? context.reviewedVersion ?? finding.reviewedVersion
    let item
    for (let index = history.length - 1; index >= 0; index--) {
      const candidate = history[index]
      if (!isPlainObject(candidate) || candidate.findingId !== finding.findingId) continue
      if (attemptId !== undefined && candidate.fixAttemptId !== undefined
          && candidate.fixAttemptId !== attemptId) continue
      if (version !== undefined && candidate.reviewedVersion !== undefined
          && candidate.reviewedVersion !== version) continue
      item = candidate
      break
    }
    if (!item) return null
    const decision = normalizeDecision(item.decision ?? item)
    if (!decision) return null
    const rawRoute = item.route
    if (Object.hasOwn(item, 'route')) {
      if (rawRoute === null) {
        return { decision, route: null, unavailable: false }
      }
      try {
        recordRoute = normalizeRoute(rawRoute, 'context.evaluation.route')
        recordHasRoute = true
      } catch {
        return { decision, route: null, unavailable: true }
      }
    } else {
      if (STOP_REASONS.has(decision.reason)) return { decision, route: null, unavailable: false }
      return { decision, routeFromLevel: decision.toLevel, hasLevelOnly: true }
    }
  }

  let storedRoute = null
  if (recordHasRoute) {
    if (recordRoute === null) return { decision: normalizeDecision(explicit), route: null, unavailable: false }
    const normalized = normalizeRoute(recordRoute, 'context.route')
    const exact = records.find(record => routeKey(record.route) === routeKey(normalized))
    if (!exact) return { decision: normalizeDecision(explicit), route: null, unavailable: true }
    storedRoute = { ...exact.route }
  }
  const decision = normalizeDecision(explicit)
  if (storedRoute === null && !STOP_REASONS.has(decision.reason)) {
    storedRoute = records.find(record => record.route.level === decision.toLevel)?.route ?? null
    if (storedRoute === null) return { decision, route: null, unavailable: true }
  }
  return { decision, route: storedRoute, unavailable: false }
}

function routeAtLevel(records, level) {
  return [...records]
    .filter(record => record.route.level === level)
    .sort((left, right) => left.index - right.index)
}

function uniqueRecords(records) {
  const seen = new Set()
  return records.filter(record => {
    if (seen.has(record.key)) return false
    seen.add(record.key)
    return true
  })
}

function routeIsHigh(route) {
  return route.level > AUTOMATIC_CEILING
}

/**
 * Decide the route for one finding. It is pure: it neither writes counters nor
 * mutates routes, settings, finding or context.
 */
export function explainRouteDecision(input) {
  if (!isPlainObject(input)) fail('INVALID_FIELD', 'input')
  const { finding: rawFinding, routes: rawRoutes, settings: rawSettings, context: rawContext = {} } = input
  const settings = normalizeSettings(rawSettings)
  const finding = normalizeFinding(rawFinding)
  if (!isPlainObject(rawContext)) fail('INVALID_FIELD', 'context')
  const context = rawContext
  const { records, excluded } = normalizeRoutes(rawRoutes)

  const contextBase = readContextRoute(context.baseRoute, records)
  const contextCurrentInput = context.currentRoute ?? context.previousRoute ?? context.route
  const contextCurrent = readContextRoute(contextCurrentInput, records)
  const isRepeat = REPEATED_CORRECTION.has(finding.classification)

  const firstLevel = contextBase?.level
    ?? context.baseLevel
    ?? finding.previousLevel
    ?? records[0]?.route.level
    ?? 0
  if (!LEVELS.has(firstLevel)) fail('INVALID_FIELD', 'context.baseLevel')
  const repeatLevel = context.previousLevel
    ?? contextCurrent?.level
    ?? finding.previousLevel
    ?? contextBase?.level
    ?? context.baseLevel
    ?? records[0]?.route.level
    ?? 0
  if (!LEVELS.has(repeatLevel)) fail('INVALID_FIELD', 'context.previousLevel')
  const fromLevel = isRepeat ? repeatLevel : firstLevel

  const proofMissing = finding.proofMissing
    || context.proofAvailable === false
    || context.proofRefMissing === true
    || context.proofMissing === true
    || context.dependencyMissing === true
    || context.missingDependency === true
    || context.blockedByDependency === true
  const demonstratedDifficulty = context.demonstratedDifficulty === true
    || (typeof context.demonstratedDifficulty === 'string' && context.demonstratedDifficulty.length > 0)
    || (isPlainObject(context.demonstratedDifficulty) && Object.keys(context.demonstratedDifficulty).length > 0)
  const explicitRequest = context.explicitRequest === true
  const diagnosed = Boolean(context.architecturalDiagnosis || context.diagnosis || context.diagnosed)
  const alternativeUsed = context.alternativeAttemptUsed === true
    || context.differentApproachUsed === true
    || context.alternativeUsed === true
  const stalledRounds = context.consecutiveStalledRounds ?? context.stalledRounds ?? 0
  if (!Number.isSafeInteger(stalledRounds) || stalledRounds < 0)
    fail('INVALID_FIELD', 'context.stalledRounds')

  const budgets = isPlainObject(context.budget) ? context.budget : {}
  const readContext = key => (Object.hasOwn(context, key) ? context[key] : budgets[key])
  const budgetArgs = {
    settings: settings.budgetSettings,
    spent: readContext('spent'),
    reserved: readContext('reserved'),
    elapsedMinutes: readContext('elapsedMinutes'),
    workerStarts: readContext('workerStarts')
  }

  const details = {
    findingId: finding.findingId,
    proofRef: finding.proofRef,
    estimate: null,
    budget: null,
    excluded,
    constraints: {
      mode: settings.mode,
      category: context.category ?? null,
      risk: context.risk ?? null,
      round: context.round ?? context.currentRound ?? finding.round ?? null,
      maxRounds: settings.maxRounds,
      fixPassUsed: context.fixPass ?? context.fixPassesUsed ?? 0,
      maxFixPasses: settings.maxFixPasses,
      attemptsUsed: context.attemptsForFinding ?? context.observedAttemptsForCanonicalId
        ?? context.fixAttempts ?? context.priorInterventions?.length
        ?? (Array.isArray(context.attempts) ? context.attempts.length : context.attempts)
        ?? 0,
      maxFixAttemptsPerFinding: settings.maxFixAttemptsPerFinding,
      stalledRounds,
      maxStalledRounds: settings.maxStalledRounds,
      demonstratedDifficulty,
      explicitRequest,
      diagnosed,
      alternativeUsed,
      h1h2AlreadyPromoted: isPromotedIncident(context, finding),
      regressionTestRequired: settings.requireRegressionTests && finding.classification === 'introduced'
    }
  }

  const result = (route, decision, extra = {}) => ({
    route: copyRoute(route),
    decision: { reason: decision.reason, fromLevel: decision.fromLevel, toLevel: decision.toLevel },
    ...details,
    ...extra
  })
  const stopped = (reason, from = fromLevel, to = from, extra = {}) =>
    result(null, { reason, fromLevel: from, toLevel: to }, extra)

  // A recorded evaluation of the same (findingId, fixAttemptId, version) is
  // returned once and never promoted a second time. A revoked route fails
  // closed instead of being silently reused.
  const reused = recordedDecision(context, finding, records)
  if (reused) {
    if (reused.unavailable) return stopped('recorded_route_unavailable')
    let route = reused.route ?? null
    if (reused.hasLevelOnly) {
      route = routeAtLevel(records, reused.routeFromLevel)[0]?.route ?? null
      if (!route) return stopped('recorded_route_unavailable')
    }
    return result(route, reused.decision)
  }

  if (!settings.enabled) return stopped('review_loop_disabled')
  if (!settings.autoFix) return stopped('auto_fix_disabled')
  if (context.audit === true) return stopped('audit_read_only')

  if (WITHOUT_ROUTE.has(finding.classification)) {
    return stopped(WITHOUT_ROUTE.get(finding.classification))
  }
  const blocking = finding.severity === 'P0'
    || settings.blockingSeverities.includes(finding.severity)
  if (!blocking) return stopped('non_blocking_finding')
  if (proofMissing) return stopped('diagnosis_required')

  const round = context.round ?? context.currentRound ?? finding.round
  if (round !== undefined) {
    if (!Number.isSafeInteger(round) || round < 0) fail('INVALID_FIELD', 'context.round')
    if (round >= settings.maxRounds) return stopped('round_limit')
  }
  const usedFixPasses = context.fixPass ?? context.fixPassesUsed ?? 0
  if (!Number.isSafeInteger(usedFixPasses) || usedFixPasses < 0)
    fail('INVALID_FIELD', 'context.fixPass')
  if (usedFixPasses >= settings.maxFixPasses) return stopped('fix_pass_limit')

  const attemptsUsed = details.constraints.attemptsUsed
  if (!Number.isSafeInteger(attemptsUsed) || attemptsUsed < 0)
    fail('INVALID_FIELD', 'context.attemptsForFinding')
  if (attemptsUsed >= settings.maxFixAttemptsPerFinding) return stopped('finding_attempt_limit')
  const assignedNow = context.alreadyAssignedThisPass === true
    || context.assignedInCurrentPass === true
    || context.alreadyAssignedInPass === true
    || (Array.isArray(context.currentPassAssignments)
      && finding.findingId !== null && context.currentPassAssignments.includes(finding.findingId))
  if (assignedNow) return stopped('one_attempt_per_pass')

  if (isRepeat && stalledRounds > settings.maxStalledRounds) return stopped('stalled_stop')

  // Budgets independent of a specific route are checked first. A route
  // specific estimate, when supplied, is checked before dispatching that route.
  const preBudget = checkBudget(budgetArgs)
  details.budget = preBudget
  if (!preBudget.allowed) return stopped(preBudget.reason)

  const authorizedForCurrentStage = route =>
    !routeIsHigh(route) || explicitRequest || (isRepeat && demonstratedDifficulty)

  const budgetForRecord = record => {
    let estimate
    let hasEstimate = false
    if (Object.hasOwn(context, 'estimates') && isPlainObject(context.estimates)
        && Object.hasOwn(context.estimates, record.key)) {
      estimate = context.estimates[record.key]
      hasEstimate = true
    } else if (typeof context.estimateForRoute === 'function') {
      estimate = context.estimateForRoute({ ...record.route }, { ...finding })
      hasEstimate = estimate !== undefined
    } else {
      estimate = readContext('estimate')
      hasEstimate = estimate !== undefined
    }
    if (!hasEstimate) return { check: preBudget, estimate: null, hasEstimate: false }
    const check = checkBudget({ ...budgetArgs, estimate })
    return { check, estimate, hasEstimate: true }
  }

  const choose = (candidates, reason, from = fromLevel, toFor = route => route.level) => {
    let firstDenied = null
    for (const record of candidates) {
      const checked = budgetForRecord(record)
      if (!checked.check.allowed) {
        firstDenied ??= checked.check.reason
        excluded.push({ route: { ...record.route }, reason: checked.check.reason })
        continue
      }
      if (checked.hasEstimate) details.estimate = checked.estimate
      details.budget = checked.check
      return result(record.route, {
        reason,
        fromLevel: from,
        toLevel: toFor(record.route)
      })
    }
    if (firstDenied !== null) details.budget = { allowed: false, reason: firstDenied }
    return stopped(firstDenied ?? 'budget_exhausted', from, from)
  }

  // Fixed profiles retain the configured role, effort and level even after a
  // failed correction. Missing fixed routes suspend instead of inventing one.
  if (settings.mode === 'fixed') {
    const fixedCandidates = []
    if (contextBase) fixedCandidates.push(contextBase)
    else if (contextCurrent) fixedCandidates.push(contextCurrent)
    else if (records[0]) fixedCandidates.push(records[0].route)
    const fixed = fixedCandidates.find(route =>
      records.some(record => routeKey(record.route) === routeKey(route)))
    if (!fixed) return stopped('routes_exhausted')
    if (!authorizedForCurrentStage(fixed)) {
      excluded.push({ route: { ...fixed }, reason: 'promotion_not_authorized' })
      return stopped('promotion_not_authorized')
    }
    const record = records.find(item => routeKey(item.route) === routeKey(fixed))
    return choose([record], 'fixed_mode', fromLevel, () => fixed.level)
  }

  if (isRepeat && context.sameFixEvaluated === true) {
    const unchanged = (contextCurrent && records.find(record => record.key === routeKey(contextCurrent)))
      ?? routeAtLevel(records, fromLevel)[0]
    if (!unchanged) return stopped('decision_reused')
    return result(unchanged.route, { reason: 'decision_reused', fromLevel, toLevel: unchanged.route.level })
  }

  let requestedTarget = null
  let requestedReason = 'explicit_request'
  if (context.requestedLevel !== undefined) {
    if (!LEVELS.has(context.requestedLevel)) fail('INVALID_FIELD', 'context.requestedLevel')
    const highAllowed = explicitRequest || (isRepeat && demonstratedDifficulty)
    if (context.requestedLevel > AUTOMATIC_CEILING && !highAllowed) {
      return stopped('promotion_not_authorized', fromLevel, fromLevel)
    }
    const target = records.find(record => record.route.level === context.requestedLevel)
    if (!target) return stopped('route_unavailable', fromLevel, fromLevel)
    requestedTarget = target
    requestedReason = explicitRequest
      ? 'explicit_request'
      : routeIsHigh(target.route)
        ? 'demonstrated_difficulty'
        : isRepeat ? 'unresolved_same_finding' : (FIRST_REASONS[finding.classification] ?? 'base_route')
  }

  if (isRepeat && isPromotedIncident(context, finding)) {
    const unchanged = (contextCurrent && records.find(record => record.key === routeKey(contextCurrent)))
      ?? routeAtLevel(records, fromLevel)[0]
    if (!unchanged) return stopped('h1h2_already_promoted', fromLevel, fromLevel)
    return result(unchanged.route, {
      reason: 'h1h2_already_promoted',
      fromLevel,
      toLevel: unchanged.route.level
    })
  }

  const currentRecord = contextCurrent
    ? records.find(record => record.key === routeKey(contextCurrent))
    : routeAtLevel(records, fromLevel)[0]
  const sameWorkerIdentity = (left, right) =>
    left.provider === right.provider && left.model === right.model && left.effort === right.effort
  const excludeNominalDuplicates = reference => {
    for (const record of records) {
      if (record.key === reference.key || !sameWorkerIdentity(record.route, reference.route)) continue
      if (!excluded.some(item => routeKey(item.route) === record.key)) {
        excluded.push({ route: { ...record.route }, reason: 'not_more_capable' })
      }
    }
  }

  if (!isRepeat) {
    if (requestedTarget) return choose([requestedTarget], requestedReason)
    const candidates = []
    if (contextBase) {
      const exact = records.find(record => record.key === routeKey(contextBase))
      if (exact) candidates.push(exact)
      else excluded.push({ route: { ...contextBase }, reason: 'not_authorized' })
    }
    for (const record of routeAtLevel(records, firstLevel)) {
      if (!candidates.some(candidate => candidate.key === record.key)) candidates.push(record)
    }
    if (candidates.length === 0) {
      if (records.length === 0) return stopped('routes_exhausted')
      const hasHigher = records.some(record => record.route.level > firstLevel)
      return stopped(hasHigher ? 'promotion_not_authorized' : 'routes_exhausted')
    }
    const preferred = candidates[0]
    if (!authorizedForCurrentStage(preferred.route)
        && !candidates.some(candidate => authorizedForCurrentStage(candidate.route))) {
      for (const record of records) {
        excluded.push({ route: { ...record.route }, reason: 'promotion_not_authorized' })
      }
      return stopped('promotion_not_authorized')
    }
    const isAlternative = contextBase !== null && routeKey(preferred.route) !== routeKey(contextBase)
    const reason = isAlternative ? 'same_level_alternative' : (FIRST_REASONS[finding.classification] ?? 'base_route')
    for (const record of records) {
      if (!candidates.some(candidate => candidate.key === record.key)) {
        excluded.push({
          route: { ...record.route },
          reason: record.route.level === firstLevel ? 'same_level_alternative_not_selected' : 'above_base_level'
        })
      }
    }
    return choose(candidates, reason, firstLevel)
  }

  // Repeated correction after a failed attempt.
  if (requestedTarget) return choose([requestedTarget], requestedReason)

  if (!currentRecord) {
    const alternatives = routeAtLevel(records, fromLevel)
      .filter(record => !contextCurrent || record.key !== routeKey(contextCurrent))
    if (alternatives.length === 0) return stopped('routes_exhausted')
    for (const record of records) {
      if (!alternatives.some(alternative => alternative.key === record.key)) {
        excluded.push({ route: { ...record.route }, reason: 'not_same_level_alternative' })
      }
    }
    return choose(alternatives, 'same_level_alternative')
  }

  if (stalledRounds === settings.maxStalledRounds) {
    if (!diagnosed) return stopped('architectural_diagnosis_required')
    if (alternativeUsed) return stopped('stalled_stop')
    excludeNominalDuplicates(currentRecord)

    if (demonstratedDifficulty) {
      const higher = records
        .filter(record => record.route.level > currentRecord.route.level
          && record.key !== currentRecord.key
          && !sameWorkerIdentity(record.route, currentRecord.route)
          && authorizedForCurrentStage(record.route))
        .sort((left, right) => left.route.level - right.route.level || left.index - right.index)
      for (const record of records) {
        if (!higher.some(candidate => candidate.key === record.key)
            && record.route.level > currentRecord.route.level
            && !excluded.some(item => routeKey(item.route) === record.key)) {
          excluded.push({ route: { ...record.route }, reason: authorizedForCurrentStage(record.route)
            ? 'not_selected' : 'promotion_not_authorized' })
        }
      }
      if (higher.length > 0) {
        return choose(higher, 'demonstrated_difficulty_after_diagnosis')
      }
    }

    // A diagnosis permits at most one different-approach attempt with the
    // current-level authorized route; it does not by itself buy a promotion.
    const alternatives = uniqueRecords([
      currentRecord,
      ...routeAtLevel(records, currentRecord.route.level)
    ])
    for (const record of records) {
      if (!alternatives.some(alternative => alternative.key === record.key)
          && !excluded.some(item => routeKey(item.route) === record.key)) {
        excluded.push({ route: { ...record.route }, reason: 'architectural_alternative_not_selected' })
      }
    }
    return choose(alternatives, 'architectural_alternative')
  }

  // Normal repeated failure: prefer the next supported effort of the same
  // provider and model, then the configured recovery order, never inventing a
  // route or jumping to an unauthorized high level.
  excludeNominalDuplicates(currentRecord)
  const afterCurrent = records.filter(record => record.index > currentRecord.index
    && record.key !== currentRecord.key
    && !sameWorkerIdentity(record.route, currentRecord.route)
    && record.route.level >= fromLevel)
  const higherRecovery = records.filter(record => record.route.level > fromLevel
    && record.key !== currentRecord.key
    && !sameWorkerIdentity(record.route, currentRecord.route))
    .sort((left, right) => left.route.level - right.route.level || left.index - right.index)
  const sameModelHigherEffort = records
    .filter(record => record.key !== currentRecord.key
      && record.route.provider === currentRecord.route.provider
      && record.route.model === currentRecord.route.model
      && record.route.effort !== currentRecord.route.effort
      && record.route.level > currentRecord.route.level)
    .sort((left, right) => left.route.level - right.route.level || left.index - right.index)
  const byPreference = uniqueRecords([
    ...sameModelHigherEffort,
    ...afterCurrent,
    ...higherRecovery
  ])

  const allowed = []
  for (const record of byPreference) {
    if (authorizedForCurrentStage(record.route)) allowed.push(record)
    else excluded.push({ route: { ...record.route }, reason: 'promotion_not_authorized' })
  }
  if (allowed.length === 0) {
    const forbidden = byPreference.some(record => !authorizedForCurrentStage(record.route))
    return stopped(forbidden ? 'promotion_not_authorized' : 'routes_exhausted')
  }
  for (const record of records) {
    if (!allowed.some(candidate => candidate.key === record.key)
        && !excluded.some(item => routeKey(item.route) === record.key)) {
      excluded.push({
        route: { ...record.route },
        reason: record.route.level <= fromLevel ? 'not_more_capable' : 'not_selected'
      })
    }
  }
  const chosen = allowed[0]
  const reason = routeIsHigh(chosen.route)
    ? (explicitRequest ? 'explicit_request' : 'demonstrated_difficulty')
    : 'unresolved_same_finding'
  return choose(allowed, reason)
}

export function decideRoute(input) {
  const detailed = explainRouteDecision(input)
  return { route: detailed.route, decision: detailed.decision }
}
