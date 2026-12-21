import {minimumLevel, reviewRoute, automaticCeiling, isProvider, catalog, categories, levelCount, routesAt} from './engine.mjs'
import defaults from './defaults.json' with { type: 'json' }

export const phases = Object.freeze(['development', 'test', 'review', 'fix', 'supervision'])

// Un modello può avere lo stesso nome presso provider diversi. Il provider
// esplicito delle rotte di review prevale; i record storici lo ricavano
// dall'ID completo provider/modello, con OpenAI come default compatibile.
export function providerOf(route) {
  if (typeof route === 'string') route = { model: route }
  if (route && typeof route.provider === 'string' && route.provider) return route.provider
  const model = route?.model
  if (typeof model !== 'string' || !model) return undefined
  const slash = model.indexOf('/')
  return slash > 0 ? model.slice(0, slash) : 'openai'
}

export function normalizePhase(value, fallback = 'development') {
  return typeof value === 'string' && phases.includes(value) ? value : fallback
}

export function sampleIdentity({provider,model,effort,phase}) {
  return [provider ?? 'unknown',model,effort,normalizePhase(phase)].join('|')
}

function sameRoute(a, b) {
  return a?.model === b?.model && a?.effort === b?.effort && providerOf(a) === providerOf(b)
}

function availableRoute(available, model, effort, provider) {
  if (Object.hasOwn(available, model) && available[model].includes(effort)) return true
  return typeof provider === 'string' && !model.includes('/')
    && Object.hasOwn(available, provider + '/' + model)
    && available[provider + '/' + model].includes(effort)
}

// Un solo esito per assegnazione. Le correzioni nello stesso turno non
// generano nuovi campioni. Ogni esito è salvato insieme alla revisione.
export function observe(before,after,event,now=Date.now(),cost) {
  const replaced = after.action === 'replace'
  const ended = replaced || after.action === 'takeover'
  const reviewRejected = event === 'review_rejected' && after.action === 'review_rejected'
  const correction = ['help','failed','stalled','reply'].includes(event)
  const assisted = Boolean(before.assisted || correction)
  let outcome
  if (event === 'verified') outcome = assisted ? 'assisted' : 'autonomous'
  // review_rejected è terminale per i soli run gestiti dal ciclo di review:
  // registra un solo esito negativo dell'assegnazione, senza passare da failed.
  else if (reviewRejected) outcome = 'failed'
  else if (ended && (event === 'failed' || event === 'stalled' || (correction && before.assisted)))
    outcome = 'failed'
  const observations = [...(before.observations ?? [])]
  const attempt = before.attempt
  const route = before.routes?.[attempt-1]
  const provider = providerOf(route)
  const phase = normalizePhase(before.phase ?? route?.phase)
  // La ripetizione dello stesso esito non deve aggiungere campioni né
  // modificare le statistiche: vince la prima osservazione dell'assegnazione.
  if (outcome && !observations.some(item => item?.attempt === attempt && typeof item.outcome === 'string')) {
    observations.push({
      attempt,outcome,at:now,cost,
      ...(provider !== undefined ? {provider} : {}),
      ...(route?.model !== undefined ? {model:route.model} : {}),
      ...(route?.effort !== undefined ? {effort:route.effort} : {}),
      phase,
    })
  }
  // Lo stato operativo del tentativo è distinto dall'esito di apprendimento:
  // unavailable viene registrato qui senza produrre un'osservazione negativa.
  const executionStatus = event === 'unavailable' ? 'unavailable' : 'executed'
  const attemptExecutions = [...(before.attemptExecutions ?? [])]
  const execution = {
    attempt: before.attempt,
    executionStatus,
    executed: executionStatus !== 'unavailable',
    learningEligible: outcome !== undefined,
    telemetryRequired: executionStatus !== 'unavailable',
    event,
    at: now,
  }
  if (!attemptExecutions.some(item => item?.attempt === execution.attempt
      && item?.event === execution.event && item?.executionStatus === execution.executionStatus
      && item?.at === execution.at))
    attemptExecutions.push(execution)
  return {...after,observations,attemptExecutions,assisted:!replaced && assisted}
}

export function* observations(records,days,now=Date.now(),available=catalog) {
  const cutoff = now - days * 86400000
  const seenSamples = new Set()
  for (const s of records) {
    if (!Array.isArray(s?.observations) || !Array.isArray(s.routes)) continue
    const score = Number.isInteger(s.score) ? s.score : s.level
    if (typeof s.role !== 'string' || !Object.hasOwn(defaults.profiles.Economy.roles,s.role)
        || !Number.isInteger(score) || score<0 || score>=levelCount
        || ![0,1,2].includes(s.risk)) continue
    const category = s.category ?? 'general'
    if (!categories.includes(category)) continue
    const seen = new Set()
    for (const item of s.observations) {
      if (!item || !Number.isInteger(item.at) || item.at < cutoff || item.at > now) continue
      const {attempt,outcome} = item
      if (!Number.isInteger(attempt) || attempt<1 || seen.has(attempt)) continue
      if (!['autonomous','assisted','failed'].includes(outcome)) continue
      const route = s.routes[attempt-1]
      const model = typeof item.model === 'string' ? item.model : route?.model
      const effort = typeof item.effort === 'string' ? item.effort : route?.effort
      const provider = typeof item.provider === 'string' && item.provider
        ? item.provider : providerOf({ provider: route?.provider ?? s.provider, model })
      if (!route || typeof model !== 'string' || typeof effort !== 'string'
          || !availableRoute(available, model, effort, provider)) continue
      const phase = normalizePhase(item.phase ?? route.phase ?? s.phase)
      seen.add(attempt)
      // Gli snapshot ripetuti dello stesso run non duplicano il campione.
      // I record Smart possono usare decisionId/unitId al posto di run.
      const recordKey = typeof s.run === 'string' && s.run ? s.run
        : typeof s.decisionId === 'string' && s.decisionId
          ? s.decisionId + ':' + (typeof s.unitId === 'string' ? s.unitId : '')
          : null
      if (recordKey) {
        const key = recordKey + '\0' + attempt
        if (seenSamples.has(key)) continue
        seenSamples.add(key)
      }
      const {role,risk} = s
      const stage = attempt === 1 ? 'initial' : 'replacement'
      const cost = Number.isFinite(item.cost) && item.cost>=0 ? item.cost : undefined
      yield {run:s.run,attempt,role,category,score,risk,provider,phase,model,effort,stage,at:item.at,outcome,cost}
    }
  }
}

// Intervallo di Wilson al 95% sul tasso verificato, senza pseudo-campioni.
function confidence(n,wins) {
  if(!n) return null
  const z=1.96, q=wins/n, d=1+z*z/n
  const mid=(q+z*z/(2*n))/d
  const half=z*Math.sqrt((q*(1-q)+z*z/(4*n))/n)/d
  return [Math.max(0,mid-half),Math.min(1,mid+half)]
}

export function summarize(records,days,now=Date.now(),available=catalog) {
  const rows = new Map()
  for (const {role,category,score,risk,provider,phase,model,effort,stage,outcome,cost} of observations(records,days,now,available)) {
      const key = JSON.stringify([role,category,score,risk,provider,model,effort,stage,phase])
      if (!rows.has(key)) rows.set(key,{role,category,score,risk,provider,phase,model,effort,stage,
        identity:sampleIdentity({provider,model,effort,phase}),
        samples:0,autonomous:0,assisted:0,failed:0,costSamples:0,totalCost:0})
      const row = rows.get(key)
      row.samples++
      row[outcome]++
      if (cost!==undefined) {
        row.costSamples++
        row.totalCost+=cost
      }
  }
  return [...rows.values()].map(r=>({...r,
    confidence95:confidence(r.samples,r.autonomous+r.assisted),
     verifiedRate:(r.autonomous+r.assisted)/r.samples,
    successEstimate:(r.autonomous+r.assisted+1)/(r.samples+2),
    meanCost:r.costSamples ? r.totalCost/r.costSamples : null,
    autonomousRate:r.autonomous/r.samples,
    // Una riuscita e un insuccesso virtuali attenuano i piccoli campioni.
    estimate:(r.autonomous+1)/(r.samples+2)
  }))
}

function paired(c,s,first) {
  const external = isProvider(first.model)
    || (typeof first.provider === 'string' && first.provider !== 'openai')
  return (s.risk!==2 || c.sensitiveProviders.includes('openai')) && c.mode!=='external-only' && s.profile==='Adaptive' && c.profiles.Adaptive.pairExternalFallback && external
}
function fixedCount(c,s,level,first) {
  if(s.profile==='Adaptive' && c.profiles.Adaptive.reviewAndEscalation) return 2
  return level<s.initialLevel || paired(c,s,first) ? 2 : 1
}

// Riproduce soltanto permutazioni di rotte già autorizzate.
export function selectedRoutes(c,s,level,order) {
  const routes=initialRoutes(c,s,level)
  if(!order) return routes
  const keep=fixedCount(c,s,level,routes[0])
  if(!Array.isArray(order) || order.length!==routes.length || new Set(order).size!==routes.length ||
      order.some((i,j)=>!Number.isInteger(i) || i<0 || i>=routes.length || (j<keep && i!==j)))
    throw Error('Ordine di recupero non valido')
  return order.map(i=>routes[i])
}
function initialRoutes(c,s,level) {
  const routes = routesAt(c,s.role,s.risk,level)
  if (level>=s.initialLevel || c.profiles.Adaptive.reviewAndEscalation) return routes
  // Anche una discesa appresa conserva la riserva OpenAI del livello scelto.
  if(paired(c,s,routes[0])) {
    const pair=routes.slice(0,2)
    return [...pair,...s.routes.filter(r=>!pair.some(x=>sameRoute(x,r)))]
  }
  // Se la scorciatoia fallisce riparti dal livello teorico.
  return [routes[0],...s.routes.filter(r=>!sameRoute(routes[0],r))]
}

// I subentri non alterano la stima di successo del primo worker.
function recovery(c,s,item,local,getGlobal) {
  const {minSamples,helpCost,takeoverCost}=c.learning
  const levels=c.profiles.Adaptive.levels
  const routes=initialRoutes(c,s,item.level)
  const phase=normalizePhase(s.phase)
  const steps=routes.map((route,index)=>{
    const {model,effort}=route
    const provider=providerOf(route)
    const matches=r=>r.stage==='replacement' && r.role===s.role && r.category===s.category &&
      (Number.isInteger(r.score)?r.score:r.level)===s.score && r.risk===s.risk && r.model===model && r.effort===effort &&
      providerOf(r)===provider && normalizePhase(r.phase)===phase && r.samples>=minSamples
    const here=index && local.find(matches)
    const row=index && (here || (c.learning.global && getGlobal().find(matches)))
    const level=levels.find((r,i)=>i>=item.level && (r.model===model && r.effort===effort ||
      r.external===model && (r.externalEffort ?? r.effort)===effort))
    const configured=c.externalCatalog.find(m=>m.id===model)?.cost ?? level.cost
    const measured=row && row.costSamples===row.samples && Number.isFinite(row.meanCost)
    return {index,model,effort,provider,phase,samples:row?.samples ?? 0,source:here?'project':row?'global':'prior',
      cost:measured ? row.meanCost : configured,success:row?.successEstimate ?? 0.5,
      helpRate:row ? row.assisted/row.samples : 0}
  })
  const keep=fixedCount(c,s,item.level,routes[0])
  const ranked=steps.slice(keep).filter(x=>x.samples).sort((a,b)=>b.success-a.success || a.cost-b.cost)
  const ordered=steps.map((x,i)=>i>=keep && x.samples ? ranked.shift() : x)
  item.order=ordered.map(x=>x.index)
  const limit=c.loop.enabled ? Math.min(c.loop.maxAttempts,c.loop.maxCorrections+1,c.loop.maxEvents) : 1
  item.recovery=ordered.slice(1,limit)
  let cost=takeoverCost
  for(const x of item.recovery.toReversed())
    cost=x.cost+x.helpRate*helpCost+(1-x.success)*cost
  if(item.enough) item.expectedCost=item.cost+item.helpRate*helpCost+(1-item.success)*cost
}

export function recommend(c,s,rows,getGlobal=()=>[],ratings=[],explore=false) {
  if (!c.learning.enabled || s.profile !== 'Adaptive') return s
  if(s.requestedLevel!==undefined) return {...s,feedback:{level:s.requestedLevel,reason:'explicit',evidence:[]}}
  if(reviewRoute(c,s.role)) return {...s,feedback:{level:s.initialLevel,reason:'review',evidence:[]}}
  const {score,role,risk,initialLevel} = s
  const phase=normalizePhase(s.phase)
  const min = c.learning.minSamples
  const levels = c.profiles.Adaptive.levels
  const evidence = []
  const levelOf = row => Number.isInteger(row?.score) ? row.score : row?.level
  const bestRow = matches => rows.filter(matches)
    .sort((a,b)=>(b.samples ?? 0)-(a.samples ?? 0))[0]
  // L'archivio globale può contenere gli stessi esiti sincronizzati dal
  // progetto. Le righe duplicate della stessa identità non vanno sommate:
  // si conserva la singola aggregazione più numerosa.
  const uniqueRows = values => {
    const byKey = new Map()
    for (const row of values) {
      const key = JSON.stringify([
        row.role,row.category ?? 'general',levelOf(row),row.risk,row.stage,
        providerOf(row),normalizePhase(row.phase),row.model,row.effort
      ])
      if (!byKey.has(key) || (row.samples ?? 0)>(byKey.get(key).samples ?? 0)) byKey.set(key,row)
    }
    return [...byKey.values()]
  }
  function candidate(level) {
    const first = routesAt(c,role,risk,level)[0]
    if(!first) return null
    const {model,effort} = first
    const provider = providerOf(first)
    const required = score-level>1 ? 2*min : min
    const matches = r=>r.role===role && (r.category ?? 'general')===(s.category ?? 'general') &&
      r.risk===risk && r.stage==='initial' &&
      r.model===model && r.effort===effort && providerOf(r)===provider
      && normalizePhase(r.phase)===phase
    const local = bestRow(r=>matches(r) && levelOf(r)===score)
    let row = local
    let source = 'project'
    if (c.learning.global && (local?.samples ?? 0)<required) {
      // L'archivio globale contiene anche gli esiti locali sincronizzati.
      // Si sceglie una sola popolazione per evitare di contarli due volte.
      const pool = uniqueRows(getGlobal().filter(matches))
      const exact = pool.filter(r=>levelOf(r)===score)
        .sort((a,b)=>(b.samples ?? 0)-(a.samples ?? 0))[0]
      if (exact?.samples >= required) {
        row = exact
        source = 'global'
      } else {
        const nearby = pool.filter(r=>Math.abs(levelOf(r)-score)<=1 && (level>=score || levelOf(r)>=score))
        const samples = nearby.reduce((n,r)=>n+r.samples,0)
        if (samples >= 2*min) {
          const sum = key=>nearby.reduce((n,r)=>n+(r[key] ?? 0),0)
          const autonomous = sum('autonomous')
          const assisted = sum('assisted')
          const costSamples = sum('costSamples')
          row = {samples,autonomous,assisted,estimate:(autonomous+1)/(samples+2),
            successEstimate:(autonomous+assisted+1)/(samples+2),
            costSamples,meanCost:costSamples ? sum('totalCost')/costSamples : null}
          source = 'global_nearby'
        } else if ((exact?.samples ?? 0) > (local?.samples ?? 0)) {
          row = exact
          source = 'global'
        }
      }
    }
    const enough = (row?.samples ?? 0)>=required
    const measured = enough && row.costSamples===row.samples && Number.isFinite(row.meanCost)
    const cost = measured ? row.meanCost : c.externalCatalog.find(m=>m.id===model)?.cost ?? levels[level].cost
    const satisfaction = ratings.find(r=>r.model===model && r.effort===effort && r.category===s.category && r.role===role
      && (r.provider === undefined || providerOf(r) === provider))
    const item = {level,model,effort,provider,phase,source,required,localSamples:local?.samples ?? 0,
      confidence95:row ? confidence(row.samples,row.autonomous+row.assisted) : null,
       samples:row?.samples ?? 0,estimate:row?.estimate ?? null,enough,
      success:row?.successEstimate ?? null,cost,costSource:measured?'observed':'configured',
      satisfaction:satisfaction?.rating ?? null, ratingWeight:satisfaction?.weight ?? 0,
      helpRate:row ? row.assisted/row.samples : 0}
    evidence.push(item)
    return item
  }
  const base = candidate(initialLevel)
  if (risk===0) for(let i=minimumLevel(c,role,score);i<score;i++) candidate(i)
  const higher = score<automaticCeiling ? candidate(score+1) : null
  const eligible = evidence.filter(r=>r.enough && (r.level===initialLevel ||
    (r.level>score ? base.enough : r.estimate >= (score-r.level>1 ? 0.9 : 0.85))))
  for (const r of evidence) recovery(c,s,r,rows,getGlobal)
  const best = Math.max(...eligible.map(r=>r.success))
  const gap = c.learning.maxSuccessGapPct/100
  const finalists = eligible.filter(r=>r.success+gap>=best)
  const compareRatings = finalists.length>1 && finalists.every(r=>r.ratingWeight>=2)
  finalists.sort((a,b)=>(compareRatings ? b.satisfaction-a.satisfaction : 0) ||
    a.expectedCost-b.expectedCost || b.success-a.success)
  let level = finalists[0]?.level ?? initialLevel
  let reason = !finalists.length ? 'insufficient_data' : level===score ? 'keep'
    : finalists.length>1 ? 'lower_expected_cost' : 'higher_success'
  if (compareRatings && finalists[0].satisfaction>finalists.at(-1).satisfaction)
    reason='user_preference'
  if (level===score && base.enough && base.success<0.6 && higher && !higher.enough) {
    level++
    reason='low_success'
  }
  if(explore && risk===0 && c.learning.explorationPct && c.learning.explorationBudget &&
     c.loop.enabled && c.loop.maxAttempts>1 && c.loop.maxCorrections && c.loop.maxEvents>1 && level===score) {
    const trial=evidence.filter(r=>r.level<score && !r.enough && r.cost<base.cost &&
      (r.model!==base.model || r.effort!==base.effort) && (!r.samples || r.success>=0.6))
      .sort((a,b)=>b.level-a.level)[0]
    if(trial) {level=trial.level; reason='exploration'}
  }
  if(score>automaticCeiling) reason='initial_cap'
  const {order}=evidence.find(r=>r.level===level)
  return {...s,routes:selectedRoutes(c,s,level,order),feedback:{level,reason,order,evidence}}
}
