import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  advance, catalog, minimumLevel, missing, normalizeAvailability, plan,
  policyBlock, requirements, resolveConfig, reviewRoute, routesAt, smartRoutesAt
} from './plugins/codex-orchestrator/engine.mjs'
import { recommend } from './plugins/codex-orchestrator/learning.mjs'
import {
  DEFAULT_SMART_CONFIG, validateRoute
} from './plugins/codex-orchestrator/smart/contracts.mjs'

const FLASH = 'deepseek/deepseek-v4.1-flash'
const ASTRA = 'gpt-6.3-astra'
const setupUrl = name => new URL(`./plugins/codex-orchestrator/setups/${name}.json`, import.meta.url)
const exampleUrl = name => new URL(`./examples/${name}.json`, import.meta.url)
const fixtureUrl = file => new URL(`./fixtures/smart-delegation/${file}`, import.meta.url)
const readJson = url => JSON.parse(readFileSync(url, 'utf8'))
const dailySetup = readJson(setupUrl('daily'))
const dailyConfig = resolveConfig({}, dailySetup)
const fixture = readJson(fixtureUrl('config-and-host.json'))

let isolatedHome
let previousCodexHome
before(() => {
  previousCodexHome = process.env.CODEX_HOME
  isolatedHome = mkdtempSync(join(tmpdir(), 'smart-daily-test-'))
  process.env.CODEX_HOME = isolatedHome
})
after(() => {
  if (previousCodexHome === undefined) delete process.env.CODEX_HOME
  else process.env.CODEX_HOME = previousCodexHome
  rmdirSync(isolatedHome)
})

const patchLevels = changes => dailySetup.profiles.Adaptive.levels.map((_, index) => changes[index] ?? {})

test('Daily e esempio sono identici, con default di fabbrica invariati', () => {
  assert.equal(readFileSync(setupUrl('daily'), 'utf8'), readFileSync(exampleUrl('daily'), 'utf8'))
  assert.deepEqual(dailySetup.smartDelegation, { enabled: true })
  assert.deepEqual(dailySetup.providerPolicy, {
    mode: 'hybrid',
    allowedModels: [FLASH],
    maxExternalRisk: 1
  })
  assert.equal(dailySetup.profiles.Adaptive.supervisor, 'follow-chat')
  assert.deepEqual(dailySetup.profiles.Adaptive.recommendedSupervisor,
    { model: ASTRA, effort: 'medium' })
  assert.equal(dailySetup.profiles.Adaptive.flashWorkersOnly, false)
  assert.equal(dailySetup.profiles.Adaptive.flashReviewLimit, 2)
  assert.equal(dailySetup.profiles.Adaptive.reviewAndEscalation, true)
  assert.equal(dailySetup.profiles.Adaptive.levels.length, 8)
  for (const row of dailySetup.profiles.Adaptive.levels.slice(5))
    assert.equal(row.external, null)

  assert.equal(dailyConfig.mode, 'hybrid')
  assert.deepEqual(dailyConfig.externalModels, [FLASH])
  assert.equal(dailyConfig.maxExternalRisk, 1)
  assert.deepEqual(dailyConfig.smartDelegation, { ...DEFAULT_SMART_CONFIG, enabled: true })

  const factory = resolveConfig()
  assert.equal(factory.mode, 'openai-only')
  assert.deepEqual(factory.externalModels, [])
  assert.deepEqual(factory.smartDelegation, DEFAULT_SMART_CONFIG)
  assert.equal(plan(factory, 'develop', 0, 0, 0).routes[0].model, 'gpt-6-luna')
})

test('smartDelegation fonde globale, progetto e richiesta con validazione stretta', () => {
  const global = {
    smartDelegation: {
      enabled: true,
      activation: 'auto',
      maxWorkersPerRequest: 3
    }
  }
  const project = {
    smartDelegation: {
      activation: 'session',
      maxReportTokens: 900
    }
  }
  const request = { smartDelegation: { preferCurrentSupervisor: false } }
  const c = resolveConfig(global, project, undefined, {}, request)
  assert.deepEqual(c.smartDelegation, {
    enabled: true,
    activation: 'session',
    minNetContextTokens: 1500,
    maxReportTokens: 900,
    maxWorkersPerRequest: 3,
    maxDispatchWaves: 1,
    chatIndicator: true,
    preferCurrentSupervisor: false
  })
  assert.deepEqual(global, {
    smartDelegation: { enabled: true, activation: 'auto', maxWorkersPerRequest: 3 }
  })

  const denied = resolveConfig({}, project, undefined, {},
    { smartDelegation: { enabled: false } })
  assert.equal(denied.smartDelegation.enabled, false)
  assert.equal(resolveConfig(global, {}, undefined, { automationAllowed: false })
    .smartDelegation.activation, 'invoked')
  assert.equal(resolveConfig(global, project, undefined, { sessionConsent: false })
    .smartDelegation.activation, 'invoked')
  assert.equal(resolveConfig(global, {}, undefined, { smartDelegation: false })
    .smartDelegation.enabled, false)

  for (const invalid of [
    { enabled: 'yes' },
    { enabled: 1 },
    { activation: 'always' },
    { minNetContextTokens: -1 },
    { minNetContextTokens: 100001 },
    { minNetContextTokens: 1.5 },
    { minNetContextTokens: Number.NaN },
    { maxReportTokens: 99 },
    { maxReportTokens: 4001 },
    { maxWorkersPerRequest: 0 },
    { maxWorkersPerRequest: 9 },
    { maxWorkersPerRequest: 1.5 },
    { maxDispatchWaves: 0 },
    { maxDispatchWaves: 4 },
    { preferCurrentSupervisor: 1 },
    { sconosciuta: true }
  ]) {
    assert.throws(() => resolveConfig({ smartDelegation: invalid }))
  }
})

test('scala Daily: Flash L0-L4, Astra L5-L7, tetto automatico e override manuali', () => {
  const cases = [
    { axes: [0, 0, 0], score: 0, level: 0, first: { model: FLASH, effort: 'low' } },
    { axes: [1, 0, 0], score: 1, level: 1, first: { model: FLASH, effort: 'high' } },
    { axes: [2, 0, 0], score: 2, level: 2, first: { model: FLASH, effort: 'high' } },
    { axes: [3, 0, 0], score: 3, level: 3, first: { model: FLASH, effort: 'max' } },
    { axes: [3, 1, 0], score: 4, level: 4, first: { model: FLASH, effort: 'max' } },
    { axes: [3, 1, 1], score: 5, level: 5, first: { model: ASTRA, effort: 'medium' } }
  ]
  for (const role of ['explore', 'develop', 'test', 'debug', 'docs']) {
    for (const item of cases) {
      const result = plan(dailyConfig, role, ...item.axes)
      assert.equal(result.score, item.score)
      assert.equal(result.initialLevel, item.level)
      assert.deepEqual(result.routes[0], item.first)
    }
  }

  assert.deepEqual(routesAt(dailyConfig, 'develop', 0, 0), [
    { model: FLASH, effort: 'low' },
    { model: ASTRA, effort: 'medium' },
    { model: ASTRA, effort: 'high' },
    { model: ASTRA, effort: 'xhigh' }
  ])
  assert.deepEqual(routesAt(dailyConfig, 'develop', 0, 4), [
    { model: FLASH, effort: 'max' },
    { model: ASTRA, effort: 'medium' },
    { model: ASTRA, effort: 'high' },
    { model: ASTRA, effort: 'xhigh' }
  ])
  assert.deepEqual(routesAt(dailyConfig, 'develop', 0, 5), [
    { model: ASTRA, effort: 'medium' },
    { model: ASTRA, effort: 'high' },
    { model: ASTRA, effort: 'xhigh' }
  ])

  for (const [uncertainty, score] of [[1, 6], [2, 7]]) {
    const capped = plan(dailyConfig, 'develop', 3, 2, uncertainty)
    assert.equal(capped.score, score)
    assert.equal(capped.initialLevel, 5)
    assert.deepEqual(capped.routes[0], { model: ASTRA, effort: 'medium' })
  }
  assert.equal(plan(dailyConfig, 'develop', 0, 0, 0, 'general', 6).initialLevel, 6)
  assert.deepEqual(plan(dailyConfig, 'develop', 0, 0, 0, 'general', 6).routes[0],
    { model: ASTRA, effort: 'high' })
  assert.equal(plan(dailyConfig, 'develop', 0, 0, 0, 'general', 7).initialLevel, 7)
  assert.deepEqual(plan(dailyConfig, 'develop', 0, 0, 0, 'general', 7).routes[0],
    { model: ASTRA, effort: 'xhigh' })
  assert.throws(() => plan(dailyConfig, 'develop', 0, 0, 0, 'general', 8), /--level=6/)
  assert.throws(() => plan(resolveConfig({ profile: 'Balanced' }), 'develop', 0, 0, 0, 'general', 6),
    /--level=6/)

  const manual = resolveConfig({}, {
    ...dailySetup,
    profiles: {
      Adaptive: {
        ...dailySetup.profiles.Adaptive,
        levels: patchLevels({
          0: { externalEffort: 'max' },
          5: { model: 'gpt-6.2-sol', effort: 'high' }
        })
      }
    }
  })
  assert.deepEqual(plan(manual, 'develop', 0, 0, 0).routes[0], { model: FLASH, effort: 'max' })
  assert.deepEqual(plan(manual, 'develop', 3, 1, 1).routes[0], { model: 'gpt-6.2-sol', effort: 'high' })
})

test('Daily non ripiega su Astra per rischio, assenza di Flash o indisponibilità', () => {
  assert.equal(policyBlock(dailyConfig, 2), null)
  for (let level = 0; level <= 4; level++)
    assert.deepEqual(routesAt(dailyConfig, 'develop', 2, level), [])
  assert.throws(() => plan(dailyConfig, 'develop', 2, 2, 0), /Delega sospesa/)
  assert.deepEqual(routesAt(dailyConfig, 'develop', 2, 5)[0], { model: ASTRA, effort: 'medium' })

  const untrusted = resolveConfig({}, dailySetup, undefined, {
    sensitive: true,
    sensitiveProviders: ['deepseek']
  })
  assert.match(policyBlock(untrusted), /supervisore non attendibile/)

  const unapproved = resolveConfig({}, dailySetup, { allowedModels: [], maxExternalRisk: 0 })
  assert.deepEqual(unapproved.externalModels, [])
  assert.deepEqual(routesAt(unapproved, 'develop', 0, 0), [])
  assert.throws(() => plan(unapproved, 'develop', 0, 0, 0), /Delega sospesa/)

  const start = plan(dailyConfig, 'develop', 0, 0, 0)
  const unavailable = advance(dailyConfig, start, 'unavailable')
  assert.equal(unavailable.action, 'blocked')
  assert.equal(unavailable.attempt, 1)
  const explicit = plan(dailyConfig, 'develop', 0, 0, 0, 'general', 6)
  assert.equal(advance(dailyConfig, explicit, 'unavailable').action, 'blocked')

  const firstFailure = advance(dailyConfig, start, 'failed')
  assert.equal(firstFailure.action, 'replace')
  assert.equal(firstFailure.attempt, 2)
  assert.deepEqual(firstFailure.routes[firstFailure.attempt - 1], { model: ASTRA, effort: 'medium' })
  let state = firstFailure
  for (let n = 0; n < 5 && !['takeover', 'blocked', 'verified'].includes(state.action); n++)
    state = advance(dailyConfig, state, 'failed')
  assert.equal(state.action, 'takeover')
  assert.ok(state.attempt <= 2)

  const moreBudget = resolveConfig({}, {
    ...dailySetup,
    loop: { maxAttempts: 3 }
  })
  let planned = plan(moreBudget, 'develop', 0, 0, 0)
  planned = advance(moreBudget, planned, 'failed')
  planned = advance(moreBudget, planned, 'failed')
  assert.equal(planned.action, 'replace')
  assert.equal(planned.attempt, 3)
  assert.deepEqual(planned.routes[2], { model: ASTRA, effort: 'high' })

  const help = advance(dailyConfig, start, 'help', 'H1')
  assert.equal(help.action, 'guide')
  assert.equal(help.pending, 'H1')
  assert.throws(() => advance(dailyConfig, help, 'reply', 'H2'))
  assert.equal(advance(dailyConfig, help, 'reply', 'H1').action, 'resume')
})

test('review Daily usa Flash max L4, limita review-loop e preserva le impostazioni esplicite', () => {
  const configured = resolveConfig({
    reviewLoop: {
      enabled: true,
      maxRounds: 5,
      maxFixPasses: 4,
      maxReviewRetries: 2,
      maxWorkerStarts: 7,
      budget: { maxTokens: 12345 }
    }
  }, dailySetup)
  assert.equal(configured.reviewLoop.enabled, true)
  assert.equal(configured.reviewLoop.maxRounds, 2)
  assert.equal(configured.reviewLoop.maxFixPasses, 1)
  assert.equal(configured.reviewLoop.maxFixAttemptsPerFinding, 1)
  assert.equal(configured.reviewLoop.maxReviewRetries, 0)
  assert.equal(configured.reviewLoop.maxWorkerStarts, 7)
  assert.equal(configured.reviewLoop.budget.maxTokens, 12345)
  assert.equal(dailyConfig.reviewLoop.enabled, false)

  assert.equal(reviewRoute(configured, 'review'), true)
  for (const role of ['explore', 'develop', 'test', 'debug', 'docs'])
    assert.equal(reviewRoute(configured, role), false)
  assert.equal(minimumLevel(configured, 'review', 0), 4)
  assert.equal(minimumLevel(configured, 'develop', 3), 2)

  for (const [role, risk] of [['review', 0], ['review', 1], ['debug', 1]]) {
    const result = plan(configured, role, 3, risk, 2)
    if (role === 'review') {
      assert.equal(result.initialLevel, 4)
      assert.deepEqual(result.routes, [{ model: FLASH, effort: 'max' }])
    }
  }
  assert.throws(() => plan(configured, 'review', 0, 0, 0, 'general', 6), /riservata/)
  assert.throws(() => plan(configured, 'review', 0, 2, 0), /Review sospesa/)

  for (const event of ['failed', 'unavailable', 'stalled', 'stop']) {
    const result = plan(configured, 'review', 0, 0, 0)
    assert.equal(advance(configured, result, event).action, 'blocked')
  }
  const review = plan(configured, 'review', 0, 0, 0)
  const help = advance(configured, review, 'help', 'H1')
  assert.equal(advance(configured, help, 'reply', 'H1').action, 'resume')
  assert.equal(advance(configured, review, 'verified').action, 'verified')
})

test('configurazioni globali/locali, cambio setup e override indipendenti restano separati', () => {
  const openai = readJson(setupUrl('openai-only'))
  const flashFirst = readJson(setupUrl('flash-first'))

  const dailyGlobalSoloLocal = resolveConfig(dailySetup, openai)
  assert.equal(dailyGlobalSoloLocal.mode, 'openai-only')
  assert.deepEqual(dailyGlobalSoloLocal.externalModels, [])
  assert.equal(dailyGlobalSoloLocal.profiles.Adaptive.flashReviewLimit, 0)
  assert.equal(dailyGlobalSoloLocal.reviewLoop.maxRounds, 5)
  const soloReview = plan(dailyGlobalSoloLocal, 'review', 0, 0, 0)
  assert.ok(soloReview.routes.every(route => !route.model.includes('/')))
  assert.deepEqual(soloReview.routes[0], { model: ASTRA, effort: 'medium' })

  const dailyGlobalFlashLocal = resolveConfig(dailySetup, flashFirst)
  assert.equal(dailyGlobalFlashLocal.profiles.Adaptive.flashWorkersOnly, true)
  assert.deepEqual(plan(dailyGlobalFlashLocal, 'develop', 0, 0, 0).routes[0],
    { model: FLASH, effort: 'low' })
  assert.deepEqual(plan(dailyGlobalFlashLocal, 'develop', 0, 0, 0, 'general', 7).routes[0],
    { model: FLASH, effort: 'max' })

  const flashGlobalDailyLocal = resolveConfig(flashFirst, dailySetup)
  assert.equal(flashGlobalDailyLocal.profiles.Adaptive.flashWorkersOnly, false)
  assert.equal(flashGlobalDailyLocal.profiles.Adaptive.flashReviewLimit, 2)
  assert.deepEqual(plan(flashGlobalDailyLocal, 'develop', 0, 0, 0).routes[0],
    { model: FLASH, effort: 'low' })
  assert.deepEqual(plan(flashGlobalDailyLocal, 'develop', 3, 1, 1).routes[0],
    { model: ASTRA, effort: 'medium' })

  const inherited = resolveConfig(dailySetup, {})
  assert.deepEqual(plan(inherited, 'develop', 0, 0, 0).routes[0], { model: FLASH, effort: 'low' })
  assert.deepEqual(plan(inherited, 'develop', 3, 1, 1).routes[0],
    { model: ASTRA, effort: 'medium' })

  const smartOverride = resolveConfig(dailySetup, {
    smartDelegation: { minNetContextTokens: 2400 }
  })
  assert.equal(smartOverride.smartDelegation.enabled, true)
  assert.equal(smartOverride.smartDelegation.minNetContextTokens, 2400)

  const blockedByGlobal = resolveConfig({ openaiOnly: true }, dailySetup)
  assert.equal(blockedByGlobal.mode, 'openai-only')
  assert.deepEqual(routesAt(blockedByGlobal, 'develop', 0, 0), [])
  assert.throws(() => plan(blockedByGlobal, 'review', 0, 0, 0), /Review sospesa/)
})

test('requirements e disponibilità normalizzata escludono i segnaposto e non promuovono', () => {
  const adaptive = requirements(dailyConfig).filter(row => row.profile === 'Adaptive')
  // Il supervisore `follow-chat` non è un requisito: il consiglio facoltativo
  // `recommendedSupervisor` non promuove una riga `supervisor`.
  assert.equal(adaptive.some(row => row.where === 'supervisor'), false)
  assert.deepEqual(dailyConfig.profiles.Adaptive.recommendedSupervisor,
    { model: ASTRA, effort: 'medium' })
  for (let level = 0; level <= 4; level++) {
    const row = adaptive.find(item => item.where === `levels.${level}`)
    assert.equal(row.model, FLASH)
    assert.equal(row.external, true)
    assert.equal(adaptive.some(item => item.where === `levels.${level}` && item.model === ASTRA), false)
  }
  assert.deepEqual(adaptive.filter(row => ['levels.5', 'levels.6', 'levels.7'].includes(row.where))
    .map(row => [row.model, row.effort]), [
    [ASTRA, 'medium'],
    [ASTRA, 'high'],
    [ASTRA, 'xhigh']
  ])
  assert.deepEqual(missing(dailyConfig, catalog), [])
  assert.ok(missing(dailyConfig, { ...catalog, [FLASH]: ['low'] }).some(row => row.effort === 'max'))

  const observed = fixture.hosts.observedDaily
  assert.deepEqual(normalizeAvailability(dailyConfig, observed), observed.routes)
  assert.deepEqual(normalizeAvailability(observed), observed.routes)
  assert.deepEqual(smartRoutesAt(dailyConfig, 'develop', 0, 0), [
    { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'low' },
    { provider: 'openai', model: ASTRA, effort: 'medium' },
    { provider: 'openai', model: ASTRA, effort: 'high' },
    { provider: 'openai', model: ASTRA, effort: 'xhigh' }
  ])
  assert.deepEqual(smartRoutesAt(dailyConfig, 'develop', 0, 0, observed), [
    { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'low' }
  ])

  const unavailable = fixture.hosts.flashUnavailable
  assert.deepEqual(smartRoutesAt(dailyConfig, 'develop', 0, 1, unavailable), [])
  assert.deepEqual(smartRoutesAt(dailyConfig, 'develop', 0, 0, fixture.hosts.unknownIdentity), [])

  const full = {
    routes: [
      ...observed.routes,
      { provider: 'openai', model: ASTRA, effort: 'medium', status: 'available' },
      { provider: 'openai', model: ASTRA, effort: 'high', status: 'available' },
      { provider: 'openai', model: ASTRA, effort: 'xhigh', status: 'available' }
    ]
  }
  const routes = smartRoutesAt(dailyConfig, 'develop', 0, 0, full)
  assert.deepEqual(routes, [
    { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'low' },
    { provider: 'openai', model: ASTRA, effort: 'medium' },
    { provider: 'openai', model: ASTRA, effort: 'high' },
    { provider: 'openai', model: ASTRA, effort: 'xhigh' }
  ])
  routes.forEach(validateRoute)

  const gap = { routes: full.routes.filter(route => route.effort !== 'high') }
  assert.deepEqual(smartRoutesAt(dailyConfig, 'develop', 0, 0, gap), routes.slice(0, 2))
  assert.deepEqual(smartRoutesAt(dailyConfig, 'develop', 2, 0, full), [])

  assert.throws(() => normalizeAvailability([
    { provider: 'openai', model: ASTRA, effort: 'medium', status: 'available' },
    { provider: 'openai', model: ASTRA, effort: 'medium', status: 'unavailable' }
  ]), /duplicata/)
  assert.throws(() => normalizeAvailability([
    { provider: 'openai', model: ASTRA, effort: 'medium', status: 'forse' }
  ]), /Stato/)
  assert.throws(() => normalizeAvailability([
    { provider: 'openai', model: ASTRA, effort: 'medium', status: 'available', prompt: 'privato' }
  ]), /Campo sconosciuto/)
})

test('apprendimento rispetta il tetto Daily e non modifica la review', () => {
  const rows = []
  for (let level = 0; level <= 7; level++) {
    const route = routesAt(dailyConfig, 'develop', 0, level)[0]
    rows.push({
      role: 'develop',
      category: 'general',
      score: 2,
      risk: 0,
      stage: 'initial',
      provider: route.model.includes('/') ? 'deepseek' : 'openai',
      model: route.model,
      effort: route.effort,
      samples: 100,
      autonomous: level >= 5 ? 100 : 20,
      assisted: level >= 5 ? 0 : 80,
      failed: 0,
      costSamples: 0,
      totalCost: 0
    })
  }
  const planned = plan(dailyConfig, 'develop', 2, 0, 0)
  const recommended = recommend(dailyConfig, planned, rows)
  assert.ok(recommended.feedback.level <= 5)
  assert.ok(recommended.routes[0].effort !== 'xhigh')

  const review = plan(dailyConfig, 'review', 0, 0, 0)
  assert.equal(recommend(dailyConfig, review, rows).feedback.reason, 'review')
  assert.deepEqual(recommend(dailyConfig, review, rows).routes, review.routes)
})

test('spegnere Smart non cambia rotte, review o transizioni del setup Daily', () => {
  const smartOff = resolveConfig({}, {
    ...dailySetup,
    smartDelegation: { enabled: false }
  })
  assert.equal(smartOff.smartDelegation.enabled, false)
  for (const role of ['explore', 'develop', 'test', 'debug', 'docs']) {
    for (const axes of [[0, 0, 0], [2, 1, 0], [3, 1, 2]]) {
      assert.deepEqual(plan(smartOff, role, ...axes), plan(dailyConfig, role, ...axes))
    }
  }
  assert.deepEqual(plan(smartOff, 'review', 3, 1, 2), plan(dailyConfig, 'review', 3, 1, 2))
  const offTask = plan(smartOff, 'develop', 3, 1, 1)
  const onTask = plan(dailyConfig, 'develop', 3, 1, 1)
  assert.deepEqual(advance(smartOff, offTask, 'failed'), advance(dailyConfig, onTask, 'failed'))
  assert.deepEqual(advance(smartOff, offTask, 'unavailable'),
    advance(dailyConfig, onTask, 'unavailable'))
})
