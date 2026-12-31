#!/usr/bin/env node
// Launcher CLI v4 di codex-orchestrator: apre `codex` con il modello e l'effort
// del preset attivo (o indicati via flag), il limite di parallelismo in
// `$CODEX_HOME/codex-orchestrator.config.toml` e la skill `$orchestrate`.
import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { runCodex } from './plugins/codex-orchestrator/codex-process.mjs'
import { findProjectRoot, loadConfig, resolveCodexHome } from './plugins/codex-orchestrator/config.mjs'

const PROFILE = 'codex-orchestrator'

function usage(exitCode = 2) {
  console.error('Uso: node start.mjs "Testo del task" [--preview] [--model <modello>] [--effort <effort>] [--task-base64 <b64>]')
  process.exit(exitCode)
}

function parseArguments(argv) {
  const options = {
    preview: false,
    model: null,
    effort: null,
    taskBase64: null,
    positionals: [],
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--help' || arg === '-h') usage(0)
    else if (arg === '--preview') options.preview = true
    else if (arg === '--model' || arg === '--effort' || arg === '--task-base64') {
      if (i + 1 >= argv.length) usage(2)
      const key = arg === '--task-base64' ? 'taskBase64' : arg.slice(2)
      options[key] = argv[i + 1]
      i += 1
    } else if (arg.startsWith('--model=')) options.model = arg.slice('--model='.length)
    else if (arg.startsWith('--effort=')) options.effort = arg.slice('--effort='.length)
    else if (arg.startsWith('--task-base64=')) options.taskBase64 = arg.slice('--task-base64='.length)
    else options.positionals.push(arg)
  }
  const decoded = options.taskBase64 === null
    ? ''
    : Buffer.from(options.taskBase64, 'base64').toString('utf8').trim()
  options.task = decoded || options.positionals.join(' ').trim()
  if (!options.task) usage(2)
  return options
}

function hasExternalTierModel(config) {
  return Object.values(config.tiers || {}).some(tier => typeof tier?.model === 'string' && tier.model.includes('/'))
}

function buildProfileToml(config, model, effort) {
  const lines = []
  if (config.preset === 'openai' && !model.includes('/') && !hasExternalTierModel(config)) {
    lines.push('model_provider = "openai"', '')
  }
  lines.push(
    `model_reasoning_effort = "${effort}"`,
    '',
    '[agents]',
    'enabled = true',
    `max_concurrent_threads_per_session = ${config.parallel}`,
  )
  return lines.join('\n') + '\n'
}

const options = parseArguments(process.argv.slice(2))
const codexHome = resolveCodexHome(process.env)
const projectRoot = findProjectRoot(process.cwd())
const config = loadConfig(codexHome, projectRoot)

if (config.enabled !== true) {
  console.error('Orchestrazione disattivata (enabled=false). Esegui "cxo on" per riattivarla.')
  process.exit(1)
}

const defaultTier = config.tiers?.escalation ?? config.tiers?.standard ?? { model: 'gpt-6.3-astra', effort: 'high' }
const model = options.model || defaultTier.model
const effort = options.effort || defaultTier.effort
const profilePath = join(codexHome, `${PROFILE}.config.toml`)
const toml = buildProfileToml(config, model, effort)
const launchOptions = [
  '-m',
  model,
  '-p',
  PROFILE,
  `$orchestrate ${options.task}`,
]

if (options.preview) {
  console.log(JSON.stringify({
    preset: config.preset,
    enabled: config.enabled,
    maxDepth: config.maxDepth,
    parallel: config.parallel,
    model,
    effort,
    profilePath,
    toml,
    options: launchOptions,
  }, null, 2))
  process.exit(0)
}

const { inspectHook } = await import('./plugins/codex-orchestrator/hook-status.mjs')
const { warning } = await inspectHook(codexHome)
if (warning) console.error(warning)

mkdirSync(codexHome, { recursive: true })
const temporary = `${profilePath}.${randomUUID()}.tmp`
writeFileSync(temporary, toml, { flag: 'wx' })
renameSync(temporary, profilePath)
process.exit(runCodex(launchOptions, { stdio: 'inherit' }).status ?? 1)
