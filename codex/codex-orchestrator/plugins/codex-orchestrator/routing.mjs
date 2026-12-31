// Motore decisionale unificato v4 (100% puro: zero I/O, zero orologi, zero random).
// Usato sia dalla chat diretta (`cxo route`) sia dai piani multi-ticket (`plan-run.mjs`).

import { ROLES, defaultConfig } from './config.mjs'

export const TIER_ORDER = Object.freeze(['fast', 'standard', 'strong', 'escalation'])
export const COMPLEXITIES = Object.freeze(['low', 'medium', 'high'])

const EFFORT_WEIGHTS = Object.freeze({
  low: 1,
  medium: 2,
  high: 3,
  xhigh: 4,
  max: 4,
  ultra: 5,
})

function effortWeight(effort) {
  if (typeof effort !== 'string') return 2
  return EFFORT_WEIGHTS[effort.toLowerCase()] ?? 2
}

export function modelCapabilityRank(model, effort = 'medium') {
  const id = String(model ?? '').toLowerCase()
  let baseRank = 3
  if (id.includes('flash') || id.includes('mini') || id.includes('haiku') || id.includes('glm')) {
    baseRank = 1
  } else if (id.includes('luna') || id.includes('nano')) {
    baseRank = 2
  } else if (id.includes('pro') && id.includes('/')) {
    baseRank = 3
  } else if (id.includes('sol')) {
    baseRank = 4
  } else if (id.includes('astra') || id.includes('frontier') || id.includes('opus')) {
    baseRank = 6
  } else if (id.includes('/')) {
    baseRank = 2
  }
  return baseRank * 10 + effortWeight(effort)
}

export function selectTier({ config, role = 'develop', complexity = 'medium', escalate = false } = {}) {
  const cfg = config ?? defaultConfig()
  const normalizedRole = typeof role === 'string' ? role.trim().toLowerCase() : 'develop'
  const normalizedComplexity = typeof complexity === 'string' ? complexity.trim().toLowerCase() : 'medium'

  if (!ROLES.includes(normalizedRole)) {
    const err = new Error(`Ruolo non valido: «${role}». Ruoli disponibili: ${ROLES.join(', ')}`)
    err.code = 'INVALID_ROLE'
    throw err
  }
  if (!COMPLEXITIES.includes(normalizedComplexity)) {
    const err = new Error(`Complessità non valida: «${complexity}». Valori ammessi: ${COMPLEXITIES.join(', ')}`)
    err.code = 'INVALID_COMPLEXITY'
    throw err
  }

  const baseTier = cfg.roleDefaults?.[normalizedRole] ?? 'standard'
  let index = TIER_ORDER.indexOf(baseTier)
  if (index < 0) index = 1

  if (normalizedComplexity === 'low') {
    index = Math.max(0, index - 1)
  } else if (normalizedComplexity === 'high') {
    index = Math.min(TIER_ORDER.length - 1, index + 1)
  }

  if (escalate === true) {
    index = Math.min(TIER_ORDER.length - 1, index + 1)
  }

  return TIER_ORDER[index]
}

function normalizeAvailable(available) {
  if (available === null || available === undefined) return null
  if (Array.isArray(available)) {
    const set = new Set(available.filter(item => typeof item === 'string' && item.trim().length > 0).map(item => item.trim()))
    return { type: 'list', models: set }
  }
  if (typeof available === 'object') {
    const map = new Map()
    for (const [model, efforts] of Object.entries(available)) {
      if (!model) continue
      const list = Array.isArray(efforts)
        ? efforts.filter(e => typeof e === 'string' && e.length > 0)
        : null
      map.set(model, list && list.length > 0 ? list : null)
    }
    return { type: 'map', models: map }
  }
  return null
}

function closestEffort(desired, supported) {
  if (!supported || supported.length === 0) return desired
  if (supported.includes(desired)) return desired
  const target = effortWeight(desired)
  let best = supported[0]
  let bestDiff = Math.abs(effortWeight(best) - target)
  for (const candidate of supported.slice(1)) {
    const diff = Math.abs(effortWeight(candidate) - target)
    if (diff < bestDiff || (diff === bestDiff && effortWeight(candidate) > effortWeight(best))) {
      best = candidate
      bestDiff = diff
    }
  }
  return best
}

function matchCandidate(candidate, availability) {
  if (!candidate || !candidate.model) return null
  if (!availability) return { model: candidate.model, effort: candidate.effort }
  if (availability.type === 'list') {
    return availability.models.has(candidate.model)
      ? { model: candidate.model, effort: candidate.effort }
      : null
  }
  if (availability.models.has(candidate.model)) {
    const supported = availability.models.get(candidate.model)
    return {
      model: candidate.model,
      effort: closestEffort(candidate.effort, supported),
    }
  }
  return null
}

function adjacentTierOrder(targetTier) {
  const idx = TIER_ORDER.indexOf(targetTier)
  const order = []
  for (let offset = 1; offset < TIER_ORDER.length; offset += 1) {
    if (idx + offset < TIER_ORDER.length) order.push(TIER_ORDER[idx + offset])
    if (idx - offset >= 0) order.push(TIER_ORDER[idx - offset])
  }
  return order
}

export function resolveAvailableRoute(config, targetTier, available = null) {
  const cfg = config ?? defaultConfig()
  const availability = normalizeAvailable(available)
  const tierConfig = cfg.tiers?.[targetTier] ?? defaultConfig().tiers[targetTier]
  const primary = { model: tierConfig.model, effort: tierConfig.effort }

  if (!availability) {
    return {
      tier: targetTier,
      model: primary.model,
      effort: primary.effort,
      fallbackUsed: false,
      availableMatch: true,
    }
  }

  const directMatch = matchCandidate(primary, availability)
  if (directMatch) {
    return {
      tier: targetTier,
      model: directMatch.model,
      effort: directMatch.effort,
      fallbackUsed: false,
      availableMatch: true,
    }
  }

  for (const fb of tierConfig.fallbacks ?? []) {
    const fbMatch = matchCandidate(fb, availability)
    if (fbMatch) {
      return {
        tier: targetTier,
        model: fbMatch.model,
        effort: fbMatch.effort,
        fallbackUsed: true,
        availableMatch: true,
      }
    }
  }

  for (const otherTier of adjacentTierOrder(targetTier)) {
    const otherConfig = cfg.tiers?.[otherTier]
    if (!otherConfig) continue
    const otherMatch = matchCandidate(otherConfig, availability)
    if (otherMatch) {
      return {
        tier: otherTier,
        model: otherMatch.model,
        effort: otherMatch.effort,
        fallbackUsed: true,
        availableMatch: true,
      }
    }
    for (const fb of otherConfig.fallbacks ?? []) {
      const fbMatch = matchCandidate(fb, availability)
      if (fbMatch) {
        return {
          tier: otherTier,
          model: fbMatch.model,
          effort: fbMatch.effort,
          fallbackUsed: true,
          availableMatch: true,
        }
      }
    }
  }

  return {
    tier: targetTier,
    model: primary.model,
    effort: primary.effort,
    fallbackUsed: false,
    availableMatch: false,
  }
}

export function decideRoute({
  config,
  role = 'develop',
  complexity = 'medium',
  chatModel = null,
  chatEffort = null,
  available = null,
  fresh = false,
  parallel = false,
  escalate = false,
} = {}) {
  const cfg = config ?? defaultConfig()
  const maxDepth = Number.isInteger(cfg.maxDepth) ? cfg.maxDepth : 2

  if (cfg.enabled === false) {
    return {
      action: 'direct',
      tier: null,
      model: chatModel ?? null,
      effort: chatEffort ?? null,
      forkTurns: null,
      maxDepth,
      fallbackUsed: false,
      reason: 'orchestrazione disattivata nella configurazione',
    }
  }

  const targetTier = selectTier({ config: cfg, role, complexity, escalate })
  const resolved = resolveAvailableRoute(cfg, targetTier, available)

  if (!resolved.availableMatch) {
    return {
      action: 'direct',
      tier: null,
      model: chatModel ?? null,
      effort: chatEffort ?? null,
      forkTurns: null,
      maxDepth,
      fallbackUsed: false,
      reason: 'nessun modello configurato disponibile per la delega',
    }
  }

  const normalizedRole = typeof role === 'string' ? role.trim().toLowerCase() : 'develop'
  const needFresh = Boolean(fresh) || normalizedRole === 'review' || normalizedRole === 'coordinator'

  const sameModel = Boolean(chatModel) && chatModel === resolved.model
  const sameEffort = !chatEffort || chatEffort === resolved.effort

  if (sameModel && sameEffort && !needFresh && !parallel && !escalate) {
    return {
      action: 'direct',
      tier: resolved.tier,
      model: resolved.model,
      effort: resolved.effort,
      forkTurns: null,
      maxDepth,
      fallbackUsed: resolved.fallbackUsed,
      reason: 'la rotta scelta coincide già con il modello della chat',
    }
  }

  let reason
  if (escalate) {
    reason = `escalation esplicita sulla fascia ${resolved.tier}`
  } else if (needFresh) {
    reason = normalizedRole === 'review'
      ? 'review indipendente in contesto pulito'
      : normalizedRole === 'coordinator'
        ? 'coordinatore di fase in contesto pulito'
        : 'contesto pulito richiesto per isolamento'
  } else if (parallel) {
    reason = 'task parallelo isolabile su subagente dedicato'
  } else if (chatModel) {
    const chatRank = modelCapabilityRank(chatModel, chatEffort ?? 'medium')
    const routeRank = modelCapabilityRank(resolved.model, resolved.effort)
    if (routeRank < chatRank) {
      reason = `${normalizedRole} isolabile su modello più economico`
    } else if (routeRank > chatRank) {
      reason = `${normalizedRole} complesso assegnato a modello/effort più capace`
    } else {
      reason = `${normalizedRole} assegnato alla fascia ${resolved.tier}`
    }
  } else {
    reason = `${normalizedRole} assegnato alla fascia ${resolved.tier}`
  }

  if (resolved.fallbackUsed) {
    reason += ' (fallback automatico)'
  }

  return {
    action: 'delegate',
    tier: resolved.tier,
    model: resolved.model,
    effort: resolved.effort,
    forkTurns: 'none',
    maxDepth,
    fallbackUsed: resolved.fallbackUsed,
    reason,
  }
}

export function inferTicketRoutingHints(ticket, phase = null) {
  const explicitRole = typeof ticket?.role === 'string' && ROLES.includes(ticket.role)
    ? ticket.role
    : null
  const explicitComplexity = typeof ticket?.complexity === 'string' && COMPLEXITIES.includes(ticket.complexity)
    ? ticket.complexity
    : null

  const text = `${ticket?.title ?? ''} ${ticket?.ticketId ?? ''} ${phase?.title ?? ''}`.toLowerCase()
  const files = Array.isArray(ticket?.files) ? ticket.files : []
  const onlyMarkdown = files.length > 0 && files.every(file => /\.md$/i.test(file))

  let role = explicitRole
  if (!role) {
    if (/\b(review|audit|collaud|revision)\b/.test(text)) role = 'review'
    else if (/\b(docs?|document|readme|changelog)\b/.test(text) || onlyMarkdown) role = 'docs'
    else if (/\b(test|xunit|pytest|e2e|spec)\b/.test(text) && !/\b(program\.cs|api|ui)\b/.test(text)) role = 'test'
    else if (/\b(debug|bugfix|bug|fix|hotfix)\b/.test(text)) role = 'debug'
    else if (/\b(explore|esplor|analis|survey|ricerca)\b/.test(text)) role = 'explore'
    else role = 'develop'
  }

  let complexity = explicitComplexity
  if (!complexity) {
    if (files.length >= 5 || /\b(architett|e2e|migraz|refactor|integrat)\b/.test(text)) {
      complexity = 'high'
    } else if (files.length <= 1 && (role === 'docs' || role === 'explore')) {
      complexity = 'low'
    } else {
      complexity = 'medium'
    }
  }

  return { role, complexity }
}

export function recommendTicketRoute(config, ticket, phase = null, options = {}) {
  const { role, complexity } = inferTicketRoutingHints(ticket, phase)
  const decision = decideRoute({
    config,
    role,
    complexity,
    available: options.available ?? null,
    fresh: role === 'review',
    parallel: Boolean(ticket?.parallelGroup),
    escalate: Boolean(options.escalate),
  })
  return {
    action: decision.action,
    tier: decision.tier,
    model: decision.model,
    effort: decision.effort,
    forkTurns: decision.forkTurns,
    role,
    complexity,
  }
}

export function recommendCoordinatorRoute(config, options = {}) {
  const decision = decideRoute({
    config,
    role: 'coordinator',
    complexity: options.complexity ?? 'medium',
    available: options.available ?? null,
    fresh: true,
    escalate: Boolean(options.escalate),
  })
  return {
    action: decision.action,
    tier: decision.tier,
    model: decision.model,
    effort: decision.effort,
    forkTurns: decision.forkTurns,
    role: 'coordinator',
  }
}

// Il modello della chat conosce il contesto del turno. Gli passiamo le opzioni
// già risolte dalla stessa funzione della CLI, deduplicando modello ed effort.
export function chatRoutes(config, chatModel, chatEffort) {
  const targets = new Map()
  const roles = {}
  for (const role of ROLES) {
    roles[role] = COMPLEXITIES.map(complexity => {
      const route = decideRoute({ config, role, complexity, chatModel, chatEffort })
      if (route.action === 'direct') return 'direct'
      targets.set(route.tier, [route.model, route.effort])
      return route.tier
    })
  }
  return { roles, targets: Object.fromEntries(targets) }
}
