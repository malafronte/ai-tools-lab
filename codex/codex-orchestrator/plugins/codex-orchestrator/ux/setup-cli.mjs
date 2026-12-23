// Adapter for the central CLI owned by UX-12. It does not parse process.argv,
// print or exit: it accepts explicit context and structured argv tokens and
// returns the result of the UX-04 service.

import fs from 'node:fs'
import { resolve } from 'node:path'

import { compactOutput, isCompactRequested, stripCompactFlag } from '../compact.mjs'
import {
  applySetup,
  detectSetup,
  exportPreset,
  listBackups,
  prepareSetup,
  readPortablePresetFile,
  recoverSetup,
  restoreSetup,
  setupPaths,
} from './setup.mjs'

const COMMANDS = new Set([
  'help', 'detect', 'verify', 'status', 'presets', 'list', 'prepare', 'apply',
  'restore', 'reset', 'export', 'import', 'backups', 'recover', 'paths',
])
const VALUE_OPTIONS = new Set([
  'scope', 'preset', 'patch', 'file', 'available', 'fingerprint', 'backup', 'target',
])
const BOOLEAN_OPTIONS = new Set(['confirm', 'json', 'dry-run', 'help'])

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  throw error
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function contextOf(ctx = {}, extra = {}) {
  if (!isPlainObject(ctx)) fail('SETUP_INVALID_FIELD', 'Contesto CLI setup non valido')
  for (const key of Object.keys(ctx)) {
    if (key === 'schemaVersion') {
      if (ctx.schemaVersion !== 1) fail('SETUP_UNSUPPORTED_SCHEMA', 'Versione del contesto CLI setup non supportata')
      continue
    }
    if (!['codexHome', 'projectRoot', 'projectKey', 'now', 'sensitive', 'env'].includes(key)) {
      fail('SETUP_UNKNOWN_FIELD', `Campo contesto CLI setup sconosciuto: ${key}`)
    }
  }
  const env = ctx.env !== undefined
    ? ctx.env
    : (process.env.CODEX_ORCHESTRATOR_SENSITIVE === '1'
      ? { CODEX_ORCHESTRATOR_SENSITIVE: '1' } : {})
  return {
    schemaVersion: 1,
    codexHome: ctx.codexHome,
    ...(ctx.projectRoot !== undefined ? { projectRoot: ctx.projectRoot } : {}),
    ...(ctx.projectKey !== undefined ? { projectKey: ctx.projectKey } : {}),
    ...(ctx.now !== undefined ? { now: ctx.now } : {}),
    ...(ctx.sensitive !== undefined ? { sensitive: ctx.sensitive } : {}),
    env,
    ...extra,
  }
}

function safeJsonFile(file, label) {
  if (typeof file !== 'string' || !file.trim()) fail('SETUP_INVALID_FIELD', `${label}: percorso obbligatorio`)
  const target = resolve(file)
  const stat = fs.lstatSync(target, { throwIfNoEntry: false })
  if (!stat || stat.isSymbolicLink() || !stat.isFile() || stat.nlink > 1) {
    fail('SETUP_UNSAFE_PATH', `${label}: file non regolare o collegato`)
  }
  if (stat.size > 512 * 1024) fail('SETUP_INVALID_FIELD', `${label}: file troppo grande`)
  try {
    return JSON.parse(fs.readFileSync(target, 'utf8').replace(/^\uFEFF/, ''))
  } catch {
    fail('SETUP_INVALID_FIELD', `${label}: JSON non valido`)
  }
}

function jsonValue(raw, label, { allowFile = false } = {}) {
  if (typeof raw !== 'string') fail('SETUP_INVALID_FIELD', `${label}: JSON obbligatorio`)
  if (allowFile && raw.startsWith('@') && raw.length > 1) {
    return safeJsonFile(raw.slice(1), label)
  }
  try {
    return JSON.parse(raw)
  } catch {
    fail('SETUP_INVALID_FIELD', `${label}: JSON non valido`)
  }
}

function parseCli(args) {
  if (!Array.isArray(args) || !args.every(item => typeof item === 'string')) {
    fail('SETUP_INVALID_ARGUMENTS', 'Argomenti setup non validi')
  }
  let tokens = [...args]
  if (tokens[0] === 'setup') tokens = tokens.slice(1)
  let command = tokens[0] && !tokens[0].startsWith('-') ? tokens.shift() : 'verify'
  if (command === '--help' || command === '-h') command = 'help'
  if (!COMMANDS.has(command)) fail('SETUP_INVALID_ARGUMENTS', `Comando setup sconosciuto: ${command}`)
  const options = {}
  while (tokens.length) {
    const token = tokens.shift()
    if (token === '-h') {
      options.help = true
      continue
    }
    if (!token.startsWith('--')) fail('SETUP_INVALID_ARGUMENTS', `Argomento setup non valido: ${token}`)
    const eq = token.indexOf('=')
    const name = eq >= 0 ? token.slice(2, eq) : token.slice(2)
    if (!VALUE_OPTIONS.has(name) && !BOOLEAN_OPTIONS.has(name)) {
      fail('SETUP_INVALID_ARGUMENTS', `Opzione setup sconosciuta: ${name}`)
    }
    if (Object.hasOwn(options, name)) fail('SETUP_INVALID_ARGUMENTS', `Opzione ripetuta: ${name}`)
    if (BOOLEAN_OPTIONS.has(name)) {
      if (eq >= 0) {
        if (!['true', 'false'].includes(token.slice(eq + 1))) {
          fail('SETUP_INVALID_ARGUMENTS', `Valore booleano non valido per ${name}`)
        }
        options[name] = token.slice(eq + 1) === 'true'
      } else {
        options[name] = true
      }
    } else {
      let value
      if (eq >= 0) value = token.slice(eq + 1)
      else value = tokens.shift()
      if (value === undefined || value === '') {
        fail('SETUP_INVALID_ARGUMENTS', `Valore mancante per ${name}`)
      }
      options[name] = value
    }
  }
  return { command, options }
}

function assertOptions(options, allowed, command) {
  for (const key of Object.keys(options)) {
    if (!allowed.includes(key)) {
      fail('SETUP_INVALID_ARGUMENTS', `Opzione non valida per ${command}: ${key}`)
    }
  }
}

function scopeFrom(options, required = true) {
  const scope = options.scope
  if (!scope && !required) return undefined
  if (!['global', 'project'].includes(scope)) {
    fail('SETUP_INVALID_ARGUMENTS', 'Indicare --scope global oppure --scope project')
  }
  return scope
}

function availableFrom(options) {
  return options.available === undefined
    ? undefined : jsonValue(options.available, 'available', { allowFile: true })
}

function previewExtras(options) {
  const extra = {}
  if (options.scope !== undefined) extra.scope = scopeFrom(options)
  if (options.preset !== undefined) {
    const value = options.preset.trim()
    extra.preset = value.startsWith('{') ? jsonValue(value, 'preset') : value
  }
  if (options.patch !== undefined) {
    extra.patch = jsonValue(options.patch, 'patch', { allowFile: true })
  }
  if (options.file !== undefined) {
    if (extra.preset !== undefined || extra.patch !== undefined) {
      fail('SETUP_INVALID_ARGUMENTS', 'Usare --file oppure --preset/--patch, non entrambi')
    }
    const imported = readPortablePresetFile(options.file)
    extra.preset = imported.preset
  }
  if (options.available !== undefined) extra.available = availableFrom(options)
  return extra
}

const HELP_TEXT = [
  'Uso: setup verify [--available JSON]',
  '     setup presets [--available JSON]',
  '     setup prepare --scope global|project (--preset NOME | --patch JSON | --file PRESET.json) [--available JSON]',
  '     setup apply --scope global|project (--preset NOME | --patch JSON | --file PRESET.json) --fingerprint HASH --confirm',
  '     setup restore --scope global|project [--target latest|backup|inherited] [--backup ID] [--confirm --fingerprint HASH]',
  '     setup reset --confirm --fingerprint HASH',
  '     setup export [--scope global|project]',
  '     setup import --scope global|project --file PRESET.json [--available JSON]',
  '     setup backups --scope global|project',
  '     setup recover --scope global|project',
].join('\n')

export function runSetupCli(rawArgs = [], ctx = {}) {
  const args = stripCompactFlag(rawArgs)
  const compact = isCompactRequested(rawArgs, ctx?.env ?? process.env)
  const payload = setupCliInternal(args, ctx)
  return compact ? compactOutput(payload, setupKind(args)) : payload
}

function setupKind(args) {
  const tokens = Array.isArray(args) ? [...args] : []
  if (tokens[0] === 'setup') tokens.shift()
  const command = tokens[0] && !tokens[0].startsWith('-') ? tokens[0] : 'verify'
  if (['detect', 'verify', 'status'].includes(command)) return 'setup.verify'
  if (['presets', 'list'].includes(command)) return 'setup.presets'
  return 'setup'
}

function setupCliInternal(args = [], ctx = {}) {
  const { command, options } = parseCli(args)
  if (command === 'help' || options.help) {
    return { schemaVersion: 1, usage: HELP_TEXT }
  }
  if (command === 'detect' || command === 'verify' || command === 'status') {
    assertOptions(options, ['available', 'json'], command)
    const extra = {}
    if (options.available !== undefined) extra.available = availableFrom(options)
    return detectSetup(contextOf(ctx, extra))
  }
  if (command === 'presets' || command === 'list') {
    assertOptions(options, ['available', 'json'], command)
    const extra = {}
    if (options.available !== undefined) extra.available = availableFrom(options)
    const detected = detectSetup(contextOf(ctx, extra))
    return {
      schemaVersion: detected.schemaVersion,
      setup: detected.setup,
      source: detected.source,
      presets: detected.presets,
    }
  }
  if (command === 'prepare' || command === 'import') {
    const allowed = ['scope', 'preset', 'patch', 'file', 'available', 'json']
    assertOptions(options, allowed, command)
    if (command === 'import') {
      if (options.file === undefined) fail('SETUP_INVALID_ARGUMENTS', 'import richiede --file')
      if (options.preset !== undefined || options.patch !== undefined) {
        fail('SETUP_INVALID_ARGUMENTS', 'import accetta solo --file')
      }
      const imported = readPortablePresetFile(options.file)
      const prepared = prepareSetup(contextOf(ctx, {
        scope: scopeFrom(options),
        preset: imported.preset,
        ...(options.available !== undefined ? { available: availableFrom(options) } : {}),
      }))
      return {
        schemaVersion: 1,
        operation: 'import',
        preset: imported.preset,
        warnings: [...new Set([...imported.warnings, ...prepared.warnings])],
        preview: prepared,
      }
    }
    if (options.file !== undefined) {
      if (options.preset !== undefined || options.patch !== undefined) {
        fail('SETUP_INVALID_ARGUMENTS', 'Usare --file oppure --preset/--patch, non entrambi')
      }
      const imported = readPortablePresetFile(options.file)
      const prepared = prepareSetup(contextOf(ctx, {
        scope: scopeFrom(options),
        preset: imported.preset,
        ...(options.available !== undefined ? { available: availableFrom(options) } : {}),
      }))
      prepared.warnings = [...new Set([...imported.warnings, ...prepared.warnings])]
      return prepared
    }
    const extra = previewExtras(options)
    return prepareSetup(contextOf(ctx, extra))
  }
  if (command === 'apply') {
    assertOptions(options, ['scope', 'preset', 'patch', 'file', 'available', 'fingerprint', 'confirm', 'json'], command)
    if (options.confirm !== true) fail('SETUP_CONFIRMATION_REQUIRED', 'apply richiede --confirm')
    return applySetup(contextOf(ctx, {
      ...previewExtras(options),
      fingerprint: options.fingerprint,
      confirm: true,
    }))
  }
  if (command === 'restore' || command === 'reset') {
    assertOptions(options, command === 'reset'
      ? ['fingerprint', 'confirm', 'dry-run', 'json']
      : ['scope', 'backup', 'target', 'fingerprint', 'confirm', 'dry-run', 'json'], command)
    const scope = command === 'reset' ? 'project' : scopeFrom(options)
    const input = { scope }
    if (command === 'reset') input.target = 'inherited'
    else if (options.target !== undefined) input.target = options.target
    if (options.backup !== undefined) {
      input.backupId = options.backup
      if (input.target === undefined) input.target = 'backup'
    }
    if (options.confirm === true && options['dry-run'] !== true) {
      input.confirm = true
      input.fingerprint = options.fingerprint
    } else {
      input.confirm = false
    }
    return restoreSetup(contextOf(ctx, input))
  }
  if (command === 'export') {
    assertOptions(options, ['scope', 'json'], command)
    const scope = scopeFrom(options, false)
    return {
      schemaVersion: 1,
      operation: 'export',
      preset: exportPreset(contextOf(ctx, scope ? { scope } : {})),
    }
  }
  if (command === 'backups') {
    assertOptions(options, ['scope', 'json'], command)
    return listBackups(contextOf(ctx, { scope: scopeFrom(options) }))
  }
  if (command === 'recover') {
    assertOptions(options, ['scope', 'json'], command)
    return recoverSetup(contextOf(ctx, { scope: scopeFrom(options) }))
  }
  if (command === 'paths') {
    assertOptions(options, ['scope', 'json'], command)
    const scope = scopeFrom(options, false)
    return setupPaths(contextOf(ctx, scope ? { scope } : {}))
  }
  fail('SETUP_INVALID_ARGUMENTS', `Comando setup non gestito: ${command}`)
}

export const setupCliCommand = runSetupCli

export function setupDetectAdapter(ctx, options = {}) {
  if (!isPlainObject(options)) fail('SETUP_INVALID_FIELD', 'Opzioni adattatore non valide')
  return detectSetup(contextOf(ctx, {
    ...(options.available !== undefined ? { available: options.available } : {}),
    ...(options.routing !== undefined ? { routing: options.routing } : {}),
  }))
}

export function setupPrepareAdapter(ctx, options = {}) {
  return runSetupCli(['prepare', ...adapterFlags(options)], ctx)
}

export function setupApplyAdapter(ctx, options = {}) {
  return runSetupCli(['apply', ...adapterFlags(options), '--confirm'], ctx)
}

export function setupRestoreAdapter(ctx, options = {}) {
  const flags = adapterFlags(options)
  if (options.confirm === true) flags.push('--confirm')
  return runSetupCli(['restore', ...flags], ctx)
}

function adapterFlags(options) {
  if (!isPlainObject(options)) fail('SETUP_INVALID_FIELD', 'Opzioni adattatore non valide')
  const flags = []
  if (options.scope !== undefined) flags.push('--scope', String(options.scope))
  if (options.preset !== undefined) {
    flags.push('--preset', typeof options.preset === 'string'
      ? options.preset : JSON.stringify(options.preset))
  }
  if (options.patch !== undefined) flags.push('--patch', JSON.stringify(options.patch))
  if (options.file !== undefined) flags.push('--file', String(options.file))
  if (options.available !== undefined) flags.push('--available', JSON.stringify(options.available))
  if (options.fingerprint !== undefined) flags.push('--fingerprint', String(options.fingerprint))
  if (options.backupId !== undefined) flags.push('--backup', String(options.backupId))
  if (options.target !== undefined) flags.push('--target', String(options.target))
  return flags
}
