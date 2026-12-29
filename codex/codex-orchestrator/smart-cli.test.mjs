import { saveSettings, loadSettings } from './plugins/codex-orchestrator/analytics/settings.mjs'
import { openAnalyticsDb, deleteByFilter } from './plugins/codex-orchestrator/analytics/storage/db.mjs'
import { smartHistory } from './plugins/codex-orchestrator/analytics/smart-history.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync, statSync, chmodSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import {
  readActivation, writeActivation, clearActivation, clearAllActivations, clearProjectActivations,
} from './plugins/codex-orchestrator/smart/activation.mjs'
import { validateSmartEventStream } from './plugins/codex-orchestrator/smart/contracts.mjs'

const cli = fileURLToPath(new URL('./plugins/codex-orchestrator/cli.mjs', import.meta.url))
const flashModel = 'deepseek/deepseek-v4.1-flash'
const supervisorRoute = { provider: 'openai', model: 'gpt-6.3-astra', effort: 'medium' }

function fixture(t, options = {}) {
  const base = mkdtempSync(join(tmpdir(), 'smart-cli-test-'))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const project = join(base, 'project')
  const home = options.home ?? join(base, 'codex-home')
  mkdirSync(join(project, '.git'), { recursive: true })
  mkdirSync(join(project, '.orchestrator'), { recursive: true })
  const call = (args, opts = {}) => {
    const threadId = opts.threadId === undefined ? 'synthetic-chat' : opts.threadId
    const env = { ...process.env, CODEX_HOME: opts.home ?? home }
    if (threadId === null) delete env.CODEX_THREAD_ID
    else env.CODEX_THREAD_ID = threadId
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd: opts.cwd ?? project,
      encoding: 'utf8',
      env,
      input: opts.input,
      maxBuffer: 8 * 1024 * 1024,
    })
    if (result.status !== 0) {
      throw new Error(result.stderr || result.stdout || `exit ${result.status}`)
    }
    return JSON.parse(result.stdout)
  }
  const run = (...args) => call(args)
  const hook = (payload, opts = {}) => call(['hook'], {
    ...opts,
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
  })
  return { base, project, home, call, run, hook }
}

function dailyHost(overrides = {}) {
  return {
    schemaVersion: 1,
    chat: {
      identity: 'observed',
      idKnown: true,
      chatRef: 'chat_synthetic',
      route: { ...supervisorRoute },
      configuredRoute: { ...supervisorRoute },
    },
    routes: [
      { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'low', status: 'available' },
      { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'high', status: 'available' },
      { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'max', status: 'available' },
    ],
    capabilities: {
      canDelegate: true,
      canRead: true,
      canWrite: true,
      canIsolate: true,
      canReview: true,
      parallel: 3,
    },
    permissions: {
      externalSend: true,
      supervisorApproved: true,
      sensitiveTrusted: false,
      sessionConsent: false,
      automationAllowed: false,
    },
    ...overrides,
  }
}

function smartInput(overrides = {}) {
  return {
    schemaVersion: 1,
    unitId: 'unit_cycle',
    requestGroupId: 'req_cycle',
    role: 'develop',
    category: 'coding',
    complexity: 1,
    risk: 1,
    uncertainty: 0,
    independent: false,
    operation: 'inspect',
    requestedAction: 'delegate',
    isolatable: true,
    permissions: {
      delegation: true,
      write: false,
      externalSend: true,
      independentReview: true,
    },
    chat: null,
    estimates: {
      newContextTokens: { low: 12000, high: 12000 },
      alreadyInChatTokens: 0,
      coordinationTokens: 800,
      reportTokens: 500,
      verificationTokens: 700,
      repetitiveOperations: 0,
      fileCount: 1,
    },
    ...overrides,
  }
}

test('attivazione Smart: scrittura, scadenza, spegnimento, cancellazione e ID opachi', t => {
  const f = fixture(t)
  const projectKey = 'project_demo'
  const chatRef = 'chat_demo'
  const written = writeActivation({ codexHome: f.home, projectKey, chatRef, mode: 'session', ttlMs: 500, now: 1000 })
  assert.deepEqual(written, { active: true, mode: 'session', expiresAt: 1500, reason: 'active' })
  assert.equal(readActivation({ codexHome: f.home, projectKey, chatRef, now: 1499 }).active, true)
  assert.deepEqual(readActivation({ codexHome: f.home, projectKey, chatRef, now: 1500 }),
    { active: false, mode: 'session', expiresAt: 1500, reason: 'expired' })
  assert.equal(readActivation({ codexHome: f.home, projectKey, chatRef: 'chat_other', now: 1200 }).reason, 'missing')
  const disabled = writeActivation({ codexHome: f.home, projectKey, chatRef, mode: 'invoked', now: 1600 })
  assert.deepEqual(disabled, { active: false, mode: 'invoked', expiresAt: null, reason: 'disabled' })
  assert.deepEqual(clearActivation({ codexHome: f.home, projectKey, chatRef }), { cleared: true })
  assert.equal(readActivation({ codexHome: f.home, projectKey, chatRef, now: 1700 }).reason, 'missing')
  assert.throws(() => writeActivation({
    codexHome: f.home, projectKey: '../fuori', chatRef, mode: 'session', ttlMs: 10, now: 1,
  }), error => error.code === 'INVALID_ID')
  assert.equal(fs.existsSync(join(f.project, '.orchestrator', 'smart')), false)
})

test('setup Daily, origine e stato, piano deterministico senza scritture', t => {
  const f = fixture(t)
  const preview = f.run('setup', 'apply', 'project', 'daily', '--dry-run')
  assert.equal(preview.dryRun, true)
  assert.equal(existsSync(preview.file), false)
  f.run('setup', 'apply', 'project', 'daily')
  const current = f.run('setup', 'current')
  assert.equal(current.setup, 'daily')
  assert.equal(current.smartDelegation.enabled, true)
  assert.equal(current.smartOrigin, 'project')
  const status = f.run('smart', 'status')
  assert.equal(status.enabled, true)
  assert.equal(status.origin.config, 'project')
  assert.equal(status.origin.setup, 'daily')
  assert.equal(status.activation.configured, 'invoked')
  assert.equal(status.availability.observed, false)
  assert.equal(status.availability.status, 'unknown')
  assert.equal(status.manualFallback.available, true)
  assert.equal(status.blockedReason, null)

  const beforeRuns = readdirSync(join(f.project, '.orchestrator', 'runs')).sort()
  const host = dailyHost()
  const args = [
    'smart', 'plan', 'explore', 'simple', 'private', 'low', 'analysis',
    '--context=12000', '--report=500', '--overhead=800', '--verify=700',
    '--independent', '--isolatable=true', `--host=${JSON.stringify(host)}`,
  ]
  const first = f.run(...args)
  const second = f.run(...args)
  assert.deepEqual(first, second)
  assert.equal(first.action, 'delegate')
  assert.deepEqual(first.route, { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'high' })
  assert.equal(first.estimatedNetContextTokens, 10000)
  assert.equal(first.reportTokenLimit, 600)
  assert.equal(first.level, 2)
  assert.deepEqual(readdirSync(join(f.project, '.orchestrator', 'runs')).sort(), beforeRuns)
  assert.equal(existsSync(join(f.home, 'orchestrator', 'smart')), false)

  const unknown = dailyHost({
    chat: {
      identity: 'unknown', idKnown: false, chatRef: null, route: null,
      configuredRoute: { ...supervisorRoute },
    },
  })
  const blocked = f.run('smart', 'plan', 'develop', 'simple', 'private', 'low',
    '--context=12000', '--overhead=800', '--report=500', '--verify=700',
    '--requested=delegate', `--host=${JSON.stringify(unknown)}`)
  assert.equal(blocked.action, 'blocked')
  assert.ok(blocked.reasons.includes('unknown_identity'))
  assert.equal(existsSync(join(f.home, 'orchestrator', 'smart')), false)
})

test('preferenza Smart indipendente, cambio setup, consenso di sessione e reset', t => {
  const sharedHome = join(mkdtempSync(join(tmpdir(), 'smart-cli-home-')), 'home')
  t.after(() => rmSync(join(sharedHome, '..'), { recursive: true, force: true }))
  const first = fixture(t, { home: sharedHome })
  const second = fixture(t, { home: sharedHome })
  first.run('setup', 'apply', 'global', 'daily')
  assert.equal(second.run('setup', 'current').setup, 'daily')
  first.run('setup', 'apply', 'project', 'openai-only')
  assert.equal(first.run('setup', 'current').setup, 'openai-only')
  assert.equal(second.run('setup', 'current').setup, 'daily')
  assert.equal(first.run('status').mode, 'openai-only')
  assert.deepEqual(first.run('status').externalModels, [])
  assert.equal(first.run('plan', 'develop', 'simple', 'private', 'low').routes[0].model.includes('/'), false)
  const preview = first.run('setup', 'reset', 'project', '--dry-run')
  assert.equal(preview.dryRun, true)
  assert.equal(first.run('setup', 'current').setup, 'openai-only')
  first.run('setup', 'reset', 'project')
  assert.equal(first.run('setup', 'current').source, 'global')
  assert.equal(first.run('setup', 'current').setup, 'daily')

  first.run('setup', 'apply', 'project', 'flash-first')
  first.run('set', 'project', 'smartDelegation.minNetContextTokens', '2400')
  assert.equal(first.run('setup', 'current').setup, 'flash-first')
  assert.equal(first.run('smart', 'status').config.minNetContextTokens, 2400)
  first.run('set', 'project', 'smartDelegation.enabled', 'true')
  first.run('smart', 'activate', 'session', '--ttl-ms=60000')
  assert.equal(first.run('smart', 'status').activation.active, true)
  assert.equal(first.run('smart', 'status').activation.mode, 'session')
  first.run('setup', 'apply', 'project', 'openai-only')
  const afterSwitch = first.run('smart', 'status')
  assert.equal(afterSwitch.activation.active, false)
  assert.equal(afterSwitch.activation.reason, 'invoked_only')
  assert.equal(first.run('setup', 'current').flashWorkersOnly, false)
})

test('hook indipendente da feedback: matrice on/off, deduplicazione e soppressione', t => {
  const f = fixture(t)
  f.run('setup', 'apply', 'project', 'daily')
  const payload = turn => ({
    hook_event_name: 'UserPromptSubmit',
    session_id: 'synthetic-chat',
    turn_id: turn,
    prompt: 'testo privato sintetico',
  })
  // smart off + feedback on: il marker di sessione non esiste ancora.
  assert.deepEqual(f.hook(payload('f1')), {})
  f.run('set', 'project', 'smartDelegation.enabled', 'false')
  f.run('start', 'develop', 'simple', 'public', 'low')
  const runsBeforeSmartHooks = readdirSync(join(f.project, '.orchestrator', 'runs')).sort()
  const feedbackOnly = f.hook(payload('f2')).hookSpecificOutput.additionalContext
  assert.match(feedbackOnly, /orchestrator-feedback/)
  assert.doesNotMatch(feedbackOnly, /Smart Delegation/)

  // feedback off + smart session on.
  f.run('set', 'project', 'feedback.implicit', 'false')
  f.run('set', 'project', 'smartDelegation.enabled', 'true')
  f.run('smart', 'activate', 'session', '--ttl-ms=60000')
  const smartOnly = f.hook(payload('s1')).hookSpecificOutput.additionalContext
  assert.match(smartOnly, /Smart Delegation/)
  assert.doesNotMatch(smartOnly, /orchestrator-feedback/)
  assert.deepEqual(f.hook(payload('s1')), {})
  assert.match(f.hook(payload('s2')).hookSpecificOutput.additionalContext, /Smart Delegation/)

  // entrambi on.
  f.run('set', 'project', 'feedback.implicit', 'true')
  const both = f.hook(payload('b1')).hookSpecificOutput.additionalContext
  assert.match(both, /orchestrator-feedback/)
  assert.match(both, /Smart Delegation/)

  // messaggio di servizio, chat senza ID, worker/agente.
  assert.deepEqual(f.hook({ hook_event_name: 'UserPromptSubmit', session_id: 'synthetic-chat', turn_id: 'x', prompt: 'delivery_complete' }), {})
  assert.deepEqual(f.hook({ hook_event_name: 'UserPromptSubmit', turn_id: 'x', prompt: 'normale' }), {})
  assert.deepEqual(f.hook({ hook_event_name: 'UserPromptSubmit', session_id: 'synthetic-chat', agent_id: 'worker-1', turn_id: 'x', prompt: 'normale' }), {})
  assert.deepEqual(f.hook('{json non valido'), {})

  // auto configurato + spegnimento esplicito, poi ritorno all'auto.
  f.run('set', 'project', 'feedback.implicit', 'false')
  f.run('set', 'project', 'smartDelegation.activation', 'auto')
  f.run('smart', 'off')
  assert.deepEqual(f.hook(payload('off-1')), {})
  f.run('smart', 'clear-activation')
  // Un file di progetto non concede il consenso: serve un opt-in esterno.
  assert.deepEqual(f.hook(payload('auto-1')), {})
  assert.equal(f.run('smart', 'status').activation.active, false)
  f.run('smart', 'activate', 'auto', '--ttl-ms=60000')
  assert.match(f.hook(payload('auto-2')).hookSpecificOutput.additionalContext, /Smart Delegation/)
  assert.deepEqual(readdirSync(join(f.project, '.orchestrator', 'runs')).sort(), runsBeforeSmartHooks)

  const turnDir = join(f.home, 'orchestrator', 'smart', 'hook-turns')
  const stored = readFileSync(join(turnDir, readdirSync(turnDir)[0]), 'utf8')
  assert.doesNotMatch(stored, /testo privato|normale|delivery_complete/)
})

test('input JSON validato, piano direct/split e richiesta multicomponente', t => {
  const f = fixture(t)
  f.run('setup', 'apply', 'project', 'daily')
  const host = dailyHost()
  const splitInput = smartInput({
    unitId: 'unit_split', requestGroupId: 'req_split', role: 'explore',
    operation: 'inspect', requestedAction: 'auto', complexity: 3, risk: 1,
    uncertainty: 0, isolatable: true, estimates: {
      newContextTokens: { low: 12000, high: 12000 },
      coordinationTokens: 800, reportTokens: 500, verificationTokens: 700,
      fileCount: 12, repetitiveOperations: 0,
    },
  })
  const split = f.run('smart', 'plan', `--input=${JSON.stringify({ input: splitInput, host })}`)
  assert.equal(split.action, 'split')
  assert.equal(split.route, null)
  assert.equal(split.units.at(-1).kind, 'synthesis')
  assert.equal(split.units.at(-1).action, 'direct')

  const directInput = smartInput({
    unitId: 'unit_direct', requestGroupId: 'req_multi', requestedAction: 'direct',
    role: 'explore', complexity: 0, risk: 0, uncertainty: 0, operation: 'inspect',
    independent: false, estimates: { newContextTokens: { low: 100, high: 100 } },
  })
  const delegateInput = smartInput({
    unitId: 'unit_delegate', requestGroupId: 'req_multi', requestedAction: 'delegate',
    role: 'develop', complexity: 1, risk: 1, uncertainty: 0, operation: 'inspect',
  })
  const multi = f.run('smart', 'plan', `--input=${JSON.stringify({
    schemaVersion: 1, inputs: [directInput, delegateInput], host,
  })}`)
  assert.equal(multi.schemaVersion, 1)
  assert.equal(multi.requestGroupId, 'req_multi')
  assert.equal(multi.decisions[0].action, 'direct')
  assert.equal(multi.decisions[1].action, 'delegate')
  assert.deepEqual(multi.decisions[1].route, { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'high' })

  assert.throws(() => f.run('smart', 'plan', `--input=${JSON.stringify({
    input: { ...delegateInput, prompt: 'non ammesso' }, host,
  })}`), /UNKNOWN_FIELD|non valido|sconosciuto/i)
  assert.equal(fs.existsSync(join(f.home, 'orchestrator', 'smart')), false)
})

test('T06/T11/T16 · --plan non sostituisce la decisione ricalcolata', t => {
  const f = fixture(t)
  f.run('setup', 'apply', 'project', 'daily')
  const args = [
    'develop', 'simple', 'private', 'low', 'coding',
    '--context=12000', '--report=500', '--overhead=800', '--verify=700',
    `--host=${JSON.stringify(dailyHost())}`,
  ]
  const plan = f.run('smart', 'plan', ...args)
  assert.equal(plan.action, 'delegate')
  const runs = join(f.project, '.orchestrator', 'runs')
  const runsBefore = existsSync(runs) ? readdirSync(runs).sort() : []
  f.run('set', 'project', 'smartDelegation.enabled', 'false')
  assert.throws(() => f.run('smart', 'start', ...args,
    `--plan=${JSON.stringify(plan)}`, '--request=req_plan', '--decision=dec_plan'),
  /non coincide con la decisione ricalcolata/)
  f.run('set', 'project', 'smartDelegation.enabled', 'true')
  // Il vincolo corrente (divieto di delega) deve essere ricalcolato e non può
  // essere aggirato riutilizzando il piano delegate prodotto in precedenza.
  assert.throws(() => f.run('smart', 'record', ...args, '--no-delegate',
    `--plan=${JSON.stringify(plan)}`, '--request=req_plan', '--decision=dec_plan'),
  /non coincide con la decisione ricalcolata/)
  assert.deepEqual(existsSync(runs) ? readdirSync(runs).sort() : [], runsBefore)
})

test('ciclo reale: prenotazione, start idempotente, identità alla consegna, completamento ed eventi', async t => {
  const f = fixture(t)
  f.run('setup', 'apply', 'project', 'daily')
  const host = dailyHost()
  const input = smartInput()
  const wrapper = JSON.stringify({ input, host })
  const runRef = randomUUID()
  const startArgs = [
    'smart', 'start', `--input=${wrapper}`,
    '--request=req_cycle', '--decision=dec_cycle', `--run=${runRef}`, '--unit=unit_cycle',
  ]
  saveSettings({sources:{smart:true}},f.home)
  const started = f.run(...startArgs)
  const spawnArgs = ['smart','spawned','--request=req_cycle','--run='+runRef]
  assert.equal(f.run(...spawnArgs).recorded,true)
  assert.equal(f.run(...spawnArgs).recorded,true)
  assert.equal(started.started, true)
  assert.equal(started.run.run, runRef)
  assert.deepEqual(started.run.current, { model: flashModel, effort: 'high' })
  assert.equal(started.budget.used.reservedWorkers, 1)
  assert.equal(started.budget.used.startedWorkers, 1)
  assert.equal(started.budget.used.activeWorkers, 1)

  const db = await openAnalyticsDb(join(f.home,'orchestrator','analytics'))
  try {
    assert.deepEqual(smartHistory(db,loadSettings(f.home),{}).rows.map(r=>r.kind),['spawned','worker_linked'])
  } finally { db.close() }
  const replay = f.run(...startArgs)
  assert.equal(replay.replayed.decided, true)
  assert.equal(replay.replayed.reservation, true)
  assert.equal(replay.replayed.linked, true)
  assert.equal(replay.budget.used.reservedWorkers, 1)
  const runFiles = readdirSync(join(f.project, '.orchestrator', 'runs'))
    .filter(name => /^[0-9a-f-]{36}\.json$/.test(name))
  assert.deepEqual(runFiles, [runRef + '.json'])

  assert.throws(() => f.run('smart', 'complete', '--request=req_cycle', `--run=${runRef}`,
    '--outcome=verified', '--report=650', '--evidence=5'), /identità/i)
  assert.throws(() => f.run('smart', 'complete', '--request=req_cycle', `--run=${runRef}`,
    '--outcome=verified', `--model=${flashModel}`, '--effort=low'), /differente/i)
  const stateBefore = f.run('smart', 'state', '--request=req_cycle')
  assert.equal(stateBefore.events.length, 2)
  assert.equal(stateBefore.budget.used.activeWorkers, 1)

  const completeArgs = [
    'smart', 'complete', '--request=req_cycle', `--run=${runRef}`,
    '--outcome=verified', `--model=${flashModel}`, '--effort=high',
    '--report=650', '--evidence=5', '--external-tokens=1200', '--coverage=partial',
  ]
  const completed = f.run(...completeArgs)
  assert.equal(completed.completed, true)
  assert.equal(completed.event.verification, 'verified')
  assert.equal(completed.event.report.withinLimit, false)
  assert.ok(completed.event.reasons.includes('report_too_long'))
  assert.equal(completed.event.evidenceCount, 5)
  assert.equal(completed.budget.used.activeWorkers, 0)
  assert.equal(completed.engine.action, 'verified')
  assert.deepEqual(completed.identity.status, 'matches')

  const doneReplay = f.run(...completeArgs)
  assert.equal(doneReplay.replayed, true)
  assert.throws(() => f.run('smart', 'complete', '--request=req_cycle', `--run=${runRef}`,
    '--outcome=failed', `--model=${flashModel}`, '--effort=high'), /già concluso/i)

  const state = f.run('smart', 'state', '--request=req_cycle')
  assert.equal(state.events.length, 3)
  validateSmartEventStream(state.events)
  assert.equal(state.budget.used.reservedWorkers, 1)
  assert.equal(state.budget.used.startedWorkers, 1)
  assert.equal(state.budget.used.activeWorkers, 0)

  // Una decisione direct non richiama start e non apre cicli del motore.
  const directInput = smartInput({
    unitId: 'unit_direct', requestGroupId: 'req_direct', requestedAction: 'direct',
    role: 'explore', complexity: 0, risk: 0, uncertainty: 0, operation: 'inspect',
    estimates: { newContextTokens: { low: 100, high: 100 } },
  })
  const before = readdirSync(join(f.project, '.orchestrator', 'runs')).length
  const direct = f.run('smart', 'start', `--input=${JSON.stringify({ input: directInput, host })}`,
    '--request=req_direct', '--decision=dec_direct')
  assert.equal(direct.started, false)
  assert.equal(direct.decision.action, 'direct')
  assert.equal(readdirSync(join(f.project, '.orchestrator', 'runs')).length, before)
  const directState = f.run('smart', 'state', '--request=req_direct')
  assert.equal(directState.events.length, 1)
  assert.equal(directState.events[0].decision.action, 'direct')
  validateSmartEventStream(directState.events)
})

test('ciclo manuale: record, reserve, link e complete senza avvio del motore', t => {
  const f = fixture(t)
  f.run('setup', 'apply', 'project', 'daily')
  const wrapper = JSON.stringify({ input: smartInput({
    unitId: 'unit_manual', requestGroupId: 'req_manual',
  }), host: dailyHost() })
  const decided = f.run('smart', 'record', `--input=${wrapper}`,
    '--request=req_manual', '--decision=dec_manual', '--unit=unit_manual')
  assert.equal(decided.event.type, 'decided')
  assert.equal(decided.event.decision.action, 'delegate')

  const reserved = f.run('smart', 'reserve', '--request=req_manual',
    '--decision=dec_manual', '--unit=unit_manual', '--run=run_manual')
  assert.equal(reserved.replayed, false)
  assert.equal(reserved.budget.used.reservedWorkers, 1)
  assert.equal(reserved.budget.used.startedWorkers, 0)

  const linked = f.run('smart', 'link', '--request=req_manual',
    '--decision=dec_manual', '--run=run_manual')
  assert.equal(linked.event.type, 'worker_linked')
  assert.equal(linked.budget.used.startedWorkers, 1)
  assert.equal(linked.budget.used.activeWorkers, 1)

  const completed = f.run('smart', 'complete', '--request=req_manual',
    '--run=run_manual', '--outcome=failed', '--report=100')
  assert.equal(completed.completed, true)
  assert.equal(completed.event.outcome, 'failed')
  assert.equal(completed.event.verification, 'failed')
  assert.equal(completed.budget.used.activeWorkers, 0)
  const state = f.run('smart', 'state', '--request=req_manual')
  assert.equal(state.events.length, 3)
  validateSmartEventStream(state.events)
})

test('Smart non cambia la firma policy dei run esistenti e rispetta TTL/ID chat', t => {
  const f = fixture(t)
  f.run('setup', 'apply', 'project', 'daily')
  const task = f.run('start', 'develop', 'simple', 'public', 'low', 'coding')
  f.run('set', 'project', 'smartDelegation.minNetContextTokens', '1700')
  const finished = f.run('event', task.run, '0', 'verified')
  assert.equal(finished.action, 'verified')

  const noChat = f.call(['smart', 'activate', 'session'], { threadId: null })
  assert.equal(noChat.active, false)
  assert.equal(noChat.reason, 'chat_id_missing')
  assert.equal(noChat.currentRequestOnly, true)
  const withChat = f.run('smart', 'activate', 'session', '--ttl-ms=25')
  assert.equal(withChat.active, true)
  const activationFile = join(f.home, 'orchestrator', 'smart', 'activations.json')
  assert.equal(readFileSync(activationFile, 'utf8').includes('synthetic-chat'), false)
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 40)
  const expired = f.run('smart', 'status').activation
  assert.equal(expired.active, false)
  assert.equal(expired.reason, 'expired')
})

test('consensi Smart: scadenze, precedenza, revoca e cambio di setup', t => {
  const { home: codexHome } = fixture(t)
  const key = { codexHome, projectKey: 'project_first', chatRef: 'chat_first' }
  const grant = { ...key, mode: 'auto', now: 100 }
  const read = (now, extra) => readActivation({ ...key, now, ...extra })
  writeActivation({ ...grant, scope: 'global', ttlMs: 200 })
  writeActivation({ ...grant, scope: 'project', ttlMs: 100 })
  writeActivation({ ...grant, ttlMs: 50 })
  assert.equal(read(120).expiresAt, 150)
  assert.equal(read(120, { chatRef: 'chat_other' }).scope, 'project')
  assert.equal(read(120, { projectKey: 'project_other' }).scope, 'global')
  assert.equal(read(150).scope, 'project')
  assert.equal(read(200).scope, 'global')
  assert.equal(read(300).reason, 'expired')
  writeActivation({ ...grant, scope: 'global', permanent: true })
  assert.equal(read(1e14).active, true)
  writeActivation({ ...grant, mode: 'invoked' })
  clearProjectActivations({ codexHome, projectKey: key.projectKey })
  clearAllActivations({ codexHome })
  assert.equal(read(1e14).reason, 'disabled')
  clearActivation(key)
  assert.equal(read(1e14).scope, 'global')
  clearActivation({ codexHome, scope: 'global' })
  assert.equal(read(1e14).active, false)
  assert.throws(() => writeActivation({ ...grant, permanent: true }))
  assert.throws(() => writeActivation({ ...grant, scope: 'global', permanent: true, ttlMs: 10 }))
})

test('CLI e hook Smart: consenso globale permanente, esclusioni e revoca tra progetti', t => {
  const f = fixture(t)
  const other = { cwd: join(f.base, 'other'), threadId: 'other-chat' }
  mkdirSync(join(other.cwd, '.git'), { recursive: true })
  const status = opts => f.call(['smart', 'status'], opts).activation
  const hook = turn_id => JSON.stringify(f.hook({
    hook_event_name: 'UserPromptSubmit', session_id: other.threadId, turn_id, prompt: 'analisi',
  }, other))
  f.run('set', 'global', 'smartDelegation.enabled', 'true')
  f.run('set', 'global', 'smartDelegation.activation', 'auto')
  assert.equal(status(other).active, false)
  for (const flags of [['--permanent'], ['--scope=bad'], ['--scope=global', '--permanent=false'],
    ['--scope=global', '--ttl-hours=1', '--permanent']]) {
    assert.throws(() => f.run('smart', 'activate', 'auto', ...flags))
  }
  f.run('smart', 'activate', 'auto', '--scope', 'project', '--ttl-hours=1')
  assert.equal(status({ threadId: 'another' }).scope, 'project')
  assert.equal(status(other).active, false)
  f.call(['smart', 'activate', 'auto', '--scope', 'global', '--permanent'], { threadId: null })
  assert.equal(status({ threadId: null }).grants.global.permanent, true)
  assert.equal(status().grants.global.permanent, true)
  assert.equal(status(other).scope, 'global')
  assert.equal(status(other).expiresAt, null)
  assert.match(hook('first'), /Smart Delegation/)
  f.call(['set', 'project', 'smartDelegation.activation', 'invoked'], other)
  assert.equal(status(other).active, false)
  assert.doesNotMatch(hook('second'), /Smart Delegation/)
  f.call(['unset', 'project', 'smartDelegation.activation'], other)
  f.run('smart', 'off', '--scope=project')
  assert.equal(status({ threadId: 'another' }).reason, 'disabled')
  assert.equal(status(other).active, true)
  f.run('smart', 'clear-activation', '--scope=project')
  assert.equal(status().scope, 'global')
  f.run('smart', 'off', '--scope', 'global')
  assert.equal(status(other).reason, 'disabled')
  assert.doesNotMatch(hook('third'), /Smart Delegation/)
  f.run('smart', 'clear-activation', '--scope=global')
  assert.equal(status(other).active, false)
})

test('3.2.3 · indicatore e storico Smart per chat senza testo privato', async t => {
  const f = fixture(t)
  f.run('set','global','smartDelegation.enabled','true')
  f.run('set','global','smartDelegation.activation','auto')
  f.run('smart','activate','auto','--scope','global','--permanent')
  const hook = turn_id => f.hook({hook_event_name:'UserPromptSubmit',session_id:'synthetic-chat',
    prompt:'TESTO_PRIVATO',turn_id}).hookSpecificOutput?.additionalContext
  assert.match(hook('private0'),/indicatore Smart/)
  const settings = saveSettings({sources:{smart:true}},f.home)
  const trace = hook('private1').match(/--trace=[a-f0-9]{16}/)[0]
  assert.equal(hook('private1'),undefined)
  f.run('set','project','smartDelegation.chatIndicator','false')
  assert.equal(f.run('smart','status').chatIndicator,false)
  assert.match(hook('private2'),/Indicatore Smart Delegation disattivato/)
  const args = ['smart','plan','explore','simple','private','low','analysis','--context=100']
  f.run(...args)
  const plan=f.run(...args,trace)
  f.call([...args,'--trace=manual'],{threadId:'other-chat'})
  const db=await openAnalyticsDb(join(f.home,'orchestrator','analytics'))
  try {
    const history=smartHistory(db,settings,{})
    assert.equal(history.chats.length,2)
    const chat=history.chats.find(c=>c.total===3)
    const {rows}=smartHistory(db,settings,{},chat.id)
    assert.deepEqual(rows.map(r=>r.kind),['plan','hook','hook'])
    assert.equal(rows[0].action,plan.action)
    assert.equal(rows[0].turn,rows[2].turn)
    assert.doesNotMatch(JSON.stringify({history,rows}),/synthetic-chat|other-chat|TESTO_PRIVATO|private1/)
    assert.equal(smartHistory(db,settings,{project:'other'}).rows.length,0)
    deleteByFilter(db,{source:'smart'})
    assert.equal(smartHistory(db,settings,{}).chats.length,0)
  } finally { db.close() }
})

test('3.2.4 · hook → piano guidato → run, storico e consegna con host sintetico', async t => {
  const f = fixture(t)
  f.run('setup','apply','global','openai-only')
  f.run('set','global','smartDelegation.enabled','true')
  f.run('set','global','smartDelegation.activation','auto')
  f.run('smart','activate','auto','--scope','global','--permanent')
  const settings = saveSettings({sources:{smart:true}},f.home)
  const host = {hook_event_name:'UserPromptSubmit',session_id:'synthetic-chat',turn_id:'t324',
    chat:supervisorRoute,capabilities:{canDelegate:true,parallel:2,canIsolate:true,canRead:true},
    available_routes:[{provider:'openai',model:'gpt-6.2-sol',effort:'medium'},
      {provider:'openai',model:'gpt-6.2-sol',effort:'high'}]}
  const reminder=f.hook(host).hookSpecificOutput.additionalContext
  const flags=reminder.match(/--(?:trace|chat-provider|chat-model|chat-effort|can-[a-z]+|parallel|available)=(?:'[^']+'|[a-zA-Z0-9._-]+)/g)
    .map(v=>v.replaceAll("'",""))
  assert.match(reminder,/--guided/)
  const plan=(...args)=>f.run('smart','plan','explore','simple','private','low','analysis','--guided',...flags,...args)
  writeFileSync(join(f.project,'large.txt'),'x'.repeat(25000))
  const paths='--paths=["large.txt","large.txt"]'
  const small=plan('--files=1')
  assert.equal(small.action,'direct')
  assert.equal(small.diagnostics.status,'below_threshold')
  const result=plan(paths,'--request=req324')
  assert.equal(result.action,'delegate',JSON.stringify(result))
  assert.equal(result.diagnostics.identity,'observed')
  assert.equal(result.diagnostics.net,3850)
  assert.equal(result.threshold,1500)
  assert.equal(plan(paths,'--already=2350').action,'delegate')
  assert.equal(plan(paths,'--already=2351').action,'direct')
  assert.equal(plan().diagnostics.status,'insufficient_data')
  assert.throws(()=>plan('--paths=["../outside.txt"]'),/esterno/)
  const tinyBatch=f.run('smart','plan','explore','moderate','private','low','analysis',
    '--guided','--files=12','--repetitive=6','--already=9500')
  assert.equal(tinyBatch.action,'direct')
  assert.equal(tinyBatch.diagnostics.status,'below_threshold')
  const split=f.run('smart','plan','explore','moderate','private','low','analysis','--guided',...flags,'--files=12')
  assert.equal(split.action,'split',JSON.stringify(split))
  const start=f.run('smart','start','explore','simple','private','low','analysis','--guided',...flags,
    paths,'--request=req324','--plan='+JSON.stringify(result))
  assert.equal(start.started,true)
  const run='--run='+start.runRef
  assert.equal(f.run('smart','spawned','--request=req324',run).recorded,true)
  const done=f.run('smart','complete','--request=req324',run,'--outcome=verified',
    '--model=gpt-6.2-sol','--effort=medium','--report=300','--evidence=2')
  assert.equal(done.completed,true)
  const db=await openAnalyticsDb(join(f.home,'orchestrator','analytics'))
  try {
    const {rows}=smartHistory(db,settings,{})
    assert.deepEqual(rows.slice(0,3).map(r=>r.kind),['finished','spawned','worker_linked'])
    assert.equal(rows.at(-1).kind,'hook')
    assert.ok(rows.some(r=>r.action==='split' && r.turn===rows.at(-1).turn))
    assert.doesNotMatch(JSON.stringify(rows),/large.txt/)
  } finally {db.close()}
  const partial=f.hook({...host,turn_id:'partial',chat:{model:'gpt-6.3-astra'},capabilities:{}}).hookSpecificOutput.additionalContext
  assert.doesNotMatch(partial,/--chat-model=|--can-delegate=/)
})

test('3.2.4 · senza osservazioni non presume identità, disponibilità o consenso esterno', t=>{
  const f=fixture(t)
  f.run('set','global','smartDelegation.enabled','true')
  const args=['smart','plan','explore','simple','private','low','analysis','--guided','--context=8000']
  const result=f.run(...args)
  assert.equal(result.action,'blocked')
  assert.ok(result.reasons.includes('unknown_identity'))
  assert.ok(!result.reasons.includes('consent_missing'))
  assert.ok(result.diagnostics.missing.includes('canDelegate'))
  const unavailable=f.run(...args,'--can-delegate','--parallel=2','--chat-provider=openai',
    '--chat-model=gpt-6.3-astra','--chat-effort=medium','--available=[]')
  assert.equal(unavailable.action,'blocked')
  assert.ok(unavailable.reasons.includes('no_safe_route'))
  assert.equal(unavailable.diagnostics.availableRoutes,0)
  const batch=f.run('smart','plan','explore','moderate','private','low','analysis',
    '--guided','--repetitive=8')
  assert.equal(batch.action,'blocked')
  assert.equal(batch.diagnostics.source,'work_units')
})

test('3.2.5 · protocollo automatico da hook e metadati fino a Smart start', t=>{
  const f=fixture(t)
  f.run('setup','apply','global','openai-only')
  f.run('set','global','smartDelegation.enabled','true')
  f.run('set','global','smartDelegation.activation','auto')
  f.run('smart','activate','auto','--scope','global','--permanent')
  const prompt=f.hook({hook_event_name:'UserPromptSubmit',session_id:'synthetic-chat',turn_id:'t325'})
    .hookSpecificOutput.additionalContext
  assert.match(prompt,/read_thread.*list_agent_models.*smart doctor/)
  const trace=prompt.match(/--trace=([a-f0-9]{16})/)[1]
  const runtime={threadId:'synthetic-chat',trace,model:'gpt-6.3-astra',reasoningEffort:'medium',
    capabilities:{canDelegate:true,canRead:true,parallel:2},catalog:{'gpt-6.2-sol':['medium','high']}}
  const run=(action,args=[],data=runtime)=>f.call(['smart',action,'--runtime=-','--trace='+trace,...args],
    {input:JSON.stringify(data)})
  const status=run('doctor')
  assert.equal(status.ready,true)
  assert.equal(status.automaticReady,true)
  assert.equal(status.threshold,1500)
  assert.equal(status.identity.status,'observed')
  assert.equal(status.provenance.catalog,'runtime')
  assert.deepEqual(status.issues,[])
  assert.doesNotMatch(JSON.stringify(status),/synthetic-chat/)
  assert.equal(f.run('smart','doctor','--json').ready,false)
  const args=['explore','simple','private','low','analysis','--guided','--context=6000','--request=req325']
  const plan=run('plan',args)
  assert.equal(plan.action,'delegate')
  assert.equal(plan.route.model,'gpt-6.2-sol')
  const denied=run('doctor',['--can-delegate=false','--parallel=0','--available=[]'])
  assert.deepEqual(denied.issues,['cannot_delegate','no_parallel_slot','no_eligible_route'])
  assert.equal(denied.provenance.canDelegate,'intersection')
  assert.equal(run('plan',[...args,'--can-delegate=false']).action,'blocked')
  assert.equal(run('doctor',[],{...runtime,reasoningEffort:null}).identity.status,'unknown')
  assert.throws(()=>run('doctor',[],{...runtime,threadId:'other'}),/chat diversa/)
  assert.throws(()=>run('plan',args,{...runtime,trace:'other'}),/turno diverso/)
  assert.throws(()=>run('doctor',[],{...runtime,permissions:{externalSend:true}}),/campi non ammessi/)
  assert.throws(()=>run('doctor',['--chat-model=gpt-6-luna']),/identità discordante/)
  const started=run('start',[...args,'--plan='+JSON.stringify(plan)])
  assert.equal(started.started,true)
  assert.equal(started.run.current.model,'gpt-6.2-sol')
})

test('3.2.5 · doctor in sola lettura distingue consenso, capacità e identità',t=>{
  const f=fixture(t)
  const before=existsSync(f.home)
  const info=f.run('smart','doctor')
  assert.equal(info.ready,false)
  assert.equal(info.automaticReady,false)
  assert.equal(info.provenance.identity,'missing')
  assert.equal(info.provenance.canDelegate,'default')
  assert.ok(info.issues.includes('unknown_identity'))
  assert.ok(info.issues.includes('no_eligible_route'))
  assert.equal(existsSync(f.home),before)
  assert.equal(existsSync(join(f.project,'.orchestrator','runs')),false)
  const manual=f.run('smart','doctor','--chat-provider=openai','--chat-model=gpt-6.3-astra','--chat-effort=medium')
  assert.equal(manual.provenance.identity,'arguments')
  assert.equal(manual.identity.status,'observed')
  assert.equal(manual.ready,false)
})

test('3.2.5 · PowerShell aggiorna il launcher originale e inoltra stdin a smart doctor',
  {skip:process.platform!=='win32'}, async t=>{
    const {shellCommands}=await import('./shell-commands.mjs')
    const f=fixture(t)
    const bin=join(f.base,'bin')
    mkdirSync(bin)
    const target=join(f.base,'resolver.mjs')
    writeFileSync(target,"process.argv.splice(2,1); await import("+JSON.stringify(new URL('./plugins/codex-orchestrator/cli.mjs',import.meta.url).href)+")")
    const alias=join(bin,'cxo.ps1')
    const legacy="\uFEFF# codex-orchestrator generated launcher\r\n& node '"+target.replaceAll("'","''")+"' --run @args\r\nexit $LASTEXITCODE\r\n"
    writeFileSync(alias,legacy)
    shellCommands({bin,target,path:bin})
    assert.match(readFileSync(alias,'utf8'),/ExpectingInput/)
    for (const name of ['cxo','codex-orchestrator']) {
      const file=join(bin,name+'.ps1')
      const args=['-NoProfile','-Command',`'{"threadId":"synthetic-chat","trace":"manual","model":"gpt-6.3-astra","reasoningEffort":"medium"}' | & '${file.replaceAll("'","''")}' smart doctor --runtime=- --trace=manual`]
      const r=spawnSync('pwsh.exe',args,{cwd:f.project,encoding:'utf8',
        env:{...process.env,CODEX_HOME:f.home,CODEX_THREAD_ID:'synthetic-chat'}})
      assert.equal(r.status,0,r.stderr)
      assert.equal(JSON.parse(r.stdout).identity.status,'observed')
    }
    writeFileSync(alias,legacy+'# personalizzato')
    shellCommands({bin,target,path:bin})
    assert.equal(readFileSync(alias,'utf8'),legacy+'# personalizzato')
  })

function host326(t) {
  const f=fixture(t)
  f.run('setup','apply','global','openai-only')
  f.run('set','global','smartDelegation.enabled','true')
  f.run('set','global','smartDelegation.activation','auto')
  f.run('smart','activate','auto','--scope','global','--permanent')
  const prompt=f.hook({hook_event_name:'UserPromptSubmit',session_id:'synthetic-chat',turn_id:'t326'})
    .hookSpecificOutput.additionalContext
  assert.match(prompt,/delega richiesta dalla skill/)
  const trace=prompt.match(/--trace=([a-f0-9]{16})/)[1]
  const runtime={threadId:'synthetic-chat',trace,model:'gpt-6.3-astra',reasoningEffort:'medium',
    delegation:{toolAvailable:true,authorized:true},
    capabilities:{parallel:1,canReview:true,canIsolate:true},
    catalog:{'gpt-6.3-astra':['medium','high','xhigh']}}
  const run=(action,...extra)=>f.call(['smart',action,'--runtime=-','--trace='+trace,...extra],
    {input:JSON.stringify(runtime)})
  const plan=(...flags)=>run('plan','review','moderate','private','medium','analysis','--guided',
    '--context=8000','--overhead=400','--report=600','--verify=500',...flags)
  return {f,runtime,run,plan,prompt}
}

for (const [authorized,full,expected] of [
  [false,false,'policy_denied'],[true,false,'no_safe_route'],
  [false,true,'policy_denied'],[true,true,'delegate'],
]) {
  test(`3.2.6 · delega autorizzata=${authorized}, catalogo completo=${full} → ${expected}`,t=>{
    const {runtime,run,plan}=host326(t)
    runtime.delegation.authorized=authorized
    if (full) Object.assign(runtime.catalog,{'gpt-6.2-sol':['medium','high','xhigh'],'gpt-6-luna':['low','medium']})
    const doctor=run('doctor')
    assert.equal(doctor.activation.grants.global.permanent,true)
    assert.equal(doctor.delegation.toolAvailable,true)
    assert.equal(doctor.delegation.authorized,authorized)
    assert.equal(doctor.delegation.parallel,1)
    assert.equal(doctor.issues.includes('delegation_denied'),!authorized)
    assert.equal(doctor.issues.includes('no_parallel_slot'),false)
    assert.equal(doctor.catalog.warnings.includes('supervisor_only_catalog'),!full)
    assert.equal(doctor.catalog.warnings.includes('incomplete_catalog'),!full)
    if (!full) assert.ok(doctor.catalog.missingModels.includes('openai/gpt-6.2-sol'))
    const result=plan()
    assert.equal(result.threshold,1500)
    assert.equal(result.diagnostics.net,6500)
    assert.equal(result.diagnostics.catalog.warnings.includes('supervisor_only_catalog'),!full)
    if (expected==='delegate') {
      assert.equal(doctor.automaticReady,true)
      assert.equal(result.action,'delegate')
      assert.deepEqual(result.route,{provider:'openai',model:'gpt-6.2-sol',effort:'xhigh'})
    } else {
      assert.equal(result.action,'blocked')
      assert.deepEqual(result.reasons,[expected])
    }
  })
}

test('3.2.6 · slot ignoti, zero, diniego esplicito, strumento assente e dati parziali',t=>{
  const {runtime,run,plan}=host326(t)
  runtime.catalog['gpt-6.2-sol']=['xhigh']
  runtime.capabilities.parallel=null
  const unknown=run('doctor')
  assert.equal(unknown.capabilities.parallel,null)
  assert.deepEqual(unknown.issues,['parallel_unknown'])
  assert.equal(unknown.automaticReady,false)
  assert.equal(plan().action,'blocked')
  runtime.capabilities.parallel=0
  assert.deepEqual(run('doctor').issues,['no_parallel_slot'])
  runtime.capabilities.parallel=1
  assert.equal(plan('--can-delegate=false').action,'blocked')
  assert.equal(run('doctor','--can-delegate=false').automaticReady,false)
  runtime.delegation.toolAvailable=false
  assert.deepEqual(run('doctor').issues,['tool_unavailable'])
  assert.equal(plan().action,'blocked')
  runtime.delegation={toolAvailable:true}
  assert.deepEqual(run('doctor').issues,['authorization_unknown'])
  assert.equal(plan().action,'blocked')
  runtime.delegation.authorized='yes'
  assert.throws(()=>run('doctor'),/non valida/)
})

test('3.2.7 · v3 offline, dalla decisione al run nativo e alla chiusura dell’audit',t=>{
  const {f,runtime,run}=host326(t)
  Object.assign(runtime.catalog,{'gpt-6.2-sol':['medium','high','xhigh'],'gpt-6-luna':['low','medium']})
  const task=['review','moderate','private','medium','analysis']
  const args=[...task,'--guided','--files=10','--request=req327','--unit=U1','--review-loop']
  assert.equal(run('doctor').automaticReady,true)
  const plan=run('plan',...args)
  assert.equal(plan.action,'delegate')
  assert.equal(plan.diagnostics.net,6500)
  assert.deepEqual(plan.route,{provider:'openai',model:'gpt-6.2-sol',effort:'xhigh'})
  saveSettings({sources:{smart:true}},f.home)
  assert.equal(f.run('plan',...task).initialLevel,4)
  const review=(action,body,...extra)=>f.call(['review-loop',action,'audit327',...extra],
    {input:JSON.stringify(body)})
  let s=review('start',undefined,'--criteria=ECON','--audit').snapshot
  const send=(type,data={})=>{
    const result=review('submit',{type,commandId:'cmd'+s.campaignRev,expectedRev:s.campaignRev,...data},
      '--available='+JSON.stringify(runtime.catalog))
    s=result.snapshot
    return result
  }
  const reviewedVersion=send('snapshot_sealed').snapshot.version
  send('tests_completed',{version:reviewedVersion,round:1,proofRef:'synthetic'})
  const runId='11111111-1111-4111-8111-111111111111'
  const link={runId,unitId:'U1',phase:'review',round:1,fixPass:0,findingIds:[]}
  assert.equal(send('run_linked',link).delegate,false)
  assert.equal(review('next').actions[0].type,'worker_reserved')
  const startArgs=[...args,'--run=22222222-2222-4222-8222-222222222222','--plan='+JSON.stringify(plan)]
  const start=run('start',...startArgs)
  assert.equal(start.started,true)
  assert.equal(start.nextAction,'worker_reserved')
  assert.equal(plan.diagnostics.reviewWorkflow,'review-loop')
  const state=f.run('state',start.runRef)
  assert.equal(state.initialLevel,4)
  assert.deepEqual(state.current,{model:plan.route.model,effort:plan.route.effort})
  assert.deepEqual(s.runs[0].route,{...plan.route,level:4})
  const usage={kind:'measured',tokens:100,currency:'EUR',cost:0}
  const reservationId='res327'
  const reserve={...link,reservationId,estimate:usage,expectedRev:s.campaignRev,commandId:'reserve327'}
  assert.equal(send('worker_reserved',reserve).delegate,true)
  assert.equal(send('worker_reserved',reserve).delegate,false)
  assert.equal(run('start',...startArgs).replayed.run,true)
  const ref='--run='+start.runRef
  assert.equal(f.run('smart','spawned','--request=req327',ref).recorded,true)
  send('worker_finished',{runId,reservationId,usage,outcome:'delivered',workerThread:'synthetic-reviewer'})
  send('review_submitted',{reviewRunId:runId,round:1,reviewedVersion,findingIds:[],
    coverage:[{cellId:'ECON',status:'pass',proofRef:'synthetic'}]})
  send('run_closed',{runId,outcome:'verified',findingIds:[]})
  assert.equal(f.run('state',runId).action,'verified')
  const completed=f.run('smart','complete','--request=req327',ref,'--outcome=verified',
    '--model=gpt-6.2-sol','--effort=xhigh','--report=300','--evidence=2')
  assert.equal(completed.engine.action,'verified')
  assert.equal(completed.budget.used.activeWorkers,0)
  send('triaged',{reviewedVersion,findingIds:[]})
  send('final_checked',{reviewedVersion,passed:true,proofRef:'synthetic'})
  send('closed',{reviewedVersion,outcome:'accepted',reason:'complete'})
  assert.equal(review('report').snapshot.state,'accepted')
})

for (const setup of ['daily','flash-first','astra-only','deepseek-only']) {
  test('3.2.7 · piano ordinario, Smart e stato coincidono con '+setup,t=>{
    const f=fixture(t)
    const applied=f.run('setup','apply','global',setup)
    if(setup==='deepseek-only') {
      assert.equal(applied.projectRequirements.supervisorApprovalRequired,true)
      assert.equal(applied.projectRequirements.supervisor,flashModel)
      f.run('supervisor','approve',flashModel,'--allow-context')
      assert.equal(f.run('setup','current').supervisorApprovalRequired,false)
    } else assert.equal(applied.projectRequirements?.supervisorApprovalRequired ?? false,false)
    f.run('set','global','smartDelegation.enabled','true')
    f.run('set','global','smartDelegation.activation','auto')
    f.run('smart','activate','auto','--scope','global','--permanent')
    const host=dailyHost()
    if(setup==='deepseek-only') host.chat.route=host.chat.configuredRoute={provider:'deepseek',model:'deepseek-v4.1-flash',effort:'max'}
    for(const effort of ['medium','high','xhigh'])
      host.routes.push({provider:'openai',model:supervisorRoute.model,effort,status:'available'})
    const input=smartInput({role:'review',operation:'review',independent:true,category:'analysis',
      complexity:2,uncertainty:1})
    const native=f.run('plan','review','2','1','1','analysis').routes[0]
    const args=['--input='+JSON.stringify({input,host})]
    const plan=f.run('smart','plan',...args)
    assert.equal(plan.action,'delegate',JSON.stringify(plan.reasons))
    const result=f.run('smart','start',...args,'--plan='+JSON.stringify(plan))
    assert.equal(result.started,true)
    assert.deepEqual(f.run('state',result.runRef).current,native)
    assert.equal(native.model,plan.route.provider==='openai'?plan.route.model:plan.route.provider+'/'+plan.route.model)
    assert.equal(native.effort,plan.route.effort)
  })
}

test('3.2.7 · ogni unità split usa il piano del proprio ruolo',t=>{
  const f=fixture(t)
  f.run('setup','apply','project','daily')
  const input=smartInput({role:'explore',complexity:3,requestedAction:'split'})
  const args=['--input='+JSON.stringify({input,host:dailyHost()})]
  const plan=f.run('smart','plan',...args)
  assert.equal(plan.action,'split')
  const workers=plan.units.filter(u=>u.kind==='worker')
  assert.equal(workers.length,2)
  for(const u of workers) {
    const native=f.run('plan',u.role,String(u.complexity),String(u.risk),String(u.uncertainty),u.category)
    const result=f.run('smart','start',...args,'--unit='+u.unitId,'--plan='+JSON.stringify(plan))
    assert.deepEqual(result.run.current,native.routes[0])
    assert.equal(result.run.current.effort,u.route.effort)
  }
})

for (const independent of [false,true]) {
  test('3.2.8 · v4 senza campagna, quattro file, indipendente='+independent,t=>{
    const {f,run,runtime,prompt:reminder}=host326(t)
    saveSettings({sources:{smart:true}},f.home)
    Object.assign(runtime.catalog,{'gpt-6.2-sol':['medium','high','xhigh'],'gpt-6-luna':['low','medium']})
    assert.match(reminder,/smart start senza review-loop/)
    assert.equal(run('doctor').automaticReady,true)
    const args=['review','moderate','private','medium','analysis','--guided','--files=4',
      ...(independent?['--independent','--readonly']:[])]
    const plan=run('plan',...args)
    assert.equal(plan.action,'delegate')
    assert.equal(plan.diagnostics.reviewWorkflow,'standalone')
    assert.equal(plan.diagnostics.net,1700)
    assert.equal(plan.threshold,1500)
    assert.deepEqual(plan.route,{provider:'openai',model:'gpt-6.2-sol',effort:'xhigh'})
    const start=()=>run('start',...args,'--plan='+JSON.stringify(plan))
    const result=start()
    assert.equal(result.started,true)
    assert.equal(result.reviewWorkflow,'standalone')
    assert.equal(result.nextAction,'spawn_agent')
    assert.equal(result.budget.used.activeWorkers,1)
    assert.equal(result.run.reviewLink,undefined)
    assert.deepEqual(result.run.current,{model:'gpt-6.2-sol',effort:'xhigh'})
    assert.equal(start().nextAction,'replay')
    // Conferma dell’host simulata nel solo CODEX_HOME temporaneo.
    const ref=['--request='+result.event.requestGroupId,'--run='+result.runRef]
    assert.equal(f.run('smart','spawned',...ref).recorded,true)
    const done=f.run('smart','complete',...ref,'--outcome=verified','--model=gpt-6.2-sol',
      '--effort=xhigh','--report=20','--evidence=1')
    assert.equal(done.engine.action,'verified')
    assert.equal(done.budget.used.activeWorkers,0)
    assert.equal(existsSync(join(f.home,'orchestrator','review-loops')),false)
    assert.deepEqual(f.run('review-loop','list'),[])
  })
}

test('3.2.8 · il divieto esplicito impedisce anche la review singola',t=>{
  const {runtime,run}=host326(t)
  runtime.catalog['gpt-6.2-sol']=['xhigh']
  const result=run('start','review','moderate','private','medium','analysis','--guided',
    '--files=4','--independent','--readonly','--no-delegate')
  assert.equal(result.started,false)
  assert.equal(result.nextAction,undefined)
  assert.equal(result.decision.action,'blocked')
})

for (const [preset,profile] of [['daily','Adaptive'],['flash-first','Adaptive'],['deepseek-only','Adaptive'],
  ...['Economy','Balanced','Performance','Adaptive'].map(profile=>['openai-only',profile])]) {
  test('3.2.9 · hook e review Smart con '+preset+' / '+profile,t=>{
    const f=fixture(t)
    const applied=f.run('setup','apply','global',preset)
    if(preset==='deepseek-only') {
      assert.equal(applied.projectRequirements.supervisorApprovalRequired,true)
      assert.throws(()=>f.run('plan','review','moderate','private','medium','analysis'),/Consenso/)
      f.run('supervisor','approve',flashModel,'--allow-context')
    }
    if(profile!=='Adaptive') f.run('set','global','profile',profile)
    f.run('set','global','smartDelegation.enabled','true')
    f.run('set','global','smartDelegation.activation','auto')
    f.run('smart','activate','auto','--scope','global','--permanent')
    assert.equal(f.run('setup','verify').hookTrust.status,'unknown')
    const hook=f.hook({hook_event_name:'UserPromptSubmit',session_id:'synthetic-chat',turn_id:'t329'})
    const trace=hook.hookSpecificOutput.additionalContext.match(/--trace=([a-f0-9]{16})/)[1]
    const efforts=['low','medium','high','xhigh','max']
    const runtime={threadId:'synthetic-chat',trace,model:'gpt-6.3-astra',reasoningEffort:'medium',
      delegation:{toolAvailable:true,authorized:true},capabilities:{parallel:1,canReview:true,canIsolate:true},
      catalog:{'gpt-6.3-astra':efforts,'gpt-6.2-sol':efforts,'gpt-6-luna':efforts,
        [flashModel]:['low','high','max']}}
    if(preset==='deepseek-only') {
      runtime.model=flashModel
      runtime.reasoningEffort='max'
      runtime.catalog={[flashModel]:['low','high','max']}
    }
    const run=(action,...args)=>f.call(['smart',action,'--runtime=-','--trace='+trace,...args],
      {input:JSON.stringify(runtime)})
    const doctor=run('doctor')
    assert.equal(doctor.hookTrust.trusted,null)
    assert.equal(doctor.hookTrust.observedThisTurn,true)
    assert.equal(doctor.automaticReady,true,JSON.stringify(doctor.issues))
    const args=['review','moderate','private','medium','analysis','--guided','--files=4','--independent','--readonly']
    const plan=run('plan',...args)
    assert.equal(plan.action,'delegate',JSON.stringify(plan.reasons))
    const started=run('start',...args,'--plan='+JSON.stringify(plan))
    assert.equal(started.nextAction,'spawn_agent')
    const expected=f.run('plan',...args.slice(0,5))
    assert.equal(expected.profile,profile)
    assert.deepEqual(started.run.current,expected.routes[0])
    if(preset!=='openai-only') assert.deepEqual(started.run.current,{model:flashModel,effort:'max'})
    const {model,effort}=started.run.current
    const ref=['--request='+started.event.requestGroupId,'--run='+started.runRef]
    saveSettings({sources:{smart:true}},f.home)
    assert.equal(f.run('smart','spawned',...ref).recorded,true)
    const result=f.run('smart','complete',...ref,'--outcome=verified','--model='+model,'--effort='+effort,
      '--report=30','--evidence=1')
    assert.equal(result.engine.action,'verified')
    assert.equal(result.budget.used.activeWorkers,0)
    f.hook({hook_event_name:'UserPromptSubmit',session_id:'synthetic-chat',turn_id:'next'})
    const stale=run('doctor')
    assert.equal(stale.hookTrust.observedThisTurn,false)
    assert.equal(stale.automaticReady,false)
  })
}

test('3.2.10 · tutti i preset sullo stesso archivio, turni distinti e replay',async t=>{
  const f=fixture(t)
  const presets=f.run('setup','presets').presets
  // Catalogo sintetico per gli esempi con provider opzionali o aziendali.
  for(const id of ['opencode-free/deepseek-v4.1-flash-free','opencode-go/glm-5.3-flash',
    'opencode-go/kimi-k3','azienda/worker']) f.run('model','add',id,'low,high,max')
  const first=['openai-only','daily','flash-first','deepseek-only']
  const order=[...first,...presets.map(p=>p.name).filter(name=>!first.includes(name))]
  const requests=new Set(), runs=new Set()
  saveSettings({sources:{smart:true}},f.home)
  for(const [index,name] of order.entries()) await t.test(name,()=>{
    const risk=index<4?'private':'public'
    const args=['review','moderate',risk,'medium','analysis','--guided','--files=4','--independent','--readonly']
    const preset=presets.find(p=>p.name===name)
    const supervisor=preset.supervisor==='follow-chat'?supervisorRoute:preset.supervisor
    f.run('setup','apply','global',name)
    if(supervisor.model.includes('/')) f.run('supervisor','approve',supervisor.model,'--allow-context')
    f.run('set','global','smartDelegation.enabled','true')
    f.run('set','global','smartDelegation.activation','auto')
    if(!index) f.run('smart','activate','auto','--scope','global','--permanent')
    const threadId=index===0?'chat-sol':'chat-daily'
    const call=(cmd,input)=>f.call(cmd,{threadId,input})
    const hook=f.hook({hook_event_name:'UserPromptSubmit',session_id:threadId,turn_id:'t'+index},{threadId})
    const trace=hook.hookSpecificOutput.additionalContext.match(/--trace=([a-f0-9]{16})/)[1]
    const models=['gpt-6.3-astra','gpt-6.2-sol','gpt-6-luna',...preset.externalModels]
    const runtime={threadId,trace,model:supervisor.model,reasoningEffort:supervisor.effort,
      delegation:{toolAvailable:true,authorized:true},capabilities:{parallel:1,canReview:true,canIsolate:true},
      catalog:Object.fromEntries(models.map(m=>[m,m.includes('/')?['low','high','max']:['low','medium','high','xhigh','max']]))}
    const smart=(action,...flags)=>call(['smart',action,'--runtime=-','--trace='+trace,...flags],JSON.stringify(runtime))
    const doctor=smart('doctor')
    assert.equal(doctor.automaticReady,true,JSON.stringify(doctor.issues))
    const plan=smart('plan',...args)
    assert.equal(plan.action,'delegate',JSON.stringify(plan.reasons))
    const start=()=>smart('start',...args)
    const started=start()
    assert.equal(started.nextAction,'spawn_agent')
    const {requestGroupId,decisionId}=started.event
    assert.ok(!requests.has(requestGroupId) && !runs.has(started.runRef))
    requests.add(requestGroupId)
    runs.add(started.runRef)
    const {model,effort}=started.run.current
    assert.deepEqual(started.run.current,call(['plan',...args.slice(0,5)]).routes[0])
    if(index===0) assert.equal(model,'gpt-6.2-sol')
    if(index>0 && index<4) assert.equal(model,flashModel)
    if(index<4) {
      const replay=start()
      assert.equal(replay.nextAction,'replay')
      assert.equal(replay.runRef,started.runRef)
      assert.equal(replay.event.decisionId,decisionId)
      assert.deepEqual(replay.budget.used,started.budget.used)
    }
    const ref=['--request='+requestGroupId,'--run='+started.runRef,'--trace='+trace]
    assert.equal(call(['smart','spawned',...ref]).recorded,true)
    const done=call(['smart','complete',...ref,'--outcome=verified','--model='+model,'--effort='+effort,
      '--report=30','--evidence=1'])
    assert.equal(done.engine.action,'verified')
    assert.equal(done.budget.used.activeWorkers,0)
  })
  assert.equal(requests.size,presets.length)
})

test('3.2.10 · stessa traccia in chat diverse, richiesta esplicita e archivio precedente',t=>{
  const f=fixture(t)
  f.run('setup','apply','global','openai-only')
  f.run('set','global','smartDelegation.enabled','true')
  const record=(threadId,trace,...extra)=>f.call(['smart','record','explore','simple','private','low',
    'analysis','--guided','--context=400','--trace='+trace,...extra],{threadId})
  const trace='1234567890abcdef'
  assert.equal(f.run('smart','status','--trace='+trace).enabled,true)
  assert.throws(()=>f.run('smart','status','--unexpected=1'),/--trace/)
  const legacy=record('one',trace,'--request=request_plan')
  assert.equal(legacy.event.requestGroupId,'request_plan')
  const a=record('one',trace)
  const b=record('two',trace)
  const c=record('one','1234567890abcdee')
  for(const key of ['requestGroupId','decisionId','eventId']) {
    assert.equal(new Set([legacy,a,b,c].map(x=>x.event[key])).size,4)
  }
  assert.equal(record('one',trace).replayed,true)
  assert.equal(record('one',trace,'--request=request_plan').replayed,true)
})

function canWriteProbe(dir) {
  const probe = join(dir, `.cxo-test-probe-${process.pid}-${randomUUID()}.tmp`)
  try {
    const fd = fs.openSync(probe, 'wx')
    fs.closeSync(fd)
    return true
  } catch (error) {
    if (['EACCES', 'EPERM', 'EROFS'].includes(error?.code)) return false
    return true
  } finally {
    try { fs.rmSync(probe, { force: true }) } catch { /* best effort */ }
  }
}

function denyDirWrite(dir) {
  if (process.platform === 'win32') {
    const user = userInfo().username
    const deny = spawnSync('icacls', [dir, '/deny', `${user}:(OI)(CI)(W)`], {
      encoding: 'utf8',
      windowsHide: true,
    })
    if (deny.status === 0 && !canWriteProbe(dir)) {
      return {
        mode: 'acl',
        restore: () => {
          spawnSync('icacls', [dir, '/remove:d', user], {
            encoding: 'utf8',
            windowsHide: true,
          })
        },
      }
    }
    if (deny.status === 0) {
      spawnSync('icacls', [dir, '/remove:d', user], {
        encoding: 'utf8',
        windowsHide: true,
      })
    }
  }
  const previous = statSync(dir).mode
  chmodSync(dir, 0o555)
  return {
    mode: 'chmod',
    restore: () => chmodSync(dir, previous),
  }
}

test('3.2.11 · Daily in sandbox Windows con CODEX_HOME in sola lettura: doctor, plan, start, replay, spawned e complete', t => {
  const f = fixture(t)
  f.run('setup', 'apply', 'global', 'daily')
  f.run('set', 'global', 'smartDelegation.enabled', 'true')
  f.run('set', 'global', 'smartDelegation.activation', 'auto')
  f.run('smart', 'activate', 'auto', '--scope', 'global', '--permanent')
  saveSettings({ sources: { smart: true } }, f.home)

  const lockDirs = [
    f.home,
    join(f.home, 'orchestrator'),
    join(f.home, 'orchestrator', 'smart'),
  ].filter(existsSync)
  const locks = lockDirs.map(denyDirWrite)
  if (process.platform === 'win32' && locks.some(lock => lock.mode !== 'acl')) {
    t.diagnostic('ACL deny di icacls non applicabile nella sandbox corrente: verifica eseguita con attributo di sola lettura (chmod 0o555)')
  }
  let homeRestored = false
  const restoreHome = () => {
    if (homeRestored) return
    homeRestored = true
    for (const lock of [...locks].reverse()) lock.restore()
  }
  t.after(restoreHome)

  const hook = f.hook({ hook_event_name: 'UserPromptSubmit', session_id: 'synthetic-chat', turn_id: 't3211' })
  const trace = hook.hookSpecificOutput.additionalContext.match(/--trace=([a-f0-9]{16})/)[1]
  const runtime = {
    threadId: 'synthetic-chat',
    trace,
    model: supervisorRoute.model,
    reasoningEffort: supervisorRoute.effort,
    delegation: { toolAvailable: true, authorized: true },
    capabilities: { parallel: 1, canReview: true, canIsolate: true },
    catalog: {
      'gpt-6.3-astra': ['low', 'medium', 'high', 'xhigh'],
      [flashModel]: ['low', 'high', 'max'],
    },
  }
  const run = (action, ...extra) => f.call(
    ['smart', action, '--runtime=-', '--trace=' + trace, ...extra],
    { input: JSON.stringify(runtime) },
  )

  const doctor = run('doctor')
  assert.equal(doctor.storage.primary, 'read_only')
  assert.equal(doctor.storage.fallback, 'writable')
  assert.equal(doctor.storage.mode, 'workspace_fallback')
  assert.equal(doctor.storage.writable, true)
  assert.equal(doctor.hookTrust.observedThisTurn, true)
  assert.equal(doctor.automaticReady, true, JSON.stringify(doctor.issues))

  const args = ['review', 'moderate', 'private', 'medium', 'analysis', '--guided', '--files=4', '--independent', '--readonly']
  const plan = run('plan', ...args)
  assert.equal(plan.action, 'delegate', JSON.stringify(plan.reasons))
  assert.deepEqual(plan.route, { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'max' })

  // Riordina le chiavi del piano per verificare la robustezza di isDeepStrictEqual.
  const { diagnostics: _ignored, ...planOnly } = plan
  const reorderedPlan = Object.fromEntries(Object.entries(planOnly).reverse())
  const started = run('start', ...args, '--plan=' + JSON.stringify(reorderedPlan))
  assert.equal(started.started, true)
  assert.equal(started.nextAction, 'spawn_agent')
  assert.equal(started.storageMode, 'workspace_fallback')
  assert.deepEqual(started.run.current, { model: flashModel, effort: 'max' })

  const replay = run('start', ...args, '--plan=' + JSON.stringify(reorderedPlan))
  assert.equal(replay.nextAction, 'replay')
  assert.equal(replay.runRef, started.runRef)
  assert.equal(replay.budget.used.activeWorkers, 1)

  const ref = ['--request=' + started.event.requestGroupId, '--run=' + started.runRef, '--trace=' + trace]
  const spawned = f.run('smart', 'spawned', ...ref)
  assert.equal(spawned.recorded, locks.every(lock => lock.mode === 'acl') ? false : spawned.recorded)
  assert.equal(typeof spawned.recorded, 'boolean')

  const done = f.run(
    'smart', 'complete', ...ref,
    '--outcome=verified', '--model=' + flashModel, '--effort=max', '--report=30', '--evidence=1',
  )
  assert.equal(done.engine.action, 'verified')
  assert.equal(done.budget.used.activeWorkers, 0)

  // Caso negativo: anche il workspace non scrivibile → storage_unwritable.
  const runsDir = join(f.project, '.orchestrator', 'runs')
  const runsLockDirs = [runsDir, join(runsDir, 'smart')].filter(existsSync)
  const runsLocks = runsLockDirs.map(denyDirWrite)
  let runsRestored = false
  const restoreRuns = () => {
    if (runsRestored) return
    runsRestored = true
    for (const lock of [...runsLocks].reverse()) lock.restore()
  }
  t.after(restoreRuns)

  const unwritableDoctor = run('doctor')
  assert.equal(unwritableDoctor.storage.writable, false)
  assert.equal(unwritableDoctor.storage.mode, 'unavailable')
  assert.equal(unwritableDoctor.ready, false)
  assert.equal(unwritableDoctor.automaticReady, false)
  assert.ok(unwritableDoctor.issues.includes('storage_unwritable'))

  restoreRuns()
  restoreHome()
})
