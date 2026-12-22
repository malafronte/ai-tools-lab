#!/usr/bin/env node
// UX-06: preflight delle risorse, aree isolate, prenotazioni atomiche,
// deduplicazione delle richieste e dinieghi persistenti.
import * as fs from 'node:fs'
import {createHash, randomUUID} from 'node:crypto'
import {createRequire} from 'node:module'
import {dirname, isAbsolute, join, normalize, relative, resolve, sep} from 'node:path'

export const SCHEMA_VERSION = 1

export const RESOURCE_STATES = Object.freeze({
  UNKNOWN: 'unknown',
  AVAILABLE: 'available',
  DENIED: 'denied',
  MISSING: 'missing',
})

export const RESOURCE_STATE_LABELS = Object.freeze({
  unknown: 'ignota',
  available: 'disponibile',
  denied: 'negata',
  missing: 'mancante',
})

export const ERROR_CODES = Object.freeze({
  INVALID_INPUT: 'INVALID_INPUT',
  SCHEMA_VERSION_UNSUPPORTED: 'SCHEMA_VERSION_UNSUPPORTED',
  PATH_UNSAFE: 'PATH_UNSAFE',
  PERMISSION_DENIED: 'PERMISSION_DENIED',
  PREREQUISITE_MISSING: 'PREREQUISITE_MISSING',
  TEST_ERROR: 'TEST_ERROR',
  OWNERSHIP_MISMATCH: 'OWNERSHIP_MISMATCH',
  TAMPERED_STATE: 'TAMPERED_STATE',
  COLLISION: 'COLLISION',
  DECISION_CONFLICT: 'DECISION_CONFLICT',
  RECONCILIATION_REQUIRED: 'RECONCILIATION_REQUIRED',
  RUNNER_USAGE: 'RUNNER_USAGE',
})

export class ResourceError extends Error {
  constructor(code, message, {action = '', errorCode = ''} = {}) {
    super(message)
    this.name = 'ResourceError'
    this.code = code
    this.action = sanitizeMessage(action)
    if (errorCode) this.errorCode = safeErrorCode(errorCode)
  }

  toJSON() {
    return {
      code: this.code,
      message: this.message,
      ...(this.action ? {action: this.action} : {}),
      ...(this.errorCode ? {errorCode: this.errorCode} : {}),
    }
  }
}

const KINDS = new Set(['path', 'sqlite', 'symlink', 'hardlink', 'chromium', 'secondRoot', 'process', 'network'])
const OPERATIONS_BY_KIND = Object.freeze({
  path: new Set(['read', 'write']),
  sqlite: new Set(['read', 'write']),
  symlink: new Set(['create-link']),
  hardlink: new Set(['create-link']),
  chromium: new Set(['launch']),
  secondRoot: new Set(['read', 'write']),
  process: new Set(['execute']),
  network: new Set(['connect']),
})
const ALL_OPERATIONS = new Set(['read', 'write', 'create-link', 'launch', 'execute', 'connect'])
const ALL_CAPABILITY_KINDS = new Set(KINDS)
const CAPABILITY_STATES = new Set(['unknown', 'available', 'denied', 'missing'])
const PERMISSION_VALUES = new Set(['allow', 'deny', 'unknown'])
const OPERATION_ALIASES = Object.freeze({
  create: 'write',
  sqlite: 'write',
  'open-sqlite': 'write',
  symlink: 'create-link',
  'link-symbolic': 'create-link',
  hardlink: 'create-link',
  'link-hard': 'create-link',
  browser: 'launch',
  'launch-browser': 'launch',
  run: 'execute',
  process: 'execute',
  network: 'connect',
})
const RISK_VALUES = Object.freeze({
  ordinary: 0,
  low: 0,
  sensitive: 1,
  medium: 1,
  privileged: 2,
  high: 2,
})
const SAFE_SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
const SAFE_RUN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const SAFE_WORKER = /^w-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const SAFE_REQUEST = /^req-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const SAFE_HASH = /^[0-9a-f]{64}$/
const PERMISSION_ERROR_CODES = new Set(['EACCES', 'EPERM', 'EROFS'])
const MISSING_ERROR_CODES = new Set(['ENOENT', 'ENOTDIR', 'ENOTSUP', 'ENOSYS', 'ERR_UNKNOWN_BUILTIN_MODULE'])
const INTERNAL_ELIGIBLE = new Set(['path', 'sqlite', 'secondRoot'])
const RESERVED_OBJECT_KEYS = new Set(['__proto__', 'prototype', 'constructor'])
const WIN = process.platform === 'win32'
const require = createRequire(import.meta.url)

function sanitizeMessage(value) {
  return String(value ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240)
}

function safeErrorCode(value) {
  const code = String(value ?? '')
  return /^[A-Za-z][A-Za-z0-9_]{1,63}$/.test(code) ? code : 'UNKNOWN_ERROR'
}

function fail(code, message, options = {}) {
  throw new ResourceError(code, message, options)
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function assertObject(value, label, allowed) {
  if (!isPlainObject(value)) {
    fail(ERROR_CODES.INVALID_INPUT, `${label} deve essere un oggetto JSON.`, {
      action: 'Fornire solo i campi documentati.',
    })
  }
  for (const key of Object.keys(value)) {
    if (RESERVED_OBJECT_KEYS.has(key) || (allowed && !allowed.has(key))) {
      fail(ERROR_CODES.INVALID_INPUT, `${label} contiene il campo non ammesso «${sanitizeMessage(key)}».`, {
        action: 'Rimuovere campi sconosciuti o relativi alla sicurezza.',
      })
    }
  }
}

function assertSchemaVersion(value) {
  if (value === undefined) return
  if (!Number.isInteger(value)) {
    fail(ERROR_CODES.INVALID_INPUT, 'schemaVersion deve essere un intero.', {
      action: 'Usare schemaVersion 1.',
    })
  }
  if (value > SCHEMA_VERSION || value < 1) {
    fail(ERROR_CODES.SCHEMA_VERSION_UNSUPPORTED, 'Versione dello schema non supportata.', {
      action: 'Usare una versione del modulo compatibile con schemaVersion 1.',
    })
  }
}

function nonEmptyString(value, label, max = 256) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) {
    fail(ERROR_CODES.INVALID_INPUT, `${label} non valido.`, {
      action: 'Fornire una stringa stampabile e limitata.',
    })
  }
  return value.trim()
}

function slug(value, label) {
  const text = nonEmptyString(value, label, 128)
  if (!SAFE_SLUG.test(text)) {
    fail(ERROR_CODES.INVALID_INPUT, `${label} non valido.`, {
      action: 'Usare solo lettere, cifre, punto, trattino e underscore.',
    })
  }
  return text
}

function validateRunId(value) {
  const text = nonEmptyString(value, 'runId', 64)
  if (!SAFE_RUN.test(text)) {
    fail(ERROR_CODES.INVALID_INPUT, 'Identificativo run non valido.', {
      action: 'Generare un identificativo interno con lettere, cifre, punto, trattino o underscore.',
    })
  }
  return text
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort()
    return `{${keys.map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function hash(value) {
  return createHash('sha256').update(typeof value === 'string' ? value : canonicalJson(value)).digest('hex')
}

function pathKey(value) {
  const normalized = normalize(resolve(value))
  return WIN ? normalized.toLowerCase() : normalized
}

function isInside(root, candidate) {
  const rootKey = pathKey(root)
  const candidateKey = pathKey(candidate)
  if (candidateKey === rootKey) return true
  const prefix = rootKey.endsWith(sep) ? rootKey : rootKey + sep
  return candidateKey.startsWith(prefix)
}

function hasTraversal(raw) {
  return raw.split(/[\\/]+/).some(segment => segment === '..')
}

function validateRawPath(raw, label) {
  const text = nonEmptyString(raw, label, 4096)
  if (hasTraversal(text)) {
    fail(ERROR_CODES.PATH_UNSAFE, `${label} contiene traversal.`, {
      action: 'Usare un percorso relativo alla radice autorizzata, senza «..».',
    })
  }
  if (WIN) {
    const segments = text.split(/[\\/]+/).filter(Boolean)
    const driveIndex = /^[A-Za-z]:$/.test(segments[0] || '') ? 1 : 0
    if (segments.some((part, index) => (index >= driveIndex && part.includes(':')) ||
      (part !== '.' && /[. ]$/.test(part)) ||
      /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(part))) {
      fail(ERROR_CODES.PATH_UNSAFE, `${label} non è un percorso sicuro su Windows.`, {
        action: 'Usare un percorso relativo ordinario all’interno della radice autorizzata.',
      })
    }
  }
  return text
}

function canonicalRoot(root) {
  const raw = nonEmptyString(root, 'root', 4096)
  if (hasTraversal(raw)) {
    fail(ERROR_CODES.PATH_UNSAFE, 'La radice autorizzata contiene traversal.', {
      action: 'Indicare una radice già normalizzata e controllata dall’host.',
    })
  }
  let stat
  try {
    const rawAbsolute = resolve(raw)
    const linkStat = fs.lstatSync(rawAbsolute)
    if (linkStat.isSymbolicLink()) {
      fail(ERROR_CODES.PATH_UNSAFE, 'La radice autorizzata è un collegamento simbolico o una junction.', {
        action: 'Indicare la directory fisica già risolta.',
      })
    }
    stat = fs.statSync(rawAbsolute)
  } catch (error) {
    if (error instanceof ResourceError) throw error
    if (PERMISSION_ERROR_CODES.has(error?.code)) {
      fail(ERROR_CODES.PERMISSION_DENIED, 'La radice autorizzata non è accessibile.', {
        action: 'Verificare i permessi della radice prima di avviare il coordinatore.',
        errorCode: error.code,
      })
    }
    fail(ERROR_CODES.PREREQUISITE_MISSING, 'La radice autorizzata non esiste.', {
      action: 'Creare o indicare una radice sintetica esistente.',
      errorCode: error?.code || 'ENOENT',
    })
  }
  if (!stat.isDirectory()) {
    fail(ERROR_CODES.INVALID_INPUT, 'La radice autorizzata deve essere una directory.', {
      action: 'Indicare una directory esistente.',
    })
  }
  try {
    return normalize(fs.realpathSync(resolve(raw)))
  } catch (error) {
    fail(ERROR_CODES.PREREQUISITE_MISSING, 'La radice autorizzata non è risolvibile.', {
      action: 'Verificare che la directory esista.',
      errorCode: error?.code || 'ENOENT',
    })
  }
}

function assertSafeExistingPath(root, target, label = 'Percorso') {
  const normalizedRoot = normalize(resolve(root))
  const normalizedTarget = normalize(resolve(target))
  if (!isInside(normalizedRoot, normalizedTarget)) {
    fail(ERROR_CODES.PATH_UNSAFE, `${label} esce dalla radice autorizzata.`, {
      action: 'Usare un percorso interno alla radice autorizzata.',
    })
  }
  const rel = relative(normalizedRoot, normalizedTarget)
  if (!rel) return
  let current = normalizedRoot
  for (const part of rel.split(sep).filter(Boolean)) {
    current = join(current, part)
    let stat
    try {
      stat = fs.lstatSync(current)
    } catch (error) {
      if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return
      if (PERMISSION_ERROR_CODES.has(error?.code)) {
        fail(ERROR_CODES.PERMISSION_DENIED, `${label} non è ispezionabile.`, {
          action: 'Rimuovere il blocco di permessi oppure usare un’area interna.',
          errorCode: error.code,
        })
      }
      fail(ERROR_CODES.TEST_ERROR, 'Controllo del percorso non riuscito.', {
        action: 'Ripetere il preflight su una radice sintetica.',
        errorCode: error?.code || 'UNKNOWN',
      })
    }
    if (stat.isSymbolicLink()) {
      fail(ERROR_CODES.PATH_UNSAFE, `${label} attraversa un collegamento simbolico o una junction.`, {
        action: 'Rifiutare il collegamento e usare un percorso fisico interno alla radice.',
      })
    }
  }
}

function inspectTarget(root, candidate, label = 'Risorsa') {
  if (!isInside(root, candidate)) {
    fail(ERROR_CODES.PATH_UNSAFE, `${label} esce dalla radice autorizzata.`, {
      action: 'Spostare la prova in un’area interna o richiedere una seconda radice esplicita.',
    })
  }
  const rel = relative(normalize(resolve(root)), normalize(resolve(candidate)))
  if (!rel) return {exists: true, isDirectory: true, relativePath: '.', access: 'available'}
  let current = normalize(resolve(root))
  let lastStat = null
  for (const part of rel.split(sep).filter(Boolean)) {
    current = join(current, part)
    try {
      const stat = fs.lstatSync(current)
      if (stat.isSymbolicLink()) {
        fail(ERROR_CODES.PATH_UNSAFE, `${label} attraversa un collegamento simbolico o una junction.`, {
          action: 'Rifiutare il collegamento e usare un percorso fisico.',
        })
      }
      if (!stat.isDirectory() && typeof stat.nlink === 'number' && stat.nlink > 1) {
        fail(ERROR_CODES.PATH_UNSAFE, `${label} è un collegamento fisico con più nomi.`, {
          action: 'Rifiutare il collegamento fisico e usare un file sintetico proprio.',
        })
      }
      lastStat = stat
    } catch (error) {
      if (error instanceof ResourceError) throw error
      if (error?.code === 'ENOENT') {
        return {exists: false, isDirectory: false, relativePath: rel.split(sep).join('/'), access: 'available'}
      }
      if (error?.code === 'ENOTDIR') {
        return {exists: false, isDirectory: false, relativePath: rel.split(sep).join('/'), blockedByFile: true, access: 'available'}
      }
      if (PERMISSION_ERROR_CODES.has(error?.code)) {
        return {exists: null, isDirectory: false, relativePath: rel.split(sep).join('/'), access: 'denied', errorCode: error.code}
      }
      fail(ERROR_CODES.TEST_ERROR, 'Controllo della risorsa non riuscito.', {
        action: 'Ripetere il preflight in un ambiente sintetico.',
        errorCode: error?.code || 'UNKNOWN',
      })
    }
  }
  return {
    exists: true,
    isDirectory: Boolean(lastStat?.isDirectory()),
    relativePath: rel.split(sep).join('/'),
    access: 'available',
  }
}

function normalizeCapabilityMap(value, label, allowBoolean = false) {
  if (value === undefined) return {}
  assertObject(value, label)
  const result = {}
  for (const [kind, raw] of Object.entries(value)) {
    if (!ALL_CAPABILITY_KINDS.has(kind)) {
      fail(ERROR_CODES.INVALID_INPUT, `${label} contiene una capacità sconosciuta.`, {
        action: 'Usare solo le risorse documentate.',
      })
    }
    if (allowBoolean && typeof raw === 'boolean') {
      result[kind] = {state: raw ? 'available' : 'missing', reason: raw ? null : 'PREREQUISITE_MISSING'}
      continue
    }
    if (typeof raw === 'string') {
      if (!CAPABILITY_STATES.has(raw)) {
        fail(ERROR_CODES.INVALID_INPUT, `Stato non valido per ${label}.`, {
          action: 'Usare unknown, available, denied o missing.',
        })
      }
      result[kind] = {state: raw, reason: null}
      continue
    }
    assertObject(raw, `${label}.${kind}`, new Set(['state', 'reason']))
    if (!CAPABILITY_STATES.has(raw.state)) {
      fail(ERROR_CODES.INVALID_INPUT, `Stato non valido per ${label}.${kind}.`, {
        action: 'Usare unknown, available, denied o missing.',
      })
    }
    const reason = raw.reason === undefined ? null : safeErrorCode(raw.reason)
    result[kind] = {state: raw.state, reason}
  }
  return result
}

function normalizeSelector(raw, label, {requireTarget = false} = {}) {
  const allowed = new Set(['kind', 'label', 'relativePath', 'operation', 'purpose', 'risk', 'reason', 'evidenceId'])
  assertObject(raw, label, allowed)
  const selector = {}
  if (raw.kind !== undefined) {
    if (!KINDS.has(raw.kind)) fail(ERROR_CODES.INVALID_INPUT, `${label}.kind non valido.`, {action: 'Usare una risorsa documentata.'})
    selector.kind = raw.kind
  }
  if (raw.label !== undefined) selector.label = slug(raw.label, `${label}.label`)
  if (raw.relativePath !== undefined) {
    const rawPath = validateRawPath(raw.relativePath, `${label}.relativePath`)
    if (isAbsolute(rawPath)) {
      fail(ERROR_CODES.PATH_UNSAFE, `${label}.relativePath deve essere relativo.`, {
        action: 'Usare un percorso relativo già normalizzato.',
      })
    }
    const normalized = normalize(rawPath).split(sep).join('/').replace(/^\.\//, '')
    if (normalized.startsWith('../') || normalized === '..') {
      fail(ERROR_CODES.PATH_UNSAFE, `${label}.relativePath esce dalla radice.`, {
        action: 'Usare un percorso relativo interno.',
      })
    }
    selector.relativePath = normalized || '.'
  }
  if (raw.operation !== undefined) {
    const operation = normalizeOperation(raw.operation, `${label}.operation`)
    if (!ALL_OPERATIONS.has(operation)) fail(ERROR_CODES.INVALID_INPUT, `${label}.operation non valida.`, {action: 'Usare un’operazione documentata.'})
    selector.operation = operation
  }
  if (raw.purpose !== undefined) selector.purpose = slug(raw.purpose, `${label}.purpose`)
  if (raw.risk !== undefined) selector.risk = normalizeRisk(raw.risk, `${label}.risk`)
  if (raw.reason !== undefined) selector.reason = safeErrorCode(raw.reason)
  if (raw.evidenceId !== undefined) selector.evidenceId = slug(raw.evidenceId, `${label}.evidenceId`)
  if (requireTarget) {
    if (!selector.kind || !selector.operation) {
      fail(ERROR_CODES.INVALID_INPUT, `${label} deve indicare risorsa e operazione esatte.`, {
        action: 'Delimitare l’autorizzazione a una risorsa e a una sola operazione.',
      })
    }
  } else if (Object.keys(selector).filter(key => key !== 'reason').length === 0) {
    fail(ERROR_CODES.INVALID_INPUT, `${label} è troppo generico.`, {
      action: 'Specificare almeno risorsa o operazione.',
    })
  }
  return selector
}

function normalizePolicy(raw) {
  if (raw === undefined || raw === null) {
    return {
      schemaVersion: SCHEMA_VERSION,
      revision: '1',
      permissions: {},
      capabilities: {},
      denied: [],
      grants: [],
      authorizedRoots: [],
    }
  }
  if (typeof raw === 'string') {
    return {
      schemaVersion: SCHEMA_VERSION,
      revision: slug(raw, 'policy'),
      permissions: {},
      capabilities: {},
      denied: [],
      grants: [],
      authorizedRoots: [],
    }
  }
  assertObject(raw, 'policy', new Set([
    'schemaVersion', 'revision', 'permissions', 'capabilities', 'denied', 'grants', 'authorizedRoots',
  ]))
  assertSchemaVersion(raw.schemaVersion)
  const permissions = {}
  if (raw.permissions !== undefined) {
    assertObject(raw.permissions, 'policy.permissions')
    for (const [key, value] of Object.entries(raw.permissions)) {
      const operation = normalizeOperation(key, 'policy.permissions')
      if (!ALL_OPERATIONS.has(operation)) {
        fail(ERROR_CODES.INVALID_INPUT, 'policy.permissions contiene un’operazione sconosciuta.', {
          action: 'Usare solo le operazioni documentate.',
        })
      }
      if (!PERMISSION_VALUES.has(value)) {
        fail(ERROR_CODES.INVALID_INPUT, 'Valore di policy.permissions non valido.', {
          action: 'Usare allow, deny o unknown.',
        })
      }
      permissions[operation] = value
    }
  }
  const capabilities = normalizeCapabilityMap(raw.capabilities, 'policy.capabilities')
  const denied = []
  if (raw.denied !== undefined) {
    if (!Array.isArray(raw.denied) || raw.denied.length > 64) {
      fail(ERROR_CODES.INVALID_INPUT, 'policy.denied deve essere un elenco limitato.', {action: 'Indicare regole esatte.'})
    }
    for (const [index, item] of raw.denied.entries()) {
      denied.push(normalizeSelector(item, `policy.denied[${index}]`))
    }
  }
  const grants = []
  if (raw.grants !== undefined) {
    if (!Array.isArray(raw.grants) || raw.grants.length > 64) {
      fail(ERROR_CODES.INVALID_INPUT, 'policy.grants deve essere un elenco limitato.', {action: 'Indicare autorizzazioni esatte.'})
    }
    for (const [index, item] of raw.grants.entries()) {
      grants.push(normalizeSelector(item, `policy.grants[${index}]`, {requireTarget: true}))
    }
  }
  const authorizedRoots = []
  if (raw.authorizedRoots !== undefined) {
    if (!Array.isArray(raw.authorizedRoots) || raw.authorizedRoots.length > 16) {
      fail(ERROR_CODES.INVALID_INPUT, 'policy.authorizedRoots deve essere un elenco limitato.', {
        action: 'Elencare solo radici esatte autorizzate dall’host.',
      })
    }
    for (const [index, entry] of raw.authorizedRoots.entries()) {
      const label = `policy.authorizedRoots[${index}]`
      const item = typeof entry === 'string' ? {path: entry} : entry
      assertObject(item, label, new Set(['path', 'operations', 'purposes']))
      const rawPath = validateRawPath(item.path, `${label}.path`)
      if (!isAbsolute(rawPath)) {
        fail(ERROR_CODES.PATH_UNSAFE, `${label}.path deve essere assoluto.`, {
          action: 'Indicare una seconda radice sintetica già autorizzata.',
        })
      }
      let grantedRoot
      try {
        const stat = fs.lstatSync(resolve(rawPath))
        if (stat.isSymbolicLink() || !stat.isDirectory()) {
          fail(ERROR_CODES.PATH_UNSAFE, `${label}.path non è una directory fisica.`, {
            action: 'Usare una directory sintetica senza link o junction.',
          })
        }
        grantedRoot = normalize(fs.realpathSync(resolve(rawPath)))
      } catch (error) {
        if (error instanceof ResourceError) throw error
        fail(ERROR_CODES.PREREQUISITE_MISSING, `${label}.path non esiste.`, {
          action: 'Creare la seconda radice sintetica oppure rimuoverla dalla policy.',
          errorCode: error?.code || 'ENOENT',
        })
      }
      const operations = item.operations === undefined ? null : item.operations
      if (operations !== null) {
        if (!Array.isArray(operations) || operations.length === 0 || operations.length > 8) {
          fail(ERROR_CODES.INVALID_INPUT, `${label}.operations non valido.`, {action: 'Elencare operazioni esatte.'})
        }
      }
      const normalizedOperations = operations?.map(op => {
        const operation = normalizeOperation(op, `${label}.operations`)
        if (!ALL_OPERATIONS.has(operation)) {
          fail(ERROR_CODES.INVALID_INPUT, `${label}.operations contiene un’operazione sconosciuta.`, {action: 'Usare operazioni documentate.'})
        }
        return operation
      }) || null
      const purposes = item.purposes === undefined ? null : item.purposes
      if (purposes !== null && (!Array.isArray(purposes) || purposes.length === 0 || purposes.length > 16)) {
        fail(ERROR_CODES.INVALID_INPUT, `${label}.purposes non valido.`, {action: 'Elencare finalità esatte.'})
      }
      authorizedRoots.push({
        path: grantedRoot,
        operations: normalizedOperations,
        purposes: purposes ? purposes.map(value => slug(value, `${label}.purposes`)) : null,
      })
    }
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    revision: raw.revision === undefined ? '1' : slug(raw.revision, 'policy.revision'),
    permissions,
    capabilities,
    denied,
    grants,
    authorizedRoots,
  }
}

function normalizeEnvironment(raw) {
  assertObject(raw, 'environment', new Set(['schemaVersion', 'id', 'capabilities', 'prerequisites']))
  assertSchemaVersion(raw.schemaVersion)
  const id = slug(raw.id, 'environment.id')
  const capabilities = normalizeCapabilityMap(raw.capabilities, 'environment.capabilities')
  const prerequisites = normalizeCapabilityMap(raw.prerequisites, 'environment.prerequisites', true)
  return {schemaVersion: SCHEMA_VERSION, id, capabilities, prerequisites}
}

function normalizeOperation(value, label) {
  const text = nonEmptyString(value, label, 64).toLowerCase()
  return OPERATION_ALIASES[text] || text
}

function normalizeRisk(value, label) {
  if (Number.isInteger(value) && value >= 0 && value <= 2) return value
  if (typeof value === 'string' && RISK_VALUES[value.toLowerCase()] !== undefined) return RISK_VALUES[value.toLowerCase()]
  fail(ERROR_CODES.INVALID_INPUT, `${label} non valido.`, {
    action: 'Usare 0, 1 o 2 (ordinary, sensitive, privileged).',
  })
}

function normalizeResource(raw) {
  if (typeof raw === 'string') {
    const text = nonEmptyString(raw, 'resource', 4096)
    if (ALL_CAPABILITY_KINDS.has(text)) return {kind: text, path: null, label: text}
    return {kind: 'path', path: text, label: null}
  }
  assertObject(raw, 'resource', new Set(['kind', 'path', 'label']))
  if (!KINDS.has(raw.kind)) {
    fail(ERROR_CODES.INVALID_INPUT, 'Tipo di risorsa non valido.', {
      action: 'Usare path, sqlite, symlink, hardlink, chromium, secondRoot, process o network.',
    })
  }
  const label = raw.label === undefined ? null : slug(raw.label, 'resource.label')
  let path = null
  if (raw.path !== undefined) {
    path = validateRawPath(raw.path, 'resource.path')
    if (raw.kind === 'secondRoot' && !isAbsolute(path)) {
      fail(ERROR_CODES.PATH_UNSAFE, 'Una seconda radice deve essere indicata con percorso assoluto.', {
        action: 'Passare il percorso canonico della radice già autorizzata.',
      })
    }
  }
  if (raw.kind === 'path' && !path) {
    fail(ERROR_CODES.INVALID_INPUT, 'resource.path è obbligatorio per kind=path.', {
      action: 'Indicare un percorso relativo alla radice autorizzata.',
    })
  }
  return {kind: raw.kind, path, label}
}

function prepareRequest(raw, root) {
  assertObject(raw, 'richiesta', new Set([
    'schemaVersion', 'resource', 'operation', 'purpose', 'risk', 'session', 'version', 'policy', 'environment',
  ]))
  assertSchemaVersion(raw.schemaVersion)
  const resourceInput = normalizeResource(raw.resource)
  let operation = normalizeOperation(raw.operation, 'operation')
  if (!OPERATIONS_BY_KIND[resourceInput.kind].has(operation)) {
    fail(ERROR_CODES.INVALID_INPUT, 'Operazione incompatibile con la risorsa.', {
      action: 'Usare una coppia risorsa–operazione documentata.',
    })
  }
  const purpose = slug(raw.purpose, 'purpose')
  const risk = normalizeRisk(raw.risk, 'risk')
  const session = slug(raw.session, 'session')
  const version = nonEmptyString(raw.version, 'version', 64)
  if (!/^[0-9A-Za-z][0-9A-Za-z.+_-]*$/.test(version)) {
    fail(ERROR_CODES.INVALID_INPUT, 'version non valida.', {
      action: 'Usare una versione ASCII senza spazi o separatori di percorso.',
    })
  }
  const policy = normalizePolicy(raw.policy)
  const environment = normalizeEnvironment(raw.environment)
  let targetRoot = normalize(resolve(root))
  let targetPath = null
  let relativePath = null
  let rootKey = pathKey(targetRoot)
  let targetInspection = {exists: true, isDirectory: true, relativePath: '.', access: 'available'}

  if (resourceInput.kind === 'path') {
    const candidate = isAbsolute(resourceInput.path)
      ? normalize(resolve(resourceInput.path))
      : normalize(resolve(targetRoot, resourceInput.path))
    targetInspection = inspectTarget(targetRoot, candidate, 'resource.path')
    targetPath = candidate
    relativePath = targetInspection.relativePath
  } else if (resourceInput.kind === 'secondRoot') {
    const candidate = normalize(resolve(resourceInput.path))
    const match = policy.authorizedRoots.find(entry =>
      pathKey(entry.path) === pathKey(candidate) &&
      (!entry.operations || entry.operations.includes(operation)) &&
      (!entry.purposes || entry.purposes.includes(purpose)))
    if (!match) {
      fail(ERROR_CODES.PATH_UNSAFE, 'Seconda radice non autorizzata dalla policy.', {
        action: 'Aggiungere solo la radice esatta richiesta oppure rifiutare l’operazione.',
      })
    }
    targetRoot = candidate
    rootKey = pathKey(targetRoot)
    targetPath = candidate
    targetInspection = {exists: true, isDirectory: true, relativePath: '.', access: 'available'}
  } else if (resourceInput.path) {
    const candidate = isAbsolute(resourceInput.path)
      ? normalize(resolve(resourceInput.path))
      : normalize(resolve(targetRoot, resourceInput.path))
    targetInspection = inspectTarget(targetRoot, candidate, 'resource.path')
    targetPath = candidate
    relativePath = targetInspection.relativePath
  }

  const descriptor = {
    kind: resourceInput.kind,
    label: resourceInput.label,
    relativePath,
    rootKey: rootKey.slice(0, 16),
  }
  const policyFingerprint = hash(policy)
  const environmentFingerprint = hash(environment)
  const resourceKey = hash({
    kind: descriptor.kind,
    label: descriptor.label,
    relativePath: descriptor.relativePath,
    rootKey: descriptor.rootKey,
  })
  const groupKey = hash({
    schemaVersion: SCHEMA_VERSION,
    resourceKey,
    operation,
    purpose,
    risk,
    version,
    session,
    policyFingerprint,
    environmentFingerprint,
  })
  const decisionKey = hash({
    schemaVersion: SCHEMA_VERSION,
    resourceKey,
    operation,
    purpose,
    risk,
    version,
    policyFingerprint,
    environmentFingerprint,
  })
  return {
    raw,
    descriptor,
    resource: resourceInput,
    operation,
    purpose,
    risk,
    session,
    version,
    policy,
    environment,
    policyFingerprint,
    environmentFingerprint,
    groupKey,
    decisionKey,
    targetRoot,
    targetPath,
    targetInspection,
  }
}

function descriptorMatches(selector, prep) {
  if (selector.kind !== undefined && selector.kind !== prep.descriptor.kind) return false
  if (selector.label !== undefined && selector.label !== prep.descriptor.label) return false
  if (selector.relativePath !== undefined && selector.relativePath !== prep.descriptor.relativePath) return false
  if (selector.operation !== undefined && selector.operation !== prep.operation) return false
  if (selector.purpose !== undefined && selector.purpose !== prep.purpose) return false
  if (selector.risk !== undefined && selector.risk !== prep.risk) return false
  return true
}

function resolveCapability(prep) {
  const kind = prep.descriptor.kind
  const candidates = []
  const policyCap = prep.policy.capabilities[kind]
  const envCap = prep.environment.capabilities[kind]
  const prereq = prep.environment.prerequisites[kind]
  if (policyCap) candidates.push({...policyCap, source: 'policy'})
  if (prereq) candidates.push({...prereq, source: 'environment'})
  if (envCap) candidates.push({...envCap, source: 'environment'})
  const denied = candidates.find(item => item.state === 'denied')
  if (denied) return {state: 'denied', reason: denied.reason || (denied.source === 'policy' ? 'POLICY_DENIED' : 'PERMISSION_DENIED'), source: denied.source}
  const missing = candidates.find(item => item.state === 'missing')
  if (missing) return {state: 'missing', reason: missing.reason || 'PREREQUISITE_MISSING', source: missing.source}
  const available = candidates.find(item => item.state === 'available')
  if (available) return {state: 'available', reason: null, source: available.source}
  return {state: 'unknown', reason: 'CAPABILITY_UNKNOWN', source: 'none'}
}

function internalEligible(prep) {
  return INTERNAL_ELIGIBLE.has(prep.descriptor.kind) &&
    (prep.operation === 'read' || prep.operation === 'write') &&
    prep.risk === 0
}

function evaluatePrepared(prep, current = {}) {
  const route = internalEligible(prep) ? 'internal' : 'central'
  const stateLabel = state => RESOURCE_STATE_LABELS[state]
  let state = 'unknown'
  let reason = null
  let source = 'none'
  let needsHost = false

  if (current.denial) {
    state = 'denied'
    reason = current.denial.reason || 'PERMISSION_DENIED'
    source = current.denial.source === 'host_evidence' ? 'host_denial' : 'cached_denial'
  } else if (current.missing) {
    state = 'missing'
    reason = current.missing.reason || 'PREREQUISITE_MISSING'
    source = 'cached_missing'
  } else if (current.outcome) {
    if (current.outcome.status === 'passed') {
      state = 'available'
      reason = null
      source = 'cached_success'
    } else if (current.outcome.status === 'denied') {
      state = 'denied'
      reason = current.outcome.reason || 'PERMISSION_DENIED'
      source = 'cached_result'
    } else if (current.outcome.status === 'missing') {
      state = 'missing'
      reason = current.outcome.reason || 'PREREQUISITE_MISSING'
      source = 'cached_result'
    } else {
      state = 'unknown'
      reason = current.outcome.reason || 'TEST_ERROR'
      source = 'cached_result'
    }
  } else {
    const deniedByPolicy = prep.policy.denied.find(selector => descriptorMatches(selector, prep))
    const permission = prep.policy.permissions[prep.operation]
    if (deniedByPolicy) {
      state = 'denied'
      reason = deniedByPolicy.reason || 'POLICY_DENIED'
      source = 'policy'
    } else if (permission === 'deny') {
      state = 'denied'
      reason = 'POLICY_DENIED'
      source = 'policy'
    } else {
      const capability = resolveCapability(prep)
      if (prep.targetInspection.access === 'denied' || capability.state === 'denied') {
        state = 'denied'
        reason = capability.state === 'denied' ? capability.reason : 'PERMISSION_DENIED'
        source = capability.state === 'denied' ? capability.source : 'environment'
      } else if (capability.state === 'missing' || prep.targetInspection.blockedByFile ||
        (prep.operation === 'read' && prep.targetInspection.exists === false) ||
        (prep.operation === 'execute' && prep.targetInspection.exists === false)) {
        state = 'missing'
        reason = capability.state === 'missing' ? capability.reason : 'PREREQUISITE_MISSING'
        source = capability.state === 'missing' ? capability.source : 'environment'
      } else if (route === 'internal') {
        if (permission === 'unknown') {
          state = 'unknown'
          reason = 'HOST_DECISION_REQUIRED'
          needsHost = true
          source = 'policy'
        } else {
          state = 'available'
          source = permission === 'allow' ? 'policy' : 'authorized_root'
        }
      } else {
        const policyGrant = prep.policy.grants.find(selector => descriptorMatches(selector, prep))
        if (policyGrant) {
          state = 'available'
          source = 'policy_grant'
        } else if (current.grant) {
          state = 'available'
          source = 'host_grant'
        } else if (prep.risk === 0 && permission === 'allow') {
          state = 'available'
          source = 'policy'
        } else {
          state = 'unknown'
          reason = 'HOST_DECISION_REQUIRED'
          needsHost = true
          source = 'policy'
        }
      }
    }
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    groupKey: prep.groupKey,
    decisionKey: prep.decisionKey,
    descriptor: {...prep.descriptor},
    operation: prep.operation,
    purpose: prep.purpose,
    risk: prep.risk,
    version: prep.version,
    session: prep.session,
    policyKey: prep.policyFingerprint,
    environmentKey: prep.environmentFingerprint,
    route,
    state,
    stateLabel: stateLabel(state),
    reason,
    source,
    needsHost,
    probe: current.outcome ? (current.outcome.status === 'error' ? 'error' : 'reused') : 'not_run',
    resourceLabel: labelForDescriptor(prep.descriptor),
  }
}

function labelForDescriptor(descriptor) {
  if (descriptor.kind === 'path' || descriptor.relativePath) {
    return `${descriptor.kind}:${descriptor.relativePath ?? descriptor.label ?? 'default'}`
  }
  return descriptor.label ? `${descriptor.kind}:${descriptor.label}` : descriptor.kind
}

export function preflightRequest({request, root} = {}) {
  const prepared = prepareRequest(request, canonicalRoot(root))
  return evaluatePrepared(prepared)
}

function makeTableRow(result) {
  const state = result.state
  const route = result.route
  let alternative
  let userAction
  if (state === 'available' && route === 'internal') {
    alternative = 'Area isolata del progetto per il worker'
    userAction = 'Nessuna'
  } else if (state === 'available') {
    alternative = 'Esecuzione centralizzata unica per gruppo'
    userAction = 'Nessuna'
  } else if (state === 'unknown') {
    if (result.reason === 'TEST_ERROR') {
      alternative = 'Nessuna ripetizione automatica; analizzare l’errore sanificato'
      userAction = 'Correggere il test o l’esecutore e avviare un nuovo ambito'
    } else {
      alternative = 'Prova locale minima oppure esecuzione centralizzata dal supervisore'
      userAction = 'Confermare una sola volta l’operazione nel gruppo invariato nell’host, se supportato'
    }
  } else if (state === 'denied') {
    alternative = 'Nessuna richiesta ripetuta; valutare un percorso interno già autorizzato'
    userAction = 'Non ripetere; serve una nuova decisione mirata su ambito o policy'
  } else {
    alternative = 'Saltare il ramo dipendente dal prerequisito'
    userAction = 'Predisporre il prerequisito oppure saltare il ramo'
  }
  return {
    resource: result.resourceLabel || labelForDescriptor(result.descriptor || {kind: 'unknown'}),
    operation: result.operation,
    state,
    stateLabel: RESOURCE_STATE_LABELS[state],
    alternative,
    userAction,
    reason: result.reason || null,
  }
}

export function buildPreflightTable(results) {
  if (!Array.isArray(results)) {
    fail(ERROR_CODES.INVALID_INPUT, 'results deve essere un elenco.', {action: 'Passare i risultati del preflight.'})
  }
  const rows = results.map(result => {
    if (!isPlainObject(result) || !RESOURCE_STATE_LABELS[result.state]) {
      fail(ERROR_CODES.INVALID_INPUT, 'Risultato di preflight non valido.', {action: 'Eseguire preflightRequest prima della tabella.'})
    }
    return makeTableRow(result)
  })
  const residualNeeds = rows.filter(row => row.state !== 'available')
  const headers = ['Risorsa', 'Operazione', 'Stato', 'Alternativa', 'Azione utente']
  const widths = headers.map((header, index) => Math.max(header.length, ...rows.map(row => String([
    row.resource, row.operation, row.stateLabel, row.alternative, row.userAction,
  ][index]).length)))
  const line = values => values.map((value, index) => String(value).padEnd(widths[index])).join(' | ')
  const text = [
    line(headers),
    widths.map(width => '-'.repeat(width)).join('-+-'),
    ...rows.map(row => line([row.resource, row.operation, row.stateLabel, row.alternative, row.userAction])),
  ].join('\n')
  return {schemaVersion: SCHEMA_VERSION, rows, residualNeeds, text}
}

function encodeRecord(record) {
  return JSON.stringify(record) + '\n'
}

function validateRecord(value, label) {
  if (!isPlainObject(value)) {
    fail(ERROR_CODES.TAMPERED_STATE, `Stato non valido: ${label}.`, {
      action: 'Non riutilizzare lo stato alterato; ricreare un run sintetico.',
    })
  }
  if (value.schemaVersion > SCHEMA_VERSION || value.schemaVersion < 1) {
    fail(ERROR_CODES.SCHEMA_VERSION_UNSUPPORTED, `Versione non supportata nello stato: ${label}.`, {
      action: 'Usare il modulo compatibile con schemaVersion 1.',
    })
  }
  if (value.schemaVersion !== SCHEMA_VERSION) {
    fail(ERROR_CODES.TAMPERED_STATE, `Schema mancante nello stato: ${label}.`, {
      action: 'Non modificare manualmente lo stato del coordinatore.',
    })
  }
  return value
}

function readJsonFile(file, label) {
  let raw
  try {
    raw = fs.readFileSync(file, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') return null
    if (PERMISSION_ERROR_CODES.has(error?.code)) {
      fail(ERROR_CODES.PERMISSION_DENIED, `Lettura non consentita per ${label}.`, {
        action: 'Verificare i permessi dell’area sintetica.',
        errorCode: error.code,
      })
    }
    fail(ERROR_CODES.TAMPERED_STATE, `Lettura non riuscita per ${label}.`, {
      action: 'Non riutilizzare lo stato parziale.',
      errorCode: error?.code || 'UNKNOWN',
    })
  }
  try {
    return validateRecord(JSON.parse(raw), label)
  } catch (error) {
    if (error instanceof ResourceError) throw error
    fail(ERROR_CODES.TAMPERED_STATE, `JSON non valido per ${label}.`, {
      action: 'Non modificare manualmente lo stato del coordinatore.',
    })
  }
}

function writeJsonExclusive(file, record) {
  let fd
  let created = false
  try {
    fd = fs.openSync(file, 'wx')
    created = true
    fs.writeFileSync(fd, encodeRecord(record))
    fs.fsyncSync(fd)
  } catch (error) {
    if (error?.code === 'EEXIST') return false
    if (fd !== undefined) {
      try { fs.closeSync(fd) } catch {}
      fd = undefined
    }
    if (created) {
      try { fs.unlinkSync(file) } catch {}
    }
    if (PERMISSION_ERROR_CODES.has(error?.code)) {
      fail(ERROR_CODES.PERMISSION_DENIED, 'Scrittura non consentita nell’area sintetica.', {
        action: 'Verificare i permessi dell’area autorizzata.',
        errorCode: error.code,
      })
    }
    fail(ERROR_CODES.TEST_ERROR, 'Scrittura dello stato non riuscita.', {
      action: 'Ripetere con un’area sintetica nuova.',
      errorCode: error?.code || 'UNKNOWN',
    })
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd) } catch {}
    }
  }
  return true
}

function writeJsonAtomic(file, record) {
  const temporary = `${file}.tmp-${randomUUID()}`
  try {
    fs.writeFileSync(temporary, encodeRecord(record), {flag: 'wx'})
    fs.renameSync(temporary, file)
  } catch (error) {
    try { fs.rmSync(temporary, {force: true}) } catch {}
    if (PERMISSION_ERROR_CODES.has(error?.code)) {
      fail(ERROR_CODES.PERMISSION_DENIED, 'Aggiornamento dello stato non consentito.', {
        action: 'Verificare i permessi dell’area sintetica.',
        errorCode: error.code,
      })
    }
    fail(ERROR_CODES.TEST_ERROR, 'Aggiornamento dello stato non riuscito.', {
      action: 'Ripetere con un’area sintetica nuova.',
      errorCode: error?.code || 'UNKNOWN',
    })
  }
}

function ensureDirChain(root, relativeParts) {
  let current = normalize(resolve(root))
  for (const part of relativeParts) {
    if (!/^[A-Za-z0-9._-]+$/.test(part) || part === '.' || part === '..') {
      fail(ERROR_CODES.PATH_UNSAFE, 'Componente interna non sicura.', {
        action: 'Usare solo identificativi generati internamente.',
      })
    }
    current = join(current, part)
    if (!isInside(root, current)) {
      fail(ERROR_CODES.PATH_UNSAFE, 'Percorso interno fuori dalla radice.', {
        action: 'Non accettare percorsi esterni nello stato.',
      })
    }
    let stat = null
    try {
      stat = fs.lstatSync(current)
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        if (PERMISSION_ERROR_CODES.has(error?.code)) {
          fail(ERROR_CODES.PERMISSION_DENIED, 'Creazione area sintetica non consentita.', {
            action: 'Verificare i permessi della radice autorizzata.',
            errorCode: error.code,
          })
        }
        fail(ERROR_CODES.TEST_ERROR, 'Controllo area sintetica non riuscito.', {
          action: 'Ripetere su una radice sintetica pulita.',
          errorCode: error?.code || 'UNKNOWN',
        })
      }
    }
    if (!stat) {
      try {
        fs.mkdirSync(current)
        stat = fs.lstatSync(current)
      } catch (error) {
        if (error?.code !== 'EEXIST') {
          if (PERMISSION_ERROR_CODES.has(error?.code)) {
            fail(ERROR_CODES.PERMISSION_DENIED, 'Creazione area sintetica non consentita.', {
              action: 'Verificare i permessi della radice autorizzata.',
              errorCode: error.code,
            })
          }
          fail(ERROR_CODES.TEST_ERROR, 'Creazione area sintetica non riuscita.', {
            action: 'Ripetere su una radice sintetica pulita.',
            errorCode: error?.code || 'UNKNOWN',
          })
        }
        stat = fs.lstatSync(current)
      }
    }
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      fail(ERROR_CODES.PATH_UNSAFE, 'Un componente dell’area sintetica non è una directory fisica.', {
        action: 'Rimuovere link o collisioni e ripetere in un run nuovo.',
      })
    }
  }
  return current
}

function assertRegularFileNoLink(file, label) {
  const stat = fs.lstatSync(file)
  if (stat.isSymbolicLink() || !stat.isFile()) {
    fail(ERROR_CODES.TAMPERED_STATE, `${label} non è un file regolare.`, {
      action: 'Non seguire link nello stato del coordinatore.',
    })
  }
  return stat
}

function listRecordFiles(dir) {
  let stat
  try {
    stat = fs.lstatSync(dir)
  } catch (error) {
    if (error?.code === 'ENOENT') return []
    throw error
  }
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    fail(ERROR_CODES.PATH_UNSAFE, 'Directory dello stato non sicura.', {
      action: 'Non seguire link nello stato del coordinatore.',
    })
  }
  const entries = fs.readdirSync(dir, {withFileTypes: true})
  const result = []
  for (const entry of entries) {
    const full = join(dir, entry.name)
    const item = fs.lstatSync(full)
    if (item.isSymbolicLink()) {
      fail(ERROR_CODES.TAMPERED_STATE, 'Lo stato contiene un collegamento simbolico.', {
        action: 'Non seguire link nello stato del coordinatore.',
      })
    }
    if (entry.name.endsWith('.tmp-') || entry.name.includes('.tmp-')) continue
    if (entry.name.endsWith('.json') && item.isFile()) result.push({name: entry.name, path: full})
  }
  return result.sort((a, b) => a.name.localeCompare(b.name))
}

function classifyFailure(error) {
  if (error instanceof ResourceError) {
    if (error.code === ERROR_CODES.PERMISSION_DENIED || PERMISSION_ERROR_CODES.has(error.errorCode)) {
      return {status: 'denied', reason: 'PERMISSION_DENIED', errorCode: error.errorCode || 'EPERM'}
    }
    if (error.code === ERROR_CODES.PREREQUISITE_MISSING || MISSING_ERROR_CODES.has(error.errorCode)) {
      return {status: 'missing', reason: 'PREREQUISITE_MISSING', errorCode: error.errorCode || 'ENOENT'}
    }
    return {status: 'error', reason: 'TEST_ERROR', errorCode: error.code}
  }
  const code = error?.code ? safeErrorCode(error.code) : 'TEST_ERROR'
  if (PERMISSION_ERROR_CODES.has(code)) {
    return {status: 'denied', reason: 'PERMISSION_DENIED', errorCode: code}
  }
  if (MISSING_ERROR_CODES.has(code)) {
    return {status: 'missing', reason: 'PREREQUISITE_MISSING', errorCode: code}
  }
  return {status: 'error', reason: 'TEST_ERROR', errorCode: code}
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

function readClaim(groupDir, label) {
  const claimFile = join(groupDir, 'claim.json')
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const claim = readJsonFile(claimFile, label)
      if (claim) return claim
    } catch (error) {
      if (!(error instanceof ResourceError) || error.code !== ERROR_CODES.TAMPERED_STATE || attempt === 39) throw error
    }
    if (!fs.existsSync(groupDir)) return null
    sleepSync(5)
  }
  fail(ERROR_CODES.TAMPERED_STATE, 'Prenotazione senza titolare leggibile.', {
    action: 'Riconciliare manualmente il gruppo prima di procedere.',
  })
}

class CoordinatorStore {
  constructor(root, runId) {
    this.root = normalize(resolve(root))
    this.runId = runId
    this.baseRelative = ['.orchestrator', 'sandbox', runId]
    this.runRelative = this.baseRelative.join('/')
    this.coordinatorRelative = `${this.runRelative}/_coordinator`
    this.runDir = join(this.root, '.orchestrator', 'sandbox', runId)
    this.coordDir = join(this.runDir, '_coordinator')
  }

  paths() {
    const sub = name => join(this.coordDir, name)
    return {
      marker: join(this.coordDir, 'coordinator.json'),
      workers: sub('workers'),
      intents: sub('intents'),
      groups: sub('groups'),
      proposals: sub('proposals'),
      grants: sub('grants'),
      denials: sub('denials'),
      missing: sub('missing'),
      executions: sub('executions'),
      outcomes: sub('outcomes'),
    }
  }

  ensure() {
    assertSafeExistingPath(this.root, this.runDir, 'area run')
    const coord = ensureDirChain(this.root, ['.orchestrator', 'sandbox', this.runId, '_coordinator'])
    const p = this.paths()
    for (const name of ['workers', 'intents', 'groups', 'proposals', 'grants', 'denials', 'missing', 'executions', 'outcomes']) {
      ensureDirChain(this.root, [...this.baseRelative, '_coordinator', name])
    }
    const marker = readJsonFile(p.marker, 'coordinator.json')
    if (!marker) {
      writeJsonExclusive(p.marker, {
        schemaVersion: SCHEMA_VERSION,
        kind: 'coordinator',
        runId: this.runId,
        createdAt: new Date().toISOString(),
      })
    } else if (marker.runId !== this.runId || marker.kind !== 'coordinator') {
      fail(ERROR_CODES.TAMPERED_STATE, 'Identità del coordinatore non coerente.', {
        action: 'Non riutilizzare una directory run appartenente a un altro coordinatore.',
      })
    }
    return coord
  }

  pathIn(name, file) {
    if (!/^(workers|intents|groups|proposals|grants|denials|missing|executions|outcomes)$/.test(name)) {
      fail(ERROR_CODES.PATH_UNSAFE, 'Directory di stato non ammessa.', {action: 'Usare solo API documentate.'})
    }
    const base = join(this.coordDir, name)
    const target = join(base, file)
    if (!isInside(base, target) || dirname(target) !== base && name !== 'groups') {
      fail(ERROR_CODES.PATH_UNSAFE, 'File di stato fuori dalla directory ammessa.', {action: 'Usare solo API documentate.'})
    }
    return target
  }

  workerRecordPath(workerId) {
    if (!SAFE_WORKER.test(workerId)) {
      fail(ERROR_CODES.INVALID_INPUT, 'Identificativo worker non valido.', {action: 'Usare l’identificativo generato dal coordinatore.'})
    }
    return this.pathIn('workers', `${workerId}.json`)
  }

  readWorker(workerId) {
    return readJsonFile(this.workerRecordPath(workerId), `workers/${workerId}.json`)
  }

  readByHash(dirName, key) {
    if (!SAFE_HASH.test(key)) fail(ERROR_CODES.INVALID_INPUT, 'Chiave di gruppo non valida.', {action: 'Usare le chiavi restituite dal preflight.'})
    const file = this.pathIn(dirName, `${key}.json`)
    const label = `${dirName}/${key}.json`
    for (let attempt = 0; attempt < 20; attempt += 1) {
      try {
        return readJsonFile(file, label)
      } catch (error) {
        if (!(error instanceof ResourceError) || error.code !== ERROR_CODES.TAMPERED_STATE || attempt === 19) throw error
        sleepSync(2)
      }
    }
    return null
  }

  writeByHash(dirName, key, record) {
    if (!SAFE_HASH.test(key)) fail(ERROR_CODES.INVALID_INPUT, 'Chiave di gruppo non valida.', {action: 'Usare le chiavi restituite dal preflight.'})
    return writeJsonExclusive(this.pathIn(dirName, `${key}.json`), record)
  }

  readIntent(requestId) {
    if (!SAFE_REQUEST.test(requestId)) fail(ERROR_CODES.INVALID_INPUT, 'Identificativo richiesta non valido.', {action: 'Usare l’identificativo generato dal coordinatore.'})
    return readJsonFile(this.pathIn('intents', `${requestId}.json`), `intents/${requestId}.json`)
  }

  writeIntent(requestId, record) {
    if (!SAFE_REQUEST.test(requestId)) fail(ERROR_CODES.INVALID_INPUT, 'Identificativo richiesta non valido.', {action: 'Usare l’identificativo generato dal coordinatore.'})
    return writeJsonExclusive(this.pathIn('intents', `${requestId}.json`), record)
  }

  groupDir(groupKey) {
    if (!SAFE_HASH.test(groupKey)) fail(ERROR_CODES.INVALID_INPUT, 'Chiave di gruppo non valida.', {action: 'Usare le chiavi restituite dal preflight.'})
    return join(this.coordDir, 'groups', groupKey)
  }

  ensureReservation(groupKey, descriptor, createdAt) {
    const dir = this.groupDir(groupKey)
    try {
      fs.mkdirSync(dir)
    } catch (error) {
      if (error?.code !== 'EEXIST') {
        if (PERMISSION_ERROR_CODES.has(error?.code)) {
          fail(ERROR_CODES.PERMISSION_DENIED, 'Prenotazione non consentita.', {action: 'Verificare i permessi dell’area sintetica.', errorCode: error.code})
        }
        fail(ERROR_CODES.TEST_ERROR, 'Creazione prenotazione non riuscita.', {action: 'Ripetere con un run nuovo.', errorCode: error?.code || 'UNKNOWN'})
      }
    }
    const stat = fs.lstatSync(dir)
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      fail(ERROR_CODES.TAMPERED_STATE, 'Directory di prenotazione non sicura.', {action: 'Non seguire link nello stato.'})
    }
    return {dir, claimPath: join(dir, 'claim.json'), descriptor, createdAt}
  }
}

export class ResourceCoordinator {
  constructor({root, runId, now} = {}) {
    this.root = canonicalRoot(root)
    this.runId = runId === undefined ? `run-${randomUUID()}` : validateRunId(runId)
    this.now = typeof now === 'function' ? now : () => new Date()
    this.store = new CoordinatorStore(this.root, this.runId)
  }

  timestamp() {
    const value = this.now()
    const date = value instanceof Date ? value : new Date(value)
    if (!Number.isFinite(date.getTime())) {
      fail(ERROR_CODES.INVALID_INPUT, 'Orologio del coordinatore non valido.', {action: 'Fornire un orologio ISO o Date valido.'})
    }
    return date.toISOString()
  }

  allocateWorkerSpace() {
    return this._allocateWorkerSpace(null, null)
  }

  _allocateWorkerSpace(requestId, groupKey) {
    this.store.ensure()
    const workerId = `w-${randomUUID()}`
    const token = randomUUID()
    const relativePath = `${this.store.runRelative}/${workerId}`
    const workerPath = join(this.store.runDir, workerId)
    const record = {
      schemaVersion: SCHEMA_VERSION,
      kind: 'worker',
      runId: this.runId,
      workerId,
      requestId,
      groupKey,
      relativePath,
      token,
      state: 'allocating',
      createdAt: this.timestamp(),
    }
    if (!writeJsonExclusive(this.store.workerRecordPath(workerId), record)) {
      fail(ERROR_CODES.COLLISION, 'Collisione nell’identificativo worker.', {action: 'Ripetere la richiesta.'})
    }
    let createdWorkerDir = false
    let markerWrittenByUs = false
    try {
      ensureDirChain(this.root, [...this.store.baseRelative])
      try {
        fs.mkdirSync(workerPath)
        createdWorkerDir = true
      } catch (error) {
        if (error?.code === 'EEXIST') {
          fail(ERROR_CODES.COLLISION, 'L’area worker esiste già.', {
            action: 'Non riutilizzare o sovrascrivere una directory esistente.',
          })
        }
        throw error
      }
      const markerCreated = writeJsonExclusive(join(workerPath, '.cxo-owner.json'), {
        schemaVersion: SCHEMA_VERSION,
        kind: 'worker-owner',
        runId: this.runId,
        workerId,
        requestId,
        token,
        relativePath,
        createdAt: record.createdAt,
      })
      if (!markerCreated) {
        fail(ERROR_CODES.COLLISION, 'Marcatore del worker già presente.', {
          action: 'Non riutilizzare un’area con contenuti estranei.',
        })
      }
      markerWrittenByUs = true
      writeJsonAtomic(this.store.workerRecordPath(workerId), {...record, state: 'ready'})
    } catch (error) {
      if (createdWorkerDir) {
        if (markerWrittenByUs) {
          try { fs.unlinkSync(join(workerPath, '.cxo-owner.json')) } catch {}
        }
        try { fs.rmdirSync(workerPath) } catch {}
      }
      try { fs.rmSync(this.store.workerRecordPath(workerId), {force: true}) } catch {}
      throw error
    }
    return {workerId, runId: this.runId, relativePath, path: workerPath, createdAt: record.createdAt}
  }

  _currentPrepared(prepared) {
    const store = this.store
    return {
      denial: store.readByHash('denials', prepared.decisionKey),
      missing: store.readByHash('missing', prepared.decisionKey),
      grant: store.readByHash('grants', prepared.groupKey),
      outcome: store.readByHash('outcomes', prepared.groupKey),
    }
  }

  preflight(request) {
    const prepared = prepareRequest(request, this.root)
    let current = {denial: null, missing: null, grant: null, outcome: null}
    if (fs.existsSync(this.store.coordDir)) {
      assertSafeExistingPath(this.root, this.store.coordDir, 'coordinatore')
      current = this._currentPrepared(prepared)
    }
    return evaluatePrepared(prepared, current)
  }

  _ensureReservation(prepared, requestId, workerId, createProposal) {
    const createdAt = this.timestamp()
    const ensured = this.store.ensureReservation(prepared.groupKey, {
      ...prepared.descriptor,
      operation: prepared.operation,
      purpose: prepared.purpose,
      risk: prepared.risk,
      version: prepared.version,
    }, createdAt)
    const candidateToken = randomUUID()
    const claimRecord = {
      schemaVersion: SCHEMA_VERSION,
      kind: 'claim',
      groupKey: prepared.groupKey,
      decisionKey: prepared.decisionKey,
      ownerToken: candidateToken,
      ownerRequestId: requestId,
      ownerWorkerId: workerId,
      descriptor: prepared.descriptor,
      operation: prepared.operation,
      purpose: prepared.purpose,
      risk: prepared.risk,
      version: prepared.version,
      createdAt,
    }
    let owner = writeJsonExclusive(ensured.claimPath, claimRecord)
    let claim = readClaim(ensured.dir, `groups/${prepared.groupKey}/claim.json`)
    if (!owner && claim.ownerToken === candidateToken) owner = true
    if (!claim) {
      fail(ERROR_CODES.TAMPERED_STATE, 'Prenotazione priva di titolare.', {
        action: 'Riconciliare il gruppo prima di procedere.',
      })
    }
    let proposal = this.store.readByHash('proposals', prepared.groupKey)
    if (createProposal) {
      if (owner && !proposal) {
        const proposalId = `uxp-${prepared.groupKey.slice(0, 24)}`
        writeJsonExclusive(this.store.pathIn('proposals', `${prepared.groupKey}.json`), {
          schemaVersion: SCHEMA_VERSION,
          kind: 'proposal',
          proposalId,
          groupKey: prepared.groupKey,
          decisionKey: prepared.decisionKey,
          resource: {...prepared.descriptor, display: labelForDescriptor(prepared.descriptor)},
          operation: prepared.operation,
          purpose: prepared.purpose,
          risk: prepared.risk,
          version: prepared.version,
          status: 'pending_host',
          createdAt,
        })
        proposal = this.store.readByHash('proposals', prepared.groupKey)
      } else if (!proposal) {
        for (let attempt = 0; attempt < 40 && !proposal; attempt += 1) {
          sleepSync(5)
          proposal = this.store.readByHash('proposals', prepared.groupKey)
        }
      }
      if (!proposal) {
        const proposalId = `uxp-${prepared.groupKey.slice(0, 24)}`
        writeJsonExclusive(this.store.pathIn('proposals', `${prepared.groupKey}.json`), {
          schemaVersion: SCHEMA_VERSION,
          kind: 'proposal',
          proposalId,
          groupKey: prepared.groupKey,
          decisionKey: prepared.decisionKey,
          resource: {...prepared.descriptor, display: labelForDescriptor(prepared.descriptor)},
          operation: prepared.operation,
          purpose: prepared.purpose,
          risk: prepared.risk,
          version: prepared.version,
          status: 'pending_host',
          createdAt,
        })
        proposal = this.store.readByHash('proposals', prepared.groupKey)
      }
    }
    return {
      groupKey: prepared.groupKey,
      decisionKey: prepared.decisionKey,
      role: owner ? 'owner' : 'follower',
      status: proposal?.status || 'ready',
      proposalId: proposal?.proposalId || null,
      proposal,
      ownerToken: owner ? claim.ownerToken : null,
    }
  }

  submit(request) {
    const prepared = prepareRequest(request, this.root)
    this.store.ensure()
    const current = this._currentPrepared(prepared)
    const evaluated = evaluatePrepared(prepared, current)
    const requestId = `req-${randomUUID()}`
    const space = this._allocateWorkerSpace(requestId, evaluated.groupKey)
    const intentRecord = {
      schemaVersion: SCHEMA_VERSION,
      kind: 'intent',
      requestId,
      workerId: space.workerId,
      groupKey: evaluated.groupKey,
      decisionKey: evaluated.decisionKey,
      descriptor: evaluated.descriptor,
      operation: evaluated.operation,
      purpose: evaluated.purpose,
      risk: evaluated.risk,
      version: evaluated.version,
      session: evaluated.session,
      state: evaluated.state,
      route: evaluated.route,
      source: evaluated.source,
      reason: evaluated.reason,
      createdAt: this.timestamp(),
    }
    if (!writeJsonExclusive(this.store.pathIn('intents', `${requestId}.json`), intentRecord)) {
      fail(ERROR_CODES.TEST_ERROR, 'Collisione nell’identificativo richiesta.', {action: 'Ripetere la richiesta.'})
    }

    let reservation = {
      groupKey: evaluated.groupKey,
      decisionKey: evaluated.decisionKey,
      role: 'none',
      status: 'not_reserved',
      proposalId: null,
      proposal: null,
      ownerToken: null,
    }

    if (evaluated.state === 'denied' && !current.denial) {
      this._recordDenial(prepared, {
        reason: evaluated.reason || 'POLICY_DENIED',
        source: evaluated.source || 'policy',
        evidenceId: null,
      })
    } else if (evaluated.state === 'missing' && !current.missing) {
      this._recordMissing(prepared, {
        reason: evaluated.reason || 'PREREQUISITE_MISSING',
        source: evaluated.source || 'environment',
      })
    }

    if (current.outcome || current.denial || current.missing) {
      reservation = {...reservation, role: 'reused', status: current.outcome?.status || evaluated.state}
    } else if (evaluated.route === 'central' && (evaluated.state === 'unknown' || evaluated.state === 'available')) {
      reservation = this._ensureReservation(prepared, requestId, space.workerId, evaluated.state === 'unknown')
    }

    return {
      schemaVersion: SCHEMA_VERSION,
      requestId,
      workerId: space.workerId,
      runId: this.runId,
      groupKey: evaluated.groupKey,
      decisionKey: evaluated.decisionKey,
      descriptor: evaluated.descriptor,
      resourceLabel: evaluated.resourceLabel,
      operation: evaluated.operation,
      purpose: evaluated.purpose,
      risk: evaluated.risk,
      session: evaluated.session,
      version: evaluated.version,
      state: evaluated.state,
      stateLabel: evaluated.stateLabel,
      reason: evaluated.reason,
      source: evaluated.source,
      route: evaluated.route,
      needsHost: evaluated.needsHost,
      probe: evaluated.probe,
      space: {
        workerId: space.workerId,
        runId: space.runId,
        relativePath: space.relativePath,
        path: space.path,
      },
      reservation,
    }
  }

  _recordDenial(prepared, {reason, source, evidenceId}) {
    const record = {
      schemaVersion: SCHEMA_VERSION,
      kind: 'denial',
      decisionKey: prepared.decisionKey,
      groupKey: prepared.groupKey,
      descriptor: prepared.descriptor,
      operation: prepared.operation,
      purpose: prepared.purpose,
      risk: prepared.risk,
      reason: safeErrorCode(reason || 'POLICY_DENIED'),
      source,
      evidenceId,
      recordedAt: this.timestamp(),
    }
    return this.store.writeByHash('denials', prepared.decisionKey, record)
  }

  _recordMissing(prepared, {reason, source}) {
    const record = {
      schemaVersion: SCHEMA_VERSION,
      kind: 'missing',
      decisionKey: prepared.decisionKey,
      groupKey: prepared.groupKey,
      descriptor: prepared.descriptor,
      operation: prepared.operation,
      purpose: prepared.purpose,
      risk: prepared.risk,
      reason: safeErrorCode(reason || 'PREREQUISITE_MISSING'),
      source,
      recordedAt: this.timestamp(),
    }
    return this.store.writeByHash('missing', prepared.decisionKey, record)
  }

  decideHost({request, decision, evidenceId} = {}) {
    const prepared = prepareRequest(request, this.root)
    if (decision !== 'allow' && decision !== 'deny') {
      fail(ERROR_CODES.INVALID_INPUT, 'Decisione host non valida.', {action: 'Usare allow o deny.'})
    }
    const evidence = slug(evidenceId, 'evidenceId')
    this.store.ensure()
    const groupDir = this.store.groupDir(prepared.groupKey)
    const claim = readClaim(groupDir, `groups/${prepared.groupKey}/claim.json`)
    if (!claim) {
      fail(ERROR_CODES.INVALID_INPUT, 'Nessuna richiesta aperta per questo gruppo.', {
        action: 'Registrare prima la richiesta del worker.',
      })
    }
    const existingDenial = this.store.readByHash('denials', prepared.decisionKey)
    const existingGrant = this.store.readByHash('grants', prepared.groupKey)
    const existingOutcome = this.store.readByHash('outcomes', prepared.groupKey)
    if (existingOutcome) {
      const same = (decision === 'allow' && existingOutcome.status === 'passed') ||
        (decision === 'deny' && existingOutcome.status === 'denied')
      if (same && existingOutcome.evidenceId === evidence) {
        return {schemaVersion: SCHEMA_VERSION, groupKey: prepared.groupKey, decisionKey: prepared.decisionKey, decision, evidenceId: evidence, idempotent: true}
      }
      fail(ERROR_CODES.DECISION_CONFLICT, 'Il gruppo ha già un esito incompatibile.', {
        action: 'Non sostituire un esito già registrato; usare un nuovo ambito.',
      })
    }
    if (decision === 'allow') {
      if (existingDenial) {
        fail(ERROR_CODES.DECISION_CONFLICT, 'Un diniego resta valido finché non cambia la decisione pertinente.', {
          action: 'Cambiare policy, radice, versione o ambiente con una nuova richiesta mirata.',
        })
      }
      if (existingGrant) {
        if (existingGrant.evidenceId === evidence) {
          return {schemaVersion: SCHEMA_VERSION, groupKey: prepared.groupKey, decisionKey: prepared.decisionKey, decision, evidenceId: evidence, idempotent: true}
        }
        fail(ERROR_CODES.DECISION_CONFLICT, 'Autorizzazione già registrata con evidenza diversa.', {
          action: 'Conservare la decisione esistente.',
        })
      }
      const record = {
        schemaVersion: SCHEMA_VERSION,
        kind: 'grant',
        groupKey: prepared.groupKey,
        decisionKey: prepared.decisionKey,
        descriptor: prepared.descriptor,
        operation: prepared.operation,
        purpose: prepared.purpose,
        risk: prepared.risk,
        decision: 'allow',
        evidenceId: evidence,
        recordedAt: this.timestamp(),
      }
      const created = writeJsonExclusive(this.store.pathIn('grants', `${prepared.groupKey}.json`), record)
      if (!created) {
        const raced = this.store.readByHash('grants', prepared.groupKey)
        if (raced?.evidenceId !== evidence) {
          fail(ERROR_CODES.DECISION_CONFLICT, 'Autorizzazione concorrente con evidenza diversa.', {
            action: 'Conservare la decisione già registrata.',
          })
        }
      }
      return {schemaVersion: SCHEMA_VERSION, groupKey: prepared.groupKey, decisionKey: prepared.decisionKey, decision, evidenceId: evidence, idempotent: !created}
    }
    if (existingDenial) {
      if (existingDenial.evidenceId === evidence) {
        return {schemaVersion: SCHEMA_VERSION, groupKey: prepared.groupKey, decisionKey: prepared.decisionKey, decision, evidenceId: evidence, idempotent: true}
      }
      fail(ERROR_CODES.DECISION_CONFLICT, 'Diniego già registrato con evidenza diversa.', {
        action: 'Conservare il diniego esistente.',
      })
    }
    const created = this._recordDenial(prepared, {
      reason: 'HOST_DENIED',
      source: 'host_evidence',
      evidenceId: evidence,
    })
    return {schemaVersion: SCHEMA_VERSION, groupKey: prepared.groupKey, decisionKey: prepared.decisionKey, decision, evidenceId: evidence, idempotent: !created}
  }

  async execute({request, submission, handler} = {}) {
    if (typeof handler !== 'function') {
      fail(ERROR_CODES.INVALID_INPUT, 'Esecutore non valido.', {action: 'Fornire un gestore locale per l’operazione enumerata.'})
    }
    if (!isPlainObject(submission)) {
      fail(ERROR_CODES.INVALID_INPUT, 'Prenotazione della richiesta mancante.', {action: 'Usare il risultato di submit.'})
    }
    const prepared = prepareRequest(request, this.root)
    if (prepared.groupKey !== submission.groupKey || prepared.decisionKey !== submission.decisionKey) {
      fail(ERROR_CODES.DECISION_CONFLICT, 'La richiesta non corrisponde alla prenotazione registrata.', {
        action: 'Non riutilizzare una prenotazione con contenuto, finalità o autorizzazione diverse.',
      })
    }
    if (!SAFE_REQUEST.test(submission.requestId) || !SAFE_WORKER.test(submission.workerId)) {
      fail(ERROR_CODES.INVALID_INPUT, 'Identificativi della prenotazione non validi.', {action: 'Usare il risultato di submit.'})
    }
    this.store.ensure()
    const intent = this.store.readIntent(submission.requestId)
    if (!intent || intent.workerId !== submission.workerId || intent.groupKey !== prepared.groupKey) {
      fail(ERROR_CODES.TAMPERED_STATE, 'Intenzione registrata non coerente.', {action: 'Non modificare lo stato del coordinatore.'})
    }
    const worker = this.store.readWorker(submission.workerId)
    if (!worker || worker.state !== 'ready' || worker.requestId !== submission.requestId) {
      fail(ERROR_CODES.OWNERSHIP_MISMATCH, 'Area worker non appartenente alla richiesta.', {
        action: 'Non eseguire in directory non assegnate a questo worker.',
      })
    }
    const workerPath = join(this.store.runDir, submission.workerId)
    assertSafeExistingPath(this.root, workerPath, 'area worker')
    const ownerMarker = readJsonFile(join(workerPath, '.cxo-owner.json'), 'owner worker')
    if (!ownerMarker || ownerMarker.token !== worker.token || ownerMarker.requestId !== submission.requestId) {
      fail(ERROR_CODES.OWNERSHIP_MISMATCH, 'Marcatore di proprietà del worker non valido.', {
        action: 'Non eseguire o pulire un’area non propria.',
      })
    }
    const context = {
      runId: this.runId,
      requestId: submission.requestId,
      workerId: submission.workerId,
      workspacePath: workerPath,
      workspaceRelativePath: submission.space?.relativePath || worker.relativePath,
      groupKey: prepared.groupKey,
      operation: prepared.operation,
      kind: prepared.descriptor.kind,
      purpose: prepared.purpose,
      risk: prepared.risk,
      descriptor: {...prepared.descriptor},
    }

    if (internalEligible(prepared)) {
      const current = this._currentPrepared(prepared)
      const evaluated = evaluatePrepared(prepared, current)
      if (evaluated.state === 'denied') return {...evaluated, status: 'denied', requestId: submission.requestId, workerId: submission.workerId, space: submission.space}
      if (evaluated.state === 'missing') return {...evaluated, status: 'missing', requestId: submission.requestId, workerId: submission.workerId, space: submission.space}
      if (evaluated.state !== 'available') {
        return {...evaluated, status: 'pending_host', requestId: submission.requestId, workerId: submission.workerId, space: submission.space}
      }
      try {
        await handler(context)
        return {
          schemaVersion: SCHEMA_VERSION,
          status: 'passed',
          route: 'internal',
          groupKey: prepared.groupKey,
          requestId: submission.requestId,
          workerId: submission.workerId,
          space: submission.space,
          reused: false,
        }
      } catch (error) {
        return {
          schemaVersion: SCHEMA_VERSION,
          ...classifyFailure(error),
          route: 'internal',
          groupKey: prepared.groupKey,
          requestId: submission.requestId,
          workerId: submission.workerId,
          space: submission.space,
          reused: false,
        }
      }
    }

    const existingOutcome = this.store.readByHash('outcomes', prepared.groupKey)
    if (existingOutcome) {
      return {
        ...existingOutcome,
        route: 'central',
        requestId: submission.requestId,
        workerId: submission.workerId,
        space: submission.space,
        reused: true,
      }
    }
    const existingDenial = this.store.readByHash('denials', prepared.decisionKey)
    if (existingDenial) {
      return {
        schemaVersion: SCHEMA_VERSION,
        status: 'denied',
        reason: existingDenial.reason || 'PERMISSION_DENIED',
        route: 'central',
        groupKey: prepared.groupKey,
        requestId: submission.requestId,
        workerId: submission.workerId,
        space: submission.space,
        reused: true,
      }
    }
    const existingMissing = this.store.readByHash('missing', prepared.decisionKey)
    if (existingMissing) {
      return {
        schemaVersion: SCHEMA_VERSION,
        status: 'missing',
        reason: existingMissing.reason || 'PREREQUISITE_MISSING',
        route: 'central',
        groupKey: prepared.groupKey,
        requestId: submission.requestId,
        workerId: submission.workerId,
        space: submission.space,
        reused: true,
      }
    }

    const current = this._currentPrepared(prepared)
    const evaluated = evaluatePrepared(prepared, current)
    if (evaluated.state === 'denied' || evaluated.state === 'missing') {
      return {
        schemaVersion: SCHEMA_VERSION,
        status: evaluated.state,
        reason: evaluated.reason,
        route: 'central',
        groupKey: prepared.groupKey,
        requestId: submission.requestId,
        workerId: submission.workerId,
        space: submission.space,
        reused: false,
      }
    }
    if (evaluated.state !== 'available') {
      const proposal = this.store.readByHash('proposals', prepared.groupKey)
      return {
        schemaVersion: SCHEMA_VERSION,
        status: 'pending_host',
        reason: 'HOST_DECISION_REQUIRED',
        route: 'central',
        groupKey: prepared.groupKey,
        requestId: submission.requestId,
        workerId: submission.workerId,
        space: submission.space,
        proposal,
        reused: false,
      }
    }
    const claim = readClaim(this.store.groupDir(prepared.groupKey), `groups/${prepared.groupKey}/claim.json`)
    if (!claim) {
      fail(ERROR_CODES.TAMPERED_STATE, 'Richiesta centrale senza prenotazione.', {
        action: 'Riconciliare il gruppo prima di eseguire.',
      })
    }
    if (!submission.reservation?.ownerToken || submission.reservation.ownerToken !== claim.ownerToken) {
      return {
        schemaVersion: SCHEMA_VERSION,
        status: 'pending',
        reason: 'OWNER_NOT_ASSIGNED',
        route: 'central',
        groupKey: prepared.groupKey,
        requestId: submission.requestId,
        workerId: submission.workerId,
        space: submission.space,
        reused: true,
      }
    }
    const executionId = `exec-${randomUUID()}`
    const executionPath = this.store.pathIn('executions', `${prepared.groupKey}.json`)
    const executionRecord = {
      schemaVersion: SCHEMA_VERSION,
      kind: 'execution',
      executionId,
      groupKey: prepared.groupKey,
      decisionKey: prepared.decisionKey,
      requestId: submission.requestId,
      workerId: submission.workerId,
      ownerTokenHash: hash(claim.ownerToken),
      descriptor: prepared.descriptor,
      operation: prepared.operation,
      purpose: prepared.purpose,
      risk: prepared.risk,
      version: prepared.version,
      startedAt: this.timestamp(),
    }
    if (!writeJsonExclusive(executionPath, executionRecord)) {
      const raceOutcome = this.store.readByHash('outcomes', prepared.groupKey)
      if (raceOutcome) {
        return {
          ...raceOutcome,
          route: 'central',
          requestId: submission.requestId,
          workerId: submission.workerId,
          space: submission.space,
          reused: true,
        }
      }
      return {
        schemaVersion: SCHEMA_VERSION,
        status: 'running',
        reason: 'RECONCILIATION_REQUIRED',
        reconcileRequired: true,
        route: 'central',
        groupKey: prepared.groupKey,
        requestId: submission.requestId,
        workerId: submission.workerId,
        space: submission.space,
        reused: true,
      }
    }

    let result
    try {
      await handler({...context, executionId})
      result = {status: 'passed', reason: null, errorCode: null}
    } catch (error) {
      result = classifyFailure(error)
    }
    const outcome = {
      schemaVersion: SCHEMA_VERSION,
      kind: 'outcome',
      status: result.status,
      reason: result.reason || null,
      errorCode: result.errorCode || null,
      groupKey: prepared.groupKey,
      decisionKey: prepared.decisionKey,
      executionId,
      evidenceId: null,
      completedAt: this.timestamp(),
    }
    writeJsonExclusive(this.store.pathIn('outcomes', `${prepared.groupKey}.json`), outcome)
    if (outcome.status === 'denied') {
      this._recordDenial(prepared, {reason: outcome.reason, source: 'probe', evidenceId: null})
    } else if (outcome.status === 'missing') {
      this._recordMissing(prepared, {reason: outcome.reason, source: 'probe'})
    }
    return {
      ...outcome,
      route: 'central',
      requestId: submission.requestId,
      workerId: submission.workerId,
      space: submission.space,
      reused: false,
    }
  }

  reconcile({request, status, reason, errorCode, evidenceId} = {}) {
    const prepared = prepareRequest(request, this.root)
    if (!['passed', 'denied', 'missing', 'error'].includes(status)) {
      fail(ERROR_CODES.INVALID_INPUT, 'Esito di riconciliazione non valido.', {
        action: 'Usare passed, denied, missing o error.',
      })
    }
    const evidence = slug(evidenceId, 'evidenceId')
    this.store.ensure()
    const execution = this.store.readByHash('executions', prepared.groupKey)
    if (!execution) {
      fail(ERROR_CODES.INVALID_INPUT, 'Nessuna esecuzione incerta da riconciliare.', {
        action: 'Riconciliare solo esecuzioni già avviate.',
      })
    }
    const existing = this.store.readByHash('outcomes', prepared.groupKey)
    if (existing) return {...existing, idempotent: true}
    const outcome = {
      schemaVersion: SCHEMA_VERSION,
      kind: 'outcome',
      status,
      reason: reason ? safeErrorCode(reason) : (status === 'denied' ? 'PERMISSION_DENIED' : status === 'missing' ? 'PREREQUISITE_MISSING' : null),
      errorCode: errorCode ? safeErrorCode(errorCode) : null,
      groupKey: prepared.groupKey,
      decisionKey: prepared.decisionKey,
      executionId: execution.executionId,
      evidenceId: evidence,
      completedAt: this.timestamp(),
    }
    if (!writeJsonExclusive(this.store.pathIn('outcomes', `${prepared.groupKey}.json`), outcome)) {
      return {...this.store.readByHash('outcomes', prepared.groupKey), idempotent: true}
    }
    if (status === 'denied') this._recordDenial(prepared, {reason: outcome.reason, source: 'reconciliation', evidenceId: evidence})
    if (status === 'missing') this._recordMissing(prepared, {reason: outcome.reason, source: 'reconciliation'})
    return {...outcome, idempotent: false}
  }

  cleanupWorker(workerId) {
    if (!SAFE_WORKER.test(workerId)) {
      fail(ERROR_CODES.INVALID_INPUT, 'Identificativo worker non valido.', {
        action: 'Pulire solo aree create dal coordinatore.',
      })
    }
    this.store.ensure()
    const recordPath = this.store.workerRecordPath(workerId)
    const record = this.store.readWorker(workerId)
    if (!record) {
      if (fs.existsSync(join(this.store.runDir, workerId))) {
        fail(ERROR_CODES.OWNERSHIP_MISMATCH, 'Area senza registro di proprietà.', {
          action: 'Non rimuovere directory non attribuite al coordinatore.',
        })
      }
      return {workerId, removed: false, missing: true}
    }
    if (record.workerId !== workerId || record.runId !== this.runId ||
      record.relativePath !== `${this.store.runRelative}/${workerId}`) {
      fail(ERROR_CODES.TAMPERED_STATE, 'Registro worker non coerente.', {
        action: 'Non usare il percorso memorizzato per pulizie arbitrarie.',
      })
    }
    const workerPath = join(this.store.runDir, workerId)
    if (!isInside(this.store.runDir, workerPath)) {
      fail(ERROR_CODES.PATH_UNSAFE, 'Pulizia fuori dall’area del run.', {
        action: 'Non rimuovere percorsi esterni.',
      })
    }
    assertSafeExistingPath(this.root, workerPath, 'area worker')
    const existing = fs.lstatSync(workerPath, {throwIfNoEntry: false})
    if (existing) {
      if (existing.isSymbolicLink() || !existing.isDirectory()) {
        fail(ERROR_CODES.OWNERSHIP_MISMATCH, 'Area worker sostituita da un collegamento o da un file.', {
          action: 'Non seguire o rimuovere l’oggetto estraneo.',
        })
      }
      const markerFile = join(workerPath, '.cxo-owner.json')
      const markerStat = fs.lstatSync(markerFile, {throwIfNoEntry: false})
      if (!markerStat) {
        const entries = fs.readdirSync(workerPath)
        if (record.state === 'allocating' && entries.length === 0) {
          fs.rmdirSync(workerPath)
        } else {
          fail(ERROR_CODES.OWNERSHIP_MISMATCH, 'Marcatore di proprietà assente: pulizia rifiutata.', {
            action: 'Non rimuovere contenuti che non dimostrano di appartenere al worker.',
          })
        }
      } else {
        if (markerStat.isSymbolicLink() || !markerStat.isFile()) {
          fail(ERROR_CODES.OWNERSHIP_MISMATCH, 'Marcatore di proprietà non sicuro.', {
            action: 'Non rimuovere contenuti che non dimostrano di appartenere al worker.',
          })
        }
        const marker = readJsonFile(markerFile, 'owner worker')
        if (!marker || marker.token !== record.token || marker.workerId !== workerId ||
          marker.runId !== this.runId || marker.relativePath !== record.relativePath) {
          fail(ERROR_CODES.OWNERSHIP_MISMATCH, 'Proprietà del worker non corrispondente.', {
            action: 'Non rimuovere contenuti che non dimostrano di appartenere al worker.',
          })
        }
        assertSafeExistingPath(this.root, workerPath, 'area worker')
        fs.rmSync(workerPath, {recursive: true, force: false})
      }
    }
    const recordStat = fs.lstatSync(recordPath, {throwIfNoEntry: false})
    if (recordStat) {
      assertRegularFileNoLink(recordPath, 'registro worker')
      fs.unlinkSync(recordPath)
    }
    return {workerId, removed: true, missing: false}
  }

  cleanupRun() {
    const p = this.store.paths()
    if (!fs.existsSync(this.store.coordDir)) return {removedWorkers: 0, refused: [], runRemoved: false}
    assertSafeExistingPath(this.root, this.store.coordDir, 'coordinatore')
    const executionFiles = listRecordFiles(p.executions)
    const outcomeFiles = new Set(listRecordFiles(p.outcomes).map(entry => entry.name))
    const uncertain = executionFiles.filter(entry => !outcomeFiles.has(entry.name))
    if (uncertain.length > 0) {
      return {
        removedWorkers: 0,
        refused: uncertain.map(entry => ({entry: `executions/${entry.name}`, code: ERROR_CODES.RECONCILIATION_REQUIRED})),
        runRemoved: false,
      }
    }
    const refused = []
    let removedWorkers = 0
    for (const entry of listRecordFiles(p.workers)) {
      const workerId = entry.name.replace(/\.json$/, '')
      if (!SAFE_WORKER.test(workerId)) {
        refused.push({entry: `workers/${entry.name}`, code: 'UNKNOWN_STATE'})
        continue
      }
      try {
        const result = this.cleanupWorker(workerId)
        if (result.removed) removedWorkers += 1
      } catch (error) {
        if (error instanceof ResourceError) refused.push({entry: `workers/${entry.name}`, code: error.code})
        else throw error
      }
    }
    if (refused.length > 0) {
      return {removedWorkers, refused, runRemoved: false}
    }

    try {
      for (const entry of fs.readdirSync(p.workers, {withFileTypes: true})) {
        const full = join(p.workers, entry.name)
        const stat = fs.lstatSync(full)
        const ownTemp = /^w-[0-9a-f-]{36}\.json\.tmp-[0-9a-f-]{36}$/.test(entry.name)
        if (ownTemp && stat.isFile() && !stat.isSymbolicLink()) {
          fs.unlinkSync(full)
        } else {
          refused.push({entry: `workers/${entry.name}`, code: 'UNKNOWN_STATE'})
        }
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }
    if (refused.length > 0) {
      return {removedWorkers, refused, runRemoved: false}
    }

    const knownFileDirs = [
      ['intents', /^req-[0-9a-f-]{36}\.json(?:\.tmp-[0-9a-f-]{36})?$/],
      ['proposals', /^[0-9a-f]{64}\.json(?:\.tmp-[0-9a-f-]{36})?$/],
      ['grants', /^[0-9a-f]{64}\.json(?:\.tmp-[0-9a-f-]{36})?$/],
      ['denials', /^[0-9a-f]{64}\.json(?:\.tmp-[0-9a-f-]{36})?$/],
      ['missing', /^[0-9a-f]{64}\.json(?:\.tmp-[0-9a-f-]{36})?$/],
      ['executions', /^[0-9a-f]{64}\.json(?:\.tmp-[0-9a-f-]{36})?$/],
      ['outcomes', /^[0-9a-f]{64}\.json(?:\.tmp-[0-9a-f-]{36})?$/],
    ]
    for (const [dirName, pattern] of knownFileDirs) {
      const dir = p[dirName]
      let entries
      try {
        entries = fs.readdirSync(dir, {withFileTypes: true})
      } catch (error) {
        if (error?.code === 'ENOENT') continue
        throw error
      }
      for (const entry of entries) {
        const full = join(dir, entry.name)
        const stat = fs.lstatSync(full)
        if (stat.isSymbolicLink() || !stat.isFile() || !pattern.test(entry.name)) {
          refused.push({entry: `${dirName}/${entry.name}`, code: 'UNKNOWN_STATE'})
          continue
        }
        fs.unlinkSync(full)
      }
    }
    try {
      for (const entry of fs.readdirSync(p.groups, {withFileTypes: true})) {
        const full = join(p.groups, entry.name)
        const stat = fs.lstatSync(full)
        if (stat.isSymbolicLink() || !stat.isDirectory() || !SAFE_HASH.test(entry.name)) {
          refused.push({entry: `groups/${entry.name}`, code: 'UNKNOWN_GROUP'})
          continue
        }
        const claimFile = join(full, 'claim.json')
        const claimStat = fs.lstatSync(claimFile, {throwIfNoEntry: false})
        if (claimStat) {
          if (claimStat.isSymbolicLink() || !claimStat.isFile()) {
            refused.push({entry: `groups/${entry.name}/claim.json`, code: 'UNKNOWN_STATE'})
            continue
          }
          fs.unlinkSync(claimFile)
        }
        try {
          fs.rmdirSync(full)
        } catch (error) {
          if (error?.code === 'ENOTEMPTY' || error?.code === 'EEXIST') {
            refused.push({entry: `groups/${entry.name}`, code: 'UNKNOWN_CONTENT'})
          } else {
            throw error
          }
        }
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }

    if (refused.length > 0) {
      return {removedWorkers, refused, runRemoved: false}
    }

    const safeRemoveEmptyDirs = [
      p.workers, p.intents, p.groups, p.proposals, p.grants, p.denials, p.missing, p.executions, p.outcomes,
    ]
    for (const dir of safeRemoveEmptyDirs) {
      try { fs.rmdirSync(dir) } catch (error) {
        if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error?.code)) throw error
      }
    }
    try {
      const stat = fs.lstatSync(p.marker)
      if (stat.isSymbolicLink() || !stat.isFile()) {
        return {removedWorkers, refused: [{entry: 'coordinator.json', code: 'UNKNOWN_STATE'}], runRemoved: false}
      }
      fs.unlinkSync(p.marker)
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }
    let runRemoved = false
    try {
      fs.rmdirSync(this.store.coordDir)
      fs.rmdirSync(this.store.runDir)
      runRemoved = true
      try { fs.rmdirSync(join(this.root, '.orchestrator', 'sandbox')) } catch {}
      try { fs.rmdirSync(join(this.root, '.orchestrator')) } catch {}
    } catch (error) {
      if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error?.code)) throw error
    }
    return {removedWorkers, refused: [], runRemoved}
  }

  measure({observedHostNotifications} = {}) {
    this.store.ensure()
    const p = this.store.paths()
    const intents = listRecordFiles(p.intents).map(entry => validateRecord(readJsonFile(entry.path, `intents/${entry.name}`), entry.name))
    const proposals = listRecordFiles(p.proposals).map(entry => validateRecord(readJsonFile(entry.path, `proposals/${entry.name}`), entry.name))
    const grants = listRecordFiles(p.grants).map(entry => validateRecord(readJsonFile(entry.path, `grants/${entry.name}`), entry.name))
    const denials = listRecordFiles(p.denials).map(entry => validateRecord(readJsonFile(entry.path, `denials/${entry.name}`), entry.name))
    const missing = listRecordFiles(p.missing).map(entry => validateRecord(readJsonFile(entry.path, `missing/${entry.name}`), entry.name))
    const executions = listRecordFiles(p.executions).map(entry => validateRecord(readJsonFile(entry.path, `executions/${entry.name}`), entry.name))
    const outcomes = listRecordFiles(p.outcomes).map(entry => validateRecord(readJsonFile(entry.path, `outcomes/${entry.name}`), entry.name))
    let groups = 0
    try {
      for (const entry of fs.readdirSync(p.groups, {withFileTypes: true})) {
        if (entry.isDirectory() && !entry.isSymbolicLink() && SAFE_HASH.test(entry.name)) groups += 1
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }
    if (observedHostNotifications !== undefined &&
      (!Number.isInteger(observedHostNotifications) || observedHostNotifications < 0)) {
      fail(ERROR_CODES.INVALID_INPUT, 'Numero di notifiche host non valido.', {
        action: 'Usare null oppure un intero non negativo realmente osservato.',
      })
    }
    const outcomeByGroup = new Map(outcomes.map(item => [item.groupKey, item]))
    const pendingReservations = [...new Set(proposals.map(item => item.groupKey))]
      .filter(groupKey => !outcomeByGroup.has(groupKey)).length
    const uncertainExecutions = executions.filter(item => !outcomeByGroup.has(item.groupKey)).length
    return {
      schemaVersion: SCHEMA_VERSION,
      runId: this.runId,
      intentions: intents.length,
      uniqueGroups: new Set(intents.map(item => item.groupKey)).size,
      centralizedGroups: groups,
      centralizedOperations: executions.length,
      cxoRequests: proposals.length,
      hostConfirmations: grants.length,
      hostNotifications: observedHostNotifications === undefined ? null : observedHostNotifications,
      hostNotificationsAvailable: observedHostNotifications !== undefined,
      denials: denials.length,
      missing: missing.length,
      pendingReservations,
      uncertainExecutions,
      outcomes: outcomes.reduce((acc, item) => {
        acc[item.status] = (acc[item.status] || 0) + 1
        return acc
      }, {}),
    }
  }
}

function removeOwnedDirectory(dir, containingRoot, markerValues) {
  assertSafeExistingPath(containingRoot, dir, 'directory temporanea')
  const stat = fs.lstatSync(dir, {throwIfNoEntry: false})
  if (!stat) return
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    fail(ERROR_CODES.OWNERSHIP_MISMATCH, 'Directory temporanea sostituita da un collegamento.', {
      action: 'Non seguire link durante la pulizia.',
    })
  }
  const marker = readJsonFile(join(dir, '.cxo-owner.json'), 'owner directory temporanea')
  if (!marker || Object.entries(markerValues).some(([key, value]) => marker[key] !== value)) {
    fail(ERROR_CODES.OWNERSHIP_MISMATCH, 'Proprietà della directory temporanea non confermata.', {
      action: 'Non rimuovere contenuti senza marcatore coerente.',
    })
  }
  assertSafeExistingPath(containingRoot, dir, 'directory temporanea')
  fs.rmSync(dir, {recursive: true, force: false})
}

function sqliteNativePath(file) {
  if (!WIN) return file
  const absolute = resolve(file)
  if (absolute.length < 248) return absolute
  return absolute.startsWith('\\\\')
    ? `\\\\?\\UNC\\${absolute.slice(2)}`
    : `\\\\?\\${absolute}`
}

function runLocalProbeInside(workspacePath, prepared) {
  const proofDir = join(workspacePath, `proof-${randomUUID()}`)
  assertSafeExistingPath(dirname(workspacePath), workspacePath, 'area worker')
  if (!isInside(workspacePath, proofDir)) {
    fail(ERROR_CODES.PATH_UNSAFE, 'Area di prova fuori dal worker.', {action: 'Usare solo lo spazio assegnato.'})
  }
  fs.mkdirSync(proofDir)
  try {
    if (prepared.operation === 'read' || prepared.operation === 'write') {
      if (prepared.descriptor.kind === 'sqlite') {
        const sqlite = require('node:sqlite')
        const dbPath = join(proofDir, 'probe.sqlite')
        const database = new sqlite.DatabaseSync(sqliteNativePath(dbPath))
        try {
          database.exec('CREATE TABLE probe (value TEXT NOT NULL)')
          database.prepare('INSERT INTO probe (value) VALUES (?)').run('synthetic')
          const row = database.prepare('SELECT value FROM probe').get()
          if (row?.value !== 'synthetic') {
            throw new ResourceError(ERROR_CODES.TEST_ERROR, 'Verifica sintetica SQLite non riuscita.', {
              action: 'Trattare la prova come non valida.',
            })
          }
        } finally {
          database.close()
        }
        for (const suffix of ['', '-wal', '-shm', '-journal']) {
          try { fs.rmSync(dbPath + suffix, {force: true}) } catch {}
        }
        return
      }
      const file = join(proofDir, 'probe.txt')
      fs.writeFileSync(file, 'contenuto sintetico UX-06\n', {flag: 'wx'})
      const content = fs.readFileSync(file, 'utf8')
      if (content !== 'contenuto sintetico UX-06\n') {
        throw new ResourceError(ERROR_CODES.TEST_ERROR, 'Verifica sintetica di lettura e scrittura non riuscita.', {
          action: 'Trattare la prova come non valida.',
        })
      }
      fs.unlinkSync(file)
      return
    }
    if (prepared.descriptor.kind === 'symlink') {
      const target = join(proofDir, 'target.txt')
      const link = join(proofDir, 'link.txt')
      fs.writeFileSync(target, 'target sintetico\n', {flag: 'wx'})
      fs.symlinkSync(target, link, 'file')
      const stat = fs.lstatSync(link)
      if (!stat.isSymbolicLink()) {
        throw new ResourceError(ERROR_CODES.TEST_ERROR, 'Il collegamento sintetico non è stato creato.', {
          action: 'Trattare il supporto symlink come non verificato.',
        })
      }
      fs.unlinkSync(link)
      fs.unlinkSync(target)
      return
    }
    if (prepared.descriptor.kind === 'hardlink') {
      const source = join(proofDir, 'source.txt')
      const linked = join(proofDir, 'linked.txt')
      fs.writeFileSync(source, 'hardlink sintetico\n', {flag: 'wx'})
      fs.linkSync(source, linked)
      if (fs.readFileSync(linked, 'utf8') !== 'hardlink sintetico\n') {
        throw new ResourceError(ERROR_CODES.TEST_ERROR, 'Verifica hard link non riuscita.', {
          action: 'Trattare il supporto hard link come non verificato.',
        })
      }
      fs.unlinkSync(linked)
      fs.unlinkSync(source)
      return
    }
    fail(ERROR_CODES.PREREQUISITE_MISSING, 'Ramo non provato dal probe locale.', {
      action: 'Delegare la verifica al supervisore o saltare il ramo.',
    })
  } finally {
    const stat = fs.lstatSync(proofDir, {throwIfNoEntry: false})
    if (stat && stat.isDirectory() && !stat.isSymbolicLink()) {
      assertSafeExistingPath(workspacePath, proofDir, 'area di prova')
      fs.rmSync(proofDir, {recursive: true, force: true})
    }
  }
}

export async function probeResource(coordinator, request) {
  if (!(coordinator instanceof ResourceCoordinator)) {
    fail(ERROR_CODES.INVALID_INPUT, 'Coordinatore non valido.', {action: 'Passare un ResourceCoordinator.'})
  }
  const prepared = prepareRequest(request, coordinator.root)
  const submission = coordinator.submit(request)
  const kind = prepared.descriptor.kind
  if (['chromium', 'process', 'network'].includes(kind)) {
    return {
      ...submission,
      executed: false,
      probe: {
        performed: false,
        status: submission.state === 'available' ? 'unproven' : submission.state,
        reason: submission.state === 'available' ? 'CENTRAL_RUNTIME_REQUIRED' : submission.reason,
      },
    }
  }
  if (submission.state !== 'available') {
    return {
      ...submission,
      executed: false,
      probe: {performed: false, status: submission.state, reason: submission.reason},
    }
  }
  const handler = async context => {
    if (prepared.targetRoot === coordinator.root) {
      runLocalProbeInside(context.workspacePath, prepared)
      return
    }
    const secondary = new ResourceCoordinator({root: prepared.targetRoot, runId: coordinator.runId, now: coordinator.now})
    const secondarySpace = secondary.allocateWorkerSpace()
    try {
      runLocalProbeInside(secondarySpace.path, prepared)
    } finally {
      try { secondary.cleanupWorker(secondarySpace.workerId) } catch {}
      try { secondary.cleanupRun() } catch {}
    }
  }
  const result = await coordinator.execute({request, submission, handler})
  const status = result.status === 'passed' ? 'passed' : result.status
  return {
    ...submission,
    executed: !['pending_host', 'pending', 'running'].includes(result.status),
    result,
    probe: {
      performed: !['pending_host', 'pending', 'running'].includes(result.status),
      status,
      reason: result.reason || null,
      errorCode: result.errorCode || null,
      route: result.route,
    },
  }
}

export function serializeResourceError(error) {
  if (error instanceof ResourceError) return error.toJSON()
  return {
    code: ERROR_CODES.TEST_ERROR,
    message: 'Errore interno sanificato.',
    action: 'Ripetere la verifica in un ambiente sintetico.',
  }
}

export const __testing = Object.freeze({
  hash,
  canonicalJson,
  prepareRequest,
  classifyFailure,
  removeOwnedDirectory,
})
