import { wilson95 } from '../metrics/queries.mjs'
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
} = {}) {
  const effectiveMode = ['project', 'global', 'adaptive'].includes(mode)
    ? mode
    : (scope === 'project' ? 'project' : 'global')
  const effectiveScope = effectiveMode === 'global' ? 'global' : 'project'
  const dismissedSet = new Set(dismissedIds)
  const fromIso = days ? new Date(Date.now() - days * 86400 * 1000).toISOString() : null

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
