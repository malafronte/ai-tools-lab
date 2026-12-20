import fs from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { isId, nextState, TERMINAL_STATES, validateCommand, validateEvent } from './contracts.mjs'

const stat = p => fs.lstatSync(p, { throwIfNoEntry: false })
const safeId = id => isId(id) && !/^(?:con|nul|prn|aux|com[0-9]|lpt[0-9])$/i.test(id)
function check(condition, code = 'UNSAFE_PATH') {
  if (!condition) throw Object.assign(new Error(code), { code })
}
function directory({ home, projectKey, campaignId, projectRoot = process.cwd() }, create = false) {
  check(typeof home === 'string' && isAbsolute(home) && safeId(projectKey))
  check(campaignId === undefined || safeId(campaignId))
  const root = resolve(home)
  const rel = relative(projectRoot, root)
  check(isAbsolute(rel) || /^\.\.(?:[\\/]|$)/.test(rel))
  check(root !== dirname(root))
  const ancestors = []
  for (let p = root; dirname(p) !== p; p = dirname(p)) ancestors.unshift(p)
  for (const p of ancestors) {
    check(!stat(p)?.isSymbolicLink())
    check(!stat(join(p, '.git')) && !stat(join(p, '.orchestrator', 'config.json')))
  }
  if (create) fs.mkdirSync(root, { recursive: true, mode: 0o700 })
  let dir = root
  for (const component of ['orchestrator', 'review-loops', projectKey, campaignId].filter(Boolean)) {
    dir = join(dir, component)
    if (create) {
      try { fs.mkdirSync(dir, { mode: 0o700 }) } catch (e) { if (e.code !== 'EEXIST') throw e }
    }
    const info = stat(dir)
    if (info) {
      check(info.isDirectory())
      if (process.platform === 'win32') check(fs.readdirSync(dirname(dir)).includes(component))
      if (component !== 'orchestrator' && process.platform !== 'win32') check(!(info.mode & 0o077))
    }
  }
  return dir
}
function regular(path) {
  const info = stat(path)
  if (info) check(info.isFile() && info.nlink === 1 && (process.platform === 'win32' || !(info.mode & 0o077)))
  return info
}
function syncDirectory(dir) {
  if (process.platform === 'win32') return
  const fd = fs.openSync(dir, 'r')
  try { fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
}
function atomic(file, data) {
  regular(file)
  const tmp = file + '.' + randomUUID() + '.tmp'
  const fd = fs.openSync(tmp, 'wx', 0o600)
  try {
    try {
      fs.writeFileSync(fd, data)
      fs.fsyncSync(fd)
    } finally { fs.closeSync(fd) }
    fs.renameSync(tmp, file)
    syncDirectory(dirname(file))
  } finally { fs.rmSync(tmp, { force: true }) }
}

// Publish a nonempty directory atomically. Cleanup removes only the observed
// owner's unique marker. rmdir cannot remove a successor's nonempty lock.
function locked(options, fn) {
  check(safeId(options.campaignId))
  const dir = directory(options, true)
  const lock = join(dir, 'writer.lock')
  const owner = process.pid + '-' + randomUUID()
  const tmp = join(dir, '.' + owner)
  fs.mkdirSync(tmp, { mode: 0o700 })
  fs.writeFileSync(join(tmp, owner), '', { flag: 'wx', mode: 0o600 })
  let held = false
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const observed = stat(lock)
      if (observed) {
        check(observed.isDirectory(), 'LOCKED')
        let names
        try { names = fs.readdirSync(lock) }
        catch (e) { if (e.code === 'ENOENT') continue; throw e }
        check(names.length <= 1, 'LOCKED')
        if (names.length) {
          const match = /^([1-9]\d*)-[a-f0-9-]{36}$/.exec(names[0])
          check(match, 'LOCKED')
          let stale = false
          try { process.kill(Number(match[1]), 0) }
          catch (e) { stale = e.code === 'ESRCH' }
          check(stale, 'LOCKED')
          fs.rmSync(join(lock, names[0]), { force: true })
        }
        try { fs.rmdirSync(lock) } catch (e) { check(e.code === 'ENOENT', 'LOCKED') }
      }
      try { fs.renameSync(tmp, lock); held = true; break }
      catch (e) { if (!['EPERM', 'EACCES', 'EEXIST', 'ENOTEMPTY'].includes(e.code)) throw e }
    }
    check(held, 'LOCKED')
    return fn(dir)
  } finally {
    const target = held ? lock : tmp
    fs.unlinkSync(join(target, owner))
    try { fs.rmdirSync(target) }
    catch (e) { if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(e.code)) throw e }
  }
}

function lease(dir, { supervisorId, leaseMs = 60000 }) {
  const path = join(dir, 'lease.json')
  const previous = regular(path) && JSON.parse(fs.readFileSync(path, 'utf8'))
  if (previous) {
    check(isId(previous.owner) && Number.isSafeInteger(previous.expires), 'INVALID_LEASE')
    check(previous.expires <= Date.now() || previous.owner === supervisorId, 'LEASE_HELD')
  }
  if (supervisorId !== undefined) {
    check(isId(supervisorId) && Number.isSafeInteger(leaseMs) && leaseMs > 0 && leaseMs <= 86400000, 'INVALID_LEASE')
    atomic(path, JSON.stringify({ owner: supervisorId, expires: Date.now() + leaseMs }))
  }
}

export function migrateEvent(event) {
  // v1 is the first operational schema. Never infer events from older analytics.
  check(event?.schemaVersion === 1, 'UNSUPPORTED_SCHEMA')
  return validateEvent(event)
}
function asCommand({ campaignRev, eventId, at, ...payload }) {
  return { ...payload, expectedRev: campaignRev - 1 }
}
function initial(campaignId) {
  return { campaignId, campaignRev: 0, state: 'draft', round: 0, fixPass: 0 }
}
function project(previous, event) {
  const before = previous ?? initial(event.campaignId)
  const snapshot = { ...before, state: nextState(before, event), campaignRev: event.campaignRev }
  if (event.type === 'paused') snapshot.resumeState = before.state
  if (event.type === 'resumed') delete snapshot.resumeState
  if (event.type === 'tests_completed') snapshot.round++
  if (event.type === 'triaged' && event.findingIds.length) snapshot.fixPass++
  if (event.version) snapshot.version = event.version
  return snapshot
}
function replayFor({ replay, reduceCampaign }) {
  return replay ?? (reduceCampaign ? (previous, event) => {
    const result = reduceCampaign(previous, asCommand(event), event.at)
    check(isDeepStrictEqual(result.events, [event]), 'REPLAY_MISMATCH')
    return result.snapshot
  } : project)
}

function workerLedger() {
  const runs = new Set(), reservations = new Set(), uncertain = new Set(), pending = new Map()
  const writer = e => ['development', 'fix'].includes(e.phase)
  function apply(event, state) {
    const { type, reservationId, runId, outcome } = event
    if (type === 'worker_reserved') {
      check(!runs.has(runId) && !reservations.has(reservationId), 'RESERVATION_CONFLICT')
      check(!writer(event) || ![...pending.values()].some(writer), 'VERIFY_WORKER')
      runs.add(runId)
      reservations.add(reservationId)
      pending.set(reservationId, event)
    } else if (type === 'worker_finished') {
      check(pending.get(reservationId)?.runId === runId, 'RESERVATION_CONFLICT')
      // Reconcile an ambiguous return with a definitive host result while paused.
      if (uncertain.has(reservationId)) {
        check(state === 'paused' && !['unknown', 'timeout'].includes(outcome), 'VERIFY_WORKER')
      }
      if (['unknown', 'timeout'].includes(outcome)) uncertain.add(reservationId)
      else {
        uncertain.delete(reservationId)
        pending.delete(reservationId)
      }
    } else if (type === 'closed') check(!pending.size, 'VERIFY_WORKER')
    else if (type === 'resumed') check(!uncertain.size, 'VERIFY_WORKER')
  }
  return { apply, pending }
}

function load(dir, options, commandId) {
  const file = join(dir, 'events.jsonl')
  const data = regular(file) ? fs.readFileSync(file) : Buffer.alloc(0)
  const end = data.lastIndexOf(10) + 1
  const lines = data.subarray(0, end).toString('utf8').split('\n')
  lines.pop()
  const events = [], seen = new Map(), workers = workerLedger()
  const replay = replayFor(options)
  let snapshot = null, original
  for (const line of lines) {
    let raw
    try { raw = JSON.parse(line) } catch { check(false, 'CORRUPT_LOG') }
    const event = migrateEvent(raw)
    if (seen.has(event.commandId)) {
      check(isDeepStrictEqual(event, seen.get(event.commandId)), 'COMMAND_CONFLICT')
      continue
    }
    validateEvent(event, snapshot ?? initial(options.campaignId))
    workers.apply(event, snapshot?.state)
    snapshot = replay(snapshot, structuredClone(event))
    check(snapshot?.campaignId === options.campaignId && snapshot.campaignRev === event.campaignRev, 'REPLAY_MISMATCH')
    if (event.commandId === commandId) original = { event, snapshot: structuredClone(snapshot), replayed: true }
    seen.set(event.commandId, event)
    events.push(event)
  }
  return { events, snapshot, original, workers, pending: [...workers.pending.values()], partial: end !== data.length, end }
}

export function readCampaign(options) {
  check(safeId(options.campaignId))
  const { events, snapshot, partial, pending } = load(directory(options), options)
  return { events, snapshot, partial, pending }
}
export function listCampaigns(options) {
  const dir = directory({ ...options, campaignId: undefined })
  if (!stat(dir)) return []
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && safeId(entry.name) &&
      regular(join(dir, entry.name, 'events.jsonl'))?.size)
    .map(entry => entry.name).sort()
}

function record(options, command, makeEvent) {
  check(command?.campaignId === options.campaignId, 'CAMPAIGN_MISMATCH')
  validateCommand(command)
  return locked(options, dir => {
    const { original, snapshot, end, partial, workers } = load(dir, options, command.commandId)
    if (original) {
      check(isDeepStrictEqual(command, asCommand(original.event)), 'COMMAND_CONFLICT')
      return original
    }
    const before = snapshot ?? initial(options.campaignId)
    validateCommand(command, before)
    workers.apply(command, before.state)
    const result = makeEvent(structuredClone(snapshot))
    const { event, snapshot: after } = result
    validateEvent(event, before)
    check(isDeepStrictEqual(command, asCommand(event)), 'COMMAND_CONFLICT')
    check(after?.campaignRev === event.campaignRev && after.campaignId === event.campaignId &&
      after.state === nextState(before, event), 'SNAPSHOT_MISMATCH')
    const cache = join(dir, 'snapshot.json')
    regular(cache)
    const line = JSON.stringify(event) + '\n'
    const saved = JSON.stringify(after) + '\n'
    lease(dir, options)
    const file = join(dir, 'events.jsonl')
    if (partial) atomic(file, fs.readFileSync(file).subarray(0, end))
    const fd = fs.openSync(file, fs.constants.O_APPEND | fs.constants.O_CREAT | fs.constants.O_WRONLY |
      fs.constants.O_NOFOLLOW, 0o600)
    try {
      fs.writeFileSync(fd, line)
      fs.fsyncSync(fd)
    } finally { fs.closeSync(fd) }
    syncDirectory(dir)
    atomic(cache, saved)
    return { event, snapshot: after, replayed: false }
  })
}

export function appendEvent(options) {
  const event = validateEvent(options.event)
  return record(options, asCommand(event), previous => {
    const snapshot = replayFor(options)(previous, structuredClone(event))
    if (options.snapshot) check(isDeepStrictEqual(snapshot, options.snapshot), 'SNAPSHOT_MISMATCH')
    return { event, snapshot }
  })
}

export function submitCommand(options) {
  const { command, reduceCampaign, at = new Date().toISOString() } = options
  return record(options, command, previous => {
    const { events, snapshot } = reduceCampaign(previous, structuredClone(command), at)
    check(events.length === 1, 'INVALID_EVENT_COUNT')
    return { event: events[0], snapshot }
  })
}

// Explicit operational retention only. Never run this from analytics purge.
// A terminal log with an outstanding worker must remain recoverable.
export function pruneCampaign(options) {
  check(Number.isFinite(Date.parse(options.before)), 'INVALID_CUTOFF')
  return locked(options, dir => {
    const { snapshot, events, pending, partial } = load(dir, options)
    if (partial || pending.length || !TERMINAL_STATES.includes(snapshot?.state) ||
      Date.parse(events.at(-1).at) >= Date.parse(options.before)) return false
    lease(dir, options)
    const files = ['snapshot.json', 'events.jsonl', 'lease.json'].map(name => join(dir, name))
    for (const file of files) regular(file)
    for (const file of files) fs.rmSync(file, { force: true })
    syncDirectory(dir)
    return true
  })
}
