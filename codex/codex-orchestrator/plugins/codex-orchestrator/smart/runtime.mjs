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
  fields(data,['chatRef','trace','provider','model','reasoningEffort','catalog','capabilities'])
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

export function doctorReport(status, host, values, sources, eligible, enabled) {
  const issues = []
  const active = status.activation.active
  if (!enabled || !status.enabled || status.blockedReason) issues.push('policy_denied')
  if (!host.permissions.supervisorApproved) issues.push('supervisor_not_allowed')
  if (host.chat.identity==='unknown') issues.push('unknown_identity')
  if (!host.capabilities.canDelegate) issues.push('cannot_delegate')
  if (!host.capabilities.parallel) issues.push('no_parallel_slot')
  if (!eligible.length) issues.push('no_eligible_route')
  if (!host.chat.idKnown) issues.push('chat_id_missing')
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
    identity:{status:host.chat.identity,route:host.chat.route}, capabilities:host.capabilities,
    availableRoutes:eligible, provenance, issues,
    advice:[
      ...(!active ? ['Verifica il consenso con cxo smart status.'] : []),
      ...(issues.includes('unknown_identity') ? ['Recupera model e reasoningEffort con read_thread senza turni.'] : []),
      ...(!eligible.length ? ['Controlla list_agent_models e il profilo attivo.'] : []),
      ...(!host.capabilities.canDelegate || !host.capabilities.parallel ?
        ['Verifica spawn_agent, autorizzazione e slot del turno.'] : []),
      'La diagnosi non avvia worker. Il piano verifica anche ruolo, rischio e budget.',
    ],
  }
}
