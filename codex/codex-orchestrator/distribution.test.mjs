import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { install, completionMessage } from './install.mjs'

const ROOT = fileURLToPath(new URL('.', import.meta.url))
const PLUGIN_DIR = join(ROOT, 'plugins', 'codex-orchestrator')
const SKILLS_DIR = join(PLUGIN_DIR, 'skills')
const START_MJS = join(ROOT, 'start.mjs')

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
}

function listJsFiles(dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'vendor') continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...listJsFiles(full))
    else if (entry.name.endsWith('.mjs')) out.push(full)
  }
  return out
}

test('distribution: manifest coerenti alla versione 4.0.7', () => {
  const market = readJson(join(ROOT, '.agents', 'plugins', 'marketplace.json'))
  const manifest = readJson(join(PLUGIN_DIR, 'plugin.json'))
  const codexManifest = readJson(join(PLUGIN_DIR, '.codex-plugin', 'plugin.json'))

  assert.equal(market.name, 'orchestrator-local')
  assert.equal(market.plugins.length, 1)
  assert.equal(market.plugins[0].name, 'codex-orchestrator')
  assert.equal(manifest.name, 'codex-orchestrator')
  assert.equal(manifest.version, '4.0.7')
  assert.equal(codexManifest.name, 'codex-orchestrator')
  assert.equal(codexManifest.version, '4.0.7')
  assert.equal(codexManifest.hooks, './hooks/hooks.json')
  assert.equal(manifest.extensions['com.openai'].hooks, './hooks/hooks.json')
})

test('distribution: esattamente 3 skill v4 snelle e senza riferimenti obsoleti', () => {
  const dirs = fs.readdirSync(SKILLS_DIR, { withFileTypes: true })
    .filter(e => e.isDirectory())
    .map(e => e.name)
    .sort()
  assert.deepEqual(dirs, ['analytics', 'orchestrate', 'setup'])

  const forbidden = [
    'smart doctor',
    'policy_denied',
    'review-loop',
    'hookTrust',
    'orchestrator-setup',
    'orchestrator-config',
    'orchestrator-feedback',
    'orchestrator-preferences',
    'orchestrator-analytics',
  ]
  for (const name of dirs) {
    const file = join(SKILLS_DIR, name, 'SKILL.md')
    assert.ok(fs.existsSync(file), `Manca ${file}`)
    const text = fs.readFileSync(file, 'utf8')
    const lineCount = text.split(/\r?\n/).length
    assert.ok(lineCount < 110, `SKILL.md troppo lunga per ${name}: ${lineCount} righe`)
    assert.match(text, new RegExp(`^---\\r?\\nname: ${name}\\r?\\ndescription: "`, 'm'))
    for (const term of forbidden) {
      assert.equal(text.includes(term), false, `Termine obsoleto «${term}» trovato in ${name}/SKILL.md`)
    }
  }
})

test('distribution: sintassi valida su tutti i file .mjs e su analytics/web/app.js', () => {
  const files = [...listJsFiles(ROOT), join(PLUGIN_DIR, 'analytics', 'web', 'app.js')]
  for (const file of files) {
    const res = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' })
    assert.equal(res.status, 0, `node --check fallito per ${file}:\n${res.stderr}`)
  }
})

test('distribution: zero link Markdown locali rotti nella documentazione v4', () => {
  const docFiles = [
    join(ROOT, 'README.md'),
    join(ROOT, 'QUICKSTART.md'),
    join(ROOT, 'INSTALL.md'),
    join(ROOT, 'CHANGELOG.md'),
    ...fs.readdirSync(join(ROOT, 'docs'))
      .filter(name => name.endsWith('.md'))
      .map(name => join(ROOT, 'docs', name)),
  ]
  const linkRe = /\[[^\]]+\]\(([^)#]+)(?:#[^)]*)?\)/g
  for (const file of docFiles) {
    assert.ok(fs.existsSync(file), `Doc mancante: ${file}`)
    const text = fs.readFileSync(file, 'utf8')
    for (const match of text.matchAll(linkRe)) {
      const target = match[1].trim()
      if (/^(?:https?:|mailto:|file:)/i.test(target)) continue
      const resolved = resolve(dirname(file), target)
      assert.ok(fs.existsSync(resolved), `Link rotto in ${file}: ${target}`)
    }
  }
})

test('distribution: install.mjs --dry-run e completionMessage v4', () => {
  const home = fs.mkdtempSync(join(os.tmpdir(), 'cxo-v4-install-'))
  try {
    const calls = []
    const stubRun = (cmd, args) => {
      calls.push([cmd, ...args])
      if (args[0] === '--version') return 'codex-cli 0.50.0\n'
      if (args.includes('marketplace') && args.includes('list')) return JSON.stringify({ marketplaces: [] })
      if (args.includes('plugin') && args.includes('list')) return JSON.stringify({ installed: [] })
      return ''
    }
    const logs = []
    const origLog = console.log
    console.log = (...items) => logs.push(items.join(' '))
    try {
      install(['--dry-run', '--skip-shell'], stubRun, home)
    } finally {
      console.log = origLog
    }
    const joined = logs.join('\n')
    assert.match(joined, /\[ANTEPRIMA\]/)
    assert.match(joined, /preset.*use.*openai/)
    assert.equal(calls.some(c => c.includes('init')), false)

    const msg = completionMessage({ version: '4.0.7', updated: false })
    assert.match(msg, /4\.0\.7/)
    assert.match(msg, /\$orchestrate/)
    assert.match(msg, /\$setup/)
    assert.match(msg, /\$analytics/)
    assert.equal(msg.includes('$orchestrator-setup'), false)
    assert.equal(msg.includes('Smart Delegation'), false)
  } finally {
    fs.rmSync(home, { recursive: true, force: true })
  }
})

test('distribution: start.mjs --preview per preset openai, hybrid ed external', () => {
  const base = fs.mkdtempSync(join(os.tmpdir(), 'cxo-v4-start-'))
  try {
    for (const [preset, expectProvider, expectModel] of [
      ['openai', true, 'gpt-6.3-astra'],
      ['hybrid', false, 'gpt-6.3-astra'],
      ['external', false, 'deepseek/deepseek-v4-pro'],
    ]) {
      const codexHome = join(base, preset)
      const cfgDir = join(codexHome, 'orchestrator')
      fs.mkdirSync(cfgDir, { recursive: true })
      fs.writeFileSync(join(cfgDir, 'config.json'), JSON.stringify({ schemaVersion: 4, enabled: true, preset }), 'utf8')
      const res = spawnSync(process.execPath, [START_MJS, 'Esegui test', '--preview'], {
        cwd: base,
        env: { ...process.env, CODEX_HOME: codexHome },
        encoding: 'utf8',
      })
      assert.equal(res.status, 0, `start.mjs fallito per ${preset}: ${res.stderr}`)
      const out = JSON.parse(res.stdout)
      assert.equal(out.preset, preset)
      assert.equal(out.model, expectModel)
      assert.equal(out.toml.includes('model_provider = "openai"'), expectProvider)
      assert.match(out.options.at(-1), /^\$orchestrate Esegui test$/)
    }
  } finally {
    fs.rmSync(base, { recursive: true, force: true })
  }
})
