// Shared API for dashboard, CLI, HTTP and exports. All surfaces receive the
// same canonical view from metrics/ux-assistance.mjs.

import fs from 'node:fs'

import { loadSettings } from './settings.mjs'
import { resolveCodexHome } from './paths.mjs'
import {
  deleteUxAnalyticsData,
  excludeUxProject,
  getUxAnalyticsDbSummary,
  loadUxAnalyticsData,
  openUxAnalyticsDb,
  resolveUxAnalyticsPaths,
  syncUxAnalytics,
} from './storage/ux-db.mjs'
import { normalizeUxFilters, computeUxAnalytics, UX_ANALYTICS_SCHEMA_VERSION } from './metrics/ux-assistance.mjs'
import { readUxPolicySummary } from './sources/ux-sources.mjs'
import { buildUxDemoView } from './ux-demo.mjs'

function safePolicySummary(input) {
  try {
    return readUxPolicySummary(input)
  } catch (error) {
    return {
      available: false,
      errorCode: error?.code ?? 'POLICY_UNAVAILABLE',
    }
  }
}

function emptyData() {
  return {
    schemaVersion: UX_ANALYTICS_SCHEMA_VERSION,
    events: [],
    legacyAggregates: [],
    continuitySnapshots: [],
    segments: [],
    smartLinks: [],
    syncState: [],
    exclusions: { projects: [], runs: [] },
  }
}

function sourceStateFromData(data, settings) {
  const rows = Array.isArray(data.syncState) ? data.syncState : []
  const all = rows.find(row => row.source === 'all') ?? null
  const errors = all?.stats?.sourceErrors && typeof all.stats.sourceErrors === 'object'
    ? all.stats.sourceErrors : {}
  const anomalies = Number.isSafeInteger(all?.stats?.anomalies) ? all.stats.anomalies : 0
  return {
    telemetryEnabled: settings.enabled !== false,
    sources: {
      assistance: settings.enabled !== false && settings.sources?.orchestrator !== false,
      continuity: settings.enabled !== false && settings.sources?.orchestrator !== false,
      legacy: settings.enabled !== false && settings.sources?.orchestrator !== false,
      smart: settings.sources?.smart === true,
    },
    lastSyncAt: all?.lastSyncAt ?? null,
    anomalies,
    sourceErrors: errors,
    partial: Boolean(all?.errorCode || Object.keys(errors).length > 0 || anomalies > 0),
  }
}

export async function getUxAnalyticsView({
  codexHome = resolveCodexHome(),
  projectRoot = null,
  filters = {},
  now = null,
  demo = false,
} = {}) {
  const normalized = normalizeUxFilters(filters)
  if (demo) return buildUxDemoView({ filters, now: now ?? undefined })
  const home = resolveCodexHome()
  const resolvedHome = typeof codexHome === 'string' && codexHome.length > 0
    ? codexHome
    : home
  const settings = loadSettings(resolvedHome)
  const paths = resolveUxAnalyticsPaths(resolvedHome)
  let data = emptyData()
  if (fs.existsSync(paths.db)) {
    const db = await openUxAnalyticsDb(resolvedHome, { readOnly: true, projectRoot })
    try {
      data = loadUxAnalyticsData(db)
    } finally {
      db.close()
    }
  }
  const policy = safePolicySummary({
    codexHome: resolvedHome,
    projectRoot,
    projectKey: normalized.projectKey,
  })
  const view = computeUxAnalytics({
    ...data,
    sourceState: sourceStateFromData(data, settings),
  }, {
    filters,
    now: now ?? undefined,
    demo: false,
  })
  view.policy = policy
  return view
}

export async function getUxAnalyticsStatus({
  codexHome = resolveCodexHome(),
  projectRoot = null,
} = {}) {
  const home = typeof codexHome === 'string' && codexHome.length > 0
    ? codexHome : resolveCodexHome()
  const settings = loadSettings(home)
  const paths = resolveUxAnalyticsPaths(home)
  const exists = fs.existsSync(paths.db)
  let database = {
    exists: false,
    schemaVersion: null,
    events: 0,
    legacyAggregates: 0,
    snapshots: 0,
    segments: 0,
    smartLinks: 0,
    exclusions: 0,
    tombstones: 0,
  }
  let lastSyncAt = null
  let sourceErrors = {}
  if (exists) {
    const db = await openUxAnalyticsDb(home, { readOnly: true, projectRoot })
    try {
      database = { exists: true, ...getUxAnalyticsDbSummary(db) }
      const data = loadUxAnalyticsData(db)
      const all = data.syncState.find(row => row.source === 'all')
      lastSyncAt = all?.lastSyncAt ?? null
      sourceErrors = all?.stats?.sourceErrors ?? {}
    } finally {
      db.close()
    }
  }
  return {
    schemaVersion: UX_ANALYTICS_SCHEMA_VERSION,
    telemetryEnabled: settings.enabled !== false,
    syncPaused: settings.syncPaused === true,
    sources: {
      orchestrator: settings.sources?.orchestrator !== false,
      smart: settings.sources?.smart === true,
    },
    database,
    lastSyncAt,
    sourceErrors,
    policy: safePolicySummary({ codexHome: home, projectRoot }),
  }
}

export function selectUxSummaryPayload(view) {
  return {
    schemaVersion: view.schemaVersion,
    generatedAt: view.generatedAt,
    demo: view.demo,
    sourceState: view.sourceState,
    filters: view.filters,
    summary: view.summary,
    supervisors: view.supervisors,
    identity: view.identity,
    policy: view.policy,
    availableFilters: view.availableFilters,
  }
}

export function selectUxRequestsPayload(view) {
  return {
    schemaVersion: view.schemaVersion,
    generatedAt: view.generatedAt,
    demo: view.demo,
    sourceState: view.sourceState,
    filters: view.filters,
    requests: view.requests,
  }
}

export async function syncUxAnalyticsAndView({
  codexHome = resolveCodexHome(),
  projectRoot = null,
  extraProjectRoots = [],
  includeSmart = null,
  filters = {},
  now = null,
  demo = false,
} = {}) {
  const sync = await syncUxAnalytics({
    codexHome,
    projectRoot,
    extraProjectRoots,
    includeSmart,
    now,
  })
  const view = await getUxAnalyticsView({ codexHome, projectRoot, filters, now, demo })
  return { sync, view }
}

export async function deleteUxAnalyticsAndView({
  codexHome = resolveCodexHome(),
  projectRoot = null,
  ...selection
} = {}) {
  const db = await openUxAnalyticsDb(codexHome, { projectRoot })
  let result
  try {
    if (selection.exclude === true && selection.projectKey) {
      result = excludeUxProject(db, selection.projectKey, {
        reason: selection.reason ?? 'excluded',
        nowIso: selection.nowIso,
      })
    } else {
      result = deleteUxAnalyticsData(db, selection)
    }
  } finally {
    db.close()
  }
  return result
}
