import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import { dirname, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import {
  projectRootHash,
  resolveAnalyticsPaths,
} from './plugins/codex-orchestrator/analytics/paths.mjs'
import {
  deleteProjectData,
  openAnalyticsDb,
  readSmartDecisions,
} from './plugins/codex-orchestrator/analytics/storage/db.mjs'
import {
  saveSettings,
} from './plugins/codex-orchestrator/analytics/settings.mjs'
import { savePricingConfig } from './plugins/codex-orchestrator/analytics/metrics/costs.mjs'
import { smartProjectKeyForRoot } from './plugins/codex-orchestrator/analytics/smart-projects.mjs'
import {
  resolveSmartPaths,
  SMART_EXPORT_COLUMNS,
  validateAnalyticsProjection,
} from './plugins/codex-orchestrator/smart/contracts.mjs'
import {
  buildSmartDemo,
  getDemoPayload,
} from './plugins/codex-orchestrator/analytics/demo.mjs'
import {
  buildSmartAnalyticsProjection,
  createDashboardServer,
  runFullSync,
} from './plugins/codex-orchestrator/analytics/server/http.mjs'

const CLI_PATH = fileURLToPath(new URL('./plugins/codex-orchestrator/cli.mjs', import.meta.url))
const EVENTS_FIXTURE = JSON.parse(fs.readFileSync(
  new URL('./fixtures/smart-delegation/events.json', import.meta.url),
  'utf8'
))
const ECONOMICS_FIXTURE = JSON.parse(fs.readFileSync(
  new URL('./fixtures/smart-delegation/economics.json', import.meta.url),
  'utf8'
))
const DELEGATE_EVENTS = EVENTS_FIXTURE.streams
  .find(stream => stream.name === 'delegate_with_reconciliation').events

const clone = value => structuredClone(value)

function sandbox(t) {
  const root = fs.mkdtempSync(join(os.tmpdir(), 'cxo-smart-api-'))
  const home = join(root, 'codex-home')
  const projectA = join(root, 'project-a')
  const projectB = join(root, 'project-b')
  fs.mkdirSync(home, { recursive: true })
  fs.mkdirSync(projectA, { recursive: true })
  fs.mkdirSync(projectB, { recursive: true })
  const env = { root, home, projectA, projectB, dbs: [] }
  t.after(() => {
    for (const db of env.dbs) {
      try { db.close() } catch {}
    }
    try {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 25 })
    } catch {}
  })
  return env
}

async function openDb(env, options = {}) {
  const paths = resolveAnalyticsPaths(env.home)
  const db = await openAnalyticsDb(paths.analyticsDir, options)
  env.dbs.push(db)
  return db
}

test('F2 · decisione CLI direct, filtro progetto, esclusione e cancellazione', async t => {
  const env = sandbox(t)
  const setup = cliResult(['setup', 'apply', 'project', 'daily'], {
    cwd: env.projectA, codexHome: env.home,
  })
  assert.equal(setup.status, 0, setup.stderr)
  const input = {
    schemaVersion: 1, unitId: 'unit_legacy', requestGroupId: 'req_legacy',
    role: 'explore', category: 'analysis', complexity: 0, risk: 0, uncertainty: 0,
    independent: false, operation: 'inspect', requestedAction: 'auto',
    isolatable: true,
    permissions: { delegation: true, write: false, externalSend: true, independentReview: true },
    chat: null,
    estimates: { newContextTokens: { low: 100, high: 100 }, coordinationTokens: 0,
      reportTokens: 0, verificationTokens: 0 },
  }
  const host = {
    schemaVersion: 1,
    chat: { identity: 'unknown', idKnown: false, chatRef: null, route: null,
      configuredRoute: { provider: 'openai', model: 'gpt-6.3-astra', effort: 'medium' } },
    routes: [{ provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'low', status: 'available' }],
    capabilities: { canDelegate: true, canRead: true, canWrite: false, canIsolate: true, canReview: true, parallel: 2 },
    permissions: { externalSend: true, supervisorApproved: true, sensitiveTrusted: false,
      sessionConsent: false, automationAllowed: false },
  }
  const recorded = runCliJson(['smart', 'record', `--input=${JSON.stringify(input)}`,
    `--host=${JSON.stringify(host)}`, '--request=req_legacy', '--decision=dec_legacy'], {
    cwd: env.projectA, codexHome: env.home,
  })
  assert.equal(recorded.decision.action, 'direct')

  // Prima importazione senza registro progetti: la decisione resta con
  // project_id null, come i dati Smart prodotti prima del collegamento.
  saveSettings({ sources: { smart: true, orchestrator: false, codexNative: false,
    codexRouter: false }, excludedProjects: [] }, env.home)
  await runFullSync(env.home, [env.projectA])
  let db = await openDb(env)
  let rows = readSmartDecisions(db)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].projectId, null)
  db.close()

  saveSettings({ sources: { smart: true, orchestrator: true, codexNative: false,
    codexRouter: false } }, env.home)
  await runFullSync(env.home, [env.projectA])
  db = await openDb(env)
  const project = db.prepare('SELECT id, root_hash, pseudonym FROM projects WHERE root_hash = ?')
    .get(projectRootHash(env.projectA))
  assert.ok(project)
  rows = readSmartDecisions(db)
  assert.equal(rows[0].projectId, project.id)
  const byProject = buildSmartAnalyticsProjection(db, { project: project.id })
  assert.deepEqual(byProject.rows.map(row => row.decisionId), ['dec_legacy'])
  assert.throws(() => buildSmartAnalyticsProjection(db, { project: '' }),
    error => error.code === 'INVALID_SMART_FILTER')
  db.close()

  saveSettings({ excludedProjects: [project.root_hash] }, env.home)
  await runFullSync(env.home, [env.projectA])
  db = await openDb(env)
  assert.equal(readSmartDecisions(db).length, 0)
  db.close()

  saveSettings({ excludedProjects: [] }, env.home)
  await runFullSync(env.home, [env.projectA])
  db = await openDb(env)
  assert.equal(readSmartDecisions(db).length, 1)
  assert.equal(deleteProjectData(db, project.id).smartDecisionsRemoved, 1)
  assert.equal(readSmartDecisions(db).length, 0)
  db.close()
  await runFullSync(env.home, [env.projectA])
  db = await openDb(env)
  assert.equal(readSmartDecisions(db).length, 0)
  db.close()
})

function cliResult(args, { cwd, codexHome }) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd,
    env: { ...process.env, CODEX_HOME: codexHome, CODEX_THREAD_ID: '' },
    encoding: 'utf8',
  })
}

function runCliJson(args, options) {
  const res = cliResult(args, options)
  assert.equal(res.status, 0, `CLI fallita (${args.join(' ')}): ${res.stderr}\n${res.stdout}`)
  return JSON.parse(res.stdout)
}

function runCliText(args, options) {
  const res = cliResult(args, options)
  assert.equal(res.status, 0, `CLI fallita (${args.join(' ')}): ${res.stderr}\n${res.stdout}`)
  return res.stdout
}

function requestHttp(srv, path, { method = 'GET', headers = {} } = {}) {
  return new Promise((resolvePromise, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port: srv.port,
      path,
      method,
      headers,
      agent: false,
    }, res => {
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let json = null
        try { json = text ? JSON.parse(text) : null } catch {}
        resolvePromise({
          status: res.statusCode,
          headers: res.headers,
          text,
          json,
        })
      })
    })
    req.on('error', reject)
    req.end()
  })
}

function writeSmartStream(home, projectKey, requestGroupId, events) {
  const file = resolveSmartPaths(home, { projectKey, requestGroupId }).requestEventFile
  fs.mkdirSync(dirname(file), { recursive: true })
  fs.writeFileSync(
    file,
    events.map(event => JSON.stringify(event)).join('\n') + '\n',
    'utf8'
  )
  return file
}

function eventTime(hoursAgo, offsetMs = 0) {
  return new Date(Date.now() - hoursAgo * 3600 * 1000 + offsetMs).toISOString()
}

function delegateStream({
  decisionId,
  requestGroupId,
  runRef,
  at,
  externalTokens = 8500,
  setupVersion = 'daily-v1',
  category = 'analysis',
} = {}) {
  const events = clone(DELEGATE_EVENTS).slice(0, 3)
  const [decided, linked, finished] = events
  decided.decisionId = decisionId
  decided.requestGroupId = requestGroupId
  decided.eventId = `${decisionId}-E1`
  decided.revision = 1
  decided.at = at
  decided.supervisorRef = 'sup_api'
  decided.configVersion = setupVersion
  decided.category = category
  decided.runRef = null

  linked.decisionId = decisionId
  linked.requestGroupId = requestGroupId
  linked.eventId = `${decisionId}-E2`
  linked.revision = 2
  linked.at = new Date(Date.parse(at) + 1000).toISOString()
  linked.supervisorRef = 'sup_api'
  linked.configVersion = setupVersion
  linked.runRef = runRef
  linked.unitId = `unit_${decisionId}`
  linked.reservationId = `res_${decisionId}`
  linked.route = clone(decided.decision.route)
  linked.reportTokenLimit = decided.decision.reportTokenLimit
  linked.estimatedNetContextTokens = decided.decision.estimatedNetContextTokens
  linked.role = decided.role

  finished.decisionId = decisionId
  finished.requestGroupId = requestGroupId
  finished.eventId = `${decisionId}-E3`
  finished.revision = 3
  finished.at = new Date(Date.parse(at) + 2000).toISOString()
  finished.supervisorRef = 'sup_api'
  finished.configVersion = setupVersion
  finished.runRef = runRef
  finished.reservationId = linked.reservationId
  finished.observedExternalTokens = externalTokens
  return events
}

function insertThread(db, { id, pseudonym, projectId, at }) {
  db.prepare(`
    INSERT INTO threads (
      id, pseudonym, project_id, source, started_at, updated_at, is_orchestrated
    ) VALUES (?, ?, ?, 'orchestrator', ?, ?, 1)
  `).run(id, pseudonym, projectId, at, at)
}

function insertRun(db, { runId, projectId, threadId }) {
  db.prepare(`
    INSERT INTO runs (run_id, project_id, thread_id, profile, role, category, status)
    VALUES (?, ?, ?, 'Adaptive', 'explore', 'analysis', 'verified')
  `).run(runId, projectId, threadId)
  db.prepare(`
    INSERT INTO attempts (run_id, attempt, stage, worker_thread_id)
    VALUES (?, 1, 'initial', NULL)
  `).run(runId)
}

function insertUsage(db, {
  id,
  runId,
  projectId,
  tokens,
  at = new Date().toISOString(),
  provider = 'openai',
  model = 'gpt-6.3-astra',
  inputTokens = null,
  outputTokens = null,
}) {
  db.prepare(`
    INSERT INTO usage (
      id, source, granularity, project_id, run_id, attempt, at,
      provider, model, input_tokens, output_tokens, total_tokens, attribution_status
    ) VALUES (?, 'codex-native', 'request', ?, ?, 1, ?, ?, ?, ?, ?, ?, 'run')
  `).run(id, projectId, runId, at, provider, model, inputTokens, outputTokens, tokens)
}

function setBaseline(db, decisionId, referenceTokens, costsByCurrency) {
  db.prepare(`
    UPDATE smart_decisions
    SET reference_openai_tokens = ?, costs_by_currency_json = ?
    WHERE decision_id = ?
  `).run(referenceTokens, JSON.stringify(costsByCurrency), decisionId)
}

function median(values) {
  const sorted = [...values].sort((left, right) => left - right)
  return sorted[Math.floor(sorted.length / 2)]
}

function snapshotTree(root) {
  if (!fs.existsSync(root)) return []
  const rows = []
  const walk = dir => {
    for (const name of fs.readdirSync(dir).sort()) {
      const target = join(dir, name)
      const stat = fs.lstatSync(target)
      const rel = target.slice(root.length + 1)
      rows.push({
        path: rel,
        type: stat.isDirectory() ? 'dir' : (stat.isSymbolicLink() ? 'link' : 'file'),
        size: stat.size,
        mtimeMs: stat.mtimeMs,
      })
      if (stat.isDirectory()) walk(target)
    }
  }
  walk(root)
  return rows
}

test('SD-11 · demo Smart deterministica, canonica e non mutabile', () => {
  const first = buildSmartDemo()
  validateAnalyticsProjection(first)
  assert.deepEqual(first, ECONOMICS_FIXTURE.projection)
  assert.equal(first.summary.observedOpenAiTokens, 6500)
  assert.equal(first.summary.externalTokens, 10600)
  assert.equal(first.summary.deltaTokens, 6500)
  assert.equal(first.summary.reductionPct, 54.166666666666664)
  assert.equal(first.summary.coverage, 2 / 3)
  assert.equal(first.rows.find(row => row.decisionId === 'req_B').deltaTokens, -500)
  assert.equal(first.rows.find(row => row.decisionId === 'req_C').deltaTokens, null)
  assert.equal(first.costsByCurrency.EUR.economicDelta, 0.03)

  first.rows[0].observedOpenAiTokens = 0
  const second = buildSmartDemo()
  assert.deepEqual(second, ECONOMICS_FIXTURE.projection)
  assert.deepEqual(buildSmartDemo(), buildSmartDemo())

  const demo = getDemoPayload()
  assert.equal(demo.demo, true)
  assert.deepEqual(demo.smart, ECONOMICS_FIXTURE.projection)
})

test('F5/F6 · costi canonici end-to-end in riconciliazione, HTTP e CLI', async t => {
  const env = sandbox(t)
  await runFullSync(env.home, [env.projectA])
  const db = await openDb(env)
  const project = db.prepare('SELECT id, root_hash, pseudonym FROM projects WHERE root_hash = ?')
    .get(projectRootHash(env.projectA))
  const at = eventTime(1)
  insertThread(db, { id: 'thread_cost_a', pseudonym: 'chat_cost_a', projectId: project.id, at })
  insertRun(db, { runId: 'run_cost_a', projectId: project.id, threadId: 'thread_cost_a' })
  insertUsage(db, {
    id: 'usage_cost_openai', runId: 'run_cost_a', projectId: project.id,
    tokens: 3000, at, provider: 'openai', model: 'gpt-6.3-astra',
    inputTokens: 2000, outputTokens: 1000,
  })
  insertUsage(db, {
    id: 'usage_cost_external', runId: 'run_cost_a', projectId: project.id,
    tokens: 8500, at, provider: 'deepseek', model: 'deepseek-v4.1-flash',
    inputTokens: 5000, outputTokens: 3500,
  })
  db.close()
  writeSmartStream(env.home, smartProjectKeyForRoot(project.root_hash), 'req_cost_a', delegateStream({
    decisionId: 'cost_dec_a',
    requestGroupId: 'req_cost_a',
    runRef: 'run_cost_a',
    at,
    externalTokens: 8500,
    setupVersion: 'daily-v1',
    category: 'analysis',
  }))
  saveSettings({
    sources: { smart: true, orchestrator: false, codexNative: false, codexRouter: false },
    excludedProjects: [],
  }, env.home)
  savePricingConfig({
    currency: 'USD',
    versions: [
      { provider: 'openai', model: 'gpt-6.3-astra', currency: 'USD',
        input_per_m: 1, output_per_m: 2, valid_from: '2020-01-01T00:00:00.000Z' },
      { provider: 'deepseek', model: 'deepseek-v4.1-flash', currency: 'USD',
        input_per_m: 0.2, output_per_m: 0.4, valid_from: '2020-01-01T00:00:00.000Z' },
    ],
  }, env.home)
  await runFullSync(env.home, [env.projectA])

  const check = async () => {
    const current = await openDb(env)
    const stored = JSON.parse(current.prepare(
      'SELECT costs_by_currency_json FROM smart_decisions WHERE decision_id = ?'
    ).get('cost_dec_a').costs_by_currency_json)
    const projection = buildSmartAnalyticsProjection(current, { days: 30 })
    current.close()
    return { stored, projection }
  }
  let result = await check()
  assert.ok(Math.abs(result.stored.USD.observedOpenAi - 0.004) < 1e-12)
  assert.ok(Math.abs(result.stored.USD.external - 0.0024) < 1e-12)
  assert.equal(result.stored.USD.referenceOpenAi, null)
  assert.equal(result.stored.USD.complete, false)
  assert.equal(result.projection.summary.observedOpenAiTokens, 3000)
  assert.equal(result.projection.summary.externalTokens, 8500)
  assert.ok(Math.abs(result.projection.costsByCurrency.USD.observedOpenAi - 0.004) < 1e-12)
  assert.ok(Math.abs(result.projection.costsByCurrency.USD.external - 0.0024) < 1e-12)
  assert.equal(result.projection.costsByCurrency.USD.economicDelta, null)

  const srv = await createDashboardServer({ codexHome: env.home, port: 0 })
  try {
    const trust=await requestHttp(srv,'/api/hook-trust')
    assert.equal(trust.status,200)
    assert.equal(trust.json.status,'unknown')
    assert.equal(trust.json.trusted,null)
    assert.match(trust.json.advice,/Settings → Hooks/)
    const response = await requestHttp(srv, '/api/analytics/smart?days=30')
    assert.equal(response.status, 200)
    const cliProjection = runCliJson(['analytics', 'smart', '--days=30'], {
      cwd: env.projectA, codexHome: env.home,
    })
    assert.deepEqual(response.json, result.projection)
    assert.deepEqual(cliProjection, result.projection)
    const emptyFilter = await requestHttp(srv, '/api/analytics/smart?project=')
    assert.equal(emptyFilter.status, 400)
  } finally {
    await srv.close()
  }

  savePricingConfig({
    currency: 'USD',
    versions: [{ provider: 'openai', model: 'gpt-6.3-astra', currency: 'USD',
      input_per_m: 1, output_per_m: 2, valid_from: '2020-01-01T00:00:00.000Z' }],
  }, env.home)
  await runFullSync(env.home, [env.projectA])
  result = await check()
  assert.equal(result.stored.USD.external, null)
  assert.equal(result.stored.USD.complete, false)
  assert.equal(result.projection.summary.externalTokens, 8500)
  assert.equal(result.projection.costsByCurrency.USD.external, null)
})

function approxValue(actual, expected, epsilon = 1e-12) {
  assert.ok(Number.isFinite(actual), `atteso numero finito, ricevuto ${actual}`)
  assert.ok(Math.abs(actual - expected) <= epsilon, `atteso ${expected}, ricevuto ${actual}`)
}

function parseCsv(text) {
  const lines = text.replace(/\r\n$/, '').split('\r\n')
  const parseLine = line => {
    const cells = []
    let value = ''
    let quoted = false
    for (let i = 0; i < line.length; i++) {
      const char = line[i]
      if (quoted) {
        if (char === '"' && line[i + 1] === '"') {
          value += '"'
          i++
        } else if (char === '"') {
          quoted = false
        } else {
          value += char
        }
      } else if (char === '"') {
        quoted = true
      } else if (char === ',') {
        cells.push(value)
        value = ''
      } else {
        value += char
      }
    }
    cells.push(value)
    return cells
  }
  const headers = parseLine(lines[0] || '')
  return lines.slice(1).filter(Boolean).map(line => {
    const cells = parseLine(line)
    return Object.fromEntries(headers.map((header, index) => [header, cells[index] ?? '']))
  })
}

function insertCompositeProject(db, { id, pseudonym, rootHash, label, at }) {
  db.prepare(`
    INSERT INTO projects (
      id, pseudonym, root_hash, display_name, kind, included, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'folder', 1, ?, ?)
  `).run(id, pseudonym, rootHash, label, at, at)
}

function insertCompositeDecision(db, {
  projectKey, decisionId, requestGroupId, projectId, projectRef, conversationRef,
  at, referenceOpenAiTokens = null,
}) {
  db.prepare(`
    INSERT INTO smart_decisions (
      project_key, decision_id, request_group_id, supervisor_ref, algorithm_version,
      setup_version, action, reasons_json, score, level, provider, model, effort,
      confidence, role, category, complexity, risk, uncertainty, independent,
      estimates_json, estimate_provenance, estimate_coverage, coverage, created_at,
      updated_at, last_revision, terminal, final_event_id, outcome, verification,
      finished_at, observed_external_tokens, project_id, project_ref, conversation_ref,
      observed_openai_tokens, reference_openai_tokens, external_tokens,
      costs_by_currency_json, correlation_status
    ) VALUES (
      ?, ?, ?, 'sup_composite', 'smart-v1', 'daily-v1', 'delegate',
      '["isolated_context"]', 2, 2, 'deepseek', 'deepseek-v4.1-flash', 'high',
      'estimated', 'explore', 'analysis', 1, 1, 0, 0,
      '{}', 'input_inventory', 'complete', 'complete', ?, ?, 1, 1, ?,
      'verified', 'verified', ?, 0, ?, ?, ?, NULL, ?, 0, '{}', 'unresolved'
    )
  `).run(
    projectKey, decisionId, requestGroupId, at, at,
    `${projectKey}_${decisionId}_E1`, at, projectId, projectRef, conversationRef,
    referenceOpenAiTokens
  )
}

function insertCompositeWorker(db, {
  projectKey, decisionId, runRef, at,
}) {
  const suffix = `${projectKey}_${decisionId}`
  db.prepare(`
    INSERT INTO smart_workers (
      project_key, decision_id, run_ref, unit_id, attempt, reservation_id, role,
      provider, model, effort, report_token_limit, linked_at, linked_event_id,
      correlation_status
    ) VALUES (?, ?, ?, ?, 1, ?, 'explore', 'deepseek', 'deepseek-v4.1-flash',
      'high', 600, ?, ?, 'unresolved')
  `).run(
    projectKey, decisionId, runRef, `unit_${suffix}`, `res_${suffix}`,
    at, `${suffix}_E2`
  )
}

async function prepareCompositeProjects(t, env, { reverse = false } = {}) {
  const now = Date.now()
  const timestamp = minutesAgo => new Date(now - minutesAgo * 60000).toISOString()
  const projects = {
    A: {
      key: 'proj_alpha_key', id: 'proj:alpha', pseudonym: 'proj_alpha',
      rootHash: 'a'.repeat(64), label: 'Alpha sintetico',
      threadKey: 'thread_alpha', chat: 'chat_alpha', runKey: 'run_alpha',
      at: timestamp(120), tokens: 100, cost: 0.1,
    },
    B: {
      key: 'proj_beta_key', id: 'proj:beta', pseudonym: 'proj_beta',
      rootHash: 'b'.repeat(64), label: 'Beta sintetico',
      threadKey: 'thread_beta', chat: 'chat_beta', runKey: 'run_beta',
      at: timestamp(110), tokens: 200, cost: 0.2,
    },
  }
  const db = await openDb(env)
  for (const project of Object.values(projects)) {
    insertCompositeProject(db, {
      id: project.id,
      pseudonym: project.pseudonym,
      rootHash: project.rootHash,
      label: project.label,
      at: project.at,
    })
  }
  const order = reverse ? [projects.B, projects.A] : [projects.A, projects.B]
  for (const project of order) {
    insertThread(db, {
      id: project.threadKey,
      pseudonym: project.chat,
      projectId: project.id,
      at: project.at,
    })
    insertRun(db, {
      runId: project.runKey,
      projectId: project.id,
      threadId: project.threadKey,
    })
    insertUsage(db, {
      id: `usage_${project.key}`,
      runId: project.runKey,
      projectId: project.id,
      tokens: project.tokens,
      at: project.at,
      provider: 'openai',
      model: 'gpt-cost-test',
      inputTokens: project.tokens,
      outputTokens: 0,
    })
    insertCompositeDecision(db, {
      projectKey: project.key,
      decisionId: 'dec_same',
      requestGroupId: 'req_shared',
      projectId: project.id,
      projectRef: project.pseudonym,
      conversationRef: project.chat,
      at: project.at,
      referenceOpenAiTokens: project.tokens * 2,
    })
    insertCompositeWorker(db, {
      projectKey: project.key,
      decisionId: 'dec_same',
      runRef: project.runKey,
      at: project.at,
    })
  }
  db.close()
  savePricingConfig({
    currency: 'USD',
    versions: [{
      provider: 'openai', model: 'gpt-cost-test', currency: 'USD',
      input_per_m: 1000, output_per_m: 0,
      valid_from: '2020-01-01T00:00:00.000Z',
    }],
  }, env.home)
  saveSettings({
    enabled: true,
    sources: { orchestrator: false, smart: true, codexNative: false, codexRouter: false },
    excludedProjects: [],
  }, env.home)
  await runFullSync(env.home, [])
  return { projects, db: await openDb(env) }
}

test('R2-F5a/G1 · costo e identità compositi per progetto, filtro e ordine inverso', async t => {
  for (const reverse of [false, true]) {
    await t.test(reverse ? 'inserimento B-A' : 'inserimento A-B', async st => {
      const env = sandbox(st)
      const { projects, db } = await prepareCompositeProjects(st, env, { reverse })

      const storedRows = db.prepare(`
        SELECT project_key, observed_openai_tokens, costs_by_currency_json
        FROM smart_decisions WHERE decision_id = ?
      `).all('dec_same')
      assert.equal(storedRows.length, 2)
      for (const project of Object.values(projects)) {
        const stored = storedRows.find(row => row.project_key === project.key)
        assert.ok(stored, `riga mancante per ${project.key}`)
        assert.equal(stored.observed_openai_tokens, project.tokens)
        const costs = JSON.parse(stored.costs_by_currency_json)
        assert.deepEqual(Object.keys(costs), ['USD'])
        approxValue(costs.USD.observedOpenAi, project.cost)
        assert.equal(costs.USD.external, 0)
        assert.equal(costs.USD.referenceOpenAi, null)
        assert.equal(costs.USD.complete, false)
      }

      for (const project of Object.values(projects)) {
        for (const selector of [project.id, project.pseudonym, project.key]) {
          const projection = buildSmartAnalyticsProjection(db, { project: selector, days: 30 })
          assert.equal(projection.rows.length, 1)
          assert.equal(projection.rows[0].decisionId, 'dec_same')
          assert.equal(projection.rows[0].projectKey, project.key)
          assert.equal(projection.rows[0].observedOpenAiTokens, project.tokens)
          approxValue(projection.rows[0].costsByCurrency.USD.observedOpenAi, project.cost)
          assert.equal(projection.summary.uniqueRequests, 1)
        }
      }

      const global = buildSmartAnalyticsProjection(db, { days: 30 })
      assert.equal(global.rows.length, 2)
      assert.equal(global.summary.decisions, 2)
      assert.equal(global.summary.uniqueRequests, 2)
      assert.equal(global.summary.comparableRequests, 2)
      assert.deepEqual(
        global.rows.map(row => row.projectKey).sort(),
        [projects.A.key, projects.B.key].sort()
      )
      approxValue(global.costsByCurrency.USD.observedOpenAi, 0.3)
      assert.equal(global.costsByCurrency.USD.complete, false)
      assert.equal(global.costsByCurrency.USD.economicDelta, null)

      const selectedA = buildSmartAnalyticsProjection(db, {
        project: projects.A.key, days: 30,
      })
      const selectedB = buildSmartAnalyticsProjection(db, {
        project: projects.B.id, days: 30,
      })
      const srv = await createDashboardServer({ codexHome: env.home, port: 0 })
      try {
        const globalHttp = await requestHttp(srv, '/api/analytics/smart?days=30')
        assert.equal(globalHttp.status, 200)
        assert.deepEqual(globalHttp.json, global)

        const filteredHttp = await requestHttp(
          srv,
          `/api/analytics/smart?days=30&project=${encodeURIComponent(projects.A.id)}`
        )
        assert.equal(filteredHttp.status, 200)
        assert.deepEqual(filteredHttp.json, selectedA)

        const cliA = runCliJson(
          ['analytics', 'smart', '--days=30', `--project=${projects.A.key}`],
          { cwd: env.projectA, codexHome: env.home }
        )
        assert.deepEqual(cliA, selectedA)
        const cliCsv = runCliText(
          ['analytics', 'smart', '--days=30', `--project=${projects.B.id}`, '--csv'],
          { cwd: env.projectA, codexHome: env.home }
        )
        const cliRows = parseCsv(cliCsv)
        assert.equal(cliRows.length, 1)
        assert.equal(cliRows[0].decisionId, 'dec_same')
        assert.equal(cliRows[0].projectKey, projects.B.key)
        approxValue(JSON.parse(cliRows[0].costsByCurrency).USD.observedOpenAi, 0.2)

        const httpCsv = await requestHttp(srv, '/api/export/smart.csv?days=30')
        assert.equal(httpCsv.status, 200)
        const csvRows = parseCsv(httpCsv.text)
        assert.equal(csvRows.length, 2)
        assert.deepEqual(
          csvRows.map(row => row.projectKey).sort(),
          [projects.A.key, projects.B.key].sort()
        )
        for (const row of csvRows) {
          const expected = row.projectKey === projects.A.key ? 0.1 : 0.2
          approxValue(JSON.parse(row.costsByCurrency).USD.observedOpenAi, expected)
        }
      } finally {
        await srv.close()
      }
    })
  }
})

test('R2-F5b · costi noti separati per valuta, nessun USD inventato e delta N/D', async t => {
  for (const reverseUsage of [false, true]) {
    await t.test(reverseUsage ? 'righe uso EUR-USD' : 'righe uso USD-EUR', async st => {
      const env = sandbox(st)
      const now = Date.now()
      const at = new Date(now - 60 * 60000).toISOString()
      const project = {
        key: 'proj_currency_key', id: 'proj:currency', pseudonym: 'proj_currency',
        rootHash: 'c'.repeat(64), threadKey: 'thread_currency', chat: 'chat_currency',
      }
      let db = await openDb(env)
      insertCompositeProject(db, {
        id: project.id, pseudonym: project.pseudonym, rootHash: project.rootHash,
        label: 'Valute sintetico', at,
      })
      insertThread(db, {
        id: project.threadKey, pseudonym: project.chat, projectId: project.id, at,
      })
      insertRun(db, {
        runId: 'run_multi_currency', projectId: project.id, threadId: project.threadKey,
      })
      const multiUsage = [
        {
          id: 'usage_multi_usd', model: 'gpt-usd', tokens: 100, at,
        },
        {
          id: 'usage_multi_eur', model: 'gpt-eur', tokens: 200, at,
        },
      ]
      if (reverseUsage) multiUsage.reverse()
      for (const usage of multiUsage) {
        insertUsage(db, {
          id: usage.id,
          runId: 'run_multi_currency',
          projectId: project.id,
          tokens: usage.tokens,
          at: usage.at,
          provider: 'openai',
          model: usage.model,
          inputTokens: usage.tokens,
          outputTokens: 0,
        })
      }
      insertCompositeDecision(db, {
        projectKey: project.key,
        decisionId: 'dec_multi',
        requestGroupId: 'req_multi',
        projectId: project.id,
        projectRef: project.pseudonym,
        conversationRef: project.chat,
        at,
      })
      insertCompositeWorker(db, {
        projectKey: project.key,
        decisionId: 'dec_multi',
        runRef: 'run_multi_currency',
        at,
      })

      insertRun(db, {
        runId: 'run_eur_only', projectId: project.id, threadId: project.threadKey,
      })
      insertUsage(db, {
        id: 'usage_eur_only',
        runId: 'run_eur_only',
        projectId: project.id,
        tokens: 200,
        at,
        provider: 'openai',
        model: 'gpt-eur',
        inputTokens: 200,
        outputTokens: 0,
      })
      insertCompositeDecision(db, {
        projectKey: project.key,
        decisionId: 'dec_eur_only',
        requestGroupId: 'req_eur',
        projectId: project.id,
        projectRef: project.pseudonym,
        conversationRef: project.chat,
        at,
      })
      insertCompositeWorker(db, {
        projectKey: project.key,
        decisionId: 'dec_eur_only',
        runRef: 'run_eur_only',
        at,
      })
      db.close()

      savePricingConfig({
        currency: 'USD',
        versions: [
          {
            provider: 'openai', model: 'gpt-usd', currency: 'USD',
            input_per_m: 1000, output_per_m: 0,
            valid_from: '2020-01-01T00:00:00.000Z',
          },
          {
            provider: 'openai', model: 'gpt-eur', currency: 'EUR',
            input_per_m: 1000, output_per_m: 0,
            valid_from: '2020-01-01T00:00:00.000Z',
          },
        ],
      }, env.home)
      saveSettings({
        enabled: true,
        sources: { orchestrator: false, smart: true, codexNative: false, codexRouter: false },
        excludedProjects: [],
      }, env.home)
      await runFullSync(env.home, [])
      db = await openDb(env)

      const stored = new Map(db.prepare(`
        SELECT decision_id, costs_by_currency_json FROM smart_decisions
        WHERE project_key = ?
      `).all(project.key).map(row => [
        row.decision_id,
        JSON.parse(row.costs_by_currency_json),
      ]))
      const multi = stored.get('dec_multi')
      assert.deepEqual(Object.keys(multi), ['EUR', 'USD'])
      approxValue(multi.USD.observedOpenAi, 0.1)
      approxValue(multi.EUR.observedOpenAi, 0.2)
      assert.equal(multi.USD.external, 0)
      assert.equal(multi.EUR.external, 0)
      assert.equal(multi.USD.complete, false)
      assert.equal(multi.EUR.complete, false)

      const eurOnly = stored.get('dec_eur_only')
      assert.deepEqual(Object.keys(eurOnly), ['EUR'])
      assert.equal(Object.hasOwn(eurOnly, 'USD'), false)
      approxValue(eurOnly.EUR.observedOpenAi, 0.2)
      assert.equal(eurOnly.EUR.external, 0)
      assert.equal(eurOnly.EUR.complete, false)

      const projection = buildSmartAnalyticsProjection(db, {
        project: project.key, days: 30,
      })
      assert.equal(projection.rows.length, 2)
      const multiRow = projection.rows.find(row => row.decisionId === 'dec_multi')
      const eurRow = projection.rows.find(row => row.decisionId === 'dec_eur_only')
      assert.deepEqual(Object.keys(multiRow.costsByCurrency), ['EUR', 'USD'])
      approxValue(multiRow.costsByCurrency.USD.observedOpenAi, 0.1)
      approxValue(multiRow.costsByCurrency.EUR.observedOpenAi, 0.2)
      assert.equal(multiRow.costsByCurrency.USD.complete, false)
      assert.equal(multiRow.costsByCurrency.EUR.complete, false)
      assert.deepEqual(Object.keys(eurRow.costsByCurrency), ['EUR'])
      assert.equal(Object.hasOwn(eurRow.costsByCurrency, 'USD'), false)
      assert.equal(eurRow.costsByCurrency.EUR.complete, false)
      assert.equal(projection.summary.observedOpenAiTokens, 500)
      approxValue(projection.costsByCurrency.EUR.observedOpenAi, 0.4)
      assert.equal(projection.costsByCurrency.USD.observedOpenAi, null)
      assert.equal(projection.costsByCurrency.USD.economicDelta, null)
      assert.equal(projection.costsByCurrency.EUR.economicDelta, null)

      const srv = await createDashboardServer({ codexHome: env.home, port: 0 })
      try {
        const http = await requestHttp(
          srv,
          `/api/analytics/smart?days=30&project=${encodeURIComponent(project.key)}`
        )
        assert.equal(http.status, 200)
        assert.deepEqual(http.json, projection)
        const cli = runCliJson(
          ['analytics', 'smart', '--days=30', `--project=${project.id}`],
          { cwd: env.projectA, codexHome: env.home }
        )
        assert.deepEqual(cli, projection)
        const csvResponse = await requestHttp(
          srv,
          `/api/export/smart.csv?days=30&project=${encodeURIComponent(project.id)}`
        )
        assert.equal(csvResponse.status, 200)
        const csvRows = parseCsv(csvResponse.text)
        const csvMulti = csvRows.find(row => row.decisionId === 'dec_multi')
        const csvEur = csvRows.find(row => row.decisionId === 'dec_eur_only')
        assert.equal(csvMulti.projectKey, project.key)
        assert.deepEqual(Object.keys(JSON.parse(csvMulti.costsByCurrency)), ['EUR', 'USD'])
        assert.equal(Object.hasOwn(JSON.parse(csvEur.costsByCurrency), 'USD'), false)
        approxValue(JSON.parse(csvMulti.costsByCurrency).USD.observedOpenAi, 0.1)
        approxValue(JSON.parse(csvMulti.costsByCurrency).EUR.observedOpenAi, 0.2)
      } finally {
        await srv.close()
      }
    })
  }
})

test('SD-11 · runFullSync rispetta opt-in Smart, riconcilia una volta e resta idempotente', async t => {
  const env = sandbox(t)
  const initial = await runFullSync(env.home, [env.projectA], {})
  assert.equal(initial.skipped, false)

  let db = await openDb(env)
  const project = db.prepare('SELECT id, pseudonym, root_hash FROM projects LIMIT 1').get()
  assert.equal(project.root_hash, projectRootHash(env.projectA))
  const at = eventTime(1)
  insertThread(db, {
    id: 'thread_sync_a',
    pseudonym: 'chat_sync_a',
    projectId: project.id,
    at,
  })
  insertRun(db, {
    runId: 'run_sync_a',
    projectId: project.id,
    threadId: 'thread_sync_a',
  })
  insertUsage(db, {
    id: 'usage_sync_a',
    runId: 'run_sync_a',
    projectId: project.id,
    tokens: 3000,
    at,
  })
  db.close()

  writeSmartStream(
    env.home,
    'project_sync_alpha',
    'req_sync_alpha',
    delegateStream({
      decisionId: 'dec_sync_alpha',
      requestGroupId: 'req_sync_alpha',
      runRef: 'run_sync_a',
      at,
      externalTokens: 8600,
    })
  )

  const withoutOptIn = await runFullSync(env.home, [env.projectA])
  assert.equal(withoutOptIn.sources.some(source => source.source === 'smart'), false)
  assert.equal(withoutOptIn.smartReconciled, null)
  db = await openDb(env, { readOnly: true })
  assert.equal(db.prepare('SELECT count(*) AS c FROM smart_decisions').get().c, 0)
  db.close()

  saveSettings({
    sources: {
      orchestrator: false,
      smart: true,
      codexNative: false,
      codexRouter: false,
    },
  }, env.home)

  const synced = await runFullSync(env.home, [env.projectA])
  const smartSource = synced.sources.find(source => source.source === 'smart')
  assert.equal(smartSource.imported, 3)
  assert.equal(smartSource.anomalies, 0)
  assert.deepEqual(synced.smartReconciled, { linked: 1, unresolved: 0, ambiguous: 0 })

  db = await openDb(env, { readOnly: true })
  let decisions = readSmartDecisions(db)
  assert.equal(decisions.length, 1)
  assert.equal(decisions[0].projectId, project.id)
  assert.equal(decisions[0].projectRef, project.pseudonym)
  assert.equal(decisions[0].conversationRef, 'chat_sync_a')
  assert.equal(decisions[0].observedOpenAiTokens, 3000)
  assert.equal(decisions[0].externalTokens, 8600)
  db.close()

  const replay = await runFullSync(env.home, [env.projectA])
  assert.equal(replay.sources.find(source => source.source === 'smart').imported, 0)
  db = await openDb(env, { readOnly: true })
  decisions = readSmartDecisions(db)
  assert.equal(decisions.length, 1)
  assert.equal(decisions[0].observedOpenAiTokens, 3000)
  db.close()

  const status = runCliJson(['analytics', 'status', '--json'], {
    cwd: env.projectA,
    codexHome: env.home,
  })
  assert.equal(status.sources.smart, true)
  assert.equal(status.dbStats.smartDecisions, 1)
  const doctor = runCliJson(['analytics', 'doctor', '--json'], {
    cwd: env.projectA,
    codexHome: env.home,
  })
  assert.equal(doctor.checks.sources.smart.enabled, true)
  assert.equal(doctor.checks.sources.smart.eventsExists, true)
})

test('SD-11 · CLI e HTTP condividono filtri, JSON, CSV, export e protezioni', async t => {
  const env = sandbox(t)
  await runFullSync(env.home, [env.projectA, env.projectB])
  const db = await openDb(env)
  const projects = db.prepare('SELECT id, pseudonym, root_hash FROM projects').all()
  const projectA = projects.find(row => row.root_hash === projectRootHash(env.projectA))
  const projectB = projects.find(row => row.root_hash === projectRootHash(env.projectB))
  assert.ok(projectA && projectB)

  const atA = eventTime(1)
  const atB = eventTime(2)
  const atC = eventTime(48)
  insertThread(db, {
    id: 'thread_api_a',
    pseudonym: 'chat_api_a',
    projectId: projectA.id,
    at: atA,
  })
  insertThread(db, {
    id: 'thread_api_b',
    pseudonym: 'chat_api_b',
    projectId: projectB.id,
    at: atC,
  })
  insertRun(db, { runId: 'run_api_a', projectId: projectA.id, threadId: 'thread_api_a' })
  insertRun(db, { runId: 'run_api_b', projectId: projectA.id, threadId: 'thread_api_a' })
  insertRun(db, { runId: 'run_api_c', projectId: projectB.id, threadId: 'thread_api_b' })
  insertUsage(db, {
    id: 'usage_api_a',
    runId: 'run_api_a',
    projectId: projectA.id,
    tokens: 3000,
    at: atA,
  })
  insertUsage(db, {
    id: 'usage_api_b',
    runId: 'run_api_b',
    projectId: projectA.id,
    tokens: 2500,
    at: atB,
  })
  insertUsage(db, {
    id: 'usage_api_c',
    runId: 'run_api_c',
    projectId: projectB.id,
    tokens: 1000,
    at: atC,
  })
  db.close()

  writeSmartStream(
    env.home,
    'project_api_alpha',
    'req_api_a',
    delegateStream({
      decisionId: 'api_dec_a',
      requestGroupId: 'req_api_a',
      runRef: 'run_api_a',
      at: atA,
      externalTokens: 8500,
      setupVersion: 'daily-v1',
      category: 'analysis',
    })
  )
  writeSmartStream(
    env.home,
    'project_api_alpha',
    'req_api_b',
    delegateStream({
      decisionId: 'api_dec_b',
      requestGroupId: 'req_api_b',
      runRef: 'run_api_b',
      at: atB,
      externalTokens: 1500,
      setupVersion: 'daily-v2',
      category: 'coding',
    })
  )
  writeSmartStream(
    env.home,
    'project_api_beta',
    'req_api_c',
    delegateStream({
      decisionId: 'api_dec_c',
      requestGroupId: 'req_api_c',
      runRef: 'run_api_c',
      at: atC,
      externalTokens: 600,
      setupVersion: 'daily-v1',
      category: 'analysis',
    })
  )

  saveSettings({
    sources: {
      orchestrator: false,
      smart: true,
      codexNative: false,
      codexRouter: false,
    },
  }, env.home)
  const synced = await runFullSync(env.home, [env.projectA, env.projectB])
  assert.deepEqual(synced.smartReconciled, { linked: 3, unresolved: 0, ambiguous: 0 })

  const writable = await openDb(env)
  setBaseline(writable, 'api_dec_a', 10000, {
    EUR: {
      observedOpenAi: 0.03,
      external: 0.02,
      referenceOpenAi: 0.1,
      complete: true,
    },
  })
  setBaseline(writable, 'api_dec_b', 2000, {
    EUR: {
      observedOpenAi: 0.025,
      external: 0.015,
      referenceOpenAi: 0.02,
      complete: true,
    },
  })
  setBaseline(writable, 'api_dec_c', null, {
    EUR: {
      observedOpenAi: 0.01,
      external: 0.006,
      referenceOpenAi: null,
      complete: false,
    },
  })
  writable.close()

  const srv = await createDashboardServer({
    codexHome: env.home,
    port: 0,
    extraProjectRoots: [env.projectA, env.projectB],
  })
  try {
    const allHttp = await requestHttp(srv, '/api/analytics/smart?days=30')
    assert.equal(allHttp.status, 200)
    validateAnalyticsProjection(allHttp.json)
    assert.equal(allHttp.json.summary.decisions, 3)
    assert.equal(allHttp.json.summary.observedOpenAiTokens, 6500)
    assert.equal(allHttp.json.summary.externalTokens, 10600)
    assert.equal(allHttp.json.summary.comparableReferenceOpenAiTokens, 12000)
    assert.equal(allHttp.json.summary.comparableObservedOpenAiTokens, 5500)
    assert.equal(allHttp.json.summary.deltaTokens, 6500)
    assert.equal(allHttp.json.summary.reductionPct, 54.166666666666664)
    assert.equal(allHttp.json.summary.coverage, 2 / 3)
    assert.equal(
      allHttp.json.rows.find(row => row.decisionId === 'api_dec_b').deltaTokens,
      -500
    )

    const projectQuery = `/api/analytics/smart?project=${encodeURIComponent(projectA.id)}&days=30`
    const projectHttp = await requestHttp(srv, projectQuery)
    assert.equal(projectHttp.status, 200)
    assert.deepEqual(
      projectHttp.json.rows.map(row => row.decisionId).sort(),
      ['api_dec_a', 'api_dec_b']
    )
    assert.equal(projectHttp.json.summary.observedOpenAiTokens, 5500)
    assert.equal(projectHttp.json.summary.externalTokens, 10000)
    assert.equal(projectHttp.json.summary.coverage, 1)

    const byPseudonym = await requestHttp(
      srv,
      `/api/analytics/smart?project=${encodeURIComponent(projectA.pseudonym)}&days=30`
    )
    assert.deepEqual(byPseudonym.json, projectHttp.json)

    const filteredQuery = `/api/analytics/smart?project=${encodeURIComponent(projectA.id)}&days=30&setup=daily-v1&category=analysis`
    const filteredHttp = await requestHttp(srv, filteredQuery)
    assert.equal(filteredHttp.status, 200)
    assert.deepEqual(filteredHttp.json.rows.map(row => row.decisionId), ['api_dec_a'])

    const daysOne = await requestHttp(srv, '/api/analytics/smart?days=1')
    assert.deepEqual(
      daysOne.json.rows.map(row => row.decisionId).sort(),
      ['api_dec_a', 'api_dec_b']
    )

    const cwd = env.projectA
    const codexHome = env.home
    const allCli = runCliJson(['analytics', 'smart', '--days', '30'], { cwd, codexHome })
    assert.deepEqual(allCli, allHttp.json)
    const projectCli = runCliJson([
      'analytics', 'smart', `--project=${projectA.id}`, '--days', '30',
    ], { cwd, codexHome })
    assert.deepEqual(projectCli, projectHttp.json)
    const currentProjectCli = runCliJson([
      'analytics', 'smart', '--project', '--days', '30',
    ], { cwd, codexHome })
    assert.deepEqual(currentProjectCli, projectHttp.json)
    const filteredCli = runCliJson([
      'analytics', 'smart',
      `--project=${projectA.id}`,
      '--days', '30',
      '--setup', 'daily-v1',
      '--category', 'analysis',
    ], { cwd, codexHome })
    assert.deepEqual(filteredCli, filteredHttp.json)

    const csvPath = `/api/export/smart.csv?project=${encodeURIComponent(projectA.id)}&days=30`
    const csvHttp = await requestHttp(srv, csvPath)
    assert.equal(csvHttp.status, 200)
    assert.match(csvHttp.headers['content-type'], /^text\/csv; charset=utf-8$/i)
    assert.equal(
      csvHttp.headers['content-disposition'],
      'attachment; filename="codex-orchestrator-smart.csv"'
    )
    assert.equal(csvHttp.headers['cache-control'], 'no-store')
    assert.equal(csvHttp.headers['x-content-type-options'], 'nosniff')
    const csvLines = csvHttp.text.trimEnd().split('\r\n')
    assert.equal(csvLines[0], SMART_EXPORT_COLUMNS.join(','))
    assert.equal(csvLines.length, 3)

    const csvCli = runCliText([
      'analytics', 'export', 'smart.csv',
      `--project=${projectA.id}`,
      '--days', '30',
    ], { cwd, codexHome })
    assert.equal(csvCli, csvHttp.text)
    const smartCsvCli = runCliText([
      'analytics', 'smart',
      `--project=${projectA.id}`,
      '--days', '30',
      '--csv',
    ], { cwd, codexHome })
    assert.equal(smartCsvCli, csvHttp.text)

    const outFile = join(env.root, 'smart-export.csv')
    const saved = runCliJson([
      'analytics', 'export', 'smart.csv',
      `--project=${projectA.id}`,
      '--days', '30',
      '--out', outFile,
    ], { cwd, codexHome })
    assert.equal(saved.exported, true)
    assert.equal(fs.readFileSync(outFile, 'utf8'), csvHttp.text)

    const jsonExportHttp = await requestHttp(
      srv,
      `/api/export/smart.json?project=${encodeURIComponent(projectA.id)}&days=30`
    )
    assert.equal(jsonExportHttp.status, 200)
    assert.match(jsonExportHttp.headers['content-type'], /^application\/json/i)
    assert.equal(
      jsonExportHttp.headers['content-disposition'],
      'attachment; filename="codex-orchestrator-smart.json"'
    )
    assert.deepEqual(jsonExportHttp.json, projectHttp.json)
    const jsonExportCli = runCliJson([
      'analytics', 'export', 'smart.json',
      `--project=${projectA.id}`,
      '--days', '30',
    ], { cwd, codexHome })
    assert.deepEqual(jsonExportCli, projectHttp.json)

    const fullExport = runCliJson([
      'analytics', 'export', 'json',
      `--project=${projectA.id}`,
      '--days', '30',
    ], { cwd, codexHome })
    assert.deepEqual(fullExport.smart, projectHttp.json)

    const demoHttp = await requestHttp(srv, '/api/demo')
    assert.equal(demoHttp.status, 200)
    assert.deepEqual(demoHttp.json.smart, buildSmartDemo())

    assert.equal((await requestHttp(srv, '/api/analytics/smart?days=today')).status, 200)
    assert.equal((await requestHttp(srv, '/api/analytics/smart/history?days=today')).status, 200)
    assert.equal((await requestHttp(srv, '/api/analytics/smart/history?offset=-1')).status, 400)
    assert.equal((await requestHttp(srv, '/api/analytics/smart?days=bad')).status, 400)
    assert.equal((await requestHttp(
      srv,
      '/api/analytics/smart',
      { headers: { Host: 'remote.example' } }
    )).status, 403)
    assert.equal((await requestHttp(
      srv,
      '/api/export/smart.csv',
      { headers: { Origin: 'http://remote.example' } }
    )).status, 403)
    assert.equal((await requestHttp(srv, '/api/analytics/smart', { method: 'POST' })).status, 403)

    const direct = await openDb(env, { readOnly: true })
    const directProjection = buildSmartAnalyticsProjection(direct, {
      project: projectA.id,
      days: '30',
      setup: 'daily-v1',
      category: 'analysis',
    })
    const directCoding = buildSmartAnalyticsProjection(direct, {
      project: projectA.id,
      days: '30',
      setup: 'daily-v2',
      category: 'coding',
    })
    direct.close()
    assert.deepEqual(directProjection, filteredHttp.json)
    assert.deepEqual(directCoding.rows.map(row => row.decisionId), ['api_dec_b'])
  } finally {
    await srv.close()
  }
})

test('SD-11 · demo HTTP non accede al database e non modifica dati reali', async t => {
  const env = sandbox(t)
  const before = snapshotTree(env.home)
  const srv = await createDashboardServer({ codexHome: env.home, port: 0 })
  try {
    const demo = await requestHttp(srv, '/api/demo')
    assert.equal(demo.status, 200)
    assert.equal(demo.json.demo, true)
    assert.deepEqual(demo.json.smart, buildSmartDemo())
    const deniedHost = await requestHttp(srv, '/api/demo', {
      headers: { Host: 'attacker.invalid' },
    })
    assert.equal(deniedHost.status, 403)
    const deniedOrigin = await requestHttp(srv, '/api/analytics/smart', {
      headers: { Origin: 'http://attacker.invalid' },
    })
    assert.equal(deniedOrigin.status, 403)
    assert.deepEqual(snapshotTree(env.home), before)
    assert.equal(fs.existsSync(resolveAnalyticsPaths(env.home).db), false)
  } finally {
    await srv.close()
  }
})

test('SD-11 · status resta leggibile su un database precedente privo delle tabelle Smart', async t => {
  const env = sandbox(t)
  const db = await openDb(env)
  for (const table of [
    'smart_usage_allocations',
    'smart_correlations',
    'smart_review_links',
    'smart_workers',
    'smart_events',
    'smart_decisions',
  ]) {
    db.exec(`DROP TABLE ${table}`)
  }
  db.close()

  const status = runCliJson(['analytics', 'status', '--json'], {
    cwd: env.projectA,
    codexHome: env.home,
  })
  assert.equal(status.sources.smart, false)
  assert.equal(status.dbStats.smartDecisions, 0)
})

test('SD-11 · T31 archivio vuoto e 1000 richieste sintetiche: misura import, filtri e vista', async t => {
  const env = sandbox(t)
  const srv = await createDashboardServer({ codexHome: env.home, port: 0 })
  const query = '/api/analytics/smart?project=project_bench&days=30&setup=bench-v1&category=analysis'
  try {
    for (let i = 0; i < 2; i++) {
      assert.equal((await requestHttp(srv, query)).status, 200)
    }
    const baselineSamples = []
    for (let i = 0; i < 8; i++) {
      const started = performance.now()
      const response = await requestHttp(srv, query)
      baselineSamples.push(performance.now() - started)
      assert.equal(response.status, 200)
      assert.equal(response.json.summary.decisions, 0)
    }
    const baselineApiMs = median(baselineSamples)

    let eventCount = 0
    for (let i = 0; i < 1000; i++) {
      const suffix = String(i).padStart(4, '0')
      const decisionId = `bench_dec_${suffix}`
      const requestGroupId = `bench_req_${suffix}`
      const runRef = `bench_run_${suffix}`
      const setupVersion = i % 2 === 0 ? 'bench-v1' : 'bench-v2'
      const category = Math.floor(i / 2) % 2 === 0 ? 'analysis' : 'coding'
      const events = delegateStream({
        decisionId,
        requestGroupId,
        runRef,
        at: eventTime((i % 24) + 1),
        externalTokens: 8500,
        setupVersion,
        category,
      })
      eventCount += events.length
      writeSmartStream(env.home, 'project_bench', requestGroupId, events)
    }
    assert.equal(eventCount, 3000)

    saveSettings({
      sources: {
        orchestrator: false,
        smart: true,
        codexNative: false,
        codexRouter: false,
      },
    }, env.home)

    const importStarted = performance.now()
    const sync = await runFullSync(env.home, [])
    const importMs = performance.now() - importStarted
    const smartSource = sync.sources.find(source => source.source === 'smart')
    assert.equal(smartSource.imported, 3000)
    assert.equal(smartSource.anomalies, 0)

    const db = await openDb(env)
    db.prepare(`
      UPDATE smart_decisions
      SET reference_openai_tokens = 10000,
          observed_openai_tokens = 3000,
          costs_by_currency_json = ?
    `).run(JSON.stringify({
      EUR: {
        observedOpenAi: 0.03,
        external: 0.02,
        referenceOpenAi: 0.1,
        complete: true,
      },
    }))
    assert.equal(db.prepare('SELECT count(*) AS c FROM smart_decisions').get().c, 1000)

    const filterSamples = []
    let filtered
    for (let i = 0; i < 5; i++) {
      const started = performance.now()
      filtered = buildSmartAnalyticsProjection(db, {
        project: 'project_bench',
        days: '30',
        setup: 'bench-v1',
        category: 'analysis',
      })
      filterSamples.push(performance.now() - started)
    }
    const filterMs = median(filterSamples)
    db.close()
    assert.equal(filtered.summary.decisions, 250)
    assert.equal(filtered.summary.comparableRequests, 250)
    assert.equal(filtered.summary.observedOpenAiTokens, 750000)
    assert.equal(filtered.summary.externalTokens, 2125000)

    for (let i = 0; i < 2; i++) {
      assert.equal((await requestHttp(srv, query)).status, 200)
    }
    const apiSamples = []
    for (let i = 0; i < 10; i++) {
      const started = performance.now()
      const response = await requestHttp(srv, query)
      apiSamples.push(performance.now() - started)
      assert.equal(response.status, 200)
      assert.equal(response.json.summary.decisions, 250)
    }
    const apiMs = median(apiSamples)

    const viewSamples = []
    for (let i = 0; i < 10; i++) {
      const started = performance.now()
      const response = await requestHttp(srv, '/')
      viewSamples.push(performance.now() - started)
      assert.equal(response.status, 200)
      assert.match(response.text, /<html/i)
    }
    const viewMs = median(viewSamples)

    const measurements = {
      requests: 1000,
      events: eventCount,
      filteredRows: filtered.summary.decisions,
      importMs: Math.round(importMs * 10) / 10,
      filterMs: Math.round(filterMs * 10) / 10,
      apiBaselineMs: Math.round(baselineApiMs * 10) / 10,
      apiAfterMs: Math.round(apiMs * 10) / 10,
      viewMs: Math.round(viewMs * 10) / 10,
    }
    t.diagnostic(`T31 ${JSON.stringify(measurements)}`)
    assert.ok(importMs < 30000, `Import T31 troppo lento: ${importMs}ms`)
    assert.ok(filterMs < 3000, `Filtro T31 troppo lento: ${filterMs}ms`)
    assert.ok(apiMs < 3000, `API T31 troppo lenta: ${apiMs}ms`)
    assert.ok(viewMs < 3000, `Vista T31 troppo lenta: ${viewMs}ms`)
  } finally {
    await srv.close()
  }
})
