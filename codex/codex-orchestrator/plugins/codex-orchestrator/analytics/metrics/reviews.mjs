import { REVIEW_STATES as STATES } from '../catalog.mjs'
import { readReviewLoops } from '../sources/review-loop.mjs'
import { computeRunEconomics } from './economics.mjs'
import { nanoToUnits } from './costs.mjs'
import { parseFilters, queryUsageRows } from './queries.mjs'

const dimensions = ['role', 'category', 'provider', 'model', 'effort']
const terminal = c => ['accepted', 'incomplete'].includes(c.state)
const ratio = (numerator, denominator) => ({ numerator, denominator, value: denominator ? numerator / denominator : null })
const count = (rows, predicate) => rows.filter(predicate).length

export function parseReviewFilters(raw = {}) {
  const invalid = () => { throw new RangeError('Filtri review non validi') }
  function positive(key, fallback, max) {
    if (raw[key] == null || raw[key] === '') return fallback
    if (!/^[1-9]\d*$/.test(raw[key]) || Number(raw[key]) > max) invalid()
    return Number(raw[key])
  }
  positive('days', null, 3650)
  const f = { ...parseFilters(raw), campaignId: raw.campaignId || raw.campaign,
    state: raw.state, severity: raw.severity, page: positive('page', 1, 10000000), pageSize: positive('pageSize', 25, 100) }
  for (const k of [...dimensions, 'projectId', 'campaignId', 'runId', 'threadId']) {
    if (f[k] && !/^[\w.:/@+-]{1,256}$/.test(f[k])) invalid()
  }
  if (f.state && ![...STATES, 'unknown'].includes(f.state)) invalid()
  if (f.severity && !/^P[0-3]$/.test(f.severity)) invalid()
  for (const date of [f.from, f.to]) if (date && !Number.isFinite(Date.parse(date))) invalid()
  if (Date.parse(f.from) > Date.parse(f.to)) invalid()
  return f
}

function timeline({ events, ...campaign }) {
  const findings = new Map(), rounds = new Map(), attempts = new Map(), levels = new Map()
  const reserved = new Map(), charges = new Map(), proofs = []
  const settings = events[0]?.settings
  let round = 0, reason = null, pausedAt = null, pausedMs = 0, firstVersion
  const getRound = n => {
    if (!rounds.has(n)) rounds.set(n, { round: n, new: 0, persistent: 0, closed: 0, reopened: 0, late: 0, escalations: [] })
    return rounds.get(n)
  }
  for (const e of events) {
    const { type, classification, proofRef, findingId, criterionId, severity, reservationId } = e
    if (e.route) levels.set(e.runId, e.route.level)
    if (type === 'worker_reserved') reserved.set(reservationId, e.estimate)
    if (type === 'worker_finished' || type === 'budget_updated') {
      reserved.delete(reservationId)
      charges.set(reservationId ?? e.eventId, e.usage)
    }
    if (type === 'paused') pausedAt = Date.parse(e.at)
    if (type === 'paused' || type === 'closed') reason = e.reason
    if (type === 'resumed') {
      pausedMs += Date.parse(e.at) - pausedAt
      pausedAt = reason = null
    }
    if (type === 'tests_completed' || type === 'review_submitted') {
      round = e.round
      getRound(round)
      if (type === 'review_submitted' && round === 1) firstVersion = e.reviewedVersion
    }
    if (proofRef) proofs.push({ type, round, findingId, proofRef })
    for (const cell of e.coverage ?? []) proofs.push({ type, round, ...cell })
    if (type === 'route_changed') getRound(round).escalations.push({ findingId, ...e.decision })
    if (type === 'finding_registered') {
      const row = getRound(e.round)
      if (classification === 'duplicate') continue
      if (classification === 'reopened') {
        const original = findings.get(e.relatedId) ?? findings.get(findingId)
        if (original) {
          original.reopened = true
          original.status = classification
          if (severity < original.severity) original.severity = severity
          row.reopened++
        }
        continue
      }
      const lateCause = e.round > 1 && !['invalid', 'out_of_scope'].includes(classification)
        ? (['late_missed', 'new_evidence', 'introduced'].includes(classification) ? classification : 'unknown') : null
      if (lateCause) row.late++
      row.new++
      findings.set(findingId, { findingId, criterionId, severity, round: e.round, initial: classification,
        status: classification, lateCause, proofRef, attempts: [], reopened: false,
        detectableR1: Boolean(proofRef && (e.round === 1 && classification === 'first_seen'
          || classification === 'late_missed' && firstVersion && e.detectableVersion === firstVersion)) })
    }
    if (type === 'fix_assigned' && findings.has(findingId)) {
      const a = { round, fixPass: e.fixPass, level: levels.get(e.runId) ?? null, classification: 'pending' }
      attempts.set(e.fixAttemptId, a)
      findings.get(findingId).attempts.push(a)
    }
    if (type === 'finding_evaluated') {
      const a = attempts.get(e.fixAttemptId)
      if (!a || a.classification !== 'pending' || !findings.has(findingId)) continue
      Object.assign(a, { round: e.round, level: a.level ?? e.decision.fromLevel, ...e.decision, classification, proofRef })
      findings.get(findingId).status = classification
      if (classification === 'verified_fixed') getRound(e.round).closed++
      if (classification === 'unresolved') getRound(e.round).persistent++
    }
  }
  const end = Date.parse(campaign.updatedAt)
  const totalMs = end - Date.parse(campaign.startedAt)
  if (pausedAt !== null) pausedMs += end - pausedAt
  const usage = [...charges.values()]
  const budget = { ...settings?.budget, measured: usage.filter(u => u.kind === 'measured'),
    estimated: usage.filter(u => u.kind === 'estimated'), reserved: [...reserved.values()], unknown: count(usage, u => u.kind === 'unknown') }
  const tickets = [...findings.values()]
  const trusted = campaign.quality === 'complete' && !campaign.pendingRuns
  return { ...campaign, trusted, state: trusted ? campaign.state : 'unknown', reason, round, maxRounds: settings?.maxRounds ?? null,
    openFindings: count(tickets, f => !['verified_fixed', 'invalid', 'out_of_scope'].includes(f.status)),
    budget, totalMs, activeMs: totalMs - pausedMs, findings: tickets, rounds: [...rounds.values()], proofs }
}

// Mantiene le quote canoniche in nanounità fino all'ultima somma.
function aggregate(rows, keys) {
  const groups = new Map()
  for (const row of rows) {
    const fields = Object.fromEntries([...keys, 'currency'].map(k => [k, row[k]]))
    const key = JSON.stringify(fields)
    if (!groups.has(key)) groups.set(key, { ...fields, tokens: 0, nano: 0 })
    const g = groups.get(key)
    g.tokens += row.tokens
    g.nano += row.nano ?? Math.round((row.observed ?? 0) * 1e9)
  }
  return [...groups.values()].map(({ nano, ...group }) => ({
    ...group, observed: group.currency ? nanoToUnits(nano) : null,
  }))
}

function economics(db, costCtx, settings, campaigns) {
  const links = new Map()
  for (const c of campaigns) {
    c.allocations = []
    c.ids = new Set()
    c.complete = !c.pendingRuns && c.quality === 'complete'
    for (const e of c.events) {
      for (const [id, phase] of [[e.runId, e.phase], [e.reviewRunId, 'review'], [e.sourceRunId, 'fix']]) {
        if (!id) continue
        const previous = links.get(id)
        if (previous && previous.c !== c) {
          previous.c.complete = c.complete = false
          continue
        }
        c.ids.add(id)
        links.set(id, { c, phase: previous?.phase ?? phase })
      }
    }
  }
  const runs = db.prepare('SELECT * FROM runs').all()
  const byId = new Map(runs.map(r => [r.run_id, r]))
  const attempts = db.prepare('SELECT * FROM attempts').all()
  const lastEventByRun = new Map(db.prepare('SELECT run_id,max(at) at FROM events GROUP BY run_id').all().map(r => [r.run_id, r.at]))
  const econ = computeRunEconomics({ runs, attempts, lastEventByRun, usageRows: queryUsageRows(db, parseFilters()),
    staleTimeoutMs: (settings.staleRunTimeoutMinutes || 30) * 60000, costCtx,
    onAllocation(id, u, attribution, tokens, currency, nano) {
      const link = links.get(id)
      if (!link || link.c.projectId !== byId.get(id).project_id) return
      const phase = attribution === 'supervision' ? 'supervision' : link.phase ?? 'residual'
      const run = byId.get(id)
      link.c.allocations.push({ phase, attribution, tokens, currency, nano, role: phase === 'supervision' ? 'supervisor' : run.role,
        category: run.category, provider: u.provider, model: u.model, effort: u.effort })
    },
  })
  for (const c of campaigns) {
    c.native = [...c.ids].map(id => byId.get(id)).filter(r => r?.project_id === c.projectId)
    c.complete &&= c.ids.size > 0 && c.native.length === c.ids.size && c.native.every(r => {
      const re = econ.runEconById.get(r.run_id)
      return re?.isFullyCosted && re.isConcluded && re.pricedRows === re.totalRows
    })
    c.coverage = c.ids.size ? count(c.native, r => econ.runEconById.get(r.run_id)?.isFullyCosted) / c.ids.size : null
    const fullyCostedRuns = count(c.native, r => econ.runEconById.get(r.run_id)?.isFullyCosted)
    const runsWithAnyCost = count(c.native, r => (econ.runEconById.get(r.run_id)?.totalStrategyNano?.size || 0) > 0)
    const runsWithoutWorkerTelemetry = count(c.native, r => {
      const re = econ.runEconById.get(r.run_id)
      return Boolean(re && re.executedAttempts > 0 && re.attemptsWithTelemetry < re.executedAttempts)
    })
    c.coverageDetail = {
      linkedRuns: c.ids.size,
      nativeRuns: c.native.length,
      fullyCostedRuns,
      runsWithAnyCost,
      runsWithoutWorkerTelemetry,
    }
  }
}

function summarize(campaigns) {
  const valid = campaigns.filter(c => c.trusted)
  const closed = valid.filter(terminal)
  const accepted = count(closed, c => c.state === 'accepted')
  const findings = valid.flatMap(c => c.findings)
  const detectable = findings.filter(f => f.detectableR1)
  const confirmed = count(findings, f => ['first_seen', 'late_missed', 'new_evidence', 'introduced'].includes(f.initial) && f.proofRef)
  const rejected = count(findings, f => f.initial === 'invalid' && f.proofRef)
  const conclusive = a => ['verified_fixed', 'unresolved'].includes(a?.classification) && a.proofRef
  const attempts = findings.flatMap(f => f.attempts).filter(conclusive)
  const first = closed.flatMap(c => c.findings).filter(f => conclusive(f.attempts[0]))
  const costs = aggregate(campaigns.flatMap(c => c.costs), [])
  const totals = aggregate(closed.flatMap(c => c.costs), [])
  for (const cost of costs) {
    const total = totals.find(t => t.currency === cost.currency)
    cost.coverage = campaigns.length ? count(campaigns, c => c.complete) / campaigns.length : null
    cost.costPerAccepted = total?.currency && accepted && closed.every(c => c.complete) ? total.observed / accepted : null
  }
  return {
    acceptance: ratio(accepted, closed.length), cancelled: count(valid, c => c.state === 'cancelled'),
    paused: count(valid, c => c.state === 'paused'), unknown: campaigns.length - valid.length,
    firstFix: ratio(count(first, f => !f.reopened && f.attempts[0].classification === 'verified_fixed'), first.length),
    provisional: valid.some(c => !terminal(c) && c.state !== 'cancelled'),
    completeness: ratio(count(detectable, f => f.round === 1), detectable.length),
    precision: ratio(confirmed, confirmed + rejected),
    persistence: ratio(count(attempts, a => a.classification === 'unresolved'), attempts.length),
    reopened: count(findings, f => f.reopened),
    pending: count(findings, f => !conclusive(f.attempts[0]) && f.attempts.length),
    late: findings.filter(f => f.lateCause).map(({ lateCause, severity, round }) => ({ lateCause, severity, round })),
    costs, phases: aggregate(campaigns.flatMap(c => c.phases), ['phase']),
  }
}

// I filtri selezionano intere campagne. La ripartizione per fase non
// riduce la spesa né cambia il denominatore dei KPI.
export function reviewReport(input, f = parseReviewFilters(), all = false) {
  const rows = []
  for (const { allocations, native = [], ids, complete, coverage, coverageDetail, ...source } of input) {
    if (f.projectId && source.projectId !== f.projectId || f.campaignId && source.campaignId !== f.campaignId
      || Date.parse(source.startedAt) < Date.parse(f.from) || Date.parse(source.startedAt) > Date.parse(f.to)) continue
    if ((f.runId || f.threadId) && !native.some(r => (!f.runId || f.runId === r.run_id) && (!f.threadId || f.threadId === r.thread_id))) continue
    const c = timeline(source)
    if (f.state && c.state !== f.state || f.severity && !c.findings.some(t => t.severity === f.severity)) continue
    const roles = aggregate(allocations, ['phase', ...dimensions])
    for (const r of native) if (!roles.some(row => row.role === r.role && row.category === r.category)) {
      roles.push({ role: r.role, category: r.category, tokens: 0, observed: null, currency: null })
    }
    if (dimensions.some(k => f[k]) && !roles.some(row => dimensions.every(k => !f[k] || f[k] === row[k]))) continue
    const costs = aggregate(allocations, []).map(row => ({ ...row, coverage }))
    rows.push({ ...c, complete, coverage, coverageDetail, roles, costs, phases: aggregate(allocations, ['phase']),
      attribution: aggregate(allocations, ['attribution']) })
  }
  const page = all ? 1 : f.page, pageSize = all ? rows.length : f.pageSize
  return { schemaVersion: 1, total: rows.length, page, pageSize, kpis: summarize(rows),
    campaigns: rows.slice((page - 1) * pageSize, page * pageSize) }
}

export function getReviews(db, filters, costCtx, settings, all = false) {
  const campaigns = readReviewLoops({ db, settings })
  if (campaigns.length) economics(db, costCtx, settings, campaigns)
  return reviewReport(campaigns, filters, all)
}
