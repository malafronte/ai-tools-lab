// Fixture sintetica per la suite Playwright della dashboard (Review Loop).
// Crea solo dati sintetici in una CODEX_HOME temporanea, avvia il server
// locale su 127.0.0.1:0 e non tocca sessioni, provider o file dell'utente.
//
// Variabili d'ambiente:
//   TEST_CODEX_HOME  directory temporanea isolata (obbligatoria)
//   TEST_ROOT_A      radice sintetica progetto Alpha (scenario main)
//   TEST_ROOT_B      radice sintetica progetto Beta (scenario main)
//   TEST_ROOT_LOAD   radice sintetica progetto Load (scenario load)
//   TEST_SCENARIO    main | load | empty (default: main)
//   TEST_LOAD_COUNT  numero campagne sintetiche per load (default: 1000)

import fs from 'node:fs'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'

import { resolveAnalyticsPaths, projectRootHash, sha256Hex } from '../../plugins/codex-orchestrator/analytics/paths.mjs'
import { saveSettings } from '../../plugins/codex-orchestrator/analytics/settings.mjs'
import { savePricingConfig } from '../../plugins/codex-orchestrator/analytics/metrics/costs.mjs'
import { openAnalyticsDb } from '../../plugins/codex-orchestrator/analytics/storage/db.mjs'
import { runFullSync, createDashboardServer } from '../../plugins/codex-orchestrator/analytics/server/http.mjs'
import { appendEvent } from '../../plugins/codex-orchestrator/review/store.mjs'

const codexHome = process.env.TEST_CODEX_HOME
if (!codexHome) throw new Error('TEST_CODEX_HOME mancante')
const scenario = process.env.TEST_SCENARIO || 'main'
const trace = JSON.parse(fs.readFileSync(new URL('./contracts/transitions.json', import.meta.url), 'utf8'))
const templateSettings = structuredClone(trace[0].event.settings)
const templateOrigins = structuredClone(trace[0].event.origins)

function iso(ms) { return new Date(ms).toISOString() }

function ensureDir(path) {
  fs.mkdirSync(path, { recursive: true })
}

function campaignWriter(home, projectKey, campaignId, baseMs) {
  let count = 0
  return {
    add(type, fields = {}) {
      const rev = count + 1
      const event = {
        schemaVersion: 1,
        campaignId,
        campaignRev: rev,
        eventId: `${campaignId}-E${rev}`,
        commandId: `${campaignId}-cmd${rev}`,
        type,
        at: iso(baseMs + rev * 1000),
        ...fields,
      }
      appendEvent({ home, projectKey, campaignId, event })
      count = rev
      return event
    },
  }
}

function writeAcceptedMulti(home, projectKey, campaignId, baseMs) {
  const w = campaignWriter(home, projectKey, campaignId, baseMs)
  w.add('campaign_started', {
    audit: false,
    criterionIds: ['AC1', 'AC2'],
    policyRef: `${campaignId}-policy`,
    settings: structuredClone(templateSettings),
    origins: structuredClone(templateOrigins),
  })
  w.add('run_linked', {
    runId: 'dev-a', unitId: 'U1', phase: 'development', round: 0, fixPass: 0, findingIds: [],
    workerThread: 'wt-dev-a',
    route: { provider: 'openai', model: 'gpt-6-luna', effort: 'medium', level: 3 },
  })
  w.add('snapshot_sealed', { version: 's1' })
  w.add('tests_completed', { version: 's1', round: 1, proofRef: 'tests-a-r1' })
  w.add('run_linked', {
    runId: 'rev-a-1', unitId: 'U1', phase: 'review', round: 1, fixPass: 0, findingIds: [],
    workerThread: 'wt-rev-a-1',
    route: { provider: 'openrouter', model: 'deepseek-v4.1-flash', effort: 'high', level: 4 },
  })
  w.add('review_submitted', {
    reviewedVersion: 's1', reviewRunId: 'rev-a-1', round: 1,
    coverage: [
      { cellId: 'AC1', status: 'fail', proofRef: 'proof-r1-ac1' },
      { cellId: 'AC2', status: 'fail', proofRef: 'proof-r1-ac2' },
    ],
    findingIds: ['F1', 'F2'],
  })
  w.add('run_closed', { runId: 'rev-a-1', outcome: 'verified', findingIds: [] })
  w.add('finding_registered', {
    findingId: 'F1', unitId: 'U1', criterionId: 'AC1', round: 1, reviewedVersion: 's1',
    severity: 'P1', classification: 'first_seen', proofRef: 'proof-f1', detectableVersion: 's1',
  })
  w.add('finding_registered', {
    findingId: 'F2', unitId: 'U1', criterionId: 'AC2', round: 1, reviewedVersion: 's1',
    severity: 'P2', classification: 'first_seen', proofRef: 'proof-f2', detectableVersion: 's1',
  })
  w.add('triaged', { reviewedVersion: 's1', findingIds: ['F1', 'F2'] })
  w.add('fix_assigned', { findingId: 'F1', fixAttemptId: 'F1-A1', runId: 'fix-a-1', fixPass: 1, beforeVersion: 's1' })
  w.add('fix_assigned', { findingId: 'F2', fixAttemptId: 'F2-A1', runId: 'fix-a-1', fixPass: 1, beforeVersion: 's1' })
  w.add('run_linked', {
    runId: 'fix-a-1', unitId: 'U1', phase: 'fix', round: 1, fixPass: 1, findingIds: ['F1', 'F2'],
    workerThread: 'wt-fix-a-1',
    route: { provider: 'openai', model: 'gpt-6-luna', effort: 'high', level: 5 },
  })
  w.add('fixes_completed', { beforeVersion: 's1', version: 's2', proofRef: 'proof-fix1' })
  w.add('tests_completed', { version: 's2', round: 2, proofRef: 'tests-a-r2' })
  w.add('run_linked', {
    runId: 'rev-a-2', unitId: 'U1', phase: 'review', round: 2, fixPass: 1, findingIds: [],
    workerThread: 'wt-rev-a-2',
    route: { provider: 'openrouter', model: 'deepseek-v4.1-flash', effort: 'high', level: 4 },
  })
  w.add('review_submitted', {
    reviewedVersion: 's2', reviewRunId: 'rev-a-2', round: 2,
    coverage: [
      { cellId: 'AC1', status: 'pass', proofRef: 'proof-r2-ac1' },
      { cellId: 'AC2', status: 'fail', proofRef: 'proof-r2-ac2' },
    ],
    findingIds: ['F1', 'F2', 'F3'],
  })
  w.add('run_closed', { runId: 'rev-a-2', outcome: 'verified', findingIds: [] })
  w.add('finding_evaluated', {
    findingId: 'F1', unitId: 'U1', criterionId: 'AC1', round: 2, reviewedVersion: 's2',
    severity: 'P1', classification: 'verified_fixed', proofRef: 'eval-f1', fixPass: 1,
    fixAttemptId: 'F1-A1', sourceRunId: 'fix-a-1', reviewRunId: 'rev-a-2', beforeVersion: 's1',
    decision: { reason: 'verified', fromLevel: 3, toLevel: 3 },
  })
  w.add('finding_evaluated', {
    findingId: 'F2', unitId: 'U1', criterionId: 'AC2', round: 2, reviewedVersion: 's2',
    severity: 'P2', classification: 'unresolved', proofRef: 'eval-f2', fixPass: 1,
    fixAttemptId: 'F2-A1', sourceRunId: 'fix-a-1', reviewRunId: 'rev-a-2', beforeVersion: 's1',
    decision: { reason: 'same_test_failed', fromLevel: 3, toLevel: 5 },
  })
  w.add('route_changed', {
    unitId: 'U1', findingId: 'F2',
    decision: { reason: 'same_test_failed', fromLevel: 3, toLevel: 5 },
    route: { provider: 'openai', model: 'gpt-6-luna', effort: 'high', level: 5 },
  })
  w.add('run_closed', { runId: 'fix-a-1', outcome: 'review_rejected', findingIds: ['F2'] })
  w.add('run_closed', { runId: 'dev-a', outcome: 'review_rejected', findingIds: ['F1', 'F2'] })
  w.add('finding_registered', {
    findingId: 'F3', unitId: 'U1', criterionId: 'AC2', round: 2, reviewedVersion: 's2',
    severity: 'P1', classification: 'late_missed', proofRef: 'proof-f3', detectableVersion: 's1',
  })
  w.add('triaged', { reviewedVersion: 's2', findingIds: ['F2', 'F3'] })
  w.add('fix_assigned', { findingId: 'F2', fixAttemptId: 'F2-A2', runId: 'fix-a-2', fixPass: 2, beforeVersion: 's2' })
  w.add('fix_assigned', { findingId: 'F3', fixAttemptId: 'F3-A1', runId: 'fix-a-2', fixPass: 2, beforeVersion: 's2' })
  w.add('run_linked', {
    runId: 'fix-a-2', unitId: 'U1', phase: 'fix', round: 2, fixPass: 2, findingIds: ['F2', 'F3'],
    workerThread: 'wt-fix-a-2',
    route: { provider: 'openai', model: 'gpt-6-luna', effort: 'medium', level: 5 },
  })
  w.add('fixes_completed', { beforeVersion: 's2', version: 's3', proofRef: 'proof-fix2' })
  w.add('tests_completed', { version: 's3', round: 3, proofRef: 'tests-a-r3' })
  w.add('run_linked', {
    runId: 'rev-a-3', unitId: 'U1', phase: 'review', round: 3, fixPass: 2, findingIds: [],
    workerThread: 'wt-rev-a-3',
    route: { provider: 'openrouter', model: 'deepseek-v4.1-flash', effort: 'high', level: 4 },
  })
  w.add('review_submitted', {
    reviewedVersion: 's3', reviewRunId: 'rev-a-3', round: 3,
    coverage: [
      { cellId: 'AC1', status: 'pass', proofRef: 'proof-r3-ac1' },
      { cellId: 'AC2', status: 'pass', proofRef: 'proof-r3-ac2' },
    ],
    findingIds: ['F2', 'F3'],
  })
  w.add('run_closed', { runId: 'rev-a-3', outcome: 'verified', findingIds: [] })
  w.add('finding_evaluated', {
    findingId: 'F2', unitId: 'U1', criterionId: 'AC2', round: 3, reviewedVersion: 's3',
    severity: 'P2', classification: 'verified_fixed', proofRef: 'eval-f2b', fixPass: 2,
    fixAttemptId: 'F2-A2', sourceRunId: 'fix-a-2', reviewRunId: 'rev-a-3', beforeVersion: 's2',
    decision: { reason: 'verified', fromLevel: 5, toLevel: 5 },
  })
  w.add('finding_evaluated', {
    findingId: 'F3', unitId: 'U1', criterionId: 'AC2', round: 3, reviewedVersion: 's3',
    severity: 'P1', classification: 'verified_fixed', proofRef: 'eval-f3', fixPass: 2,
    fixAttemptId: 'F3-A1', sourceRunId: 'fix-a-2', reviewRunId: 'rev-a-3', beforeVersion: 's2',
    decision: { reason: 'verified', fromLevel: 3, toLevel: 3 },
  })
  w.add('run_closed', { runId: 'fix-a-2', outcome: 'verified', findingIds: [] })
  w.add('triaged', { reviewedVersion: 's3', findingIds: [] })
  w.add('final_checked', { reviewedVersion: 's3', passed: true, proofRef: 'final-proof-a' })
  w.add('closed', { outcome: 'accepted', reason: 'verified', reviewedVersion: 's3' })
}

function writeIncomplete(home, projectKey, campaignId, baseMs) {
  const w = campaignWriter(home, projectKey, campaignId, baseMs)
  w.add('campaign_started', {
    audit: false, criterionIds: ['AC1'], policyRef: `${campaignId}-policy`,
    settings: structuredClone(templateSettings), origins: structuredClone(templateOrigins),
  })
  w.add('run_linked', {
    runId: 'inc-a-run', unitId: 'U1', phase: 'development', round: 0, fixPass: 0, findingIds: [],
  })
  w.add('closed', { outcome: 'incomplete', reason: 'budget' })
}

function writePaused(home, projectKey, campaignId, baseMs) {
  const w = campaignWriter(home, projectKey, campaignId, baseMs)
  w.add('campaign_started', {
    audit: false, criterionIds: ['AC1', 'AC2'], policyRef: `${campaignId}-policy`,
    settings: structuredClone(templateSettings), origins: structuredClone(templateOrigins),
  })
  w.add('run_linked', {
    runId: 'paused-b-run', unitId: 'U1', phase: 'development', round: 0, fixPass: 0, findingIds: [],
  })
  w.add('snapshot_sealed', { version: 'p1' })
  w.add('tests_completed', { version: 'p1', round: 1, proofRef: 'tests-p-r1' })
  w.add('review_submitted', {
    reviewedVersion: 'p1', reviewRunId: 'rev-p', round: 1,
    coverage: [
      { cellId: 'AC1', status: 'fail', proofRef: 'proof-p1-ac1' },
      { cellId: 'AC2', status: 'pass', proofRef: 'proof-p1-ac2' },
    ],
    findingIds: ['F-P'],
  })
  w.add('finding_registered', {
    findingId: 'F-P', unitId: 'U1', criterionId: 'AC1', round: 1, reviewedVersion: 'p1',
    severity: 'P2', classification: 'first_seen', proofRef: 'proof-fp', detectableVersion: 'p1',
  })
  w.add('paused', { reason: 'unknown_cost' })
}

function writePending(home, projectKey, campaignId, baseMs) {
  const w = campaignWriter(home, projectKey, campaignId, baseMs)
  w.add('campaign_started', {
    audit: false, criterionIds: ['AC1'], policyRef: `${campaignId}-policy`,
    settings: structuredClone(templateSettings), origins: structuredClone(templateOrigins),
  })
  w.add('run_linked', {
    runId: 'pending-ghost-a', unitId: 'U1', phase: 'development', round: 0, fixPass: 0, findingIds: [],
  })
  w.add('closed', { outcome: 'incomplete', reason: 'unknown_usage' })
}

function writeOldAccepted(home, projectKey, campaignId, baseMs) {
  for (const [index, { event: source }] of trace.entries()) {
    const rev = index + 1
    const event = structuredClone(source)
    event.campaignId = campaignId
    event.campaignRev = rev
    event.eventId = `${campaignId}-E${rev}`
    event.commandId = `${campaignId}-cmd${rev}`
    event.at = iso(baseMs + rev * 1000)
    if (event.reviewRunId) event.reviewRunId = 'rev-old-b'
    appendEvent({ home, projectKey, campaignId, event })
  }
}

async function insertRunsAndUsage(codexHome, projectA, projectB) {
  const db = await openAnalyticsDb(resolveAnalyticsPaths(codexHome).analyticsDir)
  try {
    const now = Date.now()
    const baseA = now - 60 * 60 * 1000
    const baseInc = now - 50 * 60 * 1000
    const basePaused = now - 30 * 60 * 1000
    const baseOld = now - 45 * 86400 * 1000
    const insThread = db.prepare(`INSERT INTO threads
      (id,pseudonym,project_id,source,started_at,updated_at,is_orchestrated)
      VALUES (?,?,?,?,?,?,0)`)
    insThread.run('th-alpha', 'Chat Alpha', projectA.id, 'orchestrator', iso(baseA), iso(now))
    insThread.run('th-beta', 'Chat Beta', projectB.id, 'orchestrator', iso(basePaused), iso(now))

    const insRun = db.prepare(`INSERT INTO runs
      (run_id,project_id,thread_id,profile,role,category,status,started_at,updated_at,finished_at,effective_level)
      VALUES (?,?,?,'Adaptive',?,?,?,?,?,?,?)`)
    const insAttempt = db.prepare(`INSERT INTO attempts
      (run_id,attempt,stage,outcome,execution_status) VALUES (?,1,'initial',?,'executed')`)
    const insUsage = db.prepare(`INSERT INTO usage
      (id,source,granularity,project_id,thread_id,run_id,attempt,at,provider,model,effort,
       input_tokens,output_tokens,total_tokens,attribution_status,dedup_key)
      VALUES (?,'codex-native','request',?,?,?,1,?,?,?,?,?,0,?,'run',?)`)

    const addRun = ({ runId, projectId, threadId, role, category, status, provider, model, effort,
      tokens, at, start, outcome = 'autonomous', attemptOutcome = outcome === 'verified' || outcome === 'stopped' ? 'autonomous' : 'failed' }) => {
      const finish = at + 1000
      insRun.run(runId, projectId, threadId, role, category, status, iso(start), iso(finish), iso(finish), 3)
      insAttempt.run(runId, attemptOutcome)
      insUsage.run(`fixture-u-${runId}`, projectId, threadId, runId, iso(at), provider, model, effort, tokens, tokens, `fixture-dk-${runId}`)
    }

    // Progetto Alpha: campagna multi-valuta completa (6 run) + run non valorizzato.
    addRun({ runId: 'dev-a', projectId: projectA.id, threadId: 'th-alpha', role: 'develop', category: 'coding',
      status: 'review_rejected', provider: 'openai', model: 'gpt-6-luna', effort: 'medium', tokens: 100, at: baseA + 10000, start: baseA + 2000 })
    addRun({ runId: 'rev-a-1', projectId: projectA.id, threadId: 'th-alpha', role: 'review', category: 'coding',
      status: 'verified', provider: 'openrouter', model: 'deepseek-v4.1-flash', effort: 'high', tokens: 50, at: baseA + 25000, start: baseA + 20000 })
    addRun({ runId: 'fix-a-1', projectId: projectA.id, threadId: 'th-alpha', role: 'develop', category: 'coding',
      status: 'review_rejected', provider: 'openai', model: 'gpt-6-luna', effort: 'medium', tokens: 100, at: baseA + 35000, start: baseA + 30000 })
    addRun({ runId: 'rev-a-2', projectId: projectA.id, threadId: 'th-alpha', role: 'review', category: 'coding',
      status: 'verified', provider: 'openrouter', model: 'deepseek-v4.1-flash', effort: 'high', tokens: 50, at: baseA + 45000, start: baseA + 40000 })
    addRun({ runId: 'fix-a-2', projectId: projectA.id, threadId: 'th-alpha', role: 'develop', category: 'coding',
      status: 'verified', provider: 'openai', model: 'gpt-6-luna', effort: 'medium', tokens: 100, at: baseA + 55000, start: baseA + 50000 })
    addRun({ runId: 'rev-a-3', projectId: projectA.id, threadId: 'th-alpha', role: 'review', category: 'coding',
      status: 'verified', provider: 'openrouter', model: 'deepseek-v4.1-flash', effort: 'high', tokens: 50, at: baseA + 65000, start: baseA + 60000 })
    addRun({ runId: 'inc-a-run', projectId: projectA.id, threadId: 'th-alpha', role: 'develop', category: 'coding',
      status: 'stopped', provider: 'unpriced', model: 'unpriced-inc', effort: 'medium', tokens: 100, at: baseInc + 5000, start: baseInc })

    // Progetto Beta: campagna sospesa (un run senza prezzo + un run EUR) e storica USD.
    addRun({ runId: 'paused-b-run', projectId: projectB.id, threadId: 'th-beta', role: 'develop', category: 'docs',
      status: 'stopped', provider: 'unpriced', model: 'unpriced-paused', effort: 'medium', tokens: 100, at: basePaused + 5000, start: basePaused })
    addRun({ runId: 'rev-p', projectId: projectB.id, threadId: 'th-beta', role: 'review', category: 'docs',
      status: 'verified', provider: 'openai', model: 'gpt-6-luna', effort: 'medium', tokens: 50, at: basePaused + 15000, start: basePaused + 10000 })
    addRun({ runId: 'rev-old-b', projectId: projectB.id, threadId: 'th-beta', role: 'review', category: 'coding',
      status: 'verified', provider: 'openrouter', model: 'deepseek-v4.1-flash', effort: 'high', tokens: 100, at: baseOld + 5000, start: baseOld })
  } finally {
    db.close()
  }
}

async function setupMain() {
  const rootA = process.env.TEST_ROOT_A || join(process.env.TEST_TMP_ROOT || '', 'project-a')
  const rootB = process.env.TEST_ROOT_B || join(process.env.TEST_TMP_ROOT || '', 'project-b')
  ensureDir(rootA)
  ensureDir(rootB)
  saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: false, codexRouter: false }, retentionDays: 365 }, codexHome)
  savePricingConfig({
    currency: 'EUR',
    versions: [
      { provider: 'openai', model: 'gpt-6-luna', currency: 'EUR', input_per_m: 10, output_per_m: 10, valid_from: '2026-01-01T00:00:00.000Z' },
      { provider: 'openrouter', model: 'deepseek-v4.1-flash', currency: 'USD', input_per_m: 20, output_per_m: 20, valid_from: '2026-01-01T00:00:00.000Z' },
    ],
  }, codexHome)
  const keyA = projectRootHash(rootA)
  const keyB = projectRootHash(rootB)
  const now = Date.now()
  writeAcceptedMulti(codexHome, keyA, 'C-ACC-A', now - 60 * 60 * 1000)
  writeIncomplete(codexHome, keyA, 'C-INC-A', now - 50 * 60 * 1000)
  writePending(codexHome, keyA, 'C-PENDING-A', now - 40 * 60 * 1000)
  writePaused(codexHome, keyB, 'C-PAUSED-B', now - 30 * 60 * 1000)
  writeOldAccepted(codexHome, keyB, 'C-OLD-B', now - 45 * 86400 * 1000)

  const importStart = performance.now()
  await runFullSync(codexHome, [rootA, rootB])
  const importMs = performance.now() - importStart
  await insertRunsAndUsage(codexHome, { id: `proj:${keyA.slice(0, 16)}` }, { id: `proj:${keyB.slice(0, 16)}` })
  await runFullSync(codexHome, [rootA, rootB])

  return {
    importMs,
    projects: { a: `proj:${keyA.slice(0, 16)}`, b: `proj:${keyB.slice(0, 16)}` },
    projectKeys: { a: keyA, b: keyB },
  }
}

async function setupLoad() {
  const root = process.env.TEST_ROOT_LOAD || join(process.env.TEST_TMP_ROOT || '', 'project-load')
  ensureDir(root)
  const count = Math.max(1, Number(process.env.TEST_LOAD_COUNT) || 1000)
  saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: false, codexRouter: false }, retentionDays: 365 }, codexHome)
  const key = projectRootHash(root)
  const dir = join(codexHome, 'orchestrator', 'review-loops', key)
  const templateEvents = trace.map(({ event }) => event)
  const now = Date.now()
  const baseStart = now - 20 * 86400 * 1000
  for (let i = 0; i < count; i++) {
    const campaignId = `LOAD-${String(i + 1).padStart(4, '0')}`
    const campaignDir = join(dir, campaignId)
    ensureDir(campaignDir)
    const campaignStart = baseStart + i * 60 * 1000
    const lines = templateEvents.map((source, index) => {
      const rev = index + 1
      const event = structuredClone(source)
      event.campaignId = campaignId
      event.campaignRev = rev
      event.eventId = `${campaignId}-E${rev}`
      event.commandId = `${campaignId}-cmd${rev}`
      event.at = iso(campaignStart + rev * 1000)
      if (event.reviewRunId) event.reviewRunId = `rev-load-${String(i + 1).padStart(4, '0')}`
      return JSON.stringify(event)
    })
    fs.writeFileSync(join(campaignDir, 'events.jsonl'), lines.join('\n') + '\n', { encoding: 'utf8' })
  }
  const importStart = performance.now()
  const sync = await runFullSync(codexHome, [root])
  const importMs = performance.now() - importStart
  return { importMs, sync, count, projectKey: key, projectId: `proj:${key.slice(0, 16)}` }
}

async function setupEmpty() {
  const root = join(process.env.TEST_TMP_ROOT || '', 'project-empty')
  ensureDir(root)
  saveSettings({ enabled: true, sources: { orchestrator: true, codexNative: false, codexRouter: false }, retentionDays: 365 }, codexHome)
  const importStart = performance.now()
  const sync = await runFullSync(codexHome, [root])
  return { importMs: performance.now() - importStart, sync }
}

const extra = scenario === 'load' ? await setupLoad() : scenario === 'empty' ? await setupEmpty() : await setupMain()
const server = await createDashboardServer({ codexHome, port: 0 })
const info = {
  url: server.url,
  scenario,
  ...extra,
}
// Campagna IDs pseudonimi calcolati dal modulo stesso (nessun ID grezzo esposto).
if (scenario === 'main') {
  const campaignKey = (rootHash, rawId) => sha256Hex([rootHash, 'campaign', rawId])
  const findingKey = (campaignId, rawId) => sha256Hex([campaignId, 'findingId', rawId])
  info.campaignIds = {
    accepted: campaignKey(extra.projectKeys.a, 'C-ACC-A'),
    incomplete: campaignKey(extra.projectKeys.a, 'C-INC-A'),
    pending: campaignKey(extra.projectKeys.a, 'C-PENDING-A'),
    paused: campaignKey(extra.projectKeys.b, 'C-PAUSED-B'),
    old: campaignKey(extra.projectKeys.b, 'C-OLD-B'),
  }
  info.findingIds = {
    f1: findingKey(info.campaignIds.accepted, 'F1'),
    f2: findingKey(info.campaignIds.accepted, 'F2'),
    f3: findingKey(info.campaignIds.accepted, 'F3'),
  }
}
delete info.projectKeys
console.log(JSON.stringify(info))
process.stdin.resume()
process.on('SIGTERM', async () => {
  await server.close()
  process.exit(0)
})
