// Consent lives outside repositories. Legacy records without scope are per chat.
import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import {
  SMART_ACTIVATION_MODES,
  isId,
  resolveSmartPaths,
} from './contracts.mjs'

const SCHEMA_VERSION = 1
const DEFAULT_TTL_MS = 12 * 60 * 60 * 1000
const LOCK_TIMEOUT_MS = 1500
const LOCK_POLL_MS = 10
const WAIT_CELL = new Int32Array(new SharedArrayBuffer(4))
const RESERVED_WINDOWS_NAME = /^(?:con|prn|aux|nul|clock\$|com[0-9]|lpt[0-9])$/i

function fail(code, message = code) {
  return Object.assign(new Error(message), { code })
}

function check(condition, code, message) {
  if (!condition) throw fail(code, message)
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function expectFields(value, required, optional = []) {
  check(isPlainObject(value), 'INVALID_FIELD')
  for (const key of required) check(Object.hasOwn(value, key), 'MISSING_FIELD')
  for (const key of Object.keys(value)) {
    check(required.includes(key) || optional.includes(key), 'UNKNOWN_FIELD')
  }
}

function safeId(value, field) {
  check(typeof value === 'string' && isId(value) && !RESERVED_WINDOWS_NAME.test(value),
    'INVALID_ID', field + ' non valido')
}

function normalizeNow(value) {
  if (value === undefined) return Date.now()
  const now = value instanceof Date ? value.getTime() : value
  check(Number.isSafeInteger(now) && now >= 0, 'INVALID_FIELD', 'Ora non valida')
  return now
}

function lstatSafe(path) {
  try {
    return fs.lstatSync(path)
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return undefined
    throw error
  }
}

function assertHomeSafe(codexHome) {
  const root = resolve(codexHome)
  check(root !== dirname(root), 'UNSAFE_PATH', 'CODEX_HOME non valido')
  const cwd = resolve(process.cwd())
  const rel = relative(cwd, root)
  check(isAbsolute(rel) || /^\.\.(?:[\\/]|$)/.test(rel), 'UNSAFE_PATH',
    'CODEX_HOME deve essere esterno al repository corrente')
  const ancestors = []
  for (let current = root; ; current = dirname(current)) {
    ancestors.unshift(current)
    if (dirname(current) === current) break
  }
  for (const current of ancestors) {
    const info = lstatSafe(current)
    if (info) {
      check(!info.isSymbolicLink() && info.isDirectory(), 'UNSAFE_PATH',
        'Componente di CODEX_HOME non sicuro')
    }
    check(!lstatSafe(join(current, '.git')), 'UNSAFE_PATH',
      'CODEX_HOME non può trovarsi in un repository Git')
    check(!lstatSafe(join(current, '.orchestrator', 'config.json')), 'UNSAFE_PATH',
      'CODEX_HOME non può trovarsi in un progetto configurato')
  }
}

function assertNoLinks(path) {
  let current = resolve(path)
  while (true) {
    const info = lstatSafe(current)
    check(!info?.isSymbolicLink(), 'UNSAFE_PATH', 'Percorso collegato non consentito')
    const parent = dirname(current)
    if (parent === current) break
    current = parent
  }
}

function pathsFor(codexHome) {
  assertHomeSafe(codexHome)
  const paths = resolveSmartPaths(codexHome)
  assertNoLinks(paths.smartDir)
  assertNoLinks(paths.activationsFile)
  return paths
}

function target({ scope = 'session', projectKey, chatRef }) {
  check(['session', 'project', 'global'].includes(scope), 'INVALID_FIELD', 'Ambito Smart non valido')
  if (scope !== 'global') safeId(projectKey, 'projectKey')
  if (scope === 'session') safeId(chatRef, 'chatRef')
  return {
    projectKey: scope === 'global' ? null : projectKey,
    chatRef: scope === 'session' ? chatRef : null,
    ...(scope === 'session' ? {} : { scope }),
  }
}

function normalizeEntry(entry) {
  expectFields(entry, ['projectKey', 'chatRef', 'mode', 'updatedAt', 'expiresAt'], ['scope', 'permanent'])
  const key = target(entry)
  check(key.projectKey === entry.projectKey && key.chatRef === entry.chatRef, 'ACTIVATION_CORRUPT')
  if (key.scope) check(entry.mode !== 'session', 'ACTIVATION_CORRUPT')
  if (Object.hasOwn(entry, 'permanent')) {
    check(entry.permanent === true && key.scope && entry.mode === 'auto', 'ACTIVATION_CORRUPT')
  }
  check(SMART_ACTIVATION_MODES.includes(entry.mode), 'ACTIVATION_CORRUPT')
  check(Number.isSafeInteger(entry.updatedAt) && entry.updatedAt >= 0, 'ACTIVATION_CORRUPT')
  if (entry.mode === 'invoked' || entry.permanent) {
    check(entry.expiresAt === null, 'ACTIVATION_CORRUPT')
  } else {
    check(Number.isSafeInteger(entry.expiresAt) && entry.expiresAt > entry.updatedAt,
      'ACTIVATION_CORRUPT')
  }
  return {
    ...key,
    ...(entry.permanent ? { permanent: true } : {}),
    mode: entry.mode,
    updatedAt: entry.updatedAt,
    expiresAt: entry.expiresAt,
  }
}

function normalizeDocument(value) {
  expectFields(value, ['schemaVersion', 'activations'])
  check(value.schemaVersion === SCHEMA_VERSION, 'ACTIVATION_CORRUPT')
  check(Array.isArray(value.activations) && value.activations.length <= 4096,
    'ACTIVATION_CORRUPT')
  const activations = value.activations.map(normalizeEntry)
  const keys = activations.map(entry => `${entry.projectKey}\0${entry.chatRef}`)
  check(new Set(keys).size === keys.length, 'ACTIVATION_CORRUPT')
  return { schemaVersion: SCHEMA_VERSION, activations }
}

function readDocument(file) {
  const info = lstatSafe(file)
  if (!info) return { schemaVersion: SCHEMA_VERSION, activations: [] }
  check(!info.isSymbolicLink() && info.isFile() && info.nlink === 1, 'UNSAFE_PATH')
  let parsed
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  } catch (error) {
    throw fail('ACTIVATION_CORRUPT',
      `Registro attivazioni non valido: ${error.message}`)
  }
  return normalizeDocument(parsed)
}

function atomicWrite(file, value) {
  const parent = dirname(file)
  assertNoLinks(parent)
  fs.mkdirSync(parent, { recursive: true, mode: 0o700 })
  assertNoLinks(parent)
  const temp = `${file}.${randomUUID()}.tmp`
  fs.writeFileSync(temp, JSON.stringify(value, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
  })
  try {
    fs.renameSync(temp, file)
  } finally {
    fs.rmSync(temp, { force: true })
  }
}

function withLock(paths, fn) {
  assertNoLinks(paths.locksDir)
  fs.mkdirSync(paths.locksDir, { recursive: true, mode: 0o700 })
  assertNoLinks(paths.locksDir)
  const lock = join(paths.locksDir, 'activations.lock')
  const deadline = Date.now() + LOCK_TIMEOUT_MS
  let fd
  while (fd === undefined) {
    try {
      fd = fs.openSync(lock, 'wx', 0o600)
    } catch (error) {
      if (error.code !== 'EEXIST' || Date.now() >= deadline) {
        throw fail('ACTIVATION_LOCK', 'Registro attivazioni occupato')
      }
      Atomics.wait(WAIT_CELL, 0, 0, LOCK_POLL_MS)
    }
  }
  try {
    return fn()
  } finally {
    try { fs.closeSync(fd) } catch {}
    try { fs.unlinkSync(lock) } catch {}
  }
}

function locate(document, projectKey, chatRef) {
  return document.activations.findIndex(entry =>
    entry.projectKey === projectKey && entry.chatRef === chatRef)
}

function describe(entry, now) {
  if (entry.mode === 'invoked') {
    return { active: false, mode: 'invoked', expiresAt: null, reason: 'disabled' }
  }
  if (entry.expiresAt !== null && entry.expiresAt <= now) {
    return {
      active: false,
      mode: entry.mode,
      expiresAt: entry.expiresAt,
      reason: 'expired',
    }
  }
  return {
    active: true,
    mode: entry.mode,
    expiresAt: entry.expiresAt,
    reason: 'active',
  }
}

// Report stored grants even when a narrower rule masks a permanent grant.
function activationScopes({ codexHome, projectKey, chatRef, now = Date.now() }) {
  const document = readDocument(pathsFor(codexHome).activationsFile)
  const scopes = {}
  for (const scope of ['global', 'project', 'session']) {
    if (scope === 'session' && !chatRef) continue
    const key = target({ scope, projectKey, chatRef })
    const entry = document.activations[locate(document, key.projectKey, key.chatRef)]
    if (entry) scopes[scope] = { ...describe(entry, now), permanent: entry.permanent === true }
  }
  return scopes
}

export function readActivation(options) {
  expectFields(options, ['projectKey', 'chatRef'], ['codexHome', 'now'])
  safeId(options.projectKey, 'projectKey')
  safeId(options.chatRef, 'chatRef')
  const now = normalizeNow(options.now)
  return resolveActivation(activationScopes({ ...options, now }))
}

function resolveActivation(scopes) {
  // Explicit denials always win. Otherwise use the most specific live grant.
  const entries = ['session', 'project', 'global'].filter(scope => scopes[scope])
  const scope = entries.find(key => scopes[key].reason === 'disabled')
    ?? entries.find(key => scopes[key].active)
    ?? entries[0]
  if (!scope) return { active: false, mode: null, expiresAt: null, reason: 'missing' }
  const { permanent, ...state } = scopes[scope]
  return scope === 'session' ? state : { ...state, scope }
}

export function writeActivation(options) {
  expectFields(options, ['mode'], ['projectKey', 'chatRef', 'codexHome', 'ttlMs', 'now', 'scope', 'permanent'])
  const key = target(options)
  check(!key.scope || options.mode !== 'session', 'INVALID_FIELD', 'Usare auto per progetto o globale')
  if (Object.hasOwn(options, 'permanent')) {
    check(options.permanent === true && key.scope && options.mode === 'auto' &&
      !Object.hasOwn(options, 'ttlMs'), 'INVALID_FIELD', 'Consenso permanente non valido')
  }
  check(SMART_ACTIVATION_MODES.includes(options.mode), 'INVALID_FIELD',
    'Modalità di attivazione non valida')
  const now = normalizeNow(options.now)
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS
  check(Number.isSafeInteger(ttlMs) && ttlMs > 0, 'INVALID_FIELD',
    'Durata di attivazione non valida')
  const expiresAt = options.mode === 'invoked' || options.permanent ? null : now + ttlMs
  check(expiresAt === null || Number.isSafeInteger(expiresAt), 'INVALID_FIELD',
    'Scadenza di attivazione non valida')
  const paths = pathsFor(options.codexHome)
  return withLock(paths, () => {
    const document = readDocument(paths.activationsFile)
    const entry = {
      ...key,
      ...(options.permanent ? { permanent: true } : {}),
      mode: options.mode,
      updatedAt: now,
      expiresAt,
    }
    const index = locate(document, entry.projectKey, entry.chatRef)
    if (index === -1) document.activations.push(entry)
    else document.activations[index] = entry
    atomicWrite(paths.activationsFile, normalizeDocument(document))
    return { ...describe(entry, now), ...(key.scope ? { scope: key.scope } : {}) }
  })
}

export function clearActivation(options) {
  expectFields(options, [], ['projectKey', 'chatRef', 'codexHome', 'scope'])
  const key = target(options)
  const paths = pathsFor(options.codexHome)
  if (!lstatSafe(paths.activationsFile)) return { cleared: false }
  return withLock(paths, () => {
    const document = readDocument(paths.activationsFile)
    const index = locate(document, key.projectKey, key.chatRef)
    if (index === -1) return { cleared: false }
    document.activations.splice(index, 1)
    atomicWrite(paths.activationsFile, normalizeDocument(document))
    return { cleared: true }
  })
}

// Internal helper used when a setup change invalidates every per-chat consent
// belonging to that project. It deliberately leaves replies/trust untouched.
export function clearProjectActivations(options) {
  expectFields(options, ['projectKey'], ['codexHome'])
  safeId(options.projectKey, 'projectKey')
  const raw = resolveSmartPaths(options.codexHome)
  if (!lstatSafe(raw.activationsFile)) return { cleared: 0 }
  const paths = pathsFor(options.codexHome)
  return withLock(paths, () => {
    const document = readDocument(paths.activationsFile)
    const before = document.activations.length
    document.activations = document.activations.filter(entry =>
      entry.scope || entry.mode === 'invoked' || entry.projectKey !== options.projectKey)
    const cleared = before - document.activations.length
    if (cleared > 0) atomicWrite(paths.activationsFile, normalizeDocument(document))
    return { cleared }
  })
}

export function clearAllActivations(options = {}) {
  expectFields(options, [], ['codexHome'])
  const raw = resolveSmartPaths(options.codexHome)
  if (!lstatSafe(raw.activationsFile)) return { cleared: 0 }
  const paths = pathsFor(options.codexHome)
  return withLock(paths, () => {
    const document = readDocument(paths.activationsFile)
    const before = document.activations.length
    document.activations = document.activations.filter(entry => entry.scope || entry.mode === 'invoked')
    const cleared = before - document.activations.length
    if (cleared > 0) {
      atomicWrite(paths.activationsFile, normalizeDocument(document))
    }
    return { cleared }
  })
}

function effectiveActivation(config, record) {
  if (record?.reason === 'unavailable') {
    return { active: false, mode: 'invoked', expiresAt: null, reason: 'unavailable' }
  }
  if (record?.reason === 'disabled') {
    return { active: false, mode: 'invoked', expiresAt: null, reason: 'disabled' }
  }
  if (record?.reason === 'expired') {
    return { active: false, mode: 'invoked', expiresAt: record.expiresAt, reason: 'expired' }
  }
  if (record?.active) {
    return {
      active: true,
      mode: record.mode,
      expiresAt: record.expiresAt,
      reason: record.reason,
    }
  }
  return {
    active: false,
    mode: 'invoked',
    expiresAt: null,
    reason: config.activation === 'auto' ? 'activation_consent_missing'
      : config.activation === 'session' ? 'session_consent_missing' : 'invoked_only',
  }
}

export function smartActivationState({ c, codexHome, projectKey, chatRef, now }) {
  let grants = null
  try {
    grants = activationScopes({ codexHome, projectKey, chatRef, now: normalizeNow(now) })
  } catch {
    // An unreadable registry cannot authorize automation.
  }
  if (!chatRef) {
    return {
      grants,
      scope: null,
      active: false,
      mode: 'invoked',
      expiresAt: null,
      reason: 'chat_id_missing',
      record: null,
    }
  }
  const record = grants ? resolveActivation(grants)
    : { active: false, mode: null, expiresAt: null, reason: 'unavailable' }
  const scope = record.scope ?? (record.mode ? 'session' : null)
  const state = effectiveActivation(c.smartDelegation, record)
  if (state.active && (!c.enabled || c.blockedReason || !c.smartDelegation.enabled ||
      (record.scope && c.smartDelegation.activation !== 'auto'))) {
    return { ...state, active: false, mode: 'invoked', reason: 'policy_denied', scope, record, grants }
  }
  return { ...state, scope, record, grants }
}
