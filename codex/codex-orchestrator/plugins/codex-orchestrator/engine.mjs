import defaults from './defaults.json' with { type: 'json' }
import {resolveReviewConfig} from './review/config.mjs'
import {
  DEFAULT_SMART_CONFIG, validateSmartConfig, validateRoute, routeFromModelId, modelIdFromRoute
} from './smart/contracts.mjs'
import {
  evaluatePolicy, explainPolicy, hasSensitiveTrust, normalizePolicyTrust,
  normalizeProjectKey,
} from './ux/policy.mjs'
import {normalizeLabelValue} from './labels.mjs'
import {IDENTITY_FOLLOW_CHAT} from './ux/identity.mjs'

export const levelCount = defaults.profiles.Adaptive.levels.length
const defaultConfig = {
  ...defaults,
  smartDelegation: {...DEFAULT_SMART_CONFIG, ...(defaults.smartDelegation ?? {})}
}

// Gli override della versione 1.0 avevano sei posizioni, anche se vuote.
export const policyKeys={mode:'providerMode',openaiOnly:'openaiOnly',allowedModels:'externalModels',maxExternalRisk:'maxExternalRisk'}
export function upgrade(config) {
  if(config && Object.hasOwn(config,'providerPolicy')) {
    const {providerPolicy,...rest}=config
    check(providerPolicy && typeof providerPolicy==='object' && !Array.isArray(providerPolicy),'providerPolicy non valida')
    for(const [key,value] of Object.entries(providerPolicy)) {
      check(Object.hasOwn(policyKeys,key) && !Object.hasOwn(rest,policyKeys[key]),'Chiave provider sconosciuta o duplicata: '+key)
      rest[policyKeys[key]]=value
    }
    config=rest
  }
  const levels = config?.profiles?.Adaptive?.levels
  if (!Array.isArray(levels) || levels.length !== 6) return config
  const copy = structuredClone(config)
  const rows = copy.profiles.Adaptive.levels
  if (rows[5]?.effort === 'max' && (rows[5].model ?? 'gpt-6.3-astra') === 'gpt-6.3-astra')
    delete rows[5].effort
  while (rows.length < levelCount) rows.push({})
  return copy
}

const standard = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra']
const limited = ['low', 'high', 'max']
// Gli ID senza "/" sono modelli OpenAI come li espone Codex; quelli nella
// forma provider/modello passano da un provider esterno.
const openaiId = /^[a-zA-Z0-9][\w.-]*$/
const providerId = /^[a-zA-Z0-9][\w.-]*(\/[\w][\w.:+-]*)+$/
export const catalog = {
  'gpt-6-luna': standard.slice(0, 5),
  'gpt-6.2-sol': standard,
  'gpt-6.3-astra': standard,
  'gpt-6.2-astra': standard,
  'gpt-6.1-terra': standard,
  'gpt-6.1-sol': standard,
  'zai-coding/glm-5.3': limited,
  'deepseek/deepseek-v4-pro': limited,
  'openrouter/deepseek-v4.1-flash-1214': limited,
  'openrouter/deepseek-flash-latest': limited,
  'deepseek/deepseek-v4.1-flash': limited,
  'opencode-go/deepseek-v4-pro': ['high', 'max'],
  'opencode-go/deepseek-v4.1-flash': limited
}
export function check(ok, message) {
  if (!ok) throw Error(message)
}
export const isProvider = id => id.includes('/')
// Un profilo può delegare la scelta del supervisore alla chat corrente con
// «follow-chat». In quel caso `recommendedSupervisor` resta un consiglio
// facoltativo: se presente viene trattato come rotta supervisore, altrimenti
// il profilo non richiede un modello supervisore specifico.
export function isFollowChatSupervisor(value) {
  return value === IDENTITY_FOLLOW_CHAT
    || (value !== null && typeof value === 'object' && !Array.isArray(value)
      && value.model === IDENTITY_FOLLOW_CHAT)
}
function supervisorEntry(profile) {
  const supervisor = profile?.supervisor
  if (isFollowChatSupervisor(supervisor)) {
    const recommended = profile?.recommendedSupervisor
    return recommended && typeof recommended.model === 'string'
      ? {model: recommended.model, effort: recommended.effort, recommended: true}
      : null
  }
  return supervisor ?? null
}
const SUPERVISOR_FIELDS = ['model', 'effort']
export function models(c) {
  return {...catalog,...Object.fromEntries(c.externalCatalog.map(m=>[m.id,m.efforts]))}
}
function integer(n, min, max) {
  check(Number.isInteger(n) && n >= min && n <= max, 'Intero richiesto tra ' + min + ' e ' + max)
}
// Il campo `supervisor` accetta sia l'oggetto storico {model, effort} sia la
// sentinella stringa «follow-chat». Il passaggio da una forma all'altra non
// riusa le chiavi della forma precedente.
function mergeSupervisor(base, patch, path) {
  if (patch === IDENTITY_FOLLOW_CHAT) return IDENTITY_FOLLOW_CHAT
  check(patch && typeof patch === 'object' && !Array.isArray(patch), 'Supervisore non valido in ' + path)
  if (base && typeof base === 'object' && !Array.isArray(base) && !isFollowChatSupervisor(base)) {
    return merge(base, patch, path)
  }
  const unknown = Object.keys(patch).find(field => !SUPERVISOR_FIELDS.includes(field))
  check(unknown === undefined, 'Chiave sconosciuta ' + path + '.' + unknown)
  return {...patch}
}
// `recommendedSupervisor` è un consiglio facoltativo e può nascere insieme a
// «follow-chat»: la fusione con i valori preesistenti resta per campo.
function mergeRecommendedSupervisor(base, patch, path) {
  if (patch === null) return null
  check(patch && typeof patch === 'object' && !Array.isArray(patch), 'Supervisore consigliato non valido in ' + path)
  const unknown = Object.keys(patch).find(field => !SUPERVISOR_FIELDS.includes(field))
  check(unknown === undefined, 'Chiave sconosciuta ' + path + '.' + unknown)
  const current = base && typeof base === 'object' && !Array.isArray(base) ? base : {}
  return {...current, ...patch}
}
function merge(base, patch, path = '') {
  if (Array.isArray(base)) {
    check(Array.isArray(patch), 'Lista richiesta in ' + path)
    if (!path.endsWith('.levels')) return patch
    check(patch.length === base.length, 'Servono ' + base.length + ' livelli')
    return patch.map((v, i) => merge(base[i], v, path + '.' + i))
  }
  if (base && typeof base === 'object') {
    check(patch && typeof patch === 'object' && !Array.isArray(patch), 'Oggetto richiesto in ' + path)
    const result = {...base}
    for (const [k,v] of Object.entries(patch)) {
      if (k === 'supervisor') {
        result[k] = mergeSupervisor(base[k], v, path + '.supervisor')
      } else if (k === 'recommendedSupervisor') {
        result[k] = mergeRecommendedSupervisor(base[k], v, path + '.recommendedSupervisor')
      } else if (LABEL_KEYS[k] !== undefined && Object.hasOwn(base, k)) {
        result[k] = normalizeLabelValue(LABEL_KEYS[k], v)
      } else if (['external','externalEffort'].includes(k) && Object.hasOwn(base, 'model') && !path.endsWith('.supervisor')) {
        check(v === null || typeof v === 'string', 'Modello esterno non valido')
        result[k] = v
      } else {
        check(Object.hasOwn(base,k), 'Chiave sconosciuta ' + path + '.' + k)
        result[k] = merge(base[k], v, path + '.' + k)
      }
    }
    return result
  }
  check(typeof base === typeof patch, 'Tipo non valido in ' + path)
  return patch
}
function validate(c) {
  check(['auto','openai-only','hybrid','external-only'].includes(c.providerMode),'Modalità provider non valida')
  c.maxExternalRisk=normalizeLabelValue('risk',c.maxExternalRisk)
  integer(c.maxExternalRisk,0,1)
  validateSmartConfig(c.smartDelegation)
  integer(c.feedback.halfLifeDays,1,3650)
  const ids = new Set()
  for (const m of c.externalCatalog) {
    check(m && typeof m.id==='string' && (providerId.test(m.id) || openaiId.test(m.id))
      && !ids.has(m.id) && Object.keys(m).every(k=>['id','efforts','cost'].includes(k)),
      'Modello personale duplicato o non valido. Usare un ID OpenAI oppure provider/modello')
    check(Array.isArray(m.efforts) && m.efforts.length && m.efforts.every(e=>
      typeof e==='string' && /^[a-z][a-z0-9_-]{0,30}$/.test(e)), 'Effort del modello non validi')
    check(m.cost===undefined || Number.isFinite(m.cost) && m.cost>=0,'Costo del modello non valido')
    ids.add(m.id)
  }
  const available = models(c)
  check(Object.hasOwn(c.profiles,c.profile), 'Profilo sconosciuto')
  integer(c.profiles.Adaptive.flashReviewLimit,0,2)
  integer(c.loop.maxAttempts,1,10)
  integer(c.loop.maxCorrections,0,2)
  integer(c.loop.maxEvents,1,100)
  integer(c.learning.explorationPct,0,100)
  integer(c.learning.explorationBudget,0,10000)
  check(Number.isFinite(c.learning.takeoverCost) && c.learning.takeoverCost>=0,'Costo di subentro non valido')
  integer(c.learning.minSamples,3,1000)
  integer(c.learning.lookbackDays,1,3650)
  integer(c.learning.maxSuccessGapPct,0,100)
  check(Number.isFinite(c.learning.helpCost) && c.learning.helpCost>=0,'Costo di assistenza non valido')
  for (const r of c.profiles.Adaptive.levels)
    check(Number.isFinite(r.cost) && r.cost>=0,'Costo di livello non valido')
  for (const m of c.externalModels)
    check(typeof m === 'string' && m.includes('/') && Object.hasOwn(available,m), 'Provider esterno sconosciuto')
  for (const p of Object.values(c.profiles)) {
    integer(p.parallel,1,12)
    const supervisor=supervisorEntry(p)
    const rows=[...(supervisor ? [supervisor] : []),...(p.levels ?? Object.values(p.roles))]
    for (const r of rows) {
      if (p.levels && r.model === 'gpt-6.3-astra')
        check(['low','medium','high','xhigh'].includes(r.effort),'Adaptive limita GPT-6.3 Astra a xhigh')
      check(typeof r.model==='string' && (r===supervisor || !isProvider(r.model)) && Object.hasOwn(available,r.model) && available[r.model].includes(r.effort),
        'Modello o effort non valido ' + r.model + '/' + r.effort)
      if (r.external != null)
        check(isProvider(r.external) && available[r.external]?.includes(r.externalEffort ?? r.effort),
          'Modello o effort esterno non valido ' + r.external + '/' + r.effort)
    }
    if (p.recommendedSupervisor != null) {
      const r=p.recommendedSupervisor
      check(typeof r.model==='string' && Object.hasOwn(available,r.model) && available[r.model].includes(r.effort),
        'Supervisore consigliato non valido ' + r.model + '/' + r.effort)
    }
  }
  return c
}
// Gli argomenti espliciti del motore sono già autorizzati. Per i file provenienti
// dal repository la CLI passa i permessi confermati fuori dal progetto.
export function resolveConfig(global = {}, project = {}, approval, consent = {}, request = {}) {
  check(!Object.hasOwn(project,'externalCatalog'),'Il catalogo esterno è solo globale')
  check(request && typeof request==='object' && !Array.isArray(request),'Override della richiesta non valido')
  const {reviewLoop:globalLoop,...base}=upgrade(global)
  const {reviewLoop:projectLoop,...local}=upgrade(project)
  const {reviewLoop:requestLoop,...current}=upgrade(request)
  check(!Object.hasOwn(current,'externalCatalog'),'Il catalogo esterno è solo globale')
  const g = validate(merge(defaultConfig,base))
  // Un setup completo locale sceglie la propria scala. Le restrizioni e
  // i consensi globali continuano a essere verificati sul profilo originale,
  // mentre Flash, revisore e cicli del preset precedente non devono restare.
  let inheritedConfig=g
  if(local.profile==='Adaptive' && local.providerMode && local.profiles?.Adaptive?.supervisor) {
    const Adaptive={...defaultConfig.profiles.Adaptive,parallel:g.profiles.Adaptive.parallel}
    inheritedConfig={...g,profiles:{...g.profiles,Adaptive},loop:{...g.loop,maxAttempts:defaultConfig.loop.maxAttempts}}
  }
  let c = validate(merge(inheritedConfig,local))
  if(Object.keys(current).length) c=validate(merge(c,current))
  c.reviewLoop=resolveReviewConfig(globalLoop,projectLoop,requestLoop,c.profiles[c.profile].flashReviewLimit).effective
  for (const key of ['explorationPct','explorationBudget'])
    c.learning[key] = Math.min(g.learning[key],c.learning[key])
  c.openaiOnly ||= g.openaiOnly || g.providerMode==='openai-only' || c.providerMode==='openai-only'
  c.learning.global &&= g.learning.global
  c.feedback.implicit &&= g.feedback.implicit
  // Una vecchia lista globale senza opt-in era inattiva anche nella 2.1.
  const legacyDisabled=global.externalModels && global.openaiOnly===undefined && !global.providerPolicy
  const inherited=legacyDisabled ? [] : g.externalModels
  if(!Object.hasOwn(local,'externalModels')) c.externalModels=inherited
  if(approval!==undefined) {
    const granted=Array.isArray(approval?.allowedModels) ? approval.allowedModels : []
    const authorized=id=>inherited.includes(id) || granted.includes(id)
    const allowed=c.externalModels.filter(authorized)
    const riskAllowed=allowed.every(id=>(inherited.includes(id) && g.maxExternalRisk===1) ||
      (granted.includes(id) && approval.maxExternalRisk===1))
    if(allowed.length!==c.externalModels.length || (c.maxExternalRisk===1 && !riskAllowed))
      c.providerApprovalRequired=true
    c.externalModels=allowed
    if(!riskAllowed) c.maxExternalRisk=0
  }
  if(c.openaiOnly) c.externalModels=[]
  const supervisor=supervisorEntry(c.profiles[c.profile])?.model ?? null
  const external=supervisor!==null && isProvider(supervisor)
  c.mode=c.openaiOnly ? 'openai-only' : c.providerMode==='auto'
    ? (c.externalModels.length ? 'hybrid' : 'openai-only') : c.providerMode
  // Solo OpenAI adotta la strategia di Astra First senza abilitare Flash.
  // Rispetta gli override espliciti e non mutare gli oggetti ereditati.
  if(c.profile==='Adaptive' && c.mode==='openai-only') {
    const reviewAndEscalation=local.profiles?.Adaptive?.reviewAndEscalation ??
      global.profiles?.Adaptive?.reviewAndEscalation ?? true
    c.profiles={...c.profiles,Adaptive:{...c.profiles.Adaptive,reviewAndEscalation}}
    c.loop={...c.loop,maxAttempts:local.loop?.maxAttempts ?? global.loop?.maxAttempts ?? 2}
  }
  const policyTrust = consent.policy !== undefined ? normalizePolicyTrust(consent.policy) : null
  if(consent.projectKey!==undefined) c.projectKey=normalizeProjectKey(consent.projectKey)
  if(policyTrust){
    c.policyDecisions=policyTrust.decisions
    c.policyRevocations=policyTrust.revocations
    c.sensitiveProviders=validateTrust(policyTrust.legacyProviders)
  } else {
    c.sensitiveProviders=validateTrust(consent.sensitiveProviders ?? ['openai'])
  }
  if(consent.now!==undefined && consent.now!==null){
    check(typeof consent.now==='string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(consent.now) &&
      new Date(consent.now).toISOString()===consent.now,'Istante policy non valido')
    c.policyNow=consent.now
  }
  if(consent.identity!==undefined && consent.identity!==null) c.identityProof=structuredClone(consent.identity)
  if(consent.requireIdentity!==undefined){
    check(typeof consent.requireIdentity==='boolean','requireIdentity non valido')
    c.requireIdentity=consent.requireIdentity
  }
  const legacySupervisorApproved=external && consent.supervisor===supervisor &&
    consent.profile===c.profile && consent.maxExternalRisk>=c.maxExternalRisk
  const explicitConsent=consent.supervisorConsent ?? (legacySupervisorApproved ? {
    model:supervisor,
    projectKey:c.projectKey ?? 'legacy-unbound',
    contextApproved:true,
    maxExternalRisk:consent.maxExternalRisk,
  } : null)
  if(explicitConsent!==null) c.supervisorConsent=structuredClone(explicitConsent)
  if(external){
    const supervisorPolicy=explainEnginePolicy(c,supervisor,'supervisor',c.maxExternalRisk)
    // Un consenso esplicito è richiesto anche quando una revoca o un diniego
    // rendono la rotta non autorizzata: il chiamante deve vedere il consenso
    // mancante invece di un generico errore di policy.
    c.supervisorApprovalRequired=!supervisorPolicy.allowed
  } else c.supervisorApprovalRequired=false
  c.sensitive=consent.sensitive===true
  c.sensitiveExternalModels=c.externalModels.filter(id=>trustedForSensitive(c,id,'worker'))
  const smart={...c.smartDelegation}
  // Un diniego esplicito dell'utente prevale sul preset o sulla richiesta.
  if(consent.smartDelegation===false) smart.enabled=false
  if(consent.automationAllowed===false && smart.activation==='auto') smart.activation='invoked'
  if(consent.sessionConsent===false && smart.activation==='session') smart.activation='invoked'
  c.smartDelegation=validateSmartConfig(smart)
  c.blockedReason=policyBlock(c)
  return c
}

// La fiducia si riferisce al primo segmento esatto dell'ID. Il nome openai
// è riservato ai modelli nativi, non a una rotta di terze parti openai/...
export function validateTrust(ids) {
  check(Array.isArray(ids) && ids.every(id=>typeof id==='string' &&
    /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(id) && id!=='none' &&
    (id.toLowerCase()!=='openai' || id==='openai')), 'Provider non valido: usare nomi esatti, ad esempio openai,azienda')
  return [...new Set(ids)]
}
function policyRoleFor(role='worker') {
  if(role==='review' || role==='reviewer') return 'reviewer'
  if(role==='supervisor') return 'supervisor'
  return 'worker'
}

// Adapter unico fra configurazione risolta e policy UX v1. Gli input legacy
// senza projectKey restano confinati al segnaposto `legacy-unbound`, quindi
// non possono soddisfare decisioni legate a un progetto reale.
export function enginePolicyInput(c,{model,role='worker',risk=0,trustOnly=false}={}) {
  const input={
    schemaVersion:1,
    model,
    role:policyRoleFor(role),
    risk,
    projectKey:c.projectKey ?? 'legacy-unbound',
    mode:c.mode,
    providerMode:c.providerMode,
    openaiOnly:c.openaiOnly===true,
    allowedModels:c.externalModels ?? [],
    maxExternalRisk:c.maxExternalRisk ?? 0,
    sensitive:c.sensitive===true,
    trust:{
      legacyProviders:c.sensitiveProviders ?? ['openai'],
      decisions:c.policyDecisions ?? [],
      revocations:c.policyRevocations ?? [],
    },
    supervisorConsent:c.supervisorConsent ?? null,
    identity:c.identityProof ?? null,
    requireIdentity:c.requireIdentity===true,
    trustOnly,
  }
  if(c.policyNow!==undefined) input.now=c.policyNow
  return input
}

function explainEnginePolicy(c,model,role='worker',risk=0,options={}) {
  return explainPolicy(enginePolicyInput(c,{model,role,risk,...options}))
}

function engineModelAllowed(c,model,role='worker',risk=0) {
  if(typeof model!=='string' || !model) return false
  return explainEnginePolicy(c,model,role,risk).allowed
}

export function trustedForSensitive(c,id,role='worker') {
  if(typeof id!=='string' || !id) return false
  return hasSensitiveTrust(enginePolicyInput(c,{model:id,role,risk:2}))
}
function flashWorkers(c) {
  return c.profile==='Adaptive' && c.profiles.Adaptive.flashWorkersOnly
}
// Daily usa Flash per L0-L4 e riserva L5-L7 ad Astra. Il limite di review
// contraddistingue questa scala ibrida da Flash First (flashWorkersOnly).
function dailyRouting(c) {
  const p = c.profiles.Adaptive
  return c.profile==='Adaptive' && !p.flashWorkersOnly && p.flashReviewLimit>0
}
function workerAllowed(c,r,risk,role='worker') {
  return (!flashWorkers(c) || r.external==='deepseek/deepseek-v4.1-flash') && externalAllowed(c,r.external,risk,role)
}
function nativeAllowed(c,risk,role='worker') {
  if(c.mode==='external-only' || c.openaiOnly && c.providerMode==='external-only') return false
  return engineModelAllowed(c,'gpt-6.3-astra',role,risk)
}
function externalAllowed(c,id,risk,role='worker') {
  if(!id) return false
  return engineModelAllowed(c,id,role,risk)
}

// Il consenso del supervisore è distinto dalla lista dei worker autorizzati.
// Una configurazione incompleta resta ispezionabile e correggibile.
export function policyBlock(c, risk=0) {
  const profile=c.profiles[c.profile]
  const supervisor=supervisorEntry(profile)?.model ?? null
  const external=supervisor!==null && isProvider(supervisor)
  const onlyExternal=c.mode==='external-only'
  if(c.openaiOnly && c.providerMode==='external-only')
    return 'External Only incompatibile con il blocco OpenAI Only'
  if(external && (c.mode==='openai-only' || c.providerMode==='auto'))
    return 'Supervisore esterno non consentito: scegliere esplicitamente hybrid o external-only senza blocco OpenAI'
  if(onlyExternal && !external) return 'External Only richiede un supervisore esterno'
  const sensitive=c.sensitive || risk===2
  if(sensitive && !trustedForSensitive(c,supervisor))
    return 'Task sensibile: supervisore non attendibile. Verificare trust status prima di aprire la chat'
  if(external && c.supervisorApprovalRequired)
    return 'Consenso del supervisore esterno mancante o revocato (Policy): verificare status e autorizzare il modello nel progetto'
  if(!sensitive && external && risk>c.maxExternalRisk)
    return 'Rischio superiore al limite del provider esterno'
  if(onlyExternal) {
    const rows=profile.levels ?? Object.values(profile.roles)
    const missing=rows.findIndex(r=>!r.external || !c.externalModels.includes(r.external))
    if(missing>=0) return 'External Only: manca un worker autorizzato per '+
      (profile.levels?'L'+missing:Object.keys(profile.roles)[missing])
  }
  if(sensitive && !nativeAllowed(c,2)){
    const rows=profile.levels ?? Object.values(profile.roles)
    if(!rows.some(r=>externalAllowed(c,r.external,2,'worker'))) return 'Task sensibile: nessun worker attendibile nel profilo'
  }
  if(supervisor!==null){
    const supervisorPolicy=explainEnginePolicy(c,supervisor,'supervisor',risk)
    if(!supervisorPolicy.allowed){
      if(supervisorPolicy.reason==='IDENTITY_REQUIRED')
        return 'Identità del supervisore non verificata: impossibile condividere il contesto'
      if(!['external_supervisor_blocked','supervisor_consent_missing','supervisor_mode_explicit_required'].includes(supervisorPolicy.detail))
        return 'Policy: supervisore non autorizzato per questo ruolo o rischio'
    }
  }
  return null
}

// Modelli ed effort richiesti dalla configurazione, una voce per ciascuno.
// Le alternative esterne contano solo se autorizzate.
export function requirements(c) {
  const rows = []
  for (const [name, p] of Object.entries(c.profiles)) {
    const supervisor=supervisorEntry(p)
    const supervisorModel=supervisor?.model ?? null
    if(name!==c.profile && (flashWorkers(c) || c.mode==='external-only' || c.sensitive
      || (c.mode==='openai-only' && supervisorModel!==null && isProvider(supervisorModel)))) continue
    if(supervisor && !supervisor.recommended)
      rows.push({profile:name, where:'supervisor', model:supervisor.model, effort:supervisor.effort})
    const entries = p.levels ? p.levels.map((r,i)=>['levels.'+i,r]) : Object.entries(p.roles)
    for (const [where, r] of entries) {
      const level = where.startsWith('levels.') ? Number(where.slice('levels.'.length)) : null
      const dailyPlaceholder = name===c.profile && dailyRouting(c) && level!==null && level<automaticCeiling
      if(!flashWorkers(c) && !dailyPlaceholder && nativeAllowed(c,0))
        rows.push({profile:name, where, model:r.model, effort:r.effort})
      if (workerAllowed(c,r,0))
        rows.push({profile:name, where, model:r.external, effort:r.externalEffort ?? r.effort, external:true})
    }
  }
  return rows
}
export function missing(c, available) {
  return requirements(c).filter(r => !available[r.model]?.includes(r.effort))
}

// Fondi un patch di override sopra un oggetto esistente. Le liste di oggetti
// (i livelli) si fondono per posizione; le altre liste vengono sostituite.
// Sui campi etichettabili accetta sia il numero legacy sia l'etichetta.
const LABEL_KEYS = {maxExternalRisk:'risk', risk:'risk', complexity:'complexity', uncertainty:'uncertainty'}
function labelValue(key, v) {
  const domain = LABEL_KEYS[key]
  if (domain === undefined) return v
  return typeof v === 'string' || typeof v === 'number' ? normalizeLabelValue(domain, v) : v
}
export function applyPatch(target, patch) {
  for (const [k, v] of Object.entries(patch)) {
    if (Array.isArray(v)) {
      const objects = v.length > 0 && v.every(item => item && typeof item === 'object' && !Array.isArray(item))
      if (objects && Array.isArray(target[k])) {
        check(target[k].length === v.length, 'Lista non allineabile in ' + k)
        target[k] = v.map((item, i) => item && typeof item === 'object' && !Array.isArray(item)
          ? applyPatch(target[k][i] ?? {}, item) : item)
      } else target[k] = v
    } else if (v && typeof v === 'object') target[k] = applyPatch(target[k] ?? {}, v)
    else target[k] = labelValue(k, v)
  }
  return target
}

// Sostituisce un modello in tutte le voci dei profili e restituisce il patch
// di override con le sole voci modificate. Un ID OpenAI sostituisce i campi
// model e supervisore; un ID provider sostituisce i campi external. Sostituire
// un provider con un ID OpenAI rimuove l'alternativa esterna.
export function swapModel(c, oldId, newId, mapping = {}) {
  const efforts = models(c)[newId]
  check(efforts, 'Modello nuovo non in catalogo. Registrarlo prima con model add')
  check(isProvider(oldId) || !isProvider(newId), 'Per sostituire un modello OpenAI serve un altro ID OpenAI')
  const toNew = effort => {
    const mapped = mapping[effort] ?? effort
    check(efforts.includes(mapped), `Effort ${effort} non disponibile per ${newId}. Mappare con ${effort}=<nuovo>`)
    return mapped
  }
  const entry = r => {
    const next = {}
    if (r.model === oldId) {
      next.model = newId
      next.effort = toNew(r.effort)
      // L'alternativa esterna senza effort esplicito mantenga quello originale.
      if (r.external != null && r.externalEffort == null && next.effort !== r.effort) next.externalEffort = r.effort
    } else if (r.external === oldId) {
      if (isProvider(newId)) {
        next.external = newId
        next.externalEffort = toNew(r.externalEffort ?? r.effort)
      } else {
        // Un override esplicito null rimuove l'alternativa ereditata dai predefiniti.
        next.external = null
        next.externalEffort = null
      }
    } else return {}
    return next
  }
  const profiles = {}
  for (const [name, p] of Object.entries(c.profiles)) {
    const changed = {}
    if (isFollowChatSupervisor(p.supervisor)) {
      if (p.recommendedSupervisor?.model === oldId)
        changed.recommendedSupervisor = {model:newId, effort:toNew(p.recommendedSupervisor.effort)}
    } else if (p.supervisor?.model === oldId) {
      changed.supervisor = {model:newId, effort:toNew(p.supervisor.effort)}
    }
    if (p.levels) {
      const levels = p.levels.map(entry)
      if (levels.some(r => Object.keys(r).length)) changed.levels = levels
    } else {
      const roles = Object.fromEntries(Object.entries(p.roles).map(([role, r]) => [role, entry(r)])
        .filter(([, r]) => Object.keys(r).length))
      if (Object.keys(roles).length) changed.roles = roles
    }
    if (Object.keys(changed).length) profiles[name] = changed
  }
  check(Object.keys(profiles).length, 'Modello non usato dai profili: ' + oldId)
  return {profiles}
}
// Vocabolario comune ai progetti. Nessuna etichetta libera nello storico globale.
export const categories = ['general','coding','feature','refactor','bugfix','algorithm',
  'architecture','performance','security','database','ui','infrastructure',
  'unit-test','integration-test','documentation','analysis',
  'writing','creative-writing','editing','translation','documents','presentations',
  'spreadsheets','graphic-design','illustration','image-editing','video','animation',
  'audio','multimedia']

export const automaticCeiling=5
// Con questa strategia L5 è la base delle revisioni e il primo recupero.
function flashReview(c,role) {
  return c.profile==='Adaptive' && role==='review' && c.profiles.Adaptive.flashReviewLimit>0
}
export function reviewRoute(c,role) {
  if(flashReview(c,role)) return true
  return c.profile==='Adaptive' && c.profiles.Adaptive.reviewAndEscalation && role==='review'
}
export function minimumLevel(c,role,score) {
  if(flashReview(c,role)) return 4
  if(reviewRoute(c,role)) return automaticCeiling
  return c.profiles.Adaptive.reviewAndEscalation && score>=2 ? 2 : 0
}
export function plan(c, role, complexity, risk, uncertainty, category='general',requestedLevel,{smartReview=false}={}) {
  check(c.enabled, 'Orchestrazione disattivata')
  check(Object.hasOwn(defaults.profiles.Economy.roles,role), 'Ruolo non valido')
  check(categories.includes(category),'Categoria non valida. Usare ' + categories.join(', '))
  complexity=normalizeLabelValue('complexity',complexity)
  risk=normalizeLabelValue('risk',risk)
  if(c.sensitive) risk=2
  const blocked=policyBlock(c,risk)
  check(!blocked,blocked)
  uncertainty=normalizeLabelValue('uncertainty',uncertainty)
  const score = Math.max(complexity + risk + uncertainty, risk === 2 ? 4 : 0)
  const adaptive=c.profile==='Adaptive'
  check(requestedLevel===undefined || adaptive && [6,7].includes(requestedLevel),
    'Solo Adaptive accetta --level=6 o --level=7 su richiesta esplicita')
  const pinned=flashReview(c,role)
  check(!pinned || requestedLevel===undefined,'Review riservata a DeepSeek Flash L4')
  // La review Smart parte da L4, mantenendo L5 per i task più complessi.
  const smartLevel=smartReview && role==='review' && adaptive
    && requestedLevel===undefined ? Math.min(automaticCeiling,Math.max(4,score)) : undefined
  const initialLevel=pinned ? 4 : smartLevel ?? (adaptive ? requestedLevel ?? Math.max(minimumLevel(c,role,score),Math.min(score,automaticCeiling)) : undefined)
  const routes = routesAt(c,role,risk,initialLevel ?? score)
  check(routes.length,flashWorkers(c) || dailyRouting(c)
    ? 'Delega sospesa: DeepSeek Flash non autorizzato per questo rischio o livello'
    : 'Task sensibile: nessun worker attendibile per il livello o ruolo scelto')
  return {profile:c.profile,role,category,complexity,risk,uncertainty,score,initialLevel,requestedLevel,routes,rev:0,attempt:1,
    corrections:0,help:0,pending:null,action:'spawn'}
}
function routeRowsAt(c,role,risk,level) {
  const p = c.profiles[c.profile]
  if(flashReview(c,role)) {
    const {external:model,externalEffort:effort}=p.levels[4]
    check(model==='deepseek/deepseek-v4.1-flash' && effort==='max' && externalAllowed(c,model,risk,'reviewer'),
      'Review sospesa: DeepSeek Flash max L4 assente o non autorizzato per questo rischio')
    return [[{model,effort}]]
  }
  const routePolicyRole=policyRoleFor(role)
  const escalate=p.reviewAndEscalation && level<automaticCeiling
  const levels = escalate ? [p.levels[level],...p.levels.slice(automaticCeiling)] :
    p.levels?.slice(level) ?? [p.roles[role]]
  const rows = []
  for (const r of levels) {
    // In Daily il modello nativo dei livelli Flash è solo un campo obbligatorio
    // dello schema: non deve diventare un ripiego quando Flash manca.
    const levelIndex = p.levels?.indexOf(r) ?? -1
    const externalPrimary = dailyRouting(c) && levelIndex>=0 && levelIndex<automaticCeiling
    const models = workerAllowed(c,r,risk,routePolicyRole) ? [r.external] : []
    if(!externalPrimary && !flashWorkers(c) && engineModelAllowed(c,r.model,routePolicyRole,risk)) models.push(r.model)
    // Non promuovere automaticamente un livello iniziale privo di rotte.
    if(!models.length && !rows.length) return []
    // Quando Flash è ammesso, il modello locale dello stesso livello
    // è alternativo alla partenza. Il recupero passa direttamente a L5.
    if(escalate && r===levels[0]) models.splice(1)
    const routes = []
    for (const model of models) {
      const prev = routes.at(-1) ?? rows.at(-1)?.at(-1)
      const effort = model===r.external ? r.externalEffort ?? r.effort : r.effort
      if (prev && prev.model === model && prev.effort === effort) continue
      routes.push({model,effort})
    }
    if(routes.length) rows.push(routes)
  }
  return rows
}
export function routesAt(c,role,risk,level) {
  return routeRowsAt(c,role,risk,level).flat()
}

function routeKey(route) {
  return `${route.provider}/${route.model}/${route.effort}`
}

// Normalizza sia il catalogo storico {id: [effort]} sia le rotte disponibili
// dell'host nel formato HostInput/Route. Le voci mancanti non sono assunte
// disponibili. Il chiamante deve fornire lo stato esplicito.
export function normalizeAvailability(c, availability) {
  if (availability === undefined) {
    availability = c && typeof c==='object' && !Array.isArray(c) && c.profiles
      ? models(c) : c
  }
  const raw = Array.isArray(availability) ? availability :
    Array.isArray(availability?.routes) ? availability.routes : null
  let result
  if(raw) {
    result = raw.map(item => {
      check(item && typeof item==='object' && !Array.isArray(item),'Rotta di disponibilità non valida')
      const unknown = Object.keys(item).find(key => !['provider','model','effort','status'].includes(key))
      check(unknown===undefined,'Campo sconosciuto nella disponibilità: '+unknown)
      const status = item.status ?? 'available'
      check(['available','unavailable','unknown'].includes(status),'Stato di disponibilità non valido')
      const route = validateRoute({provider:item.provider,model:item.model,effort:item.effort})
      modelIdFromRoute(route)
      return {...route,status}
    })
  } else {
    check(availability && typeof availability==='object' && !Array.isArray(availability),'Disponibilità non valida')
    result = []
    for(const [modelId,efforts] of Object.entries(availability)) {
      check(Array.isArray(efforts),'Effort di disponibilità non validi per '+modelId)
      for(const effort of efforts) {
        const route = validateRoute(routeFromModelId(modelId,effort))
        result.push({...route,status:'available'})
      }
    }
  }
  const keys = result.map(routeKey)
  check(new Set(keys).size===keys.length,'Rotta di disponibilità duplicata')
  return result
}

// Restituisce Route validate e filtrate. Se la prima riga non ha rotte
// disponibili non promuove ai livelli di recupero; lo stesso vale quando
// manca un intero livello della catena.
export function smartRoutesAt(c,role,risk,level,availability) {
  const normalized = routeRowsAt(c,role,risk,level)
    .map(row => row.map(({model,effort}) => validateRoute(routeFromModelId(model,effort))))
  if(availability === undefined) return normalized.flat()
  const available = new Set(normalizeAvailability(c,availability)
    .filter(route => route.status==='available').map(routeKey))
  const routes = []
  for(const row of normalized) {
    const present = row.filter(route => available.has(routeKey(route)))
    if(!present.length) {
      if(!routes.length) return []
      break
    }
    routes.push(...present)
  }
  return routes
}
function finish(s,action) {
  return {...s,action,pending:null}
}
function escalate(s,loop) {
  if (s.attempt >= loop.maxAttempts || s.attempt >= s.routes.length) return finish(s,'takeover')
  return {...finish(s,'replace'),attempt:s.attempt+1}
}
export function advance(c,old,event,id,context={}) {
  const next=advanceLoop(c,old,event,id,context ?? {})
  return flashWorkers(c) && next.action==='takeover' ? finish(next,'blocked') : next
}
function advanceLoop(c,old,event,id,context={}) {
  check(!['verified','blocked','takeover','review_rejected'].includes(old.action),'Ciclo chiuso')
  const s = {...old,rev:old.rev+1}
  if(event==='review_rejected') return finish(s,'review_rejected')
  if (event === 'stop') return finish(s,'blocked')
  check(s.pending ? event === 'reply' && id === s.pending : event !== 'reply','Richiesta pendente o risposta duplicata')
  if (event === 'verified') return finish(s,'verified')
  check(['help','reply','failed','stalled','unavailable','progress'].includes(event),'Evento sconosciuto')
  if (event === 'help') check(id === 'H'+(s.help+1),'ID richiesta errato')
  if(flashWorkers(c) && event==='unavailable') return finish(s,'blocked')
  // In Daily l'indisponibilità di Flash non giustifica un passaggio ad Astra.
  if(dailyRouting(c) && event==='unavailable') return finish(s,'blocked')
  if(flashReview(c,s.role) && (['failed','unavailable','stalled'].includes(event) ||
    !c.loop.enabled || s.rev>=c.loop.maxEvents)) return finish(s,'blocked')
  if (!c.loop.enabled || s.rev >= c.loop.maxEvents) return finish(s,'takeover')
  if (event === 'unavailable') {
    // L'assenza del modello da sola non giustifica una promozione costosa.
    const next=escalate(s,c.loop)
    if(next.action==='replace' && s.profile==='Adaptive' && s.requestedLevel===undefined && !s.corrections) {
      const target=s.routes[next.attempt-1]
      const standard=c.profiles.Adaptive.levels.slice(0,automaticCeiling+1)
      if(!standard.some(r=>r.model===target.model && r.effort===target.effort ||
        r.external===target.model && (r.externalEffort ?? r.effort)===target.effort))
        return finish(s,'takeover')
    }
    return next
  }
  if (event === 'progress') return finish(s,'continue')
  if (event === 'reply') {
    // Un incidente di permesso già classificato non consuma una correzione:
    // il diniego resta distinto da un fallimento tecnico del worker.
    if(context?.reason==='permissions') return {...finish(s,'resume'),corrections:s.corrections}
    const next = s.corrections > 0 && s.attempt < Math.min(s.routes.length,c.loop.maxAttempts)
      ? escalate(s,c.loop) : finish(s,'resume')
    return {...next,corrections:s.corrections+1}
  }
  if (s.corrections >= c.loop.maxCorrections) return finish(s,'takeover')
  if (event === 'help') return {...s,help:s.help+1,pending:id,action:'guide'}
  // Il nuovo agente riceve solo le prove verificate. Il budget resta condiviso.
  if (s.attempt < s.routes.length && s.attempt < c.loop.maxAttempts)
    return {...escalate(s,c.loop),corrections:s.corrections+1}
  return {...finish(s,'correct'),corrections:s.corrections+1}
}
