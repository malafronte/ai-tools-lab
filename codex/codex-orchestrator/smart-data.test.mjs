import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import {
  resolveAnalyticsPaths,
} from './plugins/codex-orchestrator/analytics/paths.mjs'
import {
  SCHEMA_VERSION,
  SMART_ANALYTICS_SCHEMA_VERSION,
  openAnalyticsDb,
  migrateDb,
  ensureSmartSchema,
  readSmartDecisions,
  readSmartAnalyticsRows,
  deleteByFilter,
  deleteProjectData,
  getSourceCutoff,
  isExcluded,
} from './plugins/codex-orchestrator/analytics/storage/db.mjs'
import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
} from './plugins/codex-orchestrator/analytics/settings.mjs'
import {
  importSmart,
} from './plugins/codex-orchestrator/analytics/sources/smart.mjs'
import {
  importOrchestrator,
} from './plugins/codex-orchestrator/analytics/sources/orchestrator.mjs'
import {
  reconcileSmartCorrelations,
  computeCoverage,
} from './plugins/codex-orchestrator/analytics/correlation/reconcile.mjs'
import {
  appendSmartEvent,
  reserveWorker,
} from './plugins/codex-orchestrator/smart/store.mjs'
import {
  resolveSmartPaths,
} from './plugins/codex-orchestrator/smart/contracts.mjs'

const readFixture = name => JSON.parse(fs.readFileSync(
  new URL(`./fixtures/smart-delegation/${name}`, import.meta.url),
  'utf8'
))
const eventFixtures = readFixture('events.json').streams
const directEvents = eventFixtures.find(row => row.name === 'direct_terminal').events
const blockedEvents = eventFixtures.find(row => row.name === 'blocked_terminal').events
const delegateEvents = eventFixtures.find(row => row.name === 'delegate_with_reconciliation').events
const splitEvents = eventFixtures.find(row => row.name === 'split_with_independent_review_link').events
const clone = value => structuredClone(value)

function sandbox(t) {
  const root = fs.mkdtempSync(join(os.tmpdir(), 'cxo-smart-data-'))
  const home = join(root, 'codex-home')
  const env = { root, home, paths: resolveAnalyticsPaths(home), dbs: [] }
  t.after(() => {
    for (const db of env.dbs) {
      try { db.close() } catch {}
    }
    try {
      fs.rmSync(root, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 20,
      })
    } catch {}
  })
  return env
}

async function openDb(env) {
  const db = await openAnalyticsDb(env.paths.analyticsDir)
  env.dbs.push(db)
  return db
}

function limits(overrides = {}) {
  return {
    maxWorkersPerRequest: 4,
    maxDispatchWaves: 1,
    parallel: 4,
    hostParallel: 4,
    ...overrides,
  }
}

function reservationsFromEvents(events) {
  return events.filter(event => event.type === 'worker_linked').map(event => ({
    schemaVersion: 1,
    reservationId: event.reservationId,
    decisionId: event.decisionId,
    requestGroupId: event.requestGroupId,
    unitId: event.unitId,
    runRef: event.runRef,
    wave: 1,
    route: clone(event.route),
    reportTokenLimit: event.reportTokenLimit,
  }))
}

function storeStream(home, projectKey, events) {
  const requestGroupId = events[0].requestGroupId
  const options = { codexHome: home, projectKey, requestGroupId }
  appendSmartEvent({ ...options, event: clone(events[0]) })
  for (const reservation of reservationsFromEvents(events)) {
    reserveWorker({ codexHome: home, projectKey, reservation, limits: limits() })
  }
  for (const event of events.slice(1)) {
    appendSmartEvent({ ...options, event: clone(event) })
  }
}

function fileFor(home, projectKey, requestGroupId) {
  return resolveSmartPaths(home, { projectKey, requestGroupId }).requestEventFile
}

function writeEventLines(file, events, trailing = '') {
  fs.mkdirSync(join(file, '..'), { recursive: true })
  const body = events.map(event =>
    `${typeof event === 'string' ? event : JSON.stringify(event)}\n`).join('')
  fs.writeFileSync(file, body + trailing, 'utf8')
}

function appendEventLine(file, event) {
  fs.appendFileSync(file, `${typeof event === 'string' ? event : JSON.stringify(event)}\n`, 'utf8')
}

function delegateStream({
  decisionId = 'dec_delegate_1',
  requestGroupId = 'req_delegate_1',
  runRef = 'run_flash_1',
  at = '2026-12-20T10:00:00Z',
  externalTokens = 8500,
  supervisorRef = 'sup_1',
  finished = true,
} = {}) {
  const root = clone(delegateEvents[0])
  root.decisionId = decisionId
  root.requestGroupId = requestGroupId
  root.eventId = `${decisionId}-E1`
  root.at = at
  root.supervisorRef = supervisorRef
  root.runRef = null

  const linked = clone(delegateEvents[1])
  linked.decisionId = decisionId
  linked.requestGroupId = requestGroupId
  linked.eventId = `${decisionId}-E2`
  linked.revision = 2
  linked.at = new Date(Date.parse(at) + 1000).toISOString()
  linked.supervisorRef = supervisorRef
  linked.runRef = runRef
  linked.unitId = `unit_${decisionId}`
  linked.reservationId = `res_${decisionId}`
  linked.route = clone(root.decision.route)
  linked.reportTokenLimit = root.decision.reportTokenLimit
  linked.estimatedNetContextTokens = root.decision.estimatedNetContextTokens
  linked.role = root.role

  if (!finished) return [root, linked]
  const finishedEvent = clone(delegateEvents[2])
  finishedEvent.decisionId = decisionId
  finishedEvent.requestGroupId = requestGroupId
  finishedEvent.eventId = `${decisionId}-E3`
  finishedEvent.revision = 3
  finishedEvent.at = new Date(Date.parse(at) + 2000).toISOString()
  finishedEvent.supervisorRef = supervisorRef
  finishedEvent.runRef = runRef
  finishedEvent.reservationId = linked.reservationId
  finishedEvent.observedExternalTokens = externalTokens
  return [root, linked, finishedEvent]
}

function directStream({
  decisionId = 'dec_direct_1',
  requestGroupId = 'req_direct_1',
  at = '2026-12-20T09:00:00Z',
  supervisorRef = 'sup_1',
  blocked = false,
} = {}) {
  const event = clone(blocked ? blockedEvents[0] : directEvents[0])
  event.decisionId = decisionId
  event.requestGroupId = requestGroupId
  event.eventId = `${decisionId}-E1`
  event.at = at
  event.supervisorRef = supervisorRef
  event.runRef = null
  return [event]
}

function insertOrchestrationFixture(db, { projectId = 'proj:alpha', pseudonym = 'proj_alpha', rootHash = 'a'.repeat(64), threadId = 'thread:alpha', chat = 'chat_alpha' } = {}) {
  const at = '2026-12-20T08:00:00Z'
  db.prepare(`
    INSERT INTO projects (id, pseudonym, root_hash, display_name, kind, included, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'folder', 1, ?, ?)
  `).run(projectId, pseudonym, rootHash, 'Sintetico', at, at)
  db.prepare(`
    INSERT INTO threads (id, pseudonym, project_id, source, started_at, updated_at, is_orchestrated)
    VALUES (?, ?, ?, 'orchestrator', ?, ?, 1)
  `).run(threadId, chat, projectId, at, at)
  return { projectId, pseudonym, rootHash, threadId, chat, at }
}

function insertRun(db, projectId, runId, {
  threadId = null, attempt = 1, workerThreadId = null,
} = {}) {
  db.prepare(`
    INSERT INTO runs (run_id, project_id, thread_id, profile, role, category, status)
    VALUES (?, ?, ?, 'Adaptive', 'explore', 'analysis', 'verified')
  `).run(runId, projectId, threadId)
  db.prepare(`
    INSERT INTO attempts (run_id, attempt, stage, worker_thread_id)
    VALUES (?, ?, 'initial', ?)
  `).run(runId, attempt, workerThreadId)
}

function insertUsage(db, {
  id, runId, attempt = 1, provider, model, tokens, at = '2026-12-20T10:00:00Z', projectId = null,
}) {
  db.prepare(`
    INSERT INTO usage (
      id, source, granularity, project_id, run_id, attempt, at,
      provider, model, total_tokens, attribution_status
    ) VALUES (?, 'codex-native', 'request', ?, ?, ?, ?, ?, ?, ?, 'run')
  `).run(id, projectId, runId, attempt, at, provider, model, tokens)
}

test('SD-06 · opt-in Smart spento, impostazioni precedenti e transizioni di fonte', async t => {
  const env = sandbox(t)
  const paths = resolveAnalyticsPaths(env.home)
  fs.mkdirSync(paths.analyticsDir, { recursive: true })
  fs.writeFileSync(paths.settings, JSON.stringify({
    version: 1,
    enabled: true,
    sources: { orchestrator: true, codexNative: false, codexRouter: false },
    minSamples: 7,
    customLabels: { area: 'sintetica' },
  }), 'utf8')

  assert.equal(DEFAULT_SETTINGS.sources.smart, false)
  const loaded = loadSettings(env.home)
  assert.equal(loaded.sources.smart, false)
  assert.equal(loaded.sources.orchestrator, true)
  assert.equal(loaded.minSamples, 7)
  assert.equal(loaded.customLabels.area, 'sintetica')
  assert.deepEqual(loaded.smartDisabledIntervals, [])

  const enabled = saveSettings({ sources: { smart: true } }, env.home)
  assert.equal(enabled.sources.smart, true)
  assert.equal(loadSettings(env.home).sources.smart, true)
  const disabled = saveSettings({ sources: { smart: false } }, env.home)
  assert.equal(disabled.sources.smart, false)
  assert.equal(disabled.smartDisabledIntervals.length, 1)
  assert.equal(disabled.smartDisabledIntervals[0].until, null)
  const reenabled = saveSettings({ sources: { smart: true } }, env.home)
  assert.equal(reenabled.sources.smart, true)
  assert.equal(typeof reenabled.smartDisabledIntervals[0].until, 'string')
  saveSettings({ sources: { smart: false } }, env.home)

  // La raccolta disabilitata non legge né importa i registri Smart.
  const db = await openDb(env)
  storeStream(env.home, 'proj_demo', delegateEvents)
  const disabledImport = importSmart({ db, codexHome: env.home, settings: loadSettings(env.home) })
  assert.equal(disabledImport.disabled, true)
  assert.equal(disabledImport.imported, 0)
  assert.equal(db.prepare('SELECT count(*) AS c FROM smart_decisions').get().c, 0)
  assert.equal(db.prepare("SELECT count(*) AS c FROM imports WHERE source = 'smart'").get().c, 0)
  assert.equal(db.prepare("SELECT count(*) AS c FROM sqlite_master WHERE name = 'smart_events'").get().c, 1)
  assert.equal(importOrchestrator({
    db, codexHome: env.home, settings: { ...loaded, enabled: false },
  }).skipped, true)
  assert.equal(importOrchestrator({
    db, codexHome: env.home,
    settings: { ...loaded, sources: { ...loaded.sources, orchestrator: false } },
  }).skipped, true)
})

test('SD-06 · schema da vuoto, v5 precedente, già aggiornato e migrazione interrotta', async t => {
  const env = sandbox(t)
  const paths = env.paths
  assert.equal(SCHEMA_VERSION, 5)
  assert.equal(SMART_ANALYTICS_SCHEMA_VERSION, 2)

  let db = await openDb(env)
  assert.equal(db.prepare("SELECT value FROM schema_meta WHERE key='schema_version'").get().value, '5')
  assert.equal(db.prepare("SELECT value FROM schema_meta WHERE key='smart_schema_version'").get().value, '2')
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row => row.name)
  for (const table of [
    'smart_history', 'smart_decisions', 'smart_events', 'smart_workers', 'smart_review_links',
    'smart_correlations', 'smart_usage_allocations',
  ]) assert.ok(tables.includes(table), `Tabella Smart mancante: ${table}`)
  const oldHash = 'b'.repeat(64)
  db.prepare("INSERT INTO projects (id, pseudonym, root_hash, display_name, kind, included, created_at, updated_at) VALUES ('proj:old','proj_old',?,'Vecchio','folder',1,'2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')").run(oldHash)
  const migratedAt = db.prepare("SELECT value FROM schema_meta WHERE key='smart_migrated_at'").get().value
  db.close()

  db = await openDb(env)
  assert.equal(migrateDb(db).migrated, false)
  assert.equal(ensureSmartSchema(db).migrated, false)
  assert.equal(db.prepare("SELECT value FROM schema_meta WHERE key='smart_migrated_at'").get().value, migratedAt)
  db.close()

  // Simula un database v5 precedente, già popolato ma senza tabelle Smart.
  let raw = new DatabaseSync(paths.db)
  raw.exec('PRAGMA foreign_keys = OFF;')
  raw.exec(`
    DROP TABLE smart_usage_allocations;
    DROP TABLE smart_correlations;
    DROP TABLE smart_review_links;
    DROP TABLE smart_workers;
    DROP TABLE smart_events;
    DROP TABLE smart_decisions;
    DELETE FROM schema_meta WHERE key IN ('smart_schema_version','smart_migrated_at');
  `)
  raw.close()
  db = await openDb(env)
  assert.equal(db.prepare("SELECT value FROM schema_meta WHERE key='schema_version'").get().value, '5')
  assert.equal(db.prepare("SELECT value FROM schema_meta WHERE key='smart_schema_version'").get().value, '2')
  assert.equal(db.prepare("SELECT display_name FROM projects WHERE id='proj:old'").get().display_name, 'Vecchio')
  assert.equal(fs.existsSync(`${paths.db}.smart-v2.bak`), true)
  db.close()

  // Simula un'interruzione: un oggetto preesistente incompatibile fa fallire
  // la transazione Smart senza lasciare tabelle parziali né toccare la v5.
  raw = new DatabaseSync(paths.db)
  raw.exec('PRAGMA foreign_keys = OFF;')
  raw.exec(`
    DROP TABLE smart_usage_allocations;
    DROP TABLE smart_correlations;
    DROP TABLE smart_review_links;
    DROP TABLE smart_workers;
    DROP TABLE smart_events;
    DROP TABLE smart_decisions;
    DELETE FROM schema_meta WHERE key IN ('smart_schema_version','smart_migrated_at');
    CREATE TABLE smart_decisions (id TEXT PRIMARY KEY);
  `)
  raw.close()
  await assert.rejects(openAnalyticsDb(paths.analyticsDir))
  raw = new DatabaseSync(paths.db)
  try {
    assert.equal(raw.prepare("SELECT value FROM schema_meta WHERE key='schema_version'").get().value, '5')
    assert.equal(raw.prepare("SELECT value FROM schema_meta WHERE key='smart_schema_version'").get(), undefined)
    assert.equal(raw.prepare("SELECT count(*) AS c FROM sqlite_master WHERE name='smart_events'").get().c, 0)
    assert.equal(raw.prepare("SELECT count(*) AS c FROM sqlite_master WHERE name='smart_decisions'").get().c, 1)
    assert.equal(raw.prepare("SELECT display_name FROM projects WHERE id='proj:old'").get().display_name, 'Vecchio')
    raw.exec('DROP TABLE smart_decisions;')
  } finally {
    raw.close()
  }
  db = await openDb(env)
  assert.equal(db.prepare("SELECT value FROM schema_meta WHERE key='smart_schema_version'").get().value, '2')
  assert.equal(db.prepare("SELECT display_name FROM projects WHERE id='proj:old'").get().display_name, 'Vecchio')
  db.close()
})

test('SD-06 · import da store, replay, store pulito e riconciliazione tardiva', async t => {
  const env = sandbox(t)
  storeStream(env.home, 'proj_demo', delegateEvents)
  storeStream(env.home, 'proj_demo', splitEvents)
  saveSettings({ sources: { smart: true } }, env.home)
  const db = await openDb(env)
  const settings = loadSettings(env.home)

  const first = importSmart({ db, codexHome: env.home, settings })
  assert.equal(first.imported, 9)
  assert.equal(first.excluded, 0)
  assert.equal(first.anomalies, 0)
  assert.equal(db.prepare('SELECT count(*) AS c FROM smart_events').get().c, 9)
  assert.equal(db.prepare('SELECT count(*) AS c FROM smart_workers').get().c, 3)
  assert.equal(db.prepare('SELECT count(*) AS c FROM smart_review_links').get().c, 1)

  let decisions = readSmartDecisions(db)
  const delegate = decisions.find(row => row.decisionId === 'dec_delegate_1')
  const split = decisions.find(row => row.decisionId === 'dec_split_1')
  assert.equal(delegate.observedExternalTokens, 8600)
  assert.equal(delegate.finalEventId, 'dec_delegate_1-E4')
  assert.equal(delegate.verification, 'verified')
  assert.equal(delegate.coverage, 'complete')
  assert.equal(split.action, 'split')
  assert.equal(split.observedExternalTokens, 11700)
  assert.equal(split.verification, 'verified')
  assert.equal(split.coverage, 'complete')

  const replay = importSmart({ db, codexHome: env.home, settings })
  assert.equal(replay.imported, 0)
  assert.ok(replay.skipped >= 2)
  assert.equal(db.prepare('SELECT count(*) AS c FROM smart_events').get().c, 9)
  assert.deepEqual(readSmartDecisions(db), decisions)

  // Riconciliazione tardiva: E5 sostituisce E4 e aggiorna i token esterni.
  const late = clone(delegateEvents[3])
  late.eventId = 'dec_delegate_1-E5'
  late.revision = 5
  late.at = '2026-12-20T10:06:00Z'
  late.replacesEventId = 'dec_delegate_1-E4'
  late.observedExternalTokens = 9000
  appendSmartEvent({
    codexHome: env.home,
    projectKey: 'proj_demo',
    requestGroupId: 'req_delegate_1',
    event: late,
  })
  const incremental = importSmart({ db, codexHome: env.home, settings })
  assert.equal(incremental.imported, 1)
  decisions = readSmartDecisions(db)
  const updated = decisions.find(row => row.decisionId === 'dec_delegate_1')
  assert.equal(updated.observedExternalTokens, 9000)
  assert.equal(updated.finalEventId, 'dec_delegate_1-E5')
  assert.equal(updated.reconciledAt, '2026-12-20T10:06:00Z')
  assert.equal(split.observedExternalTokens, 11700)
  const analyticsRows = readSmartAnalyticsRows(db)
  assert.equal(analyticsRows.length, 2)
  assert.equal(analyticsRows.find(row => row.decisionId === 'dec_delegate_1').externalTokens, 9000)
  assert.equal(analyticsRows.find(row => row.decisionId === 'dec_delegate_1').comparable, false)
})

test('SD-06 · import interrotto, riga incompleta, conflitto, replay e rotazione', async t => {
  const env = sandbox(t)
  saveSettings({ sources: { smart: true } }, env.home)
  const file = fileFor(env.home, 'proj_demo', 'req_delegate_1')
  const prefix = delegateEvents.slice(0, 2).map(event => JSON.stringify(event)).join('\n')
  const third = JSON.stringify(delegateEvents[2])
  const fourth = JSON.stringify(delegateEvents[3])
  writeEventLines(file, [], '')
  fs.writeFileSync(file, `${prefix}\n${third.slice(0, Math.floor(third.length / 2))}`, 'utf8')

  const db = await openDb(env)
  const first = importSmart({ db, codexHome: env.home, settings: loadSettings(env.home) })
  assert.equal(first.imported, 2)
  assert.equal(first.anomalies, 1)
  assert.equal(first.partial, true)
  assert.equal(first.lastError, 'incomplete_line')
  assert.equal(db.prepare('SELECT count(*) AS c FROM smart_events').get().c, 2)
  let decision = readSmartDecisions(db)[0]
  assert.equal(decision.terminal, false)
  assert.equal(decision.verification, 'not_verified')
  assert.equal(decision.observedExternalTokens, null)

  fs.writeFileSync(file, `${delegateEvents.map(event => JSON.stringify(event)).join('\n')}\n`, 'utf8')
  const completed = importSmart({ db, codexHome: env.home, settings: loadSettings(env.home) })
  assert.equal(completed.imported, 2)
  assert.equal(completed.partial, false)
  assert.equal(completed.anomalies, 0)
  assert.equal(db.prepare('SELECT count(*) AS c FROM smart_events').get().c, 4)
  decision = readSmartDecisions(db)[0]
  assert.equal(decision.observedExternalTokens, 8600)
  assert.equal(decision.verification, 'verified')

  // Una riga duplicata identica è ignorata e il checkpoint avanza.
  appendEventLine(file, delegateEvents[3])
  const duplicate = importSmart({ db, codexHome: env.home, settings: loadSettings(env.home) })
  assert.equal(duplicate.imported, 0)
  assert.equal(duplicate.skipped, 1)
  assert.equal(duplicate.anomalies, 0)
  assert.equal(db.prepare('SELECT count(*) AS c FROM smart_events').get().c, 4)

  // Un evento con lo stesso ID e contenuto diverso non sovrascrive lo storico.
  const conflict = clone(delegateEvents[3])
  conflict.observedExternalTokens = 1
  appendEventLine(file, conflict)
  const conflicted = importSmart({ db, codexHome: env.home, settings: loadSettings(env.home) })
  assert.equal(conflicted.imported, 0)
  assert.equal(conflicted.anomalies, 1)
  assert.equal(conflicted.lastError, 'EVENT_CONFLICT')
  assert.equal(readSmartDecisions(db)[0].observedExternalTokens, 8600)
  const repeatedConflict = importSmart({ db, codexHome: env.home, settings: loadSettings(env.home) })
  assert.equal(repeatedConflict.anomalies, 1)
  assert.equal(db.prepare('SELECT count(*) AS c FROM smart_events').get().c, 4)

  // Rotazione/troncamento: il registro viene riletto dall'inizio senza duplicati.
  fs.writeFileSync(file, `${JSON.stringify(delegateEvents[0])}\n`, 'utf8')
  const rotated = importSmart({ db, codexHome: env.home, settings: loadSettings(env.home) })
  assert.equal(rotated.filesReset, 1)
  assert.equal(rotated.imported, 1)
  assert.equal(db.prepare('SELECT count(*) AS c FROM smart_events').get().c, 1)
  assert.equal(readSmartDecisions(db)[0].terminal, false)
})

test('SD-06 · link a file non regolari rifiutati', t => {
  const env = sandbox(t)
  saveSettings({ sources: { smart: true } }, env.home)
  const sourceFile = fileFor(env.home, 'proj_source', 'req_source')
  const linkFile = fileFor(env.home, 'proj_linked', 'req_linked')
  writeEventLines(sourceFile, directStream())
  fs.mkdirSync(join(linkFile, '..'), { recursive: true })
  try {
    fs.linkSync(sourceFile, linkFile)
  } catch (error) {
    if (['EPERM', 'ENOTSUP', 'EXDEV', 'EACCES'].includes(error?.code)) {
      t.skip(`Hard link non disponibile nell'ambiente: ${error.code}`)
      return
    }
    throw error
  }
  return openDb(env).then(db => {
    assert.throws(
      () => importSmart({ db, codexHome: env.home, settings: loadSettings(env.home) }),
      { code: 'UNSAFE_PATH' }
    )
    assert.equal(db.prepare('SELECT count(*) AS c FROM smart_decisions').get().c, 0)
  })
})

test('SD-06 · privacy: progetto escluso non letto, campi vietati e intervalli', async t => {
  const excludedEnv = sandbox(t)
  saveSettings({ sources: { smart: true }, excludedProjects: ['proj_privato'] }, excludedEnv.home)
  const excludedFile = fileFor(excludedEnv.home, 'proj_privato', 'req_privato')
  fs.mkdirSync(join(excludedFile, '..'), { recursive: true })
  fs.writeFileSync(excludedFile, '{contenuto-non-letto}\n', 'utf8')
  const excludedDb = await openDb(excludedEnv)
  assert.throws(() => importSmart({
    db: excludedDb,
    codexHome: excludedEnv.home,
    settings: loadSettings(excludedEnv.home),
    filters: { projectKey: '../escape' },
  }), { code: 'INVALID_FIELD' })
  const excludedResult = importSmart({
    db: excludedDb,
    codexHome: excludedEnv.home,
    settings: loadSettings(excludedEnv.home),
    filters: { projectKey: 'proj_privato' },
  })
  assert.equal(excludedResult.imported, 0)
  assert.equal(excludedResult.anomalies, 0)
  assert.equal(excludedResult.excluded, 1)
  assert.equal(excludedDb.prepare('SELECT count(*) AS c FROM smart_decisions').get().c, 0)
  assert.equal(excludedDb.prepare("SELECT count(*) AS c FROM imports WHERE source='smart'").get().c, 0)

  const badEnv = sandbox(t)
  saveSettings({ sources: { smart: true } }, badEnv.home)
  const forbidden = clone(directEvents[0])
  forbidden.prompt = 'testo-privato-sintetico'
  writeEventLines(fileFor(badEnv.home, 'proj_bad', 'req_bad'), [forbidden])
  const badDb = await openDb(badEnv)
  const badResult = importSmart({ db: badDb, codexHome: badEnv.home, settings: loadSettings(badEnv.home) })
  assert.equal(badResult.imported, 0)
  assert.equal(badResult.anomalies, 1)
  assert.equal(badDb.prepare('SELECT count(*) AS c FROM smart_decisions').get().c, 0)
  assert.doesNotMatch(JSON.stringify(badDb.prepare('SELECT * FROM smart_events').all()), /testo-privato/)

  const intervalEnv = sandbox(t)
  const interval = [{
    from: '2026-12-20T08:59:00Z',
    until: '2026-12-20T09:01:00Z',
  }]
  saveSettings({ sources: { smart: true }, disabledIntervals: interval }, intervalEnv.home)
  writeEventLines(fileFor(intervalEnv.home, 'proj_demo', 'req_direct_1'), directStream())
  writeEventLines(fileFor(intervalEnv.home, 'proj_demo', 'req_delegate_1'), delegateEvents)
  const intervalDb = await openDb(intervalEnv)
  const intervalResult = importSmart({
    db: intervalDb,
    codexHome: intervalEnv.home,
    settings: loadSettings(intervalEnv.home),
  })
  assert.equal(intervalResult.imported, 4)
  assert.equal(intervalResult.excluded, 1)
  assert.deepEqual(readSmartDecisions(intervalDb).map(row => row.decisionId), ['dec_delegate_1'])
  assert.equal(isExcluded(intervalDb, 'smart_decision', 'proj_demo:dec_direct_1'), true)
})

test('SD-06 · correlazione, uso condiviso una volta sola, ambiguità e copertura', async t => {
  const env = sandbox(t)
  saveSettings({ sources: { smart: true } }, env.home)
  const db = await openDb(env)
  const project = insertOrchestrationFixture(db)
  insertRun(db, project.projectId, 'run_flash_1', {
    threadId: project.threadId,
    workerThreadId: 'worker_flash_1',
  })
  insertRun(db, project.projectId, 'run_shared', { threadId: project.threadId })
  insertRun(db, project.projectId, 'run_amb_1', { workerThreadId: 'worker_ambiguous' })
  insertRun(db, project.projectId, 'run_amb_2', { workerThreadId: 'worker_ambiguous' })
  insertUsage(db, {
    id: 'u_openai_1', runId: 'run_flash_1', provider: 'openai',
    model: 'gpt-6.3-astra', tokens: 3000, projectId: project.projectId,
  })
  insertUsage(db, {
    id: 'u_deepseek', runId: 'run_flash_1', provider: 'deepseek',
    model: 'deepseek/deepseek-v4.1-flash', tokens: 500, projectId: project.projectId,
  })
  insertUsage(db, {
    id: 'u_shared', runId: 'run_shared', provider: 'openai',
    model: 'gpt-6.3-astra', tokens: 1200, projectId: project.projectId,
  })

  const sharedA = delegateStream({
    decisionId: 'dec_share_a', requestGroupId: 'req_shared', runRef: 'run_shared',
    at: '2026-12-20T09:00:00Z', externalTokens: 100,
  })
  const sharedB = delegateStream({
    decisionId: 'dec_share_b', requestGroupId: 'req_shared', runRef: 'run_shared',
    at: '2026-12-20T09:05:00Z', externalTokens: 200,
  })
  const linkedFlash = delegateStream({
    decisionId: 'dec_linked', requestGroupId: 'req_linked', runRef: 'run_flash_1',
    at: '2026-12-20T11:00:00Z', externalTokens: 8600,
  })
  const unresolved = delegateStream({
    decisionId: 'dec_unresolved', requestGroupId: 'req_unresolved', runRef: 'run_assente',
    at: '2026-12-20T11:10:00Z', externalTokens: 400, finished: false,
  })
  const ambiguous = delegateStream({
    decisionId: 'dec_ambiguous', requestGroupId: 'req_ambiguous', runRef: 'worker_ambiguous',
    at: '2026-12-20T11:20:00Z', externalTokens: 500, finished: false,
  })
  const direct = directStream({
    decisionId: 'dec_direct_link', requestGroupId: 'req_direct_link',
    at: '2026-12-20T12:00:00Z', supervisorRef: 'chat_alpha',
  })
  writeEventLines(fileFor(env.home, project.pseudonym, 'req_shared'), [...sharedA, ...sharedB])
  writeEventLines(fileFor(env.home, project.pseudonym, 'req_linked'), linkedFlash)
  writeEventLines(fileFor(env.home, project.pseudonym, 'req_unresolved'), unresolved)
  writeEventLines(fileFor(env.home, project.pseudonym, 'req_ambiguous'), ambiguous)
  writeEventLines(fileFor(env.home, project.pseudonym, 'req_direct_link'), direct)

  const imported = importSmart({ db, codexHome: env.home, settings: loadSettings(env.home) })
  assert.equal(imported.imported, 14)
  assert.equal(imported.anomalies, 0)
  const result = reconcileSmartCorrelations({ db })
  assert.deepEqual(result, {
    linked: 4,
    unresolved: 1,
    ambiguous: 1,
  })
  const decisions = new Map(readSmartDecisions(db).map(row => [row.decisionId, row]))
  assert.equal(decisions.get('dec_linked').projectId, project.projectId)
  assert.equal(decisions.get('dec_linked').projectRef, project.pseudonym)
  assert.equal(decisions.get('dec_linked').conversationRef, project.chat)
  assert.equal(decisions.get('dec_linked').observedOpenAiTokens, 3000)
  assert.equal(decisions.get('dec_share_a').observedOpenAiTokens, 1200)
  assert.equal(decisions.get('dec_share_b').observedOpenAiTokens, 0)
  assert.equal(
    decisions.get('dec_share_a').observedOpenAiTokens
      + decisions.get('dec_share_b').observedOpenAiTokens,
    1200
  )
  assert.equal(decisions.get('dec_direct_link').correlationStatus, 'linked')
  assert.equal(decisions.get('dec_direct_link').conversationRef, project.chat)
  assert.equal(decisions.get('dec_direct_link').observedOpenAiTokens, null)
  assert.equal(decisions.get('dec_unresolved').correlationStatus, 'unresolved')
  assert.equal(decisions.get('dec_unresolved').conversationRef, null)
  assert.equal(decisions.get('dec_ambiguous').correlationStatus, 'ambiguous')
  assert.equal(decisions.get('dec_ambiguous').conversationRef, null)
  assert.equal(db.prepare('SELECT count(*) AS c FROM smart_usage_allocations').get().c, 3)
  assert.equal(
    db.prepare('SELECT SUM(tokens) AS s FROM smart_usage_allocations').get().s,
    4700
  )

  const again = reconcileSmartCorrelations({ db })
  assert.deepEqual(again, result)
  assert.equal(db.prepare('SELECT count(*) AS c FROM smart_usage_allocations').get().c, 3)
  const coverage = computeCoverage(db, { smart: true })
  assert.equal(coverage.decisions, 6)
  assert.equal(coverage.linked, 4)
  assert.equal(coverage.unresolved, 1)
  assert.equal(coverage.ambiguous, 1)
  assert.equal(coverage.verified, 3)
  assert.equal(coverage.completeCoverage, 4)
  assert.equal(coverage.withOpenAiTokens, 3)
  assert.equal(coverage.observedOpenAiTokens, 4200)
  const usageCoverage = computeCoverage(db)
  assert.equal(usageCoverage.totalEvents, 3)
  assert.equal(usageCoverage.smart.linked, 4)
  assert.equal(readSmartAnalyticsRows(db).length, 6)
})

test('SD-06 · cancellazione per fonte, progetto, retention e raccolta disabilitata', async t => {
  const env = sandbox(t)
  saveSettings({ sources: { smart: true } }, env.home)
  writeEventLines(fileFor(env.home, 'proj_demo', 'req_delegate_1'), delegateEvents)
  writeEventLines(fileFor(env.home, 'proj_demo', 'req_direct_1'), directStream())
  writeEventLines(fileFor(env.home, 'proj_other', 'req_other'), directStream({
    decisionId: 'dec_other', requestGroupId: 'req_other',
  }))
  const db = await openDb(env)
  assert.equal(importSmart({ db, codexHome: env.home, settings: loadSettings(env.home) }).imported, 6)
  assert.equal(readSmartDecisions(db).length, 3)

  deleteByFilter(db, { source: 'smart' })
  assert.equal(db.prepare('SELECT count(*) AS c FROM smart_decisions').get().c, 0)
  assert.equal(db.prepare('SELECT count(*) AS c FROM smart_events').get().c, 0)
  assert.equal(db.prepare('SELECT count(*) AS c FROM smart_workers').get().c, 0)
  assert.equal(db.prepare("SELECT count(*) AS c FROM imports WHERE source='smart'").get().c, 0)
  assert.ok(getSourceCutoff(db, 'smart'))
  const reimport = importSmart({ db, codexHome: env.home, settings: loadSettings(env.home) })
  assert.equal(reimport.imported, 0)
  assert.equal(reimport.excluded, 6)

  // Un nuovo evento dopo il taglio della fonte è ammesso.
  const future = directStream({
    decisionId: 'dec_future', requestGroupId: 'req_future', at: '2099-01-01T00:00:00Z',
  })
  writeEventLines(fileFor(env.home, 'proj_future', 'req_future'), future)
  assert.equal(importSmart({ db, codexHome: env.home, settings: loadSettings(env.home) }).imported, 1)

  // Cancellazione del progetto e tombstone contro il reimport.
  const project = insertOrchestrationFixture(db, {
    projectId: 'proj:del', pseudonym: 'proj_del', rootHash: 'c'.repeat(64),
    threadId: 'thread:del', chat: 'chat_del',
  })
  writeEventLines(fileFor(env.home, project.pseudonym, 'req_del'), directStream({
    decisionId: 'dec_del', requestGroupId: 'req_del', at: '2099-01-02T13:00:00Z',
  }))
  assert.equal(importSmart({ db, codexHome: env.home, settings: loadSettings(env.home) }).imported, 1)
  assert.equal(readSmartDecisions(db, { projectKey: project.pseudonym }).length, 1)
  deleteProjectData(db, project.projectId)
  assert.equal(readSmartDecisions(db, { projectKey: project.pseudonym }).length, 0)
  assert.equal(isExcluded(db, 'smart_project', project.pseudonym), true)
  const afterProjectDelete = importSmart({ db, codexHome: env.home, settings: loadSettings(env.home) })
  assert.equal(afterProjectDelete.excluded >= 1, true)
  assert.equal(readSmartDecisions(db, { projectKey: project.pseudonym }).length, 0)

  // Retention su decisioni già importate.
  writeEventLines(fileFor(env.home, 'proj_ret', 'req_ret'), directStream({
    decisionId: 'dec_ret', requestGroupId: 'req_ret', at: '2099-01-03T14:00:00Z',
  }))
  assert.equal(importSmart({ db, codexHome: env.home, settings: loadSettings(env.home) }).imported, 1)
  deleteByFilter(db, { beforeIso: '2099-01-03T14:30:00Z' })
  assert.equal(readSmartDecisions(db, { projectKey: 'proj_ret' }).length, 0)
  const afterRetention = importSmart({
    db, codexHome: env.home, settings: loadSettings(env.home), filters: { projectKey: 'proj_ret' },
  })
  assert.equal(afterRetention.imported, 0)
  assert.equal(readSmartDecisions(db, { projectKey: 'proj_ret' }).length, 0)
  assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name='smart_decisions'").get() ? true : false, true)

  // Cancellazione completa: nessuna riga Smart sopravvive né ricompare al replay.
  writeEventLines(fileFor(env.home, 'proj_all', 'req_all'), directStream({
    decisionId: 'dec_all', requestGroupId: 'req_all', at: '2099-01-04T14:00:00Z',
  }))
  assert.equal(importSmart({ db, codexHome: env.home, settings: loadSettings(env.home) }).imported, 1)
  deleteByFilter(db, { all: true })
  assert.equal(db.prepare('SELECT count(*) AS c FROM smart_decisions').get().c, 0)
  assert.equal(db.prepare('SELECT count(*) AS c FROM smart_events').get().c, 0)
  const afterAll = importSmart({ db, codexHome: env.home, settings: loadSettings(env.home) })
  assert.equal(afterAll.imported, 0)
  assert.equal(db.prepare('SELECT count(*) AS c FROM smart_decisions').get().c, 0)
})

test('SD-06 · database non disponibile restituisce stato degradato senza scrivere', async t => {
  const env = sandbox(t)
  saveSettings({ sources: { smart: true } }, env.home)
  writeEventLines(fileFor(env.home, 'proj_demo', 'req_direct_1'), directStream())
  const db = await openDb(env)
  const settings = loadSettings(env.home)
  db.exec('PRAGMA query_only = ON;')
  const result = importSmart({ db, codexHome: env.home, settings })
  assert.equal(result.degraded, true)
  assert.equal(result.imported, 0)
  assert.equal(db.prepare('SELECT count(*) AS c FROM smart_decisions').get().c, 0)
  db.exec('PRAGMA query_only = OFF;')
  assert.equal(importSmart({ db, codexHome: env.home, settings }).imported, 1)
  db.close()
  const closed = importSmart({ db, codexHome: env.home, settings })
  assert.equal(closed.degraded, true)
  assert.equal(closed.imported, 0)
})
