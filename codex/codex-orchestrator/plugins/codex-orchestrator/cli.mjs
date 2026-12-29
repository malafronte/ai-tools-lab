#!/usr/bin/env node
// CLI v4 di Codex Orchestrator (cxo).
// Hook `UserPromptSubmit` e `cxo route` operano rigorosamente in sola lettura:
// zero scritture su disco, zero SQLite, zero chiamate a `codex app-server`.

import fs from 'node:fs'
import { join } from 'node:path'
import {
  PRESET_NAMES,
  PRESETS,
  TIERS,
  applyPreset,
  configPaths,
  defaultConfig,
  findProjectRoot,
  loadConfig,
  loadConfigWithMeta,
  resolveCodexHome,
  resolvePresetName,
  setEnabled,
  setTier,
} from './config.mjs'
import { decideRoute } from './routing.mjs'
import { isCompactRequested, stripCompactFlag, formatOutput } from './compact.mjs'

const HELP = Object.freeze([
  'cxo status [--compact]',
  'cxo on [--project] | cxo off [--project]',
  'cxo preset list',
  'cxo preset use <openai|hybrid|external> [--project]',
  'cxo preset set <fast|standard|strong|escalation> <modello> <effort> [--project]',
  'cxo route <ruolo> [low|medium|high] [--chat-model=...] [--chat-effort=...] [--available=...] [--fresh] [--parallel] [--escalate] [--compact]',
  'cxo plan-run validate|import|next|advance ... [--compact]',
  'cxo worktree preflight|create|list|inspect|merge-check|merge|cleanup|recover ... [--compact]',
  'cxo dashboard [--no-open] [--port N] | cxo dashboard stop',
  'cxo analytics <sottocomando> | cxo live [--compact]',
  'cxo hook  (UserPromptSubmit read-only)',
  'Alias compatibilità: cxo setup verify|current|list|apply [global|project] <nome> [--dry-run]',
])

function fail(message, code = 'CLI_ERROR') {
  const err = new Error(message)
  err.code = code
  throw err
}

function parseFlagValue(args, name) {
  const prefix = `--${name}=`
  const eq = args.find(arg => arg.startsWith(prefix))
  if (eq !== undefined) return eq.slice(prefix.length)
  const idx = args.indexOf(`--${name}`)
  if (idx >= 0 && idx + 1 < args.length && !args[idx + 1].startsWith('--')) {
    return args[idx + 1]
  }
  return null
}

function parseAvailable(raw) {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      return JSON.parse(trimmed)
    } catch {
      fail('Valore --available JSON non valido', 'INVALID_AVAILABLE')
    }
  }
  return trimmed.split(',').map(item => item.trim()).filter(Boolean)
}

function buildStatus(codexHome, projectRoot) {
  const meta = loadConfigWithMeta(codexHome, projectRoot)
  const { config, paths, sources, migrated, warnings } = meta
  return {
    schemaVersion: config.schemaVersion,
    enabled: config.enabled,
    preset: config.preset,
    maxDepth: config.maxDepth,
    parallel: config.parallel,
    tiers: config.tiers,
    roleDefaults: config.roleDefaults,
    analytics: config.analytics,
    paths,
    sources,
    ...(migrated.global || migrated.project ? { migrated } : {}),
    ...(warnings.length ? { warnings } : {}),
  }
}

function runHook(codexHome, projectRoot) {
  let input
  try {
    const raw = fs.readFileSync(0, 'utf8')
    if (!raw || !raw.trim()) return {}
    input = JSON.parse(raw)
  } catch {
    return {}
  }
  if (!input || input.hook_event_name !== 'UserPromptSubmit' || !input.session_id || input.agent_id) {
    return {}
  }
  let config
  try {
    config = loadConfig(codexHome, projectRoot)
  } catch {
    return {}
  }
  if (config.enabled !== true) return {}
  return {
    hookSpecificOutput: {
      hookEventName: 'UserPromptSubmit',
      additionalContext: [
        `Codex Orchestrator attivo (preset: ${config.preset}, maxDepth: ${config.maxDepth}).`,
        'Per task isolabili, esplorazioni, review indipendenti o compiti più complessi applica la skill orchestrate usando `cxo route` prima di `spawn_agent`; rispetta anti-polling e profondità massima 2.',
        'Output in chat sobrio: niente stime token né banner di valutazione; indica solo eventuali task delegati, modello/effort e gerarchia.',
      ].join('\n'),
    },
  }
}

function runPreset(args, codexHome, projectRoot) {
  const paths = configPaths(codexHome, projectRoot)
  const projectScope = args.includes('--project')
  const cleanArgs = args.filter(arg => arg !== '--project')
  const [sub = 'list', ...rest] = cleanArgs

  if (sub === 'list') {
    const current = loadConfig(codexHome, projectRoot).preset
    return {
      current,
      presets: PRESET_NAMES.map(name => ({
        name,
        tiers: Object.fromEntries(
          TIERS.map(tier => [tier, { model: PRESETS[name][tier].model, effort: PRESETS[name][tier].effort }]),
        ),
      })),
    }
  }
  if (sub === 'use') {
    const name = rest[0]
    if (!name) fail('Uso: cxo preset use <openai|hybrid|external> [--project]')
    const scope = projectScope ? 'project' : 'global'
    const file = scope === 'project' ? paths.project : paths.global
    return applyPreset(file, name, { scope })
  }
  if (sub === 'set') {
    const [tier, model, effort] = rest
    if (!tier || !model || !effort) {
      fail('Uso: cxo preset set <fast|standard|strong|escalation> <modello> <effort> [--project]')
    }
    const scope = projectScope ? 'project' : 'global'
    const file = scope === 'project' ? paths.project : paths.global
    const baseConfig = loadConfig(codexHome, projectRoot)
    return setTier(file, tier, model, effort, { scope, baseConfig })
  }
  fail(`Sottocomando preset sconosciuto: «${sub}». Usare list, use o set.`)
}

function runSetupAlias(args, codexHome, projectRoot) {
  const dryRun = args.includes('--dry-run')
  const cleanArgs = args.filter(arg => arg !== '--dry-run')
  const [sub = 'verify', ...rest] = cleanArgs

  if (sub === 'verify') {
    return { ok: true, ...buildStatus(codexHome, projectRoot) }
  }
  if (sub === 'current') {
    return buildStatus(codexHome, projectRoot)
  }
  if (sub === 'list') {
    return runPreset(['list'], codexHome, projectRoot)
  }
  if (sub === 'apply') {
    let scope = 'global'
    let name = rest[0]
    if (rest[0] === 'global' || rest[0] === 'project') {
      scope = rest[0]
      name = rest[1]
    }
    if (!name) fail('Uso: cxo setup apply [global|project] <nome> [--dry-run]')
    const resolved = resolvePresetName(name)
    if (dryRun) {
      const paths = configPaths(codexHome, projectRoot)
      return {
        dryRun: true,
        scope,
        preset: resolved,
        file: scope === 'project' ? paths.project : paths.global,
        config: defaultConfig(resolved),
      }
    }
    const useArgs = scope === 'project' ? ['use', resolved, '--project'] : ['use', resolved]
    return runPreset(useArgs, codexHome, projectRoot)
  }
  fail(`Comando setup non supportato in v4: «${sub}». Usare verify, current, list o apply.`)
}

function runRoute(args, codexHome, projectRoot) {
  const positionals = []
  let i = 0
  while (i < args.length) {
    const token = args[i]
    if (['--chat-model', '--chat-effort', '--available'].includes(token)) {
      i += 2
      continue
    }
    if (!token.startsWith('--')) positionals.push(token)
    i += 1
  }
  const role = positionals[0]
  if (!role) {
    fail('Uso: cxo route <ruolo> [low|medium|high] [--chat-model=...] [--chat-effort=...] [--available=...] [--fresh] [--parallel] [--escalate]')
  }
  const complexity = positionals[1] ?? 'medium'
  const config = loadConfig(codexHome, projectRoot)
  return decideRoute({
    config,
    role,
    complexity,
    chatModel: parseFlagValue(args, 'chat-model'),
    chatEffort: parseFlagValue(args, 'chat-effort'),
    available: parseAvailable(parseFlagValue(args, 'available')),
    fresh: args.includes('--fresh'),
    parallel: args.includes('--parallel'),
    escalate: args.includes('--escalate'),
  })
}

async function runAnalytics(cmd, args, { codexHome, projectRoot, compact }) {
  const mod = await import('./analytics/index.mjs')
  const { catalog, categories } = await import('./analytics/catalog.mjs')
  const paths = configPaths(codexHome, projectRoot)
  const dir = join(projectRoot, '.orchestrator', 'runs')
  const shared = join(codexHome, 'orchestrator', 'history')
  const resolveConfig = () => loadConfig(codexHome, projectRoot)
  const optional = file => {
    try {
      return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) : {}
    } catch {
      return {}
    }
  }
  return mod.runAnalyticsCli(cmd, args, {
    root: projectRoot,
    paths,
    dir,
    shared,
    resolveConfig,
    optional,
    models: () => catalog,
    categories,
    compact,
  })
}

async function main(rawArgs) {
  const compact = isCompactRequested(rawArgs)
  const stripped = stripCompactFlag(rawArgs)
  const [cmd = 'status', ...args] = stripped
  const codexHome = resolveCodexHome(process.env)
  const projectRoot = findProjectRoot(process.cwd())

  if (cmd === 'hook') return runHook(codexHome, projectRoot)
  if (['help', '--help', '-h'].includes(cmd)) return { help: HELP }
  if (cmd === 'status') return buildStatus(codexHome, projectRoot)
  if (cmd === 'on' || cmd === 'off') {
    const scope = args.includes('--project') ? 'project' : 'global'
    const paths = configPaths(codexHome, projectRoot)
    return setEnabled(scope === 'project' ? paths.project : paths.global, cmd === 'on', { scope })
  }
  if (cmd === 'preset') return runPreset(args, codexHome, projectRoot)
  if (cmd === 'setup') return runSetupAlias(args, codexHome, projectRoot)
  if (cmd === 'route') return runRoute(args, codexHome, projectRoot)
  if (cmd === 'plan-run') {
    const { runPlanRunCli } = await import('./plan-run.mjs')
    const config = loadConfig(codexHome, projectRoot)
    return runPlanRunCli(compact ? [...args, '--compact'] : args, {
      cwd: process.cwd(),
      env: process.env,
      config,
    })
  }
  if (cmd === 'worktree') {
    const { runWorktreeCli } = await import('./worktree-cli.mjs')
    return runWorktreeCli(compact ? [...args, '--compact'] : args, {
      cwd: process.cwd(),
      env: process.env,
    })
  }
  if (cmd === 'live') {
    return runAnalytics('analytics', ['live', ...(compact ? ['--compact'] : []), ...args], {
      codexHome, projectRoot, compact,
    })
  }
  if (cmd === 'dashboard' || cmd === 'analytics') {
    return runAnalytics(cmd, args, { codexHome, projectRoot, compact })
  }
  fail(`Comando sconosciuto: «${cmd}». Usare «cxo help» per l'elenco dei comandi.`, 'UNKNOWN_COMMAND')
}

const rawArgs = process.argv.slice(2)
const compact = isCompactRequested(rawArgs)
const cmd = stripCompactFlag(rawArgs)[0] ?? 'status'

Promise.resolve(main(rawArgs))
  .then(result => {
    const kind = ['status', 'route', 'plan-run', 'worktree', 'analytics', 'live'].includes(cmd)
      ? cmd
      : 'generic'
    const out = formatOutput(result, { compact: cmd === 'hook' ? false : compact, kind })
    process.stdout.write(out)
  })
  .catch(error => {
    if (cmd === 'hook') {
      process.stdout.write('{}\n')
      return
    }
    process.stderr.write((process.env.CXO_DEBUG === '1' ? error.stack : error.message) + '\n')
    process.exitCode = 1
  })
