import React, { useMemo, useState } from 'react';
import { ChevronDown, Minus, Plus, Search } from 'lucide-react';
import type { CostTier, HackEntry, HouseholdProfile } from '../../lib/types.ts';
import type { I18nDict } from '../i18n/index.ts';
import { filterZeroCostHacks } from '../lib/noCostMode.ts';

interface HacksLibraryViewProps {
  hacks: HackEntry[];
  profile: HouseholdProfile;
  noCostOnly?: boolean;
  dict: I18nDict;
}

function isTierAffordable(tier: CostTier, budget: HouseholdProfile['budgetTier']): boolean {
  if (tier === 'free') return true;
  if (tier === 'low') return budget === '500' || budget === '5000';
  return budget === '5000';
}

export function HacksLibraryView({
  hacks,
  profile,
  noCostOnly = false,
  dict,
}: HacksLibraryViewProps) {
  const [costFilter, setCostFilter] = useState<'all' | 'free' | 'low' | 'medium' | 'match'>('all');
  const [query, setQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const costRank = { free: 0, low: 1, medium: 2 } as const;
    const budgetRank = { '0': 0, '500': 1, '5000': 2 } as const;
    const q = query.trim().toLowerCase();

    const baseList = noCostOnly ? filterZeroCostHacks(hacks) : hacks;

    const matched = baseList.filter((h) => {
      if (noCostOnly && h.cost_tier !== 'free') return false;
      if (costFilter === 'match') {
        const homeOk = h.applicable_to.home_types.includes(profile.homeType);
        const fuelOk = h.applicable_to.fuels.includes(profile.cookingFuel);
        const budgetOk = budgetRank[h.applicable_to.min_budget] <= budgetRank[profile.budgetTier];
        if (!homeOk || !fuelOk || !budgetOk) return false;
      } else if (!noCostOnly && costFilter !== 'all' && h.cost_tier !== costFilter) {
        return false;
      }

      if (!q) return true;
      return (
        h.title.toLowerCase().includes(q) ||
        h.evidence_note.toLowerCase().includes(q) ||
        h.tags.some((t) => t.toLowerCase().includes(q))
      );
    });

    return noCostOnly ? matched : matched.sort((a, b) => costRank[a.cost_tier] - costRank[b.cost_tier]);
  }, [hacks, costFilter, query, profile, noCostOnly]);

  const shouldSplitBudget = !noCostOnly && costFilter === 'all';
  const primaryHacks = shouldSplitBudget
    ? filtered.filter((h) => isTierAffordable(h.cost_tier, profile.budgetTier))
    : filtered;
  const laterHacks = shouldSplitBudget
    ? filtered.filter((h) => !isTierAffordable(h.cost_tier, profile.budgetTier))
    : [];

  const renderHackCard = (hack: HackEntry, index: number) => {
    const isOpen = expandedId === hack.id;
    const isFeaturedFree = index === 0 && hack.cost_tier === 'free';
    const costLabel =
      hack.cost_tier === 'free'
        ? dict.badges.free
        : hack.cost_tier === 'low'
          ? dict.badges.low
          : dict.badges.medium;

    return (
      <article
        key={hack.id}
        className={`${isFeaturedFree ? 'retro-card-lilac' : 'retro-card'} p-5 flex flex-col justify-between`}
      >
        <div>
          <div
            className={`flex items-center justify-between gap-2 text-xs pb-3 mb-3 border-b-[1.5px] ${
              isFeaturedFree ? 'border-[#111111]' : 'border-[var(--retro-border)]'
            }`}
          >
            <span className="font-extrabold uppercase tracking-wide">
              {costLabel}
            </span>
            <span className="retro-highlight-bar text-[11px] text-right">
              {hack.pm25_reduction_range}
            </span>
          </div>

          <h2 className="text-lg font-extrabold leading-snug">
            {hack.title}
          </h2>

          <p
            className={`text-xs mt-2 leading-relaxed ${
              isFeaturedFree ? 'text-[#111111]/90 font-medium' : 'text-[var(--retro-ink-soft)]'
            }`}
          >
            {hack.evidence_note}
          </p>
        </div>

        <div className="mt-4 pt-3">
          <button
            type="button"
            onClick={() => setExpandedId(isOpen ? null : hack.id)}
            aria-expanded={isOpen}
            className={`retro-btn w-full justify-between text-xs ${
              isOpen ? 'retro-btn-obsidian' : isFeaturedFree ? '' : 'retro-btn-lilac'
            }`}
          >
            <span>{isOpen ? 'Hide steps' : `View ${hack.steps.length} practical steps`}</span>
            <span className="retro-btn-circle">
              {isOpen ? <Minus className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            </span>
          </button>

          {isOpen && (
            <ol
              className={`mt-3 rounded-xl border-[1.5px] border-[#111111] divide-y divide-dashed ${
                isFeaturedFree
                  ? 'bg-white text-[#111111] divide-[#111111]/30'
                  : 'bg-[var(--retro-card-alt)] text-[var(--retro-ink)] divide-[var(--retro-rule)]'
              }`}
            >
              {hack.steps.map((step, i) => (
                <li key={i} className="p-3 flex items-start gap-3 text-xs leading-relaxed">
                  <span className="retro-step-num text-base shrink-0 pt-0.5">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="retro-editorial-scope space-y-6">
      <div className="retro-card p-5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b-[1.5px] border-[var(--retro-border)]">
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[var(--retro-ink)]">
            Indoor Air Hacks &amp; Swaps
          </h1>
          <span className="retro-highlight-bar text-xs">
            AirAlly › {hacks.length} Evidence-Checked Interventions
          </span>
        </div>
        <p className="text-xs sm:text-sm text-[var(--retro-ink-soft)]">
          Always sorted Free (₹0) first. Options above your household budget collapse cleanly under &ldquo;{dict.badges.laterWhenYouCan}&rdquo;.
        </p>
      </div>

      <section className="retro-card p-4 sm:p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter hacks by cost">
            {(noCostOnly
              ? ([
                  { id: 'all', label: `₹0 Free Only (${filtered.length})` },
                  { id: 'match', label: 'Matches My Home (₹0)' },
                ] as const)
              : ([
                  { id: 'all', label: `All (${hacks.length})` },
                  { id: 'free', label: dict.badges.free },
                  { id: 'low', label: dict.badges.low },
                  { id: 'medium', label: dict.badges.medium },
                  { id: 'match', label: 'Matches My Home' },
                ] as const)
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={costFilter === tab.id}
                onClick={() => setCostFilter(tab.id)}
                className={`retro-btn text-xs whitespace-nowrap ${
                  costFilter === tab.id ? 'retro-btn-lilac' : ''
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-[var(--retro-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search N95, plants, box fan, LPG…"
              aria-label="Search indoor air hacks"
              className="w-full min-h-[44px] pl-10 pr-3 text-sm focus:outline-none"
            />
          </div>
        </div>
      </section>

      {filtered.length === 0 ? (
        <div className="p-8 retro-sticky-note text-center text-sm font-bold">
          No hacks match your current search. Clear the filter to browse all {hacks.length} options.
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {primaryHacks.map((hack, idx) => renderHackCard(hack, idx))}
          </div>

          {laterHacks.length > 0 && (
            <details className="retro-card p-5">
              <summary className="min-h-[44px] flex items-center justify-between text-base font-extrabold text-[var(--retro-ink)] cursor-pointer list-none retro-display">
                <span>
                  {dict.badges.laterWhenYouCan} ({laterHacks.length})
                </span>
                <ChevronDown className="w-5 h-5" />
              </summary>
              <p className="text-xs text-[var(--retro-ink-soft)] mt-1 mb-4">
                {dict.plan.laterSubnote}
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {laterHacks.map((hack, idx) => renderHackCard(hack, idx + 1))}
              </div>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
