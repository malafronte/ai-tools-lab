import fs from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual as equal } from 'node:util'
import { check, models, plan, advance, levelCount } from '../engine.mjs'
import { selectedRoutes, observe, observations } from '../learning.mjs'

const roles = { development: 'develop', fix: 'develop', review: 'review', test: 'test' }
const providerOf = id => id.includes('/') ? id.split('/')[0] : 'openai'
// Keep provider and model independent. Preserve a reversible key for nested external IDs.
export function describe({ model, effort }, level) {
  const name = model.slice(model.indexOf('/') + 1)
  return { provider: providerOf(model), model: /[+/]/.test(name) || name.startsWith('hex-')
    ? 'hex-' + Buffer.from(name).toString('hex') : name, effort, level }
}

export function routing(c, available = models(c), task = { complexity:1, risk:0, uncertainty:0, category:'coding' }) {
  const plans = {}, routes = {}, allowed = []
  for (const role of new Set(Object.values(roles))) {
    const p = plans[role] = plan(c, role, task.complexity, task.risk, task.uncertainty, task.category)
    const level = p.initialLevel ?? Math.min(p.score,5)
    // Higher levels remain candidates only for demonstrated difficulty. The
    // finding policy and reducer separately gate every actual promotion.
    const levels = role === 'develop' && p.profile === 'Adaptive' ? levelCount - 1 : level
    routes[role] = []
    for (let n = level; n <= levels; n++) {
      const first = selectedRoutes(c, p, n)[0]
      if (!first) continue
      const route = describe(first, n)
      if (!Array.isArray(available?.[first.model]) || !available[first.model].includes(first.effort)) continue
      routes[role].push(route)
      if (!allowed.some(r => equal(r, route))) allowed.push(route)
    }
    check(routes[role][0]?.level === level, 'MODEL_UNAVAILABLE_' + role)
  }
  return { plans, routes, allowed }
}

export function authorize(snapshot, command, policy) {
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
