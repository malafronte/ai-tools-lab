// Contratto v3: `trust` semplificato (A19, A23) e preset esterni su Flash (A24).
//
// Le prove restano pure o isolate in CODEX_HOME temporanea: nessun consenso è
// dedotto da file del repository, preset o import.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

import {
  POLICY_ROLES,
  TRUST_BADGES,
  TRUST_LEVELS,
  evaluatePolicy,
  formatTrustLevel,
  parseTrustLevel,
} from './plugins/codex-orchestrator/ux/policy.mjs'
import {
  loadPolicyStore,
  policyTrustFromStore,
} from './plugins/codex-orchestrator/ux/policy-store.mjs'
import {
  addPolicyDecisionAdapter,
  renderTrustStatus,
  trustPolicyCommand,
  trustStatusReport,
} from './plugins/codex-orchestrator/ux/policy-cli.mjs'
import {
  FEATURED_PRESETS,
  featuredPresets,
  isFeaturedPreset,
  trustCommandAdapter,
  trustStatusReport as integrationTrustStatusReport,
} from './plugins/codex-orchestrator/ux/integration.mjs'

const NOW = '2026-12-21T10:00:00.000Z'
const PROJECT = 'project_synthetic_v3'
const GO_FLASH = 'opencode-go/deepseek-v4.1-flash'

const setupsDir = fileURLToPath(
  new URL('./plugins/codex-orchestrator/setups/', import.meta.url))
const defaultsFile = fileURLToPath(
  new URL('./plugins/codex-orchestrator/defaults.json', import.meta.url))

function sandbox(t) {
  const root = fs.mkdtempSync(join(os.tmpdir(), 'cxo-v3-trust-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const codexHome = join(root, 'codex-home')
  const projectRoot = join(root, 'project')
  fs.mkdirSync(codexHome, { recursive: true })
  fs.mkdirSync(join(projectRoot, '.git'), { recursive: true })
  return { root, codexHome, projectRoot }
}

function contextOf(env) {
  return {
    codexHome: env.codexHome,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
    now: NOW,
  }
}

function readSetup(name) {
  return JSON.parse(fs.readFileSync(join(setupsDir, `${name}.json`), 'utf8'))
}

function setupNames() {
  return fs.readdirSync(setupsDir)
    .filter(file => file.endsWith('.json'))
    .map(file => file.slice(0, -5))
    .sort()
}

function exactCode(code) {
  return error => {
    assert.equal(error.code, code)
    return true
  }
}

test('A19 · alias IT/EN e numeri legacy sono bidirezionali per il rischio', () => {
  assert.deepEqual([...TRUST_LEVELS], ['public', 'private', 'sensitive'])
  assert.deepEqual([...POLICY_ROLES], ['worker', 'reviewer', 'supervisor'])

  const cases = [
    ['public', 0], ['pubblico', 0], [0, 0], ['0', 0],
    ['private', 1], ['privato', 1], ['interno', 1], ['internal', 1], [1, 1], ['1', 1],
    ['sensitive', 2], ['sensibile', 2], ['riservato', 2], [2, 2], ['2', 2],
  ]
  for (const [value, level] of cases) {
    assert.equal(parseTrustLevel(value), level, `parseTrustLevel(${String(value)})`)
  }

  assert.equal(formatTrustLevel(0), 'public')
  assert.equal(formatTrustLevel('private'), 'private')
  assert.equal(formatTrustLevel('2'), 'sensitive')
  assert.equal(formatTrustLevel('SENSIBILE'), 'sensitive')

  assert.deepEqual(TRUST_BADGES, {
    public: 'public',
    private: 'private',
    sensitive: 'sensitive',
    denied: 'negato',
    supervisor: 'supervisore approvato',
  })

  assert.throws(() => parseTrustLevel('segreto'), exactCode('POLICY_INVALID_FIELD'))
  assert.throws(() => parseTrustLevel(3), exactCode('POLICY_INVALID_FIELD'))
  assert.throws(() => parseTrustLevel(''), exactCode('POLICY_INVALID_FIELD'))
})

test('A23 · trust allow --up-to registra la regola esatta fuori dal progetto', t => {
  const env = sandbox(t)
  const ctx = contextOf(env)

  const allowed = trustPolicyCommand(
    ['allow', 'deepseek', '--up-to', 'private', '--role', 'worker'], ctx)
  assert.equal(allowed.operation, 'trust-allow')
  assert.equal(allowed.scope, 'project')
  assert.equal(allowed.level, 1)
  assert.equal(allowed.badge, 'private')
  assert.equal(allowed.replayed, false)

  // Alias italiano e numeri legacy accettati dal comando.
  const aliased = trustPolicyCommand(['allow', 'azienda', '--up-to', 'sensibile'], ctx)
  assert.equal(aliased.level, 2)
  assert.equal(aliased.badge, 'sensitive')

  const numeric = trustPolicyCommand(
    ['allow', 'ollama', '--up-to', '0', '--scope', 'global'], ctx)
  assert.equal(numeric.level, 0)
  assert.equal(numeric.scope, 'global')

  const view = loadPolicyStore({
    codexHome: env.codexHome,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
  })
  const exact = view.decisions.find(item =>
    item.provider === 'deepseek' && item.risk === 1)
  assert.ok(exact, 'decisione esatta per deepseek')
  assert.equal(exact.effect, 'allow')
  assert.equal(exact.kind, 'model-role')
  assert.equal(exact.model, null)
  assert.equal(exact.role, 'worker')
  assert.equal(exact.projectKey, PROJECT)

  const sensitive = view.decisions.find(item => item.provider === 'azienda')
  assert.equal(sensitive.kind, 'sensitive-data')
  assert.equal(sensitive.role, 'worker')
  assert.equal(sensitive.risk, 2)

  const global = view.global.decisions.find(item => item.provider === 'ollama')
  assert.equal(global.projectKey, null)
  assert.equal(global.risk, 0)

  // Nessun file di fiducia finisce nel repository.
  assert.equal(fs.existsSync(join(env.projectRoot, '.orchestrator')), false)
  assert.equal(fs.existsSync(join(env.projectRoot, '.git', 'ux-policy')), false)

  // Validazione rigorosa delle opzioni.
  assert.throws(() => trustPolicyCommand(['allow', 'deepseek'], ctx),
    exactCode('POLICY_INVALID_ARGUMENTS'))
  assert.throws(() => trustPolicyCommand(
    ['allow', 'deepseek', '--up-to', 'segreto'], ctx),
  exactCode('POLICY_INVALID_FIELD'))
  assert.throws(() => trustPolicyCommand(
    ['allow', 'deepseek', '--up-to', 'private', '--role', 'capo'], ctx),
  exactCode('POLICY_INVALID_FIELD'))
  assert.throws(() => trustPolicyCommand(
    ['allow', 'deepseek', '--up-to', 'private', '--scope', 'workspace'], ctx),
  exactCode('POLICY_INVALID_ARGUMENTS'))
  assert.throws(() => trustPolicyCommand(
    ['allow', 'deepseek', '--up-to', 'private', '--token', 'x'], ctx),
  exactCode('POLICY_INVALID_ARGUMENTS'))
})

test('A23 · trust deny prevale su preset, import, fiducia legacy e consenso esatto', t => {
  const env = sandbox(t)
  const ctx = contextOf(env)

  const workerInput = {
    model: GO_FLASH,
    role: 'worker',
    risk: 2,
    projectKey: PROJECT,
    mode: 'external-only',
    providerMode: 'external-only',
    allowedModels: [GO_FLASH],
    maxExternalRisk: 1,
    preset: [{
      effect: 'allow', kind: 'preset-import', provider: 'opencode-go',
      role: 'worker', risk: 2, createdAt: NOW,
    }],
    trust: {
      legacyProviders: ['opencode-go'],
      decisions: [],
      revocations: [],
    },
    now: NOW,
  }
  // Base: la fiducia legacy copre il sensibile.
  assert.equal(evaluatePolicy(workerInput).allowed, true)

  trustPolicyCommand(['deny', 'opencode-go'], ctx)
  const deniedView = loadPolicyStore({
    codexHome: env.codexHome,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
  })
  const deniedTrust = policyTrustFromStore(deniedView)
  const deny = deniedTrust.decisions.find(item => item.effect === 'deny')
  assert.equal(deny.kind, 'policy-block')
  assert.equal(deny.provider, 'opencode-go')
  assert.equal(deny.projectKey, PROJECT)
  assert.equal(evaluatePolicy({ ...workerInput, trust: deniedTrust }).allowed, false)

  // Il diniego prevale anche sul consenso esatto al supervisore esterno.
  const supervisorInput = {
    model: GO_FLASH,
    role: 'supervisor',
    risk: 0,
    projectKey: PROJECT,
    mode: 'external-only',
    providerMode: 'external-only',
    allowedModels: [GO_FLASH],
    maxExternalRisk: 0,
    supervisorConsent: {
      model: GO_FLASH,
      projectKey: PROJECT,
      contextApproved: true,
      maxExternalRisk: 0,
    },
    trust: { legacyProviders: ['openai'], decisions: [], revocations: [] },
    now: NOW,
  }
  assert.equal(evaluatePolicy(supervisorInput).allowed, true)
  assert.equal(evaluatePolicy({ ...supervisorInput, trust: deniedTrust }).allowed, false)

  // Un import o un file del repository non possono introdurre fiducia.
  fs.mkdirSync(join(env.projectRoot, '.orchestrator'), { recursive: true })
  fs.writeFileSync(
    join(env.projectRoot, '.orchestrator', 'config.json'),
    JSON.stringify({ trust: { legacyProviders: ['deepseek'] } }))
  const repoView = loadPolicyStore({
    codexHome: env.codexHome,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
  })
  assert.deepEqual(repoView.legacyProviders, ['openai'])
  assert.equal(repoView.decisions.some(item =>
    item.provider === 'deepseek' || item.model === 'deepseek'), false)

  // `trust deny` è deterministico e idempotente.
  const replay = trustPolicyCommand(['deny', 'opencode-go'], ctx)
  assert.equal(replay.replayed, true)
  assert.equal(replay.decisions, deniedView.decisions.length)
})

test('A23 · trust status è leggibile con i badge del contratto', t => {
  const env = sandbox(t)
  const ctx = contextOf(env)

  trustPolicyCommand(['allow', 'deepseek', '--up-to', 'public'], ctx)
  trustPolicyCommand(['allow', 'azienda/worker', '--up-to', 'private'], ctx)
  trustPolicyCommand(['allow', GO_FLASH, '--up-to', 'sensitive'], ctx)
  addPolicyDecisionAdapter(ctx, 'project', {
    effect: 'allow',
    kind: 'supervisor-context',
    model: GO_FLASH,
    role: 'supervisor',
    projectKey: PROJECT,
    contextApproved: true,
    createdAt: NOW,
    source: 'user',
  })
  trustPolicyCommand(['deny', 'ollama'], ctx)

  const view = loadPolicyStore({
    codexHome: env.codexHome,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
  })
  const report = trustStatusReport(view)
  const text = renderTrustStatus(report)
  assert.match(text, /Fiducia/)
  for (const badge of ['public', 'private', 'sensitive', 'negato', 'supervisore approvato']) {
    assert.ok(report.badges.includes(badge), `badge ${badge}`)
    assert.match(text, new RegExp(badge))
  }
  assert.ok(report.effective.includes('openai'))

  // L'adattatore centrale produce lo stesso riepilogo senza scrivere nel repo.
  const integrationReport = integrationTrustStatusReport({
    codexHome: env.codexHome,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
  })
  assert.match(integrationReport.text, /negato/)
  assert.equal(fs.existsSync(join(env.projectRoot, 'ux-policy')), false)
})

test('A23 · trust allow/deny non scrivono con CODEX_HOME dentro il progetto', t => {
  const env = sandbox(t)
  const inside = {
    codexHome: env.projectRoot,
    projectKey: PROJECT,
    projectRoot: env.projectRoot,
    now: NOW,
  }
  assert.throws(() => trustCommandAdapter(
    ['allow', 'deepseek', '--up-to', 'private'], inside),
  exactCode('POLICY_HOME_INSIDE_PROJECT'))
  assert.throws(() => trustCommandAdapter(['deny', 'deepseek'], inside),
    exactCode('POLICY_HOME_INSIDE_PROJECT'))
})

test('A24 · i preset esterni usano DeepSeek V4.1 Flash e mai V4 Pro', () => {
  const names = setupNames()
  assert.ok(names.includes('external-only-go'))
  assert.ok(names.includes('hybrid-go'))

  // Nessun preset include opencode-go/deepseek-v4-pro o un Pro superiore a Flash.
  for (const name of names) {
    const preset = readSetup(name)
    const serialized = JSON.stringify(preset)
    assert.doesNotMatch(serialized, /opencode-go\/deepseek-v4-pro/, name)
    const profile = preset.profiles?.Adaptive ?? {}
    const supervisor = profile.supervisor
    const workerModels = (profile.levels ?? [])
      .map(level => level.external)
      .filter(Boolean)
    if (workerModels.includes('deepseek/deepseek-v4.1-flash')
        && workerModels.includes('deepseek/deepseek-v4-pro')) {
      const supervisorModel = typeof supervisor === 'object' ? supervisor?.model : null
      assert.notEqual(supervisorModel, 'deepseek/deepseek-v4-pro', `${name}: supervisor Pro`)
    }
  }

  const go = readSetup('external-only-go')
  assert.deepEqual(go.providerPolicy.allowedModels, [GO_FLASH])
  assert.deepEqual(go.profiles.Adaptive.supervisor, { model: GO_FLASH, effort: 'max' })
  const goEfforts = new Set()
  for (const level of go.profiles.Adaptive.levels) {
    assert.equal(level.external, GO_FLASH)
    goEfforts.add(level.externalEffort)
  }
  for (const effort of goEfforts) assert.ok(['low', 'high', 'max'].includes(effort))

  const hybrid = readSetup('hybrid-go')
  assert.deepEqual(hybrid.profiles.Adaptive.supervisor, { model: GO_FLASH, effort: 'max' })
  assert.deepEqual(hybrid.providerPolicy.allowedModels, [GO_FLASH])
  const hybridExternal = hybrid.profiles.Adaptive.levels
    .map(level => level.external)
    .filter(Boolean)
  assert.ok(hybridExternal.length > 0)
  for (const model of hybridExternal) assert.equal(model, GO_FLASH)
})

test('A24 · defaults e preset principali seguono il contratto v3 (follow-chat)', () => {
  const defaults = JSON.parse(fs.readFileSync(defaultsFile, 'utf8'))
  const adaptive = defaults.profiles.Adaptive
  assert.equal(adaptive.supervisor, 'follow-chat')
  assert.deepEqual(adaptive.recommendedSupervisor, {
    model: 'gpt-6.3-astra', effort: 'medium',
  })

  for (const name of ['openai-only', 'daily', 'flash-first']) {
    const preset = readSetup(name)
    assert.equal(preset.profiles.Adaptive.supervisor, 'follow-chat', name)
    assert.deepEqual(preset.profiles.Adaptive.recommendedSupervisor, {
      model: 'gpt-6.3-astra', effort: 'medium',
    }, name)
  }

  assert.deepEqual([...FEATURED_PRESETS],
    ['openai-only', 'daily', 'flash-first', 'external-only'])
  assert.equal(isFeaturedPreset('openai-only'), true)
  assert.equal(isFeaturedPreset('daily.json'), true)
  assert.equal(isFeaturedPreset('external-only-go'), true)
  assert.equal(isFeaturedPreset('go-glm-kimi'), false)
  const featured = featuredPresets()
  assert.deepEqual(featured.map(item => item.preset),
    ['openai-only', 'daily', 'flash-first', 'external-only-go'])
})
