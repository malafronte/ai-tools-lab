// A31 benchmark for the canonical UX dashboard API.
// Each sample uses a fresh synthetic CODEX_HOME under the OS temp directory.

import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

import { normalizeAssistanceEvent } from '../../plugins/codex-orchestrator/ux/assistance.mjs'
import { assistanceStorePaths } from '../../plugins/codex-orchestrator/ux/assistance-store.mjs'
import { syncUxAnalytics } from '../../plugins/codex-orchestrator/analytics/storage/ux-db.mjs'
import { getUxAnalyticsView } from '../../plugins/codex-orchestrator/analytics/ux-api.mjs'

const runs = 1000
const samples = 3
const results = []

for (let sample = 0; sample < samples; sample += 1) {
  const root = fs.mkdtempSync(join(tmpdir(), 'cxo-ux-a31-'))
  const codexHome = join(root, 'home')
  fs.mkdirSync(codexHome, { recursive: true })
  const nowMs = Date.now()
  const nowIso = new Date(nowMs).toISOString()
  const events = []
  try {
    for (let index = 0; index < runs; index += 1) {
      const runId = `run_a31_${String(index).padStart(4, '0')}`
      const at = nowMs - 60000 - index * 10
      const role = index % 2 === 0 ? 'worker' : 'reviewer'
      events.push({
        schemaVersion: 1,
        eventId: `${runId}_help`,
        projectKey: 'project_a31',
        runId,
        helpId: 'H1',
        phase: 'help',
        type: 'help_requested',
        at: new Date(at).toISOString(),
        requesterRef: `worker_a31_${index}`,
        role,
        model: 'gpt-6.3-sol',
        provider: 'openai',
        effort: 'medium',
        reason: index % 5 === 0 ? 'permissions' : 'environment',
        blocking: true,
        provenance: 'worker',
      })
      events.push({
        schemaVersion: 1,
        eventId: `${runId}_reply`,
        projectKey: 'project_a31',
        runId,
        helpId: 'H1',
        phase: 'reply',
        type: 'reply_recorded',
        at: new Date(at + 500).toISOString(),
        engineAction: 'resume',
        supervisorRef: 'supervisor_a31',
        provenance: 'supervisor',
      })
    }
    const store = assistanceStorePaths({ codexHome })
    fs.mkdirSync(dirname(store.events), { recursive: true, mode: 0o700 })
    const lines = events.map(event => JSON.stringify(normalizeAssistanceEvent(event)))
    fs.writeFileSync(store.events, `${lines.join('\n')}\n`, {
      encoding: 'utf8',
      mode: 0o600,
    })

    const importStart = performance.now()
    await syncUxAnalytics({ codexHome, now: nowIso })
    const imported = performance.now()
    const all = await getUxAnalyticsView({ codexHome, now: nowIso })
    const opened = performance.now()
    const filtered = await getUxAnalyticsView({
      codexHome,
      filters: { role: 'reviewer' },
      now: nowIso,
    })
    const ended = performance.now()

    assert.equal(all.summary.requests.total, runs)
    assert.equal(filtered.summary.requests.total, runs / 2)
    results.push([
      imported - importStart,
      opened - imported,
      ended - opened,
    ].map(value => Number(value.toFixed(1))))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}

const median = results[0].map((_, column) =>
  results.map(row => row[column]).sort((left, right) => left - right)[1])

console.log(JSON.stringify({
  kind: 'cxo-ux-a31-benchmark',
  runs,
  samples,
  ms: ['import', 'view', 'filter'],
  results,
  median,
}))
