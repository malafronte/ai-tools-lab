// Read-only adapters for the UX analytics pipeline.
//
// Operational sources already enforce closed schemas. These adapters only
// read regular files without following links, validate through the owning
// modules (assistance, continuity, identity, policy, Smart), and return
// normalized records. Raw logs, prompts, transcripts and personal paths are
// never copied into the analytics database or returned to callers.

import fs from 'node:fs'
import { constants as fsConstants } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

import {
  ASSISTANCE_ENGINE_ACTIONS,
  migrateLegacyAssistance,
  normalizeAssistanceEvent,
} from '../../ux/assistance.mjs'
import { assistanceStorePaths } from '../../ux/assistance-store.mjs'
import { loadContinuityStore, continuityStorePaths } from '../../ux/continuity-store.mjs'
import { identityFromRoute, observeIdentity } from '../../ux/identity.mjs'
import { policySummaryFromView } from '../../ux/policy-cli.mjs'
import { loadPolicyStore } from '../../ux/policy-store.mjs'
import { isId, resolveSmartPaths, validateSmartEventStream } from '../../smart/contracts.mjs'
import {
  listRegisteredProjects,
  projectRootHash,
  resolveCodexHome,
  sha256Hex,
} from '../paths.mjs'
import { smartProjectKeyForRoot } from '../smart-projects.mjs'

export const UX_SOURCE_SCHEMA_VERSION = 1

const MAX_LOG_BYTES = 8 * 1024 * 1024
const MAX_JSON_BYTES = 1024 * 1024
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/
const HELP_RE = /^H[1-9]\d{0,5}$/
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const UUID_JSON_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.json$/i
const UUID_EVENTS_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.events\.jsonl$/i
const RAW_HASH_RE = /^[0-9a-f]{64}$/i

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

function isInside(parent, child) {
  const rel = relative(resolve(parent), resolve(child))
  return rel === '' || (!isAbsolute(rel) && !rel.startsWith('..'))
}

function assertNoLinkChain(base, target) {
  const stop = resolve(base)
  const resolvedTarget = resolve(target)
  if (!isInside(stop, resolvedTarget)) fail('UX_SOURCE_UNSAFE', 'Percorso sorgente non sicuro')
  let cursor = stop
  const rel = relative(stop, resolvedTarget)
  for (const part of rel.split(/[\\/]+/).filter(Boolean)) {
    cursor = join(cursor, part)
    const stat = fs.lstatSync(cursor, { throwIfNoEntry: false })
    if (stat?.isSymbolicLink()) fail('UX_SOURCE_UNSAFE', 'Collegamento non consentito nella sorgente UX')
    if (stat && !stat.isDirectory() && cursor !== resolvedTarget) {
      fail('UX_SOURCE_UNSAFE', 'Componente sorgente non valido')
    }
  }
}

function readSafeBytes(filePath, { maxBytes = MAX_LOG_BYTES, base = dirname(filePath) } = {}) {
  assertNoLinkChain(base, filePath)
  const before = fs.lstatSync(filePath, { throwIfNoEntry: false })
  if (!before) return { data: Buffer.alloc(0), exists: false, stats: null }
  if (before.isSymbolicLink() || !before.isFile()) {
    fail('UX_SOURCE_UNSAFE', 'La sorgente UX deve essere un file regolare')
  }
  if (before.nlink > 1) fail('UX_SOURCE_UNSAFE', 'Hard link non consentiti nelle sorgenti UX')
  if (before.size > maxBytes) fail('UX_SOURCE_TOO_LARGE', 'Sorgente UX oltre il limite supportato')
  const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW || 0)
  const fd = fs.openSync(filePath, flags)
  try {
    const actual = fs.fstatSync(fd)
    if (!actual.isFile() || actual.nlink > 1
        || actual.ino !== before.ino || actual.dev !== before.dev) {
      fail('UX_SOURCE_UNSAFE', 'Sorgente UX modificata durante la lettura')
    }
    if (actual.size > maxBytes) fail('UX_SOURCE_TOO_LARGE', 'Sorgente UX oltre il limite supportato')
    const buffer = Buffer.alloc(actual.size)
    let read = 0
    while (read < buffer.length) {
      const count = fs.readSync(fd, buffer, read, buffer.length - read, read)
      if (count === 0) break
      read += count
    }
    return { data: buffer.subarray(0, read), exists: true, stats: actual }
  } finally {
    fs.closeSync(fd)
  }
}

function parseJsonl(buffer) {
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '')
  if (!text) return { values: [], invalidLines: 0 }
  const values = []
  let invalidLines = 0
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      values.push(JSON.parse(trimmed))
    } catch {
      invalidLines += 1
    }
  }
  return { values, invalidLines }
}

function toIso(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return null
  return parsed.toISOString()
}

function bump(map, key) {
  map[key] = (map[key] ?? 0) + 1
}

function legacyAggregateId(projectKey, runId, count, at = null) {
  return `legacy_${createHash('sha256')
    .update(canonicalJson({ projectKey, runId, count, at }))
    .digest('hex').slice(0, 24)}`
}

export function normalizeUxLegacyAggregates(records, { projectKey = null, maxItems = 10000 } = {}) {
  if (!Array.isArray(records)) fail('UX_SOURCE_INVALID', 'Registri storici non validi')
  const aggregates = []
  const anomalies = { invalid: 0, duplicate: 0 }
  if (records.length > maxItems) fail('UX_SOURCE_TOO_LARGE', 'Troppi aggregati storici')
  const seen = new Set()
  for (const raw of records) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      anomalies.invalid += 1
      continue
    }
    const rawId = raw.aggregateId ?? raw.id ?? null
    const key = raw.projectKey ?? projectKey
    const at = raw.at === undefined || raw.at === null ? null : toIso(raw.at)
    const rawTimeBasis = raw.timeBasis
    const timeBasis = rawTimeBasis === 'legacy_run_start' || rawTimeBasis === 'fixture'
      ? rawTimeBasis
      : at ? 'aggregate_timestamp' : null
    if (typeof key !== 'string' || !ID_RE.test(key)
        || typeof raw.runId !== 'string' || !ID_RE.test(raw.runId)
        || !Number.isSafeInteger(raw.count) || raw.count < 0
        || (raw.at !== undefined && raw.at !== null && at === null)
        || (rawId !== null && (typeof rawId !== 'string' || !ID_RE.test(rawId)))) {
      anomalies.invalid += 1
      continue
    }
    const aggregateId = rawId ?? legacyAggregateId(key, raw.runId, raw.count, at)
    const dedupeKey = `${key}|${raw.runId}|${aggregateId}`
    if (seen.has(dedupeKey)) {
      anomalies.duplicate += 1
      continue
    }
    seen.add(dedupeKey)
    aggregates.push({
      schemaVersion: UX_SOURCE_SCHEMA_VERSION,
      projectKey: key,
      runId: raw.runId,
      aggregateId,
      count: raw.count,
      at,
      timeBasis,
    })
  }
  aggregates.sort((left, right) =>
    left.projectKey.localeCompare(right.projectKey)
    || left.runId.localeCompare(right.runId)
    || left.aggregateId.localeCompare(right.aggregateId))
  return { aggregates, anomalies }
}

export function readUxAssistanceSource({ codexHome = resolveCodexHome(), projectRoot = null } = {}) {
  const paths = assistanceStorePaths({ codexHome, projectRoot })
  if (!fs.existsSync(paths.events)) {
    return {
      schemaVersion: UX_SOURCE_SCHEMA_VERSION,
      exists: false,
      events: [],
      anomalies: 0,
      rejectedByCode: {},
    }
  }
  const { data } = readSafeBytes(paths.events, { base: paths.home })
  const parsed = parseJsonl(data)
  const rejectedByCode = {}
  let anomalies = parsed.invalidLines
  if (parsed.invalidLines > 0) rejectedByCode.UX_SOURCE_INVALID_JSON = parsed.invalidLines
  const events = []
  const fingerprints = new Map()
  for (const raw of parsed.values) {
    let event
    try {
      event = normalizeAssistanceEvent(raw)
    } catch (error) {
      anomalies += 1
      bump(rejectedByCode, error?.code ?? 'ASSISTANCE_INVALID_FIELD')
      continue
    }
    const key = `${event.projectKey}|${event.eventId}`
    const fingerprint = canonicalJson(event)
    if (fingerprints.has(key)) {
      if (fingerprints.get(key) !== fingerprint) {
        anomalies += 1
        bump(rejectedByCode, 'ASSISTANCE_ID_CONFLICT')
      }
      continue
    }
    fingerprints.set(key, fingerprint)
    events.push(event)
  }
  events.sort((left, right) =>
    Date.parse(left.at) - Date.parse(right.at)
    || left.projectKey.localeCompare(right.projectKey)
    || left.runId.localeCompare(right.runId)
    || (left.helpId ?? '').localeCompare(right.helpId ?? '')
    || left.eventId.localeCompare(right.eventId))
  return {
    schemaVersion: UX_SOURCE_SCHEMA_VERSION,
    exists: true,
    events,
    anomalies,
    rejectedByCode,
  }
}

export function deriveIdentityObservationFromEnvelope(envelope) {
  const snapshot = envelope?.snapshot ?? envelope
  if (!snapshot || !snapshot.supervisor || !snapshot.source) return null
  const at = snapshot.createdAt
  const expected = identityFromRoute(snapshot.supervisor.configured, {
    source: 'continuity',
    at,
    scope: 'supervisor',
  })
  const observed = identityFromRoute(snapshot.supervisor.effective, {
    source: 'continuity',
    at,
    scope: 'supervisor',
  })
  const chatRef = envelope?.claim?.chatRef
    ?? envelope?.claim?.recipientRef
    ?? snapshot.recipient?.recipientRef
    ?? null
  const result = observeIdentity({
    expected,
    observed,
    chatRef,
    configVersion: snapshot.source.configVersion,
    securityState: null,
    now: envelope?.updatedAt ?? at,
  })
  return {
    schemaVersion: UX_SOURCE_SCHEMA_VERSION,
    projectKey: snapshot.projectKey,
    snapshotId: snapshot.snapshotId,
    chatRef,
    observedAt: at,
    configVersion: snapshot.source.configVersion,
    status: result.status,
    warningKey: result.warningKey,
    expected: {
      provider: snapshot.supervisor.configured.provider,
      model: snapshot.supervisor.configured.model,
      effort: snapshot.supervisor.configured.effort,
    },
    effective: {
      provider: snapshot.supervisor.effective.provider,
      model: snapshot.supervisor.effective.model,
      effort: snapshot.supervisor.effective.effort,
    },
  }
}

export function readUxContinuitySource({ codexHome = resolveCodexHome(), projectRoot = null } = {}) {
  const paths = continuityStorePaths({ codexHome, projectRoot })
  const exists = fs.existsSync(paths.state)
  const store = loadContinuityStore({ codexHome, projectRoot })
  const snapshots = []
  const identityObservations = []
  for (const envelope of Object.values(store.snapshots)) {
    if (!envelope?.snapshot) continue
    snapshots.push(envelope)
    const observation = deriveIdentityObservationFromEnvelope(envelope)
    if (observation) identityObservations.push(observation)
  }
  snapshots.sort((left, right) =>
    left.snapshot.projectKey.localeCompare(right.snapshot.projectKey)
    || left.snapshotId.localeCompare(right.snapshotId))
  const segments = [...store.segments].sort((left, right) =>
    left.projectKey.localeCompare(right.projectKey)
    || left.startedAt.localeCompare(right.startedAt)
    || left.segmentId.localeCompare(right.segmentId))
  return {
    schemaVersion: UX_SOURCE_SCHEMA_VERSION,
    exists,
    snapshots,
    segments,
    identityObservations,
    anomalies: 0,
  }
}

export function readUxPolicySummary({
  codexHome = resolveCodexHome(),
  projectRoot = null,
  projectKey = null,
} = {}) {
  // ux/policy-store.mjs richiede sempre una chiave progetto per costruire
  // lo stato vuoto. Senza filtro progetto si legge il solo stato globale con
  // una chiave sentinella valida, senza mai esporre quella chiave o i consensi.
  const lookupKey = projectKey ?? 'project_00000000000000000000000000000000'
  const view = loadPolicyStore({ codexHome, projectRoot, projectKey: lookupKey })
  if (projectKey !== null) {
    const summary = policySummaryFromView(view)
    return {
      available: true,
      schemaVersion: summary.schemaVersion,
      source: summary.source,
      decisions: { ...summary.decisions },
      revocations: summary.revocations,
      revisions: { ...summary.revisions },
    }
  }
  const globalDecisions = Array.isArray(view.global?.decisions) ? view.global.decisions : []
  const globalRevocations = Array.isArray(view.allRevocations)
    ? view.allRevocations.filter(item => item?.scope === 'global') : []
  const globalExists = Boolean(view.paths?.global && fs.existsSync(view.paths.global))
  return {
    available: true,
    schemaVersion: view.schemaVersion,
    source: globalExists || globalRevocations.length > 0 ? 'store' : 'default',
    decisions: {
      allow: globalDecisions.filter(item => item.effect === 'allow').length,
      deny: globalDecisions.filter(item => item.effect === 'deny').length,
    },
    revocations: globalRevocations.length,
    revisions: {
      global: view.global?.revision ?? 0,
      project: null,
    },
  }
}

function safeProjectRoots({ codexHome, extraProjectRoots = [] }) {
  const projects = []
  const seen = new Set()
  const consider = raw => {
    if (!raw?.path || !fs.existsSync(raw.path)) return
    let real
    try { real = fs.realpathSync(raw.path) } catch { return }
    const rootHash = raw.rootHash && RAW_HASH_RE.test(raw.rootHash) ? raw.rootHash : projectRootHash(real)
    const key = rootHash || real
    if (seen.has(key)) return
    seen.add(key)
    projects.push({ path: real, rootHash })
  }
  for (const item of listRegisteredProjects(codexHome)) consider(item)
  for (const item of extraProjectRoots ?? []) {
    if (typeof item === 'string' && item.length > 0) consider({ path: item })
  }
  return projects
}

function projectExcludedBySettings(project, settings) {
  if (!settings || !Array.isArray(settings.excludedProjects)) return false
  if (settings.excludedProjects.includes(project.rootHash)) return true
  try {
    const rawHash = sha256Hex(fs.realpathSync(project.path))
    return settings.excludedProjects.includes(rawHash)
  } catch {
    return false
  }
}

function readLegacyRunEvents(filePath, base) {
  if (!fs.existsSync(filePath)) return { values: [], invalidLines: 0 }
  const { data } = readSafeBytes(filePath, { base })
  return parseJsonl(data)
}

export function readUxLegacyOrchestratorSource({
  codexHome = resolveCodexHome(),
  extraProjectRoots = [],
  settings = null,
} = {}) {
  const events = []
  const aggregates = []
  const rejectedByCode = {}
  let anomalies = 0
  let projectsScanned = 0
  let runsScanned = 0
  for (const project of safeProjectRoots({ codexHome, extraProjectRoots })) {
    if (projectExcludedBySettings(project, settings)) continue
    const projectKey = smartProjectKeyForRoot(project.rootHash)
    if (!projectKey) continue
    const runsDir = join(project.path, '.orchestrator', 'runs')
    if (!fs.existsSync(runsDir)) continue
    try {
      assertNoLinkChain(project.path, runsDir)
    } catch (error) {
      anomalies += 1
      bump(rejectedByCode, error?.code ?? 'UX_SOURCE_UNSAFE')
      continue
    }
    projectsScanned += 1
    let entries
    try {
      entries = fs.readdirSync(runsDir, { withFileTypes: true }).filter(entry => entry.isFile())
    } catch {
      anomalies += 1
      bump(rejectedByCode, 'UX_SOURCE_UNREADABLE')
      continue
    }
    const stateFiles = entries.filter(entry => UUID_JSON_RE.test(entry.name))
    const eventFiles = entries.filter(entry => UUID_EVENTS_RE.test(entry.name))
    const eventByRun = new Map()
    for (const entry of eventFiles) {
      const runId = entry.name.slice(0, -13)
      try {
        const parsed = readLegacyRunEvents(join(runsDir, entry.name), project.path)
        anomalies += parsed.invalidLines
        if (parsed.invalidLines) bump(rejectedByCode, 'UX_SOURCE_INVALID_JSON')
        eventByRun.set(runId, parsed.values)
      } catch (error) {
        anomalies += 1
        bump(rejectedByCode, error?.code ?? 'UX_SOURCE_UNREADABLE')
      }
    }
    for (const entry of stateFiles) {
      const runId = entry.name.slice(0, -5)
      let state
      try {
        const { data } = readSafeBytes(join(runsDir, entry.name), {
          base: project.path,
          maxBytes: MAX_JSON_BYTES,
        })
        state = JSON.parse(data.toString('utf8').replace(/^\uFEFF/, ''))
      } catch (error) {
        anomalies += 1
        bump(rejectedByCode, error?.code ?? 'UX_SOURCE_INVALID_JSON')
        continue
      }
      if (!state || state.run !== runId || !UUID_RE.test(runId)) {
        anomalies += 1
        bump(rejectedByCode, 'UX_SOURCE_INVALID_RUN')
        continue
      }
      runsScanned += 1
      const rawEvents = eventByRun.get(runId) ?? []
      const records = []
      for (const rawEvent of rawEvents) {
        if (!rawEvent || typeof rawEvent !== 'object' || Array.isArray(rawEvent)) {
          anomalies += 1
          bump(rejectedByCode, 'UX_SOURCE_INVALID_EVENT')
          continue
        }
        const type = rawEvent.type
        if (type !== 'help' && type !== 'reply') continue
        const at = toIso(rawEvent.at)
        const helpId = typeof rawEvent.helpId === 'string' ? rawEvent.helpId : null
        if (!at || !helpId || !HELP_RE.test(helpId)) {
          anomalies += 1
          bump(rejectedByCode, 'UX_SOURCE_INCOMPLETE_LEGACY_EVENT')
          continue
        }
        const record = {
          projectKey,
          runId,
          type,
          helpId,
          at,
          attempt: Number.isSafeInteger(rawEvent.attempt) && rawEvent.attempt > 0
            ? rawEvent.attempt : null,
          role: typeof rawEvent.role === 'string' ? rawEvent.role : null,
          model: typeof rawEvent.model === 'string' ? rawEvent.model : null,
          provider: typeof rawEvent.provider === 'string' ? rawEvent.provider : null,
          effort: typeof rawEvent.effort === 'string' ? rawEvent.effort : null,
          reason: rawEvent.reason ?? null,
          provenance: 'import',
        }
        if (type === 'reply') {
          const action = rawEvent.engineAction ?? rawEvent.action
          if (ASSISTANCE_ENGINE_ACTIONS.includes(action)) record.engineAction = action
        }
        records.push(record)
      }
      const migrated = migrateLegacyAssistance(records, { projectKey })
      anomalies += migrated.incomplete.length
      for (const item of migrated.incomplete) bump(rejectedByCode, item.code)
      events.push(...migrated.events)
      const structuredHelpCount = migrated.events
        .filter(item => item.type === 'help_requested').length
      const totalHelp = Number.isSafeInteger(state.help) && state.help > 0 ? state.help : 0
      const missingAggregateCount = Math.max(0, totalHelp - structuredHelpCount)
      if (missingAggregateCount > 0) {
        const at = toIso(state.startedAt)
        aggregates.push({
          schemaVersion: UX_SOURCE_SCHEMA_VERSION,
          projectKey,
          runId,
          aggregateId: legacyAggregateId(projectKey, runId, missingAggregateCount, at),
          count: missingAggregateCount,
          at,
          timeBasis: at ? 'legacy_run_start' : null,
        })
      }
    }
  }
  const normalizedAggregates = normalizeUxLegacyAggregates(aggregates)
  anomalies += normalizedAggregates.anomalies.invalid + normalizedAggregates.anomalies.duplicate
  return {
    schemaVersion: UX_SOURCE_SCHEMA_VERSION,
    projectsScanned,
    runsScanned,
    events,
    aggregates: normalizedAggregates.aggregates,
    anomalies,
    rejectedByCode,
  }
}

export function readUxSmartSource({ codexHome = resolveCodexHome() } = {}) {
  const paths = resolveSmartPaths(codexHome)
  if (!fs.existsSync(paths.eventsDir)) {
    return {
      schemaVersion: UX_SOURCE_SCHEMA_VERSION,
      exists: false,
      links: [],
      anomalies: 0,
    }
  }
  const links = []
  let anomalies = 0
  try {
    assertNoLinkChain(paths.codexHome, paths.eventsDir)
  } catch {
    return {
      schemaVersion: UX_SOURCE_SCHEMA_VERSION,
      exists: true,
      links: [],
      anomalies: 1,
    }
  }
  let projectDirs
  try {
    projectDirs = fs.readdirSync(paths.eventsDir, { withFileTypes: true })
  } catch {
    return {
      schemaVersion: UX_SOURCE_SCHEMA_VERSION,
      exists: true,
      links: [],
      anomalies: 1,
    }
  }
  for (const projectDir of projectDirs) {
    const projectKey = projectDir.name
    if (!projectDir.isDirectory() || !isId(projectKey)) continue
    const dirPath = join(paths.eventsDir, projectKey)
    if (fs.lstatSync(dirPath, { throwIfNoEntry: false })?.isSymbolicLink()) {
      anomalies += 1
      continue
    }
    let files
    try { files = fs.readdirSync(dirPath, { withFileTypes: true }) } catch { anomalies += 1; continue }
    for (const file of files) {
      if (!file.isFile() || !file.name.endsWith('.jsonl')) continue
      const filePath = join(dirPath, file.name)
      let events
      try {
        const { data } = readSafeBytes(filePath, { base: paths.codexHome })
        const parsed = parseJsonl(data)
        if (parsed.invalidLines > 0) {
          anomalies += parsed.invalidLines
          continue
        }
        validateSmartEventStream(parsed.values)
        events = parsed.values
      } catch {
        anomalies += 1
        continue
      }
      if (!events.length || events[0].type !== 'decided') continue
      const root = events[0]
      for (const event of events) {
        if (event.type !== 'worker_linked') continue
        links.push({
          schemaVersion: UX_SOURCE_SCHEMA_VERSION,
          projectKey,
          decisionId: event.decisionId,
          requestGroupId: event.requestGroupId,
          eventId: event.eventId,
          runRef: event.runRef,
          configVersion: root.configVersion,
          supervisorRef: root.supervisorRef,
          role: event.role,
          provider: event.route.provider,
          model: event.route.model,
          effort: event.route.effort,
          at: event.at,
          reviewId: event.reviewLink?.reviewId ?? null,
          reviewState: event.reviewLink?.state ?? null,
          reviewKind: event.reviewLink?.kind ?? null,
        })
      }
    }
  }
  links.sort((left, right) =>
    left.projectKey.localeCompare(right.projectKey)
    || left.at.localeCompare(right.at)
    || left.eventId.localeCompare(right.eventId))
  return {
    schemaVersion: UX_SOURCE_SCHEMA_VERSION,
    exists: true,
    links,
    anomalies,
  }
}

export function readAllUxSources({
  codexHome = resolveCodexHome(),
  projectRoot = null,
  extraProjectRoots = [],
  settings = null,
  includeSmart = null,
} = {}) {
  const startedAt = new Date().toISOString()
  const sourceErrors = {}
  let assistance = { exists: false, events: [], anomalies: 0, rejectedByCode: {} }
  try {
    assistance = readUxAssistanceSource({ codexHome, projectRoot })
  } catch (error) {
    assistance = { exists: false, events: [], anomalies: 0, rejectedByCode: {} }
    sourceErrors.assistance = error?.code ?? 'UX_SOURCE_ERROR'
  }
  let continuity = { exists: false, snapshots: [], segments: [], anomalies: 0 }
  try {
    continuity = readUxContinuitySource({ codexHome, projectRoot })
  } catch (error) {
    continuity = { exists: false, snapshots: [], segments: [], anomalies: 0 }
    sourceErrors.continuity = error?.code ?? 'UX_SOURCE_ERROR'
  }
  let legacy = { events: [], aggregates: [], anomalies: 0, rejectedByCode: {}, projectsScanned: 0, runsScanned: 0 }
  if (settings?.sources?.orchestrator !== false) {
    try {
      legacy = readUxLegacyOrchestratorSource({ codexHome, extraProjectRoots, settings })
    } catch (error) {
      sourceErrors.legacy = error?.code ?? 'UX_SOURCE_ERROR'
    }
  }
  let smart = { exists: false, links: [], anomalies: 0 }
  const smartRequested = includeSmart === true
    || (includeSmart === null && settings?.sources?.smart === true)
  if (smartRequested) {
    try {
      smart = readUxSmartSource({ codexHome })
    } catch (error) {
      sourceErrors.smart = error?.code ?? 'UX_SOURCE_ERROR'
    }
  }
  const eventsById = new Map()
  const events = []
  let conflicts = 0
  for (const event of [...assistance.events, ...legacy.events]) {
    const key = `${event.projectKey}|${event.eventId}`
    const fingerprint = canonicalJson(event)
    if (eventsById.has(key)) {
      if (eventsById.get(key) !== fingerprint) conflicts += 1
      continue
    }
    eventsById.set(key, fingerprint)
    events.push(event)
  }
  return {
    schemaVersion: UX_SOURCE_SCHEMA_VERSION,
    readAt: startedAt,
    assistance,
    continuity,
    legacy,
    smart,
    events,
    aggregates: legacy.aggregates,
    snapshots: continuity.snapshots,
    segments: continuity.segments,
    smartLinks: smart.links,
    anomalies: assistance.anomalies + legacy.anomalies + smart.anomalies + conflicts,
    rejectedByCode: {
      ...assistance.rejectedByCode,
      ...legacy.rejectedByCode,
    },
    sourceErrors,
  }
}
