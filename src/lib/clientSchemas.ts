/**
 * Permissive client-side validation schemas for `fetchValidatedJson`, `/api/plan`, and offline cache.
 * Keeps `lib/types.server.ts` Zod schemas out of the client bundle.
 */
import { z } from 'zod';
import { isRecord } from '../../lib/json.ts';
import type {
  AiStatusPayload,
  AirQualitySnapshot,
  CommunityDemoData,
  DailyPlanResponse,
  GeocodeResult,
  HackEntry,
  HouseholdProfile,
  OfflineGuidance,
  ReverseGeocodeResult,
} from '../../lib/types.client.ts';

export const isRec = isRecord;

const ok = (v: unknown, spec: string): v is Record<string, unknown> => {
  if (!isRec(v)) return false;
  for (const part of spec.split(',')) {
    const t = part[0];
    const val = v[part.slice(1)];
    if (
      (t === 's' && typeof val !== 'string') ||
      (t === 'n' && typeof val !== 'number') ||
      (t === 'a' && !Array.isArray(val)) ||
      (t === 'o' && !isRec(val)) ||
      (t === 'b' && typeof val !== 'boolean')
    ) {
      return false;
    }
  }
  return true;
};

const optStr = (v: unknown): boolean => v === undefined || typeof v === 'string';
const g = <T>(fn: (v: unknown) => boolean): z.ZodType<T> => z.custom<T>(fn);

export const isHouseholdProfile = (v: unknown): v is HouseholdProfile =>
  ok(v, 'scity,nlat,nlng,amembers') &&
  Array.isArray(v.members) &&
  v.members.length > 0 &&
  v.members.every(isRec);

export const isHackEntry = (v: unknown): v is HackEntry => ok(v, 'sid,stitle,scost_tier,asteps');

export const HouseholdProfileClientSchema = g<HouseholdProfile>(isHouseholdProfile);
export const HacksResponseClientSchema = g<{ hacks: HackEntry[] }>(
  (v) => isRec(v) && Array.isArray(v.hacks) && v.hacks.every(isHackEntry),
);
export const OfflineGuidanceClientSchema = g<OfflineGuidance>(
  (v) =>
    ok(v, 'sversion,sdisclaimer,sofflineNotice,aquickFiveMinuteActions,aemergencySigns') &&
    Array.isArray(v.emergencySigns) &&
    v.emergencySigns.every((x) => typeof x === 'string'),
);
export const CommunityDemoClientSchema = g<CommunityDemoData>((v) =>
  ok(v, 'sgroupName,apledges,aleaderboard,achallenges'),
);
export const AiStatusClientSchema = g<AiStatusPayload>(
  (v) =>
    ok(v, 'benabled,ofeatures') &&
    (v.provider === 'anthropic' || v.provider === 'gemini' || v.provider === 'none') &&
    ok(v.features, 'bplanExplainer,broomVision,bassistant'),
);
export const ReverseGeocodePartialClientSchema = g<
  Partial<Pick<ReverseGeocodeResult, 'city' | 'pincode'>>
>((v) => isRec(v) && optStr(v.city) && optStr(v.pincode));
export const GeocodeResponseClientSchema = g<{ results: GeocodeResult[] }>(
  (v) =>
    isRec(v) &&
    Array.isArray(v.results) &&
    v.results.every((r) => ok(r, 'sname,nlat,nlng') && optStr(r.admin1) && optStr(r.country)),
);
export const DemoFamilyClientSchema = g<{ profile: HouseholdProfile }>(
  (v) => isRec(v) && isHouseholdProfile(v.profile),
);
export const AirQualityClientSchema = g<AirQualitySnapshot>((v) =>
  ok(v, 'npm25,naqi,ahourly,obestWindow,oworstWindow'),
);
export const DailyPlanClientSchema = g<DailyPlanResponse>((v) =>
  ok(v, 'aactions,ostatus,oreceipt,ometa'),
);
