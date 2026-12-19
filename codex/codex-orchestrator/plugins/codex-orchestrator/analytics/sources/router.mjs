import fs from 'node:fs'
import { join } from 'node:path'
import { resolveAnalyticsPaths, rejectLink, sha256Hex } from '../paths.mjs'
import { isExcluded, getSourceCutoff } from '../storage/db.mjs'
import { isTimestampDisabled } from '../settings.mjs'

function safeInt(v) {
  return Number.isFinite(v) && v >= 0 ? Math.round(v) : null
}

function toIso(val) {
  if (!val) return new Date().toISOString()
  const d = new Date(val)
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString()
}

function usdToNano(val) {
  if (!Number.isFinite(val)) return null
  return Math.round(val * 1e9)
}

function readJsonlIncremental(filePath, prevOffset = 0, prevSize = 0) {
  rejectLink(filePath)
  const st = fs.statSync(filePath)
  const rotated = st.size < prevOffset
  const offset = rotated ? 0 : prevOffset
  if (st.size === offset && prevSize === st.size) {
    return { lines: [], nextOffset: offset, fileSize: st.size, mtimeMs: st.mtimeMs, rotated: false, anomalies: 0 }
  }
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

export function importCodexRouter({ db, codexHome, settings }) {
  const paths = resolveAnalyticsPaths(codexHome)
  const stats = {
    source: 'codex-router',
    enabled: settings?.sources?.codexRouter === true,
    usageImported: 0,
    usageDuplicatesSkipped: 0,
    cacheRowsUpserted: 0,
    chargesUpserted: 0,
    anomalies: 0,
  }
  if (!stats.enabled) return stats

  const usageFile = join(paths.routerDir, 'usage-events.jsonl')
  const cacheFile = join(paths.routerDir, 'cache-requests.jsonl')
  const routerCutoff = getSourceCutoff(db, 'codex-router')
  const cacheCutoff = getSourceCutoff(db, 'codex-router-cache')

  db.exec('BEGIN IMMEDIATE;')
  try {
    // 1. usage-events.jsonl (sorgente canonica di consumo Router)
    if (fs.existsSync(usageFile)) {
      const cp = db
        .prepare("SELECT byte_offset, file_size FROM imports WHERE source = 'codex-router' AND file_key = 'usage-events'")
        .get()
      let batch
      try {
        batch = readJsonlIncremental(usageFile, cp?.byte_offset || 0, cp?.file_size || 0)
      } catch {
        batch = { lines: [], nextOffset: cp?.byte_offset || 0, fileSize: cp?.file_size || 0, mtimeMs: 0, anomalies: 1 }
      }
      stats.anomalies += batch.anomalies

      for (const row of batch.lines) {
        if (!row || typeof row !== 'object') {
          stats.anomalies++
          continue
        }
        const at = toIso(row.at)
        if (routerCutoff && at <= routerCutoff) continue
        if (isTimestampDisabled(at, settings)) continue
        const reqId = typeof row.requestId === 'string' && row.requestId.trim()
          ? row.requestId.trim()
          : null
        const dedupKey = reqId
          ? `router:req:${reqId}`
          : `router:hash:${sha256Hex([at, row.provider, row.model, row.totalTokens, row.durationMs]).slice(0, 24)}`
        if (isExcluded(db, 'usage_key', dedupKey)) continue
        const input = safeInt(row.inputTokens)
        const cached = safeInt(row.cachedInputTokens)
        const output = safeInt(row.outputTokens)
        const reasoning = safeInt(row.reasoningTokens)
        const total = safeInt(row.totalTokens) ?? (input !== null && output !== null ? input + output : null)
        const upstreamCount = Array.isArray(row.upstreamAttempts)
          ? row.upstreamAttempts.length
          : (safeInt(row.retries) !== null ? safeInt(row.retries) + 1 : 1)

        const info = db.prepare(`
          INSERT OR IGNORE INTO usage (
            id, source, granularity, project_id, thread_id, response_id, at,
            provider, model, requested_model, effort, endpoint,
            input_tokens, cached_input_tokens, output_tokens, reasoning_tokens, total_tokens,
            reasoning_included, duration_ms, first_token_ms, response_start_ms,
            http_status, status, generation_outcome, retries, upstream_attempts_count,
            failover_from, stream_aborted, attribution_status, dedup_key
          ) VALUES (?, 'codex-router', 'request', NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unattributed', ?)
        `).run(
          `u:${sha256Hex(dedupKey).slice(0, 24)}`,
          reqId,
          at,
          typeof row.provider === 'string' ? row.provider : 'unknown',
          typeof row.model === 'string' ? row.model : 'unknown',
          typeof row.failoverFrom === 'string' ? row.failoverFrom : null,
          typeof row.reasoningEffort === 'string' ? row.reasoningEffort : null,
          typeof row.provider === 'string' ? row.provider : null,
          input,
          cached,
          output,
          reasoning,
          total,
          safeInt(row.durationMs),
          safeInt(row.firstTokenMs),
          safeInt(row.responseStartMs),
          safeInt(row.httpStatus),
          safeInt(row.status),
          typeof row.generationOutcome === 'string' ? row.generationOutcome : null,
          safeInt(row.retries),
          upstreamCount,
          typeof row.failoverFrom === 'string' ? row.failoverFrom : null,
          row.streamAborted === true ? 1 : 0,
          dedupKey,
        )
        if (info.changes > 0) stats.usageImported++
        else stats.usageDuplicatesSkipped++
      }

      db.prepare(`
        INSERT INTO imports (source, file_key, byte_offset, file_size, mtime_ms, last_valid_line, parser_version, records_imported, anomalies_count, updated_at)
        VALUES ('codex-router', 'usage-events', ?, ?, ?, 0, '1', ?, ?, ?)
        ON CONFLICT(source, file_key) DO UPDATE SET
          byte_offset = excluded.byte_offset,
          file_size = excluded.file_size,
          mtime_ms = excluded.mtime_ms,
          records_imported = imports.records_imported + excluded.records_imported,
          anomalies_count = imports.anomalies_count + excluded.anomalies_count,
          updated_at = excluded.updated_at
      `).run(batch.nextOffset, batch.fileSize, batch.mtimeMs, batch.lines.length, batch.anomalies, new Date().toISOString())
    }

    // 2. cache-requests.jsonl (sorgente separata, upsert per id: mai sommata a usage-events!)
    if (fs.existsSync(cacheFile)) {
      const cp = db
        .prepare("SELECT byte_offset, file_size FROM imports WHERE source = 'codex-router-cache' AND file_key = 'cache-requests'")
        .get()
      let batch
      try {
        batch = readJsonlIncremental(cacheFile, cp?.byte_offset || 0, cp?.file_size || 0)
      } catch {
        batch = { lines: [], nextOffset: cp?.byte_offset || 0, fileSize: cp?.file_size || 0, mtimeMs: 0, anomalies: 1 }
      }
      stats.anomalies += batch.anomalies

      for (const row of batch.lines) {
        if (!row || typeof row !== 'object' || typeof row.id !== 'string' || !row.id.trim()) {
          stats.anomalies++
          continue
        }
        const cacheId = row.id.trim()
        const dedupKey = `router-cache:${cacheId}`
        const usageId = `u:${sha256Hex(dedupKey).slice(0, 24)}`
        const at = toIso(row.at)
        if (cacheCutoff && at <= cacheCutoff) continue
        if (isTimestampDisabled(at, settings)) continue
        if (isExcluded(db, 'usage_key', dedupKey)) continue
        const input = safeInt(row.inputTokens)
        const cached = safeInt(row.cachedInputTokens)

        db.prepare(`
          INSERT INTO usage (
            id, source, granularity, project_id, thread_id, response_id, at,
            provider, model, endpoint, input_tokens, cached_input_tokens,
            status, attribution_status, dedup_key
          ) VALUES (?, 'codex-router-cache', 'cache_receipt', NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'unattributed', ?)
          ON CONFLICT(dedup_key) DO UPDATE SET
            at = excluded.at,
            provider = COALESCE(excluded.provider, usage.provider),
            model = COALESCE(excluded.model, usage.model),
            endpoint = COALESCE(excluded.endpoint, usage.endpoint),
            input_tokens = COALESCE(excluded.input_tokens, usage.input_tokens),
            cached_input_tokens = COALESCE(excluded.cached_input_tokens, usage.cached_input_tokens),
            status = COALESCE(excluded.status, usage.status)
        `).run(
          usageId,
          cacheId,
          at,
          typeof row.provider === 'string' ? row.provider : null,
          typeof row.model === 'string' ? row.model : null,
          typeof row.endpoint === 'string' ? row.endpoint : null,
          input,
          cached,
          safeInt(row.status),
          dedupKey,
        )
        stats.cacheRowsUpserted++

        const hasCost = Number.isFinite(row.costUsd) && row.costUsd >= 0
        const hasDiscount = Number.isFinite(row.savingsUsd)
        if (hasCost || hasDiscount) {
          const chargeId = `chg:cache:${sha256Hex(cacheId).slice(0, 24)}`
          db.prepare(`
            INSERT INTO charges (
              id, usage_id, amount_nanodollars, currency, cost_kind, regime,
              cache_discount_nanodollars, quality, at
            ) VALUES (?, ?, ?, 'USD', 'provider_reported', ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              amount_nanodollars = COALESCE(excluded.amount_nanodollars, charges.amount_nanodollars),
              cache_discount_nanodollars = COALESCE(excluded.cache_discount_nanodollars, charges.cache_discount_nanodollars),
              quality = excluded.quality,
              at = excluded.at
          `).run(
            chargeId,
            usageId,
            hasCost ? usdToNano(row.costUsd) : null,
            typeof row.provider === 'string' ? row.provider : 'openrouter',
            hasDiscount ? usdToNano(row.savingsUsd) : null,
            row.source === 'OpenRouter generation' ? 'receipt' : 'reported',
            at,
          )
          stats.chargesUpserted++
        }
      }

      db.prepare(`
        INSERT INTO imports (source, file_key, byte_offset, file_size, mtime_ms, last_valid_line, parser_version, records_imported, anomalies_count, updated_at)
        VALUES ('codex-router-cache', 'cache-requests', ?, ?, ?, 0, '1', ?, ?, ?)
        ON CONFLICT(source, file_key) DO UPDATE SET
          byte_offset = excluded.byte_offset,
          file_size = excluded.file_size,
          mtime_ms = excluded.mtime_ms,
          records_imported = imports.records_imported + excluded.records_imported,
          anomalies_count = imports.anomalies_count + excluded.anomalies_count,
          updated_at = excluded.updated_at
      `).run(batch.nextOffset, batch.fileSize, batch.mtimeMs, batch.lines.length, batch.anomalies, new Date().toISOString())
    }

    db.exec('COMMIT;')
  } catch (err) {
    try { db.exec('ROLLBACK;') } catch {}
    throw err
  }

  return stats
}
