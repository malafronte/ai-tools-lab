import { createHash } from 'node:crypto'

const EVENT_TYPES = new Set([
  'campaign_started', 'run_linked', 'run_closed', 'worker_reserved', 'worker_finished',
  'snapshot_sealed', 'tests_completed', 'review_submitted', 'review_rejected',
  'finding_registered', 'triaged', 'fix_assigned', 'fixes_completed',
  'finding_evaluated', 'route_changed', 'budget_updated', 'paused', 'resumed',
  'final_checked', 'closed'
])

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/
const VERSION_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,255}$/
const TIMESTAMP_RE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/
const EFFORT_LADDER = ['low', 'medium', 'high', 'xhigh']
const BASE_EFFORTS = ['low', 'medium', 'high']

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort(compareText)
      .map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

export function digest(value) {
  return createHash('sha256').update(canonicalJson(value)).digest('hex')
}

function comparableCostRow(row) {
  const { eventId, ...rest } = row
  return rest
}

export function dedupeCostRows(rows) {
  const byRequest = new Map()
  let duplicateRowsIgnored = 0
  for (const row of rows) {
    assert(typeof row.requestId === 'string' && ID_RE.test(row.requestId), 'invalid requestId')
    const existing = byRequest.get(row.requestId)
    if (!existing) {
      byRequest.set(row.requestId, row)
      continue
    }
    assert(
      canonicalJson(comparableCostRow(existing)) === canonicalJson(comparableCostRow(row)),
      `conflicting duplicate requestId: ${row.requestId}`
    )
    duplicateRowsIgnored += 1
    if (compareText(row.eventId, existing.eventId) < 0) byRequest.set(row.requestId, row)
  }
  const deduplicated = [...byRequest.values()]
    .sort((left, right) => compareText(left.requestId, right.requestId))
  return { rows: deduplicated, duplicateRowsIgnored }
}

export function summarizeEconomicLedger(rows) {
  const { rows: deduplicated, duplicateRowsIgnored } = dedupeCostRows(rows)
  const byCurrency = {}
  const phaseCosts = {
    measured: {},
    estimated: {}
  }
  const byBucket = {}
  let observedTokens = 0
  let unknownTokenAttempts = 0
  let missingCostRows = 0

  const ensureCurrency = currency => {
    if (!byCurrency[currency]) {
      byCurrency[currency] = {
        measuredTokens: 0,
        measuredCostMinor: 0,
        estimatedTokens: 0,
        estimatedCostMinor: 0
      }
    }
    return byCurrency[currency]
  }

  for (const row of deduplicated) {
    assert(row.kind === 'measured' || row.kind === 'estimated' || row.kind === 'unknown', 'invalid cost kind')
    if (row.tokens === null) {
      assert(row.kind === 'unknown', 'unknown token count requires unknown usage kind')
      unknownTokenAttempts += 1
    } else {
      assert(Number.isSafeInteger(row.tokens) && row.tokens >= 0, 'invalid token count')
      observedTokens += row.tokens
      const bucket = row.currency ?? 'unvalued'
      byBucket[bucket] = (byBucket[bucket] ?? 0) + row.tokens
    }
    if (row.costMinor === null) {
      missingCostRows += 1
      assert(row.kind !== 'unknown' || row.currency === null, 'unknown usage cannot carry a currency')
      continue
    }
    assert(row.kind === 'measured' || row.kind === 'estimated', 'priced row must be measured or estimated')
    assert(typeof row.currency === 'string' && /^[A-Z]{3}$/.test(row.currency), 'priced row needs currency')
    assert(Number.isSafeInteger(row.costMinor) && row.costMinor >= 0, 'cost must use integer minor units')
    const bucket = ensureCurrency(row.currency)
    const tokenField = row.kind === 'measured' ? 'measuredTokens' : 'estimatedTokens'
    const costField = row.kind === 'measured' ? 'measuredCostMinor' : 'estimatedCostMinor'
    bucket[tokenField] += row.tokens ?? 0
    bucket[costField] += row.costMinor
    phaseCosts[row.kind][row.phase] ??= {}
    phaseCosts[row.kind][row.phase][row.currency] =
      (phaseCosts[row.kind][row.phase][row.currency] ?? 0) + row.costMinor
  }

  const sortedByCurrency = Object.fromEntries(
    Object.keys(byCurrency).sort(compareText).map(currency => [currency, byCurrency[currency]])
  )
  const sortedBuckets = Object.fromEntries(
    Object.keys(byBucket).sort(compareText).map(key => [key, byBucket[key]])
  )

  return {
    deduplicatedRequestIds: deduplicated.map(row => row.requestId),
    duplicateRowsIgnored,
    byCurrency: sortedByCurrency,
    observedTokens: {
      total: observedTokens,
      byBucket: sortedBuckets,
      unknownTokenAttempts
    },
    measuredCostByPhaseMinor: phaseCosts.measured,
    estimatedCostByPhaseMinor: phaseCosts.estimated,
    missingCostRows,
    subscriptionCostTreatedAsZero: false,
    implicitConversions: []
  }
}

function validateEventShape(event, campaignId, expectedRev) {
  assert(event && typeof event === 'object' && !Array.isArray(event), 'event must be an object')
  assert(EVENT_TYPES.has(event.type), `unknown event type: ${event.type}`)
  assert(event.campaignId === campaignId, 'event campaign mismatch')
  assert(Number.isSafeInteger(event.campaignRev) && event.campaignRev === expectedRev, 'event revision gap')
  assert(event.eventId === `${campaignId}-E${expectedRev}`, 'eventId does not match campaign revision')
  assert(
    (expectedRev === 1) === (event.type === 'campaign_started'),
    expectedRev === 1 ? 'event log must start with campaign_started' : 'campaign_started must be revision 1'
  )
  assert(typeof event.commandId === 'string' && ID_RE.test(event.commandId), 'invalid event commandId')
  assert(typeof event.at === 'string' && TIMESTAMP_RE.test(event.at), 'invalid event timestamp')
  assert(Number.isFinite(Date.parse(event.at)), 'event timestamp is not a real UTC date')
  if (event.type === 'snapshot_sealed') assert(typeof event.version === 'string' && VERSION_RE.test(event.version), 'invalid version')
}

function orderEventsByRevision(events) {
  assert(Array.isArray(events), 'events must be an array')
  const byId = new Map()
  for (const event of events) {
    assert(typeof event?.eventId === 'string', 'eventId required')
    const existing = byId.get(event.eventId)
    if (existing) {
      assert(canonicalJson(existing) === canonicalJson(event), `conflicting duplicate eventId: ${event.eventId}`)
      continue
    }
    byId.set(event.eventId, event)
  }
  return [...byId.values()].sort((left, right) => {
    const byCampaign = compareText(left.campaignId, right.campaignId)
    return byCampaign || left.campaignRev - right.campaignRev
  })
}

export function canonicalizeEvents(events) {
  const sorted = orderEventsByRevision(events)
  const uniqueCount = sorted.length
  const campaignIds = [...new Set(sorted.map(event => event.campaignId))]
  for (const campaignId of campaignIds) {
    const campaignEvents = sorted.filter(event => event.campaignId === campaignId)
    campaignEvents.forEach((event, index) => validateEventShape(event, campaignId, index + 1))
  }
  return { events: sorted, duplicateEventsIgnored: events.length - uniqueCount }
}

export function inspectCanonicalEvents(events) {
  const { events: ordered, duplicateEventsIgnored } = canonicalizeEvents(events)
  assert(ordered.length > 0, 'cannot inspect an empty log')
  return inspectOrderedEvents(ordered, duplicateEventsIgnored)
}

function isCausallyValidEventLog(events) {
  try {
    return canonicalizeEvents(events).events.length > 0
  } catch {
    return false
  }
}

function inspectOrderedEvents(ordered, duplicateEventsIgnored) {
  const interventionsByFinding = {}
  const failureCountsByFinding = {}
  const promotions = []
  const routeChanges = []
  let roundsCompleted = 0
  let fixPassesUsed = 0
  let diagnosisCount = 0
  let lastVersion = null
  let lastReviewFindings = []
  let lastFinalCheck = null
  let lastClosed = null
  let lastPaused = null

  for (const event of ordered) {
    if (event.type === 'snapshot_sealed') lastVersion = event.version
    if (event.type === 'tests_completed') roundsCompleted = Math.max(roundsCompleted, event.round)
    if (event.type === 'review_submitted') {
      roundsCompleted = Math.max(roundsCompleted, event.round)
      lastReviewFindings = [...event.findingIds]
    }
    if (event.type === 'triaged' && event.findingIds.length > 0) fixPassesUsed += 1
    if (event.type === 'fix_assigned') {
      interventionsByFinding[event.findingId] = (interventionsByFinding[event.findingId] ?? 0) + 1
    }
    if (event.type === 'finding_evaluated') {
      if (event.classification === 'unresolved' || event.classification === 'reopened') {
        failureCountsByFinding[event.findingId] =
          (failureCountsByFinding[event.findingId] ?? 0) + 1
      }
      if (event.decision.reason === 'architectural_alternative') diagnosisCount += 1
      if (event.decision.toLevel > event.decision.fromLevel) {
        promotions.push({
          findingId: event.findingId,
          fromLevel: event.decision.fromLevel,
          toLevel: event.decision.toLevel,
          reason: event.decision.reason,
          round: event.round
        })
      }
    }
    if (event.type === 'route_changed') {
      routeChanges.push({
        unitId: event.unitId,
        findingId: event.findingId ?? null,
        reason: event.decision.reason,
        fromLevel: event.decision.fromLevel,
        toLevel: event.decision.toLevel,
        route: event.route ?? null
      })
    }
    if (event.type === 'final_checked') lastFinalCheck = event
    if (event.type === 'paused') lastPaused = event
    if (event.type === 'closed') lastClosed = event
  }

  const outcome = lastClosed ? lastClosed.outcome : lastPaused ? 'paused' : 'active'
  const finalVerification = lastFinalCheck ? {
    version: lastFinalCheck.reviewedVersion,
    passed: lastFinalCheck.passed,
    sameVersionAsLastSnapshot: lastFinalCheck.reviewedVersion === lastVersion
  } : null
  const acceptedInvariantHolds = outcome !== 'accepted' || Boolean(
    finalVerification?.passed &&
    finalVerification?.sameVersionAsLastSnapshot &&
    lastReviewFindings.length === 0
  )

  return {
    outcome,
    canonicalEventCount: ordered.length,
    duplicateEventsIgnored,
    roundsCompleted,
    fixPassesUsed,
    interventionsByFinding,
    failureCountsByFinding,
    promotions,
    routeChanges,
    diagnosisCount,
    residualOpenFindings: lastReviewFindings,
    finalVerification,
    lastSnapshotVersion: lastVersion,
    terminationReason: lastClosed?.reason ?? lastPaused?.reason ?? null,
    acceptedInvariantHolds
  }
}

function mulberry32(seed) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6D2B79F5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function pick(random, values) {
  return values[Math.floor(random() * values.length)]
}

function makeSettings(random, variant) {
  const maxRounds = variant === 'round-limit' ? 2 : variant === 'stall' ? 5 : pick(random, [3, 4, 5])
  const maxCost = random() < 0.5 ? null : pick(random, [40, 50, 75])
  return {
    enabled: true,
    mode: 'adaptive',
    maxRounds,
    maxFixPasses: maxRounds - 1,
    maxFixAttemptsPerFinding: variant === 'stall' ? pick(random, [3, 4]) : pick(random, [2, 3, 4]),
    maxStalledRounds: variant === 'stall' ? 2 : pick(random, [1, 2]),
    maxReviewRetries: pick(random, [0, 1, 2]),
    maxWorkerStarts: pick(random, [20, 40, 80]),
    independentReviewer: true,
    freshReviewerContext: true,
    requireRegressionTests: true,
    requireFinalVerification: true,
    autoFix: true,
    blockingSeverities: ['P0', 'P1', 'P2'],
    budget: {
      maxTokens: pick(random, [4000, 6000, 8000, 10000]),
      maxCost,
      currency: maxCost === null ? null : pick(random, ['EUR', 'USD']),
      maxMinutes: pick(random, [30, 60, 120]),
      onUnknown: pick(random, ['warn', 'pause'])
    }
  }
}

function makeOrigins(random) {
  const values = ['default', 'global', 'project', 'override']
  const keys = [
    'enabled', 'mode', 'maxRounds', 'maxFixPasses', 'maxFixAttemptsPerFinding',
    'maxStalledRounds', 'maxReviewRetries', 'maxWorkerStarts', 'independentReviewer',
    'freshReviewerContext', 'requireRegressionTests', 'requireFinalVerification',
    'autoFix', 'blockingSeverities', 'budget.maxTokens', 'budget.maxCost',
    'budget.currency', 'budget.maxMinutes', 'budget.onUnknown'
  ]
  return Object.fromEntries(keys.map((key, index) => [key, index < 2 ? values[0] : pick(random, values)]))
}

function makeAt(seed, index, revision) {
  const day = String(1 + ((seed + index) % 28)).padStart(2, '0')
  const hour = String((seed + index + revision) % 24).padStart(2, '0')
  const minute = String((index * 7 + revision * 11) % 60).padStart(2, '0')
  const second = String((seed + revision * 13) % 60).padStart(2, '0')
  return `2026-01-${day}T${hour}:${minute}:${second}Z`
}

function makeCoverage(cellId, failed, round) {
  return [{
    cellId,
    status: failed ? 'fail' : 'pass',
    proofRef: `proof-r${round}`
  }]
}

function buildSequence(seed, index) {
  const random = mulberry32((seed * 0x9E3779B1 + (index + 1) * 0x85EBCA6B) >>> 0)
  const variant = ['accepted-clean', 'accepted-multi', 'round-limit', 'stall', 'paused'][index % 5]
  const campaignId = `S${seed}-C${String(index + 1).padStart(3, '0')}`
  const settings = makeSettings(random, variant)
  const origins = makeOrigins(random)
  const provider = pick(random, ['provider-eu', 'provider-us'])
  const model = pick(random, ['model-alpha', 'model-beta'])
  const baseLevel = pick(random, [2, 3])
  const escalatedLevel = Math.min(5, baseLevel + 2)
  const cellId = `AC${1 + Math.floor(random() * 3)}`
  const baseEffort = pick(random, BASE_EFFORTS)
  const escalatedEffort = EFFORT_LADDER[
    Math.min(EFFORT_LADDER.length - 1, EFFORT_LADDER.indexOf(baseEffort) + 1)
  ]
  const alternativeModel = model === 'model-alpha' ? 'model-beta' : 'model-alpha'
  const alternativeEffort = EFFORT_LADDER[
    Math.min(EFFORT_LADDER.length - 1, EFFORT_LADDER.indexOf(escalatedEffort) + 1)
  ]
  const baseRoute = { provider, model, effort: baseEffort, level: baseLevel }
  const escalatedRoute = { provider, model, effort: escalatedEffort, level: escalatedLevel }
  const alternativeRoute = {
    provider,
    model: alternativeModel,
    effort: alternativeEffort,
    level: escalatedLevel
  }
  const stages = []
  const push = (type, fields = {}) => {
    const revision = stages.length + 1
    stages.push({
      schemaVersion: 1,
      campaignId,
      commandId: `cmd-${campaignId}-${revision}`,
      type,
      campaignRev: revision,
      eventId: `${campaignId}-E${revision}`,
      at: makeAt(seed, index, revision),
      ...fields
    })
  }

  push('campaign_started', {
    audit: false,
    criterionIds: [cellId],
    policyRef: 'policy-synthetic',
    settings: structuredClone(settings),
    origins: structuredClone(origins)
  })
  push('snapshot_sealed', { version: 'v1' })

  if (variant === 'accepted-clean') {
    const withFix = (index + seed) % 2 === 1
    push('tests_completed', { version: 'v1', round: 1, proofRef: 'tests-r1' })
    push('review_submitted', {
      reviewedVersion: 'v1',
      reviewRunId: 'review-r1',
      round: 1,
      coverage: makeCoverage(cellId, withFix, 1),
      findingIds: withFix ? ['F1'] : []
    })
    if (withFix) {
      push('finding_registered', {
        findingId: 'F1', unitId: 'TU1', criterionId: cellId, round: 1,
        reviewedVersion: 'v1', severity: pick(random, ['P1', 'P2']),
        classification: 'first_seen', proofRef: 'proof-r1', reviewRunId: 'review-r1'
      })
      push('triaged', { reviewedVersion: 'v1', findingIds: ['F1'] })
      push('fix_assigned', {
        findingId: 'F1', fixAttemptId: 'F1-F1', runId: 'run-fix-1',
        fixPass: 1, beforeVersion: 'v1'
      })
      push('fixes_completed', { beforeVersion: 'v1', version: 'v2', proofRef: 'proof-fix-1' })
      push('snapshot_sealed', { version: 'v2' })
      push('tests_completed', { version: 'v2', round: 2, proofRef: 'tests-r2' })
      push('review_submitted', {
        reviewedVersion: 'v2', reviewRunId: 'review-r2', round: 2,
        coverage: makeCoverage(cellId, false, 2), findingIds: []
      })
      push('triaged', { reviewedVersion: 'v2', findingIds: [] })
      push('final_checked', { reviewedVersion: 'v2', passed: true, proofRef: 'final-v2' })
      push('closed', { reviewedVersion: 'v2', outcome: 'accepted', reason: 'verified' })
    } else {
      push('triaged', { reviewedVersion: 'v1', findingIds: [] })
      push('final_checked', { reviewedVersion: 'v1', passed: true, proofRef: 'final-v1' })
      push('closed', { reviewedVersion: 'v1', outcome: 'accepted', reason: 'verified' })
    }
  } else if (variant === 'accepted-multi') {
    push('tests_completed', { version: 'v1', round: 1, proofRef: 'tests-r1' })
    push('review_submitted', {
      reviewedVersion: 'v1', reviewRunId: 'review-r1', round: 1,
      coverage: makeCoverage(cellId, true, 1), findingIds: ['F1', 'F2']
    })
    for (const findingId of ['F1', 'F2']) {
      push('finding_registered', {
        findingId, unitId: 'TU1', criterionId: cellId, round: 1,
        reviewedVersion: 'v1', severity: findingId === 'F1' ? 'P1' : 'P2',
        classification: 'first_seen', proofRef: `proof-${findingId.toLowerCase()}`,
        reviewRunId: 'review-r1'
      })
    }
    push('triaged', { reviewedVersion: 'v1', findingIds: ['F1', 'F2'] })
    push('fix_assigned', {
      findingId: 'F1', fixAttemptId: 'F1-F1', runId: 'run-fix-1',
      fixPass: 1, beforeVersion: 'v1'
    })
    push('fix_assigned', {
      findingId: 'F2', fixAttemptId: 'F2-F1', runId: 'run-fix-1',
      fixPass: 1, beforeVersion: 'v1'
    })
    push('fixes_completed', { beforeVersion: 'v1', version: 'v2', proofRef: 'proof-fix-1' })
    push('snapshot_sealed', { version: 'v2' })
    push('tests_completed', { version: 'v2', round: 2, proofRef: 'tests-r2' })
    push('review_submitted', {
      reviewedVersion: 'v2', reviewRunId: 'review-r2', round: 2,
      coverage: makeCoverage(cellId, true, 2), findingIds: ['F1']
    })
    push('finding_evaluated', {
      findingId: 'F1', unitId: 'TU1', criterionId: cellId, round: 2,
      reviewedVersion: 'v2', severity: 'P1', classification: 'unresolved',
      proofRef: 'proof-f1', fixPass: 1, fixAttemptId: 'F1-F1',
      sourceRunId: 'run-fix-1', reviewRunId: 'review-r2', beforeVersion: 'v1',
      decision: { reason: 'same_test_failed', fromLevel: baseLevel, toLevel: escalatedLevel }
    })
    push('route_changed', {
      unitId: 'TU1',
      findingId: 'F1',
      incidentId: 'F1-R2',
      decision: { reason: 'same_test_failed', fromLevel: baseLevel, toLevel: escalatedLevel },
      route: { ...escalatedRoute }
    })
    push('finding_evaluated', {
      findingId: 'F2', unitId: 'TU1', criterionId: cellId, round: 2,
      reviewedVersion: 'v2', severity: 'P2', classification: 'verified_fixed',
      proofRef: 'proof-f2', fixPass: 1, fixAttemptId: 'F2-F1',
      sourceRunId: 'run-fix-1', reviewRunId: 'review-r2', beforeVersion: 'v1',
      decision: { reason: 'verified', fromLevel: baseLevel, toLevel: baseLevel }
    })
    push('triaged', { reviewedVersion: 'v2', findingIds: ['F1'] })
    push('fix_assigned', {
      findingId: 'F1', fixAttemptId: 'F1-F2', runId: 'run-fix-2',
      fixPass: 2, beforeVersion: 'v2'
    })
    push('fixes_completed', { beforeVersion: 'v2', version: 'v3', proofRef: 'proof-fix-2' })
    push('snapshot_sealed', { version: 'v3' })
    push('tests_completed', { version: 'v3', round: 3, proofRef: 'tests-r3' })
    push('review_submitted', {
      reviewedVersion: 'v3', reviewRunId: 'review-r3', round: 3,
      coverage: makeCoverage(cellId, false, 3), findingIds: []
    })
    push('triaged', { reviewedVersion: 'v3', findingIds: [] })
    push('final_checked', { reviewedVersion: 'v3', passed: true, proofRef: 'final-v3' })
    push('closed', { reviewedVersion: 'v3', outcome: 'accepted', reason: 'verified' })
  } else if (variant === 'round-limit') {
    push('tests_completed', { version: 'v1', round: 1, proofRef: 'tests-r1' })
    push('review_submitted', {
      reviewedVersion: 'v1', reviewRunId: 'review-r1', round: 1,
      coverage: makeCoverage(cellId, true, 1), findingIds: ['F1']
    })
    push('finding_registered', {
      findingId: 'F1', unitId: 'TU1', criterionId: cellId, round: 1,
      reviewedVersion: 'v1', severity: 'P1', classification: 'first_seen',
      proofRef: 'proof-r1', reviewRunId: 'review-r1'
    })
    push('triaged', { reviewedVersion: 'v1', findingIds: ['F1'] })
    push('fix_assigned', {
      findingId: 'F1', fixAttemptId: 'F1-F1', runId: 'run-fix-1',
      fixPass: 1, beforeVersion: 'v1'
    })
    push('fixes_completed', { beforeVersion: 'v1', version: 'v2', proofRef: 'proof-fix-1' })
    push('snapshot_sealed', { version: 'v2' })
    push('tests_completed', { version: 'v2', round: 2, proofRef: 'tests-r2' })
    push('review_submitted', {
      reviewedVersion: 'v2', reviewRunId: 'review-r2', round: 2,
      coverage: makeCoverage(cellId, true, 2), findingIds: ['F1']
    })
    push('finding_evaluated', {
      findingId: 'F1', unitId: 'TU1', criterionId: cellId, round: 2,
      reviewedVersion: 'v2', severity: 'P1', classification: 'unresolved',
      proofRef: 'proof-r1', fixPass: 1, fixAttemptId: 'F1-F1',
      sourceRunId: 'run-fix-1', reviewRunId: 'review-r2', beforeVersion: 'v1',
      decision: { reason: 'round_limit', fromLevel: baseLevel, toLevel: baseLevel }
    })
    push('closed', { reviewedVersion: 'v2', outcome: 'incomplete', reason: 'round_limit' })
  } else if (variant === 'stall') {
    push('tests_completed', { version: 'v1', round: 1, proofRef: 'tests-r1' })
    push('review_submitted', {
      reviewedVersion: 'v1', reviewRunId: 'review-r1', round: 1,
      coverage: makeCoverage(cellId, true, 1), findingIds: ['F1']
    })
    push('finding_registered', {
      findingId: 'F1', unitId: 'TU1', criterionId: cellId, round: 1,
      reviewedVersion: 'v1', severity: 'P1', classification: 'first_seen',
      proofRef: 'proof-r1', reviewRunId: 'review-r1'
    })
    push('triaged', { reviewedVersion: 'v1', findingIds: ['F1'] })
    push('fix_assigned', {
      findingId: 'F1', fixAttemptId: 'F1-F1', runId: 'run-fix-1',
      fixPass: 1, beforeVersion: 'v1'
    })
    push('fixes_completed', { beforeVersion: 'v1', version: 'v2', proofRef: 'proof-fix-1' })
    push('snapshot_sealed', { version: 'v2' })
    push('tests_completed', { version: 'v2', round: 2, proofRef: 'tests-r2' })
    push('review_submitted', {
      reviewedVersion: 'v2', reviewRunId: 'review-r2', round: 2,
      coverage: makeCoverage(cellId, true, 2), findingIds: ['F1']
    })
    push('finding_evaluated', {
      findingId: 'F1', unitId: 'TU1', criterionId: cellId, round: 2,
      reviewedVersion: 'v2', severity: 'P1', classification: 'unresolved',
      proofRef: 'proof-r1', fixPass: 1, fixAttemptId: 'F1-F1',
      sourceRunId: 'run-fix-1', reviewRunId: 'review-r2', beforeVersion: 'v1',
      decision: { reason: 'unresolved_same_finding', fromLevel: baseLevel, toLevel: escalatedLevel }
    })
    push('route_changed', {
      unitId: 'TU1',
      findingId: 'F1',
      incidentId: 'F1-R2',
      decision: { reason: 'unresolved_same_finding', fromLevel: baseLevel, toLevel: escalatedLevel },
      route: { ...escalatedRoute }
    })
    push('triaged', { reviewedVersion: 'v2', findingIds: ['F1'] })
    push('fix_assigned', {
      findingId: 'F1', fixAttemptId: 'F1-F2', runId: 'run-fix-2',
      fixPass: 2, beforeVersion: 'v2'
    })
    push('fixes_completed', { beforeVersion: 'v2', version: 'v3', proofRef: 'proof-fix-2' })
    push('snapshot_sealed', { version: 'v3' })
    push('tests_completed', { version: 'v3', round: 3, proofRef: 'tests-r3' })
    push('review_submitted', {
      reviewedVersion: 'v3', reviewRunId: 'review-r3', round: 3,
      coverage: makeCoverage(cellId, true, 3), findingIds: ['F1']
    })
    push('finding_evaluated', {
      findingId: 'F1', unitId: 'TU1', criterionId: cellId, round: 3,
      reviewedVersion: 'v3', severity: 'P1', classification: 'unresolved',
      proofRef: 'proof-r1', fixPass: 2, fixAttemptId: 'F1-F2',
      sourceRunId: 'run-fix-2', reviewRunId: 'review-r3', beforeVersion: 'v2',
      decision: { reason: 'architectural_alternative', fromLevel: escalatedLevel, toLevel: escalatedLevel }
    })
    push('route_changed', {
      unitId: 'TU1',
      findingId: 'F1',
      incidentId: 'F1-R3',
      decision: { reason: 'architectural_alternative', fromLevel: escalatedLevel, toLevel: escalatedLevel },
      route: { ...alternativeRoute }
    })
    push('triaged', { reviewedVersion: 'v3', findingIds: ['F1'] })
    push('fix_assigned', {
      findingId: 'F1', fixAttemptId: 'F1-F3', runId: 'run-fix-3',
      fixPass: 3, beforeVersion: 'v3'
    })
    push('fixes_completed', { beforeVersion: 'v3', version: 'v4', proofRef: 'proof-fix-3' })
    push('snapshot_sealed', { version: 'v4' })
    push('tests_completed', { version: 'v4', round: 4, proofRef: 'tests-r4' })
    push('review_submitted', {
      reviewedVersion: 'v4', reviewRunId: 'review-r4', round: 4,
      coverage: makeCoverage(cellId, true, 4), findingIds: ['F1']
    })
    push('finding_evaluated', {
      findingId: 'F1', unitId: 'TU1', criterionId: cellId, round: 4,
      reviewedVersion: 'v4', severity: 'P1', classification: 'unresolved',
      proofRef: 'proof-r1', fixPass: 3, fixAttemptId: 'F1-F3',
      sourceRunId: 'run-fix-3', reviewRunId: 'review-r4', beforeVersion: 'v3',
      decision: { reason: 'stalled_stop', fromLevel: escalatedLevel, toLevel: escalatedLevel }
    })
    push('paused', { reason: 'persistent_stall' })
    push('closed', { reviewedVersion: 'v4', outcome: 'incomplete', reason: 'persistent_stall' })
  } else {
    if (index % 2 === 0) {
      push('tests_completed', { version: 'v1', round: 1, proofRef: 'tests-r1' })
      push('review_submitted', {
        reviewedVersion: 'v1', reviewRunId: 'review-r1', round: 1,
        coverage: makeCoverage(cellId, true, 1), findingIds: ['F1']
      })
      push('finding_registered', {
        findingId: 'F1', unitId: 'TU1', criterionId: cellId, round: 1,
        reviewedVersion: 'v1', severity: 'P1', classification: 'first_seen',
        proofRef: 'proof-r1', reviewRunId: 'review-r1'
      })
      push('paused', { reason: 'budget_exceeded' })
    } else {
      push('tests_completed', { version: 'v1', round: 1, proofRef: 'tests-r1' })
      push('paused', { reason: 'routes_exhausted' })
    }
  }

  const costRows = []
  const devCurrency = index % 2 === 0 ? 'EUR' : 'USD'
  const devTokens = 100 + Math.floor(random() * 12) * 10
  const devCostMinor = devTokens * (devCurrency === 'EUR' ? 2 : 3)
  const devRow = {
    eventId: `${campaignId}-cost-dev`,
    requestId: 'req-dev',
    campaignId,
    phase: 'development',
    kind: 'measured',
    currency: devCurrency,
    tokens: devTokens,
    costMinor: devCostMinor
  }
  costRows.push(devRow)
  if (index % 2 === 0) costRows.push({ ...devRow, eventId: `${campaignId}-cost-dev-copy` })

  const reviewCurrency = devCurrency === 'EUR' ? 'USD' : 'EUR'
  const reviewTokens = 60 + Math.floor(random() * 8) * 10
  costRows.push({
    eventId: `${campaignId}-cost-review`,
    requestId: 'req-review',
    campaignId,
    phase: 'review',
    kind: 'measured',
    currency: reviewCurrency,
    tokens: reviewTokens,
    costMinor: reviewTokens * (reviewCurrency === 'EUR' ? 2 : 3)
  })
  if (index % 3 === 0) {
    const estimateTokens = 40 + Math.floor(random() * 5) * 10
    costRows.push({
      eventId: `${campaignId}-cost-fix-est`,
      requestId: 'req-fix-est',
      campaignId,
      phase: 'fix',
      kind: 'estimated',
      currency: reviewCurrency,
      tokens: estimateTokens,
      costMinor: estimateTokens * 2
    })
  }
  if (index % 4 === 0) {
    costRows.push({
      eventId: `${campaignId}-cost-unknown`,
      requestId: 'req-unknown',
      campaignId,
      phase: 'review',
      kind: 'unknown',
      currency: null,
      tokens: null,
      costMinor: null
    })
  }
  if (index % 5 === 0) {
    costRows.push({
      eventId: `${campaignId}-cost-subscription`,
      requestId: 'req-subscription',
      campaignId,
      phase: 'development',
      kind: 'measured',
      currency: null,
      tokens: 50,
      costMinor: null,
      billing: 'subscription',
      tariffKnown: false
    })
  }

  const permuted = [...stages]
  for (let position = permuted.length - 1; position > 0; position -= 1) {
    const swapWith = Math.floor(random() * (position + 1))
    ;[permuted[position], permuted[swapWith]] = [permuted[swapWith], permuted[position]]
  }
  const duplicateCount = 1 + Math.floor(random() * Math.min(3, stages.length))
  for (let duplicate = 0; duplicate < duplicateCount; duplicate += 1) {
    const source = stages[Math.floor(random() * stages.length)]
    const insertAt = Math.floor(random() * (permuted.length + 1))
    permuted.splice(insertAt, 0, structuredClone(source))
  }

  const inspected = inspectCanonicalEvents(permuted)
  const costSummary = summarizeEconomicLedger(costRows)
  const alreadyOrdered = permuted.every((event, position) =>
    position === 0 || permuted[position - 1].campaignRev <= event.campaignRev
  )
  return {
    seed,
    index,
    campaignId,
    input: {
      campaignId,
      settings,
      availability: {
        provider,
        model,
        baseLevel,
        effort: baseEffort,
        route: { ...baseRoute },
        reviewerContext: settings.freshReviewerContext ? 'fresh' : 'reused',
        routesAvailable: variant !== 'paused' || index % 2 === 0,
        budgetAvailable: variant !== 'paused' || index % 2 !== 0
      },
      costRows,
      events: permuted
    },
    expected: {
      ...inspected,
      inputWasOutOfOrder: !alreadyOrdered,
      cost: costSummary
    }
  }
}

export function generateSequence(seed, index) {
  assert(Number.isSafeInteger(seed) && seed >= 0, 'seed must be a non-negative integer')
  assert(Number.isSafeInteger(index) && index >= 0, 'index must be a non-negative integer')
  const sequence = buildSequence(seed, index)
  assertSequenceProperties(sequence)
  return sequence
}

export function generateSeedSet(seed, count = 100) {
  assert(Number.isSafeInteger(count) && count >= 100, 'at least 100 sequences per seed are required')
  const sequences = Array.from({ length: count }, (_, index) => generateSequence(seed, index))
  const outcomes = {}
  let duplicateEvents = 0
  let outOfOrder = 0
  let unknownCosts = 0
  let routeChanges = 0
  const currencies = new Set()
  const efforts = new Set()
  for (const sequence of sequences) {
    outcomes[sequence.expected.outcome] = (outcomes[sequence.expected.outcome] ?? 0) + 1
    duplicateEvents += sequence.expected.duplicateEventsIgnored
    if (sequence.expected.inputWasOutOfOrder) outOfOrder += 1
    unknownCosts += sequence.expected.cost.missingCostRows
    routeChanges += sequence.expected.routeChanges.length
    efforts.add(sequence.input.availability.effort)
    for (const currency of Object.keys(sequence.expected.cost.byCurrency)) currencies.add(currency)
  }
  const summary = {
    seed,
    count,
    digest: digest(sequences),
    aggregates: {
      outcomes,
      duplicateEvents,
      outOfOrderSequences: outOfOrder,
      unknownCostRows: unknownCosts,
      currencies: [...currencies].sort(compareText),
      efforts: [...efforts].sort(compareText),
      routeChanges
    }
  }
  return { sequences, summary }
}

function inspectedFromExpectedShape(value) {
  const {
    inputWasOutOfOrder, cost, ...inspected
  } = value
  return inspected
}

function inspectCandidate(input) {
  try {
    return inspectCanonicalEvents(input.events)
  } catch {
    return null
  }
}

function findPropertyViolation(sequence) {
  const { input, expected } = sequence
  const inspected = inspectCanonicalEvents(input.events)
  if (!inspected.acceptedInvariantHolds) {
    return {
      property: 'accepted_invariant',
      message: `accepted invariant failed for ${sequence.campaignId}`,
      fails: candidate => {
        const result = inspectCandidate(candidate)
        return Boolean(result && result.outcome === 'accepted' && !result.acceptedInvariantHolds)
      }
    }
  }
  if (!inspected.promotions.every(promotion => promotion.toLevel <= 5)) {
    return {
      property: 'promotion_level_cap',
      message: `automatic promotion above L5 for ${sequence.campaignId}`,
      fails: candidate => Boolean(inspectCandidate(candidate)?.promotions
        .some(promotion => promotion.toLevel > 5))
    }
  }
  if (!inspected.promotions.every(promotion => promotion.round >= 2)) {
    return {
      property: 'promotion_round',
      message: `promotion in R1 without demonstrated difficulty for ${sequence.campaignId}`,
      fails: candidate => Boolean(inspectCandidate(candidate)?.promotions
        .some(promotion => promotion.round < 2))
    }
  }
  if (inspected.roundsCompleted > input.settings.maxRounds) {
    return {
      property: 'round_limit',
      message: `round limit exceeded for ${sequence.campaignId}`,
      fails: candidate => {
        const result = inspectCandidate(candidate)
        return Boolean(result && result.roundsCompleted > candidate.settings.maxRounds)
      }
    }
  }
  if (inspected.fixPassesUsed > input.settings.maxFixPasses) {
    return {
      property: 'fix_pass_limit',
      message: `fix pass limit exceeded for ${sequence.campaignId}`,
      fails: candidate => {
        const result = inspectCandidate(candidate)
        return Boolean(result && result.fixPassesUsed > candidate.settings.maxFixPasses)
      }
    }
  }
  if (!Object.values(inspected.interventionsByFinding)
    .every(count => count <= input.settings.maxFixAttemptsPerFinding)) {
    return {
      property: 'finding_attempt_limit',
      message: `finding attempt limit exceeded for ${sequence.campaignId}`,
      fails: candidate => {
        const result = inspectCandidate(candidate)
        return Boolean(result && Object.values(result.interventionsByFinding)
          .some(count => count > candidate.settings.maxFixAttemptsPerFinding))
      }
    }
  }
  const forward = canonicalizeEvents(input.events)
  const reversed = [...input.events].reverse()
  if (canonicalJson(canonicalizeEvents(reversed).events) !== canonicalJson(forward.events)) {
    return {
      property: 'order_invariance',
      message: `order invariance failed for ${sequence.campaignId}`,
      fails: candidate => {
        if (!inspectCandidate(candidate)) return false
        return canonicalJson(canonicalizeEvents([...candidate.events].reverse()).events) !==
          canonicalJson(canonicalizeEvents(candidate.events).events)
      }
    }
  }
  const expectedShape = inspectedFromExpectedShape(expected)
  if (canonicalJson(inspected) !== canonicalJson(expectedShape)) {
    const mismatchedKeys = Object.keys(expectedShape)
      .filter(key => canonicalJson(inspected[key]) !== canonicalJson(expectedShape[key]))
    return {
      property: 'oracle_mismatch',
      message: `inspected oracle mismatch for ${sequence.campaignId}`,
      fails: candidate => {
        const result = inspectCandidate(candidate)
        return Boolean(result && mismatchedKeys.some(key =>
          canonicalJson(result[key]) !== canonicalJson(expectedShape[key])))
      }
    }
  }
  return null
}

export function assertSequenceProperties(sequence) {
  const violation = findPropertyViolation(sequence)
  if (!violation) return
  const error = new Error(violation.message)
  Object.assign(error, {
    code: 'ORACLE_PROPERTY_VIOLATION',
    property: violation.property,
    seed: sequence.seed,
    index: sequence.index,
    input: structuredClone(sequence.input),
    fails: violation.fails
  })
  throw error
}

export function minimizeFailingCase(seed, index, input, fails) {
  assert(typeof fails === 'function', 'fails predicate required')
  assert(fails(input), 'input does not reproduce the failure')
  assert(isCausallyValidEventLog(input?.events), 'input is not a causally valid event log')
  const candidate = structuredClone(input)
  let changed = true
  while (changed) {
    changed = false
    for (let position = 0; position < candidate.events.length; position += 1) {
      const reduced = structuredClone(candidate)
      reduced.events.splice(position, 1)
      if (isCausallyValidEventLog(reduced.events) && fails(reduced)) {
        candidate.events = reduced.events
        changed = true
        break
      }
    }
  }
  return { seed, index, minimalCase: candidate }
}
