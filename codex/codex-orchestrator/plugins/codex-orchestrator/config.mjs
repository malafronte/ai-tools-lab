// Configurazione unica v4 per Codex Orchestrator (cxo).
// Un solo concetto: Preset (openai | hybrid | external | custom).
// loadConfig e loadConfigWithMeta sono strettamente in sola lettura.

import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { homedir } from 'node:os'

export const SCHEMA_VERSION = 4

export const TIERS = Object.freeze(['fast', 'standard', 'strong', 'escalation'])
export const ROLES = Object.freeze([
  'explore', 'docs', 'test', 'develop', 'debug', 'review', 'coordinator',
])
export const EFFORTS = Object.freeze(['low', 'medium', 'high', 'xhigh', 'max', 'ultra'])
export const PRESET_NAMES = Object.freeze(['openai', 'hybrid', 'external'])

export const DEFAULT_ROLE_DEFAULTS = Object.freeze({
  explore: 'fast',
  docs: 'fast',
  test: 'standard',
  develop: 'standard',
  debug: 'strong',
  review: 'strong',
  coordinator: 'standard',
})

export const PRESETS = Object.freeze({
  openai: Object.freeze({
    fast: Object.freeze({
      model: 'gpt-6-luna',
      effort: 'low',
      fallbacks: Object.freeze([
        Object.freeze({ model: 'gpt-6.2-sol', effort: 'low' }),
      ]),
    }),
    standard: Object.freeze({
      model: 'gpt-6.2-sol',
      effort: 'medium',
      fallbacks: Object.freeze([
        Object.freeze({ model: 'gpt-6-luna', effort: 'high' }),
      ]),
    }),
    strong: Object.freeze({
      model: 'gpt-6.2-sol',
      effort: 'xhigh',
      fallbacks: Object.freeze([
        Object.freeze({ model: 'gpt-6.3-astra', effort: 'medium' }),
      ]),
    }),
    escalation: Object.freeze({
      model: 'gpt-6.3-astra',
      effort: 'high',
      fallbacks: Object.freeze([
        Object.freeze({ model: 'gpt-6.3-astra', effort: 'xhigh' }),
      ]),
    }),
  }),
  hybrid: Object.freeze({
    fast: Object.freeze({
      model: 'deepseek/deepseek-v4.1-flash',
      effort: 'low',
      fallbacks: Object.freeze([
        Object.freeze({ model: 'gpt-6-luna', effort: 'low' }),
      ]),
    }),
    standard: Object.freeze({
      model: 'deepseek/deepseek-v4.1-flash',
      effort: 'high',
      fallbacks: Object.freeze([
        Object.freeze({ model: 'gpt-6.2-sol', effort: 'medium' }),
      ]),
    }),
    strong: Object.freeze({
      model: 'deepseek/deepseek-v4.1-flash',
      effort: 'max',
      fallbacks: Object.freeze([
        Object.freeze({ model: 'gpt-6.3-astra', effort: 'medium' }),
      ]),
    }),
    escalation: Object.freeze({
      model: 'gpt-6.3-astra',
      effort: 'high',
      fallbacks: Object.freeze([
        Object.freeze({ model: 'gpt-6.3-astra', effort: 'xhigh' }),
      ]),
    }),
  }),
  external: Object.freeze({
    fast: Object.freeze({
      model: 'deepseek/deepseek-v4.1-flash',
      effort: 'low',
      fallbacks: Object.freeze([
        Object.freeze({ model: 'openrouter/deepseek-flash-latest', effort: 'low' }),
      ]),
    }),
    standard: Object.freeze({
      model: 'deepseek/deepseek-v4.1-flash',
      effort: 'high',
      fallbacks: Object.freeze([
        Object.freeze({ model: 'openrouter/deepseek-flash-latest', effort: 'high' }),
      ]),
    }),
    strong: Object.freeze({
      model: 'deepseek/deepseek-v4.1-flash',
      effort: 'max',
      fallbacks: Object.freeze([
        Object.freeze({ model: 'deepseek/deepseek-v4-pro', effort: 'high' }),
      ]),
    }),
    escalation: Object.freeze({
      model: 'deepseek/deepseek-v4-pro',
      effort: 'high',
      fallbacks: Object.freeze([
        Object.freeze({ model: 'deepseek/deepseek-v4-pro', effort: 'max' }),
      ]),
    }),
  }),
})

export const LEGACY_PRESET_ALIASES = Object.freeze({
  'daily': 'hybrid',
  'flash-first': 'hybrid',
  'flash-first-openrouter': 'hybrid',
  'astra-first': 'hybrid',
  'astra-first-openrouter': 'hybrid',
  'hybrid-azienda': 'hybrid',
  'hybrid-go': 'hybrid',
  'openai-only': 'openai',
  'astra-only': 'openai',
  'external-only-go': 'external',
  'deepseek-only': 'external',
  'deepseek-api-public': 'external',
  'deepseek-openrouter-public': 'external',
  'go-deepseek': 'external',
  'go-glm-kimi': 'external',
  'free-public': 'external',
})

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function isValidModel(value) {
  return typeof value === 'string' && value.length > 0 && !/\s/.test(value)
}

function cloneTiers(tiers) {
  const out = {}
  for (const tier of TIERS) {
    const entry = tiers[tier]
    out[tier] = {
      model: entry.model,
      effort: entry.effort,
      fallbacks: Array.isArray(entry.fallbacks)
        ? entry.fallbacks.map(fb => ({ model: fb.model, effort: fb.effort }))
        : [],
    }
  }
  return out
}

function normalizeFallbacks(value) {
  if (!Array.isArray(value)) return undefined
  return value
    .filter(item => isPlainObject(item) && isValidModel(item.model) && EFFORTS.includes(item.effort))
    .map(item => ({ model: item.model, effort: item.effort }))
}

function normalizeTierPatch(rawTiers) {
  if (!isPlainObject(rawTiers)) return null
  const patch = {}
  for (const tier of TIERS) {
    const entry = rawTiers[tier]
    if (!isPlainObject(entry)) continue
    const normalized = {}
    if (isValidModel(entry.model)) normalized.model = entry.model
    if (EFFORTS.includes(entry.effort)) normalized.effort = entry.effort
    const fbs = normalizeFallbacks(entry.fallbacks)
    if (fbs !== undefined) normalized.fallbacks = fbs
    if (Object.keys(normalized).length > 0) patch[tier] = normalized
  }
  return Object.keys(patch).length > 0 ? patch : null
}

function normalizeRoleDefaults(rawRoles) {
  if (!isPlainObject(rawRoles)) return null
  const patch = {}
  for (const role of ROLES) {
    const tier = rawRoles[role]
    if (TIERS.includes(tier)) patch[role] = tier
  }
  return Object.keys(patch).length > 0 ? patch : null
}

export function resolveCodexHome(env = process.env) {
  const custom = env?.CODEX_HOME
  if (typeof custom === 'string' && custom.trim().length > 0) {
    return resolve(custom.trim())
  }
  return join(homedir(), '.codex')
}

export function findProjectRoot(cwd = process.cwd()) {
  let current = resolve(cwd)
  let standalone = null
  while (true) {
    if (fs.existsSync(join(current, '.git'))) return current
    if (standalone === null && fs.existsSync(join(current, '.orchestrator', 'config.json'))) {
      standalone = current
    }
    const parent = dirname(current)
    if (parent === current) return standalone ?? resolve(cwd)
    current = parent
  }
}

export function configPaths(codexHome, projectRoot) {
  return {
    global: join(resolve(codexHome), 'orchestrator', 'config.json'),
    project: join(resolve(projectRoot), '.orchestrator', 'config.json'),
  }
}

export function resolvePresetName(name) {
  if (typeof name !== 'string' || name.trim().length === 0) {
    const err = new Error('Indicare un nome di preset valido: openai, hybrid, external')
    err.code = 'INVALID_PRESET'
    throw err
  }
  const key = name.trim().toLowerCase()
  if (Object.hasOwn(PRESETS, key)) return key
  if (Object.hasOwn(LEGACY_PRESET_ALIASES, key)) return LEGACY_PRESET_ALIASES[key]
  const err = new Error(`Preset sconosciuto: «${name}». Preset disponibili: ${PRESET_NAMES.join(', ')}`)
  err.code = 'INVALID_PRESET'
  throw err
}

export function defaultConfig(preset = 'openai') {
  const resolved = resolvePresetName(preset)
  return {
    schemaVersion: SCHEMA_VERSION,
    enabled: true,
    preset: resolved,
    maxDepth: 2,
    parallel: 3,
    tiers: cloneTiers(PRESETS[resolved]),
    roleDefaults: { ...DEFAULT_ROLE_DEFAULTS },
    analytics: { enabled: true },
  }
}

function tryResolvePreset(value) {
  if (typeof value !== 'string') return null
  const key = value.trim().toLowerCase()
  if (Object.hasOwn(PRESETS, key)) return key
  if (Object.hasOwn(LEGACY_PRESET_ALIASES, key)) return LEGACY_PRESET_ALIASES[key]
  return null
}

function hasExternalModelsInLegacy(raw) {
  if (Array.isArray(raw.externalModels) && raw.externalModels.some(m => typeof m === 'string' && m.includes('/'))) {
    return true
  }
  const allowed = raw.providerPolicy?.allowedModels
  if (Array.isArray(allowed) && allowed.some(m => typeof m === 'string' && m.includes('/'))) {
    return true
  }
  const levels = raw.profiles?.Adaptive?.levels
  if (Array.isArray(levels) && levels.some(row => typeof row?.external === 'string' && row.external.includes('/'))) {
    return true
  }
  return false
}

export function migrateLegacyConfig(raw) {
  if (!isPlainObject(raw)) return { migrated: false, fromVersion: null, data: {} }

  if (raw.schemaVersion === SCHEMA_VERSION) {
    const data = {}
    if (typeof raw.enabled === 'boolean') data.enabled = raw.enabled
    if (typeof raw.preset === 'string') {
      const resolved = raw.preset === 'custom' ? 'custom' : tryResolvePreset(raw.preset)
      if (resolved) data.preset = resolved
    }
    if (Number.isInteger(raw.maxDepth) && raw.maxDepth >= 1 && raw.maxDepth <= 2) {
      data.maxDepth = raw.maxDepth
    }
    if (Number.isInteger(raw.parallel) && raw.parallel >= 1 && raw.parallel <= 16) {
      data.parallel = raw.parallel
    }
    const tiers = normalizeTierPatch(raw.tiers)
    if (tiers) data.tiers = tiers
    const roleDefaults = normalizeRoleDefaults(raw.roleDefaults)
    if (roleDefaults) data.roleDefaults = roleDefaults
    if (isPlainObject(raw.analytics) && typeof raw.analytics.enabled === 'boolean') {
      data.analytics = { enabled: raw.analytics.enabled }
    }
    return { migrated: false, fromVersion: SCHEMA_VERSION, data }
  }

  // Migrazione automatica in memoria da config 3.x / 2.x (o senza schemaVersion).
  // Tutti i campi di rischio, consenso, trust, smartDelegation e reviewLoop vengono ignorati.
  const data = {}
  const explicitPreset = tryResolvePreset(raw.preset)
  const mode = raw.providerMode ?? raw.providerPolicy?.mode
  const openaiOnly = raw.openaiOnly === true || raw.providerPolicy?.openaiOnly === true
  if (explicitPreset) {
    data.preset = explicitPreset
  } else if (mode === 'external-only') {
    data.preset = 'external'
  } else if (mode === 'hybrid') {
    data.preset = 'hybrid'
  } else if (mode === 'openai-only' || openaiOnly) {
    data.preset = 'openai'
  } else if (hasExternalModelsInLegacy(raw)) {
    data.preset = 'hybrid'
  } else {
    data.preset = 'openai'
  }

  if (typeof raw.enabled === 'boolean') data.enabled = raw.enabled
  if (Number.isInteger(raw.maxDepth) && raw.maxDepth >= 1 && raw.maxDepth <= 2) {
    data.maxDepth = raw.maxDepth
  }
  const parallel = Number.isInteger(raw.parallel)
    ? raw.parallel
    : raw.profiles?.Adaptive?.parallel
  if (Number.isInteger(parallel) && parallel >= 1 && parallel <= 16) {
    data.parallel = parallel
  }
  if (isPlainObject(raw.analytics) && typeof raw.analytics.enabled === 'boolean') {
    data.analytics = { enabled: raw.analytics.enabled }
  }

  return {
    migrated: true,
    fromVersion: raw.schemaVersion ?? 3,
    data,
  }
}

function readJsonOptional(filePath) {
  let stat
  try {
    stat = fs.lstatSync(filePath, { throwIfNoEntry: false })
  } catch (error) {
    return { exists: false, data: null, warning: `Impossibile leggere ${filePath}: ${error.code ?? error.message}` }
  }
  if (!stat) return { exists: false, data: null, warning: null }
  if (stat.isSymbolicLink() || !stat.isFile()) {
    return { exists: false, data: null, warning: `Percorso ignorato (non è un file regolare): ${filePath}` }
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '')
    const parsed = JSON.parse(raw)
    if (!isPlainObject(parsed)) {
      return { exists: true, data: null, warning: `Configurazione non valida (atteso oggetto JSON): ${filePath}` }
    }
    return { exists: true, data: parsed, warning: null }
  } catch (error) {
    return { exists: true, data: null, warning: `JSON non valido in ${filePath}: ${error.message}` }
  }
}

function applyLayer(base, layerData) {
  const next = {
    schemaVersion: SCHEMA_VERSION,
    enabled: base.enabled,
    preset: base.preset,
    maxDepth: base.maxDepth,
    parallel: base.parallel,
    tiers: cloneTiers(base.tiers),
    roleDefaults: { ...base.roleDefaults },
    analytics: { ...base.analytics },
  }

  if (typeof layerData.preset === 'string') {
    if (layerData.preset === 'custom') {
      next.preset = 'custom'
    } else if (Object.hasOwn(PRESETS, layerData.preset)) {
      next.preset = layerData.preset
      next.tiers = cloneTiers(PRESETS[layerData.preset])
    }
  }

  if (typeof layerData.enabled === 'boolean') next.enabled = layerData.enabled
  if (Number.isInteger(layerData.maxDepth) && layerData.maxDepth >= 1 && layerData.maxDepth <= 2) {
    next.maxDepth = layerData.maxDepth
  }
  if (Number.isInteger(layerData.parallel) && layerData.parallel >= 1 && layerData.parallel <= 16) {
    next.parallel = layerData.parallel
  }

  if (layerData.tiers) {
    for (const [tier, entry] of Object.entries(layerData.tiers)) {
      next.tiers[tier] = {
        ...next.tiers[tier],
        ...entry,
        fallbacks: entry.fallbacks !== undefined
          ? entry.fallbacks.map(fb => ({ ...fb }))
          : next.tiers[tier].fallbacks,
      }
    }
  }

  if (layerData.roleDefaults) {
    next.roleDefaults = { ...next.roleDefaults, ...layerData.roleDefaults }
  }

  if (layerData.analytics && typeof layerData.analytics.enabled === 'boolean') {
    next.analytics = { enabled: layerData.analytics.enabled }
  }

  return next
}

export function loadConfigWithMeta(codexHome = resolveCodexHome(), projectRoot = findProjectRoot()) {
  const paths = configPaths(codexHome, projectRoot)
  const warnings = []
  const sources = { global: false, project: false }
  const migrated = { global: false, project: false }

  let config = defaultConfig('openai')

  const globalRead = readJsonOptional(paths.global)
  if (globalRead.warning) warnings.push(globalRead.warning)
  if (globalRead.data) {
    sources.global = true
    const m = migrateLegacyConfig(globalRead.data)
    migrated.global = m.migrated
    config = applyLayer(config, m.data)
  }

  const projectRead = readJsonOptional(paths.project)
  if (projectRead.warning) warnings.push(projectRead.warning)
  if (projectRead.data) {
    sources.project = true
    const m = migrateLegacyConfig(projectRead.data)
    migrated.project = m.migrated
    config = applyLayer(config, m.data)
  }

  return { config, paths, sources, migrated, warnings }
}

export function loadConfig(codexHome = resolveCodexHome(), projectRoot = findProjectRoot()) {
  return loadConfigWithMeta(codexHome, projectRoot).config
}

export function saveConfig(filePath, data) {
  const target = resolve(filePath)
  const dir = dirname(target)
  const tmp = `${target}.${randomUUID()}.tmp`
  try {
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
    fs.renameSync(tmp, target)
    return target
  } catch (error) {
    const wrapped = new Error(`Impossibile salvare la configurazione in ${target}: ${error.message}`)
    wrapped.code = 'CONFIG_WRITE_FAILED'
    wrapped.cause = error
    throw wrapped
  } finally {
    try {
      fs.rmSync(tmp, { force: true })
    } catch {
      // ignore cleanup errors
    }
  }
}

function readExistingLayer(filePath) {
  const read = readJsonOptional(filePath)
  if (!read.data) return {}
  return migrateLegacyConfig(read.data).data
}

export function applyPreset(filePath, presetName, { scope = 'global' } = {}) {
  const preset = resolvePresetName(presetName)
  const target = resolve(filePath)
  let saved
  if (scope === 'project') {
    const existing = readExistingLayer(target)
    saved = {
      schemaVersion: SCHEMA_VERSION,
      ...(typeof existing.enabled === 'boolean' ? { enabled: existing.enabled } : {}),
      preset,
      tiers: cloneTiers(PRESETS[preset]),
      ...(existing.roleDefaults ? { roleDefaults: existing.roleDefaults } : {}),
      ...(Number.isInteger(existing.maxDepth) ? { maxDepth: existing.maxDepth } : {}),
      ...(Number.isInteger(existing.parallel) ? { parallel: existing.parallel } : {}),
      ...(existing.analytics ? { analytics: existing.analytics } : {}),
    }
  } else {
    const existing = readExistingLayer(target)
    const base = applyLayer(defaultConfig('openai'), existing)
    saved = {
      schemaVersion: SCHEMA_VERSION,
      enabled: base.enabled,
      preset,
      maxDepth: base.maxDepth,
      parallel: base.parallel,
      tiers: cloneTiers(PRESETS[preset]),
      roleDefaults: { ...base.roleDefaults },
      analytics: { ...base.analytics },
    }
  }
  saveConfig(target, saved)
  return { file: target, scope, preset, config: saved }
}

export function setTier(filePath, tier, model, effort, { scope = 'global', baseConfig = null } = {}) {
  if (!TIERS.includes(tier)) {
    const err = new Error(`Fascia non valida: «${tier}». Fasce disponibili: ${TIERS.join(', ')}`)
    err.code = 'INVALID_TIER'
    throw err
  }
  if (!isValidModel(model)) {
    const err = new Error(`ID modello non valido: «${model}»`)
    err.code = 'INVALID_MODEL'
    throw err
  }
  if (!EFFORTS.includes(effort)) {
    const err = new Error(`Effort non valido: «${effort}». Valori ammessi: ${EFFORTS.join(', ')}`)
    err.code = 'INVALID_EFFORT'
    throw err
  }
  const target = resolve(filePath)
  const existing = readExistingLayer(target)
  const fallbackBase = baseConfig ? applyLayer(defaultConfig('openai'), baseConfig) : defaultConfig('openai')
  const merged = applyLayer(fallbackBase, existing)
  const previousFallbacks = merged.tiers[tier]?.fallbacks ?? []

  let saved
  if (scope === 'project') {
    saved = {
      schemaVersion: SCHEMA_VERSION,
      ...(typeof existing.enabled === 'boolean' ? { enabled: existing.enabled } : {}),
      preset: 'custom',
      tiers: {
        ...(existing.tiers ?? {}),
        [tier]: {
          model,
          effort,
          fallbacks: previousFallbacks.map(fb => ({ ...fb })),
        },
      },
      ...(existing.roleDefaults ? { roleDefaults: existing.roleDefaults } : {}),
      ...(Number.isInteger(existing.maxDepth) ? { maxDepth: existing.maxDepth } : {}),
      ...(Number.isInteger(existing.parallel) ? { parallel: existing.parallel } : {}),
      ...(existing.analytics ? { analytics: existing.analytics } : {}),
    }
  } else {
    merged.preset = 'custom'
    merged.tiers[tier] = {
      model,
      effort,
      fallbacks: previousFallbacks.map(fb => ({ ...fb })),
    }
    saved = merged
  }
  saveConfig(target, saved)
  return { file: target, scope, tier, model, effort, config: saved }
}

export function setEnabled(filePath, enabled, { scope = 'global' } = {}) {
  const target = resolve(filePath)
  const value = Boolean(enabled)
  const existing = readExistingLayer(target)
  let saved
  if (scope === 'project') {
    saved = {
      schemaVersion: SCHEMA_VERSION,
      ...existing,
      enabled: value,
    }
  } else {
    const base = applyLayer(defaultConfig('openai'), existing)
    base.enabled = value
    saved = base
  }
  saveConfig(target, saved)
  return { file: target, scope, enabled: value, config: saved }
}
