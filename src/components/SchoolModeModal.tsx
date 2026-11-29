/**
 * School Mode & Child-Protection modal computing child-safe departure windows, printable parent/teacher
 * advisory note, and one-click clipboard copy.
 */
import React, { useMemo, useState } from 'react';
import { Check, Copy, GraduationCap, Printer, Shield, X } from 'lucide-react';
import { COPY_FEEDBACK_MS } from '../../lib/constants.ts';
import type { AirQualitySnapshot, HouseholdProfile } from '../../lib/types.ts';
import type { I18nDict } from '../i18n/index.ts';
import { copyTextToClipboard } from '../lib/browserApis.ts';
import { buildSchoolDailyBrief } from '../lib/schoolMode.ts';

interface SchoolModeModalProps {
  open: boolean;
  onClose: () => void;
  profile: HouseholdProfile;
  airQuality: AirQualitySnapshot | null;
  dict: I18nDict;
}

/** Modal presenting child-focused smog thresholds and safer school-run timing guidance. */
export const SchoolModeModal: React.FC<SchoolModeModalProps> = ({
  open,
  onClose,
  profile,
  airQuality,
  dict,
}) => {
  // Strictly OFF by default so health conditions are never shared unless family opts in
  const [includeHealthNotes, setIncludeHealthNotes] = useState(false);
  const [caregiverContact, setCaregiverContact] = useState('');
  const [copied, setCopied] = useState(false);

  const brief = useMemo(
    () =>
      buildSchoolDailyBrief({
        profile,
        airQuality,
        dict,
        options: {
          includeHealthNotes,
          caregiverContact,
        },
      }),
    [profile, airQuality, dict, includeHealthNotes, caregiverContact],
  );

  if (!open) return null;

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(brief.plainText);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), COPY_FEEDBACK_MS);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm print:static print:bg-white print:p-0"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="school-mode-title"
        className="w-full max-w-2xl rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 shadow-2xl max-h-[90vh] overflow-y-auto print:shadow-none print:border-0 print:max-h-none"
      >
        <div className="flex items-start justify-between gap-3 mb-4 print:mb-2">
          <div className="flex items-center gap-2">
            <GraduationCap
              className="w-5 h-5 text-[var(--accent-sky)] shrink-0"
              aria-hidden="true"
            />
            <div>
              <h2 id="school-mode-title" className="text-lg font-bold text-[var(--text-primary)]">
                {dict.school.title}
              </h2>
              <p className="text-xs text-[var(--text-secondary)] print:hidden">
                {dict.school.subtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close School Mode"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl border border-[var(--border-hairline)] text-[var(--text-primary)] cursor-pointer print:hidden"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Family Privacy & Contact Controls (Hidden on Print) */}
        <div className="rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] p-3.5 mb-4 space-y-3 print:hidden">
          <label className="flex items-center gap-2.5 text-xs font-semibold text-[var(--text-primary)] cursor-pointer min-h-[44px]">
            <input
              type="checkbox"
              data-testid="school-health-toggle"
              checked={includeHealthNotes}
              onChange={(e) => setIncludeHealthNotes(e.target.checked)}
              className="w-4 h-4 accent-sky-700"
            />
            <Shield className="w-4 h-4 text-[var(--accent-emerald)] shrink-0" aria-hidden="true" />
            <span>{dict.school.includeHealthToggle}</span>
          </label>

          <div>
            <label
              htmlFor="school-contact-input"
              className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
            >
              {dict.school.contactLabel}
            </label>
            <input
              id="school-contact-input"
              type="text"
              value={caregiverContact}
              onChange={(e) => setCaregiverContact(e.target.value)}
              placeholder={dict.school.contactPlaceholder}
              className="w-full min-h-[44px] px-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)]"
            />
          </div>
        </div>

        {/* Print-Friendly One-Screen Brief */}
        <article
          data-testid="school-brief-sheet"
          className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3 text-sm"
        >
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
            <span className="font-bold text-[var(--text-primary)]">
              {brief.city} · {brief.dateLabel}
            </span>
            <span className="text-xs font-mono-tabular text-[var(--text-muted)]">AirAlly</span>
          </div>

          <dl className="space-y-2.5">
            <div>
              <dt className="text-xs font-bold text-[var(--accent-sky)] uppercase">
                {dict.school.schoolRunLabel}
              </dt>
              <dd className="text-[var(--text-primary)] font-medium">{brief.schoolRunLine}</dd>
            </div>
            <div>
              <dt className="text-xs font-bold text-[var(--accent-sky)] uppercase">
                {dict.school.outdoorPlayLabel}
              </dt>
              <dd className="text-[var(--text-primary)]">{brief.outdoorPlayLine}</dd>
            </div>
            <div>
              <dt className="text-xs font-bold text-[var(--accent-sky)] uppercase">
                {dict.school.maskLabel}
              </dt>
              <dd className="text-[var(--text-primary)]">{brief.maskLine}</dd>
            </div>
            <div>
              <dt className="text-xs font-bold text-[var(--accent-sky)] uppercase">
                {dict.school.ventilationLabel}
              </dt>
              <dd className="text-[var(--text-primary)]">{brief.ventilationLine}</dd>
            </div>
            <div>
              <dt className="text-xs font-bold text-[var(--accent-sky)] uppercase">
                {dict.school.contactLabel}
              </dt>
              <dd className="text-[var(--text-primary)]">{brief.contactLine}</dd>
            </div>
            {brief.healthNoteLine && (
              <div data-testid="school-health-note-row">
                <dt className="text-xs font-bold text-[var(--accent-amber)] uppercase">
                  {dict.school.healthNoteLabel}
                </dt>
                <dd className="text-[var(--text-primary)]">{brief.healthNoteLine}</dd>
              </div>
            )}
          </dl>

          <p className="text-[11px] text-[var(--text-muted)] pt-2 border-t border-[var(--border-subtle)]">
            {brief.disclaimerLine}
          </p>
        </article>

        {/* Copy & Print Buttons (Hidden on Print) */}
        <div className="flex flex-wrap items-center justify-end gap-2 mt-4 print:hidden">
          <button
            type="button"
            onClick={handleCopy}
            className="min-h-[44px] px-4 rounded-xl bg-sky-700 hover:bg-sky-600 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {copied ? (
              <Check className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Copy className="w-4 h-4" aria-hidden="true" />
            )}
            <span>{copied ? dict.school.copied : dict.school.copyBtn}</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[44px] px-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-4 h-4" aria-hidden="true" />
            <span>{dict.school.printBtn}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
