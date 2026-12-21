import {
  resolveAnalyticsPaths,
  readJsonOptional,
  writeJsonAtomic0600,
  ensureDir0700,
} from './paths.mjs'

export const DEFAULT_SETTINGS = {
  version: 1,
  enabled: true,
  syncPaused: false,
  sources: {
    orchestrator: true,
    smart: false,
    codexNative: false,
    codexRouter: false,
  },
  retentionDays: 365,
  staleRunTimeoutMinutes: 30,
  currency: 'USD',
  timezone: 'local',
  defaultBaseline: 'astra-medium',
  theme: 'system',
  minSamples: 10,
  excludedProjects: [],
  excludedProjectIntervals: {},
  disabledIntervals: [],
  orchestratorDisabledIntervals: [],
  smartDisabledIntervals: [],
  customLabels: {},
}

export function loadSettings(codexHome) {
  const paths = resolveAnalyticsPaths(codexHome)
  const raw = readJsonOptional(paths.settings, {})
  const sources = {
    orchestrator: raw?.sources?.orchestrator !== false,
    smart: raw?.sources?.smart === true,
    codexNative: raw?.sources?.codexNative === true,
    codexRouter: raw?.sources?.codexRouter === true,
  }
  return {
    ...DEFAULT_SETTINGS,
    ...(raw && typeof raw === 'object' ? raw : {}),
    sources,
    excludedProjects: Array.isArray(raw?.excludedProjects)
      ? [...new Set(raw.excludedProjects.filter(x => typeof x === 'string'))]
      : [],
    excludedProjectIntervals: raw?.excludedProjectIntervals && typeof raw.excludedProjectIntervals === 'object'
      ? Object.fromEntries(
          Object.entries(raw.excludedProjectIntervals)
            .filter(([k, v]) => typeof k === 'string' && Array.isArray(v))
            .map(([k, v]) => [k, v.filter(iv => iv && typeof iv.from === 'string')])
        )
      : {},
    disabledIntervals: Array.isArray(raw?.disabledIntervals)
      ? raw.disabledIntervals.filter(iv => iv && typeof iv.from === 'string')
      : [],
    orchestratorDisabledIntervals: Array.isArray(raw?.orchestratorDisabledIntervals)
      ? raw.orchestratorDisabledIntervals.filter(iv => iv && typeof iv.from === 'string')
      : [],
    smartDisabledIntervals: Array.isArray(raw?.smartDisabledIntervals)
      ? raw.smartDisabledIntervals.filter(iv => iv && typeof iv.from === 'string')
      : [],
    customLabels: raw?.customLabels && typeof raw.customLabels === 'object'
      ? { ...raw.customLabels }
      : {},
  }
}

export function saveSettings(patch, codexHome) {
  const paths = resolveAnalyticsPaths(codexHome)
  ensureDir0700(paths.analyticsDir)
  const current = loadSettings(codexHome)
  const orchestratorDisabledIntervals = Array.isArray(current.orchestratorDisabledIntervals)
    ? current.orchestratorDisabledIntervals.filter(iv => typeof iv?.from === 'string').map(iv => ({ ...iv })) : []
  if (typeof patch.sources?.orchestrator === 'boolean' &&
      patch.sources.orchestrator !== current.sources.orchestrator) {
    const now = new Date().toISOString()
    if (patch.sources.orchestrator) {
      for (const interval of orchestratorDisabledIntervals) if (!interval.until) interval.until = now
    } else {
      orchestratorDisabledIntervals.push({ from: now, until: null })
    }
  }
  const smartDisabledIntervals = Array.isArray(current.smartDisabledIntervals)
    ? current.smartDisabledIntervals.filter(iv => typeof iv?.from === 'string').map(iv => ({ ...iv })) : []
  if (typeof patch.sources?.smart === 'boolean' &&
      patch.sources.smart !== current.sources.smart) {
    const now = new Date().toISOString()
    if (patch.sources.smart) {
      for (const interval of smartDisabledIntervals) if (!interval.until) interval.until = now
    } else {
      smartDisabledIntervals.push({ from: now, until: null })
    }
  }
  let nextIntervals = Array.isArray(patch.disabledIntervals)
    ? patch.disabledIntervals
        .filter(iv => iv && typeof iv.from === 'string')
        .map(iv => ({ from: iv.from, until: typeof iv.until === 'string' ? iv.until : null }))
    : [...(current.disabledIntervals || [])]

  // REV3-01: centralizza la transizione disabledIntervals per CLI e HTTP API.
  if (typeof patch.enabled === 'boolean' && !Array.isArray(patch.disabledIntervals)) {
    const nowIso = new Date().toISOString()
    if (!patch.enabled && current.enabled !== false) {
      if (!nextIntervals.some(iv => !iv.until)) {
        nextIntervals.push({ from: nowIso, until: null })
      }
    } else if (patch.enabled && current.enabled === false) {
      for (const iv of nextIntervals) {
        if (!iv.until) iv.until = nowIso
      }
    }
  }

  // REV5-03: traccia gli intervalli temporali di esclusione per ogni progetto (excludedProjects).
  let nextProjIntervals = patch.excludedProjectIntervals && typeof patch.excludedProjectIntervals === 'object'
    ? Object.fromEntries(
        Object.entries(patch.excludedProjectIntervals)
          .filter(([k, v]) => typeof k === 'string' && Array.isArray(v))
          .map(([k, v]) => [k, v.filter(iv => iv && typeof iv.from === 'string').map(iv => ({ from: iv.from, until: typeof iv.until === 'string' ? iv.until : null }))])
      )
    : Object.fromEntries(
        Object.entries(current.excludedProjectIntervals || {}).map(([k, v]) => [k, v.map(iv => ({ ...iv }))])
      )
  if (Array.isArray(patch.excludedProjects) && !patch.excludedProjectIntervals) {
    const nowIso = new Date().toISOString()
    const prevSet = new Set(current.excludedProjects || [])
    const nextList = [...new Set(patch.excludedProjects.filter(x => typeof x === 'string'))]
    const nextSet = new Set(nextList)
    for (const h of nextSet) {
      if (!prevSet.has(h)) {
        if (!Array.isArray(nextProjIntervals[h])) nextProjIntervals[h] = []
        if (!nextProjIntervals[h].some(iv => !iv.until)) {
          nextProjIntervals[h].push({ from: nowIso, until: null })
        }
      }
    }
    for (const h of prevSet) {
      if (!nextSet.has(h) && Array.isArray(nextProjIntervals[h])) {
        for (const iv of nextProjIntervals[h]) {
          if (!iv.until) iv.until = nowIso
        }
      }
    }
  }

  const next = {
    ...current,
    ...(typeof patch.enabled === 'boolean' ? { enabled: patch.enabled } : {}),
    ...(typeof patch.syncPaused === 'boolean' ? { syncPaused: patch.syncPaused } : {}),
    sources: {
      ...current.sources,
      ...(patch.sources && typeof patch.sources === 'object'
        ? {
            ...(typeof patch.sources.orchestrator === 'boolean'
              ? { orchestrator: patch.sources.orchestrator }
              : {}),
            ...(typeof patch.sources.smart === 'boolean'
              ? { smart: patch.sources.smart }
              : {}),
            ...(typeof patch.sources.codexNative === 'boolean'
              ? { codexNative: patch.sources.codexNative }
              : {}),
            ...(typeof patch.sources.codexRouter === 'boolean'
              ? { codexRouter: patch.sources.codexRouter }
              : {}),
          }
        : {}),
    },
    ...(Number.isInteger(patch.retentionDays) && patch.retentionDays >= 1 && patch.retentionDays <= 3650
      ? { retentionDays: patch.retentionDays }
      : {}),
    ...(Number.isInteger(patch.staleRunTimeoutMinutes) && patch.staleRunTimeoutMinutes >= 1 && patch.staleRunTimeoutMinutes <= 1440
      ? { staleRunTimeoutMinutes: patch.staleRunTimeoutMinutes }
      : {}),
    ...(typeof patch.currency === 'string' && /^[A-Z]{3}$/.test(patch.currency)
      ? { currency: patch.currency }
      : {}),
    ...(typeof patch.timezone === 'string' && patch.timezone.length <= 64
      ? { timezone: patch.timezone }
      : {}),
    ...(typeof patch.defaultBaseline === 'string' && /^[a-z0-9-]{1,64}$/.test(patch.defaultBaseline)
      ? { defaultBaseline: patch.defaultBaseline }
      : {}),
    ...(['system', 'light', 'dark'].includes(patch.theme) ? { theme: patch.theme } : {}),
    ...(Number.isInteger(patch.minSamples) && patch.minSamples >= 3 && patch.minSamples <= 1000
      ? { minSamples: patch.minSamples }
      : {}),
    ...(Array.isArray(patch.excludedProjects)
      ? { excludedProjects: [...new Set(patch.excludedProjects.filter(x => typeof x === 'string'))] }
      : {}),
    excludedProjectIntervals: nextProjIntervals,
    disabledIntervals: nextIntervals,
    orchestratorDisabledIntervals,
    smartDisabledIntervals,
    ...(patch.customLabels && typeof patch.customLabels === 'object'
      ? {
          customLabels: Object.fromEntries(
            Object.entries(patch.customLabels)
              .filter(([k, v]) => typeof k === 'string' && typeof v === 'string' && v.trim().length <= 80)
              .map(([k, v]) => [k, v.replace(/[\x00-\x1f\x7f]/g, '').trim()])
          ),
        }
      : {}),
  }
  writeJsonAtomic0600(paths.settings, next)
  return next
}

export function isTimestampDisabled(isoTimestamp, settings) {
  const intervals = settings?.disabledIntervals
  if (!Array.isArray(intervals) || intervals.length === 0 || !isoTimestamp) return false
  const ts = Date.parse(isoTimestamp)
  if (Number.isNaN(ts)) return false
  for (const iv of intervals) {
    const from = Date.parse(iv.from)
    const until = iv.until ? Date.parse(iv.until) : Infinity
    if (!Number.isNaN(from) && ts >= from && ts <= until) return true
  }
  return false
}

export function isProjectExcludedAt(rootHash, isoTimestamp, settings) {
  if (!rootHash) return false
  if (Array.isArray(settings?.excludedProjects) && settings.excludedProjects.includes(rootHash)) {
    return true
  }
  const intervals = settings?.excludedProjectIntervals?.[rootHash]
  if (!Array.isArray(intervals) || intervals.length === 0 || !isoTimestamp) return false
  const ts = Date.parse(isoTimestamp)
  if (Number.isNaN(ts)) return false
  for (const iv of intervals) {
    const from = Date.parse(iv.from)
    const until = iv.until ? Date.parse(iv.until) : Infinity
    if (!Number.isNaN(from) && ts >= from && ts <= until) return true
  }
  return false
}

export function setCollectionEnabled(enabled, codexHome) {
  // Delega a saveSettings così CLI e HTTP API condividono identica gestione di disabledIntervals.
  return saveSettings({ enabled: Boolean(enabled) }, codexHome)
}
