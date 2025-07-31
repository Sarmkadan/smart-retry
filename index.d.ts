// =============================================================================
// Author: Vladyslav Zaiets | https://sarmkadan.com
// CTO & Software Architect
// =============================================================================

// ── Backoff ──────────────────────────────────────────────────────────────────

export type BackoffStrategyName =
  | 'exponential'
  | 'full-jitter'
  | 'equal-jitter'
  | 'decorrelated-jitter'
  | 'linear'
  | 'fixed'
  | 'fibonacci';

export type BackoffFn = (attempt: number) => number;

export type BackoffStrategy = BackoffStrategyName | BackoffFn;

export interface BackoffOptions {
  /** Base delay in ms (default: 100) */
  base?: number;
  /** Maximum delay cap in ms (default: 30000) */
  cap?: number;
  /** Multiplier for exponential strategies (default: 2) */
  multiplier?: number;
}

export declare const backoff: {
  exponential(attempt: number, options?: BackoffOptions): number;
  fullJitter(attempt: number, options?: BackoffOptions): number;
  equalJitter(attempt: number, options?: BackoffOptions): number;
  decorrelatedJitter(attempt: number, options?: BackoffOptions, prevDelay?: number): number;
  linear(attempt: number, options?: BackoffOptions): number;
  fixed(attempt: number, options?: BackoffOptions): number;
  fibonacci(attempt: number, options?: BackoffOptions): number;
};

export declare function createBackoff(strategy?: BackoffStrategy, options?: BackoffOptions): BackoffFn;

// ── Circuit Breaker ───────────────────────────────────────────────────────────

export type CircuitBreakerStateValue = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export declare const CircuitBreakerState: {
  readonly CLOSED: 'CLOSED';
  readonly OPEN: 'OPEN';
  readonly HALF_OPEN: 'HALF_OPEN';
};

export interface CircuitBreakerStats {
  totalRequests: number;
  totalSuccesses: number;
  totalFailures: number;
  consecutiveFailures: number;
  consecutiveSuccesses: number;
  lastStateChange: number | null;
}

export interface CircuitBreakerOptions {
  /** Consecutive failures before opening the circuit (default: 5) */
  failureThreshold?: number;
  /** Consecutive successes in HALF_OPEN before closing (default: 2) */
  successThreshold?: number;
  /** Milliseconds to stay OPEN before probing again (default: 60000) */
  timeout?: number;
  /** Return true to count a call as a failure (overrides default detection) */
  isFailure?: (error: Error | null, result: unknown) => boolean;
  /** Called whenever the circuit transitions between states */
  onStateChange?: (
    newState: CircuitBreakerStateValue,
    oldState: CircuitBreakerStateValue,
    stats: CircuitBreakerStats
  ) => void;
}

export declare class CircuitBreaker {
  constructor(options?: CircuitBreakerOptions);

  readonly state: CircuitBreakerStateValue;
  readonly stats: CircuitBreakerStats;

  isClosed(): boolean;
  isOpen(): boolean;
  isHalfOpen(): boolean;

  execute<T>(fn: () => Promise<T>): Promise<T>;

  /** Force the circuit into OPEN state */
  open(): void;
  /** Force the circuit back to CLOSED state */
  reset(): void;
}

// ── Errors ────────────────────────────────────────────────────────────────────

export declare class RetryError extends Error {
  name: 'RetryError';
  cause: Error;
  attempts: number;
}

export declare class MaxRetriesExceededError extends RetryError {
  name: 'MaxRetriesExceededError';
}

export declare class CircuitBreakerOpenError extends Error {
  name: 'CircuitBreakerOpenError';
  state: CircuitBreakerStateValue;
  /** Approximate ms remaining until the circuit transitions to HALF_OPEN */
  timeRemaining: number | null;
}

export declare class TimeoutError extends Error {
  name: 'TimeoutError';
  timeout: number;
}

export declare class AbortError extends Error {
  name: 'AbortError';
}

// ── Retry Options ─────────────────────────────────────────────────────────────

export type RetryCondition =
  | string
  | ((error: Error) => boolean);

export interface RetryOptions {
  /** Number of retry attempts after the first failure (default: 3) */
  retries?: number;
  /** Backoff strategy name or custom function (default: 'full-jitter') */
  backoff?: BackoffStrategy;
  /** Options forwarded to the backoff strategy */
  backoffOptions?: BackoffOptions;
  /** Per-attempt timeout in ms — null disables it (default: null) */
  timeout?: number | null;
  /** AbortSignal to cancel the entire retry sequence */
  signal?: AbortSignal | null;
  /**
   * Restrict retries to specific error names or codes.
   * If provided, only matching errors are retried; all others propagate.
   * Examples:
   *   retryOn: 'NetworkError'
   *   retryOn: ['ECONNRESET', 'ETIMEDOUT', (e) => e.status === 503]
   */
  retryOn?: RetryCondition | RetryCondition[];
  /**
   * Fine-grained control over whether to retry.
   * Return false (or a resolved false) to stop retrying and propagate the error.
   */
  shouldRetry?: (error: Error, attempt: number) => boolean | Promise<boolean>;
  /** Called before each retry sleep, with the error, next attempt number (1-based), and delay ms */
  onRetry?: (error: Error, attempt: number, delay: number) => void;
  /** Called on success with the result and the 1-based attempt that succeeded */
  onSuccess?: (result: unknown, attempt: number) => void;
  /** Called when all retries are exhausted or a non-retryable error occurs */
  onFailure?: (error: Error, attempt: number) => void;
}

// ── Core API ──────────────────────────────────────────────────────────────────

/**
 * Retry `fn` up to `options.retries` times with configurable backoff.
 * `fn` receives the zero-based attempt index so it can adjust behaviour on retries.
 */
export declare function retry<T>(
  fn: (attempt: number) => Promise<T>,
  options?: RetryOptions
): Promise<T>;

/**
 * Pre-configure retry defaults and get back a bound `retry` function.
 */
export declare function createRetry(
  defaultOptions?: RetryOptions
): <T>(fn: (attempt: number) => Promise<T>, overrideOptions?: Partial<RetryOptions>) => Promise<T>;

/**
 * Combined retry + optional circuit-breaker client.
 * A single instance should be shared across calls to the same upstream service
 * so the circuit-breaker state is meaningful.
 */
export declare class RetryClient {
  constructor(options?: RetryOptions & { circuitBreaker?: CircuitBreakerOptions });

  readonly circuitBreaker: CircuitBreaker | null;

  execute<T>(
    fn: (attempt: number) => Promise<T>,
    overrideOptions?: Partial<RetryOptions>
  ): Promise<T>;
}

/**
 * Drop-in fetch() wrapper with built-in retry for network errors and
 * retryable HTTP status codes (408, 429, 500, 502, 503, 504).
 */
export declare function retryFetch(
  url: string | URL | Request,
  fetchOptions?: RequestInit,
  retryOptions?: RetryOptions
): Promise<Response>;

// ── Utilities ─────────────────────────────────────────────────────────────────

export declare function isRetryableError(error: Error): boolean;
export declare function isRetryableHttpStatus(status: number): boolean;
export declare function isNetworkError(error: Error): boolean;

/** Abortable sleep — resolves after `ms` milliseconds, rejects if signal fires */
export declare function sleep(ms: number, signal?: AbortSignal): Promise<void>;

/** Race a promise against a timeout; throws TimeoutError if the deadline elapses */
export declare function withTimeout<T>(promise: Promise<T>, ms?: number | null): Promise<T>;
