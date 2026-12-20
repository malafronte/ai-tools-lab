import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  createFakeHost, EVENT_TYPES, nextState, toEvent, validateCommand, validateEvent
} from './plugins/codex-orchestrator/review/contracts.mjs'

const fixture = name => JSON.parse(readFileSync(new URL('./fixtures/review-loop/contracts/' + name + '.json', import.meta.url), 'utf8'))
const examples = fixture('transitions')

test('ARL-02 – il produttore e il lettore condividono la stessa traccia', () => {
  for (const { previous, command, event, nextState: target } of examples) {
    assert.deepEqual(toEvent(command, previous, event.at), event)
    assert.equal(nextState(previous, event), target)
    assert.equal(validateEvent(event), event)
    assert.equal(validateCommand(command), command)
  }
})

test('ARL-02 – comandi ed eventi obsoleti o non autorizzati', () => {
  for (const { index, patch, code } of fixture('rejections')) {
    const { previous, command, event } = examples[index]
    assert.throws(() => toEvent({ ...command, ...patch }, previous, event.at), { code })
    const changed = { ...event, ...patch }
    if (patch.expectedRev !== undefined) {
      delete changed.expectedRev
      changed.campaignRev = patch.expectedRev + 1
    }
    changed.eventId = changed.campaignId + '-E' + changed.campaignRev
    assert.throws(() => validateEvent(changed, previous), { code })
  }
})

test('ARL-02 – revisioni, origini, data e chiavi annidate', () => {
  for (const mutate of [
    e => { e.settings.budget.extra = true }, e => { e.origins.extra = true },
    e => { e.settings.blockingSeverities = ['P1'] }, e => { e.settings.maxWorkerStarts = 201 },
    e => { e.settings.budget.maxCost = 2 }, e => { e.at = '2026-02-31T12:00:00Z' },
    e => { e.settings.enabled = 1 }, e => { e.eventId = 'C2-E1' },
    e => { e.schemaVersion = 2 }, e => { e.type = 'constructor' },
    e => { Object.assign(e, JSON.parse('{"__proto__":{}}')) }
  ]) {
    const event = structuredClone(examples[0].event)
    mutate(event)
    assert.throws(() => validateEvent(event))
  }
})

test('ARL-02 – controllo di tutti i tipi di evento e relative precondizioni', () => {
  const usage = { kind: 'measured', tokens: 10, cost: 0.1, currency: 'EUR' }
  const link = { runId: 'run1', unitId: 'unit1', phase: 'fix', round: 2, fixPass: 1, findingIds: ['A'] }
  const finding = {
    unitId: 'unit1', round: 2, findingId: 'A', criterionId: 'AC1', reviewedVersion: 'v2',
    severity: 'P1', classification: 'unresolved', proofRef: 'proof1'
  }
  const decision = { reason: 'same_test_failed', fromLevel: 3, toLevel: 5 }
  const cases = {
    run_linked: ['fixing', link],
    run_closed: ['triage', { runId: 'run1', outcome: 'review_rejected', findingIds: ['A'] }],
    worker_reserved: ['fixing', { ...link, estimate: usage, reservationId: 'res1' }],
    worker_finished: ['fixing', { runId: 'run1', reservationId: 'res1', usage, outcome: 'delivered' }],
    review_rejected: ['reviewing', { reviewedVersion: 'v2', reviewRunId: 'review1', round: 2, reason: 'version_changed' }, 'testing'],
    finding_registered: ['triage', { ...finding, classification: 'late_missed', lateReason: 'missed_cell' }],
    fix_assigned: ['fixing', { findingId: 'A', fixAttemptId: 'A-F1', runId: 'run1', fixPass: 1, beforeVersion: 'v2' }],
    fixes_completed: ['fixing', { beforeVersion: 'v2', version: 'v3', proofRef: 'proof2' }, 'testing'],
    finding_evaluated: ['triage', { ...finding, fixPass: 1, fixAttemptId: 'A-F1', sourceRunId: 'run1',
      reviewRunId: 'review1', beforeVersion: 'v1', decision }],
    route_changed: ['triage', { unitId: 'unit1', findingId: 'A', decision }],
    budget_updated: ['testing', { usage }],
    paused: ['testing', { reason: 'revoked' }, 'paused'],
    resumed: ['paused', { resumeState: 'testing' }, 'testing']
  }
  assert.deepEqual(new Set([...examples.map(v => v.event.type), ...Object.keys(cases)]), new Set(EVENT_TYPES))
  for (const [type, [state, body, target = state]] of Object.entries(cases)) {
    const previous = { campaignId: 'C1', campaignRev: 23, round: 2, fixPass: 1, state, version: 'v2' }
    const command = { schemaVersion: 1, campaignId: 'C1', expectedRev: 23, commandId: 'cmd24', type, ...body }
    const event = toEvent(command, previous, '2026-01-01T10:00:00.123Z')
    assert.equal(nextState(previous, event), target)
    assert.throws(() => validateEvent(event, { ...previous, state: 'accepted' }), { code: 'INVALID_STATE' })
    for (const key of ['usage', 'estimate', 'decision']) {
      if (event[key]) assert.throws(() => validateEvent({ ...event, [key]: { ...event[key], raw: true } }), { code: 'UNKNOWN_FIELD' })
    }
  }
})

test('ARL-02 – nessun secondo avvio con prenotazione duplicata', () => {
  const script = [
    { status: 'delivered', delay: 50, messages: ['A', 'A'] }, { status: 'timeout' },
    { status: 'unavailable' }, { status: 'revoked' }
  ]
  const host = createFakeHost(script)
  host.delegate('res1').messages.pop()
  assert.deepEqual(host.delegate('res1'), script[0])
  for (let i = 1; i < script.length; i++) assert.deepEqual(host.delegate('res' + (i + 1)), script[i])
  assert.equal(host.starts, 4)
  assert.throws(() => host.delegate('res5'), { code: 'SCRIPT_EXHAUSTED' })
})
