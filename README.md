# @sarmkadan/smart-retry

Production retry with exponential backoff, jitter, circuit breaker, and abort signal support. Zero dependencies. Full TypeScript support.

## Install

```bash
npm install @sarmkadan/smart-retry
```

## Quick Start

```js
const { retry } = require('@sarmkadan/smart-retry');

// Retry up to 3 times with full-jitter exponential backoff
const data = await retry(() => fetch('https://api.example.com/users').then(r => r.json()), {
  retries: 3,
});
```

---

## Core API

### `retry(fn, options?)`

The fundamental building block. Calls `fn(attempt)` and retries on failure according to `options`.

```js
const { retry, MaxRetriesExceededError } = require('@sarmkadan/smart-retry');

try {
  const result = await retry(
    async (attempt) => {
      console.log(`Attempt ${attempt}`);
      const res = await fetch('https://api.example.com/data');
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
      return res.json();
    },
    {
      retries: 5,
      backoff: 'full-jitter',
      backoffOptions: { base: 200, cap: 8000 },
      onRetry: (error, attempt, delay) => {
        console.warn(`Retry #${attempt} in ${delay}ms — ${error.message}`);
      },
    }
  );
} catch (err) {
  if (err instanceof MaxRetriesExceededError) {
    console.error(`Gave up after ${err.attempts} attempts:`, err.cause.message);
  }
}
```

#### Options

| Option | Type | Default | Description |
|---|---|---|---|
| `retries` | `number` | `3` | Number of retry attempts after the first failure |
| `backoff` | `string \| function` | `'full-jitter'` | Backoff strategy (see below) |
| `backoffOptions` | `object` | `{}` | Options forwarded to the backoff strategy |
| `timeout` | `number \| null` | `null` | Per-attempt timeout in ms |
| `signal` | `AbortSignal \| null` | `null` | Cancel the entire sequence |
| `retryOn` | `string \| string[] \| function[]` | `null` | Restrict retries to specific error names/codes |
| `shouldRetry` | `(error, attempt) => bool` | `null` | Fine-grained retry predicate |
| `onRetry` | `(error, attempt, delay) => void` | `null` | Called before each retry sleep |
| `onSuccess` | `(result, attempt) => void` | `null` | Called on first success |
| `onFailure` | `(error, attempt) => void` | `null` | Called when retries are exhausted |

---

### `RetryClient`

Combines retry configuration with an optional circuit breaker. One client instance should be shared across all calls to the same upstream service so the circuit-breaker state is shared.

```js
const { RetryClient } = require('@sarmkadan/smart-retry');

const apiClient = new RetryClient({
  retries: 4,
  backoff: 'exponential',
  backoffOptions: { base: 150, cap: 10000 },
  timeout: 5000,
  circuitBreaker: {
    failureThreshold: 5,   // open after 5 consecutive failures
    successThreshold: 2,   // close after 2 consecutive successes in HALF_OPEN
    timeout: 30000,        // stay OPEN for 30 s before probing
    onStateChange(next, prev, stats) {
      console.log(`Circuit: ${prev} → ${next}`, stats);
    },
  },
});

// Later — all calls share circuit-breaker state
const user   = await apiClient.execute(() => getUser(42));
const orders = await apiClient.execute(() => getOrders(42));
```

---

### `createRetry(defaultOptions)`

Returns a pre-configured `retry` function. Useful for creating service-specific helpers.

```js
const { createRetry } = require('@sarmkadan/smart-retry');

const retryWithLogging = createRetry({
  retries: 3,
  backoff: 'equal-jitter',
  onRetry: (err, attempt, delay) => logger.warn({ err, attempt, delay }, 'retrying'),
  onFailure: (err, attempts) => logger.error({ err, attempts }, 'giving up'),
});

// Use it anywhere
const result = await retryWithLogging(() => callExternalService());
```

---

### `retryFetch(url, fetchOptions?, retryOptions?)`

Drop-in replacement for `fetch()` with built-in retry logic. Automatically retries on network errors and retryable HTTP status codes (408, 429, 500, 502, 503, 504). Non-retryable 4xx responses are returned directly so you can inspect `response.status`.

```js
const { retryFetch } = require('@sarmkadan/smart-retry');

// Simple GET
const response = await retryFetch('https://api.example.com/products');
const data = await response.json();

// POST with body
const res = await retryFetch(
  'https://api.example.com/orders',
  {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ productId: 7, qty: 2 }),
  },
  {
    retries: 3,
    backoffOptions: { base: 500 },
  }
);
```

---

## Circuit Breaker

The `CircuitBreaker` can also be used standalone, independent of retry logic:

```js
const { CircuitBreaker, CircuitBreakerOpenError } = require('@sarmkadan/smart-retry');

const cb = new CircuitBreaker({
  failureThreshold: 3,
  timeout: 15000,
  isFailure: (error, result) => {
    // Treat HTTP 5xx as a failure even when the request itself didn't throw
    if (result && result.status >= 500) return true;
    return error != null;
  },
});

try {
  const result = await cb.execute(() => fetch('https://service.internal/ping'));
} catch (err) {
  if (err instanceof CircuitBreakerOpenError) {
    console.warn(`Circuit open, retries in ~${Math.ceil(err.timeRemaining / 1000)}s`);
  }
}

// Inspect state
console.log(cb.state);  // 'CLOSED' | 'OPEN' | 'HALF_OPEN'
console.log(cb.stats);
// {
//   totalRequests: 42,
//   totalSuccesses: 38,
//   totalFailures: 4,
//   consecutiveFailures: 1,
//   consecutiveSuccesses: 0,
//   lastStateChange: 1711234567890
// }
```

---

## Backoff Strategies

| Strategy | Description |
|---|---|
| `'full-jitter'` | `random(0, min(cap, base × 2ⁿ))` — best for high-concurrency thundering-herd prevention |
| `'equal-jitter'` | `v/2 + random(0, v/2)` — avoids very short retries while still spreading load |
| `'decorrelated-jitter'` | `random(base, prev × 3)` — lowest average completion time (AWS recommended) |
| `'exponential'` | `base × 2ⁿ` — predictable, no jitter |
| `'linear'` | `base × (n+1)` — gentle, constant growth |
| `'fixed'` | Always `base` ms |
| `'fibonacci'` | Fibonacci-scaled delays |

All accept `{ base, cap, multiplier }` via `backoffOptions`.

```js
// Custom function
await retry(fn, {
  backoff: (attempt) => Math.min(500 * attempt, 5000),
});

// Decorrelated jitter (lowest average wait for high concurrency)
await retry(fn, {
  backoff: 'decorrelated-jitter',
  backoffOptions: { base: 100, cap: 20000 },
});
```

---

## Abort Signal

Cancel an in-flight retry sequence at any point:

```js
const { retry } = require('@sarmkadan/smart-retry');

const controller = new AbortController();

// Cancel after 10 seconds
const timeout = setTimeout(() => controller.abort(), 10_000);

try {
  const result = await retry(() => longRunningCall(), {
    retries: 10,
    signal: controller.signal,
  });
  clearTimeout(timeout);
  return result;
} catch (err) {
  if (err.name === 'AbortError') {
    console.log('Cancelled by caller');
  }
}
```

---

## Per-attempt Timeout

Prevent any single attempt from hanging indefinitely:

```js
await retry(() => callSlowService(), {
  retries: 3,
  timeout: 3000,         // each attempt must complete within 3 s
  backoffOptions: { base: 500 },
});
```

---

## Custom Retry Conditions

```js
const { retry } = require('@sarmkadan/smart-retry');

// Only retry on specific error codes
await retry(() => queryDatabase(), {
  retryOn: ['ECONNRESET', 'ETIMEDOUT'],
});

// Only retry on network errors and 503
await retry(() => callApi(), {
  retryOn: [
    'NetworkError',
    (err) => err.status === 503,
  ],
});

// Full predicate control — async supported
await retry(() => callApi(), {
  shouldRetry: async (error, attempt) => {
    if (error.status === 429) {
      // Check Retry-After header logic
      return attempt < 3;
    }
    return error.name !== 'TypeError';
  },
});
```

---

## Errors

```js
const {
  MaxRetriesExceededError,
  CircuitBreakerOpenError,
  TimeoutError,
  AbortError,
} = require('@sarmkadan/smart-retry');

try {
  await retry(() => unstableCall(), { retries: 3 });
} catch (err) {
  if (err instanceof MaxRetriesExceededError) {
    // err.attempts — number of total attempts made
    // err.cause    — the last underlying error
    console.error(`Failed after ${err.attempts} attempts`, err.cause);

  } else if (err instanceof CircuitBreakerOpenError) {
    // err.state         — 'OPEN' or 'HALF_OPEN'
    // err.timeRemaining — approx ms until probe
    console.warn(`Circuit open, back-off ${err.timeRemaining}ms`);

  } else if (err instanceof TimeoutError) {
    console.error(`Timed out after ${err.timeout}ms`);

  } else if (err instanceof AbortError) {
    console.log('Request was cancelled');
  }
}
```

---

## TypeScript

Full types are included. No `@types/` package needed.

```ts
import {
  retry,
  RetryClient,
  CircuitBreaker,
  retryFetch,
  RetryOptions,
  CircuitBreakerOptions,
  MaxRetriesExceededError,
} from '@sarmkadan/smart-retry';

interface User { id: number; name: string; }

const options: RetryOptions = {
  retries: 4,
  backoff: 'full-jitter',
  timeout: 5000,
  onRetry: (err, attempt, delay) => console.warn(`Retry ${attempt} in ${delay}ms`),
};

const user = await retry<User>(
  () => fetch('/api/users/1').then(r => r.json()),
  options
);

// RetryClient with circuit breaker
const client = new RetryClient({
  retries: 3,
  circuitBreaker: { failureThreshold: 5, timeout: 30_000 } satisfies CircuitBreakerOptions,
});

const data = await client.execute<User[]>(() => fetchUsers());
```

---

## License

MIT © [Vladyslav Zaiets](https://sarmkadan.com)
