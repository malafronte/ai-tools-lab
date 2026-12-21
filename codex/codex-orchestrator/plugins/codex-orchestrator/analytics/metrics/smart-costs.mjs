// Prezzi e consumi canonici per Smart. Le allocazioni puntano alle righe
// `usage` originali: il prezzo viene calcolato con lo stesso costContext di
// economics/costs, senza importi dedotti dal totale o inseriti a mano.
const CURRENCY_VALUE = nano => nano === null ? null : nano / 1e9
const CURRENCY_RE = /^[A-Z]{3}$/
const smartDecisionStorageKey = (projectKey, decisionId) => `${projectKey}:${decisionId}`

export function isOpenAiUsage(row) {
  const provider = String(row?.provider || '').trim().toLowerCase()
  if (provider === 'openai') return true
  if (provider && provider !== 'unknown') return false
  return !String(row?.model || '').includes('/')
}

export function usageTokens(row) {
  if (Number.isFinite(row?.total_tokens) && row.total_tokens >= 0) return row.total_tokens
  const input = Number.isFinite(row?.input_tokens) && row.input_tokens >= 0 ? row.input_tokens : null
  const output = Number.isFinite(row?.output_tokens) && row.output_tokens >= 0 ? row.output_tokens : null
  if (input === null && output === null) return null
  return (input || 0) + (output || 0)
}

function pricedRows(rows, costCtx, fallbackCurrency) {
  if (!rows.length) return { values: {}, unknownMissing: false, rows: 0 }
  const values = {}
  let unknownMissing = false
  for (const row of rows) {
    const price = costCtx?.priceUsage?.(row)
    const ruleCurrency = typeof price?.currency === 'string' && CURRENCY_RE.test(price.currency)
      ? price.currency : null
    const currency = ruleCurrency || (
      CURRENCY_RE.test(fallbackCurrency) ? fallbackCurrency : 'USD'
    )
    if (!Number.isFinite(price?.nano) || price.nano < 0) {
      // Un listino assente non identifica una valuta: non inventare un
      // contenitore USD quando non esiste alcun prezzo noto per quella voce.
      if (ruleCurrency && price?.rule) values[ruleCurrency] = null
      else unknownMissing = true
      continue
    }
    if (values[currency] === null) continue
    values[currency] = (values[currency] ?? 0) + price.nano
  }
  return { values, unknownMissing, rows: rows.length }
}

function combine(parts, tokensByField) {
  const currencies = new Set()
  for (const part of Object.values(parts)) {
    for (const code of Object.keys(part.values || {})) currencies.add(code)
  }
  if (!currencies.size) return {}
  const out = {}
  for (const code of [...currencies].sort()) {
    const values = {}
    for (const [field, part] of Object.entries(parts)) {
      if (part.unknownMissing) values[field] = null
      else if (Object.hasOwn(part.values, code)) {
        values[field] = part.values[code] === null ? null : CURRENCY_VALUE(part.values[code])
      } else if (part.rows === 0) {
        const tokens = tokensByField[field]
        values[field] = tokens === 0 ? 0 : null
      } else {
        // Esistono righe in un'altra valuta: per questa valuta il totale non
        // è noto e non va confuso con zero.
        values[field] = null
      }
    }
    out[code] = values
  }
  return out
}

export function smartCostsFromUsage({
  allocations, usageRows, observedOpenAiTokens, observedExternalTokens, costCtx,
}) {
  const fallbackCurrency = costCtx?.pricing?.currency || 'USD'
  const byId = new Map(usageRows.map(row => [row.id, row]))
  const rows = allocations.map(item => byId.get(item.usage_id)).filter(Boolean)
  const openAiRows = rows.filter(isOpenAiUsage)
  const externalRows = rows.filter(row => !isOpenAiUsage(row))
  const openAi = pricedRows(openAiRows, costCtx, fallbackCurrency)
  const external = pricedRows(externalRows, costCtx, fallbackCurrency)
  return combine({ observedOpenAi: openAi, external }, {
    observedOpenAi: observedOpenAiTokens,
    external: observedExternalTokens,
  })
}

function withReference(base, previous) {
  const previousReference = {}
  for (const [code, value] of Object.entries(previous || {})) {
    if (!CURRENCY_RE.test(code) || value === null || typeof value !== 'object') continue
    const reference = Number.isFinite(value.referenceOpenAi) && value.referenceOpenAi >= 0
      ? value.referenceOpenAi : null
    if (Object.hasOwn(base, code) || reference !== null) previousReference[code] = reference
  }
  const codes = [...new Set([...Object.keys(base), ...Object.keys(previousReference)])].sort()
  const out = {}
  for (const code of codes) {
    const value = base[code]
    out[code] = {
      observedOpenAi: value?.observedOpenAi ?? null,
      external: value?.external ?? null,
      referenceOpenAi: previousReference[code] ?? null,
      complete: false,
    }
    out[code].complete = out[code].observedOpenAi !== null
      && out[code].external !== null && out[code].referenceOpenAi !== null
    if (value === undefined && out[code].referenceOpenAi === null) delete out[code]
  }
  return out
}

function smartDecisionKey(row) {
  return smartDecisionStorageKey(row.project_key, row.decision_id)
}

function previousCosts(decision) {
  try {
    return JSON.parse(decision.costs_by_currency_json || '{}')
  } catch {
    return {}
  }
}

export function computeSmartCosts(db, costCtx) {
  if (!costCtx) return {}
  const fallbackCurrency = costCtx.pricing?.currency || 'USD'
  const usageRows = db.prepare(`
    SELECT id, provider, model, at, input_tokens, cached_input_tokens, output_tokens,
           reasoning_tokens, reasoning_included, total_tokens
    FROM usage
  `).all()
  const allocations = db.prepare(`
    SELECT project_key, decision_id, usage_id FROM smart_usage_allocations
  `).all()
  const byDecision = new Map()
  for (const row of allocations) {
    const key = smartDecisionKey(row)
    if (!byDecision.has(key)) byDecision.set(key, [])
    byDecision.get(key).push(row)
  }
  const out = {}
  for (const decision of db.prepare(`
    SELECT project_key, decision_id, observed_external_tokens, observed_openai_tokens,
           external_tokens, costs_by_currency_json
    FROM smart_decisions
  `).all()) {
    const key = smartDecisionKey(decision)
    const previous = previousCosts(decision)
    const base = smartCostsFromUsage({
      allocations: byDecision.get(key) || [],
      usageRows,
      observedOpenAiTokens: decision.observed_openai_tokens,
      observedExternalTokens: decision.observed_external_tokens ?? decision.external_tokens,
      costCtx,
    })
    out[key] = withReference(base, previous)
  }
  return out
}

export function reconcileSmartCosts(db, costCtx) {
  if (!costCtx || !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='smart_decisions'").get()) {
    return 0
  }
  const costs = computeSmartCosts(db, costCtx)
  const update = db.prepare(`
    UPDATE smart_decisions SET costs_by_currency_json = ?
    WHERE project_key = ? AND decision_id = ?
  `)
  let changed = 0
  for (const row of db.prepare('SELECT project_key, decision_id FROM smart_decisions').all()) {
    const key = smartDecisionKey(row)
    if (!Object.hasOwn(costs, key)) continue
    update.run(JSON.stringify(costs[key]), row.project_key, row.decision_id)
    changed++
  }
  return changed
}
