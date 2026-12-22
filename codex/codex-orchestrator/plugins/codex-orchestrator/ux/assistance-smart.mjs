// Correlation between Smart decisions/worker links and the assistance
// protocol. Only identifiers already present in the validated Smart stream
// are linked; no free text, reasons or guessed identity are copied.

import fs from 'node:fs'
import { createHash } from 'node:crypto'

import {
  ASSISTANCE_RUN_OUTCOMES,
  assistanceRunState,
} from './assistance.mjs'
import {
  appendAssistanceEvent,
  loadAssistanceEvents,
} from './assistance-store.mjs'

function digest(value, length = 24) {
  return createHash('sha256').update(value).digest('hex').slice(0, length)
}

export function smartProjectKeyFor(root) {
  const real = fs.realpathSync(root)
  return `project_${createHash('sha256').update(real).digest('hex').slice(0, 32)}`
}

export function smartAssistanceRole(role) {
  return role === 'review' || role === 'reviewer' ? 'reviewer' : 'worker'
}

function routeFields(route) {
  if (!route || typeof route !== 'object') return { model: null, provider: null, effort: null }
  const provider = typeof route.provider === 'string' ? route.provider : null
  const modelName = typeof route.model === 'string' ? route.model : null
  return {
    model: modelName
      ? (provider && provider !== 'openai' && !modelName.includes('/')
        ? `${provider}/${modelName}` : modelName)
      : null,
    provider,
    effort: typeof route.effort === 'string' ? route.effort : null,
  }
}

export function smartOutcomeAssistanceEvent({
  runRef,
  event,
  linked,
  root,
  delivered = null,
  projectKey,
}) {
  if (!ASSISTANCE_RUN_OUTCOMES.includes(event.outcome)) {
    throw Object.assign(new Error('Esito Smart non supportato dall’assistenza'), {
      code: 'ASSISTANCE_INVALID_FIELD',
    })
  }
  const route = routeFields(delivered ?? linked.route)
  const linkedIds = { workerRef: runRef }
  if (linked.decisionId) linkedIds.smartDecisionId = linked.decisionId
  if (root?.segmentId) linkedIds.segmentId = root.segmentId
  return {
    schemaVersion: 1,
    eventId: `assist_smart_${digest(`${projectKey}|${runRef}|${event.eventId}`, 28)}`,
    projectKey,
    runId: runRef,
    helpId: null,
    phase: 'outcome',
    type: 'run_outcome',
    at: event.at,
    role: smartAssistanceRole(linked.role),
    ...route,
    outcome: event.outcome,
    provenance: 'engine',
    linkedIds,
  }
}

export function recordSmartAssistance(ctx, payload) {
  if (!ctx?.codexHome) return { recorded: false, replayed: false, reason: 'context_missing' }
  const projectRoot = ctx.cwd ?? ctx.root ?? process.cwd()
  const projectKey = ctx.projectKey ?? smartProjectKeyFor(projectRoot)
  const previous = loadAssistanceEvents({
    codexHome: ctx.codexHome,
    projectRoot,
    projectKey,
    runId: payload.runRef,
  })
  const prior = assistanceRunState(previous, projectKey, payload.runRef)
  if (prior.control.terminal) {
    return { recorded: false, replayed: true, reason: 'already_terminal' }
  }
  const event = smartOutcomeAssistanceEvent({ ...payload, projectKey })
  const result = appendAssistanceEvent({
    codexHome: ctx.codexHome,
    projectRoot,
    event,
  })
  return { recorded: true, replayed: result.replayed, event: result.event }
}
