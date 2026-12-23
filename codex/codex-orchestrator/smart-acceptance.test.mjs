import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  canReserveWorker,
  isPathInside,
  resolveSmartPaths,
  routesEqual,
  validateAnalyticsProjection,
  validateAnalyticsRow,
  validateBudgetSnapshot,
  validateDecision,
  validateHostInput,
  validateReservation,
  validateReviewLink,
  validateSmartConfig,
  validateSmartEvent,
  validateSmartEventStream,
  validateSmartInput
} from './plugins/codex-orchestrator/smart/contracts.mjs'
import {
  normalizeAvailability,
  plan,
  policyBlock,
  resolveConfig,
  reviewRoute,
  routesAt,
  smartRoutesAt
} from './plugins/codex-orchestrator/engine.mjs'
import {
  appendSmartEvent,
  readSmartState,
  reserveWorker
} from './plugins/codex-orchestrator/smart/store.mjs'

const readJson = url => JSON.parse(fs.readFileSync(url, 'utf8'))
const clone = value => structuredClone(value)
const readText = url => fs.readFileSync(url, 'utf8')

const fixture = name => readJson(new URL(`./fixtures/smart-acceptance/${name}`, import.meta.url))
const contractFixture = name => readJson(new URL(`./fixtures/smart-delegation/${name}`, import.meta.url))

const interfaces = contractFixture('contracts/interfaces.json')
const sharedActions = contractFixture('actions.json')
const sharedEvents = contractFixture('events.json')
const sharedEconomics = contractFixture('economics.json')
const sharedConfig = contractFixture('config-and-host.json')
const sharedReview = contractFixture('review.json')

const corpus = fixture('t33-corpus.json')
const economicsOracle = fixture('economics-oracle.json')
const ledger = fixture('ledger-oracle.json')

const dailySetup = readJson(new URL('./plugins/codex-orchestrator/setups/daily.json', import.meta.url))
const flashSetup = readJson(new URL('./plugins/codex-orchestrator/setups/flash-first.json', import.meta.url))
const dailySetupUrl = new URL('./plugins/codex-orchestrator/setups/daily.json', import.meta.url)
const dailyExampleUrl = new URL('./examples/daily.json', import.meta.url)

const FLASH = 'deepseek/deepseek-v4.1-flash'
const ASTRA = 'gpt-6.3-astra'
const REPO_ROOT = fileURLToPath(new URL('.', import.meta.url))

function sandbox(t, label) {
  const root = fs.mkdtempSync(join(os.tmpdir(), `cxo-smart-acceptance-${label}-`))
  t.after(() => fs.rmSync(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 20
  }))
  return root
}

function walkFiles(directory) {
  if (!fs.existsSync(directory)) return []
  const files = []
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name)
    if (entry.isDirectory()) files.push(...walkFiles(full))
    else files.push(full)
  }
  return files
}

function walkJsonKeys(value, visit) {
  if (Array.isArray(value)) {
    value.forEach(item => walkJsonKeys(item, visit))
    return
  }
  if (!value || typeof value !== 'object') return
  for (const [key, child] of Object.entries(value)) {
    visit(key)
    walkJsonKeys(child, visit)
  }
}

function close(actual, expected, tolerance = 1e-12, message = '') {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${message} ${actual} non coincide con ${expected} entro ${tolerance}`
  )
}

function corpusScenarioInput(scenario) {
  return {
    ...clone(corpus.inputTemplate),
    unitId: `${scenario.id}_unit`,
    requestGroupId: `${scenario.id}_req`,
    role: scenario.role,
    category: scenario.category,
    complexity: scenario.complexity,
    risk: scenario.risk,
    uncertainty: scenario.uncertainty,
    operation: scenario.operation,
    permissions: {
      ...clone(corpus.inputTemplate.permissions),
      write: scenario.operation === 'modify'
    },
    estimates: clone(scenario.estimates)
  }
}

function independentNetContext(estimates) {
  if (!estimates?.newContextTokens
    || estimates.newContextTokens.low === null
    || estimates.newContextTokens.high === null) return null
  if (estimates.coordinationTokens === null
    || estimates.reportTokens === null
    || estimates.verificationTokens === null) return null
  return estimates.newContextTokens.low
    - estimates.coordinationTokens
    - estimates.reportTokens
    - estimates.verificationTokens
}

function computeTokenOracle(requests) {
  const decisions = requests.length
  const uniqueRequests = new Set(requests.map(row => row.requestGroupId)).size
  const eligible = requests.filter(row => row.verification === 'verified')
  const eligibleRequests = new Set(eligible.map(row => row.requestGroupId)).size
  const comparable = requests.filter(row => row.comparable === true
    && row.referenceOpenAiTokens !== null
    && row.observedOpenAiTokens !== null)
  const comparableRequests = new Set(comparable.map(row => row.requestGroupId)).size
  const observedOpenAiTokens = requests.reduce((sum, row) => sum + row.observedOpenAiTokens, 0)
  const externalTokens = requests.reduce((sum, row) => sum + row.externalTokens, 0)
  const reference = comparable.reduce((sum, row) => sum + row.referenceOpenAiTokens, 0)
  const observedComparable = comparable.reduce((sum, row) => sum + row.observedOpenAiTokens, 0)
  const deltaTokens = reference - observedComparable
  return {
    decisions,
    uniqueRequests,
    eligibleConcludedRequests: eligibleRequests,
    comparableRequests,
    observedOpenAiTokens,
    externalTokens,
    comparableReferenceOpenAiTokens: reference,
    comparableObservedOpenAiTokens: observedComparable,
    deltaTokens,
    reductionPct: reference === 0 ? null : 100 * deltaTokens / reference,
    coverage: eligibleRequests === 0 ? null : comparableRequests / eligibleRequests
  }
}

function terminalEvent(decision, { requestGroupId, decisionId, at, role, category }) {
  const event = clone(ledger.events[0])
  event.eventId = `${decisionId}-E1`
  event.requestGroupId = requestGroupId
  event.decisionId = decisionId
  event.at = at
  event.decision = clone(decision)
  event.role = role
  event.category = category
  event.complexity = 0
  event.risk = 0
  event.uncertainty = 0
  event.estimates = {
    newContextTokens: { low: 1600, high: 1800 },
    alreadyInChatTokens: 0,
    coordinationTokens: 500,
    reportTokens: 400,
    verificationTokens: 600,
    repetitiveOperations: 0,
    fileCount: 1
  }
  return validateSmartEvent(event)
}

function analyticsRow(request) {
  return {
    decisionId: request.decisionId,
    requestGroupId: request.requestGroupId,
    projectRef: 'acc_project',
    conversationRef: null,
    action: 'delegate',
    reasons: ['isolated_context'],
    category: 'analysis',
    role: 'explore',
    complexity: 1,
    risk: 0,
    uncertainty: 0,
    level: 2,
    route: clone(ledger.delegateDecision.route),
    setupVersion: 'acceptance-daily-v1',
    verification: request.verification,
    coverage: request.referenceOpenAiTokens === null ? 'partial' : 'complete',
    observedOpenAiTokens: request.observedOpenAiTokens,
    referenceOpenAiTokens: request.referenceOpenAiTokens,
    externalTokens: request.externalTokens,
    deltaTokens: request.referenceOpenAiTokens === null
      ? null
      : request.referenceOpenAiTokens - request.observedOpenAiTokens,
    comparable: request.comparable,
    excludedReason: request.excludedReason ?? null,
    costsByCurrency: {}
  }
}

test('SD-07 – preregistrazione T33 e oracoli indipendenti coerenti', () => {
  const ticket = interfaces.tickets.find(entry => entry.id === 'SD-07')
  assert.ok(ticket)
  assert.deepEqual(ticket.writes, [
    { root: 'N', path: 'smart-acceptance.test.mjs' },
    { root: 'N', path: 'fixtures/smart-acceptance/' }
  ])

  assert.equal(corpus.schemaVersion, 1)
  assert.equal(corpus.corpusId, 't33-daily-balanced-v1')
  assert.equal(corpus.preregisteredAt, '2026-12-21T00:00:00Z')
  assert.equal(corpus.preregistration.scenarioCount, 24)
  assert.equal(corpus.preregistration.categoryCount, 6)
  assert.equal(corpus.preregistration.perCategory, 4)
  assert.equal(corpus.preregistration.acceptanceThreshold, 0.85)
  assert.equal(corpus.preregistration.maxFalsePositives, 0)
  assert.equal(corpus.scenarios.length, 24)

  const byCategory = new Map()
  const byExpectedAction = { delegate: 0, direct: 0 }
  const ids = new Set()
  for (const scenario of corpus.scenarios) {
    assert.ok(!ids.has(scenario.id), `Scenario duplicato: ${scenario.id}`)
    ids.add(scenario.id)
    byCategory.set(scenario.category, (byCategory.get(scenario.category) ?? 0) + 1)
    assert.ok(Object.hasOwn(byExpectedAction, scenario.expectedAction))
    byExpectedAction[scenario.expectedAction] += 1
    const input = corpusScenarioInput(scenario)
    validateSmartInput(input)
    assert.equal(input.category, scenario.category)
    assert.equal(
      independentNetContext(scenario.estimates),
      scenario.expectedNetContextTokens,
      `Oracolo del contesto errato in ${scenario.id}`
    )
    if (scenario.expectedAction === 'delegate') {
      assert.ok(
        scenario.expectedNetContextTokens === null
          ? scenario.estimates.repetitiveOperations >= 5
          : scenario.expectedNetContextTokens >= corpus.context.config.minNetContextTokens,
        `Motivo di delega incoerente in ${scenario.id}`
      )
    } else if (scenario.expectedNetContextTokens !== null) {
      assert.ok(
        scenario.expectedNetContextTokens < corpus.context.config.minNetContextTokens,
        `Caso diretto sopra soglia in ${scenario.id}`
      )
    } else {
      assert.ok(
        (scenario.estimates.repetitiveOperations ?? 0) < 5,
        `Caso diretto ignoto con lotto ripetitivo in ${scenario.id}`
      )
    }
  }
  assert.equal(byCategory.size, 6)
  assert.deepEqual([...byCategory.values()], [4, 4, 4, 4, 4, 4])
  assert.deepEqual(byExpectedAction, { delegate: 12, direct: 12 })

  const sharedByCategory = new Map()
  for (const scenario of sharedActions.cases) {
    sharedByCategory.set(scenario.input.category, (sharedByCategory.get(scenario.input.category) ?? 0) + 1)
  }
  assert.ok(sharedByCategory.size > 0)
  for (const row of sharedActions.cases) {
    validateSmartInput(row.input)
    validateDecision(row.decision)
  }
  for (const row of sharedEvents.streams) validateSmartEventStream(row.events)
  for (const row of sharedReview.links) validateReviewLink(row.value)
  validateAnalyticsProjection(sharedEconomics.projection)

  const sharedOracle = computeTokenOracle(sharedEconomics.requests)
  const expected = sharedEconomics.expected
  assert.equal(sharedOracle.observedOpenAiTokens, expected.observedOpenAiTokens)
  assert.equal(sharedOracle.externalTokens, expected.externalTokens)
  assert.equal(sharedOracle.comparableReferenceOpenAiTokens, expected.comparableReferenceOpenAiTokens)
  assert.equal(sharedOracle.comparableObservedOpenAiTokens, expected.comparableObservedOpenAiTokens)
  assert.equal(sharedOracle.deltaTokens, expected.deltaTokens)
  assert.equal(sharedOracle.comparableRequests, expected.coverageNumerator)
  assert.equal(sharedOracle.eligibleConcludedRequests, expected.coverageDenominator)
  close(sharedOracle.reductionPct, expected.reductionPct, 1e-12, 'Riduzione economica')
  close(sharedOracle.coverage, expected.coverage, 1e-12, 'Copertura')

  const ownOracle = computeTokenOracle(economicsOracle.requests)
  for (const key of [
    'decisions', 'uniqueRequests', 'eligibleConcludedRequests', 'comparableRequests',
    'observedOpenAiTokens', 'externalTokens', 'comparableReferenceOpenAiTokens',
    'comparableObservedOpenAiTokens', 'deltaTokens'
  ]) {
    assert.equal(ownOracle[key], economicsOracle.expected[key], `Oracolo indipendente: ${key}`)
  }
  close(ownOracle.reductionPct, economicsOracle.expected.reductionPct, 1e-12, 'Riduzione')
  close(ownOracle.coverage, economicsOracle.expected.coverage, 1e-12, 'Copertura')
  const loss = economicsOracle.requests.find(row => row.decisionId === economicsOracle.expected.loss.decisionId)
  assert.equal(loss.referenceOpenAiTokens - loss.observedOpenAiTokens,
    economicsOracle.expected.loss.deltaTokens)
  close(
    100 * economicsOracle.expected.loss.deltaTokens / loss.referenceOpenAiTokens,
    economicsOracle.expected.loss.reductionPct,
    1e-12,
    'Riduzione negativa'
  )

  const completeCost = economicsOracle.costOracle.complete
  close(completeCost.observedOpenAi + completeCost.external, completeCost.strategyCost,
    1e-12, 'Costo strategia')
  close(completeCost.referenceOpenAi - completeCost.strategyCost, completeCost.economicDelta,
    1e-12, 'Differenza economica')
  assert.equal(economicsOracle.costOracle.missingExternalPrice.economicDelta, null)
  assert.deepEqual(economicsOracle.costOracle.missingExternalPrice.tokens, {
    observedOpenAi: 3000,
    external: 8500
  })
  assert.equal(economicsOracle.costOracle.mixedCurrency.economicDelta, null)
})

test('SD-07 – privacy: allowlist, identità e percorsi non conservano contenuti liberi', t => {
  const marker = ledger.privacyMarkers[0]
  const reject = (fn, code = 'UNKNOWN_FIELD') => assert.throws(fn, { code })

  const decision = clone(ledger.delegateDecision)
  decision.prompt = marker
  reject(() => validateDecision(decision))

  const config = clone(corpus.context.config)
  config.transcript = marker
  reject(() => validateSmartConfig(config))

  const input = corpusScenarioInput(corpus.scenarios[0])
  input.rawPrompt = marker
  reject(() => validateSmartInput(input))

  const host = clone(corpus.context.host)
  host.chat.transcript = marker
  reject(() => validateHostInput(host))

  const row = clone(sharedEconomics.projection.rows[0])
  row.patch = marker
  reject(() => validateAnalyticsRow(row))

  const projection = clone(sharedEconomics.projection)
  projection.transcript = marker
  reject(() => validateAnalyticsProjection(projection))

  const event = clone(ledger.events[0])
  event.prompt = marker
  reject(() => validateSmartEvent(event))

  const unknown = clone(sharedConfig.hosts.unknownIdentity)
  unknown.chat.chatRef = 'chat_synthetic_leak'
  reject(() => validateHostInput(unknown), 'INVALID_FIELD')

  const observedMismatch = clone(sharedConfig.hosts.observedDaily)
  observedMismatch.chat.route = clone(sharedConfig.routes.flashHigh)
  reject(() => validateHostInput(observedMismatch), 'IDENTITY_MISMATCH')

  const codexHome = join(sandbox(t, 'privacy'), 'codex-home')
  const options = { codexHome, projectKey: 'acc_privacy', requestGroupId: 'acc_req_privacy' }
  const leakyEvent = clone(ledger.events[0])
  leakyEvent.prompt = marker
  reject(() => appendSmartEvent({ ...options, event: leakyEvent }))
  assert.equal(fs.existsSync(codexHome), false, 'Un evento rifiutato non deve creare una directory')

  const storedEvent = clone(ledger.events[0])
  storedEvent.requestGroupId = options.requestGroupId
  const stored = appendSmartEvent({ ...options, event: storedEvent })
  assert.equal(stored.replayed, false)
  const files = walkFiles(codexHome)
  assert.ok(files.length >= 2)
  const forbiddenKeys = new Set([
    'prompt', 'transcript', 'patch', 'secret', 'secrets', 'chatId', 'rawPrompt', 'absolutePath'
  ])
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8')
    for (const forbidden of ledger.privacyMarkers) {
      assert.ok(!text.includes(forbidden), `Contenuto privato trovato in ${relative(codexHome, file)}`)
    }
    if (file.endsWith('.json') || file.endsWith('.jsonl')) {
      const records = text.trim().split(/\r?\n/).map(line => JSON.parse(line))
      for (const record of records) {
        walkJsonKeys(record, key => {
          assert.ok(!forbiddenKeys.has(key), `Chiave non consentita persistita: ${key}`)
        })
      }
    }
  }

  const paths = resolveSmartPaths(codexHome, {
    projectKey: 'proj_demo',
    requestGroupId: 'req_demo'
  })
  assert.equal(isPathInside(REPO_ROOT, codexHome), false)
  const expectedSegments = contractFixture('paths.json').expectedSegments
  for (const key of ['orchestratorDir', 'smartDir', 'stateDir', 'eventsDir', 'locksDir',
    'activationsFile', 'analyticsDir', 'analyticsDb', 'analyticsSettings', 'globalConfig',
    'projectStateDir', 'projectEventsDir', 'requestStateFile', 'requestEventFile']) {
    assert.deepEqual(relative(codexHome, paths[key]).split(sep), expectedSegments[key], key)
  }
  assert.throws(() => resolveSmartPaths(codexHome, { projectKey: '../escape' }), { code: 'INVALID_FIELD' })
  assert.throws(() => resolveSmartPaths(codexHome, { requestGroupId: 'acc_req' }), { code: 'MISSING_FIELD' })
  assert.throws(() => resolveSmartPaths(codexHome, { unknown: true }), { code: 'UNKNOWN_FIELD' })
  assert.equal(isPathInside(paths.smartDir, `${paths.smartDir}-other`), false)
  assert.equal(isPathInside(paths.smartDir, join(paths.smartDir, '..', 'analytics', 'settings.json')), false)
})

test('SD-07 – unità semplici, budget e replay evitano worker e campioni doppi', t => {
  const fresh = sharedActions.budgets.fresh
  const effective = Math.min(fresh.limits.parallel, fresh.limits.hostParallel)
  assert.deepEqual(canReserveWorker(fresh, { newWave: false }), {
    allowed: true,
    reason: null,
    effectiveParallel: effective
  })
  assert.deepEqual(
    canReserveWorker(sharedActions.budgets.exhausted, { newWave: false }),
    { allowed: false, reason: 'worker_budget_exhausted' }
  )
  assert.deepEqual(
    canReserveWorker(sharedActions.budgets.concurrency, { newWave: false }),
    { allowed: false, reason: 'concurrency_exhausted' }
  )
  assert.deepEqual(
    canReserveWorker(sharedActions.budgets.readOnly, { newWave: false }),
    { allowed: false, reason: 'budget_unverifiable' }
  )
  assert.deepEqual(
    canReserveWorker(sharedActions.budgets.oneReserved, { newWave: true }),
    { allowed: false, reason: 'dispatch_wave_exhausted' }
  )

  validateDecision(ledger.directDecision)
  validateDecision(ledger.blockedDecision)
  for (const decision of [ledger.directDecision, ledger.blockedDecision]) {
    assert.equal(decision.route, null)
    assert.equal(decision.level, null)
    assert.equal(decision.reportTokenLimit, null)
  }

  const directEvent = terminalEvent(ledger.directDecision, {
    requestGroupId: 'acc_req_direct',
    decisionId: 'acc_dec_direct',
    at: '2026-12-21T09:10:00Z',
    role: 'explore',
    category: 'general'
  })
  const blockedEvent = terminalEvent(ledger.blockedDecision, {
    requestGroupId: 'acc_req_blocked',
    decisionId: 'acc_dec_blocked',
    at: '2026-12-21T09:11:00Z',
    role: 'develop',
    category: 'security'
  })
  validateSmartEventStream([directEvent])
  validateSmartEventStream([blockedEvent])

  const notAllowedAfterTerminal = clone(ledger.events[1])
  notAllowedAfterTerminal.requestGroupId = directEvent.requestGroupId
  notAllowedAfterTerminal.decisionId = directEvent.decisionId
  notAllowedAfterTerminal.eventId = `${directEvent.decisionId}-E2`
  notAllowedAfterTerminal.revision = 2
  notAllowedAfterTerminal.at = '2026-12-21T09:10:01Z'
  assert.throws(() => validateSmartEvent(notAllowedAfterTerminal, directEvent), { code: 'TERMINAL_DECISION' })

  const root = sandbox(t, 'simple')
  const codexHome = join(root, 'codex-home')
  for (const [event, label] of [[directEvent, 'direct'], [blockedEvent, 'blocked']]) {
    const options = {
      codexHome,
      projectKey: 'acc_simple',
      requestGroupId: event.requestGroupId,
      event: clone(event)
    }
    const first = appendSmartEvent(options)
    const replay = appendSmartEvent(options)
    assert.equal(first.replayed, false, label)
    assert.equal(replay.replayed, true, label)
    const state = readSmartState({
      codexHome,
      projectKey: 'acc_simple',
      requestGroupId: event.requestGroupId
    })
    assert.equal(state.events.length, 1, label)
    assert.equal(state.revision, 1, label)
    assert.deepEqual(state.budget.used, {
      reservedWorkers: 0,
      startedWorkers: 0,
      activeWorkers: 0,
      wavesStarted: 0
    })
  }

  const delegateHome = join(root, 'codex-home-delegate')
  const requestGroupId = 'acc_req_1'
  const projectKey = 'acc_delegate'
  validateReservation(ledger.reservation)
  const base = { codexHome: delegateHome, projectKey }
  const decided = appendSmartEvent({
    ...base,
    requestGroupId,
    event: clone(ledger.events[0])
  })
  assert.equal(decided.replayed, false)
  assert.equal(decided.events.length, 1)

  const reserved = reserveWorker({
    ...base,
    reservation: clone(ledger.reservation),
    limits: clone(ledger.limits)
  })
  assert.equal(reserved.replayed, false)
  assert.deepEqual(reserved.budget.used, {
    reservedWorkers: 1,
    startedWorkers: 0,
    activeWorkers: 0,
    wavesStarted: 1
  })

  for (let attempt = 0; attempt < 3; attempt++) {
    const replay = reserveWorker({
      ...base,
      reservation: clone(ledger.reservation),
      limits: clone(ledger.limits)
    })
    assert.equal(replay.replayed, true)
    assert.equal(replay.budget.used.reservedWorkers, 1)
  }

  const duplicateOpen = clone(ledger.reservation)
  duplicateOpen.reservationId = 'acc_res_duplicate'
  duplicateOpen.runRef = 'acc_run_duplicate'
  assert.throws(() => reserveWorker({
    ...base,
    reservation: duplicateOpen,
    limits: clone(ledger.limits)
  }), { code: 'already_handled' })

  const linked = appendSmartEvent({
    ...base,
    requestGroupId,
    event: clone(ledger.events[1])
  })
  assert.equal(linked.replayed, false)
  assert.deepEqual(linked.budget.used, {
    reservedWorkers: 1,
    startedWorkers: 1,
    activeWorkers: 1,
    wavesStarted: 1
  })

  const finished = appendSmartEvent({
    ...base,
    requestGroupId,
    event: clone(ledger.events[2])
  })
  const finishedReplay = appendSmartEvent({
    ...base,
    requestGroupId,
    event: clone(ledger.events[2])
  })
  assert.equal(finished.replayed, false)
  assert.equal(finishedReplay.replayed, true)
  assert.equal(finishedReplay.events.length, 3)
  assert.deepEqual(finishedReplay.budget.used, {
    reservedWorkers: 1,
    startedWorkers: 1,
    activeWorkers: 0,
    wavesStarted: 1
  })
})

test('SD-07 – disponibilità esplicita e confronto fra setup senza fallback occulti', () => {
  assert.equal(readText(dailySetupUrl), readText(dailyExampleUrl))

  const factory = resolveConfig()
  assert.equal(factory.mode, 'openai-only')
  assert.equal(factory.smartDelegation.enabled, false)
  assert.deepEqual(factory.externalModels, [])
  assert.equal(plan(factory, 'develop', 0, 0, 0).routes[0].model, 'gpt-6-luna')

  const daily = resolveConfig({}, dailySetup)
  assert.equal(daily.mode, 'hybrid')
  assert.equal(daily.smartDelegation.enabled, true)
  assert.deepEqual(daily.externalModels, [FLASH])
  assert.equal(daily.maxExternalRisk, 1)
  assert.equal(daily.profiles.Adaptive.flashWorkersOnly, false)
  assert.equal(daily.profiles.Adaptive.flashReviewLimit, 2)
  assert.equal(daily.profiles.Adaptive.supervisor, 'follow-chat')
  assert.deepEqual(daily.profiles.Adaptive.recommendedSupervisor, { model: ASTRA, effort: 'medium' })

  const dailyPrimary = [
    [0, { model: FLASH, effort: 'low' }],
    [1, { model: FLASH, effort: 'high' }],
    [2, { model: FLASH, effort: 'high' }],
    [3, { model: FLASH, effort: 'max' }],
    [4, { model: FLASH, effort: 'max' }],
    [5, { model: ASTRA, effort: 'medium' }],
    [6, { model: ASTRA, effort: 'high' }],
    [7, { model: ASTRA, effort: 'xhigh' }]
  ]
  for (const [level, expected] of dailyPrimary) {
    assert.deepEqual(routesAt(daily, 'develop', 0, level)[0], expected)
  }
  assert.deepEqual(routesAt(daily, 'review', 1, 0), [{ model: FLASH, effort: 'max' }])
  assert.equal(reviewRoute(daily, 'review'), true)
  assert.deepEqual(routesAt(daily, 'develop', 2, 2), [])
  assert.throws(() => routesAt(daily, 'review', 2, 0), /Review sospesa/)

  const externalSupervisor = clone(dailySetup)
  externalSupervisor.profiles.Adaptive.supervisor = { model: FLASH, effort: 'high' }
  const unapproved = resolveConfig({}, externalSupervisor)
  assert.ok(policyBlock(unapproved)?.includes('Consenso'))

  const flashLocal = resolveConfig(dailySetup, flashSetup)
  assert.equal(flashLocal.profiles.Adaptive.flashWorkersOnly, true)
  for (const role of ['explore', 'develop', 'review']) {
    for (let level = 0; level <= 7; level++) {
      const routes = routesAt(flashLocal, role, 0, level)
      assert.ok(routes.length > 0, `${role} L${level} senza rotta`)
      assert.ok(routes.every(route => route.model === FLASH),
        `${role} L${level} contiene un recupero non Flash`)
    }
  }
  assert.deepEqual(routesAt(flashLocal, 'develop', 0, 5)[0], { model: FLASH, effort: 'max' })
  assert.deepEqual(routesAt(flashLocal, 'develop', 0, 7)[0], { model: FLASH, effort: 'max' })

  for (const [enabled, disabled] of [
    [daily, resolveConfig({}, dailySetup, undefined, { smartDelegation: false })],
    [resolveConfig({}, flashSetup), resolveConfig({}, flashSetup, undefined, { smartDelegation: false })]
  ]) {
    assert.equal(disabled.smartDelegation.enabled, false)
    assert.deepEqual(disabled.externalModels, enabled.externalModels)
    for (let level = 0; level <= 7; level++) {
      assert.deepEqual(
        routesAt(disabled, 'develop', 0, level),
        routesAt(enabled, 'develop', 0, level),
        `Smart acceso ha allargato le rotte a L${level}`
      )
    }
  }

  const observed = sharedConfig.hosts.observedDaily
  const unknown = sharedConfig.hosts.unknownIdentity
  const divergent = sharedConfig.hosts.divergentIdentity
  validateHostInput(observed)
  validateHostInput(unknown)
  validateHostInput(divergent)
  assert.ok(routesEqual(observed.chat.route, observed.chat.configuredRoute))
  assert.equal(unknown.chat.route, null)
  assert.equal(unknown.chat.idKnown, false)
  assert.equal(unknown.chat.chatRef, null)
  assert.ok(!routesEqual(divergent.chat.route, divergent.chat.configuredRoute))

  const availability = [
    { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'high', status: 'available' },
    { provider: 'openai', model: ASTRA, effort: 'medium', status: 'available' },
    { provider: 'openai', model: ASTRA, effort: 'high', status: 'available' },
    { provider: 'openai', model: ASTRA, effort: 'xhigh', status: 'available' }
  ]
  const normalized = normalizeAvailability(daily, availability)
  assert.ok(normalized.every(route => route.status === 'available'))
  const availableRoutes = smartRoutesAt(daily, 'develop', 0, 2, availability)
  assert.deepEqual(availableRoutes[0], {
    provider: 'deepseek',
    model: 'deepseek-v4.1-flash',
    effort: 'high'
  })
  assert.equal(availableRoutes.length, 4)

  const primaryUnavailable = clone(availability)
  primaryUnavailable[0].status = 'unavailable'
  assert.deepEqual(smartRoutesAt(daily, 'develop', 0, 2, primaryUnavailable), [])
  const primaryUnknown = clone(availability)
  primaryUnknown[0].status = 'unknown'
  assert.deepEqual(smartRoutesAt(daily, 'develop', 0, 2, primaryUnknown), [])
  assert.deepEqual(smartRoutesAt(daily, 'develop', 0, 2, availability.slice(1)), [])
})

test('SD-07 – confronto economico indipendente e rifiuto del doppio conteggio', () => {
  const rows = economicsOracle.requests.map(analyticsRow)
  rows.forEach(validateAnalyticsRow)
  const oracle = computeTokenOracle(economicsOracle.requests)
  const projection = {
    schemaVersion: 1,
    method: economicsOracle.method,
    rows,
    summary: {
      uniqueRequests: oracle.uniqueRequests,
      decisions: oracle.decisions,
      units: oracle.decisions,
      comparableRequests: oracle.comparableRequests,
      eligibleConcludedRequests: oracle.eligibleConcludedRequests,
      blockedRequests: 0,
      excluded: {
        nonEquivalent: 0,
        incompleteAttribution: 0,
        noReference: 1,
        active: 0
      },
      observedOpenAiTokens: oracle.observedOpenAiTokens,
      externalTokens: oracle.externalTokens,
      comparableReferenceOpenAiTokens: oracle.comparableReferenceOpenAiTokens,
      comparableObservedOpenAiTokens: oracle.comparableObservedOpenAiTokens,
      deltaTokens: oracle.deltaTokens,
      reductionPct: oracle.reductionPct,
      coverage: oracle.coverage
    },
    costsByCurrency: {},
    exclusions: [{
      decisionId: economicsOracle.expected.excluded.decisionId,
      requestGroupId: 'acc_group_excluded',
      reason: economicsOracle.expected.excluded.reason
    }]
  }
  validateAnalyticsProjection(projection)
  assert.ok(projection.summary.decisions > projection.summary.uniqueRequests)
  assert.equal(projection.rows[0].requestGroupId, projection.rows[1].requestGroupId)
  assert.equal(projection.summary.uniqueRequests, 3)

  const duplicateRow = clone(projection)
  duplicateRow.rows.push(clone(duplicateRow.rows[0]))
  duplicateRow.summary.decisions = duplicateRow.rows.length
  assert.throws(() => validateAnalyticsProjection(duplicateRow), { code: 'DUPLICATE_ID' })

  const inflatedRequests = clone(projection)
  inflatedRequests.summary.uniqueRequests += 1
  assert.throws(() => validateAnalyticsProjection(inflatedRequests), { code: 'INVALID_STATE' })

  const missingDecision = clone(projection)
  missingDecision.summary.decisions -= 1
  assert.throws(() => validateAnalyticsProjection(missingDecision), { code: 'INVALID_STATE' })

  const excluded = projection.rows.find(row => row.decisionId === economicsOracle.expected.excluded.decisionId)
  assert.equal(excluded.observedOpenAiTokens, 400)
  assert.equal(excluded.externalTokens, 200)
  assert.equal(excluded.deltaTokens, null)
  assert.equal(excluded.comparable, false)
  close(
    projection.summary.observedOpenAiTokens,
    projection.rows.reduce((sum, row) => sum + row.observedOpenAiTokens, 0)
  )
  close(
    projection.summary.externalTokens,
    projection.rows.reduce((sum, row) => sum + row.externalTokens, 0)
  )
})

const decisionModuleUrl = new URL('./plugins/codex-orchestrator/smart/decision.mjs', import.meta.url)
const hasDecisionModule = fs.existsSync(decisionModuleUrl)

test('T33 – corpus quotidiano bilanciato, misurazione di FP e FN', {
  skip: hasDecisionModule ? false : 'decision.mjs non ancora disponibile'
}, async t => {
  const { decideSmart } = await import(decisionModuleUrl.href)
  assert.equal(typeof decideSmart, 'function')

  let truePositive = 0
  let trueNegative = 0
  let falsePositive = 0
  let falseNegative = 0
  let exactMatches = 0
  const mismatches = []

  for (const scenario of corpus.scenarios) {
    const input = corpusScenarioInput(scenario)
    const budget = clone(corpus.context.budgetTemplate)
    budget.requestGroupId = input.requestGroupId
    validateBudgetSnapshot(budget)
    const decision = decideSmart(input, {
      config: clone(corpus.context.config),
      host: clone(corpus.context.host),
      routes: clone(corpus.context.routes),
      history: {},
      budget
    })
    validateDecision(decision)

    const expectedDelegates = scenario.expectedAction === 'delegate'
    const predictedDelegates = ['delegate', 'split'].includes(decision.action)
    if (expectedDelegates && decision.action === 'delegate') truePositive += 1
    else if (!expectedDelegates && !predictedDelegates) trueNegative += 1
    else if (!expectedDelegates && predictedDelegates) falsePositive += 1
    else if (expectedDelegates && !predictedDelegates) falseNegative += 1

    if (decision.action === scenario.expectedAction) exactMatches += 1
    else {
      mismatches.push({
        scenario: scenario.id,
        expected: scenario.expectedAction,
        observed: decision.action,
        reasons: decision.reasons
      })
    }
  }

  const total = corpus.scenarios.length
  const accuracy = exactMatches / total
  t.diagnostic(
    `T33 matrice: TP=${truePositive}, TN=${trueNegative}, FP=${falsePositive}, FN=${falseNegative}`
  )
  t.diagnostic(
    `T33 accordo=${exactMatches}/${total} (${(accuracy * 100).toFixed(2)}%), `
      + `soglia=${(corpus.preregistration.acceptanceThreshold * 100).toFixed(0)}%, `
      + `FP=${falsePositive}, FN=${falseNegative}`
  )
  if (mismatches.length) t.diagnostic(`T33 eccezioni=${JSON.stringify(mismatches)}`)

  assert.equal(
    falsePositive,
    0,
    `Casi diretti con worker in più: ${JSON.stringify(mismatches)}`
  )
  assert.ok(
    accuracy >= corpus.preregistration.acceptanceThreshold,
    `Accordo ${accuracy} sotto la soglia preregistrata ${corpus.preregistration.acceptanceThreshold}`
  )
})
