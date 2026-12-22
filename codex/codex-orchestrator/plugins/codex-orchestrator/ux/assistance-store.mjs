// Operational persistence for UX assistance events.
//
// The log uses a closed, versioned schema and is stored under CODEX_HOME,
// outside the project. Writes are atomic and guarded by an exclusive lock.

import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

import {
  ASSISTANCE_SCHEMA_VERSION,
  assistanceRunState,
  migrateLegacyAssistance,
  normalizeAssistanceEvent,
  reduceAssistanceEvent,
} from './assistance.mjs'

export const ASSISTANCE_STORE_DIRECTORY = 'ux-assistance'

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  throw error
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

function normalizePath(value, label) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    fail('ASSISTANCE_INVALID_FIELD', `${label} non valido`)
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
    fail('ASSISTANCE_HOME_INSIDE_PROJECT',
      'Tenere l’archivio assistenza in CODEX_HOME, fuori dal progetto')
  }
}

function assertNoLinkChain(home, target) {
  const stop = resolve(home)
  let current = resolve(target)
  if (!isInside(stop, current)) fail('ASSISTANCE_UNSAFE_PATH', 'Percorso assistenza non sicuro')
  while (true) {
    const stat = fs.lstatSync(current, { throwIfNoEntry: false })
    if (stat?.isSymbolicLink()) {
      fail('ASSISTANCE_UNSAFE_PATH', 'Percorso assistenza collegato non consentito')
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
  if (!isInside(stop, target)) fail('ASSISTANCE_UNSAFE_PATH', 'Percorso assistenza non sicuro')
  const rel = relative(stop, target)
  const parts = rel ? rel.split(/[\\/]+/).filter(Boolean) : []
  let current = stop
  for (const part of parts) {
    current = join(current, part)
    const stat = fs.lstatSync(current, { throwIfNoEntry: false })
    if (stat?.isSymbolicLink()) {
      fail('ASSISTANCE_UNSAFE_PATH', 'Percorso assistenza collegato non consentito')
    }
    if (!stat) fs.mkdirSync(current, { mode: 0o700 })
    else if (!stat.isDirectory()) {
      fail('ASSISTANCE_UNSAFE_PATH', 'La directory assistenza non è una cartella')
    }
  }
}

function rejectFileLink(path) {
  const stat = fs.lstatSync(path, { throwIfNoEntry: false })
  if (stat?.isSymbolicLink()) {
    fail('ASSISTANCE_UNSAFE_PATH', 'File assistenza collegato non consentito')
  }
  if (stat && !stat.isFile()) fail('ASSISTANCE_UNSAFE_PATH', 'Il percorso assistenza non è un file')
}

export function assistanceStorePaths({ codexHome, projectRoot = null } = {}) {
  const home = normalizePath(codexHome, 'codexHome')
  assertHomeOutsideProject(home, projectRoot)
  const base = join(home, 'orchestrator', ASSISTANCE_STORE_DIRECTORY,
    `v${ASSISTANCE_SCHEMA_VERSION}`)
  assertNoLinkChain(home, base)
  return {
    home,
    base,
    events: join(base, 'events.jsonl'),
    lock: join(base, '.lock'),
  }
}

function readEvents(path) {
  rejectFileLink(path)
  if (!fs.existsSync(path)) return []
  let text
  try {
    text = fs.readFileSync(path, 'utf8').replace(/^\uFEFF/, '')
  } catch {
    fail('ASSISTANCE_STORE_CORRUPT', 'Archivio assistenza non leggibile')
  }
  if (text.trim().length === 0) return []
  return text.split(/\r?\n/).filter(line => line.trim().length > 0)
    .map((line, index) => {
      let parsed
      try {
        parsed = JSON.parse(line)
      } catch {
        fail('ASSISTANCE_STORE_CORRUPT', `Evento assistenza non valido alla riga ${index + 1}`)
      }
      return normalizeAssistanceEvent(parsed)
    })
}

export function loadAssistanceEvents({
  codexHome,
  projectRoot = null,
  projectKey = null,
  runId = null,
} = {}) {
  const paths = assistanceStorePaths({ codexHome, projectRoot })
  const events = readEvents(paths.events)
  return events.filter(event =>
    (projectKey === null || event.projectKey === projectKey)
    && (runId === null || event.runId === runId))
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
    if (error?.code === 'EEXIST') {
      fail('ASSISTANCE_BUSY', 'Archivio assistenza occupato da un altro writer')
    }
    throw error
  }
  try {
    return operation()
  } finally {
    try { fs.closeSync(fd) } catch {}
    try { fs.rmSync(paths.lock, { force: true }) } catch {}
  }
}

function persist(path, events, home) {
  const content = events.length
    ? events.map(event => JSON.stringify(event)).join('\n') + '\n'
    : ''
  atomicWrite(path, content, home)
  const verified = readEvents(path)
  if (verified.length !== events.length
      || canonicalJson(verified.at(-1) ?? null) !== canonicalJson(events.at(-1) ?? null)) {
    fail('ASSISTANCE_STORE_CORRUPT', 'Verifica lettura archivio assistenza fallita')
  }
}

export function appendAssistanceEvents({
  codexHome,
  projectRoot = null,
  events: incoming,
  expectedRunEventCount,
  recover = false,
} = {}) {
  if (!Array.isArray(incoming)) {
    fail('ASSISTANCE_INVALID_FIELD', 'Elenco eventi da salvare non valido')
  }
  const normalized = incoming.map(normalizeAssistanceEvent)
  const paths = assistanceStorePaths({ codexHome, projectRoot })
  return withLock(paths, () => {
    const existing = readEvents(paths.events)
    const byId = new Map(existing.map(event => [`${event.projectKey}|${event.eventId}`, event]))
    const next = [...existing]
    const accepted = []
    let replayed = 0
    for (const event of normalized) {
      const idKey = `${event.projectKey}|${event.eventId}`
      const prior = byId.get(idKey)
      if (prior) {
        if (canonicalJson(prior) !== canonicalJson(event)) {
          fail('ASSISTANCE_ID_CONFLICT', 'ID evento assistenza già usato con contenuto diverso')
        }
        accepted.push({
          replayed: true,
          event: prior,
          state: assistanceRunState(next, event.projectKey, event.runId, { recover }),
        })
        replayed += 1
        continue
      }
      const runEvents = next.filter(item =>
        item.projectKey === event.projectKey && item.runId === event.runId)
      if (expectedRunEventCount !== undefined && expectedRunEventCount !== null
          && runEvents.length !== expectedRunEventCount) {
        fail('ASSISTANCE_STALE_REVISION', 'Revisione assistenza cambiata: ricaricare lo stato')
      }
      let state = assistanceRunState(next, event.projectKey, event.runId, { recover })
      state = reduceAssistanceEvent(state, event)
      next.push(event)
      byId.set(idKey, event)
      accepted.push({ replayed: false, event, state })
    }
    if (accepted.some(item => !item.replayed)) persist(paths.events, next, paths.home)
    return {
      schemaVersion: ASSISTANCE_SCHEMA_VERSION,
      replayed: replayed === normalized.length && normalized.length > 0,
      accepted,
    }
  })
}

export function appendAssistanceEvent({
  codexHome,
  projectRoot = null,
  event,
  expectedRunEventCount,
  recover = false,
} = {}) {
  const result = appendAssistanceEvents({
    codexHome,
    projectRoot,
    events: [event],
    expectedRunEventCount,
    recover,
  })
  return {
    schemaVersion: result.schemaVersion,
    replayed: result.replayed,
    event: result.accepted[0].event,
    state: result.accepted[0].state,
  }
}

export function deleteAssistanceRun({
  codexHome,
  projectRoot = null,
  projectKey,
  runId,
} = {}) {
  if (typeof projectKey !== 'string' || typeof runId !== 'string') {
    fail('ASSISTANCE_INVALID_FIELD', 'projectKey e runId obbligatori')
  }
  const paths = assistanceStorePaths({ codexHome, projectRoot })
  return withLock(paths, () => {
    const existing = readEvents(paths.events)
    const remaining = existing.filter(event =>
      !(event.projectKey === projectKey && event.runId === runId))
    if (remaining.length !== existing.length) persist(paths.events, remaining, paths.home)
    return { deleted: existing.length - remaining.length, remaining: remaining.length }
  })
}

export function purgeAssistanceBefore({
  codexHome,
  projectRoot = null,
  before,
} = {}) {
  if (typeof before !== 'string' || !Number.isFinite(Date.parse(before))) {
    fail('ASSISTANCE_INVALID_FIELD', 'Soglia temporale non valida')
  }
  const cutoff = Date.parse(before)
  const paths = assistanceStorePaths({ codexHome, projectRoot })
  return withLock(paths, () => {
    const existing = readEvents(paths.events)
    const remaining = existing.filter(event => Date.parse(event.at) >= cutoff)
    if (remaining.length !== existing.length) persist(paths.events, remaining, paths.home)
    return { deleted: existing.length - remaining.length, remaining: remaining.length }
  })
}

export function migrateLegacyAssistanceStore({
  codexHome,
  projectRoot = null,
  projectKey = null,
  records,
} = {}) {
  const migrated = migrateLegacyAssistance(records, { projectKey })
  let accepted = { replayed: false, accepted: [] }
  if (migrated.events.length > 0) {
    accepted = appendAssistanceEvents({
      codexHome,
      projectRoot,
      events: migrated.events,
    })
  }
  return {
    schemaVersion: ASSISTANCE_SCHEMA_VERSION,
    migrated: migrated.events.length,
    replayed: accepted.replayed,
    aggregates: migrated.aggregates,
    incomplete: migrated.incomplete,
  }
}
