// =============================================================================
// Author: Vladyslav Zaiets | https://sarmkadan.com
// CTO & Software Architect
// =============================================================================

'use strict';

const { retry, isRetryableError } = require('./src/retry');
const { CircuitBreaker, STATE: CircuitBreakerState } = require('./src/circuit-breaker');
const {
  createBackoff,
  exponential,
  fullJitter,
  equalJitter,
  decorrelatedJitter,
  linear,
  fixed,
  fibonacci,
} = require('./src/backoff');
const { sleep, withTimeout, isNetworkError, isRetryableHttpStatus } = require('./src/utils');
const {
  RetryError,
  MaxRetriesExceededError,
  CircuitBreakerOpenError,
  TimeoutError,
  AbortError,
} = require('./src/errors');

// ---------------------------------------------------------------------------
// RetryClient — combines retry + optional circuit breaker under one object.
// Useful when a single service client should share circuit-breaker state
// across many calls.
// ---------------------------------------------------------------------------
class RetryClient {
  constructor(options = {}) {
    const { circuitBreaker: cbOptions, ...retryOptions } = options;
    this._retryOptions = retryOptions;
    this._circuitBreaker = cbOptions ? new CircuitBreaker(cbOptions) : null;
  }

  get circuitBreaker() {
    return this._circuitBreaker;
  }

  execute(fn, overrideOptions = {}) {
    const opts = { ...this._retryOptions, ...overrideOptions };

    if (this._circuitBreaker) {
      const cb = this._circuitBreaker;
      return retry((attempt) => cb.execute(() => fn(attempt)), opts);
    }

    return retry(fn, opts);
  }
}

// ---------------------------------------------------------------------------
// createRetry — factory that bakes default options into a reusable function.
// ---------------------------------------------------------------------------
function createRetry(defaultOptions = {}) {
  return function boundRetry(fn, overrideOptions = {}) {
    return retry(fn, { ...defaultOptions, ...overrideOptions });
  };
}

// ---------------------------------------------------------------------------
// retryFetch — wraps the global fetch() with smart retry defaults.
// Automatically retries on network errors and retryable HTTP status codes
// (408, 429, 500, 502, 503, 504). Non-retryable 4xx responses are returned
// to the caller without throwing so they can inspect response.status.
// ---------------------------------------------------------------------------
async function retryFetch(url, fetchOptions, retryOptions) {
  const { signal, ...restFetch } = fetchOptions || {};
  const opts = retryOptions || {};

  return retry(
    async (attempt) => {
      const response = await fetch(url, { ...restFetch, signal });

      if (!response.ok && isRetryableHttpStatus(response.status)) {
        const err = new Error(`HTTP ${response.status}: ${response.statusText}`);
        err.name = 'HTTPError';
        err.status = response.status;
        err.response = response;
        throw err;
      }

      return response;
    },
    {
      backoff: 'equal-jitter',
      backoffOptions: { base: 300, cap: 10000 },
      signal,
      shouldRetry(error) {
        if (error.name === 'HTTPError') return isRetryableHttpStatus(error.status);
        return isNetworkError(error);
      },
      ...opts,
    }
  );
}

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------
module.exports = {
  // Primary API
  retry,
  RetryClient,
  createRetry,
  retryFetch,

  // Circuit Breaker
  CircuitBreaker,
  CircuitBreakerState,

  // Backoff
  createBackoff,
  backoff: {
    exponential,
    fullJitter,
    equalJitter,
    decorrelatedJitter,
    linear,
    fixed,
    fibonacci,
  },

  // Errors
  RetryError,
  MaxRetriesExceededError,
  CircuitBreakerOpenError,
  TimeoutError,
  AbortError,

  // Utilities
  isRetryableError,
  isRetryableHttpStatus,
  isNetworkError,
  sleep,
  withTimeout,
};
