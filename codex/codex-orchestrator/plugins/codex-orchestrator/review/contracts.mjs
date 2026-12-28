// Public wire format v1. Only the supervisor writes. Workers return evidence,
// never state transitions. Persist references, not prompts or test transcripts.
import { validateReviewLink } from '../smart/contracts.mjs'

export const TERMINAL_STATES = Object.freeze(['accepted', 'cancelled', 'incomplete'])
const active = ['working', 'testing', 'reviewing', 'triage', 'fixing', 'final_check']
const live = [...active, 'paused']
export const STATES = Object.freeze(['draft', ...live, ...TERMINAL_STATES])
export const CLASSIFICATIONS = Object.freeze([
  'first_seen', 'unresolved', 'late_missed', 'new_evidence', 'introduced',
  'reopened', 'duplicate', 'invalid', 'out_of_scope', 'blocked', 'flaky',
  'unknown', 'verified_fixed'
])

export function isId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value)
}
function check(condition, code = 'INVALID_FIELD') {
  if (!condition) throw Object.assign(new Error(code), { code })
}
const version = v => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,255}$/.test(v)
const integer = (min, max = Number.MAX_SAFE_INTEGER) => v => Number.isSafeInteger(v) && v >= min && v <= max
const count = integer(0)
const level = integer(0, 7)
const round = integer(0, 30)
const fixPass = integer(0, 29)
const oneOf = array => value => array.includes(value)
const nullable = test => value => value === null || test(value)
const ids = values => Array.isArray(values) && values.every(isId) && new Set(values).size === values.length
const bool = v => typeof v === 'boolean'
const phase = oneOf(['development', 'test', 'review', 'fix', 'supervision'])
const amount = nullable(v => Number.isFinite(v) && v >= 0)
const currency = nullable(v => typeof v === 'string' && /^[A-Z]{3}$/.test(v))
const timestamp = v => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(v)
  && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === (v.includes('.') ? v : v.slice(0, -1) + '.000Z')

function fields(input, required, optional = {}) {
  check(input !== null && typeof input === 'object' && !Array.isArray(input)
    && [Object.prototype, null].includes(Object.getPrototypeOf(input)))
  for (const key of Object.keys(required)) check(Object.hasOwn(input, key), 'MISSING_FIELD')
  for (const key of Object.keys(input)) {
    check(Object.hasOwn(required, key) || Object.hasOwn(optional, key), 'UNKNOWN_FIELD')
    const valid = Object.hasOwn(required, key) ? required[key] : optional[key]
    check(valid(input[key]))
  }
  return true
}
const decision = v => fields(v, { reason: isId, fromLevel: level, toLevel: level })
const usage = v => fields(v, {
  tokens: nullable(count), cost: amount, currency, kind: oneOf(['measured', 'estimated', 'unknown'])
}) && (v.cost === null || v.currency !== null)
  && (v.kind !== 'unknown' || (v.cost === null && v.tokens === null))
const coverage = values => Array.isArray(values) && values.length > 0 && values.every(v =>
  fields(v, { cellId: isId, status: oneOf(['pass', 'fail', 'blocked', 'not_applicable']) },
    { proofRef: isId, reason: isId }) && (v.proofRef || (['blocked', 'not_applicable'].includes(v.status) && v.reason)))
  && new Set(values.map(v => v.cellId)).size === values.length

const budgetFields = {
  maxTokens: nullable(integer(1)), maxMinutes: nullable(integer(1)),
  maxCost: nullable(n => Number.isFinite(n) && n > 0), currency, onUnknown: oneOf(['warn', 'pause'])
}
const settingFields = {
  enabled: bool, mode: oneOf(['adaptive', 'fixed']), maxRounds: integer(1, 30),
  maxFixPasses: integer(0, 29), maxFixAttemptsPerFinding: integer(1, 20), maxStalledRounds: integer(1, 10),
  maxReviewRetries: integer(0, 3), maxWorkerStarts: integer(1, 200),
  independentReviewer: bool, freshReviewerContext: bool, requireRegressionTests: bool,
  requireFinalVerification: bool, autoFix: bool,
  blockingSeverities: list => ids(list) && list.includes('P0') && list.every(v => /^P[0-3]$/.test(v)),
  budget: v => fields(v, budgetFields) && (v.maxCost === null || v.currency !== null)
}
const settings = v => fields(v, settingFields) && v.maxFixPasses < v.maxRounds
const originFields = Object.fromEntries(Object.keys(settingFields)
  .flatMap(key => key === 'budget' ? Object.keys(budgetFields).map(k => 'budget.' + k) : key)
  .map(key => [key, oneOf(['default', 'global', 'project', 'override'])]))
const origins = v => fields(v, originFields)
const relativePath = v => typeof v === 'string' && v.length > 0 && v.length <= 1024
  && !v.includes('\0') && !/^(?:[\\/]|[A-Za-z]:[\\/])/.test(v)
const rootSpecs = v => Array.isArray(v) && v.length > 0 && v.every(row =>
  fields(row, { id: isId, path: relativePath })) && new Set(v.map(row => row.id)).size === v.length
const versionHash = v => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v)
const rootVersions = v => Array.isArray(v) && v.length > 0 && v.every(row =>
  fields(row, { id: isId, version: versionHash }))
  && new Set(v.map(row => row.id)).size === v.length
const budgetFieldsAllowed = new Set(Object.keys(budgetFields).map(key => 'budget.' + key))
const budgetAuthorization = v => v === true || (Array.isArray(v) && v.length > 0
  && v.every(key => budgetFieldsAllowed.has(key)) && new Set(v).size === v.length)
const route = v => fields(v, { provider: version, model: version, effort: isId, level })
const routes = v => Array.isArray(v) && v.every(route)
const link = { runId: isId, unitId: isId, phase, round, fixPass, findingIds: ids }
const finding = {
  findingId: isId, unitId: isId, criterionId: isId, round: integer(1, 30),
  reviewedVersion: version, severity: oneOf(['P0', 'P1', 'P2', 'P3']),
  classification: oneOf(CLASSIFICATIONS), proofRef: isId
}
const review = { reviewedVersion: version, reviewRunId: isId, round: integer(1, 30) }
const smartReviewLink = value => {
  validateReviewLink(value)
  return true
}
const reportCheck = value => fields(value, {
  tokenEstimate: count,
  tokenLimit: integer(100, 4000),
  withinLimit: bool,
  reasons: list => Array.isArray(list) && list.every(item => item === 'report_too_long'),
  evidenceCount: count,
  evidenceLimit: v => v === 5,
  evidenceWithinLimit: bool,
  retainedEvidenceCount: count,
  hardCap: bool,
  hostEnforced: bool,
  declaredEstimateRequired: v => v === true,
  compressWithModel: v => v === false,
  preserveErrorsAndRisks: v => v === true,
  missingProofs: ids,
  targetedHelp: v => v === null || fields(v, {
    id: isId, onlyMissingProofs: v => v === true, once: v => v === true
  })
}) && value.withinLimit === (value.tokenEstimate <= value.tokenLimit)
  && value.hostEnforced === value.hardCap
// [allowed sources, target (null preserves state), required fields, optional fields]
const rules = {
  campaign_started: [['draft'], e => e.audit ? 'testing' : 'working',
    { audit: bool, criterionIds: v => ids(v) && v.length > 0, policyRef: isId, settings, origins },
    { predecessorId: isId, fileIds: ids, requested: v => fields(v, settingFields),
      routes, available: routes, sensitive: bool, baseline: settings, roots: rootSpecs,
      task: v => fields(v,{ complexity: integer(0,3), risk: integer(0,2), uncertainty: integer(0,2), category: isId },{ smartReview: bool }) }],
  run_linked: [active, null, link, { workerThread: isId, turn: isId, route, fileIds: ids, smartReviewLink }],
  run_closed: [live, null, {
    runId: isId, outcome: oneOf(['verified', 'review_rejected', 'blocked', 'takeover', 'cancelled', 'unavailable']),
    findingIds: ids
  }],
  worker_reserved: [active, null, { ...link, reservationId: isId, estimate: usage }, { fileIds: ids, route, verificationEstimate: usage, smartReviewLink }],
  worker_finished: [live, null, {
    runId: isId, reservationId: isId, usage, outcome: oneOf(['delivered', 'timeout', 'unavailable', 'cancelled', 'unknown'])
  }, { workerThread: isId }],
  snapshot_sealed: [['working', 'testing', 'fixing'], 'testing', { version }, { rootVersions }],
  tests_completed: [['testing'], 'reviewing', { version, round: integer(1, 30), proofRef: isId }],
  review_submitted: [['reviewing'], 'triage', { ...review, coverage, findingIds: ids }, { reportCheck }],
  review_rejected: [['reviewing'], e => e.reason === 'version_changed' ? 'testing' : 'reviewing',
    { ...review, reason: oneOf(['version_changed', 'invalid_report', 'missing_coverage', 'missing_proof', 'conflict']) }],
  finding_registered: [['triage'], null, finding,
    { relatedId: isId, reviewRunId: isId, firstSeenVersion: version, detectableVersion: version, cellId: isId,
      causeId: isId, componentId: isId, reproId: isId, aliases: ids, lateReason: isId, fileIds: ids }],
  triaged: [['triage'], e => e.findingIds.length ? 'fixing' : 'final_check', { reviewedVersion: version, findingIds: ids },
    { diagnosisRef: isId, approachRef: isId, progressRef: isId, recheckRunId: isId, recheckProofRef: isId }],
  fix_assigned: [['fixing'], null, {
    findingId: isId, fixAttemptId: isId, runId: isId, fixPass: integer(1, 29), beforeVersion: version
  }, { smartReviewLink }],
  fixes_completed: [['fixing'], 'testing', { beforeVersion: version, version, proofRef: isId },
    { regressionProofRef: isId, rootVersions }],
  finding_evaluated: [['triage'], null, {
    ...finding, fixPass: integer(1, 29), fixAttemptId: isId, sourceRunId: isId, reviewRunId: isId,
    beforeVersion: version, decision
  }],
  route_changed: [active, null, { unitId: isId, decision }, { findingId: isId, incidentId: isId, route }],
  budget_updated: [live, null, { usage }, { reservationId: isId }],
  paused: [active, 'paused', { reason: isId }],
  resumed: [['paused'], e => e.resumeState, { resumeState: oneOf(active) },
    { settings, budgetAuthorization }],
  final_checked: [['final_check'], e => e.passed ? 'final_check' : 'triage',
    { reviewedVersion: version, passed: bool, proofRef: isId }],
  closed: [live, e => e.outcome, { outcome: oneOf(TERMINAL_STATES), reason: isId }, { reviewedVersion: version }]
}
export const EVENT_TYPES = Object.freeze(Object.keys(rules))
const common = { schemaVersion: v => v === 1, campaignId: isId, commandId: isId, type: oneOf(EVENT_TYPES) }
const eventFields = { ...common, at: timestamp, campaignRev: integer(1),
  eventId: v => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}-E[1-9]\d*$/.test(v) }
const commandFields = { ...common, expectedRev: integer(0, Number.MAX_SAFE_INTEGER - 1) }

function validate(input, previous, header) {
  check(EVENT_TYPES.includes(input?.type), 'UNKNOWN_TYPE')
  const [sources, , required, optional] = rules[input.type]
  fields(input, { ...header, ...required }, optional)
  const rev = header === eventFields ? input.campaignRev : input.expectedRev + 1
  if (header === eventFields) check(input.eventId === input.campaignId + '-E' + rev, 'INVALID_EVENT_ID')
  check((rev === 1) === (input.type === 'campaign_started'), 'INVALID_REVISION')
  if (input.type === 'run_closed' && input.outcome === 'review_rejected') check(input.findingIds.length > 0)
  if (input.type === 'triaged') check(Boolean(input.recheckRunId) === Boolean(input.recheckProofRef))
  if (input.type === 'resumed' && input.budgetAuthorization !== undefined && !input.settings)
    check(false, 'INVALID_FIELD')
  if (input.type === 'finding_evaluated' || input.type === 'fixes_completed')
    check(input.beforeVersion !== (input.reviewedVersion ?? input.version), 'VERSION_MISMATCH')
  if (input.type === 'closed' && input.outcome === 'accepted') check(input.reviewedVersion, 'MISSING_FIELD')
  if (previous !== undefined) {
    check(previous?.campaignId === input.campaignId, 'CAMPAIGN_MISMATCH')
    check(previous.campaignRev === rev - 1, 'STALE_REVISION')
    check(sources.includes(previous.state), 'INVALID_STATE')
    if (input.type === 'closed' && input.outcome === 'accepted') check(previous.state === 'final_check', 'INVALID_STATE')
    if (input.type === 'resumed' && previous.resumeState) check(input.resumeState === previous.resumeState, 'INVALID_STATE')
    const expected = input.reviewedVersion ?? (input.type === 'tests_completed' ? input.version : input.beforeVersion)
    if (expected !== undefined) check(expected === previous.version, 'VERSION_MISMATCH')
    if (input.round !== undefined && previous.round !== undefined)
      check(input.round === previous.round + Number(input.type === 'tests_completed'), 'ROUND_MISMATCH')
    if (input.fixPass !== undefined && previous.fixPass !== undefined) check(input.fixPass === previous.fixPass, 'PASS_MISMATCH')
  }
  return input
}
export function validateCommand(command, previous) { return validate(command, previous, commandFields) }
export function validateEvent(event, previous) { return validate(event, previous, eventFields) }

export function toEvent(command, previous, at) {
  check(previous, 'MISSING_STATE')
  const { expectedRev, ...body } = validateCommand(command, previous)
  const campaignRev = expectedRev + 1
  return validateEvent(structuredClone({ ...body, at, campaignRev, eventId: body.campaignId + '-E' + campaignRev }), previous)
}

export function nextState(previous, event) {
  validateEvent(event, previous)
  const target = rules[event.type][1]
  return typeof target === 'function' ? target(event) : target ?? previous.state
}

// Deterministic host. A retry of the same reservation cannot spawn twice.
// One step can deliver zero, one or several messages (including duplicates).
export function createFakeHost(script) {
  const pending = structuredClone(script)
  const replies = new Map()
  return {
    get starts() { return replies.size },
    delegate(reservationId) {
      check(isId(reservationId))
      if (!replies.has(reservationId)) {
        check(pending.length, 'SCRIPT_EXHAUSTED')
        replies.set(reservationId, pending.shift())
      }
      return structuredClone(replies.get(reservationId))
    }
  }
}
