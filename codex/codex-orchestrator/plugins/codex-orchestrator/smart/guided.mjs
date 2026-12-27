import fs from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { validateRoute } from './contracts.mjs'

// Only allowlisted observations from this hook. Never forward a prompt, a
// permission, a profile default or arbitrary shell text into the reminder.
export function observedFlags(payload, chat) {
  const flags = []
  function safeRoute(route) {
    if (!route) return null
    const {provider,model,effort} = route
    if (![provider,model,effort].every(v=>typeof v==='string' && /^[a-zA-Z0-9._-]+$/.test(v))) return null
    try { return validateRoute({provider,model,effort}) } catch { return null }
  }
  const route = safeRoute(chat)
  if (route) flags.push('--chat-provider='+route.provider,'--chat-model='+route.model,'--chat-effort='+route.effort)
  const caps = payload.capabilities
  for (const key of ['Delegate','Read','Write','Isolate','Review']) {
    const value = caps?.['can'+key]
    if (typeof value === 'boolean') flags.push('--can-'+key.toLowerCase()+'='+value)
  }
  if (Number.isInteger(caps?.parallel) && caps.parallel>=0 && caps.parallel<=12) {
    flags.push('--parallel='+caps.parallel)
  }
  const listed = payload.available_routes ?? payload.availableRoutes
  if (Array.isArray(listed) && listed.length<=128) {
    const routes = listed.filter(r=>r && (r.status===undefined || r.status==='available'))
      .map(safeRoute).filter(Boolean)
    flags.push("--available='"+JSON.stringify(routes)+"'")
  }
  return flags.join(' ')
}

function inventory(root, value) {
  const paths = JSON.parse(value)
  if (!Array.isArray(paths) || !paths.length || paths.length>256) throw Error('--paths richiede da 1 a 256 file')
  const base = fs.realpathSync(root)
  const seen = new Set()
  let bytes = 0
  for (const path of paths) {
    if (typeof path!=='string' || isAbsolute(path) || path.includes(':')) throw Error('Percorso relativo richiesto')
    const rel = relative(base,resolve(base,path))
    if (isAbsolute(rel) || rel==='..' || rel.startsWith('..'+sep)) throw Error('File esterno al progetto')
    let current = base
    let stat
    for (const part of rel.split(sep)) {
      current = resolve(current,part)
      stat = fs.lstatSync(current)
      if (stat.isSymbolicLink()) throw Error('Collegamento non ammesso')
    }
    if (!stat.isFile()) throw Error('Serve un file ordinario')
    const id = fs.realpathSync(current)
    if (!seen.has(id)) bytes += stat.size
    seen.add(id)
  }
  return {bytes,count:seen.size}
}

// Explicit context is already NEW. Deduct existing chat context only from
// estimates of gross volume. Counts are alternatives, never additive.
export function estimateWork(input, values, root, config) {
  const e = input.estimates ??= {}
  let source = 'explicit'
  if (values.paths !== undefined) {
    if (e.newContextTokens?.low != null || e.fileCount != null) throw Error('Non combinare --paths con --context o --files')
    const files = inventory(root,values.paths)
    e.fileCount = files.count
    const already = e.alreadyInChatTokens ?? 0
    e.newContextTokens = {low:Math.max(0,Math.floor(files.bytes/5)-already),
      high:Math.max(0,Math.ceil(files.bytes/3)-already)}
    source = 'file_bytes'
  } else if (e.newContextTokens?.low == null) {
    const perUnit = [200,450,800,1200][input.complexity]
    const units = Math.max(e.fileCount ?? 0,e.repetitiveOperations ?? 0)
    if (!units) return 'missing'
    const low = Math.min(10000000,perUnit*units)
    const already = e.alreadyInChatTokens ?? 0
    e.newContextTokens = {low:Math.max(0,low-already),high:Math.max(0,2*low-already)}
    source = 'work_units'
  }
  const modify = input.operation==='modify'
  e.coordinationTokens ??= modify ? 400 : 250
  e.reportTokens ??= config.maxReportTokens
  e.verificationTokens ??= (modify || input.operation==='review' ? 450 : 200) + 100*input.complexity
  return source
}

export function diagnostics(input, host, source, decision, routes) {
  const e = input.estimates ?? {}
  const missing = []
  const net = source==='missing' ? null :
    e.newContextTokens.low-e.coordinationTokens-e.reportTokens-e.verificationTokens
  if (net===null) missing.push('volume')
  if (!host.capabilities.canDelegate) missing.push('canDelegate')
  if (!host.capabilities.parallel) missing.push('parallel')
  if (host.chat.identity==='unknown') missing.push('identity')
  if (!routes.length) missing.push('availableRoutes')
  const status = decision.action==='blocked' ? 'blocked' :
    decision.reasons.includes('unknown_volume') ? 'insufficient_data' :
    decision.reasons.includes('net_context_below_threshold') ? 'below_threshold' : decision.action
  return {status,source,estimates:e,net,identity:host.chat.identity,
    capabilities:host.capabilities,availableRoutes:routes.length,missing}
}
