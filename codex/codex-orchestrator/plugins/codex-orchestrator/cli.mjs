import fs from 'node:fs'
import {join,dirname,resolve} from 'node:path'
import {homedir} from 'node:os'
import {randomUUID,createHash} from 'node:crypto'
import {check, resolveConfig, plan, advance, models, categories, levelCount, upgrade, isProvider,
  policyKeys, automaticCeiling, requirements, missing, applyPatch, swapModel} from './engine.mjs'
import {update,weigh,ratings} from './preferences.mjs'
import {observe,recommend,summarize,observations,selectedRoutes} from './learning.mjs'

const cwd = process.cwd()
let root = cwd, standalone
while (!fs.existsSync(join(root,'.git'))) {
  if (fs.existsSync(join(root,'.orchestrator','config.json'))) standalone ??= root
  if (root === dirname(root)) {root = standalone ?? cwd; break}
  root = dirname(root)
}
const paths = {
  global: resolve(process.env.CODEX_HOME || join(homedir(),'.codex'),'orchestrator','config.json'),
  project: join(root,'.orchestrator','config.json')
}
function rejectLink(file) {
  check(!fs.lstatSync(file,{throwIfNoEntry:false})?.isSymbolicLink(),'Percorso collegato non consentito ' + file)
}
rejectLink(dirname(paths.project))
rejectLink(paths.project)
const dir = join(root,'.orchestrator','runs')
const shared = join(dirname(paths.global),'history')
rejectLink(dir)
rejectLink(dirname(paths.global))
rejectLink(paths.global)
const read = p => JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''))
const optional = p => fs.existsSync(p) ? read(p) : {}
const json = o => JSON.stringify(o,null,2)+'\n'
function save(file, value, raw = false) {
  fs.mkdirSync(dirname(file),{recursive:true})
  const tmp = file+'.'+randomUUID()+'.tmp'
  fs.writeFileSync(tmp,raw ? value : json(value),{flag:'wx',mode:0o600})
  try { fs.renameSync(tmp,file) } finally { fs.rmSync(tmp,{force:true}) }
}
// Il consenso non viaggia con il repository. Un clone parte senza permessi locali.
const approvalFile=join(dirname(paths.global),'provider-approvals',hash(fs.realpathSync(root))+'.json')
function approval() {
  rejectLink(dirname(approvalFile))
  rejectLink(approvalFile)
  return optional(approvalFile)
}
function encodeSettings(config,nested) {
  if(!nested) return config
  const result={...config},providerPolicy={}
  for(const [key,field] of Object.entries(policyKeys)) {
    if(Object.hasOwn(result,field)) providerPolicy[key]=result[field]
    delete result[field]
  }
  return {...result,providerPolicy}
}
function settings(command,scope,args) {
  check(Object.hasOwn(paths,scope),'Indicare global o project')
  const file = paths[scope]
  if(command === 'init' && fs.existsSync(file)) return {file,created:false}
  const input=command==='import' ? read(args[0]) : optional(file)
  const nested=Object.hasOwn(input,'providerPolicy') || ['set','unset'].includes(command) && args[0]?.startsWith('providerPolicy.')
  if(['set','unset'].includes(command) && args[0]?.startsWith('providerPolicy.')) {
    const key=args[0].slice('providerPolicy.'.length)
    check(Object.hasOwn(policyKeys,key),'Chiave providerPolicy sconosciuta')
    args[0]=policyKeys[key]
  }
  const cfg=upgrade(input)
  if(command==='model') {
    const [op,id,efforts,cost]=args
    check(['add','remove'].includes(op) && id && !/\s/.test(id),'Usare model add ID EFFORT,... [COSTO] o model remove ID')
    cfg.externalCatalog=(cfg.externalCatalog ?? []).filter(m=>m.id!==id)
    if(op==='add') cfg.externalCatalog.push({id,efforts:efforts?.split(','),cost:cost===undefined ? undefined : Number(cost)})
    else if(cfg.externalModels) cfg.externalModels=cfg.externalModels.filter(m=>m!==id)
  } else if (['set','unset','assign'].includes(command)) {
    if(command==='assign') {
      const [path,id,effort]=args
      check(args.length===3 && /^profiles\.(Adaptive\.levels\.[0-7]|(Economy|Balanced|Performance)\.roles\.\w+|(Adaptive|Economy|Balanced|Performance)\.supervisor)$/.test(path),
        'Usare assign global|project profiles.PROFILO.PERCORSO ID EFFORT')
      check(!path.endsWith('.supervisor') || !isProvider(id),'Supervisore solo OpenAI')
    }
    const keys = args[0]?.split('.')
    check(keys?.every(k=>/^[a-zA-Z0-9]+$/.test(k) && !Object.hasOwn(Object.prototype,k)), 'Chiave non valida')
    let target = cfg
    for (const k of keys.slice(0,-1)) {
      target = target[k] ??= k === 'levels' ? Array.from({length:levelCount},()=>({})) : {}
    }
    const key = keys.at(-1)
    if(command === 'assign') {
      const [,id,effort]=args
      const row=target[key] ??= {}
      if(isProvider(id)) Object.assign(row,{external:id,externalEffort:effort})
      else Object.assign(row,{model:id,effort})
    } else if(command === 'unset') delete target[key]
    else {
      check(args.length === 2,'Indicare chiave e valore')
      const v = args[1]
      target[key] = /^(true|false|null|[0-9]+(?:\.[0-9]+)?)$/.test(v) ? JSON.parse(v)
        : key === 'externalModels' ? v.split(',').filter(Boolean) : v
    }
  }
  const updated=encodeSettings(cfg,nested)
  let grant
  if(scope === 'global') resolveConfig(updated)
  else {
    const global=optional(paths.global)
    resolveConfig(global,updated)
    if(command==='import' || (['set','unset'].includes(command) && ['externalModels','maxExternalRisk'].includes(args[0]))) {
      const previous=approval()
      const inherited=resolveConfig(global)
      // Cambiare una chiave non autorizza automaticamente le altre.
      const ids=command==='import' || args[0]==='externalModels' ? cfg.externalModels ?? [] : previous.allowedModels ?? []
      const risk=command==='import' || args[0]==='maxExternalRisk' ? cfg.maxExternalRisk ?? 0 : previous.maxExternalRisk ?? 0
      const allowedModels=cfg.externalModels ?? inherited.externalModels
      const approved=ids.filter(id=>allowedModels.includes(id))
      if(risk===1 && (command==='import' || args[0]==='maxExternalRisk'))
        for(const id of inherited.externalModels) if(allowedModels.includes(id) && !approved.includes(id)) approved.push(id)
      grant={allowedModels:approved,maxExternalRisk:risk}
    }
  }
  if(fs.existsSync(file)) {
    rejectLink(file+'.bak')
    save(file+'.bak',fs.readFileSync(file,'utf8'),true)
  }
  save(file,updated)
  if(grant) {
    try {save(approvalFile,grant)}
    catch(e) {throw Error('Configurazione salvata, autorizzazione locale non aggiornata. Controllare status e ripetere il comando. '+e.message)}
  }
  return {file,updated,...(grant ? {projectGrant:grant} : {})}
}
function* history(global=false) {
  const folder = global ? shared : dir
  rejectLink(folder)
  if (!fs.existsSync(folder)) return
  const pattern = global ? /^[a-f0-9]{64}\.json$/ : /^[0-9a-f-]{36}\.json$/
  for (const entry of fs.readdirSync(folder,{withFileTypes:true})) {
    if (!entry.isFile() || !pattern.test(entry.name)) continue
    try {
      const state = read(join(folder,entry.name))
      if (global) {
        if (!['initial','replacement'].includes(state?.stage)) continue
        const {role,category,score,risk,model,effort,stage,at,outcome,cost}=state
        const attempt = stage==='initial' ? 1 : 2
        yield {role,category,score,risk,routes:Array(attempt).fill({model,effort}),observations:[{attempt,at,outcome,cost}]}
      } else if (state?.run+'.json' === entry.name) yield state
    } catch (e) {
      if (!(e instanceof SyntaxError) && e.code !== 'ENOENT') throw e
      console.error('Registro ignorato',entry.name)
    }
  }
}
function publish(record) {
  rejectLink(shared)
  const {run,attempt,...sample}=record
  // La chiave stabile rende idempotenti le sincronizzazioni ripetute.
  save(join(shared,hash([run,attempt])+'.json'),sample)
}
function prepareDir() {
  fs.mkdirSync(dir,{recursive:true})
  if(!fs.existsSync(join(dir,'.gitignore'))) fs.writeFileSync(join(dir,'.gitignore'),'*\n',{flag:'wx'})
}
function prefPath(scope) {
  check(['project','global'].includes(scope),'Usare project o global')
  const file=join(scope==='global' ? dirname(paths.global) : dir,'preferences.json')
  rejectLink(file)
  return file
}
function entries(scope) {
  const file=prefPath(scope)
  return fs.existsSync(file) ? read(file) : []
}
function change(scope,args,c) {
  const file=prefPath(scope)
  if(scope==='project') prepareDir()
  else fs.mkdirSync(dirname(file),{recursive:true})
  const lock=file+'.lock'
  const fd=fs.openSync(lock,'wx')
  try {
    const data=entries(scope)
    const result=update(data,args,c,id=>{
      check(/^[0-9a-f-]{36}$/.test(id),'ID ciclo non valido')
      const path=join(dir,id+'.json')
      rejectLink(path)
      return read(path)
    })
    if(!result.unchanged) save(file,data)
    return result
  } finally { fs.closeSync(fd); fs.unlinkSync(lock) }
}
function hook(c) {
  if(!c.enabled || !c.feedback.implicit) return {}
  const input=JSON.parse(fs.readFileSync(0,'utf8'))
  if(input.hook_event_name!=='UserPromptSubmit' || !input.session_id || input.agent_id) return {}
  const marker=join(dir,'session-'+hash(input.session_id))
  if(!fs.existsSync(marker)) return {}
  // Il promemoria funziona anche quando il registro è in sola lettura.
  try {rejectLink(marker); save(marker,{lastHookAt:Date.now()})} catch {}
  return {hookSpecificOutput:{hookEventName:'UserPromptSubmit',
    additionalContext:'Se il messaggio utente contiene un giudizio sul lavoro di Codex Orchestrator in questa chat, applica la skill orchestrator-feedback. Ignora silenzio, ambiguità, citazioni e ampliamenti del compito. Non salvare chat o dati sensibili. Rispetta eventuali richieste di non memorizzare.'}}
}
function main([cmd='status', ...args]) {
  if(['init','set','unset','import','assign'].includes(cmd)) return settings(cmd,args[0],args.slice(1))
  if(cmd==='model' && args[0]!=='list') return settings('model','global',args)
  const global=optional(paths.global)
  const globalSwap=cmd==='swap' && args[0]==='global'
  const c=globalSwap ? resolveConfig(global) : resolveConfig(global,optional(paths.project),approval())
  const catalog=models(c)
  if(cmd==='hook') return hook(c)
  if(cmd==='model') return {catalog:c.externalCatalog,allowed:c.externalModels,openaiOnly:c.openaiOnly}
  if(cmd==='check') {
    // ID=effort,effort per ogni modello disponibile nella sessione; un ID
    // senza effort usa quelli del catalogo.
    const given = args.map(a => {
      const [id, list] = a.split('=')
      return [id, list ? list.split(',').filter(Boolean) : undefined]
    })
    check(given.every(([id]) => id && !/\s|=/.test(id)),'Usare check ID=EFFORT[,EFFORT]…')
    const available = Object.fromEntries(given.map(([id, list]) => [id, list ?? catalog[id] ?? []]))
    if (!given.length) return {profile:c.profile, required:requirements(c)}
    const absent = missing(c, available)
    return {profile:c.profile, ok:!absent.some(r => r.profile===c.profile), missing:absent, available, catalog}
  }
  if(cmd==='swap') {
    const [scope, oldId, newId, ...pairs] = args
    check(Object.hasOwn(paths,scope) && oldId && newId,'Usare swap global|project VECCHIO NUOVO [VECCHIO=NUOVO…]')
    const mapping = Object.fromEntries(pairs.map(p => {
      const [from, to] = p.split('=')
      check(from && to,'Mappatura effort nel formato vecchio=nuovo')
      return [from, to]
    }))
    const patch = swapModel(c, oldId, newId, mapping)
    if (scope === 'project' && isProvider(newId)) {
      check(!c.openaiOnly && c.externalModels.includes(newId),
        'Provider esterno non autorizzato nel progetto: verificare providerPolicy e il blocco globale')
    }
    // Una sostituzione non concede mai nuovi permessi di invio.
    const current=optional(paths[scope])
    const own = upgrade(current).externalModels
    if (isProvider(oldId) && oldId!==newId && own?.includes(oldId)) {
      patch.externalModels = own.filter(m=>m!==oldId)
    }
    const updated = encodeSettings(applyPatch(upgrade(current),patch),Object.hasOwn(current,'providerPolicy'))
    if(scope === 'global') resolveConfig(updated)
    else resolveConfig(optional(paths.global),updated)
    if (fs.existsSync(paths[scope])) {
      rejectLink(paths[scope]+'.bak')
      save(paths[scope]+'.bak',fs.readFileSync(paths[scope],'utf8'),true)
    }
    save(paths[scope],updated)
    return {file:paths[scope],patch}
  }
  if(cmd==='feedback') return change(args[0],args.slice(1),c)
  if(cmd==='preferences') {
    const [scope,op='list',...rest]=args
    if(['edit','delete','archive','restore'].includes(op)) return change(scope,[op,...rest],c)
    check(op==='list','Usare list, edit, archive, restore o delete')
    const items=weigh(entries(scope),c).filter(e=>!rest.length || e.category===rest[0])
    return {scope,items,ratings:ratings(items)}
  }
  const stats=global=>summarize(history(global),c.learning.lookbackDays,Date.now(),catalog)
  const p = c.profiles[c.profile]
  const summary = {paths,automaticCeiling:c.profile==='Adaptive'?automaticCeiling:undefined,enabled:c.enabled,profile:c.profile,supervisor:p.supervisor,parallel:p.parallel,
    globalOpenaiOnly:resolveConfig(global).openaiOnly,providerApprovalRequired:!!c.providerApprovalRequired,
    providerPolicy:{openaiOnly:c.openaiOnly,allowedModels:c.externalModels,maxExternalRisk:c.maxExternalRisk},
    openaiOnly:c.openaiOnly,externalModels:c.externalModels,maxExternalRisk:c.maxExternalRisk,loop:c.loop,learning:c.learning,feedback:c.feedback}
  if(cmd==='status') return summary
  if(cmd==='show') return c
  if(cmd==='doctor') {
    const thread=process.env.CODEX_THREAD_ID
    const marker=thread && join(dir,'session-'+hash(thread))
    if(marker) rejectLink(marker)
    const hook={threadKnown:Boolean(thread),started:Boolean(marker && fs.existsSync(marker)),
      lastHookAt:marker ? optional(marker)?.lastHookAt ?? null : null,enabled:c.enabled && c.feedback.implicit}
    return {...summary,node:process.version,catalog,categories,required:requirements(c),hook}
  }
  if(cmd==='categories') return categories
  if(cmd==='stats' || cmd==='report') {
    const global = args[0]==='global'
    if (global) {
      check(c.learning.global,'Storico globale disattivato')
      args.shift()
    }
    const [role,category]=args
    check(args.length<=2 && (!category || categories.includes(category)),'Usare stats [global] [RUOLO] [CATEGORIA]')
    const rows = stats(global)
    const filtered=rows.filter(r=>(!role || role===r.role) && (!category || category===r.category))
    const scope=global?'global':'project'
    if(cmd==='report') return {scope,performance:filtered.map(r=>({...r,
      sufficient:r.samples>=c.learning.minSamples,
      costCoverage:r.costSamples/r.samples})).sort((a,b)=>a.category.localeCompare(b.category) ||
        a.stage.localeCompare(b.stage) || b.successEstimate-a.successEstimate)}
    return {scope,learning:c.learning,rows:filtered}
  }
  if(cmd==='sync') {
    check(c.learning.enabled && c.learning.global,'Sincronizzazione disattivata')
    let synced=0
    for (const record of observations(history(),c.learning.lookbackDays,Date.now(),catalog)) {
      publish(record)
      synced++
    }
    return {synced}
  }
  if(cmd==='plan' || cmd==='start') {
    const sensitive=args.includes('--sensitive')
    args=args.filter(a=>a!=='--sensitive')
    const flags=args.filter(a=>a.startsWith('--level'))
    check(flags.length===0 || flags.length===1 && /^--level=[67]$/.test(flags[0]),'Usare --level=6 o --level=7 una sola volta')
    const requestedLevel=flags.length ? Number(flags[0].slice(8)) : undefined
    args=args.filter(a=>!a.startsWith('--level'))
    check(args.length===4 || args.length===5,'Indicare ruolo, complessità, rischio, incertezza e categoria facoltativa')
    let s = plan(c,args[0],...args.slice(1,4).map(Number),args[4],requestedLevel)
    if(sensitive && s.risk<2) s=plan(c,s.role,s.complexity,2,s.uncertainty,s.category,requestedLevel)
    const prefs=weigh([...entries('project'),...entries('global')],c)
      .filter(e=>e.category===s.category && e.weight>0)
    const preferences=prefs.filter(e=>e.summary).slice(0,5).map(({summary,dimension,source})=>({summary,dimension,source}))
    if (c.learning.enabled && c.profile === 'Adaptive') {
      let globalRows
      const getGlobal = () => {
        try { return globalRows ??= stats(true) }
        catch(e) {
          console.error('Storico globale non disponibile, uso quello locale.',e.message)
          return globalRows = []
        }
      }
      const local=stats(false)
      const rate=c.learning.explorationPct
      const budget=c.learning.explorationBudget
      let explore=false
      if(cmd==='start' && s.risk===0 && rate && budget && Math.random()*100<rate) {
        prepareDir()
        const file=join(dir,'exploration.json')
        rejectLink(file)
        const lock=file+'.lock'
        const fd=fs.openSync(lock,'wx')
        try {
          const used=optional(file).used ?? 0
          check(Number.isSafeInteger(used) && used>=0,'Contatore esplorazione non valido')
          if(used<budget) {
            const trial=recommend(c,s,local,getGlobal,ratings(prefs),true)
            if(trial.feedback.reason==='exploration') {
              save(file,{used:used+1})
              s=trial
              explore=true
            }
          }
        } finally {fs.closeSync(fd); fs.unlinkSync(lock)}
      }
      if(!explore) s=recommend(c,s,local,getGlobal,ratings(prefs))
    }
    if(cmd==='plan') return {...s,preferences}
    prepareDir()
    if(process.env.CODEX_THREAD_ID) {
      const marker=join(dir,'session-'+hash(process.env.CODEX_THREAD_ID))
      if(!fs.existsSync(marker)) save(marker,true)
    }
    const run = randomUUID()
    const state = {...s,run,policy:policyHash(c)}
    save(join(dir,run+'.json'),state)
    return {...output(state),preferences}
  }
  check(['event','state'].includes(cmd),'Comando sconosciuto')
  const [run,rev,event,...extra] = args
  const id = extra.find(arg=>!arg.startsWith('--cost='))
  const costArg = extra.find(arg=>arg.startsWith('--cost='))
  const cost = costArg === undefined ? undefined : Number(costArg.slice(7))
  check(cost===undefined || (costArg.length>7 && Number.isFinite(cost) && cost>=0),'Costo non valido')
  check(/^[0-9a-f-]{36}$/.test(run),'ID ciclo non valido')
  const file = join(root,'.orchestrator','runs',run+'.json')
  const lock = file+'.lock'
  const fd = fs.openSync(lock,'wx')
  try {
    let s = read(file)
    check(s.run === run && s.policy === policyHash(c),'Configurazione cambiata. Riesaminare il task.')
    // Congela la scelta iniziale anche se altri worker terminano nel frattempo.
    const baseline = plan(c,s.role,s.complexity,s.risk,s.uncertainty,s.category,s.requestedLevel)
    const {score} = baseline
    const level = s.feedback?.level ?? baseline.initialLevel ?? score
    check(score===s.score && Number.isInteger(level) && level>=0 && level<levelCount &&
      (s.profile!=='Adaptive' ? level===score : s.requestedLevel!==undefined ? level===s.requestedLevel :
        level<=automaticCeiling && (level>=baseline.initialLevel || s.risk===0) && level<=score+1) &&
      json(s.routes)===json(selectedRoutes(c,baseline,level,s.feedback?.order)),'Piano incoerente')
    if(cmd==='event') {
      check(String(s.rev)===rev,'Revisione superata. Leggere state.')
      const next = advance(c,s,event,id)
      const previous = s.observations?.length ?? 0
      s = c.learning.enabled ? observe(s,next,event,Date.now(),cost) : next
      save(file,s)
      if (c.learning.global && s.observations?.length > previous) {
        try {
          for (const record of observations([{...s,observations:s.observations.slice(previous)}],c.learning.lookbackDays,Date.now(),catalog))
            publish(record)
        } catch(e) {
          return {...output(s),warning:'Esito salvato solo nel progetto. Riprovare con sync. '+e.message}
        }
      }
    }
    return output(s)
  } finally { fs.closeSync(fd); fs.unlinkSync(lock) }
}
function hash(c) {return createHash('sha256').update(json(c)).digest('hex')}
function policyHash({feedback,...policy}) {return hash(policy)}
function output(s) {
  const {routes,policy,observations,assisted,...state} = s
  return {...state,current:routes[s.attempt-1]}
}
try {process.stdout.write(json(main(process.argv.slice(2))))}
catch(e) {
  if(process.argv[2]==='hook') process.stdout.write('{}')
  else {console.error(e.message);process.exitCode=1}
}
