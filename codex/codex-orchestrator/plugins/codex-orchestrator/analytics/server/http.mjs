import { inspectHook } from '../../hook-status.mjs'
import plugin from '../../plugin.json' with { type: 'json' }
import http from 'node:http'
import fs from 'node:fs'
import { join, extname, normalize, resolve, relative, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto'
import { resolveAnalyticsPaths, writeJsonAtomic0600, readJsonOptional, rejectLink } from '../paths.mjs'
import { loadSettings, saveSettings } from '../settings.mjs'
import { openAnalyticsDb, deleteByFilter, readSmartAnalyticsRows } from '../storage/db.mjs'
import { importOrchestrator } from '../sources/orchestrator.mjs'
import { importReviewLoops } from '../sources/review-loop.mjs'
import { importSmart } from '../sources/smart.mjs'
import { getReviews, parseReviewFilters } from '../metrics/reviews.mjs'
import { serializeReviews, exportSmartCsv } from '../metrics/export.mjs'
import { buildSmartProjection } from '../metrics/smart.mjs'
import { computeSmartCosts } from '../metrics/smart-costs.mjs'
import { importCodexNative } from '../sources/codex.mjs'
import { importCodexRouter } from '../sources/router.mjs'
import { reconcileLinks, reconcileSmartCorrelations } from '../correlation/reconcile.mjs'
import {
  SMART_CATEGORIES,
  isVersionToken,
} from '../catalog.mjs'
import { resolveSmartProject } from '../smart-projects.mjs'
import {
  buildCostContext,
  loadPricingConfig,
  savePricingConfig,
  loadSubscriptions,
  saveSubscriptions,
  getBaselineCatalog,
  fetchOpenRouterPricingCatalog,
  buildOpenRouterPricingPatch,
  SAVINGS_MODES,
} from '../metrics/costs.mjs'
import {
  parseFilters,
  getOverview,
  getChats,
  getChatDetail,
  getProjects,
  getModels,
  getTaskAnalytics,
  getOrchestration,
  getCostsView,
  getSavingsModes,
} from '../metrics/queries.mjs'
import { buildLiveSnapshot, summarizeLiveSnapshot } from '../metrics/live.mjs'
import { exportModelsCsv, exportStrategiesCsv, exportModelMetricsCsv, exportChatsCsv } from '../metrics/export.mjs'
export { sanitizeCsvCell, toCsv } from '../metrics/export.mjs'
export { exportModelsCsv, exportStrategiesCsv, exportModelMetricsCsv, exportChatsCsv }
import { loadConfigWithMeta } from '../../config.mjs'
import { generateRecommendations, simulateRecommendationReadOnly } from '../recommendations/engine.mjs'
import { getDemoPayload } from '../demo.mjs'

const WEB_ROOT = fileURLToPath(new URL('../web/', import.meta.url))
const smartDecisionStorageKey = (projectKey, decisionId) => `${projectKey}:${decisionId}`

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
}

function sha256(str) {
  return createHash('sha256').update(str).digest('hex')
}

// ---------------------------------------------------------------------------
// V3-08 — Firma dei file di stato della vista live.
//
// Il canale SSE `/api/events` emette eventi incrementali `live_update` quando
// questa firma cambia: piani e run di `.orchestrator`, `worktrees-state.json`
// e campagne storiche `review-loops`. La firma riassume solo mtime e dimensione
// dei file: nessun contenuto viene letto o esposto.
// ---------------------------------------------------------------------------

const LIVE_WATCH_POLL_MS = 600
const LIVE_UPDATE_DEBOUNCE_MS = 300
const LIVE_WATCH_MAX_ENTRIES = 800

function collectLiveStateSignature(projectRoot, codexHome) {
  const parts = []
  const visit = (dir, depth) => {
    let entries
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries.slice(0, LIVE_WATCH_MAX_ENTRIES)) {
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue
      const full = join(dir, entry.name)
      if (entry.isFile()) {
        try {
          const stat = fs.statSync(full)
          parts.push(`${full}|${stat.mtimeMs}|${stat.size}`)
        } catch {}
      } else if (entry.isDirectory() && depth > 0) {
        parts.push(`${full}|dir`)
        visit(full, depth - 1)
      }
    }
  }
  const addFile = file => {
    try {
      const stat = fs.lstatSync(file, { throwIfNoEntry: false })
      if (stat && stat.isFile() && !stat.isSymbolicLink()) {
        parts.push(`${file}|${stat.mtimeMs}|${stat.size}`)
      }
    } catch {}
  }
  const root = typeof projectRoot === 'string' && projectRoot.length > 0 ? projectRoot : process.cwd()
  visit(join(root, '.orchestrator', 'plans'), 1)
  visit(join(root, '.orchestrator', 'runs'), 1)
  addFile(join(root, '.orchestrator', 'worktrees-state.json'))
  if (typeof codexHome === 'string' && codexHome.length > 0) {
    visit(join(codexHome, 'orchestrator', 'review-loops'), 2)
  }
  return sha256(parts.join('\n'))
}

function parseCookies(header = '') {
  const out = {}
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx < 0) continue
    const k = part.slice(0, idx).trim()
    const v = part.slice(idx + 1).trim()
    if (k) out[k] = decodeURIComponent(v)
  }
  return out
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false
  const ba = Buffer.from(a)
  const bb = Buffer.from(b)
  if (ba.length !== bb.length) return false
  return timingSafeEqual(ba, bb)
}

function isAllowedHost(hostHeader, port) {
  if (!hostHeader) return false
  const allowed = new Set([
    `127.0.0.1:${port}`,
    `localhost:${port}`,
    '127.0.0.1',
    'localhost',
  ])
  return allowed.has(hostHeader.toLowerCase())
}

function isAllowedOrigin(originHeader, port) {
  if (!originHeader) return true // Richieste dirette same-origin senza Origin
  const allowed = new Set([
    `http://127.0.0.1:${port}`,
    `http://localhost:${port}`,
  ])
  return allowed.has(originHeader.toLowerCase())
}

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    ...extraHeaders,
  })
  res.end(body)
}

function readJsonBody(req, maxBytes = 512 * 1024) {
  return new Promise((resolvePromise, reject) => {
    const chunks = []
    let len = 0
    req.on('data', chunk => {
      len += chunk.length
      if (len > maxBytes) {
        reject(new Error('Body troppo grande'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8')
        resolvePromise(text ? JSON.parse(text) : {})
      } catch {
        reject(new Error('JSON non valido'))
      }
    })
    req.on('error', reject)
  })
}

function smartFilterError(message) {
  return Object.assign(new Error(message), { code: 'INVALID_SMART_FILTER' })
}

function smartFilterText(raw, label, maxLength = 256) {
  if (raw === undefined || raw === null || raw === '') return null
  if (typeof raw !== 'string') throw smartFilterError(`Filtro Smart ${label} non valido`)
  const value = raw.trim()
  if (!value || value.length > maxLength || /[\x00-\x1f\x7f]/.test(value)) {
    throw smartFilterError(`Filtro Smart ${label} non valido`)
  }
  return value
}

export function parseSmartAnalyticsFilters(raw = {}, { now = Date.now() } = {}) {
  if (raw.project !== undefined && raw.project !== null
      && (typeof raw.project !== 'string' || raw.project.trim() === '')) {
    throw smartFilterError('Filtro Smart project non valido')
  }
  let days = null
  let fromIso = null
  if (raw.days === 'today') {
    const midnight = new Date(now)
    midnight.setHours(0,0,0,0)
    fromIso = midnight.toISOString()
  } else if (raw.days !== undefined && raw.days !== null && raw.days !== '') {
    const parsed = Number(raw.days)
    if (!Number.isFinite(parsed)) throw smartFilterError('Parametro days non valido')
    days = Math.max(1, Math.min(3650, Math.round(parsed)))
    fromIso = new Date(now - days * 86400 * 1000).toISOString()
  }

  const project = smartFilterText(raw.project, 'project')
  if (project && !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,255}$/.test(project)) {
    throw smartFilterError('Filtro Smart project non valido')
  }
  const setupVersion = smartFilterText(raw.setup, 'setup', 255)
  if (setupVersion && !isVersionToken(setupVersion)) {
    throw smartFilterError('Filtro Smart setup non valido')
  }
  const category = smartFilterText(raw.category, 'category', 64)
  if (category && !SMART_CATEGORIES.includes(category)) {
    throw smartFilterError('Filtro Smart category non valido')
  }

  return { project, days, fromIso, setupVersion, category }
}

function smartProjectSelection(db, project) {
  if (project === '__unattributed__') return { unattributed: true }
  const matches = db.prepare(
    'SELECT id, pseudonym FROM projects WHERE id = ? OR pseudonym = ? OR root_hash = ?'
  ).all(project, project, project)
  if (matches.length === 1 && matches[0].pseudonym) {
    return { projectId: matches[0].id }
  }
  const mapped = resolveSmartProject(db, project)
  if (mapped) return { projectId: mapped.id }
  const directRef = db.prepare(
    'SELECT 1 FROM smart_decisions WHERE project_ref = ? LIMIT 1'
  ).get(project)
  if (directRef) return { projectRef: project }
  return { projectKey: project }
}

/**
 * Unica pipeline di lettura e proiezione per HTTP, CLI, export e demo dati.
 * I filtri di periodo e identità vengono applicati dal lettore SQLite; il
 * risultato viene poi normalizzato dalla proiezione canonica SD-10.
 */
export function buildSmartAnalyticsProjection(db, rawFilters = {}, {
  now = Date.now(), costCtx = null,
} = {}) {
  if (!db) throw new TypeError('db obbligatorio')
  const parsed = parseSmartAnalyticsFilters(rawFilters, { now })
  const dbFilters = {}
  if (parsed.fromIso) dbFilters.fromIso = parsed.fromIso
  if (parsed.setupVersion) dbFilters.setupVersion = parsed.setupVersion
  if (parsed.category) dbFilters.category = parsed.category
  let unattributed = false
  if (parsed.project) {
    const selection = smartProjectSelection(db, parsed.project)
    if (selection.unattributed) unattributed = true
    else Object.assign(dbFilters, selection)
  }
  let rows = readSmartAnalyticsRows(db, dbFilters)
  if (unattributed) rows = rows.filter(row => row.projectRef === null)
  if (costCtx?.pricing?.versions?.length) {
    const canonical = computeSmartCosts(db, costCtx)
    rows = rows.map(row => {
      if (!row.projectKey) return row
      const key = smartDecisionStorageKey(row.projectKey, row.decisionId)
      return Object.hasOwn(canonical, key)
        ? { ...row, costsByCurrency: canonical[key] } : row
    })
  }
  return buildSmartProjection({ rows, method: 'A' })
}

export async function runFullSync(codexHome, extraProjectRoots = []) {
  const paths = resolveAnalyticsPaths(codexHome)
  const settings = loadSettings(codexHome)
  if (!settings.enabled) {
    return { skipped: true, reason: 'Raccolta locale disattivata', sources: [] }
  }
  const db = await openAnalyticsDb(paths.analyticsDir)
  try {
    const results = []
    if (settings.sources.orchestrator) {
      results.push(importOrchestrator({ db, codexHome, settings, extraProjectRoots }))
      results.push(importReviewLoops({ db, codexHome, settings, extraProjectRoots }))
    }
    if (settings.sources.codexNative) {
      results.push(await importCodexNative({ db, codexHome, settings }))
    }
    if (settings.sources.codexRouter) {
      results.push(importCodexRouter({ db, codexHome, settings }))
    }
    if (settings.sources.smart) {
      results.push(importSmart({ db, codexHome, settings }))
    }
    const reconciled = reconcileLinks(db)
    const costCtx = buildCostContext(db, codexHome)
    const smartReconciled = settings.sources.smart
      ? reconcileSmartCorrelations({ db, costCtx })
      : null
    let retentionApplied = null
    if (Number.isInteger(settings.retentionDays) && settings.retentionDays > 0) {
      const beforeIso = new Date(Date.now() - settings.retentionDays * 86400 * 1000).toISOString()
      retentionApplied = deleteByFilter(db, { beforeIso })
    }
    const summary = {
      skipped: false,
      syncedAt: new Date().toISOString(),
      sources: results,
      reconciled,
      smartReconciled,
      retentionApplied,
    }
    writeJsonAtomic0600(paths.importsSummary, summary)
    return summary
  } finally {
    db.close()
  }
}

export async function createDashboardServer({ codexHome, port = 0, extraProjectRoots = [] } = {}) {
  const paths = resolveAnalyticsPaths(codexHome)
  const sessionToken = randomBytes(32).toString('hex')
  let hookCheck
  const sseClients = new Set()
  // V3-08: la vista live proietta il lavoro in corso del progetto registrato
  // (fallback: directory corrente) senza mai leggere contenuti.
  const liveProjectRoot = extraProjectRoots.find(Boolean) ?? null

  function broadcastEvent(eventName, payload) {
    const msg = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`
    for (const res of sseClients) {
      try { res.write(msg) } catch { sseClients.delete(res) }
    }
  }

  // V3-08: sorveglianza dei file di stato per gli eventi incrementali
  // `live_update` (debounce 300 ms). La firma di base è rilevata all'avvio;
  // il polling lavora solo con client SSE connessi e non modifica alcun file.
  let liveSignature = collectLiveStateSignature(liveProjectRoot, codexHome)
  let liveDebounce = null
  let liveWatchClosed = false

  function emitLiveUpdate() {
    liveDebounce = null
    if (liveWatchClosed || sseClients.size === 0) return
    try {
      const snapshot = buildLiveSnapshot({ projectRoot: liveProjectRoot, codexHome })
      broadcastEvent('live_update', {
        ok: true,
        kind: snapshot.kind,
        schemaVersion: snapshot.schemaVersion,
        generatedAt: snapshot.generatedAt,
        revision: liveSignature,
        active: snapshot.active,
        connection: {
          state: snapshot.connection.state,
          label: snapshot.connection.label,
        },
        summary: summarizeLiveSnapshot(snapshot),
      })
    } catch {
      // Una lettura fallita non interrompe il canale SSE esistente.
    }
  }

  function scheduleLiveUpdate(signature) {
    liveSignature = signature
    if (liveDebounce) clearTimeout(liveDebounce)
    liveDebounce = setTimeout(emitLiveUpdate, LIVE_UPDATE_DEBOUNCE_MS)
  }

  const liveWatchTimer = setInterval(() => {
    if (liveWatchClosed || sseClients.size === 0) return
    const signature = collectLiveStateSignature(liveProjectRoot, codexHome)
    if (signature === liveSignature) return
    liveSignature = signature
    scheduleLiveUpdate(signature)
  }, LIVE_WATCH_POLL_MS)
  liveWatchTimer.unref?.()

  let actualPort = port

  const server = http.createServer(async (req, res) => {
    try {
      const host = req.headers.host || ''
      if (!isAllowedHost(host, actualPort)) {
        return sendJson(res, 403, { error: 'Host non consentito' })
      }
      if (!isAllowedOrigin(req.headers.origin, actualPort)) {
        return sendJson(res, 403, { error: 'Origin non consentito' })
      }

      const url = new URL(req.url || '/', `http://127.0.0.1:${actualPort}`)
      const pathname = decodeURIComponent(url.pathname)

      // Endpoint di health minimale (senza dati sensibili né cookie)
      if (req.method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, { ok: true, service: 'codex-orchestrator-dashboard', port: actualPort, version: plugin.version, pid: process.pid })
      }

      // Verifica CSRF per tutte le mutazioni
      const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)
      if (isMutation) {
        const csrfHeader = req.headers['x-csrf-token']
        const cookies = parseCookies(req.headers.cookie)
        if (!safeEqual(String(csrfHeader || ''), sessionToken) || !safeEqual(String(cookies.cxo_session || ''), sessionToken)) {
          return sendJson(res, 403, { error: 'Token CSRF mancante o non valido' })
        }
      }

      // API REST
      if (pathname.startsWith('/api/')) {
        if (pathname === '/api/session' && req.method === 'GET') {
          return sendJson(res, 200, { ok: true, csrfToken: sessionToken }, {
            'Set-Cookie': `cxo_session=${encodeURIComponent(sessionToken)}; HttpOnly; SameSite=Strict; Path=/`,
          })
        }

        if (pathname === '/api/hook-status' && req.method === 'GET') {
          // Condividi soltanto la verifica in corso tra le schede aperte.
          hookCheck ??= inspectHook(paths.codexHome).finally(() => { hookCheck = null })
          return sendJson(res, 200, await hookCheck)
        }

        if (pathname === '/api/demo' && req.method === 'GET') {
          return sendJson(res, 200, getDemoPayload())
        }

        if (pathname === '/api/events' && req.method === 'GET') {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
          })
          res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`)
          sseClients.add(res)
          req.on('close', () => sseClients.delete(res))
          return
        }

        // V3-08: snapshot JSON della vista live "Lavoro in corso". Sola
        // proiezione in lettura: conteggi, identificativi, ruoli, modelli,
        // effort, stati e date. Mai prompt, contenuti di file, credenziali o
        // trascrizioni.
        if (pathname === '/api/live' && req.method === 'GET') {
          try {
            return sendJson(res, 200, buildLiveSnapshot({ projectRoot: liveProjectRoot, codexHome }))
          } catch {
            return sendJson(res, 500, { error: 'Errore vista live' })
          }
        }

        const params = Object.fromEntries(url.searchParams.entries())
        const currentSettings = loadSettings(codexHome)
        const staleTimeoutMs = (currentSettings.staleRunTimeoutMinutes || 30) * 60000
        const filters = parseFilters({ ...params, staleTimeoutMs })

        if (pathname === '/api/sync' && req.method === 'POST') {
          const syncRes = await runFullSync(codexHome, extraProjectRoots)
          broadcastEvent('synced', syncRes)
          return sendJson(res, 200, syncRes)
        }

        if (pathname === '/api/settings' && req.method === 'GET') {
          const pricing = loadPricingConfig(codexHome)
          return sendJson(res, 200, {
            settings: loadSettings(codexHome),
            pricing,
            baselines: getBaselineCatalog(pricing),
            subscriptions: loadSubscriptions(codexHome),
            lastImport: readJsonOptional(paths.importsSummary, null),
          })
        }

        if (pathname === '/api/settings' && req.method === 'POST') {
          const body = await readJsonBody(req)
          const updated = saveSettings(body, codexHome)
          broadcastEvent('settings', { updatedAt: new Date().toISOString() })
          return sendJson(res, 200, { settings: updated })
        }

        if (pathname === '/api/pricing' && req.method === 'POST') {
          const body = await readJsonBody(req)
          const saved = savePricingConfig(body, codexHome)
          return sendJson(res, 200, { pricing: saved })
        }

        if (pathname === '/api/pricing/sync-openrouter' && req.method === 'POST') {
          try {
            const body = await readJsonBody(req).catch(() => ({}))
            const dryRun = body?.dryRun === true
            const openRouterModels = await fetchOpenRouterPricingCatalog()
            const dbSync = await openAnalyticsDb(paths.analyticsDir)
            let observedModels = []
            try {
              observedModels = dbSync.prepare('SELECT DISTINCT provider, model FROM usage WHERE model IS NOT NULL').all()
            } finally {
              dbSync.close()
            }
            try {
              const cfgMeta = loadConfigWithMeta(codexHome || undefined, liveProjectRoot || undefined)
              for (const entry of Object.values(cfgMeta.config?.tiers || {})) {
                if (entry?.model) {
                  const prov = entry.model.includes('/') ? entry.model.split('/')[0] : 'openai'
                  observedModels.push({ provider: prov, model: entry.model })
                }
              }
            } catch {}
            const existingPricing = loadPricingConfig(codexHome)
            const patch = buildOpenRouterPricingPatch(openRouterModels, {
              observedModels,
              existingPricing,
            })
            const saved = dryRun ? patch.pricing : savePricingConfig(patch.pricing, codexHome)
            return sendJson(res, 200, {
              dryRun,
              applied: !dryRun,
              pricing: saved,
              updatedCount: patch.updatedCount,
              matchedModels: patch.matchedModels,
              unmatchedModels: patch.unmatchedModels,
            })
          } catch (err) {
            return sendJson(res, 502, { error: err?.message || 'Impossibile scaricare i listini da OpenRouter' })
          }
        }

        if (pathname === '/api/subscriptions' && req.method === 'POST') {
          const body = await readJsonBody(req)
          const saved = saveSubscriptions(body, codexHome)
          return sendJson(res, 200, { subscriptions: saved })
        }

        const db = await openAnalyticsDb(paths.analyticsDir)
        try {
          const costCtx = buildCostContext(db, codexHome)
          // V3-08: riepilogo del risparmio a 3 modalità, identico al calcolo
          // di `computeSavingsSummary` / `cxo analytics savings`. `mode`
          // seleziona la vista, `baseline` il listino di confronto e `days`
          // la finestra temporale.
          if (pathname === '/api/savings' && req.method === 'GET') {
            const rawMode = typeof params.mode === 'string' && params.mode.length > 0
              ? params.mode
              : (typeof params.savingsMode === 'string' && params.savingsMode.length > 0
                  ? params.savingsMode
                  : 'all')
            if (!SAVINGS_MODES.includes(rawMode)) {
              return sendJson(res, 400, { error: `Modalità risparmio sconosciuta: ${rawMode}` })
            }
            const savingsFilters = parseFilters({ ...params, savingsMode: rawMode, staleTimeoutMs })
            try {
              return sendJson(res, 200, getSavingsModes(db, savingsFilters, costCtx, { mode: rawMode }))
            } catch (err) {
              return sendJson(res, 400, { error: err?.message || 'Parametri risparmio non validi' })
            }
          }
          const smartExport = pathname === '/api/export/smart.csv'
            || pathname === '/api/export/smart.json'
          if ((pathname === '/api/analytics/smart' || smartExport) && req.method === 'GET') {
            let projection
            try {
              projection = buildSmartAnalyticsProjection(db, params, { costCtx })
            } catch (err) {
              if (err?.code === 'INVALID_SMART_FILTER') {
                return sendJson(res, 400, { error: err.message })
              }
              throw err
            }
            if (pathname === '/api/analytics/smart') {
              return sendJson(res, 200, projection)
            }
            if (pathname.endsWith('.csv')) {
              res.writeHead(200, {
                'Content-Type': 'text/csv; charset=utf-8',
                'Content-Disposition': 'attachment; filename="codex-orchestrator-smart.csv"',
                'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff',
                'X-Frame-Options': 'DENY',
              })
              return res.end(exportSmartCsv(projection))
            }
            res.writeHead(200, {
              'Content-Type': 'application/json; charset=utf-8',
              'Content-Disposition': 'attachment; filename="codex-orchestrator-smart.json"',
              'Cache-Control': 'no-store',
              'X-Content-Type-Options': 'nosniff',
              'X-Frame-Options': 'DENY',
            })
            return res.end(JSON.stringify(projection, null, 2))
          }

          const reviewPath = pathname.match(/^\/api\/(?:reviews(?:\/([^/]+))?|export\/(reviews\.json|reviews\.csv|review-findings\.csv))$/)
          if (reviewPath && req.method === 'GET') {
            const [, id, format] = reviewPath
            let query
            try {
              query = parseReviewFilters(id ? { ...params, campaignId: id, page: 1 } : params)
            } catch {
              return sendJson(res, 400, { error: 'Filtri review non validi' })
            }
            const report = getReviews(db, query, costCtx, currentSettings, Boolean(format))
            if (id && !report.total) return sendJson(res, 404, { error: 'Campagna non trovata' })
            if (!format) return sendJson(res, 200, report)
            res.writeHead(200, {
              'Content-Type': (format.endsWith('.csv') ? 'text/csv' : 'application/json') + '; charset=utf-8',
              'Content-Disposition': 'attachment; filename="' + format + '"',
              'Cache-Control': 'no-store',
              'X-Content-Type-Options': 'nosniff',
            })
            return res.end(serializeReviews(report, format))
          }

          if (pathname === '/api/overview' && req.method === 'GET') {
            return sendJson(res, 200, getOverview(db, filters, costCtx))
          }
          if (pathname === '/api/chats' && req.method === 'GET') {
            return sendJson(res, 200, getChats(db, filters, costCtx))
          }
          if (pathname.startsWith('/api/chats/') && req.method === 'GET') {
            let threadId = pathname.slice('/api/chats/'.length)
            try { threadId = decodeURIComponent(threadId) } catch {}
            const detail = getChatDetail(db, threadId, costCtx, { filters, staleTimeoutMs })
            if (!detail) return sendJson(res, 404, { error: 'Chat non trovata' })
            return sendJson(res, 200, detail)
          }
          if (pathname === '/api/projects' && req.method === 'GET') {
            return sendJson(res, 200, getProjects(db, filters, costCtx))
          }
          if (pathname === '/api/models' && req.method === 'GET') {
            const modelsData = getModels(db, filters, costCtx)
            let activePreset = null
            let presetTiers = null
            try {
              const cfgMeta = loadConfigWithMeta(codexHome || undefined, liveProjectRoot || undefined)
              activePreset = cfgMeta.config.preset
              presetTiers = cfgMeta.config.tiers
            } catch {}
            return sendJson(res, 200, { ...modelsData, activePreset, presetTiers })
          }
          if (pathname === '/api/tasks' && req.method === 'GET') {
            return sendJson(res, 200, getTaskAnalytics(db, filters))
          }
          if (pathname === '/api/costs' && req.method === 'GET') {
            return sendJson(res, 200, getCostsView(db, filters, costCtx))
          }
          if (pathname === '/api/orchestration' && req.method === 'GET') {
            return sendJson(res, 200, getOrchestration(db, filters, costCtx))
          }
          if (pathname === '/api/recommendations' && req.method === 'GET') {
            const settings = loadSettings(codexHome)
            return sendJson(res, 200, generateRecommendations(db, {
              minSamples: filters.minSamples || settings.minSamples || 10,
              days: filters.days,
              projectId: filters.projectId,
              scope: filters.scope,
              mode: filters.recMode || (filters.scope === 'project' ? 'project' : 'global'),
              codexHome,
              costCtx,
              projectRoot: liveProjectRoot,
            }))
          }
          if (pathname === '/api/recommendations/simulate' && req.method === 'POST') {
            const body = await readJsonBody(req)
            const settings = loadSettings(codexHome)
            const simDays = body?.days !== undefined && body?.days !== null && body?.days !== ''
              ? Number(body.days)
              : filters.days
            const simScope = body?.scope || filters.scope
            const simProjectId = body?.projectId !== undefined ? body.projectId : filters.projectId
            const simMode = body?.mode || filters.recMode || (simScope === 'project' ? 'project' : 'global')
            const all = generateRecommendations(db, {
              minSamples: settings.minSamples || 10,
              days: Number.isFinite(simDays) ? simDays : null,
              projectId: simProjectId,
              scope: simScope,
              mode: simMode,
            })
            const rec = all.items.find(r => r.id === body?.id)
            return sendJson(res, 200, simulateRecommendationReadOnly(db, rec))
          }
          if (pathname === '/api/delete' && req.method === 'POST') {
            const body = await readJsonBody(req)
            const result = deleteByFilter(db, {
              projectId: typeof body.projectId === 'string' ? body.projectId : null,
              source: typeof body.source === 'string' ? body.source : null,
              beforeIso: typeof body.beforeIso === 'string' ? body.beforeIso : null,
              all: body.all === true,
            })
            broadcastEvent('deleted', result)
            return sendJson(res, 200, result)
          }
          if ((pathname === '/api/export/csv' || pathname === '/api/export/strategies.csv' || pathname === '/api/export/models.csv') && req.method === 'GET') {
            const data = getModels(db, filters, costCtx)
            const modelsCsv = pathname === '/api/export/models.csv'
            const csv = modelsCsv ? exportModelMetricsCsv(data) : exportStrategiesCsv(data)
            res.writeHead(200, {
              'Content-Type': 'text/csv; charset=utf-8',
              'Content-Disposition': modelsCsv
                ? 'attachment; filename="codex-orchestrator-models.csv"'
                : 'attachment; filename="codex-orchestrator-strategies.csv"',
              'Cache-Control': 'no-store',
              'X-Content-Type-Options': 'nosniff',
            })
            return res.end(csv)
          }
          if (pathname === '/api/export/chats.csv' && req.method === 'GET') {
            const csv = exportChatsCsv(getChats(db, filters, costCtx))
            res.writeHead(200, {
              'Content-Type': 'text/csv; charset=utf-8',
              'Content-Disposition': 'attachment; filename="codex-orchestrator-chats.csv"',
              'Cache-Control': 'no-store',
              'X-Content-Type-Options': 'nosniff',
            })
            return res.end(csv)
          }
          if (pathname === '/api/export/json' && req.method === 'GET') {
            const overview = getOverview(db, filters, costCtx)
            const savings = getSavingsModes(db, filters, costCtx, { mode: 'all' })
            const models = getModels(db, filters, costCtx)
            const projects = getProjects(db, filters, costCtx)
            const chats = getChats(db, filters, costCtx)
            const recommendations = generateRecommendations(db, {
              minSamples: currentSettings.minSamples || 10,
              days: filters.days,
              projectId: filters.projectId,
              scope: filters.scope,
              codexHome,
              costCtx,
              projectRoot: liveProjectRoot,
            })
            res.writeHead(200, {
              'Content-Type': 'application/json; charset=utf-8',
              'Content-Disposition': 'attachment; filename="codex-orchestrator-analytics.json"',
              'Cache-Control': 'no-store',
              'X-Content-Type-Options': 'nosniff',
            })
            return res.end(JSON.stringify({
              exportedAt: new Date().toISOString(),
              overview,
              savings,
              models,
              projects,
              chats,
              recommendations,
            }, null, 2))
          }
          return sendJson(res, 404, { error: 'Endpoint non trovato' })
        } finally {
          db.close()
        }
      }

      // File statici con protezione path traversal rigorosa
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return sendJson(res, 405, { error: 'Metodo non consentito' })
      }
      const reqRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '')
      const target = resolve(WEB_ROOT, normalize(reqRel))
      const rel = relative(resolve(WEB_ROOT), target)
      if (isAbsolute(rel) || rel.startsWith('..')) {
        return sendJson(res, 403, { error: 'Percorso non consentito' })
      }
      rejectLink(target)
      if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
        return sendJson(res, 404, { error: 'Risorsa non trovata' })
      }
      const ext = extname(target).toLowerCase()
      const headers = {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
      }
      if (rel === 'index.html') {
        headers['Set-Cookie'] = `cxo_session=${encodeURIComponent(sessionToken)}; HttpOnly; SameSite=Strict; Path=/`
        headers['Cache-Control'] = 'no-store'
      }
      res.writeHead(200, headers)
      if (req.method === 'HEAD') return res.end()
      fs.createReadStream(target).pipe(res)
    } catch (err) {
      sendJson(res, 500, { error: err?.message || 'Errore interno' })
    }
  })

  await new Promise((resolvePromise, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address()
      actualPort = typeof addr === 'object' && addr ? addr.port : port
      resolvePromise()
    })
  })

  const state = {
    version: plugin.version,
    pid: process.pid,
    port: actualPort,
    url: `http://127.0.0.1:${actualPort}`,
    startedAt: new Date().toISOString(),
    tokenHash: sha256(sessionToken),
  }

  return {
    server,
    port: actualPort,
    url: state.url,
    sessionToken,
    state,
    writeServerState() {
      writeJsonAtomic0600(paths.server, state)
    },
    clearServerState() {
      try {
        const current = readJsonOptional(paths.server, null)
        if (current?.pid === process.pid) {
          fs.rmSync(paths.server, { force: true })
        }
      } catch {}
    },
    close() {
      liveWatchClosed = true
      if (liveDebounce) clearTimeout(liveDebounce)
      clearInterval(liveWatchTimer)
      for (const res of sseClients) {
        try { res.end() } catch {}
      }
      sseClients.clear()
      return new Promise(resolvePromise => server.close(() => resolvePromise()))
    },
  }
}

async function inspectDashboard(codexHome) {
  const { server } = resolveAnalyticsPaths(codexHome)
  const info = readJsonOptional(server, null)
  if (!info || !Number.isSafeInteger(info.pid) || info.pid <= 1 ||
      !Number.isInteger(info.port) || info.port < 1 || info.port > 65535) return null
  const url = `http://127.0.0.1:${info.port}`
  const request = (path, method = 'GET') => fetch(url + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(1500),
  })
  try {
    const health = await request('/api/health')
    if (!health.ok) return null
    const body = await health.json()
    if (!body?.ok || body.service !== 'codex-orchestrator-dashboard' || body.port !== info.port ||
        (body.pid !== undefined && body.pid !== info.pid)) return null
    // Older releases have no version in health. Verify the running instance
    // against the local state before considering it for replacement.
    const session = await request('/api/session')
    if (!session.ok) return null
    const { csrfToken } = await session.json()
    if (typeof csrfToken !== 'string' || sha256(csrfToken) !== info.tokenHash) return null
    let reusable = body.version === plugin.version && info.version === plugin.version &&
      body.pid === info.pid
    if (reusable) {
      const assets = await Promise.all(['/', '/app.js', '/styles.css', '/vendor/echarts/echarts.min.js']
        .map(path => request(path, 'HEAD')))
      reusable = assets.every(res => res.ok) && assets[0].headers.get('content-type')?.startsWith('text/html')
    }
    return { ...info, url, reusable }
  } catch {
    return null
  }
}

export async function probeExistingServer(codexHome) {
  const info = await inspectDashboard(codexHome)
  return info?.reusable ? info : null
}

// Only the start command may replace a stale instance. Status and doctor are read-only.
export async function prepareDashboardStart(codexHome) {
  const info = await inspectDashboard(codexHome)
  if (!info || info.reusable) return info
  const result = await stopExistingServer(codexHome, info)
  if (!result.stopped) throw new Error(result.reason)
  return null
}

export async function stopExistingServer(codexHome, expected = null) {
  const paths = resolveAnalyticsPaths(codexHome)
  const info = await inspectDashboard(codexHome)
  if (!info) return { stopped: false, reason: 'Nessun server dashboard attivo' }
  if (info.pid === process.pid || (expected && (info.tokenHash !== expected.tokenHash ||
      info.pid !== expected.pid || info.reusable))) {
    return { stopped: false, reason: 'Istanza dashboard cambiata, riprovare.' }
  }
  try {
    process.kill(info.pid, 'SIGTERM')
    if (readJsonOptional(paths.server, null)?.tokenHash === info.tokenHash) {
      fs.rmSync(paths.server, { force: true })
    }
    return { stopped: true, pid: info.pid, port: info.port }
  } catch (err) {
    return { stopped: false, reason: err?.message || 'Impossibile arrestare il processo' }
  }
}
