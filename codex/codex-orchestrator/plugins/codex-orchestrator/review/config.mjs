// Review-loop configuration is a pure schema-and-resolution layer. Persistence
// and authorization checks stay with the caller.

import pluginDefaults from '../defaults.json' with { type: 'json' };

const UNSET = 'unset';

function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

// Single source of truth: defaults live only in defaults.json.
export const DEFAULT_REVIEW_CONFIG = deepFreeze(structuredClone(pluginDefaults.reviewLoop));

const TOP_LEVEL_KEYS = Object.freeze([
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
  'blockingSeverities'
]);

const BUDGET_KEYS = Object.freeze([
  'maxTokens',
  'maxCost',
  'currency',
  'maxMinutes',
  'onUnknown'
]);

function fail(code, field) {
  const error = new Error(`${code} at ${field}`);
  error.code = code;
  error.field = field;
  throw error;
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

const integer = (min, max) => value =>
  Number.isSafeInteger(value) && value >= min && value <= max;
const boolean = value => typeof value === 'boolean';
const nullable = validator => value => value === null || validator(value);
const oneOf = values => value => values.includes(value);
const positiveCost = value => typeof value === 'number' && Number.isFinite(value) && value > 0;
const currencyCode = value => typeof value === 'string' && /^[A-Z]{3}$/.test(value);

function blockingSeverities(value) {
  if (!Array.isArray(value) || value.length === 0) return false;
  if (!value.every(item => typeof item === 'string' && /^P[0-3]$/.test(item))) return false;
  if (!value.includes('P0')) return false;
  return new Set(value).size === value.length;
}

const TOP_LEVEL_VALIDATORS = Object.freeze({
  enabled: boolean,
  mode: oneOf(['adaptive', 'fixed']),
  maxRounds: integer(1, 30),
  maxFixPasses: integer(0, 29),
  maxFixAttemptsPerFinding: integer(1, 20),
  maxStalledRounds: integer(1, 10),
  maxReviewRetries: integer(0, 3),
  maxWorkerStarts: integer(1, 200),
  independentReviewer: boolean,
  freshReviewerContext: boolean,
  requireRegressionTests: boolean,
  requireFinalVerification: boolean,
  autoFix: boolean,
  blockingSeverities
});

const BUDGET_VALIDATORS = Object.freeze({
  maxTokens: nullable(integer(1, Number.MAX_SAFE_INTEGER)),
  maxCost: nullable(positiveCost),
  currency: nullable(currencyCode),
  maxMinutes: nullable(integer(1, Number.MAX_SAFE_INTEGER)),
  onUnknown: oneOf(['warn', 'pause'])
});

function validateBudget(budget) {
  if (!isPlainObject(budget)) fail('INVALID_FIELD', 'budget');
  for (const key of Object.keys(budget)) {
    if (!Object.hasOwn(BUDGET_VALIDATORS, key)) fail('UNKNOWN_FIELD', `budget.${key}`);
    if (budget[key] === UNSET) continue;
    if (!BUDGET_VALIDATORS[key](budget[key])) fail('INVALID_FIELD', `budget.${key}`);
  }
  // Omission may inherit a currency from a lower layer. An explicit null
  // alongside a positive local limit can never become a valid merge.
  if (Object.hasOwn(budget, 'maxCost') && budget.maxCost !== UNSET && budget.maxCost !== null
      && Object.hasOwn(budget, 'currency') && budget.currency === null) {
    fail('INVALID_FIELD', 'budget.currency');
  }
}

function validateLayer(layer) {
  if (!isPlainObject(layer)) fail('INVALID_FIELD', 'reviewLoop');
  for (const key of Object.keys(layer)) {
    if (key === 'budget') {
      if (layer[key] !== UNSET) validateBudget(layer[key]);
      continue;
    }
    if (!Object.hasOwn(TOP_LEVEL_VALIDATORS, key)) fail('UNKNOWN_FIELD', key);
    if (layer[key] === UNSET) continue;
    if (!TOP_LEVEL_VALIDATORS[key](layer[key])) fail('INVALID_FIELD', key);
  }
}

function cloneConfig(config) {
  return {
    enabled: config.enabled,
    mode: config.mode,
    maxRounds: config.maxRounds,
    maxFixPasses: config.maxFixPasses,
    maxFixAttemptsPerFinding: config.maxFixAttemptsPerFinding,
    maxStalledRounds: config.maxStalledRounds,
    maxReviewRetries: config.maxReviewRetries,
    maxWorkerStarts: config.maxWorkerStarts,
    independentReviewer: config.independentReviewer,
    freshReviewerContext: config.freshReviewerContext,
    requireRegressionTests: config.requireRegressionTests,
    requireFinalVerification: config.requireFinalVerification,
    autoFix: config.autoFix,
    blockingSeverities: [...config.blockingSeverities],
    budget: {
      maxTokens: config.budget.maxTokens,
      maxCost: config.budget.maxCost,
      currency: config.budget.currency,
      maxMinutes: config.budget.maxMinutes,
      onUnknown: config.budget.onUnknown
    }
  };
}

/**
 * Validate one partial reviewLoop block. The input object is returned
 * unchanged. `unset` is accepted only as an inheritance marker; it is never
 * valid in an effective configuration.
 */
export function validateReviewConfig(value) {
  validateLayer(value);
  return value;
}

/**
 * Resolve defaults, global settings, project settings and a campaign override.
 * Every input contains only its partial reviewLoop block. Re-run resolution at
 * resume time so any newly imposed restrictions or revocations in the current
 * layers take effect immediately; counter persistence is owned by the caller.
 */
export function resolveReviewConfig(global = {}, project = {}, override = {}, flashReviewLimit = 0) {
  const layers = [
    ['global', global],
    ['project', project],
    ['override', override]
  ];
  if (!Number.isSafeInteger(flashReviewLimit) || flashReviewLimit < 0 || flashReviewLimit > 2) {
    fail('INVALID_FIELD', 'flashReviewLimit');
  }

  // Validate every layer before producing a result, so an invalid leaf makes
  // the whole resolution fail without partial application.
  for (const [, layer] of layers) validateLayer(layer);

  const requested = cloneConfig(DEFAULT_REVIEW_CONFIG);
  const origins = {};

  for (const key of TOP_LEVEL_KEYS) origins[key] = 'default';
  for (const key of BUDGET_KEYS) origins[`budget.${key}`] = 'default';

  for (const [source, layer] of layers) {
    for (const key of TOP_LEVEL_KEYS) {
      if (!Object.hasOwn(layer, key) || layer[key] === UNSET) continue;
      requested[key] = key === 'blockingSeverities'
        ? [...layer[key]]
        : layer[key];
      origins[key] = source;
    }

    if (Object.hasOwn(layer, 'budget') && layer.budget !== UNSET) {
      for (const key of BUDGET_KEYS) {
        if (!Object.hasOwn(layer.budget, key) || layer.budget[key] === UNSET) continue;
        requested.budget[key] = layer.budget[key];
        origins[`budget.${key}`] = source;
      }
    }
  }

  if (requested.budget.maxCost !== null && requested.budget.currency === null) {
    fail('INVALID_FIELD', 'budget.currency');
  }

  const effective = cloneConfig(requested);
  const reductions = [];

  if (flashReviewLimit) {
    for (const [field, limit] of Object.entries({maxRounds:flashReviewLimit, maxReviewRetries:0})) {
      if (effective[field] <= limit) continue;
      reductions.push({field, requested:effective[field], effective:limit, reason:'flash_review_limit'});
      effective[field] = limit;
    }
  }
  const passCeiling = effective.maxRounds - 1;
  if (effective.maxFixPasses > passCeiling) {
    const before = effective.maxFixPasses;
    effective.maxFixPasses = passCeiling;
    reductions.push({
      field: 'maxFixPasses',
      requested: before,
      effective: passCeiling,
      reason: 'max_rounds_minus_one'
    });
  }

  const attemptCeiling = Math.max(1, effective.maxFixPasses);
  if (effective.maxFixAttemptsPerFinding > attemptCeiling) {
    const before = effective.maxFixAttemptsPerFinding;
    effective.maxFixAttemptsPerFinding = attemptCeiling;
    reductions.push({
      field: 'maxFixAttemptsPerFinding',
      requested: before,
      effective: attemptCeiling,
      reason: 'limited_by_fix_passes'
    });
  }

  if (effective.budget.maxCost !== null && effective.budget.onUnknown === 'warn') {
    effective.budget.onUnknown = 'pause';
    reductions.push({
      field: 'budget.onUnknown',
      requested: 'warn',
      effective: 'pause',
      reason: 'explicit_cost_requires_pause'
    });
  }

  return { requested, effective, origins, reductions };
}

function validateEffectiveConfig(config) {
  validateLayer(config);
  for (const key of TOP_LEVEL_KEYS) {
    if (!Object.hasOwn(config, key) || config[key] === UNSET) {
      fail('MISSING_FIELD', key);
    }
  }
  if (!Object.hasOwn(config, 'budget') || config.budget === UNSET) {
    fail('MISSING_FIELD', 'budget');
  }
  for (const key of BUDGET_KEYS) {
    if (!Object.hasOwn(config.budget, key) || config.budget[key] === UNSET) {
      fail('MISSING_FIELD', `budget.${key}`);
    }
  }
  if (config.maxFixPasses >= config.maxRounds) {
    fail('INVALID_FIELD', 'maxFixPasses');
  }
  if (config.budget.maxCost !== null && config.budget.currency === null) {
    fail('INVALID_FIELD', 'budget.currency');
  }
}

function isBudgetChangeAuthorized(field, authorization) {
  let grant = authorization;
  if (isPlainObject(grant) && Object.hasOwn(grant, 'authorizedIncrease')) {
    grant = grant.authorizedIncrease;
  }
  if (grant === true) return true;
  if (Array.isArray(grant) || grant instanceof Set) {
    const short = field.replace(/^budget\./, '');
    return typeof grant.has === 'function'
      ? grant.has(field) || grant.has(short)
      : grant.includes(field) || grant.includes(short);
  }
  if (isPlainObject(grant)) {
    const short = field.replace(/^budget\./, '');
    return grant[field] === true || grant[short] === true;
  }
  return false;
}

/**
 * Reconcile a newly resolved, full effective configuration with the budget
 * frozen at campaign start or at the preceding resume. Tighter limits take
 * effect immediately. A relaxation (a higher limit, removal of a finite limit,
 * an incomparable currency change or warn after pause) is ignored and reported
 * unless authorizedIncrease covers that leaf. Counters are untouched.
 * A finite monetary ceiling always leaves onUnknown at pause, including when
 * the ceiling was retained after an authorized relaxation.
 *
 * authorizedIncrease can be true (all budget relaxations), an array/Set of
 * budget field names, or an object whose matching leaf is true. A wrapper of
 * the form { authorizedIncrease: ... } is also accepted.
 */
export function applyResumeBudgetRestrictions(previous, candidate, authorizedIncrease = false) {
  validateEffectiveConfig(previous);
  validateEffectiveConfig(candidate);

  const effective = cloneConfig(candidate);
  const reductions = [];
  const oldBudget = previous.budget;
  const newBudget = candidate.budget;

  const checkLimit = (key, field) => {
    const oldValue = oldBudget[key];
    const newValue = newBudget[key];
    if (oldValue === newValue) return;

    const tighter = oldValue === null
      ? true
      : newValue !== null && newValue <= oldValue;
    if (tighter || isBudgetChangeAuthorized(field, authorizedIncrease)) return;

    effective.budget[key] = oldValue;
    reductions.push({
      field,
      requested: newValue,
      effective: oldValue,
      reason: 'budget_increase_requires_authorization'
    });
  };

  checkLimit('maxTokens', 'budget.maxTokens');

  if (oldBudget.maxCost === null && newBudget.maxCost === null) {
    // Currency has no threshold effect while the monetary limit is disabled.
  } else if (oldBudget.maxCost === null) {
    // Enabling a finite monetary limit is a restriction.
  } else if (newBudget.maxCost === null) {
    if (!isBudgetChangeAuthorized('budget.maxCost', authorizedIncrease)) {
      effective.budget.maxCost = oldBudget.maxCost;
      effective.budget.currency = oldBudget.currency;
      reductions.push({
        field: 'budget.maxCost',
        requested: null,
        effective: oldBudget.maxCost,
        reason: 'budget_increase_requires_authorization'
      });
    }
  } else if (newBudget.currency !== oldBudget.currency) {
    const currencyChangeAuthorized = isBudgetChangeAuthorized('budget.maxCost', authorizedIncrease)
      || isBudgetChangeAuthorized('budget.currency', authorizedIncrease);
    if (!currencyChangeAuthorized) {
      effective.budget.maxCost = oldBudget.maxCost;
      effective.budget.currency = oldBudget.currency;
      reductions.push({
        field: 'budget.maxCost',
        requested: newBudget.maxCost,
        effective: oldBudget.maxCost,
        reason: 'currency_change_requires_authorization'
      });
    } else if (newBudget.maxCost > oldBudget.maxCost
        && !isBudgetChangeAuthorized('budget.maxCost', authorizedIncrease)) {
      effective.budget.maxCost = oldBudget.maxCost;
      reductions.push({
        field: 'budget.maxCost',
        requested: newBudget.maxCost,
        effective: oldBudget.maxCost,
        reason: 'budget_increase_requires_authorization'
      });
    }
  } else if (newBudget.maxCost > oldBudget.maxCost
      && !isBudgetChangeAuthorized('budget.maxCost', authorizedIncrease)) {
    effective.budget.maxCost = oldBudget.maxCost;
    reductions.push({
      field: 'budget.maxCost',
      requested: newBudget.maxCost,
      effective: oldBudget.maxCost,
      reason: 'budget_increase_requires_authorization'
    });
  }

  checkLimit('maxMinutes', 'budget.maxMinutes');

  if (oldBudget.onUnknown === 'pause' && newBudget.onUnknown === 'warn'
      && !isBudgetChangeAuthorized('budget.onUnknown', authorizedIncrease)) {
    effective.budget.onUnknown = 'pause';
    reductions.push({
      field: 'budget.onUnknown',
      requested: 'warn',
      effective: 'pause',
      reason: 'budget_policy_relaxation_requires_authorization'
    });
  }

  if (effective.budget.maxCost !== null && effective.budget.onUnknown === 'warn') {
    effective.budget.onUnknown = 'pause';
    reductions.push({
      field: 'budget.onUnknown',
      requested: 'warn',
      effective: 'pause',
      reason: 'explicit_cost_requires_pause'
    });
  }

  return { effective, reductions };
}
