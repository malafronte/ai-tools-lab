// Integrazione centrale UX-12 per policy, trust e supervisione effettiva.
// Conserva le API storiche della CLI e riusa gli adattatori UX-03, così CLI,
// hook, Smart e review condividono la stessa valutazione.

import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { isAbsolute, join, relative, resolve } from 'node:path'

import { enginePolicyInput } from '../engine.mjs'
import { explainPolicy } from './policy.mjs'
import {
  legacyTrustStatus,
  loadPolicyStore,
  migrateLegacyTrust,
  policyTrustFromStore,
  updatePolicyState,
} from './policy-store.mjs'
import {
  addPolicyDecisionAdapter,
  policySummaryFromView,
  renderTrustStatus,
  revokePolicyAdapter,
  trustPolicyCommand,
  trustStatusReport as policyTrustStatusReport,
} from './policy-cli.mjs'

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

function nearestRealPath(target) {
  let current = resolve(target)
  const suffix = []
  while (!fs.existsSync(current)) {
    const parent = resolve(current, '..')
    if (parent === current) return resolve(target)
    suffix.unshift(relative(parent, current))
    current = parent
  }
  return join(fs.realpathSync(current), ...suffix)
}

function isInside(parent, child) {
  const rel = relative(parent, child)
  return rel === '' || (!isAbsolute(rel) && !/^\.\.(?:[\\/]|$)/.test(rel))
}

export function codexHomeInsideProject(codexHome, projectRoot) {
  if (!projectRoot) return false
  return isInside(nearestRealPath(projectRoot), nearestRealPath(codexHome))
}

// Crea solo la radice CODEX_HOME, come faceva l'archivio storico, perché gli
// store UX-03/06/07/08 creano poi i propri figli senza `recursive`.
export function ensurePolicyHome({ codexHome, projectRoot = null } = {}) {
  if (typeof codexHome !== 'string' || !codexHome) return false
  const home = resolve(codexHome)
  if (projectRoot && codexHomeInsideProject(home, projectRoot)) return false
  const stat = fs.lstatSync(home, { throwIfNoEntry: false })
  if (stat?.isSymbolicLink()) {
    throw fail('POLICY_UNSAFE_PATH', 'Percorso policy collegato non consentito')
  }
  if (stat && !stat.isDirectory()) {
    throw fail('POLICY_UNSAFE_PATH', 'La directory policy non è una cartella')
  }
  if (!stat) fs.mkdirSync(home, { recursive: true, mode: 0o700 })
  return true
}

function legacyProjectId(projectRoot) {
  const root = fs.existsSync(projectRoot)
    ? fs.realpathSync(projectRoot) : resolve(projectRoot)
  return createHash('sha256')
    .update(JSON.stringify(root, null, 2) + '\n').digest('hex')
}

function legacyMigrationNeeded({ codexHome, projectKey, projectRoot }) {
  const legacyDir = join(codexHome, 'orchestrator', 'sensitive-trust')
  const storeBase = join(codexHome, 'orchestrator', 'ux-policy', 'v1')
  const globalNeeded = fs.existsSync(join(legacyDir, 'global.json'))
    && !fs.existsSync(join(storeBase, 'global.json'))
  const projectNeeded = Boolean(projectKey)
    && fs.existsSync(join(legacyDir, `${legacyProjectId(projectRoot)}.json`))
    && !fs.existsSync(join(storeBase, 'projects', `${projectKey}.json`))
  return globalNeeded || projectNeeded
}

// Legge lo stato policy effettivo. La migrazione legacy avviene solo quando
// esiste un archivio storico non ancora convertito e CODEX_HOME è fuori dal
// progetto, per non riscrivere la sorgente durante una normale lettura.
export function readEffectivePolicy({
  codexHome, projectKey = null, projectRoot = null, now, migrate = true,
} = {}) {
  if (typeof codexHome !== 'string' || !codexHome) {
    throw fail('POLICY_CONTEXT_REQUIRED', 'codexHome obbligatorio')
  }
  const home = resolve(codexHome)
  const inside = projectRoot ? codexHomeInsideProject(home, projectRoot) : false
  let migration = { migrated: false, global: false, project: false }
  if (migrate && !inside && projectRoot
      && legacyMigrationNeeded({ codexHome: home, projectKey, projectRoot })) {
    try {
      migration = migrateLegacyTrust({
        codexHome: home,
        projectKey,
        projectRoot,
        now: now ?? new Date().toISOString(),
      })
    } catch (error) {
      // Una lettura concorrente non deve impedire di usare lo stato già
      // pubblicato: la migrazione verrà ritentata al prossimo accesso.
      if (error?.code !== 'POLICY_BUSY') throw error
    }
  }
  const view = loadPolicyStore({
    codexHome: home,
    projectKey,
    projectRoot: inside ? null : projectRoot,
  })
  return {
    view,
    config: {
      projectKey: projectKey ?? null,
      policy: policyTrustFromStore(view),
    },
    trust: legacyTrustStatus(view),
    summary: policySummaryFromView(view),
    migration,
    homeInsideProject: inside,
  }
}

export function policyConsent(policyRead, controls = {}, { sensitive = false } = {}) {
  const base = controls && typeof controls === 'object' ? { ...controls } : {}
  return {
    ...base,
    sensitive: sensitive === true || base.sensitive === true,
    ...(policyRead?.config ?? {}),
  }
}

export function readTrustStatus({ codexHome, projectKey, projectRoot }) {
  const inside = codexHomeInsideProject(codexHome, projectRoot)
  if (inside) {
    return legacyTrustStatus(loadPolicyStore({
      codexHome,
      projectKey,
      projectRoot: null,
    }))
  }
  return readEffectivePolicy({ codexHome, projectKey, projectRoot }).trust
}

// Mantiene `trust status|global|project set|reset` compatibile con la forma
// storica, ma scrive nell'archivio policy v1 controllato dall'utente.
// V3-16: `trust status` usa il report badge v3 (`trustStatusReport`) e
// preserva i campi storici `global`, `project`, `source` ed `effective`.
export function trustCommandAdapter(args = [], {
  codexHome, projectKey, projectRoot, now,
} = {}) {
  const inside = codexHomeInsideProject(codexHome, projectRoot)
  const reading = !args.length || (args.length === 1 && args[0] === 'status')
  const writing = ['allow', 'deny'].includes(args[0])
    || (args.length >= 2 && ['global', 'project'].includes(args[0])
      && ['set', 'reset'].includes(args[1]))
  if (inside) {
    if (writing) {
      throw fail('POLICY_HOME_INSIDE_PROJECT',
        'Tenere CODEX_HOME fuori dal progetto per i consensi')
    }
    if (reading) return trustStatusReport({ codexHome, projectKey, projectRoot })
    const readOnly = args.length === 1 && args[0] === 'migrate'
    if (!readOnly) {
      throw fail('POLICY_INVALID_ARGUMENTS',
        'Usare trust status|migrate, trust global|project set openai,azienda oppure trust global|project reset')
    }
    return legacyTrustStatus(loadPolicyStore({
      codexHome,
      projectKey,
      projectRoot: null,
    }))
  }
  if (reading) {
    // La migrazione legacy in lettura resta identica al comando storico;
    // il riepilogo restituito è quello badge v3, con i campi storici.
    trustPolicyCommand(['status'], {
      codexHome,
      projectKey,
      projectRoot,
      ...(now ? { now } : {}),
    })
    return trustStatusReport({ codexHome, projectKey, projectRoot })
  }
  try {
    if (writing || args[0] === 'migrate') {
      ensurePolicyHome({ codexHome, projectRoot })
    }
    return trustPolicyCommand(args, {
      codexHome,
      projectKey,
      projectRoot,
      ...(now ? { now } : {}),
    })
  } catch (error) {
    if (error?.code === 'POLICY_HOME_INSIDE_PROJECT') {
      throw fail('POLICY_HOME_INSIDE_PROJECT',
        'Tenere CODEX_HOME fuori dal progetto per i consensi')
    }
    throw error
  }
}

function parseObjectJson(raw, label) {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw fail('POLICY_INVALID_ARGUMENTS', `${label}: JSON obbligatorio`)
  }
  let value
  try {
    value = JSON.parse(raw)
  } catch {
    throw fail('POLICY_INVALID_FIELD', `${label}: JSON non valido`)
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw fail('POLICY_INVALID_FIELD', `${label}: oggetto JSON richiesto`)
  }
  return value
}

function scopeOf(value) {
  if (!['global', 'project'].includes(value)) {
    throw fail('POLICY_INVALID_ARGUMENTS', 'Indicare global o project')
  }
  return value
}

export const POLICY_HELP = [
  'Uso: policy status',
  '     policy allow global|project JSON',
  '     policy deny global|project JSON',
  '     policy revoke global|project JSON',
  'Le decisioni allow/deny/revoke sono salvate in CODEX_HOME fuori dal progetto.',
  'Per allow indicare kind: sensitive-data, supervisor-context o model-role.',
  'Esempio: policy allow project {"kind":"supervisor-context","model":"opencode-go/deepseek-v4.1-flash","role":"supervisor","contextApproved":true}',
  'Esempio: policy revoke global {"provider":"deepseek"}',
].join('\n')

export function policyCommand(args = [], {
  codexHome, projectKey, projectRoot, now,
} = {}) {
  const [action, rawScope, rawPayload] = args
  if (!action || action === 'status') {
    if (args.length > 1) {
      throw fail('POLICY_INVALID_ARGUMENTS', 'Usare policy status')
    }
    const read = readEffectivePolicy({
      codexHome, projectKey, projectRoot, now, migrate: true,
    })
    return { schemaVersion: 1, ...read.summary, trust: read.trust }
  }
  if (['help', '--help', '-h'].includes(action)) return POLICY_HELP
  if (!['allow', 'deny', 'revoke'].includes(action)) {
    throw fail('POLICY_INVALID_ARGUMENTS',
      'Usare policy status|allow|deny|revoke')
  }
  if (args.length !== 3) {
    throw fail('POLICY_INVALID_ARGUMENTS',
      `Usare policy ${action} global|project JSON`)
  }
  const scope = scopeOf(rawScope)
  if (codexHomeInsideProject(codexHome, projectRoot)) {
    throw fail('POLICY_HOME_INSIDE_PROJECT',
      'Tenere l’archivio policy in CODEX_HOME, fuori dal progetto')
  }
  ensurePolicyHome({ codexHome, projectRoot })
  const ctx = {
    codexHome,
    projectKey,
    projectRoot,
    ...(now ? { now } : {}),
  }
  if (action === 'revoke') {
    const target = parseObjectJson(rawPayload, 'revoca policy')
    const result = revokePolicyAdapter(ctx, scope, target, { now })
    return {
      schemaVersion: 1,
      operation: 'revoke',
      replayed: result.replayed,
      event: result.event,
      revocationCount: result.revocationCount,
    }
  }
  const input = parseObjectJson(rawPayload, 'decisione policy')
  const decision = { ...input, effect: action }
  if (action === 'allow' && decision.kind === undefined) {
    throw fail('POLICY_INVALID_FIELD',
      'Indicare kind: sensitive-data, supervisor-context o model-role')
  }
  if (scope === 'project' && decision.projectKey === undefined) {
    decision.projectKey = projectKey
  }
  if (action === 'allow' && decision.kind === 'supervisor-context'
      && decision.contextApproved !== true) {
    throw fail('POLICY_INVALID_FIELD',
      'Il consenso al supervisore esterno richiede contextApproved: true')
  }
  const result = addPolicyDecisionAdapter(ctx, scope, decision, { now })
  return {
    schemaVersion: 1,
    operation: action,
    replayed: result.replayed,
    revision: result.state.revision,
    decisions: result.state.decisions.length,
  }
}

// `setup reset project` rimuove il consenso al supervisore del progetto, come
// faceva il vecchio session-controls. Restano intatte revoche e decisioni che
// non siano un consenso al contesto.
export function clearProjectSupervisorConsents({
  codexHome, projectKey, projectRoot, now,
} = {}) {
  if (!codexHome || !projectKey) return { cleared: 0 }
  if (codexHomeInsideProject(codexHome, projectRoot)) {
    return { cleared: 0, skipped: true }
  }
  const view = loadPolicyStore({ codexHome, projectKey, projectRoot })
  const decisions = view.project?.decisions ?? []
  const count = decisions.filter(item =>
    item.effect === 'allow' && item.kind === 'supervisor-context').length
  if (!count) return { cleared: 0 }
  ensurePolicyHome({ codexHome, projectRoot })
  updatePolicyState({
    codexHome,
    projectKey,
    projectRoot,
    scope: 'project',
    now: now ?? new Date().toISOString(),
    mutate: (state) => {
      state.decisions = state.decisions.filter(item =>
        !(item.effect === 'allow' && item.kind === 'supervisor-context'))
      return state
    },
  })
  return { cleared: count }
}

export function supervisorRoute(c) {
  const supervisor = c?.profiles?.[c?.profile]?.supervisor
  if (!supervisor || typeof supervisor.model !== 'string' || !supervisor.model) {
    return null
  }
  const slash = supervisor.model.indexOf('/')
  return {
    provider: slash === -1 ? 'openai' : supervisor.model.slice(0, slash),
    model: slash === -1 ? supervisor.model : supervisor.model.slice(slash + 1),
    effort: typeof supervisor.effort === 'string' ? supervisor.effort : null,
  }
}

export function modelIdOfRoute(route) {
  if (!route || !route.provider || !route.model) return null
  return route.provider === 'openai' ? route.model : `${route.provider}/${route.model}`
}

// Valuta la supervisione effettivamente osservata. La policy del supervisore
// viene applicata alla rotta effettiva, non a quella salvata nel preset.
export function evaluateSupervisorIdentity(c, identityInfo) {
  const effectiveComplete = identityInfo?.status !== 'unknown'
    && identityInfo?.effective?.provider
    && identityInfo?.effective?.model
    && identityInfo?.effective?.effort
  const route = effectiveComplete
    ? {
        provider: identityInfo.effective.provider,
        model: identityInfo.effective.model,
        effort: identityInfo.effective.effort,
      }
    : identityInfo?.expected ?? supervisorRoute(c)
  const model = modelIdOfRoute(route)
  if (!model) {
    return { allowed: false, reason: 'POLICY_DENIED', detail: 'supervisor_missing', model: null }
  }
  const risk = Number.isInteger(c?.maxExternalRisk) ? c.maxExternalRisk : 0
  const base = enginePolicyInput(c, { model, role: 'supervisor', risk })
  if (identityInfo?.status === 'unknown' && c?.mode !== 'openai-only') {
    return {
      allowed: false,
      reason: 'IDENTITY_REQUIRED',
      detail: 'identity_proof_missing',
      model,
    }
  }
  const evaluated = explainPolicy(base)
  return {
    allowed: evaluated.allowed,
    reason: evaluated.reason,
    detail: evaluated.detail,
    model,
  }
}

export function supervisorPolicyMessage(policy) {
  if (!policy || policy.allowed) return null
  if (policy.reason === 'IDENTITY_REQUIRED') {
    return 'Identità della chat non verificata: bloccare deleghe e condivisioni che richiedono fiducia verificata.'
  }
  if (policy.detail === 'supervisor_consent_missing' || policy.detail === 'supervisor_mode_explicit_required') {
    return 'Supervisore esterno non autorizzato per questo progetto: serve un consenso esplicito al contesto.'
  }
  return 'Policy: supervisore non autorizzato per questo ruolo o rischio.'
}

// Preset in evidenza nel setup. La lista vive qui, non nei JSON: i preset
// restano così compatibili con lo schema validato e non introducono chiavi
// nuove. `external-only` è il nome logico del preset `external-only-go`.
export const FEATURED_PRESETS = Object.freeze([
  'openai-only',
  'daily',
  'flash-first',
  'external-only',
])

const FEATURED_PRESET_META = Object.freeze({
  'openai-only': Object.freeze({ preset: 'openai-only', mode: 'openai-only', label: 'Solo OpenAI' }),
  daily: Object.freeze({ preset: 'daily', mode: 'hybrid', label: 'Daily' }),
  'flash-first': Object.freeze({ preset: 'flash-first', mode: 'hybrid', label: 'Flash First' }),
  'external-only': Object.freeze({ preset: 'external-only-go', mode: 'external-only', label: 'External Only' }),
})

export function featuredPresets() {
  return FEATURED_PRESETS.map(name => ({ name, ...FEATURED_PRESET_META[name] }))
}

export function isFeaturedPreset(value) {
  if (typeof value !== 'string' || !value) return false
  const name = value.endsWith('.json') ? value.slice(0, -5) : value
  return FEATURED_PRESETS.includes(name)
    || FEATURED_PRESETS.some(featured => FEATURED_PRESET_META[featured].preset === name)
}

// Riepilogo leggibile di `trust status`, con i badge del contratto v3 e i
// campi storici (`global`, `project`, `source`, `effective`) preservati per
// retrocompatibilità. Legge solo l'archivio policy v1 fuori dal progetto:
// nessuna fiducia dal repository.
export function trustStatusReport({
  codexHome, projectKey = null, projectRoot = null,
} = {}) {
  if (typeof codexHome !== 'string' || !codexHome) {
    throw fail('POLICY_CONTEXT_REQUIRED', 'codexHome obbligatorio')
  }
  const view = loadPolicyStore({
    codexHome,
    projectKey,
    projectRoot: codexHomeInsideProject(codexHome, projectRoot) ? null : projectRoot,
  })
  const report = policyTrustStatusReport(view)
  const legacy = legacyTrustStatus(view)
  return {
    ...report,
    text: renderTrustStatus(report),
    global: legacy.global,
    project: legacy.project,
    source: legacy.source,
    effective: legacy.effective,
  }
}

