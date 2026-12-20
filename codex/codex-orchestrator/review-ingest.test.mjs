import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appendEvent, readCampaign } from './plugins/codex-orchestrator/review/store.mjs'
import { resolveAnalyticsPaths, projectRootHash } from './plugins/codex-orchestrator/analytics/paths.mjs'
import { loadSettings, saveSettings } from './plugins/codex-orchestrator/analytics/settings.mjs'
import { openAnalyticsDb, migrateDb, deleteByFilter } from './plugins/codex-orchestrator/analytics/storage/db.mjs'
import { importOrchestrator } from './plugins/codex-orchestrator/analytics/sources/orchestrator.mjs'
import { importReviewLoops, readReviewLoops } from './plugins/codex-orchestrator/analytics/sources/review-loop.mjs'

const trace = JSON.parse(fs.readFileSync(new URL('./fixtures/review-loop/contracts/transitions.json', import.meta.url)))
const encode = events => events.map(e => JSON.stringify(e) + '\n').join('')

async function fixture(t) {
  const temp = fs.mkdtempSync(join(tmpdir(), 'arl-ingest-'))
  const home = join(temp, 'home'), root = join(temp, 'project')
  const old = process.env.CODEX_HOME
  process.env.CODEX_HOME = home
  let db
  t.after(() => {
    db?.close()
    if (old === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = old
    fs.rmSync(temp, { recursive: true, force: true })
  })
  fs.mkdirSync(root)
  const projectKey = projectRootHash(root)
  const options = { home, projectKey, campaignId: 'privatePerson' }
  const events = trace.map(({ event }, i) => ({
    ...event, campaignId: options.campaignId, eventId: options.campaignId + '-E' + (i + 1),
    at: new Date(Date.now() - (10 - i) * 1000).toISOString(),
  }))
  events[3].coverage[0] = { ...events[3].coverage[0], proofRef: 'privateToken' }
  events[3].findingIds = ['secretA', 'secretB', 'secretC']
  events[6].reason = 'privateKey'
  for (const event of events) appendEvent({ ...options, event })
  const file = join(home, 'orchestrator', 'review-loops', projectKey, options.campaignId, 'events.jsonl')
  db = await openAnalyticsDb(resolveAnalyticsPaths(home).analyticsDir)
  const settings = loadSettings(home)
  const context = { db, codexHome: home, settings, extraProjectRoots: [root] }
  importOrchestrator(context)
  const { id: projectId } = db.prepare('SELECT id FROM projects').get()
  const sync = (patch = {}) => importReviewLoops({ ...context, settings: { ...settings, ...patch } })
  const read = (patch = {}) => readReviewLoops({ db, settings: { ...settings, ...patch } })
  const insertRun = () => db.prepare(`INSERT INTO runs (run_id,project_id,profile,role,category,status)
    VALUES ('review1',?,'Adaptive','review','coding','verified')`).run(projectId)
  return { db, file, projectId, options, events, sync, read, insertRun }
}

test('T34 · migrazione da v4 popolato e nessuna deduzione dallo storico', async t => {
  const { db, read, insertRun } = await fixture(t)
  insertRun()
  db.exec(`DROP VIEW review_coverage; DROP VIEW review_rounds; DROP VIEW review_findings;
    DROP VIEW review_finding_events; DROP TABLE review_run_findings; DROP TABLE review_run_links;
    DROP TABLE review_events; DROP TABLE review_campaigns;
    UPDATE schema_meta SET value='4' WHERE key='schema_version'`)
  assert.deepEqual(read(), [])
  assert.deepEqual(migrateDb(db), { from: 4, to: 5, migrated: true })
  assert.equal(migrateDb(db).migrated, false)
  assert.equal(db.prepare('SELECT status FROM runs').get().status, 'verified')
  assert.deepEqual(read(), [])
})

test('T34 · deduplicazione, inversione, pseudonimi, relazione molti-a-molti e run tardivo', async t => {
  const { db, file, events, sync, read, insertRun } = await fixture(t)
  fs.writeFileSync(file, encode([...events, events[3]].reverse()))
  assert.equal(sync().eventsImported, events.length)
  const expected = read()
  assert.equal(expected[0].state, 'accepted')
  assert.equal(expected[0].pendingRuns, 1)
  assert.doesNotMatch(JSON.stringify(expected), /private|secret|review1|proof1|AC1/)
  assert.equal(db.prepare('SELECT count(*) n FROM review_run_findings').get().n, 3)
  assert.equal(db.prepare('SELECT count(*) n FROM review_run_links').get().n, 1)
  assert.equal(db.prepare('SELECT status FROM review_coverage').get().status, 'pass')
  fs.writeFileSync(file, encode(events))
  assert.equal(sync().eventsImported, 0)
  assert.deepEqual(read(), expected)
  insertRun()
  assert.equal(sync().pendingRuns, 0)
  assert.equal(read()[0].events[3].reviewRunId, 'review1')
  assert.equal(sync().eventsImported, 0)
})

test('T34 · buco, riga incompleta, checkpoint e conflitto senza riscrittura', async t => {
  const { file, events, sync, read } = await fixture(t)
  fs.writeFileSync(file, encode([events[0], events[2]]))
  assert.equal(sync().anomalies, 1)
  assert.equal(read()[0].quality, 'gap')
  fs.writeFileSync(file, encode(events.slice(0, 3)) + '{')
  assert.equal(sync().eventsImported, 2)
  assert.equal(read()[0].quality, 'partial')
  assert.equal(read()[0].state, 'unknown')
  fs.writeFileSync(file, encode(events))
  assert.equal(sync().eventsImported, 4)
  assert.equal(read()[0].state, 'accepted')
  fs.appendFileSync(file, encode([{ ...events[0], audit: false }]))
  assert.equal(sync().anomalies, 1)
  assert.equal(read()[0].state, 'unknown')
  assert.equal(read()[0].events[0].audit, true)
})

test('T35 · consenso, fonte, esclusioni correnti e intervalli storici', async t => {
  const { options, events, sync, read } = await fixture(t)
  const excludedProjects = [options.projectKey]
  const interval = [{ from: events[2].at, until: events[3].at }]
  for (const patch of [{ enabled: false }, { syncPaused: true }, { sources: { orchestrator: false } },
    { excludedProjects }, { disabledIntervals: interval }, { orchestratorDisabledIntervals: interval },
    { excludedProjectIntervals: { [options.projectKey]: interval } }]) {
    assert.equal(sync(patch).eventsImported, 0)
    assert.deepEqual(read(), [])
  }
  saveSettings({ sources: { orchestrator: false } }, options.home)
  assert.ok(saveSettings({ sources: { orchestrator: true } }, options.home).orchestratorDisabledIntervals[0].until)
  sync()
  assert.deepEqual(read({ excludedProjects }), [])
  sync({ excludedProjects })
  assert.deepEqual(read(), [])
})

for (const filter of ['project', 'all', 'orchestrator', 'review-loop', 'retention']) {
  test('T35 · purge senza ricomparsa e registro operativo integro · ' + filter, async t => {
    const { db, projectId, options, sync, read } = await fixture(t)
    sync()
    assert.equal(read().length, 1)
    deleteByFilter(db, ({ project: { projectId }, all: { all: true },
      retention: { beforeIso: new Date().toISOString() } })[filter] || { source: filter })
    assert.deepEqual(read(), [])
    assert.equal(db.prepare('SELECT count(*) n FROM review_events').get().n, 0)
    assert.equal(sync().eventsImported, 0)
    assert.deepEqual(read(), [])
    assert.equal(readCampaign(options).snapshot.state, 'accepted')
  })
}

test('T35 · rifiuta hard link al registro', async t => {
  const { file, sync, read } = await fixture(t)
  fs.linkSync(file, file + '.link')
  assert.equal(sync().anomalies, 1)
  assert.deepEqual(read(), [])
})
