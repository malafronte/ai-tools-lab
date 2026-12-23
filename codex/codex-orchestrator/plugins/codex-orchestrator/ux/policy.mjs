// Pure policy evaluation shared by the engine, Smart and the review loop.
//
// Security decisions are additive restrictions. A relevant deny always wins
// over a legacy provider trust entry, an exact grant, a preset or a project
// override. This module performs no I/O and never derives identity from a
// model catalogue.

export const POLICY_SCHEMA_VERSION = 1
export const POLICY_ROLES = Object.freeze(['worker', 'reviewer', 'supervisor'])
export const POLICY_MODES = Object.freeze([
  'auto', 'openai-only', 'hybrid', 'external-only',
])
export const POLICY_DECISION_KINDS = Object.freeze([
  'legacy-provider', 'model-role', 'supervisor-context', 'sensitive-data',
  'policy-block', 'preset-import', 'revocation',
])
export const POLICY_REASONS = Object.freeze(['POLICY_DENIED', 'IDENTITY_REQUIRED'])

const MODEL_RE = /^(?:[A-Za-z0-9][A-Za-z0-9._-]{0,63}\/)?[A-Za-z0-9][A-Za-z0-9_.:+-]{0,127}$/
const PROVIDER_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const PROJECT_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/
const SOURCE_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/
const UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

const INPUT_FIELDS = new Set([
  'schemaVersion', 'model', 'role', 'risk', 'projectKey',
  'mode', 'providerMode', 'openaiOnly', 'allowedModels', 'maxExternalRisk',
  'sensitive', 'blocked', 'blockedReason', 'restrictions', 'preset', 'trust',
  'supervisorConsent', 'identity', 'requireIdentity', 'now', 'trustOnly',
])
const TRUST_FIELDS = new Set(['legacyProviders', 'decisions', 'revocations'])
const DECISION_FIELDS = new Set([
  'id', 'effect', 'kind', 'model', 'provider', 'role', 'risk', 'projectKey',
  'contextApproved', 'createdAt', 'expiresAt', 'revokedAt', 'source',
])
const CONSENT_FIELDS = new Set([
  'model', 'projectKey', 'contextApproved', 'maxExternalRisk', 'expiresAt',
  'revokedAt',
])
const IDENTITY_FIELDS = new Set(['status', 'model', 'role', 'verified'])
const IDENTITY_STATUSES = new Set(['observed', 'divergent', 'unknown', 'verified'])
const EFFECTS = new Set(['allow', 'deny'])

function fail(code, message) {
  const error = new Error(message)
  error.code = code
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
  if (!isPlainObject(value)) fail('POLICY_INVALID_FIELD', `${label} non valido`)
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) fail('POLICY_UNKNOWN_FIELD', `Campo sconosciuto in ${label}`)
  }
}

function optionalString(value, key, regex, label, { allowStar = false } = {}) {
  if (!has(value, key) || value[key] === undefined || value[key] === null) return null
  if (allowStar && value[key] === '*') return '*'
  if (typeof value[key] !== 'string' || !regex.test(value[key])) {
    fail('POLICY_INVALID_FIELD', `Campo non valido in ${label}: ${key}`)
  }
  return value[key]
}

function optionalTimestamp(value, key, label) {
  if (!has(value, key) || value[key] === undefined || value[key] === null) return null
  const timestamp = value[key]
  if (typeof timestamp !== 'string' || !UTC_RE.test(timestamp)
      || !Number.isFinite(Date.parse(timestamp))
      || new Date(timestamp).toISOString() !== timestamp) {
    fail('POLICY_INVALID_FIELD', `Istante UTC non valido in ${label}: ${key}`)
  }
  return timestamp
}

function optionalEnum(value, key, allowed, label) {
  if (!has(value, key) || value[key] === undefined || value[key] === null) return null
  if (!allowed.has(value[key])) fail('POLICY_INVALID_FIELD', `Valore non valido in ${label}: ${key}`)
  return value[key]
}

export function isExternalModel(model) {
  return typeof model === 'string' && model.includes('/')
}

export function modelProvider(model) {
  return isExternalModel(model) ? model.slice(0, model.indexOf('/')) : 'openai'
}

export function isNativeOpenAiModel(model) {
  return typeof model === 'string' && !isExternalModel(model)
}

export function normalizeProjectKey(value, required = false) {
  if (value === undefined || value === null) {
    if (required) fail('POLICY_MISSING_FIELD', 'projectKey obbligatorio')
    return null
  }
  if (typeof value !== 'string' || !PROJECT_KEY_RE.test(value)) {
    fail('POLICY_INVALID_FIELD', 'projectKey non valido')
  }
  return value
}

function normalizeModel(value, { allowStar = false } = {}) {
  if (allowStar && value === '*') return '*'
  if (typeof value !== 'string' || !MODEL_RE.test(value)) {
    fail('POLICY_INVALID_FIELD', 'Modello non valido')
  }
  return value
}

function normalizeRisk(value, { optional = false, allowStar = false } = {}) {
  if ((value === undefined || value === null) && optional) return allowStar ? '*' : null
  if ((value === '*' && allowStar) || (Number.isInteger(value) && value >= 0 && value <= 2)) {
    return value
  }
  fail('POLICY_INVALID_FIELD', 'Rischio non valido')
}

export function normalizePolicyDecision(value, { label = 'decisione policy', defaultEffect } = {}) {
  checkFields(value, DECISION_FIELDS, label)
  const effect = value.effect ?? defaultEffect
  if (!EFFECTS.has(effect)) fail('POLICY_INVALID_FIELD', `Effetto non valido in ${label}`)
  const kind = value.kind ?? (effect === 'deny' ? 'policy-block' : 'model-role')
  if (!POLICY_DECISION_KINDS.includes(kind)) {
    fail('POLICY_INVALID_FIELD', `Tipo decisione non valido in ${label}`)
  }
  const decision = {
    id: optionalString(value, 'id', ID_RE, label),
    effect,
    kind,
    model: optionalString(value, 'model', MODEL_RE, label, { allowStar: true }),
    provider: optionalString(value, 'provider', PROVIDER_RE, label, { allowStar: true }),
    role: optionalEnum(value, 'role', new Set([...POLICY_ROLES, '*']), label),
    risk: normalizeRisk(value.risk, { optional: true, allowStar: true }),
    projectKey: optionalString(value, 'projectKey', PROJECT_KEY_RE, label, { allowStar: true }),
    contextApproved: null,
    createdAt: optionalTimestamp(value, 'createdAt', label),
    expiresAt: optionalTimestamp(value, 'expiresAt', label),
    revokedAt: optionalTimestamp(value, 'revokedAt', label),
    source: optionalString(value, 'source', SOURCE_RE, label),
  }
  if (has(value, 'contextApproved')) {
    if (value.contextApproved !== null && typeof value.contextApproved !== 'boolean') {
      fail('POLICY_INVALID_FIELD', `contextApproved non valido in ${label}`)
    }
    decision.contextApproved = value.contextApproved
  }

  // An exact sensitive-data grant must state its role explicitly. Historical
  // provider trust is handled separately and is never broadened by this rule.
  if (effect === 'allow' && kind === 'sensitive-data' && decision.role === null) {
    fail('POLICY_INVALID_FIELD', 'Una fiducia sensibile esatta richiede un ruolo')
  }
  if (effect === 'allow' && kind === 'supervisor-context') {
    if (decision.role !== null && decision.role !== 'supervisor' && decision.role !== '*') {
      fail('POLICY_INVALID_FIELD', 'Il consenso supervisore vale solo per il ruolo supervisor')
    }
    if (decision.contextApproved !== true) {
      fail('POLICY_INVALID_FIELD', 'Il consenso supervisore richiede contextApproved=true')
    }
    if (decision.projectKey === null || decision.projectKey === '*') {
      fail('POLICY_INVALID_FIELD', 'Il consenso supervisore richiede il progetto esatto')
    }
  }
  return decision
}

function normalizeDecisionArray(value, label) {
  if (value === undefined) return []
  if (!Array.isArray(value)) fail('POLICY_INVALID_FIELD', `${label} non valido`)
  return value.map((item, index) =>
    normalizePolicyDecision(item, { label: `${label}[${index}]` }))
}

export function validateLegacyProviders(value) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) fail('POLICY_INVALID_FIELD', 'legacyProviders non valido')
  const seen = new Set()
  for (const provider of value) {
    if (typeof provider !== 'string' || !PROVIDER_RE.test(provider)
        || provider === 'none'
        || (provider.toLowerCase() === 'openai' && provider !== 'openai')) {
      fail('POLICY_INVALID_FIELD', 'Provider di fiducia legacy non valido')
    }
    if (seen.has(provider)) fail('POLICY_INVALID_FIELD', 'Provider di fiducia legacy duplicato')
    seen.add(provider)
  }
  return [...value]
}

export function normalizePolicyTrust(value) {
  if (value === undefined || value === null) {
    return { legacyProviders: [], decisions: [], revocations: [] }
  }
  checkFields(value, TRUST_FIELDS, 'trust policy')
  return {
    legacyProviders: validateLegacyProviders(value.legacyProviders),
    decisions: normalizeDecisionArray(value.decisions, 'decisioni trust'),
    revocations: normalizeDecisionArray(value.revocations, 'revocazioni trust')
      .map((item) => ({
        ...item,
        effect: 'deny',
        kind: 'revocation',
      })),
  }
}

function normalizeSupervisorConsent(value) {
  if (value === undefined || value === null) return null
  checkFields(value, CONSENT_FIELDS, 'consenso supervisore')
  if (!has(value, 'model')) fail('POLICY_MISSING_FIELD', 'Modello mancante nel consenso supervisore')
  const model = normalizeModel(value.model)
  const projectKey = normalizeProjectKey(value.projectKey, true)
  if (typeof value.contextApproved !== 'boolean') {
    fail('POLICY_INVALID_FIELD', 'contextApproved obbligatorio nel consenso supervisore')
  }
  let maxExternalRisk = null
  if (has(value, 'maxExternalRisk') && value.maxExternalRisk !== null) {
    maxExternalRisk = normalizeRisk(value.maxExternalRisk)
  }
  return {
    model,
    projectKey,
    contextApproved: value.contextApproved,
    maxExternalRisk,
    expiresAt: optionalTimestamp(value, 'expiresAt', 'consenso supervisore'),
    revokedAt: optionalTimestamp(value, 'revokedAt', 'consenso supervisore'),
  }
}

function normalizeIdentityProof(value) {
  if (value === undefined || value === null) return null
  checkFields(value, IDENTITY_FIELDS, 'identità policy')
  const status = optionalEnum(value, 'status', IDENTITY_STATUSES, 'identità policy')
  const model = optionalString(value, 'model', MODEL_RE, 'identità policy')
  const role = optionalEnum(value, 'role', new Set(POLICY_ROLES), 'identità policy')
  if (has(value, 'verified') && typeof value.verified !== 'boolean') {
    fail('POLICY_INVALID_FIELD', 'Campo verified non valido')
  }
  return {
    status,
    model,
    role,
    verified: value.verified === true,
  }
}

function normalizeInput(input) {
  checkFields(input, INPUT_FIELDS, 'input policy')
  if (has(input, 'schemaVersion') && input.schemaVersion !== POLICY_SCHEMA_VERSION) {
    fail('POLICY_UNSUPPORTED_SCHEMA', 'Versione dello schema policy non supportata')
  }
  if (!has(input, 'model')) fail('POLICY_MISSING_FIELD', 'Campo obbligatorio mancante: model')
  if (!has(input, 'role')) fail('POLICY_MISSING_FIELD', 'Campo obbligatorio mancante: role')
  if (!has(input, 'risk')) fail('POLICY_MISSING_FIELD', 'Campo obbligatorio mancante: risk')

  const model = normalizeModel(input.model)
  if (!POLICY_ROLES.includes(input.role)) fail('POLICY_INVALID_FIELD', 'Ruolo policy non valido')
  const role = input.role
  const risk = normalizeRisk(input.risk)
  const projectKey = normalizeProjectKey(input.projectKey)
  const mode = optionalEnum(input, 'mode', new Set(POLICY_MODES), 'input policy') ?? 'auto'
  const providerMode = optionalEnum(input, 'providerMode', new Set(POLICY_MODES), 'input policy') ?? mode
  if (has(input, 'openaiOnly') && typeof input.openaiOnly !== 'boolean') {
    fail('POLICY_INVALID_FIELD', 'openaiOnly non valido')
  }
  const openaiOnly = input.openaiOnly === true
  let allowedModels = []
  if (has(input, 'allowedModels') && input.allowedModels !== undefined) {
    if (!Array.isArray(input.allowedModels)) fail('POLICY_INVALID_FIELD', 'allowedModels non valido')
    allowedModels = input.allowedModels.map(item => normalizeModel(item))
    if (new Set(allowedModels).size !== allowedModels.length) {
      fail('POLICY_INVALID_FIELD', 'allowedModels contiene duplicati')
    }
  }
  const maxExternalRisk = has(input, 'maxExternalRisk')
    ? normalizeRisk(input.maxExternalRisk) : 0
  if (has(input, 'sensitive') && typeof input.sensitive !== 'boolean') {
    fail('POLICY_INVALID_FIELD', 'sensitive non valido')
  }
  const sensitive = input.sensitive === true
  if (input.blocked !== undefined && input.blocked !== null
      && typeof input.blocked !== 'boolean' && typeof input.blocked !== 'string') {
    fail('POLICY_INVALID_FIELD', 'blocked non valido')
  }
  if (input.blockedReason !== undefined && input.blockedReason !== null
      && typeof input.blockedReason !== 'string') {
    fail('POLICY_INVALID_FIELD', 'blockedReason non valido')
  }
  const restrictions = normalizeDecisionArray(input.restrictions, 'restrizioni')
  const preset = normalizeDecisionArray(input.preset, 'preset')
  const trust = normalizePolicyTrust(input.trust)
  const supervisorConsent = normalizeSupervisorConsent(input.supervisorConsent)
  const identity = normalizeIdentityProof(input.identity)
  if (has(input, 'requireIdentity') && typeof input.requireIdentity !== 'boolean') {
    fail('POLICY_INVALID_FIELD', 'requireIdentity non valido')
  }
  if (has(input, 'trustOnly') && typeof input.trustOnly !== 'boolean') {
    fail('POLICY_INVALID_FIELD', 'trustOnly non valido')
  }
  const now = optionalTimestamp(input, 'now', 'input policy')
  return {
    model, role, risk, projectKey, mode, providerMode, openaiOnly,
    allowedModels, maxExternalRisk, sensitive,
    blocked: input.blocked === true
      || (typeof input.blocked === 'string' && input.blocked.trim().length > 0),
    blockedReason: typeof input.blockedReason === 'string' && input.blockedReason.trim().length > 0
      ? input.blockedReason : null,
    restrictions, preset, trust, supervisorConsent, identity,
    requireIdentity: input.requireIdentity === true,
    trustOnly: input.trustOnly === true,
    now,
  }
}

function withinWindow(rule, nowMs) {
  return !rule.expiresAt || nowMs < Date.parse(rule.expiresAt)
}

function isRevoked(rule, nowMs) {
  return rule.revokedAt !== null && nowMs >= Date.parse(rule.revokedAt)
}

function isActiveAllow(rule, nowMs) {
  return rule.effect === 'allow' && withinWindow(rule, nowMs) && !isRevoked(rule, nowMs)
}

function matchesProject(ruleProjectKey, projectKey) {
  if (ruleProjectKey === null || ruleProjectKey === '*') return true
  return projectKey !== null && ruleProjectKey === projectKey
}

function matchesDecision(rule, context) {
  if (rule.model !== null && rule.model !== '*' && rule.model !== context.model) return false
  if (rule.provider !== null && rule.provider !== '*'
      && rule.provider !== modelProvider(context.model)) return false
  if (rule.role !== null && rule.role !== '*' && rule.role !== context.role) return false
  if (rule.risk !== null && rule.risk !== '*' && rule.risk !== context.risk) return false
  return matchesProject(rule.projectKey, context.projectKey)
}

function denyRules(context) {
  const all = [
    ...context.restrictions,
    ...context.preset,
    ...context.trust.decisions,
    ...context.trust.revocations,
  ]
  return all.some(rule =>
    matchesDecision(rule, context) &&
    ((rule.effect === 'deny' && withinWindow(rule, context.nowMs))
      || (rule.effect === 'allow' && isRevoked(rule, context.nowMs))))
}

function legacyTrustCovers(context) {
  const providers = context.trust.legacyProviders
  if (!isExternalModel(context.model)) {
    return providers.includes('openai')
  }
  const provider = modelProvider(context.model)
  // `openai/...` is a third-party route, never native OpenAI trust.
  return provider !== 'openai' && providers.includes(provider)
}

function exactSensitiveTrust(context) {
  return context.trust.decisions.some(rule => {
    if (rule.effect !== 'allow' || rule.kind !== 'sensitive-data') return false
    if (!isActiveAllow(rule, context.nowMs)) return false
    if (rule.model === null || rule.model === '*') return false
    return matchesDecision(rule, context)
  })
}

function exactSupervisorConsent(context) {
  const consent = context.supervisorConsent
  if (!consent) return false
  const nowMs = context.nowMs
  if (consent.revokedAt) {
    if (nowMs >= Date.parse(consent.revokedAt)) return false
  }
  if (consent.expiresAt && nowMs >= Date.parse(consent.expiresAt)) return false
  if (consent.model !== context.model) return false
  if (consent.contextApproved !== true) return false
  if (context.projectKey === null || consent.projectKey !== context.projectKey) return false
  if (consent.maxExternalRisk !== null && context.risk > consent.maxExternalRisk) return false
  return true
}

function storedSupervisorConsent(context) {
  return context.trust.decisions.some(rule => {
    if (rule.effect !== 'allow' || rule.kind !== 'supervisor-context') return false
    if (!isActiveAllow(rule, context.nowMs)) return false
    if (rule.model !== context.model || rule.contextApproved !== true) return false
    if (rule.projectKey === null || rule.projectKey === '*') return false
    if (context.projectKey === null || rule.projectKey !== context.projectKey) return false
    if (rule.role !== null && rule.role !== '*' && rule.role !== 'supervisor') return false
    if (rule.risk !== null && rule.risk !== '*' && context.risk > rule.risk) return false
    return true
  })
}

function identityProven(context) {
  const identity = context.identity
  if (!identity) return false
  if (identity.status === 'unknown' || identity.status === 'divergent') return false
  if (!identity.verified && identity.status !== 'observed' && identity.status !== 'verified') {
    return false
  }
  if (identity.model !== null && identity.model !== context.model) return false
  if (identity.role !== null && identity.role !== context.role) return false
  return true
}

export function hasSensitiveTrust(input) {
  const context = normalizeInput({
    ...input,
    role: input.role ?? 'worker',
    risk: input.risk ?? 2,
    trustOnly: true,
  })
  context.nowMs = context.now ? Date.parse(context.now) : Date.now()
  return sensitiveTrustEvaluation(context).allowed
}

function sensitiveTrustEvaluation(context) {
  if (denyRules(context)) return { allowed: false, reason: 'POLICY_DENIED', detail: 'explicit_deny' }
  if (legacyTrustCovers(context) || exactSensitiveTrust(context)) {
    return { allowed: true, reason: null, detail: null }
  }
  return { allowed: false, reason: 'POLICY_DENIED', detail: 'sensitive_trust_missing' }
}

export function explainPolicy(input) {
  const context = normalizeInput(input)
  context.nowMs = context.now ? Date.parse(context.now) : Date.now()
  const result = (allowed, reason, detail) => ({ allowed, reason, detail })

  // Explicit denials are evaluated before any grant or identity requirement.
  if (context.blocked || context.blockedReason || denyRules(context)) {
    return result(false, 'POLICY_DENIED', 'explicit_deny')
  }

  if (context.trustOnly) {
    return sensitiveTrustEvaluation(context)
  }

  const effectiveMode = context.openaiOnly ? 'openai-only' : context.mode
  if (context.openaiOnly && context.providerMode === 'external-only') {
    return result(false, 'POLICY_DENIED', 'mode_conflict')
  }
  const external = isExternalModel(context.model)
  const sensitive = context.sensitive || context.risk === 2

  if (context.role === 'supervisor') {
    if (external) {
      if (effectiveMode === 'openai-only' || context.providerMode === 'openai-only') {
        return result(false, 'POLICY_DENIED', 'external_supervisor_blocked')
      }
      if (context.providerMode === 'auto') {
        return result(false, 'POLICY_DENIED', 'supervisor_mode_explicit_required')
      }
      if (!exactSupervisorConsent(context) && !storedSupervisorConsent(context)) {
        return result(false, 'POLICY_DENIED', 'supervisor_consent_missing')
      }
      if (context.requireIdentity && !identityProven(context)) {
        return result(false, 'IDENTITY_REQUIRED', 'identity_proof_missing')
      }
      if (sensitive) {
        const trust = sensitiveTrustEvaluation(context)
        if (!trust.allowed) return trust
      }
      return result(true, null, 'supervisor_context_authorized')
    }
    if (effectiveMode === 'external-only') {
      return result(false, 'POLICY_DENIED', 'native_supervisor_blocked')
    }
    if (sensitive) {
      const trust = sensitiveTrustEvaluation(context)
      if (!trust.allowed) return trust
    }
    return result(true, null, 'native_supervisor_authorized')
  }

  if (external) {
    if (effectiveMode === 'openai-only' || context.providerMode === 'openai-only') {
      return result(false, 'POLICY_DENIED', 'external_model_blocked')
    }
    if (!context.allowedModels.includes(context.model)) {
      return result(false, 'POLICY_DENIED', 'external_model_not_authorized')
    }
    if (!sensitive && context.risk > context.maxExternalRisk) {
      return result(false, 'POLICY_DENIED', 'risk_above_limit')
    }
    if (context.requireIdentity && !identityProven(context)) {
      return result(false, 'IDENTITY_REQUIRED', 'identity_proof_missing')
    }
    if (sensitive) {
      const trust = sensitiveTrustEvaluation(context)
      if (!trust.allowed) return trust
    }
    return result(true, null, 'external_role_authorized')
  }

  if (effectiveMode === 'external-only') {
    return result(false, 'POLICY_DENIED', 'native_model_blocked')
  }
  if (sensitive) {
    const trust = sensitiveTrustEvaluation(context)
    if (!trust.allowed) return trust
  }
  return result(true, null, 'native_role_authorized')
}

export function evaluatePolicy(input) {
  const evaluated = explainPolicy(input)
  return { allowed: evaluated.allowed, reason: evaluated.reason }
}

// Utility for setup/status surfaces: legacy provider entries cover every
// model of that provider only for sensitive trust, and never an `openai/...`
// third-party route. This makes the legacy coverage explicit without
// broadening it to exact IDs.
export function describeLegacyTrust(legacyProviders, modelIds = []) {
  const providers = validateLegacyProviders(legacyProviders)
  const coveredModels = []
  const uncoveredModels = []
  for (const model of modelIds) {
    const normalized = normalizeModel(model)
    const covered = isExternalModel(normalized)
      ? modelProvider(normalized) !== 'openai' && providers.includes(modelProvider(normalized))
      : providers.includes('openai')
    ;(covered ? coveredModels : uncoveredModels).push(normalized)
  }
  return {
    schemaVersion: POLICY_SCHEMA_VERSION,
    kind: 'legacy-provider',
    providers: [...providers],
    scope: 'sensitive-only',
    coveredModels,
    uncoveredModels,
  }
}

export function summarizePolicyInput(input) {
  const normalized = normalizeInput(input)
  return {
    schemaVersion: POLICY_SCHEMA_VERSION,
    model: normalized.model,
    provider: modelProvider(normalized.model),
    external: isExternalModel(normalized.model),
    role: normalized.role,
    risk: normalized.risk,
    projectKey: normalized.projectKey,
    mode: normalized.openaiOnly ? 'openai-only' : normalized.mode,
    providerMode: normalized.providerMode,
    sensitive: normalized.sensitive || normalized.risk === 2,
  }
}

// --- Etichette di rischio per i comandi `trust` (contratto v3) ---
//
// Mappatura bidirezionale etichetta <-> numero, con alias italiani e numeri
// legacy. Resta pura e non legge file: nessun consenso è dedotto da qui.
export const TRUST_LEVELS = Object.freeze(['public', 'private', 'sensitive'])

const RISK_LEVEL_BY_NAME = Object.freeze({
  public: 0,
  pubblico: 0,
  private: 1,
  privato: 1,
  interno: 1,
  internal: 1,
  sensitive: 2,
  sensibile: 2,
  riservato: 2,
})

// Badge leggibili usati da `trust status`. Restano etichette di
// presentazione: non modificano alcuna decisione di sicurezza.
export const TRUST_BADGES = Object.freeze({
  public: 'public',
  private: 'private',
  sensitive: 'sensitive',
  denied: 'negato',
  supervisor: 'supervisore approvato',
})

export function parseTrustLevel(value) {
  if (Number.isInteger(value) && value >= 0 && value <= 2) return value
  if (typeof value === 'string') {
    if (/^[012]$/.test(value)) return Number(value)
    const key = value.trim().toLowerCase()
    if (Object.prototype.hasOwnProperty.call(RISK_LEVEL_BY_NAME, key)) {
      return RISK_LEVEL_BY_NAME[key]
    }
  }
  fail('POLICY_INVALID_FIELD', `Livello di fiducia non riconosciuto: ${String(value)}`)
}

export function formatTrustLevel(value) {
  return TRUST_LEVELS[parseTrustLevel(value)]
}
