import fs from 'node:fs'
import { constants as fsConstants } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import {
  SMART_PATH_LAYOUT,
  isId,
  isPathInside,
  resolveSmartPaths,
  validateSmartEvent,
  validateSmartEventStream,
} from '../../smart/contracts.mjs'
import {
  addExclusion,
  getSourceCutoff,
  isExcluded,
} from '../storage/db.mjs'
import {
  isProjectExcludedAt,
  isTimestampDisabled,
  loadSettings,
} from '../settings.mjs'
import { resolveSmartProject } from '../smart-projects.mjs'

const MAX_LOG_BYTES = 8 * 1024 * 1024
const MAX_EVENT_BYTES = 64 * 1024
const PARSER_VERSION = 'smart-analytics-v1'
const INCOMPLETE_LINE = 'incomplete_line'

function codedError(code, message) {
  const error = new Error(message ?? code)
  error.code = code
  return error
}

function lstatOptional(target) {
  return fs.lstatSync(target, { throwIfNoEntry: false })
}

function assertNoLinksAlong(base, target) {
  if (!isPathInside(base, target)) {
    throw codedError('UNSAFE_PATH', 'Percorso Smart fuori dalla directory consentita')
  }
  const rel = relative(resolve(base), resolve(target))
  let cursor = resolve(base)
  for (const part of rel.split(sep).filter(Boolean)) {
    cursor = join(cursor, part)
    const info = lstatOptional(cursor)
    if (info?.isSymbolicLink()) {
      throw codedError('UNSAFE_PATH', 'Collegamento simbolico non consentito nei dati Smart')
    }
  }
}

function readSafeFile(filePath, base) {
  assertNoLinksAlong(base, filePath)
  const before = fs.lstatSync(filePath)
  if (before.isSymbolicLink() || !before.isFile()) {
    throw codedError('UNSAFE_PATH', 'Il registro Smart deve essere un file regolare')
  }
  if (before.nlink > 1) {
    throw codedError('UNSAFE_PATH', 'Hard link non consentiti per i registri Smart')
  }
  if (before.size > MAX_LOG_BYTES) {
    throw codedError('LOG_TOO_LARGE', 'Registro Smart oltre il limite supportato')
  }
  const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW || 0)
  const fd = fs.openSync(filePath, flags)
  try {
    const actual = fs.fstatSync(fd)
    if (!actual.isFile() || actual.nlink > 1
        || actual.ino !== before.ino || actual.dev !== before.dev) {
      throw codedError('UNSAFE_PATH', 'Registro Smart modificato durante la lettura')
    }
    if (actual.size > MAX_LOG_BYTES) {
      throw codedError('LOG_TOO_LARGE', 'Registro Smart oltre il limite supportato')
    }
    const buffer = Buffer.alloc(actual.size)
    let read = 0
    while (read < buffer.length) {
      const count = fs.readSync(fd, buffer, read, buffer.length - read, read)
      if (count === 0) break
      read += count
    }
    return { data: buffer.subarray(0, read), stats: actual }
  } finally {
    fs.closeSync(fd)
  }
}

function resolveProjectByKey(db, projectKey) {
  return resolveSmartProject(db, projectKey)
}

function requestSelection(filters) {
  if (filters?.projectKey !== undefined && filters?.projectKey !== null
      && !isId(filters.projectKey)) {
    throw codedError('INVALID_FIELD', 'projectKey del filtro Smart non valido')
  }
  if (filters?.requestGroupId !== undefined && filters?.requestGroupId !== null
      && !isId(filters.requestGroupId)) {
    throw codedError('INVALID_FIELD', 'requestGroupId del filtro Smart non valido')
  }
  const projectKey = filters?.projectKey ?? null
  const requestGroupId = filters?.requestGroupId ?? null
  return { projectKey, requestGroupId }
}

function smartDecisionKey(projectKey, decisionId) {
  return `${projectKey}:${decisionId}`
}

function deleteDecisionData(db, projectKey, decisionId) {
  db.prepare('DELETE FROM smart_usage_allocations WHERE project_key = ? AND decision_id = ?')
    .run(projectKey, decisionId)
  db.prepare('DELETE FROM smart_correlations WHERE project_key = ? AND decision_id = ?')
    .run(projectKey, decisionId)
  db.prepare('DELETE FROM smart_review_links WHERE project_key = ? AND decision_id = ?')
    .run(projectKey, decisionId)
  db.prepare('DELETE FROM smart_workers WHERE project_key = ? AND decision_id = ?')
    .run(projectKey, decisionId)
  db.prepare('DELETE FROM smart_events WHERE project_key = ? AND decision_id = ?')
    .run(projectKey, decisionId)
  db.prepare('DELETE FROM smart_decisions WHERE project_key = ? AND decision_id = ?')
    .run(projectKey, decisionId)
}

function deleteRequestData(db, projectKey, requestGroupId) {
  const rows = db.prepare(
    'SELECT decision_id FROM smart_decisions WHERE project_key = ? AND request_group_id = ?'
  ).all(projectKey, requestGroupId)
  for (const row of rows) deleteDecisionData(db, projectKey, row.decision_id)
}

function deleteSmartImports(db, projectKey) {
  const rows = db.prepare("SELECT file_key FROM imports WHERE source = 'smart'").all()
  const remove = db.prepare("DELETE FROM imports WHERE source = 'smart' AND file_key = ?")
  for (const row of rows) {
    if (String(row.file_key).split('/')[0] === projectKey) remove.run(row.file_key)
  }
}

function decisionExcluded(db, projectKey, requestGroupId, decisionId) {
  return isExcluded(db, 'smart_project', projectKey)
    || isExcluded(db, 'smart_request', `${projectKey}:${requestGroupId}`)
    || isExcluded(db, 'smart_decision', smartDecisionKey(projectKey, decisionId))
}

export function denialReason(settings, projectKey, rootHash, at, db) {
  if (isTimestampDisabled(at, settings)) return 'disabled'
  if (isTimestampDisabled(at, { disabledIntervals: settings.smartDisabledIntervals || [] })) {
    return 'smart_disabled'
  }
  if (Array.isArray(settings.excludedProjects) && settings.excludedProjects.includes(projectKey)) {
    return 'project_excluded'
  }
  if (isProjectExcludedAt(rootHash, at, settings)) return 'project_excluded'
  const cutoff = getSourceCutoff(db, 'smart')
  if (cutoff && at && at <= cutoff) return 'source_cutoff'
  if (Number.isInteger(settings.retentionDays) && settings.retentionDays > 0 && at) {
    const parsed = Date.parse(at)
    if (Number.isFinite(parsed)
        && parsed < Date.now() - settings.retentionDays * 86400000) return 'retention'
  }
  return null
}

function pruneDeniedDecisions(db, settings, selection = {}) {
  let removed = 0
  const decisions = db.prepare(`
    SELECT d.project_key, d.decision_id, d.request_group_id, d.created_at, p.root_hash
    FROM smart_decisions d
    LEFT JOIN projects p ON p.id = d.project_id
      OR (d.project_id IS NULL AND d.project_key LIKE 'project_%'
          AND length(p.root_hash) = 64
          AND substr(p.root_hash, 1, 32) = substr(d.project_key, 9))
    WHERE (? IS NULL OR d.project_key = ?)
      AND (? IS NULL OR d.request_group_id = ?)
  `).all(
    selection.projectKey, selection.projectKey,
    selection.requestGroupId, selection.requestGroupId
  )
  const eventsAt = db.prepare(
    'SELECT at FROM smart_events WHERE project_key = ? AND decision_id = ? ORDER BY revision'
  )
  for (const row of decisions) {
    const times = eventsAt.all(row.project_key, row.decision_id).map(item => item.at)
    let reason = null
    if (isExcluded(db, 'smart_decision', smartDecisionKey(row.project_key, row.decision_id))) {
      reason = 'decision_excluded'
    } else if (isExcluded(db, 'smart_project', row.project_key)
        || (row.root_hash && isExcluded(db, 'project', row.root_hash))) {
      reason = 'project_excluded'
    } else if (isExcluded(db, 'smart_request', `${row.project_key}:${row.request_group_id}`)) {
      reason = 'request_excluded'
    } else {
      for (const at of times.length ? times : [row.created_at]) {
        reason = denialReason(settings, row.project_key, row.root_hash, at, db)
        if (reason) break
      }
    }
    if (!reason) continue
    deleteDecisionData(db, row.project_key, row.decision_id)
    if (reason === 'smart_disabled' || reason === 'disabled') {
      addExclusion(db, 'smart_decision', smartDecisionKey(row.project_key, row.decision_id), reason)
    }
    removed++
  }
  return removed
}

function getCheckpoint(db, fileKey) {
  return db.prepare(
    "SELECT byte_offset, file_size, mtime_ms, records_imported, anomalies_count, last_error FROM imports WHERE source = 'smart' AND file_key = ?"
  ).get(fileKey)
}

function saveCheckpoint(db, fileKey, {
  byteOffset, fileSize, mtimeMs, records, anomalies, lastError,
}) {
  db.prepare(`
    INSERT INTO imports (
      source, file_key, byte_offset, file_size, mtime_ms, last_valid_line,
      parser_version, records_imported, anomalies_count, last_error, updated_at
    ) VALUES ('smart', ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)
    ON CONFLICT (source, file_key) DO UPDATE SET
      byte_offset = excluded.byte_offset,
      file_size = excluded.file_size,
      mtime_ms = excluded.mtime_ms,
      parser_version = excluded.parser_version,
      records_imported = imports.records_imported + excluded.records_imported,
      anomalies_count = imports.anomalies_count + excluded.anomalies_count,
      last_error = excluded.last_error,
      updated_at = excluded.updated_at
  `).run(
    fileKey,
    byteOffset,
    fileSize,
    mtimeMs,
    PARSER_VERSION,
    records,
    anomalies,
    lastError,
    new Date().toISOString()
  )
}

function loadDecisionEvents(db, projectKey, decisionId) {
  return db.prepare(`
    SELECT payload_json FROM smart_events
    WHERE project_key = ? AND decision_id = ?
    ORDER BY revision ASC
  `).all(projectKey, decisionId).map(row => JSON.parse(row.payload_json))
}

function parseJson(value, fallback) {
  if (typeof value !== 'string' || value.length === 0) return fallback
  try {
    return JSON.parse(value)
  } catch {
    return fallback
  }
}

function rootOfReplacement(event, byId) {
  let cursor = event
  const seen = new Set()
  while (cursor?.type === 'reconciled' && !seen.has(cursor.eventId)) {
    seen.add(cursor.eventId)
    cursor = byId.get(cursor.replacesEventId)
  }
  return cursor || null
}

function aggregateCoverage(results) {
  if (!results.length) return 'none'
  if (results.every(result => result.coverage === 'complete')) return 'complete'
  if (results.every(result => result.coverage === 'none')) return 'none'
  return 'partial'
}

function syncDecisionProjection(db, projectKey, decisionId) {
  const events = loadDecisionEvents(db, projectKey, decisionId)
  if (!events.length || events[0].type !== 'decided') return
  const root = events[0]
  const byId = new Map(events.map(event => [event.eventId, event]))
  const replacements = new Map()
  for (const event of events) {
    if (event.type !== 'reconciled') continue
    const base = rootOfReplacement(event, byId)
    if (base) replacements.set(base.eventId, event)
  }

  const linkedEvents = events.filter(event => event.type === 'worker_linked')
  const runResults = []
  const updateWorker = db.prepare(`
    UPDATE smart_workers SET
      effective_event_id = ?, outcome = ?, verification = ?,
      observed_external_tokens = ?, coverage = ?, finished_at = ?,
      reconciled_at = ?, report_token_estimate = ?, report_token_limit_observed = ?,
      report_within_limit = ?, evidence_count = ?, reasons_json = ?
    WHERE project_key = ? AND decision_id = ? AND run_ref = ?
  `)

  for (const linked of linkedEvents) {
    const finished = events.find(event =>
      event.type === 'finished' && event.runRef === linked.runRef)
    let effective = null
    if (finished) effective = replacements.get(finished.eventId) || finished
    else if (replacements.has(linked.eventId)) effective = replacements.get(linked.eventId)
    const report = effective?.report || null
    const reconciledAt = effective?.type === 'reconciled' ? effective.at : null
    updateWorker.run(
      effective?.eventId ?? null,
      effective?.outcome ?? null,
      effective?.verification ?? null,
      effective?.observedExternalTokens ?? null,
      effective?.coverage ?? null,
      effective?.at ?? null,
      reconciledAt,
      report?.tokenEstimate ?? null,
      report?.tokenLimit ?? null,
      report ? (report.withinLimit ? 1 : 0) : null,
      effective?.evidenceCount ?? null,
      effective ? JSON.stringify(effective.reasons || []) : null,
      projectKey,
      decisionId,
      linked.runRef
    )
    runResults.push({
      linked,
      unitId: linked.unitId,
      effective,
      revision: effective?.revision ?? linked.revision,
    })
  }

  let terminal = false
  let outcome = null
  let verification = 'not_verified'
  let coverage = root.coverage
  let observedExternalTokens = null
  let finishedAt = null
  let reconciledAt = null
  let finalEventId = root.eventId
  let reportTokenEstimate = null
  let reportTokenLimitObserved = null
  let reportWithinLimit = null
  let evidenceCount = null

  if (root.decision.action === 'direct' || root.decision.action === 'blocked') {
    terminal = true
    outcome = root.decision.action === 'blocked' ? 'blocked' : null
    verification = 'not_verified'
    coverage = root.coverage
    observedExternalTokens = 0
    finishedAt = root.at
    finalEventId = root.eventId
  } else {
    const requiredUnits = root.decision.action === 'split'
      ? root.decision.units.filter(unit => unit.kind === 'worker').map(unit => unit.unitId)
      : [...new Set(runResults.map(result => result.unitId))]
    const linkedUnits = new Set(runResults.map(result => result.unitId))
    const unitsComplete = requiredUnits.length > 0
      && requiredUnits.every(unitId => linkedUnits.has(unitId))
    const active = runResults.some(result => result.effective === null)
    terminal = unitsComplete && !active

    const effectiveResults = runResults.filter(result => result.effective)
    const terminalResults = effectiveResults.map(result => result.effective)
    if (terminal) {
      const unitStates = requiredUnits.map(unitId => {
        const attempts = runResults.filter(result => result.unitId === unitId && result.effective)
        const verifiedAttempt = attempts.find(result => result.effective.outcome === 'verified')
        if (verifiedAttempt) return { state: 'verified', verification: 'verified', event: verifiedAttempt.effective }
        const failedAttempt = attempts.find(result =>
          result.effective.outcome === 'failed' || result.effective.verification === 'failed')
        if (failedAttempt) return { state: 'failed', verification: failedAttempt.effective.verification, event: failedAttempt.effective }
        const last = attempts.at(-1)?.effective
        return {
          state: last?.outcome ?? 'incomplete',
          verification: last?.verification ?? 'not_verified',
          event: last,
        }
      })
      if (unitStates.every(unit => unit.state === 'verified')) {
        verification = 'verified'
        outcome = 'verified'
      } else if (unitStates.some(unit => unit.state === 'failed')) {
        verification = 'failed'
        outcome = 'failed'
      } else {
        verification = unitStates.every(unit => unit.verification === 'verified')
          ? 'verified' : 'not_verified'
        outcome = unitStates.find(unit => unit.state !== 'verified')?.state ?? 'incomplete'
      }
      coverage = aggregateCoverage(terminalResults)
      if (terminalResults.every(item => item.observedExternalTokens !== null
          && item.observedExternalTokens !== undefined)) {
        observedExternalTokens = terminalResults.reduce(
          (sum, item) => sum + item.observedExternalTokens, 0)
      }
      const times = terminalResults.map(item => item.at).filter(Boolean).sort()
      finishedAt = times.at(-1) || null
      reconciledAt = terminalResults
        .filter(item => item.type === 'reconciled').map(item => item.at).sort().at(-1) || null
      const orderedEffective = runResults
        .filter(result => result.effective)
        .sort((left, right) => left.revision - right.revision)
      finalEventId = orderedEffective.at(-1)?.effective.eventId || root.eventId
      if (terminalResults.length === 1 && terminalResults[0].report) {
        const report = terminalResults[0].report
        reportTokenEstimate = report.tokenEstimate
        reportTokenLimitObserved = report.tokenLimit
        reportWithinLimit = report.withinLimit ? 1 : 0
      }
      if (terminalResults.length === 1 && Number.isInteger(terminalResults[0].evidenceCount)) {
        evidenceCount = terminalResults[0].evidenceCount
      }
    } else {
      verification = 'not_verified'
      outcome = null
      coverage = runResults.length > 0 ? 'partial' : 'none'
    }
  }

  db.prepare(`
    UPDATE smart_decisions SET
      updated_at = ?, last_revision = ?, terminal = ?, final_event_id = ?,
      outcome = ?, verification = ?, finished_at = ?, observed_external_tokens = ?,
      external_tokens = ?, coverage = ?, report_token_estimate = ?,
      report_token_limit_observed = ?, report_within_limit = ?, evidence_count = ?,
      reconciled_at = ?
    WHERE project_key = ? AND decision_id = ?
  `).run(
    events.at(-1).at,
    events.at(-1).revision,
    terminal ? 1 : 0,
    finalEventId,
    outcome,
    verification,
    finishedAt,
    observedExternalTokens,
    observedExternalTokens,
    coverage,
    reportTokenEstimate,
    reportTokenLimitObserved,
    reportWithinLimit,
    evidenceCount,
    reconciledAt,
    projectKey,
    decisionId
  )
}

function insertDecisionRoot(db, projectKey, requestGroupId, event) {
  const mapping = resolveProjectByKey(db, projectKey)
  const decision = event.decision
  db.prepare(`
    INSERT INTO smart_decisions (
      project_key, decision_id, request_group_id, supervisor_ref,
      algorithm_version, setup_version, action, reasons_json, score, level,
      provider, model, effort, estimated_net_context_tokens, confidence,
      report_token_limit, threshold, role, category, complexity, risk,
      uncertainty, independent, estimates_json, estimate_provenance,
      estimate_coverage, coverage, created_at, updated_at, last_revision,
      terminal, final_event_id, outcome, verification, finished_at,
      observed_external_tokens, external_tokens, project_id, project_ref,
      conversation_ref, correlation_status
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, 'not_verified', NULL, NULL, NULL,
      ?, ?, NULL, 'unresolved'
    )
  `).run(
    projectKey,
    event.decisionId,
    requestGroupId,
    event.supervisorRef,
    event.algorithmVersion,
    event.configVersion,
    decision.action,
    JSON.stringify(decision.reasons),
    decision.score,
    decision.level,
    decision.route?.provider ?? null,
    decision.route?.model ?? null,
    decision.route?.effort ?? null,
    decision.estimatedNetContextTokens,
    decision.confidence,
    decision.reportTokenLimit,
    decision.threshold ?? null,
    event.role,
    event.category,
    event.complexity,
    event.risk,
    event.uncertainty,
    event.independent ? 1 : 0,
    JSON.stringify(event.estimates),
    event.estimateProvenance,
    event.coverage,
    event.coverage,
    event.at,
    event.at,
    event.revision,
    mapping?.id ?? null,
    mapping?.pseudonym ?? projectKey
  )
}

function upsertWorker(db, projectKey, event) {
  const review = event.reviewLink || null
  db.prepare(`
    INSERT INTO smart_workers (
      project_key, decision_id, run_ref, unit_id, attempt, reservation_id,
      role, provider, model, effort, estimated_net_context_tokens,
      report_token_limit, linked_at, linked_event_id, review_link_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    projectKey,
    event.decisionId,
    event.runRef,
    event.unitId,
    event.attempt,
    event.reservationId,
    event.role,
    event.route.provider,
    event.route.model,
    event.route.effort,
    event.estimatedNetContextTokens,
    event.reportTokenLimit,
    event.at,
    event.eventId,
    review ? JSON.stringify(review) : null
  )
  if (review) {
    db.prepare(`
      INSERT INTO smart_review_links (
        project_key, decision_id, review_id, author_run_ref, reviewer_run_ref,
        kind, state, independent, fresh_context, max_rounds, round,
        max_correction_passes, correction_passes_used, automatic_repeats,
        provider, model, effort
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (project_key, review_id) DO UPDATE SET
        decision_id = excluded.decision_id,
        author_run_ref = excluded.author_run_ref,
        reviewer_run_ref = excluded.reviewer_run_ref,
        kind = excluded.kind,
        state = excluded.state,
        independent = excluded.independent,
        fresh_context = excluded.fresh_context,
        max_rounds = excluded.max_rounds,
        round = excluded.round,
        max_correction_passes = excluded.max_correction_passes,
        correction_passes_used = excluded.correction_passes_used,
        automatic_repeats = excluded.automatic_repeats,
        provider = excluded.provider,
        model = excluded.model,
        effort = excluded.effort
    `).run(
      projectKey,
      event.decisionId,
      review.reviewId,
      review.authorRunRef,
      review.reviewerRunRef,
      review.kind,
      review.state,
      review.independent ? 1 : 0,
      review.freshContext ? 1 : 0,
      review.maxRounds,
      review.round,
      review.maxCorrectionPasses,
      review.correctionPassesUsed,
      review.automaticRepeats,
      review.route.provider,
      review.route.model,
      review.route.effort
    )
  }
}

function storeEvent(db, projectKey, requestGroupId, event, sourceFile) {
  const nowIso = new Date().toISOString()
  if (event.type === 'decided') {
    insertDecisionRoot(db, projectKey, requestGroupId, event)
  } else if (!db.prepare(
    'SELECT 1 FROM smart_decisions WHERE project_key = ? AND decision_id = ?'
  ).get(projectKey, event.decisionId)) {
    throw codedError('INVALID_RELATION', 'Evento Smart senza decisione radice')
  }
  db.prepare(`
    INSERT INTO smart_events (
      project_key, event_id, request_group_id, decision_id, revision,
      type, at, run_ref, payload_json, source_file, imported_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    projectKey,
    event.eventId,
    requestGroupId,
    event.decisionId,
    event.revision,
    event.type,
    event.at,
    event.runRef,
    JSON.stringify(event),
    sourceFile,
    nowIso
  )
  if (event.type === 'worker_linked') upsertWorker(db, projectKey, event)
  syncDecisionProjection(db, projectKey, event.decisionId)
}

function processEvent(db, {
  projectKey, requestGroupId, event, settings, mapping, sourceFile, work,
}) {
  const decisionId = typeof event?.decisionId === 'string' ? event.decisionId : null
  if (decisionId && isId(decisionId)) {
    const excludedKey = smartDecisionKey(projectKey, decisionId)
    if (isExcluded(db, 'smart_decision', excludedKey)) {
      deleteDecisionData(db, projectKey, decisionId)
      work.excluded++
      return { done: true }
    }
  }
  if (!decisionId || !isId(decisionId) || !isId(event?.eventId)
      || event.requestGroupId !== requestGroupId) {
    return { done: false, error: 'INVALID_EVENT' }
  }
  const existing = db.prepare(
    'SELECT payload_json FROM smart_events WHERE project_key = ? AND event_id = ?'
  ).get(projectKey, event.eventId)
  if (existing) {
    if (isDeepStrictEqual(JSON.parse(existing.payload_json), event)) {
      work.skipped++
      return { done: true }
    }
    return { done: false, error: 'EVENT_CONFLICT' }
  }

  const existingEvents = loadDecisionEvents(db, projectKey, decisionId)
  const previous = existingEvents.at(-1)
  const validationErrors = []
  if (!previous) {
    if (event.type !== 'decided' || event.revision !== 1) {
      validationErrors.push('INVALID_EVENT_ORDER')
    }
    try {
      validateSmartEvent(event)
    } catch (error) {
      validationErrors.push(error?.code || 'INVALID_EVENT')
    }
  } else {
    try {
      validateSmartEvent(event, previous)
    } catch (error) {
      validationErrors.push(error?.code || 'INVALID_EVENT')
    }
  }
  if (!validationErrors.length) {
    try {
      validateSmartEventStream([...existingEvents, event])
    } catch (error) {
      validationErrors.push(error?.code || 'INVALID_STREAM')
    }
  }
  if (validationErrors.length) {
    return { done: false, error: validationErrors[0] }
  }

  const denial = decisionExcluded(db, projectKey, requestGroupId, decisionId)
    ? 'excluded'
    : denialReason(settings, projectKey, mapping?.root_hash ?? null, event.at, db)
  if (denial) {
    deleteDecisionData(db, projectKey, decisionId)
    addExclusion(db, 'smart_decision', smartDecisionKey(projectKey, decisionId), denial)
    work.excluded++
    return { done: true }
  }
  storeEvent(db, projectKey, requestGroupId, event, sourceFile)
  work.imported++
  return { done: true }
}

function syncSmartFile(db, {
  paths, settings, projectKey, requestGroupId, filePath, mapping, work,
}) {
  const fileKey = `${projectKey}/${requestGroupId}`
  assertNoLinksAlong(paths.eventsDir, filePath)
  const checkpoint = getCheckpoint(db, fileKey)
  const initial = fs.lstatSync(filePath)
  if (initial.isSymbolicLink() || !initial.isFile() || initial.nlink > 1) {
    throw codedError('UNSAFE_PATH', 'Registro Smart collegato o non regolare')
  }
  let reset = false
  if (checkpoint && (initial.size < checkpoint.byte_offset
      || (initial.size === checkpoint.byte_offset
        && checkpoint.file_size === initial.size
        && checkpoint.mtime_ms !== initial.mtimeMs))) {
    reset = true
  }
  if (reset) {
    deleteRequestData(db, projectKey, requestGroupId)
    db.prepare("DELETE FROM imports WHERE source = 'smart' AND file_key = ?").run(fileKey)
    work.filesReset++
  }

  const start = reset ? 0 : Math.max(0, checkpoint?.byte_offset || 0)
  if (!reset && checkpoint
      && start === initial.size
      && checkpoint.file_size === initial.size
      && checkpoint.mtime_ms === initial.mtimeMs) {
    work.filesSkipped++
    work.skipped++
    return
  }
  const { data, stats } = readSafeFile(filePath, paths.eventsDir)
  // The file may have grown between the stat used for the checkpoint decision
  // and the safe open. Re-evaluate truncation against the opened file.
  let readStart = start
  if (readStart > data.length) {
    deleteRequestData(db, projectKey, requestGroupId)
    db.prepare("DELETE FROM imports WHERE source = 'smart' AND file_key = ?").run(fileKey)
    readStart = 0
    work.filesReset++
  }
  const chunk = data.subarray(readStart)
  const end = chunk.lastIndexOf(0x0a) + 1
  const complete = chunk.subarray(0, end)
  const trailing = chunk.length - end
  let cursor = 0
  let validEnd = readStart
  let lines = 0
  let anomalies = 0
  let skipped = 0
  let excluded = 0
  let imported = 0
  let lastError = trailing > 0 ? INCOMPLETE_LINE : null
  if (trailing > 0) anomalies++

  while (cursor < complete.length) {
    const newline = complete.indexOf(0x0a, cursor)
    if (newline === -1) break
    const rawLine = complete.subarray(cursor, newline).toString('utf8')
      .replace(/\r$/, '').trim()
    const nextAbsolute = readStart + newline + 1
    cursor = newline + 1
    lines++
    if (!rawLine) {
      anomalies++
      lastError = 'empty_line'
      break
    }
    if (Buffer.byteLength(rawLine, 'utf8') > MAX_EVENT_BYTES) {
      anomalies++
      lastError = 'EVENT_TOO_LARGE'
      break
    }
    let event
    try {
      event = JSON.parse(rawLine)
    } catch {
      anomalies++
      lastError = 'invalid_json'
      break
    }
    const localWork = { imported: 0, skipped: 0, excluded: 0 }
    const outcome = processEvent(db, {
      projectKey,
      requestGroupId,
      event,
      settings,
      mapping,
      sourceFile: fileKey,
      work: localWork,
    })
    imported += localWork.imported
    skipped += localWork.skipped
    excluded += localWork.excluded
    if (!outcome.done) {
      anomalies++
      lastError = outcome.error || 'INVALID_EVENT'
      break
    }
    validEnd = nextAbsolute
  }

  work.imported += imported
  work.skipped += skipped
  work.excluded += excluded
  work.eventsScanned += lines
  work.anomalies += anomalies
  work.partial = work.partial || trailing > 0
  work.lastError = lastError

  saveCheckpoint(db, fileKey, {
    byteOffset: validEnd,
    fileSize: stats.size,
    mtimeMs: stats.mtimeMs,
    records: imported,
    anomalies,
    lastError,
  })
}

function isDatabaseFailure(error) {
  const code = String(error?.code || '')
  return code.startsWith('ERR_SQLITE')
    || code === 'ERR_INVALID_STATE'
    || /database is not open|readonly|SQLITE|disk I\/O/i.test(String(error?.message || ''))
}

function emptyStats() {
  return {
    source: 'smart',
    imported: 0,
    skipped: 0,
    excluded: 0,
    filesScanned: 0,
    filesSkipped: 0,
    filesReset: 0,
    eventsScanned: 0,
    anomalies: 0,
    partial: false,
    lastError: null,
  }
}

export function importSmart({ db, codexHome, settings = loadSettings(codexHome), filters = {} }) {
  const stats = emptyStats()
  if (!settings || settings.enabled === false || settings.syncPaused
      || settings.sources?.smart !== true) {
    return { ...stats, disabled: true, skipped: 0, excluded: 0 }
  }
  const home = resolve(resolveSmartPaths(codexHome).codexHome)
  const paths = resolveSmartPaths(home)
  const layoutEventsDir = resolve(home, ...SMART_PATH_LAYOUT.events.split('/'))
  if (resolve(paths.eventsDir) !== layoutEventsDir
      || !isPathInside(paths.smartDir, paths.eventsDir)) {
    throw codedError('UNSAFE_PATH', 'Layout del registro Smart non coerente')
  }
  const selection = requestSelection(filters)
  const eventsRoot = lstatOptional(paths.eventsDir)
  if (!eventsRoot) return stats
  assertNoLinksAlong(home, paths.eventsDir)
  if (!eventsRoot.isDirectory()) {
    throw codedError('UNSAFE_PATH', 'La directory eventi Smart non è una directory regolare')
  }
  const work = emptyStats()
  let committed = false
  let savepointStarted = false
  try {
    db.exec('SAVEPOINT smart_import_data')
    savepointStarted = true
    pruneDeniedDecisions(db, settings, selection)
    const projectEntries = fs.readdirSync(paths.eventsDir, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name))
    for (const projectEntry of projectEntries) {
      if (selection.projectKey && projectEntry.name !== selection.projectKey) continue
      if (projectEntry.isSymbolicLink()) {
        throw codedError('UNSAFE_PATH', 'Directory progetto Smart collegata non consentita')
      }
      if (!projectEntry.isDirectory() || !isId(projectEntry.name)) {
        work.anomalies++
        continue
      }
      const projectKey = projectEntry.name
      const projectDir = join(paths.eventsDir, projectKey)
      assertNoLinksAlong(paths.eventsDir, projectDir)
      const mapping = resolveProjectByKey(db, projectKey)
      const projectExcluded = isExcluded(db, 'smart_project', projectKey)
        || (mapping?.root_hash && isExcluded(db, 'project', mapping.root_hash))
        || (Array.isArray(settings.excludedProjects)
          && settings.excludedProjects.includes(projectKey))
        || (mapping?.root_hash && isProjectExcludedAt(mapping.root_hash, null, settings))
      const fileEntries = fs.readdirSync(projectDir, { withFileTypes: true })
        .filter(entry => entry.name.endsWith('.jsonl'))
        .sort((left, right) => left.name.localeCompare(right.name))
      if (projectExcluded) {
        const decisions = db.prepare(
          'SELECT decision_id FROM smart_decisions WHERE project_key = ?'
        ).all(projectKey)
        for (const row of decisions) deleteDecisionData(db, projectKey, row.decision_id)
        deleteSmartImports(db, projectKey)
        for (const entry of fileEntries) {
          const requestGroupId = entry.name.slice(0, -6)
          if (selection.requestGroupId && selection.requestGroupId !== requestGroupId) continue
          if (isId(requestGroupId)) {
            work.filesScanned++
            work.excluded++
          }
        }
        continue
      }
      for (const fileEntry of fileEntries) {
        const requestGroupId = fileEntry.name.slice(0, -6)
        if (!isId(requestGroupId)) {
          work.anomalies++
          continue
        }
        if (selection.requestGroupId && selection.requestGroupId !== requestGroupId) continue
        if (fileEntry.isSymbolicLink()) {
          throw codedError('UNSAFE_PATH', 'Registro Smart collegato non consentito')
        }
        if (!fileEntry.isFile()) {
          work.anomalies++
          continue
        }
        const filePath = join(projectDir, fileEntry.name)
        work.filesScanned++
        if (isExcluded(db, 'smart_request', `${projectKey}:${requestGroupId}`)) {
          deleteRequestData(db, projectKey, requestGroupId)
          db.prepare("DELETE FROM imports WHERE source = 'smart' AND file_key = ?")
            .run(`${projectKey}/${requestGroupId}`)
          work.excluded++
          continue
        }
        syncSmartFile(db, {
          paths,
          settings,
          projectKey,
          requestGroupId,
          filePath,
          mapping,
          work,
        })
      }
    }
    db.exec('RELEASE smart_import_data')
    committed = true
    return work
  } catch (error) {
    if (savepointStarted) {
      try {
        db.exec('ROLLBACK TO smart_import_data')
        db.exec('RELEASE smart_import_data')
      } catch {}
    }
    if (!committed && isDatabaseFailure(error)) {
      return {
        ...stats,
        degraded: true,
        error: error?.code || 'DB_UNAVAILABLE',
        message: 'Database analitico non disponibile per l’import Smart',
      }
    }
    throw error
  }
}
