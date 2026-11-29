/**
 * Privacy-first School Mode caregiver brief builder (health notes omitted unless explicitly opted in).
 */
import type { AirQualitySnapshot, HouseholdProfile, Language } from '../../lib/types.ts';
import type { I18nDict } from '../i18n/index.ts';

/** Opt-in formatting options for generating a shareable school-day air brief. */
export interface SchoolModeOptions {
  includeHealthNotes?: boolean; // MUST default to false (privacy by default)
  caregiverContact?: string;
  childLabel?: string;
}

/** Structured lines and plain-text output for caregiver/teacher sharing. */
export interface SchoolDailyBrief {
  dateLabel: string;
  city: string;
  schoolRunLine: string;
  outdoorPlayLine: string;
  maskLine: string;
  ventilationLine: string;
  contactLine: string;
  healthNoteLine: string | null; // null unless family explicitly opts in
  disclaimerLine: string;
  plainText: string;
}

function padHour(h: number): string {
  return `${String(((h % 24) + 24) % 24).padStart(2, '0')}:00`;
}

/**
 * Generate a one-screen School Mode brief for caregivers and teachers using reviewed static
 * EN/HI/BN strings and deterministic air readings. Health notes are EXCLUDED by default.
 */
export function buildSchoolDailyBrief(params: {
  profile: HouseholdProfile;
  airQuality: AirQualitySnapshot | null;
  dict: I18nDict;
  options?: SchoolModeOptions;
  now?: Date;
}): SchoolDailyBrief {
  const { profile, airQuality, dict } = params;
  const includeHealthNotes = params.options?.includeHealthNotes === true;
  const dateObj = params.now ?? new Date();
  const lang: Language = profile.language ?? 'en';
  const locale = lang === 'hi' ? 'hi-IN' : lang === 'bn' ? 'bn-IN' : 'en-IN';
  const dateLabel = dateObj.toLocaleDateString(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

  const schoolHour = profile.schoolRunHour ?? 8;
  const pm25 = airQuality ? Math.round(airQuality.pm25) : null;
  const level = airQuality?.level ?? 'unhealthy';
  const bestStart = airQuality?.bestWindow.startHour ?? 13;
  const bestEnd = airQuality?.bestWindow.endHour ?? 15;
  const worstStart = airQuality?.worstWindow.startHour ?? 7;
  const worstEnd = airQuality?.worstWindow.endHour ?? 9;

  const isSevere = level === 'very_unhealthy' || level === 'hazardous';
  const isPoor = level === 'sensitive' || level === 'unhealthy' || isSevere;

  const s = dict.school;

  const modeLabel =
    profile.commuteMode === 'walk'
      ? s.modeWalk
      : profile.commuteMode === 'bike'
        ? s.modeCycle
        : profile.commuteMode === 'two_wheeler'
          ? s.modeTwoWheeler
          : profile.commuteMode === 'bus'
            ? s.modeBus
            : s.modeCar;

  const schoolRunLine = `${padHour(schoolHour)} · ${modeLabel}${
    pm25 !== null ? ` (PM2.5 ~${pm25} µg/m³)` : ''
  }`;

  const outdoorPlayLine = isSevere
    ? s.playIndoorOnly
    : isPoor
      ? `${s.playShortOnly} (${padHour(bestStart)}–${padHour(bestEnd)})`
      : s.playNormal;

  const maskLine = isSevere ? s.maskRequired : isPoor ? s.maskOutdoor : s.maskOptional;

  const ventilationLine = `${s.ventKeepClosed} ${padHour(worstStart)}–${padHour(worstEnd)}; ${s.ventFlushWindow} ${padHour(bestStart)}–${padHour(bestEnd)}.`;

  const contactValue = params.options?.caregiverContact?.trim();
  const contactLine = contactValue ? contactValue : s.contactPlaceholder;

  // Health notes strictly omitted unless family explicitly enables includeHealthNotes
  let healthNoteLine: string | null = null;
  if (includeHealthNotes) {
    const childMembers = profile.members.filter(
      (m) => m.ageGroup === 'child' || m.ageGroup === 'infant',
    );
    const conditions = Array.from(
      new Set(childMembers.flatMap((m) => m.conditions).filter((c) => c !== 'none')),
    );
    healthNoteLine =
      conditions.length > 0
        ? `${s.healthConditionsPrefix}: ${conditions.join(', ').toUpperCase()}. ${s.healthInhalerNote}`
        : s.healthNoneRecorded;
  }

  const lines = [
    `${s.title} — ${profile.city} (${dateLabel})`,
    `${s.schoolRunLabel}: ${schoolRunLine}`,
    `${s.outdoorPlayLabel}: ${outdoorPlayLine}`,
    `${s.maskLabel}: ${maskLine}`,
    `${s.ventilationLabel}: ${ventilationLine}`,
    `${s.contactLabel}: ${contactLine}`,
  ];
  if (healthNoteLine) {
    lines.push(`${s.healthNoteLabel}: ${healthNoteLine}`);
  }
  lines.push(dict.footer.notMedical);

  return {
    dateLabel,
    city: profile.city,
    schoolRunLine,
    outdoorPlayLine,
    maskLine,
    ventilationLine,
    contactLine,
    healthNoteLine,
    disclaimerLine: dict.footer.notMedical,
    plainText: lines.join('\n'),
  };
}
