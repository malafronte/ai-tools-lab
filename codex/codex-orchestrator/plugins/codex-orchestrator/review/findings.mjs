// Findings are public, reference-only records. The registry, reproduction
// transcripts and extended proofs stay private to the supervisor; this module
// accepts only opaque IDs, versions, counters, enums and bounded booleans in
// context. No report text is ever evaluated or treated as an instruction.

import { CLASSIFICATIONS, isId } from './contracts.mjs'

const SEVERITIES = Object.freeze(['P0', 'P1', 'P2', 'P3'])
const VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,255}$/
const URGENCY_RISKS = new Set([
  'data_loss',
  'disclosure',
  'severe_damage',
  'imminent_severe_damage'
])

const REQUIRED_KEYS = Object.freeze({
  findingId: value => isId(value),
  unitId: value => isId(value),
  criterionId: value => isId(value),
  round: value => Number.isSafeInteger(value) && value >= 1 && value <= 30,
  reviewedVersion: value => isVersion(value),
  severity: value => SEVERITIES.includes(value),
  classification: value => CLASSIFICATIONS.includes(value),
  proofRef: value => isId(value)
})

function validIdArray(value) {
  if (!Array.isArray(value)) return false
  const seen = new Set()
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index))
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) return false
    if (!isId(descriptor.value) || seen.has(descriptor.value)) return false
    seen.add(descriptor.value)
  }
  return true
}

const OPTIONAL_KEYS = Object.freeze({
  relatedId: value => isId(value),
  reviewRunId: value => isId(value),
  firstSeenVersion: value => isVersion(value),
  detectableVersion: value => isVersion(value),
  cellId: value => isId(value),
  causeId: value => isId(value),
  componentId: value => isId(value),
  reproId: value => isId(value),
  aliases: validIdArray,
  lateReason: value => isId(value),
  fileIds: validIdArray
})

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

function read(object, key) {
  if ((!isPlainObject(object) && !Array.isArray(object)) ||
      !Object.hasOwn(object, key)) return undefined
  const descriptor = Object.getOwnPropertyDescriptor(object, key)
  return descriptor && Object.hasOwn(descriptor, 'value') ? descriptor.value : undefined
}

function pick(object, keys) {
  if (!isPlainObject(object)) return undefined
  for (const key of keys) {
    const value = read(object, key)
    if (value !== undefined) return value
  }
  return undefined
}

function booleanFlag(context, keys) {
  for (const source of [context, read(context, 'evidence'), read(context, 'verification')]) {
    if (!isPlainObject(source)) continue
    for (const key of keys) {
      const value = read(source, key)
      if (typeof value === 'boolean') return value
    }
  }
  return undefined
}

function idList(value, field) {
  if (!Array.isArray(value)) fail('INVALID_FIELD', field, 'invalid_id_list')
  const result = []
  for (let index = 0; index < value.length; index += 1) {
    const item = read(value, String(index))
    if (!isId(item)) fail('INVALID_FIELD', `${field}[${index}]`, 'invalid_id')
    if (result.includes(item)) fail('INVALID_FIELD', `${field}[${index}]`, 'duplicate_id')
    result.push(item)
  }
  return result
}

/**
 * Validates one public finding record and returns it by identity.
 *
 * Required fields: findingId, unitId, criterionId, round, reviewedVersion,
 * severity, classification, proofRef. The optional fields are the exact
 * reference-only fields accepted by the event contract (relatedId,
 * reviewRunId, firstSeenVersion, detectableVersion, cellId, causeId,
 * componentId, reproId, aliases, lateReason, fileIds).
 *
 * Unknown fields are rejected rather than copied. In particular prompts,
 * commands, scripts, summaries, transcripts and personal notes can never
 * travel in a finding. A finding cannot alias or relate to itself.
 */
export function validateFinding(finding) {
  if (!isPlainObject(finding)) {
    fail('INVALID_FIELD', 'finding', 'expected_object')
  }

  for (const key of Object.keys(REQUIRED_KEYS)) {
    if (!Object.hasOwn(finding, key)) fail('MISSING_FIELD', key)
  }
  for (const key of Object.keys(finding)) {
    if (!Object.hasOwn(REQUIRED_KEYS, key) && !Object.hasOwn(OPTIONAL_KEYS, key)) {
      fail('UNKNOWN_FIELD', key)
    }
  }

  let findingId
  for (const [key, validator] of Object.entries(REQUIRED_KEYS)) {
    const value = ownValue(finding, key, key)
    if (!validator(value)) fail('INVALID_FIELD', key, 'invalid_value')
    if (key === 'findingId') findingId = value
  }

  for (const [key, validator] of Object.entries(OPTIONAL_KEYS)) {
    if (!Object.hasOwn(finding, key)) continue
    const value = ownValue(finding, key, key)
    if (!validator(value)) fail('INVALID_FIELD', key, 'invalid_value')
    if (key === 'aliases' && value.includes(findingId)) {
      fail('INVALID_FIELD', 'aliases', 'alias_conflict', { findingId })
    }
    if (key === 'relatedId' && value === findingId) {
      fail('INVALID_FIELD', 'relatedId', 'self_relation', { findingId })
    }
  }

  return finding
}

function candidateIds(candidate) {
  if (!isPlainObject(candidate)) return []
  const result = []
  const id = read(candidate, 'findingId')
  if (isId(id)) result.push(id)
  const aliases = read(candidate, 'aliases')
  if (Array.isArray(aliases)) {
    for (let index = 0; index < aliases.length; index += 1) {
      const alias = read(aliases, String(index))
      if (isId(alias) && !result.includes(alias)) result.push(alias)
    }
  }
  return result
}

function findingIdentity(finding) {
  return [finding.findingId, ...(finding.aliases ?? [])]
}

function sameIdSet(left, right) {
  return left.some(id => right.includes(id))
}

function sameFingerprint(left, right) {
  if (!isPlainObject(right)) return false
  if (read(right, 'criterionId') !== left.criterionId) return false
  const component = read(right, 'componentId')
  const cause = read(right, 'causeId')
  const repro = read(right, 'reproId')
  if (left.componentId && component && left.componentId !== component) return false
  if (left.causeId && cause && left.causeId !== cause) return false
  if (left.reproId && repro && left.reproId !== repro) return false

  const sameComponent = Boolean(left.componentId && component && left.componentId === component)
  const sameCause = Boolean(left.causeId && cause && left.causeId === cause)
  const sameRepro = Boolean(left.reproId && repro && left.reproId === repro)

  // A file/component or a criterion alone is never enough. At least one
  // structured behaviour anchor must match, and conflicting anchors block the
  // match so two bugs in the same module remain distinct.
  if (sameRepro && (sameComponent || sameCause || !left.componentId || !left.causeId)) return true
  if (sameCause && sameComponent && !left.reproId && !repro) return true
  return false
}

function candidateMatches(finding, candidate) {
  const incoming = findingIdentity(finding)
  const stored = candidateIds(candidate)
  if (stored.length && sameIdSet(incoming, stored)) return 'alias'
  if (sameFingerprint(finding, candidate)) return 'fingerprint'
  return null
}

function findMatch(finding, candidates) {
  let aliasMatch = null
  let fingerprintMatch = null
  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = read(candidates, String(index))
    if (!isPlainObject(candidate)) continue
    const reason = candidateMatches(finding, candidate)
    if (reason === 'alias') {
      if (aliasMatch && candidateIds(aliasMatch)[0] !== candidateIds(candidate)[0]) {
        fail('INVALID_FIELD', 'findings', 'alias_conflict', {
          identifiers: [...findingIdentity(finding)]
        })
      }
      aliasMatch = candidate
    } else if (reason === 'fingerprint') {
      const candidateId = candidateIds(candidate)[0]
      if (fingerprintMatch && candidateIds(fingerprintMatch)[0] !== candidateId) {
        fail('INVALID_FIELD', 'findings', 'ambiguous_finding_match')
      }
      fingerprintMatch = candidate
    }
  }
  if (aliasMatch) return { candidate: aliasMatch, reason: 'alias' }
  if (fingerprintMatch) return { candidate: fingerprintMatch, reason: 'fingerprint' }
  return null
}

/**
 * Resolve an opaque finding identifier through canonical IDs and aliases.
 * Conflicting mappings are rejected; unknown IDs remain themselves so a new
 * finding can be created without fabricating an alias.
 */
export function canonicalFindingId(identifier, findings = []) {
  if (!isId(identifier)) fail('INVALID_FIELD', 'identifier', 'invalid_id')
  if (!Array.isArray(findings)) fail('INVALID_FIELD', 'findings', 'invalid_findings')
  let canonical = null
  for (let index = 0; index < findings.length; index += 1) {
    const candidate = read(findings, String(index))
    const ids = candidateIds(candidate)
    if (!ids.includes(identifier)) continue
    const candidateCanonical = read(candidate, 'findingId')
    if (!isId(candidateCanonical)) {
      fail('INVALID_FIELD', 'findings', 'invalid_canonical_id')
    }
    if (canonical !== null && canonical !== candidateCanonical) {
      fail('INVALID_FIELD', 'findings', 'alias_conflict', { identifier })
    }
    canonical = candidateCanonical
  }
  return canonical ?? identifier
}

function uniqueInOrder(values) {
  const result = []
  for (const value of values) {
    if (value !== undefined && value !== null && !result.includes(value)) result.push(value)
  }
  return result
}

/**
 * Resolve a validated finding against the known registry without mutating
 * either input. Existing aliases and newly supplied aliases are merged under
 * one canonical ID; a separate attempt counter is never created.
 */
export function resolveFinding(finding, findings = [], options = {}) {
  validateFinding(finding)
  if (!Array.isArray(findings)) fail('INVALID_FIELD', 'findings', 'invalid_findings')
  if (!isPlainObject(options)) fail('INVALID_FIELD', 'options', 'expected_object')

  const explicitCanonical = read(options, 'canonicalId')
  const confirmedDuplicateOf = read(options, 'confirmedDuplicateOf')
  if (explicitCanonical !== undefined && !isId(explicitCanonical)) {
    fail('INVALID_FIELD', 'canonicalId', 'invalid_id')
  }
  if (confirmedDuplicateOf !== undefined && !isId(confirmedDuplicateOf)) {
    fail('INVALID_FIELD', 'confirmedDuplicateOf', 'invalid_id')
  }

  let match = findMatch(finding, findings)
  if (confirmedDuplicateOf !== undefined) {
    let explicit = null
    for (let index = 0; index < findings.length; index += 1) {
      const candidate = read(findings, String(index))
      if (candidateIds(candidate).includes(confirmedDuplicateOf)) {
        explicit = candidate
        break
      }
    }
    if (explicit) {
      if (match && read(match.candidate, 'findingId') !== read(explicit, 'findingId')) {
        fail('INVALID_FIELD', 'findings', 'alias_conflict')
      }
      match = { candidate: explicit, reason: 'confirmed_duplicate' }
    } else if (!match && !findingIdentity(finding).includes(confirmedDuplicateOf)) {
      match = {
        candidate: { findingId: confirmedDuplicateOf, aliases: [] },
        reason: 'confirmed_duplicate'
      }
    }
  }

  let canonicalId
  if (match) {
    canonicalId = candidateIds(match.candidate)[0]
  } else if (explicitCanonical !== undefined) {
    canonicalId = explicitCanonical
  } else if (confirmedDuplicateOf !== undefined && !findingIdentity(finding).includes(confirmedDuplicateOf)) {
    canonicalId = confirmedDuplicateOf
  } else {
    canonicalId = finding.findingId
  }

  if (!isId(canonicalId)) fail('INVALID_FIELD', 'canonicalId', 'invalid_id')

  const existingAliases = match ? candidateIds(match.candidate) : []
  const aliases = uniqueInOrder([
    ...existingAliases,
    ...findingIdentity(finding)
  ]).filter(id => id !== canonicalId)

  // A newly supplied canonical ID must not contradict an existing mapping.
  if (match && explicitCanonical !== undefined &&
      explicitCanonical !== canonicalId &&
      !existingAliases.includes(explicitCanonical)) {
    fail('INVALID_FIELD', 'canonicalId', 'canonical_conflict')
  }

  return {
    canonicalId,
    aliases,
    duplicate: Boolean(match),
    matchReason: match?.reason ?? null,
    matchedFindingId: match ? candidateIds(match.candidate)[0] : null
  }
}

/**
 * Consolidate a reviewer batch into a single dossier. Distinct findings share
 * one developer batch; aliases or equivalent fingerprints collapse to one
 * canonical entry with an intervention count of one. Proof references are
 * merged in a separate map so extended evidence never enters the public
 * finding record.
 */
export function consolidateFindings(findings, options = {}) {
  if (!Array.isArray(findings)) fail('INVALID_FIELD', 'findings', 'invalid_findings')
  if (!isPlainObject(options)) fail('INVALID_FIELD', 'options', 'expected_object')
  const existing = read(options, 'existing') ?? []
  if (!Array.isArray(existing)) fail('INVALID_FIELD', 'existing', 'invalid_findings')
  const canonicalOverride = read(options, 'canonicalId')
  const confirmedDuplicate = read(options, 'confirmedDuplicate')
  if (canonicalOverride !== undefined && !isId(canonicalOverride)) {
    fail('INVALID_FIELD', 'canonicalId', 'invalid_id')
  }
  if (confirmedDuplicate !== undefined && typeof confirmedDuplicate !== 'boolean') {
    fail('INVALID_FIELD', 'confirmedDuplicate', 'invalid_value')
  }

  const registry = []
  for (let index = 0; index < existing.length; index += 1) {
    const candidate = read(existing, String(index))
    if (!isPlainObject(candidate)) fail('INVALID_FIELD', `existing[${index}]`, 'invalid_value')
    registry.push(candidate)
  }
  const byInput = []
  const uniqueFindings = []
  const byCanonical = new Map()
  const proofRefsByFinding = new Map()
  const aliasesByFinding = new Map()

  for (let index = 0; index < findings.length; index += 1) {
    const finding = read(findings, String(index))
    validateFinding(finding)
    let resolved
    let matchedPrior = null
    try {
      const resolveOptions = {}
      if (canonicalOverride !== undefined && index === 0 && !findMatch(finding, registry)) {
        resolveOptions.canonicalId = canonicalOverride
      }
      if (confirmedDuplicate === true && index > 0 && !findMatch(finding, registry)) {
        const firstCanonical = byInput[0]?.canonicalId
        if (firstCanonical) resolveOptions.confirmedDuplicateOf = firstCanonical
      }
      resolved = resolveFinding(finding, registry, resolveOptions)
      if (resolved.matchedFindingId) {
        matchedPrior = registry.find(candidate =>
          candidateIds(candidate)[0] === resolved.matchedFindingId) ?? null
      }
    } catch (error) {
      error.field = error.field ? `findings[${index}].${error.field}` : `findings[${index}]`
      throw error
    }

    const existedBefore = byCanonical.has(resolved.canonicalId)
    let canonicalFinding = byCanonical.get(resolved.canonicalId)
    if (!existedBefore) {
      canonicalFinding = {
        ...finding,
        findingId: resolved.canonicalId,
        aliases: [...resolved.aliases]
      }
      if (canonicalFinding.aliases.length === 0) delete canonicalFinding.aliases
      byCanonical.set(resolved.canonicalId, canonicalFinding)
      uniqueFindings.push(canonicalFinding)
      registry.push(canonicalFinding)
    } else {
      const mergedAliases = uniqueInOrder([
        ...(canonicalFinding.aliases ?? []),
        ...resolved.aliases,
        ...findingIdentity(finding)
      ]).filter(id => id !== resolved.canonicalId)
      if (mergedAliases.length) canonicalFinding.aliases = mergedAliases
    }

    aliasesByFinding.set(
      resolved.canonicalId,
      canonicalFinding.aliases ? [...canonicalFinding.aliases] : []
    )
    proofRefsByFinding.set(resolved.canonicalId, uniqueInOrder([
      ...(proofRefsByFinding.get(resolved.canonicalId) ?? []),
      matchedPrior && isId(read(matchedPrior, 'proofRef'))
        ? read(matchedPrior, 'proofRef')
        : undefined,
      finding.proofRef
    ]))
    byInput.push({
      index,
      findingId: finding.findingId,
      canonicalId: resolved.canonicalId,
      duplicate: resolved.duplicate || existedBefore
    })
  }

  const interventionsByFinding = new Map()
  for (const finding of uniqueFindings) interventionsByFinding.set(finding.findingId, 1)

  return {
    findings: uniqueFindings,
    byInput,
    aliasesByFinding: Object.fromEntries(aliasesByFinding),
    proofRefsByFinding: Object.fromEntries(proofRefsByFinding),
    interventionsByFinding: Object.fromEntries(interventionsByFinding),
    sourceCount: findings.length,
    findingCount: uniqueFindings.length,
    duplicateInputs: findings.length - uniqueFindings.length,
    decisions: uniqueFindings.length,
    substantiveInterventions: uniqueFindings.length,
    developerBatches: uniqueFindings.length ? 1 : 0,
    writerAssignments: uniqueFindings.length ? 1 : 0,
    writesBeforeConsolidation: 0
  }
}

function normalizeOutcome(value) {
  if (typeof value !== 'string') return null
  const normalized = value.toLowerCase()
  if (['pass', 'passed', 'verified_fixed'].includes(normalized)) return 'pass'
  if (['fail', 'failed', 'unresolved', 'reopened', 'introduced'].includes(normalized)) return 'fail'
  if (normalized === 'blocked') return 'blocked'
  if (normalized === 'flaky') return 'flaky'
  if (normalized === 'unknown') return 'unknown'
  return null
}

function resultState(items) {
  if (!Array.isArray(items) || items.length === 0) return null
  const states = []
  let unrecognized = false
  for (let index = 0; index < items.length; index += 1) {
    let value = read(items, String(index))
    if (isPlainObject(value)) value = pick(value, ['status', 'outcome', 'result'])
    const state = normalizeOutcome(value)
    if (state) states.push(state)
    else unrecognized = true
  }
  if (states.includes('pass') && states.includes('fail')) return 'mixed'
  if (unrecognized) return 'unknown'
  if (states.every(state => state === 'pass')) return 'pass'
  if (states.every(state => state === 'fail')) return 'fail'
  if (states.includes('blocked')) return 'blocked'
  if (states.includes('unknown')) return 'unknown'
  return null
}

function previousFindingFor(finding, context) {
  const direct = pick(context, ['previousFinding', 'existingFinding', 'priorFinding'])
  if (isPlainObject(direct)) return direct
  const previous = read(context, 'previous')
  if (isPlainObject(previous) &&
      (read(previous, 'findingId') !== undefined ||
       read(previous, 'proofRef') !== undefined ||
       read(previous, 'classification') !== undefined)) {
    return previous
  }
  const sources = [
    read(context, 'existingFindings'),
    read(context, 'findings'),
    read(context, 'registry'),
    read(context, 'previousFindings'),
    read(context, 'knownFindings'),
    read(previous, 'findings'),
    read(context, 'history')
  ]
  let matched = null
  for (const source of sources) {
    if (!Array.isArray(source)) continue
    for (let index = 0; index < source.length; index += 1) {
      const candidate = read(source, String(index))
      if (!isPlainObject(candidate)) continue
      if (findingIdentity(finding).some(id => candidateIds(candidate).includes(id)) ||
          sameFingerprint(finding, candidate)) {
        matched = candidate
      }
    }
  }
  return matched
}

function priorCoverageStatus(finding, context) {
  const direct = pick(context, [
    'priorCellStatus',
    'declaredStatusInR1',
    'declaredStatus',
    'previousCellStatus',
    'previouslyDeclaredStatus'
  ])
  if (typeof direct === 'string') return direct.toLowerCase()

  const cellId = finding.cellId ?? read(context, 'cellId') ?? read(context, 'declaredCell')
  const sources = [
    read(context, 'previousCoverage'),
    read(context, 'priorCoverage'),
    read(context, 'coverageHistory'),
    read(read(context, 'previous'), 'coverage')
  ]
  if (!cellId) return null
  for (const source of sources) {
    if (Array.isArray(source)) {
      let status = null
      for (let index = 0; index < source.length; index += 1) {
        const cell = read(source, String(index))
        if (isPlainObject(cell) && read(cell, 'cellId') === cellId) {
          status = read(cell, 'status')
        }
      }
      if (typeof status === 'string') return status.toLowerCase()
    } else if (isPlainObject(source)) {
      const status = read(source, cellId)
      if (typeof status === 'string') return status.toLowerCase()
    }
  }
  return null
}

/**
 * Derive one of the contract classifications from a finding and private
 * supervisor context. The function is deterministic and checks stale version
 * or round expectations before looking at evidence.
 *
 * Context is read through an allowlist of factual fields. Supported aliases
 * cover the acceptance fixtures: previousFinding/existingFindings, previous
 * coverage cells, priorProofAvailable, passedOnVersion/failedOnVersion,
 * distinctCause, historical testRuns with sameEnvironment, mandate IDs,
 * dependency availability and explicit supervisor flags such as duplicateOf,
 * confirmedDuplicate, reopened, blocked or flaky. When late provenance cannot
 * be established, `unknown` is returned instead of inventing reviewer or
 * developer debt.
 */
export function classifyFinding(finding, context = {}) {
  validateFinding(finding)
  if (!isPlainObject(context)) {
    fail('INVALID_FIELD', 'context', 'expected_object')
  }

  const expectedVersion = pick(context, [
    'expectedVersion',
    'currentVersion',
    'snapshotVersion',
    'reviewedVersion',
    'version'
  ])
  if (expectedVersion !== undefined) {
    if (!isVersion(expectedVersion)) fail('INVALID_FIELD', 'context.version', 'invalid_version')
    if (expectedVersion !== finding.reviewedVersion) {
      fail('VERSION_MISMATCH', 'reviewedVersion', 'version_changed')
    }
  }
  const expectedRound = pick(context, ['expectedRound', 'currentRound', 'round'])
  if (expectedRound !== undefined) {
    if (!Number.isSafeInteger(expectedRound) || expectedRound < 1 || expectedRound > 30) {
      fail('INVALID_FIELD', 'context.round', 'invalid_round')
    }
    if (expectedRound !== finding.round) {
      fail('ROUND_MISMATCH', 'round', 'round_mismatch')
    }
  }

  const explicitClassification = read(context, 'classification')
  if (explicitClassification !== undefined) {
    if (!CLASSIFICATIONS.includes(explicitClassification)) {
      fail('INVALID_FIELD', 'context.classification', 'invalid_value')
    }
    return explicitClassification
  }

  const mandate = read(context, 'mandate')
  const mandateCriteria = pick(context, ['requiredIds', 'criterionIds', 'mandateCriterionIds'])
    ?? pick(mandate, ['requiredIds', 'criterionIds'])
  if (mandateCriteria !== undefined) {
    const criteria = idList(mandateCriteria, 'context.requiredIds')
    if (!criteria.includes(finding.criterionId)) return 'out_of_scope'
  }
  const mandateUnits = pick(context, ['unitIds', 'mandateUnitIds'])
    ?? pick(mandate, ['unitIds'])
  if (mandateUnits !== undefined) {
    const units = idList(mandateUnits, 'context.unitIds')
    if (!units.includes(finding.unitId)) return 'out_of_scope'
  }
  const allowedSeverities = pick(context, ['allowedSeverities'])
    ?? pick(mandate, ['allowedSeverities'])
  if (allowedSeverities !== undefined) {
    if (!Array.isArray(allowedSeverities)) {
      fail('INVALID_FIELD', 'context.allowedSeverities', 'invalid_value')
    }
    const severities = []
    for (let index = 0; index < allowedSeverities.length; index += 1) {
      const severity = read(allowedSeverities, String(index))
      if (!SEVERITIES.includes(severity)) {
        fail('INVALID_FIELD', `context.allowedSeverities[${index}]`, 'invalid_value')
      }
      severities.push(severity)
    }
    if (!severities.includes(finding.severity)) return 'out_of_scope'
  }

  const kind = read(context, 'kind')
  if (read(context, 'outOfScope') === true ||
      read(context, 'inScope') === false ||
      read(context, 'subjectivePreference') === true) {
    return 'out_of_scope'
  }
  if ((read(context, 'approvedScopeChange') === false ||
       read(context, 'authorized') === false) &&
      (read(context, 'newRequirement') === true ||
       (typeof kind === 'string' && (
         kind.includes('requirement') ||
         kind === 'scope-change' ||
         kind === 'subjective-preference')))) {
    return 'out_of_scope'
  }

  if (read(context, 'invalid') === true ||
      read(context, 'valid') === false ||
      read(context, 'counterexamplePassed') === true ||
      read(context, 'counterproofPassed') === true ||
      read(context, 'counterproof') === 'refuted' ||
      read(read(context, 'counterproof'), 'refuted') === true) {
    return 'invalid'
  }

  const duplicateOf = read(context, 'duplicateOf')
  if (duplicateOf !== undefined && !isId(duplicateOf)) {
    fail('INVALID_FIELD', 'context.duplicateOf', 'invalid_id')
  }
  if (read(context, 'duplicate') === true ||
      read(context, 'confirmedDuplicate') === true ||
      duplicateOf !== undefined ||
      read(context, 'sameReport') === true ||
      read(context, 'duplicateMessage') === true) {
    return 'duplicate'
  }

  const currentStatusRaw = pick(context, ['status', 'outcome', 'result', 'evaluation'])
    ?? pick(read(context, 'verification'), ['status', 'outcome', 'result'])
  const currentState = normalizeOutcome(currentStatusRaw)
  const dependencyStatus = read(context, 'dependencyStatus')
  if (read(context, 'blocked') === true ||
      read(context, 'dependencyMissing') === true ||
      read(context, 'missingDependency') === true ||
      read(context, 'dependencyAvailable') === false ||
      read(context, 'environmentAvailable') === false ||
      currentState === 'blocked' ||
      (typeof dependencyStatus === 'string' &&
       ['missing', 'unavailable', 'blocked', 'timeout'].includes(dependencyStatus.toLowerCase()))) {
    return 'blocked'
  }

  const runs = pick(context, ['testRuns', 'attemptResults', 'results'])
    ?? read(read(context, 'evidence'), 'testRuns')
    ?? read(read(context, 'verification'), 'testRuns')
  const runsState = resultState(runs)
  const environmentChanged = read(context, 'environmentChanged') === true ||
    read(context, 'sameEnvironment') === false
  if (read(context, 'flaky') === true ||
      read(context, 'intermittent') === true ||
      (runsState === 'mixed' && !environmentChanged)) {
    return 'flaky'
  }

  const proofAvailable = booleanFlag(context, ['proofAvailable', 'currentProofAvailable'])
  const proofAvailableBefore = booleanFlag(context, [
    'priorProofAvailable',
    'proofAvailablePreviously',
    'proofExistedBefore'
  ])
  const relatedTestsPass = booleanFlag(context, ['relatedTestsPass', 'relatedTestsPassed'])
  const firstProofRound = pick(context, ['firstProofAvailableRound'])
  const proofIsNewForRound = Number.isSafeInteger(firstProofRound) &&
    firstProofRound === finding.round && finding.round > 1
  const priorProofUnavailable = proofAvailableBefore === false || proofIsNewForRound

  if (read(context, 'unknown') === true ||
      read(context, 'cannotDetermine') === true ||
      proofAvailable === false ||
      read(context, 'proofMissing') === true ||
      read(context, 'evidenceStatus') === 'insufficient' ||
      read(context, 'attribution') === 'unknown' ||
      read(context, 'reproduced') === 'unknown' ||
      runsState === 'unknown' ||
      relatedTestsPass === false) {
    return 'unknown'
  }

  const previous = previousFindingFor(finding, context)
  const previousRoot = read(context, 'previous')
  const previousRootFinding = isPlainObject(previousRoot) &&
    (read(previousRoot, 'findingId') !== undefined ||
     read(previousRoot, 'proofRef') !== undefined ||
     read(previousRoot, 'classification') !== undefined)
    ? previousRoot
    : null
  const previousStatusRaw = pick(context, [
    'previousStatus',
    'priorStatus',
    'previousClassification',
    'priorClassification',
    'priorState',
    'statusBefore'
  ])
    ?? pick(previous, ['status', 'classification', 'result', 'outcome'])
    ?? pick(previousRootFinding, ['status', 'classification', 'result', 'outcome'])
  const previousState = normalizeOutcome(previousStatusRaw)
  const priorClosed = previousState === 'pass' ||
    read(context, 'previouslyClosed') === true ||
    read(context, 'wasClosed') === true ||
    read(context, 'wasVerifiedFixed') === true ||
    read(context, 'previouslyVerifiedFixed') === true ||
    (typeof previousStatusRaw === 'string' &&
     ['closed', 'accepted', 'verified_fixed'].includes(previousStatusRaw.toLowerCase()))
  const attemptedFlag = booleanFlag(context, ['attempted', 'previouslyAttempted'])
  const attemptDenied = attemptedFlag === false
  const priorAttempt = !attemptDenied && (
    Boolean(previous) ||
    isId(read(context, 'fixAttemptId')) ||
    isId(read(context, 'previousFixAttemptId')) ||
    isVersion(read(context, 'beforeVersion')) ||
    isVersion(read(context, 'previousVersion')) ||
    isVersion(read(context, 'priorVersion')) ||
    attemptedFlag === true ||
    read(context, 'sameProofFailed') === true ||
    Boolean(previousStatusRaw)
  )

  const failureFlag = booleanFlag(context, [
    'failedNow',
    'sameProofFailed',
    'reproduces',
    'reproduced',
    'stillFails',
    'failsNow',
    'reproductionFailed'
  ])
  const failureNow = failureFlag === true ||
    currentState === 'fail' ||
    runsState === 'fail' ||
    ['unresolved', 'reopened', 'introduced'].includes(finding.classification)

  const passFlag = booleanFlag(context, [
    'testPasses',
    'sameProofPasses',
    'passedNow',
    'reproductionPassed',
    'verifiedFixed'
  ])
  const passNow = passFlag === true ||
    currentState === 'pass' ||
    runsState === 'pass' ||
    finding.classification === 'verified_fixed'

  if (failureNow && priorAttempt && environmentChanged) return 'unknown'

  if (previous && candidateMatches(finding, previous) && !failureNow && !passNow) {
    return 'duplicate'
  }

  const passedOn = pick(context, ['passedOnVersion', 'passedOn', 'passedVersion'])
  const failedOn = pick(context, ['failedOnVersion', 'failedOn', 'failedVersion'])
  const regressionKind = read(context, 'regression') === true ||
    (typeof kind === 'string' && kind === 'regression')
  const patch = read(context, 'patch')
  const patchBefore = pick(patch, ['versionBefore'])
  const patchAfter = pick(patch, ['versionAfter'])
  const passedVersion = isVersion(passedOn) ? passedOn
    : (patchBefore !== undefined && (regressionKind || read(context, 'passedBefore') === true)
        ? patchBefore : undefined)
  const failedVersion = isVersion(failedOn) ? failedOn
    : (patchAfter !== undefined && (regressionKind || read(context, 'failedAfter') === true)
        ? patchAfter : undefined)
  if (passedVersion !== undefined && !isVersion(passedVersion)) {
    fail('INVALID_FIELD', 'context.passedOnVersion', 'invalid_version')
  }
  if (failedVersion !== undefined && !isVersion(failedVersion)) {
    fail('INVALID_FIELD', 'context.failedOnVersion', 'invalid_version')
  }
  const causeDistinct = read(context, 'distinctCause') === true ||
    read(context, 'sameCause') === false ||
    isId(read(context, 'introducedByFixAttemptId')) ||
    isId(read(context, 'introducedBy'))
  const currentVersionMatchesFailure = failedVersion === undefined ||
    failedVersion === finding.reviewedVersion
  if (read(context, 'introduced') === true ||
      (causeDistinct &&
       ((passedVersion !== undefined && failedVersion !== undefined &&
         passedVersion !== failedVersion && currentVersionMatchesFailure) ||
        (read(context, 'passedBefore') === true && failureNow)))) {
    return 'introduced'
  }

  if (read(context, 'reopened') === true || (priorClosed && failureNow)) {
    return 'reopened'
  }

  if (passNow && !failureNow &&
      (read(context, 'verifiedFixed') === true ||
       currentState === 'pass' ||
       priorAttempt)) {
    return 'verified_fixed'
  }

  if ((read(context, 'unresolved') === true ||
       currentState === 'fail' ||
       failureNow) && priorAttempt) {
    return 'unresolved'
  }
  if ((read(context, 'unresolved') === true || currentState === 'fail') &&
      finding.classification === 'unresolved') {
    return 'unresolved'
  }

  const detectableVersion = finding.detectableVersion ?? read(context, 'detectableVersion')
    ?? read(context, 'firstDetectableVersion')
  if (detectableVersion !== undefined && !isVersion(detectableVersion)) {
    fail('INVALID_FIELD', 'context.detectableVersion', 'invalid_version')
  }
  const detectableEarlier = detectableVersion !== undefined &&
    detectableVersion !== finding.reviewedVersion
  const previousCellStatus = priorCoverageStatus(finding, context)
  const declaresHealthyCell = previousCellStatus === 'pass'
  const hadPriorRound = finding.round > 1 ||
    Number.isSafeInteger(read(context, 'priorRound')) && read(context, 'priorRound') > 0 ||
    read(context, 'previousRound') !== undefined ||
    Boolean(previous) ||
    Array.isArray(read(context, 'previousCoverage')) ||
    Array.isArray(read(context, 'coverageHistory'))

  if (finding.round > 1) {
    if (read(context, 'newEvidence') === true ||
        read(context, 'attribution') === 'new_evidence' ||
        priorProofUnavailable) {
      return 'new_evidence'
    }
    if (read(context, 'lateMissed') === true ||
        read(context, 'attribution') === 'late_missed') {
      if (declaresHealthyCell && detectableEarlier) return 'late_missed'
      return 'unknown'
    }
    if (detectableEarlier && declaresHealthyCell) return 'late_missed'
    if (detectableVersion !== undefined || declaresHealthyCell ||
        Array.isArray(read(context, 'previousCoverage')) ||
        read(context, 'priorReports') === true ||
        read(context, 'lateReason') !== undefined ||
        finding.lateReason !== undefined) {
      return 'unknown'
    }
    if (read(context, 'firstSeen') === true) return 'first_seen'
    if (hadPriorRound && ['late_missed', 'new_evidence'].includes(finding.classification)) {
      return 'unknown'
    }
  } else {
    if (read(context, 'firstSeen') === true) return 'first_seen'
    if (finding.classification === 'first_seen') return 'first_seen'
  }

  return finding.classification
}

/**
 * Whether the supervisor may emit an urgent interim warning outside the single
 * consolidated report. P0 always qualifies because its definition is imminent
 * severe harm or data loss. A lower severity needs an explicit disclosure or
 * data-loss context, never merely a dramatic free-text description.
 */
export function isUrgentFinding(finding, context = {}) {
  validateFinding(finding)
  if (!isPlainObject(context)) {
    fail('INVALID_FIELD', 'context', 'expected_object')
  }
  if (finding.severity === 'P0') return true
  const risk = read(context, 'riskKind')
  if (typeof risk === 'string' && URGENCY_RISKS.has(risk)) return true
  if (read(context, 'dataLoss') === true || read(context, 'disclosure') === true) return true
  return read(context, 'urgent') === true
}
