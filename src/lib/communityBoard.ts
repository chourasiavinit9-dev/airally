/**
 * Community action board aggregation and privacy threshold enforcement (`k >= 5` households).
 */
/** Publicly safe neighbourhood bucket count input (never contains PII or street addresses). */
export interface NeighbourhoodGoalBucket {
  id: string;
  bucketLabel: string; // e.g., "PIN 713301 · North Sector" (no precise address or personal names)
  goalTitle: string;
  contributingHouseholds: number;
  targetHouseholds: number;
  aggregateActionsCompleted: number;
}

/** Aggregated neighbourhood bucket output with suppression metadata when `< minThreshold`. */
export interface PrivacyFilteredBucket {
  id: string;
  bucketLabel: string;
  goalTitle: string;
  isSuppressed: boolean;
  minThreshold: number;
  displayCountText: string;
  displayProgressPct: number | null;
  displayActionsText: string;
}

/** Minimum participating households required before showing aggregate community metrics. */
export const MIN_PRIVACY_HOUSEHOLDS = 5;

/** Curated demo neighbourhood buckets covering Pin 713301 (including one <5 suppressed group). */
export const SEEDED_NEIGHBOURHOOD_BUCKETS: NeighbourhoodGoalBucket[] = [
  {
    id: 'bucket-713301-north',
    bucketLabel: 'PIN 713301 · North Neighbourhood',
    goalTitle: 'Zero open waste burning & sealed-window evenings',
    contributingHouseholds: 19,
    targetHouseholds: 40,
    aggregateActionsCompleted: 142,
  },
  {
    id: 'bucket-713301-school',
    bucketLabel: 'PIN 713301 · School Corridor',
    goalTitle: 'No-idle school drop-off & carpool sharing',
    contributingHouseholds: 11,
    targetHouseholds: 25,
    aggregateActionsCompleted: 78,
  },
  {
    id: 'bucket-713301-east',
    bucketLabel: 'PIN 713301 · East Block (New)',
    goalTitle: 'Clean-cooking exhaust & no-incense nights',
    contributingHouseholds: 3, // Intentionally below threshold (< 5) to demonstrate privacy suppression
    targetHouseholds: 20,
    aggregateActionsCompleted: 12,
  },
];

/**
 * Enforce strict k-anonymity privacy threshold (>= 5 households) on neighbourhood buckets.
 * Never exposes exact location, personal names, health conditions, or counts when households < minThreshold.
 */
export function filterPrivacySafeBuckets(
  buckets: NeighbourhoodGoalBucket[],
  optedInBucketId: string | null = null,
  minThreshold = MIN_PRIVACY_HOUSEHOLDS,
): PrivacyFilteredBucket[] {
  return buckets.map((bucket) => {
    const adjustedHouseholds =
      bucket.contributingHouseholds + (optedInBucketId === bucket.id ? 1 : 0);
    const adjustedActions =
      bucket.aggregateActionsCompleted + (optedInBucketId === bucket.id ? 2 : 0);
    const isSuppressed = adjustedHouseholds < minThreshold;

    if (isSuppressed) {
      return {
        id: bucket.id,
        bucketLabel: bucket.bucketLabel,
        goalTitle: bucket.goalTitle,
        isSuppressed: true,
        minThreshold,
        displayCountText: `Hidden until at least ${minThreshold} households opt in`,
        displayProgressPct: null,
        displayActionsText: '— (privacy threshold)',
      };
    }

    const pct = Math.min(
      100,
      Math.round((adjustedHouseholds / Math.max(1, bucket.targetHouseholds)) * 100),
    );
    return {
      id: bucket.id,
      bucketLabel: bucket.bucketLabel,
      goalTitle: bucket.goalTitle,
      isSuppressed: false,
      minThreshold,
      displayCountText: `${adjustedHouseholds} / ${bucket.targetHouseholds} households`,
      displayProgressPct: pct,
      displayActionsText: `${adjustedActions} aggregate actions`,
    };
  });
}
