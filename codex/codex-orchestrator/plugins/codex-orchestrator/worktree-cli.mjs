// V3-05 — CLI dei worktree gestiti.
// Espone runWorktreeCli(args, { cwd, env }) per l'integrazione in cli.mjs
// (V3-09) e un entrypoint autonomo `node worktree-cli.mjs COMANDO` che
// stampa JSON su stdout ed esce con codice 1 in caso di errore.
// Nessun comando della CLI interagisce con archivi remoti.

import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import {
  cleanupWorktree,
  createWorktree,
  inspectWorktree,
  listWorktrees,
  mergeCheck,
  mergeWorktree,
  preflight,
  recoverWorktrees,
} from './worktree.mjs'

const COMMANDS = Object.freeze([
  'preflight', 'create', 'list', 'inspect', 'merge-check', 'merge', 'cleanup', 'recover',
])

const VALUE_OPTIONS = Object.freeze(['base', 'plan', 'into'])
const BOOLEAN_OPTIONS = Object.freeze(['compact', 'confirm', 'force'])

const COMMAND_SPECS = Object.freeze({
  'preflight': { positionals: 0, value: [], boolean: ['compact'] },
  'create': { positionals: 1, value: ['base', 'plan'], boolean: ['compact'] },
  'list': { positionals: 0, value: [], boolean: ['compact'] },
  'inspect': { positionals: 1, value: [], boolean: ['compact'] },
  'merge-check': { positionals: 1, value: ['into'], boolean: ['compact'] },
  'merge': { positionals: 1, value: ['into'], boolean: ['compact', 'confirm'] },
  'cleanup': { positionals: 1, value: [], boolean: ['compact', 'force'] },
  'recover': { positionals: 0, value: [], boolean: ['compact'] },
})

export const worktreeHelp = Object.freeze([
  'cxo worktree preflight [--compact]',
  'cxo worktree create TICKET [--base=REF] [--plan=NOME] [--compact]',
  'cxo worktree list [--compact]',
  'cxo worktree inspect ID [--compact]',
  'cxo worktree merge-check ID --into=BRANCH [--compact]',
  'cxo worktree merge ID --into=BRANCH --confirm [--compact]',
  'cxo worktree cleanup ID [--force] [--compact]',
  'cxo worktree recover [--compact]',
  'Crea worktree Git in .orchestrator/worktrees/<ID> sul branch cxo/<piano>/<TICKET>.',
  'merge richiede --confirm e non forza mai: in caso di conflitto lo stato diventa merge_conflict.',
  'cleanup rimuove il worktree solo se merged oppure con --force; il branch resta sempre.',
  'Senza Git si continua con il fallback non distruttivo logical-file-locks.',
  'Con --compact oppure CXO_COMPACT=1 l’output è ridotto a un riepilogo essenziale.',
])

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  throw error
}

function check(condition, code, message) {
  if (!condition) fail(code, message)
}

function parseWorktreeArgs(args) {
  check(Array.isArray(args), 'INVALID_ARGUMENTS', 'Argomenti del comando worktree non validi')
  if (!args.length || args.some(token => ['-h', '--help', 'help'].includes(token))) {
    return { help: true, command: null, options: {}, positionals: [] }
  }
  const [command, ...rest] = args
  check(COMMANDS.includes(command), 'INVALID_COMMAND',
    `Comando worktree sconosciuto: «${command}». Comandi: ${COMMANDS.join(', ')}`)
  const options = {}
  const positionals = []
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index]
    if (token === '--') {
      positionals.push(...rest.slice(index + 1))
      break
    }
    if (token.startsWith('--')) {
      const equals = token.indexOf('=')
      const name = equals === -1 ? token.slice(2) : token.slice(2, equals)
      check(VALUE_OPTIONS.includes(name) || BOOLEAN_OPTIONS.includes(name),
        'INVALID_OPTION', `Opzione sconosciuta: ${token}`)
      check(!Object.hasOwn(options, name), 'INVALID_OPTION', `Opzione duplicata: --${name}`)
      if (BOOLEAN_OPTIONS.includes(name)) {
        check(equals === -1, 'INVALID_OPTION', `L’opzione --${name} non accetta valori`)
        options[name] = true
      } else {
        let value
        if (equals !== -1) {
          value = token.slice(equals + 1)
        } else {
          index += 1
          value = rest[index]
        }
        check(typeof value === 'string' && value.length > 0,
          'INVALID_OPTION', `Valore mancante per --${name}`)
        options[name] = value
      }
      continue
    }
    check(!token.startsWith('-'), 'INVALID_OPTION', `Opzione sconosciuta: ${token}`)
    positionals.push(token)
  }
  return { help: false, command, options, positionals }
}

function validateCommandArguments(command, options, positionals) {
  const spec = COMMAND_SPECS[command]
  check(positionals.length === spec.positionals, 'INVALID_ARGUMENTS',
    positionals.length < spec.positionals
      ? `Il comando ${command} richiede un identificativo`
      : `Il comando ${command} non accetta altri argomenti posizionali`)
  for (const name of Object.keys(options)) {
    const allowed = spec.value.includes(name) || spec.boolean.includes(name)
    check(allowed, 'INVALID_OPTION', `Opzione non ammessa per ${command}: --${name}`)
  }
}

function requireOption(options, name, command) {
  check(typeof options[name] === 'string' && options[name].length > 0,
    'INVALID_ARGUMENTS', `Opzione obbligatoria per ${command}: --${name}`)
}

function compactResult(command, result) {
  return {
    command,
    compact: true,
    ok: result?.ok === true,
    summary: summarize(command, result),
    ...projection(command, result),
  }
}

function summarize(command, result) {
  switch (command) {
    case 'preflight':
      if (!result.gitAvailable) return `Fallback logical-file-locks attivo: ${result.reason ?? ''}`.trim()
      return result.ok ? 'Worktree Git disponibili' : `Worktree non disponibili: ${result.reason ?? 'motivo non noto'}`
    case 'create': return `Worktree ${result.id} creato sul branch ${result.branch}`
    case 'list': return `${result.worktrees.length} worktree gestiti`
    case 'inspect':
      return `Worktree ${result.id}: ${result.clean ? 'pulito' : 'sporco'}, `
        + `${Array.isArray(result.files) ? result.files.length : 'n/d'} file rispetto alla base`
    case 'merge-check': return result.clean ? result.message : `Conflitti previsti: ${result.conflicts.join(', ')}`
    case 'merge':
      if (result.ok) return `Worktree ${result.id} unito in ${result.into}`
      if (result.status === 'merge_conflict') return `Conflitti su: ${(result.conflicts ?? []).join(', ')}`
      return `Unione non eseguita (${result.blocked ?? result.status ?? 'motivo non noto'})`
    case 'cleanup': return `Worktree ${result.id}: ${result.alreadyCleaned ? 'già rimosso' : 'rimosso'}`
    case 'recover': return `${result.actions.length} azioni di ripristino applicate`
    default: return ''
  }
}

function projection(command, result) {
  switch (command) {
    case 'preflight':
      return {
        mode: result.mode,
        gitAvailable: result.gitAvailable,
        fallback: result.fallback,
        reason: result.reason,
        workingTree: result.workingTree,
        collisions: Array.isArray(result.collisions) ? result.collisions.length : 0,
      }
    case 'create':
      return { id: result.id, branch: result.branch, status: result.status, path: result.path }
    case 'list':
      return {
        gitAvailable: result.gitAvailable,
        fallback: result.fallback,
        worktrees: result.worktrees.map(row => ({ id: row.id, status: row.status, present: row.present })),
      }
    case 'inspect':
      return {
        id: result.id, status: result.status, clean: result.clean, changes: result.changes,
        ahead: result.ahead, files: Array.isArray(result.files) ? result.files.length : null,
      }
    case 'merge-check':
      return {
        id: result.id, into: result.into, clean: result.clean,
        conflicts: result.conflicts, alreadyMerged: result.alreadyMerged,
      }
    case 'merge':
      return {
        id: result.id, into: result.into, status: result.status,
        mergeCommit: result.mergeCommit ?? null, blocked: result.blocked ?? null,
      }
    case 'cleanup':
      return { id: result.id, status: result.status, removed: result.removed }
    case 'recover':
      return {
        actions: result.actions.length,
        stateBackedUp: Boolean(result.stateBackedUp),
        warnings: result.warnings.length,
      }
    default:
      return {}
  }
}

export function runWorktreeCli(args, context = {}) {
  const parsed = parseWorktreeArgs(args)
  if (parsed.help) return [...worktreeHelp]
  const env = context?.env ?? process.env
  const cwd = context?.cwd ?? process.cwd()
  check(typeof cwd === 'string' && cwd.length > 0, 'INVALID_ARGUMENTS', 'Directory di lavoro non valida')
  const repoRoot = resolve(cwd)
  const compact = parsed.options.compact === true || env?.CXO_COMPACT === '1'
  const { command, options, positionals } = parsed
  validateCommandArguments(command, options, positionals)

  let result
  switch (command) {
    case 'preflight':
      result = preflight(repoRoot)
      break
    case 'create':
      result = createWorktree(repoRoot, {
        ticketId: positionals[0],
        base: options.base,
        plan: options.plan,
      })
      break
    case 'list':
      result = listWorktrees(repoRoot)
      break
    case 'inspect':
      result = inspectWorktree(repoRoot, positionals[0])
      break
    case 'merge-check':
      requireOption(options, 'into', command)
      result = mergeCheck(repoRoot, positionals[0], { into: options.into })
      break
    case 'merge':
      requireOption(options, 'into', command)
      result = mergeWorktree(repoRoot, positionals[0], {
        into: options.into,
        confirm: options.confirm === true,
      })
      break
    case 'cleanup':
      result = cleanupWorktree(repoRoot, positionals[0], { force: options.force === true })
      break
    case 'recover':
      result = recoverWorktrees(repoRoot)
      break
    default:
      check(false, 'INVALID_COMMAND', `Comando worktree sconosciuto: ${command}`)
  }
  return compact ? compactResult(command, result) : { command, ...result }
}

const invokedDirectly = Boolean(process.argv[1])
  && pathToFileURL(resolve(process.argv[1])).href === import.meta.url

if (invokedDirectly) {
  try {
    const result = runWorktreeCli(process.argv.slice(2), { cwd: process.cwd(), env: process.env })
    process.stdout.write(JSON.stringify(result, null, 2) + '\n')
  } catch (error) {
    process.stderr.write((process.env.CXO_DEBUG === '1' ? error.stack : error.message) + '\n')
    process.exitCode = 1
  }
}
