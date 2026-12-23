// Test del ticket V3-06: motore dei piani multi-ticket, coordinatori di fase,
// rapporti di fase e hand-off di chiusura (A01–A06, A12, A13).
//
// I casi sono deterministici e offline: nessuna chiamata a modelli, nessun
// invio e nessun accesso alla configurazione reale.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'

import {
  DELEGATION_MAX_DEPTH,
  PLAN_DELEGATION_HINT,
  PLAN_REAL_BLOCK_CODES,
  advancePlan,
  createPlanState,
  detectDelegationMode,
  importPlan,
  nextWave,
  planPathFor,
  runPlanRunCli,
  validatePhaseReport,
  validatePlan,
} from './plugins/codex-orchestrator/plan-run.mjs'
import { prepareClosureHandoff } from './plugins/codex-orchestrator/ux/continuity.mjs'
import {
  closeContinuitySegmentAdapter,
  continuityAdapterStatus,
  openContinuitySegmentAdapter,
} from './plugins/codex-orchestrator/ux/continuity-cli.mjs'

const NOW = '2026-12-21T10:00:00.000Z'
const LATER = '2026-12-21T10:30:00.000Z'
const PROJECT_KEY = 'project_synthetic_plan_run'
const FLASH = { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'high' }
const ASTRA = { provider: 'openai', model: 'gpt-6.3-astra', effort: 'medium' }

function expectCode(fn, code) {
  assert.throws(fn, error => {
    assert.equal(error.code, code)
    return true
  })
}

function planJson() {
  return {
    schemaVersion: 1,
    planId: 'plan_v3_synthetic',
    title: 'Piano sintetico V3',
    autonomyMode: 'full-until-blocked',
    useWorktrees: 'auto',
    phases: [
      {
        phaseId: 'A',
        tickets: [
          { ticketId: 'V3-01', dependsOn: [], files: ['P/contracts.mjs'] },
        ],
      },
      {
        phaseId: 'B',
        tickets: [
          {
            ticketId: 'V3-06',
            dependsOn: ['V3-01'],
            files: ['P/plan-run.mjs', 'N/v3-plan-run.test.mjs'],
          },
          {
            ticketId: 'V3-07',
            dependsOn: ['V3-01'],
            parallelGroup: 'G1',
            files: ['P/other.mjs'],
          },
        ],
      },
    ],
  }
}

function phaseReport(overrides = {}) {
  return {
    schemaVersion: 1,
    phaseId: 'A',
    status: 'completed',
    delegationMode: 'flat-fallback',
    tickets: [{ ticketId: 'V3-01', status: 'verified' }],
    batchCommands: ['node --test N/v3-plan-run.test.mjs'],
    openBlocks: [],
    estimatedReportTokens: 120,
    ...overrides,
  }
}

function tempCwd(t) {
  const root = fs.mkdtempSync(join(os.tmpdir(), 'cxo-plan-run-cli-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(join(root, '.orchestrator', 'plans'), { recursive: true })
  return root
}

function tempProfile(t) {
  const root = fs.mkdtempSync(join(os.tmpdir(), 'cxo-plan-run-continuity-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const codexHome = join(root, 'codex-home')
  const projectRoot = join(root, 'project')
  fs.mkdirSync(join(projectRoot, '.git'), { recursive: true })
  fs.mkdirSync(codexHome, { recursive: true })
  return { root, codexHome, projectRoot }
}

test('A01 · phase-coordinator con fork_turns="none" e profondità 2', () => {
  const mode = detectDelegationMode({ multiAgentV2: true, coordinatorCanSpawn: true })
  assert.deepEqual(mode, {
    delegationMode: 'phase-coordinator',
    maxDepth: 2,
    forkTurns: 'none',
  })
  assert.equal(DELEGATION_MAX_DEPTH['phase-coordinator'], 2)
  const plan = validatePlan(planJson())
  const wave = nextWave(plan, createPlanState(plan), {
    capabilities: { multiAgentV2: true, coordinatorCanSpawn: true },
  })
  assert.equal(wave.ok, true)
  assert.equal(wave.delegation.delegationMode, 'phase-coordinator')
  assert.equal(wave.delegation.forkTurns, 'none')
  assert.deepEqual(wave.wave.map(ticket => ticket.ticketId), ['V3-01'])
  assert.equal(wave.wave[0].delegateTo, 'phase-coordinator')
  const report = validatePhaseReport(phaseReport({
    delegationMode: 'phase-coordinator',
    coordinator: {
      ref: 'coord_phase_a', role: 'phase-coordinator', depth: 2, wroteGlobalRegister: false,
    },
  }))
  assert.equal(report.ok, true)
  assert.equal(report.report.coordinator.depth, 2)
  assert.equal(report.report.coordinator.wroteGlobalRegister, false)
})

test('A02 · flat-fallback senza multi-agente v2', () => {
  const missing = detectDelegationMode()
  assert.equal(missing.delegationMode, 'flat-fallback')
  assert.equal(missing.maxDepth, 1)
  assert.equal(missing.reason, 'multi_agent_v2_disabled')
  assert.equal(missing.hint, PLAN_DELEGATION_HINT)
  assert.equal(missing.hint, 'node src/control.mjs subagents set <provider/modello> on')
  const spawnMissing = detectDelegationMode({ multiAgentV2: true, coordinatorCanSpawn: false })
  assert.equal(spawnMissing.delegationMode, 'flat-fallback')
  assert.equal(spawnMissing.reason, 'coordinator_spawn_disabled')
  assert.equal(spawnMissing.hint, PLAN_DELEGATION_HINT)
  const plan = validatePlan(planJson())
  const wave = nextWave(plan, createPlanState(plan))
  assert.equal(wave.delegation.delegationMode, 'flat-fallback')
  assert.equal(wave.delegation.maxDepth, 1)
  assert.equal(wave.wave[0].delegateTo, 'flat-fallback')
  assert.equal(wave.requiresApproval, false)
})

test('A04 · report_too_long oltre i token stimati senza invocare alcun LLM', () => {
  const tooLong = validatePhaseReport(phaseReport({ estimatedReportTokens: 601 }))
  assert.equal(tooLong.ok, false)
  assert.equal(tooLong.code, 'report_too_long')
  assert.equal(tooLong.estimatedReportTokens, 601)
  assert.equal(tooLong.maxReportTokens, 600)
  const atLimit = validatePhaseReport(phaseReport({ estimatedReportTokens: 600 }))
  assert.equal(atLimit.ok, true)
  const custom = validatePhaseReport(phaseReport({ estimatedReportTokens: 301 }),
    { maxReportTokens: 300 })
  assert.equal(custom.ok, false)
  assert.equal(custom.code, 'report_too_long')
  assert.equal(custom.maxReportTokens, 300)
  const customOk = validatePhaseReport(phaseReport({ estimatedReportTokens: 300 }),
    { maxReportTokens: 300 })
  assert.equal(customOk.ok, true)
})

test('A03 · registro globale vietato al coordinatore e limite profondità 2', () => {
  const plan = validatePlan(planJson())
  const state = createPlanState(plan)
  const write = validatePhaseReport(phaseReport({
    delegationMode: 'phase-coordinator',
    coordinator: {
      ref: 'coord_phase_a', role: 'phase-coordinator', depth: 1, wroteGlobalRegister: true,
    },
  }))
  assert.equal(write.ok, false)
  assert.equal(write.code, 'coordinator_global_write')
  const advanceWrite = advancePlan(plan, state, phaseReport({
    delegationMode: 'phase-coordinator',
    coordinator: {
      ref: 'coord_phase_a', role: 'phase-coordinator', depth: 1, wroteGlobalRegister: true,
    },
  }))
  assert.equal(advanceWrite.ok, false)
  assert.equal(advanceWrite.code, 'coordinator_global_write')
  const tooDeep = validatePhaseReport(phaseReport({
    delegationMode: 'phase-coordinator',
    coordinator: {
      ref: 'coord_phase_a', role: 'phase-coordinator', depth: 3, wroteGlobalRegister: false,
    },
  }))
  assert.equal(tooDeep.ok, false)
  assert.equal(tooDeep.code, 'delegation_depth_exceeded')
  assert.equal(tooDeep.maxDepth, 2)
  const flatTooDeep = validatePhaseReport(phaseReport({
    coordinator: { ref: 'root_1', role: 'root', depth: 2, wroteGlobalRegister: false },
  }))
  assert.equal(flatTooDeep.code, 'delegation_depth_exceeded')
  assert.equal(flatTooDeep.maxDepth, 1)
  const missingCoordinator = validatePhaseReport(phaseReport({
    delegationMode: 'phase-coordinator',
  }))
  assert.equal(missingCoordinator.code, 'phase_report_invalid')
  const wrongRole = validatePhaseReport(phaseReport({
    coordinator: {
      ref: 'coord_phase_a', role: 'phase-coordinator', depth: 1, wroteGlobalRegister: false,
    },
  }))
  assert.equal(wrongRole.code, 'phase_report_invalid')
})

test('A05 · schema del rapporto di fase e coerenza degli esiti', () => {
  const unknownField = validatePhaseReport(phaseReport({ extra: true }))
  assert.equal(unknownField.ok, false)
  assert.equal(unknownField.code, 'phase_report_invalid')
  const badStatus = validatePhaseReport(phaseReport({ status: 'done' }))
  assert.equal(badStatus.code, 'phase_report_invalid')
  const missingEstimate = validatePhaseReport(phaseReport({ estimatedReportTokens: undefined }))
  assert.equal(missingEstimate.code, 'phase_report_invalid')
  const completedWithBlocks = validatePhaseReport(phaseReport({
    openBlocks: [{ code: 'conflict' }],
  }))
  assert.equal(completedWithBlocks.code, 'phase_report_invalid')
  const blockedWithoutBlocks = validatePhaseReport(phaseReport({
    status: 'blocked',
    tickets: [{ ticketId: 'V3-01', status: 'blocked' }],
    openBlocks: [],
  }))
  assert.equal(blockedWithoutBlocks.code, 'phase_report_invalid')
  const blocked = validatePhaseReport(phaseReport({
    status: 'blocked',
    tickets: [{ ticketId: 'V3-01', status: 'blocked' }],
    openBlocks: [{ code: 'stop', ticketId: 'V3-01', detail: 'Arresto richiesto dall’utente.' }],
  }))
  assert.equal(blocked.ok, true)
  assert.deepEqual(blocked.report.openBlocks, [{
    code: 'stop', ticketId: 'V3-01', detail: 'Arresto richiesto dall’utente.',
  }])
})

test('A06 · hand-off closure-only: blocchi, segmento separato e consenso esterno', t => {
  const blocked = prepareClosureHandoff({
    phaseScope: 'closure-only',
    projectKey: PROJECT_KEY,
    closureRoute: FLASH,
    supervisorRoute: ASTRA,
    segmentId: 'closure_seg_1',
    startedAt: NOW,
    now: NOW,
  })
  assert.equal(blocked.ok, false)
  assert.equal(blocked.code, 'closure_consent_required')
  assert.equal(blocked.external, true)
  assert.equal(blocked.requiresConsent, true)
  assert.equal(blocked.consent, 'missing')
  assert.deepEqual(blocked.limits, {
    sourceCodeChanges: false,
    newReviewCampaigns: false,
    budgetIncreases: false,
  })
  assert.ok(blocked.blockedActions.includes('source_code_change'))
  assert.ok(blocked.blockedActions.includes('review_campaign'))
  assert.ok(blocked.blockedActions.includes('budget_increase'))
  assert.ok(blocked.allowedActions.includes('closure_report'))
  assert.ok(blocked.allowedActions.includes('read_only_verification'))
  assert.equal(blocked.segment.route.model, 'deepseek-v4.1-flash')
  assert.equal(blocked.supervision.segmentKind, 'closure')
  assert.equal(blocked.supervision.separateSegment, true)
  assert.equal(blocked.supervision.sameRouteAsSupervisor, false)

  expectCode(() => prepareClosureHandoff({
    phaseScope: 'closure', projectKey: PROJECT_KEY, closureRoute: FLASH, startedAt: NOW,
  }), 'CONTINUITY_INVALID_FIELD')
  expectCode(() => prepareClosureHandoff({
    projectKey: PROJECT_KEY, closureRoute: ASTRA,
  }), 'CONTINUITY_MISSING_FIELD')
  expectCode(() => prepareClosureHandoff({
    projectKey: PROJECT_KEY, closureRoute: ASTRA, startedAt: NOW, budget: { maxTokens: 10 },
  }), 'CONTINUITY_UNKNOWN_FIELD')

  const granted = prepareClosureHandoff({
    phaseScope: 'closure-only',
    projectKey: PROJECT_KEY,
    closureRoute: FLASH,
    supervisorRoute: ASTRA,
    segmentId: 'closure_seg_1',
    startedAt: NOW,
    externalConsent: true,
  })
  assert.equal(granted.ok, true)
  assert.equal(granted.consent, 'granted')
  assert.equal(granted.requiresConsent, false)
  assert.equal(granted.segment.kind, 'cxo-ux-supervision-segment')
  assert.equal(granted.segment.route.provider, 'deepseek')
  assert.equal(granted.segment.endedAt, null)
  assert.equal(granted.segment.outcome, null)

  const internal = prepareClosureHandoff({
    projectKey: PROJECT_KEY,
    closureRoute: ASTRA,
    startedAt: NOW,
  })
  assert.equal(internal.ok, true)
  assert.equal(internal.external, false)
  assert.equal(internal.consent, 'not_required')
  assert.match(internal.segment.segmentId, /^closure_[0-9a-f]{16}$/)

  // Il segmento di chiusura è registrato separatamente tramite gli adapter
  // esistenti e resta distinto dal segmento del supervisore.
  const profile = tempProfile(t)
  const ctx = {
    codexHome: profile.codexHome,
    projectRoot: profile.projectRoot,
    projectKey: PROJECT_KEY,
    now: NOW,
  }
  openContinuitySegmentAdapter(ctx, {
    segmentId: 'seg_supervisor_1', route: ASTRA, startedAt: NOW, now: NOW,
  })
  closeContinuitySegmentAdapter(ctx, {
    segmentId: 'seg_supervisor_1', endedAt: LATER, tokens: 100, outcome: 'paused', now: LATER,
  })
  openContinuitySegmentAdapter(ctx, {
    segmentId: granted.segment.segmentId,
    route: granted.segment.route,
    startedAt: NOW,
    now: NOW,
  })
  closeContinuitySegmentAdapter(ctx, {
    segmentId: granted.segment.segmentId,
    endedAt: LATER,
    tokens: 42,
    outcome: 'completed',
    now: LATER,
  })
  const status = continuityAdapterStatus(ctx)
  assert.equal(status.segments.supervisors.length, 2)
  const closure = status.segments.supervisors.find(group => group.model === FLASH.model)
  const astra = status.segments.supervisors.find(group => group.model === ASTRA.model)
  assert.equal(closure.tokens, 42)
  assert.equal(closure.tokensComplete, true)
  assert.equal(astra.tokens, 100)
})

test('A12 · DAG aciclico, cicli e dipendenze sconosciute rifiutati', () => {
  const plan = validatePlan(planJson())
  assert.equal(plan.planId, 'plan_v3_synthetic')
  assert.deepEqual(plan.tickets.map(ticket => ticket.ticketId), ['V3-01', 'V3-06', 'V3-07'])
  assert.deepEqual(plan.phases.map(phase => phase.phaseId), ['A', 'B'])
  assert.deepEqual(plan.parallelConflicts, [])
  assert.deepEqual(validatePlan(plan), plan)

  const cycle = planJson()
  cycle.phases[0].tickets[0].dependsOn = ['V3-00']
  cycle.phases[0].tickets.push({ ticketId: 'V3-00', dependsOn: ['V3-01'] })
  expectCode(() => validatePlan(cycle), 'PLAN_CYCLE')

  const selfDependency = planJson()
  selfDependency.phases[0].tickets[0].dependsOn = ['V3-01']
  expectCode(() => validatePlan(selfDependency), 'PLAN_CYCLE')

  const unknown = planJson()
  unknown.phases[1].tickets[0].dependsOn = ['V3-99']
  expectCode(() => validatePlan(unknown), 'PLAN_UNKNOWN_DEPENDENCY')

  const duplicate = planJson()
  duplicate.phases[1].tickets[1].ticketId = 'V3-06'
  expectCode(() => validatePlan(duplicate), 'PLAN_DUPLICATE_ID')

  const unknownField = planJson()
  unknownField.note = 'campo non previsto'
  expectCode(() => validatePlan(unknownField), 'PLAN_UNKNOWN_FIELD')

  const unsupported = planJson()
  unsupported.schemaVersion = 2
  expectCode(() => validatePlan(unsupported), 'PLAN_UNSUPPORTED_SCHEMA')

  const askEveryStep = planJson()
  askEveryStep.autonomyMode = 'ask-every-step'
  expectCode(() => validatePlan(askEveryStep), 'PLAN_INVALID_FIELD')
})

test('A12 · file sovrapposti nel gruppo parallelo segnalati e serializzati', () => {
  const plan = planJson()
  plan.phases[1].tickets[0].parallelGroup = 'G1'
  plan.phases[1].tickets[1].files = ['P/plan-run.mjs', 'P/other.mjs']
  const normalized = validatePlan(plan)
  assert.equal(normalized.parallelConflicts.length, 1)
  assert.deepEqual(normalized.parallelConflicts[0], {
    phaseId: 'B',
    parallelGroup: 'G1',
    ticketIds: ['V3-06', 'V3-07'],
    files: ['P/plan-run.mjs'],
  })
  const state = createPlanState(normalized)
  state.tickets['V3-01'] = 'verified'
  const wave = nextWave(normalized, state)
  assert.equal(wave.ok, true)
  assert.deepEqual(wave.wave.map(ticket => ticket.ticketId), ['V3-06'])
  assert.deepEqual(wave.deferred, [{
    ticketId: 'V3-07',
    reason: 'file_overlap',
    files: ['P/plan-run.mjs'],
    overlapWith: ['V3-06'],
  }])
})

test('A12 · import del JSON canonico (oggetto e testo)', () => {
  const source = planJson()
  const fromObject = importPlan(source, { format: 'json' })
  assert.equal(fromObject.planId, 'plan_v3_synthetic')
  assert.equal(fromObject.tickets.length, 3)
  const fromText = importPlan(JSON.stringify(source), { format: 'json' })
  assert.deepEqual(fromText, fromObject)
  expectCode(() => importPlan('{', { format: 'json' }), 'PLAN_IMPORT_INVALID')
  expectCode(() => importPlan(source, { format: 'yaml' }), 'PLAN_IMPORT_FORMAT')
})

test('A12 · import delle tabelle Markdown in stile 04-TICKET.md', () => {
  const markdown = [
    'planId: plan_md_synthetic',
    '',
    '| ID | Fase | Dipende da | Gruppo parallelo | Proprietà esclusiva/File | Prove di uscita |',
    '|---|---|---|---|---|---|',
    '| V3-01 | A | — | — | `P/contracts.mjs` | Contratti validati |',
    '| V3-06 | B | V3-01 | — | `P/plan-run.mjs`, `N/v3-plan-run.test.mjs` | Test A01–A13 verdi |',
    '| V3-07 | B | V3-01 | G1 | `P/other.mjs` | Smoke |',
  ].join('\n')
  const plan = importPlan(markdown, { format: 'markdown' })
  assert.equal(plan.planId, 'plan_md_synthetic')
  assert.equal(plan.autonomyMode, 'full-until-blocked')
  assert.equal(plan.useWorktrees, 'auto')
  assert.deepEqual(plan.phases.map(phase => phase.phaseId), ['A', 'B'])
  assert.deepEqual(plan.phases[1].tickets.map(ticket => ticket.ticketId), ['V3-06', 'V3-07'])
  assert.deepEqual(plan.phases[1].tickets[0].dependsOn, ['V3-01'])
  assert.deepEqual(plan.phases[1].tickets[0].files,
    ['P/plan-run.mjs', 'N/v3-plan-run.test.mjs'])
  assert.deepEqual(plan.phases[1].tickets[0].outputs, ['Test A01–A13 verdi'])
  assert.equal(plan.phases[1].tickets[1].parallelGroup, 'G1')
  assert.equal(plan.phases[0].tickets[0].parallelGroup, null)

  const headings = [
    '# Piano di lavoro',
    '## Fase A',
    '| ID | Dipende da | File | Prove di uscita |',
    '|---|---|---|---|',
    '| V3-01 | — | `P/a.mjs` | Uno |',
    '## Fase B',
    '| ID | Dipende da | File | Prove di uscita |',
    '|---|---|---|---|',
    '| V3-02 | V3-01 | `P/b.mjs` | Due |',
  ].join('\n')
  const fromHeadings = importPlan(headings, { format: 'markdown', planId: 'plan_md_headings' })
  assert.equal(fromHeadings.planId, 'plan_md_headings')
  assert.deepEqual(fromHeadings.phases.map(phase => phase.phaseId), ['A', 'B'])
  assert.deepEqual(fromHeadings.phases[1].tickets[0].dependsOn, ['V3-01'])

  expectCode(() => importPlan('| Nome |\n|---|---|\n| x |', { format: 'markdown' }),
    'PLAN_IMPORT_INVALID')
  expectCode(() => importPlan('nessuna tabella', { format: 'markdown' }),
    'PLAN_IMPORT_INVALID')
})

test('A13 · full-until-blocked avanza senza richieste intermedie', () => {
  const plan = validatePlan(planJson())
  const state = createPlanState(plan)
  const first = nextWave(plan, state)
  assert.equal(first.ok, true)
  assert.equal(first.autonomyMode, 'full-until-blocked')
  assert.equal(first.requiresApproval, false)
  assert.deepEqual(first.wave.map(ticket => ticket.ticketId), ['V3-01'])
  assert.equal(first.createWorktrees, false)

  const advanced = advancePlan(plan, state, phaseReport())
  assert.equal(advanced.ok, true)
  assert.equal(advanced.requiresApproval, false)
  assert.equal(advanced.phaseStatus, 'completed')
  assert.deepEqual(advanced.applied, [{ ticketId: 'V3-01', status: 'verified' }])
  assert.deepEqual(advanced.batchCommands, ['node --test N/v3-plan-run.test.mjs'])
  assert.deepEqual(advanced.next.wave.map(ticket => ticket.ticketId).sort(),
    ['V3-06', 'V3-07'])
  assert.equal(advanced.next.requiresApproval, false)
  assert.equal(advanced.next.createWorktrees, true)
  assert.equal(advanced.state.tickets['V3-01'], 'verified')

  const final = advancePlan(plan, advanced.state, phaseReport({
    phaseId: 'B',
    tickets: [
      { ticketId: 'V3-06', status: 'verified' },
      { ticketId: 'V3-07', status: 'verified' },
    ],
  }))
  assert.equal(final.ok, true)
  assert.equal(final.phaseStatus, 'completed')
  assert.equal(final.next.complete, true)
  assert.deepEqual(final.next.unsuccessful, [])
  assert.deepEqual(final.next.wave, [])

  const tooLong = advancePlan(plan, createPlanState(plan), phaseReport({
    estimatedReportTokens: 601,
  }))
  assert.equal(tooLong.ok, false)
  assert.equal(tooLong.code, 'report_too_long')
  const unknownPhase = advancePlan(plan, createPlanState(plan), phaseReport({ phaseId: 'Z' }))
  assert.equal(unknownPhase.ok, false)
  assert.equal(unknownPhase.code, 'unknown_phase')
  const mismatch = advancePlan(plan, createPlanState(plan), phaseReport({
    tickets: [{ ticketId: 'V3-06', status: 'verified' }],
  }))
  assert.equal(mismatch.ok, false)
  assert.equal(mismatch.code, 'phase_ticket_mismatch')
})

test('A13 · stop, permesso negato, budget e conflitto fermano il piano', () => {
  const plan = validatePlan(planJson())
  const state = createPlanState(plan)
  assert.deepEqual([...PLAN_REAL_BLOCK_CODES],
    ['stop', 'permission_denied', 'budget_exhausted', 'conflict'])
  for (const code of PLAN_REAL_BLOCK_CODES) {
    const blocked = nextWave(plan, state, { blocks: [{ code }] })
    assert.equal(blocked.ok, false)
    assert.equal(blocked.code, 'plan_blocked')
    assert.equal(blocked.stopReason, code)
    assert.equal(blocked.requiresApproval, false)
    assert.deepEqual(blocked.wave, [])
    assert.equal(blocked.autonomyMode, 'full-until-blocked')
  }
  const softBlock = nextWave(plan, state, { blocks: [{ code: 'note' }] })
  assert.equal(softBlock.ok, true)
  assert.deepEqual(softBlock.wave.map(ticket => ticket.ticketId), ['V3-01'])

  const budget = advancePlan(plan, state, phaseReport({
    status: 'blocked',
    tickets: [{ ticketId: 'V3-01', status: 'blocked' }],
    openBlocks: [{ code: 'budget_exhausted', ticketId: 'V3-01' }],
  }))
  assert.equal(budget.ok, true)
  assert.equal(budget.state.blocks[0].code, 'budget_exhausted')
  assert.equal(budget.next.ok, false)
  assert.equal(budget.next.stopReason, 'budget_exhausted')

  const stopped = advancePlan(plan, state, phaseReport({
    status: 'blocked',
    tickets: [{ ticketId: 'V3-01', status: 'running' }],
    openBlocks: [{ code: 'stop' }],
  }))
  assert.equal(stopped.state.blocks.some(block => block.code === 'stop'), true)
  assert.equal(stopped.next.stopReason, 'stop')
})

test('A13 · dipendenze in esecuzione e blocchi definitivi', () => {
  const plan = validatePlan(planJson())
  const state = createPlanState(plan)
  state.tickets['V3-01'] = 'running'
  const waiting = nextWave(plan, state)
  assert.equal(waiting.ok, true)
  assert.equal(waiting.waiting, true)
  assert.deepEqual(waiting.wave, [])
  assert.deepEqual(waiting.running, ['V3-01'])
  state.tickets['V3-01'] = 'failed'
  const deadlock = nextWave(plan, state)
  assert.equal(deadlock.ok, false)
  assert.equal(deadlock.code, 'plan_deadlock')
  assert.deepEqual(deadlock.blockedTickets, [
    { ticketId: 'V3-06', blockedBy: ['V3-01'] },
    { ticketId: 'V3-07', blockedBy: ['V3-01'] },
  ])
  expectCode(() => nextWave(plan, {
    schemaVersion: 1, planId: 'other_plan', tickets: {}, blocks: [],
  }), 'PLAN_STATE_MISMATCH')
  expectCode(() => nextWave(plan, {
    schemaVersion: 1, planId: plan.planId, tickets: { V3_99: 'pending' }, blocks: [],
  }), 'PLAN_STATE_INVALID')
})

test('V3-06 · CLI validate, import, next e advance con --compact', t => {
  const cwd = tempCwd(t)
  const plan = planJson()
  fs.writeFileSync(planPathFor(cwd, plan.planId), JSON.stringify(plan, null, 2))

  const validated = runPlanRunCli(['validate', plan.planId], { cwd, env: {} })
  assert.equal(validated.ok, true)
  assert.equal(validated.planId, plan.planId)
  assert.equal(validated.plan.tickets.length, 3)
  assert.deepEqual(runPlanRunCli(['validate', plan.planId, '--compact'], { cwd, env: {} }), {
    ok: true,
    planId: plan.planId,
    phases: 2,
    tickets: 3,
    parallelConflicts: 0,
  })
  expectCode(() => runPlanRunCli(['validate', 'plan_missing'], { cwd, env: {} }),
    'PLAN_NOT_FOUND')
  expectCode(() => runPlanRunCli(['validate', plan.planId, '--bogus'], { cwd, env: {} }),
    'PLAN_INVALID_FIELD')
  expectCode(() => runPlanRunCli(['frobnicate'], { cwd, env: {} }), 'PLAN_INVALID_FIELD')

  const markdown = [
    'planId: plan_cli_md',
    '',
    '| ID | Fase | Dipende da | File | Prove di uscita |',
    '|---|---|---|---|---|',
    '| V3-01 | A | — | `P/a.mjs` | Uno |',
    '| V3-02 | B | V3-01 | `P/b.mjs` | Due |',
  ].join('\n')
  const imported = runPlanRunCli([
    'import', '--format=markdown', `--input=${markdown}`, '--plan-id=plan_cli_md', '--write',
  ], { cwd, env: {} })
  assert.equal(imported.ok, true)
  assert.equal(imported.written, true)
  const reimported = runPlanRunCli([
    'import', '--format=markdown', `--input=${markdown}`, '--plan-id=plan_cli_md', '--write',
  ], { cwd, env: {} })
  assert.equal(reimported.written, false)
  assert.equal(reimported.existing, true)
  const fromDisk = runPlanRunCli(['validate', 'plan_cli_md'], { cwd, env: {} })
  assert.equal(fromDisk.plan.planId, 'plan_cli_md')

  const next = runPlanRunCli(['next', plan.planId], { cwd, env: {} })
  assert.equal(next.ok, true)
  assert.deepEqual(next.wave.map(ticket => ticket.ticketId), ['V3-01'])
  const compactNext = runPlanRunCli(['next', plan.planId, '--compact'], { cwd, env: {} })
  assert.deepEqual(compactNext.wave, ['V3-01'])
  assert.equal(compactNext.delegationMode, 'flat-fallback')
  assert.equal(compactNext.requiresApproval, false)
  assert.equal(compactNext.stopReason, null)

  const reportJson = JSON.stringify(phaseReport())
  const advanced = runPlanRunCli([
    'advance', plan.planId, `--report=${reportJson}`, '--write-state',
  ], { cwd, env: {} })
  assert.equal(advanced.ok, true)
  assert.deepEqual(advanced.next.wave.map(ticket => ticket.ticketId).sort(),
    ['V3-06', 'V3-07'])
  assert.ok(advanced.statePath)
  const stateFile = JSON.parse(fs.readFileSync(advanced.statePath, 'utf8'))
  assert.equal(stateFile.tickets['V3-01'], 'verified')

  const compactAdvance = runPlanRunCli([
    'advance', plan.planId, `--report=${reportJson}`,
    `--state-file=${advanced.statePath}`, '--compact',
  ], { cwd, env: {} })
  assert.equal(compactAdvance.ok, true)
  assert.deepEqual(compactAdvance.applied, ['V3-01'])
  assert.equal(compactAdvance.requiresApproval, false)
  assert.equal(compactAdvance.stopReason, null)
  assert.deepEqual(compactAdvance.next.wave.sort(), ['V3-06', 'V3-07'])

  const blockedState = {
    schemaVersion: 1,
    planId: plan.planId,
    tickets: {},
    blocks: [{ code: 'stop' }],
  }
  const blocked = runPlanRunCli([
    'next', plan.planId, `--state=${JSON.stringify(blockedState)}`, '--compact',
  ], { cwd, env: {} })
  assert.equal(blocked.ok, false)
  assert.equal(blocked.code, 'plan_blocked')
  assert.equal(blocked.stopReason, 'stop')

  const help = runPlanRunCli(['help'], { cwd, env: {} })
  assert.ok(Array.isArray(help.help))
  assert.ok(help.help.length > 0)
})
