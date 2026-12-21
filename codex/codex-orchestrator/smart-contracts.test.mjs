import test from 'node:test'
import assert from 'node:assert/strict'
import fs, { readFileSync } from 'node:fs'
import os from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import * as contracts from './plugins/codex-orchestrator/smart/contracts.mjs'
import {
  DEFAULT_SMART_CONFIG,
  PLUGIN_PATHS,
  SMART_ACTIONS,
  SMART_BLOCKED_REASONS,
  SMART_CONTRACT_VERSION,
  SMART_DELEGATE_REASONS,
  SMART_DIRECT_REASONS,
  SMART_EVENT_TYPES,
  SMART_EXPORT_COLUMNS,
  SMART_REASONS,
  SMART_SCHEMA_VERSION,
  SMART_SPLIT_REASONS,
  canReserveWorker,
  isPathInside,
  modelIdFromRoute,
  resolveSmartPaths,
  routeFromModelId,
  validateAnalyticsProjection,
  validateAnalyticsRow,
  validateBudgetSnapshot,
  validateDecision,
  validateHostInput,
  validateReservation,
  validateReviewLink,
  validateRoute,
  validateSmartConfig,
  validateSmartEvent,
  validateSmartEventStream,
  validateSmartInput,
  routesEqual
} from './plugins/codex-orchestrator/smart/contracts.mjs'

const fixture = name => JSON.parse(readFileSync(
  new URL(`./fixtures/smart-delegation/${name}`, import.meta.url), 'utf8'
))
const interfaces = fixture('contracts/interfaces.json')
const configAndHost = fixture('config-and-host.json')
const actions = fixture('actions.json')
const events = fixture('events.json')
const review = fixture('review.json')
const economics = fixture('economics.json')
const paths = fixture('paths.json')
const rejections = fixture('rejections.json')

function clone(value) {
  return structuredClone(value)
}

function applyPatch(target, patch) {
  let parent = target
  for (const key of patch.path.slice(0, -1)) parent = parent[key]
  const last = patch.path.at(-1)
  if (patch.op === 'delete') delete parent[last]
  else if (patch.op === 'set') parent[last] = clone(patch.value)
  else assert.fail(`Operazione di rifiuto sconosciuta: ${patch.op}`)
}

function close(actual, expected, tolerance = 1e-12) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} non coincide con ${expected}`)
}

test('SD-02 – export, versioni, motivi e proprietà congelati', () => {
  assert.equal(SMART_SCHEMA_VERSION, 1)
  assert.equal(SMART_CONTRACT_VERSION, 'smart-delegation-v1')
  assert.deepEqual(
    Object.keys(contracts).sort(),
    [...interfaces.exports.named].sort()
  )
  assert.deepEqual(SMART_ACTIONS, ['direct', 'delegate', 'split', 'blocked'])
  assert.deepEqual(SMART_EVENT_TYPES, ['decided', 'worker_linked', 'finished', 'reconciled'])
  assert.deepEqual(DEFAULT_SMART_CONFIG, configAndHost.configs.find(row => row.name === 'factory').value)
  for (const reason of interfaces.sharedReasonCodes.required) assert.ok(SMART_REASONS.includes(reason))
  assert.ok(SMART_DELEGATE_REASONS.every(reason => SMART_REASONS.includes(reason)))
  assert.ok(SMART_DIRECT_REASONS.every(reason => SMART_REASONS.includes(reason)))
  assert.ok(SMART_SPLIT_REASONS.every(reason => SMART_REASONS.includes(reason)))
  assert.ok(SMART_BLOCKED_REASONS.every(reason => SMART_REASONS.includes(reason)))

  assert.deepEqual(
    interfaces.tickets.map(ticket => ticket.id),
    ['SD-03', 'SD-04', 'SD-05', 'SD-06', 'SD-07', 'SD-08', 'SD-09', 'SD-10', 'SD-11', 'SD-12']
  )
  const owned = new Set()
  for (const ticket of interfaces.tickets) {
    assert.ok(ticket.owner.length > 0)
    assert.ok(Array.isArray(ticket.writes))
    assert.ok(Array.isArray(ticket.consumes))
    assert.ok(Array.isArray(ticket.exports))
    for (const entry of ticket.writes) {
      assert.ok(['P', 'N'].includes(entry.root))
      const key = `${entry.root}:${entry.path}`
      assert.ok(!owned.has(key), `Proprietà duplicata: ${key}`)
      owned.add(key)
    }
  }
  for (const ticket of interfaces.tickets) {
    for (const consumed of ticket.consumes) {
      if (!consumed.startsWith('fixtures/')) continue
      const target = new URL(`./${consumed}`, import.meta.url)
      assert.ok(fs.existsSync(target), `Fixture dichiarata assente: ${consumed}`)
    }
  }
  assert.ok(fs.existsSync(new URL('./plugins/codex-orchestrator/smart/contracts.mjs', import.meta.url)))
  assert.equal(PLUGIN_PATHS.contracts, 'smart/contracts.mjs')
  assert.equal(PLUGIN_PATHS.dailySetup, 'setups/daily.json')
  assert.equal(PLUGIN_PATHS.analyticsSmartMetrics, 'analytics/metrics/smart.mjs')
  assert.equal(interfaces.http.smartEndpoint, '/api/analytics/smart')
  assert.equal(interfaces.exportsCsv.columns, 'SMART_EXPORT_COLUMNS')
})

test('SD-02 – configurazioni, host e conversioni di rotta valide', () => {
  for (const { value } of configAndHost.configs) {
    const before = JSON.stringify(value)
    assert.equal(validateSmartConfig(value), value)
    assert.equal(JSON.stringify(value), before)
  }
  assert.equal(configAndHost.configs.find(row => row.name === 'factory').value.enabled, false)
  assert.equal(configAndHost.configs.find(row => row.name === 'daily').value.enabled, true)

  for (const host of Object.values(configAndHost.hosts)) {
    validateHostInput(host)
    if (host.chat.identity === 'unknown') {
      assert.equal(host.chat.route, null)
      assert.equal(host.chat.idKnown, false)
      assert.equal(host.chat.chatRef, null)
    }
    if (host.chat.identity === 'observed') assert.ok(routesEqual(host.chat.route, host.chat.configuredRoute))
    if (host.chat.identity === 'divergent') assert.ok(!routesEqual(host.chat.route, host.chat.configuredRoute))
  }

  for (const route of Object.values(configAndHost.routes)) validateRoute(route)
  for (const conversion of configAndHost.routeConversions) {
    assert.deepEqual(routeFromModelId(conversion.modelId, conversion.effort), conversion.route)
    assert.equal(
      modelIdFromRoute(conversion.route),
      conversion.route.provider === 'openai' ? conversion.route.model : conversion.modelId
    )
  }
  assert.equal(
    modelIdFromRoute(routeFromModelId('opencode-go/deepseek-v4.1-flash', 'high')),
    'opencode-go/deepseek-v4.1-flash'
  )
})

test('SD-02 – input, azioni direct/delegate/split/blocked e budget', () => {
  const names = new Set()
  for (const entry of actions.cases) {
    validateSmartInput(entry.input)
    validateDecision(entry.decision)
    names.add(entry.decision.action)
    if (entry.decision.action === 'split') {
      const synthesis = entry.decision.units.filter(unit => unit.kind === 'synthesis')
      assert.equal(synthesis.length, 1)
      assert.equal(entry.decision.units.at(-1).unitId, synthesis[0].unitId)
      assert.equal(synthesis[0].role, 'supervisor')
      assert.equal(synthesis[0].route, null)
      assert.ok(entry.decision.units.slice(0, -1).every(unit => synthesis[0].dependsOn.includes(unit.unitId)))
    } else {
      assert.equal(entry.decision.units, undefined)
    }
  }
  assert.deepEqual([...names].sort(), ['blocked', 'delegate', 'direct', 'split'])
  const repetitive = actions.cases.find(entry => entry.name === 'delegate_repetitive_unknown_volume')
  assert.equal(repetitive.decision.estimatedNetContextTokens, null)
  assert.equal(repetitive.decision.confidence, 'low')
  assert.ok(repetitive.decision.reasons.includes('repetitive_batch'))

  for (const budget of Object.values(actions.budgets)) validateBudgetSnapshot(budget)
  for (const check of actions.reservationChecks) {
    assert.deepEqual(canReserveWorker(actions.budgets[check.budget], check.args), check.expected)
  }
  for (const reservation of actions.reservations) validateReservation(reservation)
})

test('SD-02 – eventi, stream, riconciliazione e collegamento review', () => {
  assert.equal(events.streams.length, 4)
  const seenTypes = new Set()
  for (const { events: stream } of events.streams) {
    const before = JSON.stringify(stream)
    for (const event of stream) {
      validateSmartEvent(event)
      seenTypes.add(event.type)
    }
    validateSmartEventStream(stream)
    assert.equal(JSON.stringify(stream), before)
    stream.forEach((event, index) => {
      assert.equal(event.eventId, `${event.decisionId}-E${event.revision}`)
      assert.equal(event.revision, index + 1)
    })
  }
  assert.deepEqual([...seenTypes].sort(), [...SMART_EVENT_TYPES].sort())
  for (const { value } of review.links) validateReviewLink(value)

  const delegateStream = events.streams.find(row => row.name === 'delegate_with_reconciliation').events
  const splitStream = events.streams.find(row => row.name === 'split_with_independent_review_link').events
  const directStream = events.streams.find(row => row.name === 'direct_terminal').events

  const oversized = clone(delegateStream[2])
  oversized.reasons = ['completed', 'report_too_long']
  oversized.report.tokenEstimate = 650
  oversized.report.withinLimit = false
  validateSmartEvent(oversized)

  const takeover = clone(delegateStream[2])
  takeover.outcome = 'takeover'
  takeover.verification = 'not_verified'
  takeover.reasons = ['human_intervention']
  validateSmartEvent(takeover)
  takeover.reasons = ['completed']
  assert.throws(() => validateSmartEvent(takeover), { code: 'MISSING_FIELD' })

  const policyRefusal = clone(delegateStream[2])
  policyRefusal.outcome = 'blocked'
  policyRefusal.verification = 'not_verified'
  policyRefusal.reasons = ['policy_denied']
  validateSmartEvent(policyRefusal)

  for (const reason of ['unavailable', 'already_handled']) {
    const decision = clone(actions.cases.find(row => row.name === 'blocked_risk_identity').decision)
    decision.reasons = [reason]
    validateDecision(decision)
  }

  const afterDirect = clone(delegateStream[1])
  afterDirect.decisionId = directStream[0].decisionId
  afterDirect.requestGroupId = directStream[0].requestGroupId
  afterDirect.supervisorRef = directStream[0].supervisorRef
  afterDirect.revision = 2
  afterDirect.eventId = `${afterDirect.decisionId}-E2`
  assert.throws(() => validateSmartEvent(afterDirect, directStream[0]), { code: 'TERMINAL_DECISION' })

  const stale = clone(delegateStream[2])
  stale.revision = 5
  stale.eventId = `dec_delegate_1-E5`
  assert.throws(() => validateSmartEvent(stale, delegateStream[1]), { code: 'STALE_REVISION' })

  const wrongSupervisor = clone(delegateStream[1])
  wrongSupervisor.supervisorRef = 'sup_other'
  assert.throws(() => validateSmartEvent(wrongSupervisor, delegateStream[0]), { code: 'SUPERVISOR_MISMATCH' })

  const finishWithoutLink = clone(delegateStream[2])
  finishWithoutLink.revision = 2
  finishWithoutLink.eventId = 'dec_delegate_1-E2'
  assert.throws(
    () => validateSmartEventStream([delegateStream[0], finishWithoutLink]),
    { code: 'INVALID_RELATION' }
  )

  const badReconcile = clone(delegateStream[3])
  badReconcile.replacesEventId = 'dec_delegate_1-E99'
  assert.throws(() => validateSmartEventStream([...delegateStream.slice(0, 3), badReconcile]), { code: 'INVALID_RELATION' })

  const unlinkedReview = clone(splitStream)
  unlinkedReview[2].reviewLink.authorRunRef = 'run_unknown'
  assert.throws(() => validateSmartEventStream(unlinkedReview), { code: 'INVALID_RELATION' })

  const synthesisWorker = clone(splitStream)
  synthesisWorker[1].unitId = 'unit_synthesis_1'
  assert.throws(() => validateSmartEventStream(synthesisWorker), { code: 'INVALID_RELATION' })
})

test('SD-02 – proiezione economica A/B/C calcolata indipendentemente', () => {
  validateAnalyticsProjection(economics.projection)
  for (const row of economics.projection.rows) validateAnalyticsRow(row)

  const comparable = economics.requests.filter(row => row.comparable)
  const observed = economics.requests.reduce((sum, row) => sum + row.observedOpenAiTokens, 0)
  const external = economics.requests.reduce((sum, row) => sum + row.externalTokens, 0)
  const reference = comparable.reduce((sum, row) => sum + row.referenceOpenAiTokens, 0)
  const observedComparable = comparable.reduce((sum, row) => sum + row.observedOpenAiTokens, 0)
  const delta = reference - observedComparable
  const reductionPct = 100 * delta / reference
  const coverage = comparable.length / economics.requests.length

  assert.equal(observed, 6500)
  assert.equal(external, 10600)
  assert.equal(reference, 12000)
  assert.equal(observedComparable, 5500)
  assert.equal(delta, 6500)
  close(reductionPct, economics.expected.reductionPct)
  close(Number(reductionPct.toFixed(2)), economics.expected.reductionDisplayPct)
  close(coverage, economics.expected.coverage)
  assert.deepEqual(economics.projection.summary, {
    ...economics.projection.summary,
    observedOpenAiTokens: observed,
    externalTokens: external,
    comparableReferenceOpenAiTokens: reference,
    comparableObservedOpenAiTokens: observedComparable,
    deltaTokens: delta,
    reductionPct,
    coverage
  })

  const b = economics.requests.find(row => row.decisionId === 'req_B')
  const bDelta = b.referenceOpenAiTokens - b.observedOpenAiTokens
  assert.equal(bDelta, -500)
  assert.equal(100 * bDelta / b.referenceOpenAiTokens, -25)
  const c = economics.requests.find(row => row.decisionId === 'req_C')
  assert.equal(c.comparable, false)
  assert.equal(c.excludedReason, 'no_comparison')
  assert.deepEqual(economics.projection.exclusions, [{
    decisionId: 'req_C',
    requestGroupId: 'group_C',
    reason: 'no_comparison'
  }])

  const aCost = economics.costCases.A
  close(aCost.economicDelta, aCost.referenceOpenAi - (aCost.observedOpenAi + aCost.external))
  assert.equal(aCost.economicDelta, 0.05)
  assert.equal(economics.costCases.missingExternalPrice.economicDelta, null)
  assert.deepEqual(economics.costCases.missingExternalPrice.tokensPreserved, {
    observedOpenAi: 3000,
    external: 8500
  })
  assert.equal(economics.costCases.mixedCurrency.economicDelta, null)
  assert.deepEqual(Object.keys(economics.costCases.mixedCurrency.byCurrency).sort(), ['EUR', 'USD'])

  for (const column of SMART_EXPORT_COLUMNS) {
    if (['provider', 'model', 'effort'].includes(column)) {
      assert.ok(Object.hasOwn(economics.projection.rows[0], 'route'))
    } else if (column === 'projectKey') {
      // Campo opzionale per le fixture senza chiave progetto esplicita.
      assert.ok(Object.hasOwn(economics.projection.rows[0], 'projectRef'))
    } else {
      assert.ok(Object.hasOwn(economics.projection.rows[0], column), `Colonna CSV non mappata: ${column}`)
    }
  }
})

test('SD-02 – percorsi condivisi sotto CODEX_HOME temporaneo', () => {
  const previous = process.env.CODEX_HOME
  const tempRoot = fs.mkdtempSync(join(os.tmpdir(), 'cxo-smart-contracts-'))
  const tempCodexHome = join(tempRoot, '.codex')
  fs.mkdirSync(tempCodexHome)
  try {
    process.env.CODEX_HOME = tempCodexHome
    const resolved = resolveSmartPaths(undefined, {
      projectKey: paths.projectKey,
      requestGroupId: paths.requestGroupId
    })
    assert.equal(resolved.codexHome, resolve(tempCodexHome))
    for (const [key, segments] of Object.entries(paths.expectedSegments)) {
      assert.equal(resolved[key], join(resolve(tempCodexHome), ...segments), key)
    }
    assert.ok(!isPathInside(fileURLToPath(new URL('.', import.meta.url)), resolved.smartDir))
    assert.ok(isPathInside(resolved.smartDir, resolved.requestEventFile))
    assert.ok(isPathInside(resolved.analyticsDir, resolved.analyticsDb))
    assert.equal(resolved.requestStateFile, join(
      resolved.projectStateDir, `${paths.requestGroupId}.json`
    ))
    assert.equal(resolved.requestEventFile, join(
      resolved.projectEventsDir, `${paths.requestGroupId}.jsonl`
    ))

    for (const invalid of paths.invalidOptions) {
      assert.throws(() => resolveSmartPaths(tempCodexHome, invalid.options), { code: invalid.code })
    }
    for (const check of paths.insideChecks) {
      assert.equal(isPathInside(check.base, check.target), check.expected)
    }
  } finally {
    if (previous === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = previous
    fs.rmSync(tempRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

test('SD-02 – rifiuti strutturali, privacy e chiavi sconosciute', () => {
  const base = {
    config: configAndHost.configs[0].value,
    host: configAndHost.hosts.observedDaily,
    input: actions.cases[0].input,
    directDecision: actions.cases.find(row => row.name === 'direct_short').decision,
    delegateDecision: actions.cases.find(row => row.name === 'delegate_large').decision,
    splitDecision: actions.cases.find(row => row.name === 'split_analysis').decision,
    blockedDecision: actions.cases.find(row => row.name === 'blocked_risk_identity').decision,
    freshBudget: actions.budgets.fresh,
    oneReservedBudget: actions.budgets.oneReserved,
    reservation: actions.reservations[0],
    review: review.links[0].value,
    eventDecided: events.streams.find(row => row.name === 'delegate_with_reconciliation').events[0],
    eventLinked: events.streams.find(row => row.name === 'delegate_with_reconciliation').events[1],
    eventFinished: events.streams.find(row => row.name === 'delegate_with_reconciliation').events[2],
    eventReconciled: events.streams.find(row => row.name === 'delegate_with_reconciliation').events[3],
    analyticsRow: economics.projection.rows[0],
    projection: economics.projection
  }
  assert.ok(rejections.cases.length >= 40)
  for (const entry of rejections.cases) {
    const value = clone(base[entry.base])
    assert.ok(base[entry.base] !== undefined, `Base assente: ${entry.base}`)
    for (const patch of entry.patches) applyPatch(value, patch)
    const validator = contracts[entry.validator]
    assert.equal(typeof validator, 'function', entry.validator)
    assert.throws(
      () => validator(value),
      error => error?.code === entry.code,
      `${entry.name}: atteso ${entry.code}`
    )
  }

  const polluted = JSON.parse(`{
    "enabled": false,
    "activation": "invoked",
    "minNetContextTokens": 1500,
    "maxReportTokens": 600,
    "maxWorkersPerRequest": 2,
    "maxDispatchWaves": 1,
    "preferCurrentSupervisor": true,
    "__proto__": { "enabled": true }
  }`)
  assert.throws(() => validateSmartConfig(polluted), { code: 'UNKNOWN_FIELD' })
  assert.throws(() => validateDecision(null), { code: 'INVALID_FIELD' })
  assert.throws(() => validateSmartEventStream([{}, {}]), { code: 'UNKNOWN_TYPE' })

  const duplicateRow = clone(economics.projection)
  duplicateRow.rows[2].decisionId = duplicateRow.rows[0].decisionId
  assert.throws(() => validateAnalyticsProjection(duplicateRow), { code: 'DUPLICATE_ID' })

  const duplicateEvent = clone(events.streams[0].events)
  duplicateEvent.push(clone(duplicateEvent[0]))
  duplicateEvent[1].revision = 2
  duplicateEvent[1].eventId = `${duplicateEvent[1].decisionId}-E2`
  assert.throws(() => validateSmartEventStream(duplicateEvent), { code: 'TERMINAL_DECISION' })

  const unknownContent = clone(base.eventFinished)
  unknownContent.transcript = 'synthetic private text'
  assert.throws(() => validateSmartEvent(unknownContent), { code: 'UNKNOWN_FIELD' })
  const badRoute = clone(configAndHost.routes.flashHigh)
  badRoute.provider = '../deepseek'
  assert.throws(() => validateRoute(badRoute), { code: 'INVALID_FIELD' })
})
