// Adapter for the central CLI and the N launcher (UX-08 / UX-12).
//
// This module composes the pure continuity contract, atomic persistence,
// identity observations, the shared policy evaluator/store and the existing
// assistance store. It never sends messages, spawns workers, changes configs
// or applies a preference to the host on its own.

import fs from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'

import { compactOutput } from '../compact.mjs'
import { dedupeIdentityWarning, identityWarning, observeIdentity } from './identity.mjs'
import { readPolicyAdapter } from './policy-cli.mjs'
import { assistanceRunState } from './assistance.mjs'
import { loadAssistanceEvents } from './assistance-store.mjs'
import {
  continuityConfigVersion,
  evaluateSupervisorPolicy,
  policyConstraintsFromStatus,
  renderContinuityDocument,
  summarizeSupervisionSegments,
} from './continuity.mjs'
import {
  claimContinuityStore,
  closeSupervisionSegmentStore,
  createContinuityStore,
  createContinuitySuspension,
  expireContinuityStore,
  inspectContinuityByCode,
  loadContinuityStore,
  openSupervisionSegmentStore,
  prepareContinuityStore,
  readContinuityByCode,
  reconcileContinuityStore,
  recordIdentityWarningStore,
  resolvePreferenceStore,
  revokeContinuityCodeStore,
  revokeTemporaryPreferenceStore,
  setPermanentPreferenceStore,
  setTemporaryPreferenceStore,
  stopContinuityStore,
} from './continuity-store.mjs'

function fail(code, message, { action = '', detail = '' } = {}) {
  const error = new Error(message)
  error.code = code
  if (action) error.action = action
  if (detail) error.detail = detail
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

// Output compatto su richiesta esplicita del chiamante (`ctx.compact === true`):
// la CLI centrale attiva la richiesta con --compact / CXO_COMPACT=1 e il
// cablaggio la propaga nel contesto. Senza richiesta l'output resta identico
// a quello storico e i consumatori programmatici (start.mjs) non cambiano.
function compactView(ctx, payload, kind = 'continuity') {
  return ctx?.compact === true ? compactOutput(payload, kind) : payload
}

function checkInput(value, allowed, label) {
  if (!isPlainObject(value)) fail('CONTINUITY_INVALID_FIELD', `${label} non valido`)
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      fail('CONTINUITY_UNKNOWN_FIELD', `Campo sconosciuto in ${label}: ${key}`)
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

export function continuityProjectKeyFor(root) {
  if (typeof root !== 'string' || root.trim().length === 0) {
    fail('CONTINUITY_CONTEXT_REQUIRED', 'Radice progetto mancante')
  }
  let real = root
  try {
    real = fs.realpathSync(root)
  } catch {
    real = root
  }
  return `project_${createHash('sha256').update(real).digest('hex').slice(0, 32)}`
}

function contextOf(ctx) {
  if (!isPlainObject(ctx)) {
    fail('CONTINUITY_CONTEXT_REQUIRED', 'Contesto di continuità mancante')
  }
  const codexHome = ctx.codexHome ?? ctx.home
  if (typeof codexHome !== 'string' || codexHome.length === 0) {
    fail('CONTINUITY_CONTEXT_REQUIRED', 'codexHome obbligatorio')
  }
  const projectRoot = ctx.projectRoot ?? ctx.cwd ?? process.cwd()
  const projectKey = ctx.projectKey ?? continuityProjectKeyFor(projectRoot)
  return {
    codexHome,
    projectRoot,
    projectKey,
    configVersion: ctx.configVersion ?? null,
    policyConstraints: ctx.policyConstraints ?? null,
    resourceRevision: ctx.resourceRevision ?? null,
    securityState: ctx.securityState ?? null,
    now: ctx.now ?? null,
  }
}

function timeOf(input, c) {
  return input?.now ?? c.now ?? new Date().toISOString()
}

function policyViewAt(c, projectKey, now) {
  return readPolicyAdapter({
    codexHome: c.codexHome,
    projectRoot: c.projectRoot,
    projectKey,
    now,
  }, { migrate: false, now })
}

function securityStateOf(policyView) {
  const basis = {
    global: policyView.view.global?.revision ?? 0,
    project: policyView.view.project?.revision ?? null,
    policy: policyView.config.policy,
  }
  return `sec_${sha256(basis).slice(0, 32)}`
}

function constraintsOf(c, input = {}) {
  if (input.policyConstraints) return input.policyConstraints
  if (c.policyConstraints) return c.policyConstraints
  if (input.config) return policyConstraintsFromStatus(input.config)
  return { mode: 'openai-only', providerMode: 'openai-only' }
}

function configVersionOf(c, input = {}) {
  return input.configVersion
    ?? c.configVersion
    ?? continuityConfigVersion(input.config ?? c.policyConstraints ?? {})
}

function resourceRevisionOf(c, input = {}) {
  return input.resourceRevision ?? c.resourceRevision ?? null
}

function assistanceRevisionFor({ codexHome, projectRoot, projectKey }) {
  const events = loadAssistanceEvents({ codexHome, projectRoot, projectKey })
  if (events.length === 0) return 'assist_empty'
  return `assist_${sha256(events).slice(0, 32)}`
}

function sourceFor(c, {
  projectKey,
  policyView,
  configVersion,
  resourceRevision = null,
  now,
}) {
  const view = policyView ?? policyViewAt(c, projectKey, now)
  return {
    configVersion,
    policyRevision: {
      global: view.view.global?.revision ?? 0,
      project: view.view.project?.revision ?? null,
    },
    assistanceRevision: assistanceRevisionFor({
      codexHome: c.codexHome,
      projectRoot: c.projectRoot,
      projectKey,
    }),
    resourceRevision,
  }
}

function identityObject(value, { at, source, scope }) {
  if (value === undefined || value === null) return null
  if (!isPlainObject(value)) fail('IDENTITY_INVALID_FIELD', 'Identità della chat non valida')
  const clean = {
    ...(has(value, 'provider') ? { provider: value.provider } : {}),
    ...(has(value, 'model') ? { model: value.model } : {}),
    ...(has(value, 'effort') ? { effort: value.effort } : {}),
    ...(has(value, 'source') ? { source: value.source } : {}),
    ...(has(value, 'at') ? { at: value.at } : {}),
    ...(has(value, 'scope') ? { scope: value.scope } : {}),
  }
  const touched = clean.provider !== undefined || clean.model !== undefined
    || clean.effort !== undefined
  if (!has(clean, 'source')) clean.source = touched ? source : null
  if (!has(clean, 'at')) clean.at = touched ? at : null
  if (!has(clean, 'scope')) clean.scope = touched ? scope : null
  return {
    provider: clean.provider ?? null,
    model: clean.model ?? null,
    effort: clean.effort ?? null,
    source: clean.source ?? null,
    at: clean.at ?? null,
    scope: clean.scope ?? null,
  }
}

function routeInput(route) {
  if (route === undefined || route === null) return null
  if (!isPlainObject(route)) return route
  return { provider: route.provider, model: route.model, effort: route.effort }
}

function rawObserved(value) {
  if (value === undefined || value === null) return null
  if (!isPlainObject(value)) return value
  if (has(value, 'effective') && isPlainObject(value.effective)) {
    const effective = value.effective
    return {
      provider: effective.provider ?? null,
      model: effective.model ?? null,
      effort: effective.effort ?? null,
      source: effective.source ?? null,
      at: effective.at ?? null,
      scope: effective.scope ?? null,
    }
  }
  return value
}

function observeInternal(c, {
  expected,
  observed,
  chatRef = null,
  configVersion = null,
  securityState = null,
  now,
  persist = false,
  policyView = null,
}) {
  const at = now ?? c.now ?? new Date().toISOString()
  const pv = policyView ?? policyViewAt(c, c.projectKey, at)
  const cv = configVersion ?? c.configVersion ?? continuityConfigVersion(c.policyConstraints ?? {})
  const sec = securityState ?? c.securityState ?? securityStateOf(pv)
  const payload = {
    schemaVersion: 1,
    expected: identityObject(expected, { at, source: 'config', scope: 'chat' }),
    observed: identityObject(rawObserved(observed), { at, source: 'host', scope: 'chat' }),
    chatRef: chatRef ?? null,
    configVersion: cv,
    securityState: sec,
    now: at,
  }
  const observation = observeIdentity(payload)
  const warning = identityWarning(payload)
  const bucket = sha256({ chatRef: chatRef ?? null, configVersion: cv, securityState: sec })
  let emitWarning
  let previousWarningKey = null
  if (persist) {
    const recorded = recordIdentityWarningStore({
      codexHome: c.codexHome,
      projectRoot: c.projectRoot,
      bucket,
      warningKey: observation.warningKey,
      now: at,
    })
    emitWarning = recorded.emit
    previousWarningKey = recorded.previousWarningKey
  } else {
    const state = loadContinuityStore({ codexHome: c.codexHome, projectRoot: c.projectRoot })
    previousWarningKey = state.identityWarnings[bucket]?.warningKey ?? null
    emitWarning = dedupeIdentityWarning(previousWarningKey, observation).emit
  }
  return {
    observation,
    warning,
    emitWarning,
    previousWarningKey,
    warningKey: observation.warningKey,
    bucket,
    configVersion: cv,
    securityState: sec,
    policyView: pv,
  }
}

function publicIdentityCheck(result) {
  return {
    observation: result.observation,
    warning: result.warning,
    emitWarning: result.emitWarning,
    previousWarningKey: result.previousWarningKey,
    warningKey: result.warningKey,
    bucket: result.bucket,
    configVersion: result.configVersion,
    securityState: result.securityState,
  }
}

export function observeContinuityAdapter(ctx, input = {}) {
  checkInput(input, new Set([
    'expected', 'observed', 'chatRef', 'configVersion', 'securityState',
    'now', 'persist',
  ]), 'osservazione identità continuità')
  const c = contextOf(ctx)
  const result = observeInternal(c, {
    expected: input.expected ?? null,
    observed: input.observed ?? null,
    chatRef: input.chatRef ?? null,
    configVersion: input.configVersion ?? null,
    securityState: input.securityState ?? null,
    now: timeOf(input, c),
    persist: input.persist !== false,
  })
  return compactView(ctx, publicIdentityCheck(result))
}

const ROUTE_POLICY_FIELDS = new Set([
  'observation', 'configuredRoute', 'risk', 'projectKey', 'policyConstraints',
  'config', 'now',
])

export function evaluateSupervisorRouteAdapter(ctx, input) {
  checkInput(input, ROUTE_POLICY_FIELDS, 'valutazione policy supervisore')
  const c = contextOf(ctx)
  const now = timeOf(input, c)
  const projectKey = input.projectKey ?? c.projectKey
  const policyView = policyViewAt(c, projectKey, now)
  const result = evaluateSupervisorPolicy({
    observation: input.observation,
    configuredRoute: input.configuredRoute,
    role: 'supervisor',
    risk: input.risk ?? 0,
    projectKey,
    constraints: constraintsOf(c, input),
    trust: policyView.config.policy,
    now,
    requireIdentity: true,
  })
  return compactView(ctx, {
    ok: result.allowed,
    allowed: result.allowed,
    reason: result.reason,
    detail: result.detail,
    message: result.allowed ? null : policyMessage(result),
    action: result.allowed ? null : policyAction(result),
    securityState: securityStateOf(policyView),
  })
}

function claimantFromObservation(observation) {
  const effective = observation.effective
  const complete = observation.status !== 'unknown'
    && effective.provider !== null && effective.model !== null && effective.effort !== null
  return {
    status: complete ? 'observed' : 'unknown',
    provider: effective.provider ?? null,
    model: effective.model ?? null,
    effort: effective.effort ?? null,
  }
}

function claimantFromInput(value) {
  if (value === undefined || value === null) {
    return { status: 'unknown', provider: null, model: null, effort: null }
  }
  if (!isPlainObject(value)) {
    return { status: 'unknown', provider: null, model: null, effort: null }
  }
  const source = has(value, 'effective') && isPlainObject(value.effective)
    ? value.effective : value
  const status = value.status === 'unknown' ? 'unknown' : 'observed'
  return {
    status,
    provider: source.provider ?? null,
    model: source.model ?? null,
    effort: source.effort ?? null,
  }
}

function observationFromClaimant(claimant, at) {
  return {
    status: claimant.status === 'unknown' ? 'unknown' : 'observed',
    effective: {
      provider: claimant.provider ?? null,
      model: claimant.model ?? null,
      effort: claimant.effort ?? null,
      source: 'claim',
      at,
      scope: 'chat',
    },
    warningKey: null,
  }
}

function policyMessage(result) {
  if (result.reason === 'IDENTITY_REQUIRED') {
    return 'Identità della chat non verificata: fornire provider, modello ed effort osservati.'
  }
  if (result.reason === 'POLICY_DENIED') {
    const messages = {
      explicit_deny: 'La policy corrente nega questa rotta del supervisore.',
      supervisor_consent_missing:
        'Consenso del supervisore mancante o non valido per questo progetto e modello.',
      supervisor_mode_explicit_required:
        'La modalità automatica non consente la supervisione esterna senza una scelta esplicita.',
      external_supervisor_blocked:
        'Il supervisore esterno osservato non è compatibile con la modalità configurata.',
      native_supervisor_blocked:
        'Un supervisore OpenAI nativo non è ammesso nella modalità solo esterni.',
      sensitive_trust_missing:
        'La fiducia per dati sensibili non copre questa rotta del supervisore.',
      mode_conflict: 'Modalità globale e locale della policy sono in conflitto.',
    }
    return messages[result.detail] ?? 'Rotta del supervisore non autorizzata dalla policy corrente.'
  }
  return 'Rotta del supervisore non autorizzata dalla policy corrente.'
}

function policyAction(result) {
  if (result.reason === 'IDENTITY_REQUIRED') {
    return 'Fornire l’identità completa della chat o una prova verificata dell’host.'
  }
  return 'Usare una rotta autorizzata o registrare un consenso esatto nella policy.'
}

function publicFailure(error) {
  const rawCode = typeof error?.code === 'string' ? error.code : ''
  const known = /^(CONTINUITY_|IDENTITY_|POLICY_|ASSISTANCE_)/.test(rawCode)
    || ['STALE_SNAPSHOT', 'OWNER_CONFLICT'].includes(rawCode)
  if (known) {
    return {
      ok: false,
      code: rawCode,
      message: error.message,
      action: error.action ?? '',
      ...(error.detail ? { detail: error.detail } : {}),
      ...(error.blockers ? { blockers: error.blockers } : {}),
    }
  }
  if (['EACCES', 'EPERM'].includes(rawCode)) {
    return {
      ok: false,
      code: 'CONTINUITY_PERMISSION_DENIED',
      message: 'Accesso allo stato di continuità negato.',
      action: 'Verificare i permessi della directory CODEX_HOME.',
    }
  }
  return {
    ok: false,
    code: 'CONTINUITY_ERROR',
    message: 'Operazione di continuità non riuscita.',
    action: 'Ripetere dopo aver verificato lo stato locale.',
  }
}

function raiseAdapted(error) {
  const failure = publicFailure(error)
  const adapted = new Error(failure.message)
  adapted.code = failure.code
  if (failure.action) adapted.action = failure.action
  if (failure.detail) adapted.detail = failure.detail
  if (failure.blockers) adapted.blockers = failure.blockers
  throw adapted
}

function authorizeEnvelope(c, envelope, {
  observed = null,
  chatRef = null,
  policyConstraints,
  configVersion,
  securityState = null,
  resourceRevision = null,
  now,
  policyView = null,
}) {
  const snapshot = envelope.snapshot
  if (!snapshot) {
    fail('STALE_SNAPSHOT', 'Snapshot di continuità assente o non preparato')
  }
  const pv = policyView ?? policyViewAt(c, snapshot.projectKey, now)
  const identity = observeInternal(c, {
    expected: snapshot.supervisor.effective,
    observed,
    chatRef,
    configVersion,
    securityState,
    now,
    persist: false,
    policyView: pv,
  })
  const policy = evaluateSupervisorPolicy({
    observation: identity.observation,
    configuredRoute: snapshot.supervisor.configured,
    role: 'supervisor',
    risk: snapshot.risk,
    projectKey: snapshot.projectKey,
    constraints: policyConstraints,
    trust: pv.config.policy,
    now,
    requireIdentity: true,
  })
  if (!policy.allowed) {
    fail(policy.reason, policyMessage(policy), {
      action: policyAction(policy),
      detail: policy.detail,
    })
  }
  const expectedSource = sourceFor(c, {
    projectKey: snapshot.projectKey,
    policyView: pv,
    configVersion,
    resourceRevision,
    now,
  })
  return {
    identity,
    policy,
    policyView: pv,
    expectedSource,
    claimantIdentity: claimantFromObservation(identity.observation),
  }
}

const CREATE_FIELDS = new Set([
  'projectKey', 'draft', 'expiresAt', 'now', 'configVersion',
  'policyConstraints', 'config', 'resourceRevision',
])

export function createContinuityAdapter(ctx, input) {
  checkInput(input, CREATE_FIELDS, 'creazione continuità')
  const c = contextOf(ctx)
  const now = timeOf(input, c)
  const projectKey = input.projectKey ?? c.projectKey
  const policyView = policyViewAt(c, projectKey, now)
  const constraints = constraintsOf(c, input)
  const configVersion = configVersionOf(c, input)
  const resourceRevision = resourceRevisionOf(c, input)
  if (!isPlainObject(input.draft)) {
    fail('CONTINUITY_INVALID_FIELD', 'Bozza di continuità mancante')
  }
  const source = sourceFor(c, {
    projectKey, policyView, configVersion, resourceRevision, now,
  })
  const draft = { ...input.draft, projectKey, source }
  const result = createContinuityStore({
    codexHome: c.codexHome,
    projectRoot: c.projectRoot,
    projectKey,
    draft,
    expiresAt: input.expiresAt,
    now,
  })
  return compactView(ctx, {
    snapshotId: result.snapshotId,
    resumeCode: result.resumeCode,
    expiresAt: result.expiresAt,
    snapshot: result.envelope.snapshot,
    document: renderContinuityDocument(result.envelope),
    source,
    configVersion,
    policyRevision: source.policyRevision,
    constraintsUsed: constraints,
  })
}

const SUSPEND_FIELDS = new Set([
  'projectKey', 'snapshotId', 'draft', 'now', 'configVersion',
  'policyConstraints', 'config', 'resourceRevision',
])

export function suspendContinuityAdapter(ctx, input) {
  checkInput(input, SUSPEND_FIELDS, 'sospensione continuità')
  const c = contextOf(ctx)
  const now = timeOf(input, c)
  const projectKey = input.projectKey ?? c.projectKey
  const policyView = policyViewAt(c, projectKey, now)
  const configVersion = configVersionOf(c, input)
  const resourceRevision = resourceRevisionOf(c, input)
  if (!isPlainObject(input.draft)) {
    fail('CONTINUITY_INVALID_FIELD', 'Bozza di continuità mancante')
  }
  const source = sourceFor(c, {
    projectKey, policyView, configVersion, resourceRevision, now,
  })
  const result = createContinuitySuspension({
    codexHome: c.codexHome,
    projectRoot: c.projectRoot,
    snapshotId: input.snapshotId ?? null,
    projectKey,
    draft: { ...input.draft, projectKey, source },
    now,
  })
  return compactView(ctx, {
    snapshotId: result.snapshotId,
    envelope: result.envelope,
    document: renderContinuityDocument(result.envelope),
    source,
  })
}

const PREPARE_FIELDS = new Set([
  'snapshotId', 'projectKey', 'expiresAt', 'resumeCode', 'now', 'configVersion',
  'policyConstraints', 'config', 'resourceRevision',
])

export function prepareContinuityAdapter(ctx, input) {
  checkInput(input, PREPARE_FIELDS, 'preparazione continuità')
  const c = contextOf(ctx)
  const now = timeOf(input, c)
  const loaded = loadContinuityStore({ codexHome: c.codexHome, projectRoot: c.projectRoot })
  const envelope = loaded.snapshots[input.snapshotId]
  if (!envelope) fail('CONTINUITY_NOT_FOUND', 'Snapshot di continuità inesistente')
  const projectKey = envelope.draft?.projectKey ?? envelope.snapshot?.projectKey
  if (input.projectKey && input.projectKey !== projectKey) {
    fail('CONTINUITY_SCOPE_MISMATCH', 'Snapshot di un altro progetto')
  }
  const result = prepareContinuityStore({
    codexHome: c.codexHome,
    projectRoot: c.projectRoot,
    snapshotId: input.snapshotId,
    expiresAt: input.expiresAt,
    resumeCode: input.resumeCode ?? null,
    now,
  })
  return compactView(ctx, {
    snapshotId: result.snapshotId,
    resumeCode: result.resumeCode,
    expiresAt: result.expiresAt,
    snapshot: result.envelope.snapshot,
    document: renderContinuityDocument(result.envelope),
    snapshotDigest: result.snapshotDigest,
  })
}

const RESUME_FIELDS = new Set([
  'code', 'projectKey', 'recipientRef', 'chatRef', 'observed', 'identity',
  'policyConstraints', 'config', 'configVersion', 'securityState',
  'resourceRevision', 'now',
])
const CLAIM_FIELDS = new Set([...RESUME_FIELDS, 'eventId'])

function resumeDenied(error) {
  const failure = publicFailure(error)
  return failure
}

export function previewContinuityResumeAdapter(ctx, input) {
  try {
    checkInput(input, RESUME_FIELDS, 'anteprima ripresa')
    const c = contextOf(ctx)
    const now = timeOf(input, c)
    const projectKey = input.projectKey ?? c.projectKey
    const chatRef = input.chatRef ?? null
    const recipientRef = input.recipientRef ?? chatRef
    const observed = rawObserved(input.observed ?? input.identity ?? null)
    const loaded = readContinuityByCode({
      codexHome: c.codexHome,
      projectRoot: c.projectRoot,
      code: input.code,
      projectKey,
      now,
    })
    const envelope = loaded.envelope
    const policyView = policyViewAt(c, projectKey, now)
    const constraints = constraintsOf(c, input)
    const configVersion = configVersionOf(c, input)
    const securityState = input.securityState ?? c.securityState ?? null
    const resourceRevision = resourceRevisionOf(c, input)
    const authorization = authorizeEnvelope(c, envelope, {
      observed,
      chatRef,
      policyConstraints: constraints,
      configVersion,
      securityState,
      resourceRevision,
      now,
      policyView,
    })
    const inspected = inspectContinuityByCode({
      codexHome: c.codexHome,
      projectRoot: c.projectRoot,
      code: input.code,
      projectKey,
      recipientRef,
      chatRef,
      identity: authorization.claimantIdentity,
      expectedSource: authorization.expectedSource,
      now,
    })
    const snapshot = envelope.snapshot
    return compactView(ctx, {
      ok: true,
      canClaim: inspected.canClaim,
      recoverable: inspected.recoverable,
      alreadyReconciled: inspected.alreadyReconciled,
      snapshotId: snapshot.snapshotId,
      status: inspected.status,
      expiresAt: snapshot.expiresAt,
      route: snapshot.supervisor.effective,
      configuredRoute: snapshot.supervisor.configured,
      snapshot,
      document: renderContinuityDocument(envelope),
      identity: publicIdentityCheck(authorization.identity),
      policy: { allowed: true, detail: authorization.policy.detail },
      pendingHelp: snapshot.pendingHelp,
      workers: snapshot.workers,
    })
  } catch (error) {
    return resumeDenied(error)
  }
}

export function claimContinuityResumeAdapter(ctx, input) {
  try {
    checkInput(input, CLAIM_FIELDS, 'presa in carico ripresa')
    const c = contextOf(ctx)
    const now = timeOf(input, c)
    const projectKey = input.projectKey ?? c.projectKey
    const chatRef = input.chatRef ?? null
    const recipientRef = input.recipientRef ?? chatRef
    const observed = rawObserved(input.observed ?? input.identity ?? null)
    const constraints = constraintsOf(c, input)
    const configVersion = configVersionOf(c, input)
    const securityState = input.securityState ?? c.securityState ?? null
    const resourceRevision = resourceRevisionOf(c, input)
    let authorization = null
    const eventId = input.eventId ?? `claim_${randomUUID()}`
    const result = claimContinuityStore({
      codexHome: c.codexHome,
      projectRoot: c.projectRoot,
      code: input.code,
      projectKey,
      recipientRef,
      chatRef,
      identity: claimantFromInput(observed),
      eventId,
      now,
      preAuthorize(envelope) {
        authorization = authorizeEnvelope(c, envelope, {
          observed,
          chatRef,
          policyConstraints: constraints,
          configVersion,
          securityState,
          resourceRevision,
          now,
        })
        return authorization.expectedSource
      },
    })
    let recordedWarning = null
    if (authorization?.identity) {
      try {
        recordedWarning = recordIdentityWarningStore({
          codexHome: c.codexHome,
          projectRoot: c.projectRoot,
          bucket: authorization.identity.bucket,
          warningKey: authorization.identity.observation.warningKey,
          now,
        })
      } catch {
        recordedWarning = null
      }
    }
    const snapshot = result.envelope.snapshot
    return compactView(ctx, {
      ok: true,
      claimed: true,
      recovered: result.recovered,
      eventId: result.eventId,
      idempotent: result.idempotent ?? false,
      snapshotId: snapshot.snapshotId,
      status: result.envelope.status,
      expiresAt: snapshot.expiresAt,
      route: snapshot.supervisor.effective,
      configuredRoute: snapshot.supervisor.configured,
      snapshot,
      document: renderContinuityDocument(result.envelope),
      identity: authorization?.identity
        ? {
          ...publicIdentityCheck(authorization.identity),
          emitWarning: recordedWarning
            ? recordedWarning.emit : authorization.identity.emitWarning,
        }
        : null,
      policy: { allowed: true, detail: authorization?.policy?.detail ?? null },
    })
  } catch (error) {
    raiseAdapted(error)
  }
}

function runIdsForSnapshot(snapshot) {
  const ids = new Set()
  for (const run of snapshot.runs) ids.add(run.runId)
  for (const help of snapshot.pendingHelp) ids.add(help.runId)
  return [...ids].sort()
}

function assistanceEvidenceFromState(state) {
  const controlState = state.control.state
  const terminal = state.control.terminal === true
  const runState = controlState === 'stopped'
    ? 'stopped'
    : controlState === 'ended'
      ? 'ended'
      : terminal ? 'terminal' : controlState
  return {
    runId: state.runId,
    state: runState,
    terminal,
    outcome: state.runOutcome?.outcome ?? null,
    help: Object.values(state.requests).map(request => ({
      helpId: request.helpId,
      status: request.status,
      deliveryState: request.delivery?.state ?? null,
      deliveryAttempt: request.delivery?.deliveryAttempt ?? 0,
      replyRecorded: request.reply !== null,
    })),
  }
}

function assistanceRunsForSnapshot(c, projectKey, snapshot) {
  return runIdsForSnapshot(snapshot).map(runId => {
    const events = loadAssistanceEvents({
      codexHome: c.codexHome,
      projectRoot: c.projectRoot,
      projectKey,
      runId,
    })
    const state = assistanceRunState(events, projectKey, runId, { recover: true })
    return assistanceEvidenceFromState(state)
  })
}

const RECONCILE_FIELDS = new Set([
  'snapshotId', 'owner', 'recipientRef', 'chatRef', 'observed', 'identity',
  'workerEvidence', 'timeResume', 'eventId', 'policyConstraints', 'config',
  'configVersion', 'securityState', 'resourceRevision', 'now',
])

export function reconcileContinuityResumeAdapter(ctx, input) {
  try {
    checkInput(input, RECONCILE_FIELDS, 'riconciliazione ripresa')
    const c = contextOf(ctx)
    const now = timeOf(input, c)
    const loaded = loadContinuityStore({ codexHome: c.codexHome, projectRoot: c.projectRoot })
    const envelope = loaded.snapshots[input.snapshotId]
    if (!envelope) fail('CONTINUITY_NOT_FOUND', 'Snapshot di continuità inesistente')
    const snapshot = envelope.snapshot
    if (!snapshot) fail('STALE_SNAPSHOT', 'Snapshot di continuità assente o non preparato')
    const projectKey = snapshot.projectKey
    const constraints = constraintsOf(c, input)
    const configVersion = configVersionOf(c, input)
    const securityState = input.securityState ?? c.securityState ?? null
    const rawOwner = input.owner
    let owner
    if (rawOwner !== undefined && rawOwner !== null) {
      if (!isPlainObject(rawOwner)) fail('CONTINUITY_INVALID_FIELD', 'Proprietario ripresa non valido')
      for (const key of Object.keys(rawOwner)) {
        if (!['recipientRef', 'chatRef', 'identity'].includes(key)) {
          fail('CONTINUITY_UNKNOWN_FIELD', `Campo sconosciuto nel proprietario: ${key}`)
        }
      }
      owner = {
        recipientRef: rawOwner.recipientRef ?? input.recipientRef,
        chatRef: rawOwner.chatRef ?? input.chatRef,
        identity: claimantFromInput(
          rawOwner.identity ?? input.observed ?? input.identity ?? null),
      }
    } else {
      owner = {
        recipientRef: input.recipientRef ?? input.chatRef,
        chatRef: input.chatRef,
        identity: claimantFromInput(input.observed ?? input.identity ?? null),
      }
    }
    const observation = observationFromClaimant(owner.identity, now)
    const checkPolicy = (currentEnvelope, policyView) => {
      const checked = evaluateSupervisorPolicy({
        observation,
        configuredRoute: currentEnvelope.snapshot.supervisor.configured,
        role: 'supervisor',
        risk: currentEnvelope.snapshot.risk,
        projectKey,
        constraints,
        trust: policyView.config.policy,
        now,
        requireIdentity: true,
      })
      if (!checked.allowed) {
        fail(checked.reason, policyMessage(checked), {
          action: policyAction(checked),
          detail: checked.detail,
        })
      }
      return checked
    }
    const initialPolicyView = policyViewAt(c, projectKey, now)
    const initialPolicy = checkPolicy(envelope, initialPolicyView)
    const identityCheck = observeInternal(c, {
      expected: snapshot.supervisor.effective,
      observed: owner.identity,
      chatRef: owner.chatRef,
      configVersion,
      securityState,
      now,
      persist: false,
      policyView: initialPolicyView,
    })
    const assistanceRuns = assistanceRunsForSnapshot(c, projectKey, snapshot)
    const eventId = input.eventId ?? `reconcile_${randomUUID()}`
    let latestPolicy = initialPolicy
    const result = reconcileContinuityStore({
      codexHome: c.codexHome,
      projectRoot: c.projectRoot,
      snapshotId: input.snapshotId,
      owner,
      workerEvidence: input.workerEvidence ?? [],
      assistanceRuns,
      timeResume: input.timeResume ?? [],
      eventId,
      now,
      preAuthorize(currentEnvelope) {
        const freshView = policyViewAt(c, projectKey, now)
        latestPolicy = checkPolicy(currentEnvelope, freshView)
      },
    })
    return compactView(ctx, {
      ok: true,
      idempotent: result.idempotent,
      snapshotId: input.snapshotId,
      status: result.envelope.status,
      reconciliation: result.reconciliation,
      document: renderContinuityDocument(result.envelope),
      identity: publicIdentityCheck(identityCheck),
      policy: { allowed: true, detail: latestPolicy.detail },
    })
  } catch (error) {
    raiseAdapted(error)
  }
}

const PREFERENCE_FIELDS = new Set([
  'mode', 'route', 'projectKey', 'chatRef', 'activityRef', 'preferenceId',
  'expiresAt', 'now',
])

export function setContinuityPreferenceAdapter(ctx, input) {
  try {
    checkInput(input, PREFERENCE_FIELDS, 'preferenza continuità')
    const c = contextOf(ctx)
    const now = timeOf(input, c)
    const projectKey = input.projectKey ?? c.projectKey
    if (input.mode === 'permanent') {
      const result = setPermanentPreferenceStore({
        codexHome: c.codexHome,
        projectRoot: c.projectRoot,
        route: routeInput(input.route),
        now,
      })
      return compactView(ctx, {
        ok: true,
        mode: 'permanent',
        route: input.route,
        preferences: result.preferences,
        changed: true,
        appliedToApp: false,
        requiresIdentityRecheck: false,
      })
    }
    if (!['activity', 'session'].includes(input.mode)) {
      fail('CONTINUITY_INVALID_FIELD', 'Modalità preferenza non valida')
    }
    const preferenceId = input.preferenceId ?? `pref_${randomUUID()}`
    const result = setTemporaryPreferenceStore({
      codexHome: c.codexHome,
      projectRoot: c.projectRoot,
      preferenceId,
      mode: input.mode,
      projectKey,
      chatRef: input.chatRef ?? null,
      activityRef: input.activityRef ?? null,
      route: routeInput(input.route),
      expiresAt: input.expiresAt ?? null,
      now,
    })
    return compactView(ctx, {
      ok: true,
      mode: input.mode,
      preferenceId,
      projectKey,
      route: input.route,
      expiresAt: input.expiresAt ?? null,
      preferences: result.preferences,
      changed: true,
      appliedToApp: false,
      requiresIdentityRecheck: false,
    })
  } catch (error) {
    raiseAdapted(error)
  }
}

const RESOLVE_FIELDS = new Set([
  'projectKey', 'chatRef', 'activityRef', 'activityEnded', 'now', 'persist',
])

export function resolveContinuityPreferenceAdapter(ctx, input = {}) {
  try {
    checkInput(input, RESOLVE_FIELDS, 'risoluzione preferenza continuità')
    const c = contextOf(ctx)
    const now = timeOf(input, c)
    const projectKey = input.projectKey ?? c.projectKey
    const result = resolvePreferenceStore({
      codexHome: c.codexHome,
      projectRoot: c.projectRoot,
      projectKey,
      chatRef: input.chatRef ?? null,
      activityRef: input.activityRef ?? null,
      activityEnded: input.activityEnded === true,
      persist: input.persist !== false,
      now,
    })
    return compactView(ctx, {
      ok: true,
      changed: result.changed,
      resolution: result.resolution,
      preferences: result.preferences,
    })
  } catch (error) {
    raiseAdapted(error)
  }
}

const REVOKE_PREFERENCE_FIELDS = new Set(['preferenceId', 'now'])

export function revokeContinuityPreferenceAdapter(ctx, input = {}) {
  try {
    checkInput(input, REVOKE_PREFERENCE_FIELDS, 'revoca preferenza continuità')
    const c = contextOf(ctx)
    const now = timeOf(input, c)
    const result = revokeTemporaryPreferenceStore({
      codexHome: c.codexHome,
      projectRoot: c.projectRoot,
      preferenceId: input.preferenceId ?? null,
      now,
    })
    return compactView(ctx, {
      ok: true,
      changed: result.changed,
      revoked: result.revoked,
      requiresIdentityRecheck: result.requiresIdentityRecheck,
      preferences: result.preferences,
    })
  } catch (error) {
    raiseAdapted(error)
  }
}

const OPEN_SEGMENT_FIELDS = new Set([
  'segmentId', 'projectKey', 'snapshotId', 'chatRef', 'route', 'startedAt', 'now',
])

export function openContinuitySegmentAdapter(ctx, input) {
  try {
    checkInput(input, OPEN_SEGMENT_FIELDS, 'apertura segmento supervisione')
    const c = contextOf(ctx)
    const startedAt = input.startedAt ?? timeOf(input, c)
    const result = openSupervisionSegmentStore({
      codexHome: c.codexHome,
      projectRoot: c.projectRoot,
      segmentId: input.segmentId ?? `seg_${randomUUID()}`,
      projectKey: input.projectKey ?? c.projectKey,
      snapshotId: input.snapshotId ?? null,
      chatRef: input.chatRef ?? null,
      route: routeInput(input.route),
      startedAt,
      now: timeOf(input, c),
    })
    return compactView(ctx, {
      ok: true,
      segment: result.segment,
      summary: summarizeSupervisionSegments(result.state.segments),
    })
  } catch (error) {
    raiseAdapted(error)
  }
}

const CLOSE_SEGMENT_FIELDS = new Set([
  'segmentId', 'endedAt', 'tokens', 'cost', 'outcome', 'now',
])

export function closeContinuitySegmentAdapter(ctx, input) {
  try {
    checkInput(input, CLOSE_SEGMENT_FIELDS, 'chiusura segmento supervisione')
    const c = contextOf(ctx)
    const endedAt = input.endedAt ?? timeOf(input, c)
    const result = closeSupervisionSegmentStore({
      codexHome: c.codexHome,
      projectRoot: c.projectRoot,
      segmentId: input.segmentId,
      endedAt,
      tokens: input.tokens ?? null,
      cost: input.cost ?? null,
      outcome: input.outcome ?? 'completed',
      now: timeOf(input, c),
    })
    return compactView(ctx, {
      ok: true,
      segment: result.segment,
      summary: summarizeSupervisionSegments(result.state.segments),
    })
  } catch (error) {
    raiseAdapted(error)
  }
}

export function readContinuitySnapshotAdapter(ctx, input) {
  checkInput(input, new Set(['snapshotId']), 'lettura snapshot continuità')
  const c = contextOf(ctx)
  const state = loadContinuityStore({ codexHome: c.codexHome, projectRoot: c.projectRoot })
  const envelope = state.snapshots[input.snapshotId]
  if (!envelope) fail('CONTINUITY_NOT_FOUND', 'Snapshot di continuità inesistente')
  return compactView(ctx, {
    ok: true,
    snapshotId: envelope.snapshotId,
    status: envelope.status,
    envelope,
    document: renderContinuityDocument(envelope),
  })
}

export function stopContinuityAdapter(ctx, input) {
  checkInput(input, new Set(['snapshotId', 'reason', 'now']), 'arresto continuità')
  const c = contextOf(ctx)
  const result = stopContinuityStore({
    codexHome: c.codexHome,
    projectRoot: c.projectRoot,
    snapshotId: input.snapshotId,
    reason: input.reason ?? 'terminal',
    now: timeOf(input, c),
  })
  return compactView(ctx, { ok: true, changed: result.changed, envelope: result.envelope })
}

export function expireContinuityAdapter(ctx, input = {}) {
  checkInput(input, new Set(['now']), 'scadenza continuità')
  const c = contextOf(ctx)
  const result = expireContinuityStore({
    codexHome: c.codexHome,
    projectRoot: c.projectRoot,
    now: timeOf(input, c),
  })
  return compactView(ctx, { ok: true, changed: result.changed, expiredIds: result.expiredIds ?? [] })
}

export function revokeContinuityCodeAdapter(ctx, input) {
  try {
    checkInput(input, new Set(['code', 'now']), 'revoca codice continuità')
    const c = contextOf(ctx)
    const result = revokeContinuityCodeStore({
      codexHome: c.codexHome,
      projectRoot: c.projectRoot,
      code: input.code,
      now: timeOf(input, c),
    })
    return compactView(ctx, {
      ok: true,
      changed: result.changed,
      revoked: result.revoked,
      reason: result.reason ?? null,
    })
  } catch (error) {
    raiseAdapted(error)
  }
}

export function continuityAdapterStatus(ctx) {
  const c = contextOf(ctx)
  const state = loadContinuityStore({ codexHome: c.codexHome, projectRoot: c.projectRoot })
  const statusCounts = {
    suspended: 0, prepared: 0, claimed: 0, reconciled: 0, stopped: 0, expired: 0,
  }
  for (const envelope of Object.values(state.snapshots)) statusCounts[envelope.status] += 1
  const codes = Object.values(state.codes)
  const preferences = state.preferences
  return compactView(ctx, {
    schemaVersion: state.schemaVersion,
    revision: state.revision,
    updatedAt: state.updatedAt,
    snapshots: {
      total: Object.keys(state.snapshots).length,
      byStatus: statusCounts,
    },
    codes: {
      total: codes.length,
      unused: codes.filter(code => code.usedAt === null && code.revokedAt === null).length,
      used: codes.filter(code => code.usedAt !== null).length,
      revoked: codes.filter(code => code.revokedAt !== null).length,
    },
    preferences: {
      revision: preferences.revision,
      permanent: preferences.permanent
        ? { route: preferences.permanent.route, updatedAt: preferences.permanent.updatedAt }
        : null,
      temporary: preferences.temporary
        ? {
          preferenceId: preferences.temporary.preferenceId,
          mode: preferences.temporary.mode,
          projectKey: preferences.temporary.projectKey,
          route: preferences.temporary.route,
          expiresAt: preferences.temporary.expiresAt,
        } : null,
      lastRevokedAt: preferences.lastRevokedAt,
    },
    segments: summarizeSupervisionSegments(state.segments),
    identityWarnings: Object.keys(state.identityWarnings).length,
  })
}

export {
  continuityConfigVersion,
  policyConstraintsFromStatus,
  evaluateSupervisorPolicy,
}
