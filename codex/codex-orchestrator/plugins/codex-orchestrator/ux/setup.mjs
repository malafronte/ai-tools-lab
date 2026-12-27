// Deterministic setup service for UX-04.
//
// Reads global/project configuration, policy state and Smart state through
// their authoritative modules. Preview operations are read-only. Apply and
// restore write only the selected configuration file, under an external lock,
// with a private backup and a recoverable journal. Trust, approvals, policy
// decisions and revocations are never written or restored here.

import fs from 'node:fs'
import { randomUUID, createHash } from 'node:crypto'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

import defaults from '../defaults.json' with { type: 'json' }
import {
  applyPatch,
  automaticCeiling,
  enginePolicyInput,
  levelCount,
  missing,
  normalizeAvailability,
  plan,
  policyKeys,
  resolveConfig,
  routesAt,
  smartRoutesAt,
  upgrade,
} from '../engine.mjs'
import { describeLegacyTrust, evaluatePolicy, validateLegacyProviders } from './policy.mjs'
import { loadPolicyStore, policyTrustFromStore } from './policy-store.mjs'
import {
  DEFAULT_SMART_CONFIG,
  modelIdFromRoute,
  routeFromModelId,
  validateSmartConfig,
} from '../smart/contracts.mjs'
import { clearAllActivations, clearProjectActivations } from '../smart/activation.mjs'

export const SETUP_SCHEMA_VERSION = 1
export const SETUP_PRESET_KIND = 'cxo-setup-preset'
export const SETUP_BACKUP_KIND = 'cxo-setup-backup'
export const SETUP_JOURNAL_KIND = 'cxo-setup-journal'
export const SETUP_SCOPES = Object.freeze(['global', 'project'])
export const SETUP_AUTOMATIC_CEILING = automaticCeiling

const UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
const HEX_RE = /^[a-f0-9]{64}$/
const MAX_CONFIG_BYTES = 1024 * 1024
const MAX_PRESET_BYTES = 512 * 1024
const MAX_PRIVATE_BYTES = 2 * 1024 * 1024
const PROFILE_NAMES = Object.freeze(['Adaptive', 'Economy', 'Balanced', 'Performance'])
const ROLE_NAMES = Object.freeze(Object.keys(defaults.profiles.Economy.roles))
const PROFILE_FIELDS = new Set([
  'supervisor', 'recommendedSupervisor', 'parallel', 'levels', 'roles', 'pairExternalFallback',
  'reviewAndEscalation', 'flashWorkersOnly', 'flashReviewLimit',
])
const ROW_FIELDS = new Set(['model', 'effort', 'cost', 'external', 'externalEffort'])
const POLICY_PATCH_FIELDS = new Set(['mode', 'openaiOnly', 'allowedModels', 'maxExternalRisk'])
const SMART_FIELDS = new Set([
  'enabled', 'activation', 'minNetContextTokens', 'maxReportTokens',
  'maxWorkersPerRequest', 'maxDispatchWaves', 'preferCurrentSupervisor', 'chatIndicator',
])
const LOOP_FIELDS = new Set(['enabled', 'maxCorrections', 'maxAttempts', 'maxEvents'])
const PRESET_ROOT_FIELDS = new Set([
  'schemaVersion', 'kind', 'basedOn', 'profile', 'providerPolicy', 'profiles',
  'loop', 'smartDelegation', 'providerMode', 'openaiOnly', 'externalModels',
  'maxExternalRisk',
])
const FORBIDDEN_FIELDS = new Set([
  '__proto__', 'prototype', 'constructor',
  'approval', 'approvals', 'providerApprovals', 'supervisorConsent',
  'policy', 'policyDecisions', 'policyRevocations', 'trust', 'credentials',
  'credential', 'apiKey', 'token', 'secret', 'chatRef', 'threadId',
])
const CONTEXT_FIELDS = [
  'schemaVersion', 'codexHome', 'projectRoot', 'projectKey', 'now',
  'sensitive', 'env',
]
const DETECT_FIELDS = new Set([...CONTEXT_FIELDS, 'available', 'routing'])
const PREPARE_FIELDS = new Set([
  ...CONTEXT_FIELDS, 'scope', 'patch', 'preset', 'available',
])
const APPLY_FIELDS = new Set([...PREPARE_FIELDS, 'fingerprint', 'confirm'])
const RESTORE_FIELDS = new Set([
  ...CONTEXT_FIELDS, 'scope', 'backupId', 'target', 'fingerprint', 'confirm', 'available',
])
const EXPORT_FIELDS = new Set([...CONTEXT_FIELDS, 'scope'])
const RECOVER_FIELDS = new Set([...CONTEXT_FIELDS, 'scope'])
const BACKUPS_FIELDS = new Set([...CONTEXT_FIELDS, 'scope'])
const PATHS_FIELDS = new Set([...CONTEXT_FIELDS, 'scope'])

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  throw error
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key)
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort()
      .filter(key => value[key] !== undefined)
      .map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

function digest(value) {
  const input = typeof value === 'string' ? value : canonicalJson(value)
  return createHash('sha256').update(input).digest('hex')
}

function compareText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0
}

function normalizeNow(value, { optional = false } = {}) {
  if ((value === undefined || value === null) && optional) return null
  const now = value instanceof Date ? value.toISOString() : value
  if (typeof now !== 'string' || !UTC_RE.test(now)
      || !Number.isFinite(Date.parse(now))
      || new Date(now).toISOString() !== now) {
    fail('SETUP_INVALID_FIELD', 'Istante UTC non valido')
  }
  return now
}

function checkInput(input, allowed, label) {
  if (!isPlainObject(input)) fail('SETUP_INVALID_FIELD', `${label}: oggetto JSON richiesto`)
  if (hasOwn(input, 'schemaVersion') && input.schemaVersion !== SETUP_SCHEMA_VERSION) {
    fail('SETUP_UNSUPPORTED_SCHEMA', 'Versione dello schema setup non supportata')
  }
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) fail('SETUP_UNKNOWN_FIELD', `Campo sconosciuto in ${label}: ${key}`)
  }
}

function rejectDangerousKeys(value, label = 'configurazione') {
  if (Array.isArray(value)) {
    value.forEach((item, index) => rejectDangerousKeys(item, `${label}.${index}`))
    return
  }
  if (!isPlainObject(value)) return
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_FIELDS.has(key)) {
      fail('SETUP_CONSENT_FORBIDDEN', `Campo non ammesso in ${label}: ${key}`)
    }
    rejectDangerousKeys(value[key], `${label}.${key}`)
  }
}

function normalizePath(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    fail('SETUP_CONTEXT_REQUIRED', `${label} obbligatorio`)
  }
  return resolve(value)
}

function nearestRealPath(target) {
  let current = resolve(target)
  const suffix = []
  while (!fs.existsSync(current)) {
    const parent = dirname(current)
    if (parent === current) return resolve(target)
    suffix.unshift(relative(parent, current))
    current = parent
  }
  return join(fs.realpathSync(current), ...suffix)
}

function isInside(parent, child) {
  let base = resolve(parent)
  let target = resolve(child)
  if (process.platform === 'win32') {
    base = base.toLowerCase()
    target = target.toLowerCase()
  }
  const rel = relative(base, target)
  return rel === '' || (!isAbsolute(rel) && !/^\.\.(?:[\\/]|$)/.test(rel))
}

function assertHomeOutsideProject(home, projectRoot) {
  if (!projectRoot) return
  const project = nearestRealPath(projectRoot)
  const codexHome = nearestRealPath(home)
  if (isInside(project, codexHome)) {
    fail('SETUP_HOME_INSIDE_PROJECT',
      'Tenere CODEX_HOME fuori dal progetto per backup e stato della guida')
  }
}

function lstatSafe(path) {
  return fs.lstatSync(path, { throwIfNoEntry: false })
}

// Checks every existing component strictly below base. base itself may be a
// symlink (for example a managed CODEX_HOME), which is normal on some hosts.
function assertNoLinksInside(base, target, label = 'percorso setup') {
  const start = resolve(base)
  const end = resolve(target)
  if (!isInside(start, end)) fail('SETUP_UNSAFE_PATH', `${label} fuori dalla radice consentita`)
  const rel = relative(start, end)
  const parts = rel ? rel.split(/[\\/]+/).filter(Boolean) : []
  let current = start
  for (const part of parts) {
    current = join(current, part)
    const stat = lstatSafe(current)
    if (!stat) continue
    if (stat.isSymbolicLink()) {
      fail('SETUP_UNSAFE_PATH', `${label} contiene un collegamento non consentito`)
    }
    if (current !== end && !stat.isDirectory()) {
      fail('SETUP_UNSAFE_PATH', `${label} non è una cartella`)
    }
  }
  return end
}

function realProjectRoot(projectRoot) {
  if (!projectRoot) return null
  const stat = lstatSafe(projectRoot)
  if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) {
    fail('SETUP_CONTEXT_REQUIRED', 'projectRoot deve essere una cartella esistente')
  }
  return fs.realpathSync(projectRoot)
}

function projectKeyFor(projectRoot) {
  return 'project_' + digest(fs.realpathSync(projectRoot)).slice(0, 32)
}

function approvalHashFor(projectRoot) {
  const root = fs.realpathSync(projectRoot)
  return createHash('sha256')
    .update(JSON.stringify(root, null, 2) + '\n')
    .digest('hex')
}

function normalizeContext(input, { scope = null, requireProject = false } = {}) {
  const codexHome = normalizePath(input.codexHome, 'codexHome')
  const projectRootInput = input.projectRoot === undefined || input.projectRoot === null
    ? null : normalizePath(input.projectRoot, 'projectRoot')
  if (requireProject && !projectRootInput) {
    fail('SETUP_CONTEXT_REQUIRED', 'projectRoot obbligatorio per l’ambito project')
  }
  const projectRoot = realProjectRoot(projectRootInput)
  assertHomeOutsideProject(codexHome, projectRoot)
  const derivedKey = projectRoot ? projectKeyFor(projectRoot) : null
  let projectKey = input.projectKey ?? derivedKey
  if (projectKey !== null && projectKey !== undefined) {
    if (typeof projectKey !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(projectKey)) {
      fail('SETUP_INVALID_FIELD', 'projectKey pseudonimo non valido')
    }
  } else {
    projectKey = null
  }
  const now = normalizeNow(input.now, { optional: true })
  const home = codexHome
  const orchestratorDir = join(home, 'orchestrator')
  const globalConfig = join(orchestratorDir, 'config.json')
  const projectConfig = projectRoot ? join(projectRoot, '.orchestrator', 'config.json') : null
  const approvalFile = projectRoot
    ? join(orchestratorDir, 'provider-approvals', `${approvalHashFor(projectRoot)}.json`) : null
  const controlsFile = projectRoot
    ? join(orchestratorDir, 'session-controls', `${approvalHashFor(projectRoot)}.json`) : null
  const stateDir = join(orchestratorDir, 'ux-setup', `v${SETUP_SCHEMA_VERSION}`)
  const backupsDir = join(stateDir, 'backups')
  const journalsDir = join(stateDir, 'journals')
  const locksDir = join(stateDir, 'locks')
  const scopeName = scope === 'project'
    ? (projectKey === 'global' ? 'project_global' : projectKey)
    : scope === 'global' ? 'global' : null
  assertNoLinksInside(home, orchestratorDir, 'cartella orchestrator')
  assertNoLinksInside(home, stateDir, 'cartella stato setup')
  if (projectRoot) assertNoLinksInside(projectRoot, projectConfig, 'configurazione progetto')
  const env = isPlainObject(input.env) ? input.env : {}
  const sensitive = input.sensitive === true || env.CODEX_ORCHESTRATOR_SENSITIVE === '1'
  return {
    codexHome: home,
    projectRoot,
    projectKey,
    scope,
    now,
    sensitive,
    paths: {
      codexHome: home,
      projectRoot,
      projectKey,
      orchestratorDir,
      globalConfig,
      projectConfig,
      approvalFile,
      controlsFile,
      stateDir,
      backupsDir,
      journalsDir,
      locksDir,
      scopeKey: scopeName,
      config: scope === 'global' ? globalConfig : scope === 'project' ? projectConfig : null,
      backups: scopeName ? join(backupsDir, scopeName) : null,
      journal: scopeName ? join(journalsDir, `${scopeName}.json`) : null,
      lock: scopeName ? join(locksDir, `${scopeName}.lock`) : null,
    },
  }
}

export function setupPaths(input = {}) {
  checkInput(input, PATHS_FIELDS, 'setupPaths')
  const scope = input.scope ?? null
  if (scope !== null && !SETUP_SCOPES.includes(scope)) {
    fail('SETUP_INVALID_FIELD', 'Ambito non valido')
  }
  const context = normalizeContext(input, {
    scope,
    requireProject: scope === 'project',
  })
  return context.paths
}

function readRawFile(file, { label, missing = {}, hostile = false } = {}) {
  const stat = lstatSafe(file)
  if (!stat) return { exists: false, rawText: null, value: missing }
  if (stat.isSymbolicLink() || !stat.isFile() || stat.nlink > 1) {
    fail('SETUP_UNSAFE_PATH', `${label}: file collegato o non regolare`)
  }
  if (stat.size > MAX_CONFIG_BYTES) {
    fail('SETUP_INVALID_CONFIG', `${label}: file troppo grande`)
  }
  const rawText = fs.readFileSync(file, 'utf8')
  let value
  try {
    value = JSON.parse(rawText.replace(/^\uFEFF/, ''))
  } catch {
    fail(hostile ? 'SETUP_INVALID_PROJECT_CONFIG' : 'SETUP_INVALID_CONFIG',
      `${label}: JSON non valido`)
  }
  if (!isPlainObject(value)) {
    fail(hostile ? 'SETUP_INVALID_PROJECT_CONFIG' : 'SETUP_INVALID_CONFIG',
      `${label}: oggetto JSON richiesto`)
  }
  if (hasOwn(value, 'schemaVersion') && value.schemaVersion !== SETUP_SCHEMA_VERSION) {
    fail('SETUP_UNSUPPORTED_SCHEMA', `${label}: versione futura non supportata`)
  }
  try {
    rejectDangerousKeys(value, label)
  } catch (error) {
    if (hostile && error.code === 'SETUP_CONSENT_FORBIDDEN') {
      fail('SETUP_INVALID_PROJECT_CONFIG', error.message)
    }
    throw error
  }
  return { exists: true, rawText, value }
}

function readSmallPrivateJson(file, label, fallback, validator) {
  const stat = lstatSafe(file)
  if (!stat) return { value: fallback, warning: null }
  if (stat.isSymbolicLink() || !stat.isFile() || stat.nlink > 1) {
    fail('SETUP_UNSAFE_PATH', `${label}: file collegato o non regolare`)
  }
  if (stat.size > 64 * 1024) return { value: fallback, warning: `${label} troppo grande: negato` }
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
    if (!isPlainObject(parsed)) return { value: fallback, warning: `${label} non valido: negato` }
    return { value: validator(parsed) ?? fallback, warning: null }
  } catch {
    return { value: fallback, warning: `${label} non valido: negato` }
  }
}

function sanitizeApproval(value) {
  const allowedModels = Array.isArray(value?.allowedModels)
    && value.allowedModels.every(item => typeof item === 'string' && item.length <= 256)
    ? [...new Set(value.allowedModels)] : []
  const maxExternalRisk = value?.maxExternalRisk === 1 ? 1 : 0
  return { allowedModels, maxExternalRisk }
}

function sanitizeControls(value) {
  const result = {}
  for (const key of ['sensitive', 'smartDelegation', 'automationAllowed', 'sessionConsent']) {
    if (typeof value[key] === 'boolean') result[key] = value[key]
  }
  if (typeof value.supervisor === 'string' && value.supervisor.length <= 256) {
    result.supervisor = value.supervisor
  }
  if (typeof value.profile === 'string' && PROFILE_NAMES.includes(value.profile)) {
    result.profile = value.profile
  }
  if (value.maxExternalRisk === 0 || value.maxExternalRisk === 1) {
    result.maxExternalRisk = value.maxExternalRisk
  }
  return result
}

function readLegacyTrustFile(file) {
  if (!file) return null
  const stat = lstatSafe(file)
  if (!stat) return null
  if (stat.isSymbolicLink() || !stat.isFile() || stat.nlink > 1 || stat.size > 64 * 1024) {
    fail('SETUP_UNSAFE_PATH', 'Archivio fiducia legacy non regolare o collegato')
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
    if (!isPlainObject(parsed) || Object.keys(parsed).some(key => key !== 'providers')) return null
    if (parsed.providers === null) return null
    if (!Array.isArray(parsed.providers)) return null
    return validateLegacyProviders(parsed.providers)
  } catch (error) {
    if (error?.code === 'SETUP_UNSAFE_PATH') throw error
    return null
  }
}

function loadPrivateContext(context) {
  assertNoLinksInside(context.codexHome, context.paths.orchestratorDir, 'cartella orchestrator')
  const approval = context.paths.approvalFile
    ? (assertNoLinksInside(context.codexHome, context.paths.approvalFile, 'autorizzazioni provider'),
      readSmallPrivateJson(context.paths.approvalFile, 'autorizzazioni provider', {}, sanitizeApproval))
    : { value: {}, warning: null }
  const controls = context.paths.controlsFile
    ? (assertNoLinksInside(context.codexHome, context.paths.controlsFile, 'controlli sessione'),
      readSmallPrivateJson(context.paths.controlsFile, 'controlli sessione', {}, sanitizeControls))
    : { value: {}, warning: null }
  let legacyTrust = null
  if (context.paths.projectRoot) {
    const legacyDir = join(context.paths.orchestratorDir, 'sensitive-trust')
    assertNoLinksInside(context.codexHome, legacyDir, 'archivio fiducia legacy')
    const projectLegacy = readLegacyTrustFile(join(legacyDir, `${approvalHashFor(context.paths.projectRoot)}.json`))
    const globalLegacy = readLegacyTrustFile(join(legacyDir, 'global.json'))
    legacyTrust = projectLegacy ?? globalLegacy
  } else {
    const legacyDir = join(context.paths.orchestratorDir, 'sensitive-trust')
    assertNoLinksInside(context.codexHome, legacyDir, 'archivio fiducia legacy')
    legacyTrust = readLegacyTrustFile(join(legacyDir, 'global.json'))
  }
  return {
    approval: approval.value,
    controls: controls.value,
    legacyTrust,
    warnings: [approval.warning, controls.warning].filter(Boolean),
  }
}

function loadState(input, { scope = null, requireProject = false } = {}) {
  const context = normalizeContext(input, { scope, requireProject })
  const globalRaw = readRawFile(context.paths.globalConfig, {
    label: 'configurazione globale',
  })
  const projectRaw = context.paths.projectConfig
    ? readRawFile(context.paths.projectConfig, {
      label: 'configurazione progetto',
      hostile: true,
    })
    : { exists: false, rawText: null, value: {} }
  const privateContext = loadPrivateContext(context)
  const policyView = loadPolicyStore({
    codexHome: context.codexHome,
    projectKey: context.projectKey,
    projectRoot: context.projectRoot,
  })
  const policyTrust = policyTrustFromStore(policyView)
  let effectivePolicyView = policyView
  if ((policyView.project?.legacyProviders ?? null) === null
      && policyView.global?.legacyProviders === null
      && privateContext.legacyTrust) {
    policyTrust.legacyProviders = privateContext.legacyTrust
    effectivePolicyView = { ...policyView, legacyProviders: [...privateContext.legacyTrust] }
  }
  const sensitive = context.sensitive || privateContext.controls.sensitive === true
  const consent = {
    ...privateContext.controls,
    sensitive,
    ...(context.projectKey ? { projectKey: context.projectKey } : {}),
    policy: policyTrust,
    ...(context.now ? { now: context.now } : {}),
  }
  const resolver = (globalRawValue = globalRaw.value, projectRawValue = projectRaw.value) =>
    resolveConfig(globalRawValue, projectRawValue, privateContext.approval, consent)
  let resolved
  try {
    resolved = resolver()
  } catch (error) {
    try {
      resolver(globalRaw.value, {})
    } catch (globalError) {
      fail('SETUP_INVALID_CONFIG', globalError?.message || 'Configurazione globale non valida')
    }
    fail('SETUP_INVALID_PROJECT_CONFIG', error?.message || 'Configurazione progetto non valida')
  }
  let globalResolved
  try {
    globalResolved = resolver(globalRaw.value, {})
  } catch (error) {
    fail('SETUP_INVALID_CONFIG', error?.message || 'Configurazione globale non valida')
  }
  return {
    context,
    paths: context.paths,
    globalRaw,
    projectRaw,
    policyView: effectivePolicyView,
    policyTrust,
    approval: privateContext.approval,
    controls: privateContext.controls,
    warnings: privateContext.warnings,
    sensitive,
    resolver,
    resolved,
    globalResolved,
  }
}

function splitSetup(raw) {
  const rest = structuredClone(upgrade(raw ?? {}))
  const routing = {}
  const take = (from, to, keys) => {
    for (const key of keys) {
      if (hasOwn(from, key)) {
        to[key] = from[key]
        delete from[key]
      }
    }
  }
  take(rest, routing, ['profile', 'providerMode', 'externalModels', 'maxExternalRisk'])
  if (rest.loop && hasOwn(rest.loop, 'maxAttempts')) {
    routing.loop = { maxAttempts: rest.loop.maxAttempts }
    delete rest.loop.maxAttempts
    if (!Object.keys(rest.loop).length) delete rest.loop
  }
  const adaptive = rest.profiles?.Adaptive
  if (adaptive) {
    const fields = {}
    take(adaptive, fields, [
      'supervisor', 'levels', 'pairExternalFallback', 'reviewAndEscalation',
      'flashWorkersOnly', 'flashReviewLimit',
    ])
    if (Object.keys(fields).length) routing.profiles = { Adaptive: fields }
    if (!Object.keys(adaptive).length) delete rest.profiles.Adaptive
    if (rest.profiles && !Object.keys(rest.profiles).length) delete rest.profiles
  }
  return { rest, routing }
}

function encodeSettings(config, nested) {
  if (!nested) return config
  const result = { ...config }
  const providerPolicy = {}
  for (const [key, field] of Object.entries(policyKeys)) {
    if (hasOwn(result, field)) providerPolicy[key] = result[field]
    delete result[field]
  }
  return { ...result, providerPolicy }
}

function encodeConfig(config) {
  return encodeSettings(structuredClone(config), true)
}

function catalogDirectory() {
  return fileURLToPath(new URL('../setups/', import.meta.url))
}

function loadCatalog() {
  const folder = catalogDirectory()
  const entries = []
  const names = fs.readdirSync(folder, { withFileTypes: true })
    .filter(entry => entry.isFile() && /^[a-z0-9-]+\.json$/.test(entry.name))
    .map(entry => entry.name.slice(0, -5)).sort()
  for (const name of names) {
    const file = join(folder, `${name}.json`)
    const stat = fs.lstatSync(file)
    if (stat.isSymbolicLink() || !stat.isFile() || stat.size > MAX_PRESET_BYTES) {
      fail('SETUP_CATALOG_CORRUPT', `Preset incorporato non valido: ${name}`)
    }
    let raw
    try {
      raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
    } catch {
      fail('SETUP_CATALOG_CORRUPT', `Preset incorporato non leggibile: ${name}`)
    }
    if (!isPlainObject(raw)) fail('SETUP_CATALOG_CORRUPT', `Preset incorporato non valido: ${name}`)
    const upgraded = structuredClone(upgrade(raw))
    let resolved = null
    try { resolved = resolveConfig({}, upgraded) } catch {}
    const profile = upgraded.profile ?? defaults.profile
    const providerMode = upgraded.providerMode
    const mode = resolved?.mode ?? providerMode
      ?? ((upgraded.externalModels?.length ?? 0) ? 'hybrid' : 'openai-only')
    const supervisor = upgraded.profiles?.[profile]?.supervisor
      ?? defaults.profiles[profile]?.supervisor
    entries.push({ name, raw, upgraded, profile, mode, supervisor, resolved })
  }
  const byName = Object.fromEntries(entries.map(entry => [entry.name, entry]))
  const hash = digest(entries.map(entry => [entry.name, entry.upgraded]))
  return { folder, entries, byName, names, hash }
}

function identifySetup(raw, catalog) {
  const { routing } = splitSetup(raw ?? {})
  if (!Object.keys(routing).length) return null
  return catalog.names.find(name =>
    isDeepStrictEqual(splitSetup(catalog.byName[name].upgraded).routing, routing)) ?? 'custom'
}

function activeSetup(state, catalog) {
  const globalRaw = upgrade(state.globalRaw.value)
  const projectRaw = upgrade(state.projectRaw.value)
  const globalSetup = identifySetup(globalRaw, catalog)
  const projectSetup = identifySetup(projectRaw, catalog)
  const projectRouting = splitSetup(projectRaw).routing
  const globalRouting = splitSetup(globalRaw).routing
  const hasProjectRouting = Object.keys(projectRouting).length > 0
  const hasGlobalRouting = Object.keys(globalRouting).length > 0
  const source = hasProjectRouting ? 'project' : hasGlobalRouting ? 'global' : 'factory'
  const setup = hasProjectRouting ? (projectSetup ?? 'custom')
    : hasGlobalRouting ? (globalSetup ?? 'custom') : 'openai-only'
  return { globalSetup, projectSetup, source, setup, hasProjectRouting, hasGlobalRouting }
}

function effectiveSetupFor(state, scope, raw, catalog) {
  const own = identifySetup(raw, catalog)
  if (scope === 'project' && own === null) {
    return identifySetup(state.globalRaw.value, catalog) ?? 'openai-only'
  }
  return own ?? 'openai-only'
}

function policySummary(policyView) {
  const allow = policyView.decisions.filter(item => item.effect === 'allow').length
  const deny = policyView.decisions.filter(item => item.effect === 'deny').length
  return {
    source: policyView.source,
    legacyProviders: [...policyView.legacyProviders],
    decisions: { allow, deny },
    revocations: policyView.revocations.length,
    revisions: {
      global: policyView.global.revision,
      project: policyView.project?.revision ?? null,
    },
    preserved: true,
  }
}

function publicSummary(resolved, policyView) {
  const profile = resolved.profiles[resolved.profile]
  return {
    profile: resolved.profile,
    mode: resolved.mode,
    providerMode: resolved.providerMode,
    openaiOnly: resolved.openaiOnly,
    supervisor: typeof profile.supervisor === 'string'
      ? profile.supervisor
      : {
          model: profile.supervisor.model,
          effort: profile.supervisor.effort,
        },
    parallel: profile.parallel,
    externalModels: [...resolved.externalModels],
    maxExternalRisk: resolved.maxExternalRisk,
    supervisorApprovalRequired: resolved.supervisorApprovalRequired === true,
    providerApprovalRequired: resolved.providerApprovalRequired === true,
    blockedReason: resolved.blockedReason ?? null,
    sensitive: resolved.sensitive === true,
    sensitiveProviders: [...(resolved.sensitiveProviders ?? [])],
    flashWorkersOnly: profile.flashWorkersOnly === true,
    flashReviewLimit: profile.flashReviewLimit ?? 0,
    automaticCeiling: resolved.profile === 'Adaptive' ? automaticCeiling : null,
    smartDelegation: structuredClone(resolved.smartDelegation),
    loop: structuredClone(resolved.loop),
    reviewLoop: structuredClone(resolved.reviewLoop),
    policy: policySummary(policyView),
  }
}

function usedModels(resolved) {
  const profile = resolved.profiles[resolved.profile]
  const supModel = typeof profile.supervisor === 'string' ? null : profile.supervisor?.model
  const values = new Set([...(supModel ? [supModel] : []), ...resolved.externalModels])
  for (const row of profile.levels ?? Object.values(profile.roles ?? {})) {
    values.add(row.model)
    if (row.external) values.add(row.external)
  }
  return [...values].filter(Boolean).sort(compareText)
}

function normalizeAvailabilityInput(available, resolved) {
  if (available === undefined) {
    return {
      observed: false,
      routes: [],
      canonical: null,
      map: null,
      set: null,
      missing: [],
    }
  }
  let normalized
  try {
    normalized = normalizeAvailability(resolved, available)
  } catch (error) {
    fail('SETUP_INVALID_FIELD', error?.message || 'Disponibilità non valida')
  }
  const routes = normalized.map(route => ({
    provider: route.provider,
    model: modelIdFromRoute({
      provider: route.provider,
      model: route.model,
      effort: route.effort,
    }),
    effort: route.effort,
    status: route.status,
  })).sort((a, b) => compareText(
    `${a.model}\0${a.effort}\0${a.status}`,
    `${b.model}\0${b.effort}\0${b.status}`))
  const map = {}
  const set = new Set()
  for (const route of routes) {
    if (route.status !== 'available') continue
    if (!map[route.model]) map[route.model] = []
    map[route.model].push(route.effort)
    set.add(`${route.model}\0${route.effort}`)
  }
  let missingRoutes = []
  try {
    missingRoutes = missing(resolved, map).map(item => ({
      profile: item.profile,
      where: item.where,
      model: item.model,
      effort: item.effort,
      external: item.external === true,
    }))
  } catch {
    missingRoutes = []
  }
  return {
    observed: true,
    raw: available,
    routes,
    canonical: digest(routes),
    map,
    set,
    missing: missingRoutes,
  }
}

function enrichedRoute(route) {
  if (route.provider && route.model && !route.model.includes('/')) {
    return {
      provider: route.provider,
      model: modelIdFromRoute({
        provider: route.provider,
        model: route.model,
        effort: route.effort,
      }),
      effort: route.effort,
    }
  }
  if (route.provider) {
    return {
      provider: route.provider,
      model: modelIdFromRoute({
        provider: route.provider,
        model: route.model,
        effort: route.effort,
      }),
      effort: route.effort,
    }
  }
  const parsed = routeFromModelId(route.model, route.effort)
  return {
    provider: parsed.provider,
    model: route.model,
    effort: route.effort,
  }
}

function routeKey(route) {
  return `${route.model}\0${route.effort}`
}

function policySnapshot(resolved) {
  const profile = resolved.profiles[resolved.profile]
  const checks = []
  const add = (model, role, risk) => {
    if (typeof model !== 'string' || !model) return
    checks.push({ model, role, risk })
  }
  if (typeof profile.supervisor !== 'string' && profile.supervisor?.model) {
    add(profile.supervisor.model, 'supervisor', 0)
    add(profile.supervisor.model, 'supervisor', 2)
  }
  const rows = profile.levels ?? Object.values(profile.roles ?? {})
  for (const row of rows) {
    add(row.model, 'worker', 0)
    add(row.model, 'worker', 2)
    add(row.model, 'reviewer', 1)
    if (row.external) {
      add(row.external, 'worker', 0)
      add(row.external, 'worker', 1)
      add(row.external, 'worker', 2)
      add(row.external, 'reviewer', 0)
    }
  }
  const unique = new Map()
  for (const check of checks) {
    unique.set(`${check.model}\0${check.role}\0${check.risk}`, check)
  }
  return [...unique.entries()].sort(([a], [b]) => compareText(a, b)).map(([key, check]) => {
    let result
    try {
      result = evaluatePolicy(enginePolicyInput(resolved, check))
    } catch {
      result = { allowed: false, reason: 'POLICY_DENIED' }
    }
    return { key, allowed: result.allowed === true, reason: result.reason ?? null }
  })
}

function securityFacts(state, resolved = state.resolved) {
  const view = state.policyView
  return {
    policy: {
      legacyProviders: view.legacyProviders,
      decisions: view.decisions,
      revocations: view.revocations,
      revisions: {
        global: view.global.revision,
        project: view.project?.revision ?? null,
      },
    },
    approval: state.approval,
    controls: state.controls,
    sensitive: state.sensitive,
    evaluations: policySnapshot(resolved),
  }
}

function preconditionsOf(state, catalog, availability) {
  return {
    configs: {
      global: state.globalRaw.exists ? digest(state.globalRaw.rawText) : null,
      project: state.projectRaw.exists ? digest(state.projectRaw.rawText) : null,
    },
    security: digest(securityFacts(state)),
    availability: availability.canonical,
    catalog: catalog.hash,
  }
}

function flattenLeaves(value, prefix = '', output = new Map()) {
  if (Array.isArray(value)) {
    if (!value.length) {
      if (prefix) output.set(prefix, [])
      return output
    }
    const objects = value.every(item => isPlainObject(item))
    if (objects) {
      value.forEach((item, index) => {
        const next = prefix ? `${prefix}.${index}` : String(index)
        if (isPlainObject(item) && !Object.keys(item).length) output.set(next, {})
        else flattenLeaves(item, next, output)
      })
    } else if (prefix) {
      output.set(prefix, structuredClone(value))
    }
    return output
  }
  if (isPlainObject(value)) {
    const keys = Object.keys(value)
    if (!keys.length) {
      if (prefix) output.set(prefix, {})
      return output
    }
    for (const key of keys) {
      const next = prefix ? `${prefix}.${key}` : key
      flattenLeaves(value[key], next, output)
    }
    return output
  }
  if (prefix) output.set(prefix, value)
  return output
}

function readPath(object, path) {
  const parts = path.split('.')
  let current = object
  for (const part of parts) {
    if (current === null || current === undefined || typeof current !== 'object') {
      return { found: false, value: null }
    }
    if (Array.isArray(current)) {
      const index = Number(part)
      if (!Number.isInteger(index) || index < 0 || index >= current.length) {
        return { found: false, value: null }
      }
      current = current[index]
    } else {
      if (!hasOwn(current, part)) return { found: false, value: null }
      current = current[part]
    }
  }
  return { found: true, value: current }
}

function normalizePatch(patch) {
  if (!isPlainObject(patch)) fail('SETUP_INVALID_FIELD', 'patch deve essere un oggetto JSON')
  rejectDangerousKeys(patch, 'patch')
  const copy = structuredClone(patch)
  if (hasOwn(copy, 'providerPolicy')) {
    if (!isPlainObject(copy.providerPolicy)) {
      fail('SETUP_INVALID_FIELD', 'providerPolicy non valida')
    }
    for (const key of Object.keys(copy.providerPolicy)) {
      if (!POLICY_PATCH_FIELDS.has(key)) {
        fail('SETUP_UNKNOWN_FIELD', `Campo sconosciuto in providerPolicy: ${key}`)
      }
      const target = policyKeys[key]
      if (!target) fail('SETUP_UNKNOWN_FIELD', `Campo sconosciuto in providerPolicy: ${key}`)
      if (hasOwn(copy, target)) {
        fail('SETUP_INVALID_FIELD', `Campo policy duplicato: ${target}`)
      }
      copy[target] = copy.providerPolicy[key]
    }
    delete copy.providerPolicy
  }
  return copy
}

function normalizeLevelPatch(value, pathLabel) {
  if (Array.isArray(value)) {
    if (value.length > levelCount) fail('SETUP_INVALID_FIELD', `${pathLabel}: massimo ${levelCount} livelli`)
    return { kind: 'array', entries: value.map((item, index) => [index, item]) }
  }
  if (isPlainObject(value)) {
    const entries = []
    for (const [key, item] of Object.entries(value)) {
      if (!/^(?:[0-9]|10)$/.test(key) || Number(key) >= levelCount) {
        fail('SETUP_INVALID_FIELD', `${pathLabel}: indice livello non valido`)
      }
      entries.push([Number(key), item])
    }
    return { kind: 'array', entries }
  }
  fail('SETUP_INVALID_FIELD', `${pathLabel}: elenco livelli non valido`)
}

function mergeEditable(target, patch, path = '') {
  if (Array.isArray(patch)) {
    if (path.endsWith('.levels')) {
      const normalized = normalizeLevelPatch(patch, path)
      const result = Array.from({ length: levelCount }, (_, index) =>
        isPlainObject(target?.[index]) ? structuredClone(target[index]) : {})
      for (const [index, item] of normalized.entries) {
        if (item === null) continue
        if (!isPlainObject(item)) {
          fail('SETUP_INVALID_FIELD', `${path}.${index}: oggetto livello richiesto`)
        }
        rejectDangerousKeys(item, `${path}.${index}`)
        result[index] = mergeEditable(result[index], item, `${path}.${index}`)
      }
      return result
    }
    return structuredClone(patch)
  }
  if (isPlainObject(patch)) {
    const result = isPlainObject(target) ? structuredClone(target) : {}
    for (const [key, value] of Object.entries(patch)) {
      if (FORBIDDEN_FIELDS.has(key)) {
        fail('SETUP_CONSENT_FORBIDDEN', `Campo non ammesso nel patch: ${key}`)
      }
      const next = path ? `${path}.${key}` : key
      if (key === 'levels' && isPlainObject(value)
          && (path === 'profiles.Adaptive' || path.startsWith('profiles.Adaptive.') || path === '')) {
        const normalized = normalizeLevelPatch(value, next)
        const current = Array.isArray(result[key]) ? result[key] : []
        const levels = Array.from({ length: levelCount }, (_, index) =>
          isPlainObject(current[index]) ? structuredClone(current[index]) : {})
        for (const [index, item] of normalized.entries) {
          if (item === null) continue
          if (!isPlainObject(item)) {
            fail('SETUP_INVALID_FIELD', `${next}.${index}: oggetto livello richiesto`)
          }
          levels[index] = mergeEditable(levels[index], item, `${next}.${index}`)
        }
        result[key] = levels
      } else if (hasOwn(result, key)) {
        result[key] = mergeEditable(result[key], value, next)
      } else {
        result[key] = mergeEditable(undefined, value, next)
      }
    }
    return result
  }
  return structuredClone(patch)
}

function portablePresetFrom(value) {
  let parsed = value
  if (typeof value === 'string') {
    if (Buffer.byteLength(value, 'utf8') > MAX_PRESET_BYTES) {
      fail('SETUP_INVALID_PRESET', 'Preset troppo grande')
    }
    try {
      parsed = JSON.parse(value.replace(/^\uFEFF/, ''))
    } catch {
      fail('SETUP_INVALID_PRESET', 'Preset JSON non valido')
    }
  }
  if (!isPlainObject(parsed)) fail('SETUP_INVALID_PRESET', 'Preset JSON richiesto')
  rejectDangerousKeys(parsed, 'preset')
  for (const key of Object.keys(parsed)) {
    if (!PRESET_ROOT_FIELDS.has(key)) {
      fail('SETUP_UNKNOWN_FIELD', `Campo sconosciuto nel preset: ${key}`)
    }
  }
  if (hasOwn(parsed, 'schemaVersion') && parsed.schemaVersion !== SETUP_SCHEMA_VERSION) {
    fail('SETUP_UNSUPPORTED_SCHEMA', 'Versione del preset non supportata')
  }
  if (hasOwn(parsed, 'kind') && parsed.kind !== SETUP_PRESET_KIND) {
    fail('SETUP_INVALID_PRESET', 'Tipo di preset non supportato')
  }
  const legacy = !hasOwn(parsed, 'schemaVersion') && !hasOwn(parsed, 'kind')
  const allowed = legacy ? new Set(['profile', 'providerPolicy', 'profiles', 'loop', 'smartDelegation'])
    : PRESET_ROOT_FIELDS
  for (const key of Object.keys(parsed)) {
    if (!allowed.has(key)) fail('SETUP_INVALID_PRESET', `Campo non portabile nel preset: ${key}`)
  }
  if (hasOwn(parsed, 'basedOn')
      && (typeof parsed.basedOn !== 'string' || !/^[a-z0-9-]{1,64}$/.test(parsed.basedOn))) {
    fail('SETUP_INVALID_FIELD', 'basedOn non valido')
  }
  const warnings = []
  const clean = {
    schemaVersion: SETUP_SCHEMA_VERSION,
    kind: SETUP_PRESET_KIND,
    ...(hasOwn(parsed, 'basedOn') ? { basedOn: parsed.basedOn } : { basedOn: 'custom' }),
  }
  const validatePolicyField = (key, item) => {
    if (key === 'mode') {
      if (!['auto', 'openai-only', 'hybrid', 'external-only'].includes(item)) {
        fail('SETUP_INVALID_FIELD', 'Modalità provider del preset non valida')
      }
      return
    }
    if (key === 'openaiOnly') {
      if (typeof item !== 'boolean') fail('SETUP_INVALID_FIELD', 'openaiOnly non valido')
      return
    }
    if (key === 'maxExternalRisk') {
      if (item !== 0 && item !== 1) fail('SETUP_INVALID_FIELD', 'maxExternalRisk non valido')
      return
    }
    if (key === 'allowedModels') {
      if (!Array.isArray(item) || !item.every(model =>
        typeof model === 'string' && model.length > 0 && model.length <= 256)
          || new Set(item).size !== item.length) {
        fail('SETUP_INVALID_FIELD', 'allowedModels non valido')
      }
    }
  }
  if (hasOwn(parsed, 'profile')) {
    if (typeof parsed.profile !== 'string' || !PROFILE_NAMES.includes(parsed.profile)) {
      fail('SETUP_INVALID_FIELD', 'Profilo preset non valido')
    }
    clean.profile = parsed.profile
  }
  for (const key of ['providerMode', 'openaiOnly', 'externalModels', 'maxExternalRisk']) {
    if (hasOwn(parsed, key)) {
      if (key === 'externalModels') validatePolicyField('allowedModels', parsed[key])
      else validatePolicyField(key === 'providerMode' ? 'mode' : key, parsed[key])
      clean[key] = structuredClone(parsed[key])
    }
  }
  if (hasOwn(parsed, 'providerPolicy')) {
    if (!isPlainObject(parsed.providerPolicy)) fail('SETUP_INVALID_FIELD', 'providerPolicy non valida')
    const policy = {}
    for (const [key, item] of Object.entries(parsed.providerPolicy)) {
      if (!POLICY_PATCH_FIELDS.has(key)) {
        fail('SETUP_UNKNOWN_FIELD', `Campo sconosciuto in providerPolicy: ${key}`)
      }
      validatePolicyField(key, item)
      policy[key] = structuredClone(item)
    }
    clean.providerPolicy = policy
  }
  if (hasOwn(parsed, 'profiles')) {
    if (!isPlainObject(parsed.profiles)) fail('SETUP_INVALID_FIELD', 'profiles non valido')
    const profiles = {}
    for (const [profileName, profile] of Object.entries(parsed.profiles)) {
      if (!PROFILE_NAMES.includes(profileName) || !isPlainObject(profile)) {
        fail('SETUP_INVALID_FIELD', `Profilo preset non valido: ${profileName}`)
      }
      for (const key of Object.keys(profile)) {
        if (!PROFILE_FIELDS.has(key)) {
          fail('SETUP_UNKNOWN_FIELD', `Campo profilo sconosciuto: ${key}`)
        }
      }
      const copy = structuredClone(profile)
      if (hasOwn(copy, 'supervisor')) {
        if (copy.supervisor !== 'follow-chat') {
          if (!isPlainObject(copy.supervisor)) fail('SETUP_INVALID_FIELD', 'supervisor non valido')
          for (const key of Object.keys(copy.supervisor)) {
            if (!['model', 'effort'].includes(key)) fail('SETUP_UNKNOWN_FIELD', `Campo supervisore sconosciuto: ${key}`)
          }
        }
      }
      if (hasOwn(copy, 'levels')) {
        if (!Array.isArray(copy.levels)) fail('SETUP_INVALID_FIELD', 'levels deve essere una lista')
        if (copy.levels.length !== levelCount) {
          fail('SETUP_INVALID_FIELD', `levels richiede ${levelCount} livelli`)
        }
        copy.levels = copy.levels.map((row, index) => {
          if (!isPlainObject(row)) fail('SETUP_INVALID_FIELD', `Livello ${index} non valido`)
          for (const key of Object.keys(row)) {
            if (!ROW_FIELDS.has(key)) fail('SETUP_UNKNOWN_FIELD', `Campo livello sconosciuto: ${key}`)
          }
          return row
        })
      }
      if (hasOwn(copy, 'roles')) {
        if (!isPlainObject(copy.roles)) fail('SETUP_INVALID_FIELD', 'roles non valido')
        for (const [role, row] of Object.entries(copy.roles)) {
          if (!ROLE_NAMES.includes(role) || !isPlainObject(row)) {
            fail('SETUP_INVALID_FIELD', `Ruolo preset non valido: ${role}`)
          }
          for (const key of Object.keys(row)) {
            if (!ROW_FIELDS.has(key)) fail('SETUP_UNKNOWN_FIELD', `Campo ruolo sconosciuto: ${key}`)
          }
        }
      }
      profiles[profileName] = copy
    }
    clean.profiles = profiles
  }
  if (hasOwn(parsed, 'loop')) {
    if (!isPlainObject(parsed.loop)) fail('SETUP_INVALID_FIELD', 'loop non valido')
    for (const key of Object.keys(parsed.loop)) {
      if (!LOOP_FIELDS.has(key)) fail('SETUP_UNKNOWN_FIELD', `Campo loop sconosciuto: ${key}`)
    }
    clean.loop = structuredClone(parsed.loop)
  }
  if (hasOwn(parsed, 'smartDelegation')) {
    if (!isPlainObject(parsed.smartDelegation)) {
      fail('SETUP_INVALID_FIELD', 'smartDelegation non valido')
    }
    for (const key of Object.keys(parsed.smartDelegation)) {
      if (!SMART_FIELDS.has(key)) {
        fail('SETUP_UNKNOWN_FIELD', `Campo Smart sconosciuto: ${key}`)
      }
    }
    const smart = structuredClone(parsed.smartDelegation)
    if (smart.activation === 'auto' || smart.activation === 'session') {
      warnings.push('SMART_ACTIVATION_DOWNGRADED_TO_INVOKED')
      smart.activation = 'invoked'
    }
    try {
      validateSmartConfig({ ...DEFAULT_SMART_CONFIG, ...smart })
    } catch {
      fail('SETUP_INVALID_FIELD', 'Configurazione Smart del preset non valida')
    }
    clean.smartDelegation = smart
  }
  let flattened
  try {
    flattened = structuredClone(upgrade(clean))
  } catch (error) {
    fail('SETUP_INVALID_PRESET', error?.message || 'Preset non valido')
  }
  delete flattened.schemaVersion
  delete flattened.kind
  delete flattened.basedOn
  return { preset: clean, warnings }
}

export function parsePortablePreset(value) {
  return portablePresetFrom(value).preset
}

export function importPortablePreset(value) {
  return portablePresetFrom(value)
}

export function readPortablePresetFile(file) {
  if (typeof file !== 'string' || !file.trim()) {
    fail('SETUP_INVALID_FIELD', 'Percorso preset obbligatorio')
  }
  const target = resolve(file)
  const stat = lstatSafe(target)
  if (!stat || stat.isSymbolicLink() || !stat.isFile() || stat.nlink > 1) {
    fail('SETUP_UNSAFE_PATH', 'File preset non regolare o collegato')
  }
  if (stat.size > MAX_PRESET_BYTES) fail('SETUP_INVALID_PRESET', 'Preset troppo grande')
  const raw = fs.readFileSync(target, 'utf8')
  const result = portablePresetFrom(raw)
  return { ...result, sha256: digest(raw) }
}

function presetFields(preset) {
  const copy = structuredClone(preset)
  delete copy.schemaVersion
  delete copy.kind
  delete copy.basedOn
  return structuredClone(upgrade(copy))
}

function selectedPresetFrom(input, catalog) {
  if (!hasOwn(input, 'preset') || input.preset === undefined || input.preset === null) {
    return { selected: null, warnings: [], requestedModels: [] }
  }
  if (typeof input.preset === 'string') {
    const entry = catalog.byName[input.preset]
    if (!entry) fail('SETUP_UNKNOWN_PRESET', 'Preset sconosciuto')
    return {
      selected: {
        name: entry.name,
        raw: structuredClone(entry.upgraded),
        source: 'catalog',
        basedOn: entry.name,
      },
      warnings: [],
      requestedModels: structuredClone(entry.upgraded.externalModels ?? []),
    }
  }
  if (!isPlainObject(input.preset)) {
    fail('SETUP_INVALID_FIELD', 'preset deve essere un nome o un oggetto portabile')
  }
  const imported = portablePresetFrom(input.preset)
  const fields = presetFields(imported.preset)
  return {
    selected: {
      name: imported.preset.basedOn && imported.preset.basedOn !== 'custom'
        ? imported.preset.basedOn : 'portable',
      raw: fields,
      source: 'portable',
      basedOn: imported.preset.basedOn ?? 'custom',
    },
    warnings: imported.warnings,
    requestedModels: structuredClone(fields.externalModels ?? []),
  }
}

function previousPresetFor(state, scope, catalog) {
  const raw = scope === 'global' ? state.globalRaw.value : state.projectRaw.value
  const name = identifySetup(raw, catalog)
  if (!name || name === 'custom') return null
  const entry = catalog.byName[name]
  return entry ? { name, raw: structuredClone(entry.upgraded) } : null
}

function buildCandidate(state, scope, input, catalog, selected) {
  let base = structuredClone(upgrade(scope === 'global'
    ? state.globalRaw.value : state.projectRaw.value))
  let candidate
  if (selected) {
    const { rest } = splitSetup(base)
    const previous = previousPresetFor(state, scope, catalog)
    if (previous && hasOwn(previous.raw, 'smartDelegation')
        && isDeepStrictEqual(base.smartDelegation, previous.raw.smartDelegation)) {
      delete rest.smartDelegation
    }
    candidate = applyPatch(rest, structuredClone(presetFields(selected.raw)))
  } else {
    candidate = base
  }
  const patch = hasOwn(input, 'patch') && input.patch !== undefined && input.patch !== null
    ? normalizePatch(input.patch) : null
  if (patch) candidate = mergeEditable(candidate, patch)
  candidate = encodeConfig(candidate)
  // A portable preset is untrusted input. At global scope externalModels is
  // itself an authorization in engine.mjs, so it can never widen that list.
  if (scope === 'global' && selected?.source === 'portable') {
    const authorized = new Set(upgrade(state.globalRaw.value).externalModels ?? [])
    const requested = upgrade(candidate).externalModels ?? []
    const retained = requested.filter(model => authorized.has(model))
    candidate = encodeConfig({ ...upgrade(candidate), externalModels: retained })
  }
  return { candidate, patch }
}

function patchLeafPaths(patch) {
  if (!patch) return new Map()
  return flattenLeaves(patch)
}

function isUnder(path, parent) {
  return path === parent || path.startsWith(`${parent}.`)
}

function pathOrigin(path, state, scope, raw) {
  const leaves = flattenLeaves(upgrade(raw ?? {}))
  if (leaves.has(path)) return scope
  // Empty objects are represented as leaves; accept an ancestor object too.
  for (const key of leaves.keys()) {
    if (isUnder(path, key)) return scope
  }
  if (scope === 'project') {
    const globalLeaves = flattenLeaves(upgrade(state.globalRaw.value))
    if (globalLeaves.has(path)) return 'global'
    for (const key of globalLeaves.keys()) {
      if (isUnder(path, key)) return 'global'
    }
  }
  return 'factory'
}

function afterOrigin(path, state, scope, candidateRaw, selected, patchLeaves) {
  for (const key of patchLeaves.keys()) {
    if (isUnder(path, key)) return scope
  }
  if (selected) {
    const presetLeaves = flattenLeaves(selected.raw)
    for (const key of presetLeaves.keys()) {
      if (isUnder(path, key)) return `preset:${selected.name}`
    }
  }
  if (scope === 'project') {
    const globalLeaves = flattenLeaves(upgrade(state.globalRaw.value))
    if (globalLeaves.has(path)) return 'global'
  }
  return pathOrigin(path, state, scope, candidateRaw)
}

function ineffectiveReason(path, beforeResolved, afterResolved) {
  const levelMatch = path.match(/^profiles\.([^.]+)\.levels\.(\d+)\.(model|effort|external|externalEffort)$/)
  if (levelMatch) {
    const [, profileName, indexText] = levelMatch
    const index = Number(indexText)
    if (afterResolved.profile !== profileName) return 'profile_not_active'
    if (profileName === 'Adaptive') {
      try {
        const before = routesAt(beforeResolved, 'develop', 0, index)
        const after = routesAt(afterResolved, 'develop', 0, index)
        if (isDeepStrictEqual(before, after)) return 'route_pinned_by_preset'
      } catch {}
    }
  }
  const roleMatch = path.match(/^profiles\.([^.]+)\.roles\.([^.]+)\.(model|effort|external|externalEffort)$/)
  if (roleMatch) {
    const [, profileName, role] = roleMatch
    if (afterResolved.profile !== profileName) return 'profile_not_active'
    try {
      const before = routesAt(beforeResolved, role, 0, 0)
      const after = routesAt(afterResolved, role, 0, 0)
      if (isDeepStrictEqual(before, after)) return 'route_pinned_by_preset'
    } catch {}
  }
  if (/^profiles\.[^.]+\.supervisor\./.test(path) && path.split('.')[1] !== afterResolved.profile) {
    return 'profile_not_active'
  }
  if (path.startsWith('reviewLoop.')) return 'effective_limit_applied'
  return 'resolved_value_unchanged'
}

function diffNote(effect, reason, path) {
  if (effect === 'ineffective') {
    if (reason === 'profile_not_active') {
      return 'Il profilo non è attivo: la modifica resta salvata per quando verrà selezionato.'
    }
    if (reason === 'route_pinned_by_preset') {
      return 'La regola del setup attivo continua a usare la stessa rotta: il valore resta salvato ma non cambia il piano.'
    }
    if (reason === 'effective_limit_applied') {
      return 'Il limite effettivo resta quello ridotto dal setup o dalla policy.'
    }
    return 'La configurazione risolta non cambia.'
  }
  if (/^profiles\.Adaptive\.levels\.[67]\./.test(path)) {
    return 'L6 e L7 si usano solo con richiesta esplicita o come recupero.'
  }
  return 'La configurazione risolta cambia.'
}

function buildDiff(state, scope, candidateRaw, beforeResolved, afterResolved, selected, patch, revocations) {
  const beforeRaw = (scope === 'global' ? state.globalRaw.value : state.projectRaw.value) ?? {}
  const beforeLeaves = flattenLeaves(upgrade(beforeRaw))
  const afterLeaves = flattenLeaves(upgrade(candidateRaw))
  const patchLeaves = patchLeafPaths(patch)
  const paths = [...new Set([...beforeLeaves.keys(), ...afterLeaves.keys()])].sort()
  const diff = []
  for (const path of paths) {
    const beforeHas = beforeLeaves.has(path)
    const afterHas = afterLeaves.has(path)
    const beforeRawValue = beforeHas ? beforeLeaves.get(path) : null
    const afterRawValue = afterHas ? afterLeaves.get(path) : null
    if (beforeHas === afterHas && isDeepStrictEqual(beforeRawValue, afterRawValue)) continue
    if ((isPlainObject(beforeRawValue) && !Object.keys(beforeRawValue).length)
        || (isPlainObject(afterRawValue) && !Object.keys(afterRawValue).length)) {
      continue
    }
    const beforeEffective = readPath(beforeResolved, path)
    const afterEffective = readPath(afterResolved, path)
    const effectiveChanged = beforeEffective.found !== afterEffective.found
      || !isDeepStrictEqual(beforeEffective.value, afterEffective.value)
    let effect = effectiveChanged ? 'effective' : 'ineffective'
    let reason = effectiveChanged ? null : ineffectiveReason(path, beforeResolved, afterResolved)
    if (effectiveChanged) {
      const levelOrRole = /^profiles\.([^.]+)\.(?:levels\.[0-9]+|roles\.[^.]+)\.(model|effort|external|externalEffort)$/
        .test(path)
      if (levelOrRole) {
        const routeReason = ineffectiveReason(path, beforeResolved, afterResolved)
        if (routeReason === 'profile_not_active' || routeReason === 'route_pinned_by_preset') {
          effect = 'ineffective'
          reason = routeReason
        }
      }
    }
    if (effect === 'ineffective' && reason === 'resolved_value_unchanged'
        && afterResolved.blockedReason && !beforeResolved.blockedReason
        && path.startsWith('profiles.')) {
      effect = 'blocked'
    }
    diff.push({
      field: path,
      path,
      before: beforeRawValue,
      after: afterRawValue,
      beforeSet: beforeHas,
      afterSet: afterHas,
      beforeOrigin: pathOrigin(path, state, scope, beforeRaw),
      origin: afterOrigin(path, state, scope, candidateRaw, selected, patchLeaves),
      effectiveOrigin: scope === 'project'
        && !afterLeaves.has(path) && flattenLeaves(upgrade(state.globalRaw.value)).has(path)
        ? 'global' : afterOrigin(path, state, scope, candidateRaw, selected, patchLeaves),
      effectiveBefore: beforeEffective.found ? structuredClone(beforeEffective.value) : null,
      effectiveAfter: afterEffective.found ? structuredClone(afterEffective.value) : null,
      effect,
      reason,
      note: diffNote(effect, reason, path),
      revokes: revocations.length && /^(profile|providerMode|externalModels|maxExternalRisk|loop|profiles\.Adaptive\.(supervisor|levels))/.test(path)
        ? revocations.map(item => item.kind) : [],
    })
  }
  return diff
}

function predictionRevocations(state, scope, candidateRaw) {
  const currentRaw = scope === 'global' ? state.globalRaw.value : state.projectRaw.value
  const before = splitSetup(currentRaw).routing
  const after = splitSetup(candidateRaw).routing
  if (isDeepStrictEqual(before, after)) return []
  return [{
    kind: 'smart-session-activation',
    scope: scope === 'global' ? 'all-projects' : 'project',
    reason: 'routing_changed',
    note: 'Le attivazioni Smart di sessione non sopravvivono a un cambio del routing.',
  }]
}

function effectFacts(resolved) {
  const profile = resolved.profiles[resolved.profile]
  return {
    smart: {
      ...structuredClone(resolved.smartDelegation),
      consentRequired: ['auto', 'session'].includes(resolved.smartDelegation.activation),
      automaticStart: false,
    },
    parallel: profile.parallel,
    help: {
      protocol: 'H1/H2',
      loop: structuredClone(resolved.loop),
      consumesBudget: false,
    },
    review: {
      enabled: resolved.reviewLoop.enabled,
      mode: resolved.reviewLoop.mode,
      maxRounds: resolved.reviewLoop.maxRounds,
      maxFixPasses: resolved.reviewLoop.maxFixPasses,
      maxFixAttemptsPerFinding: resolved.reviewLoop.maxFixAttemptsPerFinding,
      maxReviewRetries: resolved.reviewLoop.maxReviewRetries,
      maxWorkerStarts: resolved.reviewLoop.maxWorkerStarts,
      independentReviewer: resolved.reviewLoop.independentReviewer,
      freshReviewerContext: resolved.reviewLoop.freshReviewerContext,
      flashReviewLimit: resolved.profiles.Adaptive?.flashReviewLimit ?? 0,
    },
    automaticCeiling: resolved.profile === 'Adaptive' ? automaticCeiling : null,
    requestedLevels: [6, 7],
    consumptions: { workers: 0, budget: 0, consents: 0, requestsH: 0 },
  }
}

const SIMULATIONS = Object.freeze([
  {
    id: 'public',
    label: 'Compito pubblico semplice',
    role: 'develop', complexity: 1, risk: 0, uncertainty: 0, category: 'coding',
  },
  {
    id: 'private',
    label: 'Compito privato complesso',
    role: 'develop', complexity: 3, risk: 1, uncertainty: 1, category: 'coding',
  },
  {
    id: 'sensitive',
    label: 'Compito sensibile',
    role: 'develop', complexity: 1, risk: 2, uncertainty: 0, category: 'security',
  },
  {
    id: 'review',
    label: 'Revisione indipendente',
    role: 'review', complexity: 2, risk: 0, uncertainty: 1, category: 'coding',
  },
])

function simulateScenario(resolved, scenario, availability) {
  let task
  try {
    task = plan(resolved, scenario.role, scenario.complexity, scenario.risk,
      scenario.uncertainty, scenario.category)
  } catch (error) {
    return {
      id: scenario.id,
      label: scenario.label,
      role: scenario.role,
      complexity: scenario.complexity,
      risk: scenario.risk,
      uncertainty: scenario.uncertainty,
      category: scenario.category,
      status: 'blocked',
      reason: error?.message || 'Piano non disponibile',
      initialLevel: null,
      routes: [],
      unavailableRoutes: [],
      automaticCeiling: resolved.profile === 'Adaptive' ? automaticCeiling : null,
    }
  }
  const plannedRoutes = task.routes.map(enrichedRoute)
  if (!availability.observed) {
    return {
      id: scenario.id,
      label: scenario.label,
      role: scenario.role,
      complexity: scenario.complexity,
      risk: scenario.risk,
      uncertainty: scenario.uncertainty,
      category: scenario.category,
      status: 'planned',
      simulationOnly: true,
      availabilityObserved: false,
      initialLevel: task.initialLevel ?? null,
      score: task.score,
      routes: plannedRoutes,
      unavailableRoutes: [],
      automaticCeiling: resolved.profile === 'Adaptive' ? automaticCeiling : null,
    }
  }
  let filtered
  try {
    filtered = smartRoutesAt(resolved, scenario.role, scenario.risk, task.initialLevel, availability.raw)
      .map(enrichedRoute)
  } catch (error) {
    return {
      id: scenario.id,
      label: scenario.label,
      role: scenario.role,
      complexity: scenario.complexity,
      risk: scenario.risk,
      uncertainty: scenario.uncertainty,
      category: scenario.category,
      status: 'blocked',
      reason: error?.message || 'Disponibilità non valutabile',
      initialLevel: task.initialLevel ?? null,
      score: task.score,
      routes: [],
      plannedRoutes,
      unavailableRoutes: plannedRoutes,
      automaticCeiling: resolved.profile === 'Adaptive' ? automaticCeiling : null,
    }
  }
  if (!filtered.length) {
    return {
      id: scenario.id,
      label: scenario.label,
      role: scenario.role,
      complexity: scenario.complexity,
      risk: scenario.risk,
      uncertainty: scenario.uncertainty,
      category: scenario.category,
      status: 'blocked',
      reason: 'ROUTE_UNAVAILABLE',
      initialLevel: task.initialLevel ?? null,
      score: task.score,
      routes: [],
      plannedRoutes,
      unavailableRoutes: plannedRoutes,
      automaticCeiling: resolved.profile === 'Adaptive' ? automaticCeiling : null,
    }
  }
  const availableKeys = new Set(filtered.map(routeKey))
  const unavailableRoutes = plannedRoutes.filter(route => !availableKeys.has(routeKey(route)))
  return {
    id: scenario.id,
    label: scenario.label,
    role: scenario.role,
    complexity: scenario.complexity,
    risk: scenario.risk,
    uncertainty: scenario.uncertainty,
    category: scenario.category,
    status: 'planned',
    availabilityObserved: true,
    initialLevel: task.initialLevel ?? null,
    score: task.score,
    routes: filtered,
    plannedRoutes,
    unavailableRoutes,
    automaticCeiling: resolved.profile === 'Adaptive' ? automaticCeiling : null,
  }
}

function simulateAll(resolved, availability) {
  return SIMULATIONS.map(scenario => simulateScenario(resolved, scenario, availability))
}

function presetDescription(entry) {
  const profile = entry.profile
  const supervisor = entry.supervisor ?? defaults.profiles[profile]?.supervisor
  const supervisorText = typeof supervisor === 'string'
    ? supervisor
    : (supervisor ? `${supervisor.model} ${supervisor.effort}` : 'non definito')
  const levels = entry.upgraded.profiles?.Adaptive?.levels
  const external = levels?.find(row => row.external)?.external
    ?? entry.upgraded.externalModels?.[0] ?? null
  if (entry.mode === 'openai-only') {
    return `${supervisorText} coordina; nessun provider esterno.`
  }
  if (entry.mode === 'external-only') {
    return `${supervisorText} coordina la chat; i worker usano ${external ?? 'un modello esterno'}.`
  }
  return `${supervisorText} coordina la chat; i worker possono usare ${external ?? 'un modello esterno'}.`
}

function presetCompatibility(entry, state, availability, routingFilter) {
  const reasons = []
  const globalRaw = upgrade(state.globalRaw.value)
  const globalBlocked = state.globalResolved.openaiOnly === true
    || globalRaw.openaiOnly === true
    || globalRaw.providerMode === 'openai-only'
  if (routingFilter && entry.mode !== routingFilter) {
    reasons.push('PRESET_ROUTING_MISMATCH')
  }
  if (globalBlocked && entry.mode !== 'openai-only') {
    reasons.push('PRESET_GLOBAL_OPENAI_ONLY')
  }
  let resolved = null
  try {
    resolved = resolveConfig({
      externalCatalog: state.globalRaw.value.externalCatalog ?? [],
    }, entry.raw)
  } catch (error) {
    reasons.push('PRESET_CATALOG_OR_CONFIG_INVALID')
  }
  if (resolved && availability.observed) {
    const availableMap = availability.map
    for (const item of missing(resolved, availableMap)
      .filter(row => row.profile === entry.profile)) {
      reasons.push(`PRESET_MODEL_UNAVAILABLE:${item.model}/${item.effort}`)
    }
  }
  return [...new Set(reasons)]
}

function presetSummaries(state, catalog, availability, routingFilter = null) {
  return catalog.entries.map(entry => {
    const reasons = presetCompatibility(entry, state, availability, routingFilter)
    const externalModels = [...(entry.upgraded.externalModels ?? [])]
    const supervisor = entry.supervisor ?? defaults.profiles[entry.profile]?.supervisor
    return {
      name: entry.name,
      mode: entry.mode,
      profile: entry.profile,
      supervisor: typeof supervisor === 'string'
        ? supervisor
        : (supervisor ? { model: supervisor.model, effort: supervisor.effort } : null),
      externalModels,
      supervisorExternal: typeof supervisor !== 'string' && typeof supervisor?.model === 'string' && supervisor.model.includes('/'),
      description: presetDescription(entry),
      compatible: reasons.length === 0,
      reasons,
    }
  })
}

function flattenResolvedRouting(resolved) {
  const profile = resolved.profiles[resolved.profile]
  return {
    profile: resolved.profile,
    providerMode: resolved.providerMode,
    openaiOnly: resolved.openaiOnly,
    externalModels: resolved.externalModels,
    maxExternalRisk: resolved.maxExternalRisk,
    supervisor: profile.supervisor,
    parallel: profile.parallel,
    levels: profile.levels,
    roles: profile.roles,
    flashWorkersOnly: profile.flashWorkersOnly,
    flashReviewLimit: profile.flashReviewLimit,
    reviewLoop: resolved.reviewLoop,
    smartDelegation: resolved.smartDelegation,
    loop: resolved.loop,
  }
}

function routingDeltas(resolved, catalog, setupName) {
  if (!setupName || setupName === 'custom' || !catalog.byName[setupName]) return []
  const entry = catalog.byName[setupName]
  let presetResolved
  try {
    presetResolved = resolveConfig({}, entry.raw)
  } catch {
    return []
  }
  const before = flattenLeaves(flattenResolvedRouting(presetResolved))
  const after = flattenLeaves(flattenResolvedRouting(resolved))
  const paths = [...new Set([...before.keys(), ...after.keys()])].sort()
  const deltas = []
  for (const path of paths) {
    const a = before.has(path) ? before.get(path) : null
    const b = after.has(path) ? after.get(path) : null
    if (before.has(path) === after.has(path) && isDeepStrictEqual(a, b)) continue
    deltas.push({ path, preset: a, effective: b, same: false })
  }
  return deltas
}

function pendingJournalInfo(context) {
  const scope = context.paths.scopeKey
  if (!scope || !context.paths.journal) return { pending: false, invalid: false }
  const stat = lstatSafe(context.paths.journal)
  if (!stat) return { pending: false, invalid: false }
  if (stat.isSymbolicLink() || !stat.isFile()) return { pending: true, invalid: true }
  try {
    const journal = JSON.parse(fs.readFileSync(context.paths.journal, 'utf8'))
    return {
      pending: true,
      invalid: !(isPlainObject(journal)
        && journal.kind === SETUP_JOURNAL_KIND
        && journal.schemaVersion === SETUP_SCHEMA_VERSION),
    }
  } catch {
    return { pending: true, invalid: true }
  }
}

export function detectSetup(input = {}) {
  checkInput(input, DETECT_FIELDS, 'detectSetup')
  const state = loadState(input)
  const catalog = loadCatalog()
  const active = activeSetup(state, catalog)
  const availability = normalizeAvailabilityInput(input.available, state.resolved)
  const blockedReasons = []
  if (state.resolved.blockedReason) {
    blockedReasons.push({ code: 'POLICY_BLOCK', message: state.resolved.blockedReason })
  }
  for (const item of availability.missing) {
    blockedReasons.push({
      code: 'MODEL_UNAVAILABLE',
      message: `Modello non disponibile: ${item.model} ${item.effort}`,
      ...item,
    })
  }
  const projectContext = normalizeContext(input, { scope: 'project', requireProject: false })
  const globalContext = normalizeContext(input, { scope: 'global' })
  const recovery = pendingJournalInfo(projectContext)
  const globalRecovery = pendingJournalInfo(globalContext)
  if (recovery.invalid || globalRecovery.invalid) {
    blockedReasons.push({
      code: 'SETUP_JOURNAL_INVALID',
      message: 'Journal setup non valido: recupero manuale richiesto.',
    })
  } else if (recovery.pending || globalRecovery.pending) {
    blockedReasons.push({
      code: 'SETUP_RECOVERY_PENDING',
      message: 'Transazione setup interrotta: eseguire setup recover nello stesso ambito.',
    })
  }
  const presets = presetSummaries(state, catalog, availability, input.routing ?? null)
  const profile = state.resolved.profiles[state.resolved.profile]
  return {
    schemaVersion: SETUP_SCHEMA_VERSION,
    operation: 'detect',
    setup: active.setup,
    source: active.source,
    globalSetup: active.globalSetup,
    projectSetup: active.projectSetup,
    profile: state.resolved.profile,
    mode: state.resolved.mode,
    supervisor: typeof profile.supervisor === 'string'
      ? profile.supervisor
      : {
          model: profile.supervisor.model,
          effort: profile.supervisor.effort,
        },
    summary: publicSummary(state.resolved, state.policyView),
    globalLimits: publicSummary(state.globalResolved, state.policyView),
    origins: {
      project: {
        configured: state.projectRaw.exists,
        setup: active.projectSetup,
        routing: Object.keys(splitSetup(state.projectRaw.value).routing).length > 0,
      },
      global: {
        configured: state.globalRaw.exists,
        setup: active.globalSetup,
        routing: Object.keys(splitSetup(state.globalRaw.value).routing).length > 0,
      },
      effective: active.source,
    },
    policy: policySummary(state.policyView),
    legacyTrust: describeLegacyTrust(state.policyView.legacyProviders, usedModels(state.resolved)),
    blockedReasons,
    missingModels: availability.missing,
    availability: {
      observed: availability.observed,
      routes: availability.routes,
    },
    capabilities: effectFacts(state.resolved),
    presets,
    deltasFromPreset: routingDeltas(state.resolved, catalog, active.setup),
    recovery: {
      project: recovery,
      global: globalRecovery,
    },
    warnings: state.warnings,
    writes: false,
  }
}

export function verifySetup(input = {}) {
  return detectSetup(input)
}

function adaptiveLevelsPatch(patch) {
  if (!isPlainObject(patch)) return false
  const profile = patch.profiles
  if (!isPlainObject(profile) || !isPlainObject(profile.Adaptive)) return false
  return hasOwn(profile.Adaptive, 'levels') || hasOwn(patch, 'profiles.Adaptive.levels')
}

function patchAttemptsExternal(patch, key = null) {
  if (Array.isArray(patch)) {
    return patch.some(item => patchAttemptsExternal(item, key))
  }
  if (isPlainObject(patch)) {
    for (const [childKey, value] of Object.entries(patch)) {
      if (patchAttemptsExternal(value, childKey)) return true
    }
    return false
  }
  if (key === 'providerMode') return typeof patch === 'string' && patch !== 'openai-only'
  if (key === 'openaiOnly') return patch === false
  if (key === 'externalModels') return Array.isArray(patch) && patch.length > 0
  if (key === 'external') return typeof patch === 'string' && patch.length > 0
  if (key === 'externalEffort') return typeof patch === 'string' && patch.length > 0
  if (key === 'model') return typeof patch === 'string' && patch.includes('/')
  if (key === 'flashWorkersOnly') return patch === true
  if (key === 'maxExternalRisk') return patch === 1
  return false
}

function globalBlockReasons(state, scope, input, candidateRaw, selected) {
  const reasons = []
  const globalBlocked = state.globalResolved.openaiOnly === true
    || upgrade(state.globalRaw.value).openaiOnly === true
    || upgrade(state.globalRaw.value).providerMode === 'openai-only'
  if (scope === 'project' && globalBlocked) {
    const patch = isPlainObject(input.patch) ? normalizePatch(input.patch) : null
    let attemptsExternal = selected && selected.raw.providerMode !== 'openai-only'
      && ((selected.raw.externalModels?.length ?? 0) > 0
        || selected.raw.providerMode === 'hybrid'
        || selected.raw.providerMode === 'external-only')
    if (!attemptsExternal && patch) {
      attemptsExternal = patchAttemptsExternal(patch)
    }
    if (attemptsExternal) {
      reasons.push({
        code: 'GLOBAL_OPENAI_ONLY',
        message: 'Il blocco globale Solo OpenAI prevale sulle rotte esterne del progetto.',
      })
    }
  }
  if (adaptiveLevelsPatch(input.patch)) {
    const candidateProfile = input.patch?.profile
      ?? selected?.raw?.profile
      ?? state.resolved.profile
    if (candidateProfile !== 'Adaptive') {
      reasons.push({
        code: 'ADAPTIVE_CONVERSION_REQUIRED',
        message: 'Convertire esplicitamente il profilo a ruoli in Adaptive prima di modificare gli otto livelli.',
      })
    }
  }
  return reasons
}

function authorizationRequirements(state, scope, selected, requestedModels, resolved, candidateRaw) {
  const requirementsList = []
  const requested = [...new Set(requestedModels.map(String))]
  let privileged
  if (scope === 'project') {
    privileged = new Set([
      ...(upgrade(state.globalRaw.value).externalModels ?? []),
      ...(state.approval.allowedModels ?? []),
    ])
  } else {
    privileged = new Set(upgrade(candidateRaw).externalModels ?? [])
  }
  for (const model of requested) {
    if (!privileged.has(model)) {
      requirementsList.push({
        code: 'PROVIDER_APPROVAL_REQUIRED',
        scope,
        model,
        message: `Serve un’autorizzazione esplicita per ${model}; il setup non modifica le autorizzazioni.`,
      })
    }
  }
  if (resolved.supervisorApprovalRequired) {
    const sup = resolved.profiles[resolved.profile].supervisor
    const model = typeof sup === 'string' ? sup : sup?.model
    requirementsList.push({
      code: 'SUPERVISOR_CONTEXT_CONSENT_REQUIRED',
      scope,
      model,
      message: `Serve un consenso separato per condividere il contesto con ${model}.`,
    })
  }
  if (resolved.providerApprovalRequired
      && !requirementsList.some(item => item.code === 'PROVIDER_APPROVAL_REQUIRED')) {
    requirementsList.push({
      code: 'PROVIDER_APPROVAL_REQUIRED',
      scope,
      model: null,
      message: 'Serve un’autorizzazione esplicita del provider; il setup non modifica le autorizzazioni.',
    })
  }
  if (['auto', 'session'].includes(resolved.smartDelegation.activation)) {
    requirementsList.push({
      code: 'SMART_AUTOMATION_CONSENT_REQUIRED',
      scope,
      activation: resolved.smartDelegation.activation,
      message: 'L’attivazione automatica o di sessione Smart richiede un consenso esterno al progetto.',
    })
  }
  if (selected?.source === 'portable' && scope === 'global'
      && requested.some(model => !privileged.has(model))) {
    requirementsList.push({
      code: 'GLOBAL_PROVIDER_APPROVAL_SEPARATE',
      scope,
      models: requested.filter(model => !privileged.has(model)),
      message: 'Un preset importato non amplia i modelli autorizzati globalmente.',
    })
  }
  return requirementsList
}

function presetMetaForResponse(state, catalog, selected) {
  if (!selected) return null
  if (selected.source === 'catalog') {
    const entry = catalog.byName[selected.name]
    return { name: selected.name, source: 'catalog', description: presetDescription(entry) }
  }
  return {
    name: selected.name,
    source: 'portable',
    basedOn: selected.basedOn ?? 'custom',
  }
}

function buildPreview(state, input, catalog) {
  const scope = input.scope
  if (!SETUP_SCOPES.includes(scope)) {
    fail('SETUP_INVALID_FIELD', 'scope deve essere global oppure project')
  }
  if (scope === 'project' && !state.context.projectRoot) {
    fail('SETUP_CONTEXT_REQUIRED', 'projectRoot obbligatorio per prepare e apply')
  }
  if (!hasOwn(input, 'patch') && !hasOwn(input, 'preset')) {
    fail('SETUP_MISSING_FIELD', 'Indicare patch oppure preset')
  }
  const catalogForRequest = catalog ?? loadCatalog()
  const selectedInfo = selectedPresetFrom(input, catalogForRequest)
  const selected = selectedInfo.selected
  const { candidate, patch } = buildCandidate(state, scope, input, catalogForRequest, selected)
  let candidateResolved
  try {
    candidateResolved = scope === 'global'
      ? state.resolver(candidate, state.projectRaw.value)
      : state.resolver(state.globalRaw.value, candidate)
  } catch (error) {
    fail(selected?.source === 'portable' ? 'SETUP_INVALID_PRESET' : 'SETUP_INVALID_CONFIG',
      error?.message || 'Configurazione candidata non valida')
  }
  const availability = normalizeAvailabilityInput(input.available, candidateResolved)
  const revocations = predictionRevocations(state, scope, candidate)
  const blockingReasons = globalBlockReasons(state, scope, input, candidate, selected)
  const requestedModels = scope === 'global' && selected?.source === 'portable'
    ? selectedInfo.requestedModels
    : (upgrade(candidate).externalModels ?? [])
  const authorization = authorizationRequirements(
    state, scope, selected, requestedModels, candidateResolved, candidate)
  const effectiveProposed = scope === 'global' && state.context.projectRoot
    ? state.resolver(candidate, state.projectRaw.value)
    : candidateResolved
  let setupName = effectiveSetupFor(state, scope, candidate, catalogForRequest)
  if (scope === 'global' && selected?.source === 'portable') {
    const based = selected.basedOn && selected.basedOn !== 'custom' ? selected.basedOn : 'custom'
    if (setupName === 'custom') setupName = based
  }
  const diff = buildDiff(state, scope, candidate, state.resolved, effectiveProposed,
    selected, patch, revocations)
  const simulations = simulateAll(effectiveProposed, availability)
  const facts = effectFacts(effectiveProposed)
  const preconditions = preconditionsOf(state, catalogForRequest, availability)
  const preview = {
    schemaVersion: SETUP_SCHEMA_VERSION,
    operation: 'prepare',
    scope,
    action: selected ? (selected.source === 'catalog' ? 'preset' : 'import') : 'patch',
    proposed: {
      setup: setupName,
      preset: presetMetaForResponse(state, catalogForRequest, selected),
      ...publicSummary(effectiveProposed, state.policyView),
    },
    before: publicSummary(state.resolved, state.policyView),
    after: publicSummary(effectiveProposed, state.policyView),
    diff,
    fingerprint: null,
    preconditions,
    simulations,
    effects: facts,
    revocations,
    authorizationRequirements: authorization,
    blockingReasons,
    applicable: blockingReasons.length === 0,
    preserved: {
      policy: true,
      revocations: true,
      trust: true,
      providerApprovals: true,
      supervisorConsent: true,
      credentials: true,
    },
    automaticCeiling: effectiveProposed.profile === 'Adaptive' ? automaticCeiling : null,
    warnings: [...selectedInfo.warnings, ...state.warnings],
    writes: false,
    requiresConfirmation: true,
  }
  preview.fingerprint = digest({
    schemaVersion: SETUP_SCHEMA_VERSION,
    scope,
    preconditions,
    candidate: upgrade(candidate),
    proposed: preview.proposed,
    diff,
    simulations,
    effects: facts,
    revocations,
    authorizationRequirements: authorization,
    blockingReasons,
  })
  return {
    preview,
    candidate,
    candidateResolved: effectiveProposed,
    availability,
    catalog: catalogForRequest,
  }
}

export function prepareSetup(input = {}) {
  checkInput(input, PREPARE_FIELDS, 'prepareSetup')
  const scope = input.scope
  const state = loadState(input, { scope, requireProject: scope === 'project' })
  return buildPreview(state, input, loadCatalog()).preview
}

function ensurePrivateDirectory(base, directory, label) {
  if (!isInside(base, directory)) fail('SETUP_UNSAFE_PATH', `${label} fuori dalla radice consentita`)
  assertNoLinksInside(base, directory, label)
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 })
  assertNoLinksInside(base, directory, label)
  const stat = fs.lstatSync(directory)
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    fail('SETUP_UNSAFE_PATH', `${label} non è una cartella regolare`)
  }
  return directory
}

function ensureStateDirectories(context) {
  const home = context.codexHome
  ensurePrivateDirectory(home, context.paths.orchestratorDir, 'cartella orchestrator')
  ensurePrivateDirectory(home, context.paths.stateDir, 'cartella stato setup')
  ensurePrivateDirectory(home, context.paths.backupsDir, 'cartella backup setup')
  ensurePrivateDirectory(home, context.paths.journalsDir, 'cartella journal setup')
  ensurePrivateDirectory(home, context.paths.locksDir, 'cartella lock setup')
}

function atomicWriteRaw(file, content, { mode = 0o600, base = null, label = 'file setup' } = {}) {
  const parent = dirname(file)
  if (base) assertNoLinksInside(base, parent, label)
  fs.mkdirSync(parent, { recursive: true, mode: 0o700 })
  if (base) assertNoLinksInside(base, parent, label)
  const previous = lstatSafe(file)
  if (previous && (previous.isSymbolicLink() || !previous.isFile() || previous.nlink > 1)) {
    fail('SETUP_UNSAFE_PATH', `${label}: destinazione collegata o non regolare`)
  }
  const targetMode = previous ? (previous.mode & 0o777) : mode
  const temp = `${file}.${randomUUID()}.tmp`
  let fd
  try {
    fd = fs.openSync(temp, 'wx', targetMode)
    fs.writeFileSync(fd, content, 'utf8')
    try { fs.fsyncSync(fd) } catch {}
    fs.closeSync(fd)
    fd = undefined
    const beforeRename = lstatSafe(file)
    if (beforeRename && (beforeRename.isSymbolicLink()
        || !beforeRename.isFile() || beforeRename.nlink > 1)) {
      fail('SETUP_UNSAFE_PATH', `${label}: destinazione cambiata durante la scrittura`)
    }
    fs.renameSync(temp, file)
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd) } catch {}
    }
    try { fs.rmSync(temp, { force: true }) } catch {}
  }
}

function withSetupLock(context, operation) {
  ensureStateDirectories(context)
  const lock = context.paths.lock
  assertNoLinksInside(context.codexHome, lock, 'lock setup')
  let fd
  try {
    fd = fs.openSync(lock, 'wx', 0o600)
    fs.writeFileSync(fd, `${process.pid}\n`, 'utf8')
  } catch (error) {
    if (fd !== undefined) {
      try { fs.closeSync(fd) } catch {}
    }
    if (error?.code === 'EEXIST') {
      fail('SETUP_BUSY', 'Configurazione occupata da un altro writer: ricaricare l’anteprima')
    }
    throw error
  }
  try {
    return operation()
  } finally {
    try { fs.closeSync(fd) } catch {}
    try { fs.rmSync(lock, { force: true }) } catch {}
  }
}

function writeBackup(context, scope, backup) {
  const directory = ensurePrivateDirectory(context.codexHome, context.paths.backups,
    'cartella backup ambito')
  const file = join(directory, `${backup.backupId}.json`)
  atomicWriteRaw(file, JSON.stringify(backup, null, 2) + '\n',
    { base: context.codexHome, label: 'backup setup' })
  return file
}

function writeJournal(context, journal) {
  atomicWriteRaw(context.paths.journal, JSON.stringify(journal, null, 2) + '\n',
    { base: context.codexHome, label: 'journal setup' })
}

function readJournal(context) {
  const file = context.paths.journal
  const stat = lstatSafe(file)
  if (!stat) return null
  if (stat.isSymbolicLink() || !stat.isFile() || stat.nlink > 1 || stat.size > MAX_PRIVATE_BYTES) {
    fail('SETUP_JOURNAL_INVALID', 'Journal setup non valido o collegato')
  }
  let journal
  try {
    journal = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    fail('SETUP_JOURNAL_INVALID', 'Journal setup non leggibile')
  }
  const expectedTarget = context.paths.config
  if (!isPlainObject(journal)
      || journal.kind !== SETUP_JOURNAL_KIND
      || journal.schemaVersion !== SETUP_SCHEMA_VERSION
      || journal.scope !== scopeOfJournal(context)
      || typeof journal.transactionId !== 'string'
      || !HEX_RE.test(journal.beforeHash ?? '')
      || !(journal.afterExists === false || (journal.afterExists === true && HEX_RE.test(journal.afterHash ?? '')))
      || typeof journal.beforeExisted !== 'boolean'
      || typeof journal.backupFile !== 'string'
      || typeof journal.target !== 'string'
      || resolve(journal.target) !== resolve(expectedTarget)
      || !isInside(context.paths.backupsDir, journal.backupFile)
      || typeof journal.revokeSmart !== 'boolean') {
    fail('SETUP_JOURNAL_INVALID', 'Journal setup incoerente: recupero manuale richiesto')
  }
  assertNoLinksInside(context.codexHome, journal.backupFile, 'backup del journal')
  return journal
}

function scopeOfJournal(context) {
  if (context.scope === 'global' || context.scope === 'project') return context.scope
  return context.paths.scopeKey === 'global' ? 'global' : 'project'
}

function readBackupFile(context, backupFile, expectedId = null) {
  const stat = lstatSafe(backupFile)
  if (!stat || stat.isSymbolicLink() || !stat.isFile() || stat.nlink > 1
      || stat.size > MAX_PRIVATE_BYTES) {
    fail('SETUP_JOURNAL_INVALID', 'Backup setup mancante o non valido')
  }
  let backup
  try {
    backup = JSON.parse(fs.readFileSync(backupFile, 'utf8'))
  } catch {
    fail('SETUP_JOURNAL_INVALID', 'Backup setup non leggibile')
  }
  if (!isPlainObject(backup)
      || backup.kind !== SETUP_BACKUP_KIND
      || backup.schemaVersion !== SETUP_SCHEMA_VERSION
      || backup.scope !== scopeOfJournal(context)
      || (backup.scope === 'project' && backup.projectKey !== context.projectKey)
      || (backup.scope === 'global' && backup.projectKey !== null && backup.projectKey !== undefined)
      || typeof backup.backupId !== 'string'
      || (expectedId !== null && backup.backupId !== expectedId)
      || typeof backup.existed !== 'boolean'
      || typeof backup.beforeHash !== 'string'
      || !HEX_RE.test(backup.beforeHash)
      || (backup.existed ? typeof backup.raw !== 'string' : backup.raw !== null)) {
    fail('SETUP_JOURNAL_INVALID', 'Backup setup incoerente')
  }
  if (backup.existed && digest(backup.raw) !== backup.beforeHash) {
    fail('SETUP_JOURNAL_INVALID', 'Backup setup danneggiato')
  }
  return backup
}

function rawBytes(file) {
  const stat = lstatSafe(file)
  if (!stat) return { exists: false, rawText: null }
  if (stat.isSymbolicLink() || !stat.isFile() || stat.nlink > 1 || stat.size > MAX_CONFIG_BYTES) {
    fail('SETUP_UNSAFE_PATH', 'Configurazione non regolare o collegata')
  }
  return { exists: true, rawText: fs.readFileSync(file, 'utf8') }
}

function writeTargetRaw(context, file, rawText, exists) {
  if (exists) {
    const base = context.paths.config === context.paths.projectConfig
      ? context.projectRoot : context.codexHome
    atomicWriteRaw(file, rawText, { base, label: 'configurazione setup' })
    const readBack = rawBytes(file)
    if (!readBack.exists || readBack.rawText !== rawText) {
      fail('SETUP_IO_ERROR', 'Verifica lettura configurazione fallita')
    }
  } else {
    const stat = lstatSafe(file)
    if (stat?.isSymbolicLink()) fail('SETUP_UNSAFE_PATH', 'Configurazione collegata non consentita')
    if (stat) fs.rmSync(file, { force: true })
    if (lstatSafe(file)) fail('SETUP_IO_ERROR', 'Rimozione configurazione non verificata')
  }
}

function restoreBackupRaw(context, backup) {
  const file = context.paths.config
  writeTargetRaw(context, file, backup.raw, backup.existed)
  const verified = rawBytes(file)
  if (backup.existed) {
    if (!verified.exists || digest(verified.rawText) !== backup.beforeHash) {
      fail('SETUP_RECOVERY_REQUIRED', 'Ripristino del backup non verificato')
    }
  } else if (verified.exists) {
    fail('SETUP_RECOVERY_REQUIRED', 'Rimozione della configurazione non verificata')
  }
}

function revokeSmartForScope(context, scope) {
  try {
    if (scope === 'project') {
      return clearProjectActivations({
        codexHome: context.codexHome,
        projectKey: context.projectKey,
      })
    }
    return clearAllActivations({ codexHome: context.codexHome })
  } catch (error) {
    const wrapped = new Error(
      'Revoca del consenso Smart non riuscita; configurazione ripristinata. '
      + (error?.message || 'Ripetere la verifica.'))
    wrapped.code = 'SETUP_REVOCATION_FAILED'
    throw wrapped
  }
}

function recoverJournalLocked(context, scope) {
  const journal = readJournal(context)
  if (!journal) return { recovered: false }
  const backup = readBackupFile(context, journal.backupFile)
  if (backup.beforeHash !== journal.beforeHash
      || backup.existed !== journal.beforeExisted) {
    fail('SETUP_JOURNAL_INVALID', 'Journal e backup non corrispondono')
  }
  const current = rawBytes(context.paths.config)
  const currentHash = current.exists ? digest(current.rawText) : null
  const matchesAfter = journal.afterExists
    ? currentHash === journal.afterHash : currentHash === null
  if (matchesAfter) {
    let revokedSmart = null
    if (journal.revokeSmart) revokedSmart = revokeSmartForScope(context, scope)
    fs.rmSync(context.paths.journal, { force: true })
    return {
      recovered: 'committed',
      backupId: journal.transactionId,
      revokedSmart,
    }
  }
  const matchesBefore = journal.beforeExisted
    ? currentHash === journal.beforeHash : currentHash === null
  if (matchesBefore) {
    fs.rmSync(context.paths.journal, { force: true })
    return { recovered: 'cleaned', backupId: journal.transactionId }
  }
  restoreBackupRaw(context, backup)
  fs.rmSync(context.paths.journal, { force: true })
  return { recovered: 'rolled_back', backupId: journal.transactionId }
}

export function recoverSetup(input = {}) {
  checkInput(input, RECOVER_FIELDS, 'recoverSetup')
  const scope = input.scope
  if (!SETUP_SCOPES.includes(scope)) fail('SETUP_INVALID_FIELD', 'scope non valido')
  const context = normalizeContext(input, {
    scope,
    requireProject: scope === 'project',
  })
  return withSetupLock(context, () => recoverJournalLocked(context, scope))
}

function scopeConfig(state, scope) {
  return scope === 'global' ? state.globalRaw : state.projectRaw
}

function scopeRawForState(state, scope, candidate) {
  return scope === 'global'
    ? state.resolver(candidate, state.projectRaw.value)
    : state.resolver(state.globalRaw.value, candidate)
}

function verifyAndCommit(context, state, scope, candidate, preview, { afterRaw = null, afterExists = true } = {}) {
  const current = scopeConfig(state, scope)
  const target = context.paths.config
  const now = state.context.now ?? new Date().toISOString()
  const backupId = randomUUID()
  const beforeHash = digest(current.exists ? current.rawText : '')
  const afterText = afterExists ? (afterRaw ?? (JSON.stringify(candidate, null, 2) + '\n')) : null
  const afterHash = afterExists ? digest(afterText) : null
  const backup = {
    schemaVersion: SETUP_SCHEMA_VERSION,
    kind: SETUP_BACKUP_KIND,
    backupId,
    scope,
    projectKey: scope === 'project' ? context.projectKey : null,
    createdAt: now,
    existed: current.exists,
    raw: current.exists ? current.rawText : null,
    beforeHash,
    setup: effectiveSetupFor(state, scope, current.value, loadCatalog()),
  }
  const backupFile = writeBackup(context, scope, backup)
  const journal = {
    schemaVersion: SETUP_SCHEMA_VERSION,
    kind: SETUP_JOURNAL_KIND,
    transactionId: backupId,
    scope,
    projectKey: scope === 'project' ? context.projectKey : null,
    target: target,
    backupFile,
    beforeExisted: current.exists,
    beforeHash,
    afterExists,
    afterHash,
    revokeSmart: preview.revocations.some(item => item.kind === 'smart-session-activation'),
    state: 'prepared',
    createdAt: now,
  }
  writeJournal(context, journal)
  let revokedSmart = null
  try {
    journal.state = 'writing'
    writeJournal(context, journal)
    writeTargetRaw(context, target, afterText, afterExists)
    const verified = rawBytes(target)
    if (afterExists) {
      if (!verified.exists || verified.rawText !== afterText) {
        fail('SETUP_IO_ERROR', 'Verifica lettura configurazione fallita')
      }
    } else if (verified.exists) {
      fail('SETUP_IO_ERROR', 'Rimozione configurazione non verificata')
    }
    journal.state = 'verified'
    writeJournal(context, journal)
    if (journal.revokeSmart) revokedSmart = revokeSmartForScope(context, scope)
    fs.rmSync(context.paths.journal, { force: true })
  } catch (error) {
    try {
      restoreBackupRaw(context, backup)
      fs.rmSync(context.paths.journal, { force: true })
    } catch (rollbackError) {
      const wrapped = new Error(
        'Applicazione non riuscita e ripristino non verificato: eseguire setup recover. '
        + (error?.message || ''))
      wrapped.code = error?.code === 'SETUP_REVOCATION_FAILED'
        ? 'SETUP_REVOCATION_FAILED' : 'SETUP_RECOVERY_REQUIRED'
      wrapped.recoveryRequired = true
      throw wrapped
    }
    if (error?.code === 'SETUP_REVOCATION_FAILED') throw error
    const wrapped = new Error(error?.message || 'Applicazione setup non riuscita')
    wrapped.code = error?.code && String(error.code).startsWith('SETUP_')
      ? error.code : 'SETUP_IO_ERROR'
    throw wrapped
  }
  return {
    backupId,
    beforeHash,
    afterHash,
    revokedSmart,
    verification: {
      readBack: true,
      verified: true,
      setup: afterExists
        ? (preview.proposed?.setup ?? identifySetup(candidate, loadCatalog()))
        : null,
    },
  }
}

function sameSemanticConfig(a, b) {
  try {
    return isDeepStrictEqual(upgrade(a ?? {}), upgrade(b ?? {}))
  } catch {
    return false
  }
}

export function applySetup(input = {}) {
  checkInput(input, APPLY_FIELDS, 'applySetup')
  if (input.confirm !== true) {
    fail('SETUP_CONFIRMATION_REQUIRED', 'Serve una conferma esplicita del diff corrente')
  }
  if (typeof input.fingerprint !== 'string' || !HEX_RE.test(input.fingerprint)) {
    fail('SETUP_MISSING_FIELD', 'Impronta dell’anteprima obbligatoria')
  }
  const scope = input.scope
  if (!SETUP_SCOPES.includes(scope)) fail('SETUP_INVALID_FIELD', 'scope non valido')
  const context = normalizeContext(input, {
    scope,
    requireProject: scope === 'project',
  })
  return withSetupLock(context, () => {
    recoverJournalLocked(context, scope)
    const state = loadState(input, { scope, requireProject: scope === 'project' })
    const catalog = loadCatalog()
    const built = buildPreview(state, input, catalog)
    const preview = built.preview
    const currentRaw = upgrade(scopeConfig(state, scope).value)
    if (sameSemanticConfig(currentRaw, built.candidate)) {
      return {
        schemaVersion: SETUP_SCHEMA_VERSION,
        operation: 'apply',
        applied: true,
        changed: false,
        idempotent: true,
        scope,
        setup: effectiveSetupFor(state, scope, scopeConfig(state, scope).value, catalog),
        fingerprint: preview.fingerprint,
        backupId: null,
        revocations: [],
        verification: { readBack: true, verified: true, changed: false },
      }
    }
    if (preview.fingerprint !== input.fingerprint) {
      const error = new Error('Anteprima obsoleta: ricaricare diff e simulazioni prima di applicare')
      error.code = 'STALE_PREVIEW'
      error.currentFingerprint = preview.fingerprint
      error.preview = preview
      throw error
    }
    if (preview.blockingReasons.length) {
      const error = new Error(preview.blockingReasons[0].message)
      error.code = 'SETUP_BLOCKED'
      error.reasons = preview.blockingReasons
      throw error
    }
    const committed = verifyAndCommit(context, state, scope, built.candidate, preview)
    return {
      schemaVersion: SETUP_SCHEMA_VERSION,
      operation: 'apply',
      applied: true,
      changed: true,
      idempotent: false,
      scope,
      setup: committed.verification.setup,
      fingerprint: preview.fingerprint,
      backupId: committed.backupId,
      revocations: preview.revocations,
      revokedSmart: committed.revokedSmart,
      authorizationRequirements: preview.authorizationRequirements,
      verification: committed.verification,
    }
  })
}

function validateBackupMetadata(context, backup, fallbackId) {
  if (!isPlainObject(backup)
      || backup.kind !== SETUP_BACKUP_KIND
      || backup.schemaVersion !== SETUP_SCHEMA_VERSION
      || backup.scope !== scopeOfJournal(context)
      || (backup.scope === 'project' && backup.projectKey !== context.projectKey)
      || (backup.scope === 'global' && backup.projectKey !== null && backup.projectKey !== undefined)
      || typeof backup.backupId !== 'string'
      || typeof backup.existed !== 'boolean'
      || typeof backup.beforeHash !== 'string'
      || !HEX_RE.test(backup.beforeHash)
      || (backup.existed ? typeof backup.raw !== 'string' : backup.raw !== null)) {
    fail('SETUP_CORRUPT', `Backup non valido: ${fallbackId}`)
  }
  if (backup.existed && digest(backup.raw) !== backup.beforeHash) {
    fail('SETUP_CORRUPT', `Backup danneggiato: ${fallbackId}`)
  }
  return backup
}

export function listBackups(input = {}) {
  checkInput(input, BACKUPS_FIELDS, 'listBackups')
  const scope = input.scope
  if (!SETUP_SCOPES.includes(scope)) fail('SETUP_INVALID_FIELD', 'scope non valido')
  const context = normalizeContext(input, {
    scope,
    requireProject: scope === 'project',
  })
  assertNoLinksInside(context.codexHome, context.paths.backups, 'cartella backup setup')
  const stat = lstatSafe(context.paths.backups)
  if (!stat) return []
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    fail('SETUP_UNSAFE_PATH', 'Cartella backup setup non valida')
  }
  const backups = []
  for (const entry of fs.readdirSync(context.paths.backups, { withFileTypes: true })) {
    if (!entry.isFile() || !/^[a-zA-Z0-9_-]+\.json$/.test(entry.name)) continue
    const file = join(context.paths.backups, entry.name)
    try {
      const backup = validateBackupMetadata(
        context, JSON.parse(fs.readFileSync(file, 'utf8')), entry.name.slice(0, -5))
      const stamp = lstatSafe(file)?.mtimeMs ?? 0
      backups.push({
        backupId: backup.backupId,
        createdAt: backup.createdAt ?? null,
        existed: backup.existed,
        setup: backup.setup ?? null,
        scope: backup.scope,
        _file: file,
        _sort: Number.isFinite(Date.parse(backup.createdAt)) ? Date.parse(backup.createdAt) : stamp,
      })
    } catch (error) {
      if (error?.code === 'SETUP_UNSAFE_PATH') throw error
    }
  }
  return backups.sort((a, b) =>
    b._sort - a._sort || compareText(String(b.backupId), String(a.backupId)))
    .map(({ _file, _sort, ...backup }) => backup)
}

function latestBackup(context) {
  const list = listBackupsFromContext(context)
  if (!list.length) fail('SETUP_BACKUP_NOT_FOUND', 'Nessun backup disponibile per questo ambito')
  return validateBackupMetadata(
    context, JSON.parse(fs.readFileSync(list[0]._file, 'utf8')), list[0].backupId)
}

function listBackupsFromContext(context) {
  assertNoLinksInside(context.codexHome, context.paths.backups, 'cartella backup setup')
  const stat = lstatSafe(context.paths.backups)
  if (!stat) return []
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    fail('SETUP_UNSAFE_PATH', 'Cartella backup setup non valida')
  }
  const rows = []
  for (const entry of fs.readdirSync(context.paths.backups, { withFileTypes: true })) {
    if (!entry.isFile() || !/^[a-zA-Z0-9_-]+\.json$/.test(entry.name)) continue
    const file = join(context.paths.backups, entry.name)
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
      const backup = validateBackupMetadata(context, raw, entry.name.slice(0, -5))
      const stamp = lstatSafe(file)?.mtimeMs ?? 0
      rows.push({
        ...backup,
        _file: file,
        _sort: Number.isFinite(Date.parse(backup.createdAt)) ? Date.parse(backup.createdAt) : stamp,
      })
    } catch (error) {
      if (error?.code === 'SETUP_UNSAFE_PATH') throw error
    }
  }
  return rows.sort((a, b) =>
    b._sort - a._sort || compareText(String(b.backupId), String(a.backupId)))
}

function backupValue(raw) {
  if (raw === null) return {}
  let value
  try {
    value = JSON.parse(raw.replace(/^\uFEFF/, ''))
  } catch {
    fail('SETUP_CORRUPT', 'Configurazione nel backup non leggibile')
  }
  if (!isPlainObject(value)) fail('SETUP_CORRUPT', 'Configurazione nel backup non valida')
  if (hasOwn(value, 'schemaVersion') && value.schemaVersion !== SETUP_SCHEMA_VERSION) {
    fail('SETUP_UNSUPPORTED_SCHEMA', 'Configurazione futura nel backup non supportata')
  }
  rejectDangerousKeys(value, 'backup')
  return value
}

function buildRestorePreview(state, input, catalog) {
  const scope = input.scope
  if (!SETUP_SCOPES.includes(scope)) fail('SETUP_INVALID_FIELD', 'scope non valido')
  if (scope === 'project' && !state.context.projectRoot) {
    fail('SETUP_CONTEXT_REQUIRED', 'projectRoot obbligatorio per restore')
  }
  const target = input.target ?? (hasOwn(input, 'backupId') ? 'backup' : 'latest')
  if (!['latest', 'backup', 'inherited'].includes(target)) {
    fail('SETUP_INVALID_FIELD', 'target deve essere latest, backup oppure inherited')
  }
  if (target === 'inherited' && scope !== 'project') {
    fail('SETUP_INVALID_FIELD', 'inherited è disponibile solo per l’ambito project')
  }
  let candidateRaw
  let selectedBackup = null
  if (target === 'inherited') {
    const current = upgrade(scopeConfig(state, scope).value)
    const setupName = identifySetup(current, catalog)
    const { rest, routing } = splitSetup(current)
    if (setupName === 'custom' && Object.keys(routing).length) {
      fail('SETUP_CUSTOM_RESET_REQUIRES_BACKUP',
        'Setup personalizzato: ripristinare un backup oppure modificare le singole chiavi')
    }
    candidateRaw = encodeConfig(rest)
  } else {
    const id = input.backupId
      ?? (target === 'backup' ? null : null)
    if (target === 'backup' && !id) fail('SETUP_MISSING_FIELD', 'backupId obbligatorio')
    if (id) {
      const file = join(state.context.paths.backups, `${id}.json`)
      if (!/^[A-Za-z0-9_-]+$/.test(id) || !isInside(state.context.paths.backups, file)) {
        fail('SETUP_INVALID_FIELD', 'backupId non valido')
      }
      assertNoLinksInside(state.context.codexHome, file, 'backup setup')
      const stat = lstatSafe(file)
      if (!stat) fail('SETUP_BACKUP_NOT_FOUND', 'Backup non trovato')
      selectedBackup = validateBackupMetadata(
        state.context, JSON.parse(fs.readFileSync(file, 'utf8')), id)
    } else {
      selectedBackup = latestBackup(state.context)
    }
    candidateRaw = backupValue(selectedBackup.raw)
  }
  let candidateResolved
  try {
    candidateResolved = scopeRawForState(state, scope, candidateRaw)
  } catch (error) {
    fail('SETUP_INVALID_CONFIG', error?.message || 'Configurazione del backup non valida')
  }
  const availability = normalizeAvailabilityInput(input.available, candidateResolved)
  const revocations = predictionRevocations(state, scope, candidateRaw)
  const diff = buildDiff(state, scope, candidateRaw, state.resolved, candidateResolved,
    null, null, revocations)
  const preconditions = preconditionsOf(state, catalog, availability)
  const preview = {
    schemaVersion: SETUP_SCHEMA_VERSION,
    operation: 'restore',
    scope,
    target,
    backupId: selectedBackup?.backupId ?? null,
    backupCreatedAt: selectedBackup?.createdAt ?? null,
    proposed: {
      setup: effectiveSetupFor(state, scope, candidateRaw, catalog),
      ...publicSummary(candidateResolved, state.policyView),
    },
    before: publicSummary(state.resolved, state.policyView),
    after: publicSummary(candidateResolved, state.policyView),
    diff,
    fingerprint: null,
    preconditions,
    simulations: simulateAll(candidateResolved, availability),
    effects: effectFacts(candidateResolved),
    revocations,
    authorizationRequirements: authorizationRequirements(
      state, scope, null, upgrade(candidateRaw).externalModels ?? [], candidateResolved, candidateRaw),
    blockingReasons: [],
    applicable: true,
    preserved: {
      policy: true,
      revocations: true,
      trust: true,
      providerApprovals: true,
      supervisorConsent: true,
      credentials: true,
    },
    dryRun: input.confirm !== true,
    writes: false,
    requiresConfirmation: true,
  }
  preview.fingerprint = digest({
    schemaVersion: SETUP_SCHEMA_VERSION,
    scope,
    target,
    backupId: preview.backupId,
    backupHash: selectedBackup?.beforeHash ?? null,
    preconditions,
    candidate: upgrade(candidateRaw),
    proposed: preview.proposed,
    diff,
    simulations: preview.simulations,
    effects: preview.effects,
    revocations,
  })
  return {
    preview,
    candidate: candidateRaw,
    selectedBackup,
    catalog,
  }
}

export function restoreSetup(input = {}) {
  checkInput(input, RESTORE_FIELDS, 'restoreSetup')
  const scope = input.scope
  if (!SETUP_SCOPES.includes(scope)) fail('SETUP_INVALID_FIELD', 'scope non valido')
  if (input.confirm !== true) {
    const state = loadState(input, { scope, requireProject: scope === 'project' })
    return buildRestorePreview(state, input, loadCatalog()).preview
  }
  if (typeof input.fingerprint !== 'string' || !HEX_RE.test(input.fingerprint)) {
    fail('SETUP_MISSING_FIELD', 'Impronta dell’anteprima obbligatoria')
  }
  const context = normalizeContext(input, {
    scope,
    requireProject: scope === 'project',
  })
  return withSetupLock(context, () => {
    recoverJournalLocked(context, scope)
    const state = loadState(input, { scope, requireProject: scope === 'project' })
    const catalog = loadCatalog()
    const built = buildRestorePreview(state, input, catalog)
    const preview = built.preview
    const currentRaw = scopeConfig(state, scope)
    const afterExists = built.selectedBackup ? built.selectedBackup.existed : true
    if (sameSemanticConfig(currentRaw.value, built.candidate) && afterExists === currentRaw.exists) {
      return {
        schemaVersion: SETUP_SCHEMA_VERSION,
        operation: 'restore',
        applied: true,
        changed: false,
        idempotent: true,
        scope,
        target: preview.target,
        backupId: preview.backupId,
        setup: effectiveSetupFor(state, scope, currentRaw.value, catalog),
        fingerprint: preview.fingerprint,
        revocations: [],
        verification: { readBack: true, verified: true, changed: false },
      }
    }
    if (preview.fingerprint !== input.fingerprint) {
      const error = new Error('Anteprima di ripristino obsoleta: ricaricare il diff')
      error.code = 'STALE_PREVIEW'
      error.currentFingerprint = preview.fingerprint
      error.preview = preview
      throw error
    }
    const afterRaw = built.selectedBackup
      ? (afterExists ? built.selectedBackup.raw : null)
      : (JSON.stringify(built.candidate, null, 2) + '\n')
    const committed = verifyAndCommit(context, state, scope, built.candidate, preview, {
      afterRaw,
      afterExists,
    })
    return {
      schemaVersion: SETUP_SCHEMA_VERSION,
      operation: 'restore',
      applied: true,
      changed: true,
      idempotent: false,
      scope,
      target: preview.target,
      backupId: preview.backupId,
      savedBackupId: committed.backupId,
      setup: committed.verification.setup,
      fingerprint: preview.fingerprint,
      revocations: preview.revocations,
      revokedSmart: committed.revokedSmart,
      authorizationRequirements: preview.authorizationRequirements,
      verification: committed.verification,
    }
  })
}

export function resetSetup(input = {}) {
  const allowed = new Set([...RESTORE_FIELDS, 'backupId', 'target'])
  checkInput(input, allowed, 'resetSetup')
  return restoreSetup({ ...input, scope: 'project', target: 'inherited' })
}

export function exportPreset(input = {}) {
  checkInput(input, EXPORT_FIELDS, 'exportPreset')
  const state = loadState(input)
  const catalog = loadCatalog()
  const active = activeSetup(state, catalog)
  const scope = input.scope ?? active.source
  let resolved
  if (scope === 'global') resolved = state.globalResolved
  else if (scope === 'project' && state.context.projectRoot) resolved = state.resolved
  else resolved = state.resolved
  const profileName = resolved.profile
  const profile = resolved.profiles[profileName]
  const activeProfile = {}
  for (const key of PROFILE_FIELDS) {
    if (!hasOwn(profile, key)) continue
    if (key === 'supervisor') {
      activeProfile.supervisor = typeof profile.supervisor === 'string'
        ? profile.supervisor
        : {
            model: profile.supervisor.model,
            effort: profile.supervisor.effort,
          }
    } else if (key === 'recommendedSupervisor') {
      activeProfile.recommendedSupervisor = profile.recommendedSupervisor
        ? { model: profile.recommendedSupervisor.model, effort: profile.recommendedSupervisor.effort }
        : null
    } else if (key === 'levels') {
      activeProfile.levels = profile.levels.map(row => {
        const copy = {}
        for (const field of ROW_FIELDS) {
          if (hasOwn(row, field)) copy[field] = structuredClone(row[field])
        }
        return copy
      })
    } else if (key === 'roles') {
      activeProfile.roles = Object.fromEntries(Object.entries(profile.roles).map(([role, row]) => {
        const copy = {}
        for (const field of ROW_FIELDS) {
          if (hasOwn(row, field)) copy[field] = structuredClone(row[field])
        }
        return [role, copy]
      }))
    } else {
      activeProfile[key] = structuredClone(profile[key])
    }
  }
  const smart = {}
  for (const key of SMART_FIELDS) {
    if (hasOwn(resolved.smartDelegation, key)) {
      smart[key] = structuredClone(resolved.smartDelegation[key])
    }
  }
  smart.activation = 'invoked'
  const portable = {
    schemaVersion: SETUP_SCHEMA_VERSION,
    kind: SETUP_PRESET_KIND,
    basedOn: active.setup ?? 'custom',
    profile: profileName,
    providerPolicy: {
      mode: resolved.openaiOnly ? 'openai-only' : resolved.mode,
      openaiOnly: resolved.openaiOnly === true,
      allowedModels: resolved.openaiOnly ? [] : [...resolved.externalModels],
      maxExternalRisk: resolved.maxExternalRisk,
    },
    profiles: { [profileName]: activeProfile },
    loop: { maxAttempts: resolved.loop.maxAttempts },
    smartDelegation: smart,
  }
  return portablePresetFrom(portable).preset
}

// Export one read-only helper for callers that need to validate a catalog
// preset without applying it.
export function setupPresetCatalog() {
  const catalog = loadCatalog()
  return catalog.entries.map(entry => ({
    name: entry.name,
    profile: entry.profile,
    mode: entry.mode,
    supervisor: entry.supervisor,
    externalModels: [...(entry.upgraded.externalModels ?? [])],
  }))
}
