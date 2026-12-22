// Local HTTP adapter for UX assistance analytics.
//
// The dashboard server validates loopback Host/Origin, sets an HttpOnly
// SameSite=Strict session cookie and checks CSRF tokens for mutations. This
// adapter additionally refuses every /api/ux/* request without that session.

import {
  deleteUxAnalyticsAndView,
  getUxAnalyticsStatus,
  getUxAnalyticsView,
  selectUxRequestsPayload,
  selectUxSummaryPayload,
  syncUxAnalyticsAndView,
} from '../ux-api.mjs'
import { setCollectionEnabled } from '../settings.mjs'
import {
  serializeUxExport,
  UX_EXPORT_SCHEMA_VERSION,
} from '../metrics/ux-export.mjs'

const CONTENT_TYPES = {
  json: 'application/json; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
}

function errorResponse(status, code, message) {
  return { status, json: { error: message, code } }
}

function pickFilters(params = {}) {
  const aliases = {
    from: ['from'],
    to: ['to'],
    projectKey: ['projectKey', 'project'],
    model: ['model'],
    role: ['role'],
    setup: ['setup'],
    help: ['help', 'h', 'helpId'],
    reason: ['reason'],
    supervisorRef: ['supervisorRef', 'supervisor'],
  }
  const output = {}
  for (const [key, names] of Object.entries(aliases)) {
    for (const name of names) {
      if (params[name] !== undefined && params[name] !== '') {
        output[key] = params[name]
        break
      }
    }
  }
  return output
}

function fileResponse(format, payload, filename) {
  return {
    status: 200,
    headers: {
      'Content-Type': format === 'csv' ? CONTENT_TYPES.csv : CONTENT_TYPES.json,
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
    },
    body: payload,
  }
}

function statusForError(error) {
  const code = error?.code ?? 'UX_HTTP_ERROR'
  if (['UX_ANALYTICS_INVALID_FILTER', 'UX_ANALYTICS_UNKNOWN_FILTER',
    'UX_CLI_INVALID_FLAG', 'UX_CLI_MISSING_VALUE'].includes(code)) return 400
  if (code === 'UX_ANALYTICS_HOME_INSIDE_PROJECT'
      || code === 'UX_ANALYTICS_UNSAFE_PATH') return 400
  return 500
}

function safeErrorMessage(error) {
  const status = statusForError(error)
  if (status === 400) return error?.message || 'Filtri UX non validi'
  return 'Errore interno analytics UX'
}

export async function resolveUxHttpRoute({
  method = 'GET',
  pathname = '/',
  params = {},
  body = {},
  codexHome,
  projectRoot = null,
  authorized = false,
  now = null,
} = {}) {
  if (!pathname.startsWith('/api/ux/')) return null
  if (!authorized) {
    return errorResponse(403, 'UX_LOCAL_AUTH_REQUIRED', 'Sessione locale richiesta')
  }
  const upper = String(method).toUpperCase()
  const filters = pickFilters(params)
  const effectiveNow = now ?? params.now ?? body?.now ?? null
  const demo = params.demo === 'true' || pathname === '/api/ux/demo'
  try {
    if (pathname === '/api/ux/status') {
      if (upper !== 'GET') return errorResponse(405, 'UX_METHOD_NOT_ALLOWED', 'Metodo non consentito')
      return { status: 200, json: await getUxAnalyticsStatus({ codexHome, projectRoot }) }
    }
    if (pathname === '/api/ux/assistance/summary') {
      if (upper !== 'GET') return errorResponse(405, 'UX_METHOD_NOT_ALLOWED', 'Metodo non consentito')
      const view = await getUxAnalyticsView({
        codexHome, projectRoot, filters, now: effectiveNow, demo,
      })
      return { status: 200, json: selectUxSummaryPayload(view) }
    }
    if (pathname === '/api/ux/assistance/requests') {
      if (upper !== 'GET') return errorResponse(405, 'UX_METHOD_NOT_ALLOWED', 'Metodo non consentito')
      const view = await getUxAnalyticsView({
        codexHome, projectRoot, filters, now: effectiveNow, demo,
      })
      return { status: 200, json: selectUxRequestsPayload(view) }
    }
    if (pathname === '/api/ux/assistance' || pathname === '/api/ux/demo') {
      if (upper !== 'GET') return errorResponse(405, 'UX_METHOD_NOT_ALLOWED', 'Metodo non consentito')
      const view = await getUxAnalyticsView({
        codexHome,
        projectRoot,
        filters,
        now: effectiveNow,
        demo: demo || pathname === '/api/ux/demo',
      })
      return { status: 200, json: view }
    }
    if (pathname.startsWith('/api/ux/export/')) {
      if (upper !== 'GET') return errorResponse(405, 'UX_METHOD_NOT_ALLOWED', 'Metodo non consentito')
      const rawFormat = pathname.slice('/api/ux/export/'.length)
      const format = ['json', 'portable.json', 'requests.csv', 'summary.csv'].includes(rawFormat)
        ? rawFormat : null
      if (!format) return errorResponse(404, 'UX_NOT_FOUND', 'Export UX non trovato')
      const view = await getUxAnalyticsView({
        codexHome, projectRoot, filters, now: effectiveNow, demo,
      })
      const payload = serializeUxExport(view, format)
      const extension = format.endsWith('.csv') ? 'csv' : 'json'
      return fileResponse(
        extension,
        payload,
        `codex-ux-${format.replace('.', '-')}.${extension}`,
      )
    }
    if (pathname === '/api/ux/sync') {
      if (upper !== 'POST') return errorResponse(405, 'UX_METHOD_NOT_ALLOWED', 'Metodo non consentito')
      const result = await syncUxAnalyticsAndView({
        codexHome,
        projectRoot,
        filters,
        now: effectiveNow,
      })
      return { status: 200, json: result }
    }
    if (pathname === '/api/ux/delete') {
      if (upper !== 'POST') return errorResponse(405, 'UX_METHOD_NOT_ALLOWED', 'Metodo non consentito')
      const result = await deleteUxAnalyticsAndView({
        codexHome,
        projectRoot,
        projectKey: body?.projectKey ?? null,
        runId: body?.runId ?? null,
        beforeIso: body?.beforeIso ?? null,
        all: body?.all === true,
        exclude: body?.exclude === true,
        reason: typeof body?.reason === 'string' ? body.reason : 'deleted',
        nowIso: effectiveNow ?? new Date().toISOString(),
      })
      return { status: 200, json: result }
    }
    if (pathname === '/api/ux/exclude') {
      if (upper !== 'POST') return errorResponse(405, 'UX_METHOD_NOT_ALLOWED', 'Metodo non consentito')
      if (typeof body?.projectKey !== 'string' || body.projectKey.length === 0) {
        return errorResponse(400, 'UX_ANALYTICS_INVALID_FILTER', 'projectKey obbligatorio')
      }
      const result = await deleteUxAnalyticsAndView({
        codexHome,
        projectRoot,
        projectKey: body.projectKey,
        exclude: true,
        reason: typeof body.reason === 'string' ? body.reason : 'excluded',
        nowIso: effectiveNow ?? new Date().toISOString(),
      })
      return { status: 200, json: result }
    }
    if (pathname === '/api/ux/settings') {
      if (upper !== 'POST') return errorResponse(405, 'UX_METHOD_NOT_ALLOWED', 'Metodo non consentito')
      if (typeof body?.enabled !== 'boolean') {
        return errorResponse(400, 'UX_INVALID_SETTING', 'enabled booleano obbligatorio')
      }
      const settings = setCollectionEnabled(body.enabled, codexHome)
      return {
        status: 200,
        json: {
          schemaVersion: UX_EXPORT_SCHEMA_VERSION,
          enabled: settings.enabled,
        },
      }
    }
    return errorResponse(404, 'UX_NOT_FOUND', 'Endpoint UX non trovato')
  } catch (error) {
    return errorResponse(statusForError(error), error?.code ?? 'UX_HTTP_ERROR', safeErrorMessage(error))
  }
}
