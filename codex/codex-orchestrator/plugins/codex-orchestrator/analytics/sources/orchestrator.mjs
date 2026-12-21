import fs from 'node:fs'
import { join, basename } from 'node:path'
import {
  resolveAnalyticsPaths,
  rejectLink,
  readJsonOptional,
  projectRootHash,
  pseudonym,
  sha256Hex,
  listRegisteredProjects,
} from '../paths.mjs'
import { isExcluded, getSourceCutoff } from '../storage/db.mjs'
import { isTimestampDisabled, isProjectExcludedAt, loadSettings } from '../settings.mjs'

const UUID_JSON_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.json$/i
const UUID_EVENTS_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.events\.jsonl$/i
const GLOBAL_SAMPLE_RE = /^[a-f0-9]{64}\.json$/i

function toIso(val) {
  if (!val) return null
  if (typeof val === 'number' && Number.isFinite(val)) {
    return new Date(val).toISOString()
  }
  if (typeof val === 'string') {
    const d = new Date(val)
    if (!Number.isNaN(d.getTime())) return d.toISOString()
  }
  return null
}

function inferProvider(modelId) {
  if (!modelId || typeof modelId !== 'string') return 'unknown'
  const slash = modelId.indexOf('/')
  if (slash > 0) return modelId.slice(0, slash)
  return 'openai'
}

function readJsonlIncremental(filePath, prevOffset = 0, prevSize = 0) {
  rejectLink(filePath)
  const st = fs.statSync(filePath)
  let offset = prevOffset
  if (st.size < prevOffset || st.size === 0) {
    offset = 0 // Gestisce rotazione/troncamento
  }
  if (st.size === offset && prevSize === st.size) {
    return { lines: [], nextOffset: offset, fileSize: st.size, mtimeMs: st.mtimeMs, rotated: false, anomalies: 0 }
  }
  const rotated = st.size < prevOffset
  const fd = fs.openSync(filePath, 'r')
  const len = Math.max(0, st.size - offset)
  const buf = Buffer.alloc(len)
  try {
    if (len > 0) fs.readSync(fd, buf, 0, len, offset)
  } finally {
    fs.closeSync(fd)
  }

  const lines = []
  let anomalies = 0
  let cursor = 0
  let validByteEnd = offset

  while (cursor < buf.length) {
    const nl = buf.indexOf(10, cursor)
    if (nl === -1) {
      // Riga incompleta a fine file: non avanzare oltre l'ultima riga valida.
      break
    }
    const rawLine = buf.subarray(cursor, nl).toString('utf8').replace(/\r$/, '').trim()
    cursor = nl + 1
    if (!rawLine) {
      validByteEnd = offset + cursor
      continue
    }
    try {
      lines.push(JSON.parse(rawLine))
    } catch {
      anomalies++
    }
    validByteEnd = offset + cursor
  }

  return { lines, nextOffset: validByteEnd, fileSize: st.size, mtimeMs: st.mtimeMs, rotated, anomalies }
}

function ensureProjectRow(db, analyticsDir, projectInfo, excludedSet) {
  const rootHash = projectInfo.rootHash || projectRootHash(projectInfo.path)
  if (excludedSet.has(rootHash) || isExcluded(db, 'project', rootHash)) {
    return null
  }
  const id = `proj:${rootHash.slice(0, 16)}`
  const pseudo = pseudonym(analyticsDir, 'project', rootHash)
  const now = new Date().toISOString()
  const displayName = projectInfo.displayName || basename(projectInfo.path) || 'progetto'
  const kind = projectInfo.kind || (fs.existsSync(join(projectInfo.path, '.git')) ? 'git' : 'folder')
  db.prepare(`
    INSERT INTO projects (id, pseudonym, root_hash, display_name, kind, included, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 1, ?, ?)
    ON CONFLICT(root_hash) DO UPDATE SET
      display_name = excluded.display_name,
      kind = excluded.kind,
      updated_at = excluded.updated_at
  `).run(id, pseudo, rootHash, displayName, kind, now, now)
  const row = db.prepare('SELECT id, included FROM projects WHERE root_hash = ?').get(rootHash)
  if (!row || row.included === 0) return null
  return row.id
}

function ensureThreadPlaceholder(db, analyticsDir, threadKey, projectId, startedAt, isOrchestrated = 1) {
  if (!threadKey) return null
  const pseudo = pseudonym(analyticsDir, 'chat', threadKey)
  const id = `thread:${threadKey.slice(0, 24)}`
  db.prepare(`
    INSERT INTO threads (id, pseudonym, project_id, source, started_at, updated_at, is_orchestrated)
    VALUES (?, ?, ?, 'orchestrator', ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      project_id = COALESCE(threads.project_id, excluded.project_id),
      is_orchestrated = MAX(threads.is_orchestrated, excluded.is_orchestrated),
      updated_at = COALESCE(excluded.updated_at, threads.updated_at)
  `).run(id, pseudo, projectId, startedAt, startedAt, isOrchestrated)
  return id
}

function getImportCheckpoint(db, source, fileKey) {
  return db
    .prepare('SELECT byte_offset, file_size, mtime_ms FROM imports WHERE source = ? AND file_key = ?')
    .get(source, fileKey)
}

function saveImportCheckpoint(db, source, fileKey, { byteOffset = 0, fileSize = 0, mtimeMs = 0, records = 0, anomalies = 0, error = null }) {
  db.prepare(`
    INSERT INTO imports (source, file_key, byte_offset, file_size, mtime_ms, last_valid_line, parser_version, records_imported, anomalies_count, last_error, updated_at)
    VALUES (?, ?, ?, ?, ?, 0, '2', ?, ?, ?, ?)
    ON CONFLICT(source, file_key) DO UPDATE SET
      byte_offset = excluded.byte_offset,
      file_size = excluded.file_size,
      mtime_ms = excluded.mtime_ms,
      records_imported = imports.records_imported + excluded.records_imported,
      anomalies_count = imports.anomalies_count + excluded.anomalies_count,
      last_error = excluded.last_error,
      updated_at = excluded.updated_at
  `).run(source, fileKey, byteOffset, fileSize, mtimeMs, records, anomalies, error, new Date().toISOString())
}

export function importOrchestrator({ db, codexHome, settings = loadSettings(codexHome), extraProjectRoots = [] }) {
  const paths = resolveAnalyticsPaths(codexHome)
  const analyticsDir = paths.analyticsDir
  const excludedSet = new Set(settings?.excludedProjects || [])

  const stats = {
    source: 'orchestrator',
    projectsScanned: 0,
    runsImported: 0,
    attemptsImported: 0,
    eventsImported: 0,
    feedbackImported: 0,
    globalSamplesImported: 0,
    globalSamplesSkippedDuplicate: 0,
    anomalies: 0,
  }
  if (!settings || settings.enabled === false || settings.syncPaused
      || settings.sources?.orchestrator === false) {
    return { ...stats, skipped: true }
  }

  const projectMap = new Map()
  for (const p of listRegisteredProjects(codexHome)) {
    if (p?.path && fs.existsSync(p.path)) {
      projectMap.set(p.rootHash || projectRootHash(p.path), p)
    }
  }
  for (const root of extraProjectRoots) {
    if (root && fs.existsSync(root)) {
      const rh = projectRootHash(root)
      if (!projectMap.has(rh)) {
        projectMap.set(rh, {
          rootHash: rh,
          path: root,
          displayName: basename(root) || 'progetto',
          kind: fs.existsSync(join(root, '.git')) ? 'git' : 'folder',
        })
      }
    }
  }

  // Insieme delle chiavi locali [run, attempt] per deduplicare e riconciliare lo storico globale.
  const localAttemptHashes = new Set()
  const excludedAttemptHashes = new Set()
  const excludedRunIds = new Set()
  const orchCutoff = getSourceCutoff(db, 'orchestrator')

  // REV7-06: carica gli hash pseudonimizzati dei campioni esclusi persistiti da cli.mjs
  // così anche se la directory del progetto viene spostata/scollegata l'esclusione resta attiva.
  const excludedSamplesFile = join(analyticsDir, 'excluded-samples.jsonl')
  if (fs.existsSync(excludedSamplesFile)) {
    try {
      rejectLink(excludedSamplesFile)
      const lines = fs.readFileSync(excludedSamplesFile, 'utf8').split(/\r?\n/)
      for (const raw of lines) {
        const t = raw.trim()
        if (!t) continue
        try {
          const obj = JSON.parse(t)
          if (typeof obj?.sampleHash === 'string' && /^[a-f0-9]{64}$/.test(obj.sampleHash)) {
            excludedAttemptHashes.add(obj.sampleHash)
          }
        } catch {}
      }
    } catch {}
  }

  const collectRunAttemptHashes = (state, runId, targetSet) => {
    if (!state || !runId) return
    const totalAtt = Math.max(Number(state.attempt || 1), Array.isArray(state.observations) ? state.observations.length : 0)
    for (let att = 1; att <= totalAtt; att++) {
      targetSet.add(sha256Hex([runId, att]))
    }
    if (Array.isArray(state.observations)) {
      for (const obs of state.observations) {
        if (Number.isInteger(obs?.attempt)) {
          targetSet.add(sha256Hex([runId, obs.attempt]))
        }
      }
    }
  }

  db.exec('BEGIN IMMEDIATE;')
  try {
    // 1. Progetti locali
    for (const projInfo of projectMap.values()) {
      const projRootHash = projInfo.rootHash || projectRootHash(projInfo.path)
      const runsDir = join(projInfo.path, '.orchestrator', 'runs')
      const projectId = ensureProjectRow(db, analyticsDir, projInfo, excludedSet)
      if (!projectId) {
        // REV6-03: se il progetto è escluso, raccogli in read-only gli hash dei suoi tentativi
        // per impedire che vengano importati attraverso lo storico globale.
        try {
          rejectLink(runsDir)
          if (fs.existsSync(runsDir)) {
            for (const e of fs.readdirSync(runsDir, { withFileTypes: true })) {
              if (!e.isFile() || !UUID_JSON_RE.test(e.name)) continue
              const runId = e.name.slice(0, -5)
              const stObj = readJsonOptional(join(runsDir, e.name))
              if (stObj && stObj.run === runId) {
                collectRunAttemptHashes(stObj, runId, excludedAttemptHashes)
                excludedRunIds.add(runId)
              }
            }
          }
        } catch {}
        continue
      }
      try {
        rejectLink(runsDir)
      } catch {
        stats.anomalies++
        continue
      }
      if (!fs.existsSync(runsDir)) continue
      stats.projectsScanned++

      // REV2-03: passaggio deterministico in 2 fasi:
      // 1) prima tutti gli snapshot .json (runs + attempts)
      // 2) poi tutti i file .events.jsonl (events)
      const entries = fs.readdirSync(runsDir, { withFileTypes: true }).filter(e => e.isFile())
      const orderedEntries = [
        ...entries.filter(e => UUID_JSON_RE.test(e.name)),
        ...entries.filter(e => UUID_EVENTS_RE.test(e.name)),
      ]
      for (const entry of orderedEntries) {
        const name = entry.name

        // Snapshot dei run
        if (UUID_JSON_RE.test(name)) {
          const fullPath = join(runsDir, name)
          const runId = name.slice(0, -5)
          if (isExcluded(db, 'run', runId)) continue
          let st
          try {
            rejectLink(fullPath)
            st = fs.statSync(fullPath)
          } catch {
            stats.anomalies++
            continue
          }
          const fileKey = `run:${projectId}:${runId}`
          const cp = getImportCheckpoint(db, 'orchestrator', fileKey)
          let state
          try {
            state = readJsonOptional(fullPath)
          } catch {
            stats.anomalies++
            continue
          }
          if (!state || state.run !== runId) {
            stats.anomalies++
            continue
          }

          const startedAt = toIso(state.startedAt) || toIso(state.observations?.[0]?.at) || new Date(st.birthtimeMs || st.mtimeMs).toISOString()
          const updatedAt = toIso(state.updatedAt) || new Date(st.mtimeMs).toISOString()
          if (
            isProjectExcludedAt(projRootHash, startedAt, settings) ||
            isProjectExcludedAt(projRootHash, updatedAt, settings) ||
            isTimestampDisabled(startedAt, settings) ||
            isTimestampDisabled(updatedAt, settings)
          ) {
            // REV6-03: run eseguito durante esclusione/sospensione: escludi anche dallo storico globale!
            collectRunAttemptHashes(state, runId, excludedAttemptHashes)
            excludedRunIds.add(runId)
            continue
          }

          // Registra sempre gli hash dei tentativi locali anche se il file non è cambiato,
          // così la deduplica e riconciliazione con lo storico globale restano esatte.
          collectRunAttemptHashes(state, runId, localAttemptHashes)

          if (cp && cp.file_size === st.size && cp.mtime_ms === st.mtimeMs) continue
          if (orchCutoff && updatedAt <= orchCutoff) continue
          const isTerminal = ['verified', 'blocked', 'takeover', 'done', 'stop', 'review_rejected'].includes(state.action)
          const finishedAt = toIso(state.finishedAt) || (isTerminal ? updatedAt : null)
          const threadId = state.threadIdHash
            ? ensureThreadPlaceholder(db, analyticsDir, state.threadIdHash, projectId, startedAt, 1)
            : null

          const effectiveLevel = state.feedback?.level ?? state.initialLevel ?? state.score ?? null
          const totalAttempts = Math.max(Number(state.attempt || 1), Array.isArray(state.observations) ? state.observations.length : 0)
          const status = ['verified', 'done'].includes(state.action)
            ? 'verified'
            : ['takeover', 'review_rejected'].includes(state.action)
              ? state.action
              : ['blocked', 'stop'].includes(state.action)
                ? 'stopped'
                : 'active'

          db.prepare(`
            INSERT INTO runs (
              run_id, project_id, thread_id, profile, setup_name, setup_origin, config_hash,
              role, category, complexity, risk, uncertainty, score, initial_level, requested_level, effective_level,
              supervisor_model, supervisor_effort, mode, sensitive, started_at, updated_at, finished_at,
              status, final_action, total_attempts, total_corrections, total_help, schema_version
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(run_id) DO UPDATE SET
              project_id = COALESCE(excluded.project_id, runs.project_id),
              thread_id = COALESCE(excluded.thread_id, runs.thread_id),
              setup_name = COALESCE(excluded.setup_name, runs.setup_name),
              setup_origin = COALESCE(excluded.setup_origin, runs.setup_origin),
              updated_at = excluded.updated_at,
              finished_at = COALESCE(excluded.finished_at, runs.finished_at),
              status = excluded.status,
              final_action = excluded.final_action,
              total_attempts = excluded.total_attempts,
              total_corrections = excluded.total_corrections,
              total_help = excluded.total_help
          `).run(
            runId,
            projectId,
            threadId,
            state.profile || 'Adaptive',
            state.setupName || null,
            state.setupOrigin || null,
            state.policy || null,
            state.role || 'general',
            state.category || 'general',
            Number.isInteger(state.complexity) ? state.complexity : null,
            Number.isInteger(state.risk) ? state.risk : null,
            Number.isInteger(state.uncertainty) ? state.uncertainty : null,
            Number.isInteger(state.score) ? state.score : null,
            Number.isInteger(state.initialLevel) ? state.initialLevel : null,
            Number.isInteger(state.requestedLevel) ? state.requestedLevel : null,
            Number.isInteger(effectiveLevel) ? effectiveLevel : null,
            state.supervisor?.model || null,
            state.supervisor?.effort || null,
            state.mode || null,
            state.sensitive ? 1 : 0,
            startedAt,
            updatedAt,
            finishedAt,
            status,
            state.action || null,
            totalAttempts,
            Number(state.corrections || 0),
            Number(state.help || 0),
            Number(state.telemetryVersion || 1),
          )
          stats.runsImported++

          if (threadId) {
            db.prepare(`
              INSERT OR IGNORE INTO links (id, from_type, from_id, to_type, to_id, method, evidence, confidence, status, created_at)
              VALUES (?, 'run', ?, 'thread', ?, 'codex_thread_env', 'CODEX_THREAD_ID_HASH', 'exact', 'active', ?)
            `).run(`lnk:run:${runId}:thread:${threadId}`, runId, threadId, updatedAt)
          }

          const routes = Array.isArray(state.routes) ? state.routes : []
          const obsByAttempt = new Map()
          if (Array.isArray(state.observations)) {
            for (const obs of state.observations) {
              if (Number.isInteger(obs?.attempt)) obsByAttempt.set(obs.attempt, obs)
            }
          }
          const execByAttempt = new Map()
          if (Array.isArray(state.attemptExecutions)) {
            for (const rec of state.attemptExecutions) {
              if (Number.isInteger(rec?.attempt) && typeof rec?.executionStatus === 'string') {
                execByAttempt.set(rec.attempt, rec.executionStatus)
              }
            }
          }
          const maxAtt = Math.max(routes.length > 0 ? Math.min(totalAttempts, routes.length) : totalAttempts, ...[0, ...obsByAttempt.keys()])
          for (let att = 1; att <= maxAtt; att++) {
            const route = routes[att - 1] || routes[routes.length - 1] || null
            const obs = obsByAttempt.get(att) || null
            const modelId = route?.model || null
            const effort = route?.effort || null
            const outcome = obs?.outcome || (att === state.attempt && ['blocked', 'stop'].includes(state.action) ? 'stopped' : null)
            const executionStatus = execByAttempt.get(att) || (obs ? 'executed' : null)
            const assisted = outcome === 'assisted' || (att === state.attempt && state.assisted) ? 1 : 0
            const attAt = toIso(obs?.at) || (att === maxAtt ? finishedAt : null)
            const cost = Number.isFinite(obs?.cost) && obs.cost >= 0 ? obs.cost : null
            db.prepare(`
              INSERT INTO attempts (
                run_id, attempt, stage, planned_model, planned_effort, requested_model, requested_effort,
                observed_model, observed_effort, attribution_source, confidence,
                provider, finished_at, assisted, outcome, execution_status, reported_cost, source_scope
              ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'planned_only', 'unverified', ?, ?, ?, ?, ?, ?, 'project')
              ON CONFLICT(run_id, attempt) DO UPDATE SET
                planned_model = COALESCE(excluded.planned_model, attempts.planned_model),
                planned_effort = COALESCE(excluded.planned_effort, attempts.planned_effort),
                requested_model = COALESCE(excluded.requested_model, attempts.requested_model),
                requested_effort = COALESCE(excluded.requested_effort, attempts.requested_effort),
                provider = COALESCE(excluded.provider, attempts.provider),
                finished_at = COALESCE(excluded.finished_at, attempts.finished_at),
                assisted = MAX(attempts.assisted, excluded.assisted),
                outcome = COALESCE(excluded.outcome, attempts.outcome),
                execution_status = COALESCE(attempts.execution_status, excluded.execution_status),
                reported_cost = COALESCE(excluded.reported_cost, attempts.reported_cost),
                source_scope = 'project'
            `).run(
              runId,
              att,
              att === 1 ? 'initial' : 'replacement',
              modelId,
              effort,
              modelId,
              effort,
              inferProvider(modelId),
              attAt,
              assisted,
              outcome,
              executionStatus,
              cost,
            )
            stats.attemptsImported++
          }

          saveImportCheckpoint(db, 'orchestrator', fileKey, {
            byteOffset: st.size,
            fileSize: st.size,
            mtimeMs: st.mtimeMs,
            records: 1,
          })
          continue
        }

        // Flusso eventi v2 per run
        if (UUID_EVENTS_RE.test(name)) {
          const fullPath = join(runsDir, name)
          const runId = name.slice(0, -13)
          if (isExcluded(db, 'run', runId) || excludedRunIds.has(runId)) continue
          const fileKey = `events:${projectId}:${runId}`
          const cp = getImportCheckpoint(db, 'orchestrator', fileKey)
          let batch
          try {
            batch = readJsonlIncremental(fullPath, cp?.byte_offset || 0, cp?.file_size || 0)
          } catch {
            stats.anomalies++
            continue
          }
          stats.anomalies += batch.anomalies
          for (const ev of batch.lines) {
            if (!Number.isInteger(ev?.rev) || typeof ev?.type !== 'string') {
              stats.anomalies++
              continue
            }
            const evAt = toIso(ev.at)
            if (isTimestampDisabled(evAt, settings) || isProjectExcludedAt(projRootHash, evAt, settings)) continue
            const workerThreadId = ev.workerThreadHash
              ? ensureThreadPlaceholder(db, analyticsDir, ev.workerThreadHash, projectId, evAt, 1)
              : null
            db.prepare(`
              INSERT INTO events (run_id, rev, event_type, help_id, action, attempt, worker_thread_id, turn_id, at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(run_id, rev) DO NOTHING
            `).run(
              runId,
              ev.rev,
              ev.type,
              typeof ev.helpId === 'string' ? ev.helpId : null,
              typeof ev.action === 'string' ? ev.action : null,
              Number.isInteger(ev.attempt) ? ev.attempt : null,
              workerThreadId,
              typeof ev.turnId === 'string' ? ev.turnId : null,
              toIso(ev.at),
            )
            stats.eventsImported++
            if (Number.isInteger(ev.attempt)) {
              if (ev.type === 'unavailable') {
                db.prepare(`
                  UPDATE attempts SET execution_status = 'unavailable', outcome = NULL
                  WHERE run_id = ? AND attempt = ?
                `).run(runId, ev.attempt)
              } else {
                db.prepare(`
                  UPDATE attempts
                  SET execution_status = CASE WHEN execution_status = 'unavailable' THEN execution_status ELSE 'executed' END
                  WHERE run_id = ? AND attempt = ?
                `).run(runId, ev.attempt)
              }
            }
            if (workerThreadId && Number.isInteger(ev.attempt)) {
              db.prepare(`
                UPDATE attempts SET worker_thread_id = COALESCE(worker_thread_id, ?)
                WHERE run_id = ? AND attempt = ?
              `).run(workerThreadId, runId, ev.attempt)
            }
          }
          saveImportCheckpoint(db, 'orchestrator', fileKey, {
            byteOffset: batch.nextOffset,
            fileSize: batch.fileSize,
            mtimeMs: batch.mtimeMs,
            records: batch.lines.length,
            anomalies: batch.anomalies,
          })
        }
      }

      // REV7-01/02: preferenze di progetto (SOLO campi numerici/strutturati, MAI summary/commento libero!).
      // Usa ID stabile basato su `item.id` e riconcilia completamente edit, archive, restore e delete.
      const prefFile = join(runsDir, 'preferences.json')
      try {
        const existingPrefIds = db
          .prepare("SELECT id FROM feedback_summary WHERE project_id = ? AND id LIKE 'pref:proj:%'")
          .all(projectId)
          .map(r => r.id)
        const delPref = db.prepare('DELETE FROM feedback_summary WHERE id = ?')

        if (!fs.existsSync(prefFile)) {
          for (const oldId of existingPrefIds) delPref.run(oldId)
        } else {
          rejectLink(prefFile)
          const st = fs.statSync(prefFile)
          const rawPrefsText = fs.readFileSync(prefFile, 'utf8')
          const contentHash = sha256Hex(rawPrefsText)
          const fileKey = `prefs:${projectId}`
          const metaKey = `orch:prefs_hash:${projectId}`
          const prevHashRow = db.prepare('SELECT value FROM schema_meta WHERE key = ?').get(metaKey)
          if (!prevHashRow || prevHashRow.value !== contentHash) {
            const prefs = readJsonOptional(prefFile, [])
            const activeIds = new Set()
            const upsertPref = db.prepare(`
              INSERT INTO feedback_summary (id, project_id, run_id, category, dimension, rating, source, weight, model, effort, role, at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                run_id = excluded.run_id,
                category = excluded.category,
                dimension = excluded.dimension,
                rating = excluded.rating,
                source = excluded.source,
                weight = excluded.weight,
                model = excluded.model,
                effort = excluded.effort,
                role = excluded.role,
                at = excluded.at
            `)
            if (Array.isArray(prefs)) {
              for (const item of prefs) {
                if (item?.archived === true) continue
                if (item?.run && (isExcluded(db, 'run', item.run) || excludedRunIds.has(item.run))) continue
                const fbAt = toIso(item.at) || new Date(st.mtimeMs).toISOString()
                if (isTimestampDisabled(fbAt, settings) || isProjectExcludedAt(projRootHash, fbAt, settings)) continue
                const id = typeof item.id === 'string' && item.id
                  ? `pref:proj:${sha256Hex([projectId, item.id]).slice(0, 24)}`
                  : `pref:proj:${sha256Hex([projectId, item.category, item.dimension, item.run || '']).slice(0, 24)}`
                activeIds.add(id)
                upsertPref.run(
                  id,
                  projectId,
                  typeof item.run === 'string' ? item.run : null,
                  String(item.category || 'general'),
                  String(item.dimension || 'overall'),
                  Number.isInteger(item.rating) ? item.rating : null,
                  String(item.source || 'direct'),
                  item.source === 'implicit' ? 0.4 : 1.0,
                  typeof item.model === 'string' ? item.model : null,
                  typeof item.effort === 'string' ? item.effort : null,
                  typeof item.role === 'string' ? item.role : null,
                  fbAt,
                )
                stats.feedbackImported++
              }
            }
            for (const oldId of existingPrefIds) {
              if (!activeIds.has(oldId)) delPref.run(oldId)
            }
            db.prepare(`
              INSERT INTO schema_meta (key, value) VALUES (?, ?)
              ON CONFLICT(key) DO UPDATE SET value = excluded.value
            `).run(metaKey, contentHash)
            saveImportCheckpoint(db, 'orchestrator', fileKey, {
              byteOffset: st.size,
              fileSize: st.size,
              mtimeMs: st.mtimeMs,
              records: Array.isArray(prefs) ? prefs.length : 0,
            })
          }
        }
      } catch {
        stats.anomalies++
      }
    }

    // REV7-06: persisti nella tabella SQLite `exclusions` tutti gli hash dei campioni esclusi
    // così la protezione resta attiva anche se in futuro la directory del progetto diventa irraggiungibile.
    if (excludedAttemptHashes.size > 0) {
      const insExcl = db.prepare(`
        INSERT OR IGNORE INTO exclusions (entity_type, entity_key, reason, created_at)
        VALUES ('global_sample', ?, 'project_excluded', ?)
      `)
      const nowIsoEx = new Date().toISOString()
      for (const h of excludedAttemptHashes) {
        insExcl.run(h, nowIsoEx)
      }
    }

    // 2. Storico globale (deduplicato rispetto ai tentativi locali già importati)
    if (fs.existsSync(paths.historyDir)) {
      try {
        rejectLink(paths.historyDir)
        const existingLocalRows = db.prepare("SELECT run_id, attempt FROM attempts WHERE source_scope = 'project'").all()
        for (const r of existingLocalRows) {
          localAttemptHashes.add(sha256Hex([r.run_id, r.attempt]))
        }

        // REV6-04 & REV6-03: riconcilia/rimuove campioni globali sintetici già importati che corrispondono
        // a un'esecuzione locale ora disponibile oppure a un progetto/intervallo escluso.
        const obsoleteGlobalRunIds = new Set()
        for (const h of localAttemptHashes) obsoleteGlobalRunIds.add(`global:${h.slice(0, 16)}`)
        for (const h of excludedAttemptHashes) obsoleteGlobalRunIds.add(`global:${h.slice(0, 16)}`)
        if (obsoleteGlobalRunIds.size > 0) {
          const globalRuns = db.prepare("SELECT run_id FROM runs WHERE profile = 'Global'").all()
          const delGlobalAtt = db.prepare("DELETE FROM attempts WHERE run_id = ? AND source_scope = 'global'")
          const delGlobalRun = db.prepare("DELETE FROM runs WHERE run_id = ? AND profile = 'Global'")
          for (const gr of globalRuns) {
            if (obsoleteGlobalRunIds.has(gr.run_id)) {
              delGlobalAtt.run(gr.run_id)
              delGlobalRun.run(gr.run_id)
            }
          }
        }

        const files = fs.readdirSync(paths.historyDir, { withFileTypes: true })
        for (const f of files) {
          if (!f.isFile() || !GLOBAL_SAMPLE_RE.test(f.name)) continue
          const sampleHash = f.name.slice(0, -5)
          if (localAttemptHashes.has(sampleHash) || excludedAttemptHashes.has(sampleHash)) {
            stats.globalSamplesSkippedDuplicate++
            continue
          }
          if (isExcluded(db, 'global_sample', sampleHash) || isExcluded(db, 'global_sample_prefix', sampleHash.slice(0, 16))) continue
          const synthRunId = `global:${sampleHash.slice(0, 16)}`
          const fullPath = join(paths.historyDir, f.name)
          let sample
          try {
            rejectLink(fullPath)
            sample = readJsonOptional(fullPath)
          } catch {
            stats.anomalies++
            continue
          }
          if (!sample || !['initial', 'replacement'].includes(sample.stage)) {
            stats.anomalies++
            continue
          }
          const attempt = sample.stage === 'initial' ? 1 : 2
          const atIso = toIso(sample.at) || new Date().toISOString()
          if (orchCutoff && atIso <= orchCutoff) continue
          if (isTimestampDisabled(atIso, settings)) continue
          db.prepare(`
            INSERT INTO runs (
              run_id, project_id, thread_id, profile, role, category, score, risk,
              initial_level, effective_level, started_at, updated_at, finished_at, status, total_attempts
            ) VALUES (?, NULL, NULL, 'Global', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(run_id) DO NOTHING
          `).run(
            synthRunId,
            String(sample.role || 'general'),
            String(sample.category || 'general'),
            Number.isInteger(sample.score) ? sample.score : null,
            Number.isInteger(sample.risk) ? sample.risk : null,
            Number.isInteger(sample.score) ? sample.score : null,
            Number.isInteger(sample.score) ? sample.score : null,
            atIso,
            atIso,
            atIso,
            sample.outcome === 'failed' ? 'failed' : 'verified',
            attempt,
          )
          db.prepare(`
            INSERT INTO attempts (
              run_id, attempt, stage, planned_model, planned_effort, requested_model, requested_effort,
              observed_model, observed_effort, attribution_source, confidence,
              provider, finished_at, assisted, outcome, reported_cost, source_scope
            ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'global_history', 'unverified', ?, ?, ?, ?, ?, 'global')
            ON CONFLICT(run_id, attempt) DO NOTHING
          `).run(
            synthRunId,
            attempt,
            sample.stage,
            sample.model || null,
            sample.effort || null,
            sample.model || null,
            sample.effort || null,
            inferProvider(sample.model),
            atIso,
            sample.outcome === 'assisted' ? 1 : 0,
            sample.outcome || null,
            Number.isFinite(sample.cost) && sample.cost >= 0 ? sample.cost : null,
          )
          stats.globalSamplesImported++
        }
      } catch {
        stats.anomalies++
      }
    }

    db.exec('COMMIT;')
  } catch (err) {
    try { db.exec('ROLLBACK;') } catch {}
    throw err
  }

  return stats
}
