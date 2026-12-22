// Adapter between Smart's legacy Route/host.chat shape and the shared UX
// identity contract. It neither infers missing metadata nor trusts a legacy
// "observed" label when provenance is absent.

import {
  UX_IDENTITY_SCHEMA_VERSION,
  UX_IDENTITY_STATUSES,
  identityFromRoute,
  normalizeIdentity,
  observeIdentity,
} from './identity.mjs'

const OPTION_FIELDS = new Set([
  'configVersion', 'securityState', 'now', 'source', 'at', 'scope',
])
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/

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

function optionsOf(options) {
  if (!isPlainObject(options)) fail('IDENTITY_INVALID_FIELD', 'Opzioni Smart non valide')
  for (const key of Object.keys(options)) {
    if (!OPTION_FIELDS.has(key)) fail('IDENTITY_UNKNOWN_FIELD', 'Campo sconosciuto nelle opzioni Smart')
  }
  return options
}

function observationMetadata(chat, options) {
  const observation = chat.observation
  if (observation !== undefined && !isPlainObject(observation)) {
    fail('IDENTITY_INVALID_FIELD', 'Metadati di osservazione Smart non validi')
  }
  for (const key of Object.keys(observation ?? {})) {
    if (!['source', 'at', 'scope'].includes(key)) {
      fail('IDENTITY_UNKNOWN_FIELD', 'Campo sconosciuto nell’osservazione Smart')
    }
  }
  return {
    source: options.source ?? observation?.source ?? null,
    at: options.at ?? observation?.at ?? null,
    scope: options.scope ?? observation?.scope ?? null,
  }
}

export function fromSmartChat(chat, options = {}) {
  const opts = optionsOf(options)
  if (!isPlainObject(chat)) fail('IDENTITY_INVALID_FIELD', 'chat Smart non valida')
  if (!isPlainObject(chat.configuredRoute)) {
    fail('IDENTITY_INVALID_FIELD', 'configuredRoute Smart non valida')
  }
  if (chat.identity !== undefined && !UX_IDENTITY_STATUSES.includes(chat.identity)) {
    fail('IDENTITY_INVALID_FIELD', 'Stato identità Smart non valido')
  }

  const expected = identityFromRoute(chat.configuredRoute)
  const observed = chat.identity !== 'unknown' && chat.route != null
    ? identityFromRoute(chat.route, observationMetadata(chat, opts))
    : null
  return {
    schemaVersion: UX_IDENTITY_SCHEMA_VERSION,
    expected,
    observed,
    chatRef: chat.chatRef ?? null,
    configVersion: opts.configVersion ?? null,
    securityState: opts.securityState ?? null,
    now: opts.now,
  }
}

export function observeSmartChat(chat, options = {}) {
  return observeIdentity(fromSmartChat(chat, options))
}

export function toSmartChat(observation, { expected, chatRef = null } = {}) {
  if (!isPlainObject(observation)
      || !UX_IDENTITY_STATUSES.includes(observation.status)
      || !isPlainObject(observation.effective)) {
    fail('IDENTITY_INVALID_FIELD', 'Osservazione identità non valida')
  }
  if (!isPlainObject(expected)) {
    fail('IDENTITY_INVALID_FIELD', 'Identità attesa non valida')
  }
  if (chatRef !== null && (typeof chatRef !== 'string' || !ID_RE.test(chatRef))) {
    fail('IDENTITY_INVALID_FIELD', 'chatRef deve essere un identificativo pseudonimo valido')
  }
  const expectedIdentity = normalizeIdentity(expected)
  const effective = normalizeIdentity(observation.effective)
  if (expectedIdentity.provider === null || expectedIdentity.model === null
      || expectedIdentity.effort === null) {
    fail('IDENTITY_INVALID_FIELD', 'La rotta attesa Smart deve essere completa')
  }
  const configuredRoute = {
    provider: expectedIdentity.provider,
    model: expectedIdentity.model,
    effort: expectedIdentity.effort,
  }
  if (observation.status === 'unknown') {
    return {
      identity: 'unknown',
      idKnown: chatRef !== null,
      chatRef,
      route: null,
      configuredRoute,
    }
  }
  if (effective.provider === null || effective.model === null || effective.effort === null) {
    fail('IDENTITY_INVALID_FIELD', 'La rotta effettiva Smart deve essere completa')
  }
  const route = {
    provider: effective.provider,
    model: effective.model,
    effort: effective.effort,
  }
  const sameRoute = configuredRoute.provider === route.provider
    && configuredRoute.model === route.model
    && configuredRoute.effort === route.effort
  if ((observation.status === 'observed') !== sameRoute) {
    fail('IDENTITY_INVALID_FIELD', 'Stato e rotta Smart non coincidono')
  }
  return {
    identity: observation.status,
    idKnown: chatRef !== null,
    chatRef,
    route,
    configuredRoute,
  }
}
