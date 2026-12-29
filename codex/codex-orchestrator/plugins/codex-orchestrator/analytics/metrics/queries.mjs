import { categories as ENGINE_CATEGORIES } from '../catalog.mjs'
import { computeCoverage } from '../correlation/reconcile.mjs'
import { computeCostSummary, isAutoReview, simulateSavings, getBaselineCatalog, nanoToUnits, findPricingRule, SAVINGS_MODES } from './costs.mjs'
import {
  DEFAULT_STALE_RUN_TIMEOUT_MS,
  resolveRunEndMs,
  isRunStale,
  computeRunEconomics,
  buildStrategyPathSteps,
  formatStrategyPath,
  strategyStepsKey,
  normalizeModelIdentity,
  modelIdentityKey,
  isUnavailableAttempt,
  isExecutedAttempt,
  computeSavingsSummary,
  computeOrchestrationEfficiency,
  formatSavingsValue,
} from './economics.mjs'

export { DEFAULT_STALE_RUN_TIMEOUT_MS }
export {
  computeSavingsSummary,
  computeOrchestrationEfficiency,
  formatSavingsValue,
}

export function wilson95(successes, total) {
  if (!Number.isFinite(total) || total <= 0) return null
  const s = Math.max(0, Math.min(total, successes))
  const z = 1.959963984540054
  const p = s / total
  const denom = 1 + (z * z) / total
  const center = (p + (z * z) / (2 * total)) / denom
  const margin = (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * total)) / total)) / denom
  return {
    rate: Math.round(p * 1000) / 10,
    low: Math.round(Math.max(0, center - margin) * 1000) / 10,
    high: Math.round(Math.min(1, center + margin) * 1000) / 10,
  }
}

export function percentiles(values) {
  const clean = values.filter(v => Number.isFinite(v) && v >= 0).sort((a, b) => a - b)
  const n = clean.length
  if (!n) return { mean: null, p50: null, p95: null, n: 0 }
  const mean = clean.reduce((a, b) => a + b, 0) / n
  const pick = q => clean[Math.min(n - 1, Math.max(0, Math.ceil(q * n) - 1))]
  return {
    mean: Math.round(mean),
    p50: Math.round(pick(0.5)),
    p95: Math.round(pick(0.95)),
    n,
  }
}

export function buildThreadRootMap(db) {
  const rows = db.prepare('SELECT id, parent_thread_id, root_thread_id FROM threads').all()
  const byId = new Map()
  for (const r of rows) byId.set(r.id, r)
  const rootMap = new Map()
  for (const r of rows) {
    let cur = r
    let rootId = r.id
    const seen = new Set([r.id])
    for (let step = 0; step < 8; step++) {
      const nextId = cur.parent_thread_id || (cur.root_thread_id && cur.root_thread_id !== cur.id ? cur.root_thread_id : null)
      if (!nextId || seen.has(nextId)) break
      seen.add(nextId)
      rootId = nextId
      const parent = byId.get(nextId)
      if (!parent) break
      cur = parent
    }
    rootMap.set(r.id, rootId)
  }
  return rootMap
}

export function getAmbiguousWorkerThreadIds(db) {
  const rows = db.prepare(`
    SELECT a.worker_thread_id
    FROM attempts a
    JOIN runs r ON r.run_id = a.run_id
    WHERE a.worker_thread_id IS NOT NULL AND r.thread_id IS NOT NULL
    GROUP BY a.worker_thread_id
    HAVING COUNT(DISTINCT r.thread_id) > 1
  `).all()
  return new Set(rows.map(r => r.worker_thread_id))
}

export function getCanonicalChatUsage(db, rootThreadId, { filters = null } = {}) {
  const rootMap = buildThreadRootMap(db)
  const ambigWorkers = getAmbiguousWorkerThreadIds(db)
  const descendantIds = []
  for (const [tid, rid] of rootMap.entries()) {
    if (rid === rootThreadId && tid !== rootThreadId && !ambigWorkers.has(tid)) descendantIds.push(tid)
  }

  const allUsageRows = filters
    ? queryUsageRows(db, filters)
    : db.prepare("SELECT * FROM usage WHERE source != 'codex-router-cache' AND attribution_status != 'superseded' ORDER BY at ASC, id ASC").all()

  const runRowsForRoot = db.prepare('SELECT run_id FROM runs WHERE thread_id = ?').all(rootThreadId)
  const rootRunIds = new Set(runRowsForRoot.map(r => r.run_id))
  const descSet = new Set(descendantIds)

  const supervisorUsage = []
  const workerUsage = []
  for (const u of allUsageRows) {
    if (u.thread_id === rootThreadId && !ambigWorkers.has(u.thread_id)) {
      supervisorUsage.push(u)
    } else if (u.thread_id && descSet.has(u.thread_id)) {
      workerUsage.push(u)
    } else if (u.run_id && rootRunIds.has(u.run_id)) {
      workerUsage.push(u)
    }
  }
  const workerInitialUsage = workerUsage.filter(u => (u.attempt || 1) <= 1)
  const workerRecoveryUsage = workerUsage.filter(u => (u.attempt || 1) > 1)
  return {
    descendantIds,
    supervisorUsage,
    workerInitialUsage,
    workerRecoveryUsage,
    workerUsage,
    allUsage: [...supervisorUsage, ...workerUsage],
  }
}

function getLastEventAtByRun(db, runIds) {
  const map = new Map()
  if (!runIds || runIds.length === 0) return map
  const rows = db.prepare(
    `SELECT run_id, MAX(at) AS last_at FROM events WHERE run_id IN (${runIds.map(() => '?').join(',')}) GROUP BY run_id`
  ).all(...runIds)
  for (const r of rows) {
    if (r.last_at) map.set(r.run_id, r.last_at)
  }
  return map
}

function getContextRunsForThreads(db, runs) {
  const threadIds = [...new Set(runs.map(r => r.thread_id).filter(Boolean))]
  if (threadIds.length === 0) return { allContextRuns: runs, allContextLastEventByRun: getLastEventAtByRun(db, runs.map(r => r.run_id)) }
  const allContextRuns = db.prepare(
    `SELECT run_id, thread_id, started_at, updated_at, finished_at, status FROM runs WHERE thread_id IN (${threadIds.map(() => '?').join(',')})`
  ).all(...threadIds)
  const allContextLastEventByRun = getLastEventAtByRun(db, allContextRuns.map(r => r.run_id))
  return { allContextRuns, allContextLastEventByRun }
}

export function parseFilters(raw = {}) {
  const isToday = raw.days === 'today'
  const days = !isToday && raw.days !== undefined && raw.days !== '' && Number.isFinite(Number(raw.days))
    ? Math.max(1, Math.min(3650, Math.round(Number(raw.days))))
    : (isToday ? 'today' : null)
  let fromIso = typeof raw.from === 'string' && raw.from ? raw.from : null
  let toIso = typeof raw.to === 'string' && raw.to ? raw.to : null
  if (!fromIso && isToday) {
    const start = new Date()
    start.setHours(0, 0, 0, 0)
    fromIso = start.toISOString()
  } else if (!fromIso && typeof days === 'number') {
    fromIso = new Date(Date.now() - days * 86400 * 1000).toISOString()
  }
  return {
    scope: ['global', 'project', 'thread', 'run'].includes(raw.scope) ? raw.scope : 'global',
    projectId: raw.projectId || raw.project || null,
    threadId: raw.threadId || raw.thread || null,
    runId: raw.runId || raw.run || null,
    days,
    from: fromIso,
    to: toIso,
    comparePrev: raw.comparePrev === true || raw.comparePrev === 'true' || raw.comparePrev === '1',
    source: raw.source || null,
    provider: raw.provider || null,
    model: raw.model || null,
    effort: raw.effort || null,
    role: raw.role || null,
    category: raw.category || null,
    complexity: raw.complexity !== undefined && raw.complexity !== '' ? Number(raw.complexity) : null,
    risk: raw.risk !== undefined && raw.risk !== '' ? Number(raw.risk) : null,
    uncertainty: raw.uncertainty !== undefined && raw.uncertainty !== '' ? Number(raw.uncertainty) : null,
    score: raw.score !== undefined && raw.score !== '' ? Number(raw.score) : null,
    level: raw.level !== undefined && raw.level !== '' ? Number(raw.level) : null,
    setup: raw.setup || null,
    stage: ['initial', 'replacement'].includes(raw.stage) ? raw.stage : null,
    outcome: ['autonomous', 'assisted', 'failed'].includes(raw.outcome) ? raw.outcome : null,
    baseline: raw.baseline || 'astra-medium',
    mode: ['constant_tokens', 'historical_effort', 'per_verified_task'].includes(raw.mode) ? raw.mode : 'constant_tokens',
    // V3-07: modalità del risparmio a 3 viste. Accetta `savingsMode` oppure
    // `mode` quando questo porta un valore delle viste (`openai-only`, ...).
    // Resta null se nessuna vista è richiesta: i chiamanti non pagano il
    // calcolo finché non chiedono esplicitamente il riepilogo.
    savingsMode: SAVINGS_MODES.includes(raw.savingsMode)
      ? raw.savingsMode
      : (SAVINGS_MODES.includes(raw.mode) ? raw.mode : null),
    recMode: ['project', 'global', 'adaptive'].includes(raw.recMode) ? raw.recMode : null,
    metric: raw.metric || 'success',
    minSamples: Number.isInteger(Number(raw.minSamples)) && Number(raw.minSamples) >= 1 ? Number(raw.minSamples) : 10,
    groupWorktrees: raw.groupWorktrees === true || raw.groupWorktrees === 'true',
    tz: raw.tz || 'local',
    timeAxis: ['start', 'finish', 'request'].includes(raw.timeAxis) ? raw.timeAxis : 'start',
    staleTimeoutMs: Number.isFinite(Number(raw.staleTimeoutMs)) && Number(raw.staleTimeoutMs) >= 60000
      ? Number(raw.staleTimeoutMs)
      : DEFAULT_STALE_RUN_TIMEOUT_MS,
  }
}

function buildRunWhere(filters, alias = 'r') {
  const conds = []
  const params = []
  if (filters.scope === 'project' && !filters.projectId) {
    conds.push('1 = 0')
  } else if (filters.projectId) {
    conds.push(`${alias}.project_id = ?`)
    params.push(filters.projectId)
  }
  if (filters.threadId) {
    if (filters.threadId === '__unattributed__') conds.push(`${alias}.thread_id IS NULL`)
    else {
      conds.push(`${alias}.thread_id = ?`)
      params.push(filters.threadId)
    }
  }
  if (filters.runId) {
    conds.push(`${alias}.run_id = ?`)
    params.push(filters.runId)
  }
  const timeCol = filters.timeAxis === 'finish' ? `${alias}.finished_at` : `${alias}.started_at`
  if (filters.from) {
    conds.push(`COALESCE(${timeCol}, ${alias}.updated_at) >= ?`)
    params.push(filters.from)
  }
  if (filters.to) {
    conds.push(`COALESCE(${timeCol}, ${alias}.updated_at) <= ?`)
    params.push(filters.to)
  }
  if (filters.role) { conds.push(`${alias}.role = ?`); params.push(filters.role) }
  if (filters.category) { conds.push(`${alias}.category = ?`); params.push(filters.category) }
  if (Number.isInteger(filters.complexity)) { conds.push(`${alias}.complexity = ?`); params.push(filters.complexity) }
  if (Number.isInteger(filters.risk)) { conds.push(`${alias}.risk = ?`); params.push(filters.risk) }
  if (Number.isInteger(filters.uncertainty)) { conds.push(`${alias}.uncertainty = ?`); params.push(filters.uncertainty) }
  if (Number.isInteger(filters.score)) { conds.push(`${alias}.score = ?`); params.push(filters.score) }
  if (Number.isInteger(filters.level)) { conds.push(`${alias}.effective_level = ?`); params.push(filters.level) }
  if (filters.setup) { conds.push(`${alias}.setup_name = ?`); params.push(filters.setup) }
  return { where: conds.length ? `WHERE ${conds.join(' AND ')}` : '', params }
}

function hasRunLevelFilter(filters) {
  return Boolean(
    filters.role ||
    filters.category ||
    Number.isInteger(filters.complexity) ||
    Number.isInteger(filters.risk) ||
    Number.isInteger(filters.uncertainty) ||
    Number.isInteger(filters.score) ||
    Number.isInteger(filters.level) ||
    filters.setup ||
    filters.stage ||
    filters.outcome
  )
}

function getFilteredRunIds(db, filters) {
  const rw = buildRunWhere(filters, 'r')
  const conds = rw.where ? [rw.where.slice(6)] : []
  const params = [...rw.params]
  if (filters.stage || filters.outcome) {
    const attConds = []
    if (filters.stage) { attConds.push('a.stage = ?'); params.push(filters.stage) }
    if (filters.outcome) { attConds.push('a.outcome = ?'); params.push(filters.outcome) }
    conds.push(`EXISTS (SELECT 1 FROM attempts a WHERE a.run_id = r.run_id AND ${attConds.join(' AND ')})`)
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : ''
  return db.prepare(`SELECT r.run_id FROM runs r ${where}`).all(...params).map(r => r.run_id)
}

function buildUsageWhere(filters, alias = 'u', allowedRunIds = null) {
  const conds = [
    `${alias}.source != 'codex-router-cache'`,
    `${alias}.attribution_status != 'superseded'`,
  ]
  const params = []
  if (filters.scope === 'project' && !filters.projectId) {
    conds.push('1 = 0')
  } else if (filters.projectId) {
    conds.push(`${alias}.project_id = ?`)
    params.push(filters.projectId)
  }
  if (allowedRunIds !== null) {
    if (allowedRunIds.length === 0) {
      conds.push('1 = 0')
    } else {
      conds.push(`${alias}.run_id IN (${allowedRunIds.map(() => '?').join(',')})`)
      params.push(...allowedRunIds)
    }
  }
  if (filters.threadId) {
    if (filters.threadId === '__unattributed__') conds.push(`${alias}.thread_id IS NULL`)
    else {
      conds.push(`${alias}.thread_id = ?`)
      params.push(filters.threadId)
    }
  }
  if (filters.runId) {
    conds.push(`${alias}.run_id = ?`)
    params.push(filters.runId)
  }
  if (filters.from) { conds.push(`${alias}.at >= ?`); params.push(filters.from) }
  if (filters.to) { conds.push(`${alias}.at <= ?`); params.push(filters.to) }
  if (filters.source) { conds.push(`${alias}.source = ?`); params.push(filters.source) }
  if (filters.provider) { conds.push(`${alias}.provider = ?`); params.push(filters.provider) }
  if (filters.model) { conds.push(`${alias}.model = ?`); params.push(filters.model) }
  if (filters.effort) { conds.push(`${alias}.effort = ?`); params.push(filters.effort) }
  return { where: `WHERE ${conds.join(' AND ')}`, params }
}

function buildRunWindowsByThread(runs, { lastEventByRun = null, staleTimeoutMs = DEFAULT_STALE_RUN_TIMEOUT_MS } = {}) {
  const map = new Map()
  for (const r of runs) {
    if (!r.thread_id) continue
    const startMs = r.started_at ? Date.parse(r.started_at) : NaN
    if (!Number.isFinite(startMs)) continue
    // REV5-07: mai Infinity per un run rimasto aperto; chiude alla finestra staleTimeoutMs dall'ultima attività.
    const endMs = resolveRunEndMs(r, lastEventByRun, staleTimeoutMs)
    if (!Number.isFinite(endMs)) continue
    if (!map.has(r.thread_id)) map.set(r.thread_id, [])
    map.get(r.thread_id).push([startMs - 5000, endMs])
  }
  return map
}

function isUsageInRunWindow(u, runWindowsByThread) {
  if (!u?.thread_id || !runWindowsByThread.has(u.thread_id)) return false
  const ts = Date.parse(u.at || '')
  if (!Number.isFinite(ts)) return false
  return runWindowsByThread.get(u.thread_id).some(([s, e]) => ts >= s && ts <= e)
}

function classifyOrchestrationUsage(runs, usageRows, { lastEventByRun = null, staleTimeoutMs = DEFAULT_STALE_RUN_TIMEOUT_MS } = {}) {
  const orchestratedRunIds = new Set(runs.map(r => r.run_id))
  const runWindowsByThread = buildRunWindowsByThread(runs, { lastEventByRun, staleTimeoutMs })
  const workerInitialRows = []
  const workerRecoveryRows = []
  const supervisorRows = []
  const unrelatedRows = []
  for (const u of usageRows) {
    if (u.run_id && orchestratedRunIds.has(u.run_id)) {
      if ((u.attempt || 1) > 1) workerRecoveryRows.push(u)
      else workerInitialRows.push(u)
    } else if (!u.run_id && isUsageInRunWindow(u, runWindowsByThread)) {
      supervisorRows.push(u)
    } else {
      unrelatedRows.push(u)
    }
  }
  return {
    workerInitialRows,
    workerRecoveryRows,
    supervisorRows,
    unrelatedRows,
    attributedUsageRows: [...workerInitialRows, ...workerRecoveryRows, ...supervisorRows],
  }
}

export function queryUsageRows(db, filters) {
  const hasFilter = hasRunLevelFilter(filters)
  if (!hasFilter) {
    const { where, params } = buildUsageWhere(filters, 'u', null)
    return db.prepare(`SELECT u.* FROM usage u ${where} ORDER BY u.at ASC`).all(...params)
  }
  const allowedRunIds = getFilteredRunIds(db, filters)
  if (allowedRunIds.length === 0) return []
  const runRows = db.prepare(`SELECT run_id, thread_id, started_at, updated_at, finished_at FROM runs WHERE run_id IN (${allowedRunIds.map(() => '?').join(',')})`).all(...allowedRunIds)
  const lastEventByRun = getLastEventAtByRun(db, allowedRunIds)
  const runWindows = buildRunWindowsByThread(runRows, { lastEventByRun, staleTimeoutMs: filters.staleTimeoutMs || DEFAULT_STALE_RUN_TIMEOUT_MS })

  const { where: baseWhere, params: baseParams } = buildUsageWhere(filters, 'u', null)
  const candidates = db.prepare(`SELECT u.* FROM usage u ${baseWhere} ORDER BY u.at ASC`).all(...baseParams)
  const runIdSet = new Set(allowedRunIds)
  return candidates.filter(u => (u.run_id && runIdSet.has(u.run_id)) || (!u.run_id && isUsageInRunWindow(u, runWindows)))
}

function queryAttemptRows(db, filters) {
  const rw = buildRunWhere(filters, 'r')
  const conds = rw.where ? [rw.where.slice(6)] : []
  const params = [...rw.params]
  if (filters.provider) { conds.push('a.provider = ?'); params.push(filters.provider) }
  if (filters.model) { conds.push('COALESCE(a.observed_model, a.planned_model) = ?'); params.push(filters.model) }
  if (filters.effort) { conds.push('COALESCE(a.observed_effort, a.planned_effort) = ?'); params.push(filters.effort) }
  if (filters.stage) { conds.push('a.stage = ?'); params.push(filters.stage) }
  if (filters.outcome) { conds.push('a.outcome = ?'); params.push(filters.outcome) }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : ''
  return db.prepare(`
    SELECT
      a.*,
      r.project_id, r.thread_id, r.profile, r.setup_name, r.role, r.category,
      r.complexity, r.risk, r.uncertainty, r.score, r.initial_level, r.effective_level,
      r.started_at AS run_started_at, r.finished_at AS run_finished_at, r.status AS run_status,
      r.total_corrections, r.total_help, r.supervisor_model, r.supervisor_effort
    FROM attempts a
    JOIN runs r ON r.run_id = a.run_id
    ${where}
  `).all(...params)
}

function queryFeedbackRows(db, filters) {
  const conds = []
  const params = []
  if (filters.scope === 'project' && !filters.projectId) {
    conds.push('1 = 0')
  } else if (filters.projectId) {
    conds.push('COALESCE(f.project_id, r.project_id) = ?')
    params.push(filters.projectId)
  }
  if (filters.runId) { conds.push('f.run_id = ?'); params.push(filters.runId) }
  if (filters.from) { conds.push('f.at >= ?'); params.push(filters.from) }
  if (filters.to) { conds.push('f.at <= ?'); params.push(filters.to) }
  if (filters.category) { conds.push('COALESCE(f.category, r.category) = ?'); params.push(filters.category) }
  if (filters.role) { conds.push('COALESCE(f.role, r.role) = ?'); params.push(filters.role) }
  if (filters.model) { conds.push('f.model = ?'); params.push(filters.model) }
  if (filters.effort) { conds.push('f.effort = ?'); params.push(filters.effort) }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : ''
  return db.prepare(`
    SELECT
      f.*,
      r.project_id AS run_project_id,
      r.category AS run_category,
      r.role AS run_role
    FROM feedback_summary f
    LEFT JOIN runs r ON r.run_id = f.run_id
    ${where}
    ORDER BY f.at ASC, f.id ASC
  `).all(...params)
}

export function getOverview(db, filters, costCtx) {
  const rw = buildRunWhere(filters, 'r')
  const runs = db.prepare(`SELECT * FROM runs r ${rw.where}`).all(...rw.params)
  const orchestratedRunIds = new Set(runs.map(r => r.run_id))
  const orchestratedThreadIds = new Set(runs.map(r => r.thread_id).filter(Boolean))
  const attempts = queryAttemptRows(db, filters)
  const usageRows = queryUsageRows(db, filters)
  const lastEventByRun = getLastEventAtByRun(db, runs.map(r => r.run_id))
  const { allContextRuns, allContextLastEventByRun } = getContextRunsForThreads(db, runs)
  const staleTimeoutMs = filters.staleTimeoutMs || DEFAULT_STALE_RUN_TIMEOUT_MS
  const econ = computeRunEconomics({
    runs, attempts, usageRows, lastEventByRun, allContextRuns, allContextLastEventByRun, staleTimeoutMs, costCtx,
  })
  // REV9-02: tutte le aggregazioni usano le quote canoniche della supervisione condivisa.
  const effectiveUsageRows = [...econ.allocatedUsageRows, ...econ.unrelatedRows]

  const evalAttempts = attempts.filter(a => ['autonomous', 'assisted', 'failed'].includes(a.outcome))
  const A = evalAttempts.filter(a => a.outcome === 'autonomous').length
  const S = evalAttempts.filter(a => a.outcome === 'assisted').length
  const F = evalAttempts.filter(a => a.outcome === 'failed').length
  const N = A + S + F

  // Escalation per Task Unit (esclude indisponibilità pura)
  const unitsByRun = new Map()
  for (const a of attempts) {
    if (!unitsByRun.has(a.run_id)) unitsByRun.set(a.run_id, [])
    unitsByRun.get(a.run_id).push(a)
  }
  let escalatedUnits = 0
  let completedUnits = 0
  for (const [, list] of unitsByRun) {
    const hasVerified = list.some(a => a.outcome === 'autonomous' || a.outcome === 'assisted')
    if (hasVerified) completedUnits++
    if (list.some(a => a.stage === 'replacement' && a.outcome !== 'unavailable')) escalatedUnits++
  }

  // REV6-06: distingue esplicitamente conversazioni principali e thread dei subagenti.
  const rootMap = buildThreadRootMap(db)
  const ambigWorkers = getAmbiguousWorkerThreadIds(db)
  const threadRowsAll = db.prepare('SELECT id, parent_thread_id FROM threads').all()
  const knownParentMap = new Map(threadRowsAll.map(t => [t.id, t.parent_thread_id]))
  const workerThreadSet = new Set(
    db.prepare('SELECT DISTINCT worker_thread_id FROM attempts WHERE worker_thread_id IS NOT NULL').all().map(r => r.worker_thread_id)
  )
  const mainThreadIds = new Set()
  const subagentThreadIds = new Set()
  const registerThread = (tid) => {
    if (!tid) return
    const isSub = Boolean(knownParentMap.get(tid)) || workerThreadSet.has(tid) || ambigWorkers.has(tid)
    if (isSub) {
      subagentThreadIds.add(tid)
      const rootId = rootMap.get(tid)
      if (rootId && rootId !== tid && !ambigWorkers.has(rootId) && !workerThreadSet.has(rootId)) {
        mainThreadIds.add(rootId)
      }
    } else {
      mainThreadIds.add(tid)
    }
  }
  for (const r of runs) registerThread(r.thread_id)
  for (const u of usageRows) registerThread(u.thread_id)
  for (const a of attempts) if (a.worker_thread_id) subagentThreadIds.add(a.worker_thread_id)
  const totalThreadsObserved = new Set([...mainThreadIds, ...subagentThreadIds]).size

  let totalTokens = 0
  let cacheInTotal = 0
  let cacheHitTotal = 0
  let rootTokens = 0
  let subagentTokens = 0
  let externalTokens = 0
  let attributedTokensForRatio = 0
  let autoReviewCalls = 0
  let autoReviewTokens = 0
  const activeModelSet = new Set()
  const byDayTokens = new Map()
  const byDayByRole = new Map()
  const byDayOutcomes = new Map()
  const workByModel = new Map()
  for (const u of effectiveUsageRows) {
    const tok = u.total_tokens || 0
    totalTokens += tok
    if (isAutoReview(u)) {
      autoReviewCalls++
      autoReviewTokens += tok
    }
    if (Number.isFinite(u.input_tokens) && u.input_tokens > 0 && Number.isFinite(u.cached_input_tokens)) {
      cacheInTotal += u.input_tokens
      cacheHitTotal += Math.min(u.cached_input_tokens, u.input_tokens)
    }
    const day = (u.at || '').slice(0, 10) || 'sconosciuto'
    byDayTokens.set(day, (byDayTokens.get(day) || 0) + tok)

    const roleBucket = byDayByRole.get(day) || { day, rootTokens: 0, subagentTokens: 0, routerOnlyTokens: 0 }
    if (u.thread_id) {
      const isSub = Boolean(knownParentMap.get(u.thread_id)) || workerThreadSet.has(u.thread_id) || ambigWorkers.has(u.thread_id)
      attributedTokensForRatio += tok
      if (isSub) {
        subagentTokens += tok
        roleBucket.subagentTokens += tok
      } else {
        rootTokens += tok
        roleBucket.rootTokens += tok
      }
    } else {
      roleBucket.routerOnlyTokens += tok
    }
    byDayByRole.set(day, roleBucket)

    if (!isAutoReview(u)) {
      const modelKey = u.model || 'sconosciuto'
      activeModelSet.add(modelKey)
      const prov = (u.provider || (modelKey.includes('/') ? modelKey.split('/')[0] : 'openai')).toLowerCase()
      if (prov !== 'openai' && prov !== 'codex-router') externalTokens += tok
      const wm = workByModel.get(modelKey) || { provider: prov, model: modelKey, calls: 0, tokens: 0, apiEquivNano: 0, priced: 0 }
      wm.calls++
      wm.tokens += tok
      const p = costCtx.priceUsage(u)
      if (p.nano !== null) {
        wm.apiEquivNano += p.nano
        wm.priced++
      }
      workByModel.set(modelKey, wm)
    }
  }

  const delegatedChatIds = new Set()
  for (const r of runs) if (r.thread_id && mainThreadIds.has(r.thread_id)) delegatedChatIds.add(r.thread_id)
  for (const tid of subagentThreadIds) {
    const rootId = rootMap.get(tid)
    if (rootId && rootId !== tid && mainThreadIds.has(rootId)) delegatedChatIds.add(rootId)
  }

  const levelCounts = Array.from({ length: 8 }, (_, lvl) => ({ level: `L${lvl}`, count: 0 }))
  const workShareMap = new Map()
  for (const r of runs) {
    const lvl = r.effective_level ?? r.initial_level ?? r.score
    if (Number.isInteger(lvl) && lvl >= 0 && lvl <= 7) levelCounts[lvl].count++
  }
  for (const a of attempts) {
    const key = a.observed_model || a.planned_model || 'sconosciuto'
    workShareMap.set(key, (workShareMap.get(key) || 0) + 1)
    const day = (a.finished_at || a.run_started_at || '').slice(0, 10)
    if (day && ['autonomous', 'assisted', 'failed'].includes(a.outcome)) {
      const cur = byDayOutcomes.get(day) || { day, autonomous: 0, assisted: 0, failed: 0 }
      cur[a.outcome]++
      byDayOutcomes.set(day, cur)
    }
  }

  const includeGlobalReceipts = filters.scope === 'global' && !filters.projectId && !hasRunLevelFilter(filters)
  const costSummary = computeCostSummary(effectiveUsageRows, costCtx, { includeGlobalReceipts })
  const savings = simulateSavings(effectiveUsageRows, costCtx, filters.baseline)
  const coverage = computeCoverage(db, {
    projectId: filters.projectId,
    scope: filters.scope,
    fromIso: filters.from,
    toIso: filters.to,
  })

  const nonReviewCalls = [...workByModel.values()].reduce((s, w) => s + w.calls, 0)
  const nonReviewTokens = [...workByModel.values()].reduce((s, w) => s + w.tokens, 0)
  const workVsCost = [...workByModel.values()].map(w => ({
    provider: w.provider,
    model: w.model,
    assignments: w.calls,
    calls: w.calls,
    tokens: w.tokens,
    workPct: nonReviewCalls > 0 ? Math.round((w.calls / nonReviewCalls) * 1000) / 10 : 0,
    tokenSharePct: nonReviewTokens > 0 ? Math.round((w.tokens / nonReviewTokens) * 1000) / 10 : 0,
    apiEquiv: w.priced > 0 ? nanoToUnits(w.apiEquivNano) : null,
  })).sort((a, b) => b.tokens - a.tokens || b.calls - a.calls)

  return {
    filters,
    kpis: {
      chatsObserved: mainThreadIds.size,
      mainChatsObserved: mainThreadIds.size,
      delegatedChats: delegatedChatIds.size,
      delegatedChatsPct: mainThreadIds.size > 0 ? Math.round((delegatedChatIds.size / mainThreadIds.size) * 1000) / 10 : null,
      subagentThreadsObserved: subagentThreadIds.size,
      totalThreadsObserved,
      rootTokens,
      subagentTokens,
      delegatedTokensPct: attributedTokensForRatio > 0 ? Math.round((subagentTokens / attributedTokensForRatio) * 1000) / 10 : null,
      externalTokens,
      externalTokensPct: nonReviewTokens > 0 ? Math.round((externalTokens / nonReviewTokens) * 1000) / 10 : null,
      activeModelsCount: activeModelSet.size,
      taskUnitsTotal: runs.length,
      taskUnitsCompleted: completedUnits,
      modelCalls: effectiveUsageRows.length,
      autoReviewCalls,
      autoReviewTokens,
      totalTokens,
      apiEquivalent: costSummary.panels.apiEquivalent.amount,
      savingsAbsolute: savings.savingsAbsolute,
      savingsPct: savings.savingsPct,
      currency: costSummary.currency,
      mixedCurrencies: costSummary.mixedCurrencies,
      byCurrency: costSummary.byCurrency,
      costCoveragePct: econ.breakdown.costCoveragePct,
      strategyCost: econ.breakdown.strategyCost,
      strategyCostPerVerifiedTask: econ.breakdown.costedVerifiedTasks > 0 && econ.breakdown.strategyCost !== null
        ? econ.breakdown.strategyCost / econ.breakdown.costedVerifiedTasks
        : null,
      effectiveStrategyCost: econ.breakdown.effectiveStrategyCost,
      strategyCurrency: econ.breakdown.observedStrategyCurrency,
      strategyByCurrency: econ.breakdown.observedStrategyByCurrency,
      effectiveStrategyByCurrency: econ.breakdown.effectiveStrategyByCurrency,
      strategyCoveragePct: econ.breakdown.strategyCoveragePct,
      unpricedConcludedRuns: econ.breakdown.unpricedConcludedRuns,
      verifiedTaskCoveragePct: econ.breakdown.verifiedTaskCoveragePct,
      autonomousPct: N > 0 ? Math.round((A / N) * 1000) / 10 : null,
      verifiedSuccess: wilson95(A + S, N),
      escalationPct: runs.length > 0 ? Math.round((escalatedUnits / runs.length) * 1000) / 10 : null,
      cacheHitPct: cacheInTotal > 0 ? Math.round((cacheHitTotal / cacheInTotal) * 1000) / 10 : null,
      evaluatedAttempts: N,
    },
    coverage: {
      ...coverage,
      pricedPct: costSummary.panels.apiEquivalent.coveragePct,
    },
    series: {
      dailyTokens: [...byDayTokens.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([day, tokens]) => ({ day, tokens })),
      dailyByRole: [...byDayByRole.values()].sort((a, b) => a.day.localeCompare(b.day)),
      dailyOutcomes: [...byDayOutcomes.values()].sort((a, b) => a.day.localeCompare(b.day)).map(d => {
        const tot = d.autonomous + d.assisted + d.failed
        return { ...d, verifiedPct: tot > 0 ? Math.round(((d.autonomous + d.assisted) / tot) * 1000) / 10 : null }
      }),
      levels: levelCounts,
      byProvider: costSummary.byProvider,
      workVsCost,
    },
    costPanels: costSummary.panels,
    savingsSummary: savings,
    baselines: getBaselineCatalog(costCtx.pricing),
  }
}

export function getChats(db, filters, costCtx) {
  const rootMap = buildThreadRootMap(db)
  const ambigWorkers = getAmbiguousWorkerThreadIds(db)
  const threads = db.prepare(`
    SELECT t.*, p.display_name AS project_name, p.pseudonym AS project_pseudo
    FROM threads t
    LEFT JOIN projects p ON p.id = t.project_id
    WHERE t.parent_thread_id IS NULL
    ORDER BY COALESCE(t.updated_at, t.started_at) DESC
  `).all()

  const rw = buildRunWhere(filters, 'r')
  const runs = db.prepare(`SELECT * FROM runs r ${rw.where}`).all(...rw.params)
  const runRootByRunId = new Map()
  for (const r of runs) {
    if (r.thread_id) runRootByRunId.set(r.run_id, rootMap.get(r.thread_id) || r.thread_id)
  }
  const usageRows = queryUsageRows(db, filters)

  const runsByRoot = new Map()
  let unattributedRuns = 0
  for (const r of runs) {
    if (!r.thread_id) { unattributedRuns++; continue }
    const rootId = rootMap.get(r.thread_id) || r.thread_id
    if (!runsByRoot.has(rootId)) runsByRoot.set(rootId, [])
    runsByRoot.get(rootId).push(r)
  }

  // REV5-01 & REV6-07: aggrega i consumi del supervisore e dei discendenti univoci;
  // separa i consumi irrisolti di worker condivisi tra più genitori in __ambiguous_workers__.
  const usageByRoot = new Map()
  const unattributedUsage = []
  const ambiguousWorkerUsage = []
  for (const u of usageRows) {
    if (!u.thread_id) { unattributedUsage.push(u); continue }
    if (ambigWorkers.has(u.thread_id)) {
      if (u.run_id && runRootByRunId.has(u.run_id)) {
        const rr = runRootByRunId.get(u.run_id)
        if (!usageByRoot.has(rr)) usageByRoot.set(rr, [])
        usageByRoot.get(rr).push(u)
      } else {
        ambiguousWorkerUsage.push(u)
      }
      continue
    }
    const rootId = rootMap.get(u.thread_id) || u.thread_id
    if (!usageByRoot.has(rootId)) usageByRoot.set(rootId, [])
    usageByRoot.get(rootId).push(u)
  }

  const descendantsByRoot = new Map()
  for (const [tid, rid] of rootMap.entries()) {
    if (tid === rid || ambigWorkers.has(tid)) continue
    if (!descendantsByRoot.has(rid)) descendantsByRoot.set(rid, [])
    descendantsByRoot.get(rid).push(tid)
  }

  const items = []
  for (const t of threads) {
    if (ambigWorkers.has(t.id)) continue
    if (filters.projectId && t.project_id !== filters.projectId) continue
    const tRuns = runsByRoot.get(t.id) || []
    const tUsage = usageByRoot.get(t.id) || []
    if (filters.from && (t.updated_at || t.started_at || '') < filters.from && !tRuns.length && !tUsage.length) continue

    const subagentCount = (descendantsByRoot.get(t.id) || []).length
    const models = [...new Set(tUsage.filter(u => !isAutoReview(u) && u.model).map(u => u.model))]
    const supRows = tUsage.filter(u => u.thread_id === t.id)
    const workerRows = tUsage.filter(u => u.thread_id !== t.id)
    const recoveryRows = workerRows.filter(u => (u.attempt || 1) > 1)
    const supervisorTokens = supRows.reduce((acc, u) => acc + (u.total_tokens || 0), 0)
    const workerTokens = workerRows.reduce((acc, u) => acc + (u.total_tokens || 0), 0)
    const recoveryTokens = recoveryRows.reduce((acc, u) => acc + (u.total_tokens || 0), 0)
    const tokens = supervisorTokens + workerTokens

    const costSum = tUsage.length ? computeCostSummary(tUsage, costCtx) : null
    const sav = tUsage.length ? simulateSavings(tUsage, costCtx, filters.baseline) : null
    items.push({
      id: t.id,
      pseudonym: t.pseudonym,
      label: t.custom_label || null,
      projectId: t.project_id,
      projectName: t.project_name || 'N/D',
      source: t.source,
      isOrchestrated: Boolean(t.is_orchestrated || tRuns.length > 0 || subagentCount > 0),
      subagentCount,
      models,
      taskCount: tRuns.length,
      usageCount: tUsage.length,
      supervisorTokens,
      workerTokens,
      recoveryTokens,
      tokens,
      apiEquivalent: costSum ? costSum.panels.apiEquivalent.amount : null,
      currency: costSum ? costSum.currency : (costCtx.pricing.currency || 'USD'),
      mixedCurrencies: costSum ? costSum.mixedCurrencies : false,
      byCurrency: costSum ? costSum.byCurrency : {},
      savingsPct: sav?.savingsPct ?? null,
      startedAt: t.started_at,
      updatedAt: t.updated_at,
    })
  }

  const allCost = computeCostSummary(usageRows, costCtx)
  if (ambiguousWorkerUsage.length > 0) {
    const tokens = ambiguousWorkerUsage.reduce((acc, u) => acc + (u.total_tokens || 0), 0)
    const costSum = computeCostSummary(ambiguousWorkerUsage, costCtx)
    const sav = simulateSavings(ambiguousWorkerUsage, costCtx, filters.baseline)
    items.push({
      id: '__ambiguous_workers__',
      pseudonym: 'Attività worker ambigue',
      label: 'Worker condiviso tra più conversazioni principali',
      projectId: filters.projectId || null,
      projectName: 'Condiviso / ambiguo',
      source: 'codex-native',
      isOrchestrated: true,
      taskCount: 0,
      usageCount: ambiguousWorkerUsage.length,
      supervisorTokens: 0,
      workerTokens: tokens,
      recoveryTokens: 0,
      tokens,
      apiEquivalent: costSum.panels.apiEquivalent.amount,
      currency: costSum.currency,
      mixedCurrencies: costSum.mixedCurrencies,
      byCurrency: costSum.byCurrency,
      savingsPct: sav?.savingsPct ?? null,
      startedAt: null,
      updatedAt: null,
      ambiguous: true,
    })
  }
  if (unattributedRuns > 0 || unattributedUsage.length > 0) {
    const tokens = unattributedUsage.reduce((acc, u) => acc + (u.total_tokens || 0), 0)
    const costSum = unattributedUsage.length ? computeCostSummary(unattributedUsage, costCtx) : null
    const sav = unattributedUsage.length ? simulateSavings(unattributedUsage, costCtx, filters.baseline) : null
    items.push({
      id: '__unattributed__',
      pseudonym: 'Non attribuito a una chat',
      label: 'Attività senza thread_id verificabile',
      projectId: null,
      projectName: 'Installazione / misto',
      source: 'mixed',
      isOrchestrated: false,
      taskCount: unattributedRuns,
      usageCount: unattributedUsage.length,
      supervisorTokens: 0,
      workerTokens: 0,
      recoveryTokens: 0,
      tokens,
      apiEquivalent: costSum ? costSum.panels.apiEquivalent.amount : null,
      currency: costSum ? costSum.currency : allCost.currency,
      mixedCurrencies: costSum ? costSum.mixedCurrencies : false,
      byCurrency: costSum ? costSum.byCurrency : {},
      savingsPct: sav?.savingsPct ?? null,
      startedAt: null,
      updatedAt: null,
      unattributed: true,
    })
  }

  return {
    currency: allCost.currency,
    mixedCurrencies: allCost.mixedCurrencies,
    byCurrency: allCost.byCurrency,
    items,
    total: items.length,
  }
}

export function getChatDetail(db, threadId, costCtx, { filters = null, staleTimeoutMs = DEFAULT_STALE_RUN_TIMEOUT_MS } = {}) {
  if (threadId === '__ambiguous_workers__') {
    const ambigWorkers = [...getAmbiguousWorkerThreadIds(db)]
    const allUsage = filters
      ? queryUsageRows(db, filters)
      : db.prepare("SELECT * FROM usage WHERE source != 'codex-router-cache' AND attribution_status != 'superseded' ORDER BY at DESC").all()
    const ambigSet = new Set(ambigWorkers)
    const usage = allUsage.filter(u => u.thread_id && ambigSet.has(u.thread_id) && !u.run_id)
    const costSum = computeCostSummary(usage, costCtx)
    return {
      thread: { id: '__ambiguous_workers__', pseudonym: 'Attività worker ambigue', ambiguous: true },
      children: [],
      supervisorTotals: { calls: 0, tokens: 0, apiEquivalent: null, currency: costSum.currency, mixedCurrencies: false, byCurrency: {} },
      workerTotals: { calls: usage.length, tokens: usage.reduce((a, u) => a + (u.total_tokens || 0), 0), apiEquivalent: costSum.panels.apiEquivalent.amount, currency: costSum.currency, mixedCurrencies: costSum.mixedCurrencies, byCurrency: costSum.byCurrency },
      recoveryTotals: { calls: 0, tokens: 0, apiEquivalent: null, currency: costSum.currency, mixedCurrencies: false, byCurrency: {} },
      totals: { calls: usage.length, tokens: usage.reduce((a, u) => a + (u.total_tokens || 0), 0), apiEquivalent: costSum.panels.apiEquivalent.amount, currency: costSum.currency, mixedCurrencies: costSum.mixedCurrencies, byCurrency: costSum.byCurrency },
      tree: [],
    }
  }

  if (threadId === '__unattributed__') {
    const rwU = buildRunWhere(filters || {}, 'r')
    const uConds = ['r.thread_id IS NULL', ...(rwU.where ? [rwU.where.slice(6)] : [])]
    const runs = db.prepare(`SELECT * FROM runs r WHERE ${uConds.join(' AND ')} ORDER BY started_at DESC LIMIT 100`).all(...rwU.params)
    const usage = filters
      ? queryUsageRows(db, filters).filter(u => !u.thread_id)
      : db.prepare("SELECT * FROM usage WHERE thread_id IS NULL AND source != 'codex-router-cache' AND attribution_status != 'superseded' ORDER BY at DESC LIMIT 200").all()
    const lastEventByRun = getLastEventAtByRun(db, runs.map(r => r.run_id))
    return {
      thread: { id: '__unattributed__', pseudonym: 'Non attribuito a una chat', unattributed: true },
      runs,
      usageSummary: { count: usage.length, tokens: usage.reduce((a, u) => a + (u.total_tokens || 0), 0) },
      tree: runs.map(r => {
        const stale = isRunStale(r, lastEventByRun, staleTimeoutMs)
        return {
          runId: r.run_id,
          role: r.role,
          category: r.category,
          status: r.status,
          effectiveStatus: stale ? 'stale' : r.status,
          isStale: stale,
          level: r.effective_level,
          attempts: db.prepare('SELECT * FROM attempts WHERE run_id = ? ORDER BY attempt ASC').all(r.run_id),
          events: db.prepare('SELECT * FROM events WHERE run_id = ? ORDER BY rev ASC').all(r.run_id),
        }
      }),
    }
  }

  const thread = db.prepare(`
    SELECT t.*, p.display_name AS project_name
    FROM threads t LEFT JOIN projects p ON p.id = t.project_id
    WHERE t.id = ?
  `).get(threadId)
  if (!thread) return null

  // REV5-02 & REV6-05: propaga i filtri temporali e di progetto anche al dettaglio chat!
  const canonical = getCanonicalChatUsage(db, threadId, { filters })
  const { descendantIds, supervisorUsage, workerUsage, workerRecoveryUsage, allUsage } = canonical
  const childThreads = descendantIds.length
    ? db.prepare(`SELECT * FROM threads WHERE id IN (${descendantIds.map(() => '?').join(',')})`).all(...descendantIds)
    : []
  const rwT = filters ? buildRunWhere({ ...filters, threadId }, 'r') : { where: 'WHERE r.thread_id = ?', params: [threadId] }
  const runs = db.prepare(`SELECT * FROM runs r ${rwT.where} ORDER BY r.started_at ASC`).all(...rwT.params)
  const lastEventByRun = getLastEventAtByRun(db, runs.map(r => r.run_id))

  const tree = runs.map(r => {
    const attempts = db.prepare('SELECT * FROM attempts WHERE run_id = ? ORDER BY attempt ASC').all(r.run_id)
    const events = db.prepare('SELECT * FROM events WHERE run_id = ? ORDER BY rev ASC').all(r.run_id)
    const stale = isRunStale(r, lastEventByRun, staleTimeoutMs)
    return {
      runId: r.run_id,
      role: r.role,
      category: r.category,
      score: r.score,
      level: r.effective_level,
      status: r.status,
      effectiveStatus: stale ? 'stale' : r.status,
      isStale: stale,
      supervisorModel: r.supervisor_model,
      supervisorEffort: r.supervisor_effort,
      startedAt: r.started_at,
      finishedAt: r.finished_at,
      attempts,
      events,
    }
  })

  const threadMetaMap = new Map([[thread.id, thread], ...childThreads.map(c => [c.id, c])])
  const childrenByParent = new Map()
  for (const c of childThreads) {
    const pid = c.parent_thread_id && threadMetaMap.has(c.parent_thread_id) ? c.parent_thread_id : thread.id
    if (!childrenByParent.has(pid)) childrenByParent.set(pid, [])
    childrenByParent.get(pid).push(c.id)
  }
  const usageByThreadId = new Map()
  for (const u of allUsage) {
    if (!u.thread_id) continue
    if (!usageByThreadId.has(u.thread_id)) usageByThreadId.set(u.thread_id, [])
    usageByThreadId.get(u.thread_id).push(u)
  }
  const buildSubagentNode = (tid, depth = 0, visited = new Set()) => {
    if (visited.has(tid)) return null
    visited.add(tid)
    const meta = threadMetaMap.get(tid)
    const tRows = (usageByThreadId.get(tid) || []).filter(u => !isAutoReview(u))
    const byModel = new Map()
    let calls = 0
    let tokens = 0
    let apiNano = 0
    let priced = 0
    let cur = costCtx.pricing.currency || 'USD'
    for (const u of tRows) {
      calls++
      tokens += u.total_tokens || 0
      const p = costCtx.priceUsage(u)
      if (p.nano !== null) {
        apiNano += p.nano
        priced++
        cur = p.currency || cur
      }
      const mk = `${u.provider || 'unknown'}|${u.model || 'unknown'}|${u.effort || 'N/D'}`
      const m = byModel.get(mk) || { provider: u.provider || 'unknown', model: u.model || 'unknown', effort: u.effort || 'N/D', calls: 0, tokens: 0, apiNano: 0, priced: 0 }
      m.calls++
      m.tokens += u.total_tokens || 0
      if (p.nano !== null) { m.apiNano += p.nano; m.priced++ }
      byModel.set(mk, m)
    }
    const childIds = (childrenByParent.get(tid) || []).sort((a, b) => {
      const ta = threadMetaMap.get(a)?.started_at || ''
      const tb = threadMetaMap.get(b)?.started_at || ''
      return ta.localeCompare(tb)
    })
    const children = depth < 4 ? childIds.map(cid => buildSubagentNode(cid, depth + 1, visited)).filter(Boolean) : []
    const roleLabel = depth === 0 ? 'Root' : (depth === 1 ? (children.length ? 'Coordinatore' : 'Subagente') : 'Worker')
    return {
      id: tid,
      pseudonym: meta?.pseudonym || tid.slice(0, 16),
      parentId: depth === 0 ? null : (meta?.parent_thread_id || thread.id),
      depth,
      roleLabel,
      calls,
      tokens,
      apiEquivalent: priced > 0 ? nanoToUnits(apiNano) : null,
      currency: cur,
      startedAt: meta?.started_at || null,
      updatedAt: meta?.updated_at || null,
      models: [...byModel.values()].map(m => ({
        provider: m.provider,
        model: m.model,
        effort: m.effort,
        calls: m.calls,
        tokens: m.tokens,
        apiEquivalent: m.priced > 0 ? nanoToUnits(m.apiNano) : null,
      })).sort((a, b) => b.tokens - a.tokens || b.calls - a.calls),
      children,
    }
  }
  const subagentTree = buildSubagentNode(thread.id, 0)

  const supCost = computeCostSummary(supervisorUsage, costCtx)
  const workCost = computeCostSummary(workerUsage, costCtx)
  const recCost = computeCostSummary(workerRecoveryUsage, costCtx)
  const totCost = computeCostSummary(allUsage, costCtx)

  return {
    thread,
    children: childThreads.map(c => ({ id: c.id, pseudonym: c.pseudonym, source: c.source, startedAt: c.started_at })),
    subagentTree,
    supervisorTotals: {
      calls: supervisorUsage.length,
      tokens: supervisorUsage.reduce((a, u) => a + (u.total_tokens || 0), 0),
      apiEquivalent: supCost.panels.apiEquivalent.amount,
      currency: supCost.currency,
      mixedCurrencies: supCost.mixedCurrencies,
      byCurrency: supCost.byCurrency,
    },
    workerTotals: {
      calls: workerUsage.length,
      tokens: workerUsage.reduce((a, u) => a + (u.total_tokens || 0), 0),
      apiEquivalent: workCost.panels.apiEquivalent.amount,
      currency: workCost.currency,
      mixedCurrencies: workCost.mixedCurrencies,
      byCurrency: workCost.byCurrency,
    },
    recoveryTotals: {
      calls: workerRecoveryUsage.length,
      tokens: workerRecoveryUsage.reduce((a, u) => a + (u.total_tokens || 0), 0),
      apiEquivalent: recCost.panels.apiEquivalent.amount,
      currency: recCost.currency,
      mixedCurrencies: recCost.mixedCurrencies,
      byCurrency: recCost.byCurrency,
    },
    totals: {
      calls: allUsage.length,
      tokens: allUsage.reduce((a, u) => a + (u.total_tokens || 0), 0),
      apiEquivalent: totCost.panels.apiEquivalent.amount,
      currency: totCost.currency,
      mixedCurrencies: totCost.mixedCurrencies,
      byCurrency: totCost.byCurrency,
    },
    tree,
  }
}

export function getProjects(db, filters, costCtx) {
  const projects = db.prepare('SELECT * FROM projects ORDER BY updated_at DESC').all()
  const items = []
  const distinctCurrencies = new Set()
  for (const p of projects) {
    const pFilters = { ...filters, projectId: p.id }
    const rw = buildRunWhere(pFilters, 'r')
    const runs = db.prepare(`SELECT * FROM runs r ${rw.where}`).all(...rw.params)
    const attempts = queryAttemptRows(db, pFilters)
    const usage = queryUsageRows(db, pFilters)
    const lastEventByRun = getLastEventAtByRun(db, runs.map(r => r.run_id))
    const { allContextRuns, allContextLastEventByRun } = getContextRunsForThreads(db, runs)
    const econ = computeRunEconomics({
      runs,
      attempts,
      usageRows: usage,
      lastEventByRun,
      allContextRuns,
      allContextLastEventByRun,
      staleTimeoutMs: filters.staleTimeoutMs || DEFAULT_STALE_RUN_TIMEOUT_MS,
      costCtx,
    })
    const effectiveUsage = [...econ.allocatedUsageRows, ...econ.unrelatedRows]
    const evalAtt = attempts.filter(a => ['autonomous', 'assisted', 'failed'].includes(a.outcome))
    const verified = evalAtt.filter(a => a.outcome === 'autonomous' || a.outcome === 'assisted').length
    const costSum = effectiveUsage.length ? computeCostSummary(effectiveUsage, costCtx) : null
    const savings = effectiveUsage.length ? simulateSavings(effectiveUsage, costCtx, filters.baseline) : null
    const pCurrency = costSum ? costSum.currency : (costCtx.pricing.currency || 'USD')
    if (costSum) {
      for (const cur of Object.keys(costSum.byCurrency || {})) distinctCurrencies.add(cur)
    }
    const setups = [...new Set(runs.map(r => r.setup_name || r.profile).filter(Boolean))]
    const modelsFromUsage = effectiveUsage.filter(u => !isAutoReview(u) && u.model).map(u => u.model)
    const modelsUsed = [...new Set([...modelsFromUsage, ...attempts.map(a => a.observed_model || a.planned_model).filter(Boolean)])]
    const timeCond = filters.from ? ' AND COALESCE(updated_at, started_at) >= ?' : ''
    const timeArgs = filters.from ? [p.id, filters.from] : [p.id]
    const chatCount = db.prepare(`SELECT COUNT(*) AS c FROM threads WHERE project_id = ? AND parent_thread_id IS NULL${timeCond}`).get(...timeArgs).c
    const subagentCount = db.prepare(`SELECT COUNT(*) AS c FROM threads WHERE project_id = ? AND parent_thread_id IS NOT NULL${timeCond}`).get(...timeArgs).c
    items.push({
      id: p.id,
      pseudonym: p.pseudonym,
      rootHashShort: p.root_hash.slice(0, 8),
      displayName: p.display_name,
      kind: p.kind,
      included: Boolean(p.included),
      worktreeGroup: p.worktree_group,
      chatCount,
      subagentCount,
      modelCalls: effectiveUsage.length,
      taskCount: runs.length,
      attemptCount: attempts.length,
      verifiedSuccess: wilson95(verified, evalAtt.length),
      tokens: effectiveUsage.reduce((a, u) => a + (u.total_tokens || 0), 0),
      apiEquivalent: costSum ? costSum.panels.apiEquivalent.amount : null,
      currency: pCurrency,
      mixedCurrencies: costSum ? costSum.mixedCurrencies : false,
      byCurrency: costSum ? costSum.byCurrency : {},
      savingsPct: savings?.savingsPct ?? null,
      setups,
      modelsUsed,
      updatedAt: p.updated_at,
    })
  }
  items.sort((a, b) => (b.tokens - a.tokens) || (b.chatCount - a.chatCount) || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
  const topCurrency = distinctCurrencies.size > 1
    ? 'MIXED'
    : ([...distinctCurrencies][0] || costCtx.pricing.currency || 'USD')
  return { currency: topCurrency, mixedCurrencies: distinctCurrencies.size > 1, items, total: items.length }
}

export function getModels(db, filters, costCtx) {
  const attempts = queryAttemptRows(db, filters)
  const usageRows = queryUsageRows(db, filters)
  const feedbackRows = queryFeedbackRows(db, filters)
  const rw = buildRunWhere(filters, 'r')
  const runs = db.prepare(`SELECT run_id, thread_id, started_at, updated_at, finished_at, status FROM runs r ${rw.where}`).all(...rw.params)
  const helpRows = db.prepare(`
    SELECT e.run_id, e.attempt
    FROM events e
    JOIN runs r ON r.run_id = e.run_id
    ${rw.where ? `${rw.where} AND` : 'WHERE'} e.event_type = 'help' AND e.attempt IS NOT NULL
  `).all(...rw.params)
  const helpByAttempt = new Map()
  for (const event of helpRows) {
    const key = `${event.run_id}#${event.attempt}`
    helpByAttempt.set(key, (helpByAttempt.get(key) ?? 0) + 1)
  }
  const lastEventByRun = getLastEventAtByRun(db, runs.map(r => r.run_id))
  const { allContextRuns, allContextLastEventByRun } = getContextRunsForThreads(db, runs)
  const staleTimeoutMs = filters.staleTimeoutMs || DEFAULT_STALE_RUN_TIMEOUT_MS
  const econ = computeRunEconomics({
    runs, attempts, usageRows, lastEventByRun, allContextRuns, allContextLastEventByRun, staleTimeoutMs, costCtx,
  })
  const effectiveUsageRows = [...econ.allocatedUsageRows, ...econ.unrelatedRows]
  const runStatusById = new Map(runs.map(r => [r.run_id, r.status]))

  const map = new Map()
  const keyOf = (provider, model, effort, stage) => `${modelIdentityKey(provider, model, effort)}|${stage || 'all'}`
  const makeBucket = (provider, model, effort, stage, extra = {}) => ({
    provider: provider || 'unknown',
    model: model || 'unknown',
    effort: effort || 'N/D',
    plannedModel: extra.plannedModel || null,
    observedModel: extra.observedModel || null,
    modelVerified: Boolean(extra.modelVerified),
    attributionSource: extra.attributionSource || 'planned_only',
    stage,
    autonomous: 0,
    assisted: 0,
    failed: 0,
    other: 0,
    unavailableAttempts: 0,
    unknownAttempts: 0,
    mixedAttempts: 0,
    mixedModelAttempts: 0,
    mixedEffortAttempts: 0,
    verifiedAttempts: 0,
    costedVerifiedAttempts: 0,
    costedVerifiedNano: new Map(),
    helpCount: 0,
    escalationCount: 0,
    durations: [],
    ttfts: [],
    tokens: 0,
    inputTokens: 0,
    cachedInputTokens: 0,
    reasoningTokens: 0,
    errorCount: 0,
    retryCount: 0,
    usageCalls: 0,
    apiEquivNano: 0,
    byCurrencyNano: new Map(),
    pricedCalls: 0,
    ratingsWeighted: [],
    explicitRatings: [],
    implicitRatings: [],
  })

  const attemptByKey = new Map()
  const mixedModelsSeenForAttempt = new Set()
  const orderedAttempts = [...attempts].sort((a, b) => {
    const runCmp = String(a.run_id).localeCompare(String(b.run_id))
    if (runCmp !== 0) return runCmp
    return (Number(a.attempt) || 0) - (Number(b.attempt) || 0)
  })
  const ensureBucket = (a, effectiveModel, effectiveEffort) => {
    const k = keyOf(a.provider, effectiveModel, effectiveEffort, a.stage)
    if (!map.has(k)) {
      map.set(k, makeBucket(a.provider, effectiveModel, effectiveEffort, a.stage, {
        plannedModel: a.planned_model,
        observedModel: a.observed_model,
        modelVerified: Boolean(a.observed_model && a.confidence === 'verified'),
        attributionSource: a.attribution_source,
      }))
    }
    return map.get(k)
  }
  for (const a of orderedAttempts) {
    const attKey = `${a.run_id}#${a.attempt}`
    const ae = econ.attemptEconByKey.get(attKey)
    const canon = econ.canonicalByRun.get(a.run_id)
    const attNumber = Number.isInteger(a.attempt) && a.attempt > 0 ? a.attempt : 1
    const unavailable = isUnavailableAttempt(a)
    const executed = isExecutedAttempt(a)
    // REV14-07: la classificazione mista del tentativo arriva dalla
    // rappresentazione canonica condivisa con le raccomandazioni.
    const isMixed = executed && !unavailable && Boolean(canon?.mixedAttemptNumbers?.includes(attNumber))
    const effectiveModel = a.observed_model || a.planned_model || 'unknown'
    const effectiveEffort = a.observed_effort || a.planned_effort || 'N/D'
    attemptByKey.set(attKey, { ...a, effectiveModel, effectiveEffort, isMixed, isUnavailable: unavailable, isExecuted: executed })

    if (unavailable) {
      const row = ensureBucket(a, effectiveModel, effectiveEffort)
      row.other++
      row.unavailableAttempts++
      continue
    }
    if (!executed) {
      const row = ensureBucket(a, effectiveModel, effectiveEffort)
      row.other++
      row.unknownAttempts++
      continue
    }

    if (isMixed) {
      for (const u of (ae?.usageRows || [])) {
        const mp = u.provider || a.provider || 'unknown'
        const mm = u.model || 'unknown'
        const me = u.effort || 'N/D'
        const mk = keyOf(mp, mm, me, a.stage)
        const seenKey = `${attKey}|${mk}`
        if (mixedModelsSeenForAttempt.has(seenKey)) continue
        mixedModelsSeenForAttempt.add(seenKey)
        if (!map.has(mk)) {
          map.set(mk, makeBucket(mp, mm, me, a.stage, {
            plannedModel: a.planned_model,
            observedModel: mm,
            modelVerified: false,
            attributionSource: ae.confidenceKind,
          }))
        }
        const mRow = map.get(mk)
        mRow.mixedAttempts++
        if (ae.isMixedModel) mRow.mixedModelAttempts++
        else if (ae.isMixedEffort) mRow.mixedEffortAttempts++
      }
      continue
    }

    const row = ensureBucket(a, effectiveModel, effectiveEffort)
    if (a.outcome === 'autonomous') row.autonomous++
    else if (a.outcome === 'assisted') row.assisted++
    else if (a.outcome === 'failed') row.failed++
    else row.other++

    if (a.outcome === 'autonomous' || a.outcome === 'assisted') {
      row.verifiedAttempts++
      if (ae?.isFullyCosted) {
        row.costedVerifiedAttempts++
        for (const [cur, nano] of ae.costByCurrencyNano.entries()) {
          row.costedVerifiedNano.set(cur, (row.costedVerifiedNano.get(cur) || 0) + nano)
        }
      }
    }
    // Il totale storico del run non è attribuibile a un singolo modello se
    // esistono più tentativi o modelli: contare solo gli HELP espliciti
    // associati a questo tentativo.
    const helpAtAttempt = helpByAttempt.get(attKey) ?? 0
    if (helpAtAttempt > 0) row.helpCount += helpAtAttempt
    if (a.stage === 'replacement') row.escalationCount++
    if (Number.isFinite(a.duration_ms)) row.durations.push(a.duration_ms)
  }

  // REV12-01 + REV14-07: leader e percorsi arrivano dalla rappresentazione
  // canonica condivisa; i run con tentativi misti restano esclusi dall'ordinario.
  const leaderByRun = new Map()
  for (const [runId, canon] of econ.canonicalByRun.entries()) {
    if (canon.isMixed || !canon.leader) continue
    leaderByRun.set(runId, {
      modelKey: modelIdentityKey(canon.leader.provider, canon.leader.model, canon.leader.effort),
      stage: canon.leader.stage,
    })
  }
  const mixedStrategyRuns = new Map()
  for (const [runId, canon] of econ.canonicalByRun.entries()) {
    if (!canon.isMixed) continue
    const rows = canon.executedRows || []
    const fallback = canon.executedSteps?.[canon.executedSteps.length - 1] || {}
    mixedStrategyRuns.set(runId, {
      rows,
      fallbackModel: fallback.model || 'unknown',
      fallbackEffort: fallback.effort || 'N/D',
      plannedPath: canon.plannedPath || [],
      executedPath: canon.executedPath || [],
      unavailableAttempts: canon.unavailableAttempts || 0,
    })
  }

  const supRowIds = new Set([...econ.supervisorRows, ...econ.sharedSupervisorRows].map(u => u.id))
  // REV7-05: priorità SEMPRE a (provider, model, effort) osservati nella singola richiesta!
  for (const u of effectiveUsageRows) {
    let stage = 'unattributed'
    let effProvider = u.provider || 'unknown'
    let effModel = u.model || 'unknown'
    let effEffort = u.effort || 'N/D'

    if (u.run_id && u.attempt && attemptByKey.has(`${u.run_id}#${u.attempt}`)) {
      const att = attemptByKey.get(`${u.run_id}#${u.attempt}`)
      // REV13-02: un consumo senza un tentativo eseguito certo non entra nelle
      // statistiche economiche del modello/strategia.
      stage = att.isExecuted ? att.stage : 'unattributed'
      effProvider = u.provider || att.provider || 'unknown'
      effModel = u.model || att.observed_model || att.planned_model || 'unknown'
      effEffort = u.effort || att.observed_effort || att.planned_effort || 'N/D'
    } else if (supRowIds.has(u.id)) {
      stage = 'supervisor'
    }

    if (filters.stage && stage !== filters.stage) continue
    const k = keyOf(effProvider, effModel, effEffort, stage)
    if (!map.has(k)) {
      map.set(k, makeBucket(effProvider, effModel, effEffort, stage, {
        attributionSource: stage === 'supervisor' ? 'time_window' : (stage === 'unattributed' ? 'unattributed' : 'usage_linked'),
      }))
    }
    const row = map.get(k)
    row.usageCalls++
    row.tokens += u.total_tokens || 0
    if (Number.isFinite(u.input_tokens) && u.input_tokens > 0) {
      row.inputTokens += u.input_tokens
      if (Number.isFinite(u.cached_input_tokens)) {
        row.cachedInputTokens += Math.min(u.cached_input_tokens, u.input_tokens)
      }
    }
    row.reasoningTokens += u.reasoning_tokens || 0
    if ((Number.isFinite(u.http_status) && u.http_status >= 400) || u.stream_aborted === 1) row.errorCount++
    if (Number.isFinite(u.retries) && u.retries > 0) row.retryCount += u.retries
    if (Number.isFinite(u.duration_ms)) row.durations.push(u.duration_ms)
    if (Number.isFinite(u.first_token_ms)) row.ttfts.push(u.first_token_ms)
    const p = costCtx.priceUsage(u)
    if (p.nano !== null) {
      const cur = p.currency || costCtx.pricing.currency || 'USD'
      row.byCurrencyNano.set(cur, (row.byCurrencyNano.get(cur) || 0) + p.nano)
      row.apiEquivNano += p.nano
      row.pricedCalls++
    }
  }

  // REV7-03 & REV7-04: costo complessivo della strategia dal motore economico condiviso `economics.mjs`
  // (include worker + recovery + supervisor + sharedSupervisor + fallimenti definitivi, senza dimezzamenti).
  // Le percentuali di una strategia usano solo i tentativi dei suoi run.
  function addOutcomes(group, canon) {
    for (const [outcome, count] of Object.entries(canon.outcomes)) {
      group.outcomes[outcome] += count
    }
  }
  const stratByModelKey = new Map()
  for (const [runId, leader] of leaderByRun.entries()) {
    const modelKey = leader.modelKey
    if (!stratByModelKey.has(modelKey)) {
      stratByModelKey.set(modelKey, {
        totalTasks: 0,
        verifiedTasks: 0,
        costedVerifiedTasks: 0,
        concludedTasks: 0,
        costedConcludedTasks: 0,
        singleCurrencyCostedTasks: 0,
        multiCurrencyCostedTasks: 0,
        wNano: new Map(),
        rNano: new Map(),
        sNano: new Map(),
        shNano: new Map(),
        totNano: new Map(),
        verifiedTotNano: new Map(),
        primaryStage: leader.stage,
        plannedPath: [],
        executedPath: [],
        unavailableAttempts: 0,
        tokens: 0,
        attempts: 0,
        unknownAttempts: 0,
        plannedPathsMap: new Map(),
        executedPathsMap: new Map(),
        directSuccessCount: 0,
        recoveredSuccessCount: 0,
        recoveryRatePct: null,
        outcomes: { autonomous: 0, assisted: 0, failed: 0 },
      })
    }
    const st = stratByModelKey.get(modelKey)
    if (leader.stage === 'initial') st.primaryStage = 'initial'
    const canon = econ.canonicalByRun.get(runId)
    const re = econ.runEconById.get(runId)
    if (canon) {
      addOutcomes(st, canon)
      st.unavailableAttempts += canon.unavailableAttempts || 0
      st.unknownAttempts += canon.attempts?.unknown || 0
      const plannedPath = Array.isArray(canon.plannedPath) ? canon.plannedPath : []
      const ppKey = JSON.stringify(plannedPath)
      if (!st.plannedPathsMap.has(ppKey)) st.plannedPathsMap.set(ppKey, { path: plannedPath, tasks: 0 })
      st.plannedPathsMap.get(ppKey).tasks++
      const executedPath = Array.isArray(canon.executedPath) ? canon.executedPath : []
      const epKey = JSON.stringify(executedPath)
      if (!st.executedPathsMap.has(epKey)) st.executedPathsMap.set(epKey, { path: executedPath, tasks: 0, verified: 0 })
      st.executedPathsMap.get(epKey).tasks++
    }
    if (re) {
      st.tokens += re.strategyTokens || 0
      st.attempts += re.executedAttempts || 0
    }
    st.totalTasks++
    const isVerified = runStatusById.get(runId) === 'verified'
    const executedPathForRun = Array.isArray(canon?.executedPath) ? canon.executedPath : []
    if (isVerified) {
      st.verifiedTasks++
      if (canon.hasRecovery) st.recoveredSuccessCount++
      else st.directSuccessCount++
      const ep = st.executedPathsMap.get(JSON.stringify(executedPathForRun))
      if (ep) ep.verified++
    }
    // REV11-02: il costo osservato della strategia somma i costi noti di TUTTE le
    // esecuzioni concluse; il costo effettivo esiste solo se sono tutte valorizzate.
    if (re?.isConcluded) {
      st.concludedTasks++
      for (const [c, n] of re.totalStrategyNano.entries()) {
        st.totNano.set(c, (st.totNano.get(c) || 0) + n)
      }
      if (re.isFullyCosted) {
        st.costedConcludedTasks++
        if (re.isMultiCurrency) st.multiCurrencyCostedTasks++
        else st.singleCurrencyCostedTasks++
        for (const [c, n] of re.workerInitialNano.entries()) st.wNano.set(c, (st.wNano.get(c) || 0) + n)
        for (const [c, n] of re.workerRecoveryNano.entries()) st.rNano.set(c, (st.rNano.get(c) || 0) + n)
        for (const [c, n] of re.supervisorNano.entries()) st.sNano.set(c, (st.sNano.get(c) || 0) + n)
        for (const [c, n] of re.sharedSupervisorNano.entries()) st.shNano.set(c, (st.shNano.get(c) || 0) + n)
        if (isVerified) {
          st.costedVerifiedTasks++
          for (const [c, n] of re.totalStrategyNano.entries()) st.verifiedTotNano.set(c, (st.verifiedTotNano.get(c) || 0) + n)
        }
      }
    }
  }
  // REV14-05: la distribuzione dei percorsi effettivi è indipendente
  // dall'ordine di arrivo delle esecuzioni (ordinamento stabile e deterministico).
  for (const st of stratByModelKey.values()) {
    st.executedPaths = [...st.executedPathsMap.values()]
      .map(e => ({ path: e.path, tasks: e.tasks, verified: e.verified }))
      .sort((a, b) => (b.tasks - a.tasks) || JSON.stringify(a.path).localeCompare(JSON.stringify(b.path)))
    st.executedPath = st.executedPaths[0]?.path || []
    const plannedDist = [...st.plannedPathsMap.values()]
      .sort((a, b) => (b.tasks - a.tasks) || JSON.stringify(a.path).localeCompare(JSON.stringify(b.path)))
    st.plannedPath = plannedDist[0]?.path || []
    st.recoveryRatePct = st.verifiedTasks > 0
      ? Math.round((st.recoveredSuccessCount / st.verifiedTasks) * 1000) / 10
      : null
  }

  // REV9-06, REV10-05 & REV11-04: i percorsi misti sono strategie autonome con
  // identità strutturata (provider + modello + effort), indipendente dall'etichetta.
  const mixedRunStrategies = new Map()
  for (const [runId, info] of mixedStrategyRuns.entries()) {
    const orderedRows = [...info.rows].sort((a, b) => {
      const attA = Number.isInteger(a.attempt) ? a.attempt : 1
      const attB = Number.isInteger(b.attempt) ? b.attempt : 1
      if (attA !== attB) return attA - attB
      return String(a.at || '').localeCompare(String(b.at || '')) || String(a.id || '').localeCompare(String(b.id || ''))
    })
    const steps = buildStrategyPathSteps(orderedRows)
    const strategyPath = formatStrategyPath(steps) || `${info.fallbackModel} ${info.fallbackEffort}`
    const strategySteps = steps.map(s => {
      const first = orderedRows.find(r => r.provider === s.provider && r.model === s.model && r.effort === s.effort)
      const regime = costCtx.subByProvider?.get(s.provider)?.regime || null
      const rule = first ? findPricingRule(costCtx.pricing, { provider: s.provider, model: s.model, at: first.at }) : null
      return {
        provider: s.provider,
        model: s.model,
        effort: s.effort,
        accessChannel: regime || rule?.access_channel || null,
      }
    })
    mixedRunStrategies.set(runId, {
      strategyKey: strategyStepsKey(strategySteps),
      strategyPath,
      strategySteps,
      plannedPath: info.plannedPath || [],
      executedPath: info.executedPath || [],
      unavailableAttempts: info.unavailableAttempts || 0,
    })
  }
  const mixedStrategyMap = new Map()
  for (const [runId, info] of mixedRunStrategies.entries()) {
    if (!mixedStrategyMap.has(info.strategyKey)) {
      mixedStrategyMap.set(info.strategyKey, {
        strategyKey: info.strategyKey,
        strategyPath: info.strategyPath,
        strategySteps: info.strategySteps,
        plannedPath: info.plannedPath,
        executedPath: info.executedPath,
        unavailableAttempts: 0,
        tasks: 0,
        verifiedTasks: 0,
        failedTasks: 0,
        stoppedTasks: 0,
        costedVerifiedTasks: 0,
        concludedTasks: 0,
        costedConcludedTasks: 0,
        singleCurrencyCostedTasks: 0,
        multiCurrencyCostedTasks: 0,
        tokens: 0,
        attempts: 0,
        unknownAttempts: 0,
        plannedPathsMap: new Map(),
        directSuccessCount: 0,
        recoveredSuccessCount: 0,
        recoveryRatePct: null,
        outcomes: { autonomous: 0, assisted: 0, failed: 0 },
        byCurrencyNano: new Map(),
      })
    }
    const ms = mixedStrategyMap.get(info.strategyKey)
    ms.tasks++
    ms.unavailableAttempts += info.unavailableAttempts || 0
    const re = econ.runEconById.get(runId)
    const canon = econ.canonicalByRun.get(runId)
    addOutcomes(ms, canon)
    ms.unknownAttempts += canon?.attempts?.unknown || 0
    ms.attempts += re?.executedAttempts || 0
    const plannedPath = Array.isArray(canon?.plannedPath) ? canon.plannedPath : []
    const ppKey = JSON.stringify(plannedPath)
    if (!ms.plannedPathsMap.has(ppKey)) ms.plannedPathsMap.set(ppKey, { path: plannedPath, tasks: 0 })
    ms.plannedPathsMap.get(ppKey).tasks++
    const isVerified = runStatusById.get(runId) === 'verified'
    const runStatus = runStatusById.get(runId)
    ms.tokens += re?.strategyTokens || 0
    if (isVerified) {
      ms.verifiedTasks++
      if (canon.hasRecovery) ms.recoveredSuccessCount++
      else ms.directSuccessCount++
    }
    else if (runStatus === 'failed') ms.failedTasks++
    else if (runStatus === 'stopped') ms.stoppedTasks++
    if (re?.isConcluded) {
      ms.concludedTasks++
      for (const [c, n] of re.totalStrategyNano.entries()) {
        ms.byCurrencyNano.set(c, (ms.byCurrencyNano.get(c) || 0) + n)
      }
      if (re.isFullyCosted) {
        ms.costedConcludedTasks++
        if (re.isMultiCurrency) ms.multiCurrencyCostedTasks++
        else ms.singleCurrencyCostedTasks++
        if (isVerified) ms.costedVerifiedTasks++
      }
    }
  }
  const mixedGroupList = [...mixedStrategyMap.values()]
  for (const ms of mixedGroupList) {
    const plannedDist = [...ms.plannedPathsMap.values()]
      .sort((a, b) => (b.tasks - a.tasks) || JSON.stringify(a.path).localeCompare(JSON.stringify(b.path)))
    ms.plannedPath = plannedDist[0]?.path || ms.plannedPath || []
    ms.recoveryRatePct = ms.verifiedTasks > 0
      ? Math.round((ms.recoveredSuccessCount / ms.verifiedTasks) * 1000) / 10
      : null
  }
  mixedGroupList.sort((a, b) => String(a.strategyKey).localeCompare(String(b.strategyKey)))
  const mixedLabelCounts = new Map()
  for (const ms of mixedGroupList) mixedLabelCounts.set(ms.strategyPath, (mixedLabelCounts.get(ms.strategyPath) || 0) + 1)
  for (const ms of mixedGroupList) {
    if ((mixedLabelCounts.get(ms.strategyPath) || 0) > 1) {
      // Etichette compatte identiche per percorsi con provider diversi:
      // aggiungi il provider per distinguerli.
      ms.strategyPath = formatStrategyPath(ms.strategySteps, { includeProvider: true }) || ms.strategyPath
    }
  }
  const mixedStrategies = mixedGroupList.map(ms => {
    const byCurrency = Object.fromEntries([...ms.byCurrencyNano.entries()].map(([c, n]) => [c, nanoToUnits(n)]))
    const perTaskByCurrency = ms.costedVerifiedTasks > 0
      ? Object.fromEntries([...ms.byCurrencyNano.entries()].map(([c, n]) => [c, nanoToUnits(n) / ms.costedVerifiedTasks]))
      : null
    const currency = ms.byCurrencyNano.size === 1
      ? [...ms.byCurrencyNano.keys()][0]
      : (ms.byCurrencyNano.size > 1 ? 'MIXED' : (costCtx.pricing.currency || 'USD'))
    const totalCost = ms.byCurrencyNano.size === 1 ? nanoToUnits([...ms.byCurrencyNano.values()][0]) : null
    const observedPerTask = totalCost !== null && ms.costedVerifiedTasks > 0
      ? totalCost / ms.costedVerifiedTasks
      : null
    const strategyCoveragePct = ms.concludedTasks > 0
      ? Math.round((ms.costedConcludedTasks / ms.concludedTasks) * 1000) / 10
      : null
    const unpricedConcludedRuns = ms.concludedTasks - ms.costedConcludedTasks
    const allConcludedCosted = ms.concludedTasks > 0 && ms.costedConcludedTasks === ms.concludedTasks
    const effectivePerTask = observedPerTask !== null
      && ms.verifiedTasks > 0
      && ms.costedVerifiedTasks === ms.verifiedTasks
      && allConcludedCosted
      ? observedPerTask
      : null
    const effectivePerTaskByCurrency = allConcludedCosted
      && ms.verifiedTasks > 0
      && ms.costedVerifiedTasks === ms.verifiedTasks
      ? perTaskByCurrency
      : null
    const round6 = v => (v === null ? null : Math.round(v * 1e6) / 1e6)
    return {
      strategyKey: ms.strategyKey,
      strategyPath: ms.strategyPath,
      strategySteps: ms.strategySteps,
      plannedPath: ms.plannedPath,
      executedPath: ms.executedPath,
      unavailableAttempts: ms.unavailableAttempts,
      unknownAttempts: ms.unknownAttempts,
      tasks: ms.tasks,
      verifiedTasks: ms.verifiedTasks,
      failedTasks: ms.failedTasks,
      stoppedTasks: ms.stoppedTasks,
      costedVerifiedTasks: ms.costedVerifiedTasks,
      concludedTasks: ms.concludedTasks,
      costedConcludedTasks: ms.costedConcludedTasks,
      singleCurrencyCostedTasks: ms.singleCurrencyCostedTasks,
      multiCurrencyCostedTasks: ms.multiCurrencyCostedTasks,
      unpricedConcludedRuns,
      strategyCoveragePct,
      tokens: ms.tokens,
      strategyTokens: ms.tokens,
      attempts: ms.attempts,
      strategyAttempts: ms.attempts,
      strategyOutcomes: ms.outcomes,
      currency,
      byCurrency,
      observedStrategyByCurrency: byCurrency,
      effectiveStrategyByCurrency: allConcludedCosted ? byCurrency : null,
      strategyObservedByCurrency: byCurrency,
      strategyEffectiveByCurrency: allConcludedCosted ? byCurrency : null,
      executedPaths: [{
        path: ms.executedPath,
        tasks: ms.tasks,
        verified: ms.verifiedTasks,
      }],
      directSuccessCount: ms.directSuccessCount,
      recoveredSuccessCount: ms.recoveredSuccessCount,
      recoveryRatePct: ms.recoveryRatePct,
      strategyCost: round6(totalCost),
      observedStrategyCost: round6(totalCost),
      observedStrategyCostPerVerifiedTask: round6(observedPerTask),
      observedStrategyCostPerVerifiedTaskByCurrency: perTaskByCurrency,
      effectiveStrategyCostPerVerifiedTask: round6(effectivePerTask),
      effectiveStrategyCostPerVerifiedTaskByCurrency: effectivePerTaskByCurrency,
    }
  })

  // REV6-02 & REV7-01/02: associa i feedback già filtrati UNA sola volta per fase appropriata.
  const pushRating = (target, fb) => {
    const w = Number.isFinite(fb.weight) && fb.weight > 0 ? fb.weight : (fb.source === 'implicit' ? 0.4 : 1.0)
    target.ratingsWeighted.push({ rating: fb.rating, weight: w })
    if (fb.source === 'implicit') target.implicitRatings.push(fb.rating)
    else target.explicitRatings.push(fb.rating)
  }

  for (const fb of feedbackRows) {
    if (fb.dimension !== 'overall' || !Number.isInteger(fb.rating)) continue
    let targetRow = null
    if (fb.run_id) {
      for (const a of attempts) {
        if (a.run_id !== fb.run_id) continue
        const effM = a.observed_model || a.planned_model
        const effE = a.observed_effort || a.planned_effort
        if ((!fb.model || effM === fb.model) && (!fb.effort || effE === fb.effort)) {
          targetRow = map.get(keyOf(a.provider, effM, effE, a.stage)) || null
          if (targetRow) break
        }
      }
    }
    if (!targetRow) {
      const candidates = [...map.values()].filter(row =>
        ['initial', 'replacement'].includes(row.stage) &&
        row.model === fb.model &&
        (!fb.effort || row.effort === fb.effort)
      )
      targetRow = candidates.find(r => r.stage === 'initial') || candidates[0] || null
    }
    if (targetRow) pushRating(targetRow, fb)
  }

  const calcRatingStats = (r) => {
    const totW = r.ratingsWeighted.reduce((s, x) => s + x.weight, 0)
    const weightedAvg = totW > 0 ? Math.round((r.ratingsWeighted.reduce((s, x) => s + x.rating * x.weight, 0) / totW) * 100) / 100 : null
    const avg = arr => arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 100) / 100 : null
    return {
      satisfaction: weightedAvg,
      satisfactionSamples: r.ratingsWeighted.length,
      explicitSatisfaction: avg(r.explicitRatings),
      explicitSamples: r.explicitRatings.length,
      implicitSatisfaction: avg(r.implicitRatings),
      implicitSamples: r.implicitRatings.length,
    }
  }

  const singleNano = (nm) => nm.size === 1 ? nanoToUnits([...nm.values()][0]) : null
  const nanoMapToUnits = (nm) => Object.fromEntries([...nm.entries()].map(([cur, nano]) => [cur, nanoToUnits(nano)]))
  const perTaskNanoMapToUnits = (nm, tasks) => tasks > 0
    ? Object.fromEntries([...nm.entries()].map(([cur, nano]) => [cur, nanoToUnits(nano) / tasks]))
    : null

  const allModelCurrencies = new Set()
  const items = [...map.values()].map(r => {
    const N = r.autonomous + r.assisted + r.failed
    const verified = r.autonomous + r.assisted
    const rowMixed = r.byCurrencyNano.size > 1
    const rowCurrency = rowMixed
      ? 'MIXED'
      : ([...r.byCurrencyNano.keys()][0] || costCtx.pricing.currency || 'USD')
    for (const c of r.byCurrencyNano.keys()) allModelCurrencies.add(c)
    const byCurrency = Object.fromEntries([...r.byCurrencyNano.entries()].map(([k, v]) => [k, nanoToUnits(v)]))
    const apiEquiv = rowMixed ? null : (r.pricedCalls > 0 ? nanoToUnits(r.apiEquivNano) : null)

    // REV7-03: usa SEMPRE `costedVerifiedAttempts` al denominatore (mai `verified` con task privi di telemetria!)
    const costCoveragePct = verified > 0 ? Math.round((r.costedVerifiedAttempts / verified) * 1000) / 10 : null
    const observedCostPerSuccess = r.costedVerifiedAttempts > 0 && r.costedVerifiedNano.size === 1
      ? nanoToUnits([...r.costedVerifiedNano.values()][0]) / r.costedVerifiedAttempts
      : null
    // REV13-03: costo per successo per valuta, calcolato da costedVerifiedNano
    // e costedVerifiedAttempts (mai dal consumo complessivo del modello).
    const observedCostPerSuccessByCurrency = r.costedVerifiedAttempts > 0
      ? Object.fromEntries([...r.costedVerifiedNano.entries()].map(([cur, nano]) => [cur, nanoToUnits(nano) / r.costedVerifiedAttempts]))
      : null
    const effectiveCostPerSuccess = r.costedVerifiedAttempts === verified && verified > 0
      ? observedCostPerSuccess
      : null
    const effectiveCostPerSuccessByCurrency = r.costedVerifiedAttempts === verified && verified > 0
      ? observedCostPerSuccessByCurrency
      : null

    // REV13-02: la strategia ordinaria è attribuita alla fase del primo tentativo
    // realmente eseguito (initial oppure replacement se l'initial era unavailable).
    const stratCandidate = stratByModelKey.get(modelIdentityKey(r.provider, r.model, r.effort))
    const strat = stratCandidate && stratCandidate.primaryStage === r.stage ? stratCandidate : null
    const strategyVerifiedTaskCoveragePct = strat && strat.verifiedTasks > 0
      ? Math.round((strat.costedVerifiedTasks / strat.verifiedTasks) * 1000) / 10
      : null
    // REV11-02: la copertura strategica riguarda TUTTE le esecuzioni concluse.
    const strategyCoveragePct = strat && strat.concludedTasks > 0
      ? Math.round((strat.costedConcludedTasks / strat.concludedTasks) * 1000) / 10
      : null
    const strategyCostCoveragePct = strategyCoveragePct
    const unpricedConcludedRuns = strat ? strat.concludedTasks - strat.costedConcludedTasks : null
    const observedStrategyCostAmount = strat && strat.totNano.size === 1
      ? nanoToUnits([...strat.totNano.values()][0])
      : null
    const observedStrategyCurrency = strat
      ? (strat.totNano.size === 1 ? [...strat.totNano.keys()][0] : (strat.totNano.size > 1 ? 'MIXED' : null))
      : null
    const observedStrategyByCurrency = strat ? nanoMapToUnits(strat.totNano) : null
    const observedStrategyCostPerVerifiedTaskByCurrency = strat
      ? perTaskNanoMapToUnits(strat.totNano, strat.costedVerifiedTasks)
      : null
    const observedStrategyCostPerVerifiedTask = strat && strat.costedVerifiedTasks > 0 && strat.totNano.size === 1
      ? observedStrategyCostAmount / strat.costedVerifiedTasks
      : null
    const allConcludedCosted = Boolean(strat && strat.concludedTasks > 0 && strat.costedConcludedTasks === strat.concludedTasks)
    const effectiveStrategyCost = allConcludedCosted && strat.totNano.size === 1 ? observedStrategyCostAmount : null
    const effectiveStrategyByCurrency = allConcludedCosted ? observedStrategyByCurrency : null
    const effectiveStrategyCostPerVerifiedTask = observedStrategyCostPerVerifiedTask !== null
      && strat.verifiedTasks > 0
      && strat.costedVerifiedTasks === strat.verifiedTasks
      && allConcludedCosted
      ? observedStrategyCostPerVerifiedTask
      : null
    const effectiveStrategyCostPerVerifiedTaskByCurrency = allConcludedCosted
      && strat.verifiedTasks > 0
      && strat.costedVerifiedTasks === strat.verifiedTasks
      ? perTaskNanoMapToUnits(strat.totNano, strat.costedVerifiedTasks)
      : null
    const strategyBreakdown = strat ? {
      workerCost: singleNano(strat.wNano),
      recoveryCost: singleNano(strat.rNano),
      supervisorCost: singleNano(strat.sNano),
      sharedSupervisorCost: singleNano(strat.shNano),
      strategyCost: observedStrategyCostAmount,
      observedStrategyCost: observedStrategyCostAmount,
      observedStrategyCurrency,
      byCurrency: observedStrategyByCurrency,
      observedStrategyByCurrency,
      effectiveStrategyCost,
      effectiveStrategyByCurrency,
      strategyCoveragePct,
      unpricedConcludedRuns,
      plannedPath: strat.plannedPath,
      executedPath: strat.executedPath,
      unavailableAttempts: strat.unavailableAttempts,
      unknownAttempts: strat.unknownAttempts,
      tokens: strat.tokens,
      attempts: strat.attempts,
      executedPaths: strat.executedPaths,
      directSuccessCount: strat.directSuccessCount,
      recoveredSuccessCount: strat.recoveredSuccessCount,
      recoveryRatePct: strat.recoveryRatePct,
    } : null

    return {
      provider: r.provider,
      model: r.model,
      effort: r.effort,
      stage: r.stage,
      attempts: N,
      otherOutcomes: r.other,
      unavailableAttempts: r.unavailableAttempts,
      unknownAttempts: r.unknownAttempts,
      mixedAttempts: r.mixedAttempts,
      mixedModelAttempts: r.mixedModelAttempts,
      mixedEffortAttempts: r.mixedEffortAttempts,
      autonomous: r.autonomous,
      assisted: r.assisted,
      failed: r.failed,
      autonomousPct: N > 0 ? Math.round((r.autonomous / N) * 1000) / 10 : null,
      assistedPct: N > 0 ? Math.round((r.assisted / N) * 1000) / 10 : null,
      failedPct: N > 0 ? Math.round((r.failed / N) * 1000) / 10 : null,
      verifiedSuccess: wilson95(verified, N),
      verifiedAttempts: verified,
      costedVerifiedAttempts: r.costedVerifiedAttempts,
      costCoveragePct,
      usageCalls: r.usageCalls,
      tokens: r.tokens,
      meanTokens: r.usageCalls > 0 ? Math.round(r.tokens / r.usageCalls) : null,
      reasoningTokens: r.reasoningTokens,
      latency: percentiles(r.durations),
      ttft: percentiles(r.ttfts),
      currency: rowCurrency,
      mixedCurrencies: rowMixed,
      byCurrency,
      apiEquivalent: apiEquiv,
      meanCost: apiEquiv !== null && r.pricedCalls > 0 ? apiEquiv / r.pricedCalls : null,
      observedCostPerSuccess,
      effectiveCostPerSuccess,
      observedCostPerSuccessByCurrency,
      effectiveCostPerSuccessByCurrency,
      costPerSuccess: observedCostPerSuccess,
      costPerAttemptSuccess: observedCostPerSuccess,
      strategyTasks: strat?.totalTasks ?? null,
      strategyVerifiedTasks: strat?.verifiedTasks ?? null,
      strategyCostedTasks: strat?.costedVerifiedTasks ?? null,
      strategyConcludedTasks: strat?.concludedTasks ?? null,
      strategyCostedConcludedTasks: strat?.costedConcludedTasks ?? null,
      strategySingleCurrencyCostedTasks: strat?.singleCurrencyCostedTasks ?? null,
      strategyMultiCurrencyCostedTasks: strat?.multiCurrencyCostedTasks ?? null,
      strategyCostCoveragePct,
      strategyCoveragePct,
      verifiedTaskCoveragePct: strategyVerifiedTaskCoveragePct,
      unpricedConcludedRuns,
      observedStrategyCost: observedStrategyCostAmount,
      observedStrategyCurrency,
      observedStrategyByCurrency,
      effectiveStrategyCost,
      effectiveStrategyByCurrency,
      observedStrategyCostPerVerifiedTask,
      observedStrategyCostPerVerifiedTaskByCurrency,
      effectiveStrategyCostPerVerifiedTask,
      effectiveStrategyCostPerVerifiedTaskByCurrency,
      strategyCostPerVerifiedTask: observedStrategyCostPerVerifiedTask,
      strategyPlannedPath: strat?.plannedPath ?? null,
      strategyExecutedPath: strat?.executedPath ?? null,
      strategyUnavailableAttempts: strat?.unavailableAttempts ?? null,
      strategyUnknownAttempts: strat?.unknownAttempts ?? null,
      strategyTokens: strat?.tokens ?? null,
      strategyAttempts: strat?.attempts ?? null,
      strategyOutcomes: strat?.outcomes ?? null,
      strategyObservedByCurrency: strat ? nanoMapToUnits(strat.totNano) : null,
      strategyEffectiveByCurrency: allConcludedCosted ? observedStrategyByCurrency : null,
      strategyExecutedPaths: strat?.executedPaths ?? null,
      strategyDirectSuccessCount: strat?.directSuccessCount ?? null,
      strategyRecoveredSuccessCount: strat?.recoveredSuccessCount ?? null,
      strategyRecoveryRatePct: strat?.recoveryRatePct ?? null,
      strategyBreakdown,
      helpCount: r.helpCount,
      escalationCount: r.escalationCount,
      ...calcRatingStats(r),
    }
  }).sort((a, b) =>
    ((b.attempts + b.usageCalls + b.mixedModelAttempts) - (a.attempts + a.usageCalls + a.mixedModelAttempts)) ||
    `${a.provider}|${a.model}|${a.effort}|${a.stage}`.localeCompare(`${b.provider}|${b.model}|${b.effort}|${b.stage}`)
  )

  // Aggregazione esplicita complessiva stage='all' per (provider, model, effort)
  const summaryMap = new Map()
  for (const r of map.values()) {
    const sk = `${r.provider}|${r.model}|${r.effort}`
    if (!summaryMap.has(sk)) summaryMap.set(sk, makeBucket(r.provider, r.model, r.effort, 'all'))
    const s = summaryMap.get(sk)
    s.autonomous += r.autonomous
    s.assisted += r.assisted
    s.failed += r.failed
    s.other += r.other
    s.unavailableAttempts += r.unavailableAttempts
    s.unknownAttempts += r.unknownAttempts
    s.mixedAttempts += r.mixedAttempts
    s.mixedModelAttempts += r.mixedModelAttempts
    s.mixedEffortAttempts += r.mixedEffortAttempts
    s.verifiedAttempts += r.verifiedAttempts
    s.costedVerifiedAttempts += r.costedVerifiedAttempts
    for (const [c, n] of r.costedVerifiedNano.entries()) s.costedVerifiedNano.set(c, (s.costedVerifiedNano.get(c) || 0) + n)
    s.helpCount += r.helpCount
    s.escalationCount += r.escalationCount
    s.durations.push(...r.durations)
    s.ttfts.push(...r.ttfts)
    s.tokens += r.tokens
    s.inputTokens += r.inputTokens
    s.cachedInputTokens += r.cachedInputTokens
    s.reasoningTokens += r.reasoningTokens
    s.errorCount += r.errorCount
    s.retryCount += r.retryCount
    s.usageCalls += r.usageCalls
    s.apiEquivNano += r.apiEquivNano
    s.pricedCalls += r.pricedCalls
    for (const [c, n] of r.byCurrencyNano.entries()) s.byCurrencyNano.set(c, (s.byCurrencyNano.get(c) || 0) + n)
    s.ratingsWeighted.push(...r.ratingsWeighted)
    s.explicitRatings.push(...r.explicitRatings)
    s.implicitRatings.push(...r.implicitRatings)
  }
  const summaryByModel = [...summaryMap.values()].map(r => {
    const N = r.autonomous + r.assisted + r.failed
    const verified = r.autonomous + r.assisted
    const rowMixed = r.byCurrencyNano.size > 1
    const rowCurrency = rowMixed ? 'MIXED' : ([...r.byCurrencyNano.keys()][0] || costCtx.pricing.currency || 'USD')
    const byCurrency = Object.fromEntries([...r.byCurrencyNano.entries()].map(([k, v]) => [k, nanoToUnits(v)]))
    const apiEquiv = rowMixed ? null : (r.pricedCalls > 0 ? nanoToUnits(r.apiEquivNano) : null)
    const obsCps = r.costedVerifiedAttempts > 0 && r.costedVerifiedNano.size === 1
      ? nanoToUnits([...r.costedVerifiedNano.values()][0]) / r.costedVerifiedAttempts
      : null
    const effCps = r.costedVerifiedAttempts === verified && verified > 0 ? obsCps : null
    const obsCpsByCurrency = r.costedVerifiedAttempts > 0
      ? Object.fromEntries([...r.costedVerifiedNano.entries()].map(([cur, nano]) => [cur, nanoToUnits(nano) / r.costedVerifiedAttempts]))
      : null
    const effCpsByCurrency = r.costedVerifiedAttempts === verified && verified > 0 ? obsCpsByCurrency : null
    return {
      provider: r.provider,
      model: r.model,
      effort: r.effort,
      stage: 'all',
      attempts: N,
      unavailableAttempts: r.unavailableAttempts,
      unknownAttempts: r.unknownAttempts,
      mixedAttempts: r.mixedAttempts,
      mixedModelAttempts: r.mixedModelAttempts,
      mixedEffortAttempts: r.mixedEffortAttempts,
      autonomous: r.autonomous,
      assisted: r.assisted,
      failed: r.failed,
      verifiedSuccess: wilson95(verified, N),
      verifiedAttempts: verified,
      costedVerifiedAttempts: r.costedVerifiedAttempts,
      costCoveragePct: verified > 0 ? Math.round((r.costedVerifiedAttempts / verified) * 1000) / 10 : null,
      usageCalls: r.usageCalls,
      tokens: r.tokens,
      meanTokens: r.usageCalls > 0 ? Math.round(r.tokens / r.usageCalls) : null,
      cacheHitPct: r.inputTokens > 0 ? Math.round((r.cachedInputTokens / r.inputTokens) * 1000) / 10 : null,
      latency: percentiles(r.durations),
      errorCount: r.errorCount,
      retryCount: r.retryCount,
      isAutoReview: isAutoReview({ model: r.model }),
      currency: rowCurrency,
      mixedCurrencies: rowMixed,
      byCurrency,
      apiEquivalent: apiEquiv,
      observedCostPerSuccess: obsCps,
      effectiveCostPerSuccess: effCps,
      observedCostPerSuccessByCurrency: obsCpsByCurrency,
      effectiveCostPerSuccessByCurrency: effCpsByCurrency,
      costPerSuccess: obsCps,
      costPerAttemptSuccess: obsCps,
      helpCount: r.helpCount,
      escalationCount: r.escalationCount,
      ...calcRatingStats(r),
    }
  }).sort((a, b) =>
    ((b.attempts + b.usageCalls) - (a.attempts + a.usageCalls)) ||
    `${a.provider}|${a.model}|${a.effort}`.localeCompare(`${b.provider}|${b.model}|${b.effort}`)
  )

  const topCurrency = allModelCurrencies.size > 1
    ? 'MIXED'
    : ([...allModelCurrencies][0] || costCtx.pricing.currency || 'USD')
  return {
    currency: topCurrency,
    mixedCurrencies: allModelCurrencies.size > 1,
    economics: econ.breakdown,
    items,
    summaryByModel,
    mixedStrategies,
    total: items.length,
  }
}

export function getTaskAnalytics(db, filters) {
  const attempts = queryAttemptRows(db, filters)
  const columns = new Set()
  const matrix = new Map()
  const scoresByCol = new Map()

  for (const a of attempts) {
    if (!['autonomous', 'assisted', 'failed'].includes(a.outcome)) continue
    const cat = a.category || 'general'
    const effModel = a.observed_model || a.planned_model || 'unknown'
    const effEffort = a.observed_effort || a.planned_effort || ''
    const col = `${effModel} ${effEffort}`.trim()
    columns.add(col)
    const k = `${cat}|||${col}`
    if (!matrix.has(k)) {
      matrix.set(k, {
        category: cat,
        column: col,
        model: effModel,
        effort: effEffort || null,
        autonomous: 0,
        assisted: 0,
        failed: 0,
        scores: [],
        escalations: 0,
      })
    }
    const cell = matrix.get(k)
    cell[a.outcome]++
    if (Number.isInteger(a.score)) cell.scores.push(a.score)
    if (a.stage === 'replacement') cell.escalations++

    if (!scoresByCol.has(col)) scoresByCol.set(col, [])
    if (Number.isInteger(a.score)) scoresByCol.get(col).push(a.score)
  }

  const colList = [...columns].sort()
  const catsPresent = new Set([...ENGINE_CATEGORIES])
  for (const cell of matrix.values()) catsPresent.add(cell.category)
  const categories = [...catsPresent]

  const cells = [...matrix.values()].map(c => {
    const N = c.autonomous + c.assisted + c.failed
    const verified = c.autonomous + c.assisted
    return {
      category: c.category,
      column: c.column,
      model: c.model,
      effort: c.effort,
      samples: N,
      autonomous: c.autonomous,
      assisted: c.assisted,
      failed: c.failed,
      autonomousPct: N > 0 ? Math.round((c.autonomous / N) * 1000) / 10 : null,
      success: wilson95(verified, N),
      escalationRate: N > 0 ? Math.round((c.escalations / N) * 1000) / 10 : null,
      meanScore: c.scores.length ? Math.round((c.scores.reduce((x, y) => x + y, 0) / c.scores.length) * 100) / 100 : null,
      insufficientSample: N < filters.minSamples,
    }
  })

  return {
    categories,
    columns: colList,
    cells,
    minSamples: filters.minSamples,
  }
}

export function getOrchestration(db, filters, costCtx) {
  const rw = buildRunWhere(filters, 'r')
  const runs = db.prepare(`SELECT * FROM runs r ${rw.where}`).all(...rw.params)
  const orchestratedRunIds = new Set(runs.map(r => r.run_id))
  const orchestratedThreadIds = new Set(runs.map(r => r.thread_id).filter(Boolean))
  const attempts = queryAttemptRows(db, filters)
  const runIds = new Set(runs.map(r => r.run_id))
  const allEvents = runIds.size
    ? db.prepare(`SELECT * FROM events WHERE run_id IN (${[...runIds].map(() => '?').join(',')}) ORDER BY rev ASC`).all(...runIds)
    : []

  const unitsByRun = new Map()
  for (const a of attempts) {
    if (!unitsByRun.has(a.run_id)) unitsByRun.set(a.run_id, [])
    unitsByRun.get(a.run_id).push(a)
  }

  let firstAttemptSuccess = 0
  let evaluatedUnits = 0
  let escalatedUnits = 0
  let takeoverUnits = 0
  let unavailableCount = 0
  let failedAttempts = 0
  let trivialHighOverhead = 0

  for (const r of runs) {
    const list = unitsByRun.get(r.run_id) || []
    const first = list.find(a => a.attempt === 1)
    if (first && ['autonomous', 'assisted', 'failed'].includes(first.outcome)) {
      evaluatedUnits++
      if (first.outcome === 'autonomous' || first.outcome === 'assisted') firstAttemptSuccess++
    }
    if (list.some(a => a.stage === 'replacement')) escalatedUnits++
    if (r.final_action === 'takeover') takeoverUnits++
    failedAttempts += list.filter(a => a.outcome === 'failed').length
    if ((r.effective_level ?? r.score) <= 1 && (list.length > 1 || r.total_help > 0)) {
      trivialHighOverhead++
    }
  }

  let helpH1 = 0
  let helpH2 = 0
  let helpOther = 0
  let helpUnknown = 0
  const explicitHelpByRun = new Map()
  for (const ev of allEvents) {
    if (ev.event_type === 'unavailable') unavailableCount++
    if (ev.event_type === 'help') {
      explicitHelpByRun.set(ev.run_id, (explicitHelpByRun.get(ev.run_id) ?? 0) + 1)
      const match = typeof ev.help_id === 'string' ? /^H([1-9]\d{0,5})$/.exec(ev.help_id) : null
      const ordinal = match ? Number(match[1]) : null
      if (ordinal === 1) helpH1++
      else if (ordinal === 2) helpH2++
      else if (ordinal !== null) helpOther++
      else helpUnknown++
    }
  }
  let legacyHelpAggregate = 0
  let legacyAggregateRuns = 0
  for (const run of runs) {
    const total = Number.isSafeInteger(run.total_help) && run.total_help > 0 ? run.total_help : 0
    const explicit = explicitHelpByRun.get(run.run_id) ?? 0
    const missing = Math.max(0, total - explicit)
    if (missing > 0) {
      legacyHelpAggregate += missing
      legacyAggregateRuns += 1
    }
  }

  const usageRows = queryUsageRows(db, filters)
  const retryHttpCount = usageRows.reduce((acc, u) => acc + (u.retries || 0), 0)
  const lastEventByRun = getLastEventAtByRun(db, runs.map(r => r.run_id))
  const staleTimeoutMs = filters.staleTimeoutMs || DEFAULT_STALE_RUN_TIMEOUT_MS
  const staleRuns = runs.filter(r => isRunStale(r, lastEventByRun, staleTimeoutMs)).length
  // REV5-07, REV7-04 & REV8-03: usa il motore economico condiviso con ripartizione pre-filtro.
  const { allContextRuns, allContextLastEventByRun } = getContextRunsForThreads(db, runs)
  const econ = computeRunEconomics({
    runs, attempts, usageRows, lastEventByRun, allContextRuns, allContextLastEventByRun, staleTimeoutMs, costCtx,
  })
  const workerUsage = [...econ.workerInitialRows, ...econ.workerRecoveryRows]
  const supUsage = [...econ.supervisorRows, ...econ.sharedSupervisorRows]
  const unrelatedUsage = econ.unrelatedRows
  const supTokens = supUsage.reduce((a, u) => a + (u.total_tokens || 0), 0)
  const workerTokens = workerUsage.reduce((a, u) => a + (u.total_tokens || 0), 0)
  const unrelatedTokens = unrelatedUsage.reduce((a, u) => a + (u.total_tokens || 0), 0)
  const splitTotal = supTokens + workerTokens

  const supCost = computeCostSummary(supUsage, costCtx)
  const workerCost = computeCostSummary(workerUsage, costCtx)

  // V3-07: metriche di efficienza dell'orchestrazione coerenti con la
  // proiezione a 3 viste. I turni Root arrivano dalla supervisione
  // attribuita, quelli worker dai tentativi realmente eseguiti; i turni di
  // attesa esistono solo se registrati come eventi espliciti.
  const efficiencyRecords = []
  for (const row of supUsage) {
    efficiencyRecords.push({
      id: row.id ?? null,
      role: 'supervisor',
      provider: row.provider ?? null,
      model: row.model ?? null,
      effort: row.effort ?? null,
      tokens: row.total_tokens ?? null,
      at: row.at ?? null,
    })
  }
  for (const attempt of attempts) {
    if (!isExecutedAttempt(attempt)) continue
    efficiencyRecords.push({
      id: `attempt:${attempt.run_id}#${attempt.attempt}`,
      role: attempt.role ?? null,
      status: attempt.outcome ?? null,
      provider: attempt.provider ?? null,
      model: attempt.observed_model ?? attempt.planned_model ?? null,
      effort: attempt.observed_effort ?? attempt.planned_effort ?? null,
      tokens: null,
      complexity: attempt.complexity ?? null,
      at: attempt.started_at ?? attempt.finished_at ?? null,
    })
  }
  for (const event of allEvents) {
    if (['wait', 'waiting', 'poll'].includes(event.event_type)) {
      efficiencyRecords.push({
        id: `event:${event.run_id}#${event.rev}`,
        role: 'wait',
        status: 'running',
        tokens: null,
        at: event.at ?? null,
      })
    }
  }
  const efficiency = computeOrchestrationEfficiency(efficiencyRecords)

  return {
    taskUnits: runs.length,
    totalAttempts: attempts.length,
    evaluatedUnits,
    firstAttemptSuccessPct: evaluatedUnits > 0 ? Math.round((firstAttemptSuccess / evaluatedUnits) * 1000) / 10 : null,
    helpH1,
    helpH2,
    helpOther,
    helpUnknown,
    helpTotal: helpH1 + helpH2 + helpOther + helpUnknown,
    legacyHelpAggregate,
    legacyAggregateRuns,
    escalations: escalatedUnits,
    takeovers: takeoverUnits,
    staleRuns,
    unavailableEvents: unavailableCount,
    failedAttempts,
    retryHttpCount,
    trivialHighOverhead,
    economics: econ.breakdown,
    efficiency,
    supervisorVsWorker: {
      supervisorTokens: supTokens,
      workerTokens,
      unrelatedTokens,
      supervisorPct: splitTotal > 0 ? Math.round((supTokens / splitTotal) * 1000) / 10 : null,
      workerPct: splitTotal > 0 ? Math.round((workerTokens / splitTotal) * 1000) / 10 : null,
      supervisorApiEquiv: supCost.panels.apiEquivalent.amount,
      workerApiEquiv: workerCost.panels.apiEquivalent.amount,
      note: splitTotal === 0
        ? 'Collega i thread con CODEX_THREAD_ID e --worker-thread per separare i token di supervisore e worker.'
        : null,
    },
  }
}

/**
 * V3-07: turni economici canonici per il riepilogo di risparmio. Ogni riga
 * usage attribuita diventa un turno con ruolo dichiarato (worker, recupero,
 * supervisore, estraneo); la complessità arriva dal run quando disponibile.
 * Le righe originali restano intatte per il prezzo esatto via `costCtx`.
 */
function buildSavingsTurnRecords({ econ, attempts, threadParentMap = new Map() }) {
  const runMeta = new Map()
  for (const attempt of attempts) {
    if (!attempt?.run_id || runMeta.has(attempt.run_id)) continue
    runMeta.set(attempt.run_id, {
      role: attempt.role ?? null,
      complexity: attempt.complexity ?? null,
    })
  }
  const make = (row, { role, recovery = false }) => {
    const meta = row.run_id ? runMeta.get(row.run_id) ?? null : null
    return {
      ...row,
      id: row.id ?? null,
      role,
      recovery,
      complexity: meta?.complexity ?? null,
      tokens: row.total_tokens ?? null,
      at: row.at ?? null,
    }
  }
  const classifyUnrelated = row => {
    if (row.thread_id && threadParentMap.has(row.thread_id)) {
      return threadParentMap.get(row.thread_id) ? 'worker' : 'supervisor'
    }
    return 'unrelated'
  }
  return [
    ...econ.workerInitialRows.map(row => make(row, { role: 'worker' })),
    ...econ.workerRecoveryRows.map(row => make(row, { role: 'worker', recovery: true })),
    ...econ.supervisorRows.map(row => make(row, { role: 'supervisor' })),
    ...econ.sharedSupervisorRows.map(row => make(row, { role: 'supervisor' })),
    ...econ.unrelatedRows.map(row => make(row, { role: classifyUnrelated(row) })),
  ]
}

/**
 * V3-07: riepilogo del risparmio a 3 modalità dal database analitico
 * (`all`, `openai-only`, `hybrid`, `external-only`). Il perimetro è già
 * filtrato dalle query: `days` non viene riapplicato sui turni. Il baseline
 * è risolto dal catalogo del contesto costi; una baseline sconosciuta
 * fallisce esplicitamente come nelle altre viste.
 */
export function getSavingsModes(db, filters, costCtx, context = {}) {
  const mode = context.mode ?? filters?.savingsMode ?? 'all'
  const usageRows = context.usageRows ?? queryUsageRows(db, filters)
  const attempts = context.attempts ?? queryAttemptRows(db, filters)
  let econ = context.econ ?? null
  if (!econ) {
    const runs = context.runs ?? (() => {
      const runWhere = buildRunWhere(filters, 'r')
      return db.prepare(`SELECT * FROM runs r ${runWhere.where}`).all(...runWhere.params)
    })()
    const lastEventByRun = getLastEventAtByRun(db, runs.map(r => r.run_id))
    const staleTimeoutMs = filters.staleTimeoutMs || DEFAULT_STALE_RUN_TIMEOUT_MS
    const { allContextRuns, allContextLastEventByRun } = getContextRunsForThreads(db, runs)
    econ = computeRunEconomics({
      runs,
      attempts,
      usageRows,
      lastEventByRun,
      allContextRuns,
      allContextLastEventByRun,
      staleTimeoutMs,
      costCtx,
    })
  }
  const baselineKey = filters?.baseline ?? 'astra-medium'
  let baselineOverride = context.baseline ?? null
  if (!baselineOverride && costCtx && !context.pricing) {
    const catalogBaseline = getBaselineCatalog(costCtx.pricing)[baselineKey]
    if (!catalogBaseline) throw new Error(`Baseline sconosciuta: ${baselineKey}`)
    baselineOverride = { key: baselineKey, ...catalogBaseline }
  }
  const threadParentRows = db.prepare('SELECT id, parent_thread_id FROM threads').all()
  const threadParentMap = new Map(threadParentRows.map(r => [r.id, r.parent_thread_id]))
  const records = buildSavingsTurnRecords({ econ, attempts, threadParentMap })
  return computeSavingsSummary(records, {
    mode,
    baselineKey,
    baseline: baselineOverride,
    pricing: context.pricing ?? null,
    costCtx,
    days: null,
    now: context.now ?? null,
    generatedAt: context.generatedAt ?? null,
  })
}

export function getCostsView(db, filters, costCtx) {
  const usageRows = queryUsageRows(db, filters)
  const baselines = getBaselineCatalog(costCtx.pricing)
  const simMode = filters.mode || 'constant_tokens'

  // REV3-09: rifiuta esplicitamente baseline sconosciute
  if (filters.baseline && !baselines[filters.baseline]) {
    throw new Error(`Baseline sconosciuta: ${filters.baseline}`)
  }

  const rw = buildRunWhere(filters, 'r')
  const allRuns = db.prepare(`SELECT run_id, thread_id, started_at, updated_at, finished_at, status FROM runs r ${rw.where}`).all(...rw.params)
  const allAttempts = queryAttemptRows(db, filters)
  const lastEventByRun = getLastEventAtByRun(db, allRuns.map(r => r.run_id))
  const staleTimeoutMs = filters.staleTimeoutMs || DEFAULT_STALE_RUN_TIMEOUT_MS
  const verifiedTasks = allRuns.filter(r => r.status === 'verified').length
  const failedAttempts = allAttempts.filter(a => a.outcome === 'failed').length

  // REV7-04 & REV8-03: usa il motore economico condiviso ripartendo la supervisione condivisa PRIMA dei filtri.
  const { allContextRuns, allContextLastEventByRun } = getContextRunsForThreads(db, allRuns)
  const econ = computeRunEconomics({
    runs: allRuns, attempts: allAttempts, usageRows, lastEventByRun, allContextRuns, allContextLastEventByRun, staleTimeoutMs, costCtx,
  })
  const {
    workerInitialRows,
    workerRecoveryRows,
    unavailableAttemptUsageRows,
    unknownAttemptUsageRows,
    unreconciledAttemptUsageRows,
    supervisorRows,
    sharedSupervisorRows,
    unrelatedRows,
    allocatedUsageRows,
  } = econ
  // REV9-02: pannello Costi, riepilogo ed export usano le quote canoniche della supervisione condivisa.
  const effectiveUsageRows = [...allocatedUsageRows, ...unrelatedRows]
  const includeGlobalReceipts = filters.scope === 'global' && !filters.projectId && !hasRunLevelFilter(filters)
  const summary = computeCostSummary(effectiveUsageRows, costCtx, { includeGlobalReceipts })

  const workerTokens = [...workerInitialRows, ...workerRecoveryRows].reduce((s, u) => s + (u.total_tokens || 0), 0)
  const unavailableAttemptTokens = unavailableAttemptUsageRows.reduce((s, u) => s + (u.total_tokens || 0), 0)
  const unknownAttemptTokens = unknownAttemptUsageRows.reduce((s, u) => s + (u.total_tokens || 0), 0)
  const unreconciledAttemptTokens = unreconciledAttemptUsageRows.reduce((s, u) => s + (u.total_tokens || 0), 0)
  const supervisorTokens = [...supervisorRows, ...sharedSupervisorRows].reduce((s, u) => s + (u.total_tokens || 0), 0)
  const unrelatedTokens = unrelatedRows.reduce((s, u) => s + (u.total_tokens || 0), 0)
  const totalTokensAll = workerTokens + supervisorTokens + unavailableAttemptTokens + unknownAttemptTokens + unreconciledAttemptTokens + unrelatedTokens
  const attributedCompareTokens = workerTokens + supervisorTokens + unavailableAttemptTokens + unknownAttemptTokens

  const taskContext = {
    verifiedTasks,
    costedVerifiedTasks: econ.breakdown.costedVerifiedTasks,
    partiallyCostedVerifiedTasks: econ.breakdown.partiallyCostedVerifiedTasks,
    costedStrategyTasks: econ.breakdown.costedStrategyTasks,
    concludedTasks: econ.breakdown.concludedTasks,
    unpricedConcludedRuns: econ.breakdown.unpricedConcludedRuns,
    verifiedTaskCoveragePct: econ.breakdown.verifiedTaskCoveragePct,
    strategyCoveragePct: econ.breakdown.strategyCoveragePct,
    observedStrategyCost: econ.breakdown.observedStrategyCost,
    observedStrategyCurrency: econ.breakdown.observedStrategyCurrency,
    observedStrategyByCurrency: econ.breakdown.observedStrategyByCurrency,
    observedTotalCost: econ.breakdown.observedTotalCost,
    observedTotalCurrency: econ.breakdown.observedTotalCurrency,
    observedTotalByCurrency: econ.breakdown.observedTotalByCurrency,
    executedStrategyCost: econ.breakdown.executedStrategyCost,
    unavailableAttemptCost: econ.breakdown.unavailableAttemptCost,
    unavailableAttemptCurrency: econ.breakdown.unavailableAttemptCurrency,
    unavailableAttemptByCurrency: econ.breakdown.unavailableAttemptByCurrency,
    unavailableAttemptsWithUsage: econ.breakdown.unavailableAttemptsWithUsage,
    unknownAttemptCost: econ.breakdown.unknownAttemptCost,
    unknownAttemptByCurrency: econ.breakdown.unknownAttemptByCurrency,
    unknownAttemptsWithUsage: econ.breakdown.unknownAttemptsWithUsage,
    effectiveStrategyCost: econ.breakdown.effectiveStrategyCost,
    effectiveStrategyByCurrency: econ.breakdown.effectiveStrategyByCurrency,
    attemptCoveragePct: econ.breakdown.attemptCoveragePct,
    knownPartialCost: econ.breakdown.knownPartialCost,
    activeCost: econ.breakdown.activeCost,
    activeCurrency: econ.breakdown.activeCurrency,
    activeByCurrency: econ.breakdown.activeByCurrency,
    activeTasks: econ.breakdown.activeTasks,
    activeCostedTasks: econ.breakdown.activeCostedTasks,
    runStatusById: Object.fromEntries([...econ.runEconById.values()].map(re => [re.runId, re.status])),
    failedAttempts,
    workerTokens,
    supervisorTokens,
    unavailableAttemptTokens,
    unknownAttemptTokens,
    unreconciledAttemptTokens,
    unrelatedTokens,
    totalTokens: totalTokensAll,
    attributionCoveragePct: totalTokensAll > 0 ? Math.round((attributedCompareTokens / totalTokensAll) * 1000) / 10 : null,
    attributedUsageRows: econ.allocatedUsageRows,
    costedAttributedUsageRows: econ.costedAllocatedUsageRows,
    costedVerifiedUsageRows: econ.costedVerifiedAllocatedUsageRows,
  }

  // REV3-09: include baseline selezionata e le 5 standard; in constant_tokens deduplica le varianti
  // effort identiche ed esclude codex-auto-review e modelli a costo 0.
  const standardKeys = ['astra-medium', 'astra-high', 'sol-medium', 'sol-high', 'luna-medium'].filter(k => baselines[k])
  const observedModels = new Set(effectiveUsageRows.filter(u => !isAutoReview(u) && u.model).map(u => u.model))
  const seenCustomModels = new Set()
  const customKeys = Object.keys(baselines).filter(k => {
    const b = baselines[k]
    if (!b || !b.model || ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6-luna'].includes(b.model)) return false
    if (isAutoReview({ model: b.model })) return false
    const rule = findPricingRule(costCtx.pricing, { provider: b.provider, model: b.model })
    if (rule && (rule.input_per_m === 0 || rule.input_per_m === null) && (rule.output_per_m === 0 || rule.output_per_m === null)) return false
    if (simMode === 'constant_tokens') {
      if (!observedModels.has(b.model) && k !== filters.baseline) return false
      if (seenCustomModels.has(b.model)) return false
      seenCustomModels.add(b.model)
    }
    return true
  })
  const comparisonKeys = [...new Set([filters.baseline, ...standardKeys, ...customKeys].filter(k => k && baselines[k]))]
  // Only rebuild the comparison. Raw usage and the observed ledger include approvals.
  let comparisonContext = taskContext
  if (simMode === 'per_verified_task' && usageRows.some(isAutoReview)) {
    const work = computeRunEconomics({
      runs: allRuns, attempts: allAttempts, usageRows: usageRows.filter(row => !isAutoReview(row)),
      lastEventByRun, allContextRuns, allContextLastEventByRun, staleTimeoutMs, costCtx,
    })
    const sumTokens = rows => rows.reduce((sum, row) => sum + (row.total_tokens || 0), 0)
    comparisonContext = {
      ...taskContext,
      ...work.breakdown,
      workerTokens: sumTokens(work.workerInitialRows) + sumTokens(work.workerRecoveryRows),
      supervisorTokens: sumTokens(work.supervisorRows) + sumTokens(work.sharedSupervisorRows),
      unrelatedTokens: sumTokens(work.unrelatedRows),
      attributedUsageRows: work.allocatedUsageRows,
      costedAttributedUsageRows: work.costedAllocatedUsageRows,
      costedVerifiedUsageRows: work.costedVerifiedAllocatedUsageRows,
    }
  }
  const comparisons = comparisonKeys.map(key => simulateSavings(effectiveUsageRows, costCtx, key, {
    mode: simMode, taskContext: comparisonContext,
  }))
  // REV11-01/02: KPI osservato canonico, calcolato direttamente dal motore economico
  // e indipendente dalla baseline selezionata.
  const observedSummary = {
    strategyCost: econ.breakdown.observedStrategyCost,
    currency: econ.breakdown.observedStrategyCurrency,
    byCurrency: econ.breakdown.observedStrategyByCurrency,
    observedTotalCost: econ.breakdown.observedTotalCost,
    observedTotalCurrency: econ.breakdown.observedTotalCurrency,
    observedTotalByCurrency: econ.breakdown.observedTotalByCurrency,
    executedStrategyCost: econ.breakdown.executedStrategyCost,
    unavailableAttemptCost: econ.breakdown.unavailableAttemptCost,
    unavailableAttemptCurrency: econ.breakdown.unavailableAttemptCurrency,
    unavailableAttemptByCurrency: econ.breakdown.unavailableAttemptByCurrency,
    unavailableAttemptsWithUsage: econ.breakdown.unavailableAttemptsWithUsage,
    unknownAttemptCost: econ.breakdown.unknownAttemptCost,
    unknownAttemptByCurrency: econ.breakdown.unknownAttemptByCurrency,
    unknownAttemptsWithUsage: econ.breakdown.unknownAttemptsWithUsage,
    costPerVerifiedTaskByCurrency: econ.breakdown.costedVerifiedTasks > 0 && econ.breakdown.observedStrategyByCurrency
      ? Object.fromEntries(Object.entries(econ.breakdown.observedStrategyByCurrency).map(([c, v]) => [c, v / econ.breakdown.costedVerifiedTasks]))
      : null,
    costPerVerifiedTask: econ.breakdown.costedVerifiedTasks > 0 && econ.breakdown.observedStrategyCost !== null
      ? econ.breakdown.observedStrategyCost / econ.breakdown.costedVerifiedTasks
      : null,
    effectiveStrategyCost: econ.breakdown.effectiveStrategyCost,
    effectiveStrategyByCurrency: econ.breakdown.effectiveStrategyByCurrency,
    effectiveCostPerVerifiedTaskByCurrency: econ.breakdown.effectiveStrategyByCurrency
      && econ.breakdown.verifiedTasks > 0
      && econ.breakdown.costedVerifiedTasks === econ.breakdown.verifiedTasks
      ? Object.fromEntries(Object.entries(econ.breakdown.effectiveStrategyByCurrency).map(([c, v]) => [c, v / econ.breakdown.costedVerifiedTasks]))
      : null,
    effectiveCostPerVerifiedTask: econ.breakdown.effectiveStrategyCost !== null && econ.breakdown.costedVerifiedTasks > 0
      ? econ.breakdown.effectiveStrategyCost / econ.breakdown.costedVerifiedTasks
      : null,
    verifiedTasks,
    costedVerifiedTasks: econ.breakdown.costedVerifiedTasks,
    verifiedTaskCoveragePct: econ.breakdown.verifiedTaskCoveragePct,
    concludedTasks: econ.breakdown.concludedTasks,
    costedStrategyTasks: econ.breakdown.costedStrategyTasks,
    singleCurrencyCostedTasks: econ.breakdown.singleCurrencyCostedTasks,
    multiCurrencyCostedTasks: econ.breakdown.multiCurrencyCostedTasks,
    unpricedConcludedRuns: econ.breakdown.unpricedConcludedRuns,
    strategyCoveragePct: econ.breakdown.strategyCoveragePct,
    activeCost: econ.breakdown.activeCost,
    activeCurrency: econ.breakdown.activeCurrency,
    activeByCurrency: econ.breakdown.activeByCurrency,
    activeTasks: econ.breakdown.activeTasks,
    activeCostedTasks: econ.breakdown.activeCostedTasks,
  }
  return {
    ...summary,
    mode: simMode,
    economics: econ.breakdown,
    observed: observedSummary,
    taskUnits: econ.taskUnits,
    sharedSupervisorAllocationMethod: econ.sharedSupervisorAllocationMethod,
    taskContext: {
      verifiedTasks,
      failedAttempts,
      workerTokens,
      supervisorTokens,
      unavailableAttemptTokens,
      unknownAttemptTokens,
      unreconciledAttemptTokens,
      unrelatedTokens,
      totalTokens: totalTokensAll,
      attributionCoveragePct: taskContext.attributionCoveragePct,
    },
    baselines,
    selectedBaseline: filters.baseline,
    comparisons,
    subscriptions: costCtx.subscriptions,
    // V3-07: riepilogo a 3 viste solo quando esplicitamente richiesto
    // (`savingsMode`), riusando il motore economico già calcolato.
    ...(filters.savingsMode
      ? {
          savingsModes: getSavingsModes(db, filters, costCtx, {
            usageRows,
            attempts: allAttempts,
            econ,
          }),
        }
      : {}),
  }
}
