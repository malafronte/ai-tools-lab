import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { createHash } from 'node:crypto'
import { dirname, join, relative } from 'node:path'

import {
  SETUP_SCHEMA_VERSION,
  applySetup,
  detectSetup,
  exportPreset,
  importPortablePreset,
  listBackups,
  parsePortablePreset,
  prepareSetup,
  recoverSetup,
  restoreSetup,
  setupPaths,
} from './plugins/codex-orchestrator/ux/setup.mjs'
import {
  createGuideState,
  guideIsBrief,
  reduceGuide,
} from './plugins/codex-orchestrator/ux/setup-guide.mjs'
import {
  runSetupCli,
  setupApplyAdapter,
  setupPrepareAdapter,
} from './plugins/codex-orchestrator/ux/setup-cli.mjs'
import { revokePolicy } from './plugins/codex-orchestrator/ux/policy-store.mjs'
import { policyStorePaths } from './plugins/codex-orchestrator/ux/policy-store.mjs'
import { completionMessage, install } from './install.mjs'

const NOW = '2026-12-21T10:00:00.000Z'
const LATER = '2026-12-21T10:05:00.000Z'
const PROJECT_KEY = 'project_synthetic_setup'
const FLASH = 'deepseek/deepseek-v4.1-flash'
const GO_FLASH = 'opencode-go/deepseek-v4.1-flash'
const ASTRA_EFFORTS = ['low', 'medium', 'high', 'xhigh']

function sandbox(t) {
  const root = fs.mkdtempSync(join(os.tmpdir(), 'cxo-ux-setup-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const codexHome = join(root, 'codex-home')
  const projectRoot = join(root, 'project')
  fs.mkdirSync(codexHome, { recursive: true })
  fs.mkdirSync(join(projectRoot, '.git'), { recursive: true })
  const ctx = {
    schemaVersion: SETUP_SCHEMA_VERSION,
    codexHome,
    projectRoot,
    projectKey: PROJECT_KEY,
    now: NOW,
    env: {},
  }
  return { root, codexHome, projectRoot, ctx }
}

function writeJson(file, value) {
  fs.mkdirSync(dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n')
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

function fileSet(directory) {
  const files = []
  const walk = current => {
    if (!fs.existsSync(current)) return
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name)
      if (entry.isDirectory()) walk(path)
      else files.push(relative(directory, path))
    }
  }
  walk(directory)
  return files.sort()
}

function exactCode(code) {
  return error => {
    assert.equal(error.code, code)
    return true
  }
}

function baseAvailability(extra = {}) {
  return {
    'gpt-6.3-astra': [...ASTRA_EFFORTS],
    'gpt-6.2-sol': ['low', 'medium', 'high', 'xhigh'],
    'gpt-6-luna': ['low', 'medium', 'high', 'xhigh'],
    ...extra,
  }
}

test('UX-04 · rileva factory e prepara Solo OpenAI senza scritture', t => {
  const { ctx, codexHome, projectRoot } = sandbox(t)
  const paths = setupPaths(ctx)
  const detected = detectSetup(ctx)
  assert.equal(detected.setup, 'openai-only')
  assert.equal(detected.source, 'factory')
  assert.equal(detected.summary.mode, 'openai-only')
  assert.equal(detected.writes, false)
  assert.deepEqual(fs.readdirSync(codexHome), [])
  assert.deepEqual(fs.readdirSync(projectRoot), ['.git'])

  const available = baseAvailability()
  const detectedAvailable = detectSetup({ ...ctx, available })
  const openai = detectedAvailable.presets.find(item => item.name === 'openai-only')
  const flash = detectedAvailable.presets.find(item => item.name === 'flash-first')
  assert.equal(openai.compatible, true)
  assert.equal(flash.compatible, false)
  assert.ok(flash.reasons.some(reason => reason.includes(FLASH)))

  const preview = prepareSetup({ ...ctx, scope: 'project', preset: 'openai-only' })
  assert.equal(preview.writes, false)
  assert.match(preview.fingerprint, /^[a-f0-9]{64}$/)
  assert.ok(preview.diff.length > 0)
  assert.deepEqual(preview.simulations.map(item => item.id),
    ['public', 'private', 'sensitive', 'review'])
  assert.equal(fs.existsSync(paths.projectConfig), false)
  assert.equal(fs.existsSync(paths.globalConfig), false)
})

test('UX-05 · guida numerata, cinque schermate, annulla, riprendi e indietro', () => {
  const presets = [
    { name: 'openai-only', mode: 'openai-only', compatible: true, description: 'Solo OpenAI.' },
    { name: 'astra-only', mode: 'openai-only', compatible: true, description: 'Astra coordina.' },
    { name: 'flash-first', mode: 'hybrid', compatible: true, description: 'Astra coordina e Flash lavora.' },
    { name: 'deepseek-only', mode: 'external-only', compatible: true, description: 'Flash coordina.' },
  ]
  let step = reduceGuide(createGuideState(), { type: 'choose', value: 'configure' }, { presets })
  step = reduceGuide(step.state, { type: 'choose', value: 'project' }, { presets })
  step = reduceGuide(step.state, { type: 'choose', value: 'openai-only' }, { presets })
  assert.deepEqual(step.view.choices.map(item => item.value).sort(), ['astra-only', 'openai-only'])
  assert.match(step.view.text, /^1\. /m)
  assert.match(step.view.detail.note, /Solo OpenAI/)
  step = reduceGuide(step.state, { type: 'choose', value: 'astra-only' }, { presets })
  const preview = { applicable: true, fingerprint: 'a'.repeat(64) }
  step = reduceGuide(step.state, { type: 'choose', value: 'apply' }, { presets, preview })
  assert.equal(step.state.step, 'done')
  assert.equal(step.state.decisions, 5)
  assert.equal(guideIsBrief(step.state), true)

  let paused = reduceGuide(createGuideState(), { type: 'choose', value: 'configure' }, { presets })
  paused = reduceGuide(paused.state, { type: 'choose', value: 'project' }, { presets })
  const beforeCancel = paused.state.decisions
  const cancelled = reduceGuide(paused.state, { type: 'cancel' }, { presets })
  assert.equal(cancelled.state.step, 'cancelled')
  const resumed = reduceGuide(cancelled.state, { type: 'resume' }, { presets })
  assert.equal(resumed.state.step, 'routing')
  assert.equal(resumed.state.answers.scope, 'project')
  assert.equal(resumed.state.decisions, beforeCancel)
  const hybrid = reduceGuide(resumed.state, { type: 'choose', value: 'hybrid' }, { presets })
  const back = reduceGuide(hybrid.state, { type: 'back' }, { presets })
  assert.equal(back.state.step, 'routing')
  assert.equal(back.state.answers.scope, 'project')

  const prefilled = reduceGuide(
    createGuideState({ answers: { action: 'configure', routing: 'openai-only' } }),
    { type: 'choose', value: 'project' },
    { presets })
  assert.equal(prefilled.state.step, 'preset')
  assert.deepEqual(prefilled.view.choices.map(item => item.value).sort(), ['astra-only', 'openai-only'])
})

test('UX-04 · A03 ID esatti, due provider per Flash e percorso assente bloccato', t => {
  const { ctx } = sandbox(t)
  const paths = setupPaths({ ...ctx, scope: 'global' })
  writeJson(paths.globalConfig, {
    providerPolicy: {
      mode: 'hybrid',
      allowedModels: [FLASH],
      maxExternalRisk: 1,
    },
  })
  const available = baseAvailability({
    [FLASH]: ['low', 'high', 'max'],
  })
  const detected = detectSetup({ ...ctx, available, routing: 'hybrid' })
  const flashFirst = detected.presets.find(item => item.name === 'flash-first')
  const goDeepseek = detected.presets.find(item => item.name === 'go-deepseek')
  assert.equal(flashFirst.compatible, true)
  assert.deepEqual(flashFirst.externalModels, [FLASH])
  assert.equal(goDeepseek.compatible, false)
  assert.deepEqual(goDeepseek.externalModels, [GO_FLASH])
  assert.ok(goDeepseek.reasons.some(reason => reason.includes(GO_FLASH)))

  const preview = prepareSetup({
    ...ctx,
    scope: 'project',
    preset: 'flash-first',
    available: baseAvailability(),
  })
  const publicSimulation = preview.simulations.find(item => item.id === 'public')
  assert.equal(publicSimulation.status, 'blocked')
  assert.equal(publicSimulation.reason, 'ROUTE_UNAVAILABLE')
  assert.deepEqual(publicSimulation.routes, [])
  assert.ok(publicSimulation.unavailableRoutes.some(route =>
    route.model === FLASH && route.effort === 'high'))
  assert.equal(publicSimulation.unavailableRoutes.some(route => route.model === GO_FLASH), false)
})

test('UX-04 · A04 diff parziale, modifica inefficace, livelli multipli e limiti', t => {
  const { ctx } = sandbox(t)
  const paths = setupPaths({ ...ctx, scope: 'global' })
  const globalPreview = prepareSetup({ ...ctx, scope: 'global', preset: 'flash-first' })
  const globalApplied = applySetup({
    ...ctx,
    scope: 'global',
    preset: 'flash-first',
    fingerprint: globalPreview.fingerprint,
    confirm: true,
  })
  assert.equal(globalApplied.changed, true)
  const globalRaw = fs.readFileSync(paths.globalConfig, 'utf8')

  const parallelPreview = prepareSetup({
    ...ctx,
    scope: 'project',
    patch: { profiles: { Adaptive: { parallel: 2 } } },
  })
  assert.equal(parallelPreview.applicable, true)
  applySetup({
    ...ctx,
    scope: 'project',
    patch: { profiles: { Adaptive: { parallel: 2 } } },
    fingerprint: parallelPreview.fingerprint,
    confirm: true,
  })
  assert.equal(fs.readFileSync(paths.globalConfig, 'utf8'), globalRaw)

  const levelPatch = {
    profiles: { Adaptive: { levels: { 2: { effort: 'xhigh' } } } },
  }
  const levelPreview = prepareSetup({ ...ctx, scope: 'project', patch: levelPatch })
  const levelDiff = levelPreview.diff.find(item =>
    item.path === 'profiles.Adaptive.levels.2.effort')
  assert.ok(levelDiff)
  assert.equal(levelDiff.after, 'xhigh')
  assert.equal(levelDiff.origin, 'project')
  assert.equal(levelDiff.effect, 'ineffective')
  assert.equal(levelDiff.reason, 'route_pinned_by_preset')
  assert.ok(levelDiff.revokes.includes('smart-session-activation'))
  assert.equal(levelPreview.diff.some(item =>
    item.path === 'profiles.Adaptive.parallel'), false)
  assert.equal(levelPreview.after.parallel, 2)
  assert.equal(levelPreview.effects.automaticCeiling, 5)
  assert.deepEqual(levelPreview.effects.requestedLevels, [6, 7])
  applySetup({
    ...ctx,
    scope: 'project',
    patch: levelPatch,
    fingerprint: levelPreview.fingerprint,
    confirm: true,
  })
  assert.equal(fs.readFileSync(paths.globalConfig, 'utf8'), globalRaw)

  const multiplePatch = {
    profiles: { Adaptive: { levels: [{}, { effort: 'high' }] } },
  }
  const multiplePreview = prepareSetup({ ...ctx, scope: 'project', patch: multiplePatch })
  assert.equal(multiplePreview.after.parallel, 2)
  const multipleDiff = multiplePreview.diff.filter(item =>
    item.path.startsWith('profiles.Adaptive.levels.'))
  assert.deepEqual(multipleDiff.map(item => item.path), ['profiles.Adaptive.levels.1.effort'])
  applySetup({
    ...ctx,
    scope: 'project',
    patch: multiplePatch,
    fingerprint: multiplePreview.fingerprint,
    confirm: true,
  })
  const saved = readJson(paths.projectConfig)
  assert.equal(saved.profiles.Adaptive.parallel, 2)
  assert.equal(saved.profiles.Adaptive.levels[2].effort, 'xhigh')
  assert.equal(saved.profiles.Adaptive.levels[1].effort, 'high')

  const rolePreview = prepareSetup({
    ...ctx,
    scope: 'project',
    patch: { profile: 'Balanced' },
  })
  applySetup({
    ...ctx,
    scope: 'project',
    patch: { profile: 'Balanced' },
    fingerprint: rolePreview.fingerprint,
    confirm: true,
  })
  const conversionPreview = prepareSetup({
    ...ctx,
    scope: 'project',
    patch: { profiles: { Adaptive: { levels: { 2: { effort: 'high' } } } } },
  })
  assert.equal(conversionPreview.applicable, false)
  assert.ok(conversionPreview.blockingReasons.some(item =>
    item.code === 'ADAPTIVE_CONVERSION_REQUIRED'))
  assert.equal(conversionPreview.diff.find(item =>
    item.path === 'profiles.Adaptive.levels.2.effort').reason, 'profile_not_active')
  assert.throws(() => applySetup({
    ...ctx,
    scope: 'project',
    patch: { profiles: { Adaptive: { levels: { 2: { effort: 'high' } } } } },
    fingerprint: conversionPreview.fingerprint,
    confirm: true,
  }), exactCode('SETUP_BLOCKED'))
  const converted = prepareSetup({
    ...ctx,
    scope: 'project',
    patch: {
      profile: 'Adaptive',
      profiles: { Adaptive: { levels: { 2: { effort: 'high' } } } },
    },
  })
  assert.equal(converted.applicable, true)

  assert.throws(() => prepareSetup({
    ...ctx,
    scope: 'project',
    patch: { profiles: { Adaptive: { levels: { 5: { effort: 'max' } } } } },
  }), exactCode('SETUP_INVALID_CONFIG'))
})

test('UX-04 · A05 blocco globale, file ostile, import senza consenso ed export portabile', t => {
  const { ctx, codexHome } = sandbox(t)
  const globalPaths = setupPaths({ ...ctx, scope: 'global' })
  const projectPaths = setupPaths({ ...ctx, scope: 'project' })
  writeJson(globalPaths.globalConfig, {
    providerPolicy: { mode: 'openai-only', openaiOnly: true, allowedModels: [], maxExternalRisk: 0 },
  })
  const blocked = prepareSetup({ ...ctx, scope: 'project', preset: 'flash-first' })
  assert.equal(blocked.applicable, false)
  assert.ok(blocked.blockingReasons.some(item => item.code === 'GLOBAL_OPENAI_ONLY'))
  assert.throws(() => applySetup({
    ...ctx,
    scope: 'project',
    preset: 'flash-first',
    fingerprint: blocked.fingerprint,
    confirm: true,
  }), exactCode('SETUP_BLOCKED'))
  assert.equal(fs.existsSync(projectPaths.projectConfig), false)

  const local = prepareSetup({
    ...ctx,
    scope: 'project',
    patch: { profiles: { Adaptive: { parallel: 2 } } },
  })
  assert.equal(local.applicable, true)
  assert.equal(local.after.openaiOnly, true)
  assert.deepEqual(local.after.externalModels, [])

  writeJson(projectPaths.projectConfig, {
    profile: 'Adaptive',
    supervisorConsent: { model: FLASH, contextApproved: true },
  })
  assert.throws(() => detectSetup(ctx), exactCode('SETUP_INVALID_PROJECT_CONFIG'))
  assert.equal(fs.existsSync(join(codexHome, 'orchestrator', 'provider-approvals')), false)
  fs.rmSync(projectPaths.projectConfig, { force: true })

  const second = sandbox(t)
  const secondGlobal = setupPaths({ ...second.ctx, scope: 'global' })
  const secondProject = setupPaths({ ...second.ctx, scope: 'project' })
  const prepared = prepareSetup({ ...second.ctx, scope: 'global', preset: 'flash-first' })
  applySetup({
    ...second.ctx,
    scope: 'global',
    preset: 'flash-first',
    fingerprint: prepared.fingerprint,
    confirm: true,
  })
  const globalConfig = readJson(secondGlobal.globalConfig)
  globalConfig.feedback = { implicit: false }
  globalConfig.learning = { global: false }
  globalConfig.externalCatalog = [{ id: 'azienda/worker', efforts: ['high'] }]
  writeJson(secondGlobal.globalConfig, globalConfig)
  writeJson(secondGlobal.controlsFile, { supervisor: FLASH, sensitive: false })
  const exported = exportPreset({ ...second.ctx, scope: 'global' })
  const serialized = JSON.stringify(exported)
  assert.equal(exported.schemaVersion, 1)
  assert.equal(exported.kind, 'cxo-setup-preset')
  assert.equal(exported.smartDelegation.activation, 'invoked')
  for (const localField of [
    'externalCatalog', 'feedback', 'learning', 'providerApprovals',
    'supervisorConsent', 'projectKey', 'projectRoot', 'codexHome', 'chatRef',
    'azienda/worker',
  ]) {
    assert.equal(serialized.includes(localField), false, localField)
  }
  const portable = parsePortablePreset(exported)
  writeJson(secondGlobal.globalConfig, {})
  const importedPreview = prepareSetup({
    ...second.ctx,
    scope: 'project',
    preset: portable,
    available: baseAvailability({ [FLASH]: ['low', 'high', 'max'] }),
  })
  assert.deepEqual(importedPreview.after.externalModels, [])
  assert.ok(importedPreview.authorizationRequirements.some(item =>
    item.code === 'PROVIDER_APPROVAL_REQUIRED' && item.model === FLASH))
  assert.ok(importedPreview.simulations.every(item => item.status === 'blocked'))
  const importedApplied = applySetup({
    ...second.ctx,
    scope: 'project',
    preset: portable,
    available: baseAvailability({ [FLASH]: ['low', 'high', 'max'] }),
    fingerprint: importedPreview.fingerprint,
    confirm: true,
  })
  assert.equal(importedApplied.changed, true)
  assert.equal(fs.existsSync(secondGlobal.approvalFile), false)
  assert.equal(fs.existsSync(secondGlobal.controlsFile), true)

  const third = sandbox(t)
  const thirdPreview = prepareSetup({ ...third.ctx, scope: 'global', preset: portable })
  assert.deepEqual(thirdPreview.after.externalModels, [])
  assert.ok(thirdPreview.authorizationRequirements.some(item =>
    item.code === 'GLOBAL_PROVIDER_APPROVAL_SEPARATE'))
  applySetup({
    ...third.ctx,
    scope: 'global',
    preset: portable,
    fingerprint: thirdPreview.fingerprint,
    confirm: true,
  })
  const thirdConfig = readJson(setupPaths({ ...third.ctx, scope: 'global' }).globalConfig)
  assert.deepEqual(thirdConfig.providerPolicy.allowedModels, [])
  assert.equal(fs.existsSync(setupPaths({ ...third.ctx, scope: 'project' }).approvalFile), false)

  assert.throws(() => importPortablePreset({
    schemaVersion: 2,
    kind: 'cxo-setup-preset',
  }), exactCode('SETUP_UNSUPPORTED_SCHEMA'))
  assert.throws(() => importPortablePreset({
    schemaVersion: 1,
    kind: 'cxo-setup-preset',
    trust: { legacyProviders: ['deepseek'] },
  }), exactCode('SETUP_CONSENT_FORBIDDEN'))
})

test('UX-04 · A06 policy, revoca puntuale e nessun trasferimento fra provider', t => {
  const { ctx, codexHome } = sandbox(t)
  const paths = setupPaths({ ...ctx, scope: 'global' })
  writeJson(paths.globalConfig, {
    providerPolicy: {
      mode: 'hybrid',
      allowedModels: [FLASH, GO_FLASH],
      maxExternalRisk: 1,
    },
  })
  writeJson(join(codexHome, 'orchestrator', 'sensitive-trust', 'global.json'), {
    providers: ['openai', 'deepseek'],
  })
  const revocation = revokePolicy({
    codexHome: ctx.codexHome,
    projectKey: ctx.projectKey,
    projectRoot: ctx.projectRoot,
    scope: 'global',
    target: { model: FLASH, role: 'worker', risk: 0 },
    now: NOW,
    eventId: 'rev_synthetic_flash_worker',
  })
  assert.equal(revocation.replayed, false)
  const revocationsFile = policyStorePaths({
    codexHome: ctx.codexHome,
    projectKey: ctx.projectKey,
    projectRoot: ctx.projectRoot,
  }).revocations
  const revocationsBefore = fs.readFileSync(revocationsFile, 'utf8')
  const detected = detectSetup(ctx)
  assert.ok(detected.legacyTrust.coveredModels.includes(FLASH))
  assert.equal(detected.legacyTrust.providers.includes('opencode-go'), false)

  const denied = prepareSetup({
    ...ctx,
    scope: 'project',
    preset: 'flash-first',
    available: baseAvailability({ [FLASH]: ['low', 'high', 'max'] }),
  })
  assert.equal(denied.after.policy.revocations, 1)
  assert.deepEqual(denied.after.policy.legacyProviders, ['openai', 'deepseek'])
  assert.equal(denied.preserved.revocations, true)
  assert.equal(denied.simulations.find(item => item.id === 'public').status, 'blocked')
  const trustedSensitive = denied.simulations.find(item => item.id === 'sensitive')
  assert.equal(trustedSensitive.status, 'planned')
  assert.ok(trustedSensitive.routes.some(route => route.model === FLASH))

  const otherProvider = prepareSetup({
    ...ctx,
    scope: 'project',
    preset: 'go-deepseek',
    available: baseAvailability({ [GO_FLASH]: ['low', 'high', 'max'] }),
  })
  const accepted = otherProvider.simulations.find(item => item.id === 'public')
  assert.equal(accepted.status, 'planned')
  assert.equal(accepted.routes[0].model, GO_FLASH)
  assert.equal(accepted.routes.some(route => route.model === FLASH), false)
  const untrustedSensitive = otherProvider.simulations.find(item => item.id === 'sensitive')
  assert.equal(untrustedSensitive.routes.some(route => route.model === GO_FLASH), false)
  assert.equal(fs.readFileSync(revocationsFile, 'utf8'), revocationsBefore)
})

test('UX-04 · A07 anteprima obsoleta, lock, doppia conferma, backup e journal', t => {
  const { ctx } = sandbox(t)
  const paths = setupPaths({ ...ctx, scope: 'project' })
  const patchTwo = { profiles: { Adaptive: { parallel: 2 } } }
  const first = prepareSetup({ ...ctx, scope: 'project', patch: patchTwo })
  const appliedFirst = applySetup({
    ...ctx,
    scope: 'project',
    patch: patchTwo,
    fingerprint: first.fingerprint,
    confirm: true,
  })
  assert.equal(appliedFirst.changed, true)
  assert.equal(listBackups({ ...ctx, scope: 'project' }).length, 1)
  const repeated = applySetup({
    ...ctx,
    scope: 'project',
    patch: patchTwo,
    fingerprint: first.fingerprint,
    confirm: true,
  })
  assert.equal(repeated.changed, false)
  assert.equal(repeated.idempotent, true)
  assert.equal(listBackups({ ...ctx, scope: 'project' }).length, 1)

  const parallelTwoRaw = fs.readFileSync(paths.projectConfig, 'utf8')
  const patchThree = { profiles: { Adaptive: { parallel: 3 } } }
  const second = prepareSetup({ ...ctx, scope: 'project', patch: patchThree })
  const changedExternally = readJson(paths.projectConfig)
  changedExternally.enabled = false
  writeJson(paths.projectConfig, changedExternally)
  assert.throws(() => applySetup({
    ...ctx,
    scope: 'project',
    patch: patchThree,
    fingerprint: second.fingerprint,
    confirm: true,
  }), exactCode('STALE_PREVIEW'))

  fs.writeFileSync(paths.projectConfig, parallelTwoRaw)
  fs.mkdirSync(dirname(paths.lock), { recursive: true })
  fs.writeFileSync(paths.lock, 'synthetic\n')
  assert.throws(() => applySetup({
    ...ctx,
    scope: 'project',
    patch: patchThree,
    fingerprint: second.fingerprint,
    confirm: true,
  }), exactCode('SETUP_BUSY'))
  fs.rmSync(paths.lock, { force: true })

  const appliedSecond = applySetup({
    ...ctx,
    now: LATER,
    scope: 'project',
    patch: patchThree,
    fingerprint: second.fingerprint,
    confirm: true,
  })
  assert.equal(appliedSecond.changed, true)
  assert.equal(listBackups({ ...ctx, scope: 'project' }).length, 2)

  revokePolicy({
    codexHome: ctx.codexHome,
    projectKey: ctx.projectKey,
    projectRoot: ctx.projectRoot,
    scope: 'global',
    target: { model: FLASH, role: 'worker', risk: 0 },
    now: NOW,
    eventId: 'rev_synthetic_before_restore',
  })
  const revocationFile = policyStorePaths({
    codexHome: ctx.codexHome,
    projectKey: ctx.projectKey,
    projectRoot: ctx.projectRoot,
  }).revocations
  const revocationBeforeRestore = fs.readFileSync(revocationFile, 'utf8')
  const restorePreview = restoreSetup({ ...ctx, scope: 'project' })
  assert.equal(restorePreview.dryRun, true)
  assert.equal(restorePreview.backupId, appliedSecond.backupId)
  assert.equal(restorePreview.after.policy.revocations, 1)
  const restored = restoreSetup({
    ...ctx,
    scope: 'project',
    fingerprint: restorePreview.fingerprint,
    confirm: true,
  })
  assert.equal(restored.changed, true)
  assert.equal(readJson(paths.projectConfig).profiles.Adaptive.parallel, 2)
  assert.equal(fs.readFileSync(revocationFile, 'utf8'), revocationBeforeRestore)
  assert.equal(fs.existsSync(paths.journal), false)

  const currentRaw = fs.readFileSync(paths.projectConfig, 'utf8')
  const afterText = JSON.stringify({ ...readJson(paths.projectConfig), enabled: false }, null, 2) + '\n'
  const backupId = 'journal-synthetic-1'
  const backupFile = join(paths.backups, `${backupId}.json`)
  fs.mkdirSync(paths.backups, { recursive: true })
  writeJson(backupFile, {
    schemaVersion: 1,
    kind: 'cxo-setup-backup',
    backupId,
    scope: 'project',
    projectKey: ctx.projectKey,
    createdAt: NOW,
    existed: true,
    raw: currentRaw,
    beforeHash: sha256(currentRaw),
    setup: 'custom',
  })
  const journal = {
    schemaVersion: 1,
    kind: 'cxo-setup-journal',
    transactionId: backupId,
    scope: 'project',
    projectKey: ctx.projectKey,
    target: paths.config,
    backupFile,
    beforeExisted: true,
    beforeHash: sha256(currentRaw),
    afterExists: true,
    afterHash: sha256(afterText),
    revokeSmart: false,
    state: 'writing',
    createdAt: NOW,
  }
  fs.mkdirSync(dirname(paths.journal), { recursive: true })
  writeJson(paths.journal, journal)
  fs.writeFileSync(paths.projectConfig, '{"profile":')
  const rolledBack = recoverSetup({ ...ctx, scope: 'project' })
  assert.equal(rolledBack.recovered, 'rolled_back')
  assert.equal(fs.readFileSync(paths.projectConfig, 'utf8'), currentRaw)
  assert.equal(fs.existsSync(paths.journal), false)

  writeJson(paths.journal, journal)
  fs.writeFileSync(paths.projectConfig, afterText)
  const committed = recoverSetup({ ...ctx, scope: 'project' })
  assert.equal(committed.recovered, 'committed')
  assert.equal(fs.readFileSync(paths.projectConfig, 'utf8'), afterText)
  assert.equal(fs.existsSync(paths.journal), false)
})

test('UX-04 · A08 simulazioni pure, Smart, parallelismo, H e limiti review', t => {
  const { ctx, codexHome, projectRoot } = sandbox(t)
  const paths = setupPaths({ ...ctx, scope: 'global' })
  writeJson(paths.globalConfig, {
    providerPolicy: {
      mode: 'hybrid',
      allowedModels: [FLASH],
      maxExternalRisk: 1,
    },
  })
  const available = baseAvailability({ [FLASH]: ['low', 'high', 'max'] })
  const codexFilesBefore = fileSet(codexHome)
  const preview = prepareSetup({
    ...ctx,
    scope: 'project',
    preset: 'flash-first',
    patch: { profiles: { Adaptive: { parallel: 2 } } },
    available,
  })
  const byId = Object.fromEntries(preview.simulations.map(item => [item.id, item]))
  assert.deepEqual(Object.keys(byId), ['public', 'private', 'sensitive', 'review'])
  assert.equal(byId.public.status, 'planned')
  assert.equal(byId.private.status, 'planned')
  assert.equal(byId.sensitive.status, 'blocked')
  assert.equal(byId.review.status, 'planned')
  assert.equal(byId.review.initialLevel, 4)
  assert.deepEqual(byId.review.routes, [{
    provider: 'deepseek',
    model: FLASH,
    effort: 'max',
  }])
  assert.equal(preview.effects.parallel, 2)
  assert.equal(preview.effects.smart.enabled, false)
  assert.equal(preview.effects.smart.activation, 'invoked')
  assert.equal(preview.effects.help.protocol, 'H1/H2')
  assert.equal(preview.effects.help.loop.maxAttempts, 2)
  assert.equal(preview.effects.review.maxRounds, 2)
  assert.equal(preview.effects.review.maxFixPasses, 1)
  assert.equal(preview.effects.review.maxFixAttemptsPerFinding, 1)
  assert.equal(preview.effects.review.maxReviewRetries, 0)
  assert.deepEqual(preview.effects.consumptions, {
    workers: 0, budget: 0, consents: 0, requestsH: 0,
  })
  for (const item of preview.simulations) {
    assert.ok(item.initialLevel === null || item.initialLevel <= 5)
  }
  assert.equal(fs.existsSync(paths.projectConfig), false)
  assert.deepEqual(fileSet(codexHome), codexFilesBefore)
  assert.deepEqual(fs.readdirSync(projectRoot), ['.git'])
})

test('UX-05 · adattatore CLI two-phase, adapter diretti e backup', t => {
  const { ctx } = sandbox(t)
  const detected = runSetupCli(['verify'], ctx)
  assert.equal(detected.setup, 'openai-only')
  const patch = { profiles: { Adaptive: { parallel: 2 } } }
  const preview = runSetupCli([
    'prepare', '--scope=project', '--patch', JSON.stringify(patch),
  ], ctx)
  assert.equal(preview.writes, false)
  const applied = runSetupCli([
    'apply', '--scope', 'project', '--patch', JSON.stringify(patch),
    '--fingerprint', preview.fingerprint, '--confirm',
  ], ctx)
  assert.equal(applied.changed, true)
  assert.equal(runSetupCli(['verify'], ctx).summary.parallel, 2)
  assert.equal(runSetupCli(['backups', '--scope', 'project'], ctx).length, 1)
  assert.deepEqual(runSetupCli(['recover', '--scope', 'project'], ctx), { recovered: false })

  const adapterPatch = { profiles: { Adaptive: { parallel: 4 } } }
  const adapterPreview = setupPrepareAdapter(ctx, { scope: 'project', patch: adapterPatch })
  const adapterApplied = setupApplyAdapter(ctx, {
    scope: 'project',
    patch: adapterPatch,
    fingerprint: adapterPreview.fingerprint,
  })
  assert.equal(adapterApplied.changed, true)
  const exported = runSetupCli(['export', '--scope', 'project'], ctx)
  assert.equal(exported.operation, 'export')
  assert.equal(exported.preset.kind, 'cxo-setup-preset')
})

test('UX-05 · A01 messaggi installer, anteprima distinta e nessuna scrittura', t => {
  const { root } = sandbox(t)
  const fresh = completionMessage({ version: '2.14.0' })
  assert.match(fresh, /^Installato codex-orchestrator@orchestrator-local 2\.14\.0/m)
  assert.match(fresh, /Verifica: codex-orchestrator status/)
  assert.match(fresh, /Avvia \$orchestrator-setup per configurare il plugin o rivedere le tue scelte\./)
  assert.doesNotMatch(fresh, /Apri una nuova chat|hook eseguito/i)
  const updated = completionMessage({ version: '2.14.0', updated: true })
  assert.match(updated, /setup esistente è stato conservato/)
  assert.match(updated, /Avvia \$orchestrator-setup/)
  const dry = completionMessage({ version: '2.14.0', dryRun: true, updated: true })
  assert.match(dry, /^\[ANTEPRIMA\]/)
  assert.doesNotMatch(dry, /^Installato codex-orchestrator/m)

  const home = join(root, 'install-home')
  fs.mkdirSync(home, { recursive: true })
  const calls = []
  const fakeRun = (cmd, args) => {
    calls.push([cmd, ...args].join(' '))
    if (cmd === 'codex' && args[0] === '--version') return 'codex-cli synthetic\n'
    if (cmd === 'codex' && args[0] === 'plugin' && args[1] === 'list') {
      return JSON.stringify({ installed: [] })
    }
    if (cmd === 'codex' && args[0] === 'plugin' && args[1] === 'marketplace'
        && args[2] === 'list') {
      return JSON.stringify({ marketplaces: [] })
    }
    return ''
  }
  install(['--dry-run', '--skip-shell', '--skip-tests'], fakeRun, home)
  assert.deepEqual(calls, [
    'codex --version',
    'codex plugin list --json',
    'codex plugin marketplace list --json',
  ])
  assert.deepEqual(fs.readdirSync(home), [])
})
