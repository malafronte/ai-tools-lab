// Ponte fra la CLI centrale e il protocollo assistenza UX-07. Registra solo
// eventi operativi enumerati; non invia messaggi e non avvia worker.

import {
  ASSISTANCE_APPLICATION_STATES,
  ASSISTANCE_CHANNELS,
  ASSISTANCE_CONTROLS,
  ASSISTANCE_DELIVERY_STATES,
  ASSISTANCE_REASONS,
  assistanceRunState,
  planDelivery,
} from './assistance.mjs'
import {
  assistanceAdapterStatus,
  planAssistanceDelivery,
  readAssistanceRun,
  recordAssistanceApplication,
  recordAssistanceDeliveryAttempt,
  recordAssistanceDeliveryResult,
  recordAssistanceRunControl,
  syncRunEventAssistance,
} from './assistance-cli.mjs'
import { codexHomeInsideProject, ensurePolicyHome } from './integration.mjs'

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/
const HELP_RE = /^H[1-9]\d{0,5}$/

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

export const ASSISTANCE_HELP = [
  'Uso: assistance status [RUN] [--recover]',
  '     assistance delivery RUN HELP_ID --worker-active|--worker-inactive [--followup] [--no-channel] [--recipient=REF] [--event-id=ID]',
  '     assistance delivery-attempt RUN HELP_ID --channel=send_message|followup_task|final_response --recipient=REF [--requester=REF] [--event-id=ID]',
  '     assistance delivery-result RUN HELP_ID --attempt=N --state=accepted|error|confirmed|unknown [--event-id=ID]',
  '     assistance application RUN HELP_ID --state=verified|not_verified|unknown|abandoned [--event-id=ID]',
  '     assistance control RUN --control=start|pause|resume_time|resume|replace|stop|end [--event-id=ID]',
  'La CLI non invia messaggi: registra evidenze e restituisce il canale pianificato.',
].join('\n')

function assertRunId(run) {
  if (typeof run !== 'string' || !ID_RE.test(run)) {
    throw fail('ASSISTANCE_INVALID_FIELD', 'ID run non valido')
  }
  return run
}

function assertHelpId(helpId) {
  if (typeof helpId !== 'string' || !HELP_RE.test(helpId)) {
    throw fail('ASSISTANCE_INVALID_FIELD', 'ID richiesta assistenza non valido')
  }
  return helpId
}

function parseFlags(tokens, { values = [], booleans = [] } = {}) {
  const valueSet = new Set(values)
  const booleanSet = new Set(booleans)
  const flags = {}
  const positional = []
  for (const token of tokens) {
    if (!token.startsWith('--')) {
      positional.push(token)
      continue
    }
    const eq = token.indexOf('=')
    const name = eq === -1 ? token.slice(2) : token.slice(2, eq)
    if (booleanSet.has(name)) {
      if (eq !== -1) throw fail('ASSISTANCE_INVALID_FIELD', `Opzione booleana non valida: --${name}`)
      if (Object.hasOwn(flags, name)) throw fail('ASSISTANCE_INVALID_FIELD', `Opzione ripetuta: --${name}`)
      flags[name] = true
      continue
    }
    if (!valueSet.has(name)) {
      throw fail('ASSISTANCE_INVALID_FIELD', `Opzione assistenza sconosciuta: --${name}`)
    }
    if (Object.hasOwn(flags, name)) {
      throw fail('ASSISTANCE_INVALID_FIELD', `Opzione ripetuta: --${name}`)
    }
    const value = eq === -1 ? null : token.slice(eq + 1)
    if (value === null || value === '') {
      throw fail('ASSISTANCE_INVALID_FIELD', `Valore mancante per --${name}`)
    }
    flags[name] = value
  }
  return { flags, positional }
}

function parseInteger(value, label) {
  if (!/^[1-9]\d*$/.test(String(value ?? ''))) {
    throw fail('ASSISTANCE_INVALID_FIELD', `${label} non valido`)
  }
  return Number(value)
}

function contextFlags(ctx) {
  return {
    codexHome: ctx.codexHome,
    projectRoot: ctx.projectRoot ?? null,
    projectKey: ctx.projectKey ?? null,
  }
}

function appendResult(result) {
  return {
    event: result.event,
    replayed: result.replayed,
    state: result.state,
  }
}

// Comandi di lettura e trasporto dell'assistenza. Il contesto è sempre quello
// progetto/CODEX_HOME risolto dalla CLI centrale.
export function runAssistanceCli(args = [], ctx = {}) {
  if (!ctx.codexHome) {
    throw fail('ASSISTANCE_CONTEXT_REQUIRED', 'codexHome obbligatorio')
  }
  if (ctx.projectRoot && codexHomeInsideProject(ctx.codexHome, ctx.projectRoot)) {
    throw fail('ASSISTANCE_HOME_INSIDE_PROJECT',
      'Tenere l’archivio assistenza in CODEX_HOME, fuori dal progetto')
  }
  const [action = 'status', ...rest] = args
  if (['help', '--help', '-h'].includes(action)) return ASSISTANCE_HELP
  const base = contextFlags(ctx)
  if (['delivery-attempt', 'delivery-result', 'application', 'control'].includes(action)) {
    ensurePolicyHome({ codexHome: ctx.codexHome, projectRoot: ctx.projectRoot ?? null })
  }
  if (action === 'status') {
    const { flags, positional } = parseFlags(rest, { booleans: ['recover'] })
    if (positional.length > 1) {
      throw fail('ASSISTANCE_INVALID_FIELD', 'Usare assistance status [RUN]')
    }
    if (!positional.length) return assistanceAdapterStatus(base)
    const runId = assertRunId(positional[0])
    const result = readAssistanceRun({
      ...base,
      runId,
      recover: flags.recover === true,
    })
    return {
      schemaVersion: result.state.schemaVersion,
      state: result.state,
      events: result.events,
    }
  }
  if (action === 'delivery') {
    const { flags, positional } = parseFlags(rest, {
      values: ['recipient', 'event-id'],
      booleans: ['worker-active', 'worker-inactive', 'followup', 'no-channel'],
    })
    if (positional.length !== 2) {
      throw fail('ASSISTANCE_INVALID_FIELD',
        'Usare assistance delivery RUN HELP_ID --worker-active|--worker-inactive')
    }
    if (flags['worker-active'] === flags['worker-inactive']) {
      throw fail('ASSISTANCE_INVALID_FIELD',
        'Indicare esattamente --worker-active oppure --worker-inactive')
    }
    const runId = assertRunId(positional[0])
    const helpId = assertHelpId(positional[1])
    return planAssistanceDelivery({
      ...base,
      runId,
      helpId,
      workerActive: flags['worker-active'] === true,
      supportsFollowup: flags.followup === true,
      hasIntermediateChannel: flags['no-channel'] !== true,
      recipientRef: flags.recipient ?? null,
      eventId: flags['event-id'] ?? undefined,
    })
  }
  if (action === 'delivery-attempt') {
    const { flags, positional } = parseFlags(rest, {
      values: ['channel', 'recipient', 'requester', 'event-id'],
    })
    if (positional.length !== 2) {
      throw fail('ASSISTANCE_INVALID_FIELD',
        'Usare assistance delivery-attempt RUN HELP_ID --channel=... --recipient=REF')
    }
    if (!ASSISTANCE_CHANNELS.includes(flags.channel)) {
      throw fail('ASSISTANCE_INVALID_FIELD', 'Canale di consegna non valido')
    }
    if (!flags.recipient) {
      throw fail('ASSISTANCE_INVALID_FIELD', 'Indicare --recipient=REF')
    }
    const runId = assertRunId(positional[0])
    const helpId = assertHelpId(positional[1])
    return appendResult(recordAssistanceDeliveryAttempt({
      ...base,
      runId,
      helpId,
      eventId: flags['event-id'] ?? undefined,
      channel: flags.channel,
      recipientRef: flags.recipient,
      requesterRef: flags.requester ?? null,
    }))
  }
  if (action === 'delivery-result') {
    const { flags, positional } = parseFlags(rest, {
      values: ['attempt', 'state', 'event-id'],
    })
    if (positional.length !== 2) {
      throw fail('ASSISTANCE_INVALID_FIELD',
        'Usare assistance delivery-result RUN HELP_ID --attempt=N --state=...')
    }
    if (!ASSISTANCE_DELIVERY_STATES.includes(flags.state)) {
      throw fail('ASSISTANCE_INVALID_FIELD', 'Stato trasporto non valido')
    }
    const attempt = parseInteger(flags.attempt, 'Numero tentativo')
    const runId = assertRunId(positional[0])
    const helpId = assertHelpId(positional[1])
    return appendResult(recordAssistanceDeliveryResult({
      ...base,
      runId,
      helpId,
      eventId: flags['event-id'] ?? undefined,
      deliveryAttempt: attempt,
      deliveryState: flags.state,
    }))
  }
  if (action === 'application') {
    const { flags, positional } = parseFlags(rest, {
      values: ['state', 'event-id'],
    })
    if (positional.length !== 2) {
      throw fail('ASSISTANCE_INVALID_FIELD',
        'Usare assistance application RUN HELP_ID --state=...')
    }
    if (!ASSISTANCE_APPLICATION_STATES.includes(flags.state)) {
      throw fail('ASSISTANCE_INVALID_FIELD', 'Stato applicazione non valido')
    }
    const runId = assertRunId(positional[0])
    const helpId = assertHelpId(positional[1])
    return appendResult(recordAssistanceApplication({
      ...base,
      runId,
      helpId,
      eventId: flags['event-id'] ?? undefined,
      applicationState: flags.state,
    }))
  }
  if (action === 'control') {
    const { flags, positional } = parseFlags(rest, {
      values: ['control', 'event-id'],
    })
    if (positional.length !== 1) {
      throw fail('ASSISTANCE_INVALID_FIELD',
        'Usare assistance control RUN --control=...')
    }
    if (!ASSISTANCE_CONTROLS.includes(flags.control)) {
      throw fail('ASSISTANCE_INVALID_FIELD', 'Controllo run non valido')
    }
    const runId = assertRunId(positional[0])
    return appendResult(recordAssistanceRunControl({
      ...base,
      runId,
      eventId: flags['event-id'] ?? undefined,
      control: flags.control,
    }))
  }
  throw fail('ASSISTANCE_INVALID_FIELD',
    'Comando assistenza sconosciuto. Usare assistance --help')
}

export function assistanceRouteMetadata(route) {
  if (!route || typeof route !== 'object') return {}
  const rawModel = typeof route.model === 'string' && route.model ? route.model : null
  const provider = typeof route.provider === 'string' && route.provider
    ? route.provider
    : rawModel && rawModel.includes('/')
      ? rawModel.slice(0, rawModel.indexOf('/'))
      : null
  const metadata = {}
  if (rawModel) metadata.model = rawModel
  if (provider) metadata.provider = provider
  if (typeof route.effort === 'string' && route.effort) metadata.effort = route.effort
  return metadata
}

export function resolveReplyReason({
  codexHome, projectRoot = null, projectKey, runId, helpId,
} = {}) {
  if (!codexHome || !projectKey || !runId || !helpId) return null
  if (projectRoot && codexHomeInsideProject(codexHome, projectRoot)) return null
  try {
    const current = readAssistanceRun({
      codexHome,
      projectRoot,
      projectKey,
      runId,
      recover: true,
    })
    return current.state.requests?.[helpId]?.request?.reason ?? null
  } catch {
    return null
  }
}

export function recordRunAssistanceEvent({
  codexHome,
  projectRoot = null,
  projectKey,
  runId,
  before = null,
  after = null,
  event,
  id = null,
  reason,
  blocking = null,
  requesterRef = null,
  supervisorRef = null,
} = {}) {
  if (!codexHome || !projectKey || !runId) {
    return { enabled: false, recorded: false, replayed: false }
  }
  if (projectRoot && codexHomeInsideProject(codexHome, projectRoot)) {
    return { enabled: false, recorded: false, replayed: false, reason: 'home_inside_project' }
  }
  const role = (after?.role ?? before?.role) === 'review' ? 'reviewer' : 'worker'
  const attempt = before?.attempt ?? after?.attempt ?? null
  const route = after?.routes?.[(after?.attempt ?? 1) - 1]
    ?? before?.routes?.[(before?.attempt ?? 1) - 1]
    ?? null
  const provenance = event === 'help' ? 'worker'
    : event === 'reply' ? 'supervisor' : 'engine'
  const metadata = {
    attempt,
    role,
    ...assistanceRouteMetadata(route),
    provenance,
  }
  if (reason !== undefined && reason !== null) metadata.reason = reason
  if (blocking !== undefined && blocking !== null) metadata.blocking = blocking
  if (event === 'help' && requesterRef) metadata.requesterRef = requesterRef
  if (event === 'reply' && supervisorRef) metadata.supervisorRef = supervisorRef
  try {
    ensurePolicyHome({ codexHome, projectRoot })
    const result = syncRunEventAssistance({
      codexHome,
      projectRoot,
      projectKey,
      runId,
      before,
      after,
      event,
      id,
      metadata,
    })
    const accepted = result?.accepted?.[0] ?? result
    return {
      enabled: true,
      recorded: result?.recorded ?? Boolean(accepted && accepted.replayed === false),
      replayed: result?.replayed ?? Boolean(accepted?.replayed),
    }
  } catch (error) {
    return {
      enabled: true,
      recorded: false,
      replayed: false,
      warning: error?.code ?? 'ASSISTANCE_RECORD_FAILED',
    }
  }
}

export function isAssistanceReason(value) {
  return ASSISTANCE_REASONS.includes(value)
}

export { assistanceRunState, planDelivery }

