import fs from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { isDeepStrictEqual as equal } from 'node:util'
import { check } from '../engine.mjs'
import { applyResumeBudgetRestrictions, resolveReviewConfig } from './config.mjs'
import { isId, validateCommand } from './contracts.mjs'
import { checkRestrictions, nextActions, reduceCampaign } from './engine.mjs'
import { listCampaigns, readCampaign, submitCommand } from './store.mjs'
import { buildManifest } from './manifest.mjs'
import { authorize, checkReport, describe, nativeFile, projectRun, routing } from './bridge.mjs'
import { recordReviewAssistance } from '../ux/assistance-review.mjs'

const help = [
  'cxo review-loop plan|start ID --criteria=AC1,AC2 [--audit] [-s] [--override=JSON] [--available=JSON]',
  'Parametri iniziali facoltativi --complexity=1 --risk=1 --uncertainty=0 --category=coding',
  'cxo review-loop list | status ID | next ID | report ID',
  'cxo review-loop submit ID < command.json',
  'cxo review-loop pause|resume|stop ID REV COMMAND_ID [REASON]',
  'Tutti i comandi producono JSON. Per worker_reserved e resume fornire la disponibilità aggiornata come mappa modello → elenco effort con --available=JSON o CODEX_ORCHESTRATOR_AVAILABLE.',
  'La CLI non avvia agenti. Usare un UUID per runId. Delegare solo se delegate è true.',
  'cxo review-loop start demo --audit --criteria=AC',
  'cxo review-loop start demo --criteria=AC --roots=[{"id":"progetto","path":"."},{"id":"libreria","path":"../B"}]',
  'Con --roots si congelano più radici nel manifest; il percorso è relativo alla cartella del progetto. Se omesso si usa la sola cartella corrente.',
  'La ripresa accetta --authorize-increase=budget.maxTokens,budget.maxMinutes (oppure JSON o true) per autorizzare esplicitamente un aumento di budget.',
  'Per resume, --max-minutes=N richiede --authorize-increase=budget.maxMinutes, aumenta solo la campagna corrente e accetta un intero positivo maggiore del limite attuale.',
  JSON.stringify({ type:'snapshot_sealed', expectedRev:1, commandId:'seal' }),
  'cxo review-loop next demo'
]

const BUDGET_KEYS = ['maxTokens', 'maxCost', 'currency', 'maxMinutes', 'onUnknown']

function normalizeAuthorization(value) {
  if (value === true) return true
  if (value === false || value === undefined) return false
  if (value && typeof value === 'object' && !Array.isArray(value)
      && Object.hasOwn(value, 'authorizedIncrease')) value = value.authorizedIncrease
  let rows
  if (Array.isArray(value) || value instanceof Set) rows = [...value]
  else if (value && typeof value === 'object') {
    rows = []
    for (const [key, enabled] of Object.entries(value)) {
      if (key === 'budget' && enabled && typeof enabled === 'object' && !Array.isArray(enabled)) {
        for (const [leaf, selected] of Object.entries(enabled)) if (selected === true) rows.push(leaf)
      } else if (enabled === true) rows.push(key)
    }
  } else if (typeof value === 'string') rows = value.split(',')
  else rows = []
  check(rows.length > 0, 'INVALID_BUDGET_AUTHORIZATION')
  const fields = rows.map(row => {
    check(typeof row === 'string', 'INVALID_BUDGET_AUTHORIZATION')
    const short = row.trim().replace(/^budget\./, '')
    check(BUDGET_KEYS.includes(short), 'INVALID_BUDGET_AUTHORIZATION')
    return 'budget.' + short
  })
  return [...new Set(fields)].sort()
}

function parseAuthorization(text) {
  const value = text.trim()
  if (value === 'true') return true
  if (value === 'false') return false
  if (value.startsWith('[') || value.startsWith('{')) {
    try { return normalizeAuthorization(JSON.parse(value)) }
    catch { throw Error('INVALID_BUDGET_AUTHORIZATION') }
  }
  return normalizeAuthorization(value)
}

function parseMaxMinutes(text) {
  let value
  try { value = JSON.parse(text) }
  catch { throw Error('INVALID_MAX_MINUTES at budget.maxMinutes') }
  check(typeof value === 'number' && Number.isFinite(value) && Number.isSafeInteger(value) && value > 0,
    'INVALID_MAX_MINUTES at budget.maxMinutes')
  return value
}

function parseJson(text) {
  try { return JSON.parse(text) }
  catch { throw Error('JSON non valido') }
}

function parse(args) {
  const values = {}, positional = []
  for (const arg of args) {
    if (['--json','-s','--sensitive'].includes(arg)) continue
    if (!arg.startsWith('-')) { positional.push(arg); continue }
    const match = /^--(criteria|override|available|roots|authorize-increase|authorized-increase|max-minutes|complexity|risk|uncertainty|category|review-link|report-check)=(.+)$/.exec(arg)
    const name = match?.[1] ?? (arg === '--audit' ? 'audit' : null)
    const key = ['authorize-increase', 'authorized-increase'].includes(name) ? 'authorizeIncrease'
      : name === 'review-link' ? 'reviewLink'
        : name === 'report-check' ? 'reportCheck'
          : name === 'max-minutes' ? 'maxMinutes' : name
    check(key && !Object.hasOwn(values,key), 'INVALID_OPTION')
    values[key] = key === 'audit' ? true : key === 'criteria' ? match[2].split(',')
      : key === 'category' ? match[2]
        : ['reviewLink', 'reportCheck'].includes(key) ? parseJson(match[2])
        : key === 'authorizeIncrease' ? parseAuthorization(match[2])
        : key === 'maxMinutes' ? parseMaxMinutes(match[2]) : parseJson(match[2])
  }
  return { values, positional }
}

function normalizeRoots(ctx, input) {
  check(Array.isArray(input) && input.length > 0, 'INVALID_ROOTS')
  const base = resolve(ctx.cwd)
  const ids = new Set()
  return input.map(item => {
    check(item && typeof item === 'object' && !Array.isArray(item)
      && Object.keys(item).length === 2 && Object.hasOwn(item, 'id') && Object.hasOwn(item, 'path')
      && isId(item.id) && !ids.has(item.id) && typeof item.path === 'string'
      && item.path.length > 0 && item.path.length <= 1024 && !item.path.includes('\0'), 'INVALID_ROOTS')
    ids.add(item.id)
    const full = resolve(base, item.path)
    const rel = relative(base, full)
    check(rel === '' || !isAbsolute(rel), 'INVALID_ROOTS')
    return { id: item.id, path: rel === '' ? '.' : rel.split(sep).join('/') }
  })
}

function resolveRoots(ctx, raw, snapshot) {
  const stored = snapshot?.roots
  let roots
  if (raw !== undefined) {
    roots = normalizeRoots(ctx, raw)
    if (stored) check(equal(roots, stored), 'ROOT_CONFIGURATION_MISMATCH')
  } else roots = stored ? normalizeRoots(ctx, stored) : [{ id: 'project', path: '.' }]
  return roots
}

function manifest(ctx, roots) {
  const base = resolve(ctx.cwd)
  return buildManifest({ home:ctx.home, roots:roots.map(({ id, path }) =>
    ({ id, path:resolve(base, path.split('/').join(sep)) })) })
}

function intersect(ctx, s, authorizedIncrease = false, maxMinutes) {
  const { effective: current } = resolveReviewConfig(ctx.global.reviewLoop,ctx.project.reviewLoop,{},ctx.c.profiles[ctx.c.profile].flashReviewLimit)
  const frozen = s.settings, baseline = s.baseline ?? frozen
  // Explicit campaign limits can exceed inherited defaults. Only configured
  // host values can tighten them during execution.
  for (const k of Object.keys(current.budget))
    if (current.budget[k] === baseline.budget[k]) current.budget[k] = frozen.budget[k]
  if (maxMinutes !== undefined) current.budget.maxMinutes = maxMinutes
  const { effective, reductions } = applyResumeBudgetRestrictions(frozen,current,authorizedIncrease)
  for (const k of Object.keys(frozen)) {
    if (k === 'budget') continue
    if (k.startsWith('max') && current[k] !== baseline[k]) effective[k] = Math.min(frozen[k],current[k])
    else effective[k] = frozen[k]
  }
  if (baseline.enabled && !current.enabled) effective.enabled = false
  if (baseline.autoFix && !current.autoFix) effective.autoFix = false
  if (!equal(current.blockingSeverities,baseline.blockingSeverities))
    effective.blockingSeverities = [...new Set([...frozen.blockingSeverities,...current.blockingSeverities])]
  for (const key of ['independentReviewer','freshReviewerContext','requireRegressionTests','requireFinalVerification'])
    if (current[key] && !baseline[key]) effective[key] = true
  return { effective, reductions }
}

function control(action, args, snapshot) {
  const [rev, commandId, reason] = args
  check(args.length >= 2 && args.length <= (action === 'resume' ? 2 : 3) && /^[1-9]\d*$/.test(rev),'INVALID_ARGUMENTS')
  const header = { commandId, expectedRev:Number(rev) }
  if (action === 'resume') return { ...header, type:'resumed', resumeState:snapshot.resumeState }
  if (action === 'pause') return { ...header, type:'paused', reason:reason ?? 'user_pause' }
  return { ...header, type:'closed', outcome:'cancelled', reason:reason ?? 'user_stop' }
}

function restrictions(ctx, snapshot, command, settings, available, at, roots) {
  if (['worker_finished','run_closed','paused','budget_updated'].includes(command.type)
    || command.type === 'closed' && command.outcome !== 'accepted') return
  const rootSpecs = roots ?? resolveRoots(ctx, undefined, snapshot)
  for (const key of ['independentReviewer','freshReviewerContext','requireRegressionTests','requireFinalVerification'])
    check(!settings[key] || snapshot.settings[key], 'POLICY_CHANGED')
  checkRestrictions(snapshot,command.type === 'worker_reserved' && !command.estimate
    ? { type:'run_linked' } : command,settings,at)
  if (command.type === 'resumed' || (command.type === 'worker_reserved' && command.estimate))
    check(available !== undefined,'HOST_AVAILABILITY_REQUIRED')
  const policy = routing(ctx.c,available,snapshot.task)
  check(snapshot.policyRef === ctx.policyHash(ctx.c), 'POLICY_CHANGED')
  if (['run_linked','worker_reserved','fix_assigned'].includes(command.type))
    authorize(snapshot,command,policy,undefined,{ now:Date.parse(at) })
  if (command.type === 'route_changed') check(policy.routes.develop.some(r => equal(r,command.route)),'ROUTE_MISMATCH')
  if (command.type === 'resumed') {
    for (const run of snapshot.runs) if (!run.closed && !run.outcome)
      authorize(snapshot,{ type:'worker_reserved',runId:run.runId },policy,undefined,{ now:Date.parse(at) })
  }
  if (command.type === 'snapshot_sealed' || command.type === 'fixes_completed') {
    const current = manifest(ctx, rootSpecs)
    check(command.version === undefined || command.version === current.version,'VERSION_MISMATCH')
    const rootVersions = current.roots.map(({ id, version }) => ({ id, version }))
    check(command.rootVersions === undefined || equal(command.rootVersions, rootVersions),'VERSION_MISMATCH')
    command.version = current.version
    command.rootVersions = rootVersions
  } else if (snapshot.version && snapshot.state !== 'fixing' && snapshot.resumeState !== 'fixing') {
    const changed = command.type === 'review_rejected' && command.reason === 'version_changed'
    check((manifest(ctx, rootSpecs).version !== snapshot.version) === changed, 'VERSION_MISMATCH')
  }
  return policy
}

export function checkHelp(ctx,state) {
  const { snapshot } = readCampaign({ home:ctx.home, projectRoot:ctx.cwd, projectKey:ctx.hashRawId(resolve(ctx.cwd)),
    campaignId:state.reviewLink.campaignId, reduceCampaign })
  const run = snapshot?.runs.find(r => r.runId === state.run)
  check(run?.reservationId && !run.closed && !run.outcome && snapshot.state !== 'paused','INVALID_STATE')
  ctx.c = { ...ctx.c, sensitive:ctx.c.sensitive || snapshot.sensitive }
  restrictions(ctx,snapshot,{ type:'help' },intersect(ctx,snapshot).effective,undefined,new Date().toISOString())
  check(state.policy === snapshot.policyRef && state.routes.length === 1 && state.attempt === 1
    && equal(describe(state.routes[0],run.route.level),run.route),'ROUTE_MISMATCH')
}

export function reviewCli(args,ctx) {
  if (!args.length || args.some(a => ['--help','-h','help'].includes(a))) return help
  const { values, positional:[action,campaignId,...rest] } = parse(args)
  const available = 'available' in values ? values.available :
    process.env.CODEX_ORCHESTRATOR_AVAILABLE ? JSON.parse(process.env.CODEX_ORCHESTRATOR_AVAILABLE) : undefined
  const projectRoot = resolve(ctx.cwd)
  const options = { home:ctx.home, projectKey:ctx.hashRawId(projectRoot), projectRoot, campaignId, reduceCampaign }
  const starting = ['start','plan'].includes(action)
  if (!['plan','status','list','next','report'].includes(action))
    check(!process.env.CODEX_AGENT_ID && process.env.CODEX_ORCHESTRATOR_WORKER !== '1','SUPERVISOR_REQUIRED')
  check(starting || Object.keys(values).every(key => key === 'available' || key === 'roots'
    || key === 'reviewLink' && action === 'submit'
    || key === 'reportCheck' && action === 'submit'
    || key === 'authorizeIncrease' && action === 'resume'
    || key === 'maxMinutes' && action === 'resume'),'INVALID_OPTION')
  if (action === 'list' && !campaignId) return listCampaigns(options)
  check(campaignId && (['pause','resume','stop'].includes(action) || !rest.length),'INVALID_ARGUMENTS')
  const { snapshot:s, events, partial, pending } = readCampaign(options)
  const at = new Date().toISOString()
  let command, policy, budgetReductions = []
  if (starting) {
    check(values.criteria,'MISSING_CRITERIA')
    if ('override' in values) check(values.override && typeof values.override === 'object'
      && !Array.isArray(values.override),'INVALID_OVERRIDE')
    const roots = resolveRoots(ctx, values.roots)
    if (values.roots !== undefined) manifest(ctx, roots)
    const audit = values.audit ?? false
    const config = resolveReviewConfig(ctx.global.reviewLoop,ctx.project.reviewLoop,{
      ...values.override, enabled:true, ...(audit ? { autoFix:false } : {}),
      ...(ctx.c.profile !== 'Adaptive' ? { mode:'fixed' } : {})
    },ctx.c.profiles[ctx.c.profile].flashReviewLimit)
    const { complexity=1, risk=1, uncertainty=0, category='coding' } = values
    const task = { complexity, risk:ctx.c.sensitive ? 2 : risk, uncertainty, category }
    policy = routing(ctx.c,available,task)
    command = { type:'campaign_started', commandId:'start', expectedRev:0, schemaVersion:1, campaignId,
      criterionIds:values.criteria, audit, sensitive:ctx.c.sensitive, settings:config.effective,
      origins:config.origins, requested:config.requested, baseline:ctx.c.reviewLoop, routes:policy.routes.develop,
      task, available:policy.allowed, roots, policyRef:ctx.policyHash(ctx.c) }
    validateCommand(command)
    if (action === 'plan') return { ...command, reductions:config.reductions, roles:policy.routes, loop:ctx.c.loop }
  } else {
    check(s,'CAMPAIGN_NOT_FOUND')
    ctx.c = { ...ctx.c, sensitive:ctx.c.sensitive || s.sensitive }
    const roots = resolveRoots(ctx, values.roots, s)
    if (['next','status','report'].includes(action)) {
      const { effective: settings, reductions } = intersect(ctx,s)
      budgetReductions = reductions
      let actions = nextActions(s), blockedReason
      const next = actions[0]
      if (next && !['verify_worker','paused'].includes(next.type)) {
        try { restrictions(ctx,s,structuredClone(next),settings,available,at,roots) }
        catch (e) { blockedReason = e.message; actions = [{ type:'paused', reason:blockedReason }] }
      }
      return { campaignId, campaignRev:s.campaignRev, actions, blockedReason, partial, pending,
        effective:settings, budgetReductions, ...(action === 'next' ? {} : { snapshot:s }),
        ...(action === 'report' ? { events } : {}) }
    }
    check(['submit','pause','resume','stop'].includes(action),'INVALID_ACTION')
    const body = action === 'submit' ? JSON.parse(fs.readFileSync(0,'utf8').replace(/^\uFEFF/,'')) : control(action,rest,s)
    command = { schemaVersion:1, campaignId, ...body }
    check(command.campaignId === campaignId && command.type !== 'campaign_started','INVALID_COMMAND')
    if (values.reviewLink !== undefined) {
      check(['run_linked','worker_reserved','fix_assigned'].includes(command.type),
        'INVALID_REVIEW_LINK_TARGET')
      command.smartReviewLink = structuredClone(values.reviewLink)
    }
    if (values.reportCheck !== undefined) {
      check(command.type === 'review_submitted', 'INVALID_REPORT_CHECK_TARGET')
      command.reportCheck = checkReport(values.reportCheck)
    }
    const original = events.find(e => e.commandId === command.commandId)
    if (original) {
      // Only restore fields generated by the CLI. The store compares the
      // complete command, including the original expected revision.
      if (['snapshot_sealed','fixes_completed'].includes(command.type)) {
        if (!('version' in command)) command.version = original.version
        if (original.rootVersions && !('rootVersions' in command)) command.rootVersions = original.rootVersions
      }
      if (command.type === 'run_linked' && !('route' in command)) command.route = original.route
      if (action === 'resume') {
        command.resumeState = original.resumeState
        if (original.settings && !('settings' in command)) command.settings = original.settings
        if (original.budgetAuthorization !== undefined && !('budgetAuthorization' in command))
          command.budgetAuthorization = original.budgetAuthorization
      }
      if (original.smartReviewLink && command.smartReviewLink === undefined)
        command.smartReviewLink = structuredClone(original.smartReviewLink)
    } else {
      check(command.expectedRev === s.campaignRev,'STALE_REVISION')
      for (const run of s.runs.filter(r => !r.closed)) {
        const file = nativeFile(ctx,run.runId)
        check(fs.existsSync(file),'MISSING_NATIVE_RUN')
        const native = ctx.read(file)
        check(native.reviewLink?.campaignId === campaignId && native.run === run.runId,'RUN_CONFLICT')
        if (native.action === 'takeover') check(['paused','worker_finished','budget_updated'].includes(command.type)
          || command.type === 'run_closed' && command.runId === run.runId && command.outcome === 'takeover','TAKEOVER')
        if (native.pending && command.runId === run.runId && command.type === 'run_closed')
          check(!['verified','review_rejected'].includes(command.outcome),'PENDING_HELP')
      }
      const grant = action === 'resume' ? (values.authorizeIncrease ?? false) : false
      let maxMinutes
      if (Object.hasOwn(values, 'maxMinutes')) {
        maxMinutes = values.maxMinutes
        const authorized = grant === true || (Array.isArray(grant) && grant.includes('budget.maxMinutes'))
        check(authorized, 'BUDGET_CHANGE_NOT_AUTHORIZED')
        const existing = s.settings.budget.maxMinutes
        check(existing !== null && Number.isSafeInteger(existing) && maxMinutes > existing,
          'MAX_MINUTES_NOT_INCREASED at budget.maxMinutes')
      }
      const { effective: settings, reductions } = intersect(ctx,s,grant,maxMinutes)
      budgetReductions = reductions
      policy = restrictions(ctx,s,command,settings,available,at,roots)
      if (command.type === 'resumed' && !equal(settings.budget,s.settings.budget)) {
        command.settings = { ...structuredClone(s.settings), budget: structuredClone(settings.budget) }
        if (grant) command.budgetAuthorization = grant
      }
      if (command.type === 'run_linked') check(!fs.existsSync(nativeFile(ctx,command.runId)),'RUN_CONFLICT')
      if (['worker_reserved','run_closed'].includes(command.type))
        check(fs.existsSync(nativeFile(ctx,command.runId)),'MISSING_NATIVE_RUN')
    }
  }
  const supervisorId = ctx.hashRawId(process.env.CODEX_THREAD_ID) ?? undefined
  const result = submitCommand({ ...options, at, command, supervisorId })
  if (starting) ctx.registerProjectFast()
  if (command.type === 'run_linked' && !policy && !fs.existsSync(nativeFile(ctx,command.runId))) {
    policy = routing(ctx.c,available,s.task)
    check(s.policyRef === ctx.policyHash(ctx.c),'POLICY_CHANGED')
  }
  projectRun(ctx,result,policy)
  let assistanceWarning
  try {
    const assistance = recordReviewAssistance(ctx, {
      before: s ?? null,
      command,
      result,
    })
    if (assistance.warnings?.length) assistanceWarning = assistance.warnings.join(',')
  } catch (error) {
    assistanceWarning = error.code ?? error.message
  }
  if (command.type === 'closed' && command.outcome === 'accepted')
    ctx.ensureSessionMarker?.()
  return { ...result, delegate:command.type === 'worker_reserved' && !result.replayed,
    budgetReductions, actions:result.replayed ? [] : nextActions(result.snapshot),
    ...(assistanceWarning ? { assistanceWarning } : {}) }
}
