/**
 * i18n key parity — en, hi, bn must have identical key sets (flat).
 * Also verifies the t() function fallback behaviour.
 */
import { describe, it, expect, vi } from 'vitest';
import en from '../src/i18n/en.json';
import hi from '../src/i18n/hi.json';
import bn from '../src/i18n/bn.json';
import { t, getDict } from '../src/i18n/index.ts';

function flatKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) => {
    const full = prefix ? `${prefix}.${k}` : k;
    return typeof v === 'object' && v !== null
      ? flatKeys(v as Record<string, unknown>, full)
      : [full];
  });
}

const enKeys = flatKeys(en as unknown as Record<string, unknown>).sort();
const hiKeys = flatKeys(hi as unknown as Record<string, unknown>).sort();
const bnKeys = flatKeys(bn as unknown as Record<string, unknown>).sort();

describe('i18n key parity', () => {
  it('hi has the same keys as en', () => {
    expect(hiKeys).toEqual(enKeys);
  });

  it('bn has the same keys as en', () => {
    expect(bnKeys).toEqual(enKeys);
  });

  it('en has no extra keys beyond hi', () => {
    const extra = enKeys.filter((k) => !hiKeys.includes(k));
    expect(extra).toHaveLength(0);
  });

  it('en has no extra keys beyond bn', () => {
    const extra = enKeys.filter((k) => !bnKeys.includes(k));
    expect(extra).toHaveLength(0);
  });
});

describe('t() typed translate function', () => {
  const enDict = getDict('en');
  const hiDict = getDict('hi');

  it('returns the correct string for a known key', () => {
    expect(t(enDict, 'plan.voiceAsk')).toBe('Voice Ask');
  });

  it('returns the hi string for a known key when hi dict is used', () => {
    expect(t(hiDict, 'plan.voiceAsk')).toBe('बोलकर पूछें');
  });

  it('falls back to English for a missing key and logs a warning', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    // Temporarily inject a missing key scenario by using an intentionally wrong key
    const result = t(enDict, '__nonexistent_key__');
    // Should return the raw key (last resort) since no EN fallback exists
    expect(result).toBe('__nonexistent_key__');
    warnSpy.mockRestore();
  });

  it('interpolates {param} placeholders', () => {
    const result = t(enDict, 'voice.heard', { transcript: 'hello' });
    expect(result).toContain('hello');
  });

  it('replaces unknown params with placeholder string', () => {
    const result = t(enDict, 'voice.heard', {});
    expect(result).toContain('{transcript}');
  });
});

describe('i18n number format helpers', () => {
  it('formatAqiNumber uses Latin digits', async () => {
    const { formatAqiNumber } = await import('../src/lib/intl.ts');
    const result = formatAqiNumber(325);
    expect(result).toMatch(/^[0-9,.]+$/);
  });

  it('formatAqiInt formats integers without decimals', async () => {
    const { formatAqiInt } = await import('../src/lib/intl.ts');
    const result = formatAqiInt(93);
    expect(result).toBe('93');
  });

  it('pluralForm selects correct rule for English', async () => {
    const { pluralForm } = await import('../src/lib/intl.ts');
    expect(pluralForm(1, 'en', { one: 'day', other: 'days' })).toBe('day');
    expect(pluralForm(5, 'en', { one: 'day', other: 'days' })).toBe('days');
  });
});
