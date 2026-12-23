// Adapter for the central CLI and host transport. It records only enumerated
// operational events and never sends a message or starts a worker itself.

import { createHash } from 'node:crypto'

import { compactOutput } from '../compact.mjs'
import {
  ASSISTANCE_ENGINE_ACTIONS,
  ASSISTANCE_REASONS,
  assistanceCounts,
  assistanceRunState,
  planDelivery,
  projectAssistance,
} from './assistance.mjs'
import {
  appendAssistanceEvent,
  deleteAssistanceRun,
  loadAssistanceEvents,
  migrateLegacyAssistanceStore,
  purgeAssistanceBefore,
} from './assistance-store.mjs'

const METADATA_FIELDS = new Set([
  'at', 'eventId', 'reason', 'blocking', 'attempt', 'role', 'model', 'provider',
  'effort', 'requesterRef', 'recipientRef', 'supervisorRef', 'provenance',
  'tokens', 'cost', 'linkedIds', 'recover',
])

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  throw error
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

function digest(value, length = 24) {
  return createHash('sha256').update(canonicalJson(value)).digest('hex').slice(0, length)
}

function normalizeContext(ctx) {
  if (!ctx || typeof ctx !== 'object') fail('ASSISTANCE_CONTEXT_REQUIRED', 'Contesto assistenza mancante')
  const codexHome = ctx.codexHome ?? ctx.home
  const projectRoot = ctx.projectRoot ?? ctx.cwd ?? ctx.root ?? null
  const { projectKey, runId } = ctx
  if (typeof codexHome !== 'string' || !codexHome) {
    fail('ASSISTANCE_CONTEXT_REQUIRED', 'codexHome obbligatorio')
  }
  if (runId !== undefined && (typeof runId !== 'string' || !runId)) {
    fail('ASSISTANCE_INVALID_FIELD', 'runId non valido')
  }
  return { codexHome, projectRoot, projectKey: projectKey ?? null, runId: runId ?? null }
}

function metadataOf(value = {}) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    fail('ASSISTANCE_INVALID_FIELD', 'Metadati assistenza non validi')
  }
  for (const key of Object.keys(value)) {
    if (!METADATA_FIELDS.has(key)) {
      fail('ASSISTANCE_UNKNOWN_FIELD', `Campo sconosciuto nei metadati assistenza: ${key}`)
    }
  }
  if (value.reason !== undefined && value.reason !== null
      && !ASSISTANCE_REASONS.includes(value.reason)) {
    fail('ASSISTANCE_INVALID_FIELD', 'Motivo assistenza non valido')
  }
  if (value.blocking !== undefined && value.blocking !== null
      && typeof value.blocking !== 'boolean') {
    fail('ASSISTANCE_INVALID_FIELD', 'blocking non valido')
  }
  if (value.recover !== undefined && typeof value.recover !== 'boolean') {
    fail('ASSISTANCE_INVALID_FIELD', 'recover non valido')
  }
  return value
}

function eventIdFor(prefix, payload) {
  return `${prefix}_${digest(payload, 28)}`
}

// Output compatto su richiesta esplicita del chiamante (`compact === true`):
// la CLI centrale attiva la richiesta con --compact / CXO_COMPACT=1 e il
// cablaggio la propaga nell'input dell'adattatore. Senza richiesta l'output
// resta identico a quello storico.
function compactView(compact, payload, kind = 'assistance') {
  return compact === true ? compactOutput(payload, kind) : payload
}

export function readAssistanceRun({
  codexHome,
  projectRoot = null,
  projectKey,
  runId,
  recover = false,
  compact = false,
} = {}) {
  const context = normalizeContext({ codexHome, projectRoot, projectKey, runId })
  if (!context.projectKey || !context.runId) {
    fail('ASSISTANCE_CONTEXT_REQUIRED', 'projectKey e runId obbligatori')
  }
  const events = loadAssistanceEvents({
    codexHome: context.codexHome,
    projectRoot: context.projectRoot,
    projectKey: context.projectKey,
    runId: context.runId,
  })
  return compactView(compact, {
    events,
    state: assistanceRunState(events, context.projectKey, context.runId, { recover }),
  })
}

export function syncRunEventAssistance({
  codexHome,
  projectRoot = null,
  projectKey,
  runId,
  before,
  after,
  event,
  id,
  metadata = {},
  now,
  enabled = true,
} = {}) {
  if (enabled === false) return { enabled: false, recorded: false, replayed: false }
  const context = normalizeContext({ codexHome, projectRoot, projectKey, runId })
  if (!context.projectKey) fail('ASSISTANCE_CONTEXT_REQUIRED', 'projectKey obbligatorio')
  const meta = metadataOf(metadata)
  const at = meta.at ?? now ?? new Date().toISOString()
  const base = {
    projectKey: context.projectKey,
    runId,
    at,
    role: meta.role ?? 'worker',
    model: meta.model ?? null,
    provider: meta.provider ?? null,
    effort: meta.effort ?? null,
    requesterRef: meta.requesterRef ?? null,
    recipientRef: meta.recipientRef ?? null,
    supervisorRef: meta.supervisorRef ?? null,
    provenance: meta.provenance ?? (event === 'reply' ? 'supervisor' : 'engine'),
    tokens: meta.tokens ?? null,
    cost: meta.cost ?? null,
    linkedIds: meta.linkedIds ?? null,
  }

  if (event === 'help') {
    return appendAssistanceEvent({
      codexHome: context.codexHome,
      projectRoot: context.projectRoot,
      event: {
        schemaVersion: 1,
        eventId: meta.eventId ?? eventIdFor('help', {
          projectKey: context.projectKey,
          runId,
          helpId: id,
          revision: after?.rev ?? before?.rev,
          type: 'help_requested',
        }),
        ...base,
        helpId: id,
        phase: 'help',
        type: 'help_requested',
        attempt: meta.attempt ?? before?.attempt ?? null,
        reason: meta.reason ?? 'unknown',
        blocking: meta.blocking ?? null,
      },
      recover: meta.recover ?? false,
    })
  }

  if (event === 'reply') {
    const action = after?.action
    if (!ASSISTANCE_ENGINE_ACTIONS.includes(action)) {
      fail('ASSISTANCE_INVALID_STATE', 'Azione motore non valida per la risposta')
    }
    return appendAssistanceEvent({
      codexHome: context.codexHome,
      projectRoot: context.projectRoot,
      event: {
        schemaVersion: 1,
        eventId: meta.eventId ?? eventIdFor('reply', {
          projectKey: context.projectKey,
          runId,
          helpId: id,
          revision: after?.rev ?? before?.rev,
          action,
          type: 'reply_recorded',
        }),
        ...base,
        helpId: id,
        phase: 'reply',
        type: 'reply_recorded',
        attempt: meta.attempt ?? before?.attempt ?? null,
        reason: meta.reason ?? null,
        blocking: meta.blocking ?? null,
        engineAction: action,
      },
      recover: meta.recover ?? false,
    })
  }

  const action = after?.action
  if (event === 'stop'
      || (action === 'blocked' && event === 'stop')) {
    return appendAssistanceEvent({
      codexHome: context.codexHome,
      projectRoot: context.projectRoot,
      event: {
        schemaVersion: 1,
        eventId: meta.eventId ?? eventIdFor('control', {
          projectKey: context.projectKey,
          runId,
          revision: after?.rev ?? before?.rev,
          control: 'stop',
        }),
        ...base,
        helpId: null,
        phase: 'control',
        type: 'run_control',
        control: 'stop',
        provenance: meta.provenance ?? 'engine',
      },
      recover: meta.recover ?? false,
    })
  }
  const terminalOutcome = action === 'verified' ? 'verified'
    : action === 'takeover' ? 'takeover'
      : action === 'blocked' ? 'blocked'
        : action === 'review_rejected' ? 'review_rejected'
          : null
  if (!terminalOutcome) return { enabled: true, recorded: false, replayed: false }
  return appendAssistanceEvent({
    codexHome: context.codexHome,
    projectRoot: context.projectRoot,
    event: {
      schemaVersion: 1,
      eventId: meta.eventId ?? eventIdFor('outcome', {
        projectKey: context.projectKey,
        runId,
        revision: after?.rev ?? before?.rev,
        outcome: terminalOutcome,
      }),
      ...base,
      helpId: null,
      phase: 'outcome',
      type: 'run_outcome',
      outcome: terminalOutcome,
      provenance: meta.provenance ?? 'engine',
    },
    recover: meta.recover ?? false,
  })
}

export function planAssistanceDelivery({
  codexHome,
  projectRoot = null,
  projectKey,
  runId,
  helpId,
  recipientRef,
  workerActive,
  supportsFollowup = false,
  hasIntermediateChannel = true,
  recover = true,
  eventId,
  compact = false,
} = {}) {
  const current = readAssistanceRun({
    codexHome, projectRoot, projectKey, runId, recover,
  })
  const state = current.state
  if (state.control.terminal) fail('ASSISTANCE_RUN_TERMINAL', 'Run assistito concluso')
  if (state.control.state === 'paused') fail('ASSISTANCE_RUN_PAUSED', 'Run assistito in pausa')
  const request = state.requests[helpId]
  if (!request) fail('ASSISTANCE_OUT_OF_ORDER', 'Richiesta assistenza inesistente')
  if (!request.reply) fail('ASSISTANCE_REPLY_REQUIRED', 'Risposta assistenza mancante')
  if (['takeover', 'blocked', 'abandoned'].includes(request.status)) {
    fail('ASSISTANCE_INVALID_STATE', 'Richiesta assistenza già chiusa')
  }
  if (request.delivery) {
    if (request.delivery.state === 'confirmed') {
      return compactView(compact, {
        dispatch: false, code: 'ALREADY_DELIVERED', spawn: false,
        deliveryAttempt: request.delivery.deliveryAttempt,
      })
    }
    if (['attempted', 'accepted', 'unknown'].includes(request.delivery.state)) {
      return compactView(compact, {
        dispatch: false, code: 'RECONCILE_DELIVERY', spawn: false,
        deliveryAttempt: request.delivery.deliveryAttempt,
        uncertain: true,
        channel: request.delivery.channel,
        recipientRef: request.delivery.recipientRef,
      })
    }
  }
  const recipient = recipientRef ?? request.reply.recipientRef ?? request.request.requesterRef
  if (!recipient) {
    fail('ASSISTANCE_RECIPIENT_REQUIRED', 'Destinatario della risposta obbligatorio')
  }
  const plan = planDelivery({ workerActive, supportsFollowup, hasIntermediateChannel })
  const deliveryAttempt = request.delivery
    ? request.delivery.deliveryAttempt + 1 : 1
  const eventIdValue = eventId ?? eventIdFor('delivery', {
    projectKey, runId, helpId, deliveryAttempt, channel: plan.channel, recipient,
  })
  return compactView(compact, {
    dispatch: true,
    code: null,
    spawn: false,
    ...plan,
    deliveryAttempt,
    recipientRef: recipient,
    eventId: eventIdValue,
  })
}

export function recordAssistanceDeliveryAttempt({
  codexHome,
  projectRoot = null,
  projectKey,
  runId,
  helpId,
  eventId,
  at,
  channel,
  recipientRef,
  requesterRef = null,
  provenance = 'host',
  recover = false,
  compact = false,
} = {}) {
  const current = readAssistanceRun({
    codexHome, projectRoot, projectKey, runId, recover: true,
  })
  const previous = current.state.requests[helpId]?.delivery
  const deliveryAttempt = previous ? previous.deliveryAttempt + 1 : 1
  return compactView(compact, appendAssistanceEvent({
    codexHome,
    projectRoot,
    event: {
      schemaVersion: 1,
      eventId: eventId ?? eventIdFor('delivery', {
        projectKey, runId, helpId, deliveryAttempt, channel, recipientRef, at,
      }),
      projectKey,
      runId,
      helpId,
      phase: 'delivery',
      type: 'delivery_attempted',
      at: at ?? new Date().toISOString(),
      deliveryAttempt,
      channel,
      recipientRef,
      requesterRef,
      provenance,
    },
    recover,
  }))
}

export function recordAssistanceDeliveryResult({
  codexHome,
  projectRoot = null,
  projectKey,
  runId,
  helpId,
  eventId,
  at,
  deliveryAttempt,
  deliveryState,
  provenance = 'host',
  reconciled = false,
  recover = false,
  compact = false,
} = {}) {
  void reconciled
  return compactView(compact, appendAssistanceEvent({
    codexHome,
    projectRoot,
    event: {
      schemaVersion: 1,
      eventId: eventId ?? eventIdFor('transport', {
        projectKey, runId, helpId, deliveryAttempt, deliveryState, at,
      }),
      projectKey,
      runId,
      helpId,
      phase: 'transport',
      type: 'delivery_result',
      at: at ?? new Date().toISOString(),
      deliveryAttempt,
      deliveryState,
      provenance,
    },
    recover,
  }))
}

export function recordAssistanceApplication({
  codexHome,
  projectRoot = null,
  projectKey,
  runId,
  helpId,
  eventId,
  at,
  applicationState,
  provenance = 'supervisor',
  compact = false,
} = {}) {
  return compactView(compact, appendAssistanceEvent({
    codexHome,
    projectRoot,
    event: {
      schemaVersion: 1,
      eventId: eventId ?? eventIdFor('application', {
        projectKey, runId, helpId, applicationState, at,
      }),
      projectKey,
      runId,
      helpId,
      phase: 'application',
      type: 'application_recorded',
      at: at ?? new Date().toISOString(),
      applicationState,
      provenance,
    },
  }))
}

export function recordAssistanceRunControl({
  codexHome,
  projectRoot = null,
  projectKey,
  runId,
  eventId,
  at,
  control,
  provenance = 'engine',
  compact = false,
} = {}) {
  return compactView(compact, appendAssistanceEvent({
    codexHome,
    projectRoot,
    event: {
      schemaVersion: 1,
      eventId: eventId ?? eventIdFor('control', {
        projectKey, runId, control, at,
      }),
      projectKey,
      runId,
      helpId: null,
      phase: 'control',
      type: 'run_control',
      at: at ?? new Date().toISOString(),
      control,
      provenance,
    },
  }))
}

export function assistanceAdapterStatus({
  codexHome,
  projectRoot = null,
  projectKey = null,
  runId = null,
  compact = false,
} = {}) {
  const events = loadAssistanceEvents({ codexHome, projectRoot, projectKey, runId })
  const projection = projectAssistance(events)
  return compactView(compact, {
    schemaVersion: 1,
    events: events.length,
    runs: projection.runs.length,
    rejections: projection.rejections.length,
    counts: assistanceCounts(projection),
  })
}

export function migrateAssistanceAdapter({ codexHome, projectRoot = null, projectKey = null, records, compact = false } = {}) {
  return compactView(compact, migrateLegacyAssistanceStore({ codexHome, projectRoot, projectKey, records }))
}

export function deleteAssistanceAdapter({ codexHome, projectRoot = null, projectKey, runId, compact = false } = {}) {
  return compactView(compact, deleteAssistanceRun({ codexHome, projectRoot, projectKey, runId }))
}

export function purgeAssistanceAdapter({ codexHome, projectRoot = null, before, compact = false } = {}) {
  return compactView(compact, purgeAssistanceBefore({ codexHome, projectRoot, before }))
}
