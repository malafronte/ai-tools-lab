// V3-02 · A21 (etichette bidirezionali IT/EN e numeri legacy) e A22
// (identità «follow-chat» senza falsi divergenti, sicurezza invariata).
//
// I contratti di labels.mjs, engine.mjs e ux/identity.mjs restano puri: questi
// test non toccano il catalogo reale né la persistenza e non modificano la
// policy; verificano solo che i nuovi input siano accettati.

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  normalizeLabelValue,
  parseRisk,
  formatRisk,
  parseComplexity,
  formatComplexity,
  parseUncertainty,
  formatUncertainty,
  formatLabelPair,
} from './plugins/codex-orchestrator/labels.mjs'
import {
  resolveConfig,
  plan,
  applyPatch,
  requirements,
  isFollowChatSupervisor,
} from './plugins/codex-orchestrator/engine.mjs'
import {
  IDENTITY_FOLLOW_CHAT,
  observeIdentity,
  identityWarning,
} from './plugins/codex-orchestrator/ux/identity.mjs'

const T0 = '2026-12-21T09:00:00.000Z'
const T1 = '2026-12-21T09:05:00.000Z'
const goFlash = 'opencode-go/deepseek-v4.1-flash'

const astra = Object.freeze({
  provider: 'openai',
  model: 'gpt-6.3-astra',
  effort: 'medium',
  source: 'host-selector',
  at: T0,
  scope: 'chat',
})

// Payload di osservazione identità costruito attorno all'attesa «follow-chat».
function followChatPayload(overrides = {}) {
  return {
    schemaVersion: 1,
    expected: IDENTITY_FOLLOW_CHAT,
    observed: { ...astra },
    chatRef: 'chat_synthetic_v302',
    configVersion: 'cfg_v302_v1',
    securityState: 'policy_v302_v1',
    now: T0,
    ...overrides,
  }
}

test('A21 · etichette bidirezionali IT/EN, case-insensitive e numeri legacy', () => {
  // Rischio.
  assert.equal(parseRisk('public'), 0)
  assert.equal(parseRisk('pubblico'), 0)
  assert.equal(parseRisk('private'), 1)
  assert.equal(parseRisk('privato'), 1)
  assert.equal(parseRisk('internal'), 1)
  assert.equal(parseRisk('interno'), 1)
  assert.equal(parseRisk('sensitive'), 2)
  assert.equal(parseRisk('sensibile'), 2)
  assert.equal(parseRisk('riservato'), 2)
  for (const [label, value] of [['public', 0], ['private', 1], ['sensitive', 2]]) {
    assert.equal(formatRisk(value), label)
    assert.equal(formatRisk(label), label)
    assert.equal(parseRisk(value), value)
  }

  // Complessità.
  for (const alias of ['trivial', 'banale']) assert.equal(parseComplexity(alias), 0)
  for (const alias of ['simple', 'semplice']) assert.equal(parseComplexity(alias), 1)
  for (const alias of ['moderate', 'moderata', 'media']) assert.equal(parseComplexity(alias), 2)
  for (const alias of ['complex', 'complessa']) assert.equal(parseComplexity(alias), 3)
  assert.deepEqual(
    [0, 1, 2, 3].map(formatComplexity),
    ['trivial', 'simple', 'moderate', 'complex'],
  )

  // Incertezza.
  for (const alias of ['low', 'bassa']) assert.equal(parseUncertainty(alias), 0)
  for (const alias of ['medium', 'media']) assert.equal(parseUncertainty(alias), 1)
  for (const alias of ['high', 'alta']) assert.equal(parseUncertainty(alias), 2)
  assert.deepEqual([0, 1, 2].map(formatUncertainty), ['low', 'medium', 'high'])

  // Case-insensitive e spazi.
  assert.equal(parseRisk('  PRIVATE '), 1)
  assert.equal(parseComplexity('Semplice'), 1)
  assert.equal(parseUncertainty('MEDIA'), 1)

  // Numeri legacy e stringhe numeriche.
  assert.equal(parseRisk(0), 0)
  assert.equal(parseComplexity(3), 3)
  assert.equal(parseUncertainty(2), 2)
  assert.equal(parseRisk('1'), 1)
  assert.equal(parseComplexity('2'), 2)

  // Il dominio disambigua «media» fra complessità e incertezza.
  assert.equal(normalizeLabelValue('complexity', 'media'), 2)
  assert.equal(normalizeLabelValue('uncertainty', 'media'), 1)
})

test('A21 · valori non riconosciuti falliscono con messaggi italiani espliciti', () => {
  assert.throws(() => parseRisk('sconosciuto'), /Valore di rischio non riconosciuto/)
  assert.throws(() => parseComplexity('sconosciuto'), /Valore di complessità non riconosciuto/)
  assert.throws(() => parseUncertainty('sconosciuto'), /Valore di incertezza non riconosciuto/)
  assert.throws(() => parseRisk(3), /Valore di rischio fuori intervallo/)
  assert.throws(() => parseComplexity(-1), /Valore di complessità fuori intervallo/)
  assert.throws(() => parseUncertainty(1.5), /Valore di incertezza non intero/)
  assert.throws(() => parseRisk(null), /Valore di rischio non riconosciuto/)
  assert.throws(() => normalizeLabelValue('ignoto', 0), /Dominio delle etichette non riconosciuto/)
})

test('A21 · formatLabelPair esteso e compatto', () => {
  assert.equal(formatLabelPair('risk', 1), 'private (1)')
  assert.equal(formatLabelPair('risk', 'private'), 'private (1)')
  assert.equal(formatLabelPair('risk', 'privato', { compact: true }), 'private')
  assert.equal(formatLabelPair('complexity', 3), 'complex (3)')
  assert.equal(formatLabelPair('uncertainty', 'media'), 'medium (1)')
  assert.throws(() => formatLabelPair('risk', 9), /fuori intervallo/)
})

test('A21 · engine: plan, applyPatch e validate accettano etichette e numeri', () => {
  const c = resolveConfig()
  for (const [a, b, d, x, y, z] of [
    ['trivial', 'public', 'low', 0, 0, 0],
    ['semplice', 'privato', 'media', 1, 1, 1],
    ['moderate', 'sensitive', 'high', 2, 2, 2],
    ['complex', 'pubblico', 'alta', 3, 0, 2],
  ]) {
    assert.deepEqual(plan(c, 'develop', a, b, d, 'coding'), plan(c, 'develop', x, y, z, 'coding'))
  }

  // applyPatch converte le etichette dei campi etichettabili.
  assert.deepEqual(applyPatch({}, { maxExternalRisk: 'private' }), { maxExternalRisk: 1 })
  assert.deepEqual(applyPatch({ maxExternalRisk: 0 }, { maxExternalRisk: 0 }), { maxExternalRisk: 0 })

  // validate accetta l'etichetta sul limite del provider esterno.
  assert.equal(resolveConfig({ maxExternalRisk: 'private' }).maxExternalRisk, 1)
  assert.equal(resolveConfig({ maxExternalRisk: 'pubblico' }).maxExternalRisk, 0)
  // «sensitive» è un rischio valido ma supera il limite massimo del campo.
  assert.throws(() => resolveConfig({ maxExternalRisk: 'sensitive' }), /tra 0 e 1/)
  assert.throws(() => resolveConfig({ maxExternalRisk: 'foo' }), /non riconosciuto/)
})

test('A22 · follow-chat non produce falsi divergent con qualsiasi modello osservato', () => {
  assert.equal(IDENTITY_FOLLOW_CHAT, 'follow-chat')
  const observations = [
    { ...astra },
    { ...astra, model: 'gpt-6.4-sol', effort: 'high' },
    { provider: 'deepseek', model: 'deepseek-v4.1-flash', effort: 'low', source: 'host-selector', at: T0, scope: 'chat' },
    { provider: 'opencode-go', model: 'deepseek-v4.1-flash', effort: 'max', source: 'turn-hook', at: T1, scope: 'chat' },
  ]
  for (const observed of observations) {
    const result = observeIdentity(followChatPayload({ observed }))
    assert.equal(result.status, 'observed', JSON.stringify(observed))
    assert.equal(result.warningKey, null)
    assert.deepEqual(result.effective, observed)
    assert.equal(identityWarning(followChatPayload({ observed })), null)
  }

  // Anche la forma oggetto { mode: 'follow-chat' } (e { model: 'follow-chat' }).
  assert.equal(observeIdentity(followChatPayload({ expected: { mode: 'follow-chat' } })).status, 'observed')
  assert.equal(observeIdentity(followChatPayload({ expected: { model: 'follow-chat' } })).status, 'observed')
  assert.equal(
    observeIdentity(followChatPayload({
      expected: { mode: 'follow-chat' },
      observed: { ...astra, model: 'gpt-6.4-sol' },
    })).warningKey,
    null,
  )
})

test('A22 · follow-chat: osservazione incompleta resta unknown, mai divergent', () => {
  for (const field of ['provider', 'model', 'effort', 'source', 'at', 'scope']) {
    const observed = { ...astra }
    delete observed[field]
    const result = observeIdentity(followChatPayload({ observed }))
    assert.equal(result.status, 'unknown', `campo mancante non rilevato: ${field}`)
    assert.equal(result.effective[field], null)
    assert.equal(typeof result.warningKey, 'string')
    assert.ok(result.warningKey.startsWith('identity_'))
  }

  const missingProvider = followChatPayload({ observed: { ...astra, provider: null } })
  assert.equal(observeIdentity(missingProvider).status, 'unknown')
  assert.equal(observeIdentity(followChatPayload({ observed: null })).status, 'unknown')
  assert.match(identityWarning(missingProvider).message, /Nessuna simulazione del supervisore effettivo/)
  assert.doesNotMatch(identityWarning(missingProvider).message, /Coordinerà il lavoro al posto/)

  // Un campo sconosciuto nell'attesa follow-chat resta vietato.
  assert.throws(
    () => observeIdentity(followChatPayload({ expected: { mode: 'follow-chat', extra: true } })),
    error => error.code === 'IDENTITY_UNKNOWN_FIELD',
  )
})

test('A22 · retrocompatibilità con l’attesa { model, effort } storica', () => {
  const expected = { provider: 'openai', model: 'gpt-6.3-astra', effort: 'medium' }
  assert.equal(observeIdentity(followChatPayload({ expected })).status, 'observed')
  const divergent = observeIdentity(followChatPayload({
    expected,
    observed: { ...astra, model: 'gpt-6.4-sol', effort: 'high', at: T1 },
  }))
  assert.equal(divergent.status, 'divergent')
  assert.match(divergent.warningKey, /^identity_[a-f0-9]{32}$/)
  assert.equal(identityWarning(followChatPayload({
    expected,
    observed: { ...astra, model: 'gpt-6.4-sol', effort: 'high', at: T1 },
  })).code, 'IDENTITY_DIVERGENT')
})

test('A22 · engine: follow-chat, recommendedSupervisor e sicurezza non aggirata', () => {
  // Il profilo accetta la sentinella e la conserva.
  const followChat = resolveConfig({ profiles: { Adaptive: { supervisor: 'follow-chat' } } })
  assert.equal(followChat.profiles.Adaptive.supervisor, 'follow-chat')
  assert.equal(isFollowChatSupervisor(followChat.profiles.Adaptive.supervisor), true)
  assert.equal(isFollowChatSupervisor({ model: 'follow-chat' }), true)
  assert.equal(isFollowChatSupervisor({ model: 'gpt-6.3-astra', effort: 'medium' }), false)
  // Senza consiglio il profilo non pretende un modello supervisore.
  assert.ok(!requirements(followChat).some(r => r.profile === 'Adaptive' && r.where === 'supervisor'))
  // Il routing dei livelli resta disponibile.
  assert.equal(plan(followChat, 'develop', 'simple', 'private', 'low').routes.length > 0, true)

  // recommendedSupervisor facoltativo, validato come rotta.
  const recommended = resolveConfig({
    profiles: {
      Adaptive: {
        supervisor: 'follow-chat',
        recommendedSupervisor: { model: 'gpt-6.3-astra', effort: 'high' },
      },
    },
  })
  assert.ok(!requirements(recommended).some(r =>
    r.profile === 'Adaptive' && r.where === 'supervisor'))
  assert.throws(() => resolveConfig({
    profiles: { Adaptive: { supervisor: 'follow-chat', recommendedSupervisor: { model: 'gpt-fake', effort: 'high' } } },
  }), /non valido/)
  assert.throws(() => resolveConfig({
    profiles: { Adaptive: { recommendedSupervisor: { model: 'gpt-6.2-sol', effort: 'high', extra: 1 } } },
  }), /Chiave sconosciuta/)

  // Il passaggio da follow-chat a oggetto storico non riusa le chiavi vecchie.
  const switched = resolveConfig(
    { profiles: { Adaptive: { supervisor: 'follow-chat' } } },
    { profiles: { Adaptive: { supervisor: { model: 'gpt-6.2-sol', effort: 'high' } } } },
  )
  assert.deepEqual(switched.profiles.Adaptive.supervisor, { model: 'gpt-6.2-sol', effort: 'high' })

  // Default v3 usa follow-chat con recommendedSupervisor informativo e retrocompatibilità oggetto storico.
  assert.equal(resolveConfig().profiles.Adaptive.supervisor, 'follow-chat')
  assert.deepEqual(resolveConfig().profiles.Adaptive.recommendedSupervisor, { model: 'gpt-6.3-astra', effort: 'medium' })
  assert.deepEqual(
    resolveConfig({ profiles: { Adaptive: { supervisor: { model: 'gpt-6.2-sol', effort: 'high' } } } })
      .profiles.Adaptive.supervisor,
    { model: 'gpt-6.2-sol', effort: 'high' },
  )

  // follow-chat non aggira i blocchi: sotto OpenAI-only un supervisore esterno
  // consigliato resta vietato dalla policy.
  const blocked = resolveConfig(
    { openaiOnly: true },
    { profiles: { Adaptive: { supervisor: 'follow-chat', recommendedSupervisor: { model: goFlash, effort: 'high' } } } },
  )
  assert.equal(blocked.mode, 'openai-only')
  assert.match(blocked.blockedReason, /Supervisore esterno/)
  assert.throws(
    () => plan(blocked, 'develop', 'simple', 'private', 'low'),
    /Supervisore esterno/,
  )
})
