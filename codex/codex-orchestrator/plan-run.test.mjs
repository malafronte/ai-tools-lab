import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'

import { defaultConfig } from './plugins/codex-orchestrator/config.mjs'
import {
  DELEGATION_MAX_DEPTH,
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

const TASKBOARD_DIR = 'C:\\Users\\genna\\source\\repos\\ai-tools-lab\\multi-agents\\examples\\codex-web-graph'
const TASKBOARD_JSON = join(TASKBOARD_DIR, '.orchestrator', 'plans', 'taskboard-v1.json')
const TASKBOARD_MD = join(TASKBOARD_DIR, '04-TICKET.md')

function makeCwd(t) {
  const root = fs.mkdtempSync(join(os.tmpdir(), 'cxo-v4-plan-run-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  fs.mkdirSync(join(root, '.orchestrator', 'plans'), { recursive: true })
  return root
}

function samplePlan() {
  return {
    schemaVersion: 1,
    planId: 'plan_v4_sample',
    title: 'Piano sintetico v4',
    autonomyMode: 'full-until-blocked',
    useWorktrees: 'auto',
    phases: [
      {
        phaseId: 'phase-1',
        tickets: [
          { ticketId: 'T-01', title: 'Base dati e modello', role: 'develop', complexity: 'medium', dependsOn: [], files: ['src/model.mjs'] },
        ],
      },
      {
        phaseId: 'phase-2',
        tickets: [
          { ticketId: 'T-02', title: 'Endpoint API', dependsOn: ['T-01'], parallelGroup: 'wave-2', files: ['src/api.mjs'] },
          { ticketId: 'T-03', title: 'Documentazione API', dependsOn: ['T-01'], parallelGroup: 'wave-2', files: ['README.md'] },
        ],
      },
    ],
  }
}

test('validazione DAG, cicli, dipendenze sconosciute e conflitti paralleli', () => {
  const valid = validatePlan(samplePlan())
  assert.equal(valid.tickets.length, 3)
  assert.deepEqual(valid.parallelConflicts, [])

  const badCycle = samplePlan()
  badCycle.phases[0].tickets[0].dependsOn = ['T-02']
  assert.throws(() => validatePlan(badCycle), err => err.code === 'PLAN_CYCLE')

  const badDep = samplePlan()
  badDep.phases[0].tickets[0].dependsOn = ['T-99']
  assert.throws(() => validatePlan(badDep), err => err.code === 'PLAN_UNKNOWN_DEPENDENCY')

  const overlap = samplePlan()
  overlap.phases[1].tickets[1].files = ['src/api.mjs']
  const validatedOverlap = validatePlan(overlap)
  assert.equal(validatedOverlap.parallelConflicts.length, 1)
})

test('nextWave arricchisce ticket e phase-coordinator con recommendedRoute (depth 2 / flat-fallback depth 1)', () => {
  const plan = validatePlan(samplePlan())
  const state = createPlanState(plan)
  const hybrid = defaultConfig('hybrid')

  const flat = nextWave(plan, state, { config: hybrid })
  assert.equal(flat.delegation.delegationMode, 'flat-fallback')
  assert.equal(flat.delegation.maxDepth, 1)
  assert.equal(flat.delegation.recommendedRoute, undefined)
  assert.equal(flat.wave.length, 1)
  assert.equal(flat.wave[0].role, 'develop')
  assert.equal(flat.wave[0].recommendedRoute.model, 'deepseek/deepseek-v4.1-flash')
  assert.equal(flat.wave[0].recommendedRoute.forkTurns, 'none')

  const coord = nextWave(plan, state, {
    config: hybrid,
    capabilities: { multiAgentV2: true, coordinatorCanSpawn: true },
  })
  assert.equal(coord.delegation.delegationMode, 'phase-coordinator')
  assert.equal(coord.delegation.maxDepth, 2)
  assert.equal(DELEGATION_MAX_DEPTH['phase-coordinator'], 2)
  assert.equal(coord.delegation.recommendedRoute.role, 'coordinator')
  assert.equal(coord.delegation.recommendedRoute.model, 'deepseek/deepseek-v4.1-flash')

  assert.equal(detectDelegationMode({ multiAgentV2: false }).maxDepth, 1)
})

test('advancePlan valida phase-report e sblocca ondata parallela', () => {
  const plan = validatePlan(samplePlan())
  const state = createPlanState(plan)
  const report = {
    schemaVersion: 1,
    phaseId: 'phase-1',
    status: 'completed',
    delegationMode: 'phase-coordinator',
    tickets: [{ ticketId: 'T-01', status: 'verified' }],
    batchCommands: ['node --test'],
    openBlocks: [],
    estimatedReportTokens: 120,
    coordinator: { ref: 'coord-1', role: 'phase-coordinator', depth: 1, wroteGlobalRegister: false },
  }
  assert.equal(validatePhaseReport(report).ok, true)

  const adv = advancePlan(plan, state, report, {
    config: defaultConfig('openai'),
    capabilities: { multiAgentV2: true, coordinatorCanSpawn: true },
  })
  assert.equal(adv.ok, true)
  assert.equal(adv.next.createWorktrees, true)
  assert.deepEqual(adv.next.wave.map(t => t.ticketId), ['T-02', 'T-03'])
  assert.equal(adv.next.wave[1].role, 'docs')
  assert.equal(adv.next.wave[1].recommendedRoute.tier, 'fast')
})

test('compatibilità reale con codex-web-graph (taskboard-v1.json e 04-TICKET.md)', (t) => {
  assert.equal(fs.existsSync(TASKBOARD_JSON), true)
  assert.equal(fs.existsSync(TASKBOARD_MD), true)

  const rawJson = JSON.parse(fs.readFileSync(TASKBOARD_JSON, 'utf8'))
  const validatedJson = validatePlan(rawJson)
  assert.equal(validatedJson.planId, 'taskboard-v1')
  assert.equal(validatedJson.tickets.length, 5)
  assert.deepEqual(validatedJson.parallelConflicts, [])

  const rawMd = fs.readFileSync(TASKBOARD_MD, 'utf8')
  const importedMd = importPlan(rawMd, { format: 'markdown', planId: 'taskboard-v1', useWorktrees: 'auto' })
  assert.equal(importedMd.tickets.length, 5)

  const cwd = makeCwd(t)
  fs.writeFileSync(planPathFor(cwd, 'taskboard-v1'), fs.readFileSync(TASKBOARD_JSON, 'utf8'))

  const nextCompact = runPlanRunCli(['next', 'taskboard-v1', '--compact'], {
    cwd,
    config: defaultConfig('hybrid'),
  })
  assert.equal(nextCompact.ok, true)
  assert.deepEqual(nextCompact.wave, ['T-01'])
  assert.equal(nextCompact.routes['T-01'].model, 'deepseek/deepseek-v4.1-flash')

  const reportFile = join(cwd, 'phase-1-report.json')
  fs.writeFileSync(reportFile, JSON.stringify({
    schemaVersion: 1,
    phaseId: 'phase-1',
    status: 'completed',
    delegationMode: 'flat-fallback',
    tickets: [{ ticketId: 'T-01', status: 'verified' }],
    batchCommands: ['dotnet test'],
    openBlocks: [],
    estimatedReportTokens: 80,
  }))
  const adv = runPlanRunCli(
    ['advance', 'taskboard-v1', `--report-file=${reportFile}`, '--write-state', '--compact'],
    { cwd, config: defaultConfig('hybrid') },
  )
  assert.equal(adv.ok, true)
  assert.deepEqual(adv.next.wave, ['T-02', 'T-03'])
  assert.equal(adv.next.createWorktrees, true)
  assert.equal(fs.existsSync(adv.statePath), true)

  // Ripresa cross-session da state-file
  const resumed = runPlanRunCli(
    ['next', 'taskboard-v1', `--state-file=${adv.statePath}`, '--compact'],
    { cwd, config: defaultConfig('hybrid') },
  )
  assert.deepEqual(resumed.wave, ['T-02', 'T-03'])
})
