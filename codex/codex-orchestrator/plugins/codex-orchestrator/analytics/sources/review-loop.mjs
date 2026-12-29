import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import {
  listHistoricalReviewCampaigns as listCampaigns,
  migrateHistoricalReviewEvent as migrateEvent,
  nextHistoricalReviewState as nextState,
} from '../catalog.mjs'
import { projectRootHash, resolveAnalyticsPaths, sha256Hex } from '../paths.mjs'
import { getSourceCutoff, isExcluded } from '../storage/db.mjs'
import { isProjectExcludedAt, isTimestampDisabled, loadSettings } from '../settings.mjs'

const reasons = new Set([
  'verified', 'duplicate', 'invalid', 'out_of_scope', 'diagnosis_required',
  'stalled_stop', 'promotion_not_authorized', 'routes_exhausted', 'architectural_diagnosis_required',
  'round_limit', 'fix_pass_limit', 'finding_attempt_limit', 'one_attempt_per_pass',
  'non_blocking_finding', 'review_loop_disabled', 'auto_fix_disabled', 'audit_read_only',
  'recorded_route_unavailable', 'first_seen_base', 'never_fixed_base', 'introduced_base',
  'new_evidence_base', 'same_test_failed', 'decision_reused', 'h1h2_already_promoted',
  'same_level_alternative', 'architectural_alternative', 'base_route', 'explicit_request',
  'demonstrated_difficulty', 'unresolved_same_finding', 'time_budget_exhausted',
  'worker_start_limit', 'monetary_budget_unverifiable', 'insufficient_budget', 'unknown_cost',
  'unknown_usage', 'version_changed', 'invalid_report', 'missing_coverage', 'missing_proof',
  'conflict', 'user_stop', 'budget', 'cancelled', 'review_retry_limit', 'max_rounds',
])
const reasonCode = reason => reasons.has(reason) ? reason : 'other'
const runFields = ['runId', 'reviewRunId', 'sourceRunId']
const key = (scope, kind, value) => sha256Hex([scope, kind, value])

// Il contratto consente identificativi scelti dall'utente anche per prove,
// motivazioni e versioni. Non copiare il JSON del registro nella proiezione.
function projectEvent(raw, campaignId, rootHash) {
  const id = (kind, value) => key(campaignId, kind, value)
  const event = { campaignId, eventId: campaignId + '-E' + raw.campaignRev, at: new Date(raw.at).toISOString() }
  for (const field of ['schemaVersion', 'campaignRev', 'type', 'phase', 'round', 'fixPass', 'outcome',
    'severity', 'classification', 'passed', 'resumeState', 'audit', 'settings', 'usage', 'estimate']) {
    if (Object.hasOwn(raw, field)) event[field] = raw[field]
  }
  for (const field of ['unitId', 'criterionId', 'findingId', 'fixAttemptId', 'proofRef', 'reservationId', 'cellId']) {
    if (raw[field]) event[field] = id(field, raw[field])
  }
  for (const field of ['version', 'reviewedVersion', 'beforeVersion', 'firstSeenVersion', 'detectableVersion']) {
    if (raw[field]) event[field] = id('version', raw[field])
  }
  for (const field of runFields) if (raw[field]) event[field] = key(rootHash, 'run', raw[field])
  if (raw.relatedId) event.relatedId = id('findingId', raw.relatedId)
  if (raw.findingIds) event.findingIds = raw.findingIds.map(v => id('findingId', v))
  if (raw.criterionIds) event.criterionIds = raw.criterionIds.map(v => id('criterionId', v))
  if (raw.reason) event.reason = reasonCode(raw.reason)
  if (raw.decision) event.decision = { ...raw.decision, reason: reasonCode(raw.decision.reason) }
  if (raw.route) event.route = { level: raw.route.level }
  if (raw.coverage) event.coverage = raw.coverage.map(cell => ({
    cellId: id('cellId', cell.cellId), status: cell.status,
    ...(cell.proofRef ? { proofRef: id('proofRef', cell.proofRef) } : {}),
  }))
  return event
}

function denied(settings, rootHash, at) {
  return isTimestampDisabled(at, settings) || isProjectExcludedAt(rootHash, at, settings)
    || isTimestampDisabled(at, { disabledIntervals: settings.orchestratorDisabledIntervals })
    || (settings.retentionDays > 0 && Date.parse(at) < Date.now() - settings.retentionDays * 86400000)
}

// listCampaigns convalida ciascuna directory privata. Ricontrollare il file
// effettivamente aperto prima di leggerlo, senza seguire riferimenti del report.
function readLog(file) {
  const info = fs.lstatSync(file)
  if (!info.isFile() || info.nlink !== 1 || (process.platform !== 'win32' && info.mode & 0o077)) throw Error('unsafe')
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0))
  try {
    const actual = fs.fstatSync(fd)
    if (actual.ino !== info.ino || actual.dev !== info.dev || actual.nlink !== 1) throw Error('unsafe')
    return fs.readFileSync(fd)
  } finally { fs.closeSync(fd) }
}

function orderedEvents(data, campaignId) {
  const end = data.lastIndexOf(10) + 1
  const lines = data.subarray(0, end).toString('utf8').split('\n')
  lines.pop()
  const byRev = new Map(), commands = new Set()
  for (const line of lines) {
    const event = migrateEvent(JSON.parse(line))
    if (event.campaignId !== campaignId) throw Error('conflict')
    const seen = byRev.get(event.campaignRev)
    if (seen && isDeepStrictEqual(seen, event)) continue
    if (seen || commands.has(event.commandId)) throw Error('conflict')
    commands.add(event.commandId)
    byRev.set(event.campaignRev, event)
  }
  let quality = end === data.length ? 'complete' : 'partial'
  const events = []
  const snapshot = { campaignId, campaignRev: 0, state: 'draft', round: 0, fixPass: 0 }
  for (const event of [...byRev.values()].sort((a, b) => a.campaignRev - b.campaignRev)) {
    if (event.campaignRev !== snapshot.campaignRev + 1) { quality = 'gap'; break }
    const before = snapshot.state
    snapshot.state = nextState(snapshot, event)
    if (event.type === 'paused') snapshot.resumeState = before
    if (event.type === 'tests_completed') snapshot.round++
    if (event.type === 'triaged' && event.findingIds.length) snapshot.fixPass++
    if (event.version) snapshot.version = event.version
    snapshot.campaignRev++
    events.push(event)
  }
  return { quality, events, state: snapshot.state }
}

function recordLinks(db, event) {
  for (const field of runFields) {
    if (!event[field]) continue
    const link = field === 'runId' && event.phase
    db.prepare(`INSERT INTO review_run_links(campaign_id,run_key,unit_id,phase,round,fix_pass)
      VALUES (?,?,?,?,?,?) ON CONFLICT(campaign_id,run_key) DO UPDATE SET
      unit_id=excluded.unit_id,phase=excluded.phase,round=excluded.round,fix_pass=excluded.fix_pass
      WHERE review_run_links.phase IS NULL AND excluded.phase IS NOT NULL`)
      .run(event.campaignId, event[field], ...(link
        ? [event.unitId, event.phase, event.round, event.fixPass] : [null, null, null, null]))
    for (const finding of event.findingIds ?? (event.findingId ? [event.findingId] : [])) {
      db.prepare('INSERT OR IGNORE INTO review_run_findings VALUES (?,?,?)').run(event.campaignId, event[field], finding)
    }
  }
}

function syncCampaign({ db, settings, project, campaignId, rawId, file, cutoff, stats }) {
  const old = db.prepare('SELECT * FROM review_campaigns WHERE campaign_id=?').get(campaignId)
  const data = readLog(file)
  const digest = sha256Hex(data.toString('base64'))
  if (old?.log_digest === digest && old.quality === 'complete') return
  const { events, state, quality } = orderedEvents(data, rawId)
  if (quality !== 'complete') stats.anomalies++
  if (!events.length || events.length < (old?.revision || 0)) throw Error('truncated')
  // Una sequenza interrotta dal consenso non prova un successo. Non importare
  // neppure eventi successivi che potrebbero riferirsi al periodo oscurato.
  if (events.some(e => Date.parse(e.at) <= cutoff || denied(settings, project.root_hash, e.at))) {
    db.prepare('DELETE FROM review_campaigns WHERE campaign_id=?').run(campaignId)
    return
  }
  const prefix = db.prepare('SELECT digest FROM review_events WHERE campaign_id=? ORDER BY rev').all(campaignId)
  if (prefix.some((row, i) => row.digest !== sha256Hex(events[i]))) throw Error('conflict')
  db.prepare(`INSERT INTO review_campaigns(campaign_id,project_id,started_at,updated_at,state,revision,quality,log_digest)
    VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(campaign_id) DO UPDATE SET updated_at=excluded.updated_at,
    state=excluded.state,revision=excluded.revision,quality=excluded.quality,log_digest=excluded.log_digest`)
    .run(campaignId, project.id, new Date(events[0].at).toISOString(), new Date(events.at(-1).at).toISOString(),
      state, events.length, quality, digest)
  const insert = db.prepare('INSERT INTO review_events VALUES (?,?,?,?,?,?,?)')
  for (const raw of events.slice(prefix.length)) {
    const event = projectEvent(raw, campaignId, project.root_hash)
    insert.run(campaignId, event.campaignRev, event.eventId, event.at, event.type, JSON.stringify(event), sha256Hex(raw))
    recordLinks(db, event)
  }
  stats.eventsImported += events.length - prefix.length
}

export function importReviewLoops({ db, codexHome, settings = loadSettings(codexHome), extraProjectRoots = [] }) {
  const stats = { source: 'review-loop', eventsImported: 0, pendingRuns: 0, anomalies: 0 }
  if (!settings.enabled || settings.syncPaused || !settings.sources?.orchestrator) return { ...stats, skipped: true }
  const { codexHome: home, orchestratorDir } = resolveAnalyticsPaths(codexHome)
  db.exec('BEGIN IMMEDIATE')
  try {
    const cutoff = Math.max(...['orchestrator', 'review-loop'].map(s => Date.parse(getSourceCutoff(db, s)) || 0))
    for (const project of db.prepare('SELECT id,root_hash,included FROM projects').all()) {
      const hash = project.root_hash
      if (!project.included || isProjectExcludedAt(hash, null, settings) || isExcluded(db, 'project', hash)) {
        db.prepare('DELETE FROM review_campaigns WHERE project_id=?').run(project.id)
        continue
      }
      // Anche se il registro operativo è stato rimosso, gli intervalli di
      // esclusione e la retention si applicano ai dati già importati.
      for (const row of db.prepare(`SELECT e.campaign_id,e.at FROM review_events e
        JOIN review_campaigns c USING(campaign_id) WHERE c.project_id=?`).all(project.id)) {
        if (denied(settings, hash, row.at) || Date.parse(row.at) <= cutoff)
          db.prepare('DELETE FROM review_campaigns WHERE campaign_id=?').run(row.campaign_id)
      }
      const keys = new Set([hash])
      for (const root of extraProjectRoots) if (root && projectRootHash(root) === hash) keys.add(sha256Hex(resolve(root)))
      for (const projectKey of keys) {
        if (!/^[a-f0-9]{64}$/.test(projectKey)) continue
        let campaigns
        try { campaigns = listCampaigns({ home, projectKey }) }
        catch { stats.anomalies++; continue }
        for (const rawId of campaigns) {
          const campaignId = key(hash, 'campaign', rawId)
          if (isExcluded(db, 'review_campaign', campaignId)) continue
          const file = join(orchestratorDir, 'review-loops', projectKey, rawId, 'events.jsonl')
          db.exec('SAVEPOINT review_import')
          try {
            syncCampaign({ db, settings, project, campaignId, rawId, file, cutoff, stats })
          } catch (err) {
            db.exec('ROLLBACK TO review_import')
            if (err.code === 'ERR_SQLITE_ERROR' && (err.errcode & 255) !== 19) throw err
            db.prepare("UPDATE review_campaigns SET quality='invalid' WHERE campaign_id=?").run(campaignId)
            stats.anomalies++
          }
          db.exec('RELEASE review_import')
        }
      }
      // Risolvere i riferimenti anche con registro immutato o già archiviato.
      const pending = db.prepare(`SELECT l.run_key FROM review_run_links l JOIN review_campaigns c USING(campaign_id)
        WHERE c.project_id=? AND l.run_id IS NULL`).all(project.id)
      if (!pending.length) continue
      const runs = new Map(db.prepare('SELECT run_id FROM runs WHERE project_id=?').all(project.id)
        .map(row => [key(hash, 'run', row.run_id), row.run_id]))
      for (const { run_key: runKey } of pending) {
        if (!runs.has(runKey)) { stats.pendingRuns++; continue }
        db.prepare(`UPDATE review_run_links SET run_id=? WHERE run_key=? AND campaign_id IN
          (SELECT campaign_id FROM review_campaigns WHERE project_id=?)`).run(runs.get(runKey), runKey, project.id)
      }
    }
    db.exec('COMMIT')
    return stats
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}

// Letture condivise CLI/HTTP. I run nativi servono solo per correlazione
// interna. Non esportare gli identificativi grezzi nel report pubblico.
export function readReviewLoops({ db, settings }) {
  if (!settings || !db.prepare("SELECT 1 FROM sqlite_master WHERE name='review_campaigns'").get()) return []
  const result = []
  for (const row of db.prepare(`SELECT c.*, p.root_hash FROM review_campaigns c JOIN projects p ON p.id=c.project_id
    WHERE p.included=1 ORDER BY c.started_at DESC,c.campaign_id`).all()) {
    if (isExcluded(db, 'project', row.root_hash) || isProjectExcludedAt(row.root_hash, null, settings)) continue
    const events = db.prepare('SELECT payload FROM review_events WHERE campaign_id=? ORDER BY rev')
      .all(row.campaign_id).map(r => JSON.parse(r.payload))
    if (events.some(e => denied(settings, row.root_hash, e.at))) continue
    const runs = new Map(db.prepare('SELECT run_key,run_id FROM review_run_links WHERE campaign_id=?')
      .all(row.campaign_id).map(r => [r.run_key, r.run_id]))
    for (const event of events) for (const field of runFields) {
      if (runs.get(event[field])) event[field] = runs.get(event[field])
    }
    result.push({
      campaignId: row.campaign_id, projectId: row.project_id, startedAt: row.started_at,
      updatedAt: row.updated_at, revision: row.revision, quality: row.quality,
      state: row.quality === 'complete' ? row.state : 'unknown',
      pendingRuns: [...runs.values()].filter(v => !v).length, events,
    })
  }
  return result
}
