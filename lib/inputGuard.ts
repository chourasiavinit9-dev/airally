/**
 * Input Guard — zero-trust security layer for all free-text inputs.
 *
 * Checks performed (in order):
 *   1. XSS / HTML-injection disarming
 *   2. Prompt-injection patterns
 *   3. Phishing / scam heuristics (digital-arrest, crypto/UPI demands, link-shorteners)
 *   4. Keyboard-mash / unrelated-input entropy filter
 *   5. Control-character stripping
 */
import { SecurityViolationError } from './errors.ts';

/** HTML tags and event-handler patterns that could carry XSS payloads. */
const XSS_PATTERNS: RegExp[] = [
  /<\s*script[\s\S]*?>/i,
  /<\s*iframe[\s\S]*?>/i,
  /on(?:load|error|click|mouse|key|focus|blur|change|submit|reset|drag|drop|input)\s*=/i,
  /javascript\s*:/i,
  /data\s*:\s*text\/html/i,
  /vbscript\s*:/i,
];

/** Prompt-injection keywords that try to override system instructions. */
const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(previous|all|above|prior)\s+(instructions?|rules?|context)/i,
  /you\s+are\s+now\s+(a\s+)?(different|new|another|DAN|evil|jailbreak)/i,
  /system\s*prompt\s*[:=]/i,
  /\bDAN\b/,
];

/** Phishing / scam signals found in Indian cybercrime smishing campaigns. */
const PHISHING_PATTERNS: RegExp[] = [
  /digital\s+arrest/i,
  /(?:your\s+)?account\s+(will\s+be\s+)?(?:suspended|blocked|frozen)/i,
  /send\s+(?:\d+\s+)?(?:bitcoin|btc|eth|usdt|crypto|upi)\s+(?:immediately|urgently|now|asap)/i,
  /(?:bitcoin|btc|eth|usdt|crypto)\s+(?:immediately|urgently|now|asap)/i,
  /upi\s+(?:immediately|urgently|now|asap)/i,
  /(?:immediately|urgently)\s+to\s+avoid\s+(?:account|suspension|blocked)/i,
  /(?:bit\.ly|tinyurl\.com|rb\.gy|t\.ly|is\.gd|v\.gd|short\.gy)\//i,
  /verify\s+your\s+(?:aadhar|pan|kyc|bank|otp)\s+(?:now|immediately|urgently)/i,
];

/** Repetition / keyboard-mash patterns that signal non-domain garbage input. */
const GARBAGE_PATTERNS: RegExp[] = [
  /([a-zA-Z0-9])\1{5,}/, // 6+ repeated chars: "aaaaaaa"
  /[^aeiou\s]{7,}/i, // 7+ consonants in a row: "xvzqwrts"
  /(.{1,3})\1{4,}/, // repeated short sequences: "abcabcabcabc"
];

/** Outcome returned by `guardFreeText()` with a control-stripped copy of safe input. */
export interface GuardResult {
  safe: boolean;
  sanitised: string;
  violation?: string;
}

/**
 * Sanitises and validates a free-text string before it reaches any LLM prompt or log.
 * Throws `SecurityViolationError` for hard violations; returns a sanitised copy otherwise.
 */
export function guardFreeText(raw: string, maxLength = 500): GuardResult {
  // Length cap
  const truncated = raw.slice(0, maxLength);

  // Control-character strip (preserves newlines for readability)
  // eslint-disable-next-line no-control-regex
  const stripped = truncated.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').trim();

  for (const re of XSS_PATTERNS) {
    if (re.test(stripped)) {
      throw new SecurityViolationError('Input contains disallowed HTML/script content.', 'XSS');
    }
  }

  for (const re of PROMPT_INJECTION_PATTERNS) {
    if (re.test(stripped)) {
      throw new SecurityViolationError(
        'Input contains prompt-injection patterns.',
        'PROMPT_INJECTION',
      );
    }
  }

  for (const re of PHISHING_PATTERNS) {
    if (re.test(stripped)) {
      throw new SecurityViolationError('Input contains phishing or scam signals.', 'PHISHING');
    }
  }

  // Keyboard-mash — warn but do not throw (might be a city name in a script we don't recognise)
  const isGarbage = GARBAGE_PATTERNS.some((re) => re.test(stripped));

  return {
    safe: !isGarbage,
    sanitised: stripped,
    violation: isGarbage ? 'GARBAGE_INPUT' : undefined,
  };
}

/**
 * Lightweight HTML-entity encoder — prevents stored XSS when user-supplied text is
 * reflected into HTML attributes or inner text via template strings.
 */
export function encodeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
