// Review-loop adapter for pause, time-only resume, stop and run outcomes.
// Campaign state remains authoritative; this module only mirrors sanitized
// control/outcome evidence into the assistance protocol.

import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'

import { ASSISTANCE_RUN_OUTCOMES } from './assistance.mjs'
import {
  appendAssistanceEvent,
  loadAssistanceEvents,
} from './assistance-store.mjs'
import { assistanceRunState } from './assistance.mjs'

function digest(value, length = 24) {
  return createHash('sha256').update(value).digest('hex').slice(0, length)
}

export function reviewAssistanceProjectKey(ctx, cwd = ctx?.cwd ?? process.cwd()) {
  if (typeof ctx?.hashRawId === 'function') {
    const value = ctx.hashRawId(resolve(cwd))
    if (typeof value === 'string' && value) return value
  }
  const real = fs.existsSync(cwd) ? fs.realpathSync(cwd) : resolve(cwd)
  return `project_${createHash('sha256').update(real).digest('hex').slice(0, 32)}`
}

export function reviewAssistanceRole(phase) {
  return phase === 'review' ? 'reviewer' : 'worker'
}

function modelRoute(route) {
  if (!route || typeof route !== 'object') return { model: null, provider: null, effort: null }
  const provider = typeof route.provider === 'string' ? route.provider : null
  const raw = typeof route.model === 'string' ? route.model : null
  const model = raw && !raw.startsWith('hex-')
    ? (provider && provider !== 'openai' && !raw.includes('/') ? `${provider}/${raw}` : raw)
    : null
  return {
    model,
    provider,
    effort: typeof route.effort === 'string' ? route.effort : null,
  }
}

function activeRuns(snapshot) {
  return (snapshot?.runs ?? []).filter(run => !run.closed && !run.outcome)
}

function isTimeOnlyResume(command, before) {
  const grant = command?.budgetAuthorization
  if (Array.isArray(grant) && grant.length > 0) {
    return grant.every(key => key === 'budget.maxMinutes')
  }
  if (before?.settings?.budget && command?.settings?.budget) {
    const left = before.settings.budget
    const right = command.settings.budget
    const changed = Object.keys(right).filter(key => left[key] !== right[key])
    return changed.length > 0 && changed.every(key => key === 'maxMinutes')
  }
  return false
}

function controlEvent({
  projectKey, campaignId, runId, event, control, route = null, role = 'worker',
}) {
  return {
    schemaVersion: 1,
    eventId: `assist_review_${digest(`${projectKey}|${campaignId}|${runId}|${event.eventId}|${control}`, 28)}`,
    projectKey,
    runId,
    helpId: null,
    phase: 'control',
    type: 'run_control',
    at: event.at,
    control,
    role,
    ...modelRoute(route),
    provenance: 'engine',
    linkedIds: {
      campaignId,
      workerRef: runId,
    },
  }
}

export function reviewAssistanceEvents({
  before = null,
  command,
  result,
  projectKey,
}) {
  const event = result?.event ?? command
  const snapshot = result?.snapshot ?? before
  if (!event || !snapshot || !projectKey) return []
  if (result?.replayed) return []
  const campaignId = snapshot.campaignId ?? event.campaignId
  const events = []
  const type = event.type ?? command?.type

  if (type === 'run_linked' && event.runId) {
    const run = snapshot.runs?.find(item => item.runId === event.runId)
    events.push(controlEvent({
      projectKey,
      campaignId,
      runId: event.runId,
      event,
      control: 'start',
      route: event.route ?? run?.route,
      role: reviewAssistanceRole(run?.phase),
    }))
    return events
  }

  if (type === 'paused') {
    for (const run of activeRuns(before ?? snapshot)) {
      events.push(controlEvent({
        projectKey,
        campaignId,
        runId: run.runId,
        event,
        control: 'pause',
        route: run.route,
        role: reviewAssistanceRole(run.phase),
      }))
    }
    return events
  }

  if (type === 'resumed') {
    const control = isTimeOnlyResume(command, before) ? 'resume_time' : 'resume'
    for (const run of activeRuns(snapshot)) {
      events.push(controlEvent({
        projectKey,
        campaignId,
        runId: run.runId,
        event,
        control,
        route: run.route,
        role: reviewAssistanceRole(run.phase),
      }))
    }
    return events
  }

  if (type === 'closed') {
    const control = event.outcome === 'cancelled' ? 'stop' : 'end'
    for (const run of activeRuns(before ?? snapshot)) {
      events.push(controlEvent({
        projectKey,
        campaignId,
        runId: run.runId,
        event,
        control,
        route: run.route,
        role: reviewAssistanceRole(run.phase),
      }))
    }
    return events
  }

  if (type === 'run_closed' && event.runId
      && ASSISTANCE_RUN_OUTCOMES.includes(event.outcome)) {
    const run = snapshot.runs?.find(item => item.runId === event.runId)
    events.push({
      schemaVersion: 1,
      eventId: `assist_review_${digest(`${projectKey}|${campaignId}|${event.runId}|${event.eventId}|${event.outcome}`, 28)}`,
      projectKey,
      runId: event.runId,
      helpId: null,
      phase: 'outcome',
      type: 'run_outcome',
      at: event.at,
      role: reviewAssistanceRole(run?.phase),
      ...modelRoute(run?.route),
      outcome: event.outcome,
      provenance: 'engine',
      linkedIds: {
        campaignId,
        workerRef: event.runId,
      },
    })
  }
  return events
}

export function recordReviewAssistance(ctx, { before = null, command, result } = {}) {
  const codexHome = ctx?.home ?? ctx?.codexHome
  if (!codexHome) return { recorded: 0, replayed: 0, warnings: [], reason: 'context_missing' }
  if (ctx?.assistanceEnabled === false) return { recorded: 0, replayed: 0, warnings: [], disabled: true }
  if (result?.replayed) return { recorded: 0, replayed: 1, warnings: [] }
  const projectRoot = ctx.cwd ?? process.cwd()
  const projectKey = ctx.projectKey ?? reviewAssistanceProjectKey(ctx, projectRoot)
  const events = reviewAssistanceEvents({ before, command, result, projectKey })
  const warnings = []
  let recorded = 0
  let replayed = 0
  for (const event of events) {
    try {
      const previous = loadAssistanceEvents({
        codexHome,
        projectRoot,
        projectKey,
        runId: event.runId,
      })
      const state = assistanceRunState(previous, projectKey, event.runId)
      if (state.control.terminal) {
        replayed += 1
        continue
      }
      const appended = appendAssistanceEvent({
        codexHome,
        projectRoot,
        event,
      })
      if (appended.replayed) replayed += 1
      else recorded += 1
    } catch (error) {
      warnings.push(error.code ?? 'ASSISTANCE_RECORD_FAILED')
    }
  }
  return { recorded, replayed, warnings }
}
