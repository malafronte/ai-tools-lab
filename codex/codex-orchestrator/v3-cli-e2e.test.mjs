// V3-16 — Prove end-to-end sulla vera CLI (`node P/cli.mjs`) dei call-site
// corretti dopo la review V3-15 (4 bug P1):
//
// 1. `event-batch`: stdin e `--file=<path>`, replay idempotente sullo stesso
//    `batchCommandId` (`replayed: true`) e `REV_MISMATCH` su revisione
//    obsoleta, con stato persistito davvero.
// 2. `continuity handoff --phase closure`: rotta interna ammessa, caso esterno
//    senza consenso bloccato e nessun fallback silenzioso su `args[0]` quando
//    `--model` manca.
// 3. `cxo live` e `cxo analytics live` (con e senza `--compact`) e
//    `cxo analytics savings` (default `mode: 'all'` → `savingsModes`,
//    `--compact` → riduzione byte reale).
// 4. `cxo trust status`: report/badge v3 con i campi storici
//    (`global`, `project`, `source`, `effective`) preservati.
//
// Tutto è isolato: directory temporanee in `os.tmpdir()`, `CODEX_HOME`
// temporaneo e progetto sandbox senza alcuna configurazione reale.

import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('./plugins/codex-orchestrator/cli.mjs', import.meta.url))
const PLAN_ID = 'piano-e2e-v316'

function sandbox(t) {
  const base = mkdtempSync(join(tmpdir(), 'cxo-v3-cli-e2e-'))
  t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 25 }))
  const project = join(base, 'progetto')
  const codexHome = join(base, 'codex-home')
  mkdirSync(join(project, '.git'), { recursive: true })
  mkdirSync(codexHome, { recursive: true })
  const env = { ...process.env, CODEX_HOME: codexHome, CODEX_THREAD_ID: 'v3-e2e-thread' }
  delete env.CXO_COMPACT
  const invoke = (args, { input, envExtra = {} } = {}) => spawnSync(process.execPath, [cli, ...args], {
    cwd: project,
    env: { ...env, ...envExtra },
    input: input === undefined ? undefined : typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  })
  const ok = (args, options) => {
    const result = invoke(args, options)
    assert.equal(result.status, 0, `${args.join(' ')} → ${result.stderr || result.stdout}`)
    return JSON.parse(result.stdout)
  }
  return { base, project, codexHome, invoke, ok }
}

const byteLength = value => Buffer.byteLength(typeof value === 'string' ? value : JSON.stringify(value))

// Lo snapshot live espone `generatedAt` (istante della lettura): per
// confrontare due invocazioni reali lo si azzera prima del deepEqual.
function stripGeneratedAt(value) {
  const copy = JSON.parse(JSON.stringify(value))
  if (copy && typeof copy === 'object' && !Array.isArray(copy)) copy.generatedAt = null
  return copy
}

function writeLivePlanFixture(project) {
  const plansDir = join(project, '.orchestrator', 'plans')
  mkdirSync(plansDir, { recursive: true })
  writeFileSync(join(plansDir, `${PLAN_ID}.json`), JSON.stringify({
    schemaVersion: 1,
    planId: PLAN_ID,
    title: 'Piano sintetico V3-16',
    autonomyMode: 'full-until-blocked',
    useWorktrees: 'auto',
    phases: [{
      phaseId: 'F0',
      tickets: [
        { ticketId: 'T-01', title: 'Primo ticket', dependsOn: [], files: ['src/uno.mjs'] },
        { ticketId: 'T-02', title: 'Secondo ticket', dependsOn: ['T-01'], files: ['src/due.mjs'] },
      ],
    }],
  }, null, 2) + '\n')
  writeFileSync(join(plansDir, `${PLAN_ID}.state.json`), JSON.stringify({
    schemaVersion: 1,
    planId: PLAN_ID,
    tickets: { 'T-01': 'running', 'T-02': 'pending' },
    blocks: [],
  }, null, 2) + '\n')
}

test('V3-16 · event-batch: stdin, --file, replay idempotente e REV_MISMATCH', t => {
  const box = sandbox(t)
  const batch = {
    batchCommandId: 'batch_e2e_1',
    expectedRev: 0,
    commands: [
      { commandId: 'e01', type: 'worker_finished', runId: 'run-e2e-1', outcome: 'delivered' },
      { commandId: 'e02', type: 'run_closed', runId: 'run-e2e-1', outcome: 'verified' },
    ],
  }
  const stateFile = join(box.project, '.orchestrator', 'runs', 'event-batch-state.json')

  // Prima applicazione da stdin: 2 comandi, revisione 0 → 2.
  const first = box.ok(['event-batch'], { input: batch })
  assert.equal(first.ok, true)
  assert.equal(first.replayed, false)
  assert.equal(first.applied, 2)
  assert.equal(first.rev, 2)
  const state = JSON.parse(readFileSync(stateFile, 'utf8'))
  assert.equal(state.rev, 2)
  assert.equal(state.events.length, 2)
  assert.equal(state.events[0].rev, 1)
  assert.equal(state.events[1].rev, 2)
  assert.equal(state.appliedBatches.batch_e2e_1.rev, 2)
  assert.equal(state.appliedBatches.batch_e2e_1.applied, 2)

  // Replay dello stesso batchCommandId via `--file=<path>`: idempotente,
  // nessun evento duplicato e stato su disco invariato.
  const file = join(box.base, 'batch-e2e.json')
  writeFileSync(file, JSON.stringify(batch))
  const replayed = box.ok(['event-batch', `--file=${file}`])
  assert.equal(replayed.ok, true)
  assert.equal(replayed.replayed, true)
  assert.equal(replayed.applied, 0)
  assert.equal(replayed.rev, 2)
  assert.deepEqual(JSON.parse(readFileSync(stateFile, 'utf8')), state)

  // Lotto nuovo con expectedRev obsoleto: rifiuto esplicito, zero scritture.
  const stale = box.ok(['event-batch'], {
    input: { batchCommandId: 'batch_e2e_2', expectedRev: 0,
      commands: [{ commandId: 'e03', type: 'worker_finished', runId: 'run-e2e-2' }] },
  })
  assert.equal(stale.ok, false)
  assert.equal(stale.code, 'REV_MISMATCH')
  assert.equal(stale.error, 'REV_MISMATCH')
  assert.equal(stale.failedIndex, null)
  assert.equal(stale.expectedRev, 0)
  assert.equal(stale.campaignRev, 2)
  assert.deepEqual(JSON.parse(readFileSync(stateFile, 'utf8')), state)

  // Un lotto nuovo sulla revisione corrente viene applicato.
  const next = box.ok(['event-batch'], {
    input: { batchCommandId: 'batch_e2e_3', expectedRev: 2,
      commands: [{ commandId: 'e04', type: 'worker_finished', runId: 'run-e2e-3' }] },
  })
  assert.equal(next.ok, true)
  assert.equal(next.replayed, false)
  assert.equal(next.applied, 1)
  assert.equal(next.rev, 3)
})

test('V3-16 · continuity handoff --phase closure: rotta interna e blocco esterno senza consenso', t => {
  const box = sandbox(t)

  // Rotta interna (OpenAI): hand-off accolto, consenso non necessario.
  const internal = box.ok(['continuity', 'handoff', '--phase', 'closure',
    '--model', 'gpt-6.2-sol', '--effort', 'medium'])
  assert.equal(internal.ok, true)
  assert.equal(internal.phaseScope, 'closure-only')
  assert.equal(internal.external, false)
  assert.equal(internal.requiresConsent, false)
  assert.equal(internal.consent, 'not_required')
  assert.equal(internal.segment.route.provider, 'openai')
  assert.equal(internal.segment.route.model, 'gpt-6.2-sol')
  assert.equal(internal.segment.route.effort, 'medium')
  assert.equal(internal.supervision.separateSegment, true)
  assert.deepEqual(internal.limits, {
    sourceCodeChanges: false, newReviewCampaigns: false, budgetIncreases: false,
  })
  assert.ok(internal.blockedActions.includes('source_code_change'))

  // Rotta esterna senza consenso: blocco esplicito, nessun invio silenzioso.
  const external = box.ok(['continuity', 'handoff', '--phase', 'closure',
    '--model', 'deepseek/deepseek-v4.1-flash', '--effort', 'max'])
  assert.equal(external.ok, false)
  assert.equal(external.code, 'closure_consent_required')
  assert.equal(external.external, true)
  assert.equal(external.requiresConsent, true)
  assert.equal(external.consent, 'missing')
  assert.equal(external.segment.route.provider, 'deepseek')

  // Stessa rotta esterna dichiarata con `--provider` esplicito.
  const explicitProvider = box.ok(['continuity', 'handoff', '--phase', 'closure',
    '--provider', 'deepseek', '--model', 'deepseek-v4.1-flash', '--effort', 'high'])
  assert.equal(explicitProvider.ok, false)
  assert.equal(explicitProvider.code, 'closure_consent_required')

  // Senza `--model`: errore esplicito, mai fallback su `args[0]`.
  const missing = box.invoke(['continuity', 'handoff', '--phase', 'closure'])
  assert.notEqual(missing.status, 0)
  assert.match(missing.stderr, /model/i)
})

test('V3-16 · cxo live e cxo analytics live: parità, --compact e CXO_COMPACT', t => {
  const box = sandbox(t)
  writeLivePlanFixture(box.project)

  const live = box.ok(['live'])
  assert.equal(live.kind, 'cxo-analytics-live-snapshot')
  assert.equal(live.schemaVersion, 1)
  assert.equal(live.active, true)
  assert.equal(live.plan.planId, PLAN_ID)
  assert.ok(['live', 'stale'].includes(live.connection.state))
  assert.equal(live.plan.tickets.items.find(ticket => ticket.id === 'T-01').status, 'running')
  assert.equal(live.plan.tickets.items.find(ticket => ticket.id === 'T-02').status, 'pending')

  // `cxo analytics live` raggiunge la stessa proiezione.
  const analyticsLive = box.ok(['analytics', 'live'])
  assert.equal(analyticsLive.kind, live.kind)
  assert.equal(analyticsLive.active, true)
  assert.equal(analyticsLive.plan.planId, PLAN_ID)
  assert.deepEqual(stripGeneratedAt(analyticsLive), stripGeneratedAt(live))

  // `--compact`: proiezione `analytics.live` (niente storico) e byte minori.
  const compactFlag = box.invoke(['live', '--compact'])
  const compactEnv = box.invoke(['live'], { envExtra: { CXO_COMPACT: '1' } })
  const compactAnalytics = box.invoke(['analytics', 'live', '--compact'])
  const fullRaw = box.invoke(['live'])
  assert.equal(compactFlag.status, 0, compactFlag.stderr)
  assert.equal(compactEnv.status, 0, compactEnv.stderr)
  assert.equal(compactAnalytics.status, 0, compactAnalytics.stderr)
  assert.equal(fullRaw.status, 0, fullRaw.stderr)
  const compactPayload = JSON.parse(compactFlag.stdout)
  assert.equal('history' in compactPayload, false)
  assert.equal(compactPayload.plan.planId, PLAN_ID)
  assert.deepEqual(stripGeneratedAt(JSON.parse(compactEnv.stdout)), stripGeneratedAt(compactPayload))
  assert.deepEqual(stripGeneratedAt(JSON.parse(compactAnalytics.stdout)), stripGeneratedAt(compactPayload))
  assert.ok(byteLength(compactFlag.stdout) < byteLength(fullRaw.stdout),
    'live --compact deve ridurre i byte')

  // `cxo analytics live --json` resta la proiezione JSON della vista live.
  const liveJson = box.ok(['analytics', 'live', '--json'])
  assert.equal(liveJson.kind, live.kind)
  assert.equal(liveJson.plan.planId, PLAN_ID)
})

test('V3-16 · cxo analytics savings: default mode all, savingsModes e --compact', t => {
  const box = sandbox(t)

  // Senza `--mode`: default `all`, quindi `savingsModes` in parità con
  // `GET /api/savings` (mode + le tre viste).
  const full = box.ok(['analytics', 'savings'])
  assert.ok(full.savingsModes, 'savingsModes presente senza --mode')
  assert.equal(full.savingsModes.mode, 'all')
  assert.deepEqual(Object.keys(full.savingsModes.modes).sort(),
    ['external-only', 'hybrid', 'openai-only'])
  assert.ok(Array.isArray(full.comparisons))

  // `--mode all` esplicito produce la stessa vista.
  const explicitAll = box.ok(['analytics', 'savings', '--mode', 'all'])
  assert.equal(explicitAll.savingsModes.mode, 'all')
  assert.deepEqual(Object.keys(explicitAll.savingsModes.modes).sort(),
    ['external-only', 'hybrid', 'openai-only'])

  // `--compact` e `CXO_COMPACT=1`: proiezione `analytics.savings`
  // (niente confronti/listini) e riduzione byte reale sull'output CLI.
  const compactFlag = box.invoke(['analytics', 'savings', '--compact'])
  const compactEnv = box.invoke(['analytics', 'savings'], { envExtra: { CXO_COMPACT: '1' } })
  const fullRaw = box.invoke(['analytics', 'savings'])
  assert.equal(compactFlag.status, 0, compactFlag.stderr)
  assert.equal(compactEnv.status, 0, compactEnv.stderr)
  assert.equal(fullRaw.status, 0, fullRaw.stderr)
  const compactPayload = JSON.parse(compactFlag.stdout)
  assert.equal('comparisons' in compactPayload, false)
  assert.equal('baselines' in compactPayload, false)
  assert.equal(compactPayload.savingsModes.mode, 'all')
  assert.equal(JSON.parse(compactEnv.stdout).savingsModes.mode, 'all')
  assert.equal('comparisons' in JSON.parse(compactEnv.stdout), false)
  assert.ok(byteLength(compactFlag.stdout) < byteLength(fullRaw.stdout),
    'analytics savings --compact deve ridurre i byte')

  // `--mode` non valido o vuoto: errore esplicito UX_CLI_INVALID_FLAG
  // (allineato ad `analytics/ux-cli.mjs`).
  const invalidMode = box.invoke(['analytics', 'savings', '--mode', 'non-valida'])
  assert.equal(invalidMode.status, 1)
  assert.match(invalidMode.stderr, /Modalità risparmio sconosciuta/)

  const emptyMode = box.invoke(['analytics', 'savings', '--mode='])
  assert.equal(emptyMode.status, 1)
  assert.match(emptyMode.stderr, /Modalità risparmio sconosciuta/)
})

test('V3-16 · runAnalyticsCli: analytics savings --mode non valido rigetta UX_CLI_INVALID_FLAG', async t => {
  const box = sandbox(t)
  const prevHome = process.env.CODEX_HOME
  process.env.CODEX_HOME = box.codexHome
  try {
    const { runAnalyticsCli } = await import('./plugins/codex-orchestrator/analytics/index.mjs')
    await assert.rejects(
      () => runAnalyticsCli('analytics', ['savings', '--mode', 'non-valida'], { root: box.project }),
      err => err?.code === 'UX_CLI_INVALID_FLAG' && /Modalità risparmio sconosciuta/.test(err.message)
    )
  } finally {
    if (prevHome === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = prevHome
  }
})

test('V3-16 · cxo trust status: report badge v3 e campi storici preservati', t => {
  const box = sandbox(t)

  const empty = box.ok(['trust', 'status'])
  // Retrocompatibilità: i campi storici restano con lo stesso significato.
  assert.deepEqual({
    global: empty.global, project: empty.project,
    source: empty.source, effective: empty.effective,
  }, { global: null, project: null, source: 'default', effective: ['openai'] })
  // Report badge v3.
  assert.equal(empty.schemaVersion, 1)
  assert.ok(Array.isArray(empty.rows) && empty.rows.some(row => row.target === 'openai'))
  assert.ok(empty.badges.includes('sensitive'))
  assert.equal(typeof empty.text, 'string')
  assert.match(empty.text, /Fiducia/)
  assert.match(empty.text, /openai/)

  // Una regola esatta compare nel report con il proprio badge.
  const granted = box.ok(['trust', 'allow', 'azienda', '--up-to', 'private'])
  assert.equal(granted.operation, 'trust-allow')
  assert.equal(granted.badge, 'private')
  assert.equal(granted.replayed, false)
  const after = box.ok(['trust', 'status'])
  const row = after.rows.find(item => item.target === 'azienda')
  assert.ok(row, 'riga azienda nel report')
  assert.equal(row.badge, 'private')
  assert.ok(after.badges.includes('private'))
  assert.match(after.text, /azienda/)
  assert.deepEqual({
    global: after.global, project: after.project,
    source: after.source, effective: after.effective,
  }, { global: null, project: null, source: 'default', effective: ['openai'] })
})
