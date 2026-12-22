// Pure H1/H2 assistance protocol for UX-07.
//
// Events carry only enumerated operational metadata. Free text, prompts, logs,
// credentials and personal paths are rejected by the closed field schema.
// Reducers are deterministic and keep the existing engine optimistic revision
// as the single authority for H numbering and reply decisions.

import { createHash } from 'node:crypto'

export const ASSISTANCE_SCHEMA_VERSION = 1
export const ASSISTANCE_REASONS = Object.freeze([
  'permissions', 'environment', 'ambiguous_requirement', 'technical_error',
  'insufficient_proof', 'other', 'unknown',
])
export const ASSISTANCE_CHANNELS = Object.freeze([
  'send_message', 'followup_task', 'final_response',
])
export const ASSISTANCE_DELIVERY_STATES = Object.freeze([
  'accepted', 'error', 'confirmed', 'unknown',
])
export const ASSISTANCE_APPLICATION_STATES = Object.freeze([
  'verified', 'not_verified', 'unknown', 'abandoned',
])
export const ASSISTANCE_ENGINE_ACTIONS = Object.freeze([
  'resume', 'replace', 'takeover', 'blocked', 'guide',
])
export const ASSISTANCE_RUN_OUTCOMES = Object.freeze([
  'verified', 'failed', 'blocked', 'takeover', 'cancelled', 'unavailable',
  'incomplete', 'review_rejected',
])
export const ASSISTANCE_CONTROLS = Object.freeze([
  'start', 'pause', 'resume_time', 'resume', 'replace', 'stop', 'end',
])
export const ASSISTANCE_PROVENANCE = Object.freeze([
  'host', 'worker', 'supervisor', 'engine', 'import', 'cli',
])
export const ASSISTANCE_EVENT_TYPES = Object.freeze([
  'help_requested', 'reply_recorded', 'delivery_attempted', 'delivery_result',
  'application_recorded', 'run_control', 'run_outcome',
])

const PHASE_BY_TYPE = Object.freeze({
  help_requested: 'help',
  reply_recorded: 'reply',
  delivery_attempted: 'delivery',
  delivery_result: 'transport',
  application_recorded: 'application',
  run_control: 'control',
  run_outcome: 'outcome',
})
const PHASE_RANK = Object.freeze({
  control: 0,
  help: 1,
  reply: 2,
  delivery: 3,
  transport: 4,
  application: 5,
  outcome: 6,
})
const EVENT_FIELDS = new Set([
  'schemaVersion', 'eventId', 'projectKey', 'runId', 'helpId', 'phase',
  'type', 'at', 'attempt', 'deliveryAttempt', 'requesterRef', 'recipientRef',
  'supervisorRef', 'role', 'model', 'provider', 'effort', 'reason', 'blocking',
  'channel', 'deliveryState', 'engineAction', 'applicationState', 'outcome',
  'control', 'provenance', 'tokens', 'cost', 'linkedIds',
])
const LINK_FIELDS = new Set([
  'smartDecisionId', 'campaignId', 'segmentId', 'workerRef', 'reviewId',
])
const COST_FIELDS = new Set(['currency', 'amountMinor'])
const ROLES = new Set(['worker', 'reviewer', 'supervisor'])
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/
const HELP_RE = /^H[1-9]\d{0,5}$/
const MODEL_RE = /^(?:[A-Za-z0-9][A-Za-z0-9._-]{0,63}\/)?[A-Za-z0-9][A-Za-z0-9_.:+-]{0,127}$/
const PROVIDER_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const EFFORT_RE = /^[a-z][a-z0-9_-]{0,31}$/
const UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
const CURRENCY_RE = /^[A-Z]{3}$/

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
  if (!isPlainObject(value)) fail('ASSISTANCE_INVALID_FIELD', `${label} non valido`)
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) fail('ASSISTANCE_UNKNOWN_FIELD', `Campo sconosciuto in ${label}`)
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

function normalizeString(value, key, regex, label, { optional = true } = {}) {
  if (value === undefined || value === null) {
    if (optional) return null
    fail('ASSISTANCE_MISSING_FIELD', `${key} obbligatorio in ${label}`)
  }
  if (typeof value !== 'string' || !regex.test(value)) {
    fail('ASSISTANCE_INVALID_FIELD', `${key} non valido in ${label}`)
  }
  return value
}

function normalizeEnum(value, key, values, label, { optional = true } = {}) {
  if (value === undefined || value === null) {
    if (optional) return null
    fail('ASSISTANCE_MISSING_FIELD', `${key} obbligatorio in ${label}`)
  }
  const valid = values instanceof Set ? values.has(value) : values.includes(value)
  if (!valid) fail('ASSISTANCE_INVALID_FIELD', `${key} non valido in ${label}`)
  return value
}

function normalizeOptionalInteger(value, key, label, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (value === undefined || value === null) return null
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    fail('ASSISTANCE_INVALID_FIELD', `${key} non valido in ${label}`)
  }
  return value
}

function normalizeTimestamp(value, key, label, { optional = false } = {}) {
  if (value === undefined || value === null) {
    if (optional) return null
    fail('ASSISTANCE_MISSING_FIELD', `${key} obbligatorio in ${label}`)
  }
  if (typeof value !== 'string' || !UTC_RE.test(value)
      || !Number.isFinite(Date.parse(value))
      || new Date(value).toISOString() !== value) {
    fail('ASSISTANCE_INVALID_FIELD', `${key} UTC non valido in ${label}`)
  }
  return value
}

function normalizeLinkedIds(value) {
  if (value === undefined || value === null) return null
  checkFields(value, LINK_FIELDS, 'linkedIds')
  const linked = {}
  for (const key of LINK_FIELDS) {
    if (!has(value, key) || value[key] === undefined || value[key] === null) continue
    linked[key] = normalizeString(value[key], key, ID_RE, 'linkedIds', { optional: false })
  }
  return linked
}

function normalizeCost(value) {
  if (value === undefined || value === null) return null
  checkFields(value, COST_FIELDS, 'cost')
  if (typeof value.currency !== 'string' || !CURRENCY_RE.test(value.currency)) {
    fail('ASSISTANCE_INVALID_FIELD', 'Valuta del costo non valida')
  }
  if (!Number.isSafeInteger(value.amountMinor) || value.amountMinor < 0) {
    fail('ASSISTANCE_INVALID_FIELD', 'Importo del costo non valido')
  }
  return { currency: value.currency, amountMinor: value.amountMinor }
}

function optionalProcessRef(value, key) {
  // Process identifiers are optional and never free text or paths.
  if (value === undefined || value === null) return null
  return normalizeString(value, key, ID_RE, 'riferimento processo', { optional: false })
}

export function normalizeAssistanceEvent(value) {
  checkFields(value, EVENT_FIELDS, 'evento assistenza')
  if (has(value, 'schemaVersion') && value.schemaVersion !== ASSISTANCE_SCHEMA_VERSION) {
    fail('ASSISTANCE_UNSUPPORTED_SCHEMA', 'Versione schema assistenza non supportata')
  }
  const type = normalizeEnum(value.type, 'type', ASSISTANCE_EVENT_TYPES, 'evento', { optional: false })
  const phase = normalizeEnum(value.phase, 'phase',
    Object.values(PHASE_BY_TYPE), 'evento', { optional: false })
  if (PHASE_BY_TYPE[type] !== phase) {
    fail('ASSISTANCE_PHASE_MISMATCH', 'Fase assistenza incoerente con il tipo di evento')
  }
  const helpId = normalizeString(value.helpId, 'helpId', HELP_RE, 'evento')
  if (!['control', 'outcome'].includes(phase) && helpId === null) {
    fail('ASSISTANCE_MISSING_FIELD', 'helpId obbligatorio per gli eventi di assistenza')
  }
  const event = {
    schemaVersion: ASSISTANCE_SCHEMA_VERSION,
    eventId: normalizeString(value.eventId, 'eventId', ID_RE, 'evento', { optional: false }),
    projectKey: normalizeString(value.projectKey, 'projectKey', ID_RE, 'evento', { optional: false }),
    runId: normalizeString(value.runId, 'runId', ID_RE, 'evento', { optional: false }),
    helpId,
    phase,
    type,
    at: normalizeTimestamp(value.at, 'at', 'evento'),
    attempt: normalizeOptionalInteger(value.attempt, 'attempt', 'evento'),
    deliveryAttempt: normalizeOptionalInteger(value.deliveryAttempt, 'deliveryAttempt', 'evento'),
    requesterRef: optionalProcessRef(value.requesterRef, 'requesterRef'),
    recipientRef: optionalProcessRef(value.recipientRef, 'recipientRef'),
    supervisorRef: optionalProcessRef(value.supervisorRef, 'supervisorRef'),
    role: normalizeEnum(value.role, 'role', ROLES, 'evento'),
    model: normalizeString(value.model, 'model', MODEL_RE, 'evento'),
    provider: normalizeString(value.provider, 'provider', PROVIDER_RE, 'evento'),
    effort: normalizeString(value.effort, 'effort', EFFORT_RE, 'evento'),
    reason: normalizeEnum(value.reason, 'reason', ASSISTANCE_REASONS, 'evento'),
    blocking: null,
    channel: null,
    deliveryState: null,
    engineAction: null,
    applicationState: null,
    outcome: null,
    control: null,
    provenance: normalizeEnum(value.provenance, 'provenance', ASSISTANCE_PROVENANCE, 'evento')
      ?? 'engine',
    tokens: normalizeOptionalInteger(value.tokens, 'tokens', 'evento', { min: 0 }),
    cost: normalizeCost(value.cost),
    linkedIds: normalizeLinkedIds(value.linkedIds),
  }
  if (has(value, 'blocking') && value.blocking !== undefined && value.blocking !== null) {
    if (typeof value.blocking !== 'boolean') {
      fail('ASSISTANCE_INVALID_FIELD', 'blocking deve essere booleano o null')
    }
    event.blocking = value.blocking
  }
  if (type === 'help_requested') {
    event.reason = event.reason ?? 'unknown'
  }
  if (type === 'reply_recorded') {
    event.engineAction = normalizeEnum(value.engineAction, 'engineAction',
      ASSISTANCE_ENGINE_ACTIONS, 'risposta assistenza', { optional: false })
  }
  if (type === 'delivery_attempted' || type === 'delivery_result') {
    event.deliveryAttempt = event.deliveryAttempt ?? 1
  }
  if (type === 'delivery_attempted') {
    event.channel = normalizeEnum(value.channel, 'channel',
      ASSISTANCE_CHANNELS, 'consegna assistenza', { optional: false })
    if (!event.recipientRef) {
      fail('ASSISTANCE_MISSING_FIELD', 'recipientRef obbligatorio per un tentativo di consegna')
    }
  }
  if (type === 'delivery_result') {
    event.deliveryState = normalizeEnum(value.deliveryState, 'deliveryState',
      ASSISTANCE_DELIVERY_STATES, 'esito trasporto', { optional: false })
  }
  if (type === 'application_recorded') {
    event.applicationState = normalizeEnum(value.applicationState, 'applicationState',
      ASSISTANCE_APPLICATION_STATES, 'applicazione assistenza', { optional: false })
  }
  if (type === 'run_control') {
    event.control = normalizeEnum(value.control, 'control',
      ASSISTANCE_CONTROLS, 'controllo run', { optional: false })
  }
  if (type === 'run_outcome') {
    event.outcome = normalizeEnum(value.outcome, 'outcome',
      ASSISTANCE_RUN_OUTCOMES, 'esito run', { optional: false })
  }
  return event
}

export function assistanceEventKey(event) {
  const normalized = normalizeAssistanceEvent(event)
  return [
    normalized.projectKey,
    normalized.runId,
    normalized.helpId ?? '-',
    normalized.phase,
    normalized.eventId,
  ].join('|')
}

export function helpOrdinal(helpId) {
  if (typeof helpId !== 'string' || !HELP_RE.test(helpId)) {
    fail('ASSISTANCE_INVALID_FIELD', 'ID richiesta assistenza non valido')
  }
  return Number(helpId.slice(1))
}

export function emptyAssistanceState(projectKey = null, runId = null) {
  return {
    schemaVersion: ASSISTANCE_SCHEMA_VERSION,
    projectKey,
    runId,
    control: {
      state: 'running',
      pausedAt: null,
      stoppedAt: null,
      terminal: false,
      resumeCount: 0,
      replacementCount: 0,
      lastResume: null,
    },
    helpCount: 0,
    openHelpId: null,
    lastHelpId: null,
    requests: {},
    runOutcome: null,
    events: [],
  }
}

function assertRunActive(state, event) {
  if (state.control.terminal) fail('ASSISTANCE_RUN_TERMINAL', 'Run assistito già concluso')
  if (['stop', 'end'].includes(state.control.state)) {
    fail('ASSISTANCE_RUN_TERMINAL', 'Run assistito terminato')
  }
  if (state.control.state === 'paused'
      && !(event.type === 'run_control' && event.control === 'resume_time')) {
    fail('ASSISTANCE_RUN_PAUSED', 'Run assistito in pausa')
  }
}

function applyRunControl(state, event) {
  if (event.control === 'start') {
    if (state.events.length > 0) {
      fail('ASSISTANCE_INVALID_STATE', 'Avvio run assistito non valido')
    }
    state.control.state = 'running'
    return
  }
  if (event.control === 'pause') {
    if (state.control.terminal) fail('ASSISTANCE_RUN_TERMINAL', 'Run assistito già concluso')
    if (state.control.state === 'paused') fail('ASSISTANCE_ALREADY_PAUSED', 'Run già in pausa')
    state.control.state = 'paused'
    state.control.pausedAt = event.at
    return
  }
  if (event.control === 'resume_time' || event.control === 'resume') {
    if (state.control.state !== 'paused') {
      fail('ASSISTANCE_NOT_PAUSED', 'Ripresa assistita senza pausa')
    }
    state.control.state = 'running'
    state.control.pausedAt = null
    state.control.resumeCount += 1
    state.control.lastResume = { control: event.control, at: event.at, eventId: event.eventId }
    return
  }
  if (event.control === 'replace') {
    if (state.control.terminal) fail('ASSISTANCE_RUN_TERMINAL', 'Run assistito già concluso')
    if (state.control.state === 'paused') fail('ASSISTANCE_RUN_PAUSED', 'Run assistito in pausa')
    if (state.openHelpId !== null) {
      const request = state.requests[state.openHelpId]
      if (request) {
        request.replacement = true
        request.status = 'replaced'
        request.closedBy = 'replace'
      }
      state.openHelpId = null
    } else if (state.lastHelpId !== null && state.requests[state.lastHelpId]) {
      state.requests[state.lastHelpId].replacement = true
    }
    state.control.replacementCount = (state.control.replacementCount ?? 0) + 1
    return
  }
  if (event.control === 'stop' || event.control === 'end') {
    if (state.control.terminal) fail('ASSISTANCE_RUN_TERMINAL', 'Run assistito già concluso')
    state.control.state = event.control === 'stop' ? 'stopped' : 'ended'
    state.control.stoppedAt = event.at
    state.control.terminal = true
    if (state.openHelpId !== null) {
      const request = state.requests[state.openHelpId]
      if (request && !['applied_verified', 'delivered'].includes(request.status)) {
        request.status = 'abandoned'
        request.closedBy = event.control
      }
      state.openHelpId = null
    }
    return
  }
  fail('ASSISTANCE_INVALID_FIELD', 'Controllo run non valido')
}

function applyHelpRequested(state, event) {
  assertRunActive(state, event)
  if (state.openHelpId !== null) fail('ASSISTANCE_PENDING_EXISTS', 'Esiste già una richiesta aperta')
  const expected = state.helpCount + 1
  const current = helpOrdinal(event.helpId)
  if (current !== expected) fail('ASSISTANCE_OUT_OF_ORDER', 'ID richiesta assistenza fuori ordine')
  const request = {
    helpId: event.helpId,
    status: 'requested',
    request: {
      eventId: event.eventId,
      at: event.at,
      attempt: event.attempt,
      requesterRef: event.requesterRef,
      role: event.role,
      model: event.model,
      provider: event.provider,
      effort: event.effort,
      reason: event.reason,
      blocking: event.blocking,
      provenance: event.provenance,
    },
    reply: null,
    delivery: null,
    deliveryAttempts: [],
    application: null,
    replacement: false,
    closedBy: null,
  }
  state.requests[event.helpId] = request
  state.helpCount = current
  state.lastHelpId = event.helpId
  state.openHelpId = event.helpId
}

function applyReply(state, event) {
  assertRunActive(state, event)
  const request = state.requests[event.helpId]
  if (!request) fail('ASSISTANCE_OUT_OF_ORDER', 'Risposta senza richiesta')
  if (state.openHelpId !== event.helpId) {
    fail('ASSISTANCE_OUT_OF_ORDER', 'Risposta fuori ordine o richiesta non aperta')
  }
  if (request.reply !== null) fail('ASSISTANCE_DUPLICATE_REPLY', 'Risposta già registrata')
  request.reply = {
    eventId: event.eventId,
    at: event.at,
    action: event.engineAction,
    supervisorRef: event.supervisorRef,
    reason: event.reason,
    provenance: event.provenance,
  }
  if (event.engineAction === 'takeover' || event.engineAction === 'blocked') {
    request.status = event.engineAction === 'takeover' ? 'takeover' : 'blocked'
    request.closedBy = event.engineAction
    state.openHelpId = null
  } else {
    request.status = 'replied'
    request.replacement = event.engineAction === 'replace'
  }
}

function applyDeliveryAttempt(state, event) {
  assertRunActive(state, event)
  const request = state.requests[event.helpId]
  if (!request) fail('ASSISTANCE_OUT_OF_ORDER', 'Consegna senza richiesta')
  if (request.reply === null) fail('ASSISTANCE_REPLY_REQUIRED', 'Consegna prima della risposta')
  if (['takeover', 'blocked', 'applied_verified', 'abandoned'].includes(request.status)) {
    fail('ASSISTANCE_INVALID_STATE', 'Richiesta assistenza già chiusa')
  }
  const previous = request.delivery
  if (previous) {
    if (['attempted', 'accepted'].includes(previous.state)) {
      fail('ASSISTANCE_DELIVERY_IN_FLIGHT', 'Consegna già in corso: riconciliare')
    }
    if (previous.state === 'confirmed') {
      fail('ASSISTANCE_ALREADY_CONFIRMED', 'Consegna già confermata')
    }
    if (previous.state === 'unknown') {
      fail('ASSISTANCE_DELIVERY_UNCERTAIN', 'Esito della consegna incerto: riconciliare prima di reinviare')
    }
    if (event.deliveryAttempt <= previous.deliveryAttempt) {
      fail('ASSISTANCE_OUT_OF_ORDER', 'Nuovo tentativo di consegna non progressivo')
    }
  } else if (event.deliveryAttempt !== 1) {
    fail('ASSISTANCE_OUT_OF_ORDER', 'Il primo tentativo di consegna deve essere 1')
  }
  request.delivery = {
    deliveryAttempt: event.deliveryAttempt,
    channel: event.channel,
    recipientRef: event.recipientRef,
    requesterRef: event.requesterRef,
    state: 'attempted',
    at: event.at,
    provenance: event.provenance,
    reconciled: false,
  }
  request.deliveryAttempts.push({ ...request.delivery })
  request.status = 'delivery_attempted'
}

function updateLatestDeliveryAttempt(request, patch) {
  const current = request.deliveryAttempts.at(-1)
  if (!current || current.deliveryAttempt !== request.delivery.deliveryAttempt) return
  Object.assign(current, patch)
}

function applyDeliveryResult(state, event) {
  assertRunActive(state, event)
  const request = state.requests[event.helpId]
  if (!request || request.reply === null) {
    fail('ASSISTANCE_OUT_OF_ORDER', 'Esito trasporto senza risposta')
  }
  const current = request.delivery
  if (!current) fail('ASSISTANCE_OUT_OF_ORDER', 'Esito trasporto senza tentativo')
  if (current.deliveryAttempt !== event.deliveryAttempt) {
    fail('ASSISTANCE_OUT_OF_ORDER', 'Esito trasporto per un tentativo diverso')
  }
  if (current.state === 'confirmed') {
    fail('ASSISTANCE_ALREADY_CONFIRMED', 'Esito trasporto già confermato')
  }
  if (current.state === 'error') {
    fail('ASSISTANCE_INVALID_STATE', 'Tentativo di consegna già chiuso con errore')
  }
  if (event.deliveryState === 'accepted' && current.state !== 'attempted') {
    fail('ASSISTANCE_OUT_OF_ORDER', 'Accettazione fuori ordine')
  }
  if (current.state === 'unknown'
      && !['confirmed', 'error'].includes(event.deliveryState)) {
    fail('ASSISTANCE_DELIVERY_UNCERTAIN', 'Riconciliare prima di aggiornare una consegna incerta')
  }
  if (current.state === 'accepted' && event.deliveryState === 'accepted') {
    fail('ASSISTANCE_OUT_OF_ORDER', 'Accettazione già registrata')
  }
  const reconciled = current.state === 'unknown'
  current.state = event.deliveryState
  current.resultAt = event.at
  current.resultEventId = event.eventId
  current.reconciled = reconciled
  updateLatestDeliveryAttempt(request, {
    state: event.deliveryState,
    resultAt: event.at,
    resultEventId: event.eventId,
    reconciled,
  })
  if (event.deliveryState === 'confirmed') {
    request.status = 'delivered'
    if (state.openHelpId === event.helpId) state.openHelpId = null
  } else if (event.deliveryState === 'unknown') {
    request.status = 'delivery_unknown'
  } else if (event.deliveryState === 'accepted') {
    request.status = 'delivery_accepted'
  } else if (event.deliveryState === 'error') {
    request.status = 'delivery_error'
  }
}

function applyApplication(state, event) {
  assertRunActive(state, event)
  const request = state.requests[event.helpId]
  if (!request) fail('ASSISTANCE_OUT_OF_ORDER', 'Applicazione senza richiesta')
  if (request.application?.state === 'verified') {
    fail('ASSISTANCE_APPLICATION_DUPLICATE', 'Applicazione già verificata')
  }
  if (event.applicationState === 'verified'
      && request.delivery?.state !== 'confirmed') {
    fail('ASSISTANCE_DELIVERY_REQUIRED', 'Serve una consegna confermata per l’applicazione')
  }
  request.application = {
    eventId: event.eventId,
    at: event.at,
    state: event.applicationState,
    provenance: event.provenance,
  }
  if (event.applicationState === 'verified') {
    request.status = 'applied_verified'
    if (state.openHelpId === event.helpId) state.openHelpId = null
  } else if (event.applicationState === 'abandoned') {
    request.status = 'abandoned'
    if (state.openHelpId === event.helpId) state.openHelpId = null
  } else {
    request.status = 'applied_not_verified'
  }
}

function applyRunOutcome(state, event) {
  if (state.control.terminal) fail('ASSISTANCE_RUN_TERMINAL', 'Run assistito già concluso')
  state.control.terminal = true
  state.control.state = 'terminal'
  state.runOutcome = { eventId: event.eventId, at: event.at, outcome: event.outcome }
  if (state.openHelpId !== null) {
    const request = state.requests[state.openHelpId]
    if (request && !['applied_verified', 'delivered'].includes(request.status)) {
      request.status = 'run_terminal'
      request.closedBy = 'run_outcome'
    }
    state.openHelpId = null
  }
}

function applyAssistanceEvent(state, event) {
  if (state.projectKey !== null && state.projectKey !== event.projectKey) {
    fail('ASSISTANCE_SCOPE_MISMATCH', 'Evento per un altro progetto')
  }
  if (state.runId !== null && state.runId !== event.runId) {
    fail('ASSISTANCE_SCOPE_MISMATCH', 'Evento per un altro run')
  }
  state.projectKey = event.projectKey
  state.runId = event.runId
  if (event.type === 'run_control') {
    applyRunControl(state, event)
  } else if (event.type === 'run_outcome') {
    applyRunOutcome(state, event)
  } else {
    assertRunActive(state, event)
    if (event.type === 'help_requested') applyHelpRequested(state, event)
    else if (event.type === 'reply_recorded') applyReply(state, event)
    else if (event.type === 'delivery_attempted') applyDeliveryAttempt(state, event)
    else if (event.type === 'delivery_result') applyDeliveryResult(state, event)
    else if (event.type === 'application_recorded') applyApplication(state, event)
    else fail('ASSISTANCE_INVALID_FIELD', 'Tipo evento assistenza sconosciuto')
  }
  state.events.push(event.eventId)
}

export function reduceAssistanceEvent(state, rawEvent) {
  const event = normalizeAssistanceEvent(rawEvent)
  if (state.events.includes(event.eventId)) return structuredClone(state)
  const next = structuredClone(state)
  applyAssistanceEvent(next, event)
  return next
}

function eventSort(left, right) {
  const byTime = Date.parse(left.at) - Date.parse(right.at)
  if (byTime !== 0) return byTime
  return PHASE_RANK[left.phase] - PHASE_RANK[right.phase]
}

export function projectAssistance(rawEvents = [], { strict = false } = {}) {
  if (!Array.isArray(rawEvents)) fail('ASSISTANCE_INVALID_FIELD', 'Elenco eventi assistenza non valido')
  const byId = new Map()
  const normalized = []
  for (const raw of rawEvents) {
    const event = normalizeAssistanceEvent(raw)
    const fingerprint = canonicalJson(event)
    const idKey = `${event.projectKey}|${event.eventId}`
    if (byId.has(idKey)) {
      if (byId.get(idKey) !== fingerprint) {
        fail('ASSISTANCE_ID_CONFLICT', 'ID evento assistenza riutilizzato con contenuto diverso')
      }
      continue
    }
    byId.set(idKey, fingerprint)
    normalized.push(event)
  }
  normalized.sort(eventSort)
  const states = new Map()
  const rejections = []
  for (const event of normalized) {
    const key = `${event.projectKey}|${event.runId}`
    const state = states.get(key) ?? emptyAssistanceState(event.projectKey, event.runId)
    try {
      const next = structuredClone(state)
      applyAssistanceEvent(next, event)
      states.set(key, next)
    } catch (error) {
      if (strict) throw error
      rejections.push({ eventId: event.eventId, code: error.code ?? 'ASSISTANCE_INVALID_STATE' })
    }
  }
  return {
    schemaVersion: ASSISTANCE_SCHEMA_VERSION,
    runs: [...states.values()],
    rejections,
    events: normalized,
  }
}

export function recoverAssistanceState(rawState) {
  const state = structuredClone(rawState)
  for (const request of Object.values(state.requests ?? {})) {
    const delivery = request.delivery
    if (delivery && ['attempted', 'accepted'].includes(delivery.state)) {
      delivery.state = 'unknown'
      delivery.recovered = true
      request.status = 'delivery_unknown'
      const latest = request.deliveryAttempts?.at(-1)
      if (latest?.deliveryAttempt === delivery.deliveryAttempt) {
        latest.state = 'unknown'
        latest.recovered = true
      }
    }
  }
  return state
}

export function planDelivery({ workerActive, supportsFollowup = false, hasIntermediateChannel = true } = {}) {
  if (typeof workerActive !== 'boolean') {
    fail('ASSISTANCE_INVALID_FIELD', 'Stato del worker non valido')
  }
  if (hasIntermediateChannel && workerActive) {
    return { channel: 'send_message', spawn: false, existingWorker: true }
  }
  if (hasIntermediateChannel && supportsFollowup) {
    return { channel: 'followup_task', spawn: false, existingWorker: true }
  }
  return { channel: 'final_response', spawn: false, existingWorker: true }
}

export function applyTimeResume(limits, authorization) {
  if (!isPlainObject(limits)) fail('ASSISTANCE_INVALID_FIELD', 'Limiti run non validi')
  if (!isPlainObject(authorization) || authorization.authorized !== true
      || authorization.field !== 'time') {
    fail('ASSISTANCE_RESUME_NOT_AUTHORIZED', 'Ripresa del solo tempo non autorizzata')
  }
  if (!Number.isSafeInteger(authorization.timeLimit) || authorization.timeLimit <= 0) {
    fail('ASSISTANCE_INVALID_FIELD', 'Nuovo limite tempo non valido')
  }
  if (has(limits, 'timeLimit') && Number.isFinite(limits.timeLimit)
      && authorization.timeLimit < limits.timeLimit) {
    fail('ASSISTANCE_INVALID_FIELD', 'La ripresa del tempo non può ridurre il limite')
  }
  return { ...structuredClone(limits), timeLimit: authorization.timeLimit }
}

export function assistanceRunState(rawEvents, projectKey, runId, { recover = false } = {}) {
  const projection = projectAssistance(rawEvents, { strict: false })
  const run = projection.runs.find(item => item.projectKey === projectKey && item.runId === runId)
    ?? emptyAssistanceState(projectKey, runId)
  return recover ? recoverAssistanceState(run) : run
}

export function assistanceCounts(projection) {
  const output = {
    requests: { H1: 0, H2: 0, other: 0 },
    replies: { H1: 0, H2: 0, other: 0 },
    confirmed: 0,
    unknown: 0,
    pending: 0,
    replacements: 0,
    takeovers: 0,
    appliedVerified: 0,
    permissionIncidents: 0,
  }
  const bucket = helpId => helpId === 'H1' ? 'H1' : helpId === 'H2' ? 'H2' : 'other'
  for (const run of projection.runs) {
    for (const request of Object.values(run.requests)) {
      const kind = bucket(request.helpId)
      output.requests[kind] += 1
      if (request.reply) output.replies[kind] += 1
      if (request.delivery?.state === 'confirmed') output.confirmed += 1
      if (request.delivery?.state === 'unknown') output.unknown += 1
      if (!request.reply && !run.control.terminal) output.pending += 1
      if (request.replacement) output.replacements += 1
      if (request.status === 'takeover') output.takeovers += 1
      if (request.application?.state === 'verified') output.appliedVerified += 1
      if (request.request.reason === 'permissions') output.permissionIncidents += 1
    }
  }
  return output
}

function legacyId(...parts) {
  return `legacy_${createHash('sha256').update(canonicalJson(parts))
    .digest('hex').slice(0, 24)}`
}

// Migrates legacy help/reply rows without inventing missing IDs, replies,
// deliveries or outcomes. Aggregate rows remain separate counts.
export function migrateLegacyAssistance(records, { projectKey = null } = {}) {
  if (!Array.isArray(records)) fail('ASSISTANCE_INVALID_FIELD', 'Registri legacy non validi')
  const events = []
  const aggregates = []
  const incomplete = []
  for (const [index, record] of records.entries()) {
    if (!isPlainObject(record)) {
      incomplete.push({ index, code: 'ASSISTANCE_INVALID_RECORD' })
      continue
    }
    const key = record.projectKey ?? projectKey
    if (record.type === 'aggregate' || (record.helpId === undefined && Number.isSafeInteger(record.count))) {
      if (typeof key === 'string' && ID_RE.test(key)
          && typeof record.runId === 'string' && ID_RE.test(record.runId)
          && Number.isSafeInteger(record.count) && record.count >= 0) {
        aggregates.push({ projectKey: key, runId: record.runId, count: record.count })
      } else incomplete.push({ index, code: 'ASSISTANCE_INVALID_AGGREGATE' })
      continue
    }
    const type = record.type === 'help' || record.type === 'help_requested'
      ? 'help_requested'
      : record.type === 'reply' || record.type === 'reply_recorded'
        ? 'reply_recorded' : null
    if (!type || typeof key !== 'string' || typeof record.runId !== 'string'
        || typeof record.helpId !== 'string' || !HELP_RE.test(record.helpId)
        || typeof record.at !== 'string' || !UTC_RE.test(record.at)) {
      incomplete.push({ index, code: 'ASSISTANCE_INCOMPLETE_LEGACY' })
      continue
    }
    const eventId = legacyId('event', key, record.runId, record.helpId, type, record.at, record.attempt ?? null)
    const draft = {
      schemaVersion: ASSISTANCE_SCHEMA_VERSION,
      eventId,
      projectKey: key,
      runId: record.runId,
      helpId: record.helpId,
      phase: PHASE_BY_TYPE[type],
      type,
      at: record.at,
      attempt: Number.isSafeInteger(record.attempt) && record.attempt > 0 ? record.attempt : null,
      role: ROLES.has(record.role) ? record.role : null,
      model: typeof record.model === 'string' && MODEL_RE.test(record.model) ? record.model : null,
      provider: typeof record.provider === 'string' && PROVIDER_RE.test(record.provider) ? record.provider : null,
      effort: typeof record.effort === 'string' && EFFORT_RE.test(record.effort) ? record.effort : null,
      reason: ASSISTANCE_REASONS.includes(record.reason) ? record.reason : type === 'help_requested' ? 'unknown' : null,
      provenance: 'import',
    }
    if (type === 'reply_recorded') {
      draft.engineAction = ASSISTANCE_ENGINE_ACTIONS.includes(record.engineAction)
        ? record.engineAction : 'resume'
    }
    try {
      events.push(normalizeAssistanceEvent(draft))
    } catch {
      incomplete.push({ index, code: 'ASSISTANCE_INVALID_RECORD' })
    }
  }
  events.sort((left, right) =>
    (Date.parse(left.at) - Date.parse(right.at))
    || (PHASE_RANK[left.phase] - PHASE_RANK[right.phase])
    || left.eventId.localeCompare(right.eventId))
  return {
    schemaVersion: ASSISTANCE_SCHEMA_VERSION,
    events,
    aggregates,
    incomplete,
  }
}
