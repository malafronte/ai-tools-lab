// Dati sintetici esclusivamente per la modalità Demo esplicita.
// Non vengono mai scritti in analytics.db né mescolati ai dati utente.

import { reviewReport } from './metrics/reviews.mjs'
import { buildSmartProjection } from './metrics/smart.mjs'

function smartDemoRows() {
  const route = {
    provider: 'deepseek',
    model: 'deepseek-v4.1-flash',
    effort: 'high',
  }
  const base = {
    projectRef: 'proj_demo',
    conversationRef: 'chat_demo',
    action: 'delegate',
    category: 'analysis',
    role: 'explore',
    complexity: 1,
    risk: 1,
    level: 2,
    route,
    setupVersion: 'daily-v1',
    verification: 'verified',
  }
  return [
    {
      ...base,
      decisionId: 'req_A',
      requestGroupId: 'group_A',
      reasons: ['isolated_context', 'net_context_above_threshold'],
      uncertainty: 0,
      coverage: 'complete',
      observedOpenAiTokens: 3000,
      referenceOpenAiTokens: 10000,
      externalTokens: 8500,
      deltaTokens: 7000,
      comparable: true,
      excludedReason: null,
      costsByCurrency: {
        EUR: {
          observedOpenAi: 0.03,
          external: 0.02,
          referenceOpenAi: 0.1,
          complete: true,
        },
      },
    },
    {
      ...base,
      decisionId: 'req_B',
      requestGroupId: 'group_B',
      reasons: ['repetitive_batch'],
      uncertainty: 1,
      coverage: 'complete',
      observedOpenAiTokens: 2500,
      referenceOpenAiTokens: 2000,
      externalTokens: 1500,
      deltaTokens: -500,
      comparable: true,
      excludedReason: null,
      costsByCurrency: {
        EUR: {
          observedOpenAi: 0.025,
          external: 0.015,
          referenceOpenAi: 0.02,
          complete: true,
        },
      },
    },
    {
      ...base,
      decisionId: 'req_C',
      requestGroupId: 'group_C',
      reasons: ['isolated_context'],
      uncertainty: 0,
      coverage: 'partial',
      observedOpenAiTokens: 1000,
      referenceOpenAiTokens: null,
      externalTokens: 600,
      deltaTokens: null,
      comparable: false,
      excludedReason: 'no_comparison',
      costsByCurrency: {
        EUR: {
          observedOpenAi: 0.01,
          external: 0.006,
          referenceOpenAi: null,
          complete: false,
        },
      },
    },
  ]
}

export function buildSmartDemo() {
  return buildSmartProjection({
    rows: smartDemoRows(),
    method: 'A',
  })
}

function demoReviews(now) {
  const ticket = { findingId: 'demo-A', criterionId: 'AC-01', severity: 'P1' }
  const events = [
    { type: 'campaign_started', settings: { maxRounds: 5 } },
    { type: 'review_submitted', round: 1, reviewedVersion: 'v1' },
    { type: 'finding_registered', ...ticket, classification: 'first_seen', round: 1, proofRef: 'proof-1' },
    { type: 'fix_assigned', ...ticket, fixAttemptId: 'a1', fixPass: 1 },
    { type: 'review_submitted', round: 2, reviewedVersion: 'v2' },
    { type: 'finding_evaluated', ...ticket, fixAttemptId: 'a1', round: 2, classification: 'unresolved',
      proofRef: 'proof-2', decision: { fromLevel: 3, toLevel: 5, reason: 'same_test_failed' } },
    { type: 'route_changed', ...ticket, decision: { fromLevel: 3, toLevel: 5, reason: 'same_test_failed' } },
  ]
  const allocations = [['development', 80000], ['review', 12000], ['fix', 8000]].map(([phase, tokens]) => ({
    phase, tokens, nano: tokens * 1500, currency: 'USD', attribution: 'executed',
    role: phase === 'review' ? 'review' : 'develop', category: 'coding', provider: 'openai',
    model: 'gpt-6.3-sol', effort: 'medium',
  }))
  const base = { projectId: 'p-demo-1', startedAt: new Date(now - 600000).toISOString(),
    updatedAt: now.toISOString(), quality: 'complete', pendingRuns: 0 }
  return reviewReport([
    { ...base, campaignId: 'demo-open', state: 'paused', coverage: 0.5, complete: false,
      allocations: [{ ...allocations[1], nano: null, currency: null }, allocations[2]],
      events: [...events, { type: 'paused', at: now.toISOString(), reason: 'unknown_cost' }] },
    { ...base, campaignId: 'demo-done', state: 'accepted', coverage: 1, complete: true, allocations,
      events: [...events, { type: 'fix_assigned', ...ticket, fixAttemptId: 'a2', fixPass: 2 },
        { type: 'review_submitted', round: 3, reviewedVersion: 'v3' },
        { type: 'finding_evaluated', ...ticket, fixAttemptId: 'a2', round: 3, classification: 'verified_fixed',
          proofRef: 'proof-3', decision: { fromLevel: 5, toLevel: 5, reason: 'verified' } },
        { type: 'closed', reason: 'verified' }] },
  ])
}

export function getDemoPayload() {
  const days = []
  const today = new Date()
  for (let i = 13; i >= 0; i--) {
    const d = new Date(today.getTime() - i * 86400 * 1000)
    const day = d.toISOString().slice(0, 10)
    days.push({
      day,
      tokens: 800000 + Math.round(Math.sin(i * 0.7) * 240000 + i * 35000),
      autonomous: 18 + (i % 7),
      assisted: 2 + (i % 3),
      failed: i % 5 === 0 ? 2 : 1,
      verifiedPct: i % 5 === 0 ? 90.5 : 95.8,
    })
  }

  return {
    demo: true,
    smart: buildSmartDemo(),
    reviews: demoReviews(today),
    notice: 'MODALITÀ DEMO — Tutti i numeri seguenti sono esempi sintetici illustrativi.',
    overview: {
      kpis: {
        chatsObserved: 126,
        taskUnitsTotal: 1284,
        taskUnitsCompleted: 1248,
        modelCalls: 8432,
        totalTokens: 18700000,
        apiEquivalent: 38.42,
        savingsAbsolute: 84.16,
        savingsPct: 68.7,
        currency: 'USD',
        autonomousPct: 91.3,
        verifiedSuccess: { rate: 96.4, low: 95.2, high: 97.3 },
        escalationPct: 7.2,
        cacheHitPct: 64.8,
        evaluatedAttempts: 1380,
      },
      coverage: {
        totalEvents: 1281,
        attributedEvents: 1204,
        unattributedEvents: 77,
        attributionPct: 94.0,
        pricedPct: 87.0,
      },
      series: {
        dailyTokens: days.map(d => ({ day: d.day, tokens: d.tokens })),
        dailyOutcomes: days.map(d => ({ day: d.day, autonomous: d.autonomous, assisted: d.assisted, failed: d.failed, verifiedPct: d.verifiedPct })),
        levels: [
          { level: 'L0', count: 145 },
          { level: 'L1', count: 210 },
          { level: 'L2', count: 312 },
          { level: 'L3', count: 268 },
          { level: 'L4', count: 140 },
          { level: 'L5', count: 156 },
          { level: 'L6', count: 41 },
          { level: 'L7', count: 12 },
        ],
        byProvider: [
          { provider: 'openai', requests: 3820, tokens: 8900000, apiEquiv: 26.8 },
          { provider: 'deepseek', requests: 3640, tokens: 7400000, apiEquiv: 7.9 },
          { provider: 'openrouter', requests: 972, tokens: 2400000, apiEquiv: 3.72 },
        ],
        workVsCost: [
          { model: 'deepseek/deepseek-v4.1-flash', assignments: 540, workPct: 42.1, apiEquiv: 6.4 },
          { model: 'gpt-6.3-sol', assignments: 398, workPct: 31.0, apiEquiv: 10.5 },
          { model: 'gpt-6.3-luna', assignments: 180, workPct: 14.0, apiEquiv: 4.2 },
          { model: 'gpt-6.3-astra', assignments: 166, workPct: 12.9, apiEquiv: 17.32 },
        ],
      },
      costPanels: {
        observedBilled: { label: 'Addebiti osservati', amount: null, status: 'unavailable', reason: 'Modalità demo.' },
        providerReported: { label: 'Riportato dal provider', amount: 3.72, rows: 972, currency: 'USD' },
        apiEquivalent: { label: 'Equivalente API', amount: 38.42, pricedRequests: 7335, unpricedRequests: 1097, coveragePct: 87.0 },
        cacheDiscount: { label: 'Sconto cache separato', amount: 4.18, rows: 810, note: 'Separato dal risparmio di orchestrazione.' },
      },
      savingsSummary: {
        baselineLabel: 'Tutto Astra medium',
        savingsAbsolute: 84.16,
        savingsPct: 68.7,
        coveragePct: 87.0,
      },
    },
    chats: {
      items: [
        { id: 'demo-1', pseudonym: 'chat_demo0001', label: 'Implementazione login (demo)', projectName: 'webapp-demo', isOrchestrated: true, taskCount: 12, usageCount: 48, tokens: 184000, apiEquivalent: 0.84, savingsPct: 71.0 },
        { id: 'demo-2', pseudonym: 'chat_demo0002', label: 'Refactoring API (demo)', projectName: 'backend-demo', isOrchestrated: true, taskCount: 8, usageCount: 31, tokens: 126000, apiEquivalent: 1.12, savingsPct: 48.0 },
        { id: 'demo-3', pseudonym: 'chat_demo0003', label: 'Documentazione (demo)', projectName: 'ai-tools-demo', isOrchestrated: true, taskCount: 6, usageCount: 19, tokens: 74000, apiEquivalent: 0.23, savingsPct: 83.0 },
        { id: '__unattributed__', pseudonym: 'Non attribuito a una chat', label: 'Traffico Router privo di thread_id', projectName: 'Installazione / misto', isOrchestrated: false, taskCount: 0, usageCount: 77, tokens: 412000, apiEquivalent: 1.45, savingsPct: null, unattributed: true },
      ],
    },
    projects: {
      items: [
        { id: 'p-demo-1', pseudonym: 'proj_a1b2c3d4', rootHashShort: 'a1b2c3d4', displayName: 'webapp-demo', kind: 'git', included: true, taskCount: 780, attemptCount: 860, verifiedSuccess: { rate: 88.2, low: 85.9, high: 90.2 }, tokens: 9800000, apiEquivalent: 19.32, savingsPct: 51.0, setups: ['flash-first'], modelsUsed: ['deepseek/deepseek-v4.1-flash', 'gpt-6.3-sol', 'gpt-6.3-astra'] },
        { id: 'p-demo-2', pseudonym: 'proj_e5f6a7b8', rootHashShort: 'e5f6a7b8', displayName: 'app-demo-beta', kind: 'git', included: true, taskCount: 320, attemptCount: 342, verifiedSuccess: { rate: 94.1, low: 91.0, high: 96.2 }, tokens: 5600000, apiEquivalent: 12.40, savingsPct: 62.0, setups: ['astra-first'], modelsUsed: ['gpt-6.3-luna', 'gpt-6.3-sol', 'gpt-6.3-astra'] },
        { id: 'p-demo-3', pseudonym: 'proj_99887766', rootHashShort: '99887766', displayName: 'ai-tools-lab-demo', kind: 'git', included: true, taskCount: 184, attemptCount: 191, verifiedSuccess: { rate: 96.3, low: 92.6, high: 98.2 }, tokens: 3300000, apiEquivalent: 6.70, savingsPct: 74.0, setups: ['openai-only'], modelsUsed: ['gpt-6.3-luna', 'gpt-6.3-sol', 'gpt-6.3-astra'] },
      ],
    },
    models: {
      items: [
        { provider: 'openai', model: 'gpt-6.3-luna', effort: 'low', stage: 'initial', attempts: 146, autonomousPct: 89.0, assistedPct: 7.0, failedPct: 4.0, verifiedSuccess: { rate: 96.0, low: 91.4, high: 98.1 }, usageCalls: 420, meanTokens: 1950, reasoningTokens: 45000, latency: { mean: 1820, p50: 1540, p95: 3410, n: 420 }, meanCost: 0.003, costPerSuccess: 0.0032, helpCount: 10, escalationCount: 4, satisfaction: 4.3 },
        { provider: 'openai', model: 'gpt-6.3-luna', effort: 'medium', stage: 'initial', attempts: 213, autonomousPct: 94.0, assistedPct: 4.0, failedPct: 2.0, verifiedSuccess: { rate: 98.0, low: 95.1, high: 99.2 }, usageCalls: 610, meanTokens: 2180, reasoningTokens: 98000, latency: { mean: 2310, p50: 2010, p95: 4290, n: 610 }, meanCost: 0.006, costPerSuccess: 0.0061, helpCount: 8, escalationCount: 2, satisfaction: 4.5 },
        { provider: 'deepseek', model: 'deepseek/deepseek-v4.1-flash', effort: 'high', stage: 'initial', attempts: 284, autonomousPct: 91.0, assistedPct: 6.0, failedPct: 3.0, verifiedSuccess: { rate: 97.0, low: 94.3, high: 98.4 }, usageCalls: 1200, meanTokens: 2450, reasoningTokens: 320000, latency: { mean: 2940, p50: 2510, p95: 5600, n: 1200 }, meanCost: 0.004, costPerSuccess: 0.0041, helpCount: 18, escalationCount: 9, satisfaction: 4.4 },
        { provider: 'openai', model: 'gpt-6.3-sol', effort: 'medium', stage: 'initial', attempts: 164, autonomousPct: 96.0, assistedPct: 3.0, failedPct: 1.0, verifiedSuccess: { rate: 99.0, low: 95.6, high: 99.7 }, usageCalls: 540, meanTokens: 2890, reasoningTokens: 210000, latency: { mean: 3180, p50: 2790, p95: 6120, n: 540 }, meanCost: 0.021, costPerSuccess: 0.0212, helpCount: 5, escalationCount: 2, satisfaction: 4.7 },
        { provider: 'openai', model: 'gpt-6.3-astra', effort: 'medium', stage: 'initial', attempts: 115, autonomousPct: 98.0, assistedPct: 1.0, failedPct: 1.0, verifiedSuccess: { rate: 99.0, low: 95.2, high: 99.8 }, usageCalls: 310, meanTokens: 3240, reasoningTokens: 285000, latency: { mean: 4820, p50: 4120, p95: 9240, n: 310 }, meanCost: 0.082, costPerSuccess: 0.0828, helpCount: 1, escalationCount: 0, satisfaction: 4.9 },
      ],
    },
    tasks: {
      categories: ['coding', 'debug', 'refactor', 'documentation', 'creative-writing', 'presentations', 'data-analysis'],
      columns: ['gpt-6.3-luna medium', 'deepseek-v4.1-flash high', 'gpt-6.3-sol medium', 'gpt-6.3-astra medium'],
      minSamples: 10,
      cells: [
        { category: 'coding', column: 'gpt-6.3-luna medium', samples: 45, autonomousPct: 78.0, success: { rate: 89.0, low: 76.6, high: 95.2 }, insufficientSample: false },
        { category: 'coding', column: 'deepseek-v4.1-flash high', samples: 92, autonomousPct: 91.0, success: { rate: 96.7, low: 90.8, high: 98.9 }, insufficientSample: false },
        { category: 'coding', column: 'gpt-6.3-sol medium', samples: 68, autonomousPct: 96.0, success: { rate: 98.5, low: 92.1, high: 99.7 }, insufficientSample: false },
        { category: 'coding', column: 'gpt-6.3-astra medium', samples: 34, autonomousPct: 98.0, success: { rate: 99.0, low: 89.1, high: 99.9 }, insufficientSample: false },
        { category: 'debug', column: 'gpt-6.3-luna medium', samples: 28, autonomousPct: 65.0, success: { rate: 78.6, low: 60.5, high: 89.8 }, insufficientSample: false },
        { category: 'debug', column: 'deepseek-v4.1-flash high', samples: 54, autonomousPct: 79.0, success: { rate: 88.9, low: 77.8, high: 94.8 }, insufficientSample: false },
        { category: 'debug', column: 'gpt-6.3-sol medium', samples: 41, autonomousPct: 91.0, success: { rate: 95.1, low: 83.9, high: 98.6 }, insufficientSample: false },
        { category: 'debug', column: 'gpt-6.3-astra medium', samples: 39, autonomousPct: 98.0, success: { rate: 99.0, low: 90.8, high: 99.9 }, insufficientSample: false },
        { category: 'documentation', column: 'gpt-6.3-luna medium', samples: 62, autonomousPct: 94.0, success: { rate: 98.4, low: 91.4, high: 99.7 }, insufficientSample: false },
        { category: 'documentation', column: 'deepseek-v4.1-flash high', samples: 48, autonomousPct: 95.0, success: { rate: 97.9, low: 89.1, high: 99.6 }, insufficientSample: false },
        { category: 'documentation', column: 'gpt-6.3-sol medium', samples: 19, autonomousPct: 96.0, success: { rate: 98.0, low: 82.0, high: 99.8 }, insufficientSample: false },
        { category: 'documentation', column: 'gpt-6.3-astra medium', samples: 6, autonomousPct: 97.0, success: { rate: 100.0, low: 61.0, high: 100.0 }, insufficientSample: true },
      ],
    },
    costs: {
      currency: 'USD',
      panels: {
        observedBilled: { label: 'Addebiti osservati', amount: null, status: 'unavailable', reason: 'Modalità demo.' },
        providerReported: { label: 'Riportato dal provider', amount: 3.72, rows: 972, currency: 'USD' },
        apiEquivalent: { label: 'Equivalente API', amount: 38.42, pricedRequests: 7335, unpricedRequests: 1097, coveragePct: 87.0 },
        cacheDiscount: { label: 'Sconto cache separato', amount: 4.18, rows: 810, note: 'Sconto cache separato dal risparmio di orchestrazione.' },
      },
      comparisons: [
        { baselineLabel: 'Tutto Astra medium', actualEquivalent: 122.58, baselineEquivalent: 122.58, savingsAbsolute: 0, savingsPct: 0, coveragePct: 100, isCostIncrease: false },
        { baselineLabel: 'Astra Only', actualEquivalent: 96.40, baselineEquivalent: 122.58, savingsAbsolute: 26.18, savingsPct: 21.4, coveragePct: 100, isCostIncrease: false },
        { baselineLabel: 'Solo OpenAI', actualEquivalent: 68.25, baselineEquivalent: 122.58, savingsAbsolute: 54.33, savingsPct: 44.3, coveragePct: 100, isCostIncrease: false },
        { baselineLabel: 'Astra First', actualEquivalent: 48.15, baselineEquivalent: 122.58, savingsAbsolute: 74.43, savingsPct: 60.7, coveragePct: 100, isCostIncrease: false },
        { baselineLabel: 'Flash First', actualEquivalent: 38.42, baselineEquivalent: 122.58, savingsAbsolute: 84.16, savingsPct: 68.7, coveragePct: 100, isCostIncrease: false },
      ],
    },
    orchestration: {
      taskUnits: 1284,
      totalAttempts: 1380,
      evaluatedUnits: 1248,
      firstAttemptSuccessPct: 89.0,
      helpH1: 124,
      helpH2: 28,
      escalations: 46,
      takeovers: 12,
      unavailableEvents: 9,
      failedAttempts: 62,
      retryHttpCount: 31,
      trivialHighOverhead: 7,
      supervisorVsWorker: {
        supervisorTokens: 3366000,
        workerTokens: 15334000,
        supervisorPct: 18.0,
        workerPct: 82.0,
        supervisorApiEquiv: 11.40,
        workerApiEquiv: 27.02,
        note: null,
      },
    },
    recommendations: {
      method: 'deterministic_local_rules_v4',
      llmCalls: 0,
      minSamples: 10,
      setupSummary: {
        enabled: true,
        preset: 'hybrid',
        maxDepth: 2,
        parallel: 3,
        scopeSource: 'global',
        totalCalls: 8432,
        mainChats: 126,
        delegatedChats: 58,
        rootTokens: 5400000,
        subagentTokens: 13300000,
        tiers: [
          { tier: 'fast', model: 'deepseek/deepseek-v4.1-flash', effort: 'low', observedCalls: 420, observedTokens: 1200000, cacheHitPct: 72.5, latencyP50Ms: 2100, errorRatePct: 0.4, retryRatePct: 0.9, hasPricing: true, routerAvailable: true },
          { tier: 'standard', model: 'deepseek/deepseek-v4.1-flash', effort: 'high', observedCalls: 1200, observedTokens: 6400000, cacheHitPct: 81.2, latencyP50Ms: 4200, errorRatePct: 0.8, retryRatePct: 1.5, hasPricing: true, routerAvailable: true },
          { tier: 'strong', model: 'deepseek/deepseek-v4.1-flash', effort: 'max', observedCalls: 284, observedTokens: 2100000, cacheHitPct: 79.0, latencyP50Ms: 6800, errorRatePct: 1.2, retryRatePct: 2.0, hasPricing: true, routerAvailable: true },
          { tier: 'escalation', model: 'gpt-6.3-astra', effort: 'high', observedCalls: 94, observedTokens: 840000, cacheHitPct: 68.0, latencyP50Ms: 5400, errorRatePct: 0.0, retryRatePct: 0.0, hasPricing: true, routerAvailable: true },
        ],
      },
      items: [
        {
          id: 'demo-rec-1',
          kind: 'high_root_share',
          severity: 'suggestion',
          title: 'Quota elevata eseguita direttamente dal modello Root',
          summary: 'Delegando esplorazioni e task ripetitivi ai tier fast/standard puoi ridurre il carico sul modello della chat.',
          command: 'cxo preset use hybrid',
          period: 'Ultimi 30 giorni',
          limits: ['Esempio sintetico dimostrativo.'],
          actionable: true,
        },
        {
          id: 'demo-rec-2',
          kind: 'missing_pricing',
          severity: 'warning',
          title: 'Listino prezzi mancante per alcuni modelli del preset',
          summary: 'Sincronizza i listini locali da OpenRouter per ottenere stime complete.',
          command: 'cxo analytics pricing sync-openrouter --dry-run',
          period: 'Ultimi 30 giorni',
          limits: ['Esempio sintetico dimostrativo.'],
          actionable: true,
        },
      ],
    },
  }
}
