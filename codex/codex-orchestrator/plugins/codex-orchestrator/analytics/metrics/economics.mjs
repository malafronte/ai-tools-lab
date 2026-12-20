/**
 * Motore economico condiviso (unica fonte di verità) per attribuzione,
 * finestre temporali, costi per tentativo/strategia, supervisione condivisa
 * ripartita prima dei filtri e copertura economica (richieste, tentativi, task).
 * Riutilizzato da getOverview, getModels, getOrchestration, getCostsView e simulazioni.
 */

import { nanoToUnits } from './costs.mjs'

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
