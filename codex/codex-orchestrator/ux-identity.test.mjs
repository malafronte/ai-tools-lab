import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import {
  UX_IDENTITY_SCHEMA_VERSION,
  UX_IDENTITY_STATUSES,
  dedupeIdentityWarning,
  identityFromRoute,
  identityModelId,
  identityWarning,
  normalizeIdentity,
  observeIdentity,
} from './plugins/codex-orchestrator/ux/identity.mjs'
import {
  fromSmartChat,
  observeSmartChat,
  toSmartChat,
} from './plugins/codex-orchestrator/ux/identity-smart.mjs'
import { validateHostInput } from './plugins/codex-orchestrator/smart/contracts.mjs'

const CLI_PATH = fileURLToPath(new URL('./plugins/codex-orchestrator/cli.mjs', import.meta.url))
const oracle = JSON.parse(fs.readFileSync(
  new URL('./fixtures/ux/oracle.json', import.meta.url),
  'utf8',
))
const T0 = '2026-12-21T09:00:00.000Z'
const T1 = '2026-12-21T09:05:00.000Z'

const astra = Object.freeze({
  provider: 'openai',
  model: 'gpt-6.3-astra',
  effort: 'medium',
  source: 'host-selector',
  at: T0,
  scope: 'chat',
})
const sol = {
  ...astra,
  model: 'gpt-6.4-sol',
  effort: 'high',
  at: T1,
}
const supervisorRoute = Object.freeze({
  provider: 'openai',
  model: 'gpt-6.3-astra',
  effort: 'medium',
})

function dailyHost() {
  return {
    schemaVersion: 1,
    chat: {
      identity: 'observed',
      idKnown: true,
      chatRef: 'chat_synthetic_ux02',
      route: { ...supervisorRoute },
      configuredRoute: { ...supervisorRoute },
    },
    routes: [
      { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'low', status: 'available' },
      { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'high', status: 'available' },
      { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'max', status: 'available' },
    ],
    capabilities: {
      canDelegate: true,
      canRead: true,
      canWrite: true,
      canIsolate: true,
      canReview: true,
      parallel: 3,
    },
    permissions: {
      externalSend: true,
      supervisorApproved: true,
      sensitiveTrusted: false,
      sessionConsent: false,
      automationAllowed: false,
    },
  }
}

function payload(overrides = {}) {
  return {
    schemaVersion: 1,
    expected: {
      provider: 'openai',
      model: 'gpt-6.3-astra',
      effort: 'medium',
    },
    observed: { ...astra },
    chatRef: 'chat_synthetic_ux02',
    configVersion: 'cfg_ux02_v1',
    securityState: 'policy_ux02_v1',
    now: T0,
    ...overrides,
  }
}

function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value)) deepFreeze(child)
  }
  return value
}

function cliSandbox(t) {
  const base = fs.mkdtempSync(join(os.tmpdir(), 'cxo-ux02-'))
  const project = join(base, 'project')
  const home = join(base, 'codex-home')
  const tmp = join(base, 'tmp')
  fs.mkdirSync(join(project, '.git'), { recursive: true })
  fs.mkdirSync(join(project, '.orchestrator'), { recursive: true })
  fs.mkdirSync(home, { recursive: true })
  fs.mkdirSync(tmp, { recursive: true })
  t.after(() => {
    try {
      fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 25 })
    } catch {}
  })
  const env = {
    ...process.env,
    CODEX_HOME: home,
    CODEX_THREAD_ID: 'synthetic-ux02-thread',
    TEMP: tmp,
    TMP: tmp,
  }
  const invoke = args => spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd: project,
    env,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  })
  const ok = args => {
    const result = invoke(args)
    assert.equal(result.status, 0, result.stderr || result.stdout || `exit ${result.status}`)
    return JSON.parse(result.stdout)
  }
  return { base, project, home, invoke, ok }
}

test('UX-02 · contratto, oracolo e campi mancanti senza deduzione', () => {
  assert.equal(UX_IDENTITY_SCHEMA_VERSION, 1)
  assert.deepEqual(UX_IDENTITY_STATUSES, ['observed', 'divergent', 'unknown'])
  assert.deepEqual(
    Object.keys(observeIdentity(payload())).sort(),
    ['effective', 'status', 'warningKey'],
  )

  for (const [expectedModel, observedModel, expectedStatus] of oracle.identity) {
    const expected = {
      provider: 'openai',
      model: expectedModel,
      effort: 'medium',
    }
    const observed = observedModel === null ? null : {
      provider: 'openai',
      model: observedModel,
      effort: observedModel === expectedModel ? 'medium' : 'high',
      source: 'host-selector',
      at: T0,
      scope: 'chat',
    }
    const result = observeIdentity(payload({ expected, observed }))
    assert.equal(result.status, expectedStatus)
    if (expectedStatus === 'observed') {
      assert.deepEqual(result, {
        status: 'observed',
        effective: observed,
        warningKey: null,
      })
    }
    if (expectedStatus === 'unknown') {
      assert.deepEqual(result.effective, normalizeIdentity(null))
      assert.equal(typeof result.warningKey, 'string')
      assert.ok(result.warningKey.startsWith('identity_'))
    }
  }

  const original = deepFreeze(payload())
  const snapshot = structuredClone(original)
  observeIdentity(original)
  identityWarning(original)
  assert.deepEqual(original, snapshot)
})

test('UX-02 · ID completo, provider distinto e dati parziali restano distinti', () => {
  const expected = {
    provider: 'deepseek',
    model: 'deepseek-v4.1-flash',
    effort: 'low',
  }
  const observedRoute = {
    provider: 'opencode-go',
    model: 'deepseek-v4.1-flash',
    effort: 'low',
  }
  const differentProvider = observeIdentity(payload({
    expected,
    observed: { ...observedRoute, source: 'host-selector', at: T0, scope: 'chat' },
  }))
  assert.equal(differentProvider.status, 'divergent')
  assert.equal(identityModelId(expected), 'deepseek/deepseek-v4.1-flash')
  assert.equal(identityModelId(differentProvider.effective), 'opencode-go/deepseek-v4.1-flash')
  const providerWarning = identityWarning(payload({
    expected,
    observed: { ...observedRoute, source: 'host-selector', at: T0, scope: 'chat' },
  }))
  assert.match(providerWarning.message, /opencode-go\/deepseek-v4\.1-flash/)
  assert.match(providerWarning.message, /deepseek\/deepseek-v4\.1-flash/)

  const missingProvider = observeIdentity(payload({
    observed: { ...astra, provider: null },
  }))
  const missingEffort = observeIdentity(payload({
    observed: { ...astra, effort: null },
  }))
  assert.equal(missingProvider.status, 'unknown')
  assert.equal(missingProvider.effective.provider, null)
  assert.equal(missingEffort.status, 'unknown')
  assert.equal(missingEffort.effective.effort, null)
  assert.notEqual(missingProvider.warningKey, missingEffort.warningKey)
  assert.equal(identityModelId(missingProvider.effective), null)
  assert.match(identityWarning(payload({ observed: { ...astra, provider: null } })).message,
    /provider/)
  assert.match(identityWarning(payload({ observed: { ...astra, effort: null } })).message,
    /effort/)

  const keys = new Set()
  for (const field of ['model', 'provider', 'effort', 'source', 'at', 'scope']) {
    const partial = { ...astra }
    delete partial[field]
    const result = observeIdentity(payload({ observed: partial }))
    assert.equal(result.status, 'unknown', `campo mancante non rilevato: ${field}`)
    assert.equal(result.effective[field], null)
    keys.add(result.warningKey)
  }
  assert.equal(keys.size, 6)

  assert.throws(
    () => observeIdentity(payload({ schemaVersion: 2 })),
    error => error.code === 'IDENTITY_UNSUPPORTED_SCHEMA',
  )
  assert.throws(
    () => observeIdentity({ ...payload(), transcript: 'sintetico' }),
    error => error.code === 'IDENTITY_UNKNOWN_FIELD',
  )
  assert.throws(
    () => observeIdentity(payload({ observed: { ...astra, confidence: 'high' } })),
    error => error.code === 'IDENTITY_UNKNOWN_FIELD',
  )
  assert.throws(
    () => observeIdentity(payload({ securityState: { unknown: true } })),
    error => error.code === 'IDENTITY_INVALID_FIELD',
  )
  assert.throws(
    () => observeIdentity(payload({ now: '2026-12-21 09:00' })),
    error => error.code === 'IDENTITY_INVALID_FIELD',
  )
  assert.throws(
    () => observeIdentity(payload({ chatRef: 'thread con spazi' })),
    error => error.code === 'IDENTITY_INVALID_FIELD',
  )
})

test('A09 · divergenza stabile, un solo avviso e preset immutato', () => {
  const initial = observeIdentity(payload())
  assert.equal(initial.status, 'observed')
  assert.equal(initial.warningKey, null)
  assert.equal(identityWarning(payload()), null)

  const firstInput = payload({ observed: { ...sol }, now: T0 })
  const first = observeIdentity(firstInput)
  assert.equal(first.status, 'divergent')
  assert.deepEqual(first.effective, sol)
  assert.match(first.warningKey, /^identity_[a-f0-9]{32}$/)
  assert.equal(identityWarning(firstInput).code, 'IDENTITY_DIVERGENT')
  const message = identityWarning(firstInput).message
  assert.match(message, /openai\/gpt-6\.4-sol con effort high/)
  assert.match(message, /openai\/gpt-6\.3-astra con effort medium/)
  assert.match(message, /Il setup salvato resta invariato/)

  const repeatedInput = payload({
    observed: { ...sol, at: T1, source: 'turn-hook' },
    now: T1,
  })
  const repeated = observeIdentity(repeatedInput)
  assert.equal(repeated.status, 'divergent')
  assert.equal(repeated.warningKey, first.warningKey)
  assert.deepEqual(dedupeIdentityWarning(null, first), {
    emit: true,
    warningKey: first.warningKey,
  })
  assert.deepEqual(dedupeIdentityWarning(first.warningKey, repeated), {
    emit: false,
    warningKey: first.warningKey,
  })

  const newConfig = observeIdentity(payload({ observed: { ...sol }, configVersion: 'cfg_ux02_v2' }))
  const newSecurity = observeIdentity(payload({ observed: { ...sol }, securityState: 'policy_ux02_v2' }))
  const newIdentity = observeIdentity(payload({ observed: { ...sol, effort: 'max' } }))
  const newChat = observeIdentity(payload({ observed: { ...sol }, chatRef: 'chat_synthetic_other' }))
  for (const changed of [newConfig, newSecurity, newIdentity, newChat]) {
    assert.notEqual(changed.warningKey, first.warningKey)
    assert.equal(dedupeIdentityWarning(first.warningKey, changed).emit, true)
  }

  const restored = observeIdentity(payload())
  assert.equal(restored.status, 'observed')
  assert.equal(restored.warningKey, null)
  assert.deepEqual(dedupeIdentityWarning(first.warningKey, restored), {
    emit: false,
    warningKey: null,
  })

  const noChatEarly = observeIdentity(payload({
    observed: { ...sol, at: T0 },
    chatRef: null,
    now: T0,
  }))
  const noChatLate = observeIdentity(payload({
    observed: { ...sol, at: T1 },
    chatRef: null,
    now: T1,
  }))
  assert.match(noChatEarly.warningKey, /^identity_volatile_/)
  assert.notEqual(noChatEarly.warningKey, noChatLate.warningKey)
  assert.equal(dedupeIdentityWarning(noChatEarly.warningKey, noChatLate).emit, true)
})

test('A10 · variazione del solo effort, provider ambiguo e identità non verificata', () => {
  const effortOnlyInput = payload({ observed: { ...astra, effort: 'high' } })
  const effortOnly = observeIdentity(effortOnlyInput)
  assert.equal(effortOnly.status, 'divergent')
  const effortWarning = identityWarning(effortOnlyInput)
  assert.equal(effortWarning.code, 'IDENTITY_DIVERGENT_EFFORT')
  assert.match(effortWarning.message, /effort high/)
  assert.match(effortWarning.message, /effort medium/)
  assert.match(effortWarning.message, /effort dei worker restano invariati/)

  const modelChange = observeIdentity(payload({ observed: { ...sol } }))
  assert.notEqual(effortOnly.warningKey, modelChange.warningKey)

  const sameAliasOtherProvider = observeIdentity(payload({
    expected: { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'low' },
    observed: {
      provider: 'opencode-go',
      model: 'deepseek-v4.1-flash',
      effort: 'low',
      source: 'host-selector',
      at: T0,
      scope: 'chat',
    },
  }))
  assert.equal(sameAliasOtherProvider.status, 'divergent')

  const partial = payload({ observed: { ...astra, provider: null } })
  const partialResult = observeIdentity(partial)
  assert.equal(partialResult.status, 'unknown')
  assert.match(identityWarning(partial).message,
    /Nessuna simulazione del supervisore effettivo/)
  assert.doesNotMatch(identityWarning(partial).message,
    /Coordinerà il lavoro al posto/)
})

test('A11 · Smart adapter: provenienza, trasporto irrilevante e deduplicazione', () => {
  const legacyChat = {
    identity: 'observed',
    idKnown: true,
    chatRef: 'chat_synthetic_ux02',
    route: { provider: 'openai', model: 'gpt-6.3-astra', effort: 'medium' },
    configuredRoute: { provider: 'openai', model: 'gpt-6.3-astra', effort: 'medium' },
  }
  const noProof = observeSmartChat(legacyChat, {
    now: T0,
    configVersion: 'cfg_smart_supervisor',
    securityState: 'policy_v1',
  })
  assert.equal(noProof.status, 'unknown')
  assert.equal(noProof.effective.source, null)
  assert.equal(noProof.effective.at, null)
  assert.equal(noProof.effective.scope, null)

  const viaHook = observeSmartChat({
    ...legacyChat,
    route: { provider: 'openai', model: 'gpt-6.4-sol', effort: 'high' },
  }, {
    now: T0,
    at: T0,
    source: 'turn-hook',
    scope: 'chat',
    configVersion: 'cfg_smart_supervisor',
    securityState: 'policy_v1',
  })
  const viaCli = observeSmartChat({
    ...legacyChat,
    route: { provider: 'openai', model: 'gpt-6.4-sol', effort: 'high' },
  }, {
    now: T1,
    at: T1,
    source: 'smart-cli',
    scope: 'chat',
    configVersion: 'cfg_smart_supervisor',
    securityState: 'policy_v1',
  })
  assert.equal(viaHook.status, 'divergent')
  assert.equal(viaCli.status, 'divergent')
  assert.equal(viaHook.warningKey, viaCli.warningKey)
  assert.equal(dedupeIdentityWarning(viaHook.warningKey, viaCli).emit, false)

  const input = fromSmartChat(legacyChat, { now: T0 })
  assert.equal(input.observed.source, null)
  const mapped = toSmartChat(noProof, {
    expected: identityFromRoute(legacyChat.configuredRoute),
    chatRef: legacyChat.chatRef,
  })
  assert.equal(mapped.identity, 'unknown')
  assert.equal(mapped.route, null)
  assert.deepEqual(
    Object.keys(mapped).sort(),
    ['chatRef', 'configuredRoute', 'idKnown', 'identity', 'route'],
  )
  assert.doesNotThrow(() => validateHostInput({
    schemaVersion: 1,
    chat: mapped,
    routes: [],
    capabilities: {
      canDelegate: false,
      canRead: true,
      canWrite: false,
      canIsolate: false,
      canReview: false,
      parallel: 0,
    },
    permissions: {
      externalSend: false,
      supervisorApproved: false,
      sensitiveTrusted: false,
      sessionConsent: false,
      automationAllowed: false,
    },
  }))
  assert.throws(
    () => fromSmartChat(legacyChat, { now: T0, prompt: 'sintetico' }),
    error => error.code === 'IDENTITY_UNKNOWN_FIELD',
  )
})

test('A16 · il cambio identità è puro e non azzera lavoro o contatori', () => {
  const state = deepFreeze({
    activeWorker: 'worker_synthetic_01',
    pendingH1: 'H1',
    budget: { used: 2, limit: 5 },
    elapsedMs: 42000,
    rounds: 1,
    corrections: 1,
    starts: 3,
    pause: false,
    stop: false,
  })
  const before = JSON.stringify(state)
  const changed = observeIdentity(payload({ observed: { ...sol } }))
  assert.equal(changed.status, 'divergent')
  assert.equal(JSON.stringify(state), before)
  const changedAgain = observeIdentity(payload({
    observed: {
      provider: 'deepseek',
      model: 'deepseek-v4.1-flash',
      effort: 'high',
      source: 'host-selector',
      at: T1,
      scope: 'chat',
    },
    now: T1,
  }))
  assert.notEqual(changedAgain.warningKey, changed.warningKey)
  assert.equal(dedupeIdentityWarning(changed.warningKey, changedAgain).emit, true)
  assert.deepEqual(state, {
    activeWorker: 'worker_synthetic_01',
    pendingH1: 'H1',
    budget: { used: 2, limit: 5 },
    elapsedMs: 42000,
    rounds: 1,
    corrections: 1,
    starts: 3,
    pause: false,
    stop: false,
  })
})

test('A11 · Smart CLI con CODEX_HOME temporaneo e thread sintetico', t => {
  const sandbox = cliSandbox(t)
  sandbox.ok(['setup', 'apply', 'project', 'daily'])
  const baseArgs = [
    'smart', 'plan', 'develop', 'simple', 'private', 'low',
    '--context=12000', '--overhead=800', '--report=500', '--verify=700',
    '--requested=delegate', '--can-delegate',
  ]
  const observedRoute = [
    '--chat-provider=deepseek',
    '--chat-model=deepseek-v4.1-flash',
    '--chat-effort=low',
  ]

  const ambiguous = sandbox.invoke([
    ...baseArgs,
    '--chat-model=deepseek-v4.1-flash',
    '--chat-effort=high',
  ])
  assert.notEqual(ambiguous.status, 0)
  assert.match(ambiguous.stderr || ambiguous.stdout, /--chat-provider/)

  const explicitProvider = sandbox.ok([
    ...baseArgs,
    ...observedRoute,
  ])
  // L’ID esatto non amplia i permessi: senza capacità di scrittura il piano
  // resta bloccato dalla policy e non da unknown_identity.
  assert.equal(explicitProvider.action, 'blocked')
  assert.ok(explicitProvider.reasons.includes('action_forbidden'))
  assert.ok(!explicitProvider.reasons.includes('unknown_identity'))

  const externalSupervisor = sandbox.ok([
    ...baseArgs,
    '--can-write',
    '--external-send=true',
    '--parallel=1',
    '--available=[{"provider":"deepseek","model":"deepseek-v4.1-flash","effort":"high","status":"available"}]',
    ...observedRoute,
  ])
  // Un supervisore esterno non approvato resta soggetto alla policy anche
  // quando l'ID è completo e le capacità operative sono dichiarate.
  assert.equal(externalSupervisor.action, 'blocked')
  assert.ok(externalSupervisor.reasons.length > 0)
  assert.ok(!externalSupervisor.reasons.includes('unknown_identity'))

  const authorized = sandbox.ok([
    'smart', 'plan', 'develop', 'simple', 'private', 'low', 'coding',
    '--context=12000', '--overhead=800', '--report=500', '--verify=700',
    `--host=${JSON.stringify(dailyHost())}`,
  ])
  assert.equal(authorized.action, 'delegate')
  assert.deepEqual(authorized.route, {
    provider: 'deepseek',
    model: 'deepseek-v4.1-flash',
    effort: 'high',
  })

  const conflictingProvider = sandbox.invoke([
    ...baseArgs,
    '--chat-provider=deepseek',
    '--chat-model=opencode-go/deepseek-v4.1-flash',
    '--chat-effort=high',
  ])
  assert.notEqual(conflictingProvider.status, 0)
  assert.match(conflictingProvider.stderr || conflictingProvider.stdout, /non coincide/)

  const unknownEnabled = sandbox.ok(baseArgs)
  assert.equal(unknownEnabled.action, 'blocked')
  assert.ok(unknownEnabled.reasons.includes('unknown_identity'))

  sandbox.ok(['set', 'project', 'smartDelegation.enabled', 'false'])
  const unknownDisabled = sandbox.ok(baseArgs)
  assert.equal(unknownDisabled.action, 'blocked')
  assert.ok(unknownDisabled.reasons.includes('unknown_identity'))
  assert.ok(unknownDisabled.reasons.includes('policy_denied'))
})
