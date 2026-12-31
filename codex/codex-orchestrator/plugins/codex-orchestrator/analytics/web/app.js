// Client locale della Codex Orchestrator Dashboard v4.
// 7 viste focalizzate sull'architettura v4 (preset, subagenti, costi, suggerimenti).
// Nessuna dipendenza esterna o CDN. Tutti i testi utente sono escapati.

const state = {
  view: 'overview',
  days: '30',
  baseline: 'astra-medium',
  costMode: 'constant_tokens',
  csrfToken: null,
  charts: [],
  chatsPager: { page: 1, pageSize: 20 },
  projectsPager: { page: 1, pageSize: 20 },
  modelsPager: { page: 1, pageSize: 25 },
  costComparisonsPager: { page: 1, pageSize: 20 },
}

const VIEW_LABELS = Object.freeze({
  overview: 'Panoramica',
  chats: 'Conversazioni',
  projects: 'Progetti',
  models: 'Modelli ed effort',
  costs: 'Costi e risparmio',
  recommendations: 'Suggerimenti',
  settings: 'Impostazioni',
})

const SAVINGS_MODE_ORDER = Object.freeze([
  ['openai-only', 'Solo OpenAI'],
  ['hybrid', 'Ibrida'],
  ['external-only', 'Solo Esterni'],
])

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

function fmtLatency(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(Number(ms))) return 'N/D'
  const v = Number(ms)
  if (v < 1000) return `${Math.round(v)} ms`
  return `${(v / 1000).toFixed(1).replace('.', ',')} s`
}

function fmtDateShort(value) {
  if (!value) return 'N/D'
  const ms = Date.parse(value)
  if (!Number.isFinite(ms)) return 'N/D'
  try {
    return new Intl.DateTimeFormat('it-IT', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(ms))
  } catch {
    return String(value).slice(0, 16)
  }
}

function formatMoney(value, currency = 'USD') {
  if (value === null || value === undefined || !Number.isFinite(Number(value)) || !currency || currency === 'MIXED') {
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

function periodLabel(days) {
  if (days === 'today') return 'Oggi'
  if (days === '1') return 'Ultime 24 ore'
  if (days) return `Ultimi ${days} giorni`
  return 'Tutto lo storico'
}

function shortModelName(model) {
  const s = String(model || '')
  const idx = s.lastIndexOf('/')
  return idx >= 0 ? s.slice(idx + 1) : s
}

let toastTimer = null
function showToast(msg) {
  const t = el('toast')
  if (!t) return
  t.textContent = String(msg || '')
  t.classList.remove('hidden')
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => t.classList.add('hidden'), 3600)
}

async function apiGet(path) {
  const res = await fetch(path, { credentials: 'same-origin' })
  if (!res.ok) {
    let msg = `HTTP ${res.status}`
    try { const b = await res.json(); if (b?.error) msg = b.error } catch {}
    throw new Error(msg)
  }
  return res.json()
}

async function apiPost(path, body = {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (state.csrfToken) headers['X-CSRF-Token'] = state.csrfToken
  const res = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    let msg = `HTTP ${res.status}`
    try { const b = await res.json(); if (b?.error) msg = b.error } catch {}
    throw new Error(msg)
  }
  return res.json()
}

function appendDaysParam(params, days) {
  if (days === 'today') params.set('days', 'today')
  else if (days !== '' && days !== null && days !== undefined) params.set('days', String(days))
}

function queryParams() {
  const p = new URLSearchParams()
  appendDaysParam(p, state.days)
  if (state.baseline) p.set('baseline', state.baseline)
  if (state.view === 'costs' && state.costMode) p.set('mode', state.costMode)
  return p.toString()
}

function syncBaselineSelect(baselines) {
  const sel = el('filterBaseline')
  if (!sel || !baselines || typeof baselines !== 'object') return
  const entries = Object.entries(baselines)
  if (!entries.length) return
  const standardOrder = ['astra-medium', 'astra-high', 'sol-medium', 'sol-high', 'luna-medium', 'gpt-6-1-terra-medium']
  const stdItems = standardOrder
    .filter(k => baselines[k] && !baselines[k].isFree)
    .map(k => {
      const v = baselines[k]
      const clean = (v.label || k).replace(/^Tutto\s+/i, '')
      return [k, `${clean} · ${v.model}`]
    })
  const stdModels = new Set(standardOrder.filter(k => baselines[k]).map(k => baselines[k].model))
  const seenModels = new Set()
  const otherItems = []
  for (const [k, v] of entries) {
    if (!v || !v.model || v.isFree || v.hasPricing === false) continue
    if (v.model === 'codex-auto-review') continue
    if (stdModels.has(v.model)) continue
    if (seenModels.has(v.model)) continue
    seenModels.add(v.model)
    otherItems.push([k, v.model])
  }
  otherItems.sort((a, b) => a[1].localeCompare(b[1]))
  const sig = [...stdItems, ...otherItems].map(([k]) => k).join('|')
  if (sel.dataset.sig !== sig) {
    const optHtml = ([k, lbl]) => `<option value="${esc(k)}">Ref: ${esc(lbl)}</option>`
    const groups = []
    if (stdItems.length) groups.push(`<optgroup label="Modelli OpenAI di riferimento">${stdItems.map(optHtml).join('')}</optgroup>`)
    if (otherItems.length) groups.push(`<optgroup label="Altri modelli dal listino">${otherItems.map(optHtml).join('')}</optgroup>`)
    sel.innerHTML = groups.join('')
    sel.dataset.sig = sig
  }
  if (baselines[state.baseline]) sel.value = state.baseline
}

const chartObservers = []

function fmtDayShort(isoDay) {
  const s = String(isoDay || '')
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${m[3]}/${m[2]}` : s
}

function disposeCharts() {
  for (const obs of chartObservers) {
    try { obs.disconnect() } catch {}
  }
  chartObservers.length = 0
  for (const c of state.charts) {
    try { c.dispose() } catch {}
  }
  state.charts = []
}

function makeChart(domId, option) {
  const node = el(domId)
  if (!node || !window.echarts) return null
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark'
  const chart = window.echarts.init(node, isDark ? 'dark' : undefined)
  chart.setOption({
    backgroundColor: 'transparent',
    grid: { left: 10, right: 14, top: 38, bottom: 10, containLabel: true },
    ...option,
  })
  if (typeof ResizeObserver === 'function') {
    const obs = new ResizeObserver(() => {
      try { chart.resize() } catch {}
    })
    obs.observe(node)
    chartObservers.push(obs)
  }
  state.charts.push(chart)
  return chart
}

function showEmptyChart(domId, message = 'Nessun dato nel periodo selezionato.') {
  const node = el(domId)
  if (!node) return
  node.innerHTML = `<div class="chart-empty muted">${esc(message)}</div>`
}

function paginateItems(items, pager) {
  const list = Array.isArray(items) ? items : []
  const total = list.length
  const pageSize = [10, 20, 25, 50, 100].includes(Number(pager?.pageSize)) ? Number(pager.pageSize) : 20
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const page = Math.min(totalPages, Math.max(1, Number(pager?.page) || 1))
  if (pager) { pager.page = page; pager.pageSize = pageSize }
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
          ${[10, 20, 25, 50, 100].map(sz => `<option value="${sz}"${sz === meta.pageSize ? ' selected' : ''}>${sz}</option>`).join('')}
        </select>
        <button id="${esc(prefix)}Prev" class="btn btn-small" type="button"${meta.page <= 1 ? ' disabled' : ''}>← Precedente</button>
        <button id="${esc(prefix)}Next" class="btn btn-small" type="button"${meta.page >= meta.totalPages ? ' disabled' : ''}>Successiva →</button>
      </div>
    </div>`
}

function bindPagerEvents(prefix, pager, rerender) {
  el(`${prefix}PageSize`)?.addEventListener('change', e => {
    pager.pageSize = Number(e.target.value) || 20
    pager.page = 1
    rerender()
  })
  el(`${prefix}Prev`)?.addEventListener('click', () => {
    if (pager.page > 1) { pager.page -= 1; rerender() }
  })
  el(`${prefix}Next`)?.addEventListener('click', () => {
    pager.page += 1; rerender()
  })
}

function updateCoverageBanner(ov) {
  const b = el('coverageBanner')
  if (!b || !ov) return
  const cov = ov.coverage || {}
  const apiPanel = ov.costPanels?.apiEquivalent || {}
  const priced = cov.pricedPct ?? apiPanel.coveragePct ?? null
  const attr = cov.attributionPct ?? null
  const pricedDetail = Number.isFinite(apiPanel.pricedRequests) && Number.isFinite(cov.totalEvents)
    ? ` (${fmtNum(apiPanel.pricedRequests)}/${fmtNum(cov.totalEvents)})`
    : ''
  const attrDetail = Number.isFinite(cov.attributedEvents) && Number.isFinite(cov.totalEvents)
    ? ` (${fmtNum(cov.attributedEvents)}/${fmtNum(cov.totalEvents)})`
    : ''
  b.innerHTML = `
    <span>Copertura listini prezzi: <strong>${fmtPct(priced)}</strong>${pricedDetail}${attr !== null ? ` · Attribuzione eventi: <strong>${fmtPct(attr)}</strong>${attrDetail}` : ''} · Intervallo: <strong>${esc(periodLabel(state.days))}</strong> · <code>codex-auto-review</code> escluso dai risparmi.</span>
    <details class="banner-help">
      <summary>? Cosa significano</summary>
      <div class="banner-help-body">
        <p><strong>Copertura listini prezzi:</strong> quota di chiamate con tariffa valida in <code>pricing.json</code> <em>e</em> conteggio token presente. Può essere sotto il 100% anche con tutti i listini configurati se qualche risposta del router arriva senza token (mai azzerati).</p>
        <p><strong>Attribuzione eventi:</strong> quota di chiamate collegate con certezza a una chat (<code>thread_id</code>) e a un progetto Codex (<code>codex-native</code>). La parte residua proviene solo da <code>codex-router</code> senza rollout salvato (es. <code>codex exec --ephemeral</code> o chiamate dirette al router): resta in «Non attribuito a una chat» in <em>Conversazioni</em> ma è inclusa nei totali globali.</p>
        <p><strong>Esclusione <code>codex-auto-review</code>:</strong> le approvazioni automatiche interne di Codex sono escluse dal calcolo del risparmio e dalla quota OpenAI risparmiata.</p>
      </div>
    </details>`
}

const VIEW_LEGENDS = Object.freeze({
  overview: [
    ['Equivalente API', 'Costo stimato ai prezzi di listino in pricing.json (per 1M token, separando cache e non-cache). Non è una fattura reale se usi un abbonamento.'],
    ['Risparmio economico equivalente API', 'Differenza tra il costo che avresti pagato eseguendo tutte le chiamate con il modello di riferimento (es. gpt-6.3-astra medium) e il costo equivalente reale. Calcolato solo su chiamate confrontabili con prezzo noto.'],
    ['Risparmio %', 'Formula: (costo riferimento − costo reale) / costo riferimento × 100, a parità di token consumati. Es. 82,9% significa che il costo equivalente è stato dell’82,9% inferiore rispetto al riferimento.'],
    ['Quota OpenAI risparmiata', 'Percentuale di token lavorativi (escluso codex-auto-review) instradati verso provider esterni rispetto al totale.'],
    ['Copertura listini prezzi (pricedPct)', 'Quota di chiamate nel periodo che hanno una tariffa valida in pricing.json e conteggio token presente. Può risultare sotto il 100% anche con tutti i listini configurati se qualche richiesta del router arriva senza token (null): la dashboard non inventa mai 0.'],
    ['Attribuzione eventi', 'Quota di chiamate collegate con certezza a una chat (thread_id) e a un progetto Codex (codex-native). Le chiamate residue provengono solo da codex-router senza rollout salvato (es. codex exec --ephemeral o chiamate dirette al router): compaiono in «Non attribuito a una chat» in Conversazioni, ma restano conteggiate nei totali globali.'],
    ['Turni Root / Subagenti / Router', 'Root: chiamate del thread principale della chat. Subagenti/worker: chiamate di thread figli delegati. Altre chiamate (router): richieste di codex-router non collegate a un thread Codex.'],
    ['codex-auto-review', 'Approvazioni automatiche interne di Codex: sono sempre escluse dal calcolo del risparmio e dalla quota OpenAI risparmiata.'],
  ],
  chats: [
    ['Subagenti', 'Numero di thread figli (e discendenti) lanciati dalla conversazione principale per delegare sotto-task.'],
    ['Root / Subagenti tok', 'Token consumati direttamente dal modello della chat principale (Root) rispetto a quelli eseguiti dai thread figli (Subagenti).'],
    ['Equiv. API', 'Costo stimato della chat ai listini di pricing.json (somma di Root e Subagenti, escluso codex-auto-review dal confronto risparmi).'],
    ['Risparmio', 'Percentuale di risparmio equivalente API della chat rispetto al modello di riferimento selezionato nella barra in alto.'],
    ['Albero deleghe', 'Cliccando su una chat vedi la gerarchia Root → Subagenti → Worker con modello, effort, chiamate, token e costo di ciascun nodo.'],
  ],
  projects: [
    ['Progetto', 'Repository o cartella rilevati automaticamente dalle conversazioni Codex (percorsi Windows \\\\?\\ normalizzati, senza esporre il percorso completo).'],
    ['Chat / Subagenti', 'Numero di conversazioni principali e thread figli attivi nel periodo selezionato.'],
    ['Equiv. API / Risparmio', 'Costo equivalente API ai listini locali e risparmio % rispetto al modello di riferimento nella barra in alto.'],
    ['Elimina', 'Cancella SOLO i dati analytics di questo progetto dal database locale analytics.db (inclusi i suoi thread, chiamate e token) e lo esclude dai futuri sync. I file del repository e le chat originali di Codex non vengono mai toccati.'],
  ],
  models: [
    ['Tier', 'Fascia del preset cxo v4 attivo (fast, standard, strong, escalation) a cui è assegnato il modello.'],
    ['Media tok', 'Media dei token totali per singola chiamata al modello nel periodo.'],
    ['Cache hit', 'Percentuale di token di input serviti dalla prompt cache del provider (riduce costo e latenza).'],
    ['Latenza p50', 'Tempo mediano di risposta registrato da codex-router (N/D se il traffico non è passato dal router).'],
    ['Errori / Retry', 'Conteggio di errori HTTP (≥ 400) o stream interrotti e numero di ritentativi upstream.'],
    ['Equiv. API', 'Costo stimato ai listini di pricing.json per quel modello/effort (codex-auto-review esclusa dalla tabella).'],
  ],
  costs: [
    ['Equivalente API', 'Stima basata sui listini in pricing.json usando i token reali osservati (input non-cache, input in cache e output).'],
    ['Risparmio vs riferimento', 'Differenza tra il costo equivalente del modello di riferimento selezionato e il costo reale, a parità di token.'],
    ['Riportato dal provider', 'Importi reali riportati nelle ricevute locali (es. cache-requests.jsonl di OpenRouter).'],
    ['Sconto cache (separato)', 'Riduzione dovuta al prompt caching riportata dal provider: non viene mai sommata al risparmio di orchestrazione.'],
    ['Aggravio', 'Compare quando lo scenario alternativo selezionato costa meno del consumo reale (differenza negativa).'],
  ],
  recommendations: [
    ['Setup attivo', 'Riepilogo dei 4 tier del preset cxo v4 corrente (fast, standard, strong, escalation) con le metriche reali osservate nel periodo.'],
    ['no listino', 'Il modello non ha ancora una tariffa in pricing.json: i suoi costi restano N/D finché non aggiorni i listini.'],
    ['assente nel router', 'Il modello esterno non compare in codex-router/merged-models.json: verifica lo slug configurato.'],
    ['Regole deterministiche', 'I suggerimenti sono calcolati interamente in locale senza chiamare LLM esterni.'],
  ],
})

function renderLegendHtml(viewKey) {
  const entries = VIEW_LEGENDS[viewKey]
  if (!entries || !entries.length) return ''
  return `
    <details class="legend-details">
      <summary class="btn btn-small legend-toggle">? Legenda metriche</summary>
      <div class="legend-body">
        <dl class="legend-grid">
          ${entries.map(([term, desc]) => `<div><dt>${esc(term)}</dt><dd>${esc(desc)}</dd></div>`).join('')}
        </dl>
      </div>
    </details>`
}

function savingsAmountText(mode) {
  if (!mode) return 'N/D'
  if (Number.isFinite(Number(mode.savingsAbsolute)) && mode.currency && mode.currency !== 'MIXED') {
    return formatMoney(mode.savingsAbsolute, mode.currency)
  }
  const comp = mode.byCurrency?.comparable
  if (comp && typeof comp === 'object') {
    const entries = Object.entries(comp).filter(([, v]) => Number.isFinite(Number(v?.savings)))
    if (entries.length) return entries.map(([cur, v]) => formatMoney(v.savings, cur)).join(' · ')
  }
  if (mode.savingsByCurrency && typeof mode.savingsByCurrency === 'object') {
    const entries = Object.entries(mode.savingsByCurrency).filter(([, v]) => Number.isFinite(Number(v)))
    if (entries.length) return entries.map(([cur, v]) => formatMoney(v, cur)).join(' · ')
  }
  return 'N/D'
}

function renderSavingsPanelHtml(savings) {
  const modes = savings?.modes || null
  const eff = savings?.efficiency || null
  const breakdown = savings?.providerBreakdown || null
  const baselineLabel = savings?.baseline?.label || savings?.baseline?.key || state.baseline || 'astra-medium'
  const hybridActive = Boolean(modes?.hybrid?.modeConsistent)
  const cards = SAVINGS_MODE_ORDER.map(([key, fallbackLabel]) => {
    const mode = modes?.[key] || null
    const label = mode?.modeLabel || fallbackLabel
    const isActive = Boolean(mode && mode.modeConsistent === true)
    // Quando il traffico è ibrido, le altre due card mostrano lo spaccato reale
    // delle sole chiamate OpenAI o delle sole chiamate esterne nel periodo.
    if (!isActive && hybridActive && breakdown && (key === 'openai-only' || key === 'external-only')) {
      const part = key === 'openai-only' ? breakdown.openai : breakdown.external
      const scopeLabel = key === 'openai-only' ? 'Quota OpenAI osservata' : 'Quota esterni osservata'
      const savAmt = Number.isFinite(Number(part?.savingsAbsolute)) ? formatMoney(part.savingsAbsolute, part.currency || 'USD') : 'N/D'
      const savPct = fmtPct(part?.savingsPct ?? null)
      const savDisplay = savAmt === 'N/D' && savPct === 'N/D' ? 'N/D' : `${savAmt}${savPct !== 'N/D' ? ` <small>${savPct}</small>` : ''}`
      return `
        <article class="savings-card" data-savings-mode="${esc(key)}">
          <div class="savings-card-head">
            <h3>${esc(label)}</h3>
            <span class="badge badge-neutral">${esc(scopeLabel)}</span>
          </div>
          <dl class="savings-kpis">
            <div>
              <dt>Chiamate / Token</dt>
              <dd>${fmtNum(part?.turns ?? 0)} <small>${fmtCompact(part?.tokens ?? 0)}</small></dd>
            </div>
            <div>
              <dt>Costo equiv. API</dt>
              <dd>${formatMoney(part?.actualCost, part?.currency || 'USD')}</dd>
            </div>
            <div>
              <dt>Risparmio vs riferimento</dt>
              <dd>${savDisplay}</dd>
            </div>
          </dl>
          <p class="muted savings-note">Spaccato reale delle sole chiamate ${key === 'openai-only' ? 'OpenAI' : 'di provider esterni'} nel periodo (cop. prezzi ${fmtPct(part?.pricedPct ?? null)}).</p>
        </article>`
    }
    const note = mode?.reason || (mode && mode.modeConsistent === false
      ? 'Perimetro osservato non coerente con la modalità dichiarata: i conteggi restano quelli reali.'
      : '')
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
        ${note ? `<p class="muted savings-note">${esc(note)}</p>` : ''}
      </article>`
  }).join('')
  return `
    <section class="card savings-panel" id="savingsModesPanel" aria-labelledby="savingsModesTitle">
      <div class="section-head">
        <div>
          <h2 id="savingsModesTitle">Risparmio 3 modalità</h2>
          <p class="muted">Confronto equivalente API e quota OpenAI risparmiata (${esc(periodLabel(state.days))}). I valori mancanti restano N/D, mai 0.</p>
        </div>
        <div class="row-actions">
          <span class="badge badge-info" id="savingsBaselineBadge">baseline ${esc(baselineLabel)}</span>
          ${renderLegendHtml('overview')}
        </div>
      </div>
      <div class="savings-modes-grid">${cards}</div>
      <div class="savings-efficiency">
        <div class="savings-efficiency-grid">
          <div class="savings-eff"><span class="savings-eff-label">Turni Root</span><span class="savings-eff-value">${eff ? fmtNum(eff.rootTurns) : 'N/D'}</span></div>
          <div class="savings-eff"><span class="savings-eff-label">Turni subagenti / worker</span><span class="savings-eff-value">${eff ? fmtNum(eff.workerTurns) : 'N/D'}</span></div>
          <div class="savings-eff"><span class="savings-eff-label">Turni coordinatore</span><span class="savings-eff-value">${eff ? fmtNum(eff.coordinatorTurns) : 'N/D'}</span></div>
          <div class="savings-eff"><span class="savings-eff-label">Altre chiamate (router)</span><span class="savings-eff-value">${eff ? fmtNum(eff.otherTurns) : 'N/D'}</span></div>
        </div>
        <p class="muted">Rapporto coordinamento/produttivi: <strong>${eff && eff.coordinationToProductiveRatio !== null ? fmtNum(eff.coordinationToProductiveRatio) : 'N/D'}</strong> · ${eff ? fmtNum(eff.turns?.total ?? 0) : 'N/D'} chiamate nel perimetro osservato.</p>
      </div>
    </section>`
}

function renderAutoReviewPanel(savings) {
  const review = savings?.autoReview
  if (!review) return ''
  const money = totals => {
    if (!review.turns || !totals || !totals.priced) return 'N/D'
    const text = Object.entries(totals.byCurrency || {})
      .map(([currency, value]) => esc(formatMoney(value, currency))).join(' · ') || 'N/D'
    return totals.priced < review.turns ? `${text} <small>(${fmtNum(totals.priced)}/${fmtNum(review.turns)})</small>` : text
  }
  const tokText = review.tokens !== null && review.tokens !== undefined
    ? `${fmtCompact(review.tokens)}${review.tokensUnknownTurns > 0 ? ` <small>(${fmtNum(review.tokensKnownTurns)}/${fmtNum(review.turns)})</small>` : ''}`
    : 'N/D'
  return `
    <section class="card savings-panel" id="autoReviewPanel" aria-labelledby="autoReviewTitle">
      <div class="section-head">
        <div>
          <h2 id="autoReviewTitle">Approvazioni automatiche di Codex</h2>
          <p class="muted"><code>codex-auto-review</code> è escluso dal calcolo del risparmio e dalla quota OpenAI risparmiata.</p>
        </div>
        <span class="badge badge-info">Approve for me</span>
      </div>
      <dl class="savings-efficiency-grid">
        <div class="savings-eff"><dt class="savings-eff-label">Registrazioni</dt><dd class="savings-eff-value">${fmtNum(review.turns)}</dd></div>
        <div class="savings-eff"><dt class="savings-eff-label">Token</dt><dd class="savings-eff-value">${tokText}</dd></div>
        <div class="savings-eff"><dt class="savings-eff-label">Equivalente API</dt><dd class="savings-eff-value">${money(review.actual)}</dd></div>
        <div class="savings-eff"><dt class="savings-eff-label">Valore al riferimento</dt><dd class="savings-eff-value">${money(review.baseline)}</dd></div>
      </dl>
    </section>`
}

async function fetchSavingsModes() {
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

function renderOverview(data, savings = null) {
  const k = data.kpis || {}
  syncBaselineSelect(data.baselines)
  const baselineLabel = data.savingsSummary?.baselineLabel || savings?.baseline?.label || state.baseline || 'astra-medium'
  const pricedPct = data.coverage?.pricedPct ?? null
  el('content').innerHTML = `
    ${renderSavingsPanelHtml(savings)}
    ${renderAutoReviewPanel(savings)}
    <h3 class="overview-group-title">Riepilogo economico · ${esc(periodLabel(state.days))}</h3>
    <div class="kpi-grid">
      <div class="card kpi-card"><div class="kpi-label">Equivalente API</div><div class="kpi-value">${formatMoneyDisplay(k.apiEquivalent, k.currency, k.byCurrency)}</div><div class="kpi-sub">${k.mixedCurrencies ? 'Valute multiple' : `Listino locale (${esc(k.currency || 'USD')}) · cop. ${fmtPct(pricedPct)}`}</div></div>
      <div class="card kpi-card"><div class="kpi-label">Risparmio stimato</div><div class="kpi-value">${formatMoney(k.savingsAbsolute, data.savingsSummary?.currency ?? k.currency)}</div><div class="kpi-sub">${fmtPct(k.savingsPct)} vs ${esc(baselineLabel)}</div></div>
      <div class="card kpi-card"><div class="kpi-label">Chiamate ai modelli</div><div class="kpi-value">${fmtNum(k.modelCalls)}</div><div class="kpi-sub">Token: ${fmtCompact(k.totalTokens)}${k.autoReviewCalls ? ` · incl. ${fmtNum(k.autoReviewCalls)} auto-review` : ''}</div></div>
      <div class="card kpi-card"><div class="kpi-label">Cache input</div><div class="kpi-value">${fmtPct(k.cacheHitPct)}</div><div class="kpi-sub">Token serviti da prompt cache</div></div>
    </div>
    <h3 class="overview-group-title">Attività e delega</h3>
    <div class="kpi-grid">
      <div class="card kpi-card"><div class="kpi-label">Conversazioni principali</div><div class="kpi-value">${fmtNum(k.chatsObserved)}</div><div class="kpi-sub">${fmtNum(k.subagentThreadsObserved ?? 0)} subagenti · ${fmtNum(k.totalThreadsObserved ?? k.chatsObserved)} thread totali</div></div>
      <div class="card kpi-card"><div class="kpi-label">Chat con delega</div><div class="kpi-value">${fmtNum(k.delegatedChats ?? 0)}</div><div class="kpi-sub">${fmtPct(k.delegatedChatsPct)} delle conversazioni principali</div></div>
      <div class="card kpi-card"><div class="kpi-label">Quota token delegati</div><div class="kpi-value">${fmtPct(k.delegatedTokensPct)}</div><div class="kpi-sub">Subagenti: ${fmtCompact(k.subagentTokens ?? 0)} · Root: ${fmtCompact(k.rootTokens ?? 0)}</div></div>
      <div class="card kpi-card"><div class="kpi-label">Quota provider esterni</div><div class="kpi-value">${fmtPct(k.externalTokensPct)}</div><div class="kpi-sub">${fmtCompact(k.externalTokens ?? 0)} token · ${fmtNum(k.activeModelsCount ?? 0)} modelli attivi</div></div>
    </div>

    <div class="grid-2">
      <section class="card">
        <h2>Token giornalieri</h2>
        <div id="chartDailyTokens" class="chart-box" aria-label="Grafico token giornalieri"></div>
      </section>
      <section class="card">
        <h2>Root vs Subagenti nel tempo</h2>
        <div id="chartDailyByRole" class="chart-box" aria-label="Grafico token Root vs Subagenti"></div>
      </section>
    </div>

    <div class="grid-2">
      <section class="card">
        <h2>Token per provider</h2>
        <div id="chartByProvider" class="chart-box" aria-label="Grafico token per provider"></div>
      </section>
      <section class="card">
        <h2>Ripartizione lavoro vs costo equivalente</h2>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Modello</th><th class="num">Chiamate</th><th class="num">Quota</th><th class="num">Token</th><th class="num">Equiv. API</th></tr></thead>
            <tbody>
              ${(data.series?.workVsCost || []).slice(0, 12).map(w => `
                <tr>
                  <td class="mono">${esc(w.model)}</td>
                  <td class="num">${fmtNum(w.calls ?? w.assignments)}</td>
                  <td class="num">${fmtPct(w.workPct)}</td>
                  <td class="num">${fmtCompact(w.tokens ?? 0)}</td>
                  <td class="num">${formatMoney(w.apiEquiv, k.currency)}</td>
                </tr>
              `).join('') || '<tr><td colspan="5" class="muted">Nessun dato disponibile.</td></tr>'}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `

  const daily = data.series?.dailyTokens || []
  if (!daily.length) {
    showEmptyChart('chartDailyTokens')
  } else {
    makeChart('chartDailyTokens', {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: params => {
          const item = Array.isArray(params) ? params[0] : params
          const d = daily[item?.dataIndex]
          if (!d) return ''
          return `<strong>${esc(d.day)}</strong><br/>Token: <strong>${esc(fmtCompact(d.tokens))}</strong> (${esc(fmtNum(d.tokens))})`
        },
      },
      grid: { left: 10, right: 14, top: 20, bottom: 10, containLabel: true },
      xAxis: {
        type: 'category',
        data: daily.map(d => fmtDayShort(d.day)),
        axisTick: { alignWithLabel: true },
        axisLabel: { hideOverlap: true, interval: 'auto', rotate: daily.length > 14 ? 35 : 0, margin: 10 },
      },
      yAxis: {
        type: 'value',
        splitNumber: 4,
        axisLabel: { formatter: v => fmtCompact(v) },
      },
      series: [{
        name: 'Token',
        type: 'bar',
        barMaxWidth: 28,
        data: daily.map(d => d.tokens),
        itemStyle: { color: '#0d7a78', borderRadius: [4, 4, 0, 0] },
      }],
    })
  }

  const byRole = data.series?.dailyByRole || []
  if (!byRole.length) {
    showEmptyChart('chartDailyByRole')
  } else {
    makeChart('chartDailyByRole', {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: params => {
          const list = Array.isArray(params) ? params : [params]
          const d = byRole[list[0]?.dataIndex]
          if (!d) return ''
          const tot = (d.rootTokens || 0) + (d.subagentTokens || 0) + (d.routerOnlyTokens || 0)
          const rows = list.map(item => {
            const val = Number(item.value || 0)
            const pct = tot > 0 ? ` (${fmtPct((val / tot) * 100)})` : ''
            return `${item.marker}${esc(item.seriesName)}: <strong>${esc(fmtCompact(val))}</strong>${esc(pct)}`
          })
          return `<strong>${esc(d.day)}</strong> · Totale: <strong>${esc(fmtCompact(tot))}</strong><br/>${rows.join('<br/>')}`
        },
      },
      legend: { top: 0, left: 0, type: 'scroll', itemWidth: 12, itemHeight: 10, data: ['Root', 'Subagenti', 'Solo Router'] },
      grid: { left: 10, right: 14, top: 42, bottom: 10, containLabel: true },
      xAxis: {
        type: 'category',
        data: byRole.map(d => fmtDayShort(d.day)),
        axisTick: { alignWithLabel: true },
        axisLabel: { hideOverlap: true, interval: 'auto', rotate: byRole.length > 14 ? 35 : 0, margin: 10 },
      },
      yAxis: {
        type: 'value',
        splitNumber: 4,
        axisLabel: { formatter: v => fmtCompact(v) },
      },
      series: [
        { name: 'Root', type: 'bar', stack: 'role', barMaxWidth: 28, data: byRole.map(d => d.rootTokens), itemStyle: { color: '#3b82f6' } },
        { name: 'Subagenti', type: 'bar', stack: 'role', barMaxWidth: 28, data: byRole.map(d => d.subagentTokens), itemStyle: { color: '#147a4b' } },
        { name: 'Solo Router', type: 'bar', stack: 'role', data: byRole.map(d => d.routerOnlyTokens), itemStyle: { color: '#94a3b8' }, barMaxWidth: 28 },
      ],
    })
  }

  const provs = (data.series?.byProvider || [])
    .filter(p => p && p.provider)
    .sort((a, b) => (b.tokens || 0) - (a.tokens || 0))
    .slice(0, 10)
  if (!provs.length) {
    showEmptyChart('chartByProvider')
  } else {
    makeChart('chartByProvider', {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: params => {
          const item = Array.isArray(params) ? params[0] : params
          const p = provs[item?.dataIndex]
          if (!p) return ''
          const lines = [
            `<strong>${esc(p.provider)}</strong>`,
            `Token: <strong>${esc(fmtCompact(p.tokens || 0))}</strong>`,
          ]
          if (Number.isFinite(p.requests)) lines.push(`Chiamate: <strong>${esc(fmtNum(p.requests))}</strong>`)
          if (Number.isFinite(p.apiEquiv)) lines.push(`Equiv. API: <strong>${esc(formatMoney(p.apiEquiv, k.currency))}</strong>`)
          return lines.join('<br/>')
        },
      },
      grid: { left: 10, right: 22, top: 14, bottom: 10, containLabel: true },
      xAxis: {
        type: 'value',
        splitNumber: 4,
        axisLabel: { formatter: v => fmtCompact(v), hideOverlap: true },
      },
      yAxis: {
        type: 'category',
        inverse: true,
        data: provs.map(p => p.provider),
        axisLabel: { width: 120, overflow: 'truncate' },
      },
      series: [{
        name: 'Token',
        type: 'bar',
        barMaxWidth: 22,
        data: provs.map(p => p.tokens || 0),
        itemStyle: { color: '#d97706', borderRadius: [0, 4, 4, 0] },
      }],
    })
  }
}

function renderSubagentTreeNode(node, defaultCurrency = 'USD') {
  if (!node) return ''
  const roleTone = node.depth === 0 ? 'badge-info' : (node.depth === 1 ? 'badge-ok' : 'badge-neutral')
  const modelBadges = (node.models || []).map(m =>
    `<span class="badge badge-neutral mono">${esc(shortModelName(m.model))}${m.effort && m.effort !== 'N/D' ? ` · ${esc(m.effort)}` : ''}</span>`
  ).join(' ')
  const childrenHtml = (node.children || []).length
    ? `<div class="subagent-children">${node.children.map(ch => renderSubagentTreeNode(ch, defaultCurrency)).join('')}</div>`
    : ''
  return `
    <div class="subagent-node depth-${node.depth}">
      <div class="subagent-head">
        <div>
          <span class="badge ${roleTone}">${esc(node.roleLabel || 'Nodo')}</span>
          <strong class="mono">${esc(node.pseudonym)}</strong>
          ${modelBadges}
        </div>
        <div class="muted mono">
          ${fmtNum(node.calls)} chiamate · <strong>${fmtCompact(node.tokens)}</strong> tok · ${esc(formatMoney(node.apiEquivalent, node.currency || defaultCurrency))}
        </div>
      </div>
      ${childrenHtml}
    </div>`
}

function renderChats(data) {
  const items = data.items || []
  const meta = paginateItems(items, state.chatsPager)
  el('content').innerHTML = `
    <section id="chatDetail" class="card hidden"></section>
    <section class="card">
      <div class="section-head">
        <div>
          <h2>Conversazioni</h2>
          <p class="muted">Gli identificativi sono pseudonimizzati. Clicca una chat per ispezionare l'albero delle deleghe Root → Subagenti → Worker.</p>
        </div>
        ${renderLegendHtml('chats')}
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Chat</th><th>Progetto</th><th class="num">Subagenti</th><th>Modelli</th><th class="num">Root</th><th class="num">Subagenti tok</th><th class="num">Totale</th><th class="num">Equiv. API</th><th class="num">Risparmio</th><th>Aggiornata</th></tr></thead>
          <tbody>
            ${meta.slice.map(c => {
              const mods = (c.models || []).slice(0, 2).map(m => `<span class="badge badge-neutral mono">${esc(shortModelName(m))}</span>`).join(' ')
              const extraMods = (c.models || []).length > 2 ? ` <span class="muted">+${c.models.length - 2}</span>` : ''
              return `
                <tr>
                  <td><button class="btn btn-small" data-chat-id="${esc(c.id)}" type="button">${esc(c.label || c.pseudonym)}</button></td>
                  <td>${c.projectName && c.projectName !== 'N/D' ? esc(c.projectName) : '<span class="muted">N/D</span>'}</td>
                  <td class="num">${fmtNum(c.subagentCount ?? 0)}</td>
                  <td>${mods}${extraMods || (!mods ? '<span class="muted">—</span>' : '')}</td>
                  <td class="num">${fmtCompact(c.supervisorTokens ?? 0)}</td>
                  <td class="num">${fmtCompact(c.workerTokens ?? 0)}</td>
                  <td class="num"><strong>${fmtCompact(c.tokens)}</strong></td>
                  <td class="num">${formatMoneyOrMixed(c.apiEquivalent, c.currency || data.currency, c.byCurrency)}</td>
                  <td class="num">${fmtPct(c.savingsPct)}</td>
                  <td class="muted">${esc(fmtDateShort(c.updatedAt || c.startedAt))}</td>
                </tr>`
            }).join('') || '<tr><td colspan="10" class="muted">Nessuna conversazione registrata nel periodo.</td></tr>'}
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
    el('content').querySelector('[data-close-chat-detail]')?.addEventListener('click', () => {
      el('chatDetail').classList.add('hidden')
      clearSelection()
    })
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
      try {
        const qs = queryParams()
        const detail = await apiGet(`/api/chats/${encodeURIComponent(id)}${qs ? '?' + qs : ''}`)
        const projName = detail.thread?.project_name || 'N/D'
        const treeHtml = detail.subagentTree
          ? `<div class="subagent-tree">${renderSubagentTreeNode(detail.subagentTree, detail.totals?.currency || 'USD')}</div>`
          : '<p class="muted">Nessun dettaglio gerarchico disponibile per questa voce.</p>'
        const legacyRuns = detail.tree || []
        const legacyHtml = legacyRuns.length ? `
          <details style="margin-top:12px">
            <summary class="muted">Task Unit storiche pre-v4 (${fmtNum(legacyRuns.length)})</summary>
            <div class="tree-block" style="margin-top:8px">${legacyRuns.map(r =>
              `<div class="mono">TU ${esc(String(r.runId || '').slice(0, 8))} · ${esc(r.role || 'N/D')} / ${esc(r.category || 'N/D')} · ${esc(r.effectiveStatus || r.status || 'N/D')}</div>`
            ).join('')}</div>
          </details>` : ''
        d.innerHTML = `
          <div class="section-head">
            <div>
              <h3>Dettaglio chat · ${esc(detail.thread?.pseudonym || id)}</h3>
              <p class="muted">Progetto: <strong>${esc(projName)}</strong> · Root: ${fmtCompact(detail.supervisorTotals?.tokens ?? 0)} tok (${fmtNum(detail.supervisorTotals?.calls ?? 0)} chiamate) · Subagenti: ${fmtCompact(detail.workerTotals?.tokens ?? 0)} tok (${fmtNum(detail.workerTotals?.calls ?? 0)} chiamate) · Totale: <strong>${fmtCompact(detail.totals?.tokens ?? 0)}</strong> tok (${esc(formatMoneyOrMixed(detail.totals?.apiEquivalent, detail.totals?.currency || 'USD', detail.totals?.byCurrency))})</p>
            </div>
            <button class="btn btn-small" type="button" data-close-chat-detail="true">Chiudi</button>
          </div>
          ${treeHtml}
          ${legacyHtml}`
        bindClose()
      } catch (err) {
        d.innerHTML = `<div class="section-head"><h3>Dettaglio chat</h3><button class="btn btn-small" type="button" data-close-chat-detail="true">Chiudi</button></div><p class="muted">Errore caricamento dettaglio: ${esc(err.message)}</p>`
        bindClose()
      }
    })
  }
}

function renderProjects(data) {
  const items = data.items || []
  const meta = paginateItems(items, state.projectsPager)
  el('content').innerHTML = `
    <section class="card">
      <div class="section-head">
        <div>
          <h2>Progetti</h2>
          <p class="muted">Progetti rilevati automaticamente dalle conversazioni Codex locali e dallo storico analytics.</p>
        </div>
        ${renderLegendHtml('projects')}
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Progetto</th><th>Tipo</th><th class="num">Chat</th><th class="num">Subagenti</th><th class="num">Chiamate</th><th class="num">Token</th><th class="num">Equiv. API</th><th class="num">Risparmio</th><th>Modelli usati</th><th>Azioni</th></tr></thead>
          <tbody>
            ${meta.slice.map(p => `
              <tr>
                <td><strong>${esc(p.displayName)}</strong><div class="muted mono">${esc(p.rootHashShort)}</div></td>
                <td>${esc(p.kind)}</td>
                <td class="num">${fmtNum(p.chatCount ?? 0)}</td>
                <td class="num">${fmtNum(p.subagentCount ?? 0)}</td>
                <td class="num">${fmtNum(p.modelCalls ?? 0)}</td>
                <td class="num">${fmtCompact(p.tokens)}</td>
                <td class="num">${formatMoneyOrMixed(p.apiEquivalent, p.currency || data.currency, p.byCurrency)}</td>
                <td class="num">${fmtPct(p.savingsPct)}</td>
                <td>${(p.modelsUsed || []).slice(0, 3).map(m => `<span class="badge badge-neutral mono">${esc(shortModelName(m))}</span>`).join(' ') || '<span class="muted">—</span>'}</td>
                <td class="row-actions">
                  <button class="btn btn-danger btn-small" data-del-project="${esc(p.id)}" type="button">Elimina</button>
                </td>
              </tr>
            `).join('') || '<tr><td colspan="10" class="muted">Nessun progetto importato.</td></tr>'}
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
      if (!confirm('Eliminare i dati analytics di questo progetto dal database locale (incluse le sue chat, chiamate e token)? Il progetto verrà escluso dai futuri sync. I file del repository e le chat originali di Codex non verranno mai toccati.')) return
      try {
        await apiPost('/api/delete', { projectId: id })
        showToast('Dati del progetto eliminati.')
        loadCurrentView()
      } catch (err) {
        showToast('Errore: ' + err.message)
      }
    })
  }
}

function buildTierMap(presetTiers) {
  const m = new Map()
  if (!presetTiers || typeof presetTiers !== 'object') return m
  for (const [tier, cfg] of Object.entries(presetTiers)) {
    if (cfg?.model) {
      const key = `${cfg.model}|${cfg.effort || ''}`
      m.set(key, tier)
      if (!m.has(cfg.model)) m.set(cfg.model, tier)
    }
  }
  return m
}

function renderModels(data) {
  const raw = Array.isArray(data.summaryByModel) && data.summaryByModel.length ? data.summaryByModel : (data.items || [])
  const rows = raw.filter(m => !m.isAutoReview && m.model !== 'codex-auto-review')
  const meta = paginateItems(rows, state.modelsPager)
  const tierMap = buildTierMap(data.presetTiers)
  el('content').innerHTML = `
    <section class="card">
      <div class="section-head">
        <div>
          <h2>Modelli ed effort</h2>
          <p class="muted">Statistiche aggregate reali per provider, modello ed effort (${esc(periodLabel(state.days))}).${data.activePreset ? ` Preset attivo: <strong>${esc(data.activePreset)}</strong>.` : ''}</p>
        </div>
        ${renderLegendHtml('models')}
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Provider</th><th>Modello</th><th>Effort</th><th>Tier</th><th class="num">Chiamate</th><th class="num">Token</th><th class="num">Media tok</th><th class="num">Cache hit</th><th class="num">Latenza p50</th><th class="num">Errori / Retry</th><th class="num">Equiv. API</th></tr></thead>
          <tbody>
            ${meta.slice.map(m => {
              const tier = tierMap.get(`${m.model}|${m.effort || ''}`) || tierMap.get(m.model) || ''
              const errs = m.errorCount ?? 0
              const rets = m.retryCount ?? 0
              return `
                <tr>
                  <td>${esc(m.provider)}</td>
                  <td class="mono">${esc(m.model)}</td>
                  <td>${esc(m.effort || 'N/D')}</td>
                  <td>${tier ? `<span class="badge badge-info">${esc(tier)}</span>` : '<span class="muted">—</span>'}</td>
                  <td class="num">${fmtNum(m.usageCalls ?? 0)}</td>
                  <td class="num">${fmtCompact(m.tokens ?? 0)}</td>
                  <td class="num">${fmtCompact(m.meanTokens ?? (m.usageCalls > 0 ? m.tokens / m.usageCalls : null))}</td>
                  <td class="num">${fmtPct(m.cacheHitPct)}</td>
                  <td class="num">${fmtLatency(m.latency?.p50)}</td>
                  <td class="num">${errs || rets ? `${fmtNum(errs)} / ${fmtNum(rets)}` : '<span class="muted">0 / 0</span>'}</td>
                  <td class="num">${formatMoneyOrMixed(m.apiEquivalent, m.currency || data.currency, m.byCurrency)}</td>
                </tr>`
            }).join('') || '<tr><td colspan="11" class="muted">Nessun dato modello disponibile.</td></tr>'}
          </tbody>
        </table>
      </div>
      ${renderPagerHtml('models', meta)}
    </section>
  `
  bindPagerEvents('models', state.modelsPager, () => renderModels(data))
}

function renderCosts(data) {
  const p = data.panels || {}
  const cur = data.currency || 'USD'
  const comparisons = data.comparisons || []
  const compMeta = paginateItems(comparisons, state.costComparisonsPager)
  const selectedComp = comparisons.find(s => s.baseline === data.selectedBaseline) || comparisons[0] || null
  const byProvider = data.byProvider || []
  const byModel = (data.byModel || []).filter(m => m.model !== 'codex-auto-review')
  syncBaselineSelect(data.baselines)
  el('content').innerHTML = `
    <div class="kpi-grid">
      <div class="card kpi-card"><div class="kpi-label">Equivalente API</div><div class="kpi-value">${formatMoney(p.apiEquivalent?.amount, cur)}</div><div class="kpi-sub">Copertura listini: ${fmtPct(p.apiEquivalent?.coveragePct)}</div></div>
      <div class="card kpi-card"><div class="kpi-label">Risparmio vs ${esc(selectedComp?.baselineLabel || state.baseline)}</div><div class="kpi-value">${formatMoney(selectedComp?.savingsAbsolute, selectedComp?.currency || cur)}</div><div class="kpi-sub">${fmtPct(selectedComp?.savingsPct)} a parità di token</div></div>
      <div class="card kpi-card"><div class="kpi-label">Riportato dal provider</div><div class="kpi-value">${formatMoney(p.providerReported?.amount, p.providerReported?.currency || 'USD')}</div><div class="kpi-sub">${fmtNum(p.providerReported?.rows || 0)} ricevute</div></div>
      <div class="card kpi-card"><div class="kpi-label">Sconto cache (separato)</div><div class="kpi-value">${formatMoney(p.cacheDiscount?.amount, 'USD')}</div><div class="kpi-sub">Mai sommato al risparmio</div></div>
    </div>

    <section class="card">
      <div class="section-head">
        <div>
          <h2>Confronto scenari</h2>
          <p class="muted">Confronta il consumo reale rispetto ai modelli di riferimento a parità di token (${esc(periodLabel(state.days))}).</p>
        </div>
        ${renderLegendHtml('costs')}
      </div>
      <div class="table-wrap">
        <table id="costComparisonTable">
          <thead><tr><th>Scenario</th><th class="num">Costo stimato</th><th class="num">Riferimento</th><th class="num">Differenza</th><th class="num">Risparmio %</th><th class="num">Copertura</th></tr></thead>
          <tbody>
            ${compMeta.slice.map(s => `
              <tr data-baseline="${esc(s.baseline)}">
                <td><strong>${esc(s.baselineLabel)}</strong>${s.currencyMismatch ? ' <span class="badge badge-warn">valute miste</span>' : ''}</td>
                <td class="num">${formatMoney(s.actualEquivalent, s.currency)}</td>
                <td class="num">${formatMoney(s.baselineEquivalent, s.currency)}</td>
                <td class="num">${formatMoney(s.savingsAbsolute, s.currency)} ${s.isCostIncrease ? '<span class="badge badge-err">aggravio</span>' : ''}</td>
                <td class="num">${fmtPct(s.savingsPct)}</td>
                <td class="num">${fmtPct(s.coveragePct)}</td>
              </tr>`).join('') || '<tr><td colspan="6" class="muted">Configura i listini in Impostazioni per calcolare gli scenari.</td></tr>'}
          </tbody>
        </table>
      </div>
      ${renderPagerHtml('costComparisons', compMeta)}
    </section>

    <div class="grid-2">
      <section class="card">
        <h2>Costi equivalenti per provider</h2>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Provider</th><th class="num">Chiamate</th><th class="num">Token</th><th class="num">Equiv. API</th></tr></thead>
            <tbody>
              ${byProvider.map(pr => `
                <tr>
                  <td><strong>${esc(pr.provider)}</strong></td>
                  <td class="num">${fmtNum(pr.requests)}</td>
                  <td class="num">${fmtCompact(pr.tokens)}</td>
                  <td class="num">${formatMoney(pr.apiEquiv, cur)}</td>
                </tr>`).join('') || '<tr><td colspan="4" class="muted">Nessun dato disponibile.</td></tr>'}
            </tbody>
          </table>
        </div>
      </section>
      <section class="card">
        <h2>Costi equivalenti per modello</h2>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Modello</th><th class="num">Chiamate</th><th class="num">Token</th><th class="num">Equiv. API</th></tr></thead>
            <tbody>
              ${byModel.slice(0, 15).map(m => `
                <tr>
                  <td class="mono">${esc(m.model)}</td>
                  <td class="num">${fmtNum(m.requests)}</td>
                  <td class="num">${fmtCompact(m.tokens)}</td>
                  <td class="num">${formatMoney(m.apiEquiv, cur)}</td>
                </tr>`).join('') || '<tr><td colspan="4" class="muted">Nessun dato disponibile.</td></tr>'}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `
  bindPagerEvents('costComparisons', state.costComparisonsPager, () => renderCosts(data))
}

function renderRecommendations(data) {
  const setup = data.setupSummary || null
  const items = data.items || []
  const warnings = items.filter(r => r.severity === 'warning')
  const suggestions = items.filter(r => r.severity === 'suggestion')
  const infos = items.filter(r => r.severity === 'info')

  const setupHtml = setup ? `
    <section class="card">
      <div class="section-head">
        <div>
          <h2>Setup attivo (<code>cxo</code> v4)</h2>
          <p class="muted">Preset: <strong>${esc(setup.preset)}</strong> · Stato: <strong>${setup.enabled ? 'attivo' : 'disattivato'}</strong> · Origine: <strong>${esc(setup.scopeSource)}</strong> · Profondità max: <strong>${fmtNum(setup.maxDepth)}</strong> · Parallelismo: <strong>${fmtNum(setup.parallel)}</strong></p>
        </div>
        <div class="row-actions">
          <span class="badge ${setup.enabled ? 'badge-ok' : 'badge-warn'}">${setup.enabled ? 'Orchestrazione attiva' : 'Disattivata'}</span>
          ${renderLegendHtml('recommendations')}
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Tier</th><th>Modello</th><th>Effort</th><th class="num">Chiamate</th><th class="num">Token</th><th class="num">Cache hit</th><th class="num">Latenza p50</th><th class="num">Errori / Retry</th><th>Stato</th></tr></thead>
          <tbody>
            ${(setup.tiers || []).map(t => {
              const badges = []
              if (!t.hasPricing) badges.push('<span class="badge badge-warn">no listino</span>')
              if (t.routerAvailable === false) badges.push('<span class="badge badge-err">assente nel router</span>')
              if (!badges.length) badges.push('<span class="badge badge-ok">OK</span>')
              return `
                <tr>
                  <td><strong>${esc(t.tier)}</strong></td>
                  <td class="mono">${esc(t.model)}</td>
                  <td>${esc(t.effort)}</td>
                  <td class="num">${fmtNum(t.observedCalls)}</td>
                  <td class="num">${fmtCompact(t.observedTokens)}</td>
                  <td class="num">${fmtPct(t.cacheHitPct)}</td>
                  <td class="num">${fmtLatency(t.latencyP50Ms)}</td>
                  <td class="num">${fmtPct(t.errorRatePct)} / ${fmtPct(t.retryRatePct)}</td>
                  <td>${badges.join(' ')}</td>
                </tr>`
            }).join('')}
          </tbody>
        </table>
      </div>
    </section>` : ''

  const renderCard = r => {
    const tone = r.severity === 'warning' ? 'badge-warn' : (r.severity === 'suggestion' ? 'badge-ok' : 'badge-info')
    return `
      <article class="card rec-card ${esc(r.severity)}">
        <div class="section-head" style="margin-bottom:6px">
          <div><span class="badge ${tone}">${esc(r.kind)}</span> <strong>${esc(r.title)}</strong></div>
        </div>
        <p>${esc(r.summary)}</p>
        ${r.command ? `<div class="rec-cmd"><code class="mono">${esc(r.command)}</code></div>` : ''}
        ${(r.limits || []).length ? `<div class="muted" style="margin-top:6px">${esc(r.limits.join(' · '))}</div>` : ''}
      </article>`
  }

  const actionable = [...warnings, ...suggestions]
  el('content').innerHTML = `
    ${setupHtml}
    <section class="card">
      <h2>Suggerimenti sul setup</h2>
      <p class="muted">Regole deterministiche locali (chiamate LLM: ${fmtNum(data.llmCalls || 0)} · soglia campioni: ${fmtNum(data.minSamples)} · ${fmtNum(actionable.length)} indicazioni · ${fmtNum(infos.length)} note informative).</p>
    </section>
    ${actionable.length
      ? actionable.map(renderCard).join('')
      : '<section class="card muted">Nessuna criticità rilevata sul preset attivo per il periodo selezionato.</section>'}
    ${infos.length ? `
      <details class="card rec-insufficient-details" open>
        <summary>Note informative (${fmtNum(infos.length)})</summary>
        <div class="rec-insufficient-list">${infos.map(renderCard).join('')}</div>
      </details>` : ''}
  `
}

function renderSettings(data) {
  syncBaselineSelect(data?.baselines)
  const s = data.settings || { sources: {} }
  const pricingJson = JSON.stringify(data.pricing || { version: 1, currency: 'USD', versions: [] }, null, 2)
  el('content').innerHTML = `
    <section class="card">
      <h2>Fonti e raccolta locale</h2>
      <div class="settings-row">
        <div><strong>Raccolta analytics attiva</strong><div class="muted">Sospendere interrompe i nuovi import senza eliminare lo storico esistente.</div></div>
        <input type="checkbox" id="setEnabled" ${s.enabled ? 'checked' : ''} />
      </div>
      <div class="settings-row">
        <div><strong>Codex nativo (opt-in)</strong><div class="muted">Lettura in sola lettura di state_5.sqlite e rollout JSONL (scoperta progetti, albero subagenti e token, zero prompt).</div></div>
        <input type="checkbox" id="srcCodex" ${s.sources?.codexNative ? 'checked' : ''} />
      </div>
      <div class="settings-row">
        <div><strong>Codex Router (opt-in)</strong><div class="muted">Lettura in sola lettura di usage-events.jsonl e cache-requests.jsonl (latenza, errori HTTP e ricevute provider).</div></div>
        <input type="checkbox" id="srcRouter" ${s.sources?.codexRouter ? 'checked' : ''} />
      </div>
      <div class="settings-row">
        <div><strong>Storico Orchestrator (v3)</strong><div class="muted">Importa eventuali run storici pre-v4 in .orchestrator/runs.</div></div>
        <input type="checkbox" id="srcOrch" ${s.sources?.orchestrator ? 'checked' : ''} />
      </div>
      <div style="margin-top:12px">
        <button id="btnSaveSettings" class="btn btn-primary" type="button">Salva preferenze fonti</button>
      </div>
    </section>

    <section class="card">
      <h2>Listini prezzi (pricing.json)</h2>
      <p class="muted">Definisci tariffe verificate per 1M token. I modelli senza listino restano N/D.${data.pricing?.updatedAt ? ` Ultimo aggiornamento: <strong>${esc(fmtDateShort(data.pricing.updatedAt))}</strong>.` : ''}</p>
      ${data.pricing?.note ? `<p class="muted" style="margin-top:-6px">${esc(data.pricing.note)}</p>` : ''}
      <textarea id="pricingEditor" rows="10" style="width:100%" class="mono">${esc(pricingJson)}</textarea>
      <div class="row-actions" style="margin-top:10px">
        <button id="btnSavePricing" class="btn" type="button">Salva listini</button>
        <button id="btnPreviewOpenRouterPricing" class="btn" type="button">Anteprima OpenRouter</button>
        <button id="btnSyncOpenRouterPricing" class="btn btn-primary" type="button">↻ Aggiorna listini da OpenRouter</button>
      </div>
      <div id="openRouterSyncResult" class="hidden" style="margin-top:12px"></div>
    </section>

    <section class="card">
      <h2>Cancellazione selettiva</h2>
      <p class="muted">La cancellazione inserisce marcatori minimi (tombstone) per evitare la reimportazione. I registri originali di Codex e del Router non vengono mai eliminati.</p>
      <button id="btnPurgeAll" class="btn btn-danger" type="button">Elimina tutti i dati analytics locali</button>
    </section>
  `
  el('btnSaveSettings')?.addEventListener('click', async () => {
    try {
      await apiPost('/api/settings', {
        enabled: el('setEnabled').checked,
        sources: {
          orchestrator: el('srcOrch').checked,
          codexNative: el('srcCodex').checked,
          codexRouter: el('srcRouter').checked,
        },
      })
      showToast('Impostazioni fonti salvate.')
    } catch (err) {
      showToast('Errore: ' + err.message)
    }
  })
  el('btnSavePricing')?.addEventListener('click', async () => {
    try {
      const parsed = JSON.parse(el('pricingEditor').value)
      await apiPost('/api/pricing', parsed)
      apiGet('/api/settings').then(d => syncBaselineSelect(d?.baselines)).catch(() => {})
      showToast('Listini prezzi salvati.')
    } catch (err) {
      showToast('JSON listini non valido: ' + err.message)
    }
  })
  const renderOpenRouterSummary = res => {
    const box = el('openRouterSyncResult')
    if (!box) return
    const matched = Array.isArray(res?.matchedModels) ? res.matchedModels : []
    const unmatched = Array.isArray(res?.unmatchedModels) ? res.unmatchedModels : []
    const changedCount = matched.filter(m => m.changed === true).length
    const statusBadge = res?.dryRun
      ? '<span class="badge badge-warn">Anteprima non salvata</span>'
      : '<span class="badge badge-ok">Listini salvati</span>'
    const rowsHtml = matched.map(m => {
      const badge = m.source === 'zero-cost'
        ? '<span class="badge badge-neutral">gratuito</span>'
        : (m.changed ? '<span class="badge badge-ok">aggiornato</span>' : '<span class="badge badge-info">invariato</span>')
      return `
        <tr>
          <td class="mono">${esc(m.model)}</td>
          <td class="mono muted">${esc(m.openRouterId || '—')}</td>
          <td class="num">${m.input_per_m !== null && m.input_per_m !== undefined ? fmtNum(m.input_per_m) : 'N/D'}</td>
          <td class="num">${m.cache_per_m !== null && m.cache_per_m !== undefined ? fmtNum(m.cache_per_m) : 'N/D'}</td>
          <td class="num">${m.output_per_m !== null && m.output_per_m !== undefined ? fmtNum(m.output_per_m) : 'N/D'}</td>
          <td>${badge}</td>
        </tr>`
    }).join('')
    const unmatchedHtml = unmatched.length
      ? `<p class="muted" style="margin-top:8px"><strong>Senza listino pubblico su OpenRouter (${fmtNum(unmatched.length)}):</strong> ${unmatched.map(u => `<code class="mono">${esc(u.model)}</code>`).join(', ')}. Puoi inserirli manualmente nell’editor JSON o lasciarli <code>N/D</code>.</p>`
      : `<p class="muted" style="margin-top:8px">Tutti i modelli osservati e del preset hanno una regola di listino.</p>`
    box.classList.remove('hidden')
    box.innerHTML = `
      <div class="section-head" style="margin-bottom:6px">
        <div>${statusBadge} <span class="muted">${fmtNum(matched.length)} abbinati · <strong>${fmtNum(changedCount)}</strong> variati · ${fmtNum(unmatched.length)} non abbinati</span></div>
      </div>
      <div class="table-wrap" style="max-height:280px;overflow-y:auto">
        <table>
          <thead><tr><th>Modello</th><th>ID OpenRouter</th><th class="num">Input $/1M</th><th class="num">Cache $/1M</th><th class="num">Output $/1M</th><th>Stato</th></tr></thead>
          <tbody>${rowsHtml || '<tr><td colspan="6" class="muted">Nessun modello abbinato.</td></tr>'}</tbody>
        </table>
      </div>
      ${unmatchedHtml}`
  }

  const runOpenRouterSync = async (dryRun) => {
    const previewBtn = el('btnPreviewOpenRouterPricing')
    const syncBtn = el('btnSyncOpenRouterPricing')
    if (previewBtn) previewBtn.disabled = true
    if (syncBtn) syncBtn.disabled = true
    try {
      const res = await apiPost('/api/pricing/sync-openrouter', { dryRun })
      renderOpenRouterSummary(res)
      if (!dryRun) {
        if (res?.pricing) el('pricingEditor').value = JSON.stringify(res.pricing, null, 2)
        apiGet('/api/settings').then(d => syncBaselineSelect(d?.baselines)).catch(() => {})
      }
      const changedCount = Array.isArray(res?.matchedModels) ? res.matchedModels.filter(m => m.changed === true).length : 0
      const unmatched = Array.isArray(res?.unmatchedModels) ? res.unmatchedModels.length : 0
      showToast(dryRun
        ? `Anteprima OpenRouter: ${changedCount} prezzi variati su ${res?.updatedCount ?? 0} abbinati${unmatched ? `, ${unmatched} non abbinati` : ''}.`
        : `Listini salvati da OpenRouter (${changedCount} variati, ${res?.updatedCount ?? 0} abbinati${unmatched ? `, ${unmatched} non abbinati` : ''}).`)
    } catch (err) {
      showToast('Errore sync OpenRouter: ' + err.message)
    } finally {
      if (previewBtn) previewBtn.disabled = false
      if (syncBtn) syncBtn.disabled = false
    }
  }

  el('btnPreviewOpenRouterPricing')?.addEventListener('click', () => runOpenRouterSync(true))
  el('btnSyncOpenRouterPricing')?.addEventListener('click', () => runOpenRouterSync(false))
  el('btnPurgeAll')?.addEventListener('click', async () => {
    if (!confirm('Eliminare definitivamente tutti i dati nel database analytics locale?')) return
    try {
      await apiPost('/api/delete', { all: true })
      showToast('Database analytics svuotato.')
    } catch (err) {
      showToast('Errore: ' + err.message)
    }
  })
}

function buildViewHash(view) {
  const params = new URLSearchParams()
  params.set('view', VIEW_LABELS[view] ? view : 'overview')
  return `#${params.toString()}`
}

function parseViewHash() {
  const raw = String(window.location.hash || '').replace(/^#/, '')
  const params = new URLSearchParams(raw)
  const v = params.get('view')
  return v && VIEW_LABELS[v] ? v : 'overview'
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

function navigateToView(view, { push = true } = {}) {
  const target = VIEW_LABELS[view] ? view : 'overview'
  state.view = target
  syncNavActive(target)
  const hash = buildViewHash(target)
  if (push && hash !== window.location.hash) {
    history.pushState({ view: target }, '', hash)
  }
  loadCurrentView()
}

async function loadCurrentView() {
  disposeCharts()
  el('breadcrumb').textContent = `Globale / ${VIEW_LABELS[state.view] || state.view}`

  try {
    const qs = queryParams()
    if (state.view === 'overview') {
      const [ov, savings] = await Promise.all([apiGet(`/api/overview?${qs}`), fetchSavingsModes()])
      updateCoverageBanner(ov)
      return renderOverview(ov, savings)
    }
    if (state.view === 'chats') return renderChats(await apiGet(`/api/chats?${qs}`))
    if (state.view === 'projects') return renderProjects(await apiGet(`/api/projects?${qs}`))
    if (state.view === 'models') return renderModels(await apiGet(`/api/models?${qs}`))
    if (state.view === 'costs') return renderCosts(await apiGet(`/api/costs?${qs}`))
    if (state.view === 'recommendations') return renderRecommendations(await apiGet(`/api/recommendations?${qs}`))
    if (state.view === 'settings') return renderSettings(await apiGet('/api/settings'))
  } catch (err) {
    el('content').innerHTML = `<section class="card"><h2>Errore caricamento vista</h2><p class="muted">${esc(err.message)}</p></section>`
  }
}

function setupEvents() {
  const menuBtn = el('btnMenuToggle')
  const sidebar = el('sidebar')
  if (menuBtn && sidebar) {
    menuBtn.addEventListener('click', () => {
      const open = sidebar.classList.toggle('nav-open')
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false')
    })
  }
  for (const btn of el('navList').querySelectorAll('[data-view]')) {
    btn.addEventListener('click', () => navigateToView(btn.getAttribute('data-view'), { push: true }))
  }
  window.addEventListener('popstate', event => {
    const v = event.state?.view && VIEW_LABELS[event.state.view] ? event.state.view : parseViewHash()
    navigateToView(v, { push: false })
  })
  el('filterDays')?.addEventListener('change', e => {
    state.days = e.target.value
    state.chatsPager.page = 1
    state.projectsPager.page = 1
    state.modelsPager.page = 1
    state.costComparisonsPager.page = 1
    loadCurrentView()
  })
  el('filterBaseline')?.addEventListener('change', e => {
    state.baseline = e.target.value
    state.chatsPager.page = 1
    state.projectsPager.page = 1
    state.modelsPager.page = 1
    state.costComparisonsPager.page = 1
    loadCurrentView()
  })
  el('btnTheme')?.addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'
    document.documentElement.setAttribute('data-theme', cur)
    localStorage.setItem('cxo-theme', cur)
    loadCurrentView()
  })
  el('btnSync')?.addEventListener('click', async () => {
    try {
      const res = await apiPost('/api/sync', {})
      showToast(res.skipped ? res.reason : 'Sincronizzazione completata.')
      loadCurrentView()
    } catch (err) {
      showToast('Errore sync: ' + err.message)
    }
  })
  el('btnExportModelsCsv')?.addEventListener('click', () => { window.location.href = `/api/export/models.csv?${queryParams()}` })
  el('btnExportChatsCsv')?.addEventListener('click', () => { window.location.href = `/api/export/chats.csv?${queryParams()}` })
  el('btnExportJson')?.addEventListener('click', () => { window.location.href = `/api/export/json?${queryParams()}` })
  window.addEventListener('resize', () => {
    for (const c of state.charts) { try { c.resize() } catch {} }
  })
  document.addEventListener('click', event => {
    const target = event.target instanceof Element ? event.target : null
    for (const d of document.querySelectorAll('details.legend-details[open]')) {
      if (!target || !d.contains(target)) d.removeAttribute('open')
    }
  })
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return
    for (const d of document.querySelectorAll('details.legend-details[open], details.banner-help[open]')) {
      d.removeAttribute('open')
    }
  })

  try {
    const es = new EventSource('/api/events')
    es.addEventListener('synced', () => { loadCurrentView() })
    es.onerror = () => { const s = el('connectionStatus'); if (s) s.textContent = '○ Disconnesso' }
    es.onopen = () => { const s = el('connectionStatus'); if (s) s.textContent = '● Locale (live)' }
  } catch {}
}

async function refreshHookStatus() {
  const banner = el('hookWarning')
  try {
    const { warning } = await apiGet('/api/hook-status')
    banner.textContent = warning || ''
    banner.classList.toggle('hidden', !warning)
  } catch {
    banner.textContent = 'Verifica del trust non disponibile. Esegui cxo setup verify.'
    banner.classList.remove('hidden')
  }
}

async function init() {
  refreshHookStatus()
  window.addEventListener('focus', refreshHookStatus)
  setInterval(() => {
    if (!document.hidden) refreshHookStatus()
  }, 60_000)
  const savedTheme = localStorage.getItem('cxo-theme')
  if (savedTheme === 'dark' || savedTheme === 'light') {
    document.documentElement.setAttribute('data-theme', savedTheme)
  }
  try {
    const sess = await apiGet('/api/session')
    state.csrfToken = sess.csrfToken
  } catch {}
  setupEvents()
  state.view = parseViewHash()
  syncNavActive(state.view)
  history.replaceState({ view: state.view }, '', buildViewHash(state.view))
  await loadCurrentView()
  apiGet('/api/settings').then(d => syncBaselineSelect(d?.baselines)).catch(() => {})
}

init()
