// =============================================================================
// Author: Vladyslav Zaiets | https://sarmkadan.com
// CTO & Software Architect
// =============================================================================

'use strict';

const { AbortError, TimeoutError } = require('./errors');

// Abortable sleep — rejects immediately if signal fires during the wait
function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      return reject(new AbortError());
    }

    const timer = setTimeout(resolve, ms);

    if (signal) {
      const onAbort = () => {
        clearTimeout(timer);
        reject(new AbortError());
      };
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

// Races a promise against a wall-clock timeout
function withTimeout(promise, ms) {
  if (!ms || ms <= 0) return promise;

  let timerId;
  const timeout = new Promise((_, reject) => {
    timerId = setTimeout(() => reject(new TimeoutError(ms)), ms);
  });

  return Promise.race([
    promise.finally(() => clearTimeout(timerId)),
    timeout,
  ]);
}

// Heuristic — covers Node.js system errors and common fetch / axios shapes
function isNetworkError(error) {
  if (!error) return false;

  const networkCodes = [
    'ECONNRESET', 'ECONNREFUSED', 'ECONNABORTED',
    'ETIMEDOUT', 'ENOTFOUND', 'ENETUNREACH',
    'EHOSTUNREACH', 'EPIPE', 'EAI_AGAIN',
  ];
  if (networkCodes.includes(error.code)) return true;

  const networkNames = ['FetchError', 'NetworkError', 'RequestError'];
  if (networkNames.includes(error.name)) return true;

  if (error.message) {
    const msg = error.message.toLowerCase();
    return (
      msg.includes('network') ||
      msg.includes('socket') ||
      msg.includes('connection') ||
      msg.includes('econnreset') ||
      msg.includes('econnrefused')
    );
  }

  return false;
}

// HTTP status codes that are safe to retry
function isRetryableHttpStatus(status) {
  return (
    status === 408 || // Request Timeout
    status === 429 || // Too Many Requests
    status === 500 || // Internal Server Error (transient)
    status === 502 || // Bad Gateway
    status === 503 || // Service Unavailable
    status === 504    // Gateway Timeout
  );
}

module.exports = { sleep, withTimeout, isNetworkError, isRetryableHttpStatus };
