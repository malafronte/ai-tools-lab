import { routeFromModelId, routesEqual, validateRoute } from './contracts.mjs'

const capabilityFlags = {
  canDelegate:'can-delegate', canRead:'can-read', canWrite:'can-write',
  canIsolate:'can-isolate', canReview:'can-review', parallel:'parallel',
}
function requireValue(ok, message) {
  if (!ok) throw Error('Metadati Smart: '+message)
}
function fields(value, allowed) {
  requireValue(value && typeof value==='object' && !Array.isArray(value)
    && Object.keys(value).every(key=>allowed.includes(key)), 'campi non ammessi')
}

// Only projected tool results. The CLI has no access to the agent's tool bus.
// Bind them to this chat and turn and never cache them or accept permission fields.
export function mergeRuntime(data, values, chatRef, observedRoutes) {
  fields(data,['chatRef','trace','provider','model','reasoningEffort','catalog','capabilities','delegation'])
  requireValue(chatRef && data.chatRef===chatRef,'chat diversa o assente')
  requireValue(data.trace===values.trace && /^(manual|[a-f0-9]{16})$/.test(data.trace),'turno diverso o assente')
  for (const key of ['provider','model','reasoningEffort']) {
    requireValue(data[key]==null || typeof data[key]==='string','identità non valida')
  }
  const sources = {}
  if (data.model && data.reasoningEffort) {
    const native = /^gpt-[a-zA-Z0-9.-]+$/.test(data.model)
    const provider = data.provider || (native ? 'openai' : undefined)
    if (provider || data.model.includes('/')) {
      const route = routeFromModelId(data.model,data.reasoningEffort,provider)
      requireValue(!data.provider || route.provider===data.provider,'provider discordante')
      for (const key of ['provider','model','effort']) {
        const flag = 'chat-'+key
        requireValue(values[flag]===undefined || values[flag]===route[key],'identità discordante')
        values[flag] = route[key]
      }
      sources.identity = 'runtime'
    }
  }
  if (data.capabilities !== undefined) {
    fields(data.capabilities,Object.keys(capabilityFlags))
    for (const [key,value] of Object.entries(data.capabilities)) {
      const flag = capabilityFlags[key]
      const prior = values[flag]
      if (key==='parallel') {
        if (value===null) continue
        requireValue(Number.isInteger(value) && value>=0 && value<=12,'parallel non valido')
        values[flag] = prior===undefined ? value : Math.min(value,Number(prior))
      } else {
        requireValue(typeof value==='boolean','capacità non booleana')
        requireValue(prior===undefined || [true,false,'true','false'].includes(prior),'capacità esplicita non valida')
        values[flag] = value && prior!==false && prior!=='false'
      }
      sources[key] = prior===undefined ? 'runtime' : 'intersection'
    }
  }
  if (data.delegation !== undefined) {
    fields(data.delegation,['toolAvailable','authorized'])
    for (const value of Object.values(data.delegation)) {
      requireValue(value===null || typeof value==='boolean','osservazione della delega non valida')
    }
    const {toolAvailable,authorized} = data.delegation
    const prior = values['can-delegate']
    values['can-delegate'] = toolAvailable===true && authorized===true
      && (prior===undefined || prior===true || prior==='true')
    sources.canDelegate = prior===undefined ? 'runtime' : 'intersection'
    sources.observations = data.delegation
  }
  if (data.catalog !== undefined) {
    requireValue(data.catalog && typeof data.catalog==='object','catalogo non valido')
    const entries = Object.entries(data.catalog)
    requireValue(!Array.isArray(data.catalog) && typeof data.catalog==='object' && entries.length<=128,'catalogo non valido')
    const routes = []
    for (const [model,efforts] of entries) {
      requireValue(Array.isArray(efforts) && efforts.length<=16,'effort non validi')
      for (const effort of new Set(efforts)) {
        const route = routeFromModelId(model,effort)
        if (!routes.some(r=>routesEqual(r,route)) &&
            (!observedRoutes || observedRoutes.some(r=>routesEqual(r,route) && (r.status??'available')==='available'))) {
          routes.push(validateRoute(route))
        }
      }
    }
    values.available = routes
    sources.catalog = observedRoutes ? 'intersection' : 'runtime'
  }
  return sources
}

// The engine uses conservative booleans and numeric limits. Preserve unknown
// observations separately so a fallback zero is never reported as a measurement.
export function delegationReport(host, values, sources, configured) {
  const {toolAvailable=null,authorized=null} = sources.observations ?? {}
  const parallel = values.parallel===undefined && !values.host && !values.capabilities
    ? null : host.capabilities.parallel
  const issues = []
  if (sources.observations) {
    if (toolAvailable!==true) issues.push(toolAvailable===false ? 'tool_unavailable' : 'tool_unknown')
    if (authorized!==true) issues.push(authorized===false ? 'delegation_denied' : 'authorization_unknown')
  }
  if (!host.capabilities.canDelegate && !issues.length) {
    issues.push(values['can-delegate']===undefined && !values.host && !values.capabilities
      ? 'delegation_unknown' : 'cannot_delegate')
  }
  if (parallel===null) issues.push('parallel_unknown')
  else if (parallel===0) issues.push('no_parallel_slot')
  const observed = host.routes.filter(r=>r.status==='available')
  const id = r=>r.provider+'/'+r.model
  const models = [...new Set(observed.map(id))]
  const supervisor = host.chat.route && id(host.chat.route)
  const expected = [...new Set(configured.map(id))].filter(m=>m!==supervisor)
  const missingModels = expected.filter(m=>!models.includes(m))
  const warnings = []
  if (missingModels.length && models.length) {
    if (models.length===1 && models[0]===supervisor) warnings.push('supervisor_only_catalog')
    warnings.push('incomplete_catalog')
  }
  return {
    delegation:{toolAvailable,authorized,parallel,effective:host.capabilities.canDelegate,issues},
    catalog:{models,missingModels,warnings},
  }
}

export function doctorReport(status, host, values, sources, eligible, enabled, configured, storage = null) {
  const issues = []
  const active = status.activation.active
  if (!enabled || !status.enabled || status.blockedReason) issues.push('policy_denied')
  if (!host.permissions.supervisorApproved) issues.push('supervisor_not_allowed')
  if (host.chat.identity==='unknown') issues.push('unknown_identity')
  const report=delegationReport(host,values,sources,configured)
  issues.push(...report.delegation.issues)
  if (!eligible.length) issues.push('no_eligible_route')
  if (!host.chat.idKnown) issues.push('chat_id_missing')
  if (storage && storage.writable === false) issues.push('storage_unwritable')
  const provenance = {
    identity:sources.identity ?? (host.chat.route ? 'arguments' : 'missing'),
    catalog:sources.catalog ?? (values.available!==undefined ? 'arguments' : 'missing'),
  }
  for (const [key,flag] of Object.entries(capabilityFlags)) {
    provenance[key] = sources[key] ?? (values[flag]!==undefined ? 'arguments' : 'default')
  }
  const ready = issues.length===0
  return {
    schemaVersion:1, chatRef:host.chat.chatRef, ready,
    automaticReady:ready && active && status.activation.mode==='auto',
    activation:status.activation, threshold:status.config.minNetContextTokens,
    identity:{status:host.chat.identity,route:host.chat.route}, capabilities:{...host.capabilities,parallel:report.delegation.parallel},
    ...report, ...(storage ? { storage } : {}), availableRoutes:eligible, provenance, issues,
    advice:[
      ...(!active ? ['Verifica il consenso con cxo smart status.'] : []),
      ...(issues.includes('unknown_identity') ? ['Recupera model e reasoningEffort con read_thread senza turni.'] : []),
      ...(report.catalog.warnings.length ? ['Rileggi il catalogo completo con list_agent_models. Verifica gli effort dei worker mancanti senza inventarne la disponibilità.'] : []),
      ...(issues.includes('delegation_denied') ? ['Lo strumento può essere presente anche se la delega non è autorizzata per questa richiesta.'] : []),
      ...(issues.includes('parallel_unknown') ? ['Il numero di slot non è stato osservato. Verifica se è consentito almeno un avvio singolo.'] : []),
      ...(storage?.writable === false ? ['Archivio operativo Smart non scrivibile né in CODEX_HOME né nel progetto. Verifica i permessi della sandbox.'] : []),
      ...(storage?.mode === 'workspace_fallback' ? ['CODEX_HOME è in sola lettura: l’archivio operativo Smart usa automaticamente il fallback locale del progetto (.orchestrator/runs/smart) mantenendo la protezione dai duplicati.'] : []),
      ...(!eligible.length ? ['Controlla list_agent_models e il profilo attivo.'] : []),
      ...(!host.capabilities.canDelegate || !host.capabilities.parallel ?
        ['Verifica spawn_agent, autorizzazione e slot del turno.'] : []),
      'La diagnosi non avvia worker. Il piano verifica anche ruolo, rischio e budget.',
    ],
  }
}
