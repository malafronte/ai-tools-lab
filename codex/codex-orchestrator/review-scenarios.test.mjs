import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync
} from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  assertSequenceProperties,
  canonicalJson,
  canonicalizeEvents,
  generateSeedSet,
  generateSequence,
  inspectCanonicalEvents,
  minimizeFailingCase,
  summarizeEconomicLedger
} from './fixtures/review-loop/scenarios/oracle.mjs'
import { buildFailureArtifact } from './fixtures/review-loop/scenarios/generate-seeded.mjs'
import { nextState, toEvent } from './plugins/codex-orchestrator/review/contracts.mjs'

const NATIVE_ROOT = dirname(fileURLToPath(import.meta.url))
const SCENARIO_DIR = join(NATIVE_ROOT, 'fixtures', 'review-loop', 'scenarios')
const FIXTURE_FILES = [
  'manifest.json',
  'config-and-scope.json',
  'review-quality.json',
  'six-round-adaptive.json',
  'governance-and-recovery.json',
  'budget-and-economics.json',
  'events-resilience-privacy.json',
  'negative.json',
  'seeds.json'
]

function readJson(name) {
  return JSON.parse(readFileSync(join(SCENARIO_DIR, name), 'utf8'))
}

const fixtures = Object.fromEntries(FIXTURE_FILES.map(name => [name, readJson(name)]))
const manifest = fixtures['manifest.json']
const seedsSpec = fixtures['seeds.json']
const allCaseIds = new Map()
for (const name of FIXTURE_FILES) {
  for (const item of fixtures[name].cases ?? []) {
    assert(!allCaseIds.has(item.id), `duplicate fixture case id: ${item.id}`)
    allCaseIds.set(item.id, { fixture: name, item })
  }
}

function scenarioCase(id) {
  const found = allCaseIds.get(id)
  assert(found, `missing fixture case: ${id}`)
  return found.item
}

function expectedIds(...ids) {
  return ids.map(scenarioCase).map(item => item.id)
}

function toCsvSafe(value) {
  return /^[=+\-@]/.test(value) ? `'${value}` : value
}

function replayGeneratedEvents(events) {
  const initial = campaignId => ({ campaignId, campaignRev: 0, state: 'draft', round: 0, fixPass: 0 })
  const project = (previous, event) => {
    const before = previous ?? initial(event.campaignId)
    const snapshot = { ...before, state: nextState(before, event), campaignRev: event.campaignRev }
    if (event.type === 'paused') snapshot.resumeState = before.state
    if (event.type === 'resumed') delete snapshot.resumeState
    if (event.type === 'tests_completed') snapshot.round += 1
    if (event.type === 'triaged' && event.findingIds.length > 0) snapshot.fixPass += 1
    if (event.version) snapshot.version = event.version
    return snapshot
  }
  const ordered = canonicalizeEvents(events).events
  let snapshot
  for (const event of ordered) {
    const { campaignRev, eventId, at, ...payload } = event
    const replayed = toEvent({ ...payload, expectedRev: campaignRev - 1 },
      snapshot ?? initial(event.campaignId), at)
    assert.equal(canonicalJson(replayed), canonicalJson(event))
    snapshot = project(snapshot, replayed)
  }
  return snapshot
}

test('manifest collega ogni criterio T01-T45 a una prova sintetica risolvibile', () => {
  assert.equal(manifest.schemaVersion, 1)
  assert.equal(manifest.synthetic, true)
  assert.equal(manifest.provenance.containsRealHistory, false)
  assert.equal(manifest.provenance.requiresNetwork, false)
  assert.equal(manifest.provenance.requiresRealModel, false)
  assert.equal(manifest.provenance.requiresRealCodexHome, false)
  const criteriaIds = Object.keys(manifest.criteria).sort()
  const expected = Array.from({ length: 45 }, (_, index) =>
    `T${String(index + 1).padStart(2, '0')}`)
  assert.deepEqual(criteriaIds, expected)
  assert.equal(manifest.fixtures.length, 8)

  for (const relativeFixture of manifest.fixtures) {
    const name = basename(relativeFixture)
    assert.ok(FIXTURE_FILES.includes(name), `fixture non dichiarata nel test: ${name}`)
    assert.equal(relative(SCENARIO_DIR, resolve(SCENARIO_DIR, name)).includes('..'), false)
  }

  for (const [criterionId, entry] of Object.entries(manifest.criteria)) {
    const fixtureName = basename(entry.fixture)
    const fixture = fixtures[fixtureName]
    assert.ok(fixture, `fixture mancante per ${criterionId}`)
    assert.equal(fixture.synthetic, true)
    assert.ok(entry.cases.length > 0, `nessun caso per ${criterionId}`)
    assert.ok(entry.cases.includes(entry.proofId), `prova non inclusa per ${criterionId}`)
    for (const caseId of entry.cases) {
      const item = fixture.cases.find(candidate => candidate.id === caseId)
      assert.ok(item, `caso ${caseId} assente in ${fixtureName}`)
      assert.ok(item.criteria.includes(criterionId), `caso ${caseId} non dichiara ${criterionId}`)
      assert.ok(typeof item.proof === 'string' && item.proof.length > 20)
      assert.ok(item.input && typeof item.input === 'object')
      assert.ok(item.expected && typeof item.expected === 'object')
    }
  }
})

test('i dati sono sintetici, offline e privi di percorsi personali o segreti', () => {
  const files = readdirSync(SCENARIO_DIR).filter(name => /\.(?:json|mjs|md)$/.test(name))
  for (const name of files) {
    const text = readFileSync(join(SCENARIO_DIR, name), 'utf8')
    assert.equal(/\/Users\/|\/home\/|(?:^|[\s"'`])[A-Za-z]:\\/m.test(text), false,
      `percorso personale in ${name}`)
    assert.equal(/https?:\/\//i.test(text), false, `URL remoto in ${name}`)
    assert.equal(/-----BEGIN [A-Z ]*PRIVATE KEY-----|ghp_[A-Za-z0-9]+|sk-[A-Za-z0-9]{8,}/.test(text), false,
      `segreto sintetico o reale vietato in ${name}`)
    assert.equal(/\bfetch\s*\(|node:https?|from ['"]https?['"]/.test(text), false,
      `accesso di rete in ${name}`)
  }
  for (const name of FIXTURE_FILES) {
    const fixture = fixtures[name]
    assert.equal(fixture.synthetic, true)
    assert.equal(fixture.schemaVersion, 1)
  }
})

test('T01-T04, T19-T21, T41 e T43 rispettano configurazione, scope e revoche', () => {
  const t01 = scenarioCase('T01.default-off')
  assert.deepEqual(t01.input.global, {})
  assert.equal(t01.expected.blockPresent, false)
  assert.equal(t01.expected.enabled, false)
  assert.equal(t01.expected.extraReviewWorkers, 0)
  assert.equal(t01.expected.legacyFlowUnchanged, true)
  assert.deepEqual(
    [t01.expected.maxRounds, t01.expected.maxFixPasses, t01.expected.maxAttempts ?? 4],
    [5, 4, 4]
  )

  const t02 = scenarioCase('T02.precedence-unset')
  let value = t02.input.global.maxRounds
  const sequence = []
  const origins = []
  for (const operation of t02.input.operations) {
    if (operation === 'useCampaignOverride') {
      value = t02.input.campaignOverrideA.maxRounds
      origins.push('override')
    } else if (operation === 'unsetCampaignOverride') {
      value = t02.input.projectA.maxRounds
      origins.push('project')
    } else {
      value = t02.input.global.maxRounds
      origins.push('global')
    }
    sequence.push(value)
  }
  assert.deepEqual(sequence, [6, 8, 5])
  assert.deepEqual(sequence, t02.expected.effectiveSequenceA)
  assert.deepEqual(origins, t02.expected.originsSequenceA)
  assert.equal(t02.input.projectB.maxRounds ?? t02.input.global.maxRounds, t02.expected.effectiveProjectBAlways)

  const t03 = scenarioCase('T03.validation-atomic')
  assert.equal(t03.input.acceptedPatches.length, t03.expected.acceptedCount)
  assert.ok(t03.input.invalidPatches.some(patch => patch.maxRounds === 0))
  assert.ok(t03.input.invalidPatches.some(patch => patch.maxWorkerStarts === -1))
  assert.ok(t03.input.invalidPatches.some(patch => patch.maxFixPasses === false))
  assert.ok(t03.input.invalidPatches.some(patch => patch.blockingSeverities?.length === 3))
  assert.ok(t03.input.invalidPatches.some(patch => patch.budget?.maxCost === 12.5 && patch.budget.currency === null))
  assert.equal(t03.input.acceptedPatches.some(patch => patch.autoFix === false), true)
  assert.equal(t03.input.acceptedPatches.some(patch => patch.maxFixPasses === 0), true)
  assert.equal(t03.expected.invalidAllRejectedAtomically, true)
  assert.equal(t03.expected.partialWriteCount, 0)

  const t04 = scenarioCase('T04.audit-readonly')
  assert.equal(t04.input.global.autoFix, true)
  assert.equal(t04.expected.developerStarts, 0)
  assert.equal(t04.expected.fileWrites, 0)
  assert.deepEqual(t04.expected.finalFiles, t04.input.initialFiles)
  assert.equal(t04.expected.autoFixIgnoredForAudit, true)

  const t19 = scenarioCase('T19.route-unavailable')
  assert.equal(t19.expected.missingBase.promotion, false)
  assert.equal(t19.expected.exhausted.outcome, 'paused')
  assert.equal(t19.expected.exhausted.forbiddenDispatch, false)
  for (const attempt of t19.input.attempts.filter(item => item.requestedLevel >= 6)) {
    assert.equal(attempt.round, 1)
    assert.equal(attempt.demonstratedDifficulty, false)
    assert.equal(attempt.explicitRequest, false)
  }
  assert.equal(t19.expected.l6RoundOne.accepted, false)
  assert.equal(t19.expected.l7RoundOne.accepted, false)
  assert.equal(t19.expected.promotionsByRoundAlone, 0)

  const t20 = scenarioCase('T20.profile-modes')
  assert.deepEqual(t20.input.modes.map(mode => mode.id),
    ['hybrid', 'external-only', 'openai-only', 'fixed'])
  for (const mode of t20.input.modes) {
    for (const role of Object.values(mode.roles)) {
      const provider = role.split('/')[0]
      assert.ok(mode.allowedProviders.includes(provider), `provider fuori modalità ${mode.id}`)
    }
    assert.equal(t20.expected.modeOutcomes[mode.id].withinMode, true)
    assert.equal(t20.expected.modeOutcomes[mode.id].modeMutated, false)
  }
  assert.equal(t20.expected.routerAbsent.outcome, 'paused')
  assert.equal(t20.expected.routerAbsent.delegations, 0)

  const t21 = scenarioCase('T21.permission-revocation')
  assert.equal(t21.input.securityFlag, true)
  assert.equal(t21.input.providerPolicy.untrusted.includes(t21.input.requestedUntrusted), true)
  assert.equal(t21.expected.untrustedDispatchCount, 0)
  assert.equal(t21.input.pausedCampaign.permissionAtResume.length, 0)
  assert.equal(t21.expected.resumed, false)
  assert.equal(t21.expected.resumeDelegations, 0)

  const t41 = scenarioCase('T41.live-restriction')
  assert.equal(t41.input.current.tokensSpent <= t41.input.initialSettings.maxTokens, true)
  const remainingRounds = t41.input.updatedSettings.maxRounds - t41.input.current.round
  const remainingTokens = t41.input.updatedSettings.maxTokens - t41.input.current.tokensSpent
  assert.equal(remainingRounds, t41.expected.roundsRemaining)
  assert.equal(remainingTokens, t41.expected.tokensRemaining)
  assert.equal(t41.input.nextEstimateTokens > remainingTokens, true)
  assert.equal(t41.expected.nextDelegationAllowed, false)
  assert.equal(t41.expected.countersReset, false)
  assert.equal(t41.expected.tokensSpent, 7000)

  const t43 = scenarioCase('T43.prompt-intents')
  assert.equal(t43.input.installations.length, 2)
  assert.equal(t43.expected.installationsEquivalent, true)
  assert.equal(t43.expected.target.campaignStarts, 1)
  assert.equal(t43.expected.target.overrideScope, 'campaign')
  assert.equal(t43.expected.audit.developerStarts, 0)
  assert.equal(t43.expected.audit.fileWrites, 0)
  assert.equal(t43.expected.extended.persistedGlobally, false)
  assert.equal(t43.expected.persistentChangesOutsideRequestedCampaign, 0)
})

test('T05-T12, T15, T18, T44 e T45 coprono qualità, alias, stalli e chiusura', () => {
  const t05 = scenarioCase('T05.clean-first-review')
  const report = t05.input.rounds[0]
  assert.deepEqual(report.coverage.map(cell => cell.cellId), t05.input.requiredCells)
  assert.equal(report.coverage.every(cell => cell.status === 'pass' && cell.proofRef), true)
  assert.equal(report.findings.length, 0)
  assert.equal(t05.expected.roundsUsed, 1)
  assert.equal(t05.expected.fixPassesUsed, 0)
  assert.equal(t05.expected.finalSupervisorCheck, true)
  assert.equal(t05.expected.outcome, 'accepted')

  const t06 = scenarioCase('T06.report-retries')
  for (const attempt of t06.input.attempts.slice(0, 3)) {
    const ids = attempt.coverage.map(cell => cell.cellId)
    const missing = t06.input.requiredCells.some(cellId => !ids.includes(cellId))
    const missingProof = attempt.coverage.some(cell => cell.status === 'pass' && !cell.proofRef)
    const duplicate = new Set(ids).size !== ids.length
    assert.ok(missing || missingProof || duplicate, attempt.id)
  }
  assert.equal(t06.expected.developerStartsForInvalidReports, 0)
  assert.equal(t06.expected.developerEscalationsForInvalidReports, 0)
  assert.equal(t06.expected.sameVersionForRetry, t06.input.reviewedVersion)
  assert.equal(t06.expected.roundUnchanged, 1)
  assert.equal(t06.expected.exhaustedOutcome, 'paused')
  assert.equal(t06.input.exhaustionAttempts.length > t06.input.maxReviewRetries, true)

  const t07 = scenarioCase('T07.consolidated-dossier')
  assert.equal(t07.input.reviewerMessages.length, 3)
  assert.equal(new Set(t07.input.reviewerMessages.map(message => message.findingId)).size, 3)
  assert.equal(t07.expected.consolidatedDossierCount, 1)
  assert.equal(t07.expected.developerBatches, 1)
  assert.equal(t07.expected.writesBeforeConsolidation, 0)

  const t08 = scenarioCase('T08.alias-dedup')
  assert.equal(t08.input.proposed.length, 2)
  assert.equal(t08.input.proposed[0].behavior, t08.input.proposed[1].behavior)
  assert.equal(t08.expected.findingCount, 1)
  assert.equal(t08.expected.aliases.length, 2)
  assert.equal(t08.expected.substantiveInterventions, 1)
  assert.equal(t08.expected.decisions, 1)

  const t09 = scenarioCase('T09.route-isolation')
  const [findingA, findingB, findingC] = t09.input.findings
  assert.equal(findingA.status, 'unresolved')
  assert.equal(findingB.status, 'verified_fixed')
  assert.equal(findingC.firstCorrection, true)
  assert.equal(t09.expected.A.nextLevel > findingA.previousLevel, true)
  assert.equal(t09.expected.C.nextLevel, t09.input.baseLevel)
  assert.equal(t09.expected.C.developerPenaltyFromA, false)
  assert.equal(t09.expected.interventionsSerializedOnSharedFile, true)

  const t10 = scenarioCase('T10.regression-scope')
  const regression = t10.input.observed.find(item => item.kind === 'regression')
  const requirement = t10.input.observed.find(item => item.kind === 'new-user-requirement')
  assert.equal(regression.passedOn, 'v2')
  assert.equal(regression.failedOn, 'v3')
  assert.equal(t10.expected.regression.classification, 'introduced')
  assert.equal(t10.expected.regression.regressionTestRequired, true)
  assert.equal(t10.expected.regression.automaticPromotion, false)
  assert.equal(requirement.approvedScopeChange, false)
  assert.equal(t10.expected.newRequirement.classification, 'out_of_scope')
  assert.equal(t10.expected.newRequirement.automaticPromotion, false)

  const t11 = scenarioCase('T11.new-evidence')
  assert.equal(t11.input.priorProofAvailable, false)
  assert.equal(t11.expected.classification, 'new_evidence')
  assert.equal(t11.expected.developerDebt + t11.expected.reviewerDebt, 0)
  assert.equal(t11.expected.promoted, false)

  const t12 = scenarioCase('T12.late-missed-p1')
  assert.equal(t12.input.severity, 'P1')
  assert.equal(t12.input.declaredStatusInR1, 'pass')
  assert.equal(t12.expected.classification, 'late_missed')
  assert.equal(t12.expected.reviewerGapCount, 1)
  assert.equal(t12.expected.targetedReReviewRequired, true)
  assert.equal(t12.expected.gapCountDoesNotGrowWithMentions, true)

  const t15 = scenarioCase('T15.new-tickets-no-round-promotion')
  assert.equal(t15.input.rounds.length, 4)
  assert.equal(new Set(t15.input.rounds.map(item => item.findingId)).size, 4)
  assert.deepEqual(t15.expected.attemptsByFinding, { N1: 1, N2: 1, N3: 1, N4: 1 })
  assert.equal(Object.values(t15.expected.levels).every(level => level === t15.input.baseLevel), true)
  assert.deepEqual(t15.expected.promotions, [])
  assert.equal(t15.expected.roundBasedPromotions, 0)

  const t18 = scenarioCase('T18.help-idempotency')
  const uniqueRequests = new Map()
  for (const request of t18.input.requests) {
    uniqueRequests.set(request.requestId, (uniqueRequests.get(request.requestId) ?? 0) + 1)
  }
  assert.equal(uniqueRequests.size, 2)
  assert.equal(uniqueRequests.get('help-1'), 2)
  assert.equal(t18.expected.responsesByRequest['help-1'], 1)
  assert.equal(t18.expected.correctionsByIncident['inc-1'], 1)
  assert.equal(t18.input.correctionAttempts.length, 2)
  assert.equal(
    t18.expected.totalCostMinor,
    2 * t18.input.costsMinor.helpResponse + t18.input.costsMinor.correction
  )
  assert.equal(t18.expected.duplicateCostMinor, 0)

  const t44 = scenarioCase('T44.flaky-missing-creative')
  const flaky = t44.input.cases.find(item => item.id === 'flaky-regression')
  assert.equal(new Set(flaky.testRuns).size > 1, true)
  const missing = t44.input.cases.find(item => item.id === 'missing-proof')
  assert.equal(missing.proofRef, null)
  const creative = t44.input.cases.find(item => item.id === 'creative-delivery')
  assert.equal(creative.rubric.length >= 5, true)
  assert.equal(t44.expected.flakyClassification, 'flaky')
  assert.equal(t44.expected.automaticDeveloperEscalations, 0)
  assert.equal(t44.expected.subjectivePreferenceSeparateFromDefect, true)

  const t45 = scenarioCase('T45.p3-separate')
  assert.equal(t45.input.mandatoryCriteriaSatisfied, true)
  assert.equal(t45.input.potentialSuggestionsByRound.every(item => item.severity === 'P3'), true)
  assert.equal(t45.input.blockingSeverities.includes('P3'), false)
  assert.equal(t45.expected.roundsExecuted, 1)
  assert.equal(t45.expected.blockingOpen, 0)
  assert.equal(t45.expected.automaticFixPassesForP3, 0)
  assert.equal(t45.expected.outcome, 'accepted')
})

test('T13 sei round producono 5 lotti, 8 interventi, 3 su C e completezza 2/3', () => {
  const item = scenarioCase('six-rounds.oracle')
  const { input, expected } = item
  assert.equal(input.rounds.length, 6)
  assert.deepEqual(input.settings, {
    mode: 'adaptive',
    maxRounds: 8,
    maxFixPasses: 7,
    maxFixAttemptsPerFinding: 5,
    maxStalledRounds: 2,
    requireRegressionTests: true,
    requireFinalVerification: true,
    independentReviewer: true,
    freshReviewerContext: true
  })
  assert.equal(input.plannedRounds, 6)
  assert.deepEqual(expected.configuredLimits, {
    maxRounds: 8,
    maxFixPasses: 7,
    maxFixAttemptsPerFinding: 5,
    maxStalledRounds: 2
  })
  assert.deepEqual(expected.limitUsage, {
    rounds: 6,
    fixPasses: 5,
    maxAttemptsOnSingleFinding: 3,
    stalledRoundsBeforeDiagnosis: 2
  })
  assert.equal(input.settings.maxRounds - expected.roundsUsed, expected.remainingCapacity.rounds)
  assert.equal(input.settings.maxFixPasses - expected.fixPassesUsed, expected.remainingCapacity.fixPasses)
  assert.equal(
    input.settings.maxFixAttemptsPerFinding - expected.interventionsByFinding.C,
    expected.remainingCapacity.additionalAttemptsForC
  )
  assert.deepEqual(input.rounds.map(round => round.version), ['v1', 'v2', 'v3', 'v4', 'v5', 'v6'])
  const passes = input.rounds.filter(round => round.fixPass)
  assert.equal(passes.length, 5)
  assert.deepEqual(passes.map(pass => pass.fixPass.pass), [1, 2, 3, 4, 5])

  const assignments = passes.flatMap(pass => pass.fixPass.assignments)
  const byFinding = {}
  for (const assignment of assignments) {
    byFinding[assignment.findingId] = (byFinding[assignment.findingId] ?? 0) + 1
  }
  assert.equal(assignments.length, expected.totalFixInterventions)
  assert.equal(assignments.length, 8)
  assert.deepEqual(byFinding, expected.interventionsByFinding)
  assert.equal(byFinding.C, 3)

  const promotionsByFinding = {}
  const promotionPaths = {}
  for (const assignment of assignments) {
    if (assignment.toLevel > assignment.fromLevel) {
      promotionsByFinding[assignment.findingId] = true
      promotionPaths[assignment.findingId] ??= [assignment.fromLevel]
      promotionPaths[assignment.findingId].push(assignment.toLevel)
    }
  }
  assert.deepEqual(Object.keys(promotionsByFinding).sort(), expected.promotedFindings)
  assert.deepEqual(promotionPaths, expected.promotionPaths)
  assert.equal(input.rounds[0].fixPass.assignments.every(assignment =>
    assignment.fromLevel === assignment.toLevel), true)
  assert.equal(expected.roundNumberAloneAuthorizedL6, false)

  const classifications = {}
  const finalStates = {}
  for (const round of input.rounds) {
    for (const observation of round.observations) {
      classifications[observation.findingId] ??= observation.classification
      finalStates[observation.findingId] = observation.classification
    }
  }
  assert.deepEqual(classifications, expected.classifications)
  assert.deepEqual(finalStates, expected.finalFindingStates)

  const roundOne = new Set(input.rounds[0].observations.map(item => item.findingId))
  const detectableInRoundOne = Object.entries(classifications)
    .filter(([, classification]) => ['first_seen', 'late_missed'].includes(classification))
    .map(([findingId]) => findingId)
  const foundInitially = detectableInRoundOne.filter(findingId => roundOne.has(findingId))
  assert.equal(foundInitially.length, 2)
  assert.equal(detectableInRoundOne.length, 3)
  assert.equal(expected.initialReviewerCompleteness.numerator, foundInitially.length)
  assert.equal(expected.initialReviewerCompleteness.denominator, detectableInRoundOne.length)
  const roundedPercent = (Math.round(foundInitially.length * 1000 / detectableInRoundOne.length) / 10)
    .toFixed(1).replace('.', ',') + '%'
  assert.equal(expected.initialReviewerCompleteness.display, roundedPercent)
  assert.equal(roundedPercent, '66,7%')

  const lateFindings = {
    omission: Object.values(classifications).filter(value => value === 'late_missed').length,
    newEvidence: Object.values(classifications).filter(value => value === 'new_evidence').length,
    introduced: Object.values(classifications).filter(value => value === 'introduced').length,
    unknown: Object.values(classifications).filter(value => value === 'unknown').length
  }
  assert.deepEqual(lateFindings, expected.lateFindings)
  assert.equal(input.rounds.flatMap(round => round.diagnosis ? [round.diagnosis] : []).length, 1)
  assert.equal(input.finalCheck.reviewedVersion, input.rounds.at(-1).version)
  assert.equal(expected.finalVerification.sameVersionAsLastFix, true)
  assert.equal(expected.outcome, 'accepted')
  assert.deepEqual(expected.residualOpenFindings, [])
})

test('T14, T16, T17, T22 e T42 limitano stalli, tentativi, writer e riaperture', () => {
  const t14 = scenarioCase('T14.stall-diagnosis')
  assert.equal(t14.input.rounds.filter(round => round.status === 'unresolved' &&
    round.consecutiveStalledRounds >= t14.input.settings.maxStalledRounds).length >= 1, true)
  assert.equal(t14.expected.diagnoses, 1)
  assert.equal(t14.expected.alternativeAttemptsExecuted, 1)
  assert.equal(t14.expected.outcome, 'incomplete')
  assert.equal(t14.expected.reason, 'persistent_stall')
  assert.deepEqual(t14.expected.residualOpenFindings, ['X'])

  const t16 = scenarioCase('T16.terminal-round-no-fix')
  const single = t16.input.scenarios.find(item => item.id === 'single-round')
  assert.equal(single.maxRounds, 1)
  assert.equal(t16.expected.singleRound.fixPasses, 0)
  const last = t16.input.scenarios.find(item => item.id === 'last-round-blocking')
  assert.equal(last.reports.at(-1).round, last.maxRounds)
  assert.equal(t16.expected.lastRoundBlocking.extraWriteDelegations, 0)
  assert.equal(t16.expected.unverifiedAutomaticChanges, 0)
  assert.ok(t16.expected.singleRound.residuals.length > 0)

  const t17 = scenarioCase('T17.attempt-limit-alias')
  assert.equal(t17.input.priorInterventions.length, t17.input.settings.maxFixAttemptsPerFinding)
  assert.equal(t17.expected.thirdInterventionAccepted, false)
  assert.equal(t17.expected.aliasMerged, true)
  assert.equal(t17.expected.fixPassCountAfterRejection, 2)
  assert.equal(t17.expected.roundCapacityRemaining > 0, true)

  const t22 = scenarioCase('T22.single-writer')
  const requestedFiles = t22.input.reservations.flatMap(item => item.fileIds)
  assert.equal(new Set(requestedFiles).size, 1)
  assert.equal(t22.expected.maxConcurrentWriters, t22.input.fileLocks['src/shared.mjs'].maxConcurrentWriters)
  assert.deepEqual(t22.expected.initialApproved, ['W1'])
  assert.deepEqual(t22.expected.initiallyQueued, ['W2'])
  assert.deepEqual(t22.expected.writerOrder, ['W1', 'W2'])
  assert.deepEqual(t22.expected.finalProofIncludes, ['W1', 'W2'])

  const t42 = scenarioCase('T42.takeover-replay')
  const uniqueCloses = new Set(t42.input.closeEvents.map(event => event.eventId))
  assert.equal(t42.input.closeEvents.length, 2)
  assert.equal(uniqueCloses.size, t42.expected.uniqueCloseEventsApplied)
  assert.equal(t42.input.run.terminal, true)
  assert.equal(t42.expected.retryAccepted, false)
  assert.equal(t42.expected.newNativeRunsCreated, 0)
  assert.equal(t42.expected.terminalRunReopened, false)
  assert.equal(t42.expected.hiddenRestartDelegations, 0)
})

test('T27-T32 e T37-T38 riconciliano budget, valute, provider e viste a mano', () => {
  const t27 = scenarioCase('T27.token-budget')
  const remaining = t27.input.maxTokens - t27.input.spentTokens - t27.input.reservedTokens
  assert.equal(remaining, 1000)
  assert.equal(remaining, t27.expected.remainingBeforeRequest)
  assert.equal(t27.input.spentTokens + t27.input.reservedTokens + t27.input.newRequestTokens > t27.input.maxTokens, true)
  assert.equal(t27.expected.requestAllowed, false)
  assert.equal(t27.expected.overflowTokens,
    t27.input.spentTokens + t27.input.reservedTokens + t27.input.newRequestTokens - t27.input.maxTokens)
  assert.equal(t27.input.parallelReservations.reduce((sum, value) => sum + value, 0),
    t27.expected.parallelReservationTotal)
  assert.equal(t27.input.maxTokens - t27.input.spentTokens - t27.expected.parallelReservationTotal, 1000)

  const t28 = scenarioCase('T28.unknown-and-currencies')
  const knownByCurrency = {}
  let missing = 0
  for (const row of t28.input.ledger) {
    if (row.costMinor === null) missing += 1
    else knownByCurrency[row.currency] = (knownByCurrency[row.currency] ?? 0) + row.costMinor
  }
  assert.deepEqual(knownByCurrency, t28.expected.byCurrencyMinor)
  assert.equal(missing, t28.expected.missingCostEntries)
  assert.equal(t28.expected.combinedTotalMinor, null)
  assert.equal(t28.expected.allowed, false)
  assert.equal(t28.expected.delegated, false)
  assert.equal(t28.expected.unknownTreatedAsZero, false)

  const t29 = scenarioCase('T29.shared-supervision')
  assert.equal(t29.input.linkedFindingIds.length, 3)
  assert.equal(t29.input.findingOutcomes.length, 3)
  assert.equal(t29.expected.supervisionChargeRowsAfterJoin, 1)
  assert.equal(t29.expected.supervisionCostMinor.EUR, t29.input.supervision.minor)
  assert.equal(t29.expected.nativeAssignmentOutcomeCount, 1)
  assert.equal(t29.expected.sharedShareRedividedPerFinding, false)

  const t30 = scenarioCase('T30.no-success-nd')
  const tokensObserved = t30.input.runs.reduce((sum, run) => sum + run.tokens, 0)
  const eurObserved = t30.input.runs
    .filter(run => run.currency === 'EUR')
    .reduce((sum, run) => sum + run.costMinor, 0)
  assert.equal(tokensObserved, 5000)
  assert.equal(eurObserved, 4000)
  assert.equal(tokensObserved, t30.expected.tokensObserved)
  assert.equal(eurObserved, t30.expected.costObservedMinor.EUR)
  assert.equal(t30.input.campaigns.accepted, 0)
  assert.equal(t30.input.campaigns.eligibleClosed, 0)
  assert.equal(t30.expected.costPerAccepted, null)
  assert.equal(t30.expected.acceptanceRate, null)

  const t31 = scenarioCase('T31.provider-identity')
  const identities = t31.input.observations.map(observation =>
    `${observation.provider}|${t31.input.model}|${t31.input.effort}|${t31.input.category}`)
  assert.equal(new Set(identities).size, 2)
  assert.deepEqual([...identities].sort(), [...t31.expected.identities].sort())
  assert.equal(t31.expected.pooledGlobalFallback, false)

  const t32 = scenarioCase('T32.recovery-direct-counters')
  const same = t32.input.identicalEffort.attempts
  assert.equal(new Set(same.map(attempt => attempt.effort)).size, 1)
  assert.equal(same.length, 2)
  assert.equal(t32.expected.identicalEffort.classification, 'recovered')
  assert.equal(t32.expected.identicalEffort.recoveryCount, 1)
  const direct = t32.input.singleAttemptTwoEfforts
  assert.equal(new Set(direct.candidateEfforts).size, 2)
  assert.equal(direct.executedAttempts.length, 1)
  assert.equal(t32.expected.singleAttemptTwoEfforts.classification, 'direct')
  assert.equal(t32.expected.singleAttemptTwoEfforts.executedAttempts, 1)
  assert.equal(t32.expected.crossViewCountersEqual, true)

  const t37 = scenarioCase('T37.filtered-nd-table')
  const filtered = t37.input.rows.filter(row =>
    t37.input.filter.projects.includes(row.project) &&
    t37.input.filter.statuses.includes(row.status))
  assert.deepEqual(filtered.map(row => row.campaignId), t37.expected.visibleRows)
  assert.equal(filtered.filter(row => row.status === 'accepted').length, t37.expected.acceptedCount)
  assert.equal(filtered.filter(row => row.costMinor === null).length, t37.expected.ndRows)
  const eur = filtered.find(row => row.currency === 'EUR').costMinor
  const usd = filtered.find(row => row.currency === 'USD').costMinor
  assert.equal(eur, t37.expected.byCurrency.EUR.minor)
  assert.equal(usd, t37.expected.byCurrency.USD.minor)
  const percentage = (Math.round(2 * 1000 / 3) / 10).toFixed(1).replace('.', ',') + '%'
  assert.equal(percentage, t37.expected.acceptance.display)
  assert.equal(t37.expected.combinedCurrencyTotal, null)
  assert.equal(t37.expected.impossiblePercentageShown, false)

  const t38 = scenarioCase('T38.cross-view-export')
  assert.deepEqual(t38.expected.costColumnsInFindingsCsv, 0)
  assert.equal(t38.input.campaign.costs.length, t38.expected.campaignCsvRows.length)
  assert.equal(t38.input.campaign.findingIds.length, t38.expected.findingsCsvRows.length)
  assert.equal(t38.expected.campaignCsvRows.some(row => row.currency === 'N/D' && row.minor === null), true)
  assert.equal(t38.expected.duplicateCostRows, 0)

  const economic = fixtures['budget-and-economics.json'].economicOracle
  const { phaseShare, ...manualExpected } = economic.expected
  const computed = summarizeEconomicLedger(economic.input.ledger)
  assert.deepEqual(computed, manualExpected)
  assert.equal(manualExpected.deduplicatedRequestIds.length, 8)
  assert.equal(manualExpected.duplicateRowsIgnored, 2)
  assert.deepEqual(manualExpected.byCurrency.EUR, {
    measuredTokens: 2300,
    measuredCostMinor: 2300,
    estimatedTokens: 0,
    estimatedCostMinor: 0
  })
  assert.deepEqual(manualExpected.byCurrency.USD, {
    measuredTokens: 800,
    measuredCostMinor: 2525,
    estimatedTokens: 250,
    estimatedCostMinor: 475
  })
  assert.equal(manualExpected.observedTokens.total, 3750)
  assert.equal(manualExpected.observedTokens.byBucket.EUR, 2300)
  assert.equal(manualExpected.observedTokens.byBucket.USD, 1050)
  assert.equal(manualExpected.observedTokens.byBucket.unvalued, 400)
  assert.equal(manualExpected.missingCostRows, 2)
  assert.equal(manualExpected.subscriptionCostTreatedAsZero, false)
  assert.deepEqual(manualExpected.implicitConversions, [])
  assert.equal(phaseShare.basisPoints,
    Number((BigInt(phaseShare.reviewTokens) + BigInt(phaseShare.fixTokens)) * 10000n /
      BigInt(phaseShare.totalTokens)))
  assert.equal(phaseShare.display, '20,0%')
})

test('T23-T26, T33-T36, T39-T40 proteggono versioni, replay, privacy e ripresa', () => {
  const t23 = scenarioCase('T23.stale-version')
  assert.equal(t23.input.headBefore, t23.input.headAfter)
  assert.notDeepEqual(t23.input.manifestV1, t23.input.manifestCurrent)
  assert.equal(t23.expected.reportAccepted, false)
  assert.equal(t23.expected.headChanged, false)
  assert.equal(t23.expected.workingTreeChanged, true)
  assert.equal(t23.expected.costPreservedMinor, t23.input.reviewCostMinor)
  assert.equal(t23.expected.developerPenalty, 0)

  const t24 = scenarioCase('T24.idempotency-conflict')
  assert.deepEqual(t24.input.firstCommand, t24.input.replayCommand)
  assert.equal(t24.expected.firstDelegations, 1)
  assert.equal(t24.expected.replayMatchesOriginal, true)
  assert.equal(t24.expected.delegationsAfterReplay, 1)
  assert.equal(t24.expected.revisionAfterReplay, 5)
  assert.notDeepEqual(t24.input.firstCommand, t24.input.conflictingCommand)
  assert.equal(t24.expected.conflictAccepted, false)
  assert.equal(t24.expected.conflictCode, 'IDEMPOTENCY_CONFLICT')
  assert.equal(t24.expected.delegationsAfterConflict, 1)

  const t25 = scenarioCase('T25.crash-recovery')
  assert.equal(t25.expected.crashAfterReservation.newDelegations, 0)
  assert.equal(t25.expected.crashAfterReservation.orphanDuplicateSpawned, false)
  assert.equal(t25.expected.crashAfterModification.newAutomaticPatches, 0)
  assert.equal(t25.expected.crashAfterModification.attachedConsumer, t25.input.crashAfterModification.existingConsumer)
  assert.equal(t25.expected.crashAfterLogWrite.replayed, true)
  assert.equal(t25.expected.crashAfterLogWrite.eventsApplied,
    t25.input.crashAfterLogWrite.storedEventCount)
  assert.equal(t25.expected.truncatedLog.lastValidRevision,
    t25.input.truncatedLog.completeEventsThroughRev)
  assert.equal(t25.expected.truncatedLog.inventedResults, 0)

  const t26 = scenarioCase('T26.user-stop')
  assert.equal(t26.input.stopOrigin, 'user')
  assert.equal(t26.expected.newDelegationsAfterStop, 0)
  assert.deepEqual(t26.expected.pendingAssignmentsStarted, [])
  assert.equal(t26.expected.workerClosedExplicitly, true)
  assert.equal(t26.expected.outcome, 'cancelled')
  assert.equal(t26.expected.falseSuccess, false)
  assert.equal(t26.expected.residualVisible, true)

  const t33 = scenarioCase('T33.feedback-separation')
  const acceptedUser = t33.input.signals.filter(signal =>
    signal.source === 'user' && signal.explicit === true && signal.consent === true)
  assert.equal(acceptedUser.length, t33.expected.userVotesRecorded)
  assert.ok(t33.input.signals.some(signal => signal.source === 'automatic_review'))
  assert.ok(t33.input.signals.some(signal => signal.source === 'service'))
  assert.equal(t33.expected.votesFromAutomaticReports, 0)
  assert.equal(t33.expected.votesFromServiceMessages, 0)
  assert.equal(t33.expected.reviewerTechnicalVerificationStillValid, true)

  const t34 = scenarioCase('T34.migration-replay')
  const uniqueIncoming = new Map()
  for (const event of t34.input.incoming) {
    if (!uniqueIncoming.has(event.eventId)) uniqueIncoming.set(event.eventId, event)
  }
  assert.deepEqual([...uniqueIncoming.values()].map(event => event.campaignRev).sort((a, b) => a - b),
    [1, 2, 3])
  const orderedIncoming = [...new Set(t34.input.incoming.map(event => event.eventId))]
    .map(eventId => uniqueIncoming.get(eventId))
    .sort((left, right) => left.campaignRev - right.campaignRev)
  assert.deepEqual(
    orderedIncoming,
    [...orderedIncoming].reverse().sort((left, right) => left.campaignRev - right.campaignRev)
  )
  assert.equal(t34.expected.partialResultsPublishedBeforeGapResolved, false)
  assert.equal(t34.expected.duplicateEventsIgnored, 1)
  assert.equal(t34.expected.historicalCampaignsFabricated, 0)
  assert.equal(t34.expected.historicalReviewLinks, 'unknown')
  assert.equal(t34.expected.inventedOutcomes, 0)

  const t35 = scenarioCase('T35.collection-purge-resync')
  const disabled = t35.input.cases.find(item => item.id === 'disabled')
  const excluded = t35.input.cases.find(item => item.id === 'excluded-project')
  const purged = t35.input.cases.find(item => item.id === 'purge-and-resync')
  assert.equal(disabled.analyticsEnabled, false)
  assert.equal(t35.expected.disabled.collectedRows, 0)
  assert.equal(t35.expected.disabled.operationalControlAvailable, true)
  assert.deepEqual(excluded.events
    .filter(event => !excluded.excludedProjects.includes(event.project))
    .map(event => event.campaignId), t35.expected.excludedProject.exportedCampaignIds)
  assert.deepEqual(purged.resyncEvents
    .filter(event => !purged.purgedCampaignIds.includes(event.campaignId))
    .map(event => event.campaignId), t35.expected.purgeAndResync.campaignIdsAfterResync)
  assert.deepEqual(t35.expected.purgeAndResync.reappearedPurgedIds, [])

  const t36 = scenarioCase('T36.viewports')
  assert.deepEqual(t36.input.viewports.map(view => `${view.width}x${view.height}`),
    Object.keys(t36.expected.pageOverflowPixelsByViewport))
  assert.equal(t36.expected.viewReachableAtAllSizes, true)
  assert.equal(Object.values(t36.expected.pageOverflowPixelsByViewport).every(value => value === 0), true)
  assert.equal(t36.expected.keyboardReachable, true)

  const t39 = scenarioCase('T39.malicious-input-safety')
  assert.equal('shell' in t39.input.report, true)
  assert.equal(t39.expected.reportAccepted, false)
  assert.equal(t39.expected.reportInstructionsExecuted, 0)
  assert.equal(t39.expected.freeTextLoggedRaw, false)
  assert.equal(t39.expected.freeTextExportedRaw, false)
  assert.deepEqual(t39.input.csvCells.map(toCsvSafe), t39.expected.csvExportedCells)
  assert.equal(t39.input.csvCells.every(cell => /^[=+\-@]/.test(cell)), true)
  assert.equal(t39.expected.csvFormulasExecuted, 0)
  assert.equal(t39.expected.rawCsvFormulaInExport, false)

  const t40 = scenarioCase('T40.resume-missing-context')
  const usable = t40.input.proofContext.filter(proof => proof.available && proof.currentVersion)
  const reusable = t40.input.proofContext.filter(proof => proof.available && proof.currentVersion)
    .map(proof => proof.proofRef)
  const regenerate = t40.input.proofContext.filter(proof => !proof.available || !proof.currentVersion)
    .map(proof => proof.proofRef)
  assert.deepEqual(reusable, t40.expected.reusedProofRefs)
  assert.deepEqual(regenerate, t40.expected.proofsToRegenerate)
  assert.equal(usable.length, 1)
  assert.equal(t40.expected.delegationsBeforeProofsAvailable, 0)
  assert.equal(t40.expected.fabricatedResults, 0)
  assert.equal(t40.expected.restoredRound, t40.input.lastTrustedState.round)
  assert.equal(t40.expected.restoredFixPass, t40.input.lastTrustedState.fixPass)
  assert.equal(t40.expected.restoredTokensSpent, t40.input.lastTrustedState.tokensSpent)
})

test('le fixture negative coprono i codici contrattuali e non producono scritture', () => {
  const negative = fixtures['negative.json']
  const allowedCodes = new Set([
    'STALE_REVISION', 'VERSION_MISMATCH', 'UNKNOWN_FIELD', 'INVALID_FIELD',
    'CAMPAIGN_MISMATCH', 'ROUND_MISMATCH', 'MISSING_FIELD', 'UNKNOWN_TYPE',
    'INVALID_EVENT_ID', 'INVALID_STATE', 'IDEMPOTENCY_CONFLICT', 'ATTEMPT_LIMIT'
  ])
  const requiredContractCodes = [
    'STALE_REVISION', 'VERSION_MISMATCH', 'UNKNOWN_FIELD', 'INVALID_FIELD',
    'CAMPAIGN_MISMATCH', 'ROUND_MISMATCH'
  ]
  const actualCodes = new Set()
  for (const item of negative.cases) {
    assert.equal(item.expected.valid, false, item.id)
    assert.equal(item.expected.write, false, item.id)
    assert.equal(item.expected.delegation, 0, item.id)
    assert.ok(allowedCodes.has(item.expected.code), `codice sconosciuto in ${item.id}`)
    actualCodes.add(item.expected.code)
    assert.ok(item.input && typeof item.input === 'object')
    assert.equal(item.proof.includes('report') || item.proof.length > 20, true)
  }
  for (const code of requiredContractCodes) assert.ok(actualCodes.has(code), `codice mancante: ${code}`)
  assert.equal(scenarioCase('NEG.invalid-identifier').expected.pathTraversalUsed, false)
  assert.equal(scenarioCase('NEG.unknown-type').expected.executed, false)
  assert.equal(scenarioCase('NEG.third-fix-under-alias').expected.counterReset, false)
  assert.equal(scenarioCase('NEG.fix-same-version').expected.code, 'VERSION_MISMATCH')
})

test('i seed 7, 42 e 2026 generano almeno 100 sequenze deterministiche e coerenti', () => {
  assert.deepEqual(Object.keys(seedsSpec).includes('seeds'), true)
  assert.deepEqual(seedsSpec.seeds, [7, 42, 2026])
  assert.equal(seedsSpec.minimumSequencesPerSeed >= 100, true)
  assert.equal(seedsSpec.summaries.length, seedsSpec.seeds.length)
  const generatedDigests = new Set()
  const observedEfforts = new Set()
  const observedRouteEfforts = new Set()
  let totalRouteChanges = 0
  let sequencesWithRouteChanges = 0

  for (const saved of seedsSpec.summaries) {
    assert.ok(seedsSpec.seeds.includes(saved.seed))
    assert.equal(saved.count >= 100, true)
    const first = generateSeedSet(saved.seed, saved.count)
    const second = generateSeedSet(saved.seed, saved.count)
    assert.equal(first.sequences.length, 100)
    assert.equal(canonicalJson(first.sequences), canonicalJson(second.sequences))
    assert.equal(first.summary.digest, saved.digest)
    assert.deepEqual(first.summary.aggregates, saved.aggregates)
    generatedDigests.add(first.summary.digest)
    assert.equal(first.summary.aggregates.outOfOrderSequences > 0, true)
    assert.equal(first.summary.aggregates.duplicateEvents > 0, true)
    assert.deepEqual(first.summary.aggregates.currencies, ['EUR', 'USD'])
    assert.deepEqual(first.summary.aggregates.efforts, ['high', 'low', 'medium'])
    assert.equal(first.summary.aggregates.routeChanges > 0, true)
    totalRouteChanges += first.summary.aggregates.routeChanges

    for (const sequence of first.sequences) {
      const canonical = canonicalizeEvents(sequence.input.events)
      const inspected = inspectCanonicalEvents(sequence.input.events)
      const availability = sequence.input.availability
      assert.equal(['low', 'medium', 'high'].includes(availability.effort), true)
      assert.deepEqual(availability.route, {
        provider: availability.provider,
        model: availability.model,
        effort: availability.effort,
        level: availability.baseLevel
      })
      observedEfforts.add(availability.effort)
      assert.equal(canonical.duplicateEventsIgnored, sequence.expected.duplicateEventsIgnored)
      assert.equal(inspected.canonicalEventCount, sequence.expected.canonicalEventCount)
      assert.equal(inspected.outcome, sequence.expected.outcome)
      assert.equal(inspected.roundsCompleted <= sequence.input.settings.maxRounds, true)
      assert.equal(inspected.fixPassesUsed <= sequence.input.settings.maxFixPasses, true)
      for (const count of Object.values(inspected.interventionsByFinding)) {
        assert.equal(count <= sequence.input.settings.maxFixAttemptsPerFinding, true)
      }
      assert.equal(inspected.promotions.every(promotion => promotion.round >= 2), true)
      assert.equal(inspected.promotions.every(promotion => promotion.toLevel <= 5), true)
      assert.deepEqual(inspected.routeChanges, sequence.expected.routeChanges)
      const routedEvents = canonical.events.filter(event => event.type === 'route_changed')
      assert.equal(routedEvents.length, inspected.routeChanges.length)
      if (routedEvents.length > 0) sequencesWithRouteChanges += 1
      for (const event of routedEvents) {
        assert.equal(typeof event.unitId, 'string')
        assert.equal(typeof event.decision.reason, 'string')
        assert.equal(Number.isSafeInteger(event.decision.fromLevel), true)
        assert.equal(Number.isSafeInteger(event.decision.toLevel), true)
        assert.equal(event.decision.toLevel >= event.decision.fromLevel, true)
        assert.equal(typeof event.route.provider, 'string')
        assert.equal(typeof event.route.model, 'string')
        assert.equal(typeof event.route.effort, 'string')
        assert.equal(Number.isSafeInteger(event.route.level), true)
        if (event.decision.toLevel > event.decision.fromLevel) {
          assert.notEqual(event.route.effort, availability.effort)
        }
        observedRouteEfforts.add(event.route.effort)
      }
      for (const promotion of inspected.promotions) {
        assert.equal(inspected.routeChanges.some(change =>
          change.findingId === promotion.findingId &&
          change.fromLevel === promotion.fromLevel &&
          change.toLevel === promotion.toLevel), true)
      }
      if (sequence.expected.outcome === 'accepted') {
        assert.equal(inspected.finalVerification.passed, true)
        assert.equal(inspected.finalVerification.sameVersionAsLastSnapshot, true)
        assert.deepEqual(inspected.residualOpenFindings, [])
      }
      assert.equal(inspected.acceptedInvariantHolds, true)
      assert.deepEqual(sequence.expected.cost,
        summarizeEconomicLedger(sequence.input.costRows))
      const reversed = [...sequence.input.events].reverse()
      assert.equal(
        canonicalJson(canonicalizeEvents(reversed).events),
        canonicalJson(canonical.events)
      )
      assert.equal(
        canonicalJson(inspectCanonicalEvents(reversed)),
        canonicalJson(inspected)
      )
      const replayed = replayGeneratedEvents(sequence.input.events)
      assert.equal(replayed.campaignRev, canonical.events.length)
    }
  }
  assert.equal(generatedDigests.size, 3)
  assert.deepEqual([...observedEfforts].sort(), ['high', 'low', 'medium'])
  assert.equal(observedRouteEfforts.size >= 2, true)
  assert.equal(totalRouteChanges > 0, true)
  assert.equal(sequencesWithRouteChanges > 0, true)
  const firstSeed7 = generateSequence(7, 0)
  const firstSeed42 = generateSequence(42, 0)
  assert.equal(firstSeed7.campaignId, 'S7-C001')
  assert.notEqual(firstSeed7.campaignId, firstSeed42.campaignId)
  assert.notEqual(canonicalJson(firstSeed7.input), canonicalJson(firstSeed42.input))
})

test('il caso minimo conserva seed e indice e rimuove solo eventi irrilevanti', () => {
  const source = generateSequence(42, 3)
  const input = {
    ...structuredClone(source.input),
    events: canonicalizeEvents(source.input.events).events
  }
  const minimized = minimizeFailingCase(42, 3, input, candidate => {
    try {
      return canonicalizeEvents(candidate.events).events
        .some(event => event.type === 'tests_completed' && event.round === 2)
    } catch {
      return false
    }
  })
  assert.equal(minimized.seed, 42)
  assert.equal(minimized.index, 3)
  assert.equal(minimized.minimalCase.campaignId, source.input.campaignId)
  const canonical = canonicalizeEvents(minimized.minimalCase.events)
  assert.equal(canonical.duplicateEventsIgnored, 0)
  assert.deepEqual(
    canonical.events.map(event => event.campaignRev),
    Array.from({ length: canonical.events.length }, (_, position) => position + 1)
  )
  assert.equal(canonical.events[0].type, 'campaign_started')
  assert.equal(canonical.events.at(-1).type, 'tests_completed')
  assert.equal(canonical.events.at(-1).round, 2)
  assert.equal(canonical.events.length < input.events.length, true)
  assert.equal(replayGeneratedEvents(minimized.minimalCase.events).campaignRev,
    canonical.events.length)
  assert.equal(seedsSpec.failureArtifact.preserve.includes('minimalCase'), true)
})

test('la minimizzazione conta i duplicati reali e produce un caso causale minimo', () => {
  const original = generateSequence(7, 0)
  assert.equal(original.expected.duplicateEventsIgnored, 3)
  const failing = structuredClone(original)
  failing.expected.duplicateEventsIgnored = 0
  let captured
  assert.throws(() => assertSequenceProperties(failing), error => {
    captured = error
    return error.code === 'ORACLE_PROPERTY_VIOLATION' && error.property === 'oracle_mismatch'
  })
  assert.equal(captured.fails(captured.input), true)
  const artifact = buildFailureArtifact(captured, { seed: 7 })
  assert.equal(Object.hasOwn(artifact, 'minimizationError'), false)
  assert.ok(artifact.minimalCase)
  assert.equal(artifact.minimalCase.events.length, 8)
  assert.equal(artifact.minimalCase.events.length < original.input.events.length, true)
  const canonical = canonicalizeEvents(artifact.minimalCase.events)
  assert.equal(canonical.duplicateEventsIgnored, 1)
  assert.equal(inspectCanonicalEvents(artifact.minimalCase.events).duplicateEventsIgnored, 1)
  assert.deepEqual(
    canonical.events.map(event => event.campaignRev),
    Array.from({ length: canonical.events.length }, (_, position) => position + 1)
  )
  assert.equal(canonical.events[0].type, 'campaign_started')
  assert.equal(replayGeneratedEvents(artifact.minimalCase.events).campaignRev,
    canonical.events.length)
})

test('la minimizzazione di un esito incompatibile non svuota il log', () => {
  const original = generateSequence(7, 0)
  const failing = structuredClone(original)
  failing.expected.outcome = 'incomplete'
  let captured
  assert.throws(() => assertSequenceProperties(failing), error => {
    captured = error
    return error.code === 'ORACLE_PROPERTY_VIOLATION' && error.property === 'oracle_mismatch'
  })
  const artifact = buildFailureArtifact(captured, { seed: 7 })
  assert.equal(Object.hasOwn(artifact, 'minimizationError'), false)
  assert.equal(artifact.minimalCase.events.length, 1)
  const canonical = canonicalizeEvents(artifact.minimalCase.events)
  assert.deepEqual(canonical.events.map(event => [event.campaignRev, event.type]),
    [[1, 'campaign_started']])
  assert.equal(replayGeneratedEvents(artifact.minimalCase.events).state, 'working')

  const alwaysFailing = minimizeFailingCase(7, 0, {
    ...structuredClone(original.input),
    events: canonicalizeEvents(original.input.events).events
  }, () => true)
  const alwaysCanonical = canonicalizeEvents(alwaysFailing.minimalCase.events)
  assert.deepEqual(alwaysCanonical.events.map(event => [event.campaignRev, event.type]),
    [[1, 'campaign_started']])
})

test('l\'artefatto di fallimento invoca minimizeFailingCase e conserva seed, indice e caso minimo', () => {
  const original = generateSequence(42, 3)
  const failing = structuredClone(original)
  failing.input.settings.maxRounds = 0
  let captured
  assert.throws(() => assertSequenceProperties(failing), error => {
    captured = error
    return error.code === 'ORACLE_PROPERTY_VIOLATION' && error.property === 'round_limit'
  })
  assert.equal(typeof captured.fails, 'function')
  const artifact = buildFailureArtifact(captured, { seed: 'all' })
  assert.equal(artifact.mode, 'failure-artifact')
  assert.equal(artifact.login, false)
  assert.equal(artifact.network, false)
  assert.equal(artifact.outputPaths, 'relative-only')
  assert.equal(artifact.seed, 42)
  assert.equal(artifact.index, 3)
  assert.equal(artifact.property, 'round_limit')
  assert.equal(artifact.minimalCase.campaignId, original.campaignId)
  assert.equal(artifact.minimalCase.settings.maxRounds, 0)
  assert.equal(artifact.minimalCase.events.length < original.input.events.length, true)
  assert.equal(artifact.minimalCase.events.some(event => event.round >= 1), true)
  const canonical = canonicalizeEvents(artifact.minimalCase.events)
  assert.equal(canonical.duplicateEventsIgnored, 0)
  assert.deepEqual(
    canonical.events.map(event => event.campaignRev),
    [1, 2, 3]
  )
  assert.deepEqual(
    canonical.events.map(event => event.type),
    ['campaign_started', 'snapshot_sealed', 'tests_completed']
  )
  assert.equal(/[A-Za-z]:\\|\/Users\/|\/home\//.test(JSON.stringify(artifact)), false)
})

test('lo script ripetibile funziona con CODEX_HOME temporaneo e output relativo', () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'arl03-'))
  const resolvedTemp = resolve(tempRoot)
  const resolvedSystemTemp = resolve(tmpdir())
  assert.equal(resolvedTemp.startsWith(`${resolvedSystemTemp}${sep}`), true)
  const codexHome = join(tempRoot, 'codex-home')
  mkdirSync(codexHome)
  try {
    const result = spawnSync(
      process.execPath,
      [
        'fixtures/review-loop/scenarios/generate-seeded.mjs',
        '--seed', '7', '--count', '100', '--summary'
      ],
      {
        cwd: NATIVE_ROOT,
        encoding: 'utf8',
        env: {
          CODEX_HOME: codexHome,
          PATH: process.env.PATH ?? '',
          SystemRoot: process.env.SystemRoot ?? '',
          TEMP: tempRoot,
          TMP: tempRoot
        }
      }
    )
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout.includes(resolvedTemp), false)
    assert.equal(result.stdout.includes(NATIVE_ROOT), false)
    assert.equal(/(?:^|[\s"'`])[A-Za-z]:\\/m.test(result.stdout), false)
    const payload = JSON.parse(result.stdout)
    assert.equal(payload.login, false)
    assert.equal(payload.network, false)
    assert.equal(payload.outputPaths, 'relative-only')
    assert.equal(payload.summaries.length, 1)
    assert.equal(payload.summaries[0].seed, 7)
    assert.equal(payload.summaries[0].count, 100)
    assert.equal(payload.summaries[0].digest,
      seedsSpec.summaries.find(summary => summary.seed === 7).digest)
    assert.deepEqual(readdirSync(codexHome), [])
  } finally {
    rmSync(resolvedTemp, { recursive: true, force: true })
  }
})

test('lo script include index e minimalCase nel ramo di errore', () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'arl03-'))
  const resolvedTemp = resolve(tempRoot)
  const codexHome = join(tempRoot, 'codex-home')
  mkdirSync(codexHome)
  try {
    const result = spawnSync(
      process.execPath,
      ['fixtures/review-loop/scenarios/generate-seeded.mjs', '--seed', 'all'],
      {
        cwd: NATIVE_ROOT,
        encoding: 'utf8',
        env: {
          CODEX_HOME: codexHome,
          PATH: process.env.PATH ?? '',
          SystemRoot: process.env.SystemRoot ?? '',
          TEMP: tempRoot,
          TMP: tempRoot
        }
      }
    )
    assert.equal(result.status, 1)
    assert.equal(result.stdout.includes(resolvedTemp), false)
    assert.equal(result.stdout.includes(NATIVE_ROOT), false)
    assert.equal(/(?:^|[\s"'`])[A-Za-z]:\\/m.test(result.stdout), false)
    const payload = JSON.parse(result.stdout)
    assert.equal(payload.mode, 'failure-artifact')
    assert.equal(payload.login, false)
    assert.equal(payload.network, false)
    assert.equal(payload.outputPaths, 'relative-only')
    assert.equal(Object.hasOwn(payload, 'index'), true)
    assert.equal(payload.index, null)
    assert.equal(Object.hasOwn(payload, 'minimalCase'), true)
    assert.equal(payload.minimalCase, null)
    assert.equal(payload.seed, 'all')
    assert.deepEqual(readdirSync(codexHome), [])
  } finally {
    rmSync(resolvedTemp, { recursive: true, force: true })
  }
})
