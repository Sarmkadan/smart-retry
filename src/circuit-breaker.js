// =============================================================================
// Author: Vladyslav Zaiets | https://sarmkadan.com
// CTO & Software Architect
// =============================================================================

'use strict';

const { CircuitBreakerOpenError } = require('./errors');

const STATE = Object.freeze({
  CLOSED: 'CLOSED',
  OPEN: 'OPEN',
  HALF_OPEN: 'HALF_OPEN',
});

const DEFAULTS = {
  failureThreshold: 5,      // consecutive failures before opening
  successThreshold: 2,      // consecutive successes in HALF_OPEN before closing
  timeout: 60000,           // ms to stay OPEN before probing (HALF_OPEN)
  isFailure: null,          // (error, result) => bool — override failure detection
  onStateChange: null,      // (newState, oldState, stats) => void
};

class CircuitBreaker {
  constructor(options = {}) {
    this._opts = { ...DEFAULTS, ...options };
    this._state = STATE.CLOSED;
    this._failures = 0;
    this._successes = 0;
    this._openedAt = null;
    this._halfOpenProbes = 0;
    this._stats = {
      totalRequests: 0,
      totalSuccesses: 0,
      totalFailures: 0,
      consecutiveFailures: 0,
      consecutiveSuccesses: 0,
      lastStateChange: null,
    };
  }

  get state() { return this._state; }
  get stats() { return { ...this._stats }; }

  isClosed()   { return this._state === STATE.CLOSED; }
  isOpen()     { return this._state === STATE.OPEN; }
  isHalfOpen() { return this._state === STATE.HALF_OPEN; }

  // Manually force the circuit open (e.g., during deployments)
  open() {
    this._openedAt = Date.now();
    this._transition(STATE.OPEN);
  }

  // Manually reset the circuit to closed
  reset() {
    this._failures = 0;
    this._successes = 0;
    this._halfOpenProbes = 0;
    this._transition(STATE.CLOSED);
  }

  _transition(next) {
    const prev = this._state;
    if (prev === next) return;

    this._state = next;
    this._stats.lastStateChange = Date.now();

    if (next === STATE.HALF_OPEN) {
      this._halfOpenProbes = 0;
      this._successes = 0;
    }

    if (next === STATE.CLOSED) {
      this._failures = 0;
      this._successes = 0;
      this._halfOpenProbes = 0;
      this._openedAt = null;
      this._stats.consecutiveFailures = 0;
    }

    if (this._opts.onStateChange) {
      try { this._opts.onStateChange(next, prev, this.stats); } catch (_) {}
    }
  }

  _shouldAttempt() {
    if (this._state === STATE.CLOSED) return true;

    if (this._state === STATE.OPEN) {
      if (Date.now() - this._openedAt >= this._opts.timeout) {
        this._transition(STATE.HALF_OPEN);
        return true;
      }
      return false;
    }

    // HALF_OPEN: allow one probe request at a time
    return this._halfOpenProbes < 1;
  }

  _onSuccess() {
    this._stats.totalRequests++;
    this._stats.totalSuccesses++;
    this._stats.consecutiveSuccesses++;
    this._stats.consecutiveFailures = 0;

    if (this._state === STATE.HALF_OPEN) {
      this._successes++;
      this._halfOpenProbes = Math.max(0, this._halfOpenProbes - 1);
      if (this._successes >= this._opts.successThreshold) {
        this._transition(STATE.CLOSED);
      }
    }
  }

  _onFailure() {
    this._stats.totalRequests++;
    this._stats.totalFailures++;
    this._stats.consecutiveFailures++;
    this._stats.consecutiveSuccesses = 0;
    this._failures++;

    if (this._state === STATE.HALF_OPEN) {
      this._openedAt = Date.now();
      this._transition(STATE.OPEN);
      return;
    }

    if (this._state === STATE.CLOSED && this._failures >= this._opts.failureThreshold) {
      this._openedAt = Date.now();
      this._transition(STATE.OPEN);
    }
  }

  async execute(fn) {
    if (!this._shouldAttempt()) {
      const remaining = Math.max(0, this._opts.timeout - (Date.now() - this._openedAt));
      throw new CircuitBreakerOpenError(this._state, remaining);
    }

    if (this._state === STATE.HALF_OPEN) {
      this._halfOpenProbes++;
    }

    try {
      const result = await fn();

      const isFailure = this._opts.isFailure
        ? this._opts.isFailure(null, result)
        : false;

      if (isFailure) {
        this._onFailure();
      } else {
        this._onSuccess();
      }

      return result;
    } catch (error) {
      const isFailure = this._opts.isFailure
        ? this._opts.isFailure(error, null)
        : true;

      if (isFailure) {
        this._onFailure();
      } else {
        this._onSuccess();
      }

      throw error;
    }
  }
}

module.exports = { CircuitBreaker, STATE };
