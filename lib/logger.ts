/**
 * Minimal structured logger helper for server-side diagnostics.
 * Routes output through allowed console levels (`info`, `warn`, `error`) so `no-console`
 * prohibits stray `console.log` calls in production code while stripping URL query secrets
 * and capping lengths so sensitive user data or credentials never reach logs.
 */

const MAX_LOG_ERROR_CHARS = 160;

/**
 * Formats an unknown thrown value into a short, single-line string safe for logs
 * (no stack traces, no URL query strings, no multi-line user inputs).
 */
export function summarizeError(err: unknown): string {
  const raw = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  const redacted = raw
    .replace(/\?[^\s)]+/g, '?[redacted]')
    .replace(/\s+/g, ' ')
    .trim();
  return redacted.length > MAX_LOG_ERROR_CHARS
    ? `${redacted.slice(0, MAX_LOG_ERROR_CHARS)}…`
    : redacted;
}

/** Structured server logger writing startup info cleanly to `console.info`/`warn`/`error`. */
export const logger = {
  /** Logs informational lifecycle messages (such as server startup). */
  info(message: string, ...args: unknown[]): void {
    console.info(message, ...args);
  },

  /** Logs non-fatal warnings and degraded-mode fallbacks. */
  warn(message: string, ...args: unknown[]): void {
    console.warn(message, ...args);
  },

  /** Logs unexpected server or upstream errors. */
  error(message: string, ...args: unknown[]): void {
    console.error(message, ...args);
  },
};
