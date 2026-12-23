// V3-05 — Test dei worktree Git paralleli (oracoli A14, A15, A16, A17).
// Ogni scenario lavora esclusivamente in directory temporanee isolate
// create con os.tmpdir(): nessun test tocca il repository dello sviluppatore.

import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync,
  existsSync, rmSync, symlinkSync, rmdirSync, unlinkSync, lstatSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname, isAbsolute } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import {
  preflight,
  createWorktree,
  listWorktrees,
  inspectWorktree,
  mergeCheck,
  mergeWorktree,
  cleanupWorktree,
  recoverWorktrees,
  resolveWorktreePaths,
  GIT_SUBCOMMANDS,
} from './plugins/codex-orchestrator/worktree.mjs'
import { runWorktreeCli } from './plugins/codex-orchestrator/worktree-cli.mjs'

// Configurazione Git isolata: i test non leggono né scrivono la
// configurazione globale dell'utente. L'identità viene impostata
// per singolo repository temporaneo.
const envDir = mkdtempSync(join(tmpdir(), 'cxo-v3-05-env-'))
const emptyGitConfig = join(envDir, 'gitconfig')
writeFileSync(emptyGitConfig, '')
process.env.GIT_CONFIG_GLOBAL = emptyGitConfig
process.env.GIT_CONFIG_NOSYSTEM = '1'
after(() => rmSync(envDir, { recursive: true, force: true }))

const CLI_PATH = fileURLToPath(new URL('./plugins/codex-orchestrator/worktree-cli.mjs', import.meta.url))
const MODULE_PATH = fileURLToPath(new URL('./plugins/codex-orchestrator/worktree.mjs', import.meta.url))

function gitRun(cwd, ...args) {
  return spawnSync('git',
    ['-c', 'user.name=Prova V3-05', '-c', 'user.email=v3-05@example.test', '-c', 'commit.gpgsign=false', ...args],
    { cwd, encoding: 'utf8', env: { ...process.env }, maxBuffer: 16 * 1024 * 1024 })
}

function gitOk(cwd, ...args) {
  const result = gitRun(cwd, ...args)
  assert.equal(result.status, 0, `git ${args.join(' ')} non riuscito: ${result.stderr || result.stdout}`)
  return result.stdout.trimEnd()
}

function makeRepo(t) {
  const base = mkdtempSync(join(tmpdir(), 'cxo-v3-05-'))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const repo = join(base, 'repo')
  mkdirSync(repo)
  gitOk(repo, 'init', '-q', '-b', 'main')
  gitOk(repo, 'config', 'core.autocrlf', 'false')
  gitOk(repo, 'config', 'user.name', 'Prova V3-05')
  gitOk(repo, 'config', 'user.email', 'v3-05@example.test')
  gitOk(repo, 'config', 'commit.gpgsign', 'false')
  writeFileSync(join(repo, 'a.mjs'), 'export const value = 1\n')
  writeFileSync(join(repo, 'b.mjs'), 'export const value = 1\n')
  writeFileSync(join(repo, 'dirty.txt'), 'contenuto originale\n')
  gitOk(repo, 'add', '-A')
  gitOk(repo, 'commit', '-q', '-m', 'base')
  return { base, repo }
}

function commitFile(worktreePath, file, content, message) {
  writeFileSync(join(worktreePath, file), content)
  gitOk(worktreePath, 'add', '-A')
  gitOk(worktreePath, 'commit', '-q', '-m', message)
  return gitOk(worktreePath, 'rev-parse', 'HEAD')
}

function readStateFile(repo) {
  return JSON.parse(readFileSync(resolveWorktreePaths(repo).stateFile, 'utf8'))
}

function samePathForTest(left, right) {
  const normalize = (path) => {
    let result = resolve(path)
    try { result = fs.realpathSync(result) } catch { /* percorso già assoluto */ }
    return process.platform === 'win32' ? result.toLowerCase() : result
  }
  return normalize(left) === normalize(right)
}

function removeLink(path) {
  try { rmdirSync(path) } catch { unlinkSync(path) }
}

test('A14 — T-A e T-B paralleli: merge pulito e file sporco intatto', (t) => {
  const { repo } = makeRepo(t)
  const dirtyContent = 'contenuto sporco di prova\n'
  writeFileSync(join(repo, 'dirty.txt'), dirtyContent)

  const pf = preflight(repo)
  assert.equal(pf.ok, true)
  assert.equal(pf.gitAvailable, true)
  assert.equal(pf.mode, 'git-worktrees')
  assert.equal(pf.git.isRepoRoot, true)
  assert.equal(pf.git.worktreeSupported, true)
  assert.equal(pf.workingTree.clean, false)
  assert.ok(pf.workingTree.changes >= 1)
  assert.ok(!existsSync(join(repo, '.orchestrator')), 'preflight non deve creare artefatti')
  assert.ok(Array.isArray(pf.checks) && pf.checks.every(entry => typeof entry.name === 'string'))
  assert.equal(gitOk(repo, 'status', '--porcelain'), ' M dirty.txt')

  const worktreeA = createWorktree(repo, { ticketId: 'T-A', plan: 'run-14', base: 'main' })
  const worktreeB = createWorktree(repo, { ticketId: 'T-B', plan: 'run-14', base: 'main' })
  assert.equal(worktreeA.status, 'active')
  assert.equal(worktreeA.branch, 'cxo/run-14/T-A')
  assert.equal(worktreeB.branch, 'cxo/run-14/T-B')
  assert.ok(samePathForTest(worktreeA.path, join(repo, '.orchestrator', 'worktrees', 'T-A')))
  assert.ok(lstatSync(join(worktreeA.path, '.git')).isFile(), 'il worktree usa un file .git di rinvio')

  // La creazione non tocca né lo stato sporco né i file del progetto
  assert.equal(gitOk(repo, 'status', '--porcelain'), ' M dirty.txt')
  assert.equal(readFileSync(join(repo, 'dirty.txt'), 'utf8'), dirtyContent)
  assert.equal(readFileSync(join(repo, 'a.mjs'), 'utf8'), 'export const value = 1\n')

  commitFile(worktreeA.path, 'a.mjs', 'export const value = 2\n', 'T-A cambia a.mjs')
  commitFile(worktreeB.path, 'b.mjs', 'export const value = 2\n', 'T-B cambia b.mjs')

  const inspectA = inspectWorktree(repo, 'T-A')
  assert.equal(inspectA.clean, true)
  assert.equal(inspectA.ahead, 1)
  assert.deepEqual(inspectA.files, [{ change: 'M', file: 'a.mjs' }])
  assert.equal(inspectA.ready, true)

  writeFileSync(join(worktreeA.path, 'a.mjs'), 'export const value = 3\n')
  const inspectDirty = inspectWorktree(repo, 'T-A')
  assert.equal(inspectDirty.clean, false)
  assert.ok(inspectDirty.changes >= 1)
  gitOk(worktreeA.path, 'checkout', '--', 'a.mjs')

  const mainBefore = gitOk(repo, 'rev-parse', 'main')
  const checkA = mergeCheck(repo, 'T-A', { into: 'main' })
  assert.equal(checkA.clean, true)
  assert.deepEqual(checkA.conflicts, [])
  assert.equal(checkA.alreadyMerged, false)
  assert.equal(checkA.supported, true)
  assert.equal(gitOk(repo, 'rev-parse', 'main'), mainBefore, 'merge-check non deve muovere il branch')

  assert.throws(() => mergeWorktree(repo, 'T-A', { into: 'main' }), { code: 'CONFIRM_REQUIRED' })

  const mergeA = mergeWorktree(repo, 'T-A', { into: 'main', confirm: true })
  assert.equal(mergeA.ok, true)
  assert.equal(mergeA.status, 'merged')
  assert.equal(mergeA.workingTreeRefreshed, true)
  const parentsA = gitOk(repo, 'rev-list', '--parents', '-n', '1', mergeA.mergeCommit).split(' ').slice(1)
  assert.equal(parentsA.length, 2, 'il commit di unione deve avere due genitori')

  const mergeB = mergeWorktree(repo, 'T-B', { into: 'main', confirm: true })
  assert.equal(mergeB.ok, true)
  assert.equal(mergeB.status, 'merged')

  // Il merge è avvenuto e il file sporco preesistente è rimasto intatto
  assert.equal(readFileSync(join(repo, 'a.mjs'), 'utf8'), 'export const value = 2\n')
  assert.equal(readFileSync(join(repo, 'b.mjs'), 'utf8'), 'export const value = 2\n')
  assert.equal(readFileSync(join(repo, 'dirty.txt'), 'utf8'), dirtyContent)
  assert.equal(gitOk(repo, 'status', '--porcelain'), ' M dirty.txt')
  assert.equal(gitOk(repo, 'stash', 'list'), '', 'nessuno stash deve essere creato')
  assert.equal(gitOk(repo, 'show', 'main:a.mjs'), 'export const value = 2')
  assert.equal(gitOk(repo, 'show', 'main:b.mjs'), 'export const value = 2')

  const rows = listWorktrees(repo).worktrees
  assert.deepEqual(rows.map(row => [row.id, row.status]), [['T-A', 'merged'], ['T-B', 'merged']])

  const cleanupA = cleanupWorktree(repo, 'T-A')
  assert.equal(cleanupA.status, 'cleaned')
  assert.equal(cleanupA.branchPreserved, true)
  assert.ok(!existsSync(worktreeA.path))
  assert.ok(gitOk(repo, 'rev-parse', '--verify', 'refs/heads/cxo/run-14/T-A'))
  assert.equal(cleanupWorktree(repo, 'T-A').alreadyCleaned, true)
  assert.equal(cleanupWorktree(repo, 'T-B').status, 'cleaned')
  assert.equal(gitOk(repo, 'status', '--porcelain'), ' M dirty.txt')
})

test('merge su branch non estratto: aggiorna il ref senza toccare il working tree', (t) => {
  const { repo } = makeRepo(t)
  const dirtyContent = 'contenuto sporco di prova\n'
  writeFileSync(join(repo, 'dirty.txt'), dirtyContent)
  gitOk(repo, 'branch', 'release')
  const mainBefore = gitOk(repo, 'rev-parse', 'main')

  const worktree = createWorktree(repo, { ticketId: 'T-R', plan: 'run-r', base: 'release' })
  commitFile(worktree.path, 'a.mjs', 'export const value = 8\n', 'T-R')

  const merged = mergeWorktree(repo, 'T-R', { into: 'release', confirm: true })
  assert.equal(merged.ok, true)
  assert.equal(merged.status, 'merged')
  assert.equal(merged.workingTreeRefreshed, false)
  assert.equal(merged.workingTreeTouched, false)
  assert.equal(gitOk(repo, 'show', 'release:a.mjs'), 'export const value = 8')

  // Il working tree principale (su main) non è stato toccato
  assert.equal(gitOk(repo, 'rev-parse', 'main'), mainBefore)
  assert.equal(readFileSync(join(repo, 'a.mjs'), 'utf8'), 'export const value = 1\n')
  assert.equal(readFileSync(join(repo, 'dirty.txt'), 'utf8'), dirtyContent)
  assert.equal(gitOk(repo, 'status', '--porcelain'), ' M dirty.txt')
  assert.equal(cleanupWorktree(repo, 'T-R').status, 'cleaned')
})

test('A15 — conflitto su a.mjs: stato merge_conflict senza forzature', (t) => {
  const { repo } = makeRepo(t)
  const baseCommit = gitOk(repo, 'rev-parse', 'main')
  commitFile(repo, 'a.mjs', 'export const value = 100\n', 'main cambia a.mjs')

  const worktree = createWorktree(repo, { ticketId: 'T-C', plan: 'run-15', base: baseCommit })
  commitFile(worktree.path, 'a.mjs', 'export const value = 200\n', 'T-C cambia a.mjs')

  const inspectC = inspectWorktree(repo, 'T-C')
  assert.equal(inspectC.clean, true)
  assert.equal(inspectC.ahead, 1)

  const check = mergeCheck(repo, 'T-C', { into: 'main' })
  assert.equal(check.clean, false)
  assert.deepEqual(check.conflicts, ['a.mjs'])

  const mainBefore = gitOk(repo, 'rev-parse', 'main')
  const contentBefore = readFileSync(join(worktree.path, 'a.mjs'), 'utf8')
  const merge = mergeWorktree(repo, 'T-C', { into: 'main', confirm: true })
  assert.equal(merge.ok, false)
  assert.equal(merge.status, 'merge_conflict')
  assert.deepEqual(merge.conflicts, ['a.mjs'])
  assert.deepEqual(merge.preserved, { worktree: true, branch: true })

  // Né il branch di destinazione né il worktree né il branch del ticket cambiano
  assert.equal(gitOk(repo, 'rev-parse', 'main'), mainBefore)
  assert.ok(existsSync(worktree.path), 'il worktree deve essere preservato')
  assert.equal(readFileSync(join(worktree.path, 'a.mjs'), 'utf8'), contentBefore)
  assert.ok(gitOk(repo, 'rev-parse', '--verify', 'refs/heads/cxo/run-15/T-C'))
  assert.equal(gitOk(repo, 'status', '--porcelain'), '')

  const row = listWorktrees(repo).worktrees.find(entry => entry.id === 'T-C')
  assert.equal(row.status, 'merge_conflict')
  assert.equal(row.storedStatus, 'merge_conflict')

  assert.throws(() => cleanupWorktree(repo, 'T-C'), (error) => {
    assert.equal(error.code, 'WORKTREE_NOT_MERGED')
    assert.match(error.message, /--force/)
    return true
  })
  assert.ok(existsSync(worktree.path), 'senza --force il worktree resta')

  const forced = cleanupWorktree(repo, 'T-C', { force: true })
  assert.equal(forced.status, 'cleaned')
  assert.equal(forced.branchPreserved, true)
  assert.ok(gitOk(repo, 'rev-parse', '--verify', 'refs/heads/cxo/run-15/T-C'),
    'il branch del ticket resta anche dopo un cleanup forzato')
  assert.equal(gitOk(repo, 'rev-parse', 'main'), mainBefore)
})

test('A16 — crash simulato, recover e cleanup protetto', (t) => {
  const { repo } = makeRepo(t)
  const paths = resolveWorktreePaths(repo)

  // Crash 1: la directory di T-D sparisce mentre lo stato la dà ancora attiva
  const worktreeD = createWorktree(repo, { ticketId: 'T-D', plan: 'run-16', base: 'main' })
  commitFile(worktreeD.path, 'a.mjs', 'export const value = 4\n', 'T-D')
  const dBranchSha = gitOk(repo, 'rev-parse', 'refs/heads/cxo/run-16/T-D')
  rmSync(worktreeD.path, { recursive: true, force: true })

  const preRecover = listWorktrees(repo).worktrees.find(entry => entry.id === 'T-D')
  assert.equal(preRecover.status, 'orphaned')
  assert.equal(preRecover.storedStatus, 'active')
  assert.throws(() => inspectWorktree(repo, 'T-D'), { code: 'WORKTREE_MISSING_DIRECTORY' })

  // Crash 2: i metadati di T-E sono persi ma directory e branch esistono
  const worktreeE = createWorktree(repo, { ticketId: 'T-E', plan: 'run-16', base: 'main' })
  commitFile(worktreeE.path, 'b.mjs', 'export const value = 4\n', 'T-E')
  const manualState = readStateFile(repo)
  manualState.worktrees = manualState.worktrees.filter(row => row.id !== 'T-E')
  writeFileSync(paths.stateFile, JSON.stringify(manualState, null, 2) + '\n')

  // Crash 3: lock di merge orfano di un processo non più attivo
  writeFileSync(paths.mergeLock, JSON.stringify({ pid: 2147483646, id: 'T-D', at: new Date().toISOString() }))
  assert.throws(() => mergeWorktree(repo, 'T-D', { into: 'main', confirm: true }), { code: 'WORKTREE_LOCKED' })
  assert.throws(() => cleanupWorktree(repo, 'T-D', { force: true }), { code: 'WORKTREE_LOCKED' })
  assert.ok(existsSync(paths.mergeLock), 'senza recover il lock resta')

  const recovered = recoverWorktrees(repo)
  assert.equal(recovered.ok, true)
  assert.ok(recovered.actions.some(entry => entry.action === 'clear_lock' && entry.lock === '.merge.lock'))
  assert.ok(recovered.actions.some(entry => entry.action === 'mark_orphaned' && entry.id === 'T-D'))
  assert.ok(recovered.actions.some(entry => entry.action === 'adopt_orphan' && entry.id === 'T-E'))
  assert.ok(!existsSync(paths.mergeLock))
  assert.ok(existsSync(worktreeE.path), 'recover non deve eliminare directory')
  assert.equal(gitOk(repo, 'rev-parse', 'refs/heads/cxo/run-16/T-D'), dBranchSha,
    'il branch orfano è preservato')

  const registered = gitOk(repo, 'worktree', 'list', '--porcelain')
    .split('\n').filter(line => line.startsWith('worktree '))
    .map(line => line.slice('worktree '.length).trim())
  assert.ok(!registered.some(path => path.replace(/\\/g, '/').toLowerCase().endsWith('/t-d')),
    'la registrazione stale di T-D deve essere rimossa')

  const stateAfterRecover = readStateFile(repo)
  assert.equal(stateAfterRecover.worktrees.find(row => row.id === 'T-D').status, 'orphaned')
  assert.equal(stateAfterRecover.worktrees.find(row => row.id === 'T-E').status, 'orphaned')

  // cleanup rifiuta le modifiche non integrate senza --force
  assert.throws(() => cleanupWorktree(repo, 'T-D'), { code: 'WORKTREE_NOT_MERGED' })
  assert.throws(() => cleanupWorktree(repo, 'T-E'), { code: 'WORKTREE_NOT_MERGED' })
  assert.equal(cleanupWorktree(repo, 'T-D', { force: true }).status, 'cleaned')
  assert.equal(cleanupWorktree(repo, 'T-E', { force: true }).status, 'cleaned')
  assert.ok(!existsSync(worktreeE.path))
  assert.ok(gitOk(repo, 'rev-parse', '--verify', 'refs/heads/cxo/run-16/T-E'))

  // Worktree attivo con modifiche non committate: lo stato "ready" è
  // osservabile e cleanup continua a rifiutare senza --force
  const worktreeF = createWorktree(repo, { ticketId: 'T-F', plan: 'run-16', base: 'main' })
  writeFileSync(join(worktreeF.path, 'a.mjs'), 'export const value = 5\n')
  const readyState = readStateFile(repo)
  readyState.worktrees.find(row => row.id === 'T-F').status = 'ready'
  writeFileSync(paths.stateFile, JSON.stringify(readyState, null, 2) + '\n')
  const readyRow = listWorktrees(repo).worktrees.find(row => row.id === 'T-F')
  assert.equal(readyRow.status, 'ready')
  assert.equal(readyRow.storedStatus, 'ready')
  assert.throws(() => cleanupWorktree(repo, 'T-F'), { code: 'WORKTREE_NOT_MERGED' })
  assert.ok(existsSync(worktreeF.path))
  assert.equal(cleanupWorktree(repo, 'T-F', { force: true }).status, 'cleaned')
  assert.ok(!existsSync(worktreeF.path))

  // Crash 4: la cartella amministrativa Git di T-G è persa ma directory e
  // branch restano: recover marca orphaned e non elimina nulla
  const worktreeG = createWorktree(repo, { ticketId: 'T-G', plan: 'run-16', base: 'main' })
  let adminPath = readFileSync(join(worktreeG.path, '.git'), 'utf8').trim().replace(/^gitdir:\s*/i, '')
  if (!isAbsolute(adminPath)) adminPath = resolve(worktreeG.path, adminPath)
  rmSync(adminPath, { recursive: true, force: true })
  const recoveredG = recoverWorktrees(repo)
  assert.ok(recoveredG.actions.some(entry => entry.action === 'mark_orphaned' && entry.id === 'T-G'))
  assert.ok(existsSync(worktreeG.path), 'la directory del worktree resta al suo posto')
  const cleanupG = cleanupWorktree(repo, 'T-G', { force: true })
  assert.equal(cleanupG.method, 'removed-directory')
  assert.ok(!existsSync(worktreeG.path))
  assert.ok(gitOk(repo, 'rev-parse', '--verify', 'refs/heads/cxo/run-16/T-G'))

  // Stato corrotto: la lettura rifiuta, recover archivia e ricostruisce
  writeFileSync(paths.stateFile, '{non un json')
  assert.throws(() => listWorktrees(repo), { code: 'WORKTREE_STATE_CORRUPT' })
  const recovered2 = recoverWorktrees(repo)
  assert.ok(recovered2.stateBackedUp, 'lo stato corrotto deve essere archiviato')
  const backups = readdirSync(dirname(paths.stateFile))
    .filter(name => name.startsWith('worktrees-state.json.corrupt-'))
  assert.equal(backups.length, 1)
  assert.deepEqual(listWorktrees(repo).worktrees, [])
})

test('A17 — fallback non Git, path traversal e percorsi collegati', (t) => {
  const plainBase = mkdtempSync(join(tmpdir(), 'cxo-v3-05-plain-'))
  t.after(() => rmSync(plainBase, { recursive: true, force: true }))
  const plain = join(plainBase, 'cartella')
  mkdirSync(plain)

  const pf = preflight(plain)
  assert.equal(pf.ok, true)
  assert.equal(pf.gitAvailable, false)
  assert.equal(pf.fallback, 'logical-file-locks')
  assert.equal(pf.mode, 'logical-file-locks')
  assert.equal(typeof pf.reason, 'string')
  assert.ok(pf.reason.length > 0)
  assert.ok(!existsSync(join(plain, '.orchestrator')), 'il fallback non deve creare artefatti')

  assert.throws(() => createWorktree(plain, { ticketId: 'T-A' }), (error) => {
    assert.equal(error.code, 'WORKTREE_UNAVAILABLE')
    assert.match(error.message, /logical-file-locks/)
    return true
  })
  assert.deepEqual(listWorktrees(plain).worktrees, [])
  assert.equal(listWorktrees(plain).fallback, 'logical-file-locks')
  assert.equal(recoverWorktrees(plain).actions.length, 0)

  const { repo } = makeRepo(t)
  const badIds = [
    '..', '../evil', '..\\evil', 'a/../b', '/etc/passwd', 'C:\\evil',
    'a\0b', '.nascosto', 'nul', 'con.txt', 'x.', 'a b', '',
  ]
  for (const bad of badIds) {
    assert.throws(() => createWorktree(repo, { ticketId: bad }),
      { code: 'WORKTREE_INVALID_NAME' }, `ticket non valido accettato: ${JSON.stringify(bad)}`)
    assert.throws(() => inspectWorktree(repo, bad),
      { code: 'WORKTREE_INVALID_NAME' }, `inspect non valido accettato: ${JSON.stringify(bad)}`)
    assert.throws(() => mergeCheck(repo, bad, { into: 'main' }),
      { code: 'WORKTREE_INVALID_NAME' }, `merge-check non valido accettato: ${JSON.stringify(bad)}`)
    assert.throws(() => cleanupWorktree(repo, bad),
      { code: 'WORKTREE_INVALID_NAME' }, `cleanup non valido accettato: ${JSON.stringify(bad)}`)
  }
  assert.throws(() => createWorktree(repo, { ticketId: 'T-OK', base: '../origin' }),
    { code: 'WORKTREE_INVALID_NAME' })
  assert.throws(() => createWorktree(repo, { ticketId: 'T-OK', plan: 'p/../x' }),
    { code: 'WORKTREE_INVALID_NAME' })
  assert.throws(() => mergeCheck(repo, 'T-X', { into: 'main/../evil' }),
    { code: 'WORKTREE_INVALID_NAME' })
  assert.throws(() => runWorktreeCli(['create', '../evil'], { cwd: repo }),
    { code: 'WORKTREE_INVALID_NAME' })

  // Symlink o junction al posto dei percorsi gestiti: rifiuto, mai scrittura
  const outside = join(plainBase, 'fuori')
  mkdirSync(outside)
  const linkType = process.platform === 'win32' ? 'junction' : 'dir'
  const worktreesRoot = join(repo, '.orchestrator', 'worktrees')
  mkdirSync(join(repo, '.orchestrator'))
  let linksSupported = true
  try {
    symlinkSync(outside, worktreesRoot, linkType)
  } catch (error) {
    linksSupported = false
    t.diagnostic(`collegamenti non disponibili su questa piattaforma: ${error.message}`)
  }
  if (linksSupported) {
    assert.equal(preflight(repo).ok, false)
    assert.throws(() => createWorktree(repo, { ticketId: 'T-LNK' }), { code: 'WORKTREE_LINKED_PATH' })
    removeLink(worktreesRoot)
    mkdirSync(worktreesRoot)
    symlinkSync(outside, join(worktreesRoot, 'T-LNK'), linkType)
    assert.throws(() => createWorktree(repo, { ticketId: 'T-LNK' }), { code: 'WORKTREE_LINKED_PATH' })
    removeLink(join(worktreesRoot, 'T-LNK'))
    assert.deepEqual(readdirSync(worktreesRoot), [], 'nessun artefatto deve essere creato fuori dal repository')
  }
})

test('A17 — zero operazioni remote: superficie, sorgenti e tracciato', (t) => {
  const { base, repo } = makeRepo(t)
  const forbidden = ['push', 'fetch', 'pull', 'clone', 'ls-remote', 'send-pack', 'request-pull']

  // 1. Superficie dichiarata: l'allowlist dei comandi Git non li contiene
  for (const command of forbidden) {
    assert.ok(!GIT_SUBCOMMANDS.includes(command), `comando vietato nella superficie: ${command}`)
  }
  assert.ok(Object.isFrozen(GIT_SUBCOMMANDS))

  // 2. Sorgenti: nessun comando vietato come token quotato, nessuna
  //    invocazione runGit fuori allowlist
  for (const file of [MODULE_PATH, CLI_PATH]) {
    const source = readFileSync(file, 'utf8')
    for (const command of forbidden) {
      const quoted = new RegExp("['\"`]" + command + "['\"`]")
      assert.ok(!quoted.test(source), `«${command}» deve restare fuori da ${file}`)
    }
  }
  const invoked = [...readFileSync(MODULE_PATH, 'utf8').matchAll(/runGit\('([^']+)'/g)]
    .map(match => match[1])
  assert.ok(invoked.length > 0)
  for (const command of invoked) assert.ok(GIT_SUBCOMMANDS.includes(command))

  // 3. Tracciato di esecuzione: nessun comando vietato viene davvero eseguito
  const traceFile = join(base, 'git-trace2.json')
  process.env.GIT_TRACE2_EVENT = traceFile
  try {
    const worktree = createWorktree(repo, { ticketId: 'T-TRACE', plan: 'trace', base: 'main' })
    commitFile(worktree.path, 'a.mjs', 'export const value = 6\n', 'T-TRACE')
    inspectWorktree(repo, 'T-TRACE')
    mergeCheck(repo, 'T-TRACE', { into: 'main' })
    mergeWorktree(repo, 'T-TRACE', { into: 'main', confirm: true })
    listWorktrees(repo)
    cleanupWorktree(repo, 'T-TRACE')
    recoverWorktrees(repo)
  } finally {
    delete process.env.GIT_TRACE2_EVENT
  }
  const events = readFileSync(traceFile, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line))
  assert.ok(events.length > 0, 'il tracciato Git deve contenere eventi')
  let sawWorktree = false
  for (const event of events) {
    const argv = Array.isArray(event.argv) ? event.argv : []
    for (const token of argv) {
      assert.ok(!forbidden.includes(token), `comando vietato nel tracciato: ${argv.join(' ')}`)
      if (token === 'worktree') sawWorktree = true
    }
  }
  assert.ok(sawWorktree, 'il tracciato deve mostrare i comandi worktree')
  assert.equal(gitOk(repo, 'remote'), '', 'nessun archivio remoto coinvolto')
})

test('CLI — comandi, --compact, CXO_COMPACT e rifiuti', (t) => {
  const { repo } = makeRepo(t)
  const created = runWorktreeCli(['create', 'T-CLI', '--base=main', '--plan=p1'], { cwd: repo })
  assert.equal(created.command, 'create')
  assert.equal(created.ok, true)
  assert.equal(created.id, 'T-CLI')
  assert.equal(created.branch, 'cxo/p1/T-CLI')

  const listed = runWorktreeCli(['list'], { cwd: repo })
  assert.equal(listed.command, 'list')
  assert.equal(listed.worktrees.length, 1)
  assert.equal(listed.worktrees[0].status, 'active')
  assert.ok('branch' in listed.worktrees[0])

  const compactList = runWorktreeCli(['list', '--compact'], { cwd: repo })
  assert.equal(compactList.compact, true)
  assert.equal(typeof compactList.summary, 'string')
  assert.deepEqual(Object.keys(compactList.worktrees[0]).sort(), ['id', 'present', 'status'])

  const compactEnv = runWorktreeCli(['preflight'], { cwd: repo, env: { ...process.env, CXO_COMPACT: '1' } })
  assert.equal(compactEnv.compact, true)
  assert.equal(compactEnv.ok, true)
  assert.equal(compactEnv.gitAvailable, true)

  assert.throws(() => runWorktreeCli(['list', '--sconosciuta'], { cwd: repo }), { code: 'INVALID_OPTION' })
  assert.throws(() => runWorktreeCli(['inspect'], { cwd: repo }), { code: 'INVALID_ARGUMENTS' })
  assert.throws(() => runWorktreeCli(['merge-check', 'T-CLI'], { cwd: repo }), { code: 'INVALID_ARGUMENTS' })
  assert.throws(() => runWorktreeCli(['preflight', 'extra'], { cwd: repo }), { code: 'INVALID_ARGUMENTS' })
  assert.throws(() => runWorktreeCli(['cleanup', 'T-CLI', '--into=main'], { cwd: repo }), { code: 'INVALID_OPTION' })
  assert.throws(() => runWorktreeCli(['comando-ignoto'], { cwd: repo }), { code: 'INVALID_COMMAND' })
  assert.ok(Array.isArray(runWorktreeCli(['--help'], { cwd: repo })))

  commitFile(created.path, 'a.mjs', 'export const value = 7\n', 'T-CLI')
  const check = runWorktreeCli(['merge-check', 'T-CLI', '--into=main'], { cwd: repo })
  assert.equal(check.clean, true)
  assert.throws(() => runWorktreeCli(['merge', 'T-CLI', '--into=main'], { cwd: repo }), { code: 'CONFIRM_REQUIRED' })
  const merged = runWorktreeCli(['merge', 'T-CLI', '--into=main', '--confirm'], { cwd: repo })
  assert.equal(merged.status, 'merged')
  const cleaned = runWorktreeCli(['cleanup', 'T-CLI'], { cwd: repo })
  assert.equal(cleaned.status, 'cleaned')

  // Entrypoint autonomo: JSON su stdout, errori su stderr con codice 1
  const ok = spawnSync(process.execPath, [CLI_PATH, 'preflight', '--compact'],
    { cwd: repo, encoding: 'utf8', env: { ...process.env }, maxBuffer: 8 * 1024 * 1024 })
  assert.equal(ok.status, 0, ok.stderr)
  const payload = JSON.parse(ok.stdout)
  assert.equal(payload.command, 'preflight')
  assert.equal(payload.compact, true)
  assert.equal(payload.ok, true)

  const bad = spawnSync(process.execPath, [CLI_PATH, 'create', '../evil'],
    { cwd: repo, encoding: 'utf8', env: { ...process.env } })
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /non valido/)
  assert.equal(bad.stdout, '')
})
