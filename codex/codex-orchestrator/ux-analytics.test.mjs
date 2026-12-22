import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'

import {
  computeUxAnalytics,
  normalizeUxFilters,
  summarizeUxLatency,
} from './plugins/codex-orchestrator/analytics/metrics/ux-assistance.mjs'
import {
  importUxAssistanceEvents,
  importUxLegacyAggregates,
  loadUxAnalyticsData,
  openUxAnalyticsDb,
  deleteUxAnalyticsData,
  excludeUxProject,
  syncUxAnalytics,
} from './plugins/codex-orchestrator/analytics/storage/ux-db.mjs'
import {
  getUxAnalyticsStatus,
  getUxAnalyticsView,
} from './plugins/codex-orchestrator/analytics/ux-api.mjs'
import {
  readUxAssistanceSource,
  readUxContinuitySource,
  readUxSmartSource,
} from './plugins/codex-orchestrator/analytics/sources/ux-sources.mjs'
import { appendAssistanceEvent } from './plugins/codex-orchestrator/ux/assistance-store.mjs'
import {
  createContinuityStore,
  closeSupervisionSegmentStore,
  openSupervisionSegmentStore,
} from './plugins/codex-orchestrator/ux/continuity-store.mjs'
import {
  addPolicyDecisionAdapter,
} from './plugins/codex-orchestrator/ux/policy-cli.mjs'
import { setCollectionEnabled } from './plugins/codex-orchestrator/analytics/settings.mjs'
import { resolveAnalyticsPaths } from './plugins/codex-orchestrator/analytics/paths.mjs'
import { openAnalyticsDb as openLegacyAnalyticsDb } from './plugins/codex-orchestrator/analytics/storage/db.mjs'
import { buildCostContext } from './plugins/codex-orchestrator/analytics/metrics/costs.mjs'
import {
  getModels,
  getOrchestration,
  parseFilters,
} from './plugins/codex-orchestrator/analytics/metrics/queries.mjs'

const FIXTURE = new URL('./plugins/codex-orchestrator/analytics/fixtures/ux-oracle.json', import.meta.url)
const ORACLE = new URL('./fixtures/ux/oracle.json', import.meta.url)

function fixture() {
  return JSON.parse(fs.readFileSync(FIXTURE, 'utf8'))
}

function tempRoot(t) {
  const root = fs.mkdtempSync(join(os.tmpdir(), 'cxo-ux-analytics-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const codexHome = join(root, 'codex-home')
  const projectRoot = join(root, 'project')
  fs.mkdirSync(codexHome, { recursive: true })
  fs.mkdirSync(projectRoot, { recursive: true })
  return { root, codexHome, projectRoot }
}

function helpEvent(projectKey, runId, helpId, at, extra = {}) {
  return {
    schemaVersion: 1,
    eventId: `${projectKey}_${runId}_${helpId}_help`,
    projectKey,
    runId,
    helpId,
    phase: 'help',
    type: 'help_requested',
    at,
    requesterRef: `${runId}_worker`,
    role: 'worker',
    model: 'gpt-6.3-astra',
    provider: 'openai',
    effort: 'medium',
    reason: 'environment',
    blocking: true,
    provenance: 'worker',
    ...extra,
  }
}

function replyEvent(projectKey, runId, helpId, at, extra = {}) {
  const { suffix = 1, ...eventFields } = extra
  return {
    schemaVersion: 1,
    eventId: `${projectKey}_${runId}_${helpId}_reply_${suffix}`,
    projectKey,
    runId,
    helpId,
    phase: 'reply',
    type: 'reply_recorded',
    at,
    engineAction: 'resume',
    supervisorRef: 'supervisor_1',
    provenance: 'supervisor',
    ...eventFields,
  }
}

function deliveryEvents(projectKey, runId, helpId, at, state = 'confirmed', attempt = 1) {
  const base = `${projectKey}_${runId}_${helpId}`
  return [
    {
      schemaVersion: 1,
      eventId: `${base}_delivery_${attempt}`,
      projectKey,
      runId,
      helpId,
      phase: 'delivery',
      type: 'delivery_attempted',
      at: new Date(Date.parse(at) + 1000).toISOString(),
      deliveryAttempt: attempt,
      channel: 'send_message',
      recipientRef: `${runId}_worker`,
      requesterRef: `${runId}_worker`,
      provenance: 'supervisor',
    },
    {
      schemaVersion: 1,
      eventId: `${base}_transport_${attempt}`,
      projectKey,
      runId,
      helpId,
      phase: 'transport',
      type: 'delivery_result',
      at: new Date(Date.parse(at) + 2000).toISOString(),
      deliveryAttempt: attempt,
      deliveryState: state,
      provenance: 'host',
    },
  ]
}

function outcomeEvent(projectKey, runId, at, outcome = 'verified') {
  return {
    schemaVersion: 1,
    eventId: `${projectKey}_${runId}_outcome`,
    projectKey,
    runId,
    phase: 'outcome',
    type: 'run_outcome',
    at,
    outcome,
    provenance: 'engine',
  }
}

function minimalDraft(projectKey, overrides = {}) {
  const route = { provider: 'openai', model: 'gpt-6.3-astra', effort: 'medium' }
  return {
    projectKey,
    risk: 0,
    objective: { category: 'coding', summaryRef: 'goal_fixture' },
    supervisor: {
      configured: route,
      effective: route,
      source: 'configured',
      preference: null,
      warningKey: null,
    },
    source: {
      configVersion: 'cfg_fixture_1',
      policyRevision: { global: 1, project: null },
      assistanceRevision: 'assist_fixture_1',
      resourceRevision: null,
    },
    activities: [],
    files: [],
    proofs: [],
    runs: [{
      runId: 'run_fixture_1',
      status: 'paused',
      action: 'guide',
      counters: { rev: 2, attempt: 1, corrections: 0, help: 1, spawns: 1, round: 0 },
      limits: { maxRounds: 2, maxCorrections: 1, maxAttempts: 2, maxEvents: 8, maxSpawns: 4, timeLimit: 120 },
      consumption: { tokens: null, cost: null },
      pendingHelpId: 'H1',
      workerRef: 'worker_fixture_1',
    }],
    campaigns: [],
    reviews: [],
    workers: [],
    pendingHelp: [],
    resources: [],
    budgets: { tokensUsed: null, cost: null, limits: { maxTokens: null, maxCost: null } },
    limits: { maxRounds: 2, maxCorrections: 1, maxAttempts: 2, maxEvents: 8, maxSpawns: 4, timeLimit: 120 },
    recipient: null,
    ...overrides,
  }
}

test('UX-09/A26-A27: oracolo A-E, import invertito, duplicati e progetti distinti', async t => {
  const fx = fixture()
  const oracle = JSON.parse(fs.readFileSync(ORACLE, 'utf8'))
  assert.deepEqual(fx.expected, oracle.expected)
  const normal = computeUxAnalytics({
    events: fx.events,
    legacyAggregates: fx.legacyAggregates,
  }, { now: '2026-12-21T10:20:00.000Z' })
  const reversed = computeUxAnalytics({
    events: [...fx.events].reverse().concat(fx.events.slice(0, 5)),
    legacyAggregates: [...fx.legacyAggregates, ...fx.legacyAggregates],
  }, { now: '2026-12-21T10:20:00.000Z' })
  for (const view of [normal, reversed]) {
    assert.equal(view.summary.requests.H1, oracle.expected.requests[0])
    assert.equal(view.summary.requests.H2, oracle.expected.requests[1])
    assert.equal(view.summary.replies.H1, oracle.expected.replies[0])
    assert.equal(view.summary.replies.H2, oracle.expected.replies[1])
    assert.equal(view.summary.deliveries.confirmed, oracle.expected.confirmed)
    assert.equal(view.summary.deliveries.unknown, oracle.expected.unknown)
    assert.equal(view.summary.pending, oracle.expected.pending)
    assert.equal(view.summary.legacy.helpCount, oracle.expected.legacy)
    assert.equal(view.summary.legacy.aggregates, 1)
    assert.equal(view.summary.replacements, oracle.expected.replacements)
    assert.equal(view.summary.successAfter.H1.numerator, oracle.expected.success[0][0])
    assert.equal(view.summary.successAfter.H1.denominator, oracle.expected.success[0][1])
    assert.equal(view.summary.successAfter.H2.numerator, oracle.expected.success[1][0])
    assert.equal(view.summary.successAfter.H2.denominator, oracle.expected.success[1][1])
    assert.equal(view.summary.successAfter.H1.display, '1/3')
    assert.equal(view.summary.successAfter.H2.display, '1/1')
    assert.equal(view.summary.latency.H1.count, 3)
    assert.equal(view.summary.latency.H1.medianMs, 60000)
    assert.equal(view.summary.latency.H1.p95Ms, 60000)
    assert.equal(view.summary.costs.status, 'N/D')
    assert.equal(view.summary.costs.byCurrency.EUR, undefined)
    const oracleSupervisor = view.supervisors.replyRefs.find(
      item => item.supervisorRef === 'supervisor_oracle',
    )
    assert.equal(oracleSupervisor?.sameWorkerSuccesses, 2)
  }

  // Stessi ID di evento/run in un secondo progetto: restano distinti.
  const secondProjectEvents = fx.events.map(event => ({
    ...event,
    projectKey: 'project_oracle_second',
  }))
  const combined = computeUxAnalytics({
    events: [...fx.events, ...secondProjectEvents],
    legacyAggregates: fx.legacyAggregates,
  })
  assert.equal(combined.summary.requests.H1, 8)
  assert.equal(combined.summary.requests.H2, 2)
  assert.equal(combined.summary.replies.H1, 6)
  assert.equal(combined.summary.replies.H2, 2)
  assert.equal(combined.summary.successAfter.H1.numerator, 2)
  assert.equal(combined.summary.successAfter.H1.denominator, 6)
  const filtered = computeUxAnalytics({
    events: [...fx.events, ...secondProjectEvents],
    legacyAggregates: fx.legacyAggregates,
  }, { filters: { projectKey: 'project_oracle_second' } })
  assert.equal(filtered.summary.requests.total, 5)
  assert.equal(filtered.summary.legacy.helpCount, 0)
  assert.equal(filtered.requests.every(item => item.projectKey === 'project_oracle_second'), true)

  // Persistenza idempotente con import invertito e duplicato.
  const env = tempRoot(t)
  const db = await openUxAnalyticsDb(env.codexHome)
  try {
    const reversedEvents = [...fx.events].reverse()
    const first = importUxAssistanceEvents(db, reversedEvents)
    const second = importUxAssistanceEvents(db, fx.events)
    const aggregates = importUxLegacyAggregates(db, fx.legacyAggregates)
    assert.equal(first.inserted, fx.events.length)
    assert.equal(second.inserted, 0)
    assert.equal(second.duplicate, fx.events.length)
    assert.equal(aggregates.inserted, 1)
    const persisted = computeUxAnalytics(loadUxAnalyticsData(db))
    assert.equal(persisted.summary.requests.H1, 4)
    assert.equal(persisted.summary.successAfter.H1.display, '1/3')
    assert.equal(persisted.summary.legacy.helpCount, 1)
  } finally {
    db.close()
  }
})

test('UX-09/A27: H3, orfani, tempi negativi, filtri e denominatore nullo', () => {
  const projectKey = 'project_edge'
  const events = []
  for (const [index, helpId] of [['0', 'H1'], ['1', 'H2'], ['2', 'H3']]) {
    const at = `2026-12-21T11:0${index}:00.000Z`
    const replyAt = `2026-12-21T11:0${index}:20.000Z`
    events.push(helpEvent(projectKey, 'run_edges', helpId, at))
    events.push(replyEvent(projectKey, 'run_edges', helpId, replyAt, {
      suffix: helpId,
      tokens: 50,
      cost: helpId === 'H1' ? { currency: 'EUR', amountMinor: 12 } : null,
    }))
    events.push(...deliveryEvents(projectKey, 'run_edges', helpId, replyAt))
  }
  events.push(outcomeEvent(projectKey, 'run_edges', '2026-12-21T11:03:00.000Z'))
  // Reply orfana: nessuna richiesta corrispondente.
  events.push({
    schemaVersion: 1,
    eventId: 'evt_orphan_reply',
    projectKey,
    runId: 'run_orphan',
    helpId: 'H1',
    phase: 'reply',
    type: 'reply_recorded',
    at: '2026-12-21T11:00:00.000Z',
    engineAction: 'resume',
    provenance: 'supervisor',
  })
  // Reply con istante precedente alla richiesta: non deve entrare nella latenza.
  events.push(helpEvent(projectKey, 'run_negative', 'H1', '2026-12-21T11:10:00.000Z'))
  events.push(replyEvent(projectKey, 'run_negative', 'H1', '2026-12-21T11:09:00.000Z'))

  const view = computeUxAnalytics({ events })
  assert.equal(view.summary.requests.H1, 2)
  assert.equal(view.summary.requests.H2, 1)
  assert.equal(view.summary.requests.other, 1)
  assert.equal(view.summary.requests.H1, 2, 'H3 non deve essere classificato come H1')
  assert.equal(view.summary.replies.H1, 1)
  assert.equal(view.summary.replies.other, 1)
  assert.equal(view.summary.orphans.total >= 2, true)
  assert.equal(view.summary.latency.H1.count, 1)
  assert.equal(view.summary.latency.H1.excluded.negative >= 1, true)
  assert.equal(view.summary.latency.other.count, 1)
  assert.equal(view.summary.latency.other.medianMs, 20000)
  assert.equal(view.requests.some(request => request.helpId === 'H3'), true)

  const empty = computeUxAnalytics({ events }, {
    filters: { model: 'deepseek/deepseek-v4.1-flash', h: 'H2' },
  })
  assert.equal(empty.summary.requests.total, 0)
  assert.equal(empty.summary.successAfter.H1.denominator, 0)
  assert.equal(empty.summary.successAfter.H1.rate, null)
  assert.equal(empty.summary.successAfter.H1.display, 'N/D')
  assert.equal(empty.summary.latency.H1.medianMs, null)
  assert.equal(empty.summary.latency.H1.p95Ms, null)

  const latency = summarizeUxLatency([null, 100, -5, 300])
  assert.deepEqual(latency, {
    count: 2,
    medianMs: 200,
    p95Ms: 300,
    excluded: { missing: 1, negative: 1 },
  })
  assert.throws(() => normalizeUxFilters({ from: '2026-12-21T12:00:00Z', to: '2026-12-21T11:00:00Z' }),
    error => error.code === 'UX_ANALYTICS_INVALID_FILTER')
})

test('UX-09/A28-A29: continuità reale, identità, valute separate, policy senza consensi', async t => {
  const env = tempRoot(t)
  const projectKey = 'project_continuity_analytics'
  const created = createContinuityStore({
    codexHome: env.codexHome,
    projectRoot: env.projectRoot,
    projectKey,
    draft: minimalDraft(projectKey, {
      supervisor: {
        configured: { provider: 'openai', model: 'gpt-6.3-astra', effort: 'medium' },
        effective: { provider: 'openai', model: 'gpt-6.2-sol', effort: 'high' },
        source: 'configured',
        preference: null,
        warningKey: null,
      },
    }),
    expiresAt: '2026-12-21T12:00:00.000Z',
    now: '2026-12-21T10:00:00.000Z',
  })
  assert.ok(created.snapshotId)
  openSupervisionSegmentStore({
    codexHome: env.codexHome,
    projectRoot: env.projectRoot,
    segmentId: 'seg_astra',
    projectKey,
    snapshotId: created.snapshotId,
    route: { provider: 'openai', model: 'gpt-6.3-astra', effort: 'medium' },
    startedAt: '2026-12-21T10:00:00.000Z',
    now: '2026-12-21T10:00:00.000Z',
  })
  closeSupervisionSegmentStore({
    codexHome: env.codexHome,
    projectRoot: env.projectRoot,
    segmentId: 'seg_astra',
    endedAt: '2026-12-21T10:30:00.000Z',
    tokens: 100,
    cost: { currency: 'EUR', amountMinor: 50 },
    outcome: 'completed',
    now: '2026-12-21T10:30:00.000Z',
  })
  openSupervisionSegmentStore({
    codexHome: env.codexHome,
    projectRoot: env.projectRoot,
    segmentId: 'seg_sol',
    projectKey,
    snapshotId: created.snapshotId,
    route: { provider: 'openai', model: 'gpt-6.2-sol', effort: 'high' },
    startedAt: '2026-12-21T10:30:00.000Z',
    now: '2026-12-21T10:30:00.000Z',
  })
  closeSupervisionSegmentStore({
    codexHome: env.codexHome,
    projectRoot: env.projectRoot,
    segmentId: 'seg_sol',
    endedAt: '2026-12-21T10:40:00.000Z',
    tokens: 200,
    cost: { currency: 'USD', amountMinor: 30 },
    outcome: 'completed',
    now: '2026-12-21T10:40:00.000Z',
  })
  openSupervisionSegmentStore({
    codexHome: env.codexHome,
    projectRoot: env.projectRoot,
    segmentId: 'seg_incomplete',
    projectKey,
    snapshotId: created.snapshotId,
    route: { provider: 'openai', model: 'gpt-6.2-sol', effort: 'high' },
    startedAt: '2026-12-21T10:40:00.000Z',
    now: '2026-12-21T10:40:00.000Z',
  })
  closeSupervisionSegmentStore({
    codexHome: env.codexHome,
    projectRoot: env.projectRoot,
    segmentId: 'seg_incomplete',
    endedAt: '2026-12-21T10:50:00.000Z',
    tokens: null,
    cost: null,
    outcome: 'unknown',
    now: '2026-12-21T10:50:00.000Z',
  })

  // Eventi con due valute, una mancante, cambio supervisore e link Smart.
  const events = [
    helpEvent(projectKey, 'run_fixture_1', 'H1', '2026-12-21T10:01:00.000Z'),
    replyEvent(projectKey, 'run_fixture_1', 'H1', '2026-12-21T10:02:00.000Z', {
      suffix: 'a',
      supervisorRef: 'sup_alpha',
      tokens: 100,
      cost: { currency: 'EUR', amountMinor: 15 },
    }),
    ...deliveryEvents(projectKey, 'run_fixture_1', 'H1', '2026-12-21T10:02:00.000Z'),
    helpEvent(projectKey, 'run_fixture_1', 'H2', '2026-12-21T10:03:00.000Z'),
    replyEvent(projectKey, 'run_fixture_1', 'H2', '2026-12-21T10:04:00.000Z', {
      suffix: 'b',
      supervisorRef: 'sup_beta',
      tokens: 80,
      cost: { currency: 'USD', amountMinor: 20 },
    }),
    ...deliveryEvents(projectKey, 'run_fixture_1', 'H2', '2026-12-21T10:04:00.000Z'),
    outcomeEvent(projectKey, 'run_fixture_1', '2026-12-21T10:05:00.000Z'),
    helpEvent(projectKey, 'run_missing_cost', 'H1', '2026-12-21T10:06:00.000Z'),
    replyEvent(projectKey, 'run_missing_cost', 'H1', '2026-12-21T10:07:00.000Z', {
      suffix: 'c',
      supervisorRef: 'sup_alpha',
    }),
  ]
  for (const event of events) {
    appendAssistanceEvent({
      codexHome: env.codexHome,
      projectRoot: env.projectRoot,
      event,
    })
  }

  // Una decisione policy sintetica con ID riconoscibile non deve comparire in chiaro.
  addPolicyDecisionAdapter({
    codexHome: env.codexHome,
    projectRoot: env.projectRoot,
    projectKey,
  }, 'project', {
    id: 'decision_sensitive_marker',
    effect: 'allow',
    kind: 'supervisor-context',
    model: 'gpt-6.2-sol',
    provider: 'openai',
    role: 'supervisor',
    projectKey,
    contextApproved: true,
    source: 'test',
  }, { now: '2026-12-21T10:00:00.000Z' })

  const beforeContinuity = fs.readFileSync(
    join(env.codexHome, 'orchestrator', 'ux-continuity', 'v1', 'state.json'),
    'utf8',
  )
  const sync = await syncUxAnalytics({
    codexHome: env.codexHome,
    projectRoot: env.projectRoot,
    extraProjectRoots: [],
    now: '2026-12-21T10:55:00.000Z',
  })
  assert.equal(sync.skipped, false)
  assert.equal(sync.continuity.snapshots.inserted, 1)
  assert.equal(sync.continuity.segments.inserted, 3)
  const view = await getUxAnalyticsView({
    codexHome: env.codexHome,
    projectRoot: env.projectRoot,
    now: '2026-12-21T10:55:00.000Z',
  })
  assert.equal(view.summary.requests.H1, 2)
  assert.equal(view.summary.requests.H2, 1)
  assert.equal(view.summary.replacements, 0)
  assert.equal(view.summary.successAfter.H1.numerator, 0, 'H2 successiva esclude il successo H1')
  assert.equal(view.summary.successAfter.H2.numerator, 1)
  assert.equal(view.summary.costs.byCurrency.EUR.amountMinor, 15)
  assert.equal(view.summary.costs.byCurrency.USD.amountMinor, 20)
  assert.deepEqual(Object.keys(view.summary.costs.byCurrency).sort(), ['EUR', 'USD'])
  assert.equal(view.summary.costs.missingCostRequests, 1)
  assert.equal(view.summary.costs.status, 'partial')
  assert.equal(view.summary.costs.tokens.total, 180)
  assert.equal(view.supervisors.segmentSummary.totals.tokens, 300)
  assert.deepEqual(view.supervisors.segmentSummary.totals.costs, { EUR: 50, USD: 30 })
  assert.equal(view.supervisors.coverage.tokensMissing, 1)
  assert.equal(view.supervisors.coverage.costMissing, 1)
  assert.equal(view.supervisors.coverage.attributedToRequests, 0)
  assert.equal(view.supervisors.coverage.sharedSegments >= 1, true)
  assert.equal(view.supervisors.routeChanges >= 1, true)
  assert.equal(view.supervisors.replyHandoffs, 1)
  assert.equal(view.supervisors.replyRefs.length, 2)
  assert.equal(view.identity.observations.divergent, 1)
  assert.equal(view.identity.warningKeys, 1)
  assert.equal(view.requests[0].setupVersion, 'cfg_fixture_1')
  const setupFiltered = await getUxAnalyticsView({
    codexHome: env.codexHome,
    projectRoot: env.projectRoot,
    filters: { setup: 'cfg_fixture_1' },
    now: '2026-12-21T10:55:00.000Z',
  })
  assert.equal(setupFiltered.summary.requests.total, 2)
  const publicJson = JSON.stringify(view)
  assert.doesNotMatch(publicJson, /decision_sensitive_marker/)
  assert.equal(view.policy.available, true)
  assert.deepEqual(Object.keys(view.policy.decisions).sort(), ['allow', 'deny'])
  const afterContinuity = fs.readFileSync(
    join(env.codexHome, 'orchestrator', 'ux-continuity', 'v1', 'state.json'),
    'utf8',
  )
  assert.equal(afterContinuity, beforeContinuity, 'La sync analytics non modifica il documento di ripresa')

  const status = await getUxAnalyticsStatus({ codexHome: env.codexHome, projectRoot: env.projectRoot })
  assert.equal(status.database.exists, true)
  assert.equal(status.database.schemaVersion, 1)
  assert.equal(status.lastSyncAt, '2026-12-21T10:55:00.000Z')
  assert.equal(JSON.stringify(status).includes('decision_sensitive_marker'), false)
})

test('UX-09/A26-A29: sorgenti reali plugin, marker rifiutati, disabilitazione e reimport bloccato', async t => {
  const env = tempRoot(t)
  const projectKey = 'project_sources'
  const valid = helpEvent(projectKey, 'run_source', 'H1', '2026-12-21T09:00:00.000Z')
  appendAssistanceEvent({
    codexHome: env.codexHome,
    projectRoot: env.projectRoot,
    event: valid,
  })
  // Una sorgente manomessa con campo libero e marcatore sintetico deve essere scartata.
  const sourcePath = join(env.codexHome, 'orchestrator', 'ux-assistance', 'v1', 'events.jsonl')
  const privateMarker = 'PRIVATE_MARKER_7f0c_not_to_export'
  fs.appendFileSync(sourcePath, JSON.stringify({
    ...helpEvent(projectKey, 'run_marker', 'H1', '2026-12-21T09:01:00.000Z'),
    eventId: 'evt_marker_rejected',
    prompt: privateMarker,
  }) + '\n', 'utf8')
  const parsed = readUxAssistanceSource({ codexHome: env.codexHome, projectRoot: env.projectRoot })
  assert.equal(parsed.events.length, 1)
  assert.equal(parsed.anomalies, 1)
  assert.equal(JSON.stringify(parsed).includes(privateMarker), false)
  // La riga ostile non deve restare nel registro operativo usato dalle prove successive.
  const cleanSource = fs.readFileSync(sourcePath, 'utf8').split(/\r?\n/).filter(line => {
    if (!line.trim()) return false
    try { return JSON.parse(line).eventId !== 'evt_marker_rejected' } catch { return false }
  }).join('\n') + '\n'
  fs.writeFileSync(sourcePath, cleanSource, { encoding: 'utf8', mode: 0o600 })

  // Legacy orchestrator: un run aggregato e un run con eventi help/reply completi.
  const runsDir = join(env.projectRoot, '.orchestrator', 'runs')
  fs.mkdirSync(runsDir, { recursive: true })
  const legacyUuidA = '11111111-1111-4111-8111-111111111111'
  const legacyUuidB = '22222222-2222-4222-8222-222222222222'
  fs.writeFileSync(join(runsDir, `${legacyUuidA}.json`), JSON.stringify({
    run: legacyUuidA,
    help: 1,
    startedAt: '2026-12-21T08:00:00.000Z',
  }))
  fs.writeFileSync(join(runsDir, `${legacyUuidB}.json`), JSON.stringify({
    run: legacyUuidB,
    help: 1,
    startedAt: '2026-12-21T08:10:00.000Z',
  }))
  fs.writeFileSync(join(runsDir, `${legacyUuidB}.events.jsonl`), [
    JSON.stringify({
      rev: 1, type: 'help', helpId: 'H1', attempt: 1,
      at: '2026-12-21T08:10:01.000Z',
    }),
    JSON.stringify({
      rev: 2, type: 'reply', helpId: 'H1', attempt: 1,
      at: '2026-12-21T08:11:01.000Z', action: 'resume',
    }),
  ].join('\n') + '\n')

  const sync = await syncUxAnalytics({
    codexHome: env.codexHome,
    projectRoot: env.projectRoot,
    extraProjectRoots: [env.projectRoot],
    now: '2026-12-21T09:10:00.000Z',
  })
  assert.equal(sync.skipped, false)
  assert.equal(sync.legacy.inserted, 1, 'un solo aggregato storico')
  assert.equal(sync.assistance.inserted, 3, 'evento nuovo e due eventi legacy migrati')
  const view = await getUxAnalyticsView({
    codexHome: env.codexHome,
    projectRoot: env.projectRoot,
    now: '2026-12-21T09:10:00.000Z',
  })
  assert.equal(JSON.stringify(view).includes(privateMarker), false)
  assert.equal(view.summary.legacy.helpCount, 1)
  assert.equal(view.summary.requests.total >= 1, true)
  assert.equal(view.requests.some(request => request.reason === 'permissions'), false)

  // Telemetria disattivata: nessun nuovo evento con marcatore entra nel DB.
  setCollectionEnabled(false, env.codexHome)
  appendAssistanceEvent({
    codexHome: env.codexHome,
    projectRoot: env.projectRoot,
    event: helpEvent('project_disabled_marker', 'run_disabled', 'H1', '2025-12-20T09:02:00.000Z'),
  })
  const skipped = await syncUxAnalytics({
    codexHome: env.codexHome,
    projectRoot: env.projectRoot,
    now: '2026-12-21T09:12:00.000Z',
  })
  assert.equal(skipped.skipped, true)
  assert.equal(skipped.reason, 'telemetry_disabled')
  const disabledView = await getUxAnalyticsView({
    codexHome: env.codexHome,
    projectRoot: env.projectRoot,
    now: '2026-12-21T09:12:00.000Z',
  })
  assert.equal(disabledView.sourceState.telemetryEnabled, false)
  assert.equal(JSON.stringify(disabledView).includes('project_disabled_marker'), false)

  // Riattivazione, esclusione progetto e reimport: i dati esclusi restano assenti.
  setCollectionEnabled(true, env.codexHome)
  await syncUxAnalytics({
    codexHome: env.codexHome,
    projectRoot: env.projectRoot,
    now: '2026-12-21T09:13:00.000Z',
  })
  let db = await openUxAnalyticsDb(env.codexHome)
  try {
    excludeUxProject(db, 'project_disabled_marker', { nowIso: '2026-12-21T09:14:00.000Z' })
  } finally {
    db.close()
  }
  await syncUxAnalytics({
    codexHome: env.codexHome,
    projectRoot: env.projectRoot,
    now: '2026-12-21T09:15:00.000Z',
  })
  const excludedView = await getUxAnalyticsView({
    codexHome: env.codexHome,
    projectRoot: env.projectRoot,
    now: '2026-12-21T09:15:00.000Z',
  })
  assert.equal(JSON.stringify(excludedView).includes('project_disabled_marker'), false)

  // Cancellazione per progetto: il reimport della stessa sorgente non lo ripristina.
  db = await openUxAnalyticsDb(env.codexHome)
  try {
    const deleted = deleteUxAnalyticsData(db, {
      projectKey,
      nowIso: '2026-12-21T09:16:00.000Z',
    })
    assert.equal(deleted.deleted.events >= 1, true)
  } finally {
    db.close()
  }
  await syncUxAnalytics({
    codexHome: env.codexHome,
    projectRoot: env.projectRoot,
    now: '2026-12-21T09:17:00.000Z',
  })
  const afterDelete = await getUxAnalyticsView({
    codexHome: env.codexHome,
    projectRoot: env.projectRoot,
    now: '2026-12-21T09:17:00.000Z',
  })
  assert.equal(afterDelete.requests.some(request => request.projectKey === projectKey), false)
  assert.equal(JSON.stringify(afterDelete).includes(privateMarker), false)

  // CODEX_HOME dentro il progetto è rifiutato.
  await assert.rejects(
    () => openUxAnalyticsDb(join(env.projectRoot, '.codex-inside'), {
      projectRoot: env.projectRoot,
    }),
    error => error.code === 'UX_ANALYTICS_HOME_INSIDE_PROJECT',
  )
})

test('UX-09: lettore Smart valida il flusso chiuso e non copia campi liberi', t => {
  const env = tempRoot(t)
  const projectKey = 'project_smart_fixture'
  const eventsDir = join(env.codexHome, 'orchestrator', 'smart', 'events', projectKey)
  fs.mkdirSync(eventsDir, { recursive: true })
  const route = { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'high' }
  const stream = [
    {
      schemaVersion: 1,
      eventId: 'decision_fixture-E1',
      type: 'decided',
      requestGroupId: 'request_fixture',
      decisionId: 'decision_fixture',
      revision: 1,
      at: '2026-12-21T09:00:00.000Z',
      supervisorRef: 'supervisor_fixture',
      algorithmVersion: 'smart-v1',
      configVersion: 'cfg_smart_fixture',
      runRef: null,
      decision: {
        schemaVersion: 1,
        action: 'delegate',
        reasons: ['isolated_context'],
        score: 4,
        level: 2,
        route,
        estimatedNetContextTokens: 2000,
        confidence: 'estimated',
        reportTokenLimit: 600,
        workerBudgetRemaining: 2,
      },
      role: 'develop',
      category: 'coding',
      complexity: 1,
      risk: 0,
      uncertainty: 1,
      independent: false,
      verification: 'not_verified',
      estimates: {
        newContextTokens: null,
        alreadyInChatTokens: null,
        coordinationTokens: null,
        reportTokens: null,
        verificationTokens: null,
        repetitiveOperations: null,
        fileCount: null,
      },
      estimateProvenance: 'none',
      coverage: 'none',
    },
    {
      schemaVersion: 1,
      eventId: 'decision_fixture-E2',
      type: 'worker_linked',
      requestGroupId: 'request_fixture',
      decisionId: 'decision_fixture',
      revision: 2,
      at: '2026-12-21T09:00:05.000Z',
      supervisorRef: 'supervisor_fixture',
      algorithmVersion: 'smart-v1',
      configVersion: 'cfg_smart_fixture',
      runRef: 'run_smart_fixture',
      unitId: 'unit_fixture',
      attempt: 1,
      reservationId: 'reservation_fixture',
      role: 'develop',
      route,
      estimatedNetContextTokens: 2000,
      reportTokenLimit: 600,
    },
  ]
  fs.writeFileSync(join(eventsDir, 'request_fixture.jsonl'),
    stream.map(item => JSON.stringify(item)).join('\n') + '\n')
  const smart = readUxSmartSource({ codexHome: env.codexHome })
  assert.equal(smart.anomalies, 0)
  assert.equal(smart.links.length, 1)
  assert.equal(smart.links[0].configVersion, 'cfg_smart_fixture')
  assert.equal(smart.links[0].projectKey, projectKey)
  // Un campo libero ostile rende invalido l'intero flusso e non viene copiato.
  fs.writeFileSync(join(eventsDir, 'request_bad.jsonl'),
    JSON.stringify({ ...stream[0], eventId: 'decision_bad-E1', transcript: 'PRIVATE_STREAM_MARKER' }) + '\n')
  const withBad = readUxSmartSource({ codexHome: env.codexHome })
  assert.equal(withBad.anomalies, 1)
  assert.equal(JSON.stringify(withBad).includes('PRIVATE_STREAM_MARKER'), false)
})

test('UX-09: getOrchestration storico separa H3/ignoti e getModels non moltiplica total_help', async t => {
  const env = tempRoot(t)
  const db = await openLegacyAnalyticsDb(resolveAnalyticsPaths(env.codexHome).analyticsDir)
  try {
    const insertRun = db.prepare(`
      INSERT INTO runs(
        run_id, profile, role, category, status, final_action, total_help,
        started_at, updated_at, finished_at, effective_level, score
      ) VALUES (?, 'Adaptive', 'develop', 'coding', ?, ?, ?, ?, ?, ?, 4, 4)
    `)
    insertRun.run(
      'run_model_help', 'verified', 'verified', 5,
      '2026-12-21T12:00:00.000Z', '2026-12-21T12:10:00.000Z', '2026-12-21T12:10:00.000Z',
    )
    insertRun.run(
      'run_aggregate_only', 'verified', 'verified', 2,
      '2026-12-21T12:11:00.000Z', '2026-12-21T12:12:00.000Z', '2026-12-21T12:12:00.000Z',
    )
    const insertAttempt = db.prepare(`
      INSERT INTO attempts(
        run_id, attempt, stage, planned_model, planned_effort, provider, outcome,
        started_at, finished_at
      ) VALUES (?, ?, ?, ?, ?, 'openai', 'autonomous', ?, ?)
    `)
    insertAttempt.run('run_model_help', 1, 'initial', 'gpt-6.3-astra', 'medium',
      '2026-12-21T12:00:00.000Z', '2026-12-21T12:05:00.000Z')
    insertAttempt.run('run_model_help', 2, 'replacement', 'gpt-6.2-sol', 'high',
      '2026-12-21T12:05:00.000Z', '2026-12-21T12:10:00.000Z')
    const insertEvent = db.prepare(`
      INSERT INTO events(run_id, rev, event_type, help_id, attempt, at)
      VALUES ('run_model_help', ?, 'help', ?, ?, ?)
    `)
    insertEvent.run(1, 'H1', 1, '2026-12-21T12:01:00.000Z')
    insertEvent.run(2, 'H2', 2, '2026-12-21T12:06:00.000Z')
    insertEvent.run(3, 'H3', 1, '2026-12-21T12:02:00.000Z')
    insertEvent.run(4, null, 1, '2026-12-21T12:03:00.000Z')

    const filters = parseFilters({})
    const costCtx = buildCostContext(db, env.codexHome)
    const orchestration = getOrchestration(db, filters, costCtx)
    assert.equal(orchestration.helpH1, 1)
    assert.equal(orchestration.helpH2, 1)
    assert.equal(orchestration.helpOther, 1)
    assert.equal(orchestration.helpUnknown, 1)
    assert.equal(orchestration.helpTotal, 4)
    assert.equal(orchestration.legacyHelpAggregate, 3)
    assert.equal(orchestration.legacyAggregateRuns, 2)

    const models = getModels(db, filters, costCtx)
    const initial = models.items.find(item => item.model === 'gpt-6.3-astra' && item.stage === 'initial')
    const replacement = models.items.find(item => item.model === 'gpt-6.2-sol' && item.stage === 'replacement')
    assert.equal(initial.helpCount, 3)
    assert.equal(replacement.helpCount, 1)
    assert.equal(models.summaryByModel.find(item => item.model === 'gpt-6.3-astra').helpCount, 3)
    assert.equal(models.summaryByModel.find(item => item.model === 'gpt-6.2-sol').helpCount, 1)
  } finally {
    db.close()
  }
})
