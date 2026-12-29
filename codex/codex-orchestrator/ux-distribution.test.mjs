import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import * as fs from 'node:fs'
import {tmpdir} from 'node:os'
import {delimiter, dirname, isAbsolute, join, relative, resolve, sep} from 'node:path'
import {fileURLToPath} from 'node:url'

const nativeDir = dirname(fileURLToPath(import.meta.url))
const pluginDir = join(nativeDir, 'plugins', 'codex-orchestrator')
const windows = process.platform === 'win32'
const expectedVersion = '3.2.11'
const expectedSkills = [
  'analytics',
  'orchestrate',
  'orchestrator-analytics',
  'orchestrator-config',
  'orchestrator-feedback',
  'orchestrator-preferences',
  'orchestrator-setup',
]

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
}

function hashBuffer(data) {
  return createHash('sha256').update(data).digest('hex')
}

function hashTree(root) {
  const rows = []
  function visit(directory) {
    for (const name of fs.readdirSync(directory).sort()) {
      const full = join(directory, name)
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

function pathKey(value) {
  const normalized = resolve(value).replace(/^\\\\\?\\/, '')
  return windows ? normalized.toLowerCase() : normalized
}

function isWithin(parent, candidate) {
  const rel = relative(resolve(parent), resolve(candidate))
  return rel === '' || (!rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel))
}

function markdownTargets(text) {
  const lines = text.replaceAll('\r\n', '\n').split('\n')
  const kept = []
  let fenced = false
  let fenceChar = ''
  let fenceLength = 0
  for (const line of lines) {
    const opening = /^\s{0,3}(`{3,}|~{3,})/.exec(line)
    if (!fenced && opening) {
      fenced = true
      fenceChar = opening[1][0]
      fenceLength = opening[1].length
      kept.push('')
      continue
    }
    if (fenced) {
      if (opening && opening[1][0] === fenceChar && opening[1].length >= fenceLength) fenced = false
      kept.push('')
      continue
    }
    kept.push(line.replace(/`+[^`\n]*`+/g, ''))
  }
  const cleaned = kept.join('\n')
  const targets = []
  for (const match of cleaned.matchAll(/!?\[[^\]]*\]\(\s*(<[^>]+>|[^)\s]+)(?:\s+["'][^"']*["'])?\s*\)/g)) {
    targets.push({raw: match[1], line: cleaned.slice(0, match.index).split('\n').length})
  }
  for (const match of cleaned.matchAll(/^\s*\[[^\]]+\]:\s*(\S+)/gm)) {
    targets.push({raw: match[1], line: cleaned.slice(0, match.index).split('\n').length})
  }
  return targets
}

function assertLocalDocumentationLinks(files, root) {
  for (const file of files) {
    const rel = relative(root, file).split(sep).join('/')
    for (const item of markdownTargets(fs.readFileSync(file, 'utf8'))) {
      let target = item.raw.trim()
      if (target.startsWith('<') && target.endsWith('>')) target = target.slice(1, -1).trim()
      if (!target || target.startsWith('#') || /^(?:https?:|mailto:|tel:)/i.test(target)) continue
      assert.equal(/^[A-Za-z][A-Za-z0-9+.-]*:/.test(target), false, `${rel}:${item.line} usa uno schema non ammesso`)
      const pathPart = decodeURIComponent(target.split('#')[0].split('?')[0])
      if (!pathPart) continue
      assert.equal(pathPart.startsWith('/') || /^[A-Za-z]:/.test(pathPart), false,
        `${rel}:${item.line} contiene un link assoluto`)
      const resolved = resolve(dirname(file), pathPart)
      assert.equal(isWithin(root, resolved), true, `${rel}:${item.line} esce dalla radice pubblica`)
      assert.equal(fs.existsSync(resolved), true, `${rel}:${item.line} punta a ${pathPart} assente`)
    }
  }
}

test(`UX-13 · manifest ${expectedVersion}, marketplace, hook e discovery delle sette skill`, () => {
  const marketplace = readJson(join(nativeDir, '.agents', 'plugins', 'marketplace.json'))
  assert.equal(marketplace.name, 'orchestrator-local')
  assert.equal(Array.isArray(marketplace.plugins), true)
  assert.equal(marketplace.plugins.length, 1)
  const offered = marketplace.plugins[0]
  assert.equal(offered.name, 'codex-orchestrator')
  assert.equal(offered.source?.source, 'local')
  assert.equal(pathKey(resolve(nativeDir, offered.source.path)), pathKey(pluginDir))

  const rootManifest = readJson(join(pluginDir, 'plugin.json'))
  const codexManifest = readJson(join(pluginDir, '.codex-plugin', 'plugin.json'))
  assert.equal(rootManifest.name, 'codex-orchestrator')
  assert.equal(codexManifest.name, 'codex-orchestrator')
  assert.equal(rootManifest.version, expectedVersion)
  assert.equal(codexManifest.version, expectedVersion)
  assert.equal(rootManifest.description, codexManifest.description)
  assert.equal(typeof rootManifest.description, 'string')
  assert.ok(rootManifest.description.length > 20)
  assert.match(rootManifest.$schema, /agent-plugins\.org\/schemas\/1\.0\.0\/plugin\.schema\.json$/)
  assert.equal(rootManifest.skills, './skills/')
  assert.equal(codexManifest.skills, './skills/')
  assert.equal(rootManifest.extensions?.['com.openai']?.hooks, './hooks/hooks.json')
  assert.equal(codexManifest.hooks, './hooks/hooks.json')
  assert.equal(rootManifest.extensions?.['com.openai']?.interface?.displayName, codexManifest.interface?.displayName)
  assert.equal(rootManifest.extensions?.['com.openai']?.interface?.shortDescription, codexManifest.interface?.shortDescription)

  const hooksFile = resolve(pluginDir, rootManifest.extensions['com.openai'].hooks)
  assert.equal(isWithin(pluginDir, hooksFile), true)
  assert.equal(fs.lstatSync(hooksFile).isFile(), true)
  const hooks = readJson(hooksFile)
  const commands = hooks.hooks.UserPromptSubmit.flatMap(group => group.hooks || []).map(hook => hook.command || '')
  assert.ok(commands.some(command => command.includes('${PLUGIN_ROOT}/cli.mjs') && command.includes('hook')),
    'hook UserPromptSubmit non richiama cli.mjs con PLUGIN_ROOT')
  assert.equal(fs.lstatSync(join(pluginDir, 'cli.mjs')).isFile(), true)

  const skillsDir = resolve(pluginDir, rootManifest.skills)
  assert.equal(isWithin(pluginDir, skillsDir), true)
  const discovered = fs.readdirSync(skillsDir, {withFileTypes: true})
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
    .sort()
  assert.deepEqual(discovered, expectedSkills)
  const names = new Set()
  for (const skill of expectedSkills) {
    const file = join(skillsDir, skill, 'SKILL.md')
    const stat = fs.lstatSync(file)
    assert.equal(stat.isFile() && !stat.isSymbolicLink(), true, `${skill}: SKILL.md non regolare`)
    const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
    const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)
    assert.ok(frontmatter, `${skill}: frontmatter assente`)
    const name = /^name:\s*(.+?)\s*$/m.exec(frontmatter[1])?.[1].replace(/^["']|["']$/g, '')
    const description = /^description:\s*(.+?)\s*$/m.exec(frontmatter[1])?.[1].replace(/^["']|["']$/g, '')
    assert.equal(name, skill, `${skill}: nome frontmatter non coerente`)
    assert.ok(description && description.length > 20, `${skill}: descrizione assente`)
    names.add(name)
  }
  assert.equal(names.size, expectedSkills.length)

  const docs = []
  for (const skill of expectedSkills) docs.push(join(skillsDir, skill, 'SKILL.md'))
  for (const name of fs.readdirSync(nativeDir)) {
    if (/^UX-[A-Za-z0-9-]+\.md$/.test(name)) docs.push(join(nativeDir, name))
  }
  for (const guide of ['UX-ANALYTICS.md', 'UX-CONTINUITY.md', 'UX-IDENTITY.md', 'UX-POLICY.md', 'UX-RESOURCES.md', 'UX-SETUP.md']) {
    assert.equal(fs.existsSync(join(nativeDir, guide)), true, `${guide} assente`)
  }
  assertLocalDocumentationLinks(docs, nativeDir)

  const runtimeFiles = []
  function collectRuntime(directory) {
    for (const entry of fs.readdirSync(directory, {withFileTypes: true})) {
      const full = join(directory, entry.name)
      assert.equal(entry.isSymbolicLink(), false, `${relative(nativeDir, full)}: collegamento non ammesso nel plugin`)
      if (entry.isDirectory()) collectRuntime(full)
      else if (entry.isFile() && entry.name.endsWith('.mjs')) runtimeFiles.push(full)
    }
  }
  collectRuntime(pluginDir)
  let relativeImports = 0
  for (const file of runtimeFiles) {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      if (line.trim().startsWith('//') || line.trim().startsWith('*')) continue
      const specifiers = [
        ...line.matchAll(/\bfrom\s+['"](\.[^'"]+)['"]/g),
        ...line.matchAll(/\bimport\s+['"](\.[^'"]+)['"]/g),
        ...line.matchAll(/\bimport\s*\(\s*['"](\.[^'"]+)['"]\s*\)/g),
      ].map(match => match[1])
      for (const specifier of specifiers) {
        relativeImports += 1
        const destination = resolve(dirname(file), specifier)
        assert.equal(isWithin(pluginDir, destination), true,
          `${relative(nativeDir, file)}: import fuori dal plugin ${specifier}`)
        assert.equal(fs.existsSync(destination), true,
          `${relative(nativeDir, file)}: import mancante ${specifier}`)
      }
    }
  }
  assert.ok(relativeImports > 0, 'nessun import relativo del plugin verificato')
})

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
  process.stdout.write('codex-sim 0.0.0-ux13\n')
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

function makeSandbox(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'ux13-distribution-'))
  t.after(() => fs.rmSync(root, {recursive: true, force: true, maxRetries: 5, retryDelay: 100}))
  const dirs = {
    root,
    home: join(root, 'home'),
    appdata: join(root, 'home', 'appdata'),
    localappdata: join(root, 'home', 'localappdata'),
    temp: join(root, 'tmp'),
    toolBin: join(root, 'tool-bin'),
    codexHome: join(root, 'codex-home'),
    launchers: join(root, 'launchers'),
    workspace: join(root, 'workspace'),
    packageRoot: join(root, 'package'),
  }
  for (const directory of Object.values(dirs)) {
    if (directory !== root && directory !== dirs.packageRoot) fs.mkdirSync(directory, {recursive: true})
  }
  fs.cpSync(nativeDir, dirs.packageRoot, {
    recursive: true,
    filter(source) {
      const rel = relative(nativeDir, source)
      if (!rel) return true
      const parts = rel.split(sep)
      return !parts.includes('__pycache__') && parts.at(-1) !== 'debug.log'
    },
  })

  const fakeBin = join(dirs.toolBin, 'node_modules', '@openai', 'codex', 'bin')
  fs.mkdirSync(fakeBin, {recursive: true})
  fs.writeFileSync(join(dirs.toolBin, 'node_modules', '@openai', 'codex', 'package.json'), JSON.stringify({
    name: '@openai/codex',
    version: '0.0.0-ux13-simulated',
    private: true,
    type: 'module',
  }))
  const fakeScript = join(fakeBin, 'codex.js')
  fs.writeFileSync(fakeScript, fakeCodex)
  if (!windows) {
    const wrapper = join(dirs.toolBin, 'codex')
    fs.writeFileSync(wrapper, `#!/bin/sh\nexec "${process.execPath}" "${fakeScript}" "$@"\n`, {mode: 0o755})
    fs.chmodSync(wrapper, 0o755)
  }

  const sysRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows'
  const pathEntries = [dirs.toolBin]
  if (windows) {
    pathEntries.push(
      join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0'),
      join(sysRoot, 'System32'),
      sysRoot,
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
      HOMEPATH: dirs.home.slice(driveRoot.length - 1),
    })
  }
  return {...dirs, fakeScript, env}
}

function runProcess(sandbox, command, args, {cwd = sandbox.workspace, env = {}, timeout = 120000} = {}) {
  return spawnSync(command, args, {
    cwd,
    env: {...sandbox.env, ...env},
    encoding: 'utf8',
    shell: false,
    windowsHide: true,
    timeout,
    maxBuffer: 20 * 1024 * 1024,
  })
}

function runNode(sandbox, args, options = {}) {
  return runProcess(sandbox, process.execPath, args, options)
}

function failure(sandbox, label, result) {
  const code = result.error ? ` (${result.error.code || result.error.message})` : ''
  return `${label}: uscita ${result.status}${code}\n${result.stderr || ''}\n${result.stdout || ''}`
}

function assertSuccess(sandbox, label, result) {
  assert.equal(Boolean(result.error), false, `${label}: avvio fallito`)
  assert.equal(result.status, 0, failure(sandbox, label, result))
}

function installRun(sandbox, {args = [], env = {}} = {}) {
  return runNode(sandbox, [
    join(sandbox.packageRoot, 'install.mjs'),
    '--bin-dir', sandbox.launchers,
    '--skip-tests',
    '--skip-init',
    ...args,
  ], {cwd: sandbox.packageRoot, env})
}

function setPackageVersion(sandbox, version) {
  for (const rel of [
    join('plugins', 'codex-orchestrator', 'plugin.json'),
    join('plugins', 'codex-orchestrator', '.codex-plugin', 'plugin.json'),
  ]) {
    const file = join(sandbox.packageRoot, rel)
    const manifest = readJson(file)
    manifest.version = version
    fs.writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n')
  }
}

function readInventory(sandbox) {
  const result = runNode(sandbox, [sandbox.fakeScript, 'plugin', 'list', '--json'])
  assertSuccess(sandbox, 'inventario Codex simulato', result)
  return JSON.parse(result.stdout).installed
}

function freshCliEnvironment(sandbox, name) {
  const root = join(sandbox.root, name)
  const paths = {
    root,
    codexHome: join(root, 'codex-home'),
    home: join(root, 'home'),
    appdata: join(root, 'home', 'appdata'),
    localappdata: join(root, 'home', 'localappdata'),
    temp: join(root, 'tmp'),
    project: join(root, 'project'),
  }
  for (const directory of Object.values(paths)) fs.mkdirSync(directory, {recursive: true})
  return {
    paths,
    env: {
      CODEX_HOME: paths.codexHome,
      HOME: paths.home,
      USERPROFILE: paths.home,
      APPDATA: paths.appdata,
      LOCALAPPDATA: paths.localappdata,
      TEMP: paths.temp,
      TMP: paths.temp,
      TMPDIR: paths.temp,
    },
  }
}

test(`UX-13/A01/A33 · installazione isolata, aggiornamento 2.13.0→${expectedVersion}, dry run e rollback`, t => {
  const sandbox = makeSandbox(t)
  setPackageVersion(sandbox, '2.13.0')

  const initial = installRun(sandbox)
  assertSuccess(sandbox, 'installazione isolata 2.13.0', initial)
  assert.match(initial.stdout, /Installato codex-orchestrator@orchestrator-local 2\.13\.0/)
  assert.match(initial.stdout, /Settings → Hooks → codex-orchestrator → UserPromptSubmit/)
  assert.match(initial.stdout, /scegli Trust/)
  let active = readInventory(sandbox)
  assert.equal(active.length, 1)
  assert.equal(active[0].pluginId, 'codex-orchestrator@orchestrator-local')
  assert.equal(active[0].enabled, true)
  assert.equal(active[0].version, '2.13.0')

  const cacheRoot = join(sandbox.codexHome, 'plugins', 'cache', 'orchestrator-local', 'codex-orchestrator')
  const cacheOld = join(cacheRoot, '2.13.0')
  assert.equal(fs.existsSync(join(cacheOld, 'cli.mjs')), true)
  assert.equal(fs.existsSync(join(cacheOld, 'ux', 'setup.mjs')), true)

  const globalConfig = join(sandbox.codexHome, 'orchestrator', 'config.json')
  fs.mkdirSync(dirname(globalConfig), {recursive: true})
  const sentinel = Buffer.from('{"syntheticSentinel":"preserve-across-update"}\n')
  fs.writeFileSync(globalConfig, sentinel)
  const configToml = join(sandbox.codexHome, 'config.toml')
  assert.equal(fs.existsSync(configToml), true)
  assert.equal(fs.existsSync(join(sandbox.launchers, windows ? 'cxo.ps1' : 'cxo')), true)

  setPackageVersion(sandbox, expectedVersion)
  const beforeDryRun = {
    codexHome: hashTree(sandbox.codexHome),
    launchers: hashTree(sandbox.launchers),
  }
  const dryRun = installRun(sandbox, {args: ['--dry-run']})
  assertSuccess(sandbox, `dry run aggiornamento ${expectedVersion}`, dryRun)
  assert.match(dryRun.stdout, /\[ANTEPRIMA\]/)
  assert.match(dryRun.stdout, /Aggiornamento simulato/)
  assert.doesNotMatch(dryRun.stdout, /Installato codex-orchestrator@orchestrator-local/)
  assert.equal(hashTree(sandbox.codexHome), beforeDryRun.codexHome, 'dry run ha modificato CODEX_HOME')
  assert.equal(hashTree(sandbox.launchers), beforeDryRun.launchers, 'dry run ha modificato i launcher')
  assert.equal(readInventory(sandbox)[0].version, '2.13.0')

  const beforeFailedUpdate = {
    codexHome: hashTree(sandbox.codexHome),
    launchers: hashTree(sandbox.launchers),
    toml: fs.readFileSync(configToml),
    config: fs.readFileSync(globalConfig),
  }
  const failedUpdate = installRun(sandbox, {env: {CODEX_SIM_FAIL_ON: 'plugin-add-after-write'}})
  assert.equal(Boolean(failedUpdate.error), false, 'aggiornamento fallito: avvio non riuscito')
  assert.equal(failedUpdate.status, 1, 'errore simulato non propagato')
  assert.match(`${failedUpdate.stderr}\n${failedUpdate.stdout}`, /SIMULATED_PLUGIN_ADD_FAILURE/)
  assert.match(`${failedUpdate.stderr}\n${failedUpdate.stdout}`, /Configurazione e cache precedente ripristinate\./)
  assert.equal(hashTree(sandbox.codexHome), beforeFailedUpdate.codexHome, 'CODEX_HOME non ripristinato dopo errore')
  assert.equal(hashTree(sandbox.launchers), beforeFailedUpdate.launchers, 'launcher modificati dopo errore')
  assert.equal(Buffer.compare(fs.readFileSync(configToml), beforeFailedUpdate.toml), 0, 'config.toml non ripristinato')
  assert.equal(Buffer.compare(fs.readFileSync(globalConfig), beforeFailedUpdate.config), 0,
    'configurazione globale non ripristinata')
  assert.equal(readInventory(sandbox)[0].version, '2.13.0', 'inventario non ripristinato a 2.13.0')
  assert.equal(fs.existsSync(join(cacheRoot, expectedVersion)), false, `cache ${expectedVersion} parziale residua`)
  assert.equal(fs.existsSync(join(sandbox.codexHome, '.orchestrator-install.lock')), false, 'lock residuo')
  assert.equal(fs.readdirSync(sandbox.codexHome).some(name => name.startsWith('.orchestrator-backup-')), false,
    'backup residuo dopo rollback')

  const updated = installRun(sandbox)
  assertSuccess(sandbox, `aggiornamento 2.13.0 → ${expectedVersion}`, updated)
  assert.match(updated.stdout, new RegExp(`Installato codex-orchestrator@orchestrator-local ${expectedVersion.replaceAll('.', '\\.')}`))
  assert.match(updated.stdout, /UserPromptSubmit/)
  assert.match(updated.stdout, /nuova approvazione/)
  assert.doesNotMatch(dryRun.stdout, /scegli Trust/)
  assert.match(updated.stdout, /Aggiornamento completato: il setup esistente è stato conservato\./)
  assert.match(updated.stdout, /\$orchestrator-setup/)
  assert.equal(Buffer.compare(fs.readFileSync(globalConfig), sentinel), 0, 'configurazione persa durante l’aggiornamento')
  active = readInventory(sandbox)
  assert.equal(active.length, 1)
  assert.equal(active[0].enabled, true)
  assert.equal(active[0].version, expectedVersion)
  assert.equal(fs.existsSync(join(sandbox.launchers, windows ? 'cxo.ps1' : 'cxo')), true,
    'launcher assente dopo l’aggiornamento')

  const cacheNew = join(cacheRoot, expectedVersion)
  for (const rel of [
    'cli.mjs',
    'plugin.json',
    '.codex-plugin/plugin.json',
    'ux/setup.mjs',
    'analytics/ux-api.mjs',
    'skills/orchestrator-setup/SKILL.md',
  ]) {
    assert.equal(fs.existsSync(join(cacheNew, ...rel.split('/'))), true, `file installato mancante: ${rel}`)
  }
  assert.equal(readJson(join(cacheNew, '.codex-plugin', 'plugin.json')).version, expectedVersion)
  assert.deepEqual(
    fs.readdirSync(join(cacheNew, 'skills'), {withFileTypes: true})
      .filter(entry => entry.isDirectory())
      .map(entry => entry.name)
      .sort(),
    expectedSkills,
  )
  for (const skill of expectedSkills) {
    assert.equal(fs.existsSync(join(cacheNew, 'skills', skill, 'SKILL.md')), true,
      `skill non distribuita: ${skill}`)
  }
  assert.equal(fs.existsSync(join(sandbox.codexHome, '.orchestrator-install.lock')), false)
  assert.equal(fs.readdirSync(sandbox.codexHome).some(name => name.startsWith('.orchestrator-backup-')), false)

  const fresh = freshCliEnvironment(sandbox, 'fresh-cli')
  const status = runNode(sandbox, [join(cacheNew, 'cli.mjs'), 'status'], {
    cwd: fresh.paths.project,
    env: fresh.env,
  })
  assertSuccess(sandbox, 'CLI installata in ambiente isolato', status)
  const parsedStatus = JSON.parse(status.stdout)
  assert.equal(parsedStatus.enabled, true)
})
