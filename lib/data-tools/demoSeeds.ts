/**
 * Curated JSON data loaders (`data/hacks.json`, `data/demo/asansol-smog.json`,
 * `data/demo/community.json`) and household-profile affordability filtering.
 */
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { BUDGET_RANK, COST_ORDER } from '../constants.ts';
import {
  CommunityDemoDataSchema,
  DemoSmogSeedSchema,
  HackEntrySchema,
  type CommunityDemoData,
  type DemoSmogSeed,
  type HackEntry,
  type HouseholdProfile,
} from '../types.ts';

const ROOT_DIR = process.cwd();

function readJsonFile(relPath: string): unknown {
  const fullPath = path.resolve(ROOT_DIR, relPath);
  const raw = fs.readFileSync(fullPath, 'utf-8');
  return JSON.parse(raw);
}

let cachedHacks: HackEntry[] | null = null;

/** Loads and parses `data/hacks.json` once; subsequent calls return the cached array. */
export function loadHacksLibrary(): HackEntry[] {
  if (!cachedHacks) {
    const raw = readJsonFile('data/hacks.json');
    const parsed = z.array(HackEntrySchema).safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid hacks library JSON');
    }
    cachedHacks = parsed.data;
  }
  return cachedHacks;
}

let cachedDemoSeed: DemoSmogSeed | null = null;

/** Loads the Asansol severe-smog fixture from `data/demo/asansol-smog.json`; cached after first read. */
export function loadDemoSmogSeed(): DemoSmogSeed {
  if (!cachedDemoSeed) {
    const raw = readJsonFile('data/demo/asansol-smog.json');
    const parsed = DemoSmogSeedSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error('Invalid demo smog seed JSON');
    }
    cachedDemoSeed = parsed.data;
  }
  return cachedDemoSeed;
}

/** Loads the community ledger fixture from `data/demo/community.json` for demo/dev mode. */
export function loadCommunityDemo(): CommunityDemoData {
  const raw = readJsonFile('data/demo/community.json');
  const parsed = CommunityDemoDataSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error('Invalid community demo JSON');
  }
  return parsed.data;
}

/**
 * Returns hacks from `hacks.json` whose cost tier is within the household's budget
 * and that match its home structure and cooking fuel.
 * Results are sorted: free first, then low, then medium cost.
 */
export function getFilteredHacks(profile: HouseholdProfile): HackEntry[] {
  const all = loadHacksLibrary();
  const userBudget = BUDGET_RANK[profile.budgetTier];

  const matching = all.filter((hack) => {
    const fitsHome = hack.applicable_to.home_types.includes(profile.homeType);
    const fitsFuel = hack.applicable_to.fuels.includes(profile.cookingFuel);
    const fitsBudget = BUDGET_RANK[hack.applicable_to.min_budget] <= userBudget;
    return fitsHome && fitsFuel && fitsBudget;
  });

  // Always show Rs 0 (free) options first!
  return matching.sort((a, b) => COST_ORDER[a.cost_tier] - COST_ORDER[b.cost_tier]);
}
