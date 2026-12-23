import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'

import {
  describeLegacyTrust,
  evaluatePolicy,
  explainPolicy,
  hasSensitiveTrust,
} from './plugins/codex-orchestrator/ux/policy.mjs'
import {
  exportPortablePolicy,
  loadPolicyStore,
  migrateLegacyTrust,
  policyStorePaths,
  policyTrustFromStore,
  recordPolicyDecision,
  revokePolicy,
} from './plugins/codex-orchestrator/ux/policy-store.mjs'
import {
  enginePolicyInput,
  plan,
  policyBlock,
  resolveConfig,
  trustedForSensitive,
} from './plugins/codex-orchestrator/engine.mjs'
import { applyPolicyToSmartHost } from './plugins/codex-orchestrator/ux/policy-smart.mjs'
import {
  reviewPolicyAllows,
  reviewRoutePolicyAllows,
} from './plugins/codex-orchestrator/ux/policy-review.mjs'
import {
  addPolicyDecisionAdapter,
  readPolicyAdapter,
  revokePolicyAdapter,
  trustPolicyCommand,
} from './plugins/codex-orchestrator/ux/policy-cli.mjs'

const NOW = '2026-12-21T10:00:00.000Z'
const LATER = '2026-12-21T11:00:00.000Z'
const PROJECT = 'project_synthetic_a'
const OTHER_PROJECT = 'project_synthetic_b'
const FLASH = 'deepseek/deepseek-v4.1-flash'
const PRO = 'deepseek/deepseek-v4-pro'
const GO_PRO = 'opencode-go/deepseek-v4-pro'
const GO_FLASH = 'opencode-go/deepseek-v4.1-flash'

function choose(value, pattern) {
  assert.throws(value, error => {
    assert.equal(error.code, pattern)
    return true
  })
}

function tempStore(t) {
  const root = fs.mkdtempSync(join(os.tmpdir(), 'cxo-ux-policy-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const codexHome = join(root, 'codex-home')
  const projectRoot = join(root, 'project')
  fs.mkdirSync(codexHome, { recursive: true })
  fs.mkdirSync(join(projectRoot, '.git'), { recursive: true })
  return { root, codexHome, projectRoot }
}

function decision(overrides = {}) {
  return {
    id: 'decision-synthetic-1',
    effect: 'allow',
    kind: 'sensitive-data',
    model: FLASH,
    role: 'worker',
    risk: 2,
    projectKey: PROJECT,
    createdAt: NOW,
    source: 'user',
    ...overrides,
  }
}

function basePolicy(overrides = {}) {
  return {
    model: FLASH,
    role: 'worker',
    risk: 0,
    projectKey: PROJECT,
    mode: 'hybrid',
    providerMode: 'hybrid',
    allowedModels: [FLASH, PRO, GO_FLASH, GO_PRO, 'openai/third-party'],
    maxExternalRisk: 1,
    trust: {
      legacyProviders: ['openai'],
      decisions: [],
      revocations: [],
    },
    now: NOW,
    ...overrides,
  }
}

test('UX-03 · contratto, oracolo e rifiuto di campi o versioni sconosciute', () => {
  const oracle = JSON.parse(fs.readFileSync(
    new URL('./fixtures/ux/oracle.json', import.meta.url), 'utf8'))
  assert.deepEqual(oracle.policy, [['worker-only', 'supervisor', false], ['deny', 'worker', false]])

  const workerOnly = evaluatePolicy(basePolicy({
    role: 'worker',
    trust: {
      legacyProviders: ['openai'],
      decisions: [{
        effect: 'allow',
        kind: 'model-role',
        model: FLASH,
        role: 'worker',
        projectKey: PROJECT,
        createdAt: NOW,
        source: 'user',
      }],
      revocations: [],
    },
  }))
  assert.deepEqual(workerOnly, { allowed: true, reason: null })

  const supervisorOnlyWorker = evaluatePolicy(basePolicy({
    role: 'supervisor',
    trust: {
      legacyProviders: ['openai'],
      decisions: [{
        effect: 'allow',
        kind: 'model-role',
        model: FLASH,
        role: 'worker',
        projectKey: PROJECT,
        createdAt: NOW,
        source: 'user',
      }],
      revocations: [],
    },
  }))
  assert.deepEqual(supervisorOnlyWorker, { allowed: false, reason: 'POLICY_DENIED' })

  assert.deepEqual(evaluatePolicy(basePolicy({
    trust: {
      legacyProviders: ['openai'],
      decisions: [{
        effect: 'deny',
        kind: 'policy-block',
        model: FLASH,
        role: 'worker',
        projectKey: PROJECT,
        createdAt: NOW,
        source: 'user',
      }],
      revocations: [],
    },
  })), { allowed: false, reason: 'POLICY_DENIED' })

  choose(() => evaluatePolicy(basePolicy({ schemaVersion: 2 })), 'POLICY_UNSUPPORTED_SCHEMA')
  choose(() => evaluatePolicy({ ...basePolicy(), prompt: 'synthetic free text' }), 'POLICY_UNKNOWN_FIELD')
  choose(() => evaluatePolicy(basePolicy({
    preset: [{ effect: 'allow', kind: 'preset-import', text: 'synthetic' }],
  })), 'POLICY_UNKNOWN_FIELD')
})

test('A05 · blocchi globali, override locali e preset ostili non ampliano i permessi', () => {
  assert.deepEqual(evaluatePolicy(basePolicy({
    mode: 'openai-only',
    openaiOnly: true,
    restrictions: [{ effect: 'allow', kind: 'preset-import', model: FLASH, role: 'worker' }],
    preset: [{ effect: 'allow', kind: 'preset-import', model: FLASH, role: 'worker' }],
  })), { allowed: false, reason: 'POLICY_DENIED' })

  assert.deepEqual(evaluatePolicy(basePolicy({
    risk: 2,
    sensitive: true,
    trust: { legacyProviders: [], decisions: [], revocations: [] },
    preset: [{
      effect: 'allow',
      kind: 'sensitive-data',
      model: FLASH,
      role: 'worker',
      projectKey: PROJECT,
      createdAt: NOW,
    }],
  })), { allowed: false, reason: 'POLICY_DENIED' })

  // Un override locale può restringere, ma un diniego non viene cancellato
  // da un consenso esatto o da una regola legacy.
  assert.deepEqual(evaluatePolicy(basePolicy({
    trust: {
      legacyProviders: ['deepseek'],
      decisions: [
        {
          id: 'exact',
          effect: 'allow',
          kind: 'sensitive-data',
          model: FLASH,
          role: 'worker',
          projectKey: PROJECT,
          createdAt: NOW,
        },
        {
          id: 'deny',
          effect: 'deny',
          kind: 'policy-block',
          model: FLASH,
          role: 'worker',
          projectKey: PROJECT,
          createdAt: NOW,
        },
      ],
      revocations: [],
    },
    risk: 2,
  })), { allowed: false, reason: 'POLICY_DENIED' })
})

test('A06 · fiducia legacy, due modelli dello stesso provider e ruolo esatto', () => {
  const legacy = basePolicy({ risk: 2, sensitive: true })
  assert.deepEqual(evaluatePolicy({
    ...legacy,
    model: PRO,
    trust: { legacyProviders: ['deepseek'], decisions: [], revocations: [] },
  }), { allowed: true, reason: null })
  assert.deepEqual(evaluatePolicy({
    ...legacy,
    trust: { legacyProviders: ['deepseek'], decisions: [], revocations: [] },
  }), { allowed: true, reason: null })

  const exactOnly = basePolicy({
    risk: 2,
    sensitive: true,
    trust: {
      legacyProviders: [],
      decisions: [decision()],
      revocations: [],
    },
  })
  assert.deepEqual(evaluatePolicy(exactOnly), { allowed: true, reason: null })
  assert.deepEqual(evaluatePolicy({ ...exactOnly, model: PRO }), {
    allowed: false, reason: 'POLICY_DENIED',
  })
  assert.deepEqual(evaluatePolicy({ ...exactOnly, role: 'reviewer' }), {
    allowed: false, reason: 'POLICY_DENIED',
  })
  assert.deepEqual(evaluatePolicy({ ...exactOnly, role: 'supervisor' }), {
    allowed: false, reason: 'POLICY_DENIED',
  })

  // OpenAI nativo non è il provider esterno omonimo.
  const alternate = basePolicy({
    model: 'openai/third-party',
    risk: 2,
    sensitive: true,
    trust: { legacyProviders: ['openai'], decisions: [], revocations: [] },
  })
  assert.deepEqual(evaluatePolicy(alternate), { allowed: false, reason: 'POLICY_DENIED' })
  assert.deepEqual(evaluatePolicy({
    ...alternate,
    model: 'gpt-6.3-astra',
    allowedModels: [],
  }), { allowed: true, reason: null })

  const coverage = describeLegacyTrust(['openai', 'deepseek'], ['gpt-6.3-astra', FLASH, PRO, 'other/model'])
  assert.deepEqual(coverage.coveredModels, ['gpt-6.3-astra', FLASH, PRO])
  assert.deepEqual(coverage.uncoveredModels, ['other/model'])
  assert.equal(coverage.scope, 'sensitive-only')
})

test('A12 · consenso supervisore esatto, progetto, modalità e identità', () => {
  const consent = {
    id: 'sup-1',
    effect: 'allow',
    kind: 'supervisor-context',
    model: GO_PRO,
    role: 'supervisor',
    projectKey: PROJECT,
    contextApproved: true,
    createdAt: NOW,
    source: 'user',
  }
  const input = basePolicy({
    model: GO_PRO,
    role: 'supervisor',
    risk: 0,
    mode: 'external-only',
    providerMode: 'external-only',
    allowedModels: [GO_FLASH, GO_PRO],
    trust: { legacyProviders: ['openai'], decisions: [consent], revocations: [] },
    requireIdentity: true,
    identity: { status: 'observed', model: GO_PRO, role: 'supervisor' },
  })
  assert.deepEqual(evaluatePolicy(input), { allowed: true, reason: null })
  assert.deepEqual(evaluatePolicy({ ...input, projectKey: OTHER_PROJECT }), {
    allowed: false, reason: 'POLICY_DENIED',
  })
  assert.deepEqual(evaluatePolicy({ ...input, identity: { status: 'unknown' } }), {
    allowed: false, reason: 'IDENTITY_REQUIRED',
  })
  assert.deepEqual(evaluatePolicy({
    ...input,
    identity: { status: 'unknown' },
    trust: {
      ...input.trust,
      decisions: [
        consent,
        {
          id: 'deny-sup',
          effect: 'deny',
          kind: 'policy-block',
          model: GO_PRO,
          role: 'supervisor',
          projectKey: PROJECT,
          createdAt: NOW,
        },
      ],
    },
  }), { allowed: false, reason: 'POLICY_DENIED' })
  assert.deepEqual(evaluatePolicy({
    ...input,
    trust: {
      legacyProviders: ['openai'],
      decisions: [],
      revocations: [],
    },
    supervisorConsent: {
      model: GO_PRO,
      projectKey: PROJECT,
      contextApproved: false,
      maxExternalRisk: 0,
    },
  }), { allowed: false, reason: 'POLICY_DENIED' })
  assert.deepEqual(evaluatePolicy({
    ...input,
    providerMode: 'auto',
  }), { allowed: false, reason: 'POLICY_DENIED' })

  // Flash autorizzato come worker non diventa supervisore. External-only
  // esclude anche i recuperi OpenAI nativi.
  assert.deepEqual(evaluatePolicy({
    ...input,
    model: GO_FLASH,
    trust: {
      legacyProviders: [],
      decisions: [{
        effect: 'allow',
        kind: 'model-role',
        model: GO_FLASH,
        role: 'worker',
        projectKey: PROJECT,
        createdAt: NOW,
        source: 'user',
      }],
      revocations: [],
    },
  }), { allowed: false, reason: 'POLICY_DENIED' })
  assert.deepEqual(evaluatePolicy({
    ...input,
    model: 'gpt-6.3-astra',
    role: 'worker',
    allowedModels: [],
    identity: null,
    requireIdentity: false,
  }), { allowed: false, reason: 'POLICY_DENIED' })
  assert.deepEqual(evaluatePolicy({
    ...basePolicy(),
    model: GO_FLASH,
    role: 'worker',
    mode: 'external-only',
    providerMode: 'external-only',
    allowedModels: [GO_FLASH],
    trust: { legacyProviders: ['openai'], decisions: [], revocations: [] },
  }), { allowed: true, reason: null })
})

test('A07 · store fuori progetto, revoca append-only, rollback e concorrenza', t => {
  const env = tempStore(t)
  const paths = policyStorePaths({
    codexHome: env.codexHome,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
  })
  assert.throws(() => policyStorePaths({
    codexHome: env.projectRoot,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
  }), error => error.code === 'POLICY_HOME_INSIDE_PROJECT')

  const first = recordPolicyDecision({
    codexHome: env.codexHome,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
    scope: 'project',
    now: NOW,
    decision: decision(),
  })
  assert.equal(first.replayed, false)
  assert.equal(first.state.revision, 1)
  const snapshot = fs.readFileSync(paths.project, 'utf8')
  assert.match(snapshot, /"legacyProviders": null/)

  const replay = recordPolicyDecision({
    codexHome: env.codexHome,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
    scope: 'project',
    now: LATER,
    decision: decision({ createdAt: undefined }),
  })
  assert.equal(replay.replayed, true)
  assert.equal(replay.state.revision, 1)

  const before = policyTrustFromStore(loadPolicyStore({
    codexHome: env.codexHome,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
  }))
  const allowed = evaluatePolicy(basePolicy({
    risk: 2,
    sensitive: true,
    trust: before,
  }))
  assert.deepEqual(allowed, { allowed: true, reason: null })

  fs.writeFileSync(paths.lock, 'synthetic-lock\n')
  assert.throws(() => recordPolicyDecision({
    codexHome: env.codexHome,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
    now: LATER,
    decision: decision({
      id: 'decision-second',
      effect: 'deny',
      kind: 'policy-block',
      risk: 2,
    }),
  }), error => error.code === 'POLICY_BUSY')
  fs.rmSync(paths.lock)

  const revoked = revokePolicy({
    codexHome: env.codexHome,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
    scope: 'project',
    target: { model: FLASH, role: 'worker', risk: 2 },
    now: LATER,
  })
  assert.equal(revoked.replayed, false)
  const revokedReplay = revokePolicy({
    codexHome: env.codexHome,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
    scope: 'project',
    target: { model: FLASH, role: 'worker', risk: 2 },
    now: NOW,
  })
  assert.equal(revokedReplay.replayed, true)
  assert.equal(revokedReplay.revocationCount, 1)

  // Simula il ripristino di una configurazione precedente: il registro
  // revoche resta autorevole.
  fs.writeFileSync(paths.project, snapshot)
  const after = policyTrustFromStore(loadPolicyStore({
    codexHome: env.codexHome,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
  }))
  assert.deepEqual(evaluatePolicy(basePolicy({
    risk: 2,
    sensitive: true,
    trust: after,
  })), { allowed: false, reason: 'POLICY_DENIED' })

  const otherProject = policyTrustFromStore(loadPolicyStore({
    codexHome: env.codexHome,
    projectKey: OTHER_PROJECT,
    projectRoot: env.projectRoot,
  }))
  assert.deepEqual(otherProject.decisions, [])
  assert.deepEqual(otherProject.revocations, [])

  const portable = exportPortablePolicy({
    codexHome: env.codexHome,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
  })
  assert.deepEqual(portable, { schemaVersion: 1, kind: 'cxo-policy-preset', restrictions: [] })
  const serialized = JSON.stringify(portable)
  assert.doesNotMatch(serialized, /project_synthetic|sensitive-data|revocation|supervisor-context/)
})

test('A07 · migrazione legacy idempotente, schema futuro e dati non validati', t => {
  const env = tempStore(t)
  const legacyDir = join(env.codexHome, 'orchestrator', 'sensitive-trust')
  fs.mkdirSync(legacyDir, { recursive: true })
  fs.writeFileSync(join(legacyDir, 'global.json'),
    JSON.stringify({ providers: ['openai', 'deepseek', 'deepseek'] }))
  const legacyProject = join(legacyDir, 'project-synthetic.json')
  fs.writeFileSync(legacyProject, JSON.stringify({ providers: null }))

  const migrated = migrateLegacyTrust({
    codexHome: env.codexHome,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
    legacyDirectory: legacyDir,
    legacyProjectFile: legacyProject,
    now: NOW,
  })
  assert.deepEqual(migrated, { migrated: true, global: true, project: true })
  const view = loadPolicyStore({
    codexHome: env.codexHome,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
  })
  assert.deepEqual(view.legacyProviders, ['openai', 'deepseek'])
  assert.deepEqual(view.decisions, [])
  assert.deepEqual(view.revocations, [])
  const again = migrateLegacyTrust({
    codexHome: env.codexHome,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
    legacyDirectory: legacyDir,
    legacyProjectFile: legacyProject,
    now: LATER,
  })
  assert.deepEqual(again, { migrated: false, global: false, project: false })

  const paths = policyStorePaths({
    codexHome: env.codexHome,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
  })
  const state = JSON.parse(fs.readFileSync(paths.project, 'utf8'))
  fs.writeFileSync(paths.project, JSON.stringify({ ...state, schemaVersion: 2 }))
  assert.throws(() => loadPolicyStore({
    codexHome: env.codexHome,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
  }), error => error.code === 'POLICY_UNSUPPORTED_SCHEMA')
  fs.writeFileSync(paths.project, JSON.stringify({ ...state, prompt: 'synthetic' }))
  assert.throws(() => loadPolicyStore({
    codexHome: env.codexHome,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
  }), error => error.code === 'POLICY_STORE_UNKNOWN_FIELD')
  fs.writeFileSync(paths.project, JSON.stringify(state))

  assert.throws(() => recordPolicyDecision({
    codexHome: env.codexHome,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
    decision: { ...decision(), prompt: 'synthetic free text' },
    now: NOW,
  }), error => error.code === 'POLICY_UNKNOWN_FIELD')
  assert.throws(() => revokePolicy({
    codexHome: env.codexHome,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
    target: { model: FLASH, reasonText: 'synthetic free text' },
    now: NOW,
  }), error => error.code === 'POLICY_UNKNOWN_FIELD')
})

test('A07/A08 · motore adopta lo stato policy, distingue ruoli e non consuma nulla', t => {
  const env = tempStore(t)
  const ext = JSON.parse(fs.readFileSync(
    new URL('./examples/external-only-go.json', import.meta.url), 'utf8'))
  const supervisorGrant = {
    id: 'sup-go',
    effect: 'allow',
    kind: 'supervisor-context',
    model: GO_FLASH,
    role: 'supervisor',
    projectKey: PROJECT,
    contextApproved: true,
    createdAt: NOW,
    source: 'user',
  }
  const policy = {
    legacyProviders: ['openai'],
    decisions: [supervisorGrant],
    revocations: [],
  }
  const cfg = resolveConfig({}, ext, undefined, {
    projectKey: PROJECT,
    now: NOW,
    policy,
  })
  assert.equal(cfg.supervisorApprovalRequired, false)
  assert.equal(cfg.blockedReason, null)
  assert.equal(plan(cfg, 'develop', 0, 0, 0).routes[0].model, GO_FLASH)
  assert.equal(trustedForSensitive(cfg, GO_FLASH, 'supervisor'), false)
  assert.equal(evaluatePolicy(enginePolicyInput(cfg, {
    model: GO_FLASH, role: 'supervisor', risk: 0,
  })).allowed, true)

  const wrongProject = resolveConfig({}, ext, undefined, {
    projectKey: OTHER_PROJECT,
    now: NOW,
    policy,
  })
  assert.equal(wrongProject.supervisorApprovalRequired, true)
  assert.throws(() => plan(wrongProject, 'develop', 0, 0, 0), /Consenso/)

  const denyWorker = {
    legacyProviders: ['openai'],
    decisions: [
      supervisorGrant,
      {
        id: 'deny-flash-worker',
        effect: 'deny',
        kind: 'policy-block',
        model: GO_FLASH,
        role: 'worker',
        projectKey: PROJECT,
        createdAt: NOW,
        source: 'user',
      },
    ],
    revocations: [],
  }
  const restricted = resolveConfig({}, ext, undefined, {
    projectKey: PROJECT,
    now: NOW,
    policy: denyWorker,
  })
  assert.equal(reviewPolicyAllows(restricted, GO_FLASH, 'worker', 0), false)
  assert.equal(reviewPolicyAllows(restricted, GO_FLASH, 'reviewer', 0), true)
  assert.equal(reviewRoutePolicyAllows(restricted,
    { provider: 'opencode-go', model: 'deepseek-v4.1-flash', effort: 'low', level: 0 },
    'worker', 0), false)
  assert.equal(reviewRoutePolicyAllows(restricted,
    { provider: 'opencode-go', model: 'deepseek-v4.1-flash', effort: 'high', level: 2 },
    'reviewer', 0), true)
  assert.throws(() => plan(restricted, 'develop', 0, 0, 0), /Delega sospesa|worker autorizzato|sensibile/)

  const revoked = resolveConfig({}, ext, undefined, {
    projectKey: PROJECT,
    now: LATER,
    policy: {
      ...policy,
      revocations: [{
        id: 'revoke-supervisor',
        effect: 'deny',
        kind: 'revocation',
        model: GO_FLASH,
        role: 'supervisor',
        projectKey: PROJECT,
        createdAt: LATER,
        source: 'user',
      }],
    },
  })
  assert.match(policyBlock(revoked, 0) ?? '', /Policy/)
  assert.equal(fs.existsSync(join(env.codexHome, 'orchestrator', 'ux-policy')), false)
  assert.equal(fs.existsSync(join(env.projectRoot, '.orchestrator')), false)
})

test('A06/A08 · adattatori Smart e review intersecano dinieghi e identità', () => {
  const ext = JSON.parse(fs.readFileSync(
    new URL('./examples/external-only-go.json', import.meta.url), 'utf8'))
  const grant = {
    id: 'sup-go',
    effect: 'allow',
    kind: 'supervisor-context',
    model: GO_PRO,
    role: 'supervisor',
    projectKey: PROJECT,
    contextApproved: true,
    createdAt: NOW,
    source: 'user',
  }
  const cfg = resolveConfig({}, ext, undefined, {
    projectKey: PROJECT,
    now: NOW,
    requireIdentity: true,
    policy: { legacyProviders: ['openai'], decisions: [grant], revocations: [] },
  })
  const configuredRoute = { provider: 'opencode-go', model: 'deepseek-v4-pro', effort: 'high' }
  const host = {
    chat: {
      identity: 'observed',
      idKnown: true,
      chatRef: 'chat_synthetic',
      route: configuredRoute,
      configuredRoute,
    },
    routes: [],
    capabilities: {},
    permissions: {
      externalSend: true,
      supervisorApproved: true,
      sensitiveTrusted: true,
    },
  }
  const observed = applyPolicyToSmartHost(cfg, host)
  assert.equal(observed.permissions.supervisorApproved, true)
  assert.equal(observed.permissions.externalSend, true)
  assert.equal(observed.permissions.sensitiveTrusted, false)

  const unknown = applyPolicyToSmartHost(cfg, {
    ...host,
    chat: { ...host.chat, identity: 'unknown', route: null },
  })
  assert.equal(unknown.permissions.supervisorApproved, false)

  const denied = resolveConfig({}, ext, undefined, {
    projectKey: PROJECT,
    now: NOW,
    policy: {
      legacyProviders: ['openai'],
      decisions: [
        grant,
        {
          id: 'deny-go',
          effect: 'deny',
          kind: 'policy-block',
          provider: 'opencode-go',
          role: 'worker',
          projectKey: PROJECT,
          createdAt: NOW,
          source: 'user',
        },
      ],
      revocations: [],
    },
  })
  assert.equal(applyPolicyToSmartHost(denied, host).permissions.externalSend, false)

  // Un supervisore esterno osservato non eredita il consenso del supervisore
  // OpenAI configurato (A11): la policy va valutata sulla rotta effettiva.
  const daily = JSON.parse(fs.readFileSync(
    new URL('./examples/daily.json', import.meta.url), 'utf8'))
  const dailyConfig = resolveConfig({}, daily)
  const divergentHost = {
    chat: {
      identity: 'divergent',
      idKnown: true,
      chatRef: 'chat_synthetic',
      route: { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'high' },
      configuredRoute: { provider: 'openai', model: 'gpt-6.3-astra', effort: 'medium' },
    },
    routes: [],
    capabilities: {},
    permissions: {
      externalSend: true,
      supervisorApproved: true,
      sensitiveTrusted: true,
    },
  }
  assert.equal(applyPolicyToSmartHost(dailyConfig, divergentHost)
    .permissions.supervisorApproved, false)
})

test('UX-03 · fiducia sensibile legacy ed expiry restano valutazioni pure', () => {
  const input = basePolicy({
    model: 'gpt-6.3-astra',
    risk: 2,
    sensitive: true,
    allowedModels: [],
    trust: {
      legacyProviders: ['openai'],
      decisions: [],
      revocations: [],
    },
    now: NOW,
  })
  assert.equal(hasSensitiveTrust(input), true)
  assert.deepEqual(explainPolicy({ ...input, role: 'worker' }).detail, 'native_role_authorized')

  const expired = {
    ...input,
    trust: {
      legacyProviders: [],
      decisions: [{
        ...decision(),
        expiresAt: LATER,
      }],
      revocations: [],
    },
    now: '2026-12-21T12:00:00.000Z',
  }
  assert.deepEqual(evaluatePolicy(expired), { allowed: false, reason: 'POLICY_DENIED' })
  assert.equal(hasSensitiveTrust(expired), false)
})

// API di sola lettura per test futuri: mantiene l'import del modulo esplicito
// nel contratto senza aggiungere percorsi di scrittura nascosti.
test('UX-03 · percorsi store sono pseudonimi e stabili', t => {
  const env = tempStore(t)
  const paths = policyStorePaths({
    codexHome: env.codexHome,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
  })
  assert.match(paths.project, new RegExp(`${PROJECT}\\.json$`))
  assert.doesNotMatch(paths.project, /project_synthetic_a[\\/]/)
})

test('UX-03 · adattatore CLI conserva la forma trust e legge lo stato policy', t => {
  const env = tempStore(t)
  const ctx = {
    codexHome: env.codexHome,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
    now: NOW,
  }
  assert.deepEqual(trustPolicyCommand(['status'], ctx), {
    global: null,
    project: null,
    source: 'default',
    effective: ['openai'],
  })
  assert.deepEqual(trustPolicyCommand(
    ['global', 'set', 'openai,azienda,azienda'], ctx).effective,
  ['openai', 'azienda'])
  assert.deepEqual(trustPolicyCommand(['project', 'set', 'ollama'], ctx), {
    global: ['openai', 'azienda'],
    project: ['ollama'],
    source: 'project',
    effective: ['ollama'],
  })
  assert.deepEqual(trustPolicyCommand(['project', 'reset'], ctx).effective,
    ['openai', 'azienda'])

  addPolicyDecisionAdapter(ctx, 'project', {
    id: 'exact-worker',
    effect: 'allow',
    kind: 'sensitive-data',
    model: FLASH,
    role: 'worker',
    risk: 2,
    projectKey: PROJECT,
    createdAt: NOW,
    source: 'user',
  })
  const loaded = readPolicyAdapter(ctx)
  assert.equal(loaded.summary.decisions.allow, 1)
  assert.equal(loaded.config.policy.decisions[0].model, FLASH)
  assert.equal(loaded.trust.source, 'global')
  assert.equal(Array.isArray(loaded.config.policy.revocations), true)

  const revoked = revokePolicyAdapter(ctx, 'project', {
    model: FLASH,
    role: 'worker',
    risk: 2,
  })
  assert.equal(revoked.replayed, false)
  assert.equal(readPolicyAdapter(ctx).summary.revocations, 1)
})
