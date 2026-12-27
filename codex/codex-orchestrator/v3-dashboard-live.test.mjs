// Ticket V3-08 — Prove end-to-end della dashboard live "Lavoro in corso" e
// del risparmio a 3 modalità esposti via HTTP.
//
// Copertura:
// - `GET /api/live` — snapshot completo, parità esatta con la CLI
//   (`cxo analytics live`), protezione localhost/origin come le altre
//   rotte `/api/*`;
// - `GET /api/savings` — riepilogo del risparmio 3 modalità, parità esatta
//   con la CLI (`cxo analytics savings`) e valori identici a
//   `computeSavingsSummary`;
// - SSE `GET /api/events` — evento incrementale `live_update` quando un
//   ticket passa da `running` a `verified`, senza ricaricare nulla;
// - stato vuoto pulito quando non c'è lavoro attivo;
// - privacy: zero prompt, contenuti di file, trascrizioni, credenziali o
//   segreti, sia nello snapshot sia nel payload incrementale.
//
// Tutto è deterministico e offline: server effimero su 127.0.0.1:0 in
// directory temporanee isolate, nessun accesso a dati reali.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'

import { createDashboardServer } from './plugins/codex-orchestrator/analytics/server/http.mjs'
import { runUxAnalyticsCli } from './plugins/codex-orchestrator/analytics/ux-cli.mjs'
import {
  summarizeLiveSnapshot,
  auditLiveSnapshotPrivacy,
  LIVE_SNAPSHOT_KIND,
  LIVE_EMPTY_HINT,
} from './plugins/codex-orchestrator/analytics/metrics/live.mjs'
import { openAnalyticsDb } from './plugins/codex-orchestrator/analytics/storage/db.mjs'
import { resolveAnalyticsPaths } from './plugins/codex-orchestrator/analytics/paths.mjs'
import { savePricingConfig } from './plugins/codex-orchestrator/analytics/metrics/costs.mjs'

const PLAN_ID = 'v3-08-live'
const PLAN_TITLE = 'Piano sintetico V3-08'
const TICKETS = [
  { id: 'T-01', title: 'Contratti live', phase: 'F0', status: 'completed' },
  { id: 'T-02', title: 'Endpoint /api/live', phase: 'F1', status: 'completed' },
  { id: 'T-03', title: 'SSE live_update', phase: 'F1', status: 'running' },
  { id: 'T-04', title: 'Pannello risparmio', phase: 'F1', status: 'running' },
  { id: 'T-05', title: 'HELP e blocchi', phase: 'F1', status: 'blocked' },
  { id: 'T-06', title: 'Vista vuota', phase: 'F2', status: 'pending' },
  { id: 'T-07', title: 'Responsive', phase: 'F2', status: 'pending' },
  { id: 'T-08', title: 'Documentazione', phase: 'F3', status: 'pending' },
]

// Marcatori sintetici che non devono mai comparire in alcuna risposta.
const PRIVATE_SENTINELS = [
  'PROMPT SEGRETO V3-08',
  'TRASCRIZIONE RISERVATA V3-08',
  'contenuto file riservato V3-08',
  'sk-v3-08-segreto',
  'thread-worker-t03-raw',
]

function sha256(value) {
  return createHash('sha256').update(String(value)).digest('hex')
}

function minutesAgo(minutes) {
  return new Date(Date.now() - minutes * 60000).toISOString()
}

function closeTo(actual, expected, label, epsilon = 1e-9) {
  assert.ok(Number.isFinite(actual), `${label}: atteso numero finito, ricevuto ${actual}`)
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `${label}: atteso ${expected}, ricevuto ${actual}`,
  )
}

function writeJson(file, value) {
  fs.mkdirSync(dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', 'utf8')
}

function makeWorkspace(t, prefix) {
  const base = fs.mkdtempSync(join(os.tmpdir(), prefix))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const projectRoot = join(base, 'progetto-v3-08')
  const codexHome = join(base, 'codex-home')
  fs.mkdirSync(join(projectRoot, '.orchestrator', 'plans'), { recursive: true })
  fs.mkdirSync(join(projectRoot, '.orchestrator', 'runs'), { recursive: true })
  fs.mkdirSync(codexHome, { recursive: true })
  return { base, projectRoot, codexHome }
}

function startServer(t, ws) {
  return createDashboardServer({
    codexHome: ws.codexHome,
    port: 0,
    extraProjectRoots: [ws.projectRoot],
  }).then(server => {
    t.after(async () => { await server.close() })
    return server
  })
}

function liveRunFixture(runId, { workerThread, ticketId, phase, action, model, effort, updatedAt, finishedAt }) {
  return {
    run: runId,
    profile: 'Adaptive',
    role: 'develop',
    category: 'coding',
    complexity: 2,
    risk: 1,
    uncertainty: 1,
    score: 3,
    rev: 2,
    attempt: 1,
    action,
    workerThread,
    ticketId,
    phase,
    routes: [{ model, effort }],
    supervisor: { model: 'gpt-6.3-astra', effort: 'medium' },
    mode: 'hybrid',
    startedAt: Date.now() - 30 * 60000,
    updatedAt: Date.parse(updatedAt),
    ...(finishedAt ? { finishedAt: Date.parse(finishedAt) } : {}),
    prompt: `PROMPT SEGRETO V3-08 per ${runId}`,
  }
}

function writeLiveFixtures({ projectRoot, codexHome }) {
  const plansDir = join(projectRoot, '.orchestrator', 'plans')
  const runsDir = join(projectRoot, '.orchestrator', 'runs')

  const phases = [...new Set(TICKETS.map(ticket => ticket.phase))]
  writeJson(join(plansDir, `${PLAN_ID}.json`), {
    schemaVersion: 1,
    planId: PLAN_ID,
    title: PLAN_TITLE,
    autonomyMode: 'full-until-blocked',
    useWorktrees: 'always',
    notes: 'PROMPT SEGRETO V3-08 nel campo notes',
    phases: phases.map(phaseId => ({
      phaseId,
      tickets: TICKETS.filter(ticket => ticket.phase === phaseId).map(ticket => ({
        ticketId: ticket.id,
        title: ticket.title,
        dependsOn: [],
        parallelGroup: null,
        files: [`src/${ticket.id.toLowerCase()}.mjs`],
        prompt: `PROMPT SEGRETO V3-08 per ${ticket.id}`,
      })),
    })),
  })
  writeJson(join(plansDir, `${PLAN_ID}.state.json`), {
    schemaVersion: 1,
    planId: PLAN_ID,
    tickets: Object.fromEntries(TICKETS.map(ticket => [ticket.id, ticket.status])),
    blocks: [{
      code: 'permission_denied',
      ticketId: 'T-05',
      detail: 'TRASCRIZIONE RISERVATA V3-08',
    }],
    content: 'contenuto file riservato V3-08',
  })

  writeJson(join(runsDir, 'run-t03.json'), liveRunFixture('run-t03', {
    workerThread: 'thread-worker-t03-raw',
    ticketId: 'T-03',
    phase: 'F1',
    action: 'spawn',
    model: 'deepseek/deepseek-v4.1-flash',
    effort: 'max',
    updatedAt: minutesAgo(2),
  }))
  writeJson(join(runsDir, 'run-t04.json'), liveRunFixture('run-t04', {
    workerThread: 'thread-worker-t04-raw',
    ticketId: 'T-04',
    phase: 'F1',
    action: 'spawn',
    model: 'deepseek/deepseek-v4.1-flash',
    effort: 'max',
    updatedAt: minutesAgo(3),
  }))
  writeJson(join(runsDir, 'run-t05.json'), liveRunFixture('run-t05', {
    workerThread: 'thread-worker-t05-raw',
    ticketId: 'T-05',
    phase: 'F1',
    action: 'blocked',
    model: 'deepseek/deepseek-v4.1-flash',
    effort: 'max',
    updatedAt: minutesAgo(1),
  }))
  fs.writeFileSync(join(runsDir, 'run-t05.events.jsonl'), [
    JSON.stringify({
      v: 2, run: 'run-t05', rev: 0, type: 'start', attempt: 1, action: 'spawn',
      at: Date.parse(minutesAgo(5)),
    }),
    JSON.stringify({
      v: 2, run: 'run-t05', rev: 1, type: 'help', helpId: 'H1', action: 'guide',
      attempt: 1, workerThreadHash: 'b'.repeat(64), turnId: null, cost: null,
      blocking: true, at: Date.parse(minutesAgo(1)),
    }),
  ].join('\n') + '\n', 'utf8')

  writeJson(join(projectRoot, '.orchestrator', 'worktrees-state.json'), {
    schemaVersion: 1,
    note: 'PROMPT SEGRETO V3-08 nel worktrees-state',
    worktrees: [
      {
        id: 'wt-t03', ticketId: 'T-03', branch: 'cxo/v3-08-live/T-03', plan: PLAN_ID,
        baseCommit: null, status: 'active',
        createdAt: minutesAgo(10), updatedAt: minutesAgo(2),
      },
      {
        id: 'wt-t04', ticketId: 'T-04', branch: 'cxo/v3-08-live/T-04', plan: PLAN_ID,
        baseCommit: null, status: 'active',
        createdAt: minutesAgo(10), updatedAt: minutesAgo(3),
      },
      {
        id: 'wt-t05', ticketId: 'T-05', branch: 'cxo/v3-08-live/T-05', plan: PLAN_ID,
        baseCommit: null, status: 'active',
        createdAt: minutesAgo(9), updatedAt: minutesAgo(1),
      },
    ],
  })

  const projectKey = sha256(resolve(projectRoot))
  writeJson(join(codexHome, 'orchestrator', 'review-loops', projectKey, 'campagna-v308', 'snapshot.json'), {
    campaignId: 'campagna-v308',
    state: 'fixing',
    campaignRev: 3,
    round: 1,
    fixPass: 0,
    startedAt: minutesAgo(60),
    at: minutesAgo(2),
    budget: { allowed: true },
    settings: { blockingSeverities: ['P0', 'P1'] },
    findings: [
      { findingId: 'F-1', severity: 'P1', classification: 'open', title: 'contenuto file riservato V3-08' },
    ],
    charges: [{ tokens: 10000, cost: 0.5, currency: 'USD', kind: 'reported' }],
    transcript: 'TRASCRIZIONE RISERVATA V3-08 con sk-v3-08-segreto',
  })

  const continuityKey = `project_${sha256(fs.realpathSync(projectRoot)).slice(0, 32)}`
  writeJson(join(codexHome, 'orchestrator', 'ux-continuity', 'v1', 'state.json'), {
    schemaVersion: 1,
    kind: 'cxo-ux-continuity-state',
    revision: 1,
    updatedAt: minutesAgo(1),
    snapshots: {
      snap_1: {
        prompt: 'PROMPT SEGRETO V3-08 di continuità',
        transcript: 'TRASCRIZIONE RISERVATA V3-08',
      },
    },
    codes: {},
    preferences: {},
    identityWarnings: {},
    segments: [{
      schemaVersion: 1,
      kind: 'cxo-ux-supervision-segment',
      segmentId: 'seg_v308',
      projectKey: continuityKey,
      route: { provider: 'openai', model: 'gpt-6.3-astra', effort: 'medium' },
      startedAt: minutesAgo(30),
      endedAt: null,
      tokens: 1000,
      cost: null,
      outcome: null,
    }],
  })
}

function seedSavingsDb(codexHome) {
  return openAnalyticsDb(resolveAnalyticsPaths(codexHome).analyticsDir).then(db => {
    try {
      db.prepare(`
        INSERT INTO runs(run_id, profile, role, category, complexity, score, effective_level,
          status, started_at, updated_at, finished_at)
        VALUES ('run-v308-1', 'Adaptive', 'develop', 'coding', 1, 2, 2, 'verified', ?, ?, ?)
      `).run(
        '2026-12-22T10:00:00.000Z',
        '2026-12-22T10:03:00.000Z',
        '2026-12-22T10:03:00.000Z',
      )
      db.prepare(`
        INSERT INTO attempts(run_id, attempt, stage, provider, observed_model, observed_effort,
          outcome, started_at, finished_at)
        VALUES ('run-v308-1', 1, 'initial', 'openai', 'gpt-6-luna', 'low', 'autonomous', ?, ?)
      `).run('2026-12-22T10:00:00.000Z', '2026-12-22T10:03:00.000Z')
      db.prepare(`
        INSERT INTO usage(id, source, granularity, run_id, attempt, at, provider, model, effort,
          input_tokens, output_tokens, total_tokens, reasoning_included)
        VALUES ('u-v308-1', 'codex-native', 'request', 'run-v308-1', 1, ?,
          'openai', 'gpt-6-luna', 'low', 9000, 1000, 10000, 1)
      `).run('2026-12-22T10:01:00.000Z')
    } finally {
      db.close()
    }
  })
}

// Approssima l'unicità ignorando lo snapshot temporale di generazione.
function normalizeGeneratedSnapshot(snapshot) {
  return { ...snapshot, generatedAt: null }
}

// ---------------------------------------------------------------------------
// SSE — client minimale per il canale `/api/events`.
// ---------------------------------------------------------------------------

function openSse(url) {
  return new Promise((resolvePromise, reject) => {
    const req = http.get(url, res => {
      if (res.statusCode !== 200) {
        reject(new Error(`SSE status inatteso: ${res.statusCode}`))
        return
      }
      res.setEncoding('utf8')
      const state = { buffer: '', events: [], waiters: [], closed: false }
      const deliver = event => {
        const waiterIndex = state.waiters.findIndex(waiter => waiter.name === event.event)
        if (waiterIndex >= 0) {
          const [waiter] = state.waiters.splice(waiterIndex, 1)
          clearTimeout(waiter.timer)
          waiter.resolve(event.data)
          return
        }
        state.events.push(event)
      }
      state.waitFor = (name, timeoutMs = 10000) => {
        const existingIndex = state.events.findIndex(event => event.event === name)
        if (existingIndex >= 0) {
          const [found] = state.events.splice(existingIndex, 1)
          return Promise.resolve(found.data)
        }
        return new Promise((resolveWait, rejectWait) => {
          const timer = setTimeout(() => {
            const index = state.waiters.findIndex(waiter => waiter.timer === timer)
            if (index >= 0) state.waiters.splice(index, 1)
            rejectWait(new Error(`Timeout in attesa dell'evento SSE "${name}"`))
          }, timeoutMs)
          state.waiters.push({ name, resolve: resolveWait, timer })
        })
      }
      state.close = () => {
        state.closed = true
        try { req.destroy() } catch {}
      }
      res.on('data', chunk => {
        state.buffer += chunk
        let index
        while ((index = state.buffer.indexOf('\n\n')) >= 0) {
          const raw = state.buffer.slice(0, index)
          state.buffer = state.buffer.slice(index + 2)
          let name = 'message'
          const dataLines = []
          for (const line of raw.split('\n')) {
            if (line.startsWith('event:')) name = line.slice(6).trim()
            else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart())
          }
          let data = dataLines.join('\n')
          try { data = JSON.parse(data) } catch {}
          deliver({ event: name, data })
        }
      })
      resolvePromise(state)
    })
    req.on('error', reject)
  })
}

function rawRequest(port, { path, method = 'GET', host = null, origin = null }) {
  return new Promise((resolvePromise, reject) => {
    const headers = {}
    if (host) headers.Host = host
    if (origin) headers.Origin = origin
    const req = http.request({
      host: '127.0.0.1',
      port,
      path,
      method,
      headers,
      setHost: host === null,
    }, res => {
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('end', () => resolvePromise({
        status: res.statusCode,
        body: Buffer.concat(chunks).toString('utf8'),
      }))
    })
    req.on('error', reject)
    req.end()
  })
}

// ---------------------------------------------------------------------------
// GET /api/live
// ---------------------------------------------------------------------------

test('V3-08 — GET /api/live: snapshot live, conteggi, HELP e parità con la CLI', async t => {
  const ws = makeWorkspace(t, 'cxo-v3-08-live-')
  writeLiveFixtures(ws)
  const server = await startServer(t, ws)

  const resp = await fetch(`${server.url}/api/live`)
  assert.equal(resp.status, 200)
  const snapshot = await resp.json()

  assert.equal(snapshot.kind, LIVE_SNAPSHOT_KIND)
  assert.equal(snapshot.schemaVersion, 1)
  assert.equal(snapshot.active, true)
  assert.equal(snapshot.connection.state, 'live')
  assert.equal(snapshot.connection.label, 'Live')
  assert.equal(snapshot.plan.planId, PLAN_ID)
  assert.equal(snapshot.plan.currentPhase, 'F1')
  assert.deepEqual(
    {
      total: snapshot.plan.tickets.total,
      completed: snapshot.plan.tickets.completed,
      running: snapshot.plan.tickets.running,
      blocked: snapshot.plan.tickets.blocked,
      pending: snapshot.plan.tickets.pending,
      failed: snapshot.plan.tickets.failed,
    },
    { total: 8, completed: 2, running: 2, blocked: 1, pending: 3, failed: 0 },
  )

  // Ticket arricchiti: worker pseudonimizzato, modello/effort, worktree e HELP.
  const t03 = snapshot.plan.tickets.items.find(ticket => ticket.id === 'T-03')
  assert.equal(t03.status, 'running')
  assert.match(t03.workerRef, /^w_[0-9a-f]{12}$/)
  assert.equal(t03.model, 'deepseek/deepseek-v4.1-flash')
  assert.equal(t03.effort, 'max')
  assert.equal(t03.worktreeId, 'wt-t03')
  assert.equal(t03.worktreeStatus, 'active')
  const t05 = snapshot.plan.tickets.items.find(ticket => ticket.id === 'T-05')
  assert.equal(t05.helpId, 'H1')

  // Subagenti: tre worker distinti.
  assert.equal(snapshot.subagents.total, 3)
  assert.equal(snapshot.subagents.workers, 3)
  assert.equal(snapshot.subagents.coordinators, 0)
  assert.equal(snapshot.subagents.reviewers, 0)

  // HELP H1 aperto sul ticket bloccato T-05.
  assert.equal(snapshot.openHelp.length, 1)
  assert.equal(snapshot.openHelp[0].id, 'H1')
  assert.equal(snapshot.openHelp[0].ticketId, 'T-05')
  assert.equal(snapshot.openHelp[0].blocking, true)

  // Worktree paralleli e campagne review.
  assert.equal(snapshot.worktrees.available, true)
  assert.equal(snapshot.worktrees.byStatus.active, 3)
  assert.equal(snapshot.reviews.available, true)
  assert.equal(snapshot.reviews.activeCampaignId, 'campagna-v308')
  assert.equal(snapshot.supervision.available, true)

  // Parità esatta HTTP ↔ CLI (`cxo analytics live`) a meno del timestamp
  // di generazione, che per contratto è lo snapshot corrente.
  const cliSnapshot = await runUxAnalyticsCli(['live'], {
    codexHome: ws.codexHome,
    root: ws.projectRoot,
  })
  assert.deepEqual(
    normalizeGeneratedSnapshot(cliSnapshot),
    normalizeGeneratedSnapshot(snapshot),
  )
  const compactCli = await runUxAnalyticsCli(['live', '--compact'], {
    codexHome: ws.codexHome,
    root: ws.projectRoot,
  })
  assert.equal(compactCli.kind, LIVE_SNAPSHOT_KIND)
  assert.equal(compactCli.active, true)
  assert.deepEqual(compactCli.openHelp.map(help => help.id), ['H1'])
  assert.ok(JSON.stringify(compactCli).length <= JSON.stringify(cliSnapshot).length)

  // Protezione localhost/origin condivisa con le altre rotte /api/*.
  const badHost = await rawRequest(server.port, { path: '/api/live', host: 'evil.example' })
  assert.equal(badHost.status, 403)
  const badOrigin = await rawRequest(server.port, {
    path: '/api/live',
    host: `127.0.0.1:${server.port}`,
    origin: 'http://evil.example',
  })
  assert.equal(badOrigin.status, 403)
  const goodHost = await rawRequest(server.port, {
    path: '/api/live',
    host: `127.0.0.1:${server.port}`,
  })
  assert.equal(goodHost.status, 200)
})

// ---------------------------------------------------------------------------
// GET /api/savings
// ---------------------------------------------------------------------------

test('V3-08 — GET /api/savings: 3 modalità, parità CLI/HTTP e valori del motore', async t => {
  const ws = makeWorkspace(t, 'cxo-v3-08-savings-')
  savePricingConfig({
    currency: 'USD',
    versions: [
      { provider: 'openai', model: 'gpt-6.3-astra', input_per_m: 10, cache_per_m: 2.5, output_per_m: 40, valid_from: '2026-01-01T00:00:00Z' },
      { provider: 'openai', model: 'gpt-6-luna', input_per_m: 1, cache_per_m: 0.25, output_per_m: 4, valid_from: '2026-01-01T00:00:00Z' },
    ],
  }, ws.codexHome)
  await seedSavingsDb(ws.codexHome)
  const server = await startServer(t, ws)

  const resp = await fetch(`${server.url}/api/savings?mode=all`)
  assert.equal(resp.status, 200)
  const summary = await resp.json()

  assert.equal(summary.mode, 'all')
  assert.deepEqual(Object.keys(summary.modes).sort(), ['external-only', 'hybrid', 'openai-only'])
  assert.equal(summary.baseline.key, 'astra-medium')
  assert.equal(summary.baseline.model, 'gpt-6.3-astra')
  assert.equal(summary.currency, 'USD')

  // Perimetro: un worker OpenAI su luna/low, 10.000 token.
  const openaiOnly = summary.modes['openai-only']
  assert.equal(openaiOnly.modeConsistent, true)
  assert.equal(openaiOnly.quotaOpenAiSavedPct, 0)
  assert.equal(openaiOnly.pricedPct, 100)
  closeTo(openaiOnly.actualCost, 0.013, 'actualCost luna/low')
  closeTo(openaiOnly.baselineCost, 0.13, 'baselineCost astra/medium')
  closeTo(openaiOnly.savingsAbsolute, 0.117, 'savingsAbsolute')
  closeTo(openaiOnly.savingsPct, 90, 'savingsPct')
  assert.equal(openaiOnly.isCostIncrease, false)

  // Metriche di efficienza richieste dal pannello.
  assert.equal(summary.efficiency.rootTurns, 0)
  assert.equal(summary.efficiency.coordinatorTurns, 0)
  assert.equal(summary.efficiency.workerTurns, 1)
  assert.equal(summary.efficiency.waitTurns, 0)

  // Parità esatta HTTP ↔ CLI (`cxo analytics savings --mode all`).
  const cliSummary = await runUxAnalyticsCli(['savings', '--mode', 'all'], {
    codexHome: ws.codexHome,
    root: ws.projectRoot,
  })
  assert.deepEqual(
    normalizeGeneratedSnapshot(cliSummary),
    normalizeGeneratedSnapshot(summary),
  )

  // Stessa parità per una modalità singola con baseline esplicita.
  const hybridResp = await fetch(`${server.url}/api/savings?mode=hybrid&baseline=astra-medium`)
  assert.equal(hybridResp.status, 200)
  const hybrid = await hybridResp.json()
  assert.equal(hybrid.mode, 'hybrid')
  assert.equal(hybrid.modeConsistent, false)
  assert.equal(hybrid.quotaOpenAiSavedPct, 0)
  const cliHybrid = await runUxAnalyticsCli(['savings', '--mode', 'hybrid', '--baseline', 'astra-medium'], {
    codexHome: ws.codexHome,
    root: ws.projectRoot,
  })
  assert.deepEqual(
    normalizeGeneratedSnapshot(cliHybrid),
    normalizeGeneratedSnapshot(hybrid),
  )

  // Modalità sconosciuta: rifiuto esplicito, nessun risultato inventato.
  const invalid = await fetch(`${server.url}/api/savings?mode=ibrida`)
  assert.equal(invalid.status, 400)
  const invalidBody = await invalid.json()
  assert.match(invalidBody.error, /Modalità risparmio sconosciuta/)
  await assert.rejects(
    runUxAnalyticsCli(['savings', '--mode', 'ibrida'], { codexHome: ws.codexHome }),
    /Modalità risparmio sconosciuta/,
  )
  const unknownBaseline = await fetch(`${server.url}/api/savings?mode=all&baseline=inesistente-top`)
  assert.equal(unknownBaseline.status, 400)
  assert.match((await unknownBaseline.json()).error, /Baseline sconosciuta/)
})

// ---------------------------------------------------------------------------
// SSE live_update
// ---------------------------------------------------------------------------

test('V3-08 — SSE live_update: ticket da running a verified senza ricaricare', async t => {
  const ws = makeWorkspace(t, 'cxo-v3-08-sse-')
  writeLiveFixtures(ws)
  const server = await startServer(t, ws)

  const sse = await openSse(`${server.url}/api/events`)
  t.after(() => sse.close())
  await sse.waitFor('connected')
  await new Promise(resolvePromise => setTimeout(resolvePromise, 100))

  // Il ticket T-03 è `running`: l'aggiornamento dello stato lo porta a
  // `verified` e deve produrre un evento incrementale `live_update`.
  const statePath = join(ws.projectRoot, '.orchestrator', 'plans', `${PLAN_ID}.state.json`)
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8'))
  assert.equal(state.tickets['T-03'], 'running')
  state.tickets['T-03'] = 'verified'
  writeJson(statePath, state)

  const event = await sse.waitFor('live_update', 10000)
  assert.equal(event.ok, true)
  assert.equal(event.kind, LIVE_SNAPSHOT_KIND)
  assert.equal(event.active, true)
  assert.equal(event.connection.state, 'live')
  assert.equal(event.summary.planId, PLAN_ID)
  assert.equal(event.summary.tickets.completed, 3)
  assert.equal(event.summary.tickets.running, 1)
  assert.equal(event.summary.tickets.blocked, 1)
  assert.equal(typeof event.revision, 'string')
  assert.equal(typeof event.generatedAt, 'string')

  // Privacy anche nel payload incrementale.
  const serialized = JSON.stringify(event)
  for (const sentinel of PRIVATE_SENTINELS) {
    assert.ok(!serialized.includes(sentinel), `marcatore privato nell'evento SSE: ${sentinel}`)
  }
  assert.equal(auditLiveSnapshotPrivacy(event).ok, true)

  // Lo snapshot HTTP riflette lo stesso stato aggiornato.
  const snapshot = await (await fetch(`${server.url}/api/live`)).json()
  assert.equal(snapshot.plan.tickets.completed, 3)
  assert.equal(snapshot.plan.tickets.running, 1)
  const t03 = snapshot.plan.tickets.items.find(ticket => ticket.id === 'T-03')
  assert.equal(t03.status, 'verified')

  // Un secondo aggiornamento (T-04 verified) produce un nuovo evento.
  const state2 = JSON.parse(fs.readFileSync(statePath, 'utf8'))
  state2.tickets['T-04'] = 'verified'
  writeJson(statePath, state2)
  const second = await sse.waitFor('live_update', 10000)
  assert.equal(second.summary.tickets.completed, 4)
  assert.equal(second.summary.tickets.running, 0)
})

// ---------------------------------------------------------------------------
// Stato vuoto e privacy
// ---------------------------------------------------------------------------

test('V3-08 — stato vuoto pulito e risparmio N/D (mai 0) senza lavoro attivo', async t => {
  const ws = makeWorkspace(t, 'cxo-v3-08-empty-')
  const server = await startServer(t, ws)

  const snapshot = await (await fetch(`${server.url}/api/live`)).json()
  assert.equal(snapshot.active, false)
  assert.equal(snapshot.connection.state, 'idle')
  assert.equal(snapshot.connection.label, LIVE_EMPTY_HINT)
  assert.equal(snapshot.connection.hint, LIVE_EMPTY_HINT)
  assert.equal(snapshot.plan, null)
  assert.deepEqual(snapshot.openHelp, [])
  assert.equal(snapshot.history.lastPlan, null)
  assert.equal(snapshot.history.lastRun, null)

  const compact = summarizeLiveSnapshot(snapshot)
  assert.equal(compact.ok, true)
  assert.equal(compact.active, false)
  assert.equal(compact.planId, null)
  assert.equal(compact.tickets, null)
  assert.equal(compact.connection.label, LIVE_EMPTY_HINT)

  const cliSnapshot = await runUxAnalyticsCli(['live'], {
    codexHome: ws.codexHome,
    root: ws.projectRoot,
  })
  assert.deepEqual(
    normalizeGeneratedSnapshot(cliSnapshot),
    normalizeGeneratedSnapshot(snapshot),
  )
  const compactCli = await runUxAnalyticsCli(['live', '--compact', '--json'], {
    codexHome: ws.codexHome,
    root: ws.projectRoot,
  })
  assert.equal(compactCli.active, false)
  assert.equal(compactCli.connection.label, LIVE_EMPTY_HINT)

  // Risparmio su perimetro vuoto: valori N/D, mai 0.
  const savings = await (await fetch(`${server.url}/api/savings?mode=all`)).json()
  assert.equal(savings.modes.hybrid.savingsAbsolute, null)
  assert.equal(savings.modes.hybrid.savingsPct, null)
  assert.equal(savings.modes.hybrid.quotaOpenAiSavedPct, null)
  assert.equal(savings.modes.hybrid.pricedPct, null)
  assert.equal(savings.modes['openai-only'].actualCost, null)
  assert.equal(savings.modes['external-only'].baselineCostUsd, null)
  assert.notEqual(savings.modes.hybrid.savingsAbsolute, 0)
  assert.equal(savings.efficiency.workerTurns, 0)
  assert.equal(savings.efficiency.turns.total, 0)
})

test('V3-08 — privacy: /api/live non espone prompt, contenuti, trascrizioni o segreti', async t => {
  const ws = makeWorkspace(t, 'cxo-v3-08-privacy-')
  writeLiveFixtures(ws)
  const server = await startServer(t, ws)

  const snapshot = await (await fetch(`${server.url}/api/live`)).json()
  const serialized = JSON.stringify(snapshot)
    + JSON.stringify(summarizeLiveSnapshot(snapshot))
  for (const sentinel of PRIVATE_SENTINELS) {
    assert.ok(!serialized.includes(sentinel), `marcatore privato presente nello snapshot: ${sentinel}`)
  }
  assert.ok(!serialized.includes('"detail"'))
  assert.ok(!serialized.includes('"transcript"'))
  assert.ok(!serialized.includes('"prompt"'))
  assert.ok(!serialized.includes('"content"'))

  // Verifica strutturale: nessuna chiave vietata in alcun livello.
  assert.deepEqual(auditLiveSnapshotPrivacy(snapshot), { ok: true, findings: [] })

  // Pseudonimizzazione: i thread worker non compaiono mai in chiaro.
  const workers = snapshot.subagents.items.filter(item => item.roleClass === 'worker')
  assert.ok(workers.length >= 1)
  for (const worker of workers) {
    assert.match(worker.ref, /^w_[0-9a-f]{12}$/)
  }
  assert.ok(!serialized.includes('thread-worker-t03-raw'))
  assert.ok(!serialized.includes('thread-worker-t04-raw'))
  assert.ok(!serialized.includes('thread-worker-t05-raw'))

  // La CLI espone esattamente la stessa proiezione ripulita.
  const cliSnapshot = await runUxAnalyticsCli(['live'], {
    codexHome: ws.codexHome,
    root: ws.projectRoot,
  })
  const cliSerialized = JSON.stringify(cliSnapshot)
  for (const sentinel of PRIVATE_SENTINELS) {
    assert.ok(!cliSerialized.includes(sentinel), `marcatore privato presente nella CLI: ${sentinel}`)
  }
  assert.equal(auditLiveSnapshotPrivacy(cliSnapshot).ok, true)
})

test('Panoramica — parseFilters days=today imposta inizio giornata locale', async () => {
  const { parseFilters } = await import('./plugins/codex-orchestrator/analytics/metrics/queries.mjs')
  const f = parseFilters({ days: 'today' })
  assert.equal(f.days, 'today')
  assert.ok(typeof f.from === 'string' && f.from.length > 0)
  const expectedStart = new Date()
  expectedStart.setHours(0, 0, 0, 0)
  assert.equal(Date.parse(f.from), expectedStart.getTime())
})

test('Listini — buildOpenRouterPricingPatch mappa modelli e preserva regole manuali', async () => {
  const {
    buildOpenRouterPricingPatch,
    mapModelToOpenRouterId,
    isZeroCostModel,
  } = await import('./plugins/codex-orchestrator/analytics/metrics/costs.mjs')
  assert.equal(mapModelToOpenRouterId('gpt-6.3-astra', 'openai'), 'openai/gpt-6.3-astra')
  assert.equal(mapModelToOpenRouterId('zai-coding/glm-5.3', 'zai-coding'), 'z-ai/glm-5.3')
  assert.equal(mapModelToOpenRouterId('opencode-go/gemini-4-argon-contributor', 'opencode-go'), 'google/gemini-4-argon')
  assert.equal(mapModelToOpenRouterId('openrouter/deepseek-flash-latest', 'openrouter'), 'deepseek/deepseek-v4.1-flash-1214')
  assert.equal(isZeroCostModel('codex-auto-review', 'openai'), true)
  assert.equal(isZeroCostModel('opencode-free/deepseek-v4.1-flash-free', 'opencode-free'), true)

  const patch = buildOpenRouterPricingPatch(
    [
      { id: 'openai/gpt-6.3-astra', pricing: { prompt: '0.000008', input_cache_read: '0.0000004', completion: '0.00004' } },
      { id: 'z-ai/glm-5.3', pricing: { prompt: '0.00000008', input_cache_read: '0.00000008', completion: '0.00000155' } },
    ],
    {
      observedModels: [
        { provider: 'zai-coding', model: 'zai-coding/glm-5.3' },
        { provider: 'openai', model: 'codex-auto-review' },
        { provider: 'custom', model: 'custom/manual-only' },
      ],
      existingPricing: {
        version: 1,
        currency: 'USD',
        versions: [
          { provider: 'custom', model: 'custom/manual-only', currency: 'USD', input_per_m: 1.5, cache_per_m: 0.2, output_per_m: 3.0 },
        ],
      },
      nowIso: '2026-12-23T19:00:00.000Z',
    },
  )
  const astra = patch.pricing.versions.find(v => v.model === 'gpt-6.3-astra')
  assert.equal(astra.input_per_m, 8)
  assert.equal(astra.cache_per_m, 0.4)
  assert.equal(astra.output_per_m, 40)
  const glm = patch.pricing.versions.find(v => v.model === 'zai-coding/glm-5.3')
  assert.equal(glm.input_per_m, 0.08)
  const autoRev = patch.pricing.versions.find(v => v.model === 'codex-auto-review')
  assert.equal(autoRev.input_per_m, 0)
  const manual = patch.pricing.versions.find(v => v.model === 'custom/manual-only')
  assert.equal(manual.input_per_m, 1.5)
})

test('Panoramica — GET /api/savings rispetta il parametro baseline', async t => {
  const ws = makeWorkspace(t, 'v3-08-baseline-')
  await seedSavingsDb(ws.codexHome)
  const server = await startServer(t, ws)
  const res = await rawRequest(server.port, { path: '/api/savings?mode=all&baseline=sol-medium' })
  assert.equal(res.status, 200)
  const body = JSON.parse(res.body)
  assert.equal(body.baseline.key, 'sol-medium')
  assert.match(body.baseline.label, /Sol/i)
})

test('3.2.2 · Astra più Approve for me: risparmio nullo, controlli separati e storico integro', async t => {
  const ws = makeWorkspace(t, 'cxo-approvals-')
  savePricingConfig({ currency: 'USD', versions: [
    { provider: 'openai', model: 'gpt-6.3-astra', input_per_m: 10, cache_per_m: 2.5, output_per_m: 40, valid_from: '2026-01-01T00:00:00Z' },
    { provider: 'openai', model: 'codex-auto-review', input_per_m: 0, cache_per_m: 0, output_per_m: 0, valid_from: '2026-01-01T00:00:00Z' },
  ] }, ws.codexHome)
  const db = await openAnalyticsDb(resolveAnalyticsPaths(ws.codexHome).analyticsDir)
  try {
    const insert = db.prepare(`INSERT INTO usage (id,source,granularity,at,provider,model,effort,
      input_tokens,output_tokens,total_tokens,reasoning_included)
      VALUES (?, 'codex-native','request','2026-12-22T10:01:00Z','openai',?,?,?,0,?,1)`)
    insert.run('astra', 'gpt-6.3-astra', 'medium', 1000, 1000)
    insert.run('approval', 'codex-auto-review', 'low', 204000, 204000)
  } finally { db.close() }
  const server = await startServer(t, ws)
  const get = async path => {
    const response = await fetch(server.url + '/api/' + path)
    assert.equal(response.status, 200, path)
    return response.json()
  }
  const summary = await get('savings?mode=all')
  const mode = summary.modes['openai-only']
  assert.equal(mode.totalTurns, 1)
  assert.equal(mode.actualCost, 0.01)
  assert.equal(mode.baselineCost, 0.01)
  assert.equal(mode.savingsAbsolute, 0)
  assert.equal(mode.savingsPct, 0)
  assert.equal(summary.autoReview.turns, 1)
  assert.equal(summary.autoReview.tokens, 204000)
  assert.equal(summary.autoReview.actual.byCurrency.USD, 0)
  assert.equal(summary.autoReview.baseline.byCurrency.USD, 2.04)
  const cli = await runUxAnalyticsCli(['savings', '--mode', 'all'], {
    codexHome: ws.codexHome, root: ws.projectRoot,
  })
  assert.deepEqual(normalizeGeneratedSnapshot(cli), normalizeGeneratedSnapshot(summary))
  for (const view of [await get('overview'), (await get('export/json')).overview]) {
    assert.equal(view.kpis.modelCalls, 2)
    assert.equal(view.kpis.totalTokens, 205000)
    assert.equal(view.kpis.savingsAbsolute, 0)
    assert.equal(view.savingsSummary.totalRequests, 1)
  }
  for (const method of ['constant_tokens', 'historical_effort']) {
    const costs = await get('costs?mode=' + method)
    const astra = costs.comparisons.find(item => item.baseline === 'astra-medium')
    assert.equal(astra.totalRequests, 1)
    assert.equal(astra.savingsAbsolute, 0)
    assert.equal(costs.byModel.length, 2)
  }
  assert.equal((await get('savings?model=gpt-6.3-astra')).autoReview.turns, 0)
  const only = await get('savings?model=codex-auto-review')
  assert.equal(only.modes['openai-only'].savingsAbsolute, null)
  assert.equal(only.autoReview.turns, 1)
})

test('3.2.2 · attività verificata: i token di approvazione non sono lavoro del worker', async t => {
  const ws = makeWorkspace(t, 'cxo-task-review-')
  savePricingConfig({ currency: 'USD', versions: [
    { provider: 'openai', model: 'gpt-6.3-astra', input_per_m: 10, cache_per_m: 2.5, output_per_m: 40, valid_from: '2026-01-01T00:00:00Z' },
    { provider: 'openai', model: 'gpt-6-luna', input_per_m: 1, cache_per_m: 0.25, output_per_m: 4, valid_from: '2026-01-01T00:00:00Z' },
    { provider: 'openai', model: 'codex-auto-review', input_per_m: 8, cache_per_m: 1, output_per_m: 20, valid_from: '2026-01-01T00:00:00Z' },
  ] }, ws.codexHome)
  await seedSavingsDb(ws.codexHome)
  const db = await openAnalyticsDb(resolveAnalyticsPaths(ws.codexHome).analyticsDir)
  try {
    db.prepare(`INSERT INTO usage (id,source,granularity,run_id,attempt,at,provider,model,effort,
      input_tokens,output_tokens,total_tokens,reasoning_included)
      VALUES ('approval','codex-native','request','run-v308-1',1,'2026-12-22T10:01:02Z',
        'openai','codex-auto-review','low',5000,0,5000,1)`).run()
  } finally { db.close() }
  const server = await startServer(t, ws)
  const response = await fetch(server.url + '/api/costs?mode=per_verified_task')
  assert.equal(response.status, 200)
  const costs = await response.json()
  const astra = costs.comparisons.find(item => item.baseline === 'astra-medium')
  assert.equal(astra.workerTokensIncluded, 10000)
  assert.equal(astra.totalRequests, 1)
  assert.equal(astra.actualEquivalent, 0.013)
  assert.equal(astra.baselineEquivalent, 0.13)
  assert.equal(astra.savingsAbsolute, 0.117)
})
