import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { dirname, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { identityWarning, observeIdentity } from './plugins/codex-orchestrator/ux/identity.mjs'
import {
  addPolicyDecisionAdapter,
  readPolicyAdapter,
} from './plugins/codex-orchestrator/ux/policy-cli.mjs'
import { appendAssistanceEvent, loadAssistanceEvents } from './plugins/codex-orchestrator/ux/assistance-store.mjs'
import {
  claimContinuity,
  createSuspendedContinuity,
  evaluateSupervisorPolicy,
  expireContinuity,
  inspectContinuity,
  prepareContinuity,
  reconcileContinuity,
  stopContinuity,
  validateContinuitySnapshot,
} from './plugins/codex-orchestrator/ux/continuity.mjs'
import {
  claimContinuityResumeAdapter,
  closeContinuitySegmentAdapter,
  continuityAdapterStatus,
  continuityConfigVersion,
  continuityProjectKeyFor,
  createContinuityAdapter,
  observeContinuityAdapter,
  openContinuitySegmentAdapter,
  policyConstraintsFromStatus,
  previewContinuityResumeAdapter,
  reconcileContinuityResumeAdapter,
  resolveContinuityPreferenceAdapter,
  revokeContinuityPreferenceAdapter,
  setContinuityPreferenceAdapter,
} from './plugins/codex-orchestrator/ux/continuity-cli.mjs'
import { continuityStorePaths, loadContinuityStore } from './plugins/codex-orchestrator/ux/continuity-store.mjs'

const NOW = '2026-12-21T10:00:00.000Z'
const LATER = '2026-12-21T10:30:00.000Z'
const LATER_2 = '2026-12-21T10:40:00.000Z'
const EXPIRES = '2026-12-21T12:00:00.000Z'
const FAR_EXPIRES = '2099-12-21T12:00:00.000Z'
const PROJECT_KEY = 'project_synthetic_continuity'
const OTHER_PROJECT = 'project_synthetic_continuity_other'
const FLASH_ID = 'deepseek/deepseek-v4.1-flash'

const ASTRA = { provider: 'openai', model: 'gpt-6.3-astra', effort: 'medium' }
const SOL = { provider: 'openai', model: 'gpt-6.2-sol', effort: 'high' }
const FLASH = { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'high' }
const SOURCE = {
  configVersion: 'cfg_synthetic_1',
  policyRevision: { global: 2, project: 1 },
  assistanceRevision: 'assist_empty',
  resourceRevision: null,
}
const NATIVE_CONSTRAINTS = { mode: 'openai-only', providerMode: 'openai-only' }
const EXTERNAL_CONSTRAINTS = {
  mode: 'external-only',
  providerMode: 'external-only',
  allowedModels: [FLASH_ID],
  maxExternalRisk: 1,
}

function expectCode(value, code) {
  assert.throws(value, error => {
    assert.equal(error.code, code)
    return true
  })
}

function tempProfile(t) {
  const root = fs.mkdtempSync(join(os.tmpdir(), 'cxo-ux-continuity-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  const codexHome = join(root, 'codex-home')
  const projectRoot = join(root, 'project')
  const cwd = join(projectRoot, 'work')
  const tmp = join(root, 'tmp')
  for (const dir of [home, codexHome, projectRoot, join(projectRoot, '.git'), cwd, tmp]) {
    fs.mkdirSync(dir, { recursive: true })
  }
  return { root, home, codexHome, projectRoot, cwd, tmp }
}

function testEnv(profile) {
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
    CODEX_THREAD_ID: 'synthetic-continuity-thread',
    HOME: profile.home,
    USERPROFILE: profile.home,
    TEMP: profile.tmp,
    TMP: profile.tmp,
    TMPDIR: profile.tmp,
  }
}

const CLI = fileURLToPath(new URL('./plugins/codex-orchestrator/cli.mjs', import.meta.url))
const LAUNCHER = fileURLToPath(new URL('./start.mjs', import.meta.url))

function runCli(profile, args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd: profile.cwd,
    env: testEnv(profile),
    encoding: 'utf8',
  })
}

function runLauncher(profile, args) {
  return spawnSync(process.execPath, [LAUNCHER, ...args], {
    cwd: profile.cwd,
    env: testEnv(profile),
    encoding: 'utf8',
  })
}

function draft(overrides = {}) {
  return {
    projectKey: PROJECT_KEY,
    risk: 0,
    objective: { category: 'coding', summaryRef: 'goal_synthetic_1' },
    supervisor: {
      configured: ASTRA,
      effective: ASTRA,
      source: 'configured',
      preference: null,
      warningKey: null,
    },
    source: SOURCE,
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
          maxRounds: 2,
          maxCorrections: 1,
          maxAttempts: 2,
          maxEvents: 8,
          maxSpawns: 4,
          timeLimit: 120,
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
        runId: 'run_1',
        helpId: 'H1',
        status: 'requested',
        deliveryState: null,
        deliveryAttempt: 0,
        replyRecorded: false,
      },
    ],
    resources: [
      {
        resourceKey: 'resource_1',
        kind: 'path',
        operation: 'write',
        state: 'unknown',
        reservation: 'owner',
        reservationRef: 'res_1',
        workerRef: 'worker_1',
      },
    ],
    budgets: {
      tokensUsed: 321,
      cost: { currency: 'EUR', amountMinor: 45 },
      limits: { maxTokens: 1000, maxCost: { currency: 'EUR', amountMinor: 200 } },
    },
    limits: {
      maxRounds: 2,
      maxCorrections: 1,
      maxAttempts: 2,
      maxEvents: 8,
      maxSpawns: 4,
      timeLimit: 120,
    },
    recipient: null,
    ...overrides,
  }
}

function purePrepared(overrides = {}, snapshotId = 'rsm_synthetic_lifecycle') {
  const suspended = createSuspendedContinuity({
    snapshotId,
    projectKey: PROJECT_KEY,
    draft: draft(overrides),
    now: NOW,
  })
  const prepared = prepareContinuity(suspended, { expiresAt: EXPIRES, now: NOW })
  return { suspended, prepared: prepared.state }
}

function pureClaimed(overrides = {}) {
  const { suspended, prepared } = purePrepared(overrides)
  const claimed = claimContinuity(prepared, {
    now: LATER,
    projectKey: PROJECT_KEY,
    recipientRef: 'chat_new_1',
    chatRef: 'chat_new_1',
    identity: { status: 'observed', ...ASTRA },
    expectedSource: SOURCE,
    eventId: 'claim_synthetic_1',
  })
  return { suspended, prepared, claimed: claimed.state }
}

function helpEvidence(overrides = {}) {
  return {
    helpId: 'H1',
    status: 'requested',
    deliveryState: null,
    deliveryAttempt: 0,
    replyRecorded: false,
    ...overrides,
  }
}

function runEvidence(overrides = {}) {
  return {
    runId: 'run_1',
    state: 'paused',
    terminal: false,
    outcome: null,
    help: [helpEvidence()],
    ...overrides,
  }
}

function ownerInput() {
  return {
    recipientRef: 'chat_new_1',
    chatRef: 'chat_new_1',
    identity: { status: 'observed', ...ASTRA },
  }
}

function releaseEvidence(overrides = {}) {
  return {
    workerRef: 'worker_1',
    reachable: false,
    released: true,
    releaseProof: {
      proofId: 'proof_release_1',
      source: 'host',
      observedAt: LATER,
    },
    checkedAt: LATER,
    ...overrides,
  }
}

function helpRequestEvent({ projectKey = PROJECT_KEY, runId = 'run_1', at = NOW, eventId = 'evt_help_1' } = {}) {
  return {
    schemaVersion: 1,
    eventId,
    projectKey,
    runId,
    helpId: 'H1',
    phase: 'help',
    type: 'help_requested',
    at,
    attempt: 1,
    requesterRef: 'worker_1',
    role: 'worker',
    model: ASTRA.model,
    provider: ASTRA.provider,
    effort: ASTRA.effort,
    reason: 'permissions',
    blocking: true,
    provenance: 'worker',
  }
}

function controlEvent({ projectKey = PROJECT_KEY, runId = 'run_1', at = NOW, eventId = 'evt_control_1', control = 'pause' } = {}) {
  return {
    schemaVersion: 1,
    eventId,
    projectKey,
    runId,
    helpId: null,
    phase: 'control',
    type: 'run_control',
    at,
    control,
    provenance: 'engine',
  }
}

test('UX-08 · A09-A11 identità, avvisi deduplicati e stessa policy nel launcher', t => {
  const base = {
    schemaVersion: 1,
    expected: ASTRA,
    observed: { ...ASTRA, source: 'host', at: NOW, scope: 'chat' },
    chatRef: 'chat_synthetic_1',
    configVersion: 'cfg_1',
    securityState: 'sec_1',
    now: NOW,
  }
  const observed = observeIdentity(base)
  assert.equal(observed.status, 'observed')
  assert.equal(identityWarning(base), null)

  const divergentInput = {
    ...base,
    observed: { ...SOL, source: 'host', at: NOW, scope: 'chat' },
  }
  const divergent = observeIdentity(divergentInput)
  assert.equal(divergent.status, 'divergent')
  const warning = identityWarning(divergentInput)
  assert.equal(warning.code, 'IDENTITY_DIVERGENT')
  assert.equal(warning.key, divergent.warningKey)

  const laterInput = { ...divergentInput, now: LATER }
  assert.equal(observeIdentity(laterInput).warningKey, divergent.warningKey)

  const compatible = evaluateSupervisorPolicy({
    observation: divergent,
    configuredRoute: ASTRA,
    projectKey: PROJECT_KEY,
    constraints: NATIVE_CONSTRAINTS,
    now: NOW,
    requireIdentity: true,
  })
  assert.equal(compatible.allowed, true)

  const effortInput = {
    ...base,
    observed: { ...ASTRA, effort: 'high', source: 'host', at: NOW, scope: 'chat' },
  }
  assert.equal(identityWarning(effortInput).code, 'IDENTITY_DIVERGENT_EFFORT')

  const partialInput = {
    ...base,
    observed: { provider: null, model: ASTRA.model, effort: ASTRA.effort, source: 'host', at: NOW, scope: 'chat' },
  }
  const partial = observeIdentity(partialInput)
  assert.equal(partial.status, 'unknown')
  assert.equal(partial.effective.provider, null)
  const blocked = evaluateSupervisorPolicy({
    observation: partial,
    configuredRoute: ASTRA,
    projectKey: PROJECT_KEY,
    constraints: NATIVE_CONSTRAINTS,
    now: NOW,
    requireIdentity: true,
  })
  assert.equal(blocked.allowed, false)
  assert.equal(blocked.reason, 'IDENTITY_REQUIRED')

  const profile = tempProfile(t)
  const ctx = {
    codexHome: profile.codexHome,
    projectRoot: profile.projectRoot,
    projectKey: PROJECT_KEY,
    policyConstraints: NATIVE_CONSTRAINTS,
    configVersion: 'cfg_launcher_1',
  }
  const dedupeInput = {
    expected: ASTRA,
    observed: { ...SOL, source: 'launcher-argument', at: NOW, scope: 'chat' },
    chatRef: 'chat_synthetic_1',
    configVersion: 'cfg_launcher_1',
    now: NOW,
    persist: true,
  }
  const first = observeContinuityAdapter(ctx, dedupeInput)
  const second = observeContinuityAdapter(ctx, { ...dedupeInput, now: LATER })
  assert.equal(first.emitWarning, true)
  assert.equal(second.emitWarning, false)
  assert.equal(first.warningKey, second.warningKey)

  const declared = runLauncher(profile, ['--preview', 'prova sintetica'])
  assert.equal(declared.status, 0, declared.stderr)
  const declaredJson = JSON.parse(declared.stdout)
  assert.equal(declaredJson.continuity.identity.observation.status, 'unknown')
  assert.match(declaredJson.continuity.identity.warning.message, /Identità/)

  const divergentPreview = runLauncher(profile, [
    '--preview',
    '--chat-provider', 'openai',
    '--chat-model', 'gpt-6.2-sol',
    '--chat-effort', 'high',
    '--chat-ref', 'chat_synthetic_1',
    'prova sintetica',
  ])
  assert.equal(divergentPreview.status, 0, divergentPreview.stderr)
  const divergentJson = JSON.parse(divergentPreview.stdout)
  assert.equal(divergentJson.continuity.identity.observation.status, 'divergent')
  assert.equal(divergentJson.continuity.identity.warning.code, 'IDENTITY_DIVERGENT')
  assert.equal(divergentJson.continuity.policy.allowed, true)
  assert.equal(divergentJson.supervisor.model, 'gpt-6.2-sol')
  assert.equal(divergentJson.options[1], 'gpt-6.2-sol')
  assert.match(divergentJson.options.at(-1), /prova sintetica/)

  const effortPreview = runLauncher(profile, [
    '--preview',
    '--chat-provider', 'openai',
    '--chat-model', 'gpt-6.3-astra',
    '--chat-effort', 'high',
    '--chat-ref', 'chat_synthetic_1',
    'prova sintetica',
  ])
  assert.equal(effortPreview.status, 0, effortPreview.stderr)
  const effortJson = JSON.parse(effortPreview.stdout)
  assert.equal(effortJson.continuity.identity.warning.code, 'IDENTITY_DIVERGENT_EFFORT')
  assert.match(effortJson.toml, /model_reasoning_effort = "high"/)

  const partialPreview = runLauncher(profile, [
    '--preview',
    '--chat-model', 'gpt-6.2-sol',
    '--chat-effort', 'high',
    '--chat-ref', 'chat_synthetic_1',
    'prova sintetica',
  ])
  assert.notEqual(partialPreview.status, 0)
  assert.match(partialPreview.stderr, /IDENTITY_REQUIRED/)

  const conflictPreview = runLauncher(profile, [
    '--preview',
    '--chat-provider', 'openai',
    '--chat-model', 'deepseek/deepseek-v4.1-flash',
    '--chat-effort', 'high',
    'prova sintetica',
  ])
  assert.notEqual(conflictPreview.status, 0)
  assert.match(conflictPreview.stderr, /IDENTITY_INVALID_FIELD/)
  assert.equal(fs.existsSync(join(profile.codexHome, 'codex-orchestrator.config.toml')), false)
})

test('UX-08 · A12 fiducia worker e modalità esternali nella ripresa', t => {
  const profile = tempProfile(t)
  const ctx = {
    codexHome: profile.codexHome,
    projectRoot: profile.projectRoot,
    projectKey: PROJECT_KEY,
    now: NOW,
  }
  addPolicyDecisionAdapter(ctx, 'project', {
    id: 'dec_flash_worker_only',
    effect: 'allow',
    kind: 'model-role',
    model: FLASH_ID,
    role: 'worker',
    projectKey: PROJECT_KEY,
    createdAt: NOW,
    source: 'user',
  }, { now: NOW })
  expectCode(() => addPolicyDecisionAdapter(ctx, 'project', {
    id: 'dec_wrong_project',
    effect: 'allow',
    kind: 'supervisor-context',
    model: FLASH_ID,
    role: 'supervisor',
    projectKey: OTHER_PROJECT,
    contextApproved: true,
    createdAt: NOW,
    source: 'user',
  }, { now: NOW }), 'POLICY_SCOPE_VIOLATION')

  const externalDraft = draft({
    supervisor: {
      configured: FLASH,
      effective: FLASH,
      source: 'configured',
      preference: null,
      warningKey: null,
    },
  })
  const created = createContinuityAdapter(ctx, {
    draft: externalDraft,
    expiresAt: FAR_EXPIRES,
    now: NOW,
    configVersion: 'cfg_external_1',
    policyConstraints: EXTERNAL_CONSTRAINTS,
  })
  const preview = previewContinuityResumeAdapter(ctx, {
    code: created.resumeCode,
    projectKey: PROJECT_KEY,
    recipientRef: 'chat_new_1',
    chatRef: 'chat_new_1',
    observed: { ...FLASH, source: 'host', at: LATER, scope: 'chat' },
    configVersion: 'cfg_external_1',
    policyConstraints: EXTERNAL_CONSTRAINTS,
    now: LATER,
  })
  assert.equal(preview.ok, false)
  assert.equal(preview.code, 'POLICY_DENIED')
  assert.match(preview.message, /Consenso/)

  const nativeDraft = draft({
    supervisor: {
      configured: SOL,
      effective: SOL,
      source: 'configured',
      preference: null,
      warningKey: null,
    },
  })
  const nativeCreated = createContinuityAdapter(ctx, {
    draft: nativeDraft,
    expiresAt: FAR_EXPIRES,
    now: NOW,
    configVersion: 'cfg_external_1',
    policyConstraints: EXTERNAL_CONSTRAINTS,
  })
  const nativePreview = previewContinuityResumeAdapter(ctx, {
    code: nativeCreated.resumeCode,
    projectKey: PROJECT_KEY,
    recipientRef: 'chat_new_1',
    chatRef: 'chat_new_1',
    observed: { ...SOL, source: 'host', at: LATER, scope: 'chat' },
    configVersion: 'cfg_external_1',
    policyConstraints: EXTERNAL_CONSTRAINTS,
    now: LATER,
  })
  assert.equal(nativePreview.ok, false)
  assert.equal(nativePreview.code, 'POLICY_DENIED')
  assert.match(nativePreview.message, /solo esterni|OpenAI/i)
})

test('UX-08 · A13 preferenze per attività, sessione e permanente', t => {
  const profile = tempProfile(t)
  const ctx = {
    codexHome: profile.codexHome,
    projectRoot: profile.projectRoot,
    projectKey: PROJECT_KEY,
    now: NOW,
  }
  const permanent = setContinuityPreferenceAdapter(ctx, {
    mode: 'permanent',
    route: SOL,
    now: NOW,
  })
  assert.equal(permanent.appliedToApp, false)
  assert.deepEqual(permanent.preferences.permanent.route, SOL)

  setContinuityPreferenceAdapter(ctx, {
    mode: 'session',
    route: FLASH,
    projectKey: PROJECT_KEY,
    chatRef: 'chat_new_1',
    preferenceId: 'pref_session_1',
    expiresAt: '2026-12-21T11:00:00.000Z',
    now: NOW,
  })
  const active = resolveContinuityPreferenceAdapter(ctx, {
    projectKey: PROJECT_KEY,
    chatRef: 'chat_new_1',
    now: '2026-12-21T10:15:00.000Z',
  })
  assert.equal(active.resolution.source, 'temporary')
  assert.deepEqual(active.resolution.route, FLASH)
  assert.deepEqual(active.preferences.permanent.route, SOL)
  assert.equal(active.resolution.appliedToApp, false)

  const otherChat = resolveContinuityPreferenceAdapter(ctx, {
    projectKey: PROJECT_KEY,
    chatRef: 'chat_other_1',
    now: '2026-12-21T10:16:00.000Z',
  })
  assert.equal(otherChat.resolution.source, 'permanent')
  assert.deepEqual(otherChat.resolution.route, SOL)
  assert.ok(otherChat.preferences.temporary)

  const expired = resolveContinuityPreferenceAdapter(ctx, {
    projectKey: PROJECT_KEY,
    chatRef: 'chat_new_1',
    now: '2026-12-21T11:00:00.000Z',
  })
  assert.equal(expired.resolution.expired, true)
  assert.equal(expired.resolution.requiresIdentityRecheck, true)
  assert.equal(expired.resolution.source, 'permanent')
  assert.deepEqual(expired.resolution.route, SOL)
  assert.equal(expired.preferences.temporary, null)
  assert.deepEqual(expired.preferences.permanent.route, SOL)

  setContinuityPreferenceAdapter(ctx, {
    mode: 'activity',
    route: FLASH,
    projectKey: PROJECT_KEY,
    chatRef: 'chat_new_1',
    activityRef: 'act_1',
    preferenceId: 'pref_activity_1',
    now: '2026-12-21T11:10:00.000Z',
  })
  const ended = resolveContinuityPreferenceAdapter(ctx, {
    projectKey: PROJECT_KEY,
    chatRef: 'chat_new_1',
    activityRef: 'act_1',
    activityEnded: true,
    now: '2026-12-21T11:20:00.000Z',
  })
  assert.equal(ended.resolution.expired, true)
  assert.equal(ended.resolution.requiresIdentityRecheck, true)
  assert.deepEqual(ended.resolution.route, SOL)
  assert.equal(ended.preferences.temporary, null)

  setContinuityPreferenceAdapter(ctx, {
    mode: 'session',
    route: FLASH,
    projectKey: PROJECT_KEY,
    chatRef: 'chat_new_1',
    preferenceId: 'pref_session_2',
    expiresAt: '2026-12-21T13:00:00.000Z',
    now: '2026-12-21T12:00:00.000Z',
  })
  const revoked = revokeContinuityPreferenceAdapter(ctx, {
    preferenceId: 'pref_session_2',
    now: '2026-12-21T12:15:00.000Z',
  })
  assert.equal(revoked.revoked, true)
  assert.equal(revoked.requiresIdentityRecheck, true)
  assert.equal(revoked.preferences.temporary, null)
  assert.deepEqual(revoked.preferences.permanent.route, SOL)
})

test('UX-08 · A14 e A29 documento sanificato, nessun consenso esportato e attesa identità', t => {
  const profile = tempProfile(t)
  const ctx = {
    codexHome: profile.codexHome,
    projectRoot: profile.projectRoot,
    projectKey: PROJECT_KEY,
    now: NOW,
    policyConstraints: NATIVE_CONSTRAINTS,
    configVersion: 'cfg_sanitized_1',
  }
  expectCode(() => createContinuityAdapter(ctx, {
    draft: { ...draft(), transcript: 'SEGRETO_SINTETICO_TRANSCRIPT' },
    expiresAt: EXPIRES,
    now: NOW,
    configVersion: 'cfg_sanitized_1',
    policyConstraints: NATIVE_CONSTRAINTS,
  }), 'CONTINUITY_UNKNOWN_FIELD')
  expectCode(() => createContinuityAdapter(ctx, {
    draft: draft({
      files: [{ logicalPath: 'C:/segreti/synthetic.txt', sha256: null, state: 'modified' }],
    }),
    expiresAt: EXPIRES,
    now: NOW,
    configVersion: 'cfg_sanitized_1',
    policyConstraints: NATIVE_CONSTRAINTS,
  }), 'CONTINUITY_INVALID_FIELD')
  expectCode(() => createContinuityAdapter(ctx, {
    draft: draft({
      files: [{ logicalPath: '../synthetic.txt', sha256: null, state: 'modified' }],
    }),
    expiresAt: EXPIRES,
    now: NOW,
    configVersion: 'cfg_sanitized_1',
    policyConstraints: NATIVE_CONSTRAINTS,
  }), 'CONTINUITY_INVALID_FIELD')

  const created = createContinuityAdapter(ctx, {
    draft: draft(),
    expiresAt: FAR_EXPIRES,
    now: NOW,
    configVersion: 'cfg_sanitized_1',
    policyConstraints: NATIVE_CONSTRAINTS,
  })
  const documentText = JSON.stringify(created.document)
  assert.match(documentText, /documento-ripresa/)
  assert.match(documentText, /goal_synthetic_1/)
  assert.doesNotMatch(documentText, new RegExp(created.resumeCode))
  assert.doesNotMatch(documentText, /SEGRETO_SINTETICO/)
  assert.doesNotMatch(documentText, /C:\\|\/Users\/|\/home\//)
  assert.equal(created.snapshot.recipient, null)
  assert.equal('resumeCode' in created.snapshot, false)
  assert.equal('consent' in created.snapshot, false)

  const paths = continuityStorePaths({
    codexHome: profile.codexHome,
    projectRoot: profile.projectRoot,
  })
  const storedText = fs.readFileSync(paths.state, 'utf8')
  assert.doesNotMatch(storedText, new RegExp(created.resumeCode))
  assert.doesNotMatch(storedText, /SEGRETO_SINTETICO/)

  const before = loadContinuityStore({
    codexHome: profile.codexHome,
    projectRoot: profile.projectRoot,
  })
  const waiting = previewContinuityResumeAdapter(ctx, {
    code: created.resumeCode,
    projectKey: PROJECT_KEY,
    recipientRef: 'chat_new_1',
    chatRef: 'chat_new_1',
    configVersion: 'cfg_sanitized_1',
    policyConstraints: NATIVE_CONSTRAINTS,
    now: LATER,
  })
  assert.equal(waiting.ok, false)
  assert.equal(waiting.code, 'IDENTITY_REQUIRED')
  assert.match(waiting.action, /identità completa|provider/i)
  const after = loadContinuityStore({
    codexHome: profile.codexHome,
    projectRoot: profile.projectRoot,
  })
  assert.equal(after.revision, before.revision)
  assert.equal(after.snapshots[created.snapshotId].status, 'prepared')
  assert.equal(after.codes[Object.keys(after.codes)[0]].usedAt, null)
  assert.equal(loadAssistanceEvents({
    codexHome: profile.codexHome,
    projectRoot: profile.projectRoot,
    projectKey: PROJECT_KEY,
  }).length, 0)

  const noIdentity = runLauncher(profile, ['--preview', '--require-identity', 'prova sintetica'])
  assert.notEqual(noIdentity.status, 0)
  assert.match(noIdentity.stderr, /IDENTITY_REQUIRED/)
  assert.match(noIdentity.stderr, /--chat-provider/)
  assert.equal(fs.existsSync(join(profile.codexHome, 'codex-orchestrator.config.toml')), false)
})

test('UX-08 · A15 ciclo, manomissione, scadenza, progetto, destinatari e recupero', t => {
  const profile = tempProfile(t)
  const ctx = {
    codexHome: profile.codexHome,
    projectRoot: profile.projectRoot,
    projectKey: PROJECT_KEY,
    now: NOW,
    policyConstraints: NATIVE_CONSTRAINTS,
    configVersion: 'cfg_lifecycle_1',
  }
  const created = createContinuityAdapter(ctx, {
    draft: draft(),
    expiresAt: FAR_EXPIRES,
    now: NOW,
    configVersion: 'cfg_lifecycle_1',
    policyConstraints: NATIVE_CONSTRAINTS,
  })
  const observed = { ...ASTRA, source: 'host', at: LATER, scope: 'chat' }
  const preview = previewContinuityResumeAdapter(ctx, {
    code: created.resumeCode,
    projectKey: PROJECT_KEY,
    recipientRef: 'chat_new_1',
    chatRef: 'chat_new_1',
    observed,
    configVersion: 'cfg_lifecycle_1',
    policyConstraints: NATIVE_CONSTRAINTS,
    now: LATER,
  })
  assert.equal(preview.ok, true)
  assert.equal(preview.canClaim, true)
  assert.equal(preview.status, 'prepared')

  const firstClaim = claimContinuityResumeAdapter(ctx, {
    code: created.resumeCode,
    projectKey: PROJECT_KEY,
    recipientRef: 'chat_new_1',
    chatRef: 'chat_new_1',
    observed,
    configVersion: 'cfg_lifecycle_1',
    policyConstraints: NATIVE_CONSTRAINTS,
    now: LATER,
  })
  assert.equal(firstClaim.claimed, true)
  assert.equal(firstClaim.recovered, false)
  assert.equal(firstClaim.status, 'claimed')

  expectCode(() => claimContinuityResumeAdapter(ctx, {
    code: created.resumeCode,
    projectKey: PROJECT_KEY,
    recipientRef: 'chat_other_1',
    chatRef: 'chat_other_1',
    observed,
    configVersion: 'cfg_lifecycle_1',
    policyConstraints: NATIVE_CONSTRAINTS,
    now: LATER_2,
  }), 'OWNER_CONFLICT')

  const recovered = claimContinuityResumeAdapter(ctx, {
    code: created.resumeCode,
    projectKey: PROJECT_KEY,
    recipientRef: 'chat_new_1',
    chatRef: 'chat_new_1',
    observed,
    configVersion: 'cfg_lifecycle_1',
    policyConstraints: NATIVE_CONSTRAINTS,
    now: LATER_2,
  })
  assert.equal(recovered.claimed, true)
  assert.equal(recovered.recovered, true)

  const wrongProject = previewContinuityResumeAdapter(ctx, {
    code: created.resumeCode,
    projectKey: OTHER_PROJECT,
    recipientRef: 'chat_new_1',
    chatRef: 'chat_new_1',
    observed,
    configVersion: 'cfg_lifecycle_1',
    policyConstraints: NATIVE_CONSTRAINTS,
    now: LATER,
  })
  assert.equal(wrongProject.ok, false)
  assert.equal(wrongProject.code, 'STALE_SNAPSHOT')

  const lifecycle = pureClaimed()
  const lifecyclePrepared = purePrepared()
  assert.equal(lifecycle.suspended.status, 'suspended')
  assert.equal(lifecycle.prepared.status, 'prepared')
  assert.equal(lifecycle.claimed.status, 'claimed')
  const inspected = inspectContinuity(lifecyclePrepared.prepared, {
    now: LATER,
    projectKey: PROJECT_KEY,
    recipientRef: 'chat_new_1',
    chatRef: 'chat_new_1',
    identity: { status: 'observed', ...ASTRA },
    expectedSource: SOURCE,
  })
  assert.equal(inspected.canClaim, true)

  const tampered = structuredClone(lifecyclePrepared.prepared)
  tampered.snapshot.risk = 2
  expectCode(() => inspectContinuity(tampered, {
    now: LATER,
    projectKey: PROJECT_KEY,
    recipientRef: 'chat_new_1',
    chatRef: 'chat_new_1',
    identity: { status: 'observed', ...ASTRA },
    expectedSource: SOURCE,
  }), 'STALE_SNAPSHOT')
  expectCode(() => inspectContinuity(lifecyclePrepared.prepared, {
    now: LATER,
    projectKey: OTHER_PROJECT,
    recipientRef: 'chat_new_1',
    chatRef: 'chat_new_1',
    identity: { status: 'observed', ...ASTRA },
    expectedSource: SOURCE,
  }), 'STALE_SNAPSHOT')

  const twoRecipients = structuredClone(lifecyclePrepared.prepared)
  twoRecipients.snapshot.recipient = [
    { recipientRef: 'chat_a', role: 'supervisor', identity: ASTRA },
    { recipientRef: 'chat_b', role: 'supervisor', identity: ASTRA },
  ]
  expectCode(() => inspectContinuity(twoRecipients, {
    now: LATER,
    projectKey: PROJECT_KEY,
    recipientRef: 'chat_a',
    chatRef: 'chat_a',
    identity: { status: 'observed', ...ASTRA },
    expectedSource: SOURCE,
  }), 'CONTINUITY_INVALID_FIELD')

  const designated = purePrepared({
    recipient: {
      recipientRef: 'chat_designated_1',
      role: 'supervisor',
      identity: ASTRA,
    },
  })
  expectCode(() => claimContinuity(designated.prepared, {
    now: LATER,
    projectKey: PROJECT_KEY,
    recipientRef: 'chat_other_1',
    chatRef: 'chat_other_1',
    identity: { status: 'observed', ...ASTRA },
    expectedSource: SOURCE,
    eventId: 'claim_wrong_recipient',
  }), 'OWNER_CONFLICT')
  const designatedClaim = claimContinuity(designated.prepared, {
    now: LATER,
    projectKey: PROJECT_KEY,
    recipientRef: 'chat_designated_1',
    chatRef: 'chat_designated_1',
    identity: { status: 'observed', ...ASTRA },
    expectedSource: SOURCE,
    eventId: 'claim_designated',
  })
  assert.equal(designatedClaim.claimed, true)
  const designatedReplay = claimContinuity(designatedClaim.state, {
    now: LATER_2,
    projectKey: PROJECT_KEY,
    recipientRef: 'chat_designated_1',
    chatRef: 'chat_designated_1',
    identity: { status: 'observed', ...ASTRA },
    expectedSource: SOURCE,
    eventId: 'claim_designated_retry',
  })
  assert.equal(designatedReplay.recovered, true)
  expectCode(() => claimContinuity(designatedClaim.state, {
    now: LATER_2,
    projectKey: PROJECT_KEY,
    recipientRef: 'chat_second_1',
    chatRef: 'chat_second_1',
    identity: { status: 'observed', ...ASTRA },
    expectedSource: SOURCE,
    eventId: 'claim_second_owner',
  }), 'OWNER_CONFLICT')

  const stopped = stopContinuity(lifecycle.claimed, { now: LATER, reason: 'user' })
  assert.equal(stopped.state.status, 'stopped')
  expectCode(() => claimContinuity(stopped.state, {
    now: LATER_2,
    projectKey: PROJECT_KEY,
    recipientRef: 'chat_new_1',
    chatRef: 'chat_new_1',
    identity: { status: 'observed', ...ASTRA },
    expectedSource: SOURCE,
    eventId: 'claim_after_stop',
  }), 'CONTINUITY_TERMINAL')
  expectCode(() => reconcileContinuity(stopped.state, {
    now: LATER_2,
    owner: ownerInput(),
    workerEvidence: [releaseEvidence()],
    assistanceRuns: [runEvidence()],
    timeResume: [],
    eventId: 'reconcile_after_stop',
  }), 'CONTINUITY_TERMINAL')

  const expiredPure = expireContinuity(lifecyclePrepared.prepared, { now: EXPIRES })
  assert.equal(expiredPure.expired, true)
  expectCode(() => claimContinuity(expiredPure.state, {
    now: EXPIRES,
    projectKey: PROJECT_KEY,
    recipientRef: 'chat_new_1',
    chatRef: 'chat_new_1',
    identity: { status: 'observed', ...ASTRA },
    expectedSource: SOURCE,
    eventId: 'claim_expired',
  }), 'CONTINUITY_EXPIRED')

  const tamperProfile = tempProfile(t)
  const tamperCtx = {
    codexHome: tamperProfile.codexHome,
    projectRoot: tamperProfile.projectRoot,
    projectKey: PROJECT_KEY,
    now: NOW,
    policyConstraints: NATIVE_CONSTRAINTS,
  }
  const tamperCreated = createContinuityAdapter(tamperCtx, {
    draft: draft(),
    expiresAt: FAR_EXPIRES,
    now: NOW,
    configVersion: 'cfg_tamper_1',
    policyConstraints: NATIVE_CONSTRAINTS,
  })
  const tamperPaths = continuityStorePaths({
    codexHome: tamperProfile.codexHome,
    projectRoot: tamperProfile.projectRoot,
  })
  const tamperState = JSON.parse(fs.readFileSync(tamperPaths.state, 'utf8'))
  tamperState.snapshots[tamperCreated.snapshotId].snapshot.risk = 2
  fs.writeFileSync(tamperPaths.state, JSON.stringify(tamperState, null, 2) + '\n')
  const tamperPreview = previewContinuityResumeAdapter(tamperCtx, {
    code: tamperCreated.resumeCode,
    projectKey: PROJECT_KEY,
    recipientRef: 'chat_new_1',
    chatRef: 'chat_new_1',
    observed: { ...ASTRA, source: 'host', at: LATER, scope: 'chat' },
    configVersion: 'cfg_tamper_1',
    policyConstraints: NATIVE_CONSTRAINTS,
    now: LATER,
  })
  assert.equal(tamperPreview.ok, false)
  assert.equal(tamperPreview.code, 'STALE_SNAPSHOT')

  const recipientProfile = tempProfile(t)
  const recipientCtx = {
    codexHome: recipientProfile.codexHome,
    projectRoot: recipientProfile.projectRoot,
    projectKey: PROJECT_KEY,
    now: NOW,
    policyConstraints: NATIVE_CONSTRAINTS,
  }
  const recipientCreated = createContinuityAdapter(recipientCtx, {
    draft: draft({
      recipient: {
        recipientRef: 'chat_designated_1',
        role: 'supervisor',
        identity: ASTRA,
      },
    }),
    expiresAt: FAR_EXPIRES,
    now: NOW,
    configVersion: 'cfg_recipient_1',
    policyConstraints: NATIVE_CONSTRAINTS,
  })
  const wrongRecipient = previewContinuityResumeAdapter(recipientCtx, {
    code: recipientCreated.resumeCode,
    projectKey: PROJECT_KEY,
    recipientRef: 'chat_other_1',
    chatRef: 'chat_other_1',
    observed: { ...ASTRA, source: 'host', at: LATER, scope: 'chat' },
    configVersion: 'cfg_recipient_1',
    policyConstraints: NATIVE_CONSTRAINTS,
    now: LATER,
  })
  assert.equal(wrongRecipient.ok, false)
  assert.equal(wrongRecipient.code, 'OWNER_CONFLICT')

  const expiryProfile = tempProfile(t)
  const expiryCtx = {
    codexHome: expiryProfile.codexHome,
    projectRoot: expiryProfile.projectRoot,
    projectKey: PROJECT_KEY,
    now: NOW,
    policyConstraints: NATIVE_CONSTRAINTS,
  }
  const expiryCreated = createContinuityAdapter(expiryCtx, {
    draft: draft(),
    expiresAt: '2026-12-21T11:00:00.000Z',
    now: NOW,
    configVersion: 'cfg_expiry_1',
    policyConstraints: NATIVE_CONSTRAINTS,
  })
  const expiredPreview = previewContinuityResumeAdapter(expiryCtx, {
    code: expiryCreated.resumeCode,
    projectKey: PROJECT_KEY,
    recipientRef: 'chat_new_1',
    chatRef: 'chat_new_1',
    observed: {
      ...ASTRA,
      source: 'host',
      at: '2026-12-21T11:00:00.000Z',
      scope: 'chat',
    },
    configVersion: 'cfg_expiry_1',
    policyConstraints: NATIVE_CONSTRAINTS,
    now: '2026-12-21T11:00:00.000Z',
  })
  assert.equal(expiredPreview.ok, false)
  assert.equal(expiredPreview.code, 'CONTINUITY_EXPIRED')
})

test('UX-08 · A16 e A25 riconciliazione senza doppio writer o invio e solo tempo', () => {
  const pure = pureClaimed()
  const base = {
    now: LATER_2,
    owner: ownerInput(),
    workerEvidence: [releaseEvidence()],
    assistanceRuns: [runEvidence()],
    timeResume: [],
    eventId: 'reconcile_synthetic_1',
  }
  expectCode(() => reconcileContinuity(pure.claimed, {
    ...base,
    workerEvidence: [],
  }), 'CONTINUITY_EVIDENCE_MISSING')
  expectCode(() => reconcileContinuity(pure.claimed, {
    ...base,
    workerEvidence: [releaseEvidence({ released: false, releaseProof: null })],
  }), 'CONTINUITY_RELEASE_UNPROVEN')
  expectCode(() => reconcileContinuity(pure.claimed, {
    ...base,
    timeResume: [{
      runId: 'run_1',
      authorized: true,
      field: 'maxRounds',
      timeLimit: 180,
    }],
  }), 'CONTINUITY_RESUME_NOT_AUTHORIZED')
  expectCode(() => reconcileContinuity(pure.claimed, {
    ...base,
    timeResume: [{
      runId: 'run_1',
      authorized: true,
      field: 'time',
      timeLimit: 180,
      maxRounds: 5,
    }],
  }), 'CONTINUITY_UNKNOWN_FIELD')

  const reconciled = reconcileContinuity(pure.claimed, {
    ...base,
    timeResume: [{
      runId: 'run_1',
      authorized: true,
      field: 'time',
      timeLimit: 180,
    }],
  })
  assert.equal(reconciled.state.status, 'reconciled')
  const result = reconciled.reconciliation
  assert.equal(result.workers[0].state, 'released')
  assert.equal(result.workers[0].ownership.state, 'released')
  assert.equal(result.workers[0].ownership.ownerRef, 'chat_old_1')
  assert.equal(result.workers[0].ownership.proofId, 'proof_release_1')
  assert.equal(result.runs[0].status, 'paused')
  assert.equal(result.runs[0].limits.timeLimit, 180)
  assert.deepEqual(
    { ...result.runs[0].limits, timeLimit: 120 },
    draft().runs[0].limits,
  )
  assert.deepEqual(result.runs[0].counters, draft().runs[0].counters)
  assert.equal(result.runs[0].counters.spawns, 2)
  assert.equal(result.pendingHelp[0].status, 'requested')
  assert.equal(result.pendingHelp[0].deliveryAttempt, 0)
  assert.equal(result.deliveryReconcileRequired, false)
  assert.deepEqual(result.timeResumed, [{ runId: 'run_1', timeLimit: 180 }])

  const reachable = reconcileContinuity(pureClaimed().claimed, {
    ...base,
    workerEvidence: [{
      workerRef: 'worker_1',
      reachable: true,
      released: false,
      releaseProof: null,
      checkedAt: LATER,
    }],
  })
  assert.equal(reachable.reconciliation.workers[0].state, 'active')
  assert.equal(reachable.reconciliation.workers[0].ownership.state, 'owned')
  assert.deepEqual(reachable.reconciliation.runs[0].counters, draft().runs[0].counters)

  const uncertain = reconcileContinuity(pureClaimed().claimed, {
    ...base,
    assistanceRuns: [runEvidence({
      help: [helpEvidence({
        status: 'delivery_unknown',
        deliveryState: 'unknown',
        deliveryAttempt: 1,
        replyRecorded: true,
      })],
    })],
  })
  assert.equal(uncertain.reconciliation.deliveryReconcileRequired, true)
  assert.equal(uncertain.reconciliation.pendingHelp[0].status, 'delivery_unknown')
  assert.equal(uncertain.reconciliation.pendingHelp[0].deliveryState, 'unknown')
  assert.equal(uncertain.reconciliation.pendingHelp[0].deliveryAttempt, 1)
  assert.equal(uncertain.reconciliation.pendingHelp[0].replyRecorded, true)

  const terminalEvidence = runEvidence({
    state: 'stopped',
    terminal: true,
    help: [helpEvidence({ status: 'abandoned' })],
  })
  const stoppedRun = reconcileContinuity(pureClaimed().claimed, {
    ...base,
    assistanceRuns: [terminalEvidence],
  })
  assert.equal(stoppedRun.reconciliation.runs[0].status, 'stopped')
  assert.equal(stoppedRun.reconciliation.pendingHelp[0].status, 'abandoned')
  assert.deepEqual(stoppedRun.reconciliation.runs[0].limits, draft().runs[0].limits)
  assert.deepEqual(stoppedRun.reconciliation.runs[0].counters, draft().runs[0].counters)
  expectCode(() => reconcileContinuity(pureClaimed().claimed, {
    ...base,
    assistanceRuns: [terminalEvidence],
    timeResume: [{
      runId: 'run_1',
      authorized: true,
      field: 'time',
      timeLimit: 180,
    }],
  }), 'CONTINUITY_TERMINAL')
})

test('UX-08 · A16 e A25 integrazione assistenza, H1 pendente, stop e risposta tardiva', t => {
  const profile = tempProfile(t)
  const ctx = {
    codexHome: profile.codexHome,
    projectRoot: profile.projectRoot,
    projectKey: PROJECT_KEY,
    now: NOW,
  }
  appendAssistanceEvent({
    codexHome: profile.codexHome,
    projectRoot: profile.projectRoot,
    event: helpRequestEvent({
      at: '2026-12-21T09:50:00.000Z',
      eventId: 'evt_help_pause',
    }),
  })
  appendAssistanceEvent({
    codexHome: profile.codexHome,
    projectRoot: profile.projectRoot,
    event: controlEvent({
      at: '2026-12-21T09:51:00.000Z',
      eventId: 'evt_pause_1',
      control: 'pause',
    }),
  })

  const created = createContinuityAdapter(ctx, {
    draft: draft(),
    expiresAt: FAR_EXPIRES,
    now: NOW,
    configVersion: 'cfg_assist_1',
    policyConstraints: NATIVE_CONSTRAINTS,
  })
  const observed = { ...ASTRA, source: 'host', at: LATER, scope: 'chat' }
  const claimed = claimContinuityResumeAdapter(ctx, {
    code: created.resumeCode,
    projectKey: PROJECT_KEY,
    recipientRef: 'chat_new_1',
    chatRef: 'chat_new_1',
    observed,
    configVersion: 'cfg_assist_1',
    policyConstraints: NATIVE_CONSTRAINTS,
    eventId: 'claim_assist_1',
    now: LATER,
  })
  assert.equal(claimed.claimed, true)
  const eventsBefore = loadAssistanceEvents({
    codexHome: profile.codexHome,
    projectRoot: profile.projectRoot,
    projectKey: PROJECT_KEY,
  }).length
  const reconciled = reconcileContinuityResumeAdapter(ctx, {
    snapshotId: created.snapshotId,
    owner: {
      recipientRef: 'chat_new_1',
      chatRef: 'chat_new_1',
      identity: observed,
    },
    workerEvidence: [releaseEvidence({
      releaseProof: {
        proofId: 'proof_release_assist_1',
        source: 'host',
        observedAt: LATER_2,
      },
      checkedAt: LATER_2,
    })],
    timeResume: [{
      runId: 'run_1',
      authorized: true,
      field: 'time',
      timeLimit: 180,
    }],
    eventId: 'reconcile_assist_1',
    configVersion: 'cfg_assist_1',
    policyConstraints: NATIVE_CONSTRAINTS,
    now: LATER_2,
  })
  assert.equal(reconciled.status, 'reconciled')
  const first = reconciled.reconciliation
  assert.equal(first.runs[0].status, 'paused')
  assert.equal(first.runs[0].limits.timeLimit, 180)
  assert.deepEqual(first.runs[0].counters, draft().runs[0].counters)
  assert.equal(first.pendingHelp[0].status, 'requested')
  assert.equal(first.pendingHelp[0].deliveryAttempt, 0)
  assert.equal(first.deliveryReconcileRequired, false)
  assert.equal(loadAssistanceEvents({
    codexHome: profile.codexHome,
    projectRoot: profile.projectRoot,
    projectKey: PROJECT_KEY,
  }).length, eventsBefore)

  const idempotent = reconcileContinuityResumeAdapter(ctx, {
    snapshotId: created.snapshotId,
    owner: {
      recipientRef: 'chat_new_1',
      chatRef: 'chat_new_1',
      identity: observed,
    },
    workerEvidence: [releaseEvidence({
      releaseProof: {
        proofId: 'proof_release_assist_1',
        source: 'host',
        observedAt: LATER_2,
      },
      checkedAt: LATER_2,
    })],
    timeResume: [{
      runId: 'run_1',
      authorized: true,
      field: 'time',
      timeLimit: 180,
    }],
    eventId: 'reconcile_assist_1',
    configVersion: 'cfg_assist_1',
    policyConstraints: NATIVE_CONSTRAINTS,
    now: LATER_2,
  })
  assert.equal(idempotent.idempotent, true)

  appendAssistanceEvent({
    codexHome: profile.codexHome,
    projectRoot: profile.projectRoot,
    event: helpRequestEvent({
      runId: 'run_2',
      at: '2026-12-21T10:00:00.000Z',
      eventId: 'evt_help_terminal',
    }),
  })
  appendAssistanceEvent({
    codexHome: profile.codexHome,
    projectRoot: profile.projectRoot,
    event: controlEvent({
      runId: 'run_2',
      at: '2026-12-21T10:01:00.000Z',
      eventId: 'evt_stop_1',
      control: 'stop',
    }),
  })
  const terminalDraft = draft({
    runs: [{
      ...draft().runs[0],
      runId: 'run_2',
      status: 'paused',
      pendingHelpId: 'H1',
      workerRef: null,
    }],
    workers: [],
    pendingHelp: [{
      ...draft().pendingHelp[0],
      runId: 'run_2',
    }],
    resources: [],
  })
  const terminalCreated = createContinuityAdapter(ctx, {
    draft: terminalDraft,
    expiresAt: FAR_EXPIRES,
    now: '2026-12-21T10:05:00.000Z',
    configVersion: 'cfg_assist_1',
    policyConstraints: NATIVE_CONSTRAINTS,
  })
  const terminalClaim = claimContinuityResumeAdapter(ctx, {
    code: terminalCreated.resumeCode,
    projectKey: PROJECT_KEY,
    recipientRef: 'chat_new_1',
    chatRef: 'chat_new_1',
    observed,
    configVersion: 'cfg_assist_1',
    policyConstraints: NATIVE_CONSTRAINTS,
    eventId: 'claim_terminal_1',
    now: '2026-12-21T10:10:00.000Z',
  })
  assert.equal(terminalClaim.claimed, true)
  const terminalResult = reconcileContinuityResumeAdapter(ctx, {
    snapshotId: terminalCreated.snapshotId,
    owner: {
      recipientRef: 'chat_new_1',
      chatRef: 'chat_new_1',
      identity: observed,
    },
    workerEvidence: [],
    timeResume: [],
    eventId: 'reconcile_terminal_1',
    configVersion: 'cfg_assist_1',
    policyConstraints: NATIVE_CONSTRAINTS,
    now: '2026-12-21T10:20:00.000Z',
  })
  assert.equal(terminalResult.status, 'reconciled')
  assert.equal(terminalResult.reconciliation.runs[0].status, 'stopped')
  assert.equal(terminalResult.reconciliation.pendingHelp[0].status, 'abandoned')
  assert.deepEqual(terminalResult.reconciliation.runs[0].limits, draft().runs[0].limits)
  assert.deepEqual(terminalResult.reconciliation.runs[0].counters, draft().runs[0].counters)
  expectCode(() => appendAssistanceEvent({
    codexHome: profile.codexHome,
    projectRoot: profile.projectRoot,
    event: {
      schemaVersion: 1,
      eventId: 'evt_late_reply_1',
      projectKey: PROJECT_KEY,
      runId: 'run_2',
      helpId: 'H1',
      phase: 'reply',
      type: 'reply_recorded',
      at: '2026-12-21T10:30:00.000Z',
      engineAction: 'resume',
      provenance: 'supervisor',
    },
  }), 'ASSISTANCE_RUN_TERMINAL')
})

test('UX-08 · segmenti di supervisione separati per modello ed effort', t => {
  const profile = tempProfile(t)
  const ctx = {
    codexHome: profile.codexHome,
    projectRoot: profile.projectRoot,
    projectKey: PROJECT_KEY,
    now: NOW,
  }
  openContinuitySegmentAdapter(ctx, {
    segmentId: 'seg_1',
    route: ASTRA,
    chatRef: 'chat_new_1',
    startedAt: NOW,
    now: NOW,
  })
  openContinuitySegmentAdapter(ctx, {
    segmentId: 'seg_2',
    route: SOL,
    chatRef: 'chat_new_1',
    startedAt: NOW,
    now: NOW,
  })
  const first = closeContinuitySegmentAdapter(ctx, {
    segmentId: 'seg_1',
    endedAt: LATER,
    tokens: 100,
    cost: { currency: 'EUR', amountMinor: 50 },
    outcome: 'paused',
    now: LATER,
  })
  assert.equal(first.segment.endedAt, LATER)
  closeContinuitySegmentAdapter(ctx, {
    segmentId: 'seg_2',
    endedAt: LATER_2,
    tokens: 200,
    cost: { currency: 'USD', amountMinor: 30 },
    outcome: 'completed',
    now: LATER_2,
  })
  openContinuitySegmentAdapter(ctx, {
    segmentId: 'seg_3',
    route: SOL,
    chatRef: 'chat_new_1',
    startedAt: LATER_2,
    now: LATER_2,
  })
  closeContinuitySegmentAdapter(ctx, {
    segmentId: 'seg_3',
    endedAt: '2026-12-21T10:50:00.000Z',
    tokens: null,
    cost: null,
    outcome: 'unknown',
    now: '2026-12-21T10:50:00.000Z',
  })

  const status = continuityAdapterStatus(ctx)
  const astra = status.segments.supervisors.find(item => item.model === ASTRA.model)
  const sol = status.segments.supervisors.find(item => item.model === SOL.model)
  assert.equal(astra.tokens, 100)
  assert.deepEqual(astra.costs, { EUR: 50 })
  assert.equal(sol.tokens, 200)
  assert.deepEqual(sol.costs, { USD: 30 })
  assert.equal(sol.tokensMissing, 1)
  assert.equal(sol.tokensComplete, false)
  assert.equal(status.segments.totals.tokens, 300)
  assert.deepEqual(status.segments.totals.costs, { EUR: 50, USD: 30 })
  assert.equal(status.segments.totals.tokensComplete, false)
  assert.equal(status.codes.total, 0)
})

test('UX-08 · launcher con anteprima di ripresa e preferenza senza consumare il codice', t => {
  const profile = tempProfile(t)
  const statusRun = runCli(profile, ['status'])
  assert.equal(statusRun.status, 0, statusRun.stderr)
  const statusConfig = JSON.parse(statusRun.stdout)
  const projectRoot = dirname(dirname(statusConfig.paths.project))
  const projectKey = continuityProjectKeyFor(projectRoot)
  const constraints = policyConstraintsFromStatus(statusConfig)
  const configVersion = continuityConfigVersion(statusConfig)
  const ctx = {
    codexHome: profile.codexHome,
    projectRoot,
    projectKey,
    now: NOW,
  }
  const created = createContinuityAdapter(ctx, {
    draft: draft(),
    expiresAt: FAR_EXPIRES,
    now: NOW,
    configVersion,
    policyConstraints: constraints,
  })
  const paths = continuityStorePaths({
    codexHome: profile.codexHome,
    projectRoot,
  })

  const previewRun = runLauncher(profile, [
    '--preview',
    '--resume', created.resumeCode,
    '--chat-provider', 'openai',
    '--chat-model', 'gpt-6.3-astra',
    '--chat-effort', 'medium',
    '--chat-ref', 'chat_new_1',
    '--principal', 'chat_new_1',
    'prova ripresa',
  ])
  assert.equal(previewRun.status, 0, previewRun.stderr)
  const previewJson = JSON.parse(previewRun.stdout)
  assert.equal(previewJson.continuity.resume.canClaim, true)
  assert.equal(previewJson.continuity.resume.snapshotId, created.snapshotId)
  assert.equal(previewJson.continuity.resume.status, 'prepared')
  assert.equal(previewJson.options[1], 'gpt-6.3-astra')
  assert.match(previewJson.options.at(-1), new RegExp(created.snapshotId))
  const afterPreview = loadContinuityStore({
    codexHome: profile.codexHome,
    projectRoot,
  })
  assert.equal(afterPreview.snapshots[created.snapshotId].status, 'prepared')
  assert.equal(afterPreview.codes[Object.keys(afterPreview.codes)[0]].usedAt, null)
  assert.equal(fs.existsSync(join(profile.codexHome, 'codex-orchestrator.config.toml')), false)

  const divergentRun = runLauncher(profile, [
    '--preview',
    '--resume', created.resumeCode,
    '--chat-provider', 'openai',
    '--chat-model', 'gpt-6.2-sol',
    '--chat-effort', 'high',
    '--chat-ref', 'chat_new_1',
    '--principal', 'chat_new_1',
    'prova ripresa',
  ])
  assert.equal(divergentRun.status, 0, divergentRun.stderr)
  const divergentJson = JSON.parse(divergentRun.stdout)
  assert.equal(divergentJson.continuity.identity.observation.status, 'divergent')
  assert.equal(divergentJson.continuity.identity.warning.code, 'IDENTITY_DIVERGENT')
  assert.equal(divergentJson.continuity.resume.canClaim, true)
  assert.equal(divergentJson.options[1], 'gpt-6.2-sol')

  const missingIdentity = runLauncher(profile, [
    '--preview',
    '--resume', created.resumeCode,
    '--chat-ref', 'chat_new_1',
    'prova ripresa',
  ])
  assert.notEqual(missingIdentity.status, 0)
  assert.match(missingIdentity.stderr, /IDENTITY_REQUIRED/)

  const invalidCode = runLauncher(profile, [
    '--preview',
    '--resume', 'cxo_resume_invalid_code_000000000000000000000000',
    '--chat-provider', 'openai',
    '--chat-model', 'gpt-6.3-astra',
    '--chat-effort', 'medium',
    '--chat-ref', 'chat_new_1',
    'prova ripresa',
  ])
  assert.notEqual(invalidCode.status, 0)
  assert.match(invalidCode.stderr, /CONTINUITY_CODE_INVALID/)

  setContinuityPreferenceAdapter(ctx, {
    mode: 'permanent',
    route: SOL,
    now: NOW,
  })
  setContinuityPreferenceAdapter(ctx, {
    mode: 'session',
    route: SOL,
    projectKey,
    chatRef: 'chat_pref_1',
    preferenceId: 'pref_launcher_1',
    expiresAt: FAR_EXPIRES,
    now: NOW,
  })
  const preferenceNeedsIdentity = runLauncher(profile, [
    '--preview',
    '--use-preference',
    '--chat-ref', 'chat_pref_1',
    'prova preferenza',
  ])
  assert.notEqual(preferenceNeedsIdentity.status, 0)
  assert.match(preferenceNeedsIdentity.stderr, /IDENTITY_REQUIRED/)

  const preferencePreview = runLauncher(profile, [
    '--preview',
    '--use-preference',
    '--chat-provider', 'openai',
    '--chat-model', 'gpt-6.2-sol',
    '--chat-effort', 'high',
    '--chat-ref', 'chat_pref_1',
    'prova preferenza',
  ])
  assert.equal(preferencePreview.status, 0, preferencePreview.stderr)
  const preferenceJson = JSON.parse(preferencePreview.stdout)
  assert.equal(preferenceJson.continuity.preference.source, 'temporary')
  assert.equal(preferenceJson.continuity.preference.appliedToApp, false)
  assert.equal(preferenceJson.options[1], 'gpt-6.2-sol')
  assert.equal(fs.existsSync(paths.state), true)
})
