import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { appendEvent, readCampaign, listCampaigns, submitCommand, pruneCampaign, migrateEvent } from './plugins/codex-orchestrator/review/store.mjs'
import { buildManifest } from './plugins/codex-orchestrator/review/manifest.mjs'
import { nextState, toEvent } from './plugins/codex-orchestrator/review/contracts.mjs'

const trace = JSON.parse(fs.readFileSync(new URL('./fixtures/review-loop/contracts/transitions.json', import.meta.url)))
const [start, seal] = trace
function sandbox(t) {
  const temp = fs.mkdtempSync(join(tmpdir(), 'review-store-'))
  const home = join(temp, 'home')
  const old = process.env.CODEX_HOME
  process.env.CODEX_HOME = home
  t.after(() => {
    if (old === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = old
    fs.rmSync(temp, { recursive: true, force: true })
  })
  const roots = ['A', 'B'].map(id => ({ id, path: join(temp, id) }))
  for (const root of roots) fs.mkdirSync(root.path)
  const opts = { home, projectKey: 'P1', campaignId: start.event.campaignId }
  const dir = join(home, 'orchestrator', 'review-loops', opts.projectKey, opts.campaignId)
  return { opts, dir, roots, home }
}

test('replay prima della revisione, risposta originale e retention esplicita', t => {
  const { opts, dir } = sandbox(t)
  assert.deepEqual(listCampaigns(opts), [])
  assert.equal(readCampaign(opts).snapshot, null)
  assert.equal(fs.existsSync(opts.home), false)
  const results = trace.map(({ event }) => appendEvent({ ...opts, event }))
  assert.deepEqual(listCampaigns(opts), [opts.campaignId])
  fs.writeFileSync(join(dir, 'snapshot.json'), '{')
  assert.deepEqual(readCampaign(opts).snapshot, results.at(-1).snapshot)
  const replay = appendEvent({ ...opts, event: { ...start.event, at: seal.event.at } })
  assert.deepEqual(replay, { ...results[0], replayed: true })
  assert.throws(() => appendEvent({ ...opts, event: { ...start.event, audit: false } }), { code: 'COMMAND_CONFLICT' })
  assert.throws(() => appendEvent({ ...opts, event: { ...seal.event, commandId: 'stale' } }), { code: 'STALE_REVISION' })
  assert.equal(readCampaign(opts).events.length, trace.length)
  assert.equal(pruneCampaign({ ...opts, before: '2099-01-01' }), true)
  assert.deepEqual(listCampaigns(opts), [])
})

test('riduttore deterministico dopo crash, coda troncata e conflitto nel registro', t => {
  const { opts, dir } = sandbox(t)
  opts.reduceCampaign = (snapshot, command, at) => {
    const prev = snapshot ?? start.previous
    const event = toEvent(command, prev, at)
    return { events: [event], snapshot: { ...prev, campaignRev: event.campaignRev,
      state: nextState(prev, event), actions: [...(prev.actions ?? []), event.type] } }
  }
  const first = submitCommand({ ...opts, command: start.command })
  const file = join(dir, 'events.jsonl')
  fs.unlinkSync(join(dir, 'snapshot.json'))
  fs.appendFileSync(file, JSON.stringify(first.event) + '\n{"broken"')
  assert.equal(readCampaign(opts).partial, true)
  assert.equal(readCampaign(opts).events.length, 1)
  const second = submitCommand({ ...opts, command: seal.command })
  assert.deepEqual(readCampaign(opts).snapshot, second.snapshot)
  assert.deepEqual(second.snapshot.actions, ['campaign_started', 'snapshot_sealed'])
  assert.deepEqual(submitCommand({ ...opts, command: start.command }), { ...first, replayed: true })
  assert.equal(readCampaign(opts).partial, false)
  fs.appendFileSync(file, 'invalid\n')
  assert.throws(() => readCampaign(opts), { code: 'CORRUPT_LOG' })
  assert.throws(() => migrateEvent({ schemaVersion: 2 }), { code: 'UNSUPPORTED_SCHEMA' })
})

test('lease, lock vivo e recupero dopo uscita del processo proprietario', async t => {
  const { opts, dir } = sandbox(t)
  appendEvent({ ...opts, event: start.event, supervisorId: 'alpha' })
  assert.throws(() => appendEvent({ ...opts, event: seal.event, supervisorId: 'beta' }), { code: 'LEASE_HELD' })
  fs.writeFileSync(join(dir, 'lease.json'), JSON.stringify({ owner: 'alpha', expires: 0 }))
  const lock = join(dir, 'writer.lock')
  fs.mkdirSync(lock)
  const live = join(lock, process.pid + '-' + randomUUID())
  fs.writeFileSync(live, '')
  assert.throws(() => appendEvent({ ...opts, event: seal.event }), { code: 'LOCKED' })
  assert.ok(fs.existsSync(live))
  const child = spawn(process.execPath, ['-e', ''], { windowsHide: true })
  await new Promise((resolve, reject) => child.on('exit', resolve).on('error', reject))
  fs.renameSync(live, join(lock, child.pid + '-' + randomUUID()))
  assert.equal(appendEvent({ ...opts, event: seal.event, supervisorId: 'beta' }).replayed, false)
})

test('due processi concorrenti producono un solo avanzamento', async t => {
  const { opts } = sandbox(t)
  appendEvent({ ...opts, event: start.event })
  const url = new URL('./plugins/codex-orchestrator/review/store.mjs', import.meta.url)
  const write = commandId => new Promise((resolve, reject) => {
    const input = JSON.stringify({ ...opts, event: { ...seal.event, commandId } })
    const script = 'import {appendEvent} from ' + JSON.stringify(url.href) +
      '; try { appendEvent(' + input + ') } catch(e) { if (!["LOCKED","STALE_REVISION"].includes(e.code)) throw e; process.exitCode = 2 }'
    spawn(process.execPath, ['--input-type=module', '-e', script], { windowsHide: true, stdio: 'inherit' })
      .on('error', reject).on('exit', resolve)
  })
  assert.deepEqual((await Promise.all([write('a'), write('b')])).sort(), [0, 2])
  assert.equal(readCampaign(opts).events.length, 2)
})

function reserve(t) {
  const { opts, dir } = sandbox(t)
  appendEvent({ ...opts, event: { ...start.event, audit: false } })
  const worker = { ...seal.event, type: 'worker_reserved', reservationId: 'res', runId: 'run', phase: 'development',
    unitId: 'unit', round: 0, fixPass: 0, findingIds: [], estimate: { tokens: null, cost: null, currency: null, kind: 'unknown' } }
  delete worker.version
  appendEvent({ ...opts, event: worker })
  const event = (rev, type, fields) => ({ schemaVersion: 1, campaignId: opts.campaignId, at: worker.at,
    campaignRev: rev, eventId: opts.campaignId + '-E' + rev, commandId: 'cmd' + rev, type, ...fields })
  const finish = (rev, outcome) => event(rev, 'worker_finished', {
    reservationId: worker.reservationId, runId: worker.runId, usage: worker.estimate, outcome })
  return { opts, dir, worker, event, finish }
}

test('T25 rifiuta coppie errate e riuso anche nel replay', t => {
  const { opts, dir, worker, finish } = reserve(t)
  const done = finish(3, 'delivered')
  const mismatch = { ...done, runId: 'foreign' }
  const log = join(dir, 'events.jsonl')
  const reject = event => {
    const saved = fs.readFileSync(log)
    assert.throws(() => appendEvent({ ...opts, event }), { code: 'RESERVATION_CONFLICT' })
    assert.deepEqual(fs.readFileSync(log), saved)
    fs.appendFileSync(log, JSON.stringify(event) + '\n')
    assert.throws(() => readCampaign(opts), { code: 'RESERVATION_CONFLICT' })
    fs.writeFileSync(log, saved)
  }
  reject(mismatch)
  reject({ ...done, reservationId: 'foreign' })
  appendEvent({ ...opts, event: done })
  assert.equal(appendEvent({ ...opts, event: done }).replayed, true)
  reject(finish(4, 'cancelled'))
  const again = { ...worker, campaignRev: 4, commandId: 'again', eventId: opts.campaignId + '-E4' }
  reject({ ...again, runId: 'other' })
  reject({ ...again, reservationId: 'other' })
})

for (const outcome of ['unknown', 'timeout']) test('T25 riconcilia in pausa dopo ' + outcome, t => {
  const { opts, dir, worker, event, finish } = reserve(t)
  appendEvent({ ...opts, event: finish(3, outcome) })
  fs.unlinkSync(join(dir, 'snapshot.json'))
  assert.deepEqual(readCampaign(opts).pending, [worker])
  assert.throws(() => appendEvent({ ...opts, event: finish(4, 'cancelled') }), { code: 'VERIFY_WORKER' })
  appendEvent({ ...opts, event: event(4, 'paused', { reason: 'stop' }) })
  appendEvent({ ...opts, event: finish(5, 'cancelled') })
  assert.deepEqual(readCampaign(opts).pending, [])
  appendEvent({ ...opts, event: event(6, 'closed', { outcome: 'cancelled', reason: 'stop' }) })
  assert.equal(readCampaign(opts).snapshot.state, 'cancelled')
})

test('prenotazione senza ritorno e stop conservano il worker da verificare', t => {
  const { opts, dir, worker } = reserve(t)
  assert.deepEqual(readCampaign(opts).pending, [worker])
  const next = { campaignRev: 3, eventId: opts.campaignId + '-E3', commandId: 'other' }
  assert.throws(() => appendEvent({ ...opts, event: { ...worker, ...next, runId: 'r2', reservationId: 'res2' } }), { code: 'VERIFY_WORKER' })
  const stop = { ...next, schemaVersion: 1, campaignId: opts.campaignId, at: worker.at, type: 'closed', outcome: 'cancelled', reason: 'stop' }
  assert.throws(() => appendEvent({ ...opts, event: stop }), { code: 'VERIFY_WORKER' })
  assert.deepEqual(readCampaign(opts).pending, [worker])
  assert.equal(pruneCampaign({ ...opts, before: '2099-01-01' }), false)
  fs.appendFileSync(join(dir, 'events.jsonl'), JSON.stringify(stop) + '\n')
  assert.throws(() => readCampaign(opts), { code: 'VERIFY_WORKER' })
})

test('percorsi esterni, link e campi liberi rifiutati prima della scrittura', t => {
  const { opts, dir, roots } = sandbox(t)
  for (const projectKey of ['..', 'NUL', '/tmp', 'a:b', 'a\\b']) {
    assert.throws(() => readCampaign({ ...opts, projectKey }), { code: 'UNSAFE_PATH' })
  }
  assert.throws(() => appendEvent({ ...opts, home: roots[0].path, projectRoot: roots[0].path, event: start.event }), { code: 'UNSAFE_PATH' })
  assert.throws(() => appendEvent({ ...opts, event: { ...start.event, prompt: 'private' } }), { code: 'UNKNOWN_FIELD' })
  assert.equal(fs.existsSync(dir), false)
  appendEvent({ ...opts, event: start.event })
  fs.linkSync(join(dir, 'events.jsonl'), join(roots[1].path, 'outside'))
  assert.throws(() => readCampaign(opts), { code: 'UNSAFE_PATH' })
  fs.symlinkSync(roots[1].path, join(opts.home, 'orchestrator', 'review-loops', 'P2'), 'junction')
  assert.throws(() => readCampaign({ ...opts, projectKey: 'P2' }), { code: 'UNSAFE_PATH' })
})

test('T23 il manifest distingue sorgenti e file di segreti', t => {
  const { roots, home } = sandbox(t)
  const get = () => buildManifest({ roots, home }).version
  const empty = get()
  for (const name of ['token', 'tokens.json', 'api-token.txt', 'credentials.json', 'secrets.yaml', '.env.js', 'secret.key', 'tokens/token']) {
    const file = join(roots[0].path, name)
    fs.mkdirSync(dirname(file), { recursive: true })
    fs.writeFileSync(file, 'synthetic')
  }
  assert.equal(get(), empty)
  for (const name of ['tokens.mjs', 'token.js', 'token.c', 'token.kt', 'credentials.ts', 'secrets.rb', 'tokens/token.c']) {
    const file = join(roots[0].path, name)
    fs.mkdirSync(dirname(file), { recursive: true })
    const before = get()
    fs.writeFileSync(file, 'export default 1')
    const added = get()
    assert.notEqual(added, before)
    fs.writeFileSync(file, 'export default 2')
    assert.notEqual(get(), added)
  }
})

test('manifest ordinato multi-root, HEAD invariato, aggiunta, eliminazione ed esclusioni', t => {
  const { roots, home } = sandbox(t)
  fs.mkdirSync(join(roots[0].path, '.git'))
  const file = join(roots[0].path, 'example.js')
  fs.writeFileSync(file, 'first')
  const get = () => buildManifest({ roots, home })
  const initial = get()
  for (const name of ['.env.local', 'secret.key', 'credentials.json', '.git/HEAD']) {
    fs.writeFileSync(join(roots[0].path, name), 'sensitive')
  }
  fs.symlinkSync(roots[0].path, join(roots[1].path, 'linked'), 'junction')
  assert.deepEqual(buildManifest({ roots: roots.slice().reverse(), home }), initial)
  assert.doesNotMatch(JSON.stringify(initial), /example|first|sensitive/)
  fs.writeFileSync(file, 'second')
  assert.notEqual(get().version, initial.version)
  assert.equal(get().roots[1].version, initial.roots[1].version)
  fs.unlinkSync(file)
  assert.equal(get().roots[0].files.length, 0)
  fs.writeFileSync(join(roots[1].path, 'untracked.txt'), 'new')
  assert.notEqual(get().roots[1].version, initial.roots[1].version)
})
