// Ticket V3-07 — Vista live "Lavoro in corso" (proiezione in sola lettura).
//
// Fonti, tutte lette senza mai scrivere o modificare nulla:
// - `.orchestrator/plans/*.json` e `*.state.json` (piano attivo, macro-fasi,
//   ticket, dipendenze, stati e blocchi);
// - `.orchestrator/runs/*.json` + `*.events.jsonl` (worker invocati, modello,
//   effort, fase, stato e richieste `HELP Hn` pendenti);
// - campagne `review-loop` sotto `<codexHome>/orchestrator/review-loops/`;
// - `.orchestrator/worktrees-state.json` (worktree paralleli e loro stato);
// - segmenti di supervisione `ux/continuity` sotto
//   `<codexHome>/orchestrator/ux-continuity/v1/state.json` (modello Root e
//   chiusura temporanea Flash).
//
// Privacy rigorosa (A32): lo snapshot proietta esclusivamente conteggi,
// identificativi, ruoli, modelli, effort, stati e date. Non vengono mai letti
// o esposti prompt, contenuti di file, trascrizioni, credenziali o segreti;
// i dettagli testuali dei blocchi e dei difetti restano fuori dalla
// proiezione e gli identificativi di thread worker sono pseudonimizzati.

import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { basename, join, resolve } from 'node:path'

import { classifyTurnRole, normalizeTurnStatus, computeOrchestrationEfficiency } from './economics.mjs'

export const LIVE_SNAPSHOT_SCHEMA_VERSION = 1
export const LIVE_SNAPSHOT_KIND = 'cxo-analytics-live-snapshot'
export const LIVE_DEFAULT_STALE_AFTER_MS = 5 * 60 * 1000
export const LIVE_EMPTY_HINT = 'Nessun lavoro attivo'
export const LIVE_CONNECTION_LABELS = Object.freeze({
  live: 'Live',
  stale: 'Stale',
  idle: LIVE_EMPTY_HINT,
})
export const LIVE_STATES = Object.freeze(['live', 'stale', 'idle'])
export const LIVE_REVIEW_TERMINAL_STATES = Object.freeze(['accepted', 'cancelled', 'incomplete'])
export const LIVE_WORKTREE_STATUSES = Object.freeze([
  'active', 'ready', 'merged', 'merge_conflict', 'orphaned', 'cleaned',
])
export const LIVE_DEFAULT_BLOCKING_SEVERITIES = Object.freeze(['P0', 'P1'])
export const LIVE_PRIVACY_NOTE = 'Sola proiezione: nessun prompt, contenuto di file, trascrizione, credenziale o segreto.'

// Chiavi vietate in qualsiasi livello dello snapshot: verifica strutturale di
// privacy riutilizzabile dall'API e dalla suite. I conteggi (`tokens`) e i
// costi restano leciti.
export const LIVE_FORBIDDEN_FIELD_KEYS = Object.freeze([
  'prompt', 'prompts', 'message', 'messages', 'transcript', 'transcripts',
  'content', 'contents', 'filecontent', 'snippet', 'snippets', 'diff', 'diffs',
  'stdout', 'stderr', 'body', 'credential', 'credentials', 'secret', 'secrets',
  'password', 'apikey', 'api_key', 'authorization', 'auth', 'env', 'envvars',
])

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/
const MAX_JSON_BYTES = 4 * 1024 * 1024
const MAX_EVENTS_BYTES = 16 * 1024 * 1024

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function safeId(value) {
  return typeof value === 'string' && ID_PATTERN.test(value) ? value : null
}

// Testo di etichetta ridotto e ripulito: entra nella proiezione solo come
// descrizione breve, mai come contenuto (privacy e dimensione prevedibile).
function shortText(value, max = 120) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length === 0 ? null : trimmed.slice(0, max)
}

function sha256Hex(value) {
  return createHash('sha256').update(String(value)).digest('hex')
}

function shortRef(prefix, value) {
  if (typeof value !== 'string' || value.length === 0) return null
  return `${prefix}_${sha256Hex(value).slice(0, 12)}`
}

function readJsonSafe(file, maxBytes = MAX_JSON_BYTES) {
  try {
    const stat = fs.lstatSync(file, { throwIfNoEntry: false })
    if (!stat || !stat.isFile() || stat.isSymbolicLink() || stat.size > maxBytes) return null
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  } catch {
    return null
  }
}

function readEventsSafe(file, maxBytes = MAX_EVENTS_BYTES) {
  const events = []
  try {
    const stat = fs.lstatSync(file, { throwIfNoEntry: false })
    if (!stat || !stat.isFile() || stat.isSymbolicLink() || stat.size > maxBytes) return events
    const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const event = JSON.parse(trimmed)
        if (isPlainObject(event)) events.push(event)
      } catch {
        // Una riga corrotta non invalida il resto del registro.
      }
    }
  } catch {
    // Registro non leggibile: nessun evento, nessun errore propagato.
  }
  return events
}

function listDirectory(dir, { filesOnly = false } = {}) {
  try {
    const stat = fs.lstatSync(dir, { throwIfNoEntry: false })
    if (!stat || !stat.isDirectory() || stat.isSymbolicLink()) return []
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter(entry => !entry.name.startsWith('.'))
      .filter(entry => !entry.isSymbolicLink())
      .filter(entry => (filesOnly ? entry.isFile() : true))
      .map(entry => entry.name)
      .sort()
  } catch {
    return []
  }
}

function mtimeMsSafe(file) {
  try {
    const stat = fs.lstatSync(file, { throwIfNoEntry: false })
    return stat && stat.isFile() && !stat.isSymbolicLink() ? stat.mtimeMs : null
  } catch {
    return null
  }
}

function toIso(ms) {
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null
}

function parseTimeMs(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.getTime()
  if (typeof value === 'string' && value.length > 0) {
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}

function maxMs(values) {
  let max = null
  for (const value of values) {
    const ms = parseTimeMs(value)
    if (ms !== null && (max === null || ms > max)) max = ms
  }
  return max
}

function resolveNowMs(now) {
  const ms = parseTimeMs(now)
  return ms ?? Date.now()
}

function projectIdentities(projectRoot) {
  const identities = []
  const add = value => {
    if (typeof value !== 'string' || value.length === 0) return
    if (!identities.includes(value)) identities.push(value)
  }
  // Chiave delle campagne review-loop e dell'assistenza: sha256 del percorso
  // risolto (64 caratteri esadecimali).
  add(sha256Hex(resolve(projectRoot)))
  try {
    add(sha256Hex(fs.realpathSync(projectRoot)))
  } catch {
    // Percorso non risolvibile: resta la sola chiave calcolata.
  }
  // Chiave dei segmenti di continuità e del registro Smart.
  const realRoot = (() => {
    try {
      return fs.realpathSync(projectRoot)
    } catch {
      return projectRoot
    }
  })()
  add(`project_${sha256Hex(realRoot).slice(0, 32)}`)
  return identities
}

// ---------------------------------------------------------------------------
// Piani multi-ticket
// ---------------------------------------------------------------------------

const TERMINAL_TICKET_STATES = new Set(['completed', 'verified', 'failed'])
const OPEN_TICKET_STATES = new Set(['pending', 'running', 'blocked'])

function ticketCountsOf(tickets) {
  const counts = { total: 0, completed: 0, running: 0, blocked: 0, pending: 0, failed: 0, unknown: 0 }
  for (const ticket of tickets) {
    counts.total++
    if (ticket.status === 'verified' || ticket.status === 'completed') counts.completed++
    else if (ticket.status === 'running') counts.running++
    else if (ticket.status === 'blocked') counts.blocked++
    else if (ticket.status === 'pending') counts.pending++
    else if (ticket.status === 'failed') counts.failed++
    else counts.unknown++
  }
  return counts
}

function readPlanFile(projectRoot, planId) {
  const dir = join(projectRoot, '.orchestrator', 'plans')
  const planFile = join(dir, `${planId}.json`)
  const plan = readJsonSafe(planFile)
  if (!isPlainObject(plan) || safeId(plan.planId) !== planId) return null
  const definitions = []
  if (Array.isArray(plan.phases)) {
    for (const phase of plan.phases) {
      if (!isPlainObject(phase)) continue
      const phaseId = safeId(phase.phaseId)
      for (const ticket of Array.isArray(phase.tickets) ? phase.tickets : []) {
        if (!isPlainObject(ticket)) continue
        definitions.push({ ...ticket, phase: safeId(ticket.phaseId) ?? phaseId })
      }
    }
  } else if (Array.isArray(plan.tickets)) {
    for (const ticket of plan.tickets) {
      if (!isPlainObject(ticket)) continue
      definitions.push({ ...ticket, phase: safeId(ticket.phase ?? ticket.phaseId) })
    }
  }
  if (definitions.length === 0) return null

  const stateFile = join(dir, `${planId}.state.json`)
  const state = readJsonSafe(stateFile)
  const stateTickets = isPlainObject(state?.tickets) ? state.tickets : {}
  const tickets = definitions.map(definition => {
    const id = safeId(definition.ticketId)
    const status = typeof stateTickets[id] === 'string' ? stateTickets[id] : 'pending'
    return {
      id,
      title: shortText(definition.title, 160),
      phase: definition.phase ?? null,
      status,
      dependencies: (Array.isArray(definition.dependsOn) ? definition.dependsOn : [])
        .map(dep => safeId(dep)).filter(Boolean),
    }
  }).filter(ticket => ticket.id !== null)

  const blocks = (Array.isArray(state?.blocks) ? state.blocks : []).map(block => ({
    code: typeof block?.code === 'string' ? block.code.slice(0, 64) : null,
    ticketId: safeId(block?.ticketId),
  })).filter(block => block.code !== null)

  const counts = ticketCountsOf(tickets)
  const phaseIds = Array.isArray(plan.phases)
    ? plan.phases.map(phase => safeId(phase?.phaseId)).filter(Boolean)
    : [...new Set(tickets.map(ticket => ticket.phase).filter(Boolean))]
  const currentPhase = tickets.find(ticket => OPEN_TICKET_STATES.has(ticket.status))?.phase ?? phaseIds.at(-1) ?? null
  const mtime = mtimeMsSafe(stateFile) ?? mtimeMsSafe(planFile)

  return {
    planId,
    title: shortText(plan.title, 160),
    autonomyMode: typeof plan.autonomyMode === 'string' ? plan.autonomyMode : null,
    useWorktrees: typeof plan.useWorktrees === 'string' ? plan.useWorktrees : null,
    phases: phaseIds.map(phaseId => ({
      phaseId,
      tickets: tickets.filter(ticket => ticket.phase === phaseId).map(ticket => ticket.id),
    })),
    tickets,
    counts,
    blocks,
    currentPhase,
    terminal: tickets.every(ticket => TERMINAL_TICKET_STATES.has(ticket.status)),
    updatedAt: toIso(mtime),
    updatedAtMs: mtime,
  }
}

function readPlans(projectRoot) {
  const dir = join(projectRoot, '.orchestrator', 'plans')
  const plans = []
  for (const name of listDirectory(dir, { filesOnly: true })) {
    if (!name.endsWith('.json') || name.endsWith('.state.json')) continue
    const planId = safeId(name.slice(0, -'.json'.length))
    if (planId === null) continue
    const plan = readPlanFile(projectRoot, planId)
    if (plan) plans.push(plan)
  }
  plans.sort((a, b) => (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0) || a.planId.localeCompare(b.planId))
  const activePlan = plans.find(plan => !plan.terminal) ?? null
  const lastCompletedPlan = plans.find(plan => plan.terminal) ?? null
  return { plans, activePlan, lastCompletedPlan }
}

// ---------------------------------------------------------------------------
// Run e richieste HELP pendenti
// ---------------------------------------------------------------------------

function routeOf(run) {
  if (isPlainObject(run.current)) return run.current
  if (isPlainObject(run.route)) return run.route
  if (Array.isArray(run.routes) && run.routes.length > 0) {
    const attempt = Number.isInteger(run.attempt) && run.attempt > 0 ? run.attempt - 1 : 0
    const index = Math.min(Math.max(attempt, 0), run.routes.length - 1)
    return isPlainObject(run.routes[index]) ? run.routes[index] : null
  }
  return null
}

function runHelpState(run, events) {
  const pending = safeId(run?.pending)
  const helpIds = []
  let pendingHelp = pending
  let lastHelpEvent = null
  let lastWorkerThreadHash = null
  for (const event of events) {
    const eventName = typeof event.type === 'string' ? event.type : null
    if (typeof event.workerThreadHash === 'string' && event.workerThreadHash.length > 0) {
      lastWorkerThreadHash = event.workerThreadHash
    }
    if (eventName === 'help') {
      const helpId = safeId(event.helpId)
      if (helpId !== null && /^H\d{1,6}$/.test(helpId)) {
        pendingHelp = helpId
        if (!helpIds.includes(helpId)) helpIds.push(helpId)
        lastHelpEvent = event
      }
    } else if (eventName === 'reply') {
      pendingHelp = null
    }
  }
  const openHelp = pendingHelp !== null ? pendingHelp : null
  let maxEventMs = null
  for (const event of events) {
    const ms = parseTimeMs(event.at)
    if (ms !== null && (maxEventMs === null || ms > maxEventMs)) maxEventMs = ms
  }
  return {
    openHelp,
    helpIds,
    blocking: lastHelpEvent?.blocking === true || run?.helpBlocking === true,
    lastWorkerThreadHash,
    lastEventMs: maxEventMs,
  }
}

function readRuns(projectRoot) {
  const dir = join(projectRoot, '.orchestrator', 'runs')
  const items = []
  for (const name of listDirectory(dir, { filesOnly: true })) {
    if (!name.endsWith('.json') || name === '.setup-meta.json') continue
    const fileRunId = safeId(name.slice(0, -'.json'.length))
    const raw = readJsonSafe(join(dir, name))
    if (!isPlainObject(raw)) continue
    const runId = safeId(raw.run) ?? fileRunId
    if (runId === null) continue
    const events = readEventsSafe(join(dir, `${fileRunId ?? runId}.events.jsonl`))
    const help = runHelpState(raw, events)
    const route = routeOf(raw)
    const observations = Array.isArray(raw.observations) ? raw.observations : []
    const lastObservation = isPlainObject(observations.at(-1)) ? observations.at(-1) : null
    const model = shortText(typeof raw.model === 'string'
      ? raw.model
      : (typeof route?.model === 'string' ? route.model : lastObservation?.model), 120)
    const effort = shortText(typeof raw.effort === 'string'
      ? raw.effort
      : (typeof route?.effort === 'string' ? route.effort : lastObservation?.effort), 40)
    const provider = shortText(typeof raw.provider === 'string'
      ? raw.provider
      : (typeof route?.provider === 'string' ? route.provider : (model && model.includes('/') ? model.split('/')[0] : (model ? 'openai' : null))), 80)
    const identity = typeof raw.workerThread === 'string' && raw.workerThread.length > 0
      ? raw.workerThread
      : (typeof raw.workerThreadHash === 'string' && raw.workerThreadHash.length > 0
        ? raw.workerThreadHash
        : (typeof raw.workerId === 'string' && raw.workerId.length > 0
          ? raw.workerId
          : (help.lastWorkerThreadHash ?? runId)))
    const status = normalizeTurnStatus(raw.status ?? null, raw.action ?? raw.state ?? null)
    const startedMs = parseTimeMs(raw.startedAt)
    const updatedMs = parseTimeMs(raw.updatedAt)
    const finishedMs = parseTimeMs(raw.finishedAt)
    items.push({
      runId,
      role: shortText(raw.role, 64),
      roleClass: classifyTurnRole(typeof raw.subagentRole === 'string'
        ? raw.subagentRole
        : (typeof raw.agentRole === 'string' ? raw.agentRole : (typeof raw.role === 'string' ? raw.role : raw.delegationRole))),
      status,
      action: shortText(raw.action, 40),
      model,
      effort,
      provider,
      phase: safeId(raw.phase) ?? safeId(raw.phaseId),
      ticketId: safeId(raw.ticketId),
      workerRef: shortRef('w', identity),
      workerIdentity: identity,
      helpOpen: help.openHelp,
      helpBlocking: help.blocking,
      startedAt: toIso(startedMs),
      updatedAt: toIso(updatedMs ?? help.lastEventMs),
      finishedAt: toIso(finishedMs),
      activityMs: maxMs([startedMs, updatedMs, finishedMs, help.lastEventMs]),
      eventCount: events.length,
    })
  }
  items.sort((a, b) => (a.activityMs ?? 0) - (b.activityMs ?? 0) || a.runId.localeCompare(b.runId))
  return items
}

function buildSubagents(runs) {
  const groups = new Map()
  for (const run of runs) {
    const key = run.workerIdentity ?? run.runId
    if (!groups.has(key)) {
      groups.set(key, {
        ref: run.workerRef ?? shortRef('w', key),
        roleClass: run.roleClass,
        roles: new Set(),
        model: run.model,
        effort: run.effort,
        provider: run.provider,
        status: run.status,
        phase: run.phase,
        ticketId: run.ticketId,
        helpOpen: run.helpOpen,
        startedAt: run.startedAt,
        updatedAt: run.updatedAt,
        finishedAt: run.finishedAt,
        runs: 0,
        activityMs: run.activityMs,
      })
    }
    const group = groups.get(key)
    group.runs++
    if (run.role) group.roles.add(run.role)
    // L'ultima invocazione osservata descrive lo stato corrente del subagente.
    if ((run.activityMs ?? 0) >= (group.activityMs ?? 0)) {
      group.roleClass = run.roleClass
      group.model = run.model
      group.effort = run.effort
      group.provider = run.provider
      group.status = run.status
      group.phase = run.phase ?? group.phase
      group.ticketId = run.ticketId ?? group.ticketId
      group.helpOpen = run.helpOpen
      group.startedAt = run.startedAt ?? group.startedAt
      group.updatedAt = run.updatedAt ?? group.updatedAt
      group.finishedAt = run.finishedAt ?? group.finishedAt
      group.activityMs = run.activityMs
    }
  }
  const items = [...groups.values()].map(group => ({
    ...group,
    roles: [...group.roles].sort(),
  }))
  const subagents = items.filter(item => item.roleClass !== 'root' && item.roleClass !== 'other')
  const supervisors = items.filter(item => item.roleClass === 'root')
  const byStatus = { running: 0, completed: 0, blocked: 0, failed: 0, pending: 0, unknown: 0 }
  for (const item of subagents) byStatus[item.status] = (byStatus[item.status] ?? 0) + 1
  const byModelEffort = new Map()
  for (const item of subagents) {
    const key = `${item.provider ?? 'unknown'}|${item.model ?? 'unknown'}|${item.effort ?? 'N/D'}`
    if (!byModelEffort.has(key)) {
      byModelEffort.set(key, {
        provider: item.provider ?? 'unknown',
        model: item.model ?? 'unknown',
        effort: item.effort ?? 'N/D',
        subagents: 0,
        roles: {},
      })
    }
    const group = byModelEffort.get(key)
    group.subagents++
    group.roles[item.roleClass] = (group.roles[item.roleClass] ?? 0) + 1
  }
  return {
    items: items.sort((a, b) => (a.roleClass.localeCompare(b.roleClass)) || (b.runs - a.runs) || (a.ref ?? '').localeCompare(b.ref ?? '')),
    subagents,
    supervisors,
    counts: {
      total: subagents.length,
      coordinators: subagents.filter(item => item.roleClass === 'coordinator').length,
      workers: subagents.filter(item => item.roleClass === 'worker').length,
      reviewers: subagents.filter(item => item.roleClass === 'reviewer').length,
    },
    byStatus,
    byModelEffort: [...byModelEffort.values()]
      .sort((a, b) => (b.subagents - a.subagents) || a.model.localeCompare(b.model) || a.effort.localeCompare(b.effort)),
  }
}

// ---------------------------------------------------------------------------
// Worktree paralleli
// ---------------------------------------------------------------------------

function readWorktrees(projectRoot) {
  const file = join(projectRoot, '.orchestrator', 'worktrees-state.json')
  const raw = readJsonSafe(file)
  const entries = Array.isArray(raw?.worktrees) ? raw.worktrees : []
  const items = entries.map(entry => ({
    id: safeId(entry?.id),
    ticketId: safeId(entry?.ticketId),
    branch: shortText(entry?.branch, 200),
    plan: safeId(entry?.plan),
    status: typeof entry?.status === 'string' ? entry.status : 'unknown',
    baseCommit: typeof entry?.baseCommit === 'string' && /^[0-9a-f]{7,64}$/i.test(entry.baseCommit) ? entry.baseCommit : null,
    createdAt: typeof entry?.createdAt === 'string' ? entry.createdAt : null,
    updatedAt: typeof entry?.updatedAt === 'string' ? entry.updatedAt : null,
  })).filter(entry => entry.id !== null)
  const byStatus = Object.fromEntries(LIVE_WORKTREE_STATUSES.map(status => [status, 0]))
  byStatus.unknown = 0
  for (const entry of items) {
    byStatus[entry.status] = (byStatus[entry.status] ?? 0) + 1
  }
  return {
    available: items.length > 0,
    total: items.length,
    byStatus,
    items,
    lastActivityMs: maxMs(items.map(entry => entry.updatedAt ?? entry.createdAt)),
  }
}

// ---------------------------------------------------------------------------
// Campagne review-loop
// ---------------------------------------------------------------------------

function campaignBudget(snapshot) {
  const settings = isPlainObject(snapshot?.settings) ? snapshot.settings : {}
  const limits = isPlainObject(settings.budget) ? settings.budget : {}
  const rows = [
    ...(Array.isArray(snapshot?.charges) ? snapshot.charges : []),
    ...(Array.isArray(snapshot?.runs) ? snapshot.runs.filter(run => isPlainObject(run?.usage)).map(run => run.usage) : []),
  ]
  let spentTokens = 0
  let tokensKnown = true
  const spentByCurrency = new Map()
  let costsKnown = true
  for (const row of rows) {
    if (!isPlainObject(row)) continue
    if (typeof row.tokens === 'number' && Number.isFinite(row.tokens)) spentTokens += row.tokens
    else tokensKnown = false
    if (typeof row.cost === 'number' && Number.isFinite(row.cost)) {
      if (typeof row.currency === 'string' && /^[A-Z]{3}$/.test(row.currency)) {
        spentByCurrency.set(row.currency, (spentByCurrency.get(row.currency) ?? 0) + row.cost)
      } else {
        costsKnown = false
      }
    } else if (row.cost === null || row.cost === undefined) {
      costsKnown = false
    }
  }
  const maxTokens = typeof limits.maxTokens === 'number' && Number.isFinite(limits.maxTokens) ? limits.maxTokens : null
  const maxCost = typeof limits.maxCost === 'number' && Number.isFinite(limits.maxCost) ? limits.maxCost : null
  const currency = typeof limits.currency === 'string' && /^[A-Z]{3}$/.test(limits.currency) ? limits.currency : null
  const maxMinutes = typeof limits.maxMinutes === 'number' && Number.isFinite(limits.maxMinutes) ? limits.maxMinutes : null
  const startedMs = parseTimeMs(snapshot?.startedAt)
  const atMs = parseTimeMs(snapshot?.at)
  const elapsedMinutes = startedMs !== null && atMs !== null && atMs >= startedMs ? (atMs - startedMs) / 60000 : null
  const spentInLimitCurrency = currency !== null ? spentByCurrency.get(currency) ?? null : null
  return {
    allowed: typeof snapshot?.budget?.allowed === 'boolean' ? snapshot.budget.allowed : null,
    reason: typeof snapshot?.budget?.reason === 'string' ? snapshot.budget.reason : null,
    limits: { maxTokens, maxCost, currency, maxMinutes },
    spent: {
      tokens: tokensKnown ? spentTokens : null,
      tokensKnown,
      costByCurrency: Object.fromEntries(spentByCurrency),
      costsKnown,
      elapsedMinutes,
    },
    residual: {
      tokens: maxTokens !== null && tokensKnown ? maxTokens - spentTokens : null,
      cost: maxCost !== null && currency !== null && costsKnown && spentInLimitCurrency !== null
        ? maxCost - spentInLimitCurrency
        : null,
      minutes: maxMinutes !== null && elapsedMinutes !== null ? maxMinutes - elapsedMinutes : null,
    },
  }
}

function projectorCampaign(snapshot, campaignId) {
  const findings = Array.isArray(snapshot?.findings) ? snapshot.findings : []
  const blockingSeverities = Array.isArray(snapshot?.settings?.blockingSeverities)
    && snapshot.settings.blockingSeverities.length > 0
    ? snapshot.settings.blockingSeverities
    : [...LIVE_DEFAULT_BLOCKING_SEVERITIES]
  const openFindings = findings.filter(finding => {
    const classification = typeof finding?.classification === 'string' ? finding.classification : ''
    return !['verified_fixed', 'invalid', 'out_of_scope'].includes(classification)
  })
  const blocking = openFindings.filter(finding => blockingSeverities.includes(finding?.severity))
  const state = shortText(snapshot?.state, 40) ?? 'unknown'
  return {
    campaignId,
    state,
    active: !LIVE_REVIEW_TERMINAL_STATES.includes(state),
    campaignRev: Number.isInteger(snapshot?.campaignRev) ? snapshot.campaignRev : null,
    round: Number.isInteger(snapshot?.round) ? snapshot.round : null,
    fixPass: Number.isInteger(snapshot?.fixPass) ? snapshot.fixPass : null,
    version: shortText(snapshot?.version, 80),
    updatedAt: typeof snapshot?.at === 'string' ? snapshot.at : null,
    findings: {
      open: openFindings.length,
      blockingOpen: blocking.length,
      blockingIds: blocking.map(finding => safeId(finding?.findingId)).filter(Boolean).sort(),
    },
    budget: campaignBudget(snapshot),
  }
}

function readReviewCampaigns(codexHome, identities) {
  const campaigns = []
  for (const identity of identities) {
    const dir = join(codexHome, 'orchestrator', 'review-loops', identity)
    for (const campaignId of listDirectory(dir)) {
      if (safeId(campaignId) === null) continue
      const snapshot = readJsonSafe(join(dir, campaignId, 'snapshot.json'))
      if (!isPlainObject(snapshot) || snapshot.campaignId !== campaignId) continue
      if (campaigns.some(campaign => campaign.campaignId === campaignId)) continue
      campaigns.push(projectorCampaign(snapshot, campaignId))
    }
  }
  campaigns.sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')))
  return {
    available: campaigns.length > 0,
    total: campaigns.length,
    active: campaigns.filter(campaign => campaign.active),
    campaigns,
  }
}

// ---------------------------------------------------------------------------
// Segmenti di supervisione ux/continuity
// ---------------------------------------------------------------------------

function normalizeSegment(raw) {
  if (!isPlainObject(raw)) return null
  const route = isPlainObject(raw.route) ? raw.route : {}
  const cost = isPlainObject(raw.cost) && typeof raw.cost.currency === 'string'
    ? {
        currency: raw.cost.currency,
        amountMinor: typeof raw.cost.amountMinor === 'number' && Number.isFinite(raw.cost.amountMinor)
          ? raw.cost.amountMinor
          : null,
      }
    : null
  const startedAt = typeof raw.startedAt === 'string' ? raw.startedAt : null
  const endedAt = typeof raw.endedAt === 'string' ? raw.endedAt : null
  return {
    ref: safeId(raw.segmentId),
    projectKey: typeof raw.projectKey === 'string' ? raw.projectKey.slice(0, 64) : null,
    provider: typeof route.provider === 'string' ? route.provider : null,
    model: typeof route.model === 'string' ? route.model : null,
    effort: typeof route.effort === 'string' ? route.effort : null,
    startedAt,
    endedAt,
    open: endedAt === null,
    outcome: typeof raw.outcome === 'string' ? raw.outcome : null,
    tokens: typeof raw.tokens === 'number' && Number.isFinite(raw.tokens) ? raw.tokens : null,
    cost,
  }
}

function readSupervision(codexHome, identities) {
  const file = join(codexHome, 'orchestrator', 'ux-continuity', 'v1', 'state.json')
  const raw = readJsonSafe(file)
  if (!isPlainObject(raw) || !Array.isArray(raw.segments)) {
    return {
      available: false,
      state: 'unavailable',
      current: null,
      segments: [],
      summary: null,
      lastActivityMs: null,
    }
  }
  const segments = raw.segments
    .map(normalizeSegment)
    .filter(segment => segment !== null && segment.projectKey !== null && identities.includes(segment.projectKey))
    .sort((a, b) => String(a.startedAt ?? '').localeCompare(String(b.startedAt ?? '')) || String(a.ref ?? '').localeCompare(String(b.ref ?? '')))
  if (segments.length === 0) {
    return {
      available: false,
      state: 'unavailable',
      current: null,
      segments: [],
      summary: null,
      lastActivityMs: null,
    }
  }
  const open = segments.filter(segment => segment.open)
  const currentSegment = open.at(-1) ?? segments.at(-1)
  const currentKind = currentSegment.open && typeof currentSegment.ref === 'string' && currentSegment.ref.startsWith('closure')
    ? 'closure'
    : (currentSegment.open ? 'root' : 'closed')
  const byModel = new Map()
  let tokensKnown = 0
  let tokensMissing = 0
  for (const segment of segments) {
    const key = `${segment.provider ?? 'unknown'}|${segment.model ?? 'unknown'}|${segment.effort ?? 'N/D'}`
    if (!byModel.has(key)) {
      byModel.set(key, {
        provider: segment.provider ?? 'unknown',
        model: segment.model ?? 'unknown',
        effort: segment.effort ?? 'N/D',
        segments: 0,
        tokens: 0,
        tokensKnown: 0,
        tokensMissing: 0,
      })
    }
    const group = byModel.get(key)
    group.segments++
    if (segment.tokens === null) {
      group.tokensMissing++
      tokensMissing++
    } else {
      group.tokens += segment.tokens
      group.tokensKnown++
      tokensKnown++
    }
  }
  return {
    available: true,
    state: open.length === 0 ? 'closed' : (currentKind === 'closure' ? 'closure-active' : 'root-active'),
    current: currentSegment.open
      ? {
          kind: currentKind,
          ref: currentSegment.ref,
          provider: currentSegment.provider,
          model: currentSegment.model,
          effort: currentSegment.effort,
          startedAt: currentSegment.startedAt,
        }
      : null,
    segments,
    summary: {
      segments: segments.length,
      open: open.length,
      tokensKnown,
      tokensMissing,
      byModel: [...byModel.values()].map(group => ({
        ...group,
        // Un totale interamente ignoto resta N/D, mai 0.
        tokens: group.tokensKnown > 0 ? group.tokens : null,
      })).sort((a, b) => b.segments - a.segments || a.model.localeCompare(b.model)),
    },
    lastActivityMs: maxMs(segments.map(segment => segment.endedAt ?? segment.startedAt)),
  }
}

// ---------------------------------------------------------------------------
// Snapshot completo e riepilogo compatto
// ---------------------------------------------------------------------------

function enrichTickets(plan, runs, worktrees, openHelp) {
  const runByTicket = new Map()
  for (const run of runs) {
    if (run.ticketId === null) continue
    const previous = runByTicket.get(run.ticketId)
    if (!previous || (run.activityMs ?? 0) >= (previous.activityMs ?? 0)) runByTicket.set(run.ticketId, run)
  }
  const worktreeByTicket = new Map()
  for (const worktree of worktrees.items) {
    if (worktree.ticketId !== null && !worktreeByTicket.has(worktree.ticketId)) worktreeByTicket.set(worktree.ticketId, worktree)
  }
  const helpByTicket = new Map()
  for (const help of openHelp) {
    if (help.ticketId !== null && !helpByTicket.has(help.ticketId)) helpByTicket.set(help.ticketId, help)
  }
  return plan.tickets.map(ticket => {
    const run = runByTicket.get(ticket.id) ?? null
    const worktree = worktreeByTicket.get(ticket.id) ?? null
    const help = helpByTicket.get(ticket.id) ?? null
    return {
      ...ticket,
      workerRef: run?.workerRef ?? null,
      model: run?.model ?? null,
      effort: run?.effort ?? null,
      worktreeId: worktree?.id ?? null,
      worktreeStatus: worktree?.status ?? null,
      helpId: help?.id ?? null,
    }
  })
}

export function buildLiveSnapshot({
  projectRoot,
  codexHome = null,
  now = null,
  staleAfterMs = LIVE_DEFAULT_STALE_AFTER_MS,
} = {}) {
  const nowMs = resolveNowMs(now)
  const root = typeof projectRoot === 'string' && projectRoot.length > 0 ? projectRoot : process.cwd()
  const home = typeof codexHome === 'string' && codexHome.length > 0 ? codexHome : null
  const identities = projectIdentities(root)
  const plansInfo = readPlans(root)
  const runs = readRuns(root)
  const worktrees = readWorktrees(root)
  const reviews = home
    ? readReviewCampaigns(home, identities)
    : { available: false, total: 0, active: [], campaigns: [] }
  const supervision = home
    ? readSupervision(home, identities)
    : { available: false, state: 'unavailable', current: null, segments: [], summary: null, lastActivityMs: null }

  const openHelp = runs
    .filter(run => run.helpOpen !== null)
    .map(run => ({
      id: run.helpOpen,
      ticketId: run.ticketId,
      runId: run.runId,
      workerRef: run.workerRef,
      phase: run.phase,
      blocking: run.helpBlocking === true || run.status === 'blocked',
    }))

  const subagents = buildSubagents(runs)
  const plan = plansInfo.activePlan
  const planTickets = plan ? enrichTickets(plan, runs, worktrees, openHelp) : []
  const planTicketCounts = plan ? ticketCountsOf(planTickets) : null
  const activeWorktrees = (worktrees.byStatus?.active ?? 0) + (worktrees.byStatus?.ready ?? 0)
  const activeRuns = runs.filter(run => run.status === 'running' || run.status === 'pending')
  const active = Boolean(plan) || activeRuns.length > 0 || openHelp.length > 0
    || activeWorktrees > 0 || reviews.active.length > 0

  const lastActivityMs = [
    maxMs(plansInfo.plans.map(item => item.updatedAtMs !== null ? item.updatedAtMs : null)),
    maxMs(runs.map(run => run.activityMs)),
    maxMs(worktrees.items.map(item => parseTimeMs(item.updatedAt ?? item.createdAt))),
    maxMs(reviews.campaigns.map(campaign => campaign.updatedAt)),
    supervision.lastActivityMs,
  ].reduce((max, value) => (value !== null && (max === null || value > max) ? value : max), null)
  const stale = active && lastActivityMs !== null && nowMs - lastActivityMs > staleAfterMs
  const connectionState = active ? (stale ? 'stale' : 'live') : 'idle'
  const connectionHint = connectionState === 'idle'
    ? LIVE_EMPTY_HINT
    : (connectionState === 'stale'
        ? `Nessun aggiornamento da ${Math.max(0, Math.round((nowMs - lastActivityMs) / 1000))} s`
        : 'Aggiornamento in tempo reale')

  const lastRun = [...runs].sort((a, b) => (b.activityMs ?? 0) - (a.activityMs ?? 0))[0] ?? null
  const history = {
    lastPlan: plansInfo.lastCompletedPlan
      ? {
          planId: plansInfo.lastCompletedPlan.planId,
          title: plansInfo.lastCompletedPlan.title,
          completedAt: plansInfo.lastCompletedPlan.updatedAt,
        }
      : null,
    lastRun: lastRun ? { runId: lastRun.runId, finishedAt: lastRun.finishedAt ?? lastRun.updatedAt } : null,
    lastActivityAt: toIso(lastActivityMs),
  }

  return {
    schemaVersion: LIVE_SNAPSHOT_SCHEMA_VERSION,
    kind: LIVE_SNAPSHOT_KIND,
    generatedAt: toIso(nowMs),
    project: {
      name: basename(root) || 'progetto',
      rootHash: sha256Hex(resolve(root)),
    },
    active,
    connection: {
      state: connectionState,
      label: LIVE_CONNECTION_LABELS[connectionState],
      hint: connectionHint,
      stale: connectionState === 'stale',
      staleAfterMs: Number.isFinite(staleAfterMs) && staleAfterMs >= 0 ? staleAfterMs : LIVE_DEFAULT_STALE_AFTER_MS,
      lastActivityAt: toIso(lastActivityMs),
    },
    plan: plan
      ? {
          planId: plan.planId,
          title: plan.title,
          autonomyMode: plan.autonomyMode,
          useWorktrees: plan.useWorktrees,
          currentPhase: plan.currentPhase,
          phases: plan.phases.map(phase => ({
            phaseId: phase.phaseId,
            tickets: [...phase.tickets],
          })),
          blocks: plan.blocks.map(block => ({ code: block.code, ticketId: block.ticketId })),
          tickets: {
            ...planTicketCounts,
            items: planTickets,
          },
          updatedAt: plan.updatedAt,
        }
      : null,
    subagents: {
      ...subagents.counts,
      byStatus: subagents.byStatus,
      byModelEffort: subagents.byModelEffort,
      supervisors: subagents.supervisors.length,
      items: subagents.items,
    },
    openHelp,
    worktrees: {
      available: worktrees.available,
      total: worktrees.total,
      byStatus: worktrees.byStatus,
      items: worktrees.items,
    },
    reviews: {
      available: reviews.available,
      total: reviews.total,
      activeCampaignId: reviews.active[0]?.campaignId ?? null,
      blockingOpen: reviews.active.reduce((sum, campaign) => sum + campaign.findings.blockingOpen, 0),
      campaigns: reviews.campaigns,
    },
    supervision,
    history,
    privacy: {
      projectedFieldsOnly: true,
      note: LIVE_PRIVACY_NOTE,
    },
  }
}

export function summarizeLiveSnapshot(snapshot) {
  if (!isPlainObject(snapshot)) throw new Error('Snapshot live non valido')
  const tickets = snapshot.plan?.tickets ?? null
  const supervision = snapshot.supervision ?? null
  return {
    ok: true,
    kind: snapshot.kind ?? LIVE_SNAPSHOT_KIND,
    schemaVersion: snapshot.schemaVersion ?? LIVE_SNAPSHOT_SCHEMA_VERSION,
    generatedAt: snapshot.generatedAt ?? null,
    active: snapshot.active === true,
    connection: {
      state: snapshot.connection?.state ?? 'idle',
      label: snapshot.connection?.label ?? LIVE_CONNECTION_LABELS.idle,
      hint: snapshot.connection?.hint ?? LIVE_EMPTY_HINT,
    },
    planId: snapshot.plan?.planId ?? null,
    currentPhase: snapshot.plan?.currentPhase ?? null,
    tickets: tickets
      ? {
          total: tickets.total,
          completed: tickets.completed,
          running: tickets.running,
          blocked: tickets.blocked,
          pending: tickets.pending,
          failed: tickets.failed,
        }
      : null,
    subagents: {
      total: snapshot.subagents?.total ?? 0,
      coordinators: snapshot.subagents?.coordinators ?? 0,
      workers: snapshot.subagents?.workers ?? 0,
      reviewers: snapshot.subagents?.reviewers ?? 0,
      byStatus: snapshot.subagents?.byStatus ?? { running: 0, completed: 0, blocked: 0, failed: 0, pending: 0, unknown: 0 },
    },
    openHelp: (snapshot.openHelp ?? []).map(help => help.id),
    worktrees: {
      total: snapshot.worktrees?.total ?? 0,
      byStatus: snapshot.worktrees?.byStatus ?? null,
    },
    reviews: {
      available: snapshot.reviews?.available === true,
      activeCampaignId: snapshot.reviews?.activeCampaignId ?? null,
      blockingOpen: snapshot.reviews?.blockingOpen ?? 0,
    },
    supervision: supervision
      ? {
          available: supervision.available === true,
          state: supervision.state ?? 'unavailable',
          current: supervision.current
            ? {
                kind: supervision.current.kind,
                provider: supervision.current.provider,
                model: supervision.current.model,
                effort: supervision.current.effort,
              }
            : null,
        }
      : { available: false, state: 'unavailable', current: null },
    history: snapshot.history ?? { lastPlan: null, lastRun: null, lastActivityAt: null },
  }
}

/**
 * Verifica strutturale di privacy (A32): segnala qualsiasi chiave vietata
 * presente nello snapshot o nel riepilogo. È un controllo sui campi, non un
 * rilevatore di contenuti: la proiezione espone solo i campi previsti dal
 * contratto. Ritorna `{ ok, findings: [{ path, key }] }`.
 */
export function auditLiveSnapshotPrivacy(value) {
  const findings = []
  const visit = (node, path) => {
    if (Array.isArray(node)) {
      node.forEach((item, index) => visit(item, `${path}[${index}]`))
      return
    }
    if (!isPlainObject(node)) return
    for (const [key, child] of Object.entries(node)) {
      const normalized = key.replace(/[^a-z0-9]/gi, '').toLowerCase()
      if (LIVE_FORBIDDEN_FIELD_KEYS.some(forbidden => forbidden.replace(/[^a-z0-9]/gi, '') === normalized)) {
        findings.push({ path: path === '' ? key : `${path}.${key}`, key })
      }
      visit(child, path === '' ? key : `${path}.${key}`)
    }
  }
  visit(value, '')
  return { ok: findings.length === 0, findings }
}

/**
 * Turni econometrici della vista live: utile al riepilogo di efficienza senza
 * esporre contenuti. Ogni run diventa un turno con ruolo e stato normalizzati.
 */
export function liveSnapshotTurns(snapshot) {
  if (!isPlainObject(snapshot)) return []
  const runs = Array.isArray(snapshot.subagents?.items) ? snapshot.subagents.items : []
  return runs.map(item => ({
    id: item.ref ?? null,
    role: item.roleClass ?? null,
    status: item.status ?? null,
    provider: item.provider ?? null,
    model: item.model ?? null,
    effort: item.effort ?? null,
    tokens: null,
    at: item.updatedAt ?? item.finishedAt ?? item.startedAt ?? null,
  }))
}

export { computeOrchestrationEfficiency }
