// Atomic, versioned persistence for UX-08 continuity state.
//
// The single state file lives under CODEX_HOME, outside the project, and is
// updated under an exclusive lock with a temporary file and atomic rename.
// Resume codes are stored only as SHA-256 hashes plus an HMAC binding; the
// plaintext code is never written to disk.

import fs from 'node:fs'
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

import {
  CONTINUITY_KIND,
  CONTINUITY_SCHEMA_VERSION,
  CONTINUITY_STORE_KIND,
  claimContinuity,
  continuitySnapshotDigest,
  createSuspendedContinuity,
  emptyContinuityPreferences,
  expireContinuity,
  inspectContinuity,
  normalizeContinuityPreferences,
  normalizeSupervisionSegment,
  openSupervisionSegment,
  closeSupervisionSegment,
  prepareContinuity,
  reconcileContinuity,
  resolveContinuityPreference,
  revokeTemporaryPreference,
  setPermanentPreference,
  setTemporaryPreference,
  stopContinuity,
  validateContinuityEnvelope,
} from './continuity.mjs'

export const CONTINUITY_STORE_DIRECTORY = 'ux-continuity'
export const CONTINUITY_CODE_PREFIX = 'cxo_resume_'

const CODE_RE = /^cxo_resume_[A-Za-z0-9_-]{24,96}$/
const HASH_RE = /^[0-9a-f]{64}$/
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/
const TOKEN_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,255}$/
const UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

function fail(code, message, { action = '' } = {}) {
  const error = new Error(message)
  error.code = code
  if (action) error.action = action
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
  if (!isPlainObject(value)) fail('CONTINUITY_INVALID_FIELD', `${label} non valido`)
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      fail('CONTINUITY_UNKNOWN_FIELD', `Campo sconosciuto in ${label}: ${key}`)
    }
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

function normalizeTimestamp(value, key, { optional = false } = {}) {
  if (value === undefined || value === null) {
    if (optional) return null
    fail('CONTINUITY_MISSING_FIELD', `${key} obbligatorio`)
  }
  if (typeof value !== 'string' || !UTC_RE.test(value)
      || !Number.isFinite(Date.parse(value))
      || new Date(value).toISOString() !== value) {
    fail('CONTINUITY_INVALID_FIELD', `${key} deve essere un istante UTC valido`)
  }
  return value
}

function normalizeString(value, key, regex, { optional = false } = {}) {
  if (value === undefined || value === null) {
    if (optional) return null
    fail('CONTINUITY_MISSING_FIELD', `${key} obbligatorio`)
  }
  if (typeof value !== 'string' || !regex.test(value)) {
    fail('CONTINUITY_INVALID_FIELD', `${key} non valido`)
  }
  return value
}

function normalizeInteger(value, key, { min = 0, optional = false, fallback = 0 } = {}) {
  if (value === undefined || value === null) {
    if (optional) return null
    if (fallback !== undefined) return fallback
    fail('CONTINUITY_MISSING_FIELD', `${key} obbligatorio`)
  }
  if (!Number.isSafeInteger(value) || value < min) {
    fail('CONTINUITY_INVALID_FIELD', `${key} non valido`)
  }
  return value
}

function normalizePath(value, label) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    fail('CONTINUITY_INVALID_FIELD', `${label} non valido`)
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
    fail('CONTINUITY_HOME_INSIDE_PROJECT',
      'Tenere lo stato di continuità in CODEX_HOME, fuori dal progetto')
  }
}

function assertNoLinkChain(home, target) {
  const stop = resolve(home)
  let current = resolve(target)
  if (!isInside(stop, current)) fail('CONTINUITY_UNSAFE_PATH', 'Percorso continuità non sicuro')
  while (true) {
    const stat = fs.lstatSync(current, { throwIfNoEntry: false })
    if (stat?.isSymbolicLink()) {
      fail('CONTINUITY_UNSAFE_PATH', 'Percorso continuità collegato non consentito')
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
  if (!isInside(stop, target)) fail('CONTINUITY_UNSAFE_PATH', 'Percorso continuità non sicuro')
  const rel = relative(stop, target)
  const parts = rel ? rel.split(/[\\/]+/).filter(Boolean) : []
  let current = stop
  for (const part of parts) {
    current = join(current, part)
    const stat = fs.lstatSync(current, { throwIfNoEntry: false })
    if (stat?.isSymbolicLink()) {
      fail('CONTINUITY_UNSAFE_PATH', 'Percorso continuità collegato non consentito')
    }
    if (!stat) fs.mkdirSync(current, { mode: 0o700 })
    else if (!stat.isDirectory()) {
      fail('CONTINUITY_UNSAFE_PATH', 'La directory continuità non è una cartella')
    }
  }
}

function rejectFileLink(path) {
  const stat = fs.lstatSync(path, { throwIfNoEntry: false })
  if (stat?.isSymbolicLink()) {
    fail('CONTINUITY_UNSAFE_PATH', 'File continuità collegato non consentito')
  }
  if (stat && !stat.isFile()) fail('CONTINUITY_UNSAFE_PATH', 'Il percorso continuità non è un file')
}

export function continuityStorePaths({ codexHome, projectRoot = null } = {}) {
  const home = normalizePath(codexHome, 'codexHome')
  assertHomeOutsideProject(home, projectRoot)
  const base = join(home, 'orchestrator', CONTINUITY_STORE_DIRECTORY,
    `v${CONTINUITY_SCHEMA_VERSION}`)
  assertNoLinkChain(home, base)
  return {
    home,
    base,
    state: join(base, 'state.json'),
    lock: join(base, '.lock'),
  }
}

export function emptyContinuityStore() {
  return {
    schemaVersion: CONTINUITY_SCHEMA_VERSION,
    kind: CONTINUITY_STORE_KIND,
    revision: 0,
    updatedAt: null,
    snapshots: {},
    codes: {},
    preferences: emptyContinuityPreferences(),
    segments: [],
    identityWarnings: {},
  }
}

function normalizeCodeRecord(value, hash) {
  checkFields(value, new Set([
    'codeHash', 'snapshotId', 'projectKey', 'snapshotDigest', 'snapshotMac',
    'createdAt', 'expiresAt', 'usedAt', 'usedBy', 'revokedAt',
  ]), 'codice ripresa')
  if (value.codeHash !== hash) {
    fail('CONTINUITY_STORE_CORRUPT', 'Indice codice ripresa non coerente')
  }
  let usedBy = null
  if (value.usedBy !== undefined && value.usedBy !== null) {
    checkFields(value.usedBy, new Set(['recipientRef', 'chatRef', 'claimEventId']),
      'uso codice ripresa')
    usedBy = {
      recipientRef: normalizeString(value.usedBy.recipientRef, 'recipientRef', ID_RE),
      chatRef: normalizeString(value.usedBy.chatRef, 'chatRef', ID_RE),
      claimEventId: normalizeString(value.usedBy.claimEventId, 'claimEventId', ID_RE),
    }
  }
  const createdAt = normalizeTimestamp(value.createdAt, 'createdAt')
  const expiresAt = normalizeTimestamp(value.expiresAt, 'expiresAt')
  if (Date.parse(expiresAt) <= Date.parse(createdAt)) {
    fail('CONTINUITY_STORE_CORRUPT', 'Scadenza codice ripresa non successiva alla creazione')
  }
  return {
    codeHash: hash,
    snapshotId: normalizeString(value.snapshotId, 'snapshotId', ID_RE),
    projectKey: normalizeString(value.projectKey, 'projectKey', ID_RE),
    snapshotDigest: normalizeString(value.snapshotDigest, 'snapshotDigest', HASH_RE),
    snapshotMac: normalizeString(value.snapshotMac, 'snapshotMac', HASH_RE),
    createdAt,
    expiresAt,
    usedAt: normalizeTimestamp(value.usedAt, 'usedAt', { optional: true }),
    usedBy,
    revokedAt: normalizeTimestamp(value.revokedAt, 'revokedAt', { optional: true }),
  }
}

function normalizeIdentityWarning(value) {
  checkFields(value, new Set(['warningKey', 'updatedAt']), 'avviso identità persistito')
  return {
    warningKey: normalizeString(value.warningKey, 'warningKey', TOKEN_RE),
    updatedAt: normalizeTimestamp(value.updatedAt, 'updatedAt'),
  }
}

export function normalizeContinuityStore(value) {
  checkFields(value, new Set([
    'schemaVersion', 'kind', 'revision', 'updatedAt', 'snapshots', 'codes',
    'preferences', 'segments', 'identityWarnings',
  ]), 'stato continuità persistito')
  if (value.schemaVersion !== CONTINUITY_SCHEMA_VERSION) {
    fail('CONTINUITY_UNSUPPORTED_SCHEMA', 'Versione schema continuità non supportata')
  }
  if (value.kind !== CONTINUITY_STORE_KIND) {
    fail('CONTINUITY_STORE_CORRUPT', 'Tipo archivio continuità non valido')
  }
  if (!isPlainObject(value.snapshots)) fail('CONTINUITY_STORE_CORRUPT', 'snapshots non valido')
  if (!isPlainObject(value.codes)) fail('CONTINUITY_STORE_CORRUPT', 'codes non valido')
  if (!isPlainObject(value.identityWarnings)) {
    fail('CONTINUITY_STORE_CORRUPT', 'identityWarnings non valido')
  }
  const snapshots = {}
  for (const [key, raw] of Object.entries(value.snapshots)) {
    if (!ID_RE.test(key)) fail('CONTINUITY_STORE_CORRUPT', 'Identificativo snapshot non valido')
    const envelope = validateContinuityEnvelope(raw)
    if (envelope.snapshotId !== key) {
      fail('CONTINUITY_STORE_CORRUPT', 'Snapshot indicizzato con identificativo diverso')
    }
    snapshots[key] = envelope
  }
  const codes = {}
  for (const [key, raw] of Object.entries(value.codes)) {
    if (!HASH_RE.test(key)) fail('CONTINUITY_STORE_CORRUPT', 'Impronta codice non valida')
    const record = normalizeCodeRecord(raw, key)
    if (!snapshots[record.snapshotId]) {
      fail('CONTINUITY_STORE_CORRUPT', 'Codice ripresa senza snapshot')
    }
    codes[key] = record
  }
  if (!Array.isArray(value.segments)) {
    fail('CONTINUITY_STORE_CORRUPT', 'Segmenti supervisione non validi')
  }
  const segments = value.segments.map(normalizeSupervisionSegment)
  const identityWarnings = {}
  for (const [key, raw] of Object.entries(value.identityWarnings)) {
    if (!HASH_RE.test(key)) fail('CONTINUITY_STORE_CORRUPT', 'Chiave avviso identità non valida')
    identityWarnings[key] = normalizeIdentityWarning(raw)
  }
  return {
    schemaVersion: CONTINUITY_SCHEMA_VERSION,
    kind: CONTINUITY_STORE_KIND,
    revision: normalizeInteger(value.revision, 'revision'),
    updatedAt: normalizeTimestamp(value.updatedAt, 'updatedAt', { optional: true }),
    snapshots,
    codes,
    preferences: normalizeContinuityPreferences(value.preferences),
    segments,
    identityWarnings,
  }
}

function readStateFile(path) {
  rejectFileLink(path)
  if (!fs.existsSync(path)) return emptyContinuityStore()
  let text
  try {
    text = fs.readFileSync(path, 'utf8').replace(/^\uFEFF/, '')
  } catch {
    fail('CONTINUITY_STORE_CORRUPT', 'Archivio continuità non leggibile')
  }
  if (text.trim().length === 0) return emptyContinuityStore()
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    fail('CONTINUITY_STORE_CORRUPT', 'Archivio continuità non valido')
  }
  return normalizeContinuityStore(parsed)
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
      fail('CONTINUITY_BUSY', 'Archivio continuità occupato da un altro writer')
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

function persist(path, state, home) {
  const content = JSON.stringify(state, null, 2) + '\n'
  atomicWrite(path, content, home)
  const verified = readStateFile(path)
  if (canonicalJson(verified) !== canonicalJson(state)) {
    fail('CONTINUITY_STORE_CORRUPT', 'Verifica lettura archivio continuità fallita')
  }
}

export function loadContinuityStore({ codexHome, projectRoot = null } = {}) {
  const paths = continuityStorePaths({ codexHome, projectRoot })
  return readStateFile(paths.state)
}

function updateStore({ codexHome, projectRoot = null, now, operation }) {
  const paths = continuityStorePaths({ codexHome, projectRoot })
  return withLock(paths, () => {
    const current = readStateFile(paths.state)
    const draft = structuredClone(current)
    const result = operation(draft, current)
    if (result?.changed === false) {
      return { ...result, changed: false, state: current }
    }
    if (now !== undefined && now !== null) normalizeTimestamp(now, 'now')
    draft.revision = current.revision + 1
    draft.updatedAt = now ?? new Date().toISOString()
    const normalized = normalizeContinuityStore(draft)
    persist(paths.state, normalized, paths.home)
    return { ...result, changed: true, state: normalized }
  })
}

function generateResumeCode() {
  return `${CONTINUITY_CODE_PREFIX}${randomBytes(24).toString('base64url')}`
}

function hashCode(code) {
  return createHash('sha256').update(`cxo-continuity-code:${code}`).digest('hex')
}

function codeMac(code, { snapshotId, projectKey, snapshotDigest }) {
  return createHmac('sha256', code)
    .update(`${snapshotId}|${projectKey}|${snapshotDigest}`)
    .digest('hex')
}

function safeEqualHex(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string'
      || left.length !== right.length || !HASH_RE.test(left) || !HASH_RE.test(right)) {
    return false
  }
  return timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'))
}

function codeRecordFor({ code, snapshotId, projectKey, snapshotDigest, createdAt, expiresAt }) {
  const codeHash = hashCode(code)
  return {
    codeHash,
    snapshotId,
    projectKey,
    snapshotDigest,
    snapshotMac: codeMac(code, { snapshotId, projectKey, snapshotDigest }),
    createdAt,
    expiresAt,
    usedAt: null,
    usedBy: null,
    revokedAt: null,
  }
}

function findCodeEnvelope(store, { code, projectKey, now }) {
  if (typeof code !== 'string' || !CODE_RE.test(code)) {
    fail('CONTINUITY_CODE_INVALID', 'Codice di ripresa non valido',
      { action: 'Usare il codice monouso fornito con il documento di ripresa.' })
  }
  const normalizedCode = code
  const key = normalizeString(projectKey, 'projectKey', ID_RE)
  const at = normalizeTimestamp(now, 'now')
  const codeHash = hashCode(normalizedCode)
  const record = store.codes[codeHash]
  if (!record) {
    fail('CONTINUITY_CODE_INVALID', 'Codice di ripresa non valido',
      { action: 'Usare il codice monouso fornito con il documento di ripresa.' })
  }
  if (record.revokedAt !== null && Date.parse(at) >= Date.parse(record.revokedAt)) {
    fail('CONTINUITY_CODE_REVOKED', 'Codice di ripresa revocato')
  }
  if (record.projectKey !== key) {
    fail('STALE_SNAPSHOT', 'Codice di ripresa legato a un altro progetto',
      { action: 'Usare il codice nel progetto corretto.' })
  }
  if (Date.parse(at) >= Date.parse(record.expiresAt)) {
    fail('CONTINUITY_EXPIRED', 'Codice di ripresa scaduto',
      { action: 'Creare un nuovo snapshot con verifiche correnti.' })
  }
  const envelope = store.snapshots[record.snapshotId]
  if (!envelope || !envelope.snapshot) {
    fail('CONTINUITY_STORE_CORRUPT', 'Snapshot del codice di ripresa mancante')
  }
  if (envelope.snapshotDigest !== record.snapshotDigest
      || envelope.snapshot.projectKey !== record.projectKey
      || envelope.snapshotId !== record.snapshotId) {
    fail('STALE_SNAPSHOT', 'Snapshot non coerente con il codice di ripresa',
      { action: 'Non usare lo snapshot alterato. Crearne uno nuovo.' })
  }
  const expectedMac = codeMac(normalizedCode, {
    snapshotId: record.snapshotId,
    projectKey: record.projectKey,
    snapshotDigest: record.snapshotDigest,
  })
  if (!safeEqualHex(expectedMac, record.snapshotMac)) {
    fail('STALE_SNAPSHOT', 'Legame crittografico tra codice e snapshot non valido',
      { action: 'Non usare lo snapshot alterato. Crearne uno nuovo.' })
  }
  const digest = continuitySnapshotDigest(envelope.snapshot)
  if (digest !== record.snapshotDigest) {
    fail('STALE_SNAPSHOT', 'Snapshot alterato: impronta non corrispondente',
      { action: 'Non usare lo snapshot alterato. Crearne uno nuovo.' })
  }
  if (record.usedAt !== null && envelope.status === 'prepared') {
    fail('STALE_SNAPSHOT', 'Stato snapshot incoerente con il codice già usato')
  }
  if (record.usedAt === null && envelope.claim !== null) {
    fail('STALE_SNAPSHOT', 'Presa in carico senza consumo del codice di ripresa')
  }
  return { record, envelope, codeHash }
}

export function createContinuitySuspension({
  codexHome,
  projectRoot = null,
  snapshotId = null,
  projectKey,
  draft,
  now,
}) {
  const id = snapshotId ?? `rsm_${randomUUID()}`
  return updateStore({
    codexHome,
    projectRoot,
    now,
    operation(state) {
      if (state.snapshots[id]) fail('CONTINUITY_DUPLICATE', 'Snapshot già esistente')
      const suspended = createSuspendedContinuity({ snapshotId: id, projectKey, draft, now })
      state.snapshots[id] = suspended
      return { snapshotId: id, envelope: suspended }
    },
  })
}

export function prepareContinuityStore({
  codexHome,
  projectRoot = null,
  snapshotId,
  expiresAt,
  resumeCode = null,
  now,
}) {
  const code = resumeCode ?? generateResumeCode()
  normalizeString(code, 'resumeCode', CODE_RE)
  return updateStore({
    codexHome,
    projectRoot,
    now,
    operation(state) {
      const current = state.snapshots[snapshotId]
      if (!current) fail('CONTINUITY_NOT_FOUND', 'Snapshot di continuità inesistente')
      const prepared = prepareContinuity(current, { expiresAt, now })
      const record = codeRecordFor({
        code,
        snapshotId,
        projectKey: prepared.snapshot.projectKey,
        snapshotDigest: prepared.snapshotDigest,
        createdAt: now,
        expiresAt,
      })
      if (state.codes[record.codeHash]) {
        fail('CONTINUITY_CODE_CONFLICT', 'Codice di ripresa già registrato')
      }
      state.snapshots[snapshotId] = prepared.state
      state.codes[record.codeHash] = record
      return {
        snapshotId,
        resumeCode: code,
        expiresAt,
        envelope: prepared.state,
        snapshotDigest: prepared.snapshotDigest,
        codeRecord: record,
      }
    },
  })
}

export function createContinuityStore({
  codexHome,
  projectRoot = null,
  projectKey,
  draft,
  expiresAt,
  now,
}) {
  const snapshotId = `rsm_${randomUUID()}`
  const code = generateResumeCode()
  return updateStore({
    codexHome,
    projectRoot,
    now,
    operation(state) {
      const suspended = createSuspendedContinuity({
        snapshotId, projectKey, draft, now,
      })
      const prepared = prepareContinuity(suspended, { expiresAt, now })
      const record = codeRecordFor({
        code,
        snapshotId,
        projectKey: prepared.snapshot.projectKey,
        snapshotDigest: prepared.snapshotDigest,
        createdAt: now,
        expiresAt,
      })
      state.snapshots[snapshotId] = prepared.state
      state.codes[record.codeHash] = record
      return {
        snapshotId,
        resumeCode: code,
        expiresAt,
        envelope: prepared.state,
        snapshotDigest: prepared.snapshotDigest,
        codeRecord: record,
      }
    },
  })
}

export function inspectContinuityByCode({
  codexHome,
  projectRoot = null,
  code,
  projectKey,
  recipientRef,
  chatRef,
  identity,
  expectedSource,
  now,
}) {
  const state = loadContinuityStore({ codexHome, projectRoot })
  const { record, envelope } = findCodeEnvelope(state, { code, projectKey, now })
  const inspected = inspectContinuity(envelope, {
    now,
    projectKey,
    recipientRef,
    chatRef,
    identity,
    expectedSource,
  })
  if (record.usedAt !== null) {
    if (!envelope.claim
        || !record.usedBy
        || record.usedBy.recipientRef !== envelope.claim.recipientRef
        || record.usedBy.chatRef !== envelope.claim.chatRef
        || record.usedBy.claimEventId !== envelope.claim.eventId) {
      fail('STALE_SNAPSHOT', 'Uso del codice non coerente con la presa in carico')
    }
  }
  return {
    ...inspected,
    envelope,
    snapshot: envelope.snapshot,
    codeRecord: record,
  }
}

export function readContinuityByCode({
  codexHome,
  projectRoot = null,
  code,
  projectKey,
  now,
}) {
  const state = loadContinuityStore({ codexHome, projectRoot })
  const { record, envelope } = findCodeEnvelope(state, { code, projectKey, now })
  return {
    envelope,
    snapshot: envelope.snapshot,
    codeRecord: record,
  }
}

export function claimContinuityStore({
  codexHome,
  projectRoot = null,
  code,
  projectKey,
  recipientRef,
  chatRef,
  identity,
  expectedSource,
  preAuthorize = null,
  eventId = null,
  now,
}) {
  const paths = continuityStorePaths({ codexHome, projectRoot })
  return withLock(paths, () => {
    const current = readStateFile(paths.state)
    const draft = structuredClone(current)
    const { record, envelope, codeHash } = findCodeEnvelope(current, {
      code, projectKey, now,
    })
    let resolvedSource = expectedSource
    if (typeof preAuthorize === 'function') {
      const authorized = preAuthorize(structuredClone(envelope))
      resolvedSource = authorized?.expectedSource ?? authorized
    }
    const claimEventId = eventId
      ?? envelope.claim?.eventId
      ?? `claim_${randomUUID()}`
    const alreadyUsed = record.usedAt !== null
    const claimed = claimContinuity(envelope, {
      now,
      projectKey,
      recipientRef,
      chatRef,
      identity,
      expectedSource: alreadyUsed ? undefined : resolvedSource,
      eventId: claimEventId,
    })
    if (claimed.recovered) {
      if (record.usedAt === null || !record.usedBy
          || record.usedBy.recipientRef !== claimed.state.claim.recipientRef
          || record.usedBy.chatRef !== claimed.state.claim.chatRef
          || record.usedBy.claimEventId !== claimed.state.claim.eventId) {
        fail('STALE_SNAPSHOT', 'Recupero presa in carico non coerente con il codice')
      }
      return {
        changed: false,
        claimed: true,
        recovered: true,
        eventId: claimed.eventId,
        envelope: claimed.state,
      }
    }
    const at = normalizeTimestamp(now, 'now')
    draft.snapshots[envelope.snapshotId] = claimed.state
    draft.codes[codeHash] = {
      ...record,
      usedAt: at,
      usedBy: {
        recipientRef: claimed.state.claim.recipientRef,
        chatRef: claimed.state.claim.chatRef,
        claimEventId: claimed.state.claim.eventId,
      },
    }
    draft.revision = current.revision + 1
    draft.updatedAt = at
    const normalized = normalizeContinuityStore(draft)
    persist(paths.state, normalized, paths.home)
    return {
      changed: true,
      claimed: true,
      recovered: false,
      eventId: claimed.eventId,
      envelope: normalized.snapshots[envelope.snapshotId],
    }
  })
}

export function reconcileContinuityStore({
  codexHome,
  projectRoot = null,
  snapshotId,
  owner,
  workerEvidence = [],
  assistanceRuns = [],
  timeResume = [],
  eventId,
  preAuthorize = null,
  now,
}) {
  const paths = continuityStorePaths({ codexHome, projectRoot })
  return withLock(paths, () => {
    const current = readStateFile(paths.state)
    const envelope = current.snapshots[snapshotId]
    if (!envelope) fail('CONTINUITY_NOT_FOUND', 'Snapshot di continuità inesistente')
    if (envelope.status === 'reconciled'
        && envelope.reconciliation?.eventId === eventId) {
      const claim = envelope.claim
      const identity = owner?.identity
      if (!claim || !isPlainObject(owner) || !isPlainObject(identity)
          || owner.recipientRef !== claim.recipientRef
          || owner.chatRef !== claim.chatRef
          || identity.provider !== claim.identity.provider
          || identity.model !== claim.identity.model
          || identity.effort !== claim.identity.effort) {
        fail('OWNER_CONFLICT', 'Riconciliazione tentata da un destinatario diverso')
      }
      return {
        changed: false,
        idempotent: true,
        envelope,
        reconciliation: envelope.reconciliation,
      }
    }
    if (typeof preAuthorize === 'function') preAuthorize(structuredClone(envelope))
    const reconciled = reconcileContinuity(envelope, {
      now,
      owner,
      workerEvidence,
      assistanceRuns,
      timeResume,
      eventId,
    })
    const draft = structuredClone(current)
    draft.snapshots[snapshotId] = reconciled.state
    draft.revision = current.revision + 1
    draft.updatedAt = now
    const normalized = normalizeContinuityStore(draft)
    persist(paths.state, normalized, paths.home)
    return {
      changed: true,
      idempotent: false,
      envelope: normalized.snapshots[snapshotId],
      reconciliation: reconciled.reconciliation,
    }
  })
}

export function stopContinuityStore({
  codexHome,
  projectRoot = null,
  snapshotId,
  now,
  reason = 'terminal',
}) {
  return updateStore({
    codexHome,
    projectRoot,
    now,
    operation(state) {
      const envelope = state.snapshots[snapshotId]
      if (!envelope) fail('CONTINUITY_NOT_FOUND', 'Snapshot di continuità inesistente')
      const stopped = stopContinuity(envelope, { now, reason })
      if (!stopped.changed) return { changed: false, envelope }
      state.snapshots[snapshotId] = stopped.state
      return { changed: true, envelope: stopped.state }
    },
  })
}

export function expireContinuityStore({
  codexHome,
  projectRoot = null,
  now,
}) {
  return updateStore({
    codexHome,
    projectRoot,
    now,
    operation(state) {
      const expiredIds = []
      for (const [snapshotId, envelope] of Object.entries(state.snapshots)) {
        const result = expireContinuity(envelope, { now })
        if (result.expired) {
          state.snapshots[snapshotId] = result.state
          expiredIds.push(snapshotId)
        }
      }
      return { changed: expiredIds.length > 0, expiredIds }
    },
  })
}

export function revokeContinuityCodeStore({
  codexHome,
  projectRoot = null,
  code,
  now,
}) {
  normalizeString(code, 'code', CODE_RE)
  return updateStore({
    codexHome,
    projectRoot,
    now,
    operation(state) {
      const codeHash = hashCode(code)
      const record = state.codes[codeHash]
      if (!record) fail('CONTINUITY_CODE_INVALID', 'Codice di ripresa non valido')
      if (record.usedAt !== null) {
        return { changed: false, revoked: false, reason: 'already_used' }
      }
      if (record.revokedAt !== null) {
        return { changed: false, revoked: true, reason: 'already_revoked' }
      }
      state.codes[codeHash] = { ...record, revokedAt: normalizeTimestamp(now, 'now') }
      return { changed: true, revoked: true, reason: null }
    },
  })
}

export function readContinuityPreferenceStore({ codexHome, projectRoot = null } = {}) {
  return loadContinuityStore({ codexHome, projectRoot }).preferences
}

export function setPermanentPreferenceStore({
  codexHome,
  projectRoot = null,
  route,
  now,
}) {
  return updateStore({
    codexHome,
    projectRoot,
    now,
    operation(state) {
      const set = setPermanentPreference(state.preferences, { route, now })
      state.preferences = set.state
      return { changed: true, preferences: set.state }
    },
  })
}

export function setTemporaryPreferenceStore({
  codexHome,
  projectRoot = null,
  preferenceId,
  mode,
  projectKey,
  chatRef = null,
  activityRef = null,
  route,
  expiresAt = null,
  now,
}) {
  return updateStore({
    codexHome,
    projectRoot,
    now,
    operation(state) {
      const set = setTemporaryPreference(state.preferences, {
        preferenceId,
        mode,
        projectKey,
        chatRef,
        activityRef,
        route,
        startedAt: now,
        expiresAt,
      })
      state.preferences = set.state
      return { changed: true, preferences: set.state }
    },
  })
}

export function revokeTemporaryPreferenceStore({
  codexHome,
  projectRoot = null,
  preferenceId = null,
  now,
}) {
  return updateStore({
    codexHome,
    projectRoot,
    now,
    operation(state) {
      const result = revokeTemporaryPreference(state.preferences, { now, preferenceId })
      if (!result.revoked) {
        return {
          changed: false,
          revoked: false,
          requiresIdentityRecheck: false,
          preferences: state.preferences,
        }
      }
      state.preferences = result.state
      return {
        changed: true,
        revoked: true,
        requiresIdentityRecheck: true,
        preferences: result.state,
      }
    },
  })
}

export function resolvePreferenceStore({
  codexHome,
  projectRoot = null,
  projectKey,
  chatRef = null,
  activityRef = null,
  activityEnded = false,
  persist = true,
  now,
}) {
  if (!persist) {
    const state = loadContinuityStore({ codexHome, projectRoot })
    const resolved = resolveContinuityPreference(state.preferences, {
      now,
      projectKey,
      chatRef,
      activityRef,
      activityEnded,
    })
    return {
      changed: false,
      preferences: state.preferences,
      resolution: resolved.resolution,
    }
  }
  return updateStore({
    codexHome,
    projectRoot,
    now,
    operation(state) {
      const resolved = resolveContinuityPreference(state.preferences, {
        now,
        projectKey,
        chatRef,
        activityRef,
        activityEnded,
      })
      if (!resolved.changed) {
        return {
          changed: false,
          preferences: state.preferences,
          resolution: resolved.resolution,
        }
      }
      state.preferences = resolved.state
      return {
        changed: true,
        preferences: resolved.state,
        resolution: resolved.resolution,
      }
    },
  })
}

export function recordIdentityWarningStore({
  codexHome,
  projectRoot = null,
  bucket,
  warningKey,
  now,
}) {
  const key = normalizeString(bucket, 'bucket', HASH_RE)
  const normalizedKey = warningKey === null || warningKey === undefined
    ? null : normalizeString(warningKey, 'warningKey', TOKEN_RE)
  const at = normalizeTimestamp(now, 'now')
  return updateStore({
    codexHome,
    projectRoot,
    now: at,
    operation(state) {
      const previous = state.identityWarnings[key]?.warningKey ?? null
      const emit = normalizedKey !== null && normalizedKey !== previous
      if (normalizedKey === null) {
        if (!state.identityWarnings[key]) {
          return { changed: false, previousWarningKey: previous, emit: false, warningKey: null }
        }
        delete state.identityWarnings[key]
        return { changed: true, previousWarningKey: previous, emit: false, warningKey: null }
      }
      if (!emit && state.identityWarnings[key]) {
        return {
          changed: false,
          previousWarningKey: previous,
          emit: false,
          warningKey: normalizedKey,
        }
      }
      state.identityWarnings[key] = { warningKey: normalizedKey, updatedAt: at }
      return {
        changed: true,
        previousWarningKey: previous,
        emit,
        warningKey: normalizedKey,
      }
    },
  })
}

export function openSupervisionSegmentStore({
  codexHome,
  projectRoot = null,
  segmentId,
  projectKey,
  snapshotId = null,
  chatRef = null,
  route,
  startedAt,
  now,
}) {
  const segment = openSupervisionSegment({
    segmentId, projectKey, snapshotId, chatRef, route, startedAt,
  })
  return updateStore({
    codexHome,
    projectRoot,
    now: now ?? startedAt,
    operation(state) {
      if (state.segments.some(item => item.segmentId === segment.segmentId)) {
        fail('CONTINUITY_SEGMENT_DUPLICATE', 'Segmento di supervisione già esistente')
      }
      state.segments.push(segment)
      return { changed: true, segment }
    },
  })
}

export function closeSupervisionSegmentStore({
  codexHome,
  projectRoot = null,
  segmentId,
  endedAt,
  tokens = null,
  cost = null,
  outcome = 'completed',
  now,
}) {
  return updateStore({
    codexHome,
    projectRoot,
    now: now ?? endedAt,
    operation(state) {
      const index = state.segments.findIndex(item => item.segmentId === segmentId)
      if (index < 0) fail('CONTINUITY_SEGMENT_NOT_FOUND', 'Segmento di supervisione inesistente')
      const closed = closeSupervisionSegment(state.segments[index], {
        endedAt, tokens, cost, outcome,
      })
      state.segments[index] = closed
      return { changed: true, segment: closed }
    },
  })
}
