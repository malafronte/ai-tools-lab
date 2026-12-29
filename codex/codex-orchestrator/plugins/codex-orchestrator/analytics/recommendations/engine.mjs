import fs from 'node:fs'
import { join } from 'node:path'
import { loadConfigWithMeta, TIERS } from '../../config.mjs'
import { isAutoReview, findPricingRule, nanoToUnits } from '../metrics/costs.mjs'
import { percentiles, wilson95 } from '../metrics/queries.mjs'
import { sha256Hex } from '../paths.mjs'
import {
  formatStrategyPath,
  strategyStepsKey,
  normalizeModelIdentity,
  modelIdentityKey,
  formatModelIdentity,
  buildCanonicalRunStrategy,
  MIXED_CONFIDENCES,
  isExecutedAttempt,
  isUnavailableAttempt,
} from '../metrics/economics.mjs'

function loadRouterModelSlugs(codexHome) {
  if (!codexHome) return null
  const file = join(codexHome, 'codex-router', 'merged-models.json')
  try {
    if (!fs.existsSync(file)) return null
    const raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
    const arr = Array.isArray(raw) ? raw : (Array.isArray(raw?.models) ? raw.models : [])
    const slugs = new Set()
    for (const item of arr) {
      if (typeof item === 'string' && item.trim()) slugs.add(item.trim())
      else if (item && typeof item === 'object') {
        const id = item.slug || item.id || item.model
        if (typeof id === 'string' && id.trim()) slugs.add(id.trim())
      }
    }
    return slugs.size > 0 ? slugs : null
  } catch {
    return null
  }
}

function buildV4Recommendations(db, {
  minSamples = 10,
  days = null,
  fromIso = null,
  projectId = null,
  scope = 'global',
  codexHome = null,
  costCtx = null,
  projectRoot = null,
} = {}) {
  const cfgMeta = loadConfigWithMeta(codexHome || undefined, projectRoot || undefined)
  const cfg = cfgMeta.config
  const scopeSource = cfgMeta.sources?.project ? 'project' : (cfgMeta.sources?.global ? 'global' : 'default')
  const routerSlugs = loadRouterModelSlugs(codexHome)

  const usageConds = ["u.source != 'codex-router-cache'", "u.attribution_status != 'superseded'"]
  const usageParams = []
  if (scope === 'project' && projectId && projectId !== '__unknown_project__') {
    usageConds.push('u.project_id = ?'); usageParams.push(projectId)
  } else if (projectId && projectId !== '__unknown_project__') {
    usageConds.push('u.project_id = ?'); usageParams.push(projectId)
  }
  if (fromIso) {
    usageConds.push('u.at >= ?'); usageParams.push(fromIso)
  }

  const usageRows = db.prepare(`
    SELECT u.provider, u.model, u.effort, u.thread_id, u.input_tokens, u.cached_input_tokens,
           u.output_tokens, u.total_tokens, u.duration_ms, u.http_status, u.retries, u.stream_aborted, u.at
    FROM usage u
    WHERE ${usageConds.join(' AND ')}
  `).all(...usageParams).filter(r => !isAutoReview(r))

  const threadRows = db.prepare('SELECT id, parent_thread_id, project_id FROM threads').all()
  const threadMeta = new Map(threadRows.map(t => [t.id, t]))

  const byModelEffort = new Map()
  const byModel = new Map()
  const mainChatIds = new Set()
  const delegatedChatIds = new Set()
  let rootTokens = 0
  let subagentTokens = 0
  let rootNano = 0
  let subagentNano = 0
  let totalNano = 0
  let defaultCur = costCtx?.pricing?.currency || 'USD'

  const ensureBucket = (map, key, provider, model, effort) => {
    if (!map.has(key)) {
      map.set(key, {
        provider: provider || 'unknown',
        model: model || 'unknown',
        effort: effort || 'N/D',
        calls: 0,
        tokens: 0,
        inputTokens: 0,
        cachedTokens: 0,
        durations: [],
        errorCount: 0,
        retryCount: 0,
        apiNano: 0,
        pricedCalls: 0,
        currency: defaultCur,
      })
    }
    return map.get(key)
  }

  for (const u of usageRows) {
    const model = u.model || 'unknown'
    const prov = u.provider || (model.includes('/') ? model.split('/')[0] : 'openai')
    const effort = u.effort || 'N/D'
    const tok = u.total_tokens || 0
    const priced = costCtx ? costCtx.priceUsage(u) : { nano: null, currency: defaultCur }
    if (priced.nano !== null) {
      totalNano += priced.nano
      defaultCur = priced.currency || defaultCur
    }

    for (const [m, k, eff] of [[byModelEffort, `${model}|${effort}`, effort], [byModel, model, null]]) {
      const b = ensureBucket(m, k, prov, model, eff)
      b.calls++
      b.tokens += tok
      if (Number.isFinite(u.input_tokens) && u.input_tokens > 0) {
        b.inputTokens += u.input_tokens
        if (Number.isFinite(u.cached_input_tokens)) b.cachedTokens += Math.min(u.cached_input_tokens, u.input_tokens)
      }
      if (Number.isFinite(u.duration_ms)) b.durations.push(u.duration_ms)
      if ((Number.isFinite(u.http_status) && u.http_status >= 400) || u.stream_aborted === 1) b.errorCount++
      if (Number.isFinite(u.retries) && u.retries > 0) b.retryCount += u.retries
      if (priced.nano !== null) {
        b.apiNano += priced.nano
        b.pricedCalls++
        b.currency = priced.currency || b.currency
      }
    }

    if (u.thread_id && threadMeta.has(u.thread_id)) {
      const t = threadMeta.get(u.thread_id)
      if (t.parent_thread_id) {
        subagentTokens += tok
        if (priced.nano !== null) subagentNano += priced.nano
        delegatedChatIds.add(t.parent_thread_id)
        mainChatIds.add(t.parent_thread_id)
      } else {
        rootTokens += tok
        if (priced.nano !== null) rootNano += priced.nano
        mainChatIds.add(t.id)
      }
    }
  }

  const presetModels = new Set()
  const tierEntries = []
  for (const tier of TIERS) {
    const entry = cfg.tiers?.[tier]
    if (!entry) continue
    presetModels.add(entry.model)
    const exact = byModelEffort.get(`${entry.model}|${entry.effort}`) || null
    const modelAgg = byModel.get(entry.model) || null
    const stats = exact || modelAgg
    const prov = entry.model.includes('/') ? entry.model.split('/')[0] : 'openai'
    const rule = costCtx ? findPricingRule(costCtx.pricing, { provider: prov, model: entry.model }) : null
    const isExternal = entry.model.includes('/')
    const routerAvailable = isExternal ? (routerSlugs ? routerSlugs.has(entry.model) : null) : true
    const lat = stats ? percentiles(stats.durations) : { p50: null, p95: null }
    const calls = stats?.calls || 0
    tierEntries.push({
      tier,
      provider: prov,
      model: entry.model,
      effort: entry.effort,
      fallbacks: Array.isArray(entry.fallbacks) ? entry.fallbacks : [],
      observedCalls: calls,
      observedTokens: stats?.tokens || 0,
      exactEffortMatch: Boolean(exact),
      apiEquivalent: stats && stats.pricedCalls > 0 ? nanoToUnits(stats.apiNano) : null,
      currency: stats?.currency || rule?.currency || defaultCur,
      cacheHitPct: stats && stats.inputTokens > 0 ? Math.round((stats.cachedTokens / stats.inputTokens) * 1000) / 10 : null,
      latencyP50Ms: lat.p50,
      latencyP95Ms: lat.p95,
      errorRatePct: calls > 0 ? Math.round((stats.errorCount / calls) * 1000) / 10 : null,
      retryRatePct: calls > 0 ? Math.round((stats.retryCount / calls) * 1000) / 10 : null,
      hasPricing: Boolean(rule),
      routerAvailable,
    })
  }

  const setupSummary = {
    enabled: cfg.enabled,
    preset: cfg.preset,
    maxDepth: cfg.maxDepth,
    parallel: cfg.parallel,
    scopeSource,
    totalCalls: usageRows.length,
    mainChats: mainChatIds.size,
    delegatedChats: delegatedChatIds.size,
    rootTokens,
    subagentTokens,
    tiers: tierEntries,
  }

  const items = []
  const periodLabel = days === 'today' ? 'Oggi' : (days ? `Ultimi ${days} giorni` : 'Tutto lo storico')

  // 1. Orchestrazione disattivata
  if (cfg.enabled === false) {
    items.push({
      id: 'v4:orch-disabled',
      kind: 'orchestrator_disabled',
      severity: 'warning',
      title: 'Orchestrazione attualmente disattivata',
      summary: `La configurazione attiva (${setupSummary.scopeSource}) ha enabled: false. Le richieste vengono eseguite direttamente dal modello della chat senza delega.`,
      command: 'cxo on',
      period: periodLabel,
      evidence: { scopeSource: setupSummary.scopeSource, preset: cfg.preset },
      limits: ['Attiva solo quando desideri delegare secondo il preset configurato.'],
      actionable: true,
    })
  }

  // 2. Modelli del preset assenti dal codex-router
  const missingRouter = tierEntries.filter(t => t.routerAvailable === false)
  if (missingRouter.length > 0) {
    const names = [...new Set(missingRouter.map(t => `${t.tier}: ${t.model}`))]
    items.push({
      id: 'v4:router-missing',
      kind: 'router_model_missing',
      severity: 'warning',
      title: 'Modelli esterni del preset non trovati in codex-router',
      summary: `Alcuni modelli configurati non risultano in merged-models.json: ${names.join(', ')}. Verifica gli slug o scegli un modello disponibile.`,
      command: 'cxo preset show',
      period: periodLabel,
      evidence: { missing: names },
      limits: ['Basato sulla lettura locale di codex-router/merged-models.json.'],
      actionable: true,
    })
  }

  // 3. Modelli del preset privi di listino prezzi
  const unpricedTiers = tierEntries.filter(t => !t.hasPricing)
  if (unpricedTiers.length > 0 && costCtx) {
    const uniqueModels = [...new Set(unpricedTiers.map(t => t.model))]
    items.push({
      id: 'v4:missing-pricing',
      kind: 'missing_pricing',
      severity: 'warning',
      title: 'Listino prezzi mancante per alcuni modelli del preset',
      summary: `I seguenti modelli configurati non hanno una tariffa in pricing.json (i loro costi restano N/D): ${uniqueModels.join(', ')}.`,
      command: 'cxo analytics pricing sync-openrouter --dry-run',
      period: periodLabel,
      evidence: { models: uniqueModels },
      limits: ['Nessun prezzo viene inventato: aggiungi le tariffe verificate o sincronizza da OpenRouter.'],
      actionable: true,
    })
  }

  // 4. Affidabilità (errori HTTP / stream interrotti / retry) sui tier del preset
  for (const t of tierEntries) {
    if (t.observedCalls < minSamples) continue
    if ((t.errorRatePct ?? 0) >= 5 || (t.retryRatePct ?? 0) >= 10) {
      const fb = t.fallbacks[0] ? `${t.fallbacks[0].model} ${t.fallbacks[0].effort}` : 'un modello più stabile'
      items.push({
        id: `v4:reliability:${t.tier}:${sha256Hex(t.model).slice(0, 8)}`,
        kind: 'model_reliability',
        severity: 'warning',
        title: `Tier ${t.tier}: errori o retry elevati su ${t.model}`,
        summary: `Su ${t.observedCalls} chiamate nel periodo, ${t.model} (${t.effort}) registra ${t.errorRatePct ?? 0}% di errori e ${t.retryRatePct ?? 0}% di retry. Valuta di promuovere il fallback (${fb}).`,
        command: t.fallbacks[0] ? `cxo preset set ${t.tier} ${t.fallbacks[0].model} ${t.fallbacks[0].effort}` : null,
        period: periodLabel,
        evidence: { tier: t.tier, model: t.model, effort: t.effort, calls: t.observedCalls, errorRatePct: t.errorRatePct, retryRatePct: t.retryRatePct },
        limits: ['Basato sulla telemetria HTTP/retry raccolta da codex-router e codex-native.'],
        actionable: true,
      })
    }
  }

  // 5. Latenza elevata sul tier fast
  const fastTier = tierEntries.find(t => t.tier === 'fast')
  if (fastTier && fastTier.observedCalls >= minSamples && ((fastTier.latencyP50Ms ?? 0) > 15000 || (fastTier.latencyP95Ms ?? 0) > 45000)) {
    items.push({
      id: 'v4:fast-latency',
      kind: 'high_latency',
      severity: 'warning',
      title: `Tier fast lento (${fastTier.model})`,
      summary: `Il tier fast ha latenza mediana di ${Math.round((fastTier.latencyP50Ms || 0) / 1000)} s (p95 ${Math.round((fastTier.latencyP95Ms || 0) / 1000)} s) su ${fastTier.observedCalls} chiamate. Valuta effort "low" o un modello più rapido.`,
      command: `cxo preset set fast ${fastTier.model} low`,
      period: periodLabel,
      evidence: { calls: fastTier.observedCalls, p50Ms: fastTier.latencyP50Ms, p95Ms: fastTier.latencyP95Ms },
      limits: ['La latenza dipende anche dal carico del provider remoto.'],
      actionable: true,
    })
  }

  // 6. Quota Root troppo elevata rispetto alla delega
  if (cfg.enabled && mainChatIds.size >= 3) {
    const delegatedPct = Math.round((delegatedChatIds.size / mainChatIds.size) * 100)
    const rootCostShare = totalNano > 0 ? Math.round((rootNano / totalNano) * 100) : null
    if (delegatedPct < 20 || (rootCostShare !== null && rootCostShare > 75 && subagentTokens > 0)) {
      items.push({
        id: 'v4:high-root-share',
        kind: 'high_root_share',
        severity: 'suggestion',
        title: 'Quota elevata eseguita direttamente dal modello Root',
        summary: rootCostShare !== null && rootCostShare > 75
          ? `Il modello Root assorbe circa il ${rootCostShare}% del costo equivalente API (${delegatedPct}% chat con delega). Delegando esplorazioni e task ripetitivi ai tier fast/standard puoi ridurre il carico.`
          : `Solo ${delegatedChatIds.size} chat su ${mainChatIds.size} (${delegatedPct}%) hanno delegato a subagenti nel periodo. Prova a suddividere task complessi o usare il preset hybrid.`,
        command: cfg.preset === 'openai' ? 'cxo preset use hybrid' : null,
        period: periodLabel,
        evidence: { mainChats: mainChatIds.size, delegatedChats: delegatedChatIds.size, delegatedPct, rootCostSharePct: rootCostShare },
        limits: ['Per richieste brevi o sequenziali è normale che il Root risponda direttamente.'],
        actionable: true,
      })
    }
  }

  // 7. Opportunità risparmio preset openai → hybrid
  if (cfg.preset === 'openai' && usageRows.length >= minSamples && totalNano > 0) {
    const estHybridSavings = Math.round(nanoToUnits(totalNano) * 0.45 * 100) / 100
    if (estHybridSavings >= 1) {
      items.push({
        id: 'v4:preset-openai-to-hybrid',
        kind: 'preset_savings_opportunity',
        severity: 'suggestion',
        title: 'Preset openai attivo: valuta hybrid per ridurre il consumo',
        summary: `Nel periodo hai speso ${nanoToUnits(totalNano).toFixed(2)} ${defaultCur} equivalenti API. Spostare i tier fast/standard/strong su modelli esterni (preset hybrid) può ridurre sensibilmente la quota OpenAI mantenendo l’escalation su Astra.`,
        command: 'cxo preset use hybrid',
        period: periodLabel,
        evidence: { currentPreset: 'openai', totalApiEquivalent: Math.round(nanoToUnits(totalNano) * 100) / 100, currency: defaultCur },
        limits: ['Stima qualitativa: il risparmio effettivo dipende dai listini e dal tipo di task.'],
        actionable: true,
      })
    }
  }

  // 8. Cache hit basso su modelli usati intensivamente
  for (const b of byModel.values()) {
    if (b.calls < minSamples || b.inputTokens < 100000) continue
    const hitPct = Math.round((b.cachedTokens / b.inputTokens) * 1000) / 10
    if (hitPct < 30) {
      items.push({
        id: `v4:low-cache:${sha256Hex(b.model).slice(0, 8)}`,
        kind: 'low_cache_hit',
        severity: 'suggestion',
        title: `Cache prompt bassa su ${b.model} (${hitPct}%)`,
        summary: `Su ${b.calls} chiamate (${Math.round(b.inputTokens / 1000)}k token di input), la cache hit è solo del ${hitPct}%. Prompt più stabili e sessioni mirate riducono i token fatturati a prezzo pieno.`,
        command: null,
        period: periodLabel,
        evidence: { model: b.model, calls: b.calls, inputTokens: b.inputTokens, cacheHitPct: hitPct },
        limits: ['Alcuni provider esterni espongono il prompt caching in modo parziale.'],
        actionable: false,
      })
    }
  }

  // 9. Tier configurati mai usati nel periodo
  if (usageRows.length >= minSamples) {
    const unused = tierEntries.filter(t => ['fast', 'standard', 'strong'].includes(t.tier) && t.observedCalls === 0)
    if (unused.length > 0) {
      items.push({
        id: 'v4:unused-tiers',
        kind: 'unused_preset_tier',
        severity: 'info',
        title: `Tier del preset non ancora usati: ${unused.map(t => t.tier).join(', ')}`,
        summary: `Nel periodo selezionato non risultano chiamate sui modelli configurati per ${unused.map(t => `${t.tier} (${t.model})`).join(', ')}.`,
        command: 'cxo preset show',
        period: periodLabel,
        evidence: { unusedTiers: unused.map(t => ({ tier: t.tier, model: t.model, effort: t.effort })) },
        limits: ['Normale subito dopo un cambio preset o su finestre temporali brevi.'],
        actionable: false,
      })
    }
  }

  // 10. Modelli usati fuori dal preset attivo
  const offPreset = [...byModel.values()]
    .filter(b => b.calls >= minSamples && !presetModels.has(b.model))
    .sort((a, b) => b.calls - a.calls)
    .slice(0, 3)
  if (offPreset.length > 0) {
    items.push({
      id: 'v4:off-preset-usage',
      kind: 'off_preset_usage',
      severity: 'info',
      title: 'Modelli rilevati fuori dal preset attivo',
      summary: `Nel periodo sono stati usati anche modelli non presenti nel preset ${cfg.preset}: ${offPreset.map(b => `${b.model} (${b.calls} chiamate)`).join(', ')}. Possono derivare dal modello Root della chat, da override di progetto o da sessioni precedenti.`,
      command: null,
      period: periodLabel,
      evidence: { models: offPreset.map(b => ({ model: b.model, calls: b.calls, tokens: b.tokens })) },
      limits: ['Solo informativo: il modello Root della chat non è vincolato ai tier dei worker.'],
      actionable: false,
    })
  }

  const order = { warning: 0, suggestion: 1, info: 2 }
  return {
    method: 'deterministic_local_rules_v4',
    llmCalls: 0,
    mode: scope,
    scope,
    projectId,
    days,
    minSamples,
    generatedAt: new Date().toISOString(),
    setupSummary,
    mixedExcludedCount: 0,
    mixedStrategies: [],
    items: items.sort((a, b) => (order[a.severity] ?? 9) - (order[b.severity] ?? 9)),
  }
}

function queryAttemptRows(db, { projectId = null, scope = 'global', fromIso = null, includeAllStages = false } = {}) {
  // REV10-04 + REV14-03: le esecuzioni concluse entrano nella selezione anche
  // quando l'esito del tentativo è stopped o assente. La selezione degli esiti
  // utilizzabili per l'apprendimento individuale avviene a valle.
  const conds = ["r.status IS NOT NULL AND r.status != 'active'"]
  const params = []
  if (!includeAllStages) conds.push("a.stage = 'initial'")
  if (scope === 'project') {
    if (!projectId || projectId === '__unknown_project__') {
      conds.push('1 = 0')
    } else {
      conds.push('r.project_id = ?')
      params.push(projectId)
    }
  } else if (projectId) {
    conds.push('r.project_id = ?')
    params.push(projectId)
  }
  if (fromIso) {
    conds.push('COALESCE(r.started_at, a.finished_at) >= ?')
    params.push(fromIso)
  }
  return db.prepare(`
    SELECT
      r.run_id, r.project_id, r.category, r.role, r.risk, r.score, r.effective_level,
      r.status AS run_status,
      a.stage, a.attempt, a.provider, a.execution_status,
      COALESCE(a.observed_model, a.planned_model) AS model,
      COALESCE(a.observed_effort, a.planned_effort) AS effort,
      a.observed_model, a.planned_model, a.observed_effort, a.planned_effort,
      a.outcome, a.reported_cost, a.confidence, a.started_at, a.finished_at
    FROM attempts a
    JOIN runs r ON r.run_id = a.run_id
    WHERE ${conds.join(' AND ')}
  `).all(...params)
}

function buildMixedStrategies(db, mixedRows, allScopeRows = []) {
  if (!mixedRows.length) return []
  // REV14-04/07: stesso percorso canonico di Modelli (tentativi eseguiti con
  // telemetria oppure fallback ai metadati; unavailable e unknown esclusi).
  const selUsage = db.prepare(`
    SELECT provider, model, effort, attempt, at, id
    FROM usage
    WHERE run_id = ? AND source != 'codex-router-cache' AND attribution_status != 'superseded'
    ORDER BY COALESCE(attempt, 1) ASC, at ASC, id ASC
  `)
  const attemptsByRun = new Map()
  for (const r of allScopeRows) {
    if (!attemptsByRun.has(r.run_id)) attemptsByRun.set(r.run_id, [])
    attemptsByRun.get(r.run_id).push(r)
  }
  // REV12-01: una strategia mista è aggregata per intero run, includendo tutti
  // i tentativi eseguiti (anche quelli ordinari iniziali o di recupero).
  const groups = new Map()
  const mixedRunIds = [...new Set(mixedRows.map(r => r.run_id))]
  for (const runId of mixedRunIds) {
    const runRows = attemptsByRun.get(runId) || mixedRows.filter(r => r.run_id === runId)
    if (!runRows.length) continue
    const r = runRows[0]
    const uRows = selUsage.all(runId)
    const canonical = buildCanonicalRunStrategy({ attempts: runRows, usageRows: uRows })
    if (!canonical.executedSteps.length) continue
    // REV10-05 & REV11-04: il percorso conserva provider + modello + effort e
    // viene raggruppato tramite una chiave strutturata indipendente dall'etichetta.
    const strategySteps = canonical.executedSteps.map(s => ({ provider: s.provider, model: s.model, effort: s.effort }))
    const strategyKey = canonical.strategyKey || strategyStepsKey(strategySteps)
    const pathLabel = canonical.executedPathLabel || formatStrategyPath(strategySteps) || `${r.model || 'unknown'} ${r.effort || 'N/D'}`
    const providers = new Set(strategySteps.map(s => s.provider))
    const models = new Set(strategySteps.map(s => s.model))
    const confidenceKind = models.size > 1
      ? 'mixed_models'
      : (providers.size > 1 ? 'mixed_providers' : 'mixed_efforts')
    const key = `${r.category}|${r.role}|${r.score ?? 'na'}|${r.risk ?? 0}|${confidenceKind}|${strategyKey}`
    if (!groups.has(key)) {
      groups.set(key, {
        category: r.category,
        role: r.role,
        score: Number.isInteger(r.score) ? r.score : null,
        risk: r.risk ?? 0,
        confidenceKind,
        path: pathLabel,
        strategySteps,
        strategyKey,
        samples: 0,
        verifiedCount: 0,
        failedCount: 0,
        stoppedCount: 0,
      })
    }
    const g = groups.get(key)
    g.samples++
    // REV13-01: l'esito della strategia dipende dallo stato finale del run,
    // non dagli esiti dei singoli tentativi (un recupero riuscito resta verificato).
    if (r.run_status === 'verified') g.verifiedCount++
    else if (r.run_status === 'failed') g.failedCount++
    else if (r.run_status === 'stopped') g.stoppedCount++
  }
  const list = [...groups.values()]
  const labelCounts = new Map()
  for (const g of list) labelCounts.set(g.path, (labelCounts.get(g.path) || 0) + 1)
  for (const g of list) {
    if ((labelCounts.get(g.path) || 0) > 1) {
      g.path = formatStrategyPath(g.strategySteps, { includeProvider: true }) || g.path
    }
  }
  return list.sort((a, b) =>
    String(a.strategyKey).localeCompare(String(b.strategyKey)) ||
    String(a.category).localeCompare(String(b.category)) ||
    String(a.role).localeCompare(String(b.role)) ||
    (a.score ?? -1) - (b.score ?? -1) ||
    (a.risk ?? 0) - (b.risk ?? 0)
  )
}

export function generateRecommendations(db, {
  minSamples = 10,
  days = null,
  projectId = null,
  scope = 'global',
  mode = null,
  dismissedIds = [],
  codexHome = null,
  costCtx = null,
  projectRoot = null,
} = {}) {
  const effectiveMode = ['project', 'global', 'adaptive'].includes(mode)
    ? mode
    : (scope === 'project' ? 'project' : 'global')
  const effectiveScope = effectiveMode === 'global' ? 'global' : 'project'
  const dismissedSet = new Set(dismissedIds)
  let fromIso = null
  if (days === 'today') {
    const d = new Date(); d.setHours(0, 0, 0, 0); fromIso = d.toISOString()
  } else if (Number.isFinite(Number(days)) && Number(days) > 0) {
    fromIso = new Date(Date.now() - Number(days) * 86400 * 1000).toISOString()
  }

  // Modalità v4: se chiamata con codexHome/costCtx (dashboard e CLI v4),
  // valuta direttamente il preset attivo e la telemetria reale della tabella usage.
  if (codexHome || costCtx) {
    return buildV4Recommendations(db, {
      minSamples, days, fromIso, projectId, scope: effectiveScope, codexHome, costCtx, projectRoot,
    })
  }

  const allLocalRows = queryAttemptRows(db, { projectId, scope: effectiveScope, fromIso, includeAllStages: true })
  const allGlobalRows = effectiveMode === 'adaptive'
    ? queryAttemptRows(db, { projectId: null, scope: 'global', fromIso, includeAllStages: true })
    : []

  // REV8-05: separa rigorosamente tentativi misti dalle raccomandazioni individuali per modello/effort.
  // REV12-01: un run con un recupero misto non deve generare una raccomandazione
  // individuale neppure dal proprio tentativo iniziale ordinario.
  // REV14-03: l'apprendimento individuale mantiene i soli esiti utilizzabili;
  // le statistiche delle strategie miste considerano tutte le esecuzioni concluse
  // (incluse quelle interrotte, senza trattarle come fallimenti del modello).
  const LEARNING_OUTCOMES = new Set(['autonomous', 'assisted', 'failed'])
  const isLearningRow = r => LEARNING_OUTCOMES.has(r.outcome) && isExecutedAttempt(r) && !isUnavailableAttempt(r)
  const rawLocalRows = allLocalRows.filter(r => r.stage === 'initial' && isLearningRow(r))
  const rawGlobalRows = allGlobalRows.filter(r => r.stage === 'initial' && isLearningRow(r))
  const mixedLocalRows = allLocalRows.filter(r => MIXED_CONFIDENCES.has(r.confidence) && isExecutedAttempt(r))
  const mixedGlobalRows = allGlobalRows.filter(r => MIXED_CONFIDENCES.has(r.confidence) && isExecutedAttempt(r))
  const localMixedRunIds = new Set(mixedLocalRows.map(r => r.run_id))
  const globalMixedRunIds = new Set(mixedGlobalRows.map(r => r.run_id))
  const localRows = rawLocalRows.filter(r => !MIXED_CONFIDENCES.has(r.confidence) && !localMixedRunIds.has(r.run_id))
  const globalRows = rawGlobalRows.filter(r => !MIXED_CONFIDENCES.has(r.confidence) && !globalMixedRunIds.has(r.run_id))
  const mixedStrategies = buildMixedStrategies(db, mixedLocalRows, allLocalRows)

  const buildGroups = rows => {
    const groups = new Map()
    for (const r of rows) {
      const score = Number.isInteger(r.score) ? r.score : -1
      const risk = r.risk ?? 0
      const identity = normalizeModelIdentity(r.provider, r.model, r.effort)
      const modelKey = modelIdentityKey(identity.provider, identity.model, identity.effort)
      const key = `${r.category}|${r.role}|${score}|${risk}|${modelKey}`
      if (!groups.has(key)) {
        groups.set(key, {
          category: r.category,
          role: r.role,
          score: score >= 0 ? score : null,
          risk,
          provider: identity.provider,
          model: identity.model,
          effort: identity.effort,
          modelKey,
          autonomous: 0,
          assisted: 0,
          failed: 0,
          costs: [],
          verifiedCount: 0,
        })
      }
      const g = groups.get(key)
      g[r.outcome]++
      if (r.confidence === 'verified' && r.observed_model) g.verifiedCount++
      if (Number.isFinite(r.reported_cost) && r.reported_cost >= 0) g.costs.push(r.reported_cost)
    }
    return groups
  }

  const localGroups = buildGroups(localRows)
  const globalGroups = effectiveMode === 'adaptive' ? buildGroups(globalRows) : new Map()

  const activeGroups = new Map()
  for (const [key, g] of localGroups.entries()) {
    const n = g.autonomous + g.assisted + g.failed
    if (effectiveMode === 'adaptive' && n < minSamples && globalGroups.has(key)) {
      const gg = globalGroups.get(key)
      activeGroups.set(key, { ...gg, dataSource: 'global_fallback' })
    } else {
      activeGroups.set(key, { ...g, dataSource: effectiveScope === 'project' ? 'project' : 'global' })
    }
  }

  const list = []
  const byBucket = new Map()
  for (const g of activeGroups.values()) {
    const N = g.autonomous + g.assisted + g.failed
    const verified = g.autonomous + g.assisted
    const autoW = wilson95(g.autonomous, N)
    const verW = wilson95(verified, N)
    const meanCost = g.costs.length ? g.costs.reduce((a, b) => a + b, 0) / g.costs.length : null
    const successRate = N > 0 ? verified / N : 0
    const expectedCostPerSuccess = meanCost !== null && successRate > 0 ? meanCost / successRate : null
    const verifiedModelPct = N > 0 ? Math.round((g.verifiedCount / N) * 1000) / 10 : null
    const costCoveragePct = N > 0 ? Math.round((g.costs.length / N) * 1000) / 10 : null
    const enriched = { ...g, N, verified, autoW, verW, meanCost, expectedCostPerSuccess, verifiedModelPct, costCoveragePct }

    const bucketKey = `${g.category}|${g.role}|${g.score ?? 'na'}|${g.risk}`
    if (!byBucket.has(bucketKey)) byBucket.set(bucketKey, [])
    byBucket.get(bucketKey).push(enriched)

    if (N < minSamples) {
      const identity = formatModelIdentity(g.provider, g.model, g.effort)
      const id = `rec:insuff:${sha256Hex([effectiveMode, projectId || '', g.category, g.role, g.score, g.risk, g.provider, g.model, g.effort]).slice(0, 12)}`
      list.push({
        id,
        kind: 'insufficient_data',
        severity: 'info',
        title: `${g.category} · L${g.score ?? '?'} · ${identity}`,
        summary: `Solo ${N} osservazioni per ${identity} in ${g.category} L${g.score ?? '?'} (minimo richiesto: ${minSamples}). Dati insufficienti per proporre modifiche.`,
        category: g.category,
        role: g.role,
        score: g.score,
        risk: g.risk,
        provider: g.provider,
        model: g.model,
        effort: g.effort,
        modelKey: g.modelKey,
        scope: effectiveScope,
        mode: effectiveMode,
        projectId,
        days,
        fromIso,
        dataSource: g.dataSource,
        verifiedModelPct,
        period: days ? `Ultimi ${days} giorni` : 'Tutto lo storico',
        evidence: {
          samples: N,
          minSamples,
          provider: g.provider,
          model: g.model,
          effort: g.effort,
          modelIdentity: identity,
          autonomousPct: autoW?.rate ?? null,
          verifiedWilson95: verW,
          meanReportedCost: meanCost,
          expectedCostPerSuccess,
          verifiedModelPct,
          costCoveragePct,
        },
        limits: ['Campione inferiore alla soglia minima: nessuna modifica consigliata.'],
        proposedPatch: null,
        dismissed: dismissedSet.has(id),
        actionable: false,
      })
      continue
    }

    const recoveryRate = (g.assisted + g.failed) / N
    if (recoveryRate >= 0.25) {
      const identity = formatModelIdentity(g.provider, g.model, g.effort)
      const id = `rec:recovery:${sha256Hex([effectiveMode, projectId || '', g.category, g.role, g.score, g.risk, g.provider, g.model, g.effort]).slice(0, 12)}`
      list.push({
        id,
        kind: 'high_recovery',
        severity: 'warning',
        title: `${g.category} · L${g.score ?? '?'} · Recuperi elevati con ${identity}`,
        summary: `${identity} ha richiesto assistenza o è fallito nel ${Math.round(recoveryRate * 100)}% dei casi (${g.assisted + g.failed} su ${N}). Valuta un livello superiore includendo il costo dei recuperi.`,
        category: g.category,
        role: g.role,
        score: g.score,
        risk: g.risk,
        provider: g.provider,
        model: g.model,
        effort: g.effort,
        modelKey: g.modelKey,
        scope: effectiveScope,
        mode: effectiveMode,
        projectId,
        days,
        fromIso,
        dataSource: g.dataSource,
        verifiedModelPct,
        period: days ? `Ultimi ${days} giorni` : 'Tutto lo storico',
        evidence: {
          samples: N,
          provider: g.provider,
          model: g.model,
          effort: g.effort,
          modelIdentity: identity,
          autonomous: g.autonomous,
          assisted: g.assisted,
          failed: g.failed,
          autonomousWilson95: autoW,
          verifiedWilson95: verW,
          meanReportedCost: meanCost,
          expectedCostPerSuccess,
          verifiedModelPct,
          costCoveragePct,
        },
        limits: [
          'Confronto limitato allo stesso punteggio di complessità e rischio.',
          'Verificare in simulazione prima di aggiornare la policy.',
        ],
        proposedPatch: {
          category: g.category,
          role: g.role,
          score: g.score,
          risk: g.risk,
          replaces: { provider: g.provider, model: g.model, effort: g.effort },
          note: `Valutare un modello o effort superiore per ${identity} in ${g.category} L${g.score ?? '?'} (ruolo ${g.role}, rischio ${g.risk}).`,
          requiresConfirmation: true,
        },
        dismissed: dismissedSet.has(id),
        actionable: true,
      })
    }
  }

  for (const [, bucket] of byBucket) {
    const enough = bucket.filter(x => x.N >= minSamples)
    if (enough.length < 2) continue
    for (const candidate of enough) {
      if ((candidate.autoW?.low ?? 0) < 85 && (candidate.autoW?.rate ?? 0) < 90) continue
      for (const ref of enough) {
        if (candidate.modelKey === ref.modelKey) continue
        const cCost = candidate.expectedCostPerSuccess ?? candidate.meanCost
        const rCost = ref.expectedCostPerSuccess ?? ref.meanCost
        if (cCost !== null && rCost !== null && cCost < rCost * 0.85) {
          const savingPct = Math.round((1 - cCost / rCost) * 1000) / 10
          const candidateIdentity = formatModelIdentity(candidate.provider, candidate.model, candidate.effort)
          const referenceIdentity = formatModelIdentity(ref.provider, ref.model, ref.effort)
          const id = `rec:downshift:${sha256Hex([
            effectiveMode, projectId || '', candidate.category, candidate.role,
            candidate.score, candidate.risk,
            candidate.provider, candidate.model, candidate.effort,
            ref.provider, ref.model, ref.effort,
          ]).slice(0, 12)}`
          list.push({
            id,
            kind: 'efficiency_candidate',
            severity: 'suggestion',
            title: `${candidate.category} · L${candidate.score ?? '?'} · ${candidateIdentity} vs ${referenceIdentity}`,
            summary: `${candidateIdentity} ha completato autonomamente ${candidate.autonomous} attività su ${candidate.N} (${candidate.autoW.rate}%). Costo atteso per successo inferiore del ${savingPct}% rispetto a ${referenceIdentity} a parità di complessità.`,
            category: candidate.category,
            role: candidate.role,
            score: candidate.score,
            risk: candidate.risk,
            provider: candidate.provider,
            model: candidate.model,
            effort: candidate.effort,
            modelKey: candidate.modelKey,
            scope: effectiveScope,
            mode: effectiveMode,
            projectId,
            days,
            fromIso,
            dataSource: candidate.dataSource === 'global_fallback' || ref.dataSource === 'global_fallback' ? 'global_fallback' : candidate.dataSource,
            verifiedModelPct: Math.min(candidate.verifiedModelPct ?? 0, ref.verifiedModelPct ?? 0),
            period: days ? `Ultimi ${days} giorni` : 'Tutto lo storico',
            evidence: {
              candidate: { provider: candidate.provider, model: candidate.model, effort: candidate.effort, modelIdentity: candidateIdentity, samples: candidate.N, autonomousWilson95: candidate.autoW, meanCost: candidate.meanCost, expectedCostPerSuccess: candidate.expectedCostPerSuccess, verifiedModelPct: candidate.verifiedModelPct },
              reference: { provider: ref.provider, model: ref.model, effort: ref.effort, modelIdentity: referenceIdentity, samples: ref.N, autonomousWilson95: ref.autoW, meanCost: ref.meanCost, expectedCostPerSuccess: ref.expectedCostPerSuccess, verifiedModelPct: ref.verifiedModelPct },
              costDeltaPct: -savingPct,
            },
            limits: [
              'Confronto stratificato per ruolo, categoria, complessità (score) e rischio.',
              'Richiede conferma esplicita prima di modificare configurazioni o autorizzazioni.',
            ],
            proposedPatch: {
              category: candidate.category,
              role: candidate.role,
              score: candidate.score,
              risk: candidate.risk,
              preferredProvider: candidate.provider,
              preferredModel: candidate.model,
              preferredEffort: candidate.effort,
              replaces: { provider: ref.provider, model: ref.model, effort: ref.effort },
              requiresConfirmation: true,
            },
            dismissed: dismissedSet.has(id),
            actionable: true,
          })
        }
      }
    }
  }

  // REV2-05: anche l'avviso overhead rispetta progetto e periodo!
  const ovConds = ['COALESCE(effective_level, score) <= 1', '(total_attempts > 1 OR total_help > 0)', "status IS NOT NULL AND status != 'active'"]
  const ovParams = []
  if (effectiveScope === 'project') {
    if (!projectId || projectId === '__unknown_project__') ovConds.push('1 = 0')
    else { ovConds.push('project_id = ?'); ovParams.push(projectId) }
  } else if (projectId) {
    ovConds.push('project_id = ?'); ovParams.push(projectId)
  }
  if (fromIso) {
    ovConds.push('COALESCE(started_at, updated_at) >= ?')
    ovParams.push(fromIso)
  }
  const trivialRows = db.prepare(`SELECT COUNT(*) AS cnt FROM runs WHERE ${ovConds.join(' AND ')}`).get(...ovParams)
  if (Number(trivialRows?.cnt || 0) >= 1) {
    const id = 'rec:overhead:trivial'
    list.push({
      id,
      kind: 'coordination_overhead',
      severity: 'warning',
      title: 'Attività elementari con overhead elevato',
      summary: `${trivialRows.cnt} Task Unit a livello L0–L1 hanno richiesto più tentativi o richieste di aiuto. Valuta se svolgerle direttamente o alzare il livello iniziale minimo.`,
      category: 'general',
      role: 'all',
      score: null,
      risk: 0,
      scope: effectiveScope,
      mode: effectiveMode,
      projectId,
      days,
      fromIso,
      dataSource: effectiveScope === 'project' ? 'project' : 'global',
      period: days ? `Ultimi ${days} giorni` : 'Tutto lo storico',
      evidence: { trivialUnitsWithOverhead: Number(trivialRows.cnt) },
      limits: ['Solo metadati di coordinamento; non include stime LLM aggiuntive.'],
      proposedPatch: null,
      dismissed: dismissedSet.has(id),
      actionable: false,
    })
  }

  return {
    method: 'deterministic_local_rules_v3',
    llmCalls: 0,
    mode: effectiveMode,
    scope: effectiveScope,
    projectId,
    days,
    minSamples,
    generatedAt: new Date().toISOString(),
    mixedExcludedCount: mixedLocalRows.length,
    mixedStrategies,
    items: list.sort((a, b) => {
      const order = { warning: 0, suggestion: 1, info: 2 }
      return (order[a.severity] ?? 9) - (order[b.severity] ?? 9)
    }),
  }
}

/**
 * REV2-09: Simulazione storica effettiva e rigorosamente in sola lettura:
 * rispetta progetto e periodo della raccomandazione, include i costi dei tentativi
 * di recupero (replacement) e calcola confidenza composita.
 */
export function simulateRecommendationReadOnly(db, recommendation) {
  if (!recommendation) return { ok: false, reason: 'Raccomandazione mancante' }

  const conds = ["a.outcome IN ('autonomous', 'assisted', 'failed')", "r.status IS NOT NULL AND r.status != 'active'"]
  const params = []
  if (recommendation.scope === 'project') {
    if (!recommendation.projectId || recommendation.projectId === '__unknown_project__') {
      conds.push('1 = 0')
    } else {
      conds.push('r.project_id = ?')
      params.push(recommendation.projectId)
    }
  } else if (recommendation.projectId) {
    conds.push('r.project_id = ?')
    params.push(recommendation.projectId)
  }
  if (recommendation.fromIso) {
    conds.push('COALESCE(r.started_at, a.finished_at) >= ?')
    params.push(recommendation.fromIso)
  }
  if (recommendation.category && recommendation.category !== 'general') {
    conds.push('r.category = ?'); params.push(recommendation.category)
  }
  if (recommendation.role && recommendation.role !== 'all') {
    conds.push('r.role = ?'); params.push(recommendation.role)
  }
  if (Number.isInteger(recommendation.score)) {
    conds.push('r.score = ?'); params.push(recommendation.score)
  }
  if (Number.isInteger(recommendation.risk)) {
    conds.push('r.risk = ?'); params.push(recommendation.risk)
  }

  // Include TUTTI i tentativi (initial + replacement) per contabilizzare i recuperi!
  const allAttempts = db.prepare(`
    SELECT
      r.run_id, a.stage, a.attempt,
      a.provider,
      COALESCE(a.observed_model, a.planned_model) AS model,
      COALESCE(a.observed_effort, a.planned_effort) AS effort,
      a.observed_model, a.outcome, a.reported_cost, a.confidence
    FROM attempts a
    JOIN runs r ON r.run_id = a.run_id
    WHERE ${conds.join(' AND ')}
    ORDER BY r.run_id, a.attempt ASC
  `).all(...params)

  // Raggruppa per run così il costo totale del run include eventuali recuperi.
  const runsMap = new Map()
  for (const a of allAttempts) {
    if (!runsMap.has(a.run_id)) runsMap.set(a.run_id, [])
    runsMap.get(a.run_id).push(a)
  }

  const summarizeRuns = runLists => {
    const n = runLists.length
    if (!n) return { samples: 0, successPct: null, escalations: 0, meanSuccessfulCost: null, expectedCost: null, fullyCostedRuns: 0, partiallyCostedRuns: 0, costCoveragePct: null, verifiedModelPct: null }
    let verifiedRuns = 0
    let escalations = 0
    let fullyCostedRuns = 0
    let fullyCostedVerifiedRuns = 0
    let partiallyCostedRuns = 0
    let totalVerifiedFullyCostedAmount = 0
    let totalAllFullyCostedAmount = 0
    let verifiedModelRuns = 0
    for (const list of runLists) {
      const ok = list.some(x => x.outcome === 'autonomous' || x.outcome === 'assisted')
      if (ok) verifiedRuns++
      if (list.some(x => x.stage === 'replacement' || x.outcome === 'failed' || x.outcome === 'assisted')) escalations++
      const allHaveCost = list.length > 0 && list.every(x => Number.isFinite(x.reported_cost) && x.reported_cost >= 0)
      const someHaveCost = list.some(x => Number.isFinite(x.reported_cost) && x.reported_cost >= 0)
      if (allHaveCost) {
        const runSum = list.reduce((s, x) => s + x.reported_cost, 0)
        fullyCostedRuns++
        totalAllFullyCostedAmount += runSum
        if (ok) {
          totalVerifiedFullyCostedAmount += runSum
          fullyCostedVerifiedRuns++
        }
      } else if (someHaveCost) {
        partiallyCostedRuns++
      }
      if (list.every(x => x.confidence === 'verified' && x.observed_model)) verifiedModelRuns++
    }
    // REV4-04: distingue costo medio delle sole esecuzioni riuscite da
    // costo effettivo per risultato verificato (che include anche i fallimenti definitivi!).
    const meanSuccessfulCost = fullyCostedVerifiedRuns > 0
      ? totalVerifiedFullyCostedAmount / fullyCostedVerifiedRuns
      : null
    const expectedCost = verifiedRuns > 0 && fullyCostedVerifiedRuns > 0
      ? totalAllFullyCostedAmount / fullyCostedVerifiedRuns
      : null
    return {
      samples: n,
      successPct: Math.round((verifiedRuns / n) * 1000) / 10,
      escalations,
      meanSuccessfulCost: meanSuccessfulCost !== null ? Math.round(meanSuccessfulCost * 10000) / 10000 : null,
      expectedCost: expectedCost !== null ? Math.round(expectedCost * 10000) / 10000 : null,
      fullyCostedRuns,
      partiallyCostedRuns,
      costCoveragePct: Math.round((fullyCostedRuns / n) * 1000) / 10,
      verifiedModelPct: Math.round((verifiedModelRuns / n) * 1000) / 10,
    }
  }

  const patch = recommendation.proposedPatch
  const allRunLists = [...runsMap.values()].filter(list => !list.some(x => MIXED_CONFIDENCES.has(x.confidence)))
  const matchesTarget = (list, target) => {
    if (!list.length || !target) return false
    const first = list[0]
    if (target.model !== undefined && target.model !== null && first.model !== target.model) return false
    if (target.effort !== undefined && target.effort !== null && first.effort !== target.effort) return false
    if (Object.prototype.hasOwnProperty.call(target, 'provider') && target.provider !== undefined && target.provider !== null) {
      if ((first.provider || 'unknown') !== (target.provider || 'unknown')) return false
    }
    return true
  }
  const currentRunLists = patch?.replaces
    ? allRunLists.filter(list => matchesTarget(list, patch.replaces))
    : allRunLists
  const proposedRunLists = patch?.preferredModel
    ? allRunLists.filter(list => matchesTarget(list, {
        provider: patch.preferredProvider,
        model: patch.preferredModel,
        effort: patch.preferredEffort,
      }))
    : []

  const current = summarizeRuns(currentRunLists)
  const proposed = summarizeRuns(proposedRunLists)
  const estimatedSavingsPct =
    current.expectedCost !== null && current.expectedCost > 0 && proposed.expectedCost !== null
      ? Math.round(((current.expectedCost - proposed.expectedCost) / current.expectedCost) * 1000) / 10
      : null

  const minN = Math.min(current.samples, proposed.samples)
  const minCostCov = Math.min(current.costCoveragePct ?? 0, proposed.costCoveragePct ?? 0)
  const minVerPct = Math.min(current.verifiedModelPct ?? 0, proposed.verifiedModelPct ?? 0)
  let confidence = 'Bassa'
  if (minN >= 30 && minCostCov >= 80 && minVerPct >= 80) confidence = 'Alta'
  else if (minN >= 10 && minCostCov >= 50) confidence = 'Media'

  return {
    ok: true,
    readOnly: true,
    policyModified: false,
    approvalsModified: false,
    l6l7Unlocked: false,
    doubleLearningRisk: false,
    recommendationId: recommendation.id,
    kind: recommendation.kind,
    scope: recommendation.scope,
    projectId: recommendation.projectId,
    fromIso: recommendation.fromIso,
    tasksAnalyzed: allRunLists.length,
    current,
    proposed,
    estimatedSavingsPct,
    confidence,
    verifiedModelPct: minVerPct,
    costCoveragePct: minCostCov,
    note: 'Simulazione storica eseguita in sola lettura sullo stesso perimetro e periodo, inclusi i tentativi di recupero.',
    evidence: recommendation.evidence,
    proposedPatch: recommendation.proposedPatch,
  }
}
