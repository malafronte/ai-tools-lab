import {catalog, categories, levelCount, routesAt} from './engine.mjs'
import defaults from './defaults.json' with { type: 'json' }

// Un solo esito per assegnazione. Le correzioni nello stesso turno non
// generano nuovi campioni. Ogni esito è salvato insieme alla revisione.
export function observe(before,after,event,now=Date.now(),cost) {
  const replaced = after.action === 'replace'
  const ended = replaced || after.action === 'takeover'
  const correction = ['help','failed','stalled','reply'].includes(event)
  const assisted = Boolean(before.assisted || correction)
  let outcome
  if (event === 'verified') outcome = assisted ? 'assisted' : 'autonomous'
  else if (ended && (event === 'failed' || event === 'stalled' || (correction && before.assisted)))
    outcome = 'failed'
  const observations = [...(before.observations ?? [])]
  if (outcome) observations.push({attempt:before.attempt,outcome,at:now,cost})
  return {...after,observations,assisted:!replaced && assisted}
}

export function* observations(records,days,now=Date.now(),available=catalog) {
  const cutoff = now - days * 86400000
  for (const s of records) {
    if (!Array.isArray(s?.observations) || !Array.isArray(s.routes)) continue
    if (typeof s.role !== 'string' || !Object.hasOwn(defaults.profiles.Economy.roles,s.role)
        || !Number.isInteger(s.score) || s.score<0 || s.score>=levelCount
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
      if (!route || typeof route.model !== 'string' || !Object.hasOwn(available,route.model)
          || !available[route.model].includes(route.effort)) continue
      seen.add(attempt)
      const {role,score,risk} = s
      const {model,effort} = route
      const stage = attempt === 1 ? 'initial' : 'replacement'
      const cost = Number.isFinite(item.cost) && item.cost>=0 ? item.cost : undefined
      yield {run:s.run,attempt,role,category,score,risk,model,effort,stage,at:item.at,outcome,cost}
    }
  }
}

export function summarize(records,days,now=Date.now(),available=catalog) {
  const rows = new Map()
  for (const {role,category,score,risk,model,effort,stage,outcome,cost} of observations(records,days,now,available)) {
      const key = JSON.stringify([role,category,score,risk,model,effort,stage])
      if (!rows.has(key)) rows.set(key,{role,category,score,risk,model,effort,stage,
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
    verifiedRate:(r.autonomous+r.assisted)/r.samples,
    successEstimate:(r.autonomous+r.assisted+1)/(r.samples+2),
    meanCost:r.costSamples ? r.totalCost/r.costSamples : null,
    autonomousRate:r.autonomous/r.samples,
    // Una riuscita e un insuccesso virtuali attenuano i piccoli campioni.
    estimate:(r.autonomous+1)/(r.samples+2)
  }))
}

export function selectedRoutes(c,s,level) {
  const routes = routesAt(c,s.role,s.risk,level)
  if (level>=s.score) return routes
  // Se la scorciatoia fallisce riparti dal livello teorico.
  return [routes[0],...s.routes.filter(r=>r.model!==routes[0].model || r.effort!==routes[0].effort)]
}

export function recommend(c,s,rows,getGlobal=()=>[],ratings=[]) {
  if (!c.learning.enabled || s.profile !== 'Adaptive') return s
  const {score,role,risk} = s
  const min = c.learning.minSamples
  const levels = c.profiles.Adaptive.levels
  const evidence = []
  function candidate(level) {
    const {model,effort} = routesAt(c,role,risk,level)[0]
    const required = score-level>1 ? 2*min : min
    const matches = r=>r.role===role && (r.category ?? 'general')===(s.category ?? 'general') &&
      r.risk===risk && r.stage==='initial' &&
      r.model===model && r.effort===effort
    const local = rows.find(r=>matches(r) && r.score===score)
    let row = local
    let source = 'project'
    if (c.learning.global && (local?.samples ?? 0)<required) {
      // L'archivio globale contiene anche gli esiti locali sincronizzati.
      // Si sceglie una sola popolazione per evitare di contarli due volte.
      const pool = getGlobal().filter(matches)
      const exact = pool.find(r=>r.score===score)
      if (exact?.samples >= required) {
        row = exact
        source = 'global'
      } else {
        const nearby = pool.filter(r=>Math.abs(r.score-score)<=1 && (level>=score || r.score>=score))
        const samples = nearby.reduce((n,r)=>n+r.samples,0)
        if (samples >= 2*min) {
          const sum = key=>nearby.reduce((n,r)=>n+(r[key] ?? 0),0)
          const autonomous = sum('autonomous')
          const assisted = sum('assisted')
          const costSamples = sum('costSamples')
          row = {samples,assisted,estimate:(autonomous+1)/(samples+2),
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
    const satisfaction = ratings.find(r=>r.model===model && r.effort===effort && r.category===s.category && r.role===role)
    const item = {level,model,effort,source,required,localSamples:local?.samples ?? 0,
      samples:row?.samples ?? 0,estimate:row?.estimate ?? null,enough,
      success:row?.successEstimate ?? null,cost,costSource:measured?'observed':'configured',
      satisfaction:satisfaction?.rating ?? null, ratingWeight:satisfaction?.weight ?? 0,
      helpRate:row ? row.assisted/row.samples : 0}
    evidence.push(item)
    return item
  }
  const base = candidate(score)
  if (risk===0) for(let i=0;i<score;i++) candidate(i)
  const higher = score+1<levelCount ? candidate(score+1) : null
  const eligible = evidence.filter(r=>r.enough && (r.level===score ||
    (r.level>score ? base.enough : r.estimate >= (score-r.level>1 ? 0.9 : 0.85))))
  for (const r of eligible) {
    const retryCost = r.level<score ? base.cost
      : (evidence.find(e=>e.level===r.level+1)?.cost ?? levels[r.level+1]?.cost ?? r.cost)
    r.expectedCost = r.cost + r.helpRate*c.learning.helpCost + (1-r.success)*retryCost
  }
  const best = Math.max(...eligible.map(r=>r.success))
  const gap = c.learning.maxSuccessGapPct/100
  const finalists = eligible.filter(r=>r.success+gap>=best)
  const compareRatings = finalists.length>1 && finalists.every(r=>r.ratingWeight>=2)
  finalists.sort((a,b)=>(compareRatings ? b.satisfaction-a.satisfaction : 0) ||
    a.expectedCost-b.expectedCost || b.success-a.success)
  let level = finalists[0]?.level ?? score
  let reason = !finalists.length ? 'insufficient_data' : level===score ? 'keep'
    : finalists.length>1 ? 'lower_expected_cost' : 'higher_success'
  if (compareRatings && finalists[0].satisfaction>finalists.at(-1).satisfaction)
    reason='user_preference'
  if (level===score && base.enough && base.success<0.6 && higher && !higher.enough) {
    level++
    reason='low_success'
  }
  return {...s,routes:selectedRoutes(c,s,level),feedback:{level,reason,evidence}}
}
