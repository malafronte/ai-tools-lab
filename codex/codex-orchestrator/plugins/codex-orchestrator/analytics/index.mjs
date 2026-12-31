import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { dirname } from 'node:path'
import {
  resolveCodexHome,
  resolveAnalyticsPaths,
  readJsonOptional,
  registerProjectSafe,
  projectRootHash,
  rejectLink,
} from './paths.mjs'
import { loadSettings, setCollectionEnabled } from './settings.mjs'
import { checkSqliteSupport, openAnalyticsDb } from './storage/db.mjs'
import {
  buildCostContext,
  loadPricingConfig,
  savePricingConfig,
  fetchOpenRouterPricingCatalog,
  buildOpenRouterPricingPatch,
} from './metrics/costs.mjs'
import { getReviews, parseReviewFilters } from './metrics/reviews.mjs'
import { serializeReviews } from './metrics/export.mjs'
import {
  parseFilters,
  getOverview,
  getChats,
  getProjects,
  getModels,
  getCostsView,
  getSavingsModes,
} from './metrics/queries.mjs'
import {
  exportModelsCsv,
  exportStrategiesCsv,
  exportModelMetricsCsv,
  exportChatsCsv,
  exportSmartCsv,
} from './metrics/export.mjs'
export { exportModelsCsv, exportStrategiesCsv, exportModelMetricsCsv, exportChatsCsv }
import { generateRecommendations } from './recommendations/engine.mjs'
import {
  runFullSync,
  createDashboardServer,
  probeExistingServer,
  prepareDashboardStart,
  stopExistingServer,
  buildSmartAnalyticsProjection,
} from './server/http.mjs'
import { buildSmartDemo } from './demo.mjs'
import { resolveSmartPaths } from './catalog.mjs'
import { buildLiveSnapshot } from './metrics/live.mjs'
import { isCompactRequested, compactOutput } from '../compact.mjs'

const SAVINGS_MODES = Object.freeze(['openai-only', 'hybrid', 'external-only', 'all'])
const LEGACY_COST_MODES = Object.freeze(['constant_tokens', 'historical_effort', 'per_verified_task'])
const ALLOWED_SAVINGS_MODES = Object.freeze([...SAVINGS_MODES, ...LEGACY_COST_MODES])

function openBrowser(url) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref()
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref()
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref()
    }
    return true
  } catch {
    return false
  }
}

function flagValue(args, name) {
  const eq = args.find(a => a.startsWith(`--${name}=`))
  if (eq) return eq.slice(name.length + 3)
  const idx = args.indexOf(`--${name}`)
  if (idx >= 0 && idx + 1 < args.length && !args[idx + 1].startsWith('--')) return args[idx + 1]
  return null
}

function flagPresent(args, name) {
  return args.some(arg => arg === `--${name}` || arg.startsWith(`--${name}=`))
}

function currentProjectSelector(ctx, db) {
  if (ctx.root && fs.existsSync(ctx.root)) {
    const rootHash = projectRootHash(ctx.root)
    const row = rootHash
      ? db.prepare('SELECT id FROM projects WHERE root_hash = ?').get(rootHash)
      : null
    return row?.id || '__unknown_project__'
  }
  return '__unknown_project__'
}

function smartFilterArgs(rest, ctx, db) {
  const projectPresent = flagPresent(rest, 'project')
  let project = null
  if (projectPresent) {
    const explicit = flagValue(rest, 'project')
    if (explicit === '') throw new Error('Progetto Smart non valido')
    project = explicit ?? currentProjectSelector(ctx, db)
  }
  return {
    project,
    days: flagValue(rest, 'days'),
    setup: flagValue(rest, 'setup'),
    category: flagValue(rest, 'category'),
  }
}

async function emitSmartExport(payload, { outPath = null, format }) {
  if (outPath) {
    rejectLink(dirname(outPath))
    rejectLink(outPath)
    fs.writeFileSync(outPath, payload, { encoding: 'utf8', mode: 0o600 })
    return {
      exported: true,
      format,
      outPath,
      bytes: Buffer.byteLength(payload),
    }
  }
  process.stdout.write(payload, () => process.exit(0))
  return await new Promise(() => {})
}

export async function runAnalyticsCli(cmd, args = [], ctx = {}) {
  const codexHome = resolveCodexHome()
  const paths = resolveAnalyticsPaths(codexHome)
  // V3-16: `cxo analytics savings|live` propagano `--compact` /
  // `CXO_COMPACT=1` con il tipo di payload corretto. `ctx.compact` copre
  // anche i comandi inoltrati dalla CLI centrale con il flag già rimosso.
  const compact = ctx?.compact === true || isCompactRequested(args, process.env)

  if (args.includes('--help') || args.includes('-h')) {
    return {
      commands: [
        'cxo dashboard [--no-open] [--port N]',
        'cxo dashboard stop',
        'cxo analytics status [--json]',
        'cxo analytics sync [--json]',
        'cxo analytics summary [--project] [--days N] [--json]',
        'cxo analytics models [--category CAT] [--days N] [--json]',
        'cxo analytics smart [--project [ID]] [--days N] [--setup VERSION] [--category CAT] [--demo] [--csv] [--out FILE] [--json]',
        'cxo analytics reviews [--project] [--days N] [--campaign ID] [--state STATE] [--severity P1] [--page N] [--page-size N] [--json]',
        'cxo analytics export reviews.csv|review-findings.csv|reviews.json [--project] [--days N] [--out FILE]',
        'cxo analytics export smart.csv|smart.json [--project [ID]] [--days N] [--setup VERSION] [--category CAT] [--out FILE]',
        'cxo analytics savings [--mode openai-only|hybrid|external-only|all] [--baseline astra-medium] [--days N|today] [--compact] [--json]',
        'cxo analytics live [--project-root DIR] [--compact] [--json]',
        'cxo analytics pricing show [--json]',
        'cxo analytics pricing sync-openrouter [--dry-run] [--json]',
        'cxo analytics recommendations [--days N] [--json]',
        'cxo analytics doctor [--json]',
        'cxo analytics export csv|strategies.csv|models.csv|chats.csv|chats|json [--project] [--days N] [--out FILE]',
        'cxo analytics disable',
        'cxo analytics enable',
      ],
    }
  }

  if (cmd === 'dashboard') {
    const sub = args[0]
    if (sub === 'stop') {
      return await stopExistingServer(codexHome)
    }

    const sqlite = await checkSqliteSupport()
    if (!sqlite.supported) {
      throw new Error(`SQLite non disponibile (${sqlite.version}): ${sqlite.error}`)
    }

    const noOpen = args.includes('--no-open')
    const portArg = flagValue(args, 'port')
    const requestedPort = portArg ? Number(portArg) : 0

    // Riutilizza istanza attiva se già in esecuzione
    const existing = await prepareDashboardStart(codexHome)
    if (existing) {
      if (!noOpen) openBrowser(existing.url)
      return { reused: true, url: existing.url, pid: existing.pid, port: existing.port }
    }

    if (ctx.root) registerProjectSafe(ctx.root, codexHome)
    try {
      await runFullSync(codexHome, ctx.root ? [ctx.root] : [])
    } catch {
      // L'avvio della UI procede anche con DB vuoto o sorgenti non accessibili.
    }

    const handle = await createDashboardServer({
      codexHome,
      port: Number.isInteger(requestedPort) && requestedPort >= 0 ? requestedPort : 0,
      extraProjectRoots: ctx.root ? [ctx.root] : [],
    })
    handle.writeServerState()

    const cleanup = async () => {
      handle.clearServerState()
      await handle.close()
      process.exit(0)
    }
    process.on('SIGINT', cleanup)
    process.on('SIGTERM', cleanup)

    if (!noOpen) openBrowser(handle.url)
    console.error(`Codex Orchestrator Dashboard attiva su ${handle.url} (Ctrl+C o "cxo dashboard stop" per arrestare)`)

    // Mantieni vivo il processo server finché non viene arrestato.
    await new Promise(() => {})
  }

  // Comandi analytics
  const [sub = 'status', ...rest] = args

  if (sub === 'disable') {
    const settings = setCollectionEnabled(false, codexHome)
    return { enabled: settings.enabled, sources: settings.sources, note: 'Raccolta locale sospesa.' }
  }
  if (sub === 'enable') {
    const settings = setCollectionEnabled(true, codexHome)
    return { enabled: settings.enabled, sources: settings.sources, note: 'Raccolta locale ripristinata senza riattivare fonti non autorizzate.' }
  }

  const smartExport = sub === 'export' && ['smart.csv', 'smart.json'].includes(rest[0])
  if ((sub === 'smart' || smartExport) && rest.includes('--demo')) {
    const projection = buildSmartDemo()
    const outPath = flagValue(rest, 'out')
    const format = rest.includes('--csv')
      || rest[0] === 'smart.csv'
      || (outPath && outPath.toLowerCase().endsWith('.csv'))
      ? 'csv'
      : 'json'
    if (format === 'csv') {
      return await emitSmartExport(exportSmartCsv(projection), { outPath, format })
    }
    if (outPath) {
      return await emitSmartExport(
        JSON.stringify(projection, null, 2) + '\n',
        { outPath, format }
      )
    }
    return projection
  }

  // Vista live "Lavoro in corso" — stessa proiezione di `GET /api/live`, con
  // supporto `--compact`/`CXO_COMPACT=1` e `--json`. Nessun accesso SQLite.
  if (sub === 'live') {
    const projectRoot = flagValue(rest, 'project-root') ?? ctx?.root ?? process.cwd()
    const snapshot = buildLiveSnapshot({ projectRoot, codexHome })
    return compact ? compactOutput(snapshot, 'analytics.live') : snapshot
  }

  if (sub === 'pricing') {
    const action = rest[0] || 'show'
    if (action === 'show') {
      return loadPricingConfig(codexHome)
    }
    if (action === 'sync-openrouter') {
      const dryRun = rest.includes('--dry-run')
      const openRouterModels = await fetchOpenRouterPricingCatalog()
      let observedModels = []
      if (fs.existsSync(paths.db)) {
        const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
        try {
          observedModels = db.prepare('SELECT DISTINCT provider, model FROM usage WHERE model IS NOT NULL').all()
        } finally {
          db.close()
        }
      }
      try {
        const { loadConfigWithMeta } = await import('../config.mjs')
        const cfgMeta = loadConfigWithMeta(codexHome || undefined, ctx.root || undefined)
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
      return {
        applied: !dryRun,
        dryRun,
        pricingPath: paths.pricing,
        updatedCount: patch.updatedCount,
        totalRules: saved.versions.length,
        matchedModels: patch.matchedModels,
        unmatchedModels: patch.unmatchedModels,
      }
    }
    throw new Error(`Azione pricing sconosciuta: ${action}. Usa "show" oppure "sync-openrouter".`)
  }

  const sqlite = await checkSqliteSupport()
  const settings = loadSettings(codexHome)

  if (sub === 'doctor') {
    const existing = await probeExistingServer(codexHome)
    const checks = {
      nodeVersion: process.version,
      sqlite,
      analyticsDir: paths.analyticsDir,
      dbExists: fs.existsSync(paths.db),
      settingsEnabled: settings.enabled,
      sources: {
        orchestrator: { enabled: settings.sources.orchestrator, historyExists: fs.existsSync(paths.historyDir) },
        codexNative: { enabled: settings.sources.codexNative, stateDbExists: fs.existsSync(paths.stateDb), sessionsExists: fs.existsSync(paths.sessionsDir) },
        codexRouter: { enabled: settings.sources.codexRouter, usageExists: fs.existsSync(paths.routerDir + '/usage-events.jsonl'), cacheExists: fs.existsSync(paths.routerDir + '/cache-requests.jsonl') },
        smart: { enabled: settings.sources.smart, eventsExists: fs.existsSync(resolveSmartPaths(codexHome).eventsDir) },
      },
      dashboardRunning: existing ? { pid: existing.pid, url: existing.url } : null,
      lastImport: readJsonOptional(paths.importsSummary, null),
    }
    return { ok: sqlite.supported, checks }
  }

  if (!sqlite.supported) {
    throw new Error(`node:sqlite non disponibile (${sqlite.version}): ${sqlite.error}. L'orchestrazione e gli hook restano operativi.`)
  }

  if (sub === 'status') {
    const lastImport = readJsonOptional(paths.importsSummary, null)
    const existing = await probeExistingServer(codexHome)
    let dbStats = null
    if (fs.existsSync(paths.db)) {
      const db = await openAnalyticsDb(paths.analyticsDir, { readOnly: true })
      try {
        const hasSmart = Boolean(db.prepare(
          "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'smart_decisions'"
        ).get())
        dbStats = {
          projects: db.prepare('SELECT count(*) as c FROM projects').get().c,
          threads: db.prepare('SELECT count(*) as c FROM threads').get().c,
          runs: db.prepare('SELECT count(*) as c FROM runs').get().c,
          attempts: db.prepare('SELECT count(*) as c FROM attempts').get().c,
          usage: db.prepare("SELECT count(*) as c FROM usage WHERE source != 'codex-router-cache'").get().c,
          smartDecisions: hasSmart
            ? db.prepare('SELECT count(*) as c FROM smart_decisions').get().c
            : 0,
        }
      } finally {
        db.close()
      }
    }
    return {
      enabled: settings.enabled,
      sources: settings.sources,
      dbPath: paths.db,
      dbExists: fs.existsSync(paths.db),
      dbStats,
      lastImport,
      dashboardRunning: existing ? { pid: existing.pid, url: existing.url } : null,
    }
  }

  if (sub === 'sync') {
    if (ctx.root) registerProjectSafe(ctx.root, codexHome)
    return await runFullSync(codexHome, ctx.root ? [ctx.root] : [])
  }

  const projectOnly = rest.includes('--project')
  const daysVal = flagValue(rest, 'days')
  const categoryVal = flagValue(rest, 'category')
  const baselineVal = flagValue(rest, 'baseline') || settings.defaultBaseline
  const modeVal = flagValue(rest, 'mode')

  const db = await openAnalyticsDb(paths.analyticsDir)
  try {
    const costCtx = buildCostContext(db, codexHome)
    const smartExport = sub === 'export' && ['smart.csv', 'smart.json'].includes(rest[0])
    if (sub === 'smart' || smartExport) {
      const projection = buildSmartAnalyticsProjection(db, smartFilterArgs(rest, ctx, db), { costCtx })
      const outPath = flagValue(rest, 'out')
      const format = sub === 'smart'
        ? (rest.includes('--csv') || (outPath && outPath.toLowerCase().endsWith('.csv')) ? 'csv' : 'json')
        : (rest[0] === 'smart.csv' ? 'csv' : 'json')
      if (format === 'csv') {
        return await emitSmartExport(exportSmartCsv(projection), { outPath, format })
      }
      if (outPath) {
        return await emitSmartExport(
          JSON.stringify(projection, null, 2) + '\n',
          { outPath, format }
        )
      }
      return projection
    }

    const needsCurrentProject = projectOnly || (sub === 'recommendations' && ['project', 'adaptive'].includes(modeVal))
    let projectId = null
    if (needsCurrentProject) {
      if (ctx.root && fs.existsSync(ctx.root)) {
        const rh = (await import('./paths.mjs')).projectRootHash(ctx.root)
        const row = rh ? db.prepare('SELECT id FROM projects WHERE root_hash = ?').get(rh) : null
        projectId = row?.id || '__unknown_project__'
      } else {
        projectId = '__unknown_project__'
      }
    }
    const filters = parseFilters({
      scope: needsCurrentProject ? 'project' : 'global',
      projectId,
      days: daysVal ?? undefined,
      category: categoryVal ?? undefined,
      baseline: baselineVal,
      mode: modeVal ?? undefined,
      minSamples: settings.minSamples,
      staleTimeoutMs: (settings.staleRunTimeoutMinutes || 30) * 60000,
    })

    const reviewExport = sub === 'export' && ['reviews.csv', 'review-findings.csv', 'reviews.json'].includes(rest[0])
    if (sub === 'reviews' || reviewExport) {
      const raw = {}
      for (const key of ['days', 'from', 'to', 'campaign', 'state', 'role', 'category', 'provider', 'model',
        'effort', 'severity', 'page', 'page-size', 'campaign-id', 'project-id', 'run-id', 'thread-id']) {
        const value = flagValue(rest, key)
        if (value !== null) raw[key.replace(/-(.)/g, (_, c) => c.toUpperCase())] = value
      }
      if (projectOnly) raw.projectId = projectId
      const report = getReviews(db, parseReviewFilters(raw), costCtx, settings, reviewExport)
      if (!reviewExport) return report
      const payload = serializeReviews(report, rest[0])
      const outPath = flagValue(rest, 'out')
      const format = rest[0].endsWith('.csv') ? 'csv' : 'json'
      if (outPath) {
        fs.writeFileSync(outPath, payload, { encoding: 'utf8', mode: 0o600 })
        return { exported: true, format, outPath, bytes: Buffer.byteLength(payload) }
      }
      if (format === 'json') return report
      process.stdout.write(payload, () => process.exit(0))
      return await new Promise(() => {})
    }
    if (sub === 'summary') return getOverview(db, filters, costCtx)
    if (sub === 'models') return getModels(db, filters, costCtx)
    if (sub === 'savings') {
      // V3-16: senza `--mode` il default è `all`, così il riepilogo emette
      // `savingsModes` in parità con `GET /api/savings`; `--compact` usa il
      // tipo `analytics.savings` che rimuove confronti e listini.
      // Supporta anche le tre modalità storiche di simulazione costi
      // (`constant_tokens`, `historical_effort`, `per_verified_task`).
      let savingsMode = 'all'
      let costMode = filters.mode
      if (flagPresent(rest, 'mode')) {
        const normalizedMode = typeof modeVal === 'string' ? modeVal.trim() : ''
        if (!ALLOWED_SAVINGS_MODES.includes(normalizedMode)) {
          const error = new Error(
            `Modalità risparmio sconosciuta: ${normalizedMode || '(vuota)'}. Valori ammessi: ${ALLOWED_SAVINGS_MODES.join(', ')}`
          )
          error.code = 'UX_CLI_INVALID_FLAG'
          throw error
        }
        if (SAVINGS_MODES.includes(normalizedMode)) {
          savingsMode = normalizedMode
        } else {
          costMode = normalizedMode
          savingsMode = 'all'
        }
      }
      const savingsFilters = { ...filters, mode: costMode, savingsMode }
      const payload = getCostsView(db, savingsFilters, costCtx)
      return compact ? compactOutput(payload, 'analytics.savings') : payload
    }
    if (sub === 'recommendations') {
      const recMode = ['project', 'global', 'adaptive'].includes(modeVal)
        ? modeVal
        : (projectOnly ? 'project' : 'global')
      return generateRecommendations(db, {
        minSamples: settings.minSamples,
        days: filters.days,
        projectId: filters.projectId,
        scope: filters.scope,
        mode: recMode,
        codexHome,
        costCtx,
        projectRoot: ctx.root || null,
      })
    }
    if (sub === 'export') {
      const exportKind = rest[0] || 'json'
      const format = exportKind === 'json' ? 'json' : 'csv'
      const modelMetrics = exportKind === 'models.csv' || exportKind === 'models'
      const chatsExport = exportKind === 'chats.csv' || exportKind === 'chats'
      const outPath = flagValue(rest, 'out')
      let payload
      if (format === 'csv') {
        if (chatsExport) {
          payload = exportChatsCsv(getChats(db, filters, costCtx))
        } else {
          const modelsData = getModels(db, filters, costCtx)
          payload = modelMetrics ? exportModelMetricsCsv(modelsData) : exportStrategiesCsv(modelsData)
        }
      } else {
        payload = JSON.stringify({
          exportedAt: new Date().toISOString(),
          overview: getOverview(db, filters, costCtx),
          savings: getSavingsModes(db, filters, costCtx, { mode: 'all' }),
          models: getModels(db, filters, costCtx),
          projects: getProjects(db, filters, costCtx),
          chats: getChats(db, filters, costCtx),
          recommendations: generateRecommendations(db, {
            minSamples: settings.minSamples,
            days: filters.days,
            projectId: filters.projectId,
            scope: filters.scope,
            codexHome,
            costCtx,
            projectRoot: ctx.root || null,
          }),
        }, null, 2)
      }
      if (outPath) {
        fs.writeFileSync(outPath, payload, { encoding: 'utf8', mode: 0o600 })
        return { exported: true, format, outPath, bytes: Buffer.byteLength(payload) }
      }
      if (format === 'csv') {
        process.stdout.write(payload)
        process.exit(0)
      }
      return JSON.parse(payload)
    }

    throw new Error(`Sottocomando analytics sconosciuto: ${sub}. Usa analytics --help.`)
  } finally {
    db.close()
  }
}
