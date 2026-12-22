import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'

import { createDashboardServer } from './plugins/codex-orchestrator/analytics/server/http.mjs'
import { resolveUxHttpRoute } from './plugins/codex-orchestrator/analytics/server/ux-http.mjs'
import {
  importUxAssistanceEvents,
  importUxLegacyAggregates,
  openUxAnalyticsDb,
} from './plugins/codex-orchestrator/analytics/storage/ux-db.mjs'
import { runUxAnalyticsCli } from './plugins/codex-orchestrator/analytics/ux-cli.mjs'
import { runAnalyticsCli } from './plugins/codex-orchestrator/analytics/index.mjs'
import {
  getUxAnalyticsView,
  selectUxRequestsPayload,
  selectUxSummaryPayload,
} from './plugins/codex-orchestrator/analytics/ux-api.mjs'
import {
  buildUxRequestsCsv,
  portableUxView,
  serializeUxExport,
} from './plugins/codex-orchestrator/analytics/metrics/ux-export.mjs'
import { buildUxDemoView } from './plugins/codex-orchestrator/analytics/ux-demo.mjs'

const NOW = '2026-12-21T10:20:00.000Z'
const FIXTURE = new URL('./plugins/codex-orchestrator/analytics/fixtures/ux-oracle.json', import.meta.url)

function fixture() {
  return JSON.parse(fs.readFileSync(FIXTURE, 'utf8'))
}

async function seededTemp(t) {
  const root = fs.mkdtempSync(join(os.tmpdir(), 'cxo-ux-api-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const codexHome = join(root, 'codex-home')
  const projectRoot = join(root, 'project')
  fs.mkdirSync(codexHome, { recursive: true })
  fs.mkdirSync(projectRoot, { recursive: true })
  const fx = fixture()
  const db = await openUxAnalyticsDb(codexHome, { projectRoot })
  try {
    importUxAssistanceEvents(db, fx.events)
    importUxLegacyAggregates(db, fx.legacyAggregates)
  } finally {
    db.close()
  }
  return { root, codexHome, projectRoot }
}

async function fetchJson(url, options) {
  const response = await fetch(url, options)
  const body = await response.json()
  return { response, body }
}

test('UX-10/A27: parità CLI, HTTP, JSON, CSV, demo e filtri', async t => {
  const env = await seededTemp(t)
  const cliView = await runUxAnalyticsCli(
    ['summary', '--now', NOW],
    { codexHome: env.codexHome, root: env.projectRoot },
  )
  assert.equal(cliView.schemaVersion, 1)
  assert.equal(cliView.summary.requests.H1, 4)
  assert.equal(cliView.summary.requests.H2, 1)
  assert.equal(cliView.summary.successAfter.H1.display, '1/3')
  const direct = await getUxAnalyticsView({
    codexHome: env.codexHome,
    projectRoot: env.projectRoot,
    now: NOW,
  })
  assert.deepEqual(cliView, direct)

  const filteredCli = await runUxAnalyticsCli(
    ['summary', '--h', 'H2', '--now', NOW],
    { codexHome: env.codexHome, root: env.projectRoot },
  )
  assert.equal(filteredCli.summary.requests.total, 1)
  assert.equal(filteredCli.summary.requests.H2, 1)
  assert.equal(filteredCli.summary.successAfter.H2.display, '1/1')

  const handle = await createDashboardServer({
    codexHome: env.codexHome,
    port: 0,
    extraProjectRoots: [env.projectRoot],
  })
  try {
    const cookie = `cxo_session=${encodeURIComponent(handle.sessionToken)}`
    const base = handle.url
    const denied = await fetchJson(`${base}/api/ux/assistance?now=${encodeURIComponent(NOW)}`)
    assert.equal(denied.response.status, 403)
    assert.equal(denied.body.code, 'UX_LOCAL_AUTH_REQUIRED')

    const auth = { headers: { cookie } }
    const full = await fetchJson(
      `${base}/api/ux/assistance?now=${encodeURIComponent(NOW)}`,
      auth,
    )
    assert.equal(full.response.status, 200)
    assert.deepEqual(full.body, cliView)

    const filtered = await fetchJson(
      `${base}/api/ux/assistance?h=H2&now=${encodeURIComponent(NOW)}`,
      auth,
    )
    assert.equal(filtered.response.status, 200)
    assert.deepEqual(filtered.body, filteredCli)

    const summary = await fetchJson(
      `${base}/api/ux/assistance/summary?now=${encodeURIComponent(NOW)}`,
      auth,
    )
    assert.deepEqual(summary.body, selectUxSummaryPayload(cliView))

    const requests = await fetchJson(
      `${base}/api/ux/assistance/requests?now=${encodeURIComponent(NOW)}`,
      auth,
    )
    assert.deepEqual(requests.body, selectUxRequestsPayload(cliView))

    const exportJson = await fetchJson(
      `${base}/api/ux/export/json?now=${encodeURIComponent(NOW)}`,
      auth,
    )
    assert.deepEqual(exportJson.body, cliView)
    const cliExportJson = await runUxAnalyticsCli(
      ['export', 'json', '--now', NOW],
      { codexHome: env.codexHome, root: env.projectRoot },
    )
    assert.deepEqual(exportJson.body, cliExportJson)

    const exportRequestsCsv = await fetch(
      `${base}/api/ux/export/requests.csv?now=${encodeURIComponent(NOW)}`,
      auth,
    )
    assert.equal(exportRequestsCsv.status, 200)
    assert.equal(exportRequestsCsv.headers.get('content-type'), 'text/csv; charset=utf-8')
    assert.equal(await exportRequestsCsv.text(), serializeUxExport(cliView, 'requests.csv'))

    const exportSummaryCsv = await fetch(
      `${base}/api/ux/export/summary.csv?now=${encodeURIComponent(NOW)}`,
      auth,
    )
    assert.equal(await exportSummaryCsv.text(), serializeUxExport(cliView, 'summary.csv'))

    const portable = await fetchJson(
      `${base}/api/ux/export/portable.json?now=${encodeURIComponent(NOW)}`,
      auth,
    )
    assert.deepEqual(portable.body, portableUxView(cliView))

    const demoHttp = await fetchJson(
      `${base}/api/ux/demo?now=${encodeURIComponent(NOW)}`,
      auth,
    )
    const demoCli = await runUxAnalyticsCli(
      ['demo', '--now', NOW],
      { codexHome: env.codexHome, root: env.projectRoot },
    )
    const demoDirect = buildUxDemoView({ now: NOW })
    assert.deepEqual(demoHttp.body, demoCli)
    assert.deepEqual(demoCli, demoDirect)
    assert.equal(demoCli.demo, true)
    assert.equal(demoCli.summary.requests.H1, 4)
    assert.equal(demoCli.summary.successAfter.H1.display, '1/3')

    const wired = await runAnalyticsCli(
      'analytics',
      ['assistance', 'demo', '--now', NOW],
      { root: env.projectRoot },
    )
    assert.deepEqual(wired, demoDirect)

    // Mutazioni: il server richiede sia sessione sia token CSRF.
    const noCsrf = await fetch(`${base}/api/ux/settings`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    })
    assert.equal(noCsrf.status, 403)
    const withCsrf = await fetch(`${base}/api/ux/settings`, {
      method: 'POST',
      headers: {
        cookie,
        'x-csrf-token': handle.sessionToken,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ enabled: false }),
    })
    assert.equal(withCsrf.status, 200)
    assert.equal((await withCsrf.json()).enabled, false)
  } finally {
    await handle.close()
  }

  const invalid = await resolveUxHttpRoute({
    method: 'GET',
    pathname: '/api/ux/assistance',
    params: { from: 'not-a-date' },
    codexHome: env.codexHome,
    projectRoot: env.projectRoot,
    authorized: true,
  })
  assert.equal(invalid.status, 400)
  assert.equal(invalid.json.code, 'UX_ANALYTICS_INVALID_FILTER')
  const wrongMethod = await resolveUxHttpRoute({
    method: 'POST',
    pathname: '/api/ux/assistance',
    codexHome: env.codexHome,
    projectRoot: env.projectRoot,
    authorized: true,
  })
  assert.equal(wrongMethod.status, 405)
})

test('UX-10/A29: export portabile aggregato, file 0600, CSV sicuro e help', async t => {
  const env = await seededTemp(t)
  const demo = buildUxDemoView({ now: NOW })
  const portable = portableUxView(demo)
  const serializedPortable = JSON.stringify(portable)
  for (const marker of [
    'project_oracle', 'run_A', 'evt_a_help_1', 'supervisor_oracle',
    'policy', 'decision_sensitive',
  ]) {
    assert.equal(serializedPortable.includes(marker), false, `marcatore esportato: ${marker}`)
  }
  assert.equal(portable.portable, true)
  assert.equal(portable.kind, 'cxo-ux-assistance-portable-summary')
  assert.equal(portable.summary.requests.H1, 4)
  assert.equal(portable.summary.successAfter.H1.display, '1/3')
  assert.equal(portable.supervision.attributedToRequests, 0)

  const outPortable = join(env.root, 'portable.json')
  const exported = await runUxAnalyticsCli(
    ['export', 'portable.json', '--demo', '--out', outPortable, '--now', NOW],
    { codexHome: env.codexHome, root: env.projectRoot },
  )
  assert.equal(exported.exported, true)
  assert.equal(exported.format, 'json')
  assert.deepEqual(JSON.parse(fs.readFileSync(outPortable, 'utf8')), portable)

  const outCsv = join(env.root, 'requests.csv')
  const exportedCsv = await runUxAnalyticsCli(
    ['export', 'requests.csv', '--demo', '--out', outCsv, '--now', NOW],
    { codexHome: env.codexHome, root: env.projectRoot },
  )
  assert.equal(exportedCsv.exported, true)
  assert.equal(fs.readFileSync(outCsv, 'utf8'), serializeUxExport(demo, 'requests.csv'))

  const rawCsv = await runUxAnalyticsCli(
    ['export', 'requests.csv', '--demo', '--now', NOW],
    { codexHome: env.codexHome, root: env.projectRoot },
  )
  assert.equal(rawCsv.format, 'requests.csv')
  assert.equal(rawCsv.content, serializeUxExport(demo, 'requests.csv'))

  const invented = structuredClone(demo)
  invented.requests[0].projectKey = '=1+1'
  const safeCsv = buildUxRequestsCsv(invented)
  assert.equal(safeCsv.includes("'=1+1"), true)

  const help = await runUxAnalyticsCli(['--help'], {})
  assert.equal(help.commands.some(line => line.includes('analytics assistance')), true)
  assert.equal(help.filters.some(line => line.includes('--from')), true)
})
