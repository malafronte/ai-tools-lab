// CLI adapter for UX assistance analytics. P/cli.mjs stays owned by UX-12;
// this module can be called by analytics/index.mjs or executed directly.
//
// V3-08: oltre all'assistenza UX, questo adapter espone i comandi
// `savings` (riepilogo del risparmio a 3 modalità) e `live` (vista
// "Lavoro in corso"), con gli stessi calcoli di HTTP/UI e il supporto
// `--compact` / `CXO_COMPACT=1` fornito da P/compact.mjs.

import fs from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { resolveCodexHome, resolveAnalyticsPaths, rejectLink } from './paths.mjs'
import { loadSettings, setCollectionEnabled } from './settings.mjs'
import { openAnalyticsDb } from './storage/db.mjs'
import { buildCostContext, SAVINGS_MODES } from './metrics/costs.mjs'
import { parseFilters, getSavingsModes } from './metrics/queries.mjs'
import { buildLiveSnapshot } from './metrics/live.mjs'
import { isCompactRequested, compactOutput } from '../compact.mjs'
import {
  deleteUxAnalyticsAndView,
  getUxAnalyticsStatus,
  getUxAnalyticsView,
  selectUxRequestsPayload,
  selectUxSummaryPayload,
} from './ux-api.mjs'
import {
  serializeUxExport,
  UX_EXPORT_SCHEMA_VERSION,
} from './metrics/ux-export.mjs'
import { syncUxAnalytics } from './storage/ux-db.mjs'

const BOOLEAN_FLAGS = new Set([
  'demo', 'portable', 'all', 'exclude', 'json', 'csv', 'summary-only',
  'compact',
])
const VALUE_FLAGS = new Set([
  'from', 'to', 'project', 'project-key', 'model', 'role', 'setup',
  'h', 'help-id', 'reason', 'supervisor', 'format', 'out', 'project-root',
  'run', 'before', 'reason', 'now', 'mode', 'baseline', 'days',
])

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  throw error
}

export function parseUxCliArgs(args = []) {
  const positionals = []
  const flags = {}
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index]
    if (!token.startsWith('--')) {
      positionals.push(token)
      continue
    }
    const raw = token.slice(2)
    const equal = raw.indexOf('=')
    const key = equal >= 0 ? raw.slice(0, equal) : raw
    const inline = equal >= 0 ? raw.slice(equal + 1) : null
    if (!BOOLEAN_FLAGS.has(key) && !VALUE_FLAGS.has(key)) {
      fail('UX_CLI_UNKNOWN_FLAG', `Flag CLI UX sconosciuto: --${key}`)
    }
    if (BOOLEAN_FLAGS.has(key)) {
      if (inline !== null) {
        if (inline !== 'true' && inline !== 'false') {
          fail('UX_CLI_INVALID_FLAG', `Valore booleano non valido per --${key}`)
        }
        flags[key] = inline === 'true'
      } else {
        flags[key] = true
      }
      continue
    }
    if (inline !== null) {
      flags[key] = inline
      continue
    }
    const next = args[index + 1]
    if (next === undefined || next.startsWith('--')) {
      fail('UX_CLI_MISSING_VALUE', `Valore mancante per --${key}`)
    }
    flags[key] = next
    index += 1
  }
  return { positionals, flags }
}

function filtersFromFlags(flags) {
  return {
    ...(flags.from !== undefined ? { from: flags.from } : {}),
    ...(flags.to !== undefined ? { to: flags.to } : {}),
    ...(flags.project !== undefined
      ? { projectKey: flags.project }
      : flags['project-key'] !== undefined ? { projectKey: flags['project-key'] } : {}),
    ...(flags.model !== undefined ? { model: flags.model } : {}),
    ...(flags.role !== undefined ? { role: flags.role } : {}),
    ...(flags.setup !== undefined ? { setup: flags.setup } : {}),
    ...(flags.h !== undefined
      ? { help: flags.h }
      : flags['help-id'] !== undefined ? { help: flags['help-id'] } : {}),
    ...(flags.reason !== undefined ? { reason: flags.reason } : {}),
    ...(flags.supervisor !== undefined ? { supervisorRef: flags.supervisor } : {}),
  }
}

function uxHelp() {
  return {
    schemaVersion: UX_EXPORT_SCHEMA_VERSION,
    commands: [
      'cxo analytics assistance status [--json]',
      'cxo analytics assistance sync [--project-root DIR] [--now ISO]',
      'cxo analytics assistance summary [--demo] [filtri] [--summary-only] [--json]',
      'cxo analytics assistance requests [--demo] [filtri] [--json]',
      'cxo analytics assistance demo [filtri]',
      'cxo analytics assistance export json|portable.json|requests.csv|summary.csv [--demo] [filtri] [--out FILE]',
      'cxo analytics assistance delete --project KEY | --run ID --project KEY | --before ISO | --all',
      'cxo analytics assistance exclude --project KEY',
      'cxo analytics assistance enable|disable',
      'cxo analytics savings [--mode openai-only|hybrid|external-only|all] [--baseline CHIAVE] [--days N] [--compact] [--json]',
      'cxo analytics live [--project-root DIR] [--compact] [--json]',
    ],
    filters: [
      '--from ISO', '--to ISO (escluso)', '--project KEY', '--model ID',
      '--role worker|reviewer|supervisor', '--setup VERSION',
      '--h H1|H2|H3|other', '--reason MOTIVO', '--supervisor REF',
      '--now ISO', '--demo',
    ],
    output: 'JSON canonico tranne export CSV senza --out, che scrive il CSV su stdout.',
  }
}

function writeExportFile(outPath, payload) {
  if (typeof outPath !== 'string' || outPath.length === 0) {
    fail('UX_CLI_INVALID_FLAG', 'Percorso --out non valido')
  }
  const resolved = resolve(outPath)
  rejectLink(dirname(resolved))
  rejectLink(resolved)
  fs.writeFileSync(resolved, payload, { encoding: 'utf8', mode: 0o600 })
  return {
    exported: true,
    format: resolved.toLowerCase().endsWith('.csv') ? 'csv' : 'json',
    bytes: Buffer.byteLength(payload, 'utf8'),
  }
}

function contextProjectRoot(flags, ctx) {
  const value = flags['project-root'] ?? ctx?.root ?? null
  return typeof value === 'string' && value.length > 0 ? resolve(value) : null
}

async function emitRawOutput(payload) {
  process.stdout.write(payload, () => process.exit(0))
  return await new Promise(() => {})
}

export async function runUxAnalyticsCli(args = [], ctx = {}, { rawOutput = false } = {}) {
  if (args.includes('--help') || args.includes('-h')) return uxHelp()
  const { positionals, flags } = parseUxCliArgs(args)
  const command = positionals[0] ?? 'summary'
  if (command === 'help') return uxHelp()
  if (command === 'demo') flags.demo = true
  const compact = isCompactRequested(args, process.env)
  const codexHome = ctx?.codexHome
    ?? (typeof process.env.CODEX_HOME === 'string' && process.env.CODEX_HOME.length > 0
      ? process.env.CODEX_HOME : resolveCodexHome())
  const projectRoot = contextProjectRoot(flags, ctx)
  const filters = filtersFromFlags(flags)
  const now = flags.now ?? null

  if (command === 'status') {
    return await getUxAnalyticsStatus({ codexHome, projectRoot })
  }
  if (command === 'enable' || command === 'disable') {
    const settings = setCollectionEnabled(command === 'enable', codexHome)
    return {
      enabled: settings.enabled,
      note: command === 'enable'
        ? 'Raccolta locale riattivata senza riattivare fonti non autorizzate.'
        : 'Raccolta locale sospesa.',
    }
  }
  if (command === 'sync') {
    const result = await syncUxAnalytics({
      codexHome,
      projectRoot,
      extraProjectRoots: projectRoot ? [projectRoot] : [],
      includeSmart: null,
      now,
    })
    return result
  }
  if (command === 'delete' || command === 'exclude') {
    const projectKey = flags.project ?? flags['project-key'] ?? null
    if (command === 'exclude') {
      if (!projectKey) fail('UX_CLI_MISSING_VALUE', 'Specificare --project KEY')
      return await deleteUxAnalyticsAndView({
        codexHome,
        projectRoot,
        projectKey,
        exclude: true,
        reason: flags.reason ?? 'excluded',
        nowIso: now ?? new Date().toISOString(),
      })
    }
    return await deleteUxAnalyticsAndView({
      codexHome,
      projectRoot,
      projectKey,
      runId: flags.run ?? null,
      beforeIso: flags.before ?? null,
      all: flags.all === true,
      reason: flags.reason ?? 'deleted',
      nowIso: now ?? new Date().toISOString(),
    })
  }

  // V3-08: riepilogo del risparmio a 3 modalità. Stessi filtri, stesso
  // motore (`getSavingsModes`/`computeSavingsSummary`) e stessa forma della
  // risposta di `GET /api/savings`, così HTTP, CLI e UI restano in parità.
  if (command === 'savings') {
    const mode = typeof flags.mode === 'string' && flags.mode.trim().length > 0
      ? flags.mode.trim()
      : 'all'
    if (!SAVINGS_MODES.includes(mode)) {
      fail('UX_CLI_INVALID_FLAG', `Modalità risparmio sconosciuta: ${mode}`)
    }
    const settings = loadSettings(codexHome)
    const paths = resolveAnalyticsPaths(codexHome)
    const db = await openAnalyticsDb(paths.analyticsDir)
    try {
      const costCtx = buildCostContext(db, codexHome)
      const filters = parseFilters({
        savingsMode: mode,
        baseline: flags.baseline,
        days: flags.days,
        staleTimeoutMs: (settings.staleRunTimeoutMinutes || 30) * 60000,
      })
      const payload = getSavingsModes(db, filters, costCtx, { mode })
      return compact ? compactOutput(payload, 'analytics.savings') : payload
    } finally {
      db.close()
    }
  }

  // V3-08: snapshot della vista live "Lavoro in corso", identico a
  // `GET /api/live`. Sola proiezione in lettura: mai prompt, contenuti,
  // credenziali o trascrizioni.
  if (command === 'live') {
    const payload = buildLiveSnapshot({
      projectRoot,
      codexHome,
      now: now ?? null,
    })
    return compact ? compactOutput(payload, 'analytics.live') : payload
  }

  const demo = flags.demo === true
  if (command === 'export' || command === 'export-json' || command === 'export-csv') {
    const formatArg = positionals[1]
      ?? flags.format
      ?? (flags.csv ? 'summary.csv' : flags.json ? 'json' : 'json')
    const portable = flags.portable === true || formatArg === 'portable.json'
    const format = formatArg === 'portable'
      ? 'portable.json'
      : formatArg === 'csv' ? 'summary.csv' : formatArg
    const view = await getUxAnalyticsView({
      codexHome,
      projectRoot,
      filters,
      now,
      demo,
    })
    const payload = serializeUxExport(view, format, { portable })
    if (flags.out) return writeExportFile(flags.out, payload)
    if (format.endsWith('.csv') && rawOutput) return await emitRawOutput(payload)
    if (format.endsWith('.csv')) {
      return {
        schemaVersion: UX_EXPORT_SCHEMA_VERSION,
        format,
        content: payload,
      }
    }
    return JSON.parse(payload)
  }
  if (!['summary', 'requests', 'demo'].includes(command)) {
    fail('UX_CLI_COMMAND', `Sottocomando analytics assistance sconosciuto: ${command}`)
  }
  const view = await getUxAnalyticsView({
    codexHome,
    projectRoot,
    filters,
    now,
    demo,
  })
  if (command === 'requests') return selectUxRequestsPayload(view)
  return flags['summary-only'] === true ? selectUxSummaryPayload(view) : view
}

function isMainModule() {
  if (!process.argv[1]) return false
  try {
    return resolve(process.argv[1]).toLowerCase() === resolve(fileURLToPath(import.meta.url)).toLowerCase()
  } catch {
    return false
  }
}

if (isMainModule()) {
  runUxAnalyticsCli(process.argv.slice(2), {}, { rawOutput: true })
    .then(result => {
      if (result !== undefined && result !== null) {
        process.stdout.write(JSON.stringify(result, null, 2) + '\n')
      }
    })
    .catch(error => {
      process.stderr.write(`${error?.code ?? 'UX_CLI_ERROR'}: ${error?.message ?? 'Errore CLI UX'}\n`)
      process.exitCode = 1
    })
}
