// Comandi di continuità per la CLI centrale (UX-08/UX-12). Le funzioni di
// dominio restano in continuity-cli.mjs; qui si compongono solo argomenti,
// contesto progetto e revisioni derivate dallo stato risolto.

import {
  continuityConfigVersion,
  policyConstraintsFromStatus,
} from './continuity.mjs'
import {
  claimContinuityResumeAdapter,
  closeContinuitySegmentAdapter,
  continuityAdapterStatus,
  createContinuityAdapter,
  expireContinuityAdapter,
  openContinuitySegmentAdapter,
  prepareContinuityAdapter,
  previewContinuityResumeAdapter,
  readContinuitySnapshotAdapter,
  reconcileContinuityResumeAdapter,
  resolveContinuityPreferenceAdapter,
  revokeContinuityCodeAdapter,
  revokeContinuityPreferenceAdapter,
  setContinuityPreferenceAdapter,
  stopContinuityAdapter,
  suspendContinuityAdapter,
} from './continuity-cli.mjs'
import { extractChatFlags } from './integration-identity.mjs'
import { ensurePolicyHome } from './integration.mjs'

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

export const CONTINUITY_HELP = [
  'Uso: continuity status',
  '     continuity create --input=JSON',
  '     continuity suspend --input=JSON',
  '     continuity prepare SNAPSHOT_ID [--expires-at=ISO] [--resume-code=CODICE]',
  '     continuity preview CODE --chat-ref=REF [--recipient=REF] [--chat-provider=P --chat-model=M --chat-effort=E] [--resource-revision=REV]',
  '     continuity claim CODE --chat-ref=REF [--recipient=REF] [--chat-provider=P --chat-model=M --chat-effort=E] [--event-id=ID] [--resource-revision=REV]',
  '     continuity reconcile SNAPSHOT_ID --input=JSON [--resource-revision=REV]',
  '     continuity preference set --mode=activity|session|permanent --route=JSON [--chat-ref=REF] [--activity=REF] [--expires-at=ISO] [--preference-id=ID]',
  '     continuity preference resolve [--chat-ref=REF] [--activity=REF] [--no-persist] [--activity-ended]',
  '     continuity preference revoke --preference-id=ID',
  '     continuity segment open --route=JSON [--snapshot-id=ID] [--chat-ref=REF] [--segment-id=ID]',
  '     continuity segment close SEGMENT_ID [--tokens=N] [--cost=JSON] [--outcome=ESITO]',
  '     continuity read SNAPSHOT_ID | stop SNAPSHOT_ID [--reason=TESTO] | expire | revoke-code CODE',
  'Lo stato di continuità vive in CODEX_HOME, fuori dal progetto.',
].join('\n')

function parseOptions(tokens, { values = [], booleans = [] } = {}) {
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
      if (eq !== -1) throw fail('CONTINUITY_INVALID_FIELD', `Opzione booleana non valida: --${name}`)
      if (Object.hasOwn(flags, name)) throw fail('CONTINUITY_INVALID_FIELD', `Opzione ripetuta: --${name}`)
      flags[name] = true
      continue
    }
    if (!valueSet.has(name)) {
      throw fail('CONTINUITY_INVALID_FIELD', `Opzione continuità sconosciuta: --${name}`)
    }
    if (Object.hasOwn(flags, name)) {
      throw fail('CONTINUITY_INVALID_FIELD', `Opzione ripetuta: --${name}`)
    }
    const value = eq === -1 ? null : token.slice(eq + 1)
    if (value === null || value === '') {
      throw fail('CONTINUITY_INVALID_FIELD', `Valore mancante per --${name}`)
    }
    flags[name] = value
  }
  return { flags, positional }
}

function parseJson(raw, label, expected = 'object') {
  if (typeof raw !== 'string') {
    throw fail('CONTINUITY_INVALID_FIELD', `${label}: JSON obbligatorio`)
  }
  let value
  try {
    value = JSON.parse(raw)
  } catch {
    throw fail('CONTINUITY_INVALID_FIELD', `${label}: JSON non valido`)
  }
  if (expected === 'object'
      && (!value || typeof value !== 'object' || Array.isArray(value))) {
    throw fail('CONTINUITY_INVALID_FIELD', `${label}: oggetto JSON richiesto`)
  }
  return value
}

function baseContext(ctx) {
  return {
    codexHome: ctx.codexHome,
    projectRoot: ctx.projectRoot,
    projectKey: ctx.projectKey,
  }
}

// start.mjs e la CLI devono derivare le stesse revisioni dallo stesso oggetto
// di stato risolto (summary di `status`), non dalla configurazione grezza.
function revisionFields(ctx, input = {}) {
  const status = ctx.status ?? {}
  const configVersion = continuityConfigVersion(status)
  const policyConstraints = policyConstraintsFromStatus(status)
  return {
    ...input,
    ...(input.configVersion === undefined ? { configVersion } : {}),
    ...(input.policyConstraints === undefined ? { policyConstraints } : {}),
  }
}

function optionalNow(flags) {
  return flags.now === undefined ? {} : { now: flags.now }
}

function observedFromFlags(flags) {
  const args = []
  if (flags['chat-provider'] !== undefined) args.push(`--chat-provider=${flags['chat-provider']}`)
  if (flags['chat-model'] !== undefined) args.push(`--chat-model=${flags['chat-model']}`)
  if (flags['chat-effort'] !== undefined) args.push(`--chat-effort=${flags['chat-effort']}`)
  const parsed = extractChatFlags(args)
  return parsed.hasObservation ? { observed: parsed.observed } : {}
}

export function runContinuityCli(args = [], ctx = {}) {
  if (!ctx.codexHome) {
    throw fail('CONTINUITY_CONTEXT_REQUIRED', 'codexHome obbligatorio')
  }
  const [action = 'status', ...rawRest] = args.filter(item => !['--sensitive', '-s'].includes(item))
  const rest = rawRest
  if (['help', '--help', '-h'].includes(action)) return CONTINUITY_HELP
  const base = baseContext(ctx)
  const readOnly = ['status', 'preview', 'read'].includes(action)
    || (action === 'preference' && rest[0] === 'resolve' && rest.includes('--no-persist'))
  if (!readOnly) {
    ensurePolicyHome({ codexHome: ctx.codexHome, projectRoot: ctx.projectRoot ?? null })
  }
  if (action === 'status') {
    if (rest.length) throw fail('CONTINUITY_INVALID_FIELD', 'Usare continuity status')
    return continuityAdapterStatus(base)
  }
  if (action === 'create' || action === 'suspend') {
    const { flags, positional } = parseOptions(rest, {
      values: ['input', 'draft', 'expires-at', 'resource-revision', 'snapshot-id', 'now'],
    })
    if (positional.length) throw fail('CONTINUITY_INVALID_FIELD', `Usare continuity ${action} --input=JSON`)
    const payload = flags.input !== undefined
      ? parseJson(flags.input, 'input')
      : flags.draft !== undefined
        ? { draft: parseJson(flags.draft, 'draft') }
        : null
    if (!payload) throw fail('CONTINUITY_INVALID_FIELD', 'Indicare --input=JSON o --draft=JSON')
    if (flags['expires-at'] !== undefined) payload.expiresAt = flags['expires-at']
    if (flags['resource-revision'] !== undefined) payload.resourceRevision = flags['resource-revision']
    if (flags['snapshot-id'] !== undefined) payload.snapshotId = flags['snapshot-id']
    const input = revisionFields(ctx, { ...payload, ...optionalNow(flags) })
    return action === 'create'
      ? createContinuityAdapter(base, input)
      : suspendContinuityAdapter(base, input)
  }
  if (action === 'prepare') {
    const { flags, positional } = parseOptions(rest, {
      values: ['expires-at', 'resume-code', 'now'],
    })
    if (positional.length !== 1) {
      throw fail('CONTINUITY_INVALID_FIELD', 'Usare continuity prepare SNAPSHOT_ID')
    }
    return prepareContinuityAdapter(base, revisionFields(ctx, {
      snapshotId: positional[0],
      ...(flags['expires-at'] !== undefined ? { expiresAt: flags['expires-at'] } : {}),
      ...(flags['resume-code'] !== undefined ? { resumeCode: flags['resume-code'] } : {}),
      ...optionalNow(flags),
    }))
  }
  if (action === 'preview' || action === 'claim') {
    const { flags, positional } = parseOptions(rest, {
      values: ['chat-ref', 'recipient', 'chat-provider', 'chat-model', 'chat-effort',
        'event-id', 'resource-revision', 'now'],
    })
    if (positional.length !== 1) {
      throw fail('CONTINUITY_INVALID_FIELD', `Usare continuity ${action} CODE`)
    }
    if (!flags['chat-ref']) {
      throw fail('CONTINUITY_MISSING_FIELD', 'Indicare --chat-ref=REF')
    }
    const input = revisionFields(ctx, {
      code: positional[0],
      projectKey: ctx.projectKey,
      chatRef: flags['chat-ref'],
      ...(flags.recipient !== undefined ? { recipientRef: flags.recipient } : {}),
      ...observedFromFlags(flags),
      ...(flags['event-id'] !== undefined ? { eventId: flags['event-id'] } : {}),
      ...(flags['resource-revision'] !== undefined
        ? { resourceRevision: flags['resource-revision'] } : {}),
      ...optionalNow(flags),
    })
    return action === 'preview'
      ? previewContinuityResumeAdapter(base, input)
      : claimContinuityResumeAdapter(base, input)
  }
  if (action === 'reconcile') {
    const { flags, positional } = parseOptions(rest, {
      values: ['input', 'resource-revision', 'now'],
    })
    if (positional.length !== 1) {
      throw fail('CONTINUITY_INVALID_FIELD', 'Usare continuity reconcile SNAPSHOT_ID --input=JSON')
    }
    const payload = flags.input === undefined ? {} : parseJson(flags.input, 'input')
    return reconcileContinuityResumeAdapter(base, revisionFields(ctx, {
      ...payload,
      snapshotId: positional[0],
      ...(flags['resource-revision'] !== undefined
        ? { resourceRevision: flags['resource-revision'] } : {}),
      ...optionalNow(flags),
    }))
  }
  if (action === 'preference') {
    const [sub = 'resolve', ...tokens] = rest
    if (sub === 'set') {
      const { flags, positional } = parseOptions(tokens, {
        values: ['mode', 'route', 'chat-ref', 'activity', 'expires-at', 'preference-id', 'now'],
      })
      if (positional.length) throw fail('CONTINUITY_INVALID_FIELD', 'Usare continuity preference set --mode=... --route=JSON')
      if (flags.mode === undefined || flags.route === undefined) {
        throw fail('CONTINUITY_MISSING_FIELD', 'Indicare --mode e --route=JSON')
      }
      return setContinuityPreferenceAdapter(base, {
        mode: flags.mode,
        route: parseJson(flags.route, 'route'),
        projectKey: ctx.projectKey,
        ...(flags['chat-ref'] !== undefined ? { chatRef: flags['chat-ref'] } : {}),
        ...(flags.activity !== undefined ? { activityRef: flags.activity } : {}),
        ...(flags['expires-at'] !== undefined ? { expiresAt: flags['expires-at'] } : {}),
        ...(flags['preference-id'] !== undefined ? { preferenceId: flags['preference-id'] } : {}),
        ...optionalNow(flags),
      })
    }
    if (sub === 'resolve') {
      const { flags, positional } = parseOptions(tokens, {
        values: ['chat-ref', 'activity', 'now'],
        booleans: ['activity-ended', 'no-persist'],
      })
      if (positional.length) throw fail('CONTINUITY_INVALID_FIELD', 'Usare continuity preference resolve')
      return resolveContinuityPreferenceAdapter(base, {
        projectKey: ctx.projectKey,
        ...(flags['chat-ref'] !== undefined ? { chatRef: flags['chat-ref'] } : {}),
        ...(flags.activity !== undefined ? { activityRef: flags.activity } : {}),
        activityEnded: flags['activity-ended'] === true,
        persist: flags['no-persist'] !== true,
        ...optionalNow(flags),
      })
    }
    if (sub === 'revoke') {
      const { flags, positional } = parseOptions(tokens, { values: ['preference-id', 'now'] })
      if (positional.length || !flags['preference-id']) {
        throw fail('CONTINUITY_MISSING_FIELD', 'Usare continuity preference revoke --preference-id=ID')
      }
      return revokeContinuityPreferenceAdapter(base, {
        preferenceId: flags['preference-id'],
        ...optionalNow(flags),
      })
    }
    throw fail('CONTINUITY_INVALID_FIELD', 'Usare continuity preference set|resolve|revoke')
  }
  if (action === 'segment') {
    const [sub, ...tokens] = rest
    if (sub === 'open') {
      const { flags, positional } = parseOptions(tokens, {
        values: ['route', 'snapshot-id', 'chat-ref', 'segment-id', 'now'],
      })
      if (positional.length || flags.route === undefined) {
        throw fail('CONTINUITY_MISSING_FIELD', 'Usare continuity segment open --route=JSON')
      }
      return openContinuitySegmentAdapter(base, {
        projectKey: ctx.projectKey,
        route: parseJson(flags.route, 'route'),
        ...(flags['snapshot-id'] !== undefined ? { snapshotId: flags['snapshot-id'] } : {}),
        ...(flags['chat-ref'] !== undefined ? { chatRef: flags['chat-ref'] } : {}),
        ...(flags['segment-id'] !== undefined ? { segmentId: flags['segment-id'] } : {}),
        ...optionalNow(flags),
      })
    }
    if (sub === 'close') {
      const { flags, positional } = parseOptions(tokens, {
        values: ['tokens', 'cost', 'outcome', 'now'],
      })
      if (positional.length !== 1) {
        throw fail('CONTINUITY_INVALID_FIELD', 'Usare continuity segment close SEGMENT_ID')
      }
      if (flags.tokens !== undefined && !/^\d+$/.test(flags.tokens)) {
        throw fail('CONTINUITY_INVALID_FIELD', 'tokens deve essere un intero non negativo')
      }
      return closeContinuitySegmentAdapter(base, {
        segmentId: positional[0],
        ...(flags.tokens !== undefined ? { tokens: Number(flags.tokens) } : {}),
        ...(flags.cost !== undefined ? { cost: parseJson(flags.cost, 'cost') } : {}),
        ...(flags.outcome !== undefined ? { outcome: flags.outcome } : {}),
        ...optionalNow(flags),
      })
    }
    throw fail('CONTINUITY_INVALID_FIELD', 'Usare continuity segment open|close')
  }
  if (action === 'read' || action === 'stop') {
    const { flags, positional } = parseOptions(rest, { values: ['reason', 'now'] })
    if (positional.length !== 1) {
      throw fail('CONTINUITY_INVALID_FIELD', `Usare continuity ${action} SNAPSHOT_ID`)
    }
    if (action === 'read') {
      if (flags.reason !== undefined || flags.now !== undefined) {
        throw fail('CONTINUITY_INVALID_FIELD', 'Usare continuity read SNAPSHOT_ID')
      }
      return readContinuitySnapshotAdapter(base, { snapshotId: positional[0] })
    }
    return stopContinuityAdapter(base, {
      snapshotId: positional[0],
      ...(flags.reason !== undefined ? { reason: flags.reason } : {}),
      ...optionalNow(flags),
    })
  }
  if (action === 'expire') {
    const { flags, positional } = parseOptions(rest, { values: ['now'] })
    if (positional.length) throw fail('CONTINUITY_INVALID_FIELD', 'Usare continuity expire')
    return expireContinuityAdapter(base, optionalNow(flags))
  }
  if (action === 'revoke-code') {
    const { flags, positional } = parseOptions(rest, { values: ['now'] })
    if (positional.length !== 1) {
      throw fail('CONTINUITY_INVALID_FIELD', 'Usare continuity revoke-code CODE')
    }
    return revokeContinuityCodeAdapter(base, {
      code: positional[0],
      ...optionalNow(flags),
    })
  }
  throw fail('CONTINUITY_INVALID_FIELD', 'Comando continuità sconosciuto. Usare continuity --help')
}

