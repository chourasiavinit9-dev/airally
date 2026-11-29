/**
 * Household Setup & Onboarding modal capturing city search/geolocation, household member age
 * and vulnerability profiles, housing/cooking setup, commute mode, budget tier, and language.
 */
import { useEffect, useState } from 'react';
import { Crosshair, MapPin, Plus, Search, Sparkles, Trash2, X } from 'lucide-react';
import { roundCoordinate } from '../../lib/constants.ts';
import type {
  GeocodeResult,
  HouseholdMember,
  HouseholdProfile,
  Language,
} from '../../lib/types.client.ts';
import type { I18nDict } from '../i18n/index.ts';
import { fetchValidatedJson } from '../lib/browserApis.ts';
import {
  DemoFamilyClientSchema,
  GeocodeResponseClientSchema,
  ReverseGeocodePartialClientSchema,
} from '../lib/clientSchemas.ts';

interface OnboardingModalProps {
  initialProfile: HouseholdProfile | null;
  dict: I18nDict;
  isModal: boolean;
  onSave: (profile: HouseholdProfile, forceDemo?: boolean) => void;
  onClose?: () => void;
}

const DEFAULT_PROFILE: HouseholdProfile = {
  city: 'Asansol, West Bengal',
  pincode: '713301',
  lat: 23.6889,
  lng: 86.9661,
  members: [
    { id: 'm1', label: 'Child', ageGroup: 'child', conditions: ['asthma'] },
    { id: 'm2', label: 'Parent', ageGroup: 'adult', conditions: ['none'] },
  ],
  homeType: 'apartment',
  windows: 'leaky',
  cookingFuel: 'lpg',
  commuteMode: 'two_wheeler',
  schoolRunHour: 7,
  outdoorWork: false,
  budgetTier: '500',
  language: 'en',
  hasPurifier: false,
  usesIncenseOrCoil: false,
};

/** Multi-step household onboarding and location/profile editor modal. */
export function OnboardingModal({
  initialProfile,
  dict,
  isModal,
  onSave,
  onClose,
}: OnboardingModalProps) {
  const [profile, setProfile] = useState<HouseholdProfile>(
    initialProfile ?? { ...DEFAULT_PROFILE, city: '', pincode: '' },
  );
  const [cityQuery, setCityQuery] = useState(initialProfile?.city ?? '');
  const [locationConfirmed, setLocationConfirmed] = useState<boolean>(Boolean(initialProfile));
  const [searchResults, setSearchResults] = useState<GeocodeResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [geoStatus, setGeoStatus] = useState<string | null>(null);
  const [loadingDemo, setLoadingDemo] = useState(false);

  const handleCitySearch = async (query: string) => {
    setCityQuery(query);
    setGeoStatus(null);
    if (query.trim().length < 2) {
      setSearchResults([]);
      return;
    }
    setSearching(true);
    try {
      const data = await fetchValidatedJson(
        `/api/geocode?q=${encodeURIComponent(query.trim())}`,
        GeocodeResponseClientSchema,
      );
      setSearchResults(data?.results ?? []);
    } finally {
      setSearching(false);
    }
  };

  const applyGpsCoords = async (rawLat: number, rawLng: number) => {
    const lat = roundCoordinate(rawLat);
    const lng = roundCoordinate(rawLng);
    let resolvedLabel = `My Location (${lat.toFixed(2)}, ${lng.toFixed(2)})`;
    let resolvedPin = '';
    const rev = await fetchValidatedJson(
      `/api/reverse-geocode?lat=${lat}&lng=${lng}`,
      ReverseGeocodePartialClientSchema,
    );
    if (rev?.city) resolvedLabel = rev.city;
    if (rev?.pincode) resolvedPin = rev.pincode;
    setProfile((p) => ({
      ...p,
      city: resolvedLabel,
      pincode: resolvedPin || (p.pincode === '713301' ? '' : p.pincode),
      lat,
      lng,
    }));
    setCityQuery(resolvedLabel);
    setLocationConfirmed(true);
    setSearchResults([]);
    setGeoStatus(`Location updated to ${resolvedLabel}.`);
  };

  const handleUseLocation = () => {
    if (!('geolocation' in navigator)) {
      setGeoStatus('Browser geolocation is unavailable. Search and pick your city below.');
      return;
    }
    setGeoStatus('Detecting your location…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        void applyGpsCoords(pos.coords.latitude, pos.coords.longitude);
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setGeoStatus(
            'Location permission denied. Search and pick your city below or load the demo family.',
          );
        } else {
          setGeoStatus('Could not detect GPS fix. Search and pick your city below.');
        }
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 300_000 },
    );
  };

  useEffect(() => {
    if (initialProfile || typeof navigator === 'undefined' || !('geolocation' in navigator)) return;
    if ('permissions' in navigator && typeof navigator.permissions.query === 'function') {
      navigator.permissions
        .query({ name: 'geolocation' as PermissionName })
        .then((perm) => {
          if (perm.state === 'granted') {
            navigator.geolocation.getCurrentPosition(
              (pos) => {
                void applyGpsCoords(pos.coords.latitude, pos.coords.longitude);
              },
              () => {},
              { enableHighAccuracy: false, timeout: 6000, maximumAge: 300_000 },
            );
          }
        })
        .catch(() => {});
    }
  }, [initialProfile]);

  const handleLoadDemoFamily = async () => {
    setLoadingDemo(true);
    try {
      const data = await fetchValidatedJson('/api/demo-family', DemoFamilyClientSchema);
      if (data) {
        onSave({ ...data.profile, language: profile.language }, true);
        return;
      }
    } finally {
      setLoadingDemo(false);
    }
    onSave({ ...DEFAULT_PROFILE, language: profile.language }, true);
  };

  const addMember = () => {
    if (profile.members.length >= 8) return;
    setProfile((p) => ({
      ...p,
      members: [
        ...p.members,
        {
          id: `m-${Date.now()}`,
          label: `Member ${p.members.length + 1}`,
          ageGroup: 'adult',
          conditions: ['none'],
        },
      ],
    }));
  };

  const updateMember = (id: string, patch: Partial<HouseholdMember>) => {
    setProfile((p) => ({
      ...p,
      members: p.members.map((m) => (m.id === id ? { ...m, ...patch } : m)),
    }));
  };

  const toggleCondition = (
    member: HouseholdMember,
    cond: HouseholdMember['conditions'][number],
  ) => {
    if (cond === 'none') {
      updateMember(member.id, { conditions: ['none'] });
      return;
    }
    const withoutNone = member.conditions.filter((c) => c !== 'none');
    const exists = withoutNone.includes(cond);
    const next = exists ? withoutNone.filter((c) => c !== cond) : [...withoutNone, cond];
    updateMember(member.id, { conditions: next.length > 0 ? next : ['none'] });
  };

  const removeMember = (id: string) => {
    if (profile.members.length <= 1) return;
    setProfile((p) => ({ ...p, members: p.members.filter((m) => m.id !== id) }));
  };

  const wrapperClass = isModal
    ? 'fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-sm p-0 sm:p-4 overflow-y-auto'
    : 'min-h-screen py-6 px-4 flex items-center justify-center';

  return (
    <div
      className={wrapperClass}
      role="dialog"
      aria-modal={isModal}
      aria-label="Household Profile Setup"
    >
      <div className="w-full max-w-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] shadow-xl rounded-t-3xl sm:rounded-2xl p-5 sm:p-7 max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-sky-500">AirAlly · 60-Second Setup</p>
            <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-primary)] mt-1">
              {dict.onboarding.title}
            </h1>
            <p className="text-sm text-[var(--text-secondary)] mt-1.5 leading-relaxed">
              {dict.onboarding.subtitle}
            </p>
          </div>
          {isModal && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              aria-label="Close profile editor"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        <form
          className="mt-6 space-y-6"
          onSubmit={async (e) => {
            e.preventDefault();
            const trimmedQuery = cityQuery.trim();
            const queryChanged = trimmedQuery.length >= 2 && trimmedQuery !== profile.city;

            if (queryChanged) {
              setSubmitting(true);
              try {
                let candidate = searchResults[0];
                if (!candidate) {
                  const resp = await fetch(`/api/geocode?q=${encodeURIComponent(trimmedQuery)}`);
                  if (resp.ok) {
                    const data = (await resp.json()) as { results: GeocodeResult[] };
                    candidate = data.results?.[0];
                  }
                }
                if (candidate) {
                  const label = [candidate.name, candidate.admin1].filter(Boolean).join(', ');
                  const cleanMembers = profile.members.map((m, idx) => ({
                    ...m,
                    label: m.label.trim().slice(0, 40) || `Member ${idx + 1}`,
                  }));
                  const nextProfile: HouseholdProfile = {
                    ...profile,
                    members: cleanMembers,
                    city: label,
                    pincode:
                      profile.pincode === '713301' && !label.toLowerCase().includes('asansol')
                        ? ''
                        : profile.pincode,
                    lat: candidate.lat,
                    lng: candidate.lng,
                  };
                  onSave(nextProfile, false);
                  return;
                }
                setGeoStatus(
                  `Could not find "${trimmedQuery}". Pick a suggested city or click Use GPS.`,
                );
                return;
              } finally {
                setSubmitting(false);
              }
            }

            if (!locationConfirmed) {
              setGeoStatus(
                'Please search & select your city or tap "Use GPS" for local AQI (or load the Demo Family below).',
              );
              return;
            }

            onSave(
              {
                ...profile,
                members: profile.members.map((m, idx) => ({
                  ...m,
                  label: m.label.trim().slice(0, 40) || `Member ${idx + 1}`,
                })),
              },
              false,
            );
          }}
        >
          {/* STEP 1: LOCATION & LANGUAGE */}
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {dict.onboarding.stepLocation}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 relative">
                <label
                  htmlFor="city-search"
                  className="block text-xs text-[var(--text-muted)] mb-1"
                >
                  City or town
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="city-search"
                    type="text"
                    value={cityQuery}
                    onChange={(e) => handleCitySearch(e.target.value)}
                    placeholder="Search Asansol, Delhi, Kolkata, Patna…"
                    className="w-full min-h-[44px] pl-10 pr-3 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)] focus:outline-none focus:border-sky-500"
                  />
                </div>
                {searching && (
                  <p className="text-xs text-[var(--text-muted)] mt-1">Searching cities…</p>
                )}
                {searchResults.length > 0 && (
                  <ul className="mt-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] max-h-44 overflow-y-auto">
                    {searchResults.map((c) => (
                      <li key={`${c.name}-${c.lat}-${c.lng}`}>
                        <button
                          type="button"
                          onClick={() => {
                            const label = [c.name, c.admin1].filter(Boolean).join(', ');
                            setProfile((p) => ({
                              ...p,
                              city: label,
                              pincode:
                                p.pincode === '713301' && !label.toLowerCase().includes('asansol')
                                  ? ''
                                  : p.pincode,
                              lat: c.lat,
                              lng: c.lng,
                            }));
                            setCityQuery(label);
                            setLocationConfirmed(true);
                            setGeoStatus(null);
                            setSearchResults([]);
                          }}
                          className="w-full min-h-[44px] px-3 py-2 text-left text-sm hover:bg-[var(--bg-surface-alt)] flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span className="flex items-center gap-2 text-[var(--text-primary)]">
                            <MapPin className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                            {[c.name, c.admin1, c.country].filter(Boolean).join(', ')}
                          </span>
                          <span className="text-xs font-mono-tabular text-[var(--text-muted)]">
                            {c.lat.toFixed(2)}, {c.lng.toFixed(2)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                {/* eslint-disable-next-line jsx-a11y/label-has-associated-control -- preserve original section label DOM without altering form markup */}
                <label className="block text-xs text-[var(--text-muted)] mb-1">GPS Shortcut</label>
                <button
                  type="button"
                  onClick={handleUseLocation}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] hover:border-sky-500 text-sm font-medium text-[var(--text-primary)] flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Crosshair className="w-4 h-4 text-sky-500" />
                  {dict.onboarding.useGps}
                </button>
              </div>
            </div>
            {geoStatus && <p className="text-xs text-[var(--text-secondary)]">{geoStatus}</p>}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label
                  htmlFor="pincode-input"
                  className="block text-xs text-[var(--text-muted)] mb-1"
                >
                  PIN code (for local pledges)
                </label>
                <input
                  id="pincode-input"
                  type="text"
                  maxLength={10}
                  value={profile.pincode}
                  onChange={(e) => setProfile((p) => ({ ...p, pincode: e.target.value }))}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)] text-sm font-mono-tabular text-[var(--text-primary)]"
                />
              </div>

              <div>
                <span className="block text-xs text-[var(--text-muted)] mb-1">
                  Language (UI & Plan)
                </span>
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)]">
                  {(
                    [
                      { code: 'en', label: 'English' },
                      { code: 'hi', label: 'हिन्दी' },
                      { code: 'bn', label: 'বাংলা' },
                    ] as Array<{ code: Language; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.code}
                      type="button"
                      onClick={() => setProfile((p) => ({ ...p, language: opt.code }))}
                      className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        profile.language === opt.code
                          ? 'bg-sky-600 text-white'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          <hr className="border-[var(--border-hairline)]" />

          {/* STEP 2: FAMILY MEMBERS & HOME */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                {dict.onboarding.stepHousehold}
              </h2>
              <button
                type="button"
                onClick={addMember}
                className="min-h-[36px] px-3 rounded-lg border border-[var(--border-hairline)] text-xs font-medium text-sky-500 hover:bg-[var(--bg-surface-alt)] flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add member
              </button>
            </div>

            <div className="space-y-2.5">
              {profile.members.map((member) => (
                <div
                  key={member.id}
                  className="p-3 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)] space-y-2.5"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={member.label}
                      onChange={(e) => updateMember(member.id, { label: e.target.value })}
                      aria-label="Member name"
                      className="flex-1 min-h-[38px] px-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)]"
                    />
                    <select
                      value={member.ageGroup}
                      onChange={(e) =>
                        updateMember(member.id, {
                          ageGroup: e.target.value as HouseholdMember['ageGroup'],
                        })
                      }
                      aria-label="Age group"
                      className="min-h-[38px] px-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
                    >
                      <option value="infant">Infant (0–2)</option>
                      <option value="child">Child (3–15)</option>
                      <option value="adult">Adult (16–59)</option>
                      <option value="senior">Senior (60+)</option>
                    </select>
                    {profile.members.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeMember(member.id)}
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-red-400 cursor-pointer"
                        aria-label={`Remove ${member.label}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'none', label: 'No condition' },
                        { id: 'asthma', label: 'Asthma' },
                        { id: 'heart', label: 'Heart' },
                        { id: 'pregnancy', label: 'Pregnancy' },
                        { id: 'copd', label: 'COPD / Lung' },
                      ] as const
                    ).map((c) => {
                      const active = member.conditions.includes(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => toggleCondition(member, c.id)}
                          className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                            active
                              ? 'bg-sky-500/20 border-sky-500 text-sky-400'
                              : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-muted)]'
                          }`}
                        >
                          {c.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <div>
                <label htmlFor="home-type" className="block text-xs text-[var(--text-muted)] mb-1">
                  Home type
                </label>
                <select
                  id="home-type"
                  value={profile.homeType}
                  onChange={(e) =>
                    setProfile((p) => ({
                      ...p,
                      homeType: e.target.value as HouseholdProfile['homeType'],
                    }))
                  }
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)]"
                >
                  <option value="apartment">Apartment / Flat</option>
                  <option value="house">Independent House</option>
                  <option value="kutcha">Kutcha / Semi-pucca</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="window-seal"
                  className="block text-xs text-[var(--text-muted)] mb-1"
                >
                  Windows
                </label>
                <select
                  id="window-seal"
                  value={profile.windows}
                  onChange={(e) =>
                    setProfile((p) => ({
                      ...p,
                      windows: e.target.value as HouseholdProfile['windows'],
                    }))
                  }
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)]"
                >
                  <option value="leaky">Leaky / Older frames</option>
                  <option value="sealed">Tightly sealed / uPVC</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="cooking-fuel"
                  className="block text-xs text-[var(--text-muted)] mb-1"
                >
                  Cooking fuel
                </label>
                <select
                  id="cooking-fuel"
                  value={profile.cookingFuel}
                  onChange={(e) =>
                    setProfile((p) => ({
                      ...p,
                      cookingFuel: e.target.value as HouseholdProfile['cookingFuel'],
                    }))
                  }
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)]"
                >
                  <option value="lpg">LPG Gas</option>
                  <option value="induction">Electric / Induction</option>
                  <option value="biomass">Wood / Biomass / Coal</option>
                  <option value="kerosene">Kerosene</option>
                </select>
              </div>
            </div>
          </section>

          <hr className="border-[var(--border-hairline)]" />

          {/* STEP 3: COMMUTE, SCHOOL RUN & BUDGET */}
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {dict.onboarding.stepRoutine}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor="commute-mode"
                  className="block text-xs text-[var(--text-muted)] mb-1"
                >
                  Daily commute
                </label>
                <select
                  id="commute-mode"
                  value={profile.commuteMode}
                  onChange={(e) =>
                    setProfile((p) => ({
                      ...p,
                      commuteMode: e.target.value as HouseholdProfile['commuteMode'],
                    }))
                  }
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)]"
                >
                  <option value="two_wheeler">Two-wheeler / Scooter</option>
                  <option value="walk">Walk</option>
                  <option value="bike">Bicycle</option>
                  <option value="bus">Bus / Metro / Auto</option>
                  <option value="car">Car / Carpool</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="school-hour"
                  className="block text-xs text-[var(--text-muted)] mb-1"
                >
                  School run time
                </label>
                <select
                  id="school-hour"
                  value={profile.schoolRunHour ?? 'none'}
                  onChange={(e) =>
                    setProfile((p) => ({
                      ...p,
                      schoolRunHour: e.target.value === 'none' ? null : Number(e.target.value),
                    }))
                  }
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)]"
                >
                  <option value="none">No school run</option>
                  <option value="6">6:00 AM</option>
                  <option value="7">7:00 AM</option>
                  <option value="8">8:00 AM</option>
                  <option value="9">9:00 AM</option>
                  <option value="10">10:00 AM</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="budget-tier"
                  className="block text-xs text-[var(--text-muted)] mb-1"
                >
                  Monthly air-care budget
                </label>
                <select
                  id="budget-tier"
                  value={profile.budgetTier}
                  onChange={(e) =>
                    setProfile((p) => ({
                      ...p,
                      budgetTier: e.target.value as HouseholdProfile['budgetTier'],
                    }))
                  }
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)]"
                >
                  <option value="0">₹0 (Free options only)</option>
                  <option value="500">Up to ₹500 / month</option>
                  <option value="5000">Up to ₹5,000 / month</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap gap-4 pt-1">
              <label className="min-h-[44px] inline-flex items-center gap-2.5 text-sm text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={profile.outdoorWork}
                  onChange={(e) => setProfile((p) => ({ ...p, outdoorWork: e.target.checked }))}
                  className="w-5 h-5 accent-sky-500 rounded"
                />
                Someone works outdoors most of the day
              </label>
              <label className="min-h-[44px] inline-flex items-center gap-2.5 text-sm text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(profile.usesIncenseOrCoil)}
                  onChange={(e) =>
                    setProfile((p) => ({ ...p, usesIncenseOrCoil: e.target.checked }))
                  }
                  className="w-5 h-5 accent-sky-500 rounded"
                />
                Use incense / mosquito coils indoors
              </label>
              <label className="min-h-[44px] inline-flex items-center gap-2.5 text-sm text-[var(--text-primary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(profile.hasPurifier)}
                  onChange={(e) => setProfile((p) => ({ ...p, hasPurifier: e.target.checked }))}
                  className="w-5 h-5 accent-sky-500 rounded"
                />
                Already own a HEPA purifier
              </label>
            </div>
          </section>

          {geoStatus &&
            (geoStatus.startsWith('Please') ||
              geoStatus.startsWith('Could not') ||
              geoStatus.startsWith('Location permission')) && (
              <p role="alert" className="text-xs font-medium text-amber-600 dark:text-amber-400">
                {geoStatus}
              </p>
            )}

          <div className="pt-2 flex flex-col sm:flex-row gap-3 justify-end">
            {isModal && onClose && (
              <button
                type="button"
                onClick={onClose}
                className="min-h-[48px] px-5 rounded-xl border border-[var(--border-hairline)] text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[48px] px-6 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white font-bold text-sm transition-colors cursor-pointer"
            >
              {submitting ? 'Locating city…' : dict.onboarding.savePlan}
            </button>
          </div>
        </form>

        {/* Secondary scripted simulation shortcut — kept below real location setup so live data stays primary */}
        <div className="mt-6 pt-5 border-t border-[var(--border-hairline)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-[var(--text-primary)]">
              Demo Mode (Scripted Severe Smog Simulation)
            </p>
            <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
              Simulates an extreme winter inversion day (274.5 µg/m³ · India AQI 420 / US AQI 325 in
              Asansol) — not live readings for your city.
            </p>
          </div>
          <button
            type="button"
            onClick={handleLoadDemoFamily}
            disabled={loadingDemo}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] hover:border-amber-500/70 text-[var(--text-primary)] font-semibold text-xs flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            {loadingDemo ? 'Loading…' : dict.onboarding.loadDemo}
          </button>
        </div>
      </div>
    </div>
  );
}
