#!/usr/bin/env node
// Launcher CLI di codex-orchestrator: apre `codex` con il modello e l'effort
// del supervisore, il numero massimo di worker del profilo attivo e la skill
// $orchestrate già richiamata. Equivalente cross-platform di start.ps1.
//
// Le chiavi senza flag dedicato (model_reasoning_effort, [agents], model_provider)
// vanno in un profilo $CODEX_HOME/codex-orchestrator.config.toml selezionato con
// -p, il meccanismo documentato al posto degli override -c key=value.
import { runCodex } from './codex-process.mjs'
import { spawnSync } from 'node:child_process'
import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { createHash, randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  continuityConfigVersion,
  policyConstraintsFromStatus,
  routeFromSupervisorConfig,
  routeToModelId,
} from './plugins/codex-orchestrator/ux/continuity.mjs'
import {
  claimContinuityResumeAdapter,
  continuityProjectKeyFor,
  evaluateSupervisorRouteAdapter,
  observeContinuityAdapter,
  previewContinuityResumeAdapter,
  resolveContinuityPreferenceAdapter,
} from './plugins/codex-orchestrator/ux/continuity-cli.mjs'

const ROOT = dirname(fileURLToPath(import.meta.url))
const CLI = join(ROOT, 'plugins', 'codex-orchestrator', 'cli.mjs')
const PROFILE = 'codex-orchestrator'

function usage() {
  console.error(
    'Uso: node start.mjs "Testo del task" [--preview] [--sensitive|-s] '
    + '[--resume <codice>] [--chat-provider <provider> --chat-model <modello> '
    + '--chat-effort <effort>] [--chat-ref <riferimento>] [--principal <riferimento>] '
    + '[--require-identity] [--use-preference] [--activity <riferimento>] '
    + '[--resource-revision <revisione>]',
  )
  process.exit(2)
}

function parseArguments(argv) {
  const options = {
    preview: false,
    sensitive: false,
    requireIdentity: false,
    usePreference: false,
    resume: null,
    chatProvider: null,
    chatModel: null,
    chatEffort: null,
    chatRef: null,
    principal: null,
    activity: null,
    resourceRevision: null,
    taskBase64: null,
    positionals: [],
  }
  const valued = {
    '--resume': 'resume',
    '--chat-provider': 'chatProvider',
    '--chat-model': 'chatModel',
    '--chat-effort': 'chatEffort',
    '--chat-ref': 'chatRef',
    '--principal': 'principal',
    '--activity': 'activity',
    '--resource-revision': 'resourceRevision',
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--preview') options.preview = true
    else if (arg === '--sensitive' || arg === '-s') options.sensitive = true
    else if (arg === '--require-identity') options.requireIdentity = true
    else if (arg === '--use-preference') options.usePreference = true
    else if (arg === '--task-base64') {
      if (index + 1 >= argv.length) usage()
      options.taskBase64 = argv[index + 1]
      index += 1
    } else if (Object.hasOwn(valued, arg)) {
      if (index + 1 >= argv.length) usage()
      options[valued[arg]] = argv[index + 1]
      index += 1
    } else {
      options.positionals.push(arg)
    }
  }
  const decoded = options.taskBase64 === null
    ? ''
    : Buffer.from(options.taskBase64, 'base64').toString('utf8').trim()
  options.task = decoded || options.positionals.join(' ').trim()
  if (!options.task) usage()
  return options
}

const options = parseArguments(process.argv.slice(2))

function exitWith(code, message, action = '') {
  console.error(`${code}: ${message}${action ? ` ${action}` : ''}`)
  process.exit(1)
}

function chatRefFromThread() {
  const raw = process.env.CODEX_THREAD_ID
  if (!raw) return null
  return `chat_${createHash('sha256').update(String(raw)).digest('hex').slice(0, 32)}`
}

function parseObservedIdentity(source, now) {
  const any = source.chatProvider !== null
    || source.chatModel !== null
    || source.chatEffort !== null
  if (!any) return { provided: false, observed: null, error: null }
  let provider = source.chatProvider
  let model = source.chatModel
  if (typeof model === 'string' && model.includes('/')) {
    const slash = model.indexOf('/')
    const prefix = model.slice(0, slash)
    const name = model.slice(slash + 1)
    if (provider !== null && provider !== prefix) {
      return {
        provided: true,
        observed: null,
        error: {
          code: 'IDENTITY_INVALID_FIELD',
          message: 'Provider esplicito e prefisso del modello non coincidono.',
          action: 'Usare lo stesso provider oppure indicare solo il nome del modello.',
        },
      }
    }
    provider = prefix
    model = name
  }
  return {
    provided: true,
    observed: {
      provider: provider ?? null,
      model: model ?? null,
      effort: source.chatEffort ?? null,
      source: 'launcher-argument',
      at: now,
      scope: 'chat',
    },
    error: null,
  }
}

function completeRoute(identity) {
  const effective = identity?.effective
  if (!effective || !effective.provider || !effective.model || !effective.effort) return null
  return {
    provider: effective.provider,
    model: effective.model,
    effort: effective.effort,
  }
}

function toml(config, route) {
  const lines = [
    `model_reasoning_effort = "${route.effort}"`,
    '',
    '[agents]',
    'enabled = true',
    `max_concurrent_threads_per_session = ${config.parallel}`,
  ]
  const workers = config.sensitive ? config.sensitiveExternalModels : config.externalModels
  const fullModel = routeToModelId(route)
  if (config.mode === 'openai-only' || (!workers.length && !fullModel.includes('/'))) {
    lines.unshift('model_provider = "openai"', '')
  }
  return lines.join('\n') + '\n'
}

const checked = spawnSync(process.execPath, [
  CLI, 'status', ...(options.sensitive ? ['--sensitive'] : []),
], { encoding: 'utf8' })
if (checked.status !== 0) {
  console.error('Configurazione non valida:', checked.stderr.trim())
  process.exit(1)
}
const config = JSON.parse(checked.stdout)
if (config.blockedReason) {
  console.error(config.blockedReason)
  process.exit(1)
}
if (config.sensitive) process.env.CODEX_ORCHESTRATOR_SENSITIVE = '1'
if (!config.enabled) {
  console.error('Orchestrazione disattivata (enabled=false)')
  process.exit(1)
}

const codexHome = process.env.CODEX_HOME || join(homedir(), '.codex')
const profilePath = join(codexHome, `${PROFILE}.config.toml`)
const now = new Date().toISOString()
const chatRef = options.chatRef ?? chatRefFromThread()
const projectRoot = typeof config.paths?.project === 'string'
  ? dirname(dirname(config.paths.project))
  : process.cwd()
const projectKey = continuityProjectKeyFor(projectRoot)
const policyConstraints = policyConstraintsFromStatus(config)
const configVersion = continuityConfigVersion(config)
const context = { codexHome, projectRoot, projectKey, now }

const effectiveSupervisor = config.supervisor === 'follow-chat'
  ? (config.recommendedSupervisor ?? null)
  : config.supervisor
const configuredRoute = routeFromSupervisorConfig(effectiveSupervisor)
let selectedRoute = configuredRoute
let preferenceResolution = null
if (options.usePreference) {
  try {
    const resolved = resolveContinuityPreferenceAdapter(context, {
      projectKey,
      chatRef,
      activityRef: options.activity,
      activityEnded: false,
      persist: !options.preview,
      now,
    })
    preferenceResolution = resolved.resolution
    if (resolved.resolution.route && resolved.resolution.source !== 'none') {
      selectedRoute = { ...resolved.resolution.route }
    }
  } catch (error) {
    exitWith(error.code ?? 'CONTINUITY_ERROR', error.message, error.action)
  }
}

let launchRoute = selectedRoute
let identitySummary = null
let policySummary = null
let resumePreview = null
let resumeClaim = null
let resumeSnapshotId = null
let chatRefForResume = chatRef

if (options.resume) {
  const parsed = parseObservedIdentity(options, now)
  if (parsed.error) exitWith(parsed.error.code, parsed.error.message, parsed.error.action)
  if (!parsed.provided || !parsed.observed.provider
      || !parsed.observed.model || !parsed.observed.effort) {
    exitWith(
      'IDENTITY_REQUIRED',
      'Identità della chat non verificata per la ripresa.',
      'Fornire --chat-provider, --chat-model e --chat-effort osservati dalla nuova chat '
      + 'e attendere la prova reale dell’identità.',
    )
  }
  if (!chatRefForResume) {
    exitWith(
      'CONTINUITY_MISSING_FIELD',
      'Riferimento pseudonimo della chat mancante per la ripresa.',
      'Fornire --chat-ref <identificativo-pseudonimo>.',
    )
  }
  const recipientRef = options.principal ?? chatRefForResume
  const resumeInput = {
    code: options.resume,
    projectKey,
    recipientRef,
    chatRef: chatRefForResume,
    observed: parsed.observed,
    policyConstraints,
    config,
    configVersion,
    ...(options.resourceRevision ? { resourceRevision: options.resourceRevision } : {}),
    now,
  }
  resumePreview = previewContinuityResumeAdapter(context, resumeInput)
  if (!resumePreview.ok) {
    exitWith(
      resumePreview.code,
      resumePreview.message,
      resumePreview.action,
    )
  }
  identitySummary = resumePreview.identity
  policySummary = resumePreview.policy
  const observedRoute = completeRoute(resumePreview.identity?.observation)
  launchRoute = observedRoute ?? resumePreview.route
  if (options.preview) {
    resumeSnapshotId = resumePreview.snapshotId
  } else {
    try {
      resumeClaim = claimContinuityResumeAdapter(context, resumeInput)
    } catch (error) {
      exitWith(
        error.code ?? 'CONTINUITY_ERROR',
        error.message ?? 'Presa in carico della ripresa non riuscita.',
        error.action ?? '',
      )
    }
    if (resumeClaim.identity) {
      identitySummary = resumeClaim.identity
      if (resumeClaim.identity.emitWarning && resumeClaim.identity.warning) {
        console.error(resumeClaim.identity.warning.message)
      }
    }
    policySummary = resumeClaim.policy ?? policySummary
    const claimedRoute = completeRoute(resumeClaim.identity?.observation)
    launchRoute = claimedRoute ?? resumeClaim.route ?? launchRoute
    resumeSnapshotId = resumeClaim.snapshotId
  }
} else {
  const parsed = parseObservedIdentity(options, now)
  if (parsed.error) exitWith(parsed.error.code, parsed.error.message, parsed.error.action)
  const mustVerify = parsed.provided
    || options.requireIdentity
    || preferenceResolution?.requiresIdentityRecheck === true
    || (options.usePreference
      && preferenceResolution !== null
      && preferenceResolution.source !== 'none')
  const identityInput = {
    expected: selectedRoute,
    observed: parsed.observed,
    chatRef,
    configVersion,
    now,
    persist: false,
  }
  let identity = observeContinuityAdapter(context, identityInput)
  if (mustVerify) {
    if (!completeRoute(identity.observation)) {
      exitWith(
        'IDENTITY_REQUIRED',
        'Identità della chat non verificata.',
        'Fornire --chat-provider, --chat-model e --chat-effort osservati dalla chat, '
        + 'oppure verificare il selettore reale nella chat.',
      )
    }
    const routePolicy = evaluateSupervisorRouteAdapter(context, {
      observation: identity.observation,
      configuredRoute,
      risk: config.sensitive ? 2 : 0,
      projectKey,
      policyConstraints,
      config,
      now,
    })
    if (!routePolicy.allowed) {
      exitWith(routePolicy.reason, routePolicy.message, routePolicy.action)
    }
    policySummary = routePolicy
    if (!options.preview) {
      identity = observeContinuityAdapter(context, { ...identityInput, persist: true })
      if (identity.emitWarning && identity.warning) {
        console.error(identity.warning.message)
      }
    }
  }
  identitySummary = identity
  launchRoute = completeRoute(identity.observation) ?? selectedRoute
}

const launchModel = routeToModelId(launchRoute)
const resumePrompt = resumeSnapshotId
  ? ` Ripresa continuità ${resumeSnapshotId}: riconciliare worker e richieste H pendenti `
    + 'prima di nuove assegnazioni; nessun invio o riavvio automatico.'
  : ''
const launchOptions = [
  '-m',
  launchModel,
  '-p',
  PROFILE,
  '$orchestrate ' + (config.sensitive ? '--sensitive ' : '')
    + 'Delega ai subagenti secondo il profilo attivo e verifica il risultato. '
    + options.task + resumePrompt,
]
const managedToml = toml(config, launchRoute)

if (options.preview) {
  console.log(JSON.stringify({
    mode: config.mode,
    sensitive: config.sensitive,
    profile: config.profile,
    profilePath,
    toml: managedToml,
    options: launchOptions,
    supervisor: launchRoute,
    continuity: {
      identity: identitySummary
        ? {
          observation: identitySummary.observation,
          warning: identitySummary.warning,
          emitWarning: identitySummary.emitWarning,
          warningKey: identitySummary.warningKey,
          configVersion: identitySummary.configVersion,
          securityState: identitySummary.securityState,
        }
        : null,
      policy: policySummary,
      preference: preferenceResolution,
      resume: resumePreview
        ? {
          ok: resumePreview.ok,
          canClaim: resumePreview.canClaim,
          recoverable: resumePreview.recoverable,
          alreadyReconciled: resumePreview.alreadyReconciled,
          snapshotId: resumePreview.snapshotId,
          status: resumePreview.status,
          expiresAt: resumePreview.expiresAt,
          route: resumePreview.route,
          pendingHelp: resumePreview.pendingHelp,
          workers: resumePreview.workers,
        }
        : null,
    },
  }, null, 2))
  process.exit(0)
}

// Scrittura atomica: il profilo riflette sempre la configurazione corrente.
mkdirSync(codexHome, { recursive: true })
const temporary = `${profilePath}.${randomUUID()}.tmp`
writeFileSync(temporary, managedToml, { flag: 'wx' })
renameSync(temporary, profilePath)
process.exit(runCodex(launchOptions, { stdio: 'inherit' }).status ?? 1)
