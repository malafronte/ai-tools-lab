/**
 * SD-10 · Proiezione canonica Smart Delegation.
 *
 * Modulo puro: nessun accesso a file system, database, rete o orologio.
 * Riceve righe `AnalyticsRow` validate (da `readSmartAnalyticsRows(db, filters)`
 * oppure da fixture sintetiche) e restituisce una `AnalyticsProjection`.
 *
 * Regole di contabilita':
 * - `summary.observedOpenAiTokens` e `summary.externalTokens` sommano tutti i
 *   consumi noti delle righe; le righe senza dato non vengono stimate.
 * - la riduzione usa solo le righe `comparable` (riferimento esplicito e
 *   consumo OpenAI osservato). Percentuale = 100 * (ΣB - ΣA) / ΣB, null se
 *   il denominatore e' nullo. Segno negativo e zero reale sono conservati.
 * - `summary.excluded.*` classifica ogni gruppo di richiesta una volta sola:
 *   le richieste concluse e verificate si dividono in confrontabili, senza
 *   riferimento o con attribuzione incompleta; le altre in esito non
 *   equivalente, stato attivo o bloccate. `uniqueRequests` = somma di queste
 *   classi; `eligibleConcludedRequests` = confrontabili + esclusioni fra le
 *   verificate.
 * - `exclusions` riporta una voce per ogni decisione non confrontabile.
 * - i costi sono aggregati per valuta senza conversioni. Il costo della
 *   strategia e il delta economico usano il campione confrontabile; i totali
 *   osservati restano visibili anche per valute o righe escluse dal campione.
 *   Se un prezzo manca il relativo aggregato e' null e `complete` e' false.
 */

import {
  SMART_ANALYTICS_METHODS,
  SMART_SCHEMA_VERSION,
  validateAnalyticsProjection,
  validateAnalyticsRow,
} from '../../smart/contracts.mjs'

const COST_PRECISION = 1e12
const smartDecisionStorageKey = (projectKey, decisionId) => `${projectKey}:${decisionId}`
const analyticsDecisionIdentity = row =>
  smartDecisionStorageKey(row?.projectKey ?? row?.projectRef ?? '', row?.decisionId ?? '')
const analyticsRequestIdentity = row =>
  smartDecisionStorageKey(row?.projectKey ?? row?.projectRef ?? '', row?.requestGroupId ?? '')

// Motivi che indicano un esito non equivalente alla prova, non un problema di
// attribuzione o un riferimento assente.
const NON_EQUIVALENT_REASONS = new Set([
  'verification_failed',
  'policy_refusal',
  'cancelled',
  'unavailable',
  'human_intervention',
  'report_too_long',
  'already_handled',
  'identity_mismatch',
  'policy_denied',
  'action_forbidden',
  'risk_exceeds_limit',
  'supervisor_not_allowed',
  'consent_missing',
  'sensitive_data_not_trusted',
  'no_safe_route',
  'unknown_identity',
  'worker_budget_exhausted',
  'dispatch_wave_exhausted',
  'concurrency_exhausted',
  'budget_unverifiable',
  'independent_review_required',
  'review_route_missing',
  'delegation_forbidden_conflict',
  'late_reconciliation',
])

function codedError(code, message) {
  return Object.assign(new Error(message), { code })
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value)
}

function roundCost(value) {
  if (!isFiniteNumber(value)) return null
  return Math.round(value * COST_PRECISION) / COST_PRECISION
}

/**
 * Risolve i costi opzionali forniti dal chiamante per una decisione.
 * Sono accettati: funzione, Map, oggetto con `costFor(row)`, oppure mappe
 * `byDecision`/`costsByDecision`/`decisions`/`rows` indicizzate per chiave
 * composita `projectKey:decisionId` (o `projectRef:decisionId`) con fallback
 * retrocompatibile su `decisionId`.
 * I costi forniti completano i campi mancanti; quelli gia' presenti nella riga
 * restano autorevoli.
 */
function suppliedCostsFor(row, costContext) {
  if (!costContext) return null
  if (typeof costContext === 'function') return costContext(row)
  if (typeof costContext.costFor === 'function') return costContext.costFor(row)
  const keys = []
  if (row.projectKey) keys.push(smartDecisionStorageKey(row.projectKey, row.decisionId))
  if (row.projectRef) keys.push(smartDecisionStorageKey(row.projectRef, row.decisionId))
  keys.push(row.decisionId)
  if (costContext instanceof Map) {
    for (const key of keys) {
      if (costContext.has(key)) return costContext.get(key)
    }
    return null
  }
  for (const key of ['byDecision', 'costsByDecision', 'decisions', 'rows']) {
    const table = costContext[key]
    if (table instanceof Map) {
      for (const candidate of keys) {
        if (table.has(candidate)) return table.get(candidate)
      }
    }
    if (isPlainObject(table)) {
      for (const candidate of keys) {
        if (Object.hasOwn(table, candidate)) return table[candidate]
      }
    }
  }
  return null
}

function mergeRowCosts(row, supplied) {
  if (supplied === null || supplied === undefined) return row.costsByCurrency
  if (!isPlainObject(supplied)) {
    throw codedError('INVALID_FIELD', 'costContext deve restituire una mappa per valuta')
  }
  const base = row.costsByCurrency || {}
  const codes = new Set([...Object.keys(base), ...Object.keys(supplied)])
  const merged = {}
  for (const code of [...codes].sort()) {
    const own = base[code]
    const extra = supplied[code]
    if (own === undefined) {
      merged[code] = extra
      continue
    }
    if (!isPlainObject(extra)) {
      merged[code] = own
      continue
    }
    const pick = field => {
      if (isFiniteNumber(own[field])) return own[field]
      if (isFiniteNumber(extra[field])) return extra[field]
      return own[field] ?? extra[field] ?? null
    }
    const observedOpenAi = pick('observedOpenAi')
    const external = pick('external')
    const referenceOpenAi = pick('referenceOpenAi')
    merged[code] = {
      observedOpenAi,
      external,
      referenceOpenAi,
      complete: observedOpenAi !== null && external !== null && referenceOpenAi !== null,
    }
  }
  return merged
}

function normalizeRow(rawRow, costContext) {
  if (!isPlainObject(rawRow)) {
    throw codedError('INVALID_FIELD', 'Riga Smart non valida')
  }
  // Validazione stretta della riga di ingresso (allowlist dei campi).
  validateAnalyticsRow(rawRow)
  const costs = mergeRowCosts(rawRow, suppliedCostsFor(rawRow, costContext))
  const comparable = rawRow.comparable === true
  const row = {
    decisionId: rawRow.decisionId,
    requestGroupId: rawRow.requestGroupId,
    projectRef: rawRow.projectRef,
    conversationRef: rawRow.conversationRef,
    action: rawRow.action,
    reasons: [...rawRow.reasons],
    category: rawRow.category,
    role: rawRow.role,
    complexity: rawRow.complexity,
    risk: rawRow.risk,
    uncertainty: rawRow.uncertainty,
    level: rawRow.level,
    route: rawRow.route ? { ...rawRow.route } : null,
    setupVersion: rawRow.setupVersion,
    verification: rawRow.verification,
    coverage: rawRow.coverage,
    observedOpenAiTokens: rawRow.observedOpenAiTokens,
    referenceOpenAiTokens: rawRow.referenceOpenAiTokens,
    externalTokens: rawRow.externalTokens,
    // Identita' matematica canonica: delta = B - A solo per righe confrontabili.
    deltaTokens: comparable
      ? rawRow.referenceOpenAiTokens - rawRow.observedOpenAiTokens
      : null,
    comparable,
    excludedReason: rawRow.excludedReason,
    costsByCurrency: costs,
  }
  if (Object.hasOwn(rawRow, 'projectKey')) row.projectKey = rawRow.projectKey
  return validateAnalyticsRow(row)
}

function normalizeRows(rows, costContext) {
  if (!Array.isArray(rows)) {
    throw codedError('INVALID_FIELD', 'rows deve essere un array')
  }
  const seen = new Set()
  const normalized = []
  for (const rawRow of rows) {
    const row = normalizeRow(rawRow, costContext)
    const identity = analyticsDecisionIdentity(row)
    if (seen.has(identity)) {
      throw codedError('DUPLICATE_ID', `Decisione duplicata: ${row.decisionId}`)
    }
    seen.add(identity)
    normalized.push(row)
  }
  return normalized
}

function filterMatches(actual, expected) {
  if (expected === null || expected === undefined || expected === '') return true
  if (expected === '__unattributed__') return actual === null
  return actual === expected
}

/**
 * Applica i filtri esprimibili su AnalyticsRow. I filtri di periodo e le
 * identita' persistenti (projectId, projectKey, threadId, runId, days, from,
 * to, scope, ...) vanno applicati prima con `readSmartAnalyticsRows(db, filters)`
 * e qui vengono ignorati senza alterare le righe ricevute.
 */
function applyFilters(rows, filters) {
  if (filters === null || filters === undefined) return rows
  if (!isPlainObject(filters)) {
    throw codedError('INVALID_FIELD', 'filters deve essere un oggetto')
  }
  // Nelle righe normalizzate `projectRef` è l'identità pseudonima già
  // risolta dal lettore. Accettare anche `project`, come fa la superficie
  // HTTP/CLI, evita che il filtro venga ignorato in silenzio.
  const projectRef = filters.projectRef ?? filters.project ?? null
  const conversationRef = filters.conversationRef ?? filters.chat ?? null
  const setupVersion = filters.setupVersion ?? filters.setup ?? null
  const provider = filters.provider ?? null
  const model = filters.model ?? null
  const effort = filters.effort ?? null
  const comparable = typeof filters.comparable === 'boolean' ? filters.comparable : null
  return rows.filter(row =>
    filterMatches(row.projectRef, projectRef)
    && filterMatches(row.conversationRef, conversationRef)
    && filterMatches(row.setupVersion, setupVersion)
    && filterMatches(row.category, filters.category ?? null)
    && filterMatches(row.role, filters.role ?? null)
    && filterMatches(row.action, filters.action ?? null)
    && filterMatches(row.decisionId, filters.decisionId ?? null)
    && filterMatches(row.requestGroupId, filters.requestGroupId ?? null)
    && filterMatches(row.verification, filters.verification ?? null)
    && filterMatches(row.coverage, filters.coverage ?? null)
    && filterMatches(row.excludedReason, filters.excludedReason ?? null)
    && filterMatches(row.route?.provider ?? null, provider)
    && filterMatches(row.route?.model ?? null, model)
    && filterMatches(row.route?.effort ?? null, effort)
    && (comparable === null || row.comparable === comparable)
  )
}

function isIncompleteAttribution(row) {
  return row.observedOpenAiTokens === null || row.coverage === 'none'
}

/**
 * Una decisione ancora attiva non ha ancora un esito terminale: nessun token
 * esterno registrato, nessun consumo OpenAI attribuito e copertura non ancora
 * completa. Le righe lette da database con evento `finished` valorizzano
 * `externalTokens` (anche a 0), quindi non ricadono in questo stato.
 */
function isActiveLike(row) {
  if (row.action !== 'delegate' && row.action !== 'split') return false
  if (row.verification !== 'not_verified') return false
  if (row.coverage === 'complete') return false
  if (row.observedOpenAiTokens !== null) return false
  if (row.externalTokens !== null) return false
  if (row.referenceOpenAiTokens !== null) return false
  if (row.excludedReason && NON_EQUIVALENT_REASONS.has(row.excludedReason)) return false
  return true
}

function rowExclusionBucket(row) {
  if (row.comparable) return null
  if (row.action === 'blocked') return 'blocked'
  if (row.action === 'direct') return 'nonEquivalent'
  if (row.excludedReason && NON_EQUIVALENT_REASONS.has(row.excludedReason)) return 'nonEquivalent'
  if (row.verification === 'failed') return 'nonEquivalent'
  if (row.verification === 'verified') {
    if (isIncompleteAttribution(row)) return 'incompleteAttribution'
    return 'noReference'
  }
  if (isActiveLike(row)) return 'active'
  return 'nonEquivalent'
}

function exclusionReason(row, bucket) {
  if (row.excludedReason && row.excludedReason !== 'no_comparison') return row.excludedReason
  if (bucket === 'nonEquivalent' && row.verification === 'failed') return 'verification_failed'
  return row.excludedReason || 'no_comparison'
}

function summarizeRows(rows) {
  const decisions = rows.length
  const groups = new Map()
  for (const row of rows) {
    const requestIdentity = analyticsRequestIdentity(row)
    if (!groups.has(requestIdentity)) groups.set(requestIdentity, [])
    groups.get(requestIdentity).push(row)
  }
  let units = 0
  for (const row of rows) {
    // Una riga rappresenta una decisione: delegate/split valgono un'unita'
    // di esecuzione, direct e blocked restano senza tentativo artificiale.
    if (row.action === 'delegate' || row.action === 'split') units++
  }

  let comparableRequests = 0
  let eligibleConcludedRequests = 0
  let blockedRequests = 0
  const excluded = {
    nonEquivalent: 0,
    incompleteAttribution: 0,
    noReference: 0,
    active: 0,
  }

  for (const groupRows of groups.values()) {
    const nonBlocked = groupRows.filter(row => row.action !== 'blocked')
    const hasComparable = groupRows.some(row => row.comparable)
    const verified = nonBlocked.filter(row => row.verification === 'verified')

    if (hasComparable) {
      // Una richiesta con almeno una decisione confrontabile entra nel
      // campione una sola volta, anche se contiene piu' decisioni.
      comparableRequests++
      eligibleConcludedRequests++
      continue
    }
    if (verified.length > 0) {
      eligibleConcludedRequests++
      if (verified.some(row => isIncompleteAttribution(row))) {
        excluded.incompleteAttribution++
      } else {
        excluded.noReference++
      }
      continue
    }
    if (nonBlocked.length === 0) {
      blockedRequests++
      continue
    }
    if (nonBlocked.some(row => isActiveLike(row))) {
      excluded.active++
    } else {
      excluded.nonEquivalent++
    }
  }

  let observedOpenAiTokens = 0
  let externalTokens = 0
  let comparableReferenceOpenAiTokens = 0
  let comparableObservedOpenAiTokens = 0
  let comparableCount = 0
  for (const row of rows) {
    if (row.observedOpenAiTokens !== null) observedOpenAiTokens += row.observedOpenAiTokens
    if (row.externalTokens !== null) externalTokens += row.externalTokens
    if (row.comparable) {
      comparableCount++
      comparableReferenceOpenAiTokens += row.referenceOpenAiTokens
      comparableObservedOpenAiTokens += row.observedOpenAiTokens
    }
  }

  let deltaTokens = null
  let reductionPct = null
  if (comparableCount > 0) {
    deltaTokens = comparableReferenceOpenAiTokens - comparableObservedOpenAiTokens
    reductionPct = comparableReferenceOpenAiTokens === 0
      ? null
      : 100 * deltaTokens / comparableReferenceOpenAiTokens
  }

  return {
    uniqueRequests: groups.size,
    decisions,
    units,
    comparableRequests,
    eligibleConcludedRequests,
    blockedRequests,
    excluded,
    observedOpenAiTokens,
    externalTokens,
    comparableReferenceOpenAiTokens: comparableCount > 0
      ? comparableReferenceOpenAiTokens
      : null,
    comparableObservedOpenAiTokens: comparableCount > 0
      ? comparableObservedOpenAiTokens
      : null,
    deltaTokens,
    reductionPct,
    coverage: eligibleConcludedRequests === 0
      ? null
      : comparableRequests / eligibleConcludedRequests,
  }
}

function costComponent(row, currency, field, tokens) {
  const entry = row.costsByCurrency?.[currency]
  if (entry !== undefined) {
    // Una voce esplicita per la valuta e' autorevole: null significa N/D.
    return isFiniteNumber(entry[field]) ? entry[field] : null
  }
  // La riga non usa questa valuta: contribuisce 0 solo se non ha token noti
  // di quel tipo, altrimenti il prezzo manca.
  if (tokens === null || tokens === undefined || tokens === 0) return 0
  return null
}

function summarizeCosts(rows, comparableRows) {
  const codes = new Set()
  for (const row of rows) {
    for (const code of Object.keys(row.costsByCurrency || {})) codes.add(code)
  }
  const out = {}
  for (const code of [...codes].sort()) {
    let observedSum = 0
    let observedKnown = true
    let externalSum = 0
    let externalKnown = true
    for (const row of rows) {
      const observed = costComponent(row, code, 'observedOpenAi', row.observedOpenAiTokens)
      if (observed === null) observedKnown = false
      else observedSum += observed
      const external = costComponent(row, code, 'external', row.externalTokens)
      if (external === null) externalKnown = false
      else externalSum += external
    }

    let referenceSum = 0
    let referenceKnown = comparableRows.length > 0
    let strategySum = 0
    let strategyKnown = comparableRows.length > 0
    for (const row of comparableRows) {
      const reference = costComponent(row, code, 'referenceOpenAi', row.referenceOpenAiTokens)
      if (reference === null) referenceKnown = false
      else referenceSum += reference
      const observed = costComponent(row, code, 'observedOpenAi', row.observedOpenAiTokens)
      const external = costComponent(row, code, 'external', row.externalTokens)
      if (observed === null || external === null) strategyKnown = false
      else strategySum += observed + external
    }

    const observedOpenAi = observedKnown ? roundCost(observedSum) : null
    const external = externalKnown ? roundCost(externalSum) : null
    const referenceOpenAi = referenceKnown ? roundCost(referenceSum) : null
    const strategyCost = strategyKnown ? roundCost(strategySum) : null
    const complete = observedOpenAi !== null && external !== null
      && referenceOpenAi !== null && strategyCost !== null
    const economicDelta = complete ? roundCost(referenceOpenAi - strategyCost) : null
    const economicDeltaPct = complete && referenceOpenAi !== 0
      ? roundCost(100 * economicDelta / referenceOpenAi)
      : null
    out[code] = {
      observedOpenAi,
      external,
      referenceOpenAi,
      strategyCost,
      economicDelta,
      economicDeltaPct,
      complete,
    }
  }
  return out
}

function buildExclusions(rows) {
  const exclusions = []
  const decisionCounts = new Map()
  for (const row of rows) {
    decisionCounts.set(row.decisionId, (decisionCounts.get(row.decisionId) || 0) + 1)
  }
  for (const row of rows) {
    if (row.comparable) continue
    const bucket = rowExclusionBucket(row)
    const item = {
      decisionId: row.decisionId,
      requestGroupId: row.requestGroupId,
      reason: exclusionReason(row, bucket),
    }
    if (Object.hasOwn(row, 'projectKey')) {
      item.projectRef = row.projectRef
      item.projectKey = row.projectKey
    } else if (decisionCounts.get(row.decisionId) > 1) {
      item.projectRef = row.projectRef
    }
    exclusions.push(item)
  }
  return exclusions
}

/**
 * Riassume righe AnalyticsRow senza costruire la proiezione completa.
 * Accetta lo stesso `costContext` opzionale di `buildSmartProjection` per
 * applicare la stessa normalizzazione (incluso il completamento dei costi).
 *
 * @param {object[]} rows
 * @param {{ costContext?: object|Function|null }} [options]
 * @returns {object} `AnalyticsProjection['summary']`
 */
export function computeSmartSummary(rows, { costContext = null } = {}) {
  const normalized = normalizeRows(rows, costContext)
  return summarizeRows(normalized)
}

/**
 * Costruisce la proiezione canonica Smart Delegation.
 *
 * @param {object} input
 * @param {object[]} input.rows righe AnalyticsRow (es. da readSmartAnalyticsRows)
 * @param {'A'|'B'} [input.method='A'] metodo di confronto dichiarato
 * @param {object|null} [input.filters=null] filtri esprimibili su AnalyticsRow
 * @param {object|Function|Map|null} [input.costContext=null] costi per decisione
 * @returns {object} AnalyticsProjection valida secondo `validateAnalyticsProjection`
 */
export function buildSmartProjection({
  rows,
  method = 'A',
  filters = null,
  costContext = null,
} = {}) {
  if (!SMART_ANALYTICS_METHODS.includes(method)) {
    throw codedError('INVALID_FIELD', `Metodo Smart non supportato: ${String(method)}`)
  }
  const normalized = normalizeRows(rows, costContext)
  const filtered = applyFilters(normalized, filters)
  const summary = summarizeRows(filtered)
  const comparableRows = filtered.filter(row => row.comparable)
  const projection = {
    schemaVersion: SMART_SCHEMA_VERSION,
    method,
    rows: filtered,
    summary,
    costsByCurrency: summarizeCosts(filtered, comparableRows),
    exclusions: buildExclusions(filtered),
  }
  return validateAnalyticsProjection(projection)
}
