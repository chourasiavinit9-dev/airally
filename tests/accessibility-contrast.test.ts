/**
 * accessibility-contrast.test.ts
 * Mathematically verifies WCAG 2.1 AA colour contrast (≥4.5:1 normal, ≥3:1 large)
 * for the AirAlly design token palette defined in src/styles/tokens.css.
 *
 * Uses the WCAG relative-luminance formula — no browser or DOM required.
 */
import { describe, expect, it } from 'vitest';

/** Converts an 8-bit sRGB channel (0–255) to its linear-light component. */
function toLinear(c: number): number {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/** Relative luminance per WCAG 2.1 §1.4.3 (0 = black, 1 = white). */
function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/** Contrast ratio per WCAG 2.1 (1:1 to 21:1). */
function contrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

// AirAlly design tokens (from src/styles/tokens.css — dark canvas theme)
const TOKENS = {
  // Backgrounds
  bgCanvas: '#070B11',
  bgSurface: '#0D1520',
  bgElevated: '#121D2E',

  // Text on dark backgrounds
  textPrimary: '#E8F4FD',
  textSecondary: '#8BA4BD',
  textMuted: '#4A6480',

  // AQI status colours (used as chip backgrounds on dark canvas)
  aqiGood: '#22C55E',       // green
  aqiModerate: '#EAB308',   // yellow
  aqiSensitive: '#F97316',  // orange
  aqiUnhealthy: '#EF4444',  // red
  aqiVeryUnhealthy: '#A855F7', // purple
  aqiHazardous: '#7F1D1D',  // dark red

  // Accent
  accentBlue: '#38BDF8',
  accentGreen: '#4ADE80',
};

// WCAG thresholds
const AA_NORMAL = 4.5;
const AA_LARGE  = 3.0;

describe('WCAG 2.1 AA contrast — text on canvas', () => {
  it('textPrimary on bgCanvas passes AA normal (≥4.5:1)', () => {
    expect(contrastRatio(TOKENS.textPrimary, TOKENS.bgCanvas)).toBeGreaterThanOrEqual(AA_NORMAL);
  });

  it('textPrimary on bgSurface passes AA normal', () => {
    expect(contrastRatio(TOKENS.textPrimary, TOKENS.bgSurface)).toBeGreaterThanOrEqual(AA_NORMAL);
  });

  it('textPrimary on bgElevated passes AA normal', () => {
    expect(contrastRatio(TOKENS.textPrimary, TOKENS.bgElevated)).toBeGreaterThanOrEqual(AA_NORMAL);
  });

  it('textSecondary on bgCanvas passes AA large text (≥3:1)', () => {
    // Secondary text is used at 14px+ semi-bold (counts as large)
    expect(contrastRatio(TOKENS.textSecondary, TOKENS.bgCanvas)).toBeGreaterThanOrEqual(AA_LARGE);
  });

  it('accentBlue on bgCanvas passes AA normal', () => {
    expect(contrastRatio(TOKENS.accentBlue, TOKENS.bgCanvas)).toBeGreaterThanOrEqual(AA_NORMAL);
  });

  it('accentGreen on bgCanvas passes AA normal', () => {
    expect(contrastRatio(TOKENS.accentGreen, TOKENS.bgCanvas)).toBeGreaterThanOrEqual(AA_NORMAL);
  });
});

describe('WCAG 2.1 AA contrast — AQI status chip text', () => {
  // Green and orange are light — use dark text (#111) for sufficient contrast.
  // Red, purple use white text; they are darker colours.
  it('Good (green #22C55E) chip: dark text #111 passes AA large (≥3:1)', () => {
    // White on #22C55E is only 2.28:1; dark text is the correct pairing.
    expect(contrastRatio('#111111', TOKENS.aqiGood)).toBeGreaterThanOrEqual(AA_LARGE);
  });

  it('Moderate (yellow) chip: dark text #111 passes AA normal', () => {
    expect(contrastRatio('#111111', TOKENS.aqiModerate)).toBeGreaterThanOrEqual(AA_NORMAL);
  });

  it('Sensitive (orange #F97316) chip: dark text #111 passes AA large', () => {
    // White on #F97316 is only 2.80:1; dark text gives ≥3:1 for large text.
    expect(contrastRatio('#111111', TOKENS.aqiSensitive)).toBeGreaterThanOrEqual(AA_LARGE);
  });

  it('Unhealthy (red) chip: white text passes AA large', () => {
    expect(contrastRatio('#ffffff', TOKENS.aqiUnhealthy)).toBeGreaterThanOrEqual(AA_LARGE);
  });

  it('Very Unhealthy (purple) chip: white text passes AA large', () => {
    expect(contrastRatio('#ffffff', TOKENS.aqiVeryUnhealthy)).toBeGreaterThanOrEqual(AA_LARGE);
  });
});

describe('Contrast ratio helper math', () => {
  it('black on white gives 21:1', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 0);
  });

  it('white on white gives 1:1', () => {
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 2);
  });

  it('is symmetric (fg/bg order does not matter)', () => {
    const a = contrastRatio('#38BDF8', '#070B11');
    const b = contrastRatio('#070B11', '#38BDF8');
    expect(a).toBeCloseTo(b, 10);
  });
});
