// Motore dei piani multi-ticket del contratto v3 (ticket V3-06).
//
// Schema canonico: .orchestrator/plans/<planId>.json con schemaVersion 1,
// autonomyMode "full-until-blocked", useWorktrees auto|always|never e fasi
// con elenchi di ticket. Il contratto dei coordinatori di fase distingue
// phase-coordinator (multi-agente v2 con fork_turns="none" e profondità 2)
// da flat-fallback (profondità 1 con suggerimento di attivazione).
//
// Il modulo è puro: nessuna chiamata a modelli, nessun invio e nessuna
// scrittura implicita. Soltanto runPlanRunCli legge o scrive i file indicati
// esplicitamente dal chiamante (riuso da P/cli.mjs in V3-09).

import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { join, resolve } from 'node:path'
import {
  ROLES,
  defaultConfig,
  findProjectRoot,
  loadConfig,
  resolveCodexHome,
} from './config.mjs'
import {
  COMPLEXITIES,
  recommendCoordinatorRoute,
  recommendTicketRoute,
} from './routing.mjs'

export const PLAN_SCHEMA_VERSION = 1
export const PHASE_REPORT_SCHEMA_VERSION = 1

export const PLAN_AUTONOMY_MODES = Object.freeze(['full-until-blocked'])
export const PLAN_WORKTREE_MODES = Object.freeze(['auto', 'always', 'never'])
export const PLAN_DELEGATION_MODES = Object.freeze(['phase-coordinator', 'flat-fallback'])
export const PLAN_TICKET_STATES = Object.freeze([
  'pending', 'running', 'verified', 'completed', 'failed', 'blocked',
])
export const PLAN_SUCCESS_STATES = Object.freeze(['verified', 'completed'])
export const PLAN_PHASE_REPORT_STATUSES = Object.freeze([
  'completed', 'partial', 'blocked', 'failed',
])
// Un piano full-until-blocked si ferma soltanto su blocchi reali.
export const PLAN_REAL_BLOCK_CODES = Object.freeze([
  'stop', 'permission_denied', 'budget_exhausted', 'conflict',
])
export const PLAN_COORDINATOR_ROLES = Object.freeze(['root', 'phase-coordinator'])
export const DELEGATION_MAX_DEPTH = Object.freeze({
  'phase-coordinator': 2,
  'flat-fallback': 1,
})
// Suggerimento letterale per attivare la delega di fase sull'host.
export const PLAN_DELEGATION_HINT = 'node src/control.mjs subagents set <provider/modello> on'
export const PLAN_PLANS_DIR = '.orchestrator/plans'

export const PLAN_RUN_HELP = Object.freeze([
  'Uso: plan-run validate PLAN_ID | --file=PATH | --input=JSON [--compact]',
  '     plan-run import --format=json|markdown (--input=... | --file=PATH) [--plan-id=ID] [--autonomy=MODALITÀ] [--worktrees=auto|always|never] [--write] [--compact]',
  '     plan-run next PLAN_ID [--state=JSON | --state-file=PATH] [--capabilities=JSON] [--compact]',
  '     plan-run advance PLAN_ID (--report=JSON | --report-file=PATH) [--state=JSON | --state-file=PATH] [--capabilities=JSON] [--write-state] [--compact]',
  'Il piano canonico vive in .orchestrator/plans/<planId>.json; lo stato in .orchestrator/plans/<planId>.state.json.',
])

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/
const BLOCK_CODE_RE = /^[a-z][a-z0-9_]{0,63}$/
const LOGICAL_SEGMENT_RE = /^[A-Za-z0-9.][A-Za-z0-9._-]{0,79}$/

const PLAN_FIELDS = new Set([
  'schemaVersion', 'planId', 'title', 'autonomyMode', 'useWorktrees',
  'phases', 'tickets', 'parallelConflicts',
])
const PHASE_FIELDS = new Set(['phaseId', 'title', 'tickets'])
const TICKET_FIELDS = new Set([
  'ticketId', 'title', 'dependsOn', 'parallelGroup', 'files', 'outputs', 'phaseId',
  'role', 'complexity',
])
const STATE_FIELDS = new Set(['schemaVersion', 'planId', 'tickets', 'blocks'])
const REPORT_FIELDS = new Set([
  'schemaVersion', 'phaseId', 'status', 'delegationMode', 'tickets',
  'batchCommands', 'openBlocks', 'estimatedReportTokens', 'coordinator',
])
const REPORT_TICKET_FIELDS = new Set(['ticketId', 'status'])
const OPEN_BLOCK_FIELDS = new Set(['code', 'ticketId', 'detail'])
const COORDINATOR_FIELDS = new Set(['ref', 'role', 'depth', 'wroteGlobalRegister'])
const NEXT_OPTION_FIELDS = new Set(['capabilities', 'blocks', 'maxParallel', 'config', 'available'])
const CAPABILITY_FIELDS = new Set(['multiAgentV2', 'coordinatorCanSpawn'])

function fail(code, message, extras = {}) {
  const error = new Error(message)
  error.code = code
  Object.assign(error, extras)
  throw error
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function checkFields(value, allowed, label, code = 'PLAN_INVALID_FIELD') {
  if (!isPlainObject(value)) fail(code, `${label} non valido`)
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      fail('PLAN_UNKNOWN_FIELD', `Campo sconosciuto in ${label}: ${key}`,
        { action: 'Rimuovere il campo non previsto dal contratto del piano.' })
    }
  }
}

function normalizeId(value, key, label, { optional = false } = {}) {
  if (value === undefined || value === null) {
    if (optional) return null
    fail('PLAN_MISSING_FIELD', `${key} obbligatorio in ${label}`)
  }
  if (typeof value !== 'string' || !ID_RE.test(value)) {
    fail('PLAN_INVALID_FIELD', `${key} non valido in ${label}`)
  }
  return value
}

function normalizeText(value, key, label, { optional = false, max = 240 } = {}) {
  if (value === undefined || value === null) {
    if (optional) return null
    fail('PLAN_MISSING_FIELD', `${key} obbligatorio in ${label}`)
  }
  if (typeof value !== 'string' || value.length === 0 || value.length > max
      || /[\u0000-\u001f\u007f]/.test(value)) {
    fail('PLAN_INVALID_FIELD', `${key} non valido in ${label}`)
  }
  return value
}

function normalizeEnum(value, key, allowed, label, { optional = false, fallback = null } = {}) {
  if (value === undefined || value === null) {
    if (optional) return fallback
    fail('PLAN_MISSING_FIELD', `${key} obbligatorio in ${label}`)
  }
  if (!allowed.includes(value)) {
    fail('PLAN_INVALID_FIELD', `${key} non valido in ${label}: ${value}`)
  }
  return value
}

function normalizeStringList(value, key, label, { optional = false } = {}) {
  if (value === undefined || value === null) {
    if (optional) return []
    fail('PLAN_MISSING_FIELD', `${key} obbligatorio in ${label}`)
  }
  if (!Array.isArray(value)) fail('PLAN_INVALID_FIELD', `${key} non valido in ${label}`)
  const seen = new Set()
  return value.map(item => {
    const text = normalizeText(item, key, label)
    if (seen.has(text)) fail('PLAN_DUPLICATE_ID', `${key} duplicato in ${label}: ${text}`)
    seen.add(text)
    return text
  })
}

function normalizeLogicalFile(value, label) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 240
      || value.includes('\\') || value.includes(':') || value.startsWith('/')
      || value.endsWith('/') || /[\u0000-\u001f\u007f]/.test(value)) {
    fail('PLAN_INVALID_FIELD', `${label} non valido`)
  }
  const parts = value.split('/')
  if (parts.some(part => !LOGICAL_SEGMENT_RE.test(part) || part === '.' || part === '..')) {
    fail('PLAN_INVALID_FIELD', `${label} deve essere relativo e senza traversal`)
  }
  return parts.join('/')
}

function normalizeBlockCode(value, label) {
  if (typeof value !== 'string' || !BLOCK_CODE_RE.test(value)) {
    fail('PLAN_INVALID_FIELD', `${label} non valido`)
  }
  return value
}

// ---------------------------------------------------------------------------
// Schema del piano
// ---------------------------------------------------------------------------

function normalizeTicket(value, label) {
  checkFields(value, TICKET_FIELDS, label)
  const files = normalizeStringList(value.files, 'files', label, { optional: true })
    .map(file => normalizeLogicalFile(file, `${label} (file)`))
  const role = normalizeEnum(value.role, 'role', ROLES, label, { optional: true, fallback: null })
  const complexity = normalizeEnum(value.complexity, 'complexity', COMPLEXITIES, label, { optional: true, fallback: null })
  return {
    ticketId: normalizeId(value.ticketId, 'ticketId', label),
    title: normalizeText(value.title, 'title', label, { optional: true }),
    dependsOn: normalizeStringList(value.dependsOn, 'dependsOn', label, { optional: true })
      .map(dep => normalizeId(dep, 'dependsOn', label)),
    parallelGroup: normalizeText(value.parallelGroup, 'parallelGroup', label, { optional: true }),
    files,
    outputs: normalizeStringList(value.outputs, 'outputs', label, { optional: true }),
    phaseId: normalizeId(value.phaseId, 'phaseId', label, { optional: true }),
    ...(role !== null ? { role } : {}),
    ...(complexity !== null ? { complexity } : {}),
  }
}

function normalizePhase(value, label) {
  checkFields(value, PHASE_FIELDS, label)
  const phaseId = normalizeId(value.phaseId, 'phaseId', label)
  if (!Array.isArray(value.tickets) || value.tickets.length === 0) {
    fail('PLAN_INVALID_FIELD', `${label} deve contenere almeno un ticket`)
  }
  const tickets = value.tickets.map((ticket, index) =>
    normalizeTicket(ticket, `${label} ticket ${index + 1}`))
  for (const ticket of tickets) {
    if (ticket.phaseId !== null && ticket.phaseId !== phaseId) {
      fail('PLAN_INVALID_FIELD', `Fase incoerente per il ticket ${ticket.ticketId}`)
    }
    ticket.phaseId = phaseId
  }
  return {
    phaseId,
    title: normalizeText(value.title, 'title', label, { optional: true }),
    tickets,
  }
}

function detectCycle(byId) {
  const WHITE = 0
  const GRAY = 1
  const BLACK = 2
  const color = new Map()
  const stack = []
  let cycle = null
  const visit = (id) => {
    color.set(id, GRAY)
    stack.push(id)
    for (const dep of byId.get(id).dependsOn) {
      if (color.get(dep) === GRAY) {
        cycle = [...stack.slice(stack.indexOf(dep)), dep]
        return true
      }
      if ((color.get(dep) ?? WHITE) === WHITE && visit(dep)) return true
    }
    stack.pop()
    color.set(id, BLACK)
    return false
  }
  for (const id of byId.keys()) {
    if ((color.get(id) ?? WHITE) === WHITE && visit(id)) return cycle
  }
  return null
}

function parallelConflictsOf(phases) {
  const conflicts = []
  for (const phase of phases) {
    const groups = new Map()
    for (const ticket of phase.tickets) {
      if (ticket.parallelGroup === null) continue
      const list = groups.get(ticket.parallelGroup) ?? []
      list.push(ticket)
      groups.set(ticket.parallelGroup, list)
    }
    for (const [parallelGroup, tickets] of groups) {
      if (tickets.length < 2) continue
      const shared = new Set()
      for (let i = 0; i < tickets.length; i++) {
        for (let j = i + 1; j < tickets.length; j++) {
          for (const file of tickets[i].files) {
            if (tickets[j].files.includes(file)) shared.add(file)
          }
        }
      }
      if (shared.size) {
        conflicts.push({
          phaseId: phase.phaseId,
          parallelGroup,
          ticketIds: tickets.map(ticket => ticket.ticketId),
          files: [...shared].sort(),
        })
      }
    }
  }
  return conflicts
}

// Valida lo schema, verifica il DAG (cicli e dipendenze sconosciute) e
// segnala le sovrapposizioni di file nello stesso gruppo parallelo:
// la sovrapposizione non è un errore, impone la serializzazione.
export function validatePlan(plan) {
  checkFields(plan, PLAN_FIELDS, 'piano')
  const schemaVersion = plan.schemaVersion
  if (schemaVersion !== PLAN_SCHEMA_VERSION) {
    fail('PLAN_UNSUPPORTED_SCHEMA', 'Versione schema del piano non supportata')
  }
  const planId = normalizeId(plan.planId, 'planId', 'piano')
  const autonomyMode = normalizeEnum(plan.autonomyMode, 'autonomyMode',
    PLAN_AUTONOMY_MODES, 'piano')
  const useWorktrees = normalizeEnum(plan.useWorktrees, 'useWorktrees',
    PLAN_WORKTREE_MODES, 'piano')
  const title = normalizeText(plan.title, 'title', 'piano', { optional: true })
  if (!Array.isArray(plan.phases) || plan.phases.length === 0) {
    fail('PLAN_INVALID_FIELD', 'Il piano deve contenere almeno una fase')
  }
  const phases = plan.phases.map((phase, index) =>
    normalizePhase(phase, `piano fase ${index + 1}`))
  const phaseIds = new Set()
  for (const phase of phases) {
    if (phaseIds.has(phase.phaseId)) {
      fail('PLAN_DUPLICATE_ID', `Fase duplicata nel piano: ${phase.phaseId}`)
    }
    phaseIds.add(phase.phaseId)
  }
  const tickets = phases.flatMap(phase => phase.tickets)
  const byId = new Map()
  for (const ticket of tickets) {
    if (byId.has(ticket.ticketId)) {
      fail('PLAN_DUPLICATE_ID', `Ticket duplicato nel piano: ${ticket.ticketId}`)
    }
    byId.set(ticket.ticketId, ticket)
  }
  for (const ticket of tickets) {
    for (const dep of ticket.dependsOn) {
      if (!byId.has(dep)) {
        fail('PLAN_UNKNOWN_DEPENDENCY',
          `Dipendenze sconosciute per il ticket ${ticket.ticketId}: ${dep}`,
          { ticketId: ticket.ticketId, dependency: dep })
      }
    }
  }
  const cycle = detectCycle(byId)
  if (cycle) {
    fail('PLAN_CYCLE', `Dipendenza circolare nel piano: ${cycle.join(' → ')}`, { cycle })
  }
  return {
    schemaVersion: PLAN_SCHEMA_VERSION,
    planId,
    title,
    autonomyMode,
    useWorktrees,
    phases,
    tickets,
    parallelConflicts: parallelConflictsOf(phases),
  }
}

// ---------------------------------------------------------------------------
// Import: JSON canonico oppure tabelle Markdown strutturate
// ---------------------------------------------------------------------------

const MARKDOWN_COLUMNS = new Map([
  ['id', 'ticketId'],
  ['ticket', 'ticketId'],
  ['ticket id', 'ticketId'],
  ['fase', 'phase'],
  ['phase', 'phase'],
  ['dipende da', 'dependsOn'],
  ['dipendenza', 'dependsOn'],
  ['dipendenze', 'dependsOn'],
  ['depends on', 'dependsOn'],
  ['depends', 'dependsOn'],
  ['gruppo parallelo', 'parallelGroup'],
  ['parallel group', 'parallelGroup'],
  ['proprieta esclusiva file', 'files'],
  ['proprieta esclusiva', 'files'],
  ['file', 'files'],
  ['files', 'files'],
  ['prove di uscita', 'outputs'],
  ['exit criteria', 'outputs'],
  ['outputs', 'outputs'],
  ['titolo', 'title'],
  ['title', 'title'],
  ['ruolo', 'role'],
  ['role', 'role'],
  ['complessita', 'complexity'],
  ['complexity', 'complexity'],
])

function parseJsonText(text, label) {
  try {
    return JSON.parse(String(text).replace(/^\uFEFF/, ''))
  } catch {
    fail('PLAN_IMPORT_INVALID', `${label}: JSON non valido`)
  }
}

function normalizeHeader(value) {
  return String(value)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[`*]/g, '')
    .replace(/[/|.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function cleanCell(value) {
  const text = String(value ?? '').replace(/`/g, '').replace(/\*\*/g, '').trim()
  if (/^(?:—|–|-|n\/d|n\.d\.|none|null)$/i.test(text)) return ''
  return text
}

function splitCellList(value, { commas = true } = {}) {
  const cleaned = cleanCell(value)
  if (!cleaned) return []
  return cleaned.split(/<br\s*\/?>/i)
    .flatMap(part => (commas ? part.split(/[;,]/) : part.split(/;/)))
    .map(cleanCell)
    .filter(Boolean)
}

function isTableRow(line) {
  return line.trim().startsWith('|')
}

function splitTableRow(line) {
  let text = line.trim()
  if (text.endsWith('|')) text = text.slice(0, -1)
  if (text.startsWith('|')) text = text.slice(1)
  return text.split('|').map(cell => cell.trim())
}

function isSeparatorRow(cells) {
  return cells.length > 0 && cells.every(cell => /^:?-{3,}:?$/.test(cell.replace(/\s/g, '')))
}

function scanMarkdownTables(lines) {
  const tables = []
  let heading = null
  let index = 0
  while (index < lines.length) {
    const line = lines[index]
    const headingMatch = /^\s{0,3}#{1,6}\s+(.+?)\s*$/.exec(line)
    if (headingMatch) {
      heading = headingMatch[1].trim()
      index++
      continue
    }
    if (!isTableRow(line)) {
      index++
      continue
    }
    const block = []
    while (index < lines.length && isTableRow(lines[index])) {
      block.push(lines[index])
      index++
    }
    const rows = block.map(splitTableRow)
    if (rows.length >= 2 && isSeparatorRow(rows[1])) {
      tables.push({ heading, header: rows[0], rows: rows.slice(2) })
    }
    heading = null
  }
  return tables
}

function slugPhaseToken(text) {
  let value = String(text ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/^(?:fase|phase)\b[\s:.·\-–—]*/i, '')
    .trim()
  value = value.replace(/[^A-Za-z0-9_.:-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_.]+|[-_.]+$/g, '')
  if (!value || !ID_RE.test(value)) return null
  return value
}

function buildPlanFromMarkdown(text, options = {}) {
  const lines = String(text).split(/\r?\n/)
  const tables = scanMarkdownTables(lines)
  if (tables.length === 0) {
    fail('PLAN_IMPORT_INVALID', 'Nessuna tabella Markdown trovata nel piano')
  }
  const phases = []
  const phaseIndex = new Map()
  const addTicket = (phaseId, ticket) => {
    let phase = phaseIndex.get(phaseId)
    if (!phase) {
      phase = { phaseId, title: null, tickets: [] }
      phaseIndex.set(phaseId, phase)
      phases.push(phase)
    }
    phase.tickets.push(ticket)
  }
  tables.forEach((table, tableNumber) => {
    const columns = new Map()
    table.header.forEach((header, columnIndex) => {
      const key = MARKDOWN_COLUMNS.get(normalizeHeader(header))
      if (key !== undefined && !columns.has(key)) columns.set(key, columnIndex)
    })
    if (!columns.has('ticketId')) {
      fail('PLAN_IMPORT_INVALID', `Tabella ${tableNumber + 1}: colonna ID mancante`)
    }
    const cellOf = (row, key) => columns.has(key) ? row[columns.get(key)] ?? '' : ''
    const headingToken = table.heading && /(?:^|\s)(?:fase|phase)\b/i.test(table.heading)
      ? slugPhaseToken(table.heading)
      : null
    for (const row of table.rows) {
      const ticketId = cleanCell(cellOf(row, 'ticketId'))
      if (!ticketId) {
        if (row.every(cell => cleanCell(cell) === '')) continue
        fail('PLAN_IMPORT_INVALID', `Tabella ${tableNumber + 1}: riga senza ID`)
      }
      const phaseCell = cleanCell(cellOf(row, 'phase'))
      const phaseId = (phaseCell ? slugPhaseToken(phaseCell) : null)
        ?? headingToken
        ?? `phase_${tableNumber + 1}`
      const roleRaw = cleanCell(cellOf(row, 'role')).toLowerCase()
      const complexityRaw = cleanCell(cellOf(row, 'complexity')).toLowerCase()
      addTicket(phaseId, {
        ticketId,
        title: cleanCell(cellOf(row, 'title')) || null,
        dependsOn: splitCellList(cellOf(row, 'dependsOn')),
        parallelGroup: cleanCell(cellOf(row, 'parallelGroup')) || null,
        files: splitCellList(cellOf(row, 'files')),
        outputs: splitCellList(cellOf(row, 'outputs'), { commas: false }),
        ...(roleRaw ? { role: roleRaw } : {}),
        ...(complexityRaw ? { complexity: complexityRaw } : {}),
      })
    }
  })
  const planIdMatch = /^\s*planId\s*[:=]\s*([A-Za-z0-9][A-Za-z0-9_.:-]*)\s*$/im.exec(text)
  return {
    schemaVersion: PLAN_SCHEMA_VERSION,
    planId: options.planId ?? (planIdMatch ? planIdMatch[1] : 'plan_markdown'),
    title: options.title ?? null,
    autonomyMode: options.autonomyMode ?? 'full-until-blocked',
    useWorktrees: options.useWorktrees ?? 'auto',
    phases,
  }
}

// Importa un piano JSON canonico (oggetto o testo) oppure una serie di
// tabelle Markdown con colonne ID, Fase, Dipende da, Gruppo parallelo,
// Proprietà esclusiva/File e Prove di uscita.
export function importPlan(input, options = {}) {
  checkFields(options,
    new Set(['format', 'planId', 'autonomyMode', 'useWorktrees', 'title']),
    'opzioni di import')
  const format = options.format ?? 'json'
  if (format === 'json') {
    const value = typeof input === 'string' ? parseJsonText(input, 'piano') : input
    return validatePlan(value)
  }
  if (format === 'markdown') {
    if (typeof input !== 'string') {
      fail('PLAN_IMPORT_INVALID', 'Per il formato markdown serve il testo delle tabelle')
    }
    return validatePlan(buildPlanFromMarkdown(input, options))
  }
  fail('PLAN_IMPORT_FORMAT', `Formato di import non supportato: ${format}`)
}

// ---------------------------------------------------------------------------
// Deleghe di fase
// ---------------------------------------------------------------------------

function normalizeCapabilities(value) {
  if (value === undefined || value === null) {
    return { multiAgentV2: false, coordinatorCanSpawn: false }
  }
  checkFields(value, CAPABILITY_FIELDS, 'capacità host')
  const multiAgentV2 = value.multiAgentV2 ?? false
  const coordinatorCanSpawn = value.coordinatorCanSpawn ?? false
  if (typeof multiAgentV2 !== 'boolean' || typeof coordinatorCanSpawn !== 'boolean') {
    fail('PLAN_INVALID_FIELD', 'Le capacità host devono essere booleane')
  }
  return { multiAgentV2, coordinatorCanSpawn }
}

// Sceglie fra coordinatori di fase (multi-agente v2) e fallback piatto.
export function detectDelegationMode({ multiAgentV2 = false, coordinatorCanSpawn = false } = {}) {
  if (multiAgentV2 !== false && multiAgentV2 !== true) {
    fail('PLAN_INVALID_FIELD', 'multiAgentV2 deve essere booleano')
  }
  if (coordinatorCanSpawn !== false && coordinatorCanSpawn !== true) {
    fail('PLAN_INVALID_FIELD', 'coordinatorCanSpawn deve essere booleano')
  }
  if (multiAgentV2 && coordinatorCanSpawn) {
    return { delegationMode: 'phase-coordinator', maxDepth: 2, forkTurns: 'none' }
  }
  return {
    delegationMode: 'flat-fallback',
    maxDepth: 1,
    reason: multiAgentV2 ? 'coordinator_spawn_disabled' : 'multi_agent_v2_disabled',
    hint: PLAN_DELEGATION_HINT,
  }
}

// ---------------------------------------------------------------------------
// Rapporti di fase
// ---------------------------------------------------------------------------

function reportInvalid(message, extras = {}) {
  return { ok: false, code: 'phase_report_invalid', message, ...extras }
}

function normalizeReportTicket(value, index) {
  if (!isPlainObject(value)) return reportInvalid(`Rapporto: ticket ${index + 1} non valido`)
  for (const key of Object.keys(value)) {
    if (!REPORT_TICKET_FIELDS.has(key)) {
      return reportInvalid(`Rapporto: campo sconosciuto nel ticket ${index + 1}: ${key}`)
    }
  }
  if (typeof value.ticketId !== 'string' || !ID_RE.test(value.ticketId)) {
    return reportInvalid(`Rapporto: ticketId non valido al ticket ${index + 1}`)
  }
  if (!PLAN_TICKET_STATES.includes(value.status)) {
    return reportInvalid(`Rapporto: stato non valido per il ticket ${value.ticketId}`)
  }
  return { ticketId: value.ticketId, status: value.status }
}

function normalizeOpenBlock(value, index) {
  if (!isPlainObject(value)) return reportInvalid(`Rapporto: blocco ${index + 1} non valido`)
  for (const key of Object.keys(value)) {
    if (!OPEN_BLOCK_FIELDS.has(key)) {
      return reportInvalid(`Rapporto: campo sconosciuto nel blocco ${index + 1}: ${key}`)
    }
  }
  if (typeof value.code !== 'string' || !BLOCK_CODE_RE.test(value.code)) {
    return reportInvalid(`Rapporto: codice di blocco non valido al blocco ${index + 1}`)
  }
  let ticketId = null
  if (value.ticketId !== undefined && value.ticketId !== null) {
    if (typeof value.ticketId !== 'string' || !ID_RE.test(value.ticketId)) {
      return reportInvalid(`Rapporto: ticketId non valido nel blocco ${index + 1}`)
    }
    ticketId = value.ticketId
  }
  let detail = null
  if (value.detail !== undefined && value.detail !== null) {
    if (typeof value.detail !== 'string' || value.detail.length === 0 || value.detail.length > 240
        || /[\u0000-\u001f\u007f]/.test(value.detail)) {
      return reportInvalid(`Rapporto: dettaglio non valido nel blocco ${index + 1}`)
    }
    detail = value.detail
  }
  return { code: value.code, ticketId, detail }
}

function normalizeCoordinator(value, delegationMode) {
  if (!isPlainObject(value)) return reportInvalid('Rapporto: coordinator non valido')
  for (const key of Object.keys(value)) {
    if (!COORDINATOR_FIELDS.has(key)) {
      return reportInvalid(`Rapporto: campo sconosciuto in coordinator: ${key}`)
    }
  }
  if (typeof value.ref !== 'string' || !ID_RE.test(value.ref)) {
    return reportInvalid('Rapporto: ref non valido in coordinator')
  }
  if (!PLAN_COORDINATOR_ROLES.includes(value.role)) {
    return reportInvalid('Rapporto: ruolo di coordinator non valido')
  }
  if (!Number.isSafeInteger(value.depth) || value.depth < 0 || value.depth > 8) {
    return reportInvalid('Rapporto: profondità di coordinator non valida')
  }
  if (typeof value.wroteGlobalRegister !== 'boolean') {
    return reportInvalid('Rapporto: wroteGlobalRegister deve essere booleano')
  }
  if (value.wroteGlobalRegister) {
    return {
      ok: false,
      code: 'coordinator_global_write',
      message: 'Solo Root aggiorna lo stato globale: il coordinatore di fase non deve scrivere il registro.',
      coordinator: { ref: value.ref, role: value.role, depth: value.depth },
    }
  }
  const expectedRole = delegationMode === 'phase-coordinator' ? 'phase-coordinator' : 'root'
  if (value.role !== expectedRole) {
    return reportInvalid(`Rapporto: con ${delegationMode} il rapporto spetta a ${expectedRole}`)
  }
  const maxDepth = DELEGATION_MAX_DEPTH[delegationMode]
  if (value.depth > maxDepth) {
    return {
      ok: false,
      code: 'delegation_depth_exceeded',
      message: `Profondità di delega ${value.depth} oltre il limite ${maxDepth}.`,
      delegationMode,
      depth: value.depth,
      maxDepth,
    }
  }
  return { ref: value.ref, role: value.role, depth: value.depth, wroteGlobalRegister: false }
}

// Valida phase-report.json. Non invoca alcun LLM e non lancia: ogni esito è
// un risultato strutturato con codice. Un rapporto oltre maxReportTokens è
// respinto con report_too_long prima di ogni valutazione di merito.
export function validatePhaseReport(report, options = {}) {
  checkFields(options, new Set(['maxReportTokens']), 'opzioni del rapporto di fase')
  const maxReportTokens = options.maxReportTokens ?? 600
  if (!Number.isSafeInteger(maxReportTokens) || maxReportTokens < 100 || maxReportTokens > 4000) {
    fail('PLAN_INVALID_FIELD', 'maxReportTokens non valido')
  }
  if (!isPlainObject(report)) return reportInvalid('Il rapporto di fase deve essere un oggetto JSON')
  for (const key of Object.keys(report)) {
    if (!REPORT_FIELDS.has(key)) {
      return reportInvalid(`Campo sconosciuto nel rapporto di fase: ${key}`)
    }
  }
  for (const key of ['schemaVersion', 'phaseId', 'status', 'delegationMode',
    'tickets', 'batchCommands', 'openBlocks', 'estimatedReportTokens']) {
    if (!Object.hasOwn(report, key)) return reportInvalid(`Campo obbligatorio mancante: ${key}`)
  }
  if (report.schemaVersion !== PHASE_REPORT_SCHEMA_VERSION) {
    return reportInvalid('Versione schema del rapporto non supportata')
  }
  if (typeof report.phaseId !== 'string' || !ID_RE.test(report.phaseId)) {
    return reportInvalid('phaseId non valido nel rapporto')
  }
  if (!PLAN_PHASE_REPORT_STATUSES.includes(report.status)) {
    return reportInvalid('status non valido nel rapporto')
  }
  if (!PLAN_DELEGATION_MODES.includes(report.delegationMode)) {
    return reportInvalid('delegationMode non valido nel rapporto')
  }
  if (!Number.isSafeInteger(report.estimatedReportTokens) || report.estimatedReportTokens < 0) {
    return reportInvalid('estimatedReportTokens non valido nel rapporto')
  }
  if (report.estimatedReportTokens > maxReportTokens) {
    return {
      ok: false,
      code: 'report_too_long',
      message: `Rapporto oltre il limite: ${report.estimatedReportTokens} token stimati su ${maxReportTokens}.`,
      estimatedReportTokens: report.estimatedReportTokens,
      maxReportTokens,
    }
  }
  if (!Array.isArray(report.tickets)) return reportInvalid('tickets non valido nel rapporto')
  const tickets = []
  const ticketIds = new Set()
  for (let index = 0; index < report.tickets.length; index++) {
    const normalized = normalizeReportTicket(report.tickets[index], index)
    if (normalized.ok === false) return normalized
    if (ticketIds.has(normalized.ticketId)) {
      return reportInvalid(`Ticket duplicato nel rapporto: ${normalized.ticketId}`)
    }
    ticketIds.add(normalized.ticketId)
    tickets.push(normalized)
  }
  if (!Array.isArray(report.batchCommands)) {
    return reportInvalid('batchCommands non valido nel rapporto')
  }
  const batchCommands = []
  for (const command of report.batchCommands) {
    if (typeof command !== 'string' || command.length === 0 || command.length > 240
        || /[\u0000-\u001f\u007f]/.test(command)) {
      return reportInvalid('Comando di lotto non valido nel rapporto')
    }
    batchCommands.push(command)
  }
  if (!Array.isArray(report.openBlocks)) return reportInvalid('openBlocks non valido nel rapporto')
  const openBlocks = []
  for (let index = 0; index < report.openBlocks.length; index++) {
    const normalized = normalizeOpenBlock(report.openBlocks[index], index)
    if (normalized.ok === false) return normalized
    openBlocks.push(normalized)
  }
  let coordinator = null
  if (report.coordinator !== undefined && report.coordinator !== null) {
    const normalized = normalizeCoordinator(report.coordinator, report.delegationMode)
    if (normalized.ok === false) return normalized
    coordinator = normalized
  } else if (report.delegationMode === 'phase-coordinator') {
    return reportInvalid('Un rapporto di fase richiede il blocco coordinator')
  }
  const allSuccessful = tickets.length > 0
    && tickets.every(ticket => PLAN_SUCCESS_STATES.includes(ticket.status))
  if (report.status === 'completed') {
    if (openBlocks.length > 0 || !allSuccessful) {
      return reportInvalid('Un rapporto completato non ammette blocchi e richiede ticket verificati')
    }
  }
  if (['completed', 'partial'].includes(report.status) && tickets.length === 0) {
    return reportInvalid('Un rapporto completato o parziale deve elencare i ticket della fase')
  }
  if (report.status === 'blocked' && openBlocks.length === 0) {
    return reportInvalid('Un rapporto bloccato deve dichiarare almeno un blocco aperto')
  }
  return {
    ok: true,
    report: {
      schemaVersion: PHASE_REPORT_SCHEMA_VERSION,
      phaseId: report.phaseId,
      status: report.status,
      delegationMode: report.delegationMode,
      tickets,
      batchCommands,
      openBlocks,
      estimatedReportTokens: report.estimatedReportTokens,
      coordinator,
    },
  }
}

// ---------------------------------------------------------------------------
// Stato di esecuzione e ondate
// ---------------------------------------------------------------------------

function normalizeBlock(value, label, plan) {
  checkFields(value, new Set(['code', 'ticketId']), label)
  const code = normalizeBlockCode(value.code, `${label} (codice)`)
  const ticketId = normalizeId(value.ticketId, 'ticketId', label, { optional: true })
  if (ticketId !== null && !plan.tickets.some(ticket => ticket.ticketId === ticketId)) {
    fail('PLAN_STATE_INVALID', `Blocco per un ticket sconosciuto: ${ticketId}`)
  }
  return { code, ticketId }
}

function normalizeBlocks(value, plan, label) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) fail('PLAN_STATE_INVALID', `${label} non valido`)
  return value.map((block, index) => normalizeBlock(block, `${label} ${index + 1}`, plan))
}

function dedupeBlocks(blocks) {
  const seen = new Set()
  const result = []
  for (const block of blocks) {
    const key = `${block.code}|${block.ticketId ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push(block)
  }
  return result
}

// Normalizza lo stato corrente di un piano: le chiavi mancanti partono da
// "pending" e i blocchi ammessi sono quelli del contratto.
export function normalizePlanState(state, plan) {
  const normalizedPlan = validatePlan(plan)
  checkFields(state, STATE_FIELDS, 'stato del piano', 'PLAN_STATE_INVALID')
  if (state.schemaVersion !== undefined && state.schemaVersion !== PLAN_SCHEMA_VERSION) {
    fail('PLAN_STATE_INVALID', 'Versione schema dello stato non supportata')
  }
  if (state.planId !== normalizedPlan.planId) {
    fail('PLAN_STATE_MISMATCH', 'Stato riferito a un altro piano')
  }
  if (state.tickets !== undefined && state.tickets !== null && !isPlainObject(state.tickets)) {
    fail('PLAN_STATE_INVALID', 'tickets non valido nello stato')
  }
  const given = state.tickets ?? {}
  for (const key of Object.keys(given)) {
    if (!normalizedPlan.tickets.some(ticket => ticket.ticketId === key)) {
      fail('PLAN_STATE_INVALID', `Ticket sconosciuto nello stato: ${key}`)
    }
  }
  const tickets = {}
  for (const ticket of normalizedPlan.tickets) {
    const status = given[ticket.ticketId] ?? 'pending'
    if (!PLAN_TICKET_STATES.includes(status)) {
      fail('PLAN_STATE_INVALID', `Stato non valido per il ticket ${ticket.ticketId}`)
    }
    tickets[ticket.ticketId] = status
  }
  return {
    schemaVersion: PLAN_SCHEMA_VERSION,
    planId: normalizedPlan.planId,
    tickets,
    blocks: dedupeBlocks(normalizeBlocks(state.blocks, normalizedPlan, 'blocchi dello stato')),
  }
}

// Stato iniziale: ogni ticket in attesa, nessun blocco.
export function createPlanState(plan) {
  const normalizedPlan = validatePlan(plan)
  return normalizePlanState({
    schemaVersion: PLAN_SCHEMA_VERSION,
    planId: normalizedPlan.planId,
    tickets: {},
    blocks: [],
  }, normalizedPlan)
}

function checkNextOptions(options) {
  checkFields(options, NEXT_OPTION_FIELDS, 'opzioni dell’ondata')
  if (options.maxParallel !== undefined && options.maxParallel !== null
      && (!Number.isSafeInteger(options.maxParallel) || options.maxParallel < 1)) {
    fail('PLAN_INVALID_FIELD', 'maxParallel non valido')
  }
  return { maxParallel: options.maxParallel ?? null }
}

function waveBase(plan, delegation, extras = {}) {
  return {
    planId: plan.planId,
    autonomyMode: plan.autonomyMode,
    delegation,
    wave: [],
    deferred: [],
    requiresApproval: false,
    ...extras,
  }
}

// Prossima ondata eseguibile: tutti i ticket pending con dipendenze
// verified/completed. Con full-until-blocked non si chiedono conferme
// intermedie; ci si ferma soltanto su blocchi reali (stop, permesso negato,
// budget esaurito, conflitto) o su un blocco definitivo delle dipendenze.
export function nextWave(plan, state, options = {}) {
  const normalizedPlan = validatePlan(plan)
  const current = normalizePlanState(state, normalizedPlan)
  const { maxParallel } = checkNextOptions(options)
  const capabilities = normalizeCapabilities(options.capabilities)
  const routeConfig = options.config ?? defaultConfig()
  const delegationBase = detectDelegationMode(capabilities)
  const delegation = delegationBase.delegationMode === 'phase-coordinator'
    ? {
        ...delegationBase,
        recommendedRoute: recommendCoordinatorRoute(routeConfig, { available: options.available }),
      }
    : delegationBase
  const blocks = dedupeBlocks([
    ...current.blocks,
    ...normalizeBlocks(options.blocks, normalizedPlan, 'blocchi dell’ondata'),
  ])
  const realBlocks = blocks.filter(block => PLAN_REAL_BLOCK_CODES.includes(block.code))
  if (realBlocks.length > 0) {
    return {
      ok: false,
      code: 'plan_blocked',
      stopReason: realBlocks[0].code,
      blocks: realBlocks,
      ...waveBase(normalizedPlan, delegation, { complete: false }),
    }
  }
  const statusOf = ticket => current.tickets[ticket.ticketId]
  const pending = normalizedPlan.tickets.filter(ticket => statusOf(ticket) === 'pending')
  const running = normalizedPlan.tickets.filter(ticket => statusOf(ticket) === 'running')
  const unsuccessful = normalizedPlan.tickets
    .filter(ticket => ['failed', 'blocked'].includes(statusOf(ticket)))
    .map(ticket => ticket.ticketId)
  if (pending.length === 0) {
    return {
      ok: true,
      complete: running.length === 0,
      waiting: running.length > 0,
      unsuccessful,
      remainingPending: 0,
      ...waveBase(normalizedPlan, delegation),
    }
  }
  const executable = pending.filter(ticket =>
    ticket.dependsOn.every(dep => PLAN_SUCCESS_STATES.includes(current.tickets[dep])))
  const selected = []
  const deferred = []
  const groupSelections = new Map()
  for (const ticket of executable) {
    if (maxParallel !== null && selected.length >= maxParallel) {
      deferred.push({ ticketId: ticket.ticketId, reason: 'wave_limit' })
      continue
    }
    if (ticket.parallelGroup === null) {
      selected.push(ticket)
      continue
    }
    const key = `${ticket.phaseId}|${ticket.parallelGroup}`
    const selections = groupSelections.get(key) ?? []
    const overlaps = selections.filter(selection =>
      selection.files.some(file => ticket.files.includes(file)))
    if (overlaps.length > 0) {
      const shared = [...new Set(overlaps
        .flatMap(selection => selection.files.filter(file => ticket.files.includes(file))))]
      deferred.push({
        ticketId: ticket.ticketId,
        reason: 'file_overlap',
        files: shared.sort(),
        overlapWith: overlaps.map(selection => selection.ticketId),
      })
      continue
    }
    selections.push({ ticketId: ticket.ticketId, files: ticket.files })
    groupSelections.set(key, selections)
    selected.push(ticket)
  }
  if (selected.length === 0) {
    const blockedTickets = pending.map(ticket => ({
      ticketId: ticket.ticketId,
      blockedBy: ticket.dependsOn.filter(dep => ['failed', 'blocked'].includes(current.tickets[dep])),
    })).filter(entry => entry.blockedBy.length > 0)
    if (blockedTickets.length > 0) {
      return {
        ok: false,
        code: 'plan_deadlock',
        blockedTickets,
        running: running.map(ticket => ticket.ticketId),
        ...waveBase(normalizedPlan, delegation, { deferred }),
      }
    }
    return {
      ok: true,
      complete: false,
      waiting: true,
      running: running.map(ticket => ticket.ticketId),
      remainingPending: pending.length,
      ...waveBase(normalizedPlan, delegation, { deferred }),
    }
  }
  const createWorktrees = normalizedPlan.useWorktrees === 'always'
    ? true
    : normalizedPlan.useWorktrees === 'never'
      ? false
      : selected.length > 1
  const phaseById = new Map(normalizedPlan.phases.map(phase => [phase.phaseId, phase]))
  const wave = selected.map(ticket => {
    const phase = phaseById.get(ticket.phaseId) ?? null
    const recommendedRoute = recommendTicketRoute(routeConfig, ticket, phase, {
      available: options.available,
    })
    return {
      ticketId: ticket.ticketId,
      phaseId: ticket.phaseId,
      title: ticket.title,
      role: recommendedRoute.role,
      complexity: recommendedRoute.complexity,
      parallelGroup: ticket.parallelGroup,
      files: [...ticket.files],
      delegateTo: delegation.delegationMode,
      worktree: createWorktrees,
      recommendedRoute,
    }
  })
  return {
    ok: true,
    complete: false,
    waiting: false,
    unsuccessful,
    useWorktrees: normalizedPlan.useWorktrees,
    createWorktrees,
    remainingPending: pending.length - selected.length,
    parallelConflicts: normalizedPlan.parallelConflicts,
    ...waveBase(normalizedPlan, delegation, { wave, deferred }),
  }
}

// Applica in blocco gli esiti di una fase (dopo la validazione del rapporto)
// e calcola la prossima ondata, sbloccando la fase successiva. Lo stato
// aggiornato è restituito al chiamante: nessuna scrittura implicita.
export function advancePlan(plan, state, phaseReport, options = {}) {
  const normalizedPlan = validatePlan(plan)
  const current = normalizePlanState(state, normalizedPlan)
  checkFields(options, new Set(['maxReportTokens', ...NEXT_OPTION_FIELDS]),
    'opzioni di avanzamento')
  const { maxReportTokens, ...waveOptions } = options
  checkNextOptions(waveOptions)
  const validation = validatePhaseReport(phaseReport,
    maxReportTokens === undefined ? {} : { maxReportTokens })
  if (validation.ok !== true) {
    return { ...validation, ok: false, planId: normalizedPlan.planId }
  }
  const report = validation.report
  const phase = normalizedPlan.phases.find(item => item.phaseId === report.phaseId)
  if (!phase) {
    return {
      ok: false,
      code: 'unknown_phase',
      message: `Fase sconosciuta nel piano ${normalizedPlan.planId}: ${report.phaseId}`,
      planId: normalizedPlan.planId,
      phaseId: report.phaseId,
    }
  }
  const phaseTicketIds = new Set(phase.tickets.map(ticket => ticket.ticketId))
  const mismatched = report.tickets.find(ticket => !phaseTicketIds.has(ticket.ticketId))
  if (mismatched) {
    return {
      ok: false,
      code: 'phase_ticket_mismatch',
      message: `Il ticket ${mismatched.ticketId} non appartiene alla fase ${report.phaseId}`,
      planId: normalizedPlan.planId,
      phaseId: report.phaseId,
      ticketId: mismatched.ticketId,
    }
  }
  const tickets = { ...current.tickets }
  const applied = []
  for (const ticket of report.tickets) {
    tickets[ticket.ticketId] = ticket.status
    applied.push({ ticketId: ticket.ticketId, status: ticket.status })
  }
  const blocks = dedupeBlocks([
    ...current.blocks,
    ...report.openBlocks.map(block => ({ code: block.code, ticketId: block.ticketId })),
  ])
  const nextState = normalizePlanState({
    schemaVersion: PLAN_SCHEMA_VERSION,
    planId: normalizedPlan.planId,
    tickets,
    blocks,
  }, normalizedPlan)
  const phaseStatus = phase.tickets.every(ticket =>
    PLAN_SUCCESS_STATES.includes(nextState.tickets[ticket.ticketId]))
    ? 'completed'
    : report.status
  return {
    ok: true,
    planId: normalizedPlan.planId,
    phaseId: report.phaseId,
    phaseStatus,
    applied,
    batchCommands: report.batchCommands,
    openBlocks: report.openBlocks,
    requiresApproval: false,
    state: nextState,
    next: nextWave(normalizedPlan, nextState, waveOptions),
  }
}

// ---------------------------------------------------------------------------
// CLI riusabile (validate, import, next, advance)
// ---------------------------------------------------------------------------

export function planPathFor(cwd, planId) {
  if (typeof planId !== 'string' || !ID_RE.test(planId)) {
    fail('PLAN_INVALID_FIELD', 'ID piano non valido')
  }
  return join(cwd, ...PLAN_PLANS_DIR.split('/'), `${planId}.json`)
}

export function planStatePathFor(cwd, planId) {
  return planPathFor(cwd, planId).replace(/\.json$/, '.state.json')
}

function parseFlags(tokens, { values = [], booleans = [] } = {}) {
  const valueSet = new Set(values)
  const booleanSet = new Set(booleans)
  const flags = {}
  const positional = []
  for (const token of tokens) {
    if (!token.startsWith('--')) {
      positional.push(token)
      continue
    }
    const eq = token.indexOf('=')
    const name = eq === -1 ? token.slice(2) : token.slice(2, eq)
    if (booleanSet.has(name)) {
      if (eq !== -1) fail('PLAN_INVALID_FIELD', `Opzione booleana non valida: --${name}`)
      if (Object.hasOwn(flags, name)) fail('PLAN_INVALID_FIELD', `Opzione ripetuta: --${name}`)
      flags[name] = true
      continue
    }
    if (!valueSet.has(name)) {
      fail('PLAN_INVALID_FIELD', `Opzione del piano sconosciuta: --${name}`)
    }
    if (Object.hasOwn(flags, name)) fail('PLAN_INVALID_FIELD', `Opzione ripetuta: --${name}`)
    const value = eq === -1 ? null : token.slice(eq + 1)
    if (value === null || value === '') {
      fail('PLAN_INVALID_FIELD', `Valore mancante per --${name}`)
    }
    flags[name] = value
  }
  return { flags, positional }
}

function readJsonFile(file, label) {
  let raw
  try {
    raw = fs.readFileSync(file, 'utf8')
  } catch (error) {
    fail('PLAN_NOT_FOUND', `${label}: file non leggibile (${error.code ?? 'errore'})`)
  }
  try {
    return JSON.parse(raw.replace(/^\uFEFF/, ''))
  } catch {
    fail('PLAN_IMPORT_INVALID', `${label}: JSON non valido`)
  }
}

function parseJsonFlag(raw, label) {
  try {
    return JSON.parse(String(raw).replace(/^\uFEFF/, ''))
  } catch {
    fail('PLAN_IMPORT_INVALID', `${label}: JSON non valido`)
  }
}

function singleSource(flags, positional, { cwd, allowPositional = false, label }) {
  const sources = []
  if (positional.length > 0) {
    if (!allowPositional) fail('PLAN_INVALID_FIELD', `Usare ${label}`)
    if (positional.length !== 1) fail('PLAN_INVALID_FIELD', `Usare ${label}`)
    sources.push({ kind: 'planId', planId: positional[0] })
  }
  if (flags.file !== undefined) sources.push({ kind: 'file', file: resolve(cwd, flags.file) })
  if (flags.input !== undefined) sources.push({ kind: 'input', input: flags.input })
  if (sources.length !== 1) fail('PLAN_INVALID_FIELD', `Indicare una sola fonte: ${label}`)
  return sources[0]
}

function loadPlanFromSource(source, cwd) {
  if (source.kind === 'planId') {
    const file = planPathFor(cwd, source.planId)
    return { plan: validatePlan(readJsonFile(file, 'piano')), file }
  }
  if (source.kind === 'file') {
    return { plan: validatePlan(readJsonFile(source.file, 'piano')), file: source.file }
  }
  return { plan: importPlan(source.input, { format: 'json' }), file: null }
}

function compactWave(result) {
  const waveEntries = result.wave ?? []
  const compact = {
    ok: result.ok,
    planId: result.planId,
    complete: result.complete === true,
    delegationMode: result.delegation?.delegationMode ?? null,
    createWorktrees: result.createWorktrees ?? null,
    wave: waveEntries.map(ticket => ticket.ticketId),
    deferred: (result.deferred ?? []).map(ticket => ticket.ticketId),
    stopReason: result.stopReason ?? null,
    requiresApproval: false,
  }
  if (waveEntries.length > 0 && waveEntries.every(t => t.recommendedRoute)) {
    compact.routes = Object.fromEntries(
      waveEntries.map(t => [t.ticketId, {
        action: t.recommendedRoute.action,
        tier: t.recommendedRoute.tier,
        model: t.recommendedRoute.model,
        effort: t.recommendedRoute.effort,
      }]),
    )
  }
  if (result.delegation?.recommendedRoute) {
    compact.coordinatorRoute = {
      action: result.delegation.recommendedRoute.action,
      tier: result.delegation.recommendedRoute.tier,
      model: result.delegation.recommendedRoute.model,
      effort: result.delegation.recommendedRoute.effort,
    }
  }
  if (result.code !== undefined) compact.code = result.code
  if (result.blockedTickets) {
    compact.blockedTickets = result.blockedTickets.map(entry => entry.ticketId)
  }
  return compact
}

function cliValidate(tokens, { cwd, compact }) {
  const { flags, positional } = parseFlags(tokens, {
    values: ['file', 'input'],
  })
  const source = singleSource(flags, positional,
    { cwd, allowPositional: true, label: 'plan-run validate PLAN_ID [--file=... | --input=...]' })
  if (source.kind === 'planId') normalizeId(source.planId, 'planId', 'CLI piano')
  const { plan } = loadPlanFromSource(source, cwd)
  if (compact) {
    return {
      ok: true,
      planId: plan.planId,
      phases: plan.phases.length,
      tickets: plan.tickets.length,
      parallelConflicts: plan.parallelConflicts.length,
    }
  }
  return { ok: true, planId: plan.planId, plan }
}

function cliImport(tokens, { cwd, compact }) {
  const { flags, positional } = parseFlags(tokens, {
    values: ['format', 'input', 'file', 'plan-id', 'autonomy', 'worktrees'],
    booleans: ['write'],
  })
  if (positional.length > 0) fail('PLAN_INVALID_FIELD', 'Usare plan-run import --format=... --input=...')
  const source = singleSource(flags, [], { cwd, label: 'plan-run import --input=... | --file=...' })
  const format = flags.format ?? 'json'
  let input
  if (source.kind === 'input') {
    input = source.input
  } else {
    try {
      input = fs.readFileSync(source.file, 'utf8')
    } catch (error) {
      fail('PLAN_NOT_FOUND', `Piano non leggibile (${error.code ?? 'errore'})`)
    }
  }
  const plan = importPlan(input, {
    format,
    ...(flags['plan-id'] !== undefined ? { planId: flags['plan-id'] } : {}),
    ...(flags.autonomy !== undefined ? { autonomyMode: flags.autonomy } : {}),
    ...(flags.worktrees !== undefined ? { useWorktrees: flags.worktrees } : {}),
  })
  let written = false
  let existing = false
  let path = null
  if (flags.write === true) {
    path = planPathFor(cwd, plan.planId)
    const canonical = JSON.stringify(plan, null, 2) + '\n'
    if (fs.existsSync(path)) {
      let current = null
      try {
        current = JSON.stringify(readJsonFile(path, 'piano esistente'), null, 2) + '\n'
      } catch {
        current = null
      }
      if (current !== canonical) {
        fail('PLAN_ALREADY_EXISTS', `Esiste già un piano diverso in ${path}`)
      }
      existing = true
    } else {
      fs.mkdirSync(join(cwd, ...PLAN_PLANS_DIR.split('/')), { recursive: true })
      fs.writeFileSync(path, canonical, { mode: 0o600 })
      written = true
    }
  }
  if (compact) {
    return {
      ok: true,
      planId: plan.planId,
      format,
      phases: plan.phases.length,
      tickets: plan.tickets.length,
      written,
      existing,
      ...(path !== null ? { path } : {}),
    }
  }
  return { ok: true, planId: plan.planId, format, plan, written, existing, ...(path !== null ? { path } : {}) }
}

function stateFromFlags(flags, plan, cwd) {
  if (flags.state !== undefined) {
    return normalizePlanState(parseJsonFlag(flags.state, 'state'), plan)
  }
  if (flags['state-file'] !== undefined) {
    return normalizePlanState(
      readJsonFile(resolve(cwd, flags['state-file']), 'stato del piano'), plan)
  }
  return createPlanState(plan)
}

function nextOptionsFromFlags(flags, config = null) {
  return {
    ...(flags.capabilities !== undefined
      ? { capabilities: parseJsonFlag(flags.capabilities, 'capacità host') }
      : {}),
    ...(config ? { config } : {}),
  }
}

function cliNext(tokens, { cwd, compact, config }) {
  const { flags, positional } = parseFlags(tokens, {
    values: ['state', 'state-file', 'capabilities'],
  })
  if (positional.length !== 1) fail('PLAN_INVALID_FIELD', 'Usare plan-run next PLAN_ID')
  const plan = validatePlan(readJsonFile(planPathFor(cwd, positional[0]), 'piano'))
  const state = stateFromFlags(flags, plan, cwd)
  const result = nextWave(plan, state, nextOptionsFromFlags(flags, config))
  return compact ? compactWave(result) : result
}

function cliAdvance(tokens, { cwd, compact, config }) {
  const { flags, positional } = parseFlags(tokens, {
    values: ['state', 'state-file', 'capabilities', 'report', 'report-file'],
    booleans: ['write-state'],
  })
  if (positional.length !== 1) {
    fail('PLAN_INVALID_FIELD', 'Usare plan-run advance PLAN_ID --report=JSON')
  }
  if ((flags.report === undefined) === (flags['report-file'] === undefined)) {
    fail('PLAN_INVALID_FIELD', 'Indicare --report=JSON oppure --report-file=PATH, una sola volta')
  }
  const plan = validatePlan(readJsonFile(planPathFor(cwd, positional[0]), 'piano'))
  const state = stateFromFlags(flags, plan, cwd)
  const report = flags.report !== undefined
    ? parseJsonFlag(flags.report, 'rapporto di fase')
    : readJsonFile(resolve(cwd, flags['report-file']), 'rapporto di fase')
  const result = advancePlan(plan, state, report, nextOptionsFromFlags(flags, config))
  if (flags['write-state'] === true && result.ok === true) {
    const path = planStatePathFor(cwd, plan.planId)
    fs.mkdirSync(join(cwd, ...PLAN_PLANS_DIR.split('/')), { recursive: true })
    fs.writeFileSync(path, JSON.stringify(result.state, null, 2) + '\n', { mode: 0o600 })
    result.statePath = path
  }
  if (compact) {
    return {
      ok: result.ok,
      planId: result.planId,
      phaseId: result.phaseId ?? null,
      phaseStatus: result.phaseStatus ?? null,
      applied: (result.applied ?? []).map(entry => entry.ticketId),
      batchCommands: (result.batchCommands ?? []).length,
      stopReason: result.next?.stopReason ?? null,
      code: result.code ?? null,
      requiresApproval: false,
      next: result.next ? compactWave(result.next) : null,
      ...(result.statePath !== undefined ? { statePath: result.statePath } : {}),
    }
  }
  return result
}

// CLI dei piani, riusabile da P/cli.mjs (V3-09). Restituisce oggetti
// serializzabili: la stampa e i codici di uscita restano al chiamante.
export function runPlanRunCli(args = [], context = {}) {
  if (!isPlainObject(context)) fail('PLAN_INVALID_FIELD', 'Contesto CLI del piano non valido')
  const cwd = context.cwd ?? process.cwd()
  const config = context.config ?? loadConfig(resolveCodexHome(context.env), findProjectRoot(cwd))
  const [command = 'help', ...rawRest] = Array.isArray(args) ? args : []
  const compact = rawRest.includes('--compact')
  const rest = rawRest.filter(token => token !== '--compact')
  if (['help', '--help', '-h'].includes(command)) return { help: PLAN_RUN_HELP }
  if (command === 'validate') return cliValidate(rest, { cwd, compact })
  if (command === 'import') return cliImport(rest, { cwd, compact })
  if (command === 'next') return cliNext(rest, { cwd, compact, config })
  if (command === 'advance') return cliAdvance(rest, { cwd, compact, config })
  fail('PLAN_INVALID_FIELD', `Comando piano sconosciuto: ${command}. Usare validate, import, next o advance.`)
}

export function planDigest(plan) {
  const normalized = validatePlan(plan)
  return createHash('sha256')
    .update(JSON.stringify(normalized))
    .digest('hex')
}
