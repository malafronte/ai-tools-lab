import {inspectHookTrust} from './smart/hook-trust.mjs'
import {observedFlags} from './smart/guided.mjs'
import {fileURLToPath} from 'node:url'
import fs from 'node:fs'
import {isDeepStrictEqual} from 'node:util'
import {join,dirname,resolve,relative,isAbsolute} from 'node:path'
import {homedir} from 'node:os'
import {randomUUID,createHash} from 'node:crypto'
import {check, resolveConfig, plan, advance, models, categories, levelCount, upgrade, isProvider,
  validateTrust, trustedForSensitive, policyKeys, minimumLevel, reviewRoute, automaticCeiling, requirements, missing, applyPatch, swapModel} from './engine.mjs'
import {update,weigh,ratings} from './preferences.mjs'
import {observe,recommend,summarize,observations,selectedRoutes} from './learning.mjs'
import {isServiceMessage} from './review/outcomes.mjs'
import {smartActivationState, clearProjectActivations, clearAllActivations} from './smart/activation.mjs'
import {resolveSmartPaths} from './smart/contracts.mjs'
import {
  readEffectivePolicy, policyConsent, readTrustStatus, trustCommandAdapter,
  policyCommand, evaluateSupervisorIdentity, supervisorPolicyMessage,
  ensurePolicyHome, clearProjectSupervisorConsents,
} from './ux/integration.mjs'
import {
  extractChatFlags, observedFromHookPayload, observeIdentityAtEntry,
  chatRefForSession, identityBlockedMessage, publicIdentity,
} from './ux/integration-identity.mjs'
import {
  recordRunAssistanceEvent, resolveReplyReason, runAssistanceCli,
  isAssistanceReason, ASSISTANCE_HELP,
} from './ux/integration-assistance.mjs'
import { runContinuityCli, CONTINUITY_HELP } from './ux/integration-continuity.mjs'
import { assistanceAdapterStatus } from './ux/assistance-cli.mjs'
import { addPolicyDecisionAdapter, revokePolicyAdapter } from './ux/policy-cli.mjs'
import { isCompactRequested, stripCompactFlag, formatOutput } from './compact.mjs'

const cwd = process.cwd()
let root = cwd, standalone
while (!fs.existsSync(join(root,'.git'))) {
  if (fs.existsSync(join(root,'.orchestrator','config.json'))) standalone ??= root
  if (root === dirname(root)) {root = standalone ?? cwd; break}
  root = dirname(root)
}
const smartProjectKey = 'project_' + createHash('sha256')
  .update(fs.realpathSync(root)).digest('hex').slice(0,32)
const codexHome = dirname(dirname(resolve(process.env.CODEX_HOME || join(homedir(),'.codex'),'orchestrator','config.json')))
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
// Il repository e gli import non possono concedere il consenso alla chat.
const controlFile=join(dirname(paths.global),'session-controls',hash(fs.realpathSync(root))+'.json')
function controls() {
  rejectLink(dirname(controlFile))
  rejectLink(controlFile)
  if(!fs.existsSync(controlFile)) return {}
  const rel=relative(fs.realpathSync(root),fs.realpathSync(controlFile))
  check(isAbsolute(rel) || /^\.\.(?:[\\/]|$)/.test(rel),'Tenere CODEX_HOME fuori dal progetto per i consensi')
  return read(controlFile)
}
function updateControls(value) {
  fs.mkdirSync(dirname(controlFile),{recursive:true})
  const rel=relative(fs.realpathSync(root),fs.realpathSync(dirname(controlFile)))
  check(isAbsolute(rel) || /^\.\.(?:[\\/]|$)/.test(rel),'Tenere CODEX_HOME fuori dal progetto per i consensi')
  save(controlFile,value)
}
// Fiducia e decisioni di sicurezza vivono nell'archivio policy v1 sotto
// CODEX_HOME, fuori dal progetto (UX-03). Le API storiche restano identiche.
function trustStatus(){
  return readTrustStatus({codexHome, projectKey: smartProjectKey, projectRoot: root})
}
function trustCommand(args){
  return trustCommandAdapter(args, {codexHome, projectKey: smartProjectKey, projectRoot: root})
}
function policyCli(args){
  return policyCommand(args, {codexHome, projectKey: smartProjectKey, projectRoot: root})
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
function settings(command,scope,args,preview=false,prepared) {
  check(Object.hasOwn(paths,scope),'Indicare global o project')
  const file = paths[scope]
  if(command === 'init' && fs.existsSync(file)) return {file,created:false}
  const input=prepared ?? (command==='import' ? read(args[0]) : optional(file))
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
      if(path.endsWith('.supervisor') && isProvider(id)){
        const policy=scope==='global'?resolveConfig(cfg):resolveConfig(optional(paths.global),cfg)
        check(!policy.openaiOnly && ['hybrid','external-only'].includes(policy.providerMode),
          'Supervisore solo OpenAI finché non si imposta hybrid o external-only senza blocco globale')
      }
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
      if(isProvider(id) && key!=='supervisor') Object.assign(row,{external:id,externalEffort:effort})
      else Object.assign(row,{model:id,effort})
    } else if(command === 'unset') delete target[key]
    else {
      check(args.length === 2,'Indicare chiave e valore')
      const v = args[1]
      target[key] = /^(true|false|null|[0-9]+(?:\.[0-9]+)?)$/.test(v) ? JSON.parse(v)
        : ['externalModels','blockingSeverities'].includes(key) ? v.split(',').filter(Boolean) : v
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
  if(preview) return {dryRun:true,file,replacesExisting:fs.existsSync(file),updated,projectGrant:grant}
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
        const {role,category,score,risk,model,effort,provider,phase,stage,at,outcome,cost}=state
        const attempt = stage==='initial' ? 1 : 2
        yield {role,category,score,risk,phase,routes:Array(attempt).fill({model,effort,provider}),observations:[{attempt,at,outcome,cost}]}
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
const feedbackReminder='Se il messaggio utente contiene un giudizio sul lavoro di Codex Orchestrator in questa chat, applica la skill orchestrator-feedback. Ignora silenzio, ambiguità, citazioni e ampliamenti del compito. Non salvare chat o dati sensibili. Rispetta eventuali richieste di non memorizzare.'
const smartReminder='Smart Delegation è attiva in questa chat: applica la skill orchestrate per scegliere direct, delegate, split o blocked secondo la configurazione corrente. Non avviare worker senza autorizzazione e limita il rapporto a evidenze e prove essenziali.'
function smartActivationFor(c, chatRef) {
  return smartActivationState({c, codexHome, projectKey:smartProjectKey, chatRef})
}
function smartTurnFile(chatRef) {
  return join(resolveSmartPaths(codexHome).smartDir,'hook-turns',chatRef+'.json')
}
function smartTurnFallbackFile(chatRef) {
  return join(dir,'smart','hook-turns',chatRef+'.json')
}
function readTurnHashes(file) {
  try {
    rejectLink(dirname(file))
    rejectLink(file)
    if(!fs.existsSync(file)) return null
    return read(file)
  } catch { return null }
}
function observedHook(chatRef,trace) {
  if(!chatRef || !/^[a-f0-9]{16}$/.test(trace??'')) return false
  const target=hashRawId(trace)
  for(const file of [smartTurnFile(chatRef),smartTurnFallbackFile(chatRef)]) {
    const data=readTurnHashes(file)
    if(!data) continue
    const age=Date.now()-data.updatedAt
    if(age>=0 && age<3600000 && data.traceHash===target) return true
  }
  return false
}
function smartTurnAlreadyDelivered(chatRef, input, trace) {
  const rel=relative(resolve(root),resolve(codexHome))
  if(!(isAbsolute(rel)||/^\.\.(?:[\\/]|$)/.test(rel))) return false
  const raw=input.turn_id ?? input.turnId ?? input.message_id ?? input.messageId
    ?? input.prompt_id ?? input.promptId ?? input.event_id ?? input.eventId
  // Anche gli host privi di ID turno possono confermare il trace appena emesso.
  const turnHash=hashRawId(String(raw??'').trim() || trace).slice(0,32)
  const primary=smartTurnFile(chatRef)
  const fallback=smartTurnFallbackFile(chatRef)
  let recent=[]
  for(const file of [primary,fallback]) {
    const previous=readTurnHashes(file)
    const list=Array.isArray(previous?.recentTurnHashes)
      ? previous.recentTurnHashes.filter(item=>typeof item==='string')
      : previous?.lastTurnHash ? [previous.lastTurnHash] : []
    if(list.includes(turnHash)) return true
    for(const item of list) if(!recent.includes(item)) recent.push(item)
  }
  // Solo impronte del turno e del trace, mai il prompt.
  const record={schemaVersion:1,lastTurnHash:turnHash,traceHash:hashRawId(trace),
    recentTurnHashes:[turnHash,...recent.filter(item=>item!==turnHash)].slice(0,8),
    updatedAt:Date.now()}
  try {
    rejectLink(dirname(primary))
    rejectLink(primary)
    fs.mkdirSync(dirname(primary),{recursive:true, mode:0o700})
    rejectLink(dirname(primary))
    save(primary,record)
  } catch {
    try {
      prepareDir()
      rejectLink(dirname(fallback))
      rejectLink(fallback)
      fs.mkdirSync(dirname(fallback),{recursive:true, mode:0o700})
      rejectLink(dirname(fallback))
      save(fallback,record)
    } catch {}
  }
  return false
}
async function hook(c) {
  let input
  try {input=JSON.parse(fs.readFileSync(0,'utf8'))} catch {return {}}
  if(input.hook_event_name!=='UserPromptSubmit' || !input.session_id || input.agent_id) return {}
  if(isServiceMessage(input)) return {}
  const contexts=[]
  const chatRef=chatRefForSession(input.session_id)
  const marker=join(dir,'session-'+hash(input.session_id))
  if(c.enabled && !c.blockedReason && c.feedback.implicit && fs.existsSync(marker)) {
    // Il promemoria funziona anche quando il registro è in sola lettura.
    try {rejectLink(marker); save(marker,{lastHookAt:Date.now()})} catch {}
    contexts.push(feedbackReminder)
  }
  if(c.enabled && !c.blockedReason && c.smartDelegation.enabled) {
    const activation=smartActivationFor(c,chatRef)
    const turn=randomUUID().replaceAll('-','').slice(0,16)
    if(activation.active && !smartTurnAlreadyDelivered(chatRef,input,turn)) {
      const indicator=c.smartDelegation.chatIndicator!==false
      const facts=observedFlags(input,observedFromHookPayload(input).observed)
      contexts.push(smartReminder,
        'Review o audit singolo in sola lettura: usa smart plan e smart start senza review-loop. Solo per una campagna strutturata richiesta esplicitamente usa il Review Loop.',
        'Prima del piano esegui il protocollo host della skill orchestrate. Recupera automaticamente read_thread (solo metadati) e list_agent_models, verifica gli strumenti e usa smart doctor con --runtime=-. Includi tutti i worker pertinenti e separa disponibilità di spawn_agent, autorizzazione e slot. Con automaticReady, piano delegate o split e permessi validi, applica la delega richiesta dalla skill.',
        'Valuta anche il lavoro diretto con smart plan --guided --trace='+turn+
        ' con --paths, --files, --repetitive oppure --context. Verifica capacità, parallelismo, identità e modelli disponibili. '+
        (facts ? 'Dati osservati in questo turno da riusare: '+facts : 'Nessun dato host completo disponibile dall’hook')+
        '\nRiusa lo stesso trace per i comandi operativi Smart. Chat '+chatRef.slice(5,13)+'.',
        indicator ? 'Apri la risposta con l’indicatore Smart Delegation della skill, riportando solo la decisione osservata. Se manca, indica “non valutata”.'
          : 'Indicatore Smart Delegation disattivato. Ometti la riga di stato.')
      try {
        const {traceSmart}=await import('./analytics/smart-history.mjs')
        await traceSmart({codexHome,root,chat:chatRef,turn,kind:'hook'})
      } catch { /* Il promemoria resta disponibile anche senza SQLite. */ }
    }
  }
  try {
    const parsed=observedFromHookPayload(input)
    const identity=observeIdentityAtEntry({
      c,codexHome,projectRoot:root,projectKey:smartProjectKey,chatRef,
      observed:parsed.observed,hasObservation:parsed.hasObservation,
      source:'turn-hook',consume:true,
    })
    if(identity.observedKnown && identity.warning && identity.emit) {
      const policy=evaluateSupervisorIdentity(c,identity)
      const extra=policy.allowed?null:supervisorPolicyMessage(policy)
      contexts.push(identity.warning.message + (extra ? ' ' + extra : ''))
    }
  } catch {}
  if(!contexts.length) return {}
  return {hookSpecificOutput:{hookEventName:'UserPromptSubmit',
    additionalContext:contexts.join('\n')}}
}
function ensureSessionMarker() {
  if(!process.env.CODEX_THREAD_ID) return
  prepareDir()
  const marker=join(dir,'session-'+hash(process.env.CODEX_THREAD_ID))
  rejectLink(marker)
  if(!fs.existsSync(marker)) save(marker,true)
}
// Separa le chiavi dei setup da catalogo, feedback, review, parallelismo,
// preferenze Smart e limiti personali. Le preferenze Smart non identificano
// il setup: un loro override non cambia il nome del preset attivo.
function splitSetup(raw) {
  const rest=structuredClone(upgrade(raw)), routing={}
  function take(from,to,keys) {
    for(const key of keys) if(Object.hasOwn(from,key)) {to[key]=from[key];delete from[key]}
  }
  take(rest,routing,['profile','providerMode','externalModels','maxExternalRisk'])
  if(rest.loop && Object.hasOwn(rest.loop,'maxAttempts')) {
    routing.loop={maxAttempts:rest.loop.maxAttempts}
    delete rest.loop.maxAttempts
    if(!Object.keys(rest.loop).length) delete rest.loop
  }
  const a=rest.profiles?.Adaptive
  if(a) {
    const fields={}
    take(a,fields,['supervisor','levels','pairExternalFallback','reviewAndEscalation','flashWorkersOnly','flashReviewLimit'])
    if(Object.keys(fields).length) routing.profiles={Adaptive:fields}
    if(!Object.keys(a).length) delete rest.profiles.Adaptive
    if(!Object.keys(rest.profiles).length) delete rest.profiles
  }
  return {rest,routing}
}
function setup([action,...args]) {
  const folder=join(dirname(fileURLToPath(import.meta.url)),'setups')
  const names=fs.readdirSync(folder,{withFileTypes:true})
    .filter(f=>f.isFile() && /^[a-z0-9-]+\.json$/.test(f.name))
    .map(f=>f.name.slice(0,-5)).sort()
  const file=name=>join(folder,name+'.json')
  if(action==='list' && !args.length) {
    const catalog=models(resolveConfig(optional(paths.global)))
    return names.map(name=>{
      const {providerPolicy:policy,profiles,profile}=read(file(name))
      const {mode,allowedModels=[],maxExternalRisk}=policy
      return {name,mode,supervisor:profiles?.[profile]?.supervisor,allowedModels,maxExternalRisk,
        missingCatalog:allowedModels.filter(id=>!Object.hasOwn(catalog,id))}
    })
  }
  const identify=raw=>{
    const {routing}=splitSetup(raw)
    if(!Object.keys(routing).length) return null
    return names.find(n=>isDeepStrictEqual(splitSetup(read(file(n))).routing,routing)) ?? 'custom'
  }
  if(action==='current' && !args.length) {
    const global=optional(paths.global), project=optional(paths.project)
    const globalSetup=identify(global), projectSetup=identify(project)
    const control=controls(), sensitive=process.env.CODEX_ORCHESTRATOR_SENSITIVE==='1'||control.sensitive===true
    const policyRead=readEffectivePolicy({codexHome,projectKey:smartProjectKey,projectRoot:root})
    const c=resolveConfig(global,project,approval(),policyConsent(policyRead,control,{sensitive}))
    const p=c.profiles[c.profile]
    const chatRef=process.env.CODEX_THREAD_ID?'chat_'+hashRawId(process.env.CODEX_THREAD_ID).slice(0,32):null
    const activation=smartActivationFor(c,chatRef)
    return {globalSetup,projectSetup,source:projectSetup?'project':globalSetup?'global':'factory',
      setup:projectSetup??globalSetup??'openai-only',profile:c.profile,mode:c.mode,supervisor:p.supervisor,
      flashWorkersOnly:!!p.flashWorkersOnly,flashReviewLimit:p.flashReviewLimit??0,
      allowedModels:c.externalModels,providerApprovalRequired:!!c.providerApprovalRequired,
      supervisorApprovalRequired:c.supervisorApprovalRequired,blockedReason:c.blockedReason,
      smartDelegation:c.smartDelegation,
      smartOrigin:Object.hasOwn(project,'smartDelegation')?'project'
        :Object.hasOwn(global,'smartDelegation')?'global':'factory',
      smartActivation:{configured:c.smartDelegation.activation,active:activation.active,
        mode:activation.mode,scope:activation.scope,expiresAt:activation.expiresAt,reason:activation.reason,
        chatIdKnown:Boolean(chatRef)},
      paths}
  }
  if(action==='reset') {
    check(args[0]==='project' && (args.length===1 || args.length===2 && args[1]==='--dry-run'),
      'Uso: setup reset project [--dry-run]')
    const old=optional(paths.project)
    const {rest,routing}=splitSetup(old)
    if(!Object.keys(routing).length) return {changed:false,dryRun:args.length===2,file:paths.project}
    check(identify(old)!=='custom','Setup personalizzato: conserva gli override e usa unset per le singole chiavi')
    const previous=controls()
    const meta=join(dir,'.setup-meta.json')
    rejectLink(meta)
    const result=settings('import','project',[],args.length===2,rest)
    if(!result.dryRun) {
      if(previous.supervisor) updateControls({sensitive:previous.sensitive===true})
      clearProjectSupervisorConsents({codexHome,projectKey:smartProjectKey,projectRoot:root})
      try {clearProjectActivations({codexHome,projectKey:smartProjectKey})}
      catch(e) {throw Error('Setup ripristinato, consenso di sessione Smart non revocato. Eseguire smart off. '+e.message)}
      if(fs.existsSync(meta)) fs.unlinkSync(meta)
    }
    return {...result,changed:true}
  }
  const name=action==='apply'?args[1]:args[0]
  check(names.includes(name),'Setup sconosciuto. Usa setup list e indica il nome senza .json')
  if(action==='show' && args.length===1) return read(file(name))
  if(action==='apply' && ['global','project'].includes(args[0]) && (args.length===2 || args.length===3 && args[2]==='--dry-run')) {
    const scope=args[0], dryRun=args.length===3, preset=upgrade(read(file(name)))
    const existing=optional(paths[scope])
    const previousSetup=identify(existing)
    const previousPreset=previousSetup && names.includes(previousSetup)
      ? upgrade(read(file(previousSetup))) : null
    const {rest}=splitSetup(existing)
    if(scope==='global') {
      resolveConfig(existing)
      check(!rest.openaiOnly || preset.providerMode==='openai-only','Blocco globale openaiOnly attivo')
    }
    // Un valore Smart identico al blocco del preset precedente appartiene al
    // preset e non sopravvive a un cambio setup. Ogni override indipendente
    // resta invece nel progetto.
    if(previousPreset && Object.hasOwn(previousPreset,'smartDelegation')
        && isDeepStrictEqual(existing.smartDelegation,previousPreset.smartDelegation)) {
      delete rest.smartDelegation
    }
    const prepared=encodeSettings(applyPatch(rest,preset),true)
    const setupChanged=!isDeepStrictEqual(splitSetup(existing).routing,splitSetup(prepared).routing)
    const res=settings('import',scope,[file(name)],dryRun,prepared)
    if(!res.dryRun && setupChanged) {
      try {
        if(scope==='project') clearProjectActivations({codexHome,projectKey:smartProjectKey})
        else clearAllActivations({codexHome})
      } catch(e) {
        throw Error('Setup applicato, consenso di sessione Smart non revocato. Eseguire smart off. '+e.message)
      }
    }
    if(!res.dryRun && scope==='project') {
      try {
        prepareDir()
        const metaFile=join(dir,'.setup-meta.json')
        rejectLink(metaFile)
        save(metaFile,{setupName:name,appliedAt:Date.now(),configHash:hash(res.updated)})
      } catch {}
    }
    return res
  }
  check(false,'Uso: setup apply global|project NOME [--dry-run]')
}

// UX-04/05: i nuovi comandi del servizio setup convivono con la sintassi
// storica `setup list|show|current|apply|reset`. `apply` e `reset` restano
// storici finché non compaiono le opzioni del servizio (--scope, --confirm,
// --fingerprint), così i chiamanti esistenti non cambiano semantica.
function isSetupServiceCommand(args) {
  const [action,...rest]=args
  if(['help','--help','-h','verify','detect','presets','prepare','restore','export','import','backups','recover','paths'].includes(action)) return true
  if(action==='apply') return rest.some(arg=>arg==='--scope'||arg.startsWith('--scope=')||arg==='--fingerprint'||arg.startsWith('--fingerprint=')||arg==='--confirm')
  if(action==='reset') return rest.some(arg=>arg==='--fingerprint'||arg.startsWith('--fingerprint=')||arg==='--confirm') || (rest.length>0 && rest[0]!=='project')
  if(action==='list') return rest.length>0
  return false
}
async function setupDispatch(args, compact = false) {
  let result=await executeSetup(args,compact)
  if(['verify','apply'].includes(args[0]) && !result?.dryRun && result && !Array.isArray(result) && typeof result==='object')
    result={...result,hookTrust:await inspectHookTrust(codexHome,root)}
  if(args[0]!=='apply' || result?.dryRun || !result || typeof result!=='object') return result
  // Il salvataggio è già concluso. Mostra subito i requisiti del progetto effettivo.
  let current
  try { current=setup(['current']) }
  catch { return {...result,notice:'Setup salvato. Stato del progetto non disponibile, verificare con cxo setup current.'} }
  const {providerApprovalRequired,supervisorApprovalRequired,blockedReason,supervisor}=current
  if(!providerApprovalRequired && !supervisorApprovalRequired && !blockedReason) return result
  return {...result,projectRequirements:{providerApprovalRequired,supervisorApprovalRequired,
    blockedReason,supervisor:supervisor.model,
    notice:supervisorApprovalRequired
      ? 'Il supervisore esterno richiede il consenso alla condivisione del contesto di questo progetto.'
      : blockedReason || 'Verificare i provider autorizzati per questo progetto con cxo setup current.'}}
}
async function executeSetup(args, compact) {
  if(!isSetupServiceCommand(args)) return setup(args)
  const {runSetupCli}=await import('./ux/setup-cli.mjs')
  // Come worktree/plan-run: il servizio riceve sempre `--compact` quando è
  // richiesto, così flag e ambiente producono lo stesso output.
  return runSetupCli(compact ? [...args,'--compact'] : args,{codexHome,projectRoot:root,projectKey:smartProjectKey})
}

const axes=[
  {name:'Complessità',labels:['trivial','simple','moderate','complex']},
  {name:'Rischio',labels:['public','private','sensitive']},
  {name:'Incertezza',labels:['low','medium','high']}
]
const axisHelp=({name,labels})=>name+' — '+labels.map((label,i)=>i+'='+label).join(', ')
function taskValue(value,index) {
  const axis=axes[index]
  const text=value.trim().toLowerCase()
  const number=axis.labels.indexOf(text)
  if(number>=0) return number
  check(text!=='' && Number.isInteger(Number(text)) && Number(text)>=0 && Number(text)<axis.labels.length,
    'Valore non valido «'+value+'». '+axisHelp(axis))
  return Number(text)
}

function readSetupMeta(projectConfig) {
  try {
    const metaFile=join(dir,'.setup-meta.json')
    if(!fs.existsSync(metaFile)) return {setupName:null,setupOrigin:'custom'}
    rejectLink(metaFile)
    const meta=read(metaFile)
    if(meta?.setupName && meta?.configHash && meta.configHash===hash(projectConfig)) {
      return {setupName:meta.setupName,setupOrigin:'setup'}
    }
    return {setupName:meta?.setupName ?? null,setupOrigin:'custom'}
  } catch {
    return {setupName:null,setupOrigin:'custom'}
  }
}
function isAnalyticsCollectionEnabled() {
  try {
    const settingsFile=join(dirname(paths.global),'analytics','settings.json')
    if(!fs.existsSync(settingsFile)) return true
    rejectLink(settingsFile)
    const cfg=read(settingsFile)
    return cfg?.enabled!==false
  } catch {
    return true
  }
}
function hashRawId(value) {
  return value ? createHash('sha256').update(String(value)).digest('hex') : null
}
function appendRunEvent(run,entry) {
  if(!isAnalyticsCollectionEnabled()) return
  try {
    const eventFile=join(dir,run+'.events.jsonl')
    rejectLink(eventFile)
    fs.appendFileSync(eventFile,JSON.stringify({v:2,run,...entry})+'\n',{mode:0o600})
  } catch {}
}
function registerProjectFast() {
  if(!isAnalyticsCollectionEnabled()) return
  try {
    const analyticsDir=join(dirname(paths.global),'analytics')
    rejectLink(analyticsDir)
    const projectsFile=join(analyticsDir,'projects.json')
    rejectLink(projectsFile)
    const real=fs.realpathSync(root)
    const rootHash=createHash('sha256').update(real).digest('hex')
    const current=fs.existsSync(projectsFile) ? read(projectsFile) : {projects:[]}
    const list=Array.isArray(current?.projects) ? current.projects : []
    if(list.some(p=>p.rootHash===rootHash && p.path===real)) return
    const isGit=fs.existsSync(join(real,'.git'))
    const name=real.split(/[\\/]/).filter(Boolean).at(-1) || 'progetto'
    const now=new Date().toISOString()
    const existing=list.find(p=>p.rootHash===rootHash)
    if(existing) { existing.path=real; existing.kind=isGit?'git':'folder'; existing.updatedAt=now }
    else list.push({rootHash,path:real,displayName:name,kind:isGit?'git':'folder',addedAt:now,updatedAt:now})
    save(projectsFile,{projects:list})
  } catch {}
}
function planOrStart(cmd, rawArgs, {c,global,stats,identity}) {
  let args=[...rawArgs]
  const sensitive=c.sensitive || args.includes('--sensitive') || args.includes('-s')
  args=args.filter(a=>a!=='--sensitive' && a!=='-s')
  const flags=args.filter(a=>a.startsWith('--level'))
  check(flags.length===0 || flags.length===1 && /^--level=[67]$/.test(flags[0]),'Usare --level=6 o --level=7 una sola volta')
  const requestedLevel=flags.length ? Number(flags[0].slice(8)) : undefined
  args=args.filter(a=>!a.startsWith('--level'))
  check(args.length===4 || args.length===5,'Indicare ruolo, complessità, rischio, incertezza e categoria facoltativa')
  const [complexity,risk,uncertainty]=args.slice(1,4).map(taskValue)
  const smartReview=args[0]==='review' && c.profile==='Adaptive' && requestedLevel===undefined
    && smartActivationFor(c,chatRefForSession(process.env.CODEX_THREAD_ID)).active
  let s=plan(c,args[0],complexity,sensitive?2:risk,uncertainty,args[4],requestedLevel,{smartReview})
  if(identity?.info?.observedKnown && !identity.policy.allowed && cmd==='start') {
    const error=new Error(identityBlockedMessage(identity.info,identity.policy) ?? supervisorPolicyMessage(identity.policy))
    error.code=identity.policy.reason ?? 'POLICY_DENIED'
    throw error
  }
  const identityView=identity?.info?.observedKnown?publicIdentity(identity.info,identity.policy):null
  const prefs=weigh([...entries('project'),...entries('global')],c)
    .filter(e=>e.category===s.category && e.weight>0)
  const preferences=prefs.filter(e=>e.summary).slice(0,5).map(({summary,dimension,source})=>({summary,dimension,source}))
  if (c.learning.enabled && c.profile === 'Adaptive' && !smartReview) {
    let globalRows
    const getGlobal = () => {
      try { return globalRows ??= stats(true) }
      catch(e) {
        console.error('Storico globale non disponibile, uso quello locale.',e.message)
        return globalRows = []
      }
    }
    let local=[]
    try { local=stats(false) } catch { local=[] }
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
  const prepared={...s,preferences,...(smartReview?{smartReview:true}:{}),...(identityView?{identity:identityView}:{})}
  return cmd==='plan' ? prepared : startPlanned(prepared,{c,global})
}

// Solo piani appena calcolati in memoria. Nessun piano fornito dall'utente viene eseguito.
function startPlanned({preferences,identity:identityView,...s},{c,global,fixedRun,smart,standaloneReview}) {
  prepareDir()
  ensureSessionMarker()
  const now = Date.now()
  const run = fixedRun ?? randomUUID()
  check(/^[0-9a-f-]{36}$/.test(run),'ID ciclo non valido')
  const existingFile=join(dir,run+'.json')
  rejectLink(existingFile)
  if(fixedRun && fs.existsSync(existingFile)) {
    const existing=read(existingFile)
    check(existing.run===run
      && (!smart || (existing.smart?.decisionId===smart.decisionId
        && existing.smart?.unitId===smart.unitId
        && existing.smart?.reservationId===smart.reservationId)),
    'RUN_CONFLICT','Run già esistente con identità diversa')
    const current=existing.routes?.[existing.attempt-1]
    if(smart) {
      check(current?.model===s.routes[0].model && current?.effort===s.routes[0].effort,
        'SMART_ROUTE_MISMATCH','Run esistente con rotta diversa')
    }
    return {...output(existing),preferences,replayed:true}
  }
  const projectRaw = optional(paths.project)
  const setupMeta = readSetupMeta(projectRaw)
  if(global.profile && !setupMeta.setupName && !Object.keys(splitSetup(projectRaw).routing).length) {
    const active=setup(['current'])
    if(active.source==='global' && active.setup!=='custom') Object.assign(setupMeta,{setupName:active.setup,setupOrigin:'setup'})
  }
  const analyticsOn = isAnalyticsCollectionEnabled()
  const state = {
    ...s,
    run,
    policy: policyHash(c,s.role),
    telemetryVersion: 2,
    startedAt: now,
    updatedAt: now,
    ...(smart ? {smart:{...smart}} : {}),
    ...(analyticsOn ? {
      threadIdHash: process.env.CODEX_THREAD_ID ? hashRawId(process.env.CODEX_THREAD_ID) : null,
      supervisor: c.profiles[c.profile].supervisor,
      mode: c.mode,
      sensitive: s.risk === 2 || c.sensitive,
      setupName: setupMeta.setupName,
      setupOrigin: setupMeta.setupOrigin,
    } : {}),
  }
  const flashReviewLimit=c.profile==='Adaptive' ? c.profiles[c.profile].flashReviewLimit : 0
  if(s.role==='review' && flashReviewLimit) {
    const chat=hashRawId(process.env.CODEX_THREAD_ID)
    check(chat,'Review Flash First: avvia il lavoro nella chat Codex con CODEX_THREAD_ID')
    // Le verifiche Smart indipendenti non sono round della stessa campagna.
    const scope=standaloneReview ? hashRawId(JSON.stringify([chat,smart.requestGroupId])) : chat
    // Una prenotazione esclusiva per round, anche con due start simultanei.
    // Conta anche le review registrate prima dell'aggiornamento della chat.
    let round=1
    for(const entry of standaloneReview ? [] : fs.readdirSync(dir,{withFileTypes:true})) {
      if(!entry.isFile() || !/^[0-9a-f-]{36}\.json$/.test(entry.name)) continue
      const prior=read(join(dir,entry.name))
      if(prior.role==='review' && prior.threadIdHash===chat && !prior.reviewRound) round++
    }
    for(;round<=flashReviewLimit;round++) {
      const slot=join(dir,'flash-review-'+scope+'-'+round)
      try {fs.writeFileSync(slot,run,{flag:'wx',mode:0o600}); break}
      catch(e) {if(e.code!=='EEXIST') throw e}
    }
    check(round<=flashReviewLimit,'Limite review Flash First raggiunto per '+(standaloneReview?'questa richiesta':'questa chat e progetto'))
    state.reviewRound=round
    state.reviewRoundLimit=flashReviewLimit
    try {save(join(dir,run+'.json'),state)}
    catch(e) {fs.unlinkSync(join(dir,'flash-review-'+scope+'-'+round)); throw e}
  } else save(join(dir,run+'.json'),state)
  appendRunEvent(run,{rev:0,type:'start',attempt:1,action:state.action,at:now})
  registerProjectFast()
  return {...output(state),preferences,...(identityView?{identity:identityView}:{})}
}
async function runEventCommand(args, {c,global,cmd}) {
  const [run,rev,event,...extra] = args
  const flagValue = name => {
    const prefix='--'+name+'='
    const arg=extra.find(item=>item.startsWith(prefix))
    return arg===undefined ? undefined : arg.slice(prefix.length)
  }
  const workerThread = flagValue('worker-thread') ?? null
  const turnId = flagValue('turn') ?? null
  const costArg = flagValue('cost')
  const reasonArg = flagValue('reason')
  const blockingArg = flagValue('blocking')
  const workerRefArg = flagValue('worker-ref')
  const supervisorRefArg = flagValue('supervisor-ref')
  const knownFlags=['worker-thread','turn','cost','reason','blocking','worker-ref','supervisor-ref']
  check(extra.every(arg=>!arg.startsWith('--')||knownFlags.some(name=>arg.startsWith('--'+name+'='))),
    'Opzione evento sconosciuta')
  const id = extra.find(arg=>!arg.startsWith('--'))
  const cost = costArg === undefined ? undefined : Number(costArg)
  check(cost===undefined || (costArg.length>0 && Number.isFinite(cost) && cost>=0),'Costo non valido')
  check(reasonArg===undefined || isAssistanceReason(reasonArg),'Motivo assistenza non valido')
  check(blockingArg===undefined || ['true','false'].includes(blockingArg),'Valore blocking non valido')
  const blocking = blockingArg===undefined ? undefined : blockingArg==='true'
  check(/^[0-9a-f-]{36}$/.test(run),'ID ciclo non valido')
  const file = join(root,'.orchestrator','runs',run+'.json')
  const lock = file+'.lock'
  const fd = fs.openSync(lock,'wx')
  try {
    let s = read(file)
    let assistanceResult
    const withAssistance = result => ({
      ...result,
      ...(assistanceResult?.warning ? {assistanceWarning:assistanceResult.warning} : {}),
      ...(assistanceResult?.recorded || assistanceResult?.replayed
        ? {assistance:{recorded:assistanceResult.recorded===true,replayed:assistanceResult.replayed===true}} : {}),
    })
    if(s.reviewLink) {
      if(cmd==='state') return output(s)
      check(['help','reply','progress','failed','stalled'].includes(event) && s.run === run,
        'Usare review-loop submit per chiudere i run della campagna')
      const {checkHelp}=await import('./review/cli.mjs')
      checkHelp({c,global,project:optional(paths.project),cwd,home:dirname(dirname(paths.global)),hashRawId,policyHash},s)
    } else {
    // Lo stop resta possibile anche dopo una revoca o un cambio di policy:
    // serve a chiudere il run senza nuovi accessi o deleghe.
    if(!(cmd==='event' && event==='stop' && s.run===run)) {
      check(s.run === run && s.policy === policyHash(c,s.role),'Configurazione cambiata. Riesaminare il task.')
      // Congela la scelta iniziale anche se altri worker terminano nel frattempo.
      const baseline = plan(c,s.role,s.complexity,s.risk,s.uncertainty,s.category,s.requestedLevel,{smartReview:s.smartReview===true})
      const {score} = baseline
      const level = s.feedback?.level ?? baseline.initialLevel ?? score
      check(score===s.score && Number.isInteger(level) && level>=0 && level<levelCount &&
        (s.profile!=='Adaptive' ? level===score : s.requestedLevel!==undefined ? level===s.requestedLevel :
          reviewRoute(c,s.role) ? level===baseline.initialLevel :
          level>=minimumLevel(c,s.role,score) && level<=automaticCeiling && (level>=baseline.initialLevel || s.risk===0) && level<=score+1) &&
        json(s.routes)===json(selectedRoutes(c,baseline,level,s.feedback?.order)),'Piano incoerente')
    }
    }
    if(cmd==='event') {
      check(String(s.rev)===rev,'Revisione superata. Leggere state.')
      check(event!=='review_rejected' || s.reviewLink,'REVIEW_LINK_REQUIRED')
      const now = Date.now()
      const eventAttempt = s.attempt
      const beforeState = s
      const effectiveReason = reasonArg ?? (event==='reply'
        ? (resolveReplyReason({codexHome,projectRoot:root,projectKey:smartProjectKey,runId:run,helpId:id}) ?? undefined)
        : undefined)
      const next = advance(c,s,event,id,effectiveReason ? {reason:effectiveReason} : {})
      const previous = s.observations?.length ?? 0
      s = c.learning.enabled ? observe(s,next,event,now,cost) : next
      s.updatedAt = now
      if (['verified','blocked','takeover','review_rejected'].includes(s.action)) s.finishedAt = now
      if(s.reviewLink && s.action==='takeover') s.reviewOutcome='takeover'
      save(file,s)
      appendRunEvent(run,{
        rev:s.rev,
        type:event,
        helpId:id ?? null,
        action:s.action,
        attempt:eventAttempt,
        workerThreadHash:workerThread ? hashRawId(workerThread) : null,
        turnId,
        cost:cost ?? null,
        at:now,
      })
      const requesterRef=workerRefArg ?? (workerThread ? 'worker_'+hashRawId(workerThread).slice(0,24) : null)
      const supervisorRef=supervisorRefArg ?? (process.env.CODEX_THREAD_ID ? 'supervisor_'+hashRawId(process.env.CODEX_THREAD_ID).slice(0,24) : null)
      assistanceResult=recordRunAssistanceEvent({
        codexHome,projectRoot:root,projectKey:smartProjectKey,runId:run,
        before:beforeState,after:s,event,id:id ?? null,
        reason:effectiveReason,blocking,requesterRef,supervisorRef,
      })
      if (c.learning.global && s.observations?.length > previous) {
        try {
          for (const record of observations([{...s,observations:s.observations.slice(previous)}],c.learning.lookbackDays,Date.now(),models(c))) {
            publish(record)
            recordExcludedGlobalSampleIfNeeded(record.run, record.attempt)
          }
        } catch(e) {
          return withAssistance({...output(s),warning:'Esito salvato solo nel progetto. Riprovare con sync. '+e.message})
        }
      }
    }
    return withAssistance(output(s))
  } finally { fs.closeSync(fd); fs.unlinkSync(lock) }
}
async function main(rawArgs) {
  const compactRequested = isCompactRequested(rawArgs)
  const stripped = stripCompactFlag(rawArgs)
  let [cmd='status', ...args] = stripped
  if(['help','--help','-h'].includes(cmd)) return ['status [--chat-provider=... --chat-model=... --chat-effort=...] [--compact]','doctor [--compact]','setup list','setup show NOME','setup current','setup apply global|project NOME [--dry-run]','setup reset project [--dry-run]','setup verify|presets|prepare|apply|restore|export|import|backups|recover --help','plan develop simple private low coding [--compact]','plan --help','start --help','smart status|doctor|plan|record|start|reserve|link|complete|activate|off|reconcile','smart --help','review-loop submit-batch ID --available=<JSON> [--file=<path>] [--compact]','review-loop --help','event-batch [--file=<path>] [--compact]','worktree preflight|create|list|inspect|merge-check|merge|cleanup|recover [--compact]','plan-run validate|import|next|advance [--compact]','policy status|allow|deny|revoke','assistance status|delivery|delivery-attempt|delivery-result|application|control|--help','continuity status|create|suspend|prepare|preview|claim|reconcile|preference|segment|read|stop|expire|revoke-code|handoff --phase closure|--help','trust status|migrate|allow|deny','live [--compact]','dashboard [--no-open]','dashboard stop','analytics --help','analytics status|sync|summary|models|smart|assistance|reviews|savings|live|recommendations|doctor|export|disable|enable']
  if(cmd==='worktree') {
    const {runWorktreeCli}=await import('./worktree-cli.mjs')
    return runWorktreeCli(compactRequested ? [...args,'--compact'] : args,{cwd,env:process.env})
  }
  if(cmd==='plan-run') {
    const {runPlanRunCli}=await import('./plan-run.mjs')
    return runPlanRunCli(compactRequested ? [...args,'--compact'] : args,{cwd,env:process.env})
  }
  if(cmd==='live') {
    const mod=await import('./analytics/index.mjs')
    return await mod.runAnalyticsCli('analytics',['live',...(compactRequested ? ['--compact'] : []),...args],{root,paths,dir,shared,resolveConfig,optional,models,categories,compact:compactRequested})
  }
  if(cmd==='smart' && args.length && ['help','--help','-h'].includes(args[0])) {
    const {smartCli}=await import('./smart/cli.mjs')
    return smartCli(args,{})
  }
  if(cmd==='dashboard' || cmd==='analytics') {
    const mod=await import('./analytics/index.mjs')
    return await mod.runAnalyticsCli(cmd,args,{root,paths,dir,shared,resolveConfig,optional,models,categories,compact:compactRequested})
  }
  if(['plan','start'].includes(cmd) && args.length===1 && ['--help','-h'].includes(args[0]))
    return [cmd+' RUOLO COMPLESSITÀ RISCHIO INCERTEZZA [CATEGORIA] [--sensitive] [--level=6|7]',
      ...axes.map(axisHelp),cmd+' develop simple private low coding',
      cmd==='plan'?'Simula senza aprire un ciclo':'Registra un nuovo ciclo']
  if(cmd==='setup') return await setupDispatch(args, compactRequested)
  if(cmd==='trust') return trustCommand(args)
  if(cmd==='policy') return policyCli(args)
  if(cmd==='assistance') return runAssistanceCli(args,{codexHome,projectRoot:root,projectKey:smartProjectKey})
  if(cmd==='continuity' && args.some(a=>['help','--help','-h'].includes(a))) return CONTINUITY_HELP
  if(['init','set','unset','import','assign'].includes(cmd)) return settings(cmd,args[0],args.slice(1))
  if(cmd==='model' && args[0]!=='list') return settings('model','global',args)
  if(cmd==='supervisor' && args[0]==='revoke' && args.length===1){
    const previous=controls()
    if(previous.supervisor) updateControls({sensitive:previous.sensitive===true})
    if(previous.supervisor){
      try {
        revokePolicyAdapter(
          {codexHome,projectKey:smartProjectKey,projectRoot:root},
          'project',
          {model:previous.supervisor,role:'supervisor'},
          {eventId:'supervisor_revoke_'+hashRawId(previous.supervisor).slice(0,16)},
        )
      } catch(error) {
        if(error?.code!=='POLICY_HOME_INSIDE_PROJECT') throw error
      }
    }
    return {revoked:true}
  }
  let chat={observed:null,chatRef:null,hasObservation:false}
  if(['status','doctor','check','plan','start'].includes(cmd)){
    chat=extractChatFlags(args)
    args=chat.rest
  }
  const global=optional(paths.global)
  const globalSwap=cmd==='swap' && args[0]==='global'
  const localControls=controls()
  const policyRead=readEffectivePolicy({codexHome,projectKey:smartProjectKey,projectRoot:root})
  const trust=policyRead.trust
  const forced=process.env.CODEX_ORCHESTRATOR_SENSITIVE==='1'
  const sensitive=forced || localControls.sensitive===true ||
    (['status','doctor','check','review-loop','continuity'].includes(cmd) && args.some(a=>['--sensitive','-s'].includes(a)))
  if(cmd==='check') args=args.filter(a=>!['--sensitive','-s'].includes(a))
  const c=globalSwap ? resolveConfig(global) : resolveConfig(global,optional(paths.project),approval(),policyConsent(policyRead,localControls,{sensitive}))
  let identity=null,identityPolicy=null,identityPayload=null,identityBlock=null
  if(['status','doctor','check','plan','start'].includes(cmd)){
    const chatRef=chat.chatRef ?? chatRefForSession(process.env.CODEX_THREAD_ID)
    identity=observeIdentityAtEntry({
      c,codexHome,projectRoot:root,projectKey:smartProjectKey,chatRef,
      observed:chat.observed,hasObservation:chat.hasObservation,
      source:'cli',consume:chat.hasObservation,
    })
    identityPolicy=evaluateSupervisorIdentity(c,identity)
    identityBlock=identity.observedKnown && !identityPolicy.allowed
      ? identityBlockedMessage(identity,identityPolicy) : null
    identityPayload={info:identity,policy:identityPolicy}
  }
  if(cmd==='review-loop') {
    const {reviewCli}=await import('./review/cli.mjs')
    return reviewCli(compactRequested ? [...args,'--compact'] : args,{c,global,project:optional(paths.project),cwd,home:dirname(dirname(paths.global)),
      smartActive:smartActivationFor(c,chatRefForSession(process.env.CODEX_THREAD_ID)).active,
      projectKey:smartProjectKey,
      dir,prepareDir,save,read,rejectLink,appendRunEvent,registerProjectFast,hashRawId,policyHash,
      isAnalyticsCollectionEnabled,publish,recordExcludedGlobalSampleIfNeeded,ensureSessionMarker})
  }
  if(cmd==='supervisor'){
    const [action,id,flag]=args
    check(action==='approve' && args.length===3 && flag==='--allow-context',
      'Usare supervisor approve ID --allow-context solo dopo avere autorizzato la condivisione del contesto, o supervisor revoke')
    check(id===c.profiles[c.profile].supervisor.model && isProvider(id),'ID diverso dal supervisore esterno del profilo attivo')
    check(!c.openaiOnly && ['hybrid','external-only'].includes(c.providerMode),'Supervisore esterno bloccato dalla modalità OpenAI')
    check(!sensitive || trustedForSensitive(c,id),'Protezione sensibile attiva: supervisore non attendibile')
    const grant={supervisor:id,profile:c.profile,maxExternalRisk:c.maxExternalRisk}
    const nowIso=new Date().toISOString()
    ensurePolicyHome({codexHome,projectRoot:root})
    addPolicyDecisionAdapter(
      {codexHome,projectKey:smartProjectKey,projectRoot:root},
      'project',
      {
        effect:'allow',kind:'supervisor-context',model:id,role:'supervisor',
        risk:c.maxExternalRisk,projectKey:smartProjectKey,contextApproved:true,
        createdAt:nowIso,source:'user',
      },
      {now:nowIso},
    )
    updateControls({...grant,sensitive:localControls.sensitive===true})
    return {project:root,...grant,contextApproved:true}
  }
  if(cmd==='sensitive'){
    check(args.length<=1 && ['on','off','status'].includes(args[0]??'status'),'Usare sensitive on|off|status')
    if(args[0]==='on' || args[0]==='off') {
      localControls.sensitive=args[0]==='on'
      updateControls(localControls)
    }
    return {project:root,sensitive:forced || localControls.sensitive===true,forced}
  }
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
    const blockedReason=c.blockedReason ?? identityBlock
    const identityOut=identity?publicIdentity(identity,identityPolicy):null
    if (!given.length) return {profile:c.profile, blockedReason, required:requirements(c), ...(identityOut?{identity:identityOut}:{})}
    const absent = missing(c, available)
    return {profile:c.profile, blockedReason, ok:!blockedReason && !absent.some(r => r.profile===c.profile), missing:absent, available, catalog, ...(identityOut?{identity:identityOut}:{})}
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
  const flashReviewLimit=c.profile==='Adaptive' ? p.flashReviewLimit : 0
  const summary = {paths,flashReviewLimit,flashWorkersOnly:p.flashWorkersOnly===true,mode:c.mode,sensitiveProviders:c.sensitiveProviders,trustSource:trust.source,sensitiveExternalModels:c.sensitiveExternalModels,sensitive:c.sensitive,blockedReason:c.blockedReason ?? identityBlock,supervisorApprovalRequired:c.supervisorApprovalRequired,automaticCeiling:c.profile==='Adaptive'?automaticCeiling:undefined,enabled:c.enabled,profile:c.profile,supervisor:p.supervisor,recommendedSupervisor:p.recommendedSupervisor ?? null,parallel:p.parallel,
    globalOpenaiOnly:resolveConfig(global).openaiOnly,providerApprovalRequired:!!c.providerApprovalRequired,
    providerPolicy:{mode:c.mode,openaiOnly:c.openaiOnly,allowedModels:c.externalModels,maxExternalRisk:c.maxExternalRisk},
    openaiOnly:c.openaiOnly,externalModels:c.externalModels,maxExternalRisk:c.maxExternalRisk,loop:c.loop,reviewLoop:c.reviewLoop,learning:c.learning,feedback:c.feedback,
    smartDelegation:c.smartDelegation}
  if(cmd==='continuity') {
    if(args[0]==='handoff') {
      const {prepareClosureHandoff}=await import('./ux/continuity.mjs')
      const flag=name=>{
        const idx=args.indexOf('--'+name)
        return idx>=0 && idx+1<args.length && !args[idx+1].startsWith('--') ? args[idx+1] : null
      }
      const phase=flag('phase')
      check(!phase || phase==='closure','continuity handoff supporta solo --phase closure')
      const model=flag('model')
      check(model,'Indicare --model MODELLO per il hand-off di chiusura')
      const slash=model.indexOf('/')
      const provider=flag('provider') ?? (slash>0 ? model.slice(0,slash) : 'openai')
      const modelName=slash>0 ? model.slice(slash+1) : model
      const effort=flag('effort') ?? 'medium'
      return prepareClosureHandoff({
        projectKey:smartProjectKey,
        phaseScope:'closure-only',
        closureRoute:{provider,model:modelName,effort},
        startedAt:new Date().toISOString(),
      })
    }
    return runContinuityCli(args,{codexHome,projectRoot:root,projectKey:smartProjectKey,status:summary,compact:compactRequested})
  }
  if(cmd==='smart') {
    const {smartCli}=await import('./smart/cli.mjs')
    let localRows=[]
    try { localRows=stats(false) } catch { localRows=[] }
    let globalRows=[]
    if(c.learning.global) {
      try {globalRows=stats(true)} catch {globalRows=[]}
    }
    const setupInfo=setup(['current'])
    const smartArgs=args.length?args:['status']
    return await smartCli(compactRequested?[...smartArgs,'--compact']:smartArgs,{
      c,global,project:optional(paths.project),cwd:root,root,codexHome,
      threadId:process.env.CODEX_THREAD_ID,observedHook,paths,dir,setupInfo,projectKey:smartProjectKey,
      history:{local:localRows,global:globalRows,minSamples:c.learning.minSamples},
      nativePlan:task=>planOrStart('plan',[task.role,String(task.complexity),String(task.risk),
        String(task.uncertainty),task.category],{c,global,stats}),
      startDelegated:async options => {
        return startPlanned(options.nativePlan,{
          c,global,fixedRun:options.runRef,standaloneReview:options.standaloneReview,
          smart:{requestGroupId:options.requestGroupId,decisionId:options.decisionId,
            unitId:options.unitId,reservationId:options.reservationId,
            attempt:options.attempt,wave:options.wave,
            reportTokenLimit:options.reportTokenLimit},
        })
      },
      applyRunEvent:async ({run,event,cost}) => {
        const runFile=join(dir,run+'.json')
        if(!fs.existsSync(runFile)) return null
        rejectLink(runFile)
        const current=read(runFile)
        const eventArgs=[run,String(current.rev),event]
        if(cost!==undefined) eventArgs.push('--cost='+cost)
        return await runEventCommand(eventArgs,{c,global,cmd:'event'})
      },
    })
  }
  if(cmd==='status') {
    const {smartCli}=await import('./smart/cli.mjs')
    const smart=await smartCli(['status'],{
      c,global,project:optional(paths.project),cwd:root,root,codexHome,
      threadId:process.env.CODEX_THREAD_ID,setupInfo:setup(['current']),projectKey:smartProjectKey,
    })
    return {...summary,smart,policy:policyRead.summary,identity:publicIdentity(identity,identityPolicy)}
  }
  if(cmd==='show') return c
  if(cmd==='doctor') {
    const thread=process.env.CODEX_THREAD_ID
    const marker=thread && join(dir,'session-'+hash(thread))
    if(marker) rejectLink(marker)
    const chatRef=thread?'chat_'+hashRawId(thread).slice(0,32):null
    const smartActivation=smartActivationFor(c,chatRef)
    const hook={threadKnown:Boolean(thread),started:Boolean(marker && fs.existsSync(marker)),
      lastHookAt:marker ? optional(marker)?.lastHookAt ?? null : null,
      enabled:c.enabled && c.feedback.implicit,
      feedbackEnabled:c.enabled && !c.blockedReason && c.feedback.implicit,
      smartEnabled:c.enabled && !c.blockedReason && c.smartDelegation.enabled && smartActivation.active,
      smartMode:smartActivation.mode,smartReason:smartActivation.reason}
    const {smartCli}=await import('./smart/cli.mjs')
    const smart=await smartCli(['status'],{
      c,global,project:optional(paths.project),cwd:root,root,codexHome,
      threadId:thread,setupInfo:setup(['current']),projectKey:smartProjectKey,
    })
    let assistanceStatus
    try {assistanceStatus=assistanceAdapterStatus({codexHome,projectRoot:null,projectKey:smartProjectKey})}
    catch(error){assistanceStatus={error:error?.code??'ASSISTANCE_STATUS_FAILED'}}
    return {...summary,node:process.version,catalog,categories,required:requirements(c),hook,smart,
      policy:policyRead.summary,identity:publicIdentity(identity,identityPolicy),assistance:assistanceStatus}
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
    return await planOrStart(cmd,args,{c,global,stats,identity:identityPayload})
  }
  if(cmd==='event-batch') {
    const {runEventBatch}=await import('./review/engine.mjs')
    const fileFlag=args.find(a=>a.startsWith('--file='))
    const raw=fileFlag ? fs.readFileSync(fileFlag.slice('--file='.length),'utf8') : fs.readFileSync(0,'utf8')
    const payload=JSON.parse(raw.replace(/^\uFEFF/,''))
    const batchFile=join(dir,'event-batch-state.json')
    rejectLink(batchFile)
    const state=optional(batchFile)
    const previous=state && typeof state==='object' && !Array.isArray(state) ? state : null
    const batchCommandId=payload?.batchCommandId
    const replayed=Boolean(batchCommandId && previous?.appliedBatches?.[batchCommandId])
    const outcome=runEventBatch({
      previous,
      expectedRev:payload?.expectedRev,
      batchCommandId,
      commands:payload?.commands,
      replayed,
      stateOf:snapshot=>snapshot,
      apply:(cur,command)=>{
        const base=cur && typeof cur==='object' ? cur : {}
        const nextRev=(base.rev ?? 0)+1
        return {events:[command],snapshot:{...base,rev:nextRev,
          events:[...(base.events ?? []),{...command,rev:nextRev}]}}
      },
    })
    if(outcome.ok && outcome.replayed!==true) {
      save(batchFile,{...outcome.state,
        appliedBatches:{...(previous?.appliedBatches ?? {}),
          [batchCommandId]:{rev:outcome.campaignRev,applied:outcome.applied}}})
    }
    return outcome.ok
      ? {ok:true,replayed:outcome.replayed===true,applied:outcome.applied ?? 0,rev:outcome.campaignRev}
      : outcome
  }
  check(['event','state'].includes(cmd),'Comando sconosciuto')
  return await runEventCommand(args,{c,global,cmd})
}
function recordExcludedGlobalSampleIfNeeded(runId, attempt) {
  try {
    const analyticsDir = join(dirname(paths.global), 'analytics')
    const settingsFile = join(analyticsDir, 'settings.json')
    if (!fs.existsSync(settingsFile)) return
    rejectLink(settingsFile)
    const st = read(settingsFile)
    const rootHash = createHash('sha256').update(JSON.stringify(fs.realpathSync(root), null, 2) + '\n').digest('hex')
    // Nota: analytics/settings.mjs e sources/codex.mjs usano sha256Hex sulla stringa raw.
    const rootHashRaw = createHash('sha256').update(fs.realpathSync(root)).digest('hex')
    const excludedList = Array.isArray(st?.excludedProjects) ? st.excludedProjects : []
    const isExcludedProj = excludedList.includes(rootHashRaw) || excludedList.includes(rootHash)
    if (st?.enabled !== false && !isExcludedProj) return
    const outFile = join(analyticsDir, 'excluded-samples.jsonl')
    rejectLink(outFile)
    fs.mkdirSync(analyticsDir, { recursive: true })
    const line = JSON.stringify({
      sampleHash: hash([runId, attempt]),
      projectHashPrefix: rootHashRaw.slice(0, 16),
      at: new Date().toISOString(),
    }) + '\n'
    fs.appendFileSync(outFile, line, { mode: 0o600 })
  } catch {}
}
function hash(c) {return createHash('sha256').update(json(c)).digest('hex')}
function policyHash({feedback,reviewLoop,smartDelegation,...policy},role='review') {
  // Conserva la firma dei run esistenti: feedback, reviewLoop e Smart
  // Delegation non cambiano le rotte autorizzate del motore.
  if(role!=='review' || !policy.profiles.Adaptive.flashReviewLimit) {
    const {flashReviewLimit,...Adaptive}=policy.profiles.Adaptive
    policy.profiles={...policy.profiles,Adaptive}
  }
  if(!policy.profiles.Adaptive.flashWorkersOnly) {
    const {flashWorkersOnly,...Adaptive}=policy.profiles.Adaptive
    policy.profiles={...policy.profiles,Adaptive}
  }
  return hash(policy)
}
function output(s) {
  const {routes,policy,observations,attemptExecutions,assisted,...state} = s
  return {...state,current:routes[s.attempt-1]}
}
const cliRawArgs = process.argv.slice(2)
const cliCompact = isCompactRequested(cliRawArgs)
const cliCmd = stripCompactFlag(cliRawArgs)[0] ?? 'status'
Promise.resolve(main(cliRawArgs))
  .then(result => {
    if (cliCompact) {
      if (typeof result === 'string') {
        process.stdout.write(result.endsWith('\n') ? result : result + '\n')
      } else {
        const kind = ['status','plan','analytics','live','worktree','plan-run','event-batch'].includes(cliCmd) ? cliCmd : 'generic'
        const out = formatOutput(result, { compact: true, kind })
        process.stdout.write(out.endsWith('\n') ? out : out + '\n')
      }
    } else {
      process.stdout.write(json(result))
    }
  })
  .catch(e => {
    if(cliCmd==='hook') process.stdout.write('{}')
    else {console.error(process.env.CODEX_ORCHESTRATOR_DEBUG==='1' ? e.stack : e.message);process.exitCode=1}
  })
