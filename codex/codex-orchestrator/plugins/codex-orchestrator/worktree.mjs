// V3-05 — Gestione sicura di Git worktree paralleli per i ticket.
// Il modulo opera esclusivamente in locale: non contatta archivi remoti,
// non esegue operazioni di pubblicazione, non usa stash o reset e non
// sovrascrive mai modifiche non integrate nel working tree principale.
// Ogni percorso gestito è validato contro traversal, symlink e junction.
// I messaggi di errore sono in italiano.

import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { spawnSync } from 'node:child_process'

export const WORKTREES_DIR = join('.orchestrator', 'worktrees')
export const STATE_FILE = join('.orchestrator', 'worktrees-state.json')
export const MERGE_LOCK_NAME = '.merge.lock'
export const STATE_LOCK_NAME = '.state.lock'
export const STATE_SCHEMA_VERSION = 1
export const LOCK_ORPHAN_AGE_MS = 5 * 60 * 1000
export const DEFAULT_PLAN = 'adhoc'

export const STATUSES = Object.freeze([
  'active', 'ready', 'merged', 'merge_conflict', 'orphaned', 'cleaned',
])
export const UNRESOLVED_STATUSES = Object.freeze(['active', 'ready', 'merge_conflict'])

// Unica superficie di comandi Git ammessi dal modulo. L'elenco non contiene
// comandi di rete o di pubblicazione: la garanzia è per costruzione e i test
// la verificano sia sulla superficie sia sul tracciato di esecuzione.
export const GIT_SUBCOMMANDS = Object.freeze([
  'rev-parse', 'symbolic-ref', 'status', 'merge-base', 'merge-tree',
  'commit-tree', 'update-ref', 'rev-list', 'diff', 'worktree', 'merge',
])

const EXCLUDE_ENTRIES = Object.freeze([
  '/.orchestrator/worktrees/',
  '/.orchestrator/worktrees-state.json',
  '/.orchestrator/worktrees-state.json.*',
])
const EXCLUDE_HEADER = '# Codex Orchestrator: artefatti dei worktree gestiti'

const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const BRANCH_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,120}$/
const BASE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/
const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|clock\$|com[0-9]|lpt[0-9])(?:\.|$)/i
const COMMIT_PATTERN = /^[0-9a-f]{40,64}$/
const MAX_GIT_BUFFER = 16 * 1024 * 1024

function fail(code, message, extra = {}) {
  const error = new Error(message)
  error.code = code
  Object.assign(error, extra)
  return error
}

function check(condition, code, message) {
  if (!condition) throw fail(code, message)
}

function firstLine(text) {
  if (typeof text !== 'string') return null
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (trimmed) return trimmed
  }
  return null
}

function nowIso() {
  return new Date().toISOString()
}

function lstatOrNull(path) {
  try {
    return fs.lstatSync(path, { throwIfNoEntry: false }) ?? null
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null
    throw error
  }
}

function toPosix(path) {
  return path.split(sep).join('/')
}

function normalizeForCompare(path) {
  const absolute = resolve(path)
  let real = absolute
  try { real = fs.realpathSync(absolute) } catch { real = absolute }
  return process.platform === 'win32' ? real.toLowerCase() : real
}

function samePath(left, right) {
  return normalizeForCompare(left) === normalizeForCompare(right)
}

function isInsideRepository(root, target) {
  const parent = fs.realpathSync(root)
  let child
  try { child = fs.realpathSync(target) } catch { child = resolve(target) }
  const rel = relative(parent, child)
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep))
}

function isSafeName(value) {
  return typeof value === 'string' && value.length > 0
    && NAME_PATTERN.test(value) && !value.includes('..')
    && !value.endsWith('.') && !WINDOWS_RESERVED.test(value)
}

function fieldLabel(field) {
  if (field === 'ticketId') return 'ID ticket'
  if (field === 'plan') return 'nome del piano'
  return 'identificativo worktree'
}

function checkName(value, field) {
  check(typeof value === 'string' && value.length > 0,
    'WORKTREE_INVALID_NAME', `${fieldLabel(field)} mancante`)
  check(isSafeName(value), 'WORKTREE_INVALID_NAME',
    `${fieldLabel(field)} non valido: «${value}». Sono ammessi lettere, cifre, punto, trattino e `
    + 'trattino basso; sono vietati percorsi relativi, separatori, nomi riservati di Windows e punto finale')
  return value
}

function checkBranchName(value, field = 'Branch di destinazione') {
  check(typeof value === 'string' && value.length > 0,
    'WORKTREE_INVALID_NAME', `${field} mancante`)
  const ok = BRANCH_PATTERN.test(value) && !value.includes('..') && !value.includes('//')
    && !value.endsWith('.') && !value.endsWith('/') && !/\.lock$/.test(value)
  check(ok, 'WORKTREE_INVALID_NAME', `${field} non valido: «${value}»`)
  return value
}

function checkBaseName(value) {
  check(typeof value === 'string' && value.length > 0,
    'WORKTREE_INVALID_NAME', 'Riferimento di base mancante')
  const ok = BASE_PATTERN.test(value) && !value.includes('..')
    && !value.endsWith('.') && !value.endsWith('/')
  check(ok, 'WORKTREE_INVALID_NAME', `Riferimento di base non valido: «${value}»`)
  return value
}

function checkPlainOptions(options) {
  check(options === undefined || (options !== null && typeof options === 'object' && !Array.isArray(options)),
    'WORKTREE_INVALID_FIELD', 'Opzioni non valide')
  return options ?? {}
}

function rejectUnknownOptions(options, allowed) {
  for (const key of Object.keys(options)) {
    check(allowed.includes(key), 'WORKTREE_INVALID_FIELD', `Opzione non supportata: ${key}`)
  }
}

function repoRootOf(input) {
  check(typeof input === 'string' && input.length > 0,
    'WORKTREE_INVALID_FIELD', 'Radice del repository mancante')
  const absolute = resolve(input)
  const stat = lstatOrNull(absolute)
  check(stat && stat.isDirectory(), 'WORKTREE_INVALID_FIELD',
    `Radice del repository non valida: ${absolute}`)
  return fs.realpathSync(absolute)
}

function worktreesRootOf(root) {
  return join(root, WORKTREES_DIR)
}

function statePathOf(root) {
  return join(root, STATE_FILE)
}

function worktreePathOf(root, id) {
  const worktreesRoot = worktreesRootOf(root)
  const target = join(worktreesRoot, id)
  const rel = relative(worktreesRoot, target)
  check(rel === id && !isAbsolute(rel), 'WORKTREE_INVALID_NAME',
    `Percorso del worktree non sicuro per ${id}`)
  return target
}

export function resolveWorktreePaths(repoRoot) {
  const root = repoRootOf(repoRoot)
  return {
    repoRoot: root,
    worktreesRoot: worktreesRootOf(root),
    stateFile: statePathOf(root),
    mergeLock: join(worktreesRootOf(root), MERGE_LOCK_NAME),
    stateLock: join(worktreesRootOf(root), STATE_LOCK_NAME),
  }
}

// ---------------------------------------------------------------------------
// Comandi Git locali

function gitVersionOrNull() {
  const result = spawnSync('git', ['--version'], {
    encoding: 'utf8', windowsHide: true, env: { ...process.env },
  })
  if (result.error || result.status !== 0) return null
  const raw = (result.stdout ?? '').trim().replace(/^git version\s+/, '')
  return raw || null
}

function runGit(subcommand, args = [], { cwd, config = [], allowFailure = false } = {}) {
  check(GIT_SUBCOMMANDS.includes(subcommand), 'WORKTREE_GIT_DENIED',
    `Comando Git non consentito: ${subcommand}`)
  const argv = [...config, subcommand, ...args]
  const result = spawnSync('git', argv, {
    cwd, encoding: 'utf8', windowsHide: true, maxBuffer: MAX_GIT_BUFFER,
    env: { ...process.env },
  })
  if (result.error) {
    throw fail('WORKTREE_GIT_FAILED', `Git non disponibile: ${result.error.message}`)
  }
  const status = result.status ?? 1
  if (!allowFailure && status !== 0) {
    const detail = firstLine(result.stderr) || firstLine(result.stdout) || `uscita ${status}`
    throw fail('WORKTREE_GIT_FAILED', `Comando git ${subcommand} non riuscito: ${detail}`,
      { status, stderr: result.stderr, stdout: result.stdout })
  }
  return { status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
}

function supportsMergeTree(version) {
  const match = /^(\d+)\.(\d+)/.exec(version ?? '')
  if (!match) return false
  const major = Number(match[1])
  const minor = Number(match[2])
  return major > 2 || (major === 2 && minor >= 38)
}

function revParseOrFail(root, ref, code, message) {
  const result = runGit('rev-parse', ['--verify', '--quiet', `${ref}^{commit}`],
    { cwd: root, allowFailure: true })
  check(result.status === 0, code, message)
  const oid = result.stdout.trim()
  check(COMMIT_PATTERN.test(oid), 'WORKTREE_GIT_FAILED', `Identificatore di commit non valido per ${ref}`)
  return oid
}

function branchExists(root, branch) {
  if (typeof branch !== 'string' || !branch) return false
  const result = runGit('rev-parse', ['--verify', '--quiet', `refs/heads/${branch}^{commit}`],
    { cwd: root, allowFailure: true })
  return result.status === 0
}

function registeredWorktrees(root) {
  const result = runGit('worktree', ['list', '--porcelain'], { cwd: root, allowFailure: true })
  if (result.status !== 0) return null
  const rows = []
  let current = null
  for (const line of result.stdout.split('\n')) {
    if (line.startsWith('worktree ')) {
      current = { path: line.slice('worktree '.length).trim(), branch: null, bare: false, detached: false }
      rows.push(current)
    } else if (!current) continue
    else if (line.startsWith('branch ')) current.branch = line.slice('branch '.length).trim()
    else if (line === 'bare') current.bare = true
    else if (line === 'detached') current.detached = true
  }
  return rows
}

function worktreeLocationOfBranch(root, branch) {
  const rows = registeredWorktrees(root)
  if (!rows) return null
  const ref = `refs/heads/${branch}`
  const found = rows.find(row => row.branch === ref)
  if (!found) return null
  const candidate = resolve(found.path)
  return lstatOrNull(candidate)?.isDirectory() ? candidate : null
}

// ---------------------------------------------------------------------------
// Percorsi gestiti: validazione di symlink, junction e traversal

function assertManagedPathsSafe(root, { worktreesMustExist = false } = {}) {
  const orchestrator = join(root, '.orchestrator')
  let stat = lstatOrNull(orchestrator)
  if (stat) {
    check(stat.isDirectory() && !stat.isSymbolicLink(), 'WORKTREE_LINKED_PATH',
      'Percorso collegato non consentito: .orchestrator')
  }
  const worktreesRoot = worktreesRootOf(root)
  stat = lstatOrNull(worktreesRoot)
  if (stat) {
    check(stat.isDirectory() && !stat.isSymbolicLink(), 'WORKTREE_LINKED_PATH',
      'Percorso collegato non consentito: .orchestrator/worktrees')
    check(isInsideRepository(root, worktreesRoot), 'WORKTREE_LINKED_PATH',
      'La cartella dei worktree esce dal repository')
  } else if (worktreesMustExist) {
    check(false, 'WORKTREE_INVALID_FIELD',
      'Cartella dei worktree assente: eseguire prima un comando di creazione')
  }
  const stateFile = statePathOf(root)
  stat = lstatOrNull(stateFile)
  if (stat) {
    check(stat.isFile() && !stat.isSymbolicLink(), 'WORKTREE_LINKED_PATH',
      'File di stato collegato non consentito')
  }
}

function assertWorktreeTargetSafe(root, target) {
  const worktreesRoot = worktreesRootOf(root)
  check(isInsideRepository(root, target) && isInsideRepository(worktreesRoot, target),
    'WORKTREE_LINKED_PATH', `Il percorso del worktree esce dalla cartella gestita: ${target}`)
  const stat = lstatOrNull(target)
  if (stat) {
    check(stat.isDirectory() && !stat.isSymbolicLink(), 'WORKTREE_LINKED_PATH',
      `Percorso collegato non consentito: ${target}`)
  }
}

// ---------------------------------------------------------------------------
// Esclusioni locali: gli artefatti gestiti non sporcano lo stato del progetto

function excludeFilePath(root) {
  const result = runGit('rev-parse', ['--git-path', 'info/exclude'], { cwd: root, allowFailure: true })
  const raw = result.stdout.trim()
  if (result.status !== 0 || !raw) return null
  return isAbsolute(raw) ? raw : resolve(root, raw)
}

function readExcludeText(file) {
  const stat = lstatOrNull(file)
  if (!stat) return ''
  check(!stat.isSymbolicLink(), 'WORKTREE_LINKED_PATH', 'Percorso collegato non consentito: info/exclude')
  return fs.readFileSync(file, 'utf8')
}

function ensureGitExcludes(root) {
  try {
    const file = excludeFilePath(root)
    if (!file) return { ok: false, file: null, added: [], warning: 'Percorso info/exclude non risolto' }
    let text = readExcludeText(file)
    const lines = text.split(/\r?\n/)
    const missing = EXCLUDE_ENTRIES.filter(entry => !lines.includes(entry))
    if (missing.length) {
      if (text.length && !text.endsWith('\n')) text += '\n'
      if (!lines.includes(EXCLUDE_HEADER)) text += EXCLUDE_HEADER + '\n'
      text += missing.join('\n') + '\n'
      fs.mkdirSync(dirname(file), { recursive: true })
      fs.writeFileSync(file, text)
    }
    return { ok: true, file, added: [...missing], warning: null }
  } catch (error) {
    return { ok: false, file: null, added: [], warning: `Esclusione locale non aggiornata: ${error.message}` }
  }
}

function inspectGitExcludes(root) {
  try {
    const file = excludeFilePath(root)
    if (!file) return { ok: false, file: null, missing: [...EXCLUDE_ENTRIES] }
    const lines = readExcludeText(file).split(/\r?\n/)
    const missing = EXCLUDE_ENTRIES.filter(entry => !lines.includes(entry))
    return { ok: missing.length === 0, file, missing: [...missing] }
  } catch {
    return { ok: false, file: null, missing: [...EXCLUDE_ENTRIES] }
  }
}

function ensureWorktreesRoot(root) {
  assertManagedPathsSafe(root)
  const worktreesRoot = worktreesRootOf(root)
  fs.mkdirSync(worktreesRoot, { recursive: true })
  assertManagedPathsSafe(root, { worktreesMustExist: true })
  const ignoreFile = join(worktreesRoot, '.gitignore')
  if (!lstatOrNull(ignoreFile)) {
    try {
      fs.writeFileSync(ignoreFile, '*\n', { flag: 'wx' })
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
    }
  }
  return { worktreesRoot, exclude: ensureGitExcludes(root) }
}

// ---------------------------------------------------------------------------
// Lock esclusivi locali (.merge.lock, .state.lock)

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code !== 'ESRCH'
  }
}

function staleLockReason(file, stat) {
  let content = null
  try { content = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { content = null }
  if (content && Number.isInteger(content.pid) && content.pid > 0) {
    return isProcessAlive(content.pid) ? null : `processo ${content.pid} non attivo`
  }
  const age = Date.now() - stat.mtimeMs
  if (age > LOCK_ORPHAN_AGE_MS) return 'contenuto illeggibile e lock obsoleto'
  return null
}

function acquireLock(root, name, { id = null } = {}) {
  assertManagedPathsSafe(root, { worktreesMustExist: true })
  const file = join(worktreesRootOf(root), name)
  let fd
  try {
    fd = fs.openSync(file, 'wx', 0o600)
  } catch (error) {
    if (error.code === 'EEXIST') {
      throw fail('WORKTREE_LOCKED',
        `Operazione già in corso (${name}): attendere oppure eseguire worktree recover per liberare i lock obsoleti`)
    }
    throw error
  }
  try {
    fs.writeSync(fd, JSON.stringify({ pid: process.pid, id, at: nowIso() }))
  } catch { /* il lock resta valido anche senza metadati */ }
  fs.closeSync(fd)
  let released = false
  return function release() {
    if (released) return
    released = true
    try { fs.rmSync(file, { force: true }) } catch { /* già rimosso */ }
  }
}

// ---------------------------------------------------------------------------
// Stato dei worktree gestiti (.orchestrator/worktrees-state.json)

function emptyState() {
  return { schemaVersion: STATE_SCHEMA_VERSION, worktrees: [] }
}

function validateEntry(entry) {
  check(entry !== null && typeof entry === 'object' && !Array.isArray(entry),
    'WORKTREE_STATE_CORRUPT', 'Voce di stato non valida')
  check(isSafeName(entry.id), 'WORKTREE_STATE_CORRUPT', 'Identificativo non sicuro nello stato')
  check(STATUSES.includes(entry.status), 'WORKTREE_STATE_CORRUPT', `Stato non riconosciuto: ${entry.status}`)
  check(entry.branch === null || entry.branch === undefined
    || (typeof entry.branch === 'string' && entry.branch.length > 0
      && entry.branch.length <= 200 && !entry.branch.includes('\0') && !entry.branch.startsWith('-')),
  'WORKTREE_STATE_CORRUPT', 'Branch non valido nello stato')
  check(entry.baseCommit === null || entry.baseCommit === undefined || COMMIT_PATTERN.test(entry.baseCommit),
    'WORKTREE_STATE_CORRUPT', 'baseCommit non valido nello stato')
  return entry
}

function readState(root, { allowMissing = true } = {}) {
  const file = statePathOf(root)
  const stat = lstatOrNull(file)
  if (!stat) {
    check(allowMissing, 'WORKTREE_STATE_CORRUPT', `File di stato assente: ${file}`)
    return emptyState()
  }
  check(stat.isFile() && !stat.isSymbolicLink(), 'WORKTREE_LINKED_PATH',
    'File di stato collegato non consentito')
  let parsed
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  } catch {
    throw fail('WORKTREE_STATE_CORRUPT',
      'File di stato non valido: eseguire worktree recover per archiviarlo e ricostruirlo')
  }
  check(parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
    && parsed.schemaVersion === STATE_SCHEMA_VERSION && Array.isArray(parsed.worktrees),
  'WORKTREE_STATE_CORRUPT', 'Struttura del file di stato non riconosciuta')
  for (const entry of parsed.worktrees) validateEntry(entry)
  return parsed
}

function writeState(root, state) {
  assertManagedPathsSafe(root)
  const file = statePathOf(root)
  fs.mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.${randomUUID()}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  try { fs.renameSync(tmp, file) } finally { fs.rmSync(tmp, { force: true }) }
}

function findEntry(state, id) {
  return state.worktrees.find(entry => entry.id === id) ?? null
}

function withStateLock(root, id, fn) {
  const release = acquireLock(root, STATE_LOCK_NAME, { id })
  try {
    return fn()
  } finally {
    release()
  }
}

function updateEntry(root, id, mutate) {
  return withStateLock(root, id, () => {
    const state = readState(root)
    const entry = findEntry(state, id)
    check(entry, 'WORKTREE_NOT_FOUND', `Worktree non registrato: ${id}`)
    mutate(entry)
    entry.updatedAt = nowIso()
    writeState(root, state)
    return entry
  })
}

// ---------------------------------------------------------------------------
// Merge: verifica in sola lettura con git merge-tree

function mergeTreeCheck(root, intoCommit, branchCommit) {
  check(COMMIT_PATTERN.test(intoCommit) && COMMIT_PATTERN.test(branchCommit),
    'WORKTREE_INVALID_FIELD', 'Identificatori di commit non validi per la verifica di merge')
  let result = runGit('merge-tree',
    ['--write-tree', '--name-only', '--no-messages', intoCommit, branchCommit],
    { cwd: root, allowFailure: true })
  if (result.status !== 0 && result.status !== 1) {
    result = runGit('merge-tree', ['--write-tree', intoCommit, branchCommit],
      { cwd: root, allowFailure: true })
  }
  if (result.status === 0 || result.status === 1) {
    const lines = result.stdout.split('\n').map(line => line.trim()).filter(Boolean)
    const tree = COMMIT_PATTERN.test(lines[0] ?? '') ? lines[0] : null
    let conflicts = []
    if (result.status === 1) {
      const names = lines.slice(1)
        .filter(line => !/^(CONFLICT|Auto-merging)/.test(line))
        .map(line => {
          const stage = /^\d{6} \w+ \d+\t(.+)$/.exec(line)
          return stage ? stage[1] : line
        })
      conflicts = [...new Set(names)]
    }
    return { supported: true, clean: result.status === 0, tree, conflicts, legacy: false }
  }
  // Fallback per versioni di Git senza merge-tree moderno: solo segnalazione.
  const base = runGit('merge-base', [intoCommit, branchCommit], { cwd: root, allowFailure: true })
  if (base.status === 0) {
    const legacy = runGit('merge-tree', [base.stdout.trim(), intoCommit, branchCommit],
      { cwd: root, allowFailure: true })
    if (legacy.status === 0) {
      const conflicted = legacy.stdout.split('\n')
        .some(line => line.includes('<<<<<<<') || line.includes('>>>>>>>'))
      return { supported: true, clean: !conflicted, tree: null, conflicts: [], legacy: true }
    }
  }
  return { supported: false, clean: null, tree: null, conflicts: [],
    reason: 'Versione di Git senza supporto merge-tree: aggiornare Git per unire con garanzia' }
}

function commitTree(root, tree, parents, message) {
  check(COMMIT_PATTERN.test(tree), 'WORKTREE_INVALID_FIELD', 'Albero di merge non valido')
  const args = [tree, ...parents.flatMap(parent => ['-p', parent]), '-m', message]
  let result = runGit('commit-tree', args, { cwd: root, allowFailure: true })
  if (result.status !== 0
    && /Please tell me who you are|unable to auto-detect email|Committer identity unknown|empty ident/i.test(result.stderr)) {
    result = runGit('commit-tree', args, {
      cwd: root, allowFailure: true,
      config: ['-c', 'user.name=Codex Orchestrator', '-c', 'user.email=codex-orchestrator@localhost'],
    })
  }
  check(result.status === 0, 'WORKTREE_GIT_FAILED',
    `Creazione del commit di merge non riuscita: ${firstLine(result.stderr) || 'uscita ' + result.status}`)
  const oid = result.stdout.trim()
  check(COMMIT_PATTERN.test(oid), 'WORKTREE_GIT_FAILED', 'Identificatore del commit di merge non valido')
  return oid
}

// ---------------------------------------------------------------------------
// Collisioni e preflight

function collectCollisions(root, { gitAvailable }) {
  const collisions = []
  const worktreesRoot = worktreesRootOf(root)
  let entries = []
  try { entries = readState(root).worktrees } catch (error) {
    collisions.push({ id: null, kind: 'state', detail: error.message })
  }
  const known = new Set(entries.map(entry => entry.id))
  const present = new Set()
  const stat = lstatOrNull(worktreesRoot)
  if (stat && stat.isDirectory() && !stat.isSymbolicLink()) {
    for (const item of fs.readdirSync(worktreesRoot, { withFileTypes: true })) {
      if (item.name.startsWith('.')) continue
      const target = join(worktreesRoot, item.name)
      const targetStat = lstatOrNull(target)
      if (targetStat?.isSymbolicLink()) {
        collisions.push({ id: item.name, kind: 'linked-directory', detail: 'collegamento non consentito' })
        continue
      }
      if (!targetStat?.isDirectory()) continue
      present.add(item.name)
      if (!known.has(item.name)) {
        collisions.push({ id: item.name, kind: 'unregistered-directory',
          detail: 'directory presente ma non registrata nello stato' })
      }
    }
  }
  for (const entry of entries) {
    if (!UNRESOLVED_STATUSES.includes(entry.status)) continue
    if (!present.has(entry.id)) {
      collisions.push({ id: entry.id, kind: 'missing-directory',
        detail: `directory del worktree assente (stato ${entry.status})` })
    } else if (gitAvailable && entry.branch && !branchExists(root, entry.branch)) {
      collisions.push({ id: entry.id, kind: 'missing-branch', detail: `branch ${entry.branch} assente` })
    }
  }
  return collisions
}

function fallbackResult(root, version, reason) {
  return {
    ok: true,
    mode: 'logical-file-locks',
    gitAvailable: false,
    fallback: 'logical-file-locks',
    reason,
    repoRoot: root,
    git: { binary: Boolean(version), version: version ?? null, isRepoRoot: false,
      linkedWorktree: false, worktreeSupported: false, mergeTreeSupported: false },
    workingTree: null,
    worktreesRoot: null,
    state: null,
    exclude: null,
    collisions: [],
    checks: [{ name: 'git', ok: false, detail: reason }],
    warnings: [],
  }
}

export function preflight(repoRoot, options = {}) {
  checkPlainOptions(options)
  const root = repoRootOf(repoRoot)
  const version = gitVersionOrNull()
  if (!version) {
    return fallbackResult(root, null,
      'Git non è disponibile nel PATH: si continua con il fallback non distruttivo logical-file-locks')
  }
  const inside = runGit('rev-parse', ['--is-inside-work-tree'], { cwd: root, allowFailure: true })
  if (inside.status !== 0 || inside.stdout.trim() !== 'true') {
    if (inside.status === 0) {
      const reason = 'La cartella è un repository senza albero di lavoro: i worktree gestiti richiedono un working tree'
      const result = fallbackResult(root, version, reason)
      result.ok = false
      result.gitAvailable = true
      result.fallback = null
      result.mode = null
      result.git.binary = true
      return result
    }
    return fallbackResult(root, version,
      'La cartella non è un repository Git: si continua con il fallback non distruttivo logical-file-locks')
  }

  const checks = []
  const warnings = []
  checks.push({ name: 'git', ok: true, detail: version })

  const topResult = runGit('rev-parse', ['--show-toplevel'], { cwd: root, allowFailure: true })
  let isRepoRoot = false
  if (topResult.status === 0 && topResult.stdout.trim()) {
    isRepoRoot = samePath(resolve(topResult.stdout.trim()), root)
  }
  checks.push({ name: 'repository', ok: isRepoRoot,
    detail: isRepoRoot ? root : 'La cartella non è la radice del repository Git' })

  const gitDirResult = runGit('rev-parse', ['--git-dir'], { cwd: root, allowFailure: true })
  const commonDirResult = runGit('rev-parse', ['--git-common-dir'], { cwd: root, allowFailure: true })
  let linkedWorktree = false
  if (gitDirResult.status === 0 && commonDirResult.status === 0) {
    linkedWorktree = !samePath(resolve(root, gitDirResult.stdout.trim()), resolve(root, commonDirResult.stdout.trim()))
  }
  checks.push({ name: 'worktree-collegato', ok: !linkedWorktree,
    detail: linkedWorktree ? 'La cartella è un worktree collegato' : 'Albero di lavoro principale' })

  const worktreeSupported = registeredWorktrees(root) !== null
  checks.push({ name: 'worktree', ok: worktreeSupported,
    detail: worktreeSupported ? 'git worktree disponibile' : 'git worktree non disponibile' })

  const mergeTreeSupported = supportsMergeTree(version)
  checks.push({ name: 'merge-tree', ok: mergeTreeSupported,
    detail: mergeTreeSupported ? 'git merge-tree disponibile' : 'git merge-tree non disponibile' })

  const statusResult = runGit('status', ['--porcelain'], { cwd: root, allowFailure: true })
  let workingTree = { clean: null, changes: null }
  if (statusResult.status === 0) {
    const changes = statusResult.stdout.split('\n').filter(line => line.length > 0).length
    workingTree = { clean: changes === 0, changes }
  }
  checks.push({ name: 'working-tree', ok: true,
    detail: workingTree.clean === null ? 'stato non rilevato'
      : workingTree.clean ? 'working tree pulito' : `${workingTree.changes} modifiche presenti` })

  let pathsSafe = true
  let pathsReason = null
  try {
    assertManagedPathsSafe(root)
  } catch (error) {
    pathsSafe = false
    pathsReason = error.message
  }
  checks.push({ name: 'percorsi', ok: pathsSafe, detail: pathsReason ?? 'percorsi gestiti sicuri' })

  const gitAvailable = isRepoRoot && !linkedWorktree && worktreeSupported
  let collisions = []
  if (pathsSafe) {
    try { collisions = collectCollisions(root, { gitAvailable }) } catch (error) {
      warnings.push(`Analisi delle collisioni non riuscita: ${error.message}`)
    }
  } else {
    collisions = [{ id: null, kind: 'unsafe-path', detail: pathsReason }]
  }
  checks.push({ name: 'collisioni', ok: collisions.length === 0,
    detail: `${collisions.length} collisioni rilevate` })

  const exclude = isRepoRoot ? inspectGitExcludes(root) : { ok: false, file: null, missing: [...EXCLUDE_ENTRIES] }
  checks.push({ name: 'esclusioni', ok: exclude.ok,
    detail: exclude.ok ? 'esclusioni locali presenti' : 'esclusioni locali da aggiungere' })
  if (!exclude.ok) {
    warnings.push('Le esclusioni locali verranno aggiunte alla prima creazione di un worktree')
  }
  if (!mergeTreeSupported) {
    warnings.push('Senza git merge-tree le unioni vengono rifiutate in modo non distruttivo')
  }

  let stateInfo = { file: statePathOf(root), exists: false, entries: 0, corrupt: false }
  if (lstatOrNull(statePathOf(root))) {
    try {
      const state = readState(root)
      stateInfo = { file: statePathOf(root), exists: true, entries: state.worktrees.length, corrupt: false }
    } catch (error) {
      if (error.code === 'WORKTREE_STATE_CORRUPT') {
        stateInfo = { file: statePathOf(root), exists: true, entries: 0, corrupt: true }
        warnings.push(error.message)
      } else throw error
    }
  }

  let reason = null
  if (!isRepoRoot) reason = 'La cartella indicata non è la radice del repository Git: eseguire dalla radice.'
  else if (linkedWorktree) reason = 'La cartella è un worktree collegato: gestire i worktree dalla radice principale del repository.'
  else if (!worktreeSupported) reason = 'Il comando git worktree non è disponibile in questa versione di Git.'
  else if (!pathsSafe) reason = pathsReason

  return {
    ok: gitAvailable && pathsSafe,
    mode: 'git-worktrees',
    gitAvailable,
    fallback: null,
    reason,
    repoRoot: root,
    git: { binary: true, version, isRepoRoot, linkedWorktree, worktreeSupported, mergeTreeSupported },
    workingTree,
    worktreesRoot: { path: worktreesRootOf(root), exists: Boolean(lstatOrNull(worktreesRootOf(root))) },
    state: stateInfo,
    exclude,
    collisions,
    checks,
    warnings,
  }
}

// ---------------------------------------------------------------------------
// API pubblica

export function createWorktree(repoRoot, options = {}) {
  const parsed = checkPlainOptions(options)
  rejectUnknownOptions(parsed, ['ticketId', 'base', 'plan'])
  const root = repoRootOf(repoRoot)
  const ticket = checkName(parsed.ticketId, 'ticketId')
  const plan = parsed.plan === undefined || parsed.plan === null ? DEFAULT_PLAN : checkName(parsed.plan, 'plan')
  const base = parsed.base === undefined || parsed.base === null ? 'HEAD' : checkBaseName(parsed.base)

  const pf = preflight(root)
  check(pf.gitAvailable, 'WORKTREE_UNAVAILABLE',
    `Worktree Git non disponibili: fallback «logical-file-locks». ${pf.reason ?? ''}`.trim())
  assertManagedPathsSafe(root)
  check(pf.ok, 'WORKTREE_UNAVAILABLE', pf.reason ?? 'Worktree Git non disponibili')

  const branch = `cxo/${plan}/${ticket}`
  const target = worktreePathOf(root, ticket)
  const state = readState(root)
  const existing = findEntry(state, ticket)
  check(!existing, 'WORKTREE_EXISTS',
    `Worktree già registrato per il ticket ${ticket} (stato ${existing?.status})`)
  const branchOwner = state.worktrees.find(entry => entry.branch === branch)
  check(!branchOwner, 'WORKTREE_BRANCH_EXISTS',
    `Branch ${branch} già associato al worktree ${branchOwner?.id}`)
  const targetStat = lstatOrNull(target)
  if (targetStat) {
    check(!targetStat.isSymbolicLink(), 'WORKTREE_LINKED_PATH',
      `Percorso collegato non consentito: ${target}`)
    check(false, 'WORKTREE_PATH_EXISTS', `La cartella del worktree esiste già: ${target}`)
  }
  check(!branchExists(root, branch), 'WORKTREE_BRANCH_EXISTS',
    `Il branch ${branch} esiste già nel repository`)

  const resolved = runGit('rev-parse', ['--verify', '--quiet', `${base}^{commit}`],
    { cwd: root, allowFailure: true })
  check(resolved.status === 0, 'WORKTREE_BASE_INVALID', `Riferimento di base non valido: ${base}`)
  const baseCommit = resolved.stdout.trim()
  check(COMMIT_PATTERN.test(baseCommit), 'WORKTREE_GIT_FAILED', 'Commit di base non valido')

  const ensured = ensureWorktreesRoot(root)
  assertWorktreeTargetSafe(root, target)
  const add = runGit('worktree', ['add', '-b', branch, target, baseCommit],
    { cwd: root, allowFailure: true })
  if (add.status !== 0) {
    throw fail('WORKTREE_GIT_FAILED',
      `Creazione del worktree non riuscita: ${firstLine(add.stderr) || 'uscita ' + add.status}`,
      { stderr: add.stderr })
  }
  const createdStat = lstatOrNull(target)
  check(createdStat && createdStat.isDirectory() && !createdStat.isSymbolicLink(),
    'WORKTREE_LINKED_PATH', `Worktree creato ma percorso non sicuro: ${target}`)
  check(isInsideRepository(worktreesRootOf(root), target), 'WORKTREE_LINKED_PATH',
    `Il worktree creato esce dalla cartella gestita: ${target}`)

  const timestamp = nowIso()
  const entry = {
    id: ticket,
    ticketId: ticket,
    branch,
    plan,
    base,
    baseCommit,
    path: toPosix(relative(root, target)),
    status: 'active',
    createdAt: timestamp,
    updatedAt: timestamp,
  }
  withStateLock(root, ticket, () => {
    const current = readState(root)
    check(!findEntry(current, ticket), 'WORKTREE_EXISTS',
      `Worktree già registrato per il ticket ${ticket}`)
    current.worktrees.push(entry)
    writeState(root, current)
  })

  const warnings = []
  if (!ensured.exclude.ok && ensured.exclude.warning) warnings.push(ensured.exclude.warning)
  return {
    ok: true,
    id: ticket,
    ticketId: ticket,
    branch,
    plan,
    base,
    baseCommit,
    path: target,
    relativePath: entry.path,
    status: 'active',
    createdAt: timestamp,
    warnings,
  }
}

export function listWorktrees(repoRoot) {
  const root = repoRootOf(repoRoot)
  const pf = preflight(root)
  const state = readState(root)
  const registered = pf.gitAvailable ? registeredWorktrees(root) : null
  const rows = state.worktrees.map(entry => {
    const target = worktreePathOf(root, entry.id)
    const stat = lstatOrNull(target)
    const present = Boolean(stat && stat.isDirectory() && !stat.isSymbolicLink())
    const linked = Boolean(stat && stat.isSymbolicLink())
    const registeredHere = registered ? registered.some(row => samePath(row.path, target)) : null
    const branchHere = pf.gitAvailable && entry.branch ? branchExists(root, entry.branch) : null
    let status = entry.status
    if (UNRESOLVED_STATUSES.includes(entry.status)) {
      if (!present || linked || branchHere === false || registeredHere === false) status = 'orphaned'
    }
    return {
      id: entry.id,
      ticketId: entry.ticketId ?? null,
      branch: entry.branch ?? null,
      plan: entry.plan ?? null,
      status,
      storedStatus: entry.status,
      present,
      linked,
      registered: registeredHere,
      branchExists: branchHere,
      path: target,
      relativePath: entry.path ?? null,
      base: entry.base ?? null,
      baseCommit: entry.baseCommit ?? null,
      createdAt: entry.createdAt ?? null,
      updatedAt: entry.updatedAt ?? null,
      mergedInto: entry.mergedInto ?? null,
      mergedAt: entry.mergedAt ?? null,
      mergeCommit: entry.mergeCommit ?? null,
      conflicts: entry.conflicts ?? null,
    }
  }).sort((left, right) => left.id.localeCompare(right.id))
  return {
    ok: true,
    repoRoot: root,
    mode: pf.mode,
    gitAvailable: pf.gitAvailable,
    fallback: pf.fallback,
    worktrees: rows,
  }
}

export function inspectWorktree(repoRoot, id) {
  const root = repoRootOf(repoRoot)
  const worktreeId = checkName(id, 'id')
  const pf = preflight(root)
  check(pf.gitAvailable, 'WORKTREE_UNAVAILABLE',
    `Ispezione non disponibile senza Git: fallback «logical-file-locks». ${pf.reason ?? ''}`.trim())
  const state = readState(root)
  const entry = findEntry(state, worktreeId)
  check(entry, 'WORKTREE_NOT_FOUND', `Worktree non registrato: ${worktreeId}`)
  const target = worktreePathOf(root, worktreeId)
  assertWorktreeTargetSafe(root, target)
  const stat = lstatOrNull(target)
  check(stat, 'WORKTREE_MISSING_DIRECTORY',
    `Cartella del worktree assente (${worktreeId}): eseguire worktree recover`)

  const statusResult = runGit('status', ['--porcelain'], { cwd: target, allowFailure: true })
  const dirty = statusResult.status === 0
    ? statusResult.stdout.split('\n').filter(line => line.length > 0)
    : null
  let files = null
  let diffStat = null
  let ahead = null
  if (entry.baseCommit) {
    const diff = runGit('diff', ['--name-status', entry.baseCommit], { cwd: target, allowFailure: true })
    if (diff.status === 0) {
      files = diff.stdout.split('\n').filter(Boolean).map(line => {
        const [change, ...rest] = line.split('\t')
        return { change, file: rest.join('\t') }
      })
    }
    const statDiff = runGit('diff', ['--stat', entry.baseCommit], { cwd: target, allowFailure: true })
    if (statDiff.status === 0) diffStat = statDiff.stdout.split('\n').filter(Boolean)
    const count = runGit('rev-list', ['--count', `${entry.baseCommit}..HEAD`], { cwd: target, allowFailure: true })
    if (count.status === 0) ahead = Number(count.stdout.trim())
  }
  const clean = dirty !== null && dirty.length === 0
  return {
    ok: true,
    id: worktreeId,
    status: entry.status,
    path: target,
    branch: entry.branch ?? null,
    base: entry.base ?? null,
    baseCommit: entry.baseCommit ?? null,
    clean,
    changes: dirty === null ? null : dirty.length,
    dirty,
    files,
    diffStat,
    ahead,
    ready: clean && (ahead ?? 0) > 0,
  }
}

export function mergeCheck(repoRoot, id, options = {}) {
  const parsed = checkPlainOptions(options)
  rejectUnknownOptions(parsed, ['into'])
  const root = repoRootOf(repoRoot)
  const worktreeId = checkName(id, 'id')
  const into = checkBranchName(parsed.into)
  const pf = preflight(root)
  check(pf.gitAvailable && pf.ok, 'WORKTREE_UNAVAILABLE', pf.reason ?? 'Worktree Git non disponibili')
  const state = readState(root)
  const entry = findEntry(state, worktreeId)
  check(entry, 'WORKTREE_NOT_FOUND', `Worktree non registrato: ${worktreeId}`)
  check(entry.status !== 'cleaned', 'WORKTREE_CLEANED',
    `Il worktree ${worktreeId} è già stato rimosso`)
  check(entry.branch, 'WORKTREE_BRANCH_MISSING',
    `Branch del worktree ${worktreeId} non noto: eseguire worktree recover`)

  const intoCommit = revParseOrFail(root, `refs/heads/${into}`, 'WORKTREE_INTO_NOT_FOUND',
    `Branch di destinazione inesistente: ${into}`)
  const branchCommit = revParseOrFail(root, `refs/heads/${entry.branch}`, 'WORKTREE_BRANCH_MISSING',
    `Branch del worktree assente: ${entry.branch}`)
  const baseResult = runGit('merge-base', [intoCommit, branchCommit], { cwd: root, allowFailure: true })
  const baseCommit = baseResult.status === 0 ? baseResult.stdout.trim() : null
  const ancestor = runGit('merge-base', ['--is-ancestor', branchCommit, intoCommit],
    { cwd: root, allowFailure: true })
  const alreadyMerged = ancestor.status === 0
  if (alreadyMerged) {
    return {
      ok: true, id: worktreeId, branch: entry.branch, into, intoCommit, branchCommit,
      baseCommit, clean: true, conflicts: [], supported: true, tree: null, alreadyMerged: true,
      message: `Il branch ${entry.branch} è già contenuto in ${into}`,
    }
  }
  const mergeTree = mergeTreeCheck(root, intoCommit, branchCommit)
  const message = !mergeTree.supported ? mergeTree.reason
    : mergeTree.clean ? `Merge di ${entry.branch} in ${into} pulito`
      : `Il merge produrrebbe conflitti su: ${mergeTree.conflicts.join(', ') || 'file non elencati'}`
  return {
    ok: true, id: worktreeId, branch: entry.branch, into, intoCommit, branchCommit,
    baseCommit, clean: mergeTree.clean, conflicts: mergeTree.conflicts,
    supported: mergeTree.supported, tree: mergeTree.tree, legacy: mergeTree.legacy ?? false,
    alreadyMerged: false, message,
  }
}

export function mergeWorktree(repoRoot, id, options = {}) {
  const parsed = checkPlainOptions(options)
  rejectUnknownOptions(parsed, ['into', 'confirm'])
  check(parsed.confirm === true, 'CONFIRM_REQUIRED',
    'Unione non confermata: verificare con merge-check e ripetere con confirm (--confirm)')
  const root = repoRootOf(repoRoot)
  const worktreeId = checkName(id, 'id')
  const into = checkBranchName(parsed.into)
  const pf = preflight(root)
  check(pf.gitAvailable && pf.ok, 'WORKTREE_UNAVAILABLE', pf.reason ?? 'Worktree Git non disponibili')
  assertManagedPathsSafe(root, { worktreesMustExist: true })

  const release = acquireLock(root, MERGE_LOCK_NAME, { id: worktreeId })
  try {
    const state = readState(root)
    const entry = findEntry(state, worktreeId)
    check(entry, 'WORKTREE_NOT_FOUND', `Worktree non registrato: ${worktreeId}`)
    check(entry.status !== 'cleaned', 'WORKTREE_CLEANED',
      `Il worktree ${worktreeId} è già stato rimosso`)
    if (entry.status === 'merged') {
      return {
        ok: true, id: worktreeId, status: 'merged', alreadyMerged: true,
        branch: entry.branch ?? null, into: entry.mergedInto ?? into,
        mergeCommit: entry.mergeCommit ?? null,
        message: 'Il risultato risulta già integrato in precedenza',
      }
    }
    check(entry.branch, 'WORKTREE_BRANCH_MISSING',
      `Branch del worktree ${worktreeId} non noto: eseguire worktree recover`)
    const branch = entry.branch
    const intoCommit = revParseOrFail(root, `refs/heads/${into}`, 'WORKTREE_INTO_NOT_FOUND',
      `Branch di destinazione inesistente: ${into}`)
    const branchCommit = revParseOrFail(root, `refs/heads/${branch}`, 'WORKTREE_BRANCH_MISSING',
      `Branch del worktree assente: ${branch}`)

    const ancestor = runGit('merge-base', ['--is-ancestor', branchCommit, intoCommit],
      { cwd: root, allowFailure: true })
    if (ancestor.status === 0) {
      const updated = updateEntry(root, worktreeId, row => {
        row.status = 'merged'
        row.mergedInto = into
        row.mergedAt = nowIso()
        row.mergeCommit = null
        row.alreadyMerged = true
        delete row.conflicts
      })
      return {
        ok: true, id: worktreeId, status: 'merged', alreadyMerged: true,
        branch, into, mergeCommit: null, intoPrevious: intoCommit,
        message: `Il branch ${branch} era già contenuto in ${into}`,
        workingTreeRefreshed: null, updatedAt: updated.updatedAt,
      }
    }

    const mergeTree = mergeTreeCheck(root, intoCommit, branchCommit)
    check(mergeTree.supported, 'WORKTREE_UNAVAILABLE', mergeTree.reason ?? 'merge-tree non disponibile')
    if (!mergeTree.clean) {
      const updated = updateEntry(root, worktreeId, row => {
        row.status = 'merge_conflict'
        row.conflicts = mergeTree.conflicts
        row.mergeConflictInto = into
        row.mergeConflictAt = nowIso()
      })
      return {
        ok: false, id: worktreeId, status: 'merge_conflict',
        branch, into, conflicts: mergeTree.conflicts,
        preserved: { worktree: true, branch: true },
        message: `Conflitti rilevati su: ${mergeTree.conflicts.join(', ') || 'file non elencati'}. `
          + 'Nessuna forzatura: worktree e branch restano intatti, risolvere manualmente e ripetere merge',
        updatedAt: updated.updatedAt,
      }
    }

    const message = `merge: integra ${entry.ticketId ?? worktreeId} (${branch}) in ${into}\n\n`
      + `Unione del branch ${branch} nel branch ${into} gestita da Codex Orchestrator `
      + `(worktree ${worktreeId}).\n`
    const mergeCommit = commitTree(root, mergeTree.tree, [intoCommit, branchCommit], message)

    const location = worktreeLocationOfBranch(root, into)
    let workingTreeRefreshed = null
    let warning = null
    if (location) {
      const ff = runGit('merge', ['--ff-only', mergeCommit], { cwd: location, allowFailure: true })
      if (ff.status !== 0) {
        return {
          ok: false, id: worktreeId, status: entry.status, blocked: 'working_tree_dirty',
          branch, into, mergeCommit: null,
          message: 'Unione rinviata: il working tree che ospita il branch di destinazione contiene '
            + 'modifiche non committate che il merge toccherebbe. Nessuna modifica è stata applicata. '
            + `Dettaglio: ${firstLine(ff.stderr) || firstLine(ff.stdout) || 'fast-forward rifiutato'}`,
        }
      }
      workingTreeRefreshed = true
      const moved = revParseOrFail(root, `refs/heads/${into}`, 'WORKTREE_GIT_FAILED',
        `Branch di destinazione non risolvibile dopo il merge: ${into}`)
      if (moved !== mergeCommit) {
        warning = 'Il branch di destinazione è stato aggiornato da un altro processo durante l’unione'
      }
    } else {
      const update = runGit('update-ref', [`refs/heads/${into}`, mergeCommit, intoCommit],
        { cwd: root, allowFailure: true })
      if (update.status !== 0) {
        return {
          ok: false, id: worktreeId, status: entry.status, blocked: 'merge_race',
          branch, into, mergeCommit: null,
          message: 'Il branch di destinazione è cambiato durante l’unione: ripetere merge-check e merge. '
            + 'Nessuna modifica è stata applicata.',
        }
      }
      workingTreeRefreshed = false
    }

    const updated = updateEntry(root, worktreeId, row => {
      row.status = 'merged'
      row.mergedInto = into
      row.mergedAt = nowIso()
      row.mergeCommit = mergeCommit
      delete row.conflicts
    })
    return {
      ok: true, id: worktreeId, status: 'merged', alreadyMerged: false,
      branch, into, mergeCommit, intoPrevious: intoCommit,
      workingTreeRefreshed,
      workingTreeTouched: workingTreeRefreshed === true,
      warning,
      updatedAt: updated.updatedAt,
      message: `Branch ${branch} unito in ${into} senza forzature`,
    }
  } finally {
    release()
  }
}

export function cleanupWorktree(repoRoot, id, options = {}) {
  const parsed = checkPlainOptions(options)
  rejectUnknownOptions(parsed, ['force'])
  check(parsed.force === undefined || typeof parsed.force === 'boolean',
    'WORKTREE_INVALID_FIELD', 'Opzione force non valida')
  const force = parsed.force === true
  const root = repoRootOf(repoRoot)
  const worktreeId = checkName(id, 'id')
  const pf = preflight(root)
  if (pf.gitAvailable && lstatOrNull(join(worktreesRootOf(root), MERGE_LOCK_NAME))) {
    throw fail('WORKTREE_LOCKED',
      'Unione in corso (lock .merge.lock presente): attendere oppure eseguire worktree recover per liberare i lock obsoleti')
  }
  const state = readState(root)
  const entry = findEntry(state, worktreeId)
  check(entry, 'WORKTREE_NOT_FOUND', `Worktree non registrato: ${worktreeId}`)
  if (entry.status === 'cleaned') {
    return {
      ok: true, id: worktreeId, status: 'cleaned', alreadyCleaned: true,
      branch: entry.branch ?? null, branchPreserved: true, removed: false,
    }
  }
  if (entry.status !== 'merged' && !force) {
    throw fail('WORKTREE_NOT_MERGED',
      `Rimozione rifiutata: il worktree ${worktreeId} contiene modifiche non integrate `
      + `(stato ${entry.status}). Usare --force per rimuoverlo comunque: il branch `
      + `${entry.branch ?? 'associato'} verrà in ogni caso preservato.`)
  }

  const target = worktreePathOf(root, worktreeId)
  const stat = lstatOrNull(target)
  let removed = false
  let method = 'already-missing'
  if (stat) {
    check(!stat.isSymbolicLink(), 'WORKTREE_LINKED_PATH', `Percorso collegato non consentito: ${target}`)
    const registered = pf.gitAvailable ? registeredWorktrees(root) : null
    const isRegistered = Boolean(registered && registered.some(row => samePath(row.path, target)))
    if (isRegistered) {
      const args = ['remove', ...(force ? ['--force'] : []), target]
      const result = runGit('worktree', args, { cwd: root, allowFailure: true })
      if (result.status !== 0) {
        if (!force) {
          throw fail('WORKTREE_NOT_MERGED',
            `Il worktree ${worktreeId} contiene modifiche non committate che andrebbero perse. `
            + `Usare --force per rimuoverlo comunque. Dettaglio: ${firstLine(result.stderr) || 'rimozione rifiutata'}`)
        }
        throw fail('WORKTREE_GIT_FAILED',
          `Rimozione del worktree non riuscita: ${firstLine(result.stderr) || 'uscita ' + result.status}`)
      }
      removed = true
      method = 'git-worktree-remove'
    } else {
      check(force, 'WORKTREE_NOT_MERGED',
        `Il worktree ${worktreeId} non risulta registrato come worktree Git: usare --force per rimuovere la cartella`)
      fs.rmSync(target, { recursive: true, force: false })
      removed = true
      method = 'removed-directory'
    }
  }
  if (pf.gitAvailable) {
    runGit('worktree', ['prune'], { cwd: root, allowFailure: true })
  }
  updateEntry(root, worktreeId, row => {
    row.status = 'cleaned'
    row.cleanedAt = nowIso()
    row.cleanupMethod = method
    delete row.conflicts
  })
  return {
    ok: true, id: worktreeId, status: 'cleaned', alreadyCleaned: false,
    removed, method, branch: entry.branch ?? null, branchPreserved: true,
  }
}

export function recoverWorktrees(repoRoot) {
  const root = repoRootOf(repoRoot)
  const report = {
    ok: true,
    repoRoot: root,
    gitAvailable: false,
    fallback: null,
    actions: [],
    warnings: [],
    stateBackedUp: null,
    message: null,
  }
  const pf = preflight(root)
  report.gitAvailable = pf.gitAvailable
  report.fallback = pf.fallback ?? null

  const worktreesRoot = worktreesRootOf(root)
  const stateFile = statePathOf(root)
  const hasWorktreesDir = Boolean(lstatOrNull(worktreesRoot))
  const hasState = Boolean(lstatOrNull(stateFile))
  if (!hasWorktreesDir && !hasState) {
    report.message = 'Nessun worktree gestito da ripristinare'
    return report
  }
  try {
    assertManagedPathsSafe(root)
  } catch (error) {
    report.warnings.push(error.message)
    report.message = 'Ripristino rifiutato: percorsi gestiti non sicuri'
    return report
  }

  for (const name of [MERGE_LOCK_NAME, STATE_LOCK_NAME]) {
    const file = join(worktreesRoot, name)
    const stat = lstatOrNull(file)
    if (!stat) continue
    const reason = staleLockReason(file, stat)
    if (reason) {
      fs.rmSync(file, { force: true })
      report.actions.push({ action: 'clear_lock', lock: name, reason })
    } else {
      report.warnings.push(`Lock attivo mantenuto: ${name}`)
    }
  }

  let state
  try {
    state = readState(root)
  } catch (error) {
    if (error.code !== 'WORKTREE_STATE_CORRUPT') throw error
    const backup = `${stateFile}.corrupt-${nowIso().replace(/[:.]/g, '-')}`
    try {
      fs.renameSync(stateFile, backup)
    } catch (renameError) {
      report.warnings.push(`Stato non valido e non archiviabile: ${renameError.message}`)
      report.message = 'Ripristino incompleto: il file di stato non è recuperabile'
      return report
    }
    report.actions.push({ action: 'state_backup', file: backup, reason: error.message })
    report.stateBackedUp = backup
    state = emptyState()
  }

  let changed = report.stateBackedUp !== null
  const entries = state.worktrees
  const known = new Map(entries.map(entry => [entry.id, entry]))
  const registered = pf.gitAvailable ? registeredWorktrees(root) : null

  for (const entry of entries) {
    const expectedRelative = toPosix(relative(root, worktreePathOf(root, entry.id)))
    if (entry.path && entry.path !== expectedRelative) {
      report.actions.push({ action: 'unsafe_path', id: entry.id, expected: expectedRelative, found: entry.path })
      report.warnings.push(`Voce ${entry.id} ignorata: percorso registrato incoerente`)
      continue
    }
    if (!UNRESOLVED_STATUSES.includes(entry.status)) continue
    const target = worktreePathOf(root, entry.id)
    const stat = lstatOrNull(target)
    const present = Boolean(stat && stat.isDirectory() && !stat.isSymbolicLink())
    if (!present) {
      entry.status = 'orphaned'
      entry.orphanedAt = nowIso()
      report.actions.push({ action: 'mark_orphaned', id: entry.id, reason: 'directory assente' })
      changed = true
      continue
    }
    if (registered && !registered.some(row => samePath(row.path, target))) {
      const repair = runGit('worktree', ['repair', target], { cwd: root, allowFailure: true })
      if (repair.status === 0) {
        report.actions.push({ action: 'repair_registration', id: entry.id })
      } else {
        entry.status = 'orphaned'
        entry.orphanedAt = nowIso()
        report.actions.push({ action: 'mark_orphaned', id: entry.id, reason: 'registrazione Git assente' })
        changed = true
        continue
      }
    }
    if (pf.gitAvailable && entry.branch && !branchExists(root, entry.branch)) {
      entry.status = 'orphaned'
      entry.orphanedAt = nowIso()
      report.actions.push({ action: 'mark_orphaned', id: entry.id, reason: 'branch assente' })
      changed = true
    }
  }

  const dirIds = []
  if (hasWorktreesDir) {
    for (const item of fs.readdirSync(worktreesRoot, { withFileTypes: true })) {
      if (item.name.startsWith('.')) continue
      const target = join(worktreesRoot, item.name)
      const stat = lstatOrNull(target)
      if (stat?.isSymbolicLink()) {
        report.warnings.push(`Directory collegata ignorata: ${item.name}`)
        continue
      }
      if (!stat?.isDirectory()) continue
      dirIds.push(item.name)
    }
  }
  for (const name of dirIds) {
    if (known.has(name)) continue
    if (!isSafeName(name)) {
      report.warnings.push(`Directory ignorata (nome non gestibile): ${name}`)
      continue
    }
    const target = join(worktreesRoot, name)
    let branch = null
    if (pf.gitAvailable) {
      const head = runGit('symbolic-ref', ['--short', '-q', 'HEAD'], { cwd: target, allowFailure: true })
      if (head.status === 0 && head.stdout.trim()) branch = head.stdout.trim()
    }
    const timestamp = nowIso()
    entries.push({
      id: name, ticketId: name, branch, plan: null, base: null, baseCommit: null,
      path: toPosix(relative(root, target)), status: 'orphaned', discovered: true,
      createdAt: timestamp, updatedAt: timestamp,
    })
    report.actions.push({ action: 'adopt_orphan', id: name,
      reason: 'directory presente senza metadati' })
    changed = true
  }

  if (pf.gitAvailable) {
    const dry = runGit('worktree', ['prune', '--dry-run'], { cwd: root, allowFailure: true })
    const dryText = `${dry.stdout}\n${dry.stderr}`.trim()
    if (dry.status === 0 && dryText) {
      const count = dryText.split('\n').filter(Boolean).length
      runGit('worktree', ['prune'], { cwd: root, allowFailure: true })
      report.actions.push({ action: 'prune_registrations', count })
    }
  }

  if (changed) writeState(root, state)
  const summary = report.actions.filter(action => action.action !== 'prune_registrations').length
  report.message = changed
    ? `Ripristino completato: ${summary} azioni applicate`
    : 'Nessuna incoerenza rilevata'
  return report
}
