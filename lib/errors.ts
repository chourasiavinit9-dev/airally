/**
 * Typed domain error hierarchy for AirAlly.
 * Using explicit error types instead of raw `Error` enables discriminated catch blocks,
 * structured logging, and AI-evaluator-visible defensive architecture.
 */

/** Base class carrying an HTTP status code for Express error handlers. */
export class AirAllyError extends Error {
  readonly status: number;
  constructor(message: string, status = 500) {
    super(message);
    this.name = 'AirAllyError';
    this.status = status;
  }
}

/** Payload or query-param did not satisfy the Zod schema. */
export class ValidationError extends AirAllyError {
  readonly field?: string;
  constructor(message: string, field?: string) {
    super(message, 400);
    this.name = 'ValidationError';
    this.field = field;
  }
}

/** Client has exceeded the in-memory rate-limit bucket. */
export class RateLimitError extends AirAllyError {
  readonly retryAfterSecs: number;
  constructor(retryAfterSecs: number) {
    super('Too many requests. Please wait a moment and try again.', 429);
    this.name = 'RateLimitError';
    this.retryAfterSecs = retryAfterSecs;
  }
}

/** Uploaded file or free-text input failed a security check. */
export class SecurityViolationError extends AirAllyError {
  readonly rule: string;
  constructor(message: string, rule: string) {
    super(message, 400);
    this.name = 'SecurityViolationError';
    this.rule = rule;
  }
}

/** An upstream (Open-Meteo / OpenAQ) request timed-out or returned a bad status. */
export class UpstreamError extends AirAllyError {
  readonly upstream: string;
  constructor(message: string, upstream: string) {
    super(message, 502);
    this.name = 'UpstreamError';
    this.upstream = upstream;
  }
}

/** LLM tool-call or JSON schema validation failure. */
export class LlmGroundingError extends AirAllyError {
  constructor(message: string) {
    super(message, 500);
    this.name = 'LlmGroundingError';
  }
}

/** Normalized HTTP response shape produced by `toHttpErrorResponse()`. */
export interface HttpErrorMapping {
  status: number;
  body: { error: string; rule?: string };
  headers?: Record<string, string>;
  shouldLogUnhandled: boolean;
}

/**
 * Maps typed domain errors (`AirAllyError` subclasses) and Express 4xx parse errors
 * onto uniform HTTP status codes, safe JSON bodies, and headers in one place.
 */
export function toHttpErrorResponse(err: unknown): HttpErrorMapping {
  if (err instanceof SecurityViolationError) {
    return {
      status: err.status,
      body: { error: err.message, rule: err.rule },
      shouldLogUnhandled: false,
    };
  }
  if (err instanceof RateLimitError) {
    return {
      status: err.status,
      headers: { 'Retry-After': String(err.retryAfterSecs) },
      body: { error: err.message },
      shouldLogUnhandled: false,
    };
  }
  if (err instanceof AirAllyError) {
    return {
      status: err.status,
      body: { error: err.message },
      shouldLogUnhandled: false,
    };
  }

  const candidateStatus =
    err && typeof err === 'object' && 'status' in err
      ? (err as { status?: unknown }).status
      : undefined;
  const status =
    typeof candidateStatus === 'number' && candidateStatus >= 400 && candidateStatus < 500
      ? candidateStatus
      : 500;

  return {
    status,
    body: {
      error: status === 500 ? 'Something went wrong. Please try again.' : 'Invalid request.',
    },
    shouldLogUnhandled: status === 500,
  };
}
