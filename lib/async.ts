/**
 * Shared AbortController timeout + bounded retry execution wrapper for network & LLM calls.
 */

/**
 * Runs an abortable async `operation` with a per-attempt timeout and fixed retry backoff.
 * Clears pending timers on both resolution and failure to avoid handle leaks.
 */
export async function withTimeoutAndRetry<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  retries: number,
  retryDelayMs: number,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const result = await operation(controller.signal);
      clearTimeout(timer);
      return result;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (attempt < retries && retryDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Operation failed after retries');
}
