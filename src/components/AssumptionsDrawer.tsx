/**
 * Side drawer explaining the PM2.5 exposure dose formula, retention assumptions,
 * WHO 2021 24h guideline reference, and uncertainty intervals displayed in receipts.
 */
import { BookOpen, CheckCircle2, Info, X } from 'lucide-react';
import { ASSUMPTION_ROWS, CIGARETTE_EQUIVALENT_UGM3H } from '../lib/assumptions.ts';

interface AssumptionsDrawerProps {
  open: boolean;
  onClose: () => void;
}

/** Modal/drawer displaying calculation methodology and uncertainty ranges behind exposure receipts. */
export function AssumptionsDrawer({ open, onClose }: AssumptionsDrawerProps) {
  if (!open) return null;

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/click-events-have-key-events -- backdrop click dismiss; explicit keyboard Close button inside
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-end bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Model Assumptions and Formulas"
      onClick={onClose}
    >
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events -- stopPropagation prevents backdrop close when interacting inside drawer */}
      <div
        className="w-full sm:max-w-lg h-[88vh] sm:h-full bg-[var(--bg-surface)] border-t sm:border-t-0 sm:border-l border-[var(--border-hairline)] rounded-t-3xl sm:rounded-none p-5 sm:p-6 overflow-y-auto flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 rounded-full bg-[var(--border-hairline)] mx-auto mb-4 sm:hidden" />

        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-[var(--accent-sky)] text-xs font-bold">
              <BookOpen className="w-4 h-4" /> Transparent Math · src/lib/assumptions.ts
            </div>
            <h2 className="text-lg font-bold text-[var(--text-primary)] mt-1">
              Exposure &amp; Community Assumptions
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
              Every Impact Receipt range and Community Dual Ledger number is calculated in{' '}
              <code className="font-mono-tabular">impactEngine.ts</code> using{' '}
              <code className="font-mono-tabular">{'{ low, mid, high, source, verified }'}</code>{' '}
              constants. Factors we are not certain of are marked <strong>Illustrative</strong> — no
              citations are fabricated.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[var(--border-hairline)] text-[var(--text-primary)] cursor-pointer shrink-0"
            aria-label="Close assumptions modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Core Exposure, Cigarette Aid & Community Formulas */}
        <div className="mt-5 p-4 rounded-xl bg-[var(--bg-surface-alt)] border border-[var(--border-hairline)] text-xs font-mono-tabular text-[var(--text-secondary)] space-y-2">
          <div className="font-bold text-[var(--text-primary)] font-sans">Core Formulas</div>
          <div>
            1. Headline Exposure Avoided (µg/m³·h) = Baseline_Dose − Planned_Dose (low / mid / high)
          </div>
          <div>
            2. Rough Cigarette Aid (secondary, Illustrative) = Avoided_µg/m³·h ÷{' '}
            {CIGARETTE_EQUIVALENT_UGM3H.mid} (22 µg/m³ × 24h rule-of-thumb)
          </div>
          <div>3. Community PM2.5 (g) = Σ (pledge_count × action_pm25_g_day) × days</div>
          <div>4. Community CO₂ (kg) = Σ (pledge_count × action_co2_kg_day) × days</div>
        </div>

        {/* All Constants List with Verified vs Illustrative badges */}
        <div className="mt-5 divide-y divide-[var(--border-hairline)]">
          {ASSUMPTION_ROWS.map((item) => (
            <div key={item.id} className="py-3.5 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">{item.label}</h3>
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md border ${
                    item.verified
                      ? 'bg-emerald-500/12 border-emerald-700/40 text-emerald-800 dark:text-emerald-300'
                      : 'bg-amber-500/12 border-amber-700/40 text-amber-800 dark:text-amber-300'
                  }`}
                >
                  {item.verified ? (
                    <CheckCircle2 className="w-3 h-3" />
                  ) : (
                    <Info className="w-3 h-3" />
                  )}
                  {item.verified ? 'Verified' : 'Illustrative'}
                </span>
              </div>

              <div className="text-xs font-mono-tabular font-semibold text-[var(--accent-sky)]">
                low: {item.low} · mid: {item.mid} · high: {item.high} ({item.unit})
              </div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{item.note}</p>
              <p className="text-[11px] text-[var(--text-muted)]">Source: {item.source}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
