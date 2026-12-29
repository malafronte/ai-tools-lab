/**
 * Motore economico condiviso (unica fonte di verità) per attribuzione,
 * finestre temporali, costi per tentativo/strategia, supervisione condivisa
 * ripartita prima dei filtri e copertura economica (richieste, tentativi, task).
 * Riutilizzato da getOverview, getModels, getOrchestration, getCostsView e simulazioni.
 */

import {
  nanoToUnits,
  isAutoReview,
  buildSavingsPricing,
  resolveSavingsBaseline,
  lookupSavingsPrice,
  findPricingRule,
  calculateApiEquivalentNanodollars,
  getBaselineCatalog,
  DEFAULT_SAVINGS_BASELINE_KEY,
  DEFAULT_SAVINGS_MODE,
  SAVINGS_MODES,
} from './costs.mjs'

export const DEFAULT_STALE_RUN_TIMEOUT_MS = 30 * 60 * 1000

export function resolveRunEndMs(r, lastEventByRun, staleTimeoutMs = DEFAULT_STALE_RUN_TIMEOUT_MS) {
  if (r.finished_at) {
    const f = Date.parse(r.finished_at)
    if (Number.isFinite(f)) return f + 5000
  }
  const startMs = r.started_at ? Date.parse(r.started_at) : NaN
  const updMs = r.updated_at ? Date.parse(r.updated_at) : NaN
  const evAt = lastEventByRun?.get(r.run_id)
  const evMs = evAt ? Date.parse(evAt) : NaN
  const candidates = [startMs, updMs, evMs].filter(Number.isFinite)
  if (!candidates.length) return NaN
  return Math.max(...candidates) + staleTimeoutMs
}

export function isRunStale(r, lastEventByRun, staleTimeoutMs = DEFAULT_STALE_RUN_TIMEOUT_MS, nowMs = Date.now()) {
  if (r.finished_at || ['verified', 'blocked', 'takeover', 'review_rejected'].includes(r.status)) return false
  const endMs = resolveRunEndMs(r, lastEventByRun, staleTimeoutMs)
  return Number.isFinite(endMs) && nowMs > endMs
}

export function buildRunWindows(runs, { lastEventByRun = null, staleTimeoutMs = DEFAULT_STALE_RUN_TIMEOUT_MS } = {}) {
  const map = new Map()
  for (const r of runs) {
    if (!r.thread_id) continue
    const startMs = r.started_at ? Date.parse(r.started_at) : NaN
    if (!Number.isFinite(startMs)) continue
    const endMs = resolveRunEndMs(r, lastEventByRun, staleTimeoutMs)
    if (!Number.isFinite(endMs)) continue
    if (!map.has(r.thread_id)) map.set(r.thread_id, [])
    map.get(r.thread_id).push({ runId: r.run_id, startMs: startMs - 5000, endMs })
  }
  return map
}

export function matchRunsForSupervisorUsage(u, runWindowsByThread) {
  if (!u?.thread_id || !runWindowsByThread.has(u.thread_id)) return []
  const ts = Date.parse(u.at || '')
  if (!Number.isFinite(ts)) return []
  const matches = []
  for (const win of runWindowsByThread.get(u.thread_id)) {
    if (ts >= win.startMs && ts <= win.endMs) matches.push(win.runId)
  }
  return matches.sort()
}

function addNanoMap(target, cur, nano) {
  if (!cur || !Number.isFinite(nano)) return
  target.set(cur, (target.get(cur) || 0) + nano)
}

function mapToUnits(map) {
  const out = {}
  for (const [k, v] of map.entries()) out[k] = nanoToUnits(v)
  return out
}

function nanoMapToSingleOrNull(map) {
  if (map.size !== 1) return { amount: null, currency: map.size > 1 ? 'MIXED' : null, byCurrency: mapToUnits(map) }
  const [[cur, nano]] = [...map.entries()]
  return { amount: nanoToUnits(nano), currency: cur, byCurrency: { [cur]: nanoToUnits(nano) } }
}

function scaleUsageRow(u, fraction) {
  if (fraction >= 0.999999999) return u
  // REV9-05: conserva le quote frazionarie durante i calcoli economici.
  // L'arrotondamento separato di ogni quota può creare token (e costi) artificiali.
  const scale = v => (Number.isFinite(v) ? v * fraction : v)
  return {
    ...u,
    input_tokens: scale(u.input_tokens),
    cached_input_tokens: scale(u.cached_input_tokens),
    cache_write_tokens: scale(u.cache_write_tokens),
    output_tokens: scale(u.output_tokens),
    reasoning_tokens: scale(u.reasoning_tokens),
    total_tokens: scale(u.total_tokens),
    allocationFraction: (Number.isFinite(u.allocationFraction) ? u.allocationFraction : 1) * fraction,
    isSharedSupervisorAllocation: true,
  }
}

/**
 * REV10-05: identificativo strutturato dei passaggi di una strategia
 * (provider + modello + effort). Le righe consecutive con la stessa terna
 * vengono accorpate; provider differenti restano passaggi distinti.
 */
export function buildStrategyPathSteps(usageRows) {
  const steps = []
  let lastKey = null
  for (const u of usageRows || []) {
    const provider = u.provider || 'unknown'
    const model = u.model || 'unknown'
    const effort = u.effort || 'N/D'
    const key = `${provider}|${model}|${effort}`
    if (key === lastKey) continue
    lastKey = key
    steps.push({ provider, model, effort })
  }
  return steps
}

export function strategyStepsKey(steps) {
  return JSON.stringify((steps || []).map(step => [
    step.provider || 'unknown',
    step.model || 'unknown',
    step.effort || 'N/D',
  ]))
}

export function formatStrategyPath(steps, { includeProvider = null } = {}) {
  if (!Array.isArray(steps) || steps.length === 0) return null
  const providers = new Set(steps.map(s => s.provider || 'unknown'))
  const withProvider = includeProvider === null ? providers.size > 1 : Boolean(includeProvider)
  return steps
    .map(s => (withProvider
      ? `${s.provider || 'unknown'} · ${s.model || 'unknown'} · ${s.effort || 'N/D'}`
      : `${s.model || 'unknown'} ${s.effort || 'N/D'}`))
    .join(' → ')
}

/**
 * REV13-02/06: stato operativo condiviso dei tentativi. I tentativi unavailable
 * non appartengono al percorso eseguito e non ricevono attribuzione economica.
 */
export function isUnavailableAttempt(attempt) {
  return attempt?.execution_status === 'unavailable' || attempt?.outcome === 'unavailable'
}

export function isExecutedAttempt(attempt) {
  if (!attempt || isUnavailableAttempt(attempt)) return false
  if (attempt.execution_status === 'executed') return true
  //Compatibilità con righe storiche prive di execution_status ma con esito registrato.
  return Boolean(attempt.outcome)
}

export function formatStrategyPathArray(steps, { includeProvider = null } = {}) {
  if (!Array.isArray(steps) || steps.length === 0) return []
  const providers = new Set(steps.map(s => s.provider || 'unknown'))
  const withProvider = includeProvider === null ? providers.size > 1 : Boolean(includeProvider)
  return steps.map(s => (withProvider
    ? `${s.provider || 'unknown'} · ${s.model || 'unknown'} · ${s.effort || 'N/D'}`
    : `${s.model || 'unknown'} ${s.effort || 'N/D'}`))
}

/**
 * REV13-02/06: rappresentazione canonica del percorso pianificato e di quello
 * realmente eseguito, con conteggio separato dei tentativi indisponibili.
 */
export function buildStrategyMetadata({
  plannedSteps = [],
  executedSteps = [],
  unavailableAttempts = 0,
} = {}) {
  const normalize = list => (list || []).map(s => ({
    provider: s.provider || 'unknown',
    model: s.model || 'unknown',
    effort: s.effort || 'N/D',
  }))
  const planned = normalize(plannedSteps)
  const executed = normalize(executedSteps)
  return {
    plannedSteps: planned,
    executedSteps: executed,
    plannedPath: formatStrategyPathArray(planned),
    executedPath: formatStrategyPathArray(executed),
    plannedPathLabel: formatStrategyPath(planned),
    executedPathLabel: formatStrategyPath(executed),
    unavailableAttempts: Number(unavailableAttempts) || 0,
  }
}

/**
 * REV14-04/07: classificazione condivisa dei tentativi.
 * - executed: tentativo realmente eseguito (telemetria o esito registrato)
 * - unavailable: modello/provider indisponibile, non eseguito
 * - unknown: stato operativo sconosciuto (né eseguito né indisponibile)
 */
export const MIXED_CONFIDENCES = new Set(['mixed_models', 'mixed_efforts', 'mixed_providers'])

export function classifyAttemptState(attempt) {
  if (isUnavailableAttempt(attempt)) return 'unavailable'
  if (isExecutedAttempt(attempt)) return 'executed'
  return 'unknown'
}

// Una richiesta senza numero di tentativo non prova che sia stato eseguito il primo.
function usageAttemptNumber(row) {
  return Number.isInteger(row.attempt) && row.attempt > 0 ? row.attempt : null
}

function canonicalAttemptNumber(attempt) {
  return Number.isInteger(attempt?.attempt) && attempt.attempt > 0 ? attempt.attempt : 1
}

function sortCanonicalUsageRows(rows) {
  return [...rows].sort((a, b) => {
    const atCmp = String(a.at || '').localeCompare(String(b.at || ''))
    if (atCmp !== 0) return atCmp
    return String(a.id || '').localeCompare(String(b.id || ''))
  })
}

/**
 * REV14-07: rappresentazione canonica del percorso strategico di una singola
 * esecuzione. Modelli, Raccomandazioni ed Export usano questa stessa funzione:
 * - il percorso pianificato include tutti i tentativi;
 * - il percorso eseguito include solo i tentativi executed, con telemetria se
 *   presente e fallback ai metadati del tentativo quando la telemetria manca;
 * - unavailable e unknown restano fuori dal percorso eseguito e vengono contati.
 */
export function buildCanonicalRunStrategy({ attempts = [], usageRows = [] } = {}) {
  const sortedAttempts = [...attempts].sort((a, b) => {
    const na = canonicalAttemptNumber(a)
    const nb = canonicalAttemptNumber(b)
    if (na !== nb) return na - nb
    const ta = String(a.started_at || a.finished_at || '')
    const tb = String(b.started_at || b.finished_at || '')
    if (ta !== tb) return ta.localeCompare(tb)
    return String(a.provider || '').localeCompare(String(b.provider || ''))
  })
  const usageByAttempt = new Map()
  for (const u of usageRows) {
    const n = usageAttemptNumber(u)
    if (n === null) continue
    if (!usageByAttempt.has(n)) usageByAttempt.set(n, [])
    usageByAttempt.get(n).push(u)
  }
  const plannedRows = []
  const executedRows = []
  const executedAttemptNumbers = []
  const outcomes = { autonomous: 0, assisted: 0, failed: 0 }
  const mixedAttemptNumbers = []
  let executedAttempts = 0
  let unavailableAttempts = 0
  let unknownAttempts = 0
  let leader = null
  for (const a of sortedAttempts) {
    const n = canonicalAttemptNumber(a)
    plannedRows.push({
      provider: a.provider || 'unknown',
      model: a.planned_model || a.observed_model || 'unknown',
      effort: a.planned_effort || a.observed_effort || 'N/D',
      attempt: n,
      at: a.started_at || a.finished_at || null,
      id: `planned:${n}`,
    })
    const state = classifyAttemptState(a)
    if (state === 'unavailable') {
      unavailableAttempts++
      continue
    }
    if (state === 'unknown') {
      unknownAttempts++
      continue
    }
    executedAttempts++
    executedAttemptNumbers.push(n)
    if (Object.hasOwn(outcomes, a.outcome)) outcomes[a.outcome]++
    const attUsage = sortCanonicalUsageRows(usageByAttempt.get(n) || [])
    const attRows = []
    if (attUsage.length > 0) {
      for (const u of attUsage) {
        attRows.push({
          provider: u.provider || a.provider || 'unknown',
          model: u.model || 'unknown',
          effort: u.effort || 'N/D',
          attempt: n,
          at: u.at || null,
          id: u.id || '',
        })
      }
    } else {
      attRows.push({
        provider: a.provider || 'unknown',
        model: a.observed_model || a.planned_model || 'unknown',
        effort: a.observed_effort || a.planned_effort || 'N/D',
        attempt: n,
        at: a.finished_at || a.started_at || null,
        id: `attempt:${n}`,
      })
    }
    if (!leader && attRows.length > 0) {
      const first = attRows[0]
      leader = {
        provider: first.provider || 'unknown',
        model: first.model || 'unknown',
        effort: first.effort || 'N/D',
        attempt: n,
        stage: a.stage || null,
      }
    }
    const attSteps = buildStrategyPathSteps(attRows)
    const models = new Set(attSteps.map(s => s.model))
    const providers = new Set(attSteps.map(s => s.provider))
    const efforts = new Set(attSteps.map(s => s.effort))
    const attemptMixedBySteps = attSteps.length > 1 && (models.size > 1 || providers.size > 1 || efforts.size > 1)
    if ((attemptMixedBySteps || MIXED_CONFIDENCES.has(a.confidence)) && !mixedAttemptNumbers.includes(n)) {
      mixedAttemptNumbers.push(n)
    }
    for (const row of attRows) executedRows.push(row)
  }
  const plannedSteps = buildStrategyPathSteps(plannedRows)
  const executedSteps = buildStrategyPathSteps(executedRows)
  const metadata = buildStrategyMetadata({ plannedSteps, executedSteps, unavailableAttempts })
  return {
    ...metadata,
    plannedSteps,
    executedSteps,
    strategyKey: executedSteps.length > 0 ? strategyStepsKey(executedSteps) : null,
    leader,
    outcomes,
    hasRecovery: executedAttempts > 1,
    isMixed: mixedAttemptNumbers.length > 0,
    mixedAttemptNumbers,
    attempts: {
      planned: sortedAttempts.length,
      executed: executedAttempts,
      unavailable: unavailableAttempts,
      unknown: unknownAttempts,
      executedNumbers: executedAttemptNumbers,
      mixedNumbers: mixedAttemptNumbers,
    },
    plannedRows,
    executedRows,
  }
}

export function buildCanonicalRuns({ attempts = [], usageRows = [] } = {}) {
  const attemptsByRun = new Map()
  for (const a of attempts) {
    if (!a?.run_id) continue
    if (!attemptsByRun.has(a.run_id)) attemptsByRun.set(a.run_id, [])
    attemptsByRun.get(a.run_id).push(a)
  }
  const usageByRun = new Map()
  for (const u of usageRows) {
    if (!u?.run_id) continue
    if (!usageByRun.has(u.run_id)) usageByRun.set(u.run_id, [])
    usageByRun.get(u.run_id).push(u)
  }
  const runIds = new Set([...attemptsByRun.keys(), ...usageByRun.keys()])
  const map = new Map()
  for (const runId of runIds) {
    map.set(runId, {
      runId,
      ...buildCanonicalRunStrategy({
        attempts: attemptsByRun.get(runId) || [],
        usageRows: usageByRun.get(runId) || [],
      }),
    })
  }
  return map
}

/**
 * REV12-03: identità condivisa di provider, modello ed effort tra metriche e
 * raccomandazioni. I valori mancanti vengono normalizzati in modo deterministico.
 */
export function normalizeModelIdentity(provider, model, effort) {
  return {
    provider: provider || 'unknown',
    model: model || 'unknown',
    effort: effort || 'N/D',
  }
}

export function modelIdentityKey(provider, model, effort) {
  const id = normalizeModelIdentity(provider, model, effort)
  return `${id.provider}|${id.model}|${id.effort}`
}

export function formatModelIdentity(provider, model, effort) {
  const id = normalizeModelIdentity(provider, model, effort)
  return `${id.provider} · ${id.model} · ${id.effort}`
}

/**
 * Calcola in un unico passaggio canonico:
 * - ripartizione deterministica della supervisione condivisa usando `allContextRuns` PRIMA dei filtri
 * - classificazione disgiunta delle righe `usage` (worker iniziale, recupero, supervisore diretto, supervisore condiviso, estraneo)
 * - costi, completezza e stato misto (modello/provider/effort) per singolo tentativo
 * - costi e completezza per singolo run (verificando la presenza di telemetria su tutti i tentativi eseguiti!)
 * - totali economici aggregati (`breakdown`) con copertura separata per richieste, tentativi e task
 */
export function computeRunEconomics({
  runs = [],
  attempts = [],
  usageRows = [],
  lastEventByRun = null,
  allContextRuns = null,
  allContextLastEventByRun = null,
  staleTimeoutMs = DEFAULT_STALE_RUN_TIMEOUT_MS,
  costCtx,
  onAllocation,
}) {
  const orchestratedRunIds = new Set(runs.map(r => r.run_id))
  const contextRuns = Array.isArray(allContextRuns) && allContextRuns.length > 0 ? allContextRuns : runs
  const contextLastEv = allContextLastEventByRun || lastEventByRun
  const contextWindows = buildRunWindows(contextRuns, { lastEventByRun: contextLastEv, staleTimeoutMs })
  const defaultCur = costCtx?.pricing?.currency || 'USD'

  const workerInitialRows = []
  const workerRecoveryRows = []
  const unavailableAttemptUsageRows = []
  const unknownAttemptUsageRows = []
  const unreconciledAttemptUsageRows = []
  const supervisorRows = []
  const sharedSupervisorRows = []
  const unrelatedRows = []
  const allocatedUsageRows = []
  const allocatedByRunId = new Map()
  const strategyAllocatedUsageRows = []
  const strategyAllocatedByRunId = new Map()
  const pushAllocatedForRun = (rid, row) => {
    const tagged = row.allocatedRunId ? row : { ...row, allocatedRunId: rid }
    if (!allocatedByRunId.has(rid)) allocatedByRunId.set(rid, [])
    allocatedByRunId.get(rid).push(tagged)
    return tagged
  }
  const pushStrategyAllocatedForRun = (rid, row) => {
    const tagged = row.allocatedRunId ? row : { ...row, allocatedRunId: rid }
    if (!strategyAllocatedByRunId.has(rid)) strategyAllocatedByRunId.set(rid, [])
    strategyAllocatedByRunId.get(rid).push(tagged)
    return tagged
  }

  const attemptsByRun = new Map()
  const attemptRecordByKey = new Map()
  const attemptEconByKey = new Map()
  const ensureAtt = (runId, attNum) => {
    const key = `${runId}#${attNum}`
    if (!attemptEconByKey.has(key)) {
      attemptEconByKey.set(key, {
        runId,
        attempt: attNum,
        usageRows: [],
        distinctProviders: new Set(),
        distinctModels: new Set(),
        distinctEfforts: new Set(),
        distinctModelEfforts: new Set(),
        isMixedModel: false,
        isMixedProvider: false,
        isMixedEffort: false,
        isMixed: false,
        confidenceKind: 'unverified',
        hasTelemetry: false,
        allCallsPriced: true,
        isFullyCosted: false,
        costByCurrencyNano: new Map(),
      })
    }
    return attemptEconByKey.get(key)
  }

  for (const a of attempts) {
    const attNum = canonicalAttemptNumber(a)
    attemptRecordByKey.set(`${a.run_id}#${attNum}`, a)
    ensureAtt(a.run_id, attNum)
    if (!attemptsByRun.has(a.run_id)) attemptsByRun.set(a.run_id, [])
    attemptsByRun.get(a.run_id).push(a)
  }

  const runEconById = new Map()
  const ensureRun = (runId) => {
    if (!runEconById.has(runId)) {
      runEconById.set(runId, {
        runId,
        status: null,
        workerInitialNano: new Map(),
        workerRecoveryNano: new Map(),
        supervisorNano: new Map(),
        sharedSupervisorNano: new Map(),
        totalStrategyNano: new Map(),
        observedTotalNano: new Map(),
        unavailableAttemptNano: new Map(),
        unknownAttemptNano: new Map(),
        unreconciledAttemptNano: new Map(),
        totalTokens: 0,
        strategyTokens: 0,
        unavailableAttemptTokens: 0,
        unknownAttemptTokens: 0,
        unreconciledAttemptTokens: 0,
        observedTokens: 0,
        totalRows: 0,
        pricedRows: 0,
        workerRows: 0,
        recoveryRows: 0,
        supervisorRows: 0,
        sharedSupervisorRows: 0,
        unpricedWorkerCalls: 0,
        unpricedSupervisorCalls: 0,
        plannedAttempts: 0,
        executedAttempts: 0,
        unavailableAttempts: 0,
        unknownAttempts: 0,
        unavailableAttemptsWithUsage: 0,
        unknownAttemptsWithUsage: 0,
        attemptsWithTelemetry: 0,
        fullyCostedAttempts: 0,
        attemptCoveragePct: null,
        hasTelemetry: false,
        isFullyCosted: false,
        isPartiallyCosted: false,
        knownPartialCost: null,
        effectiveStrategyCost: null,
        isActive: false,
        isConcluded: false,
      })
    }
    return runEconById.get(runId)
  }
  for (const r of runs) ensureRun(r.run_id)

  const totalWorkerNano = new Map()
  const totalRecoveryNano = new Map()
  const totalSupervisorNano = new Map()
  const totalSharedSupervisorNano = new Map()
  const totalKnownPartialNano = new Map()
  const totalCostedStrategyNano = new Map()
  const totalUnattributedNano = new Map()
  const totalUnavailableAttemptNano = new Map()
  const totalUnknownAttemptNano = new Map()
  const totalUnreconciledAttemptNano = new Map()
  const totalObservedNano = new Map()
  let totalObservedTokens = 0
  let executedStrategyTokensTotal = 0
  let unavailableAttemptTokensTotal = 0
  let unknownAttemptTokensTotal = 0
  let unreconciledAttemptTokensTotal = 0

  // REV14-07: rappresentazione canonica delle esecuzioni (percorsi, stato dei
  // tentativi) condivisa da Modelli, Raccomandazioni ed Export.
  const canonicalWorkerUsageRows = usageRows.filter(u => u.run_id && orchestratedRunIds.has(u.run_id))
  const canonicalByRun = buildCanonicalRuns({ attempts, usageRows: canonicalWorkerUsageRows })

  for (const u of usageRows) {
    const p = costCtx.priceUsage(u)
    const hasPrice = p.nano !== null
    const cur = hasPrice ? (p.currency || defaultCur) : null
    const tokens = u.total_tokens || 0
    totalObservedTokens += tokens
    if (hasPrice) addNanoMap(totalObservedNano, cur, p.nano)

    if (u.run_id && orchestratedRunIds.has(u.run_id)) {
      const attNum = usageAttemptNumber(u)
      const isRecovery = attNum > 1
      const attRecord = attemptRecordByKey.get(`${u.run_id}#${attNum}`)
      const attState = attRecord ? classifyAttemptState(attRecord) : 'unreconciled'
      onAllocation?.(u.run_id, u, attState, tokens, cur, p.nano)
      allocatedUsageRows.push(u)
      pushAllocatedForRun(u.run_id, u)

      const ae = ensureAtt(u.run_id, attNum)
      ae.usageRows.push(u)
      ae.hasTelemetry = true
      if (u.provider) ae.distinctProviders.add(u.provider)
      if (u.model) {
        ae.distinctModels.add(u.model)
        ae.distinctModelEfforts.add(`${u.model}|${u.effort || 'N/D'}`)
      }
      if (u.effort) ae.distinctEfforts.add(u.effort)
      if (!hasPrice) ae.allCallsPriced = false
      else addNanoMap(ae.costByCurrencyNano, cur, p.nano)

      const re = ensureRun(u.run_id)
      re.observedTokens += tokens
      re.totalRows++
      if (hasPrice) {
        re.pricedRows++
        addNanoMap(re.observedTotalNano, cur, p.nano)
      }
      if (attState === 'executed') {
        if (isRecovery) workerRecoveryRows.push(u)
        else workerInitialRows.push(u)
        strategyAllocatedUsageRows.push(u)
        pushStrategyAllocatedForRun(u.run_id, u)

        re.hasTelemetry = true
        re.totalTokens += tokens
        re.strategyTokens += tokens
        executedStrategyTokensTotal += tokens
        if (isRecovery) re.recoveryRows++
        else re.workerRows++
        if (!hasPrice) {
          re.unpricedWorkerCalls++
        } else {
          if (isRecovery) {
            addNanoMap(re.workerRecoveryNano, cur, p.nano)
            addNanoMap(totalRecoveryNano, cur, p.nano)
          } else {
            addNanoMap(re.workerInitialNano, cur, p.nano)
            addNanoMap(totalWorkerNano, cur, p.nano)
          }
          addNanoMap(re.totalStrategyNano, cur, p.nano)
          addNanoMap(totalKnownPartialNano, cur, p.nano)
        }
      } else if (attState === 'unavailable') {
        // REV14-02: consumo reale collegato a un tentativo indisponibile:
        // resta nel totale osservato ma non entra nel costo della strategia.
        unavailableAttemptUsageRows.push(u)
        re.unavailableAttemptTokens += tokens
        unavailableAttemptTokensTotal += tokens
        if (hasPrice) {
          addNanoMap(re.unavailableAttemptNano, cur, p.nano)
          addNanoMap(totalUnavailableAttemptNano, cur, p.nano)
        }
      } else if (attState === 'unknown') {
        unknownAttemptUsageRows.push(u)
        re.unknownAttemptTokens += tokens
        unknownAttemptTokensTotal += tokens
        if (hasPrice) {
          addNanoMap(re.unknownAttemptNano, cur, p.nano)
          addNanoMap(totalUnknownAttemptNano, cur, p.nano)
        }
      } else {
        // Consumo con run_id ma senza tentativo corrispondente: non attribuito alla strategia.
        unreconciledAttemptUsageRows.push(u)
        re.unreconciledAttemptTokens += tokens
        unreconciledAttemptTokensTotal += tokens
        if (hasPrice) {
          addNanoMap(re.unreconciledAttemptNano, cur, p.nano)
          addNanoMap(totalUnreconciledAttemptNano, cur, p.nano)
        }
      }
      continue
    }

    if (!u.run_id) {
      const allMatched = matchRunsForSupervisorUsage(u, contextWindows)
      if (allMatched.length > 0) {
        const selectedMatched = allMatched.filter(rid => orchestratedRunIds.has(rid))
        if (selectedMatched.length === 0) continue

        if (allMatched.length === 1) {
          supervisorRows.push(u)
          allocatedUsageRows.push(u)
          const rid = selectedMatched[0]
          onAllocation?.(rid, u, 'supervision', tokens, cur, p.nano)
          pushAllocatedForRun(rid, u)
          strategyAllocatedUsageRows.push(u)
          pushStrategyAllocatedForRun(rid, u)
          const re = ensureRun(rid)
          re.supervisorRows++
          re.totalTokens += tokens
          re.strategyTokens += tokens
          executedStrategyTokensTotal += tokens
          re.observedTokens += tokens
          re.totalRows++
          if (hasPrice) {
            re.pricedRows++
            addNanoMap(re.observedTotalNano, cur, p.nano)
          }
          if (!hasPrice) {
            re.unpricedSupervisorCalls++
          } else {
            addNanoMap(re.supervisorNano, cur, p.nano)
            addNanoMap(re.totalStrategyNano, cur, p.nano)
            addNanoMap(totalSupervisorNano, cur, p.nano)
            addNanoMap(totalKnownPartialNano, cur, p.nano)
          }
          continue
        }

        // REV8-03: ripartisce PRIMA sui run contemporanei del contesto completo (`allMatched`),
        // poi accumula solo le quote appartenenti ai run nel perimetro filtrato (`selectedMatched`).
        const k = allMatched.length
        const frac = selectedMatched.length / k
        const allocRow = scaleUsageRow(u, frac)
        sharedSupervisorRows.push(allocRow)
        allocatedUsageRows.push(allocRow)
        strategyAllocatedUsageRows.push(allocRow)
        const baseShare = hasPrice ? Math.floor(p.nano / k) : 0
        let remainder = hasPrice ? p.nano - baseShare * k : 0
        const selectedSet = new Set(selectedMatched)
        for (const rid of allMatched) {
          const share = hasPrice ? baseShare + (remainder > 0 ? 1 : 0) : 0
          if (remainder > 0) remainder--
          if (!selectedSet.has(rid)) continue
          onAllocation?.(rid, u, 'supervision', tokens / k, cur, hasPrice ? share : null)
          const re = ensureRun(rid)
          re.sharedSupervisorRows++
          re.totalTokens += tokens / k
          re.strategyTokens += tokens / k
          executedStrategyTokensTotal += tokens / k
          re.observedTokens += tokens / k
          re.totalRows++
          if (hasPrice) {
            re.pricedRows++
            addNanoMap(re.observedTotalNano, cur, share)
          }
          const scaledForRun = pushAllocatedForRun(rid, scaleUsageRow(u, 1 / k))
          pushStrategyAllocatedForRun(rid, scaledForRun)
          if (hasPrice) {
            addNanoMap(re.sharedSupervisorNano, cur, share)
            addNanoMap(re.totalStrategyNano, cur, share)
            addNanoMap(totalSharedSupervisorNano, cur, share)
            addNanoMap(totalKnownPartialNano, cur, share)
          } else {
            re.unpricedSupervisorCalls++
          }
        }
        continue
      }
    }

    unrelatedRows.push(u)
    if (hasPrice) addNanoMap(totalUnattributedNano, cur, p.nano)
  }

  // Finalizza i flag di completezza e classificazione mista per attempt (REV8-04)
  for (const ae of attemptEconByKey.values()) {
    ae.isMixedModel = ae.distinctModels.size > 1
    ae.isMixedProvider = !ae.isMixedModel && ae.distinctProviders.size > 1
    ae.isMixedEffort = !ae.isMixedModel && !ae.isMixedProvider && ae.distinctEfforts.size > 1
    ae.isMixed = ae.isMixedModel || ae.isMixedProvider || ae.isMixedEffort
    ae.confidenceKind = ae.isMixedModel
      ? 'mixed_models'
      : (ae.isMixedProvider ? 'mixed_providers' : (ae.isMixedEffort ? 'mixed_efforts' : (ae.hasTelemetry ? 'verified' : 'unverified')))
    // REV12-02: la completezza economica dipende dalla disponibilità dei prezzi,
    // non dal fatto che tutte le richieste usino una sola valuta.
    ae.isFullyCosted = ae.hasTelemetry && ae.allCallsPriced && ae.costByCurrencyNano.size > 0
    ae.currency = ae.costByCurrencyNano.size === 1
      ? [...ae.costByCurrencyNano.keys()][0]
      : (ae.costByCurrencyNano.size > 1 ? 'MIXED' : defaultCur)
  }

  // Finalizza la completezza per run verificando OGNI tentativo eseguito (REV8-02)
  let verifiedTasks = 0
  let costedVerifiedTasks = 0
  let partiallyCostedVerifiedTasks = 0
  let plannedAttempts = 0
  let executedAttempts = 0
  let unavailableAttempts = 0
  let unknownAttempts = 0
  let unavailableAttemptsWithUsage = 0
  let unknownAttemptsWithUsage = 0
  let attemptsWithTelemetry = 0
  let fullyCostedAttempts = 0
  let costedStrategyTasks = 0
  let activeTasks = 0
  let activeCostedTasks = 0
  let concludedTasks = 0
  let singleCurrencyCostedTasks = 0
  let multiCurrencyCostedTasks = 0
  let concludedMixedPerRunCurrency = false
  const costedAllocatedUsageRows = []
  const costedVerifiedAllocatedUsageRows = []
  const activeCostNano = new Map()
  const concludedKnownNano = new Map()

  for (const r of runs) {
    const re = ensureRun(r.run_id)
    re.status = r.status || null
    const runAttempts = attemptsByRun.get(r.run_id) || []
    // REV14-04: executed, unavailable e unknown sono insiemi disgiunti e usano
    // gli stessi helper del resto della dashboard.
    const execAtts = runAttempts.filter(isExecutedAttempt)
    const unavailableAtts = runAttempts.filter(isUnavailableAttempt)
    const unknownAtts = runAttempts.filter(a => !isExecutedAttempt(a) && !isUnavailableAttempt(a))
    re.plannedAttempts = runAttempts.length
    re.executedAttempts = execAtts.length
    re.unavailableAttempts = unavailableAtts.length
    re.unknownAttempts = unknownAtts.length
    const hasAttemptTelemetry = a => Boolean(attemptEconByKey.get(`${r.run_id}#${canonicalAttemptNumber(a)}`)?.hasTelemetry)
    re.unavailableAttemptsWithUsage = unavailableAtts.filter(hasAttemptTelemetry).length
    re.unknownAttemptsWithUsage = unknownAtts.filter(hasAttemptTelemetry).length
    re.attemptsWithTelemetry = execAtts.filter(hasAttemptTelemetry).length
    re.fullyCostedAttempts = execAtts.filter(a => attemptEconByKey.get(`${r.run_id}#${canonicalAttemptNumber(a)}`)?.isFullyCosted).length
    re.attemptCoveragePct = execAtts.length > 0
      ? Math.round((re.fullyCostedAttempts / execAtts.length) * 1000) / 10
      : (re.hasTelemetry ? 100 : 0)

    const allExecAttemptsCosted = execAtts.length > 0
      ? re.fullyCostedAttempts === execAtts.length
      : re.hasTelemetry

    re.isFullyCosted =
      allExecAttemptsCosted &&
      re.unpricedWorkerCalls === 0 &&
      re.unpricedSupervisorCalls === 0 &&
      re.totalStrategyNano.size > 0
    re.isPartiallyCosted = !re.isFullyCosted && re.totalStrategyNano.size > 0
    re.knownPartialCost = re.totalStrategyNano.size === 1
      ? nanoToUnits([...re.totalStrategyNano.values()][0])
      : null
    re.effectiveStrategyCost = re.isFullyCosted && re.totalStrategyNano.size === 1 ? re.knownPartialCost : null
    re.currency = re.totalStrategyNano.size === 1
      ? [...re.totalStrategyNano.keys()][0]
      : (re.totalStrategyNano.size > 1 ? 'MIXED' : defaultCur)
    re.isMultiCurrency = re.totalStrategyNano.size > 1
    re.pricingStatus = !re.hasTelemetry
      ? 'no_telemetry'
      : (re.isFullyCosted
          ? (re.isMultiCurrency ? 'fully_priced_multi_currency' : 'fully_priced_single_currency')
          : 'partially_priced')
    re.requestCoveragePct = re.totalRows > 0
      ? Math.round((re.pricedRows / re.totalRows) * 1000) / 10
      : null
    re.taskCoveragePct = re.isFullyCosted ? 100 : null

    plannedAttempts += re.plannedAttempts
    executedAttempts += re.executedAttempts
    unavailableAttempts += re.unavailableAttempts
    unknownAttempts += re.unknownAttempts
    unavailableAttemptsWithUsage += re.unavailableAttemptsWithUsage
    unknownAttemptsWithUsage += re.unknownAttemptsWithUsage
    attemptsWithTelemetry += re.attemptsWithTelemetry
    fullyCostedAttempts += re.fullyCostedAttempts

    // REV10-04: le attività ancora in corso restano visibili con la propria
    // spesa, ma non partecipano al costo per risultato delle esecuzioni concluse.
    re.isActive = re.status === null || re.status === undefined || re.status === 'active'
    re.isConcluded = !re.isActive

    if (re.isConcluded) {
      concludedTasks++
      // REV12-02: anche le esecuzioni concluse multivaluta contribuiscono con
      // tutti i propri importi, separati per valuta; nessun importo viene perso.
      for (const [c, n] of re.totalStrategyNano.entries()) addNanoMap(concludedKnownNano, c, n)
      if (re.totalStrategyNano.size > 1) {
        concludedMixedPerRunCurrency = true
      }
      if (re.isFullyCosted) {
        if (re.totalStrategyNano.size > 1) multiCurrencyCostedTasks++
        else singleCurrencyCostedTasks++
      }
    }

    if (re.isActive) {
      activeTasks++
      if (re.isFullyCosted) activeCostedTasks++
      for (const [c, n] of re.totalStrategyNano.entries()) addNanoMap(activeCostNano, c, n)
    } else if (re.isFullyCosted) {
      costedStrategyTasks++
      for (const [c, n] of re.totalStrategyNano.entries()) addNanoMap(totalCostedStrategyNano, c, n)
      // REV14-02: per il confronto economico contano solo le righe della
      // strategia eseguita, non i consumi di tentativi indisponibili o sconosciuti.
      const rowsForRun = strategyAllocatedByRunId.get(r.run_id) || []
      for (const rr of rowsForRun) costedAllocatedUsageRows.push(rr)
      if (r.status === 'verified') {
        for (const rr of rowsForRun) costedVerifiedAllocatedUsageRows.push(rr)
      }
    }
    if (r.status === 'verified') {
      verifiedTasks++
      if (re.isFullyCosted) costedVerifiedTasks++
      else if (re.isPartiallyCosted) partiallyCostedVerifiedTasks++
    }
  }

  const wSum = nanoMapToSingleOrNull(totalWorkerNano)
  const rSum = nanoMapToSingleOrNull(totalRecoveryNano)
  const sSum = nanoMapToSingleOrNull(totalSupervisorNano)
  const shSum = nanoMapToSingleOrNull(totalSharedSupervisorNano)
  const kpSum = nanoMapToSingleOrNull(totalKnownPartialNano)
  const csSum = nanoMapToSingleOrNull(totalCostedStrategyNano)
  const uSum = nanoMapToSingleOrNull(totalUnattributedNano)
  const activeSum = nanoMapToSingleOrNull(activeCostNano)
  const concludedKnownSum = nanoMapToSingleOrNull(concludedKnownNano)
  const unavailableSum = nanoMapToSingleOrNull(totalUnavailableAttemptNano)
  const unknownSum = nanoMapToSingleOrNull(totalUnknownAttemptNano)
  const unreconciledSum = nanoMapToSingleOrNull(totalUnreconciledAttemptNano)
  const observedTotalSum = nanoMapToSingleOrNull(totalObservedNano)

  const taskCostCoveragePct = verifiedTasks > 0
    ? Math.round((costedVerifiedTasks / verifiedTasks) * 1000) / 10
    : null
  const verifiedTaskCoveragePct = taskCostCoveragePct
  const attemptCoveragePct = executedAttempts > 0
    ? Math.round((fullyCostedAttempts / executedAttempts) * 1000) / 10
    : null
  // REV11-02: costo osservato e costo effettivo della strategia seguono TUTTE le
  // esecuzioni concluse (verificate, fallite, interrotte), non solo i successi.
  const observedStrategyCost = concludedMixedPerRunCurrency ? null : concludedKnownSum.amount
  const observedStrategyCurrency = concludedMixedPerRunCurrency ? 'MIXED' : concludedKnownSum.currency
  const observedStrategyByCurrency = concludedKnownSum.byCurrency
  const strategyCoveragePct = concludedTasks > 0
    ? Math.round((costedStrategyTasks / concludedTasks) * 1000) / 10
    : null
  const unpricedConcludedRuns = concludedTasks - costedStrategyTasks
  const allConcludedFullyCosted = concludedTasks > 0 && costedStrategyTasks === concludedTasks
  const effectiveStrategyCost = allConcludedFullyCosted && csSum.amount !== null ? csSum.amount : null
  const effectiveStrategyByCurrency = allConcludedFullyCosted ? csSum.byCurrency : null
  const runSingleAmount = map => (map.size === 1 ? nanoToUnits([...map.values()][0]) : null)
  const runByCurrency = map => mapToUnits(map)
  const unavailableTokens = unavailableAttemptUsageRows.reduce((s, u) => s + (u.total_tokens || 0), 0)
  const unknownTokens = unknownAttemptUsageRows.reduce((s, u) => s + (u.total_tokens || 0), 0)
  const unreconciledTokens = unreconciledAttemptUsageRows.reduce((s, u) => s + (u.total_tokens || 0), 0)
  const unattributedTokens = unrelatedRows.reduce((s, u) => s + (u.total_tokens || 0), 0)

  // REV14-07: completa la rappresentazione canonica per run con stato e costi.
  for (const [runId, canon] of canonicalByRun.entries()) {
    const re = runEconById.get(runId)
    if (!re) continue
    canon.status = re.status
    canon.finalStatus = re.status
    canon.isConcluded = re.isConcluded
    canon.strategyTokens = re.strategyTokens
    canon.observedTokens = re.observedTokens
    canon.unavailableAttemptTokens = re.unavailableAttemptTokens
    canon.unknownAttemptTokens = re.unknownAttemptTokens
    canon.unreconciledAttemptTokens = re.unreconciledAttemptTokens
    canon.unavailableAttemptsWithUsage = re.unavailableAttemptsWithUsage
    canon.unknownAttemptsWithUsage = re.unknownAttemptsWithUsage
    canon.costs = {
      workerCost: runSingleAmount(re.workerInitialNano),
      recoveryCost: runSingleAmount(re.workerRecoveryNano),
      supervisorCost: runSingleAmount(re.supervisorNano),
      sharedSupervisorCost: runSingleAmount(re.sharedSupervisorNano),
      knownTotal: re.knownPartialCost,
      effectiveTotal: re.effectiveStrategyCost,
      unavailableAttemptCost: runSingleAmount(re.unavailableAttemptNano),
      unknownAttemptCost: runSingleAmount(re.unknownAttemptNano),
      unreconciledAttemptCost: runSingleAmount(re.unreconciledAttemptNano),
      observedTotal: runSingleAmount(re.observedTotalNano),
      currency: re.currency,
      byCurrency: runByCurrency(re.totalStrategyNano),
      unavailableAttemptByCurrency: runByCurrency(re.unavailableAttemptNano),
      unknownAttemptByCurrency: runByCurrency(re.unknownAttemptNano),
      observedTotalByCurrency: runByCurrency(re.observedTotalNano),
      pricingStatus: re.pricingStatus,
    }
  }

  const taskUnits = [...runEconById.values()].map(re => ({
    runId: re.runId,
    status: re.status,
    attempts: {
      planned: re.plannedAttempts,
      executed: re.executedAttempts,
      unavailable: re.unavailableAttempts,
      unknown: re.unknownAttempts,
      unavailableWithUsage: re.unavailableAttemptsWithUsage,
      unknownWithUsage: re.unknownAttemptsWithUsage,
      withTelemetry: re.attemptsWithTelemetry,
      fullyCosted: re.fullyCostedAttempts,
    },
    costs: {
      worker: runSingleAmount(re.workerInitialNano),
      recovery: runSingleAmount(re.workerRecoveryNano),
      supervisor: runSingleAmount(re.supervisorNano),
      sharedSupervisor: runSingleAmount(re.sharedSupervisorNano),
      knownTotal: re.knownPartialCost,
      executedStrategyCost: re.knownPartialCost,
      observedTotalCost: runSingleAmount(re.observedTotalNano),
      unavailableAttemptCost: runSingleAmount(re.unavailableAttemptNano),
      unavailableAttemptByCurrency: runByCurrency(re.unavailableAttemptNano),
      unknownAttemptCost: runSingleAmount(re.unknownAttemptNano),
      unknownAttemptByCurrency: runByCurrency(re.unknownAttemptNano),
      unreconciledAttemptCost: runSingleAmount(re.unreconciledAttemptNano),
      unreconciledAttemptByCurrency: runByCurrency(re.unreconciledAttemptNano),
      effectiveTotal: re.effectiveStrategyCost,
      currency: re.currency,
      byCurrency: runByCurrency(re.totalStrategyNano),
      observedTotalByCurrency: runByCurrency(re.observedTotalNano),
      pricingStatus: re.pricingStatus,
    },
    tokens: {
      strategy: re.strategyTokens,
      unavailable: re.unavailableAttemptTokens,
      unknown: re.unknownAttemptTokens,
      unreconciled: re.unreconciledAttemptTokens,
      observed: re.observedTokens,
    },
    coverage: {
      requests: re.requestCoveragePct,
      attempts: re.attemptCoveragePct,
      task: re.taskCoveragePct,
    },
  }))

  return {
    workerInitialRows,
    workerRecoveryRows,
    unavailableAttemptUsageRows,
    unknownAttemptUsageRows,
    unreconciledAttemptUsageRows,
    supervisorRows,
    sharedSupervisorRows,
    unrelatedRows,
    attributedUsageRows: allocatedUsageRows,
    allocatedUsageRows,
    strategyAllocatedUsageRows,
    costedAllocatedUsageRows,
    costedVerifiedAllocatedUsageRows,
    taskUnits,
    canonicalByRun,
    attemptEconByKey,
    runEconById,
    sharedSupervisorAllocationMethod: sharedSupervisorRows.length > 0 ? 'equal_split_overlapping_runs' : null,
    breakdown: {
      workerCost: wSum.amount,
      recoveryCost: rSum.amount,
      supervisorCost: sSum.amount,
      sharedSupervisorCost: shSum.amount,
      knownPartialCost: kpSum.amount,
      observedStrategyCost,
      observedStrategyCurrency,
      observedStrategyByCurrency,
      effectiveStrategyCost,
      effectiveStrategyByCurrency,
      strategyCost: observedStrategyCost,
      executedStrategyCost: observedStrategyCost,
      executedStrategyTokens: executedStrategyTokensTotal,
      observedTotalCost: observedTotalSum.amount,
      observedTotalCurrency: observedTotalSum.currency,
      observedTotalByCurrency: observedTotalSum.byCurrency,
      observedTotalTokens: totalObservedTokens,
      unavailableAttemptCost: unavailableSum.amount,
      unavailableAttemptCurrency: unavailableSum.currency,
      unavailableAttemptByCurrency: unavailableSum.byCurrency,
      unavailableAttemptTokens: unavailableTokens,
      unavailableAttemptsWithUsage,
      unknownAttemptCost: unknownSum.amount,
      unknownAttemptCurrency: unknownSum.currency,
      unknownAttemptByCurrency: unknownSum.byCurrency,
      unknownAttemptTokens: unknownTokens,
      unknownAttemptsWithUsage,
      unreconciledAttemptCost: unreconciledSum.amount,
      unreconciledAttemptCurrency: unreconciledSum.currency,
      unreconciledAttemptByCurrency: unreconciledSum.byCurrency,
      unreconciledAttemptTokens: unreconciledTokens,
      unattributedTokens,
      unattributedCost: uSum.amount,
      currency: kpSum.currency || csSum.currency || defaultCur,
      byCurrency: kpSum.byCurrency,
      verifiedTasks,
      costedVerifiedTasks,
      partiallyCostedVerifiedTasks,
      verifiedTaskCoveragePct,
      concludedTasks,
      costedStrategyTasks,
      singleCurrencyCostedTasks,
      multiCurrencyCostedTasks,
      unpricedConcludedRuns,
      strategyCoveragePct,
      plannedAttempts,
      executedAttempts,
      unavailableAttempts,
      unknownAttempts,
      attemptsWithTelemetry,
      fullyCostedAttempts,
      attemptCoveragePct,
      taskCostCoveragePct,
      costCoveragePct: taskCostCoveragePct,
      activeCost: activeSum.amount,
      activeCurrency: activeSum.currency,
      activeByCurrency: activeSum.byCurrency,
      activeTasks,
      activeCostedTasks,
    },
  }
}

// ---------------------------------------------------------------------------
// Ticket V3-07 — risparmio nelle 3 modalità ed efficienza di orchestrazione.
//
// `computeSavingsSummary(records, options)` è una proiezione pura: riceve le
// righe/turni osservati e restituisce, per la modalità richiesta
// (`openai-only`, `hybrid`, `external-only` o `all`), quota OpenAI risparmiata,
// risparmio economico equivalente e metriche di efficienza. Non legge file,
// non contatta provider e non inventa mai un prezzo: i valori mancanti
// restano `null` (mostrabili come "N/D") e le valute diverse non vengono
// mai sommate né convertite automaticamente.
// ---------------------------------------------------------------------------

export const SAVINGS_SUMMARY_SCHEMA_VERSION = 1
export const SAVINGS_SUMMARY_KIND = 'cxo-analytics-savings-summary'
export const NOT_AVAILABLE_LABEL = 'N/D'

export function formatSavingsValue(value, { currency = null, digits = 6 } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return NOT_AVAILABLE_LABEL
  const rounded = Number.isInteger(value)
    ? String(value)
    : value.toFixed(digits).replace(/0+$/, '').replace(/\.$/, '')
  return currency ? `${rounded} ${currency}` : rounded
}

const TURN_WAIT_RE = /wait|attesa|idle|standby|poll/
const TURN_WAIT_STATUSES = new Set(['waiting', 'wait', 'idle', 'standby', 'polling', 'attesa'])
const TURN_RUNNING_ACTIONS = new Set([
  'spawn', 'running', 'active', 'continue', 'correct', 'resume', 'guide', 'replace', 'progress', 'working',
])
const TURN_COMPLETED_ACTIONS = new Set(['verified', 'accepted', 'delivered', 'completed', 'done', 'closed', 'autonomous', 'assisted'])
const TURN_FAILED_ACTIONS = new Set(['failed', 'error', 'unavailable'])
const TURN_BLOCKED_ACTIONS = new Set(['blocked', 'takeover', 'review_rejected', 'stop', 'stopped'])

/**
 * Classe operativa di un turno: root (supervisore/chat principale), coordinator
 * (Coordinatore di fase), reviewer, worker, wait (attesa di ondata senza turni
 * di polling a vuoto) oppure other. Gli alias italiani/inglesi sono accettati.
 */
export function classifyTurnRole(role) {
  const value = typeof role === 'string' ? role.trim().toLowerCase() : ''
  if (!value) return 'other'
  if (TURN_WAIT_RE.test(value)) return 'wait'
  if (value.includes('supervis') || value === 'supervisor' || value.startsWith('root')
      || value.includes('closure') || value.includes('chiusura') || value === 'follow-chat') {
    return 'root'
  }
  if (value.includes('coordinat')) return 'coordinator'
  if (value.includes('review') || value.includes('revisore') || value.includes('verif')) return 'reviewer'
  if (value.includes('worker') || value.includes('foglia') || value.includes('develop')
      || value.includes('implement') || value === 'fix' || value === 'debug') {
    return 'worker'
  }
  return 'other'
}

function turnRoleOf(raw) {
  return raw?.role ?? raw?.turnRole ?? raw?.agentRole ?? raw?.subagentRole ?? raw?.kind ?? null
}

export function isWaitTurn(raw) {
  const status = typeof raw?.status === 'string' ? raw.status.trim().toLowerCase() : null
  if (status !== null && TURN_WAIT_STATUSES.has(status)) return true
  const role = turnRoleOf(raw)
  return typeof role === 'string' && TURN_WAIT_RE.test(role.trim().toLowerCase())
}

/**
 * Stato canonico di un turno a partire dallo stato o dall'azione registrata
 * (`spawn`, `verified`, `blocked`, ...). Mai inventato: senza segnali resta
 * `unknown`.
 */
export function normalizeTurnStatus(status = null, action = null) {
  const s = typeof status === 'string' ? status.trim().toLowerCase() : null
  const a = typeof action === 'string' ? action.trim().toLowerCase() : null
  for (const candidate of [s, a]) {
    if (candidate === null || candidate.length === 0) continue
    if (TURN_RUNNING_ACTIONS.has(candidate)) return 'running'
    if (TURN_COMPLETED_ACTIONS.has(candidate)) return 'completed'
    if (TURN_FAILED_ACTIONS.has(candidate)) return 'failed'
    if (TURN_BLOCKED_ACTIONS.has(candidate)) return 'blocked'
    if (candidate === 'pending' || candidate === 'queued' || candidate === 'draft') return 'pending'
  }
  return 'unknown'
}

const COMPLEXITY_BY_NUMBER = Object.freeze({ 0: 'trivial', 1: 'simple', 2: 'moderate', 3: 'complex' })
const COMPLEXITY_ALIASES = Object.freeze({
  trivial: 'trivial', banale: 'trivial',
  simple: 'simple', semplice: 'simple',
  moderate: 'moderate', moderata: 'moderate', media: 'moderate',
  complex: 'complex', complessa: 'complex',
})

export function normalizeSavingsComplexity(value) {
  if (value === null || value === undefined || value === '') return 'unknown'
  if (typeof value === 'number' && Number.isInteger(value) && Object.hasOwn(COMPLEXITY_BY_NUMBER, value)) {
    return COMPLEXITY_BY_NUMBER[value]
  }
  if (typeof value === 'string') {
    const key = value.trim().toLowerCase()
    if (Object.hasOwn(COMPLEXITY_ALIASES, key)) return COMPLEXITY_ALIASES[key]
    if (/^[0-3]$/.test(key)) return COMPLEXITY_BY_NUMBER[Number(key)]
  }
  return 'unknown'
}

function roundPct(value) {
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : null
}

function normalizeSavingsCurrency(value, fallback = null) {
  return typeof value === 'string' && /^[A-Z]{3}$/.test(value.trim().toUpperCase())
    ? value.trim().toUpperCase()
    : fallback
}

function inferProviderFromModelId(model) {
  const id = typeof model === 'string' ? model : ''
  if (!id) return null
  return id.includes('/') ? id.split('/')[0] : 'openai'
}

function savingsProviderBucket(provider) {
  if (typeof provider !== 'string' || provider.trim().length === 0) return 'unresolved'
  return provider.trim().toLowerCase().startsWith('openai') ? 'openai' : 'external'
}

function firstFinite(...values) {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) return value
  }
  return null
}

function addNano(map, currency, nano) {
  if (typeof currency !== 'string' || currency.length === 0 || !Number.isFinite(nano)) return
  map.set(currency, (map.get(currency) ?? 0) + nano)
}

function normalizeSavingsRecord(raw) {
  const role = turnRoleOf(raw)
  const status = normalizeTurnStatus(raw?.status ?? raw?.state, raw?.action ?? raw?.outcome)
  const roleClass = isWaitTurn(raw) ? 'wait' : classifyTurnRole(role)
  const model = typeof raw?.model === 'string' && raw.model.trim().length > 0 ? raw.model.trim() : null
  const effort = typeof raw?.effort === 'string' && raw.effort.trim().length > 0 ? raw.effort.trim().toLowerCase() : null
  const provider = typeof raw?.provider === 'string' && raw.provider.trim().length > 0
    ? raw.provider.trim()
    : inferProviderFromModelId(model)
  const tokens = firstFinite(raw?.tokens, raw?.total_tokens)
  return {
    raw,
    id: raw?.id ?? raw?.usage_id ?? raw?.run_id ?? null,
    role: typeof role === 'string' ? role : null,
    roleClass,
    status,
    supervision: roleClass === 'root',
    recovery: raw?.recovery === true
      || (Number.isInteger(raw?.attempt) && raw.attempt > 1)
      || /recov|recuper/.test(String(role ?? '').toLowerCase()),
    provider,
    providerBucket: savingsProviderBucket(provider),
    model,
    effort,
    tokens,
    at: raw?.at ?? null,
    complexity: normalizeSavingsComplexity(raw?.complexity),
    phase: raw?.phase ?? raw?.phaseId ?? null,
    worktreeId: raw?.worktreeId ?? null,
    worktreeStatus: raw?.worktreeStatus ?? null,
  }
}

/**
 * Metriche di efficienza dell'orchestrazione (A28): turni per ruolo, rapporto
 * tra coordinamento e lavoro produttivo, distribuzione per complessità,
 * modelli/effort invocati e — se presenti nei turni — metriche di fase e
 * worktree. Conteggi assenti o non deducibili restano separati, mai inventati.
 */
export function computeOrchestrationEfficiency(records = [], options = {}) {
  const turns = { total: 0, root: 0, coordinator: 0, worker: 0, reviewer: 0, wait: 0, other: 0 }
  const byStatus = { running: 0, completed: 0, blocked: 0, failed: 0, pending: 0, unknown: 0 }
  const byComplexity = {}
  const byModelEffort = new Map()
  const phaseMap = new Map()
  const worktreeStatuses = new Map()
  let tokensTotal = 0
  let tokensUnknown = 0

  for (const record of records ?? []) {
    const turn = normalizeSavingsRecord(record)
    turns.total++
    turns[turn.roleClass]++
    byStatus[turn.status] = (byStatus[turn.status] ?? 0) + 1

    const tokens = turn.tokens
    if (tokens === null) tokensUnknown++
    else tokensTotal += tokens

    const complexity = turn.complexity
    if (!byComplexity[complexity]) byComplexity[complexity] = { turns: 0, tokens: 0, tokensKnown: 0 }
    byComplexity[complexity].turns++
    if (tokens !== null) {
      byComplexity[complexity].tokens += tokens
      byComplexity[complexity].tokensKnown++
    }

    const modelKey = `${turn.provider ?? 'unknown'}|${turn.model ?? 'unknown'}|${turn.effort ?? 'N/D'}`
    if (!byModelEffort.has(modelKey)) {
      byModelEffort.set(modelKey, {
        provider: turn.provider ?? 'unknown',
        model: turn.model ?? 'unknown',
        effort: turn.effort ?? 'N/D',
        turns: 0,
        tokens: 0,
        roles: { root: 0, coordinator: 0, worker: 0, reviewer: 0, wait: 0, other: 0 },
      })
    }
    const group = byModelEffort.get(modelKey)
    group.turns++
    group.roles[turn.roleClass]++
    if (tokens !== null) group.tokens += tokens

    if (turn.phase !== null && turn.phase !== undefined) {
      const phaseKey = String(turn.phase)
      if (!phaseMap.has(phaseKey)) {
        phaseMap.set(phaseKey, {
          phase: phaseKey,
          turns: 0,
          tokens: 0,
          tokensKnown: 0,
          rootTurns: 0,
          coordinatorTurns: 0,
          workerTurns: 0,
          reviewerTurns: 0,
          waitTurns: 0,
          otherTurns: 0,
        })
      }
      const phase = phaseMap.get(phaseKey)
      phase.turns++
      phase[`${turn.roleClass}Turns`] = (phase[`${turn.roleClass}Turns`] ?? 0) + 1
      if (tokens !== null) {
        phase.tokens += tokens
        phase.tokensKnown++
      }
    }

    if (typeof turn.worktreeStatus === 'string' && turn.worktreeStatus.trim().length > 0) {
      const status = turn.worktreeStatus.trim().toLowerCase()
      worktreeStatuses.set(status, (worktreeStatuses.get(status) ?? 0) + 1)
    }
  }

  const simpleTurns = (byComplexity.trivial?.turns ?? 0) + (byComplexity.simple?.turns ?? 0)
  const moderateTurns = byComplexity.moderate?.turns ?? 0
  const complexTurns = byComplexity.complex?.turns ?? 0
  const unknownComplexityTurns = byComplexity.unknown?.turns ?? 0
  const productiveTurns = turns.worker + turns.reviewer
  const coordinationTurns = turns.root + turns.coordinator + turns.wait
  const phasesAvailable = phaseMap.size > 0
  const worktreesAvailable = worktreeStatuses.size > 0
  const worktreeStatusKeys = ['active', 'ready', 'merged', 'merge_conflict', 'orphaned', 'cleaned']
  const worktreeByStatus = worktreesAvailable
    ? Object.fromEntries(worktreeStatusKeys.map(key => [key, worktreeStatuses.get(key) ?? 0]))
    : null

  return {
    schemaVersion: SAVINGS_SUMMARY_SCHEMA_VERSION,
    turns: { ...turns },
    rootTurns: turns.root,
    coordinatorTurns: turns.coordinator,
    workerTurns: turns.worker,
    reviewerTurns: turns.reviewer,
    waitTurns: turns.wait,
    otherTurns: turns.other,
    productiveTurns,
    coordinationTurns,
    coordinationToProductiveRatio: productiveTurns > 0
      ? Math.round((coordinationTurns / productiveTurns) * 100) / 100
      : null,
    byStatus,
    tokens: { total: turns.total - tokensUnknown > 0 ? tokensTotal : null, unknownTurns: tokensUnknown },
    distribution: {
      byComplexity: Object.fromEntries(Object.entries(byComplexity).map(([key, cell]) => [
        key,
        { turns: cell.turns, tokens: cell.tokensKnown > 0 ? cell.tokens : null },
      ])),
      simpleVsComplex: {
        totalTurns: turns.total,
        simpleTurns,
        moderateTurns,
        complexTurns,
        unknownTurns: unknownComplexityTurns,
        simplePct: turns.total > 0 ? roundPct((simpleTurns / turns.total) * 100) : null,
        complexPct: turns.total > 0 ? roundPct((complexTurns / turns.total) * 100) : null,
      },
    },
    byModelEffort: [...byModelEffort.values()]
      .sort((a, b) => (b.turns - a.turns) || a.model.localeCompare(b.model) || a.effort.localeCompare(b.effort)),
    phases: {
      available: phasesAvailable,
      items: [...phaseMap.values()]
        .map(phase => ({ ...phase, tokens: phase.tokensKnown > 0 ? phase.tokens : null }))
        .sort((a, b) => a.phase.localeCompare(b.phase)),
    },
    worktrees: {
      available: worktreesAvailable,
      total: worktreesAvailable ? [...worktreeStatuses.values()].reduce((sum, n) => sum + n, 0) : null,
      byStatus: worktreeByStatus,
    },
  }
}

function resolveNowMs(now) {
  if (typeof now === 'number' && Number.isFinite(now)) return now
  if (typeof now === 'string') {
    const parsed = Date.parse(now)
    if (Number.isFinite(parsed)) return parsed
  }
  if (now instanceof Date && Number.isFinite(now.getTime())) return now.getTime()
  return Date.now()
}

function filterRecordsByDays(records, days, nowMs) {
  if (!Number.isFinite(days) || days <= 0) {
    return { records: [...records], filteredOut: 0, withoutTimestamp: 0 }
  }
  const cutoff = nowMs - days * 86400000
  const kept = []
  let filteredOut = 0
  let withoutTimestamp = 0
  for (const record of records) {
    const raw = record?.at
    const parsed = typeof raw === 'number' && Number.isFinite(raw)
      ? raw
      : (typeof raw === 'string' && raw.length > 0 ? Date.parse(raw) : NaN)
    if (!Number.isFinite(parsed)) {
      // Un turno senza data non può essere escluso né incluso con certezza:
      // resta nel perimetro e viene contato a parte.
      withoutTimestamp++
      kept.push(record)
      continue
    }
    if (parsed >= cutoff && parsed <= nowMs) kept.push(record)
    else filteredOut++
  }
  return { records: kept, filteredOut, withoutTimestamp }
}

function priceFromSavingsIndex(pricingIndex, record, { model, effort }) {
  const value = lookupSavingsPrice(pricingIndex, { model, effort })
  if (!value || value.amount === null) return null
  if (record.tokens === null) return null
  const nano = Math.round(Math.round(value.amount * 1e6) * record.tokens)
  if (!Number.isSafeInteger(nano)) return null
  return { nano, currency: normalizeSavingsCurrency(value.currency, pricingIndex?.currency ?? null) }
}

function createSavingsPriceResolver({ pricingIndex, costCtx, baseline }) {
  const resolveBaselineFromIndex = record => (baseline?.model
    ? priceFromSavingsIndex(pricingIndex, record, { model: baseline.model, effort: baseline.effort })
    : null)
  return {
    actualOf(record) {
      if (costCtx) {
        try {
          const priced = costCtx.priceUsage(record.raw)
          if (priced && Number.isFinite(priced.nano)) {
            return {
              nano: priced.nano,
              currency: normalizeSavingsCurrency(priced.currency, pricingIndex?.currency ?? null),
            }
          }
        } catch {
          // Prezzo non disponibile dal contesto: si prova il listino sintetico.
        }
      }
      return priceFromSavingsIndex(pricingIndex, record, { model: record.model, effort: record.effort })
    },
    baselineOf(record) {
      if (costCtx && baseline?.model) {
        try {
          const rule = findPricingRule(costCtx.pricing, {
            provider: baseline.provider,
            model: baseline.model,
            at: record.at ?? undefined,
          })
          const nano = calculateApiEquivalentNanodollars(record.raw, rule)
          if (nano !== null && Number.isFinite(nano)) {
            return {
              nano,
              currency: normalizeSavingsCurrency(rule?.currency ?? costCtx.pricing?.currency, pricingIndex?.currency ?? null),
            }
          }
        } catch {
          // Ricalcolo equivalente non disponibile: si prova il listino sintetico.
        }
      }
      return resolveBaselineFromIndex(record)
    },
  }
}

// Separate totals, with independent coverage for actual and reference prices.
// Never convert missing prices to zero or combine different currencies.
function summarizeAutoReview(rows, prices) {
  const records = rows.map(normalizeSavingsRecord)
  const total = priceOf => {
    const amounts = new Map()
    let priced = 0
    for (const record of records) {
      const price = priceOf(record)
      if (!price) continue
      addNano(amounts, price.currency, price.nano)
      priced++
    }
    return {
      priced,
      byCurrency: Object.fromEntries([...amounts].map(([key, n]) => [key, nanoToUnits(n)])),
    }
  }
  let knownTokens = 0
  let tokensKnownTurns = 0
  let tokensUnknownTurns = 0
  for (const r of records) {
    if (r.tokens !== null) {
      knownTokens += r.tokens
      tokensKnownTurns++
    } else {
      tokensUnknownTurns++
    }
  }
  return {
    model: 'codex-auto-review',
    turns: records.length,
    tokens: tokensKnownTurns > 0 ? knownTokens : null,
    tokensKnownTurns,
    tokensUnknownTurns,
    actual: total(prices.actualOf),
    baseline: total(prices.baselineOf),
  }
}

function savingsMissingKey(record) {
  return `${record.provider ?? 'unknown'}|${record.model ?? 'unknown'}|${record.effort ?? 'N/D'}`
}

const SAVINGS_MODE_LABELS = Object.freeze({
  'openai-only': 'Solo OpenAI',
  hybrid: 'Ibrida',
  'external-only': 'Solo Esterni',
  all: 'Tutte le modalità',
})

function summarizeSavingsMode(records, context, mode) {
  const turns = {
    total: 0, openai: 0, external: 0, unresolved: 0, supervisor: 0, recovery: 0, wait: 0, priced: 0, unpriced: 0,
  }
  const tokens = { total: 0, openai: 0, external: 0, unresolved: 0, priced: 0, unpriced: 0, unknownTurns: 0 }
  const actualByCurrency = new Map()
  const baselineByCurrency = new Map()
  const comparableByCurrency = new Map()
  const missingPrices = new Map()
  const modelGroups = new Map()
  const tier = {
    economy: { efforts: [], turns: 0, tokens: 0, tokensKnown: 0 },
    max: { efforts: [], turns: 0, tokens: 0, tokensKnown: 0 },
  }
  let tierOther = null
  let unknownEffortExternalTurns = 0
  let currencyMismatchTurns = 0
  let missingBaselineTurns = 0
  let complexTurns = 0
  let complexOnTopTurns = 0
  const topModel = context.baseline?.model ?? null

  for (const record of records) {
    turns.total++
    turns[record.providerBucket]++
    if (record.supervision) turns.supervisor++
    if (record.recovery) turns.recovery++
    if (record.roleClass === 'wait') turns.wait++
    if (record.tokens === null) tokens.unknownTurns++
    else {
      tokens.total += record.tokens
      tokens[record.providerBucket] += record.tokens
    }

    const actual = context.prices.actualOf(record)
    const baselinePrice = context.prices.baselineOf(record)
    if (actual !== null) {
      turns.priced++
      if (record.tokens !== null) tokens.priced += record.tokens
      addNano(actualByCurrency, actual.currency, actual.nano)
    } else {
      turns.unpriced++
      if (record.tokens !== null) tokens.unpriced += record.tokens
      const key = savingsMissingKey(record)
      const entry = missingPrices.get(key) ?? {
        provider: record.provider ?? 'unknown',
        model: record.model ?? 'unknown',
        effort: record.effort ?? 'N/D',
        turns: 0,
        tokens: 0,
      }
      entry.turns++
      if (record.tokens !== null) entry.tokens += record.tokens
      missingPrices.set(key, entry)
    }
    if (baselinePrice !== null) addNano(baselineByCurrency, baselinePrice.currency, baselinePrice.nano)

    if (actual !== null && baselinePrice !== null) {
      if (actual.currency !== baselinePrice.currency) {
        currencyMismatchTurns++
      } else {
        const bucket = comparableByCurrency.get(actual.currency) ?? { actualNano: 0, baselineNano: 0, turns: 0 }
        bucket.actualNano += actual.nano
        bucket.baselineNano += baselinePrice.nano
        bucket.turns++
        comparableByCurrency.set(actual.currency, bucket)
      }
    } else if (baselinePrice === null) {
      missingBaselineTurns++
    }

    const modelKey = savingsMissingKey(record)
    if (!modelGroups.has(modelKey)) {
      modelGroups.set(modelKey, {
        provider: record.provider ?? 'unknown',
        model: record.model ?? 'unknown',
        effort: record.effort ?? 'N/D',
        turns: 0,
        tokens: 0,
        tokensKnown: 0,
        pricedTurns: 0,
        costByCurrency: new Map(),
      })
    }
    const group = modelGroups.get(modelKey)
    group.turns++
    if (record.tokens !== null) {
      group.tokens += record.tokens
      group.tokensKnown++
    }
    if (actual !== null) {
      group.pricedTurns++
      addNano(group.costByCurrency, actual.currency, actual.nano)
    }

    if (record.complexity === 'complex') {
      complexTurns++
      if (topModel !== null && record.model === topModel) complexOnTopTurns++
    }

    if (record.providerBucket === 'external') {
      const effort = record.effort
      let target = null
      if (effort === 'low' || effort === 'high') target = tier.economy
      else if (effort === 'max') target = tier.max
      else if (effort !== null) {
        tierOther ??= { efforts: [], turns: 0, tokens: 0, tokensKnown: 0 }
        target = tierOther
      }
      if (target !== null) {
        if (!target.efforts.includes(effort)) target.efforts.push(effort)
        target.turns++
        if (record.tokens !== null) {
          target.tokens += record.tokens
          target.tokensKnown++
        }
      } else {
        unknownEffortExternalTurns++
      }
    }
  }

  const actualCurrencies = [...actualByCurrency.keys()]
  const baselineCurrencies = [...baselineByCurrency.keys()]
  const comparableCurrencies = [...comparableByCurrency.keys()]
  const comparableTotals = comparableCurrencies.reduce((acc, currency) => {
    const bucket = comparableByCurrency.get(currency)
    acc.actualNano += bucket.actualNano
    acc.baselineNano += bucket.baselineNano
    acc.turns += bucket.turns
    return acc
  }, { actualNano: 0, baselineNano: 0, turns: 0 })
  const singleActualCurrency = actualCurrencies.length === 1 ? actualCurrencies[0] : null
  const singleBaselineCurrency = baselineCurrencies.length === 1 ? baselineCurrencies[0] : null
  const singleComparableCurrency = comparableCurrencies.length === 1 ? comparableCurrencies[0] : null
  // Valuta unica sull'intero perimetro valorizzato: solo in questo caso i
  // totali economici possono essere sommati. Valute diverse restano separate
  // in `byCurrency` e non vengono mai convertite.
  const unifiedCurrencies = new Set([...actualCurrencies, ...baselineCurrencies])
  const unifiedCurrency = unifiedCurrencies.size === 1 ? [...unifiedCurrencies][0] : null
  const currency = actualCurrencies.length > 1 || baselineCurrencies.length > 1
    ? 'MIXED'
    : (singleActualCurrency ?? singleBaselineCurrency)
  const currencyMismatch = currencyMismatchTurns > 0
    || actualCurrencies.length > 1
    || baselineCurrencies.length > 1
  const savingsComputable = unifiedCurrency !== null && comparableTotals.turns > 0
  const actualCost = unifiedCurrency !== null && actualByCurrency.has(unifiedCurrency)
    ? nanoToUnits(actualByCurrency.get(unifiedCurrency))
    : null
  const baselineCost = unifiedCurrency !== null && baselineByCurrency.has(unifiedCurrency)
    ? nanoToUnits(baselineByCurrency.get(unifiedCurrency))
    : null
  const comparableActualCost = savingsComputable ? nanoToUnits(comparableTotals.actualNano) : null
  const comparableBaselineCost = savingsComputable ? nanoToUnits(comparableTotals.baselineNano) : null
  const savingsAbsolute = savingsComputable
    ? nanoToUnits(comparableTotals.baselineNano - comparableTotals.actualNano)
    : null
  const savingsPct = savingsAbsolute !== null && comparableTotals.baselineNano > 0
    ? roundPct(((comparableTotals.baselineNano - comparableTotals.actualNano) / comparableTotals.baselineNano) * 100)
    : null
  const quotaOpenAiSavedTurnsPct = turns.total > 0 ? roundPct((turns.external / turns.total) * 100) : null
  const quotaOpenAiSavedTokensPct = tokens.total > 0 ? roundPct((tokens.external / tokens.total) * 100) : null
  const pricedPct = turns.total > 0 ? roundPct((turns.priced / turns.total) * 100) : null
  const pricedTokensPct = tokens.total > 0 ? roundPct((tokens.priced / tokens.total) * 100) : null

  const modePremise = {
    'openai-only': turns.external === 0,
    hybrid: turns.openai > 0 && turns.external > 0,
    'external-only': turns.openai === 0,
  }
  const modeConsistent = Object.hasOwn(modePremise, mode) ? modePremise[mode] : true
  let reason = null
  if (!modeConsistent) {
    reason = `Il perimetro osservato non corrisponde alla modalità ${mode} dichiarata: i conteggi restano quelli reali.`
  } else if (turns.total > 0 && savingsAbsolute === null) {
    reason = currencyMismatch && singleComparableCurrency === null
      ? 'Risparmio non calcolabile: valute incompatibili senza tasso di conversione dichiarato.'
      : 'Risparmio non calcolabile: prezzi correnti o basale mancanti per tutte le richieste confrontabili.'
  }

  const byCurrency = {
    actual: Object.fromEntries([...actualByCurrency.entries()].map(([c, n]) => [c, nanoToUnits(n)])),
    baseline: Object.fromEntries([...baselineByCurrency.entries()].map(([c, n]) => [c, nanoToUnits(n)])),
    comparable: Object.fromEntries(comparableCurrencies.map(currency => {
      const bucket = comparableByCurrency.get(currency)
      return [currency, {
        actual: nanoToUnits(bucket.actualNano),
        baseline: nanoToUnits(bucket.baselineNano),
        savings: nanoToUnits(bucket.baselineNano - bucket.actualNano),
        savingsPct: bucket.baselineNano > 0
          ? roundPct(((bucket.baselineNano - bucket.actualNano) / bucket.baselineNano) * 100)
          : null,
        turns: bucket.turns,
      }]
    })),
  }

  const modelItems = [...modelGroups.values()].map(group => ({
    provider: group.provider,
    model: group.model,
    effort: group.effort,
    turns: group.turns,
    tokens: group.tokensKnown > 0 ? group.tokens : null,
    pricedTurns: group.pricedTurns,
    cost: group.costByCurrency.size === 1 ? nanoToUnits([...group.costByCurrency.values()][0]) : null,
    currency: group.costByCurrency.size === 1 ? [...group.costByCurrency.keys()][0] : (group.costByCurrency.size > 1 ? 'MIXED' : null),
  })).sort((a, b) => (b.turns - a.turns) || a.model.localeCompare(b.model) || a.effort.localeCompare(b.effort))
  const lightModels = topModel === null ? modelItems : modelItems.filter(item => item.model !== topModel)

  const tierBreakdown = turns.external > 0
    ? {
        economy: {
          efforts: [...tier.economy.efforts],
          turns: tier.economy.turns,
          tokens: tier.economy.tokensKnown > 0 ? tier.economy.tokens : null,
        },
        max: {
          efforts: [...tier.max.efforts],
          turns: tier.max.turns,
          tokens: tier.max.tokensKnown > 0 ? tier.max.tokens : null,
        },
        ...(tierOther
          ? { other: { efforts: [...tierOther.efforts], turns: tierOther.turns, tokens: tierOther.tokensKnown > 0 ? tierOther.tokens : null } }
          : {}),
        ...(unknownEffortExternalTurns > 0 ? { unknownEffortTurns: unknownEffortExternalTurns } : {}),
      }
    : null

  const usdAliases = currency === 'USD'
    ? { actualCostUsd: actualCost, baselineCostUsd: baselineCost, savingsUsd: savingsAbsolute }
    : { actualCostUsd: null, baselineCostUsd: null, savingsUsd: null }

  return {
    mode,
    modeLabel: SAVINGS_MODE_LABELS[mode] ?? mode,
    modeConsistent,
    ...(reason ? { reason } : {}),
    currency,
    currencyMismatch,
    comparisonCurrency: singleComparableCurrency,
    turns,
    tokens,
    quota: {
      basis: 'tokens',
      quotaOpenAiSavedPct: quotaOpenAiSavedTokensPct,
      quotaOpenAiSavedTokensPct,
      quotaOpenAiSavedTurnsPct,
      openAiTokensRetainedPct: tokens.total > 0 ? roundPct((tokens.openai / tokens.total) * 100) : null,
    },
    pricedPct,
    pricedTurns: turns.priced,
    unpricedTurns: turns.unpriced,
    totalTurns: turns.total,
    pricedTokensPct,
    quotaOpenAiSavedPct: quotaOpenAiSavedTokensPct,
    quotaOpenAiSavedTokensPct,
    quotaOpenAiSavedTurnsPct,
    actualCost,
    baselineCost,
    savingsAbsolute,
    savingsPct,
    isCostIncrease: savingsAbsolute !== null && savingsAbsolute < 0,
    ...usdAliases,
    comparableTurns: comparableTotals.turns,
    comparableActualCost,
    comparableBaselineCost,
    missingActualPrice: turns.unpriced,
    missingBaselinePrice: missingBaselineTurns,
    currencyMismatchTurns,
    missingPrices: [...missingPrices.values()],
    byCurrency,
    tierBreakdown,
    routing: {
      topModel,
      topModelTurns: topModel === null ? null : modelItems.find(item => item.model === topModel)?.turns ?? 0,
      topModelTokens: topModel === null ? null : modelItems.find(item => item.model === topModel)?.tokens ?? 0,
      lightModels,
      complexTurns,
      complexOnTopTurns,
      complexOnTopPct: complexTurns > 0 ? roundPct((complexOnTopTurns / complexTurns) * 100) : null,
    },
  }
}

export function computeSavingsSummary(records = [], {
  mode = DEFAULT_SAVINGS_MODE,
  baselineKey = DEFAULT_SAVINGS_BASELINE_KEY,
  baseline = null,
  days = null,
  pricing = null,
  costCtx = null,
  now = null,
  generatedAt = null,
} = {}) {
  if (!SAVINGS_MODES.includes(mode)) {
    throw new Error(`Modalità risparmio sconosciuta: ${mode}`)
  }
  const nowMs = resolveNowMs(now)
  const list = Array.isArray(records) ? records : []
  const daysValue = Number.isFinite(Number(days)) && Number(days) > 0 ? Number(days) : null
  const filtered = filterRecordsByDays(list, daysValue, nowMs)
  const reviews = filtered.records.filter(isAutoReview)
  const work = filtered.records.filter(row => !isAutoReview(row))
  const pricingIndex = buildSavingsPricing(pricing)
  let resolvedBaseline
  if (baseline && typeof baseline === 'object') {
    resolvedBaseline = {
      key: baseline.key ?? baselineKey,
      provider: baseline.provider ?? inferProviderFromModelId(baseline.model ?? null),
      model: baseline.model ?? null,
      effort: typeof baseline.effort === 'string' ? baseline.effort.toLowerCase() : (baseline.effort ?? null),
      label: baseline.label ?? (baseline.model ?? String(baselineKey)),
      price: baseline.model ? lookupSavingsPrice(pricingIndex, { model: baseline.model, effort: baseline.effort }) : null,
      available: Boolean(baseline.model),
    }
  } else {
    resolvedBaseline = resolveSavingsBaseline(pricingIndex, baselineKey)
    // Con un contesto costi reale la baseline può non avere un listino
    // sintetico per effort: si risolve dal catalogo dei modelli attivi.
    if (!resolvedBaseline.available && costCtx) {
      const catalogBaseline = getBaselineCatalog(costCtx.pricing)[resolvedBaseline.key]
      if (catalogBaseline && catalogBaseline.model) {
        resolvedBaseline = {
          key: resolvedBaseline.key,
          provider: catalogBaseline.provider ?? inferProviderFromModelId(catalogBaseline.model),
          model: catalogBaseline.model,
          effort: catalogBaseline.effort ?? resolvedBaseline.effort,
          label: catalogBaseline.label ?? resolvedBaseline.key,
          price: lookupSavingsPrice(pricingIndex, {
            model: catalogBaseline.model,
            effort: catalogBaseline.effort ?? resolvedBaseline.effort,
          }),
          available: true,
        }
      }
    }
  }
  const prices = createSavingsPriceResolver({ pricingIndex, costCtx, baseline: resolvedBaseline })
  const common = {
    autoReview: summarizeAutoReview(reviews, prices),
    schemaVersion: SAVINGS_SUMMARY_SCHEMA_VERSION,
    kind: SAVINGS_SUMMARY_KIND,
    generatedAt: generatedAt ?? new Date(nowMs).toISOString(),
    baseline: {
      key: resolvedBaseline.key,
      provider: resolvedBaseline.provider,
      model: resolvedBaseline.model,
      effort: resolvedBaseline.effort,
      label: resolvedBaseline.label,
      price: resolvedBaseline.price ?? null,
      available: resolvedBaseline.available === true,
    },
    filters: {
      baselineKey: resolvedBaseline.key,
      days: daysValue,
      pricingProvided: pricingIndex.provided,
      costContextProvided: Boolean(costCtx),
    },
    records: {
      input: list.length,
      inScope: work.length,
      filteredOut: filtered.filteredOut + reviews.length,
      withoutTimestamp: filtered.withoutTimestamp,
    },
    efficiency: computeOrchestrationEfficiency(work),
    assumptions: [
      'Il listino sintetico esprime un prezzo per 1.000 token; il ricalcolo della baseline usa gli stessi token osservati.',
      'I valori mancanti restano null (N/D) e non vengono mai sostituiti da 0.',
      'Valute diverse restano separate: nessuna somma o conversione automatica senza tasso dichiarato.',
      'Il risparmio economico è un equivalente API: non riduce un canone mensile già pagato.',
    ],
  }
  const context = {
    baseline: resolvedBaseline,
    prices,
  }
  const normalized = work.map(normalizeSavingsRecord)
  const summaries = {}
  for (const candidate of ['openai-only', 'hybrid', 'external-only']) {
    summaries[candidate] = summarizeSavingsMode(normalized, context, candidate)
  }
  const openaiOnly = summarizeSavingsMode(normalized.filter(r => r.providerBucket === 'openai'), context, 'openai-only')
  const externalOnly = summarizeSavingsMode(normalized.filter(r => r.providerBucket === 'external'), context, 'external-only')
  const pickBreakdown = s => ({
    turns: s.turns.total,
    tokens: s.tokens.total,
    actualCost: s.actualCost,
    baselineCost: s.baselineCost,
    comparableActualCost: s.comparableActualCost,
    comparableBaselineCost: s.comparableBaselineCost,
    savingsAbsolute: s.savingsAbsolute,
    savingsPct: s.savingsPct,
    pricedTurns: s.pricedTurns,
    pricedPct: s.pricedPct,
    currency: s.currency,
    byCurrency: s.byCurrency,
  })
  const providerBreakdown = {
    openai: pickBreakdown(openaiOnly),
    external: pickBreakdown(externalOnly),
  }
  if (mode === 'all') {
    return {
      ...common,
      mode: 'all',
      modeLabel: SAVINGS_MODE_LABELS.all,
      currency: actualCurrencyOf(summaries),
      modes: summaries,
      providerBreakdown,
    }
  }
  return { ...common, ...summaries[mode], providerBreakdown }
}

function actualCurrencyOf(summaries) {
  const currencies = new Set()
  for (const summary of Object.values(summaries)) {
    if (summary.currency && summary.currency !== 'MIXED') currencies.add(summary.currency)
    else if (summary.currency === 'MIXED') return 'MIXED'
  }
  return currencies.size === 1 ? [...currencies][0] : (currencies.size > 1 ? 'MIXED' : null)
}
