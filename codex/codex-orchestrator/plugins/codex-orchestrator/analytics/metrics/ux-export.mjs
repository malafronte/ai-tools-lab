// JSON/CSV exports for UX assistance analytics.
//
// The local export mirrors the canonical view. The portable export is an
// aggregate-only document: no project/run/event/supervisor identifiers, no
// filter values, no policy decisions and no raw events are included.

import { toCsv, sanitizeCsvCell } from './export.mjs'

export const UX_EXPORT_SCHEMA_VERSION = 1

function serializeJson(value, pretty = true) {
  return JSON.stringify(value, null, pretty ? 2 : 0) + (pretty ? '\n' : '')
}

export function portableUxView(view) {
  const segmentSummary = view.supervisors?.segmentSummary ?? {}
  return {
    schemaVersion: UX_EXPORT_SCHEMA_VERSION,
    kind: 'cxo-ux-assistance-portable-summary',
    portable: true,
    exportedAt: view.generatedAt,
    demo: view.demo === true,
    filtersApplied: Object.fromEntries(
      Object.entries(view.filters ?? {}).map(([key, value]) => [key, value !== null && value !== undefined]),
    ),
    summary: structuredClone(view.summary ?? {}),
    identity: structuredClone(view.identity ?? {}),
    supervision: {
      totals: structuredClone(segmentSummary.totals ?? {}),
      supervisors: (segmentSummary.supervisors ?? []).map(item => ({
        provider: item.provider,
        model: item.model,
        effort: item.effort,
        segments: item.segments,
        tokensKnown: item.tokensKnown,
        tokensMissing: item.tokensMissing,
        tokens: item.tokens,
        costs: structuredClone(item.costs ?? {}),
        tokensComplete: item.tokensComplete,
      })),
      coverage: structuredClone(view.supervisors?.coverage ?? {}),
      routeChanges: view.supervisors?.routeChanges ?? 0,
      replyHandoffs: view.supervisors?.replyHandoffs ?? 0,
      sharedSegments: view.supervisors?.sharedSegments ?? 0,
      attributedToRequests: 0,
    },
    sourceState: {
      demo: view.demo === true,
      telemetryEnabled: view.sourceState?.telemetryEnabled !== false,
      partial: Boolean(view.sourceState?.partial),
      anomalies: structuredClone(view.sourceState?.anomalies ?? {}),
    },
  }
}

export function serializeUxJson(view, { portable = false, pretty = true } = {}) {
  return serializeJson(portable ? portableUxView(view) : view, pretty)
}

const REQUEST_CSV_COLUMNS = [
  { key: 'project_key', label: 'project_key' },
  { key: 'run_id', label: 'run_id' },
  { key: 'help_id', label: 'help_id' },
  { key: 'kind', label: 'kind' },
  { key: 'request_at', label: 'request_at' },
  { key: 'role', label: 'role' },
  { key: 'model', label: 'model' },
  { key: 'provider', label: 'provider' },
  { key: 'effort', label: 'effort' },
  { key: 'setup_version', label: 'setup_version' },
  { key: 'reason', label: 'reason' },
  { key: 'replied', label: 'replied' },
  { key: 'reply_at', label: 'reply_at' },
  { key: 'reply_action', label: 'reply_action' },
  { key: 'supervisor_ref', label: 'supervisor_ref' },
  { key: 'latency_ms', label: 'latency_ms' },
  { key: 'delivery_state', label: 'delivery_state' },
  { key: 'delivery_channel', label: 'delivery_channel' },
  { key: 'application_state', label: 'application_state' },
  { key: 'replacement', label: 'replacement' },
  { key: 'takeover', label: 'takeover' },
  { key: 'run_outcome', label: 'run_outcome' },
  { key: 'success', label: 'success' },
  { key: 'success_class', label: 'success_class' },
  { key: 'requested', label: 'requested' },
  { key: 'delivered_confirmed', label: 'delivered_confirmed' },
  { key: 'applied_verified', label: 'applied_verified' },
  { key: 'run_verified', label: 'run_verified' },
  { key: 'tokens', label: 'tokens' },
  { key: 'costs', label: 'costs' },
]

export function buildUxRequestsCsv(view) {
  const rows = (view.requests ?? []).map(request => ({
    project_key: request.projectKey,
    run_id: request.runId,
    help_id: request.helpId,
    kind: request.kind,
    request_at: request.requestAt,
    role: request.role,
    model: request.model,
    provider: request.provider,
    effort: request.effort,
    setup_version: request.setupVersion,
    reason: request.reason,
    replied: request.replied,
    reply_at: request.replyAt,
    reply_action: request.replyAction,
    supervisor_ref: request.supervisorRef,
    latency_ms: request.latencyMs,
    delivery_state: request.deliveryState,
    delivery_channel: request.delivery?.channel ?? null,
    application_state: request.applicationState,
    replacement: request.replacement,
    takeover: request.takeover,
    run_outcome: request.runOutcome,
    success: request.success,
    success_class: request.successClass,
    requested: request.checks?.requested ?? true,
    delivered_confirmed: request.checks?.deliveryConfirmed ?? false,
    applied_verified: request.checks?.appliedVerified ?? false,
    run_verified: request.checks?.runVerified ?? false,
    tokens: request.tokens,
    costs: Object.keys(request.costs ?? {}).length
      ? JSON.stringify(request.costs) : null,
  }))
  return toCsv(rows, REQUEST_CSV_COLUMNS)
}

export function buildUxSummaryCsv(view) {
  const rows = []
  const add = (metric, value, currency = '') => {
    rows.push({ metric, value, currency })
  }
  const summary = view.summary ?? {}
  for (const key of ['total', 'H1', 'H2', 'other']) {
    add(`requests.${key}`, summary.requests?.[key] ?? 0)
  }
  for (const key of ['total', 'H1', 'H2', 'other']) {
    add(`replies.${key}`, summary.replies?.[key] ?? 0)
  }
  for (const key of ['confirmed', 'unknown', 'accepted', 'attempted', 'error', 'missing']) {
    add(`deliveries.${key}`, summary.deliveries?.[key] ?? 0)
  }
  add('pending', summary.pending ?? 0)
  add('unanswered_closed', summary.unansweredClosed ?? 0)
  add('orphans.total', summary.orphans?.total ?? 0)
  add('legacy.aggregates', summary.legacy?.aggregates ?? 0)
  add('legacy.helpCount', summary.legacy?.helpCount ?? 0)
  add('replacements', summary.replacements ?? 0)
  add('takeovers', summary.takeovers ?? 0)
  add('appliedVerified', summary.appliedVerified ?? 0)
  add('permissionIncidents', summary.permissionIncidents ?? 0)
  for (const kind of ['H1', 'H2']) {
    const item = summary.successAfter?.[kind] ?? {}
    add(`successAfter.${kind}.numerator`, item.numerator ?? 0)
    add(`successAfter.${kind}.denominator`, item.denominator ?? 0)
    add(`successAfter.${kind}.display`, item.display ?? 'N/D')
    add(`successAfter.${kind}.sameWorker`, item.sameWorker ?? 0)
    add(`successAfter.${kind}.afterReplacement`, item.afterReplacement ?? 0)
    add(`successAfter.${kind}.afterTakeover`, item.afterTakeover ?? 0)
  }
  for (const kind of ['H1', 'H2', 'other', 'all']) {
    const item = summary.latency?.[kind] ?? {}
    add(`latency.${kind}.count`, item.count ?? 0)
    add(`latency.${kind}.medianMs`, item.medianMs)
    add(`latency.${kind}.p95Ms`, item.p95Ms)
    add(`latency.${kind}.excluded.missing`, item.excluded?.missing ?? 0)
    add(`latency.${kind}.excluded.negative`, item.excluded?.negative ?? 0)
  }
  const costs = summary.costs ?? {}
  add('costs.status', costs.status ?? 'N/D')
  add('costs.tokens.total', costs.tokens?.total)
  add('costs.tokens.knownRequests', costs.tokens?.knownRequests ?? 0)
  add('costs.tokens.missingRequests', costs.tokens?.missingRequests ?? 0)
  add('costs.knownCostRequests', costs.knownCostRequests ?? 0)
  add('costs.missingCostRequests', costs.missingCostRequests ?? 0)
  for (const [currency, item] of Object.entries(costs.byCurrency ?? {})) {
    add('costs.exchange.amountMinor', item.amountMinor, currency)
    add('costs.exchange.requests', item.requests, currency)
  }
  const segmentTotals = view.supervisors?.segmentSummary?.totals ?? {}
  add('supervision.segments', segmentTotals.segments ?? 0)
  add('supervision.tokens', segmentTotals.tokens ?? 0)
  add('supervision.tokensMissing', segmentTotals.tokensMissing ?? 0)
  for (const [currency, amountMinor] of Object.entries(segmentTotals.costs ?? {})) {
    add('supervision.amountMinor', amountMinor, currency)
  }
  add('supervision.sharedSegments', view.supervisors?.sharedSegments ?? 0)
  add('supervision.routeChanges', view.supervisors?.routeChanges ?? 0)
  add('supervision.replyHandoffs', view.supervisors?.replyHandoffs ?? 0)
  add('identity.observed', view.identity?.observations?.observed ?? 0)
  add('identity.divergent', view.identity?.observations?.divergent ?? 0)
  add('identity.unknown', view.identity?.observations?.unknown ?? 0)
  return toCsv(rows, [
    { key: 'metric', label: 'metric' },
    { key: 'value', label: 'value' },
    { key: 'currency', label: 'currency' },
  ])
}

export function serializeUxExport(view, format = 'json', { portable = false } = {}) {
  if (format === 'json') return serializeUxJson(view, { portable })
  if (format === 'portable.json') return serializeUxJson(view, { portable: true })
  if (format === 'requests.csv') {
    if (portable) {
      const error = new Error('Il CSV richieste non può essere esportato in modalità portabile')
      error.code = 'UX_EXPORT_PRIVATE_FORMAT'
      throw error
    }
    return buildUxRequestsCsv(view)
  }
  if (format === 'summary.csv') return buildUxSummaryCsv(view)
  const error = new Error(`Formato export UX non supportato: ${format}`)
  error.code = 'UX_EXPORT_FORMAT'
  throw error
}

export { sanitizeCsvCell }
