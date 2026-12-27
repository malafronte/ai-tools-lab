// Ticket V3-07 — Prove unitarie di risparmio a 3 modalità (A25, A26, A27),
// metriche di efficienza dell'orchestrazione (A28), integrità di prezzi e
// valute (A30) e vista live "Lavoro in corso" (A31, A32 lato unità).
//
// Tutti i casi sono deterministici e offline: nessuna chiamata a modelli,
// nessun invio e nessun accesso a configurazioni reali. Le prove live
// lavorano esclusivamente in directory temporanee isolate.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'

import {
  computeSavingsSummary,
  computeOrchestrationEfficiency,
  classifyTurnRole,
  formatSavingsValue,
  normalizeTurnStatus,
  NOT_AVAILABLE_LABEL,
} from './plugins/codex-orchestrator/analytics/metrics/economics.mjs'
import {
  buildSavingsPricing,
  resolveSavingsBaseline,
  lookupSavingsPrice,
  savePricingConfig,
  buildCostContext,
  DEFAULT_SAVINGS_BASELINE_KEY,
} from './plugins/codex-orchestrator/analytics/metrics/costs.mjs'
import {
  getOrchestration,
  getSavingsModes,
  getCostsView,
  parseFilters,
} from './plugins/codex-orchestrator/analytics/metrics/queries.mjs'
import {
  buildLiveSnapshot,
  summarizeLiveSnapshot,
  auditLiveSnapshotPrivacy,
  liveSnapshotTurns,
  LIVE_EMPTY_HINT,
} from './plugins/codex-orchestrator/analytics/metrics/live.mjs'
import { openAnalyticsDb } from './plugins/codex-orchestrator/analytics/storage/db.mjs'
import { resolveAnalyticsPaths } from './plugins/codex-orchestrator/analytics/paths.mjs'

const SAVINGS_ORACLE = JSON.parse(fs.readFileSync(
  new URL('./fixtures/v3/savings-oracle.json', import.meta.url),
  'utf8',
))
const LIVE_ORACLE = JSON.parse(fs.readFileSync(
  new URL('./fixtures/v3/live-oracle.json', import.meta.url),
  'utf8',
))

const SAVINGS_OPTIONS = {
  baselineKey: SAVINGS_ORACLE.baselineKey,
  pricing: SAVINGS_ORACLE.pricing,
}

function closeTo(actual, expected, label, epsilon = 1e-9) {
  assert.ok(Number.isFinite(actual), `${label}: atteso numero finito, ricevuto ${actual}`)
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `${label}: atteso ${expected}, ricevuto ${actual}`,
  )
}

// ---------------------------------------------------------------------------
// A25 — Solo OpenAI
// ---------------------------------------------------------------------------

test('V3-07 / A25 — Solo OpenAI: risparmio sulla baseline top e smistamento leggero', () => {
  const scenario = SAVINGS_ORACLE.scenarios['openai-only']
  const summary = computeSavingsSummary(scenario.records, {
    mode: 'openai-only',
    ...SAVINGS_OPTIONS,
  })
  const expected = scenario.expected

  assert.equal(summary.mode, 'openai-only')
  assert.equal(summary.modeConsistent, true)
  assert.equal(summary.baseline.key, 'astra-medium')
  assert.equal(summary.baseline.model, 'gpt-6.3-astra')
  assert.equal(summary.baseline.effort, 'medium')
  assert.equal(summary.baseline.available, true)
  assert.equal(summary.currency, 'USD')

  closeTo(summary.actualCostUsd, expected.actualCostUsd, 'actualCostUsd')
  closeTo(summary.baselineCostUsd, expected.baselineCostUsd, 'baselineCostUsd')
  closeTo(summary.savingsUsd, expected.savingsUsd, 'savingsUsd')
  closeTo(summary.savingsPct, expected.savingsPct, 'savingsPct')
  assert.equal(summary.quotaOpenAiSavedPct, expected.quotaOpenAiSavedPct)
  assert.equal(summary.pricedPct, expected.pricedPct)
  assert.equal(summary.turns.total, 6)
  assert.equal(summary.turns.openai, 6)
  assert.equal(summary.turns.external, 0)

  // Smistamento: i semplici su luna/low, i complessi restano sul modello top.
  assert.equal(summary.routing.topModel, 'gpt-6.3-astra')
  assert.equal(summary.routing.complexTurns, 2)
  assert.equal(summary.routing.complexOnTopTurns, 2)
  assert.equal(summary.routing.complexOnTopPct, 100)
  assert.equal(summary.routing.lightModels.length, 1)
  assert.equal(summary.routing.lightModels[0].model, 'gpt-6-luna')
  assert.equal(summary.routing.lightModels[0].effort, 'low')
  assert.equal(summary.routing.lightModels[0].turns, 4)

  // Efficienza orchestrazione coerente (A28) e valori N/D mai a zero.
  assert.equal(summary.efficiency.workerTurns, 6)
  assert.equal(summary.efficiency.waitTurns, 0)
  assert.equal(formatSavingsValue(null), NOT_AVAILABLE_LABEL)
  assert.equal(NOT_AVAILABLE_LABEL, 'N/D')
})

// ---------------------------------------------------------------------------
// A26 — Ibrida
// ---------------------------------------------------------------------------

test('V3-07 / A26 — Ibrida: quota OpenAI e risparmio con supervisore incluso', () => {
  const scenario = SAVINGS_ORACLE.scenarios.hybrid
  const summary = computeSavingsSummary(scenario.records, {
    mode: 'hybrid',
    ...SAVINGS_OPTIONS,
  })
  const expected = scenario.expected

  assert.equal(summary.mode, 'hybrid')
  assert.equal(summary.modeConsistent, true)
  assert.equal(summary.quotaOpenAiSavedTokensPct, expected.quotaOpenAiSavedTokensPct)
  assert.equal(summary.quotaOpenAiSavedTurnsPct, expected.quotaOpenAiSavedTurnsPct)
  assert.equal(summary.quotaOpenAiSavedPct, expected.quotaOpenAiSavedTokensPct)
  assert.equal(summary.pricedPct, expected.pricedPct)

  assert.equal(summary.turns.total, 9)
  assert.equal(summary.turns.openai, 3)
  assert.equal(summary.turns.external, 6)
  assert.equal(summary.turns.supervisor, 1)
  assert.equal(summary.tokens.total, 85000)
  assert.equal(summary.tokens.openai, 25000)
  assert.equal(summary.tokens.external, 60000)

  // Il supervisore (5.000 token su astra/medium) entra in entrambi i lati:
  // 9 richieste x astra/medium = 3,40 USD contro 1,20 USD effettivi.
  assert.equal(summary.currency, 'USD')
  closeTo(summary.actualCostUsd, 1.2, 'actualCostUsd')
  closeTo(summary.baselineCostUsd, 3.4, 'baselineCostUsd')
  closeTo(summary.savingsUsd, 2.2, 'savingsUsd')
  closeTo(summary.savingsPct, 64.71, 'savingsPct')
  assert.equal(summary.isCostIncrease, false)
  assert.equal(summary.comparableTurns, 9)

  // Breakdown dei tier esterni presente anche in ibrida.
  assert.deepEqual(summary.tierBreakdown.economy, { efforts: ['low', 'high'], turns: 4, tokens: 40000 })
  assert.deepEqual(summary.tierBreakdown.max, { efforts: ['max'], turns: 2, tokens: 20000 })

  // Efficienza: un turno Root, otto turni worker, nessuna attesa.
  assert.equal(summary.efficiency.rootTurns, 1)
  assert.equal(summary.efficiency.workerTurns, 8)
  assert.equal(summary.efficiency.waitTurns, 0)
  assert.equal(summary.efficiency.coordinationToProductiveRatio, 0.13)
})

// ---------------------------------------------------------------------------
// A27 — Solo Esterni
// ---------------------------------------------------------------------------

test('V3-07 / A27 — Solo Esterni: 100% quota preservata e breakdown tier', () => {
  const scenario = SAVINGS_ORACLE.scenarios['external-only']
  const summary = computeSavingsSummary(scenario.records, {
    mode: 'external-only',
    ...SAVINGS_OPTIONS,
  })
  const expected = scenario.expected

  assert.equal(summary.mode, 'external-only')
  assert.equal(summary.modeConsistent, true)
  assert.equal(summary.quotaOpenAiSavedPct, expected.quotaOpenAiSavedPct)
  assert.equal(summary.quotaOpenAiSavedTokensPct, 100)
  assert.equal(summary.quotaOpenAiSavedTurnsPct, 100)
  assert.equal(summary.pricedPct, expected.pricedPct)
  assert.equal(summary.currency, 'USD')
  assert.deepEqual(summary.tierBreakdown, expected.tierBreakdown)

  // Risparmio stimato rispetto alla baseline OpenAI selezionabile.
  closeTo(summary.actualCostUsd, 0.1, 'actualCostUsd')
  closeTo(summary.baselineCostUsd, 1.2, 'baselineCostUsd')
  closeTo(summary.savingsUsd, 1.1, 'savingsUsd')
  closeTo(summary.savingsPct, 91.67, 'savingsPct')

  // Baseline alternativa: sol-medium viene risolta dal listino sintetico.
  const alternative = computeSavingsSummary(scenario.records, {
    mode: 'external-only',
    baselineKey: 'sol-medium',
    pricing: {
      currency: 'USD',
      models: {
        ...SAVINGS_ORACLE.pricing.models,
        'gpt-6.2-sol': { medium: 0.06 },
      },
    },
  })
  assert.equal(alternative.baseline.key, 'sol-medium')
  assert.equal(alternative.baseline.model, 'gpt-6.2-sol')
  closeTo(alternative.baselineCostUsd, 1.8, 'baselineCostUsd (sol)')

  // Modalità `all`: le tre viste condividono lo stesso perimetro e la
  // stessa classificazione, cambiano solo etichette e chiavi di lettura.
  const hybridRecords = SAVINGS_ORACLE.scenarios.hybrid.records
  const all = computeSavingsSummary(hybridRecords, { mode: 'all', ...SAVINGS_OPTIONS })
  assert.deepEqual(Object.keys(all.modes).sort(), ['external-only', 'hybrid', 'openai-only'])
  for (const summary of Object.values(all.modes)) {
    assert.equal(summary.quotaOpenAiSavedTokensPct, 70.59)
    assert.equal(summary.quotaOpenAiSavedTurnsPct, 66.67)
    assert.equal(summary.pricedPct, 100)
  }
  // Solo la vista ibrida corrisponde al perimetro osservato; le altre due
  // dichiarano la divergenza senza alterare i conteggi reali.
  assert.equal(all.modes.hybrid.modeConsistent, true)
  assert.equal(all.modes['openai-only'].modeConsistent, false)
  assert.equal(all.modes['external-only'].modeConsistent, false)
  assert.equal(all.modes['external-only'].tierBreakdown.economy.turns, 4)
  assert.equal(all.efficiency.coordinatorTurns, 0)
  assert.equal(all.efficiency.workerTurns, 8)

  // Modalità dichiarata incoerente con i dati: i conteggi restano quelli
  // reali (mai forzati) e la divergenza viene dichiarata.
  const mismatched = computeSavingsSummary(scenario.records, {
    mode: 'openai-only',
    ...SAVINGS_OPTIONS,
  })
  assert.equal(mismatched.modeConsistent, false)
  assert.equal(mismatched.quotaOpenAiSavedPct, 100)
  assert.ok(typeof mismatched.reason === 'string' && mismatched.reason.length > 0)
})

// ---------------------------------------------------------------------------
// A28 — Efficienza dell'orchestrazione
// ---------------------------------------------------------------------------

test('V3-07 / A28 — metriche di efficienza: ruoli, attese, complessità, fasi e worktree', () => {
  const records = [
    { id: 'root-1', role: 'supervisor', model: 'gpt-6.3-astra', effort: 'medium', tokens: 1500, complexity: 'moderate', phase: 'F1', status: 'running' },
    { id: 'root-2', role: 'root', model: 'gpt-6.3-astra', effort: 'medium', tokens: 500, complexity: 'simple', phase: 'F1', status: 'running' },
    { id: 'coord-1', role: 'coordinator', model: 'deepseek/deepseek-v4.1-flash', effort: 'high', tokens: 900, complexity: 'moderate', phase: 'F1', status: 'running' },
    { id: 'w-1', role: 'worker', model: 'deepseek/deepseek-v4.1-flash', effort: 'max', tokens: 8000, complexity: 'simple', phase: 'F1', status: 'completed', worktreeStatus: 'merged' },
    { id: 'w-2', role: 'develop', model: 'deepseek/deepseek-v4.1-flash', effort: 'max', tokens: 12000, complexity: 'moderate', phase: 'F1', status: 'running', worktreeStatus: 'active' },
    { id: 'w-3', role: 'worker', model: 'deepseek/deepseek-v4.1-flash', effort: 'max', tokens: 4000, complexity: 'complex', phase: 'F2', status: 'blocked', worktreeStatus: 'merge_conflict' },
    { id: 'r-1', role: 'reviewer', model: 'gpt-6.3-astra', effort: 'medium', tokens: 700, complexity: 'complex', phase: 'F2', status: 'completed' },
    { id: 'wait-1', role: 'wait', model: null, effort: null, tokens: null, complexity: 'unknown', phase: 'F2', status: 'waiting' },
  ]
  const efficiency = computeOrchestrationEfficiency(records)

  assert.equal(efficiency.turns.total, 8)
  assert.equal(efficiency.rootTurns, 2)
  assert.equal(efficiency.coordinatorTurns, 1)
  assert.equal(efficiency.workerTurns, 3)
  assert.equal(efficiency.reviewerTurns, 1)
  assert.equal(efficiency.waitTurns, 1)
  assert.equal(efficiency.productiveTurns, 4)
  assert.equal(efficiency.coordinationTurns, 4)
  assert.equal(efficiency.coordinationToProductiveRatio, 1)
  assert.deepEqual(efficiency.byStatus, { running: 4, completed: 2, blocked: 1, failed: 0, pending: 0, unknown: 1 })

  // Distribuzione task semplici vs complessi.
  assert.equal(efficiency.distribution.byComplexity.simple.turns, 2)
  assert.equal(efficiency.distribution.byComplexity.trivial, undefined)
  assert.equal(efficiency.distribution.byComplexity.moderate.turns, 3)
  assert.equal(efficiency.distribution.byComplexity.complex.turns, 2)
  assert.equal(efficiency.distribution.byComplexity.unknown.tokens, null)
  assert.equal(efficiency.distribution.simpleVsComplex.simpleTurns, 2)
  assert.equal(efficiency.distribution.simpleVsComplex.moderateTurns, 3)
  assert.equal(efficiency.distribution.simpleVsComplex.complexTurns, 2)
  assert.equal(efficiency.distribution.simpleVsComplex.unknownTurns, 1)
  assert.equal(efficiency.distribution.simpleVsComplex.simplePct, 25)

  // Modelli ed effort invocati.
  const groups = Object.fromEntries(efficiency.byModelEffort.map(group =>
    [`${group.model}|${group.effort}`, group.turns]))
  assert.deepEqual(groups, {
    'gpt-6.3-astra|medium': 3,
    'deepseek/deepseek-v4.1-flash|high': 1,
    'deepseek/deepseek-v4.1-flash|max': 3,
    'unknown|N/D': 1,
  })

  // Fasi disponibili solo quando presenti nei turni.
  assert.equal(efficiency.phases.available, true)
  assert.deepEqual(efficiency.phases.items.map(phase => phase.phase), ['F1', 'F2'])
  assert.equal(efficiency.phases.items[0].workerTurns, 2)
  assert.equal(efficiency.phases.items[1].waitTurns, 1)

  // Worktree disponibili solo quando dichiarati.
  assert.equal(efficiency.worktrees.available, true)
  assert.equal(efficiency.worktrees.total, 3)
  assert.equal(efficiency.worktrees.byStatus.active, 1)
  assert.equal(efficiency.worktrees.byStatus.merged, 1)
  assert.equal(efficiency.worktrees.byStatus.merge_conflict, 1)
  assert.equal(efficiency.worktrees.byStatus.orphaned, 0)

  // Senza dati di fase/worktree la metrica resta "non disponibile", mai 0.
  const bare = computeOrchestrationEfficiency([{ role: 'worker', tokens: 10 }])
  assert.equal(bare.phases.available, false)
  assert.deepEqual(bare.phases.items, [])
  assert.equal(bare.worktrees.available, false)
  assert.equal(bare.worktrees.total, null)
  assert.equal(bare.worktrees.byStatus, null)

  // Il riepilogo di risparmio riusa la stessa classificazione dei ruoli.
  const summary = computeSavingsSummary(records, { mode: 'all', ...SAVINGS_OPTIONS })
  assert.equal(summary.efficiency.workerTurns, 3)
  assert.equal(summary.efficiency.rootTurns, 2)
  assert.equal(summary.efficiency.coordinationToProductiveRatio, 1)

  // Alias di ruolo umani e normalizzazioni di stato.
  assert.equal(classifyTurnRole('develop'), 'worker')
  assert.equal(classifyTurnRole('revisore'), 'reviewer')
  assert.equal(classifyTurnRole('follow-chat'), 'root')
  assert.equal(classifyTurnRole('attesa'), 'wait')
  assert.equal(classifyTurnRole('phase-coordinator'), 'coordinator')
  assert.equal(normalizeTurnStatus(null, 'spawn'), 'running')
  assert.equal(normalizeTurnStatus(null, 'verified'), 'completed')
  assert.equal(normalizeTurnStatus('takeover', null), 'blocked')
  assert.equal(normalizeTurnStatus(null, null), 'unknown')
})

test('V3-07 / A28 — efficienza coerente nella proiezione del database analitico', async t => {
  const base = fs.mkdtempSync(join(os.tmpdir(), 'cxo-v3-07-metrics-'))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const codexHome = join(base, 'codex-home')
  fs.mkdirSync(codexHome, { recursive: true })
  const paths = resolveAnalyticsPaths(codexHome)
  const db = await openAnalyticsDb(paths.analyticsDir)
  try {
    db.prepare(`
      INSERT INTO runs(run_id, thread_id, profile, role, category, complexity, score,
        effective_level, status, started_at, updated_at, finished_at)
      VALUES (?, ?, 'Adaptive', 'develop', 'coding', 1, 2, 2, 'verified', ?, ?, ?)
    `).run(
      'run-eff-1', 'thread-eff-1',
      '2026-12-22T10:00:00.000Z', '2026-12-22T10:05:00.000Z', '2026-12-22T10:05:00.000Z',
    )
    db.prepare(`
      INSERT INTO attempts(run_id, attempt, stage, provider, observed_model, observed_effort,
        outcome, started_at, finished_at)
      VALUES ('run-eff-1', 1, 'initial', 'openai', 'gpt-6-luna', 'low', 'autonomous', ?, ?)
    `).run('2026-12-22T10:00:00.000Z', '2026-12-22T10:05:00.000Z')
    db.prepare(`
      INSERT INTO usage(id, source, granularity, thread_id, at, provider, model, effort,
        input_tokens, output_tokens, total_tokens, reasoning_included)
      VALUES ('u-sup-eff-1', 'codex-native', 'request', 'thread-eff-1', ?, 'openai', 'gpt-6.3-astra',
        'medium', 400, 100, 500, 1)
    `).run('2026-12-22T10:02:00.000Z')

    const costCtx = buildCostContext(db, codexHome)
    const filters = parseFilters({})
    const orchestration = getOrchestration(db, filters, costCtx)
    assert.equal(orchestration.efficiency.workerTurns, 1)
    assert.equal(orchestration.efficiency.rootTurns, 1)
    assert.equal(orchestration.efficiency.waitTurns, 0)
    assert.equal(orchestration.efficiency.distribution.simpleVsComplex.simpleTurns, 1)
    assert.equal(orchestration.efficiency.worktrees.available, false)
  } finally {
    db.close()
  }
})

// ---------------------------------------------------------------------------
// A30 — integrità di prezzi, N/D e valute
// ---------------------------------------------------------------------------

test('V3-07 / A30 — prezzi mancanti restano null (N/D), mai 0', () => {
  const records = [
    { id: 'e-1', role: 'worker', model: 'deepseek/deepseek-v4.1-flash', effort: 'medium', tokens: 10000, provider: 'external' },
  ]
  const summary = computeSavingsSummary(records, { mode: 'external-only', ...SAVINGS_OPTIONS })

  assert.equal(summary.modeConsistent, true)
  assert.equal(summary.pricedPct, 0)
  assert.equal(summary.pricedTurns, 0)
  assert.equal(summary.unpricedTurns, 1)
  assert.equal(summary.actualCost, null)
  // Il costo di baseline è noto; il risparmio no: resta N/D, mai 0.
  closeTo(summary.baselineCost, 0.4, 'baselineCost noto')
  assert.equal(summary.savingsAbsolute, null)
  assert.equal(summary.savingsPct, null)
  assert.equal(summary.actualCostUsd, null)
  closeTo(summary.baselineCostUsd, 0.4, 'baselineCostUsd noto')
  assert.notEqual(summary.actualCost, 0)
  assert.equal(summary.comparableTurns, 0)
  assert.equal(summary.missingPrices.length, 1)
  assert.equal(summary.missingPrices[0].model, 'deepseek/deepseek-v4.1-flash')
  assert.equal(summary.missingPrices[0].effort, 'medium')
  assert.equal(summary.missingPrices[0].turns, 1)
  assert.ok(typeof summary.reason === 'string' && summary.reason.length > 0)
  assert.equal(formatSavingsValue(summary.actualCost), 'N/D')
  assert.equal(formatSavingsValue(0), '0')
  assert.equal(formatSavingsValue(null, { currency: 'USD' }), 'N/D')

  // Perimetro parziale: solo il turno valorizzato entra nel confronto,
  // la copertura resta esplicita e il turno senza prezzo resta N/D.
  const partial = computeSavingsSummary([
    records[0],
    { id: 'o-1', role: 'worker', model: 'gpt-6-luna', effort: 'low', tokens: 10000, provider: 'openai' },
  ], { mode: 'hybrid', ...SAVINGS_OPTIONS })
  assert.equal(partial.pricedPct, 50)
  assert.equal(partial.comparableTurns, 1)
  closeTo(partial.actualCost, 0.02, 'actualCost parziale')
  closeTo(partial.baselineCost, 0.8, 'baselineCost parziale')
  closeTo(partial.comparableBaselineCost, 0.4, 'baselineCost confrontabile')
  closeTo(partial.savingsAbsolute, 0.38, 'savingsAbsolute parziale')
  assert.equal(partial.missingActualPrice, 1)
  assert.equal(partial.missingBaselinePrice, 0)
  assert.equal(partial.missingPrices.length, 1)

  // Modalità sconosciuta: errore esplicito, nessun risultato inventato.
  assert.throws(
    () => computeSavingsSummary([], { mode: 'ibrida' }),
    /Modalità risparmio sconosciuta/,
  )
})

test('V3-07 / A30 — EUR e USD restano separati: nessuna conversione automatica', () => {
  const pricing = {
    currency: 'USD',
    models: {
      'gpt-6.3-astra': { medium: { amount: 0.04, currency: 'USD' } },
      'modello-eur': { high: { amount: 0.05, currency: 'EUR' } },
    },
  }
  const records = [
    { id: 'eur-1', role: 'worker', model: 'modello-eur', effort: 'high', tokens: 10000, provider: 'external' },
    { id: 'usd-1', role: 'worker', model: 'gpt-6.3-astra', effort: 'medium', tokens: 10000, provider: 'openai' },
  ]
  const summary = computeSavingsSummary(records, { mode: 'all', baselineKey: 'astra-medium', pricing })
  const hybrid = summary.modes.hybrid

  assert.equal(hybrid.currency, 'MIXED')
  assert.equal(hybrid.currencyMismatch, true)
  assert.equal(hybrid.actualCost, null)
  assert.equal(hybrid.baselineCost, null)
  assert.equal(hybrid.savingsAbsolute, null)
  assert.equal(hybrid.savingsPct, null)
  assert.equal(hybrid.actualCostUsd, null)
  assert.equal(hybrid.savingsUsd, null)

  // I due importi esistono solo separati per valuta, mai sommati.
  assert.deepEqual(hybrid.byCurrency.actual, { EUR: 0.5, USD: 0.4 })
  assert.equal(hybrid.byCurrency.comparable.USD.actual, 0.4)
  assert.equal(hybrid.byCurrency.comparable.USD.baseline, 0.4)
  assert.equal(hybrid.byCurrency.comparable.USD.turns, 1)
  assert.equal(hybrid.byCurrency.comparable.EUR, undefined)
  assert.equal(hybrid.currencyMismatchTurns, 1)
  assert.ok(!JSON.stringify(hybrid).includes('0.9'))

  // Valuta unica esplicita: i totali tornano calcolabili senza ambiguità.
  const eurOnly = computeSavingsSummary(
    [records[0]],
    {
      mode: 'all',
      baselineKey: 'astra-medium',
      pricing: {
        currency: 'USD',
        models: {
          'gpt-6.3-astra': { medium: { amount: 0.04, currency: 'EUR' } },
          'modello-eur': { high: { amount: 0.05, currency: 'EUR' } },
        },
      },
    },
  ).modes.hybrid
  assert.equal(eurOnly.currency, 'EUR')
  closeTo(eurOnly.actualCost, 0.5, 'actualCost EUR')
  closeTo(eurOnly.baselineCost, 0.4, 'baselineCost EUR')
  assert.equal(eurOnly.actualCostUsd, null)
  assert.equal(eurOnly.savingsAbsolute !== null, true)

  // Il listino sintetico non presta prezzi tra effort né tra modelli.
  const index = buildSavingsPricing(SAVINGS_ORACLE.pricing)
  assert.equal(lookupSavingsPrice(index, { model: 'deepseek/deepseek-v4.1-flash', effort: 'medium' }), null)
  assert.equal(lookupSavingsPrice(index, { model: 'modello-inesistente', effort: 'low' }), null)
  const astra = resolveSavingsBaseline(index, 'astra-medium')
  assert.equal(astra.model, 'gpt-6.3-astra')
  assert.equal(astra.effort, 'medium')
  closeTo(astra.price.amount, 0.04, 'prezzo baseline astra')
  const unknown = resolveSavingsBaseline(index, 'sconosciuta-top')
  assert.equal(unknown.available, false)
  assert.equal(unknown.price, null)
  assert.equal(DEFAULT_SAVINGS_BASELINE_KEY, 'astra-medium')
})

test('V3-07 / A30 — i riepiloghi dal database analitico condividono le stesse regole', async t => {
  const base = fs.mkdtempSync(join(os.tmpdir(), 'cxo-v3-07-savings-db-'))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const codexHome = join(base, 'codex-home')
  fs.mkdirSync(codexHome, { recursive: true })
  const paths = resolveAnalyticsPaths(codexHome)
  const db = await openAnalyticsDb(paths.analyticsDir)
  try {
    db.prepare(`
      INSERT INTO runs(run_id, profile, role, category, complexity, score, effective_level,
        status, started_at, updated_at, finished_at)
      VALUES ('run-sav-db-1', 'Adaptive', 'develop', 'coding', 1, 2, 2, 'verified', ?, ?, ?)
    `).run(
      '2026-12-22T10:00:00.000Z', '2026-12-22T10:03:00.000Z', '2026-12-22T10:03:00.000Z',
    )
    db.prepare(`
      INSERT INTO attempts(run_id, attempt, stage, provider, observed_model, observed_effort,
        outcome, started_at, finished_at)
      VALUES ('run-sav-db-1', 1, 'initial', 'openai', 'gpt-6-luna', 'low', 'autonomous', ?, ?)
    `).run('2026-12-22T10:00:00.000Z', '2026-12-22T10:03:00.000Z')
    db.prepare(`
      INSERT INTO usage(id, source, granularity, run_id, attempt, at, provider, model, effort,
        input_tokens, output_tokens, total_tokens, reasoning_included)
      VALUES ('u-sav-db-1', 'codex-native', 'request', 'run-sav-db-1', 1, ?,
        'openai', 'gpt-6-luna', 'low', 9000, 1000, 10000, 1)
    `).run('2026-12-22T10:01:00.000Z')

    const costCtx = buildCostContext(db, codexHome)
    const filters = parseFilters({ savingsMode: 'openai-only' })
    assert.equal(filters.savingsMode, 'openai-only')

    const summary = getSavingsModes(db, filters, costCtx, { pricing: SAVINGS_ORACLE.pricing })
    assert.equal(summary.mode, 'openai-only')
    assert.equal(summary.turns.total, 1)
    assert.equal(summary.efficiency.workerTurns, 1)
    assert.equal(summary.pricedPct, 100)
    closeTo(summary.actualCostUsd, 0.02, 'actualCostUsd db')
    closeTo(summary.baselineCostUsd, 0.4, 'baselineCostUsd db')
    closeTo(summary.savingsUsd, 0.38, 'savingsUsd db')

    // La vista costi espone il riepilogo solo quando richiesto.
    const withoutModes = getCostsView(db, parseFilters({}), costCtx)
    assert.equal(withoutModes.savingsModes, undefined)
    const withModes = getCostsView(db, filters, costCtx)
    assert.equal(withModes.savingsModes.mode, 'openai-only')

    // Baseline sconosciuta: errore esplicito senza risultati inventati.
    assert.throws(
      () => getSavingsModes(db, parseFilters({ savingsMode: 'all', baseline: 'inesistente-top' }), costCtx),
      /Baseline sconosciuta/,
    )
  } finally {
    db.close()
  }
})

test('V3-07 / A25-A26 — percorso reale: prezzi dal contesto costi e baseline dal catalogo', t => {
  const base = fs.mkdtempSync(join(os.tmpdir(), 'cxo-v3-07-costctx-'))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const codexHome = join(base, 'codex-home')
  fs.mkdirSync(codexHome, { recursive: true })
  savePricingConfig({
    currency: 'USD',
    versions: [
      { provider: 'openai', model: 'gpt-6.3-astra', input_per_m: 10, cache_per_m: 2.5, output_per_m: 40, valid_from: '2026-01-01T00:00:00Z' },
      { provider: 'openai', model: 'gpt-6-luna', input_per_m: 1, cache_per_m: 0.25, output_per_m: 4, valid_from: '2026-01-01T00:00:00Z' },
    ],
  }, codexHome)
  const costCtx = buildCostContext(null, codexHome)
  const records = [
    {
      id: 'u1', role: 'worker', provider: 'openai', model: 'gpt-6-luna', effort: 'low',
      at: '2026-12-19T12:00:00Z', input_tokens: 9000, output_tokens: 1000, total_tokens: 10000, reasoning_included: 1,
    },
    {
      id: 'u2', role: 'supervisor', provider: 'openai', model: 'gpt-6.3-astra', effort: 'medium',
      at: '2026-12-19T12:01:00Z', input_tokens: 2000, output_tokens: 500, total_tokens: 2500, reasoning_included: 1,
    },
  ]
  const summary = computeSavingsSummary(records, { mode: 'openai-only', costCtx })

  // La baseline si risolve dal catalogo reale anche senza listino per effort.
  assert.equal(summary.baseline.available, true)
  assert.equal(summary.baseline.model, 'gpt-6.3-astra')
  assert.equal(summary.baseline.effort, 'medium')
  assert.equal(summary.currency, 'USD')
  assert.equal(summary.filters.costContextProvided, true)
  closeTo(summary.actualCost, 0.053, 'actualCost dal contesto costi')
  closeTo(summary.baselineCost, 0.17, 'baselineCost dal contesto costi')
  closeTo(summary.savingsAbsolute, 0.117, 'savingsAbsolute dal contesto costi')
  closeTo(summary.savingsPct, 68.82, 'savingsPct dal contesto costi')
  assert.equal(summary.pricedPct, 100)
  assert.equal(summary.turns.supervisor, 1)
  assert.equal(summary.efficiency.rootTurns, 1)
  assert.equal(summary.efficiency.workerTurns, 1)
  assert.equal(formatSavingsValue(summary.savingsAbsolute, { currency: 'USD' }), '0.117 USD')
})

// ---------------------------------------------------------------------------
// A31 / A32 (unità) — vista live "Lavoro in corso"
// ---------------------------------------------------------------------------

// Il riferimento è il momento reale di esecuzione: i file appena scritti
// sono freschi e `NOW + 2h` li rende inequivocabilmente vecchi.
const NOW = Date.now()
const STALE_AFTER_MS = 5 * 60 * 1000
// Marcatori sintetici che non devono mai comparire nello snapshot.
const PRIVATE_SENTINELS = [
  'PROMPT SEGRETO',
  'TRASCRIZIONE RISERVATA',
  'snippet riservato',
  'sk-live-segreto',
]

function minutesBefore(minutes) {
  return new Date(NOW - minutes * 60000).toISOString()
}

function writeJson(file, value) {
  fs.mkdirSync(dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', 'utf8')
}

function runFixture(run, { workerThread, ticketId, phase, action, model, effort, updatedAt, finishedAt }) {
  return {
    run,
    profile: 'Adaptive',
    role: run.startsWith('r-') ? 'review' : (run.startsWith('c-') ? 'coordinator' : 'develop'),
    category: 'coding',
    complexity: 2,
    risk: 1,
    uncertainty: 1,
    score: 3,
    initialLevel: 3,
    routes: [{ model, effort }],
    rev: 2,
    attempt: 1,
    action,
    run,
    workerThread,
    ticketId,
    phase,
    supervisor: { model: 'gpt-6.3-astra', effort: 'medium' },
    mode: 'hybrid',
    startedAt: Date.parse(minutesBefore(30)),
    updatedAt: Date.parse(updatedAt),
    ...(finishedAt ? { finishedAt: Date.parse(finishedAt) } : {}),
    prompt: `PROMPT SEGRETO per ${ticketId ?? run}`,
  }
}

function makeLiveWorkspace(t) {
  const base = fs.mkdtempSync(join(os.tmpdir(), 'cxo-v3-07-live-'))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const projectRoot = join(base, 'progetto-vista-live')
  const codexHome = join(base, 'codex-home')
  fs.mkdirSync(join(projectRoot, '.orchestrator', 'plans'), { recursive: true })
  fs.mkdirSync(join(projectRoot, '.orchestrator', 'runs'), { recursive: true })
  fs.mkdirSync(codexHome, { recursive: true })
  return { base, projectRoot, codexHome }
}

function writeLiveOracleFixtures({ projectRoot, codexHome }) {
  const plansDir = join(projectRoot, '.orchestrator', 'plans')
  const runsDir = join(projectRoot, '.orchestrator', 'runs')
  const phases = [...new Set(LIVE_ORACLE.tickets.map(ticket => ticket.phase))]

  writeJson(join(plansDir, `${LIVE_ORACLE.planId}.json`), {
    schemaVersion: 1,
    planId: LIVE_ORACLE.planId,
    title: LIVE_ORACLE.title,
    autonomyMode: LIVE_ORACLE.autonomyMode,
    useWorktrees: 'always',
    phases: phases.map(phaseId => ({
      phaseId,
      tickets: LIVE_ORACLE.tickets.filter(ticket => ticket.phase === phaseId).map((ticket, index) => ({
        ticketId: ticket.id,
        title: ticket.title,
        dependsOn: [],
        parallelGroup: phaseId === 'F1' ? `g-${index}` : null,
        files: [`src/${ticket.id.toLowerCase()}.mjs`],
      })),
    })),
  })
  writeJson(join(plansDir, `${LIVE_ORACLE.planId}.state.json`), {
    schemaVersion: 1,
    planId: LIVE_ORACLE.planId,
    tickets: Object.fromEntries(LIVE_ORACLE.tickets.map(ticket => [ticket.id, ticket.status])),
    blocks: [{
      code: 'permission_denied',
      ticketId: 'T-05',
      detail: 'TRASCRIZIONE RISERVATA con sk-live-segreto',
    }],
  })

  writeJson(join(runsDir, 'c-01.json'), runFixture('c-01', {
    workerThread: 'c-01', ticketId: null, phase: 'F1', action: 'spawn',
    model: 'deepseek/deepseek-v4.1-flash', effort: 'high', updatedAt: minutesBefore(2),
  }))
  writeJson(join(runsDir, 'run-t01.json'), runFixture('run-t01', {
    workerThread: 'w-01', ticketId: 'T-01', phase: 'F0', action: 'verified',
    model: 'deepseek/deepseek-v4.1-flash', effort: 'max',
    updatedAt: minutesBefore(40), finishedAt: minutesBefore(40),
  }))
  writeJson(join(runsDir, 'run-t02.json'), runFixture('run-t02', {
    workerThread: 'w-01', ticketId: 'T-02', phase: 'F1', action: 'verified',
    model: 'deepseek/deepseek-v4.1-flash', effort: 'max',
    updatedAt: minutesBefore(30), finishedAt: minutesBefore(30),
  }))
  writeJson(join(runsDir, 'run-t03.json'), runFixture('run-t03', {
    workerThread: 'w-02', ticketId: 'T-03', phase: 'F1', action: 'spawn',
    model: 'deepseek/deepseek-v4.1-flash', effort: 'max', updatedAt: minutesBefore(2),
  }))
  writeJson(join(runsDir, 'run-t04.json'), runFixture('run-t04', {
    workerThread: 'w-03', ticketId: 'T-04', phase: 'F1', action: 'spawn',
    model: 'deepseek/deepseek-v4.1-flash', effort: 'max', updatedAt: minutesBefore(3),
  }))
  writeJson(join(runsDir, 'run-t05.json'), runFixture('run-t05', {
    workerThread: 'w-02', ticketId: 'T-05', phase: 'F1', action: 'blocked',
    model: 'deepseek/deepseek-v4.1-flash', effort: 'max', updatedAt: minutesBefore(1),
  }))
  writeJson(join(runsDir, 'r-01.json'), runFixture('r-01', {
    workerThread: 'r-01', ticketId: null, phase: 'F1', action: 'verified',
    model: 'gpt-6.3-astra', effort: 'medium',
    updatedAt: minutesBefore(20), finishedAt: minutesBefore(20),
  }))

  fs.writeFileSync(join(runsDir, 'run-t05.events.jsonl'), [
    JSON.stringify({ v: 2, run: 'run-t05', rev: 0, type: 'start', attempt: 1, action: 'spawn', at: Date.parse(minutesBefore(5)) }),
    JSON.stringify({
      v: 2, run: 'run-t05', rev: 1, type: 'help', helpId: 'H1', action: 'guide', attempt: 1,
      workerThreadHash: 'a'.repeat(64), turnId: null, cost: null, blocking: true,
      at: Date.parse(minutesBefore(1)),
    }),
  ].join('\n') + '\n', 'utf8')

  writeJson(join(projectRoot, '.orchestrator', 'worktrees-state.json'), {
    schemaVersion: 1,
    worktrees: [
      {
        id: 'wt-t01', ticketId: 'T-01', branch: 'cxo/oracle-live-8/T-01', plan: LIVE_ORACLE.planId,
        base: 'main', baseCommit: null, path: '.orchestrator/worktrees/wt-t01', status: 'merged',
        createdAt: minutesBefore(120), updatedAt: minutesBefore(40),
      },
      {
        id: 'wt-t03', ticketId: 'T-03', branch: 'cxo/oracle-live-8/T-03', plan: LIVE_ORACLE.planId,
        base: 'main', baseCommit: null, path: '.orchestrator/worktrees/wt-t03', status: 'active',
        createdAt: minutesBefore(10), updatedAt: minutesBefore(2),
      },
      {
        id: 'wt-t04', ticketId: 'T-04', branch: 'cxo/oracle-live-8/T-04', plan: LIVE_ORACLE.planId,
        base: 'main', baseCommit: null, path: '.orchestrator/worktrees/wt-t04', status: 'active',
        createdAt: minutesBefore(10), updatedAt: minutesBefore(3),
      },
      {
        id: 'wt-t05', ticketId: 'T-05', branch: 'cxo/oracle-live-8/T-05', plan: LIVE_ORACLE.planId,
        base: 'main', baseCommit: null, path: '.orchestrator/worktrees/wt-t05', status: 'active',
        createdAt: minutesBefore(9), updatedAt: minutesBefore(1),
      },
    ],
  })

  const projectKey = createHash('sha256').update(resolve(projectRoot)).digest('hex')
  writeJson(
    join(codexHome, 'orchestrator', 'review-loops', projectKey, 'campagna-f2', 'snapshot.json'),
    {
      campaignId: 'campagna-f2',
      state: 'fixing',
      campaignRev: 7,
      round: 2,
      fixPass: 1,
      startedAt: minutesBefore(60),
      at: minutesBefore(2),
      budget: { allowed: true },
      settings: {
        blockingSeverities: ['P0', 'P1'],
        budget: { maxTokens: 100000, maxCost: 5, currency: 'USD', maxMinutes: 120 },
      },
      findings: [
        { findingId: 'F-01', severity: 'P1', classification: 'open', title: 'snippet riservato' },
        { findingId: 'F-02', severity: 'P2', classification: 'open', detail: 'nota non bloccante' },
        { findingId: 'F-03', severity: 'P0', classification: 'verified_fixed', detail: 'snippet riservato' },
      ],
      charges: [{ tokens: 20000, cost: 1.5, currency: 'USD', kind: 'reported' }],
      runs: [{ runId: 'rr-1', usage: { tokens: 30000, cost: 1.0, currency: 'USD', kind: 'reported' } }],
      transcript: 'TRASCRIZIONE RISERVATA con sk-live-segreto',
    },
  )

  const continuityKey = `project_${createHash('sha256').update(fs.realpathSync(projectRoot)).digest('hex').slice(0, 32)}`
  writeJson(join(codexHome, 'orchestrator', 'ux-continuity', 'v1', 'state.json'), {
    schemaVersion: 1,
    kind: 'cxo-ux-continuity-state',
    revision: 3,
    updatedAt: minutesBefore(1),
    snapshots: {
      snap_1: {
        prompt: 'PROMPT SEGRETO di continuità',
        transcript: 'TRASCRIZIONE RISERVATA',
      },
    },
    codes: {},
    preferences: {},
    identityWarnings: {},
    segments: [
      {
        schemaVersion: 1,
        kind: 'cxo-ux-supervision-segment',
        segmentId: 'seg_root_1',
        projectKey: continuityKey,
        snapshotId: 'snap_1',
        chatRef: 'chat-a',
        route: { provider: 'openai', model: 'gpt-6.3-astra', effort: 'medium' },
        startedAt: minutesBefore(90),
        endedAt: minutesBefore(10),
        tokens: 12000,
        cost: { currency: 'USD', amountMinor: 480 },
        outcome: 'completed',
      },
      {
        schemaVersion: 1,
        kind: 'cxo-ux-supervision-segment',
        segmentId: 'closure_flash_1',
        projectKey: continuityKey,
        snapshotId: null,
        chatRef: null,
        route: { provider: 'deepseek', model: 'deepseek/deepseek-v4.1-flash', effort: 'max' },
        startedAt: minutesBefore(9),
        endedAt: null,
        tokens: null,
        cost: null,
        outcome: null,
      },
    ],
  })
}

test('V3-07 / A31 — oracolo live: conteggi esatti, subagenti per ruolo/modello/effort, HELP H1', t => {
  const workspace = makeLiveWorkspace(t)
  writeLiveOracleFixtures(workspace)
  const snapshot = buildLiveSnapshot({
    projectRoot: workspace.projectRoot,
    codexHome: workspace.codexHome,
    now: NOW,
    staleAfterMs: STALE_AFTER_MS,
  })

  assert.equal(snapshot.active, true)
  assert.equal(snapshot.connection.state, 'live')
  assert.equal(snapshot.connection.label, 'Live')

  // Piano attivo, fasi e ticket.
  assert.equal(snapshot.plan.planId, LIVE_ORACLE.planId)
  assert.equal(snapshot.plan.currentPhase, 'F1')
  assert.deepEqual(snapshot.plan.phases.map(phase => phase.phaseId), ['F0', 'F1', 'F2', 'F3'])
  const expectedTickets = LIVE_ORACLE.expected.ticketCounts
  for (const [key, value] of Object.entries(expectedTickets)) {
    assert.equal(snapshot.plan.tickets[key], value, `ticket ${key}`)
  }
  assert.equal(snapshot.plan.tickets.unknown, 0)
  const ticketT01 = snapshot.plan.tickets.items.find(ticket => ticket.id === 'T-01')
  assert.equal(ticketT01.worktreeId, 'wt-t01')
  assert.equal(ticketT01.worktreeStatus, 'merged')
  const ticketT05 = snapshot.plan.tickets.items.find(ticket => ticket.id === 'T-05')
  assert.equal(ticketT05.helpId, 'H1')
  assert.equal(ticketT05.worktreeStatus, 'active')

  // Subagenti: 5 totali (1 coordinatore, 3 worker, 1 revisore).
  const expectedSubagents = LIVE_ORACLE.expected.subagentCounts
  assert.equal(snapshot.subagents.total, expectedSubagents.total)
  assert.equal(snapshot.subagents.coordinators, expectedSubagents.coordinators)
  assert.equal(snapshot.subagents.workers, expectedSubagents.workers)
  assert.equal(snapshot.subagents.reviewers, expectedSubagents.reviewers)
  assert.deepEqual(snapshot.subagents.byStatus, { running: 2, completed: 2, blocked: 1, failed: 0, pending: 0, unknown: 0 })
  const byModelEffort = Object.fromEntries(snapshot.subagents.byModelEffort.map(group =>
    [`${group.model}|${group.effort}`, group]))
  assert.equal(byModelEffort['deepseek/deepseek-v4.1-flash|high'].subagents, 1)
  assert.equal(byModelEffort['deepseek/deepseek-v4.1-flash|high'].roles.coordinator, 1)
  assert.equal(byModelEffort['deepseek/deepseek-v4.1-flash|max'].subagents, 3)
  assert.equal(byModelEffort['deepseek/deepseek-v4.1-flash|max'].roles.worker, 3)
  assert.equal(byModelEffort['gpt-6.3-astra|medium'].subagents, 1)
  assert.equal(byModelEffort['gpt-6.3-astra|medium'].roles.reviewer, 1)

  // HELP H1 aperto sul ticket bloccato T-05.
  assert.equal(snapshot.openHelp.length, LIVE_ORACLE.expected.openHelpCount)
  assert.equal(snapshot.openHelp[0].id, 'H1')
  assert.equal(snapshot.openHelp[0].ticketId, 'T-05')
  assert.equal(snapshot.openHelp[0].phase, 'F1')
  assert.equal(snapshot.openHelp[0].blocking, true)

  // Worktree paralleli.
  assert.equal(snapshot.worktrees.available, true)
  assert.equal(snapshot.worktrees.total, 4)
  assert.equal(snapshot.worktrees.byStatus.active, 3)
  assert.equal(snapshot.worktrees.byStatus.merged, 1)
  assert.equal(snapshot.worktrees.byStatus.merge_conflict, 0)

  // Campagna review-loop: stato, round, difetti bloccanti e budget residuo.
  assert.equal(snapshot.reviews.available, true)
  assert.equal(snapshot.reviews.activeCampaignId, 'campagna-f2')
  const campaign = snapshot.reviews.campaigns[0]
  assert.equal(campaign.state, 'fixing')
  assert.equal(campaign.round, 2)
  assert.equal(campaign.findings.open, 2)
  assert.equal(campaign.findings.blockingOpen, 1)
  assert.deepEqual(campaign.findings.blockingIds, ['F-01'])
  assert.equal(campaign.budget.residual.tokens, 50000)
  closeTo(campaign.budget.residual.cost, 2.5, 'budget residuo costo')
  assert.equal(campaign.budget.residual.minutes, 62)
  assert.equal(snapshot.reviews.blockingOpen, 1)

  // Supervisione: Root chiuso, chiusura temporanea Flash attiva.
  assert.equal(snapshot.supervision.available, true)
  assert.equal(snapshot.supervision.state, 'closure-active')
  assert.equal(snapshot.supervision.current.kind, 'closure')
  assert.equal(snapshot.supervision.current.model, 'deepseek/deepseek-v4.1-flash')
  assert.equal(snapshot.supervision.summary.segments, 2)
  assert.equal(snapshot.supervision.summary.open, 1)
  assert.equal(snapshot.supervision.summary.tokensKnown, 1)
  assert.equal(snapshot.supervision.summary.tokensMissing, 1)

  // Riepilogo compatto per `--compact` e CLI.
  const compact = summarizeLiveSnapshot(snapshot)
  assert.equal(compact.ok, true)
  assert.equal(compact.active, true)
  assert.equal(compact.connection.state, 'live')
  assert.equal(compact.planId, LIVE_ORACLE.planId)
  assert.equal(compact.tickets.total, 8)
  assert.equal(compact.subagents.total, 5)
  assert.deepEqual(compact.openHelp, ['H1'])
  assert.equal(compact.worktrees.total, 4)
  assert.equal(compact.reviews.activeCampaignId, 'campagna-f2')
  assert.equal(compact.supervision.state, 'closure-active')

  // Efficienza ricavabile anche dalla vista live, senza contenuti.
  const turns = liveSnapshotTurns(snapshot)
  assert.equal(turns.length, 5)
  assert.ok(turns.every(turn => turn.model !== null))
  const efficiency = computeOrchestrationEfficiency(turns)
  assert.equal(efficiency.coordinatorTurns, 1)
  assert.equal(efficiency.workerTurns, 3)
  assert.equal(efficiency.reviewerTurns, 1)

  // Stato "Stale" oltre la soglia di inattività.
  const stale = buildLiveSnapshot({
    projectRoot: workspace.projectRoot,
    codexHome: workspace.codexHome,
    now: NOW + 2 * 60 * 60 * 1000,
    staleAfterMs: STALE_AFTER_MS,
  })
  assert.equal(stale.active, true)
  assert.equal(stale.connection.state, 'stale')
  assert.equal(stale.connection.label, 'Stale')
  assert.equal(stale.connection.stale, true)
})

test('V3-07 / A32 — stato vuoto pulito con ultimo piano concluso', t => {
  const workspace = makeLiveWorkspace(t)
  const plansDir = join(workspace.projectRoot, '.orchestrator', 'plans')
  writeJson(join(plansDir, 'chiuso-8.json'), {
    schemaVersion: 1,
    planId: 'chiuso-8',
    title: 'Piano concluso',
    autonomyMode: 'full-until-blocked',
    useWorktrees: 'never',
    phases: [
      { phaseId: 'F0', tickets: [{ ticketId: 'C-01', title: 'Primo' }, { ticketId: 'C-02', title: 'Secondo' }] },
    ],
  })
  writeJson(join(plansDir, 'chiuso-8.state.json'), {
    schemaVersion: 1,
    planId: 'chiuso-8',
    tickets: { 'C-01': 'completed', 'C-02': 'verified' },
    blocks: [],
  })
  // Un run vecchio già concluso: non riattiva il lavoro.
  writeJson(join(workspace.projectRoot, '.orchestrator', 'runs', 'run-vecchio.json'), runFixture('run-vecchio', {
    workerThread: 'w-vecchio', ticketId: 'C-02', phase: 'F0', action: 'verified',
    model: 'deepseek/deepseek-v4.1-flash', effort: 'max',
    updatedAt: minutesBefore(600), finishedAt: minutesBefore(600),
  }))

  const snapshot = buildLiveSnapshot({
    projectRoot: workspace.projectRoot,
    codexHome: workspace.codexHome,
    now: NOW,
    staleAfterMs: STALE_AFTER_MS,
  })
  assert.equal(snapshot.active, false)
  assert.equal(snapshot.connection.state, 'idle')
  assert.equal(snapshot.connection.label, LIVE_EMPTY_HINT)
  assert.equal(snapshot.connection.hint, LIVE_EMPTY_HINT)
  assert.equal(snapshot.plan, null)
  assert.equal(snapshot.history.lastPlan.planId, 'chiuso-8')
  assert.equal(snapshot.history.lastPlan.title, 'Piano concluso')
  // L'ultima sessione conclusa resta visibile, ma non c'è lavoro attivo.
  assert.equal(snapshot.subagents.total, 1)
  assert.equal(snapshot.subagents.byStatus.completed, 1)
  assert.equal(snapshot.history.lastRun.runId, 'run-vecchio')
  const compact = summarizeLiveSnapshot(snapshot)
  assert.equal(compact.ok, true)
  assert.equal(compact.active, false)
  assert.equal(compact.connection.hint, LIVE_EMPTY_HINT)
  assert.equal(compact.planId, null)
  assert.equal(compact.tickets, null)
  assert.deepEqual(compact.openHelp, [])
})

test('V3-07 / A32 — privacy: zero prompt, trascrizioni, segreti o contenuti', t => {
  const workspace = makeLiveWorkspace(t)
  writeLiveOracleFixtures(workspace)
  const snapshot = buildLiveSnapshot({
    projectRoot: workspace.projectRoot,
    codexHome: workspace.codexHome,
    now: NOW,
    staleAfterMs: STALE_AFTER_MS,
  })
  const serialized = JSON.stringify(snapshot)
    + JSON.stringify(summarizeLiveSnapshot(snapshot))
    + JSON.stringify(liveSnapshotTurns(snapshot))
  for (const sentinel of PRIVATE_SENTINELS) {
    assert.ok(!serialized.includes(sentinel), `marcatore privato presente nello snapshot: ${sentinel}`)
  }
  // Il dettaglio dei blocchi e dei difetti non viene proiettato: compaiono
  // solo i campi previsti dal contratto, mai le chiavi testuali.
  assert.ok(!serialized.includes('"detail"'))
  assert.ok(!serialized.includes('"transcript"'))
  assert.ok(!serialized.includes('"prompt"'))
  // I thread worker restano pseudonimizzati.
  assert.ok(!serialized.includes('"w-01"'))
  const worker = snapshot.subagents.items.find(item => item.roleClass === 'worker')
  assert.match(worker.ref, /^w_[0-9a-f]{12}$/)

  // Il controllo strutturale rileva davvero i campi vietati.
  assert.deepEqual(auditLiveSnapshotPrivacy(snapshot), { ok: true, findings: [] })
  const dirty = auditLiveSnapshotPrivacy({ nested: [{ prompt: 'x' }, { tokens: 5 }] })
  assert.equal(dirty.ok, false)
  assert.deepEqual(dirty.findings, [{ path: 'nested[0].prompt', key: 'prompt' }])
})

test('3.2.2 · codex-auto-review non modifica quota, modalità o risparmio dei worker esterni', () => {
  const pricing = { currency: 'USD', models: {
    'gpt-6.3-astra': { medium: 0.04 },
    'deepseek/flash': { high: 0.01 },
    'codex-auto-review': { low: { amount: 0.03, currency: 'EUR' } },
  } }
  const work = { provider: 'deepseek', model: 'deepseek/flash', role: 'reviewer', effort: 'high', tokens: 1000 }
  const approval = { provider: 'openai', model: 'codex-auto-review', effort: 'low', tokens: 2000 }
  const options = { mode: 'all', pricing }
  const expected = computeSavingsSummary([work], options)
  const result = computeSavingsSummary([work, approval], options)
  assert.deepEqual(result.modes, expected.modes)
  assert.deepEqual(result.efficiency, expected.efficiency)
  assert.equal(result.modes['external-only'].quotaOpenAiSavedPct, 100)
  assert.equal(result.modes['external-only'].modeConsistent, true)
  assert.equal(result.autoReview.tokens, 2000)
  assert.deepEqual(result.autoReview.actual.byCurrency, { EUR: 0.06 })
  assert.deepEqual(result.autoReview.baseline.byCurrency, { USD: 0.08 })
  const only = computeSavingsSummary([approval], { mode: 'openai-only', pricing })
  assert.equal(only.savingsAbsolute, null)
  assert.equal(only.savingsPct, null)
  assert.equal(only.quotaOpenAiSavedPct, null)
  assert.equal(only.records.inScope, 0)
  const unknown = computeSavingsSummary([{ ...approval, tokens: null }], options)
  assert.equal(unknown.autoReview.tokens, null)
  assert.equal(unknown.autoReview.actual.priced, 0)
  assert.equal(unknown.autoReview.baseline.priced, 0)
})
