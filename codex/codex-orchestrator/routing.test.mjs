import test from 'node:test'
import assert from 'node:assert/strict'

import { defaultConfig, ROLES } from './plugins/codex-orchestrator/config.mjs'
import {
  chatRoutes,
  COMPLEXITIES,
  decideRoute,
  inferTicketRoutingHints,
  recommendCoordinatorRoute,
  recommendTicketRoute,
  selectTier,
} from './plugins/codex-orchestrator/routing.mjs'

test('selectTier adatta fascia per ruolo, complessità ed escalation', () => {
  const cfg = defaultConfig('hybrid')
  assert.equal(selectTier({ config: cfg, role: 'explore', complexity: 'low' }), 'fast')
  assert.equal(selectTier({ config: cfg, role: 'explore', complexity: 'medium' }), 'fast')
  assert.equal(selectTier({ config: cfg, role: 'explore', complexity: 'high' }), 'standard')
  assert.equal(selectTier({ config: cfg, role: 'develop', complexity: 'low' }), 'fast')
  assert.equal(selectTier({ config: cfg, role: 'develop', complexity: 'medium' }), 'standard')
  assert.equal(selectTier({ config: cfg, role: 'develop', complexity: 'high' }), 'strong')
  assert.equal(selectTier({ config: cfg, role: 'debug', complexity: 'high' }), 'escalation')
  assert.equal(selectTier({ config: cfg, role: 'develop', complexity: 'medium', escalate: true }), 'strong')
  assert.equal(selectTier({ config: cfg, role: 'debug', complexity: 'high', escalate: true }), 'escalation')
})

test('down-routing in chat diretta delega a modello più economico', () => {
  const cfg = defaultConfig('hybrid')
  const res = decideRoute({
    config: cfg,
    role: 'explore',
    complexity: 'low',
    chatModel: 'gpt-6.3-astra',
    chatEffort: 'medium',
  })
  assert.equal(res.action, 'delegate')
  assert.equal(res.tier, 'fast')
  assert.equal(res.model, 'deepseek/deepseek-v4.1-flash')
  assert.equal(res.effort, 'low')
  assert.equal(res.forkTurns, 'none')
  assert.equal(res.maxDepth, 2)
  assert.match(res.reason, /più economico/)
})

test('up-routing / escalation delega a modello più capace', () => {
  const cfg = defaultConfig('openai')
  const res = decideRoute({
    config: cfg,
    role: 'debug',
    complexity: 'high',
    chatModel: 'gpt-6-luna',
    chatEffort: 'low',
  })
  assert.equal(res.action, 'delegate')
  assert.equal(res.tier, 'escalation')
  assert.equal(res.model, 'gpt-6.3-astra')
  assert.equal(res.effort, 'high')
  assert.equal(res.forkTurns, 'none')
  assert.match(res.reason, /più capace/)
})

test('stessa rotta della chat senza contesto pulito → direct', () => {
  const cfg = defaultConfig('openai')
  const res = decideRoute({
    config: cfg,
    role: 'develop',
    complexity: 'medium',
    chatModel: 'gpt-6.2-sol',
    chatEffort: 'medium',
  })
  assert.equal(res.action, 'direct')
  assert.equal(res.forkTurns, null)
  assert.equal(res.model, 'gpt-6.2-sol')
  assert.equal(res.effort, 'medium')
})

test('review indipendente e --fresh delegano sempre con forkTurns="none"', () => {
  const cfg = defaultConfig('openai')
  const review = decideRoute({
    config: cfg,
    role: 'review',
    complexity: 'medium',
    chatModel: 'gpt-6.2-sol',
    chatEffort: 'xhigh',
  })
  assert.equal(review.action, 'delegate')
  assert.equal(review.forkTurns, 'none')
  assert.match(review.reason, /review indipendente/i)

  const fresh = decideRoute({
    config: cfg,
    role: 'develop',
    complexity: 'medium',
    chatModel: 'gpt-6.2-sol',
    chatEffort: 'medium',
    fresh: true,
  })
  assert.equal(fresh.action, 'delegate')
  assert.equal(fresh.forkTurns, 'none')
})

test('fallback trasparente quando il modello primario non è in available', () => {
  const cfg = defaultConfig('hybrid')
  const listRes = decideRoute({
    config: cfg,
    role: 'explore',
    complexity: 'low',
    available: ['gpt-6-luna', 'gpt-6.2-sol'],
  })
  assert.equal(listRes.action, 'delegate')
  assert.equal(listRes.model, 'gpt-6-luna')
  assert.equal(listRes.effort, 'low')
  assert.equal(listRes.fallbackUsed, true)

  const mapRes = decideRoute({
    config: cfg,
    role: 'develop',
    complexity: 'medium',
    available: { 'gpt-6.2-sol': ['low', 'high'] },
  })
  assert.equal(mapRes.model, 'gpt-6.2-sol')
  assert.equal(mapRes.effort, 'high')
  assert.equal(mapRes.fallbackUsed, true)
})

test('una disponibilità esplicita senza candidati mantiene il modello della chat', () => {
  const res = decideRoute({
    config: defaultConfig('hybrid'),
    role: 'review',
    chatModel: 'modello-della-chat',
    chatEffort: 'high',
    available: ['modello-della-chat'],
    parallel: true,
    escalate: true,
  })

  assert.equal(res.action, 'direct')
  assert.equal(res.tier, null)
  assert.equal(res.model, 'modello-della-chat')
  assert.equal(res.effort, 'high')
  assert.equal(res.forkTurns, null)
  assert.equal(res.fallbackUsed, false)
  assert.match(res.reason, /nessun modello configurato disponibile/)
})

test('una disponibilità esplicita vuota senza modello della chat restituisce direct', () => {
  for (const available of [[], {}]) {
    const res = decideRoute({ available })
    assert.equal(res.action, 'direct')
    assert.equal(res.model, null)
    assert.equal(res.effort, null)
  }
})

test('orchestrazione disattivata restituisce direct senza errori', () => {
  const cfg = defaultConfig('hybrid')
  cfg.enabled = false
  const res = decideRoute({
    config: cfg,
    role: 'review',
    complexity: 'high',
    chatModel: 'gpt-6.3-astra',
    chatEffort: 'medium',
  })
  assert.equal(res.action, 'direct')
  assert.equal(res.tier, null)
  assert.match(res.reason, /disattivata/)
})

test('recommendTicketRoute e recommendCoordinatorRoute inferiscono ruolo e complessità', () => {
  const cfg = defaultConfig('hybrid')
  const reviewHints = inferTicketRoutingHints({
    ticketId: 'T-05',
    title: 'Review indipendente e report',
    files: ['REVIEW-REPORT.md'],
  })
  assert.equal(reviewHints.role, 'review')

  const ticketRoute = recommendTicketRoute(cfg, {
    ticketId: 'T-05',
    title: 'Review indipendente e report',
    files: ['REVIEW-REPORT.md'],
  })
  assert.equal(ticketRoute.tier, 'strong')
  assert.equal(ticketRoute.forkTurns, 'none')
  assert.equal(ticketRoute.model, 'deepseek/deepseek-v4.1-flash')

  const coordRoute = recommendCoordinatorRoute(cfg)
  assert.equal(coordRoute.role, 'coordinator')
  assert.equal(coordRoute.tier, 'standard')
  assert.equal(coordRoute.forkTurns, 'none')
})

test('la chat riceve le stesse scelte di cxo route per ogni ruolo, complessità e preset', () => {
  for (const preset of ['openai', 'hybrid', 'external']) {
    const config = defaultConfig(preset)
    config.roleDefaults.docs = 'strong'
    const { model, effort } = config.tiers.fast
    const { roles, targets } = chatRoutes(config, model, effort)
    for (const role of ROLES) {
      for (const [index, complexity] of COMPLEXITIES.entries()) {
        const route = decideRoute({ config, role, complexity, chatModel: model, chatEffort: effort })
        const choice = roles[role][index]
        if (route.action === 'direct') assert.equal(choice, 'direct')
        else assert.deepEqual(targets[choice], [route.model, route.effort])
      }
    }
  }
})

test('ticket e coordinatore restano in chat quando la lista è vuota', () => {
  const config = defaultConfig()
  const options = { available: [] }
  const ticket = recommendTicketRoute(config, { title: 'Review' }, null, options)
  const coordinator = recommendCoordinatorRoute(config, options)
  for (const route of [ticket, coordinator]) {
    assert.equal(route.action, 'direct')
    assert.equal(route.forkTurns, null)
  }
})
