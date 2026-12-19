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
        d.innerHTML = `<h3>Dettaglio albero deleghe (Demo)</h3><div class="tree-block">Astra medium · supervisore\n├── TU-01 · Analisi\n│   └── Luna medium · verificato\n├── TU-02 · Implementazione\n│   ├── DeepSeek Flash max · fallito\n│   └── Astra medium · recupero verificato\n└── TU-03 · Revisione\n    └── Astra medium · verificato</div>`
        return
      }
      try {
        const qs = queryParams()
        const detail = await apiGet(`/api/chats/${encodeURIComponent(id)}${qs ? '?' + qs : ''}`)
        const lines = []
        for (const r of detail.tree || []) {
          const stLabel = r.isStale ? `${r.status} [stale]` : r.status
          lines.push(`TU ${r.runId.slice(0, 8)} · ${r.role} / ${r.category} · L${r.level ?? '?'} · ${stLabel}`)
          for (const a of r.attempts || []) {
            lines.push(`  ├── tentativo #${a.attempt} (${a.stage}) · ${a.observed_model || 'N/D'} ${a.observed_effort || ''} · ${a.outcome || 'in corso'}`)
          }
        }
        const d = el('chatDetail')
        d.classList.remove('hidden')
        d.innerHTML = `<h3>Dettaglio chat · ${esc(detail.thread?.pseudonym || id)}</h3>
          <p class="muted">Supervisore: ${fmtCompact(detail.supervisorTotals?.tokens ?? 0)} token · Worker: ${fmtCompact(detail.workerTotals?.tokens ?? 0)} token · Recuperi: ${fmtCompact(detail.recoveryTotals?.tokens ?? 0)} token · Totale: ${fmtCompact(detail.totals?.tokens ?? 0)} token</p>
          <div class="tree-block">${esc(lines.join('\n') || 'Nessuna Task Unit registrata.')}</div>`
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
                <td>${state.demo ? '—' : `<button class="btn btn-danger" data-del-project="${esc(p.id)}" type="button">Elimina</button>`}</td>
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

const VIEW_LABELS = {
  overview: 'Panoramica',
  chats: 'Conversazioni',
  projects: 'Progetti',
  models: 'Modelli ed effort',
  tasks: 'Specializzazioni',
  costs: 'Costi e risparmio',
  orchestration: 'Orchestrazione',
  recommendations: 'Suggerimenti',
  settings: 'Impostazioni',
}

async function loadCurrentView() {
  disposeCharts()
  el('breadcrumb').textContent = `${state.demo ? 'Demo' : 'Globale'} / ${VIEW_LABELS[state.view] || state.view}`
  el('demoBanner').classList.toggle('hidden', !state.demo)

  try {
    if (state.demo) {
      state.demoData ||= await apiGet('/api/demo')
      updateCoverageBanner(state.demoData.overview)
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
      for (const b of el('navList').querySelectorAll('[data-view]')) b.classList.remove('active')
      btn.classList.add('active')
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
    loadCurrentView()
  })
  el('filterDays').addEventListener('change', e => {
    state.days = e.target.value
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
