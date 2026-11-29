/**
 * Dependency-free multilingual TF-IDF retriever for AirAlly guidance and indoor air hacks.
 * Maps key Hindi/Bengali air-quality terms onto shared index tokens so retrieval works cleanly
 * across English, Hindi, and Bengali queries.
 */
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { loadHacksLibrary } from './data-tools.ts';
import type { HackEntry } from './types.ts';

export const GuidanceEntrySchema = z.object({
  id: z.string(),
  title: z.string(),
  summary: z.string(),
  topic: z.string(),
  source: z.string(),
  url: z.string(),
  verified: z.boolean(),
});

export type GuidanceEntry = z.infer<typeof GuidanceEntrySchema>;

const STOPWORDS = new Set([
  'the',
  'is',
  'in',
  'at',
  'of',
  'a',
  'an',
  'and',
  'or',
  'for',
  'to',
  'on',
  'with',
  'how',
  'what',
  'when',
  'why',
  'can',
  'should',
  'my',
  'our',
  'we',
  'i',
  'you',
  'your',
  'this',
  'that',
  'today',
  'are',
  'do',
  'does',
  'if',
  'be',
  'it',
  'by',
  'from',
  'as',
  'into',
  'than',
]);

// Cross-lingual bridges so Hindi / Bengali user questions match English guidance & hacks reliably
const CROSS_LINGUAL_TERMS: Array<[RegExp, string]> = [
  [/मास्क|एन95|এন৯৫|মাস্ক/g, 'mask n95 respirator'],
  [/खिड़की|खिड़कियाँ|दरवाज़ा|জানালা|দরজা/g, 'window door seal ventilation'],
  [/बच्चे|बच्चा|स्कूल|শিশু|বাচ্চা|স্কুল/g, 'child children school'],
  [/अस्थमा|सांस|दमा|অ্যাজমা|হাঁপানি|শ্বাস/g, 'asthma lung respiratory'],
  [/खाना|रसोई|चूल्हा|चुलहा|एलपीजी|রান্না|রান্নাঘর|উনুন/g, 'cooking kitchen stove lpg biomass'],
  [/अगरबत्ती|धूप|कॉइल|धूआँ|धुआँ|ধূপ|কয়েল|ধোঁয়া/g, 'incense coil smoke indoor combustion'],
  [/प्यूरीफायर|फ़िल्टर|फिल्टर|हेपा|পিউরিফায়ার|ফিল্টার/g, 'purifier filter hepa merv clean room'],
  [/बाहर|टहलने|सैर|व्यायाम|खेल|বাইরে|হাঁটা|খেলা/g, 'outdoor walk play exercise'],
  [/एक्यूआई|प्रदूषण|स्मॉग|पीएम|একিউআই|দূষণ|ধোঁয়াশা|বায়ু/g, 'aqi pm2.5 air pollution smog'],
  [/सीपीसीबी|भारत|भारतीय|ভারত|সিপিছিবি/g, 'cpcb india naqi'],
  [/डब्ल्यूएचओ|मानक|সীমা|মান/g, 'who guideline limit'],
  [/सीलन|फफूंद|नमी|ড্যাম্প|ছত্রাক|স্যাঁতসেঁতে/g, 'dampness mould humidity'],
  [/झाड़ू|पोछा|धूल|ঝাঁটা|মোছা|ধুলো/g, 'dust mop sweep cleaning'],
  [/यात्रा|सफर|बस|स्कूटर|বাড়ি|যাতায়াত|বাস|স্কুটার/g, 'commute transit bus car'],
];

/**
 * Tokenizes free text for TF-IDF retrieval.
 * - Lowercases and applies cross-lingual synonym expansion (EN/HI/BN air-quality terms).
 * - Normalises "pm 2.5" / "pm2.5" variants to `pm25`.
 * - Strips punctuation and removes stopwords; min token length 2.
 */
export function tokenizeForRetrieval(text: string): string[] {
  let enriched = text.toLowerCase();
  for (const [regex, mapped] of CROSS_LINGUAL_TERMS) {
    if (regex.test(enriched)) {
      enriched += ` ${mapped}`;
    }
  }
  const rawTokens = enriched
    .replace(/pm\s*2\.?5/g, 'pm25')
    .replace(/[^\u0900-\u097f\u0980-\u09ffa-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((tok) => tok.length >= 2 && !STOPWORDS.has(tok));

  return rawTokens;
}

export interface ScoredItem<T> {
  item: T;
  score: number;
}

/**
 * Pure dependency-free TF-IDF cosine-weighted matcher over arbitrary text documents.
 */
export function scoreTfIdf<T>(
  query: string,
  docs: Array<{ item: T; text: string }>,
  limit: number,
): Array<ScoredItem<T>> {
  const qTokens = tokenizeForRetrieval(query);
  if (qTokens.length === 0 || docs.length === 0) return [];

  const docTokenLists = docs.map((d) => tokenizeForRetrieval(d.text));
  const N = docs.length;
  const df = new Map<string, number>();

  for (const tokens of docTokenLists) {
    const uniq = new Set(tokens);
    for (const tok of uniq) {
      df.set(tok, (df.get(tok) ?? 0) + 1);
    }
  }

  const scored: Array<ScoredItem<T>> = [];
  const qSet = new Set(qTokens);

  for (let i = 0; i < docs.length; i++) {
    const tokens = docTokenLists[i];
    if (tokens.length === 0) continue;

    const tf = new Map<string, number>();
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);

    let score = 0;
    for (const qt of qSet) {
      const count = tf.get(qt) ?? 0;
      if (count > 0) {
        const idf = Math.log(1 + N / (1 + (df.get(qt) ?? 0)));
        score += (1 + Math.log(count)) * idf;
      } else {
        // Light prefix match for stems like cook/cooking, filter/filtration
        for (const [docTok, dCount] of tf.entries()) {
          if (
            docTok.length >= 4 &&
            qt.length >= 4 &&
            (docTok.startsWith(qt) || qt.startsWith(docTok))
          ) {
            const idf = Math.log(1 + N / (1 + (df.get(docTok) ?? 0)));
            score += 0.5 * (1 + Math.log(dCount)) * idf;
          }
        }
      }
    }

    if (score > 0) {
      scored.push({ item: docs[i].item, score: Math.round(score * 1000) / 1000 });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}

let cachedGuidanceEntries: GuidanceEntry[] | null = null;

/** Loads and validates `data/guidance.json` once; subsequent calls return the cached array. */
export function loadGuidanceEntries(): GuidanceEntry[] {
  if (cachedGuidanceEntries) return cachedGuidanceEntries;
  const fullPath = path.resolve(process.cwd(), 'data/guidance.json');
  const raw = JSON.parse(fs.readFileSync(fullPath, 'utf-8')) as { entries?: unknown[] };
  const list = Array.isArray(raw.entries) ? raw.entries : [];
  cachedGuidanceEntries = z.array(GuidanceEntrySchema).parse(list);
  return cachedGuidanceEntries;
}

/** Clears the in-memory guidance cache (intended for unit tests that reload fixtures). */
export function clearGuidanceCache(): void {
  cachedGuidanceEntries = null;
}

/**
 * Top-level retrieval entry point for the Ask assistant.
 * Runs TF-IDF over both `data/guidance.json` and `hacks.json`,
 * returning the top-K matches from each corpus for context injection.
 * @param query - Raw user question (EN/HI/BN supported).
 * @param options - `guidanceTopK` (default 3) and `hacksTopK` (default 2).
 */
export function retrieveContextMatches(
  query: string,
  options?: { guidanceTopK?: number; hacksTopK?: number },
): {
  guidance: Array<ScoredItem<GuidanceEntry>>;
  hacks: Array<ScoredItem<HackEntry>>;
} {
  const guidanceTopK = options?.guidanceTopK ?? 3;
  const hacksTopK = options?.hacksTopK ?? 2;

  const entries = loadGuidanceEntries();
  const hacks = loadHacksLibrary();

  const guidance = scoreTfIdf(
    query,
    entries.map((g) => ({
      item: g,
      text: `${g.title} ${g.topic} ${g.summary} ${g.source}`,
    })),
    guidanceTopK,
  );

  const hackMatches = scoreTfIdf(
    query,
    hacks.map((h) => ({
      item: h,
      text: `${h.title} ${h.steps.join(' ')} ${h.tags.join(' ')} ${h.evidence_note}`,
    })),
    hacksTopK,
  );

  return { guidance, hacks: hackMatches };
}
