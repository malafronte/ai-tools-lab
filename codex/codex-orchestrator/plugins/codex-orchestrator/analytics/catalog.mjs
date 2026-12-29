// Costanti ed helper storici locali estratti da engine.mjs, smart/contracts.mjs
// e review/{contracts,store}.mjs per rendere analytics/ completamente autonoma
// dopo la rimozione dei moduli legacy in v4.0.

import fs from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

const standard = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra']
const limited = ['low', 'high', 'max']

export const catalog = {
  'gpt-6-luna': standard.slice(0, 5),
  'gpt-6.2-sol': standard,
  'gpt-6.3-astra': standard,
  'gpt-6.2-astra': standard,
  'gpt-6.1-terra': standard,
  'gpt-6.1-sol': standard,
  'zai-coding/glm-5.3': limited,
  'deepseek/deepseek-v4-pro': limited,
  'openrouter/deepseek-v4.1-flash-1214': limited,
  'openrouter/deepseek-flash-latest': limited,
  'deepseek/deepseek-v4.1-flash': limited,
  'opencode-go/deepseek-v4-pro': ['high', 'max'],
  'opencode-go/deepseek-v4.1-flash': limited,
}

export const categories = [
  'general', 'coding', 'feature', 'refactor', 'bugfix', 'algorithm',
  'architecture', 'performance', 'security', 'database', 'ui', 'infrastructure',
  'unit-test', 'integration-test', 'documentation', 'analysis',
  'writing', 'creative-writing', 'editing', 'translation', 'documents', 'presentations',
  'spreadsheets', 'graphic-design', 'illustration', 'image-editing', 'video', 'animation',
  'audio', 'multimedia',
]

export const SMART_SCHEMA_VERSION = 1
export const SMART_ANALYTICS_METHODS = Object.freeze(['A', 'B'])
export const SMART_CATEGORIES = Object.freeze([...categories])
export const SMART_EVENT_TYPES = Object.freeze(['decided', 'worker_linked', 'finished', 'reconciled'])
export const SMART_PATH_LAYOUT = Object.freeze({
  root: 'orchestrator/smart',
  state: 'orchestrator/smart/state',
  events: 'orchestrator/smart/events',
  locks: 'orchestrator/smart/locks',
  activations: 'orchestrator/smart/activations.json',
})

export const SMART_EXPORT_COLUMNS = Object.freeze([
  'decisionId', 'requestGroupId', 'projectRef', 'conversationRef',
  'action', 'reasons', 'category', 'role', 'complexity', 'risk', 'uncertainty',
  'level', 'provider', 'model', 'effort', 'setupVersion', 'verification',
  'coverage', 'observedOpenAiTokens', 'referenceOpenAiTokens', 'externalTokens',
  'deltaTokens', 'comparable', 'excludedReason', 'costsByCurrency', 'projectKey',
])

export const REVIEW_STATES = Object.freeze([
  'draft', 'working', 'testing', 'reviewing', 'triage', 'fixing',
  'final_check', 'paused', 'accepted', 'cancelled', 'incomplete',
])

const VALID_ACTIONS = new Set(['direct', 'delegate', 'split', 'blocked'])
const VALID_ROLES = new Set(['explore', 'develop', 'test', 'debug', 'review', 'docs'])
const VALID_VERIFICATIONS = new Set(['verified', 'failed', 'not_verified'])
const VALID_COVERAGES = new Set(['complete', 'partial', 'none'])
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/
const VERSION_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,255}$/
const CURRENCY_RE = /^[A-Z]{3}$/
const RESERVED_WIN_NAMES = /^(?:con|nul|prn|aux|com[0-9]|lpt[0-9])$/i

function codedError(code, message) {
  return Object.assign(new Error(message ?? code), { code })
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function check(condition, code = 'INVALID_FIELD', message) {
  if (!condition) throw codedError(code, message ?? code)
}

function isNonNegative(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function isSafeNonNegInt(value) {
  return Number.isSafeInteger(value) && value >= 0
}

function safeId(value) {
  return isId(value) && !RESERVED_WIN_NAMES.test(value)
}

export function isId(value) {
  return typeof value === 'string' && ID_RE.test(value)
}

export function isVersionToken(value) {
  return typeof value === 'string' && VERSION_RE.test(value)
}

export function isPathInside(base, target) {
  check(typeof base === 'string' && base.length > 0, 'INVALID_FIELD')
  check(typeof target === 'string' && target.length > 0, 'INVALID_FIELD')
  const rel = relative(resolve(base), resolve(target))
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`))
}

export function resolveSmartPaths(codexHome, options = {}) {
  check(isPlainObject(options), 'INVALID_FIELD')
  for (const key of Object.keys(options)) {
    check(key === 'projectKey' || key === 'requestGroupId', 'UNKNOWN_FIELD')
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
    requestStateFile: projectKey === null || requestGroupId === null
      ? null : join(projectStateDir, `${requestGroupId}.json`),
    requestEventFile: projectKey === null || requestGroupId === null
      ? null : join(projectEventsDir, `${requestGroupId}.jsonl`),
  }
}

export function validateAnalyticsRow(value) {
  check(isPlainObject(value), 'INVALID_FIELD', 'Riga analytics non valida')
  check(isId(value.decisionId), 'INVALID_FIELD', 'decisionId non valido')
  check(isId(value.requestGroupId), 'INVALID_FIELD', 'requestGroupId non valido')
  check(VALID_ACTIONS.has(value.action), 'INVALID_FIELD', 'action non valida')
  check(Array.isArray(value.reasons) && value.reasons.every(item => typeof item === 'string'), 'INVALID_FIELD', 'reasons non valido')
  check(typeof value.category === 'string' && SMART_CATEGORIES.includes(value.category), 'INVALID_FIELD', 'category non valida')
  check(typeof value.role === 'string' && VALID_ROLES.has(value.role), 'INVALID_FIELD', 'role non valido')
  check(typeof value.verification === 'string' && VALID_VERIFICATIONS.has(value.verification), 'INVALID_FIELD', 'verification non valida')
  check(typeof value.coverage === 'string' && VALID_COVERAGES.has(value.coverage), 'INVALID_FIELD', 'coverage non valida')
  check(isPlainObject(value.costsByCurrency), 'INVALID_FIELD', 'costsByCurrency non valido')
  for (const [code, costs] of Object.entries(value.costsByCurrency)) {
    check(CURRENCY_RE.test(code) && isPlainObject(costs), 'INVALID_FIELD', 'valuta non valida')
  }
  if (value.comparable === true) {
    check(value.observedOpenAiTokens !== null && value.referenceOpenAiTokens !== null, 'MISSING_FIELD')
    check(value.deltaTokens !== null, 'MISSING_FIELD')
    check(value.excludedReason === null, 'INVALID_STATE')
  }
  return value
}

export function validateAnalyticsProjection(value) {
  check(isPlainObject(value), 'INVALID_FIELD', 'Proiezione analytics non valida')
  check(value.schemaVersion === SMART_SCHEMA_VERSION, 'INVALID_FIELD', 'schemaVersion non valido')
  check(SMART_ANALYTICS_METHODS.includes(value.method), 'INVALID_FIELD', 'method non valido')
  check(Array.isArray(value.rows), 'INVALID_FIELD', 'rows deve essere un array')
  value.rows.forEach(validateAnalyticsRow)
  check(isPlainObject(value.summary), 'INVALID_FIELD', 'summary non valido')
  check(isSafeNonNegInt(value.summary.decisions) && value.summary.decisions === value.rows.length, 'INVALID_STATE')
  check(isSafeNonNegInt(value.summary.uniqueRequests), 'INVALID_FIELD')
  check(isNonNegative(value.summary.observedOpenAiTokens), 'INVALID_FIELD')
  check(isNonNegative(value.summary.externalTokens), 'INVALID_FIELD')
  check(isPlainObject(value.costsByCurrency), 'INVALID_FIELD', 'costsByCurrency non valido')
  check(Array.isArray(value.exclusions), 'INVALID_FIELD', 'exclusions deve essere un array')
  return value
}

export function validateSmartEvent(event, previous) {
  check(isPlainObject(event), 'INVALID_FIELD', 'Evento Smart non valido')
  check(SMART_EVENT_TYPES.includes(event.type), 'UNKNOWN_TYPE', 'Tipo evento Smart sconosciuto')
  check(isId(event.decisionId), 'INVALID_FIELD', 'decisionId non valido')
  check(isId(event.requestGroupId), 'INVALID_FIELD', 'requestGroupId non valido')
  check(typeof event.supervisorRef === 'string' && event.supervisorRef.length > 0, 'INVALID_FIELD', 'supervisorRef mancante')
  check(Number.isSafeInteger(event.revision) && event.revision >= 1, 'INVALID_FIELD', 'revision non valida')
  check(event.eventId === `${event.decisionId}-E${event.revision}`, 'INVALID_EVENT_ID', 'eventId incoerente')
  check(typeof event.at === 'string' && Number.isFinite(Date.parse(event.at)), 'INVALID_FIELD', 'timestamp non valido')
  if (previous !== undefined) {
    validateSmartEvent(previous)
    check(event.decisionId === previous.decisionId, 'DECISION_MISMATCH')
    check(event.requestGroupId === previous.requestGroupId, 'REQUEST_MISMATCH')
    check(event.supervisorRef === previous.supervisorRef, 'SUPERVISOR_MISMATCH')
    check(event.revision === previous.revision + 1, 'STALE_REVISION')
    check(event.at >= previous.at, 'INVALID_EVENT_ORDER')
    if (previous.type === 'decided' && ['direct', 'blocked'].includes(previous.decision?.action)) {
      check(false, 'TERMINAL_DECISION')
    }
    if (event.type === 'decided') check(false, 'INVALID_EVENT_ORDER')
  }
  return event
}

export function validateSmartEventStream(events) {
  check(Array.isArray(events), 'INVALID_FIELD', 'Stream eventi Smart non valido')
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
    if (event.type === 'worker_linked') {
      check(!linkedRuns.has(event.runRef), 'DUPLICATE_ID')
      linkedRuns.set(event.runRef, event)
    } else if (event.type === 'finished') {
      const linked = linkedRuns.get(event.runRef)
      check(linked, 'INVALID_RELATION')
      if (linked.reservationId !== undefined && event.reservationId !== undefined) {
        check(linked.reservationId === event.reservationId, 'INVALID_RELATION')
      }
      check(!finishedRuns.has(event.runRef), 'DUPLICATE_ID')
      finishedRuns.add(event.runRef)
    } else if (event.type === 'reconciled') {
      const target = byId.get(event.replacesEventId)
      check(target, 'INVALID_RELATION')
      if (target.runRef !== null && target.runRef !== undefined) {
        check(target.runRef === event.runRef, 'INVALID_RELATION')
      }
    }
    check(!byId.has(event.eventId), 'DUPLICATE_ID')
    byId.set(event.eventId, event)
  }
  return events
}

function lstatOptional(target) {
  return fs.lstatSync(target, { throwIfNoEntry: false })
}

function isRegularPrivateFile(filePath) {
  const info = lstatOptional(filePath)
  if (!info || info.isSymbolicLink() || !info.isFile() || info.nlink !== 1) return false
  if (process.platform !== 'win32' && (info.mode & 0o077)) return false
  return info.size > 0
}

export function listHistoricalReviewCampaigns({ home, projectKey, projectRoot = process.cwd() } = {}) {
  check(typeof home === 'string' && isAbsolute(home) && safeId(projectKey), 'UNSAFE_PATH')
  const root = resolve(home)
  const rel = relative(projectRoot, root)
  check(isAbsolute(rel) || /^\.\.(?:[\\/]|$)/.test(rel), 'UNSAFE_PATH')
  check(root !== dirname(root), 'UNSAFE_PATH')
  let dir = root
  for (const component of ['orchestrator', 'review-loops', projectKey]) {
    dir = join(dir, component)
    const info = lstatOptional(dir)
    if (!info) return []
    check(!info.isSymbolicLink() && info.isDirectory(), 'UNSAFE_PATH')
    if (process.platform === 'win32') {
      check(fs.readdirSync(dirname(dir)).includes(component), 'UNSAFE_PATH')
    }
    if (component !== 'orchestrator' && process.platform !== 'win32') {
      check(!(info.mode & 0o077), 'UNSAFE_PATH')
    }
  }
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && !entry.isSymbolicLink() && safeId(entry.name)
      && isRegularPrivateFile(join(dir, entry.name, 'events.jsonl')))
    .map(entry => entry.name)
    .sort()
}

export function migrateHistoricalReviewEvent(event) {
  check(isPlainObject(event), 'UNSUPPORTED_SCHEMA')
  check(event.schemaVersion === 1, 'UNSUPPORTED_SCHEMA')
  check(isId(event.campaignId), 'INVALID_FIELD')
  check(Number.isSafeInteger(event.campaignRev) && event.campaignRev >= 1, 'INVALID_REVISION')
  check(typeof event.type === 'string' && event.type.length > 0, 'UNKNOWN_TYPE')
  return event
}

export function nextHistoricalReviewState(previous, event) {
  check(isPlainObject(previous) && isPlainObject(event), 'INVALID_STATE')
  switch (event.type) {
    case 'campaign_started': return event.audit ? 'testing' : 'working'
    case 'snapshot_sealed': return 'testing'
    case 'tests_completed': return 'reviewing'
    case 'review_submitted': return 'triage'
    case 'review_rejected': return event.reason === 'version_changed' ? 'testing' : 'reviewing'
    case 'triaged': return event.findingIds?.length ? 'fixing' : 'final_check'
    case 'fixes_completed': return 'testing'
    case 'paused': return 'paused'
    case 'resumed': return event.resumeState ?? previous.state
    case 'final_checked': return event.passed ? 'final_check' : 'triage'
    case 'closed': return event.outcome
    default: return previous.state
  }
}
