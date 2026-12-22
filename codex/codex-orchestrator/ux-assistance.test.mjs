import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'

import {
  applyTimeResume,
  assistanceCounts,
  assistanceRunState,
  emptyAssistanceState,
  migrateLegacyAssistance,
  normalizeAssistanceEvent,
  planDelivery,
  projectAssistance,
  recoverAssistanceState,
  reduceAssistanceEvent,
} from './plugins/codex-orchestrator/ux/assistance.mjs'
import {
  appendAssistanceEvent,
  assistanceStorePaths,
  deleteAssistanceRun,
  loadAssistanceEvents,
  migrateLegacyAssistanceStore,
  purgeAssistanceBefore,
} from './plugins/codex-orchestrator/ux/assistance-store.mjs'
import {
  assistanceAdapterStatus,
  planAssistanceDelivery,
  readAssistanceRun,
  recordAssistanceApplication,
  recordAssistanceDeliveryAttempt,
  recordAssistanceDeliveryResult,
  recordAssistanceRunControl,
  syncRunEventAssistance,
} from './plugins/codex-orchestrator/ux/assistance-cli.mjs'
import {
  recordSmartAssistance,
  smartOutcomeAssistanceEvent,
} from './plugins/codex-orchestrator/ux/assistance-smart.mjs'
import {
  recordReviewAssistance,
  reviewAssistanceEvents,
} from './plugins/codex-orchestrator/ux/assistance-review.mjs'
import {
  advance,
  plan,
  resolveConfig,
} from './plugins/codex-orchestrator/engine.mjs'

const PROJECT = 'project_synthetic_ux07'
const OTHER_PROJECT = 'project_synthetic_ux07_b'
const RUN = '00000000-0000-4000-8000-000000000001'
const RUN_B = '00000000-0000-4000-8000-000000000002'
const RUN_C = '00000000-0000-4000-8000-000000000003'
const RUN_D = '00000000-0000-4000-8000-000000000004'
const FLASH = 'deepseek/deepseek-v4.1-flash'
const T = i => `2026-12-21T10:00:${String(i).padStart(2, '0')}.000Z`

function choose(fn, code) {
  assert.throws(fn, error => {
    assert.equal(error.code, code)
    return true
  })
}

function tempStore(t) {
  const root = fs.mkdtempSync(join(os.tmpdir(), 'cxo-ux-assistance-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const codexHome = join(root, 'codex-home')
  const projectRoot = join(root, 'project')
  fs.mkdirSync(codexHome, { recursive: true })
  fs.mkdirSync(join(projectRoot, '.git'), { recursive: true })
  return { root, codexHome, projectRoot }
}

function event(overrides = {}) {
  return {
    schemaVersion: 1,
    eventId: 'evt_help_1',
    projectKey: PROJECT,
    runId: RUN,
    helpId: 'H1',
    phase: 'help',
    type: 'help_requested',
    at: T(1),
    attempt: 1,
    requesterRef: 'worker_synthetic_1',
    role: 'worker',
    model: FLASH,
    provider: 'deepseek',
    effort: 'low',
    reason: 'insufficient_proof',
    blocking: true,
    provenance: 'worker',
    ...overrides,
  }
}

function replyEvent(overrides = {}) {
  return {
    schemaVersion: 1,
    eventId: 'evt_reply_1',
    projectKey: PROJECT,
    runId: RUN,
    helpId: 'H1',
    phase: 'reply',
    type: 'reply_recorded',
    at: T(2),
    engineAction: 'resume',
    supervisorRef: 'supervisor_synthetic_1',
    provenance: 'supervisor',
    ...overrides,
  }
}

function attemptEvent(overrides = {}) {
  return {
    schemaVersion: 1,
    eventId: 'evt_delivery_1',
    projectKey: PROJECT,
    runId: RUN,
    helpId: 'H1',
    phase: 'delivery',
    type: 'delivery_attempted',
    at: T(3),
    deliveryAttempt: 1,
    channel: 'send_message',
    recipientRef: 'worker_synthetic_1',
    provenance: 'host',
    ...overrides,
  }
}

function resultEvent(overrides = {}) {
  return {
    schemaVersion: 1,
    eventId: 'evt_transport_1',
    projectKey: PROJECT,
    runId: RUN,
    helpId: 'H1',
    phase: 'transport',
    type: 'delivery_result',
    at: T(4),
    deliveryAttempt: 1,
    deliveryState: 'confirmed',
    provenance: 'host',
    ...overrides,
  }
}

function controlEvent(overrides = {}) {
  return {
    schemaVersion: 1,
    eventId: 'evt_control_1',
    projectKey: PROJECT,
    runId: RUN,
    helpId: null,
    phase: 'control',
    type: 'run_control',
    at: T(5),
    control: 'pause',
    provenance: 'engine',
    ...overrides,
  }
}

function outcomeEvent(overrides = {}) {
  return {
    schemaVersion: 1,
    eventId: 'evt_outcome_1',
    projectKey: PROJECT,
    runId: RUN,
    helpId: null,
    phase: 'outcome',
    type: 'run_outcome',
    at: T(6),
    outcome: 'verified',
    provenance: 'engine',
    ...overrides,
  }
}

function step(state, value) {
  return reduceAssistanceEvent(state, value)
}

test('UX-07 · schema chiuso, versioni future e assenza di testo libero', () => {
  const normalized = normalizeAssistanceEvent(event())
  assert.equal(normalized.schemaVersion, 1)
  assert.equal(normalized.reason, 'insufficient_proof')
  assert.equal(normalized.provenance, 'worker')
  choose(() => normalizeAssistanceEvent(event({ prompt: 'testo sintetico' })),
    'ASSISTANCE_UNKNOWN_FIELD')
  choose(() => normalizeAssistanceEvent(event({ schemaVersion: 2 })),
    'ASSISTANCE_UNSUPPORTED_SCHEMA')
  choose(() => normalizeAssistanceEvent(event({ phase: 'reply' })),
    'ASSISTANCE_PHASE_MISMATCH')
  choose(() => normalizeAssistanceEvent(event({ requesterRef: 'C:\\percorso\\sintetico' })),
    'ASSISTANCE_INVALID_FIELD')
  choose(() => normalizeAssistanceEvent(event({ cost: { currency: 'EUR', amountMinor: -1 } })),
    'ASSISTANCE_INVALID_FIELD')
  const costed = normalizeAssistanceEvent(event({
    tokens: 10,
    cost: { currency: 'EUR', amountMinor: 25 },
  }))
  assert.deepEqual(costed.cost, { currency: 'EUR', amountMinor: 25 })
  assert.equal(costed.tokens, 10)
})

test('A22 · worker attivo, inattivo e senza messaggi intermedi con H1/REPLY H1', t => {
  const env = tempStore(t)
  const c = resolveConfig()
  const task = plan(c, 'develop', 0, 0, 0)
  const route = task.routes[0]
  const help = advance(c, task, 'help', 'H1', { reason: 'permissions' })
  assert.equal(help.action, 'guide')
  assert.equal(help.pending, 'H1')
  assert.equal(help.corrections, 0)
  syncRunEventAssistance({
    ...env,
    projectKey: PROJECT,
    runId: RUN,
    before: task,
    after: help,
    event: 'help',
    id: 'H1',
    metadata: {
      at: T(1),
      reason: 'permissions',
      blocking: true,
      attempt: task.attempt,
      model: route.model,
      effort: route.effort,
      requesterRef: 'worker_synthetic_1',
      provenance: 'worker',
    },
  })

  const replied = advance(c, help, 'reply', 'H1', { reason: 'permissions' })
  assert.equal(replied.action, 'resume')
  assert.equal(replied.corrections, 0)
  syncRunEventAssistance({
    ...env,
    projectKey: PROJECT,
    runId: RUN,
    before: help,
    after: replied,
    event: 'reply',
    id: 'H1',
    metadata: {
      at: T(2),
      reason: 'permissions',
      supervisorRef: 'supervisor_synthetic_1',
      provenance: 'supervisor',
    },
  })

  const active = planAssistanceDelivery({
    ...env, projectKey: PROJECT, runId: RUN, helpId: 'H1',
    workerActive: true, recipientRef: 'worker_synthetic_1', eventId: 'delivery_evt_1',
  })
  assert.deepEqual(
    { dispatch: active.dispatch, channel: active.channel, spawn: active.spawn, attempt: active.deliveryAttempt },
    { dispatch: true, channel: 'send_message', spawn: false, attempt: 1 },
  )
  const inactive = planAssistanceDelivery({
    ...env, projectKey: PROJECT, runId: RUN, helpId: 'H1',
    workerActive: false, supportsFollowup: true, recipientRef: 'worker_synthetic_1',
  })
  assert.equal(inactive.channel, 'followup_task')
  assert.equal(inactive.spawn, false)
  const noChannel = planDelivery({
    workerActive: false, supportsFollowup: false, hasIntermediateChannel: false,
  })
  assert.deepEqual(noChannel, { channel: 'final_response', spawn: false, existingWorker: true })

  recordAssistanceDeliveryAttempt({
    ...env, projectKey: PROJECT, runId: RUN, helpId: 'H1',
    eventId: 'delivery_evt_1', at: T(3), channel: active.channel,
    recipientRef: 'worker_synthetic_1',
  })
  recordAssistanceDeliveryResult({
    ...env, projectKey: PROJECT, runId: RUN, helpId: 'H1',
    eventId: 'transport_evt_1', at: T(4), deliveryAttempt: 1,
    deliveryState: 'confirmed',
  })
  const loaded = readAssistanceRun({ ...env, projectKey: PROJECT, runId: RUN })
  assert.equal(loaded.state.requests.H1.status, 'delivered')
  assert.equal(loaded.state.requests.H1.deliveryAttempts.length, 1)
  assert.equal(loaded.state.requests.H1.deliveryAttempts[0].recipientRef, 'worker_synthetic_1')
  assert.equal(loaded.state.openHelpId, null)
  assert.equal(planAssistanceDelivery({
    ...env, projectKey: PROJECT, runId: RUN, helpId: 'H1',
    workerActive: true, recipientRef: 'worker_synthetic_1',
  }).code, 'ALREADY_DELIVERED')
  const status = assistanceAdapterStatus({ ...env, projectKey: PROJECT, runId: RUN })
  assert.equal(status.counts.requests.H1, 1)
  assert.equal(status.counts.replies.H1, 1)
  assert.equal(status.counts.confirmed, 1)
  assert.equal(status.counts.permissionIncidents, 1)
})

test('A23 · H2 prima di H1, duplicati, crash, riconciliazione e concorrenza', t => {
  const empty = emptyAssistanceState(PROJECT, RUN)
  choose(() => step(empty, event({ eventId: 'h2_early', helpId: 'H2' })),
    'ASSISTANCE_OUT_OF_ORDER')
  let state = step(empty, event())
  state = step(state, replyEvent())
  choose(() => step(state, replyEvent({ eventId: 'reply_dup' })),
    'ASSISTANCE_DUPLICATE_REPLY')
  choose(() => step(state, replyEvent({ eventId: 'reply_wrong', helpId: 'H2' })),
    'ASSISTANCE_OUT_OF_ORDER')
  choose(() => step(state, event({ eventId: 'h2_while_open', helpId: 'H2', at: T(3) })),
    'ASSISTANCE_PENDING_EXISTS')

  const replay = projectAssistance([event(), replyEvent(), event(), replyEvent()])
  assert.equal(replay.rejections.length, 0)
  assert.equal(replay.runs[0].requests.H1.reply.eventId, 'evt_reply_1')

  const env = tempStore(t)
  const ctx = { ...env, projectKey: PROJECT, runId: RUN }
  appendAssistanceEvent({ ...ctx, event: event() })
  appendAssistanceEvent({ ...ctx, event: replyEvent() })
  appendAssistanceEvent({ ...ctx, event: attemptEvent() })
  const recovered = readAssistanceRun({ ...ctx, recover: true }).state
  assert.equal(recovered.requests.H1.delivery.state, 'unknown')
  assert.equal(recovered.requests.H1.status, 'delivery_unknown')
  assert.equal(recovered.openHelpId, 'H1')
  const afterCrash = planAssistanceDelivery({
    ...ctx, helpId: 'H1', workerActive: true, recipientRef: 'worker_synthetic_1',
  })
  assert.equal(afterCrash.dispatch, false)
  assert.equal(afterCrash.code, 'RECONCILE_DELIVERY')
  assert.equal(afterCrash.uncertain, true)
  choose(() => recordAssistanceDeliveryAttempt({
    ...ctx, helpId: 'H1', eventId: 'delivery_blind_retry', at: T(4),
    channel: 'send_message', recipientRef: 'worker_synthetic_1', recover: true,
  }), 'ASSISTANCE_DELIVERY_UNCERTAIN')

  const reconciled = recordAssistanceDeliveryResult({
    ...ctx, helpId: 'H1', eventId: 'transport_reconciled_1', at: T(5),
    deliveryAttempt: 1, deliveryState: 'confirmed', recover: true,
  })
  assert.equal(reconciled.state.requests.H1.delivery.state, 'confirmed')
  assert.equal(reconciled.state.requests.H1.delivery.reconciled, true)
  assert.equal(reconciled.state.requests.H1.deliveryAttempts.length, 1)

  const application = recordAssistanceApplication({
    ...ctx, helpId: 'H1', eventId: 'application_1', at: T(6),
    applicationState: 'verified',
  })
  assert.equal(application.state.requests.H1.status, 'applied_verified')
  const applicationReplay = recordAssistanceApplication({
    ...ctx, helpId: 'H1', eventId: 'application_1', at: T(6),
    applicationState: 'verified',
  })
  assert.equal(applicationReplay.replayed, true)
  choose(() => recordAssistanceApplication({
    ...ctx, helpId: 'H1', eventId: 'application_2', at: T(7),
    applicationState: 'verified',
  }), 'ASSISTANCE_APPLICATION_DUPLICATE')

  const paths = assistanceStorePaths({ ...env })
  fs.mkdirSync(paths.base, { recursive: true })
  fs.writeFileSync(paths.lock, 'synthetic-lock')
  choose(() => appendAssistanceEvent({
    ...ctx,
    runId: RUN_B,
    event: event({ runId: RUN_B, eventId: 'h1_concurrent' }),
  }), 'ASSISTANCE_BUSY')
  fs.rmSync(paths.lock)
  appendAssistanceEvent({
    ...ctx,
    runId: RUN_B,
    event: event({ runId: RUN_B, eventId: 'h1_concurrent' }),
  })
  assert.equal(loadAssistanceEvents({ ...env, runId: RUN_B }).length, 1)
})

test('A24 · H1 insufficiente, H2 con prova, sostituzione, subentro e nessuna doppia penalità', t => {
  const c = resolveConfig({ loop: { maxAttempts: 3, maxCorrections: 2, maxEvents: 100 } })
  let task = plan(c, 'develop', 0, 0, 0)
  let state = advance(c, task, 'help', 'H1', { reason: 'insufficient_proof' })
  state = advance(c, state, 'reply', 'H1', { reason: 'insufficient_proof' })
  assert.equal(state.action, 'resume')
  assert.equal(state.corrections, 1)
  state = advance(c, state, 'help', 'H2', { reason: 'technical_error' })
  assert.equal(state.pending, 'H2')
  state = advance(c, state, 'reply', 'H2', { reason: 'insufficient_proof' })
  assert.equal(state.action, 'replace')
  assert.equal(state.attempt, 2)
  assert.equal(state.corrections, 2)

  const env = tempStore(t)
  const ctx = { ...env, projectKey: PROJECT, runId: RUN }
  const append = value => appendAssistanceEvent({ ...ctx, event: value })
  append(event({ eventId: 'replacement_h1', at: T(1), reason: 'insufficient_proof' }))
  append(replyEvent({ eventId: 'replacement_r1', at: T(2) }))
  append(attemptEvent({ eventId: 'replacement_d1', at: T(3) }))
  append(resultEvent({ eventId: 'replacement_t1', at: T(4) }))
  append(event({ eventId: 'replacement_h2', helpId: 'H2', at: T(5), reason: 'technical_error' }))
  append(replyEvent({
    eventId: 'replacement_r2', helpId: 'H2', at: T(6), engineAction: 'replace',
  }))
  append(attemptEvent({
    eventId: 'replacement_d2', helpId: 'H2', at: T(7), deliveryAttempt: 1,
    channel: 'followup_task', recipientRef: 'worker_synthetic_2',
  }))
  append(resultEvent({ eventId: 'replacement_t2', helpId: 'H2', at: T(8) }))
  const replaced = readAssistanceRun(ctx).state
  assert.equal(replaced.requests.H1.helpId, 'H1')
  assert.equal(replaced.requests.H2.helpId, 'H2')
  assert.equal(replaced.requests.H2.replacement, true)
  assert.equal(replaced.requests.H2.delivery.recipientRef, 'worker_synthetic_2')
  const replacedCounts = assistanceCounts(projectAssistance(loadAssistanceEvents({ ...env, runId: RUN })))
  assert.equal(replacedCounts.requests.H1, 1)
  assert.equal(replacedCounts.requests.H2, 1)
  assert.equal(replacedCounts.replacements, 1)
  assert.equal(replacedCounts.confirmed, 2)

  // Limiti effettivi: anche un incidente di permesso non aggira maxEvents.
  const limited = resolveConfig({ loop: { maxEvents: 2 } })
  let limitedTask = plan(limited, 'develop', 0, 0, 0)
  limitedTask = advance(limited, limitedTask, 'help', 'H1', { reason: 'permissions' })
  const exhausted = advance(limited, limitedTask, 'reply', 'H1', { reason: 'permissions' })
  assert.equal(exhausted.action, 'takeover')

  // Un incidente di permesso non consuma correzioni; una H2 tecnica le usa.
  const clean = resolveConfig({ loop: { maxAttempts: 3, maxCorrections: 2, maxEvents: 100 } })
  let permissionTask = plan(clean, 'develop', 0, 0, 0)
  permissionTask = advance(clean, permissionTask, 'help', 'H1', { reason: 'permissions' })
  permissionTask = advance(clean, permissionTask, 'reply', 'H1', { reason: 'permissions' })
  assert.equal(permissionTask.corrections, 0)
  permissionTask = advance(clean, permissionTask, 'help', 'H2', { reason: 'technical_error' })
  permissionTask = advance(clean, permissionTask, 'reply', 'H2', { reason: 'technical_error' })
  assert.equal(permissionTask.corrections, 1)
})

test('A25 · stop, pausa, fine run, risposta tardiva e ripresa del solo tempo', t => {
  let state = emptyAssistanceState(PROJECT, RUN)
  state = step(state, event())
  state = step(state, replyEvent())
  state = step(state, controlEvent({ eventId: 'pause_1', control: 'pause', at: T(3) }))
  choose(() => step(state, event({ eventId: 'h2_paused', helpId: 'H2', at: T(4) })),
    'ASSISTANCE_RUN_PAUSED')
  choose(() => step(state, replyEvent({ eventId: 'reply_paused', at: T(4) })),
    'ASSISTANCE_RUN_PAUSED')
  state = step(state, controlEvent({
    eventId: 'resume_time_1', control: 'resume_time', at: T(5),
  }))
  assert.equal(state.control.state, 'running')

  const limits = {
    timeLimit: 120, maxRounds: 2, maxTokens: 300000, corrections: 2, workerStarts: 40,
  }
  const resumed = applyTimeResume(limits, {
    authorized: true, field: 'time', timeLimit: 150,
  })
  assert.deepEqual(resumed, { ...limits, timeLimit: 150 })
  assert.deepEqual(limits, {
    timeLimit: 120, maxRounds: 2, maxTokens: 300000, corrections: 2, workerStarts: 40,
  })
  choose(() => applyTimeResume(limits, { authorized: true, field: 'maxRounds', timeLimit: 150 }),
    'ASSISTANCE_RESUME_NOT_AUTHORIZED')
  choose(() => applyTimeResume(limits, { authorized: false, field: 'time', timeLimit: 150 }),
    'ASSISTANCE_RESUME_NOT_AUTHORIZED')

  state = step(state, controlEvent({ eventId: 'stop_1', control: 'stop', at: T(6) }))
  assert.equal(state.control.terminal, true)
  assert.equal(state.openHelpId, null)
  choose(() => step(state, replyEvent({ eventId: 'late_reply', at: T(7) })),
    'ASSISTANCE_RUN_TERMINAL')
  choose(() => step(state, event({ eventId: 'late_help', helpId: 'H2', at: T(7) })),
    'ASSISTANCE_RUN_TERMINAL')

  const projected = projectAssistance([
    controlEvent({ eventId: 'stop_2', control: 'stop', at: T(6) }),
    replyEvent({ eventId: 'late_reply_2', at: T(7) }),
  ])
  assert.equal(projected.rejections.some(item => item.code === 'ASSISTANCE_RUN_TERMINAL'), true)

  let ended = emptyAssistanceState(PROJECT, RUN_B)
  ended = step(ended, event({ runId: RUN_B, eventId: 'end_help' }))
  ended = step(ended, replyEvent({ runId: RUN_B, eventId: 'end_reply' }))
  ended = step(ended, outcomeEvent({ runId: RUN_B, eventId: 'end_outcome', at: T(5) }))
  assert.equal(ended.control.terminal, true)
  choose(() => step(ended, replyEvent({ runId: RUN_B, eventId: 'after_end', at: T(6) })),
    'ASSISTANCE_RUN_TERMINAL')

  const activeRun = {
    runId: RUN, phase: 'develop', closed: false,
    route: { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'low' },
  }
  const before = {
    campaignId: 'campaign_synthetic_1',
    runs: [activeRun],
    settings: { budget: { maxMinutes: 120, maxTokens: 300000 } },
  }
  const paused = reviewAssistanceEvents({
    before,
    command: { type: 'paused' },
    result: {
      event: { type: 'paused', eventId: 'camp-E1', campaignId: 'campaign_synthetic_1', at: T(2) },
      snapshot: { campaignId: 'campaign_synthetic_1', runs: [activeRun] },
    },
    projectKey: PROJECT,
  })
  assert.equal(paused[0].control, 'pause')
  assert.equal(paused[0].linkedIds.campaignId, 'campaign_synthetic_1')
  const timeResume = reviewAssistanceEvents({
    before,
    command: {
      type: 'resumed', budgetAuthorization: ['budget.maxMinutes'],
      settings: { budget: { maxMinutes: 150, maxTokens: 300000 } },
    },
    result: {
      event: { type: 'resumed', eventId: 'camp-E2', campaignId: 'campaign_synthetic_1', at: T(3) },
      snapshot: { campaignId: 'campaign_synthetic_1', runs: [activeRun] },
    },
    projectKey: PROJECT,
  })
  assert.equal(timeResume[0].control, 'resume_time')
  const genericResume = reviewAssistanceEvents({
    before,
    command: {
      type: 'resumed', budgetAuthorization: true,
      settings: { budget: { maxMinutes: 150, maxTokens: 500000 } },
    },
    result: {
      event: { type: 'resumed', eventId: 'camp-E3', campaignId: 'campaign_synthetic_1', at: T(4) },
      snapshot: { campaignId: 'campaign_synthetic_1', runs: [activeRun] },
    },
    projectKey: PROJECT,
  })
  assert.equal(genericResume[0].control, 'resume')
  const stopped = reviewAssistanceEvents({
    before,
    command: { type: 'closed', outcome: 'cancelled' },
    result: {
      event: {
        type: 'closed', eventId: 'camp-E4', campaignId: 'campaign_synthetic_1',
        at: T(5), outcome: 'cancelled',
      },
      snapshot: { campaignId: 'campaign_synthetic_1', runs: [] },
    },
    projectKey: PROJECT,
  })
  assert.equal(stopped[0].control, 'stop')
})

test('UX-07 · archivio, migrazione idempotente, retention, cancellazione e privacy', t => {
  const env = tempStore(t)
  assert.throws(() => assistanceStorePaths({
    codexHome: env.projectRoot, projectRoot: env.projectRoot,
  }), error => error.code === 'ASSISTANCE_HOME_INSIDE_PROJECT')
  const ctx = { ...env, projectKey: PROJECT, runId: RUN }
  const first = appendAssistanceEvent({ ...ctx, event: event() })
  assert.equal(first.replayed, false)
  const replay = appendAssistanceEvent({ ...ctx, event: event() })
  assert.equal(replay.replayed, true)
  choose(() => appendAssistanceEvent({
    ...ctx, event: event({ reason: 'environment' }),
  }), 'ASSISTANCE_ID_CONFLICT')
  choose(() => syncRunEventAssistance({
    ...ctx, before: { attempt: 1 }, after: { action: 'guide', rev: 1 },
    event: 'help', id: 'H2', metadata: { prompt: 'synthetic' },
  }), 'ASSISTANCE_UNKNOWN_FIELD')

  const disabled = syncRunEventAssistance({
    ...env, projectKey: PROJECT, runId: RUN_B, before: { attempt: 1 },
    after: { action: 'guide', rev: 1 }, event: 'help', id: 'H1', enabled: false,
  })
  assert.equal(disabled.enabled, false)
  assert.equal(loadAssistanceEvents({ ...env, runId: RUN_B }).length, 0)

  const records = [
    {
      type: 'help', projectKey: PROJECT, runId: RUN_B, helpId: 'H1', at: T(1),
      prompt: 'segreto_sintetico', path: 'C:\\privato\\sintetico',
    },
    {
      type: 'reply', projectKey: PROJECT, runId: RUN_B, helpId: 'H1', at: T(2),
      engineAction: 'resume', text: 'testo_sintetico',
    },
    { type: 'aggregate', projectKey: PROJECT, runId: RUN_C, count: 1 },
  ]
  const migrated = migrateLegacyAssistanceStore({ ...env, records })
  assert.equal(migrated.migrated, 2)
  assert.deepEqual(migrated.aggregates, [{ projectKey: PROJECT, runId: RUN_C, count: 1 }])
  const migratedAgain = migrateLegacyAssistanceStore({ ...env, records: [...records].reverse() })
  assert.equal(migratedAgain.replayed, true)
  assert.equal(loadAssistanceEvents({ ...env, runId: RUN_B }).length, 2)
  const raw = fs.readFileSync(assistanceStorePaths({ ...env }).events, 'utf8')
  assert.doesNotMatch(raw, /segreto_sintetico|testo_sintetico|privato/)

  const legacy = migrateLegacyAssistance([
    { type: 'aggregate', runId: RUN_D, count: 3 },
  ], { projectKey: PROJECT })
  assert.equal(legacy.events.length, 0)
  assert.deepEqual(legacy.aggregates, [{ projectKey: PROJECT, runId: RUN_D, count: 3 }])

  const later = appendAssistanceEvent({
    ...env, projectKey: PROJECT, runId: RUN_C,
    event: event({ runId: RUN_C, eventId: 'later_help', at: T(20) }),
  })
  assert.equal(later.replayed, false)
  const purged = purgeAssistanceBefore({ ...env, before: T(10) })
  assert.equal(purged.deleted, 3)
  assert.equal(loadAssistanceEvents({ ...env, runId: RUN_C }).length, 1)
  assert.equal(deleteAssistanceRun({
    ...env, projectKey: PROJECT, runId: RUN_C,
  }).deleted, 1)
  assert.equal(loadAssistanceEvents({ ...env, runId: RUN_C }).length, 0)
})

test('UX-07 · adattatori Smart e review persistono solo dati sanificati', t => {
  const env = tempStore(t)
  const smartEvent = smartOutcomeAssistanceEvent({
    runRef: RUN,
    event: { eventId: 'dec_synthetic-E3', at: T(4), outcome: 'verified' },
    linked: {
      decisionId: 'dec_synthetic',
      role: 'develop',
      route: { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'high' },
    },
    root: { segmentId: 'segment_synthetic_1' },
    delivered: { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'high' },
    projectKey: PROJECT,
  })
  const normalized = normalizeAssistanceEvent(smartEvent)
  assert.equal(normalized.outcome, 'verified')
  assert.equal(normalized.role, 'worker')
  assert.equal(normalized.linkedIds.smartDecisionId, 'dec_synthetic')
  assert.doesNotMatch(JSON.stringify(normalized), /prompt|reasonText|testo/)

  const smartCtx = {
    codexHome: env.codexHome,
    cwd: env.projectRoot,
    projectKey: PROJECT,
  }
  const recordedSmart = recordSmartAssistance(smartCtx, {
    runRef: RUN,
    event: { eventId: 'dec_synthetic-E3', at: T(4), outcome: 'verified' },
    linked: {
      decisionId: 'dec_synthetic',
      role: 'develop',
      route: { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'high' },
    },
    root: { segmentId: 'segment_synthetic_1' },
    delivered: { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'high' },
  })
  assert.equal(recordedSmart.recorded, true)

  const run = {
    runId: RUN_B, phase: 'develop', closed: false,
    route: { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'low' },
  }
  const snapshot = { campaignId: 'campaign_synthetic_2', runs: [run] }
  const reviewCtx = {
    home: env.codexHome,
    cwd: env.projectRoot,
    projectKey: PROJECT,
    hashRawId: () => PROJECT,
  }
  const started = recordReviewAssistance(reviewCtx, {
    before: null,
    command: { type: 'run_linked', runId: RUN_B },
    result: {
      event: {
        type: 'run_linked', eventId: 'campaign_synthetic_2-E1', runId: RUN_B, at: T(1),
        route: run.route,
      },
      snapshot,
    },
  })
  assert.equal(started.recorded, 1)
  const paused = recordReviewAssistance(reviewCtx, {
    before: snapshot,
    command: { type: 'paused' },
    result: {
      event: {
        type: 'paused', eventId: 'campaign_synthetic_2-E2', at: T(2),
      },
      snapshot,
    },
  })
  assert.equal(paused.recorded, 1)
  const reviewState = readAssistanceRun({
    ...env, projectKey: PROJECT, runId: RUN_B,
  }).state
  assert.equal(reviewState.control.state, 'paused')
  assert.equal(reviewState.events.length, 2)
  const disabledReview = recordReviewAssistance({ ...reviewCtx, assistanceEnabled: false }, {
    before: snapshot, command: { type: 'paused' }, result: { replayed: false },
  })
  assert.equal(disabledReview.disabled, true)
})

test('UX-07 · proiezione oracolo A22-A25, import invertito e separazione progetti', () => {
  const makeRun = (runId, sequence) => {
    const events = []
    let index = 0
    const add = value => events.push({
      projectKey: PROJECT,
      runId,
      eventId: `${runId.slice(-1)}_${++index}`,
      ...value,
    })
    for (const stepName of sequence) {
      if (stepName === 'H1' || stepName === 'H2') {
        add({
          helpId: stepName,
          phase: 'help',
          type: 'help_requested',
          at: T(events.length + 1),
          reason: 'insufficient_proof',
          provenance: 'worker',
          requesterRef: 'worker_synthetic',
          role: 'worker',
        })
      } else if (stepName.startsWith('reply')) {
        add({
          helpId: stepName === 'reply2' ? 'H2' : 'H1',
          phase: 'reply',
          type: 'reply_recorded',
          at: T(events.length + 1),
          engineAction: 'resume',
          provenance: 'supervisor',
        })
      } else if (stepName.startsWith('attempt')) {
        add({
          helpId: stepName.endsWith('2') ? 'H2' : 'H1',
          phase: 'delivery',
          type: 'delivery_attempted',
          at: T(events.length + 1),
          deliveryAttempt: 1,
          channel: 'send_message',
          recipientRef: 'worker_synthetic',
          provenance: 'host',
        })
      } else if (stepName.startsWith('confirmed') || stepName.startsWith('unknown')) {
        add({
          helpId: stepName.endsWith('2') ? 'H2' : 'H1',
          phase: 'transport',
          type: 'delivery_result',
          at: T(events.length + 1),
          deliveryAttempt: 1,
          deliveryState: stepName.startsWith('confirmed') ? 'confirmed' : 'unknown',
          provenance: 'host',
        })
      } else if (stepName === 'replace') {
        add({
          helpId: null,
          phase: 'control',
          type: 'run_control',
          at: T(events.length + 1),
          control: 'replace',
          provenance: 'engine',
        })
      } else if (stepName === 'verified') {
        add({
          helpId: null,
          phase: 'outcome',
          type: 'run_outcome',
          at: T(events.length + 1),
          outcome: 'verified',
          provenance: 'engine',
        })
      }
    }
    return events
  }
  const events = [
    ...makeRun(RUN, ['H1', 'reply1', 'attempt1', 'confirmed1', 'verified']),
    ...makeRun(RUN_B, ['H1', 'reply1', 'attempt1', 'confirmed1', 'H2', 'reply2', 'attempt2', 'confirmed2', 'verified']),
    ...makeRun(RUN_C, ['H1', 'reply1', 'attempt1', 'unknown1', 'replace', 'verified']),
    ...makeRun(RUN_D, ['H1']),
  ]
  const forward = projectAssistance(events)
  const reverse = projectAssistance([...events].reverse())
  assert.equal(forward.rejections.length, 0)
  assert.equal(reverse.rejections.length, 0)
  assert.deepEqual(assistanceCounts(forward), assistanceCounts(reverse))
  assert.deepEqual(assistanceCounts(forward), {
    requests: { H1: 4, H2: 1, other: 0 },
    replies: { H1: 3, H2: 1, other: 0 },
    confirmed: 3,
    unknown: 1,
    pending: 1,
    replacements: 1,
    takeovers: 0,
    appliedVerified: 0,
    permissionIncidents: 0,
  })
  const duplicated = projectAssistance([...events, ...events])
  assert.deepEqual(assistanceCounts(duplicated), assistanceCounts(forward))

  const otherEvents = events.map(item => ({
    ...item,
    projectKey: OTHER_PROJECT,
  }))
  const both = projectAssistance([...events, ...otherEvents])
  assert.equal(both.runs.length, 8)
  assert.deepEqual(assistanceCounts(both).requests, { H1: 8, H2: 2, other: 0 })
})
