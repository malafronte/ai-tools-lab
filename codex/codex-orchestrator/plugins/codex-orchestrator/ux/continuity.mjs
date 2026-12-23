// Pure continuity contract for UX-08.
//
// Snapshots contain only enumerated metadata, pseudonymous identifiers and
// logical paths. They never carry consents, trust decisions, credentials,
// transcripts, prompts or absolute paths. Authoritative policy and assistance
// sources are re-read by the adapter before a resume is claimed.

import { createHash } from 'node:crypto'

import { applyTimeResume } from './assistance.mjs'
import { explainPolicy } from './policy.mjs'

export const CONTINUITY_SCHEMA_VERSION = 1
export const CONTINUITY_KIND = 'cxo-ux-continuity-snapshot'
export const CONTINUITY_STORE_KIND = 'cxo-ux-continuity-state'
export const CONTINUITY_STATUSES = Object.freeze([
  'suspended', 'prepared', 'claimed', 'reconciled', 'stopped', 'expired',
])
export const CONTINUITY_PREFERENCES = Object.freeze([
  'activity', 'session', 'permanent',
])
export const CONTINUITY_RUN_STATES = Object.freeze([
  'running', 'paused', 'stopped', 'ended', 'completed', 'terminal', 'unknown',
])
export const CONTINUITY_WORKER_STATES = Object.freeze([
  'active', 'idle', 'unreachable', 'released', 'unknown',
])
export const CONTINUITY_OWNERSHIP_STATES = Object.freeze([
  'owned', 'released', 'unknown',
])
export const CONTINUITY_OBJECTIVES = Object.freeze([
  'general', 'coding', 'feature', 'refactor', 'bugfix', 'algorithm',
  'architecture', 'performance', 'security', 'database', 'ui',
  'infrastructure', 'unit-test', 'integration-test', 'documentation',
  'analysis', 'writing', 'creative-writing', 'editing', 'translation',
  'documents', 'presentations', 'spreadsheets', 'graphic-design',
  'illustration', 'image-editing', 'video', 'animation', 'audio',
  'multimedia',
])
export const CONTINUITY_OBJECTIVE_LABELS = Object.freeze({
  general: 'attività generale',
  coding: 'sviluppo software',
  feature: 'nuova funzionalità',
  refactor: 'riorganizzazione del codice',
  bugfix: 'correzione di un difetto',
  algorithm: 'algoritmo',
  architecture: 'architettura',
  performance: 'prestazioni',
  security: 'sicurezza',
  database: 'database',
  ui: 'interfaccia utente',
  infrastructure: 'infrastruttura',
  'unit-test': 'test unitari',
  'integration-test': 'test di integrazione',
  documentation: 'documentazione',
  analysis: 'analisi',
  writing: 'scrittura',
  'creative-writing': 'scrittura creativa',
  editing: 'revisione testuale',
  translation: 'traduzione',
  documents: 'documenti',
  presentations: 'presentazioni',
  spreadsheets: 'fogli di calcolo',
  'graphic-design': 'grafica',
  illustration: 'illustrazione',
  'image-editing': 'modifica immagini',
  video: 'video',
  animation: 'animazione',
  audio: 'audio',
  multimedia: 'multimedia',
})
export const CONTINUITY_ACTIVITY_KINDS = Object.freeze([
  'task', 'review', 'campaign', 'test',
])
export const CONTINUITY_ACTIVITY_STATES = Object.freeze([
  'pending', 'active', 'paused', 'blocked', 'completed', 'failed',
  'cancelled', 'unknown',
])
export const CONTINUITY_FILE_STATES = Object.freeze([
  'unchanged', 'modified', 'proposed', 'deleted', 'unknown',
])
export const CONTINUITY_PROOF_KINDS = Object.freeze([
  'test', 'review', 'build', 'hash', 'helper',
])
export const CONTINUITY_CAMPAIGN_STATES = Object.freeze([
  'active', 'paused', 'stopped', 'completed', 'failed', 'unknown',
])
export const CONTINUITY_REVIEW_STATES = Object.freeze([
  'pending', 'active', 'passed', 'failed', 'blocked', 'unknown',
])
export const CONTINUITY_REVIEW_VERDICTS = Object.freeze([
  'verified', 'rejected', 'unknown',
])
export const CONTINUITY_RUN_ACTIONS = Object.freeze([
  'spawn', 'guide', 'replace', 'resume', 'correct', 'takeover', 'blocked',
  'verified', 'review_rejected', 'continue', 'unknown',
])
export const CONTINUITY_HELP_STATUSES = Object.freeze([
  'requested', 'replied', 'delivery_attempted', 'delivery_accepted',
  'delivered', 'delivery_unknown', 'delivery_error', 'applied_verified',
  'applied_not_verified', 'abandoned', 'replaced', 'blocked', 'takeover',
  'run_terminal', 'unknown',
])
export const CONTINUITY_DELIVERY_STATES = Object.freeze([
  'attempted', 'accepted', 'confirmed', 'unknown', 'error',
])
export const CONTINUITY_ASSISTANCE_RUN_STATES = Object.freeze([
  'running', 'paused', 'stopped', 'ended', 'terminal', 'unknown',
])
export const CONTINUITY_ASSISTANCE_OUTCOMES = Object.freeze([
  'verified', 'failed', 'blocked', 'takeover', 'cancelled', 'unavailable',
  'incomplete', 'review_rejected',
])
export const CONTINUITY_RELEASE_SOURCES = Object.freeze([
  'host', 'resource-coordinator',
])
export const CONTINUITY_STOP_REASONS = Object.freeze(['user', 'terminal'])
export const CONTINUITY_PREFERENCE_MODES = Object.freeze([
  'temporary', 'permanent',
])

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/
const PROJECT_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/
const TOKEN_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,255}$/
const PROVIDER_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const MODEL_RE = /^(?:[A-Za-z0-9][A-Za-z0-9._-]{0,63}\/)?[A-Za-z0-9][A-Za-z0-9_.:+-]{0,127}$/
const EFFORT_RE = /^[a-z][a-z0-9_-]{0,31}$/
const UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
const HASH_RE = /^[0-9a-f]{64}$/
const HELP_RE = /^H[1-9]\d{0,5}$/
const CURRENCY_RE = /^[A-Z]{3}$/
const LOGICAL_SEGMENT_RE = /^[A-Za-z0-9.][A-Za-z0-9._-]{0,79}$/

const SNAPSHOT_FIELDS = new Set([
  'schemaVersion', 'snapshotId', 'projectKey', 'createdAt', 'expiresAt',
  'risk', 'objective', 'supervisor', 'source', 'activities', 'files',
  'proofs', 'runs', 'campaigns', 'reviews', 'workers', 'pendingHelp',
  'resources', 'budgets', 'limits', 'recipient',
])
const DRAFT_FIELDS = new Set([
  'projectKey', 'risk', 'objective', 'supervisor', 'source', 'activities',
  'files', 'proofs', 'runs', 'campaigns', 'reviews', 'workers', 'pendingHelp',
  'resources', 'budgets', 'limits', 'recipient',
])
const ENVELOPE_FIELDS = new Set([
  'schemaVersion', 'kind', 'revision', 'status', 'snapshotId', 'snapshot',
  'snapshotDigest', 'draft', 'claim', 'reconciliation', 'stop', 'expiredAt',
  'createdAt', 'updatedAt',
])

function fail(code, message, { action = '', blockers = null, detail = '' } = {}) {
  const error = new Error(message)
  error.code = code
  if (action) error.action = action
  if (detail) error.detail = detail
  if (blockers) error.blockers = blockers
  throw error
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function has(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key)
}

function checkFields(value, allowed, label) {
  if (!isPlainObject(value)) fail('CONTINUITY_INVALID_FIELD', `${label} non valido`)
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      fail('CONTINUITY_UNKNOWN_FIELD', `Campo sconosciuto in ${label}: ${key}`,
        { action: 'Rimuovere il campo non previsto dal contratto di continuità.' })
    }
  }
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort()
      .filter(key => value[key] !== undefined)
      .map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

function sha256(value) {
  return createHash('sha256').update(canonicalJson(value)).digest('hex')
}

function normalizeString(value, key, regex, label, { optional = false } = {}) {
  if (value === undefined || value === null) {
    if (optional) return null
    fail('CONTINUITY_MISSING_FIELD', `${key} obbligatorio in ${label}`)
  }
  if (typeof value !== 'string' || !regex.test(value)) {
    fail('CONTINUITY_INVALID_FIELD', `${key} non valido in ${label}`)
  }
  return value
}

function normalizeTimestamp(value, key, label, { optional = false } = {}) {
  if (value === undefined || value === null) {
    if (optional) return null
    fail('CONTINUITY_MISSING_FIELD', `${key} obbligatorio in ${label}`)
  }
  if (typeof value !== 'string' || !UTC_RE.test(value)
      || !Number.isFinite(Date.parse(value))
      || new Date(value).toISOString() !== value) {
    fail('CONTINUITY_INVALID_FIELD', `${key} deve essere un istante UTC valido in ${label}`)
  }
  return value
}

function normalizeEnum(value, key, allowed, label, { optional = false } = {}) {
  if (value === undefined || value === null) {
    if (optional) return null
    fail('CONTINUITY_MISSING_FIELD', `${key} obbligatorio in ${label}`)
  }
  if (!allowed.includes(value)) {
    fail('CONTINUITY_INVALID_FIELD', `${key} non valido in ${label}`)
  }
  return value
}

function normalizeInteger(value, key, label,
  { min = 0, max = Number.MAX_SAFE_INTEGER, optional = false, fallback = 0 } = {}) {
  if (value === undefined || value === null) {
    if (optional) return null
    if (fallback !== undefined) return fallback
    fail('CONTINUITY_MISSING_FIELD', `${key} obbligatorio in ${label}`)
  }
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    fail('CONTINUITY_INVALID_FIELD', `${key} non valido in ${label}`)
  }
  return value
}

function normalizeBoolean(value, key, label, { optional = false, fallback = false } = {}) {
  if (value === undefined || value === null) {
    if (optional) return null
    return fallback
  }
  if (typeof value !== 'boolean') fail('CONTINUITY_INVALID_FIELD', `${key} non valido in ${label}`)
  return value
}

function normalizeSchema(value, label, { allowMissing = false } = {}) {
  if (value === undefined || value === null) {
    if (allowMissing) return CONTINUITY_SCHEMA_VERSION
    fail('CONTINUITY_MISSING_FIELD', `schemaVersion obbligatorio in ${label}`)
  }
  if (value !== CONTINUITY_SCHEMA_VERSION) {
    fail('CONTINUITY_UNSUPPORTED_SCHEMA', `Versione schema non supportata in ${label}`)
  }
  return value
}

function normalizeLogicalPath(value, label = 'percorso logico') {
  if (typeof value !== 'string' || value.length === 0 || value.length > 240
      || value.includes('\\') || value.includes(':') || value.startsWith('/')
      || value.endsWith('/') || /[\u0000-\u001f\u007f]/.test(value)) {
    fail('CONTINUITY_INVALID_FIELD', `${label} non valido`)
  }
  const parts = value.split('/')
  if (parts.some(part => !LOGICAL_SEGMENT_RE.test(part) || part === '.' || part === '..')) {
    fail('CONTINUITY_INVALID_FIELD', `${label} deve essere relativo e senza traversal`)
  }
  return parts.join('/')
}

export function normalizeContinuityRoute(value, label = 'rotta') {
  checkFields(value, new Set(['provider', 'model', 'effort']), label)
  return {
    provider: normalizeString(value.provider, 'provider', PROVIDER_RE, label),
    model: normalizeString(value.model, 'model', MODEL_RE, label),
    effort: normalizeString(value.effort, 'effort', EFFORT_RE, label),
  }
}

export function routeToModelId(route) {
  const value = normalizeContinuityRoute(route)
  if (value.model.includes('/')) return value.model
  if (value.provider === 'openai') return value.model
  return `${value.provider}/${value.model}`
}

export function routeFromSupervisorConfig(supervisor) {
  if (!isPlainObject(supervisor)) {
    fail('CONTINUITY_INVALID_FIELD', 'Supervisore configurato non valido')
  }
  const model = normalizeString(supervisor.model, 'model', MODEL_RE, 'supervisore configurato')
  const effort = normalizeString(supervisor.effort, 'effort', EFFORT_RE, 'supervisore configurato')
  const slash = model.indexOf('/')
  const provider = slash > 0
    ? normalizeString(model.slice(0, slash), 'provider', PROVIDER_RE, 'supervisore configurato')
    : 'openai'
  const modelName = slash > 0 ? model.slice(slash + 1) : model
  return normalizeContinuityRoute({ provider, model: modelName, effort }, 'supervisore configurato')
}

export function normalizeIdentityObservation(value) {
  checkFields(value, new Set(['status', 'effective', 'warningKey']), 'osservazione identità')
  const status = normalizeEnum(value.status, 'status', ['observed', 'divergent', 'unknown'],
    'osservazione identità')
  if (!isPlainObject(value.effective)) {
    fail('CONTINUITY_INVALID_FIELD', 'effective non valido nell’osservazione identità')
  }
  checkFields(value.effective,
    new Set(['provider', 'model', 'effort', 'source', 'at', 'scope']),
    'identità effettiva')
  const effective = {
    provider: value.effective.provider === null || value.effective.provider === undefined
      ? null : normalizeString(value.effective.provider, 'provider', PROVIDER_RE, 'identità effettiva'),
    model: value.effective.model === null || value.effective.model === undefined
      ? null : normalizeString(value.effective.model, 'model', MODEL_RE, 'identità effettiva'),
    effort: value.effective.effort === null || value.effective.effort === undefined
      ? null : normalizeString(value.effective.effort, 'effort', EFFORT_RE, 'identità effettiva'),
    source: value.effective.source === null || value.effective.source === undefined
      ? null : normalizeString(value.effective.source, 'source', TOKEN_RE, 'identità effettiva'),
    at: value.effective.at === null || value.effective.at === undefined
      ? null : normalizeTimestamp(value.effective.at, 'at', 'identità effettiva'),
    scope: value.effective.scope === null || value.effective.scope === undefined
      ? null : normalizeString(value.effective.scope, 'scope', TOKEN_RE, 'identità effettiva'),
  }
  const warningKey = value.warningKey === null || value.warningKey === undefined
    ? null : normalizeString(value.warningKey, 'warningKey', TOKEN_RE, 'osservazione identità')
  return { status, effective, warningKey }
}

export function policyIdentityFromObservation(observation, role = 'supervisor') {
  const normalized = normalizeIdentityObservation(observation)
  const complete = normalized.status !== 'unknown'
    && normalized.effective.provider !== null
    && normalized.effective.model !== null
    && normalized.effective.effort !== null
  if (!complete) {
    return { status: 'unknown', model: null, role, verified: false }
  }
  return {
    status: 'observed',
    model: routeToModelId({
      provider: normalized.effective.provider,
      model: normalized.effective.model,
      effort: normalized.effective.effort,
    }),
    role,
    verified: true,
  }
}

export function evaluateSupervisorPolicy({
  observation,
  configuredRoute,
  role = 'supervisor',
  risk = 0,
  projectKey,
  constraints = {},
  trust = null,
  now,
  requireIdentity = true,
}) {
  const normalized = normalizeIdentityObservation(observation)
  const configured = normalizeContinuityRoute(configuredRoute, 'rotta configurata')
  const complete = normalized.status !== 'unknown'
    && normalized.effective.provider !== null
    && normalized.effective.model !== null
    && normalized.effective.effort !== null
  const model = complete
    ? routeToModelId({
      provider: normalized.effective.provider,
      model: normalized.effective.model,
      effort: normalized.effective.effort,
    })
    : routeToModelId(configured)
  const mode = constraints.mode ?? 'openai-only'
  const evaluated = explainPolicy({
    schemaVersion: 1,
    model,
    role,
    risk,
    projectKey,
    mode,
    providerMode: constraints.providerMode ?? mode,
    openaiOnly: constraints.openaiOnly === true,
    allowedModels: Array.isArray(constraints.allowedModels) ? constraints.allowedModels : [],
    maxExternalRisk: constraints.maxExternalRisk ?? 0,
    sensitive: constraints.sensitive === true,
    blocked: constraints.blocked === true,
    trust: trust ?? { legacyProviders: ['openai'], decisions: [], revocations: [] },
    identity: policyIdentityFromObservation(normalized, role),
    requireIdentity: requireIdentity === true,
    now,
  })
  if (evaluated.allowed && requireIdentity === true && !complete) {
    return {
      allowed: false,
      reason: 'IDENTITY_REQUIRED',
      detail: 'identity_proof_missing',
    }
  }
  return evaluated
}

export function policyConstraintsFromStatus(status) {
  if (!isPlainObject(status)) return { mode: 'openai-only', providerMode: 'openai-only' }
  const mode = status.providerPolicy?.mode ?? status.mode ?? 'openai-only'
  return {
    mode,
    providerMode: status.providerMode ?? mode,
    openaiOnly: status.openaiOnly === true || status.globalOpenaiOnly === true,
    allowedModels: Array.isArray(status.externalModels)
      ? [...status.externalModels]
      : Array.isArray(status.providerPolicy?.allowedModels)
        ? [...status.providerPolicy.allowedModels] : [],
    maxExternalRisk: status.maxExternalRisk ?? status.providerPolicy?.maxExternalRisk ?? 0,
    sensitive: status.sensitive === true,
    blocked: Boolean(status.blockedReason),
  }
}

export function continuityConfigVersion(value) {
  const source = isPlainObject(value) ? value : {}
  const subset = {
    mode: source.mode ?? source.providerPolicy?.mode ?? null,
    providerMode: source.providerMode ?? null,
    openaiOnly: source.openaiOnly === true,
    profile: source.profile ?? null,
    supervisor: source.supervisor
      ? { model: source.supervisor.model ?? null, effort: source.supervisor.effort ?? null }
      : null,
    externalModels: Array.isArray(source.externalModels) ? [...source.externalModels].sort() : [],
    maxExternalRisk: source.maxExternalRisk ?? null,
    sensitive: source.sensitive === true,
    enabled: source.enabled !== false,
  }
  return `cfg_${sha256(subset).slice(0, 32)}`
}

function normalizeObjective(value) {
  checkFields(value, new Set(['category', 'summaryRef']), 'obiettivo')
  return {
    category: normalizeEnum(value.category, 'category', CONTINUITY_OBJECTIVES, 'obiettivo'),
    summaryRef: value.summaryRef === undefined || value.summaryRef === null
      ? null : normalizeString(value.summaryRef, 'summaryRef', TOKEN_RE, 'obiettivo'),
  }
}

function normalizeCost(value) {
  if (value === undefined || value === null) return null
  checkFields(value, new Set(['currency', 'amountMinor']), 'costo')
  return {
    currency: normalizeString(value.currency, 'currency', CURRENCY_RE, 'costo'),
    amountMinor: normalizeInteger(value.amountMinor, 'amountMinor', 'costo', { min: 0 }),
  }
}

function normalizeLimits(value = {}) {
  checkFields(value, new Set([
    'maxRounds', 'maxCorrections', 'maxAttempts', 'maxEvents', 'maxSpawns',
    'timeLimit',
  ]), 'limiti')
  const limits = {}
  for (const key of [
    'maxRounds', 'maxCorrections', 'maxAttempts', 'maxEvents', 'maxSpawns',
  ]) {
    limits[key] = normalizeInteger(value[key], key, 'limiti', { optional: true, fallback: null })
  }
  limits.timeLimit = normalizeInteger(value.timeLimit, 'timeLimit', 'limiti',
    { optional: true, fallback: null, min: 1 })
  return limits
}

function normalizeCounters(value = {}) {
  checkFields(value, new Set([
    'rev', 'attempt', 'corrections', 'help', 'spawns', 'round',
  ]), 'contatori')
  return {
    rev: normalizeInteger(value.rev, 'rev', 'contatori', { fallback: 0 }),
    attempt: normalizeInteger(value.attempt, 'attempt', 'contatori', { fallback: 0 }),
    corrections: normalizeInteger(value.corrections, 'corrections', 'contatori', { fallback: 0 }),
    help: normalizeInteger(value.help, 'help', 'contatori', { fallback: 0 }),
    spawns: normalizeInteger(value.spawns, 'spawns', 'contatori', { fallback: 0 }),
    round: normalizeInteger(value.round, 'round', 'contatori', { fallback: 0 }),
  }
}

function normalizeConsumption(value = {}) {
  checkFields(value, new Set(['tokens', 'cost']), 'consumi')
  return {
    tokens: normalizeInteger(value.tokens, 'tokens', 'consumi', { optional: true, fallback: null }),
    cost: normalizeCost(value.cost),
  }
}

function normalizePreferenceRef(value, projectKey) {
  if (value === undefined || value === null) return null
  checkFields(value, new Set([
    'preferenceId', 'mode', 'projectKey', 'chatRef', 'activityRef', 'route',
    'startedAt', 'expiresAt',
  ]), 'preferenza supervisore')
  const mode = normalizeEnum(value.mode, 'mode', CONTINUITY_PREFERENCES,
    'preferenza supervisore')
  const prefProject = normalizeString(value.projectKey, 'projectKey', PROJECT_KEY_RE,
    'preferenza supervisore')
  if (projectKey && prefProject !== projectKey) {
    fail('CONTINUITY_SCOPE_MISMATCH', 'Preferenza per un altro progetto')
  }
  const startedAt = normalizeTimestamp(value.startedAt, 'startedAt', 'preferenza supervisore')
  const expiresAt = normalizeTimestamp(value.expiresAt, 'expiresAt',
    'preferenza supervisore', { optional: true })
  if (mode === 'session' && expiresAt === null) {
    fail('CONTINUITY_INVALID_FIELD', 'Una preferenza di sessione richiede expiresAt')
  }
  if (mode === 'permanent' && expiresAt !== null) {
    fail('CONTINUITY_INVALID_FIELD', 'Una preferenza permanente non può scadere')
  }
  if (expiresAt !== null && Date.parse(expiresAt) <= Date.parse(startedAt)) {
    fail('CONTINUITY_INVALID_FIELD', 'Scadenza della preferenza non successiva all’inizio')
  }
  return {
    preferenceId: normalizeString(value.preferenceId, 'preferenceId', ID_RE,
      'preferenza supervisore'),
    mode,
    projectKey: prefProject,
    chatRef: normalizeString(value.chatRef, 'chatRef', ID_RE,
      'preferenza supervisore', { optional: true }),
    activityRef: normalizeString(value.activityRef, 'activityRef', ID_RE,
      'preferenza supervisore', { optional: true }),
    route: normalizeContinuityRoute(value.route, 'rotta preferenza'),
    startedAt,
    expiresAt,
  }
}

function normalizeSupervisor(value, projectKey) {
  checkFields(value, new Set([
    'configured', 'effective', 'source', 'preference', 'warningKey',
  ]), 'supervisore continuità')
  const source = normalizeEnum(value.source, 'source', ['configured', 'preference'],
    'supervisore continuità')
  const preference = normalizePreferenceRef(value.preference, projectKey)
  if (source === 'preference' && preference === null) {
    fail('CONTINUITY_INVALID_FIELD', 'Origine preference senza preferenza')
  }
  if (source === 'configured' && preference !== null) {
    fail('CONTINUITY_INVALID_FIELD', 'Origine configurata con preferenza incongruente')
  }
  return {
    configured: normalizeContinuityRoute(value.configured, 'supervisore configurato'),
    effective: normalizeContinuityRoute(value.effective, 'supervisore effettivo'),
    source,
    preference,
    warningKey: value.warningKey === undefined || value.warningKey === null
      ? null : normalizeString(value.warningKey, 'warningKey', TOKEN_RE,
        'supervisore continuità'),
  }
}

function normalizeSource(value) {
  checkFields(value, new Set([
    'configVersion', 'policyRevision', 'assistanceRevision', 'resourceRevision',
  ]), 'revisioni sorgente')
  if (!isPlainObject(value.policyRevision)) {
    fail('CONTINUITY_INVALID_FIELD', 'policyRevision non valida')
  }
  checkFields(value.policyRevision, new Set(['global', 'project']), 'policyRevision')
  return {
    configVersion: normalizeString(value.configVersion, 'configVersion', TOKEN_RE,
      'revisioni sorgente'),
    policyRevision: {
      global: normalizeInteger(value.policyRevision.global, 'global', 'policyRevision'),
      project: normalizeInteger(value.policyRevision.project, 'project', 'policyRevision',
        { optional: true, fallback: null }),
    },
    assistanceRevision: normalizeString(value.assistanceRevision, 'assistanceRevision',
      TOKEN_RE, 'revisioni sorgente'),
    resourceRevision: normalizeString(value.resourceRevision, 'resourceRevision',
      TOKEN_RE, 'revisioni sorgente', { optional: true }),
  }
}

function normalizeRecipient(value) {
  if (value === undefined || value === null) return null
  checkFields(value, new Set(['recipientRef', 'role', 'identity']), 'destinatario')
  const role = normalizeEnum(value.role ?? 'supervisor', 'role', ['supervisor'], 'destinatario')
  return {
    recipientRef: normalizeString(value.recipientRef, 'recipientRef', ID_RE, 'destinatario'),
    role,
    identity: value.identity === undefined || value.identity === null
      ? null : normalizeContinuityRoute(value.identity, 'identità destinatario'),
  }
}

function normalizeActivity(value) {
  checkFields(value, new Set(['activityId', 'kind', 'status', 'logicalRef']), 'attività')
  return {
    activityId: normalizeString(value.activityId, 'activityId', ID_RE, 'attività'),
    kind: normalizeEnum(value.kind, 'kind', CONTINUITY_ACTIVITY_KINDS, 'attività'),
    status: normalizeEnum(value.status, 'status', CONTINUITY_ACTIVITY_STATES, 'attività'),
    logicalRef: normalizeString(value.logicalRef, 'logicalRef', TOKEN_RE, 'attività', { optional: true }),
  }
}

function normalizeFile(value) {
  checkFields(value, new Set(['logicalPath', 'sha256', 'state']), 'file logico')
  const digest = value.sha256 === undefined || value.sha256 === null
    ? null : normalizeString(value.sha256, 'sha256', HASH_RE, 'file logico')
  return {
    logicalPath: normalizeLogicalPath(value.logicalPath, 'file logico'),
    sha256: digest,
    state: normalizeEnum(value.state, 'state', CONTINUITY_FILE_STATES, 'file logico'),
  }
}

function normalizeProof(value) {
  checkFields(value, new Set(['proofId', 'kind', 'digest', 'verified']), 'prova')
  const digest = value.digest === undefined || value.digest === null
    ? null : normalizeString(value.digest, 'digest', HASH_RE, 'prova')
  return {
    proofId: normalizeString(value.proofId, 'proofId', ID_RE, 'prova'),
    kind: normalizeEnum(value.kind, 'kind', CONTINUITY_PROOF_KINDS, 'prova'),
    digest,
    verified: normalizeBoolean(value.verified, 'verified', 'prova', { fallback: false }),
  }
}

function normalizeRun(value) {
  checkFields(value, new Set([
    'runId', 'status', 'action', 'counters', 'limits', 'consumption',
    'pendingHelpId', 'workerRef',
  ]), 'run')
  return {
    runId: normalizeString(value.runId, 'runId', ID_RE, 'run'),
    status: normalizeEnum(value.status, 'status', CONTINUITY_RUN_STATES, 'run'),
    action: value.action === undefined || value.action === null
      ? null : normalizeEnum(value.action, 'action', CONTINUITY_RUN_ACTIONS, 'run'),
    counters: normalizeCounters(value.counters),
    limits: normalizeLimits(value.limits),
    consumption: normalizeConsumption(value.consumption),
    pendingHelpId: value.pendingHelpId === undefined || value.pendingHelpId === null
      ? null : normalizeString(value.pendingHelpId, 'pendingHelpId', HELP_RE, 'run'),
    workerRef: value.workerRef === undefined || value.workerRef === null
      ? null : normalizeString(value.workerRef, 'workerRef', ID_RE, 'run'),
  }
}

function normalizeCampaign(value) {
  checkFields(value, new Set(['campaignId', 'status', 'round', 'reviewId']), 'campagna')
  return {
    campaignId: normalizeString(value.campaignId, 'campaignId', ID_RE, 'campagna'),
    status: normalizeEnum(value.status, 'status', CONTINUITY_CAMPAIGN_STATES, 'campagna'),
    round: normalizeInteger(value.round, 'round', 'campagna', { fallback: 0 }),
    reviewId: normalizeString(value.reviewId, 'reviewId', ID_RE, 'campagna', { optional: true }),
  }
}

function normalizeReview(value) {
  checkFields(value, new Set(['reviewId', 'status', 'round', 'verdict']), 'review')
  return {
    reviewId: normalizeString(value.reviewId, 'reviewId', ID_RE, 'review'),
    status: normalizeEnum(value.status, 'status', CONTINUITY_REVIEW_STATES, 'review'),
    round: normalizeInteger(value.round, 'round', 'review', { fallback: 0 }),
    verdict: value.verdict === undefined || value.verdict === null
      ? null : normalizeEnum(value.verdict, 'verdict', CONTINUITY_REVIEW_VERDICTS, 'review'),
  }
}

function normalizeOwnership(value) {
  if (value === undefined || value === null) {
    return { ownerRef: 'unassigned', state: 'unknown', proofId: null }
  }
  checkFields(value, new Set(['ownerRef', 'state', 'proofId']), 'proprietà worker')
  const state = normalizeEnum(value.state, 'state', CONTINUITY_OWNERSHIP_STATES,
    'proprietà worker')
  const proofId = normalizeString(value.proofId, 'proofId', ID_RE,
    'proprietà worker', { optional: true })
  if (state === 'released' && proofId === null) {
    fail('CONTINUITY_INVALID_FIELD', 'Una proprietà rilasciata richiede proofId')
  }
  return {
    ownerRef: normalizeString(value.ownerRef, 'ownerRef', ID_RE, 'proprietà worker'),
    state,
    proofId,
  }
}

function normalizeWorker(value) {
  checkFields(value, new Set([
    'workerRef', 'runId', 'state', 'space', 'ownership',
  ]), 'worker')
  const state = normalizeEnum(value.state, 'state', CONTINUITY_WORKER_STATES, 'worker')
  const ownership = normalizeOwnership(value.ownership)
  if ((state === 'released') !== (ownership.state === 'released')) {
    fail('CONTINUITY_INVALID_FIELD', 'Stato worker e proprietà devono essere coerenti')
  }
  return {
    workerRef: normalizeString(value.workerRef, 'workerRef', ID_RE, 'worker'),
    runId: normalizeString(value.runId, 'runId', ID_RE, 'worker', { optional: true }),
    state,
    space: value.space === undefined || value.space === null
      ? null : normalizeLogicalPath(value.space, 'spazio worker'),
    ownership,
  }
}

function normalizePendingHelp(value) {
  checkFields(value, new Set([
    'runId', 'helpId', 'status', 'deliveryState', 'deliveryAttempt', 'replyRecorded',
  ]), 'richiesta assistenza pendente')
  return {
    runId: normalizeString(value.runId, 'runId', ID_RE, 'richiesta assistenza pendente'),
    helpId: normalizeString(value.helpId, 'helpId', HELP_RE, 'richiesta assistenza pendente'),
    status: normalizeEnum(value.status, 'status', CONTINUITY_HELP_STATUSES,
      'richiesta assistenza pendente'),
    deliveryState: value.deliveryState === undefined || value.deliveryState === null
      ? null : normalizeEnum(value.deliveryState, 'deliveryState',
        CONTINUITY_DELIVERY_STATES, 'richiesta assistenza pendente'),
    deliveryAttempt: normalizeInteger(value.deliveryAttempt, 'deliveryAttempt',
      'richiesta assistenza pendente', { fallback: 0 }),
    replyRecorded: normalizeBoolean(value.replyRecorded, 'replyRecorded',
      'richiesta assistenza pendente', { fallback: false }),
  }
}

const RESOURCE_KINDS = Object.freeze([
  'path', 'sqlite', 'symlink', 'hardlink', 'chromium', 'secondRoot', 'process', 'network',
])
const RESOURCE_OPERATIONS = Object.freeze([
  'read', 'write', 'create-link', 'launch', 'execute', 'connect',
])
const RESERVATION_ROLES = Object.freeze(['owner', 'follower', 'reused', 'none'])
// Stessi stati del contratto risorse UX-06, mantenuti interni al plugin così
// l'installazione del plugin resta autosufficiente.
const RESOURCE_STATES = Object.freeze(['unknown', 'available', 'denied', 'missing'])

function normalizeResource(value) {
  checkFields(value, new Set([
    'resourceKey', 'kind', 'operation', 'state', 'reservation',
    'reservationRef', 'workerRef',
  ]), 'risorsa')
  return {
    resourceKey: normalizeString(value.resourceKey, 'resourceKey', TOKEN_RE, 'risorsa'),
    kind: normalizeEnum(value.kind, 'kind', RESOURCE_KINDS, 'risorsa'),
    operation: normalizeEnum(value.operation, 'operation', RESOURCE_OPERATIONS, 'risorsa'),
    state: normalizeEnum(value.state, 'state', RESOURCE_STATES, 'risorsa'),
    reservation: normalizeEnum(value.reservation ?? 'none', 'reservation',
      RESERVATION_ROLES, 'risorsa'),
    reservationRef: normalizeString(value.reservationRef, 'reservationRef', ID_RE,
      'risorsa', { optional: true }),
    workerRef: normalizeString(value.workerRef, 'workerRef', ID_RE, 'risorsa', { optional: true }),
  }
}

function normalizeBudgets(value = {}) {
  checkFields(value, new Set(['tokensUsed', 'cost', 'limits']), 'budget')
  const limits = value.limits === undefined || value.limits === null
    ? { maxTokens: null, maxCost: null }
    : (() => {
      checkFields(value.limits, new Set(['maxTokens', 'maxCost']), 'limiti budget')
      return {
        maxTokens: normalizeInteger(value.limits.maxTokens, 'maxTokens', 'limiti budget',
          { optional: true, fallback: null }),
        maxCost: normalizeCost(value.limits.maxCost),
      }
    })()
  return {
    tokensUsed: normalizeInteger(value.tokensUsed, 'tokensUsed', 'budget',
      { optional: true, fallback: null }),
    cost: normalizeCost(value.cost),
    limits,
  }
}

function normalizeArray(value, normalizer, label) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) fail('CONTINUITY_INVALID_FIELD', `${label} non valido`)
  return value.map(normalizer)
}

function normalizeDraftFields(value, projectKey) {
  return {
    projectKey,
    risk: normalizeInteger(value.risk, 'risk', 'bozza continuità', {
      optional: true, fallback: 0, max: 2,
    }),
    objective: normalizeObjective(value.objective),
    supervisor: normalizeSupervisor(value.supervisor, projectKey),
    source: normalizeSource(value.source),
    activities: normalizeArray(value.activities, normalizeActivity, 'attività'),
    files: normalizeArray(value.files, normalizeFile, 'file logici'),
    proofs: normalizeArray(value.proofs, normalizeProof, 'prove'),
    runs: normalizeArray(value.runs, normalizeRun, 'run'),
    campaigns: normalizeArray(value.campaigns, normalizeCampaign, 'campagne'),
    reviews: normalizeArray(value.reviews, normalizeReview, 'review'),
    workers: normalizeArray(value.workers, normalizeWorker, 'worker'),
    pendingHelp: normalizeArray(value.pendingHelp, normalizePendingHelp,
      'richieste assistenza pendenti'),
    resources: normalizeArray(value.resources, normalizeResource, 'risorse'),
    budgets: normalizeBudgets(value.budgets),
    limits: normalizeLimits(value.limits),
    recipient: normalizeRecipient(value.recipient),
  }
}

export function normalizeContinuityDraft(value, { projectKey = null } = {}) {
  checkFields(value, DRAFT_FIELDS, 'bozza continuità')
  const key = normalizeString(value.projectKey ?? projectKey, 'projectKey', PROJECT_KEY_RE,
    'bozza continuità')
  if (projectKey !== null && key !== projectKey) {
    fail('CONTINUITY_SCOPE_MISMATCH', 'Bozza di continuità per un altro progetto')
  }
  return normalizeDraftFields(value, key)
}

export function validateContinuitySnapshot(value) {
  checkFields(value, SNAPSHOT_FIELDS, 'snapshot continuità')
  normalizeSchema(value.schemaVersion, 'snapshot continuità')
  const projectKey = normalizeString(value.projectKey, 'projectKey', PROJECT_KEY_RE,
    'snapshot continuità')
  const createdAt = normalizeTimestamp(value.createdAt, 'createdAt', 'snapshot continuità')
  const expiresAt = normalizeTimestamp(value.expiresAt, 'expiresAt', 'snapshot continuità')
  if (Date.parse(expiresAt) <= Date.parse(createdAt)) {
    fail('CONTINUITY_INVALID_FIELD', 'La scadenza dello snapshot deve essere successiva alla creazione')
  }
  const fields = normalizeDraftFields(value, projectKey)
  return {
    schemaVersion: CONTINUITY_SCHEMA_VERSION,
    snapshotId: normalizeString(value.snapshotId, 'snapshotId', ID_RE, 'snapshot continuità'),
    projectKey,
    createdAt,
    expiresAt,
    ...fields,
  }
}

export function continuitySnapshotDigest(snapshot) {
  return sha256(validateContinuitySnapshot(snapshot))
}

export function createSuspendedContinuity({ snapshotId, projectKey, draft, now }) {
  const key = normalizeString(projectKey, 'projectKey', PROJECT_KEY_RE, 'sospensione continuità')
  const id = normalizeString(snapshotId, 'snapshotId', ID_RE, 'sospensione continuità')
  const at = normalizeTimestamp(now, 'now', 'sospensione continuità')
  const normalizedDraft = normalizeContinuityDraft(draft, { projectKey: key })
  const state = {
    schemaVersion: CONTINUITY_SCHEMA_VERSION,
    kind: CONTINUITY_KIND,
    revision: 1,
    status: 'suspended',
    snapshotId: id,
    snapshot: null,
    snapshotDigest: null,
    draft: normalizedDraft,
    claim: null,
    reconciliation: null,
    stop: null,
    expiredAt: null,
    createdAt: at,
    updatedAt: at,
  }
  return validateContinuityEnvelope(state)
}

export function prepareContinuity(state, { expiresAt, now }) {
  const current = validateContinuityEnvelope(state)
  if (current.status !== 'suspended') {
    fail('CONTINUITY_INVALID_STATE', 'Preparazione consentita solo da stato sospeso')
  }
  const at = normalizeTimestamp(now, 'now', 'preparazione continuità')
  const expiry = normalizeTimestamp(expiresAt, 'expiresAt', 'preparazione continuità')
  if (Date.parse(expiry) <= Date.parse(at)) {
    fail('CONTINUITY_INVALID_FIELD', 'La scadenza deve essere successiva alla preparazione')
  }
  const snapshot = validateContinuitySnapshot({
    schemaVersion: CONTINUITY_SCHEMA_VERSION,
    snapshotId: current.snapshotId,
    createdAt: at,
    expiresAt: expiry,
    ...current.draft,
  })
  const digest = continuitySnapshotDigest(snapshot)
  const next = validateContinuityEnvelope({
    ...current,
    revision: current.revision + 1,
    status: 'prepared',
    snapshot,
    snapshotDigest: digest,
    draft: null,
    updatedAt: at,
  })
  return { state: next, snapshot, snapshotDigest: digest }
}

function normalizeClaim(value) {
  if (value === undefined || value === null) return null
  checkFields(value, new Set(['at', 'eventId', 'recipientRef', 'chatRef', 'identity']),
    'presa in carico')
  return {
    at: normalizeTimestamp(value.at, 'at', 'presa in carico'),
    eventId: normalizeString(value.eventId, 'eventId', ID_RE, 'presa in carico'),
    recipientRef: normalizeString(value.recipientRef, 'recipientRef', ID_RE, 'presa in carico'),
    chatRef: normalizeString(value.chatRef, 'chatRef', ID_RE, 'presa in carico'),
    identity: normalizeContinuityRoute(value.identity, 'identità presa in carico'),
  }
}

function normalizeStop(value) {
  if (value === undefined || value === null) return null
  checkFields(value, new Set(['at', 'reason']), 'arresto continuità')
  return {
    at: normalizeTimestamp(value.at, 'at', 'arresto continuità'),
    reason: normalizeEnum(value.reason, 'reason', CONTINUITY_STOP_REASONS,
      'arresto continuità'),
  }
}

function normalizeReconciliation(value) {
  if (value === undefined || value === null) return null
  checkFields(value, new Set([
    'at', 'eventId', 'recipientRef', 'chatRef', 'workers', 'runs',
    'pendingHelp', 'timeResumed', 'deliveryReconcileRequired',
  ]), 'riconciliazione')
  return {
    at: normalizeTimestamp(value.at, 'at', 'riconciliazione'),
    eventId: normalizeString(value.eventId, 'eventId', ID_RE, 'riconciliazione'),
    recipientRef: normalizeString(value.recipientRef, 'recipientRef', ID_RE, 'riconciliazione'),
    chatRef: normalizeString(value.chatRef, 'chatRef', ID_RE, 'riconciliazione'),
    workers: normalizeArray(value.workers, normalizeWorker, 'worker riconciliati'),
    runs: normalizeArray(value.runs, normalizeRun, 'run riconciliati'),
    pendingHelp: normalizeArray(value.pendingHelp, normalizePendingHelp,
      'richieste riconciliate'),
    timeResumed: normalizeArray(value.timeResumed, (item) => {
      checkFields(item, new Set(['runId', 'timeLimit']), 'ripresa tempo')
      return {
        runId: normalizeString(item.runId, 'runId', ID_RE, 'ripresa tempo'),
        timeLimit: normalizeInteger(item.timeLimit, 'timeLimit', 'ripresa tempo', { min: 1 }),
      }
    }, 'riprese tempo'),
    deliveryReconcileRequired: normalizeBoolean(value.deliveryReconcileRequired,
      'deliveryReconcileRequired', 'riconciliazione', { fallback: false }),
  }
}

export function validateContinuityEnvelope(value) {
  checkFields(value, ENVELOPE_FIELDS, 'stato continuità')
  normalizeSchema(value.schemaVersion, 'stato continuità')
  if (value.kind !== CONTINUITY_KIND) {
    fail('CONTINUITY_INVALID_FIELD', 'Tipo stato continuità non valido')
  }
  const revision = normalizeInteger(value.revision, 'revision', 'stato continuità', { min: 1 })
  const status = normalizeEnum(value.status, 'status', CONTINUITY_STATUSES, 'stato continuità')
  const snapshotId = normalizeString(value.snapshotId, 'snapshotId', ID_RE, 'stato continuità')
  const snapshot = value.snapshot === null ? null : validateContinuitySnapshot(value.snapshot)
  const digest = value.snapshotDigest === null
    ? null : normalizeString(value.snapshotDigest, 'snapshotDigest', HASH_RE, 'stato continuità')
  const draft = value.draft === null ? null : normalizeContinuityDraft(value.draft)
  const claim = normalizeClaim(value.claim)
  const reconciliation = normalizeReconciliation(value.reconciliation)
  const stop = normalizeStop(value.stop)
  const expiredAt = normalizeTimestamp(value.expiredAt, 'expiredAt', 'stato continuità',
    { optional: true })
  const createdAt = normalizeTimestamp(value.createdAt, 'createdAt', 'stato continuità')
  const updatedAt = normalizeTimestamp(value.updatedAt, 'updatedAt', 'stato continuità')

  if (snapshot && snapshot.snapshotId !== snapshotId) {
    fail('CONTINUITY_INVALID_FIELD', 'Snapshot non coerente con lo stato continuità')
  }

  if (status === 'suspended') {
    if (snapshot !== null || digest !== null || draft === null || claim !== null
        || reconciliation !== null || stop !== null || expiredAt !== null) {
      fail('CONTINUITY_INVALID_FIELD', 'Stato sospeso non coerente')
    }
  } else if (status === 'prepared') {
    if (snapshot === null || digest === null || draft !== null || claim !== null
        || reconciliation !== null || stop !== null || expiredAt !== null) {
      fail('CONTINUITY_INVALID_FIELD', 'Stato preparato non coerente')
    }
  } else if (status === 'claimed') {
    if (snapshot === null || digest === null || draft !== null || claim === null
        || reconciliation !== null || stop !== null || expiredAt !== null) {
      fail('CONTINUITY_INVALID_FIELD', 'Stato rivendicato non coerente')
    }
  } else if (status === 'reconciled') {
    if (snapshot === null || digest === null || draft !== null || claim === null
        || reconciliation === null || stop !== null || expiredAt !== null) {
      fail('CONTINUITY_INVALID_FIELD', 'Stato riconciliato non coerente')
    }
  } else if (status === 'stopped') {
    if (stop === null || draft !== null || reconciliation !== null || expiredAt !== null
        || (snapshot === null) !== (digest === null)) {
      fail('CONTINUITY_INVALID_FIELD', 'Stato arrestato non coerente')
    }
  } else if (status === 'expired') {
    if (snapshot === null || digest === null || draft !== null || reconciliation !== null
        || stop !== null || expiredAt === null) {
      fail('CONTINUITY_INVALID_FIELD', 'Stato scaduto non coerente')
    }
  }
  if (snapshot && snapshot.snapshotId !== snapshotId) {
    fail('CONTINUITY_INVALID_FIELD', 'Identificativo snapshot non coerente')
  }
  if (snapshot && Date.parse(updatedAt) < Date.parse(createdAt)) {
    fail('CONTINUITY_INVALID_FIELD', 'Istante aggiornamento precedente alla creazione')
  }
  return {
    schemaVersion: CONTINUITY_SCHEMA_VERSION,
    kind: CONTINUITY_KIND,
    revision,
    status,
    snapshotId,
    snapshot,
    snapshotDigest: digest,
    draft,
    claim,
    reconciliation,
    stop,
    expiredAt,
    createdAt,
    updatedAt,
  }
}

function normalizeClaimant(value, label = 'destinatario ripresa') {
  checkFields(value, new Set(['recipientRef', 'chatRef', 'identity']), label)
  const recipientRef = normalizeString(value.recipientRef, 'recipientRef', ID_RE, label)
  const chatRef = normalizeString(value.chatRef, 'chatRef', ID_RE, label)
  const identityValue = value.identity
  if (!isPlainObject(identityValue)) {
    fail('IDENTITY_REQUIRED', 'Identità della chat non verificata',
      { action: 'Fornire provider, modello ed effort osservati dalla chat.' })
  }
  const status = identityValue.status ?? 'observed'
  if (status === 'unknown' || !['observed', 'divergent', 'verified'].includes(status)) {
    fail('IDENTITY_REQUIRED', 'Identità della chat non verificata',
      { action: 'Fornire un’osservazione completa di provider, modello ed effort.' })
  }
  checkFields(identityValue, new Set(['status', 'provider', 'model', 'effort']),
    'identità destinatario')
  if (identityValue.provider === null || identityValue.model === null
      || identityValue.effort === null || identityValue.provider === undefined
      || identityValue.model === undefined || identityValue.effort === undefined) {
    fail('IDENTITY_REQUIRED', 'Identità della chat incompleta',
      { action: 'Fornire un’osservazione completa di provider, modello ed effort.' })
  }
  return {
    recipientRef,
    chatRef,
    identity: normalizeContinuityRoute({
      provider: identityValue.provider,
      model: identityValue.model,
      effort: identityValue.effort,
    }, 'identità destinatario'),
  }
}

function sameRoute(left, right) {
  return left.provider === right.provider
    && left.model === right.model
    && left.effort === right.effort
}

function assertSnapshotFresh(state, { now, projectKey, expectedSource, requirePrepared = true }) {
  const at = normalizeTimestamp(now, 'now', 'verifica snapshot')
  const key = normalizeString(projectKey, 'projectKey', PROJECT_KEY_RE, 'verifica snapshot')
  if (state.status === 'stopped') {
    fail('CONTINUITY_TERMINAL', 'Ripresa bloccata: continuità terminata',
      { action: 'Avviare un nuovo lavoro senza riaprire lo snapshot arrestato.' })
  }
  if (state.status === 'expired' || (state.snapshot && Date.parse(at) >= Date.parse(state.snapshot.expiresAt))) {
    fail('CONTINUITY_EXPIRED', 'Snapshot di continuità scaduto',
      { action: 'Creare un nuovo snapshot con verifiche correnti.' })
  }
  if (requirePrepared && state.status === 'suspended') {
    fail('CONTINUITY_NOT_PREPARED', 'Continuità ancora sospesa e non preparata')
  }
  if (!state.snapshot || !state.snapshotDigest) {
    fail('STALE_SNAPSHOT', 'Snapshot di continuità assente o non preparato')
  }
  if (continuitySnapshotDigest(state.snapshot) !== state.snapshotDigest) {
    fail('STALE_SNAPSHOT', 'Snapshot alterato: impronta non corrispondente',
      { action: 'Non usare lo snapshot alterato. Crearne uno nuovo dalle fonti correnti.' })
  }
  if (state.snapshot.projectKey !== key) {
    fail('STALE_SNAPSHOT', 'Snapshot appartenente a un altro progetto',
      { action: 'Usare il codice di ripresa nel progetto corretto.' })
  }
  if (expectedSource !== undefined && expectedSource !== null) {
    const expected = normalizeSource(expectedSource)
    const resourceChanged = expected.resourceRevision !== null
      && expected.resourceRevision !== state.snapshot.source.resourceRevision
    if (expected.configVersion !== state.snapshot.source.configVersion
        || canonicalJson(expected.policyRevision) !== canonicalJson(state.snapshot.source.policyRevision)
        || expected.assistanceRevision !== state.snapshot.source.assistanceRevision
        || resourceChanged) {
      fail('STALE_SNAPSHOT', 'Snapshot obsoleto: configurazione, policy o fonti sono cambiate',
        { action: 'Creare un nuovo snapshot dopo aver ricontrollato lo stato corrente.' })
    }
  }
  return at
}

export function inspectContinuity(state, input) {
  checkFields(input, new Set([
    'now', 'projectKey', 'recipientRef', 'chatRef', 'identity', 'expectedSource',
  ]), 'verifica ripresa')
  const current = validateContinuityEnvelope(state)
  const at = assertSnapshotFresh(current, input)
  const claimant = normalizeClaimant({
    recipientRef: input.recipientRef,
    chatRef: input.chatRef,
    identity: input.identity,
  })
  const snapshot = current.snapshot
  if (snapshot.recipient) {
    if (snapshot.recipient.recipientRef !== claimant.recipientRef
        || (snapshot.recipient.identity
          && !sameRoute(snapshot.recipient.identity, claimant.identity))) {
      fail('OWNER_CONFLICT', 'Snapshot destinato a un altro destinatario',
        { action: 'Usare la chat e l’identità destinatarie dello snapshot.' })
    }
  }
  if (current.claim) {
    const sameOwner = current.claim.recipientRef === claimant.recipientRef
      && current.claim.chatRef === claimant.chatRef
      && sameRoute(current.claim.identity, claimant.identity)
    if (!sameOwner) {
      fail('OWNER_CONFLICT', 'Snapshot già acquisito da un altro destinatario',
        { action: 'Non aprire una seconda presa in carico dello stesso snapshot.' })
    }
    if (current.status === 'reconciled') {
      return {
        ok: true,
        status: current.status,
        snapshotId: current.snapshotId,
        expiresAt: snapshot.expiresAt,
        canClaim: false,
        recoverable: false,
        alreadyReconciled: true,
        claimant,
      }
    }
    return {
      ok: true,
      status: current.status,
      snapshotId: current.snapshotId,
      expiresAt: snapshot.expiresAt,
      canClaim: false,
      recoverable: true,
      alreadyReconciled: false,
      claimant,
      claim: current.claim,
    }
  }
  if (current.status !== 'prepared') {
    fail('OWNER_CONFLICT', 'Stato dello snapshot non acquisibile')
  }
  return {
    ok: true,
    status: current.status,
    snapshotId: current.snapshotId,
    expiresAt: snapshot.expiresAt,
    canClaim: true,
    recoverable: false,
    alreadyReconciled: false,
    claimedAt: null,
    claimant,
  }
}

export function claimContinuity(state, input) {
  checkFields(input, new Set([
    'now', 'projectKey', 'recipientRef', 'chatRef', 'identity',
    'expectedSource', 'eventId',
  ]), 'presa in carico')
  const inspected = inspectContinuity(state, {
    now: input.now,
    projectKey: input.projectKey,
    recipientRef: input.recipientRef,
    chatRef: input.chatRef,
    identity: input.identity,
    expectedSource: input.expectedSource,
  })
  const current = validateContinuityEnvelope(state)
  if (inspected.alreadyReconciled) {
    fail('CONTINUITY_ALREADY_RECONCILED', 'Snapshot già riconciliato')
  }
  if (inspected.recoverable) {
    return {
      state: current,
      claimed: true,
      recovered: true,
      eventId: current.claim.eventId,
    }
  }
  const eventId = normalizeString(input.eventId, 'eventId', ID_RE, 'presa in carico')
  const claim = {
    at: normalizeTimestamp(input.now, 'now', 'presa in carico'),
    eventId,
    recipientRef: inspected.claimant.recipientRef,
    chatRef: inspected.claimant.chatRef,
    identity: inspected.claimant.identity,
  }
  const next = validateContinuityEnvelope({
    ...current,
    revision: current.revision + 1,
    status: 'claimed',
    claim,
    updatedAt: claim.at,
  })
  return { state: next, claimed: true, recovered: false, eventId }
}

function normalizeWorkerEvidence(value) {
  checkFields(value, new Set([
    'workerRef', 'reachable', 'released', 'releaseProof', 'checkedAt',
  ]), 'evidenza worker')
  const reachable = normalizeBoolean(value.reachable, 'reachable', 'evidenza worker')
  const released = normalizeBoolean(value.released, 'released', 'evidenza worker')
  if (reachable && released) {
    fail('CONTINUITY_INVALID_FIELD', 'Un worker raggiungibile non può risultare già rilasciato')
  }
  let releaseProof = null
  if (value.releaseProof !== undefined && value.releaseProof !== null) {
    checkFields(value.releaseProof, new Set(['proofId', 'source', 'observedAt']),
      'prova rilascio worker')
    releaseProof = {
      proofId: normalizeString(value.releaseProof.proofId, 'proofId', ID_RE,
        'prova rilascio worker'),
      source: normalizeEnum(value.releaseProof.source, 'source', CONTINUITY_RELEASE_SOURCES,
        'prova rilascio worker'),
      observedAt: normalizeTimestamp(value.releaseProof.observedAt, 'observedAt',
        'prova rilascio worker'),
    }
  }
  return {
    workerRef: normalizeString(value.workerRef, 'workerRef', ID_RE, 'evidenza worker'),
    reachable,
    released,
    releaseProof,
    checkedAt: normalizeTimestamp(value.checkedAt, 'checkedAt', 'evidenza worker'),
  }
}

function normalizeAssistanceEvidence(value) {
  checkFields(value, new Set(['runId', 'state', 'terminal', 'outcome', 'help']),
    'evidenza assistenza')
  const runId = normalizeString(value.runId, 'runId', ID_RE, 'evidenza assistenza')
  const state = normalizeEnum(value.state, 'state', CONTINUITY_ASSISTANCE_RUN_STATES,
    'evidenza assistenza')
  const terminal = normalizeBoolean(value.terminal, 'terminal', 'evidenza assistenza')
  const outcome = value.outcome === undefined || value.outcome === null
    ? null : normalizeEnum(value.outcome, 'outcome', CONTINUITY_ASSISTANCE_OUTCOMES,
      'evidenza assistenza')
  if (terminal !== (['stopped', 'ended', 'terminal'].includes(state) || outcome !== null)) {
    fail('CONTINUITY_INVALID_FIELD', 'Evidenza assistenza terminale non coerente')
  }
  const help = normalizeArray(value.help, (item) => {
    checkFields(item, new Set([
      'helpId', 'status', 'deliveryState', 'deliveryAttempt', 'replyRecorded',
    ]), 'richiesta assistenza')
    return {
      helpId: normalizeString(item.helpId, 'helpId', HELP_RE, 'richiesta assistenza'),
      status: normalizeEnum(item.status, 'status', CONTINUITY_HELP_STATUSES,
        'richiesta assistenza'),
      deliveryState: item.deliveryState === undefined || item.deliveryState === null
        ? null : normalizeEnum(item.deliveryState, 'deliveryState',
          CONTINUITY_DELIVERY_STATES, 'richiesta assistenza'),
      deliveryAttempt: normalizeInteger(item.deliveryAttempt, 'deliveryAttempt',
        'richiesta assistenza', { fallback: 0 }),
      replyRecorded: normalizeBoolean(item.replyRecorded, 'replyRecorded',
        'richiesta assistenza', { fallback: false }),
    }
  }, 'richieste assistenza')
  return { runId, state, terminal, outcome, help }
}

function normalizeTimeResume(value) {
  checkFields(value, new Set(['runId', 'authorized', 'field', 'timeLimit']), 'ripresa tempo')
  const runId = normalizeString(value.runId, 'runId', ID_RE, 'ripresa tempo')
  if (value.authorized !== true || value.field !== 'time') {
    fail('CONTINUITY_RESUME_NOT_AUTHORIZED',
      'Ripresa consentita solo per il campo tempo con autorizzazione esplicita')
  }
  return {
    runId,
    authorized: true,
    field: 'time',
    timeLimit: normalizeInteger(value.timeLimit, 'timeLimit', 'ripresa tempo', { min: 1 }),
  }
}

const OPEN_HELP_STATUSES = new Set([
  'requested', 'replied', 'delivery_attempted', 'delivery_accepted',
  'delivery_unknown', 'delivery_error',
])
const UNCERTAIN_DELIVERY = new Set(['attempted', 'accepted', 'unknown'])

export function planContinuityReconciliation(state, input) {
  checkFields(input, new Set([
    'now', 'owner', 'workerEvidence', 'assistanceRuns', 'timeResume', 'eventId',
  ]), 'riconciliazione continuità')
  const current = validateContinuityEnvelope(state)
  if (current.status === 'reconciled') {
    fail('CONTINUITY_ALREADY_RECONCILED', 'Snapshot già riconciliato')
  }
  if (current.status === 'stopped') {
    fail('CONTINUITY_TERMINAL', 'Ripresa bloccata: continuità terminata')
  }
  if (current.status === 'expired') {
    fail('CONTINUITY_EXPIRED', 'Snapshot di continuità scaduto')
  }
  if (current.status !== 'claimed') {
    fail('CONTINUITY_NOT_CLAIMED', 'Riconciliazione consentita solo dopo la presa in carico')
  }
  const at = normalizeTimestamp(input.now, 'now', 'riconciliazione continuità')
  if (Date.parse(at) >= Date.parse(current.snapshot.expiresAt)) {
    fail('CONTINUITY_EXPIRED', 'Snapshot di continuità scaduto')
  }
  if (continuitySnapshotDigest(current.snapshot) !== current.snapshotDigest) {
    fail('STALE_SNAPSHOT', 'Snapshot alterato: impronta non corrispondente')
  }
  const owner = normalizeClaimant(input.owner, 'proprietario riconciliazione')
  if (!current.claim || current.claim.recipientRef !== owner.recipientRef
      || current.claim.chatRef !== owner.chatRef
      || !sameRoute(current.claim.identity, owner.identity)) {
    fail('OWNER_CONFLICT', 'Riconciliazione tentata da un destinatario diverso')
  }
  const snapshotRunIds = new Set(current.snapshot.runs.map(run => run.runId))
  const snapshotEvidenceRunIds = new Set([
    ...snapshotRunIds,
    ...current.snapshot.pendingHelp.map(item => item.runId),
  ])

  const workerEvidence = normalizeArray(input.workerEvidence, normalizeWorkerEvidence,
    'evidenze worker')
  const evidenceByWorker = new Map()
  for (const evidence of workerEvidence) {
    if (evidenceByWorker.has(evidence.workerRef)) {
      fail('CONTINUITY_INVALID_FIELD', 'Evidenza worker duplicata')
    }
    if (Date.parse(evidence.checkedAt) > Date.parse(at)) {
      fail('CONTINUITY_INVALID_FIELD', 'Evidenza worker successiva all’istante di riconciliazione')
    }
    evidenceByWorker.set(evidence.workerRef, evidence)
  }
  const assistanceRuns = normalizeArray(input.assistanceRuns, normalizeAssistanceEvidence,
    'evidenze assistenza')
  const assistanceByRun = new Map()
  for (const evidence of assistanceRuns) {
    if (assistanceByRun.has(evidence.runId)) {
      fail('CONTINUITY_INVALID_FIELD', 'Evidenza assistenza duplicata')
    }
    if (!snapshotEvidenceRunIds.has(evidence.runId)) {
      fail('CONTINUITY_INVALID_FIELD', 'Evidenza assistenza per un run non presente nello snapshot')
    }
    assistanceByRun.set(evidence.runId, evidence)
  }
  for (const evidence of workerEvidence) {
    if (!current.snapshot.workers.some(worker => worker.workerRef === evidence.workerRef)) {
      fail('CONTINUITY_INVALID_FIELD', 'Evidenza per un worker non presente nello snapshot')
    }
  }
  const timeResume = normalizeArray(input.timeResume, normalizeTimeResume,
    'riprese tempo')
  const resumeByRun = new Map()
  for (const item of timeResume) {
    if (resumeByRun.has(item.runId)) {
      fail('CONTINUITY_INVALID_FIELD', 'Ripresa tempo duplicata per lo stesso run')
    }
    resumeByRun.set(item.runId, item)
  }

  const blockers = []
  const usedProofs = new Set()
  const reconciledWorkers = current.snapshot.workers.map((worker) => {
    if (worker.state === 'released' && worker.ownership.state === 'released'
        && worker.ownership.proofId) {
      return structuredClone(worker)
    }
    const evidence = evidenceByWorker.get(worker.workerRef)
    if (!evidence) {
      blockers.push({ code: 'CONTINUITY_EVIDENCE_MISSING', workerRef: worker.workerRef })
      return structuredClone(worker)
    }
    if (evidence.reachable) {
      return structuredClone(worker)
    }
    if (!evidence.released || !evidence.releaseProof) {
      blockers.push({ code: 'CONTINUITY_RELEASE_UNPROVEN', workerRef: worker.workerRef })
      return structuredClone(worker)
    }
    if (Date.parse(evidence.releaseProof.observedAt) > Date.parse(at)) {
      fail('CONTINUITY_INVALID_FIELD', 'Prova di rilascio successiva alla riconciliazione')
    }
    if (usedProofs.has(evidence.releaseProof.proofId)) {
      fail('CONTINUITY_INVALID_FIELD', 'Prova di rilascio riutilizzata per un altro worker')
    }
    usedProofs.add(evidence.releaseProof.proofId)
    return {
      ...worker,
      state: 'released',
      ownership: {
        ownerRef: worker.ownership.ownerRef,
        state: 'released',
        proofId: evidence.releaseProof.proofId,
      },
    }
  })

  for (const runId of resumeByRun.keys()) {
    if (!snapshotRunIds.has(runId)) {
      fail('CONTINUITY_INVALID_FIELD', 'Ripresa tempo per un run non presente nello snapshot')
    }
  }

  const timeResumed = []
  const reconciledRuns = current.snapshot.runs.map((run) => {
    const evidence = assistanceByRun.get(run.runId)
    const hasPending = current.snapshot.pendingHelp.some(item => item.runId === run.runId)
      || run.pendingHelpId !== null
    if (!evidence && hasPending) {
      blockers.push({ code: 'CONTINUITY_EVIDENCE_MISSING', runId: run.runId })
      return structuredClone(run)
    }
    const terminal = evidence?.terminal === true
    const paused = evidence?.state === 'paused' && !terminal
    const next = structuredClone(run)
    if (terminal) {
      if (resumeByRun.has(run.runId)) {
        fail('CONTINUITY_TERMINAL',
          'Un run terminale non può essere riaperto dalla ripresa del tempo')
      }
      next.status = evidence.state === 'stopped' ? 'stopped'
        : evidence.state === 'ended' ? 'ended'
          : evidence.state === 'terminal' ? 'terminal' : 'completed'
    } else if (paused) {
      const authorization = resumeByRun.get(run.runId)
      if (authorization) {
        const limits = normalizeLimits(applyTimeResume(run.limits, {
          authorized: true,
          field: 'time',
          timeLimit: authorization.timeLimit,
        }))
        next.limits = limits
        timeResumed.push({ runId: run.runId, timeLimit: limits.timeLimit })
      }
      next.status = 'paused'
    } else if (resumeByRun.has(run.runId)) {
      fail('CONTINUITY_NOT_PAUSED', 'Ripresa del tempo consentita solo per un run in pausa')
    }
    return next
  })

  const reconciledHelp = []
  const seenHelp = new Set()
  for (const item of current.snapshot.pendingHelp) {
    const key = `${item.runId}|${item.helpId}`
    seenHelp.add(key)
    const evidence = assistanceByRun.get(item.runId)
    const help = evidence?.help.find(entry => entry.helpId === item.helpId)
    if (!help) {
      blockers.push({ code: 'CONTINUITY_EVIDENCE_MISSING', runId: item.runId, helpId: item.helpId })
      reconciledHelp.push(structuredClone(item))
      continue
    }
    const reconciled = {
      runId: item.runId,
      helpId: item.helpId,
      status: evidence.terminal && OPEN_HELP_STATUSES.has(help.status)
        ? 'run_terminal' : help.status,
      deliveryState: help.deliveryState,
      deliveryAttempt: help.deliveryAttempt,
      replyRecorded: help.replyRecorded,
    }
    reconciledHelp.push(reconciled)
  }
  for (const evidence of assistanceRuns) {
    for (const help of evidence.help) {
      if (!OPEN_HELP_STATUSES.has(help.status)) continue
      const key = `${evidence.runId}|${help.helpId}`
      if (seenHelp.has(key)) continue
      seenHelp.add(key)
      reconciledHelp.push({
        runId: evidence.runId,
        helpId: help.helpId,
        status: evidence.terminal ? 'run_terminal' : help.status,
        deliveryState: help.deliveryState,
        deliveryAttempt: help.deliveryAttempt,
        replyRecorded: help.replyRecorded,
      })
    }
  }

  const deliveryReconcileRequired = reconciledHelp.some(item =>
    item.deliveryState !== null && UNCERTAIN_DELIVERY.has(item.deliveryState))
  return {
    ok: blockers.length === 0,
    blockers,
    workers: reconciledWorkers,
    runs: reconciledRuns,
    pendingHelp: reconciledHelp,
    timeResumed,
    deliveryReconcileRequired,
  }
}

export function reconcileContinuity(state, input) {
  const current = validateContinuityEnvelope(state)
  const eventId = normalizeString(input?.eventId, 'eventId', ID_RE, 'riconciliazione continuità')
  const plan = planContinuityReconciliation(current, input)
  if (!plan.ok) {
    const first = plan.blockers[0]
    const code = first.code === 'CONTINUITY_RELEASE_UNPROVEN'
      ? 'CONTINUITY_RELEASE_UNPROVEN' : first.code
    fail(code === 'CONTINUITY_EVIDENCE_MISSING' ? 'CONTINUITY_EVIDENCE_MISSING' : code,
      code === 'CONTINUITY_RELEASE_UNPROVEN'
        ? 'Rilascio dei file non dimostrato per un worker non raggiungibile'
        : 'Evidenza mancante per riconciliare worker o richieste pendenti',
      {
        action: code === 'CONTINUITY_RELEASE_UNPROVEN'
          ? 'Acquisire prova host o del coordinatore risorse che i file siano stati liberati.'
          : 'Raccogliere evidenza corrente senza inviare messaggi o riassegnare il lavoro.',
        blockers: plan.blockers,
      })
  }
  const owner = normalizeClaimant(input.owner, 'proprietario riconciliazione')
  const at = normalizeTimestamp(input.now, 'now', 'riconciliazione continuità')
  const reconciliation = {
    at,
    eventId,
    recipientRef: owner.recipientRef,
    chatRef: owner.chatRef,
    workers: plan.workers,
    runs: plan.runs,
    pendingHelp: plan.pendingHelp,
    timeResumed: plan.timeResumed,
    deliveryReconcileRequired: plan.deliveryReconcileRequired,
  }
  const next = validateContinuityEnvelope({
    ...current,
    revision: current.revision + 1,
    status: 'reconciled',
    reconciliation,
    updatedAt: at,
  })
  return { state: next, reconciliation }
}

export function stopContinuity(state, { now, reason = 'terminal' }) {
  const current = validateContinuityEnvelope(state)
  const at = normalizeTimestamp(now, 'now', 'arresto continuità')
  const normalizedReason = normalizeEnum(reason, 'reason', CONTINUITY_STOP_REASONS,
    'arresto continuità')
  if (current.status === 'stopped' || current.status === 'reconciled') {
    return { state: current, changed: false }
  }
  const next = validateContinuityEnvelope({
    ...current,
    revision: current.revision + 1,
    status: 'stopped',
    draft: null,
    stop: { at, reason: normalizedReason },
    expiredAt: null,
    updatedAt: at,
  })
  return { state: next, changed: true }
}

export function expireContinuity(state, { now }) {
  const current = validateContinuityEnvelope(state)
  const at = normalizeTimestamp(now, 'now', 'scadenza continuità')
  if (current.status === 'expired') return { state: current, expired: false }
  if (['stopped', 'reconciled', 'suspended'].includes(current.status)) {
    return { state: current, expired: false }
  }
  if (Date.parse(at) < Date.parse(current.snapshot.expiresAt)) {
    return { state: current, expired: false }
  }
  const next = validateContinuityEnvelope({
    ...current,
    revision: current.revision + 1,
    status: 'expired',
    draft: null,
    expiredAt: at,
    updatedAt: at,
  })
  return { state: next, expired: true }
}

export function renderContinuityDocument(envelope) {
  const current = validateContinuityEnvelope(envelope)
  const snapshot = current.snapshot
  if (!snapshot) {
    const draft = current.draft
    return {
      schemaVersion: CONTINUITY_SCHEMA_VERSION,
      tipo: 'anteprima-sospensione-continuità',
      snapshotId: current.snapshotId,
      projectKey: draft?.projectKey ?? null,
      stato: current.status,
      obiettivo: draft ? {
        categoria: draft.objective.category,
        etichetta: CONTINUITY_OBJECTIVE_LABELS[draft.objective.category],
        riferimento: draft.objective.summaryRef,
      } : null,
      istruzioni: [
        'Completare la preparazione per ottenere scadenza e codice monouso.',
        'Il documento non contiene consensi, credenziali, trascrizioni o percorsi assoluti.',
      ],
    }
  }
  return {
    schemaVersion: CONTINUITY_SCHEMA_VERSION,
    tipo: 'documento-ripresa',
    snapshotId: snapshot.snapshotId,
    projectKey: snapshot.projectKey,
    stato: current.status,
    creato: snapshot.createdAt,
    scade: snapshot.expiresAt,
    obiettivo: {
      categoria: snapshot.objective.category,
      etichetta: CONTINUITY_OBJECTIVE_LABELS[snapshot.objective.category],
      riferimento: snapshot.objective.summaryRef,
    },
    supervisore: {
      configurato: snapshot.supervisor.configured,
      effettivo: snapshot.supervisor.effective,
      origine: snapshot.supervisor.source,
    },
    revisioni: snapshot.source,
    attività: snapshot.activities,
    file: snapshot.files,
    prove: snapshot.proofs,
    run: snapshot.runs,
    campagne: snapshot.campaigns,
    review: snapshot.reviews,
    worker: snapshot.workers,
    richiestePendenti: snapshot.pendingHelp,
    risorse: snapshot.resources,
    budget: snapshot.budgets,
    limiti: snapshot.limits,
    destinatario: snapshot.recipient,
    istruzioni: [
      'Usare il codice di ripresa opaco in una chat nuova, nello stesso progetto.',
      'Verificare identità e permessi correnti prima di acquisire la ripresa.',
      'Riconciliare ogni worker e richiesta H pendente senza invii o riassegnazioni automatiche.',
      'Un run in pausa, arrestato o terminale resta nello stato corrente.',
      'Il documento non contiene consensi, credenziali, trascrizioni o percorsi assoluti.',
    ],
  }
}

export function emptyContinuityPreferences() {
  return {
    schemaVersion: CONTINUITY_SCHEMA_VERSION,
    revision: 0,
    permanent: null,
    temporary: null,
    lastRevokedAt: null,
  }
}

export function normalizeContinuityPreferences(value) {
  checkFields(value, new Set([
    'schemaVersion', 'revision', 'permanent', 'temporary', 'lastRevokedAt',
  ]), 'preferenze continuità')
  normalizeSchema(value.schemaVersion, 'preferenze continuità')
  const revision = normalizeInteger(value.revision, 'revision', 'preferenze continuità')
  let permanent = null
  if (value.permanent !== null && value.permanent !== undefined) {
    checkFields(value.permanent, new Set(['route', 'updatedAt']), 'preferenza permanente')
    permanent = {
      route: normalizeContinuityRoute(value.permanent.route, 'rotta preferenza permanente'),
      updatedAt: normalizeTimestamp(value.permanent.updatedAt, 'updatedAt',
        'preferenza permanente'),
    }
  }
  let temporary = null
  if (value.temporary !== null && value.temporary !== undefined) {
    checkFields(value.temporary, new Set([
      'preferenceId', 'mode', 'projectKey', 'chatRef', 'activityRef', 'route',
      'startedAt', 'expiresAt',
    ]), 'preferenza temporanea')
    const mode = normalizeEnum(value.temporary.mode, 'mode', ['activity', 'session'],
      'preferenza temporanea')
    const startedAt = normalizeTimestamp(value.temporary.startedAt, 'startedAt',
      'preferenza temporanea')
    const expiresAt = normalizeTimestamp(value.temporary.expiresAt, 'expiresAt',
      'preferenza temporanea', { optional: true })
    if (mode === 'session' && expiresAt === null) {
      fail('CONTINUITY_INVALID_FIELD', 'Una preferenza di sessione richiede expiresAt')
    }
    if (expiresAt !== null && Date.parse(expiresAt) <= Date.parse(startedAt)) {
      fail('CONTINUITY_INVALID_FIELD', 'Scadenza temporanea non successiva all’inizio')
    }
    temporary = {
      preferenceId: normalizeString(value.temporary.preferenceId, 'preferenceId', ID_RE,
        'preferenza temporanea'),
      mode,
      projectKey: normalizeString(value.temporary.projectKey, 'projectKey', PROJECT_KEY_RE,
        'preferenza temporanea'),
      chatRef: normalizeString(value.temporary.chatRef, 'chatRef', ID_RE,
        'preferenza temporanea', { optional: true }),
      activityRef: normalizeString(value.temporary.activityRef, 'activityRef', ID_RE,
        'preferenza temporanea', { optional: true }),
      route: normalizeContinuityRoute(value.temporary.route, 'rotta preferenza temporanea'),
      startedAt,
      expiresAt,
    }
  }
  return {
    schemaVersion: CONTINUITY_SCHEMA_VERSION,
    revision,
    permanent,
    temporary,
    lastRevokedAt: normalizeTimestamp(value.lastRevokedAt, 'lastRevokedAt',
      'preferenze continuità', { optional: true }),
  }
}

export function setPermanentPreference(state, { route, now }) {
  const current = normalizeContinuityPreferences(state)
  const at = normalizeTimestamp(now, 'now', 'preferenza permanente')
  const next = normalizeContinuityPreferences({
    ...current,
    revision: current.revision + 1,
    permanent: {
      route: normalizeContinuityRoute(route, 'rotta preferenza permanente'),
      updatedAt: at,
    },
  })
  return { state: next, changed: true }
}

export function setTemporaryPreference(state, input) {
  checkFields(input, new Set([
    'preferenceId', 'mode', 'projectKey', 'chatRef', 'activityRef', 'route',
    'startedAt', 'expiresAt',
  ]), 'preferenza temporanea')
  const current = normalizeContinuityPreferences(state)
  const mode = normalizeEnum(input.mode, 'mode', ['activity', 'session'],
    'preferenza temporanea')
  const startedAt = normalizeTimestamp(input.startedAt, 'startedAt',
    'preferenza temporanea')
  // "now" is accepted through startedAt so the pure transition stays deterministic.
  const expiresAt = normalizeTimestamp(input.expiresAt, 'expiresAt',
    'preferenza temporanea', { optional: true })
  if (mode === 'session' && expiresAt === null) {
    fail('CONTINUITY_INVALID_FIELD', 'Una preferenza di sessione richiede expiresAt')
  }
  if (expiresAt !== null && Date.parse(expiresAt) <= Date.parse(startedAt)) {
    fail('CONTINUITY_INVALID_FIELD', 'Scadenza temporanea non successiva all’inizio')
  }
  const temporary = {
    preferenceId: normalizeString(input.preferenceId, 'preferenceId', ID_RE,
      'preferenza temporanea'),
    mode,
    projectKey: normalizeString(input.projectKey, 'projectKey', PROJECT_KEY_RE,
      'preferenza temporanea'),
    chatRef: normalizeString(input.chatRef, 'chatRef', ID_RE,
      'preferenza temporanea', { optional: true }),
    activityRef: normalizeString(input.activityRef, 'activityRef', ID_RE,
      'preferenza temporanea', { optional: true }),
    route: normalizeContinuityRoute(input.route, 'rotta preferenza temporanea'),
    startedAt,
    expiresAt,
  }
  const next = normalizeContinuityPreferences({
    ...current,
    revision: current.revision + 1,
    temporary,
  })
  return { state: next, changed: true }
}

export function revokeTemporaryPreference(state, { now, preferenceId = null } = {}) {
  const current = normalizeContinuityPreferences(state)
  const at = normalizeTimestamp(now, 'now', 'revoca preferenza temporanea')
  if (current.temporary === null) {
    return { state: current, revoked: false, requiresIdentityRecheck: false }
  }
  if (preferenceId !== null
      && current.temporary.preferenceId !== normalizeString(preferenceId, 'preferenceId',
        ID_RE, 'revoca preferenza temporanea')) {
    fail('CONTINUITY_PREFERENCE_MISMATCH', 'Preferenza temporanea diversa da quella da revocare')
  }
  const next = normalizeContinuityPreferences({
    ...current,
    revision: current.revision + 1,
    temporary: null,
    lastRevokedAt: at,
  })
  return { state: next, revoked: true, requiresIdentityRecheck: true }
}

export function resolveContinuityPreference(state, context) {
  checkFields(context, new Set([
    'now', 'projectKey', 'chatRef', 'activityRef', 'activityEnded',
  ]), 'risoluzione preferenza')
  const current = normalizeContinuityPreferences(state)
  const at = normalizeTimestamp(context.now, 'now', 'risoluzione preferenza')
  const projectKey = normalizeString(context.projectKey, 'projectKey', PROJECT_KEY_RE,
    'risoluzione preferenza')
  const chatRef = normalizeString(context.chatRef, 'chatRef', ID_RE,
    'risoluzione preferenza', { optional: true })
  const activityRef = normalizeString(context.activityRef, 'activityRef', ID_RE,
    'risoluzione preferenza', { optional: true })
  const activityEnded = normalizeBoolean(context.activityEnded, 'activityEnded',
    'risoluzione preferenza', { fallback: false })

  let nextState = current
  let expired = false
  let scopeMatched = false
  const temporary = current.temporary
  if (temporary) {
    scopeMatched = temporary.projectKey === projectKey
      && (temporary.chatRef === null || temporary.chatRef === chatRef)
      && (temporary.activityRef === null || temporary.activityRef === activityRef)
    const expiredByTime = temporary.expiresAt !== null
      && Date.parse(at) >= Date.parse(temporary.expiresAt)
    const expiredByActivity = scopeMatched && temporary.mode === 'activity' && activityEnded
    expired = expiredByTime || expiredByActivity
    if (expired) {
      nextState = normalizeContinuityPreferences({
        ...current,
        revision: current.revision + 1,
        temporary: null,
      })
    }
  }
  const active = Boolean(temporary && scopeMatched && !expired)
  const route = active
    ? temporary.route
    : current.permanent
      ? current.permanent.route
      : null
  const source = active ? 'temporary'
    : current.permanent ? 'permanent' : 'none'
  const resolution = {
    schemaVersion: CONTINUITY_SCHEMA_VERSION,
    route: route ? structuredClone(route) : null,
    source,
    expired,
    scopeMatched,
    requiresIdentityRecheck: expired,
    appliedToApp: false,
    temporary: active ? structuredClone(temporary) : null,
    permanent: current.permanent ? structuredClone(current.permanent) : null,
    instruction: expired
      ? 'Preferenza temporanea rimossa: verificare l’identità e il selettore reali della chat.'
      : 'La preferenza non modifica da sola il modello dell’app.',
  }
  return { state: nextState, changed: expired, resolution }
}

export function normalizeSupervisionSegment(value) {
  checkFields(value, new Set([
    'schemaVersion', 'kind', 'segmentId', 'projectKey', 'snapshotId', 'chatRef',
    'route', 'startedAt', 'endedAt', 'tokens', 'cost', 'outcome',
  ]), 'segmento supervisione')
  normalizeSchema(value.schemaVersion, 'segmento supervisione')
  if (value.kind !== 'cxo-ux-supervision-segment') {
    fail('CONTINUITY_INVALID_FIELD', 'Tipo segmento supervisione non valido')
  }
  const startedAt = normalizeTimestamp(value.startedAt, 'startedAt', 'segmento supervisione')
  const endedAt = normalizeTimestamp(value.endedAt, 'endedAt', 'segmento supervisione',
    { optional: true })
  if (endedAt !== null && Date.parse(endedAt) < Date.parse(startedAt)) {
    fail('CONTINUITY_INVALID_FIELD', 'Fine segmento precedente all’inizio')
  }
  return {
    schemaVersion: CONTINUITY_SCHEMA_VERSION,
    kind: 'cxo-ux-supervision-segment',
    segmentId: normalizeString(value.segmentId, 'segmentId', ID_RE, 'segmento supervisione'),
    projectKey: normalizeString(value.projectKey, 'projectKey', PROJECT_KEY_RE,
      'segmento supervisione'),
    snapshotId: normalizeString(value.snapshotId, 'snapshotId', ID_RE,
      'segmento supervisione', { optional: true }),
    chatRef: normalizeString(value.chatRef, 'chatRef', ID_RE, 'segmento supervisione',
      { optional: true }),
    route: normalizeContinuityRoute(value.route, 'rotta segmento supervisione'),
    startedAt,
    endedAt,
    tokens: normalizeInteger(value.tokens, 'tokens', 'segmento supervisione',
      { optional: true, fallback: null }),
    cost: normalizeCost(value.cost),
    outcome: value.outcome === undefined || value.outcome === null
      ? null : normalizeEnum(value.outcome, 'outcome', [
        'completed', 'paused', 'stopped', 'failed', 'unknown',
      ], 'segmento supervisione'),
  }
}

export function openSupervisionSegment(input) {
  return normalizeSupervisionSegment({
    schemaVersion: CONTINUITY_SCHEMA_VERSION,
    kind: 'cxo-ux-supervision-segment',
    segmentId: input.segmentId,
    projectKey: input.projectKey,
    snapshotId: input.snapshotId ?? null,
    chatRef: input.chatRef ?? null,
    route: input.route,
    startedAt: input.startedAt,
    endedAt: null,
    tokens: null,
    cost: null,
    outcome: null,
  })
}

export function closeSupervisionSegment(segment, { endedAt, tokens = null, cost = null, outcome = 'completed' }) {
  const current = normalizeSupervisionSegment(segment)
  return normalizeSupervisionSegment({
    ...current,
    endedAt,
    tokens,
    cost,
    outcome,
  })
}

export function summarizeSupervisionSegments(segments = []) {
  if (!Array.isArray(segments)) fail('CONTINUITY_INVALID_FIELD', 'Elenco segmenti non valido')
  const normalized = segments.map(normalizeSupervisionSegment)
  const groups = new Map()
  const totals = {
    segments: normalized.length,
    tokensKnown: 0,
    tokensMissing: 0,
    tokens: 0,
    costs: {},
  }
  for (const segment of normalized) {
    const key = `${segment.route.provider}/${segment.route.model}/${segment.route.effort}`
    const group = groups.get(key) ?? {
      provider: segment.route.provider,
      model: segment.route.model,
      effort: segment.route.effort,
      segments: 0,
      tokensKnown: 0,
      tokensMissing: 0,
      tokens: 0,
      costs: {},
    }
    group.segments += 1
    if (segment.tokens === null) {
      group.tokensMissing += 1
      totals.tokensMissing += 1
    } else {
      group.tokensKnown += 1
      group.tokens += segment.tokens
      totals.tokensKnown += 1
      totals.tokens += segment.tokens
    }
    if (segment.cost) {
      group.costs[segment.cost.currency] = (group.costs[segment.cost.currency] ?? 0)
        + segment.cost.amountMinor
      totals.costs[segment.cost.currency] = (totals.costs[segment.cost.currency] ?? 0)
        + segment.cost.amountMinor
    }
    groups.set(key, group)
  }
  return {
    schemaVersion: CONTINUITY_SCHEMA_VERSION,
    supervisors: [...groups.values()].map(group => ({
      ...group,
      tokensComplete: group.tokensMissing === 0,
    })),
    totals: {
      ...totals,
      tokensComplete: totals.tokensMissing === 0,
    },
  }
}

// ---------------------------------------------------------------------------
// Hand-off di chiusura opzionale (ticket V3-06): phaseScope "closure-only".
//
// Il contratto puro non contatta alcun modello e non scrive registri:
// descrive il passaggio di consegne di chiusura, blocca modifiche al codice,
// nuove campagne di review e ampliamenti di budget, e prepara un segmento di
// supervisione separato per il modello di chiusura. Il consenso esplicito è
// obbligatorio quando il modello destinatario è esterno. La persistenza del
// segmento resta agli adapter esistenti (continuity-cli/-store).
// ---------------------------------------------------------------------------

export const CLOSURE_HANDOFF_SCHEMA_VERSION = 1
export const CLOSURE_PHASE_SCOPE = 'closure-only'
export const CLOSURE_BLOCKED_ACTIONS = Object.freeze([
  'source_code_change', 'review_campaign', 'budget_increase',
])
export const CLOSURE_ALLOWED_ACTIONS = Object.freeze([
  'closure_report', 'read_only_verification',
])

const CLOSURE_HANDOFF_FIELDS = new Set([
  'phaseScope', 'projectKey', 'closureRoute', 'supervisorRoute', 'segmentId',
  'snapshotId', 'chatRef', 'startedAt', 'now', 'externalConsent', 'consent',
])

export function prepareClosureHandoff(input) {
  checkFields(input, CLOSURE_HANDOFF_FIELDS, 'hand-off di chiusura')
  const phaseScope = input.phaseScope ?? CLOSURE_PHASE_SCOPE
  if (phaseScope !== CLOSURE_PHASE_SCOPE) {
    fail('CONTINUITY_INVALID_FIELD',
      `Ambito di fase non supportato: usare ${CLOSURE_PHASE_SCOPE}`)
  }
  const projectKey = normalizeString(input.projectKey, 'projectKey', PROJECT_KEY_RE,
    'hand-off di chiusura')
  const route = normalizeContinuityRoute(input.closureRoute, 'rotta di chiusura')
  const supervisorRoute = input.supervisorRoute === undefined || input.supervisorRoute === null
    ? null : normalizeContinuityRoute(input.supervisorRoute, 'rotta supervisore')
  const external = route.provider !== 'openai'
  const consent = input.externalConsent === true || input.consent === true
  const startedAt = normalizeTimestamp(input.startedAt ?? input.now, 'startedAt',
    'hand-off di chiusura')
  const segmentId = normalizeString(
    input.segmentId ?? `closure_${sha256({ projectKey, route, startedAt }).slice(0, 16)}`,
    'segmentId', ID_RE, 'segmento di chiusura')
  const segment = openSupervisionSegment({
    segmentId,
    projectKey,
    snapshotId: input.snapshotId ?? null,
    chatRef: input.chatRef ?? null,
    route,
    startedAt,
  })
  const requiresConsent = external && !consent
  const handoff = {
    schemaVersion: CLOSURE_HANDOFF_SCHEMA_VERSION,
    phaseScope: CLOSURE_PHASE_SCOPE,
    projectKey,
    external,
    requiresConsent,
    consent: external ? (consent ? 'granted' : 'missing') : 'not_required',
    limits: {
      sourceCodeChanges: false,
      newReviewCampaigns: false,
      budgetIncreases: false,
    },
    blockedActions: [...CLOSURE_BLOCKED_ACTIONS],
    allowedActions: [...CLOSURE_ALLOWED_ACTIONS],
    segment,
    supervision: {
      segmentKind: 'closure',
      separateSegment: true,
      closureRoute: structuredClone(route),
      supervisorRoute: supervisorRoute ? structuredClone(supervisorRoute) : null,
      ...(supervisorRoute ? { sameRouteAsSupervisor: sameRoute(route, supervisorRoute) } : {}),
    },
    startedAt,
  }
  if (requiresConsent) {
    return {
      ok: false,
      code: 'closure_consent_required',
      message: 'Il modello di chiusura è esterno: serve un consenso esplicito.',
      action: 'Chiedere un consenso esplicito prima di inviare la chiusura al provider esterno.',
      ...handoff,
    }
  }
  return { ok: true, ...handoff }
}
