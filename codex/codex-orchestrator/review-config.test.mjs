import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  applyResumeBudgetRestrictions,
  DEFAULT_REVIEW_CONFIG,
  resolveReviewConfig,
  validateReviewConfig
} from './plugins/codex-orchestrator/review/config.mjs';

const defaultsUrl = new URL('./plugins/codex-orchestrator/defaults.json', import.meta.url);
const defaultsText = readFileSync(defaultsUrl, 'utf8');
const defaults = JSON.parse(defaultsText);
const configSource = readFileSync(
  new URL('./plugins/codex-orchestrator/review/config.mjs', import.meta.url),
  'utf8'
);

const ORIGIN_KEYS = [
  'enabled',
  'mode',
  'maxRounds',
  'maxFixPasses',
  'maxFixAttemptsPerFinding',
  'maxStalledRounds',
  'maxReviewRetries',
  'maxWorkerStarts',
  'independentReviewer',
  'freshReviewerContext',
  'requireRegressionTests',
  'requireFinalVerification',
  'autoFix',
  'blockingSeverities',
  'budget.maxTokens',
  'budget.maxCost',
  'budget.currency',
  'budget.maxMinutes',
  'budget.onUnknown'
];

function assertCode(fn, code) {
  assert.throws(fn, error => {
    assert.equal(error.code, code);
    return true;
  });
}

test('defaults.json espone il blocco spento e conserva il ciclo interno', () => {
  assert.match(configSource, /from ['"]\.\.\/defaults\.json['"]/);
  assert.doesNotMatch(configSource, /maxTokens:\s*300000/);
  assert.deepEqual(defaults.reviewLoop, DEFAULT_REVIEW_CONFIG);
  assert.equal(defaults.reviewLoop.enabled, false);
  assert.deepEqual(defaults.loop, {
    enabled: true,
    maxCorrections: 2,
    maxAttempts: 4,
    maxEvents: 16
  });
  assert(Object.isFrozen(DEFAULT_REVIEW_CONFIG));
  assert(Object.isFrozen(DEFAULT_REVIEW_CONFIG.blockingSeverities));
  assert(Object.isFrozen(DEFAULT_REVIEW_CONFIG.budget));

  const resolved = resolveReviewConfig();
  assert.deepEqual(resolved.requested, DEFAULT_REVIEW_CONFIG);
  assert.deepEqual(resolved.effective, DEFAULT_REVIEW_CONFIG);
  assert.deepEqual(resolved.reductions, []);
  assert.deepEqual(Object.keys(resolved.origins), ORIGIN_KEYS);
  for (const key of ORIGIN_KEYS) assert.equal(resolved.origins[key], 'default');
});

test('validateReviewConfig accetta blocchi parziali e restituisce lo stesso oggetto', () => {
  for (const value of [
    {},
    { maxRounds: 8 },
    { enabled: false, autoFix: false, mode: 'fixed' },
    { blockingSeverities: ['P0'] },
    { maxFixPasses: 'unset', blockingSeverities: 'unset', budget: 'unset' },
    { budget: { maxTokens: 'unset', currency: 'EUR' } },
    { maxRounds: 1, maxFixPasses: 0 },
    { maxRounds: 2, maxFixPasses: 29 }
  ]) {
    assert.equal(validateReviewConfig(value), value);
  }
});

test('validateReviewConfig rifiuta tipi, intervalli e combinazioni invalide', () => {
  const invalid = [
    null,
    [],
    true,
    5,
    'reviewLoop',
    new Date(),
    new Map(),
    { maxRounds: 0 },
    { maxRounds: 31 },
    { maxRounds: 1.5 },
    { maxRounds: '5' },
    { maxFixPasses: -1 },
    { maxFixPasses: 30 },
    { maxFixAttemptsPerFinding: 0 },
    { maxFixAttemptsPerFinding: 21 },
    { maxStalledRounds: 0 },
    { maxStalledRounds: 11 },
    { maxReviewRetries: -1 },
    { maxReviewRetries: 4 },
    { maxWorkerStarts: 0 },
    { maxWorkerStarts: 201 },
    { enabled: 'false' },
    { autoFix: 0 },
    { independentReviewer: null },
    { mode: 'auto' },
    { blockingSeverities: [] },
    { blockingSeverities: ['P1'] },
    { blockingSeverities: ['P0', 'P0'] },
    { blockingSeverities: ['P0', 'P4'] },
    { blockingSeverities: 'P0' },
    { budget: null },
    { budget: [] },
    { budget: 'none' },
    { budget: { maxTokens: 0 } },
    { budget: { maxTokens: -1 } },
    { budget: { maxTokens: 1.5 } },
    { budget: { maxMinutes: 0 } },
    { budget: { maxMinutes: Infinity } },
    { budget: { maxCost: 0, currency: 'EUR' } },
    { budget: { maxCost: -1, currency: 'EUR' } },
    { budget: { maxCost: Infinity, currency: 'EUR' } },
    { budget: { maxCost: NaN, currency: 'EUR' } },
    { budget: { maxCost: 10, currency: null } },
    { budget: { maxCost: 10, currency: 'eur' } },
    { budget: { maxCost: 10, currency: 'EURO' } },
    { budget: { onUnknown: 'ignore' } }
  ];

  for (const value of invalid) {
    assertCode(() => validateReviewConfig(value), 'INVALID_FIELD');
  }
});

test('validateReviewConfig rifiuta campi sconosciuti anche annidati', () => {
  for (const value of [
    { shell: 'untrusted' },
    { reviewLoop: {} },
    { profile: 'Adaptive' },
    { budget: { script: 'untrusted' } },
    { budget: { maxTokens: 100, extra: true } }
  ]) {
    assertCode(() => validateReviewConfig(value), 'UNKNOWN_FIELD');
  }
});

test('validateReviewConfig accetta i limiti estremi e i valori falsi o nulli', () => {
  const lower = {
    enabled: false,
    mode: 'fixed',
    maxRounds: 1,
    maxFixPasses: 0,
    maxFixAttemptsPerFinding: 1,
    maxStalledRounds: 1,
    maxReviewRetries: 0,
    maxWorkerStarts: 1,
    independentReviewer: false,
    freshReviewerContext: false,
    requireRegressionTests: false,
    requireFinalVerification: false,
    autoFix: false,
    blockingSeverities: ['P0'],
    budget: {
      maxTokens: null,
      maxCost: null,
      currency: null,
      maxMinutes: null,
      onUnknown: 'pause'
    }
  };
  const upper = {
    maxRounds: 30,
    maxFixPasses: 29,
    maxFixAttemptsPerFinding: 20,
    maxStalledRounds: 10,
    maxReviewRetries: 3,
    maxWorkerStarts: 200,
    blockingSeverities: ['P3', 'P0', 'P2', 'P1'],
    budget: {
      maxTokens: 1,
      maxCost: 0.01,
      currency: 'JPY',
      maxMinutes: 1,
      onUnknown: 'warn'
    }
  };

  assert.equal(validateReviewConfig(lower), lower);
  assert.equal(validateReviewConfig(upper), upper);
});

test('merge per foglia, origini e unset seguono la sequenza globale-progetto-override', () => {
  const global = { maxRounds: 5 };
  const project = { maxRounds: 8 };
  const override = { maxRounds: 6 };

  let resolved = resolveReviewConfig(global, project, override);
  assert.equal(resolved.requested.maxRounds, 6);
  assert.equal(resolved.effective.maxRounds, 6);
  assert.equal(resolved.origins.maxRounds, 'override');

  resolved = resolveReviewConfig(global, project, { maxRounds: 'unset' });
  assert.equal(resolved.effective.maxRounds, 8);
  assert.equal(resolved.origins.maxRounds, 'project');

  resolved = resolveReviewConfig(global, { maxRounds: 'unset' }, { maxRounds: 'unset' });
  assert.equal(resolved.effective.maxRounds, 5);
  assert.equal(resolved.origins.maxRounds, 'global');

  const otherProject = resolveReviewConfig(global, {});
  assert.equal(otherProject.effective.maxRounds, 5);
  assert.equal(otherProject.origins.maxRounds, 'global');
  assert.equal(resolveReviewConfig().effective.maxRounds, 5);
  assert.equal(resolveReviewConfig().origins.maxRounds, 'default');
});

test('foglie annidate, liste e valori false, zero e null sostituiscono senza fondersi', () => {
  const global = {
    enabled: true,
    autoFix: true,
    independentReviewer: true,
    blockingSeverities: ['P0', 'P1'],
    budget: {
      maxTokens: 100000,
      maxCost: 50,
      currency: 'EUR',
      maxMinutes: 90,
      onUnknown: 'pause'
    }
  };
  const project = {
    enabled: false,
    autoFix: false,
    independentReviewer: false,
    maxFixPasses: 0,
    maxFixAttemptsPerFinding: 1,
    blockingSeverities: ['P0', 'P2', 'P3'],
    budget: {
      maxTokens: 5000,
      maxCost: null,
      maxMinutes: null
    }
  };

  const resolved = resolveReviewConfig(global, project);
  assert.equal(resolved.effective.enabled, false);
  assert.equal(resolved.effective.autoFix, false);
  assert.equal(resolved.effective.independentReviewer, false);
  assert.equal(resolved.effective.maxFixPasses, 0);
  assert.equal(resolved.effective.maxFixAttemptsPerFinding, 1);
  assert.deepEqual(resolved.effective.blockingSeverities, ['P0', 'P2', 'P3']);
  assert.deepEqual(resolved.effective.budget, {
    maxTokens: 5000,
    maxCost: null,
    currency: 'EUR',
    maxMinutes: null,
    onUnknown: 'pause'
  });
  for (const key of ['enabled', 'autoFix', 'independentReviewer', 'maxFixPasses',
    'maxFixAttemptsPerFinding', 'blockingSeverities', 'budget.maxTokens',
    'budget.maxCost', 'budget.maxMinutes']) {
    assert.equal(resolved.origins[key], 'project');
  }
  for (const key of ['budget.currency', 'budget.onUnknown']) {
    assert.equal(resolved.origins[key], 'global');
  }
  assert.deepEqual(resolved.reductions, []);

  const restored = resolveReviewConfig(global, project, {
    enabled: 'unset',
    blockingSeverities: 'unset',
    budget: { maxCost: 'unset', maxTokens: 'unset' }
  });
  assert.equal(restored.effective.enabled, false);
  assert.equal(restored.origins.enabled, 'project');
  assert.deepEqual(restored.effective.blockingSeverities, ['P0', 'P2', 'P3']);
  assert.equal(restored.origins.blockingSeverities, 'project');
  assert.equal(restored.effective.budget.maxTokens, 5000);
  assert.equal(restored.origins['budget.maxTokens'], 'project');
  assert.equal(restored.effective.budget.maxCost, null);
  assert.equal(restored.origins['budget.maxCost'], 'project');
});

test('le riduzioni espongono richiesto, effettivo e motivo senza cambiare origine', () => {
  const resolved = resolveReviewConfig({}, {}, {
    maxRounds: 2,
    maxFixPasses: 10,
    maxFixAttemptsPerFinding: 20
  });

  assert.equal(resolved.requested.maxRounds, 2);
  assert.equal(resolved.requested.maxFixPasses, 10);
  assert.equal(resolved.requested.maxFixAttemptsPerFinding, 20);
  assert.equal(resolved.effective.maxFixPasses, 1);
  assert.equal(resolved.effective.maxFixAttemptsPerFinding, 1);
  assert.equal(resolved.origins.maxFixPasses, 'override');
  assert.equal(resolved.origins.maxFixAttemptsPerFinding, 'override');
  assert.deepEqual(resolved.reductions, [
    {
      field: 'maxFixPasses',
      requested: 10,
      effective: 1,
      reason: 'max_rounds_minus_one'
    },
    {
      field: 'maxFixAttemptsPerFinding',
      requested: 20,
      effective: 1,
      reason: 'limited_by_fix_passes'
    }
  ]);

  const singleRound = resolveReviewConfig({}, {}, { maxRounds: 1 });
  assert.equal(singleRound.effective.maxFixPasses, 0);
  assert.equal(singleRound.effective.maxFixAttemptsPerFinding, 1);
  assert.deepEqual(singleRound.reductions.map(item => item.field), [
    'maxFixPasses',
    'maxFixAttemptsPerFinding'
  ]);

  const noFixes = resolveReviewConfig({}, {}, { maxFixPasses: 0 });
  assert.equal(noFixes.effective.maxFixPasses, 0);
  assert.equal(noFixes.effective.maxFixAttemptsPerFinding, 1);
  assert.equal(noFixes.reductions.length, 1);
  assert.equal(noFixes.reductions[0].field, 'maxFixAttemptsPerFinding');

  const upper = resolveReviewConfig({}, {}, {
    maxRounds: 30,
    maxFixPasses: 29,
    maxFixAttemptsPerFinding: 20
  });
  assert.deepEqual(upper.reductions, []);
});

test('budget monetario richiede valuta, eredita per foglia e forza pause su costo sconosciuto', () => {
  assertCode(
    () => resolveReviewConfig({}, {}, { budget: { maxCost: 25, currency: null } }),
    'INVALID_FIELD'
  );
  assertCode(
    () => resolveReviewConfig({}, {}, { budget: { maxCost: 25 } }),
    'INVALID_FIELD'
  );
  assertCode(
    () => resolveReviewConfig(
      { budget: { maxCost: 25, currency: 'EUR' } },
      {},
      { budget: { currency: null } }
    ),
    'INVALID_FIELD'
  );

  const inherited = resolveReviewConfig(
    { budget: { currency: 'EUR' } },
    {},
    { budget: { maxCost: 25, onUnknown: 'warn' } }
  );
  assert.equal(inherited.requested.budget.maxCost, 25);
  assert.equal(inherited.requested.budget.currency, 'EUR');
  assert.equal(inherited.requested.budget.onUnknown, 'warn');
  assert.equal(inherited.effective.budget.maxCost, 25);
  assert.equal(inherited.effective.budget.currency, 'EUR');
  assert.equal(inherited.effective.budget.onUnknown, 'pause');
  assert.equal(inherited.origins['budget.maxCost'], 'override');
  assert.equal(inherited.origins['budget.currency'], 'global');
  assert.equal(inherited.origins['budget.onUnknown'], 'override');
  assert.deepEqual(inherited.reductions, [{
    field: 'budget.onUnknown',
    requested: 'warn',
    effective: 'pause',
    reason: 'explicit_cost_requires_pause'
  }]);

  const disabled = resolveReviewConfig({}, {}, {
    budget: { maxCost: null, currency: null, onUnknown: 'warn' }
  });
  assert.equal(disabled.effective.budget.onUnknown, 'warn');
  assert.deepEqual(disabled.reductions, []);
});

test('restrizioni e revoche sopravvenute si applicano risolvendo di nuovo i livelli correnti', () => {
  const global = {
    enabled: true,
    autoFix: true,
    maxRounds: 8,
    maxFixPasses: 6,
    maxFixAttemptsPerFinding: 6,
    maxStalledRounds: 3,
    maxReviewRetries: 2,
    maxWorkerStarts: 60,
    budget: {
      maxTokens: 200000,
      maxCost: 50,
      currency: 'EUR',
      maxMinutes: 90,
      onUnknown: 'pause'
    }
  };
  const project = {
    maxRounds: 10,
    maxFixPasses: 8,
    maxFixAttemptsPerFinding: 8,
    maxWorkerStarts: 80,
    budget: { maxTokens: 250000 }
  };
  const restriction = {
    enabled: false,
    autoFix: false,
    maxRounds: 4,
    maxFixPasses: 2,
    maxFixAttemptsPerFinding: 1,
    maxStalledRounds: 1,
    maxReviewRetries: 0,
    maxWorkerStarts: 10,
    budget: {
      maxTokens: 50000,
      maxCost: 20,
      maxMinutes: 30,
      onUnknown: 'warn'
    }
  };

  const before = resolveReviewConfig(global, project, {});
  assert.equal(before.effective.enabled, true);
  assert.equal(before.effective.maxRounds, 10);
  assert.equal(before.effective.maxWorkerStarts, 80);
  assert.equal(before.effective.budget.maxTokens, 250000);

  const after = resolveReviewConfig(global, project, restriction);
  assert.equal(after.effective.enabled, false);
  assert.equal(after.effective.autoFix, false);
  assert.equal(after.effective.maxRounds, 4);
  assert.equal(after.effective.maxFixPasses, 2);
  assert.equal(after.effective.maxFixAttemptsPerFinding, 1);
  assert.equal(after.effective.maxStalledRounds, 1);
  assert.equal(after.effective.maxReviewRetries, 0);
  assert.equal(after.effective.maxWorkerStarts, 10);
  assert.equal(after.effective.budget.maxTokens, 50000);
  assert.equal(after.effective.budget.maxCost, 20);
  assert.equal(after.effective.budget.currency, 'EUR');
  assert.equal(after.effective.budget.maxMinutes, 30);
  assert.equal(after.effective.budget.onUnknown, 'pause');
  assert.equal(after.origins.enabled, 'override');
  assert.equal(after.origins.autoFix, 'override');
  assert.equal(after.origins.maxRounds, 'override');
  assert.equal(after.origins['budget.currency'], 'global');
  assert.equal(after.origins['budget.onUnknown'], 'override');
  assert.deepEqual(after.reductions, [{
    field: 'budget.onUnknown',
    requested: 'warn',
    effective: 'pause',
    reason: 'explicit_cost_requires_pause'
  }]);

  // La revoca effimera resta al livello override finché tale livello non
  // viene rimosso; la risoluzione successiva non conserva stato interno.
  const stillRestricted = resolveReviewConfig(global, project, restriction);
  assert.deepEqual(stillRestricted, after);
  const unsetRevocation = resolveReviewConfig(global, project, {
    enabled: 'unset',
    autoFix: 'unset'
  });
  assert.equal(unsetRevocation.effective.enabled, true);
  assert.equal(unsetRevocation.origins.enabled, 'global');
  assert.equal(unsetRevocation.effective.autoFix, true);
  assert.equal(unsetRevocation.effective.maxRounds, 10);
});

test('restrizioni di budget alla ripresa si applicano subito senza toccare contatori o input', () => {
  const previous = resolveReviewConfig({}, {}, {
    budget: {
      maxTokens: 100000,
      maxCost: 50,
      currency: 'EUR',
      maxMinutes: 90,
      onUnknown: 'pause'
    }
  }).effective;
  const candidate = resolveReviewConfig(
    { budget: { currency: 'EUR' } },
    {},
    {
      budget: {
        maxTokens: 70000,
        maxCost: 20,
        maxMinutes: 45,
        onUnknown: 'pause'
      }
    }
  ).effective;
  const previousSnapshot = structuredClone(previous);
  const candidateSnapshot = structuredClone(candidate);

  const applied = applyResumeBudgetRestrictions(previous, candidate);
  assert.deepEqual(applied.effective, candidate);
  assert.deepEqual(applied.reductions, []);
  assert.deepEqual(previous, previousSnapshot);
  assert.deepEqual(candidate, candidateSnapshot);

  const unlimited = resolveReviewConfig({}, {}, {
    budget: {
      maxTokens: null,
      maxCost: null,
      currency: null,
      maxMinutes: null,
      onUnknown: 'warn'
    }
  }).effective;
  const newlyLimited = resolveReviewConfig({}, {}, {
    budget: {
      maxTokens: 1000,
      maxCost: 5,
      currency: 'USD',
      maxMinutes: 10,
      onUnknown: 'pause'
    }
  }).effective;
  const restricted = applyResumeBudgetRestrictions(unlimited, newlyLimited);
  assert.deepEqual(restricted.effective, newlyLimited);
  assert.deepEqual(restricted.reductions, []);
});

test('alla ripresa aumenti e rimozione dei limiti richiedono autorizzazione esplicita', () => {
  const previous = resolveReviewConfig({}, {}, {
    budget: {
      maxTokens: 50000,
      maxCost: 20,
      currency: 'EUR',
      maxMinutes: 30,
      onUnknown: 'pause'
    }
  }).effective;
  const candidate = resolveReviewConfig(
    { budget: { currency: 'EUR' } },
    {},
    {
      budget: {
        maxTokens: 80000,
        maxCost: 40,
        maxMinutes: 60,
        onUnknown: 'pause'
      }
    }
  ).effective;

  const refused = applyResumeBudgetRestrictions(previous, candidate);
  assert.deepEqual(refused.effective.budget, previous.budget);
  assert.deepEqual(refused.reductions, [
    {
      field: 'budget.maxTokens',
      requested: 80000,
      effective: 50000,
      reason: 'budget_increase_requires_authorization'
    },
    {
      field: 'budget.maxCost',
      requested: 40,
      effective: 20,
      reason: 'budget_increase_requires_authorization'
    },
    {
      field: 'budget.maxMinutes',
      requested: 60,
      effective: 30,
      reason: 'budget_increase_requires_authorization'
    }
  ]);

  const partial = applyResumeBudgetRestrictions(previous, candidate, ['maxTokens']);
  assert.equal(partial.effective.budget.maxTokens, 80000);
  assert.equal(partial.effective.budget.maxCost, 20);
  assert.equal(partial.effective.budget.maxMinutes, 30);
  assert.deepEqual(partial.reductions.map(item => item.field), [
    'budget.maxCost',
    'budget.maxMinutes'
  ]);

  const wrapped = applyResumeBudgetRestrictions(
    previous,
    candidate,
    { authorizedIncrease: ['budget.maxCost'] }
  );
  assert.equal(wrapped.effective.budget.maxTokens, 50000);
  assert.equal(wrapped.effective.budget.maxCost, 40);
  assert.equal(wrapped.effective.budget.maxMinutes, 30);
  assert.deepEqual(wrapped.reductions.map(item => item.field), [
    'budget.maxTokens',
    'budget.maxMinutes'
  ]);

  const authorized = applyResumeBudgetRestrictions(previous, candidate, true);
  assert.deepEqual(authorized.effective, candidate);
  assert.deepEqual(authorized.reductions, []);

  const removedCandidate = resolveReviewConfig({}, {}, {
    budget: {
      maxTokens: 50000,
      maxCost: null,
      currency: null,
      maxMinutes: 30,
      onUnknown: 'warn'
    }
  }).effective;
  const removedRefused = applyResumeBudgetRestrictions(previous, removedCandidate);
  assert.equal(removedRefused.effective.budget.maxCost, 20);
  assert.equal(removedRefused.effective.budget.currency, 'EUR');
  assert.equal(removedRefused.effective.budget.onUnknown, 'pause');
  assert.deepEqual(removedRefused.reductions.map(item => item.field), [
    'budget.maxCost',
    'budget.onUnknown'
  ]);
  assert.equal(
    removedRefused.reductions[0].reason,
    'budget_increase_requires_authorization'
  );
  assert.equal(
    removedRefused.reductions[1].reason,
    'budget_policy_relaxation_requires_authorization'
  );

  const removedAuthorized = applyResumeBudgetRestrictions(
    previous,
    removedCandidate,
    ['budget.maxCost', 'budget.onUnknown']
  );
  assert.deepEqual(removedAuthorized.effective, removedCandidate);
  assert.deepEqual(removedAuthorized.reductions, []);
});

test('alla ripresa il cambio valuta non effettua conversioni implicite', () => {
  const previous = resolveReviewConfig({}, {}, {
    budget: {
      maxCost: 50,
      currency: 'EUR',
      onUnknown: 'pause'
    }
  }).effective;
  const candidate = resolveReviewConfig({}, {}, {
    budget: {
      maxCost: 10,
      currency: 'USD',
      onUnknown: 'pause'
    }
  }).effective;

  const refused = applyResumeBudgetRestrictions(previous, candidate);
  assert.equal(refused.effective.budget.maxCost, 50);
  assert.equal(refused.effective.budget.currency, 'EUR');
  assert.deepEqual(refused.reductions, [{
    field: 'budget.maxCost',
    requested: 10,
    effective: 50,
    reason: 'currency_change_requires_authorization'
  }]);

  const authorized = applyResumeBudgetRestrictions(previous, candidate, ['budget.currency']);
  assert.equal(authorized.effective.budget.maxCost, 10);
  assert.equal(authorized.effective.budget.currency, 'USD');
  assert.deepEqual(authorized.reductions, []);
});

test('T28/T41: autorizzare solo onUnknown conserva il tetto e impone pause', () => {
  const previous = resolveReviewConfig({}, {}, {
    budget: {
      maxCost: 1,
      currency: 'EUR',
      onUnknown: 'pause'
    }
  }).effective;
  const candidate = resolveReviewConfig().effective;

  const applied = applyResumeBudgetRestrictions(previous, candidate, ['onUnknown']);
  assert.equal(applied.effective.budget.maxCost, 1);
  assert.equal(applied.effective.budget.currency, 'EUR');
  assert.equal(applied.effective.budget.onUnknown, 'pause');
  assert.deepEqual(applied.reductions, [
    {
      field: 'budget.maxCost',
      requested: null,
      effective: 1,
      reason: 'budget_increase_requires_authorization'
    },
    {
      field: 'budget.onUnknown',
      requested: 'warn',
      effective: 'pause',
      reason: 'explicit_cost_requires_pause'
    }
  ]);
});

test('T28/T41: autorizzare solo la valuta non consente di alzare il tetto monetario', () => {
  const previous = resolveReviewConfig({}, {}, {
    budget: {
      maxCost: 1,
      currency: 'EUR',
      onUnknown: 'pause'
    }
  }).effective;
  const candidate = resolveReviewConfig({}, {}, {
    budget: {
      maxCost: 999,
      currency: 'USD',
      onUnknown: 'pause'
    }
  }).effective;

  const applied = applyResumeBudgetRestrictions(previous, candidate, ['currency']);
  assert.equal(applied.effective.budget.maxCost, 1);
  assert.equal(applied.effective.budget.currency, 'USD');
  assert.equal(applied.effective.budget.onUnknown, 'pause');
  assert.deepEqual(applied.reductions, [{
    field: 'budget.maxCost',
    requested: 999,
    effective: 1,
    reason: 'budget_increase_requires_authorization'
  }]);
});

test('applyResumeBudgetRestrictions valida configurazioni efficaci complete', () => {
  const full = resolveReviewConfig().effective;
  assertCode(
    () => applyResumeBudgetRestrictions({}, full),
    'MISSING_FIELD'
  );
  assertCode(
    () => applyResumeBudgetRestrictions(full, { ...full, budget: { maxTokens: 1 } }),
    'MISSING_FIELD'
  );
  assertCode(
    () => applyResumeBudgetRestrictions(full, { ...full, maxFixPasses: full.maxRounds }),
    'INVALID_FIELD'
  );
});

test('flag di avvio, autoFix, ruoli e budget restano indipendenti', () => {
  const resolved = resolveReviewConfig({}, {}, {
    enabled: true,
    autoFix: false,
    mode: 'fixed',
    independentReviewer: false,
    freshReviewerContext: false,
    requireRegressionTests: false,
    requireFinalVerification: false,
    blockingSeverities: ['P0', 'P2'],
    budget: {
      maxTokens: null,
      maxCost: null,
      currency: null,
      maxMinutes: null,
      onUnknown: 'warn'
    }
  });

  assert.equal(resolved.effective.enabled, true);
  assert.equal(resolved.effective.autoFix, false);
  assert.equal(resolved.effective.mode, 'fixed');
  assert.equal(resolved.effective.independentReviewer, false);
  assert.equal(resolved.effective.freshReviewerContext, false);
  assert.equal(resolved.effective.requireRegressionTests, false);
  assert.equal(resolved.effective.requireFinalVerification, false);
  assert.deepEqual(resolved.effective.blockingSeverities, ['P0', 'P2']);
  assert.equal(resolved.effective.budget.maxTokens, null);
  assert.equal(resolved.effective.budget.maxCost, null);
  assert.equal(resolved.effective.budget.maxMinutes, null);
  assert.equal(resolved.effective.budget.onUnknown, 'warn');
  assert.deepEqual(resolved.reductions, []);
});

test('la risoluzione fallisce atomicamente su ogni livello invalido', () => {
  assertCode(
    () => resolveReviewConfig({ maxRounds: 8 }, { maxRounds: 0 }, { maxRounds: 6 }),
    'INVALID_FIELD'
  );
  assertCode(
    () => resolveReviewConfig({}, {}, { shell: 'untrusted' }),
    'UNKNOWN_FIELD'
  );
  assertCode(
    () => resolveReviewConfig({}, {}, { budget: { maxCost: 1, currency: 'eur' } }),
    'INVALID_FIELD'
  );
});

test('risoluzione e validazione sono pure e non riscrivono defaults.json', () => {
  const global = {
    maxRounds: 7,
    blockingSeverities: ['P0', 'P1'],
    budget: { maxTokens: 12345, currency: 'EUR' }
  };
  const globalSnapshot = structuredClone(global);

  const first = resolveReviewConfig(global, {}, {
    maxRounds: 3,
    budget: { maxCost: 9, onUnknown: 'warn' }
  });
  assert.deepEqual(global, globalSnapshot);

  first.requested.blockingSeverities.push('P3');
  first.requested.budget.maxTokens = 0;
  first.effective.blockingSeverities.length = 0;
  first.effective.maxRounds = 99;
  first.origins.maxRounds = 'default';
  first.reductions.push({ field: 'fake' });

  const second = resolveReviewConfig(global, {}, {
    maxRounds: 3,
    budget: { maxCost: 9, onUnknown: 'warn' }
  });
  assert.deepEqual(global, globalSnapshot);
  assert.deepEqual(second.effective.blockingSeverities, ['P0', 'P1']);
  assert.equal(second.effective.budget.maxTokens, 12345);
  assert.equal(second.effective.maxRounds, 3);
  assert.equal(second.origins.maxRounds, 'override');
  assert.deepEqual(second.effective.budget.currency, 'EUR');
  assert.deepEqual(second.reductions.map(item => item.field), [
    'maxFixPasses',
    'maxFixAttemptsPerFinding',
    'budget.onUnknown'
  ]);
  assert.equal(validateReviewConfig(global), global);
  assert.equal(readFileSync(defaultsUrl, 'utf8'), defaultsText);
});
