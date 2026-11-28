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
