import {inspectHookTrust,withHookTrust} from './hook-trust.mjs'
import {mergeRuntime, doctorReport, delegationReport} from './runtime.mjs'
import {estimateWork, diagnostics} from './guided.mjs'
// Smart Delegation CLI integration.
// Planning is read-only and deterministic. Reservations and outcomes are
// persisted only by explicit lifecycle commands under CODEX_HOME.

import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import {
  check,
  categories,
  isFollowChatSupervisor,
  requirements,
  smartRoutesAt,
  trustedForSensitive,
} from '../engine.mjs'
import {
  SMART_CATEGORIES,
  SMART_COVERAGE_STATUSES,
  SMART_ESTIMATE_PROVENANCE,
  SMART_OPERATIONS,
  SMART_OUTCOMES,
  SMART_REASONS,
  SMART_REQUESTED_ACTIONS,
  SMART_ROLES,
  SMART_VERIFICATION_STATUSES,
  isId,
  modelIdFromRoute,
  resolveSmartPaths,
  routeFromModelId,
  routesEqual,
  validateBudgetSnapshot,
  validateDecision,
  validateHostInput,
  validateReviewLink,
  validateRoute,
  validateSmartConfig,
  validateSmartInput,
} from './contracts.mjs'
import { decideSmart } from './decision.mjs'
import { authorizeReviewLink } from '../review/bridge.mjs'
import {
  readSmartState,
  reserveWorker,
  appendSmartEvent,
  reconcileSmartState,
  inspectSmartStorage,
} from './store.mjs'
import {
  smartActivationState,
  writeActivation,
  clearActivation,
} from './activation.mjs'
import {
  IDENTITY_FOLLOW_CHAT,
  UX_IDENTITY_STATUSES,
  identityFromRoute,
  observeIdentity,
} from '../ux/identity.mjs'
import { applyPolicyToSmartHost } from '../ux/policy-smart.mjs'
import { recordSmartAssistance } from '../ux/assistance-smart.mjs'
import { compactOutput, isCompactRequested, stripCompactFlag } from '../compact.mjs'

const ALGORITHM_VERSION = 'smart-delegation-v1'
const DEFAULT_TTL_MS = 12 * 60 * 60 * 1000
const REASON_SET = new Set(SMART_REASONS)

function checkCode(condition, code, message) {
  if (condition) return
  const error = new Error(message ?? code)
  error.code = code
  throw error
}

const help = [
  'cxo smart status',
  'cxo smart doctor [--runtime=- --trace=ID_TURNO] [--chat-provider=... --chat-model=... --chat-effort=... --available=JSON --can-delegate --parallel=N]',
  'cxo smart plan|record|start ... --guided [--paths=JSON | --files=N | --repetitive=N | --context=N] [--already=N] [--available=JSON] [--can-delegate --parallel=N]',
  'cxo smart plan ... [--trace=ID_TURNO] (storico locale se autorizzato)',
  'cxo smart spawned --request=ID --run=ID [--trace=ID_TURNO]',
  'cxo smart plan RUOLO COMPLESSITÀ RISCHIO INCERTEZZA [CATEGORIA] [--context=N] [--already=N] [--report=N] [--overhead=N] [--verify=N] [--independent] [--review-loop] [--isolatable=true|false] [--operation=...] [--requested=...]',
  'cxo smart plan --input=JSON [--host=JSON] [--available=JSON] [--budget=JSON] [--history=JSON]',
  'Input JSON accettati: SmartInput diretto oppure {input|inputs, host, routes, availableRoutes, budget, history}.',
  'cxo smart record|start [stessi input di plan] [--request=ID] [--decision=ID] [--run=UUID] [--unit=ID] [--wave=1] [--attempt=1]',
  'cxo smart reserve --request=ID --decision=ID [--unit=ID] [--run=ID] [--wave=1] [--reservation=ID]',
  'cxo smart link --request=ID --decision=ID --run=ID [--unit=ID] [--reservation=ID] [--review-link=JSON]',
  'cxo smart complete --request=ID --run=ID --outcome=verified [--model=ID --effort=EFFORT | --delivered=RouteJSON] [--report-tokens=N] [--evidence=0..5] [--external-tokens=N] [--reasons=a,b] [--coverage=none|partial|complete]',
  'cxo smart state|reconcile --request=ID',
  'cxo smart activate [session|auto] [--scope session|project|global] [--ttl-ms=N | --ttl-hours=N | --permanent]',
  'cxo smart off | clear-activation [--scope session|project|global]',
  'La CLI non lancia agenti. smart start prenota e usa il ciclo start solo per deleghe reali; la consegna richiede l’identità osservata del modello.',
]

const axes = [
  { name: 'Complessità', labels: ['trivial', 'simple', 'moderate', 'complex'] },
  { name: 'Rischio', labels: ['public', 'private', 'sensitive'] },
  { name: 'Incertezza', labels: ['low', 'medium', 'high'] },
]

const booleanOptions = new Set([
  'guided', 'review-loop', 'independent', 'no-isolate', 'no-delegate', 'no-independent-review',
  'readonly', 'sensitive', 'help',
  'can-delegate', 'can-read', 'can-write', 'can-isolate', 'can-review',
  'external-send', 'supervisor-approved', 'sensitive-trusted',
  'session-consent', 'automation-allowed', 'permanent',
])

const optionAliases = {
  json: 'input',
  file: 'input',
  'input-file': 'input',
  'request-group': 'request',
  'unit-id': 'unit',
  'requested-action': 'requested',
  'verify': 'verification',
  'verification-tokens': 'verification',
  'coordination': 'overhead',
  'coordination-tokens': 'overhead',
  'context-tokens': 'context',
  'already-in-chat': 'already',
  'report-tokens': 'report',
  'external-tokens': 'externalTokens',
  'evidence-count': 'evidence',
  'review-link': 'reviewLink',
  'decision-id': 'decision',
  'worker-model': 'model',
  'worker-effort': 'effort',
  'ttl-ms': 'ttlMs',
  'ttl-hours': 'ttlHours',
}

function hashText(value, length = 32) {
  return createHash('sha256').update(String(value)).digest('hex').slice(0, length)
}

export function smartProjectKey(projectRoot) {
  const absolute = resolve(projectRoot)
  const real = fs.existsSync(absolute) ? fs.realpathSync(absolute) : absolute
  return `project_${hashText(real, 32)}`
}

export function smartChatRef(threadId) {
  return threadId ? `chat_${hashText(threadId, 32)}` : null
}

export function smartSupervisorRef(c) {
  const supervisor = c.profiles[c.profile].supervisor
  return `supervisor_${hashText(`${supervisor.model}:${supervisor.effort}`, 24)}`
}

export function smartConfigVersion(c) {
  const supervisor = c.profiles[c.profile].supervisor
  const shape = {
    profile: c.profile,
    smartDelegation: c.smartDelegation,
    mode: c.mode,
    supervisor: { model: supervisor.model, effort: supervisor.effort },
  }
  return `cfg_${hashText(JSON.stringify(shape), 32)}`
}

function codexHomeOf(ctx) {
  if (ctx.codexHome) return ctx.codexHome
  if (ctx.paths?.global) return dirname(dirname(ctx.paths.global))
  return resolve(process.env.CODEX_HOME || join(ctx.cwd || process.cwd(), '.codex'))
}

function nowIso(now = Date.now()) {
  return new Date(now).toISOString()
}

function parseBoolean(value, label) {
  if (typeof value === 'boolean') return value
  if (value === true || value === 'true' || value === '1' || value === 'yes' || value === 'on') return true
  if (value === false || value === 'false' || value === '0' || value === 'no' || value === 'off') return false
  check(false, 'Valore booleano non valido per ' + label)
}

function parseNonNegativeInteger(value, label) {
  const text = String(value)
  check(/^\d+$/.test(text), `${label}: intero non negativo richiesto`)
  const number = Number(text)
  check(Number.isSafeInteger(number) && number >= 0, `${label}: intero non negativo richiesto`)
  return number
}

function parsePositiveInteger(value, label) {
  const number = parseNonNegativeInteger(value, label)
  check(number > 0, `${label}: intero positivo richiesto`)
  return number
}

function parseTokenRange(value, label) {
  if (typeof value === 'number') {
    check(Number.isSafeInteger(value) && value >= 0, `${label}: token non validi`)
    return { low: value, high: value }
  }
  const text = String(value)
  const parts = text.includes('..') ? text.split('..')
    : text.includes(':') ? text.split(':') : [text, text]
  check(parts.length === 2, `${label}: usare N oppure MIN..MAX`)
  const low = parseNonNegativeInteger(parts[0], label)
  const high = parseNonNegativeInteger(parts[1], label)
  check(low <= high, `${label}: intervallo invertito`)
  return { low, high }
}

function routeFromChatFlags(values) {
  const hasProvider = Object.hasOwn(values, 'chat-provider')
  const hasModel = Object.hasOwn(values, 'chat-model')
  const hasEffort = Object.hasOwn(values, 'chat-effort')
  if (!hasProvider && !hasModel && !hasEffort) return null
  check(hasModel && hasEffort, 'Indicare insieme --chat-model e --chat-effort')
  const rawModel = values['chat-model']
  check(typeof rawModel === 'string' && rawModel.length > 0, 'Modello chat non valido')
  const slash = rawModel.indexOf('/')
  if (slash !== -1) {
    const embeddedProvider = rawModel.slice(0, slash)
    check(!hasProvider || values['chat-provider'] === embeddedProvider,
      '--chat-provider non coincide con il provider nel modello')
    return routeFromModelId(rawModel, values['chat-effort'])
  }
  check(hasProvider, 'Indicare --chat-provider quando il modello chat non include il provider')
  return validateRoute({
    provider: values['chat-provider'],
    model: rawModel,
    effort: values['chat-effort'],
  })
}

function axisValue(value, index) {
  const axis = axes[index]
  const text = String(value).trim().toLowerCase()
  const named = axis.labels.indexOf(text)
  if (named >= 0) return named
  const number = Number(text)
  check(/^\d+$/.test(text) && Number.isInteger(number) && number >= 0 && number < axis.labels.length,
    `Valore non valido «${value}». ${axis.name} — ${axis.labels.map((label, i) => `${i}=${label}`).join(', ')}`)
  return number
}

function parseOptions(args) {
  const values = {}
  const positional = []
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (!arg.startsWith('-') || arg === '-') {
      positional.push(arg)
      continue
    }
    if (arg === '-h') {
      values.help = true
      continue
    }
    if (!arg.startsWith('--')) {
      check(false, 'Opzione sconosciuta: ' + arg)
    }
    const raw = arg.slice(2)
    const equal = raw.indexOf('=')
    let name = equal === -1 ? raw : raw.slice(0, equal)
    let value
    if (equal !== -1) value = raw.slice(equal + 1)
    else if (booleanOptions.has(name)) value = true
    else {
      const next = args[index + 1]
      check(next !== undefined && next !== '-' && !next.startsWith('--'),
        'Valore mancante per --' + name)
      value = next
      index++
    }
    name = optionAliases[name] ?? name
    check(!Object.hasOwn(values, name), 'Opzione duplicata: --' + name)
    values[name] = value
  }
  return { values, positional }
}

function readJsonSource(value, label, ctx) {
  if (value && typeof value === 'object') return value
  check(typeof value === 'string' && value.length > 0, `${label}: JSON richiesto`)
  let text = value.trim()
  if (text === '-') {
    text = fs.readFileSync(0, 'utf8')
  } else if (!text.startsWith('{') && !text.startsWith('[')) {
    const candidate = text.startsWith('@') ? text.slice(1) : text
    const file = resolve(ctx.cwd || process.cwd(), candidate)
    check(fs.existsSync(file) && fs.statSync(file).isFile(),
      `${label}: JSON non valido o file inesistente`)
    text = fs.readFileSync(file, 'utf8')
  }
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch (error) {
    check(false, `${label}: JSON non valido (${error.message})`)
  }
}

function plainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isSmartInputShape(value) {
  return plainObject(value)
    && ['role', 'complexity', 'risk', 'uncertainty', 'operation', 'requestedAction',
      'unitId', 'requestGroupId']
      .some(key => Object.hasOwn(value, key))
    && !Object.hasOwn(value, 'input')
    && !Object.hasOwn(value, 'inputs')
    && !Object.hasOwn(value, 'requests')
    && !Object.hasOwn(value, 'components')
}

function loadBundle(values, ctx) {
  const source = Object.hasOwn(values, 'input') ? values.input : undefined
  let bundle = {}
  if (source !== undefined) {
    const parsed = readJsonSource(source, '--input', ctx)
    if (isSmartInputShape(parsed)) bundle = { input: parsed }
    else check(plainObject(parsed), '--input deve contenere un oggetto JSON')
    if (!bundle.input) bundle = parsed
  }
  const allowed = new Set([
    'schemaVersion', 'input', 'inputs', 'requests', 'components',
    'host', 'routes', 'availableRoutes', 'budget', 'history', 'config',
  ])
  for (const key of Object.keys(bundle)) {
    check(allowed.has(key), 'Campo JSON sconosciuto: ' + key)
  }
  if (Object.hasOwn(bundle, 'schemaVersion')) {
    check(bundle.schemaVersion === 1, 'schemaVersion non supportata')
  }
  const multiKeys = ['inputs', 'requests', 'components']
    .filter(key => Object.hasOwn(bundle, key))
  check(multiKeys.length <= 1, 'Usare una sola lista tra inputs, requests e components')
  check(!(multiKeys.length && Object.hasOwn(bundle, 'input')),
    'Non combinare input e una lista multicomponente')
  const multi = multiKeys[0] ? bundle[multiKeys[0]] : null
  if (multi !== null) {
    check(Array.isArray(multi) && multi.length > 0, 'Lista multicomponente vuota o non valida')
  }
  return { bundle, multi }
}

function configuredChatRoute(c) {
  const profile = c.profiles[c.profile]
  const supervisor = profile.supervisor
  // `follow-chat` non cabla un modello: la rotta prevista è l'eventuale
  // consiglio `recommendedSupervisor`, trattato come un oggetto storico.
  const entry = isFollowChatSupervisor(supervisor) ? profile.recommendedSupervisor : supervisor
  if (!entry || typeof entry.model !== 'string'
      || typeof entry.effort !== 'string') {
    return null
  }
  return routeFromModelId(entry.model, entry.effort)
}

function normalizeHostRoute(item) {
  if (!plainObject(item)) check(false, 'Rotta di disponibilità non valida')
  if (Object.hasOwn(item, 'provider')) return item
  if (typeof item.modelId === 'string' && typeof item.effort === 'string') {
    return { ...routeFromModelId(item.modelId, item.effort), status: item.status ?? 'available' }
  }
  if (typeof item.provider === 'string' && typeof item.model === 'string' && typeof item.effort === 'string') {
    return {
      provider: item.provider,
      model: item.model,
      effort: item.effort,
      status: item.status ?? 'available',
    }
  }
  check(false, 'Rotta di disponibilità non valida')
}

function normalizeAvailability(value, label) {
  const parsed = typeof value === 'string' ? readJsonSource(value, label, { cwd: process.cwd() }) : value
  if (Array.isArray(parsed)) {
    return parsed.map(normalizeHostRoute)
  }
  check(plainObject(parsed), `${label}: mappa o lista di rotte richiesta`)
  if (Array.isArray(parsed.routes)) return parsed.routes.map(normalizeHostRoute)
  const routes = []
  for (const [modelId, efforts] of Object.entries(parsed)) {
    check(Array.isArray(efforts), `${label}: gli effort devono essere una lista per ${modelId}`)
    for (const effort of efforts) {
      routes.push({ ...routeFromModelId(modelId, effort), status: 'available' })
    }
  }
  return routes
}

function collectConfiguredRoutes(c, roles, risk = 0) {
  const result = []
  const seen = new Set()
  for (const role of roles) {
    for (let level = 0; level <= 7; level++) {
      let rows = []
      try {
        rows = smartRoutesAt(c, role, risk, level)
      } catch {
        rows = []
      }
      for (const route of rows) {
        const key = `${route.provider}/${route.model}/${route.effort}`
        if (seen.has(key)) continue
        seen.add(key)
        result.push({ ...route })
      }
    }
  }
  return result
}

export { smartActivationState }

function limitsFrom(c, values) {
  const parallel = c.profiles[c.profile].parallel
  const hostParallel = Object.hasOwn(values, 'parallel')
    ? parseNonNegativeInteger(values.parallel, '--parallel')
    : parallel
  check(hostParallel >= 1 && hostParallel <= 12, '--parallel deve essere tra 1 e 12')
  return {
    maxWorkersPerRequest: c.smartDelegation.maxWorkersPerRequest,
    maxDispatchWaves: c.smartDelegation.maxDispatchWaves,
    parallel,
    hostParallel,
  }
}

function buildPermissions(c, ctx, values, chatRef, now) {
  const supervisor = c.profiles[c.profile].supervisor.model
  const activation = smartActivationState({
    c,
    codexHome: codexHomeOf(ctx),
    projectKey: smartProjectKey(ctx.cwd || process.cwd()),
    chatRef,
    now,
  })
  const defaults = {
    externalSend: c.mode !== 'openai-only' && !c.openaiOnly
      && c.externalModels.length > 0 && !c.providerApprovalRequired,
    supervisorApproved: !c.supervisorApprovalRequired,
    sensitiveTrusted: trustedForSensitive(c, supervisor),
    sessionConsent: activation.active,
    automationAllowed: activation.active && activation.mode === 'auto',
  }
  if (Object.hasOwn(values, 'permissions')) {
    const permissions = readJsonSource(values.permissions, '--permissions', ctx)
    return permissions
  }
  for (const [flag, key] of [
    ['external-send', 'externalSend'],
    ['supervisor-approved', 'supervisorApproved'],
    ['sensitive-trusted', 'sensitiveTrusted'],
    ['session-consent', 'sessionConsent'],
    ['automation-allowed', 'automationAllowed'],
  ]) {
    if (Object.hasOwn(values, flag)) {
      defaults[key] = parseBoolean(values[flag], '--' + flag)
    }
  }
  return defaults
}

function buildCapabilities(c, values, ctx) {
  if (Object.hasOwn(values, 'capabilities')) {
    return readJsonSource(values.capabilities, '--capabilities', ctx)
  }
  const capabilities = {
    canDelegate: false,
    canRead: true,
    canWrite: false,
    canIsolate: false,
    canReview: false,
    parallel: Object.hasOwn(values, 'parallel')
      ? parseNonNegativeInteger(values.parallel, '--parallel') : 0,
  }
  for (const [flag, key] of [
    ['can-delegate', 'canDelegate'],
    ['can-read', 'canRead'],
    ['can-write', 'canWrite'],
    ['can-isolate', 'canIsolate'],
    ['can-review', 'canReview'],
  ]) {
    if (Object.hasOwn(values, flag)) {
      capabilities[key] = parseBoolean(values[flag], '--' + flag)
    }
  }
  return capabilities
}

function buildHost(c, ctx, values, bundle, inputs, now) {
  const explicitHostValue = Object.hasOwn(values, 'host') ? values.host : bundle.host
  if (explicitHostValue !== undefined) {
    const host = readJsonSource(explicitHostValue, '--host', ctx)
    validateHostInput(host)
    return { host, source: 'host', explicitDistributed: bundle.routes ?? bundle.availableRoutes }
  }
  const profile = c.profiles[c.profile]
  const followChat = isFollowChatSupervisor(profile.supervisor)
  const configuredRoute = configuredChatRoute(c)
  const chatRef = Object.hasOwn(values, 'chat-ref')
    ? values['chat-ref']
    : smartChatRef(ctx.threadId)
  if (chatRef !== null && chatRef !== undefined) {
    check(isId(chatRef), '--chat-ref deve essere un ID pseudonimo valido')
  }
  const permissions = buildPermissions(c, ctx, values, chatRef, now)
  const identityNow = nowIso(now)
  const rawObservedRoute = routeFromChatFlags(values)
  const forcedIdentity = Object.hasOwn(values, 'chat-identity')
    ? values['chat-identity'] : null
  if (forcedIdentity !== null) {
    check(UX_IDENTITY_STATUSES.includes(forcedIdentity), 'Identità chat non valida')
    if (forcedIdentity !== 'unknown') {
      check(rawObservedRoute !== null, 'Identità chat dichiarata senza rotta effettiva')
    }
  }
  const observation = observeIdentity({
    schemaVersion: 1,
    expected: followChat ? IDENTITY_FOLLOW_CHAT : identityFromRoute(configuredRoute),
    observed: rawObservedRoute !== null && forcedIdentity !== 'unknown'
      ? identityFromRoute(rawObservedRoute, {
          source: 'smart-cli',
          at: identityNow,
          scope: 'chat',
        })
      : null,
    chatRef: chatRef ?? null,
    configVersion: smartConfigVersion(c),
    securityState: `smart_${hashText(JSON.stringify(permissions), 32)}`,
    now: identityNow,
  })
  const identity = observation.status
  if (forcedIdentity !== null) {
    check(identity === forcedIdentity, 'Identità chat non valida')
  }
  const observedRoute = identity === 'unknown' ? null : { ...rawObservedRoute }
  // Con `follow-chat` la rotta osservata è anche quella prevista: il contratto
  // host richiede route === configuredRoute quando l'identità è osservata.
  const hostConfiguredRoute = followChat && observedRoute ? observedRoute : configuredRoute
  check(hostConfiguredRoute !== null,
    'follow-chat senza recommendedSupervisor: indicare --chat-provider, --chat-model e '
    + '--chat-effort osservati oppure un recommendedSupervisor nel profilo')

  const distributed = Object.hasOwn(values, 'available') ? values.available
    : bundle.routes ?? bundle.availableRoutes
  let routes
  if (distributed !== undefined) {
    const parsed = typeof distributed === 'string'
      ? readJsonSource(distributed, '--available', ctx) : distributed
    if (Array.isArray(parsed) && parsed.length > 0
        && parsed.every(item => plainObject(item)
          && Object.hasOwn(item, 'provider') && typeof item.provider === 'string'
          && typeof item.model === 'string' && typeof item.effort === 'string'
          && !Object.hasOwn(item, 'status')
          && Object.keys(item).length === 3)) {
      routes = parsed.map(route => ({ ...validateRoute(route), status: 'available' }))
    } else {
      routes = normalizeAvailability(parsed, '--available')
    }
  } else {
    const configured = collectConfiguredRoutes(
      c,
      [...new Set(inputs.map(input => input.role))],
      Math.max(...inputs.map(input => input.risk)),
    )
    routes = configured.map(route => ({ ...route, status: 'unknown' }))
  }
  const host = {
    schemaVersion: 1,
    chat: {
      identity,
      idKnown: Boolean(chatRef),
      chatRef: chatRef ?? null,
      route: observedRoute,
      configuredRoute: hostConfiguredRoute,
    },
    routes,
    capabilities: buildCapabilities(c, values, ctx),
    permissions,
  }
  validateHostInput(host)
  return { host, source: distributed !== undefined ? 'availability' : 'defaults' }
}

function applyConfigPolicy(c, host, options) {
  return applyPolicyToSmartHost(c, host, options)
}

function normalizeEstimates(values) {
  const estimates = {}
  if (Object.hasOwn(values, 'context')) {
    estimates.newContextTokens = parseTokenRange(values.context, '--context')
  }
  for (const [flag, key] of [
    ['already', 'alreadyInChatTokens'],
    ['overhead', 'coordinationTokens'],
    ['report', 'reportTokens'],
    ['verification', 'verificationTokens'],
    ['repetitive', 'repetitiveOperations'],
    ['files', 'fileCount'],
  ]) {
    if (Object.hasOwn(values, flag)) {
      estimates[key] = parseNonNegativeInteger(values[flag], '--' + flag)
    }
  }
  if (estimates.newContextTokens && !(values.guided !== undefined && parseBoolean(values.guided,'--guided'))) {
    if (!Object.hasOwn(estimates, 'coordinationTokens')) estimates.coordinationTokens = 0
    if (!Object.hasOwn(estimates, 'reportTokens')) estimates.reportTokens = 0
    if (!Object.hasOwn(estimates, 'verificationTokens')) estimates.verificationTokens = 0
  }
  return estimates
}

function defaultOperation(role) {
  return { explore: 'inspect', develop: 'modify', debug: 'modify', test: 'test',
    review: 'review', docs: 'modify' }[role] ?? 'inspect'
}

function parseInputFromFlags(values, positional, bundleInput, ctx) {
  if (bundleInput) {
    const input = structuredClone(bundleInput)
    if (Object.hasOwn(values, 'unit')) input.unitId = values.unit
    if (Object.hasOwn(values, 'request')) input.requestGroupId = values.request
    if (Object.hasOwn(values, 'independent')) input.independent = parseBoolean(values.independent, '--independent')
    if (Object.hasOwn(values, 'isolatable')) input.isolatable = parseBoolean(values.isolatable, '--isolatable')
    if (Object.hasOwn(values, 'operation')) input.operation = values.operation
    if (Object.hasOwn(values, 'requested')) input.requestedAction = values.requested
    if (Object.hasOwn(values, 'category')) input.category = values.category
    if (Object.hasOwn(values, 'context')) {
      input.estimates ??= {}
      input.estimates.newContextTokens = parseTokenRange(values.context, '--context')
    }
    for (const [flag, key] of [
      ['already', 'alreadyInChatTokens'],
      ['overhead', 'coordinationTokens'],
      ['report', 'reportTokens'],
      ['verification', 'verificationTokens'],
      ['repetitive', 'repetitiveOperations'],
      ['files', 'fileCount'],
    ]) {
      if (Object.hasOwn(values, flag)) {
        input.estimates ??= {}
        input.estimates[key] = parseNonNegativeInteger(values[flag], '--' + flag)
      }
    }
    if (Object.hasOwn(values, 'no-delegate')) input.permissions.delegation = false
    if (Object.hasOwn(values, 'readonly')) input.permissions.write = false
    if (Object.hasOwn(values, 'no-independent-review')) input.permissions.independentReview = false
    if (Object.hasOwn(values, 'external-send')) {
      input.permissions.externalSend = parseBoolean(values['external-send'], '--external-send')
    }
    const observedChat = routeFromChatFlags(values)
    if (observedChat) input.chat = observedChat
    return input
  }

  check(positional.length <= 5
    && (positional.length >= 4
      || (Object.hasOwn(values, 'role') && Object.hasOwn(values, 'complexity')
        && Object.hasOwn(values, 'risk') && Object.hasOwn(values, 'uncertainty'))),
    'Indicare ruolo, complessità, rischio e incertezza')
  const role = values.role ?? positional[0]
  const complexity = values.complexity !== undefined
    ? axisValue(values.complexity, 0) : axisValue(positional[1], 0)
  const risk = values.risk !== undefined
    ? axisValue(values.risk, 1) : axisValue(positional[2], 1)
  const uncertainty = values.uncertainty !== undefined
    ? axisValue(values.uncertainty, 2) : axisValue(positional[3], 2)
  let category = values.category ?? positional[4] ?? 'general'
  check(SMART_ROLES.includes(role), 'Ruolo Smart non valido. Usare ' + SMART_ROLES.join(', '))
  check(SMART_CATEGORIES.includes(category),
    'Categoria non valida. Usare ' + categories.join(', '))
  const operation = values.operation ?? defaultOperation(role)
  const requestedAction = values.requested ?? 'auto'
  check(SMART_OPERATIONS.includes(operation), 'Operazione Smart non valida')
  check(SMART_REQUESTED_ACTIONS.includes(requestedAction), 'Azione richiesta non valida')
  const input = {
    schemaVersion: 1,
    unitId: values.unit ?? 'unit_plan',
    // Il trace resta stabile tra plan, record, start e i tentativi dello stesso turno.
    requestGroupId: values.request ?? defaultRequestId(ctx.threadId, values.trace),
    role,
    category,
    complexity,
    risk: Object.hasOwn(values, 'sensitive') && parseBoolean(values.sensitive, '--sensitive') ? 2 : risk,
    uncertainty,
    independent: Object.hasOwn(values, 'independent')
      ? parseBoolean(values.independent, '--independent') : false,
    operation,
    requestedAction,
    isolatable: Object.hasOwn(values, 'isolatable')
      ? parseBoolean(values.isolatable, '--isolatable')
      : !Object.hasOwn(values, 'no-isolate'),
    permissions: {
      delegation: !Object.hasOwn(values, 'no-delegate'),
      write: !Object.hasOwn(values, 'readonly'),
      externalSend: Object.hasOwn(values, 'external-send')
        ? parseBoolean(values['external-send'], '--external-send') : true,
      independentReview: !Object.hasOwn(values, 'no-independent-review'),
    },
    chat: null,
  }
  const estimates = normalizeEstimates(values)
  if (Object.keys(estimates).length) input.estimates = estimates
  return input
}

function normalizeInfoValue(value, label, ctx) {
  if (value === undefined || value === null) return undefined
  return typeof value === 'string' ? readJsonSource(value, label, ctx) : value
}

// Il ruolo review non implica una campagna. Il collegamento esplicito ha precedenza.
function reviewWorkflow(values) {
  return values.reviewLink !== undefined || parseBoolean(values['review-loop'] ?? false,'--review-loop')
    ? 'review-loop' : 'standalone'
}

function evaluatePlan({ c, ctx, values, positional, bundle, multi, now, configOverride }) {
  const sources = values.runtime!==undefined ? applyRuntime(values,ctx) : {}
  const rawInputs = multi ?? [bundle.input ?? null]
  const inputs = rawInputs.map(item => {
    if (item !== null && multi !== null) return structuredClone(item)
    // --unit seleziona un figlio dello split senza rinominare la richiesta padre.
    const flags = {...values}
    if (values.plan && values.unit) {
      const supplied = readJsonSource(values.plan,'--plan',ctx)
      if (supplied.action==='split') {
        delete flags.unit
        if (!bundle.input) flags.unit=values.unit.replace(/_(collect|verify)$/,'')
      }
    }
    return parseInputFromFlags(flags, positional, bundle.input, ctx)
  })
  const guided = values.guided !== undefined && parseBoolean(values.guided,'--guided')
  check(values.paths === undefined || guided,'--paths richiede --guided')
  check(!guided || multi === null,'Usare --guided per una singola unità alla volta')
  const estimateSource = guided ? estimateWork(inputs[0],values,ctx.root || ctx.cwd || process.cwd(),
    configOverride ?? bundle.config ?? c.smartDelegation) : null
  inputs.forEach(validateSmartInput)
  check(inputs.every(input => SMART_ROLES.includes(input.role)), 'Ruolo Smart non valido')

  const built = buildHost(c, ctx, values, bundle, inputs, now)
  const baseHost = applyConfigPolicy(c, built.host)
  validateHostInput(baseHost)
  let explicitRoutesValue = Object.hasOwn(values, 'routes') ? values.routes
    : Object.hasOwn(values, 'available') ? undefined
      : bundle.routes ?? bundle.availableRoutes
  if (explicitRoutesValue !== undefined
      && !(Array.isArray(explicitRoutesValue) || typeof explicitRoutesValue === 'string')) {
    explicitRoutesValue = bundle.availableRoutes
  }
  let explicitRoutes
  if (explicitRoutesValue !== undefined) {
    const parsed = typeof explicitRoutesValue === 'string'
      ? readJsonSource(explicitRoutesValue, '--routes', ctx) : explicitRoutesValue
    check(Array.isArray(parsed), 'routes deve essere una lista di Route')
    explicitRoutes = parsed.map(route => {
      if (plainObject(route) && Object.hasOwn(route, 'status')) {
        return validateRoute({
          provider: route.provider,
          model: route.model,
          effort: route.effort,
        })
      }
      return validateRoute(route)
    })
  }
  const config = configOverride
    ? validateSmartConfig(configOverride)
    : bundle.config
      ? validateSmartConfig(bundle.config)
      : c.smartDelegation
  const budgetValue = Object.hasOwn(values, 'budget') ? values.budget : bundle.budget
  const budget = budgetValue === undefined ? undefined
    : validateBudgetSnapshot(normalizeInfoValue(budgetValue, '--budget', ctx))
  const historyValue = Object.hasOwn(values, 'history') ? values.history : bundle.history
  const history = historyValue === undefined ? ctx.history
    : normalizeInfoValue(historyValue, '--history', ctx)

  const nativePlans = new Map()
  let diagnostic
  const decisions = inputs.map(input => {
    const host = {
      ...baseHost,
      chat: { ...baseHost.chat },
      routes: baseHost.routes.map(route => ({ ...route })),
      capabilities: { ...baseHost.capabilities },
      permissions: { ...baseHost.permissions },
    }
    if (input.chat) {
      check(host.chat.route === null || routesEqual(host.chat.route, input.chat),
        'Identità chat incoerente con la rotta dell’input')
      const identityNow = nowIso(now)
      const followChat = isFollowChatSupervisor(c.profiles[c.profile].supervisor)
      const observation = observeIdentity({
        schemaVersion: 1,
        expected: followChat ? IDENTITY_FOLLOW_CHAT : identityFromRoute(host.chat.configuredRoute),
        observed: identityFromRoute(input.chat, {
          source: 'smart-input',
          at: identityNow,
          scope: 'chat',
        }),
        chatRef: host.chat.chatRef,
        configVersion: smartConfigVersion(c),
        securityState: `smart_${hashText(JSON.stringify(host.permissions), 32)}`,
        now: identityNow,
      })
      host.chat.route = observation.status === 'unknown' ? null : { ...input.chat }
      host.chat.identity = observation.status
      if (followChat && host.chat.route !== null) {
        host.chat.configuredRoute = { ...input.chat }
      }
      validateHostInput(host)
    }
    // La CLI usa lo stesso piano di start, anche per ciascun worker di uno split.
    // La disponibilità può escludere la prima rotta, mai promuovere un ripiego.
    const resolveWorker = task => {
      let native
      try { native = ctx.nativePlan(task) }
      catch { return {routes:[]} }
      nativePlans.set(task.unitId,native)
      const level = native.feedback?.level ?? native.initialLevel ?? Math.min(native.score,5)
      const first = native.routes[0]
      const route = routeFromModelId(first.model,first.effort)
      const available = host.routes.some(r=>r.status==='available' && routesEqual(r,route))
      const allowed = !explicitRoutes || explicitRoutes.some(r=>routesEqual(r,route))
      return {level,routes:available && allowed ? [route] : []}
    }
    const {level,routes} = resolveWorker(input)
    const decision = decideSmart(input, { config, host, routes, history, budget,
      nativeLevel:level, resolveWorker })
    if (guided) {
      const flags = built.source==='host' ? {...values,host:true} : values
      diagnostic = {...diagnostics(input,host,estimateSource,decision,routes),
        ...delegationReport(host,flags,sources,collectConfiguredRoutes(c,[input.role],input.risk))}
      if (input.role==='review') diagnostic.reviewWorkflow=reviewWorkflow(values)
      diagnostic.capabilities={...host.capabilities,parallel:diagnostic.delegation.parallel}
    }
    return validateDecision(decision)
  })
  return {
    diagnostic, inputs, nativePlans,
    host: baseHost,
    config,
    budget,
    history,
    decision: decisions[0],
    decisions,
    multi: multi !== null,
    hostSource: built.source,
  }
}

function inputEstimates(input) {
  const estimates = input.estimates ?? {}
  return {
    newContextTokens: estimates.newContextTokens ?? null,
    alreadyInChatTokens: estimates.alreadyInChatTokens ?? null,
    coordinationTokens: estimates.coordinationTokens ?? null,
    reportTokens: estimates.reportTokens ?? null,
    verificationTokens: estimates.verificationTokens ?? null,
    repetitiveOperations: estimates.repetitiveOperations ?? null,
    fileCount: estimates.fileCount ?? null,
  }
}

function estimateCoverage(estimates) {
  const keys = ['newContextTokens', 'alreadyInChatTokens', 'coordinationTokens',
    'reportTokens', 'verificationTokens', 'repetitiveOperations', 'fileCount']
  const present = keys.filter(key => estimates[key] !== null).length
  if (present === keys.length) return 'complete'
  return present > 0 ? 'partial' : 'none'
}

function defaultRequestId(threadId, trace) {
  if (!threadId && !trace) return 'request_plan'
  return 'req_' + hashText(JSON.stringify([smartChatRef(threadId), trace ?? 'manual']), 32)
}

function defaultDecisionId(input, decision) {
  const shape = {
    requestGroupId: input.requestGroupId,
    unitId: input.unitId,
    role: input.role,
    category: input.category,
    complexity: input.complexity,
    risk: input.risk,
    uncertainty: input.uncertainty,
    independent: input.independent,
    action: decision.action,
  }
  return `decision_${hashText(JSON.stringify(shape), 24)}`
}

function stableUuid(seed) {
  const hex = createHash('sha256').update(String(seed)).digest('hex')
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    `a${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-')
}

function normalizedCoverage(value, fallback) {
  if (value === undefined) return fallback
  check(SMART_COVERAGE_STATUSES.includes(value), 'Copertura non valida')
  return value
}

function normalizedProvenance(value, estimates) {
  if (value === undefined) return Object.values(estimates).some(item => item !== null)
    ? 'input_inventory' : 'none'
  check(SMART_ESTIMATE_PROVENANCE.includes(value), 'Provenienza stime non valida')
  return value
}

function buildDecidedEvent({ input, decision, requestGroupId, decisionId, c, now, values }) {
  const estimates = inputEstimates(input)
  const coverage = normalizedCoverage(
    values.coverage ?? input.coverage,
    estimateCoverage(estimates),
  )
  const provenance = normalizedProvenance(
    values.provenance ?? input.estimateProvenance,
    estimates,
  )
  return {
    schemaVersion: 1,
    eventId: `${decisionId}-E1`,
    type: 'decided',
    requestGroupId,
    decisionId,
    revision: 1,
    at: nowIso(now),
    supervisorRef: smartSupervisorRef(c),
    algorithmVersion: ALGORITHM_VERSION,
    configVersion: smartConfigVersion(c),
    runRef: null,
    decision: structuredClone(decision),
    role: input.role,
    category: input.category,
    complexity: input.complexity,
    risk: input.risk,
    uncertainty: input.uncertainty,
    independent: input.independent,
    verification: 'not_verified',
    estimates,
    estimateProvenance: provenance,
    coverage,
  }
}

function sameJson(left, right) {
  return isDeepStrictEqual(left, right)
}

function plannedDecision(evaluated, value, ctx) {
  if (value === undefined) return evaluated.decision
  const {diagnostics: ignored, ...plan} = readJsonSource(value, '--plan', ctx)
  const supplied = validateDecision(plan)
  checkCode(sameJson(supplied, evaluated.decision), 'DECISION_PLAN_MISMATCH',
    'Il piano indicato non coincide con la decisione ricalcolata')
  return evaluated.decision
}

function projectStateContext(ctx) {
  const root = ctx.root || ctx.cwd || process.cwd()
  const fallbackRoot = ctx.dir ? join(ctx.dir, 'smart') : join(root, '.orchestrator', 'runs', 'smart')
  return {
    codexHome: codexHomeOf(ctx),
    projectKey: smartProjectKey(root),
    fallbackRoot,
  }
}

function recordDecision({ event, ctx, now }) {
  const storeCtx = projectStateContext(ctx)
  const state = readSmartState({
    ...storeCtx,
    requestGroupId: event.requestGroupId,
  })
  const existing = state.events.find(item => item.eventId === event.eventId)
  if (existing) {
    check(existing.type === 'decided' && sameJson(existing.decision, event.decision),
      'DECISION_CONFLICT',
      'Decisione già registrata con contenuto differente')
    return {
      replayed: true,
      event: existing,
      events: state.events,
      revision: state.revision,
      budget: state.budget,
    }
  }
  const group = state.events.filter(item => item.decisionId === event.decisionId)
  check(group.length === 0, 'INVALID_EVENT_ORDER',
    'La decisione esiste già con un’altra revisione')
  const result = appendSmartEvent({
    ...storeCtx,
    requestGroupId: event.requestGroupId,
    event,
  })
  return { ...result, event }
}

function limitsForStore(c, values) {
  const limits = limitsFrom(c, values)
  return {
    maxWorkersPerRequest: Math.min(limits.maxWorkersPerRequest, 8),
    maxDispatchWaves: Math.min(limits.maxDispatchWaves, 3),
    parallel: Math.min(limits.parallel, 12),
    hostParallel: Math.min(limits.hostParallel, 12),
  }
}

function chooseUnit(decision, unitId, role) {
  if (decision.action === 'delegate') {
    return {
      unitId: unitId || 'unit_delegate',
      role,
      route: { ...decision.route },
      reportTokenLimit: decision.reportTokenLimit,
      estimatedNetContextTokens: decision.estimatedNetContextTokens,
    }
  }
  check(decision.action === 'split', 'La decisione non contiene unità delegabili')
  const workers = decision.units.filter(unit =>
    unit.kind === 'worker' && unit.action === 'delegate')
  check(workers.length > 0, 'Nessuna unità delegabile nella decisione')
  if (unitId) {
    const selected = workers.find(unit => unit.unitId === unitId)
    check(selected, 'Unità Smart non trovata nella decisione')
    return {
      unitId: selected.unitId,
      role: selected.role,
      route: { ...selected.route },
      reportTokenLimit: selected.reportTokenLimit,
      estimatedNetContextTokens: selected.estimatedNetContextTokens,
      unit: selected,
    }
  }
  const selected = workers[0]
  return {
    unitId: selected.unitId,
    role: selected.role,
    route: { ...selected.route },
    reportTokenLimit: selected.reportTokenLimit,
    estimatedNetContextTokens: selected.estimatedNetContextTokens,
    unit: selected,
  }
}

function reservationFrom(choice, { decisionId, requestGroupId, runRef, reservationId, wave, unitId }) {
  return {
    schemaVersion: 1,
    reservationId,
    decisionId,
    requestGroupId,
    unitId: unitId ?? choice.unitId,
    runRef,
    wave,
    route: { ...choice.route },
    reportTokenLimit: choice.reportTokenLimit,
  }
}

function readReservationsReadOnly(ctx, requestGroupId) {
  const storeCtx = projectStateContext(ctx)
  const paths = resolveSmartPaths(storeCtx.codexHome, {
    projectKey: storeCtx.projectKey,
    requestGroupId,
  })
  const candidates = [
    paths.requestStateFile,
    join(storeCtx.fallbackRoot, 'state', storeCtx.projectKey, `${requestGroupId}.json`),
  ]
  for (const file of candidates) {
    try {
      if (!fs.existsSync(file)) continue
      const state = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (Array.isArray(state.reservations)) return state.reservations
    } catch {
      // Prova il prossimo archivio disponibile.
    }
  }
  return []
}

function chooseReviewLink(value, ctx, decisionId, runRef) {
  if (value === undefined) return undefined
  const link = readJsonSource(value, '--reviewLink', ctx)
  validateReviewLink(link)
  check(link.decisionId === decisionId, 'reviewLink appartiene a un’altra decisione')
  check(link.authorRunRef !== runRef,
    'reviewLink non coerente con il run collegato')
  if (link.reviewerRunRef !== null) {
    check(link.reviewerRunRef === runRef, 'reviewLink riferito a un altro revisore')
  }
  return link
}

function authorizeSmartReviewLink(link, { runRef, role, route, independent }) {
  if (!link) return null
  check(role === 'review', 'INVALID_REVIEW_LINK_TARGET')
  check(link.state === 'requested', 'REVIEW_TERMINAL')
  return authorizeReviewLink(link, {
    run: { runId: runRef, phase: 'review' },
    route,
    settings: {
      independentReviewer: Boolean(independent || link.independent),
      freshReviewerContext: Boolean(independent || link.independent),
    },
    smartRunRef: runRef,
  })
}

async function recordCommand(rest, ctx) {
  const { values, positional } = parseOptions(rest)
  const { bundle, multi } = loadBundle(values, ctx)
  check(multi === null, 'smart record accetta una decisione per richiesta')
  const now = Date.now()
  const evaluated = evaluatePlan({ c: ctx.c, ctx, values, positional, bundle, multi: null, now })
  let decision = evaluated.decision
  let input = evaluated.inputs[0]
  decision = plannedDecision(evaluated, values.plan, ctx)
  const requestGroupId = values.request ?? input.requestGroupId
  const decisionId = values.decision ?? defaultDecisionId(input, decision)
  check(isId(requestGroupId), 'ID richiesta non valido')
  check(isId(decisionId), 'ID decisione non valido')
  const event = buildDecidedEvent({
    input,
    decision,
    requestGroupId,
    decisionId,
    c: ctx.c,
    now,
    values,
  })
  const stored = recordDecision({ event, ctx, now })
  return {
    decision,
    event: stored.event,
    replayed: stored.replayed,
    revision: stored.revision,
    budget: stored.budget,
  }
}

async function startCommand(rest, ctx) {
  const { values, positional } = parseOptions(rest)
  const { bundle, multi } = loadBundle(values, ctx)
  check(multi === null, 'smart start accetta una sola unità per volta')
  const now = Date.now()
  const evaluated = evaluatePlan({ c: ctx.c, ctx, values, positional, bundle, multi: null, now })
  const input = evaluated.inputs[0]
  const decision = plannedDecision(evaluated, values.plan, ctx)
  const requestGroupId = values.request ?? input.requestGroupId
  const decisionId = values.decision ?? defaultDecisionId(input, decision)
  check(isId(requestGroupId), 'ID richiesta non valido')
  check(isId(decisionId), 'ID decisione non valido')
  const event = buildDecidedEvent({
    input,
    decision,
    requestGroupId,
    decisionId,
    c: ctx.c,
    now,
    values,
  })
  const decided = recordDecision({ event, ctx, now })

  if (decision.action === 'direct' || decision.action === 'blocked') {
    return {
      decision,
      started: false,
      reason: decision.action === 'direct' ? 'direct' : 'blocked',
      event: decided.event,
      replayed: decided.replayed,
      revision: decided.revision,
      budget: decided.budget,
    }
  }

  const choice = chooseUnit(
    decision,
    decision.action === 'split' ? values.unit : (values.unit ?? input.unitId),
    input.role,
  )
  const seed = `${requestGroupId}:${decisionId}:${choice.unitId}`
  const runRef = values.run ?? stableUuid(seed)
  check(isId(runRef), 'ID run non valido')
  const workflow = choice.role==='review' ? reviewWorkflow(values) : null
  const reviewLink = authorizeSmartReviewLink(
    chooseReviewLink(values.reviewLink, ctx, decisionId, runRef),
    { runRef, role: choice.role, route: choice.route, independent: input.independent },
  )
  const reservationId = values.reservation ?? `reservation_${runRef}`
  check(isId(reservationId), 'ID prenotazione non valido')
  const wave = Object.hasOwn(values, 'wave') ? parsePositiveInteger(values.wave, '--wave') : 1
  const attempt = Object.hasOwn(values, 'attempt')
    ? parsePositiveInteger(values.attempt, '--attempt') : 1
  const reservation = reservationFrom(choice, {
    decisionId,
    requestGroupId,
    runRef,
    reservationId,
    wave,
    unitId: choice.unitId,
  })
  const storeCtx = projectStateContext(ctx)
  const reserved = reserveWorker({
    ...storeCtx,
    reservation,
    limits: limitsForStore(ctx.c, values),
  })
  if (typeof ctx.startDelegated !== 'function') {
    check(false, 'START_UNAVAILABLE',
      'smart start richiede il ciclo start della CLI')
  }
  let engineRun
  try {
    engineRun = await ctx.startDelegated({
      standaloneReview: workflow === 'standalone',
      runRef,
      nativePlan: evaluated.nativePlans.get(choice.unit?.unitId ?? input.unitId),
      reportTokenLimit: choice.reportTokenLimit,
      requestGroupId,
      decisionId,
      unitId: choice.unitId,
      reservationId,
      attempt,
      wave,
      replayed: reserved.replayed,
    })
  } catch (error) {
    throw Object.assign(error, {
      reservation,
      budget: reserved.budget,
      note: 'Prenotazione persistita; nessun avvio è stato collegato.',
    })
  }

  const stateAfterStart = readSmartState({
    ...storeCtx,
    requestGroupId,
  })
  let linked = stateAfterStart.events.find(item =>
    item.type === 'worker_linked' && item.runRef === runRef)
  let linkedReplayed = Boolean(linked)
  let linkedResult
  if (!linked) {
    const root = stateAfterStart.events.find(item =>
      item.type === 'decided' && item.decisionId === decisionId)
    const group = stateAfterStart.events.filter(item => item.decisionId === decisionId)
    const revision = group.length ? group.at(-1).revision + 1 : 2
    const linkEvent = {
      schemaVersion: 1,
      eventId: `${decisionId}-E${revision}`,
      type: 'worker_linked',
      requestGroupId,
      decisionId,
      revision,
      at: nowIso(Date.now()),
      supervisorRef: root?.supervisorRef ?? smartSupervisorRef(ctx.c),
      algorithmVersion: root?.algorithmVersion ?? ALGORITHM_VERSION,
      configVersion: root?.configVersion ?? smartConfigVersion(ctx.c),
      runRef,
      unitId: choice.unitId,
      attempt,
      reservationId,
      role: choice.role,
      route: { ...choice.route },
      estimatedNetContextTokens: choice.estimatedNetContextTokens,
      reportTokenLimit: choice.reportTokenLimit,
    }
    if (reviewLink) linkEvent.reviewLink = reviewLink
    linkedResult = appendSmartEvent({
      ...storeCtx,
      requestGroupId,
      event: linkEvent,
    })
    linked = linkEvent
  } else {
    linkedResult = null
  }
  return {
    decision,
    started: true,
    ...(reserved.storageMode ? { storageMode: reserved.storageMode } : {}),
    ...(workflow ? {reviewWorkflow:workflow,
      nextAction:linkedReplayed || engineRun.replayed ? 'replay'
        : workflow==='review-loop' ? 'worker_reserved' : 'spawn_agent'} : {}),
    run: engineRun,
    runRef,
    reservation: reserved.reservation,
    event: linked,
    replayed: {
      decided: decided.replayed,
      reservation: reserved.replayed,
      run: Boolean(engineRun?.replayed),
      linked: linkedReplayed,
    },
    revision: linkedResult?.revision ?? stateAfterStart.revision,
    budget: linkedResult?.budget ?? stateAfterStart.budget,
  }
}

function decisionRoot(events, decisionId) {
  const root = events.find(event =>
    event.type === 'decided' && event.decisionId === decisionId)
  checkCode(root, 'DECISION_MISSING', 'Decisione Smart non trovata')
  return root
}

async function reserveCommand(rest, ctx) {
  const { values, positional } = parseOptions(rest)
  check(positional.length === 0, 'smart reserve non accetta argomenti posizionali')
  check(values.request && values.decision, 'Usare --request=ID --decision=ID')
  check(isId(values.request) && isId(values.decision), 'ID Smart non valido')
  const storeCtx = projectStateContext(ctx)
  const state = readSmartState({ ...storeCtx, requestGroupId: values.request })
  const rootEvent = decisionRoot(state.events, values.decision)
  check(rootEvent.decision.action === 'delegate' || rootEvent.decision.action === 'split',
    'TERMINAL_DECISION', 'Non è possibile prenotare una decisione terminale')
  const decision = { ...rootEvent.decision, decisionId: values.decision, requestGroupId: values.request }
  const choice = chooseUnit(decision, values.unit, rootEvent.role)
  const runRef = values.run ?? stableUuid(`${values.request}:${values.decision}:${choice.unitId}:1`)
  check(isId(runRef), 'ID run non valido')
  const reservationId = values.reservation ?? `reservation_${runRef}`
  check(isId(reservationId), 'ID prenotazione non valido')
  const wave = Object.hasOwn(values, 'wave') ? parsePositiveInteger(values.wave, '--wave') : 1
  const reservation = reservationFrom(choice, {
    decisionId: values.decision,
    requestGroupId: values.request,
    runRef,
    reservationId,
    wave,
    unitId: choice.unitId,
  })
  const reserved = reserveWorker({
    ...storeCtx,
    reservation,
    limits: limitsForStore(ctx.c, values),
  })
  return {
    replayed: reserved.replayed,
    reservation: reserved.reservation,
    budget: reserved.budget,
  }
}

async function linkCommand(rest, ctx) {
  const { values, positional } = parseOptions(rest)
  check(positional.length === 0, 'smart link non accetta argomenti posizionali')
  check(values.request && values.decision && values.run,
    'Usare --request=ID --decision=ID --run=ID')
  check(isId(values.request) && isId(values.decision) && isId(values.run),
    'ID Smart non valido')
  const storeCtx = projectStateContext(ctx)
  const state = readSmartState({ ...storeCtx, requestGroupId: values.request })
  const rootEvent = decisionRoot(state.events, values.decision)
  const existing = state.events.find(event =>
    event.type === 'worker_linked' && event.runRef === values.run)
  if (existing) return { replayed: true, event: existing, budget: state.budget }
  const reservations = readReservationsReadOnly(ctx, values.request)
  const reservation = reservations.find(item => item.runRef === values.run)
  check(reservation && reservation.decisionId === values.decision,
    'RESERVATION_MISSING', 'Prenotazione Smart non trovata per il run')
  const choice = chooseUnit(
    { ...rootEvent.decision, decisionId: values.decision, requestGroupId: values.request },
    values.unit ?? reservation.unitId,
    rootEvent.role,
  )
  check(routesEqual(choice.route, reservation.route),
    'RESERVATION_CONFLICT', 'Rotta non coerente con la prenotazione')
  const linkedEvents = state.events.filter(event =>
    event.type === 'worker_linked' && event.decisionId === values.decision
    && event.unitId === reservation.unitId)
  const attempt = Object.hasOwn(values, 'attempt')
    ? parsePositiveInteger(values.attempt, '--attempt')
    : linkedEvents.length + 1
  const group = state.events.filter(event => event.decisionId === values.decision)
  const revision = group.length ? group.at(-1).revision + 1 : 2
  const event = {
    schemaVersion: 1,
    eventId: `${values.decision}-E${revision}`,
    type: 'worker_linked',
    requestGroupId: values.request,
    decisionId: values.decision,
    revision,
    at: nowIso(),
    supervisorRef: rootEvent.supervisorRef,
    algorithmVersion: rootEvent.algorithmVersion,
    configVersion: rootEvent.configVersion,
    runRef: values.run,
    unitId: reservation.unitId,
    attempt,
    reservationId: reservation.reservationId,
    role: choice.role,
    route: { ...reservation.route },
    estimatedNetContextTokens: choice.estimatedNetContextTokens,
    reportTokenLimit: reservation.reportTokenLimit,
  }
  const reviewLink = authorizeSmartReviewLink(
    chooseReviewLink(values.reviewLink, ctx, values.decision, values.run),
    { runRef: values.run, role: rootEvent.role, route: reservation.route,
      independent: rootEvent.independent },
  )
  if (reviewLink) event.reviewLink = reviewLink
  const appended = appendSmartEvent({
    ...storeCtx,
    requestGroupId: values.request,
    event,
  })
  return { replayed: appended.replayed, event, revision: appended.revision, budget: appended.budget }
}

function findRequestForRun(ctx, runRef) {
  const storeCtx = projectStateContext(ctx)
  const paths = resolveSmartPaths(storeCtx.codexHome, {
    projectKey: storeCtx.projectKey,
  })
  const dirs = [
    paths.projectEventsDir,
    join(storeCtx.fallbackRoot, 'events', storeCtx.projectKey),
  ]
  for (const eventsDir of dirs) {
    if (!eventsDir || !fs.existsSync(eventsDir)) continue
    let entries
    try {
      entries = fs.readdirSync(eventsDir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.jsonl')) continue
      const requestGroupId = entry.name.slice(0, -6)
      if (!isId(requestGroupId)) continue
      try {
        const lines = fs.readFileSync(join(eventsDir, entry.name), 'utf8')
          .split(/\r?\n/).filter(Boolean)
        if (lines.some(line => {
          const event = JSON.parse(line)
          return event.runRef === runRef
        })) return requestGroupId
      } catch {}
    }
  }
  return null
}

function parseReasons(value) {
  if (value === undefined) return []
  const list = Array.isArray(value) ? value
    : String(value).split(',').map(item => item.trim()).filter(Boolean)
  check(list.length > 0 && list.every(reason => REASON_SET.has(reason)),
    'Motivo Smart non valido')
  return [...new Set(list)]
}

function defaultOutcomeReasons(outcome) {
  switch (outcome) {
    case 'verified': return ['completed']
    case 'failed': return ['verification_failed']
    case 'blocked': return ['policy_refusal']
    case 'takeover': return ['human_intervention']
    case 'cancelled': return ['cancelled']
    case 'unavailable': return ['unavailable']
    case 'incomplete': return ['unknown_identity']
    default: return ['human_intervention']
  }
}

function deliveredRouteFrom(values, ctx) {
  if (Object.hasOwn(values, 'delivered')) {
    return validateRoute(readJsonSource(values.delivered, '--delivered', ctx))
  }
  if (Object.hasOwn(values, 'model') || Object.hasOwn(values, 'effort')) {
    check(Object.hasOwn(values, 'model') && Object.hasOwn(values, 'effort'),
      'Indicare insieme --model e --effort')
    return routeFromModelId(values.model, values.effort)
  }
  return null
}

async function completeCommand(rest, ctx) {
  const { values, positional } = parseOptions(rest)
  check(positional.length === 0, 'smart complete non accetta argomenti posizionali')
  check(values.run, 'Indicare --run=ID')
  check(isId(values.run), 'ID run non valido')
  const storeCtx = projectStateContext(ctx)
  const requestGroupId = values.request ?? findRequestForRun(ctx, values.run)
  check(requestGroupId && isId(requestGroupId), 'Indicare --request=ID valido')
  const state = readSmartState({ ...storeCtx, requestGroupId })
  const linked = state.events.find(event =>
    event.type === 'worker_linked' && event.runRef === values.run)
  checkCode(linked, 'RESERVATION_MISSING', 'Run non collegato a una prenotazione Smart')
  const existingFinished = state.events.find(event =>
    event.type === 'finished' && event.runRef === values.run)
  let outcome = values.outcome
  if (outcome === 'success') outcome = 'verified'
  if (outcome === 'error') outcome = 'failed'
  if (existingFinished && outcome === undefined) {
    return {
      completed: true,
      replayed: true,
      event: existingFinished,
      budget: state.budget,
      identity: { status: 'replayed', route: deliveredRouteFrom(values, ctx) },
    }
  }
  check(outcome && SMART_OUTCOMES.includes(outcome),
    'Esito Smart non valido. Usare ' + SMART_OUTCOMES.join(', '))
  const delivered = deliveredRouteFrom(values, ctx)
  if (delivered && !routesEqual(delivered, linked.route)) {
    throw Object.assign(
      new Error(`Identità del modello differente dalla prenotazione: atteso ${modelIdFromRoute(linked.route)} ${linked.route.effort}, osservato ${modelIdFromRoute(delivered)} ${delivered.effort}`),
      { code: 'identity_mismatch', expected: linked.route, observed: delivered },
    )
  }
  if (outcome === 'verified' && !delivered) {
    throw Object.assign(
      new Error('Identità del modello richiesta per un esito verificato'),
      { code: 'unknown_identity', expected: linked.route },
    )
  }
  if (existingFinished) {
    const same = existingFinished.outcome === outcome
      && (!delivered || !existingFinished.reasons?.length || existingFinished.verification === 'verified')
    checkCode(same, 'already_handled', 'Run Smart già concluso con un esito differente')
    return {
      completed: true,
      replayed: true,
      event: existingFinished,
      budget: state.budget,
      identity: delivered
        ? { status: 'matches', route: delivered }
        : { status: 'unknown', route: null },
    }
  }
  const group = state.events.filter(event => event.decisionId === linked.decisionId)
  const root = group[0]
  const revision = group.at(-1).revision + 1
  const verification = values.verification ?? (outcome === 'verified' ? 'verified'
    : outcome === 'failed' ? 'failed' : 'not_verified')
  check(SMART_VERIFICATION_STATUSES.includes(verification), 'Verifica Smart non valida')
  check((outcome === 'verified' && verification === 'verified')
    || (outcome === 'failed' && verification === 'failed')
    || (!['verified', 'failed'].includes(outcome) && verification === 'not_verified'),
  'Verifica incoerente con l’esito')

  const reportTokenLimit = linked.reportTokenLimit
  const tokenEstimate = Object.hasOwn(values, 'report')
    ? parseNonNegativeInteger(values.report, '--report')
    : 0
  const withinLimit = tokenEstimate <= reportTokenLimit
  let reasons = [...new Set([
    ...parseReasons(values.reasons),
    ...(Object.hasOwn(values, 'reasons') ? [] : defaultOutcomeReasons(outcome)),
  ])]
  if (!withinLimit && !reasons.includes('report_too_long')) reasons.push('report_too_long')
  if (withinLimit) {
    check(!reasons.includes('report_too_long'),
      'Rapporto entro il limite: rimuovere report_too_long')
  }
  if (outcome === 'takeover' && !reasons.includes('human_intervention')) {
    reasons.push('human_intervention')
  }
  const evidenceCount = Object.hasOwn(values, 'evidence')
    ? parseNonNegativeInteger(values.evidence, '--evidence') : 0
  check(evidenceCount <= 5, '--evidence deve essere tra 0 e 5')
  const observedExternalTokens = Object.hasOwn(values, 'externalTokens')
    ? String(values.externalTokens) === 'null' ? null
      : parseNonNegativeInteger(values.externalTokens, '--external-tokens')
    : null
  const coverage = normalizedCoverage(
    values.coverage,
    observedExternalTokens === null ? 'none' : 'partial',
  )
  const event = {
    schemaVersion: 1,
    eventId: `${linked.decisionId}-E${revision}`,
    type: 'finished',
    requestGroupId,
    decisionId: linked.decisionId,
    revision,
    at: nowIso(),
    supervisorRef: root.supervisorRef,
    algorithmVersion: root.algorithmVersion,
    configVersion: root.configVersion,
    runRef: values.run,
    reservationId: linked.reservationId,
    outcome,
    verification,
    reasons,
    report: { tokenEstimate, tokenLimit: reportTokenLimit, withinLimit },
    evidenceCount,
    observedExternalTokens,
    coverage,
  }
  const appended = appendSmartEvent({
    ...storeCtx,
    requestGroupId,
    event,
  })
  let assistanceWarning
  try {
    recordSmartAssistance(ctx, {
      runRef: values.run,
      event,
      linked,
      root,
      delivered,
    })
  } catch (error) {
    assistanceWarning = error.message
  }
  let engine = null
  let engineWarning
  if (typeof ctx.applyRunEvent === 'function') {
    const engineEvent = { verified: 'verified', failed: 'failed',
      unavailable: 'unavailable', blocked: 'stop', cancelled: 'stop',
      takeover: 'stop' }[outcome]
    if (engineEvent) {
      try {
        engine = await ctx.applyRunEvent({ run: values.run, event: engineEvent })
      } catch (error) {
        engineWarning = error.message
      }
    }
  }
  return {
    completed: true,
    replayed: appended.replayed,
    event,
    ...(assistanceWarning ? { assistanceWarning } : {}),
    budget: appended.budget,
    identity: delivered
      ? { status: 'matches', route: delivered }
      : { status: 'unknown', route: null },
    ...(engine ? { engine } : {}),
    ...(engineWarning ? { engineWarning } : {}),
  }
}

function applyRuntime(values,ctx) {
  check(!['host','permissions','capabilities','chat-ref','input','routes','chat-identity']
    .some(k=>Object.hasOwn(values,k)), 'Non combinare --runtime con override host o input JSON')
  check(typeof values.runtime==='string' && (values.runtime==='-' || values.runtime.trim().startsWith('{')),
    '--runtime richiede JSON inline o stdin')
  const data = readJsonSource(values.runtime,'--runtime',ctx)
  if (Object.hasOwn(data,'threadId')) {
    check(values.runtime==='-' && typeof data.threadId==='string' && !Object.hasOwn(data,'chatRef'),
      'threadId richiede stdin e non ammette chatRef')
    data.chatRef=smartChatRef(data.threadId)
    delete data.threadId
  }
  const prior = values.available===undefined ? undefined : normalizeAvailability(values.available,'--available')
  return mergeRuntime(data,values,smartChatRef(ctx.threadId),prior)
}

async function doctorCommand(rest,ctx) {
  const {values,positional}=parseOptions(rest.filter(arg=>arg!=='--json'))
  if (values.help) return help
  const allowed=['trace','runtime','chat-model','chat-effort','chat-provider','available',
    'can-delegate','can-read','can-write','can-isolate','can-review','parallel']
  check(!positional.length && Object.keys(values).every(key=>allowed.includes(key)),
    'Opzione smart doctor non supportata')
  const sources=values.runtime===undefined ? {} : applyRuntime(values,ctx)
  const status=await statusCommand([],ctx)
  const {host:raw}=buildHost(ctx.c,ctx,values,{},SMART_ROLES.map(role=>({role,risk:0})),Date.now())
  const host=applyConfigPolicy(ctx.c,raw)
  const configured=collectConfiguredRoutes(ctx.c,SMART_ROLES)
  const eligible=host.routes.filter(r=>r.status==='available'
    && (r.provider==='openai' || host.permissions.externalSend)
    && configured.some(c=>routesEqual(c,r)))
  const storage=inspectSmartStorage(projectStateContext(ctx))
  const diagnostic=doctorReport(status,host,values,sources,eligible,ctx.c.enabled,configured,storage)
  const hookTrust=await inspectHookTrust(codexHomeOf(ctx),ctx.root)
  return withHookTrust(diagnostic,hookTrust,
    Boolean(ctx.observedHook?.(smartChatRef(ctx.threadId),values.trace)))
}

async function statusCommand(rest, ctx) {
  const { values, positional } = parseOptions(rest)
  check(positional.length === 0 && Object.keys(values).every(key => key === 'trace'),
    'smart status accetta solo --trace')
  const c = ctx.c
  const projectKey = smartProjectKey(ctx.root || ctx.cwd || process.cwd())
  const chatRef = smartChatRef(ctx.threadId)
  const activation = smartActivationState({
    c,
    codexHome: codexHomeOf(ctx),
    projectKey,
    chatRef,
    now: Date.now(),
  })
  const projectHas = Boolean(ctx.project && Object.hasOwn(ctx.project, 'smartDelegation'))
  const globalHas = Boolean(ctx.global && Object.hasOwn(ctx.global, 'smartDelegation'))
  const configured = requirements(c)
    .filter(item => item.profile === c.profile && item.where !== 'supervisor')
    .map(item => {
      const route = routeFromModelId(item.model, item.effort)
      return { ...route, external: Boolean(item.external) }
    })
    .filter((item, index, list) =>
      list.findIndex(candidate => candidate.provider === item.provider
        && candidate.model === item.model && candidate.effort === item.effort) === index)
  const host = ctx.host ? validateHostInput(ctx.host) : null
  const availability = host
    ? {
        source: ctx.hostSource ?? 'host',
        observed: true,
        status: host.routes.some(route => route.status === 'available') ? 'available'
          : host.routes.length && host.routes.every(route => route.status !== 'unknown')
            ? 'unavailable' : 'unknown',
        routes: host.routes.map(route => ({ ...route })),
      }
    : {
        source: 'configuration',
        observed: false,
        status: 'unknown',
        routes: [],
      }
  const blockedReason = c.blockedReason ?? (!c.smartDelegation.enabled ? 'policy_denied' : null)
  return {
    schemaVersion: 1,
    projectKey,
    enabled: c.smartDelegation.enabled,
    config: { ...c.smartDelegation },
    configVersion: smartConfigVersion(c),
    origin: {
      config: projectHas ? 'project' : globalHas ? 'global' : 'factory',
      setup: ctx.setupInfo?.setup ?? null,
      setupSource: ctx.setupInfo?.source ?? null,
      setupOrigin: ctx.setupInfo?.setupOrigin ?? ctx.setupInfo?.source ?? null,
    },
    activation: {
      configured: c.smartDelegation.activation,
      scope: activation.scope,
      grants: activation.grants,
      active: activation.active,
      mode: activation.mode,
      expiresAt: activation.expiresAt,
      reason: activation.reason,
      chatIdKnown: Boolean(chatRef),
    },
    availability: { ...availability, configuredRoutes: configured },
    blockedReason,
    manualFallback: {
      available: Boolean(c.enabled && !c.blockedReason),
      mode: 'invoked',
    },
  }
}

async function activationCommand(action, rest, ctx) {
  const { values, positional } = parseOptions(rest)
  const c = ctx.c
  const projectKey = smartProjectKey(ctx.root || ctx.cwd || process.cwd())
  const chatRef = smartChatRef(ctx.threadId)
  const scope = values.scope ?? 'session'
  check(['session', 'project', 'global'].includes(scope), 'Ambito Smart non valido')
  const target = { codexHome: codexHomeOf(ctx), projectKey, chatRef, scope }
  if (!chatRef && scope === 'session') {
    return { active: false, mode: 'invoked', expiresAt: null, reason: 'chat_id_missing', currentRequestOnly: true }
  }
  if (['off', 'deactivate', 'clear-activation'].includes(action)) {
    check(positional.length === 0 && Object.keys(values).every(key => key === 'scope'),
      'Indicare solo --scope session|project|global')
    return action === 'clear-activation' ? clearActivation(target)
      : writeActivation({ ...target, mode: 'invoked' })
  }
  check(action === 'activate', 'Azione di attivazione non valida')
  const mode = positional[0] ?? (scope === 'session' ? 'session' : 'auto')
  check(positional.length <= 1 && ['session', 'auto'].includes(mode),
    'Usare smart activate [session|auto]')
  check(c.enabled && c.smartDelegation.enabled,
    'Smart Delegation disattivata nella configurazione')
  check(!c.blockedReason, c.blockedReason)
  if (scope !== 'session') {
    check(mode === 'auto' && c.smartDelegation.activation === 'auto',
      'Per progetto e globale configurare smartDelegation.activation su auto e usare smart activate auto')
  }
  if (Object.hasOwn(values, 'permanent')) {
    check(values.permanent === true && scope !== 'session' && !('ttlMs' in values || 'ttlHours' in values),
      'Usare --permanent solo con --scope project o global e senza durata')
  }
  check(!(Object.hasOwn(values, 'ttlMs') && Object.hasOwn(values, 'ttlHours')),
    'Usare --ttl-ms oppure --ttl-hours, non entrambi')
  const ttlMs = Object.hasOwn(values, 'ttlMs')
    ? parsePositiveInteger(values.ttlMs, '--ttl-ms')
    : Object.hasOwn(values, 'ttlHours')
      ? parsePositiveInteger(values.ttlHours, '--ttl-hours') * 60 * 60 * 1000
      : DEFAULT_TTL_MS
  check(Number.isSafeInteger(ttlMs) && ttlMs > 0, 'Durata di attivazione non valida')
  for (const key of Object.keys(values)) {
    check(['ttlMs', 'ttlHours', 'scope', 'permanent'].includes(key), 'Opzione non riconosciuta: ' + key)
  }
  return writeActivation({
    ...target,
    mode,
    ...(values.permanent ? { permanent: true } : { ttlMs }),
    now: Date.now(),
  })
}

async function stateCommand(rest, ctx) {
  const { values, positional } = parseOptions(rest)
  check(positional.length === 0 && values.request && isId(values.request),
    'Usare --request=ID')
  const storeCtx = projectStateContext(ctx)
  const result = reconcileSmartState({
    ...storeCtx,
    requestGroupId: values.request,
  })
  return {
    requestGroupId: values.request,
    events: result.events,
    revision: result.revision,
    budget: result.budget,
  }
}

export async function smartCli(inputArgs, ctx) {
  const rawArgs = Array.isArray(inputArgs) ? inputArgs : []
  const compact = isCompactRequested(rawArgs)
  const args = stripCompactFlag(rawArgs)
  const payload = await smartCliInternal(args, ctx)
  const turn = args.find(a=>a.startsWith('--trace='))?.slice(8)
  if (ctx.threadId && (args[0]==='plan' && turn || payload?.event && !payload.replayed?.linked && payload.replayed !== true)) {
    try {
      const {traceSmart} = await import('../analytics/smart-history.mjs')
      const base = {codexHome:codexHomeOf(ctx),root:ctx.root || ctx.cwd || process.cwd(),
        chat:smartChatRef(ctx.threadId),turn,threshold:ctx.c.smartDelegation.minNetContextTokens}
      if (args[0]==='plan') {
        for (const decision of payload.decisions ?? [payload]) {
          if (decision.action) await traceSmart({...base,kind:'plan',decision})
        }
      } else {
        const event = payload.event
        const kind = args[0]==='spawned' ? 'spawned' : event.type
        const saved = await traceSmart({...base,kind,event,decision:payload.decision,
          route:kind==='spawned' ? null : event.route ?? payload.identity?.route})
        if (kind==='spawned') payload.recorded = saved
      }
    } catch { /* Non bloccare l’operazione in assenza della telemetria. */ }
  }
  return compact ? compactOutput(payload, smartKind(rawArgs)) : payload
}

function smartKind(args) {
  const action = args.find(arg => !arg.startsWith('-')) ?? 'status'
  if (action === 'decide') return 'smart.record'
  if (['book'].includes(action)) return 'smart.reserve'
  if (['finish', 'done'].includes(action)) return 'smart.complete'
  if (['reconcile'].includes(action)) return 'smart.state'
  if (['deactivate', 'clear-activation'].includes(action)) return 'smart.activation'
  return 'smart.' + action
}

async function smartCliInternal(args, ctx) {
  const [action = 'status', ...rest] = args
  if (['help', '--help', '-h'].includes(action)) return help
  if (!ctx || typeof ctx !== 'object' || !ctx.c) {
    check(false, 'Contesto Smart CLI non valido')
  }
  switch (action) {
    case 'doctor': return doctorCommand(rest,ctx)
    case 'status': return {...await statusCommand(rest, ctx),
      chatIndicator:ctx.c.smartDelegation.chatIndicator!==false,chatRef:smartChatRef(ctx.threadId)}
    case 'spawned': {
      const {values} = parseOptions(rest)
      check(isId(values.request) && isId(values.run), 'Indicare --request e --run')
      const state = readSmartState({...projectStateContext(ctx),requestGroupId:values.request})
      const event = state.events.find(e=>e.type==='worker_linked' && e.runRef===values.run)
      check(event && !state.events.some(e=>e.type==='finished' && e.runRef===values.run),
        'Serve un run Smart collegato e ancora aperto')
      return {event,recorded:false}
    }
    case 'plan': {
      const { values, positional } = parseOptions(rest)
      if (values.help) return help
      const { bundle, multi } = loadBundle(values, ctx)
      const now = Date.now()
      const evaluated = evaluatePlan({
        c: ctx.c, ctx, values, positional, bundle, multi, now,
      })
      if (evaluated.multi) {
        return {
          schemaVersion: 1,
          requestGroupId: evaluated.inputs[0].requestGroupId,
          decisions: evaluated.decisions,
        }
      }
      return evaluated.diagnostic ? {...evaluated.decision,diagnostics:evaluated.diagnostic} : evaluated.decision
    }
    case 'record':
    case 'decide':
      return recordCommand(rest, ctx)
    case 'start':
      return startCommand(rest, ctx)
    case 'reserve':
    case 'book':
      return reserveCommand(rest, ctx)
    case 'link':
      return linkCommand(rest, ctx)
    case 'complete':
    case 'finish':
    case 'done':
      return completeCommand(rest, ctx)
    case 'state':
    case 'reconcile':
      return stateCommand(rest, ctx)
    case 'activate':
    case 'off':
    case 'deactivate':
    case 'clear-activation':
      return activationCommand(action, rest, ctx)
    default:
      check(false, 'Comando Smart sconosciuto. Usare: ' + help[0])
  }
}
