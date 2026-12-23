// Adapter between the resolved engine configuration and Smart host
// permissions. Host-provided denials remain authoritative; this adapter only
// intersects them with the deterministic UX policy evaluation.

import { enginePolicyInput, isFollowChatSupervisor } from '../engine.mjs'
import { explainPolicy, hasSensitiveTrust } from './policy.mjs'

function routeId(route) {
  if (!route || typeof route !== 'object') return null
  if (typeof route.provider !== 'string' || typeof route.model !== 'string') return null
  return route.provider === 'openai' ? route.model : `${route.provider}/${route.model}`
}

function identityProof(host) {
  const chat = host?.chat
  if (!chat) return null
  const model = routeId(chat.route) ?? routeId(chat.configuredRoute)
  return {
    status: ['observed', 'divergent', 'unknown'].includes(chat.identity)
      ? chat.identity : 'unknown',
    model,
    role: 'supervisor',
  }
}

function configuredProfile(c) {
  return c?.profiles?.[c.profile] ?? null
}

function externalRouteAllowed(c, model, identity) {
  const input = enginePolicyInput(c, {
    model,
    role: 'worker',
    risk: 0,
  })
  if (c.requireIdentity === true) {
    // Smart's observation is about the chat supervisor; it is the host proof
    // that sharing is allowed, not a claim about the worker model identity.
    input.identity = {
      status: identity?.status ?? 'unknown',
      model: null,
      role: null,
    }
  }
  return explainPolicy(input).allowed
}

function anyExternalWorkerAllowed(c, host) {
  const profile = configuredProfile(c)
  if (!profile) return false
  const rows = Array.isArray(profile.levels)
    ? profile.levels : Object.values(profile.roles ?? {})
  const identity = identityProof(host)
  return rows.some(row => typeof row?.external === 'string'
    && externalRouteAllowed(c, row.external, identity))
}

export function smartPolicyPermissions(c, host = {}) {
  const permissions = host.permissions ?? {}
  const profile = configuredProfile(c)
  // Con `follow-chat` il profilo non cabla un modello supervisore: come nel
  // motore, `recommendedSupervisor` è la rotta di riferimento quando presente.
  const configuredSupervisor = (() => {
    const supervisor = profile?.supervisor
    if (isFollowChatSupervisor(supervisor)) {
      return typeof profile?.recommendedSupervisor?.model === 'string'
        ? profile.recommendedSupervisor.model : undefined
    }
    return supervisor?.model
  })()
  const observedSupervisor = routeId(host.chat?.route)
  const supervisor = observedSupervisor ?? configuredSupervisor
  const identity = identityProof(host)
  const supervisorPolicy = supervisor
    ? explainPolicy({
        ...enginePolicyInput(c, {
          model: supervisor,
          role: 'supervisor',
          risk: c.maxExternalRisk ?? 0,
        }),
        identity,
      })
    : { allowed: false }
  const sensitiveTrusted = supervisor
    ? hasSensitiveTrust(enginePolicyInput(c, {
        model: supervisor,
        role: 'supervisor',
        risk: 2,
      }))
    : false
  const externalSend = permissions.externalSend === true
    && c.mode !== 'openai-only'
    && c.openaiOnly !== true
    && Array.isArray(c.externalModels)
    && c.externalModels.length > 0
    && c.providerApprovalRequired !== true
    && anyExternalWorkerAllowed(c, host)
  return {
    ...permissions,
    externalSend,
    supervisorApproved: permissions.supervisorApproved === true
      && supervisorPolicy.allowed,
    sensitiveTrusted: permissions.sensitiveTrusted === true
      && sensitiveTrusted,
  }
}

export function applyPolicyToSmartHost(c, host, options = {}) {
  void options
  const source = host ?? {}
  return {
    ...source,
    chat: source.chat ? { ...source.chat } : source.chat,
    routes: Array.isArray(source.routes)
      ? source.routes.map(route => ({ ...route })) : source.routes,
    capabilities: source.capabilities ? { ...source.capabilities } : source.capabilities,
    permissions: smartPolicyPermissions(c, source),
  }
}
