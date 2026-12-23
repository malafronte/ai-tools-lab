// Pure identity observation contract shared by Smart and classic flows.
// No catalogue lookup, provider inference or persistence happens here.

import { createHash } from 'node:crypto'

export const UX_IDENTITY_SCHEMA_VERSION = 1
export const UX_IDENTITY_STATUSES = Object.freeze(['observed', 'divergent', 'unknown'])
// Sentinella: il supervisore segue il modello della chat. In questa modalità
// l'identità è osservata finché l'osservazione è completa; la compatibilità
// con la policy resta compito della policy, non di questo contratto puro.
export const IDENTITY_FOLLOW_CHAT = 'follow-chat'
export const UX_IDENTITY_FIELDS = Object.freeze([
  'model', 'provider', 'effort', 'source', 'at', 'scope',
])

const PROVIDER_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9_.:+-]{0,127}$/
const EFFORT_RE = /^[a-z][a-z0-9_-]{0,31}$/
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/
const TOKEN_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,255}$/
const SOURCE_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/
const UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

const TOP_LEVEL_REQUIRED = Object.freeze([
  'expected', 'observed', 'chatRef', 'configVersion', 'securityState', 'now',
])
const TOP_LEVEL_ALLOWED = new Set(['schemaVersion', ...TOP_LEVEL_REQUIRED])
const ROUTE_FIELDS = Object.freeze(['model', 'provider', 'effort'])
const METADATA_FIELDS = Object.freeze(['source', 'at', 'scope'])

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

// L'attesa «follow-chat» può essere la sentinella stringa oppure un oggetto
// con `mode` (o `model`) pari alla sentinella.
const FOLLOW_CHAT_FIELDS = new Set(['mode', 'model'])
function isFollowChatExpected(value) {
  if (value === IDENTITY_FOLLOW_CHAT) return true
  if (!isPlainObject(value)) return false
  return value.mode === IDENTITY_FOLLOW_CHAT || value.model === IDENTITY_FOLLOW_CHAT
}

function checkFields(value, allowed, label) {
  if (!isPlainObject(value)) fail('IDENTITY_INVALID_FIELD', `${label} non valido`)
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) fail('IDENTITY_UNKNOWN_FIELD', `Campo sconosciuto in ${label}`)
  }
}

function optionalMatch(value, key, regex) {
  if (!has(value, key) || value[key] === null) return null
  if (typeof value[key] !== 'string' || !regex.test(value[key])) {
    fail('IDENTITY_INVALID_FIELD', `Campo identità non valido: ${key}`)
  }
  return value[key]
}

function optionalTimestamp(value, key) {
  if (!has(value, key) || value[key] === null) return null
  const timestamp = value[key]
  if (typeof timestamp !== 'string' || !UTC_RE.test(timestamp)
      || !Number.isFinite(Date.parse(timestamp))
      || new Date(timestamp).toISOString() !== timestamp) {
    fail('IDENTITY_INVALID_FIELD', `Istante UTC non valido: ${key}`)
  }
  return timestamp
}

export function normalizeIdentity(value) {
  if (value === null) {
    return Object.fromEntries(UX_IDENTITY_FIELDS.map(field => [field, null]))
  }
  checkFields(value, new Set(UX_IDENTITY_FIELDS), 'identità')
  return {
    model: optionalMatch(value, 'model', MODEL_RE),
    provider: optionalMatch(value, 'provider', PROVIDER_RE),
    effort: optionalMatch(value, 'effort', EFFORT_RE),
    source: optionalMatch(value, 'source', SOURCE_RE),
    at: optionalTimestamp(value, 'at'),
    scope: optionalMatch(value, 'scope', SOURCE_RE),
  }
}

export function identityFromRoute(route, metadata = {}) {
  const allowedRoute = new Set(ROUTE_FIELDS)
  checkFields(route, allowedRoute, 'rotta identità')
  const allowedMetadata = new Set(METADATA_FIELDS)
  checkFields(metadata, allowedMetadata, 'metadati identità')
  return normalizeIdentity({ ...route, ...metadata })
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value).sort()
      .map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

function digest(value) {
  return createHash('sha256').update(canonicalJson(value)).digest('hex').slice(0, 32)
}

function routeOf(identity) {
  return {
    provider: identity.provider,
    model: identity.model,
    effort: identity.effort,
  }
}

function missingRoute(identity) {
  return ROUTE_FIELDS.filter(field => identity[field] === null)
}

function missingObservation(identity) {
  return UX_IDENTITY_FIELDS.filter(field => identity[field] === null)
}

function validateInput(input) {
  checkFields(input, TOP_LEVEL_ALLOWED, 'input identità')
  if (has(input, 'schemaVersion')
      && input.schemaVersion !== UX_IDENTITY_SCHEMA_VERSION) {
    fail('IDENTITY_UNSUPPORTED_SCHEMA', 'Versione dello schema identità non supportata')
  }
  for (const field of TOP_LEVEL_REQUIRED) {
    if (!has(input, field)) fail('IDENTITY_MISSING_FIELD', `Campo obbligatorio mancante: ${field}`)
  }

  if (input.chatRef !== null
      && (typeof input.chatRef !== 'string' || !ID_RE.test(input.chatRef))) {
    fail('IDENTITY_INVALID_FIELD', 'chatRef deve essere un identificativo pseudonimo valido')
  }
  if (input.configVersion !== null
      && (typeof input.configVersion !== 'string' || !TOKEN_RE.test(input.configVersion))) {
    fail('IDENTITY_INVALID_FIELD', 'configVersion deve essere un identificativo valido')
  }
  if (input.securityState !== null
      && (typeof input.securityState !== 'string' || !TOKEN_RE.test(input.securityState))) {
    fail('IDENTITY_INVALID_FIELD',
      'securityState deve essere un identificativo stabile o null')
  }
  if (typeof input.now !== 'string' || !UTC_RE.test(input.now)
      || !Number.isFinite(Date.parse(input.now))
      || new Date(input.now).toISOString() !== input.now) {
    fail('IDENTITY_INVALID_FIELD', 'now deve essere un istante UTC valido')
  }

  const followChat = isFollowChatExpected(input.expected)
  if (followChat && isPlainObject(input.expected)) {
    checkFields(input.expected, FOLLOW_CHAT_FIELDS, 'attesa identità')
  }

  return {
    expected: followChat ? normalizeIdentity(null) : normalizeIdentity(input.expected),
    followChat,
    observed: normalizeIdentity(input.observed),
    chatRef: input.chatRef,
    configVersion: input.configVersion,
    securityState: input.securityState,
    now: input.now,
  }
}

function evaluate(input) {
  const normalized = validateInput(input)
  const expectedMissing = normalized.followChat ? [] : missingRoute(normalized.expected)
  const observedMissing = missingObservation(normalized.observed)
  let status = 'unknown'
  if (expectedMissing.length === 0 && observedMissing.length === 0) {
    status = normalized.followChat || normalized.expected.provider === normalized.observed.provider
      && normalized.expected.model === normalized.observed.model
      && normalized.expected.effort === normalized.observed.effort
      ? 'observed'
      : 'divergent'
  }

  let warningKey = null
  if (status !== 'observed') {
    const basis = {
      schemaVersion: UX_IDENTITY_SCHEMA_VERSION,
      status,
      chatRef: normalized.chatRef,
      configVersion: normalized.configVersion,
      securityState: normalized.securityState,
      expected: routeOf(normalized.expected),
      effective: routeOf(normalized.observed),
      missing: {
        expected: expectedMissing,
        observed: observedMissing,
      },
    }
    if (normalized.chatRef === null) basis.now = normalized.now
    warningKey = `${normalized.chatRef === null ? 'identity_volatile' : 'identity'}_${digest(basis)}`
  }

  return {
    normalized,
    expectedMissing,
    observedMissing,
    result: {
      status,
      effective: normalized.observed,
      warningKey,
    },
  }
}

export function observeIdentity(input) {
  return evaluate(input).result
}

export function identityModelId(identity) {
  const normalized = normalizeIdentity(identity)
  if (normalized.provider === null || normalized.model === null) return null
  return `${normalized.provider}/${normalized.model}`
}

function italianList(values) {
  if (values.length === 0) return ''
  if (values.length === 1) return values[0]
  return `${values.slice(0, -1).join(', ')} e ${values.at(-1)}`
}

const FIELD_LABELS = Object.freeze({
  model: 'modello',
  provider: 'provider',
  effort: 'effort',
  source: 'origine',
  at: 'istante',
  scope: 'ambito',
})

export function identityWarning(input) {
  const evaluated = evaluate(input)
  const { status, effective, warningKey } = evaluated.result
  if (warningKey === null) return null

  if (status === 'unknown') {
    const parts = ['Identità della chat non verificata.']
    if (evaluated.expectedMissing.length > 0) {
      parts.push(`La configurazione non indica ${italianList(
        evaluated.expectedMissing.map(field => FIELD_LABELS[field]),
      )}.`)
    }
    if (evaluated.observedMissing.length > 0) {
      parts.push(`L’osservazione non indica ${italianList(
        evaluated.observedMissing.map(field => FIELD_LABELS[field]),
      )}.`)
    }
    parts.push('Nessuna simulazione del supervisore effettivo.')
    return {
      code: 'IDENTITY_UNKNOWN',
      key: warningKey,
      message: parts.join(' '),
    }
  }

  const expected = evaluated.normalized.expected
  const observedId = identityModelId(effective)
  const expectedId = identityModelId(expected)
  if (expected.provider === effective.provider
      && expected.model === effective.model
      && expected.effort !== effective.effort) {
    return {
      code: 'IDENTITY_DIVERGENT_EFFORT',
      key: warningKey,
      message: `Questa chat usa ${observedId} con effort ${effective.effort}. `
        + `Il setup prevede effort ${expected.effort}: gli effort dei worker restano `
        + 'invariati salvo una regola esplicita.',
    }
  }

  return {
    code: 'IDENTITY_DIVERGENT',
    key: warningKey,
    message: `Questa chat usa ${observedId} con effort ${effective.effort}. `
      + `Coordinerà il lavoro al posto di ${expectedId} con effort ${expected.effort}. `
      + 'Il setup salvato resta invariato.',
  }
}

export function dedupeIdentityWarning(previousWarningKey, observation) {
  if (previousWarningKey !== null && typeof previousWarningKey !== 'string') {
    fail('IDENTITY_INVALID_FIELD', 'Chiave di avviso precedente non valida')
  }
  if (!isPlainObject(observation) || !has(observation, 'warningKey')) {
    fail('IDENTITY_INVALID_FIELD', 'Osservazione identità non valida')
  }
  const warningKey = observation.warningKey
  if (warningKey !== null && typeof warningKey !== 'string') {
    fail('IDENTITY_INVALID_FIELD', 'Chiave di avviso identità non valida')
  }
  return {
    emit: warningKey !== null && warningKey !== previousWarningKey,
    warningKey,
  }
}
