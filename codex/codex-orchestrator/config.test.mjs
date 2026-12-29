import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'

import {
  PRESET_NAMES,
  PRESETS,
  SCHEMA_VERSION,
  TIERS,
  applyPreset,
  defaultConfig,
  loadConfig,
  loadConfigWithMeta,
  migrateLegacyConfig,
  resolvePresetName,
  setEnabled,
  setTier,
} from './plugins/codex-orchestrator/config.mjs'

function makeTempEnv(t) {
  const base = fs.mkdtempSync(join(os.tmpdir(), 'cxo-v4-config-'))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const codexHome = join(base, 'codex-home')
  const projectRoot = join(base, 'project')
  fs.mkdirSync(codexHome, { recursive: true })
  fs.mkdirSync(projectRoot, { recursive: true })
  return { base, codexHome, projectRoot }
}

test('config vuota → default openai senza campi di rischio/consenso/trust', (t) => {
  const { codexHome, projectRoot } = makeTempEnv(t)
  const meta = loadConfigWithMeta(codexHome, projectRoot)
  assert.equal(meta.sources.global, false)
  assert.equal(meta.sources.project, false)
  assert.deepEqual(meta.warnings, [])
  assert.equal(meta.config.schemaVersion, SCHEMA_VERSION)
  assert.equal(meta.config.preset, 'openai')
  assert.equal(meta.config.enabled, true)
  assert.equal(meta.config.maxDepth, 2)
  assert.equal(meta.config.tiers.fast.model, 'gpt-6-luna')
  assert.equal(meta.config.tiers.escalation.model, 'gpt-6.3-astra')
  for (const forbidden of ['providerPolicy', 'openaiOnly', 'maxExternalRisk', 'smartDelegation', 'reviewLoop', 'trust', 'consents']) {
    assert.equal(Object.hasOwn(meta.config, forbidden), false)
  }
})

test('tutti i 3 preset v4 hanno le 4 fasce complete e alias legacy risolti', () => {
  assert.deepEqual(PRESET_NAMES, ['openai', 'hybrid', 'external'])
  for (const name of PRESET_NAMES) {
    const cfg = defaultConfig(name)
    assert.equal(cfg.preset, name)
    for (const tier of TIERS) {
      assert.equal(typeof cfg.tiers[tier].model, 'string')
      assert.equal(typeof cfg.tiers[tier].effort, 'string')
      assert.ok(Array.isArray(cfg.tiers[tier].fallbacks))
      assert.equal(cfg.tiers[tier].model, PRESETS[name][tier].model)
    }
  }
  assert.equal(resolvePresetName('daily'), 'hybrid')
  assert.equal(resolvePresetName('openai-only'), 'openai')
  assert.equal(resolvePresetName('external-only-go'), 'external')
  assert.throws(() => resolvePresetName('non-esiste'), /Preset sconosciuto/)
})

test('migrazione automatica in memoria da config 3.x reale (hybrid) e daily', () => {
  const realLegacy = {
    profiles: {
      Adaptive: {
        supervisor: 'follow-chat',
        levels: [
          { model: 'gpt-6.3-astra', effort: 'low', external: 'deepseek/deepseek-v4.1-flash', externalEffort: 'low' },
        ],
      },
    },
    smartDelegation: { enabled: true, activation: 'auto' },
    profile: 'Adaptive',
    loop: { maxAttempts: 2 },
    providerPolicy: { mode: 'hybrid', allowedModels: ['deepseek/deepseek-v4.1-flash'], maxExternalRisk: 1 },
  }
  const migrated = migrateLegacyConfig(realLegacy)
  assert.equal(migrated.migrated, true)
  assert.equal(migrated.data.preset, 'hybrid')
  for (const forbidden of ['providerPolicy', 'smartDelegation', 'loop', 'maxExternalRisk']) {
    assert.equal(Object.hasOwn(migrated.data, forbidden), false)
  }

  const daily = migrateLegacyConfig({ preset: 'daily', openaiOnly: false })
  assert.equal(daily.data.preset, 'hybrid')

  const externalOnly = migrateLegacyConfig({ providerPolicy: { mode: 'external-only' } })
  assert.equal(externalOnly.data.preset, 'external')
})

test('merge progetto-su-globale senza approvazioni aggiuntive', (t) => {
  const { codexHome, projectRoot } = makeTempEnv(t)
  const globalFile = join(codexHome, 'orchestrator', 'config.json')
  const projectFile = join(projectRoot, '.orchestrator', 'config.json')

  applyPreset(globalFile, 'openai', { scope: 'global' })
  applyPreset(projectFile, 'hybrid', { scope: 'project' })

  const cfg = loadConfig(codexHome, projectRoot)
  assert.equal(cfg.preset, 'hybrid')
  assert.equal(cfg.tiers.fast.model, 'deepseek/deepseek-v4.1-flash')
  assert.equal(cfg.tiers.escalation.model, 'gpt-6.3-astra')
  assert.equal(cfg.enabled, true)

  // Override di una sola fascia nel progetto → custom senza perdere le altre fasce.
  setTier(projectFile, 'fast', 'openrouter/deepseek-flash-latest', 'low', {
    scope: 'project',
    baseConfig: cfg,
  })
  const updated = loadConfig(codexHome, projectRoot)
  assert.equal(updated.preset, 'custom')
  assert.equal(updated.tiers.fast.model, 'openrouter/deepseek-flash-latest')
  assert.equal(updated.tiers.standard.model, 'deepseek/deepseek-v4.1-flash')
})

test('setEnabled e gestione JSON corrotto in sola lettura', (t) => {
  const { codexHome, projectRoot } = makeTempEnv(t)
  const globalFile = join(codexHome, 'orchestrator', 'config.json')

  setEnabled(globalFile, false, { scope: 'global' })
  assert.equal(loadConfig(codexHome, projectRoot).enabled, false)

  setEnabled(globalFile, true, { scope: 'global' })
  assert.equal(loadConfig(codexHome, projectRoot).enabled, true)

  fs.writeFileSync(globalFile, '{ json rotto', 'utf8')
  const meta = loadConfigWithMeta(codexHome, projectRoot)
  assert.equal(meta.config.preset, 'openai')
  assert.equal(meta.warnings.length, 1)
})
