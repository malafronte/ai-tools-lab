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
import { validateLegacyProviders } from './policy.mjs'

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
  const [scope, action, value] = args
  if (!['global', 'project'].includes(scope)
      || !['set', 'reset'].includes(action)
      || (action === 'set' && args.length !== 3)
      || (action === 'reset' && args.length !== 2)) {
    throw fail('POLICY_INVALID_ARGUMENTS',
      'Usare trust status|migrate, trust global|project set openai,azienda oppure trust global|project reset')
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
