// Dedicated SQLite store for UX assistance analytics (schema v1).
//
// The legacy analytics.db schema stays untouched. This database stores only
// normalized operational metadata, pseudonymous identifiers and aggregate
// counters. It never stores transcripts, prompts, paths or policy consents.

import fs from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

import { loadSettings, isTimestampDisabled } from '../settings.mjs'
import { resolveCodexHome, ensureDir0700 } from '../paths.mjs'
import {
  normalizeUxLegacyAggregates,
  readAllUxSources,
  UX_SOURCE_SCHEMA_VERSION,
} from '../sources/ux-sources.mjs'
import {
  normalizeAssistanceEvent,
} from '../../ux/assistance.mjs'
import {
  normalizeSupervisionSegment,
  validateContinuityEnvelope,
} from '../../ux/continuity.mjs'

export const UX_ANALYTICS_DB_VERSION = 1

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/
const TOKEN_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,255}$/
const UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
const ROUTE_PROVIDER_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const ROUTE_MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9_.:+-]{0,127}$/
const ROUTE_EFFORT_RE = /^[a-z][a-z0-9_-]{0,31}$/
const SMART_LINK_FIELDS = new Set([
  'schemaVersion', 'projectKey', 'decisionId', 'requestGroupId', 'eventId',
  'runRef', 'configVersion', 'supervisorRef', 'role', 'provider', 'model',
  'effort', 'at', 'reviewId', 'reviewState', 'reviewKind',
])

let sqlitePromise = null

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
  return rel === '' || (!isAbsolute(rel) && !/^\.\.(?:[\\/]|$)/.test(rel))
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

function assertHomeOutsideProject(home, projectRoot) {
  if (!projectRoot) return
  const project = nearestRealPath(projectRoot)
  const codexHome = nearestRealPath(home)
  if (isInside(project, codexHome)) {
    fail('UX_ANALYTICS_HOME_INSIDE_PROJECT',
      'Tenere il database UX in CODEX_HOME, fuori dal progetto')
  }
}

function assertNoLinkChain(home, target) {
  const stop = resolve(home)
  const resolvedTarget = resolve(target)
  if (!isInside(stop, resolvedTarget)) fail('UX_ANALYTICS_UNSAFE_PATH', 'Percorso UX non sicuro')
  const stopStat = fs.lstatSync(stop, { throwIfNoEntry: false })
  if (stopStat?.isSymbolicLink()) {
    fail('UX_ANALYTICS_UNSAFE_PATH', 'Collegamento non consentito nel database UX')
  }
  const rel = relative(stop, resolvedTarget)
  let cursor = stop
  for (const part of rel.split(/[\\/]+/).filter(Boolean)) {
    cursor = join(cursor, part)
    const stat = fs.lstatSync(cursor, { throwIfNoEntry: false })
    if (stat?.isSymbolicLink()) {
      fail('UX_ANALYTICS_UNSAFE_PATH', 'Collegamento non consentito nel database UX')
    }
    if (stat && !stat.isDirectory()) {
      fail('UX_ANALYTICS_UNSAFE_PATH', 'Directory analytics UX non valida')
    }
  }
}

function ensureUxDirectory(home, target) {
  const stop = resolve(home)
  const resolvedTarget = resolve(target)
  if (!isInside(stop, resolvedTarget)) fail('UX_ANALYTICS_UNSAFE_PATH', 'Percorso UX non sicuro')
  const stopStat = fs.lstatSync(stop, { throwIfNoEntry: false })
  if (stopStat?.isSymbolicLink()) {
    fail('UX_ANALYTICS_UNSAFE_PATH', 'Collegamento non consentito nel database UX')
  }
  const rel = relative(stop, resolvedTarget)
  let cursor = stop
  for (const part of rel.split(/[\\/]+/).filter(Boolean)) {
    cursor = join(cursor, part)
    const stat = fs.lstatSync(cursor, { throwIfNoEntry: false })
    if (stat?.isSymbolicLink()) {
      fail('UX_ANALYTICS_UNSAFE_PATH', 'Collegamento non consentito nel database UX')
    }
    if (!stat) fs.mkdirSync(cursor, { mode: 0o700 })
    else if (!stat.isDirectory()) {
      fail('UX_ANALYTICS_UNSAFE_PATH', 'Directory analytics UX non valida')
    }
  }
}

async function loadSqlite() {
  if (!sqlitePromise) sqlitePromise = import('node:sqlite')
  return sqlitePromise
}

export function resolveUxAnalyticsPaths(codexHome = resolveCodexHome()) {
  if (typeof codexHome !== 'string' || codexHome.trim() === '') {
    fail('UX_ANALYTICS_INVALID_PATH', 'CODEX_HOME non valido')
  }
  const home = resolve(codexHome)
  const analyticsDir = join(home, 'orchestrator', 'analytics', 'ux-v1')
  return {
    codexHome: home,
    analyticsDir,
    db: join(analyticsDir, 'ux-analytics.db'),
    lock: join(analyticsDir, '.lock'),
  }
}

const MIGRATION_V1 = `
  CREATE TABLE IF NOT EXISTS ux_schema_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ux_assistance_events (
    project_key TEXT NOT NULL,
    event_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    help_id TEXT,
    type TEXT NOT NULL,
    at TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    source TEXT NOT NULL,
    imported_at TEXT NOT NULL,
    PRIMARY KEY (project_key, event_id)
  );
  CREATE INDEX IF NOT EXISTS idx_ux_events_at ON ux_assistance_events(at);
  CREATE INDEX IF NOT EXISTS idx_ux_events_run ON ux_assistance_events(project_key, run_id);

  CREATE TABLE IF NOT EXISTS ux_legacy_aggregates (
    project_key TEXT NOT NULL,
    run_id TEXT NOT NULL,
    aggregate_id TEXT NOT NULL,
    count INTEGER NOT NULL,
    at TEXT,
    time_basis TEXT,
    payload_json TEXT NOT NULL,
    source TEXT NOT NULL,
    imported_at TEXT NOT NULL,
    PRIMARY KEY (project_key, run_id, aggregate_id)
  );

  CREATE TABLE IF NOT EXISTS ux_continuity_snapshots (
    project_key TEXT NOT NULL,
    snapshot_id TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    envelope_json TEXT NOT NULL,
    source TEXT NOT NULL,
    imported_at TEXT NOT NULL,
    PRIMARY KEY (project_key, snapshot_id)
  );

  CREATE TABLE IF NOT EXISTS ux_supervision_segments (
    project_key TEXT NOT NULL,
    segment_id TEXT NOT NULL,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    payload_json TEXT NOT NULL,
    source TEXT NOT NULL,
    imported_at TEXT NOT NULL,
    PRIMARY KEY (project_key, segment_id)
  );

  CREATE TABLE IF NOT EXISTS ux_smart_links (
    project_key TEXT NOT NULL,
    event_id TEXT NOT NULL,
    decision_id TEXT NOT NULL,
    request_group_id TEXT NOT NULL,
    run_ref TEXT NOT NULL,
    config_version TEXT NOT NULL,
    at TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    source TEXT NOT NULL,
    imported_at TEXT NOT NULL,
    PRIMARY KEY (project_key, event_id)
  );

  CREATE TABLE IF NOT EXISTS ux_exclusions (
    entity_type TEXT NOT NULL,
    entity_key TEXT NOT NULL,
    reason TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (entity_type, entity_key)
  );

  CREATE TABLE IF NOT EXISTS ux_tombstones (
    record_type TEXT NOT NULL,
    record_key TEXT NOT NULL,
    reason TEXT NOT NULL,
    deleted_at TEXT NOT NULL,
    PRIMARY KEY (record_type, record_key)
  );

  CREATE TABLE IF NOT EXISTS ux_sync_state (
    source TEXT PRIMARY KEY,
    last_sync_at TEXT NOT NULL,
    stats_json TEXT NOT NULL,
    error_code TEXT,
    updated_at TEXT NOT NULL
  );
`

function schemaVersion(db) {
  try {
    const table = db.prepare(
      "SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'ux_schema_meta'",
    ).get()
    if (!table) return 0
    const row = db.prepare("SELECT value FROM ux_schema_meta WHERE key = 'schema_version'").get()
    const parsed = Number(row?.value)
    return Number.isInteger(parsed) && parsed >= 0 ? parsed : 0
  } catch {
    return 0
  }
}

export function migrateUxDb(db) {
  const current = schemaVersion(db)
  if (current > UX_ANALYTICS_DB_VERSION) {
    fail('UX_ANALYTICS_SCHEMA_UNSUPPORTED', 'Versione schema analytics UX futura non supportata')
  }
  if (current === UX_ANALYTICS_DB_VERSION) return { from: current, to: current, migrated: false }
  db.exec('BEGIN IMMEDIATE;')
  try {
    db.exec(MIGRATION_V1)
    db.prepare(
      "INSERT INTO ux_schema_meta(key, value) VALUES ('schema_version', ?) " +
      'ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    ).run(String(UX_ANALYTICS_DB_VERSION))
    db.prepare(
      "INSERT INTO ux_schema_meta(key, value) VALUES ('kind', 'cxo-ux-analytics') " +
      'ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    ).run()
    db.exec('COMMIT;')
    return { from: current, to: UX_ANALYTICS_DB_VERSION, migrated: true }
  } catch (error) {
    try { db.exec('ROLLBACK;') } catch {}
    throw error
  }
}

export async function openUxAnalyticsDb(
  codexHome = resolveCodexHome(),
  { readOnly = false, projectRoot = null } = {},
) {
  const paths = resolveUxAnalyticsPaths(codexHome)
  assertHomeOutsideProject(paths.codexHome, projectRoot)
  if (!readOnly) {
    fs.mkdirSync(paths.codexHome, { recursive: true, mode: 0o700 })
    ensureUxDirectory(paths.codexHome, paths.analyticsDir)
    ensureDir0700(paths.analyticsDir)
  }
  assertNoLinkChain(paths.codexHome, paths.analyticsDir)
  const dbStat = fs.lstatSync(paths.db, { throwIfNoEntry: false })
  if (dbStat?.isSymbolicLink()) {
    fail('UX_ANALYTICS_UNSAFE_PATH', 'Database UX collegato non consentito')
  }
  if (dbStat && !dbStat.isFile()) {
    fail('UX_ANALYTICS_UNSAFE_PATH', 'Il percorso del database UX non è un file')
  }
  if (readOnly && !dbStat) fail('UX_ANALYTICS_DB_MISSING', 'Database analytics UX assente')
  const { DatabaseSync } = await loadSqlite()
  if (typeof DatabaseSync !== 'function') {
    fail('UX_ANALYTICS_SQLITE_UNAVAILABLE', 'node:sqlite non disponibile')
  }
  const db = readOnly
    ? new DatabaseSync(paths.db, { readOnly: true })
    : new DatabaseSync(paths.db)
  try {
    db.exec('PRAGMA busy_timeout = 5000;')
    if (!readOnly) {
      db.exec('PRAGMA journal_mode = WAL;')
      db.exec('PRAGMA foreign_keys = ON;')
      try { fs.chmodSync(paths.db, 0o600) } catch {}
      migrateUxDb(db)
    } else {
      const version = schemaVersion(db)
      if (version > UX_ANALYTICS_DB_VERSION) {
        fail('UX_ANALYTICS_SCHEMA_UNSUPPORTED', 'Versione schema analytics UX futura non supportata')
      }
    }
    return db
  } catch (error) {
    try { db.close() } catch {}
    throw error
  }
}

function excludedProjectKeys(settings) {
  if (!settings || !Array.isArray(settings.excludedProjects)) return []
  return settings.excludedProjects.filter(value => typeof value === 'string')
}

function projectKeyMatches(projectKey, candidate) {
  if (projectKey === candidate) return true
  if (typeof projectKey !== 'string' || typeof candidate !== 'string') return false
  if (/^project_[0-9a-f]{32}$/.test(projectKey) && /^[0-9a-f]{64}$/i.test(candidate)) {
    return candidate.slice(0, 32).toLowerCase() === projectKey.slice(8)
  }
  return false
}

function projectExcludedBySettings(projectKey, settings) {
  return excludedProjectKeys(settings).some(candidate => projectKeyMatches(projectKey, candidate))
}

function projectExcludedAtBySettings(projectKey, at, settings) {
  if (!at || !settings?.excludedProjectIntervals) return false
  const ts = Date.parse(at)
  if (!Number.isFinite(ts)) return false
  for (const [candidate, intervals] of Object.entries(settings.excludedProjectIntervals)) {
    if (!projectKeyMatches(projectKey, candidate) || !Array.isArray(intervals)) continue
    for (const interval of intervals) {
      const from = Date.parse(interval?.from)
      const until = interval?.until ? Date.parse(interval.until) : Infinity
      if (Number.isFinite(from) && ts >= from && ts <= until) return true
    }
  }
  return false
}

function recordAllowed(projectKey, at, settings) {
  if (projectExcludedBySettings(projectKey, settings)) return false
  if (at && projectExcludedAtBySettings(projectKey, at, settings)) return false
  if (at && isTimestampDisabled(at, settings)) return false
  return true
}

function isProjectExcluded(db, projectKey) {
  return Boolean(db.prepare(
    "SELECT 1 FROM ux_exclusions WHERE entity_type = 'project' AND entity_key = ?",
  ).get(projectKey))
}

function isRunExcluded(db, projectKey, runId) {
  return Boolean(db.prepare(
    "SELECT 1 FROM ux_exclusions WHERE entity_type = 'run' AND entity_key = ?",
  ).get(`${projectKey}|${runId}`))
}

function isTombstoned(db, recordType, recordKey) {
  return Boolean(db.prepare(
    'SELECT 1 FROM ux_tombstones WHERE record_type = ? AND record_key = ?',
  ).get(recordType, recordKey))
}

function emptyStats() {
  return { inserted: 0, updated: 0, duplicate: 0, conflict: 0, rejected: 0, skipped: 0 }
}

export function importUxAssistanceEvents(
  db,
  events,
  { source = 'assistance', importedAt = new Date().toISOString() } = {},
) {
  const stats = emptyStats()
  if (!Array.isArray(events)) return stats
  const select = db.prepare(
    'SELECT payload_json FROM ux_assistance_events WHERE project_key = ? AND event_id = ?',
  )
  const insert = db.prepare(`
    INSERT INTO ux_assistance_events(
      project_key, event_id, run_id, help_id, type, at, payload_json, source, imported_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  for (const raw of events) {
    let event
    try {
      event = normalizeAssistanceEvent(raw)
    } catch {
      stats.rejected += 1
      continue
    }
    if (isProjectExcluded(db, event.projectKey)
        || isRunExcluded(db, event.projectKey, event.runId)
        || isTombstoned(db, 'assistance', `${event.projectKey}|${event.eventId}`)) {
      stats.skipped += 1
      continue
    }
    const payload = canonicalJson(event)
    const existing = select.get(event.projectKey, event.eventId)
    if (existing) {
      if (existing.payload_json === payload) stats.duplicate += 1
      else stats.conflict += 1
      continue
    }
    insert.run(
      event.projectKey,
      event.eventId,
      event.runId,
      event.helpId,
      event.type,
      event.at,
      payload,
      source,
      importedAt,
    )
    stats.inserted += 1
  }
  return stats
}

export function importUxLegacyAggregates(
  db,
  rawAggregates,
  { source = 'legacy', importedAt = new Date().toISOString() } = {},
) {
  const stats = { ...emptyStats(), anomalies: { invalid: 0, duplicate: 0 } }
  const normalized = Array.isArray(rawAggregates) && rawAggregates.every(item =>
    item?.aggregateId && item?.timeBasis !== undefined && item?.schemaVersion === UX_SOURCE_SCHEMA_VERSION)
    ? { aggregates: rawAggregates, anomalies: { invalid: 0, duplicate: 0 } }
    : normalizeUxLegacyAggregates(rawAggregates)
  stats.anomalies = normalized.anomalies
  const select = db.prepare(
    'SELECT payload_json FROM ux_legacy_aggregates WHERE project_key = ? AND run_id = ? AND aggregate_id = ?',
  )
  const insert = db.prepare(`
    INSERT INTO ux_legacy_aggregates(
      project_key, run_id, aggregate_id, count, at, time_basis, payload_json, source, imported_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  for (const item of normalized.aggregates) {
    if (isProjectExcluded(db, item.projectKey)
        || isRunExcluded(db, item.projectKey, item.runId)
        || isTombstoned(db, 'aggregate', `${item.projectKey}|${item.runId}|${item.aggregateId}`)) {
      stats.skipped += 1
      continue
    }
    const payload = canonicalJson(item)
    const existing = select.get(item.projectKey, item.runId, item.aggregateId)
    if (existing) {
      if (existing.payload_json === payload) stats.duplicate += 1
      else stats.conflict += 1
      continue
    }
    insert.run(
      item.projectKey,
      item.runId,
      item.aggregateId,
      item.count,
      item.at,
      item.timeBasis,
      payload,
      source,
      importedAt,
    )
    stats.inserted += 1
  }
  return stats
}

export function importUxContinuityData(
  db,
  { snapshots = [], segments = [] } = {},
  { source = 'continuity', importedAt = new Date().toISOString() } = {},
) {
  const stats = { snapshots: emptyStats(), segments: emptyStats() }
  const selectSnapshot = db.prepare(
    'SELECT updated_at, envelope_json FROM ux_continuity_snapshots WHERE project_key = ? AND snapshot_id = ?',
  )
  const upsertSnapshot = db.prepare(`
    INSERT INTO ux_continuity_snapshots(
      project_key, snapshot_id, updated_at, envelope_json, source, imported_at
    ) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(project_key, snapshot_id) DO UPDATE SET
      updated_at = excluded.updated_at,
      envelope_json = excluded.envelope_json,
      source = excluded.source,
      imported_at = excluded.imported_at
  `)
  for (const raw of Array.isArray(snapshots) ? snapshots : []) {
    let envelope
    try {
      envelope = validateContinuityEnvelope(raw)
    } catch {
      stats.snapshots.rejected += 1
      continue
    }
    const snapshot = envelope.snapshot
    if (!snapshot) {
      stats.snapshots.skipped += 1
      continue
    }
    if (isProjectExcluded(db, snapshot.projectKey)
        || isTombstoned(db, 'snapshot', `${snapshot.projectKey}|${snapshot.snapshotId}`)) {
      stats.snapshots.skipped += 1
      continue
    }
    const payload = canonicalJson(envelope)
    const existing = selectSnapshot.get(snapshot.projectKey, snapshot.snapshotId)
    if (existing) {
      if (existing.envelope_json === payload) {
        stats.snapshots.duplicate += 1
      } else if (existing.updated_at <= envelope.updatedAt) {
        upsertSnapshot.run(
          snapshot.projectKey,
          snapshot.snapshotId,
          envelope.updatedAt,
          payload,
          source,
          importedAt,
        )
        stats.snapshots.updated += 1
      } else {
        stats.snapshots.conflict += 1
      }
      continue
    }
    upsertSnapshot.run(
      snapshot.projectKey,
      snapshot.snapshotId,
      envelope.updatedAt,
      payload,
      source,
      importedAt,
    )
    stats.snapshots.inserted += 1
  }
  const selectSegment = db.prepare(
    'SELECT payload_json FROM ux_supervision_segments WHERE project_key = ? AND segment_id = ?',
  )
  const upsertSegment = db.prepare(`
    INSERT INTO ux_supervision_segments(
      project_key, segment_id, started_at, ended_at, payload_json, source, imported_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(project_key, segment_id) DO UPDATE SET
      started_at = excluded.started_at,
      ended_at = excluded.ended_at,
      payload_json = excluded.payload_json,
      source = excluded.source,
      imported_at = excluded.imported_at
  `)
  for (const raw of Array.isArray(segments) ? segments : []) {
    let segment
    try {
      segment = normalizeSupervisionSegment(raw)
    } catch {
      stats.segments.rejected += 1
      continue
    }
    if (isProjectExcluded(db, segment.projectKey)
        || isTombstoned(db, 'segment', `${segment.projectKey}|${segment.segmentId}`)) {
      stats.segments.skipped += 1
      continue
    }
    const payload = canonicalJson(segment)
    const existing = selectSegment.get(segment.projectKey, segment.segmentId)
    if (existing) {
      if (existing.payload_json === payload) stats.segments.duplicate += 1
      else {
        upsertSegment.run(
          segment.projectKey,
          segment.segmentId,
          segment.startedAt,
          segment.endedAt,
          payload,
          source,
          importedAt,
        )
        stats.segments.updated += 1
      }
      continue
    }
    upsertSegment.run(
      segment.projectKey,
      segment.segmentId,
      segment.startedAt,
      segment.endedAt,
      payload,
      source,
      importedAt,
    )
    stats.segments.inserted += 1
  }
  return stats
}

function normalizeSmartLink(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  for (const key of Object.keys(raw)) {
    if (!SMART_LINK_FIELDS.has(key)) return null
  }
  if (raw.schemaVersion !== UX_SOURCE_SCHEMA_VERSION
      || typeof raw.projectKey !== 'string' || !ID_RE.test(raw.projectKey)
      || typeof raw.decisionId !== 'string' || !ID_RE.test(raw.decisionId)
      || typeof raw.requestGroupId !== 'string' || !ID_RE.test(raw.requestGroupId)
      || typeof raw.eventId !== 'string' || !ID_RE.test(raw.eventId)
      || typeof raw.runRef !== 'string' || !ID_RE.test(raw.runRef)
      || typeof raw.configVersion !== 'string' || !TOKEN_RE.test(raw.configVersion)
      || typeof raw.supervisorRef !== 'string' || !ID_RE.test(raw.supervisorRef)
      || typeof raw.role !== 'string' || !ID_RE.test(raw.role)
      || typeof raw.provider !== 'string' || !ROUTE_PROVIDER_RE.test(raw.provider)
      || typeof raw.model !== 'string' || !ROUTE_MODEL_RE.test(raw.model)
      || typeof raw.effort !== 'string' || !ROUTE_EFFORT_RE.test(raw.effort)
      || typeof raw.at !== 'string' || !UTC_RE.test(raw.at)
      || !Number.isFinite(Date.parse(raw.at))) return null
  for (const field of ['reviewId', 'reviewState', 'reviewKind']) {
    if (raw[field] !== null && raw[field] !== undefined
        && (typeof raw[field] !== 'string' || !ID_RE.test(raw[field]))) return null
  }
  return {
    schemaVersion: UX_SOURCE_SCHEMA_VERSION,
    projectKey: raw.projectKey,
    decisionId: raw.decisionId,
    requestGroupId: raw.requestGroupId,
    eventId: raw.eventId,
    runRef: raw.runRef,
    configVersion: raw.configVersion,
    supervisorRef: raw.supervisorRef,
    role: raw.role,
    provider: raw.provider,
    model: raw.model,
    effort: raw.effort,
    at: raw.at,
    reviewId: raw.reviewId ?? null,
    reviewState: raw.reviewState ?? null,
    reviewKind: raw.reviewKind ?? null,
  }
}

export function importUxSmartLinks(
  db,
  links,
  { source = 'smart', importedAt = new Date().toISOString() } = {},
) {
  const stats = emptyStats()
  if (!Array.isArray(links)) return stats
  const select = db.prepare(
    'SELECT payload_json FROM ux_smart_links WHERE project_key = ? AND event_id = ?',
  )
  const insert = db.prepare(`
    INSERT INTO ux_smart_links(
      project_key, event_id, decision_id, request_group_id, run_ref,
      config_version, at, payload_json, source, imported_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  for (const raw of links) {
    const link = normalizeSmartLink(raw)
    if (!link) {
      stats.rejected += 1
      continue
    }
    if (isProjectExcluded(db, link.projectKey)
        || isRunExcluded(db, link.projectKey, link.runRef)
        || isTombstoned(db, 'smart', `${link.projectKey}|${link.eventId}`)) {
      stats.skipped += 1
      continue
    }
    const payload = canonicalJson(link)
    const existing = select.get(link.projectKey, link.eventId)
    if (existing) {
      if (existing.payload_json === payload) stats.duplicate += 1
      else stats.conflict += 1
      continue
    }
    insert.run(
      link.projectKey,
      link.eventId,
      link.decisionId,
      link.requestGroupId,
      link.runRef,
      link.configVersion,
      link.at,
      payload,
      source,
      importedAt,
    )
    stats.inserted += 1
  }
  return stats
}

function updateSyncState(db, source, at, stats, errorCode = null) {
  db.prepare(`
    INSERT INTO ux_sync_state(source, last_sync_at, stats_json, error_code, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(source) DO UPDATE SET
      last_sync_at = excluded.last_sync_at,
      stats_json = excluded.stats_json,
      error_code = excluded.error_code,
      updated_at = excluded.updated_at
  `).run(source, at, JSON.stringify(stats), errorCode, at)
}

function filterEventsForSettings(events, settings) {
  const allowed = []
  let skipped = 0
  for (const event of events) {
    if (!recordAllowed(event.projectKey, event.at, settings)) skipped += 1
    else allowed.push(event)
  }
  return { allowed, skipped }
}

function filterAggregatesForSettings(aggregates, settings) {
  const allowed = []
  let skipped = 0
  for (const item of aggregates) {
    if (item.at && !recordAllowed(item.projectKey, item.at, settings)) skipped += 1
    else if (projectExcludedBySettings(item.projectKey, settings)) skipped += 1
    else allowed.push(item)
  }
  return { allowed, skipped }
}

function filterSnapshotsForSettings(snapshots, settings) {
  const allowed = []
  let skipped = 0
  for (const envelope of snapshots) {
    const snapshot = envelope?.snapshot
    if (!snapshot || !recordAllowed(snapshot.projectKey, snapshot.createdAt, settings)) skipped += 1
    else allowed.push(envelope)
  }
  return { allowed, skipped }
}

function filterSegmentsForSettings(segments, settings) {
  const allowed = []
  let skipped = 0
  for (const segment of segments) {
    if (!recordAllowed(segment.projectKey, segment.startedAt, settings)) skipped += 1
    else allowed.push(segment)
  }
  return { allowed, skipped }
}

function filterLinksForSettings(links, settings) {
  const allowed = []
  let skipped = 0
  for (const link of links) {
    if (!recordAllowed(link.projectKey, link.at, settings)) skipped += 1
    else allowed.push(link)
  }
  return { allowed, skipped }
}

export async function syncUxAnalytics({
  codexHome = resolveCodexHome(),
  projectRoot = null,
  extraProjectRoots = [],
  includeSmart = null,
  now = null,
} = {}) {
  const settings = loadSettings(codexHome)
  const syncedAt = now ? new Date(now).toISOString() : new Date().toISOString()
  if (!Number.isFinite(Date.parse(syncedAt))) {
    fail('UX_ANALYTICS_INVALID_TIME', 'Istante sincronizzazione non valido')
  }
  if (!settings.enabled || settings.syncPaused || settings.sources?.orchestrator === false) {
    return {
      schemaVersion: UX_ANALYTICS_DB_VERSION,
      skipped: true,
      reason: !settings.enabled ? 'telemetry_disabled'
        : settings.syncPaused ? 'sync_paused' : 'source_disabled',
      syncedAt,
      sources: {},
    }
  }
  const sourceData = readAllUxSources({
    codexHome,
    projectRoot,
    extraProjectRoots,
    settings,
    includeSmart,
  })
  const events = filterEventsForSettings(sourceData.events, settings)
  const aggregates = filterAggregatesForSettings(sourceData.aggregates, settings)
  const snapshots = filterSnapshotsForSettings(sourceData.snapshots, settings)
  const segments = filterSegmentsForSettings(sourceData.segments, settings)
  const smartLinks = filterLinksForSettings(sourceData.smartLinks, settings)
  const db = await openUxAnalyticsDb(codexHome, { projectRoot })
  try {
    db.exec('BEGIN IMMEDIATE;')
    let stats
    try {
      const assistanceStats = importUxAssistanceEvents(db, events.allowed, {
        source: 'assistance',
        importedAt: syncedAt,
      })
      assistanceStats.skipped += events.skipped
      const legacyStats = importUxLegacyAggregates(db, aggregates.allowed, {
        source: 'legacy',
        importedAt: syncedAt,
      })
      legacyStats.skipped += aggregates.skipped
      const continuityStats = importUxContinuityData(
        db,
        { snapshots: snapshots.allowed, segments: segments.allowed },
        { source: 'continuity', importedAt: syncedAt },
      )
      continuityStats.snapshots.skipped += snapshots.skipped
      continuityStats.segments.skipped += segments.skipped
      const smartStats = importUxSmartLinks(db, smartLinks.allowed, {
        source: 'smart',
        importedAt: syncedAt,
      })
      smartStats.skipped += smartLinks.skipped
      stats = {
        schemaVersion: UX_ANALYTICS_DB_VERSION,
        assistance: assistanceStats,
        legacy: legacyStats,
        continuity: continuityStats,
        smart: smartStats,
        anomalies: sourceData.anomalies,
        sourceErrors: sourceData.sourceErrors,
      }
      updateSyncState(db, 'all', syncedAt, stats, null)
      updateSyncState(db, 'assistance', syncedAt, assistanceStats,
        sourceData.sourceErrors.assistance ?? null)
      updateSyncState(db, 'continuity', syncedAt, continuityStats,
        sourceData.sourceErrors.continuity ?? null)
      updateSyncState(db, 'legacy', syncedAt, legacyStats,
        sourceData.sourceErrors.legacy ?? null)
      updateSyncState(db, 'smart', syncedAt, smartStats,
        sourceData.sourceErrors.smart ?? null)
      db.exec('COMMIT;')
    } catch (error) {
      try { db.exec('ROLLBACK;') } catch {}
      updateSyncState(db, 'all', syncedAt, { error: true }, error?.code ?? 'UX_SYNC_FAILED')
      throw error
    }
    return {
      schemaVersion: UX_ANALYTICS_DB_VERSION,
      skipped: false,
      syncedAt,
      ...stats,
    }
  } finally {
    db.close()
  }
}

export function loadUxAnalyticsData(db) {
  const excludedProjects = new Set(db.prepare(
    "SELECT entity_key FROM ux_exclusions WHERE entity_type = 'project'",
  ).all().map(row => row.entity_key))
  const excludedRuns = new Set(db.prepare(
    "SELECT entity_key FROM ux_exclusions WHERE entity_type = 'run'",
  ).all().map(row => row.entity_key))
  const tombstones = new Set(db.prepare(
    'SELECT record_type, record_key FROM ux_tombstones',
  ).all().map(row => `${row.record_type}|${row.record_key}`))

  const events = []
  for (const row of db.prepare(`
    SELECT project_key, event_id, run_id, payload_json
    FROM ux_assistance_events ORDER BY project_key, at, event_id
  `).all()) {
    if (excludedProjects.has(row.project_key)
        || excludedRuns.has(`${row.project_key}|${row.run_id}`)
        || tombstones.has(`assistance|${row.project_key}|${row.event_id}`)) continue
    try { events.push(JSON.parse(row.payload_json)) } catch {}
  }

  const legacyAggregates = []
  for (const row of db.prepare(`
    SELECT project_key, run_id, aggregate_id, payload_json
    FROM ux_legacy_aggregates ORDER BY project_key, run_id, aggregate_id
  `).all()) {
    if (excludedProjects.has(row.project_key)
        || excludedRuns.has(`${row.project_key}|${row.run_id}`)
        || tombstones.has(`aggregate|${row.project_key}|${row.run_id}|${row.aggregate_id}`)) continue
    try { legacyAggregates.push(JSON.parse(row.payload_json)) } catch {}
  }

  const continuitySnapshots = []
  for (const row of db.prepare(`
    SELECT project_key, snapshot_id, envelope_json
    FROM ux_continuity_snapshots ORDER BY project_key, snapshot_id
  `).all()) {
    if (excludedProjects.has(row.project_key)
        || tombstones.has(`snapshot|${row.project_key}|${row.snapshot_id}`)) continue
    try {
      const envelope = JSON.parse(row.envelope_json)
      if (envelope?.snapshot && Array.isArray(envelope.snapshot.runs)) {
        envelope.snapshot.runs = envelope.snapshot.runs.filter(run =>
          !excludedRuns.has(`${row.project_key}|${run.runId}`))
      }
      continuitySnapshots.push(envelope)
    } catch {}
  }

  const segments = []
  for (const row of db.prepare(`
    SELECT project_key, segment_id, payload_json
    FROM ux_supervision_segments ORDER BY project_key, started_at, segment_id
  `).all()) {
    if (excludedProjects.has(row.project_key)
        || tombstones.has(`segment|${row.project_key}|${row.segment_id}`)) continue
    try { segments.push(JSON.parse(row.payload_json)) } catch {}
  }

  const smartLinks = []
  for (const row of db.prepare(`
    SELECT project_key, event_id, run_ref, payload_json
    FROM ux_smart_links ORDER BY project_key, at, event_id
  `).all()) {
    if (excludedProjects.has(row.project_key)
        || excludedRuns.has(`${row.project_key}|${row.run_ref}`)
        || tombstones.has(`smart|${row.project_key}|${row.event_id}`)) continue
    try { smartLinks.push(JSON.parse(row.payload_json)) } catch {}
  }

  const syncState = db.prepare(`
    SELECT source, last_sync_at, stats_json, error_code, updated_at
    FROM ux_sync_state ORDER BY source
  `).all().map(row => {
    let stats = null
    try { stats = JSON.parse(row.stats_json) } catch {}
    return {
      source: row.source,
      lastSyncAt: row.last_sync_at,
      stats,
      errorCode: row.error_code,
      updatedAt: row.updated_at,
    }
  })
  return {
    schemaVersion: UX_ANALYTICS_DB_VERSION,
    events,
    legacyAggregates,
    continuitySnapshots,
    segments,
    smartLinks,
    syncState,
    exclusions: {
      projects: [...excludedProjects].sort(),
      runs: [...excludedRuns].sort(),
    },
  }
}

function recordTombstones(db, rows, reason, deletedAt) {
  const insert = db.prepare(`
    INSERT INTO ux_tombstones(record_type, record_key, reason, deleted_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(record_type, record_key) DO UPDATE SET
      reason = excluded.reason,
      deleted_at = excluded.deleted_at
  `)
  for (const row of rows) {
    insert.run(row.recordType, row.recordKey, reason, deletedAt)
  }
}

export function excludeUxProject(
  db,
  projectKey,
  { reason = 'excluded', nowIso = new Date().toISOString() } = {},
) {
  if (typeof projectKey !== 'string' || !ID_RE.test(projectKey)) {
    fail('UX_ANALYTICS_INVALID_FILTER', 'projectKey non valido')
  }
  db.exec('BEGIN IMMEDIATE;')
  try {
    db.prepare(`
      INSERT INTO ux_exclusions(entity_type, entity_key, reason, created_at)
      VALUES ('project', ?, ?, ?)
      ON CONFLICT(entity_type, entity_key) DO UPDATE SET
        reason = excluded.reason,
        created_at = excluded.created_at
    `).run(projectKey, reason, nowIso)
    const deleted = {
      events: db.prepare('DELETE FROM ux_assistance_events WHERE project_key = ?').run(projectKey).changes,
      aggregates: db.prepare('DELETE FROM ux_legacy_aggregates WHERE project_key = ?').run(projectKey).changes,
      snapshots: db.prepare('DELETE FROM ux_continuity_snapshots WHERE project_key = ?').run(projectKey).changes,
      segments: db.prepare('DELETE FROM ux_supervision_segments WHERE project_key = ?').run(projectKey).changes,
      smartLinks: db.prepare('DELETE FROM ux_smart_links WHERE project_key = ?').run(projectKey).changes,
    }
    db.exec('COMMIT;')
    return { excluded: projectKey, deleted }
  } catch (error) {
    try { db.exec('ROLLBACK;') } catch {}
    throw error
  }
}

export function clearUxProjectExclusion(db, projectKey) {
  return {
    cleared: db.prepare(
      "DELETE FROM ux_exclusions WHERE entity_type = 'project' AND entity_key = ?",
    ).run(projectKey).changes,
  }
}

export function deleteUxAnalyticsData(
  db,
  {
    projectKey = null,
    runId = null,
    beforeIso = null,
    all = false,
    reason = 'deleted',
    nowIso = new Date().toISOString(),
  } = {},
) {
  if (projectKey !== null && (typeof projectKey !== 'string' || !ID_RE.test(projectKey))) {
    fail('UX_ANALYTICS_INVALID_FILTER', 'projectKey non valido')
  }
  if (runId !== null && (typeof runId !== 'string' || !ID_RE.test(runId) || projectKey === null)) {
    fail('UX_ANALYTICS_INVALID_FILTER', 'runId richiede projectKey valido')
  }
  let cutoff = null
  if (beforeIso !== null) {
    const parsed = Date.parse(beforeIso)
    if (!Number.isFinite(parsed)) fail('UX_ANALYTICS_INVALID_FILTER', 'beforeIso non valido')
    cutoff = new Date(parsed).toISOString()
  }
  if (!all && projectKey === null && cutoff === null) {
    fail('UX_ANALYTICS_INVALID_FILTER', 'Specificare un filtro di cancellazione')
  }
  if (projectKey !== null && runId === null && cutoff === null) {
    return excludeUxProject(db, projectKey, { reason, nowIso })
  }
  const deleted = { events: 0, aggregates: 0, snapshots: 0, segments: 0, smartLinks: 0 }
  db.exec('BEGIN IMMEDIATE;')
  try {
    if (runId !== null) {
      db.prepare(`
        INSERT INTO ux_exclusions(entity_type, entity_key, reason, created_at)
        VALUES ('run', ?, ?, ?)
        ON CONFLICT(entity_type, entity_key) DO UPDATE SET
          reason = excluded.reason, created_at = excluded.created_at
      `).run(`${projectKey}|${runId}`, reason, nowIso)
    }
    const selectEvents = db.prepare(`
      SELECT project_key, event_id FROM ux_assistance_events
      WHERE (? IS NULL OR project_key = ?)
        AND (? IS NULL OR run_id = ?)
        AND (? IS NULL OR at < ?)
    `)
    const delEvent = db.prepare('DELETE FROM ux_assistance_events WHERE project_key = ? AND event_id = ?')
    for (const row of selectEvents.all(projectKey, projectKey, runId, runId, cutoff, cutoff)) {
      delEvent.run(row.project_key, row.event_id)
      recordTombstones(db, [{
        recordType: 'assistance',
        recordKey: `${row.project_key}|${row.event_id}`,
      }], reason, nowIso)
      deleted.events += 1
    }
    const selectAggregates = db.prepare(`
      SELECT project_key, run_id, aggregate_id FROM ux_legacy_aggregates
      WHERE (? IS NULL OR project_key = ?)
        AND (? IS NULL OR run_id = ?)
        AND (? IS NULL OR (at IS NOT NULL AND at < ?))
    `)
    const delAggregate = db.prepare(
      'DELETE FROM ux_legacy_aggregates WHERE project_key = ? AND run_id = ? AND aggregate_id = ?',
    )
    for (const row of selectAggregates.all(projectKey, projectKey, runId, runId, cutoff, cutoff)) {
      delAggregate.run(row.project_key, row.run_id, row.aggregate_id)
      recordTombstones(db, [{
        recordType: 'aggregate',
        recordKey: `${row.project_key}|${row.run_id}|${row.aggregate_id}`,
      }], reason, nowIso)
      deleted.aggregates += 1
    }
    if (runId === null) {
      const selectSnapshots = db.prepare(`
        SELECT project_key, snapshot_id FROM ux_continuity_snapshots
        WHERE (? IS NULL OR project_key = ?)
          AND (? IS NULL OR updated_at < ?)
      `)
      const delSnapshot = db.prepare(
        'DELETE FROM ux_continuity_snapshots WHERE project_key = ? AND snapshot_id = ?',
      )
      for (const row of selectSnapshots.all(projectKey, projectKey, cutoff, cutoff)) {
        delSnapshot.run(row.project_key, row.snapshot_id)
        recordTombstones(db, [{
          recordType: 'snapshot',
          recordKey: `${row.project_key}|${row.snapshot_id}`,
        }], reason, nowIso)
        deleted.snapshots += 1
      }
      const selectSegments = db.prepare(`
        SELECT project_key, segment_id FROM ux_supervision_segments
        WHERE (? IS NULL OR project_key = ?)
          AND (? IS NULL OR started_at < ?)
      `)
      const delSegment = db.prepare(
        'DELETE FROM ux_supervision_segments WHERE project_key = ? AND segment_id = ?',
      )
      for (const row of selectSegments.all(projectKey, projectKey, cutoff, cutoff)) {
        delSegment.run(row.project_key, row.segment_id)
        recordTombstones(db, [{
          recordType: 'segment',
          recordKey: `${row.project_key}|${row.segment_id}`,
        }], reason, nowIso)
        deleted.segments += 1
      }
    }
    const selectSmart = db.prepare(`
      SELECT project_key, event_id FROM ux_smart_links
      WHERE (? IS NULL OR project_key = ?)
        AND (? IS NULL OR run_ref = ?)
        AND (? IS NULL OR at < ?)
    `)
    const delSmart = db.prepare('DELETE FROM ux_smart_links WHERE project_key = ? AND event_id = ?')
    for (const row of selectSmart.all(projectKey, projectKey, runId, runId, cutoff, cutoff)) {
      delSmart.run(row.project_key, row.event_id)
      recordTombstones(db, [{
        recordType: 'smart',
        recordKey: `${row.project_key}|${row.event_id}`,
      }], reason, nowIso)
      deleted.smartLinks += 1
    }
    db.exec('COMMIT;')
    return { deleted, filters: { projectKey, runId, beforeIso: cutoff, all } }
  } catch (error) {
    try { db.exec('ROLLBACK;') } catch {}
    throw error
  }
}

export function getUxAnalyticsDbSummary(db) {
  const count = table => db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get().c
  return {
    schemaVersion: schemaVersion(db),
    events: count('ux_assistance_events'),
    legacyAggregates: count('ux_legacy_aggregates'),
    snapshots: count('ux_continuity_snapshots'),
    segments: count('ux_supervision_segments'),
    smartLinks: count('ux_smart_links'),
    exclusions: count('ux_exclusions'),
    tombstones: count('ux_tombstones'),
  }
}
