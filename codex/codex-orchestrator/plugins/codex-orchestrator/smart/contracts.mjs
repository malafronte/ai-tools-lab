// Smart Delegation shared wire contracts, version 1.
// Pure module: validation and path calculation perform no I/O and no remote calls.
// Strict field allowlists keep prompts, transcripts, patches and secrets out of
// persisted records. Callers must pseudonymize project, chat and run references.

import { homedir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'

export const SMART_SCHEMA_VERSION = 1
export const SMART_CONTRACT_VERSION = 'smart-delegation-v1'

export const SMART_ACTIONS = Object.freeze(['direct', 'delegate', 'split', 'blocked'])
export const SMART_CONFIDENCES = Object.freeze(['unknown', 'low', 'estimated', 'measured'])
export const SMART_ACTIVATION_MODES = Object.freeze(['invoked', 'session', 'auto'])
export const SMART_ROLES = Object.freeze(['explore', 'develop', 'test', 'debug', 'review', 'docs'])
export const SMART_CATEGORIES = Object.freeze([
  'general', 'coding', 'feature', 'refactor', 'bugfix', 'algorithm',
  'architecture', 'performance', 'security', 'database', 'ui', 'infrastructure',
  'unit-test', 'integration-test', 'documentation', 'analysis',
  'writing', 'creative-writing', 'editing', 'translation', 'documents',
  'presentations', 'spreadsheets', 'graphic-design', 'illustration',
  'image-editing', 'video', 'animation', 'audio', 'multimedia'
])
export const SMART_OPERATIONS = Object.freeze(['inspect', 'modify', 'test', 'review', 'summarize', 'plan'])
export const SMART_REQUESTED_ACTIONS = Object.freeze(['auto', 'direct', 'delegate', 'split', 'plan_only'])
export const SMART_HOST_STATUSES = Object.freeze(['available', 'unavailable', 'unknown'])
export const SMART_CHAT_IDENTITY_STATUSES = Object.freeze(['observed', 'divergent', 'unknown'])
export const SMART_OUTCOMES = Object.freeze([
  'verified', 'failed', 'blocked', 'takeover', 'cancelled', 'unavailable', 'incomplete'
])
export const SMART_VERIFICATION_STATUSES = Object.freeze(['verified', 'failed', 'not_verified'])
export const SMART_COVERAGE_STATUSES = Object.freeze(['complete', 'partial', 'none'])
export const SMART_ESTIMATE_PROVENANCE = Object.freeze([
  'observed_provider', 'orchestrator_runtime', 'input_inventory', 'scenario_assumption', 'none'
])
export const SMART_EVENT_TYPES = Object.freeze(['decided', 'worker_linked', 'finished', 'reconciled'])
export const SMART_BUDGET_STORAGE_STATES = Object.freeze(['writable', 'read_only', 'unavailable'])
export const SMART_REVIEW_KINDS = Object.freeze(['native', 'review_loop'])
export const SMART_REVIEW_STATES = Object.freeze([
  'requested', 'running', 'delivered', 'correction_pending', 'completed', 'blocked', 'stopped'
])
export const SMART_ANALYTICS_METHODS = Object.freeze(['A', 'B'])

export const SMART_REASONS = Object.freeze([
  'plan_only',
  'no_delegation_or_change',
  'policy_denied',
  'action_forbidden',
  'risk_exceeds_limit',
  'supervisor_not_allowed',
  'consent_missing',
  'sensitive_data_not_trusted',
  'short_request',
  'answer_already_available',
  'no_delegation_benefit',
  'net_context_below_threshold',
  'net_context_above_threshold',
  'benefit_meets_threshold',
  'unknown_volume',
  'needs_full_context',
  'route_matches_supervisor',
  'independent_review_required',
  'review_route_missing',
  'delegation_forbidden_conflict',
  'separable_heavy_collection',
  'isolated_context',
  'repetitive_batch',
  'worker_eligible',
  'delegation_requested',
  'no_safe_route',
  'unavailable',
  'unknown_identity',
  'identity_mismatch',
  'worker_budget_exhausted',
  'dispatch_wave_exhausted',
  'concurrency_exhausted',
  'budget_unverifiable',
  'already_handled',
  'completed',
  'report_too_long',
  'human_intervention',
  'no_comparison',
  'verification_failed',
  'policy_refusal',
  'cancelled',
  'late_reconciliation'
])

export const SMART_DELEGATE_REASONS = Object.freeze([
  'isolated_context', 'net_context_above_threshold', 'benefit_meets_threshold',
  'repetitive_batch', 'worker_eligible', 'delegation_requested'
])
export const SMART_DIRECT_REASONS = Object.freeze([
  'plan_only', 'no_delegation_or_change', 'short_request', 'answer_already_available',
  'no_delegation_benefit', 'net_context_below_threshold', 'unknown_volume',
  'needs_full_context', 'route_matches_supervisor'
])
export const SMART_SPLIT_REASONS = Object.freeze(['separable_heavy_collection'])
export const SMART_BLOCKED_REASONS = Object.freeze([
  'plan_only', 'no_delegation_or_change', 'policy_denied', 'action_forbidden',
  'risk_exceeds_limit', 'supervisor_not_allowed', 'consent_missing',
  'sensitive_data_not_trusted', 'independent_review_required', 'review_route_missing',
  'delegation_forbidden_conflict', 'no_safe_route', 'unavailable', 'unknown_identity',
  'identity_mismatch', 'worker_budget_exhausted', 'dispatch_wave_exhausted',
  'concurrency_exhausted', 'budget_unverifiable', 'already_handled',
  'no_delegation_benefit', 'net_context_below_threshold'
])

export const DEFAULT_SMART_CONFIG = Object.freeze({
  enabled: false,
  activation: 'invoked',
  minNetContextTokens: 1500,
  maxReportTokens: 600,
  maxWorkersPerRequest: 2,
  maxDispatchWaves: 1,
  chatIndicator: true,
  preferCurrentSupervisor: true
})

export const SMART_EXPORT_COLUMNS = Object.freeze([
  'decisionId', 'requestGroupId', 'projectRef', 'conversationRef',
  'action', 'reasons', 'category', 'role', 'complexity', 'risk', 'uncertainty',
  'level', 'provider', 'model', 'effort', 'setupVersion', 'verification',
  'coverage', 'observedOpenAiTokens', 'referenceOpenAiTokens', 'externalTokens',
  'deltaTokens', 'comparable', 'excludedReason', 'costsByCurrency', 'projectKey'
])

export const SMART_PATH_LAYOUT = Object.freeze({
  orchestrator: 'orchestrator',
  smart: 'orchestrator/smart',
  state: 'orchestrator/smart/state',
  events: 'orchestrator/smart/events',
  locks: 'orchestrator/smart/locks',
  activations: 'orchestrator/smart/activations.json',
  analytics: 'orchestrator/analytics',
  analyticsDb: 'orchestrator/analytics/analytics.db',
  analyticsSettings: 'orchestrator/analytics/settings.json',
  globalConfig: 'orchestrator/config.json'
})

export const PLUGIN_PATHS = Object.freeze({
  contracts: 'smart/contracts.mjs',
  decision: 'smart/decision.mjs',
  store: 'smart/store.mjs',
  cli: 'smart/cli.mjs',
  activation: 'smart/activation.mjs',
  dailySetup: 'setups/daily.json',
  analyticsSmartSource: 'analytics/sources/smart.mjs',
  analyticsSmartMetrics: 'analytics/metrics/smart.mjs',
  analyticsDb: 'analytics/storage/db.mjs',
  analyticsReconcile: 'analytics/correlation/reconcile.mjs',
  analyticsSettings: 'analytics/settings.mjs',
  analyticsQueries: 'analytics/metrics/queries.mjs',
  analyticsEconomics: 'analytics/metrics/economics.mjs',
  analyticsCosts: 'analytics/metrics/costs.mjs',
  analyticsExport: 'analytics/metrics/export.mjs',
  analyticsIndex: 'analytics/index.mjs',
  analyticsHttp: 'analytics/server/http.mjs',
  analyticsDemo: 'analytics/demo.mjs',
  analyticsWeb: 'analytics/web/'
})

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/
const VERSION_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,255}$/
const PROVIDER_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9_.:+-]{0,127}$/
const EFFORT_RE = /^[a-z][a-z0-9_-]{0,31}$/
const CURRENCY_RE = /^[A-Z]{3}$/
const ISO_UTC_RE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/

function check(condition, code = 'INVALID_FIELD') {
  if (!condition) throw Object.assign(new Error(code), { code })
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function fields(input, required, optional = {}) {
  check(isPlainObject(input))
  for (const key of Object.keys(required)) check(Object.hasOwn(input, key), 'MISSING_FIELD')
  for (const key of Object.keys(input)) {
    check(Object.hasOwn(required, key) || Object.hasOwn(optional, key), 'UNKNOWN_FIELD')
    const validator = Object.hasOwn(required, key) ? required[key] : optional[key]
    check(validator(input[key]))
  }
  return true
}

const bool = value => typeof value === 'boolean'
const oneOf = values => value => values.includes(value)
const nullable = validator => value => value === null || validator(value)
const integer = (min, max = Number.MAX_SAFE_INTEGER) =>
  value => Number.isSafeInteger(value) && value >= min && value <= max
const finite = value => typeof value === 'number' && Number.isFinite(value)
const nonNegative = value => finite(value) && value >= 0
const signedFinite = value => finite(value)
const safeAmount = value => finite(value) && value >= 0
const currency = value => typeof value === 'string' && CURRENCY_RE.test(value)
const timestamp = value => typeof value === 'string' && ISO_UTC_RE.test(value)
  && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString() === (value.includes('.') ? value : value.slice(0, -1) + '.000Z')

export function isId(value) {
  return typeof value === 'string' && ID_RE.test(value)
}

// Gli identificativi di progetto e decisione sono già opachi e non possono
// contenere ':'. La chiave composta evita collisioni fra progetti diversi.
function smartDecisionStorageKey(projectKey, decisionId) {
  return `${projectKey}:${decisionId}`
}

function analyticsDecisionIdentity(row) {
  return smartDecisionStorageKey(row?.projectKey ?? row?.projectRef ?? '', row?.decisionId ?? '')
}

function analyticsRequestIdentity(row) {
  return smartDecisionStorageKey(row?.projectKey ?? row?.projectRef ?? '', row?.requestGroupId ?? '')
}

export function isVersionToken(value) {
  return typeof value === 'string' && VERSION_RE.test(value)
}

function listOfUniqueIds(value) {
  return Array.isArray(value) && value.every(isId) && new Set(value).size === value.length
}

function reasonList(value) {
  return Array.isArray(value) && value.length > 0
    && value.every(oneOf(SMART_REASONS)) && new Set(value).size === value.length
}

function routeKey(route) {
  return `${route.provider}/${route.model}/${route.effort}`
}

export function routesEqual(left, right) {
  return Boolean(left && right && left.provider === right.provider
    && left.model === right.model && left.effort === right.effort)
}

function routeParts(value) {
  fields(value, {
    provider: v => typeof v === 'string' && PROVIDER_RE.test(v),
    model: v => typeof v === 'string' && MODEL_RE.test(v),
    effort: v => typeof v === 'string' && EFFORT_RE.test(v)
  })
  return value
}

export function validateRoute(value) {
  return routeParts(value)
}

// Engine catalog IDs use "provider/model" for external routes and a bare model
// for native OpenAI. Stored Smart routes always split provider and model.
export function routeFromModelId(modelId, effort, nativeProvider = 'openai') {
  check(typeof modelId === 'string' && modelId.length > 0 && !modelId.includes('\0'))
  const slash = modelId.indexOf('/')
  const provider = slash === -1 ? nativeProvider : modelId.slice(0, slash)
  const model = slash === -1 ? modelId : modelId.slice(slash + 1)
  const route = { provider, model, effort }
  validateRoute(route)
  return route
}

export function modelIdFromRoute(route) {
  validateRoute(route)
  return route.provider === 'openai' ? route.model : `${route.provider}/${route.model}`
}

export function validateSmartConfig(value) {
  fields(value, {
    enabled: bool,
    activation: oneOf(SMART_ACTIVATION_MODES),
    minNetContextTokens: integer(0, 100000),
    maxReportTokens: integer(100, 4000),
    maxWorkersPerRequest: integer(1, 8),
    maxDispatchWaves: integer(1, 3),
    preferCurrentSupervisor: bool
  }, { chatIndicator: bool })
  return value
}

function hostRoute(value) {
  fields(value, {
    provider: v => typeof v === 'string' && PROVIDER_RE.test(v),
    model: v => typeof v === 'string' && MODEL_RE.test(v),
    effort: v => typeof v === 'string' && EFFORT_RE.test(v),
    status: oneOf(SMART_HOST_STATUSES)
  })
  return value
}

function hostChat(value) {
  fields(value, {
    identity: oneOf(SMART_CHAT_IDENTITY_STATUSES),
    idKnown: bool,
    chatRef: nullable(isId),
    route: nullable(validateRoute),
    configuredRoute: validateRoute
  })
  if (value.idKnown) check(value.chatRef !== null, 'MISSING_FIELD')
  else check(value.chatRef === null)
  if (value.identity === 'unknown') check(value.route === null, 'IDENTITY_MISMATCH')
  else check(value.route !== null, 'MISSING_FIELD')
  if (value.identity === 'observed') check(routesEqual(value.route, value.configuredRoute), 'IDENTITY_MISMATCH')
  if (value.identity === 'divergent') check(!routesEqual(value.route, value.configuredRoute), 'IDENTITY_MISMATCH')
  return value
}

export function validateHostInput(value) {
  fields(value, {
    schemaVersion: v => v === SMART_SCHEMA_VERSION,
    chat: hostChat,
    routes: routes => {
      check(Array.isArray(routes))
      routes.forEach(hostRoute)
      const keys = routes.map(route => `${route.provider}/${route.model}/${route.effort}`)
      check(new Set(keys).size === keys.length)
      return true
    },
    capabilities: capabilities => {
      fields(capabilities, {
        canDelegate: bool,
        canRead: bool,
        canWrite: bool,
        canIsolate: bool,
        canReview: bool,
        parallel: integer(0, 12)
      })
      return true
    },
    permissions: permissions => {
      fields(permissions, {
        externalSend: bool,
        supervisorApproved: bool,
        sensitiveTrusted: bool,
        sessionConsent: bool,
        automationAllowed: bool
      })
      return true
    }
  })
  return value
}

const tokenRange = value => {
  fields(value, {
    low: nullable(integer(0)),
    high: nullable(integer(0))
  })
  if (value.low !== null && value.high !== null) check(value.low <= value.high)
  return true
}

const estimateFields = {
  newContextTokens: value => value === null || tokenRange(value),
  alreadyInChatTokens: nullable(integer(0)),
  coordinationTokens: nullable(integer(0)),
  reportTokens: nullable(integer(0)),
  verificationTokens: nullable(integer(0)),
  repetitiveOperations: nullable(integer(0)),
  fileCount: nullable(integer(0))
}

function estimates(value) {
  check(isPlainObject(value))
  for (const key of Object.keys(value)) {
    check(Object.hasOwn(estimateFields, key), 'UNKNOWN_FIELD')
    check(estimateFields[key](value[key]))
  }
  return true
}

export function validateSmartInput(value) {
  fields(value, {
    schemaVersion: v => v === SMART_SCHEMA_VERSION,
    unitId: isId,
    requestGroupId: isId,
    role: oneOf(SMART_ROLES),
    category: oneOf(SMART_CATEGORIES),
    complexity: integer(0, 3),
    risk: integer(0, 2),
    uncertainty: integer(0, 2),
    independent: bool,
    operation: oneOf(SMART_OPERATIONS),
    requestedAction: oneOf(SMART_REQUESTED_ACTIONS),
    isolatable: bool,
    permissions: permissions => {
      fields(permissions, {
        delegation: bool,
        write: bool,
        externalSend: bool,
        independentReview: bool
      })
      return true
    },
    chat: nullable(validateRoute)
  }, { estimates })
  return value
}

const signedInteger = integer(-Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER)

function estimateCosts(value) {
  fields(value, {
    currency: nullable(currency),
    external: nullable(nonNegative),
    supervision: nullable(nonNegative),
    complete: bool
  })
  if (value.external !== null || value.supervision !== null) check(value.currency !== null, 'MISSING_FIELD')
  check(value.complete === (value.external !== null && value.supervision !== null))
  return value
}

const splitUnitRoles = [...SMART_ROLES, 'supervisor']
const splitUnit = value => {
  fields(value, {
    unitId: isId,
    kind: oneOf(['worker', 'synthesis']),
    role: oneOf(splitUnitRoles),
    category: oneOf(SMART_CATEGORIES),
    complexity: integer(0, 3),
    risk: integer(0, 2),
    uncertainty: integer(0, 2),
    independent: bool,
    dependsOn: listOfUniqueIds,
    action: oneOf(['delegate', 'direct', 'blocked']),
    route: nullable(validateRoute),
    reportTokenLimit: nullable(integer(100, 4000)),
    estimatedNetContextTokens: nullable(signedInteger)
  })
  if (value.kind === 'synthesis') {
    check(value.role === 'supervisor', 'INVALID_FIELD')
    check(value.action === 'direct' && value.route === null, 'INVALID_FIELD')
    check(value.reportTokenLimit === null, 'INVALID_FIELD')
  } else {
    check(value.role !== 'supervisor', 'INVALID_FIELD')
    if (value.action === 'delegate') {
      check(value.route !== null && value.reportTokenLimit !== null, 'MISSING_FIELD')
    } else {
      check(value.route === null && value.reportTokenLimit === null, 'INVALID_FIELD')
    }
  }
  return value
}

function validateSplitUnits(units) {
  check(Array.isArray(units) && units.length > 0)
  units.forEach(splitUnit)
  const seen = new Set()
  let synthesisIndex = -1
  for (let i = 0; i < units.length; i++) {
    const unit = units[i]
    check(!seen.has(unit.unitId), 'DUPLICATE_ID')
    for (const dependency of unit.dependsOn) check(seen.has(dependency), 'INVALID_RELATION')
    if (unit.kind === 'synthesis') {
      check(synthesisIndex === -1, 'INVALID_RELATION')
      synthesisIndex = i
    }
    seen.add(unit.unitId)
  }
  check(synthesisIndex === units.length - 1, 'INVALID_RELATION')
  const synthesis = units[synthesisIndex]
  const workers = units.slice(0, -1)
  check(workers.length > 0)
  check(workers.every(unit => unit.kind === 'worker'), 'INVALID_RELATION')
  check(workers.every(unit => synthesis.dependsOn.includes(unit.unitId)), 'INVALID_RELATION')
  check(synthesis.dependsOn.length > 0, 'INVALID_RELATION')
}

export function validateDecision(value) {
  fields(value, {
    schemaVersion: v => v === SMART_SCHEMA_VERSION,
    action: oneOf(SMART_ACTIONS),
    reasons: reasonList,
    score: integer(0, 7),
    level: nullable(integer(0, 7)),
    route: nullable(validateRoute),
    estimatedNetContextTokens: nullable(signedInteger),
    confidence: oneOf(SMART_CONFIDENCES),
    reportTokenLimit: nullable(integer(100, 4000)),
    workerBudgetRemaining: integer(0, 8)
  }, {
    units: value => Array.isArray(value),
    threshold: nullable(integer(0, 100000)),
    estimatedCosts: estimateCosts
  })

  if (value.action === 'split') {
    check(Array.isArray(value.units), 'MISSING_FIELD')
    validateSplitUnits(value.units)
    check(value.route === null && value.level === null, 'INVALID_FIELD')
    check(value.reportTokenLimit === null, 'INVALID_FIELD')
    check(value.reasons.some(reason => SMART_SPLIT_REASONS.includes(reason)))
  } else {
    if (Object.hasOwn(value, 'units')) check(Array.isArray(value.units) && value.units.length === 0)
    if (value.action === 'delegate') {
      check(value.route !== null, 'MISSING_FIELD')
      check(value.level !== null, 'MISSING_FIELD')
      check(value.reportTokenLimit !== null, 'MISSING_FIELD')
      check(value.reasons.some(reason => SMART_DELEGATE_REASONS.includes(reason)))
    } else {
      check(value.route === null, 'INVALID_FIELD')
      check(value.level === null && value.reportTokenLimit === null, 'INVALID_FIELD')
      const allowed = value.action === 'direct' ? SMART_DIRECT_REASONS : SMART_BLOCKED_REASONS
      check(value.reasons.some(reason => allowed.includes(reason)))
    }
  }
  return value
}

export function validateBudgetSnapshot(value) {
  fields(value, {
    schemaVersion: v => v === SMART_SCHEMA_VERSION,
    requestGroupId: isId,
    limits: limits => {
      fields(limits, {
        maxWorkersPerRequest: integer(1, 8),
        maxDispatchWaves: integer(1, 3),
        parallel: integer(1, 12),
        hostParallel: integer(0, 12)
      })
      return true
    },
    used: used => {
      fields(used, {
        reservedWorkers: integer(0, 8),
        startedWorkers: integer(0, 8),
        activeWorkers: integer(0, 12),
        wavesStarted: integer(0, 3)
      })
      return true
    },
    storage: oneOf(SMART_BUDGET_STORAGE_STATES)
  })
  check(value.used.reservedWorkers <= value.limits.maxWorkersPerRequest, 'INVALID_STATE')
  check(value.used.startedWorkers <= value.used.reservedWorkers, 'INVALID_STATE')
  check(value.used.activeWorkers <= value.used.startedWorkers, 'INVALID_STATE')
  check(value.used.wavesStarted <= value.limits.maxDispatchWaves, 'INVALID_STATE')
  return value
}

export function canReserveWorker(snapshot, { newWave = false } = {}) {
  validateBudgetSnapshot(snapshot)
  check(bool(newWave))
  if (snapshot.storage !== 'writable') return { allowed: false, reason: 'budget_unverifiable' }
  if (snapshot.used.reservedWorkers >= snapshot.limits.maxWorkersPerRequest)
    return { allowed: false, reason: 'worker_budget_exhausted' }
  if (newWave && snapshot.used.wavesStarted >= snapshot.limits.maxDispatchWaves)
    return { allowed: false, reason: 'dispatch_wave_exhausted' }
  const effectiveParallel = Math.min(snapshot.limits.parallel, snapshot.limits.hostParallel)
  if (snapshot.used.activeWorkers >= effectiveParallel)
    return { allowed: false, reason: 'concurrency_exhausted' }
  return { allowed: true, reason: null, effectiveParallel }
}

export function validateReservation(value) {
  fields(value, {
    schemaVersion: v => v === SMART_SCHEMA_VERSION,
    reservationId: isId,
    decisionId: isId,
    requestGroupId: isId,
    unitId: isId,
    runRef: isId,
    wave: integer(1, 3),
    route: validateRoute,
    reportTokenLimit: integer(100, 4000)
  })
  return value
}

export function validateReviewLink(value) {
  fields(value, {
    schemaVersion: v => v === SMART_SCHEMA_VERSION,
    reviewId: isId,
    decisionId: isId,
    authorRunRef: isId,
    reviewerRunRef: nullable(isId),
    kind: oneOf(SMART_REVIEW_KINDS),
    state: oneOf(SMART_REVIEW_STATES),
    independent: bool,
    freshContext: bool,
    readOnly: v => v === true,
    budgetBucket: v => v === 'review',
    maxRounds: integer(1, 2),
    round: integer(1, 2),
    maxCorrectionPasses: integer(0, 1),
    correctionPassesUsed: integer(0, 1),
    automaticRepeats: v => v === 0,
    route: validateRoute
  })
  check(value.round <= value.maxRounds)
  check(value.maxCorrectionPasses <= value.maxRounds - 1)
  check(value.correctionPassesUsed <= value.maxCorrectionPasses)
  if (value.round > 1) check(value.correctionPassesUsed >= 1, 'INVALID_STATE')
  if (value.independent) {
    check(value.freshContext, 'INVALID_STATE')
    if (value.reviewerRunRef !== null) check(value.reviewerRunRef !== value.authorRunRef, 'INVALID_RELATION')
    if (['delivered', 'correction_pending', 'completed'].includes(value.state)) {
      check(value.reviewerRunRef !== null, 'MISSING_FIELD')
    }
  }
  return value
}

const commonEventFields = {
  schemaVersion: v => v === SMART_SCHEMA_VERSION,
  eventId: isId,
  type: oneOf(SMART_EVENT_TYPES),
  requestGroupId: isId,
  decisionId: isId,
  revision: integer(1),
  at: timestamp,
  supervisorRef: isId,
  algorithmVersion: isVersionToken,
  configVersion: isVersionToken,
  runRef: nullable(isId)
}

const eventReport = value => {
  fields(value, {
    tokenEstimate: integer(0),
    tokenLimit: integer(100, 4000),
    withinLimit: bool
  })
  check(value.withinLimit === (value.tokenEstimate <= value.tokenLimit), 'INVALID_STATE')
  return value
}

function checkOutcomeVerification(value) {
  if (value.outcome === 'verified') check(value.verification === 'verified', 'INVALID_STATE')
  else if (value.outcome === 'failed') check(value.verification === 'failed', 'INVALID_STATE')
  else check(value.verification === 'not_verified', 'INVALID_STATE')
  if (value.outcome === 'takeover') check(value.reasons.includes('human_intervention'), 'MISSING_FIELD')
  if (value.report) {
    if (value.report.withinLimit) check(!value.reasons.includes('report_too_long'), 'INVALID_STATE')
    else check(value.reasons.includes('report_too_long'), 'MISSING_FIELD')
  }
}

function validateDecided(value) {
  fields(value, {
    ...commonEventFields,
    decision: validateDecision,
    role: oneOf(SMART_ROLES),
    category: oneOf(SMART_CATEGORIES),
    complexity: integer(0, 3),
    risk: integer(0, 2),
    uncertainty: integer(0, 2),
    independent: bool,
    verification: v => v === 'not_verified',
    estimates: estimates => {
      check(isPlainObject(estimates))
      for (const key of Object.keys(estimateFields)) check(Object.hasOwn(estimates, key), 'MISSING_FIELD')
      return estimatesValidation(estimates)
    },
    estimateProvenance: oneOf(SMART_ESTIMATE_PROVENANCE),
    coverage: oneOf(SMART_COVERAGE_STATUSES)
  })
  check(value.runRef === null, 'INVALID_FIELD')
  return value
}

function estimatesValidation(value) {
  return estimates(value)
}

function validateWorkerLinked(value) {
  fields(value, {
    ...commonEventFields,
    unitId: isId,
    attempt: integer(1, 99),
    reservationId: isId,
    role: oneOf(SMART_ROLES),
    route: validateRoute,
    estimatedNetContextTokens: nullable(signedInteger),
    reportTokenLimit: integer(100, 4000)
  }, { reviewLink: validateReviewLink })
  check(value.runRef !== null, 'MISSING_FIELD')
  if (value.reviewLink) {
    check(value.reviewLink.decisionId === value.decisionId, 'INVALID_RELATION')
    check(value.reviewLink.authorRunRef !== value.runRef, 'INVALID_RELATION')
    if (value.reviewLink.reviewerRunRef !== null) {
      check(value.reviewLink.reviewerRunRef === value.runRef, 'INVALID_RELATION')
    }
  }
  return value
}

function validateFinished(value) {
  fields(value, {
    ...commonEventFields,
    reservationId: isId,
    outcome: oneOf(SMART_OUTCOMES),
    verification: oneOf(SMART_VERIFICATION_STATUSES),
    reasons: reasonList,
    report: eventReport,
    evidenceCount: integer(0, 5),
    observedExternalTokens: nullable(nonNegative),
    coverage: oneOf(SMART_COVERAGE_STATUSES)
  })
  check(value.runRef !== null, 'MISSING_FIELD')
  checkOutcomeVerification(value)
  return value
}

function validateReconciled(value) {
  fields(value, {
    ...commonEventFields,
    replacesEventId: isId,
    outcome: oneOf(SMART_OUTCOMES),
    verification: oneOf(SMART_VERIFICATION_STATUSES),
    reasons: reasonList,
    report: nullable(eventReport),
    evidenceCount: nullable(integer(0, 5)),
    observedExternalTokens: nullable(nonNegative),
    coverage: oneOf(SMART_COVERAGE_STATUSES)
  })
  check(value.runRef !== null, 'MISSING_FIELD')
  check(value.replacesEventId !== value.eventId, 'INVALID_RELATION')
  checkOutcomeVerification(value)
  return value
}

export function validateSmartEvent(event, previous) {
  check(isPlainObject(event), 'INVALID_FIELD')
  check(SMART_EVENT_TYPES.includes(event.type), 'UNKNOWN_TYPE')
  if (event.type === 'decided') validateDecided(event)
  else if (event.type === 'worker_linked') validateWorkerLinked(event)
  else if (event.type === 'finished') validateFinished(event)
  else validateReconciled(event)
  check(event.eventId === `${event.decisionId}-E${event.revision}`, 'INVALID_EVENT_ID')
  if (previous !== undefined) {
    validateSmartEvent(previous)
    check(event.decisionId === previous.decisionId, 'DECISION_MISMATCH')
    check(event.requestGroupId === previous.requestGroupId, 'REQUEST_MISMATCH')
    check(event.supervisorRef === previous.supervisorRef, 'SUPERVISOR_MISMATCH')
    check(event.revision === previous.revision + 1, 'STALE_REVISION')
    check(event.at >= previous.at, 'INVALID_EVENT_ORDER')
    if (previous.type === 'decided' && ['direct', 'blocked'].includes(previous.decision.action))
      check(false, 'TERMINAL_DECISION')
    if (event.type === 'decided') check(false, 'INVALID_EVENT_ORDER')
  }
  return event
}

export function validateSmartEventStream(events) {
  check(Array.isArray(events), 'INVALID_FIELD')
  if (events.length === 0) return events
  const byId = new Map()
  const linkedRuns = new Map()
  const finishedRuns = new Set()
  for (let i = 0; i < events.length; i++) {
    const event = events[i]
    validateSmartEvent(event, i === 0 ? undefined : events[i - 1])
    if (i === 0) {
      check(event.type === 'decided', 'INVALID_EVENT_ORDER')
      check(event.revision === 1, 'INVALID_REVISION')
    }
    const root = events[0]
    if (event.type === 'worker_linked') {
      check(!linkedRuns.has(event.runRef), 'DUPLICATE_ID')
      if (root.decision.action === 'split') {
        check(root.decision.units.some(unit => unit.kind === 'worker' && unit.unitId === event.unitId), 'INVALID_RELATION')
      }
      if (event.reviewLink) check(linkedRuns.has(event.reviewLink.authorRunRef), 'INVALID_RELATION')
      linkedRuns.set(event.runRef, event)
    } else if (event.type === 'finished') {
      const linked = linkedRuns.get(event.runRef)
      check(linked, 'INVALID_RELATION')
      check(linked.reservationId === event.reservationId, 'INVALID_RELATION')
      check(!finishedRuns.has(event.runRef), 'DUPLICATE_ID')
      finishedRuns.add(event.runRef)
    } else if (event.type === 'reconciled') {
      const target = byId.get(event.replacesEventId)
      check(target, 'INVALID_RELATION')
      if (target.runRef !== null) check(target.runRef === event.runRef, 'INVALID_RELATION')
    }
    check(!byId.has(event.eventId), 'DUPLICATE_ID')
    byId.set(event.eventId, event)
  }
  return events
}

function costsByCurrency(value) {
  check(isPlainObject(value))
  for (const [code, costs] of Object.entries(value)) {
    check(CURRENCY_RE.test(code))
    fields(costs, {
      observedOpenAi: nullable(nonNegative),
      external: nullable(nonNegative),
      referenceOpenAi: nullable(nonNegative),
      complete: bool
    })
    check(costs.complete === (costs.observedOpenAi !== null && costs.external !== null
      && costs.referenceOpenAi !== null))
  }
  return true
}

export function validateAnalyticsRow(value) {
  fields(value, {
    decisionId: isId,
    requestGroupId: isId,
    projectRef: nullable(isId),
    conversationRef: nullable(isId),
    action: oneOf(SMART_ACTIONS),
    reasons: reasonList,
    category: oneOf(SMART_CATEGORIES),
    role: oneOf(splitUnitRoles),
    complexity: integer(0, 3),
    risk: integer(0, 2),
    uncertainty: integer(0, 2),
    level: nullable(integer(0, 7)),
    route: nullable(validateRoute),
    setupVersion: isVersionToken,
    verification: oneOf(SMART_VERIFICATION_STATUSES),
    coverage: oneOf(SMART_COVERAGE_STATUSES),
    observedOpenAiTokens: nullable(nonNegative),
    referenceOpenAiTokens: nullable(nonNegative),
    externalTokens: nullable(nonNegative),
    deltaTokens: nullable(signedFinite),
    comparable: bool,
    excludedReason: nullable(oneOf(SMART_REASONS)),
    costsByCurrency
  }, {
    projectKey: isId
  })
  if (value.comparable) {
    check(value.observedOpenAiTokens !== null && value.referenceOpenAiTokens !== null, 'MISSING_FIELD')
    check(value.deltaTokens !== null, 'MISSING_FIELD')
    check(value.excludedReason === null, 'INVALID_STATE')
  }
  return value
}

function projectionCosts(value) {
  fields(value, {
    observedOpenAi: nullable(nonNegative),
    external: nullable(nonNegative),
    referenceOpenAi: nullable(nonNegative),
    strategyCost: nullable(nonNegative),
    economicDelta: nullable(signedFinite),
    economicDeltaPct: nullable(signedFinite),
    complete: bool
  })
  check(value.complete === (value.observedOpenAi !== null && value.external !== null
    && value.referenceOpenAi !== null && value.strategyCost !== null))
  if (value.complete) {
    check(value.economicDelta !== null)
    check(value.economicDelta >= 0 || value.economicDelta < 0)
  } else {
    check(value.economicDelta === null && value.economicDeltaPct === null)
  }
  return value
}

export function validateAnalyticsProjection(value) {
  fields(value, {
    schemaVersion: v => v === SMART_SCHEMA_VERSION,
    method: oneOf(SMART_ANALYTICS_METHODS),
    rows: rows => {
      check(Array.isArray(rows))
      rows.forEach(validateAnalyticsRow)
      check(new Set(rows.map(analyticsDecisionIdentity)).size === rows.length, 'DUPLICATE_ID')
      return true
    },
    summary: summary => {
      fields(summary, {
        uniqueRequests: integer(0),
        decisions: integer(0),
        units: integer(0),
        comparableRequests: integer(0),
        eligibleConcludedRequests: integer(0),
        blockedRequests: integer(0),
        excluded: excluded => {
          fields(excluded, {
            nonEquivalent: integer(0),
            incompleteAttribution: integer(0),
            noReference: integer(0),
            active: integer(0)
          })
          return true
        },
        observedOpenAiTokens: nonNegative,
        externalTokens: nonNegative,
        comparableReferenceOpenAiTokens: nullable(nonNegative),
        comparableObservedOpenAiTokens: nullable(nonNegative),
        deltaTokens: nullable(signedFinite),
        reductionPct: nullable(signedFinite),
        coverage: nullable(v => nonNegative(v) && v <= 1)
      })
      return true
    },
    costsByCurrency: costs => {
      check(isPlainObject(costs))
      for (const [code, amounts] of Object.entries(costs)) {
        check(CURRENCY_RE.test(code))
        projectionCosts(amounts)
      }
      return true
    },
    exclusions: exclusions => {
      check(Array.isArray(exclusions))
      for (const item of exclusions) {
        fields(item, { decisionId: isId, requestGroupId: isId, reason: oneOf(SMART_REASONS) }, {
          projectRef: nullable(isId),
          projectKey: isId
        })
      }
      return new Set(exclusions.map(analyticsDecisionIdentity)).size === exclusions.length
    }
  })
  check(value.summary.decisions === value.rows.length, 'INVALID_STATE')
  const uniqueRequests = new Set(value.rows.map(analyticsRequestIdentity)).size
  check(value.summary.uniqueRequests === uniqueRequests, 'INVALID_STATE')
  check(value.summary.comparableRequests <= value.summary.uniqueRequests, 'INVALID_STATE')
  check(value.summary.comparableRequests <= value.summary.eligibleConcludedRequests, 'INVALID_STATE')
  return value
}

export function resolveSmartPaths(codexHome, options = {}) {
  check(isPlainObject(options), 'INVALID_FIELD')
  for (const key of Object.keys(options)) {
    check(['projectKey', 'requestGroupId'].includes(key), 'UNKNOWN_FIELD')
  }
  const projectKey = options.projectKey ?? null
  const requestGroupId = options.requestGroupId ?? null
  if (projectKey !== null) check(isId(projectKey))
  if (requestGroupId !== null) check(isId(requestGroupId))
  if (requestGroupId !== null && projectKey === null) check(false, 'MISSING_FIELD')
  const rawHome = codexHome ?? process.env.CODEX_HOME ?? join(homedir(), '.codex')
  check(typeof rawHome === 'string' && rawHome.length > 0, 'INVALID_FIELD')
  const home = resolve(rawHome)
  const orchestratorDir = join(home, 'orchestrator')
  const smartDir = join(orchestratorDir, 'smart')
  const stateDir = join(smartDir, 'state')
  const eventsDir = join(smartDir, 'events')
  const locksDir = join(smartDir, 'locks')
  const analyticsDir = join(orchestratorDir, 'analytics')
  const projectStateDir = projectKey === null ? null : join(stateDir, projectKey)
  const projectEventsDir = projectKey === null ? null : join(eventsDir, projectKey)
  const requestStateFile = projectKey === null || requestGroupId === null
    ? null : join(projectStateDir, `${requestGroupId}.json`)
  const requestEventFile = projectKey === null || requestGroupId === null
    ? null : join(projectEventsDir, `${requestGroupId}.jsonl`)
  return {
    codexHome: home,
    orchestratorDir,
    smartDir,
    stateDir,
    eventsDir,
    locksDir,
    activationsFile: join(smartDir, 'activations.json'),
    analyticsDir,
    analyticsDb: join(analyticsDir, 'analytics.db'),
    analyticsSettings: join(analyticsDir, 'settings.json'),
    globalConfig: join(orchestratorDir, 'config.json'),
    projectStateDir,
    projectEventsDir,
    requestStateFile,
    requestEventFile
  }
}

export function isPathInside(base, target) {
  check(typeof base === 'string' && base.length > 0, 'INVALID_FIELD')
  check(typeof target === 'string' && target.length > 0, 'INVALID_FIELD')
  const rel = relative(resolve(base), resolve(target))
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`))
}
