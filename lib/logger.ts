/**
 * Minimal structured logger helper for server-side diagnostics.
 * Routes output through allowed console levels (`info`, `warn`, `error`) so `no-console`
 * prohibits stray `console.log` calls in production code while preserving exact log formatting.
 */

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
