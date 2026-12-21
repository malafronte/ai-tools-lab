import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

import {
  validateDecision,
  validateSmartConfig
} from './plugins/codex-orchestrator/smart/contracts.mjs'
import {decideSmart} from './plugins/codex-orchestrator/smart/decision.mjs'
import {
  observe, recommend, sampleIdentity, summarize
} from './plugins/codex-orchestrator/learning.mjs'
import {
  advance, plan, resolveConfig, routesAt
} from './plugins/codex-orchestrator/engine.mjs'

const fixture = name => JSON.parse(readFileSync(
  new URL(`./fixtures/smart-delegation/${name}`, import.meta.url), 'utf8'))
const configAndHost = fixture('config-and-host.json')
const actions = fixture('actions.json')
const daily = configAndHost.configs.find(row => row.name === 'daily').value
const observed = configAndHost.hosts.observedDaily
const flashHigh = configAndHost.routes.flashHigh
const flashMax = configAndHost.routes.flashMax
const flashLow = configAndHost.routes.flashLow

function clone(value) {
  return structuredClone(value)
}

function caseInput(name) {
  return clone(actions.cases.find(row => row.name === name).input)
}

function context(overrides = {}) {
  return {
    config: clone(daily),
    host: clone(observed),
    routes: [clone(flashHigh)],
    ...overrides
  }
}

function decision(input, overrides) {
  const result = decideSmart(input, context(overrides))
  assert.equal(validateDecision(result), result)
  return result
}

test('SD-04 – casi canonici direct, delegate, split, blocked e batch ripetitivo', () => {
  const direct = decision(caseInput('direct_short'))
  assert.equal(direct.action, 'direct')
  assert.equal(direct.estimatedNetContextTokens, 400)
  assert.equal(direct.confidence, 'estimated')
  assert.deepEqual(direct.reasons, ['net_context_below_threshold'])
  assert.equal(direct.route, null)
  assert.equal(direct.reportTokenLimit, null)

  const delegate = decision(caseInput('delegate_large'))
  assert.equal(delegate.action, 'delegate')
  assert.equal(delegate.score, 2)
  assert.equal(delegate.level, 2)
  assert.equal(delegate.estimatedNetContextTokens, 10000)
  assert.deepEqual(delegate.reasons, ['isolated_context', 'net_context_above_threshold'])
  assert.deepEqual(delegate.route, flashHigh)
  assert.equal(delegate.reportTokenLimit, 600)
  assert.equal(delegate.workerBudgetRemaining, 2)
  assert.equal(delegate.threshold, 1500)

  const split = decision(caseInput('split_analysis'), {
    routes: [clone(flashHigh), clone(flashMax)]
  })
  assert.equal(split.action, 'split')
  assert.equal(split.estimatedNetContextTokens, 27600)
  assert.equal(split.route, null)
  assert.equal(split.level, null)
  assert.equal(split.units.filter(unit => unit.kind === 'synthesis').length, 1)
  assert.equal(split.units.at(-1).kind, 'synthesis')
  assert.equal(split.units.at(-1).role, 'supervisor')
  assert.equal(split.units.at(-1).route, null)
  assert.ok(split.units[0].route)
  assert.ok(split.units[1].route)

  const blocked = decision(caseInput('blocked_risk_identity'), {
    host: clone(configAndHost.hosts.unknownIdentity)
  })
  assert.equal(blocked.action, 'blocked')
  assert.equal(blocked.score, 5)
  assert.equal(blocked.route, null)
  assert.equal(blocked.level, null)
  assert.equal(blocked.estimatedNetContextTokens, null)
  assert.equal(blocked.confidence, 'unknown')
  assert.deepEqual(blocked.reasons, [
    'risk_exceeds_limit', 'unknown_identity', 'consent_missing'
  ])

  const repetitive = decision(caseInput('delegate_repetitive_unknown_volume'))
  assert.equal(repetitive.action, 'delegate')
  assert.equal(repetitive.level, 1)
  assert.equal(repetitive.estimatedNetContextTokens, null)
  assert.equal(repetitive.confidence, 'low')
  assert.deepEqual(repetitive.reasons, ['repetitive_batch'])
})

test('SD-04 – soglia inclusiva, limite inferiore, dati già in chat e stime negative', () => {
  const input = caseInput('delegate_large')
  const make = low => {
    const value = clone(input)
    value.estimates.newContextTokens = {low, high: low + 1000}
    value.estimates.coordinationTokens = 800
    value.estimates.reportTokens = 500
    value.estimates.verificationTokens = 200
    return value
  }
  assert.equal(decision(make(2999)).action, 'direct')
  assert.equal(decision(make(2999)).estimatedNetContextTokens, 1499)
  assert.equal(decision(make(2999)).reasons[0], 'net_context_below_threshold')

  const atThreshold = decision(make(3000))
  assert.equal(atThreshold.action, 'delegate')
  assert.equal(atThreshold.estimatedNetContextTokens, 1500)
  assert.deepEqual(atThreshold.reasons, ['isolated_context', 'benefit_meets_threshold'])

  const above = decision(make(3001))
  assert.equal(above.action, 'delegate')
  assert.equal(above.estimatedNetContextTokens, 1501)
  assert.deepEqual(above.reasons, ['isolated_context', 'net_context_above_threshold'])

  const alreadyRead = make(3000)
  alreadyRead.estimates.alreadyInChatTokens = 2500
  assert.equal(decision(alreadyRead).estimatedNetContextTokens, 1500)

  const negative = make(1200)
  const result = decision(negative)
  assert.equal(result.action, 'direct')
  assert.equal(result.estimatedNetContextTokens, -300)

  const unknown = make(3000)
  unknown.estimates.coordinationTokens = null
  const unknownResult = decision(unknown)
  assert.equal(unknownResult.action, 'direct')
  assert.equal(unknownResult.estimatedNetContextTokens, null)
  assert.equal(unknownResult.confidence, 'unknown')
  assert.equal(unknownResult.reasons[0], 'unknown_volume')
})

test('SD-04 – sicurezza, indipendenza, sola lettura e assenza di rotte', () => {
  const modify = caseInput('delegate_large')
  modify.operation = 'modify'
  modify.permissions.write = false
  const forbidden = decision(modify)
  assert.equal(forbidden.action, 'blocked')
  assert.ok(forbidden.reasons.includes('action_forbidden'))

  const independent = caseInput('split_analysis')
  independent.permissions.delegation = false
  independent.requestedAction = 'auto'
  const conflict = decision(independent)
  assert.equal(conflict.action, 'blocked')
  assert.deepEqual(conflict.reasons, ['delegation_forbidden_conflict'])

  const unavailable = caseInput('delegate_large')
  const noRoute = decision(unavailable, {routes: []})
  assert.equal(noRoute.action, 'direct')
  assert.deepEqual(noRoute.reasons, ['no_delegation_benefit'])

  const explicit = clone(unavailable)
  explicit.requestedAction = 'delegate'
  const explicitNoRoute = decision(explicit, {routes: []})
  assert.equal(explicitNoRoute.action, 'blocked')
  assert.ok(['unavailable', 'no_safe_route'].includes(explicitNoRoute.reasons[0]))

  const disabled = decision(caseInput('delegate_large'), {
    config: {...clone(daily), enabled: false}
  })
  assert.equal(disabled.action, 'blocked')
  assert.ok(disabled.reasons.includes('policy_denied'))

  validateSmartConfig(daily)
})

test('SD-04 – budget, ondate, concorrenza e split entro il numero residuo di worker', () => {
  const input = caseInput('delegate_large')
  const exhausted = clone(actions.budgets.exhausted)
  exhausted.requestGroupId = input.requestGroupId
  const noWorkers = decision(input, {budget: exhausted})
  assert.equal(noWorkers.action, 'blocked')
  assert.deepEqual(noWorkers.reasons, ['worker_budget_exhausted'])
  assert.equal(noWorkers.workerBudgetRemaining, 0)

  const readOnly = clone(actions.budgets.readOnly)
  readOnly.requestGroupId = input.requestGroupId
  const unverifiable = decision(input, {budget: readOnly})
  assert.equal(unverifiable.action, 'blocked')
  assert.deepEqual(unverifiable.reasons, ['budget_unverifiable'])

  const splitInput = caseInput('split_analysis')
  const oneLeft = clone(actions.budgets.oneReserved)
  oneLeft.requestGroupId = splitInput.requestGroupId
  const reduced = decision(splitInput, {
    routes: [clone(flashHigh), clone(flashMax)],
    budget: oneLeft
  })
  assert.equal(reduced.action, 'split')
  assert.equal(reduced.workerBudgetRemaining, 1)
  assert.equal(reduced.units.filter(unit => unit.kind === 'worker').length, 1)
  assert.equal(reduced.units.filter(unit => unit.kind === 'synthesis').length, 1)
  assert.equal(reduced.units[0].route.effort, flashHigh.effort)
})

test('SD-04 – la rotta del supervisore effettivo resta nella chat salvo indipendenza esplicita', () => {
  const input = caseInput('delegate_large')
  const supervisorContext = context({
    routes: [clone(flashHigh)],
    host: {
      ...clone(observed),
      chat: {
        ...clone(observed.chat),
        route: clone(flashHigh),
        configuredRoute: clone(flashHigh)
      }
    }
  })
  const direct = decideSmart(input, supervisorContext)
  assert.equal(direct.action, 'direct')
  assert.deepEqual(direct.reasons, ['route_matches_supervisor'])

  input.independent = true
  input.permissions.independentReview = true
  input.operation = 'test'
  const independent = decideSmart(input, supervisorContext)
  assert.equal(independent.action, 'delegate')
  assert.deepEqual(independent.route, flashHigh)
})

test('SD-04 – storico locale/globale non duplicato, provider e fase distinti, risparmio non prevale sulla qualità', () => {
  const input = caseInput('delegate_large')
  const rows = level => [{
    role: input.role,
    category: input.category,
    score: level,
    risk: input.risk,
    stage: 'initial',
    provider: flashHigh.provider,
    model: flashHigh.model,
    effort: flashHigh.effort,
    phase: 'development',
    samples: 5,
    autonomous: 0,
    assisted: 0,
    failed: 5,
    estimate: 0.1,
    successEstimate: 0.1,
    estimatedSavings: 999999
  }, {
    role: input.role,
    category: input.category,
    level,
    risk: input.risk,
    stage: 'initial',
    provider: flashMax.provider,
    model: flashMax.model,
    effort: flashMax.effort,
    phase: 'development',
    samples: 5,
    autonomous: 5,
    assisted: 0,
    failed: 0,
    estimate: 0.9,
    successEstimate: 0.9
  }]
  const selected = decision(input, {
    routes: [clone(flashHigh), clone(flashMax)],
    history: {
      minSamples: 5,
      local: rows(2),
      global: rows(2)
    }
  })
  assert.equal(selected.action, 'delegate')
  assert.deepEqual(selected.route, flashMax)

  const wrongProvider = decision(input, {
    routes: [clone(flashHigh)],
    history: {
      minSamples: 5,
      local: rows(2).map(row => ({
        ...row, provider: 'other', effort: flashHigh.effort, autonomous: 0, failed: 5
      }))
    }
  })
  assert.equal(wrongProvider.action, 'delegate')
  assert.deepEqual(wrongProvider.route, flashHigh)

  const costs = decision(input, {
    history: {estimatedCosts: {currency: 'EUR', external: 0.02, supervision: 0.03}}
  })
  assert.deepEqual(costs.estimatedCosts, {
    currency: 'EUR', external: 0.02, supervision: 0.03, complete: true
  })
})

test('SD-04 – learning: locali prima dei globali, nessun doppio conteggio, livello e identità espliciti', () => {
  const config = resolveConfig({
    externalModels: ['deepseek/deepseek-v4.1-flash'],
    maxExternalRisk: 1,
    learning: {enabled: true, global: true, minSamples: 5}
  })
  const task = plan(config, 'develop', 1, 0, 0, 'coding')
  const route = routesAt(config, 'develop', 0, task.initialLevel)[0]
  const provider = route.model.includes('/') ? route.model.split('/')[0] : 'openai'
  const leaf = route.model.includes('/') ? route.model.slice(route.model.indexOf('/') + 1) : route.model
  const row = {
    role: 'develop', category: 'coding', level: task.score, risk: 0, stage: 'initial',
    provider, phase: 'development', model: leaf, effort: route.effort,
    samples: 5, autonomous: 5, assisted: 0, failed: 0,
    costSamples: 5, totalCost: 50, meanCost: 10,
    estimate: 0.9, successEstimate: 0.9
  }
  const levelFor = action => action.feedback.evidence
    .find(item => item.level === task.initialLevel)

  const localWins = recommend(config, task, [row], () => [{
    ...row, samples: 20, autonomous: 0, failed: 20, estimate: 0.05, successEstimate: 0.05
  }])
  assert.equal(levelFor(localWins).source, 'project')
  assert.equal(levelFor(localWins).samples, 5)
  assert.equal(levelFor(localWins).success, 0.9)

  const globalWins = recommend(config, task, [{...row, samples: 3}], () => [{
    ...row, samples: 7, autonomous: 6, failed: 1, estimate: 0.8, successEstimate: 0.9
  }])
  assert.equal(levelFor(globalWins).source, 'global')
  assert.equal(levelFor(globalWins).samples, 7)

  const duplicateGlobal = levelFor(recommend(config, task, [], () => [row, row]))
  assert.equal(duplicateGlobal.samples, 5)

  const otherProvider = levelFor(recommend(config, task, [], () => [{
    ...row, provider: provider === 'openai' ? 'other' : 'openai'
  }]))
  assert.equal(otherProvider.samples, 0)
  const otherPhase = levelFor(recommend(config, task, [], () => [{...row, phase: 'review'}]))
  assert.equal(otherPhase.samples, 0)
  assert.equal(sampleIdentity({
    provider: 'p1', model: 'm', effort: 'low', phase: 'development'
  }), 'p1|m|low|development')
})

test('SD-04 – learning: lo storico ripetuto non duplica campioni e il costo basso non salva un esecutore inaffidabile', () => {
  const config = resolveConfig({learning: {enabled: true, global: true, minSamples: 5}})
  const before = {
    ...plan(config, 'develop', 1, 0, 0, 'coding'),
    run: 'run-smart-duplicate',
    phase: 'development',
    routes: [{provider: 'p1', model: 'm', effort: 'low'}]
  }
  const now = 1700000000000
  const once = observe(before, advance(config, before, 'verified'), 'verified', now, 0.1)
  const repeated = {
    ...once,
    observations: [...once.observations, {...once.observations[0], outcome: 'failed'}]
  }
  const rows = summarize([once, repeated], 90, now, {'p1/m': ['low']})
  assert.equal(rows.length, 1)
  assert.equal(rows[0].samples, 1)
  assert.equal(rows[0].autonomous, 1)

  const task = plan(config, 'develop', 3, 0, 2)
  const initialRoute = routesAt(config, 'develop', 0, task.initialLevel)[0]
  const cheaperRoute = routesAt(config, 'develop', 0, 2)[0]
  const routeRow = (route, overrides) => {
    const full = route.model.includes('/')
    return {
      role: 'develop', category: task.category, score: task.score, risk: 0, stage: 'initial',
      provider: full ? route.model.split('/')[0] : 'openai', phase: 'development',
      model: full ? route.model.slice(route.model.indexOf('/') + 1) : route.model,
      effort: route.effort, samples: 5, assisted: 0, autonomous: 5, failed: 0,
      costSamples: 5, totalCost: 50, meanCost: 10,
      estimate: 0.9, successEstimate: 0.9,
      ...overrides
    }
  }
  const poorCheap = routeRow(cheaperRoute, {
    score: 2, autonomous: 0, failed: 5, estimate: 0.1, successEstimate: 0.1,
    totalCost: 0.05, meanCost: 0.01
  })
  const reliable = routeRow(initialRoute, {
    score: task.score, autonomous: 5, failed: 0, estimate: 0.9,
    successEstimate: 0.9, totalCost: 50, meanCost: 10
  })
  const chosen = recommend(config, task, [poorCheap, reliable])
  assert.equal(chosen.feedback.level, task.initialLevel)
})
