// Helper trasversale per l'output compatto (`--compact` / `CXO_COMPACT=1`).
//
// Questo modulo non stampa, non legge argv e non termina il processo: espone
// soltanto funzioni pure riusabili da tutte le CLI del plugin.
//   - isCompactRequested(args, env): il flag `--compact` o l'ambiente CXO_COMPACT.
//   - stripCompactFlag(args): copia degli argomenti senza il flag.
//   - compactOutput(payload, kind): proiezione compatta (oggetto) del payload.
//   - formatOutput(payload, {compact, kind}): stringa JSON pronta per stdout;
//     con compact assente/false è identica alla serializzazione 2.14.0
//     (JSON.stringify(payload, null, 2) + '\n').
//
// La proiezione rimuove campi verbosi e ridondanti, array vuoti, descrizioni
// estese e le copie snapshot duplicate, preservando i campi essenziali
// (ok, replayed, applied, mode, profile, supervisor, blockedReason,
// campaignRev, state, nextAction, errors, fingerprint, summary, ...).
// compactOutput è idempotente: riapplicarla a un payload già compatto non
// cambia il risultato.

export const COMPACT_FLAG = '--compact'
export const COMPACT_ENV = 'CXO_COMPACT'

export function isCompactRequested(args, env = process.env) {
  const list = Array.isArray(args) ? args : []
  const value = env?.[COMPACT_ENV]
  return list.includes(COMPACT_FLAG) || value === '1' || value === 'true'
}

export function stripCompactFlag(args) {
  return (Array.isArray(args) ? [...args] : []).filter(arg => arg !== COMPACT_FLAG)
}

// Campi descrittivi estesi: non servono al consumo automatico dell'output.
const VERBOSE_FIELDS = new Set(['description', 'descriptions', 'notes'])

// Regole per tipologia di payload. `drop` elimina chiavi di primo livello,
// `dropPaths` elimina chiavi annidate con percorso puntato, `nextActionFrom`
// sostituisce un elenco di azioni con la sola prossima azione essenziale.
const KIND_RULES = Object.freeze({
  generic: { drop: [] },
  status: {
    drop: [
      'paths', 'sources', 'policy', 'identity', 'providerPolicy', 'learning', 'feedback',
      'flashWorkersOnly', 'sensitiveProviders', 'trustSource', 'sensitiveExternalModels',
      'globalOpenaiOnly', 'node', 'catalog', 'categories', 'required', 'hook',
      'assistance', 'smartActivation', 'smartOrigin', 'roleDefaults',
    ],
    dropPaths: ['smart.config', 'smart.origin', 'smart.availability.configuredRoutes'],
  },
  route: { drop: ['fallbackUsed'] },
  // `routes` duplica il ruolo develop di `roles`: nell'output compatto resta
  // solo la mappa completa per fase.
  plan: { drop: ['origins', 'requested', 'baseline', 'available', 'routes'] },
  'review.next': {
    drop: ['effective', 'snapshot', 'events', 'budgetReductions'],
    nextActionFrom: 'actions',
  },
  'review.status': {
    drop: ['effective', 'snapshot', 'events', 'budgetReductions'],
    nextActionFrom: 'actions',
  },
  'review.report': {
    drop: ['effective', 'budgetReductions'],
    nextActionFrom: 'actions',
  },
  'review.submit-batch': { drop: ['snapshot', 'events', 'budgetReductions'] },
  'review.list': { drop: [] },
  'review.generic': { drop: [] },
  'setup.verify': { drop: ['presets', 'globalLimits', 'capabilities'] },
  'setup.presets': { drop: ['globalLimits', 'capabilities'] },
  setup: {
    drop: ['globalLimits', 'capabilities'],
    dropPaths: ['preview.presets', 'preview.capabilities', 'preview.globalLimits'],
  },
  smart: { drop: ['origin'], dropPaths: ['availability.configuredRoutes'] },
  continuity: { drop: [] },
  assistance: { drop: [] },
  'analytics.savings': { drop: ['comparisons', 'baselines'] },
  'analytics.live': { drop: ['history', 'series', 'timeline'] },
  analytics: { drop: [] },
})

function rulesFor(kind) {
  if (Object.hasOwn(KIND_RULES, kind)) return KIND_RULES[kind]
  if (typeof kind === 'string' && kind.startsWith('smart.')) return KIND_RULES.smart
  if (typeof kind === 'string' && kind.startsWith('review.')) return KIND_RULES['review.generic']
  if (typeof kind === 'string' && kind.startsWith('setup.')) return KIND_RULES.setup
  return KIND_RULES.generic
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function project(value) {
  if (Array.isArray(value)) {
    const rows = []
    for (const item of value) {
      const projected = project(item)
      if (projected !== undefined) rows.push(projected)
    }
    return rows
  }
  if (!isPlainObject(value)) return value
  const result = {}
  for (const [key, item] of Object.entries(value)) {
    if (VERBOSE_FIELDS.has(key)) continue
    const projected = project(item)
    if (projected === undefined) continue
    // Array vuoti e rami senza informazione non viaggiano nell'output compatto.
    if (Array.isArray(projected) && projected.length === 0) continue
    if (isPlainObject(projected) && Object.keys(projected).length === 0) continue
    result[key] = projected
  }
  return result
}

function normalizeTop(payload, kind) {
  if (!isPlainObject(payload)) return payload
  const { nextActionFrom } = rulesFor(kind)
  if (!nextActionFrom || !Array.isArray(payload[nextActionFrom])) return payload
  const copy = { ...payload }
  const list = copy[nextActionFrom]
  delete copy[nextActionFrom]
  if (!Object.hasOwn(copy, 'nextAction')) {
    copy.nextAction = list.length && list[0] !== undefined ? list[0] : null
  }
  return copy
}

function dropPath(target, path) {
  const parts = String(path).split('.')
  let node = target
  for (const part of parts.slice(0, -1)) {
    if (!isPlainObject(node)) return
    node = node[part]
  }
  if (!isPlainObject(node)) return
  delete node[parts.at(-1)]
}

export function compactOutput(payload, kind = 'generic') {
  const rules = rulesFor(kind)
  const projected = project(normalizeTop(payload, kind))
  if (!isPlainObject(projected)) return projected
  for (const key of rules.drop ?? []) delete projected[key]
  for (const path of rules.dropPaths ?? []) dropPath(projected, path)
  return projected
}

export function formatOutput(payload, { compact = false, kind = 'generic' } = {}) {
  if (compact !== true) return JSON.stringify(payload, null, 2) + '\n'
  return JSON.stringify(compactOutput(payload, kind)) + '\n'
}
