// Proiezione pura degli esiti del ciclo di review verso dimensioni distinte:
// assegnazioni native, difetti, revisioni e correzioni. Il feedback utente
// resta in un canale separato e non deriva mai da report o messaggi di servizio.
import { EVENT_TYPES } from './contracts.mjs'
import { providerOf } from '../learning.mjs'

export const ASSIGNMENT_OUTCOMES = Object.freeze([
  'verified', 'review_rejected', 'blocked', 'takeover', 'cancelled', 'unavailable',
])

const ASSIGNMENT_SET = new Set(ASSIGNMENT_OUTCOMES)
const REVIEW_EVENTS = new Set(EVENT_TYPES)
const SERVICE_SOURCES = new Set([
  'service', 'system', 'automatic_review', 'auto_review', 'reviewer', 'review',
  'tool', 'orchestrator', 'command',
])
const AUTOMATIC_REVIEW_SOURCES = new Set(['automatic_review', 'auto_review', 'reviewer', 'review'])
const SERVICE_PROMPTS = new Set([
  'delivery_complete', 'review_submitted', 'review_rejected', 'finding_registered',
  'snapshot_sealed', 'tests_completed', 'run_closed', 'worker_finished',
])
const CONFIRMED_CLASSES = new Set([
  'first_seen', 'late_missed', 'introduced', 'new_evidence', 'reopened',
  'unresolved', 'verified_fixed',
])
const DISMISSED_CLASSES = new Set(['invalid', 'out_of_scope'])
const UNKNOWN_CLASSES = new Set(['blocked', 'flaky', 'unknown'])

function fail(code, detail = code) {
  const error = new Error(detail)
  error.code = code
  throw error
}

function plain(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function token(value) {
  return typeof value === 'string'
    ? value.trim().toLowerCase().replace(/[\s-]+/g, '_') : ''
}

function stable(value) {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']'
  if (plain(value)) return '{' + Object.keys(value).sort()
    .map(key => JSON.stringify(key) + ':' + stable(value[key])).join(',') + '}'
  return JSON.stringify(value)
}

function sameIds(left, right) {
  return left.length === right.length && left.every(id => right.includes(id))
}

function eventOrder(left, right) {
  const campaign = String(left.event.campaignId ?? '').localeCompare(String(right.event.campaignId ?? ''))
  if (campaign) return campaign
  const revLeft = Number.isSafeInteger(left.event.campaignRev) ? left.event.campaignRev : Infinity
  const revRight = Number.isSafeInteger(right.event.campaignRev) ? right.event.campaignRev : Infinity
  if (revLeft !== revRight) return revLeft - revRight
  return left.key.localeCompare(right.key)
}

/**
 * Classifica un `run_closed` senza confonderlo con l'evento omonimo di un
 * report invalido. Solo `verified` e `review_rejected` attribuito producono un
 * esito di apprendimento; interruzioni e indisponibilità restano neutre.
 */
export function assignmentOutcome(event) {
  if (!event || event.type !== 'run_closed') return null
  if (typeof event.runId !== 'string' || !event.runId) fail('INVALID_OUTCOME', 'runId mancante')
  if (!ASSIGNMENT_SET.has(event.outcome)) fail('INVALID_OUTCOME', 'outcome non valido')
  const findingIds = event.findingIds ?? []
  if (!Array.isArray(findingIds) || findingIds.some(id => typeof id !== 'string' || !id)
      || new Set(findingIds).size !== findingIds.length)
    fail('INVALID_OUTCOME', 'findingIds non validi')
  if (event.outcome === 'review_rejected' && findingIds.length === 0)
    fail('ATTRIBUTION_REQUIRED', 'review_rejected richiede un difetto attribuito')
  const learningOutcome = event.outcome === 'verified' ? 'success'
    : event.outcome === 'review_rejected' ? 'failed' : null
  return {
    runId: event.runId,
    outcome: event.outcome,
    terminal: true,
    learningOutcome,
    neutral: learningOutcome === null,
    attributedFindingIds: event.outcome === 'review_rejected' ? [...findingIds] : [],
    eventId: event.eventId ?? null,
  }
}

function findingRecord(event) {
  const classification = event.classification
  if (typeof classification !== 'string') fail('INVALID_OUTCOME', 'classification mancante')
  const confirmed = CONFIRMED_CLASSES.has(classification)
  const dismissed = DISMISSED_CLASSES.has(classification)
  const unknown = UNKNOWN_CLASSES.has(classification)
  return {
    findingId: event.findingId,
    classification,
    unitId: event.unitId ?? null,
    criterionId: event.criterionId ?? null,
    round: event.round ?? null,
    severity: event.severity ?? null,
    proofRef: event.proofRef ?? null,
    ...(event.relatedId ? { relatedId: event.relatedId } : {}),
    ...(event.lateReason ? { lateReason: event.lateReason } : {}),
    confirmed,
    dismissed,
    duplicate: classification === 'duplicate',
    unknown,
    penalizesPreviousFinding: event.type === 'finding_registered' && classification === 'reopened',
    ...(event.type === 'finding_evaluated' ? {
      fixAttemptId: event.fixAttemptId,
      fixPass: event.fixPass ?? null,
      sourceRunId: event.sourceRunId ?? null,
      reviewRunId: event.reviewRunId ?? null,
      beforeVersion: event.beforeVersion ?? null,
      reviewedVersion: event.reviewedVersion ?? null,
      verified: classification === 'verified_fixed',
    } : {}),
  }
}

/**
 * Proietta un log (anche permutato o con duplicati identici) senza dipendere
 * dall'ordine di arrivo. Eventi con la stessa chiave e payload diverso sono un
 * conflitto esplicito. Un `review_rejected` chiude una sola assegnazione e
 * attribuisce l'eventuale penalità ai soli findingIds dichiarati.
 */
export function projectReviewOutcomes(events) {
  if (!Array.isArray(events)) fail('INVALID_EVENTS', 'events deve essere una lista')
  const unique = new Map()
  let replayed = 0
  events.forEach((event, index) => {
    if (!plain(event)) fail('INVALID_EVENT', 'evento non valido')
    const key = typeof event.eventId === 'string' && event.eventId ? event.eventId
      : typeof event.campaignId === 'string' && Number.isSafeInteger(event.campaignRev)
        ? event.campaignId + '-E' + event.campaignRev
        : typeof event.commandId === 'string' && event.commandId
          ? 'cmd:' + event.commandId : 'index:' + index
    const fingerprint = stable(event)
    const previous = unique.get(key)
    if (previous) {
      if (previous.fingerprint !== fingerprint) fail('OUTCOME_CONFLICT', 'Evento duplicato con payload diverso: ' + key)
      replayed++
      return
    }
    unique.set(key, { key, event: structuredClone(event), fingerprint })
  })

  const ordered = [...unique.values()].sort(eventOrder)
  const assignments = new Map()
  const runAttribution = new Map()
  const registrations = []
  const evaluations = []
  const evaluationsByKey = new Map()
  const fixAssignments = new Map()
  const acceptedReviews = new Map()
  const rejectedReviews = new Map()
  const reviewLinks = new Map()

  for (const { event } of ordered) {
    switch (event.type) {
      case 'run_linked':
        if (event.phase === 'review' && typeof event.runId === 'string' && !reviewLinks.has(event.runId)) {
          reviewLinks.set(event.runId, {
            runId: event.runId,
            provider: event.route ? (event.route.provider ?? providerOf(event.route)) : undefined,
            model: event.route?.model,
            effort: event.route?.effort,
            workerThread: event.workerThread ?? null,
          })
        }
        break
      case 'run_closed': {
        const outcome = assignmentOutcome(event)
        const previous = assignments.get(outcome.runId)
        if (previous) {
          if (previous.outcome !== outcome.outcome
              || !sameIds(previous.attributedFindingIds, outcome.attributedFindingIds))
            fail('RUN_OUTCOME_CONFLICT', 'Esiti discordanti per il run ' + outcome.runId)
        } else {
          assignments.set(outcome.runId, outcome)
          if (outcome.outcome === 'review_rejected')
            runAttribution.set(outcome.runId, new Set(outcome.attributedFindingIds))
        }
        break
      }
      case 'finding_registered':
        registrations.push(findingRecord(event))
        break
      case 'finding_evaluated': {
        const key = [event.findingId, event.fixAttemptId, event.reviewedVersion].join('\0')
        const record = findingRecord(event)
        const previous = evaluationsByKey.get(key)
        if (previous) {
          if (previous.classification !== record.classification
              || previous.reviewedVersion !== record.reviewedVersion
              || previous.fixAttemptId !== record.fixAttemptId)
            fail('FINDING_OUTCOME_CONFLICT', 'Valutazioni discordanti per ' + event.findingId)
        } else {
          evaluationsByKey.set(key, record)
          evaluations.push(record)
        }
        break
      }
      case 'fix_assigned': {
        if (typeof event.fixAttemptId !== 'string' || !event.fixAttemptId) break
        const previous = fixAssignments.get(event.fixAttemptId)
        if (previous) {
          if (previous.findingId !== event.findingId || previous.runId !== event.runId)
            fail('CORRECTION_CONFLICT', 'Assegnazione duplicata per ' + event.fixAttemptId)
        } else fixAssignments.set(event.fixAttemptId, {
          fixAttemptId: event.fixAttemptId,
          findingId: event.findingId,
          runId: event.runId,
          fixPass: event.fixPass ?? null,
          beforeVersion: event.beforeVersion ?? null,
        })
        break
      }
      case 'review_submitted': {
        const key = event.reviewRunId ?? event.eventId ?? 'review:' + acceptedReviews.size
        acceptedReviews.set(key, {
          reviewRunId: event.reviewRunId ?? null,
          round: event.round ?? null,
          reviewedVersion: event.reviewedVersion ?? null,
          findingIds: [...(event.findingIds ?? [])],
          coverage: [...(event.coverage ?? [])],
          accepted: true,
          eventId: event.eventId ?? null,
        })
        break
      }
      case 'review_rejected': {
        // Qui è il report invalido della fase reviewing, non run_closed.
        const key = event.reviewRunId ?? event.eventId ?? 'rejected:' + rejectedReviews.size
        rejectedReviews.set(key, {
          reviewRunId: event.reviewRunId ?? null,
          round: event.round ?? null,
          reviewedVersion: event.reviewedVersion ?? null,
          reason: event.reason ?? 'invalid_report',
          accepted: false,
          eventId: event.eventId ?? null,
        })
        break
      }
    }
  }

  const findingOutcomes = evaluations
    .slice()
    .sort((a, b) => String(a.findingId).localeCompare(String(b.findingId))
      || String(a.fixAttemptId).localeCompare(String(b.fixAttemptId))
      || String(a.reviewedVersion).localeCompare(String(b.reviewedVersion)))
    .map(record => {
      let attribution = 'not_applicable'
      let penalizes = false
      if (record.classification === 'unresolved') {
        const attributed = runAttribution.get(record.sourceRunId)
        if (!attributed) attribution = 'unattributed'
        else if (attributed.has(record.findingId)) {
          attribution = 'attributed'
          penalizes = true
        } else attribution = 'not_attributed'
      }
      return {
        findingId: record.findingId,
        fixAttemptId: record.fixAttemptId,
        fixPass: record.fixPass,
        sourceRunId: record.sourceRunId,
        reviewRunId: record.reviewRunId,
        beforeVersion: record.beforeVersion,
        reviewedVersion: record.reviewedVersion,
        round: record.round,
        severity: record.severity,
        classification: record.classification,
        outcome: record.classification === 'verified_fixed' ? 'verified' : record.classification,
        attributed: penalizes,
        attribution,
        penalizesPreviousAssignment: penalizes,
      }
    })

  const outcomeByAttempt = new Map(findingOutcomes.map(item => [item.fixAttemptId, item]))
  const corrections = new Map()
  for (const assigned of fixAssignments.values()) {
    const evaluated = outcomeByAttempt.get(assigned.fixAttemptId)
    corrections.set(assigned.fixAttemptId, {
      ...assigned,
      status: evaluated ? 'evaluated' : 'assigned',
      ...(evaluated ? {
        classification: evaluated.classification,
        outcome: evaluated.outcome,
        attributed: evaluated.attributed,
        attribution: evaluated.attribution,
        penalizesPreviousAssignment: evaluated.penalizesPreviousAssignment,
        reviewedVersion: evaluated.reviewedVersion,
        reviewRunId: evaluated.reviewRunId,
      } : {}),
    })
  }
  for (const evaluated of findingOutcomes) {
    if (corrections.has(evaluated.fixAttemptId)) continue
    corrections.set(evaluated.fixAttemptId, {
      fixAttemptId: evaluated.fixAttemptId,
      findingId: evaluated.findingId,
      runId: evaluated.sourceRunId,
      fixPass: evaluated.fixPass,
      beforeVersion: evaluated.beforeVersion,
      status: 'evaluated',
      classification: evaluated.classification,
      outcome: evaluated.outcome,
      attributed: evaluated.attributed,
      attribution: evaluated.attribution,
      penalizesPreviousAssignment: evaluated.penalizesPreviousAssignment,
      reviewedVersion: evaluated.reviewedVersion,
      reviewRunId: evaluated.reviewRunId,
    })
  }

  const confirmedIds = new Set()
  const dismissedIds = new Set()
  const duplicateIds = new Set()
  const unknownIds = new Set()
  const register = record => {
    if (record.duplicate) duplicateIds.add(record.findingId)
    else if (record.dismissed) dismissedIds.add(record.findingId)
    else if (record.confirmed) confirmedIds.add(record.findingId)
    else if (record.unknown) unknownIds.add(record.findingId)
  }
  for (const record of registrations) register(record)
  for (const record of evaluations) register(record)
  for (const id of dismissedIds) if (confirmedIds.has(id)) dismissedIds.delete(id)
  for (const id of unknownIds) if (confirmedIds.has(id) || dismissedIds.has(id)) unknownIds.delete(id)
  for (const id of duplicateIds)
    if (confirmedIds.has(id) || dismissedIds.has(id) || unknownIds.has(id)) duplicateIds.delete(id)

  const precisionDenominator = confirmedIds.size + dismissedIds.size
  const lateMissed = registrations.filter(item => item.classification === 'late_missed')
  const lateRounds = new Set()
  const coverageGapIds = new Set()
  for (const item of lateMissed) {
    const round = Number.isSafeInteger(item.round) ? item.round : null
    if (item.severity === 'P0' || item.severity === 'P1'
        || (round !== null && lateRounds.has(round - 1))) coverageGapIds.add(item.findingId)
    if (round !== null) lateRounds.add(round)
  }
  const reviewer = {
    reportsAccepted: acceptedReviews.size,
    reportsRejected: rejectedReviews.size,
    confirmed: confirmedIds.size,
    dismissed: dismissedIds.size,
    duplicates: duplicateIds.size,
    undetermined: unknownIds.size,
    precision: precisionDenominator ? confirmedIds.size / precisionDenominator : null,
    lateMissed: lateMissed.length,
    coverageGaps: coverageGapIds.size,
    newEvidence: new Set(registrations.filter(item => item.classification === 'new_evidence')
      .map(item => item.findingId)).size,
    introduced: new Set(registrations.filter(item => item.classification === 'introduced')
      .map(item => item.findingId)).size,
    technicalVerificationValid: acceptedReviews.size > 0,
  }
  const reviews = [
    ...[...acceptedReviews.values()].map(review => {
      const link = reviewLinks.get(review.reviewRunId)
      return {
        ...review,
        provider: link?.provider ?? null,
        model: link?.model ?? null,
        effort: link?.effort ?? null,
      }
    }),
    ...[...rejectedReviews.values()].map(review => ({
      ...review,
      provider: null,
      model: null,
      effort: null,
    })),
  ].sort((a, b) => String(a.reviewRunId ?? a.eventId ?? '').localeCompare(String(b.reviewRunId ?? b.eventId ?? ''))
    || String(a.eventId ?? '').localeCompare(String(b.eventId ?? '')))

  return {
    schemaVersion: 1,
    eventsSeen: ordered.length,
    replayed,
    assignments: [...assignments.values()].sort((a, b) => a.runId.localeCompare(b.runId)),
    findingOutcomes,
    findings: registrations
      .slice()
      .sort((a, b) => String(a.findingId).localeCompare(String(b.findingId)))
      .map(item => ({ ...item })),
    corrections: [...corrections.values()].sort((a, b) => a.fixAttemptId.localeCompare(b.fixAttemptId)),
    reviews,
    reviewer,
    // I log automatici non alimentano mai questo canale.
    feedback: [],
  }
}

function isServiceValue(value, seen, depth = 0) {
  if (!plain(value) || depth > 2 || seen.has(value)) return false
  seen.add(value)
  if (value.reviewLoop === true || value.campaignId || value.reviewRunId
      || value.reviewedVersion || value.coverage || value.agent_id) return true
  const source = token(value.source)
  if (SERVICE_SOURCES.has(source)) return true
  if (typeof value.type === 'string' && REVIEW_EVENTS.has(value.type)) return true
  if (value.reviewerVerification && source === 'automatic_review') return true
  if (typeof value.prompt === 'string') {
    const prompt = value.prompt.trim()
    if (SERVICE_PROMPTS.has(prompt)) return true
    if (prompt.startsWith('{') || prompt.startsWith('[')) {
      try {
        const parsed = JSON.parse(prompt)
        if (Array.isArray(parsed)) {
          if (parsed.some(item => isServiceValue(item, seen, depth + 1))) return true
        } else if (isServiceValue(parsed, seen, depth + 1)) return true
      } catch {}
    }
  }
  for (const key of ['payload', 'report', 'event'])
    if (isServiceValue(value[key], seen, depth + 1)) return true
  return false
}

/** Riconosce messaggi di servizio, report automatici ed eventi di review. */
export function isServiceMessage(input) {
  return isServiceValue(input, new WeakSet())
}

/**
 * Un voto appartiene all'utente solo se la sorgente è utente/diretta e non è
 * stato revocato il consenso. I report automatici restano verifiche tecniche.
 */
export function isFeedbackEligible(signal, options = {}) {
  if (!plain(signal)) return false
  if (options.optOut === true || options.consent === false || signal.optOut === true || signal.consent === false)
    return false
  if (options.implicit === false && signal.explicit !== true
      && !['direct', 'explicit', 'direct_feedback'].includes(token(signal.source)))
    return false
  if (options.finalDeliveryVerified === false && signal.finalDeliveryOnly === true) return false
  const source = token(signal.source)
  if (SERVICE_SOURCES.has(source) || isServiceMessage(signal)) return false
  const explicit = signal.explicit === true || ['direct', 'explicit', 'direct_feedback'].includes(source)
  const user = explicit || ['user', 'feedback', 'implicit'].includes(source)
  return user
}

/**
 * Sintesi deterministica dei segnali di feedback, separata dai report di
 * review. Gli ID ripetuti identici non contano due volte.
 */
export function classifyFeedbackSignals(signals, options = {}) {
  if (!Array.isArray(signals)) fail('INVALID_SIGNALS', 'signals deve essere una lista')
  const unique = new Map()
  for (const signal of signals) {
    if (!plain(signal)) fail('INVALID_SIGNAL', 'segnale non valido')
    const key = typeof signal.id === 'string' && signal.id ? signal.id : 'stable:' + stable(signal)
    const fingerprint = stable(signal)
    const previous = unique.get(key)
    if (previous) {
      if (previous.fingerprint !== fingerprint) fail('FEEDBACK_CONFLICT', 'Segnali discordanti per ' + key)
      continue
    }
    unique.set(key, { signal, fingerprint })
  }

  const accepted = []
  const optOutIgnored = []
  const ignoredAutomaticReports = []
  const ignoredServiceMessages = []
  let validReviewerVerification = false
  for (const { signal } of unique.values()) {
    const source = token(signal.source)
    const id = typeof signal.id === 'string' ? signal.id : null
    if (AUTOMATIC_REVIEW_SOURCES.has(source)) {
      if (id) ignoredAutomaticReports.push(id)
      if (['valid', 'verified', 'passed'].includes(token(signal.reviewerVerification)))
        validReviewerVerification = true
      continue
    }
    if (SERVICE_SOURCES.has(source) || isServiceMessage(signal)) {
      if (id) ignoredServiceMessages.push(id)
      continue
    }
    if (isFeedbackEligible(signal, options)) {
      if (id) accepted.push(id)
      else accepted.push('signal:' + accepted.length)
    } else if (id) optOutIgnored.push(id)
  }
  return {
    userVotesRecorded: accepted.length,
    acceptedUserSignalIds: accepted,
    optOutIgnoredIds: optOutIgnored,
    votesFromAutomaticReports: 0,
    votesFromServiceMessages: 0,
    reviewerTechnicalVerificationStillValid: validReviewerVerification,
    defectsFoundIsNotUserDisapproval: true,
    ignoredAutomaticReportIds: ignoredAutomaticReports,
    ignoredServiceMessageIds: ignoredServiceMessages,
  }
}
