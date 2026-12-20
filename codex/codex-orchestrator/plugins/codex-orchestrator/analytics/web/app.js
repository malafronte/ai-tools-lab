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
  return new Intl.NumberFormat('it-IT').format(Number(n))
}

function fmtCompact(n) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return 'N/D'
  const v = Number(n)
  if (v >= 1e6) return `${(v / 1e6).toFixed(1).replace('.', ',')} M`
  if (v >= 1e3) return `${(v / 1e3).toFixed(1).replace('.', ',')} K`
  return String(v)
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
  try {
    return new Intl.NumberFormat('it-IT', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 6,
    }).format(Number(value))
  } catch {
    return `${Number(value).toFixed(4).replace('.', ',')} ${currency}`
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

function queryParams() {
  const p = new URLSearchParams()
  if (state.days) p.set('days', state.days)
  if (state.baseline) p.set('baseline', state.baseline)
  if (state.costMode) p.set('mode', state.costMode)
  return p.toString()
}

async function apiGet(path) {
  const resp = await fetch(path, { credentials: 'same-origin' })
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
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

function renderOverview(data) {
  const k = data.kpis
  const content = el('content')
  content.innerHTML = `
    <div class="kpi-grid">
      <div class="card kpi-card"><div class="kpi-label">Conversazioni principali</div><div class="kpi-value">${fmtNum(k.chatsObserved)}</div><div class="kpi-sub">${fmtNum(k.subagentThreadsObserved ?? 0)} subagenti · ${fmtNum(k.totalThreadsObserved ?? k.chatsObserved)} thread totali</div></div>
      <div class="card kpi-card"><div class="kpi-label">Task Unit completate</div><div class="kpi-value">${fmtNum(k.taskUnitsCompleted)}</div><div class="kpi-sub">su ${fmtNum(k.taskUnitsTotal)} avviate</div></div>
      <div class="card kpi-card"><div class="kpi-label">Chiamate ai modelli</div><div class="kpi-value">${fmtNum(k.modelCalls)}</div><div class="kpi-sub">Token: ${fmtCompact(k.totalTokens)}</div></div>
      <div class="card kpi-card"><div class="kpi-label">Equivalente API</div><div class="kpi-value">${formatMoneyDisplay(k.apiEquivalent, k.currency, k.byCurrency)}</div><div class="kpi-sub">${k.mixedCurrencies ? 'Valute multiple · conversione non configurata' : `Listino locale (${esc(k.currency)})`}</div></div>
      <div class="card kpi-card"><div class="kpi-label">Risparmio stimato</div><div class="kpi-value">${formatMoney(k.savingsAbsolute, k.currency)}</div><div class="kpi-sub">${fmtPct(k.savingsPct)} vs riferimento · cop. ${fmtPct(k.costCoveragePct)}</div></div>
      <div class="card kpi-card"><div class="kpi-label">Successo autonomo</div><div class="kpi-value">${fmtPct(k.autonomousPct)}</div><div class="kpi-sub">N=${fmtNum(k.evaluatedAttempts)} valutabili</div></div>
      <div class="card kpi-card"><div class="kpi-label">Escalation</div><div class="kpi-value">${fmtPct(k.escalationPct)}</div><div class="kpi-sub">Sostituzioni per difficoltà</div></div>
      <div class="card kpi-card"><div class="kpi-label">Cache input</div><div class="kpi-value">${fmtPct(k.cacheHitPct)}</div><div class="kpi-sub">Sulle sole righe confrontabili</div></div>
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

function renderChats(data) {
  const items = data.items || []
  el('content').innerHTML = `
    <section class="card">
      <h2>Conversazioni attribuibili</h2>
      <p class="muted">Gli identificativi sono pseudonimizzati. Le attività prive di chat verificabile sono raccolte in una voce separata.</p>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Chat</th><th>Progetto</th><th class="num">Task</th><th class="num">Superv.</th><th class="num">Worker</th><th class="num">Recuperi</th><th class="num">Totale</th><th class="num">Equiv. API</th><th class="num">Risparmio</th></tr></thead>
          <tbody>
            ${items.map(c => `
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
    </section>
    <section id="chatDetail" class="card hidden"></section>
  `
  for (const btn of el('content').querySelectorAll('[data-chat-id]')) {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-chat-id')
      if (state.demo) {
        const d = el('chatDetail')
        d.classList.remove('hidden')
        d.innerHTML = `<div class="section-head">
            <h3>Dettaglio albero deleghe (Demo)</h3>
            <button class="btn btn-small" type="button" data-review-scope="thread" data-thread-id="${esc(id)}">Review Loop della chat</button>
          </div>
          <div class="tree-block">Astra medium · supervisore
├── TU-01 · Analisi
│   └── Luna medium · verificato
├── TU-02 · Implementazione
│   ├── DeepSeek Flash max · fallito
│   └── Astra medium · recupero verificato
└── TU-03 · Revisione
    └── Astra medium · verificato</div>`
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
        const d = el('chatDetail')
        d.classList.remove('hidden')
        d.innerHTML = `<div class="section-head">
            <h3>Dettaglio chat · ${esc(detail.thread?.pseudonym || id)}</h3>
            <button class="btn btn-small" type="button" data-review-scope="thread" data-thread-id="${esc(id)}">Review Loop della chat</button>
          </div>
          <p class="muted">Supervisore: ${fmtCompact(detail.supervisorTotals?.tokens ?? 0)} token · Worker: ${fmtCompact(detail.workerTotals?.tokens ?? 0)} token · Recuperi: ${fmtCompact(detail.recoveryTotals?.tokens ?? 0)} token · Totale: ${fmtCompact(detail.totals?.tokens ?? 0)} token</p>
          <div class="tree-block tu-tree">${treeRows.join('') || '<span class="muted">Nessuna Task Unit registrata.</span>'}</div>`
      } catch (err) {
        showToast('Errore caricamento dettaglio: ' + err.message)
      }
    })
  }
}

function renderProjects(data) {
  const items = data.items || []
  el('content').innerHTML = `
    <section class="card">
      <h2>Repository e cartelle</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Progetto</th><th>Hash radice</th><th>Tipo</th><th class="num">Task</th><th class="num">Successo</th><th class="num">Token</th><th class="num">Equiv. API</th><th>Setup</th><th>Azioni</th></tr></thead>
          <tbody>
            ${items.map(p => `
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
    </section>
  `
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
  el('content').innerHTML = `
    <section class="card">
      <h2>Performance modello ed effort</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Provider</th><th>Modello</th><th>Effort</th><th>Fase</th><th class="num">Tentativi</th><th class="num">Autonomi</th><th class="num">Assistiti</th><th class="num">Falliti</th><th class="num">Wilson 95%</th><th class="num">Token</th><th class="num">Equiv. API</th><th class="num">Costo/succ.</th><th class="num">Strategia</th><th class="num">Cop.</th><th class="num">Soddisf.</th></tr></thead>
          <tbody>
            ${items.map(m => `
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
    </section>
    ${mixedStrategies.length ? `
      <section class="card">
        <h2>Strategie miste</h2>
        <p class="muted">Percorsi con più modelli o effort nello stesso tentativo: il costo resta associato alla strategia complessiva.</p>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Percorso</th><th class="num">Task verificati</th><th class="num">Token</th><th class="num">Costo osservato/task</th><th class="num">Costo effettivo/task</th></tr></thead>
            <tbody>
              ${mixedStrategies.map(ms => `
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
      </section>
    ` : ''}
  `
}

function renderTasks(data) {
  const cats = data.categories || []
  const cols = data.columns || []
  const cellMap = new Map((data.cells || []).map(c => [`${c.category}|||${c.column}`, c]))
  const heatData = []
  cats.forEach((cat, yi) => {
    cols.forEach((col, xi) => {
      const c = cellMap.get(`${cat}|||${col}`)
      if (c && c.autonomousPct !== null) heatData.push([xi, yi, c.autonomousPct])
    })
  })

  el('content').innerHTML = `
    <section class="card">
      <h2>Specializzazioni · Categoria × Modello/Effort</h2>
      <p class="muted">Soglia minima campione: ${fmtNum(data.minSamples)}. Le celle con pochi campioni sono marcate come insufficienti.</p>
      <div id="chartHeatmap" class="chart-box" style="height:360px"></div>
    </section>
    <section class="card">
      <h3>Alternativa tabellare</h3>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Categoria</th>${cols.map(c => `<th class="num mono">${esc(c)}</th>`).join('')}</tr></thead>
          <tbody>
            ${cats.map(cat => `
              <tr>
                <td><strong>${esc(cat)}</strong></td>
                ${cols.map(col => {
                  const c = cellMap.get(`${cat}|||${col}`)
                  if (!c) return '<td class="num muted">N/D</td>'
                  const badge = c.insufficientSample ? '<span class="badge badge-warn">n&lt;min</span>' : ''
                  return `<td class="num">${fmtPct(c.autonomousPct)} <span class="muted">(n=${c.samples})</span> ${badge}</td>`
                }).join('')}
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </section>
  `
  if (cols.length && heatData.length) {
    makeChart('chartHeatmap', {
      tooltip: { position: 'top' },
      xAxis: { type: 'category', data: cols, axisLabel: { rotate: 20 } },
      yAxis: { type: 'category', data: cats },
      visualMap: { min: 50, max: 100, calculable: true, orient: 'horizontal', left: 'center', bottom: 0 },
      series: [{ type: 'heatmap', data: heatData, label: { show: true, formatter: p => `${p.data[2]}%` } }],
    })
  }
}

function renderCosts(data) {
  const p = data.panels || {}
  const cur = data.currency || 'USD'
  const mode = data.mode || state.costMode || 'constant_tokens'
  const isPerTask = mode === 'per_verified_task'
  const comparisons = data.comparisons || []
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
  if (data.baselines && typeof data.baselines === 'object') {
    const baseSel = el('filterBaseline')
    if (baseSel) {
      const current = state.baseline
      baseSel.innerHTML = Object.entries(data.baselines)
        .map(([k, v]) => `<option value="${esc(k)}" ${k === current ? 'selected' : ''}>Ref: ${esc(v.label || k)}</option>`)
        .join('')
    }
  }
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
            ${comparisons.map(s => isPerTask ? `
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
      ${isPerTask ? `<p class="muted">La tabella confronta esclusivamente i task interamente confrontabili nella stessa valuta: costo corrente, costo alternativo, risparmio e percentuale derivano dallo stesso campione con almeno un risultato verificato. Il costo osservato e la spesa delle attività in corso sono indicatori canonici separati.</p>${selectedComp?.reason ? `<p class="muted" id="costComparisonReason">${esc(selectedComp.reason)}</p>` : ''}` : ''}
    </section>
  `
  const sel = el('costModeSelect')
  if (sel) {
    sel.addEventListener('change', e => {
      state.costMode = e.target.value
      loadCurrentView()
    })
  }
}

function renderOrchestration(data) {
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
  `
}

function renderRecommendations(data) {
  const items = data.items || []
  el('content').innerHTML = `
    <section class="card">
      <h2>Suggerimenti statistici locali</h2>
      <p class="muted">Generati con regole deterministiche (chiamate LLM: ${fmtNum(data.llmCalls || 0)} · soglia minima campioni: ${fmtNum(data.minSamples)}).</p>
    </section>
    ${items.map(r => `
      <article class="card rec-card ${esc(r.severity)}">
        <div>
          <span class="badge ${r.severity === 'warning' ? 'badge-warn' : r.severity === 'suggestion' ? 'badge-ok' : 'badge-info'}">${esc(r.kind)}</span>
          <strong> ${esc(r.title)}</strong>
        </div>
        <p>${esc(r.summary)}</p>
        <div class="muted">${esc((r.limits || []).join(' · '))}</div>
        ${r.actionable && !state.demo ? `<div><button class="btn" data-sim-rec="${esc(r.id)}" type="button">Simula (sola lettura)</button></div>` : ''}
      </article>
    `).join('') || '<section class="card muted">Nessun suggerimento disponibile per il periodo selezionato.</section>'}
  `
  for (const btn of el('content').querySelectorAll('[data-sim-rec]')) {
    btn.addEventListener('click', async () => {
      try {
        const res = await apiPost(`/api/recommendations/simulate?${queryParams()}`, {
          id: btn.getAttribute('data-sim-rec'),
          days: state.days ? Number(state.days) : null,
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
      <div style="margin-top:10px">
        <button id="btnSavePricing" class="btn" type="button"${state.demo ? ' disabled aria-disabled="true"' : ''}>Salva listini</button>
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
      showToast('Listini prezzi salvati.')
    } catch (err) {
      showToast('JSON listini non valido: ' + err.message)
    }
  })
  el('btnSavePricing').addEventListener('keydown', () => {})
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
    ${reviewScopeChips(projects)}
  `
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
    <p class="muted">Filtro temporale attuale: ${f.from || f.to ? `${f.from ? `dal ${esc(f.from)}` : ''}${f.to ? ` al ${esc(f.to)}` : ''}` : (state.days ? `ultimi ${esc(state.days)} giorni` : 'tutto lo storico')}.</p>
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
          <th>Costi</th><th class="num">Copertura</th><th>Qualità dati</th><th>Aggiornata</th><th>Azione</th>
        </tr></thead>
        <tbody>
          ${campaigns.map(c => {
            const residual = c.maxRounds !== null && c.maxRounds !== undefined && c.round !== null && c.round !== undefined
              ? fmtNum(Math.max(0, Number(c.maxRounds) - Number(c.round)))
              : 'N/D'
            const covered = c.coverage === null || c.coverage === undefined ? 'N/D' : reviewFractionPct(c.coverage)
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
  el('content').innerHTML = `
    <div id="reviewView" class="review-view">
      <section class="card review-header-card">
        <div class="section-head">
          <div>
            <h2>Review Loop</h2>
            <p class="muted">Vista in sola lettura delle campagne importate. Nessuna chiamata a pagamento viene eseguita per calcolare statistiche o aprire questa schermata.</p>
          </div>
          <div class="review-export-actions" aria-label="Esportazioni Review Loop">
            <button class="btn btn-small" id="btnExportReviewsCsv" type="button" data-review-export="reviews.csv">CSV campagne</button>
            <button class="btn btn-small" id="btnExportFindingsCsv" type="button" data-review-export="review-findings.csv">CSV difetti</button>
            <button class="btn btn-small" id="btnExportReviewsJson" type="button" data-review-export="reviews.json">JSON</button>
          </div>
        </div>
        ${state.demo ? '<p class="badge badge-warn">Dati sintetici demo: filtri, dettaglio ed export usano solo il campione demo.</p>' : ''}
        ${reviewFiltersHtml(projects)}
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
    params.set('days', state.days)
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
        <div class="kpi-label">Costo e copertura</div>
        <div class="kpi-value review-detail-cost">${reviewCostLines(c.costs, true)}</div>
        <div class="kpi-sub">copertura campagne: ${reviewFractionPct(c.coverage)} · ${c.complete ? 'completa' : 'parziale'}</div>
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
  const fromMs = f.from ? Date.parse(reviewDateBound(f.from, false)) : (state.days ? Date.now() - Number(state.days) * 86400000 : NaN)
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

function openReviewLoopWithScope(scope, dataset = {}) {
  resetReviewFilters()
  if (scope === 'project') state.review.filters.projectId = dataset.projectId || ''
  if (scope === 'thread') state.review.filters.threadId = dataset.threadId || ''
  if (scope === 'run') {
    state.review.filters.threadId = dataset.threadId || ''
    state.review.filters.runId = dataset.runId || ''
  }
  state.view = 'reviews'
  for (const btn of el('navList').querySelectorAll('[data-view]')) {
    const active = btn.getAttribute('data-view') === 'reviews'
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
  loadCurrentView()
}

const VIEW_LABELS = {
  overview: 'Panoramica',
  chats: 'Conversazioni',
  projects: 'Progetti',
  models: 'Modelli ed effort',
  tasks: 'Specializzazioni',
  costs: 'Costi e risparmio',
  orchestration: 'Orchestrazione',
  reviews: 'Review Loop',
  recommendations: 'Suggerimenti',
  settings: 'Impostazioni',
}

async function loadCurrentView() {
  disposeCharts()
  const reviewSeq = ++state.review.loadSeq
  el('breadcrumb').textContent = `${state.demo ? 'Demo' : 'Globale'} / ${VIEW_LABELS[state.view] || state.view}`
  el('demoBanner').classList.toggle('hidden', !state.demo)

  try {
    if (state.demo) {
      state.demoData ||= await apiGet('/api/demo')
      updateCoverageBanner(state.demoData.overview)
      if (state.view === 'reviews') return loadReviewsView(reviewSeq)
      if (state.view === 'overview') return renderOverview(state.demoData.overview)
      if (state.view === 'chats') return renderChats(state.demoData.chats)
      if (state.view === 'projects') return renderProjects(state.demoData.projects)
      if (state.view === 'models') return renderModels(state.demoData.models)
      if (state.view === 'tasks') return renderTasks(state.demoData.tasks)
      if (state.view === 'costs') return renderCosts(state.demoData.costs)
      if (state.view === 'orchestration') return renderOrchestration(state.demoData.orchestration)
      if (state.view === 'recommendations') return renderRecommendations(state.demoData.recommendations)
      if (state.view === 'settings') return renderSettings({ settings: { enabled: true, sources: { orchestrator: true } }, pricing: { version: 1, currency: 'USD', versions: [] } })
      return
    }

    const qs = queryParams()
    if (state.view === 'reviews') return loadReviewsView(reviewSeq)
    if (state.view === 'overview') {
      const ov = await apiGet(`/api/overview?${qs}`)
      updateCoverageBanner(ov)
      return renderOverview(ov)
    }
    if (state.view === 'chats') return renderChats(await apiGet(`/api/chats?${qs}`))
    if (state.view === 'projects') return renderProjects(await apiGet(`/api/projects?${qs}`))
    if (state.view === 'models') return renderModels(await apiGet(`/api/models?${qs}`))
    if (state.view === 'tasks') return renderTasks(await apiGet(`/api/tasks?${qs}`))
    if (state.view === 'costs') return renderCosts(await apiGet(`/api/costs?${qs}`))
    if (state.view === 'orchestration') return renderOrchestration(await apiGet(`/api/orchestration?${qs}`))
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
    btn.addEventListener('click', () => {
      for (const b of el('navList').querySelectorAll('[data-view]')) {
        b.classList.remove('active')
        b.removeAttribute('aria-current')
      }
      btn.classList.add('active')
      btn.setAttribute('aria-current', 'page')
      state.view = btn.getAttribute('data-view')
      if (sidebar && menuBtn && window.innerWidth <= 900) {
        sidebar.classList.remove('nav-open')
        menuBtn.setAttribute('aria-expanded', 'false')
      }
      loadCurrentView()
    })
  }
  el('demoModeToggle').addEventListener('change', e => {
    state.demo = e.target.checked
    const reviewDialog = el('reviewDetailDialog')
    if (reviewDialog && reviewDialog.open) reviewDialog.close()
    loadCurrentView()
  })
  el('filterDays').addEventListener('change', e => {
    state.days = e.target.value
    if (state.view === 'reviews') {
      state.review.filters.from = ''
      state.review.filters.to = ''
      state.review.filters.page = 1
    }
    loadCurrentView()
  })
  el('filterBaseline').addEventListener('change', e => {
    state.baseline = e.target.value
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
    const target = event.target instanceof Element ? event.target.closest('[data-review-scope]') : null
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
    es.onerror = () => {
      el('connectionStatus').textContent = '○ Disconnesso'
    }
    es.onopen = () => {
      el('connectionStatus').textContent = '● Locale (live)'
    }
  } catch {}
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
  await loadCurrentView()
}

init()
