// =============================================================================
// Author: Vladyslav Zaiets | https://sarmkadan.com
// CTO & Software Architect
// =============================================================================

'use strict';

const { createBackoff } = require('./backoff');
const { sleep, withTimeout } = require('./utils');
const { MaxRetriesExceededError, AbortError } = require('./errors');

const DEFAULTS = {
  retries: 3,
  backoff: 'full-jitter',
  backoffOptions: {},
  timeout: null,
  signal: null,
  retryOn: null,
  shouldRetry: null,
  onRetry: null,
  onSuccess: null,
  onFailure: null,
};

// NON_RETRYABLE: errors that indicate programmer mistakes or deliberate aborts —
// retrying them wastes time and hides bugs.
const NON_RETRYABLE_NAMES = new Set([
  'AbortError',
  'CircuitBreakerOpenError',
  'SyntaxError',
  'ReferenceError',
  'TypeError',
  'RangeError',
  'URIError',
  'EvalError',
]);

function isRetryableError(error) {
  if (!error) return true;
  if (NON_RETRYABLE_NAMES.has(error.name)) return false;

  // 4xx HTTP errors (except 408 Request Timeout, 429 Too Many Requests)
  const status = error.status || error.statusCode;
  if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
    return false;
  }

  return true;
}

async function shouldAttemptRetry(error, attempt, opts) {
  // Custom predicate wins
  if (opts.shouldRetry) {
    try {
      const result = await opts.shouldRetry(error, attempt);
      return result !== false;
    } catch (_) {
      return false;
    }
  }

  // Error-type or code filter
  if (opts.retryOn) {
    const conditions = Array.isArray(opts.retryOn) ? opts.retryOn : [opts.retryOn];
    return conditions.some((cond) => matchCondition(error, cond));
  }

  return isRetryableError(error);
}

function matchCondition(error, condition) {
  if (typeof condition === 'function') return !!condition(error);
  if (typeof condition === 'string') return error.name === condition || error.code === condition;
  // Constructor reference (e.g. retryOn: [TypeError])
  if (typeof condition === 'function') return error instanceof condition;
  return false;
}

// Core retry loop.
// fn receives the zero-indexed attempt number as its sole argument.
// Returns the first successful result, or throws MaxRetriesExceededError.
async function retry(fn, options = {}) {
  const opts = { ...DEFAULTS, ...options };

  // Freeze backoff state for this call so decorrelated-jitter carries prev delay
  const getDelay = createBackoff(opts.backoff, opts.backoffOptions);

  for (let attempt = 0; ; attempt++) {
    if (opts.signal && opts.signal.aborted) {
      throw new AbortError();
    }

    let result;
    try {
      const call = opts.timeout
        ? withTimeout(Promise.resolve().then(() => fn(attempt)), opts.timeout)
        : fn(attempt);

      result = await call;

      if (opts.onSuccess) {
        try { opts.onSuccess(result, attempt + 1); } catch (_) {}
      }

      return result;
    } catch (error) {
      // Never wrap or retry on explicit abort
      if (error.name === 'AbortError') throw error;

      // Retries exhausted — surface the root cause wrapped in MaxRetriesExceededError
      if (attempt >= opts.retries) {
        if (opts.onFailure) {
          try { opts.onFailure(error, attempt + 1); } catch (_) {}
        }
        throw new MaxRetriesExceededError(error, attempt + 1);
      }

      const willRetry = await shouldAttemptRetry(error, attempt, opts);
      if (!willRetry) {
        // Non-retryable: re-throw the original error as-is
        if (opts.onFailure) {
          try { opts.onFailure(error, attempt + 1); } catch (_) {}
        }
        throw error;
      }

      const delay = Math.round(getDelay(attempt));

      if (opts.onRetry) {
        try { opts.onRetry(error, attempt + 1, delay); } catch (_) {}
      }

      await sleep(delay, opts.signal);
    }
  }
}

module.exports = { retry, isRetryableError };
