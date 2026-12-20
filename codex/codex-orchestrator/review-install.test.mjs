import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import * as fs from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const nativeDir = dirname(fileURLToPath(import.meta.url))
const windows = process.platform === 'win32'
const installScript = join(nativeDir, 'install.mjs')
const pluginMeta = JSON.parse(fs.readFileSync(
  join(nativeDir, 'plugins', 'codex-orchestrator', '.codex-plugin', 'plugin.json'), 'utf8'))
const version = pluginMeta.version
const standard = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra']
const openaiAvailable = Object.fromEntries([
  'gpt-6-luna', 'gpt-6.2-sol', 'gpt-6.3-astra',
  'gpt-6.2-astra', 'gpt-6.1-terra', 'gpt-6.1-sol'
].map(id => [id, standard]))
const flashAvailable = {
  ...openaiAvailable,
  'deepseek/deepseek-v4.1-flash': ['low', 'high', 'max']
}
const routerAvailable = {
  ...openaiAvailable,
  'openrouter/deepseek-v4.1-flash-1214': ['low', 'high', 'max']
}

const fakeCodex = String.raw`import fs from 'node:fs'
import path from 'node:path'

const sandbox = process.env.CODEX_SIM_SANDBOX_ROOT ? path.resolve(process.env.CODEX_SIM_SANDBOX_ROOT) : ''
const home = path.resolve(process.env.CODEX_HOME || '')
const configFile = path.join(home, 'config.toml')

function insideSandbox(target) {
  if (!sandbox) return false
  const part = path.relative(sandbox, target)
  return part !== '' && !part.startsWith('..' + path.sep) && part !== '..' && !path.isAbsolute(part)
}
function safeTarget(target) {
  if (!insideSandbox(target)) {
    process.stderr.write('SIMULATED_CODEX_OUTSIDE_SANDBOX\n')
    process.exit(77)
  }
  return target
}
function fail(message) {
  process.stderr.write(message + '\n')
  process.exit(1)
}
if (!insideSandbox(home)) fail('SIMULATED_CODEX_INVALID_HOME')

function readConfig() {
  const sections = new Map()
  if (!fs.existsSync(configFile)) return sections
  const text = fs.readFileSync(configFile, 'utf8').replace(/^\uFEFF/, '')
  let current = null
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const header = /^\[([^\]]+)\]$/.exec(line)
    if (header) {
      current = header[1]
      if (!sections.has(current)) sections.set(current, [])
      continue
    }
    if (current !== null) sections.get(current).push(line)
  }
  return sections
}
function writeConfig(sections) {
  const lines = ['# synthetic isolated codex state']
  for (const [key, body] of sections) {
    lines.push('', '[' + key + ']', ...body)
  }
  fs.mkdirSync(path.dirname(configFile), { recursive: true })
  fs.writeFileSync(safeTarget(configFile), lines.join('\n') + '\n')
}
function valueOf(lines, key) {
  const line = lines.find(item => item.startsWith(key + ' '))
  if (!line) return undefined
  const raw = line.slice(key.length).trim().replace(/^=\s*/, '')
  try { return JSON.parse(raw) } catch { return raw }
}
function pluginKey(id) {
  return 'plugins.' + JSON.stringify(id)
}
function parsePluginKey(key) {
  if (!key.startsWith('plugins.')) return null
  const raw = key.slice('plugins.'.length)
  if (raw.startsWith('"') && raw.endsWith('"')) {
    try { return JSON.parse(raw) } catch {}
  }
  return raw
}
function installed(sections, marketplace) {
  const result = []
  for (const [key, body] of sections) {
    const id = parsePluginKey(key)
    if (!id) continue
    const at = id.lastIndexOf('@')
    const name = at > 0 ? id.slice(0, at) : id
    const marketplaceName = at > 0 ? id.slice(at + 1) : ''
    if (marketplace && marketplaceName !== marketplace) continue
    result.push({
      pluginId: id,
      name,
      marketplaceName,
      installed: true,
      enabled: valueOf(body, 'enabled') !== false,
      version: String(valueOf(body, 'version') ?? '')
    })
  }
  return result.sort((a, b) => a.pluginId.localeCompare(b.pluginId))
}
function marketplaces(sections) {
  const result = []
  for (const [key, body] of sections) {
    if (!key.startsWith('marketplaces.')) continue
    result.push({ name: key.slice('marketplaces.'.length), root: String(valueOf(body, 'root') ?? '') })
  }
  return result.sort((a, b) => a.name.localeCompare(b.name))
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
}
function cacheRoot(market, name) {
  return path.join(home, 'plugins', 'cache', market, name)
}
function removePlugin(sections, id) {
  const at = id.lastIndexOf('@')
  const name = at > 0 ? id.slice(0, at) : id
  const market = at > 0 ? id.slice(at + 1) : ''
  sections.delete(pluginKey(id))
  if (name && market) fs.rmSync(safeTarget(cacheRoot(market, name)), { recursive: true, force: true })
}

const args = process.argv.slice(2)
if (args.length === 1 && args[0] === '--version') {
  process.stdout.write('codex-sim 0.0.0-arl16\n')
  process.exit(0)
}
if (args[0] !== 'plugin') fail('SIMULATED_CODEX_UNSUPPORTED')
const sections = readConfig()

if (args[1] === 'list') {
  const at = args.indexOf('--marketplace')
  const marketplace = at >= 0 ? args[at + 1] : null
  process.stdout.write(JSON.stringify({ installed: installed(sections, marketplace) }) + '\n')
  process.exit(0)
}

if (args[1] === 'marketplace') {
  if (args[2] === 'list') {
    process.stdout.write(JSON.stringify({ marketplaces: marketplaces(sections) }) + '\n')
    process.exit(0)
  }
  if (args[2] === 'add') {
    const root = path.resolve(args[3] || '')
    const manifest = readJson(path.join(root, '.agents', 'plugins', 'marketplace.json'))
    if (!manifest.name || !Array.isArray(manifest.plugins)) fail('SIMULATED_INVALID_MARKETPLACE')
    sections.set('marketplaces.' + manifest.name, ['root = ' + JSON.stringify(root)])
    writeConfig(sections)
    process.stdout.write(JSON.stringify({ marketplace: { name: manifest.name, root } }) + '\n')
    process.exit(0)
  }
  if (args[2] === 'remove') {
    const name = args[3]
    sections.delete('marketplaces.' + name)
    for (const entry of installed(sections)) {
      if (entry.marketplaceName === name) sections.delete(pluginKey(entry.pluginId))
    }
    fs.rmSync(safeTarget(path.join(home, 'plugins', 'cache', name)), { recursive: true, force: true })
    writeConfig(sections)
    process.stdout.write(JSON.stringify({ removed: name }) + '\n')
    process.exit(0)
  }
  fail('SIMULATED_CODEX_UNSUPPORTED')
}

if (args[1] === 'add') {
  const id = args[2]
  const at = id.lastIndexOf('@')
  if (at <= 0) fail('SIMULATED_INVALID_PLUGIN_ID')
  const name = id.slice(0, at)
  const marketName = id.slice(at + 1)
  const market = marketplaces(sections).find(item => item.name === marketName)
  if (!market) fail('SIMULATED_MARKETPLACE_NOT_FOUND')
  const manifest = readJson(path.join(market.root, '.agents', 'plugins', 'marketplace.json'))
  const listed = manifest.plugins.find(item => item.name === name)
  if (!listed?.source?.path) fail('SIMULATED_PLUGIN_NOT_OFFERED')
  const source = path.resolve(market.root, listed.source.path)
  const meta = readJson(path.join(source, '.codex-plugin', 'plugin.json'))
  const dest = path.join(cacheRoot(marketName, name), meta.version)
  fs.rmSync(safeTarget(dest), { recursive: true, force: true })
  fs.mkdirSync(path.dirname(safeTarget(dest)), { recursive: true })
  fs.cpSync(source, safeTarget(dest), { recursive: true })
  sections.set(pluginKey(id), [
    'enabled = true',
    'version = ' + JSON.stringify(meta.version)
  ])
  if (process.env.CODEX_SIM_FAIL_ON === 'plugin-add-after-write') {
    fs.writeFileSync(safeTarget(path.join(dest, 'partial-install.marker')), 'incomplete\n')
    writeConfig(sections)
    fs.writeFileSync(safeTarget(configFile), fs.readFileSync(configFile, 'utf8') + '\n# simulated partial plugin add\n')
    process.stderr.write('SIMULATED_PLUGIN_ADD_FAILURE\n')
    process.exit(42)
  }
  writeConfig(sections)
  process.stdout.write(JSON.stringify({ pluginId: id, version: meta.version }) + '\n')
  process.exit(0)
}

if (args[1] === 'remove') {
  removePlugin(sections, args[2])
  writeConfig(sections)
  process.stdout.write(JSON.stringify({ removed: args[2] }) + '\n')
  process.exit(0)
}

fail('SIMULATED_CODEX_UNSUPPORTED')
`

function pathKey(value) {
  const normalized = resolve(value).replace(/^\\\\\?\\/, '')
  return windows ? normalized.toLowerCase() : normalized
}

function hashBuffer(data) {
  return createHash('sha256').update(data).digest('hex')
}

function hashTree(root, ignored = new Set()) {
  const rows = []
  function visit(dir) {
    for (const name of fs.readdirSync(dir).sort()) {
      if (ignored.has(name)) continue
      const full = join(dir, name)
      const stat = fs.lstatSync(full)
      const rel = relative(root, full).split(sep).join('/')
      if (stat.isDirectory()) visit(full)
      else if (stat.isFile()) rows.push(`${rel}:${hashBuffer(fs.readFileSync(full))}`)
      else rows.push(`${rel}:link:${stat.isSymbolicLink() ? '1' : '0'}`)
    }
  }
  if (fs.existsSync(root)) visit(root)
  return hashBuffer(rows.join('\n'))
}

function sanitize(sandbox, value) {
  let text = String(value ?? '')
  const replacements = [
    [sandbox.root, '<TEMP>'],
    [nativeDir, '<PACKAGE>'],
    [dirname(nativeDir), '<REPO>'],
    [homedir(), '<HOME>'],
    [process.env.USERPROFILE, '<HOME>'],
    [process.env.HOME, '<HOME>']
  ].filter(([from]) => from)
  for (const [from, to] of replacements.sort((a, b) => b[0].length - a[0].length)) {
    for (const variant of new Set([from, from.replaceAll('\\', '/'), from.replaceAll('\\', '\\\\')])) {
      text = text.replaceAll(variant, to)
    }
  }
  return text
}

function makeSandbox(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'arl16-install-'))
  const dirs = {
    root,
    home: join(root, 'home'),
    appdata: join(root, 'home', 'appdata'),
    localappdata: join(root, 'home', 'localappdata'),
    temp: join(root, 'tmp'),
    toolBin: join(root, 'tool-bin'),
    codexHome: join(root, 'codex-home'),
    launchers: join(root, 'launchers'),
    workspace: join(root, 'workspace')
  }
  for (const dir of Object.values(dirs)) {
    if (dir !== root) fs.mkdirSync(dir, { recursive: true })
  }
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))

  const nodeName = windows ? 'node.exe' : 'node'
  const nodeExe = join(dirs.toolBin, nodeName)
  try {
    if (windows) fs.linkSync(process.execPath, nodeExe)
    else fs.symlinkSync(process.execPath, nodeExe)
  } catch {
    fs.copyFileSync(process.execPath, nodeExe)
    if (!windows) fs.chmodSync(nodeExe, 0o755)
  }

  const fakeBin = join(dirs.toolBin, 'node_modules', '@openai', 'codex', 'bin')
  fs.mkdirSync(fakeBin, { recursive: true })
  fs.writeFileSync(join(dirs.toolBin, 'node_modules', '@openai', 'codex', 'package.json'), JSON.stringify({
    name: '@openai/codex',
    version: '0.0.0-arl16-simulated',
    private: true
  }))
  const fakeScript = join(fakeBin, 'codex.js')
  fs.writeFileSync(fakeScript, fakeCodex)
  if (!windows) {
    const wrapper = join(dirs.toolBin, 'codex')
    fs.writeFileSync(wrapper, `#!/bin/sh\nexec "${nodeExe}" "${fakeScript}" "$@"\n`, { mode: 0o755 })
    fs.chmodSync(wrapper, 0o755)
  }

  const sysRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows'
  const powershell = windows
    ? join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    : null
  const pathEntries = [dirs.toolBin]
  if (windows) {
    pathEntries.push(
      join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0'),
      join(sysRoot, 'System32'),
      sysRoot
    )
  }

  const driveRoot = windows ? (resolve(dirs.home).match(/^[A-Za-z]:\\/) || ['C:\\'])[0] : ''
  const env = {
    PATH: pathEntries.join(delimiter),
    HOME: dirs.home,
    USERPROFILE: dirs.home,
    APPDATA: dirs.appdata,
    LOCALAPPDATA: dirs.localappdata,
    TEMP: dirs.temp,
    TMP: dirs.temp,
    TMPDIR: dirs.temp,
    CODEX_HOME: dirs.codexHome,
    CODEX_SIM_SANDBOX_ROOT: dirs.root,
    USER: 'synthetic-user',
    LOGNAME: 'synthetic-user',
    USERNAME: 'synthetic-user',
    LANG: 'C.UTF-8',
    LC_ALL: 'C.UTF-8',
    NO_COLOR: '1',
    FORCE_COLOR: '0',
    CI: '1',
    HTTP_PROXY: 'http://127.0.0.1:9',
    HTTPS_PROXY: 'http://127.0.0.1:9',
    ALL_PROXY: 'http://127.0.0.1:9',
    NO_PROXY: ''
  }
  if (windows) {
    Object.assign(env, {
      SystemRoot: sysRoot,
      windir: sysRoot,
      SystemDrive: driveRoot.slice(0, 2),
      ComSpec: join(sysRoot, 'System32', 'cmd.exe'),
      PATHEXT: process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD',
      OS: process.env.OS || 'Windows_NT',
      NUMBER_OF_PROCESSORS: process.env.NUMBER_OF_PROCESSORS || '1',
      PROCESSOR_ARCHITECTURE: process.env.PROCESSOR_ARCHITECTURE || 'AMD64',
      HOMEDRIVE: driveRoot.replace(/\\$/, ''),
      HOMEPATH: dirs.home.slice(driveRoot.length - 1)
    })
  }

  return {
    ...dirs,
    nodeExe,
    fakeScript,
    powershell,
    env
  }
}

function runProcess(sandbox, command, args, options = {}) {
  return spawnSync(command, args, {
    cwd: options.cwd || sandbox.workspace,
    env: { ...sandbox.env, ...(options.env || {}) },
    input: options.input,
    encoding: 'utf8',
    shell: false,
    windowsHide: true,
    timeout: options.timeout || 60000,
    maxBuffer: 20 * 1024 * 1024
  })
}

function failure(sandbox, label, result) {
  const error = result.error ? ` (${result.error.code || result.error.message})` : ''
  return new Error(sanitize(sandbox,
    `${label}: uscita ${result.status}${error}\n${result.stderr || ''}\n${result.stdout || ''}`))
}

function assertSuccess(sandbox, label, result) {
  assert.equal(Boolean(result.error), false, `${label}: avvio fallito`)
  assert.equal(result.status, 0, failure(sandbox, label, result).message)
}

function installRun(sandbox, { args = [], env = {}, timeout = 180000 } = {}) {
  return runProcess(sandbox, sandbox.nodeExe, [
    installScript, '--bin-dir', sandbox.launchers, ...args
  ], { cwd: nativeDir, env, timeout })
}

function cliRaw(sandbox, alias, args, { project, env = {}, input, timeout = 60000 } = {}) {
  assert.equal(fs.existsSync(project), true, 'progetto sintetico assente')
  if (windows) {
    const prepared = args.map(arg => typeof arg === 'string' ? arg.replaceAll('"', '\\"') : arg)
    const launcher = join(sandbox.launchers, alias + '.ps1')
    assert.equal(fs.existsSync(launcher), true, `launcher ${alias}.ps1 assente`)
    return runProcess(sandbox, sandbox.powershell, [
      '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', launcher, ...prepared
    ], { cwd: project, env, input, timeout })
  }
  const launcher = join(sandbox.launchers, alias)
  assert.equal(fs.existsSync(launcher), true, `launcher ${alias} assente`)
  return runProcess(sandbox, launcher, args, { cwd: project, env, input, timeout })
}

function cliJson(sandbox, alias, args, options = {}) {
  const result = cliRaw(sandbox, alias, args, options)
  assertSuccess(sandbox, `${alias} ${args.join(' ')}`, result)
  const text = String(result.stdout || '').replace(/^\uFEFF/, '').trim()
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(sanitize(sandbox,
      `${alias} ${args.join(' ')}: JSON non valido\n${result.stdout || ''}\n${result.stderr || ''}`))
  }
}

function cliFailure(sandbox, alias, args, options = {}) {
  const result = cliRaw(sandbox, alias, args, options)
  assert.equal(Boolean(result.error), false, `${alias} ${args.join(' ')}: avvio fallito`)
  assert.notEqual(result.status, 0, `${alias} ${args.join(' ')}: errore atteso assente`)
  return sanitize(sandbox, `${result.stderr || ''}\n${result.stdout || ''}`)
}

function project(sandbox, name) {
  const dir = join(sandbox.workspace, name)
  fs.mkdirSync(join(dir, 'src'), { recursive: true })
  fs.writeFileSync(join(dir, 'brief.md'), '# Progetto sintetico\n\nCriteri osservabili per il test di installazione.\n')
  fs.writeFileSync(join(dir, 'src', 'app.mjs'), 'export const synthetic = true\n')
  return dir
}

function available(map) {
  return { CODEX_ORCHESTRATOR_AVAILABLE: JSON.stringify(map) }
}

function isWithin(parent, candidate) {
  const rel = relative(resolve(parent), resolve(candidate))
  return rel === '' || (!rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel))
}

test('ARL-15 T43: installazione vera isolata, prompt, Router simulato, limiti e rollback', async t => {
  const s = makeSandbox(t)
  const ctx = {}

  await t.test('installazione predefinita, cache e launcher isolati', () => {
    assert.equal(s.env.PATH.split(delimiter)[0], s.toolBin, 'tool-bin sintetico non precede il PATH')
    const installed = installRun(s, { args: ['--skip-tests'] })
    assertSuccess(s, 'install.mjs predefinito', installed)
    const out = sanitize(s, installed.stdout)
    assert.match(out, /Installato codex-orchestrator@orchestrator-local /)
    assert.ok(out.includes(version), 'versione installata non coerente')

    const cacheDir = join(s.codexHome, 'plugins', 'cache', 'orchestrator-local', 'codex-orchestrator', version)
    for (const rel of ['cli.mjs', 'review/cli.mjs', 'skills/orchestrate/SKILL.md']) {
      assert.equal(fs.existsSync(join(cacheDir, ...rel.split('/'))), true, `file installato mancante: ${rel}`)
    }
    for (const file of [
      join(s.codexHome, 'config.toml'),
      join(s.codexHome, 'orchestrator', 'config.json')
    ]) {
      assert.equal(fs.existsSync(file), true, 'configurazione sintetica non creata')
      assert.equal(isWithin(s.root, file), true, 'configurazione fuori dal temp')
      assert.equal(isWithin(s.root, fs.realpathSync(file)), true, 'configurazione collegata fuori dal temp')
    }
    assert.equal(fs.existsSync(join(s.codexHome, '.orchestrator-install.lock')), false, 'lock residuo')
    assert.equal(fs.readdirSync(s.codexHome).some(name => name.startsWith('.orchestrator-backup-')), false,
      'backup residuo')

    const extensions = windows ? ['.ps1', '.cmd'] : ['']
    for (const alias of ['cxo', 'codex-orchestrator']) {
      for (const ext of extensions) {
        const file = join(s.launchers, alias + ext)
        assert.equal(fs.existsSync(file), true, `launcher ${alias}${ext} assente`)
        assert.equal(isWithin(s.root, fs.realpathSync(file)), true, `launcher ${alias}${ext} fuori dal temp`)
        const text = fs.readFileSync(file, 'utf8')
        assert.match(text, /codex-orchestrator generated launcher/)
        assert.match(text, /resolve-cli\.mjs/)
        assert.match(text, /--run/)
      }
    }
    assert.equal(fs.existsSync(join(s.codexHome, 'codex-router')), false, 'Router presente senza configurazione')

    ctx.promptProject = project(s, 'prompt-project')
    const statusCxo = cliJson(s, 'cxo', ['status'], { project: ctx.promptProject })
    const statusFull = cliJson(s, 'codex-orchestrator', ['status'], { project: ctx.promptProject })
    assert.equal(statusCxo.enabled, true)
    assert.equal(statusCxo.reviewLoop.enabled, false)
    assert.equal(statusCxo.reviewLoop.maxRounds, 5)
    assert.equal(statusCxo.mode, 'openai-only')
    assert.deepEqual(statusCxo.externalModels, [])
    assert.equal(pathKey(statusCxo.paths.global) === pathKey(join(s.codexHome, 'orchestrator', 'config.json')),
      true, 'CLI globale fuori da CODEX_HOME temporaneo')
    assert.equal(pathKey(statusCxo.paths.project) === pathKey(join(ctx.promptProject, '.orchestrator', 'config.json')),
      true, 'CLI progetto fuori dal progetto sintetico')
    const projection = status => JSON.stringify({
      enabled: status.enabled,
      mode: status.mode,
      openaiOnly: status.openaiOnly,
      externalModels: status.externalModels,
      reviewLoop: status.reviewLoop,
      profile: status.profile,
      providerPolicy: status.providerPolicy
    })
    assert.equal(projection(statusCxo), projection(statusFull), 'cxo e codex-orchestrator divergono')

    for (const alias of ['cxo', 'codex-orchestrator']) {
      const help = cliJson(s, alias, ['review-loop', '--help'], { project: ctx.promptProject })
      assert.equal(Array.isArray(help), true)
      assert.equal(help.some(line => line.includes('review-loop start demo --audit --criteria=AC')), true,
        `help review-loop non esposto da ${alias}`)
    }
    ctx.globalConfig = join(s.codexHome, 'orchestrator', 'config.json')
    ctx.projectConfig = join(ctx.promptProject, '.orchestrator', 'config.json')
    ctx.globalBytes = fs.readFileSync(ctx.globalConfig)
    ctx.projectTree = hashTree(ctx.promptProject, new Set(['.orchestrator']))
  })

  await t.test('prompt target, solo audit e prova estesa senza Router', () => {
    assert.ok(ctx.promptProject, 'installazione iniziale non riuscita')
    const prompt = fs.readFileSync(join(nativeDir, 'examples', 'review-loop', 'prompt.md'), 'utf8')
    assert.match(prompt,
      /^## Prompt target[\s\S]*?@Codex Orchestrator implementa questo progetto con review automatica e correzioni fino alla convergenza\./m)
    assert.match(prompt,
      /^### Solo audit[\s\S]*?@Codex Orchestrator fai una review completa del diff\. Un solo report consolidato, senza modificare i file\./m)
    assert.match(prompt,
      /^## Prova estesa con più di due correzioni[\s\S]*?fino a 8 round, 7 passaggi di correzione[\s\S]*?5 interventi sullo stesso difetto[\s\S]*?Fermati dopo due round senza progresso[\s\S]*?verifica finale/m)
    const auditExample = JSON.parse(fs.readFileSync(
      join(nativeDir, 'examples', 'review-loop', 'audit.json'), 'utf8')).reviewLoop
    assert.deepEqual(auditExample, { enabled: true, autoFix: false, maxRounds: 1, maxFixPasses: 0 })
    const extended = JSON.parse(fs.readFileSync(
      join(nativeDir, 'examples', 'review-loop', 'project-extended.json'), 'utf8')).reviewLoop
    assert.deepEqual(extended, {
      maxRounds: 8,
      maxFixPasses: 7,
      maxFixAttemptsPerFinding: 5,
      maxStalledRounds: 2,
      maxWorkerStarts: 60
    })
    ctx.extendedArg = '--override=' + JSON.stringify(extended)
    const openaiEnv = available(openaiAvailable)
    const defaultLimits = {
      enabled: true,
      maxRounds: 5,
      maxFixPasses: 4,
      maxFixAttemptsPerFinding: 4,
      maxStalledRounds: 2,
      maxReviewRetries: 1,
      maxWorkerStarts: 40,
      autoFix: true,
      independentReviewer: true,
      freshReviewerContext: true,
      requireRegressionTests: true,
      requireFinalVerification: true
    }
    const checkLimits = (settings, expected, label) => {
      for (const [key, value] of Object.entries(expected)) {
        if (value && typeof value === 'object') assert.deepEqual(settings[key], value, `${label}: ${key}`)
        else assert.equal(settings[key], value, `${label}: ${key}`)
      }
    }
    const providerSet = roles => new Set(Object.values(roles).flat().map(route => route.provider))
    const allRoles = roles => Object.values(roles).every(rows => Array.isArray(rows) && rows.length > 0)

    const targetPlan = cliJson(s, 'cxo', [
      'review-loop', 'plan', 'TARGET-01', '--criteria=AC-01,AC-02'
    ], { project: ctx.promptProject, env: openaiEnv })
    assert.equal(targetPlan.audit, false)
    assert.equal(targetPlan.settings.autoFix, true)
    checkLimits(targetPlan.settings, defaultLimits, 'prompt target')
    assert.equal(allRoles(targetPlan.roles), true)
    assert.deepEqual([...providerSet(targetPlan.roles)], ['openai'])
    assert.equal(targetPlan.settings.budget.maxTokens, 300000)
    assert.equal(targetPlan.settings.budget.maxCost, null)
    assert.equal(targetPlan.settings.budget.maxMinutes, 120)
    const targetStart = cliJson(s, 'cxo', [
      'review-loop', 'start', 'TARGET-01', '--criteria=AC-01,AC-02'
    ], { project: ctx.promptProject, env: openaiEnv })
    assert.equal(targetStart.snapshot.state, 'working')
    assert.equal(targetStart.snapshot.audit, false)
    checkLimits(targetStart.snapshot.settings, defaultLimits, 'start target')
    assert.equal(targetStart.snapshot.workerStarts, 0)
    assert.equal(targetStart.snapshot.runs.length, 0)
    assert.equal(targetStart.delegate, false)
    assert.equal(targetStart.actions[0].type, 'snapshot_sealed')

    const auditPlan = cliJson(s, 'codex-orchestrator', [
      'review-loop', 'plan', 'AUDIT-01', '--criteria=AC-01', '--audit'
    ], { project: ctx.promptProject, env: openaiEnv })
    assert.equal(auditPlan.audit, true)
    assert.equal(auditPlan.settings.autoFix, false)
    assert.equal(auditPlan.settings.maxRounds, 5)
    assert.equal(auditPlan.settings.maxFixPasses, 4)
    assert.equal(auditPlan.settings.maxFixAttemptsPerFinding, 4)
    const auditStart = cliJson(s, 'cxo', [
      'review-loop', 'start', 'AUDIT-01', '--criteria=AC-01', '--audit'
    ], { project: ctx.promptProject, env: openaiEnv })
    assert.equal(auditStart.snapshot.state, 'testing')
    assert.equal(auditStart.snapshot.audit, true)
    assert.equal(auditStart.snapshot.settings.autoFix, false)
    assert.equal(auditStart.snapshot.settings.maxRounds, 5)
    assert.equal(auditStart.snapshot.settings.maxFixPasses, 4)
    assert.equal(auditStart.snapshot.runs.length, 0)
    assert.equal(auditStart.snapshot.workerStarts, 0)
    assert.equal(auditStart.delegate, false)
    assert.equal(auditStart.actions[0].type, 'snapshot_sealed')
    const auditNext = cliJson(s, 'codex-orchestrator', [
      'review-loop', 'next', 'AUDIT-01'
    ], { project: ctx.promptProject, env: openaiEnv })
    assert.equal(auditNext.actions[0].type, 'snapshot_sealed')
    assert.equal(hashTree(ctx.promptProject, new Set(['.orchestrator'])), ctx.projectTree,
      'audit ha modificato file di lavoro')

    const extendedPlan = cliJson(s, 'cxo', [
      'review-loop', 'plan', 'EXTENDED-01', '--criteria=AC-01', ctx.extendedArg
    ], { project: ctx.promptProject, env: openaiEnv })
    assert.equal(extendedPlan.audit, false)
    assert.equal(extendedPlan.settings.autoFix, true)
    checkLimits(extendedPlan.settings, {
      enabled: true,
      maxRounds: 8,
      maxFixPasses: 7,
      maxFixAttemptsPerFinding: 5,
      maxStalledRounds: 2,
      maxReviewRetries: 1,
      maxWorkerStarts: 60,
      independentReviewer: true,
      requireFinalVerification: true
    }, 'piano esteso')
    for (const key of ['maxRounds', 'maxFixPasses', 'maxFixAttemptsPerFinding', 'maxStalledRounds', 'maxWorkerStarts']) {
      assert.equal(extendedPlan.origins[key], 'override', `origine non di campagna: ${key}`)
    }
    assert.equal(extendedPlan.baseline.maxRounds, 5)
    assert.equal(extendedPlan.baseline.enabled, false)
    assert.equal(extendedPlan.reductions.length, 0)
    const extendedStart = cliJson(s, 'codex-orchestrator', [
      'review-loop', 'start', 'EXTENDED-01', '--criteria=AC-01', ctx.extendedArg
    ], { project: ctx.promptProject, env: openaiEnv })
    assert.equal(extendedStart.snapshot.state, 'working')
    checkLimits(extendedStart.snapshot.settings, extendedPlan.settings, 'start esteso')
    assert.equal(extendedStart.snapshot.workerStarts, 0)
    assert.equal(extendedStart.delegate, false)

    const statusAfter = cliJson(s, 'cxo', ['status'], { project: ctx.promptProject })
    assert.equal(statusAfter.reviewLoop.enabled, false)
    assert.equal(statusAfter.reviewLoop.maxRounds, 5)
    assert.equal(fs.existsSync(ctx.projectConfig), false, 'configurazione di progetto creata dai prompt')
    assert.equal(Buffer.compare(fs.readFileSync(ctx.globalConfig), ctx.globalBytes), 0,
      'configurazione globale modificata dai prompt')
    assert.equal(hashTree(ctx.promptProject, new Set(['.orchestrator'])), ctx.projectTree,
      'file di lavoro modificati dai prompt')
    const list = cliJson(s, 'cxo', ['review-loop', 'list'], { project: ctx.promptProject })
    assert.deepEqual([...list].sort(), ['AUDIT-01', 'EXTENDED-01', 'TARGET-01'])
  })

  await t.test('Router simulato: assente blocca, presente rispetta target, audit ed esteso', () => {
    assert.ok(ctx.extendedArg, 'configurazione estesa non preparata')
    const routerDir = join(s.codexHome, 'codex-router')
    fs.mkdirSync(routerDir, { recursive: true })
    const usage = join(routerDir, 'usage-events.jsonl')
    const cache = join(routerDir, 'cache-requests.jsonl')
    fs.writeFileSync(usage, JSON.stringify({
      synthetic: true,
      at: '2026-01-01T00:00:00.000Z',
      provider: 'openrouter',
      model: 'deepseek/deepseek-v4.1-flash-1214',
      totalTokens: 120
    }) + '\n')
    fs.writeFileSync(cache, JSON.stringify({
      synthetic: true,
      id: 'synthetic-router-cache-1',
      at: '2026-01-01T00:00:00.000Z',
      provider: 'openrouter',
      tokens: 80
    }) + '\n')
    const routerFiles = { usage: hashBuffer(fs.readFileSync(usage)), cache: hashBuffer(fs.readFileSync(cache)) }
    const routerProject = project(s, 'router-project')
    cliJson(s, 'cxo', ['setup', 'apply', 'project', 'flash-first-openrouter'], { project: routerProject })
    const routerStatus = cliJson(s, 'codex-orchestrator', ['status'], { project: routerProject })
    assert.equal(routerStatus.mode, 'hybrid')
    assert.equal(routerStatus.openaiOnly, false)
    assert.equal(routerStatus.externalModels.includes('openrouter/deepseek-v4.1-flash-1214'), true)
    assert.equal(routerStatus.blockedReason, null)
    ctx.routerConfig = join(routerProject, '.orchestrator', 'config.json')
    ctx.routerBytes = fs.readFileSync(ctx.routerConfig)

    const absentError = cliFailure(s, 'codex-orchestrator', [
      'review-loop', 'start', 'ROUTER-NO', '--criteria=AC-01'
    ], { project: routerProject, env: { CODEX_ORCHESTRATOR_AVAILABLE: '{}' } })
    assert.match(absentError, /MODEL_UNAVAILABLE/)
    const absentList = cliJson(s, 'cxo', ['review-loop', 'list'], { project: routerProject })
    assert.deepEqual(absentList, [])

    const routerEnv = available(routerAvailable)
    const routerTarget = cliJson(s, 'codex-orchestrator', [
      'review-loop', 'plan', 'ROUTER-TARGET', '--criteria=AC-01'
    ], { project: routerProject, env: routerEnv })
    const providers = new Set(Object.values(routerTarget.roles).flat().map(route => route.provider))
    assert.equal([...providers].every(name => ['openai', 'openrouter'].includes(name)), true)
    assert.equal(providers.has('openrouter'), true, 'Router simulato non usato nel piano target')
    assert.equal(routerTarget.roles.develop.some(route => route.provider === 'openrouter'), true)
    assert.equal(routerTarget.settings.maxRounds, 5)
    assert.equal(routerTarget.settings.autoFix, true)
    assert.equal(routerTarget.audit, false)

    const routerAudit = cliJson(s, 'cxo', [
      'review-loop', 'plan', 'ROUTER-AUDIT', '--criteria=AC-01', '--audit'
    ], { project: routerProject, env: routerEnv })
    assert.equal(routerAudit.audit, true)
    assert.equal(routerAudit.settings.autoFix, false)
    assert.equal(routerAudit.settings.maxRounds, 5)
    assert.equal(routerAudit.settings.maxFixPasses, 4)

    const routerExtended = cliJson(s, 'codex-orchestrator', [
      'review-loop', 'plan', 'ROUTER-EXTENDED', '--criteria=AC-01', ctx.extendedArg
    ], { project: routerProject, env: routerEnv })
    assert.equal(routerExtended.settings.maxRounds, 8)
    assert.equal(routerExtended.settings.maxFixPasses, 7)
    assert.equal(routerExtended.settings.maxFixAttemptsPerFinding, 5)
    assert.equal(routerExtended.settings.maxStalledRounds, 2)
    assert.equal(routerExtended.settings.maxWorkerStarts, 60)
    assert.equal(routerExtended.settings.independentReviewer, true)
    assert.equal(routerExtended.audit, false)

    assert.equal(Buffer.compare(fs.readFileSync(ctx.routerConfig), ctx.routerBytes), 0,
      'i piani con Router hanno modificato la configurazione')
    assert.equal(hashBuffer(fs.readFileSync(usage)), routerFiles.usage)
    assert.equal(hashBuffer(fs.readFileSync(cache)), routerFiles.cache)
    const list = cliJson(s, 'cxo', ['review-loop', 'list'], { project: routerProject })
    assert.deepEqual(list, [])
  })

  await t.test('limiti effettivi, riduzione Flash First e blocco round', () => {
    assert.ok(ctx.extendedArg, 'configurazione estesa non preparata')
    const flashProject = project(s, 'flash-project')
    cliJson(s, 'cxo', ['setup', 'apply', 'project', 'flash-first'], { project: flashProject })
    const flashPlan = cliJson(s, 'codex-orchestrator', [
      'review-loop', 'plan', 'FLASH-01', '--criteria=AC-01', ctx.extendedArg
    ], { project: flashProject, env: available(flashAvailable) })
    assert.equal(flashPlan.settings.maxRounds, 2)
    assert.equal(flashPlan.settings.maxFixPasses, 1)
    assert.equal(flashPlan.settings.maxFixAttemptsPerFinding, 1)
    assert.equal(flashPlan.settings.maxReviewRetries, 0)
    const reductions = Object.fromEntries(flashPlan.reductions.map(item => [item.field, item]))
    assert.equal(reductions.maxRounds?.reason, 'flash_review_limit')
    assert.equal(reductions.maxRounds?.requested, 8)
    assert.equal(reductions.maxRounds?.effective, 2)
    assert.equal(reductions.maxReviewRetries?.reason, 'flash_review_limit')
    assert.equal(reductions.maxFixPasses?.reason, 'max_rounds_minus_one')
    assert.equal(reductions.maxFixAttemptsPerFinding?.reason, 'limited_by_fix_passes')
    assert.equal(flashPlan.roles.review[0].provider, 'deepseek')

    const limitProject = project(s, 'limit-project')
    const openaiEnv = available(openaiAvailable)
    const start = cliJson(s, 'cxo', [
      'review-loop', 'start', 'LIMIT-01', '--criteria=AC-01',
      '--override={"maxRounds":1,"maxFixPasses":0,"independentReviewer":false}'
    ], { project: limitProject, env: openaiEnv })
    let state = start.snapshot
    assert.equal(state.settings.maxRounds, 1)
    assert.equal(state.settings.maxFixPasses, 0)
    assert.equal(state.workerStarts, 0)
    const submit = (type, extra = {}) => {
      const expectedRev = state.campaignRev
      const body = {
        type,
        expectedRev,
        commandId: 'limit-' + expectedRev + '-' + type.replaceAll('_', '-'),
        ...extra
      }
      const result = cliJson(s, 'cxo', ['review-loop', 'submit', 'LIMIT-01'], {
        project: limitProject,
        env: openaiEnv,
        input: JSON.stringify(body)
      })
      state = result.snapshot
      return result
    }
    submit('snapshot_sealed')
    const reviewedVersion = state.version
    assert.equal(typeof reviewedVersion, 'string')
    submit('tests_completed', { version: reviewedVersion, round: 1, proofRef: 'tests-1' })
    submit('review_submitted', {
      reviewRunId: 'review-1',
      round: 1,
      reviewedVersion,
      findingIds: ['F-1'],
      coverage: [{ cellId: 'AC-01', status: 'fail', proofRef: 'proof-1' }]
    })
    submit('finding_registered', {
      reviewedVersion,
      round: 1,
      findingId: 'F-1',
      unitId: 'U-1',
      criterionId: 'AC-01',
      severity: 'P1',
      classification: 'first_seen',
      proofRef: 'proof-1'
    })
    const revBefore = state.campaignRev
    const blocked = cliRaw(s, 'cxo', ['review-loop', 'submit', 'LIMIT-01'], {
      project: limitProject,
      env: openaiEnv,
      input: JSON.stringify({
        type: 'triaged',
        expectedRev: revBefore,
        commandId: 'triage-over-limit',
        reviewedVersion,
        findingIds: ['F-1']
      })
    })
    assert.equal(blocked.status, 1, 'triage oltre il limite non rifiutato')
    assert.match(sanitize(s, blocked.stderr), /round_limit/)
    const after = cliJson(s, 'cxo', ['review-loop', 'status', 'LIMIT-01'], {
      project: limitProject,
      env: openaiEnv
    })
    assert.equal(after.campaignRev, revBefore)
    assert.equal(after.snapshot.state, 'triage')
    assert.equal(after.snapshot.round, 1)
    assert.equal(after.snapshot.fixPass, 0)
    assert.equal(after.snapshot.workerStarts, 0)
    assert.equal(after.snapshot.runs.length, 0)
  })

  await t.test('disattivazione locale e globale, lettura campagne e ripristino', () => {
    const deactProject = project(s, 'deactivation-project')
    const openaiEnv = available(openaiAvailable)
    cliJson(s, 'cxo', ['set', 'global', 'reviewLoop.enabled', 'true'], { project: deactProject })
    const started = cliJson(s, 'cxo', [
      'review-loop', 'start', 'DEACT-01', '--criteria=AC-01'
    ], { project: deactProject, env: openaiEnv })
    assert.equal(started.snapshot.state, 'working')
    assert.equal(started.snapshot.settings.enabled, true)
    const paused = cliJson(s, 'codex-orchestrator', [
      'review-loop', 'pause', 'DEACT-01', '1', 'pause-1', 'synthetic-pause'
    ], { project: deactProject, env: openaiEnv })
    assert.equal(paused.snapshot.state, 'paused')
    const pausedRev = paused.snapshot.campaignRev

    cliJson(s, 'cxo', ['set', 'project', 'reviewLoop.enabled', 'false'], { project: deactProject })
    const localOff = cliJson(s, 'cxo', ['status'], { project: deactProject })
    assert.equal(localOff.reviewLoop.enabled, false)
    const blockedResume = cliFailure(s, 'codex-orchestrator', [
      'review-loop', 'resume', 'DEACT-01', String(pausedRev), 'resume-blocked'
    ], { project: deactProject, env: openaiEnv })
    assert.match(blockedResume, /review_loop_disabled/)
    const pausedStatus = cliJson(s, 'cxo', ['review-loop', 'status', 'DEACT-01'], {
      project: deactProject,
      env: openaiEnv
    })
    assert.equal(pausedStatus.snapshot.state, 'paused')
    assert.equal(pausedStatus.snapshot.campaignRev, pausedRev)
    const pausedReport = cliJson(s, 'cxo', ['review-loop', 'report', 'DEACT-01'], {
      project: deactProject,
      env: openaiEnv
    })
    assert.equal(pausedReport.snapshot.state, 'paused')
    assert.equal(pausedReport.events.length >= 2, true)

    cliJson(s, 'cxo', ['set', 'global', 'enabled', 'false'], { project: deactProject })
    const globalOff = cliJson(s, 'codex-orchestrator', ['status'], { project: deactProject })
    assert.equal(globalOff.enabled, false)
    const readableWhileOff = cliJson(s, 'cxo', ['review-loop', 'report', 'DEACT-01'], {
      project: deactProject,
      env: openaiEnv
    })
    assert.equal(readableWhileOff.snapshot.state, 'paused')
    cliJson(s, 'cxo', ['set', 'global', 'enabled', 'true'], { project: deactProject })
    assert.equal(cliJson(s, 'cxo', ['status'], { project: deactProject }).enabled, true)

    cliJson(s, 'cxo', ['unset', 'project', 'reviewLoop.enabled'], { project: deactProject })
    assert.equal(fs.existsSync(join(deactProject, '.orchestrator', 'config.json.bak')), true)
    const restored = cliJson(s, 'cxo', ['status'], { project: deactProject })
    assert.equal(restored.reviewLoop.enabled, true)
    const resumed = cliJson(s, 'codex-orchestrator', [
      'review-loop', 'resume', 'DEACT-01', String(pausedRev), 'resume-ok'
    ], { project: deactProject, env: openaiEnv })
    assert.equal(resumed.snapshot.state, 'working')
    assert.equal(resumed.snapshot.campaignRev, pausedRev + 1)
  })

  await t.test('rollback transazionale su errore simulato dopo scrittura parziale', () => {
    assert.ok(ctx.promptProject, 'progetto prompt non disponibile')
    const cacheRoot = join(s.codexHome, 'plugins', 'cache', 'orchestrator-local', 'codex-orchestrator')
    const configToml = join(s.codexHome, 'config.toml')
    const globalConfig = join(s.codexHome, 'orchestrator', 'config.json')
    const launcherFiles = windows
      ? ['cxo.ps1', 'cxo.cmd', 'codex-orchestrator.ps1', 'codex-orchestrator.cmd']
      : ['cxo', 'codex-orchestrator']
    const before = {
      toml: fs.readFileSync(configToml),
      global: fs.readFileSync(globalConfig),
      cache: hashTree(cacheRoot),
      launchers: Object.fromEntries(launcherFiles.map(name => [
        name,
        hashBuffer(fs.readFileSync(join(s.launchers, name)))
      ]))
    }
    const failed = installRun(s, {
      args: ['--skip-tests', '--skip-init'],
      env: { CODEX_SIM_FAIL_ON: 'plugin-add-after-write' }
    })
    assert.equal(Boolean(failed.error), false, 'reinstallazione simulata non avviata')
    assert.equal(failed.status, 1, 'errore simulato non propagato')
    const errorText = sanitize(s, `${failed.stderr || ''}\n${failed.stdout || ''}`)
    assert.match(errorText, /SIMULATED_PLUGIN_ADD_FAILURE/)
    assert.match(errorText, /Configurazione e cache precedente ripristinate\./)

    assert.equal(Buffer.compare(fs.readFileSync(configToml), before.toml), 0, 'config.toml non ripristinato')
    assert.equal(Buffer.compare(fs.readFileSync(globalConfig), before.global), 0,
      'configurazione globale non ripristinata')
    assert.equal(hashTree(cacheRoot), before.cache, 'cache installata non ripristinata')
    assert.equal(fs.existsSync(join(cacheRoot, version, 'partial-install.marker')), false,
      'marcatore di installazione parziale residuo')
    assert.equal(fs.readFileSync(configToml, 'utf8').includes('simulated partial plugin add'), false)
    assert.equal(fs.existsSync(join(s.codexHome, '.orchestrator-install.lock')), false, 'lock residuo')
    assert.equal(fs.readdirSync(s.codexHome).some(name => name.startsWith('.orchestrator-backup-')), false,
      'backup residuo dopo ripristino')
    for (const name of launcherFiles) {
      assert.equal(hashBuffer(fs.readFileSync(join(s.launchers, name))), before.launchers[name],
        `launcher ${name} cambiato`)
    }
    for (const alias of ['cxo', 'codex-orchestrator']) {
      const status = cliJson(s, alias, ['status'], { project: ctx.promptProject })
      assert.equal(status.enabled, true)
    }
    const list = cliJson(s, 'cxo', ['review-loop', 'list'], { project: ctx.promptProject })
    assert.deepEqual([...list].sort(), ['AUDIT-01', 'EXTENDED-01', 'TARGET-01'])
  })
})
