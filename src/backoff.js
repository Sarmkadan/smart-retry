// =============================================================================
// Author: Vladyslav Zaiets | https://sarmkadan.com
// CTO & Software Architect
// =============================================================================

'use strict';

const DEFAULTS = { base: 100, cap: 30000, multiplier: 2 };

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function rand(min, max) {
  return Math.random() * (max - min) + min;
}

// Pure exponential: base * multiplier^attempt  (no jitter)
function exponential(attempt, opts = {}) {
  const { base = DEFAULTS.base, cap = DEFAULTS.cap, multiplier = DEFAULTS.multiplier } = opts;
  return clamp(base * Math.pow(multiplier, attempt), 0, cap);
}

// Full jitter (AWS recommended for most use-cases): random(0, min(cap, base * 2^n))
// Spreads load across the entire range — best for high-concurrency scenarios.
function fullJitter(attempt, opts = {}) {
  const { base = DEFAULTS.base, cap = DEFAULTS.cap, multiplier = DEFAULTS.multiplier } = opts;
  const ceiling = clamp(base * Math.pow(multiplier, attempt), 0, cap);
  return rand(0, ceiling);
}

// Equal jitter: always keep half the base and jitter the rest.
// Slightly higher minimum delay than full jitter — avoids very short retries.
function equalJitter(attempt, opts = {}) {
  const { base = DEFAULTS.base, cap = DEFAULTS.cap, multiplier = DEFAULTS.multiplier } = opts;
  const ceiling = clamp(base * Math.pow(multiplier, attempt), 0, cap);
  const half = ceiling / 2;
  return half + rand(0, half);
}

// Decorrelated jitter: sleep = min(cap, random(base, prev * 3))
// Independently decorrelated — provably lowest average completion time.
// Requires external state (prevDelay); stateful version is in createBackoff.
function decorrelatedJitter(attempt, opts = {}, prevDelay) {
  const { base = DEFAULTS.base, cap = DEFAULTS.cap } = opts;
  const prev = prevDelay != null ? prevDelay : base;
  return clamp(rand(base, prev * 3), 0, cap);
}

// Linear: base * (attempt + 1)
function linear(attempt, opts = {}) {
  const { base = DEFAULTS.base, cap = DEFAULTS.cap } = opts;
  return clamp(base * (attempt + 1), 0, cap);
}

// Fixed: always the same delay regardless of attempt
function fixed(attempt, opts = {}) {
  const { base = DEFAULTS.base } = opts;
  return base;
}

// Fibonacci: delay grows as the Fibonacci sequence
function fibonacci(attempt, opts = {}) {
  const { base = DEFAULTS.base, cap = DEFAULTS.cap } = opts;
  let a = 0, b = 1;
  for (let i = 0; i < attempt; i++) {
    [a, b] = [b, a + b];
  }
  return clamp(base * Math.max(1, b), 0, cap);
}

const STRATEGY_MAP = {
  'exponential': exponential,
  'full-jitter': fullJitter,
  'equal-jitter': equalJitter,
  'decorrelated-jitter': decorrelatedJitter,
  'linear': linear,
  'fixed': fixed,
  'fibonacci': fibonacci,
};

// Returns a stateful (attempt) => delay function.
// Manages internal state for decorrelated jitter; all others are stateless.
function createBackoff(strategy, opts = {}) {
  if (strategy == null) strategy = 'full-jitter';

  if (typeof strategy === 'function') {
    return strategy;
  }

  if (typeof strategy !== 'string') {
    throw new TypeError(`backoff strategy must be a string or function, got ${typeof strategy}`);
  }

  const fn = STRATEGY_MAP[strategy];
  if (!fn) {
    throw new Error(
      `Unknown backoff strategy "${strategy}". Valid: ${Object.keys(STRATEGY_MAP).join(', ')}`
    );
  }

  if (strategy === 'decorrelated-jitter') {
    let prevDelay = opts.base != null ? opts.base : DEFAULTS.base;
    return (attempt) => {
      const delay = decorrelatedJitter(attempt, opts, prevDelay);
      prevDelay = delay;
      return delay;
    };
  }

  return (attempt) => fn(attempt, opts);
}

module.exports = {
  exponential,
  fullJitter,
  equalJitter,
  decorrelatedJitter,
  linear,
  fixed,
  fibonacci,
  createBackoff,
  DEFAULTS,
};
