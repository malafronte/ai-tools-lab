import test from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join, sep} from 'node:path'
import {delimiter} from 'node:path'
import {spawn, spawnSync} from 'node:child_process'
import {fileURLToPath, pathToFileURL} from 'node:url'
import {
  ERROR_CODES,
  ResourceCoordinator,
  ResourceError,
  buildPreflightTable,
  preflightRequest,
  probeResource,
} from './ux-resources.mjs'
import {
  EXIT_CODES,
  buildSuitePlan,
  parseRunnerArgs,
  runTestSuite,
} from './test-runner.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const MODULE_URL = pathToFileURL(join(HERE, 'ux-resources.mjs')).href
const ORACLE = JSON.parse(fs.readFileSync(new URL('./fixtures/ux/oracle.json', import.meta.url), 'utf8'))

function tempDirectory(t, prefix) {
  const dir = fs.mkdtempSync(join(tmpdir(), prefix))
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}))
  return dir
}

function syntheticRequest(overrides = {}) {
  return {
    schemaVersion: 1,
    resource: {kind: 'path', path: '.'},
    operation: 'write',
    purpose: 'test',
    risk: 0,
    session: 'synthetic-session-1',
    version: '2.14.0',
    policy: {revision: 'policy-1'},
    environment: {
      id: 'synthetic-node24',
      capabilities: {sqlite: 'available', symlink: 'available', hardlink: 'available'},
    },
    ...overrides,
  }
}

function childEnvironment(t) {
  const codexHome = tempDirectory(t, 'ux06-codex-home-')
  const temp = tempDirectory(t, 'ux06-temp-')
  return {
    ...process.env,
    CODEX_HOME: codexHome,
    CODEX_THREAD_ID: 'synthetic-ux06',
    TEMP: temp,
    TMP: temp,
  }
}

function runNodeChild(script, input, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', chunk => { stdout += chunk })
    child.stderr.on('data', chunk => { stderr += chunk })
    child.on('error', reject)
    child.on('close', code => resolve({code, stdout, stderr}))
    child.stdin.end(JSON.stringify(input))
  })
}

test('A17: cinque worker ottengono spazi isolati senza richieste CXO', t => {
  const root = tempDirectory(t, 'ux06-a17-')
  fs.mkdirSync(join(root, 'fixtures'))
  const coordinator = new ResourceCoordinator({root, runId: 'run-a17'})
  const request = syntheticRequest({resource: {kind: 'path', path: 'fixtures'}})
  const submissions = Array.from({length: ORACLE.resources.workers}, () => coordinator.submit(request))
  assert.equal(submissions.length, ORACLE.resources.workers)
  assert.equal(new Set(submissions.map(item => item.groupKey)).size, 1)
  assert.equal(new Set(submissions.map(item => item.space.relativePath)).size, ORACLE.resources.spaces)
  for (const submission of submissions) {
    assert.equal(submission.state, 'available')
    assert.equal(submission.route, 'internal')
    assert.equal(submission.reservation.role, 'none')
    assert.ok(submission.space.relativePath.startsWith('.orchestrator/sandbox/run-a17/'))
    fs.writeFileSync(join(submission.space.path, 'synthetic.txt'), 'solo dati sintetici\n', {flag: 'wx'})
  }
  const measured = coordinator.measure()
  assert.equal(measured.intentions, ORACLE.resources.workers)
  assert.equal(measured.uniqueGroups, 1)
  assert.equal(measured.cxoRequests, ORACLE.resources.internalPrompts)
  assert.equal(measured.hostConfirmations, 0)
  assert.equal(measured.hostNotifications, null)
  const cleanup = coordinator.cleanupRun()
  assert.equal(cleanup.removedWorkers, ORACLE.resources.spaces)
  assert.equal(cleanup.runRemoved, true)
  assert.equal(fs.existsSync(join(root, '.orchestrator', 'sandbox')), false)
  assert.deepEqual(fs.readdirSync(join(root, 'fixtures')), [])
})

test('A18: cinque processi producono una proposta e al massimo un’esecuzione centralizzata', async t => {
  const root = tempDirectory(t, 'ux06-a18-')
  const env = childEnvironment(t)
  const runId = 'run-a18'
  const request = syntheticRequest({
    resource: {kind: 'sqlite', label: 'synthetic'},
    operation: 'write',
    purpose: 'probe',
    risk: 2,
    policy: {revision: 'policy-privileged'},
  })
  const submitScript = `
    import {readFileSync} from 'node:fs'
    import {ResourceCoordinator} from ${JSON.stringify(MODULE_URL)}
    const data = JSON.parse(readFileSync(0, 'utf8'))
    const coordinator = new ResourceCoordinator({root: data.root, runId: data.runId})
    process.stdout.write(JSON.stringify(coordinator.submit(data.request)))
  `
  const submitResults = await Promise.all(Array.from({length: ORACLE.resources.workers}, () =>
    runNodeChild(submitScript, {root, runId, request}, env)))
  for (const result of submitResults) {
    assert.equal(result.code, 0, result.stderr)
  }
  const submissions = submitResults.map(result => JSON.parse(result.stdout))
  assert.equal(new Set(submissions.map(item => item.groupKey)).size, 1)
  assert.equal(submissions.filter(item => item.reservation.role === 'owner').length, 1)
  assert.equal(submissions.filter(item => item.reservation.role === 'follower').length, 4)
  assert.ok(submissions.every(item => item.state === 'unknown' && item.needsHost))
  assert.equal(new Set(submissions.map(item => item.space.relativePath)).size, ORACLE.resources.spaces)

  const coordinator = new ResourceCoordinator({root, runId})
  let measured = coordinator.measure()
  assert.equal(measured.intentions, ORACLE.resources.workers)
  assert.equal(measured.uniqueGroups, 1)
  assert.equal(measured.cxoRequests, 1)
  assert.equal(measured.cxoRequests, ORACLE.resources.privilegedGroups)
  assert.equal(measured.centralizedOperations, 0)
  assert.equal(measured.hostConfirmations, 0)
  assert.equal(measured.hostNotifications, ORACLE.resources.hostPrompts)

  const decision = coordinator.decideHost({request, decision: 'allow', evidenceId: 'host-evidence-01'})
  assert.equal(decision.decision, 'allow')
  const counterPath = join(root, 'synthetic-executions.log')
  const executeScript = `
    import {appendFileSync, readFileSync} from 'node:fs'
    import {ResourceCoordinator} from ${JSON.stringify(MODULE_URL)}
    const data = JSON.parse(readFileSync(0, 'utf8'))
    const coordinator = new ResourceCoordinator({root: data.root, runId: data.runId})
    const result = await coordinator.execute({
      request: data.request,
      submission: data.submission,
      handler: () => appendFileSync(data.counterPath, 'synthetic\\n'),
    })
    process.stdout.write(JSON.stringify({status: result.status, reused: result.reused}))
  `
  const executeResults = await Promise.all(submissions.map(submission =>
    runNodeChild(executeScript, {root, runId, request, submission, counterPath}, env)))
  for (const result of executeResults) {
    assert.equal(result.code, 0, result.stderr)
  }
  const executed = executeResults.map(result => JSON.parse(result.stdout))
  assert.equal(executed.filter(item => item.status === 'passed' && item.reused === false).length, 1)
  assert.ok(executed.every(item => item.status === 'passed' || item.status === 'pending'))
  assert.equal(fs.readFileSync(counterPath, 'utf8').trim().split(/\r?\n/).length, 1)

  measured = coordinator.measure()
  assert.equal(measured.centralizedOperations, 1)
  assert.equal(measured.cxoRequests, 1)
  assert.equal(measured.hostConfirmations, 1)
  assert.equal(measured.hostNotifications, null)
  assert.equal(measured.uncertainExecutions, 0)
  const reused = coordinator.submit(request)
  assert.equal(reused.state, 'available')
  assert.equal(reused.source, 'cached_success')
  assert.equal(reused.reservation.role, 'reused')
  const newSession = coordinator.submit({...request, session: 'synthetic-session-2'})
  assert.notEqual(newSession.groupKey, request.groupKey)
  assert.equal(newSession.state, 'unknown')
  assert.equal(newSession.reservation.role, 'owner')
  assert.equal(coordinator.measure().cxoRequests, 2)
  const cleanup = coordinator.cleanupRun()
  assert.equal(cleanup.runRemoved, true)
})

test('A19: diniego persistente, nuova policy, nuovo ambito e percorso simile restano distinti', t => {
  const root = tempDirectory(t, 'ux06-a19-')
  const coordinator = new ResourceCoordinator({root, runId: 'run-a19'})
  const request = syntheticRequest({
    resource: {kind: 'sqlite', label: 'main'},
    operation: 'write',
    purpose: 'probe',
    risk: 2,
    session: 'session-one',
    policy: {revision: 'policy-one'},
  })
  const first = coordinator.submit(request)
  assert.equal(first.state, 'unknown')
  assert.equal(first.reservation.role, 'owner')
  coordinator.decideHost({request, decision: 'deny', evidenceId: 'host-deny-one'})
  const sameScope = coordinator.submit({...request, session: 'session-two'})
  assert.equal(sameScope.state, 'denied')
  assert.equal(sameScope.source, 'host_denial')
  assert.equal(sameScope.decisionKey, first.decisionKey)
  assert.notEqual(sameScope.groupKey, first.groupKey)
  assert.equal(sameScope.reservation.role, 'reused')
  assert.equal(coordinator.measure().cxoRequests, 1)
  assert.equal(coordinator.measure().denials, 1)

  const newPolicy = {...request, policy: {revision: 'policy-two'}}
  const reopened = coordinator.submit(newPolicy)
  assert.equal(reopened.state, 'unknown')
  assert.equal(reopened.reservation.role, 'owner')
  assert.notEqual(reopened.decisionKey, first.decisionKey)
  assert.equal(coordinator.measure().cxoRequests, 2)
  assert.equal(coordinator.measure().denials, 1)
  coordinator.decideHost({request: newPolicy, decision: 'allow', evidenceId: 'host-allow-two'})

  const pathPolicy = {
    revision: 'policy-path',
    denied: [{kind: 'path', relativePath: 'fixtures/a', operation: 'write'}],
  }
  const pathA = coordinator.submit(syntheticRequest({
    resource: {kind: 'path', path: 'fixtures/a'},
    purpose: 'path-probe',
    policy: pathPolicy,
    environment: {id: 'synthetic-path', capabilities: {}},
  }))
  const pathB = coordinator.submit(syntheticRequest({
    resource: {kind: 'path', path: 'fixtures/ab'},
    purpose: 'path-probe',
    policy: pathPolicy,
    environment: {id: 'synthetic-path', capabilities: {}},
  }))
  assert.equal(pathA.state, 'denied')
  assert.equal(pathB.state, 'available')
  assert.notEqual(pathA.decisionKey, pathB.decisionKey)
  assert.equal(coordinator.measure().denials, 2)
  coordinator.cleanupRun()
})

test('A19: traversal, link e junction sono respinti prima di scrivere; la pulizia rispetta proprietari', t => {
  const root = tempDirectory(t, 'ux06-safe-root-')
  const outside = tempDirectory(t, 'ux06-safe-outside-')
  const sentinel = join(outside, 'sentinel.txt')
  fs.writeFileSync(sentinel, 'esterno sintetico\n')
  const coordinator = new ResourceCoordinator({root, runId: 'run-unsafe'})
  const unsafePaths = [
    '../outside',
    outside,
    'nested/../../outside',
    'a/../b',
  ]
  for (const path of unsafePaths) {
    assert.throws(
      () => coordinator.submit(syntheticRequest({resource: {kind: 'path', path}})),
      error => error instanceof ResourceError && error.code === ERROR_CODES.PATH_UNSAFE,
    )
  }
  assert.equal(fs.existsSync(join(root, '.orchestrator')), false)
  assert.equal(fs.readFileSync(sentinel, 'utf8'), 'esterno sintetico\n')

  const dirLink = join(root, 'linked-directory')
  let linkCreated = false
  try {
    fs.symlinkSync(outside, dirLink, process.platform === 'win32' ? 'junction' : 'dir')
    linkCreated = true
    t.after(() => { try { fs.rmSync(dirLink, {recursive: true, force: true}) } catch {} })
  } catch (error) {
    if (!['EPERM', 'EACCES', 'ENOTSUP'].includes(error?.code)) throw error
    t.diagnostic(`Creazione junction non consentita dall’host (${error.code}); ramo di rifiuto non eseguito.`)
  }
  if (linkCreated) {
    assert.throws(
      () => coordinator.submit(syntheticRequest({resource: {kind: 'path', path: 'linked-directory/sentinel.txt'}})),
      error => error instanceof ResourceError && error.code === ERROR_CODES.PATH_UNSAFE,
    )
    assert.equal(fs.existsSync(join(root, '.orchestrator')), false)
    assert.equal(fs.readFileSync(sentinel, 'utf8'), 'esterno sintetico\n')
  }
  const fileLink = join(root, 'linked-file.txt')
  let fileLinkCreated = false
  try {
    fs.symlinkSync(sentinel, fileLink, 'file')
    fileLinkCreated = true
    t.after(() => { try { fs.unlinkSync(fileLink) } catch {} })
  } catch (error) {
    if (!['EPERM', 'EACCES', 'ENOTSUP'].includes(error?.code)) throw error
    t.diagnostic(`Creazione symlink file non consentita dall’host (${error.code}); ramo di rifiuto non eseguito.`)
  }
  if (fileLinkCreated) {
    assert.throws(
      () => coordinator.submit(syntheticRequest({resource: {kind: 'path', path: 'linked-file.txt'}, operation: 'read'})),
      error => error instanceof ResourceError && error.code === ERROR_CODES.PATH_UNSAFE,
    )
    assert.equal(fs.existsSync(join(root, '.orchestrator')), false)
    assert.equal(fs.readFileSync(sentinel, 'utf8'), 'esterno sintetico\n')
  }

  const hardLink = join(root, 'foreign-hardlink.txt')
  try {
    fs.linkSync(sentinel, hardLink)
    assert.throws(
      () => coordinator.submit(syntheticRequest({resource: {kind: 'path', path: 'foreign-hardlink.txt'}, operation: 'read'})),
      error => error instanceof ResourceError && error.code === ERROR_CODES.PATH_UNSAFE,
    )
  } catch (error) {
    if (error?.code !== 'EPERM' && error?.code !== 'EXDEV' && error?.code !== 'ENOTSUP') throw error
  }

  const clean = new ResourceCoordinator({root, runId: 'run-clean'})
  const submission = clean.submit(syntheticRequest({resource: {kind: 'path', path: '.'}}))
  const foreign = join(root, '.orchestrator', 'sandbox', 'run-clean', 'foreign')
  fs.mkdirSync(foreign)
  fs.writeFileSync(join(foreign, 'sentinel.txt'), 'non appartiene al coordinatore\n')
  const result = clean.cleanupRun()
  assert.equal(result.removedWorkers, 1)
  assert.equal(result.runRemoved, false)
  assert.equal(fs.existsSync(join(foreign, 'sentinel.txt')), true)
  assert.equal(fs.existsSync(submission.space.path), false)

  const tampered = new ResourceCoordinator({root, runId: 'run-tampered'})
  const tamperedSubmission = tampered.submit(syntheticRequest({resource: {kind: 'path', path: '.'}}))
  const markerPath = join(tamperedSubmission.space.path, '.cxo-owner.json')
  const marker = JSON.parse(fs.readFileSync(markerPath, 'utf8'))
  fs.writeFileSync(markerPath, JSON.stringify({...marker, token: 'token-sintetico-estraneo'}))
  const refused = tampered.cleanupRun()
  assert.equal(refused.runRemoved, false)
  assert.equal(refused.refused.length, 1)
  assert.equal(refused.refused[0].code, ERROR_CODES.OWNERSHIP_MISMATCH)
  assert.equal(fs.existsSync(tamperedSubmission.space.path), true)
})

test('A20: SQLite, hard link, symlink, Chromium e seconda radice hanno esiti espliciti', async t => {
  const root = tempDirectory(t, 'ux06-a20-root-')
  const secondRoot = tempDirectory(t, 'ux06-a20-second-')
  const siblingRoot = tempDirectory(t, 'ux06-a20-sibling-')
  const coordinator = new ResourceCoordinator({root, runId: 'run-a20-probes'})

  const sqliteProbe = await probeResource(coordinator, syntheticRequest({
    resource: {kind: 'sqlite', label: 'synthetic'},
    operation: 'write',
    purpose: 'sqlite-probe',
    policy: {revision: 'policy-sqlite', permissions: {write: 'allow'}},
    environment: {id: 'synthetic-sqlite', capabilities: {sqlite: 'available'}},
  }))
  assert.equal(sqliteProbe.executed, true)
  assert.equal(sqliteProbe.probe.status, 'passed',
    `SQLite sintetico: ${JSON.stringify({reason: sqliteProbe.probe.reason, errorCode: sqliteProbe.probe.errorCode})}`)
  assert.equal(sqliteProbe.route, 'internal')
  assert.deepEqual(fs.readdirSync(sqliteProbe.space.path), ['.cxo-owner.json'])

  const hardlinkProbe = await probeResource(coordinator, syntheticRequest({
    resource: {kind: 'hardlink', label: 'synthetic'},
    operation: 'create-link',
    purpose: 'hardlink-probe',
    policy: {revision: 'policy-hardlink', permissions: {'create-link': 'allow'}},
    environment: {id: 'synthetic-hardlink', capabilities: {hardlink: 'available'}},
  }))
  assert.equal(hardlinkProbe.executed, true)
  assert.equal(hardlinkProbe.probe.status, 'passed')
  assert.equal(hardlinkProbe.route, 'central')

  const symlinkProbe = await probeResource(coordinator, syntheticRequest({
    resource: {kind: 'symlink', label: 'synthetic'},
    operation: 'create-link',
    purpose: 'symlink-probe',
    policy: {revision: 'policy-symlink', permissions: {'create-link': 'allow'}},
    environment: {id: 'synthetic-symlink', capabilities: {symlink: 'available'}},
  }))
  assert.equal(symlinkProbe.executed, true)
  assert.ok(symlinkProbe.probe.status === 'passed' ||
    (symlinkProbe.probe.status === 'denied' && symlinkProbe.probe.errorCode === 'EPERM'))
  assert.deepEqual(fs.readdirSync(symlinkProbe.space.path), ['.cxo-owner.json'])

  const chromiumMissing = await probeResource(coordinator, syntheticRequest({
    resource: {kind: 'chromium', label: 'synthetic'},
    operation: 'launch',
    purpose: 'browser-probe',
    risk: 2,
    policy: {revision: 'policy-browser'},
    environment: {id: 'synthetic-no-browser', capabilities: {chromium: 'missing'}},
  }))
  assert.equal(chromiumMissing.state, 'missing')
  assert.equal(chromiumMissing.executed, false)
  assert.equal(chromiumMissing.probe.performed, false)
  assert.equal(chromiumMissing.probe.status, 'missing')

  const chromiumUnproven = await probeResource(coordinator, syntheticRequest({
    resource: {kind: 'chromium', label: 'synthetic'},
    operation: 'launch',
    purpose: 'browser-unproven',
    policy: {revision: 'policy-browser-allow', permissions: {launch: 'allow'}},
    environment: {id: 'synthetic-browser-allow', capabilities: {chromium: 'available'}},
  }))
  assert.equal(chromiumUnproven.state, 'available')
  assert.equal(chromiumUnproven.executed, false)
  assert.equal(chromiumUnproven.probe.status, 'unproven')
  assert.equal(chromiumUnproven.probe.reason, 'CENTRAL_RUNTIME_REQUIRED')

  const secondPolicy = {
    revision: 'policy-second-root',
    permissions: {write: 'allow'},
    authorizedRoots: [{path: secondRoot, operations: ['write'], purposes: ['second-probe']}],
  }
  assert.throws(
    () => coordinator.submit(syntheticRequest({
      resource: {kind: 'secondRoot', path: siblingRoot},
      operation: 'write',
      purpose: 'second-probe',
      policy: secondPolicy,
      environment: {id: 'synthetic-second', capabilities: {}},
    })),
    error => error instanceof ResourceError && error.code === ERROR_CODES.PATH_UNSAFE,
  )
  const secondProbe = await probeResource(coordinator, syntheticRequest({
    resource: {kind: 'secondRoot', path: secondRoot},
    operation: 'write',
    purpose: 'second-probe',
    policy: secondPolicy,
    environment: {id: 'synthetic-second', capabilities: {}},
  }))
  assert.equal(secondProbe.executed, true)
  assert.equal(secondProbe.probe.status, 'passed')
  assert.equal(fs.existsSync(join(secondRoot, '.orchestrator')), false)
  coordinator.cleanupRun()
})

test('A20: EPERM, prerequisito assente ed errore del test restano distinti e non si ripetono', async t => {
  const root = tempDirectory(t, 'ux06-a20-errors-')
  const coordinator = new ResourceCoordinator({root, runId: 'run-a20-errors'})
  const cases = [
    {purpose: 'perm', error: Object.assign(new Error('negato'), {code: 'EPERM'}), status: 'denied', reason: 'PERMISSION_DENIED', errorCode: 'EPERM'},
    {purpose: 'missing', error: Object.assign(new Error('assente'), {code: 'ENOENT'}), status: 'missing', reason: 'PREREQUISITE_MISSING', errorCode: 'ENOENT'},
    {purpose: 'test-error', error: new Error('guasto sintetico'), status: 'error', reason: 'TEST_ERROR', errorCode: 'TEST_ERROR'},
  ]
  for (const item of cases) {
    const request = syntheticRequest({
      resource: {kind: 'hardlink', label: item.purpose},
      operation: 'create-link',
      purpose: item.purpose,
      policy: {revision: `policy-${item.purpose}`, permissions: {'create-link': 'allow'}},
      environment: {id: `synthetic-${item.purpose}`, capabilities: {hardlink: 'available'}},
    })
    const submission = coordinator.submit(request)
    let calls = 0
    const first = await coordinator.execute({request, submission, handler: () => {
      calls += 1
      throw item.error
    }})
    assert.equal(first.status, item.status)
    assert.equal(first.reason, item.reason)
    assert.equal(first.errorCode, item.errorCode)
    const second = await coordinator.execute({request, submission, handler: () => {
      calls += 1
      throw item.error
    }})
    assert.equal(second.status, item.status)
    assert.equal(second.reused, true)
    assert.equal(calls, 1)
  }
  const measured = coordinator.measure()
  assert.equal(measured.centralizedOperations, 3)
  assert.equal(measured.denials, 1)
  assert.equal(measured.missing, 1)
  coordinator.cleanupRun()
})

test('A20: un crash dopo l’avvio non ripete l’esecuzione e richiede riconciliazione', async t => {
  const root = tempDirectory(t, 'ux06-a20-crash-')
  const env = childEnvironment(t)
  const coordinator = new ResourceCoordinator({root, runId: 'run-a20-crash'})
  const request = syntheticRequest({
    resource: {kind: 'sqlite', label: 'crash'},
    operation: 'write',
    purpose: 'crash-probe',
    risk: 2,
    policy: {revision: 'policy-crash'},
    environment: {id: 'synthetic-crash', capabilities: {sqlite: 'available'}},
  })
  const submission = coordinator.submit(request)
  assert.equal(submission.reservation.role, 'owner')
  coordinator.decideHost({request, decision: 'allow', evidenceId: 'host-crash-allow'})
  const crashScript = `
    import {readFileSync} from 'node:fs'
    import {ResourceCoordinator} from ${JSON.stringify(MODULE_URL)}
    const data = JSON.parse(readFileSync(0, 'utf8'))
    const coordinator = new ResourceCoordinator({root: data.root, runId: data.runId})
    await coordinator.execute({
      request: data.request,
      submission: data.submission,
      handler: () => process.exit(0),
    })
  `
  const crashed = await runNodeChild(crashScript, {root, runId: 'run-a20-crash', request, submission}, env)
  assert.equal(crashed.code, 0, crashed.stderr)
  assert.equal(coordinator.measure().uncertainExecutions, 1)
  const blocked = coordinator.cleanupRun()
  assert.equal(blocked.runRemoved, false)
  assert.equal(blocked.refused[0].code, ERROR_CODES.RECONCILIATION_REQUIRED)
  assert.equal(fs.existsSync(submission.space.path), true)

  let blindCalls = 0
  const interrupted = await coordinator.execute({
    request,
    submission,
    handler: () => { blindCalls += 1 },
  })
  assert.equal(interrupted.status, 'running')
  assert.equal(interrupted.reason, 'RECONCILIATION_REQUIRED')
  assert.equal(interrupted.reconcileRequired, true)
  assert.equal(blindCalls, 0)

  const reconciled = coordinator.reconcile({
    request,
    status: 'passed',
    evidenceId: 'synthetic-reconcile-01',
  })
  assert.equal(reconciled.status, 'passed')
  assert.equal(coordinator.measure().uncertainExecutions, 0)
  const cleanup = coordinator.cleanupRun()
  assert.equal(cleanup.runRemoved, true)
})

test('A20: il preflight espone quattro stati, tabella sanificata e notifiche host N/D', t => {
  const root = tempDirectory(t, 'ux06-table-')
  const results = [
    preflightRequest({root, request: syntheticRequest({operation: 'read'})}),
    preflightRequest({
      root,
      request: syntheticRequest({
        resource: {kind: 'sqlite', label: 'main'},
        operation: 'write',
        risk: 2,
        environment: {id: 'synthetic-table', capabilities: {sqlite: 'available'}},
      }),
    }),
    preflightRequest({
      root,
      request: syntheticRequest({policy: {revision: 'deny-write', permissions: {write: 'deny'}}}),
    }),
    preflightRequest({
      root,
      request: syntheticRequest({
        resource: {kind: 'chromium', label: 'main'},
        operation: 'launch',
        policy: {revision: 'browser-missing'},
        environment: {id: 'synthetic-table', capabilities: {chromium: 'missing'}},
      }),
    }),
  ]
  assert.deepEqual(results.map(item => item.stateLabel), ['disponibile', 'ignota', 'negata', 'mancante'])
  const table = buildPreflightTable(results)
  assert.equal(table.rows.length, 4)
  assert.equal(table.residualNeeds.length, 3)
  assert.match(table.text, /Risorsa\s+\|\s+Operazione\s+\|\s+Stato\s+\|\s+Alternativa\s+\|\s+Azione utente/)
  assert.match(table.text, /ignota/)
  assert.match(table.text, /mancante/)
  assert.equal(JSON.stringify(table).includes(root), false)
  assert.equal(ORACLE.resources.hostPrompts, null)
})

function copyRunnerFiles(root) {
  fs.mkdirSync(root, {recursive: true})
  for (const file of ['test-runner.mjs', 'ux-resources.mjs']) {
    fs.copyFileSync(join(HERE, file), join(root, file))
  }
  return root
}

function copyRunnerFixture(t) {
  const root = copyRunnerFiles(tempDirectory(t, 'ux06-runner-root-'))
  const sentinelRoot = tempDirectory(t, 'ux06-runner-sentinel-')
  const codexHome = join(sentinelRoot, 'codex-home')
  const temp = join(sentinelRoot, 'temp')
  fs.mkdirSync(codexHome)
  fs.mkdirSync(temp)
  const configPath = join(codexHome, 'config.toml')
  const configContent = 'sentinel = "non modificare"\n'
  fs.writeFileSync(configPath, configContent)
  const env = {
    ...process.env,
    CODEX_HOME: codexHome,
    CODEX_THREAD_ID: 'synthetic-parent',
    TEMP: temp,
    TMP: temp,
    OPENAI_API_KEY: 'synthetic-secret-value',
  }
  delete env.PLAYWRIGHT_BROWSERS_PATH
  return {
    root,
    runner: join(root, 'test-runner.mjs'),
    env,
    configPath,
    configContent,
  }
}

function setupFakeBrowser(t, runnerRoot, baseEnv) {
  const browserCache = join(runnerRoot, 'browser-cache')
  const browserProfile = tempDirectory(t, 'ux06-profile-')
  const fakeBin = join(browserProfile, '.local', 'bin')
  const fakePython = join(browserProfile, '.local', 'share', 'playwright-python', '.venv', 'Scripts', 'python.exe')
  fs.mkdirSync(browserCache, {recursive: true})
  fs.mkdirSync(fakeBin, {recursive: true})
  fs.mkdirSync(dirname(fakePython), {recursive: true})
  fs.writeFileSync(fakePython, 'synthetic Python placeholder\n')
  fs.writeFileSync(
    join(fakeBin, process.platform === 'win32' ? 'playwright-python.cmd' : 'playwright-python'),
    '@echo off\r\n"%USERPROFILE%\\.local\\share\\playwright-python\\.venv\\Scripts\\python.exe" %*\r\n',
  )
  return {
    browserCache,
    browserProfile,
    fullEnv: {
      ...baseEnv,
      USERPROFILE: browserProfile,
      HOME: browserProfile,
      PATH: fakeBin + delimiter + (baseEnv.PATH || ''),
      PLAYWRIGHT_BROWSERS_PATH: browserCache,
    },
    expectedBrowserCommand: process.platform === 'win32'
      ? fakePython
      : join(fakeBin, 'playwright-python'),
  }
}

function runRunnerCli(fixture, args, env = fixture.env) {
  return spawnSync(process.execPath, [fixture.runner, ...args], {
    cwd: fixture.root,
    env,
    encoding: 'utf8',
    windowsHide: true,
  })
}

const PASSING_UNIT = `
import test from 'node:test'
import assert from 'node:assert/strict'
import {statSync} from 'node:fs'
import {basename, dirname, join, relative, sep} from 'node:path'
test('ambiente sintetico', () => {
  const profile = dirname(process.env.CODEX_HOME)
  const outside = relative(process.cwd(), profile)
  assert.ok(outside === '..' || outside.startsWith('..' + sep))
  assert.match(basename(profile), /^cxo-t-/)
  assert.notEqual(profile, process.cwd())
  assert.equal(profile.includes(sep + '.orchestrator' + sep + 'sandbox' + sep), false)
  assert.equal(dirname(process.env.USERPROFILE), profile)
  assert.equal(process.env.TEMP, join(profile, 'temp'))
  assert.equal(process.env.TMP, process.env.TEMP)
  assert.match(process.env.CODEX_THREAD_ID, /^synthetic-test-/)
  assert.notEqual(process.env.CODEX_HOME, process.env.TEMP)
  assert.notEqual(process.env.HOME, process.env.TEMP)
  assert.equal(process.env.OPENAI_API_KEY, undefined)
  assert.equal(process.env.PLAYWRIGHT_BROWSERS_PATH, undefined)
  assert.ok(statSync(process.env.CODEX_HOME).isDirectory())
})
`

test('A21: argomenti arbitrari respinti e unit/integration/errori/skip/missing del runner', t => {
  assert.equal(parseRunnerArgs(['--help']).help, true)
  assert.throws(() => parseRunnerArgs(['--suite', 'unit', '--file', 'altro.test.mjs']),
    error => error instanceof ResourceError && error.code === ERROR_CODES.RUNNER_USAGE)
  assert.throws(() => parseRunnerArgs(['--suite', 'all']),
    error => error instanceof ResourceError && error.code === ERROR_CODES.RUNNER_USAGE)
  const fixture = copyRunnerFixture(t)
  fs.writeFileSync(join(fixture.root, 'sample.test.mjs'), PASSING_UNIT)
  const badArgs = runRunnerCli(fixture, ['--suite', 'unit', '--filter', 'x'])
  assert.equal(badArgs.status, EXIT_CODES.invalid_usage)

  const unit = runRunnerCli(fixture, ['--suite', 'unit', '--json'])
  assert.equal(unit.status, EXIT_CODES.passed, unit.stderr)
  const unitReport = JSON.parse(unit.stdout)
  assert.equal(unitReport.status, 'passed')
  assert.equal(unitReport.steps[0].tests.pass, 1)
  assert.equal(unitReport.isolation.synthetic, true)
  assert.equal(fs.existsSync(join(fixture.root, '.orchestrator', 'sandbox')), false)
  assert.equal(fs.readFileSync(fixture.configPath, 'utf8'), fixture.configContent)

  fs.writeFileSync(join(fixture.root, 'flow.integration.test.mjs'), `
    import test from 'node:test'
    import assert from 'node:assert/strict'
    test('integrazione sintetica', () => assert.equal(2 + 2, 4))
  `)
  const integration = runRunnerCli(fixture, ['--suite', 'integration', '--json'])
  assert.equal(integration.status, EXIT_CODES.passed, integration.stderr)
  assert.equal(JSON.parse(integration.stdout).steps[0].tests.pass, 1)

  fs.writeFileSync(join(fixture.root, 'failing.test.mjs'), `
    import test from 'node:test'
    import assert from 'node:assert/strict'
    test('fallimento sintetico', () => assert.equal(1, 2))
  `)
  const failed = runRunnerCli(fixture, ['--suite', 'unit', '--json'])
  assert.equal(failed.status, EXIT_CODES.failed)
  assert.equal(JSON.parse(failed.stdout).status, 'failed')
  fs.unlinkSync(join(fixture.root, 'failing.test.mjs'))

  fs.writeFileSync(join(fixture.root, 'skipped.test.mjs'), `
    import test from 'node:test'
    test('test saltato sintetico', {skip: true}, () => {})
  `)
  const skipped = runRunnerCli(fixture, ['--suite', 'unit', '--json'])
  assert.equal(skipped.status, EXIT_CODES.skipped, skipped.stderr)
  const skippedReport = JSON.parse(skipped.stdout)
  assert.equal(skippedReport.status, 'skipped')
  assert.equal(skippedReport.steps[0].tests.skipped, 1)
  fs.unlinkSync(join(fixture.root, 'skipped.test.mjs'))

  const missing = runRunnerCli(fixture, ['--suite', 'browser', '--json'])
  assert.equal(missing.status, EXIT_CODES.missing_prerequisite)
  assert.equal(JSON.parse(missing.stdout).status, 'missing_prerequisite')
  assert.equal(fs.readFileSync(fixture.configPath, 'utf8'), fixture.configContent)
})

test('A21: browser e full usano solo il comando centralizzato e classificano EPERM', t => {
  const fixture = copyRunnerFixture(t)
  fs.writeFileSync(join(fixture.root, 'sample.test.mjs'), PASSING_UNIT)
  fs.writeFileSync(join(fixture.root, 'flow.integration.test.mjs'), `
    import test from 'node:test'
    test('integrazione sintetica', () => {})
  `)
  fs.writeFileSync(join(fixture.root, 'dashboard.playwright.py'), '# synthetic browser entry\n')
  const {browserCache, browserProfile, fullEnv, expectedBrowserCommand} = setupFakeBrowser(t, fixture.root, fixture.env)
  const plan = buildSuitePlan({suite: 'full', root: fixture.root, env: fullEnv})
  assert.deepEqual(plan.steps.map(step => step.name), ['node-unit', 'node-integration', 'browser'])
  assert.ok(plan.steps[2].args.some(arg => arg.includes('dashboard.playwright.py')))
  assert.equal(plan.steps[2].command.toLowerCase(), expectedBrowserCommand.toLowerCase())
  assert.equal(plan.steps[2].shell, false)
  assert.equal(plan.steps[2].envExtra.PLAYWRIGHT_BROWSERS_PATH, browserCache)
  assert.equal(plan.steps[2].envExtra.PLAYWRIGHT_SKIP_BROWSER_GC, '1')

  const calls = []
  let coordinationPresent = false
  const fakeSpawn = (command, args, options) => {
    calls.push({command, args, options})
    coordinationPresent = fs.existsSync(join(fixture.root, '.orchestrator', 'sandbox'))
    if (args.includes('--test')) {
      return {status: 0, stdout: '# tests 1\n# pass 1\n# fail 0\n# skipped 0\n', stderr: ''}
    }
    return {status: 0, stdout: '', stderr: ''}
  }
  const full = runTestSuite({suite: 'full', root: fixture.root, env: fullEnv, spawn: fakeSpawn})
  assert.equal(full.status, 'passed')
  assert.equal(full.exitCode, EXIT_CODES.passed)
  assert.deepEqual(full.steps.map(step => step.name), ['node-unit', 'node-integration', 'browser'])
  assert.equal(calls.length, 3)
  const browserCall = calls.find(call => call.args.some(arg => arg.includes('dashboard.playwright.py')))
  assert.equal(browserCall.command.toLowerCase(), expectedBrowserCommand.toLowerCase())
  assert.equal(browserCall.options.shell, false)
  assert.equal(browserCall.options.env.PLAYWRIGHT_BROWSERS_PATH, browserCache)
  assert.equal(browserCall.options.env.PLAYWRIGHT_SKIP_BROWSER_GC, '1')
  assert.notEqual(browserCall.options.env.USERPROFILE, browserProfile)
  const childProfile = dirname(browserCall.options.env.CODEX_HOME)
  const tempBase = fs.realpathSync(tmpdir())
  assert.ok(childProfile.toLowerCase().startsWith((tempBase + sep).toLowerCase()))
  assert.equal(childProfile.toLowerCase().startsWith(fixture.root.toLowerCase()), false)
  assert.equal(dirname(browserCall.options.env.USERPROFILE), childProfile)
  assert.equal(browserCall.options.env.CODEX_HOME.includes(`${sep}.orchestrator${sep}sandbox${sep}`), false)
  assert.equal(coordinationPresent, true)
  assert.equal(fs.existsSync(childProfile), false)
  const nodeCall = calls.find(call => call.args.includes('--test'))
  assert.equal(nodeCall.options.env.PLAYWRIGHT_BROWSERS_PATH, undefined)
  assert.equal(nodeCall.options.env.CODEX_HOME, browserCall.options.env.CODEX_HOME)
  assert.equal(fs.existsSync(join(fixture.root, '.orchestrator', 'sandbox')), false)

  const browser = runTestSuite({suite: 'browser', root: fixture.root, env: fullEnv, spawn: fakeSpawn})
  assert.equal(browser.status, 'passed')
  assert.deepEqual(browser.steps.map(step => step.name), ['browser'])

  const permission = runTestSuite({
    suite: 'unit',
    root: fixture.root,
    env: fullEnv,
    spawn: () => ({error: Object.assign(new Error('negato'), {code: 'EPERM'})}),
  })
  assert.equal(permission.status, 'permission_denied')
  assert.equal(permission.exitCode, EXIT_CODES.permission_denied)
  assert.equal(fs.existsSync(join(fixture.root, '.orchestrator', 'sandbox')), false)
  assert.equal(fs.readFileSync(fixture.configPath, 'utf8'), fixture.configContent)
})

test('A21: radice temporanea lunga, ambiente isolato e comando browser diretto', t => {
  const base = tempDirectory(t, 'ux06-long-')
  const root = join(base, 'l'.repeat(220), 'runner')
  copyRunnerFiles(root)
  fs.writeFileSync(join(root, 'sample.test.mjs'), PASSING_UNIT)
  fs.writeFileSync(join(root, 'flow.integration.test.mjs'), `
    import test from 'node:test'
    test('integrazione sintetica lunga', () => {})
  `)
  fs.writeFileSync(join(root, 'dashboard.playwright.py'), '# synthetic browser entry\n')
  const sentinel = tempDirectory(t, 'ux06-long-env-')
  const codexHome = join(sentinel, 'codex-home')
  const temp = join(sentinel, 'temp')
  fs.mkdirSync(codexHome)
  fs.mkdirSync(temp)
  const baseEnv = {
    ...process.env,
    CODEX_HOME: codexHome,
    CODEX_THREAD_ID: 'synthetic-parent',
    TEMP: temp,
    TMP: temp,
    OPENAI_API_KEY: 'synthetic-secret-value',
  }
  delete baseEnv.PLAYWRIGHT_BROWSERS_PATH
  const {fullEnv, expectedBrowserCommand} = setupFakeBrowser(t, root, baseEnv)
  const scriptPath = join(root, 'dashboard.playwright.py')
  const plan = buildSuitePlan({suite: 'full', root, env: fullEnv})
  assert.deepEqual(plan.steps.map(step => step.name), ['node-unit', 'node-integration', 'browser'])
  assert.ok(plan.steps[2].args[0].endsWith('dashboard.playwright.py'))
  if (process.platform === 'win32' && scriptPath.length >= 248) {
    assert.ok(plan.steps[2].args[0].startsWith('\\\\?\\'))
  }
  assert.equal(plan.steps[2].command.toLowerCase(), expectedBrowserCommand.toLowerCase())

  const calls = []
  const fakeSpawn = (command, args, options) => {
    calls.push({command, args, options})
    if (args.includes('--test')) {
      return {status: 0, stdout: '# tests 1\n# pass 1\n# fail 0\n# skipped 0\n', stderr: ''}
    }
    return {status: 0, stdout: '', stderr: ''}
  }
  const report = runTestSuite({suite: 'full', root, env: fullEnv, spawn: fakeSpawn})
  assert.equal(report.status, 'passed')
  assert.equal(calls.length, 3)
  const browserCall = calls.find(call => call.args.some(arg => arg.includes('dashboard.playwright.py')))
  assert.equal(browserCall.command.toLowerCase(), expectedBrowserCommand.toLowerCase())
  assert.equal(browserCall.options.shell, false)
  assert.notEqual(browserCall.options.env.USERPROFILE, fullEnv.USERPROFILE)
  const longTempBase = fs.realpathSync(tmpdir())
  assert.ok(browserCall.options.env.CODEX_HOME.toLowerCase().startsWith((longTempBase + sep).toLowerCase()))
  assert.equal(browserCall.options.env.CODEX_HOME.startsWith(root), false)
  if (process.platform === 'win32') assert.ok(browserCall.options.env.CODEX_HOME.length < 248)
  assert.equal(fs.existsSync(dirname(browserCall.options.env.CODEX_HOME)), false)
  assert.equal(fs.existsSync(join(root, '.orchestrator', 'sandbox')), false)
  assert.deepEqual(fs.readdirSync(codexHome), [])
})
