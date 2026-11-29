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

/** Re-exported record type guard for client validation callers. */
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

/** Structural runtime guard for persisted or server-loaded `HouseholdProfile` objects. */
export const isHouseholdProfile = (v: unknown): v is HouseholdProfile =>
  ok(v, 'scity,nlat,nlng,amembers') &&
  Array.isArray(v.members) &&
  v.members.length > 0 &&
  v.members.every(isRec);

/** Structural runtime guard for curated `HackEntry` rows. */
export const isHackEntry = (v: unknown): v is HackEntry => ok(v, 'sid,stitle,scost_tier,asteps');

/** Client schema validating stored or demo-loaded household profiles. */
export const HouseholdProfileClientSchema = g<HouseholdProfile>(isHouseholdProfile);
/** Permissive client schema for `GET /api/hacks` responses. */
export const HacksResponseClientSchema = g<{ hacks: HackEntry[] }>(
  (v) => isRec(v) && Array.isArray(v.hacks) && v.hacks.every(isHackEntry),
);
/** Permissive client schema for `GET /api/guidance` offline guidance packs. */
export const OfflineGuidanceClientSchema = g<OfflineGuidance>(
  (v) =>
    ok(v, 'sversion,sdisclaimer,sofflineNotice,aquickFiveMinuteActions,aemergencySigns') &&
    Array.isArray(v.emergencySigns) &&
    v.emergencySigns.every((x) => typeof x === 'string'),
);
/** Permissive client schema for `GET /api/community` responses. */
export const CommunityDemoClientSchema = g<CommunityDemoData>((v) =>
  ok(v, 'sgroupName,apledges,aleaderboard,achallenges'),
);
/** Permissive client schema for `GET /api/ai-status` feature readiness flags. */
export const AiStatusClientSchema = g<AiStatusPayload>(
  (v) =>
    ok(v, 'benabled,ofeatures') &&
    (v.provider === 'anthropic' || v.provider === 'gemini' || v.provider === 'none') &&
    ok(v.features, 'bplanExplainer,broomVision,bassistant'),
);
/** Permissive client schema for `GET /api/reverse-geocode` partial label payloads. */
export const ReverseGeocodePartialClientSchema = g<
  Partial<Pick<ReverseGeocodeResult, 'city' | 'pincode'>>
>((v) => isRec(v) && optStr(v.city) && optStr(v.pincode));
/** Permissive client schema for `GET /api/geocode` city search responses. */
export const GeocodeResponseClientSchema = g<{ results: GeocodeResult[] }>(
  (v) =>
    isRec(v) &&
    Array.isArray(v.results) &&
    v.results.every((r) => ok(r, 'sname,nlat,nlng') && optStr(r.admin1) && optStr(r.country)),
);
/** Permissive client schema for `GET /api/demo-family` responses. */
export const DemoFamilyClientSchema = g<{ profile: HouseholdProfile }>(
  (v) => isRec(v) && isHouseholdProfile(v.profile),
);
/** Permissive client schema for live/cached `AirQualitySnapshot` payloads. */
export const AirQualityClientSchema = g<AirQualitySnapshot>((v) =>
  ok(v, 'npm25,naqi,ahourly,obestWindow,oworstWindow'),
);
/** Permissive client schema for `POST /api/plan` `DailyPlanResponse` payloads. */
export const DailyPlanClientSchema = g<DailyPlanResponse>((v) =>
  ok(v, 'aactions,ostatus,oreceipt,ometa'),
);
