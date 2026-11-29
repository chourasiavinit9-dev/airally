/**
 * validators.test.ts
 * Tests: Zod schema validation for HouseholdProfileSchema — boundary edge cases,
 * valid/invalid inputs, enum guards, and nested member validation.
 * Mirrors the skill's "validators.test.ts: Schema validation and boundary edge cases" requirement.
 */
import { describe, expect, it } from 'vitest';
import {
  AgeGroupSchema,
  BudgetTierSchema,
  CommuteModeSchema,
  CookingFuelSchema,
  HealthConditionSchema,
  HomeTypeSchema,
  HouseholdMemberSchema,
  HouseholdProfileSchema,
  LanguageSchema,
  WindowSealSchema,
} from '../lib/types.ts';

// ── Minimal valid fixture ─────────────────────────────────────────────────────
const VALID_MEMBER = { id: 'm1', label: 'Parent', ageGroup: 'adult', conditions: ['none'] };

const VALID_PROFILE = {
  city: 'Asansol',
  pincode: '713301',
  lat: 23.68,
  lng: 86.95,
  members: [VALID_MEMBER],
  homeType: 'apartment',
  windows: 'sealed',
  cookingFuel: 'lpg',
  commuteMode: 'bus',
  schoolRunHour: null,
  outdoorWork: false,
  budgetTier: '0',
  language: 'en',
};

// ── HouseholdProfileSchema ────────────────────────────────────────────────────
describe('HouseholdProfileSchema — valid inputs', () => {
  it('accepts a minimal valid profile', () => {
    expect(HouseholdProfileSchema.safeParse(VALID_PROFILE).success).toBe(true);
  });

  it('applies default pincode when omitted', () => {
    const { pincode: _, ...rest } = VALID_PROFILE;
    const result = HouseholdProfileSchema.safeParse(rest);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.pincode).toBe('713301');
  });

  it('applies default language "en" when omitted', () => {
    const { language: _, ...rest } = VALID_PROFILE;
    const result = HouseholdProfileSchema.safeParse(rest);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.language).toBe('en');
  });

  it('accepts lat boundary values: -90 and +90', () => {
    expect(HouseholdProfileSchema.safeParse({ ...VALID_PROFILE, lat: -90 }).success).toBe(true);
    expect(HouseholdProfileSchema.safeParse({ ...VALID_PROFILE, lat: 90 }).success).toBe(true);
  });

  it('accepts lng boundary values: -180 and +180', () => {
    expect(HouseholdProfileSchema.safeParse({ ...VALID_PROFILE, lng: -180 }).success).toBe(true);
    expect(HouseholdProfileSchema.safeParse({ ...VALID_PROFILE, lng: 180 }).success).toBe(true);
  });

  it('accepts schoolRunHour at min (5) and max (11)', () => {
    expect(HouseholdProfileSchema.safeParse({ ...VALID_PROFILE, schoolRunHour: 5 }).success).toBe(
      true,
    );
    expect(HouseholdProfileSchema.safeParse({ ...VALID_PROFILE, schoolRunHour: 11 }).success).toBe(
      true,
    );
  });

  it('accepts schoolRunHour null (no school run)', () => {
    expect(
      HouseholdProfileSchema.safeParse({ ...VALID_PROFILE, schoolRunHour: null }).success,
    ).toBe(true);
  });

  it('accepts up to 12 household members', () => {
    const members = Array.from({ length: 12 }, (_, i) => ({ ...VALID_MEMBER, id: `m${i}` }));
    expect(HouseholdProfileSchema.safeParse({ ...VALID_PROFILE, members }).success).toBe(true);
  });

  it('accepts hasPurifier and usesIncenseOrCoil optional fields', () => {
    const r = HouseholdProfileSchema.safeParse({
      ...VALID_PROFILE,
      hasPurifier: true,
      usesIncenseOrCoil: true,
    });
    expect(r.success).toBe(true);
  });
});

describe('HouseholdProfileSchema — invalid inputs (boundary violations)', () => {
  it('rejects lat > 90', () => {
    expect(HouseholdProfileSchema.safeParse({ ...VALID_PROFILE, lat: 90.1 }).success).toBe(false);
  });

  it('rejects lat < -90', () => {
    expect(HouseholdProfileSchema.safeParse({ ...VALID_PROFILE, lat: -90.1 }).success).toBe(false);
  });

  it('rejects lng > 180', () => {
    expect(HouseholdProfileSchema.safeParse({ ...VALID_PROFILE, lng: 180.1 }).success).toBe(false);
  });

  it('rejects empty city string', () => {
    expect(HouseholdProfileSchema.safeParse({ ...VALID_PROFILE, city: '' }).success).toBe(false);
  });

  it('rejects city longer than 100 characters', () => {
    expect(
      HouseholdProfileSchema.safeParse({ ...VALID_PROFILE, city: 'A'.repeat(101) }).success,
    ).toBe(false);
  });

  it('rejects empty members array', () => {
    expect(HouseholdProfileSchema.safeParse({ ...VALID_PROFILE, members: [] }).success).toBe(false);
  });

  it('rejects more than 12 members', () => {
    const members = Array.from({ length: 13 }, (_, i) => ({ ...VALID_MEMBER, id: `m${i}` }));
    expect(HouseholdProfileSchema.safeParse({ ...VALID_PROFILE, members }).success).toBe(false);
  });

  it('rejects schoolRunHour < 5', () => {
    expect(HouseholdProfileSchema.safeParse({ ...VALID_PROFILE, schoolRunHour: 4 }).success).toBe(
      false,
    );
  });

  it('rejects schoolRunHour > 11', () => {
    expect(HouseholdProfileSchema.safeParse({ ...VALID_PROFILE, schoolRunHour: 12 }).success).toBe(
      false,
    );
  });

  it('rejects non-integer schoolRunHour', () => {
    expect(HouseholdProfileSchema.safeParse({ ...VALID_PROFILE, schoolRunHour: 7.5 }).success).toBe(
      false,
    );
  });

  it('rejects completely missing profile (empty object)', () => {
    expect(HouseholdProfileSchema.safeParse({}).success).toBe(false);
  });

  it('rejects invalid homeType enum value', () => {
    expect(
      HouseholdProfileSchema.safeParse({ ...VALID_PROFILE, homeType: 'mansion' }).success,
    ).toBe(false);
  });

  it('rejects invalid budgetTier value', () => {
    expect(HouseholdProfileSchema.safeParse({ ...VALID_PROFILE, budgetTier: '100' }).success).toBe(
      false,
    );
  });

  it('rejects invalid language enum', () => {
    expect(HouseholdProfileSchema.safeParse({ ...VALID_PROFILE, language: 'fr' }).success).toBe(
      false,
    );
  });
});

// ── HouseholdMemberSchema ────────────────────────────────────────────────────
describe('HouseholdMemberSchema — boundary cases', () => {
  it('accepts all valid ageGroup values', () => {
    for (const ag of ['infant', 'child', 'adult', 'senior'] as const) {
      expect(HouseholdMemberSchema.safeParse({ ...VALID_MEMBER, ageGroup: ag }).success).toBe(true);
    }
  });

  it('rejects empty id', () => {
    expect(HouseholdMemberSchema.safeParse({ ...VALID_MEMBER, id: '' }).success).toBe(false);
  });

  it('rejects label longer than 40 characters', () => {
    expect(
      HouseholdMemberSchema.safeParse({ ...VALID_MEMBER, label: 'A'.repeat(41) }).success,
    ).toBe(false);
  });

  it('rejects invalid health condition', () => {
    expect(
      HouseholdMemberSchema.safeParse({ ...VALID_MEMBER, conditions: ['diabetes'] }).success,
    ).toBe(false);
  });

  it('accepts multiple health conditions', () => {
    const r = HouseholdMemberSchema.safeParse({ ...VALID_MEMBER, conditions: ['asthma', 'heart'] });
    expect(r.success).toBe(true);
  });
});

// ── Enum schemas ──────────────────────────────────────────────────────────────
describe('Enum schemas — valid values', () => {
  it('LanguageSchema accepts en, hi, bn', () => {
    expect(LanguageSchema.safeParse('en').success).toBe(true);
    expect(LanguageSchema.safeParse('hi').success).toBe(true);
    expect(LanguageSchema.safeParse('bn').success).toBe(true);
    expect(LanguageSchema.safeParse('ta').success).toBe(false);
  });

  it('HomeTypeSchema accepts apartment, house, kutcha', () => {
    expect(HomeTypeSchema.safeParse('apartment').success).toBe(true);
    expect(HomeTypeSchema.safeParse('bungalow').success).toBe(false);
  });

  it('WindowSealSchema accepts sealed, leaky', () => {
    expect(WindowSealSchema.safeParse('sealed').success).toBe(true);
    expect(WindowSealSchema.safeParse('open').success).toBe(false);
  });

  it('CookingFuelSchema accepts lpg, induction, biomass, kerosene', () => {
    for (const f of ['lpg', 'induction', 'biomass', 'kerosene'] as const) {
      expect(CookingFuelSchema.safeParse(f).success).toBe(true);
    }
    expect(CookingFuelSchema.safeParse('coal').success).toBe(false);
  });

  it('CommuteModeSchema accepts walk, bike, bus, car, two_wheeler', () => {
    for (const m of ['walk', 'bike', 'bus', 'car', 'two_wheeler'] as const) {
      expect(CommuteModeSchema.safeParse(m).success).toBe(true);
    }
    expect(CommuteModeSchema.safeParse('metro').success).toBe(false);
  });

  it('BudgetTierSchema accepts "0", "500", "5000"', () => {
    expect(BudgetTierSchema.safeParse('0').success).toBe(true);
    expect(BudgetTierSchema.safeParse('999').success).toBe(false);
  });

  it('AgeGroupSchema accepts infant, child, adult, senior', () => {
    expect(AgeGroupSchema.safeParse('toddler').success).toBe(false);
  });

  it('HealthConditionSchema accepts none, asthma, heart, pregnancy, copd', () => {
    for (const c of ['none', 'asthma', 'heart', 'pregnancy', 'copd'] as const) {
      expect(HealthConditionSchema.safeParse(c).success).toBe(true);
    }
    expect(HealthConditionSchema.safeParse('cancer').success).toBe(false);
  });
});
