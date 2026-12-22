// Deterministic synthetic demo aligned with fixtures/ux/oracle.json.

import fs from 'node:fs'

import { computeUxAnalytics } from './metrics/ux-assistance.mjs'

export const UX_DEMO_GENERATED_AT = '2026-12-21T10:20:00.000Z'

let cachedFixture = null

function oracleFixture() {
  if (!cachedFixture) {
    cachedFixture = JSON.parse(
      fs.readFileSync(new URL('./fixtures/ux-oracle.json', import.meta.url), 'utf8'),
    )
  }
  return cachedFixture
}

export function getUxDemoFixture() {
  return structuredClone(oracleFixture())
}

export function buildUxDemoView({ filters = {}, now = UX_DEMO_GENERATED_AT } = {}) {
  const fixture = oracleFixture()
  const view = computeUxAnalytics({
    events: fixture.events,
    legacyAggregates: fixture.legacyAggregates,
    sourceState: {
      telemetryEnabled: true,
      sources: {
        assistance: true,
        continuity: true,
        legacy: true,
        smart: false,
      },
      lastSyncAt: UX_DEMO_GENERATED_AT,
      anomalies: 0,
      sourceErrors: {},
    },
    demo: true,
  }, { filters, now, demo: true })
  view.policy = {
    available: true,
    schemaVersion: 1,
    source: 'demo',
    decisions: { allow: 0, deny: 0 },
    revocations: 0,
    revisions: { global: 0, project: null },
  }
  return view
}
