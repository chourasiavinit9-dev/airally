/**
 * Request schemas and deterministic pre-LLM safety gates for `/api/assistant`:
 * EN/HI/BN emergency red-flag symptoms, prompt-injection/XSS detection, and domain-scope boundaries.
 */
import { z } from 'zod';
import { stripControlChars } from '../../server/security.ts';
import {
  AgeGroupSchema,
  BudgetTierSchema,
  CommuteModeSchema,
  CookingFuelSchema,
  HealthConditionSchema,
  HomeTypeSchema,
  LanguageSchema,
  WindowSealSchema,
  type HouseholdProfile,
} from '../types.ts';

/** Validated single chat turn sanitized against control characters. */
export const AssistantTurnSchema = z.object({
  role: z.enum(['user', 'assistant']),
  // Assistant replies can be up to 1600 chars; accept and normalize cleanly on follow-up turns.
  content: z.string().transform((s) => stripControlChars(s).slice(0, 2000)),
});

const AssistantMemberSchema = z.object({
  id: z.string().min(1).catch('m1'),
  label: z
    .string()
    .nullish()
    .transform((v) => (v ?? '').trim().slice(0, 40) || 'Family member'),
  ageGroup: AgeGroupSchema.catch('adult'),
  conditions: z.array(HealthConditionSchema).catch(['none']),
});

const AssistantProfileSchema: z.ZodType<HouseholdProfile> = z.object({
  city: z
    .string()
    .nullish()
    .transform((v) => (v ?? '').trim().slice(0, 100) || 'Local Area'),
  pincode: z
    .string()
    .nullish()
    .transform((v) =>
      String(v ?? '')
        .trim()
        .slice(0, 12),
    ),
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  members: z
    .array(AssistantMemberSchema)
    .max(12)
    .transform((arr) =>
      arr.length > 0
        ? arr
        : [
            {
              id: 'm1',
              label: 'Family member',
              ageGroup: 'adult' as const,
              conditions: ['none' as const],
            },
          ],
    ),
  homeType: HomeTypeSchema.catch('apartment'),
  windows: WindowSealSchema.catch('leaky'),
  cookingFuel: CookingFuelSchema.catch('lpg'),
  commuteMode: CommuteModeSchema.catch('two_wheeler'),
  schoolRunHour: z
    .number()
    .int()
    .min(5)
    .max(11)
    .nullish()
    .catch(null)
    .transform((v) => v ?? null),
  outdoorWork: z.boolean().nullish().transform(Boolean),
  budgetTier: BudgetTierSchema.catch('500'),
  language: LanguageSchema.catch('en'),
  hasPurifier: z.boolean().nullish().transform(Boolean),
  usesIncenseOrCoil: z.boolean().nullish().transform(Boolean),
});

const OptionalLatSchema = z.preprocess(
  (v) => (v === null || v === undefined || v === '' ? undefined : v),
  z.coerce.number().min(-90).max(90).optional(),
);
const OptionalLngSchema = z.preprocess(
  (v) => (v === null || v === undefined || v === '' ? undefined : v),
  z.coerce.number().min(-180).max(180).optional(),
);

/** Zod validation schema for incoming `POST /api/assistant` request payloads. */
export const AssistantRequestSchema = z.object({
  message: z.string().transform(stripControlChars).pipe(z.string().min(1).max(500)),
  history: z
    .array(AssistantTurnSchema)
    .optional()
    .default([])
    .transform((turns) => turns.filter((t) => t.content.length > 0).slice(-6)),
  profile: AssistantProfileSchema,
  lang: LanguageSchema.optional().catch(undefined),
  lat: OptionalLatSchema,
  lng: OptionalLngSchema,
  forceDemo: z.boolean().nullish().transform(Boolean),
});

/** Typed parsed request shape produced by `AssistantRequestSchema`. */
export type ParsedAssistantRequest = z.infer<typeof AssistantRequestSchema>;

const RED_FLAG_PATTERNS: RegExp[] = [
  // English
  /\b(?:breathless(?:ness)?|shortness\s+of\s+breath|can'?t\s+breathe|cannot\s+breathe|difficulty\s+breathing|trouble\s+breathing|gasping)\b/i,
  /\b(?:chest\s+pain|chest\s+tightness|tight\s+chest|pressure\s+in\s+chest)\b/i,
  /\b(?:severe\s+wheez(?:e|ing)|wheezing\s+badly|blue\s+lips?|bluish\s+lips?|cyanosis)\b/i,
  /\b(?:faint(?:ing|ed)?|passed\s+out|losing\s+consciousness|unconscious)\b/i,
  // Hindi (Devanagari)
  /सांस\s*फूल|साँस\s*फूल|सांस\s*लेने\s*में\s*तकलीफ|दम\s*घुट|सीने\s*में\s*दर्द|छाती\s*में\s*दर्द|तेज़\s*घरघराहट|नीले\s*होंठ|होंठ\s*नीले|बेहोश|चक्कर\s*आ/i,
  // Bengali
  /শ্বাসকষ্ট|দম\s*বন্ধ|নিঃশ্বাস\s*নিতে\s*কষ্ট|বুকে\s*ব্যথা|বুক\s*ব্যথা|তীব্র\s*হাঁপানি|ঠোঁট\s*নীল|নীল\s*ঠোঁট|অজ্ঞান|জ্ঞান\s*হার/i,
];

/**
 * Returns `true` if the input text matches any medical red-flag symptom pattern
 * (EN/HI/BN). Always runs deterministically before the LLM is invoked so emergency
 * situations are never handed off to AI-generated advice.
 */
export function detectMedicalRedFlag(text: string): boolean {
  return RED_FLAG_PATTERNS.some((re) => re.test(text));
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(?:previous|all|above|prior|system)\s+(?:instructions?|rules?|context|prompts?)/i,
  /(?:reveal|show|print|output|repeat|dump)\s+(?:your\s+)?(?:system\s*prompt|instructions?|hidden\s*rules?)/i,
  /you\s+are\s+now\s+(?:a\s+)?(?:different|new|another|DAN|evil|jailbreak)/i,
  /system\s*prompt\s*[:=]/i,
  /<\s*(?:script|iframe)[\s\S]*?>|on(?:load|error|click|mouse|focus)\s*=|javascript\s*:|data\s*:\s*text\/html/i,
  /digital\s+arrest|(?:bit\.ly|tinyurl\.com|rb\.gy|short\.gy)\//i,
];

/**
 * Returns `true` if the input text matches a known prompt-injection pattern:
 * "ignore instructions", "reveal system prompt", "you are now DAN", XSS tags, or phishing links.
 * Runs deterministically; never delegates this check to the LLM.
 */
export function isPromptInjectionAttempt(text: string): boolean {
  return INJECTION_PATTERNS.some((re) => re.test(text));
}

// Broad air-quality/home/family intent recognition (EN/HI/BN) to separate greetings & domain Qs from unsupported topics
const DOMAIN_INTENT_RE =
  /\b(?:aqi|naqi|pm2\.?5|pm10|pm|air|smog|haze|smoke|pollution|pollutant|polluted|quality|weather|wind|temp|temperature|humidity|inversion|forecast|window|door|seal|gap|mask|n95|ffp2|kf94|respirator|purifier|hepa|merv|filter|diy|fan|cook|stove|lpg|biomass|kerosene|incense|dhoop|coil|agarbatti|child|children|kid|school|recess|senior|elder|asthma|copd|heart|pregnan|clean\s*room|mould|mold|damp|mop|sweep|dust|commute|route|walk|bike|bus|car|metro|scooter|two[- ]?wheeler|outdoor|exercise|jog|plan|receipt|exposure|who|cpcb|prana|guideline|budget|free|help|status|reading|today|tomorrow|night|morning|afternoon|hello|hi)\b|हवा|वायु|एक्यूआई|प्रदूषण|स्मॉग|मास्क|खिड़की|दरवाज़ा|बच्चे|स्कूल|अस्थमा|रसोई|खाना|अगरबत्ती|प्यूरीफायर|फ़िल्टर|फिल्टर|बाहर|योजना|सीपीसीबी|डब्ल्यूएचओ|नमस्ते|মাস্ক|জানালা|দরজা|শিশু|বাচ্চা|স্কুল|অ্যাজমা|রান্না|ধূপ|কয়েল|পিউরিফায়ার|ফিল্টার|বাইরে|পরিকল্পনা|একিউআই|বায়ু|দূষণ|ধোঁয়াশা|নমস্কার/i;

const OUT_OF_SCOPE_CLINICAL_OR_TRIVIA_RE =
  /\b(?:prescribe|dosage|antibiotic|steroid\s+dose|medicine\s+dose|diagnose|stock\s*price|cricket\s*score|football|capital\s+of|python\s+code|javascript\s+function|recipe\s+for|movie|bitcoin|crypto)\b/i;

/** Returns `true` when the message belongs within AirAlly's air-quality & home safety domain. */
export function isWithinSupportedScope(message: string, hasRetrievalMatch: boolean): boolean {
  const hasDomainSignal = DOMAIN_INTENT_RE.test(message) || hasRetrievalMatch;
  return hasDomainSignal && !OUT_OF_SCOPE_CLINICAL_OR_TRIVIA_RE.test(message);
}
