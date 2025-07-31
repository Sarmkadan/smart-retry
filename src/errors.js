// =============================================================================
// Author: Vladyslav Zaiets | https://sarmkadan.com
// CTO & Software Architect
// =============================================================================

'use strict';

class RetryError extends Error {
  constructor(message, cause, attempts) {
    super(message);
    this.name = 'RetryError';
    this.cause = cause;
    this.attempts = attempts;
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, RetryError);
    }
  }
}

class MaxRetriesExceededError extends RetryError {
  constructor(cause, attempts) {
    super(
      `Operation failed after ${attempts} attempt${attempts === 1 ? '' : 's'}: ${cause ? cause.message : 'unknown error'}`,
      cause,
      attempts
    );
    this.name = 'MaxRetriesExceededError';
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, MaxRetriesExceededError);
    }
  }
}

class CircuitBreakerOpenError extends Error {
  constructor(state, timeRemaining) {
    const msg = timeRemaining != null
      ? `Circuit breaker is ${state} (resets in ~${Math.ceil(timeRemaining / 1000)}s)`
      : `Circuit breaker is ${state}`;
    super(msg);
    this.name = 'CircuitBreakerOpenError';
    this.state = state;
    this.timeRemaining = timeRemaining != null ? timeRemaining : null;
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, CircuitBreakerOpenError);
    }
  }
}

class TimeoutError extends Error {
  constructor(ms) {
    super(`Operation timed out after ${ms}ms`);
    this.name = 'TimeoutError';
    this.timeout = ms;
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, TimeoutError);
    }
  }
}

class AbortError extends Error {
  constructor(message) {
    super(message || 'Operation aborted');
    this.name = 'AbortError';
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, AbortError);
    }
  }
}

module.exports = {
  RetryError,
  MaxRetriesExceededError,
  CircuitBreakerOpenError,
  TimeoutError,
  AbortError,
};
