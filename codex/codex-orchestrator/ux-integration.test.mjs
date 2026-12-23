import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { continuityConfigVersion } from './plugins/codex-orchestrator/ux/continuity.mjs'
import { ResourceCoordinator, probeResource } from './ux-resources.mjs'

const CLI = fileURLToPath(new URL('./plugins/codex-orchestrator/cli.mjs', import.meta.url))
const FLASH = 'deepseek/deepseek-v4.1-flash'
const ASTRA = { provider: 'openai', model: 'gpt-6.3-astra', effort: 'medium' }
const SOL = { provider: 'openai', model: 'gpt-6.4-sol', effort: 'high' }
const EXTERNAL_SUPERVISOR = 'opencode-go/deepseek-v4.1-flash'

function cleanEnv(profile) {
  const env = {}
  for (const key of [
    'PATH', 'Path', 'PATHEXT', 'SystemRoot', 'WINDIR', 'ComSpec', 'OS',
    'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'LANG', 'LC_ALL',
  ]) {
    if (process.env[key] !== undefined) env[key] = process.env[key]
  }
  return {
    ...env,
    CODEX_HOME: profile.codexHome,
    CODEX_THREAD_ID: profile.threadId,
    HOME: profile.home,
    USERPROFILE: profile.home,
    TEMP: profile.tmp,
    TMP: profile.tmp,
    TMPDIR: profile.tmp,
  }
}

function sandbox(t, { threadId = 'synthetic-integration-thread' } = {}) {
  const base = fs.mkdtempSync(join(os.tmpdir(), 'cxo-integration-'))
  const project = join(base, 'project')
  const codexHome = join(base, 'codex-home')
  const home = join(base, 'home')
  const tmp = join(base, 'tmp')
  for (const dir of [project, join(project, '.git'), codexHome, home, tmp]) {
    fs.mkdirSync(dir, { recursive: true })
  }
  const profile = { base, project, codexHome, home, tmp, threadId }
  t.after(() => {
    try {
      fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 25 })
    } catch {}
  })
  const invoke = (args, { input, env = {}, threadId: override } = {}) => {
    const selectedEnv = cleanEnv({ ...profile, threadId: override ?? profile.threadId })
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete selectedEnv[key]
      else selectedEnv[key] = value
    }
    return spawnSync(process.execPath, [CLI, ...args], {
      cwd: project,
      env: selectedEnv,
      input: input === undefined ? undefined : typeof input === 'string' ? input : JSON.stringify(input),
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
    })
  }
  const ok = (args, options) => {
    const result = invoke(args, options)
    assert.equal(result.status, 0, result.stderr || result.stdout || `exit ${result.status}`)
    return JSON.parse(result.stdout)
  }
  const fail = (args, pattern, options) => {
    const result = invoke(args, options)
    assert.notEqual(result.status, 0, `atteso errore per ${args.join(' ')}`)
    assert.match(result.stderr || result.stdout, pattern)
    return result
  }
  const hook = (payload, options) => ok(['hook'], {
    ...options,
    input: payload,
  })
  return { ...profile, invoke, ok, fail, hook }
}

function policyDecisionJson(value) {
  return JSON.stringify(value)
}

test('UX-12 · trust e policy effettiva su plan, review e revoca prevalente', t => {
  const box = sandbox(t)
  box.ok(['setup', 'apply', 'project', 'daily'])
  const trust0 = box.ok(['trust', 'status'])
  // Campi storici invariati per retrocompatibilità; il riepilogo badge v3
  // aggiunge righe, badge e testo leggibile.
  assert.deepEqual({
    global: trust0.global, project: trust0.project,
    source: trust0.source, effective: trust0.effective,
  }, {
    global: null, project: null, source: 'default', effective: ['openai'],
  })
  assert.equal(trust0.schemaVersion, 1)
  assert.ok(trust0.rows.some(row => row.target === 'openai'))
  assert.match(trust0.text, /Fiducia/)
  assert.ok(box.ok(['trust', 'project', 'set', 'opencode-go']).effective.includes('opencode-go'))
  assert.ok(box.ok(['trust', 'project', 'reset']).effective.includes('openai'))

  const externalPlan = box.ok(['plan', 'develop', 'simple', 'public', 'low', 'coding'])
  assert.equal(externalPlan.routes[0].model, FLASH)
  assert.equal(box.ok(['policy', 'status']).decisions.deny, 0)

  box.fail(
    ['policy', 'allow', 'project', policyDecisionJson({
      kind: 'supervisor-context', model: EXTERNAL_SUPERVISOR, role: 'supervisor',
    })],
    /contextApproved/,
  )
  const denied = box.ok(['policy', 'deny', 'project', policyDecisionJson({
    kind: 'policy-block', model: FLASH, role: 'worker',
  })])
  assert.equal(denied.replayed, false)
  assert.equal(box.ok(['policy', 'status']).decisions.deny, 1)
  box.fail(['plan', 'develop', 'simple', 'public', 'low', 'coding'],
    /Delega sospesa|non autorizzato/i)

  const revoked = box.ok(['policy', 'revoke', 'global', policyDecisionJson({
    provider: 'deepseek',
  })])
  assert.equal(revoked.revocationCount, 1)
  box.ok(['policy', 'allow', 'project', policyDecisionJson({
    kind: 'sensitive-data', model: FLASH, role: 'worker', risk: 2,
  })])
  const status = box.ok(['policy', 'status'])
  assert.equal(status.decisions.allow, 1)
  assert.equal(status.revocations, 1)
  // Il diniego e la revoca prevalgono anche sul consenso esatto aggiunto dopo.
  box.fail(['plan', 'develop', 'simple', 'public', 'low', 'coding'],
    /Delega sospesa|non autorizzato|Policy/i)
  box.fail(['review-loop', 'plan', 'demo', '--criteria=AC',
    '--available=' + JSON.stringify({
      'gpt-6.3-astra': ['medium'],
      [FLASH]: ['low', 'high', 'max'],
    })], /Delega sospesa|non autorizzato|MODEL_UNAVAILABLE|Policy/i)
})

test('UX-12 · consenso esatto al supervisore esterno e revoca', t => {
  const box = sandbox(t)
  box.ok(['setup', 'apply', 'project', 'external-only-go'])
  box.fail(['plan', 'develop', 'simple', 'public', 'low', 'coding'], /Consenso/)
  const granted = box.ok(['supervisor', 'approve', EXTERNAL_SUPERVISOR, '--allow-context'])
  assert.equal(granted.contextApproved, true)
  const policy = box.ok(['policy', 'status'])
  assert.equal(policy.decisions.allow, 1)
  assert.equal(box.ok(['plan', 'develop', 'simple', 'public', 'low', 'coding']).routes[0].model,
    'opencode-go/deepseek-v4.1-flash')

  assert.deepEqual(box.ok(['supervisor', 'revoke']), { revoked: true })
  box.fail(['plan', 'develop', 'simple', 'public', 'low', 'coding'], /Policy|Consenso/i)
  assert.equal(box.ok(['policy', 'status']).revocations, 1)
  // Una nuova decisione allow non annulla la revoca append-only.
  box.ok(['supervisor', 'approve', EXTERNAL_SUPERVISOR, '--allow-context'])
  box.fail(['plan', 'develop', 'simple', 'public', 'low', 'coding'], /Policy|Consenso/i)
})

test('UX-02/UX-12 · avvisi identità deduplicati fra hook e CLI, blocco dei casi non verificati', t => {
  const box = sandbox(t)
  box.ok(['setup', 'apply', 'project', 'daily'])
  const configFile = join(box.project, '.orchestrator', 'config.json')
  const cfgObj = JSON.parse(fs.readFileSync(configFile, 'utf8'))
  cfgObj.profiles = { ...cfgObj.profiles, Adaptive: { ...cfgObj.profiles?.Adaptive, supervisor: { model: 'gpt-6.3-astra', effort: 'medium' } } }
  fs.writeFileSync(configFile, JSON.stringify(cfgObj, null, 2) + '\n')
  const configBefore = fs.readFileSync(configFile, 'utf8')

  const initial = box.ok(['status'])
  assert.equal(initial.identity.status, 'unknown')
  assert.equal(initial.identity.observedKnown, false)
  assert.equal(initial.identity.blocked, false)
  assert.equal(initial.identity.warning.code, 'IDENTITY_UNKNOWN')

  const divergent = box.hook({
    hook_event_name: 'UserPromptSubmit',
    session_id: 'synthetic-integration-thread',
    turn_id: 'turn-1',
    prompt: 'testo sintetico non memorizzato',
    provider: 'openai',
    model: 'gpt-6.4-sol',
    reasoning_effort: 'high',
  })
  const context = divergent.hookSpecificOutput?.additionalContext ?? ''
  assert.match(context, /openai\/gpt-6\.4-sol/)
  assert.match(context, /gpt-6\.3-astra/)
  assert.match(context, /setup salvato resta invariato/)
  assert.deepEqual(box.hook({
    hook_event_name: 'UserPromptSubmit',
    session_id: 'synthetic-integration-thread',
    turn_id: 'turn-2',
    prompt: 'altro testo sintetico',
    provider: 'openai',
    model: 'gpt-6.4-sol',
    reasoning_effort: 'high',
  }), {})

  const seen = box.ok(['status'])
  assert.equal(seen.identity.status, 'divergent')
  assert.equal(seen.identity.observedKnown, true)
  assert.equal(seen.identity.emit, false)
  assert.equal(seen.identity.configVersion, seen.smart.configVersion)
  assert.equal(seen.identity.policy.allowed, true)
  assert.equal(seen.identity.blocked, false)
  assert.equal(seen.identity.effective.model, 'gpt-6.4-sol')
  assert.equal(seen.identity.warning.message, context.split('\n')[0])

  const external = box.hook({
    hook_event_name: 'UserPromptSubmit',
    session_id: 'synthetic-integration-thread',
    turn_id: 'turn-3',
    prompt: 'testo sintetico',
    provider: 'deepseek',
    model: 'deepseek-v4.1-flash',
    reasoning_effort: 'high',
  })
  assert.match(external.hookSpecificOutput?.additionalContext ?? '',
    /deepseek\/deepseek-v4\.1-flash/)
  assert.match(external.hookSpecificOutput?.additionalContext ?? '',
    /non autorizzato/i)

  const blocked = box.ok(['status'])
  assert.equal(blocked.identity.status, 'divergent')
  assert.equal(blocked.identity.policy.allowed, false)
  assert.equal(blocked.identity.blocked, true)
  box.fail(['start', 'develop', 'simple', 'public', 'low'], /supervisore osservato|non autorizzato/i)

  const compatible = box.ok(['plan', 'develop', 'simple', 'public', 'low',
    '--chat-provider=openai', '--chat-model=gpt-6.4-sol', '--chat-effort=high'])
  assert.equal(compatible.identity.status, 'divergent')
  assert.equal(compatible.identity.policy.allowed, true)
  const started = box.ok(['start', 'develop', 'simple', 'public', 'low',
    '--chat-provider=openai', '--chat-model=gpt-6.4-sol', '--chat-effort=high'])
  assert.equal(started.identity.status, 'divergent')
  assert.equal(fs.readFileSync(configFile, 'utf8'), configBefore)

  box.fail(['status', '--chat-model=gpt-6.4-sol', '--chat-effort=high'], /--chat-provider/)
  box.fail(['status', '--chat-provider=deepseek',
    '--chat-model=opencode-go/deepseek-v4.1-flash', '--chat-effort=high'], /non coincide/)

  const partial = box.hook({
    hook_event_name: 'UserPromptSubmit',
    session_id: 'synthetic-partial-thread',
    turn_id: 'turn-p1',
    prompt: 'testo sintetico',
    model: 'gpt-6.3-astra',
  })
  assert.match(partial.hookSpecificOutput?.additionalContext ?? '', /non verificata/i)
  const identityDir = join(box.codexHome, 'orchestrator', 'ux-identity', 'v1')
  const identityFile = fs.readdirSync(identityDir).find(name => name.endsWith('.json'))
  assert.match(identityFile, /^project_[a-f0-9]{32}\.json$/)
  const stored = fs.readFileSync(join(identityDir, identityFile), 'utf8')
  assert.doesNotMatch(stored, /testo sintetico|turn-1|prompt/)
})

test('UX-07 · eventi H1, consegna riconciliata, applicazione e stop dopo revoca', t => {
  const box = sandbox(t)
  box.ok(['setup', 'apply', 'project', 'openai-only'])
  const run = box.ok(['start', 'develop', 'simple', 'public', 'low'])
  const id = run.run
  const helped = box.ok(['event', id, '0', 'help', 'H1',
    '--reason=permissions', '--blocking=true', '--worker-thread=worker-synthetic-1'])
  assert.equal(helped.pending, 'H1')
  assert.equal(helped.corrections, 0)
  assert.equal(helped.assistance.recorded, true)
  let assistance = box.ok(['assistance', 'status', id])
  assert.equal(assistance.state.requests.H1.request.reason, 'permissions')
  assert.equal(assistance.state.requests.H1.request.blocking, true)
  assert.equal(assistance.state.requests.H1.status, 'requested')
  assert.match(assistance.state.requests.H1.request.requesterRef, /^worker_/)

  const replied = box.ok(['event', id, '1', 'reply', 'H1'])
  assert.equal(replied.action, 'resume')
  assert.equal(replied.corrections, 0)
  assistance = box.ok(['assistance', 'status', id])
  assert.equal(assistance.state.requests.H1.reply.reason, 'permissions')
  assert.equal(assistance.state.requests.H1.reply.action, 'resume')

  const planned = box.ok(['assistance', 'delivery', id, 'H1',
    '--worker-active', '--recipient=worker-ref-1'])
  assert.deepEqual(
    { dispatch: planned.dispatch, channel: planned.channel, spawn: planned.spawn },
    { dispatch: true, channel: 'send_message', spawn: false },
  )
  box.ok(['assistance', 'delivery-attempt', id, 'H1',
    '--channel=send_message', '--recipient=worker-ref-1'])
  const uncertain = box.ok(['assistance', 'delivery', id, 'H1',
    '--worker-active', '--recipient=worker-ref-1'])
  assert.equal(uncertain.dispatch, false)
  assert.equal(uncertain.code, 'RECONCILE_DELIVERY')
  box.ok(['assistance', 'delivery-result', id, 'H1',
    '--attempt=1', '--state=confirmed'])
  const delivered = box.ok(['assistance', 'delivery', id, 'H1',
    '--worker-active', '--recipient=worker-ref-1'])
  assert.equal(delivered.code, 'ALREADY_DELIVERED')
  box.ok(['assistance', 'application', id, 'H1', '--state=verified'])
  assistance = box.ok(['assistance', 'status', id])
  assert.equal(assistance.state.requests.H1.status, 'applied_verified')

  const verified = box.ok(['event', id, '2', 'verified'])
  assert.equal(verified.action, 'verified')
  assistance = box.ok(['assistance', 'status', id])
  assert.equal(assistance.state.runOutcome.outcome, 'verified')
  box.fail(['event', id, '3', 'help', 'H2', '--reason=non_valido'],
    /Motivo assistenza non valido/)

  const other = box.ok(['start', 'develop', 'simple', 'public', 'low'])
  box.ok(['policy', 'revoke', 'global', policyDecisionJson({ provider: 'openai' })])
  const stopped = box.ok(['event', other.run, '0', 'stop'])
  assert.equal(stopped.action, 'blocked')
  const stopState = box.ok(['assistance', 'status', other.run])
  assert.equal(stopState.state.control.state, 'stopped')
  assert.equal(stopState.state.control.terminal, true)
})

test('UX-04/UX-05 · servizio setup collegato alla CLI con sintassi storica preservata', t => {
  const box = sandbox(t)
  const legacyList = box.ok(['setup', 'list'])
  assert.ok(Array.isArray(legacyList) && legacyList.some(item => item.name === 'daily'))
  const verified = box.ok(['setup', 'verify'])
  assert.equal(verified.setup, 'openai-only')
  assert.ok(box.ok(['setup', 'presets']).presets.length > 0)
  assert.match(box.ok(['setup', 'help']).usage, /setup prepare/)

  const patch = { profiles: { Adaptive: { parallel: 2 } } }
  const preview = box.ok(['setup', 'prepare', '--scope=project',
    '--patch=' + JSON.stringify(patch)])
  assert.equal(preview.writes, false)
  const applied = box.ok(['setup', 'apply', '--scope=project',
    '--patch=' + JSON.stringify(patch),
    '--fingerprint=' + preview.fingerprint, '--confirm'])
  assert.equal(applied.changed, true)
  assert.equal(box.ok(['status']).parallel, 2)
  assert.equal(box.ok(['setup', 'backups', '--scope=project']).length, 1)
  const exported = box.ok(['setup', 'export', '--scope=project'])
  assert.equal(exported.operation, 'export')
  assert.equal(exported.preset.kind, 'cxo-setup-preset')
})

function continuityDraft() {
  return {
    projectKey: 'project_synthetic_placeholder',
    risk: 0,
    objective: { category: 'coding', summaryRef: 'goal_synthetic_1' },
    supervisor: {
      configured: ASTRA,
      effective: ASTRA,
      source: 'configured',
      preference: null,
      warningKey: null,
    },
    source: {
      configVersion: 'placeholder',
      policyRevision: { global: 0, project: null },
      assistanceRevision: 'assist_empty',
      resourceRevision: null,
    },
    activities: [
      { activityId: 'act_1', kind: 'task', status: 'active', logicalRef: 'task_ref' },
    ],
    files: [
      { logicalPath: 'src/synthetic.mjs', sha256: 'a'.repeat(64), state: 'modified' },
    ],
    proofs: [
      { proofId: 'proof_1', kind: 'test', digest: 'b'.repeat(64), verified: true },
    ],
    runs: [
      {
        runId: 'run_1',
        status: 'paused',
        action: 'guide',
        counters: { rev: 3, attempt: 1, corrections: 1, help: 1, spawns: 2, round: 1 },
        limits: {
          maxRounds: 2, maxCorrections: 1, maxAttempts: 2,
          maxEvents: 8, maxSpawns: 4, timeLimit: 120,
        },
        consumption: { tokens: 321, cost: { currency: 'EUR', amountMinor: 45 } },
        pendingHelpId: 'H1',
        workerRef: 'worker_1',
      },
    ],
    campaigns: [
      { campaignId: 'campaign_1', status: 'paused', round: 1, reviewId: 'review_1' },
    ],
    reviews: [
      { reviewId: 'review_1', status: 'pending', round: 1, verdict: null },
    ],
    workers: [
      {
        workerRef: 'worker_1',
        runId: 'run_1',
        state: 'active',
        space: '.orchestrator/sandbox/run_1/worker_1',
        ownership: { ownerRef: 'chat_old_1', state: 'owned', proofId: null },
      },
    ],
    pendingHelp: [
      {
        runId: 'run_1', helpId: 'H1', status: 'requested',
        deliveryState: null, deliveryAttempt: 0, replyRecorded: false,
      },
    ],
    resources: [
      {
        resourceKey: 'resource_1', kind: 'path', operation: 'write', state: 'unknown',
        reservation: 'owner', reservationRef: 'res_1', workerRef: 'worker_1',
      },
    ],
    budgets: {
      tokensUsed: 321,
      cost: { currency: 'EUR', amountMinor: 45 },
      limits: { maxTokens: 1000, maxCost: { currency: 'EUR', amountMinor: 200 } },
    },
    limits: {
      maxRounds: 2, maxCorrections: 1, maxAttempts: 2,
      maxEvents: 8, maxSpawns: 4, timeLimit: 120,
    },
    recipient: null,
  }
}

test('UX-08 · continuità e preferenze collegate alla CLI con revisioni coerenti', t => {
  const box = sandbox(t)
  const status = box.ok(['status'])
  const created = box.ok(['continuity', 'create', '--input=' + JSON.stringify({
    draft: continuityDraft(),
    expiresAt: '2099-12-21T12:00:00.000Z',
  })])
  assert.match(created.resumeCode, /^cxo_resume_/)
  assert.equal(created.snapshot.source.configVersion, continuityConfigVersion(status))
  assert.equal(created.snapshot.supervisor.effective.provider, 'openai')

  const chatFlags = [
    '--chat-provider=openai', '--chat-model=gpt-6.3-astra', '--chat-effort=medium',
  ]
  const preview = box.ok(['continuity', 'preview', created.resumeCode,
    '--chat-ref=chat_new_1', ...chatFlags])
  assert.equal(preview.ok, true)
  assert.equal(preview.canClaim, true)
  assert.equal(preview.status, 'prepared')

  const claimed = box.ok(['continuity', 'claim', created.resumeCode,
    '--chat-ref=chat_new_1', ...chatFlags, '--event-id=claim_cli_1'])
  assert.equal(claimed.claimed, true)
  assert.equal(claimed.status, 'claimed')
  box.fail(['continuity', 'claim', created.resumeCode,
    '--chat-ref=chat_other_1', ...chatFlags], /destinatario|OWNER_CONFLICT|acquisito/i)

  const state = box.ok(['continuity', 'status'])
  assert.ok(state.snapshots.total >= 1)
  assert.ok(state.codes.used >= 1)

  const route = JSON.stringify(SOL)
  const preference = box.ok(['continuity', 'preference', 'set',
    '--mode=session', '--route=' + route,
    '--chat-ref=chat_pref_1', '--expires-at=2099-12-21T12:00:00.000Z'])
  assert.equal(preference.appliedToApp, false)
  const resolved = box.ok(['continuity', 'preference', 'resolve',
    '--chat-ref=chat_pref_1'])
  assert.equal(resolved.resolution.route.model, 'gpt-6.4-sol')
  const revoked = box.ok(['continuity', 'preference', 'revoke',
    '--preference-id=' + preference.preferenceId])
  assert.equal(revoked.requiresIdentityRecheck, true)

  const opened = box.ok(['continuity', 'segment', 'open',
    '--route=' + route, '--segment-id=seg_cli_1'])
  assert.equal(opened.segment.segmentId, 'seg_cli_1')
  const closed = box.ok(['continuity', 'segment', 'close', 'seg_cli_1',
    '--tokens=12', '--cost=' + JSON.stringify({ currency: 'EUR', amountMinor: 5 })])
  assert.equal(closed.segment.tokens, 12)
})

test('UX-08/UX-12 · scadenza, H1 con prova risorsa, riconciliazione, consenso e solo OpenAI', async t => {
  const box = sandbox(t)
  const chatFlags = [
    '--chat-provider=openai', '--chat-model=gpt-6.3-astra', '--chat-effort=medium',
  ]
  const openaiStatus = box.ok(['status'])
  assert.equal(openaiStatus.mode, 'openai-only')
  assert.deepEqual(openaiStatus.externalModels, [])
  assert.ok(box.ok(['plan', 'develop', 'simple', 'public', 'low'])
    .routes.every(route => !route.model.includes('/')))

  // Scadenza: lo snapshot preparato non è più acquisibile dopo la scadenza.
  const expiring = box.ok(['continuity', 'create',
    '--now=2026-12-21T10:00:00.000Z',
    '--expires-at=2026-12-21T10:05:00.000Z',
    '--input=' + JSON.stringify({ draft: continuityDraft() })])
  const expired = box.ok(['continuity', 'preview', expiring.resumeCode,
    '--chat-ref=chat_expired_1', ...chatFlags,
    '--now=2026-12-21T10:06:00.000Z'])
  assert.equal(expired.ok, false)
  assert.equal(expired.code, 'CONTINUITY_EXPIRED')
  const swept = box.ok(['continuity', 'expire', '--now=2026-12-21T10:06:00.000Z'])
  assert.ok(swept.expiredIds.includes(expiring.snapshotId))

  // Prova risorsa sintetica dentro il progetto, senza Router o provider esterni.
  const coordinator = new ResourceCoordinator({ root: box.project, runId: 'run-a32-proof' })
  const proof = await probeResource(coordinator, {
    schemaVersion: 1,
    resource: { kind: 'path', path: '.' },
    operation: 'write',
    purpose: 'a32-integration-proof',
    risk: 0,
    session: 'synthetic-a32-session',
    version: '2.14.0',
    policy: { revision: 'policy-a32' },
    environment: { id: 'synthetic-node', capabilities: {} },
  })
  assert.equal(proof.executed, true)
  assert.equal(proof.probe.status, 'passed')
  assert.equal(proof.route, 'internal')

  // H1 registrata nello store assistenza del progetto.
  const run = box.ok(['start', 'develop', 'simple', 'public', 'low'])
  const helped = box.ok(['event', run.run, '0', 'help', 'H1',
    '--reason=permissions', '--blocking=true'])
  assert.equal(helped.pending, 'H1')
  box.ok(['assistance', 'control', run.run, '--control=pause'])

  const draft = continuityDraft()
  draft.runs = [{
    ...draft.runs[0],
    runId: run.run,
    status: 'paused',
    pendingHelpId: 'H1',
    workerRef: 'worker_a32',
  }]
  draft.pendingHelp = [{
    runId: run.run,
    helpId: 'H1',
    status: 'requested',
    deliveryState: null,
    deliveryAttempt: 0,
    replyRecorded: false,
  }]
  draft.workers = [{
    workerRef: 'worker_a32',
    runId: run.run,
    state: 'active',
    space: '.orchestrator/sandbox/run-a32/worker_a32',
    ownership: { ownerRef: 'chat_old_1', state: 'owned', proofId: null },
  }]
  draft.resources = [{
    resourceKey: 'resource_a32',
    kind: 'path',
    operation: 'write',
    state: 'available',
    reservation: 'owner',
    reservationRef: 'res_a32',
    workerRef: 'worker_a32',
  }]
  const created = box.ok(['continuity', 'create',
    '--resource-revision=res_a32_1',
    '--input=' + JSON.stringify({
      draft,
      expiresAt: '2099-12-21T12:00:00.000Z',
    })])
  const resumeArgs = [
    '--chat-ref=chat_new_a32', ...chatFlags, '--resource-revision=res_a32_1',
  ]
  const preview = box.ok(['continuity', 'preview', created.resumeCode, ...resumeArgs])
  assert.equal(preview.ok, true)
  assert.equal(preview.canClaim, true)
  assert.equal(preview.pendingHelp[0].helpId, 'H1')
  const claimed = box.ok(['continuity', 'claim', created.resumeCode,
    ...resumeArgs, '--event-id=claim_a32_1'])
  assert.equal(claimed.claimed, true)

  const observedAt = new Date().toISOString()
  const reconciled = box.ok(['continuity', 'reconcile', created.snapshotId,
    '--resource-revision=res_a32_1',
    '--input=' + JSON.stringify({
      owner: {
        recipientRef: 'chat_new_a32',
        chatRef: 'chat_new_a32',
        identity: { status: 'observed', ...ASTRA },
      },
      workerEvidence: [{
        workerRef: 'worker_a32',
        reachable: false,
        released: true,
        releaseProof: {
          proofId: 'proof_release_1',
          source: 'resource-coordinator',
          observedAt,
        },
        checkedAt: observedAt,
      }],
      timeResume: [{
        runId: run.run,
        authorized: true,
        field: 'time',
        timeLimit: 180,
      }],
      eventId: 'reconcile_a32_1',
    })])
  assert.equal(reconciled.ok, true)
  assert.equal(reconciled.status, 'reconciled')
  assert.equal(reconciled.reconciliation.pendingHelp[0].helpId, 'H1')
  assert.equal(reconciled.reconciliation.timeResumed[0].timeLimit, 180)

  // Consenso: una revoca puntuale del supervisore impedisce la ripresa.
  const consentSnapshot = box.ok(['continuity', 'create',
    '--input=' + JSON.stringify({
      draft: continuityDraft(),
      expiresAt: '2099-12-21T12:00:00.000Z',
    })])
  assert.equal(box.ok(['continuity', 'preview', consentSnapshot.resumeCode,
    '--chat-ref=chat_policy_1', ...chatFlags]).ok, true)
  box.ok(['policy', 'deny', 'project', policyDecisionJson({
    kind: 'policy-block', provider: 'openai', role: 'supervisor',
  })])
  const blocked = box.ok(['continuity', 'preview', consentSnapshot.resumeCode,
    '--chat-ref=chat_policy_1', ...chatFlags])
  assert.equal(blocked.ok, false)
  assert.equal(blocked.code, 'POLICY_DENIED')
})

test('A32 · percorso CLI Flash First con livello personalizzato, risorsa, H1, cambio chat, ripresa e analytics', async t => {
  const box = sandbox(t)
  box.ok(['setup', 'apply', 'project', 'flash-first'])
  const initial = box.ok(['status'])
  assert.equal(initial.mode, 'hybrid')
  assert.equal(initial.flashWorkersOnly, true)
  assert.ok(initial.externalModels.includes(FLASH))

  // Personalizzazione esplicita di un livello del preset Flash First.
  box.ok(['set', 'project', 'profiles.Adaptive.levels.2.externalEffort', 'max'])
  const supCfgFile = join(box.project, '.orchestrator', 'config.json')
  const supCfg = JSON.parse(fs.readFileSync(supCfgFile, 'utf8'))
  supCfg.profiles = { ...supCfg.profiles, Adaptive: { ...supCfg.profiles?.Adaptive, supervisor: { model: 'gpt-6.3-astra', effort: 'medium' } } }
  fs.writeFileSync(supCfgFile, JSON.stringify(supCfg, null, 2) + '\n')
  const customized = box.ok(['show'])
  assert.equal(customized.profiles.Adaptive.levels[2].externalEffort, 'max')
  const planned = box.ok(['plan', 'develop', 'simple', 'public', 'low', 'coding'])
  assert.equal(planned.routes[0].model, FLASH)

  // Divergenza compatibile con la policy, deduplicata e senza modificare il setup.
  const configFile = join(box.project, '.orchestrator', 'config.json')
  const configBefore = fs.readFileSync(configFile, 'utf8')
  const warning = box.hook({
    hook_event_name: 'UserPromptSubmit',
    session_id: 'synthetic-integration-thread',
    turn_id: 'a32-turn-1',
    prompt: 'testo sintetico',
    provider: 'openai',
    model: 'gpt-6.4-sol',
    reasoning_effort: 'high',
  })
  assert.match(warning.hookSpecificOutput?.additionalContext ?? '', /gpt-6\.4-sol/)
  const divergent = box.ok(['status'])
  assert.equal(divergent.identity.status, 'divergent')
  assert.equal(divergent.identity.emit, false)
  assert.equal(divergent.identity.configVersion, divergent.smart.configVersion)
  assert.equal(divergent.identity.policy.allowed, true)
  assert.equal(fs.readFileSync(configFile, 'utf8'), configBefore)

  // Prova risorsa condivisa sintetica: area interna, nessuna richiesta esterna.
  const fixturesDir = join(box.project, 'fixtures')
  fs.mkdirSync(fixturesDir, { recursive: true })
  const coordinator = new ResourceCoordinator({ root: box.project, runId: 'run-a32-flash' })
  const proof = await probeResource(coordinator, {
    schemaVersion: 1,
    resource: { kind: 'path', path: 'fixtures' },
    operation: 'write',
    purpose: 'a32-flash-resource',
    risk: 0,
    session: 'synthetic-a32-flash',
    version: '2.14.0',
    policy: { revision: 'policy-a32-flash' },
    environment: { id: 'synthetic-node', capabilities: {} },
  })
  assert.equal(proof.executed, true)
  assert.equal(proof.probe.status, 'passed')
  assert.equal(proof.route, 'internal')

  // H1 sul run Flash First, con pausa per la ripresa tra chat.
  const run = box.ok(['start', 'develop', 'simple', 'public', 'low', 'coding'])
  assert.equal(run.current.model, FLASH)
  const helped = box.ok(['event', run.run, '0', 'help', 'H1',
    '--reason=permissions', '--blocking=true'])
  assert.equal(helped.pending, 'H1')
  box.ok(['assistance', 'control', run.run, '--control=pause'])

  const draft = continuityDraft()
  draft.runs = [{
    ...draft.runs[0],
    runId: run.run,
    status: 'paused',
    pendingHelpId: 'H1',
    workerRef: 'worker_a32_flash',
  }]
  draft.pendingHelp = [{
    runId: run.run,
    helpId: 'H1',
    status: 'requested',
    deliveryState: null,
    deliveryAttempt: 0,
    replyRecorded: false,
  }]
  draft.workers = [{
    workerRef: 'worker_a32_flash',
    runId: run.run,
    state: 'active',
    space: '.orchestrator/sandbox/run-a32-flash/worker_a32_flash',
    ownership: { ownerRef: 'chat_old_flash', state: 'owned', proofId: null },
  }]
  draft.resources = [{
    resourceKey: 'resource_a32_flash',
    kind: 'path',
    operation: 'write',
    state: 'available',
    reservation: 'owner',
    reservationRef: 'res_a32_flash',
    workerRef: 'worker_a32_flash',
  }]
  const chatFlags = [
    '--chat-provider=openai', '--chat-model=gpt-6.3-astra', '--chat-effort=medium',
  ]
  const created = box.ok(['continuity', 'create',
    '--resource-revision=res_a32_flash_1',
    '--input=' + JSON.stringify({
      draft,
      expiresAt: '2099-12-21T12:00:00.000Z',
    })])
  const resumeArgs = [
    '--chat-ref=chat_new_flash', ...chatFlags, '--resource-revision=res_a32_flash_1',
  ]
  const preview = box.ok(['continuity', 'preview', created.resumeCode, ...resumeArgs])
  assert.equal(preview.ok, true)
  assert.equal(preview.canClaim, true)
  const claimed = box.ok(['continuity', 'claim', created.resumeCode,
    ...resumeArgs, '--event-id=claim_a32_flash_1'])
  assert.equal(claimed.claimed, true)
  assert.equal(claimed.recovered, false)
  const observedAt = new Date().toISOString()
  const reconciled = box.ok(['continuity', 'reconcile', created.snapshotId,
    '--resource-revision=res_a32_flash_1',
    '--input=' + JSON.stringify({
      owner: {
        recipientRef: 'chat_new_flash',
        chatRef: 'chat_new_flash',
        identity: { status: 'observed', ...ASTRA },
      },
      workerEvidence: [{
        workerRef: 'worker_a32_flash',
        reachable: false,
        released: true,
        releaseProof: {
          proofId: 'proof_release_flash_1',
          source: 'resource-coordinator',
          observedAt,
        },
        checkedAt: observedAt,
      }],
      timeResume: [{
        runId: run.run,
        authorized: true,
        field: 'time',
        timeLimit: 180,
      }],
      eventId: 'reconcile_a32_flash_1',
    })])
  assert.equal(reconciled.ok, true)
  assert.equal(reconciled.status, 'reconciled')
  assert.equal(reconciled.reconciliation.pendingHelp[0].helpId, 'H1')
  assert.equal(reconciled.reconciliation.timeResumed[0].timeLimit, 180)

  // Dopo la presa in carico nella nuova chat: risposta, consegna e verifica reali.
  box.ok(['assistance', 'control', run.run, '--control=resume_time'])
  const replied = box.ok(['event', run.run, '1', 'reply', 'H1'])
  assert.equal(replied.action, 'resume')
  box.ok(['assistance', 'delivery-attempt', run.run, 'H1',
    '--channel=send_message', '--recipient=worker_a32_flash'])
  box.ok(['assistance', 'delivery-result', run.run, 'H1',
    '--attempt=1', '--state=confirmed'])
  box.ok(['assistance', 'application', run.run, 'H1', '--state=verified'])
  const verified = box.ok(['event', run.run, '2', 'verified'])
  assert.equal(verified.action, 'verified')

  // Verifica aggregata in analytics tramite CLI, senza database condivisi.
  const synced = box.ok(['analytics', 'assistance', 'sync', '--json'])
  assert.equal(synced.skipped, false)
  assert.ok(synced.assistance.inserted >= 1)
  assert.ok(synced.continuity.snapshots.inserted >= 1)
  const analytics = box.ok(['analytics', 'assistance', 'summary', '--json'])
  assert.ok(analytics.summary.requests.H1 >= 1)
  assert.ok(analytics.summary.replies.H1 >= 1)
  assert.ok(analytics.summary.deliveries.confirmed >= 1)
  const cliHelp = box.ok(['help'])
  assert.ok(cliHelp.some(line => line.includes('analytics --help')))
  assert.ok(cliHelp.some(line => line.includes('smart') && line.includes('assistance')))
  const analyticsHelp = box.ok(['analytics', '--help'])
  assert.ok(analyticsHelp.commands.some(line => line.includes('analytics assistance')))
})

