// V3-04 — Lotti atomici review-loop e output compatto trasversale.
//
// A08: atomicità tutto-o-niente del lotto (comando 3 su 4 invalido ->
//      zero scritture, failedIndex: 2) sia via CLI sia via runEventBatch.
// A09: replay idempotente (replayed: true, applied: 0, nessun evento
//      duplicato e nessun contatore consumato), REV_MISMATCH su expectedRev
//      obsoleto ed esercizio diretto di runEventBatch (event-batch).
// A10: --compact e CXO_COMPACT=1, riduzione >= 50% dei byte, retrocompatibilità
//      senza flag (serializzazione identica alla 2.14.0).
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { catalog } from './plugins/codex-orchestrator/engine.mjs'
import {
  compactOutput, formatOutput, isCompactRequested, stripCompactFlag,
} from './plugins/codex-orchestrator/compact.mjs'
import { reduceCampaign, runEventBatch } from './plugins/codex-orchestrator/review/engine.mjs'
import { readCampaign } from './plugins/codex-orchestrator/review/store.mjs'
import { runSetupCli } from './plugins/codex-orchestrator/ux/setup-cli.mjs'
import { continuityAdapterStatus } from './plugins/codex-orchestrator/ux/continuity-cli.mjs'
import { assistanceAdapterStatus } from './plugins/codex-orchestrator/ux/assistance-cli.mjs'

const cli = fileURLToPath(new URL('./plugins/codex-orchestrator/cli.mjs', import.meta.url))
const usage = { kind: 'measured', tokens: 100, currency: 'EUR', cost: 1 }
const runId = 'aaaaaaaa-1111-2222-3333-444444444444'
const link = { runId, unitId: 'U', phase: 'review', round: 1, fixPass: 0, findingIds: [] }

function sandbox(t) {
  const temp = mkdtempSync(join(tmpdir(), 'v3-batch-compact-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const home = join(temp, 'home'), cwd = join(temp, 'A')
  mkdirSync(cwd)
  const env = { ...process.env, CODEX_HOME: home, CODEX_THREAD_ID: 'test',
    CODEX_ORCHESTRATOR_SENSITIVE: '0', CODEX_ORCHESTRATOR_WORKER: '0', CODEX_AGENT_ID: '',
    CODEX_ORCHESTRATOR_AVAILABLE: JSON.stringify(catalog) }
  function raw(args, { body, envExtra = {}, project = cwd } = {}) {
    return spawnSync(process.execPath, [cli, ...args], {
      cwd: project, env: { ...env, ...envExtra },
      input: body === undefined ? undefined : JSON.stringify(body), encoding: 'utf8',
    })
  }
  function call(args, body) {
    const result = raw(args, { body })
    assert.equal(result.status, 0, args.join(' ') + ' ' + result.stderr)
    return JSON.parse(result.stdout)
  }
  const run = (...args) => call(['review-loop', ...args])
  function start(campaign = 'demo') {
    call(['review-loop', 'start', campaign, '--criteria=AC'])
    return campaign
  }
  function campaignFiles(campaign = 'demo') {
    const root = join(home, 'orchestrator', 'review-loops')
    const key = readdirSync(root)[0]
    return join(root, key, campaign)
  }
  const eventsBytes = (campaign = 'demo') => readFileSync(join(campaignFiles(campaign), 'events.jsonl'), 'utf8')
  const snapshotRaw = (campaign = 'demo') => readFileSync(join(campaignFiles(campaign), 'snapshot.json'), 'utf8')
  const storeOptions = campaign => ({
    home, projectKey: createHash('sha256').update(resolve(cwd)).digest('hex'),
    projectRoot: resolve(cwd), campaignId: campaign, reduceCampaign,
  })
  return { temp, home, cwd, env, raw, call, run, start, campaignFiles, eventsBytes, snapshotRaw, storeOptions }
}

function goodBatch(expectedRev) {
  return {
    batchCommandId: 'batch-good',
    expectedRev,
    commands: [
      { type: 'snapshot_sealed', commandId: 'g01' },
      { type: 'tests_completed', commandId: 'g02', proofRef: 'tests' },
      { type: 'run_linked', commandId: 'g03', ...link },
      { type: 'worker_reserved', commandId: 'g04', ...link, reservationId: 'res', estimate: usage },
    ],
  }
}

test('A08 · lotto atomico: comando 3 su 4 invalido non scrive nulla (failedIndex: 2)', t => {
  const box = sandbox(t)
  box.start()
  const beforeEvents = box.eventsBytes()
  const beforeSnapshot = box.snapshotRaw()
  const batch = {
    batchCommandId: 'batch-invalid',
    expectedRev: 1,
    commands: [
      { type: 'snapshot_sealed', commandId: 'i01' },
      { type: 'tests_completed', commandId: 'i02', proofRef: 'tests' },
      { type: 'not_a_command', commandId: 'i03' },
      { type: 'run_linked', commandId: 'i04', ...link },
    ],
  }
  const failure = box.call(['review-loop', 'submit-batch', 'demo'], batch)
  assert.equal(failure.ok, false)
  assert.equal(failure.code, 'UNKNOWN_TYPE')
  assert.equal(failure.error, 'UNKNOWN_TYPE')
  assert.equal(failure.failedIndex, 2)
  // Zero scritture: registro eventi e cache snapshot restano identici.
  assert.equal(box.eventsBytes(), beforeEvents)
  assert.equal(box.snapshotRaw(), beforeSnapshot)
  const status = box.run('status', 'demo')
  assert.equal(status.snapshot.campaignRev, 1)
  assert.equal(status.snapshot.state, 'working')
  assert.equal(status.snapshot.workerStarts, 0)
  assert.equal(status.snapshot.round, 0)

  // Stessa semantica nel motore puro: runEventBatch non muta lo snapshot.
  const store = box.storeOptions('demo')
  const { snapshot } = readCampaign(store)
  const pure = runEventBatch({
    previous: snapshot,
    expectedRev: snapshot.campaignRev,
    batchCommandId: 'batch-pure-invalid',
    commands: [
      { type: 'budget_updated', commandId: 'v01', usage },
      { type: 'budget_updated', commandId: 'v02', usage },
      { type: 'not_a_command', commandId: 'v03' },
      { type: 'budget_updated', commandId: 'v04', usage },
    ],
    at: new Date().toISOString(),
    commandDefaults: { schemaVersion: 1, campaignId: 'demo' },
  })
  assert.equal(pure.ok, false)
  assert.equal(pure.failedIndex, 2)
  assert.equal(pure.code, 'UNKNOWN_TYPE')
  assert.deepEqual(snapshot, readCampaign(store).snapshot)
  assert.equal(box.eventsBytes(), beforeEvents)
})

test('A09 · replay idempotente, REV_MISMATCH ed event-batch', t => {
  const box = sandbox(t)
  box.start()
  const batch = goodBatch(1)
  const applied = box.call(['review-loop', 'submit-batch', 'demo',
    '--available=' + JSON.stringify(catalog)], batch)
  assert.equal(applied.ok, true)
  assert.equal(applied.replayed, false)
  assert.equal(applied.applied, 4)
  assert.equal(applied.campaignRev, 5)
  assert.equal(applied.state, 'reviewing')
  assert.deepEqual(applied.nextAction, { type: 'verify_worker', reservationId: 'res', runId })
  assert.equal(applied.delegate, true)
  const lines = box.eventsBytes().trim().split('\n').length
  const counters = box.run('status', 'demo').snapshot
  assert.equal(counters.workerStarts, 1)
  assert.equal(counters.round, 1)

  // Replay con revisione ormai obsoleta: idempotenza prima di tutto,
  // nessun evento duplicato e nessun contatore consumato.
  const replayed = box.call(['review-loop', 'submit-batch', 'demo'], batch)
  assert.deepEqual(replayed, { ok: true, replayed: true, applied: 0, campaignRev: 5,
    state: 'reviewing',
    nextAction: { type: 'verify_worker', reservationId: 'res', runId } })
  assert.equal(box.eventsBytes().trim().split('\n').length, lines)
  const afterReplay = box.run('status', 'demo').snapshot
  assert.equal(afterReplay.workerStarts, 1)
  assert.equal(afterReplay.campaignRev, 5)
  assert.deepEqual(afterReplay.findings, [])

  // Replay anche da file: stesso lotto, stessa risposta.
  const file = join(box.temp, 'batch.json')
  writeFileSync(file, JSON.stringify(batch))
  const viaFile = box.call(['review-loop', 'submit-batch', 'demo', `--file=${file}`])
  assert.equal(viaFile.replayed, true)
  assert.equal(viaFile.applied, 0)

  // Un lotto nuovo con expectedRev obsoleto viene rifiutato con REV_MISMATCH.
  const before = box.eventsBytes()
  const stale = box.call(['review-loop', 'submit-batch', 'demo'], {
    batchCommandId: 'batch-stale', expectedRev: 1,
    commands: [{ type: 'budget_updated', commandId: 's01', usage }],
  })
  assert.equal(stale.ok, false)
  assert.equal(stale.code, 'REV_MISMATCH')
  assert.equal(stale.failedIndex, null)
  assert.equal(stale.expectedRev, 1)
  assert.equal(stale.campaignRev, 5)
  assert.equal(box.eventsBytes(), before)

  // event-batch: applicazione pura di una sequenza valida sul registro.
  const store = box.storeOptions('demo')
  const { snapshot } = readCampaign(store)
  const sequence = runEventBatch({
    previous: snapshot,
    expectedRev: snapshot.campaignRev,
    batchCommandId: 'batch-pure',
    commands: [
      { type: 'worker_finished', commandId: 'p01', runId, reservationId: 'res', usage,
        outcome: 'delivered', workerThread: 'reviewer' },
      { type: 'review_submitted', commandId: 'p02', reviewRunId: runId, round: 1,
        reviewedVersion: snapshot.version, findingIds: [],
        coverage: [{ cellId: 'AC', status: 'pass', proofRef: 'proof' }] },
    ],
    at: new Date().toISOString(),
    commandDefaults: { schemaVersion: 1, campaignId: 'demo' },
  })
  assert.equal(sequence.ok, true)
  assert.equal(sequence.replayed, false)
  assert.equal(sequence.applied, 2)
  assert.equal(sequence.campaignRev, 7)
  assert.equal(sequence.state, 'triage')
  assert.equal(sequence.events.length, 2)
  assert.deepEqual(snapshot, readCampaign(store).snapshot)
  const replayedPure = runEventBatch({ previous: snapshot, expectedRev: snapshot.campaignRev,
    batchCommandId: 'batch-pure', commands: [], replayed: true })
  assert.deepEqual(replayedPure, { ok: true, replayed: true, applied: 0, campaignRev: 5,
    state: 'reviewing',
    nextAction: { type: 'verify_worker', reservationId: 'res', runId } })
  assert.equal(box.eventsBytes().trim().split('\n').length, lines)
})

test('A10 · --compact e CXO_COMPACT=1 riducono i byte senza cambiare l\'output senza flag', t => {
  const box = sandbox(t)
  box.start()

  // Helper: contratto minimo.
  assert.equal(isCompactRequested(['next', '--compact']), true)
  assert.equal(isCompactRequested(['next'], { CXO_COMPACT: '1' }), true)
  assert.equal(isCompactRequested(['next'], { CXO_COMPACT: 'true' }), true)
  assert.equal(isCompactRequested(['next'], { CXO_COMPACT: 'TRUE' }), false)
  assert.equal(isCompactRequested(['next'], {}), false)
  assert.deepEqual(stripCompactFlag(['next', '--compact', 'demo']), ['next', 'demo'])

  const byteLength = value => Buffer.byteLength(value)
  const reduction = (full, compact) => 1 - byteLength(compact) / byteLength(full)
  const compactEmitted = (payload, kind) => formatOutput(payload, { compact: true, kind })
  const measured = []
  const measure = (label, full, compact) => {
    const value = reduction(full, compact)
    measured.push(value)
    assert.ok(value >= 0.5, `${label}: riduzione ${(value * 100).toFixed(1)}% < 50%`)
    return value
  }

  // Retrocompatibilità: senza flag la serializzazione resta quella 2.14.0.
  const plainNext = box.raw(['review-loop', 'next', 'demo'])
  assert.equal(plainNext.status, 0, plainNext.stderr)
  const plainNextPayload = JSON.parse(plainNext.stdout)
  assert.equal(plainNext.stdout, formatOutput(plainNextPayload, { compact: false, kind: 'review.next' }))
  assert.ok(Array.isArray(plainNextPayload.actions))
  assert.ok(plainNextPayload.effective)
  assert.equal('nextAction' in plainNextPayload, false)

  // review-loop next --compact (flag e ambiente).
  const compactNext = box.raw(['review-loop', 'next', 'demo', '--compact'])
  assert.equal(compactNext.status, 0, compactNext.stderr)
  const envNext = box.raw(['review-loop', 'next', 'demo'], { envExtra: { CXO_COMPACT: '1' } })
  assert.equal(compactNext.stdout, envNext.stdout)
  const nextPayload = JSON.parse(compactNext.stdout)
  assert.deepEqual(nextPayload.nextAction, { type: 'snapshot_sealed' })
  assert.equal(nextPayload.state, 'working')
  assert.equal('effective' in nextPayload, false)
  assert.equal(compactNext.stdout,
    compactEmitted({ ...plainNextPayload, state: nextPayload.state }, 'review.next'))
  measured.push(reduction(plainNext.stdout, compactNext.stdout))

  // review-loop plan --compact.
  const plainPlan = box.raw(['review-loop', 'plan', 'demo', '--criteria=AC'])
  const compactPlan = box.raw(['review-loop', 'plan', 'demo', '--criteria=AC', '--compact'])
  const envPlan = box.raw(['review-loop', 'plan', 'demo', '--criteria=AC'], { envExtra: { CXO_COMPACT: '1' } })
  assert.equal(plainPlan.status, 0, plainPlan.stderr)
  assert.equal(compactPlan.status, 0, compactPlan.stderr)
  assert.equal(compactPlan.stdout, envPlan.stdout)
  assert.equal(compactPlan.stdout, compactEmitted(JSON.parse(plainPlan.stdout), 'plan'))
  measure('review-loop plan', plainPlan.stdout, compactPlan.stdout)

  // review-loop submit-batch --compact.
  const sealed = box.call(['review-loop', 'submit-batch', 'demo'], {
    batchCommandId: 'batch-compact-1', expectedRev: 1,
    commands: [{ type: 'snapshot_sealed', commandId: 'c01' }],
  })
  assert.equal(sealed.ok, true)
  const tests = box.call(['review-loop', 'submit-batch', 'demo'], {
    batchCommandId: 'batch-compact-2', expectedRev: sealed.campaignRev,
    commands: [{ type: 'tests_completed', commandId: 'c02', proofRef: 'tests' }],
  })
  assert.equal(tests.ok, true)
  const batch1 = { batchCommandId: 'batch-compact-3', expectedRev: tests.campaignRev,
    commands: [{ type: 'run_linked', commandId: 'c03', ...link }] }
  const plainBatch = box.raw(['review-loop', 'submit-batch', 'demo'], { body: batch1 })
  assert.equal(plainBatch.status, 0, plainBatch.stderr)
  const linkB = { ...link, runId: 'bbbbbbbb-1111-2222-3333-444444444444' }
  const plainApplied = JSON.parse(plainBatch.stdout)
  const batch2 = { batchCommandId: 'batch-compact-4', expectedRev: plainApplied.campaignRev,
    commands: [{ type: 'run_linked', commandId: 'c04', ...linkB }] }
  const compactBatch = box.raw(['review-loop', 'submit-batch', 'demo', '--compact'], { body: batch2 })
  const linkC = { ...link, runId: 'cccccccc-1111-2222-3333-444444444444' }
  const compactApplied = JSON.parse(compactBatch.stdout)
  const envBatch = box.raw(['review-loop', 'submit-batch', 'demo'], { body: { ...batch2,
    batchCommandId: 'batch-compact-5', expectedRev: compactApplied.campaignRev,
    commands: [{ type: 'run_linked', commandId: 'c05', ...linkC }] },
    envExtra: { CXO_COMPACT: '1' } })
  assert.equal(compactBatch.status, 0, compactBatch.stderr)
  assert.equal(JSON.parse(compactBatch.stdout).ok, true)
  assert.equal(envBatch.status, 0, envBatch.stderr)
  assert.equal(JSON.parse(envBatch.stdout).ok, true)
  measure('review-loop submit-batch', plainBatch.stdout, compactBatch.stdout)

  // status: proiezione e minificazione su un payload reale della CLI.
  const statusRaw = box.raw(['status'])
  assert.equal(statusRaw.status, 0, statusRaw.stderr)
  const statusPayload = JSON.parse(statusRaw.stdout)
  measure('status',
    formatOutput(statusPayload, { compact: false, kind: 'status' }),
    formatOutput(statusPayload, { compact: true, kind: 'status' }))

  // analytics savings: idem sul payload reale.
  const savingsRaw = box.raw(['analytics', 'savings', '--json'])
  assert.equal(savingsRaw.status, 0, savingsRaw.stderr)
  const savingsPayload = JSON.parse(savingsRaw.stdout)
  measure('analytics savings',
    formatOutput(savingsPayload, { compact: false, kind: 'analytics.savings' }),
    formatOutput(savingsPayload, { compact: true, kind: 'analytics.savings' }))

  // analytics live: superficie del feed continuo; finché il cablaggio V3-09
  // non esiste si verifica il contratto di proiezione sulla forma rappresentativa.
  const livePayload = {
    schemaVersion: 1,
    status: 'live',
    updatedAt: new Date().toISOString(),
    summary: { sessions: 4, active: 2, tokens: 12000, cost: 3.5 },
    description: 'Feed continuo delle attività orchestrator',
    observations: Array.from({ length: 20 }, (_, index) => ({
      at: new Date(Date.now() - index * 1000).toISOString(),
      model: 'gpt-6.2-sol', tokens: 100 + index, cost: 0.1,
      description: 'descrizione estesa non essenziale per il consumo automatico',
    })),
    series: Array.from({ length: 40 }, (_, index) => ({ t: index, v: Math.sin(index) })),
    history: [{ at: new Date().toISOString(), event: 'sample' }],
  }
  measure('analytics live',
    formatOutput(livePayload, { compact: false, kind: 'analytics.live' }),
    formatOutput(livePayload, { compact: true, kind: 'analytics.live' }))
  const liveCompact = compactOutput(livePayload, 'analytics.live')
  assert.equal('series' in liveCompact, false)
  assert.equal('history' in liveCompact, false)
  assert.equal('description' in liveCompact, false)

  // smart status e setup verify: superfici arg-level del plugin.
  const smartPlain = box.raw(['smart', 'status'])
  const smartCompact = box.raw(['smart', 'status', '--compact'])
  const smartEnv = box.raw(['smart', 'status'], { envExtra: { CXO_COMPACT: '1' } })
  assert.equal(smartCompact.status, 0, smartCompact.stderr)
  assert.equal(smartCompact.stdout, smartEnv.stdout)
  measure('smart status', smartPlain.stdout, smartCompact.stdout)

  const setupPlain = box.raw(['setup', 'verify'])
  const setupCompact = box.raw(['setup', 'verify', '--compact'])
  const setupEnv = box.raw(['setup', 'verify'], { envExtra: { CXO_COMPACT: '1' } })
  assert.equal(setupCompact.status, 0, setupCompact.stderr)
  assert.equal(setupCompact.stdout, setupEnv.stdout)
  measure('setup verify', setupPlain.stdout, setupCompact.stdout)

  // Mediana complessiva sulle superfici del ticket.
  const sorted = [...measured].sort((a, b) => a - b)
  const median = (sorted[2] + sorted[3]) / 2
  assert.ok(median >= 0.5, `mediana ${(median * 100).toFixed(1)}% < 50%`)

  // Idempotenza: riapplicare la proiezione non cambia il payload.
  for (const [payload, kind] of [[statusPayload, 'status'], [savingsPayload, 'analytics.savings'],
    [livePayload, 'analytics.live'], [plainNextPayload, 'review.next']]) {
    const once = compactOutput(payload, kind)
    assert.deepEqual(compactOutput(once, kind), once)
  }

  // continuity/assistance: supporto compatto al confine degli adattatori
  // (ctx.compact), in attesa del cablaggio argomenti di V3-09.
  const baseCtx = { codexHome: box.home, projectRoot: box.cwd, projectKey: 'project_test' }
  const continuityFull = continuityAdapterStatus(baseCtx)
  const continuityCompact = continuityAdapterStatus({ ...baseCtx, compact: true })
  assert.deepEqual(continuityCompact, compactOutput(continuityFull, 'continuity'))
  assert.equal(continuityFull.schemaVersion, 1)
  const assistanceFull = assistanceAdapterStatus(baseCtx)
  const assistanceCompact = assistanceAdapterStatus({ ...baseCtx, compact: true })
  assert.deepEqual(assistanceCompact, compactOutput(assistanceFull, 'assistance'))
  assert.equal(assistanceFull.schemaVersion, 1)

  // setup in-process: flag e ambiente equivalenti, senza flag output storico.
  const setupCtx = { codexHome: box.home, projectRoot: box.cwd, projectKey: 'project_test' }
  const setupFull = runSetupCli(['verify'], setupCtx)
  const setupFlag = runSetupCli(['verify', '--compact'], setupCtx)
  const setupEnvCtx = runSetupCli(['verify'], { ...setupCtx, env: { CXO_COMPACT: '1' } })
  assert.deepEqual(setupFlag, setupEnvCtx)
  assert.deepEqual(setupFlag, compactOutput(setupFull, 'setup.verify'))
  assert.ok(Object.hasOwn(setupFull, 'presets'))
  assert.equal('presets' in setupFlag, false)
})
