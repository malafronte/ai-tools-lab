// Persistent, user-controlled security decisions for UX policy v1.
//
// State lives under CODEX_HOME, outside the project. Project files are
// pseudonymous and can only hold decisions bound to that project. Revocations
// are append-only, so restoring a configuration or a previous policy file does
// not silently revive a revoked decision.

import fs from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

import {
  POLICY_ROLES,
  POLICY_SCHEMA_VERSION,
  normalizePolicyDecision,
  normalizeProjectKey,
  validateLegacyProviders,
} from './policy.mjs'

export const POLICY_STORE_KIND = 'cxo-ux-policy-state'
export const POLICY_STORE_DIRECTORY = 'ux-policy'

const UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/
const SOURCE_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/
const STATE_FIELDS = new Set([
  'schemaVersion', 'kind', 'scope', 'projectKey', 'revision', 'updatedAt',
  'legacyProviders', 'decisions',
])
const REVOCATION_FIELDS = new Set([
  'schemaVersion', 'id', 'scope', 'projectKey', 'model', 'provider', 'role',
  'risk', 'at', 'source',
])
const TARGET_FIELDS = new Set(['model', 'provider', 'role', 'risk', 'projectKey'])

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  throw error
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function has(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key)
}

function checkFields(value, allowed, label) {
  if (!isPlainObject(value)) fail('POLICY_STORE_INVALID', `${label} non valido`)
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) fail('POLICY_STORE_UNKNOWN_FIELD', `Campo sconosciuto in ${label}`)
  }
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

function digest(value, length = 24) {
  return createHash('sha256').update(canonicalJson(value)).digest('hex').slice(0, length)
}

function normalizeNow(value) {
  const now = value instanceof Date ? value.toISOString() : value
  if (typeof now !== 'string' || !UTC_RE.test(now)
      || !Number.isFinite(Date.parse(now))
      || new Date(now).toISOString() !== now) {
    fail('POLICY_STORE_INVALID_FIELD', 'Istante UTC non valido')
  }
  return now
}

function normalizeTimestamp(value, label, { optional = false } = {}) {
  if ((value === undefined || value === null) && optional) return null
  return normalizeNow(value)
}

function normalizePath(value, label) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    fail('POLICY_STORE_INVALID_FIELD', `${label} non valido`)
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
  const rel = relative(parent, child)
  return rel === '' || (!isAbsolute(rel) && !/^\.\.(?:[\\/]|$)/.test(rel))
}

function assertHomeOutsideProject(home, projectRoot) {
  if (projectRoot === undefined || projectRoot === null) return
  const project = nearestRealPath(normalizePath(projectRoot, 'projectRoot'))
  const codexHome = nearestRealPath(home)
  if (isInside(project, codexHome)) {
    fail('POLICY_HOME_INSIDE_PROJECT',
      'Tenere l’archivio policy in CODEX_HOME, fuori dal progetto')
  }
}

function assertNoLinkChain(baseHome, target) {
  const stop = resolve(baseHome)
  let current = resolve(target)
  if (!isInside(stop, current)) {
    fail('POLICY_UNSAFE_PATH', 'Percorso policy fuori da CODEX_HOME')
  }
  while (true) {
    const stat = fs.lstatSync(current, { throwIfNoEntry: false })
    if (stat?.isSymbolicLink()) {
      fail('POLICY_UNSAFE_PATH', 'Percorso policy collegato non consentito')
    }
    if (current === stop) break
    const parent = dirname(current)
    if (parent === current) break
    current = parent
  }
}

function ensureDirectory(path, home) {
  const stop = resolve(home)
  const target = resolve(path)
  if (!isInside(stop, target)) fail('POLICY_UNSAFE_PATH', 'Percorso policy fuori da CODEX_HOME')
  const rel = relative(stop, target)
  const parts = rel ? rel.split(/[\\/]+/).filter(Boolean) : []
  let current = stop
  for (const part of parts) {
    current = join(current, part)
    const stat = fs.lstatSync(current, { throwIfNoEntry: false })
    if (stat?.isSymbolicLink()) {
      fail('POLICY_UNSAFE_PATH', 'Percorso policy collegato non consentito')
    }
    if (!stat) fs.mkdirSync(current, { mode: 0o700 })
    else if (!stat.isDirectory()) {
      fail('POLICY_UNSAFE_PATH', 'La directory policy non è una cartella')
    }
  }
}

function rejectFileLink(path) {
  const stat = fs.lstatSync(path, { throwIfNoEntry: false })
  if (stat?.isSymbolicLink()) {
    fail('POLICY_UNSAFE_PATH', 'File policy collegato non consentito')
  }
  if (stat && !stat.isFile()) fail('POLICY_UNSAFE_PATH', 'Il percorso policy non è un file')
}

export function policyStorePaths({
  codexHome,
  projectKey = null,
  projectRoot = null,
} = {}) {
  const home = normalizePath(codexHome, 'codexHome')
  assertHomeOutsideProject(home, projectRoot)
  const key = projectKey === null || projectKey === undefined
    ? null : normalizeProjectKey(projectKey)
  const base = join(home, 'orchestrator', POLICY_STORE_DIRECTORY, `v${POLICY_SCHEMA_VERSION}`)
  assertNoLinkChain(home, base)
  return {
    home,
    base,
    global: join(base, 'global.json'),
    project: key === null ? null : join(base, 'projects', `${key}.json`),
    projects: join(base, 'projects'),
    revocations: join(base, 'revocations.jsonl'),
    lock: join(base, '.lock'),
  }
}

export function emptyPolicyState(scope = 'global', projectKey = null) {
  if (scope !== 'global' && scope !== 'project') {
    fail('POLICY_STORE_INVALID_FIELD', 'Ambito policy non valido')
  }
  const key = scope === 'project' ? normalizeProjectKey(projectKey, true) : null
  return {
    schemaVersion: POLICY_SCHEMA_VERSION,
    kind: POLICY_STORE_KIND,
    scope,
    projectKey: key,
    revision: 0,
    updatedAt: null,
    legacyProviders: null,
    decisions: [],
  }
}

function normalizeStoredDecision(value, state, index) {
  const decision = normalizePolicyDecision(value, { label: `decisione[${index}]` })
  if (state.scope === 'project' && decision.effect === 'allow') {
    if (decision.projectKey !== state.projectKey) {
      fail('POLICY_SCOPE_VIOLATION',
        'Una decisione del progetto deve essere legata al progetto canonico')
    }
  }
  return decision
}

export function normalizePolicyState(value, { scope, projectKey = null } = {}) {
  checkFields(value, STATE_FIELDS, 'stato policy')
  if (value.schemaVersion !== POLICY_SCHEMA_VERSION) {
    fail('POLICY_UNSUPPORTED_SCHEMA', 'Versione dello schema policy non supportata')
  }
  if (value.kind !== POLICY_STORE_KIND) fail('POLICY_STORE_INVALID', 'Tipo stato policy non valido')
  const expectedKey = scope === 'project' ? normalizeProjectKey(projectKey, true) : null
  if (value.scope !== scope || value.projectKey !== expectedKey) {
    fail('POLICY_SCOPE_MISMATCH', 'Ambito dello stato policy non coerente')
  }
  if (!Number.isSafeInteger(value.revision) || value.revision < 0) {
    fail('POLICY_STORE_INVALID_FIELD', 'Revisione policy non valida')
  }
  const updatedAt = normalizeTimestamp(value.updatedAt, 'updatedAt', { optional: true })
  let legacyProviders = null
  if (value.legacyProviders !== null && value.legacyProviders !== undefined) {
    if (!Array.isArray(value.legacyProviders)) {
      fail('POLICY_STORE_INVALID_FIELD', 'legacyProviders non valido')
    }
    const seen = new Set()
    legacyProviders = []
    for (const provider of value.legacyProviders) {
      const normalized = validateLegacyProviders([provider])[0]
      if (!seen.has(normalized)) legacyProviders.push(normalized)
      seen.add(normalized)
    }
  }
  if (!Array.isArray(value.decisions)) {
    fail('POLICY_STORE_INVALID_FIELD', 'decisions non valido')
  }
  const state = {
    schemaVersion: POLICY_SCHEMA_VERSION,
    kind: POLICY_STORE_KIND,
    scope,
    projectKey: expectedKey,
    revision: value.revision,
    updatedAt,
    legacyProviders,
    decisions: [],
  }
  state.decisions = value.decisions.map((item, index) =>
    normalizeStoredDecision(item, state, index))
  const ids = state.decisions.map(item => item.id).filter(Boolean)
  if (new Set(ids).size !== ids.length) fail('POLICY_ID_CONFLICT', 'ID decisione duplicato')
  return state
}

function readJson(path, label) {
  rejectFileLink(path)
  let parsed
  try {
    parsed = JSON.parse(fs.readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
  } catch (error) {
    fail('POLICY_STORE_CORRUPT', `${label} non leggibile o JSON non valido`)
  }
  return parsed
}

function loadScopedState(path, scope, projectKey) {
  if (!fs.existsSync(path)) return emptyPolicyState(scope, projectKey)
  return normalizePolicyState(readJson(path, 'stato policy'), { scope, projectKey })
}

function normalizeRevocationEvent(value, index) {
  checkFields(value, REVOCATION_FIELDS, `revoca[${index}]`)
  if (value.schemaVersion !== POLICY_SCHEMA_VERSION) {
    fail('POLICY_UNSUPPORTED_SCHEMA', 'Versione revoca non supportata')
  }
  if (typeof value.id !== 'string' || !ID_RE.test(value.id)) {
    fail('POLICY_STORE_INVALID_FIELD', `id revoca non valido[${index}]`)
  }
  if (value.scope !== 'global' && value.scope !== 'project') {
    fail('POLICY_STORE_INVALID_FIELD', `ambito revoca non valido[${index}]`)
  }
  const projectKey = value.projectKey === null
    ? null : normalizeProjectKey(value.projectKey)
  if (value.scope === 'project' && projectKey === null) {
    fail('POLICY_STORE_INVALID_FIELD', 'Revoca di progetto senza projectKey')
  }
  if (value.scope === 'global' && projectKey !== null) {
    fail('POLICY_STORE_INVALID_FIELD', 'Revoca globale con projectKey')
  }
  const createdAt = normalizeTimestamp(value.at, 'at')
  if (value.source !== undefined && value.source !== null
      && (typeof value.source !== 'string' || !SOURCE_RE.test(value.source))) {
    fail('POLICY_STORE_INVALID_FIELD', 'Origine revoca non valida')
  }
  const decision = normalizePolicyDecision({
    id: value.id,
    effect: 'deny',
    kind: 'revocation',
    model: value.model ?? null,
    provider: value.provider ?? null,
    role: value.role ?? null,
    risk: value.risk ?? null,
    projectKey,
    createdAt,
    source: value.source ?? 'user',
  }, { label: `revoca[${index}]` })
  return {
    schemaVersion: POLICY_SCHEMA_VERSION,
    id: value.id,
    scope: value.scope,
    projectKey,
    model: decision.model,
    provider: decision.provider,
    role: decision.role,
    risk: decision.risk,
    at: createdAt,
    source: decision.source,
  }
}

function revocationDecision(event) {
  return {
    id: event.id,
    effect: 'deny',
    kind: 'revocation',
    model: event.model,
    provider: event.provider,
    role: event.role,
    risk: event.risk,
    projectKey: event.projectKey,
    contextApproved: null,
    createdAt: event.at,
    expiresAt: null,
    revokedAt: null,
    source: event.source,
  }
}

function loadRevocations(path) {
  rejectFileLink(path)
  if (!fs.existsSync(path)) return []
  let text
  try {
    text = fs.readFileSync(path, 'utf8').replace(/^\uFEFF/, '')
  } catch {
    fail('POLICY_STORE_CORRUPT', 'Registro revoche non leggibile')
  }
  const lines = text.split(/\r?\n/).filter(line => line.trim().length > 0)
  return lines.map((line, index) => {
    let parsed
    try {
      parsed = JSON.parse(line)
    } catch {
      fail('POLICY_STORE_CORRUPT', `Revoca non valida alla riga ${index + 1}`)
    }
    return normalizeRevocationEvent(parsed, index)
  })
}

function readStoreUnlocked(paths, projectKey) {
  const global = loadScopedState(paths.global, 'global', null)
  const project = paths.project
    ? loadScopedState(paths.project, 'project', projectKey)
    : emptyPolicyState('project', projectKey)
  const allRevocations = loadRevocations(paths.revocations)
  const revocations = allRevocations.filter(item =>
    item.scope === 'global' || item.projectKey === projectKey)
  const legacyProviders = project.legacyProviders !== null
    ? project.legacyProviders
    : global.legacyProviders !== null
      ? global.legacyProviders
      : ['openai']
  return {
    schemaVersion: POLICY_SCHEMA_VERSION,
    kind: 'cxo-ux-policy-view',
    global,
    project,
    legacyProviders: [...legacyProviders],
    decisions: [...global.decisions, ...project.decisions],
    revocations,
    allRevocations,
    source: fs.existsSync(paths.global) || (paths.project && fs.existsSync(paths.project))
      || fs.existsSync(paths.revocations) ? 'store' : 'default',
  }
}

export function loadPolicyStore(options = {}) {
  const { codexHome, projectKey = null, projectRoot = null } = options
  const paths = policyStorePaths({ codexHome, projectKey, projectRoot })
  const view = readStoreUnlocked(paths, paths.project ? normalizeProjectKey(projectKey) : null)
  return {
    schemaVersion: POLICY_SCHEMA_VERSION,
    paths,
    global: view.global,
    project: paths.project ? view.project : null,
    legacyProviders: view.legacyProviders,
    decisions: view.decisions,
    revocations: view.revocations,
    allRevocations: view.allRevocations,
    source: view.source,
  }
}

export function policyTrustFromStore(view) {
  return {
    legacyProviders: [...view.legacyProviders],
    decisions: structuredClone(view.decisions),
    revocations: structuredClone(view.revocations.map(revocationDecision)),
  }
}

export function legacyTrustStatus(view) {
  const global = view.global?.legacyProviders ?? null
  const project = view.project?.legacyProviders ?? null
  const source = project !== null ? 'project' : global !== null ? 'global' : 'default'
  const effective = source === 'project'
    ? [...project] : source === 'global' ? [...global] : ['openai']
  return { global, project, source, effective }
}

function atomicWrite(path, content, home) {
  ensureDirectory(dirname(path), home)
  rejectFileLink(path)
  const temp = `${path}.${randomUUID()}.tmp`
  let fd
  try {
    fd = fs.openSync(temp, 'wx', 0o600)
    fs.writeFileSync(fd, content, 'utf8')
    try { fs.fsyncSync(fd) } catch {}
    fs.closeSync(fd)
    fd = undefined
    fs.renameSync(temp, path)
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd) } catch {}
    }
    try { fs.rmSync(temp, { force: true }) } catch {}
  }
}

function saveState(path, state, paths) {
  const normalized = normalizePolicyState(state, {
    scope: state.scope,
    projectKey: state.projectKey,
  })
  atomicWrite(path, JSON.stringify(normalized, null, 2) + '\n', paths.home)
  return normalized
}

function withLock(paths, operation) {
  ensureDirectory(dirname(paths.lock), paths.home)
  rejectFileLink(paths.lock)
  let fd
  try {
    fd = fs.openSync(paths.lock, 'wx', 0o600)
    fs.writeFileSync(fd, `${process.pid}\n`, 'utf8')
  } catch (error) {
    if (fd !== undefined) {
      try { fs.closeSync(fd) } catch {}
      try { fs.rmSync(paths.lock, { force: true }) } catch {}
    }
    if (error?.code === 'EEXIST') fail('POLICY_BUSY', 'Archivio policy occupato da un altro writer')
    throw error
  }
  try {
    return operation()
  } finally {
    try { fs.closeSync(fd) } catch {}
    try { fs.rmSync(paths.lock, { force: true }) } catch {}
  }
}

function scopePaths(paths, scope, projectKey) {
  if (scope === 'global') return { file: paths.global, projectKey: null }
  if (scope === 'project') {
    const key = normalizeProjectKey(projectKey, true)
    return {
      file: join(paths.projects, `${key}.json`),
      projectKey: key,
    }
  }
  fail('POLICY_STORE_INVALID_FIELD', 'Ambito policy non valido')
}

export function updatePolicyState({
  codexHome,
  projectKey = null,
  projectRoot = null,
  scope = 'project',
  expectedRevision,
  now,
  mutate,
} = {}) {
  const paths = policyStorePaths({ codexHome, projectKey, projectRoot })
  const target = scopePaths(paths, scope, projectKey)
  if (typeof mutate !== 'function') fail('POLICY_STORE_INVALID_FIELD', 'Mutazione policy mancante')
  const timestamp = normalizeNow(now ?? new Date().toISOString())
  return withLock(paths, () => {
    const current = loadScopedState(target.file, scope, target.projectKey)
    if (expectedRevision !== undefined && expectedRevision !== null
        && expectedRevision !== current.revision) {
      fail('POLICY_CONFLICT', 'Revisione policy cambiata: ricaricare lo stato')
    }
    const draft = structuredClone(current)
    const replacement = mutate(draft)
    const next = replacement === undefined ? draft : replacement
    next.revision = current.revision + 1
    next.updatedAt = timestamp
    const saved = saveState(target.file, next, paths)
    const verified = loadScopedState(target.file, scope, target.projectKey)
    if (canonicalJson(verified) !== canonicalJson(saved)) {
      fail('POLICY_STORE_CORRUPT', 'Verifica lettura stato policy fallita')
    }
    return verified
  })
}

function prepareDecision(decision, { now, projectKey, scope }) {
  const timestamp = normalizeNow(now ?? new Date().toISOString())
  const normalized = normalizePolicyDecision({
    ...decision,
    createdAt: decision.createdAt ?? timestamp,
    source: decision.source ?? 'user',
  })
  if (normalized.kind === 'supervisor-context') {
    if (normalized.projectKey === null || normalized.projectKey === '*') {
      fail('POLICY_SCOPE_VIOLATION', 'Il consenso supervisore richiede un progetto esatto')
    }
    if (projectKey !== null && normalized.projectKey !== projectKey) {
      fail('POLICY_SCOPE_VIOLATION', 'Consenso supervisore per un altro progetto')
    }
  }
  if (scope === 'project' && normalized.effect === 'allow'
      && normalized.projectKey !== projectKey) {
    fail('POLICY_SCOPE_VIOLATION', 'Decisione allow non legata al progetto corrente')
  }
  if (!normalized.id) {
    normalized.id = `pol_${digest({
      effect: normalized.effect,
      kind: normalized.kind,
      model: normalized.model,
      provider: normalized.provider,
      role: normalized.role,
      risk: normalized.risk,
      projectKey: normalized.projectKey,
      contextApproved: normalized.contextApproved,
      expiresAt: normalized.expiresAt,
      source: normalized.source,
    })}`
  }
  return normalized
}

function decisionIdentity(decision) {
  return canonicalJson({
    id: decision.id,
    effect: decision.effect,
    kind: decision.kind,
    model: decision.model,
    provider: decision.provider,
    role: decision.role,
    risk: decision.risk,
    projectKey: decision.projectKey,
    contextApproved: decision.contextApproved,
    expiresAt: decision.expiresAt,
    source: decision.source,
  })
}

export function recordPolicyDecision({
  codexHome,
  projectKey = null,
  projectRoot = null,
  scope = 'project',
  decision,
  now,
  expectedRevision,
} = {}) {
  const paths = policyStorePaths({ codexHome, projectKey, projectRoot })
  const target = scopePaths(paths, scope, projectKey)
  const prepared = prepareDecision(decision, {
    now,
    projectKey: target.projectKey ?? (projectKey === null ? null : normalizeProjectKey(projectKey)),
    scope,
  })
  return withLock(paths, () => {
    const current = loadScopedState(target.file, scope, target.projectKey)
    if (expectedRevision !== undefined && expectedRevision !== null
        && expectedRevision !== current.revision) {
      fail('POLICY_CONFLICT', 'Revisione policy cambiata: ricaricare lo stato')
    }
    const existing = current.decisions.find(item => item.id === prepared.id)
    if (existing) {
      if (decisionIdentity(existing) !== decisionIdentity(prepared)) {
        fail('POLICY_ID_CONFLICT', 'ID decisione già usato con contenuto differente')
      }
      return { replayed: true, state: current }
    }
    const next = structuredClone(current)
    next.decisions.push(prepared)
    next.revision = current.revision + 1
    next.updatedAt = prepared.createdAt
    const saved = saveState(target.file, next, paths)
    const verified = loadScopedState(target.file, scope, target.projectKey)
    if (canonicalJson(verified) !== canonicalJson(saved)) {
      fail('POLICY_STORE_CORRUPT', 'Verifica lettura stato policy fallita')
    }
    return { replayed: false, state: verified }
  })
}

function prepareTarget(target, { scope, projectKey }) {
  if (!isPlainObject(target)) fail('POLICY_INVALID_FIELD', 'Bersaglio revoca non valido')
  for (const key of Object.keys(target)) {
    if (!TARGET_FIELDS.has(key)) fail('POLICY_UNKNOWN_FIELD', 'Campo sconosciuto in bersaglio revoca')
  }
  if (!has(target, 'model') && !has(target, 'provider')) {
    fail('POLICY_INVALID_FIELD', 'Una revoca deve indicare almeno modello o provider')
  }
  const targetProject = scope === 'global'
    ? (target.projectKey === undefined ? null : target.projectKey)
    : normalizeProjectKey(projectKey, true)
  if (scope === 'project' && target.projectKey !== undefined
      && target.projectKey !== targetProject) {
    fail('POLICY_SCOPE_VIOLATION', 'La revoca di progetto non può riguardare un altro progetto')
  }
  return {
    model: target.model ?? null,
    provider: target.provider ?? null,
    role: target.role ?? null,
    risk: target.risk ?? null,
    projectKey: targetProject,
  }
}

export function revokePolicy({
  codexHome,
  projectKey = null,
  projectRoot = null,
  scope = 'project',
  target,
  now,
  eventId,
  source = 'user',
} = {}) {
  const paths = policyStorePaths({ codexHome, projectKey, projectRoot })
  const key = scope === 'project'
    ? normalizeProjectKey(projectKey, true) : null
  const at = normalizeNow(now ?? new Date().toISOString())
  const preparedTarget = prepareTarget(target, { scope, projectKey: key })
  const decision = normalizePolicyDecision({
    id: eventId,
    effect: 'deny',
    kind: 'revocation',
    ...preparedTarget,
    createdAt: at,
    source,
  }, { label: 'revoca' })
  const id = decision.id ?? `rev_${digest({
    schemaVersion: POLICY_SCHEMA_VERSION,
    scope,
    projectKey: key,
    ...preparedTarget,
  })}`
  const event = normalizeRevocationEvent({
    schemaVersion: POLICY_SCHEMA_VERSION,
    id,
    scope,
    projectKey: key,
    model: preparedTarget.model,
    provider: preparedTarget.provider,
    role: preparedTarget.role,
    risk: preparedTarget.risk,
    at,
    source,
  }, 0)
  return withLock(paths, () => {
    const existing = loadRevocations(paths.revocations)
    const duplicate = existing.find(item => item.id === event.id)
    if (duplicate) {
      const sameTarget = canonicalJson({
        scope: duplicate.scope,
        projectKey: duplicate.projectKey,
        model: duplicate.model,
        provider: duplicate.provider,
        role: duplicate.role,
        risk: duplicate.risk,
      }) === canonicalJson({
        scope: event.scope,
        projectKey: event.projectKey,
        model: event.model,
        provider: event.provider,
        role: event.role,
        risk: event.risk,
      })
      if (!sameTarget) {
        fail('POLICY_ID_CONFLICT', 'ID revoca già usato con contenuto differente')
      }
      return { replayed: true, event: duplicate, revocationCount: existing.length }
    }
    const next = [...existing, event]
    atomicWrite(paths.revocations,
      next.map(item => JSON.stringify(item)).join('\n') + '\n', paths.home)
    const verified = loadRevocations(paths.revocations)
    if (verified.length !== next.length) {
      fail('POLICY_STORE_CORRUPT', 'Verifica lettura registro revoche fallita')
    }
    return { replayed: false, event, revocationCount: next.length }
  })
}

function legacyHashForProject(projectRoot) {
  const root = fs.existsSync(projectRoot)
    ? fs.realpathSync(projectRoot) : resolve(projectRoot)
  return createHash('sha256')
    .update(JSON.stringify(root, null, 2) + '\n')
    .digest('hex')
}

function readLegacyTrust(file) {
  if (!file || !fs.existsSync(file)) return { present: false, providers: null }
  rejectFileLink(file)
  let parsed
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  } catch {
    fail('POLICY_STORE_CORRUPT', 'Archivio fiducia legacy non leggibile')
  }
  checkFields(parsed, new Set(['providers']), 'archivio fiducia legacy')
  if (parsed.providers === null) return { present: true, providers: null }
  if (!Array.isArray(parsed.providers)) {
    fail('POLICY_STORE_INVALID_FIELD', 'Provider legacy non validi')
  }
  const seen = new Set()
  const providers = []
  for (const provider of parsed.providers) {
    const normalized = validateLegacyProviders([provider])[0]
    if (!seen.has(normalized)) providers.push(normalized)
    seen.add(normalized)
  }
  return { present: true, providers }
}

export function migrateLegacyTrust({
  codexHome,
  projectKey = null,
  projectRoot = null,
  legacyDirectory = null,
  legacyProjectFile = null,
  now,
} = {}) {
  const paths = policyStorePaths({ codexHome, projectKey, projectRoot })
  const legacyDir = legacyDirectory
    ? normalizePath(legacyDirectory, 'legacyDirectory')
    : join(paths.home, 'orchestrator', 'sensitive-trust')
  const timestamp = normalizeNow(now ?? new Date().toISOString())
  const normalizedProjectKey = projectKey === null || projectKey === undefined
    ? null : normalizeProjectKey(projectKey)
  const legacyProjectPath = normalizedProjectKey
    ? (legacyProjectFile
      ? normalizePath(legacyProjectFile, 'legacyProjectFile')
      : projectRoot
        ? join(legacyDir, `${legacyHashForProject(projectRoot)}.json`)
        : null)
    : null
  const globalLegacy = readLegacyTrust(join(legacyDir, 'global.json'))
  const projectLegacy = legacyProjectPath
    ? readLegacyTrust(legacyProjectPath)
    : { present: false, providers: null }

  if (!globalLegacy.present && !projectLegacy.present) {
    return { migrated: false, global: false, project: false }
  }

  return withLock(paths, () => {
    let migratedGlobal = false
    let migratedProject = false
    if (globalLegacy.present && !fs.existsSync(paths.global)) {
      const state = emptyPolicyState('global')
      state.revision = 1
      state.updatedAt = timestamp
      state.legacyProviders = globalLegacy.providers
      saveState(paths.global, state, paths)
      migratedGlobal = true
    }
    if (normalizedProjectKey && projectLegacy.present && paths.project
        && !fs.existsSync(paths.project)) {
      const state = emptyPolicyState('project', normalizedProjectKey)
      state.revision = 1
      state.updatedAt = timestamp
      state.legacyProviders = projectLegacy.providers
      saveState(paths.project, state, paths)
      migratedProject = true
    }
    return {
      migrated: migratedGlobal || migratedProject,
      global: migratedGlobal,
      project: migratedProject,
    }
  })
}

// Portable presets intentionally carry no local grants, consents, revocations,
// project identifiers, timestamps or actor identifiers.
export function exportPortablePolicy({
  codexHome,
  projectKey = null,
  projectRoot = null,
} = {}) {
  const view = loadPolicyStore({ codexHome, projectKey, projectRoot })
  const restrictions = view.decisions
    .filter(item => item.effect === 'deny'
      && ['policy-block', 'preset-import'].includes(item.kind)
      && (item.projectKey === null || item.projectKey === '*'))
    .map(item => ({
      effect: 'deny',
      kind: item.kind,
      model: item.model,
      provider: item.provider,
      role: item.role,
      risk: item.risk,
    }))
  return {
    schemaVersion: POLICY_SCHEMA_VERSION,
    kind: 'cxo-policy-preset',
    restrictions,
  }
}

export function listPolicyDecisionRoles() {
  return [...POLICY_ROLES]
}
