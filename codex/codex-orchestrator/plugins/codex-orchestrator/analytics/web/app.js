// Client locale della Codex Orchestrator Dashboard.
// Nessuna dipendenza esterna o CDN. Tutti i testi utente sono renderizzati via textContent/escape.

const state = {
  view: 'overview',
  demo: false,
  days: '30',
  baseline: 'astra-medium',
  costMode: 'constant_tokens',
  csrfToken: null,
  demoData: null,
  charts: [],
  chatsPager: { page: 1, pageSize: 20 },
  projectsPager: { page: 1, pageSize: 20 },
  modelsPager: { page: 1, pageSize: 20 },
  mixedStrategiesPager: { page: 1, pageSize: 20 },
  costComparisonsPager: { page: 1, pageSize: 20 },
  review: {
    filters: {
      projectId: '',
      campaignId: '',
      state: '',
      severity: '',
      role: '',
      category: '',
      provider: '',
      model: '',
      effort: '',
      from: '',
      to: '',
      threadId: '',
      runId: '',
      page: 1,
      pageSize: 25,
    },
    projects: null,
    loadSeq: 0,
    detailTrigger: null,
    filtersOpen: false,
  },
  smart: {
    filters: {
      project: '',
      conversation: '',
      setup: '',
      category: '',
    },
    catalog: {
      projects: null,
      setups: [],
      categories: [],
    },
    projection: null,
    page: 1,
    pageSize: 25,
    seq: 0,
    detailTrigger: null,
    focusAfterRender: null,
  },
  assistance: {
    filters: {
      from: '',
      to: '',
      projectKey: '',
      model: '',
      role: '',
      setup: '',
      help: '',
      reason: '',
      supervisorRef: '',
    },
    view: null,
    availableFilters: null,
    demoAnchor: null,
    loading: false,
    error: null,
    loadSeq: 0,
    page: 1,
    pageSize: 25,
    detailTrigger: null,
  },
  live: {
    snapshot: null,
    summary: null,
    loading: false,
    error: null,
    loadSeq: 0,
    sseOpen: false,
    sseError: false,
    lastEventAt: null,
    pollTimer: null,
  },
}

const el = id => document.getElementById(id)

function esc(str) {
  if (str === null || str === undefined) return ''
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function fmtNum(n) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return 'N/D'
  return new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2 }).format(Number(n))
}

function fmtCompact(n) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return 'N/D'
  const v = Number(n)
  if (Math.abs(v) >= 1e9) return `${(v / 1e9).toFixed(2).replace('.', ',')} B`
  if (Math.abs(v) >= 1e6) return `${(v / 1e6).toFixed(1).replace('.', ',')} M`
  if (Math.abs(v) >= 1e3) return `${(v / 1e3).toFixed(1).replace('.', ',')} K`
  return fmtNum(v)
}

function fmtPct(n) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return 'N/D'
  return `${Number(n).toFixed(1).replace('.', ',')}%`
}

function formatMoney(value, currency = 'USD') {
  if (
    value === null ||
    value === undefined ||
    !Number.isFinite(Number(value)) ||
    !currency ||
    currency === 'MIXED'
  ) {
    return 'N/D'
  }
  const num = Number(value)
  const maxFrac = (num !== 0 && Math.abs(num) < 1) ? 6 : 2
  try {
    return new Intl.NumberFormat('it-IT', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: maxFrac,
    }).format(num)
  } catch {
    return `${num.toFixed(maxFrac).replace('.', ',')} ${currency}`
  }
}

function formatMoneyOrMixed(value, currency = 'USD', byCurrency = null) {
  if (currency === 'MIXED' && byCurrency && typeof byCurrency === 'object') {
    const parts = Object.entries(byCurrency)
      .filter(([, v]) => Number.isFinite(Number(v)))
      .map(([cur, v]) => formatMoney(v, cur))
    if (parts.length > 0) return parts.join(' + ')
    return 'Valute miste'
  }
  return formatMoney(value, currency)
}

function formatMoneyDisplay(value, currency = 'USD', byCurrency = null) {
  if (currency === 'MIXED' && byCurrency && typeof byCurrency === 'object') {
    const entries = Object.entries(byCurrency).filter(([, v]) => Number.isFinite(Number(v)))
    if (entries.length > 0) {
      return `<div class="money-stack">${entries.map(([cur, v]) => `<span>${esc(formatMoney(v, cur))}</span>`).join('')}</div>`
    }
  }
  return esc(formatMoney(value, currency))
}

const SMART_ACTION_META = {
  direct: { label: 'Diretta', tone: 'badge-neutral' },
  delegate: { label: 'Delega', tone: 'badge-info' },
  split: { label: 'Suddivisione', tone: 'badge-ok' },
  blocked: { label: 'Blocco', tone: 'badge-warn' },
}

const SMART_VERIFICATION_META = {
  verified: { label: 'Verificato', tone: 'badge-ok' },
  failed: { label: 'Fallito', tone: 'badge-err' },
  not_verified: { label: 'Non verificato', tone: 'badge-neutral' },
}

const SMART_REASON_LABELS = {
  plan_only: 'Solo piano',
  no_delegation_or_change: 'Nessuna delega o modifica',
  policy_denied: 'Policy negata',
  action_forbidden: 'Azione vietata',
  risk_exceeds_limit: 'Rischio oltre il limite',
  supervisor_not_allowed: 'Supervisore non ammesso',
  consent_missing: 'Consenso mancante',
  sensitive_data_not_trusted: 'Dati sensibili non autorizzati',
  short_request: 'Richiesta breve',
  answer_already_available: 'Risposta già disponibile',
  no_delegation_benefit: 'Nessun vantaggio dalla delega',
  net_context_below_threshold: 'Contesto netto sotto soglia',
  net_context_above_threshold: 'Contesto netto sopra soglia',
  benefit_meets_threshold: 'Soglia di convenienza raggiunta',
  unknown_volume: 'Dati insufficienti per stimare il contesto',
  needs_full_context: 'Serve il contesto completo',
  route_matches_supervisor: 'Rotta uguale al supervisore',
  independent_review_required: 'Serve review indipendente',
  review_route_missing: 'Rotta review assente',
  delegation_forbidden_conflict: 'Conflitto con il divieto di delega',
  separable_heavy_collection: 'Raccolta separabile e ampia',
  isolated_context: 'Contesto isolato',
  repetitive_batch: 'Attività ripetitiva',
  worker_eligible: 'Worker idoneo',
  delegation_requested: 'Delega richiesta',
  no_safe_route: 'Nessuna rotta sicura',
  unavailable: 'Non disponibile',
  unknown_identity: 'Identità sconosciuta',
  identity_mismatch: 'Identità non corrispondente',
  worker_budget_exhausted: 'Budget worker esaurito',
  dispatch_wave_exhausted: 'Ondate di invio esaurite',
  concurrency_exhausted: 'Concorrenza esaurita',
  budget_unverifiable: 'Budget non verificabile',
  already_handled: 'Richiesta già gestita',
  completed: 'Completato',
  report_too_long: 'Rapporto troppo lungo',
  human_intervention: 'Intervento umano',
  no_comparison: 'Nessun confronto esplicito',
  verification_failed: 'Verifica fallita',
  policy_refusal: 'Rifiuto della policy',
  cancelled: 'Annullato',
  late_reconciliation: 'Riconciliazione tardiva',
}

const SMART_CATEGORY_LABELS = {
  general: 'Generale',
  coding: 'Programmazione',
  feature: 'Funzionalità',
  refactor: 'Refactoring',
  bugfix: 'Correzione bug',
  algorithm: 'Algoritmo',
  architecture: 'Architettura',
  performance: 'Prestazioni',
  security: 'Sicurezza',
  database: 'Database',
  ui: 'Interfaccia',
  infrastructure: 'Infrastruttura',
  'unit-test': 'Test unitari',
  'integration-test': 'Test di integrazione',
  documentation: 'Documentazione',
  analysis: 'Analisi',
  writing: 'Scrittura',
}

const SMART_ROLE_LABELS = {
  explore: 'Esplorazione',
  develop: 'Sviluppo',
  test: 'Test',
  debug: 'Debug',
  review: 'Review',
  docs: 'Documentazione',
  supervisor: 'Supervisore',
}

function isSmartProjection(value) {
  return Boolean(
    value
    && typeof value === 'object'
    && Array.isArray(value.rows)
    && value.summary
    && typeof value.summary === 'object'
  )
}

function smartDemoProjection(data = state.demoData) {
  if (!data || typeof data !== 'object') return null
  const candidates = [
    data.smartDelegation,
    data.smartDelegation?.projection,
    data.smart,
    data.smart?.projection,
    data.smartProjection,
    data.analytics?.smart,
    data.analytics?.smart?.projection,
  ]
  return candidates.find(isSmartProjection) || null
}

const SMART_EXPORT_COLUMNS = [
  'decisionId', 'requestGroupId', 'projectRef', 'conversationRef',
  'action', 'reasons', 'category', 'role', 'complexity', 'risk', 'uncertainty',
  'level', 'provider', 'model', 'effort', 'setupVersion', 'verification',
  'coverage', 'observedOpenAiTokens', 'referenceOpenAiTokens', 'externalTokens',
  'deltaTokens', 'comparable', 'excludedReason', 'costsByCurrency', 'projectKey',
]

function emptySmartProjection(projection) {
  return {
    schemaVersion: projection?.schemaVersion || 1,
    method: projection?.method || 'A',
    rows: [],
    summary: {
      uniqueRequests: 0,
      decisions: 0,
      units: 0,
      comparableRequests: 0,
      eligibleConcludedRequests: 0,
      blockedRequests: 0,
      excluded: { nonEquivalent: 0, incompleteAttribution: 0, noReference: 0, active: 0 },
      observedOpenAiTokens: 0,
      externalTokens: 0,
      comparableReferenceOpenAiTokens: null,
      comparableObservedOpenAiTokens: null,
      deltaTokens: null,
      reductionPct: null,
      coverage: null,
    },
    costsByCurrency: {},
    exclusions: [],
  }
}

function demoProjectionForFilters(projection) {
  if (!projection || !state.demo) return projection
  const f = state.smart.filters
  const projectMatches = !f.project
    || f.project === 'proj_demo'
    || f.project === 'p-demo-1'
    || projection.rows.some(row => row.projectRef === f.project)
  const setupMatches = !f.setup || projection.rows.some(row => row.setupVersion === f.setup)
  const categoryMatches = !f.category || projection.rows.some(row => row.category === f.category)
  return projectMatches && setupMatches && categoryMatches ? projection : emptySmartProjection(projection)
}

function smartSign(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return 'missing'
  const n = Number(value)
  if (n < 0) return 'negative'
  if (n > 0) return 'positive'
  return 'zero'
}

function fmtSmartNumber(value, signed = false) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return 'N/D'
  const n = Number(value)
  if (n < 0) return `−${fmtNum(Math.abs(n))}`
  if (signed && n > 0) return `+${fmtNum(n)}`
  return fmtNum(n)
}

function smartCountText(count, singular, plural) {
  const n = Number(count) || 0
  return `${fmtNum(n)} ${n === 1 ? singular : plural}`
}

function fmtSmartPct(value, { digits = 2 } = {}) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return 'N/D'
  const n = Number(value)
  const body = new Intl.NumberFormat('it-IT', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Math.abs(n))
  if (n < 0) return `−${body}%`
  return `${body}%`
}

function formatSmartMoney(value, currency = '') {
  const text = formatMoney(value, currency)
  return text.startsWith('-') ? `−${text.slice(1)}` : text
}

function smartMoneyText(value, currency = '') {
  const text = formatSmartMoney(value, currency)
  const missing = value === null || value === undefined || !Number.isFinite(Number(value))
  if (missing && currency && currency !== 'MIXED') return `${text} ${currency}`
  return text
}

function smartMoneyLinesHtml(costsByCurrency, field) {
  const entries = Object.entries(costsByCurrency && typeof costsByCurrency === 'object' ? costsByCurrency : {})
    .sort(([a], [b]) => a.localeCompare(b))
  if (!entries.length) return '<span class="muted">N/D</span>'
  return `<div class="cost-lines">${entries.map(([code, values]) => (
    `<div class="cost-line"><strong>${esc(smartMoneyText(values?.[field], code))}</strong></div>`
  )).join('')}</div>`
}

function smartExternalCostText(costsByCurrency) {
  const entries = Object.entries(costsByCurrency && typeof costsByCurrency === 'object' ? costsByCurrency : {})
    .sort(([a], [b]) => a.localeCompare(b))
  if (!entries.length) return 'Costo esterno N/D'
  return entries
    .map(([code, values]) => smartMoneyText(values?.external, code))
    .join(' · ')
}

function smartReasonLabel(code) {
  return SMART_REASON_LABELS[code] || code || 'Motivo non disponibile'
}

function smartCategoryLabel(code) {
  const label = SMART_CATEGORY_LABELS[code]
  return label && label !== code ? `${label} (${code})` : (code || 'N/D')
}

function smartRoleLabel(code) {
  const label = SMART_ROLE_LABELS[code]
  return label && label !== code ? `${label} (${code})` : (code || 'N/D')
}

function smartTooltipHtml(id, label, text) {
  return `<span class="smart-tip-wrap"><button type="button" class="smart-help" aria-label="${esc(label)}" aria-expanded="false" aria-describedby="${esc(id)}" data-tip-toggle="true">i</button><span id="${esc(id)}" class="smart-tooltip" role="tooltip">${esc(text)}</span></span>`
}

function smartQueryParams({ includeViewFilters = true } = {}) {
  const p = new URLSearchParams()
  appendDaysParam(p, state.days)
  if (includeViewFilters) {
    const f = state.smart.filters
    if (f.project) p.set('project', f.project)
    if (f.setup) p.set('setup', f.setup)
    if (f.category) p.set('category', f.category)
  }
  return p
}

function smartProjectOptions() {
  const items = Array.isArray(state.smart.catalog.projects) ? state.smart.catalog.projects : []
  return items.map(item => ({
    id: String(item.id || item.projectId || item.project || ''),
    label: item.label || item.displayName || item.projectName || item.name || item.pseudonym || item.id || 'Progetto sintetico',
  })).filter(item => item.id)
}

async function loadSmartProjects() {
  if (Array.isArray(state.smart.catalog.projects)) return state.smart.catalog.projects
  let items = []
  if (state.demo) {
    state.demoData ||= await apiGet('/api/demo')
    items = Array.isArray(state.demoData?.projects?.items) ? state.demoData.projects.items : []
  } else {
    try {
      const payload = await apiGet('/api/projects')
      items = Array.isArray(payload?.items) ? payload.items : []
    } catch {
      items = []
    }
  }
  state.smart.catalog.projects = items
  return items
}

function mergeSmartCatalog(projection) {
  const setups = new Set(state.smart.catalog.setups || [])
  const categories = new Set(state.smart.catalog.categories || [])
  for (const row of projection?.rows || []) {
    if (row.setupVersion) setups.add(row.setupVersion)
    if (row.category) categories.add(row.category)
  }
  state.smart.catalog.setups = [...setups].filter(Boolean).sort()
  state.smart.catalog.categories = [...categories].filter(Boolean).sort()
}

function showToast(msg) {
  const t = el('toast')
  t.textContent = msg
  t.classList.remove('hidden')
  clearTimeout(showToast._timer)
  showToast._timer = setTimeout(() => t.classList.add('hidden'), 3200)
}

function disposeCharts() {
  for (const c of state.charts) {
    try { c.dispose() } catch {}
  }
  state.charts = []
}

function makeChart(containerId, option) {
  const dom = document.getElementById(containerId)
  if (!dom || typeof window.echarts !== 'object') return null
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark'
  const chart = window.echarts.init(dom, isDark ? 'dark' : undefined)
  chart.setOption({ backgroundColor: 'transparent', ...option })
  state.charts.push(chart)
  return chart
}

function startOfLocalTodayIso() {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.toISOString()
}

function appendDaysParam(params, daysVal) {
  if (!daysVal) return
  if (daysVal === 'today') {
    params.set('days', 'today')
    params.set('from', startOfLocalTodayIso())
    return
  }
  params.set('days', String(daysVal))
}

function periodLabel(daysVal) {
  if (daysVal === 'today') return 'oggi'
  if (String(daysVal) === '1') return 'ultime 24 ore'
  if (daysVal) return `ultimi ${daysVal} giorni`
  return 'tutto lo storico'
}

function syncBaselineSelect(baselines) {
  if (!baselines || typeof baselines !== 'object') return
  const baseSel = el('filterBaseline')
  if (!baseSel) return
  const current = state.baseline
  const entries = Object.entries(baselines)
  if (!entries.length) return
  baseSel.innerHTML = entries
    .map(([k, v]) => `<option value="${esc(k)}" ${k === current ? 'selected' : ''}>Ref: ${esc(v.label || k)}</option>`)
    .join('')
}

function queryParams() {
  const p = new URLSearchParams()
  appendDaysParam(p, state.days)
  if (state.baseline) p.set('baseline', state.baseline)
  if (state.costMode) p.set('mode', state.costMode)
  return p.toString()
}

async function apiGet(path) {
  const resp = await fetch(path, { credentials: 'same-origin' })
  if (!resp.ok) {
    const payload = await resp.json().catch(() => null)
    const error = new Error(payload?.error || `HTTP ${resp.status}`)
    error.status = resp.status
    error.code = payload?.code || null
    throw error
  }
  return await resp.json()
}

async function apiPost(path, body = {}) {
  if (!state.csrfToken) {
    const s = await apiGet('/api/session')
    state.csrfToken = s.csrfToken
  }
  const resp = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': state.csrfToken,
    },
    body: JSON.stringify(body),
  })
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: `HTTP ${resp.status}` }))
    throw new Error(err.error || `HTTP ${resp.status}`)
  }
  return await resp.json()
}

function updateCoverageBanner(ov) {
  const b = el('coverageBanner')
  if (!ov?.coverage) {
    b.textContent = 'Nessun dato di copertura disponibile.'
    return
  }
  const c = ov.coverage
  const attr = c.attributionPct !== null ? fmtPct(c.attributionPct) : 'N/D'
  const priced = c.pricedPct !== null ? fmtPct(c.pricedPct) : 'N/D'
  b.textContent = `Copertura attribuzioni: ${attr} · ${fmtNum(c.attributedEvents)} richieste attribuite su ${fmtNum(c.totalEvents)} osservate · ${fmtNum(c.unattributedEvents)} non attribuite · prezzi disponibili per il ${priced} delle richieste.`
}

// ---------------------------------------------------------------------------
// V3-08 — Pannello "Risparmio 3 modalità" (GET /api/savings).
// Quota OpenAI risparmiata, risparmio economico equivalente API, pricedPct e
// metriche di efficienza. Valori mancanti N/D (mai 0), valute separate.
// ---------------------------------------------------------------------------

const SAVINGS_MODE_ORDER = Object.freeze([
  ['openai-only', 'Solo OpenAI'],
  ['hybrid', 'Ibrida'],
  ['external-only', 'Solo Esterni'],
])

function savingsAmountText(mode) {
  if (!mode) return 'N/D'
  if (mode.currency === 'MIXED') {
    const comparable = mode.byCurrency?.comparable
    if (comparable && typeof comparable === 'object') {
      const parts = Object.entries(comparable)
        .filter(([, cell]) => Number.isFinite(Number(cell?.savings)))
        .map(([cur, cell]) => formatMoney(cell.savings, cur))
        .filter(text => text !== 'N/D')
      if (parts.length > 0) return parts.join(' + ')
    }
    return 'N/D'
  }
  return formatMoney(mode.savingsAbsolute, mode.currency || 'USD')
}

function renderAutoReviewPanel(savings) {
  const review = savings?.autoReview
  if (!review) return ''
  const money = totals => {
    if (!review.turns || totals.priced !== review.turns) return 'N/D'
    return Object.entries(totals.byCurrency)
      .map(([currency, value]) => esc(formatMoney(value, currency))).join(' · ') || 'N/D'
  }
  const metrics = [
    ['Registrazioni', fmtNum(review.turns)],
    ['Token', fmtNum(review.tokens)],
    ['Equivalente API', money(review.actual)],
    ['Valore al riferimento', money(review.baseline)],
  ]
  return `
    <section class="card savings-panel" id="autoReviewPanel" aria-labelledby="autoReviewTitle">
      <div class="section-head">
        <div>
          <h2 id="autoReviewTitle">Approvazioni automatiche di Codex</h2>
          <p class="muted">Escludiamo <code>codex-auto-review</code> dal risparmio e dalla quota OpenAI risparmiata. Anche in «Solo esterni», le approvazioni consumano credito esterno solo se un provider a consumo come DeepSeek le esegue e le addebita.</p>
        </div>
        <span class="badge badge-info">Approve for me</span>
      </div>
      <dl class="savings-efficiency-grid">
        ${metrics.map(([label, value]) => `<div class="savings-eff"><dt class="savings-eff-label">${label}</dt><dd class="savings-eff-value">${value}</dd></div>`).join('')}
      </dl>
      <p class="muted">Riferimento · ${esc(savings.baseline.label)} · ${esc(periodLabel(state.days))}. Importi stimati a parità di token.</p>
    </section>`
}

function renderSavingsPanelHtml(savings) {
  const modes = savings?.modes || null
  const efficiency = savings?.efficiency || null
  const baselineLabel = savings?.baseline?.label || savings?.baseline?.key || state.baseline || 'astra-medium'
  const cards = SAVINGS_MODE_ORDER.map(([key, fallbackLabel]) => {
    const mode = modes?.[key] || null
    const label = mode?.modeLabel || fallbackLabel
    const isActive = Boolean(mode && mode.modeConsistent === true)
    const notes = []
    if (mode?.reason) {
      notes.push(mode.reason)
    } else if (mode && mode.modeConsistent === false) {
      notes.push('Perimetro osservato non coerente con la modalità dichiarata: i conteggi restano quelli reali.')
    }
    const amountText = savingsAmountText(mode)
    const pctText = fmtPct(mode?.savingsPct ?? null)
    const amountDisplay = amountText === 'N/D' && pctText === 'N/D'
      ? 'N/D'
      : `${amountText}${pctText !== 'N/D' ? ` <small>${pctText}</small>` : ''}`
    return `
      <article class="savings-card${isActive ? ' is-active' : ''}" data-savings-mode="${esc(key)}">
        <div class="savings-card-head">
          <h3>${esc(label)}</h3>
          ${isActive ? '<span class="badge badge-ok">Modalità attiva</span>' : ''}
        </div>
        <dl class="savings-kpis">
          <div>
            <dt>Quota OpenAI risparmiata</dt>
            <dd id="savingsQuota-${esc(key)}">${fmtPct(mode?.quotaOpenAiSavedPct ?? null)}</dd>
          </div>
          <div>
            <dt>Risparmio economico equivalente API</dt>
            <dd id="savingsAmount-${esc(key)}">${amountDisplay}</dd>
          </div>
          <div>
            <dt>Copertura prezzi (pricedPct)</dt>
            <dd id="savingsPriced-${esc(key)}">${fmtPct(mode?.pricedPct ?? null)}</dd>
          </div>
        </dl>
        ${notes.map(note => `<p class="muted savings-note">${esc(note)}</p>`).join('')}
      </article>`
  }).join('')
  return `
    <section class="card savings-panel" id="savingsModesPanel" aria-labelledby="savingsModesTitle">
      <div class="section-head">
        <div>
          <h2 id="savingsModesTitle">Risparmio 3 modalità</h2>
          <p class="muted">Quota OpenAI risparmiata, risparmio economico equivalente API e copertura prezzi per modalità (${esc(periodLabel(state.days))}). I valori mancanti restano N/D, mai 0; le valute diverse restano separate.</p>
        </div>
        <span class="badge badge-info" id="savingsBaselineBadge">baseline ${esc(baselineLabel)}</span>
      </div>
      <div class="savings-modes-grid">${cards}</div>
      <div class="savings-efficiency">
        <div class="savings-efficiency-grid">
          <div class="savings-eff"><span class="savings-eff-label">Turni Root</span><span class="savings-eff-value" id="savingsRootTurns">${efficiency ? fmtNum(efficiency.rootTurns) : 'N/D'}</span></div>
          <div class="savings-eff"><span class="savings-eff-label">Turni coordinatore</span><span class="savings-eff-value" id="savingsCoordinatorTurns">${efficiency ? fmtNum(efficiency.coordinatorTurns) : 'N/D'}</span></div>
          <div class="savings-eff"><span class="savings-eff-label">Turni worker</span><span class="savings-eff-value" id="savingsWorkerTurns">${efficiency ? fmtNum(efficiency.workerTurns) : 'N/D'}</span></div>
          <div class="savings-eff"><span class="savings-eff-label">Turni in attesa</span><span class="savings-eff-value" id="savingsWaitTurns">${efficiency ? fmtNum(efficiency.waitTurns) : 'N/D'}</span></div>
        </div>
        <p class="muted">Efficienza orchestrazione: rapporto coordinamento/produttivi ${efficiency && efficiency.coordinationToProductiveRatio !== null ? fmtNum(efficiency.coordinationToProductiveRatio) : 'N/D'} · ${efficiency ? fmtNum(efficiency.turns?.total ?? 0) : 'N/D'} turni nel perimetro osservato.</p>
      </div>
    </section>`
}

async function fetchSavingsModes() {
  if (state.demo) return null
  const params = new URLSearchParams()
  params.set('mode', 'all')
  if (state.baseline) params.set('baseline', state.baseline)
  appendDaysParam(params, state.days)
  try {
    return await apiGet(`/api/savings?${params.toString()}`)
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// V3-08 — Vista live "Lavoro in corso" (GET /api/live, SSE live_update).
// Sola proiezione in lettura: mai prompt, contenuti di file o credenziali.
// ---------------------------------------------------------------------------

const LIVE_TICKET_STATUS_META = Object.freeze({
  completed: { label: 'completato', tone: 'badge-ok' },
  verified: { label: 'verificato', tone: 'badge-ok' },
  running: { label: 'in corso', tone: 'badge-info' },
  blocked: { label: 'bloccato', tone: 'badge-err' },
  pending: { label: 'in coda', tone: 'badge-neutral' },
  failed: { label: 'fallito', tone: 'badge-err' },
})

function liveTicketStatusMeta(status) {
  return LIVE_TICKET_STATUS_META[status] || { label: status ? String(status) : 'N/D', tone: 'badge-neutral' }
}

function liveConnectionInfo() {
  const snap = state.live.snapshot
  if (!snap) return { state: 'reconnecting', label: 'Riconnessione', tone: 'badge-warn' }
  if (!snap.active) return { state: 'idle', label: 'Nessun lavoro attivo', tone: 'badge-neutral' }
  if (snap.connection?.state === 'stale' || snap.connection?.stale === true) {
    return { state: 'stale', label: 'Stale', tone: 'badge-warn' }
  }
  if (state.live.sseError || navigator.onLine === false) {
    return { state: 'reconnecting', label: 'Riconnessione', tone: 'badge-warn' }
  }
  return { state: 'live', label: 'Live', tone: 'badge-ok' }
}

function liveWhenText(value) {
  if (!value) return 'N/D'
  const ms = Date.parse(value)
  if (!Number.isFinite(ms)) return String(value)
  const diff = Date.now() - ms
  if (diff < 60 * 1000) return 'adesso'
  if (diff < 60 * 60 * 1000) return `${Math.max(1, Math.round(diff / 60000))} min fa`
  if (diff < 24 * 60 * 60 * 1000) return `${Math.max(1, Math.round(diff / 3600000))} h fa`
  return new Date(ms).toLocaleString('it-IT')
}

function liveBadgeHtml() {
  const info = liveConnectionInfo()
  return `<span id="liveConnectionBadge" class="badge ${info.tone}">${esc(info.label)}</span>`
}

function refreshLiveBadge() {
  const badge = el('liveConnectionBadge')
  if (!badge) return
  const info = liveConnectionInfo()
  badge.textContent = info.label
  badge.className = `badge ${info.tone}`
}

function liveProgressHtml(snapshot) {
  const counts = snapshot.plan?.tickets ?? null
  const completed = counts ? counts.completed : null
  const total = counts ? counts.total : null
  const progressPct = counts && total > 0 ? Math.round((completed / total) * 100) : 0
  const countText = counts ? `${completed}/${total}` : 'N/D'
  const chips = counts
    ? `
      <div class="live-progress-legend">
        <span class="live-chip live-chip-completed">${fmtNum(counts.completed)} completati</span>
        <span class="live-chip live-chip-running">${fmtNum(counts.running)} in corso</span>
        <span class="live-chip live-chip-blocked">${fmtNum(counts.blocked)} bloccati</span>
        <span class="live-chip live-chip-pending">${fmtNum(counts.pending)} in coda</span>
        <span class="live-chip live-chip-failed">${fmtNum(counts.failed)} falliti</span>
      </div>`
    : '<p class="muted">Nessun piano attivo: attività rilevate da run, worktree o campagne di review.</p>'
  const worktreeStatus = snapshot.worktrees?.byStatus
  const worktreeBits = snapshot.worktrees?.available && worktreeStatus
    ? `<p class="muted">Worktree: ${fmtNum(worktreeStatus.active)} attivi · ${fmtNum(worktreeStatus.ready)} pronti · ${fmtNum(worktreeStatus.merged)} merged · ${fmtNum(worktreeStatus.merge_conflict)} in conflitto</p>`
    : ''
  return `
    <section class="card live-progress-card" id="liveProgressCard">
      <div class="live-progress-head">
        <strong>${esc(snapshot.plan?.title || snapshot.plan?.planId || 'Attività in corso')}</strong>
        <span class="live-progress-count" id="liveProgressCount">${countText}</span>
      </div>
      <div class="live-progress-bar" role="progressbar" aria-label="Avanzamento piano"
           aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progressPct}">
        <div class="live-progress-fill" style="width: ${progressPct}%"></div>
      </div>
      ${chips}
      <p class="muted">Fase corrente: <strong>${esc(snapshot.plan?.currentPhase || 'N/D')}</strong> · modalità ${esc(snapshot.plan?.autonomyMode || 'N/D')} · aggiornato ${esc(liveWhenText(snapshot.connection?.lastActivityAt))}</p>
      ${worktreeBits}
    </section>`
}

function liveTicketsHtml(snapshot) {
  const tickets = snapshot.plan?.tickets?.items ?? []
  const worktreesById = new Map((snapshot.worktrees?.items || []).map(w => [w.id, w]))
  const rows = tickets.map(ticket => {
    const meta = liveTicketStatusMeta(ticket.status)
    const worktree = ticket.worktreeId ? worktreesById.get(ticket.worktreeId) : null
    const worktreeCell = ticket.worktreeId
      ? `${esc(ticket.worktreeId)}${ticket.worktreeStatus ? ` <span class="muted">(${esc(ticket.worktreeStatus)})</span>` : ''}${worktree?.branch ? `<br><span class="mono muted">${esc(worktree.branch)}</span>` : ''}`
      : 'N/D'
    const modelEffort = ticket.model || ticket.effort
      ? `${esc(ticket.model || 'N/D')} · ${esc(ticket.effort || 'N/D')}`
      : 'N/D'
    const helpBadge = ticket.helpId ? ` <span class="badge badge-warn">HELP ${esc(ticket.helpId)}</span>` : ''
    return `<tr data-ticket-id="${esc(ticket.id)}" data-status="${esc(ticket.status)}">
      <td class="mono">${esc(ticket.id)}</td>
      <td>${esc(ticket.title || 'N/D')}${helpBadge}</td>
      <td>${esc(ticket.phase || 'N/D')}</td>
      <td><span class="badge ${meta.tone}">${esc(meta.label)}</span></td>
      <td class="mono">${esc(ticket.workerRef || 'N/D')}</td>
      <td>${modelEffort}</td>
      <td>${worktreeCell}</td>
      <td class="mono">${esc(ticket.proofRef || 'N/D')}</td>
    </tr>`
  }).join('')
  return `
    <section class="card live-tickets-card">
      <h3>Ticket del piano (${fmtNum(tickets.length)})</h3>
      <div class="table-wrap">
        <table id="liveTicketTable">
          <thead><tr><th>ID</th><th>Titolo</th><th>Fase</th><th>Stato</th><th>Worker</th><th>Modello / Effort</th><th>Worktree / Branch</th><th>proofRef</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="8" class="muted">Nessun ticket nel piano attivo.</td></tr>'}</tbody>
        </table>
      </div>
    </section>`
}

function liveSubagentsHtml(snapshot) {
  const subagents = snapshot.subagents || {}
  const groups = subagents.byModelEffort || []
  const rows = groups.map(group => {
    const roles = Object.entries(group.roles || {}).map(([role, n]) => `${role} ${n}`).join(', ')
    return `<tr>
      <td class="mono">${esc(group.provider || 'unknown')}</td>
      <td class="mono">${esc(group.model || 'unknown')}</td>
      <td>${esc(group.effort || 'N/D')}</td>
      <td class="num">${fmtNum(group.subagents)}</td>
      <td class="muted">${esc(roles || 'N/D')}</td>
    </tr>`
  }).join('')
  return `
    <section class="card live-subagents-card">
      <h3>Subagenti invocati</h3>
      <div class="live-kpi-row">
        <div class="live-kpi"><span class="live-kpi-label">Totale</span><span class="live-kpi-value" id="liveSubagentsTotal">${fmtNum(subagents.total ?? 0)}</span></div>
        <div class="live-kpi"><span class="live-kpi-label">Coordinatori</span><span class="live-kpi-value">${fmtNum(subagents.coordinators ?? 0)}</span></div>
        <div class="live-kpi"><span class="live-kpi-label">Worker</span><span class="live-kpi-value">${fmtNum(subagents.workers ?? 0)}</span></div>
        <div class="live-kpi"><span class="live-kpi-label">Revisori</span><span class="live-kpi-value">${fmtNum(subagents.reviewers ?? 0)}</span></div>
      </div>
      <div class="table-wrap">
        <table id="liveSubagentModelTable">
          <thead><tr><th>Provider</th><th>Modello</th><th>Effort</th><th class="num">Subagenti</th><th>Ruoli</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="5" class="muted">Nessun subagente registrato.</td></tr>'}</tbody>
        </table>
      </div>
    </section>`
}

function liveHelpHtml(snapshot) {
  const openHelp = snapshot.openHelp || []
  const items = openHelp.map(help => `<li><span class="badge badge-warn mono">${esc(help.id)}</span> ticket <strong>${esc(help.ticketId || 'N/D')}</strong> · fase ${esc(help.phase || 'N/D')} · ${help.blocking ? 'bloccante' : 'non bloccante'}</li>`).join('')
  return `
    <section class="card live-help-card" id="liveHelpCard">
      <h3>HELP aperti (${fmtNum(openHelp.length)})</h3>
      ${items
        ? `<ul class="live-help-list">${items}</ul>`
        : '<p class="muted">Nessuna richiesta HELP aperta.</p>'}
    </section>`
}

function renderLiveView(snapshot) {
  const content = el('content')
  if (!snapshot || snapshot.active !== true) {
    const history = snapshot?.history || {}
    const lastPlan = history.lastPlan
      ? `<p class="muted">Ultimo piano concluso: <strong>${esc(history.lastPlan.title || history.lastPlan.planId)}</strong> · ${esc(liveWhenText(history.lastPlan.completedAt))}</p>`
      : ''
    const lastRun = history.lastRun
      ? `<p class="muted">Ultima esecuzione registrata: <span class="mono">${esc(history.lastRun.runId)}</span> · ${esc(liveWhenText(history.lastRun.finishedAt))}</p>`
      : ''
    content.innerHTML = `
      <section class="card live-view live-empty" id="liveView">
        <div class="section-head">
          <div>
            <h2>Lavoro in corso</h2>
            <p class="muted">Nessun piano attivo, run in corso, worktree aperto o campagna di review in corso.</p>
          </div>
          <div class="row-actions">
            ${liveBadgeHtml()}
            <button id="btnLiveRefresh" class="btn btn-small" type="button">Aggiorna ora</button>
          </div>
        </div>
        ${lastPlan}
        ${lastRun}
      </section>`
    return
  }
  content.innerHTML = `
    <section class="card live-view" id="liveView">
      <div class="section-head">
        <div>
          <h2>Lavoro in corso</h2>
          <p class="muted">${esc(snapshot.connection?.hint || 'Aggiornamento in tempo reale')} · snapshot ${esc(liveWhenText(snapshot.generatedAt))} · piano <span class="mono">${esc(snapshot.plan?.planId || 'N/D')}</span></p>
        </div>
        <div class="row-actions">
          ${liveBadgeHtml()}
          <button id="btnLiveRefresh" class="btn btn-small" type="button">Aggiorna ora</button>
        </div>
      </div>
    </section>
    ${liveProgressHtml(snapshot)}
    ${liveTicketsHtml(snapshot)}
    ${liveSubagentsHtml(snapshot)}
    ${liveHelpHtml(snapshot)}
  `
}

async function loadLiveView({ background = false } = {}) {
  if (state.demo) {
    el('content').innerHTML = `
      <section class="card live-view" id="liveView">
        <h2>Lavoro in corso</h2>
        <p class="muted">La vista live mostra il lavoro reale e non è disponibile in modalità Demo.</p>
      </section>`
    return
  }
  const seq = ++state.live.loadSeq
  state.live.loading = !background
  try {
    const snapshot = await apiGet('/api/live')
    if (seq !== state.live.loadSeq) return
    state.live.snapshot = snapshot
    state.live.error = null
    updateLiveBanner()
    if (state.view === 'live') renderLiveView(snapshot)
  } catch (err) {
    if (seq !== state.live.loadSeq) return
    state.live.error = err.message
    if (state.view === 'live' && !background) {
      el('content').innerHTML = `
        <section class="card live-view" id="liveView">
          <h2>Lavoro in corso</h2>
          <p class="muted">Errore caricamento vista live: ${esc(err.message)}</p>
          <div class="row-actions"><button id="btnLiveRefresh" class="btn btn-small" type="button">Riprova</button></div>
        </section>`
    }
  } finally {
    if (seq === state.live.loadSeq) state.live.loading = false
  }
}

function updateLiveBanner() {
  const banner = el('liveBanner')
  if (!banner) return
  const snapshot = state.live.snapshot
  const show = !state.demo && snapshot?.active === true
  banner.classList.toggle('hidden', !show)
  if (!show) {
    banner.innerHTML = ''
    return
  }
  const info = liveConnectionInfo()
  const counts = snapshot.plan?.tickets
  const ticketText = counts ? `${counts.completed}/${counts.total} ticket completati` : 'attività in corso'
  banner.innerHTML = `
    <strong>Lavoro in corso:</strong>
    <span>${esc(ticketText)}${counts && counts.running ? ` · ${fmtNum(counts.running)} in corso` : ''}${counts && counts.blocked ? ` · ${fmtNum(counts.blocked)} bloccati` : ''}</span>
    <span class="badge ${info.tone}">${esc(info.label)}</span>
    <button class="btn btn-small" type="button" data-open-view="live">Apri la vista live</button>`
}

function renderOverview(data, smart = null, savings = null) {
  const k = data.kpis
  syncBaselineSelect(data.baselines)
  const baselineLabel = data.savingsSummary?.baselineLabel || savings?.baseline?.label || state.baseline || 'astra-medium'
  const pricedPct = data.coverage?.pricedPct ?? null
  const content = el('content')
  content.innerHTML = `
    ${renderSavingsPanelHtml(savings)}
    ${renderAutoReviewPanel(savings)}
    <h3 class="overview-group-title">Riepilogo economico · ${esc(periodLabel(state.days))}</h3>
    <div class="kpi-grid">
      <div class="card kpi-card"><div class="kpi-label">Equivalente API</div><div class="kpi-value">${formatMoneyDisplay(k.apiEquivalent, k.currency, k.byCurrency)}</div><div class="kpi-sub">${k.mixedCurrencies ? 'Valute multiple · conversione non configurata' : `Listino locale (${esc(k.currency)}) · cop. listini ${fmtPct(pricedPct)}`}</div></div>
      <div class="card kpi-card"><div class="kpi-label">Risparmio stimato</div><div class="kpi-value">${formatMoney(k.savingsAbsolute, data.savingsSummary?.currency ?? k.currency)}</div><div class="kpi-sub">${fmtPct(k.savingsPct)} vs ${esc(baselineLabel)}</div></div>
      <div class="card kpi-card"><div class="kpi-label">Chiamate ai modelli</div><div class="kpi-value">${fmtNum(k.modelCalls)}</div><div class="kpi-sub">Token: ${fmtCompact(k.totalTokens)}</div></div>
      <div class="card kpi-card"><div class="kpi-label">Cache input</div><div class="kpi-value">${fmtPct(k.cacheHitPct)}</div><div class="kpi-sub">Token serviti da prompt cache</div></div>
    </div>
    <h3 class="overview-group-title">Attività e qualità</h3>
    <div class="kpi-grid">
      <div class="card kpi-card"><div class="kpi-label">Conversazioni principali</div><div class="kpi-value">${fmtNum(k.chatsObserved)}</div><div class="kpi-sub">${fmtNum(k.subagentThreadsObserved ?? 0)} subagenti · ${fmtNum(k.totalThreadsObserved ?? k.chatsObserved)} thread totali</div></div>
      <div class="card kpi-card"><div class="kpi-label">Task Unit completate</div><div class="kpi-value">${fmtNum(k.taskUnitsCompleted)}</div><div class="kpi-sub">su ${fmtNum(k.taskUnitsTotal)} avviate</div></div>
      <div class="card kpi-card"><div class="kpi-label">Successo autonomo</div><div class="kpi-value">${fmtPct(k.autonomousPct)}</div><div class="kpi-sub">N=${fmtNum(k.evaluatedAttempts)} valutabili</div></div>
      <div class="card kpi-card"><div class="kpi-label">Escalation</div><div class="kpi-value">${fmtPct(k.escalationPct)}</div><div class="kpi-sub">Sostituzioni per difficoltà</div></div>
    </div>

    <div class="grid-2">
      <section class="card">
        <h2>Token giornalieri</h2>
        <div id="chartDailyTokens" class="chart-box" aria-label="Grafico token giornalieri"></div>
      </section>
      <section class="card">
        <h2>Distribuzione livelli L0–L7</h2>
        <div id="chartLevels" class="chart-box" aria-label="Grafico livelli L0–L7"></div>
      </section>
    </div>

    <div class="grid-2">
      <section class="card">
        <h2>Andamento esiti (autonomo / assistito / fallito)</h2>
        <div id="chartOutcomes" class="chart-box" aria-label="Grafico andamento esiti"></div>
      </section>
      <section class="card">
        <h2>Ripartizione lavoro vs costo equivalente</h2>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Modello</th><th class="num">Assegnazioni</th><th class="num">Quota lavoro</th><th class="num">Equivalente API</th></tr></thead>
            <tbody>
              ${(data.series.workVsCost || []).map(w => `
                <tr>
                  <td class="mono">${esc(w.model)}</td>
                  <td class="num">${fmtNum(w.assignments)}</td>
                  <td class="num">${fmtPct(w.workPct)}</td>
                  <td class="num">${formatMoney(w.apiEquiv, k.currency)}</td>
                </tr>
              `).join('') || '<tr><td colspan="4" class="muted">Nessun dato disponibile.</td></tr>'}
            </tbody>
          </table>
        </div>
      </section>
    </div>
    ${smartEmbeddedHtml(smart, 'overview')}
  `

  const daily = data.series.dailyTokens || []
  makeChart('chartDailyTokens', {
    tooltip: { trigger: 'axis' },
    xAxis: { type: 'category', data: daily.map(d => d.day) },
    yAxis: { type: 'value' },
    series: [{ name: 'Token', type: 'bar', data: daily.map(d => d.tokens), itemStyle: { color: '#0d7a78' } }],
  })

  const lvls = data.series.levels || []
  makeChart('chartLevels', {
    tooltip: { trigger: 'axis' },
    xAxis: { type: 'category', data: lvls.map(l => l.level) },
    yAxis: { type: 'value' },
    series: [{ name: 'Task Unit', type: 'bar', data: lvls.map(l => l.count), itemStyle: { color: '#3b82f6' } }],
  })

  const outs = data.series.dailyOutcomes || []
  makeChart('chartOutcomes', {
    tooltip: { trigger: 'axis' },
    legend: { data: ['Autonomo', 'Assistito', 'Fallito'] },
    xAxis: { type: 'category', data: outs.map(d => d.day) },
    yAxis: { type: 'value' },
    series: [
      { name: 'Autonomo', type: 'bar', stack: 'tot', data: outs.map(d => d.autonomous), itemStyle: { color: '#147a4b' } },
      { name: 'Assistito', type: 'bar', stack: 'tot', data: outs.map(d => d.assisted), itemStyle: { color: '#d97706' } },
      { name: 'Fallito', type: 'bar', stack: 'tot', data: outs.map(d => d.failed), itemStyle: { color: '#b42318' } },
    ],
  })
}

function paginateItems(items, pager) {
  const list = Array.isArray(items) ? items : []
  const total = list.length
  const pageSize = [10, 20, 50, 100].includes(Number(pager?.pageSize)) ? Number(pager.pageSize) : 20
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const page = Math.min(totalPages, Math.max(1, Number(pager?.page) || 1))
  if (pager) {
    pager.page = page
    pager.pageSize = pageSize
  }
  const offset = (page - 1) * pageSize
  return {
    slice: list.slice(offset, offset + pageSize),
    start: total === 0 ? 0 : offset + 1,
    end: Math.min(total, offset + pageSize),
    total,
    page,
    totalPages,
    pageSize,
  }
}

function renderPagerHtml(prefix, meta) {
  if (meta.total <= 10 && meta.page === 1) return ''
  return `
    <div class="review-pagination" id="${esc(prefix)}Pager" style="margin-top:12px">
      <div class="muted">Mostrate <strong>${fmtNum(meta.start)}–${fmtNum(meta.end)}</strong> di <strong>${fmtNum(meta.total)}</strong> · Pagina ${fmtNum(meta.page)} di ${fmtNum(meta.totalPages)}</div>
      <div class="row-actions">
        <label class="muted" for="${esc(prefix)}PageSize">Righe</label>
        <select id="${esc(prefix)}PageSize" aria-label="Righe per pagina">
          ${[10, 20, 50, 100].map(sz => `<option value="${sz}"${sz === meta.pageSize ? ' selected' : ''}>${sz}</option>`).join('')}
        </select>
        <button id="${esc(prefix)}Prev" class="btn btn-small" type="button"${meta.page <= 1 ? ' disabled' : ''}>← Precedente</button>
        <button id="${esc(prefix)}Next" class="btn btn-small" type="button"${meta.page >= meta.totalPages ? ' disabled' : ''}>Successiva →</button>
      </div>
    </div>`
}

function bindPagerEvents(prefix, pager, rerender) {
  const sizeSel = el(`${prefix}PageSize`)
  if (sizeSel) {
    sizeSel.addEventListener('change', e => {
      pager.pageSize = Number(e.target.value) || 20
      pager.page = 1
      rerender()
    })
  }
  const prevBtn = el(`${prefix}Prev`)
  if (prevBtn) {
    prevBtn.addEventListener('click', () => {
      if (pager.page > 1) {
        pager.page -= 1
        rerender()
      }
    })
  }
  const nextBtn = el(`${prefix}Next`)
  if (nextBtn) {
    nextBtn.addEventListener('click', () => {
      pager.page += 1
      rerender()
    })
  }
}

function renderChats(data) {
  const items = data.items || []
  const meta = paginateItems(items, state.chatsPager)
  el('content').innerHTML = `
    <section id="chatDetail" class="card hidden"></section>
    <section class="card">
      <h2>Conversazioni attribuibili</h2>
      <p class="muted">Gli identificativi sono pseudonimizzati. Le attività prive di chat verificabile sono raccolte in una voce separata.</p>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Chat</th><th>Progetto</th><th class="num">Task</th><th class="num">Superv.</th><th class="num">Worker</th><th class="num">Recuperi</th><th class="num">Totale</th><th class="num">Equiv. API</th><th class="num">Risparmio</th></tr></thead>
          <tbody>
            ${meta.slice.map(c => `
              <tr>
                <td><button class="btn" data-chat-id="${esc(c.id)}" type="button">${esc(c.label || c.pseudonym)}</button> <span class="muted mono">${esc(c.pseudonym)}</span></td>
                <td>${esc(c.projectName)}</td>
                <td class="num">${fmtNum(c.taskCount)}</td>
                <td class="num">${fmtCompact(c.supervisorTokens ?? 0)}</td>
                <td class="num">${fmtCompact(c.workerTokens ?? 0)}</td>
                <td class="num">${fmtCompact(c.recoveryTokens ?? 0)}</td>
                <td class="num"><strong>${fmtCompact(c.tokens)}</strong></td>
                <td class="num">${formatMoneyOrMixed(c.apiEquivalent, c.currency || data.currency, c.byCurrency)}</td>
                <td class="num">${fmtPct(c.savingsPct)}</td>
              </tr>
            `).join('') || '<tr><td colspan="9" class="muted">Nessuna conversazione registrata.</td></tr>'}
          </tbody>
        </table>
      </div>
      ${renderPagerHtml('chats', meta)}
    </section>
  `
  bindPagerEvents('chats', state.chatsPager, () => renderChats(data))
  const clearSelection = () => {
    for (const row of el('content').querySelectorAll('tr.is-selected')) row.classList.remove('is-selected')
  }
  const bindClose = () => {
    const closeBtn = el('content').querySelector('[data-close-chat-detail]')
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        el('chatDetail').classList.add('hidden')
        clearSelection()
      })
    }
  }
  for (const btn of el('content').querySelectorAll('[data-chat-id]')) {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-chat-id')
      clearSelection()
      btn.closest('tr')?.classList.add('is-selected')
      const d = el('chatDetail')
      d.classList.remove('hidden')
      d.innerHTML = `<p class="muted">Caricamento dettaglio chat…</p>`
      d.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      if (state.demo) {
        d.innerHTML = `<div class="section-head">
            <h3>Dettaglio albero deleghe (Demo)</h3>
            <div class="row-actions">
              <button class="btn btn-small" type="button" data-review-scope="thread" data-thread-id="${esc(id)}">Review Loop della chat</button>
              <button class="btn btn-small" type="button" data-close-chat-detail="true">Chiudi</button>
            </div>
          </div>
          <div class="tree-block">Astra medium · supervisore
├── TU-01 · Analisi
│   └── Luna medium · verificato
├── TU-02 · Implementazione
│   ├── DeepSeek Flash max · fallito
│   └── Astra medium · recupero verificato
└── TU-03 · Revisione
    └── Astra medium · verificato</div>`
        bindClose()
        return
      }
      try {
        const qs = queryParams()
        const detail = await apiGet(`/api/chats/${encodeURIComponent(id)}${qs ? '?' + qs : ''}`)
        const treeRows = []
        for (const r of detail.tree || []) {
          const stLabel = r.isStale ? `${r.status} [stale]` : r.status
          const runId = r.runId ? String(r.runId) : ''
          const attempts = (r.attempts || []).map(a =>
            `<div class="tu-attempt muted mono">├── tentativo #${fmtNum(a.attempt)} (${esc(a.stage)}) · ${esc(a.observed_model || 'N/D')} ${esc(a.observed_effort || '')} · ${esc(a.outcome || 'in corso')}</div>`
          ).join('')
          const reviewButton = runId
            ? `<button class="btn btn-small" type="button" data-review-scope="run" data-run-id="${esc(runId)}" data-thread-id="${esc(id)}">Review Loop TU</button>`
            : ''
          treeRows.push(`<div class="tu-row">
              <div class="tu-line">
                <span class="mono">TU ${esc(runId.slice(0, 8) || 'N/D')} · ${esc(r.role || 'N/D')} / ${esc(r.category || 'N/D')} · L${esc(r.level ?? '?')} · ${esc(stLabel || 'N/D')}</span>
                ${reviewButton}
              </div>
              ${attempts}
            </div>`)
        }
        d.innerHTML = `<div class="section-head">
            <h3>Dettaglio chat · ${esc(detail.thread?.pseudonym || id)}</h3>
            <div class="row-actions">
              <button class="btn btn-small" type="button" data-review-scope="thread" data-thread-id="${esc(id)}">Review Loop della chat</button>
              <button class="btn btn-small" type="button" data-close-chat-detail="true">Chiudi</button>
            </div>
          </div>
          <p class="muted">Supervisore: ${fmtCompact(detail.supervisorTotals?.tokens ?? 0)} token · Worker: ${fmtCompact(detail.workerTotals?.tokens ?? 0)} token · Recuperi: ${fmtCompact(detail.recoveryTotals?.tokens ?? 0)} token · Totale: ${fmtCompact(detail.totals?.tokens ?? 0)} token</p>
          <div class="tree-block tu-tree">${treeRows.join('') || '<span class="muted">Nessuna Task Unit registrata.</span>'}</div>`
        bindClose()
      } catch (err) {
        d.innerHTML = `<div class="section-head"><h3>Dettaglio chat</h3><button class="btn btn-small" type="button" data-close-chat-detail="true">Chiudi</button></div><p class="muted">Errore caricamento dettaglio: ${esc(err.message)}</p>`
        bindClose()
        showToast('Errore caricamento dettaglio: ' + err.message)
      }
    })
  }
}

function renderProjects(data) {
  const items = data.items || []
  const meta = paginateItems(items, state.projectsPager)
  el('content').innerHTML = `
    <section class="card">
      <h2>Repository e cartelle</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Progetto</th><th>Hash radice</th><th>Tipo</th><th class="num">Task</th><th class="num">Successo</th><th class="num">Token</th><th class="num">Equiv. API</th><th>Setup</th><th>Azioni</th></tr></thead>
          <tbody>
            ${meta.slice.map(p => `
              <tr>
                <td><strong>${esc(p.displayName)}</strong></td>
                <td class="mono">${esc(p.rootHashShort)}</td>
                <td>${esc(p.kind)}</td>
                <td class="num">${fmtNum(p.taskCount)}</td>
                <td class="num">${p.verifiedSuccess ? `${fmtPct(p.verifiedSuccess.rate)} <span class="muted">[${fmtPct(p.verifiedSuccess.low)}–${fmtPct(p.verifiedSuccess.high)}]</span>` : 'N/D'}</td>
                <td class="num">${fmtCompact(p.tokens)}</td>
                <td class="num">${formatMoneyOrMixed(p.apiEquivalent, p.currency || data.currency, p.byCurrency)}</td>
                <td>${(p.setups || []).map(s => `<span class="badge badge-info">${esc(s)}</span>`).join(' ') || 'N/D'}</td>
                <td class="row-actions">
                  <button class="btn btn-small" data-review-scope="project" data-project-id="${esc(p.id)}" type="button">Review Loop</button>
                  ${state.demo ? '' : `<button class="btn btn-danger btn-small" data-del-project="${esc(p.id)}" type="button">Elimina</button>`}
                </td>
              </tr>
            `).join('') || '<tr><td colspan="9" class="muted">Nessun progetto importato.</td></tr>'}
          </tbody>
        </table>
      </div>
      ${renderPagerHtml('projects', meta)}
    </section>
  `
  bindPagerEvents('projects', state.projectsPager, () => renderProjects(data))
  for (const btn of el('content').querySelectorAll('[data-del-project]')) {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-del-project')
      if (!confirm('Eliminare i dati analytics di questo progetto? I file sorgente originali non verranno toccati.')) return
      try {
        await apiPost('/api/delete', { projectId: id })
        state.review.projects = null
        showToast('Dati del progetto eliminati.')
        loadCurrentView()
      } catch (err) {
        showToast('Errore: ' + err.message)
      }
    })
  }
}

function renderModels(data) {
  const items = data.items || []
  const mixedStrategies = Array.isArray(data.mixedStrategies) ? data.mixedStrategies : []
  const modelsMeta = paginateItems(items, state.modelsPager)
  const mixedMeta = paginateItems(mixedStrategies, state.mixedStrategiesPager)
  el('content').innerHTML = `
    <section class="card">
      <h2>Performance modello ed effort</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Provider</th><th>Modello</th><th>Effort</th><th>Fase</th><th class="num">Tentativi</th><th class="num">Autonomi</th><th class="num">Assistiti</th><th class="num">Falliti</th><th class="num">Wilson 95%</th><th class="num">Token</th><th class="num">Equiv. API</th><th class="num">Costo/succ.</th><th class="num">Strategia</th><th class="num">Cop.</th><th class="num">Soddisf.</th></tr></thead>
          <tbody>
            ${modelsMeta.slice.map(m => `
              <tr>
                <td>${esc(m.provider)}</td>
                <td class="mono">${esc(m.model)}</td>
                <td>${esc(m.effort)}</td>
                <td>${esc(m.stage)}</td>
                <td class="num">${fmtNum(m.attempts)}${m.mixedModelAttempts ? ` <span class="muted">(${fmtNum(m.mixedModelAttempts)} misti)</span>` : ''}</td>
                <td class="num">${fmtPct(m.autonomousPct)}</td>
                <td class="num">${fmtPct(m.assistedPct)}</td>
                <td class="num">${fmtPct(m.failedPct)}</td>
                <td class="num">${m.verifiedSuccess ? `${fmtPct(m.verifiedSuccess.rate)} [${fmtPct(m.verifiedSuccess.low)}–${fmtPct(m.verifiedSuccess.high)}]` : 'N/D'}</td>
                <td class="num">${fmtCompact(m.tokens ?? 0)}</td>
                <td class="num">${formatMoneyOrMixed(m.apiEquivalent, m.currency || data.currency, m.byCurrency)}</td>
                <td class="num">${formatMoneyOrMixed(
                  m.observedCostPerSuccess ?? m.costPerSuccess,
                  m.currency || data.currency,
                  m.observedCostPerSuccessByCurrency
                )}</td>
                <td class="num">${formatMoneyOrMixed(
                  m.observedStrategyCostPerVerifiedTask ?? m.strategyCostPerVerifiedTask,
                  m.observedStrategyCurrency || m.currency || data.currency,
                  m.observedStrategyCostPerVerifiedTaskByCurrency
                )}</td>
                <td class="num">${m.costCoveragePct !== null && m.costCoveragePct !== undefined ? `${fmtPct(m.costCoveragePct)} (${fmtNum(m.costedVerifiedAttempts ?? 0)}/${fmtNum(m.verifiedAttempts ?? 0)})` : 'N/D'}</td>
                <td class="num">${m.satisfaction !== null && m.satisfaction !== undefined ? `${String(m.satisfaction).replace('.', ',')}/5 (${fmtNum(m.satisfactionSamples)})` : 'N/D'}</td>
              </tr>
            `).join('') || '<tr><td colspan="15" class="muted">Nessun dato modello disponibile.</td></tr>'}
          </tbody>
        </table>
      </div>
      ${renderPagerHtml('models', modelsMeta)}
    </section>
    ${mixedStrategies.length ? `
      <section class="card">
        <h2>Strategie miste</h2>
        <p class="muted">Percorsi con più modelli o effort nello stesso tentativo: il costo resta associato alla strategia complessiva.</p>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Percorso</th><th class="num">Task verificati</th><th class="num">Token</th><th class="num">Costo osservato/task</th><th class="num">Costo effettivo/task</th></tr></thead>
            <tbody>
              ${mixedMeta.slice.map(ms => `
                <tr>
                  <td class="mono">${esc(ms.strategyPath)}</td>
                  <td class="num">${fmtNum(ms.verifiedTasks)}</td>
                  <td class="num">${fmtCompact(ms.tokens ?? 0)}</td>
                  <td class="num">${formatMoneyOrMixed(ms.observedStrategyCostPerVerifiedTask, ms.currency || data.currency, ms.observedStrategyCostPerVerifiedTaskByCurrency)}</td>
                  <td class="num">${formatMoneyOrMixed(ms.effectiveStrategyCostPerVerifiedTask, ms.currency || data.currency, ms.effectiveStrategyCostPerVerifiedTaskByCurrency)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
        ${renderPagerHtml('mixedStrategies', mixedMeta)}
      </section>
    ` : ''}
  `
  bindPagerEvents('models', state.modelsPager, () => renderModels(data))
  bindPagerEvents('mixedStrategies', state.mixedStrategiesPager, () => renderModels(data))
}

function formatHeatmapColParts(col) {
  const raw = String(col || '').trim()
  const idx = raw.lastIndexOf(' ')
  let model = idx > 0 ? raw.slice(0, idx) : raw
  const effort = idx > 0 ? raw.slice(idx + 1) : ''
  const slash = model.lastIndexOf('/')
  if (slash >= 0) model = model.slice(slash + 1)
  return { model, effort, full: raw }
}

function formatHeatmapColLabel(col) {
  const { model, effort } = formatHeatmapColParts(col)
  return effort ? `${model}\n${effort}` : model
}

function renderTasks(data, smart = null) {
  const cats = data.categories || []
  const cols = data.columns || []
  const cellMap = new Map((data.cells || []).map(c => [`${c.category}|||${c.column}`, c]))
  const heatData = []
  cats.forEach((cat, yi) => {
    cols.forEach((col, xi) => {
      const c = cellMap.get(`${cat}|||${col}`)
      if (c && c.autonomousPct !== null) {
        heatData.push({
          value: [xi, yi, Number(c.autonomousPct)],
          samples: c.samples ?? 0,
          insufficient: Boolean(c.insufficientSample),
          fullCol: col,
          category: cat,
        })
      }
    })
  })
  const chartHeight = Math.max(320, cats.length * 48 + 150)

  el('content').innerHTML = `
    <section class="card">
      <div class="section-head">
        <div>
          <h2>Specializzazioni · Categoria × Modello/Effort</h2>
          <p class="muted">Percentuale di successo autonomo per combinazione. Soglia minima campione: ${fmtNum(data.minSamples)} (asterisco <code>*</code> per celle sotto soglia).</p>
        </div>
      </div>
      ${cols.length && heatData.length
        ? `<div id="chartHeatmap" class="chart-box" style="height:${chartHeight}px"></div>`
        : '<p class="muted">Nessun dato sufficiente per costruire la mappa nel periodo selezionato.</p>'}
    </section>
    <section class="card">
      <h3>Matrice di dettaglio</h3>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Categoria</th>${cols.map(c => {
            const p = formatHeatmapColParts(c)
            return `<th class="num spec-col-head" title="${esc(p.full)}"><span class="mono">${esc(p.model)}</span>${p.effort ? `<br><span class="muted">${esc(p.effort)}</span>` : ''}</th>`
          }).join('')}</tr></thead>
          <tbody>
            ${cats.map(cat => `
              <tr>
                <td><strong>${esc(cat)}</strong></td>
                ${cols.map(col => {
                  const c = cellMap.get(`${cat}|||${col}`)
                  if (!c || c.autonomousPct === null) return '<td class="num muted">N/D</td>'
                  const pct = Number(c.autonomousPct)
                  const tone = pct >= 80 ? 'badge-ok' : (pct >= 60 ? 'badge-info' : 'badge-warn')
                  const badge = c.insufficientSample ? ' <span class="badge badge-warn">n&lt;min</span>' : ''
                  return `<td class="num spec-cell"><span class="badge ${tone}">${fmtPct(pct)}</span><div class="spec-cell-meta muted">n=${fmtNum(c.samples)}${badge}</div></td>`
                }).join('')}
              </tr>
            `).join('') || `<tr><td colspan="${Math.max(1, cols.length + 1)}" class="muted">Nessuna categoria registrata nel periodo.</td></tr>`}
          </tbody>
        </table>
      </div>
    </section>
    ${smartEmbeddedHtml(smart, 'tasks')}
  `
  if (cols.length && heatData.length) {
    makeChart('chartHeatmap', {
      animationDuration: 250,
      tooltip: {
        position: 'top',
        formatter: params => {
          const d = params?.data || {}
          const pctText = fmtPct(d.value?.[2] ?? null)
          const warn = d.insufficient ? '<br><span style="color:#d97706">Campione sotto soglia minima</span>' : ''
          return `<strong>${esc(d.category || '')}</strong><br>${esc(d.fullCol || '')}<br>Successo autonomo: <strong>${pctText}</strong><br>Campioni: n=${fmtNum(d.samples ?? 0)}${warn}`
        },
      },
      grid: { top: 18, left: 16, right: 20, bottom: 92, containLabel: true },
      xAxis: {
        type: 'category',
        data: cols.map(formatHeatmapColLabel),
        axisLabel: {
          interval: 0,
          rotate: cols.length > 5 ? 25 : 0,
          fontSize: 11,
          lineHeight: 14,
        },
        splitArea: { show: true },
      },
      yAxis: {
        type: 'category',
        data: cats,
        axisLabel: { fontSize: 12, fontWeight: 600 },
        splitArea: { show: true },
      },
      visualMap: {
        min: 0,
        max: 100,
        calculable: false,
        orient: 'horizontal',
        left: 'center',
        bottom: 6,
        itemWidth: 14,
        itemHeight: 200,
        text: ['100%', '0%'],
        inRange: {
          color: ['#ef4444', '#f59e0b', '#38bdf8', '#10b981'],
        },
      },
      series: [{
        type: 'heatmap',
        data: heatData,
        itemStyle: {
          borderRadius: 6,
          borderWidth: 3,
          borderColor: 'transparent',
        },
        label: {
          show: true,
          fontWeight: 700,
          fontSize: 12,
          color: '#0f172a',
          formatter: p => {
            const d = p?.data || {}
            const pct = Number(d.value?.[2])
            if (!Number.isFinite(pct)) return 'N/D'
            return `${pct.toFixed(pct % 1 === 0 ? 0 : 1).replace('.', ',')}%${d.insufficient ? '*' : ''}`
          },
        },
        emphasis: {
          itemStyle: {
            shadowBlur: 8,
            shadowColor: 'rgba(0, 0, 0, 0.22)',
          },
        },
      }],
    })
  }
}

function renderCosts(data, smart = null) {
  const p = data.panels || {}
  const cur = data.currency || 'USD'
  const mode = data.mode || state.costMode || 'constant_tokens'
  const isPerTask = mode === 'per_verified_task'
  const comparisons = data.comparisons || []
  const compMeta = paginateItems(comparisons, state.costComparisonsPager)
  const eco = data.economics || {}
  const obs = data.observed || {}
  const selectedComp = comparisons.find(s => s.baseline === data.selectedBaseline) || comparisons[0] || null
  const observedCostValue = obs.costPerVerifiedTask !== undefined ? obs.costPerVerifiedTask : selectedComp?.observedCostPerVerifiedTask
  const observedCurrency = obs.currency ?? selectedComp?.observedCurrency ?? selectedComp?.currency ?? cur
  const observedPerTaskByCurrency = obs.costPerVerifiedTaskByCurrency
    ?? selectedComp?.observedCostPerVerifiedTaskByCurrency
    ?? null
  const observedCoveragePct = obs.verifiedTaskCoveragePct ?? selectedComp?.verifiedTaskCoveragePct ?? selectedComp?.taskCostCoveragePct
  const observedCosted = obs.costedVerifiedTasks ?? selectedComp?.costedVerifiedTasks ?? 0
  const observedVerified = obs.verifiedTasks ?? selectedComp?.verifiedTasks ?? 0
  const strategyCoveragePct = obs.strategyCoveragePct ?? selectedComp?.strategyCoveragePct
  const unpricedConcluded = obs.unpricedConcludedRuns ?? selectedComp?.unpricedConcludedRuns ?? 0
  const effectivePerTask = obs.effectiveCostPerVerifiedTask !== undefined
    ? obs.effectiveCostPerVerifiedTask
    : selectedComp?.effectiveCostPerVerifiedTask
  const effectivePerTaskByCurrency = obs.effectiveCostPerVerifiedTaskByCurrency
    ?? selectedComp?.effectiveCostPerVerifiedTaskByCurrency
    ?? null
  const activeCostValue = obs.activeCost !== undefined ? obs.activeCost : eco.activeCost
  const activeCurrency = obs.activeCurrency ?? eco.activeCurrency ?? cur
  const activeByCurrency = obs.activeByCurrency ?? eco.activeByCurrency
  const activeTasksCount = obs.activeTasks ?? eco.activeTasks ?? 0
  syncBaselineSelect(data.baselines)
  el('content').innerHTML = `
    <div class="kpi-grid">
      <div class="card kpi-card"><div class="kpi-label">Addebiti osservati</div><div class="kpi-value">${formatMoney(p.observedBilled?.amount, cur)}</div><div class="kpi-sub">${esc(p.observedBilled?.reason || 'N/D')}</div></div>
      <div class="card kpi-card"><div class="kpi-label">Riportato dal provider</div><div class="kpi-value">${formatMoney(p.providerReported?.amount, p.providerReported?.currency || 'USD')}</div><div class="kpi-sub">${fmtNum(p.providerReported?.rows || 0)} ricevute</div></div>
      <div class="card kpi-card"><div class="kpi-label">Equivalente API</div><div class="kpi-value">${formatMoney(p.apiEquivalent?.amount, cur)}</div><div class="kpi-sub">Copertura: ${fmtPct(p.apiEquivalent?.coveragePct)}</div></div>
      <div class="card kpi-card"><div class="kpi-label">Sconto cache (separato)</div><div class="kpi-value">${formatMoney(p.cacheDiscount?.amount, 'USD')}</div><div class="kpi-sub">Mai sommato al risparmio</div></div>
    </div>
    ${isPerTask ? `
      <section class="card">
        <h2>Indicatori canonici separati dal campione di confronto</h2>
        <div class="kpi-grid">
          <div class="card kpi-card">
            <div class="kpi-label">Costo osservato per task verificato</div>
            <div class="kpi-value" id="observedCostPerVerifiedTask">${formatMoneyOrMixed(observedCostValue, observedCurrency, observedPerTaskByCurrency)}</div>
            <div class="kpi-sub">Solo esecuzioni concluse · copertura verificati ${fmtPct(observedCoveragePct)} (${fmtNum(observedCosted)}/${fmtNum(observedVerified)})${observedCurrency === 'MIXED' ? ' · valute separate non sommate' : ''}</div>
          </div>
          <div class="card kpi-card">
            <div class="kpi-label">Costo effettivo per task verificato</div>
            <div class="kpi-value" id="effectiveStrategyCostPerVerifiedTask">${formatMoneyOrMixed(effectivePerTask, observedCurrency, effectivePerTaskByCurrency)}</div>
            <div class="kpi-sub">${effectivePerTask !== null && effectivePerTask !== undefined
              ? `Tutte le ${fmtNum(obs.concludedTasks ?? 0)} esecuzioni concluse sono valorizzate`
              : `Copertura strategia ${fmtPct(strategyCoveragePct)} · ${fmtNum(unpricedConcluded)} esecuzioni concluse senza costo completo`}</div>
          </div>
          <div class="card kpi-card">
            <div class="kpi-label">Spesa attività in corso</div>
            <div class="kpi-value" id="activeSpend">${formatMoneyOrMixed(activeCostValue, activeCurrency, activeByCurrency)}</div>
            <div class="kpi-sub">${fmtNum(activeTasksCount)} attività ancora in corso · escluse dal costo per risultato</div>
          </div>
        </div>
      </section>` : ''}
    <section class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:10px">
        <h2 style="margin:0">Confronto scenari</h2>
        <select id="costModeSelect" aria-label="Modalità di simulazione economica">
          <option value="constant_tokens" ${state.costMode === 'constant_tokens' ? 'selected' : ''}>A parità di token</option>
          <option value="historical_effort" ${state.costMode === 'historical_effort' ? 'selected' : ''}>Storica per modello/effort</option>
          <option value="per_verified_task" ${state.costMode === 'per_verified_task' ? 'selected' : ''}>Per task verificato (con recuperi)</option>
        </select>
      </div>
      <div class="table-wrap">
        <table id="costComparisonTable">
          <thead>${isPerTask
            ? '<tr><th>Scenario</th><th class="num">Costo corrente (campione)</th><th class="num">Costo alternativo (campione)</th><th class="num">Risparmio</th><th class="num">Risparmio %</th><th class="num">Copertura confronto</th></tr>'
            : '<tr><th>Scenario</th><th class="num">Costo stimato</th><th class="num">Riferimento</th><th class="num">Differenza</th><th class="num">Risparmio %</th><th class="num">Copertura</th></tr>'}</thead>
          <tbody>
            ${compMeta.slice.map(s => isPerTask ? `
              <tr data-baseline="${esc(s.baseline)}">
                <td><strong>${esc(s.baselineLabel)}</strong>${s.currencyMismatch ? ' <span class="badge badge-warn">valute miste</span>' : ''}</td>
                <td class="num" data-col="actual">${formatMoney(s.comparableActualCostPerVerifiedTask, s.comparisonCurrency || s.currency)}</td>
                <td class="num" data-col="baseline">${formatMoney(s.comparableBaselineCostPerVerifiedTask, s.comparisonCurrency || s.currency)}</td>
                <td class="num" data-col="savings">${formatMoney(s.savingsAbsolute, s.comparisonCurrency || s.currency)} ${s.isCostIncrease ? '<span class="badge badge-err">aggravio</span>' : ''}</td>
                <td class="num" data-col="savings-pct">${fmtPct(s.savingsPct)}${s.savingsPct === null && (s.comparableRuns ?? 0) > 0 && (s.comparableVerifiedTasks ?? 0) === 0 ? '<div class="muted">Nessun risultato verificato confrontabile</div>' : ''}</td>
                <td class="num" data-col="coverage">${s.comparisonTaskCoveragePct !== null && s.comparisonTaskCoveragePct !== undefined
                  ? `${fmtPct(s.comparisonTaskCoveragePct)}<div class="muted">${fmtNum(s.comparableRuns ?? 0)}/${fmtNum(s.costedStrategyTasks ?? s.costedVerifiedTasks ?? 0)} task · ${fmtNum(s.comparableVerifiedTasks ?? 0)} verificati</div>`
                  : 'N/D'}</td>
              </tr>` : `
              <tr data-baseline="${esc(s.baseline)}">
                <td><strong>${esc(s.baselineLabel)}</strong>${s.currencyMismatch ? ' <span class="badge badge-warn">valute miste</span>' : ''}</td>
                <td class="num" data-col="actual">${formatMoney(s.actualEquivalent, s.currency)}</td>
                <td class="num" data-col="baseline">${formatMoney(s.baselineEquivalent, s.currency)}</td>
                <td class="num" data-col="savings">${formatMoney(s.savingsAbsolute, s.currency)} ${s.isCostIncrease ? '<span class="badge badge-err">aggravio</span>' : ''}</td>
                <td class="num" data-col="savings-pct">${fmtPct(s.savingsPct)}</td>
                <td class="num" data-col="coverage">${fmtPct(s.coveragePct)}</td>
              </tr>`).join('') || '<tr><td colspan="6" class="muted">Configura i listini in Impostazioni per calcolare gli scenari.</td></tr>'}
          </tbody>
        </table>
      </div>
      ${renderPagerHtml('costComparisons', compMeta)}
      ${isPerTask ? `<p class="muted">La tabella confronta esclusivamente i task interamente confrontabili nella stessa valuta: costo corrente, costo alternativo, risparmio e percentuale derivano dallo stesso campione con almeno un risultato verificato. Il costo osservato e la spesa delle attività in corso sono indicatori canonici separati.</p>${selectedComp?.reason ? `<p class="muted" id="costComparisonReason">${esc(selectedComp.reason)}</p>` : ''}` : ''}
    </section>
    ${smartEmbeddedHtml(smart, 'costs')}
  `
  bindPagerEvents('costComparisons', state.costComparisonsPager, () => renderCosts(data, smart))
  const sel = el('costModeSelect')
  if (sel) {
    sel.addEventListener('change', e => {
      state.costMode = e.target.value
      state.costComparisonsPager.page = 1
      loadCurrentView()
    })
  }
}

const ASSISTANCE_REASON_LABELS = Object.freeze({
  permissions: 'Permessi',
  environment: 'Ambiente',
  ambiguous_requirement: 'Requisito ambiguo',
  technical_error: 'Errore tecnico',
  insufficient_proof: 'Prova insufficiente',
  other: 'Altro',
  unknown: 'Sconosciuto',
})
const ASSISTANCE_DELIVERY_LABELS = Object.freeze({
  confirmed: 'Confermata',
  unknown: 'Ignota',
  accepted: 'Accettata',
  attempted: 'Tentata',
  error: 'Errore',
  missing: 'Non tentata',
})
const ASSISTANCE_OUTCOME_LABELS = Object.freeze({
  verified: 'Verificato',
  failed: 'Fallito',
  blocked: 'Bloccato',
  takeover: 'Subentro',
  cancelled: 'Annullato',
  unavailable: 'Non disponibile',
  incomplete: 'Incompleto',
  review_rejected: 'Respinto in review',
})
const ASSISTANCE_APPLICATION_LABELS = Object.freeze({
  verified: 'Applicazione verificata',
  not_verified: 'Applicazione non verificata',
  unknown: 'Applicazione ignota',
  abandoned: 'Applicazione abbandonata',
})
const ASSISTANCE_ACTION_LABELS = Object.freeze({
  resume: 'Ripresa',
  replace: 'Sostituzione',
  takeover: 'Subentro',
  blocked: 'Bloccata',
  guide: 'Guida',
})
const ASSISTANCE_CHANNEL_LABELS = Object.freeze({
  send_message: 'Messaggio al worker',
  followup_task: 'Follow-up del task',
  final_response: 'Risposta finale',
})
const ASSISTANCE_REASON_ORDER = [
  'permissions', 'environment', 'ambiguous_requirement', 'technical_error',
  'insufficient_proof', 'other', 'unknown',
]

function fmtUxInstant(value) {
  const ms = Date.parse(value)
  if (!Number.isFinite(ms)) return 'N/D'
  return `${new Intl.DateTimeFormat('it-IT', {
    dateStyle: 'short',
    timeStyle: 'medium',
    timeZone: 'UTC',
  }).format(new Date(ms))} UTC`
}

function fmtUxShortDate(value) {
  const ms = Date.parse(value)
  if (!Number.isFinite(ms)) return 'N/D'
  return `${new Intl.DateTimeFormat('it-IT', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(new Date(ms))} UTC`
}

function fmtUxDuration(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(Number(ms))) return 'N/D'
  const value = Math.max(0, Number(ms))
  if (value < 1000) return `${Math.round(value)} ms`
  if (value < 60000) return `${(value / 1000).toFixed(1).replace('.', ',')} s`
  const minutes = Math.floor(value / 60000)
  const seconds = Math.round((value % 60000) / 1000)
  return `${minutes} min ${seconds} s`
}

function formatUxMoneyMinor(amountMinor, currency) {
  if (amountMinor === null || amountMinor === undefined
      || !Number.isFinite(Number(amountMinor)) || !currency) return 'N/D'
  return formatMoney(Number(amountMinor) / 100, currency)
}

function formatUxMoneyList(costsByCurrency) {
  const entries = Object.entries(costsByCurrency || {})
    .filter(([currency, amount]) => currency && Number.isFinite(Number(amount)))
    .sort(([left], [right]) => left.localeCompare(right))
  if (!entries.length) return 'N/D'
  return entries.map(([currency, amount]) => formatUxMoneyMinor(amount, currency)).join(' + ')
}

function assistanceTokenSummary(costs = {}) {
  const tokens = costs.tokens || {}
  const total = tokens.total === null || tokens.total === undefined
    ? 'token N/D'
    : `${fmtNum(tokens.total)} token`
  return `${total} · copertura ${fmtNum(tokens.knownRequests)}/${fmtNum(tokens.knownRequests + tokens.missingRequests)}`
}

function assistanceReasonLabel(code) {
  return ASSISTANCE_REASON_LABELS[code] || code || 'Sconosciuto'
}

function assistanceDeliveryLabel(state) {
  return ASSISTANCE_DELIVERY_LABELS[state] || state || 'Non tentata'
}

function assistanceOutcomeLabel(outcome) {
  return ASSISTANCE_OUTCOME_LABELS[outcome] || outcome || 'Non concluso'
}

function assistanceDeliveryTone(state) {
  if (state === 'confirmed') return 'badge-ok'
  if (state === 'unknown') return 'badge-warn'
  if (state === 'error') return 'badge-err'
  if (state === 'accepted' || state === 'attempted') return 'badge-info'
  return 'badge-neutral'
}

function assistanceOutcomeTone(outcome) {
  if (outcome === 'verified') return 'badge-ok'
  if (outcome === 'failed') return 'badge-err'
  if (['blocked', 'takeover', 'cancelled', 'unavailable', 'incomplete', 'review_rejected'].includes(outcome)) {
    return 'badge-warn'
  }
  return 'badge-neutral'
}

function assistanceStatusBadge(request) {
  if (request.success) return { label: 'Successo stesso worker', tone: 'badge-ok' }
  if (request.substitutionSuccess) {
    return {
      label: request.substitutionClass === 'after_takeover'
        ? 'Successo dopo subentro'
        : 'Successo dopo sostituzione',
      tone: 'badge-info',
    }
  }
  if (request.pending) return { label: 'Pendente', tone: 'badge-warn' }
  if (!request.replied && request.runTerminal) return { label: 'Chiusa senza risposta', tone: 'badge-warn' }
  if (request.runOutcome === 'verified' && request.deliveryState !== 'confirmed') {
    return { label: 'Verificato con consegna non confermata', tone: 'badge-warn' }
  }
  if (request.runOutcome === 'verified') {
    return { label: 'Verificato, successo non attribuito', tone: 'badge-warn' }
  }
  return {
    label: request.runOutcome ? assistanceOutcomeLabel(request.runOutcome) : 'Non valutabile',
    tone: assistanceOutcomeTone(request.runOutcome),
  }
}

function assistanceDateBound(value, endExclusive) {
  if (!value) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const start = Date.parse(`${value}T00:00:00.000Z`)
    if (Number.isFinite(start)) {
      return new Date(start + (endExclusive ? 86400000 : 0)).toISOString()
    }
  }
  return value
}

function assistanceQueryParams() {
  const p = new URLSearchParams()
  if (state.demo) p.set('demo', 'true')
  const f = state.assistance.filters
  let from = assistanceDateBound(f.from, false)
  let to = assistanceDateBound(f.to, true)
  if (!f.from && !f.to && state.days) {
    if (state.days === 'today') {
      if (state.demo) {
        const anchor = Date.parse(state.assistance.demoAnchor || state.assistance.view?.generatedAt || '')
        if (Number.isFinite(anchor)) {
          const d = new Date(anchor)
          d.setHours(0, 0, 0, 0)
          from = d.toISOString()
          to = new Date(anchor).toISOString()
        }
      } else {
        from = startOfLocalTodayIso()
        to = new Date().toISOString()
      }
    } else {
      const days = Number(state.days)
      if (Number.isFinite(days) && days > 0) {
        if (state.demo) {
          const anchor = Date.parse(state.assistance.demoAnchor || state.assistance.view?.generatedAt || '')
          if (Number.isFinite(anchor)) {
            from = new Date(anchor - days * 86400000).toISOString()
            to = new Date(anchor).toISOString()
          }
        } else {
          const now = Date.now()
          from = new Date(now - days * 86400000).toISOString()
          to = new Date(now).toISOString()
        }
      }
    }
  }
  if (from) p.set('from', from)
  if (to) p.set('to', to)
  for (const key of [
    'projectKey', 'model', 'role', 'setup', 'help', 'reason', 'supervisorRef',
  ]) {
    if (f[key]) p.set(key, f[key])
  }
  return p
}

function assistanceApiUrl() {
  const query = assistanceQueryParams().toString()
  return `${state.demo ? '/api/ux/demo' : '/api/ux/assistance'}${query ? `?${query}` : ''}`
}

function assistanceExportUrl(format) {
  const query = assistanceQueryParams().toString()
  return `/api/ux/export/${encodeURIComponent(format)}${query ? `?${query}` : ''}`
}

function assistanceHasActiveFilters() {
  return Object.values(state.assistance.filters).some(value => Boolean(value))
}

function assistancePeriodText(view) {
  const filters = view?.filters || state.assistance.view?.filters || {}
  if (filters.from || filters.to) {
    const from = filters.from ? fmtUxShortDate(filters.from) : 'inizio'
    const to = filters.to ? fmtUxShortDate(filters.to) : 'senza limite'
    return `dal ${from} al ${to} (fine esclusa)`
  }
  if (state.days) return esc(periodLabel(state.days))
  return view?.demo || state.demo ? 'tutto il campione demo' : 'tutto lo storico'
}

function assistanceSelectOptions(values, selected, labeler = value => value) {
  const unique = [...new Set(
    (Array.isArray(values) ? values : [])
      .filter(value => value !== null && value !== undefined && value !== '')
      .map(value => String(value))
  )]
  if (selected && !unique.includes(String(selected))) unique.push(String(selected))
  unique.sort((left, right) => left.localeCompare(right, 'it'))
  return unique.map(value =>
    `<option value="${esc(value)}"${String(selected) === value ? ' selected' : ''}>${esc(labeler(value))}</option>`
  ).join('')
}

function assistanceFiltersHtml(view) {
  const f = state.assistance.filters
  const available = state.assistance.availableFilters || view?.availableFilters || {}
  const projectOptions = assistanceSelectOptions(available.projects, f.projectKey,
    value => `Progetto ${value}`)
  const modelOptions = assistanceSelectOptions(available.models, f.model)
  const roleOptions = assistanceSelectOptions(
    [...new Set([...(available.roles || []), 'worker', 'reviewer', 'supervisor'])],
    f.role,
  )
  const setupValues = [...(available.setups || []).filter(Boolean), '__unknown__']
  const setupOptions = assistanceSelectOptions(setupValues, f.setup,
    value => value === '__unknown__' ? 'Setup sconosciuto' : value)
  const helpValues = [...new Set(['H1', 'H2', ...(available.helpIds || [])])]
    .filter(Boolean)
    .sort((left, right) => {
      const norm = value => /^H\d+$/.test(value) ? Number(value.slice(1)) : Number.MAX_SAFE_INTEGER
      return norm(left) - norm(right) || left.localeCompare(right)
    })
  const helpOptions = [
    ...helpValues.map(value => `<option value="${esc(value)}"${f.help === value ? ' selected' : ''}>${esc(value)}</option>`),
    `<option value="other"${f.help === 'other' ? ' selected' : ''}>Altri (H3+ e non H1/H2)</option>`,
  ].join('')
  const reasonOptions = assistanceSelectOptions(
    [...new Set([...ASSISTANCE_REASON_ORDER, ...(available.reasons || [])])],
    f.reason,
    value => `${assistanceReasonLabel(value)} (${value})`,
  )
  const supervisorOptions = assistanceSelectOptions(available.supervisors, f.supervisorRef)
  return `
    <form id="assistanceFilterForm" class="assistance-filter-form" aria-label="Filtri Assistenza">
      <div class="assistance-filter-grid">
        <label for="assistanceFrom">Dal
          <input id="assistanceFrom" name="from" type="date" value="${esc(f.from)}" aria-describedby="assistancePeriodHint" />
        </label>
        <label for="assistanceTo">Al
          <input id="assistanceTo" name="to" type="date" value="${esc(f.to)}" aria-describedby="assistancePeriodHint" />
        </label>
        <label for="assistanceProject">Progetto
          <select id="assistanceProject" name="projectKey">
            <option value="">Tutti i progetti</option>
            ${projectOptions}
          </select>
        </label>
        <label for="assistanceModel">Modello
          <select id="assistanceModel" name="model">
            <option value="">Tutti i modelli</option>
            ${modelOptions}
          </select>
        </label>
        <label for="assistanceRole">Ruolo
          <select id="assistanceRole" name="role">
            <option value="">Tutti i ruoli</option>
            ${roleOptions}
          </select>
        </label>
        <label for="assistanceSetup">Setup
          <select id="assistanceSetup" name="setup">
            <option value="">Tutti i setup</option>
            ${setupOptions}
          </select>
        </label>
        <label for="assistanceHelp">Richiesta H
          <select id="assistanceHelp" name="help">
            <option value="">Tutte le richieste</option>
            ${helpOptions}
          </select>
        </label>
        <label for="assistanceReason">Motivo
          <select id="assistanceReason" name="reason">
            <option value="">Tutti i motivi</option>
            ${reasonOptions}
          </select>
        </label>
        <label for="assistanceSupervisor">Supervisore
          <select id="assistanceSupervisor" name="supervisorRef">
            <option value="">Tutti i supervisori</option>
            ${supervisorOptions}
          </select>
        </label>
      </div>
      <div class="assistance-filter-actions">
        <button id="assistanceApply" class="btn btn-primary" type="submit">Applica filtri</button>
        <button id="assistanceReset" class="btn" type="button">Azzera filtri</button>
        <span class="muted" id="assistancePeriodHint">Intervallo in UTC: inizio incluso, fine esclusa. Se Dal e Al sono vuoti vale il filtro globale (${assistancePeriodText(view)}).</span>
      </div>
    </form>
  `
}

function assistanceSourceBannersHtml(view) {
  if (!view) return ''
  const source = view.sourceState || {}
  const banners = []
  if (view.demo || state.demo) {
    banners.push(`<div class="assistance-source-banner assistance-demo-note" role="status">
      <span class="badge badge-warn">Demo sintetica</span>
      <span>Questo blocco usa il campione UX A–E con dati dimostrativi riconoscibili.</span>
    </div>`)
  }
  if (source.telemetryEnabled === false) {
    banners.push(`<div class="assistance-source-banner assistance-source-off" role="status">
      <span class="badge badge-warn">Raccolta disattivata</span>
      <span>La telemetria analytics è disattivata. I conteggi restano fermi finché non viene riattivata.</span>
    </div>`)
  } else if (source.sources && source.sources.assistance === false) {
    banners.push(`<div class="assistance-source-banner assistance-source-off" role="status">
      <span class="badge badge-warn">Fonte assistenza non attiva</span>
      <span>La fonte Orchestrator è sospesa o esclusa: i dati mostrati potrebbero essere incompleti.</span>
    </div>`)
  }
  if (source.partial) {
    const anomalies = source.anomalies || {}
    const errorCodes = Object.entries(source.sourceErrors || {})
      .map(([name, code]) => `${name}: ${code}`)
      .join(' · ')
    banners.push(`<div class="assistance-source-banner assistance-partial" role="status" data-assistance-partial="true">
      <span class="badge badge-warn">Import parziale</span>
      <span>Anomalie fonte ${fmtNum(anomalies.source)} · eventi rifiutati ${fmtNum(anomalies.rejectedEvents)} · definizioni non valide ${fmtNum(anomalies.invalidDefinitions)} · tempi negativi ${fmtNum(anomalies.negativeTiming)}${errorCodes ? ` · errori fonte: ${esc(errorCodes)}` : ''}. I dati validi restano visibili.</span>
    </div>`)
  }
  return banners.length ? `<div class="assistance-source-banners">${banners.join('')}</div>` : ''
}

function assistanceSummaryHtml(view) {
  const s = view.summary || {}
  const requests = s.requests || {}
  const replies = s.replies || {}
  const deliveries = s.deliveries || {}
  const legacy = s.legacy || {}
  const h1 = s.successAfter?.H1 || {}
  const h2 = s.successAfter?.H2 || {}
  const latency = s.latency?.all || {}
  const excluded = latency.excluded || {}
  const costs = s.costs || {}
  const supervisorSummary = s.supervisors || {}
  const tokens = costs.tokens || {}
  const totalRequests = costs.coverage?.denominator ?? requests.total ?? 0
  return `
    <div class="assistance-kpi-grid" id="assistanceSummary" role="group" aria-label="Indicatori Assistenza">
      <article class="card kpi-card" data-assistance-kpi="requests">
        <div class="kpi-label">Richieste identificate</div>
        <div class="kpi-value">${fmtNum(requests.total)}</div>
        <div class="kpi-sub">H1 ${fmtNum(requests.H1)} · H2 ${fmtNum(requests.H2)} · altri ${fmtNum(requests.other)} · ignoti ${fmtNum(legacy.aggregates)} aggregati (${fmtNum(legacy.helpCount)} segnalazioni storiche)</div>
      </article>
      <article class="card kpi-card" data-assistance-kpi="replies">
        <div class="kpi-label">Risposte registrate</div>
        <div class="kpi-value">${fmtNum(replies.total)}</div>
        <div class="kpi-sub">H1 ${fmtNum(replies.H1)} · H2 ${fmtNum(replies.H2)} · altri ${fmtNum(replies.other)} · una risposta non dimostra la consegna</div>
      </article>
      <article class="card kpi-card" data-assistance-kpi="deliveries">
        <div class="kpi-label">Consegne confermate</div>
        <div class="kpi-value">${fmtNum(deliveries.confirmed)}</div>
        <div class="kpi-sub">ignote ${fmtNum(deliveries.unknown)} · accettate ${fmtNum(deliveries.accepted)} · errori ${fmtNum(deliveries.error)} · non tentate ${fmtNum(deliveries.missing)} · pendenti ${fmtNum(s.pending)}</div>
      </article>
      <article class="card kpi-card" data-assistance-kpi="success-h1">
        <div class="kpi-label">Successo dopo H1</div>
        <div class="kpi-value">${esc(h1.display || 'N/D')}</div>
        <div class="kpi-sub">stesso worker ${fmtNum(h1.sameWorker)} · dopo sostituzione ${fmtNum(h1.afterReplacement)} · dopo subentro ${fmtNum(h1.afterTakeover)} · ${fmtNum(h1.denominator)} run conclusi valutabili</div>
      </article>
      <article class="card kpi-card" data-assistance-kpi="success-h2">
        <div class="kpi-label">Successo dopo H2</div>
        <div class="kpi-value">${esc(h2.display || 'N/D')}</div>
        <div class="kpi-sub">stesso worker ${fmtNum(h2.sameWorker)} · dopo sostituzione ${fmtNum(h2.afterReplacement)} · dopo subentro ${fmtNum(h2.afterTakeover)} · ${fmtNum(h2.denominator)} run conclusi valutabili</div>
      </article>
      <article class="card kpi-card" data-assistance-kpi="latency">
        <div class="kpi-label">Latenza richiesta → risposta</div>
        <div class="kpi-value">${fmtUxDuration(latency.medianMs)}</div>
        <div class="kpi-sub">mediana · p95 ${fmtUxDuration(latency.p95Ms)} · ${fmtNum(latency.count)} coppie valide · esclusi ${fmtNum(excluded.missing)} senza tempo e ${fmtNum(excluded.negative)} negativi</div>
      </article>
      <article class="card kpi-card" data-assistance-kpi="permission">
        <div class="kpi-label">Ostacoli di permesso</div>
        <div class="kpi-value">${fmtNum(s.permissionIncidents)}</div>
        <div class="kpi-sub">richieste con motivo permissions · applicazioni verificate ${fmtNum(s.appliedVerified)} · separati dagli errori tecnici</div>
      </article>
      <article class="card kpi-card" data-assistance-kpi="replacements">
        <div class="kpi-label">Sostituzioni</div>
        <div class="kpi-value">${fmtNum(s.replacements)}</div>
        <div class="kpi-sub">successi dopo sostituzione: H1 ${fmtNum(h1.afterReplacement)} · H2 ${fmtNum(h2.afterReplacement)}</div>
      </article>
      <article class="card kpi-card" data-assistance-kpi="takeovers">
        <div class="kpi-label">Subentri</div>
        <div class="kpi-value">${fmtNum(s.takeovers)}</div>
        <div class="kpi-sub">successi dopo subentro: H1 ${fmtNum(h1.afterTakeover)} · H2 ${fmtNum(h2.afterTakeover)}</div>
      </article>
      <article class="card kpi-card" data-assistance-kpi="costs">
        <div class="kpi-label">Costi del solo scambio</div>
        <div class="kpi-value assistance-kpi-multiline">${esc(formatUxMoneyList(costs.byCurrency))}</div>
        <div class="kpi-sub">${esc(assistanceTokenSummary(costs))} · stato ${esc(costs.status || 'N/D')} · consumi mancanti ${fmtNum(costs.missingCostRequests)}/${fmtNum(totalRequests)} · nessuna conversione valuta</div>
      </article>
      <article class="card kpi-card" data-assistance-kpi="supervisors">
        <div class="kpi-label">Supervisori con risposta</div>
        <div class="kpi-value">${fmtNum(supervisorSummary.distinctReplyRefs)}</div>
        <div class="kpi-sub">passaggi tra supervisori ${fmtNum(supervisorSummary.replyHandoffs)} · cambi rotta ${fmtNum(supervisorSummary.routeChanges)} · segmenti condivisi ${fmtNum(supervisorSummary.sharedSegments)}</div>
      </article>
    </div>
  `
}

function assistanceBreakdownHtml(view) {
  const s = view.summary || {}
  const requests = Array.isArray(view.requests) ? view.requests : []
  const legacy = s.legacy || {}
  const reasonCounts = Object.fromEntries(ASSISTANCE_REASON_ORDER.map(code => [code, 0]))
  for (const request of requests) {
    const code = Object.hasOwn(reasonCounts, request.reason) ? request.reason : 'unknown'
    reasonCounts[code] += 1
  }
  const runVerified = new Set(requests
    .filter(request => request.runOutcome === 'verified')
    .map(request => `${request.projectKey}|${request.runId}`)).size
  const legacyItems = Array.isArray(view.legacyAggregates) ? view.legacyAggregates : []
  return `
    <section class="card assistance-breakdown" aria-labelledby="assistanceBreakdownTitle">
      <div class="section-head">
        <div>
          <p class="assistance-eyebrow">Protocollo operativo</p>
          <h3 id="assistanceBreakdownTitle">Ripartizione, motivi e percorso</h3>
        </div>
        <span class="badge badge-neutral">${esc(assistancePeriodText(view))}</span>
      </div>
      <div class="assistance-breakdown-grid">
        <div class="assistance-breakdown-panel" data-assistance-panel="help">
          <h4>H1 / H2 / altri / ignoti</h4>
          <dl class="assistance-mini-stats">
            <div><dt>H1</dt><dd>${fmtNum(s.requests?.H1)} richieste · ${fmtNum(s.replies?.H1)} risposte</dd></div>
            <div><dt>H2</dt><dd>${fmtNum(s.requests?.H2)} richieste · ${fmtNum(s.replies?.H2)} risposte</dd></div>
            <div><dt>Altri H3+</dt><dd>${fmtNum(s.requests?.other)} richieste · ${fmtNum(s.replies?.other)} risposte</dd></div>
            <div><dt>Ignoti storici</dt><dd>${fmtNum(legacy.aggregates)} aggregati · ${fmtNum(legacy.helpCount)} segnalazioni senza H ricostruibile</dd></div>
          </dl>
          <p class="muted">Gli aggregati ignoti restano separati: non vengono trasformati in H1, risposte o consegne.</p>
          ${legacyItems.length ? `<details class="assistance-legacy-details">
            <summary>Dettaglio aggregati storici (${fmtNum(legacyItems.length)})</summary>
            <ul>
              ${legacyItems.slice(0, 20).map(item => `<li><span class="mono">${esc(item.projectKey)} / ${esc(item.runId)} / ${esc(item.aggregateId)}</span> · valore ${fmtNum(item.count)} · ${item.at ? esc(fmtUxInstant(item.at)) : 'senza istante'}${item.timeBasis ? ` · base ${esc(item.timeBasis)}` : ''}</li>`).join('')}
            </ul>
            ${legacyItems.length > 20 ? `<p class="muted">Mostrati i primi 20 su ${fmtNum(legacyItems.length)}.</p>` : ''}
          </details>` : ''}
        </div>
        <div class="assistance-breakdown-panel" data-assistance-panel="reasons">
          <h4>Motivi delle richieste</h4>
          <ul class="assistance-reason-list">
            ${ASSISTANCE_REASON_ORDER.map(code => `<li data-reason="${esc(code)}">
              <span>${esc(assistanceReasonLabel(code))} <span class="mono assistance-reason-code">${esc(code)}</span></span>
              <strong>${fmtNum(reasonCounts[code])}</strong>
            </li>`).join('')}
          </ul>
          <p class="muted">Permessi è un ostacolo autorizzativo distinto da ambiente, prova insufficiente ed errore tecnico.</p>
        </div>
        <div class="assistance-breakdown-panel" data-assistance-panel="flow">
          <h4>Percorso richiesta → verifica</h4>
          <ol class="assistance-funnel">
            <li><span>1. Richiesta</span><strong>${fmtNum(s.coverage?.requestsTotal)}</strong></li>
            <li><span>2. Risposta</span><strong>${fmtNum(s.coverage?.requestsWithReply)}</strong></li>
            <li><span>3. Consegna confermata</span><strong>${fmtNum(s.coverage?.confirmedDeliveries)}</strong></li>
            <li><span>4. Run verificato</span><strong>${fmtNum(runVerified)}</strong></li>
          </ol>
          <p class="muted">Passaggi richiesta → risposta → consegna → verifica. La sequenza non dimostra causalità tra risposta e successo. Attività aperte: ${fmtNum(s.coverage?.activeRequests)} · chiuse senza risposta: ${fmtNum(s.unansweredClosed)} · orfani: ${fmtNum(s.orphans?.total)}.</p>
        </div>
      </div>
    </section>
  `
}

function assistanceCoverageHtml(view) {
  const source = view.sourceState || {}
  const s = view.summary || {}
  const supervisors = view.supervisors || {}
  const segmentTotals = supervisors.segmentSummary?.totals || {}
  const identity = view.identity || {}
  const observations = identity.observations || {}
  const policy = view.policy || {}
  const replyRefs = Array.isArray(supervisors.replyRefs) ? supervisors.replyRefs : []
  const successH1 = s.successAfter?.H1 || {}
  const successH2 = s.successAfter?.H2 || {}
  const sourceNames = source.sources || {}
  const activeSources = Object.entries(sourceNames)
    .map(([name, active]) => `${name} ${active ? 'sì' : 'no'}`)
    .join(' · ') || 'N/D'
  const policyText = policy.available
    ? `Disponibile · allow ${fmtNum(policy.decisions?.allow)} · deny ${fmtNum(policy.decisions?.deny)} · revoche ${fmtNum(policy.revocations)} · revisione globale ${policy.revisions?.global ?? 'N/D'} · progetto ${policy.revisions?.project ?? 'N/D'}`
    : `Non disponibile${policy.errorCode ? ` (${policy.errorCode})` : ''}`
  const identityText = identity.total
    ? `osservati ${fmtNum(observations.observed)} · divergenti ${fmtNum(observations.divergent)} · ignoti ${fmtNum(observations.unknown)}`
    : 'nessuna osservazione'
  const sourceErrors = Object.entries(source.sourceErrors || {})
    .map(([name, code]) => `${name}: ${code}`)
    .join(' · ')
  return `
    <section class="card assistance-coverage" aria-labelledby="assistanceCoverageTitle">
      <div class="section-head">
        <div>
          <p class="assistance-eyebrow">Copertura e responsabilità</p>
          <h3 id="assistanceCoverageTitle">Stato fonti, supervisori e policy</h3>
        </div>
        <span class="badge ${source.partial ? 'badge-warn' : source.telemetryEnabled === false ? 'badge-neutral' : 'badge-ok'}">${source.partial ? 'Dati parziali' : source.telemetryEnabled === false ? 'Raccolta disattivata' : 'Dati disponibili'}</span>
      </div>
      <div class="assistance-coverage-grid">
        <div class="assistance-coverage-panel">
          <h4>Copertura</h4>
          <dl class="assistance-meta-list">
            <div><dt>Ultimo aggiornamento</dt><dd>${source.lastSyncAt ? esc(fmtUxInstant(source.lastSyncAt)) : 'N/D'}</dd></div>
            <div><dt>Fonti</dt><dd>${esc(activeSources)}</dd></div>
            <div><dt>Richieste con risposta</dt><dd>${fmtNum(s.coverage?.requestsWithReply)}/${fmtNum(s.coverage?.requestsTotal)}</dd></div>
            <div><dt>Successo H1</dt><dd>${esc(successH1.display || 'N/D')} · esclusi: ${fmtNum(successH1.exclusions?.withoutReply)} senza risposta, ${fmtNum(successH1.exclusions?.notConcluded)} non conclusi, ${fmtNum(successH1.exclusions?.deliveryNotConfirmed)} senza consegna confermata</dd></div>
            <div><dt>Successo H2</dt><dd>${esc(successH2.display || 'N/D')} · esclusi: ${fmtNum(successH2.exclusions?.withoutReply)} senza risposta, ${fmtNum(successH2.exclusions?.notConcluded)} non conclusi, ${fmtNum(successH2.exclusions?.deliveryNotConfirmed)} senza consegna confermata</dd></div>
            <div><dt>Costi con copertura</dt><dd>${fmtNum(s.costs?.knownCostRequests)}/${fmtNum(s.coverage?.requestsTotal)} · ${esc(s.costs?.status || 'N/D')}</dd></div>
            <div><dt>Attività ancora aperte</dt><dd>${fmtNum(s.coverage?.activeRequests)} · chiuse senza risposta ${fmtNum(s.unansweredClosed)}</dd></div>
            <div><dt>Anomalie e orfani</dt><dd>${fmtNum(source.anomalies?.rejectedEvents)} rifiutati · ${fmtNum(source.anomalies?.invalidDefinitions)} definizioni non valide · ${fmtNum(s.orphans?.total)} orfani${sourceErrors ? ` · ${esc(sourceErrors)}` : ''}</dd></div>
            <div><dt>Policy</dt><dd>${esc(policyText)}</dd></div>
            <div><dt>Identità supervisore</dt><dd>${esc(identityText)}${identity.warningText ? ` · ${esc(identity.warningText)}` : ''}</dd></div>
          </dl>
        </div>
        <div class="assistance-coverage-panel">
          <h4>Supervisori con risposta</h4>
          ${replyRefs.length ? `<div class="assistance-supervisor-list">
            ${replyRefs.slice(0, 20).map(item => `<article class="assistance-supervisor-card">
              <strong class="mono">${esc(item.supervisorRef)}</strong>
              <span>${fmtNum(item.replies)} risposte · ${fmtNum(item.confirmedDeliveries)} consegne confermate</span>
              <span>${fmtNum(item.replacements)} sostituzioni · ${fmtNum(item.takeovers)} subentri</span>
            </article>`).join('')}
          </div>
          ${replyRefs.length > 20 ? `<p class="muted">Mostrati i primi 20 supervisori su ${fmtNum(replyRefs.length)}.</p>` : ''}`
            : '<p class="muted">Nessun supervisore con risposta nel perimetro.</p>'}
          <p class="muted">Passaggi tra supervisori: ${fmtNum(supervisors.replyHandoffs)} · cambi di rotta: ${fmtNum(supervisors.routeChanges)} · segmenti condivisi: ${fmtNum(supervisors.sharedSegments)}.</p>
        </div>
        <div class="assistance-coverage-panel">
          <h4>Segmenti di supervisione</h4>
          <dl class="assistance-meta-list">
            <div><dt>Segmenti</dt><dd>${fmtNum(segmentTotals.segments)}</dd></div>
            <div><dt>Token</dt><dd>${segmentTotals.tokens === null || segmentTotals.tokens === undefined ? 'N/D' : `${fmtNum(segmentTotals.tokens)} token`} · mancanti ${fmtNum(segmentTotals.tokensMissing)}</dd></div>
            <div><dt>Costi dei segmenti</dt><dd>${esc(formatUxMoneyList(segmentTotals.costs))}</dd></div>
            <div><dt>Attribuiti alle richieste</dt><dd>${fmtNum(supervisors.attributedToRequests)} · nessuna ripartizione dei segmenti condivisi</dd></div>
          </dl>
          <p class="muted">I costi dei segmenti restano nella sezione supervisione e non vengono attribuiti alle singole richieste senza evidenza.</p>
        </div>
      </div>
    </section>
  `
}

function assistancePathHtml(request) {
  const status = assistanceStatusBadge(request)
  const steps = [
    { label: 'Richiesta', value: request.requestAt ? 'registrata' : 'N/D', tone: 'badge-neutral' },
    {
      label: 'Risposta',
      value: request.replied ? 'registrata' : request.pending ? 'pendente' : 'non registrata',
      tone: request.replied ? 'badge-ok' : 'badge-neutral',
    },
    {
      label: 'Consegna',
      value: assistanceDeliveryLabel(request.deliveryState),
      tone: assistanceDeliveryTone(request.deliveryState),
    },
    {
      label: 'Verifica',
      value: request.runOutcome ? assistanceOutcomeLabel(request.runOutcome) : 'non concluso',
      tone: assistanceOutcomeTone(request.runOutcome),
    },
  ]
  return `<ol class="assistance-path" aria-label="Percorso ${esc(request.helpId)}: richiesta, risposta, consegna, verifica">
    ${steps.map(step => `<li data-assistance-stage="${esc(step.label.toLowerCase())}">
      <span class="assistance-stage-name">${esc(step.label)}</span>
      <span class="badge ${step.tone}">${esc(step.value)}</span>
    </li>`).join('')}
  </ol>
  <p class="assistance-request-status"><span class="badge ${status.tone}">${esc(status.label)}</span></p>`
}

function assistanceRequestCardHtml(request, index) {
  const model = request.modelId || request.model || 'N/D'
  const setup = request.setupVersion || 'N/D'
  const costs = formatUxMoneyList(request.costs)
  const tokens = request.tokens === null || request.tokens === undefined
    ? 'token N/D'
    : `${fmtNum(request.tokens)} token`
  return `
    <article class="assistance-request-card" data-assistance-request="${index}" data-help-id="${esc(request.helpId)}">
      <div class="assistance-request-head">
        <div>
          <span class="badge badge-info">${esc(request.helpId)}</span>
          <strong class="mono">${esc(request.runId)}</strong>
        </div>
        <span class="muted mono">${esc(request.projectKey)}</span>
      </div>
      <p class="assistance-request-reason"><strong>${esc(assistanceReasonLabel(request.reason))}</strong> <span class="mono">${esc(request.reason)}</span> · ${esc(request.role || 'ruolo N/D')} · <span class="mono">${esc(model)}</span>${request.effort ? ` · ${esc(request.effort)}` : ''}</p>
      <p class="muted">Setup ${esc(setup)} · richiesta ${esc(fmtUxInstant(request.requestAt))} · latenza ${esc(fmtUxDuration(request.latencyMs))}${request.latencyExcluded ? ` (esclusa: ${esc(request.latencyExcluded)})` : ''}</p>
      ${assistancePathHtml(request)}
      <dl class="assistance-request-meta">
        <div><dt>Supervisore</dt><dd>${esc(request.supervisorRef || 'N/D')}</dd></div>
        <div><dt>Azione risposta</dt><dd>${esc(ASSISTANCE_ACTION_LABELS[request.replyAction] || request.replyAction || 'N/D')}</dd></div>
        <div><dt>Consumo</dt><dd>${esc(tokens)} · ${esc(costs)}</dd></div>
        <div><dt>Applicazione</dt><dd>${esc(ASSISTANCE_APPLICATION_LABELS[request.applicationState] || request.applicationState || 'N/D')}</dd></div>
      </dl>
      <div class="assistance-request-actions">
        <button class="btn btn-small" type="button"
          data-assistance-detail="${esc(request.projectKey)}|${esc(request.runId)}|${esc(request.helpId)}"
          aria-label="Apri dettaglio tecnico di ${esc(request.helpId)} per il run ${esc(request.runId)}">Dettaglio tecnico</button>
      </div>
    </article>
  `
}

function assistanceRequestsHtml(view) {
  const requests = Array.isArray(view.requests) ? view.requests : []
  if (!requests.length) {
    return (view.summary?.legacy?.aggregates || 0) > 0
      ? `<section class="card assistance-requests-empty"><p class="muted">Nessuna richiesta individuale nel perimetro: restano soltanto aggregati storici senza H ricostruibile.</p></section>`
      : ''
  }
  const totalPages = Math.max(1, Math.ceil(requests.length / state.assistance.pageSize))
  const page = Math.max(1, Math.min(totalPages, state.assistance.page || 1))
  state.assistance.page = page
  const start = (page - 1) * state.assistance.pageSize
  const visible = requests.slice(start, start + state.assistance.pageSize)
  return `
    <section class="card assistance-requests" aria-labelledby="assistanceRequestsTitle">
      <div class="section-head">
        <div>
          <p class="assistance-eyebrow">Dettaglio sanificato</p>
          <h3 id="assistanceRequestsTitle">Richieste nel perimetro</h3>
        </div>
        <span class="muted">${fmtNum(requests.length)} richieste · pagina ${fmtNum(page)} di ${fmtNum(totalPages)}</span>
      </div>
      <p class="muted">Sono esposti solo identificativi pseudonimi e metadati chiusi del protocollo. Nessun prompt, log, testo libero o percorso personale viene mostrato.</p>
      <div class="assistance-request-list">
        ${visible.map((request, offset) => assistanceRequestCardHtml(request, start + offset)).join('')}
      </div>
      <nav class="assistance-pagination" aria-label="Paginazione richieste Assistenza">
        <button class="btn btn-small" id="assistancePrev" type="button"${page <= 1 ? ' disabled' : ''}>Precedente</button>
        <span id="assistancePageInfo" class="muted">Pagina ${fmtNum(page)} di ${fmtNum(totalPages)} · ${fmtNum(state.assistance.pageSize)} richieste per pagina</span>
        <button class="btn btn-small" id="assistanceNext" type="button"${page >= totalPages ? ' disabled' : ''}>Successiva</button>
      </nav>
    </section>
  `
}

function assistanceEmptyHtml(view) {
  const source = view?.sourceState || {}
  const disabled = source.telemetryEnabled === false || source.sources?.assistance === false
  const filtered = assistanceHasActiveFilters()
    || (view?.availableFilters
      && Object.values(view.availableFilters).some(list => Array.isArray(list) && list.length > 0))
  if (disabled && !view?.demo && !state.demo) {
    return `
      <div class="assistance-empty" id="assistanceEmptyState" role="status">
        <h3>Raccolta assistenza non attiva</h3>
        <p class="muted">La telemetria è disattivata oppure la fonte Orchestrator è sospesa. I valori assenti restano N/D e non vengono trasformati in zero.</p>
        <div class="row-actions">
          <button class="btn btn-primary" type="button" data-open-view="settings">Apri Impostazioni</button>
          <button class="btn" id="assistanceRetry" type="button">Riprova</button>
        </div>
      </div>
    `
  }
  if (filtered) {
    return `
      <div class="assistance-empty" id="assistanceEmptyState" role="status">
        <h3>Nessuna richiesta corrisponde ai filtri selezionati</h3>
        <p class="muted">Il periodo o i filtri non contengono richieste di assistenza. Non viene mostrato uno zero al posto di un dato non disponibile.</p>
        <div class="row-actions">
          <button class="btn btn-primary" data-assistance-reset="true" type="button">Azzera filtri</button>
          <button class="btn" id="assistanceRetry" type="button">Riprova</button>
        </div>
      </div>
    `
  }
  return `
    <div class="assistance-empty" id="assistanceEmptyState" role="status">
      <h3>Nessun evento di assistenza disponibile</h3>
      <p class="muted">La sezione usa gli eventi del protocollo H1/H2 già sincronizzati nel profilo locale. La fonte può essere vuota oppure non ancora importata.</p>
      <div class="row-actions">
        <button class="btn btn-primary" id="assistanceRetry" type="button">Riprova</button>
        ${!state.demo ? '<button class="btn" id="assistanceOpenDemo" type="button">Apri Demo sintetica</button>' : ''}
      </div>
    </div>
  `
}

function assistanceErrorHtml(error) {
  return `
    <div class="assistance-empty assistance-error" id="assistanceErrorState" role="alert">
      <h3>Impossibile caricare i dati di assistenza</h3>
      <p class="muted">${esc(error?.message || 'Errore sconosciuto')}</p>
      <p class="muted">I dati precedenti non vengono sostituiti da valori inventati. Controlla i filtri o riprova la lettura locale.</p>
      <div class="row-actions">
        <button class="btn btn-primary" id="assistanceRetry" type="button">Riprova</button>
        <button class="btn" data-assistance-reset="true" type="button">Azzera filtri</button>
      </div>
    </div>
  `
}

function assistanceSectionHtml() {
  const view = state.assistance.view
  const loading = state.assistance.loading
  const error = state.assistance.error
  const hasView = Boolean(view)
  const hasRequests = (view?.summary?.requests?.total || 0) + (view?.summary?.legacy?.aggregates || 0) > 0
  const dataState = error ? 'error'
    : !hasView && loading ? 'loading'
      : !hasView ? 'empty'
        : loading ? 'refreshing'
          : hasRequests ? 'ready' : 'empty'
  const exportsDisabled = !hasView ? ' disabled' : ''
  let body = ''
  if (error) {
    body = assistanceErrorHtml(error)
  } else if (!hasView) {
    body = loading
      ? `<div class="assistance-loading" role="status" aria-live="polite">
          <span class="smart-spinner" aria-hidden="true"></span>
          <div><strong>Caricamento Assistenza…</strong><p class="muted">Lettura della vista canonica UX-10, dei filtri e della copertura fonti.</p></div>
        </div>`
      : assistanceEmptyHtml(view)
  } else if (!hasRequests) {
    body = assistanceEmptyHtml(view)
  } else {
    body = `
      ${assistanceSummaryHtml(view)}
      ${assistanceBreakdownHtml(view)}
      ${assistanceCoverageHtml(view)}
      ${assistanceRequestsHtml(view)}
    `
  }
  return `
    <section class="card assistance-section" id="assistanceSection" aria-labelledby="assistanceHeading" data-ux-state="${esc(dataState)}"${loading ? ' aria-busy="true"' : ' aria-busy="false"'}>
      <div class="section-head">
        <div>
          <p class="assistance-eyebrow">Protocollo H1/H2 · vista canonica UX-10</p>
          <h2 id="assistanceHeading" tabindex="-1">Assistenza</h2>
        </div>
        <div class="assistance-export-actions" role="group" aria-label="Esportazioni e collegamenti Assistenza">
          <button class="btn btn-small" type="button" data-assistance-export="requests.csv"${exportsDisabled}>CSV richieste</button>
          <button class="btn btn-small" type="button" data-assistance-export="summary.csv"${exportsDisabled}>CSV indicatori</button>
          <button class="btn btn-small" type="button" data-assistance-export="json"${exportsDisabled}>JSON</button>
          <button class="btn btn-small" type="button" data-assistance-export="portable.json"${exportsDisabled}>JSON portabile</button>
          <button class="btn btn-small" type="button" data-open-smart-view="true">Apri Smart Delegation (opzionale)</button>
        </div>
      </div>
      <p class="muted assistance-intro">Percorso richiesta → risposta → consegna → verifica, suddiviso per H1/H2/altri/ignoti, motivi, costi e supervisori. Smart Delegation resta un collegamento facoltativo. Periodo: ${esc(assistancePeriodText(view))}.</p>
      ${assistanceSourceBannersHtml(view)}
      ${assistanceFiltersHtml(view)}
      ${loading && hasView ? '<p class="assistance-refreshing" role="status" aria-live="polite"><span class="smart-spinner" aria-hidden="true"></span> Aggiornamento dei dati di assistenza…</p>' : ''}
      ${body}
      <p class="sr-only" id="assistanceAnnouncement" role="status" aria-live="polite"></p>
    </section>
  `
}

function renderAssistanceRegion({ focusId = null } = {}) {
  const host = el('assistanceHost')
  if (!host) return
  host.innerHTML = assistanceSectionHtml()
  bindAssistanceEvents()
  if (focusId) {
    const target = el(focusId)
    if (target && !target.disabled && typeof target.focus === 'function') target.focus()
    else el('assistanceHeading')?.focus()
  }
}

function readAssistanceFilters() {
  const read = id => (el(id)?.value || '').trim()
  state.assistance.filters = {
    from: read('assistanceFrom'),
    to: read('assistanceTo'),
    projectKey: read('assistanceProject'),
    model: read('assistanceModel'),
    role: read('assistanceRole'),
    setup: read('assistanceSetup'),
    help: read('assistanceHelp'),
    reason: read('assistanceReason'),
    supervisorRef: read('assistanceSupervisor'),
  }
  state.assistance.page = 1
}

function resetAssistanceFilters() {
  state.assistance.filters = {
    from: '',
    to: '',
    projectKey: '',
    model: '',
    role: '',
    setup: '',
    help: '',
    reason: '',
    supervisorRef: '',
  }
  state.assistance.page = 1
}

function closeAssistanceDetail() {
  const dialog = el('assistanceDetailDialog')
  if (dialog?.open) dialog.close()
}

async function loadAssistanceView({ resetView = false, focusId = null } = {}) {
  const seq = ++state.assistance.loadSeq
  state.assistance.loading = true
  state.assistance.error = null
  if (resetView) state.assistance.view = null
  if (state.view === 'orchestration' && el('assistanceHost')) {
    renderAssistanceRegion()
  }
  try {
    const view = await apiGet(assistanceApiUrl())
    if (seq !== state.assistance.loadSeq || state.view !== 'orchestration') return
    state.assistance.view = view
    state.assistance.availableFilters = view.availableFilters || state.assistance.availableFilters || {}
    if (view.demo) state.assistance.demoAnchor = view.generatedAt || state.assistance.demoAnchor
    const totalRequests = Array.isArray(view.requests) ? view.requests.length : 0
    const totalPages = Math.max(1, Math.ceil(totalRequests / state.assistance.pageSize))
    if (state.assistance.page > totalPages) state.assistance.page = totalPages
  } catch (error) {
    if (seq !== state.assistance.loadSeq || state.view !== 'orchestration') return
    state.assistance.view = null
    state.assistance.error = error
  } finally {
    if (seq === state.assistance.loadSeq && state.view === 'orchestration') {
      state.assistance.loading = false
      renderAssistanceRegion({ focusId })
      const announcement = el('assistanceAnnouncement')
      if (announcement) {
        const view = state.assistance.view
        announcement.textContent = state.assistance.error
          ? `Errore nel caricamento Assistenza: ${state.assistance.error.message}`
          : view
            ? `Assistenza aggiornata: ${fmtNum(view.summary?.requests?.total)} richieste identificate.`
            : 'Assistenza non disponibile.'
      }
    }
  }
}

function assistanceDetailTimelineHtml(request) {
  const delivery = request.delivery
  const deliveryText = delivery
    ? `${assistanceDeliveryLabel(delivery.state)} · ${ASSISTANCE_CHANNEL_LABELS[delivery.channel] || delivery.channel || 'canale N/D'} · tentativo ${fmtNum(delivery.attempt)} · ${fmtUxInstant(delivery.at)}${delivery.resultAt ? ` · esito ${fmtUxInstant(delivery.resultAt)}` : ''}${delivery.reconciled ? ' · riconciliata' : ''}`
    : 'Nessun tentativo di consegna registrato.'
  const checks = request.checks || {}
  const yesNo = value => value ? 'Sì' : 'No'
  return `
    <ol class="assistance-timeline">
      <li data-assistance-detail-stage="richiesta">
        <div class="assistance-timeline-head"><span class="badge badge-info">1 · Richiesta</span><strong>${esc(fmtUxInstant(request.requestAt))}</strong></div>
        <p>${esc(request.helpId)} · richiedente <span class="mono">${esc(request.requesterRef || 'N/D')}</span> · destinatario <span class="mono">${esc(request.recipientRef || 'N/D')}</span> · provenienza ${esc(request.provenance || 'N/D')}</p>
        <p class="muted">Bloccante: ${request.blocking === null || request.blocking === undefined ? 'N/D' : yesNo(request.blocking)} · motivo ${esc(assistanceReasonLabel(request.reason))}.</p>
      </li>
      <li data-assistance-detail-stage="risposta">
        <div class="assistance-timeline-head"><span class="badge ${request.replied ? 'badge-ok' : 'badge-neutral'}">2 · Risposta</span><strong>${request.replied ? esc(fmtUxInstant(request.replyAt)) : 'Non registrata'}</strong></div>
        ${request.replied ? `<p>Supervisore <span class="mono">${esc(request.supervisorRef || 'N/D')}</span> · azione ${esc(ASSISTANCE_ACTION_LABELS[request.replyAction] || request.replyAction || 'N/D')}${request.replyReason ? ` · motivo ${esc(assistanceReasonLabel(request.replyReason))}` : ''} · latenza ${esc(fmtUxDuration(request.latencyMs))}${request.latencyExcluded ? ` (esclusa: ${esc(request.latencyExcluded)})` : ''}.</p>` : '<p class="muted">Nessuna risposta registrata. Una richiesta può essere pendente oppure chiusa senza risposta.</p>'}
      </li>
      <li data-assistance-detail-stage="consegna">
        <div class="assistance-timeline-head"><span class="badge ${assistanceDeliveryTone(request.deliveryState)}">3 · Consegna</span><strong>${esc(assistanceDeliveryLabel(request.deliveryState))}</strong></div>
        <p>${esc(deliveryText)}</p>
        <p class="muted">Tentativi registrati: ${fmtNum(request.deliveryAttempts)}.</p>
      </li>
      <li data-assistance-detail-stage="verifica">
        <div class="assistance-timeline-head"><span class="badge ${assistanceOutcomeTone(request.runOutcome)}">4 · Verifica</span><strong>${esc(request.runOutcome ? assistanceOutcomeLabel(request.runOutcome) : 'Run non concluso')}</strong></div>
        <p>Applicazione: ${esc(ASSISTANCE_APPLICATION_LABELS[request.applicationState] || request.applicationState || 'N/D')} · esito run ${esc(fmtUxInstant(request.runOutcomeAt))}${request.runOutcomeSource ? ` · fonte ${esc(request.runOutcomeSource)}` : ''}.</p>
        <p class="muted">Controlli: risposta ${yesNo(checks.replied)} · consegna confermata ${yesNo(checks.deliveryConfirmed)} · applicazione verificata ${yesNo(checks.appliedVerified)} · run verificato ${yesNo(checks.runVerified)} · nessun H successivo ${yesNo(checks.noLaterHelp)} · nessuna sostituzione successiva ${yesNo(checks.noLaterReplacement)} · nessun subentro successivo ${yesNo(checks.noLaterTakeover)}.</p>
      </li>
    </ol>
  `
}

function openAssistanceDetail(encoded, trigger) {
  const dialog = el('assistanceDetailDialog')
  const body = el('assistanceDetailBody')
  if (!dialog || !body || !encoded) return
  const separators = encoded.indexOf('|')
  const second = encoded.indexOf('|', separators + 1)
  if (separators < 0 || second < 0) return
  const projectKey = encoded.slice(0, separators)
  const runId = encoded.slice(separators + 1, second)
  const helpId = encoded.slice(second + 1)
  const request = (state.assistance.view?.requests || []).find(item =>
    item.projectKey === projectKey && item.runId === runId && item.helpId === helpId)
  if (!request) return
  state.assistance.detailTrigger = trigger || document.activeElement
  const title = el('assistanceDetailTitle')
  if (title) title.textContent = `Dettaglio assistenza · ${request.helpId} · ${request.runId}`
  const status = assistanceStatusBadge(request)
  const links = request.linked || {}
  body.innerHTML = `
    <div class="assistance-detail-badges">
      <span class="badge badge-info">${esc(request.helpId)}</span>
      <span class="badge badge-neutral">${esc(assistanceReasonLabel(request.reason))}</span>
      <span class="badge ${assistanceDeliveryTone(request.deliveryState)}">Consegna: ${esc(assistanceDeliveryLabel(request.deliveryState))}</span>
      <span class="badge ${status.tone}">${esc(status.label)}</span>
      ${request.replacement ? '<span class="badge badge-warn">Sostituzione</span>' : ''}
      ${request.takeover ? '<span class="badge badge-warn">Subentro</span>' : ''}
    </div>
    <div class="assistance-detail-outcome" role="status">
      <strong>${esc(status.label)}</strong>
      <p>${request.success
        ? 'Successo stesso worker: risposta registrata, consegna confermata, run verificato e nessuna richiesta o sostituzione successiva.'
        : request.substitutionSuccess
          ? `Successo registrato ${request.substitutionClass === 'after_takeover' ? 'dopo subentro' : 'dopo sostituzione'}, con consegna confermata e nessun H successivo.`
          : request.pending
            ? 'Richiesta ancora pendente nel perimetro osservato: il successo resta non valutabile.'
            : 'Successo non attribuito: controllare consegna, esito run e richieste o sostituzioni successive.'}</p>
      <p class="muted">La sequenza richiesta → risposta → consegna → verifica non dimostra causalità tra risposta e successo.</p>
    </div>
    <section class="card review-detail-section">
      <h3>Dati tecnici sanificati</h3>
      <dl class="smart-detail-grid">
        <div><dt>Progetto pseudonimo</dt><dd class="mono">${esc(request.projectKey)}</dd></div>
        <div><dt>Run</dt><dd class="mono">${esc(request.runId)}</dd></div>
        <div><dt>Richiesta</dt><dd>${esc(request.helpId)} · ${esc(fmtUxInstant(request.requestAt))}</dd></div>
        <div><dt>Ruolo e modello</dt><dd>${esc(request.role || 'N/D')} · <span class="mono">${esc(request.modelId || request.model || 'N/D')}</span> · ${esc(request.provider || 'provider N/D')} · effort ${esc(request.effort || 'N/D')}</dd></div>
        <div><dt>Setup</dt><dd class="mono">${esc(request.setupVersion || 'N/D')}</dd></div>
        <div><dt>Richiedente / destinatario</dt><dd class="mono">${esc(request.requesterRef || 'N/D')} → ${esc(request.recipientRef || 'N/D')}</dd></div>
        <div><dt>Supervisore</dt><dd class="mono">${esc(request.supervisorRef || 'N/D')}</dd></div>
        <div><dt>Token</dt><dd>${request.tokens === null || request.tokens === undefined ? 'N/D' : `${fmtNum(request.tokens)} token`}</dd></div>
        <div><dt>Costi per valuta</dt><dd>${esc(formatUxMoneyList(request.costs))}</dd></div>
        <div><dt>Collegamenti</dt><dd>campagna ${esc(links.campaignId || request.linked?.campaignId || 'N/D')} · review ${esc(request.reviewId || links.reviewId || 'N/D')} · segmento ${esc(links.segmentId || 'N/D')} · worker ${esc(links.workerRef || request.requesterRef || 'N/D')} · Smart ${esc(request.smartDecisionId || 'N/D')}</dd></div>
      </dl>
    </section>
    <section class="card review-detail-section">
      <h3>Percorso richiesta → risposta → consegna → verifica</h3>
      ${assistanceDetailTimelineHtml(request)}
    </section>
    <p class="muted review-detail-foot">Dettaglio tecnico sanificato: solo campi chiusi e identificativi pseudonimi. Nessun testo libero, prompt, credenziale o percorso personale è incluso nella vista.</p>
  `
  if (!dialog.open) {
    if (typeof dialog.showModal === 'function') dialog.showModal()
    else dialog.setAttribute('open', '')
  }
  el('btnCloseAssistanceDetail')?.focus()
}

function bindAssistanceEvents() {
  const form = el('assistanceFilterForm')
  if (form) {
    form.addEventListener('submit', event => {
      event.preventDefault()
      readAssistanceFilters()
      closeAssistanceDetail()
      loadAssistanceView({ resetView: true, focusId: 'assistanceHeading' })
    })
  }
  const resetButtons = new Set([
    el('assistanceReset'),
    ...(el('assistanceHost')?.querySelectorAll('[data-assistance-reset]') || []),
  ].filter(Boolean))
  for (const button of resetButtons) {
    button.addEventListener('click', () => {
      resetAssistanceFilters()
      closeAssistanceDetail()
      loadAssistanceView({ resetView: true, focusId: 'assistanceHeading' })
    })
  }
  el('assistanceRetry')?.addEventListener('click', () => {
    loadAssistanceView({ resetView: true, focusId: 'assistanceHeading' })
  })
  el('assistanceOpenDemo')?.addEventListener('click', () => {
    state.demo = true
    const toggle = el('demoModeToggle')
    if (toggle) toggle.checked = true
    resetAssistanceFilters()
    state.assistance.view = null
    state.assistance.availableFilters = null
    loadCurrentView()
  })
  for (const button of document.querySelectorAll('[data-assistance-export]')) {
    if (!el('assistanceHost')?.contains(button)) continue
    button.addEventListener('click', () => {
      window.location.href = assistanceExportUrl(button.getAttribute('data-assistance-export'))
    })
  }
  for (const button of el('assistanceHost')?.querySelectorAll('[data-assistance-detail]') || []) {
    button.addEventListener('click', () => openAssistanceDetail(
      button.getAttribute('data-assistance-detail'),
      button,
    ))
  }
  el('assistancePrev')?.addEventListener('click', () => {
    state.assistance.page = Math.max(1, state.assistance.page - 1)
    renderAssistanceRegion({ focusId: 'assistancePrev' })
  })
  el('assistanceNext')?.addEventListener('click', () => {
    state.assistance.page += 1
    renderAssistanceRegion({ focusId: 'assistanceNext' })
  })
}

function renderOrchestration(data, smart = null) {
  const sv = data.supervisorVsWorker || {}
  el('content').innerHTML = `
    <div class="kpi-grid">
      <div class="card kpi-card"><div class="kpi-label">Successo al 1° tentativo</div><div class="kpi-value">${fmtPct(data.firstAttemptSuccessPct)}</div><div class="kpi-sub">${fmtNum(data.evaluatedUnits)} unità valutabili</div></div>
      <div class="card kpi-card"><div class="kpi-label">Richieste H1 / H2</div><div class="kpi-value">${fmtNum(data.helpH1)} / ${fmtNum(data.helpH2)}</div><div class="kpi-sub">Assistenza in corso</div></div>
      <div class="card kpi-card"><div class="kpi-label">Escalation / Subentri</div><div class="kpi-value">${fmtNum(data.escalations)} / ${fmtNum(data.takeovers)}</div><div class="kpi-sub">Unavailable: ${fmtNum(data.unavailableEvents)}</div></div>
      <div class="card kpi-card"><div class="kpi-label">Retry HTTP separati</div><div class="kpi-value">${fmtNum(data.retryHttpCount)}</div><div class="kpi-sub">Non contati come deleghe</div></div>
      <div class="card kpi-card"><div class="kpi-label">Token supervisore</div><div class="kpi-value">${fmtPct(sv.supervisorPct)}</div><div class="kpi-sub">${fmtCompact(sv.supervisorTokens)} token</div></div>
      <div class="card kpi-card"><div class="kpi-label">Token worker</div><div class="kpi-value">${fmtPct(sv.workerPct)}</div><div class="kpi-sub">${fmtCompact(sv.workerTokens)} token</div></div>
    </div>
    <section class="card">
      <h2>Overhead e note</h2>
      <p>Attività elementari (L0–L1) con più tentativi o richieste di aiuto: <strong>${fmtNum(data.trivialHighOverhead)}</strong>.</p>
      <p class="muted">${esc(sv.note || 'Ripartizione calcolata sulle sole associazioni esplicite di thread.')}</p>
    </section>
    <div id="assistanceHost"><section class="card assistance-section" aria-busy="true"><div class="assistance-loading" role="status"><span class="smart-spinner" aria-hidden="true"></span><div><strong>Caricamento Assistenza…</strong><p class="muted">Lettura della vista canonica e dei filtri.</p></div></div></section></div>
    ${smartEmbeddedHtml(smart, 'orchestration')}
  `
  loadAssistanceView()
}

function smartActionCounts(rows) {
  const counts = { direct: 0, delegate: 0, split: 0, blocked: 0 }
  for (const row of rows || []) {
    if (Object.hasOwn(counts, row.action)) counts[row.action]++
  }
  return counts
}

function smartVerificationCounts(rows) {
  const counts = { verified: 0, failed: 0, not_verified: 0 }
  for (const row of rows || []) {
    if (Object.hasOwn(counts, row.verification)) counts[row.verification]++
  }
  return counts
}

function smartRowReductionPct(row) {
  if (!row?.comparable || !Number.isFinite(Number(row.referenceOpenAiTokens))
      || Number(row.referenceOpenAiTokens) === 0 || !Number.isFinite(Number(row.deltaTokens))) return null
  return 100 * Number(row.deltaTokens) / Number(row.referenceOpenAiTokens)
}

function smartProjectLabel(projectRef) {
  if (!projectRef) return 'Progetto non attribuito'
  const raw = Array.isArray(state.smart.catalog.projects) ? state.smart.catalog.projects : []
  const match = raw.find(item => (
    item?.id === projectRef || item?.pseudonym === projectRef || item?.projectRef === projectRef
  ))
  if (!match) return projectRef
  const label = match.displayName || match.label || match.name || match.pseudonym || match.id
  return label && label !== projectRef ? `${label} (${projectRef})` : projectRef
}

function smartProjectIdentity(row) {
  return row?.projectKey ?? row?.projectRef ?? ''
}

function smartRowIdentity(row) {
  return JSON.stringify([smartProjectIdentity(row), row?.decisionId ?? ''])
}

function smartRequestIdentity(row) {
  return JSON.stringify([smartProjectIdentity(row), row?.requestGroupId ?? ''])
}

function smartRowProjectLabel(row) {
  if (row?.projectRef) return smartProjectLabel(row.projectRef)
  if (row?.projectKey) return row.projectKey
  return 'Progetto non attribuito'
}

function smartRowsForConversation(rows) {
  const selected = state.smart.filters.conversation
  if (!selected) return rows || []
  if (selected === '__unattributed__') return (rows || []).filter(row => row.conversationRef === null)
  return (rows || []).filter(row => row.conversationRef === selected)
}

function smartActiveFilters() {
  return Object.values(state.smart.filters).some(value => Boolean(value))
}

function smartFiltersHtml(projection) {
  const f = state.smart.filters
  const projects = smartProjectOptions()
  if (state.demo) {
    for (const row of projection?.rows || []) {
      if (row.projectRef && !projects.some(item => item.id === row.projectRef)) {
        projects.push({ id: row.projectRef, label: `Progetto demo (${row.projectRef})` })
      }
    }
  }
  if (f.project && !projects.some(item => item.id === f.project)) {
    projects.push({ id: f.project, label: f.project })
  }
  const conversations = new Set()
  let hasUnattributed = false
  for (const row of projection?.rows || []) {
    if (row.conversationRef) conversations.add(row.conversationRef)
    else hasUnattributed = true
  }
  if (f.conversation && f.conversation !== '__unattributed__') conversations.add(f.conversation)
  if (f.conversation === '__unattributed__') hasUnattributed = true
  const setups = new Set(state.smart.catalog.setups || [])
  if (f.setup) setups.add(f.setup)
  const categories = new Set(state.smart.catalog.categories || [])
  categories.add('unit-test')
  categories.add('integration-test')
  if (f.category) categories.add(f.category)
  return `
    <form id="smartFilterForm" class="smart-filter-form" aria-label="Filtri Smart Delegation">
      <div class="smart-filter-grid">
        <label for="smartProject">Progetto
          <select id="smartProject" name="project">
            <option value="">Tutti i progetti</option>
            ${projects.map(item => `<option value="${esc(item.id)}"${f.project === item.id ? ' selected' : ''}>${esc(item.label)}</option>`).join('')}
          </select>
        </label>
        <label for="smartConversation">Chat attribuita · approfondimento
          <select id="smartConversation" name="conversation">
            <option value="">Tutte le chat attribuite</option>
            ${[...conversations].sort().map(ref => `<option value="${esc(ref)}"${f.conversation === ref ? ' selected' : ''}>Chat ${esc(ref)}</option>`).join('')}
            ${hasUnattributed ? `<option value="__unattributed__"${f.conversation === '__unattributed__' ? ' selected' : ''}>Non attribuita a una chat</option>` : ''}
          </select>
        </label>
        <label for="smartSetup">Setup
          <select id="smartSetup" name="setup">
            <option value="">Tutti i setup</option>
            ${[...setups].sort().map(setup => `<option value="${esc(setup)}"${f.setup === setup ? ' selected' : ''}>${esc(setup)}</option>`).join('')}
          </select>
        </label>
        <label for="smartCategory">Categoria
          <select id="smartCategory" name="category">
            <option value="">Tutte le categorie</option>
            ${[...categories].sort().map(category => `<option value="${esc(category)}"${f.category === category ? ' selected' : ''}>${esc(smartCategoryLabel(category))}</option>`).join('')}
          </select>
        </label>
      </div>
      <div class="smart-filter-actions">
        <button id="smartApply" class="btn btn-primary" type="submit">Applica filtri</button>
        <button id="smartReset" class="btn" type="button">Azzera filtri</button>
        <span class="muted">Periodo dal filtro globale. La chat filtra l'approfondimento e la tabella delle decisioni senza ricalcolare i totali canonici.</span>
      </div>
    </form>
  `
}

function smartAnswerHtml(projection) {
  const s = projection?.summary || {}
  const f = state.smart.filters
  const rows = Array.isArray(projection?.rows) ? projection.rows : []
  const testCategory = ['unit-test', 'integration-test'].includes(f.category)
  const comparableRows = rows.filter(row => row.comparable)
  const flashRows = comparableRows.filter(row => (
    row.route && (
      row.route.provider === 'deepseek'
      || /flash/i.test(String(row.route.model || ''))
    )
  ))
  const routeNames = [...new Set(comparableRows
    .filter(row => row.route)
    .map(row => `${row.route.provider}/${row.route.model} · ${row.route.effort}`))]
  const allComparableFlash = comparableRows.length > 0 && flashRows.length === comparableRows.length
  const reduction = s.reductionPct
  const sign = smartSign(reduction)
  let answer = 'Nessun dato nel periodo e con i filtri selezionati.'
  if (rows.length > 0 && reduction === null) {
    answer = `Risposta non determinabile: ${fmtNum(s.comparableRequests || 0)} richieste confrontabili su ${fmtNum(s.eligibleConcludedRequests || 0)} concluse ammissibili. Serve almeno una richiesta verificata con riferimento esplicito; la riduzione resta N/D.`
  } else if (rows.length > 0) {
    const amount = `${fmtNum(Math.abs(Number(s.deltaTokens || 0)))} token`
    const pct = fmtSmartPct(reduction)
    if (Number(reduction) > 0) {
      answer = `Sì, nel campione confrontabile: riduzione stimata di ${amount} OpenAI (${pct}) su ${fmtNum(s.comparableRequests)} richieste verificate con riferimento esplicito.`
    } else if (Number(reduction) < 0) {
      answer = `No, nel campione confrontabile: il consumo OpenAI aumenta di ${amount} (${pct}) rispetto al riferimento su ${fmtNum(s.comparableRequests)} richieste.`
    } else {
      answer = `Nessuna riduzione stimata: differenza pari a zero (${pct}) su ${fmtNum(s.comparableRequests)} richieste confrontabili.`
    }
  }
  let routeNote = ''
  if (rows.length > 0) {
    if (comparableRows.length === 0) {
      routeNote = 'Nessuna riga confrontabile: la risposta resta N/D e non può essere attribuita a Flash.'
    } else if (testCategory && allComparableFlash) {
      routeNote = `Tutte le righe confrontabili usano una rotta Flash (${esc(routeNames.join(' · ') || 'Flash')}).`
    } else if (testCategory) {
      routeNote = `Il campione include rotte diverse o non riconducibili a Flash (${esc(routeNames.join(' · ') || 'rotta N/D')}): la stima riguarda l'intero filtro.`
    } else {
      routeNote = 'Per rispondere specificamente sui test, seleziona Test unitari o Test di integrazione con i pulsanti qui sotto.'
    }
  }
  return `
    <section class="card smart-answer-card" id="smartAnswer" data-answer-sign="${esc(sign)}" data-filter-category="${esc(f.category)}">
      <div class="smart-answer-head">
        <div>
          <p class="smart-eyebrow">Risposta rapida</p>
          <h2>Ho risparmiato con Flash sui test?</h2>
        </div>
        <div class="smart-question-presets" aria-label="Scorciatoie per la domanda sui test">
          <button type="button" class="smart-question-chip${f.category === 'unit-test' ? ' active' : ''}" data-smart-question="unit-test" aria-pressed="${f.category === 'unit-test' ? 'true' : 'false'}">Test unitari</button>
          <button type="button" class="smart-question-chip${f.category === 'integration-test' ? ' active' : ''}" data-smart-question="integration-test" aria-pressed="${f.category === 'integration-test' ? 'true' : 'false'}">Test di integrazione</button>
        </div>
      </div>
      <p class="smart-answer-text" id="smartAnswerText">${answer}</p>
      ${routeNote ? `<p class="muted smart-answer-route">${routeNote}</p>` : ''}
      <p class="smart-quota-note">La quota dell'abbonamento non è misurata.</p>
    </section>
  `
}

function smartKpisHtml(projection) {
  const s = projection.summary
  const rows = projection.rows || []
  const v = smartVerificationCounts(rows)
  const excludedTotal = Object.values(s.excluded || {}).reduce((sum, n) => sum + Number(n || 0), 0)
  const reductionSign = smartSign(s.reductionPct)
  const reductionClass = reductionSign === 'negative' ? ' is-negative' : reductionSign === 'positive' ? ' is-positive' : ''
  const coverage = s.coverage === null || s.coverage === undefined ? null : Number(s.coverage) * 100
  return `
    <div class="kpi-grid smart-kpi-grid" aria-label="Indicatori Smart Delegation">
      <article class="card kpi-card smart-kpi-primary" data-kpi="smartReduction">
        <div class="kpi-label smart-kpi-label"><span>Riduzione stimata dei token OpenAI</span>${smartTooltipHtml('smartReductionTip', 'Spiegazione della riduzione stimata', 'Formula: 100 × (ΣB − ΣA) / ΣB sulle sole richieste verificate con riferimento esplicito. Un valore negativo indica più token OpenAI rispetto al riferimento. La quota dell\'abbonamento non è misurata.')}</div>
        <div class="kpi-value${reductionClass}" data-sign="${esc(reductionSign)}">${fmtSmartPct(s.reductionPct)}</div>
        <div class="kpi-sub">${s.deltaTokens === null || s.deltaTokens === undefined
          ? 'Nessun confronto esplicito completo: riduzione N/D.'
          : `${esc(fmtSmartNumber(s.deltaTokens, true))} token (ΣB − ΣA) · ${fmtNum(s.comparableRequests)} richieste confrontabili`}</div>
        <div class="kpi-sub smart-quota-note">La quota dell'abbonamento non è misurata.</div>
      </article>
      <article class="card kpi-card" data-kpi="smartReference">
        <div class="kpi-label">Riferimento e campione</div>
        <div class="kpi-value">${fmtNum(s.comparableReferenceOpenAiTokens)}</div>
        <div class="kpi-sub">Token di riferimento (ΣB). Totale confrontabile osservato (ΣA): ${fmtNum(s.comparableObservedOpenAiTokens)}. Consumo OpenAI complessivo: ${fmtNum(s.observedOpenAiTokens)}.</div>
      </article>
      <article class="card kpi-card" data-kpi="smartCoverage">
        <div class="kpi-label smart-kpi-label"><span>Copertura del confronto</span>${smartTooltipHtml('smartCoverageTip', 'Spiegazione della copertura del confronto', 'Richieste uniche con almeno una decisione confrontabile diviso richieste uniche concluse ammissibili. Le richieste bloccate sono riportate separatamente e non entrano nel denominatore.')}</div>
        <div class="kpi-value">${fmtSmartPct(coverage)}</div>
        <div class="kpi-sub">${fmtNum(s.comparableRequests)}/${fmtNum(s.eligibleConcludedRequests)} richieste concluse ammissibili · ${fmtNum(s.blockedRequests)} bloccate · ${fmtNum(excludedTotal)} escluse</div>
      </article>
      <article class="card kpi-card" data-kpi="smartCounts">
        <div class="kpi-label">Decisioni Smart</div>
        <div class="kpi-value">${fmtNum(s.uniqueRequests)}</div>
        <div class="kpi-sub">Richieste uniche · ${fmtNum(s.decisions)} decisioni · ${fmtNum(s.units)} unità worker · ${fmtNum(s.blockedRequests)} blocchi</div>
      </article>
      <article class="card kpi-card" data-kpi="smartExternal">
        <div class="kpi-label smart-kpi-label"><span>Consumo esterno</span>${smartTooltipHtml('smartExternalTip', 'Spiegazione del consumo esterno', 'Token esterni osservati e costo esterno per valuta. I prezzi sono opzionali: un prezzo mancante resta N/D e non viene trasformato in zero. Le valute non vengono sommate né convertite.')}</div>
        <div class="kpi-value">${fmtNum(s.externalTokens)}</div>
        <div class="kpi-sub">Token esterni · ${esc(smartExternalCostText(projection.costsByCurrency))}</div>
      </article>
      <article class="card kpi-card" data-kpi="smartOutcomes">
        <div class="kpi-label smart-kpi-label"><span>Esiti verificati</span>${smartTooltipHtml('smartOutcomeTip', 'Spiegazione degli esiti verificati', 'Numero di decisioni con verifica riuscita sul totale delle decisioni. Le decisioni non verificate non equivalgono a successi e restano visibili tra le esclusioni.')}</div>
        <div class="kpi-value">${fmtNum(v.verified)}/${fmtNum(rows.length)}</div>
        <div class="kpi-sub">Verificati · ${fmtNum(v.failed)} falliti · ${fmtNum(v.not_verified)} non verificati</div>
      </article>
    </div>
  `
}

function smartComparisonHtml(projection) {
  const s = projection.summary
  const method = projection.method === 'B' ? 'B' : 'A'
  const refLabel = method === 'B' ? 'Riferimento esplicito · stima di input (ΣB)' : 'Riferimento esplicito · totale confrontabile (ΣB)'
  const note = method === 'B'
    ? 'Metodo B · scenario simulato: il riferimento (ΣB) è una stima di input, distinta dal totale confrontabile osservato (ΣA). Non viene presentato come consumo che OpenAI avrebbe inevitabilmente usato.'
    : 'Metodo A · confronto abbinato: A e B sono totali sullo stesso campione verificato. Il conteggio canonico evita di sommare nuovamente cache e ragionamento già compresi.'
  return `
    <section class="card smart-comparison-card" id="smartComparison" data-method="${esc(method)}">
      <div class="section-head">
        <h2>Confronto e unità contabili</h2>
        <span class="badge badge-info">Metodo ${esc(method)}</span>
      </div>
      <div class="smart-metric-strip">
        <div class="smart-metric-item">
          <span>Consumo osservato OpenAI · tutte le decisioni</span>
          <strong id="smartObservedAll">${fmtNum(s.observedOpenAiTokens)}</strong>
          <small>token</small>
        </div>
        <div class="smart-metric-item">
          <span>${esc(refLabel)}</span>
          <strong id="smartReferenceTotal">${fmtNum(s.comparableReferenceOpenAiTokens)}</strong>
          <small>${method === 'B' ? 'stima di input' : 'token di riferimento'}</small>
        </div>
        <div class="smart-metric-item">
          <span>Totale confrontabile osservato (ΣA)</span>
          <strong id="smartObservedComparable">${fmtNum(s.comparableObservedOpenAiTokens)}</strong>
          <small>token</small>
        </div>
        <div class="smart-metric-item">
          <span>Differenza token (ΣB − ΣA)</span>
          <strong id="smartDeltaTokens" data-sign="${esc(smartSign(s.deltaTokens))}" class="smart-delta is-${esc(smartSign(s.deltaTokens))}">${esc(fmtSmartNumber(s.deltaTokens, true))}</strong>
          <small>${s.deltaTokens === null || s.deltaTokens === undefined ? 'N/D senza confronto' : 'positivo = token OpenAI evitati'}</small>
        </div>
      </div>
      <p class="muted smart-method-note">${note}</p>
    </section>
  `
}

function smartCoverageHtml(projection) {
  const s = projection.summary
  const coveragePct = s.coverage === null || s.coverage === undefined ? null : Number(s.coverage) * 100
  const meterWidth = coveragePct === null ? 0 : Math.max(0, Math.min(100, coveragePct))
  const status = s.decisions === 0
    ? 'empty'
    : s.comparableRequests === 0
      ? 'insufficient'
      : s.coverage === 1 ? 'complete' : 'partial'
  const excludedLabels = [
    ['nonEquivalent', 'Esito non equivalente'],
    ['incompleteAttribution', 'Attribuzione incompleta'],
    ['noReference', 'Riferimento assente'],
    ['active', 'Ancora attive'],
  ]
  const chips = excludedLabels
    .filter(([key]) => Number(s.excluded?.[key] || 0) > 0)
    .map(([key, label]) => `<span class="badge badge-neutral" data-excluded="${esc(key)}">${esc(label)}: ${fmtNum(s.excluded[key])}</span>`)
  if (Number(s.blockedRequests || 0) > 0) {
    chips.push(`<span class="badge badge-warn" data-excluded="blocked">Bloccate: ${fmtNum(s.blockedRequests)}</span>`)
  }
  const minimumMessage = status === 'empty'
    ? 'Nessuna decisione disponibile.'
    : status === 'insufficient'
      ? 'Campione insufficiente per una stima: nessuna richiesta verificata con riferimento esplicito. La riduzione resta N/D.'
      : status === 'partial'
        ? 'Campione parziale: la riduzione riguarda solo le richieste confrontabili e non va estesa all\'intero periodo.'
        : 'Campione completo rispetto alle richieste concluse ammissibili.'
  const exclusions = Array.isArray(projection.exclusions) ? projection.exclusions : []
  return `
    <section class="card smart-coverage-card" id="smartCoverage" data-coverage-status="${esc(status)}">
      <div class="section-head">
        <h2>Copertura del confronto e campione minimo</h2>
        <span class="badge ${status === 'complete' ? 'badge-ok' : status === 'partial' ? 'badge-warn' : 'badge-neutral'}" id="smartCoverageBadge">${status === 'complete' ? 'Completa' : status === 'partial' ? 'Parziale' : status === 'insufficient' ? 'Campione insufficiente' : 'Nessun dato'}</span>
      </div>
      <div class="smart-coverage-row">
        <div class="smart-coverage-meter" role="progressbar" aria-label="Copertura del confronto" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${coveragePct === null ? 0 : Math.round(coveragePct * 100) / 100}">
          <span style="width:${meterWidth}%"></span>
        </div>
        <strong>${fmtSmartPct(coveragePct)} · ${fmtNum(s.comparableRequests)}/${fmtNum(s.eligibleConcludedRequests)}</strong>
      </div>
      <p class="smart-coverage-summary">${fmtNum(s.comparableRequests)} richieste uniche confrontabili su ${fmtNum(s.eligibleConcludedRequests)} richieste uniche concluse ammissibili. Le richieste bloccate (${fmtNum(s.blockedRequests)}) sono mostrate separatamente.</p>
      <div class="smart-exclusion-list" aria-label="Esclusioni dal confronto">${chips.join('') || '<span class="muted">Nessuna esclusione tra le richieste concluse.</span>'}</div>
      <p class="smart-minimum-note" id="smartMinimumCoverage">${esc(minimumMessage)}</p>
      ${exclusions.length ? `<details class="smart-exclusions-detail"><summary>Dettaglio esclusioni (${fmtNum(exclusions.length)})</summary><ul>${exclusions.slice(0, 100).map(item => `<li><span class="mono">${esc(item.decisionId)}</span> · ${esc(smartReasonLabel(item.reason))}${item.requestGroupId ? ` · richiesta <span class="mono">${esc(item.requestGroupId)}</span>` : ''}${item.projectRef || item.projectKey ? ` · progetto ${esc(smartProjectLabel(item.projectRef || item.projectKey))}` : ''}</li>`).join('')}</ul>${exclusions.length > 100 ? `<p class="muted">Mostrate le prime 100 esclusioni su ${fmtNum(exclusions.length)}.</p>` : ''}</details>` : ''}
    </section>
  `
}

function smartCostsTableHtml(projection) {
  const entries = Object.entries(projection.costsByCurrency || {}).sort(([a], [b]) => a.localeCompare(b))
  if (!entries.length) {
    return `
      <section class="card smart-costs-card" id="smartCostsSection">
        <h2>Costo esterno e differenza economica</h2>
        <p class="muted">Nessun prezzo disponibile: i token osservati restano invariati e i costi restano N/D. Le valute non vengono convertite né sommate.</p>
      </section>
    `
  }
  return `
    <section class="card smart-costs-card" id="smartCostsSection">
      <div class="section-head">
        <h2>Costo esterno e differenza economica</h2>
        <span class="badge badge-neutral">Valute separate, nessuna conversione</span>
      </div>
      <div class="table-wrap" tabindex="0" role="region" aria-label="Costi Smart per valuta">
        <table id="smartCostsTable">
          <caption class="sr-only">Costi OpenAI osservati, esterni, riferimento e differenza economica per valuta</caption>
          <thead><tr><th scope="col">Valuta</th><th scope="col" class="num">OpenAI osservati</th><th scope="col" class="num">Costo esterno</th><th scope="col" class="num">Riferimento del campione</th><th scope="col" class="num">Strategia (A + esterno)</th><th scope="col" class="num">Differenza economica</th><th scope="col" class="num">Differenza %</th><th scope="col">Completezza</th></tr></thead>
          <tbody>
            ${entries.map(([code, costs]) => {
              const deltaSign = smartSign(costs?.economicDelta)
              return `<tr data-currency="${esc(code)}">
                <th scope="row">${esc(code)}</th>
                <td class="num" data-col="observed">${esc(formatSmartMoney(costs?.observedOpenAi, code))}</td>
                <td class="num" data-col="external">${esc(formatSmartMoney(costs?.external, code))}</td>
                <td class="num" data-col="reference">${esc(formatSmartMoney(costs?.referenceOpenAi, code))}</td>
                <td class="num" data-col="strategy">${esc(formatSmartMoney(costs?.strategyCost, code))}</td>
                <td class="num smart-delta is-${esc(deltaSign)}" data-col="economic-delta" data-sign="${esc(deltaSign)}">${esc(formatSmartMoney(costs?.economicDelta, code))}</td>
                <td class="num smart-delta is-${esc(deltaSign)}" data-col="economic-delta-pct" data-sign="${esc(deltaSign)}">${esc(fmtSmartPct(costs?.economicDeltaPct))}</td>
                <td>${costs?.complete ? '<span class="badge badge-ok">Completo sul campione</span>' : '<span class="badge badge-warn">N/D su voci mancanti</span>'}</td>
              </tr>`
            }).join('')}
          </tbody>
        </table>
      </div>
      <p class="muted smart-costs-note">Il costo esterno include il provider esterno; la strategia somma OpenAI osservati e costo esterno sul campione confrontabile. Un prezzo assente lascia N/D il relativo aggregato senza cancellare i token. Una percentuale economica richiede prezzi completi nella stessa valuta.</p>
    </section>
  `
}

function smartRequestGroups(rows) {
  const groups = new Map()
  for (const row of rows || []) {
    const identity = smartRequestIdentity(row)
    if (!groups.has(identity)) groups.set(identity, [])
    groups.get(identity).push(row)
  }
  return [...groups.entries()].map(([identity, groupRows]) => ({
    identity,
    requestGroupId: groupRows[0].requestGroupId,
    projectRef: groupRows[0].projectRef ?? null,
    projectKey: groupRows[0].projectKey ?? null,
    rows: groupRows,
    conversationRefs: [...new Set(groupRows.map(row => row.conversationRef).filter(Boolean))],
    workerUnits: groupRows.filter(row => row.action === 'delegate' || row.action === 'split').length,
    verified: groupRows.filter(row => row.verification === 'verified').length,
    actions: [...new Set(groupRows.map(row => row.action))],
  }))
}

function smartRequestsHtml(projection) {
  const visibleRows = smartRowsForConversation(projection.rows)
  const groups = smartRequestGroups(visibleRows)
  const shown = groups.slice(0, 50)
  const conversation = state.smart.filters.conversation
  return `
    <details class="card smart-requests-card" id="smartRequests"${groups.length <= 8 || conversation ? ' open' : ''}>
      <summary>
        <span><strong>Worker per richiesta</strong> <span class="muted">· ${esc(smartCountText(groups.length, 'gruppo', 'gruppi'))} nell'approfondimento corrente</span></span>
        <span class="muted">Totale canonico richieste uniche: ${fmtNum(projection.summary.uniqueRequests)}</span>
      </summary>
      ${conversation ? '<p class="muted smart-conversation-note">Approfondimento filtrato sulla chat selezionata. I totali canonici in alto restano quelli della proiezione API.</p>' : ''}
      ${shown.length ? `
        <div class="table-wrap" tabindex="0" role="region" aria-label="Richieste e worker Smart">
          <table id="smartRequestTable">
            <caption class="sr-only">Raggruppamento visivo delle decisioni per richiesta, con unità worker e esiti verificati</caption>
            <thead><tr><th scope="col">Richiesta</th><th scope="col">Chat</th><th scope="col" class="num">Decisioni</th><th scope="col" class="num">Unità worker</th><th scope="col" class="num">Verificate</th><th scope="col">Azioni</th></tr></thead>
            <tbody>
              ${shown.map(group => `<tr data-request-group="${esc(group.requestGroupId)}" data-project-key="${esc(group.projectKey || '')}" data-project-ref="${esc(group.projectRef || '')}">
                <td><div class="mono">${esc(group.requestGroupId)}</div><div class="muted">Progetto ${esc(smartRowProjectLabel(group))}</div></td>
                <td>${group.conversationRefs.length ? group.conversationRefs.map(ref => `<span class="mono">${esc(ref)}</span>`).join(', ') : '<span class="muted">Non attribuita</span>'}</td>
                <td class="num">${fmtNum(group.rows.length)}</td>
                <td class="num">${fmtNum(group.workerUnits)}</td>
                <td class="num">${fmtNum(group.verified)}/${fmtNum(group.rows.length)}</td>
                <td>${group.actions.map(action => `<span class="badge ${SMART_ACTION_META[action]?.tone || 'badge-neutral'}">${esc(SMART_ACTION_META[action]?.label || action)}</span>`).join(' ')}</td>
              </tr>`).join('')}
            </tbody>
          </table>
        </div>
        ${groups.length > 50 ? `<p class="muted">Mostrati i primi 50 gruppi su ${fmtNum(groups.length)}; usa filtri o approfondimento per restringere.</p>` : ''}
      ` : '<p class="muted smart-conversation-note">Nessun gruppo per la conversazione selezionata.</p>'}
    </details>
  `
}

function smartDecisionRowHtml(row) {
  const action = SMART_ACTION_META[row.action] || { label: row.action, tone: 'badge-neutral' }
  const verification = SMART_VERIFICATION_META[row.verification] || { label: row.verification, tone: 'badge-neutral' }
  const deltaSign = row.comparable ? smartSign(row.deltaTokens) : 'missing'
  const rowPct = smartRowReductionPct(row)
  const route = row.route
    ? `<span class="mono">${esc(row.route.provider)}/${esc(row.route.model)}</span><div class="muted">effort ${esc(row.route.effort)}</div>`
    : '<span class="muted">N/D</span>'
  const reasons = Array.isArray(row.reasons) ? row.reasons : []
  return `
    <tr data-decision-id="${esc(row.decisionId)}" data-request-group-id="${esc(row.requestGroupId)}" data-project-key="${esc(row.projectKey || '')}" data-project-ref="${esc(row.projectRef || '')}" data-row-key="${esc(smartRowIdentity(row))}" data-action="${esc(row.action)}" data-comparable="${row.comparable ? 'true' : 'false'}">
      <td>
        <strong class="mono smart-id">${esc(row.decisionId)}</strong>
        <div class="muted">Richiesta <span class="mono">${esc(row.requestGroupId)}</span></div>
        <div class="muted">Progetto ${esc(smartRowProjectLabel(row))} · Chat ${esc(row.conversationRef || 'non attribuita')}</div>
      </td>
      <td>
        <span class="badge ${esc(action.tone)}">${esc(action.label)}</span>
        <div class="muted">${esc(smartReasonLabel(reasons[0]))}${reasons.length > 1 ? ` +${reasons.length - 1}` : ''}</div>
      </td>
      <td>
        <strong>${esc(smartCategoryLabel(row.category))}</strong>
        <div class="muted">${esc(smartRoleLabel(row.role))}</div>
        <div class="muted">L${row.level ?? '—'} · C${row.complexity} · R${row.risk} · U${row.uncertainty}</div>
      </td>
      <td>${route}</td>
      <td>
        <span class="badge ${esc(verification.tone)}">${esc(verification.label)}</span>
        <div class="muted">Copertura ${esc(row.coverage)} · setup ${esc(row.setupVersion)}</div>
        ${!row.comparable ? `<div class="muted">${esc(smartReasonLabel(row.excludedReason || 'no_comparison'))}</div>` : ''}
      </td>
      <td class="num">${fmtNum(row.observedOpenAiTokens)}</td>
      <td class="num">${fmtNum(row.referenceOpenAiTokens)}</td>
      <td class="num">
        ${row.comparable
          ? `<div class="smart-delta is-${esc(deltaSign)}" data-sign="${esc(deltaSign)}">${esc(fmtSmartNumber(row.deltaTokens, true))} token</div><div class="muted">${esc(fmtSmartPct(rowPct))}</div>`
          : '<span class="muted">N/D</span><div class="muted">non confrontabile</div>'}
      </td>
      <td class="num">${fmtNum(row.externalTokens)}</td>
      <td>${smartMoneyLinesHtml(row.costsByCurrency, 'external')}</td>
      <td><button class="btn btn-small" type="button" data-smart-detail="${esc(row.decisionId)}" data-smart-project-key="${esc(row.projectKey || '')}" data-smart-project-ref="${esc(row.projectRef || '')}" aria-label="Apri dettagli decisione ${esc(row.decisionId)}${row.projectRef || row.projectKey ? ` · progetto ${esc(smartRowProjectLabel(row))}` : ''}">Dettagli</button></td>
    </tr>
  `
}

function smartDecisionsHtml(projection) {
  const visibleRows = smartRowsForConversation(projection.rows)
  const total = visibleRows.length
  const totalPages = Math.max(1, Math.ceil(total / state.smart.pageSize))
  const page = Math.max(1, Math.min(totalPages, state.smart.page || 1))
  state.smart.page = page
  const pageRows = visibleRows.slice((page - 1) * state.smart.pageSize, page * state.smart.pageSize)
  const conversation = state.smart.filters.conversation
  return `
    <section class="card smart-decisions-card" id="smartDecisions">
      <div class="section-head">
        <div>
          <h2>Decisioni Smart · vista compatta</h2>
          <p class="muted">${esc(smartCountText(total, 'decisione', 'decisioni'))} nell'approfondimento corrente su ${fmtNum(projection.rows.length)} nella proiezione API. Identificativi opachi; valori assenti mostrati come N/D.</p>
        </div>
        <span class="badge badge-neutral" id="smartDecisionCount">${esc(smartCountText(total, 'decisione', 'decisioni'))}</span>
      </div>
      ${conversation ? `<div class="smart-inline-note" role="status">Filtro approfondimento: <strong>${conversation === '__unattributed__' ? 'chat non attribuita' : `chat ${esc(conversation)}`}</strong>. <button type="button" class="btn-link" id="smartClearConversation">Rimuovi filtro chat</button></div>` : ''}
      ${pageRows.length ? `
        <div class="table-wrap" tabindex="0" role="region" aria-label="Decisioni Smart Delegation">
          <table id="smartDecisionTable">
            <caption class="sr-only">Una riga per decisione Smart con azione, esito, token e costo esterno</caption>
            <thead><tr><th scope="col">Decisione / richiesta</th><th scope="col">Azione</th><th scope="col">Categoria / ruolo / difficoltà</th><th scope="col">Rotta</th><th scope="col">Esito</th><th scope="col" class="num">OpenAI token</th><th scope="col" class="num">Riferimento token</th><th scope="col" class="num">Δ token / %</th><th scope="col" class="num">Esterni token</th><th scope="col">Costo esterno</th><th scope="col">Dettagli</th></tr></thead>
            <tbody>${pageRows.map(smartDecisionRowHtml).join('')}</tbody>
          </table>
        </div>
        <div class="review-pagination smart-pagination" id="smartPagination" aria-label="Paginazione decisioni Smart">
          <button class="btn btn-small" id="smartPrev" type="button"${page <= 1 ? ' disabled' : ''}>← Precedente</button>
          <span class="muted" id="smartPageInfo">Pagina ${fmtNum(page)} di ${fmtNum(totalPages)} · ${fmtNum(state.smart.pageSize)} decisioni per pagina</span>
          <button class="btn btn-small" id="smartNext" type="button"${page >= totalPages ? ' disabled' : ''}>Successiva →</button>
        </div>
      ` : `<div class="smart-inline-empty" role="status"><p>Nessuna decisione per la conversazione selezionata.</p><button class="btn btn-small" id="smartClearConversation" type="button">Mostra tutte le chat</button></div>`}
    </section>
  `
}

function smartSpecializationsHtml(projection) {
  const comparable = (projection?.rows || []).filter(row => row.comparable)
  const groups = new Map()
  for (const row of comparable) {
    const route = row.route || { provider: 'N/D', model: 'N/D', effort: 'N/D' }
    const key = [row.category, row.role, row.complexity, row.risk, row.level ?? '', route.provider, route.model, route.effort].join('|')
    if (!groups.has(key)) {
      groups.set(key, {
        category: row.category,
        role: row.role,
        complexity: row.complexity,
        risk: row.risk,
        level: row.level,
        route,
        count: 0,
        verified: 0,
        deltaSum: 0,
        observedSum: 0,
        externalSum: 0,
        negativeCount: 0,
        costs: {},
      })
    }
    const group = groups.get(key)
    group.count++
    if (row.verification === 'verified') group.verified++
    group.deltaSum += Number(row.deltaTokens || 0)
    group.observedSum += Number(row.observedOpenAiTokens || 0)
    group.externalSum += Number(row.externalTokens || 0)
    if (Number(row.deltaTokens) < 0) group.negativeCount++
    for (const [currency, cost] of Object.entries(row.costsByCurrency || {})) {
      if (!group.costs[currency]) group.costs[currency] = { external: 0, complete: true }
      if (Number.isFinite(Number(cost?.external))) group.costs[currency].external += Number(cost.external)
      else group.costs[currency].complete = false
    }
  }
  const sorted = [...groups.values()].sort((a, b) => (
    a.category.localeCompare(b.category)
    || a.role.localeCompare(b.role)
    || a.complexity - b.complexity
    || a.risk - b.risk
    || a.route.provider.localeCompare(b.route.provider)
    || a.route.model.localeCompare(b.route.model)
    || a.route.effort.localeCompare(b.route.effort)
  ))
  const shown = sorted.slice(0, 50)
  return `
    <section class="card smart-specializations-card" id="tasksSmartCard" data-smart-variant="tasks">
      <div class="section-head">
        <div>
          <p class="smart-eyebrow">Smart Delegation</p>
          <h2>Campioni equivalenti · categoria, ruolo e modello/effort</h2>
        </div>
        <button class="btn btn-small" type="button" data-open-smart-view="true">Apri Smart Delegation</button>
      </div>
      <p class="muted">Solo righe confrontabili con verifica riuscita e riferimento esplicito, raggruppate a parità di categoria, ruolo, complessità, rischio e livello. Indicazioni statistiche descrittive: nessun suggerimento viene applicato automaticamente e una scelta diretta non modifica lo storico dei worker.</p>
      ${shown.length ? `
        <div class="table-wrap" tabindex="0" role="region" aria-label="Confronto Smart su campioni equivalenti">
          <table id="smartSpecializationsTable">
            <caption class="sr-only">Confronto di categoria, ruolo e coppia modello/effort su righe confrontabili equivalenti</caption>
            <thead><tr><th scope="col">Categoria</th><th scope="col">Ruolo</th><th scope="col">Difficoltà</th><th scope="col">Modello / effort</th><th scope="col" class="num">n confrontabili</th><th scope="col" class="num">Verificate</th><th scope="col" class="num">Δ medio token</th><th scope="col" class="num">Aggravi</th><th scope="col" class="num">Token esterni</th><th scope="col">Costo esterno</th></tr></thead>
            <tbody>
              ${shown.map(group => {
                const avgDelta = group.deltaSum / group.count
                const deltaSign = smartSign(avgDelta)
                const costEntries = Object.entries(group.costs).sort(([a], [b]) => a.localeCompare(b))
                const costText = costEntries.length
                  ? costEntries.map(([currency, value]) => (
                    value.complete
                      ? smartMoneyText(value.external, currency)
                      : `N/D ${currency}`
                  )).join(' · ')
                  : 'N/D'
                return `<tr>
                  <td>${esc(smartCategoryLabel(group.category))}</td>
                  <td>${esc(smartRoleLabel(group.role))}</td>
                  <td class="mono">L${smartLevelLabel(group.level)} · C${group.complexity} · R${group.risk}</td>
                  <td><span class="mono">${esc(group.route.provider)}/${esc(group.route.model)}</span><div class="muted">effort ${esc(group.route.effort)}</div></td>
                  <td class="num">${fmtNum(group.count)}</td>
                  <td class="num">${fmtNum(group.verified)}/${fmtNum(group.count)}</td>
                  <td class="num"><span class="smart-delta is-${esc(deltaSign)}" data-sign="${esc(deltaSign)}">${esc(fmtSmartNumber(Math.round(avgDelta)))} token</span></td>
                  <td class="num">${fmtNum(group.negativeCount)}</td>
                  <td class="num">${fmtNum(group.externalSum)}</td>
                  <td>${esc(costText)}</td>
                </tr>`
              }).join('')}
            </tbody>
          </table>
        </div>
        ${sorted.length > 50 ? `<p class="muted">Mostrati i primi 50 gruppi su ${fmtNum(sorted.length)}.</p>` : ''}
      ` : '<p class="smart-inline-empty" role="status">Nessun campione equivalente confrontabile: non ci sono righe verificate con riferimento esplicito nel periodo.</p>'}
      <p class="muted smart-specializations-note">Latenza, rielaborazioni e recuperi non sono esposti dalla proiezione Smart e non vengono stimati. Le preferenze implicite non vengono usate per ordinare o etichettare i gruppi e restano separate da questi indicatori.</p>
    </section>
  `
}

function smartLevelLabel(level) {
  return level === null || level === undefined ? '—' : String(level)
}

function smartCostsEmbedHtml(projection) {
  const entries = Object.entries(projection.costsByCurrency || {}).sort(([a], [b]) => a.localeCompare(b))
  return `
    <div class="table-wrap" tabindex="0" role="region" aria-label="Costi Smart incorporati">
      <table>
        <caption class="sr-only">Riepilogo costi Smart per valuta</caption>
        <thead><tr><th scope="col">Valuta</th><th scope="col" class="num">OpenAI osservati</th><th scope="col" class="num">Esterni</th><th scope="col" class="num">Riferimento</th><th scope="col" class="num">Strategia</th><th scope="col" class="num">Differenza</th></tr></thead>
        <tbody>
          ${entries.length ? entries.map(([code, costs]) => `<tr data-currency="${esc(code)}">
            <th scope="row">${esc(code)}</th>
            <td class="num">${esc(formatSmartMoney(costs?.observedOpenAi, code))}</td>
            <td class="num">${esc(formatSmartMoney(costs?.external, code))}</td>
            <td class="num">${esc(formatSmartMoney(costs?.referenceOpenAi, code))}</td>
            <td class="num">${esc(formatSmartMoney(costs?.strategyCost, code))}</td>
            <td class="num smart-delta is-${esc(smartSign(costs?.economicDelta))}" data-sign="${esc(smartSign(costs?.economicDelta))}">${esc(formatSmartMoney(costs?.economicDelta, code))}</td>
          </tr>`).join('') : '<tr><td colspan="6" class="muted">N/D · nessun prezzo per valuta disponibile.</td></tr>'}
        </tbody>
      </table>
    </div>
  `
}

function smartEmbeddedHtml(projection, variant) {
  if (!isSmartProjection(projection)) return ''
  const s = projection.summary
  const rows = projection.rows || []
  const id = `${variant}SmartCard`
  if (!s.decisions) {
    return `
      <section class="card smart-embedded-card" id="${esc(id)}" data-smart-variant="${esc(variant)}">
        <div class="section-head">
          <div><p class="smart-eyebrow">Smart Delegation</p><h2>Nessuna decisione Smart nel periodo</h2></div>
          <button class="btn btn-small" type="button" data-open-smart-view="true">Apri Smart Delegation</button>
        </div>
        <p class="muted">Le fonti Smart sono opzionali e la raccolta analytics non è obbligatoria per usare Daily. I valori restano N/D finché non sono presenti decisioni registrate.</p>
        <p class="smart-quota-note">La quota dell'abbonamento non è misurata.</p>
      </section>
    `
  }
  const reduction = s.reductionPct
  const reductionSign = smartSign(reduction)
  const counts = smartActionCounts(rows)
  const verified = smartVerificationCounts(rows)
  const commonHead = `
    <div class="section-head">
      <div><p class="smart-eyebrow">Smart Delegation</p><h2>${variant === 'overview' ? 'Risparmio, copertura e costo esterno' : variant === 'orchestration' ? 'Decisioni, suddivisioni e worker per richiesta' : variant === 'costs' ? 'Costo esterno e confronto economico' : 'Campioni equivalenti'}</h2></div>
      <button class="btn btn-small" type="button" data-open-smart-view="true">Apri Smart Delegation</button>
    </div>
  `
  if (variant === 'orchestration') {
    return `
      <section class="card smart-embedded-card" id="${esc(id)}" data-smart-variant="orchestration">
        ${commonHead}
        <div class="smart-action-strip" aria-label="Distribuzione azioni Smart">
          ${Object.entries(counts).map(([action, count]) => `<div class="smart-action-chip"><span class="badge ${SMART_ACTION_META[action].tone}">${esc(SMART_ACTION_META[action].label)}</span><strong>${fmtNum(count)}</strong></div>`).join('')}
        </div>
        <div class="smart-embed-stats">
          <div><span>Worker / unità</span><strong>${fmtNum(s.units)}</strong></div>
          <div><span>Richieste uniche</span><strong>${fmtNum(s.uniqueRequests)}</strong></div>
          <div><span>Esiti verificati</span><strong>${fmtNum(verified.verified)}/${fmtNum(rows.length)}</strong></div>
          <div><span>Copertura confronto</span><strong>${fmtSmartPct(s.coverage === null ? null : s.coverage * 100)}</strong></div>
        </div>
        <p class="muted">Le decisioni dirette non creano worker e non aggiornano lo storico degli esecutori. Le richieste bloccate restano separate.</p>
      </section>
    `
  }
  if (variant === 'costs') {
    return `
      <section class="card smart-embedded-card" id="${esc(id)}" data-smart-variant="costs">
        ${commonHead}
        <div class="smart-embed-stats">
          <div><span>Riduzione stimata token OpenAI</span><strong class="smart-delta is-${esc(reductionSign)}" data-sign="${esc(reductionSign)}">${fmtSmartPct(reduction)}</strong></div>
          <div><span>Riferimento del campione (ΣB)</span><strong>${fmtNum(s.comparableReferenceOpenAiTokens)}</strong></div>
          <div><span>Totale confrontabile (ΣA)</span><strong>${fmtNum(s.comparableObservedOpenAiTokens)}</strong></div>
          <div><span>Token esterni</span><strong>${fmtNum(s.externalTokens)}</strong></div>
        </div>
        ${smartCostsEmbedHtml(projection)}
        <p class="muted">Valute separate senza conversione. Costi N/D non cancellano i token osservati.</p>
        <p class="smart-quota-note">La quota dell'abbonamento non è misurata.</p>
      </section>
    `
  }
  if (variant === 'tasks') return smartSpecializationsHtml(projection)
  return `
    <section class="card smart-embedded-card" id="${esc(id)}" data-smart-variant="overview">
      ${commonHead}
      <div class="smart-embed-stats smart-embed-stats-overview">
        <div><span>Riduzione stimata token OpenAI</span><strong class="smart-delta is-${esc(reductionSign)}" data-sign="${esc(reductionSign)}">${fmtSmartPct(reduction)}</strong><small>${fmtNum(s.comparableRequests)} richieste confrontabili · copertura ${fmtSmartPct(s.coverage === null ? null : s.coverage * 100)}</small></div>
        <div><span>Riferimento esplicito (ΣB)</span><strong>${fmtNum(s.comparableReferenceOpenAiTokens)}</strong><small>Totale confrontabile osservato (ΣA): ${fmtNum(s.comparableObservedOpenAiTokens)}</small></div>
        <div><span>Consumo esterno</span><strong>${fmtNum(s.externalTokens)}</strong><small>token · ${esc(smartExternalCostText(projection.costsByCurrency))}</small></div>
        <div><span>Decisioni</span><strong>${fmtNum(s.decisions)}</strong><small>${fmtNum(counts.direct)} dirette · ${fmtNum(counts.delegate)} deleghe · ${fmtNum(counts.split)} suddivisioni · ${fmtNum(counts.blocked)} blocchi</small></div>
      </div>
      <p class="muted">${fmtNum(verified.verified)} esiti verificati su ${fmtNum(rows.length)} decisioni · ${fmtNum(s.units)} unità worker · ${fmtNum(s.uniqueRequests)} richieste uniche.</p>
      <p class="smart-quota-note">La quota dell'abbonamento non è misurata.</p>
    </section>
  `
}

function smartEmptyStateHtml(projection) {
  const filtered = smartActiveFilters()
  return `
    <section class="card smart-empty-state" id="smartEmptyState" data-empty-kind="${filtered ? 'filtered' : 'no-data'}">
      <p class="smart-eyebrow">Smart Delegation</p>
      <h2>${filtered ? 'Nessuna decisione corrisponde ai filtri selezionati' : 'Nessun dato Smart Delegation disponibile'}</h2>
      <p>Smart Delegation mostra soltanto decisioni registrate e importate da fonti locali opzionali. La raccolta analytics e le fonti Smart non sono obbligatorie per usare Daily: senza fonti, con la raccolta disattivata o con filtri troppo stretti i valori restano N/D.</p>
      <p class="muted">Periodo: ${esc(periodLabel(state.days))}${projection?.summary?.decisions === 0 ? ' · 0 decisioni nella proiezione' : ''}.</p>
      <div class="row-actions">
        <button class="btn btn-primary" id="smartRetry" type="button">Riprova</button>
        ${filtered ? '<button class="btn" id="smartResetEmpty" type="button">Azzera filtri</button>' : ''}
        ${!state.demo ? '<button class="btn" id="smartOpenDemo" type="button" data-smart-open-demo="true">Apri Demo</button>' : ''}
      </div>
    </section>
  `
}

function renderSmartLoading() {
  el('content').innerHTML = `
    <div id="smartView" class="smart-view" aria-busy="true">
      <section class="card smart-loading" role="status" aria-live="polite">
        <span class="smart-spinner" aria-hidden="true"></span>
        <div><strong>Caricamento Smart Delegation…</strong><p class="muted">Recupero della proiezione canonica, delle decisioni e dei costi.</p></div>
      </section>
      <div class="kpi-grid smart-kpi-grid" aria-hidden="true">
        ${[1, 2, 3].map(() => '<div class="card smart-skeleton-card"><span class="smart-skeleton smart-skeleton-short"></span><span class="smart-skeleton smart-skeleton-long"></span><span class="smart-skeleton smart-skeleton-medium"></span></div>').join('')}
      </div>
    </div>
  `
}

function renderSmartError(error) {
  el('content').innerHTML = `
    <section class="card smart-error" role="alert">
      <p class="smart-eyebrow">Smart Delegation</p>
      <h2>Impossibile caricare la proiezione Smart</h2>
      <p class="muted">${esc(error?.message || 'Errore sconosciuto')}</p>
      <p class="muted">Nessun dato dimostrativo viene sostituito ai dati reali. Controlla l'endpoint locale o riprova.</p>
      <div class="row-actions">
        <button class="btn btn-primary" id="smartRetry" type="button">Riprova</button>
        <button class="btn" id="smartResetEmpty" type="button">Azzera filtri</button>
      </div>
    </section>
  `
  bindSmartStaticActions()
}

let historySequence = 0
async function loadSmartHistory(chat = '', offset = 0) {
  const panel = el('smartHistory')
  if (!panel || state.demo) return
  const sequence = ++historySequence
  const params = smartQueryParams()
  params.delete('setup')
  params.delete('category')
  if (chat) params.set('chat',chat)
  params.set('offset',String(offset))
  try {
    const data = await apiGet('/api/analytics/smart/history?' + params)
    if (sequence !== historySequence || !panel.isConnected) return
    const selected = data.chats.find(c=>c.id===data.selected)
    const emptyTitle = document.querySelector('#smartEmptyState[data-empty-kind="no-data"] h2')
    if (selected && emptyTitle) emptyTitle.textContent = 'Nessuna decisione operativa importata'
    const labels = {hook:'Hook · promemoria generato',plan:'Piano valutato',decided:'Decisione registrata',
      worker_linked:'Run collegato',spawned:'Avvio dichiarato dal supervisore',finished:'Esito'}
    const events = data.rows.map(row=>{
      const reasons = row.reasons?.split(', ').map(smartReasonLabel).join(' · ')
      const detail = [row.action,reasons,row.outcome,row.worker && 'Worker '+row.worker].filter(Boolean)
      if (row.net != null) detail.push('Contesto netto stimato '+fmtNum(row.net)+' token · soglia '+fmtNum(row.threshold))
      return `<tr><td>${esc(new Date(row.at).toLocaleString('it-IT'))}</td>
        <td class="mono" title="${esc(row.turn || '')}">${esc(row.turn?.slice(0,8) || '—')}</td>
        <td><strong>${esc(labels[row.kind] || row.kind)}</strong></td>
        <td>${esc(detail.join(' · ') || '—')}</td><td>${esc(row.model || '—')}</td></tr>`
    }).join('')
    panel.innerHTML = `<div class="section-head"><h3>Storico per chat</h3>
      <button type="button" class="btn btn-small" id="historyReload">Aggiorna storico</button></div>
      <p class="muted">Filtri attivi per periodo e progetto. Il promemoria indica che l’hook è partito. Un run collegato richiede ancora la conferma di avvio. Il modello è quello previsto fino alla verifica dell’esito.</p>
      ${data.collecting ? '' : '<p class="badge badge-warn">Raccolta Smart inattiva. Controlla le fonti nelle Impostazioni.</p>'}
      ${selected ? `<label>Chat <select id="historyChat">${data.chats.map(c=>`<option value="${esc(c.id)}" ${c.id===data.selected?'selected':''}>${esc(c.chat.slice(5,13))} · ${esc(c.project)} · ${fmtNum(c.total)} eventi · ${esc(new Date(c.latest).toLocaleString('it-IT'))}</option>`).join('')}</select></label>
      <div class="table-wrap"><table><thead><tr><th>Data e ora</th><th>Turno</th><th>Evento</th><th>Dettagli</th><th>Modello</th></tr></thead><tbody>${events}</tbody></table></div>
      <div class="row-actions"><button class="btn btn-small" id="historyPrev" ${offset?'':'disabled'}>Più recenti</button>
      <span>${offset+1}–${offset+data.rows.length} di ${selected.total}</span>
      <button class="btn btn-small" id="historyNext" ${offset+50>=selected.total?'disabled':''}>Meno recenti</button></div>`
      : '<p>Nessun evento Smart registrato nel periodo per il progetto selezionato.</p>'}`
    el('historyReload').onclick = () => loadSmartHistory()
    if (selected) {
      el('historyChat').onchange = e=>loadSmartHistory(e.target.value)
      el('historyPrev').onclick = ()=>loadSmartHistory(selected.id,Math.max(0,offset-50))
      el('historyNext').onclick = ()=>loadSmartHistory(selected.id,offset+50)
    }
  } catch {
    if (sequence === historySequence) panel.textContent = 'Storico Smart non disponibile. Ricarica la vista per riprovare.'
  }
}

function renderSmartView(projection) {
  mergeSmartCatalog(projection)
  const hasRows = Array.isArray(projection.rows) && projection.rows.length > 0
  el('content').innerHTML = `
    <div id="smartView" class="smart-view">
      <section class="card smart-header-card">
        <div class="section-head">
          <div>
            <p class="smart-eyebrow">Decisioni, costo esterno e qualità</p>
            <h2>Smart Delegation</h2>
          </div>
          <div class="smart-export-actions" aria-label="Esportazioni Smart Delegation">
            <button class="btn btn-small" id="btnSmartExportCsv" type="button" data-smart-export="csv">CSV decisioni</button>
            <button class="btn btn-small" id="btnSmartExportJson" type="button" data-smart-export="json">JSON proiezione</button>
          </div>
        </div>
        <p class="muted">La stessa proiezione canonica alimenta questa vista, il riepilogo JSON e il CSV con una riga per decisione. Periodo e filtri restano coerenti tra le superfici.</p>
        ${state.demo ? '<p class="badge badge-warn">Dati sintetici demo: filtri ed esportazioni usano solo il campione dimostrativo.</p>' : ''}
        ${smartFiltersHtml(projection)}
      </section>
      ${state.demo ? '' : '<section class="card" id="smartHistory" aria-live="polite">Caricamento storico per chat…</section>'}
      ${hasRows ? `
        ${smartAnswerHtml(projection)}
        ${smartKpisHtml(projection)}
        ${smartComparisonHtml(projection)}
        ${smartCoverageHtml(projection)}
        ${smartCostsTableHtml(projection)}
        ${smartRequestsHtml(projection)}
        ${smartDecisionsHtml(projection)}
      ` : smartEmptyStateHtml(projection)}
    </div>
  `
  bindSmartEvents(projection)
  loadSmartHistory()
}

function readSmartFilters() {
  const previous = { ...state.smart.filters }
  const value = id => el(id)?.value || ''
  state.smart.filters.project = value('smartProject')
  state.smart.filters.conversation = value('smartConversation')
  state.smart.filters.setup = value('smartSetup')
  state.smart.filters.category = value('smartCategory')
  if (previous.project !== state.smart.filters.project
      || previous.setup !== state.smart.filters.setup
      || previous.category !== state.smart.filters.category) {
    state.smart.filters.conversation = ''
  }
  state.smart.page = 1
}

function resetSmartFilters() {
  state.smart.filters = { project: '', conversation: '', setup: '', category: '' }
  state.smart.page = 1
}

function closeSmartTips(except = null) {
  for (const button of document.querySelectorAll('[data-tip-toggle]')) {
    if (button === except) continue
    button.setAttribute('aria-expanded', 'false')
    button.removeAttribute('data-dismissed')
  }
}

function smartCsvCell(value) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  let text = String(value)
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

function demoSmartCsv(projection) {
  const rows = (projection?.rows || []).map(row => {
    const record = {}
    for (const column of SMART_EXPORT_COLUMNS) {
      if (column === 'reasons') record[column] = JSON.stringify(row.reasons || [])
      else if (column === 'provider') record[column] = row.route?.provider ?? null
      else if (column === 'model') record[column] = row.route?.model ?? null
      else if (column === 'effort') record[column] = row.route?.effort ?? null
      else if (column === 'costsByCurrency') record[column] = JSON.stringify(row.costsByCurrency || {})
      else record[column] = row[column] ?? null
    }
    return record
  })
  return [
    SMART_EXPORT_COLUMNS.map(smartCsvCell).join(','),
    ...rows.map(row => SMART_EXPORT_COLUMNS.map(column => smartCsvCell(row[column])).join(',')),
  ].join('\r\n') + '\r\n'
}

function downloadSmartDemoFile(kind, projection) {
  const isJson = kind === 'json'
  const text = isJson ? JSON.stringify(projection, null, 2) : demoSmartCsv(projection)
  const blob = new Blob([text], { type: isJson ? 'application/json;charset=utf-8' : 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `codex-orchestrator-smart-demo.${kind}`
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function downloadSmartExport(format) {
  const kind = format === 'json' ? 'json' : 'csv'
  if (state.demo) {
    downloadSmartDemoFile(kind, state.smart.projection || emptySmartProjection(null))
    return
  }
  const params = smartQueryParams()
  const query = params.toString()
  window.location.href = `/api/export/smart.${kind}${query ? `?${query}` : ''}`
}

function openSmartDetail(decisionId, projectKey, projectRef, trigger) {
  const dialog = el('smartDetailDialog')
  const body = el('smartDetailBody')
  if (!dialog || !body || !decisionId) return
  const row = state.smart.projection?.rows?.find(item => (
    item.decisionId === decisionId
      && (projectKey
        ? item.projectKey === projectKey
        : (item.projectRef ?? null) === (projectRef || null))
  ))
  if (!row) return
  state.smart.detailTrigger = trigger || document.activeElement
  const title = el('smartDetailTitle')
  if (title) title.textContent = `Decisione Smart · ${row.decisionId}`
  const action = SMART_ACTION_META[row.action] || { label: row.action, tone: 'badge-neutral' }
  const verification = SMART_VERIFICATION_META[row.verification] || { label: row.verification, tone: 'badge-neutral' }
  const costs = Object.entries(row.costsByCurrency || {}).sort(([a], [b]) => a.localeCompare(b))
  body.innerHTML = `
    <div class="smart-detail-badges">
      <span class="badge ${esc(action.tone)}">${esc(action.label)}</span>
      <span class="badge ${esc(verification.tone)}">${esc(verification.label)}</span>
      <span class="badge badge-neutral">${row.comparable ? 'Confrontabile' : 'Non confrontabile'}</span>
      <span class="badge badge-neutral">${esc(row.category)}</span>
    </div>
    <dl class="smart-detail-grid">
      <div><dt>Decisione</dt><dd class="mono">${esc(row.decisionId)}</dd></div>
      <div><dt>Richiesta</dt><dd class="mono">${esc(row.requestGroupId)}</dd></div>
      <div><dt>Progetto</dt><dd>${esc(smartRowProjectLabel(row))}</dd></div>
      ${row.projectKey ? `<div><dt>Chiave progetto</dt><dd class="mono">${esc(row.projectKey)}</dd></div>` : ''}
      <div><dt>Chat attribuita</dt><dd class="mono">${esc(row.conversationRef || 'non attribuita')}</dd></div>
      <div><dt>Categoria</dt><dd>${esc(smartCategoryLabel(row.category))}</dd></div>
      <div><dt>Ruolo</dt><dd>${esc(smartRoleLabel(row.role))}</dd></div>
      <div><dt>Difficoltà</dt><dd>L${row.level ?? '—'} · complessità ${row.complexity} · rischio ${row.risk} · incertezza ${row.uncertainty}</dd></div>
      <div><dt>Setup</dt><dd class="mono">${esc(row.setupVersion)}</dd></div>
      <div><dt>Rotta</dt><dd>${row.route ? `<span class="mono">${esc(row.route.provider)}/${esc(row.route.model)}</span> · ${esc(row.route.effort)}` : 'N/D'}</dd></div>
      <div><dt>Copertura</dt><dd>${esc(row.coverage)} · ${esc(verification.label)}</dd></div>
      <div><dt>Motivi</dt><dd>${(row.reasons || []).map(reason => `<span class="badge badge-neutral" title="${esc(reason)}">${esc(smartReasonLabel(reason))}</span>`).join(' ') || 'N/D'}</dd></div>
      ${row.excludedReason ? `<div><dt>Esclusione dal confronto</dt><dd>${esc(smartReasonLabel(row.excludedReason))}</dd></div>` : ''}
    </dl>
    <section class="card review-detail-section">
      <h3>Token e confronto</h3>
      <div class="smart-detail-metrics">
        <div><span>OpenAI osservati</span><strong>${fmtNum(row.observedOpenAiTokens)}</strong></div>
        <div><span>Riferimento esplicito</span><strong>${fmtNum(row.referenceOpenAiTokens)}</strong></div>
        <div><span>Differenza</span><strong class="smart-delta is-${esc(row.comparable ? smartSign(row.deltaTokens) : 'missing')}">${fmtSmartNumber(row.deltaTokens, true)}</strong></div>
        <div><span>Riduzione</span><strong>${fmtSmartPct(smartRowReductionPct(row))}</strong></div>
        <div><span>Token esterni</span><strong>${fmtNum(row.externalTokens)}</strong></div>
      </div>
    </section>
    <section class="card review-detail-section">
      <h3>Costi per valuta</h3>
      ${costs.length ? `<div class="table-wrap"><table><thead><tr><th scope="col">Valuta</th><th scope="col" class="num">OpenAI</th><th scope="col" class="num">Esterno</th><th scope="col" class="num">Riferimento</th><th scope="col">Completezza</th></tr></thead><tbody>${costs.map(([code, value]) => `<tr><td>${esc(code)}</td><td class="num">${esc(formatSmartMoney(value?.observedOpenAi, code))}</td><td class="num">${esc(formatSmartMoney(value?.external, code))}</td><td class="num">${esc(formatSmartMoney(value?.referenceOpenAi, code))}</td><td>${value?.complete ? 'Completa' : 'N/D su voci mancanti'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">N/D · nessun prezzo registrato per questa decisione.</p>'}
    </section>
  `
  if (!dialog.open) {
    if (typeof dialog.showModal === 'function') dialog.showModal()
    else dialog.setAttribute('open', '')
  }
  el('btnCloseSmartDetail')?.focus()
}

function bindSmartStaticActions() {
  el('smartRetry')?.addEventListener('click', () => loadSmartView(++state.smart.seq))
  el('smartResetEmpty')?.addEventListener('click', () => {
    resetSmartFilters()
    loadSmartView(++state.smart.seq)
  })
  el('smartOpenDemo')?.addEventListener('click', () => {
    state.demo = true
    const toggle = el('demoModeToggle')
    if (toggle) toggle.checked = true
    resetSmartFilters()
    loadCurrentView()
  })
}

function bindSmartEvents(projection) {
  const form = el('smartFilterForm')
  const isCurrentSmart = () => state.view === 'smart'
  if (form) {
    form.addEventListener('submit', event => {
      event.preventDefault()
      readSmartFilters()
      loadSmartView(++state.smart.seq)
    })
  }
  for (const id of ['smartProject', 'smartSetup', 'smartCategory']) {
    el(id)?.addEventListener('change', () => {
      if (!isCurrentSmart()) return
      readSmartFilters()
      loadSmartView(++state.smart.seq)
    })
  }
  el('smartConversation')?.addEventListener('change', event => {
    if (!isCurrentSmart()) return
    state.smart.filters.conversation = event.target.value || ''
    state.smart.page = 1
    renderSmartView(state.smart.projection)
  })
  el('smartReset')?.addEventListener('click', () => {
    resetSmartFilters()
    loadSmartView(++state.smart.seq)
  })
  for (const button of el('content').querySelectorAll('[data-smart-question]')) {
    button.addEventListener('click', () => {
      state.smart.filters.category = button.getAttribute('data-smart-question') || ''
      state.smart.filters.conversation = ''
      state.smart.page = 1
      loadSmartView(++state.smart.seq)
    })
  }
  for (const button of el('content').querySelectorAll('[data-smart-export]')) {
    button.addEventListener('click', () => downloadSmartExport(button.getAttribute('data-smart-export')))
  }
  el('smartPrev')?.addEventListener('click', () => {
    state.smart.page = Math.max(1, state.smart.page - 1)
    state.smart.focusAfterRender = 'smartPrev'
    renderSmartView(state.smart.projection)
  })
  el('smartNext')?.addEventListener('click', () => {
    state.smart.page += 1
    state.smart.focusAfterRender = 'smartNext'
    renderSmartView(state.smart.projection)
  })
  for (const button of el('content').querySelectorAll('#smartClearConversation')) {
    button.addEventListener('click', () => {
      state.smart.filters.conversation = ''
      state.smart.page = 1
      renderSmartView(state.smart.projection)
    })
  }
  for (const button of el('content').querySelectorAll('[data-smart-detail]')) {
    button.addEventListener('click', () => openSmartDetail(
      button.getAttribute('data-smart-detail'),
      button.getAttribute('data-smart-project-key') || null,
      button.getAttribute('data-smart-project-ref') || null,
      button
    ))
  }
  for (const button of el('content').querySelectorAll('[data-tip-toggle]')) {
    button.addEventListener('click', event => {
      event.stopPropagation()
      const open = button.getAttribute('aria-expanded') === 'true'
      closeSmartTips(button)
      button.setAttribute('aria-expanded', open ? 'false' : 'true')
      button.removeAttribute('data-dismissed')
    })
    button.addEventListener('focus', () => button.removeAttribute('data-dismissed'))
    button.addEventListener('blur', () => button.removeAttribute('data-dismissed'))
  }
  bindSmartStaticActions()
  if (state.smart.focusAfterRender) {
    const focusId = state.smart.focusAfterRender
    state.smart.focusAfterRender = null
    const target = el(focusId)
    if (target && !target.disabled) target.focus()
  }
}

async function fetchEmbeddedSmartProjection() {
  if (state.demo) {
    state.demoData ||= await apiGet('/api/demo')
    return smartDemoProjection(state.demoData)
  }
  try {
    const q = smartQueryParams({ includeViewFilters: false }).toString()
    const payload = await apiGet(`/api/analytics/smart${q ? `?${q}` : ''}`)
    return isSmartProjection(payload) ? payload : null
  } catch {
    return null
  }
}

async function loadSmartView(seq = ++state.smart.seq) {
  const current = () => seq === state.smart.seq && state.view === 'smart'
  renderSmartLoading()
  try {
    let projection = null
    if (state.demo) {
      state.demoData ||= await apiGet('/api/demo')
      await loadSmartProjects()
      const demoProjection = smartDemoProjection(state.demoData)
      projection = demoProjection
        ? demoProjectionForFilters(demoProjection)
        : emptySmartProjection(null)
    } else {
      const [payload] = await Promise.all([
        apiGet(`/api/analytics/smart?${smartQueryParams().toString()}`),
        loadSmartProjects(),
      ])
      projection = payload
    }
    if (!current()) return
    if (!isSmartProjection(projection)) throw new Error('Risposta Smart non valida')
    state.smart.projection = projection
    if (state.smart.filters.conversation) {
      const exists = projection.rows.some(row => (
        state.smart.filters.conversation === '__unattributed__'
          ? row.conversationRef === null
          : row.conversationRef === state.smart.filters.conversation
      ))
      if (!exists) state.smart.filters.conversation = ''
    }
    renderSmartView(projection)
  } catch (err) {
    if (!current()) return
    renderSmartError(err)
  }
}

function renderRecommendations(data) {
  const items = data.items || []
  const isInsufficient = r => r.kind === 'insufficient_data' || (!r.actionable && /dati insufficienti/i.test(String(r.summary || '')))
  const actionable = items.filter(r => !isInsufficient(r))
  const insufficient = items.filter(r => isInsufficient(r))
  const renderCard = r => `
      <article class="card rec-card ${esc(r.severity)}">
        <div>
          <span class="badge ${r.severity === 'warning' ? 'badge-warn' : r.severity === 'suggestion' ? 'badge-ok' : 'badge-info'}">${esc(r.kind)}</span>
          <strong> ${esc(r.title)}</strong>
        </div>
        <p>${esc(r.summary)}</p>
        <div class="muted">${esc((r.limits || []).join(' · '))}</div>
        ${r.actionable && !state.demo ? `<div><button class="btn" data-sim-rec="${esc(r.id)}" type="button">Simula (sola lettura)</button></div>` : ''}
      </article>`
  el('content').innerHTML = `
    <section class="card">
      <h2>Suggerimenti statistici locali</h2>
      <p class="muted">Generati con regole deterministiche (chiamate LLM: ${fmtNum(data.llmCalls || 0)} · soglia minima campioni: ${fmtNum(data.minSamples)} · ${fmtNum(actionable.length)} azionabili · ${fmtNum(insufficient.length)} sotto soglia).</p>
    </section>
    ${actionable.length
      ? actionable.map(renderCard).join('')
      : `<section class="card muted">${insufficient.length
          ? `Nessun suggerimento azionabile al momento: nessuna combinazione ha ancora raggiunto la soglia minima di ${fmtNum(data.minSamples)} campioni.`
          : 'Nessun suggerimento disponibile per il periodo selezionato.'}</section>`}
    ${insufficient.length ? `
      <details class="card rec-insufficient-details">
        <summary>Combinazioni ancora sotto soglia minima (${fmtNum(insufficient.length)} combinazioni · min ${fmtNum(data.minSamples)} campioni)</summary>
        <div class="rec-insufficient-list">${insufficient.map(renderCard).join('')}</div>
      </details>` : ''}
  `
  for (const btn of el('content').querySelectorAll('[data-sim-rec]')) {
    btn.addEventListener('click', async () => {
      try {
        const res = await apiPost(`/api/recommendations/simulate?${queryParams()}`, {
          id: btn.getAttribute('data-sim-rec'),
          days: state.days === 'today' ? 'today' : (state.days ? Number(state.days) : null),
          scope: state.scope || 'global',
          projectId: state.projectId || null,
          mode: state.recMode || null,
        })
        showToast(res.note || 'Simulazione completata.')
      } catch (err) {
        showToast('Errore: ' + err.message)
      }
    })
  }
}

function renderSettings(data) {
  syncBaselineSelect(data?.baselines)
  const s = data.settings || { sources: {} }
  const pricingJson = JSON.stringify(data.pricing || { version: 1, currency: 'USD', versions: [] }, null, 2)
  el('content').innerHTML = `
    <section class="card">
      <h2>Fonti e raccolta locale</h2>
      ${state.demo ? '<p class="badge badge-warn">Modalità Demo in sola lettura: le modifiche sono disabilitate.</p>' : ''}
      <div class="settings-row">
        <div><strong>Raccolta analytics attiva</strong><div class="muted">Sospendere interrompe i nuovi import senza eliminare lo storico esistente.</div></div>
        <input type="checkbox" id="setEnabled" ${s.enabled ? 'checked' : ''} />
      </div>
      <div class="settings-row">
        <div><strong>Codex Orchestrator (locale + globale)</strong><div class="muted">Metadati run, tentativi, eventi e voti senza commenti liberi.</div></div>
        <input type="checkbox" id="srcOrch" ${s.sources?.orchestrator ? 'checked' : ''} />
      </div>
      <div class="settings-row">
        <div><strong>Smart Delegation (opt-in)</strong><div class="muted">Registra hook, piani e deleghe per chat senza prompt. Disattivare la raccolta conserva lo storico e lascia invariata la delega.</div></div>
        <input type="checkbox" id="srcSmart" ${s.sources?.smart ? 'checked' : ''} />
      </div>
      <div class="settings-row">
        <div><strong>Codex nativo (opt-in)</strong><div class="muted">Lettura in sola lettura di state_5.sqlite e rollout JSONL (allowlist chiusa, zero prompt).</div></div>
        <input type="checkbox" id="srcCodex" ${s.sources?.codexNative ? 'checked' : ''} />
      </div>
      <div class="settings-row">
        <div><strong>Codex Router (opt-in)</strong><div class="muted">Lettura in sola lettura di usage-events.jsonl e cache-requests.jsonl (non attribuiti a chat).</div></div>
        <input type="checkbox" id="srcRouter" ${s.sources?.codexRouter ? 'checked' : ''} />
      </div>
      <div style="margin-top:12px">
        <button id="btnSaveSettings" class="btn btn-primary" type="button"${state.demo ? ' disabled aria-disabled="true"' : ''}>Salva preferenze fonti</button>
      </div>
    </section>

    <section class="card">
      <h2>Listini prezzi (pricing.json)</h2>
      <p class="muted">Definisci tariffe verificate per 1M token. I modelli senza listino restano N/D.</p>
      <textarea id="pricingEditor" rows="10" style="width:100%" class="mono">${esc(pricingJson)}</textarea>
      <div class="row-actions" style="margin-top:10px">
        <button id="btnSavePricing" class="btn" type="button"${state.demo ? ' disabled aria-disabled="true"' : ''}>Salva listini</button>
        <button id="btnSyncOpenRouterPricing" class="btn btn-primary" type="button"${state.demo ? ' disabled aria-disabled="true"' : ''}>↻ Aggiorna listini da OpenRouter</button>
      </div>
    </section>

    <section class="card">
      <h2>Cancellazione selettiva</h2>
      <p class="muted">La cancellazione inserisce marcatori minimi (tombstone) per evitare la reimportazione. I registri originali di Codex e del Router non vengono mai eliminati.</p>
      <button id="btnPurgeAll" class="btn btn-danger" type="button"${state.demo ? ' disabled aria-disabled="true"' : ''}>Elimina tutti i dati analytics locali</button>
    </section>
  `
  el('btnSaveSettings').addEventListener('click', async () => {
    if (state.demo) return showToast('Modalità Demo: nessuna modifica applicata ai dati reali.')
    try {
      await apiPost('/api/settings', {
        enabled: el('setEnabled').checked,
        sources: {
          orchestrator: el('srcOrch').checked,
          smart: el('srcSmart').checked,
          codexNative: el('srcCodex').checked,
          codexRouter: el('srcRouter').checked,
        },
      })
      showToast('Impostazioni fonti salvate.')
    } catch (err) {
      showToast('Errore: ' + err.message)
    }
  })
  el('btnSavePricing').addEventListener('click', async () => {
    if (state.demo) return showToast('Modalità Demo: nessuna modifica applicata ai listini reali.')
    try {
      const parsed = JSON.parse(el('pricingEditor').value)
      await apiPost('/api/pricing', parsed)
      apiGet('/api/settings').then(d => syncBaselineSelect(d?.baselines)).catch(() => {})
      showToast('Listini prezzi salvati.')
    } catch (err) {
      showToast('JSON listini non valido: ' + err.message)
    }
  })
  el('btnSavePricing').addEventListener('keydown', () => {})
  el('btnSyncOpenRouterPricing').addEventListener('click', async () => {
    if (state.demo) return showToast('Modalità Demo: nessuna modifica applicata ai listini reali.')
    const btn = el('btnSyncOpenRouterPricing')
    btn.disabled = true
    try {
      const res = await apiPost('/api/pricing/sync-openrouter', {})
      if (res?.pricing) {
        el('pricingEditor').value = JSON.stringify(res.pricing, null, 2)
      }
      apiGet('/api/settings').then(d => syncBaselineSelect(d?.baselines)).catch(() => {})
      const unmatched = Array.isArray(res?.unmatchedModels) ? res.unmatchedModels.length : 0
      showToast(`Listini aggiornati da OpenRouter (${res?.updatedCount ?? 0} modelli${unmatched ? `, ${unmatched} senza listino pubblico` : ''}).`)
    } catch (err) {
      showToast('Errore sync OpenRouter: ' + err.message)
    } finally {
      btn.disabled = false
    }
  })
  el('btnPurgeAll').addEventListener('click', async () => {
    if (state.demo) return showToast('Modalità Demo: nessuna eliminazione eseguita sui dati reali.')
    if (!confirm('Eliminare definitivamente tutti i dati nel database analytics locale?')) return
    try {
      await apiPost('/api/delete', { all: true })
      showToast('Database analytics svuotato.')
    } catch (err) {
      showToast('Errore: ' + err.message)
    }
  })
}

/* Review Loop: lettura in sola lettura di /api/reviews e /api/reviews/:id. */
const REVIEW_STATES = [
  'draft', 'working', 'testing', 'reviewing', 'triage', 'fixing', 'final_check',
  'paused', 'accepted', 'cancelled', 'incomplete', 'unknown',
]
const REVIEW_TERMINAL = new Set(['accepted', 'cancelled', 'incomplete'])
const REVIEW_STATE_INFO = {
  draft: { label: 'Bozza', tone: 'badge-info' },
  working: { label: 'In lavorazione', tone: 'badge-info' },
  testing: { label: 'In test', tone: 'badge-info' },
  reviewing: { label: 'In revisione', tone: 'badge-info' },
  triage: { label: 'In triage', tone: 'badge-info' },
  fixing: { label: 'In correzione', tone: 'badge-info' },
  final_check: { label: 'Verifica finale', tone: 'badge-info' },
  paused: { label: 'Sospesa', tone: 'badge-warn' },
  accepted: { label: 'Accettata', tone: 'badge-ok' },
  cancelled: { label: 'Annullata', tone: 'badge-neutral' },
  incomplete: { label: 'Incompleta', tone: 'badge-warn' },
  unknown: { label: 'Sconosciuta', tone: 'badge-err' },
}
const REVIEW_QUALITY_INFO = {
  complete: { label: 'Completa', tone: 'badge-ok' },
  partial: { label: 'Parziale', tone: 'badge-warn' },
  gap: { label: 'Con buchi', tone: 'badge-err' },
  invalid: { label: 'Non valida', tone: 'badge-err' },
}
const REVIEW_REASON_LABELS = {
  verified: 'Verificato',
  unknown_cost: 'Costo sconosciuto',
  unknown_usage: 'Consumo sconosciuto',
  budget: 'Budget',
  user_stop: 'Arresto richiesto dall’utente',
  cancelled: 'Annullata',
  same_test_failed: 'Stesso test fallito',
  diagnosis_required: 'Diagnosi richiesta',
  architectural_diagnosis_required: 'Diagnosi architetturale richiesta',
  stalled_stop: 'Stallo',
  routes_exhausted: 'Rotte esaurite',
  round_limit: 'Limite round',
  max_rounds: 'Limite round',
  fix_pass_limit: 'Limite passaggi',
  finding_attempt_limit: 'Limite tentativi',
  retry_limit: 'Limite tentativi di review',
  review_retry_limit: 'Limite tentativi di review',
  invalid_report: 'Report non valido',
  missing_coverage: 'Copertura mancante',
  missing_proof: 'Prova mancante',
  version_changed: 'Versione modificata',
  pause_budget: 'Budget sospeso',
  duplicate: 'Duplicato',
  invalid: 'Non valido',
  out_of_scope: 'Fuori perimetro',
  non_blocking_finding: 'Rilievo non bloccante',
  auto_fix_disabled: 'Correzione automatica disattivata',
  review_loop_disabled: 'Review Loop disattivato',
  audit_read_only: 'Audit in sola lettura',
  worker_start_limit: 'Limite avvii worker',
  monetary_budget_unverifiable: 'Budget monetario non verificabile',
  insufficient_budget: 'Budget insufficiente',
}
const REVIEW_CLASS_LABELS = {
  first_seen: 'Prima osservazione',
  unresolved: 'Non risolto',
  verified_fixed: 'Verificato risolto',
  late_missed: 'Omissione dimostrata',
  new_evidence: 'Nuova prova',
  introduced: 'Regressione introdotta',
  reopened: 'Riaperto',
  duplicate: 'Duplicato',
  invalid: 'Non valido',
  out_of_scope: 'Fuori perimetro',
  blocked: 'Bloccato',
  flaky: 'Instabile',
  pending: 'In attesa di verifica',
}
const REVIEW_LATE_LABELS = {
  late_missed: 'Omissione dimostrata',
  new_evidence: 'Nuova prova',
  introduced: 'Regressione introdotta',
  unknown: 'Causa ignota',
}
const REVIEW_PHASE_LABELS = {
  development: 'Sviluppo',
  test: 'Test',
  review: 'Review',
  fix: 'Correzione',
  supervision: 'Supervisione',
  residual: 'Residui',
}
const REVIEW_DIMENSION_KEYS = ['role', 'category', 'provider', 'model', 'effort']
const REVIEW_EXPORT_ENDPOINTS = {
  'reviews.csv': '/api/export/reviews.csv',
  'review-findings.csv': '/api/export/review-findings.csv',
  'reviews.json': '/api/export/reviews.json',
}

function reviewRatioPct(ratio) {
  if (!ratio || ratio.value === null || ratio.value === undefined) return 'N/D'
  const value = Number(ratio.value)
  return Number.isFinite(value) ? fmtPct(value * 100) : 'N/D'
}

function reviewFractionPct(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return 'N/D'
  return fmtPct(Number(value) * 100)
}

function reviewRatioDetail(ratio) {
  if (!ratio) return 'N/D'
  return `${fmtNum(ratio.numerator ?? 0)}/${fmtNum(ratio.denominator ?? 0)}`
}

function reviewShortId(value, length = 12) {
  const text = value === null || value === undefined ? '' : String(value)
  if (!text) return 'N/D'
  return text.length > length ? `${text.slice(0, length)}…` : text
}

function reviewDate(value) {
  if (!value) return 'N/D'
  const time = Date.parse(value)
  if (!Number.isFinite(time)) return String(value)
  try {
    return new Intl.DateTimeFormat('it-IT', {
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(new Date(time))
  } catch {
    return new Date(time).toISOString()
  }
}

function reviewDuration(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(Number(ms)) || Number(ms) < 0) return 'N/D'
  const totalSeconds = Math.round(Number(ms) / 1000)
  if (totalSeconds < 60) return `${fmtNum(totalSeconds)} s`
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  if (minutes < 60) return `${fmtNum(minutes)} min ${fmtNum(seconds)} s`
  const hours = Math.floor(minutes / 60)
  const remMinutes = minutes % 60
  if (hours < 48) return `${fmtNum(hours)} h ${fmtNum(remMinutes)} min`
  const days = Math.floor(hours / 24)
  const remHours = hours % 24
  return `${fmtNum(days)} g ${fmtNum(remHours)} h`
}

function reviewStateBadge(code, trusted = true) {
  const info = REVIEW_STATE_INFO[code] || { label: code || 'N/D', tone: 'badge-neutral' }
  const safeCode = code || 'unknown'
  return `<span class="badge ${info.tone}" data-review-state="${esc(safeCode)}">${esc(info.label)} <span class="badge-code">${esc(safeCode)}</span></span>${trusted === false ? ' <span class="badge badge-err">Dati non affidabili</span>' : ''}`
}

function reviewQualityBadge(code) {
  if (!code) return '<span class="badge badge-neutral">N/D</span>'
  const info = REVIEW_QUALITY_INFO[code] || { label: code, tone: 'badge-warn' }
  return `<span class="badge ${info.tone}" data-review-quality="${esc(code)}">${esc(info.label)} <span class="badge-code">${esc(code)}</span></span>`
}

function reviewReasonHtml(code) {
  if (!code) return '<span class="muted">N/D</span>'
  const label = REVIEW_REASON_LABELS[code]
  if (!label) return `<span class="mono">${esc(code)}</span>`
  return `${esc(label)} <span class="muted mono">(${esc(code)})</span>`
}

function reviewPhaseHtml(code) {
  if (!code) return '<span class="muted">N/D</span>'
  const label = REVIEW_PHASE_LABELS[code]
  if (!label) return `<span class="mono">${esc(code)}</span>`
  return `${esc(label)} <span class="muted mono">(${esc(code)})</span>`
}

function reviewClassificationBadge(code) {
  const tone = {
    verified_fixed: 'badge-ok',
    unresolved: 'badge-warn',
    pending: 'badge-info',
    late_missed: 'badge-warn',
    new_evidence: 'badge-info',
    introduced: 'badge-err',
    reopened: 'badge-warn',
    invalid: 'badge-neutral',
    out_of_scope: 'badge-neutral',
    duplicate: 'badge-neutral',
  }[code] || 'badge-info'
  const label = REVIEW_CLASS_LABELS[code] || code || 'N/D'
  return `<span class="badge ${tone}">${esc(label)}${label !== code && code ? ` <span class="badge-code">${esc(code)}</span>` : ''}</span>`
}

function reviewCostLines(costs, includeCoverage = false) {
  if (!Array.isArray(costs) || !costs.length) return '<span class="muted">N/D</span>'
  return `<div class="cost-lines">${costs.map(cost => {
    const currency = typeof cost?.currency === 'string' && cost.currency ? cost.currency : ''
    const observed = cost?.observed
    const amount = currency && observed !== null && observed !== undefined && Number.isFinite(Number(observed))
      ? esc(formatMoney(observed, currency))
      : 'N/D'
    const tokens = cost?.tokens !== null && cost?.tokens !== undefined && Number.isFinite(Number(cost.tokens))
      ? `${fmtNum(cost.tokens)} token`
      : 'token N/D'
    const coverage = includeCoverage && cost?.coverage !== null && cost?.coverage !== undefined
      ? ` · copertura ${reviewFractionPct(cost.coverage)}`
      : ''
    const missing = !currency ? ' · valuta mancante' : (amount === 'N/D' ? ` · importo non valorizzato (${esc(currency)})` : '')
    return `<div class="cost-line"><strong>${amount}</strong> <span class="muted">${tokens}${missing}${coverage}</span></div>`
  }).join('')}</div>`
}

function reviewStallIndicators(campaign) {
  const result = []
  const stallReasons = new Set(['stalled_stop', 'diagnosis_required', 'architectural_diagnosis_required', 'same_test_failed'])
  if (campaign.reason && stallReasons.has(campaign.reason)) {
    result.push({
      label: 'Stallo segnalato',
      detail: `Motivo registrato: ${REVIEW_REASON_LABELS[campaign.reason] || campaign.reason}.`,
    })
  }
  const updated = Date.parse(campaign.updatedAt)
  if (!REVIEW_TERMINAL.has(campaign.state) && Number.isFinite(updated)
      && Date.now() - updated > 24 * 60 * 60 * 1000) {
    result.push({
      label: 'Possibile stallo',
      detail: 'Nessun aggiornamento da oltre 24 ore: indicatore temporale della dashboard, non un esito del protocollo.',
    })
  }
  if (!REVIEW_TERMINAL.has(campaign.state) && Number.isFinite(Number(campaign.round))
      && Number.isFinite(Number(campaign.maxRounds)) && campaign.maxRounds > 0
      && campaign.round >= campaign.maxRounds && Number(campaign.openFindings) > 0) {
    result.push({
      label: 'Round esauriti',
      detail: 'Il limite di round è raggiunto con difetti ancora aperti: verificare motivo e residui.',
    })
  }
  return result
}

function reviewStallBadges(campaign) {
  return reviewStallIndicators(campaign)
    .map(item => ` <span class="badge badge-stall has-tip" title="${esc(item.detail)}">${esc(item.label)}</span>`)
    .join('')
}

function reviewProjectOptions(projects, selected) {
  const list = Array.isArray(projects) ? projects.filter(p => p && p.id) : []
  const options = ['<option value="">Tutti i progetti</option>']
  for (const p of list) {
    const label = p.displayName || p.pseudonym || p.id
    options.push(`<option value="${esc(p.id)}"${String(selected) === String(p.id) ? ' selected' : ''}>${esc(label)} — ${esc(p.id)}</option>`)
  }
  if (selected && !list.some(p => String(p.id) === String(selected))) {
    options.push(`<option value="${esc(selected)}" selected>${esc(selected)}</option>`)
  }
  return options.join('')
}

function reviewScopeChips(projects) {
  const f = state.review.filters
  const chips = []
  const project = (projects || []).find(p => String(p?.id) === String(f.projectId))
  if (f.projectId) {
    const label = project?.displayName || project?.pseudonym || reviewShortId(f.projectId, 18)
    chips.push({ key: 'projectId', text: `Progetto: ${label}`, title: f.projectId })
  }
  if (f.threadId) chips.push({ key: 'threadId', text: `Chat: ${reviewShortId(f.threadId, 18)}`, title: f.threadId })
  if (f.runId) chips.push({ key: 'runId', text: `Task Unit: ${reviewShortId(f.runId, 18)}`, title: f.runId })
  if (f.campaignId) chips.push({ key: 'campaignId', text: `Campagna: ${reviewShortId(f.campaignId, 24)}`, title: f.campaignId })
  if (!chips.length) return ''
  return `<div class="review-scope-chips" id="reviewActiveScopes" aria-label="Collegamenti attivi">
    ${chips.map(chip => `<span class="scope-chip" title="${esc(chip.title)}">${esc(chip.text)} <button type="button" class="chip-clear" data-review-clear-scope="${esc(chip.key)}" aria-label="Rimuovi ${esc(chip.text)}">×</button></span>`).join('')}
  </div>`
}

function reviewFiltersHtml(projects) {
  const f = state.review.filters
  const selected = value => String(f.state) === value ? ' selected' : ''
  const pageSizes = [10, 25, 50, 100]
  return `
    <form id="reviewFilterForm" class="review-filter-form" aria-label="Filtri Review Loop">
      <div class="review-filter-grid">
        <label for="reviewProject">Progetto
          <select id="reviewProject" name="projectId">${reviewProjectOptions(projects, f.projectId)}</select>
        </label>
        <label for="reviewCampaign">Campagna
          <input id="reviewCampaign" name="campaignId" type="text" value="${esc(f.campaignId)}" placeholder="ID campagna" autocomplete="off" />
        </label>
        <label for="reviewState">Stato
          <select id="reviewState" name="state">
            <option value="">Tutti gli stati</option>
            ${REVIEW_STATES.map(code => {
              const label = REVIEW_STATE_INFO[code]?.label || code
              return `<option value="${esc(code)}"${selected(code)}>${esc(label)} (${esc(code)})</option>`
            }).join('')}
          </select>
        </label>
        <label for="reviewSeverity">Severità
          <select id="reviewSeverity" name="severity">
            <option value="">Tutte le severità</option>
            ${['P0', 'P1', 'P2', 'P3'].map(code => `<option value="${code}"${String(f.severity) === code ? ' selected' : ''}>${code}</option>`).join('')}
          </select>
        </label>
        <label for="reviewRole">Ruolo
          <input id="reviewRole" name="role" type="text" value="${esc(f.role)}" placeholder="es. review" autocomplete="off" />
        </label>
        <label for="reviewCategory">Categoria
          <input id="reviewCategory" name="category" type="text" value="${esc(f.category)}" placeholder="es. coding" autocomplete="off" />
        </label>
        <label for="reviewProvider">Provider
          <input id="reviewProvider" name="provider" type="text" value="${esc(f.provider)}" placeholder="es. openai" autocomplete="off" />
        </label>
        <label for="reviewModel">Modello
          <input id="reviewModel" name="model" type="text" value="${esc(f.model)}" placeholder="es. gpt-6.3-sol" autocomplete="off" />
        </label>
        <label for="reviewEffort">Effort
          <input id="reviewEffort" name="effort" type="text" value="${esc(f.effort)}" placeholder="es. medium" autocomplete="off" />
        </label>
        <label for="reviewFrom">Dal
          <input id="reviewFrom" name="from" type="date" value="${esc(f.from)}" />
        </label>
        <label for="reviewTo">Al
          <input id="reviewTo" name="to" type="date" value="${esc(f.to)}" />
        </label>
        <label for="reviewPageSize">Righe per pagina
          <select id="reviewPageSize" name="pageSize">
            ${pageSizes.map(size => `<option value="${size}"${Number(f.pageSize) === size ? ' selected' : ''}>${size}</option>`).join('')}
          </select>
        </label>
      </div>
      <div class="review-filter-actions">
        <button id="reviewApply" class="btn btn-primary" type="submit">Applica filtri</button>
        <button id="reviewReset" class="btn" type="button">Azzera filtri</button>
      </div>
    </form>
  `
}

function countActiveReviewFilters() {
  const f = state.review.filters
  const keys = ['projectId', 'campaignId', 'state', 'severity', 'role', 'category', 'provider', 'model', 'effort', 'from', 'to', 'threadId', 'runId']
  return keys.filter(k => Boolean(String(f[k] || '').trim())).length
}

function reviewCoverageDetailText(c) {
  const d = c?.coverageDetail
  if (!d) return ''
  const linked = Number(d.linkedRuns) || 0
  const full = Number(d.fullyCostedRuns) || 0
  const missingWorker = Number(d.runsWithoutWorkerTelemetry) || 0
  if (linked === 0) return 'nessun run collegato'
  if (full === linked) return `${fmtNum(full)}/${fmtNum(linked)} run completi`
  if (missingWorker > 0) return `${fmtNum(full)}/${fmtNum(linked)} run completi · telemetria worker assente`
  return `${fmtNum(full)}/${fmtNum(linked)} run completi`
}

function reviewLateBreakdown(lateItems) {
  const counts = { late_missed: 0, new_evidence: 0, introduced: 0, unknown: 0 }
  for (const item of lateItems || []) {
    const cause = Object.hasOwn(counts, item?.lateCause) ? item.lateCause : 'unknown'
    counts[cause]++
  }
  return `Omissione dimostrata: ${fmtNum(counts.late_missed)} · Nuova prova: ${fmtNum(counts.new_evidence)} · Regressione introdotta: ${fmtNum(counts.introduced)} · Causa ignota: ${fmtNum(counts.unknown)}`
}

function reviewKpisHtml(report) {
  const k = report.kpis || {}
  const acceptance = k.acceptance || { numerator: 0, denominator: 0, value: null }
  const firstFix = k.firstFix || { numerator: 0, denominator: 0, value: null }
  const completeness = k.completeness || { numerator: 0, denominator: 0, value: null }
  const precision = k.precision || { numerator: 0, denominator: 0, value: null }
  const persistence = k.persistence || { numerator: 0, denominator: 0, value: null }
  const lateItems = Array.isArray(k.late) ? k.late : []
  const costPerAccepted = (Array.isArray(k.costs) ? k.costs : []).map(cost => {
    const currency = cost?.currency
    if (!currency || cost?.costPerAccepted === null || cost?.costPerAccepted === undefined
        || !Number.isFinite(Number(cost.costPerAccepted))) return 'N/D'
    return esc(formatMoney(cost.costPerAccepted, currency))
  }).join(' · ') || 'N/D'
  return `<div class="kpi-grid review-kpi-grid" id="reviewKpis" aria-label="KPI Review Loop">
    <div class="card kpi-card" data-kpi="acceptance">
      <div class="kpi-label has-tip" title="Campagne accettate / campagne chiuse. Le campagne annullate sono escluse dal denominatore.">Accettazione</div>
      <div class="kpi-value">${reviewRatioPct(acceptance)}</div>
      <div class="kpi-sub">${reviewRatioDetail(acceptance)} chiuse · annullate ${fmtNum(k.cancelled)} · sospese ${fmtNum(k.paused)} · sconosciute ${fmtNum(k.unknown)}</div>
    </div>
    <div class="card kpi-card" data-kpi="firstFix">
      <div class="kpi-label has-tip" title="ID chiusi alla prima verifica senza riapertura entro fine campagna / ID con prima verifica conclusiva.">Successo al primo intervento</div>
      <div class="kpi-value">${reviewRatioPct(firstFix)}</div>
      <div class="kpi-sub">${reviewRatioDetail(firstFix)} verificati al primo intervento</div>
    </div>
    <div class="card kpi-card" data-kpi="completeness">
      <div class="kpi-label has-tip" title="Difetti validi rilevabili in R1 e trovati in R1 / tutti i difetti validi dimostrati rilevabili in R1.">Completezza iniziale reviewer</div>
      <div class="kpi-value">${reviewRatioPct(completeness)}</div>
      <div class="kpi-sub">${reviewRatioDetail(completeness)} rilevati in R1${k.provisional ? ' · stima provvisoria' : ''}</div>
    </div>
    <div class="card kpi-card" data-kpi="precision">
      <div class="kpi-label has-tip" title="Confermati / (confermati + respinti con prova). Pendenti e duplicati sono esclusi.">Precisione reviewer</div>
      <div class="kpi-value">${reviewRatioPct(precision)}</div>
      <div class="kpi-sub">${reviewRatioDetail(precision)} confermati + respinti con prova</div>
    </div>
    <div class="card kpi-card" data-kpi="persistence">
      <div class="kpi-label has-tip" title="Verifiche fallite sullo stesso ID / interventi verificati.">Persistenza</div>
      <div class="kpi-value">${reviewRatioPct(persistence)}</div>
      <div class="kpi-sub">${reviewRatioDetail(persistence)} interventi verificati</div>
    </div>
    <div class="card kpi-card" data-kpi="findings">
      <div class="kpi-label has-tip" title="Riaperture e difetti la cui prima verifica non è ancora conclusiva.">Riaperture / in attesa</div>
      <div class="kpi-value">${fmtNum(k.reopened)} / ${fmtNum(k.pending)}</div>
      <div class="kpi-sub">riaperti · prima verifica non conclusiva</div>
    </div>
    <div class="card kpi-card" data-kpi="late">
      <div class="kpi-label has-tip" title="Rilievi emersi dopo il primo round, distinti per causa.">Rilievi tardivi</div>
      <div class="kpi-value">${fmtNum(lateItems.length)}</div>
      <div class="kpi-sub">${reviewLateBreakdown(lateItems)}</div>
    </div>
    <div class="card kpi-card" data-kpi="costPerAccepted">
      <div class="kpi-label has-tip" title="Costo osservato delle campagne concluse / campagne accettate valorizzate. Con copertura incompleta il valore è N/D.">Costo per campagna accettata</div>
      <div class="kpi-value money-stack"><span>${costPerAccepted}</span></div>
      <div class="kpi-sub">${k.provisional ? 'Campione provvisorio' : 'Campione chiuso'} · valute separate</div>
    </div>
  </div>`
}

function reviewCostSummaryHtml(report) {
  const k = report.kpis || {}
  const costs = Array.isArray(k.costs) ? k.costs : []
  const phases = Array.isArray(k.phases) ? k.phases : []
  const late = Array.isArray(k.late) ? k.late : []
  const lateGroups = new Map()
  for (const item of late) {
    const cause = Object.hasOwn(REVIEW_LATE_LABELS, item?.lateCause) ? item.lateCause : 'unknown'
    const key = JSON.stringify([cause, item?.severity || 'N/D', item?.round ?? 'N/D'])
    if (!lateGroups.has(key)) lateGroups.set(key, { cause, severity: item?.severity || 'N/D', round: item?.round ?? 'N/D', count: 0 })
    lateGroups.get(key).count++
  }
  return `
    <section class="card" id="reviewCostSummary">
      <h2>Consumi, copertura e qualità dei dati</h2>
      <p class="muted">I filtri selezionano intere campagne e non riducono la spesa per fase. I KPI escludono le campagne non affidabili (qualità incompleta o run mancanti) e mostrano N/D quando il denominatore è assente. Ogni valuta resta separata.</p>
      <div class="grid-2 review-data-grid">
        <div class="table-wrap">
          <table id="reviewCostTable">
            <thead><tr><th>Valuta</th><th class="num">Token</th><th class="num">Costo osservato</th><th class="num">Copertura campagne</th><th class="num">Costo / accettata</th></tr></thead>
            <tbody>
              ${costs.map(cost => {
                const currency = cost?.currency
                const observed = currency && cost?.observed !== null && cost?.observed !== undefined && Number.isFinite(Number(cost.observed))
                  ? esc(formatMoney(cost.observed, currency))
                  : 'N/D'
                const perAccepted = currency && cost?.costPerAccepted !== null && cost?.costPerAccepted !== undefined && Number.isFinite(Number(cost.costPerAccepted))
                  ? esc(formatMoney(cost.costPerAccepted, currency))
                  : 'N/D'
                return `<tr>
                  <td>${currency ? esc(currency) : '<span class="badge badge-warn">valuta mancante</span>'}</td>
                  <td class="num">${fmtNum(cost?.tokens)}</td>
                  <td class="num">${observed}</td>
                  <td class="num">${reviewFractionPct(cost?.coverage)}</td>
                  <td class="num">${perAccepted}</td>
                </tr>`
              }).join('') || '<tr><td colspan="5" class="muted">Nessun importo valorizzato nel campione.</td></tr>'}
            </tbody>
          </table>
        </div>
        <div class="table-wrap">
          <table id="reviewPhaseTable">
            <thead><tr><th>Fase</th><th>Valuta</th><th class="num">Token</th><th class="num">Costo osservato</th></tr></thead>
            <tbody>
              ${phases.map(row => {
                const currency = row?.currency
                const observed = currency && row?.observed !== null && row?.observed !== undefined && Number.isFinite(Number(row.observed))
                  ? esc(formatMoney(row.observed, currency))
                  : 'N/D'
                return `<tr>
                  <td>${reviewPhaseHtml(row?.phase)}</td>
                  <td>${currency ? esc(currency) : '<span class="muted">N/D</span>'}</td>
                  <td class="num">${fmtNum(row?.tokens)}</td>
                  <td class="num">${observed}</td>
                </tr>`
              }).join('') || '<tr><td colspan="4" class="muted">Nessuna ripartizione per fase disponibile.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
      <h3>Rilievi tardivi per causa, severità e round</h3>
      <div class="table-wrap">
        <table id="reviewLateTable">
          <thead><tr><th>Causa</th><th>Severità</th><th class="num">Round</th><th class="num">Conteggio</th></tr></thead>
          <tbody>
            ${[...lateGroups.values()].map(row => `<tr>
              <td>${esc(REVIEW_LATE_LABELS[row.cause] || 'Causa ignota')} <span class="muted mono">(${esc(row.cause)})</span></td>
              <td>${esc(row.severity)}</td>
              <td class="num">${fmtNum(row.round)}</td>
              <td class="num">${fmtNum(row.count)}</td>
            </tr>`).join('') || '<tr><td colspan="4" class="muted">Nessun rilievo tardivo registrato.</td></tr>'}
          </tbody>
        </table>
      </div>
    </section>
  `
}

function reviewEmptyStateHtml(projects, report) {
  const f = state.review.filters
  const hasFilters = ['projectId', 'campaignId', 'state', 'severity', 'role', 'category', 'provider', 'model', 'effort', 'from', 'to', 'threadId', 'runId']
    .some(key => Boolean(f[key]))
  return `<section class="card review-empty" id="reviewEmptyState">
    <h2>${hasFilters ? 'Nessuna campagna corrisponde ai filtri' : 'Nessuna campagna Review Loop disponibile'}</h2>
    <p class="muted">${hasFilters
      ? 'Il campione sintetico o locale non contiene campagne che soddisfano tutti i filtri selezionati.'
      : 'Questa vista mostra solo campagne importate e campagne demo esplicite. Non vengono creati successi fittizi.'}</p>
    ${hasFilters ? '<div class="row-actions"><button class="btn btn-primary" id="reviewEmptyReset" type="button">Azzera filtri</button></div>' : `
      <ol class="review-first-steps">
        <li>Attiva <span class="mono">reviewLoop</span> nella configurazione e completa una campagna con il supervisore.</li>
        <li>Esegui <span class="mono">cxo analytics sync</span> oppure usa il pulsante <strong>Sincronizza</strong> per importare il registro locale.</li>
        <li>Se la campagna è più vecchia dell’intervallo predefinito, imposta <strong>Tutto lo storico</strong> nel filtro temporale superiore o compila <strong>Dal</strong> e <strong>Al</strong>.</li>
        <li>Se Analytics è disattivata, il report operativo della CLI resta disponibile.</li>
      </ol>`}
    <p class="muted">Filtro temporale attuale: ${f.from || f.to ? `${f.from ? `dal ${esc(f.from)}` : ''}${f.to ? ` al ${esc(f.to)}` : ''}` : esc(periodLabel(state.days))}.</p>
  </section>`
}

function reviewCampaignsHtml(report, projects) {
  const campaigns = Array.isArray(report.campaigns) ? report.campaigns : []
  const total = Number.isFinite(Number(report.total)) ? Number(report.total) : campaigns.length
  const pageSize = Math.max(1, Number(report.pageSize) || Number(state.review.filters.pageSize) || 25)
  const page = Math.max(1, Number(report.page) || Number(state.review.filters.page) || 1)
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const hasFilters = ['projectId', 'campaignId', 'state', 'severity', 'role', 'category', 'provider', 'model', 'effort', 'from', 'to', 'threadId', 'runId']
    .some(key => Boolean(state.review.filters[key]))
  if (!campaigns.length && total === 0) {
    return `<section class="card" id="reviewCampaigns">
      <div class="section-head"><h2>Campagne Review Loop</h2><span class="muted" id="reviewSummaryCount">${fmtNum(total)} campagne</span></div>
      ${reviewEmptyStateHtml(projects, report)}
    </section>`
  }
  return `<section class="card" id="reviewCampaigns">
    <div class="section-head">
      <h2>Campagne Review Loop</h2>
      <span class="muted" id="reviewSummaryCount">${fmtNum(total)} campagne · pagina ${fmtNum(page)} di ${fmtNum(totalPages)}${hasFilters ? ' · filtri attivi' : ''}</span>
    </div>
    <div class="table-wrap">
      <table id="reviewCampaignTable">
        <thead><tr>
          <th>Campagna / progetto</th><th>Stato e motivo</th><th class="num">Round</th><th class="num">Difetti aperti</th>
          <th>Costi</th><th class="num has-tip" title="Percentuale di run della campagna con telemetria worker completa e tutti i consumi valorizzati da listino. Se manca la telemetria diretta del worker (es. solo supervisione valorizzata), la copertura resta 0% / Parziale anche con costo parziale visibile.">Copertura costi</th><th>Qualità dati</th><th>Aggiornata</th><th>Azione</th>
        </tr></thead>
        <tbody>
          ${campaigns.map(c => {
            const residual = c.maxRounds !== null && c.maxRounds !== undefined && c.round !== null && c.round !== undefined
              ? fmtNum(Math.max(0, Number(c.maxRounds) - Number(c.round)))
              : 'N/D'
            const covered = c.coverage === null || c.coverage === undefined ? 'N/D' : reviewFractionPct(c.coverage)
            const covDetail = reviewCoverageDetailText(c)
            return `<tr data-campaign-id="${esc(c.campaignId)}">
              <td>
                <strong class="mono review-campaign-id">${esc(c.campaignId)}</strong>
                <div class="muted mono">Progetto ${esc(c.projectId)} · rev. ${fmtNum(c.revision)}</div>
              </td>
              <td>
                ${reviewStateBadge(c.state, c.trusted)}${reviewStallBadges(c)}
                <div class="muted">Motivo: ${reviewReasonHtml(c.reason)}</div>
              </td>
              <td class="num">
                <strong>${fmtNum(c.round)} / ${c.maxRounds === null || c.maxRounds === undefined ? 'N/D' : fmtNum(c.maxRounds)}</strong>
                <div class="muted">residui: ${residual}</div>
              </td>
              <td class="num">
                <strong>${fmtNum(c.openFindings)}</strong>
                <div class="muted">su ${fmtNum((c.findings || []).length)} ticket</div>
              </td>
              <td>${reviewCostLines(c.costs)}</td>
              <td class="num">
                ${covered}
                <div><span class="badge ${c.complete ? 'badge-ok' : 'badge-warn'}">${c.complete ? 'Completa' : 'Parziale'}</span></div>
                ${covDetail ? `<div class="muted">${esc(covDetail)}</div>` : ''}
              </td>
              <td>
                ${reviewQualityBadge(c.quality)}
                <div class="muted">run pendenti: ${fmtNum(c.pendingRuns)}${c.complete ? '' : ' · dati incompleti'}</div>
              </td>
              <td>${reviewDate(c.updatedAt)}<div class="muted">attiva: ${reviewDuration(c.activeMs)} · totale: ${reviewDuration(c.totalMs)}</div></td>
              <td><button class="btn btn-small" type="button" data-review-campaign="${esc(c.campaignId)}" aria-label="Apri dettaglio campagna ${esc(c.campaignId)}">Dettaglio</button></td>
            </tr>`
          }).join('') || '<tr><td colspan="9" class="muted">Nessuna campagna in questa pagina.</td></tr>'}
        </tbody>
      </table>
    </div>
    <div class="review-pagination" id="reviewPagination" aria-label="Paginazione Review Loop">
      <button class="btn btn-small" id="reviewPrev" type="button"${page <= 1 ? ' disabled' : ''}>← Precedente</button>
      <span class="muted" id="reviewPageInfo">Pagina ${fmtNum(page)} di ${fmtNum(totalPages)} · ${fmtNum(total)} campagne${pageSize ? ` · ${fmtNum(pageSize)} per pagina` : ''}</span>
      <button class="btn btn-small" id="reviewNext" type="button"${page >= totalPages ? ' disabled' : ''}>Successiva →</button>
    </div>
  </section>`
}

function renderReviews(report, projects) {
  const activeCount = countActiveReviewFilters()
  const filtersOpen = Boolean(state.review.filtersOpen)
  const toggleLabel = activeCount > 0 ? `Filtri e info (${fmtNum(activeCount)} attivi)` : 'Filtri e info'
  el('content').innerHTML = `
    <div id="reviewView" class="review-view">
      <section class="card review-header-card">
        <div class="section-head">
          <h2>Review Loop</h2>
          <div class="review-toolbar-actions">
            <button class="btn btn-small" id="btnToggleReviewFilters" type="button" aria-expanded="${filtersOpen ? 'true' : 'false'}" aria-controls="reviewFiltersPanel">${esc(toggleLabel)}</button>
            <div class="review-export-actions" aria-label="Esportazioni Review Loop">
              <button class="btn btn-small" id="btnExportReviewsCsv" type="button" data-review-export="reviews.csv">CSV campagne</button>
              <button class="btn btn-small" id="btnExportFindingsCsv" type="button" data-review-export="review-findings.csv">CSV difetti</button>
              <button class="btn btn-small" id="btnExportReviewsJson" type="button" data-review-export="reviews.json">JSON</button>
            </div>
          </div>
        </div>
        ${state.demo ? '<p class="badge badge-warn">Dati sintetici demo: filtri, dettaglio ed export usano solo il campione demo.</p>' : ''}
        ${reviewScopeChips(projects)}
        <div id="reviewFiltersPanel" class="review-filters-panel${filtersOpen ? '' : ' hidden'}">
          <p class="muted">Vista in sola lettura delle campagne importate. Nessuna chiamata a pagamento viene eseguita per calcolare statistiche o aprire questa schermata.</p>
          ${reviewFiltersHtml(projects)}
        </div>
      </section>
      ${reviewKpisHtml(report)}
      ${reviewCostSummaryHtml(report)}
      ${reviewCampaignsHtml(report, projects)}
    </div>
  `
  bindReviewEvents(report)
}

function readReviewForm() {
  const value = id => {
    const node = el(id)
    return node ? String(node.value || '').trim() : ''
  }
  const f = state.review.filters
  f.projectId = value('reviewProject')
  f.campaignId = value('reviewCampaign')
  f.state = value('reviewState')
  f.severity = value('reviewSeverity')
  f.role = value('reviewRole')
  f.category = value('reviewCategory')
  f.provider = value('reviewProvider')
  f.model = value('reviewModel')
  f.effort = value('reviewEffort')
  f.from = value('reviewFrom')
  f.to = value('reviewTo')
  const size = Number(value('reviewPageSize'))
  if ([10, 25, 50, 100].includes(size)) f.pageSize = size
  f.page = 1
}

function resetReviewFilters() {
  const pageSize = state.review.filters.pageSize || 25
  state.review.filters = {
    projectId: '', campaignId: '', state: '', severity: '', role: '', category: '',
    provider: '', model: '', effort: '', from: '', to: '', threadId: '', runId: '',
    page: 1, pageSize,
  }
}

function reviewDateBound(value, endOfDay) {
  if (!value) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `${value}${endOfDay ? 'T23:59:59.999Z' : 'T00:00:00.000Z'}`
  return value
}

function reviewFilterParams({ all = false } = {}) {
  const f = state.review.filters
  const params = new URLSearchParams()
  if (f.from || f.to) {
    if (f.from) params.set('from', reviewDateBound(f.from, false))
    if (f.to) params.set('to', reviewDateBound(f.to, true))
  } else if (state.days) {
    appendDaysParam(params, state.days)
  }
  for (const key of ['projectId', 'campaignId', 'state', 'severity', 'role', 'category', 'provider', 'model', 'effort', 'threadId', 'runId']) {
    const value = String(f[key] || '').trim()
    if (value) params.set(key, value)
  }
  if (!all) {
    params.set('page', String(f.page || 1))
    params.set('pageSize', String(f.pageSize || 25))
  }
  return params
}

function reviewCsvCell(value) {
  if (value === null || value === undefined) return ''
  let text = String(value)
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  if (/[",\r\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`
  return text
}

function reviewDemoCsv(report, findings) {
  const keys = findings
    ? ['campaignId', 'findingId', 'criterionId', 'severity', 'round', 'initial', 'status', 'lateCause', 'reopened', 'attemptCount']
    : ['campaignId', 'projectId', 'state', 'quality', 'pendingRuns', 'startedAt', 'updatedAt', 'reason', 'round',
      'maxRounds', 'openFindings', 'totalMs', 'activeMs', 'campaignCount', 'currency', 'tokens', 'observed', 'coverage', 'complete']
  const rows = (report.campaigns || []).flatMap(c => findings
    ? (c.findings || []).map(finding => ({ ...finding, campaignId: c.campaignId, attemptCount: (finding.attempts || []).length }))
    : ((c.costs || []).length ? c.costs : [{}]).map((cost, index) => ({ ...c, ...cost, campaignCount: index === 0 ? 1 : 0 })))
  return [keys.join(','), ...rows.map(row => keys.map(key => reviewCsvCell(row[key])).join(','))].join('\r\n') + '\r\n'
}

function exportReviewFile(filename) {
  const endpoint = REVIEW_EXPORT_ENDPOINTS[filename]
  if (!endpoint) return
  if (state.demo) {
    const source = state.demoData?.reviews
    const full = filterDemoReviewReport(source, state.review.filters, { all: true })
    const payload = filename === 'reviews.json'
      ? JSON.stringify(full, null, 2)
      : reviewDemoCsv(full, filename === 'review-findings.csv')
    const blob = new Blob([payload], { type: filename.endsWith('.json') ? 'application/json;charset=utf-8' : 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    setTimeout(() => URL.revokeObjectURL(url), 0)
    showToast(`Esportazione demo pronta: ${filename}`)
    return
  }
  const params = reviewFilterParams({ all: true })
  const qs = params.toString()
  window.location.href = `${endpoint}${qs ? `?${qs}` : ''}`
}

function bindReviewEvents(report) {
  const toggleFilters = el('btnToggleReviewFilters')
  const filtersPanel = el('reviewFiltersPanel')
  if (toggleFilters && filtersPanel) {
    toggleFilters.addEventListener('click', () => {
      state.review.filtersOpen = !state.review.filtersOpen
      filtersPanel.classList.toggle('hidden', !state.review.filtersOpen)
      toggleFilters.setAttribute('aria-expanded', state.review.filtersOpen ? 'true' : 'false')
    })
  }
  const form = el('reviewFilterForm')
  if (form) {
    form.addEventListener('submit', event => {
      event.preventDefault()
      readReviewForm()
      loadCurrentView()
    })
  }
  for (const id of ['reviewProject', 'reviewState', 'reviewSeverity', 'reviewPageSize']) {
    const control = el(id)
    if (control) {
      control.addEventListener('change', () => {
        readReviewForm()
        loadCurrentView()
      })
    }
  }
  const reset = el('reviewReset')
  if (reset) {
    reset.addEventListener('click', () => {
      resetReviewFilters()
      loadCurrentView()
    })
  }
  const emptyReset = el('reviewEmptyReset')
  if (emptyReset) {
    emptyReset.addEventListener('click', () => {
      resetReviewFilters()
      loadCurrentView()
    })
  }
  for (const button of el('content').querySelectorAll('[data-review-clear-scope]')) {
    button.addEventListener('click', () => {
      const key = button.getAttribute('data-review-clear-scope')
      if (['projectId', 'campaignId', 'threadId', 'runId'].includes(key)) state.review.filters[key] = ''
      state.review.filters.page = 1
      loadCurrentView()
    })
  }
  for (const button of el('content').querySelectorAll('[data-review-export]')) {
    button.addEventListener('click', () => exportReviewFile(button.getAttribute('data-review-export')))
  }
  for (const button of el('content').querySelectorAll('[data-review-campaign]')) {
    button.addEventListener('click', () => openReviewDetail(button.getAttribute('data-review-campaign'), button))
  }
  const pageSize = Math.max(1, Number(report?.pageSize) || Number(state.review.filters.pageSize) || 25)
  const page = Math.max(1, Number(report?.page) || Number(state.review.filters.page) || 1)
  const totalPages = Math.max(1, Math.ceil((Number(report?.total) || 0) / pageSize))
  const prev = el('reviewPrev')
  if (prev) {
    prev.addEventListener('click', () => {
      state.review.filters.page = Math.max(1, page - 1)
      loadCurrentView()
    })
  }
  const next = el('reviewNext')
  if (next) {
    next.addEventListener('click', () => {
      state.review.filters.page = Math.min(totalPages, page + 1)
      loadCurrentView()
    })
  }
}

function reviewUsageSummary(rows) {
  const list = Array.isArray(rows) ? rows : []
  const costs = {}
  let tokens = null
  for (const row of list) {
    if (row?.tokens !== null && row?.tokens !== undefined && Number.isFinite(Number(row.tokens))) {
      tokens = (tokens || 0) + Number(row.tokens)
    }
    if (row?.currency && row?.cost !== null && row?.cost !== undefined && Number.isFinite(Number(row.cost))) {
      costs[row.currency] = (costs[row.currency] || 0) + Number(row.cost)
    }
  }
  return { tokens, costs, count: list.length }
}

function reviewUsageLine(summary) {
  const tokenText = summary.tokens === null ? 'token N/D' : `${fmtNum(summary.tokens)} token`
  const costText = Object.entries(summary.costs).length
    ? Object.entries(summary.costs).map(([currency, value]) => esc(formatMoney(value, currency))).join(' + ')
    : 'costo N/D'
  return `${tokenText} · ${costText}`
}

function renderReviewDetail(campaign) {
  const c = campaign || {}
  const title = el('reviewDetailTitle')
  if (title) title.innerHTML = `Dettaglio campagna <span class="mono">${esc(c.campaignId || 'N/D')}</span>`
  const titleNode = el('reviewDetailCampaign')
  if (titleNode) titleNode.textContent = c.campaignId || ''
  const budget = c.budget || {}
  const measured = reviewUsageSummary(budget.measured)
  const estimated = reviewUsageSummary(budget.estimated)
  const reserved = reviewUsageSummary(budget.reserved)
  const limits = []
  if (budget.maxTokens !== undefined) limits.push(budget.maxTokens === null ? 'max token N/D' : `max ${fmtCompact(budget.maxTokens)} token`)
  if (budget.maxCost !== undefined) limits.push(budget.maxCost === null
    ? 'max costo N/D'
    : (budget.currency ? `max ${formatMoney(budget.maxCost, budget.currency)}` : 'max costo N/D (valuta assente)'))
  if (budget.maxMinutes !== undefined) limits.push(budget.maxMinutes === null ? 'max durata N/D' : `max ${fmtNum(budget.maxMinutes)} min`)
  const unknownBudget = Number.isFinite(Number(budget.unknown)) ? Number(budget.unknown) : 0
  const rounds = [...(c.rounds || [])].sort((a, b) => Number(a.round) - Number(b.round))
  const findings = Array.isArray(c.findings) ? c.findings : []
  const roles = Array.isArray(c.roles) ? c.roles : []
  const proofs = Array.isArray(c.proofs) ? c.proofs : []
  const phases = Array.isArray(c.phases) ? c.phases : []
  const residual = c.maxRounds !== null && c.maxRounds !== undefined && c.round !== null && c.round !== undefined
    ? fmtNum(Math.max(0, Number(c.maxRounds) - Number(c.round)))
    : 'N/D'
  const body = el('reviewDetailBody')
  if (!body) return
  body.innerHTML = `
    <div class="kpi-grid review-detail-kpis">
      <div class="card kpi-card">
        <div class="kpi-label">Stato e motivo</div>
        <div class="kpi-value review-detail-state">${reviewStateBadge(c.state, c.trusted)}${reviewStallBadges(c)}</div>
        <div class="kpi-sub">Motivo: ${reviewReasonHtml(c.reason)}</div>
      </div>
      <div class="card kpi-card">
        <div class="kpi-label">Round consumati / residui</div>
        <div class="kpi-value">${fmtNum(c.round)} / ${c.maxRounds === null || c.maxRounds === undefined ? 'N/D' : fmtNum(c.maxRounds)}</div>
        <div class="kpi-sub">residui: ${residual}</div>
      </div>
      <div class="card kpi-card">
        <div class="kpi-label">Difetti aperti</div>
        <div class="kpi-value">${fmtNum(c.openFindings)}</div>
        <div class="kpi-sub">su ${fmtNum(findings.length)} ticket registrati</div>
      </div>
      <div class="card kpi-card">
        <div class="kpi-label has-tip" title="Percentuale di run della campagna con telemetria worker completa e tutti i consumi valorizzati da listino. Se manca la telemetria diretta del worker (es. solo supervisione valorizzata), la copertura resta 0% / Parziale anche con costo parziale visibile.">Costo e copertura</div>
        <div class="kpi-value review-detail-cost">${reviewCostLines(c.costs, true)}</div>
        <div class="kpi-sub">Copertura costi: ${reviewFractionPct(c.coverage)} · ${c.complete ? 'completa' : 'parziale'}</div>
        ${reviewCoverageDetailText(c) ? `<div class="kpi-sub">${esc(reviewCoverageDetailText(c))}</div>` : ''}
      </div>
      <div class="card kpi-card">
        <div class="kpi-label">Durata</div>
        <div class="kpi-value review-duration">${reviewDuration(c.activeMs)}</div>
        <div class="kpi-sub">attiva · totale ${reviewDuration(c.totalMs)}</div>
      </div>
      <div class="card kpi-card">
        <div class="kpi-label">Budget e dati mancanti</div>
        <div class="kpi-value review-duration">${unknownBudget > 0 ? `${fmtNum(unknownBudget)} consumi sconosciuti` : 'Nessun consumo sconosciuto'}</div>
        <div class="kpi-sub">${limits.length ? esc(limits.join(' · ')) : 'Limiti budget non presenti nel registro'}</div>
        <div class="kpi-sub">misurati: ${reviewUsageLine(measured)}<br>stimati: ${reviewUsageLine(estimated)}<br>riserve: ${reviewUsageLine(reserved)} (${fmtNum(reserved.count)} voci)</div>
      </div>
    </div>

    <section class="card review-detail-section" id="reviewDetailRounds">
      <h3>Cronologia per round</h3>
      ${rounds.length ? `<div class="round-list">${rounds.map(row => `
        <article class="round-card">
          <h4>Round ${fmtNum(row.round)}</h4>
          <div class="round-counters">
            <span class="badge badge-info">Nuovi <span class="badge-code">${fmtNum(row.new)}</span></span>
            <span class="badge badge-warn">Persistenti <span class="badge-code">${fmtNum(row.persistent)}</span></span>
            <span class="badge badge-ok">Chiusi <span class="badge-code">${fmtNum(row.closed)}</span></span>
            <span class="badge badge-warn">Riaperti <span class="badge-code">${fmtNum(row.reopened)}</span></span>
            <span class="badge badge-warn">Tardivi <span class="badge-code">${fmtNum(row.late)}</span></span>
          </div>
          <div class="round-escalations">
            ${(row.escalations || []).length ? row.escalations.map(e => `<div class="escalation-line">Escalation <span class="mono">${esc(e.findingId || 'N/D')}</span>: L${fmtNum(e.fromLevel)} → L${fmtNum(e.toLevel)} · ${reviewReasonHtml(e.reason)}</div>`).join('') : '<span class="muted">Nessuna escalation registrata in questo round.</span>'}
          </div>
        </article>`).join('')}</div>` : '<p class="muted">Nessun round registrato nel registro della campagna.</p>'}
    </section>

    <section class="card review-detail-section" id="reviewDetailFindings">
      <h3>Ticket e controprove</h3>
      ${findings.length ? findings.map(f => {
        const attempts = Array.isArray(f.attempts) ? f.attempts : []
        return `<article class="ticket-card" data-finding-id="${esc(f.findingId)}">
          <div class="ticket-head">
            <strong class="mono">${esc(f.findingId || 'N/D')}</strong>
            <span class="badge badge-info">${esc(f.severity || 'N/D')}</span>
            ${reviewClassificationBadge(f.status)}
            ${f.reopened ? '<span class="badge badge-warn">Riaperto</span>' : ''}
            ${f.lateCause ? `<span class="badge badge-warn">Tardivo: ${esc(REVIEW_LATE_LABELS[f.lateCause] || 'Causa ignota')}</span>` : ''}
          </div>
          <p class="ticket-meta">Criterio: <span class="mono">${esc(f.criterionId || 'N/D')}</span> · Round iniziale: ${fmtNum(f.round)} · Classificazione iniziale: ${reviewClassificationBadge(f.initial)} · Prova iniziale: <span class="mono">${esc(f.proofRef || 'N/D')}</span></p>
          ${attempts.length ? `<div class="table-wrap"><table class="attempts-table">
            <thead><tr><th class="num">Intervento</th><th class="num">Round</th><th>Livello</th><th>Esito</th><th>Prova</th><th>Causa cambio effort</th></tr></thead>
            <tbody>${attempts.map(a => `<tr>
              <td class="num">${fmtNum(a.fixPass)}</td>
              <td class="num">${fmtNum(a.round)}</td>
              <td class="mono">L${fmtNum(a.level ?? a.fromLevel)} → L${fmtNum(a.toLevel ?? a.level)}</td>
              <td>${reviewClassificationBadge(a.classification)}</td>
              <td class="mono">${esc(a.proofRef || 'N/D')}</td>
              <td>${a.reason ? reviewReasonHtml(a.reason) : '<span class="muted">N/D</span>'}</td>
            </tr>`).join('')}</tbody>
          </table></div>` : '<p class="muted">Nessun tentativo registrato per questo ticket.</p>'}
        </article>`
      }).join('') : '<p class="muted">Nessun ticket registrato in questa campagna.</p>'}
    </section>

    <section class="card review-detail-section" id="reviewDetailRoles">
      <h3>Confronto tra ruoli e fasi</h3>
      <div class="table-wrap">
        <table id="reviewRolesTable">
          <thead><tr><th>Fase</th><th>Ruolo</th><th>Categoria</th><th>Provider</th><th>Modello</th><th>Effort</th><th class="num">Token</th><th class="num">Costo osservato</th></tr></thead>
          <tbody>
            ${roles.length ? roles.map(row => {
              const currency = row?.currency
              const observed = currency && row?.observed !== null && row?.observed !== undefined && Number.isFinite(Number(row.observed))
                ? esc(formatMoney(row.observed, currency))
                : 'N/D'
              return `<tr>
                <td>${reviewPhaseHtml(row?.phase)}</td>
                <td>${esc(row?.role || 'N/D')}</td>
                <td>${esc(row?.category || 'N/D')}</td>
                <td>${esc(row?.provider || 'N/D')}</td>
                <td class="mono">${esc(row?.model || 'N/D')}</td>
                <td>${esc(row?.effort || 'N/D')}</td>
                <td class="num">${fmtNum(row?.tokens)}</td>
                <td class="num">${observed}${currency ? ` <span class="muted">${esc(currency)}</span>` : ' <span class="muted">valuta N/D</span>'}</td>
              </tr>`
            }).join('') : '<tr><td colspan="8" class="muted">Nessun ruolo o fase associato alla campagna.</td></tr>'}
          </tbody>
        </table>
      </div>
      ${phases.length ? `<div class="muted review-detail-foot">Ripartizione per fase: ${phases.map(row => `${reviewPhaseHtml(row.phase)} ${row.currency ? esc(formatMoney(row.observed, row.currency)) : 'N/D'} (${fmtNum(row.tokens)} token)`).join(' · ')}</div>` : ''}
    </section>

    <section class="card review-detail-section" id="reviewDetailProofs">
      <h3>Tabella delle prove disponibili</h3>
      <div class="table-wrap">
        <table id="reviewProofsTable">
          <thead><tr><th>Tipo evento</th><th class="num">Round</th><th>Difetto</th><th>Cella</th><th>Stato cella</th><th>Riferimento prova</th></tr></thead>
          <tbody>
            ${proofs.length ? proofs.map(row => `<tr>
              <td class="mono">${esc(row?.type || 'N/D')}</td>
              <td class="num">${fmtNum(row?.round)}</td>
              <td class="mono">${esc(row?.findingId || 'N/D')}</td>
              <td class="mono">${esc(row?.cellId || 'N/D')}</td>
              <td>${esc(row?.status || 'N/D')}</td>
              <td class="mono">${esc(row?.proofRef || 'N/D')}</td>
            </tr>`).join('') : '<tr><td colspan="6" class="muted">Nessuna prova disponibile nel registro. Le prove locali protette non vengono caricate dalla dashboard.</td></tr>'}
          </tbody>
        </table>
      </div>
      <p class="muted review-detail-foot">Sono esposti solo metadati e riferimenti opachi: nessun URL o comando eseguibile deriva dal report del reviewer.</p>
    </section>
  `
}

async function openReviewDetail(id, trigger) {
  const dialog = el('reviewDetailDialog')
  if (!dialog || !id) return
  state.review.detailTrigger = trigger || document.activeElement
  const title = el('reviewDetailTitle')
  if (title) textContentSafe(title, 'Dettaglio campagna')
  const body = el('reviewDetailBody')
  if (body) body.innerHTML = '<p class="muted" role="status">Caricamento dettaglio campagna…</p>'
  if (!dialog.open) {
    if (typeof dialog.showModal === 'function') dialog.showModal()
    else dialog.setAttribute('open', '')
  }
  const close = el('btnCloseReviewDetail')
  if (close) close.focus()
  try {
    let campaign = null
    if (state.demo) {
      campaign = (state.demoData?.reviews?.campaigns || []).find(c => c.campaignId === id) || null
    } else {
      const detail = await apiGet(`/api/reviews/${encodeURIComponent(id)}`)
      const campaigns = Array.isArray(detail.campaigns) ? detail.campaigns : []
      campaign = campaigns.find(c => c.campaignId === id) || campaigns[0] || null
    }
    if (!campaign) throw new Error('Campagna non trovata')
    renderReviewDetail(campaign)
  } catch (err) {
    if (body) body.innerHTML = `<div class="empty-state" role="alert"><h3>Dettaglio non disponibile</h3><p>${esc(err.message)}</p><p class="muted">Verifica che la campagna esista e che le protezioni dati consentano la lettura.</p></div>`
  }
}

function textContentSafe(node, text) {
  if (node) node.textContent = text
}

async function getReviewProjects() {
  if (state.demo) return state.demoData?.projects?.items || []
  if (Array.isArray(state.review.projects)) return state.review.projects
  try {
    const payload = await apiGet('/api/projects')
    state.review.projects = Array.isArray(payload?.items) ? payload.items : []
    return state.review.projects
  } catch {
    return []
  }
}

function filterDemoReviewReport(source, filters, { all = false } = {}) {
  const input = Array.isArray(source?.campaigns) ? source.campaigns : []
  const f = filters || {}
  const fromMs = f.from
    ? Date.parse(reviewDateBound(f.from, false))
    : (state.days === 'today' ? Date.parse(startOfLocalTodayIso()) : (state.days ? Date.now() - Number(state.days) * 86400000 : NaN))
  const toMs = f.to ? Date.parse(reviewDateBound(f.to, true)) : NaN
  const filtered = input.filter(c => {
    if (f.projectId && c.projectId !== f.projectId) return false
    if (f.campaignId && c.campaignId !== f.campaignId) return false
    if (f.state && c.state !== f.state) return false
    if (f.severity && !(c.findings || []).some(t => t.severity === f.severity)) return false
    const started = Date.parse(c.startedAt)
    if (Number.isFinite(fromMs) && Number.isFinite(started) && started < fromMs) return false
    if (Number.isFinite(toMs) && Number.isFinite(started) && started > toMs) return false
    if (f.runId || f.threadId) return false
    if (REVIEW_DIMENSION_KEYS.some(key => f[key])
        && !(c.roles || []).some(row => REVIEW_DIMENSION_KEYS.every(key => !f[key] || f[key] === row[key]))) return false
    return true
  })
  const valid = filtered.filter(c => c.trusted)
  const closed = valid.filter(c => ['accepted', 'incomplete'].includes(c.state))
  const accepted = closed.filter(c => c.state === 'accepted').length
  const findings = valid.flatMap(c => c.findings || [])
  const conclusive = attempt => ['verified_fixed', 'unresolved'].includes(attempt?.classification) && Boolean(attempt.proofRef)
  const attempts = findings.flatMap(finding => finding.attempts || []).filter(conclusive)
  const firstAttempts = closed.flatMap(c => c.findings || []).filter(finding => conclusive(finding.attempts?.[0]))
  const detectable = findings.filter(finding => finding.detectableR1)
  const confirmed = findings.filter(finding => ['first_seen', 'late_missed', 'new_evidence', 'introduced'].includes(finding.initial) && finding.proofRef).length
  const rejected = findings.filter(finding => finding.initial === 'invalid' && finding.proofRef).length
  const ratio = (numerator, denominator) => ({ numerator, denominator, value: denominator ? numerator / denominator : null })
  const aggregateDemo = (rows, keyName = null) => {
    const groups = new Map()
    for (const row of rows) {
      const key = JSON.stringify(keyName ? [row[keyName], row.currency ?? null] : [row.currency ?? null])
      if (!groups.has(key)) {
        const group = { currency: row.currency ?? null, tokens: 0, nano: 0 }
        if (keyName) group[keyName] = row[keyName] ?? null
        groups.set(key, group)
      }
      const group = groups.get(key)
      group.tokens += Number(row.tokens) || 0
      group.nano += row.observed === null || row.observed === undefined ? 0 : Math.round(Number(row.observed) * 1e9)
    }
    return [...groups.values()].map(({ nano, ...group }) => ({
      ...group,
      observed: group.currency ? nano / 1e9 : null,
    }))
  }
  const costs = aggregateDemo(filtered.flatMap(c => c.costs || []))
  const closedCosts = aggregateDemo(closed.flatMap(c => c.costs || []))
  const completeCount = filtered.filter(c => c.complete).length
  for (const cost of costs) {
    const total = closedCosts.find(row => row.currency === cost.currency)
    cost.coverage = filtered.length ? completeCount / filtered.length : null
    cost.costPerAccepted = cost.currency && accepted && closed.length > 0 && closed.every(c => c.complete)
      ? total.observed / accepted
      : null
  }
  const kpis = {
    acceptance: ratio(accepted, closed.length),
    cancelled: valid.filter(c => c.state === 'cancelled').length,
    paused: valid.filter(c => c.state === 'paused').length,
    unknown: filtered.length - valid.length,
    firstFix: ratio(firstAttempts.filter(finding => !finding.reopened && finding.attempts[0].classification === 'verified_fixed').length, firstAttempts.length),
    provisional: valid.some(c => !REVIEW_TERMINAL.has(c.state) && c.state !== 'cancelled'),
    completeness: ratio(detectable.filter(finding => finding.round === 1).length, detectable.length),
    precision: ratio(confirmed, confirmed + rejected),
    persistence: ratio(attempts.filter(attempt => attempt.classification === 'unresolved').length, attempts.length),
    reopened: findings.filter(finding => finding.reopened).length,
    pending: findings.filter(finding => !conclusive(finding.attempts?.[0]) && (finding.attempts || []).length).length,
    late: findings.filter(finding => finding.lateCause).map(({ lateCause, severity, round }) => ({ lateCause, severity, round })),
    costs,
    phases: aggregateDemo(filtered.flatMap(c => c.phases || []), 'phase'),
  }
  const page = all ? 1 : Math.max(1, Number(f.page) || 1)
  const pageSize = all ? filtered.length : Math.max(1, Number(f.pageSize) || 25)
  return {
    schemaVersion: 1,
    total: filtered.length,
    page,
    pageSize,
    kpis,
    campaigns: all ? filtered : filtered.slice((page - 1) * pageSize, page * pageSize),
  }
}

async function loadReviewsView(seq = state.review.loadSeq) {
  const current = () => seq === state.review.loadSeq && state.view === 'reviews'
  try {
    let report
    let projects = []
    if (state.demo) {
      state.demoData ||= await apiGet('/api/demo')
      if (!current()) return
      projects = state.demoData.projects?.items || []
      report = filterDemoReviewReport(state.demoData.reviews, state.review.filters, { all: false })
    } else {
      const params = reviewFilterParams()
      report = await apiGet(`/api/reviews?${params.toString()}`)
      if (!current()) return
      projects = await getReviewProjects()
      if (!current()) return
    }
    const pageSize = Math.max(1, Number(report?.pageSize) || Number(state.review.filters.pageSize) || 25)
    const totalPages = Math.max(1, Math.ceil((Number(report?.total) || 0) / pageSize))
    if (Number(report?.total) > 0 && (Number(state.review.filters.page) || 1) > totalPages) {
      state.review.filters.page = totalPages
      return loadReviewsView(seq)
    }
    state.review.report = report
    renderReviews(report, projects)
  } catch (err) {
    if (!current()) return
    el('content').innerHTML = `<section class="card review-error" role="alert">
      <h2>Review Loop non disponibile</h2>
      <p class="muted">${esc(err.message || 'Errore sconosciuto')}</p>
      <p class="muted">Controlla i filtri (identificativi e date) oppure riprova. Se Analytics è disattivata, il report operativo della CLI resta disponibile. Nessun dato dimostrativo viene sostituito ai dati reali.</p>
      <div class="row-actions">
        <button class="btn btn-primary" id="reviewRetry" type="button">Riprova</button>
        <button class="btn" id="reviewReset" type="button">Azzera filtri</button>
      </div>
    </section>`
    el('reviewRetry')?.addEventListener('click', () => loadCurrentView())
    el('reviewReset')?.addEventListener('click', () => {
      resetReviewFilters()
      loadCurrentView()
    })
  }
}

function buildViewHash(view, reviewScope = null) {
  const params = new URLSearchParams()
  params.set('view', VIEW_LABELS[view] ? view : 'overview')
  if (view === 'reviews' && reviewScope) {
    for (const k of ['projectId', 'threadId', 'runId']) {
      if (reviewScope[k]) params.set(k, String(reviewScope[k]))
    }
  }
  return `#${params.toString()}`
}

function parseViewHash() {
  const raw = String(window.location.hash || '').replace(/^#/, '')
  const params = new URLSearchParams(raw)
  const v = params.get('view')
  const view = v && VIEW_LABELS[v] ? v : 'overview'
  const reviewScope = {}
  if (view === 'reviews') {
    for (const k of ['projectId', 'threadId', 'runId']) {
      const val = params.get(k)
      if (val) reviewScope[k] = val
    }
  }
  return { view, reviewScope: Object.keys(reviewScope).length ? reviewScope : null }
}

function syncNavActive(view) {
  for (const btn of el('navList').querySelectorAll('[data-view]')) {
    const active = btn.getAttribute('data-view') === view
    btn.classList.toggle('active', active)
    if (active) btn.setAttribute('aria-current', 'page')
    else btn.removeAttribute('aria-current')
  }
  const sidebar = el('sidebar')
  const menuBtn = el('btnMenuToggle')
  if (sidebar && menuBtn && window.innerWidth <= 900) {
    sidebar.classList.remove('nav-open')
    menuBtn.setAttribute('aria-expanded', 'false')
  }
}

function navigateToView(view, { push = true, reviewScope = null } = {}) {
  const targetView = VIEW_LABELS[view] ? view : 'overview'
  state.view = targetView
  if (targetView === 'reviews' && reviewScope !== null) {
    resetReviewFilters()
    if (reviewScope.projectId) state.review.filters.projectId = reviewScope.projectId
    if (reviewScope.threadId) state.review.filters.threadId = reviewScope.threadId
    if (reviewScope.runId) state.review.filters.runId = reviewScope.runId
  }
  syncNavActive(targetView)
  const hash = buildViewHash(targetView, targetView === 'reviews' ? reviewScope : null)
  if (push && hash !== window.location.hash) {
    history.pushState({ view: targetView, reviewScope: targetView === 'reviews' ? reviewScope : null }, '', hash)
  }
  loadCurrentView()
}

function openReviewLoopWithScope(scope, dataset = {}) {
  const reviewScope = {}
  if (scope === 'project' && dataset.projectId) reviewScope.projectId = dataset.projectId
  if (scope === 'thread' && dataset.threadId) reviewScope.threadId = dataset.threadId
  if (scope === 'run') {
    if (dataset.threadId) reviewScope.threadId = dataset.threadId
    if (dataset.runId) reviewScope.runId = dataset.runId
  }
  navigateToView('reviews', { push: true, reviewScope })
}

const VIEW_LABELS = {
  live: 'Lavoro in corso',
  overview: 'Panoramica',
  chats: 'Conversazioni',
  projects: 'Progetti',
  models: 'Modelli ed effort',
  tasks: 'Specializzazioni',
  costs: 'Costi e risparmio',
  orchestration: 'Orchestrazione',
  reviews: 'Review Loop',
  smart: 'Smart Delegation',
  recommendations: 'Suggerimenti',
  settings: 'Impostazioni',
}

let hookStatus
function displayHookTrust() {
  const box=el('hookTrustBanner')
  if(!box) return
  const verified=hookStatus?.trusted===true
  box.classList.toggle('hidden',state.demo || !hookStatus || (verified && state.view!=='settings'))
  box.classList.toggle('verified',verified)
  el('hookTrustLabel').textContent='Smart Delegation · '+(hookStatus?.label || 'Verifica in corso…')
  el('hookTrustAdvice').textContent=hookStatus?.advice || ''
}
async function checkHookTrust() {
  const button=el('checkHookTrust')
  if(!button || state.demo || button.disabled) return
  button.disabled=true
  try { hookStatus=await apiGet('/api/hook-trust') }
  catch { hookStatus={label:'Trust non verificato',advice:'Controlla Settings → Hooks in Codex.'} }
  finally { button.disabled=false; displayHookTrust() }
}
async function loadCurrentView() {
  displayHookTrust()
  disposeCharts()
  const reviewSeq = ++state.review.loadSeq
  const smartSeq = ++state.smart.seq
  el('breadcrumb').textContent = `${state.demo ? 'Demo' : 'Globale'} / ${VIEW_LABELS[state.view] || state.view}`
  el('demoBanner').classList.toggle('hidden', !state.demo)
  const baselineFilter = el('filterBaseline')
  if (baselineFilter) baselineFilter.classList.toggle('hidden', state.view === 'smart')

  try {
    if (state.demo) {
      state.demoData ||= await apiGet('/api/demo')
      updateCoverageBanner(state.demoData.overview)
      if (state.view === 'smart') return loadSmartView(smartSeq)
      if (state.view === 'reviews') return loadReviewsView(reviewSeq)
      if (state.view === 'live') return loadLiveView()
      const embeddedSmart = smartDemoProjection(state.demoData)
      if (state.view === 'overview') return renderOverview(state.demoData.overview, embeddedSmart)
      if (state.view === 'chats') return renderChats(state.demoData.chats)
      if (state.view === 'projects') return renderProjects(state.demoData.projects)
      if (state.view === 'models') return renderModels(state.demoData.models)
      if (state.view === 'tasks') return renderTasks(state.demoData.tasks, embeddedSmart)
      if (state.view === 'costs') return renderCosts(state.demoData.costs, embeddedSmart)
      if (state.view === 'orchestration') return renderOrchestration(state.demoData.orchestration, embeddedSmart)
      if (state.view === 'recommendations') return renderRecommendations(state.demoData.recommendations)
      if (state.view === 'settings') return renderSettings({ settings: { enabled: true, sources: { orchestrator: true } }, pricing: { version: 1, currency: 'USD', versions: [] } })
      return
    }

    const qs = queryParams()
    if (state.view === 'reviews') return loadReviewsView(reviewSeq)
    if (state.view === 'smart') return loadSmartView(smartSeq)
    if (state.view === 'live') return loadLiveView()
    if (state.view === 'overview') {
      const [ov, smart, savings] = await Promise.all([
        apiGet(`/api/overview?${qs}`),
        fetchEmbeddedSmartProjection(),
        fetchSavingsModes(),
      ])
      updateCoverageBanner(ov)
      return renderOverview(ov, smart, savings)
    }
    if (state.view === 'chats') return renderChats(await apiGet(`/api/chats?${qs}`))
    if (state.view === 'projects') return renderProjects(await apiGet(`/api/projects?${qs}`))
    if (state.view === 'models') return renderModels(await apiGet(`/api/models?${qs}`))
    if (state.view === 'tasks') {
      const [tasks, smart] = await Promise.all([apiGet(`/api/tasks?${qs}`), fetchEmbeddedSmartProjection()])
      return renderTasks(tasks, smart)
    }
    if (state.view === 'costs') {
      const [costs, smart] = await Promise.all([apiGet(`/api/costs?${qs}`), fetchEmbeddedSmartProjection()])
      return renderCosts(costs, smart)
    }
    if (state.view === 'orchestration') {
      const [orchestration, smart] = await Promise.all([apiGet(`/api/orchestration?${qs}`), fetchEmbeddedSmartProjection()])
      return renderOrchestration(orchestration, smart)
    }
    if (state.view === 'recommendations') return renderRecommendations(await apiGet(`/api/recommendations?${qs}`))
    if (state.view === 'settings') return renderSettings(await apiGet('/api/settings'))
  } catch (err) {
    el('content').innerHTML = `<section class="card"><h2>Errore caricamento vista</h2><p class="muted">${esc(err.message)}</p></section>`
  }
}

function setupEvents() {
  el('checkHookTrust')?.addEventListener('click',checkHookTrust)
  const menuBtn = el('btnMenuToggle')
  const sidebar = el('sidebar')
  if (menuBtn && sidebar) {
    menuBtn.addEventListener('click', () => {
      const open = sidebar.classList.toggle('nav-open')
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false')
    })
  }
  for (const btn of el('navList').querySelectorAll('[data-view]')) {
    btn.addEventListener('click', () => {
      navigateToView(btn.getAttribute('data-view'), { push: true })
    })
  }
  window.addEventListener('popstate', event => {
    const reviewDialog = el('reviewDetailDialog')
    if (reviewDialog && reviewDialog.open) reviewDialog.close()
    const smartDialog = el('smartDetailDialog')
    if (smartDialog && smartDialog.open) smartDialog.close()
    closeAssistanceDetail()
    const fromState = event.state && VIEW_LABELS[event.state.view] ? event.state : null
    const parsed = fromState || parseViewHash()
    navigateToView(parsed.view, { push: false, reviewScope: parsed.reviewScope || null })
  })
  el('demoModeToggle').addEventListener('change', e => {
    state.demo = e.target.checked
    if (!state.demo) checkHookTrust()
    const reviewDialog = el('reviewDetailDialog')
    if (reviewDialog && reviewDialog.open) reviewDialog.close()
    const smartDialog = el('smartDetailDialog')
    if (smartDialog && smartDialog.open) smartDialog.close()
    closeAssistanceDetail()
    state.smart.catalog.projects = null
    state.smart.catalog.setups = []
    state.smart.catalog.categories = []
    resetAssistanceFilters()
    state.assistance.view = null
    state.assistance.availableFilters = null
    loadCurrentView()
  })
  el('filterDays').addEventListener('change', e => {
    state.days = e.target.value
    state.chatsPager.page = 1
    state.projectsPager.page = 1
    state.modelsPager.page = 1
    state.mixedStrategiesPager.page = 1
    state.costComparisonsPager.page = 1
    if (state.view === 'reviews') {
      state.review.filters.from = ''
      state.review.filters.to = ''
      state.review.filters.page = 1
    }
    if (state.view === 'smart') {
      state.smart.page = 1
      state.smart.filters.conversation = ''
    }
    state.assistance.filters.from = ''
    state.assistance.filters.to = ''
    state.assistance.page = 1
    state.assistance.view = null
    loadCurrentView()
  })
  el('filterBaseline').addEventListener('change', e => {
    state.baseline = e.target.value
    state.chatsPager.page = 1
    state.projectsPager.page = 1
    state.modelsPager.page = 1
    state.mixedStrategiesPager.page = 1
    state.costComparisonsPager.page = 1
    loadCurrentView()
  })
  el('btnTheme').addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'
    document.documentElement.setAttribute('data-theme', cur)
    localStorage.setItem('cxo-theme', cur)
    loadCurrentView()
  })
  el('btnSync').addEventListener('click', async () => {
    if (state.demo) return showToast('Sincronizzazione non necessaria in modalità Demo.')
    try {
      const res = await apiPost('/api/sync', {})
      showToast(res.skipped ? res.reason : 'Sincronizzazione completata.')
      loadCurrentView()
    } catch (err) {
      showToast('Errore sync: ' + err.message)
    }
  })
  el('btnExportCsv').addEventListener('click', () => {
    window.location.href = `/api/export/csv?${queryParams()}`
  })
  el('btnExportModelsCsv').addEventListener('click', () => {
    window.location.href = `/api/export/models.csv?${queryParams()}`
  })
  el('btnExportJson').addEventListener('click', () => {
    window.location.href = `/api/export/json?${queryParams()}`
  })
  el('content').addEventListener('click', event => {
    if (!(event.target instanceof Element)) return
    const liveRefresh = event.target.closest('#btnLiveRefresh')
    if (liveRefresh) {
      event.preventDefault()
      loadLiveView({ background: false })
      return
    }
    const openView = event.target.closest('[data-open-view]')
    if (openView) {
      const view = openView.getAttribute('data-open-view')
      if (view && VIEW_LABELS[view]) {
        event.preventDefault()
        navigateToView(view, { push: true })
        return
      }
    }
    const openSmart = event.target.closest('[data-open-smart-view]')
    if (openSmart) {
      event.preventDefault()
      resetSmartFilters()
      navigateToView('smart', { push: true })
      return
    }
    const target = event.target.closest('[data-review-scope]')
    if (!target) return
    const scope = target.getAttribute('data-review-scope')
    if (!['project', 'thread', 'run'].includes(scope)) return
    event.preventDefault()
    openReviewLoopWithScope(scope, {
      projectId: target.getAttribute('data-project-id') || '',
      threadId: target.getAttribute('data-thread-id') || '',
      runId: target.getAttribute('data-run-id') || '',
    })
  })
  const reviewDialog = el('reviewDetailDialog')
  if (reviewDialog) {
    const closeBtn = el('btnCloseReviewDetail')
    if (closeBtn) closeBtn.addEventListener('click', () => reviewDialog.close())
    reviewDialog.addEventListener('close', () => {
      const trigger = state.review.detailTrigger
      state.review.detailTrigger = null
      if (trigger && typeof trigger.focus === 'function' && document.contains(trigger)) trigger.focus()
    })
    reviewDialog.addEventListener('click', event => {
      if (event.target === reviewDialog) reviewDialog.close()
    })
    reviewDialog.addEventListener('keydown', event => {
      if (event.key !== 'Tab' || !reviewDialog.open) return
      const focusables = [...reviewDialog.querySelectorAll(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )].filter(node => node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden')
      if (!focusables.length) {
        event.preventDefault()
        if (closeBtn) closeBtn.focus()
        return
      }
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      const active = document.activeElement
      if (!reviewDialog.contains(active)) {
        event.preventDefault()
        first.focus()
        return
      }
      if (event.shiftKey && active === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && active === last) {
        event.preventDefault()
        first.focus()
      }
    })
  }
  const smartDialog = el('smartDetailDialog')
  if (smartDialog) {
    const closeBtn = el('btnCloseSmartDetail')
    if (closeBtn) closeBtn.addEventListener('click', () => smartDialog.close())
    smartDialog.addEventListener('close', () => {
      const trigger = state.smart.detailTrigger
      state.smart.detailTrigger = null
      if (trigger && typeof trigger.focus === 'function' && document.contains(trigger)) trigger.focus()
    })
    smartDialog.addEventListener('click', event => {
      if (event.target === smartDialog) smartDialog.close()
    })
    smartDialog.addEventListener('keydown', event => {
      if (event.key !== 'Tab' || !smartDialog.open) return
      const focusables = [...smartDialog.querySelectorAll(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )].filter(node => node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden')
      if (!focusables.length) {
        event.preventDefault()
        if (closeBtn) closeBtn.focus()
        return
      }
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      const active = document.activeElement
      if (!smartDialog.contains(active)) {
        event.preventDefault()
        first.focus()
        return
      }
      if (event.shiftKey && active === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && active === last) {
        event.preventDefault()
        first.focus()
      }
    })
  }
  const assistanceDialog = el('assistanceDetailDialog')
  if (assistanceDialog) {
    const closeBtn = el('btnCloseAssistanceDetail')
    if (closeBtn) closeBtn.addEventListener('click', () => assistanceDialog.close())
    assistanceDialog.addEventListener('close', () => {
      const trigger = state.assistance.detailTrigger
      state.assistance.detailTrigger = null
      if (trigger && typeof trigger.focus === 'function' && document.contains(trigger)) trigger.focus()
    })
    assistanceDialog.addEventListener('click', event => {
      if (event.target === assistanceDialog) assistanceDialog.close()
    })
    assistanceDialog.addEventListener('keydown', event => {
      if (event.key !== 'Tab' || !assistanceDialog.open) return
      const focusables = [...assistanceDialog.querySelectorAll(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )].filter(node => node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden')
      if (!focusables.length) {
        event.preventDefault()
        if (closeBtn) closeBtn.focus()
        return
      }
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      const active = document.activeElement
      if (!assistanceDialog.contains(active)) {
        event.preventDefault()
        first.focus()
        return
      }
      if (event.shiftKey && active === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && active === last) {
        event.preventDefault()
        first.focus()
      }
    })
  }
  document.addEventListener('click', event => {
    if (!(event.target instanceof Element) || !event.target.closest('.smart-tip-wrap')) {
      closeSmartTips()
    }
  })
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return
    const activeTip = document.activeElement instanceof Element
      ? document.activeElement.closest('[data-tip-toggle]')
      : null
    if (activeTip) {
      activeTip.setAttribute('aria-expanded', 'false')
      activeTip.setAttribute('data-dismissed', 'true')
    } else {
      closeSmartTips()
    }
  })
  window.addEventListener('resize', () => {
    for (const c of state.charts) {
      try { c.resize() } catch {}
    }
  })

  try {
    const es = new EventSource('/api/events')
    es.addEventListener('synced', () => {
      if (!state.demo) loadCurrentView()
    })
    es.addEventListener('live_update', event => {
      state.live.sseOpen = true
      state.live.sseError = false
      state.live.lastEventAt = Date.now()
      let payload = null
      try { payload = JSON.parse(event.data) } catch { payload = null }
      if (payload?.summary) state.live.summary = payload.summary
      refreshLiveBadge()
      if (!state.demo) loadLiveView({ background: true })
    })
    es.onerror = () => {
      state.live.sseOpen = false
      state.live.sseError = true
      el('connectionStatus').textContent = '○ Disconnesso'
      refreshLiveBadge()
    }
    es.onopen = () => {
      state.live.sseOpen = true
      state.live.sseError = false
      el('connectionStatus').textContent = '● Locale (live)'
      refreshLiveBadge()
    }
  } catch {}

  const liveBanner = el('liveBanner')
  if (liveBanner) {
    liveBanner.addEventListener('click', event => {
      if (!(event.target instanceof Element)) return
      const openView = event.target.closest('[data-open-view]')
      const view = openView?.getAttribute('data-open-view')
      if (view && VIEW_LABELS[view]) navigateToView(view, { push: true })
    })
  }

  // Connettività della vista live: "Riconnessione" quando la rete è assente
  // o il canale SSE è caduto, di nuovo "Live" alla ripresa.
  window.addEventListener('offline', () => {
    state.live.sseError = true
    refreshLiveBadge()
  })
  window.addEventListener('online', () => {
    state.live.sseError = false
    refreshLiveBadge()
    if (!state.demo) loadLiveView({ background: true })
  })

  // Fallback polling leggero: attivo solo quando l'SSE non è connesso.
  if (!state.live.pollTimer) {
    state.live.pollTimer = setInterval(() => {
      if (state.demo || document.hidden) return
      if (navigator.onLine === false) return
      if (state.live.sseOpen && !state.live.sseError) return
      loadLiveView({ background: true })
    }, 15000)
  }
}

async function init() {
  const savedTheme = localStorage.getItem('cxo-theme')
  if (savedTheme === 'dark' || savedTheme === 'light') {
    document.documentElement.setAttribute('data-theme', savedTheme)
  }
  try {
    const sess = await apiGet('/api/session')
    state.csrfToken = sess.csrfToken
  } catch {}
  setupEvents()
  checkHookTrust()
  const initial = parseViewHash()
  state.view = initial.view
  if (initial.view === 'reviews' && initial.reviewScope) {
    resetReviewFilters()
    if (initial.reviewScope.projectId) state.review.filters.projectId = initial.reviewScope.projectId
    if (initial.reviewScope.threadId) state.review.filters.threadId = initial.reviewScope.threadId
    if (initial.reviewScope.runId) state.review.filters.runId = initial.reviewScope.runId
  }
  syncNavActive(state.view)
  history.replaceState({ view: state.view, reviewScope: initial.reviewScope }, '', buildViewHash(state.view, initial.reviewScope))
  await loadCurrentView()
  if (!state.demo) {
    apiGet('/api/settings').then(d => syncBaselineSelect(d?.baselines)).catch(() => {})
    loadLiveView({ background: true })
  }
}

init()
