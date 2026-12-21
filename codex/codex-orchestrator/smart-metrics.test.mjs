import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'

import {
  SMART_EXPORT_COLUMNS,
  resolveSmartPaths,
  validateAnalyticsProjection,
  validateAnalyticsRow,
  validateSmartEvent,
} from './plugins/codex-orchestrator/smart/contracts.mjs'
import {
  buildSmartProjection,
  computeSmartSummary,
} from './plugins/codex-orchestrator/analytics/metrics/smart.mjs'
import {
  smartCostsFromUsage,
} from './plugins/codex-orchestrator/analytics/metrics/smart-costs.mjs'
import {
  buildSmartExportRows,
  exportSmartCsv,
} from './plugins/codex-orchestrator/analytics/metrics/export.mjs'
import { resolveAnalyticsPaths } from './plugins/codex-orchestrator/analytics/paths.mjs'
import {
  openAnalyticsDb,
  readSmartAnalyticsRows,
  readSmartDecisions,
} from './plugins/codex-orchestrator/analytics/storage/db.mjs'
import {
  loadSettings,
  saveSettings,
} from './plugins/codex-orchestrator/analytics/settings.mjs'
import { importSmart } from './plugins/codex-orchestrator/analytics/sources/smart.mjs'
import { reconcileSmartCorrelations } from './plugins/codex-orchestrator/analytics/correlation/reconcile.mjs'
import {
  appendSmartEvent,
  reserveWorker,
} from './plugins/codex-orchestrator/smart/store.mjs'

const clone = value => structuredClone(value)
const readFixture = name => JSON.parse(fs.readFileSync(
  new URL(`./fixtures/smart-delegation/${name}`, import.meta.url),
  'utf8'
))

const economics = readFixture('economics.json')
const eventFixtures = readFixture('events.json').streams
const delegateEvents = eventFixtures
  .find(stream => stream.name === 'delegate_with_reconciliation').events
const directEvents = eventFixtures
  .find(stream => stream.name === 'direct_terminal').events
const blockedEvents = eventFixtures
  .find(stream => stream.name === 'blocked_terminal').events

function approx(actual, expected, epsilon = 1e-9, label = 'valore') {
  assert.ok(Number.isFinite(actual), `${label}: atteso numero finito, ricevuto ${actual}`)
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `${label}: atteso ${expected}, ricevuto ${actual}`
  )
}

function makeRow(overrides = {}) {
  const row = {
    decisionId: 'm_dec_1',
    requestGroupId: 'm_req_1',
    projectRef: 'proj_m',
    conversationRef: 'chat_m',
    action: 'delegate',
    reasons: ['isolated_context'],
    category: 'analysis',
    role: 'explore',
    complexity: 1,
    risk: 1,
    uncertainty: 0,
    level: 2,
    route: { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'high' },
    setupVersion: 'daily-v1',
    verification: 'verified',
    coverage: 'complete',
    observedOpenAiTokens: 1000,
    referenceOpenAiTokens: 3000,
    externalTokens: 500,
    deltaTokens: 2000,
    comparable: true,
    excludedReason: null,
    costsByCurrency: {},
    ...overrides,
  }
  if (row.comparable) {
    row.deltaTokens = row.referenceOpenAiTokens - row.observedOpenAiTokens
    row.excludedReason = null
  }
  return row
}

// ---------------------------------------------------------------------------
// T26 · fixture A/B/C: identità matematiche e proiezione canonica
// ---------------------------------------------------------------------------

test('SD-10 · T26 fixture A/B/C: totali, riduzione 54,17%, B negativa e copertura 2/3', () => {
  const rows = clone(economics.projection.rows)
  const projection = buildSmartProjection({ rows, method: economics.method })

  // La proiezione prodotta coincide con quella canonica del contratto.
  validateAnalyticsProjection(projection)
  assert.deepEqual(projection, economics.projection)

  const { summary, costsByCurrency, exclusions, rows: outRows } = projection
  assert.equal(outRows.length, 3)
  assert.equal(summary.uniqueRequests, 3)
  assert.equal(summary.decisions, 3)
  assert.equal(summary.units, 3)
  assert.equal(summary.comparableRequests, 2)
  assert.equal(summary.eligibleConcludedRequests, 3)
  assert.equal(summary.blockedRequests, 0)
  assert.deepEqual(summary.excluded, {
    nonEquivalent: 0,
    incompleteAttribution: 0,
    noReference: 1,
    active: 0,
  })

  assert.equal(summary.observedOpenAiTokens, 6500)
  assert.equal(summary.externalTokens, 10600)
  assert.equal(summary.comparableReferenceOpenAiTokens, 12000)
  assert.equal(summary.comparableObservedOpenAiTokens, 5500)
  assert.equal(summary.deltaTokens, 6500)
  assert.equal(summary.deltaTokens, summary.comparableReferenceOpenAiTokens
    - summary.comparableObservedOpenAiTokens)
  approx(summary.reductionPct, 54.166666666666664, 1e-12, 'riduzione')
  assert.equal(Math.round(summary.reductionPct * 100) / 100, 54.17)
  approx(summary.coverage, 2 / 3, 1e-12, 'copertura')

  // La riga B mantiene il proprio delta negativo: nessuna media di percentuali.
  const rowB = outRows.find(row => row.decisionId === 'req_B')
  assert.equal(rowB.deltaTokens, -500)
  const projectionB = buildSmartProjection({ rows: [clone(rowB)], method: 'A' })
  assert.equal(projectionB.summary.deltaTokens, -500)
  assert.equal(projectionB.summary.reductionPct, -25)
  assert.equal(projectionB.summary.coverage, 1)

  // C resta escluso e non cambia la riduzione del campione.
  const rowC = outRows.find(row => row.decisionId === 'req_C')
  assert.equal(rowC.comparable, false)
  assert.equal(rowC.deltaTokens, null)
  assert.equal(rowC.observedOpenAiTokens, 1000)
  assert.equal(rowC.externalTokens, 600)
  assert.deepEqual(exclusions, [{
    decisionId: 'req_C',
    requestGroupId: 'group_C',
    reason: 'no_comparison',
  }])
  const withoutC = buildSmartProjection({
    rows: rows.filter(row => row.decisionId !== 'req_C'),
    method: 'A',
  })
  assert.equal(withoutC.summary.comparableReferenceOpenAiTokens, 12000)
  assert.equal(withoutC.summary.comparableObservedOpenAiTokens, 5500)
  assert.equal(withoutC.summary.deltaTokens, 6500)
  assert.equal(withoutC.summary.reductionPct, summary.reductionPct)
  assert.equal(withoutC.summary.observedOpenAiTokens, 5500)
  assert.equal(withoutC.summary.coverage, 1)

  // Economia del caso A e del campione A+B in EUR.
  const eur = costsByCurrency.EUR
  assert.equal(eur.complete, true)
  approx(eur.observedOpenAi, 0.065, 1e-12, 'costo osservato EUR')
  approx(eur.external, 0.041, 1e-12, 'costo esterno EUR')
  approx(eur.referenceOpenAi, 0.12, 1e-12, 'costo riferimento EUR')
  approx(eur.strategyCost, 0.09, 1e-12, 'costo strategia EUR')
  approx(eur.economicDelta, 0.03, 1e-12, 'delta economico EUR')
  approx(eur.economicDeltaPct, 25, 1e-12, 'delta economico % EUR')
  assert.equal(economics.expected.economicA.economicDelta, 0.05)

  // computeSmartSummary coincide con la proiezione.
  assert.deepEqual(computeSmartSummary(clone(rows)), summary)

  // Metodo esplicito B e default A; metodo sconosciuto rifiutato.
  const methodB = buildSmartProjection({ rows: clone(rows), method: 'B' })
  assert.equal(methodB.method, 'B')
  validateAnalyticsProjection(methodB)
  assert.equal(buildSmartProjection({ rows: clone(rows) }).method, 'A')
  assert.throws(
    () => buildSmartProjection({ rows: clone(rows), method: 'C' }),
    { code: 'INVALID_FIELD' }
  )
  assert.throws(
    () => buildSmartProjection({ rows: clone(rows), method: null }),
    { code: 'INVALID_FIELD' }
  )
})

test('SD-10 · archivio vuoto, righe duplicate, campi vietati e valori assenti', () => {
  const empty = buildSmartProjection({ rows: [], method: 'A' })
  validateAnalyticsProjection(empty)
  assert.deepEqual(empty.summary, {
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
  })
  assert.deepEqual(empty.costsByCurrency, {})
  assert.deepEqual(empty.exclusions, [])

  const row = makeRow()
  assert.throws(
    () => buildSmartProjection({ rows: [clone(row), clone(row)], method: 'A' }),
    { code: 'DUPLICATE_ID' }
  )
  const leaky = { ...clone(row), prompt: 'testo-sintetico-da-non-conservare' }
  assert.throws(
    () => buildSmartProjection({ rows: [leaky], method: 'A' }),
    { code: 'UNKNOWN_FIELD' }
  )
  assert.throws(() => buildSmartProjection({ rows: 'no', method: 'A' }), { code: 'INVALID_FIELD' })
  assert.throws(() => buildSmartProjection({ rows: [row], method: 'A', filters: 3 }), { code: 'INVALID_FIELD' })

  // Riga con progetto e conversazione non attribuiti: restano null, senza ID inventati.
  const unattributed = makeRow({
    decisionId: 'm_unattr_1',
    requestGroupId: 'm_unattr_req',
    projectRef: null,
    conversationRef: null,
  })
  const proj = buildSmartProjection({ rows: [unattributed], method: 'A' })
  validateAnalyticsProjection(proj)
  assert.equal(proj.rows[0].projectRef, null)
  assert.equal(proj.rows[0].conversationRef, null)
  const filteredUnattr = buildSmartProjection({
    rows: [unattributed, row],
    method: 'A',
    filters: { conversationRef: '__unattributed__' },
  })
  assert.deepEqual(filteredUnattr.rows.map(r => r.decisionId), ['m_unattr_1'])
})

// ---------------------------------------------------------------------------
// T28 · costi: prezzo mancante, valute miste, baseline alternativa, zero
// ---------------------------------------------------------------------------

test('SD-10 · T28 costi: prezzo mancante, valute miste, zero e baseline alternativa', () => {
  const costA = economics.costCases.A
  const rowA = makeRow({
    decisionId: 'm_cost_a',
    requestGroupId: 'm_cost_a_req',
    observedOpenAiTokens: 3000,
    referenceOpenAiTokens: 10000,
    externalTokens: 8500,
    costsByCurrency: {
      EUR: {
        observedOpenAi: costA.observedOpenAi,
        external: costA.external,
        referenceOpenAi: costA.referenceOpenAi,
        complete: true,
      },
    },
  })
  const projA = buildSmartProjection({ rows: [rowA], method: 'A' })
  assert.equal(projA.costsByCurrency.EUR.complete, true)
  approx(projA.costsByCurrency.EUR.strategyCost, costA.strategyCost, 1e-12, 'strategia A')
  approx(projA.costsByCurrency.EUR.economicDelta, costA.economicDelta, 1e-12, 'delta A')
  approx(projA.costsByCurrency.EUR.economicDeltaPct, 50, 1e-12, 'delta % A')

  // Prezzo esterno mancante: N/D sul costo, token conservati.
  const missing = economics.costCases.missingExternalPrice
  const rowMissing = makeRow({
    decisionId: 'm_cost_missing',
    requestGroupId: 'm_cost_missing_req',
    observedOpenAiTokens: 3000,
    referenceOpenAiTokens: 10000,
    externalTokens: 8500,
    costsByCurrency: {
      EUR: {
        observedOpenAi: missing.observedOpenAi,
        external: missing.external,
        referenceOpenAi: missing.referenceOpenAi,
        complete: false,
      },
    },
  })
  const projMissing = buildSmartProjection({ rows: [rowMissing], method: 'A' })
  validateAnalyticsProjection(projMissing)
  const eurMissing = projMissing.costsByCurrency.EUR
  assert.equal(eurMissing.observedOpenAi, missing.observedOpenAi)
  assert.equal(eurMissing.external, null)
  assert.equal(eurMissing.referenceOpenAi, missing.referenceOpenAi)
  assert.equal(eurMissing.strategyCost, null)
  assert.equal(eurMissing.economicDelta, null)
  assert.equal(eurMissing.economicDeltaPct, null)
  assert.equal(eurMissing.complete, false)
  assert.deepEqual(missing.tokensPreserved, { observedOpenAi: 3000, external: 8500 })
  assert.equal(projMissing.summary.observedOpenAiTokens, 3000)
  assert.equal(projMissing.summary.externalTokens, 8500)
  assert.equal(projMissing.summary.deltaTokens, 7000)
  assert.equal(projMissing.summary.reductionPct, 70)

  // Valute miste: nessuna conversione implicita, importi separati per valuta.
  const mixed = economics.costCases.mixedCurrency
  const rowMixed = makeRow({
    decisionId: 'm_cost_mixed',
    requestGroupId: 'm_cost_mixed_req',
    observedOpenAiTokens: 3000,
    referenceOpenAiTokens: 10000,
    externalTokens: 8500,
    costsByCurrency: {
      USD: {
        observedOpenAi: null,
        external: null,
        referenceOpenAi: mixed.reference.amount,
        complete: false,
      },
      EUR: {
        observedOpenAi: mixed.observed.amount,
        external: 0.02,
        referenceOpenAi: null,
        complete: false,
      },
    },
  })
  const projMixed = buildSmartProjection({ rows: [rowMixed], method: 'A' })
  validateAnalyticsProjection(projMixed)
  assert.equal(projMixed.costsByCurrency.USD.referenceOpenAi, 0.1)
  assert.equal(projMixed.costsByCurrency.USD.economicDelta, null)
  assert.equal(projMixed.costsByCurrency.USD.complete, false)
  assert.equal(projMixed.costsByCurrency.EUR.observedOpenAi, 0.03)
  assert.equal(projMixed.costsByCurrency.EUR.external, 0.02)
  assert.equal(projMixed.costsByCurrency.EUR.referenceOpenAi, null)
  approx(projMixed.costsByCurrency.EUR.strategyCost, 0.05, 1e-12, 'strategia EUR mista')
  assert.equal(projMixed.costsByCurrency.EUR.economicDelta, null)
  assert.equal(projMixed.costsByCurrency.EUR.economicDeltaPct, null)
  assert.equal(projMixed.costsByCurrency.USD.strategyCost, null)
  assert.equal(projMixed.costsByCurrency.USD.observedOpenAi, null)
  assert.equal(projMixed.costsByCurrency.USD.external, null)
  assert.equal(projMixed.summary.observedOpenAiTokens, 3000)
  assert.equal(projMixed.summary.externalTokens, 8500)
  assert.equal(projMixed.summary.deltaTokens, 7000)

  // Baseline alternativa: cambia il riferimento, NON il totale osservato.
  const baseRows = clone(economics.projection.rows)
  const baseProj = buildSmartProjection({ rows: baseRows, method: 'A' })
  const altRows = clone(baseRows).map(row => {
    if (!row.comparable) return row
    const costs = clone(row.costsByCurrency)
    costs.EUR.referenceOpenAi *= 2
    return {
      ...row,
      referenceOpenAiTokens: row.referenceOpenAiTokens * 2,
      costsByCurrency: costs,
    }
  })
  const altProj = buildSmartProjection({ rows: altRows, method: 'A' })
  validateAnalyticsProjection(altProj)
  assert.equal(altProj.summary.observedOpenAiTokens, baseProj.summary.observedOpenAiTokens)
  assert.equal(altProj.summary.externalTokens, baseProj.summary.externalTokens)
  assert.equal(altProj.summary.comparableObservedOpenAiTokens,
    baseProj.summary.comparableObservedOpenAiTokens)
  assert.equal(altProj.costsByCurrency.EUR.observedOpenAi,
    baseProj.costsByCurrency.EUR.observedOpenAi)
  assert.equal(altProj.costsByCurrency.EUR.external,
    baseProj.costsByCurrency.EUR.external)
  assert.equal(altProj.summary.comparableReferenceOpenAiTokens, 24000)
  assert.equal(altProj.summary.deltaTokens, 18500)
  assert.equal(altProj.summary.coverage, baseProj.summary.coverage)
  approx(altProj.costsByCurrency.EUR.referenceOpenAi, 0.24, 1e-12, 'baseline alternativa')
  approx(altProj.costsByCurrency.EUR.economicDelta, 0.15, 1e-12, 'delta baseline alternativa')
  assert.equal(altProj.costsByCurrency.EUR.complete, true)

  // Denominatore nullo: riduzione N/D; zero reale conservato.
  const zeroRef = makeRow({
    decisionId: 'm_zero_ref',
    requestGroupId: 'm_zero_ref_req',
    observedOpenAiTokens: 400,
    referenceOpenAiTokens: 0,
    externalTokens: 0,
    costsByCurrency: {
      EUR: { observedOpenAi: 0.004, external: 0, referenceOpenAi: 0, complete: true },
    },
  })
  const projZeroRef = buildSmartProjection({ rows: [zeroRef], method: 'A' })
  validateAnalyticsProjection(projZeroRef)
  assert.equal(projZeroRef.summary.comparableReferenceOpenAiTokens, 0)
  assert.equal(projZeroRef.summary.comparableObservedOpenAiTokens, 400)
  assert.equal(projZeroRef.summary.deltaTokens, -400)
  assert.equal(projZeroRef.summary.reductionPct, null)
  assert.equal(projZeroRef.costsByCurrency.EUR.complete, true)
  approx(projZeroRef.costsByCurrency.EUR.economicDelta, -0.004, 1e-12, 'delta zero ref')
  assert.equal(projZeroRef.costsByCurrency.EUR.economicDeltaPct, null)

  const equalRow = makeRow({
    decisionId: 'm_zero_delta',
    requestGroupId: 'm_zero_delta_req',
    observedOpenAiTokens: 1000,
    referenceOpenAiTokens: 1000,
    externalTokens: 300,
  })
  const projZeroDelta = buildSmartProjection({ rows: [equalRow], method: 'A' })
  assert.equal(projZeroDelta.summary.deltaTokens, 0)
  assert.equal(projZeroDelta.summary.reductionPct, 0)

  // costContext completa i campi mancanti senza toccare i valori della riga.
  const bareRow = makeRow({
    decisionId: 'm_ctx_1',
    requestGroupId: 'm_ctx_req_1',
    observedOpenAiTokens: 3000,
    referenceOpenAiTokens: 10000,
    externalTokens: 8500,
    costsByCurrency: {},
  })
  const supplied = {
    EUR: { observedOpenAi: 0.03, external: 0.02, referenceOpenAi: 0.1, complete: true },
  }
  for (const costContext of [
    { byDecision: { m_ctx_1: supplied } },
    { costsByDecision: { m_ctx_1: supplied } },
    { costFor: row => (row.decisionId === 'm_ctx_1' ? supplied : null) },
    row => (row.decisionId === 'm_ctx_1' ? supplied : null),
    new Map([['m_ctx_1', supplied]]),
  ]) {
    const withCtx = buildSmartProjection({ rows: [clone(bareRow)], method: 'A', costContext })
    validateAnalyticsProjection(withCtx)
    assert.equal(withCtx.rows[0].costsByCurrency.EUR.complete, true)
    assert.equal(withCtx.costsByCurrency.EUR.complete, true)
    approx(withCtx.costsByCurrency.EUR.economicDelta, 0.05, 1e-12, 'delta con costContext')
    assert.deepEqual(computeSmartSummary([clone(bareRow)], { costContext }), withCtx.summary)
  }
  // Completamento parziale: i campi presenti nella riga restano autorevoli.
  const partialRow = makeRow({
    decisionId: 'm_ctx_2',
    requestGroupId: 'm_ctx_req_2',
    costsByCurrency: {
      EUR: { observedOpenAi: 0.03, external: null, referenceOpenAi: 0.1, complete: false },
    },
  })
  const partialCtx = buildSmartProjection({
    rows: [partialRow],
    method: 'A',
    costContext: { byDecision: { m_ctx_2: { EUR: { external: 0.02 } } } },
  })
  assert.equal(partialCtx.costsByCurrency.EUR.complete, true)
  approx(partialCtx.costsByCurrency.EUR.strategyCost, 0.05, 1e-12, 'strategia completata')
})

test('R2-G1/F5b · chiavi composite, duplicati reali e valute senza contenitori inventati', () => {
  const rowA = makeRow({
    decisionId: 'm_same', requestGroupId: 'm_shared_request',
    projectRef: 'proj_a', projectKey: 'key_a',
  })
  const rowB = makeRow({
    decisionId: 'm_same', requestGroupId: 'm_shared_request',
    projectRef: 'proj_b', projectKey: 'key_b',
  })
  const composite = buildSmartProjection({ rows: [clone(rowA), clone(rowB)], method: 'A' })
  validateAnalyticsProjection(composite)
  assert.equal(composite.rows.length, 2)
  assert.equal(composite.summary.uniqueRequests, 2)
  assert.throws(
    () => buildSmartProjection({
      rows: [clone(rowA), { ...clone(rowA), projectRef: 'proj_a_other' }],
      method: 'A',
    }),
    { code: 'DUPLICATE_ID' }
  )
  assert.throws(
    () => buildSmartProjection({
      rows: [
        makeRow({ decisionId: 'm_real_dup', projectRef: 'proj_a' }),
        makeRow({ decisionId: 'm_real_dup', projectRef: 'proj_a' }),
      ],
      method: 'A',
    }),
    { code: 'DUPLICATE_ID' }
  )

  const excludedA = makeRow({
    decisionId: 'm_excluded_same', requestGroupId: 'm_excluded_shared',
    projectRef: 'proj_a', projectKey: 'key_a', comparable: false,
    referenceOpenAiTokens: null, deltaTokens: null, excludedReason: 'no_comparison',
  })
  const excludedB = makeRow({
    decisionId: 'm_excluded_same', requestGroupId: 'm_excluded_shared',
    projectRef: 'proj_b', projectKey: 'key_b', comparable: false,
    referenceOpenAiTokens: null, deltaTokens: null, excludedReason: 'no_comparison',
  })
  const excludedProjection = buildSmartProjection({
    rows: [clone(excludedA), clone(excludedB)], method: 'A',
  })
  validateAnalyticsProjection(excludedProjection)
  assert.equal(excludedProjection.summary.uniqueRequests, 2)
  assert.equal(excludedProjection.exclusions.length, 2)
  assert.deepEqual(
    excludedProjection.exclusions.map(item => item.projectKey).sort(),
    ['key_a', 'key_b']
  )

  const supplied = {
    EUR: { observedOpenAi: 0.01, external: 0, referenceOpenAi: null, complete: false },
    USD: { observedOpenAi: 0.02, external: 0, referenceOpenAi: null, complete: false },
  }
  const bareRows = [makeRow({
    decisionId: 'm_ctx_same', projectKey: 'key_a', projectRef: 'proj_a', costsByCurrency: {},
  }), makeRow({
    decisionId: 'm_ctx_same', projectKey: 'key_b', projectRef: 'proj_b', costsByCurrency: {},
  })]
  const byComposite = buildSmartProjection({
    rows: clone(bareRows),
    method: 'A',
    costContext: new Map([
      ['key_a:m_ctx_same', supplied],
      ['key_b:m_ctx_same', {
        USD: { observedOpenAi: 0.04, external: 0, referenceOpenAi: null, complete: false },
      }],
    ]),
  })
  validateAnalyticsProjection(byComposite)
  assert.equal(byComposite.rows.find(row => row.projectKey === 'key_a').costsByCurrency.USD.observedOpenAi, 0.02)
  assert.equal(byComposite.rows.find(row => row.projectKey === 'key_b').costsByCurrency.USD.observedOpenAi, 0.04)
  assert.equal(Object.hasOwn(
    byComposite.rows.find(row => row.projectKey === 'key_b').costsByCurrency, 'EUR'
  ), false)

  const usageRows = [
    { id: 'u_usd', provider: 'openai', model: 'gpt-usd', total_tokens: 100 },
    { id: 'u_eur', provider: 'openai', model: 'gpt-eur', total_tokens: 200 },
  ]
  const costCtx = {
    pricing: { currency: 'USD', versions: [{}] },
    priceUsage(row) {
      return row.model === 'gpt-usd'
        ? { nano: 100000000, currency: 'USD' }
        : { nano: 200000000, currency: 'EUR' }
    },
  }
  const mixed = smartCostsFromUsage({
    allocations: [{ usage_id: 'u_usd' }, { usage_id: 'u_eur' }],
    usageRows,
    observedOpenAiTokens: 300,
    observedExternalTokens: 0,
    costCtx,
  })
  assert.deepEqual(Object.keys(mixed), ['EUR', 'USD'])
  approx(mixed.USD.observedOpenAi, 0.1, 1e-12, 'USD multi-valuta')
  approx(mixed.EUR.observedOpenAi, 0.2, 1e-12, 'EUR multi-valuta')
  assert.equal(mixed.USD.external, 0)
  assert.equal(mixed.EUR.external, 0)

  const eurOnly = smartCostsFromUsage({
    allocations: [{ usage_id: 'u_eur' }],
    usageRows,
    observedOpenAiTokens: 200,
    observedExternalTokens: 0,
    costCtx,
  })
  assert.deepEqual(Object.keys(eurOnly), ['EUR'])
  assert.equal(Object.hasOwn(eurOnly, 'USD'), false)
  approx(eurOnly.EUR.observedOpenAi, 0.2, 1e-12, 'solo EUR')
})

// ---------------------------------------------------------------------------
// T27 · richieste condivise, token dispari/frazionari, falliti, attivi e blocchi
// ---------------------------------------------------------------------------

test('SD-10 · T27 richieste condivise, quote frazionarie, falliti, attivi e blocchi', () => {
  const rows = [
    // Gruppo g1: due decisioni confrontabili nella stessa richiesta.
    makeRow({
      decisionId: 'm_g1_a', requestGroupId: 'm_g1',
      observedOpenAiTokens: 1000, referenceOpenAiTokens: 3000, externalTokens: 500,
    }),
    makeRow({
      decisionId: 'm_g1_b', requestGroupId: 'm_g1',
      observedOpenAiTokens: 333.5, referenceOpenAiTokens: 1000.5, externalTokens: 17,
    }),
    // g2: verificata con copertura parziale ma senza riferimento.
    makeRow({
      decisionId: 'm_g2', requestGroupId: 'm_g2',
      observedOpenAiTokens: 1000, referenceOpenAiTokens: null, externalTokens: 600,
      coverage: 'partial', deltaTokens: null, comparable: false, excludedReason: 'no_comparison',
    }),
    // g3: verificata ma attribuzione OpenAI incompleta.
    makeRow({
      decisionId: 'm_g3', requestGroupId: 'm_g3',
      observedOpenAiTokens: null, referenceOpenAiTokens: 2000, externalTokens: 200,
      coverage: 'none', deltaTokens: null, comparable: false, excludedReason: 'no_comparison',
    }),
    // g4: fallita.
    makeRow({
      decisionId: 'm_g4', requestGroupId: 'm_g4',
      verification: 'failed', observedOpenAiTokens: 800, referenceOpenAiTokens: null,
      externalTokens: 300, coverage: 'partial', deltaTokens: null, comparable: false,
      excludedReason: 'no_comparison',
    }),
    // g5: attiva (delega aperta, nessun esito).
    makeRow({
      decisionId: 'm_g5', requestGroupId: 'm_g5',
      verification: 'not_verified', observedOpenAiTokens: null, referenceOpenAiTokens: null,
      externalTokens: null, coverage: 'partial', deltaTokens: null, comparable: false,
      excludedReason: 'no_comparison',
    }),
    // g6: bloccata, senza tentativo.
    makeRow({
      decisionId: 'm_g6', requestGroupId: 'm_g6',
      action: 'blocked', reasons: ['policy_denied'], route: null, level: null,
      verification: 'not_verified', observedOpenAiTokens: null, referenceOpenAiTokens: null,
      externalTokens: 0, coverage: 'none', deltaTokens: null, comparable: false,
      excludedReason: 'no_comparison',
    }),
    // g7: diretta, senza esecuzione delegata.
    makeRow({
      decisionId: 'm_g7', requestGroupId: 'm_g7',
      action: 'direct', reasons: ['short_request'], route: null, level: null,
      verification: 'not_verified', observedOpenAiTokens: 500, referenceOpenAiTokens: null,
      externalTokens: 0, coverage: 'complete', deltaTokens: null, comparable: false,
      excludedReason: 'no_comparison',
    }),
    // g8: richiesta mista con una decisione confrontabile e un tentativo fallito.
    makeRow({
      decisionId: 'm_g8_ok', requestGroupId: 'm_g8',
      observedOpenAiTokens: 2000, referenceOpenAiTokens: 6000, externalTokens: 1000,
    }),
    makeRow({
      decisionId: 'm_g8_fail', requestGroupId: 'm_g8',
      verification: 'failed', observedOpenAiTokens: 700, referenceOpenAiTokens: null,
      externalTokens: 250, coverage: 'partial', deltaTokens: null, comparable: false,
      excludedReason: 'no_comparison',
    }),
  ]
  rows.forEach(validateAnalyticsRow)

  const projection = buildSmartProjection({ rows, method: 'A' })
  validateAnalyticsProjection(projection)
  const { summary, exclusions } = projection

  assert.equal(summary.decisions, 10)
  assert.equal(summary.uniqueRequests, 8)
  // Unità: delegate/split = 8; direct e blocked non generano unità artificiali.
  assert.equal(summary.units, 8)
  assert.equal(summary.comparableRequests, 2)
  assert.equal(summary.eligibleConcludedRequests, 4)
  assert.equal(summary.blockedRequests, 1)
  assert.deepEqual(summary.excluded, {
    nonEquivalent: 2,
    incompleteAttribution: 1,
    noReference: 1,
    active: 1,
  })
  // Partizione esaustiva delle richieste.
  assert.equal(
    summary.uniqueRequests,
    summary.eligibleConcludedRequests + summary.excluded.nonEquivalent
      + summary.excluded.active + summary.blockedRequests
  )
  assert.equal(
    summary.eligibleConcludedRequests,
    summary.comparableRequests + summary.excluded.incompleteAttribution
      + summary.excluded.noReference
  )

  assert.equal(summary.observedOpenAiTokens, 6333.5)
  assert.equal(summary.externalTokens, 2867)
  assert.equal(summary.comparableReferenceOpenAiTokens, 10000.5)
  assert.equal(summary.comparableObservedOpenAiTokens, 3333.5)
  assert.equal(summary.deltaTokens, 6667)
  approx(summary.reductionPct, 100 * 6667 / 10000.5, 1e-12, 'riduzione condivisa')
  assert.equal(summary.coverage, 0.5)

  // Cause di esclusione per decisione: una voce per ogni riga non confrontabile.
  assert.equal(exclusions.length, 7)
  assert.equal(new Set(exclusions.map(item => item.decisionId)).size, 7)
  const reasonById = new Map(exclusions.map(item => [item.decisionId, item.reason]))
  assert.equal(reasonById.get('m_g2'), 'no_comparison')
  assert.equal(reasonById.get('m_g3'), 'no_comparison')
  assert.equal(reasonById.get('m_g4'), 'verification_failed')
  assert.equal(reasonById.get('m_g5'), 'no_comparison')
  assert.equal(reasonById.get('m_g6'), 'no_comparison')
  assert.equal(reasonById.get('m_g7'), 'no_comparison')
  assert.equal(reasonById.get('m_g8_fail'), 'verification_failed')
  assert.equal(reasonById.has('m_g1_a'), false)
  assert.equal(reasonById.has('m_g8_ok'), false)

  // Nessuna doppia attribuzione per la supervisione condivisa: 1200 + 0 = 1200.
  const sharedSupervision = buildSmartProjection({
    rows: [
      makeRow({
        decisionId: 'm_share_a', requestGroupId: 'm_share',
        observedOpenAiTokens: 1200, referenceOpenAiTokens: null, externalTokens: 100,
        comparable: false, deltaTokens: null, excludedReason: 'no_comparison',
      }),
      makeRow({
        decisionId: 'm_share_b', requestGroupId: 'm_share',
        observedOpenAiTokens: 0, referenceOpenAiTokens: null, externalTokens: 200,
        comparable: false, deltaTokens: null, excludedReason: 'no_comparison',
      }),
    ],
    method: 'A',
  })
  validateAnalyticsProjection(sharedSupervision)
  assert.equal(sharedSupervision.summary.observedOpenAiTokens, 1200)
  assert.equal(sharedSupervision.summary.externalTokens, 300)
  assert.equal(sharedSupervision.summary.uniqueRequests, 1)
  assert.equal(sharedSupervision.summary.decisions, 2)
  assert.equal(sharedSupervision.summary.units, 2)
  assert.equal(sharedSupervision.summary.eligibleConcludedRequests, 1)
  assert.equal(sharedSupervision.summary.excluded.noReference, 1)
})

// ---------------------------------------------------------------------------
// Filtri sulle righe
// ---------------------------------------------------------------------------

test('SD-10 · filtri esprimibili su AnalyticsRow e filtri persistenti ignorati', () => {
  const rows = clone(economics.projection.rows)
  rows[0].setupVersion = 'daily-v1'
  rows[0].category = 'analysis'
  rows[1].setupVersion = 'daily-v2'
  rows[1].category = 'coding'
  rows[2].setupVersion = 'daily-v2'
  rows[2].category = 'analysis'
  rows[2].projectRef = 'proj_other'
  rows[2].conversationRef = null
  rows[2].route = { provider: 'openai', model: 'gpt-6.3-astra', effort: 'medium' }

  const bySetup = buildSmartProjection({ rows, method: 'A', filters: { setup: 'daily-v2' } })
  validateAnalyticsProjection(bySetup)
  assert.deepEqual(bySetup.rows.map(row => row.decisionId), ['req_B', 'req_C'])

  const byCategory = buildSmartProjection({ rows, method: 'A', filters: { category: 'analysis' } })
  assert.deepEqual(byCategory.rows.map(row => row.decisionId), ['req_A', 'req_C'])

  const byProject = buildSmartProjection({ rows, method: 'A', filters: { project: 'proj_other' } })
  assert.deepEqual(byProject.rows.map(row => row.decisionId), ['req_C'])

  const unattributed = buildSmartProjection({
    rows,
    method: 'A',
    filters: { conversationRef: '__unattributed__' },
  })
  assert.deepEqual(unattributed.rows.map(row => row.decisionId), ['req_C'])

  const byRoute = buildSmartProjection({
    rows,
    method: 'A',
    filters: { provider: 'openai', model: 'gpt-6.3-astra', effort: 'medium' },
  })
  assert.deepEqual(byRoute.rows.map(row => row.decisionId), ['req_C'])

  const onlyComparable = buildSmartProjection({
    rows,
    method: 'A',
    filters: { comparable: true },
  })
  assert.deepEqual(onlyComparable.rows.map(row => row.decisionId), ['req_A', 'req_B'])
  assert.equal(onlyComparable.summary.coverage, 1)

  // I filtri di periodo/id persistente sono applicati dal lettore e qui non
  // devono svuotare il risultato.
  const passthrough = buildSmartProjection({
    rows,
    method: 'A',
    filters: {
      projectId: 'proj:demo',
      from: '2026-12-01T00:00:00.000Z',
      to: '2026-12-31T00:00:00.000Z',
      days: 30,
      scope: 'project',
    },
  })
  assert.equal(passthrough.rows.length, 3)
})

// ---------------------------------------------------------------------------
// Integrazione con schema e lettore reali (SD-06 + SD-10)
// ---------------------------------------------------------------------------

function sandbox(t) {
  const root = fs.mkdtempSync(join(os.tmpdir(), 'cxo-smart-metrics-'))
  const home = join(root, 'codex-home')
  const env = { root, home, paths: resolveAnalyticsPaths(home), dbs: [] }
  t.after(() => {
    for (const db of env.dbs) {
      try { db.close() } catch {}
    }
    try {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 })
    } catch {}
  })
  return env
}

async function openDb(env) {
  const db = await openAnalyticsDb(env.paths.analyticsDir)
  env.dbs.push(db)
  return db
}

function limits(overrides = {}) {
  return {
    maxWorkersPerRequest: 4,
    maxDispatchWaves: 1,
    parallel: 4,
    hostParallel: 4,
    ...overrides,
  }
}

function reservationsFromEvents(events) {
  return events.filter(event => event.type === 'worker_linked').map(event => ({
    schemaVersion: 1,
    reservationId: event.reservationId,
    decisionId: event.decisionId,
    requestGroupId: event.requestGroupId,
    unitId: event.unitId,
    runRef: event.runRef,
    wave: 1,
    route: clone(event.route),
    reportTokenLimit: event.reportTokenLimit,
  }))
}

function storeStream(home, projectKey, events) {
  const requestGroupId = events[0].requestGroupId
  const options = { codexHome: home, projectKey, requestGroupId }
  appendSmartEvent({ ...options, event: clone(events[0]) })
  for (const reservation of reservationsFromEvents(events)) {
    reserveWorker({ codexHome: home, projectKey, reservation, limits: limits() })
  }
  for (const event of events.slice(1)) {
    appendSmartEvent({ ...options, event: clone(event) })
  }
}

function writeStreamFile(home, projectKey, requestGroupId, streams) {
  const file = resolveSmartPaths(home, { projectKey, requestGroupId }).requestEventFile
  fs.mkdirSync(join(file, '..'), { recursive: true })
  const body = streams.flat().map(event => JSON.stringify(event)).join('\n')
  fs.writeFileSync(file, `${body}\n`, 'utf8')
}

function delegateStream({
  decisionId,
  requestGroupId,
  runRef,
  at,
  externalTokens = 8500,
  category = 'analysis',
  setupVersion = 'daily-v1',
  supervisorRef = 'sup_1',
  finished = true,
}) {
  const base = Date.parse(delegateEvents[0].at)
  const events = delegateEvents.slice(0, finished ? 4 : 2).map(source => {
    const event = clone(source)
    event.decisionId = decisionId
    event.requestGroupId = requestGroupId
    event.supervisorRef = supervisorRef
    event.configVersion = setupVersion
    event.eventId = `${decisionId}-E${event.revision}`
    event.at = new Date(Date.parse(at) + (Date.parse(source.at) - base)).toISOString()
    return event
  })
  events[0].category = category
  events[1].unitId = `unit_${decisionId}`
  events[1].reservationId = `res_${decisionId}`
  events[1].runRef = runRef
  if (finished) {
    events[2].reservationId = `res_${decisionId}`
    events[2].runRef = runRef
    events[2].observedExternalTokens = externalTokens
    events[3].runRef = runRef
    events[3].observedExternalTokens = externalTokens
    events[3].replacesEventId = `${decisionId}-E3`
  }
  return events
}

function terminalStream({
  action,
  decisionId,
  requestGroupId,
  at,
  category = 'analysis',
  setupVersion = 'daily-v1',
  supervisorRef = 'sup_1',
}) {
  const source = (action === 'blocked' ? blockedEvents : directEvents)[0]
  const event = clone(source)
  event.decisionId = decisionId
  event.requestGroupId = requestGroupId
  event.supervisorRef = supervisorRef
  event.configVersion = setupVersion
  event.eventId = `${decisionId}-E1`
  event.at = at
  event.category = category
  return [validateSmartEvent(event)]
}

function insertProjectFixture(db) {
  const at = '2026-12-20T08:00:00Z'
  db.prepare(`
    INSERT INTO projects (id, pseudonym, root_hash, display_name, kind, included, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'folder', 1, ?, ?)
  `).run('proj:alpha', 'proj_alpha', 'a'.repeat(64), 'Sintetico', at, at)
  db.prepare(`
    INSERT INTO threads (id, pseudonym, project_id, source, started_at, updated_at, is_orchestrated)
    VALUES (?, ?, ?, 'orchestrator', ?, ?, 1)
  `).run('thread:alpha', 'chat_alpha', 'proj:alpha', at, at)
  return { projectId: 'proj:alpha', pseudonym: 'proj_alpha', threadId: 'thread:alpha', chat: 'chat_alpha' }
}

function insertRun(db, projectId, runId, { threadId = null, workerThreadId = null } = {}) {
  db.prepare(`
    INSERT INTO runs (run_id, project_id, thread_id, profile, role, category, status)
    VALUES (?, ?, ?, 'Adaptive', 'explore', 'analysis', 'verified')
  `).run(runId, projectId, threadId)
  db.prepare(`
    INSERT INTO attempts (run_id, attempt, stage, worker_thread_id)
    VALUES (?, 1, 'initial', ?)
  `).run(runId, workerThreadId)
}

function insertUsage(db, {
  id, runId, provider, model, tokens, projectId,
  at = '2026-12-20T10:00:00Z', attempt = 1,
}) {
  db.prepare(`
    INSERT INTO usage (
      id, source, granularity, project_id, run_id, attempt, at,
      provider, model, total_tokens, attribution_status
    ) VALUES (?, 'codex-native', 'request', ?, ?, ?, ?, ?, ?, ?, 'run')
  `).run(id, projectId, runId, attempt, at, provider, model, tokens)
}

function setBaseline(db, decisionId, referenceTokens, costsByCurrency) {
  db.prepare(`
    UPDATE smart_decisions
    SET reference_openai_tokens = ?, costs_by_currency_json = ?
    WHERE decision_id = ?
  `).run(referenceTokens, JSON.stringify(costsByCurrency), decisionId)
}

test('SD-10 · integrazione con readSmartAnalyticsRows, schema reale, filtri e costi', async t => {
  const env = sandbox(t)
  saveSettings({ sources: { smart: true } }, env.home)

  storeStream(env.home, 'proj_alpha', delegateStream({
    decisionId: 'dec_metric_a', requestGroupId: 'req_metric_a', runRef: 'run_metric_a',
    at: '2026-12-20T10:00:00Z', externalTokens: 8600,
    category: 'analysis', setupVersion: 'daily-v1',
  }))
  storeStream(env.home, 'proj_alpha', delegateStream({
    decisionId: 'dec_metric_b', requestGroupId: 'req_metric_b', runRef: 'run_metric_b',
    at: '2026-12-20T11:00:00Z', externalTokens: 1500,
    category: 'analysis', setupVersion: 'daily-v2',
  }))
  storeStream(env.home, 'proj_alpha', delegateStream({
    decisionId: 'dec_metric_c', requestGroupId: 'req_metric_c', runRef: 'run_missing',
    at: '2026-12-20T12:00:00Z', externalTokens: 600,
    category: 'unit-test', setupVersion: 'daily-v1',
  }))
  storeStream(env.home, 'proj_alpha', delegateStream({
    decisionId: 'dec_metric_active', requestGroupId: 'req_metric_active', runRef: 'run_no_usage',
    at: '2026-12-20T13:00:00Z', finished: false,
    category: 'bugfix', setupVersion: 'daily-v1',
  }))
  storeStream(env.home, 'proj_alpha', terminalStream({
    action: 'direct', decisionId: 'dec_metric_direct', requestGroupId: 'req_metric_direct',
    at: '2026-12-20T14:00:00Z', category: 'analysis', setupVersion: 'daily-v1',
  }))
  storeStream(env.home, 'proj_alpha', terminalStream({
    action: 'blocked', decisionId: 'dec_metric_blocked', requestGroupId: 'req_metric_blocked',
    at: '2026-12-20T15:00:00Z', category: 'security', setupVersion: 'daily-v1',
  }))

  const db = await openDb(env)
  const fixture = insertProjectFixture(db)
  insertRun(db, fixture.projectId, 'run_metric_a', { threadId: fixture.threadId, workerThreadId: 'worker_metric_a' })
  insertRun(db, fixture.projectId, 'run_metric_b', { threadId: fixture.threadId, workerThreadId: 'worker_metric_b' })
  insertUsage(db, {
    id: 'u_openai_metric_a', runId: 'run_metric_a', provider: 'openai',
    model: 'gpt-6.3-astra', tokens: 3000, projectId: fixture.projectId,
  })
  insertUsage(db, {
    id: 'u_openai_metric_b', runId: 'run_metric_b', provider: 'openai',
    model: 'gpt-6.3-astra', tokens: 2500, projectId: fixture.projectId,
  })

  const imported = importSmart({ db, codexHome: env.home, settings: loadSettings(env.home) })
  assert.equal(imported.anomalies, 0)
  assert.equal(imported.imported, 16)
  const reconciled = reconcileSmartCorrelations({ db })
  assert.equal(reconciled.linked, 2)

  // Baseline esplicita e costi canonici scritti nelle colonne dello schema reale.
  setBaseline(db, 'dec_metric_a', 10000, {
    EUR: { observedOpenAi: 0.03, external: 0.02, referenceOpenAi: 0.1, complete: true },
  })
  setBaseline(db, 'dec_metric_b', 2000, {
    EUR: { observedOpenAi: 0.025, external: 0.015, referenceOpenAi: 0.02, complete: true },
  })
  setBaseline(db, 'dec_metric_c', null, {
    EUR: { observedOpenAi: null, external: 0.006, referenceOpenAi: null, complete: false },
  })

  const allRows = readSmartAnalyticsRows(db)
  assert.equal(allRows.length, 6)
  const allProjection = buildSmartProjection({ rows: allRows, method: 'A' })
  validateAnalyticsProjection(allProjection)

  const { summary } = allProjection
  assert.equal(summary.decisions, 6)
  assert.equal(summary.uniqueRequests, 6)
  assert.equal(summary.units, 4)
  assert.equal(summary.comparableRequests, 2)
  assert.equal(summary.eligibleConcludedRequests, 3)
  assert.equal(summary.blockedRequests, 1)
  assert.deepEqual(summary.excluded, {
    nonEquivalent: 1,
    incompleteAttribution: 1,
    noReference: 0,
    active: 1,
  })
  assert.equal(summary.observedOpenAiTokens, 5500)
  assert.equal(summary.externalTokens, 10700)
  assert.equal(summary.comparableReferenceOpenAiTokens, 12000)
  assert.equal(summary.comparableObservedOpenAiTokens, 5500)
  assert.equal(summary.deltaTokens, 6500)
  approx(summary.reductionPct, 54.166666666666664, 1e-12, 'riduzione schema reale')
  approx(summary.coverage, 2 / 3, 1e-12, 'copertura schema reale')

  // Il prezzo OpenAI mancante di C lascia N/D il totale osservato in EUR,
  // conservando esterni, riferimento e strategia del campione.
  const eurAll = allProjection.costsByCurrency.EUR
  assert.equal(eurAll.observedOpenAi, null)
  approx(eurAll.external, 0.041, 1e-12, 'esterni EUR schema reale')
  approx(eurAll.referenceOpenAi, 0.12, 1e-12, 'riferimento EUR schema reale')
  approx(eurAll.strategyCost, 0.09, 1e-12, 'strategia EUR schema reale')
  assert.equal(eurAll.economicDelta, null)
  assert.equal(eurAll.economicDeltaPct, null)
  assert.equal(eurAll.complete, false)

  // Attribuzione: A e B correlate; le altre righe non inventano conversazioni.
  const rowsById = new Map(allRows.map(row => [row.decisionId, row]))
  const decisionsById = new Map(readSmartDecisions(db).map(row => [row.decisionId, row]))
  assert.equal(rowsById.get('dec_metric_a').projectRef, 'proj_alpha')
  assert.equal(rowsById.get('dec_metric_a').conversationRef, 'chat_alpha')
  assert.equal(decisionsById.get('dec_metric_c').correlationStatus, 'unresolved')
  assert.equal(rowsById.get('dec_metric_c').conversationRef, null)
  assert.equal(rowsById.get('dec_metric_active').comparable, false)
  assert.equal(rowsById.get('dec_metric_blocked').action, 'blocked')
  assert.equal(rowsById.get('dec_metric_direct').action, 'direct')
  const outById = new Map(allProjection.rows.map(row => [row.decisionId, row]))
  assert.equal(outById.get('dec_metric_c').conversationRef, null)
  assert.equal(outById.get('dec_metric_active').conversationRef, null)
  const reasonsById = new Map(allProjection.exclusions.map(item => [item.decisionId, item.reason]))
  assert.equal(reasonsById.get('dec_metric_c'), 'no_comparison')
  assert.equal(reasonsById.get('dec_metric_active'), 'no_comparison')
  assert.equal(reasonsById.get('dec_metric_direct'), 'no_comparison')
  assert.equal(reasonsById.get('dec_metric_blocked'), 'no_comparison')
  assert.equal(reasonsById.has('dec_metric_a'), false)
  assert.equal(reasonsById.has('dec_metric_b'), false)

  // Filtri del lettore: setup, categoria e intervallo temporale.
  const bySetup = readSmartAnalyticsRows(db, { setupVersion: 'daily-v2' })
  assert.deepEqual(bySetup.map(row => row.decisionId), ['dec_metric_b'])
  const setupProj = buildSmartProjection({ rows: bySetup, method: 'A' })
  validateAnalyticsProjection(setupProj)
  assert.equal(setupProj.summary.comparableRequests, 1)
  assert.equal(setupProj.summary.coverage, 1)
  assert.equal(setupProj.summary.observedOpenAiTokens, 2500)
  assert.equal(setupProj.summary.externalTokens, 1500)
  assert.equal(setupProj.summary.deltaTokens, -500)
  assert.equal(setupProj.summary.reductionPct, -25)
  assert.equal(setupProj.costsByCurrency.EUR.complete, true)
  approx(setupProj.costsByCurrency.EUR.economicDelta, -0.02, 1e-12, 'delta B schema reale')
  approx(setupProj.costsByCurrency.EUR.economicDeltaPct, -100, 1e-12, 'delta % B schema reale')

  const byCategory = readSmartAnalyticsRows(db, { category: 'unit-test' })
  assert.deepEqual(byCategory.map(row => row.decisionId), ['dec_metric_c'])
  const categoryProj = buildSmartProjection({ rows: byCategory, method: 'A' })
  validateAnalyticsProjection(categoryProj)
  assert.equal(categoryProj.summary.comparableRequests, 0)
  assert.equal(categoryProj.summary.eligibleConcludedRequests, 1)
  assert.equal(categoryProj.summary.excluded.incompleteAttribution, 1)
  assert.equal(categoryProj.summary.coverage, 0)
  assert.equal(categoryProj.summary.reductionPct, null)
  assert.equal(categoryProj.costsByCurrency.EUR.observedOpenAi, null)
  assert.equal(categoryProj.costsByCurrency.EUR.external, 0.006)
  assert.equal(categoryProj.costsByCurrency.EUR.complete, false)

  const byWindow = readSmartAnalyticsRows(db, {
    fromIso: '2026-12-20T11:30:00Z',
    toIso: '2026-12-20T14:30:00Z',
  })
  assert.deepEqual(
    byWindow.map(row => row.decisionId),
    ['dec_metric_c', 'dec_metric_active', 'dec_metric_direct']
  )
  const byProject = readSmartAnalyticsRows(db, { projectRef: 'proj_alpha' })
  assert.equal(byProject.length, 6)
  const byAction = readSmartAnalyticsRows(db, { action: 'delegate' })
  assert.equal(byAction.length, 4)

  // Filtri in memoria della proiezione coerenti con il lettore.
  const inMemory = buildSmartProjection({
    rows: allRows,
    method: 'A',
    filters: { setup: 'daily-v2' },
  })
  assert.deepEqual(inMemory.rows.map(row => row.decisionId), ['dec_metric_b'])
  const delegateOnly = buildSmartProjection({
    rows: allRows,
    method: 'A',
    filters: { provider: 'deepseek', action: 'delegate' },
  })
  assert.deepEqual(
    delegateOnly.rows.map(row => row.decisionId).sort(),
    ['dec_metric_a', 'dec_metric_active', 'dec_metric_b', 'dec_metric_c']
  )

  // Nessun dato personale, percorso o testo libero nella proiezione.
  const serialized = JSON.stringify(allProjection)
  assert.equal(serialized.includes(env.root), false)
  assert.equal(serialized.includes('codex-home'), false)
  assert.equal(serialized.includes('prompt'), false)
  assert.equal(serialized.includes('testo-sintetico'), false)
})

test('SD-10 · supervisione condivisa su schema reale: una sola allocazione, nessun doppio conteggio', async t => {
  const env = sandbox(t)
  saveSettings({ sources: { smart: true } }, env.home)

  // Due decisioni della stessa richiesta condividono il run di supervisione:
  // il registro eventi viene scritto direttamente come nella prova SD-06.
  writeStreamFile(env.home, 'proj_alpha', 'req_shared', [
    delegateStream({
      decisionId: 'dec_shared_a', requestGroupId: 'req_shared',
      runRef: 'run_shared', at: '2026-12-20T09:00:00Z', externalTokens: 100,
    }),
    delegateStream({
      decisionId: 'dec_shared_b', requestGroupId: 'req_shared',
      runRef: 'run_shared', at: '2026-12-20T09:05:00Z', externalTokens: 200,
    }),
  ])

  const db = await openDb(env)
  const fixture = insertProjectFixture(db)
  insertRun(db, fixture.projectId, 'run_shared', { threadId: fixture.threadId })
  insertUsage(db, {
    id: 'u_openai_shared', runId: 'run_shared', provider: 'openai',
    model: 'gpt-6.3-astra', tokens: 1200, projectId: fixture.projectId,
  })

  const imported = importSmart({ db, codexHome: env.home, settings: loadSettings(env.home) })
  assert.equal(imported.anomalies, 0)
  reconcileSmartCorrelations({ db })

  const decisions = new Map(readSmartDecisions(db).map(row => [row.decisionId, row]))
  assert.equal(decisions.get('dec_shared_a').observedOpenAiTokens, 1200)
  assert.equal(decisions.get('dec_shared_b').observedOpenAiTokens, 0)
  assert.equal(
    decisions.get('dec_shared_a').observedOpenAiTokens
      + decisions.get('dec_shared_b').observedOpenAiTokens,
    1200
  )

  const rows = readSmartAnalyticsRows(db)
  const projection = buildSmartProjection({ rows, method: 'A' })
  validateAnalyticsProjection(projection)
  assert.equal(projection.summary.uniqueRequests, 1)
  assert.equal(projection.summary.decisions, 2)
  assert.equal(projection.summary.units, 2)
  assert.equal(projection.summary.observedOpenAiTokens, 1200)
  assert.equal(projection.summary.externalTokens, 300)
  assert.equal(projection.summary.eligibleConcludedRequests, 1)
  assert.equal(projection.summary.comparableRequests, 0)
  assert.equal(projection.summary.excluded.noReference, 1)
  assert.equal(projection.summary.coverage, 0)
  assert.equal(projection.summary.reductionPct, null)
})

// ---------------------------------------------------------------------------
// Esportazione CSV coerente con SMART_EXPORT_COLUMNS
// ---------------------------------------------------------------------------

test('SD-10 · CSV Smart: colonne canoniche, valori assenti distinti da zero, formule protette', () => {
  const projection = buildSmartProjection({
    rows: clone(economics.projection.rows),
    method: 'A',
  })
  const exportRows = buildSmartExportRows(projection)
  assert.equal(exportRows.length, projection.rows.length)
  assert.deepEqual(Object.keys(exportRows[0]), [...SMART_EXPORT_COLUMNS])
  assert.equal(exportRows[0].provider, 'deepseek')
  assert.equal(exportRows[0].model, 'deepseek-v4.1-flash')
  assert.equal(exportRows[0].effort, 'high')
  assert.equal(exportRows[0].reasons, JSON.stringify(projection.rows[0].reasons))
  assert.equal(exportRows[0].costsByCurrency, JSON.stringify(projection.rows[0].costsByCurrency))
  assert.equal(exportRows[1].deltaTokens, -500)
  assert.equal(exportRows[2].referenceOpenAiTokens, null)
  assert.equal(exportRows[2].deltaTokens, null)

  const csv = exportSmartCsv(projection)
  const lines = csv.trimEnd().split('\r\n')
  assert.equal(lines[0], SMART_EXPORT_COLUMNS.join(','))
  assert.equal(lines.length, 1 + projection.rows.length)
  assert.ok(lines.some(line => line.includes(',-500,')))
  assert.ok(lines.every(line => !line.includes("'-500")))
  // Una riga per decisione: identificativi opachi e nessun campo libero.
  assert.ok(lines[1].startsWith('req_A,group_A,proj_demo,chat_demo,delegate,'))

  // Protezione delle formule per celle testuali.
  const hostile = clone(projection)
  hostile.rows[0].projectRef = '=SUM(A1:A2)'
  const hostileCsv = exportSmartCsv(hostile)
  assert.ok(hostileCsv.includes("'=SUM(A1:A2)"))
})

// ---------------------------------------------------------------------------
// Verifiche generative a seed fisso
// ---------------------------------------------------------------------------

function mulberry32(seed) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function pick(rand, list) {
  return list[Math.floor(rand() * list.length)]
}

function roundAmount(value) {
  return Math.round(value * 1e8) / 1e8
}

function generateRows(seed, count = 64, groupCount = 24) {
  const rand = mulberry32(seed)
  const rows = []
  const categories = ['analysis', 'coding', 'unit-test', 'feature', 'bugfix']
  const roles = ['explore', 'develop', 'test', 'review', 'docs']
  const currencies = ['EUR', 'USD']

  for (let i = 0; i < count; i++) {
    const groupIndex = Math.floor(rand() * groupCount)
    const requestGroupId = `gen_g_${String(groupIndex).padStart(2, '0')}`
    const decisionId = `gen_d_${String(i).padStart(3, '0')}`
    const actionRoll = rand()
    let action = 'delegate'
    if (actionRoll < 0.10) action = 'split'
    else if (actionRoll < 0.17) action = 'direct'
    else if (actionRoll < 0.24) action = 'blocked'

    const route = action === 'delegate' || action === 'split'
      ? { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: pick(rand, ['high', 'max']) }
      : null
    const level = route ? 1 + Math.floor(rand() * 4) : null
    const reasonsByAction = {
      delegate: ['isolated_context'],
      split: ['separable_heavy_collection'],
      direct: ['short_request'],
      blocked: ['policy_denied'],
    }
    const row = {
      decisionId,
      requestGroupId,
      projectRef: rand() < 0.2 ? null : pick(rand, ['gen_proj_a', 'gen_proj_b']),
      conversationRef: rand() < 0.3 ? null : pick(rand, ['gen_chat_a', 'gen_chat_b']),
      action,
      reasons: reasonsByAction[action],
      category: pick(rand, categories),
      role: pick(rand, roles),
      complexity: Math.floor(rand() * 4),
      risk: Math.floor(rand() * 3),
      uncertainty: Math.floor(rand() * 3),
      level,
      route,
      setupVersion: pick(rand, ['daily-v1', 'daily-v2']),
      verification: 'not_verified',
      coverage: 'none',
      observedOpenAiTokens: null,
      referenceOpenAiTokens: null,
      externalTokens: null,
      deltaTokens: null,
      comparable: false,
      excludedReason: 'no_comparison',
      costsByCurrency: {},
    }

    const oddTokens = () => Math.floor(rand() * 9000) + (rand() < 0.3 ? 0.5 : 0)
    if (action === 'blocked') {
      row.externalTokens = 0
      row.coverage = 'none'
    } else if (action === 'direct') {
      row.externalTokens = 0
      row.coverage = 'complete'
      row.observedOpenAiTokens = rand() < 0.5 ? null : oddTokens()
    } else {
      const kindRoll = rand()
      if (kindRoll < 0.45) {
        // Confrontabile: verificato, riferimento esplicito, osservato noto.
        row.verification = 'verified'
        row.coverage = 'complete'
        row.observedOpenAiTokens = oddTokens()
        row.referenceOpenAiTokens = rand() < 0.06 ? 0 : oddTokens()
        row.externalTokens = rand() < 0.2 ? rand() * 12000 : Math.floor(rand() * 9000)
        row.comparable = true
        row.excludedReason = null
        row.deltaTokens = row.referenceOpenAiTokens - row.observedOpenAiTokens
      } else if (kindRoll < 0.58) {
        // Verificato senza riferimento.
        row.verification = 'verified'
        row.coverage = pick(rand, ['complete', 'partial'])
        row.observedOpenAiTokens = oddTokens()
        row.externalTokens = Math.floor(rand() * 4000)
      } else if (kindRoll < 0.68) {
        // Verificato con attribuzione incompleta.
        row.verification = 'verified'
        row.coverage = rand() < 0.5 ? 'none' : 'partial'
        row.observedOpenAiTokens = rand() < 0.5 ? null : oddTokens()
        if (row.coverage !== 'none' && row.observedOpenAiTokens === null) row.coverage = 'none'
        row.externalTokens = Math.floor(rand() * 3000)
      } else if (kindRoll < 0.78) {
        // Fallito.
        row.verification = 'failed'
        row.coverage = pick(rand, ['complete', 'partial', 'none'])
        row.observedOpenAiTokens = rand() < 0.3 ? null : oddTokens()
        row.externalTokens = Math.floor(rand() * 2000)
      } else if (kindRoll < 0.88) {
        // Attivo.
        row.verification = 'not_verified'
        row.coverage = pick(rand, ['none', 'partial'])
        row.observedOpenAiTokens = null
        row.externalTokens = null
      } else {
        // Concluso ma non verificato (esito non equivalente).
        row.verification = 'not_verified'
        row.coverage = pick(rand, ['complete', 'partial'])
        row.observedOpenAiTokens = rand() < 0.5 ? null : oddTokens()
        row.externalTokens = Math.floor(rand() * 2000)
      }
    }

    // Costi per valuta: alcune righe senza costi, altre con prezzi mancanti,
    // altre con riferimento in valuta diversa da quella osservata.
    const costRoll = rand()
    if (costRoll < 0.55) {
      const currency = pick(rand, currencies)
      const observedCost = row.observedOpenAiTokens === null
        ? null
        : roundAmount(row.observedOpenAiTokens * 0.00001)
      let externalCost = row.externalTokens === null
        ? null
        : roundAmount(row.externalTokens * 0.00001)
      if (row.externalTokens !== null && row.externalTokens > 0 && rand() < 0.08) externalCost = null
      const referenceCost = row.comparable && row.referenceOpenAiTokens !== null
        ? roundAmount(row.referenceOpenAiTokens * 0.00001)
        : null
      row.costsByCurrency[currency] = {
        observedOpenAi: observedCost,
        external: externalCost,
        referenceOpenAi: referenceCost,
        complete: observedCost !== null && externalCost !== null && referenceCost !== null,
      }
    } else if (costRoll < 0.62 && (action === 'delegate' || action === 'split')) {
      // Riferimento in una valuta diversa dall'osservato: nessuna conversione.
      row.costsByCurrency.USD = {
        observedOpenAi: null,
        external: null,
        referenceOpenAi: row.comparable ? roundAmount(row.referenceOpenAiTokens * 0.00001) : null,
        complete: false,
      }
      row.costsByCurrency.EUR = {
        observedOpenAi: row.observedOpenAiTokens === null
          ? null
          : roundAmount(row.observedOpenAiTokens * 0.00001),
        external: row.externalTokens === null
          ? null
          : roundAmount(row.externalTokens * 0.00001),
        referenceOpenAi: null,
        complete: false,
      }
    }
    rows.push(row)
  }
  return rows
}

function componentForOracle(row, code, field, tokenField) {
  const entry = row.costsByCurrency[code]
  if (entry !== undefined) return entry[field]
  const tokens = row[tokenField]
  return tokens === null || tokens === 0 ? 0 : null
}

function oracleCosts(rows) {
  const codes = new Set()
  for (const row of rows) for (const code of Object.keys(row.costsByCurrency)) codes.add(code)
  const comparable = rows.filter(row => row.comparable)
  const out = {}
  for (const code of [...codes].sort()) {
    const observedValues = rows.map(row =>
      componentForOracle(row, code, 'observedOpenAi', 'observedOpenAiTokens'))
    const externalValues = rows.map(row =>
      componentForOracle(row, code, 'external', 'externalTokens'))
    const referenceValues = comparable.map(row =>
      componentForOracle(row, code, 'referenceOpenAi', 'referenceOpenAiTokens'))
    const strategyValues = comparable.map(row => {
      const observed = componentForOracle(row, code, 'observedOpenAi', 'observedOpenAiTokens')
      const external = componentForOracle(row, code, 'external', 'externalTokens')
      return observed === null || external === null ? null : observed + external
    })
    const sum = values => values.every(value => value !== null)
      ? values.reduce((total, value) => total + value, 0)
      : null
    const observedOpenAi = sum(observedValues)
    const external = sum(externalValues)
    const referenceOpenAi = sum(referenceValues)
    const strategyCost = sum(strategyValues)
    const complete = observedOpenAi !== null && external !== null
      && referenceOpenAi !== null && strategyCost !== null
    out[code] = {
      observedOpenAi,
      external,
      referenceOpenAi,
      strategyCost,
      economicDelta: complete ? referenceOpenAi - strategyCost : null,
      economicDeltaPct: complete && referenceOpenAi !== 0
        ? 100 * (referenceOpenAi - strategyCost) / referenceOpenAi
        : null,
      complete,
    }
  }
  return out
}

function oracleSummary(rows) {
  const groups = new Map()
  for (const row of rows) {
    const identity = JSON.stringify([
      row.projectKey ?? row.projectRef ?? '',
      row.requestGroupId,
    ])
    if (!groups.has(identity)) groups.set(identity, [])
    groups.get(identity).push(row)
  }
  let comparableRequests = 0
  let eligibleConcludedRequests = 0
  let blockedRequests = 0
  const excluded = { nonEquivalent: 0, incompleteAttribution: 0, noReference: 0, active: 0 }
  for (const groupRows of groups.values()) {
    const nonBlocked = groupRows.filter(row => row.action !== 'blocked')
    if (groupRows.some(row => row.comparable)) {
      comparableRequests++
      eligibleConcludedRequests++
      continue
    }
    const verified = nonBlocked.filter(row => row.verification === 'verified')
    if (verified.length > 0) {
      eligibleConcludedRequests++
      const incomplete = verified.some(row =>
        row.observedOpenAiTokens === null || row.coverage === 'none')
      if (incomplete) excluded.incompleteAttribution++
      else excluded.noReference++
      continue
    }
    if (nonBlocked.length === 0) {
      blockedRequests++
      continue
    }
    const active = nonBlocked.some(row =>
      (row.action === 'delegate' || row.action === 'split')
      && row.verification === 'not_verified'
      && row.coverage !== 'complete'
      && row.observedOpenAiTokens === null
      && row.externalTokens === null
      && row.referenceOpenAiTokens === null)
    if (active) excluded.active++
    else excluded.nonEquivalent++
  }

  const comparable = rows.filter(row => row.comparable)
  const observedOpenAiTokens = rows.reduce(
    (sum, row) => sum + (row.observedOpenAiTokens ?? 0), 0)
  const externalTokens = rows.reduce(
    (sum, row) => sum + (row.externalTokens ?? 0), 0)
  const comparableReferenceOpenAiTokens = comparable.length
    ? comparable.reduce((sum, row) => sum + row.referenceOpenAiTokens, 0)
    : null
  const comparableObservedOpenAiTokens = comparable.length
    ? comparable.reduce((sum, row) => sum + row.observedOpenAiTokens, 0)
    : null
  const deltaTokens = comparable.length
    ? comparableReferenceOpenAiTokens - comparableObservedOpenAiTokens
    : null
  const reductionPct = comparable.length && comparableReferenceOpenAiTokens !== 0
    ? 100 * deltaTokens / comparableReferenceOpenAiTokens
    : null

  return {
    uniqueRequests: groups.size,
    decisions: rows.length,
    units: rows.filter(row => row.action === 'delegate' || row.action === 'split').length,
    comparableRequests,
    eligibleConcludedRequests,
    blockedRequests,
    excluded,
    observedOpenAiTokens,
    externalTokens,
    comparableReferenceOpenAiTokens,
    comparableObservedOpenAiTokens,
    deltaTokens,
    reductionPct,
    coverage: eligibleConcludedRequests === 0
      ? null
      : comparableRequests / eligibleConcludedRequests,
  }
}

test('SD-10 · verifiche generative a seed fisso: identità, valute, cause e determinismo', () => {
  const seeds = [0x5d10a1, 0x5d10b2, 0x5d10c3, 20261221]
  for (const seed of seeds) {
    const rows = generateRows(seed)
    for (const row of rows) validateAnalyticsRow(row)

    const method = seed % 2 === 0 ? 'A' : 'B'
    const projection = buildSmartProjection({ rows: clone(rows), method })
    validateAnalyticsProjection(projection)
    assert.equal(projection.method, method)
    assert.equal(projection.rows.length, rows.length)

    // Determinismo: stesso seed, stesso risultato.
    const repeated = buildSmartProjection({ rows: clone(rows), method })
    assert.deepEqual(repeated, projection)

    const expectedSummary = oracleSummary(rows)
    assert.deepEqual(projection.summary, expectedSummary, `summary seed ${seed}`)

    const expectedCosts = oracleCosts(rows)
    assert.deepEqual(
      Object.keys(projection.costsByCurrency),
      Object.keys(expectedCosts),
      `valute seed ${seed}`
    )
    for (const [code, expected] of Object.entries(expectedCosts)) {
      const actual = projection.costsByCurrency[code]
      assert.equal(actual.complete, expected.complete, `${code} complete seed ${seed}`)
      for (const field of ['observedOpenAi', 'external', 'referenceOpenAi', 'strategyCost',
        'economicDelta', 'economicDeltaPct']) {
        if (expected[field] === null) {
          assert.equal(actual[field], null, `${code}.${field} N/D seed ${seed}`)
        } else {
          approx(actual[field], expected[field], 1e-7, `${code}.${field} seed ${seed}`)
        }
      }
      if (actual.complete) {
        approx(actual.economicDelta, actual.referenceOpenAi - actual.strategyCost,
          1e-7, `${code} delta identità seed ${seed}`)
        if (actual.referenceOpenAi !== 0) {
          approx(actual.economicDeltaPct,
            100 * actual.economicDelta / actual.referenceOpenAi,
            1e-5, `${code} delta % identità seed ${seed}`)
        } else {
          assert.equal(actual.economicDeltaPct, null)
        }
      } else {
        assert.equal(actual.economicDelta, null)
        assert.equal(actual.economicDeltaPct, null)
      }
    }

    // Identità matematiche del riassunto.
    const s = projection.summary
    assert.equal(s.uniqueRequests, s.eligibleConcludedRequests + s.excluded.nonEquivalent
      + s.excluded.active + s.blockedRequests)
    assert.equal(s.eligibleConcludedRequests,
      s.comparableRequests + s.excluded.incompleteAttribution + s.excluded.noReference)
    assert.equal(s.observedOpenAiTokens, rows.reduce(
      (sum, row) => sum + (row.observedOpenAiTokens ?? 0), 0))
    assert.equal(s.externalTokens, rows.reduce(
      (sum, row) => sum + (row.externalTokens ?? 0), 0))
    if (s.comparableRequests > 0) {
      assert.equal(s.deltaTokens, s.comparableReferenceOpenAiTokens - s.comparableObservedOpenAiTokens)
      if (s.comparableReferenceOpenAiTokens === 0) assert.equal(s.reductionPct, null)
      else approx(s.reductionPct, 100 * s.deltaTokens / s.comparableReferenceOpenAiTokens, 1e-9)
    } else {
      assert.equal(s.deltaTokens, null)
      assert.equal(s.reductionPct, null)
    }
    assert.equal(s.coverage, s.eligibleConcludedRequests === 0
      ? null : s.comparableRequests / s.eligibleConcludedRequests)

    // Il riferimento esplicito non altera mai il totale osservato (token o costi).
    const altRows = clone(rows).map(row => row.comparable
      ? { ...row, referenceOpenAiTokens: row.referenceOpenAiTokens * 3 + 1 }
      : row)
    const altProjection = buildSmartProjection({ rows: altRows, method })
    validateAnalyticsProjection(altProjection)
    assert.equal(altProjection.summary.observedOpenAiTokens, s.observedOpenAiTokens)
    assert.equal(altProjection.summary.externalTokens, s.externalTokens)
    assert.equal(altProjection.summary.coverage, s.coverage)
    assert.equal(altProjection.summary.comparableRequests, s.comparableRequests)
    assert.equal(altProjection.summary.eligibleConcludedRequests, s.eligibleConcludedRequests)
    for (const code of Object.keys(projection.costsByCurrency)) {
      assert.equal(altProjection.costsByCurrency[code].observedOpenAi,
        projection.costsByCurrency[code].observedOpenAi)
      assert.equal(altProjection.costsByCurrency[code].external,
        projection.costsByCurrency[code].external)
    }
  }
})
