// Deterministic Smart Delegation decision engine.
// Pure module: no I/O, clocks, randomness, remote models or side effects.

import {
  SMART_SCHEMA_VERSION,
  canReserveWorker,
  routesEqual,
  validateBudgetSnapshot,
  validateDecision,
  validateHostInput,
  validateRoute,
  validateSmartConfig,
  validateSmartInput
} from './contracts.mjs'

const MAX_SAFE = Number.MAX_SAFE_INTEGER
const RELIABLE_SUCCESS = 0.6
const RELIABLE_AUTONOMOUS = 0.5

function fail(code) {
  throw Object.assign(new Error(code), { code })
}

function unique(values) {
  return [...new Set(values.filter(Boolean))]
}

function clampSafe(value) {
  return value > MAX_SAFE ? MAX_SAFE : value < -MAX_SAFE ? -MAX_SAFE : value
}

function scoreOf(input) {
  return Math.max(
    input.complexity + input.risk + input.uncertainty,
    input.risk === 2 ? 4 : 0
  )
}

// newContextTokens represents the additional input still to read. Data already
// in the chat must not be subtracted a second time.
function netContextTokens(input) {
  const estimates = input.estimates
  if (!estimates?.newContextTokens || estimates.newContextTokens.low === null) return null
  const coordination = estimates.coordinationTokens
  const report = estimates.reportTokens
  const verification = estimates.verificationTokens
  if (![coordination, report, verification].every(Number.isSafeInteger)) return null
  return clampSafe(
    estimates.newContextTokens.low - coordination - report - verification
  )
}

function confidenceFor(net, input) {
  if (net !== null) return 'estimated'
  return (input.estimates?.repetitiveOperations ?? 0) >= 5 ? 'low' : 'unknown'
}

function routeKey(route) {
  return `${route.provider}/${route.model}/${route.effort}`
}

function providerOf(row) {
  if (typeof row?.provider === 'string' && row.provider) return row.provider
  if (typeof row?.model === 'string' && row.model.includes('/')) {
    return row.model.slice(0, row.model.indexOf('/'))
  }
  return 'openai'
}

function historyRows(history, scope) {
  if (!history || typeof history !== 'object') return []
  if (Array.isArray(history)) return scope === 'local' ? history : []
  const value = history[scope]
  if (Array.isArray(value)) return value
  if (Array.isArray(value?.rows)) return value.rows
  if (scope === 'local' && Array.isArray(history.rows)) return history.rows
  return []
}

function rowLevel(row) {
  if (Number.isInteger(row?.score)) return row.score
  if (Number.isInteger(row?.level)) return row.level
  return null
}

function expectedPhase(input) {
  if (input.operation === 'review' || input.role === 'review') return 'review'
  if (input.operation === 'test' || input.role === 'test') return 'test'
  return 'development'
}

function matchesHistory(row, input, route, level) {
  if (!row || typeof row !== 'object') return false
  if (row.role !== input.role) return false
  if ((row.category ?? 'general') !== input.category) return false
  if (row.risk !== input.risk) return false
  if (rowLevel(row) !== level) return false
  if (providerOf(row) !== route.provider || row.model !== route.model
      || row.effort !== route.effort) return false
  if (row.stage !== undefined && row.stage !== 'initial') return false
  if (row.phase !== undefined && row.phase !== expectedPhase(input)) return false
  if (!Number.isFinite(row.samples) || row.samples <= 0) return false
  return true
}

function exactHistoryRow(rows, input, route, level) {
  // Summaries are already aggregated; if a caller repeats identical rows, use
  // the largest single row rather than summing the duplicate populations.
  return rows.filter(row => matchesHistory(row, input, route, level))
    .sort((a, b) => b.samples - a.samples)[0] ?? null
}

function minSamplesFor(history) {
  const value = history?.minSamples
  return Number.isInteger(value) && value > 0 ? value : 5
}

function historicalAssessment(history, input, route, level) {
  const local = exactHistoryRow(historyRows(history, 'local'), input, route, level)
  const global = exactHistoryRow(historyRows(history, 'global'), input, route, level)
  const minimum = minSamplesFor(history)
  // Prefer one sufficient local population. Otherwise use one global
  // population. Never add local and global counts together.
  let row = local && local.samples >= minimum ? local : null
  let source = row ? 'project' : null
  if (!row && global && global.samples >= minimum) {
    row = global
    source = 'global'
  }
  if (!row) return {sufficient: false, reliable: true, source: null, samples: 0}
  const sampled = row.samples
  const success = Number.isFinite(row.successEstimate)
    ? row.successEstimate
    : Number.isFinite(row.success)
      ? row.success
      : ((row.autonomous ?? 0) + (row.assisted ?? 0) + 1) / (sampled + 2)
  const autonomous = Number.isFinite(row.estimate)
    ? row.estimate
    : ((row.autonomous ?? 0) + 1) / (sampled + 2)
  return {
    sufficient: true,
    reliable: success >= RELIABLE_SUCCESS && autonomous >= RELIABLE_AUTONOMOUS,
    source,
    samples: sampled,
    successEstimate: success,
    autonomousEstimate: autonomous
  }
}

function historyPreferredRoute(history, routes) {
  const preferred = history?.recommendedRoute ?? history?.route
    ?? history?.feedback?.route ?? null
  if (!preferred) return null
  try {
    validateRoute(preferred)
  } catch {
    return null
  }
  return routes.find(route => routesEqual(route, preferred)) ?? null
}

function preferredLevel(history) {
  const value = history?.recommendedLevel ?? history?.feedback?.level ?? history?.level
  return Number.isInteger(value) && value >= 0 && value <= 7 ? value : null
}

function reliableRoutes(context, input, routes, level) {
  const assessed = routes.map(route => ({
    route,
    history: historicalAssessment(context.history, input, route, level)
  }))
  // A saving estimate never promotes a route shown to be unreliable. A
  // route with insufficient history remains a candidate; observed
  // reliability takes precedence over the caller's cost ordering.
  const reliable = assessed.filter(item => item.history.reliable)
  const observedReliable = reliable.filter(item => item.history.sufficient)
  const unobserved = reliable.filter(item => !item.history.sufficient)
  const preferred = historyPreferredRoute(context.history, reliable.map(item => item.route))
  if (preferred) {
    const chosen = reliable.find(item => routesEqual(item.route, preferred))
    if (chosen) return [chosen.route, ...reliable.filter(item => item !== chosen).map(item => item.route)]
  }
  return [...observedReliable, ...unobserved].map(item => item.route)
}

function costsFromHistory(history, action) {
  const raw = history?.estimatedCosts ?? history?.costs ?? history?.cost
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const currency = typeof raw.currency === 'string' && /^[A-Z]{3}$/.test(raw.currency)
    ? raw.currency : null
  const amount = value => Number.isFinite(value) && value >= 0 ? value : null
  const external = amount(raw.external)
  const supervision = amount(raw.supervision)
  if (currency === null) {
    if (external !== null || supervision !== null) return undefined
    return {currency: null, external: null, supervision: null, complete: false}
  }
  const estimate = {
    currency,
    external,
    supervision,
    complete: external !== null && supervision !== null
  }
  if (action === 'delegate' && raw.routes && typeof raw.routes === 'object') {
    // Per-route costs are optional and sanitized by the caller: malformed
    // entries cannot leak arbitrary objects into the Decision.
  }
  return estimate
}

function deriveId(base, suffix) {
  const tail = '_' + suffix
  return base.slice(0, 128 - tail.length) + tail
}

function makeDecision(base, fields, context) {
  const value = {...base, ...fields}
  if (value.action !== 'blocked') {
    const estimatedCosts = costsFromHistory(context.history, value.action)
    if (estimatedCosts) value.estimatedCosts = estimatedCosts
  }
  validateDecision(value)
  return value
}

function blockedDecision(base, reasons, context) {
  return makeDecision(base, {
    action: 'blocked',
    reasons: unique(reasons),
    level: null,
    route: null,
    estimatedNetContextTokens: null,
    confidence: 'unknown',
    reportTokenLimit: null
  }, context)
}

function directDecision(base, reasons, net, confidence, context) {
  return makeDecision(base, {
    action: 'direct',
    reasons: unique(reasons),
    level: null,
    route: null,
    estimatedNetContextTokens: net,
    confidence,
    reportTokenLimit: null
  }, context)
}

function budgetFor(context, input, base) {
  if (context.host.capabilities.parallel <= 0) {
    return {blocked: blockedDecision(base, ['concurrency_exhausted'], context)}
  }
  if (!context.budget) {
    return {remaining: context.config.maxWorkersPerRequest, blocked: null}
  }
  validateBudgetSnapshot(context.budget)
  if (context.budget.requestGroupId !== input.requestGroupId) fail('INVALID_RELATION')
  const remaining = context.budget.limits.maxWorkersPerRequest
    - context.budget.used.reservedWorkers
  const newWave = context.budget.used.wavesStarted === 0
  const check = canReserveWorker(context.budget, {newWave})
  if (!check.allowed) {
    return {remaining, blocked: blockedDecision(base, [check.reason], context)}
  }
  return {remaining, blocked: null}
}

function splitDecision(base, input, context, routes, net, remaining) {
  const workerCount = Math.min(2, remaining)
  const collectRoute = routes[0]
  const verifyRoute = workerCount > 1 && routes.length > 1 ? routes[1] : collectRoute
  const collectId = deriveId(input.unitId, 'collect')
  const verifyId = deriveId(input.unitId, 'verify')
  const synthesisId = deriveId(input.unitId, 'synthesis')
  const collectNet = net === null ? null : workerCount === 1 ? net : clampSafe(Math.floor(net * 3 / 5))
  const verifyNet = net === null ? null : workerCount === 1 ? null : clampSafe(net - collectNet)
  const units = [{
    unitId: collectId,
    kind: 'worker',
    role: input.role,
    category: input.category,
    complexity: Math.max(0, input.complexity - 1),
    risk: input.risk,
    uncertainty: 0,
    independent: false,
    dependsOn: [],
    action: 'delegate',
    route: {...collectRoute},
    reportTokenLimit: context.config.maxReportTokens,
    estimatedNetContextTokens: collectNet
  }]
  if (workerCount > 1) {
    units.push({
      unitId: verifyId,
      kind: 'worker',
      role: 'test',
      category: 'integration-test',
      complexity: 1,
      risk: input.risk,
      uncertainty: 0,
      independent: true,
      dependsOn: [collectId],
      action: 'delegate',
      route: {...verifyRoute},
      reportTokenLimit: context.config.maxReportTokens,
      estimatedNetContextTokens: verifyNet
    })
  }
  if (context.resolveWorker) {
    for (const unit of units) {
      const resolved = context.resolveWorker(unit)
      const [route] = reliableRoutes(context, unit, resolved.routes, resolved.level)
      if (!route) return blockedDecision(base,['no_safe_route'],context)
      if (route.provider !== 'openai' && (!input.permissions.externalSend || !context.host.permissions.externalSend))
        return blockedDecision(base,['consent_missing'],context)
      unit.route = {...route}
    }
  }
  units.push({
    unitId: synthesisId,
    kind: 'synthesis',
    role: 'supervisor',
    category: input.category,
    complexity: input.complexity,
    risk: input.risk,
    uncertainty: 0,
    independent: false,
    dependsOn: units.map(unit => unit.unitId),
    action: 'direct',
    route: null,
    reportTokenLimit: null,
    estimatedNetContextTokens: null
  })
  return makeDecision(base, {
    action: 'split',
    reasons: ['separable_heavy_collection'],
    level: null,
    route: null,
    units,
    estimatedNetContextTokens: net,
    confidence: confidenceFor(net, input),
    reportTokenLimit: null
  }, context)
}

export function decideSmart(input, context) {
  validateSmartInput(input)
  if (!context || typeof context !== 'object' || Array.isArray(context)) fail('INVALID_FIELD')
  validateSmartConfig(context.config)
  validateHostInput(context.host)
  if (!Array.isArray(context.routes)) fail('INVALID_FIELD')
  const routes = context.routes.map(route => {
    validateRoute(route)
    return {...route}
  })
  if (new Set(routes.map(routeKey)).size !== routes.length) fail('DUPLICATE_ID')
  if (context.budget !== undefined) validateBudgetSnapshot(context.budget)

  const score = scoreOf(input)
  const net = netContextTokens(input)
  const threshold = context.config.minNetContextTokens
  const remaining = context.budget
    ? context.budget.limits.maxWorkersPerRequest - context.budget.used.reservedWorkers
    : context.config.maxWorkersPerRequest
  const base = {
    schemaVersion: SMART_SCHEMA_VERSION,
    score,
    workerBudgetRemaining: remaining,
    threshold
  }

  // 1. A plan-only request never opens a worker.
  if (input.requestedAction === 'plan_only' || input.operation === 'plan') {
    return directDecision(base, ['plan_only'], net, confidenceFor(net, input), context)
  }

  const repetitive = (input.estimates?.repetitiveOperations ?? 0) >= 5
  const heavy = repetitive || (input.estimates?.fileCount ?? 0) >= 10
    || (input.estimates?.newContextTokens?.low ?? 0) >= 10000
  const automaticSplit = input.isolatable && input.complexity >= 2 && heavy
    && (net === null || net >= threshold)
    && input.operation !== 'modify' && input.role !== 'review'
  const requestedWorker = ['delegate', 'split'].includes(input.requestedAction)
    || input.independent
    || (net !== null && net >= threshold)
    || (repetitive && net === null) || automaticSplit
  const externalOnly = routes.length > 0 && routes.every(route => route.provider !== 'openai')
  const externalDenied = !context.host.permissions.externalSend || !input.permissions.externalSend

  // 2. Safety, consent and policy are checked before selecting or transmitting
  // context. Reasons are stable and ordered.
  const safety = []
  if (input.risk === 2 && !context.host.permissions.sensitiveTrusted) safety.push('risk_exceeds_limit')
  if (!context.host.permissions.supervisorApproved) safety.push('supervisor_not_allowed')
  if (!context.config.enabled) safety.push('policy_denied')
  if (input.operation === 'modify' && (!input.permissions.write || !context.host.capabilities.canWrite)) {
    safety.push('action_forbidden')
  }
  if (input.operation === 'inspect' && !context.host.capabilities.canRead) {
    safety.push('action_forbidden')
  }
  if (requestedWorker && !context.host.capabilities.canDelegate) safety.push('policy_denied')
  if (requestedWorker && context.host.chat.identity === 'unknown') safety.push('unknown_identity')
  if (requestedWorker && externalDenied && externalOnly) safety.push('consent_missing')
  if (safety.length) return blockedDecision(base, safety, context)

  // 3. An explicit prohibition on delegation stays direct unless independence
  // makes a dedicated worker mandatory.
  if (!input.permissions.delegation) {
    if (requestedWorker) {
      return blockedDecision(base, ['delegation_forbidden_conflict'], context)
    }
    return directDecision(base, ['no_delegation_or_change'], net, confidenceFor(net, input), context)
  }

  if (input.requestedAction === 'direct' && !input.independent) {
    return directDecision(base, ['short_request'], net, confidenceFor(net, input), context)
  }

  if (input.independent) {
    if (!input.permissions.independentReview || !context.host.capabilities.canIsolate
        || !context.host.capabilities.canReview) {
      return blockedDecision(base, ['independent_review_required'], context)
    }
    if (!input.isolatable) {
      return blockedDecision(base, ['review_route_missing'], context)
    }
  } else if (!input.isolatable) {
    return directDecision(base, ['needs_full_context'], net, confidenceFor(net, input), context)
  }

  const explicitSplit = input.requestedAction === 'split'
  const explicitDelegate = input.requestedAction === 'delegate'
  const thresholdMet = net !== null && net >= threshold
  const shouldSplit = explicitSplit || automaticSplit
  const unknownBatch = repetitive && net === null

  // 4. Below threshold, with no explicit request or independence requirement,
  // the current chat answers directly.
  if (!shouldSplit && !explicitDelegate && !thresholdMet && !unknownBatch && !input.independent) {
    return directDecision(
      base,
      [net === null ? 'unknown_volume' : 'net_context_below_threshold'],
      net,
      confidenceFor(net, input),
      context
    )
  }

  const budget = budgetFor(context, input, base)
  if (budget.blocked) return budget.blocked
  base.workerBudgetRemaining = budget.remaining
  if (shouldSplit && budget.remaining < 1) {
    return blockedDecision(base, ['worker_budget_exhausted'], context)
  }

  const historyLevel = preferredLevel(context.history)
  let level = historyLevel ?? Math.min(score, 5)
  if (historyLevel === null && unknownBatch && input.risk === 0) level = Math.min(level, 1)
  if (level > 5) level = 5
  if (input.role === 'review' && input.operation === 'review') level = Math.max(level, 4)

  level = context.nativeLevel ?? level
  const usable = reliableRoutes(context, input, routes, level)
  if (!usable.length) {
    if (input.independent) {
      return blockedDecision(base, routes.length ? ['no_safe_route'] : ['review_route_missing'], context)
    }
    if (explicitDelegate || explicitSplit || (requestedWorker && !routes.length)) {
      const unavailable = routes.length === 0 && context.host.routes.length > 0
        && context.host.routes.every(route => route.status !== 'available')
      return blockedDecision(base, [unavailable ? 'unavailable' : 'no_safe_route'], context)
    }
    return directDecision(base, ['no_delegation_benefit'], net, confidenceFor(net, input), context)
  }

  const selectedRoute = usable[0]
  const effectiveChatRoute = context.host.chat.route
  if (!input.independent && context.config.preferCurrentSupervisor
      && effectiveChatRoute && routesEqual(selectedRoute, effectiveChatRoute)
      && !shouldSplit) {
    return directDecision(base, ['route_matches_supervisor'], net, confidenceFor(net, input), context)
  }

  if (shouldSplit) {
    return splitDecision(base, input, context, usable, net, budget.remaining)
  }

  const reasons = []
  if (thresholdMet) {
    if (input.isolatable) reasons.push('isolated_context')
    reasons.push(net === threshold ? 'benefit_meets_threshold' : 'net_context_above_threshold')
  } else if (unknownBatch) {
    reasons.push('repetitive_batch')
  } else if (explicitDelegate) {
    reasons.push('delegation_requested')
  } else if (input.independent) {
    reasons.push('worker_eligible')
  } else {
    reasons.push('worker_eligible')
  }
  return makeDecision(base, {
    action: 'delegate',
    reasons: unique(reasons),
    level,
    route: {...selectedRoute},
    estimatedNetContextTokens: net,
    confidence: confidenceFor(net, input),
    reportTokenLimit: context.config.maxReportTokens
  }, context)
}
