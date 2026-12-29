import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { dirname, join } from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'

import {
  appendSmartEvent,
  inspectSmartStorage,
  readSmartState,
  reconcileSmartState,
  reserveWorker
} from './plugins/codex-orchestrator/smart/store.mjs'
import {
  validateBudgetSnapshot,
  validateSmartEventStream
} from './plugins/codex-orchestrator/smart/contracts.mjs'

const fixture = name => JSON.parse(fs.readFileSync(
  new URL(`./fixtures/smart-delegation/${name}`, import.meta.url),
  'utf8'
))

const actions = fixture('actions.json')
const eventFixtures = fixture('events.json')
const directStream = eventFixtures.streams.find(row => row.name === 'direct_terminal').events
const delegateStream = eventFixtures.streams.find(row => row.name === 'delegate_with_reconciliation').events
const splitStream = eventFixtures.streams.find(row => row.name === 'split_with_independent_review_link').events
const baseReservation = actions.reservations[0]
const storeUrl = new URL('./plugins/codex-orchestrator/smart/store.mjs', import.meta.url)

const clone = value => structuredClone(value)

function sandbox(t, requestGroupId = 'req_synthetic_1') {
  const root = fs.mkdtempSync(join(os.tmpdir(), 'cxo-smart-store-'))
  t.after(() => fs.rmSync(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 20
  }))
  const codexHome = join(root, 'codex-home')
  const outside = join(root, 'outside')
  fs.mkdirSync(outside)
  const projectKey = 'proj_synthetic'
  const paths = {
    stateFile: join(codexHome, 'orchestrator', 'smart', 'state', projectKey, `${requestGroupId}.json`),
    eventFile: join(codexHome, 'orchestrator', 'smart', 'events', projectKey, `${requestGroupId}.jsonl`),
    lockRoot: join(codexHome, 'orchestrator', 'smart', 'locks', projectKey)
  }
  return {
    root,
    codexHome,
    outside,
    projectKey,
    requestGroupId,
    paths,
    state: () => readSmartState({ codexHome, projectKey, requestGroupId })
  }
}

function limits(overrides = {}) {
  return {
    maxWorkersPerRequest: 2,
    maxDispatchWaves: 1,
    parallel: 2,
    hostParallel: 2,
    ...overrides
  }
}

function reservation(requestGroupId, decisionId, unitId, runRef, overrides = {}) {
  return {
    ...clone(baseReservation),
    reservationId: `res_${runRef}`,
    decisionId,
    requestGroupId,
    unitId,
    runRef,
    ...overrides
  }
}

function decidedEvent(decisionId, requestGroupId, template, overrides = {}) {
  const event = clone(template)
  event.decisionId = decisionId
  event.requestGroupId = requestGroupId
  event.eventId = `${decisionId}-E1`
  return { ...event, ...overrides }
}

function delegateRoot(requestGroupId, decisionId = 'dec_delegate_1', at = '2026-12-20T10:00:00Z') {
  return decidedEvent(decisionId, requestGroupId, delegateStream[0], {
    at,
    supervisorRef: 'sup_synthetic'
  })
}

function linkedEvent(requestGroupId, decisionId, reservation, overrides = {}) {
  const { revision = 2, ...rest } = overrides
  const event = clone(delegateStream[1])
  return {
    ...event,
    decisionId,
    requestGroupId,
    eventId: `${decisionId}-E${revision}`,
    revision,
    runRef: reservation.runRef,
    unitId: reservation.unitId,
    reservationId: reservation.reservationId,
    route: clone(reservation.route),
    reportTokenLimit: reservation.reportTokenLimit,
    supervisorRef: 'sup_synthetic',
    ...rest
  }
}

function finishedEvent(requestGroupId, decisionId, reservation, overrides = {}) {
  const { revision = 3, ...rest } = overrides
  const event = clone(delegateStream[2])
  return {
    ...event,
    decisionId,
    requestGroupId,
    eventId: `${decisionId}-E${revision}`,
    revision,
    runRef: reservation.runRef,
    reservationId: reservation.reservationId,
    supervisorRef: 'sup_synthetic',
    ...rest
  }
}

function runChild(script, arg) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script, JSON.stringify(arg)], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', chunk => { stdout += chunk })
    child.stderr.on('data', chunk => { stderr += chunk })
    child.on('error', reject)
    child.on('close', code => resolve({ code, stdout, stderr, pid: child.pid }))
  })
}

async function runReservationChild(input) {
  const script = `
    import { reserveWorker } from ${JSON.stringify(storeUrl.href)}
    const input = JSON.parse(process.argv[1])
    try {
      const result = reserveWorker(input)
      console.log(JSON.stringify({ ok: true, replayed: result.replayed, budget: result.budget }))
    } catch (error) {
      console.log(JSON.stringify({ ok: false, code: error?.code ?? null, storage: error?.storage ?? null }))
      process.exitCode = 2
    }
  `
  const result = await runChild(script, input)
  const payload = JSON.parse(result.stdout.trim())
  return { ...result, payload }
}

test('stato vuoto: lettura senza effetti collaterali e snapshot di budget valido', t => {
  const env = sandbox(t)
  const state = env.state()
  assert.deepEqual(state, {
    events: [],
    budget: {
      schemaVersion: 1,
      requestGroupId: env.requestGroupId,
      limits: {
        maxWorkersPerRequest: 2,
        maxDispatchWaves: 1,
        parallel: 1,
        hostParallel: 1
      },
      used: {
        reservedWorkers: 0,
        startedWorkers: 0,
        activeWorkers: 0,
        wavesStarted: 0
      },
      storage: 'writable'
    },
    revision: 0
  })
  validateBudgetSnapshot(state.budget)
  assert.equal(fs.existsSync(env.codexHome), false)
})

test('registro append-only: replay idempotente, conflitto, ordine e più decisioni', t => {
  const env = sandbox(t, directStream[0].requestGroupId)
  const opts = {
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    requestGroupId: env.requestGroupId
  }
  const first = appendSmartEvent({ ...opts, event: directStream[0] })
  assert.equal(first.replayed, false)
  assert.equal(first.revision, 1)
  assert.deepEqual(first.events, [directStream[0]])
  assert.equal(first.budget.used.reservedWorkers, 0)
  assert.equal(fs.existsSync(join(env.codexHome, 'orchestrator', 'analytics')), false)
  const firstBytes = fs.readFileSync(env.paths.eventFile)

  const replay = appendSmartEvent({ ...opts, event: clone(directStream[0]) })
  assert.deepEqual(replay, { ...first, replayed: true })
  assert.deepEqual(fs.readFileSync(env.paths.eventFile), firstBytes)

  const changed = clone(directStream[0])
  changed.at = '2026-12-20T09:00:01Z'
  assert.throws(() => appendSmartEvent({ ...opts, event: changed }), { code: 'EVENT_CONFLICT' })
  assert.deepEqual(fs.readFileSync(env.paths.eventFile), firstBytes)

  const withPrompt = { ...clone(directStream[0]), prompt: 'testo sintetico privato' }
  assert.throws(() => appendSmartEvent({ ...opts, event: withPrompt }), { code: 'UNKNOWN_FIELD' })
  assert.deepEqual(fs.readFileSync(env.paths.eventFile), firstBytes)

  const secondDecision = delegateRoot(
    env.requestGroupId,
    'dec_second_synthetic',
    '2026-12-20T10:00:00Z'
  )
  const second = appendSmartEvent({ ...opts, event: secondDecision })
  assert.equal(second.replayed, false)
  assert.equal(second.revision, 2)
  assert.equal(second.events.length, 2)
  const logAfterSecond = fs.readFileSync(env.paths.eventFile)
  assert.ok(logAfterSecond.subarray(0, firstBytes.length).equals(firstBytes))
  assert.equal(logAfterSecond.toString('utf8').trim().split('\n').length, 2)

  const terminalAttempt = linkedEvent(
    env.requestGroupId,
    directStream[0].decisionId,
    reservation(
      env.requestGroupId,
      directStream[0].decisionId,
      'unit_terminal',
      'run_terminal'
    ),
    {
      revision: 2,
      at: '2026-12-20T09:00:02Z',
      supervisorRef: directStream[0].supervisorRef
    }
  )
  assert.throws(
    () => appendSmartEvent({ ...opts, event: terminalAttempt }),
    { code: 'TERMINAL_DECISION' }
  )
  assert.deepEqual(fs.readFileSync(env.paths.eventFile), logAfterSecond)

  const stale = linkedEvent(
    env.requestGroupId,
    secondDecision.decisionId,
    reservation(
      env.requestGroupId,
      secondDecision.decisionId,
      'unit_second',
      'run_second'
    ),
    { revision: 3, at: '2026-12-20T10:00:02Z' }
  )
  assert.throws(() => appendSmartEvent({ ...opts, event: stale }), { code: 'STALE_REVISION' })
  assert.deepEqual(fs.readFileSync(env.paths.eventFile), logAfterSecond)

  const reread = env.state()
  assert.equal(reread.revision, 2)
  assert.deepEqual(reread.events, [directStream[0], secondDecision])
})

test('prenotazione prima dell’avvio, replay, avvio, esito e riconciliazione tardiva', t => {
  const env = sandbox(t, 'req_delegate_1')
  const opts = {
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    requestGroupId: env.requestGroupId
  }
  appendSmartEvent({ ...opts, event: delegateStream[0] })
  const reservation1 = reservation(
    env.requestGroupId,
    delegateStream[0].decisionId,
    delegateStream[1].unitId,
    delegateStream[1].runRef,
    { reservationId: delegateStream[1].reservationId }
  )
  const first = reserveWorker({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    reservation: reservation1,
    limits: limits()
  })
  assert.equal(first.replayed, false)
  assert.deepEqual(first.budget.used, {
    reservedWorkers: 1,
    startedWorkers: 0,
    activeWorkers: 0,
    wavesStarted: 1
  })
  validateBudgetSnapshot(first.budget)
  const stateBytes = fs.readFileSync(env.paths.stateFile)

  const replay = reserveWorker({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    reservation: clone(reservation1),
    limits: limits({ maxWorkersPerRequest: 8 })
  })
  assert.equal(replay.replayed, true)
  assert.deepEqual(replay.reservation, reservation1)
  assert.deepEqual(replay.budget, first.budget)
  assert.deepEqual(fs.readFileSync(env.paths.stateFile), stateBytes)

  const altered = clone(reservation1)
  altered.runRef = 'run_other'
  assert.throws(() => reserveWorker({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    reservation: altered,
    limits: limits()
  }), { code: 'RESERVATION_CONFLICT' })
  assert.deepEqual(fs.readFileSync(env.paths.stateFile), stateBytes)

  const unbooked = clone(delegateStream[1])
  unbooked.reservationId = 'res_missing'
  unbooked.runRef = 'run_missing'
  unbooked.at = '2026-12-20T10:00:01Z'
  const logBefore = fs.readFileSync(env.paths.eventFile)
  assert.throws(() => appendSmartEvent({ ...opts, event: unbooked }), {
    code: 'RESERVATION_MISSING'
  })
  assert.deepEqual(fs.readFileSync(env.paths.eventFile), logBefore)

  const linked = appendSmartEvent({ ...opts, event: delegateStream[1] })
  assert.equal(linked.replayed, false)
  assert.deepEqual(linked.budget.used, {
    reservedWorkers: 1,
    startedWorkers: 1,
    activeWorkers: 1,
    wavesStarted: 1
  })
  const logAfterLink = fs.readFileSync(env.paths.eventFile)
  const linkedReplay = appendSmartEvent({ ...opts, event: clone(delegateStream[1]) })
  assert.equal(linkedReplay.replayed, true)
  assert.deepEqual(linkedReplay.budget, linked.budget)
  assert.deepEqual(fs.readFileSync(env.paths.eventFile), logAfterLink)

  const finished = appendSmartEvent({ ...opts, event: delegateStream[2] })
  assert.deepEqual(finished.budget.used, {
    reservedWorkers: 1,
    startedWorkers: 1,
    activeWorkers: 0,
    wavesStarted: 1
  })
  assert.equal(appendSmartEvent({ ...opts, event: clone(delegateStream[2]) }).replayed, true)

  const reconciled = appendSmartEvent({ ...opts, event: delegateStream[3] })
  assert.equal(reconciled.replayed, false)
  assert.equal(reconciled.budget.used.activeWorkers, 0)
  assert.equal(appendSmartEvent({ ...opts, event: clone(delegateStream[3]) }).replayed, true)
  assert.equal(appendSmartEvent({ ...opts, event: delegateStream[3] }).revision, 4)
  validateSmartEventStream(reconciled.events)

  const duplicateFinish = clone(delegateStream[2])
  duplicateFinish.revision = 5
  duplicateFinish.eventId = `${duplicateFinish.decisionId}-E5`
  duplicateFinish.at = '2026-12-20T10:06:00Z'
  const logBeforeDuplicate = fs.readFileSync(env.paths.eventFile)
  assert.throws(() => appendSmartEvent({ ...opts, event: duplicateFinish }), {
    code: 'DUPLICATE_ID'
  })
  assert.deepEqual(fs.readFileSync(env.paths.eventFile), logBeforeDuplicate)

  const finalState = env.state()
  assert.deepEqual(finalState.events, delegateStream)
  assert.deepEqual(finalState.budget.used, finished.budget.used)
  assert.deepEqual(reconcileSmartState(opts), finalState)
})

test('split con review: il revisore resta fuori dal budget operativo dei worker', t => {
  const env = sandbox(t, 'req_split_1')
  const opts = {
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    requestGroupId: env.requestGroupId
  }
  appendSmartEvent({ ...opts, event: splitStream[0] })
  const collect = reservation(
    env.requestGroupId,
    splitStream[0].decisionId,
    splitStream[1].unitId,
    splitStream[1].runRef,
    {
      reservationId: splitStream[1].reservationId,
      route: clone(splitStream[1].route)
    }
  )
  const verify = reservation(
    env.requestGroupId,
    splitStream[0].decisionId,
    splitStream[2].unitId,
    splitStream[2].runRef,
    {
      reservationId: splitStream[2].reservationId,
      route: clone(splitStream[2].route)
    }
  )
  const first = reserveWorker({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    reservation: collect,
    limits: limits()
  })
  const second = reserveWorker({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    reservation: verify,
    limits: limits()
  })
  assert.equal(first.replayed, false)
  assert.equal(second.replayed, false)
  assert.equal(second.budget.used.reservedWorkers, 2)

  appendSmartEvent({ ...opts, event: splitStream[1] })
  const verified = appendSmartEvent({ ...opts, event: splitStream[2] })
  assert.deepEqual(verified.budget.used, {
    reservedWorkers: 2,
    startedWorkers: 2,
    activeWorkers: 2,
    wavesStarted: 1
  })
  appendSmartEvent({ ...opts, event: splitStream[3] })
  const completed = appendSmartEvent({ ...opts, event: splitStream[4] })
  assert.deepEqual(completed.budget.used, {
    reservedWorkers: 2,
    startedWorkers: 2,
    activeWorkers: 0,
    wavesStarted: 1
  })
  validateSmartEventStream(completed.events)
})

test('limiti condivisi fra decisioni, budget esaurito, ondate, concorrenza e sostituzioni', t => {
  const env = sandbox(t, 'req_limits_1')
  const opts = {
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    requestGroupId: env.requestGroupId
  }
  const rootA = delegateRoot(env.requestGroupId, 'dec_limits_a', '2026-12-20T10:00:00Z')
  const rootB = delegateRoot(env.requestGroupId, 'dec_limits_b', '2026-12-20T10:00:01Z')
  appendSmartEvent({ ...opts, event: rootA })
  appendSmartEvent({ ...opts, event: rootB })

  const resA = reservation(env.requestGroupId, rootA.decisionId, 'unit_a', 'run_a')
  const resB = reservation(env.requestGroupId, rootB.decisionId, 'unit_b', 'run_b')
  const first = reserveWorker({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    reservation: resA,
    limits: limits({ maxWorkersPerRequest: 1, maxDispatchWaves: 1, parallel: 1, hostParallel: 1 })
  })
  assert.equal(first.budget.used.reservedWorkers, 1)
  const stateBeforeExhausted = fs.readFileSync(env.paths.stateFile)
  assert.throws(() => reserveWorker({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    reservation: resB,
    limits: limits({ maxWorkersPerRequest: 1, maxDispatchWaves: 1, parallel: 1, hostParallel: 1 })
  }), { code: 'worker_budget_exhausted' })
  assert.deepEqual(fs.readFileSync(env.paths.stateFile), stateBeforeExhausted)

  assert.throws(() => reserveWorker({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    reservation: reservation(
      env.requestGroupId,
      rootA.decisionId,
      'unit_a',
      'run_a_substitute'
    ),
    limits: limits({ maxWorkersPerRequest: 4 })
  }), { code: 'already_handled' })

  assert.throws(() => reserveWorker({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    reservation: resB
  }), { code: 'MISSING_FIELD' })
  assert.throws(() => reserveWorker({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    reservation: resB,
    limits: limits({ maxWorkersPerRequest: 9 })
  }), { code: 'INVALID_FIELD' })
  assert.deepEqual(fs.readFileSync(env.paths.stateFile), stateBeforeExhausted)

  const concurrency = sandbox(t, 'req_concurrency_1')
  const cOpts = {
    codexHome: concurrency.codexHome,
    projectKey: concurrency.projectKey,
    requestGroupId: concurrency.requestGroupId
  }
  const cRoot = delegateRoot(concurrency.requestGroupId, 'dec_concurrency', '2026-12-20T10:00:00Z')
  appendSmartEvent({ ...cOpts, event: cRoot })
  const cA = reservation(concurrency.requestGroupId, cRoot.decisionId, 'unit_ca', 'run_ca')
  const cB = reservation(concurrency.requestGroupId, cRoot.decisionId, 'unit_cb', 'run_cb')
  const tight = limits({ maxWorkersPerRequest: 3, maxDispatchWaves: 2, parallel: 1, hostParallel: 1 })
  reserveWorker({
    codexHome: concurrency.codexHome,
    projectKey: concurrency.projectKey,
    reservation: cA,
    limits: tight
  })
  reserveWorker({
    codexHome: concurrency.codexHome,
    projectKey: concurrency.projectKey,
    reservation: cB,
    limits: tight
  })
  appendSmartEvent({
    ...cOpts,
    event: linkedEvent(concurrency.requestGroupId, cRoot.decisionId, cA, {
      at: '2026-12-20T10:00:02Z'
    })
  })
  const logBeforeBlockedStart = fs.readFileSync(concurrency.paths.eventFile)
  assert.throws(() => appendSmartEvent({
    ...cOpts,
    event: linkedEvent(concurrency.requestGroupId, cRoot.decisionId, cB, {
      revision: 3,
      at: '2026-12-20T10:00:03Z'
    })
  }), { code: 'concurrency_exhausted' })
  assert.deepEqual(fs.readFileSync(concurrency.paths.eventFile), logBeforeBlockedStart)
  appendSmartEvent({
    ...cOpts,
    event: finishedEvent(concurrency.requestGroupId, cRoot.decisionId, cA, {
      revision: 3,
      at: '2026-12-20T10:00:04Z',
      outcome: 'failed',
      verification: 'failed',
      reasons: ['verification_failed']
    })
  })
  const linkedB = appendSmartEvent({
    ...cOpts,
    event: linkedEvent(concurrency.requestGroupId, cRoot.decisionId, cB, {
      revision: 4,
      at: '2026-12-20T10:00:05Z'
    })
  })
  assert.equal(linkedB.budget.used.activeWorkers, 1)
  appendSmartEvent({
    ...cOpts,
    event: finishedEvent(concurrency.requestGroupId, cRoot.decisionId, cB, {
      revision: 5,
      at: '2026-12-20T10:00:06Z'
    })
  })

  const substitute = reservation(
    concurrency.requestGroupId,
    cRoot.decisionId,
    'unit_ca',
    'run_ca_retry'
  )
  const reservedSubstitute = reserveWorker({
    codexHome: concurrency.codexHome,
    projectKey: concurrency.projectKey,
    reservation: substitute,
    limits: limits({ maxWorkersPerRequest: 3, maxDispatchWaves: 1, parallel: 2, hostParallel: 2 })
  })
  assert.equal(reservedSubstitute.replayed, false)
  assert.equal(reservedSubstitute.budget.used.reservedWorkers, 3)

  const newWave = reservation(
    concurrency.requestGroupId,
    cRoot.decisionId,
    'unit_wave_two',
    'run_wave_two',
    { wave: 2 }
  )
  assert.throws(() => reserveWorker({
    codexHome: concurrency.codexHome,
    projectKey: concurrency.projectKey,
    reservation: newWave,
    limits: limits({ maxWorkersPerRequest: 4, maxDispatchWaves: 1, parallel: 2, hostParallel: 2 })
  }), { code: 'dispatch_wave_exhausted' })

  const zeroHost = sandbox(t, 'req_zero_host')
  const zeroReservation = reservation(zeroHost.requestGroupId, 'dec_zero', 'unit_zero', 'run_zero')
  assert.throws(() => reserveWorker({
    codexHome: zeroHost.codexHome,
    projectKey: zeroHost.projectKey,
    reservation: zeroReservation,
    limits: limits({ hostParallel: 0 })
  }), { code: 'concurrency_exhausted' })
  assert.equal(fs.existsSync(zeroHost.paths.stateFile), false)
})

test('limiti più restrittivi non rendono verificabile uno stato già oltre soglia', t => {
  const env = sandbox(t, 'req_tighten_1')
  const opts = {
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    requestGroupId: env.requestGroupId
  }
  const root = delegateRoot(env.requestGroupId, 'dec_tighten', '2026-12-20T10:00:00Z')
  appendSmartEvent({ ...opts, event: root })
  const wide = limits({ maxWorkersPerRequest: 2, maxDispatchWaves: 1, parallel: 2, hostParallel: 2 })
  reserveWorker({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    reservation: reservation(env.requestGroupId, root.decisionId, 'unit_1', 'run_1'),
    limits: wide
  })
  reserveWorker({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    reservation: reservation(env.requestGroupId, root.decisionId, 'unit_2', 'run_2'),
    limits: wide
  })
  const before = fs.readFileSync(env.paths.stateFile)
  assert.throws(() => reserveWorker({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    reservation: reservation(env.requestGroupId, root.decisionId, 'unit_3', 'run_3'),
    limits: limits({ maxWorkersPerRequest: 1 })
  }), { code: 'budget_unverifiable' })
  assert.deepEqual(fs.readFileSync(env.paths.stateFile), before)
})

test('due processi simultanei rispettano il limite e lo stesso retry resta idempotente', async t => {
  const env = sandbox(t, 'req_race_1')
  const raceLimits = limits({
    maxWorkersPerRequest: 2,
    maxDispatchWaves: 1,
    parallel: 3,
    hostParallel: 3
  })
  const inputs = Array.from({ length: 4 }, (_, index) => ({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    reservation: reservation(
      env.requestGroupId,
      'dec_race',
      `unit_race_${index}`,
      `run_race_${index}`
    ),
    limits: raceLimits
  }))
  const results = await Promise.all(inputs.map(runReservationChild))
  for (const result of results) assert.equal(result.stderr, '')
  const successes = results.filter(result => result.payload.ok)
  const rejected = results.filter(result => !result.payload.ok)
  assert.equal(successes.length, 2)
  assert.equal(rejected.length, 2)
  assert.ok(successes.every(result => result.payload.replayed === false))
  assert.ok(rejected.every(result => result.payload.code === 'worker_budget_exhausted'))
  const state = env.state()
  assert.deepEqual(state.budget.used, {
    reservedWorkers: 2,
    startedWorkers: 0,
    activeWorkers: 0,
    wavesStarted: 1
  })

  const same = sandbox(t, 'req_race_same')
  const sameReservation = reservation(same.requestGroupId, 'dec_same', 'unit_same', 'run_same')
  const sameInputs = Array.from({ length: 4 }, () => ({
    codexHome: same.codexHome,
    projectKey: same.projectKey,
    reservation: clone(sameReservation),
    limits: raceLimits
  }))
  const sameResults = await Promise.all(sameInputs.map(runReservationChild))
  for (const result of sameResults) {
    assert.equal(result.code, 0)
    assert.equal(result.payload.ok, true)
  }
  assert.equal(sameResults.filter(result => result.payload.replayed === false).length, 1)
  assert.equal(sameResults.filter(result => result.payload.replayed === true).length, 3)
  assert.equal(same.state().budget.used.reservedWorkers, 1)
})

test('processo interrotto dopo la prenotazione, coda troncata e revisione da riconciliare', async t => {
  const env = sandbox(t, 'req_crash_1')
  const opts = {
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    requestGroupId: env.requestGroupId
  }
  const root = delegateRoot(env.requestGroupId, 'dec_crash', '2026-12-20T10:00:00Z')
  appendSmartEvent({ ...opts, event: root })
  const pending = reservation(env.requestGroupId, root.decisionId, 'unit_crash', 'run_crash')
  const child = await runReservationChild({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    reservation: pending,
    limits: limits()
  })
  assert.equal(child.code, 0)
  assert.equal(child.payload.replayed, false)

  const afterCrash = env.state()
  assert.deepEqual(afterCrash.budget.used, {
    reservedWorkers: 1,
    startedWorkers: 0,
    activeWorkers: 0,
    wavesStarted: 1
  })
  assert.deepEqual(reconcileSmartState(opts), afterCrash)
  assert.equal(env.state().events.length, 1)

  const retried = reserveWorker({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    reservation: clone(pending),
    limits: limits()
  })
  assert.equal(retried.replayed, true)
  assert.equal(retried.budget.used.reservedWorkers, 1)
  assert.throws(() => reserveWorker({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    reservation: reservation(
      env.requestGroupId,
      root.decisionId,
      pending.unitId,
      'run_crash_substitute'
    ),
    limits: limits()
  }), { code: 'already_handled' })

  const exited = await runChild('process.exit(0)', null)
  assert.equal(exited.code, 0)
  const staleLock = join(env.paths.lockRoot, `${env.requestGroupId}.lock`)
  fs.mkdirSync(staleLock, { mode: 0o700 })
  fs.writeFileSync(join(staleLock, `${exited.pid}-${randomUUID()}`), '', { mode: 0o600 })
  const staleReplay = reserveWorker({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    reservation: clone(pending),
    limits: limits()
  })
  assert.equal(staleReplay.replayed, true)
  assert.equal(fs.existsSync(staleLock), false)
  assert.equal(env.state().budget.used.reservedWorkers, 1)

  const validLog = fs.readFileSync(env.paths.eventFile)
  fs.appendFileSync(env.paths.eventFile, '{"evento_interrotto":')
  const withPartial = env.state()
  assert.equal(withPartial.events.length, 1)
  assert.equal(withPartial.budget.storage, 'read_only')
  const recovered = reconcileSmartState(opts)
  assert.equal(recovered.budget.storage, 'writable')
  assert.equal(recovered.budget.used.reservedWorkers, 1)
  assert.deepEqual(fs.readFileSync(env.paths.eventFile), validLog)

  const savedState = JSON.parse(fs.readFileSync(env.paths.stateFile, 'utf8'))
  const staleState = { ...clone(savedState), revision: 0 }
  fs.writeFileSync(env.paths.stateFile, `${JSON.stringify(staleState)}\n`)
  assert.equal(env.state().revision, 1)
  assert.equal(reconcileSmartState(opts).revision, 1)
  assert.equal(JSON.parse(fs.readFileSync(env.paths.stateFile, 'utf8')).revision, 1)

  const aheadState = { ...clone(savedState), revision: 5 }
  fs.writeFileSync(env.paths.stateFile, `${JSON.stringify(aheadState)}\n`)
  assert.throws(() => env.state(), { code: 'STATE_DIVERGENCE' })
  assert.throws(() => reconcileSmartState(opts), { code: 'STATE_DIVERGENCE' })
  fs.writeFileSync(env.paths.stateFile, `${JSON.stringify(savedState)}\n`)

  const link = linkedEvent(env.requestGroupId, root.decisionId, pending, {
    at: '2026-12-20T10:00:02Z'
  })
  appendSmartEvent({ ...opts, event: link })
  fs.rmSync(env.paths.stateFile)
  assert.throws(() => env.state(), { code: 'STATE_UNAVAILABLE' })
  assert.throws(() => reserveWorker({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    reservation: reservation(
      env.requestGroupId,
      root.decisionId,
      'unit_another',
      'run_another'
    ),
    limits: limits()
  }), { code: 'STATE_UNAVAILABLE' })
  assert.equal(fs.existsSync(env.paths.stateFile), false)

  const onlyDecided = sandbox(t, 'req_missing_state')
  const onlyOpts = {
    codexHome: onlyDecided.codexHome,
    projectKey: onlyDecided.projectKey,
    requestGroupId: onlyDecided.requestGroupId
  }
  appendSmartEvent({
    ...onlyOpts,
    event: delegateRoot(onlyDecided.requestGroupId, 'dec_only_decided', '2026-12-20T10:00:00Z')
  })
  fs.rmSync(onlyDecided.paths.stateFile)
  assert.equal(onlyDecided.state().events.length, 1)
  reconcileSmartState(onlyOpts)
  assert.equal(fs.existsSync(onlyDecided.paths.stateFile), true)
})

test('percorsi: traversal, repository, junction e hard link vengono rifiutati prima della scrittura', t => {
  const env = sandbox(t, 'req_safe_1')
  assert.throws(() => readSmartState({
    codexHome: env.codexHome,
    projectKey: '../escape',
    requestGroupId: env.requestGroupId
  }), { code: 'INVALID_FIELD' })
  assert.throws(() => readSmartState({
    codexHome: env.codexHome,
    projectKey: 'CON',
    requestGroupId: env.requestGroupId
  }), { code: 'UNSAFE_PATH' })
  assert.equal(fs.existsSync(env.codexHome), false)
  assert.deepEqual(fs.readdirSync(env.outside), [])

  const repo = join(env.root, 'repo')
  fs.mkdirSync(join(repo, '.git'), { recursive: true })
  assert.throws(() => readSmartState({
    codexHome: join(repo, 'codex-home'),
    projectKey: env.projectKey,
    requestGroupId: env.requestGroupId
  }), { code: 'UNSAFE_PATH' })
  assert.equal(fs.existsSync(join(repo, 'codex-home')), false)

  const fileLayout = join(env.root, 'file-layout')
  fs.mkdirSync(join(fileLayout, 'orchestrator'), { recursive: true })
  fs.writeFileSync(join(fileLayout, 'orchestrator', 'smart'), 'synthetic')
  assert.throws(() => readSmartState({
    codexHome: fileLayout,
    projectKey: env.projectKey,
    requestGroupId: env.requestGroupId
  }), { code: 'UNSAFE_PATH' })

  const linkHome = join(env.root, 'linked-home')
  fs.mkdirSync(linkHome)
  const target = join(env.outside, 'orchestrator-target')
  fs.mkdirSync(target)
  try {
    fs.symlinkSync(target, join(linkHome, 'orchestrator'), 'junction')
  } catch (error) {
    if (!['EPERM', 'EACCES'].includes(error.code)) throw error
    t.diagnostic('Junction non disponibile nell’ambiente sandbox')
  }
  if (fs.existsSync(join(linkHome, 'orchestrator'))) {
    assert.throws(() => readSmartState({
      codexHome: linkHome,
      projectKey: env.projectKey,
      requestGroupId: env.requestGroupId
    }), { code: 'UNSAFE_PATH' })
    assert.deepEqual(fs.readdirSync(target), [])
  }

  const linkedLedger = sandbox(t, 'req_hardlink_1')
  const hOpts = {
    codexHome: linkedLedger.codexHome,
    projectKey: linkedLedger.projectKey,
    requestGroupId: linkedLedger.requestGroupId
  }
  const hRoot = delegateRoot(linkedLedger.requestGroupId, 'dec_hardlink', '2026-12-20T10:00:00Z')
  appendSmartEvent({ ...hOpts, event: hRoot })
  const snapshotBeforeRefusal = fs.readFileSync(linkedLedger.paths.stateFile)
  assert.equal(JSON.parse(snapshotBeforeRefusal).reservations.length, 0)
  try {
    fs.linkSync(linkedLedger.paths.eventFile, join(linkedLedger.outside, 'event-copy.jsonl'))
  } catch (error) {
    if (!['EPERM', 'EACCES'].includes(error.code)) throw error
    t.diagnostic('Hard link non disponibile nell’ambiente sandbox')
  }
  if (fs.existsSync(join(linkedLedger.outside, 'event-copy.jsonl'))) {
    assert.throws(() => linkedLedger.state(), { code: 'UNSAFE_PATH' })
    assert.throws(() => reserveWorker({
      codexHome: linkedLedger.codexHome,
      projectKey: linkedLedger.projectKey,
      reservation: reservation(
        linkedLedger.requestGroupId,
        hRoot.decisionId,
        'unit_hardlink',
        'run_hardlink'
      ),
      limits: limits()
    }), { code: 'UNSAFE_PATH' })
  }
  // Anche quando l'ambiente non consente hard link, lo snapshot già creato
  // dal primo evento deve restare identico dopo il tentativo rifiutato.
  assert.deepEqual(fs.readFileSync(linkedLedger.paths.stateFile), snapshotBeforeRefusal)
})

test('sola lettura, log corrotto, stato corrotto e opzioni sconosciute falliscono in modo esplicito', t => {
  const env = sandbox(t, 'req_io_1')
  const opts = {
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    requestGroupId: env.requestGroupId
  }
  const root = delegateRoot(env.requestGroupId, 'dec_io', '2026-12-20T10:00:00Z')
  appendSmartEvent({ ...opts, event: root })
  const firstReservation = reservation(env.requestGroupId, root.decisionId, 'unit_io', 'run_io')
  reserveWorker({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    reservation: firstReservation,
    limits: limits()
  })

  fs.chmodSync(env.paths.eventFile, 0o444)
  try {
    const readOnly = env.state()
    assert.equal(readOnly.budget.storage, 'read_only')
    assert.throws(() => reserveWorker({
      codexHome: env.codexHome,
      projectKey: env.projectKey,
      reservation: reservation(env.requestGroupId, root.decisionId, 'unit_io2', 'run_io2'),
      limits: limits()
    }), error => error?.code === 'budget_unverifiable' && error?.storage === 'read_only')
    assert.throws(() => reconcileSmartState(opts), { code: 'STORAGE_READ_ONLY' })
    assert.throws(() => appendSmartEvent({
      ...opts,
      event: linkedEvent(env.requestGroupId, root.decisionId, firstReservation, {
        at: '2026-12-20T10:00:02Z'
      })
    }), { code: 'STORAGE_READ_ONLY' })
  } finally {
    fs.chmodSync(env.paths.eventFile, 0o600)
  }

  const validLog = fs.readFileSync(env.paths.eventFile)
  fs.appendFileSync(env.paths.eventFile, '{non-json}\n')
  assert.throws(() => env.state(), { code: 'CORRUPT_LOG' })
  fs.writeFileSync(env.paths.eventFile, validLog)

  const validState = fs.readFileSync(env.paths.stateFile)
  fs.writeFileSync(env.paths.stateFile, '{')
  assert.throws(() => env.state(), { code: 'CORRUPT_STATE' })
  assert.throws(() => reserveWorker({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    reservation: reservation(env.requestGroupId, root.decisionId, 'unit_other', 'run_other'),
    limits: limits()
  }), { code: 'CORRUPT_STATE' })
  assert.equal(fs.readFileSync(env.paths.stateFile, 'utf8'), '{')
  fs.writeFileSync(env.paths.stateFile, validState)

  assert.throws(() => readSmartState({ ...opts, extra: true }), { code: 'UNKNOWN_FIELD' })
  assert.throws(() => readSmartState({
    codexHome: env.codexHome,
    projectKey: env.projectKey
  }), { code: 'MISSING_FIELD' })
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

function lockDirectoryWrite(dir) {
  if (process.platform === 'win32') {
    const user = os.userInfo().username
    const deny = spawnSync('icacls', [dir, '/deny', `${user}:(OI)(CI)(W)`], {
      encoding: 'utf8',
      windowsHide: true
    })
    if (deny.status === 0 && !canWriteProbe(dir)) {
      return {
        mode: 'acl',
        restore: () => {
          spawnSync('icacls', [dir, '/remove:d', user], {
            encoding: 'utf8',
            windowsHide: true
          })
        }
      }
    }
    if (deny.status === 0) {
      spawnSync('icacls', [dir, '/remove:d', user], {
        encoding: 'utf8',
        windowsHide: true
      })
    }
  }
  const previous = fs.statSync(dir).mode
  fs.chmodSync(dir, 0o555)
  return {
    mode: 'chmod',
    restore: () => fs.chmodSync(dir, previous)
  }
}

test('3.2.11 · inspectSmartStorage e fallback nel workspace con CODEX_HOME in sola lettura', t => {
  const env = sandbox(t, 'req_fallback_1')
  fs.mkdirSync(env.codexHome, { recursive: true })
  const fallbackRoot = join(env.outside, '.orchestrator', 'runs', 'smart')
  const lock = lockDirectoryWrite(env.codexHome)
  if (process.platform === 'win32' && lock.mode !== 'acl') {
    t.diagnostic('ACL deny di icacls non applicabile nella sandbox corrente: verifica eseguita con attributo di sola lettura (chmod 0o555)')
  }
  let restored = false
  const restore = () => {
    if (restored) return
    restored = true
    lock.restore()
  }
  t.after(restore)

  const inspected = inspectSmartStorage({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    fallbackRoot
  })
  assert.equal(inspected.primary, 'read_only')
  assert.equal(inspected.fallback, 'writable')
  assert.equal(inspected.mode, 'workspace_fallback')
  assert.equal(inspected.writable, true)

  const opts = {
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    requestGroupId: env.requestGroupId,
    fallbackRoot
  }
  const root = delegateRoot(env.requestGroupId, 'dec_fallback', '2026-12-20T10:00:00Z')
  // Senza fallbackRoot il comportamento esistente di fallimento resta intatto.
  assert.throws(() => appendSmartEvent({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    requestGroupId: env.requestGroupId,
    event: root
  }), { code: 'STORAGE_READ_ONLY' })

  const appended = appendSmartEvent({ ...opts, event: root })
  assert.equal(appended.storageMode, 'workspace_fallback')
  assert.equal(appended.replayed, false)
  assert.equal(fs.readFileSync(join(dirname(fallbackRoot), '.gitignore'), 'utf8'), '*\n')

  const res = reservation(env.requestGroupId, root.decisionId, 'unit_fb_1', 'run_fb_1')
  const first = reserveWorker({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    fallbackRoot,
    reservation: res,
    limits: limits({ maxWorkersPerRequest: 1 })
  })
  assert.equal(first.storageMode, 'workspace_fallback')
  assert.equal(first.replayed, false)
  assert.equal(first.budget.used.reservedWorkers, 1)

  // Protezione duplicati e limiti di budget preservati anche su fallback.
  const replay = reserveWorker({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    fallbackRoot,
    reservation: clone(res),
    limits: limits({ maxWorkersPerRequest: 1 })
  })
  assert.equal(replay.storageMode, 'workspace_fallback')
  assert.equal(replay.replayed, true)
  assert.throws(() => reserveWorker({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    fallbackRoot,
    reservation: reservation(env.requestGroupId, root.decisionId, 'unit_fb_1', 'run_fb_dup'),
    limits: limits({ maxWorkersPerRequest: 1 })
  }), { code: 'already_handled' })
  assert.throws(() => reserveWorker({
    codexHome: env.codexHome,
    projectKey: env.projectKey,
    fallbackRoot,
    reservation: reservation(env.requestGroupId, root.decisionId, 'unit_fb_2', 'run_fb_2'),
    limits: limits({ maxWorkersPerRequest: 1 })
  }), { code: 'worker_budget_exhausted' })

  // Dopo il ripristino dei permessi sul primario, readSmartState trova comunque lo stato nel fallback.
  restore()
  const reread = readSmartState(opts)
  assert.equal(reread.storageMode, 'workspace_fallback')
  assert.equal(reread.events.length, 1)
  assert.equal(reread.budget.used.reservedWorkers, 1)
})
