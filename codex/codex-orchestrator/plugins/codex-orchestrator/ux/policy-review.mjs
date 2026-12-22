// Review-loop adapter for UX policy. Review routes can be represented with a
// provider and a display/encoded model, so authorization maps them back to the
// exact catalogue model before evaluating the shared policy contract.

import { enginePolicyInput, models } from '../engine.mjs'
import { isDeepStrictEqual as equal } from 'node:util'
import { explainPolicy } from './policy.mjs'

export function reviewPolicyRole(role) {
  return role === 'review' || role === 'reviewer' ? 'reviewer' : 'worker'
}

export function reviewPolicyAllows(c, model, role = 'worker', risk = 0) {
  if (typeof model !== 'string' || !model) return false
  return explainPolicy(enginePolicyInput(c, {
    model,
    role: reviewPolicyRole(role),
    risk,
  })).allowed
}

export function filterReviewModels(c, entries, role = 'worker', risk = 0) {
  if (!Array.isArray(entries)) return []
  return entries.filter(entry => {
    const model = typeof entry === 'string' ? entry : entry?.model
    return reviewPolicyAllows(c, model, role, risk)
  })
}

export function reviewRouteModel(c, route) {
  if (!route || typeof route !== 'object'
      || typeof route.provider !== 'string' || typeof route.model !== 'string') {
    return null
  }
  const candidates = Object.keys(models(c))
  for (const model of candidates) {
    const name = model.slice(model.indexOf('/') + 1)
    const provider = model.includes('/') ? model.slice(0, model.indexOf('/')) : 'openai'
    const described = /[+/]/.test(name) || name.startsWith('hex-')
      ? 'hex-' + Buffer.from(name).toString('hex') : name
    if (provider !== route.provider) continue
    if (route.model === described || route.model === name
        || route.model === model) return model
  }
  return null
}

export function reviewRoutePolicyAllows(c, route, role = 'worker', risk = 0) {
  const model = reviewRouteModel(c, route)
  return model !== null && reviewPolicyAllows(c, model, role, risk)
}

export function reviewPreferredRouteAllowed(c, preferred, fallback, role, risk) {
  return preferred && equal(preferred, fallback)
    ? reviewRoutePolicyAllows(c, fallback, role, risk)
    : false
}
