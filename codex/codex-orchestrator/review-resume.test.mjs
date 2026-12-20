import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { catalog } from './plugins/codex-orchestrator/engine.mjs'

const cli = fileURLToPath(new URL('./plugins/codex-orchestrator/cli.mjs', import.meta.url))
const usage = { kind:'measured', tokens:300, cost:1, currency:'EUR' }

function sandbox(t) {
  const temp = mkdtempSync(join(tmpdir(), 'review-resume-'))
  t.after(() => rmSync(temp, { recursive:true, force:true }))
  const home = join(temp, 'home'), cwd = join(temp, 'A')
  mkdirSync(cwd)
  const env = { ...process.env, CODEX_HOME:home, CODEX_THREAD_ID:'resume-test',
    CODEX_ORCHESTRATOR_SENSITIVE:'0', CODEX_ORCHESTRATOR_WORKER:'0', CODEX_AGENT_ID:'',
    CODEX_ORCHESTRATOR_AVAILABLE:JSON.stringify(catalog) }
  function call(args, body, fail) {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd, env, input:body === undefined ? '' : JSON.stringify(body), encoding:'utf8'
    })
    if (fail) {
      assert.equal(result.status, 1, result.stdout)
      assert.match(result.stderr, fail)
      return
    }
    assert.equal(result.status, 0, args.join(' ') + ' ' + result.stderr)
    return JSON.parse(result.stdout)
  }
  const run = (...args) => call(['review-loop', ...args])
  let state
  function send(type, extra = {}, fail) {
    const result = call(['review-loop', 'submit', 'demo'], {
      type, expectedRev:state.campaignRev, commandId:'c' + state.campaignRev, ...extra
    }, fail)
    if (result && !result.replayed && result.snapshot) state = result.snapshot
    return result
  }
  function control(action, id, reason) {
    const result = run(action, 'demo', String(state.campaignRev), id, ...(reason ? [reason] : []))
    state = result.snapshot
    return result
  }
  return { call, run, send, control, get state() { return state }, set state(next) { state = next } }
}

test('aumenti di budget solo autorizzati, persistiti senza azzerare contatori o storico', t => {
  const box = sandbox(t)
  const { call, run, send, control } = box
  call(['set', 'project', 'reviewLoop.budget.maxTokens', '1000'])
  box.state = run('start', 'demo', '--criteria=AC').snapshot
  const initial = box.state
  assert.equal(initial.settings.budget.maxTokens, 1000)
  const runId = randomUUID()
  const link = { runId, unitId:'U', phase:'development', round:0, fixPass:0, findingIds:[] }
  send('run_linked', link)
  send('worker_reserved', { ...link, reservationId:'dev', estimate:usage })
  send('worker_finished', { runId, reservationId:'dev', usage, outcome:'delivered', workerThread:'developer' })
  const evidence = JSON.stringify({
    workerStarts:box.state.workerStarts,
    round:box.state.round,
    fixPass:box.state.fixPass,
    startedAt:box.state.startedAt,
    runs:box.state.runs,
    charges:box.state.charges
  })
  assert.equal(box.state.workerStarts, 1)

  control('pause', 'pause-1', 'budget-check')
  call(['set', 'project', 'reviewLoop.budget.maxTokens', '2000'])
  const denied = run('resume', 'demo', String(box.state.campaignRev), 'resume-denied')
  box.state = denied.snapshot
  assert.equal(box.state.settings.budget.maxTokens, 1000)
  assert.deepEqual(denied.budgetReductions, [{
    field:'budget.maxTokens', requested:2000, effective:1000,
    reason:'budget_increase_requires_authorization'
  }])
  assert.equal(JSON.stringify({
    workerStarts:box.state.workerStarts,
    round:box.state.round,
    fixPass:box.state.fixPass,
    startedAt:box.state.startedAt,
    runs:box.state.runs,
    charges:box.state.charges
  }), evidence)

  control('pause', 'pause-2')
  const resumeRev = box.state.campaignRev
  const authorized = run('resume', 'demo', String(resumeRev), 'resume-authorized',
    '--authorize-increase=budget.maxTokens')
  box.state = authorized.snapshot
  assert.equal(box.state.settings.budget.maxTokens, 2000)
  assert.deepEqual(authorized.budgetReductions, [])
  assert.deepEqual(authorized.event.budgetAuthorization, ['budget.maxTokens'])
  assert.equal(authorized.event.settings.budget.maxTokens, 2000)
  const replay = run('resume', 'demo', String(resumeRev), 'resume-authorized')
  assert.equal(replay.replayed, true)
  assert.equal(replay.snapshot.settings.budget.maxTokens, 2000)

  control('pause', 'pause-3')
  call(['set', 'project', 'reviewLoop.budget.maxTokens', '1000'])
  const tightened = run('resume', 'demo', String(box.state.campaignRev), 'resume-tight')
  box.state = tightened.snapshot
  assert.equal(box.state.settings.budget.maxTokens, 1000)
  assert.deepEqual(tightened.budgetReductions, [])

  control('pause', 'pause-4')
  call(['set', 'project', 'reviewLoop.budget.maxTokens', '1500'])
  const refusedAgain = run('resume', 'demo', String(box.state.campaignRev), 'resume-refused')
  box.state = refusedAgain.snapshot
  assert.equal(box.state.settings.budget.maxTokens, 1000)
  assert.equal(refusedAgain.budgetReductions[0].reason, 'budget_increase_requires_authorization')
  assert.equal(JSON.stringify({
    workerStarts:box.state.workerStarts,
    round:box.state.round,
    fixPass:box.state.fixPass,
    startedAt:box.state.startedAt,
    runs:box.state.runs,
    charges:box.state.charges
  }), evidence)

  control('pause', 'pause-5')
  const forgedSettings = {
    ...box.state.settings,
    budget: { ...box.state.settings.budget, maxTokens:1500 }
  }
  send('resumed', {
    resumeState:box.state.resumeState,
    settings:forgedSettings
  }, /BUDGET_CHANGE_NOT_AUTHORIZED/)
  assert.equal(box.state.settings.budget.maxTokens, 1000)
  assert.equal(run('status', 'demo').snapshot.settings.budget.maxTokens, 1000)
  assert.equal(run('status', 'demo').budgetReductions[0].reason, 'budget_increase_requires_authorization')
})
