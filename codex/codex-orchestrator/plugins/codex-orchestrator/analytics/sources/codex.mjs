import fs from 'node:fs'
import os from 'node:os'
import { basename, join, resolve } from 'node:path'
import {
  resolveAnalyticsPaths,
  rejectLink,
  pseudonym,
  sha256Hex,
  hashRawId,
  normalizeFsPath,
} from '../paths.mjs'
import { loadSqlite, isExcluded, getSourceCutoff } from '../storage/db.mjs'
import { isTimestampDisabled, isProjectExcludedAt } from '../settings.mjs'

function inferProviderFromModel(model, fallbackProvider = 'openai') {
  if (typeof model === 'string') {
    const slash = model.indexOf('/')
    if (slash > 0) {
      const prefix = model.slice(0, slash).trim()
      if (prefix) return prefix
    }
  }
  return typeof fallbackProvider === 'string' && fallbackProvider.trim() ? fallbackProvider.trim() : 'openai'
}

function isEphemeralTempPath(normalizedPath) {
  if (!normalizedPath) return true
  const norm = normalizedPath.replace(/\\/g, '/').toLowerCase()
  const tmp = normalizeFsPath(os.tmpdir()).replace(/\\/g, '/').toLowerCase()
  if (tmp && (norm === tmp || norm.startsWith(tmp + '/'))) return true
  if (norm.includes('/.codex/visualizations/') && (norm.includes('/_tmp/') || norm.endsWith('/_tmp'))) return true
  return false
}

function disambiguateDisplayName(normalizedPath, existingNames) {
  const base = basename(normalizedPath) || 'progetto'
  if (!existingNames.has(base)) return base
  const parts = normalizedPath.replace(/\\/g, '/').split('/').filter(Boolean)
  for (let take = 2; take <= Math.min(4, parts.length); take++) {
    const candidate = parts.slice(-take).join('/')
    if (!existingNames.has(candidate)) return candidate
  }
  return `${base}-${sha256Hex(normalizedPath).slice(0, 6)}`
}

function ensureCodexProject(db, analyticsDir, rawCwd, projectByRootHash, excludedProjects, isCwdExcluded, existingNames) {
  if (!rawCwd) return null
  const normalized = normalizeFsPath(String(rawCwd))
  if (!normalized || isEphemeralTempPath(normalized)) return null
  const rawHash = sha256Hex(String(rawCwd))
  const rh = sha256Hex(normalized)
  if (excludedProjects.has(rh) || excludedProjects.has(rawHash) || isExcluded(db, 'project', rh) || isExcluded(db, 'project', rawHash) || isCwdExcluded(normalized)) {
    return null
  }
  if (projectByRootHash.has(rh)) return projectByRootHash.get(rh)
  if (projectByRootHash.has(rawHash)) return projectByRootHash.get(rawHash)
  const displayName = disambiguateDisplayName(normalized, existingNames)
  const id = `proj:${rh.slice(0, 16)}`
  const pseudo = pseudonym(analyticsDir, 'project', rh)
  const kind = fs.existsSync(join(normalized, '.git')) ? 'git' : 'folder'
  const now = new Date().toISOString()
  db.prepare(`
    INSERT INTO projects (id, pseudonym, root_hash, display_name, kind, included, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 1, ?, ?)
    ON CONFLICT(root_hash) DO UPDATE SET
      updated_at = excluded.updated_at
  `).run(id, pseudo, rh, displayName, kind, now, now)
  const row = db.prepare('SELECT id, included, display_name FROM projects WHERE root_hash = ?').get(rh)
  if (!row || row.included === 0) return null
  projectByRootHash.set(rh, row.id)
  if (row.display_name) existingNames.add(row.display_name)
  return row.id
}

function toIso(val) {
  if (!val) return null
  if (typeof val === 'number' && Number.isFinite(val)) {
    const ms = val < 1e12 ? val * 1000 : val
    return new Date(ms).toISOString()
  }
  if (typeof val === 'string') {
    const d = new Date(val)
    if (!Number.isNaN(d.getTime())) return d.toISOString()
  }
  return null
}

function safeInt(v) {
  return Number.isFinite(v) && v >= 0 ? Math.round(v) : null
}

function walkJsonlFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  let entries
  try {
    rejectLink(dir)
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of entries) {
    const full = join(dir, e.name)
    if (e.isDirectory()) {
      walkJsonlFiles(full, out)
    } else if (e.isFile() && e.name.endsWith('.jsonl')) {
      out.push(full)
    }
  }
  return out
}

function readJsonlIncremental(filePath, prevOffset = 0, prevSize = 0) {
  rejectLink(filePath)
  const st = fs.statSync(filePath)
  let offset = st.size < prevOffset ? 0 : prevOffset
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
    if (nl === -1) break
    const raw = buf.subarray(cursor, nl).toString('utf8').replace(/\r$/, '').trim()
    cursor = nl + 1
    if (!raw) {
      validByteEnd = offset + cursor
      continue
    }
    try {
      lines.push(JSON.parse(raw))
    } catch {
      anomalies++
    }
    validByteEnd = offset + cursor
  }
  return { lines, nextOffset: validByteEnd, fileSize: st.size, mtimeMs: st.mtimeMs, rotated, anomalies }
}

export async function importCodexNative({ db, codexHome, settings }) {
  const paths = resolveAnalyticsPaths(codexHome)
  const analyticsDir = paths.analyticsDir
  const stats = {
    source: 'codex-native',
    enabled: settings?.sources?.codexNative === true,
    threadsImported: 0,
    edgesImported: 0,
    filesScanned: 0,
    usageImported: 0,
    duplicatesSkipped: 0,
    resetsDetected: 0,
    anomalies: 0,
  }
  if (!stats.enabled) return stats

  const projectByRootHash = new Map()
  const existingNames = new Set()
  for (const row of db.prepare('SELECT id, root_hash, display_name FROM projects WHERE included = 1').all()) {
    projectByRootHash.set(row.root_hash, row.id)
    if (row.display_name) existingNames.add(row.display_name)
  }
  const excludedProjects = new Set(settings?.excludedProjects || [])
  const codexCutoff = getSourceCutoff(db, 'codex-native')
  const isCwdExcluded = cwd => {
    if (!cwd) return false
    const rawHash = sha256Hex(String(cwd))
    const norm = normalizeFsPath(String(cwd))
    const rh = norm ? sha256Hex(norm) : rawHash
    return excludedProjects.has(rh) || excludedProjects.has(rawHash) || isExcluded(db, 'project', rh) || isExcluded(db, 'project', rawHash)
  }

  db.exec('BEGIN IMMEDIATE;')
  try {
    // 1. Sola lettura opzionale di state_5.sqlite (mai scrivere né leggere `title`!)
    if (fs.existsSync(paths.stateDb)) {
      let stateConn
      try {
        rejectLink(paths.stateDb)
        const { DatabaseSync } = await loadSqlite()
        stateConn = new DatabaseSync(paths.stateDb, { readOnly: true })
        const hasThreads = stateConn
          .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='threads'")
          .get()
        if (hasThreads) {
          const threads = stateConn
            .prepare('SELECT id, created_at, updated_at, source, model_provider, cwd FROM threads')
            .all()
          for (const t of threads) {
            if (!t?.id || isCwdExcluded(t.cwd)) continue
            const idHash = hashRawId(t.id)
            const threadId = `thread:${idHash.slice(0, 24)}`
            const pseudo = pseudonym(analyticsDir, 'chat', idHash)
            const projId = t.cwd
              ? ensureCodexProject(db, analyticsDir, t.cwd, projectByRootHash, excludedProjects, isCwdExcluded, existingNames)
              : null
            db.prepare(`
              INSERT INTO threads (id, pseudonym, project_id, source, model_provider, started_at, updated_at, is_orchestrated)
              VALUES (?, ?, ?, 'codex-native', ?, ?, ?, 0)
              ON CONFLICT(id) DO UPDATE SET
                project_id = COALESCE(threads.project_id, excluded.project_id),
                model_provider = COALESCE(excluded.model_provider, threads.model_provider),
                updated_at = COALESCE(excluded.updated_at, threads.updated_at)
            `).run(
              threadId,
              pseudo,
              projId,
              typeof t.model_provider === 'string' ? t.model_provider : 'openai',
              toIso(t.created_at),
              toIso(t.updated_at),
            )
            stats.threadsImported++
          }
        }
        const hasEdges = stateConn
          .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='thread_spawn_edges'")
          .get()
        if (hasEdges) {
          const edges = stateConn
            .prepare('SELECT parent_thread_id, child_thread_id, status FROM thread_spawn_edges')
            .all()
          for (const e of edges) {
            if (!e?.parent_thread_id || !e?.child_thread_id) continue
            const parentHash = hashRawId(e.parent_thread_id)
            const childHash = hashRawId(e.child_thread_id)
            const parentId = `thread:${parentHash.slice(0, 24)}`
            const childId = `thread:${childHash.slice(0, 24)}`
            db.prepare(`
              UPDATE threads SET parent_thread_id = ?, root_thread_id = COALESCE(root_thread_id, ?)
              WHERE id = ?
            `).run(parentId, parentId, childId)
            db.prepare(`
              INSERT OR IGNORE INTO links (id, from_type, from_id, to_type, to_id, method, evidence, confidence, status, created_at)
              VALUES (?, 'thread', ?, 'thread', ?, 'codex_spawn_edge', 'thread_spawn_edges', 'exact', 'active', ?)
            `).run(`lnk:spawn:${parentId}:${childId}`, parentId, childId, new Date().toISOString())
            stats.edgesImported++
          }
        }
      } catch {
        stats.anomalies++
      } finally {
        try { stateConn?.close() } catch {}
      }
    }

    // 2. Rollout JSONL incrementali con allowlist chiusa
    const files = [
      ...walkJsonlFiles(paths.sessionsDir),
      ...walkJsonlFiles(paths.archivedSessionsDir),
    ]
    for (const filePath of files) {
      stats.filesScanned++
      const fileKey = sha256Hex(filePath).slice(0, 24)
      const cp = db
        .prepare('SELECT byte_offset, file_size, mtime_ms FROM imports WHERE source = ? AND file_key = ?')
        .get('codex-native', fileKey)
      let batch
      try {
        batch = readJsonlIncremental(filePath, cp?.byte_offset || 0, cp?.file_size || 0)
      } catch {
        stats.anomalies++
        continue
      }
      stats.anomalies += batch.anomalies

      let currentThreadId = null
      let currentProjectId = null
      let currentCwdHash = null
      let currentModel = null
      let currentEffort = null
      let currentTurnId = null
      let currentProvider = 'openai'
      let segment = 0
      let prevTotalTokens = null
      let prevComponents = null
      let requestTurnIds = new Set()
      let fileExcluded = false
      let wasExcluded = false

      const metaKey = `codex:seg:${fileKey}`
      const savedMeta = db.prepare('SELECT value FROM schema_meta WHERE key = ?').get(metaKey)
      if (savedMeta?.value) {
        try {
          const m = JSON.parse(savedMeta.value)
          currentThreadId = m.threadId || null
          currentProjectId = m.projectId || null
          currentCwdHash = m.cwdHash || null
          currentModel = m.model || null
          currentEffort = m.effort || null
          currentTurnId = m.turnId || null
          currentProvider = m.provider || 'openai'
          segment = Number(m.segment || 0)
          prevTotalTokens = Number.isFinite(m.prevTotal) ? m.prevTotal : null
          prevComponents = m.prevComponents || null
          requestTurnIds = new Set(Array.isArray(m.requestTurnIds) ? m.requestTurnIds : [])
          wasExcluded = Boolean(m.wasExcluded || m.fileExcluded)
          // REV4-02: rivaluta SEMPRE lo stato di esclusione rispetto alle impostazioni correnti!
          if (currentCwdHash) {
            fileExcluded = excludedProjects.has(currentCwdHash) || isExcluded(db, 'project', currentCwdHash)
          } else if (currentProjectId) {
            const pRow = db.prepare('SELECT root_hash, included FROM projects WHERE id = ?').get(currentProjectId)
            fileExcluded = Boolean(pRow && (pRow.included === 0 || excludedProjects.has(pRow.root_hash) || isExcluded(db, 'project', pRow.root_hash)))
          } else {
            fileExcluded = Boolean(m.fileExcluded)
          }
        } catch {}
      }

      for (const obj of batch.lines) {
        const type = obj?.type
        const payload = obj?.payload
        if (!payload || typeof payload !== 'object') continue

        if (type === 'session_meta') {
          const normCwd = payload.cwd ? normalizeFsPath(String(payload.cwd)) : ''
          if (normCwd) currentCwdHash = sha256Hex(normCwd)
          if (isCwdExcluded(payload.cwd)) {
            fileExcluded = true
            wasExcluded = true
            continue
          }
          fileExcluded = false
          const rawTid = payload.id || payload.session_id
          if (rawTid) {
            const idHash = hashRawId(rawTid)
            currentThreadId = `thread:${idHash.slice(0, 24)}`
            const pseudo = pseudonym(analyticsDir, 'chat', idHash)
            currentProvider = typeof payload.model_provider === 'string' ? payload.model_provider : 'openai'
            if (payload.cwd) {
              currentProjectId = ensureCodexProject(db, analyticsDir, payload.cwd, projectByRootHash, excludedProjects, isCwdExcluded, existingNames) || currentProjectId
            }
            const ts = toIso(obj.timestamp || payload.timestamp) || new Date().toISOString()
            db.prepare(`
              INSERT INTO threads (id, pseudonym, project_id, source, model_provider, started_at, updated_at, is_orchestrated)
              VALUES (?, ?, ?, 'codex-native', ?, ?, ?, 0)
              ON CONFLICT(id) DO UPDATE SET
                project_id = COALESCE(threads.project_id, excluded.project_id),
                model_provider = COALESCE(excluded.model_provider, threads.model_provider),
                updated_at = COALESCE(excluded.updated_at, threads.updated_at)
            `).run(currentThreadId, pseudo, currentProjectId, currentProvider, ts, ts)
          }
          continue
        }

        if (type === 'turn_context') {
          const normCwd = payload.cwd ? normalizeFsPath(String(payload.cwd)) : ''
          if (normCwd) currentCwdHash = sha256Hex(normCwd)
          if (isCwdExcluded(payload.cwd)) {
            fileExcluded = true
            wasExcluded = true
            continue
          }
          fileExcluded = false
          if (typeof payload.turn_id === 'string') currentTurnId = payload.turn_id
          if (typeof payload.model === 'string') currentModel = payload.model
          if (typeof payload.effort === 'string') currentEffort = payload.effort
          if (payload.cwd && !currentProjectId) {
            currentProjectId = ensureCodexProject(db, analyticsDir, payload.cwd, projectByRootHash, excludedProjects, isCwdExcluded, existingNames) || null
          }
          continue
        }

        if (type === 'token_usage_record') {
          const at = toIso(obj.timestamp) || new Date().toISOString()
          if (fileExcluded) continue
          if (isProjectExcludedAt(currentCwdHash, at, settings)) continue
          const u = payload.usage || payload.turn_token_usage
          if (!u || typeof u !== 'object') continue
          const respId = typeof payload.response_id === 'string' ? payload.response_id : null
          const dedupKey = respId
            ? `codex:resp:${respId}`
            : `codex:rec:${fileKey}:${obj.ordinal ?? sha256Hex(JSON.stringify([obj.timestamp, u])).slice(0, 16)}`
          if (codexCutoff && at <= codexCutoff) continue
          if (isTimestampDisabled(at, settings)) continue
          if (isExcluded(db, 'usage_key', dedupKey)) continue
          const recTurnId = typeof payload.turn_id === 'string' ? payload.turn_id : currentTurnId
          if (recTurnId) requestTurnIds.add(recTurnId)
          const input = safeInt(u.input_tokens)
          const cached = safeInt(u.cached_input_tokens)
          const cacheWrite = safeInt(u.cache_write_input_tokens)
          const output = safeInt(u.output_tokens)
          const reasoning = safeInt(u.reasoning_output_tokens)
          const total = safeInt(u.total_tokens) ?? (input !== null && output !== null ? input + output : null)
          const recModel = typeof payload.model === 'string' ? payload.model : currentModel
          const rawRecProvider = typeof payload.model_provider === 'string'
            ? payload.model_provider
            : (typeof payload.provider === 'string' ? payload.provider : currentProvider)
          const recProvider = inferProviderFromModel(recModel, rawRecProvider)
          const recEffort = typeof payload.effort === 'string'
            ? payload.effort
            : (typeof payload.reasoning_effort === 'string' ? payload.reasoning_effort : currentEffort)
          const info = db.prepare(`
            INSERT OR IGNORE INTO usage (
              id, source, granularity, project_id, thread_id, turn_id, response_id, at,
              provider, model, effort, input_tokens, cached_input_tokens, cache_write_tokens,
              output_tokens, reasoning_tokens, total_tokens, reasoning_included,
              attribution_status, dedup_key
            ) VALUES (?, 'codex-native', 'request', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
          `).run(
            `u:${sha256Hex(dedupKey).slice(0, 24)}`,
            currentProjectId,
            currentThreadId,
            typeof payload.turn_id === 'string' ? payload.turn_id : currentTurnId,
            respId,
            at,
            recProvider,
            recModel,
            recEffort,
            input,
            cached,
            cacheWrite,
            output,
            reasoning,
            total,
            currentThreadId ? 'thread' : 'unattributed',
            dedupKey,
          )
          if (info.changes > 0) stats.usageImported++
          else stats.duplicatesSkipped++
          continue
        }

        if (type === 'event_msg' && payload.type === 'token_count') {
          const infoObj = payload.info
          if (!infoObj || typeof infoObj !== 'object') continue
          const tot = infoObj.total_token_usage
          const last = infoObj.last_token_usage
          const newTotal = safeInt(tot?.total_tokens)
          if (newTotal === null) continue
          if (prevTotalTokens !== null && newTotal === prevTotalTokens) {
            stats.duplicatesSkipped++
            continue
          }
          if (prevTotalTokens !== null && newTotal < prevTotalTokens) {
            // Reset / compattazione / riapertura: nuovo segmento, mai delta negativi.
            segment++
            prevTotalTokens = 0
            prevComponents = { input: 0, cached: 0, cacheWrite: 0, output: 0, reasoning: 0 }
            stats.resetsDetected++
          }
          const at = toIso(obj.timestamp) || new Date().toISOString()
          const skipForExclusion = fileExcluded
            || isProjectExcludedAt(currentCwdHash, at, settings)
            || Boolean(codexCutoff && at <= codexCutoff)
            || isTimestampDisabled(at, settings)

          if (skipForExclusion) {
            // REV5-03: aggiorna SOLO lo stato tecnico cumulativo senza importare nulla.
            // Così alla riattivazione non rientrano mai token consumati durante l'esclusione.
            prevTotalTokens = newTotal
            prevComponents = {
              input: safeInt(tot?.input_tokens) ?? prevComponents?.input ?? null,
              cached: safeInt(tot?.cached_input_tokens) ?? prevComponents?.cached ?? null,
              cacheWrite: safeInt(tot?.cache_write_input_tokens) ?? prevComponents?.cacheWrite ?? null,
              output: safeInt(tot?.output_tokens) ?? prevComponents?.output ?? null,
              reasoning: safeInt(tot?.reasoning_output_tokens) ?? prevComponents?.reasoning ?? null,
            }
            wasExcluded = true
            continue
          }

          let deltaTotal = prevTotalTokens === null
            ? (safeInt(last?.total_tokens) ?? newTotal)
            : newTotal - prevTotalTokens

          // Se rientriamo da un'esclusione e last_token_usage è disponibile ed è inferiore al delta,
          // usiamo last_token_usage per non recuperare eventuali delta saltati.
          const lastTotal = safeInt(last?.total_tokens)
          if (wasExcluded) {
            wasExcluded = false
            if (lastTotal !== null && deltaTotal > lastTotal) {
              deltaTotal = lastTotal
            }
          }

          const diffField = (lastVal, totVal, prevKey) => {
            const l = safeInt(lastVal)
            if (l !== null) return l
            const t = safeInt(totVal)
            if (t === null) return null
            const p = prevComponents?.[prevKey]
            return p !== null && p !== undefined ? Math.max(0, t - p) : t
          }
          const input = diffField(last?.input_tokens, tot?.input_tokens, 'input')
          const cached = diffField(last?.cached_input_tokens, tot?.cached_input_tokens, 'cached')
          const cacheWrite = diffField(last?.cache_write_input_tokens, tot?.cache_write_input_tokens, 'cacheWrite')
          const output = diffField(last?.output_tokens, tot?.output_tokens, 'output')
          const reasoning = diffField(last?.reasoning_output_tokens, tot?.reasoning_output_tokens, 'reasoning')

          prevTotalTokens = newTotal
          prevComponents = {
            input: safeInt(tot?.input_tokens) ?? prevComponents?.input ?? null,
            cached: safeInt(tot?.cached_input_tokens) ?? prevComponents?.cached ?? null,
            cacheWrite: safeInt(tot?.cache_write_input_tokens) ?? prevComponents?.cacheWrite ?? null,
            output: safeInt(tot?.output_tokens) ?? prevComponents?.output ?? null,
            reasoning: safeInt(tot?.reasoning_output_tokens) ?? prevComponents?.reasoning ?? null,
          }

          const dedupKey = `codex:tc:${fileKey}:s${segment}:t${newTotal}`
          if (isExcluded(db, 'usage_key', dedupKey)) continue
          // REV3-02: non pre-marcare superseded l'intero turno in fase di import;
          // la riconciliazione 1-a-1 per richiesta viene eseguita in reconcileLinks().
          const attrStatus = currentThreadId ? 'thread' : 'unattributed'
          const tcModel = typeof payload.model === 'string' ? payload.model : (typeof infoObj.model === 'string' ? infoObj.model : currentModel)
          const tcProvider = inferProviderFromModel(tcModel, currentProvider)
          const tcEffort = typeof payload.effort === 'string'
            ? payload.effort
            : (typeof infoObj.effort === 'string' ? infoObj.effort : (typeof payload.reasoning_effort === 'string' ? payload.reasoning_effort : currentEffort))
          const info = db.prepare(`
            INSERT OR IGNORE INTO usage (
              id, source, granularity, project_id, thread_id, turn_id, at,
              provider, model, effort, input_tokens, cached_input_tokens, cache_write_tokens,
              output_tokens, reasoning_tokens, total_tokens, reasoning_included,
              attribution_status, dedup_key
            ) VALUES (?, 'codex-native', 'turn_delta', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            `u:${sha256Hex(dedupKey).slice(0, 24)}`,
            currentProjectId,
            currentThreadId,
            currentTurnId,
            at,
            tcProvider,
            tcModel,
            tcEffort,
            input,
            cached,
            cacheWrite,
            output,
            reasoning,
            deltaTotal,
            infoObj.last_usage_includes_reasoning === false ? 0 : 1,
            attrStatus,
            dedupKey,
          )
          if (info.changes > 0) stats.usageImported++
          else stats.duplicatesSkipped++
        }
      }

      db.prepare(`
        INSERT INTO schema_meta (key, value) VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `).run(metaKey, JSON.stringify({
        threadId: currentThreadId,
        projectId: currentProjectId,
        cwdHash: currentCwdHash,
        model: currentModel,
        effort: currentEffort,
        turnId: currentTurnId,
        provider: currentProvider,
        segment,
        prevTotal: prevTotalTokens,
        prevComponents,
        requestTurnIds: [...requestTurnIds],
        fileExcluded,
        wasExcluded,
      }))

      db.prepare(`
        INSERT INTO imports (source, file_key, byte_offset, file_size, mtime_ms, last_valid_line, parser_version, records_imported, anomalies_count, updated_at)
        VALUES ('codex-native', ?, ?, ?, ?, 0, '1', ?, ?, ?)
        ON CONFLICT(source, file_key) DO UPDATE SET
          byte_offset = excluded.byte_offset,
          file_size = excluded.file_size,
          mtime_ms = excluded.mtime_ms,
          records_imported = imports.records_imported + excluded.records_imported,
          anomalies_count = imports.anomalies_count + excluded.anomalies_count,
          updated_at = excluded.updated_at
      `).run(fileKey, batch.nextOffset, batch.fileSize, batch.mtimeMs, batch.lines.length, batch.anomalies, new Date().toISOString())
    }

    db.exec('COMMIT;')
  } catch (err) {
    try { db.exec('ROLLBACK;') } catch {}
    throw err
  }

  return stats
}
