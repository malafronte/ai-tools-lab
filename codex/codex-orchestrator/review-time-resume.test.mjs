import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { catalog } from './plugins/codex-orchestrator/engine.mjs'
import { resolveReviewConfig } from './plugins/codex-orchestrator/review/config.mjs'
import { nextActions, reduceCampaign } from './plugins/codex-orchestrator/review/engine.mjs'
import { readCampaign, submitCommand } from './plugins/codex-orchestrator/review/store.mjs'

const cli = fileURLToPath(new URL('./plugins/codex-orchestrator/cli.mjs', import.meta.url))
const routes = [3, 5, 6, 7].map(level => ({ provider: 'p', model: 'm', effort: 'e' + level, level }))
const usage = { kind: 'measured', tokens: 10, cost: 0.1, currency: 'EUR' }
const startAt = '2026-01-01T10:00:00Z'
const expiredAt = '2026-01-01T15:44:00Z'

function engineSandbox(t, options = {}) {
  const temp = mkdtempSync(join(tmpdir(), 'review-time-engine-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const home = join(temp, 'home')
  const store = { home, projectKey: 'A', campaignId: 'C', reduceCampaign }
  const log = []
  let s = null
  function send(type, extra = {}, at = startAt) {
    const expectedRev = s?.campaignRev ?? 0
    const command = {
      type, schemaVersion: 1, campaignId: 'C', commandId: 'c' + expectedRev, expectedRev, ...extra
    }
    const result = reduceCampaign(s, structuredClone(command), at)
    s = result.snapshot
    log.push({ command: structuredClone(command), at })
    return result
  }
  function replay() {
    for (const { command, at } of log)
      submitCommand({ ...store, command: structuredClone(command), at })
    const loaded = readCampaign(store)
    assert.deepEqual(loaded.snapshot, s)
    const last = log.at(-1)
    const again = submitCommand({ ...store, command: structuredClone(last.command), at: last.at })
    assert.equal(again.replayed, true)
    assert.deepEqual(again.snapshot, s)
    assert.equal(readCampaign({ ...store, projectKey: 'B' }).snapshot, null)
  }
  const { effective: settings, origins } = resolveReviewConfig({}, {}, {
    enabled: true, autoFix: true, maxRounds: 6, maxFixPasses: 5, ...options
  })
  send('campaign_started', {
    audit: false, settings, origins, routes, available: routes,
    baseline: resolveReviewConfig({}, {}).effective, criterionIds: ['AC'], policyRef: 'policy'
  })
  return { send, replay, get s() { return s } }
}

const raised = (s, maxMinutes) => ({
  ...structuredClone(s.settings),
  budget: { ...structuredClone(s.settings.budget), maxMinutes }
})

test('engine: a tempo scaduto applica solo l’aumento autorizzato, preserva baseline e replay', t => {
  const h = engineSandbox(t)
  h.send('paused', { reason: 'time_budget_exhausted' }, startAt)
  const baseline = structuredClone(h.s.baseline)
  const before = structuredClone(h.s)
  const command = {
    resumeState: 'working',
    settings: raised(h.s, 480),
    budgetAuthorization: ['budget.maxMinutes']
  }
  const resumed = h.send('resumed', command, expiredAt)
  assert.equal(resumed.snapshot.state, 'working')
  assert.equal(resumed.snapshot.settings.budget.maxMinutes, 480)
  assert.deepEqual(resumed.snapshot.baseline, baseline)
  assert.equal(resumed.snapshot.baseline.budget.maxMinutes, 120)
  assert.equal(resumed.snapshot.budget.allowed, true)
  for (const key of ['workerStarts', 'round', 'fixPass', 'reviewRetries', 'runs', 'charges'])
    assert.deepEqual(resumed.snapshot[key], before[key])
  assert.deepEqual(nextActions(resumed.snapshot), [{ type: 'snapshot_sealed' }])

  const written = h.send('snapshot_sealed', { version: 'v1' }, '2026-01-01T15:45:00Z')
  assert.equal(written.snapshot.state, 'testing')
  assert.equal(written.snapshot.settings.budget.maxMinutes, 480)
  assert.deepEqual(written.snapshot.baseline, baseline)
  h.replay()
})

test('engine: senza consenso, campo errato o soglia insufficiente rifiutano senza mutare lo stato', t => {
  const h = engineSandbox(t)
  h.send('paused', { reason: 'time_budget_exhausted' }, startAt)
  const before = structuredClone(h.s)
  const attempt = extra => assert.throws(() => h.send('resumed', {
    resumeState: 'working', settings: raised(h.s, 480), ...extra
  }, expiredAt))

  attempt({})
  attempt({ budgetAuthorization: ['budget.maxTokens'] })
  attempt({ settings: raised(h.s, 300), budgetAuthorization: ['budget.maxMinutes'] })
  attempt({ settings: raised(h.s, 120), budgetAuthorization: ['budget.maxMinutes'] })
  assert.deepEqual(h.s, before)
})

test('engine: l’aumento temporale non elude token né limite di avvii', t => {
  const tokens = engineSandbox(t)
  tokens.send('budget_updated', {
    usage: { kind: 'measured', tokens: 300001, cost: null, currency: null }
  }, startAt)
  tokens.send('paused', { reason: 'time_budget_exhausted' }, startAt)
  assert.throws(() => tokens.send('resumed', {
    resumeState: 'working', settings: raised(tokens.s, 480),
    budgetAuthorization: ['budget.maxMinutes']
  }, expiredAt), { code: 'insufficient_budget' })
  assert.equal(tokens.s.state, 'paused')
  assert.equal(tokens.s.settings.budget.maxMinutes, 120)

  const starts = engineSandbox(t, { maxWorkerStarts: 1, independentReviewer: false })
  const link = {
    runId: 'dev', unitId: 'u', phase: 'development',
    round: 0, fixPass: 0, findingIds: []
  }
  starts.send('run_linked', link, startAt)
  starts.send('worker_reserved', { ...link, reservationId: 'res-dev', estimate: usage }, startAt)
  starts.send('worker_finished', {
    runId: 'dev', reservationId: 'res-dev', usage, outcome: 'delivered', workerThread: 'developer'
  }, startAt)
  starts.send('paused', { reason: 'time_budget_exhausted' }, startAt)
  assert.throws(() => starts.send('resumed', {
    resumeState: 'working', settings: raised(starts.s, 480),
    budgetAuthorization: ['budget.maxMinutes']
  }, expiredAt), { code: 'worker_start_limit' })
  assert.equal(starts.s.state, 'paused')
  assert.equal(starts.s.settings.budget.maxMinutes, 120)
})

function cliSandbox(t) {
  const temp = mkdtempSync(join(tmpdir(), 'review-time-cli-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const home = join(temp, 'home'), cwd = join(temp, 'A')
  mkdirSync(cwd, { recursive: true })
  const env = {
    ...process.env,
    CODEX_HOME: home,
    CODEX_THREAD_ID: 'time-resume-test',
    CODEX_ORCHESTRATOR_SENSITIVE: '0',
    CODEX_ORCHESTRATOR_WORKER: '0',
    CODEX_AGENT_ID: '',
    CODEX_ORCHESTRATOR_AVAILABLE: JSON.stringify(catalog)
  }
  function call(args, body, fail) {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd, env, input: body === undefined ? '' : JSON.stringify(body), encoding: 'utf8'
    })
    if (fail) {
      assert.equal(result.status, 1, result.stdout)
      assert.match(result.stderr, fail)
      return
    }
    assert.equal(result.status, 0, args.join(' ') + ' ' + result.stderr)
    return JSON.parse(result.stdout)
  }
  function run(...args) {
    const fail = args.at(-1) instanceof RegExp ? args.pop() : undefined
    return call(['review-loop', ...args], undefined, fail)
  }
  const projectKey = createHash('sha256').update(cwd).digest('hex')
  const eventsFile = (id = 'demo') =>
    join(home, 'orchestrator', 'review-loops', projectKey, id, 'events.jsonl')
  const projectConfig = join(cwd, '.orchestrator', 'config.json')

  function start(id = 'demo', extra = []) {
    return run('start', id, '--criteria=AC', ...extra).snapshot
  }
  function pause(id = 'demo', commandId = 'pause-1') {
    const state = run('status', id).snapshot
    return run('pause', id, String(state.campaignRev), commandId, 'time_budget_exhausted').snapshot
  }
  function age(id = 'demo', minutes = 344) {
    const base = Date.now() - minutes * 60000
    const events = readFileSync(eventsFile(id), 'utf8').trim().split('\n').map(line => JSON.parse(line))
    events.forEach((event, index) => { event.at = new Date(base + index * 1000).toISOString() })
    writeFileSync(eventsFile(id), events.map(event => JSON.stringify(event)).join('\n') + '\n')
  }
  return { call, run, start, pause, age, eventsFile, projectConfig, home, cwd }
}

test('CLI: --max-minutes rifiuta consenso mancante, campo errato, valori invalidi e soglie insufficienti', t => {
  const box = cliSandbox(t)
  box.call(['set', 'project', 'reviewLoop.budget.maxMinutes', '120'])
  box.start()
  const paused = box.pause()
  box.age()
  const rev = String(paused.campaignRev)
  const logBefore = readFileSync(box.eventsFile())
  const configBefore = readFileSync(box.projectConfig)

  box.run('resume', 'demo', rev, 'no-consent', '--max-minutes=480',
    /BUDGET_CHANGE_NOT_AUTHORIZED/)
  box.run('resume', 'demo', rev, 'wrong-consent',
    '--authorize-increase=budget.maxTokens', '--max-minutes=480',
    /BUDGET_CHANGE_NOT_AUTHORIZED/)
  for (const value of ['0', '-1', '1.5', 'abc', 'Infinity', '9007199254740992'])
    box.run('resume', 'demo', rev, 'invalid-' + value,
      '--authorize-increase=budget.maxMinutes', '--max-minutes=' + value,
      /INVALID_MAX_MINUTES/)
  box.run('resume', 'demo', rev, 'not-higher',
    '--authorize-increase=budget.maxMinutes', '--max-minutes=120',
    /MAX_MINUTES_NOT_INCREASED/)
  box.run('resume', 'demo', rev, 'still-expired',
    '--authorize-increase=budget.maxMinutes', '--max-minutes=300',
    /time_budget_exhausted/)
  box.run('next', 'demo', '--max-minutes=480', /INVALID_OPTION/)

  const status = box.run('status', 'demo')
  assert.equal(status.snapshot.state, 'paused')
  assert.equal(status.snapshot.settings.budget.maxMinutes, 120)
  assert.equal(status.snapshot.campaignRev, paused.campaignRev)
  assert.deepEqual(readFileSync(box.eventsFile()), logBefore)
  assert.deepEqual(readFileSync(box.projectConfig), configBefore)
})

test('CLI: ripresa scaduta, replay, next e scrittura successiva preservano solo la nuova soglia', t => {
  const box = cliSandbox(t)
  box.call(['set', 'project', 'reviewLoop.budget.maxMinutes', '120'])
  box.start()
  const paused = box.pause()
  box.start('other')
  box.age()
  const configBefore = readFileSync(box.projectConfig)
  const globalConfig = join(box.home, 'orchestrator', 'config.json')
  const globalBefore = existsSync(globalConfig) ? readFileSync(globalConfig) : null
  const rev = String(paused.campaignRev)

  const resumed = box.run('resume', 'demo', rev, 'raise-time',
    '--authorize-increase=budget.maxMinutes', '--max-minutes=480')
  assert.equal(resumed.replayed, false)
  assert.equal(resumed.snapshot.state, 'working')
  assert.equal(resumed.snapshot.settings.budget.maxMinutes, 480)
  assert.equal(resumed.snapshot.baseline.budget.maxMinutes, 120)
  assert.equal(resumed.event.settings.budget.maxMinutes, 480)
  assert.deepEqual(resumed.event.budgetAuthorization, ['budget.maxMinutes'])
  assert.deepEqual(resumed.budgetReductions, [])
  assert.deepEqual(resumed.actions.map(action => action.type), ['snapshot_sealed'])
  assert.deepEqual(readFileSync(box.projectConfig), configBefore)
  assert.equal(existsSync(globalConfig) ? readFileSync(globalConfig) : null, globalBefore)
  assert.equal(box.call(['status']).reviewLoop.budget.maxMinutes, 120)

  const replay = box.run('resume', 'demo', rev, 'raise-time',
    '--authorize-increase=budget.maxMinutes', '--max-minutes=480')
  assert.equal(replay.replayed, true)
  assert.equal(replay.snapshot.settings.budget.maxMinutes, 480)
  assert.equal(replay.snapshot.baseline.budget.maxMinutes, 120)
  assert.deepEqual(replay.actions, [])

  const next = box.run('next', 'demo')
  assert.equal(next.blockedReason, undefined)
  assert.equal(next.effective.budget.maxMinutes, 480)
  assert.deepEqual(next.budgetReductions, [])
  assert.equal(next.actions[0].type, 'snapshot_sealed')

  const written = box.call(['review-loop', 'submit', 'demo'], {
    type: 'snapshot_sealed',
    expectedRev: resumed.snapshot.campaignRev,
    commandId: 'seal-after-time'
  })
  assert.equal(written.snapshot.state, 'testing')
  assert.equal(written.snapshot.settings.budget.maxMinutes, 480)
  assert.equal(written.snapshot.baseline.budget.maxMinutes, 120)
  assert.equal(box.run('next', 'demo').effective.budget.maxMinutes, 480)
  assert.equal(box.run('status', 'other').snapshot.settings.budget.maxMinutes, 120)
  assert.equal(box.run('next', 'other').effective.budget.maxMinutes, 120)
  assert.deepEqual(readFileSync(box.projectConfig), configBefore)
})

test('CLI: l’aumento temporale autorizzato non supera il tetto token della campagna', t => {
  const box = cliSandbox(t)
  box.call(['set', 'project', 'reviewLoop.budget.maxMinutes', '120'])
  box.start()
  const started = box.run('status', 'demo').snapshot
  box.call(['review-loop', 'submit', 'demo'], {
    type: 'budget_updated',
    expectedRev: started.campaignRev,
    commandId: 'spent-over-token',
    usage: { kind: 'measured', tokens: 300001, cost: null, currency: null }
  })
  const paused = box.pause('demo', 'pause-after-spent')
  box.age()
  const configBefore = readFileSync(box.projectConfig)
  const logBefore = readFileSync(box.eventsFile())

  box.run('resume', 'demo', String(paused.campaignRev), 'raise-over-spent',
    '--authorize-increase=budget.maxMinutes', '--max-minutes=480',
    /insufficient_budget/)
  const status = box.run('status', 'demo')
  assert.equal(status.snapshot.state, 'paused')
  assert.equal(status.snapshot.settings.budget.maxMinutes, 120)
  assert.equal(status.snapshot.settings.budget.maxTokens, 300000)
  assert.deepEqual(readFileSync(box.projectConfig), configBefore)
  assert.deepEqual(readFileSync(box.eventsFile()), logBefore)
})
