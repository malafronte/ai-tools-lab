import { modelIdentityKey } from './economics.mjs'
import { sha256Hex } from '../paths.mjs'
import { SMART_EXPORT_COLUMNS } from '../../smart/contracts.mjs'

export function serializeReviews(report, format) {
  if (format === 'reviews.json') return JSON.stringify(report, null, 2)
  const findings = format === 'review-findings.csv'
  const keys = findings
    ? ['campaignId', 'findingId', 'criterionId', 'severity', 'round', 'initial', 'status', 'lateCause', 'reopened', 'attemptCount']
    : ['campaignId', 'projectId', 'state', 'quality', 'pendingRuns', 'startedAt', 'updatedAt', 'reason', 'round',
      'maxRounds', 'openFindings', 'totalMs', 'activeMs', 'campaignCount', 'currency', 'tokens', 'observed', 'coverage', 'complete']
  const rows = report.campaigns.flatMap(c => findings
    ? c.findings.map(t => ({ ...t, campaignId: c.campaignId, attemptCount: t.attempts.length }))
    : (c.costs.length ? c.costs : [{}]).map((cost, i) => ({ ...c, ...cost, campaignCount: i === 0 ? 1 : 0 })))
  return toCsv(rows, keys.map(key => ({ key, label: key })))
}

/**
 * REV13-04: esportazione CSV canonica condivisa tra CLI e server HTTP.
 * Una riga per strategia (ordinaria o mista) e per valuta, con identificativo
 * stabile per evitare doppi conteggi nei fogli di calcolo.
 */

export function sanitizeCsvCell(val) {
  if (val === null || val === undefined) return ''
  let str = String(val)
  // Prevenzione CSV formula injection
  if (/^[=+\-@\t\r]/.test(str)) {
    str = "'" + str
  }
  if (/[",\r\n]/.test(str)) {
    return '"' + str.replaceAll('"', '""') + '"'
  }
  return str
}

export function toCsv(rows, columns) {
  const header = columns.map(c => sanitizeCsvCell(c.label)).join(',')
  const body = rows.map(row => columns.map(c => sanitizeCsvCell(row[c.key])).join(','))
  return [header, ...body].join('\r\n') + '\r\n'
}

export const MODEL_CSV_COLUMNS = [
  { key: 'strategy_id', label: 'strategy_id' },
  { key: 'strategy_type', label: 'strategy_type' },
  { key: 'strategy_key', label: 'strategy_key' },
  { key: 'strategy_path', label: 'strategy_path' },
  { key: 'provider', label: 'provider' },
  { key: 'model', label: 'model' },
  { key: 'effort', label: 'effort' },
  { key: 'stage', label: 'stage' },
  { key: 'currency', label: 'currency' },
  { key: 'observed_cost_total', label: 'observed_cost_total' },
  { key: 'observed_cost_per_success', label: 'observed_cost_per_success' },
  { key: 'effective_cost_total', label: 'effective_cost_total' },
  { key: 'effective_cost_per_success', label: 'effective_cost_per_success' },
  { key: 'observed_strategy_cost', label: 'observed_strategy_cost' },
  { key: 'observed_strategy_cost_per_verified_task', label: 'observed_strategy_cost_per_verified_task' },
  { key: 'effective_strategy_cost', label: 'effective_strategy_cost' },
  { key: 'effective_strategy_cost_per_verified_task', label: 'effective_strategy_cost_per_verified_task' },
  { key: 'observed_strategy_by_currency', label: 'observed_strategy_by_currency' },
  { key: 'effective_strategy_by_currency', label: 'effective_strategy_by_currency' },
  { key: 'observed_cost_per_success_by_currency', label: 'observed_cost_per_success_by_currency' },
  { key: 'effective_cost_per_success_by_currency', label: 'effective_cost_per_success_by_currency' },
  { key: 'strategy_tasks', label: 'strategy_tasks' },
  { key: 'verified_tasks', label: 'verified_tasks' },
  { key: 'costed_verified_tasks', label: 'costed_verified_tasks' },
  { key: 'strategy_concluded_tasks', label: 'strategy_concluded_tasks' },
  { key: 'strategy_costed_concluded_tasks', label: 'strategy_costed_concluded_tasks' },
  { key: 'strategy_coverage_pct', label: 'strategy_coverage_pct' },
  { key: 'verified_task_coverage_pct', label: 'verified_task_coverage_pct' },
  { key: 'strategy_unpriced_concluded_runs', label: 'strategy_unpriced_concluded_runs' },
  { key: 'strategy_single_currency_costed_tasks', label: 'strategy_single_currency_costed_tasks' },
  { key: 'strategy_multi_currency_costed_tasks', label: 'strategy_multi_currency_costed_tasks' },
  { key: 'strategy_tokens', label: 'strategy_tokens' },
  { key: 'strategy_attempts', label: 'strategy_attempts' },
  { key: 'strategy_observed_by_currency', label: 'strategy_observed_by_currency' },
  { key: 'strategy_effective_by_currency', label: 'strategy_effective_by_currency' },
  { key: 'executed_paths', label: 'executed_paths' },
  { key: 'direct_success_count', label: 'direct_success_count' },
  { key: 'recovered_success_count', label: 'recovered_success_count' },
  { key: 'recovery_rate_pct', label: 'recovery_rate_pct' },
  { key: 'planned_path', label: 'planned_path' },
  { key: 'executed_path', label: 'executed_path' },
  { key: 'unavailable_attempts', label: 'unavailable_attempts' },
  { key: 'attempts', label: 'attempts' },
  { key: 'evaluated_attempts', label: 'evaluated_attempts' },
  { key: 'autonomous_pct', label: 'autonomous_pct' },
  { key: 'assisted_pct', label: 'assisted_pct' },
  { key: 'failed_pct', label: 'failed_pct' },
  { key: 'tokens', label: 'tokens' },
  { key: 'api_equivalent', label: 'api_equivalent' },
  { key: 'cost_per_success', label: 'cost_per_success' },
  { key: 'strategy_cost_per_verified_task', label: 'strategy_cost_per_verified_task' },
  { key: 'observed_strategy_currency', label: 'observed_strategy_currency' },
]

function jsonMap(map) {
  if (!map || typeof map !== 'object' || Object.keys(map).length === 0) return null
  return JSON.stringify(map)
}

function currenciesFor(...maps) {
  const set = new Set()
  for (const map of maps) {
    if (map && typeof map === 'object') {
      for (const cur of Object.keys(map)) set.add(cur)
    }
  }
  return [...set]
}

function roundPct(value) {
  return value === null || value === undefined ? null : Math.round(value * 10) / 10
}

function jsonList(list) {
  if (!Array.isArray(list) || list.length === 0) return null
  return JSON.stringify(list)
}

function outcomeColumns({ autonomous = 0, assisted = 0, failed = 0 } = {}) {
  const evaluated = autonomous + assisted + failed
  const pct = count => evaluated ? roundPct(100 * count / evaluated) : null
  return {
    evaluated_attempts: evaluated,
    autonomous_pct: pct(autonomous),
    assisted_pct: pct(assisted),
    failed_pct: pct(failed),
  }
}

export function buildModelCsvRows(modelsData) {
  const rows = []
  const items = Array.isArray(modelsData?.items) ? modelsData.items : []
  const mixedStrategies = Array.isArray(modelsData?.mixedStrategies) ? modelsData.mixedStrategies : []

  for (const item of items) {
    // REV13-04 + REV14-01: esporta solo le aggregazioni strategiche ordinarie
    // con metriche esclusivamente strategiche, senza sovrapposizioni con i
    // consumi individuali dei modelli o con le strategie miste.
    if (item.strategyTasks === null || item.strategyTasks === undefined) continue
    const providers = item.provider || 'unknown'
    const strategyKey = modelIdentityKey(providers, item.model, item.effort)
    const strategyId = `ordinary:${sha256Hex(strategyKey).slice(0, 16)}`
    const strategyPath = `${providers} · ${item.model || 'unknown'} · ${item.effort || 'N/D'}${item.stage && item.stage !== 'initial' ? ` · ${item.stage}` : ''}`
    const strategyObservedByCurrency = item.strategyObservedByCurrency ?? item.observedStrategyByCurrency ?? null
    const strategyEffectiveByCurrency = item.strategyEffectiveByCurrency ?? item.effectiveStrategyByCurrency ?? null
    const strategyObservedPerTaskByCurrency = item.observedStrategyCostPerVerifiedTaskByCurrency ?? null
    const strategyEffectivePerTaskByCurrency = item.effectiveStrategyCostPerVerifiedTaskByCurrency ?? null
    let currencies = currenciesFor(
      strategyObservedByCurrency,
      strategyEffectiveByCurrency,
      strategyObservedPerTaskByCurrency,
      strategyEffectivePerTaskByCurrency,
    )
    if (!currencies.length) {
      const fallback = item.currency && item.currency !== 'MIXED' ? item.currency : null
      if (fallback) currencies = [fallback]
    }
    if (!currencies.length) currencies = ['']
    const strategyTokens = item.strategyTokens ?? null
    const strategyAttempts = item.strategyAttempts ?? null
    const executedPaths = item.strategyExecutedPaths
      ?? (Array.isArray(item.strategyExecutedPath)
        ? [{ path: item.strategyExecutedPath, tasks: item.strategyTasks ?? 0, verified: item.strategyVerifiedTasks ?? 0 }]
        : null)
    for (const cur of currencies) {
      const observedCostTotal = cur ? strategyObservedByCurrency?.[cur] ?? null : null
      const observedCps = cur ? strategyObservedPerTaskByCurrency?.[cur] ?? null : null
      const effectiveCps = cur ? strategyEffectivePerTaskByCurrency?.[cur] ?? null : null
      const observedStrategyCost = observedCostTotal
      const observedStrategyPerTask = observedCps
      const effectiveStrategyCost = cur ? strategyEffectiveByCurrency?.[cur] ?? null : null
      const effectiveStrategyPerTask = effectiveCps
      rows.push({
        strategy_id: strategyId,
        strategy_type: 'ordinary',
        strategy_key: strategyKey,
        strategy_path: strategyPath,
        provider: providers,
        model: item.model || 'unknown',
        effort: item.effort || 'N/D',
        stage: item.stage || '',
        currency: cur,
        observed_cost_total: observedCostTotal,
        observed_cost_per_success: observedCps,
        effective_cost_total: effectiveStrategyCost,
        effective_cost_per_success: effectiveCps,
        observed_strategy_cost: observedStrategyCost,
        observed_strategy_cost_per_verified_task: observedStrategyPerTask,
        effective_strategy_cost: effectiveStrategyCost,
        effective_strategy_cost_per_verified_task: effectiveStrategyPerTask,
        observed_strategy_by_currency: jsonMap(strategyObservedByCurrency),
        effective_strategy_by_currency: jsonMap(strategyEffectiveByCurrency),
        observed_cost_per_success_by_currency: jsonMap(strategyObservedPerTaskByCurrency),
        effective_cost_per_success_by_currency: jsonMap(strategyEffectivePerTaskByCurrency),
        strategy_tasks: item.strategyTasks ?? null,
        verified_tasks: item.strategyVerifiedTasks ?? null,
        costed_verified_tasks: item.strategyCostedTasks ?? null,
        strategy_concluded_tasks: item.strategyConcludedTasks ?? null,
        strategy_costed_concluded_tasks: item.strategyCostedConcludedTasks ?? null,
        strategy_coverage_pct: item.strategyCoveragePct ?? null,
        verified_task_coverage_pct: item.verifiedTaskCoveragePct ?? null,
        strategy_unpriced_concluded_runs: item.unpricedConcludedRuns ?? null,
        strategy_single_currency_costed_tasks: item.strategySingleCurrencyCostedTasks ?? null,
        strategy_multi_currency_costed_tasks: item.strategyMultiCurrencyCostedTasks ?? null,
        strategy_tokens: strategyTokens,
        strategy_attempts: strategyAttempts,
        strategy_observed_by_currency: jsonMap(strategyObservedByCurrency),
        strategy_effective_by_currency: jsonMap(strategyEffectiveByCurrency),
        executed_paths: jsonList(executedPaths),
        direct_success_count: item.strategyDirectSuccessCount ?? null,
        recovered_success_count: item.strategyRecoveredSuccessCount ?? null,
        recovery_rate_pct: item.strategyRecoveryRatePct ?? null,
        planned_path: Array.isArray(item.strategyPlannedPath) ? item.strategyPlannedPath.join(' → ') : '',
        executed_path: Array.isArray(item.strategyExecutedPath) ? item.strategyExecutedPath.join(' → ') : '',
        unavailable_attempts: item.strategyUnavailableAttempts ?? item.unavailableAttempts ?? null,
        attempts: strategyAttempts,
        ...outcomeColumns(item.strategyOutcomes),
        tokens: strategyTokens,
        api_equivalent: observedCostTotal,
        cost_per_success: observedCps,
        strategy_cost_per_verified_task: observedStrategyPerTask,
        observed_strategy_currency: cur || item.observedStrategyCurrency || null,
      })
    }
  }

  for (const ms of mixedStrategies) {
    const steps = Array.isArray(ms.strategySteps) ? ms.strategySteps : []
    const providers = [...new Set(steps.map(s => s.provider || 'unknown'))].join('+') || 'unknown'
    const models = [...new Set(steps.map(s => s.model || 'unknown'))].join(' → ') || 'unknown'
    const efforts = [...new Set(steps.map(s => s.effort || 'N/D'))].join(' → ') || 'N/D'
    const strategyKey = ms.strategyKey || ms.strategyPath || models
    const strategyId = `mixed:${sha256Hex(strategyKey).slice(0, 16)}`
    const observedPerTask = ms.observedStrategyCostPerVerifiedTaskByCurrency || null
    const effectivePerTask = ms.effectiveStrategyCostPerVerifiedTaskByCurrency || null
    let currencies = currenciesFor(
      ms.byCurrency,
      ms.observedStrategyByCurrency,
      ms.effectiveStrategyByCurrency,
      observedPerTask,
      effectivePerTask,
    )
    if (!currencies.length) {
      const fallback = ms.currency && ms.currency !== 'MIXED' ? ms.currency : null
      if (fallback) currencies = [fallback]
    }
    if (!currencies.length) currencies = ['']
    const verifiedTaskCoveragePct = ms.verifiedTasks > 0
      ? roundPct((ms.costedVerifiedTasks / ms.verifiedTasks) * 100)
      : null
    for (const cur of currencies) {
      const observedTotal = cur ? ms.observedStrategyByCurrency?.[cur] ?? null : null
      const effectiveTotal = cur ? ms.effectiveStrategyByCurrency?.[cur] ?? null : null
      const observedCps = cur ? observedPerTask?.[cur] ?? null : null
      const effectiveCps = cur ? effectivePerTask?.[cur] ?? null : null
      rows.push({
        strategy_id: strategyId,
        strategy_type: 'mixed',
        strategy_key: strategyKey,
        strategy_path: ms.strategyPath || '',
        provider: providers,
        model: models,
        effort: efforts,
        stage: 'mixed',
        currency: cur,
        observed_cost_total: observedTotal,
        observed_cost_per_success: observedCps,
        effective_cost_total: effectiveTotal,
        effective_cost_per_success: effectiveCps,
        observed_strategy_cost: observedTotal,
        observed_strategy_cost_per_verified_task: observedCps,
        effective_strategy_cost: effectiveTotal,
        effective_strategy_cost_per_verified_task: effectiveCps,
        observed_strategy_by_currency: jsonMap(ms.observedStrategyByCurrency),
        effective_strategy_by_currency: jsonMap(ms.effectiveStrategyByCurrency),
        observed_cost_per_success_by_currency: jsonMap(observedPerTask),
        effective_cost_per_success_by_currency: jsonMap(effectivePerTask),
        strategy_tasks: ms.tasks ?? null,
        verified_tasks: ms.verifiedTasks ?? null,
        costed_verified_tasks: ms.costedVerifiedTasks ?? null,
        strategy_concluded_tasks: ms.concludedTasks ?? null,
        strategy_costed_concluded_tasks: ms.costedConcludedTasks ?? null,
        strategy_coverage_pct: ms.strategyCoveragePct ?? null,
        verified_task_coverage_pct: verifiedTaskCoveragePct,
        strategy_unpriced_concluded_runs: ms.unpricedConcludedRuns ?? null,
        strategy_single_currency_costed_tasks: ms.singleCurrencyCostedTasks ?? null,
        strategy_multi_currency_costed_tasks: ms.multiCurrencyCostedTasks ?? null,
        strategy_tokens: ms.strategyTokens ?? ms.tokens ?? null,
        strategy_attempts: ms.strategyAttempts ?? ms.attempts ?? ms.tasks ?? null,
        strategy_observed_by_currency: jsonMap(ms.strategyObservedByCurrency ?? ms.observedStrategyByCurrency ?? ms.byCurrency),
        strategy_effective_by_currency: jsonMap(ms.strategyEffectiveByCurrency ?? ms.effectiveStrategyByCurrency ?? null),
        executed_paths: jsonList(ms.executedPaths),
        direct_success_count: ms.directSuccessCount ?? null,
        recovered_success_count: ms.recoveredSuccessCount ?? null,
        recovery_rate_pct: ms.recoveryRatePct ?? null,
        planned_path: Array.isArray(ms.plannedPath) ? ms.plannedPath.join(' → ') : '',
        executed_path: Array.isArray(ms.executedPath) ? ms.executedPath.join(' → ') : '',
        unavailable_attempts: ms.unavailableAttempts ?? null,
        attempts: ms.strategyAttempts ?? ms.attempts ?? ms.tasks ?? null,
        ...outcomeColumns(ms.strategyOutcomes),
        tokens: ms.tokens ?? null,
        api_equivalent: observedTotal,
        cost_per_success: observedCps,
        strategy_cost_per_verified_task: observedCps,
        observed_strategy_currency: cur || ms.currency || null,
      })
    }
  }
  return rows
}

export function exportModelsCsv(modelsData) {
  return toCsv(buildModelCsvRows(modelsData), MODEL_CSV_COLUMNS)
}

export function exportStrategiesCsv(modelsData) {
  return exportModelsCsv(modelsData)
}

// REV14-01: esportazione distinta per le metriche individuali dei modelli
// (performance e consumi individuali, senza aggregazione per strategia).
export const MODEL_METRICS_CSV_COLUMNS = [
  { key: 'provider', label: 'provider' },
  { key: 'model', label: 'model' },
  { key: 'effort', label: 'effort' },
  { key: 'stage', label: 'stage' },
  { key: 'attempts', label: 'attempts' },
  { key: 'autonomous', label: 'autonomous' },
  { key: 'assisted', label: 'assisted' },
  { key: 'failed', label: 'failed' },
  { key: 'verified_attempts', label: 'verified_attempts' },
  { key: 'costed_verified_attempts', label: 'costed_verified_attempts' },
  { key: 'unavailable_attempts', label: 'unavailable_attempts' },
  { key: 'unknown_attempts', label: 'unknown_attempts' },
  { key: 'mixed_attempts', label: 'mixed_attempts' },
  { key: 'mixed_model_attempts', label: 'mixed_model_attempts' },
  { key: 'mixed_effort_attempts', label: 'mixed_effort_attempts' },
  { key: 'cost_coverage_pct', label: 'cost_coverage_pct' },
  { key: 'usage_calls', label: 'usage_calls' },
  { key: 'tokens', label: 'tokens' },
  { key: 'currency', label: 'currency' },
  { key: 'mixed_currencies', label: 'mixed_currencies' },
  { key: 'api_equivalent', label: 'api_equivalent' },
  { key: 'by_currency', label: 'by_currency' },
  { key: 'observed_cost_per_success', label: 'observed_cost_per_success' },
  { key: 'effective_cost_per_success', label: 'effective_cost_per_success' },
  { key: 'observed_cost_per_success_by_currency', label: 'observed_cost_per_success_by_currency' },
  { key: 'effective_cost_per_success_by_currency', label: 'effective_cost_per_success_by_currency' },
  { key: 'satisfaction', label: 'satisfaction' },
  { key: 'satisfaction_samples', label: 'satisfaction_samples' },
]

export function buildModelMetricsCsvRows(modelsData) {
  const rows = []
  const summary = Array.isArray(modelsData?.summaryByModel) ? modelsData.summaryByModel : []
  const items = Array.isArray(modelsData?.items) ? modelsData.items : []
  const source = summary.length > 0 ? summary : items
  for (const item of source) {
    rows.push({
      provider: item.provider || 'unknown',
      model: item.model || 'unknown',
      effort: item.effort || 'N/D',
      stage: item.stage || 'all',
      attempts: item.attempts ?? null,
      autonomous: item.autonomous ?? null,
      assisted: item.assisted ?? null,
      failed: item.failed ?? null,
      verified_attempts: item.verifiedAttempts ?? null,
      costed_verified_attempts: item.costedVerifiedAttempts ?? null,
      unavailable_attempts: item.unavailableAttempts ?? null,
      unknown_attempts: item.unknownAttempts ?? null,
      mixed_attempts: item.mixedAttempts ?? null,
      mixed_model_attempts: item.mixedModelAttempts ?? null,
      mixed_effort_attempts: item.mixedEffortAttempts ?? null,
      cost_coverage_pct: item.costCoveragePct ?? null,
      usage_calls: item.usageCalls ?? null,
      tokens: item.tokens ?? null,
      currency: item.currency || null,
      mixed_currencies: item.mixedCurrencies ?? null,
      api_equivalent: item.apiEquivalent ?? null,
      by_currency: jsonMap(item.byCurrency),
      observed_cost_per_success: item.observedCostPerSuccess ?? item.costPerSuccess ?? null,
      effective_cost_per_success: item.effectiveCostPerSuccess ?? null,
      observed_cost_per_success_by_currency: jsonMap(item.observedCostPerSuccessByCurrency),
      effective_cost_per_success_by_currency: jsonMap(item.effectiveCostPerSuccessByCurrency),
      satisfaction: item.satisfaction ?? null,
      satisfaction_samples: item.satisfactionSamples ?? null,
    })
  }
  return rows
}

export function exportModelMetricsCsv(modelsData) {
  return toCsv(buildModelMetricsCsvRows(modelsData), MODEL_METRICS_CSV_COLUMNS)
}

// SD-10: esportazione CSV della proiezione Smart Delegation.
// Una riga per decisione, colonne canoniche SMART_EXPORT_COLUMNS, valori
// assenti come celle vuote (distinti da zero), numeri negativi conservati e
// celle testuali protette contro l'iniezione di formule.
function smartCsvCell(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  return sanitizeCsvCell(value)
}

export function buildSmartExportRows(projection) {
  const rows = Array.isArray(projection?.rows) ? projection.rows : []
  return rows.map(row => {
    const record = {}
    for (const column of SMART_EXPORT_COLUMNS) {
      if (column === 'reasons') record[column] = JSON.stringify(row.reasons ?? [])
      else if (column === 'provider') record[column] = row.route?.provider ?? null
      else if (column === 'model') record[column] = row.route?.model ?? null
      else if (column === 'effort') record[column] = row.route?.effort ?? null
      else if (column === 'costsByCurrency') record[column] = JSON.stringify(row.costsByCurrency ?? {})
      else record[column] = row[column] ?? null
    }
    return record
  })
}

export function exportSmartCsv(projection) {
  const lines = [SMART_EXPORT_COLUMNS.map(smartCsvCell).join(',')]
  for (const row of buildSmartExportRows(projection)) {
    lines.push(SMART_EXPORT_COLUMNS.map(column => smartCsvCell(row[column])).join(','))
  }
  return lines.join('\r\n') + '\r\n'
}
