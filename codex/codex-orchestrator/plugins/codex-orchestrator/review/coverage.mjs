// Coverage is a public, structural view of a review round. Free-form notes,
// commands and extended evidence must stay outside this record; proofs are
// referenced only by opaque IDs.

import { isId } from './contracts.mjs'

const STATUSES = Object.freeze(['pass', 'fail', 'blocked', 'not_applicable'])
const CELL_KEYS = new Set(['cellId', 'status', 'proofRef', 'reason'])
const VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,255}$/

function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function isVersion(value) {
  return typeof value === 'string' && VERSION_PATTERN.test(value)
}

function fail(code, field, reason, details = {}) {
  const suffix = reason ? ` (${reason})` : ''
  const error = new Error(`${code} at ${field}${suffix}`)
  error.code = code
  error.field = field
  if (reason) error.reason = reason
  Object.assign(error, details)
  throw error
}

function ownValue(object, key, field) {
  const descriptor = Object.getOwnPropertyDescriptor(object, key)
  if (!descriptor || !Object.hasOwn(descriptor, 'value')) {
    fail('INVALID_FIELD', field, 'accessor_not_allowed')
  }
  return descriptor.value
}

function ids(values, field, { allowEmpty = false } = {}) {
  if (!Array.isArray(values) || (!allowEmpty && values.length === 0)) {
    fail('INVALID_FIELD', field, 'invalid_id_list')
  }
  const result = []
  for (let index = 0; index < values.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(values, String(index))
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) {
      fail('INVALID_FIELD', `${field}[${index}]`, 'accessor_not_allowed')
    }
    const value = descriptor.value
    if (!isId(value)) fail('INVALID_FIELD', `${field}[${index}]`, 'invalid_id')
    if (result.includes(value)) fail('INVALID_FIELD', `${field}[${index}]`, 'duplicate_id')
    result.push(value)
  }
  return result
}

function reviewRejectionReason(reason) {
  if (reason === 'missing_coverage') return 'missing_coverage'
  if (reason === 'missing_proof') return 'missing_proof'
  if (reason === 'duplicate_cell') return 'conflict'
  if (reason === 'version_changed') return 'version_changed'
  return 'invalid_report'
}

/**
 * Validate a complete coverage matrix for one frozen artefact version.
 *
 * `requiredIds` are the mandatory matrix cells. Additional observed cells are
 * allowed, but mandatory cells may not be omitted or repeated. A `pass` or
 * `fail` cell needs a proof reference; a `blocked` or `not_applicable` cell
 * needs an opaque reason. Extended transcripts remain private and are never
 * accepted as part of a published cell.
 *
 * Valid input is returned by identity. Invalid input throws an Error with a
 * stable `code` (`INVALID_FIELD`, `MISSING_FIELD`, `UNKNOWN_FIELD` or
 * `VERSION_MISMATCH`). Structural matrix failures also expose `reason`,
 * using the integration vocabulary `missing_coverage`, `missing_proof`,
 * `duplicate_cell`, `missing_reason` and `invalid_cell`.
 */
export function validateCoverage(cells, options = {}) {
  if (!isPlainObject(options)) fail('INVALID_FIELD', 'options', 'expected_object')
  if (!Object.hasOwn(options, 'requiredIds')) fail('MISSING_FIELD', 'requiredIds')
  if (!Object.hasOwn(options, 'version')) fail('MISSING_FIELD', 'version')

  const requiredIds = ids(ownValue(options, 'requiredIds', 'requiredIds'), 'requiredIds')
  const version = ownValue(options, 'version', 'version')
  if (!isVersion(version)) fail('INVALID_FIELD', 'version', 'invalid_version')

  if (Object.hasOwn(options, 'expectedVersion')) {
    const expectedVersion = ownValue(options, 'expectedVersion', 'expectedVersion')
    if (!isVersion(expectedVersion)) {
      fail('INVALID_FIELD', 'expectedVersion', 'invalid_version')
    }
    if (version !== expectedVersion) {
      fail('VERSION_MISMATCH', 'version', 'version_changed')
    }
  }

  if (!Array.isArray(cells)) {
    fail('INVALID_FIELD', 'coverage', 'invalid_matrix')
  }
  if (cells.length === 0) {
    fail('INVALID_FIELD', 'coverage', 'missing_coverage', { missingId: requiredIds[0] })
  }

  const seen = new Set()
  for (let index = 0; index < cells.length; index += 1) {
    const base = `coverage[${index}]`
    const descriptor = Object.getOwnPropertyDescriptor(cells, String(index))
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) {
      fail('INVALID_FIELD', base, 'accessor_not_allowed')
    }
    const cell = descriptor.value
    if (!isPlainObject(cell)) fail('INVALID_FIELD', base, 'invalid_cell')

    for (const key of ['cellId', 'status']) {
      if (!Object.hasOwn(cell, key)) fail('MISSING_FIELD', `${base}.${key}`)
    }
    for (const key of Object.keys(cell)) {
      if (!CELL_KEYS.has(key)) fail('UNKNOWN_FIELD', `${base}.${key}`)
    }

    const cellId = ownValue(cell, 'cellId', `${base}.cellId`)
    const status = ownValue(cell, 'status', `${base}.status`)
    if (!isId(cellId)) fail('INVALID_FIELD', `${base}.cellId`, 'invalid_id')
    if (!STATUSES.includes(status)) fail('INVALID_FIELD', `${base}.status`, 'invalid_status')

    const hasProof = Object.hasOwn(cell, 'proofRef')
    const hasReason = Object.hasOwn(cell, 'reason')
    const proofRef = hasProof ? ownValue(cell, 'proofRef', `${base}.proofRef`) : undefined
    const reason = hasReason ? ownValue(cell, 'reason', `${base}.reason`) : undefined
    if (hasProof && !isId(proofRef)) {
      fail('INVALID_FIELD', `${base}.proofRef`, 'invalid_id')
    }
    if (hasReason && !isId(reason)) {
      fail('INVALID_FIELD', `${base}.reason`, 'invalid_id')
    }

    if (['pass', 'fail'].includes(status) && !hasProof) {
      fail('INVALID_FIELD', `${base}.proofRef`, 'missing_proof', { cellId })
    }
    if (['blocked', 'not_applicable'].includes(status) && !hasReason) {
      fail('INVALID_FIELD', `${base}.reason`, 'missing_reason', { cellId })
    }
    if (seen.has(cellId)) {
      fail('INVALID_FIELD', `${base}.cellId`, 'duplicate_cell', { cellId })
    }
    seen.add(cellId)
  }

  const missingId = requiredIds.find(cellId => !seen.has(cellId))
  if (missingId) {
    fail('INVALID_FIELD', 'coverage', 'missing_coverage', { missingId })
  }

  return cells
}

/**
 * Pure assessment used by the reviewer-integration flow. An invalid report
 * requests a new integrated report on the same version and frozen round. It
 * never starts a developer. An invalid attempt consumes one reviewer retry;
 * once `retriesUsed` has reached `maxReviewRetries`, the next invalid report
 * pauses the campaign with `review_incomplete`.
 *
 * A structurally valid report with a mandatory blocked cell is not yet ready
 * for acceptance, though it is a valid report and does not ask for a retry.
 */
export function assessCoverage(cells, options = {}) {
  if (!isPlainObject(options)) fail('INVALID_FIELD', 'options', 'expected_object')
  const retriesUsed = Object.hasOwn(options, 'retriesUsed')
    ? ownValue(options, 'retriesUsed', 'retriesUsed')
    : 0
  const maxReviewRetries = Object.hasOwn(options, 'maxReviewRetries')
    ? ownValue(options, 'maxReviewRetries', 'maxReviewRetries')
    : 1
  if (!Number.isSafeInteger(retriesUsed) || retriesUsed < 0) {
    fail('INVALID_FIELD', 'retriesUsed', 'invalid_retry_count')
  }
  if (!Number.isSafeInteger(maxReviewRetries) || maxReviewRetries < 0 || maxReviewRetries > 3) {
    fail('INVALID_FIELD', 'maxReviewRetries', 'invalid_retry_limit')
  }

  let validatedCells
  try {
    validatedCells = validateCoverage(cells, options)
  } catch (error) {
    const integrationReason = error.reason ?? 'invalid_report'
    const exhausted = retriesUsed >= maxReviewRetries
    const versionChanged = integrationReason === 'version_changed'
    const versionDescriptor = Object.getOwnPropertyDescriptor(options, 'version')
    const version = versionDescriptor && Object.hasOwn(versionDescriptor, 'value')
      ? versionDescriptor.value
      : null
    if (versionChanged) {
      return {
        valid: false,
        version,
        code: error.code,
        field: error.field ?? null,
        cellId: null,
        integrationRequired: false,
        integrationReason,
        reviewRejectedReason: 'version_changed',
        sameVersion: false,
        roundUnchanged: false,
        newSnapshotRequired: true,
        developerStarts: 0,
        retriesBefore: retriesUsed,
        retriesAfter: retriesUsed,
        retryAllowed: false,
        exhausted: false,
        outcome: 'testing',
        reason: 'version_changed',
        acceptanceReady: false
      }
    }
    return {
      valid: false,
      version,
      code: error.code,
      field: error.field ?? null,
      cellId: error.cellId ?? error.missingId ?? null,
      integrationRequired: true,
      integrationReason,
      reviewRejectedReason: reviewRejectionReason(integrationReason),
      sameVersion: version,
      roundUnchanged: true,
      developerStarts: 0,
      retriesBefore: retriesUsed,
      retriesAfter: Math.min(retriesUsed + 1, maxReviewRetries),
      retryAllowed: !exhausted,
      exhausted,
      outcome: exhausted ? 'paused' : 'reviewing',
      reason: exhausted ? 'review_incomplete' : integrationReason,
      acceptanceReady: false
    }
  }

  const requiredIds = [...ownValue(options, 'requiredIds', 'requiredIds')]
  const blockedRequiredIds = validatedCells
    .filter(cell =>
      requiredIds.includes(cell.cellId) && cell.status === 'blocked')
    .map(cell => cell.cellId)
  const failedRequiredIds = validatedCells
    .filter(cell =>
      requiredIds.includes(cell.cellId) && cell.status === 'fail')
    .map(cell => cell.cellId)

  return {
    valid: true,
    version: options.version,
    requiredIds,
    presentIds: validatedCells.map(cell => cell.cellId),
    blockedRequiredIds,
    failedRequiredIds,
    integrationRequired: false,
    retriesBefore: retriesUsed,
    retriesAfter: retriesUsed,
    retriesRemaining: Math.max(0, maxReviewRetries - retriesUsed),
    developerStarts: 0,
    acceptanceReady: blockedRequiredIds.length === 0 && failedRequiredIds.length === 0
  }
}
