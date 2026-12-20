// Helper condiviso delle suite ARL-15 (review-loop.test.mjs e
// review-loop.integration.test.mjs). Usa solo il runtime reale del plugin e
// directory temporanee sintetiche: nessuna sessione, chiave o preferenza
// dell'utente viene letta o modificata.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { catalog } from './plugins/codex-orchestrator/engine.mjs'
import { resolveReviewConfig } from './plugins/codex-orchestrator/review/config.mjs'
import { nextActions, reduceCampaign } from './plugins/codex-orchestrator/review/engine.mjs'
import { createFakeHost } from './plugins/codex-orchestrator/review/contracts.mjs'

export const CLI = fileURLToPath(new URL('./plugins/codex-orchestrator/cli.mjs', import.meta.url))
export const AT = '2026-01-01T10:00:00Z'
export const USAGE = Object.freeze({ kind: 'measured', tokens: 100, cost: 0.01, currency: 'EUR' })
export const ROUTES = Object.freeze([3, 5, 6, 7].map(level =>
  ({ provider: 'qa-provider', model: 'qa-model', effort: 'effort-' + level, level })))

export const coverageFor = (cells = ['AC']) => cells.map(cellId =>
  ({ cellId, status: 'pass', proofRef: 'proof-' + cellId }))

export const findingFor = (findingId, extra = {}) => ({
  findingId, classification: 'first_seen', proofRef: 'proof-' + findingId,
  unitId: 'U1', criterionId: 'AC', severity: 'P1', ...extra
})

/**
 * Riduttore reale in memoria: stessa API dello store (comandi con expectedRev)
 * senza I/O su disco. Utile per matrici e proprietà generative veloci.
 */
export function reducerSandbox(t, {
  settings: overrides = {}, routes = ROUTES, audit = false, at = AT, hosts = 40
} = {}) {
  const host = createFakeHost(Array.from({ length: hosts }, () => ({ outcome: 'delivered', usage: USAGE })))
  const clock = () => (typeof at === 'function' ? at() : at)
  let s = null
  const log = []
  const commands = []

  function send(type, args = {}, options = {}) {
    const expectedRev = s?.campaignRev ?? 0
    const command = {
      type, schemaVersion: 1, campaignId: 'C', commandId: 'c' + expectedRev,
      expectedRev, ...args, ...(options.commandId ? { commandId: options.commandId } : {})
    }
    const before = structuredClone(s)
    const result = reduceCampaign(s, command, options.at ?? clock())
    if (s) assertStrict(before, s)
    assertStrict(result.actions, nextActions(result.snapshot))
    if (result.events.length !== 1) throw new Error('atteso esattamente un evento')
    log.push(command)
    commands.push(result.events[0])
    s = result.snapshot
    return s
  }

  function link(phase, runId, findingIds = [], extra = {}) {
    const body = {
      phase, runId, unitId: 'U1', round: s.round, fixPass: s.fixPass,
      findingIds, ...extra
    }
    send('run_linked', body)
    return body
  }

  function reserve(phase, runId, findingIds = [], extra = {}) {
    const body = {
      phase, runId, unitId: 'U1', round: s.round, fixPass: s.fixPass, findingIds,
      reservationId: runId, estimate: USAGE, ...extra
    }
    const result = send('worker_reserved', body)
    return { runId, reservationId: body.reservationId, result }
  }

  function delegate(phase, runId, findingIds = [], extra = {}) {
    const body = {
      phase, runId, unitId: 'U1', round: s.round, fixPass: s.fixPass, findingIds,
      ...extra
    }
    send('run_linked', body)
    if (phase === 'fix') {
      for (const findingId of findingIds) {
        send('fix_assigned', {
          findingId, runId, beforeVersion: s.version, fixPass: s.fixPass,
          fixAttemptId: runId + '-' + findingId
        })
      }
    }
    const reservation = {
      phase: body.phase, runId: body.runId, unitId: body.unitId, round: body.round,
      fixPass: body.fixPass, findingIds: body.findingIds, reservationId: runId, estimate: USAGE,
      ...(body.fileIds ? { fileIds: body.fileIds } : {}),
      ...(body.route ? { route: body.route } : {})
    }
    if (['development', 'fix'].includes(phase)) reservation.verificationEstimate = USAGE
    send('worker_reserved', reservation)
    const reply = { ...host.delegate(runId), workerThread: extra.workerThread ?? ('thread-' + runId) }
    send('worker_finished', { runId, reservationId: runId, ...reply, ...(extra.reply ?? {}) })
    return { runId, reservationId: runId, workerThread: reply.workerThread }
  }

  function tests(version = 'v1') {
    if (!s.version) send('snapshot_sealed', { version })
    send('tests_completed', { version, round: s.round + 1, proofRef: 'tests' })
  }

  function review(findingIds = [], cells = coverageFor(), extra = {}) {
    tests(s.version ?? extra.version ?? 'v1')
    const round = s.round
    const reviewRunId = extra.reviewRunId ?? ('R' + round)
    const workerThread = extra.workerThread ?? ('reviewer-' + round)
    delegate('review', reviewRunId, [], { workerThread, ...extra.link })
    send('review_submitted', {
      reviewedVersion: s.version, reviewRunId, round, findingIds, coverage: cells
    })
    send('run_closed', { runId: reviewRunId, outcome: 'verified', findingIds: [] })
    return s.version
  }

  function register(findingId, kind = 'first_seen', extra = {}) {
    return send('finding_registered', {
      reviewedVersion: s.version, round: s.round, ...findingFor(findingId, { classification: kind }),
      ...extra
    })
  }

  function triage(findingIds = [], extra = {}) {
    return send('triaged', { reviewedVersion: s.version, findingIds, ...extra })
  }

  function fix(ids, extra = {}) {
    triage(ids, extra)
    const beforeVersion = s.version
    for (const id of ids) delegate('fix', 'F' + s.fixPass + id, [id], extra.link)
    const version = extra.version ?? ('v' + (s.round + 1))
    send('fixes_completed', {
      beforeVersion, version, proofRef: 'fix', regressionProofRef: 'regression'
    })
    return version
  }

  function evaluate(findingId, fromLevel, toLevel = fromLevel, classification = 'verified_fixed', extra = {}) {
    const { reason, sourceRunId = 'F' + s.fixPass + findingId, ...rest } = extra
    const failed = classification === 'unresolved'
    send('finding_evaluated', {
      reviewedVersion: s.version, round: s.round,
      ...findingFor(findingId, { classification }),
      fixPass: s.fixPass, beforeVersion: 'v' + s.fixPass,
      fixAttemptId: sourceRunId + '-' + findingId, sourceRunId,
      reviewRunId: 'R' + s.round,
      decision: { reason: reason ?? (failed ? 'same_test_failed' : 'verified'), fromLevel, toLevel },
      ...rest
    })
    send('run_closed', {
      runId: sourceRunId,
      outcome: failed ? 'review_rejected' : 'verified',
      findingIds: failed ? [findingId] : []
    })
  }

  function accept() {
    triage([])
    const reviewedVersion = s.version
    send('final_checked', { reviewedVersion, passed: true, proofRef: 'final' })
    send('closed', { reviewedVersion, outcome: 'accepted', reason: 'verified' })
    return s
  }

  const { effective, origins: configOrigins, requested, reductions } =
    resolveReviewConfig({}, {}, { enabled: true, ...overrides })
  send('campaign_started', {
    audit, settings: effective, origins: configOrigins, requested,
    routes, available: routes,
    baseline: resolveReviewConfig({}, {}).effective,
    criterionIds: ['AC'], policyRef: 'policy'
  })
  return {
    send, link, reserve, delegate, tests, review, register, triage, fix, evaluate, accept,
    log, commands, settings: effective, requested, reductions,
    get s() { return s }, get next() { return nextActions(s)[0] }
  }
}

function assertStrict(actual, expected) {
  const a = JSON.stringify(actual), b = JSON.stringify(expected)
  if (a !== b) throw new Error('stato mutato durante reduceCampaign')
}

/**
 * CLI reale in sottoprocesso con CODEX_HOME temporanea e progetti A/B.
 */
export function cliSandbox(t, { git = false } = {}) {
  const temp = mkdtempSync(join(tmpdir(), 'arl-cli-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const home = join(temp, 'home')
  const a = join(temp, 'A'), b = join(temp, 'B')
  for (const root of [a, b]) {
    mkdirSync(root, { recursive: true })
    if (git) mkdirSync(join(root, '.git'))
  }
  const baseEnv = {
    ...process.env, CODEX_HOME: home, CODEX_THREAD_ID: 'qa-synthetic',
    CODEX_ORCHESTRATOR_SENSITIVE: '0', CODEX_ORCHESTRATOR_WORKER: '0',
    CODEX_AGENT_ID: '', CODEX_ORCHESTRATOR_AVAILABLE: JSON.stringify(catalog)
  }
  function call(args, { body, cwd = a, env = {}, fail, input } = {}) {
    const result = spawnSync(process.execPath, [CLI, ...args], {
      cwd, env: { ...baseEnv, ...env },
      input: input ?? (body === undefined ? '' : JSON.stringify(body)),
      encoding: 'utf8'
    })
    if (fail !== undefined && fail !== false) {
      if (result.status === 0) throw new Error('atteso errore per ' + args.join(' '))
      const pattern = fail === true ? null : fail
      if (pattern && !pattern.test(result.stderr + result.stdout)) {
        throw new Error('errore inatteso: ' + result.stderr + result.stdout)
      }
      return { status: result.status, stderr: result.stderr, stdout: result.stdout }
    }
    if (result.status !== 0) {
      throw new Error(args.join(' ') + ' → ' + result.stderr + result.stdout)
    }
    return result.stdout.trim() ? JSON.parse(result.stdout) : {}
  }
  const review = (args, options) => call(['review-loop', ...args], options)
  function newCampaign(campaignId, args = [], options = {}) {
    return review(['start', campaignId, '--criteria=AC', ...args], options).snapshot
  }
  function submit(campaignId, state, type, body = {}, options = {}) {
    const result = review(['submit', campaignId], {
      body: { type, expectedRev: state.campaignRev, commandId: 'c' + state.campaignRev, ...body },
      ...options
    })
    return result.snapshot ?? state
  }
  return { temp, home, a, b, call, review, newCampaign, submit, baseEnv }
}
