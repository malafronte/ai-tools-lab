// Operational Smart Delegation ledger and budget store.
// State lives under $CODEX_HOME/orchestrator/smart. Event logs are append-only
// JSONL files; operational snapshots are written atomically under a per-request
// lock. Reservations are persisted before any worker starts and are never
// released by reconciliation.

import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import {
  DEFAULT_SMART_CONFIG,
  canReserveWorker,
  isId,
  isPathInside,
  resolveSmartPaths,
  routesEqual,
  validateBudgetSnapshot,
  validateReservation,
  validateSmartEvent,
  validateSmartEventStream
} from './contracts.mjs'

const SCHEMA_VERSION = 1
const LIMIT_KEYS = Object.freeze([
  'maxWorkersPerRequest',
  'maxDispatchWaves',
  'parallel',
  'hostParallel'
])
const STATE_KEYS = Object.freeze([
  'schemaVersion',
  'requestGroupId',
  'limits',
  'reservations',
  'revision'
])
const FALLBACK_LIMITS = Object.freeze({
  maxWorkersPerRequest: DEFAULT_SMART_CONFIG.maxWorkersPerRequest,
  maxDispatchWaves: DEFAULT_SMART_CONFIG.maxDispatchWaves,
  parallel: 1,
  hostParallel: 1
})
const MAX_EVENT_BYTES = 64 * 1024
const MAX_LOG_BYTES = 8 * 1024 * 1024
const MAX_STATE_BYTES = 1024 * 1024
const MAX_RESERVATIONS = 1024
const LOCK_WAIT_MS = 1000
const LOCK_POLL_MS = 10
const RESERVED_WINDOWS_NAME = /^(?:con|prn|aux|nul|clock\$|com[0-9]|lpt[0-9])$/i
const WAIT_CELL = new Int32Array(new SharedArrayBuffer(4))

function fail(code, { message, cause, ...extra } = {}) {
  const error = new Error(message ?? code)
  error.code = code
  if (cause !== undefined) error.cause = cause
  Object.assign(error, extra)
  return error
}

function check(condition, code = 'INVALID_FIELD', message) {
  if (!condition) throw fail(code, { message })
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

function jsonClone(value) {
  return JSON.parse(JSON.stringify(value))
}

function sameJson(left, right) {
  return isDeepStrictEqual(jsonClone(left), right)
}

function safePathId(value) {
  return typeof value === 'string' && isId(value) && !RESERVED_WINDOWS_NAME.test(value)
}

function lstatPath(path) {
  try {
    return fs.lstatSync(path)
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return undefined
    if (error.code === 'EACCES' || error.code === 'EPERM') {
      throw fail('STORAGE_UNAVAILABLE', {
        message: 'Percorso non accessibile',
        storage: 'unavailable',
        cause: error
      })
    }
    throw error
  }
}

function mapFsError(error) {
  if (!error || typeof error !== 'object') return error
  if (['EACCES', 'EPERM', 'EROFS'].includes(error.code)) {
    return fail('STORAGE_READ_ONLY', {
      message: 'Archivio Smart non scrivibile',
      storage: 'read_only',
      reason: 'budget_unverifiable',
      cause: error
    })
  }
  if (['ENOSPC', 'EDQUOT', 'EIO'].includes(error.code)) {
    return fail('STORAGE_UNAVAILABLE', {
      message: 'Archivio Smart non disponibile',
      storage: 'unavailable',
      reason: 'budget_unverifiable',
      cause: error
    })
  }
  return error
}

function storageError(storage) {
  if (storage === 'read_only') {
    return fail('STORAGE_READ_ONLY', {
      message: 'Archivio Smart in sola lettura',
      storage: 'read_only',
      reason: 'budget_unverifiable'
    })
  }
  return fail('STORAGE_UNAVAILABLE', {
    message: 'Archivio Smart non disponibile',
    storage: 'unavailable',
    reason: 'budget_unverifiable'
  })
}

function budgetError(reason, budget) {
  return fail(reason, {
    message: `Prenotazione non consentita: ${reason}`,
    reason,
    budget: jsonClone(budget)
  })
}

function mapReserveError(error) {
  if (error?.code === 'STORAGE_READ_ONLY' || error?.code === 'STORAGE_UNAVAILABLE') {
    return fail('budget_unverifiable', {
      message: 'Limite di budget non verificabile',
      reason: 'budget_unverifiable',
      storage: error.storage,
      cause: error.cause ?? error
    })
  }
  return error
}

function validateLimits(value) {
  expectFields(value, LIMIT_KEYS)
  check(Number.isSafeInteger(value.maxWorkersPerRequest)
    && value.maxWorkersPerRequest >= 1 && value.maxWorkersPerRequest <= 8, 'INVALID_FIELD')
  check(Number.isSafeInteger(value.maxDispatchWaves)
    && value.maxDispatchWaves >= 1 && value.maxDispatchWaves <= 3, 'INVALID_FIELD')
  check(Number.isSafeInteger(value.parallel)
    && value.parallel >= 1 && value.parallel <= 12, 'INVALID_FIELD')
  check(Number.isSafeInteger(value.hostParallel)
    && value.hostParallel >= 0 && value.hostParallel <= 12, 'INVALID_FIELD')
  return value
}

function cloneLimits(limits) {
  return {
    maxWorkersPerRequest: limits.maxWorkersPerRequest,
    maxDispatchWaves: limits.maxDispatchWaves,
    parallel: limits.parallel,
    hostParallel: limits.hostParallel
  }
}

function intersectLimits(left, right) {
  return {
    maxWorkersPerRequest: Math.min(left.maxWorkersPerRequest, right.maxWorkersPerRequest),
    maxDispatchWaves: Math.min(left.maxDispatchWaves, right.maxDispatchWaves),
    parallel: Math.min(left.parallel, right.parallel),
    hostParallel: Math.min(left.hostParallel, right.hostParallel)
  }
}

function assertHomeSafe(codexHome) {
  const root = resolve(codexHome)
  const cwd = resolve(process.cwd())
  const rel = relative(cwd, root)
  check(isAbsolute(rel) || /^\.\.(?:[\\/]|$)/.test(rel), 'UNSAFE_PATH',
    'CODEX_HOME deve essere esterno al repository corrente')
  check(root !== dirname(root), 'UNSAFE_PATH', 'CODEX_HOME non valido')
  const ancestors = []
  for (let current = root; ; current = dirname(current)) {
    ancestors.unshift(current)
    if (dirname(current) === current) break
  }
  for (const current of ancestors) {
    const info = lstatPath(current)
    if (info) {
      check(!info.isSymbolicLink() && info.isDirectory(), 'UNSAFE_PATH',
        'Componente di CODEX_HOME non sicuro')
    }
    check(!lstatPath(join(current, '.git')), 'UNSAFE_PATH',
      'CODEX_HOME non può trovarsi in un repository Git')
    check(!lstatPath(join(current, '.orchestrator', 'config.json')), 'UNSAFE_PATH',
      'CODEX_HOME non può trovarsi in un progetto configurato')
  }
}

function resolveStorePaths(codexHome, projectKey, requestGroupId) {
  if (codexHome !== undefined) {
    check(typeof codexHome === 'string' && codexHome.length > 0
      && !codexHome.includes('\0'), 'INVALID_FIELD')
  }
  const paths = resolveSmartPaths(codexHome, { projectKey, requestGroupId })
  check(safePathId(projectKey) && safePathId(requestGroupId), 'UNSAFE_PATH',
    'Identificativi non sicuri per il percorso')
  check(isPathInside(paths.codexHome, paths.smartDir), 'UNSAFE_PATH')
  check(isPathInside(paths.smartDir, paths.requestStateFile), 'UNSAFE_PATH')
  check(isPathInside(paths.smartDir, paths.requestEventFile), 'UNSAFE_PATH')
  check(isPathInside(paths.smartDir, paths.locksDir), 'UNSAFE_PATH')
  assertHomeSafe(paths.codexHome)
  return paths
}

function lockDirectory(paths, projectKey) {
  const projectLockDir = join(paths.locksDir, projectKey)
  check(isPathInside(paths.locksDir, projectLockDir), 'UNSAFE_PATH')
  return projectLockDir
}

function ensureDirectory(path, { create = false, strict = true } = {}) {
  let info = lstatPath(path)
  if (!info) {
    if (!create) return false
    try {
      fs.mkdirSync(path, { mode: 0o700 })
    } catch (error) {
      if (error.code !== 'EEXIST') throw mapFsError(error)
      info = lstatPath(path)
    }
    info = info ?? lstatPath(path)
  }
  check(info && info.isDirectory() && !info.isSymbolicLink(), 'UNSAFE_PATH',
    'Directory del registro non sicura')
  if (strict && process.platform !== 'win32') {
    check((info.mode & 0o077) === 0, 'UNSAFE_PATH',
      'Directory del registro con permessi troppo ampi')
  }
  return true
}

function assertNoSymlinkAncestors(targetDir) {
  const root = resolve(targetDir)
  check(root !== dirname(root), 'UNSAFE_PATH', 'Percorso non valido')
  const ancestors = []
  for (let current = root; ; current = dirname(current)) {
    ancestors.unshift(current)
    if (dirname(current) === current) break
  }
  for (const current of ancestors) {
    const info = lstatPath(current)
    if (info) {
      check(!info.isSymbolicLink() && info.isDirectory(), 'UNSAFE_PATH',
        'Componente del percorso non sicuro')
    }
  }
}

function resolveFallbackPaths(fallbackRoot, projectKey, requestGroupId = null) {
  check(typeof fallbackRoot === 'string' && fallbackRoot.length > 0
    && !fallbackRoot.includes('\0') && isAbsolute(fallbackRoot), 'UNSAFE_PATH',
  'Percorso di fallback Smart non valido')
  check(safePathId(projectKey), 'UNSAFE_PATH', 'projectKey non sicuro per il percorso')
  if (requestGroupId !== null) {
    check(safePathId(requestGroupId), 'UNSAFE_PATH', 'requestGroupId non sicuro per il percorso')
  }
  const smartDir = resolve(fallbackRoot)
  const stateDir = join(smartDir, 'state')
  const eventsDir = join(smartDir, 'events')
  const locksDir = join(smartDir, 'locks')
  const projectStateDir = join(stateDir, projectKey)
  const projectEventsDir = join(eventsDir, projectKey)
  const requestStateFile = requestGroupId === null ? null : join(projectStateDir, `${requestGroupId}.json`)
  const requestEventFile = requestGroupId === null ? null : join(projectEventsDir, `${requestGroupId}.jsonl`)
  check(isPathInside(smartDir, stateDir), 'UNSAFE_PATH')
  check(isPathInside(smartDir, eventsDir), 'UNSAFE_PATH')
  check(isPathInside(smartDir, locksDir), 'UNSAFE_PATH')
  check(isPathInside(smartDir, projectStateDir), 'UNSAFE_PATH')
  check(isPathInside(smartDir, projectEventsDir), 'UNSAFE_PATH')
  if (requestStateFile) check(isPathInside(smartDir, requestStateFile), 'UNSAFE_PATH')
  if (requestEventFile) check(isPathInside(smartDir, requestEventFile), 'UNSAFE_PATH')
  assertNoSymlinkAncestors(smartDir)
  return {
    isFallback: true,
    codexHome: smartDir,
    orchestratorDir: dirname(smartDir),
    smartDir,
    stateDir,
    eventsDir,
    locksDir,
    projectStateDir,
    projectEventsDir,
    requestStateFile,
    requestEventFile
  }
}

function hasRequestFiles(paths) {
  try {
    return Boolean(
      (paths.requestStateFile && lstatPath(paths.requestStateFile))
      || (paths.requestEventFile && lstatPath(paths.requestEventFile))
    )
  } catch (error) {
    if (error?.code === 'STORAGE_UNAVAILABLE' || error?.code === 'STORAGE_READ_ONLY') return false
    throw error
  }
}

function ensureFallbackLayout(paths, { create = false, projectKey, requestGroupId }) {
  assertNoSymlinkAncestors(paths.smartDir)
  if (create) {
    const runsDir = dirname(paths.smartDir)
    try {
      fs.mkdirSync(runsDir, { recursive: true, mode: 0o700 })
    } catch (error) {
      throw mapFsError(error)
    }
    assertNoSymlinkAncestors(runsDir)
    const gitignore = join(runsDir, '.gitignore')
    try {
      fs.writeFileSync(gitignore, '*\n', { flag: 'wx', mode: 0o600 })
    } catch (error) {
      if (error.code !== 'EEXIST') throw mapFsError(error)
    }
    try {
      ensureDirectory(paths.smartDir, { create: true, strict: true })
      ensureDirectory(paths.stateDir, { create: true, strict: true })
      ensureDirectory(paths.eventsDir, { create: true, strict: true })
      ensureDirectory(paths.locksDir, { create: true, strict: true })
      ensureDirectory(paths.projectStateDir, { create: true, strict: true })
      ensureDirectory(paths.projectEventsDir, { create: true, strict: true })
      ensureDirectory(lockDirectory(paths, projectKey), { create: true, strict: true })
    } catch (error) {
      throw mapFsError(error)
    }
  } else {
    if (!ensureDirectory(paths.smartDir, { strict: true })) return
    if (ensureDirectory(paths.stateDir, { strict: true })) {
      ensureDirectory(paths.projectStateDir, { strict: true })
    }
    if (ensureDirectory(paths.eventsDir, { strict: true })) {
      ensureDirectory(paths.projectEventsDir, { strict: true })
    }
    if (ensureDirectory(paths.locksDir, { strict: true })) {
      ensureDirectory(lockDirectory(paths, projectKey), { strict: true })
    }
  }
  check(isPathInside(paths.smartDir, paths.requestStateFile), 'UNSAFE_PATH')
  check(isPathInside(paths.smartDir, paths.requestEventFile), 'UNSAFE_PATH')
  check(isPathInside(paths.locksDir, lockDirectory(paths, projectKey)), 'UNSAFE_PATH')
  check(safePathId(requestGroupId), 'UNSAFE_PATH')
}

function ensureLayout(paths, options) {
  if (paths.isFallback) return ensureFallbackLayout(paths, options)
  const { create = false, projectKey, requestGroupId } = options
  assertHomeSafe(paths.codexHome)
  if (create) {
    if (!lstatPath(paths.codexHome)) {
      try {
        fs.mkdirSync(paths.codexHome, { recursive: true, mode: 0o700 })
      } catch (error) {
        throw mapFsError(error)
      }
      assertHomeSafe(paths.codexHome)
    }
    try {
      ensureDirectory(paths.codexHome, { create: true, strict: false })
      ensureDirectory(paths.orchestratorDir, { create: true, strict: false })
      ensureDirectory(paths.smartDir, { create: true, strict: true })
      ensureDirectory(paths.stateDir, { create: true, strict: true })
      ensureDirectory(paths.eventsDir, { create: true, strict: true })
      ensureDirectory(paths.locksDir, { create: true, strict: true })
      ensureDirectory(paths.projectStateDir, { create: true, strict: true })
      ensureDirectory(paths.projectEventsDir, { create: true, strict: true })
      ensureDirectory(lockDirectory(paths, projectKey), { create: true, strict: true })
    } catch (error) {
      throw mapFsError(error)
    }
  } else {
    if (!ensureDirectory(paths.codexHome, { strict: false })) return
    if (!ensureDirectory(paths.orchestratorDir, { strict: false })) return
    if (!ensureDirectory(paths.smartDir, { strict: true })) return
    if (ensureDirectory(paths.stateDir, { strict: true })) {
      ensureDirectory(paths.projectStateDir, { strict: true })
    }
    if (ensureDirectory(paths.eventsDir, { strict: true })) {
      ensureDirectory(paths.projectEventsDir, { strict: true })
    }
    if (ensureDirectory(paths.locksDir, { strict: true })) {
      ensureDirectory(lockDirectory(paths, projectKey), { strict: true })
    }
  }
  check(isPathInside(paths.smartDir, paths.requestStateFile), 'UNSAFE_PATH')
  check(isPathInside(paths.smartDir, paths.requestEventFile), 'UNSAFE_PATH')
  check(isPathInside(paths.locksDir, lockDirectory(paths, projectKey)), 'UNSAFE_PATH')
  check(safePathId(requestGroupId), 'UNSAFE_PATH')
}

function regularFileInfo(path) {
  const info = lstatPath(path)
  if (!info) return null
  check(info.isFile() && !info.isSymbolicLink(), 'UNSAFE_PATH',
    'Il registro deve essere un file regolare')
  check(info.nlink === 1, 'UNSAFE_PATH',
    'Il registro non può avere collegamenti multipli')
  if (process.platform !== 'win32') {
    check((info.mode & 0o077) === 0, 'UNSAFE_PATH',
      'File del registro con permessi troppo ampi')
  }
  return info
}

function readByteFile(path, maxBytes) {
  const info = regularFileInfo(path)
  if (!info) return { exists: false, data: Buffer.alloc(0) }
  check(info.size <= maxBytes, path.endsWith('.jsonl') ? 'LOG_TOO_LARGE' : 'STATE_TOO_LARGE')
  try {
    const data = fs.readFileSync(path)
    check(data.length <= maxBytes, path.endsWith('.jsonl') ? 'LOG_TOO_LARGE' : 'STATE_TOO_LARGE')
    return { exists: true, data }
  } catch (error) {
    if (error?.code?.startsWith?.('LOG_') || error?.code?.startsWith?.('STATE_')) throw error
    if (['EACCES', 'EPERM'].includes(error.code)) {
      throw fail('STORAGE_UNAVAILABLE', {
        message: 'Registro Smart non leggibile',
        storage: 'unavailable',
        cause: error
      })
    }
    throw mapFsError(error)
  }
}

function syncDirectory(directory) {
  if (process.platform === 'win32') return
  let fd
  try {
    fd = fs.openSync(directory, 'r')
    fs.fsyncSync(fd)
  } catch (error) {
    if (!['EINVAL', 'ENOTSUP', 'EBADF'].includes(error.code)) throw mapFsError(error)
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
  }
}

function atomicWrite(file, data) {
  regularFileInfo(file)
  const tmp = `${file}.${randomUUID()}.tmp`
  let fd
  try {
    fd = fs.openSync(tmp, fs.constants.O_WRONLY | fs.constants.O_CREAT
      | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW ?? 0), 0o600)
    try {
      fs.writeFileSync(fd, data)
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
      fd = undefined
    }
    regularFileInfo(file)
    fs.renameSync(tmp, file)
    syncDirectory(dirname(file))
  } catch (error) {
    throw mapFsError(error)
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
    try { fs.rmSync(tmp, { force: true }) } catch { /* best effort */ }
  }
}

function appendLogLine(file, line, baseSize) {
  const bytes = Buffer.from(line, 'utf8')
  check(bytes.length <= MAX_EVENT_BYTES, 'EVENT_TOO_LARGE')
  check(baseSize + bytes.length <= MAX_LOG_BYTES, 'LOG_TOO_LARGE')
  regularFileInfo(file)
  let fd
  try {
    fd = fs.openSync(file, fs.constants.O_WRONLY | fs.constants.O_CREAT
      | fs.constants.O_APPEND | (fs.constants.O_NOFOLLOW ?? 0), 0o600)
    const info = fs.fstatSync(fd)
    check(info.isFile() && info.nlink === 1, 'UNSAFE_PATH')
    if (process.platform !== 'win32') check((info.mode & 0o077) === 0, 'UNSAFE_PATH')
    fs.writeFileSync(fd, bytes)
    fs.fsyncSync(fd)
  } catch (error) {
    throw mapFsError(error)
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
  }
  syncDirectory(dirname(file))
}

function truncateLog(file, length) {
  const info = regularFileInfo(file)
  if (!info) {
    check(length === 0, 'CORRUPT_LOG')
    return
  }
  if (info.size === length) return
  let fd
  try {
    fd = fs.openSync(file, fs.constants.O_RDWR | (fs.constants.O_NOFOLLOW ?? 0))
    const current = fs.fstatSync(fd)
    check(current.isFile() && current.nlink === 1, 'UNSAFE_PATH')
    fs.ftruncateSync(fd, length)
    fs.fsyncSync(fd)
  } catch (error) {
    throw mapFsError(error)
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
  }
  syncDirectory(dirname(file))
}

function sleepSync(milliseconds) {
  Atomics.wait(WAIT_CELL, 0, 0, milliseconds)
}

function withRequestLock(paths, projectKey, requestGroupId, fn) {
  ensureLayout(paths, { create: true, projectKey, requestGroupId })
  const lockRoot = lockDirectory(paths, projectKey)
  const lockPath = join(lockRoot, `${requestGroupId}.lock`)
  const owner = `${process.pid}-${randomUUID()}`
  const staging = join(lockRoot, `.lock-${owner}`)
  let held = false
  let staged = false
  try {
    try {
      fs.mkdirSync(staging, { mode: 0o700 })
      staged = true
      fs.writeFileSync(join(staging, owner), '', { flag: 'wx', mode: 0o600 })
    } catch (error) {
      throw mapFsError(error)
    }
    const deadline = Date.now() + LOCK_WAIT_MS
    let transientRenameAttempts = 0
    while (!held) {
      const observed = lstatPath(lockPath)
      if (observed) {
        check(observed.isDirectory() && !observed.isSymbolicLink(), 'LOCKED',
          'Lock del registro non sicuro')
        let names
        try {
          names = fs.readdirSync(lockPath)
        } catch (error) {
          if (error.code === 'ENOENT') continue
          throw mapFsError(error)
        }
        if (names.length === 0) {
          try { fs.rmdirSync(lockPath) } catch (error) {
            if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw mapFsError(error)
          }
          continue
        }
        check(names.length === 1, 'LOCKED', 'Lock del registro non valido')
        const match = /^([1-9]\d*)-([a-f0-9-]{36})$/.exec(names[0])
        check(match, 'LOCKED', 'Lock del registro non valido')
        let alive = true
        try {
          process.kill(Number(match[1]), 0)
        } catch (error) {
          if (error.code === 'ESRCH') alive = false
        }
        if (!alive) {
          try { fs.unlinkSync(join(lockPath, names[0])) } catch (error) {
            if (error.code !== 'ENOENT') throw mapFsError(error)
          }
          try { fs.rmdirSync(lockPath) } catch (error) {
            if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw mapFsError(error)
          }
          continue
        }
        if (Date.now() >= deadline) throw fail('LOCKED', { message: 'Registro Smart occupato' })
        sleepSync(LOCK_POLL_MS)
        continue
      }
      try {
        fs.renameSync(staging, lockPath)
        held = true
      } catch (error) {
        if (!['EPERM', 'EACCES', 'EEXIST', 'ENOTEMPTY', 'ENOENT'].includes(error.code)) {
          throw mapFsError(error)
        }
        if (!lstatPath(lockPath) && ['EPERM', 'EACCES'].includes(error.code)) {
          if (process.platform === 'win32' && transientRenameAttempts < 3 && Date.now() < deadline) {
            transientRenameAttempts++
            sleepSync(LOCK_POLL_MS)
            continue
          }
          throw mapFsError(error)
        }
        if (Date.now() >= deadline) throw fail('LOCKED', { message: 'Registro Smart occupato' })
        sleepSync(LOCK_POLL_MS)
      }
    }
    return fn()
  } finally {
    const target = held ? lockPath : staging
    if (held || staged) {
      try { fs.unlinkSync(join(target, owner)) } catch { /* best effort */ }
      try { fs.rmdirSync(target) } catch { /* best effort */ }
    }
  }
}

function validateEventSequence(events, requestGroupId) {
  check(Array.isArray(events), 'INVALID_FIELD')
  const groups = new Map()
  const eventIds = new Set()
  for (const event of events) {
    validateSmartEvent(event)
    check(event.requestGroupId === requestGroupId, 'REQUEST_MISMATCH')
    check(!eventIds.has(event.eventId), 'DUPLICATE_ID')
    eventIds.add(event.eventId)
    let group = groups.get(event.decisionId)
    if (!group) {
      group = []
      groups.set(event.decisionId, group)
    }
    group.push(event)
  }
  for (const group of groups.values()) validateSmartEventStream(group)
  return groups
}

function validateStoredState(value, requestGroupId) {
  if (!isPlainObject(value)) throw fail('CORRUPT_STATE')
  if (Object.keys(value).length !== STATE_KEYS.length
    || !STATE_KEYS.every(key => Object.hasOwn(value, key))) {
    throw fail('CORRUPT_STATE', { message: 'Campi dello stato Smart non validi' })
  }
  if (value.schemaVersion !== SCHEMA_VERSION || value.requestGroupId !== requestGroupId
    || !Number.isSafeInteger(value.revision) || value.revision < 0) {
    throw fail('CORRUPT_STATE', { message: 'Intestazione dello stato Smart non valida' })
  }
  if (value.limits !== null) {
    try {
      validateLimits(value.limits)
    } catch (error) {
      throw fail('CORRUPT_STATE', { cause: error })
    }
  }
  if (!Array.isArray(value.reservations) || value.reservations.length > MAX_RESERVATIONS) {
    throw fail('CORRUPT_STATE', { message: 'Elenco prenotazioni non valido' })
  }
  const reservationIds = new Set()
  const runRefs = new Set()
  for (const reservation of value.reservations) {
    try {
      validateReservation(reservation)
    } catch (error) {
      throw fail('CORRUPT_STATE', { cause: error })
    }
    if (reservation.requestGroupId !== requestGroupId
      || reservationIds.has(reservation.reservationId)
      || runRefs.has(reservation.runRef)) {
      throw fail('CORRUPT_STATE', { message: 'Prenotazioni non coerenti' })
    }
    reservationIds.add(reservation.reservationId)
    runRefs.add(reservation.runRef)
  }
  if (value.limits === null && value.reservations.length > 0) {
    throw fail('CORRUPT_STATE', { message: 'Limiti mancanti per prenotazioni esistenti' })
  }
  return value
}

function parseStateFile(file, requestGroupId) {
  const { exists, data } = readByteFile(file, MAX_STATE_BYTES)
  if (!exists) return null
  let parsed
  try {
    parsed = JSON.parse(data.toString('utf8'))
  } catch (error) {
    throw fail('CORRUPT_STATE', { message: 'Stato Smart non valido', cause: error })
  }
  return validateStoredState(parsed, requestGroupId)
}

function parseEventLog(file, requestGroupId) {
  const { exists, data } = readByteFile(file, MAX_LOG_BYTES)
  if (!exists) return { events: [], partial: false, end: 0, bytes: 0 }
  const end = data.lastIndexOf(0x0a) + 1
  const partial = end !== data.length
  const events = []
  if (end > 0) {
    const lines = data.subarray(0, end - 1).toString('utf8').split('\n')
    try {
      for (const line of lines) {
        if (!line) throw fail('INVALID_FIELD')
        events.push(JSON.parse(line))
      }
      validateEventSequence(events, requestGroupId)
    } catch (error) {
      throw fail('CORRUPT_LOG', { message: 'Registro eventi Smart non valido', cause: error })
    }
  }
  return { events, partial, end, bytes: data.length }
}

function loadRaw(paths, requestGroupId) {
  // Read the state snapshot before the append-only log. Because writers append
  // to the log before replacing the snapshot, this order cannot observe a
  // snapshot revision ahead of the complete log lines it describes.
  const state = parseStateFile(paths.requestStateFile, requestGroupId)
  const log = parseEventLog(paths.requestEventFile, requestGroupId)
  return { state, ...log }
}

function verifyReservationDecision(rootEvent, reservation) {
  if (!rootEvent) return
  const decision = rootEvent.decision
  if (decision.action === 'delegate') {
    check(routesEqual(decision.route, reservation.route)
      && decision.reportTokenLimit === reservation.reportTokenLimit, 'INVALID_RELATION',
      'Prenotazione non coerente con la decisione')
    return
  }
  if (decision.action === 'split') {
    const unit = decision.units.find(candidate =>
      candidate.kind === 'worker' && candidate.unitId === reservation.unitId)
    check(unit && routesEqual(unit.route, reservation.route)
      && unit.reportTokenLimit === reservation.reportTokenLimit, 'INVALID_RELATION',
      'Unità della prenotazione non coerente con la suddivisione')
    return
  }
  throw fail('TERMINAL_DECISION', {
    message: 'Non è possibile prenotare un worker per una decisione terminale'
  })
}

function deriveUsage(events, reservations, requestGroupId) {
  const groups = validateEventSequence(events, requestGroupId)
  const reservationById = new Map()
  const runRefs = new Set()
  for (const reservation of reservations) {
    check(reservation.requestGroupId === requestGroupId, 'INVALID_RELATION')
    check(!reservationById.has(reservation.reservationId), 'RESERVATION_CONFLICT')
    check(!runRefs.has(reservation.runRef), 'RESERVATION_CONFLICT')
    reservationById.set(reservation.reservationId, reservation)
    runRefs.add(reservation.runRef)
  }
  const roots = new Map()
  for (const [decisionId, group] of groups) roots.set(decisionId, group[0])
  for (const reservation of reservations) {
    verifyReservationDecision(roots.get(reservation.decisionId), reservation)
  }
  const byId = new Map(events.map(event => [event.eventId, event]))
  const linkedByReservation = new Map()
  const closed = new Set()
  const attempts = new Set()
  for (const event of events) {
    if (event.type === 'worker_linked') {
      const reservation = reservationById.get(event.reservationId)
      check(reservation, 'RESERVATION_MISSING',
        'Avvio senza prenotazione persistente')
      check(reservation.decisionId === event.decisionId
        && reservation.requestGroupId === event.requestGroupId
        && reservation.unitId === event.unitId
        && reservation.runRef === event.runRef
        && reservation.reportTokenLimit === event.reportTokenLimit
        && routesEqual(reservation.route, event.route), 'RESERVATION_CONFLICT',
        'Avvio non coerente con la prenotazione')
      check(!linkedByReservation.has(reservation.reservationId), 'RESERVATION_CONFLICT',
        'Cassetta di avvio già collegata')
      const attemptKey = `${event.decisionId}\0${event.unitId}\0${event.attempt}`
      check(!attempts.has(attemptKey), 'RESERVATION_CONFLICT',
        'Tentativo già collegato')
      attempts.add(attemptKey)
      linkedByReservation.set(reservation.reservationId, event)
    } else if (event.type === 'finished') {
      const reservation = reservationById.get(event.reservationId)
      const link = linkedByReservation.get(event.reservationId)
      check(reservation && link && link.runRef === event.runRef, 'RESERVATION_CONFLICT',
        'Esito senza avvio coerente')
      check(!closed.has(reservation.reservationId), 'already_handled',
        'Il run è già terminato')
      closed.add(reservation.reservationId)
    } else if (event.type === 'reconciled') {
      const target = byId.get(event.replacesEventId)
      check(target, 'INVALID_RELATION')
      let cursor = target
      const seen = new Set()
      while (cursor && cursor.type === 'reconciled') {
        check(!seen.has(cursor.eventId), 'INVALID_RELATION')
        seen.add(cursor.eventId)
        cursor = byId.get(cursor.replacesEventId)
      }
      check(cursor, 'INVALID_RELATION')
      if (cursor.type === 'worker_linked') {
        check(!(target.type === 'worker_linked' && closed.has(cursor.reservationId)),
          'RESERVATION_CONFLICT', 'Riconciliazione diretta di un avvio già concluso')
        closed.add(cursor.reservationId)
      } else if (cursor.type === 'finished') {
        closed.add(cursor.reservationId)
      }
    }
  }
  const openUnits = new Set()
  for (const reservation of reservations) {
    if (closed.has(reservation.reservationId)) continue
    const key = `${reservation.decisionId}\0${reservation.unitId}`
    check(!openUnits.has(key), 'RESERVATION_CONFLICT',
      'Più prenotazioni aperte per la stessa unità')
    openUnits.add(key)
  }
  return {
    groups,
    roots,
    reservationById,
    linkedByReservation,
    closed,
    used: {
      reservedWorkers: reservations.length,
      startedWorkers: linkedByReservation.size,
      activeWorkers: [...linkedByReservation.keys()].filter(id => !closed.has(id)).length,
      wavesStarted: new Set(reservations.map(reservation => reservation.wave)).size
    }
  }
}

function buildBudget({ requestGroupId, limits, used, storage, invalidCode = 'CORRUPT_STATE' }) {
  const budget = {
    schemaVersion: SCHEMA_VERSION,
    requestGroupId,
    limits: cloneLimits(limits),
    used: { ...used },
    storage
  }
  try {
    validateBudgetSnapshot(budget)
  } catch (error) {
    throw fail(invalidCode, {
      message: invalidCode === 'budget_unverifiable'
        ? 'Limiti di budget non verificabili'
        : 'Snapshot di budget non valido',
      reason: invalidCode === 'budget_unverifiable' ? 'budget_unverifiable' : undefined,
      storage,
      cause: error
    })
  }
  return budget
}

function normalizeLoaded(raw, requestGroupId, filesystemState) {
  const { state, events, partial, end } = raw
  if (state === null && events.some(event => event.type !== 'decided')) {
    throw fail('STATE_UNAVAILABLE', {
      message: 'Registro eventi senza stato delle prenotazioni',
      reason: 'budget_unverifiable'
    })
  }
  if (state && state.revision > events.length) {
    throw fail('STATE_DIVERGENCE', {
      message: 'Lo stato delle prenotazioni è avanti rispetto al registro',
      reason: 'budget_unverifiable'
    })
  }
  const reservations = state ? state.reservations : []
  const derived = deriveUsage(events, reservations, requestGroupId)
  const limits = state?.limits ? cloneLimits(state.limits) : cloneLimits(FALLBACK_LIMITS)
  const storage = partial ? 'read_only' : filesystemState
  const budget = buildBudget({
    requestGroupId,
    limits,
    used: derived.used,
    storage,
    invalidCode: 'CORRUPT_STATE'
  })
  return {
    events,
    reservations,
    derived,
    limits,
    budget,
    state,
    partial,
    end,
    revision: events.length,
    needsReconcile: partial || (state === null ? events.length > 0 : state.revision !== events.length)
  }
}

function fileStorageState(path) {
  const info = regularFileInfo(path)
  if (!info) return 'writable'
  if ((info.mode & 0o200) === 0) return 'read_only'
  try {
    fs.accessSync(path, fs.constants.W_OK)
  } catch (error) {
    return ['EACCES', 'EPERM', 'EROFS'].includes(error.code) ? 'read_only' : 'unavailable'
  }
  return 'writable'
}

function directoryStorageState(path) {
  let current = resolve(path)
  while (true) {
    const info = lstatPath(current)
    if (info) {
      check(info.isDirectory() && !info.isSymbolicLink(), 'UNSAFE_PATH')
      if ((info.mode & 0o200) === 0) return 'read_only'
      if (process.platform !== 'win32' && (info.mode & 0o100) === 0) return 'read_only'
      try {
        fs.accessSync(current, fs.constants.W_OK | fs.constants.X_OK)
      } catch (error) {
        return ['EACCES', 'EPERM', 'EROFS'].includes(error.code) ? 'read_only' : 'unavailable'
      }
      return 'writable'
    }
    const parent = dirname(current)
    if (parent === current) return 'unavailable'
    current = parent
  }
}

function probeDirectoryWritable(path) {
  let current = resolve(path)
  while (true) {
    let info
    try {
      info = lstatPath(current)
    } catch (error) {
      if (error?.code === 'STORAGE_UNAVAILABLE' || error?.code === 'STORAGE_READ_ONLY') {
        return 'read_only'
      }
      throw error
    }
    if (info) {
      if (!info.isDirectory() || info.isSymbolicLink()) return 'unavailable'
      if ((info.mode & 0o200) === 0) return 'read_only'
      if (process.platform !== 'win32' && (info.mode & 0o100) === 0) return 'read_only'
      try {
        fs.accessSync(current, fs.constants.W_OK | fs.constants.X_OK)
      } catch (error) {
        return ['EACCES', 'EPERM', 'EROFS'].includes(error.code) ? 'read_only' : 'unavailable'
      }
      const probe = join(current, `.cxo-write-probe-${process.pid}-${randomUUID()}.tmp`)
      let fd
      try {
        fd = fs.openSync(probe, fs.constants.O_WRONLY | fs.constants.O_CREAT
          | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW ?? 0), 0o600)
        return 'writable'
      } catch (error) {
        if (['EACCES', 'EPERM', 'EROFS'].includes(error?.code)) return 'read_only'
        if (['ENOSPC', 'EDQUOT', 'EIO'].includes(error?.code)) return 'unavailable'
        return 'unavailable'
      } finally {
        if (fd !== undefined) {
          try { fs.closeSync(fd) } catch { /* best effort */ }
        }
        try { fs.rmSync(probe, { force: true }) } catch { /* best effort */ }
      }
    }
    const parent = dirname(current)
    if (parent === current) return 'unavailable'
    current = parent
  }
}

function filesystemStorageState(paths, projectKey, { probe = false } = {}) {
  const dirState = probe ? probeDirectoryWritable : directoryStorageState
  const results = [
    fileStorageState(paths.requestStateFile),
    fileStorageState(paths.requestEventFile),
    dirState(paths.projectStateDir),
    dirState(paths.projectEventsDir),
    dirState(lockDirectory(paths, projectKey))
  ]
  if (results.includes('unavailable')) return 'unavailable'
  if (results.includes('read_only')) return 'read_only'
  return 'writable'
}

function inspectPathsWritable(paths) {
  const checks = [probeDirectoryWritable(paths.smartDir)]
  for (const sub of [
    paths.stateDir,
    paths.eventsDir,
    paths.locksDir,
    paths.projectStateDir,
    paths.projectEventsDir
  ]) {
    if (sub && lstatPath(sub)) checks.push(probeDirectoryWritable(sub))
  }
  if (checks.includes('unavailable')) return 'unavailable'
  if (checks.includes('read_only')) return 'read_only'
  return 'writable'
}

export function inspectSmartStorage({ codexHome, projectKey, fallbackRoot } = {}) {
  let primary = 'unavailable'
  try {
    const primaryPaths = resolveSmartPaths(codexHome, { projectKey })
    assertHomeSafe(primaryPaths.codexHome)
    primary = inspectPathsWritable(primaryPaths)
  } catch (error) {
    primary = error?.code === 'STORAGE_READ_ONLY' || error?.storage === 'read_only'
      ? 'read_only' : 'unavailable'
  }
  let fallback = null
  if (fallbackRoot !== undefined && fallbackRoot !== null) {
    try {
      const fallbackPaths = resolveFallbackPaths(fallbackRoot, projectKey)
      fallback = inspectPathsWritable(fallbackPaths)
    } catch (error) {
      fallback = error?.code === 'STORAGE_READ_ONLY' || error?.storage === 'read_only'
        ? 'read_only' : 'unavailable'
    }
  }
  return {
    mode: primary === 'writable' ? 'codex_home'
      : fallback === 'writable' ? 'workspace_fallback'
        : 'unavailable',
    primary,
    fallback,
    writable: primary === 'writable' || fallback === 'writable'
  }
}

function isStorageFailure(error) {
  return error?.code === 'STORAGE_READ_ONLY'
    || error?.code === 'STORAGE_UNAVAILABLE'
    || (error?.code === 'budget_unverifiable'
      && (error?.storage === 'read_only' || error?.storage === 'unavailable'))
}

function canonicalState(normalized, requestGroupId, { limits, reservations, revision } = {}) {
  return {
    schemaVersion: SCHEMA_VERSION,
    requestGroupId,
    limits: limits !== undefined
      ? (limits === null ? null : cloneLimits(limits))
      : (normalized.state?.limits ? cloneLimits(normalized.state.limits) : null),
    reservations: (reservations ?? normalized.reservations).map(jsonClone),
    revision: revision ?? normalized.revision
  }
}

function persistState(paths, state) {
  const data = `${JSON.stringify(state)}\n`
  check(Buffer.byteLength(data, 'utf8') <= MAX_STATE_BYTES, 'STATE_TOO_LARGE')
  atomicWrite(paths.requestStateFile, data)
}

function parseStateOptions(options) {
  expectFields(options, ['projectKey', 'requestGroupId'], ['codexHome', 'fallbackRoot'])
  return {
    codexHome: options.codexHome,
    projectKey: options.projectKey,
    requestGroupId: options.requestGroupId,
    fallbackRoot: options.fallbackRoot
  }
}

function readFromPaths(paths, projectKey, requestGroupId) {
  ensureLayout(paths, { create: false, projectKey, requestGroupId })
  const filesystemState = filesystemStorageState(paths, projectKey)
  const raw = loadRaw(paths, requestGroupId)
  const normalized = normalizeLoaded(raw, requestGroupId, filesystemState)
  return {
    events: normalized.events,
    budget: normalized.budget,
    revision: normalized.revision
  }
}

export function readSmartState(options) {
  const { codexHome, projectKey, requestGroupId, fallbackRoot } = parseStateOptions(options)
  const hasFallback = fallbackRoot !== undefined && fallbackRoot !== null
  const primaryPaths = resolveStorePaths(codexHome, projectKey, requestGroupId)
  if (!hasFallback) {
    return readFromPaths(primaryPaths, projectKey, requestGroupId)
  }
  const fallbackPaths = resolveFallbackPaths(fallbackRoot, projectKey, requestGroupId)
  const primaryHasFiles = hasRequestFiles(primaryPaths)
  const fallbackHasFiles = hasRequestFiles(fallbackPaths)
  if (!primaryHasFiles && fallbackHasFiles) {
    return {
      ...readFromPaths(fallbackPaths, projectKey, requestGroupId),
      storageMode: 'workspace_fallback'
    }
  }
  const primaryResult = readFromPaths(primaryPaths, projectKey, requestGroupId)
  if (!primaryHasFiles && primaryResult.budget.storage !== 'writable') {
    const fallbackResult = readFromPaths(fallbackPaths, projectKey, requestGroupId)
    if (fallbackResult.budget.storage === 'writable') {
      return { ...fallbackResult, storageMode: 'workspace_fallback' }
    }
  }
  return { ...primaryResult, storageMode: 'codex_home' }
}

function reserveWorkerOnPaths(paths, projectKey, requestGroupId, reservationInput, limitsInput) {
  ensureLayout(paths, { create: false, projectKey, requestGroupId })
  const initialStorage = filesystemStorageState(paths, projectKey)
  if (initialStorage !== 'writable') {
    throw fail('budget_unverifiable', {
      message: 'Limite di budget non verificabile',
      reason: 'budget_unverifiable',
      storage: initialStorage
    })
  }
  try {
    return withRequestLock(paths, projectKey, requestGroupId, () => {
      ensureLayout(paths, { create: true, projectKey, requestGroupId })
      const filesystemState = filesystemStorageState(paths, projectKey)
      if (filesystemState !== 'writable') {
        throw fail('budget_unverifiable', {
          message: 'Limite di budget non verificabile',
          reason: 'budget_unverifiable',
          storage: filesystemState
        })
      }
      const raw = loadRaw(paths, requestGroupId)
      const normalized = normalizeLoaded(raw, requestGroupId, filesystemState)
      const reservation = jsonClone(reservationInput)
      const existing = normalized.reservations.find(candidate =>
        candidate.reservationId === reservation.reservationId)
      if (existing) {
        if (!isDeepStrictEqual(existing, reservation)) {
          throw fail('RESERVATION_CONFLICT', {
            message: 'Prenotazione già esistente con dati differenti'
          })
        }
        if (raw.partial) truncateLog(paths.requestEventFile, raw.end)
        if (normalized.state === null || normalized.state.revision !== normalized.events.length) {
          persistState(paths, canonicalState(normalized, requestGroupId))
        }
        const budget = buildBudget({
          requestGroupId,
          limits: normalized.limits,
          used: normalized.derived.used,
          storage: 'writable'
        })
        return {
          replayed: true,
          reservation: jsonClone(existing),
          budget
        }
      }
      check(!normalized.reservations.some(candidate =>
        candidate.runRef === reservation.runRef), 'RESERVATION_CONFLICT',
      'runRef già associato a una prenotazione')
      const sameUnitOpen = normalized.reservations.some(candidate =>
        candidate.decisionId === reservation.decisionId
        && candidate.unitId === reservation.unitId
        && !normalized.derived.closed.has(candidate.reservationId))
      if (sameUnitOpen) {
        throw fail('already_handled', {
          message: 'Unità già prenotata o attiva',
          reason: 'already_handled'
        })
      }
      verifyReservationDecision(normalized.derived.roots.get(reservation.decisionId), reservation)
      const effectiveLimits = normalized.state?.limits
        ? intersectLimits(normalized.state.limits, limitsInput)
        : cloneLimits(limitsInput)
      const preBudget = buildBudget({
        requestGroupId,
        limits: effectiveLimits,
        used: normalized.derived.used,
        storage: 'writable',
        invalidCode: 'budget_unverifiable'
      })
      if (reservation.wave > effectiveLimits.maxDispatchWaves) {
        throw budgetError('dispatch_wave_exhausted', preBudget)
      }
      const waveExists = normalized.reservations.some(candidate =>
        candidate.wave === reservation.wave)
      const admission = canReserveWorker(preBudget, { newWave: !waveExists })
      if (!admission.allowed) throw budgetError(admission.reason, preBudget)
      check(normalized.reservations.length < MAX_RESERVATIONS, 'RESERVATION_CONFLICT',
        'Limite massimo di prenotazioni raggiunto')
      const nextReservations = [...normalized.reservations.map(jsonClone), reservation]
      const nextDerived = deriveUsage(normalized.events, nextReservations, requestGroupId)
      const nextBudget = buildBudget({
        requestGroupId,
        limits: effectiveLimits,
        used: nextDerived.used,
        storage: 'writable',
        invalidCode: 'budget_unverifiable'
      })
      if (raw.partial) truncateLog(paths.requestEventFile, raw.end)
      persistState(paths, canonicalState(normalized, requestGroupId, {
        limits: effectiveLimits,
        reservations: nextReservations,
        revision: normalized.events.length
      }))
      return {
        replayed: false,
        reservation: jsonClone(reservation),
        budget: nextBudget
      }
    })
  } catch (error) {
    throw mapReserveError(error)
  }
}

export function reserveWorker(options) {
  expectFields(options, ['projectKey', 'reservation', 'limits'], ['codexHome', 'fallbackRoot'])
  const reservationInput = options.reservation
  validateReservation(reservationInput)
  validateLimits(options.limits)
  const projectKey = options.projectKey
  const requestGroupId = reservationInput.requestGroupId
  const hasFallback = options.fallbackRoot !== undefined && options.fallbackRoot !== null
  const primaryPaths = resolveStorePaths(options.codexHome, projectKey, requestGroupId)
  if (!hasFallback) {
    return reserveWorkerOnPaths(primaryPaths, projectKey, requestGroupId, reservationInput, options.limits)
  }
  const fallbackPaths = resolveFallbackPaths(options.fallbackRoot, projectKey, requestGroupId)
  const primaryHasFiles = hasRequestFiles(primaryPaths)
  const fallbackHasFiles = hasRequestFiles(fallbackPaths)
  if (!primaryHasFiles && fallbackHasFiles) {
    return {
      ...reserveWorkerOnPaths(fallbackPaths, projectKey, requestGroupId, reservationInput, options.limits),
      storageMode: 'workspace_fallback'
    }
  }
  const primaryProbe = primaryHasFiles
    ? filesystemStorageState(primaryPaths, projectKey, { probe: true })
    : (() => {
        try {
          return inspectPathsWritable(primaryPaths)
        } catch {
          return 'unavailable'
        }
      })()
  if (primaryProbe !== 'writable' && !primaryHasFiles) {
    return {
      ...reserveWorkerOnPaths(fallbackPaths, projectKey, requestGroupId, reservationInput, options.limits),
      storageMode: 'workspace_fallback'
    }
  }
  try {
    return {
      ...reserveWorkerOnPaths(primaryPaths, projectKey, requestGroupId, reservationInput, options.limits),
      storageMode: 'codex_home'
    }
  } catch (error) {
    if (isStorageFailure(error) && !primaryHasFiles) {
      return {
        ...reserveWorkerOnPaths(fallbackPaths, projectKey, requestGroupId, reservationInput, options.limits),
        storageMode: 'workspace_fallback'
      }
    }
    throw error
  }
}

function appendSmartEventOnPaths(paths, projectKey, requestGroupId, eventInput) {
  ensureLayout(paths, { create: false, projectKey, requestGroupId })
  const initialStorage = filesystemStorageState(paths, projectKey)
  if (initialStorage !== 'writable') throw storageError(initialStorage)
  try {
    return withRequestLock(paths, projectKey, requestGroupId, () => {
      ensureLayout(paths, { create: true, projectKey, requestGroupId })
      const filesystemState = filesystemStorageState(paths, projectKey)
      if (filesystemState !== 'writable') throw storageError(filesystemState)
      const raw = loadRaw(paths, requestGroupId)
      const normalized = normalizeLoaded(raw, requestGroupId, filesystemState)
      const incoming = jsonClone(eventInput)
      const existing = normalized.events.find(event => event.eventId === incoming.eventId)
      if (existing) {
        if (!isDeepStrictEqual(existing, incoming)) {
          throw fail('EVENT_CONFLICT', {
            message: 'Evento già registrato con contenuto differente'
          })
        }
        if (raw.partial) truncateLog(paths.requestEventFile, raw.end)
        if (normalized.state === null || normalized.state.revision !== normalized.events.length) {
          persistState(paths, canonicalState(normalized, requestGroupId))
        }
        const budget = buildBudget({
          requestGroupId,
          limits: normalized.limits,
          used: normalized.derived.used,
          storage: 'writable',
          invalidCode: 'CORRUPT_STATE'
        })
        return {
          replayed: true,
          events: normalized.events,
          revision: normalized.revision,
          budget
        }
      }
      const group = normalized.derived.groups.get(incoming.decisionId) ?? []
      if (group.length > 0) {
        validateSmartEvent(incoming, group.at(-1))
      } else {
        check(incoming.type === 'decided' && incoming.revision === 1, 'INVALID_EVENT_ORDER')
      }
      const candidateEvents = [...normalized.events.map(jsonClone), incoming]
      const nextDerived = deriveUsage(candidateEvents, normalized.reservations, requestGroupId)
      if (incoming.type === 'worker_linked') {
        const effectiveParallel = Math.min(
          normalized.limits.parallel,
          normalized.limits.hostParallel
        )
        if (normalized.derived.used.activeWorkers >= effectiveParallel) {
          const preBudget = buildBudget({
            requestGroupId,
            limits: normalized.limits,
            used: normalized.derived.used,
            storage: 'writable',
            invalidCode: 'CORRUPT_STATE'
          })
          throw budgetError('concurrency_exhausted', preBudget)
        }
      }
      const nextBudget = buildBudget({
        requestGroupId,
        limits: normalized.limits,
        used: nextDerived.used,
        storage: 'writable',
        invalidCode: 'CORRUPT_STATE'
      })
      const line = `${JSON.stringify(incoming)}\n`
      check(Buffer.byteLength(line, 'utf8') <= MAX_EVENT_BYTES, 'EVENT_TOO_LARGE')
      if (raw.partial) truncateLog(paths.requestEventFile, raw.end)
      appendLogLine(paths.requestEventFile, line, raw.partial ? raw.end : raw.bytes)
      persistState(paths, canonicalState(normalized, requestGroupId, {
        revision: candidateEvents.length
      }))
      return {
        replayed: false,
        events: candidateEvents,
        revision: candidateEvents.length,
        budget: nextBudget
      }
    })
  } catch (error) {
    throw mapFsError(error)
  }
}

export function appendSmartEvent(options) {
  expectFields(options, ['projectKey', 'requestGroupId', 'event'], ['codexHome', 'fallbackRoot'])
  const { codexHome, projectKey, requestGroupId, fallbackRoot } = options
  validateSmartEvent(options.event)
  check(options.event.requestGroupId === requestGroupId, 'REQUEST_MISMATCH')
  const hasFallback = fallbackRoot !== undefined && fallbackRoot !== null
  const primaryPaths = resolveStorePaths(codexHome, projectKey, requestGroupId)
  if (!hasFallback) {
    return appendSmartEventOnPaths(primaryPaths, projectKey, requestGroupId, options.event)
  }
  const fallbackPaths = resolveFallbackPaths(fallbackRoot, projectKey, requestGroupId)
  const primaryHasFiles = hasRequestFiles(primaryPaths)
  const fallbackHasFiles = hasRequestFiles(fallbackPaths)
  if (!primaryHasFiles && fallbackHasFiles) {
    return {
      ...appendSmartEventOnPaths(fallbackPaths, projectKey, requestGroupId, options.event),
      storageMode: 'workspace_fallback'
    }
  }
  const primaryProbe = primaryHasFiles
    ? filesystemStorageState(primaryPaths, projectKey, { probe: true })
    : (() => {
        try {
          return inspectPathsWritable(primaryPaths)
        } catch {
          return 'unavailable'
        }
      })()
  if (primaryProbe !== 'writable' && !primaryHasFiles) {
    return {
      ...appendSmartEventOnPaths(fallbackPaths, projectKey, requestGroupId, options.event),
      storageMode: 'workspace_fallback'
    }
  }
  try {
    return {
      ...appendSmartEventOnPaths(primaryPaths, projectKey, requestGroupId, options.event),
      storageMode: 'codex_home'
    }
  } catch (error) {
    if (isStorageFailure(error) && !primaryHasFiles) {
      return {
        ...appendSmartEventOnPaths(fallbackPaths, projectKey, requestGroupId, options.event),
        storageMode: 'workspace_fallback'
      }
    }
    throw error
  }
}

function reconcileSmartStateOnPaths(paths, projectKey, requestGroupId) {
  ensureLayout(paths, { create: false, projectKey, requestGroupId })
  const initialStorage = filesystemStorageState(paths, projectKey)
  if (initialStorage !== 'writable') throw storageError(initialStorage)
  try {
    return withRequestLock(paths, projectKey, requestGroupId, () => {
      ensureLayout(paths, { create: true, projectKey, requestGroupId })
      const filesystemState = filesystemStorageState(paths, projectKey)
      if (filesystemState !== 'writable') throw storageError(filesystemState)
      const raw = loadRaw(paths, requestGroupId)
      const normalized = normalizeLoaded(raw, requestGroupId, filesystemState)
      if (raw.partial) truncateLog(paths.requestEventFile, raw.end)
      if (normalized.state === null || normalized.state.revision !== normalized.events.length) {
        persistState(paths, canonicalState(normalized, requestGroupId))
      }
      const budget = buildBudget({
        requestGroupId,
        limits: normalized.limits,
        used: normalized.derived.used,
        storage: 'writable',
        invalidCode: 'CORRUPT_STATE'
      })
      return {
        events: normalized.events,
        budget,
        revision: normalized.revision
      }
    })
  } catch (error) {
    throw mapFsError(error)
  }
}

export function reconcileSmartState(options) {
  const { codexHome, projectKey, requestGroupId, fallbackRoot } = parseStateOptions(options)
  const hasFallback = fallbackRoot !== undefined && fallbackRoot !== null
  const primaryPaths = resolveStorePaths(codexHome, projectKey, requestGroupId)
  if (!hasFallback) {
    return reconcileSmartStateOnPaths(primaryPaths, projectKey, requestGroupId)
  }
  const fallbackPaths = resolveFallbackPaths(fallbackRoot, projectKey, requestGroupId)
  const primaryHasFiles = hasRequestFiles(primaryPaths)
  const fallbackHasFiles = hasRequestFiles(fallbackPaths)
  if (!primaryHasFiles && fallbackHasFiles) {
    return {
      ...reconcileSmartStateOnPaths(fallbackPaths, projectKey, requestGroupId),
      storageMode: 'workspace_fallback'
    }
  }
  const primaryProbe = primaryHasFiles
    ? filesystemStorageState(primaryPaths, projectKey, { probe: true })
    : (() => {
        try {
          return inspectPathsWritable(primaryPaths)
        } catch {
          return 'unavailable'
        }
      })()
  if (primaryProbe !== 'writable' && !primaryHasFiles) {
    return {
      ...reconcileSmartStateOnPaths(fallbackPaths, projectKey, requestGroupId),
      storageMode: 'workspace_fallback'
    }
  }
  try {
    return {
      ...reconcileSmartStateOnPaths(primaryPaths, projectKey, requestGroupId),
      storageMode: 'codex_home'
    }
  } catch (error) {
    if (isStorageFailure(error) && !primaryHasFiles) {
      return {
        ...reconcileSmartStateOnPaths(fallbackPaths, projectKey, requestGroupId),
        storageMode: 'workspace_fallback'
      }
    }
    throw error
  }
}
