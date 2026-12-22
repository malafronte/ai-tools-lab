#!/usr/bin/env node
// UX-06 / A21: runner locale a superfici chiuse per unit, integration,
// browser e full. Non accetta comandi o filtri arbitrari.
import * as fs from 'node:fs'
import {spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {delimiter, dirname, isAbsolute, join, relative, resolve, sep} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath, pathToFileURL} from 'node:url'
import {
  ERROR_CODES,
  ResourceCoordinator,
  ResourceError,
  SCHEMA_VERSION,
} from './ux-resources.mjs'

const ROOT = dirname(fileURLToPath(import.meta.url))
const WIN = process.platform === 'win32'

export const SUITE_NAMES = Object.freeze(['unit', 'integration', 'browser', 'full'])

export const EXIT_CODES = Object.freeze({
  passed: 0,
  invalid_usage: 2,
  failed: 3,
  permission_denied: 4,
  missing_prerequisite: 5,
  skipped: 6,
  error: 7,
})

const STATUS_PRIORITY = ['error', 'failed', 'permission_denied', 'missing_prerequisite', 'skipped', 'passed']
const SAFE_ENV_KEYS = [
  'PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'OS', 'PROCESSOR_ARCHITECTURE',
  'PROCESSOR_IDENTIFIER', 'NUMBER_OF_PROCESSORS', 'SYSTEMDRIVE', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TZ',
]
const NODE_REPORTER = 'tap'

const USAGE = 'Uso: node test-runner.mjs --suite unit|integration|browser|full [--json]'

function runnerError(code, message, action = '') {
  return new ResourceError(code, message, {action})
}

export function parseRunnerArgs(argv) {
  if (!Array.isArray(argv) || argv.some(value => typeof value !== 'string')) {
    throw runnerError(ERROR_CODES.RUNNER_USAGE, 'Argomenti del runner non validi.', USAGE)
  }
  if (argv.length === 1 && (argv[0] === '--help' || argv[0] === '-h')) {
    return {help: true, suite: null, json: false}
  }
  let suite = null
  let json = false
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (token === '--json') {
      if (json) throw runnerError(ERROR_CODES.RUNNER_USAGE, 'Opzione --json duplicata.', USAGE)
      json = true
      continue
    }
    if (token === '--suite' || token.startsWith('--suite=')) {
      if (suite !== null) throw runnerError(ERROR_CODES.RUNNER_USAGE, 'Suite indicata più di una volta.', USAGE)
      let value
      if (token === '--suite') {
        index += 1
        value = argv[index]
      } else {
        value = token.slice('--suite='.length)
      }
      if (!SUITE_NAMES.includes(value)) {
        throw runnerError(ERROR_CODES.RUNNER_USAGE, 'Suite non riconosciuta.', USAGE)
      }
      suite = value
      continue
    }
    throw runnerError(ERROR_CODES.RUNNER_USAGE, 'Argomento non ammesso dal runner.', USAGE)
  }
  if (!suite) throw runnerError(ERROR_CODES.RUNNER_USAGE, 'Specificare una sola suite consentita.', USAGE)
  return {help: false, suite, json}
}

function resolveTestRoot(root) {
  const raw = typeof root === 'string' && root.trim() ? resolve(root) : ''
  if (!raw) throw runnerError(ERROR_CODES.INVALID_INPUT, 'Radice del runner non valida.', 'Usare la directory del runner.')
  let stat
  try {
    stat = fs.statSync(raw)
  } catch (error) {
    throw runnerError(ERROR_CODES.PREREQUISITE_MISSING, 'Directory del runner non disponibile.', 'Verificare la distribuzione locale.')
  }
  if (!stat.isDirectory()) {
    throw runnerError(ERROR_CODES.INVALID_INPUT, 'La radice del runner deve essere una directory.', 'Usare la directory dei sorgenti.')
  }
  return fs.realpathSync(raw)
}

function discoverFiles(root, predicate, label) {
  let entries
  try {
    entries = fs.readdirSync(root, {withFileTypes: true})
  } catch (error) {
    throw runnerError(ERROR_CODES.PREREQUISITE_MISSING, `Elenco ${label} non disponibile.`, 'Verificare la distribuzione locale.')
  }
  const files = []
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!predicate(entry.name)) continue
    const full = join(root, entry.name)
    const stat = fs.lstatSync(full)
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw runnerError(ERROR_CODES.PATH_UNSAFE, `File ${label} non sicuro.`, 'Rimuovere link o elementi non regolari dalla suite.')
    }
    files.push(full)
  }
  if (files.length === 0) {
    throw runnerError(ERROR_CODES.PREREQUISITE_MISSING, `Nessun file ${label} trovato.`, 'Usare una distribuzione sorgente completa.')
  }
  return files
}

function executableOnPath(name, env) {
  const pathValue = typeof env.PATH === 'string' ? env.PATH : (typeof env.Path === 'string' ? env.Path : '')
  const dirs = pathValue.split(delimiter).map(item => item.trim().replace(/^"(.*)"$/, '$1')).filter(Boolean)
  const candidates = []
  if (WIN) {
    const extensions = (env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)
    if (/\.[A-Za-z0-9]+$/.test(name)) candidates.push(name)
    else for (const extension of extensions) candidates.push(name + extension.toLowerCase())
  } else {
    candidates.push(name)
  }
  for (const dir of dirs) {
    for (const candidate of candidates) {
      const full = join(dir, candidate)
      try {
        const stat = fs.statSync(full)
        if (stat.isFile()) return full
      } catch {}
    }
  }
  return null
}

function parentEnvValue(env, key) {
  if (Object.hasOwn(env, key)) return env[key]
  const lower = key.toLowerCase()
  for (const [name, value] of Object.entries(env)) {
    if (name.toLowerCase() === lower) return value
  }
  return undefined
}

function nativeLongPath(file) {
  if (!WIN) return file
  const absolute = resolve(file)
  if (absolute.length < 248) return absolute
  return absolute.startsWith('\\\\')
    ? `\\\\?\\UNC\\${absolute.slice(2)}`
    : `\\\\?\\${absolute}`
}

function pathKey(file) {
  const normalized = resolve(file)
  return WIN ? normalized.toLowerCase() : normalized
}

function isWithin(parent, candidate) {
  const rel = relative(resolve(parent), resolve(candidate))
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`))
}

function canonicalTempBase() {
  let raw
  try {
    raw = tmpdir()
  } catch (error) {
    throw runnerError(ERROR_CODES.PREREQUISITE_MISSING, 'Directory temporanea non disponibile.', 'Verificare os.tmpdir() prima di avviare il runner.')
  }
  let stat
  try {
    stat = fs.statSync(raw)
  } catch (error) {
    if (error?.code === 'EACCES' || error?.code === 'EPERM') {
      throw runnerError(ERROR_CODES.PERMISSION_DENIED, 'Directory temporanea non accessibile.', 'Verificare i permessi della directory temporanea autorizzata.')
    }
    throw runnerError(ERROR_CODES.PREREQUISITE_MISSING, 'Directory temporanea non disponibile.', 'Verificare os.tmpdir() prima di avviare il runner.')
  }
  if (!stat.isDirectory()) {
    throw runnerError(ERROR_CODES.PREREQUISITE_MISSING, 'La directory temporanea non è una directory.', 'Verificare os.tmpdir() prima di avviare il runner.')
  }
  try {
    return resolve(fs.realpathSync(raw))
  } catch (error) {
    throw runnerError(ERROR_CODES.PREREQUISITE_MISSING, 'Directory temporanea non risolvibile.', 'Verificare os.tmpdir() prima di avviare il runner.')
  }
}

function cleanupShortTestProfile(profile) {
  if (!profile?.path || !profile?.tempBase) return false
  const tempBase = resolve(profile.tempBase)
  const profilePath = resolve(profile.path)
  const rel = relative(tempBase, profilePath)
  if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || rel.includes(sep) || rel.includes('/') || rel.includes('\\')) {
    throw runnerError(ERROR_CODES.OWNERSHIP_MISMATCH, 'Profilo temporaneo fuori dalla directory autorizzata.', 'Non rimuovere directory temporanee non create dal runner.')
  }
  const stat = fs.lstatSync(profilePath, {throwIfNoEntry: false})
  if (!stat) return false
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    throw runnerError(ERROR_CODES.OWNERSHIP_MISMATCH, 'Profilo temporaneo sostituito da un collegamento.', 'Non seguire link durante la pulizia del profilo.')
  }
  if (pathKey(dirname(profilePath)) !== pathKey(tempBase)) {
    throw runnerError(ERROR_CODES.OWNERSHIP_MISMATCH, 'Profilo temporaneo non è figlio diretto di os.tmpdir().', 'Non rimuovere directory temporanee non create dal runner.')
  }
  const markerPath = join(profilePath, '.cxo-owner.json')
  const markerStat = fs.lstatSync(markerPath, {throwIfNoEntry: false})
  if (!markerStat || markerStat.isSymbolicLink() || !markerStat.isFile()) {
    throw runnerError(ERROR_CODES.OWNERSHIP_MISMATCH, 'Marcatore del profilo temporaneo assente.', 'Non rimuovere contenuti temporanei non attribuibili al runner.')
  }
  let marker
  try {
    marker = JSON.parse(fs.readFileSync(markerPath, 'utf8'))
  } catch {
    throw runnerError(ERROR_CODES.TAMPERED_STATE, 'Marcatore del profilo temporaneo non valido.', 'Non riutilizzare o pulire manualmente il profilo alterato.')
  }
  if (marker.schemaVersion !== SCHEMA_VERSION || marker.kind !== 'test-profile-owner' ||
    marker.token !== profile.token || marker.runId !== profile.runId) {
    throw runnerError(ERROR_CODES.OWNERSHIP_MISMATCH, 'Proprietà del profilo temporaneo non corrispondente.', 'Non rimuovere contenuti temporanei non attribuibili al runner.')
  }
  fs.rmSync(profilePath, {recursive: true, force: false})
  return true
}

function createShortTestProfile(runId) {
  const tempBase = canonicalTempBase()
  let profilePath = null
  let token = null
  let markerWritten = false
  try {
    profilePath = resolve(fs.mkdtempSync(join(tempBase, 'cxo-t-')))
    const rel = relative(tempBase, profilePath)
    if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || rel.includes(sep) || rel.includes('/') || rel.includes('\\')) {
      throw runnerError(ERROR_CODES.PATH_UNSAFE, 'Profilo temporaneo non sicuro.', 'Non usare percorsi esterni alla directory temporanea autorizzata.')
    }
    const rootStat = fs.lstatSync(profilePath)
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
      throw runnerError(ERROR_CODES.PATH_UNSAFE, 'Profilo temporaneo non sicuro.', 'Non seguire link nella directory temporanea.')
    }
    token = randomUUID()
    const markerPath = join(profilePath, '.cxo-owner.json')
    fs.writeFileSync(markerPath, JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      kind: 'test-profile-owner',
      runId,
      token,
      createdAt: new Date().toISOString(),
    }) + '\n', {flag: 'wx'})
    markerWritten = true
    const names = ['codex-home', 'home', 'data', 'temp', 'cache', 'config', 'state', 'appdata', 'localappdata']
    const paths = {}
    for (const name of names) {
      const target = join(profilePath, name)
      fs.mkdirSync(target)
      const stat = fs.lstatSync(target)
      if (stat.isSymbolicLink() || !stat.isDirectory() || !isWithin(profilePath, target)) {
        throw runnerError(ERROR_CODES.PATH_UNSAFE, 'Sottodirectory del profilo temporaneo non sicura.', 'Non seguire link nell’area temporanea.')
      }
      paths[name] = target
    }
    return {path: profilePath, tempBase, runId, token, markerPath, paths}
  } catch (error) {
    if (profilePath) {
      try {
        if (markerWritten) {
          cleanupShortTestProfile({path: profilePath, tempBase, runId, token})
        } else {
          const stat = fs.lstatSync(profilePath, {throwIfNoEntry: false})
          if (stat && stat.isDirectory() && !stat.isSymbolicLink() && isWithin(tempBase, profilePath)) {
            fs.rmSync(profilePath, {recursive: true, force: false})
          }
        }
      } catch {}
    }
    if (error instanceof ResourceError) throw error
    if (error?.code === 'EACCES' || error?.code === 'EPERM' || error?.code === 'EROFS') {
      throw runnerError(ERROR_CODES.PERMISSION_DENIED, 'Creazione profilo sintetico non consentita.', 'Verificare i permessi della directory temporanea autorizzata.')
    }
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') {
      throw runnerError(ERROR_CODES.PREREQUISITE_MISSING, 'Directory temporanea non disponibile.', 'Verificare os.tmpdir() prima di avviare il runner.')
    }
    throw runnerError(ERROR_CODES.TEST_ERROR, 'Creazione profilo sintetico non riuscita.', 'Ripetere con una directory temporanea sintetica pulita.')
  }
}

function resolveWindowsPlaywrightPython(executable, env) {
  if (!WIN || !/\.(?:cmd|bat)$/i.test(executable)) return executable
  const candidates = []
  const addCandidate = candidate => {
    if (!candidate || !isAbsolute(candidate)) return
    const normalized = resolve(candidate)
    const key = normalized.toLowerCase()
    if (!candidates.some(item => item.key === key)) candidates.push({key, path: normalized})
  }
  const profile = parentEnvValue(env, 'USERPROFILE')
  if (profile) {
    addCandidate(join(profile, '.local', 'share', 'playwright-python', '.venv', 'Scripts', 'python.exe'))
  }
  const wrapperDir = dirname(executable)
  addCandidate(join(dirname(wrapperDir), 'share', 'playwright-python', '.venv', 'Scripts', 'python.exe'))
  let wrapperContent = ''
  try {
    wrapperContent = fs.readFileSync(executable, 'utf8')
  } catch (error) {
    if (error?.code === 'EACCES' || error?.code === 'EPERM') {
      throw runnerError(ERROR_CODES.PERMISSION_DENIED, 'Wrapper Playwright non leggibile.', 'Verificare i permessi del comando centralizzato già installato.')
    }
  }
  for (const match of wrapperContent.matchAll(/"([^"\r\n]+?\.exe)"/gi)) {
    const expanded = match[1].replace(/%([^%]+)%/g, (full, name) => parentEnvValue(env, name) ?? full)
    if (expanded.includes('%')) continue
    addCandidate(isAbsolute(expanded) ? expanded : join(wrapperDir, expanded))
  }
  for (const candidate of candidates) {
    try {
      const stat = fs.statSync(candidate.path)
      if (stat.isFile()) return candidate.path
    } catch {}
  }
  throw runnerError(
    ERROR_CODES.PREREQUISITE_MISSING,
    'Eseguibile Python Playwright non disponibile.',
    'Verificare che playwright-python.cmd punti a .local/share/playwright-python/.venv/Scripts/python.exe prima dell’isolamento.',
  )
}

function browserStep(root, env, resolveExecutable = executableOnPath) {
  const script = join(root, 'dashboard.playwright.py')
  let scriptStat
  try {
    scriptStat = fs.lstatSync(script)
  } catch {
    throw runnerError(ERROR_CODES.PREREQUISITE_MISSING, 'Script browser non disponibile.', 'Usare una distribuzione completa o saltare la suite browser.')
  }
  if (scriptStat.isSymbolicLink() || !scriptStat.isFile()) {
    throw runnerError(ERROR_CODES.PATH_UNSAFE, 'Script browser non sicuro.', 'Rimuovere link o sostituire lo script con un file regolare.')
  }
  const browsersPath = env.PLAYWRIGHT_BROWSERS_PATH
  if (typeof browsersPath !== 'string' || !browsersPath.trim()) {
    throw runnerError(ERROR_CODES.PREREQUISITE_MISSING, 'Percorso browser centralizzato non configurato.', 'Il supervisore imposta PLAYWRIGHT_BROWSERS_PATH prima di avviare browser o full.')
  }
  let browserStat
  try {
    browserStat = fs.statSync(browsersPath)
  } catch {
    throw runnerError(ERROR_CODES.PREREQUISITE_MISSING, 'Percorso browser centralizzato non disponibile.', 'Verificare la cache browser già installata dal supervisore.')
  }
  if (!browserStat.isDirectory()) {
    throw runnerError(ERROR_CODES.PREREQUISITE_MISSING, 'Percorso browser centralizzato non è una directory.', 'Indicare la directory della cache browser già installata.')
  }
  const executable = resolveExecutable(WIN ? 'playwright-python.cmd' : 'playwright-python', env)
  if (!executable) {
    throw runnerError(ERROR_CODES.PREREQUISITE_MISSING, 'Comando browser centralizzato non disponibile.', 'Il supervisore prepara playwright-python.cmd e la cache browser; il runner non esegue installazioni.')
  }
  const command = resolveWindowsPlaywrightPython(executable, env)
  return {
    name: 'browser',
    kind: 'browser',
    command,
    args: [nativeLongPath(script)],
    cwd: root,
    shell: false,
    envExtra: {PLAYWRIGHT_BROWSERS_PATH: browsersPath, PLAYWRIGHT_SKIP_BROWSER_GC: '1'},
  }
}

export function buildSuitePlan({suite, root = ROOT, env = process.env, resolveExecutable = executableOnPath} = {}) {
  if (!SUITE_NAMES.includes(suite)) {
    throw runnerError(ERROR_CODES.INVALID_INPUT, 'Suite non riconosciuta.', USAGE)
  }
  const canonical = resolveTestRoot(root)
  const unitFiles = () => discoverFiles(canonical, name =>
    name.endsWith('.test.mjs') && !name.endsWith('.integration.test.mjs') && !name.endsWith('.browser.test.mjs'), 'unit')
  const integrationFiles = () => discoverFiles(canonical, name => name.endsWith('.integration.test.mjs'), 'integration')
  const nodeStep = (name, files) => ({
    name,
    kind: 'node',
    command: process.execPath,
    args: ['--test', `--test-reporter=${NODE_REPORTER}`, ...files],
    cwd: canonical,
    shell: false,
    envExtra: {},
  })
  const steps = []
  if (suite === 'unit' || suite === 'full') steps.push(nodeStep('node-unit', unitFiles()))
  if (suite === 'integration' || suite === 'full') steps.push(nodeStep('node-integration', integrationFiles()))
  if (suite === 'browser' || suite === 'full') steps.push(browserStep(canonical, env, resolveExecutable))
  return {schemaVersion: SCHEMA_VERSION, suite, root: canonical, steps}
}

function createIsolatedEnvironment(profile, runId, parentEnv) {
  const paths = profile.paths
  if (!profile.path || !paths?.['codex-home'] || !isWithin(profile.path, paths['codex-home'])) {
    throw runnerError(ERROR_CODES.PATH_UNSAFE, 'Profilo sintetico non sicuro.', 'Non proseguire con un’area sostituita da un link.')
  }
  const childEnv = {}
  for (const key of SAFE_ENV_KEYS) {
    const value = parentEnvValue(parentEnv, key)
    if (value !== undefined) childEnv[key] = value
  }
  childEnv.CODEX_HOME = paths['codex-home']
  childEnv.CODEX_THREAD_ID = `synthetic-${runId}`
  childEnv.HOME = paths.home
  childEnv.USERPROFILE = paths.home
  childEnv.APPDATA = paths.appdata
  childEnv.LOCALAPPDATA = paths.localappdata
  childEnv.TEMP = paths.temp
  childEnv.TMP = paths.temp
  childEnv.TMPDIR = paths.temp
  childEnv.XDG_CACHE_HOME = paths.cache
  childEnv.XDG_CONFIG_HOME = paths.config
  childEnv.XDG_DATA_HOME = paths.data
  childEnv.XDG_STATE_HOME = paths.state
  childEnv.CODEX_ORCHESTRATOR_TEST = '1'
  childEnv.NO_COLOR = '1'
  childEnv.FORCE_COLOR = '0'
  return childEnv
}

function parseTap(stdout) {
  const text = typeof stdout === 'string' ? stdout : ''
  const counts = {tests: null, pass: null, fail: null, skipped: null}
  for (const [key, label] of [['tests', 'tests'], ['pass', 'pass'], ['fail', 'fail'], ['skipped', 'skipped']]) {
    const match = text.match(new RegExp(`^\\s*# ${label} (\\d+)\\s*$`, 'm'))
    if (match) counts[key] = Number(match[1])
  }
  if (counts.skipped === null) {
    counts.skipped = (text.match(/^\s*ok \d+ .*# SKIP\b/gm) || []).length
  }
  return counts
}

function failureStatusFromSpawnError(error) {
  const code = error?.code
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') return 'permission_denied'
  if (code === 'ENOENT' || code === 'ENOTDIR') return 'missing_prerequisite'
  return 'error'
}

function executeStep(step, baseEnv, spawn) {
  const env = {...baseEnv, ...(step.envExtra || {})}
  let result
  try {
    result = spawn(step.command, step.args, {
      cwd: step.cwd,
      env,
      encoding: 'utf8',
      shell: Boolean(step.shell),
      windowsHide: true,
      maxBuffer: 64 * 1024 * 1024,
    })
  } catch (error) {
    return {name: step.name, status: failureStatusFromSpawnError(error)}
  }
  if (result?.error) {
    return {name: step.name, status: failureStatusFromSpawnError(result.error)}
  }
  const tests = step.kind === 'node' ? parseTap(result?.stdout) : null
  let status
  if (result?.status === 0) {
    status = step.kind === 'node' && Number(tests?.skipped || 0) > 0 ? 'skipped' : 'passed'
  } else {
    status = 'failed'
  }
  return tests ? {name: step.name, status, tests} : {name: step.name, status}
}

function combineStatuses(steps) {
  const statuses = steps.map(step => step.status)
  for (const candidate of STATUS_PRIORITY) {
    if (statuses.includes(candidate)) return candidate
  }
  return 'error'
}

export function runTestSuite({
  suite,
  root = ROOT,
  env = process.env,
  spawn = spawnSync,
  resolveExecutable = executableOnPath,
  now = () => Date.now(),
} = {}) {
  const started = now()
  let plan
  try {
    plan = buildSuitePlan({suite, root, env, resolveExecutable})
  } catch (error) {
    if (error instanceof ResourceError) {
      const status = ['missing_prerequisite', 'permission_denied', 'skipped'].includes(error.code)
        ? error.code
        : error.code === ERROR_CODES.PREREQUISITE_MISSING
          ? 'missing_prerequisite'
          : error.code === ERROR_CODES.PERMISSION_DENIED
            ? 'permission_denied'
            : 'error'
      return {
        schemaVersion: SCHEMA_VERSION,
        suite,
        status,
        exitCode: EXIT_CODES[status],
        durationMs: Math.max(0, now() - started),
        steps: [{name: 'preflight', status}],
        isolation: {synthetic: false, codexHome: false, threadSynthetic: false, tempSeparate: false},
      }
    }
    throw error
  }

  let coordinator
  let coordinationSpace
  let profile
  const steps = []
  let report
  try {
    coordinator = new ResourceCoordinator({root: plan.root, runId: `test-${randomUUID()}`})
    coordinationSpace = coordinator.allocateWorkerSpace()
    profile = createShortTestProfile(coordinator.runId)
    const baseEnv = createIsolatedEnvironment(profile, coordinator.runId, env)
    for (const step of plan.steps) {
      const stepEnv = {...baseEnv}
      if (step.kind === 'browser') {
        stepEnv.PLAYWRIGHT_BROWSERS_PATH = step.envExtra.PLAYWRIGHT_BROWSERS_PATH
      }
      steps.push(executeStep(step, stepEnv, spawn))
    }
    const status = combineStatuses(steps)
    report = {
      schemaVersion: SCHEMA_VERSION,
      suite,
      status,
      exitCode: EXIT_CODES[status],
      durationMs: Math.max(0, now() - started),
      steps,
      isolation: {synthetic: true, codexHome: true, threadSynthetic: true, tempSeparate: true},
    }
  } catch (error) {
    const failureStatus = error instanceof ResourceError
      ? error.code === ERROR_CODES.PERMISSION_DENIED
        ? 'permission_denied'
        : error.code === ERROR_CODES.PREREQUISITE_MISSING
          ? 'missing_prerequisite'
          : 'error'
      : 'error'
    report = {
      schemaVersion: SCHEMA_VERSION,
      suite,
      status: failureStatus,
      exitCode: EXIT_CODES[failureStatus],
      durationMs: Math.max(0, now() - started),
      steps: [...steps, {name: 'isolation', status: failureStatus}],
      isolation: {synthetic: Boolean(profile), codexHome: Boolean(profile), threadSynthetic: Boolean(profile), tempSeparate: Boolean(profile)},
    }
  } finally {
    let cleanupFailed = false
    if (profile) {
      try { cleanupShortTestProfile(profile) } catch { cleanupFailed = true }
    }
    if (coordinator && coordinationSpace) {
      try { coordinator.cleanupWorker(coordinationSpace.workerId) } catch { cleanupFailed = true }
      try {
        const cleanup = coordinator.cleanupRun()
        if (cleanup.refused?.length || !cleanup.runRemoved) cleanupFailed = true
      } catch { cleanupFailed = true }
    }
    if (cleanupFailed) {
      if (!report) {
        report = {
          schemaVersion: SCHEMA_VERSION,
          suite,
          status: 'error',
          exitCode: EXIT_CODES.error,
          durationMs: Math.max(0, now() - started),
          steps: [{name: 'cleanup', status: 'error'}],
          isolation: {synthetic: Boolean(profile), codexHome: Boolean(profile), threadSynthetic: Boolean(profile), tempSeparate: Boolean(profile)},
        }
      } else {
        report.steps = [...report.steps, {name: 'cleanup', status: 'error'}]
        report.status = 'error'
        report.exitCode = EXIT_CODES.error
      }
    }
  }
  return report
}

function printReport(report, json, {stdout = console.log, stderr = console.error} = {}) {
  if (json) {
    stdout(JSON.stringify(report))
    return
  }
  if (report.status === 'passed') {
    stdout(`Superato: suite ${report.suite} in ambiente sintetico (${report.steps.length} passaggi).`)
    return
  }
  const failed = report.steps.filter(step => step.status !== 'passed')
    .map(step => `${step.name}=${step.status}${step.tests ? ` (${step.tests.pass ?? 0}/${step.tests.tests ?? 0})` : ''}`)
    .join(', ')
  stderr(`Non superato: suite ${report.suite}; stato=${report.status}; ${failed || 'nessun dettaglio'}.`)
}

export function main(argv = process.argv.slice(2), {
  root = ROOT,
  env = process.env,
  spawn = spawnSync,
  stdout = console.log,
  stderr = console.error,
  resolveExecutable = executableOnPath,
} = {}) {
  let args
  try {
    args = parseRunnerArgs(argv)
  } catch (error) {
    const code = error instanceof ResourceError ? error.code : ERROR_CODES.RUNNER_USAGE
    stderr(`${code}: ${error.message} ${USAGE}`)
    return EXIT_CODES.invalid_usage
  }
  if (args.help) {
    stdout(USAGE)
    return EXIT_CODES.passed
  }
  try {
    const report = runTestSuite({suite: args.suite, root, env, spawn, resolveExecutable})
    printReport(report, args.json, {stdout, stderr})
    return report.exitCode
  } catch (error) {
    const code = error instanceof ResourceError ? error.code : ERROR_CODES.TEST_ERROR
    stderr(`Errore runner (${code}): esecuzione interrotta in modo sanificato.`)
    return code === ERROR_CODES.PERMISSION_DENIED
      ? EXIT_CODES.permission_denied
      : code === ERROR_CODES.PREREQUISITE_MISSING
        ? EXIT_CODES.missing_prerequisite
        : EXIT_CODES.error
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  process.exitCode = main()
}
