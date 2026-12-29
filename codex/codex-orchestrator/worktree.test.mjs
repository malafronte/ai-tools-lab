import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { GIT_SUBCOMMANDS } from './plugins/codex-orchestrator/worktree.mjs'

const CLI_PATH = fileURLToPath(new URL('./plugins/codex-orchestrator/cli.mjs', import.meta.url))

const envDir = fs.mkdtempSync(join(os.tmpdir(), 'cxo-v4-wt-env-'))
const emptyGitConfig = join(envDir, 'gitconfig')
fs.writeFileSync(emptyGitConfig, '')
process.env.GIT_CONFIG_GLOBAL = emptyGitConfig
process.env.GIT_CONFIG_NOSYSTEM = '1'
after(() => fs.rmSync(envDir, { recursive: true, force: true }))

function gitOk(cwd, ...args) {
  const res = spawnSync(
    'git',
    ['-c', 'user.name=Prova V4', '-c', 'user.email=v4@example.test', '-c', 'commit.gpgsign=false', ...args],
    { cwd, encoding: 'utf8', env: { ...process.env } },
  )
  assert.equal(res.status, 0, res.stderr || res.stdout)
  return res.stdout.trimEnd()
}

function makeRepo(t) {
  const base = fs.mkdtempSync(join(os.tmpdir(), 'cxo-v4-wt-'))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const repo = join(base, 'repo')
  const codexHome = join(base, 'codex-home')
  fs.mkdirSync(repo, { recursive: true })
  fs.mkdirSync(codexHome, { recursive: true })
  gitOk(repo, 'init', '-q', '-b', 'main')
  gitOk(repo, 'config', 'core.autocrlf', 'false')
  fs.writeFileSync(join(repo, 'api.mjs'), 'export const api = 1\n')
  fs.writeFileSync(join(repo, 'ui.mjs'), 'export const ui = 1\n')
  gitOk(repo, 'add', '-A')
  gitOk(repo, 'commit', '-q', '-m', 'base')
  return { repo, codexHome }
}

function cxo(args, { cwd, codexHome, env = {} }) {
  const res = spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, CODEX_HOME: codexHome, ...env },
  })
  return { ...res, json: res.stdout ? JSON.parse(res.stdout) : null }
}

test('zero git push nella superficie consentita di worktree.mjs', () => {
  assert.equal(GIT_SUBCOMMANDS.includes('push'), false)
  assert.equal(GIT_SUBCOMMANDS.includes('fetch'), false)
  assert.equal(GIT_SUBCOMMANDS.includes('pull'), false)
})

test('flusso E2E cxo worktree parallelo con --compact e cleanup', (t) => {
  const { repo, codexHome } = makeRepo(t)

  const pf = cxo(['worktree', 'preflight', '--compact'], { cwd: repo, codexHome })
  assert.equal(pf.status, 0, pf.stderr)
  assert.equal(pf.json.ok, true)
  assert.equal(pf.json.mode, 'git-worktrees')

  const wt2 = cxo(['worktree', 'create', 'T-02', '--base=main', '--plan=taskboard-v1', '--compact'], { cwd: repo, codexHome })
  const wt3 = cxo(['worktree', 'create', 'T-03', '--base=main', '--plan=taskboard-v1', '--compact'], { cwd: repo, codexHome })
  assert.equal(wt2.status, 0, wt2.stderr)
  assert.equal(wt3.status, 0, wt3.stderr)

  const list = cxo(['worktree', 'list'], { cwd: repo, codexHome, env: { CXO_COMPACT: '1' } })
  assert.equal(list.json.worktrees.length, 2)

  fs.writeFileSync(join(wt2.json.path, 'api.mjs'), 'export const api = 2\n')
  gitOk(wt2.json.path, 'add', '-A')
  gitOk(wt2.json.path, 'commit', '-q', '-m', 'feat: api')

  fs.writeFileSync(join(wt3.json.path, 'ui.mjs'), 'export const ui = 2\n')
  gitOk(wt3.json.path, 'add', '-A')
  gitOk(wt3.json.path, 'commit', '-q', '-m', 'feat: ui')

  for (const id of ['T-02', 'T-03']) {
    const ins = cxo(['worktree', 'inspect', id, '--compact'], { cwd: repo, codexHome })
    assert.equal(ins.status, 0, ins.stderr)
    const chk = cxo(['worktree', 'merge-check', id, '--into=main', '--compact'], { cwd: repo, codexHome })
    assert.equal(chk.json.clean, true)
    const mrg = cxo(['worktree', 'merge', id, '--into=main', '--confirm', '--compact'], { cwd: repo, codexHome })
    assert.equal(mrg.json.ok, true)
    const cln = cxo(['worktree', 'cleanup', id, '--compact'], { cwd: repo, codexHome })
    assert.equal(cln.json.ok, true)
  }

  assert.equal(fs.readFileSync(join(repo, 'api.mjs'), 'utf8'), 'export const api = 2\n')
  assert.equal(fs.readFileSync(join(repo, 'ui.mjs'), 'utf8'), 'export const ui = 2\n')
  assert.equal(cxo(['worktree', 'recover', '--compact'], { cwd: repo, codexHome }).status, 0)
})

test('merge_conflict non distruttivo su modifica concorrente dello stesso file', (t) => {
  const { repo, codexHome } = makeRepo(t)
  const wt = cxo(['worktree', 'create', 'T-C', '--base=main', '--plan=conflict'], { cwd: repo, codexHome })
  assert.equal(wt.status, 0, wt.stderr)

  fs.writeFileSync(join(wt.json.path, 'api.mjs'), 'export const api = "branch"\n')
  gitOk(wt.json.path, 'add', '-A')
  gitOk(wt.json.path, 'commit', '-q', '-m', 'branch change')

  fs.writeFileSync(join(repo, 'api.mjs'), 'export const api = "main"\n')
  gitOk(repo, 'add', '-A')
  gitOk(repo, 'commit', '-q', '-m', 'main change')

  const mrg = cxo(['worktree', 'merge', 'T-C', '--into=main', '--confirm'], { cwd: repo, codexHome })
  assert.equal(mrg.json.ok, false)
  assert.equal(mrg.json.status, 'merge_conflict')
  assert.equal(fs.readFileSync(join(repo, 'api.mjs'), 'utf8'), 'export const api = "main"\n')
})
