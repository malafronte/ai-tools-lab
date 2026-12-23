// Osservazione condivisa dell'identità del supervisore per CLI, hook e
// launcher. Riutilizza i contratti puri di UX-02 e conserva solo l'ultima
// osservazione e la chiave di avviso per chat in CODEX_HOME, fuori dal
// progetto. Nessun dato personale o testo della chat viene memorizzato.

import fs from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { join, resolve } from 'node:path'

import { codexHomeInsideProject, modelIdOfRoute, supervisorRoute } from './integration.mjs'
import { trustedForSensitive } from '../engine.mjs'
import { smartActivationState, smartConfigVersion } from '../smart/cli.mjs'
import {
  UX_IDENTITY_SCHEMA_VERSION,
  dedupeIdentityWarning,
  identityWarning,
  normalizeIdentity,
  observeIdentity,
} from './identity.mjs'

const CHAT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/
const MAX_CHATS_PER_PROJECT = 200

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  return error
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

function digest(value, length = 32) {
  return createHash('sha256')
    .update(typeof value === 'string' ? value : canonicalJson(value))
    .digest('hex').slice(0, length)
}

export function chatRefForSession(sessionId) {
  return sessionId
    ? `chat_${createHash('sha256').update(String(sessionId)).digest('hex').slice(0, 32)}`
    : null
}

function expectedSupervisorRoute(c) {
  if (c?.profiles?.[c?.profile]?.supervisor === 'follow-chat') return 'follow-chat'
  const route = supervisorRoute(c)
  if (!route) return null
  try {
    return normalizeIdentity({
      provider: route.provider,
      model: route.model,
      effort: route.effort,
    })
  } catch {
    return null
  }
}

export function integrationConfigVersion(c) {
  // Stessa derivazione usata da Smart CLI: gli avvisi di hook e CLI devono
  // avere la stessa chiave di deduplicazione di `smart plan`/`status`.
  try {
    return smartConfigVersion(c)
  } catch {
    const route = expectedSupervisorRoute(c)
    return `cfg_${digest({
      profile: c?.profile ?? null,
      smartDelegation: c?.smartDelegation ?? null,
      mode: c?.mode ?? null,
      supervisor: route
        ? { model: modelIdOfRoute(route), effort: route.effort }
        : null,
    })}`
  }
}

export function integrationSecurityState(c, options = {}) {
  const supervisor = c?.profiles?.[c?.profile]?.supervisor?.model
  if (supervisor) {
    try {
      const now = options.now ?? new Date().toISOString()
      const numericNow = Number.isFinite(Date.parse(now)) ? Date.parse(now) : Date.now()
      const activation = smartActivationState({
        c,
        codexHome: options.codexHome,
        projectKey: options.projectKey,
        chatRef: options.chatRef ?? null,
        now: numericNow,
      })
      // Stesso oggetto e stesso ordine di proprietà di Smart buildPermissions
      // quando non ci sono override espliciti di permessi.
      const permissions = {
        externalSend: c.mode !== 'openai-only' && !c.openaiOnly
          && Array.isArray(c.externalModels) && c.externalModels.length > 0
          && !c.providerApprovalRequired,
        supervisorApproved: !c.supervisorApprovalRequired,
        sensitiveTrusted: trustedForSensitive(c, supervisor),
        sessionConsent: activation.active,
        automationAllowed: activation.active && activation.mode === 'auto',
      }
      return `smart_${createHash('sha256')
        .update(JSON.stringify(permissions)).digest('hex').slice(0, 32)}`
    } catch {}
  }
  const decisions = [...(c?.policyDecisions ?? [])].map(canonicalJson).sort()
  const revocations = [...(c?.policyRevocations ?? [])].map(canonicalJson).sort()
  const shape = {
    legacyProviders: [...(c?.sensitiveProviders ?? ['openai'])],
    decisions,
    revocations,
    sensitive: c?.sensitive === true,
    supervisorApprovalRequired: c?.supervisorApprovalRequired === true,
  }
  return `policy_${digest(shape)}`
}

function statePaths({ codexHome, projectKey, projectRoot }) {
  const home = resolve(codexHome)
  const dir = join(home, 'orchestrator', 'ux-identity', 'v1')
  return {
    home,
    dir,
    file: join(dir, `${projectKey}.json`),
    inside: codexHomeInsideProject(home, projectRoot),
  }
}

function stateChainIsSafe(paths) {
  const dirs = [
    join(paths.home, 'orchestrator'),
    join(paths.home, 'orchestrator', 'ux-identity'),
    paths.dir,
  ]
  for (const dir of dirs) {
    const stat = fs.lstatSync(dir, { throwIfNoEntry: false })
    if (!stat) return true
    if (stat.isSymbolicLink() || !stat.isDirectory()) return false
  }
  const fileStat = fs.lstatSync(paths.file, { throwIfNoEntry: false })
  if (fileStat && (fileStat.isSymbolicLink() || !fileStat.isFile())) return false
  return true
}

function emptyIdentityState() {
  return { schemaVersion: 1, chats: {} }
}

function readIdentityState(paths) {
  if (!paths || paths.inside) {
    return { state: emptyIdentityState(), available: false, persisted: false }
  }
  try {
    if (!stateChainIsSafe(paths)) {
      return { state: emptyIdentityState(), available: false, persisted: false }
    }
    if (!fs.existsSync(paths.file)) {
      return { state: emptyIdentityState(), available: true, persisted: false }
    }
    const parsed = JSON.parse(fs.readFileSync(paths.file, 'utf8').replace(/^\uFEFF/, ''))
    const rawChats = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      && parsed.chats && typeof parsed.chats === 'object' && !Array.isArray(parsed.chats)
      ? parsed.chats : {}
    const chats = {}
    for (const [key, value] of Object.entries(rawChats)) {
      if (!CHAT_ID_RE.test(key) || !value || typeof value !== 'object') continue
      chats[key] = value
    }
    return {
      state: { schemaVersion: 1, chats },
      available: true,
      persisted: false,
    }
  } catch {
    return { state: emptyIdentityState(), available: false, persisted: false }
  }
}

function writeIdentityState(paths, state) {
  if (!paths || paths.inside) return false
  let lock
  try {
    if (!stateChainIsSafe(paths)) return false
    fs.mkdirSync(paths.dir, { recursive: true, mode: 0o700 })
    if (!stateChainIsSafe(paths)) return false
    const lockPath = `${paths.file}.lock`
    try {
      lock = fs.openSync(lockPath, 'wx', 0o600)
    } catch {
      // Un altro hook/CLI sta scrivendo: non si perde lo stato già letto e
      // non si blocca il turno. Il prossimo ingresso riproverà.
      return false
    }
    const tmp = `${paths.file}.${randomUUID()}.tmp`
    try {
      fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', {
        flag: 'wx',
        mode: 0o600,
      })
      fs.renameSync(tmp, paths.file)
    } finally {
      try { fs.rmSync(tmp, { force: true }) } catch {}
    }
    return true
  } catch {
    return false
  } finally {
    if (lock !== undefined) {
      try { fs.closeSync(lock) } catch {}
      try { fs.rmSync(`${paths.file}.lock`, { force: true }) } catch {}
    }
  }
}

function normalizedRoute(observed) {
  if (!observed || typeof observed !== 'object') return null
  try {
    return normalizeIdentity({
      provider: observed.provider ?? null,
      model: observed.model ?? null,
      effort: observed.effort ?? null,
    })
  } catch {
    return null
  }
}

function hasRouteField(identity) {
  return Boolean(identity)
    && ['provider', 'model', 'effort'].some(key => identity[key] !== null)
}

function completeRoute(identity) {
  return {
    provider: identity.provider,
    model: identity.model,
    effort: identity.effort,
  }
}

function observationSignature(identity) {
  if (!identity) return null
  return {
    provider: identity.provider ?? null,
    model: identity.model ?? null,
    effort: identity.effort ?? null,
    source: identity.source ?? null,
    scope: identity.scope ?? null,
  }
}

export function extractChatFlags(args = []) {
  const values = {}
  const rest = []
  for (const arg of args) {
    const match = /^--chat-(provider|model|effort|ref)=(.*)$/.exec(arg)
    if (!match) {
      rest.push(arg)
      continue
    }
    if (Object.hasOwn(values, match[1])) {
      throw fail('IDENTITY_INVALID_FIELD', `Opzione ripetuta: --chat-${match[1]}`)
    }
    if (!match[2]) {
      throw fail('IDENTITY_INVALID_FIELD', `Valore mancante per --chat-${match[1]}`)
    }
    values[match[1]] = match[2]
  }
  const has = key => Object.hasOwn(values, key)
  const hasObservation = has('provider') || has('model') || has('effort')
  let observed = null
  if (hasObservation) {
    if (!has('model') || !has('effort')) {
      throw fail('IDENTITY_MISSING_FIELD',
        'Indicare insieme --chat-model e --chat-effort')
    }
    let provider = has('provider') ? values.provider : null
    let model = values.model
    const slash = model.indexOf('/')
    if (slash !== -1) {
      const embedded = model.slice(0, slash)
      if (provider !== null && provider !== embedded) {
        throw fail('IDENTITY_INVALID_FIELD',
          '--chat-provider non coincide con il provider nel modello')
      }
      provider = embedded
      model = model.slice(slash + 1)
    } else if (provider === null) {
      throw fail('IDENTITY_MISSING_FIELD',
        'Indicare --chat-provider quando il modello chat non include il provider')
    }
    const parsed = normalizedRoute({ provider, model, effort: values.effort })
    if (!parsed || parsed.provider === null || parsed.model === null || parsed.effort === null) {
      throw fail('IDENTITY_INVALID_FIELD', 'Identità chat non valida')
    }
    observed = completeRoute(parsed)
  }
  let chatRef = null
  if (has('ref')) {
    if (!CHAT_ID_RE.test(values.ref)) {
      throw fail('IDENTITY_INVALID_FIELD',
        '--chat-ref deve essere un ID pseudonimo valido')
    }
    chatRef = values.ref
  }
  return { observed, chatRef, hasObservation, rest }
}

function firstString(candidates) {
  for (const value of candidates) {
    if (typeof value === 'string' && value.trim().length > 0) return value.trim()
  }
  return null
}

function hasAnyKey(sources, keys) {
  return sources.some(source => source && typeof source === 'object'
    && keys.some(key => Object.hasOwn(source, key)))
}

// Estrae solo campi espliciti dal payload dell'host. In assenza di provider
// non viene dedotto OpenAI: l'identità resta incompleta (unknown).
export function observedFromHookPayload(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { hasObservation: false, observed: null }
  }
  const nested = input.chat && typeof input.chat === 'object' && !Array.isArray(input.chat)
    ? input.chat : {}
  const sources = [input, nested]
  const hasObservation = hasAnyKey(sources, [
    'provider', 'model_provider', 'chat_provider', 'model', 'model_id',
    'chat_model', 'effort', 'reasoning_effort', 'chat_effort',
  ])
  if (!hasObservation) return { hasObservation: false, observed: null }
  const provider = firstString([
    input.provider, input.model_provider, input.chat_provider,
    nested.provider, nested.chat_provider,
  ])
  let model = firstString([
    input.model, input.model_id, input.chat_model,
    nested.model, nested.chat_model,
  ])
  const effort = firstString([
    input.effort, input.reasoning_effort, input.chat_effort,
    nested.effort, nested.reasoning_effort, nested.chat_effort,
  ])
  let resolvedProvider = provider
  if (model && model.includes('/')) {
    const slash = model.indexOf('/')
    const embedded = model.slice(0, slash)
    if (resolvedProvider !== null && resolvedProvider !== embedded) {
      return { hasObservation: true, observed: null }
    }
    resolvedProvider = embedded
    model = model.slice(slash + 1)
  }
  const parsed = normalizedRoute({
    provider: resolvedProvider,
    model,
    effort,
  })
  return {
    hasObservation: true,
    observed: parsed && hasRouteField(parsed) ? completeRoute(parsed) : null,
  }
}

function mergeChatEntry(chats, chatRef, entry) {
  const entries = Object.entries({ ...chats, [chatRef]: entry })
    .filter(([key]) => CHAT_ID_RE.test(key))
    .sort(([, left], [, right]) =>
      String(right?.updatedAt ?? '').localeCompare(String(left?.updatedAt ?? '')))
    .slice(0, MAX_CHATS_PER_PROJECT)
  return Object.fromEntries(entries)
}

export function observeIdentityAtEntry({
  c,
  codexHome,
  projectRoot = null,
  projectKey,
  chatRef = null,
  observed = null,
  hasObservation = false,
  now = new Date().toISOString(),
  source = 'cli',
  consume = false,
} = {}) {
  const expected = expectedSupervisorRoute(c)
  const paths = codexHome && projectKey
    ? statePaths({ codexHome, projectKey, projectRoot })
    : null
  const loaded = paths
    ? readIdentityState(paths)
    : { state: emptyIdentityState(), available: false, persisted: false }
  const previous = chatRef && loaded.state.chats[chatRef]
    ? loaded.state.chats[chatRef] : null

  let chosen = null
  let observedKnown = false
  if (hasObservation) {
    observedKnown = true
    const base = normalizedRoute(observed)
    if (base) {
      chosen = {
        ...base,
        source: typeof source === 'string' ? source : null,
        at: now,
        scope: 'chat',
      }
    }
  } else if (previous && previous.observed) {
    try {
      const stored = normalizeIdentity(previous.observed)
      if (hasRouteField(stored)) {
        observedKnown = true
        chosen = stored
      }
    } catch {}
  }

  const configVersion = integrationConfigVersion(c)
  const securityState = integrationSecurityState(c, {
    codexHome,
    projectKey,
    chatRef: chatRef ?? null,
    now,
  })
  const input = {
    schemaVersion: UX_IDENTITY_SCHEMA_VERSION,
    expected,
    observed: chosen,
    chatRef: chatRef ?? null,
    configVersion,
    securityState,
    now,
  }
  let observation
  let warning
  try {
    observation = observeIdentity(input)
    warning = identityWarning(input)
  } catch {
    observation = {
      status: 'unknown',
      effective: {
        provider: null, model: null, effort: null,
        source: null, at: null, scope: null,
      },
      warningKey: null,
    }
    warning = null
  }
  const previousKey = previous && typeof previous.warningKey === 'string'
    ? previous.warningKey : null
  const decision = dedupeIdentityWarning(previousKey, observation)
  const emit = observedKnown ? decision.emit : false
  const recordEmission = observedKnown && (hasObservation || consume)
  const nextKey = recordEmission ? observation.warningKey : previousKey

  let persisted = false
  if (chatRef && paths && !paths.inside && loaded.available) {
    const observedToStore = hasObservation
      ? (chosen ? normalizeIdentity(chosen) : (previous?.observed ?? null))
      : (previous?.observed ?? null)
    const changed = !previous
      || nextKey !== previousKey
      || canonicalJson(observationSignature(observedToStore))
        !== canonicalJson(observationSignature(previous.observed ?? null))
    if (changed) {
      const entry = {
        observed: observedToStore,
        warningKey: nextKey,
        updatedAt: now,
      }
      persisted = writeIdentityState(paths, {
        schemaVersion: 1,
        chats: mergeChatEntry(loaded.state.chats, chatRef, entry),
      })
    }
  }

  return {
    status: observation.status,
    expected: expected
      ? { provider: expected.provider, model: expected.model, effort: expected.effort }
      : null,
    effective: observation.effective,
    warningKey: observation.warningKey,
    warning: warning
      ? { code: warning.code, key: warning.key, message: warning.message }
      : null,
    emit,
    observedKnown,
    chatRef: chatRef ?? null,
    configVersion,
    securityState,
    source: observation.effective.source,
    at: observation.effective.at,
    scope: observation.effective.scope,
    persisted,
  }
}

export function identityBlockedMessage(identity, policy) {
  if (!identity?.observedKnown || !policy || policy.allowed) return null
  if (policy.reason === 'IDENTITY_REQUIRED') {
    const missing = []
    if (!identity.effective.provider) missing.push('provider')
    if (!identity.effective.model) missing.push('modello')
    if (!identity.effective.effort) missing.push('effort')
    const detail = missing.length
      ? ` Dati mancanti: ${missing.join(', ')}.` : ''
    return `Identità della chat non verificata:${detail} Bloccate le deleghe che richiedono fiducia verificata.`
  }
  return 'Policy: il supervisore osservato non è autorizzato per questo progetto, ruolo o rischio.'
}

export function publicIdentity(identity, policy) {
  return {
    ...identity,
    policy: policy ?? null,
    blocked: Boolean(identity?.observedKnown && policy && !policy.allowed),
    blockedMessage: identityBlockedMessage(identity, policy),
  }
}

