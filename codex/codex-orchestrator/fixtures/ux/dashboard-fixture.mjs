// Synthetic isolated profile for UX-11 browser checks.
// All data stays under TEST_CODEX_HOME and never reads a real Codex profile.

import fs from 'node:fs'

import {
  appendAssistanceEvents,
  assistanceStorePaths,
} from '../../plugins/codex-orchestrator/ux/assistance-store.mjs'
import { saveSettings } from '../../plugins/codex-orchestrator/analytics/settings.mjs'
import {
  importUxLegacyAggregates,
  openUxAnalyticsDb,
  syncUxAnalytics,
} from '../../plugins/codex-orchestrator/analytics/storage/ux-db.mjs'
import { createDashboardServer } from '../../plugins/codex-orchestrator/analytics/server/http.mjs'

const scenario = process.env.TEST_UX_SCENARIO || 'oracle'
const codexHome = process.env.TEST_CODEX_HOME
if (!codexHome) throw new Error('TEST_CODEX_HOME obbligatorio')
fs.mkdirSync(codexHome, { recursive: true })

const fixtureUrl = new URL(
  '../../plugins/codex-orchestrator/analytics/fixtures/ux-oracle.json',
  import.meta.url,
)
const fixture = JSON.parse(fs.readFileSync(fixtureUrl, 'utf8'))
const anchor = Date.parse('2026-12-21T10:00:00.000Z')
const target = Date.now() - 60 * 60 * 1000
const shift = target - anchor
const shifted = value => new Date(Date.parse(value) + shift).toISOString()
const events = fixture.events.map(event => ({ ...event, at: shifted(event.at) }))
const aggregates = fixture.legacyAggregates.map(item => ({
  ...item,
  at: shifted(item.at),
}))
const syncedAt = new Date().toISOString()
const baseTime = anchor + shift
const atOffset = offsetMs => new Date(baseTime + offsetMs).toISOString()
const baseEvent = {
  schemaVersion: 1,
  projectKey: 'project_oracle',
  role: 'worker',
  model: 'gpt-6.3-astra',
  provider: 'openai',
  effort: 'medium',
  provenance: 'worker',
}
const extendedEvents = [
  {
    ...baseEvent,
    eventId: 'evt_f_help_1',
    runId: 'run_F',
    helpId: 'H1',
    phase: 'help',
    type: 'help_requested',
    at: atOffset(600000),
    requesterRef: 'worker_f',
    reason: 'environment',
    blocking: true,
  },
  {
    ...baseEvent,
    eventId: 'evt_f_reply_1',
    runId: 'run_F',
    helpId: 'H1',
    phase: 'reply',
    type: 'reply_recorded',
    at: atOffset(610000),
    engineAction: 'resume',
    supervisorRef: 'supervisor_second',
    provenance: 'supervisor',
  },
  {
    ...baseEvent,
    eventId: 'evt_f_delivery_1',
    runId: 'run_F',
    helpId: 'H1',
    phase: 'delivery',
    type: 'delivery_attempted',
    at: atOffset(620000),
    deliveryAttempt: 1,
    channel: 'send_message',
    recipientRef: 'worker_f',
    provenance: 'supervisor',
  },
  {
    ...baseEvent,
    eventId: 'evt_f_result_1',
    runId: 'run_F',
    helpId: 'H1',
    phase: 'transport',
    type: 'delivery_result',
    at: atOffset(630000),
    deliveryAttempt: 1,
    deliveryState: 'confirmed',
    provenance: 'host',
  },
  {
    ...baseEvent,
    eventId: 'evt_f_help_2',
    runId: 'run_F',
    helpId: 'H2',
    phase: 'help',
    type: 'help_requested',
    at: atOffset(640000),
    requesterRef: 'worker_f',
    reason: 'insufficient_proof',
    blocking: true,
  },
  {
    ...baseEvent,
    eventId: 'evt_f_reply_2',
    runId: 'run_F',
    helpId: 'H2',
    phase: 'reply',
    type: 'reply_recorded',
    at: atOffset(650000),
    engineAction: 'resume',
    supervisorRef: 'supervisor_second',
    provenance: 'supervisor',
  },
  {
    ...baseEvent,
    eventId: 'evt_f_delivery_2',
    runId: 'run_F',
    helpId: 'H2',
    phase: 'delivery',
    type: 'delivery_attempted',
    at: atOffset(660000),
    deliveryAttempt: 1,
    channel: 'send_message',
    recipientRef: 'worker_f',
    provenance: 'supervisor',
  },
  {
    ...baseEvent,
    eventId: 'evt_f_result_2',
    runId: 'run_F',
    helpId: 'H2',
    phase: 'transport',
    type: 'delivery_result',
    at: atOffset(670000),
    deliveryAttempt: 1,
    deliveryState: 'confirmed',
    provenance: 'host',
  },
  {
    ...baseEvent,
    eventId: 'evt_f_help_3',
    runId: 'run_F',
    helpId: 'H3',
    phase: 'help',
    type: 'help_requested',
    at: atOffset(680000),
    requesterRef: 'worker_f',
    reason: 'other',
    blocking: true,
  },
  {
    ...baseEvent,
    eventId: 'evt_f_reply_3',
    runId: 'run_F',
    helpId: 'H3',
    phase: 'reply',
    type: 'reply_recorded',
    at: atOffset(690000),
    engineAction: 'resume',
    supervisorRef: 'supervisor_second',
    provenance: 'supervisor',
  },
  {
    ...baseEvent,
    eventId: 'evt_g_orphan_reply',
    runId: 'run_G',
    helpId: 'H1',
    phase: 'reply',
    type: 'reply_recorded',
    at: atOffset(700000),
    engineAction: 'resume',
    supervisorRef: 'supervisor_orphan',
    provenance: 'supervisor',
  },
  {
    ...baseEvent,
    eventId: 'evt_h_help_1',
    runId: 'run_H',
    helpId: 'H1',
    phase: 'help',
    type: 'help_requested',
    at: atOffset(730000),
    requesterRef: 'worker_h',
    reason: 'technical_error',
    blocking: true,
  },
  {
    ...baseEvent,
    eventId: 'evt_h_negative_reply',
    runId: 'run_H',
    helpId: 'H1',
    phase: 'reply',
    type: 'reply_recorded',
    at: atOffset(720000),
    engineAction: 'resume',
    supervisorRef: 'supervisor_negative',
    provenance: 'supervisor',
  },
]
const extendedValidEvents = extendedEvents.filter(event => event.eventId !== 'evt_g_orphan_reply')
const extendedOrphanEvent = extendedEvents.find(event => event.eventId === 'evt_g_orphan_reply')
const scenarioEvents = scenario === 'extended'
  ? [...events, ...extendedValidEvents]
  : events

if (scenario === 'disabled') {
  saveSettings({ enabled: false }, codexHome)
} else if (['oracle', 'partial', 'extended'].includes(scenario)) {
  appendAssistanceEvents({ codexHome, events: scenarioEvents })
  const db = await openUxAnalyticsDb(codexHome)
  try {
    importUxLegacyAggregates(db, aggregates, {
      source: 'legacy',
      importedAt: syncedAt,
    })
  } finally {
    db.close()
  }
  if (scenario === 'partial') {
    const { events: malformedPath } = assistanceStorePaths({ codexHome })
    fs.appendFileSync(malformedPath, '{synthetic-invalid-json\n', 'utf8')
  }
  if (scenario === 'extended') {
    const { events: eventsPath } = assistanceStorePaths({ codexHome })
    fs.appendFileSync(eventsPath, `${JSON.stringify(extendedOrphanEvent)}\n`, 'utf8')
  }
  await syncUxAnalytics({ codexHome, now: syncedAt })
} else if (scenario !== 'empty') {
  throw new Error(`Scenario dashboard UX sconosciuto: ${scenario}`)
}

const server = await createDashboardServer({ codexHome, port: 0 })
console.log(JSON.stringify({
  url: server.url,
  scenario,
  schemaVersion: 1,
}))
process.stdin.resume()
process.on('SIGTERM', async () => {
  await server.close()
  process.exit(0)
})
