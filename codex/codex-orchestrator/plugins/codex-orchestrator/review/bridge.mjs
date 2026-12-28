import fs from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual as equal } from 'node:util'
import { check, models, plan, advance, levelCount } from '../engine.mjs'
import { selectedRoutes, observe, observations } from '../learning.mjs'
import {
  SMART_SCHEMA_VERSION,
  routeFromModelId,
  routesEqual,
  validateReviewLink,
  validateRoute,
} from '../smart/contracts.mjs'
import { reviewPolicyAllows } from '../ux/policy-review.mjs'

const roles = { development: 'develop', fix: 'develop', review: 'review', test: 'test' }
const providerOf = id => id.includes('/') ? id.split('/')[0] : 'openai'
const TERMINAL_REVIEW_STATES = new Set(['completed', 'blocked', 'stopped'])
const REVIEW_LINK_FIELDS = new Set([
  'schemaVersion', 'reviewId', 'decisionId', 'authorRunRef', 'reviewerRunRef',
  'kind', 'state', 'independent', 'freshContext', 'readOnly', 'budgetBucket',
  'maxRounds', 'round', 'maxCorrectionPasses', 'correctionPassesUsed',
  'automaticRepeats', 'route'
])
export const REPORT_EVIDENCE_LIMIT = 5

function protocolError(code) {
  const error = new Error(code)
  error.code = code
  return error
}

function assertProtocol(condition, code = 'INVALID_FIELD') {
  if (!condition) throw protocolError(code)
}

function normalizeReviewRoute(route) {
  assertProtocol(route && typeof route === 'object' && !Array.isArray(route), 'INVALID_FIELD')
  const { provider, model, effort } = route
  const normalized = typeof provider === 'string' && provider
    ? { provider, model, effort }
    : routeFromModelId(model, effort)
  return { ...validateRoute(normalized) }
}

/**
 * Build the Smart-Delegation bridge record for a native or review-loop review.
 * The fixed safety fields are never caller-controlled. The returned object is
 * validated by smart/contracts.mjs and stays free of prompts or transcripts.
 */
export function createReviewLink(input = {}) {
  assertProtocol(input && typeof input === 'object' && !Array.isArray(input), 'INVALID_FIELD')
  for (const key of Object.keys(input)) assertProtocol(REVIEW_LINK_FIELDS.has(key), 'UNKNOWN_FIELD')
  for (const [key, value] of Object.entries({
    schemaVersion: SMART_SCHEMA_VERSION,
    readOnly: true,
    budgetBucket: 'review',
    automaticRepeats: 0
  })) {
    assertProtocol(input[key] === undefined || input[key] === value, 'INVALID_FIELD')
  }
  const independent = input.independent ?? true
  const maxRounds = input.maxRounds ?? 2
  const maxCorrectionPasses = input.maxCorrectionPasses
    ?? Math.min(1, Math.max(0, maxRounds - 1))
  return validateReviewLink({
    schemaVersion: SMART_SCHEMA_VERSION,
    reviewId: input.reviewId,
    decisionId: input.decisionId,
    authorRunRef: input.authorRunRef,
    reviewerRunRef: input.reviewerRunRef ?? null,
    kind: input.kind ?? 'native',
    state: input.state ?? 'requested',
    independent,
    freshContext: input.freshContext ?? independent,
    readOnly: true,
    budgetBucket: 'review',
    maxRounds,
    round: input.round ?? 1,
    maxCorrectionPasses,
    correctionPassesUsed: input.correctionPassesUsed ?? 0,
    automaticRepeats: 0,
    route: normalizeReviewRoute(input.route)
  })
}

/**
 * Pure ReviewLink state machine. A correction creates a new round only after
 * the previous review was delivered, resets reviewerRunRef and consumes the
 * single allowed correction pass. Terminal links cannot be reopened.
 */
export function advanceReviewLink(link, transition) {
  validateReviewLink(link)
  assertProtocol(!TERMINAL_REVIEW_STATES.has(link.state), 'REVIEW_TERMINAL')
  const raw = typeof transition === 'string' ? { type: transition } : transition
  const type = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw.type : null
  assertProtocol(typeof type === 'string', 'INVALID_TRANSITION')
  const aliases = {
    running: 'start',
    delivered: 'deliver',
    correction_pending: 'request_correction',
    requested: 'next_round',
    resume_correction: 'next_round',
    completed: 'complete',
    blocked: 'block',
    stopped: 'stop'
  }
  const action = aliases[type] ?? type
  const next = { ...link, route: { ...link.route } }
  if (Object.hasOwn(raw, 'reviewerRunRef')) next.reviewerRunRef = raw.reviewerRunRef
  const requireState = state => assertProtocol(next.state === state, 'INVALID_REVIEW_TRANSITION')

  if (action === 'start') {
    requireState('requested')
    next.state = 'running'
  } else if (action === 'deliver') {
    requireState('running')
    if (next.independent) assertProtocol(next.reviewerRunRef !== null, 'MISSING_FIELD')
    next.state = 'delivered'
  } else if (action === 'request_correction') {
    requireState('delivered')
    assertProtocol(next.round < next.maxRounds, 'ROUND_LIMIT')
    assertProtocol(next.correctionPassesUsed < next.maxCorrectionPasses, 'CORRECTION_LIMIT')
    next.state = 'correction_pending'
  } else if (action === 'next_round') {
    requireState('correction_pending')
    assertProtocol(next.round < next.maxRounds, 'ROUND_LIMIT')
    assertProtocol(next.correctionPassesUsed < next.maxCorrectionPasses, 'CORRECTION_LIMIT')
    next.round += 1
    next.correctionPassesUsed += 1
    next.reviewerRunRef = null
    next.state = 'requested'
  } else if (action === 'complete') {
    requireState('delivered')
    next.state = 'completed'
  } else if (action === 'block') {
    next.state = 'blocked'
  } else if (action === 'stop') {
    next.state = 'stopped'
  } else {
    throw protocolError('INVALID_TRANSITION')
  }
  return validateReviewLink(next)
}

/**
 * Gate a native or review-loop run against a Smart ReviewLink. Review runs
 * keep the separate review budget bucket, require a fresh context when the
 * campaign or Smart link asks for independence, and cannot collect correction
 * passes during an explicit read-only audit.
 */
export function authorizeReviewLink(link, {
  run,
  route,
  settings = {},
  audit = false,
  smartRunRef,
  now = Date.now(),
  startedAt = null
} = {}) {
  validateReviewLink(link)
  if (TERMINAL_REVIEW_STATES.has(link.state)) assertProtocol(false, 'REVIEW_TERMINAL')
  if (run?.closed) assertProtocol(false, 'REVIEW_STOPPED')
  if (settings.maxMinutes && startedAt !== null) {
    assertProtocol((now - Date.parse(startedAt)) / 60000 < settings.maxMinutes,
      'time_budget_exhausted')
  }
  if (run) {
    const ref = smartRunRef ?? run.runId
    const isReviewPhase = run.phase === 'review' || run.role === 'review'
    const isReviewer = link.reviewerRunRef === ref
      || (link.reviewerRunRef === null && isReviewPhase)
    if (ref === link.authorRunRef) {
      assertProtocol(link.reviewerRunRef !== ref, 'INVALID_RELATION')
    } else if (isReviewer) {
      if (link.reviewerRunRef !== null) {
        assertProtocol(link.reviewerRunRef === ref, 'REVIEW_LINK_MISMATCH')
      }
      assertProtocol(link.authorRunRef !== ref, 'INVALID_RELATION')
      if (route) assertProtocol(routesEqual(link.route, route), 'ROUTE_MISMATCH')
      if (settings.independentReviewer) {
        assertProtocol(link.independent && link.freshContext, 'REVIEW_INDEPENDENCE_REQUIRED')
      }
      if (settings.freshReviewerContext) {
        assertProtocol(link.freshContext, 'REVIEW_INDEPENDENCE_REQUIRED')
      }
    } else if (link.reviewerRunRef !== null) {
      throw protocolError('REVIEW_LINK_MISMATCH')
    }
  }
  if (audit) {
    assertProtocol(link.readOnly && link.state !== 'correction_pending'
      && link.correctionPassesUsed === 0, 'AUDIT_READ_ONLY')
  }
  return link
}

/**
 * Apply the short report contract to an already received report. The token
 * estimate is declared, not measured or sanitized. A long report preserves
 * its evidence and risks, records report_too_long and never spawns a remote
 * summarizer. Missing essential proofs produce at most one targeted help.
 */
export function checkReport({
  tokenEstimate,
  tokenLimit,
  evidenceCount,
  missingProofs = [],
  nextHelpId = 'H1'
} = {}, { hardCap = false } = {}) {
  assertProtocol(Number.isSafeInteger(tokenEstimate) && tokenEstimate >= 0,
    'MISSING_REPORT_ESTIMATE')
  assertProtocol(Number.isSafeInteger(tokenLimit) && tokenLimit >= 100 && tokenLimit <= 4000,
    'INVALID_FIELD')
  assertProtocol(Number.isSafeInteger(evidenceCount) && evidenceCount >= 0, 'INVALID_FIELD')
  assertProtocol(Array.isArray(missingProofs)
    && missingProofs.every(id => typeof id === 'string'
      && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(id))
    && new Set(missingProofs).size === missingProofs.length, 'INVALID_FIELD')
  assertProtocol(typeof nextHelpId === 'string' && /^H[1-9]\d*$/.test(nextHelpId),
    'INVALID_FIELD')
  const withinLimit = tokenEstimate <= tokenLimit
  return {
    tokenEstimate,
    tokenLimit,
    withinLimit,
    reasons: withinLimit ? [] : ['report_too_long'],
    evidenceCount,
    evidenceLimit: REPORT_EVIDENCE_LIMIT,
    evidenceWithinLimit: evidenceCount <= REPORT_EVIDENCE_LIMIT,
    retainedEvidenceCount: evidenceCount,
    hardCap: hardCap === true,
    hostEnforced: hardCap === true,
    declaredEstimateRequired: true,
    compressWithModel: false,
    preserveErrorsAndRisks: true,
    missingProofs: [...missingProofs],
    targetedHelp: missingProofs.length
      ? { id: nextHelpId, onlyMissingProofs: true, once: true }
      : null
  }
}

/**
 * Compose a worker brief with the non-recursive delegation boundary, report
 * fields and H1/H2 exchange rules. Only project-relative references supplied
 * by the caller are included.
 */
export function buildWorkerBrief({
  objective,
  files = [],
  constraints = [],
  proofs = [],
  reportTokenLimit,
  nextHelpId = 'H1',
  readOnly = false
} = {}) {
  assertProtocol(typeof objective === 'string' && objective.trim().length > 0, 'MISSING_FIELD')
  for (const values of [files, constraints, proofs]) {
    assertProtocol(Array.isArray(values) && values.every(value => typeof value === 'string'),
      'INVALID_FIELD')
  }
  assertProtocol(Number.isSafeInteger(reportTokenLimit)
    && reportTokenLimit >= 100 && reportTokenLimit <= 4000, 'INVALID_FIELD')
  assertProtocol(typeof nextHelpId === 'string' && /^H[1-9]\d*$/.test(nextHelpId),
    'INVALID_FIELD')
  assertProtocol(typeof readOnly === 'boolean', 'INVALID_FIELD')
  const lines = [
    `Obiettivo: ${objective.trim()}`,
    `File assegnati: ${files.length ? files.join(', ') : 'nessuno'}`,
    `Vincoli: ${constraints.length ? constraints.join('; ') : 'rispettare il perimetro richiesto'}`,
    `Prove attese: ${proofs.length ? proofs.join(', ') : 'indicare i test eseguiti e i loro esiti'}`,
    readOnly
      ? 'Lavora in sola lettura: non modificare file e non delegare.'
      : 'Lavora autonomamente, senza delegare.',
    'Non avviare subagenti, sessioni o altri worker e non modificare il registro review-loop.',
    `Rapporto: esito, massimo cinque evidenze con riferimenti puntuali, test eseguiti, incertezze e prossimo passo. Conserva sempre errori e rischi. Dichiara una stima dei token del rapporto, massimo ${reportTokenLimit}. Se l'host non impone un tetto rigido, il limite è un'istruzione e il supervisore verifica la stima dichiarata. Se il rapporto supera il limite non chiedere un riassunto a un altro modello. Non includere segreti, ragionamenti privati o trascrizioni.`,
    `Prima di ripetere una strategia fallita invia un unico messaggio HELP ${nextHelpId} con passo, domanda precisa, tentativo, evidenza breve e blocco sì/no. Se il canale non consente messaggi intermedi, usa la risposta finale del turno. Se bloccato termina il turno, altrimenti continua solo attività indipendenti. Nessun polling o reinvio. Applica REPLY ${nextHelpId} una sola volta e verifica.`
  ]
  return lines.join('\n')
}
// Keep provider and model independent. Preserve a reversible key for nested external IDs.
export function describe({ model, effort }, level) {
  const name = model.slice(model.indexOf('/') + 1)
  return { provider: providerOf(model), model: /[+/]/.test(name) || name.startsWith('hex-')
    ? 'hex-' + Buffer.from(name).toString('hex') : name, effort, level }
}

export function routing(c, available = models(c), task = { complexity:1, risk:0, uncertainty:0, category:'coding' }) {
  const plans = {}, routes = {}, allowed = []
  for (const role of new Set(Object.values(roles))) {
    const p = plans[role] = plan(c, role, task.complexity, task.risk, task.uncertainty, task.category, undefined, {smartReview:task.smartReview})
    const level = p.initialLevel ?? Math.min(p.score,5)
    // Higher levels remain candidates only for demonstrated difficulty. The
    // finding policy and reducer separately gate every actual promotion.
    const levels = role === 'develop' && p.profile === 'Adaptive' ? levelCount - 1 : level
    routes[role] = []
    for (let n = level; n <= levels; n++) {
      const first = selectedRoutes(c, p, n)[0]
      if (!first) continue
      if (!reviewPolicyAllows(c, first.model, role, task.risk)) continue
      const route = describe(first, n)
      if (!Array.isArray(available?.[first.model]) || !available[first.model].includes(first.effort)) continue
      routes[role].push(route)
      if (!allowed.some(r => equal(r, route))) allowed.push(route)
    }
    check(routes[role][0]?.level === level, 'MODEL_UNAVAILABLE_' + role)
  }
  return { plans, routes, allowed }
}

export function authorize(snapshot, command, policy, smartReviewLink, { now = Date.now() } = {}) {
  const run = command.type === 'run_linked' ? command : snapshot.runs.find(r => r.runId === command.runId)
  if (!run) return
  const role = roles[run.phase]
  check(role && Object.hasOwn(roles, run.phase), 'INVALID_PHASE')
  const expected = run.phase === 'fix'
    ? snapshot.findings.find(f => f.findingId === run.findingIds?.[0])?.route
    : policy.routes[role][0]
  check(expected && policy.routes[role].some(r => equal(r,expected))
    && snapshot.available.some(r => equal(r,expected))
    && (!run.route || equal(run.route,expected)) && (!command.route || equal(command.route,expected)), 'ROUTE_MISMATCH')
  if (command.type === 'run_linked') command.route = expected
  const reviewLink = smartReviewLink ?? command.reviewLink ?? command.smartReviewLink
    ?? run.smartReviewLink
  if (reviewLink) {
    authorizeReviewLink(reviewLink, {
      run,
      route: expected,
      settings: snapshot.settings ?? {},
      audit: snapshot.audit === true,
      smartRunRef: command.smartRunRef,
      now,
      startedAt: snapshot.startedAt ?? null
    })
  }
}

export function nativeFile(ctx, id) {
  check(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id), 'RUN_UUID_REQUIRED')
  const file = join(ctx.dir, id + '.json')
  ctx.rejectLink(file)
  return file
}

// The campaign log is authoritative. Replaying a committed command completes
// interrupted projection without advancing an already terminal native run.
export function projectRun(ctx, result, policy) {
  const { event, snapshot } = result
  if (!['run_linked','run_closed'].includes(event.type)) return
  const { runId } = event
  const run = snapshot.runs.find(r => r.runId === runId)
  const { unitId, phase, round, fixPass, findingIds } = run
  const reviewLink = { campaignId: snapshot.campaignId, unitId, phase, round, fixPass, findingIds }
  const file = nativeFile(ctx, runId)
  const lock = file + '.lock'
  const now = Date.parse(event.at)
  ctx.prepareDir()
  const fd = fs.openSync(lock, 'wx')
  try {
    let state = fs.existsSync(file) && ctx.read(file)
    if (state) check(equal(state.reviewLink,reviewLink) && state.run === runId, 'RUN_CONFLICT')
    const analytics = ctx.isAnalyticsCollectionEnabled()
    if (event.type === 'run_linked') {
      if (state) return
      const p = policy.plans[roles[phase]]
      const model = Object.keys(models(ctx.c)).find(id => equal(describe({ model:id, effort:run.route.effort },run.route.level),run.route))
      check(model, 'MODEL_UNAVAILABLE')
      state = { ...p, routes:[{ ...run.route, model }], phase, reviewLink, run:runId,
        initialLevel:run.route.level,
        policy:ctx.policyHash(ctx.c), telemetryVersion:2, startedAt:now, updatedAt:now,
        ...(analytics ? { threadIdHash:ctx.hashRawId(process.env.CODEX_THREAD_ID),
          supervisor:ctx.c.profiles[ctx.c.profile].supervisor, mode:ctx.c.mode, sensitive:snapshot.sensitive } : {}) }
      ctx.save(file,state)
      ctx.appendRunEvent(runId,{ rev:0, type:'start', attempt:1, action:'spawn', at:now })
      return
    }
    check(state,'MISSING_NATIVE_RUN')
    if (event.outcome === 'review_rejected') check(state.reviewLink,'REVIEW_LINK_REQUIRED')
    if (!state.finishedAt) {
      const outcome = event.outcome
      const next = ['verified','review_rejected'].includes(outcome) ? advance(ctx.c,state,outcome)
        : { ...state, rev:state.rev+1, action:outcome === 'takeover' ? outcome : 'blocked' }
      const cost = run.usage?.cost ?? undefined
      state = ctx.c.learning.enabled ? observe(state,next,outcome,now,cost) : next
      Object.assign(state,{ updatedAt:now, finishedAt:now, reviewOutcome:outcome })
      ctx.save(file,state)
      ctx.appendRunEvent(runId,{ rev:state.rev, type:outcome, action:state.action, at:now, attempt:1,
        workerThreadHash:ctx.hashRawId(run.workerThread), turnId:run.turn ?? null, cost:cost ?? null })
    }
    check(state.reviewOutcome === event.outcome,'RUN_CONFLICT')
    if (ctx.c.learning.enabled && ctx.c.learning.global) {
      for (const row of observations([state],ctx.c.learning.lookbackDays,Date.now(),models(ctx.c))) {
        ctx.publish(row)
        if (!result.replayed) ctx.recordExcludedGlobalSampleIfNeeded(row.run,row.attempt)
      }
    }
  } finally { fs.closeSync(fd); fs.unlinkSync(lock) }
}
