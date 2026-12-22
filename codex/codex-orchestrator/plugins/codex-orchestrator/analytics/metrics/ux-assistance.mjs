// Canonical, pure projection for UX assistance analytics.
//
// Every surface (dashboard API, CLI, HTTP, JSON and CSV exports) reads this
// same calculation. Operational event semantics come from ux/assistance.mjs;
// continuity, identity and policy validators are reused instead of duplicated.

import {
  ASSISTANCE_REASONS,
  normalizeAssistanceEvent,
  projectAssistance,
} from '../../ux/assistance.mjs'
import {
  normalizeSupervisionSegment,
  summarizeSupervisionSegments,
} from '../../ux/continuity.mjs'
import { POLICY_ROLES } from '../../ux/policy.mjs'
import { deriveIdentityObservationFromEnvelope } from '../sources/ux-sources.mjs'

export const UX_ANALYTICS_SCHEMA_VERSION = 1

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/
const MODEL_RE = /^(?:[A-Za-z0-9][A-Za-z0-9._-]{0,63}\/)?[A-Za-z0-9][A-Za-z0-9_.:+-]{0,127}$/
const SETUP_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,255}$/
const HELP_RE = /^H[1-9]\d{0,5}$/
const FILTER_FIELDS = new Set([
  'from', 'to', 'projectKey', 'project', 'model', 'role', 'setup',
  'help', 'h', 'helpId', 'reason', 'supervisorRef', 'supervisor',
])
const PHASE_RANK = Object.freeze({
  control: 0,
  help: 1,
  reply: 2,
  delivery: 3,
  transport: 4,
  application: 5,
  outcome: 6,
})

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  throw error
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort()
      .filter(key => value[key] !== undefined)
      .map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

function bump(map, key) {
  map[key] = (map[key] ?? 0) + 1
}

function canonicalTimestamp(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    fail('UX_ANALYTICS_INVALID_FILTER', `${label} non valido`)
  }
  const parsed = Date.parse(value)
  if (!Number.isFinite(parsed)) fail('UX_ANALYTICS_INVALID_FILTER', `${label} non valido`)
  return new Date(parsed).toISOString()
}

function nullableFilterString(raw, aliases, label, regex = null) {
  const values = aliases.map(alias => raw[alias]).filter(value =>
    value !== undefined && value !== null && value !== '')
  if (values.length === 0) return null
  const unique = [...new Set(values.map(value => String(value)))]
  if (unique.length > 1) fail('UX_ANALYTICS_INVALID_FILTER', `Filtri ${label} incoerenti`)
  const value = unique[0]
  if (regex && !regex.test(value)) fail('UX_ANALYTICS_INVALID_FILTER', `Filtro ${label} non valido`)
  return value
}

export function normalizeUxFilters(raw = {}) {
  if (!isPlainObject(raw)) fail('UX_ANALYTICS_INVALID_FILTER', 'Filtri analitici non validi')
  for (const key of Object.keys(raw)) {
    if (!FILTER_FIELDS.has(key)) {
      fail('UX_ANALYTICS_UNKNOWN_FILTER', `Filtro UX sconosciuto: ${key}`)
    }
  }
  const from = raw.from === undefined || raw.from === null || raw.from === ''
    ? null : canonicalTimestamp(raw.from, 'from')
  const to = raw.to === undefined || raw.to === null || raw.to === ''
    ? null : canonicalTimestamp(raw.to, 'to')
  if (from !== null && to !== null && Date.parse(from) >= Date.parse(to)) {
    fail('UX_ANALYTICS_INVALID_FILTER', 'Intervallo filtri non valido')
  }
  const projectKey = nullableFilterString(raw, ['projectKey', 'project'], 'projectKey', ID_RE)
  const model = nullableFilterString(raw, ['model'], 'model', MODEL_RE)
  const role = nullableFilterString(raw, ['role'], 'role')
  if (role !== null && !POLICY_ROLES.includes(role)) {
    fail('UX_ANALYTICS_INVALID_FILTER', 'Ruolo filtro non valido')
  }
  const setup = nullableFilterString(raw, ['setup'], 'setup')
  if (setup !== null && setup !== '__unknown__' && !SETUP_RE.test(setup)) {
    fail('UX_ANALYTICS_INVALID_FILTER', 'Setup filtro non valido')
  }
  let help = nullableFilterString(raw, ['help', 'h', 'helpId'], 'help')
  if (help !== null) {
    help = help === 'other' ? 'other' : help.toUpperCase()
    if (help !== 'other' && !HELP_RE.test(help)) {
      fail('UX_ANALYTICS_INVALID_FILTER', 'Filtro H non valido')
    }
  }
  const reason = nullableFilterString(raw, ['reason'], 'reason')
  if (reason !== null && !ASSISTANCE_REASONS.includes(reason)) {
    fail('UX_ANALYTICS_INVALID_FILTER', 'Motivo filtro non valido')
  }
  const supervisorRef = nullableFilterString(
    raw,
    ['supervisorRef', 'supervisor'],
    'supervisorRef',
    ID_RE,
  )
  return { from, to, projectKey, model, role, setup, help, reason, supervisorRef }
}

function helpKind(helpId) {
  if (helpId === 'H1') return 'H1'
  if (helpId === 'H2') return 'H2'
  return 'other'
}

function helpOrder(helpId) {
  if (typeof helpId !== 'string' || !HELP_RE.test(helpId)) return Number.MAX_SAFE_INTEGER
  return Number(helpId.slice(1))
}

function compareEvents(left, right) {
  return Date.parse(left.at) - Date.parse(right.at)
    || PHASE_RANK[left.phase] - PHASE_RANK[right.phase]
    || left.projectKey.localeCompare(right.projectKey)
    || left.runId.localeCompare(right.runId)
    || helpOrder(left.helpId) - helpOrder(right.helpId)
    || left.eventId.localeCompare(right.eventId)
}

function cleanEvents(rawEvents) {
  if (!Array.isArray(rawEvents)) fail('UX_ANALYTICS_INVALID_INPUT', 'Elenco eventi non valido')
  const byKey = new Map()
  const rejectedByCode = {}
  let anomalies = 0
  for (const raw of rawEvents) {
    let event
    try {
      event = normalizeAssistanceEvent(raw)
    } catch (error) {
      anomalies += 1
      bump(rejectedByCode, error?.code ?? 'ASSISTANCE_INVALID_FIELD')
      continue
    }
    const key = `${event.projectKey}|${event.eventId}`
    const fingerprint = canonicalJson(event)
    if (byKey.has(key)) {
      if (byKey.get(key).fingerprint !== fingerprint) {
        anomalies += 1
        bump(rejectedByCode, 'ASSISTANCE_ID_CONFLICT')
      }
      continue
    }
    byKey.set(key, { event, fingerprint })
  }
  const events = [...byKey.values()].map(item => item.event).sort(compareEvents)
  return { events, anomalies, rejectedByCode }
}

function modelIdOf(request) {
  if (!request.model) return null
  if (request.model.includes('/') || !request.provider) return request.model
  return `${request.provider}/${request.model}`
}

function runKey(projectKey, runId) {
  return `${projectKey}|${runId}`
}

function continuityOutcome(run) {
  if (!run) return null
  if (run.action === 'verified') return 'verified'
  if (['review_rejected', 'blocked', 'takeover'].includes(run.action)) return run.action
  return null
}

function buildContinuityContext(snapshotsInput) {
  const snapshots = Array.isArray(snapshotsInput) ? snapshotsInput : []
  const runFacts = new Map()
  const identityObservations = []
  const snapshotConfig = new Map()
  let invalidSnapshots = 0
  for (const envelope of snapshots) {
    const snapshot = envelope?.snapshot ?? envelope
    if (!snapshot || !snapshot.projectKey || !snapshot.snapshotId) {
      invalidSnapshots += 1
      continue
    }
    const updatedAt = envelope?.updatedAt ?? snapshot.createdAt ?? null
    snapshotConfig.set(snapshot.snapshotId, snapshot.source?.configVersion ?? null)
    try {
      const observation = deriveIdentityObservationFromEnvelope(envelope)
      if (observation) identityObservations.push(observation)
    } catch {
      invalidSnapshots += 1
    }
    for (const run of Array.isArray(snapshot.runs) ? snapshot.runs : []) {
      const key = runKey(snapshot.projectKey, run.runId)
      const candidate = {
        projectKey: snapshot.projectKey,
        runId: run.runId,
        snapshotId: snapshot.snapshotId,
        setupVersion: snapshot.source?.configVersion ?? null,
        status: run.status ?? 'unknown',
        action: run.action ?? null,
        pendingHelpId: run.pendingHelpId ?? null,
        outcome: continuityOutcome(run),
        updatedAt: updatedAt ?? snapshot.createdAt ?? '',
      }
      const current = runFacts.get(key)
      if (!current
          || candidate.updatedAt > current.updatedAt
          || (candidate.updatedAt === current.updatedAt
            && candidate.snapshotId > current.snapshotId)) {
        runFacts.set(key, candidate)
      }
    }
  }
  return { runFacts, identityObservations, snapshotConfig, invalidSnapshots }
}

function buildSmartContext(linksInput) {
  const links = Array.isArray(linksInput) ? linksInput : []
  const byRun = new Map()
  for (const raw of links) {
    if (!raw || typeof raw !== 'object') continue
    if (typeof raw.projectKey !== 'string' || typeof raw.runRef !== 'string'
        || typeof raw.at !== 'string' || !Number.isFinite(Date.parse(raw.at))) continue
    const key = runKey(raw.projectKey, raw.runRef)
    const list = byRun.get(key) ?? []
    list.push(raw)
    byRun.set(key, list)
  }
  for (const list of byRun.values()) {
    list.sort((left, right) => Date.parse(left.at) - Date.parse(right.at)
      || String(left.eventId ?? '').localeCompare(String(right.eventId ?? '')))
  }
  return byRun
}

function latestSmartLink(byRun, projectKey, runId, at) {
  const list = byRun.get(runKey(projectKey, runId)) ?? []
  let found = null
  for (const link of list) {
    if (Date.parse(link.at) <= Date.parse(at)) found = link
    else break
  }
  return found
}

function buildRequestCostMap(events) {
  const byHelp = new Map()
  for (const event of events) {
    if (!event.helpId) continue
    const key = `${event.projectKey}|${event.runId}|${event.helpId}`
    const item = byHelp.get(key) ?? { tokens: 0, tokensKnown: false, costs: {} }
    if (event.tokens !== null && event.tokens !== undefined) {
      item.tokens += event.tokens
      item.tokensKnown = true
    }
    if (event.cost) {
      item.costs[event.cost.currency] = (item.costs[event.cost.currency] ?? 0)
        + event.cost.amountMinor
    }
    byHelp.set(key, item)
  }
  return byHelp
}

function eventPositions(runEvents) {
  const position = new Map()
  for (let index = 0; index < runEvents.length; index += 1) {
    position.set(runEvents[index].eventId, index)
  }
  const replacementPositions = []
  const takeoverPositions = []
  for (let index = 0; index < runEvents.length; index += 1) {
    const event = runEvents[index]
    if (event.type === 'run_control' && event.control === 'replace') {
      replacementPositions.push(index)
    }
    if (event.type === 'reply_recorded'
        && (event.engineAction === 'replace' || event.engineAction === 'takeover')) {
      replacementPositions.push(index)
      if (event.engineAction === 'takeover') takeoverPositions.push(index)
    }
    if (event.type === 'run_outcome' && event.outcome === 'takeover') {
      takeoverPositions.push(index)
    }
  }
  return { position, replacementPositions, takeoverPositions }
}

export function summarizeUxLatency(samples) {
  if (!Array.isArray(samples)) fail('UX_ANALYTICS_INVALID_INPUT', 'Campioni latenza non validi')
  const values = []
  const excluded = { missing: 0, negative: 0 }
  for (const sample of samples) {
    if (sample === null || sample === undefined || !Number.isFinite(sample)) {
      excluded.missing += 1
    } else if (sample < 0) {
      excluded.negative += 1
    } else {
      values.push(sample)
    }
  }
  values.sort((left, right) => left - right)
  if (values.length === 0) {
    return { count: 0, medianMs: null, p95Ms: null, excluded }
  }
  const middle = Math.floor(values.length / 2)
  const medianMs = values.length % 2 === 1
    ? values[middle]
    : (values[middle - 1] + values[middle]) / 2
  const p95Index = Math.max(0, Math.ceil(values.length * 0.95) - 1)
  return {
    count: values.length,
    medianMs,
    p95Ms: values[p95Index],
    excluded,
  }
}

function addDetectedNegatives(latency, detected) {
  for (const kind of ['H1', 'H2', 'other']) {
    const count = detected[kind] ?? 0
    latency[kind].excluded.negative += count
    latency.all.excluded.negative += count
  }
}

function detectNegativeReplyTimes(events) {
  const helpTimes = new Map()
  for (const event of events) {
    if (event.type === 'help_requested') {
      helpTimes.set(`${event.projectKey}|${event.runId}|${event.helpId}`, event.at)
    }
  }
  const found = { H1: 0, H2: 0, other: 0 }
  for (const event of events) {
    if (event.type !== 'reply_recorded') continue
    const requestAt = helpTimes.get(`${event.projectKey}|${event.runId}|${event.helpId}`)
    if (requestAt && Date.parse(event.at) < Date.parse(requestAt)) {
      found[helpKind(event.helpId)] += 1
    }
  }
  return found
}

function requestMatches(request, filters) {
  if (filters.from !== null && Date.parse(request.requestAt) < Date.parse(filters.from)) return false
  if (filters.to !== null && Date.parse(request.requestAt) >= Date.parse(filters.to)) return false
  if (filters.projectKey !== null && request.projectKey !== filters.projectKey) return false
  if (filters.model !== null
      && request.model !== filters.model
      && request.modelId !== filters.model) return false
  if (filters.role !== null && request.role !== filters.role) return false
  if (filters.setup !== null) {
    if (filters.setup === '__unknown__') {
      if (request.setupVersion !== null) return false
    } else if (request.setupVersion !== filters.setup) {
      return false
    }
  }
  if (filters.help !== null) {
    if (filters.help === 'other') {
      if (request.helpId === 'H1' || request.helpId === 'H2') return false
    } else if (request.helpId !== filters.help) {
      return false
    }
  }
  if (filters.reason !== null && request.reason !== filters.reason) return false
  if (filters.supervisorRef !== null && request.supervisorRef !== filters.supervisorRef) return false
  return true
}

function segmentMatches(segment, filters, snapshotConfig, requests) {
  if (filters.projectKey !== null && segment.projectKey !== filters.projectKey) return false
  if (filters.from !== null && Date.parse(segment.startedAt) < Date.parse(filters.from)) return false
  if (filters.to !== null && Date.parse(segment.startedAt) >= Date.parse(filters.to)) return false
  if (filters.model !== null) {
    const full = `${segment.route.provider}/${segment.route.model}`
    if (segment.route.model !== filters.model && full !== filters.model) return false
  }
  if (filters.setup !== null) {
    const setupVersion = segment.snapshotId ? snapshotConfig.get(segment.snapshotId) ?? null : null
    if (filters.setup === '__unknown__') {
      if (setupVersion !== null) return false
    } else if (setupVersion !== filters.setup) {
      return false
    }
  }
  if (filters.supervisorRef !== null) {
    // A continuity segment does not carry a supervisorRef. Keep the
    // supervisor filter scoped to assistance replies instead of guessing.
    return false
  }
  if (filters.help !== null || filters.reason !== null || filters.role !== null) {
    // Dimensions specific to assistance exchanges do not apply to segments.
    return requests.length > 0
  }
  return true
}

function summarizeSuccess(requests, kind) {
  const selected = requests.filter(request => request.kind === kind)
  const withReply = selected.filter(request => request.replied)
  const evaluable = withReply.filter(request => request.runOutcome !== null)
  const numerator = selected.filter(request => request.success).length
  const denominator = evaluable.length
  const sameWorker = numerator
  const afterReplacement = selected.filter(request =>
    request.substitutionSuccess && request.substitutionClass === 'after_replacement').length
  const afterTakeover = selected.filter(request =>
    request.substitutionSuccess && request.substitutionClass === 'after_takeover').length
  return {
    numerator,
    denominator,
    rate: denominator > 0 ? numerator / denominator : null,
    display: denominator > 0 ? `${numerator}/${denominator}` : 'N/D',
    sameWorker,
    afterReplacement,
    afterTakeover,
    verifiedAfterReply: selected.filter(request =>
      request.replied && request.runOutcome === 'verified').length,
    exclusions: {
      withoutReply: selected.length - withReply.length,
      notConcluded: withReply.length - evaluable.length,
      deliveryNotConfirmed: evaluable.filter(request =>
        request.deliveryState !== 'confirmed').length,
    },
  }
}

function mergeRate(numerator, denominator) {
  return {
    numerator,
    denominator,
    rate: denominator > 0 ? numerator / denominator : null,
    display: denominator > 0 ? `${numerator}/${denominator}` : 'N/D',
  }
}

function sortedUnique(values) {
  return [...new Set(values.filter(value => value !== null && value !== undefined))]
    .sort((left, right) => String(left).localeCompare(String(right)))
}

export function computeUxAnalytics(input = {}, options = {}) {
  if (!isPlainObject(input)) fail('UX_ANALYTICS_INVALID_INPUT', 'Dati analitici non validi')
  const filters = normalizeUxFilters(options.filters ?? {})
  const now = options.now ? canonicalTimestamp(options.now, 'now') : new Date().toISOString()
  const demo = options.demo === true || input.demo === true
  const cleaned = cleanEvents(input.events ?? [])
  const negativeTimes = detectNegativeReplyTimes(cleaned.events)
  let projection
  try {
    projection = projectAssistance(cleaned.events, { strict: false })
  } catch (error) {
    fail(error?.code ?? 'UX_ANALYTICS_INVALID_INPUT', 'Proiezione assistenza non valida')
  }
  const orphanByCode = {}
  for (const rejection of projection.rejections) {
    bump(orphanByCode, rejection.code ?? 'ASSISTANCE_INVALID_STATE')
  }
  const rejectedByCode = { ...cleaned.rejectedByCode, ...orphanByCode }
  const orphanCount = projection.rejections.length

  const continuity = buildContinuityContext(input.continuitySnapshots ?? input.snapshots ?? [])
  const smartByRun = buildSmartContext(input.smartLinks ?? [])
  const costMap = buildRequestCostMap(cleaned.events)
  const eventsByRun = new Map()
  for (const event of cleaned.events) {
    const key = runKey(event.projectKey, event.runId)
    const list = eventsByRun.get(key) ?? []
    list.push(event)
    eventsByRun.set(key, list)
  }
  const positionsByRun = new Map()
  for (const [key, list] of eventsByRun) positionsByRun.set(key, eventPositions(list))

  const canonicalRequests = []
  for (const runState of projection.runs) {
    const key = runKey(runState.projectKey, runState.runId)
    const runFact = continuity.runFacts.get(key) ?? null
    const positions = positionsByRun.get(key) ?? {
      position: new Map(),
      replacementPositions: [],
      takeoverPositions: [],
    }
    const requests = Object.values(runState.requests)
      .sort((left, right) => helpOrder(left.helpId) - helpOrder(right.helpId))
    const assistantOutcome = runState.runOutcome?.outcome ?? null
    const effectiveOutcome = assistantOutcome ?? runFact?.outcome ?? null
    const outcomeAt = runState.runOutcome?.at ?? (runFact ? runFact.updatedAt : null)
    const outcomeSource = assistantOutcome ? 'assistance'
      : runFact?.outcome ? 'continuity' : null
    const runTerminal = Boolean(runState.control.terminal || effectiveOutcome !== null
      || ['terminal', 'stopped', 'ended'].includes(runFact?.status))

    for (const request of requests) {
      const base = request.request
      const reply = request.reply
      const helpEventIndex = positions.position.get(base.eventId) ?? -1
      const replaceAfter = positions.replacementPositions.some(index =>
        helpEventIndex >= 0 && index > helpEventIndex)
      const replaceBefore = positions.replacementPositions.some(index =>
        helpEventIndex >= 0 && index < helpEventIndex)
      const takeoverAfter = positions.takeoverPositions.some(index =>
        helpEventIndex >= 0 && index > helpEventIndex)
      const takeoverBefore = positions.takeoverPositions.some(index =>
        helpEventIndex >= 0 && index < helpEventIndex)
      const laterHelp = requests.some(other => helpOrder(other.helpId) > helpOrder(request.helpId))
      const laterReplacement = Boolean(request.replacement || replaceAfter)
      const laterTakeover = Boolean(takeoverAfter || reply?.action === 'takeover')
      const requestAt = base.at ?? null
      const replyAt = reply?.at ?? null
      let latencyMs = null
      let latencyExcluded = null
      if (reply) {
        if (!requestAt || !replyAt) latencyExcluded = 'missing'
        else {
          const delta = Date.parse(replyAt) - Date.parse(requestAt)
          if (!Number.isFinite(delta) || delta < 0) latencyExcluded = 'negative'
          else latencyMs = delta
        }
      }
      const costItem = costMap.get(`${runState.projectKey}|${runState.runId}|${request.helpId}`)
        ?? { tokens: 0, tokensKnown: false, costs: {} }
      const smartLink = latestSmartLink(smartByRun, runState.projectKey, runState.runId, requestAt)
      const setupVersion = runFact?.setupVersion ?? smartLink?.configVersion ?? null
      const linkedEvents = cleaned.events.filter(event =>
        event.projectKey === runState.projectKey
        && event.runId === runState.runId
        && event.helpId === request.helpId
        && event.linkedIds?.smartDecisionId)
      const eventSmartDecisionId = linkedEvents.at(-1)?.linkedIds?.smartDecisionId ?? null
      const deliveryState = request.delivery?.state ?? null
      const denominatorEligible = Boolean(reply && effectiveOutcome !== null)
      const noLaterSubstitution = !laterHelp && !laterReplacement && !laterTakeover
      const success = Boolean(
        denominatorEligible
        && effectiveOutcome === 'verified'
        && deliveryState === 'confirmed'
        && noLaterSubstitution,
      )
      const substitutionBefore = replaceBefore || takeoverBefore
        || reply?.action === 'replace' || reply?.action === 'takeover'
      const substitutionSuccess = Boolean(
        denominatorEligible
        && effectiveOutcome === 'verified'
        && deliveryState === 'confirmed'
        && !laterHelp
        && substitutionBefore
        && !success,
      )
      const substitutionClass = reply?.action === 'takeover' || takeoverBefore
        ? 'after_takeover'
        : (replaceBefore || reply?.action === 'replace' || replaceAfter
          ? 'after_replacement' : null)
      canonicalRequests.push({
        projectKey: runState.projectKey,
        runId: runState.runId,
        helpId: request.helpId,
        ordinal: helpOrder(request.helpId),
        kind: helpKind(request.helpId),
        requestAt,
        requesterRef: base.requesterRef,
        recipientRef: request.delivery?.recipientRef ?? null,
        role: base.role,
        model: base.model,
        modelId: modelIdOf(base),
        provider: base.provider,
        effort: base.effort,
        setupVersion,
        smartDecisionId: eventSmartDecisionId ?? smartLink?.decisionId ?? null,
        reviewId: smartLink?.reviewId ?? null,
        reason: base.reason ?? 'unknown',
        blocking: base.blocking,
        provenance: base.provenance,
        replied: Boolean(reply),
        replyAt,
        replyAction: reply?.action ?? null,
        replyReason: reply?.reason ?? null,
        supervisorRef: reply?.supervisorRef ?? null,
        latencyMs,
        latencyExcluded,
        delivery: request.delivery ? {
          state: request.delivery.state,
          channel: request.delivery.channel,
          attempt: request.delivery.deliveryAttempt,
          at: request.delivery.at,
          resultAt: request.delivery.resultAt ?? null,
          reconciled: Boolean(request.delivery.reconciled),
        } : null,
        deliveryState,
        deliveryAttempts: Array.isArray(request.deliveryAttempts)
          ? request.deliveryAttempts.length : 0,
        applicationState: request.application?.state ?? null,
        replacement: Boolean(request.replacement || laterReplacement),
        takeover: Boolean(request.status === 'takeover' || laterTakeover),
        runOutcome: effectiveOutcome,
        runOutcomeAt: outcomeAt,
        runOutcomeSource: outcomeSource,
        runTerminal,
        pending: !reply && !runTerminal,
        success,
        substitutionSuccess,
        substitutionClass,
        successClass: success ? 'same_worker'
          : substitutionSuccess ? substitutionClass
            : effectiveOutcome === 'verified' && deliveryState === 'confirmed' ? 'excluded'
              : 'not_successful',
        checks: {
          requested: true,
          replied: Boolean(reply),
          deliveryConfirmed: deliveryState === 'confirmed',
          appliedVerified: request.application?.state === 'verified',
          runVerified: effectiveOutcome === 'verified',
          noLaterHelp: !laterHelp,
          noLaterReplacement: !laterReplacement,
          noLaterTakeover: !laterTakeover,
        },
        tokens: costItem.tokensKnown ? costItem.tokens : null,
        costs: { ...costItem.costs },
        linked: {
          cellId: null,
          campaignId: null,
          reviewId: smartLink?.reviewId ?? null,
          segmentId: null,
          workerRef: base.requesterRef ?? null,
        },
      })
    }
  }

  // Attach linked ids from the normalized event stream. linkedIds is closed by
  // ux/assistance.mjs and never contains free text.
  for (const request of canonicalRequests) {
    const events = cleaned.events.filter(event =>
      event.projectKey === request.projectKey
      && event.runId === request.runId
      && event.helpId === request.helpId
      && event.linkedIds)
    for (const event of events) {
      for (const field of ['campaignId', 'reviewId', 'segmentId', 'workerRef', 'smartDecisionId']) {
        if (event.linkedIds[field]) {
          if (field === 'smartDecisionId') request.smartDecisionId = event.linkedIds[field]
          else if (field === 'reviewId') {
            request.reviewId = event.linkedIds[field]
            request.linked.reviewId = event.linkedIds[field]
          } else request.linked[field] = event.linkedIds[field]
        }
      }
    }
  }

  canonicalRequests.sort((left, right) =>
    left.projectKey.localeCompare(right.projectKey)
    || left.runId.localeCompare(right.runId)
    || left.ordinal - right.ordinal)

  const normalizedSegments = []
  for (const raw of Array.isArray(input.segments) ? input.segments : []) {
    try {
      normalizedSegments.push(normalizeSupervisionSegment(raw))
    } catch {
      // Invalid continuity segments were already rejected at the source.
    }
  }

  const filteredRequests = canonicalRequests.filter(request => requestMatches(request, filters))
  const filteredSegments = normalizedSegments.filter(segment =>
    segmentMatches(segment, filters, continuity.snapshotConfig, filteredRequests))

  const rawAggregates = Array.isArray(input.legacyAggregates) ? input.legacyAggregates : []
  const aggregateByKey = new Map()
  for (const item of rawAggregates) {
    if (!item || typeof item !== 'object') continue
    const key = `${item.projectKey ?? ''}|${item.runId ?? ''}|${item.aggregateId ?? ''}`
    const fingerprint = canonicalJson(item)
    if (aggregateByKey.has(key)) {
      if (aggregateByKey.get(key).fingerprint !== fingerprint) {
        // Duplicati identici sono replay idempotenti. Per un conflitto sullo
        // stesso identificativo si conserva il primo record senza inventare
        // conteggi o associare l'aggregato a un HELP.
        continue
      }
      continue
    }
    aggregateByKey.set(key, { item, fingerprint })
  }
  const legacyAggregates = [...aggregateByKey.values()].map(entry => entry.item)
    .filter(item => filters.projectKey === null || item.projectKey === filters.projectKey)
    .filter(item => {
      if (filters.from === null && filters.to === null) return true
      if (!item.at) return false
      if (filters.from !== null && Date.parse(item.at) < Date.parse(filters.from)) return false
      if (filters.to !== null && Date.parse(item.at) >= Date.parse(filters.to)) return false
      return true
    })
    .map(item => ({
      projectKey: item.projectKey,
      runId: item.runId,
      aggregateId: item.aggregateId,
      count: item.count,
      at: item.at ?? null,
      timeBasis: item.timeBasis ?? null,
    }))
    .sort((left, right) =>
      left.projectKey.localeCompare(right.projectKey)
      || left.runId.localeCompare(right.runId)
      || left.aggregateId.localeCompare(right.aggregateId))

  const kindCounts = (items, selector) => ({
    total: items.length,
    H1: items.filter(item => selector(item) === 'H1').length,
    H2: items.filter(item => selector(item) === 'H2').length,
    other: items.filter(item => selector(item) === 'other').length,
  })
  const requestCounts = kindCounts(filteredRequests, item => item.kind)
  const replyItems = filteredRequests.filter(item => item.replied)
  const replyCounts = kindCounts(replyItems, item => item.kind)
  const deliveryStates = {
    confirmed: 0,
    unknown: 0,
    accepted: 0,
    attempted: 0,
    error: 0,
    missing: 0,
  }
  for (const request of filteredRequests) {
    const state = request.deliveryState
    if (state === null) deliveryStates.missing += 1
    else if (Object.hasOwn(deliveryStates, state)) deliveryStates[state] += 1
  }
  const pending = filteredRequests.filter(item => item.pending).length
  const unansweredClosed = filteredRequests.filter(item =>
    !item.replied && !item.pending).length
  const replacements = filteredRequests.filter(item => item.replacement).length
  const takeovers = filteredRequests.filter(item => item.takeover).length
  const appliedVerified = filteredRequests.filter(item =>
    item.applicationState === 'verified').length
  const permissionIncidents = filteredRequests.filter(item =>
    item.reason === 'permissions').length

  const latencyByKind = {
    H1: summarizeUxLatency(filteredRequests.filter(item =>
      item.kind === 'H1' && item.replied).map(item => item.latencyMs)),
    H2: summarizeUxLatency(filteredRequests.filter(item =>
      item.kind === 'H2' && item.replied).map(item => item.latencyMs)),
    other: summarizeUxLatency(filteredRequests.filter(item =>
      item.kind === 'other' && item.replied).map(item => item.latencyMs)),
    all: summarizeUxLatency(replyItems.map(item => item.latencyMs)),
  }
  addDetectedNegatives(latencyByKind, negativeTimes)

  const costsByCurrency = {}
  let tokens = 0
  let tokensKnown = 0
  let knownCostRequests = 0
  for (const request of filteredRequests) {
    if (request.tokens !== null) {
      tokens += request.tokens
      tokensKnown += 1
    }
    const currencies = Object.entries(request.costs)
    if (currencies.length > 0) knownCostRequests += 1
    for (const [currency, amountMinor] of currencies) {
      const item = costsByCurrency[currency] ?? {
        amountMinor: 0,
        requests: 0,
      }
      item.amountMinor += amountMinor
      item.requests += 1
      costsByCurrency[currency] = item
    }
  }
  const tokenMissing = filteredRequests.length - tokensKnown
  const costMissing = filteredRequests.length - knownCostRequests
  const costStatus = knownCostRequests === 0
    ? 'N/D'
    : costMissing > 0 ? 'partial' : 'available'
  const costs = {
    attribution: 'exchange_only',
    tokens: {
      total: tokensKnown > 0 ? tokens : null,
      knownRequests: tokensKnown,
      missingRequests: tokenMissing,
      complete: tokenMissing === 0 && filteredRequests.length > 0,
      coverage: mergeRate(tokensKnown, filteredRequests.length),
    },
    byCurrency: costsByCurrency,
    knownCostRequests,
    missingCostRequests: costMissing,
    status: costStatus,
    coverage: mergeRate(knownCostRequests, filteredRequests.length),
    note: 'Solo consumo attribuibile allo scambio; nessuna conversione di valuta.',
  }

  const successAfter = {
    H1: summarizeSuccess(filteredRequests, 'H1'),
    H2: summarizeSuccess(filteredRequests, 'H2'),
  }

  const replySupervisors = new Map()
  for (const request of replyItems) {
    if (!request.supervisorRef) continue
    const item = replySupervisors.get(request.supervisorRef) ?? {
      supervisorRef: request.supervisorRef,
      replies: 0,
      confirmedDeliveries: 0,
      replacements: 0,
      takeovers: 0,
      sameWorkerSuccesses: 0,
    }
    item.replies += 1
    if (request.deliveryState === 'confirmed') item.confirmedDeliveries += 1
    if (request.replacement) item.replacements += 1
    if (request.takeover) item.takeovers += 1
    if (request.success) item.sameWorkerSuccesses += 1
    replySupervisors.set(request.supervisorRef, item)
  }
  const replySupervisorList = [...replySupervisors.values()]
    .sort((left, right) => left.supervisorRef.localeCompare(right.supervisorRef))

  const handoffBuckets = new Map()
  for (const request of filteredRequests) {
    const key = runKey(request.projectKey, request.runId)
    const list = handoffBuckets.get(key) ?? []
    list.push(request)
    handoffBuckets.set(key, list)
  }
  let replyHandoffs = 0
  for (const list of handoffBuckets.values()) {
    list.sort((left, right) => left.ordinal - right.ordinal)
    for (let index = 1; index < list.length; index += 1) {
      const left = list[index - 1].supervisorRef
      const right = list[index].supervisorRef
      if (left && right && left !== right) replyHandoffs += 1
    }
  }

  let segmentSummary
  try {
    segmentSummary = summarizeSupervisionSegments(filteredSegments)
  } catch {
    segmentSummary = {
      schemaVersion: 1,
      supervisors: [],
      totals: { segments: 0, tokensKnown: 0, tokensMissing: 0, tokens: 0, costs: {}, tokensComplete: false },
    }
  }
  let sharedSegments = 0
  for (const segment of filteredSegments) {
    const end = segment.endedAt ? Date.parse(segment.endedAt) : Date.parse(now)
    const runs = new Set()
    for (const request of canonicalRequests) {
      if (request.projectKey !== segment.projectKey || !request.requestAt) continue
      const at = Date.parse(request.requestAt)
      if (at >= Date.parse(segment.startedAt) && at <= end) {
        runs.add(runKey(request.projectKey, request.runId))
      }
    }
    if (runs.size >= 2) sharedSegments += 1
  }
  const segmentRoutesByProject = new Map()
  for (const segment of filteredSegments) {
    const list = segmentRoutesByProject.get(segment.projectKey) ?? []
    list.push(segment)
    segmentRoutesByProject.set(segment.projectKey, list)
  }
  let routeChanges = 0
  for (const list of segmentRoutesByProject.values()) {
    list.sort((left, right) => Date.parse(left.startedAt) - Date.parse(right.startedAt)
      || left.segmentId.localeCompare(right.segmentId))
    for (let index = 1; index < list.length; index += 1) {
      const previous = list[index - 1].route
      const current = list[index].route
      if (previous.provider !== current.provider
          || previous.model !== current.model
          || previous.effort !== current.effort) routeChanges += 1
    }
  }
  const segmentCoverage = {
    segments: filteredSegments.length,
    tokensKnown: segmentSummary.totals.tokensKnown ?? 0,
    tokensMissing: segmentSummary.totals.tokensMissing ?? 0,
    tokensComplete: Boolean(segmentSummary.totals.tokensComplete),
    costKnown: filteredSegments.filter(segment => segment.cost !== null).length,
    costMissing: filteredSegments.filter(segment => segment.cost === null).length,
    attributedToRequests: 0,
    sharedSegments,
  }

  const identityCounts = { observed: 0, divergent: 0, unknown: 0 }
  const warningKeys = new Set()
  for (const observation of continuity.identityObservations) {
    if (filters.projectKey !== null && observation.projectKey !== filters.projectKey) continue
    if (Object.hasOwn(identityCounts, observation.status)) identityCounts[observation.status] += 1
    if (observation.warningKey) warningKeys.add(observation.warningKey)
  }
  const identity = {
    observations: identityCounts,
    total: identityCounts.observed + identityCounts.divergent + identityCounts.unknown,
    warningKeys: warningKeys.size,
    warningText: identityCounts.divergent > 0 || identityCounts.unknown > 0
      ? 'Alcune osservazioni del supervisore divergono o non sono verificabili.'
      : null,
  }

  const sourceStateInput = isPlainObject(input.sourceState) ? input.sourceState : {}
  const sourceAnomalies = Number.isSafeInteger(sourceStateInput.anomalies)
    ? sourceStateInput.anomalies : 0
  const sourceState = {
    demo,
    telemetryEnabled: sourceStateInput.telemetryEnabled !== false,
    sources: isPlainObject(sourceStateInput.sources) ? { ...sourceStateInput.sources } : {},
    lastSyncAt: sourceStateInput.lastSyncAt ?? null,
    partial: Boolean(sourceStateInput.partial || sourceAnomalies > 0
      || cleaned.anomalies > 0 || orphanCount > 0 || continuity.invalidSnapshots > 0),
    anomalies: {
      source: sourceAnomalies,
      rejectedEvents: orphanCount,
      invalidDefinitions: cleaned.anomalies + continuity.invalidSnapshots,
      negativeTiming: negativeTimes.H1 + negativeTimes.H2 + negativeTimes.other,
    },
    sourceErrors: isPlainObject(sourceStateInput.sourceErrors)
      ? { ...sourceStateInput.sourceErrors } : {},
  }

  const summary = {
    requests: requestCounts,
    replies: replyCounts,
    deliveries: deliveryStates,
    pending,
    unansweredClosed,
    orphans: {
      total: orphanCount,
      byCode: orphanByCode,
    },
    legacy: {
      aggregates: legacyAggregates.length,
      helpCount: legacyAggregates.reduce((total, item) => total + item.count, 0),
      unattributed: true,
    },
    replacements,
    takeovers,
    appliedVerified,
    permissionIncidents,
    successAfter,
    latency: latencyByKind,
    costs,
    supervisors: {
      distinctReplyRefs: replySupervisorList.length,
      replyHandoffs,
      routeChanges,
      sharedSegments,
    },
    coverage: {
      requestsTotal: filteredRequests.length,
      requestsWithReply: replyItems.length,
      confirmedDeliveries: deliveryStates.confirmed,
      activeRequests: pending,
      dataPartial: sourceState.partial,
      lastUpdatedAt: sourceState.lastSyncAt,
    },
  }

  const availableFilters = {
    projects: sortedUnique([
      ...canonicalRequests.map(item => item.projectKey),
      ...rawAggregates.map(item => item?.projectKey),
      ...normalizedSegments.map(item => item.projectKey),
    ]),
    models: sortedUnique(canonicalRequests.flatMap(item => [item.model, item.modelId])),
    providers: sortedUnique(canonicalRequests.map(item => item.provider)),
    roles: sortedUnique(canonicalRequests.map(item => item.role)),
    efforts: sortedUnique(canonicalRequests.map(item => item.effort)),
    setups: sortedUnique(canonicalRequests.map(item => item.setupVersion)),
    helpIds: sortedUnique(canonicalRequests.map(item => item.helpId)),
    reasons: sortedUnique(canonicalRequests.map(item => item.reason)),
    supervisors: sortedUnique(canonicalRequests.map(item => item.supervisorRef)),
  }

  return {
    schemaVersion: UX_ANALYTICS_SCHEMA_VERSION,
    generatedAt: now,
    demo,
    sourceState,
    filters,
    summary,
    supervisors: {
      replyRefs: replySupervisorList,
      segmentSummary: {
        schemaVersion: segmentSummary.schemaVersion ?? 1,
        supervisors: segmentSummary.supervisors ?? [],
        totals: segmentSummary.totals ?? { segments: 0, tokensKnown: 0, tokensMissing: 0, tokens: 0, costs: {}, tokensComplete: false },
      },
      coverage: segmentCoverage,
      routeChanges,
      replyHandoffs,
      sharedSegments,
      attributedToRequests: 0,
    },
    identity,
    requests: filteredRequests.map(request => {
      return request
    }),
    legacyAggregates,
    availableFilters,
  }
}

export const computeUxAssistanceMetrics = computeUxAnalytics
