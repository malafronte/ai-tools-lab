// Pure, side-effect-free budget guard for one prospective delegation.
//
// Measurements follow review-loop contracts v1:
//   { tokens, cost, currency, kind } with kind measured | estimated | unknown.
// `spent`, `reserved` and `estimate` may also be arrays of such measurements
// when a ledger contains several currencies. Currencies are never converted
// and an unknown value is never replaced with zero.

const KINDS = new Set(['measured', 'estimated', 'unknown']);
const CURRENCY = /^[A-Z]{3}$/;
const MEASUREMENT_KEYS = new Set(['tokens', 'cost', 'currency', 'kind']);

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

const positiveInteger = value => Number.isSafeInteger(value) && value >= 1;
const nonNegativeInteger = value => Number.isSafeInteger(value) && value >= 0;
const nonNegativeFinite = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const positiveFinite = value => typeof value === 'number' && Number.isFinite(value) && value > 0;

function normalizeSettings(settings) {
  if (!isPlainObject(settings)) fail('INVALID_FIELD', 'settings');
  const budget = settings.budget === undefined ? settings : settings.budget;
  if (!isPlainObject(budget)) fail('INVALID_FIELD', 'settings.budget');

  const maxTokens = budget.maxTokens === undefined ? null : budget.maxTokens;
  const maxCost = budget.maxCost === undefined ? null : budget.maxCost;
  const currency = budget.currency === undefined ? null : budget.currency;
  const maxMinutes = budget.maxMinutes === undefined ? null : budget.maxMinutes;
  const onUnknown = budget.onUnknown === undefined ? 'warn' : budget.onUnknown;

  if (maxTokens !== null && !positiveInteger(maxTokens)) fail('INVALID_FIELD', 'budget.maxTokens');
  if (maxMinutes !== null && !positiveInteger(maxMinutes)) fail('INVALID_FIELD', 'budget.maxMinutes');
  if (maxCost !== null && !positiveFinite(maxCost)) fail('INVALID_FIELD', 'budget.maxCost');
  if (currency !== null && (typeof currency !== 'string' || !CURRENCY.test(currency)))
    fail('INVALID_FIELD', 'budget.currency');
  if (maxCost !== null && currency === null) fail('INVALID_FIELD', 'budget.currency');
  if (onUnknown !== 'warn' && onUnknown !== 'pause') fail('INVALID_FIELD', 'budget.onUnknown');

  const maxWorkerStarts = settings.maxWorkerStarts === undefined
    ? null
    : settings.maxWorkerStarts;
  if (maxWorkerStarts !== null
      && (!positiveInteger(maxWorkerStarts) || maxWorkerStarts > 200))
    fail('INVALID_FIELD', 'maxWorkerStarts');

  return { maxTokens, maxCost, currency, maxMinutes, onUnknown, maxWorkerStarts };
}

function validateMeasurement(measurement, field) {
  if (!isPlainObject(measurement)) fail('INVALID_FIELD', field);
  for (const key of Object.keys(measurement)) {
    if (!MEASUREMENT_KEYS.has(key)) fail('UNKNOWN_FIELD', `${field}.${key}`);
  }
  for (const key of MEASUREMENT_KEYS) {
    if (!Object.hasOwn(measurement, key)) fail('MISSING_FIELD', `${field}.${key}`);
  }
  const { tokens, cost, currency, kind } = measurement;
  if (!KINDS.has(kind)) fail('INVALID_FIELD', `${field}.kind`);
  if (tokens !== null && !nonNegativeInteger(tokens)) fail('INVALID_FIELD', `${field}.tokens`);
  if (cost !== null && !nonNegativeFinite(cost)) fail('INVALID_FIELD', `${field}.cost`);
  if (currency !== null && (typeof currency !== 'string' || !CURRENCY.test(currency)))
    fail('INVALID_FIELD', `${field}.currency`);
  if (cost !== null && currency === null) fail('INVALID_FIELD', `${field}.currency`);
  if (kind === 'unknown' && (tokens !== null || cost !== null || currency !== null))
    fail('INVALID_FIELD', field);
  return measurement;
}

function measurements(value, field) {
  if (value === undefined) return [];
  if (Array.isArray(value)) {
    if (value.length === 0) fail('INVALID_FIELD', field);
    return value.map((item, index) => validateMeasurement(item, `${field}[${index}]`));
  }
  return [validateMeasurement(value, field)];
}

function exceeds(total, limit) {
  if (!Number.isFinite(total) || !Number.isFinite(limit)) return true;
  if (total <= limit) return false;
  const tolerance = Number.EPSILON * 16 * Math.max(1, Math.abs(total), Math.abs(limit));
  return total - limit > tolerance;
}

/**
 * Check whether one new delegation fits the configured budget.
 *
 * `workerStarts` is the number of starts already consumed, therefore the
 * prospective delegation itself consumes one more. `estimate` defaults to an
 * omitted request and is never assumed when an explicit unknown measure is
 * supplied. The returned object intentionally stays { allowed, reason }; a
 * warning policy can allow work with reason `unknown_cost` or `unknown_usage`.
 */
export function checkBudget({
  settings,
  spent,
  reserved,
  estimate,
  elapsedMinutes,
  workerStarts
} = {}) {
  const limits = normalizeSettings(settings);
  const spentRows = measurements(spent, 'spent');
  const reservedRows = measurements(reserved, 'reserved');
  const estimateRows = measurements(estimate, 'estimate');
  const hasProspective = estimateRows.length > 0;
  const rows = [...spentRows, ...reservedRows, ...estimateRows];

  if (elapsedMinutes !== undefined && !nonNegativeFinite(elapsedMinutes))
    fail('INVALID_FIELD', 'elapsedMinutes');
  if (workerStarts !== undefined && !nonNegativeInteger(workerStarts))
    fail('INVALID_FIELD', 'workerStarts');
  const elapsed = elapsedMinutes ?? 0;
  const starts = workerStarts ?? 0;

  // A zero default is used only when a measurement was omitted altogether.
  // Explicit null/unknown fields are recorded below as unknown, never as zero.
  let totalTokens = 0;
  let unknownTokens = false;
  let unknownCost = false;
  let incomparableCurrency = false;
  let totalCost = 0;
  let hasCost = false;

  for (const row of rows) {
    if (row.tokens === null) unknownTokens = true;
    else totalTokens += row.tokens;

    if (row.cost === null) {
      unknownCost = true;
      continue;
    }
    if (limits.maxCost !== null) {
      if (row.currency !== limits.currency) {
        incomparableCurrency = true;
        continue;
      }
      totalCost += row.cost;
      hasCost = true;
    }
  }

  // If a monetary cap is active, a request with no estimate at all still has
  // zero known cost; rows with known cost in other currencies are never added.
  if (limits.maxCost !== null && !hasCost && !unknownCost && !incomparableCurrency) {
    totalCost = 0;
  }

  if (limits.maxMinutes !== null && elapsed >= limits.maxMinutes) {
    return { allowed: false, reason: 'time_budget_exhausted' };
  }
  if (limits.maxWorkerStarts !== null && starts + 1 > limits.maxWorkerStarts) {
    return { allowed: false, reason: 'worker_start_limit' };
  }

  // An explicit monetary limit cannot be verified with missing, unknown or
  // differently denominated cost data. onUnknown does not weaken this gate.
  if (limits.maxCost !== null && (unknownCost || incomparableCurrency)) {
    return { allowed: false, reason: 'monetary_budget_unverifiable' };
  }

  // An unknown prospective usage is never counted as zero. Once the known
  // rows already reach the token ceiling, even a warning cannot prove that
  // the new delegation fits in the remaining capacity.
  if (limits.maxTokens !== null && (totalTokens > limits.maxTokens
      || (hasProspective && unknownTokens && totalTokens >= limits.maxTokens))) {
    return { allowed: false, reason: 'insufficient_budget' };
  }
  if (limits.maxCost !== null && exceeds(totalCost, limits.maxCost)) {
    return { allowed: false, reason: 'insufficient_budget' };
  }

  if (limits.onUnknown === 'pause') {
    if (unknownCost) return { allowed: false, reason: 'unknown_cost' };
    if (unknownTokens) return { allowed: false, reason: 'unknown_usage' };
  }

  if (unknownCost) return { allowed: true, reason: 'unknown_cost' };
  if (unknownTokens) return { allowed: true, reason: 'unknown_usage' };
  return { allowed: true, reason: 'ok' };
}
