// Adapter for the central CLI (owned by UX-12). It keeps the historical
// `trust` response shape while reading and writing the v1 policy store.

import {
  migrateLegacyTrust,
  legacyTrustStatus,
  loadPolicyStore,
  policyTrustFromStore,
  recordPolicyDecision,
  revokePolicy,
  updatePolicyState,
} from './policy-store.mjs'
import {
  POLICY_ROLES,
  TRUST_BADGES,
  formatTrustLevel,
  parseTrustLevel,
  validateLegacyProviders,
} from './policy.mjs'

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

function contextOf(ctx) {
  if (!ctx || typeof ctx !== 'object') throw fail('POLICY_CONTEXT_REQUIRED', 'Contesto CLI mancante')
  const { codexHome, projectKey = null, projectRoot = null } = ctx
  if (typeof codexHome !== 'string' || !codexHome) {
    throw fail('POLICY_CONTEXT_REQUIRED', 'codexHome obbligatorio')
  }
  return { codexHome, projectKey, projectRoot }
}

export function migratePolicyAdapter(ctx, now) {
  const input = contextOf(ctx)
  return migrateLegacyTrust({
    ...input,
    now: now ?? ctx.now ?? new Date().toISOString(),
  })
}

export function readPolicyAdapter(ctx, { migrate = false, now } = {}) {
  const input = contextOf(ctx)
  if (migrate) migratePolicyAdapter(ctx, now)
  const view = loadPolicyStore(input)
  return {
    view,
    config: {
      projectKey: input.projectKey ?? null,
      policy: policyTrustFromStore(view),
      ...(now ? { now } : {}),
    },
    trust: legacyTrustStatus(view),
    summary: policySummaryFromView(view),
  }
}

export function policySummaryFromView(view) {
  const count = (effect) => view.decisions.filter(item => item.effect === effect).length
  return {
    schemaVersion: view.schemaVersion,
    source: view.source,
    legacyProviders: [...view.legacyProviders],
    decisions: { allow: count('allow'), deny: count('deny') },
    revocations: view.revocations.length,
    revisions: {
      global: view.global.revision,
      project: view.project?.revision ?? null,
    },
  }
}

function parseProviders(value) {
  if (value === 'none' || value === '' || value === undefined) return []
  if (typeof value !== 'string') {
    throw fail('POLICY_INVALID_FIELD', 'Elenco provider separato da virgole richiesto')
  }
  const unique = [...new Set(value.split(','))]
  return validateLegacyProviders(unique)
}

export function trustPolicyCommand(args = [], ctx) {
  const input = contextOf(ctx)
  migratePolicyAdapter(ctx, ctx.now)
  if (!args.length || (args.length === 1 && args[0] === 'status')) {
    return legacyTrustStatus(loadPolicyStore(input))
  }
  if (args.length === 1 && args[0] === 'migrate') {
    return migratePolicyAdapter(ctx, ctx.now)
  }
  if (args[0] === 'allow') return trustAllowCommand(args, input, ctx)
  if (args[0] === 'deny') return trustDenyCommand(args, input, ctx)
  const [scope, action, value] = args
  if (!['global', 'project'].includes(scope)
      || !['set', 'reset'].includes(action)
      || (action === 'set' && args.length !== 3)
      || (action === 'reset' && args.length !== 2)) {
    throw fail('POLICY_INVALID_ARGUMENTS',
      'Usare trust status|migrate, trust allow PROVIDER-O-ID --up-to public|private|sensitive, trust deny PROVIDER-O-ID, trust global|project set openai,azienda oppure trust global|project reset')
  }
  const legacyProviders = action === 'reset' ? null : parseProviders(value)
  updatePolicyState({
    ...input,
    codexHome: input.codexHome,
    projectKey: input.projectKey,
    projectRoot: input.projectRoot,
    scope,
    now: ctx.now ?? new Date().toISOString(),
    mutate: (state) => {
      state.legacyProviders = legacyProviders
      return state
    },
  })
  return legacyTrustStatus(loadPolicyStore(input))
}

export function addPolicyDecisionAdapter(ctx, scope, decision, options = {}) {
  const input = contextOf(ctx)
  return recordPolicyDecision({
    ...input,
    scope,
    decision,
    now: options.now ?? ctx.now ?? new Date().toISOString(),
    expectedRevision: options.expectedRevision,
  })
}

export function revokePolicyAdapter(ctx, scope, target, options = {}) {
  const input = contextOf(ctx)
  return revokePolicy({
    ...input,
    scope,
    target,
    now: options.now ?? ctx.now ?? new Date().toISOString(),
    eventId: options.eventId,
  })
}

// --- Comandi rapidi `trust allow|deny` (contratto v3) ---
//
// Le opzioni sono esplicite e validate: nessun consenso viene dedotto da argomenti
// vaghi, da un preset o da un import. Ogni scrittura passa dall'archivio policy
// v1 in CODEX_HOME, fuori dal progetto.

function parseTrustOptions(args, allowed, label) {
  const flags = {}
  const positional = []
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index]
    if (typeof token !== 'string') {
      throw fail('POLICY_INVALID_ARGUMENTS', `${label}: argomento non valido`)
    }
    if (token.startsWith('--')) {
      const name = token.slice(2)
      if (!allowed.includes(name)) {
        throw fail('POLICY_INVALID_ARGUMENTS', `${label}: opzione sconosciuta --${name}`)
      }
      const value = args[index + 1]
      if (value === undefined || (typeof value === 'string' && value.startsWith('--'))) {
        throw fail('POLICY_INVALID_ARGUMENTS', `${label}: valore mancante per --${name}`)
      }
      flags[name] = value
      index += 1
    } else {
      positional.push(token)
    }
  }
  return { flags, positional }
}

function trustScopeOf(value) {
  if (value === undefined) return 'project'
  if (value !== 'global' && value !== 'project') {
    throw fail('POLICY_INVALID_ARGUMENTS', 'Indicare --scope project|global')
  }
  return value
}

// Un ID con "/" è un modello esatto; un nome semplice è un provider. La regola
// resta esatta: non viene ampliata ad altri modelli o provider.
function trustTargetField(target) {
  if (typeof target !== 'string' || !target || /\s/.test(target)) {
    throw fail('POLICY_INVALID_FIELD', 'Indicare un provider oppure provider/modello')
  }
  return target.includes('/') ? { model: target } : { provider: target }
}

export function trustAllowCommand(args = [], input, ctx) {
  const { flags, positional } = parseTrustOptions(
    args.slice(1), ['up-to', 'role', 'scope'], 'trust allow')
  if (positional.length !== 1) {
    throw fail('POLICY_INVALID_ARGUMENTS',
      'Usare trust allow PROVIDER-O-ID --up-to public|private|sensitive [--role RUOLO] [--scope project|global]')
  }
  if (flags['up-to'] === undefined) {
    throw fail('POLICY_INVALID_ARGUMENTS', 'Indicare --up-to public|private|sensitive')
  }
  const level = parseTrustLevel(flags['up-to'])
  let role = null
  if (flags.role !== undefined) {
    if (!POLICY_ROLES.includes(flags.role)) {
      throw fail('POLICY_INVALID_FIELD', 'Ruolo di fiducia non valido')
    }
    role = flags.role
  }
  const scope = trustScopeOf(flags.scope)
  if (level === 2 && role === null) role = 'worker'
  const decision = {
    effect: 'allow',
    kind: level === 2 ? 'sensitive-data' : 'model-role',
    ...trustTargetField(positional[0]),
    role,
    risk: level,
    projectKey: scope === 'project' ? input.projectKey : null,
    source: 'user',
  }
  const result = addPolicyDecisionAdapter(ctx, scope, decision)
  return {
    schemaVersion: 1,
    operation: 'trust-allow',
    scope,
    level,
    badge: formatTrustLevel(level),
    replayed: result.replayed,
    revision: result.state.revision,
    decisions: result.state.decisions.length,
  }
}

export function trustDenyCommand(args = [], input, ctx) {
  const { flags, positional } = parseTrustOptions(args.slice(1), ['scope'], 'trust deny')
  if (positional.length !== 1) {
    throw fail('POLICY_INVALID_ARGUMENTS',
      'Usare trust deny PROVIDER-O-ID [--scope project|global]')
  }
  const scope = trustScopeOf(flags.scope)
  const decision = {
    effect: 'deny',
    kind: 'policy-block',
    ...trustTargetField(positional[0]),
    projectKey: scope === 'project' ? input.projectKey : null,
    source: 'user',
  }
  const result = addPolicyDecisionAdapter(ctx, scope, decision)
  return {
    schemaVersion: 1,
    operation: 'trust-deny',
    scope,
    badge: TRUST_BADGES.denied,
    replayed: result.replayed,
    revision: result.state.revision,
    decisions: result.state.decisions.length,
  }
}

// Riepilogo leggibile per `trust status`: badge per ogni provider o modello
// registrato. Nessun dato viene letto da file del progetto.
export function trustStatusReport(view) {
  const rows = []
  const seen = new Set()
  const add = (target, badge, origin) => {
    const key = `${origin}\u0000${target}\u0000${badge}`
    if (seen.has(key)) return
    seen.add(key)
    rows.push({ target, badge, origin })
  }
  const legacyProviders = [...view.legacyProviders]
  for (const provider of legacyProviders) add(provider, TRUST_BADGES.sensitive, 'legacy')
  for (const decision of view.decisions) {
    const target = decision.model ?? decision.provider ?? '*'
    if (decision.effect === 'deny') add(target, TRUST_BADGES.denied, 'decision')
    else if (decision.kind === 'supervisor-context') add(target, TRUST_BADGES.supervisor, 'decision')
    else add(target, formatTrustLevel(decision.risk ?? 0), 'decision')
  }
  for (const revocation of view.revocations) {
    const target = revocation.model ?? revocation.provider ?? '*'
    add(target, TRUST_BADGES.denied, 'revocation')
  }
  return {
    schemaVersion: 1,
    source: view.source ?? 'store',
    effective: legacyProviders,
    legacyProviders,
    rows,
    badges: [...new Set(rows.map(row => row.badge))],
  }
}

export function renderTrustStatus(report) {
  const lines = [
    `Fiducia (${report.source})`,
    `Sensibili attendibili: ${report.effective.join(', ') || 'nessuno'}`,
  ]
  if (!report.rows.length) lines.push('- nessuna regola esatta registrata')
  for (const row of report.rows) lines.push(`- ${row.target}: ${row.badge} [${row.origin}]`)
  return lines.join('\n')
}
