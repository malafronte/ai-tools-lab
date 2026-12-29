import { catalog as ENGINE_CATALOG } from '../catalog.mjs'
import {
  resolveAnalyticsPaths,
  readJsonOptional,
  writeJsonAtomic0600,
  ensureDir0700,
  sha256Hex,
} from '../paths.mjs'

export const SUPPORTED_REGIMES = [
  'openai-free',
  'openai-subscription',
  'api-payg',
  'opencode-go',
  'openrouter',
  'local',
  'custom',
]

// Nessun prezzo inventato per modelli sconosciuti.
// L'utente può definire o aggiornare listini versionati in pricing.json.
export const DEFAULT_PRICING_CONFIG = {
  version: 1,
  currency: 'USD',
  versions: [],
  note: 'Aggiungi qui i listini verificati (per 1M token). I modelli privi di listino restano N/D.',
}

export const DEFAULT_SUBSCRIPTIONS_CONFIG = {
  version: 1,
  accounts: [
    {
      id: 'openai-default',
      provider: 'openai',
      regime: 'openai-subscription',
      label: 'Piano OpenAI (esempio da configurare)',
      monthlyFee: null,
      currency: 'USD',
      quotaWindow: null,
      notes: 'Imposta il canone reale o cambia il regime in api-payg / openai-free.',
    },
  ],
}

export function loadPricingConfig(codexHome) {
  const paths = resolveAnalyticsPaths(codexHome)
  const raw = readJsonOptional(paths.pricing, null)
  if (!raw || !Array.isArray(raw.versions)) {
    return { ...DEFAULT_PRICING_CONFIG, versions: [] }
  }
  return {
    version: raw.version || 1,
    currency: typeof raw.currency === 'string' && /^[A-Z]{3}$/.test(raw.currency) ? raw.currency : 'USD',
    versions: raw.versions,
    note: raw.note || '',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
  }
}

export function savePricingConfig(config, codexHome) {
  const paths = resolveAnalyticsPaths(codexHome)
  ensureDir0700(paths.analyticsDir)
  const versions = Array.isArray(config?.versions) ? config.versions : []
  const cleaned = {
    version: 1,
    currency: typeof config?.currency === 'string' && /^[A-Z]{3}$/.test(config.currency) ? config.currency : 'USD',
    versions: versions.map(v => ({
      id: v.id || `price:${sha256Hex([v.provider, v.model, v.access_channel || 'api', v.valid_from || '1970-01-01']).slice(0, 12)}`,
      provider: String(v.provider || 'openai'),
      model: String(v.model || ''),
      access_channel: String(v.access_channel || 'api'),
      currency: String(v.currency || 'USD'),
      input_per_m: Number.isFinite(v.input_per_m) && v.input_per_m >= 0 ? v.input_per_m : null,
      cache_per_m: Number.isFinite(v.cache_per_m) && v.cache_per_m >= 0 ? v.cache_per_m : null,
      output_per_m: Number.isFinite(v.output_per_m) && v.output_per_m >= 0 ? v.output_per_m : null,
      reasoning_per_m: Number.isFinite(v.reasoning_per_m) && v.reasoning_per_m >= 0 ? v.reasoning_per_m : null,
      per_request: Number.isFinite(v.per_request) && v.per_request >= 0 ? v.per_request : 0,
      valid_from: v.valid_from || '2020-01-01T00:00:00.000Z',
      valid_to: v.valid_to || null,
      source_note: typeof v.source_note === 'string' ? v.source_note.slice(0, 200) : '',
    })).filter(v => v.model),
    updatedAt: new Date().toISOString(),
  }
  writeJsonAtomic0600(paths.pricing, cleaned)
  return cleaned
}

export function loadSubscriptions(codexHome) {
  const paths = resolveAnalyticsPaths(codexHome)
  const raw = readJsonOptional(paths.subscriptions, null)
  if (!raw || !Array.isArray(raw.accounts)) return { ...DEFAULT_SUBSCRIPTIONS_CONFIG }
  return raw
}

export function saveSubscriptions(config, codexHome) {
  const paths = resolveAnalyticsPaths(codexHome)
  ensureDir0700(paths.analyticsDir)
  const accounts = Array.isArray(config?.accounts) ? config.accounts : []
  const cleaned = {
    version: 1,
    accounts: accounts.map(a => ({
      id: String(a.id || `acc:${sha256Hex([a.provider, a.regime, a.label]).slice(0, 10)}`),
      provider: String(a.provider || 'openai'),
      regime: SUPPORTED_REGIMES.includes(a.regime) ? a.regime : 'custom',
      label: String(a.label || a.provider || 'account').slice(0, 120),
      monthlyFee: Number.isFinite(a.monthlyFee) && a.monthlyFee >= 0 ? a.monthlyFee : null,
      currency: typeof a.currency === 'string' && /^[A-Z]{3}$/.test(a.currency) ? a.currency : 'USD',
      quotaWindow: typeof a.quotaWindow === 'string' ? a.quotaWindow.slice(0, 80) : null,
      notes: typeof a.notes === 'string' ? a.notes.slice(0, 240) : '',
    })),
    updatedAt: new Date().toISOString(),
  }
  writeJsonAtomic0600(paths.subscriptions, cleaned)
  return cleaned
}

export function findPricingRule(pricingConfig, { provider, model, at, accessChannel = null }) {
  const versions = pricingConfig?.versions || []
  if (!model || !versions.length) return null
  const ts = at ? Date.parse(at) : Date.now()
  const candidates = versions.filter(v => {
    if (v.model !== model) return false
    if (provider && v.provider && v.provider !== '*' && v.provider !== provider) return false
    if (accessChannel && v.access_channel && v.access_channel !== accessChannel) return false
    const from = v.valid_from ? Date.parse(v.valid_from) : -Infinity
    const to = v.valid_to ? Date.parse(v.valid_to) : Infinity
    return ts >= from && ts <= to
  })
  if (!candidates.length) return null
  // Preferisce corrispondenza provider esatta e valid_from più recente.
  candidates.sort((a, b) => {
    const provA = a.provider === provider ? 1 : 0
    const provB = b.provider === provider ? 1 : 0
    if (provA !== provB) return provB - provA
    return Date.parse(b.valid_from || 0) - Date.parse(a.valid_from || 0)
  })
  return candidates[0]
}

/**
 * Formula esatta in nanodollari (unità intere × 10^-9) per evitare errori floating point.
 * Se I include gli input in cache C e O include il reasoning R:
 *   costo = ((I - C) * p_in + C * p_cache + O * p_out) / 1_000_000 + per_request
 * Se !reasoningIncluded e reasoning_per_m è definito, somma anche R * reasoning_per_m.
 * Se manca un prezzo necessario ritorna null (MAI 0).
 */
export function calculateApiEquivalentNanodollars(usageRow, rule) {
  if (!rule) return null
  const hasIn = Number.isFinite(usageRow.input_tokens) && usageRow.input_tokens >= 0
  const hasOut = Number.isFinite(usageRow.output_tokens) && usageRow.output_tokens >= 0
  if (!hasIn && !hasOut) return null
  if (rule.input_per_m === null && rule.output_per_m === null) return null

  const I = hasIn ? usageRow.input_tokens : 0
  const C = Number.isFinite(usageRow.cached_input_tokens) && usageRow.cached_input_tokens >= 0
    ? Math.min(usageRow.cached_input_tokens, I)
    : 0
  const O = hasOut ? usageRow.output_tokens : 0
  const R = Number.isFinite(usageRow.reasoning_tokens) && usageRow.reasoning_tokens >= 0
    ? usageRow.reasoning_tokens
    : 0
  const reasoningIncluded = usageRow.reasoning_included !== 0

  if (hasIn && rule.input_per_m === null) return null
  if (hasOut && rule.output_per_m === null) return null

  const pIn = rule.input_per_m ?? 0
  const pCache = rule.cache_per_m !== null && rule.cache_per_m !== undefined ? rule.cache_per_m : pIn
  const pOut = rule.output_per_m ?? 0

  const uncachedIn = Math.max(0, I - C)
  let totalUsd = (uncachedIn * pIn + C * pCache + O * pOut) / 1_000_000

  if (!reasoningIncluded && R > 0) {
    const pReas = rule.reasoning_per_m !== null && rule.reasoning_per_m !== undefined ? rule.reasoning_per_m : pOut
    totalUsd += (R * pReas) / 1_000_000
  }

  if (Number.isFinite(rule.per_request) && rule.per_request > 0) {
    const allocationFraction = Number.isFinite(usageRow.allocationFraction)
      ? Math.max(0, Math.min(1, usageRow.allocationFraction))
      : 1
    totalUsd += rule.per_request * allocationFraction
  }

  return Math.round(totalUsd * 1e9)
}

export function nanoToUnits(nano) {
  if (nano === null || nano === undefined || !Number.isFinite(nano)) return null
  return nano / 1e9
}

export function buildCostContext(db, codexHome) {
  const pricing = loadPricingConfig(codexHome)
  const subscriptions = loadSubscriptions(codexHome)
  const subByProvider = new Map()
  for (const acc of subscriptions.accounts || []) {
    if (acc.provider && !subByProvider.has(acc.provider)) {
      subByProvider.set(acc.provider, acc)
    }
  }

  // Mappa addebiti già registrati (es. ricevute OpenRouter da cache-requests.jsonl).
  const reportedByUsage = new Map()
  let cacheDiscountTotalNano = 0
  let cacheDiscountRows = 0
  let providerReportedTotalNano = 0
  let providerReportedRows = 0

  if (db) {
    const rows = db.prepare('SELECT usage_id, amount_nanodollars, currency, cost_kind, cache_discount_nanodollars, quality FROM charges').all()
    for (const r of rows) {
      reportedByUsage.set(r.usage_id, r)
      if (Number.isFinite(r.amount_nanodollars)) {
        providerReportedTotalNano += r.amount_nanodollars
        providerReportedRows++
      }
      if (Number.isFinite(r.cache_discount_nanodollars)) {
        cacheDiscountTotalNano += r.cache_discount_nanodollars
        cacheDiscountRows++
      }
    }
  }

  return {
    pricing,
    subscriptions,
    subByProvider,
    reportedByUsage,
    providerReportedTotalNano,
    providerReportedRows,
    cacheDiscountTotalNano,
    cacheDiscountRows,
    priceUsage(u) {
      const rule = findPricingRule(pricing, { provider: u.provider, model: u.model, at: u.at })
      const nano = calculateApiEquivalentNanodollars(u, rule)
      return {
        nano,
        usd: nanoToUnits(nano),
        currency: rule?.currency || pricing.currency,
        rule,
      }
    },
    isFixedSubscription(provider) {
      const acc = subByProvider.get(provider)
      return acc && ['openai-subscription', 'opencode-go'].includes(acc.regime)
    },
  }
}

function buildDynamicBaselines(pricingConfig = null) {
  const out = {}
  const pricingFlags = modelId => {
    const rule = pricingConfig ? findPricingRule(pricingConfig, { model: modelId }) : null
    const hasPricing = Boolean(rule)
    const isFree = Boolean(rule && (rule.input_per_m === 0 || rule.input_per_m === null) && (rule.output_per_m === 0 || rule.output_per_m === null))
    return { hasPricing, isFree }
  }
  const shortOf = id => {
    if (id.includes('astra')) return 'astra'
    if (id.includes('sol')) return 'sol'
    if (id.includes('luna')) return 'luna'
    return id.replace(/[^a-z0-9]+/gi, '-').toLowerCase()
  }
  for (const [modelId, efforts] of Object.entries(ENGINE_CATALOG)) {
    const base = shortOf(modelId)
    const flags = pricingFlags(modelId)
    for (const effort of efforts) {
      const key = `${base}-${effort}`
      if (!out[key]) {
        out[key] = {
          provider: modelId.includes('/') ? modelId.split('/')[0] : 'openai',
          model: modelId,
          effort,
          label: `Tutto ${base[0].toUpperCase()}${base.slice(1)} ${effort}`,
          ...flags,
        }
      }
    }
  }
  for (const rule of pricingConfig?.versions || []) {
    if (!rule.model) continue
    const key = `${rule.provider || 'custom'}-${rule.model}`.replace(/[^a-z0-9-]+/gi, '-').toLowerCase()
    if (!out[key]) {
      const isFree = (rule.input_per_m === 0 || rule.input_per_m === null) && (rule.output_per_m === 0 || rule.output_per_m === null)
      out[key] = {
        provider: rule.provider || 'custom',
        model: rule.model,
        effort: null,
        label: `Listino ${rule.model}`,
        hasPricing: true,
        isFree,
      }
    }
  }
  return out
}

export function getBaselineCatalog(pricingConfig = null) {
  return buildDynamicBaselines(pricingConfig)
}

// ---------------------------------------------------------------------------
// Ticket V3-07: indice prezzi per il riepilogo di risparmio a 3 modalità.
//
// `computeSavingsSummary` accetta un listino sintetico per modello ed effort:
//   { currency: 'USD', models: { '<modello>': { '<effort>': 0.04 } } }
// dove il numero è il prezzo (o l'equivalente API) per 1.000 token. Una voce
// può anche essere { amount, currency } per listini in valute diverse.
// Un prezzo mancante resta `null` (N/D): non viene mai sostituito da 0 e non
// viene mai preso in prestito da un altro effort o da un'altra valuta.
// ---------------------------------------------------------------------------

export const DEFAULT_SAVINGS_BASELINE_KEY = 'astra-medium'
export const DEFAULT_SAVINGS_MODE = 'all'
export const DEFAULT_SAVINGS_PRICING_CURRENCY = 'USD'
export const SAVINGS_MODES = Object.freeze(['openai-only', 'hybrid', 'external-only', 'all'])

const SAVINGS_EFFORT_LEVELS = Object.freeze(['minimal', 'low', 'medium', 'high', 'max'])
const CURRENCY_CODE_RE = /^[A-Z]{3}$/

function normalizeSavingsCurrency(value, fallback = DEFAULT_SAVINGS_PRICING_CURRENCY) {
  return typeof value === 'string' && CURRENCY_CODE_RE.test(value.trim().toUpperCase())
    ? value.trim().toUpperCase()
    : fallback
}

function normalizeSavingsPriceValue(value, defaultCurrency) {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return { amount: value, currency: defaultCurrency }
  }
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const amount = typeof value.amount === 'number' && Number.isFinite(value.amount) && value.amount >= 0
      ? value.amount
      : (typeof value.usd === 'number' && Number.isFinite(value.usd) && value.usd >= 0 ? value.usd : null)
    return {
      amount,
      currency: normalizeSavingsCurrency(value.currency, defaultCurrency),
    }
  }
  // Valore assente o non numerico: prezzo non disponibile, mai 0.
  return { amount: null, currency: defaultCurrency }
}

export function buildSavingsPricing(pricing = null) {
  const defaultCurrency = normalizeSavingsCurrency(pricing?.currency)
  const models = new Map()
  const rawModels = pricing && typeof pricing.models === 'object' && pricing.models !== null && !Array.isArray(pricing.models)
    ? pricing.models
    : {}
  for (const [model, efforts] of Object.entries(rawModels)) {
    if (typeof model !== 'string' || model.length === 0) continue
    if (efforts === null || typeof efforts !== 'object' || Array.isArray(efforts)) continue
    const table = new Map()
    for (const [effort, value] of Object.entries(efforts)) {
      const key = String(effort).trim().toLowerCase()
      if (!key) continue
      table.set(key, normalizeSavingsPriceValue(value, defaultCurrency))
    }
    models.set(model, table)
  }
  return {
    kind: 'cxo-savings-pricing-index',
    currency: defaultCurrency,
    models,
    provided: models.size > 0,
  }
}

function savingsShortName(value) {
  const id = String(value ?? '').toLowerCase()
  if (!id) return null
  if (id.includes('astra')) return 'astra'
  if (id.includes('sol')) return 'sol'
  if (id.includes('luna')) return 'luna'
  return null
}

function inferProviderFromModelId(model) {
  const id = String(model ?? '')
  if (!id) return null
  return id.includes('/') ? id.split('/')[0] : 'openai'
}

function capitalize(value) {
  return value.length > 0 ? value[0].toUpperCase() + value.slice(1) : value
}

function savingsBaselineLabel(name, effort, model) {
  if (!model) return name
  const short = savingsShortName(model) ?? model
  return `Tutto ${capitalize(short)}${effort ? ` ${effort}` : ''}`
}

function uniqueSavingsModelKey(pricingIndex, model) {
  if (!pricingIndex || typeof model !== 'string' || model.length === 0) return null
  if (pricingIndex.models.has(model)) return model
  const shortName = savingsShortName(model)
  const candidates = []
  for (const key of pricingIndex.models.keys()) {
    if (key === model) return key
    if (shortName !== null && savingsShortName(key) === shortName) { candidates.push(key); continue }
    if (key.endsWith(`/${model}`) || model.endsWith(`/${key}`)) candidates.push(key)
  }
  return candidates.length === 1 ? candidates[0] : null
}

// Prezzo per (modello, effort) dal listino sintetico. Senza prezzo esatto
// per l'effort richiesto la risposta è `null`: nessun prestito tra effort.
export function lookupSavingsPrice(pricingIndex, { model, effort = null } = {}) {
  if (!pricingIndex || typeof model !== 'string' || model.length === 0) return null
  const key = uniqueSavingsModelKey(pricingIndex, model)
  const table = key === null ? null : pricingIndex.models.get(key)
  if (!table) return null
  const wanted = typeof effort === 'string' && effort.trim().length > 0 ? effort.trim().toLowerCase() : null
  if (wanted !== null) {
    return table.has(wanted) ? table.get(wanted) : null
  }
  const values = [...table.values()].filter(value => value && value.amount !== null)
  return values.length === 1 ? values[0] : null
}

/**
 * Risolve una baseline (`astra-medium`, `sol-high`, `luna-low`, ...) sul
 * listino sintetico. La chiave è `nome-effort`; il nome segue gli alias dei
 * modelli del catalogo (astra, sol, luna) e accetta anche l'identificativo
 * esatto del modello. Se il modello o il prezzo non esistono, `available`
 * resta false e `price` vale `null` (mostrato come N/D, mai 0).
 */
export function resolveSavingsBaseline(pricingIndex, baselineKey = DEFAULT_SAVINGS_BASELINE_KEY) {
  const index = pricingIndex ?? buildSavingsPricing(null)
  const key = typeof baselineKey === 'string' && baselineKey.trim().length > 0
    ? baselineKey.trim()
    : DEFAULT_SAVINGS_BASELINE_KEY
  const parts = key.split('-').filter(part => part.length > 0)
  let effort = null
  if (parts.length > 1 && SAVINGS_EFFORT_LEVELS.includes(parts[parts.length - 1].toLowerCase())) {
    effort = parts.pop().toLowerCase()
  }
  const name = parts.join('-')
  const candidates = []
  if (index.models.has(name)) candidates.push(name)
  const shortName = savingsShortName(name)
  for (const model of index.models.keys()) {
    if (candidates.includes(model)) continue
    if (shortName !== null && savingsShortName(model) === shortName) candidates.push(model)
    else if (shortName === null && model.toLowerCase().startsWith(name.toLowerCase())) candidates.push(model)
  }
  const hasEffortPrice = model => {
    if (effort === null) return false
    const table = index.models.get(model)
    const value = table?.get(effort)
    return Boolean(value && value.amount !== null)
  }
  candidates.sort((a, b) => {
    const ea = hasEffortPrice(a) ? 0 : 1
    const eb = hasEffortPrice(b) ? 0 : 1
    if (ea !== eb) return ea - eb
    if (a.length !== b.length) return a.length - b.length
    return a.localeCompare(b)
  })
  const model = candidates[0] ?? null
  const price = model ? lookupSavingsPrice(index, { model, effort }) : null
  return {
    key,
    provider: model ? inferProviderFromModelId(model) : null,
    model,
    effort,
    label: savingsBaselineLabel(name, effort, model),
    price: price ?? null,
    available: Boolean(model && price && price.amount !== null),
  }
}

export function computeCostSummary(usageRows, costCtx, { includeGlobalReceipts = false } = {}) {
  let apiEquivNano = 0
  let pricedCount = 0
  let unpricedCount = 0
  let fixedSubEquivAvoided = 0
  const byProvider = new Map()
  const byModel = new Map()
  const byDay = new Map()

  const byCurrency = new Map()
  for (const u of usageRows) {
    if (u.source === 'codex-router-cache') continue
    const p = costCtx.priceUsage(u)
    const prov = u.provider || 'unknown'
    const mod = u.model || 'unknown'
    const day = (u.at || '').slice(0, 10) || 'sconosciuto'

    if (!byProvider.has(prov)) {
      byProvider.set(prov, {
        provider: prov,
        requests: 0,
        tokens: 0,
        apiEquivNano: 0,
        pricedCount: 0,
        unpricedCount: 0,
        regime: costCtx.subByProvider.get(prov)?.regime || 'api-payg',
      })
    }
    const pv = byProvider.get(prov)
    pv.requests++
    pv.tokens += u.total_tokens || 0

    if (!byModel.has(mod)) {
      byModel.set(mod, { model: mod, provider: prov, requests: 0, tokens: 0, apiEquivNano: 0, pricedCount: 0 })
    }
    const mv = byModel.get(mod)
    mv.requests++
    mv.tokens += u.total_tokens || 0

    if (!byDay.has(day)) {
      byDay.set(day, { day, apiEquivNano: 0, pricedCount: 0, tokens: 0, requests: 0 })
    }
    const dv = byDay.get(day)
    dv.tokens += u.total_tokens || 0
    dv.requests++

    if (p.nano !== null) {
      const cur = p.currency || costCtx.pricing.currency
      byCurrency.set(cur, (byCurrency.get(cur) || 0) + p.nano)
      apiEquivNano += p.nano
      pricedCount++
      pv.apiEquivNano += p.nano
      pv.pricedCount++
      mv.apiEquivNano += p.nano
      mv.pricedCount++
      dv.apiEquivNano += p.nano
      dv.pricedCount++
      if (costCtx.isFixedSubscription(prov)) fixedSubEquivAvoided++
    } else {
      unpricedCount++
      pv.unpricedCount++
    }
  }

  const mixedCurrencies = byCurrency.size > 1
  const totalRequests = pricedCount + unpricedCount
  // FIX-07: scope charges sulle sole righe usage filtrate se presenti un filtro run/progetto/periodo;
  // include anche le ricevute provider `codex-router-cache` quando il chiamante passa una vista non ristretta a run_id.
  let scopedReportedNano = 0
  let scopedReportedRows = 0
  let scopedCacheDiscountNano = 0
  let scopedCacheDiscountRows = 0
  const filteredIds = new Set(usageRows.map(u => u.id))
  const hasAnyUsage = usageRows.length > 0
  for (const [uid, chg] of costCtx.reportedByUsage.entries()) {
    const matchById = hasAnyUsage && filteredIds.has(uid)
    const matchCacheReceipt = includeGlobalReceipts && chg.cost_kind === 'provider_reported'
    if (!matchById && !matchCacheReceipt) continue
    if (Number.isFinite(chg.amount_nanodollars)) {
      scopedReportedNano += chg.amount_nanodollars
      scopedReportedRows++
    }
    if (Number.isFinite(chg.cache_discount_nanodollars)) {
      scopedCacheDiscountNano += chg.cache_discount_nanodollars
      scopedCacheDiscountRows++
    }
  }
  const hasScopedOrGlobal = scopedReportedRows
  const hasCacheScoped = scopedCacheDiscountRows
  const currencyTotals = Object.fromEntries([...byCurrency.entries()].map(([k, v]) => [k, nanoToUnits(v)]))
  return {
    currency: mixedCurrencies ? 'MIXED' : ([...byCurrency.keys()][0] || costCtx.pricing.currency),
    mixedCurrencies,
    byCurrency: currencyTotals,
    panels: {
      observedBilled: {
        label: 'Addebiti osservati',
        amount: null,
        status: 'unavailable',
        reason: 'Nessuna importazione diretta di fatture bancarie; usare listini o ricevute provider.',
      },
      providerReported: {
        label: 'Riportato dal provider',
        amount: hasScopedOrGlobal > 0 ? nanoToUnits(scopedReportedNano) : null,
        rows: hasScopedOrGlobal,
        currency: 'USD',
      },
      apiEquivalent: {
        label: 'Equivalente API',
        amount: mixedCurrencies ? null : (pricedCount > 0 ? nanoToUnits(apiEquivNano) : null),
        pricedRequests: pricedCount,
        unpricedRequests: unpricedCount,
        coveragePct: totalRequests > 0 ? Math.round((pricedCount / totalRequests) * 1000) / 10 : null,
        ...(mixedCurrencies ? { reason: 'Valute multiple senza tasso di cambio: consultare byCurrency.' } : {}),
      },
      subscriptionQuota: {
        label: 'Quota abbonamenti',
        fixedSubRequests: fixedSubEquivAvoided,
        accounts: costCtx.subscriptions?.accounts || [],
      },
      verifiableMonetarySavings: {
        label: 'Risparmio monetario verificabile',
        amount: fixedSubEquivAvoided > 0 && unpricedCount === 0 ? 0 : null,
        note: 'Un minor consumo equivalente non riduce un canone mensile già pagato.',
      },
      cacheDiscount: {
        label: 'Sconto cache separato',
        amount: hasCacheScoped > 0 ? nanoToUnits(scopedCacheDiscountNano) : null,
        rows: hasCacheScoped,
        note: 'Lo sconto cache è separato e non va sommato al risparmio di orchestrazione.',
      },
    },
    byProvider: [...byProvider.values()].map(x => ({
      ...x,
      apiEquiv: x.pricedCount > 0 ? nanoToUnits(x.apiEquivNano) : null,
    })),
    byModel: [...byModel.values()].map(x => ({
      ...x,
      apiEquiv: x.pricedCount > 0 ? nanoToUnits(x.apiEquivNano) : null,
    })),
    daily: [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)).map(d => ({
      ...d,
      apiEquiv: d.pricedCount > 0 ? nanoToUnits(d.apiEquivNano) : null,
    })),
  }
}

// Keep approval checks in usage reports, outside both sides of savings comparisons.
export function isAutoReview(row) {
  return String(row?.model ?? '').trim().toLowerCase() === 'codex-auto-review'
}

function isSavingsUsage(row) {
  return !isAutoReview(row) && row.source !== 'codex-router-cache' && row.attribution_status !== 'superseded'
}

export function simulateSavings(usageRows, costCtx, baselineKey = 'astra-medium', {
  mode = 'constant_tokens',
  fixedSubscriptionNote = true,
  taskContext = null,
} = {}) {
  const baselines = buildDynamicBaselines(costCtx.pricing)
  const baseline = baselines[baselineKey]
  if (!baseline) {
    throw new Error(`Baseline sconosciuta: ${baselineKey}`)
  }
  const actualRows = usageRows.filter(isSavingsUsage)

  // REV2-07, REV8-01, REV10-01/02/04 e REV11-01/02/03: calcolo reale per_verified_task
  // con costo osservato canonico indipendente dalla baseline, confronto limitato ai task
  // interamente confrontabili nella stessa valuta e copertura riferita alle esecuzioni concluse.
  if (mode === 'per_verified_task') {
    const verifiedTasks = Number.isInteger(taskContext?.verifiedTasks) ? taskContext.verifiedTasks : 0
    const costedVerifiedTasks = Number.isInteger(taskContext?.costedVerifiedTasks) ? taskContext.costedVerifiedTasks : verifiedTasks
    const costedStrategyTasks = Number.isInteger(taskContext?.costedStrategyTasks)
      ? taskContext.costedStrategyTasks
      : costedVerifiedTasks
    const partiallyCostedVerifiedTasks = Number(taskContext?.partiallyCostedVerifiedTasks || 0)
    const concludedTasks = Number.isInteger(taskContext?.concludedTasks) ? taskContext.concludedTasks : null
    const unpricedConcludedRuns = Number.isInteger(taskContext?.unpricedConcludedRuns) ? taskContext.unpricedConcludedRuns : null
    const strategyCoveragePct = taskContext?.strategyCoveragePct ?? null
    const verifiedTaskCoveragePct = taskContext?.verifiedTaskCoveragePct !== undefined && taskContext?.verifiedTaskCoveragePct !== null
      ? taskContext.verifiedTaskCoveragePct
      : (verifiedTasks > 0 ? Math.round((costedVerifiedTasks / verifiedTasks) * 1000) / 10 : null)
    const taskCostCoveragePct = verifiedTaskCoveragePct
    const attemptCoveragePct = taskContext?.attemptCoveragePct ?? null
    const knownPartialCost = taskContext?.knownPartialCost ?? null
    const round6 = v => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 1e6) / 1e6)
    const round9 = v => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 1e9) / 1e9)
    const round1 = v => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 10) / 10)
    const defaultCur = costCtx.pricing.currency || 'USD'
    // REV10-04: spesa delle attività ancora in corso, mostrata separatamente.
    const activeSummary = {
      activeCost: taskContext?.activeCost ?? null,
      activeCurrency: taskContext?.activeCurrency ?? null,
      activeByCurrency: taskContext?.activeByCurrency ?? null,
      activeTasks: Number(taskContext?.activeTasks || 0),
      activeCostedTasks: Number(taskContext?.activeCostedTasks || 0),
    }
    const emptyComparison = {
      costedStrategyTasks,
      meanSuccessfulTaskCost: null,
      comparableRuns: 0,
      comparableVerifiedTasks: 0,
      comparableFailedRuns: 0,
      comparableStoppedRuns: 0,
      comparisonTaskCoveragePct: null,
      comparableActualCostTotal: null,
      comparableBaselineCostTotal: null,
      comparableSavingsTotal: null,
      comparableActualCostPerVerifiedTask: null,
      comparableBaselineCostPerVerifiedTask: null,
    }
    const commonMeta = {
      method: 'per_verified_task',
      methodLabel: 'Costo atteso per task verificato (inclusi recuperi)',
      baseline: baselineKey,
      baselineLabel: baseline.label,
      baselineModel: baseline.model,
      baselineEffort: baseline.effort,
      verifiedTasks,
      costedVerifiedTasks,
      partiallyCostedVerifiedTasks,
      knownPartialCost,
      costedStrategyTasks,
      concludedTasks,
    }
    const preferredRows = Array.isArray(taskContext?.costedAttributedUsageRows)
      ? taskContext.costedAttributedUsageRows
      : (Array.isArray(taskContext?.attributedUsageRows) ? taskContext.attributedUsageRows : actualRows)
    const targetRows = preferredRows.filter(isSavingsUsage)

    // REV11-01: il costo osservato è canonico e indipendente dalla baseline.
    // Se taskContext non porta i dati del motore economico (chiamate dirette), viene
    // ricostruito dalle sole righe correnti concluse e valorizzate.
    const hasCanonicalObserved = Boolean(taskContext) && !preferredRows.some(isAutoReview)
      && Object.prototype.hasOwnProperty.call(taskContext, 'observedStrategyCost')
    let observedTotal = null
    let observedCurrency = null
    let observedByCurrency = null
    if (hasCanonicalObserved) {
      observedTotal = taskContext.observedStrategyCost
      observedCurrency = taskContext.observedStrategyCurrency ?? null
      observedByCurrency = taskContext.observedStrategyByCurrency ?? null
    } else {
      const fallbackMap = new Map()
      for (const u of targetRows) {
        const p = costCtx.priceUsage(u)
        if (p.nano !== null) {
          const cur = p.currency || defaultCur
          fallbackMap.set(cur, (fallbackMap.get(cur) || 0) + p.nano)
        }
      }
      if (fallbackMap.size === 1) {
        const [[cur, nano]] = [...fallbackMap.entries()]
        observedTotal = nanoToUnits(nano)
        observedCurrency = cur
        observedByCurrency = { [cur]: nanoToUnits(nano) }
      } else if (fallbackMap.size > 1) {
        observedTotal = null
        observedCurrency = 'MIXED'
        observedByCurrency = Object.fromEntries([...fallbackMap.entries()].map(([c, n]) => [c, nanoToUnits(n)]))
      }
    }
    const observedPerTask = observedTotal !== null && costedVerifiedTasks > 0
      ? observedTotal / costedVerifiedTasks
      : null
    const allConcludedFullyCosted = strategyCoveragePct !== null && strategyCoveragePct !== undefined
      ? (strategyCoveragePct === 100 && Number(unpricedConcludedRuns ?? 0) === 0)
      : true
    const effectivePerTask = observedPerTask !== null
      && costedVerifiedTasks === verifiedTasks
      && verifiedTasks > 0
      && allConcludedFullyCosted
      ? observedPerTask
      : null
    const observedByCurrencyResolved = observedByCurrency || (
      observedTotal !== null && observedCurrency && observedCurrency !== 'MIXED'
        ? { [observedCurrency]: observedTotal }
        : null
    )
    const observedPerTaskByCurrency = observedByCurrencyResolved && costedVerifiedTasks > 0
      ? Object.fromEntries(Object.entries(observedByCurrencyResolved).map(([cur, amount]) => [cur, amount / costedVerifiedTasks]))
      : null
    const effectiveByCurrency = taskContext?.effectiveStrategyByCurrency ?? null
    const effectivePerTaskByCurrency = effectiveByCurrency
      && verifiedTasks > 0
      && costedVerifiedTasks === verifiedTasks
      && allConcludedFullyCosted
      ? Object.fromEntries(Object.entries(effectiveByCurrency).map(([cur, amount]) => [cur, amount / costedVerifiedTasks]))
      : null
    const observedFields = {
      observedCostPerVerifiedTask: round6(observedPerTask),
      observedCurrency,
      observedByCurrency: observedByCurrencyResolved,
      observedCostPerVerifiedTaskByCurrency: observedPerTaskByCurrency,
      observedStrategyCost: round9(observedTotal),
      effectiveCostPerVerifiedTask: round6(effectivePerTask),
      effectiveStrategyCost: taskContext?.effectiveStrategyCost ?? null,
      effectiveStrategyByCurrency: effectiveByCurrency,
      effectiveCostPerVerifiedTaskByCurrency: effectivePerTaskByCurrency,
      strategyCoveragePct,
      verifiedTaskCoveragePct,
      unpricedConcludedRuns,
      concludedTasks,
      ...activeSummary,
    }
    const emptyResultBase = {
      ...commonMeta,
      ...observedFields,
      ...emptyComparison,
      taskCostCoveragePct,
      attemptCoveragePct,
      currency: observedCurrency || defaultCur,
      comparisonCurrency: null,
      pricingCoveragePct: null,
      currencyMismatch: false,
      comparisonAvailable: false,
      actualEquivalent: round6(observedPerTask),
      baselineEquivalent: null,
      actualCostPerVerifiedTask: round6(observedPerTask),
      baselineCostPerVerifiedTask: null,
      savingsAbsolute: null,
      savingsPct: null,
      isCostIncrease: false,
    }

    if (targetRows.length === 0) {
      return {
        ...emptyResultBase,
        failedAttemptsIncluded: Number(taskContext?.failedAttempts || 0),
        workerTokensIncluded: Number(taskContext?.workerTokens || 0),
        supervisorTokensIncluded: Number(taskContext?.supervisorTokens || 0),
        unrelatedTokensExcluded: Number(taskContext?.unrelatedTokens || 0),
        totalRequests: 0,
        comparableRequests: 0,
        requestCoveragePct: null,
        coveragePct: taskCostCoveragePct,
        isCostIncrease: false,
        reason: verifiedTasks <= 0
          ? 'Nessun task verificato nel perimetro selezionato.'
          : (costedVerifiedTasks <= 0
              ? 'Nessun task verificato con telemetria economica completa nel perimetro selezionato.'
              : 'Nessun consumo attribuito ai task verificati completamente valorizzati nel perimetro selezionato.'),
        assumptions: [
          'Costo per task verificato = (worker + recuperi + supervisore verificato) / task verificati completamente valorizzati.',
          'Le conversazioni Codex non collegate a un task orchestrato vengono escluse.',
        ],
      }
    }
    const baseRes = simulateSavings(targetRows, costCtx, baselineKey, { mode: 'constant_tokens', fixedSubscriptionNote })

    // REV9-01, REV9-03, REV10-01/02 e REV11-01: il confronto usa esclusivamente
    // i task interamente confrontabili nella stessa valuta. Il costo osservato
    // arriva dal motore economico canonico e non dipende dalla baseline.
    const comparisonGroups = new Map()
    const rowComparableByCurrency = new Map()
    for (const u of targetRows) {
      const actualPrice = costCtx.priceUsage(u)
      const groupKey = u.allocatedRunId || u.run_id || '__aggregate__'
      if (!comparisonGroups.has(groupKey)) {
        comparisonGroups.set(groupKey, {
          rows: 0,
          allComparable: true,
          currencies: new Set(),
          actualNano: 0,
          baselineNano: 0,
          hasComparablePrice: false,
          currencyMismatch: false,
        })
      }
      const group = comparisonGroups.get(groupKey)
      group.rows++
      const baseRule = findPricingRule(costCtx.pricing, {
        provider: baseline.provider,
        model: baseline.model,
        at: u.at,
      })
      const baseNanoForRow = calculateApiEquivalentNanodollars(u, baseRule)
      if (actualPrice.nano === null || baseNanoForRow === null) {
        group.allComparable = false
        continue
      }
      const actualCurrency = actualPrice.currency || defaultCur
      const baseCurrency = baseRule?.currency || defaultCur
      if (actualCurrency !== baseCurrency) {
        group.allComparable = false
        group.currencyMismatch = true
        continue
      }
      group.currencies.add(actualCurrency)
      group.actualNano += actualPrice.nano
      group.baselineNano += baseNanoForRow
      group.hasComparablePrice = true
      // Somma per singola richiesta: usata solo dal fallback aggregato privo di run_id.
      if (!rowComparableByCurrency.has(actualCurrency)) {
        rowComparableByCurrency.set(actualCurrency, { actualNano: 0, baselineNano: 0, rows: 0 })
      }
      const rc = rowComparableByCurrency.get(actualCurrency)
      rc.actualNano += actualPrice.nano
      rc.baselineNano += baseNanoForRow
      rc.rows++
    }
    for (const group of comparisonGroups.values()) {
      if (group.currencies.size > 1) {
        group.allComparable = false
        group.currencyMismatch = true
      }
    }

    const hasTaskIds = targetRows.some(u => u.allocatedRunId || u.run_id)
    const runStatusLookup = (runId) => {
      const map = taskContext?.runStatusById
      if (!map) return null
      if (map instanceof Map) return map.get(runId) ?? null
      return map[runId] ?? null
    }
    let comparisonCurrency = null
    let comparableRuns = 0
    let comparableRows = 0
    let comparableVerifiedTasks = 0
    let comparableFailedRuns = 0
    let comparableStoppedRuns = 0
    let comparableActualNano = 0
    let comparableBaselineNano = 0
    let comparableActualTotal = null
    let comparableBaselineTotal = null
    let excludedForCurrencyRuns = 0
    let excludedMixedCurrencyRuns = 0
    // REV12-06: priorità alle valute con risultati verificati confrontabili,
    // poi al numero di verificati, alle esecuzioni totali e alla valuta predefinita.
    const rankCurrencies = entries => [...entries].sort((a, b) => {
      const verifiedDiff = (b[1].verifiedRuns || 0) - (a[1].verifiedRuns || 0)
      if (verifiedDiff !== 0) return verifiedDiff
      const totalA = a[1].totalRuns ?? a[1].weight ?? 0
      const totalB = b[1].totalRuns ?? b[1].weight ?? 0
      const diff = totalB - totalA
      if (diff !== 0) return diff
      if (a[0] === defaultCur && b[0] !== defaultCur) return -1
      if (b[0] === defaultCur && a[0] !== defaultCur) return 1
      return a[0].localeCompare(b[0])
    })
    if (hasTaskIds) {
      const selectedGroupIds = new Set()
      const candidatesByCurrency = new Map()
      const hasStatusMap = Boolean(taskContext?.runStatusById)
      for (const [groupId, group] of comparisonGroups.entries()) {
        if (!group.allComparable || group.currencies.size !== 1 || !group.hasComparablePrice) continue
        const cur = [...group.currencies][0]
        if (!candidatesByCurrency.has(cur)) {
          candidatesByCurrency.set(cur, { weight: 0, totalRuns: 0, verifiedRuns: 0, groups: [] })
        }
        const bucket = candidatesByCurrency.get(cur)
        const status = hasStatusMap ? runStatusLookup(groupId) : 'verified'
        const isVerified = !hasStatusMap || status === 'verified'
        bucket.weight++
        bucket.totalRuns++
        if (isVerified) bucket.verifiedRuns++
        bucket.groups.push({ groupId, group })
      }
      const ranked = rankCurrencies(candidatesByCurrency)
      if (ranked.length > 0) {
        comparisonCurrency = ranked[0][0]
        excludedForCurrencyRuns += ranked.slice(1).reduce((s, [, b]) => s + b.groups.length, 0)
        for (const { groupId, group } of ranked[0][1].groups) {
          selectedGroupIds.add(groupId)
          comparableRuns++
          comparableRows += group.rows
          comparableActualNano += group.actualNano
          comparableBaselineNano += group.baselineNano
          if (!hasStatusMap) {
            // Compatibilità per chiamate dirette prive di mappa stati: ogni gruppo confrontabile è un task verificato.
            comparableVerifiedTasks++
            continue
          }
          const status = runStatusLookup(groupId)
          if (status === 'verified') comparableVerifiedTasks++
          else if (status === 'failed') comparableFailedRuns++
          else if (status !== null && status !== undefined && status !== 'active') comparableStoppedRuns++
        }
      }
      for (const [groupId, group] of comparisonGroups.entries()) {
        if (group.currencies.size > 1) {
          excludedMixedCurrencyRuns++
          excludedForCurrencyRuns++
        } else if (!selectedGroupIds.has(groupId) && group.currencyMismatch) {
          excludedForCurrencyRuns++
        }
      }
    } else {
      const candidates = new Map()
      for (const [cur, rc] of rowComparableByCurrency.entries()) {
        candidates.set(cur, {
          weight: rc.rows,
          totalRuns: rc.rows,
          verifiedRuns: rc.rows,
          ...rc,
        })
      }
      const ranked = rankCurrencies(candidates)
      if (ranked.length > 0) {
        comparisonCurrency = ranked[0][0]
        const chosen = ranked[0][1]
        excludedForCurrencyRuns += ranked.slice(1).reduce((s, [, b]) => s + b.rows, 0)
        for (const [, g] of comparisonGroups.entries()) if (g.currencyMismatch) excludedForCurrencyRuns++
        comparableRows = chosen.rows
        comparableActualNano = chosen.actualNano
        comparableBaselineNano = chosen.baselineNano
        comparableVerifiedTasks = targetRows.length > 0
          ? (comparableRows === targetRows.length
              ? costedVerifiedTasks
              : Math.round(costedVerifiedTasks * (comparableRows / targetRows.length)))
          : 0
        comparableRuns = comparableVerifiedTasks
      }
    }
    const comparisonAvailable = comparableRuns > 0 && comparisonCurrency !== null
    if (comparisonAvailable) {
      comparableActualTotal = nanoToUnits(comparableActualNano)
      comparableBaselineTotal = nanoToUnits(comparableBaselineNano)
    }
    const requestCoveragePct = targetRows.length > 0
      ? round1((comparableRows / targetRows.length) * 100)
      : null

    const comparisonDenominator = costedStrategyTasks > 0 ? costedStrategyTasks : costedVerifiedTasks
    const comparisonTaskCoveragePct = comparisonDenominator > 0
      ? round1((comparableRuns / comparisonDenominator) * 100)
      : null
    const comparableSavingsTotal = comparableActualTotal !== null && comparableBaselineTotal !== null
      ? comparableBaselineTotal - comparableActualTotal
      : null
    // I costi di fallimenti e interruzioni concluse concorrono al numeratore;
    // il denominatore del costo per successo conta solo i risultati verificati.
    const comparableActualPerTask = comparableVerifiedTasks > 0 && comparableActualTotal !== null
      ? comparableActualTotal / comparableVerifiedTasks
      : null
    const comparableBaselinePerTask = comparableVerifiedTasks > 0 && comparableBaselineTotal !== null
      ? comparableBaselineTotal / comparableVerifiedTasks
      : null
    const savingsPerTask = comparableVerifiedTasks > 0 && comparableActualNano !== null && comparableActualTotal !== null && comparableBaselineTotal !== null
      ? (comparableBaselineNano - comparableActualNano) / 1e9 / comparableVerifiedTasks
      : null
    // REV11-03: senza risultati verificati confrontabili non esiste un risparmio percentuale.
    const savingsPct = comparableVerifiedTasks > 0 && comparableBaselineNano > 0
      ? Math.round(((comparableBaselineNano - comparableActualNano) / comparableBaselineNano) * 1000) / 10
      : null
    const currencyMismatch = excludedForCurrencyRuns > 0 || excludedMixedCurrencyRuns > 0
    let comparisonReason = null
    if (!comparisonAvailable) {
      if (verifiedTasks <= 0) {
        comparisonReason = 'Nessun task verificato nel perimetro selezionato.'
      } else if (costedVerifiedTasks <= 0 && costedStrategyTasks <= 0) {
        comparisonReason = 'Nessun task verificato con telemetria economica completa nel perimetro selezionato.'
      } else if (currencyMismatch) {
        comparisonReason = 'Nessun task confrontabile: valute incompatibili tra costo corrente e baseline senza tasso di conversione dichiarato.'
      } else {
        comparisonReason = 'Nessun task confrontabile con la baseline selezionata: listino o prezzi correnti non disponibili per tutte le richieste.'
      }
    } else if (comparableVerifiedTasks <= 0) {
      comparisonReason = 'Nessun risultato verificato confrontabile: il campione contiene esclusivamente esecuzioni fallite o interrotte.'
    } else if (currencyMismatch) {
      comparisonReason = `Confronto limitato ai task in ${comparisonCurrency}: ${excludedForCurrencyRuns} task esclusi per valuta incompatibile.`
    }

    const successfulRows = Array.isArray(taskContext?.costedVerifiedUsageRows)
      ? taskContext.costedVerifiedUsageRows.filter(isSavingsUsage)
      : targetRows
    let successfulNano = 0
    let successfulPriced = 0
    const successfulCurrencies = new Set()
    for (const u of successfulRows) {
      const p = costCtx.priceUsage(u)
      if (p.nano !== null) {
        successfulNano += p.nano
        successfulPriced++
        successfulCurrencies.add(p.currency || costCtx.pricing.currency || 'USD')
      }
    }
    const meanSuccessfulTaskCost = costedVerifiedTasks > 0
      && successfulCurrencies.size <= 1
      && (successfulRows.length === 0 || successfulPriced > 0)
      ? nanoToUnits(successfulNano) / costedVerifiedTasks
      : null

    return {
      ...commonMeta,
      ...observedFields,
      observedCurrency: observedFields.observedCurrency,
      observedByCurrency: observedFields.observedByCurrency,
      pricingCoveragePct: baseRes.coveragePct ?? null,
      requestCoveragePct,
      taskCostCoveragePct,
      attemptCoveragePct,
      coveragePct: taskCostCoveragePct,
      totalRequests: targetRows.length,
      comparableRequests: comparableRows,
      missingActualPrice: baseRes.missingActualPrice ?? 0,
      missingBaselinePrice: baseRes.missingBaselinePrice ?? 0,
      currency: comparisonCurrency || observedCurrency || defaultCur,
      comparisonCurrency,
      currencyMismatch,
      comparisonAvailable,
      excludedForCurrencyRuns,
      excludedMixedCurrencyRuns,
      comparableRuns,
      comparableVerifiedTasks,
      comparableFailedRuns,
      comparableStoppedRuns,
      comparisonTaskCoveragePct,
      comparableActualCostTotal: round9(comparableActualTotal),
      comparableBaselineCostTotal: round9(comparableBaselineTotal),
      comparableSavingsTotal: round9(comparableSavingsTotal),
      comparableActualCostPerVerifiedTask: round6(comparableActualPerTask),
      comparableBaselineCostPerVerifiedTask: round6(comparableBaselinePerTask),
      meanSuccessfulTaskCost: round6(meanSuccessfulTaskCost),
      failedAttemptsIncluded: Number(taskContext?.failedAttempts || 0),
      workerTokensIncluded: Number(taskContext?.workerTokens || 0),
      supervisorTokensIncluded: Number(taskContext?.supervisorTokens || 0),
      unrelatedTokensExcluded: Number(taskContext?.unrelatedTokens || 0),
      actualCostPerVerifiedTask: round6(observedPerTask),
      baselineCostPerVerifiedTask: round6(comparableBaselinePerTask),
      actualEquivalent: round6(observedPerTask),
      baselineEquivalent: round6(comparableBaselinePerTask),
      savingsAbsolute: round9(savingsPerTask),
      savingsPct,
      isCostIncrease: savingsPerTask !== null && savingsPerTask < 0,
      fixedSubscriptionMonetarySavings: baseRes.fixedSubscriptionMonetarySavings ?? null,
      reason: comparisonReason,
      assumptions: [
        'Costo osservato e costo effettivo della strategia considerano tutte le esecuzioni concluse (verificate, fallite o interrotte); il costo per risultato verificato divide per i soli task verificati completamente valorizzati. Le attività in corso restano separate.',
        'Il confronto usa esclusivamente i task interamente confrontabili nella stessa valuta: costo corrente, costo alternativo, differenza e percentuale derivano dallo stesso campione con almeno un risultato verificato.',
        'I task privi di telemetria completa non riducono il denominatore e sono segnalati in taskCostCoveragePct.',
        ...(baseRes.assumptions || []).slice(1),
      ],
    }
  }

  let actualNano = 0
  let baselineNano = 0
  let comparable = 0
  let missingActualPrice = 0
  let missingBaselinePrice = 0
  let missingHistoricalSamples = 0
  let fixedSubOnly = actualRows.length > 0
  const currenciesSeen = new Set()

  // Statistiche storiche per (model, effort) usate nella modalità historical_effort.
  const histByPair = new Map()
  if (mode === 'historical_effort') {
    for (const u of actualRows) {
      if (!u.model) continue
      const k = `${u.model}|${u.effort || 'default'}`
      if (!histByPair.has(k)) histByPair.set(k, { input: 0, cached: 0, output: 0, count: 0 })
      const h = histByPair.get(k)
      h.input += u.input_tokens || 0
      h.cached += u.cached_input_tokens || 0
      h.output += u.output_tokens || 0
      h.count++
    }
  }

  for (const u of actualRows) {
    if (!costCtx.isFixedSubscription(u.provider)) fixedSubOnly = false
    const actualPrice = costCtx.priceUsage(u)
    const baseRule = findPricingRule(costCtx.pricing, {
      provider: baseline.provider,
      model: baseline.model,
      at: u.at,
    })

    let baseInput = u
    if (mode === 'historical_effort') {
      const h = histByPair.get(`${baseline.model}|${baseline.effort || 'default'}`)
      if (h && h.count > 0) {
        baseInput = {
          ...u,
          input_tokens: Math.round(h.input / h.count),
          cached_input_tokens: Math.round(h.cached / h.count),
          output_tokens: Math.round(h.output / h.count),
          reasoning_included: 1,
        }
      } else {
        missingHistoricalSamples++
        continue
      }
    }

    const baseNano = calculateApiEquivalentNanodollars(baseInput, baseRule)

    if (actualPrice.nano === null) missingActualPrice++
    if (baseNano === null) missingBaselinePrice++
    if (actualPrice.nano !== null && baseNano !== null) {
      const actCur = actualPrice.currency || costCtx.pricing.currency
      const baseCur = baseRule?.currency || costCtx.pricing.currency
      currenciesSeen.add(actCur)
      currenciesSeen.add(baseCur)
      actualNano += actualPrice.nano
      baselineNano += baseNano
      comparable++
    }
  }

  // REV2-06: mai sommare o sottrarre valute differenti senza tasso di conversione dichiarato!
  if (currenciesSeen.size > 1) {
    return {
      method: mode,
      methodLabel: mode === 'historical_effort' ? 'Simulazione storica per modello/effort' : 'Ricalcolo a token costanti',
      baseline: baselineKey,
      baselineLabel: baseline.label,
      baselineModel: baseline.model,
      baselineEffort: baseline.effort,
      currency: 'MIXED',
      currencies: [...currenciesSeen],
      currencyMismatch: true,
      totalRequests: actualRows.length,
      comparableRequests: comparable,
      missingActualPrice,
      missingBaselinePrice,
      coveragePct: actualRows.length > 0 ? Math.round((comparable / actualRows.length) * 1000) / 10 : null,
      actualEquivalent: null,
      baselineEquivalent: null,
      savingsAbsolute: null,
      savingsPct: null,
      isCostIncrease: false,
      fixedSubscriptionMonetarySavings: null,
      reason: `Valute incompatibili senza tasso di conversione dichiarato: ${[...currenciesSeen].join(', ')}.`,
      assumptions: ['Impossibile confrontare importi in valute diverse senza un tasso di cambio esplicito e datato.'],
    }
  }

  const resolvedCurrency = [...currenciesSeen][0] || costCtx.pricing.currency
  const actualUsd = comparable > 0 ? nanoToUnits(actualNano) : null
  const baselineUsd = comparable > 0 ? nanoToUnits(baselineNano) : null
  const savingsUsd = actualUsd !== null && baselineUsd !== null
    ? nanoToUnits(baselineNano - actualNano)
    : null
  const savingsPct = savingsUsd !== null && baselineNano > 0
    ? Math.round(((baselineNano - actualNano) / baselineNano) * 1000) / 10
    : null

  const modeLabels = {
    constant_tokens: 'Ricalcolo a token costanti',
    historical_effort: 'Simulazione storica per modello/effort',
    per_verified_task: 'Costo atteso per task verificato (inclusi recuperi)',
  }

  return {
    method: mode,
    methodLabel: modeLabels[mode] || modeLabels.constant_tokens,
    baseline: baselineKey,
    baselineLabel: baseline.label,
    baselineModel: baseline.model,
    baselineEffort: baseline.effort,
    currency: resolvedCurrency,
    currencyMismatch: false,
    totalRequests: actualRows.length,
    comparableRequests: comparable,
    missingActualPrice,
    missingBaselinePrice,
    missingHistoricalSamples,
    coveragePct: actualRows.length > 0 ? Math.round((comparable / actualRows.length) * 1000) / 10 : null,
    actualEquivalent: actualUsd,
    baselineEquivalent: baselineUsd,
    savingsAbsolute: savingsUsd,
    savingsPct,
    isCostIncrease: savingsUsd !== null && savingsUsd < 0,
    fixedSubscriptionMonetarySavings: fixedSubOnly && fixedSubscriptionNote ? 0 : null,
    ...(mode === 'historical_effort' && comparable === 0 && missingHistoricalSamples > 0
      ? { reason: `Campioni storici insufficienti per ${baseline.model} ${baseline.effort || ''}.` }
      : {}),
    assumptions: [
      mode === 'historical_effort'
        ? 'Usa i token medi osservati nel DB per la coppia modello/effort di riferimento.'
        : 'Ricalcolo a token costanti sulle medesime richieste osservate (non modella differenze di token tra effort).',
      'Non garantisce stessa qualità con un modello diverso.',
      'Gli sconti cache riportati dal provider sono conteggiati separatamente.',
      ...(fixedSubOnly
        ? ['Abbonamento a canone fisso: il consumo equivalente evitato non modifica il canone mensile già pagato.']
        : []),
    ],
  }
}

// ---------------------------------------------------------------------------
// Sincronizzazione listini equivalenti API dal catalogo pubblico OpenRouter.
// ---------------------------------------------------------------------------

export const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models'

const OPENROUTER_ALIAS_MAP = Object.freeze({
  'deepseek-flash-latest': 'deepseek/deepseek-v4.1-flash-1214',
  'deepseek-pro-latest': 'deepseek/deepseek-v4-pro-0813',
  'gemini-4-argon-contributor': 'google/gemini-4-argon',
  'step-5-preview': 'stepfun/step-5',
})

function normalizeAnthropicVersion(name) {
  return String(name || '').replace(/^(claude-[a-z]+-\d+)-(\d+)$/i, '$1.$2')
}

function inferVendorModelId(name) {
  const n = String(name || '').trim()
  if (!n) return null
  if (OPENROUTER_ALIAS_MAP[n]) return OPENROUTER_ALIAS_MAP[n]
  if (n.startsWith('deepseek-')) return `deepseek/${n}`
  if (n.startsWith('glm-')) return `z-ai/${n}`
  if (n.startsWith('kimi-')) return `moonshotai/${n}`
  if (n.startsWith('minimax-')) return `minimax/${n}`
  if (n.startsWith('mimo-')) return `xiaomi/${n}`
  if (n.startsWith('step-')) return `stepfun/${n}`
  if (n.startsWith('claude-')) return `anthropic/${normalizeAnthropicVersion(n)}`
  if (n.startsWith('gemini-')) return `google/${n}`
  if (/^(gpt-|o1|o3|o4)/i.test(n)) return `openai/${n}`
  return null
}

function roundPrice6(value) {
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) return null
  return Math.round(n * 1e6) / 1e6
}

export function isZeroCostModel(model, provider = null) {
  const m = String(model || '').trim().toLowerCase()
  const p = String(provider || '').trim().toLowerCase()
  if (!m) return false
  if (m === 'codex-auto-review') return true
  if (p === 'colab-colibri' || m.startsWith('colab-colibri/')) return true
  if (p === 'opencode-free' || m.startsWith('opencode-free/')) return true
  if (m.endsWith('-free') || m.endsWith(':free')) return true
  return false
}

export function mapModelToOpenRouterId(model, provider = null) {
  const raw = String(model || '').trim()
  if (!raw) return null
  if (raw.startsWith('openrouter/')) {
    const rest = raw.slice('openrouter/'.length)
    if (OPENROUTER_ALIAS_MAP[rest]) return OPENROUTER_ALIAS_MAP[rest]
    if (rest.includes('/')) return rest
    return inferVendorModelId(rest) || rest
  }
  if (raw.startsWith('zai-coding/')) {
    return `z-ai/${raw.slice('zai-coding/'.length)}`
  }
  if (raw.startsWith('opencode-go-messages/')) {
    return `anthropic/${normalizeAnthropicVersion(raw.slice('opencode-go-messages/'.length))}`
  }
  if (raw.startsWith('opencode-go-responses/')) {
    return `openai/${raw.slice('opencode-go-responses/'.length)}`
  }
  if (raw.startsWith('opencode-go/')) {
    return inferVendorModelId(raw.slice('opencode-go/'.length))
  }
  if (raw.includes('/')) {
    const [head, tail] = raw.split('/', 2)
    if (provider === 'openrouter' && OPENROUTER_ALIAS_MAP[tail]) {
      return OPENROUTER_ALIAS_MAP[tail]
    }
    return head && tail ? raw : null
  }
  if (raw.startsWith('claude-')) {
    return `anthropic/${normalizeAnthropicVersion(raw)}`
  }
  if (/^(gpt-|o1|o3|o4)/i.test(raw)) {
    return `openai/${raw}`
  }
  return null
}

function pricingRuleProviderFor(model, provider) {
  const m = String(model || '').trim()
  if (m.startsWith('opencode-go/') || m.startsWith('opencode-go-messages/') || m.startsWith('opencode-go-responses/')) {
    return 'opencode-go'
  }
  if (m.startsWith('opencode-free/') || provider === 'opencode-free') return 'opencode-free'
  if (m.startsWith('colab-colibri/') || provider === 'colab-colibri') return 'colab-colibri'
  if (m.startsWith('github-copilot/') || provider === 'github-copilot') return 'github-copilot'
  return '*'
}

export function buildOpenRouterPricingPatch(
  openRouterModels,
  {
    observedModels = [],
    existingPricing = null,
    nowIso = new Date().toISOString(),
  } = {}
) {
  const catalogById = new Map()
  for (const item of Array.isArray(openRouterModels) ? openRouterModels : []) {
    if (!item || typeof item.id !== 'string' || !item.pricing || typeof item.pricing !== 'object') continue
    const inputPerM = roundPrice6(Number(item.pricing.prompt) * 1e6)
    const outputPerM = roundPrice6(Number(item.pricing.completion) * 1e6)
    const cacheRaw = item.pricing.input_cache_read
    const cachePerM = cacheRaw !== undefined && cacheRaw !== null && cacheRaw !== ''
      ? roundPrice6(Number(cacheRaw) * 1e6)
      : null
    if (inputPerM === null && outputPerM === null) continue
    catalogById.set(item.id, { inputPerM, cachePerM, outputPerM })
  }

  const targets = new Map()
  for (const modelId of Object.keys(ENGINE_CATALOG)) {
    const prov = modelId.includes('/') ? modelId.split('/')[0] : 'openai'
    const ruleProvider = pricingRuleProviderFor(modelId, prov)
    targets.set(`${ruleProvider}|${modelId}`, { provider: ruleProvider, model: modelId, observedProvider: prov })
  }
  for (const row of Array.isArray(observedModels) ? observedModels : []) {
    const modelId = String(row?.model || '').trim()
    if (!modelId) continue
    const prov = String(row?.provider || '').trim() || null
    const ruleProvider = pricingRuleProviderFor(modelId, prov)
    targets.set(`${ruleProvider}|${modelId}`, { provider: ruleProvider, model: modelId, observedProvider: prov })
  }

  const dateTag = String(nowIso).slice(0, 10)
  const fromIso = '2020-01-01T00:00:00.000Z'
  const merged = new Map()
  for (const existing of Array.isArray(existingPricing?.versions) ? existingPricing.versions : []) {
    if (!existing || !existing.model) continue
    merged.set(`${existing.provider || '*'}|${existing.model}`, { ...existing })
  }

  const matchedModels = []
  const unmatchedModels = []
  let updatedCount = 0

  const hasManualRuleForModel = modelId => {
    for (const r of merged.values()) {
      if (r && r.model === modelId) return true
    }
    return false
  }
  const samePrice = (prev, next) => Boolean(
    prev &&
    (prev.input_per_m ?? null) === (next.input_per_m ?? null) &&
    (prev.cache_per_m ?? null) === (next.cache_per_m ?? null) &&
    (prev.output_per_m ?? null) === (next.output_per_m ?? null)
  )

  for (const [key, target] of targets.entries()) {
    const { provider, model, observedProvider } = target
    const prev = merged.get(key) || null
    if (isZeroCostModel(model, observedProvider)) {
      const rule = {
        id: `price:${sha256Hex([provider, model, 'api', fromIso]).slice(0, 12)}`,
        provider,
        model,
        access_channel: 'api',
        currency: 'USD',
        input_per_m: 0,
        cache_per_m: 0,
        output_per_m: 0,
        reasoning_per_m: null,
        per_request: 0,
        valid_from: fromIso,
        valid_to: null,
        source_note: `Gratuito/locale/sistema (${dateTag})`,
      }
      const changed = !samePrice(prev, rule)
      merged.set(key, rule)
      matchedModels.push({ provider, model, source: 'zero-cost', input_per_m: 0, cache_per_m: 0, output_per_m: 0, changed })
      updatedCount++
      continue
    }

    let orId = mapModelToOpenRouterId(model, observedProvider)
    let entry = orId ? catalogById.get(orId) : null
    if (!entry && orId && orId.endsWith('-preview')) {
      const altId = orId.slice(0, -'-preview'.length)
      if (catalogById.has(altId)) {
        orId = altId
        entry = catalogById.get(altId)
      }
    }
    if (entry) {
      const rule = {
        id: `price:${sha256Hex([provider, model, 'api', fromIso]).slice(0, 12)}`,
        provider,
        model,
        access_channel: 'api',
        currency: 'USD',
        input_per_m: entry.inputPerM,
        cache_per_m: entry.cachePerM,
        output_per_m: entry.outputPerM,
        reasoning_per_m: null,
        per_request: 0,
        valid_from: fromIso,
        valid_to: null,
        source_note: `OpenRouter ${orId} (sync ${dateTag})`,
      }
      const changed = !samePrice(prev, rule)
      merged.set(key, rule)
      matchedModels.push({ provider, model, openRouterId: orId, input_per_m: entry.inputPerM, cache_per_m: entry.cachePerM, output_per_m: entry.outputPerM, changed })
      updatedCount++
    } else if (!merged.has(key) && !hasManualRuleForModel(model)) {
      unmatchedModels.push({ provider, model, mappedId: orId })
    }
  }

  return {
    pricing: {
      version: 1,
      currency: 'USD',
      note: `Listini USD per 1M token (sync OpenRouter ${dateTag}; modelli gratuiti/locali/sistema a 0; regole manuali preservate).`,
      versions: [...merged.values()],
    },
    updatedCount,
    matchedModels,
    unmatchedModels,
  }
}

export async function fetchOpenRouterPricingCatalog({
  fetchImpl = globalThis.fetch,
  timeoutMs = 15000,
  url = OPENROUTER_MODELS_URL,
} = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('fetch non disponibile in questo runtime Node.js')
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    })
    if (!res.ok) {
      throw new Error(`OpenRouter API HTTP ${res.status}`)
    }
    const json = await res.json()
    if (!Array.isArray(json?.data)) {
      throw new Error('Risposta OpenRouter non valida: campo data assente')
    }
    return json.data
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error(`Timeout nella lettura dei listini da OpenRouter (${timeoutMs} ms)`)
    }
    throw err
  } finally {
    clearTimeout(timer)
  }
}
