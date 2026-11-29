/**
 * Shared telemetry card frame, accessible modal dialog wrapper, and motion-safe animation
 * hooks (`usePrefersReducedMotion`, `useAnimatedNumber`) used by all Today Bento widgets.
 */
import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, Clock, Maximize2, RefreshCw, X } from 'lucide-react';

/** Display lifecycle state for a telemetry dashboard widget. */
export type WidgetState = 'ready' | 'loading' | 'empty' | 'error';
/** Layout size preset controlling minimum card height inside the Bento grid. */
export type WidgetSizeVariant = 'compact' | 'standard' | 'expanded';

/** Subscribes to `(prefers-reduced-motion: reduce)` so UI animations stay disabled when requested. */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(mq.matches);
    update();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', update);
      return () => mq.removeEventListener('change', update);
    }
    return undefined;
  }, []);

  return reduced;
}

/** Smoothly eases numeric telemetry values between updates unless reduced motion is active. */
export function useAnimatedNumber(target: number | null, durationMs = 420): number | null {
  const reducedMotion = usePrefersReducedMotion();
  const [display, setDisplay] = useState<number | null>(target);
  const previousRef = useRef<number | null>(target);

  useEffect(() => {
    if (target === null || !Number.isFinite(target)) {
      previousRef.current = target;
      setDisplay(target);
      return;
    }

    const from = previousRef.current;
    previousRef.current = target;

    // Zero-latency initial render & strict prefers-reduced-motion compliance
    if (
      reducedMotion ||
      from === null ||
      !Number.isFinite(from) ||
      from === target ||
      typeof window === 'undefined' ||
      typeof window.requestAnimationFrame !== 'function'
    ) {
      setDisplay(target);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();
    const delta = target - from;

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      // Cubic ease-out settling curve
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(from + delta * eased);
      if (progress < 1) {
        rafId = window.requestAnimationFrame(step);
      } else {
        setDisplay(target);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [target, durationMs, reducedMotion]);

  return display;
}

function useDataRefreshPulse(
  signature: string | number | undefined,
  durationMs = 500,
): { isRefreshing: boolean; refreshTick: number } {
  const reducedMotion = usePrefersReducedMotion();
  const prevSignatureRef = useRef<string | number | undefined>(signature);
  const [refreshTick, setRefreshTick] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    if (signature === undefined) {
      prevSignatureRef.current = undefined;
      setIsRefreshing(false);
      return;
    }

    const prev = prevSignatureRef.current;
    prevSignatureRef.current = signature;

    // Skip initial mount and transitions out of loading/empty; strictly respect prefers-reduced-motion
    if (prev === undefined || prev === signature || reducedMotion) {
      return;
    }

    setRefreshTick((t) => t + 1);
    setIsRefreshing(true);

    const timerId = window.setTimeout(() => {
      setIsRefreshing(false);
    }, durationMs);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [signature, durationMs, reducedMotion]);

  return { isRefreshing: reducedMotion ? false : isRefreshing, refreshTick };
}

interface WidgetFrameProps {
  title: string;
  srTitle?: string;
  status?: WidgetState;
  isStale?: boolean;
  staleLabel?: string;
  emptyMessage?: string;
  errorMessage?: string;
  onRetry?: () => void;
  size?: WidgetSizeVariant;
  onExpand?: () => void;
  expandLabel?: string;
  hazardHeader?: boolean;
  entranceDelayMs?: number;
  dataSignature?: string | number;
  className?: string;
  children: React.ReactNode;
}

/** Standard card shell rendering loading/empty/error states, stale indicators, and expand trigger. */
export const WidgetFrame: React.FC<WidgetFrameProps> = ({
  title,
  srTitle,
  status = 'ready',
  isStale = false,
  staleLabel = 'Stale data',
  emptyMessage = 'No telemetry data available yet.',
  errorMessage = 'Unable to display telemetry widget.',
  onRetry,
  size = 'standard',
  onExpand,
  expandLabel,
  hazardHeader = false,
  entranceDelayMs = 0,
  dataSignature,
  className = '',
  children,
}) => {
  const headingId = useId();
  const { isRefreshing, refreshTick } = useDataRefreshPulse(
    status === 'ready' ? dataSignature : undefined,
    500,
  );

  const minHeightClass =
    size === 'compact' ? 'min-h-[236px]' : size === 'expanded' ? 'min-h-[340px]' : 'min-h-[264px]';

  return (
    // eslint-disable-next-line jsx-a11y/no-redundant-roles -- preserve explicit region landmark attribute from baseline
    <section
      role="region"
      aria-labelledby={headingId}
      style={entranceDelayMs > 0 ? { animationDelay: `${entranceDelayMs}ms` } : undefined}
      className={`telemetry-card telemetry-card-enter relative overflow-hidden flex flex-col transition-all duration-500 ease-in-out motion-reduce:transition-none ${
        isRefreshing ? 'ring-1 ring-[var(--tw-accent)]/40' : 'ring-0 ring-transparent'
      } ${minHeightClass} ${className}`}
    >
      {/* Subtle Tailwind opacity-flash sheen when incoming widget prop values change */}
      <div
        data-testid="widget-refresh-sheen"
        data-active={isRefreshing ? 'true' : 'false'}
        aria-hidden="true"
        className={`telemetry-refresh-sheen pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-500 ease-in-out motion-reduce:transition-none ${
          isRefreshing ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Optional hazard stripe strip ONLY when explicitly enabled for severe/hazardous air */}
      {hazardHeader && (
        <div
          data-testid="hazard-stripe-header"
          aria-hidden="true"
          className="telemetry-hazard-header -mx-4 -mt-4 mb-3 h-5 border-b border-red-500/30"
        />
      )}

      {/* Visually hidden canonical region heading so every widget has a stable accessible name */}
      <h2 id={headingId} className="sr-only">
        {srTitle ?? title}
      </h2>

      {/* Subtle top-right stale + expand controls without stealing vertical hero budget */}
      {(isStale || (onExpand && size !== 'expanded')) && (
        <div className="flex items-center justify-end gap-1.5 mb-1.5">
          {isStale && (
            <span
              data-testid="stale-badge"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border border-amber-500/40 bg-amber-500/15 text-[var(--tw-moderate)]"
            >
              <Clock className="w-3 h-3" aria-hidden="true" />
              <span>{staleLabel}</span>
            </span>
          )}
          {onExpand && size !== 'expanded' && (
            <button
              type="button"
              onClick={onExpand}
              aria-label={expandLabel ?? `Expand ${title}`}
              title={`Expand ${title}`}
              className="min-w-[44px] min-h-[44px] -mr-2 -mt-2 inline-flex items-center justify-center rounded-xl text-[var(--tw-muted)] hover:text-[var(--tw-text)] hover:bg-white/5 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)] transition-all duration-150 cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {status === 'loading' ? (
        <div
          data-testid="widget-skeleton"
          aria-busy="true"
          aria-label={`Loading ${title}`}
          className="flex-1 flex flex-col justify-between gap-3 py-1"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="h-7 w-28 rounded-full telemetry-shimmer" />
            <div className="h-6 w-14 rounded-full telemetry-shimmer" />
          </div>
          <div className="h-9 w-40 rounded-lg telemetry-shimmer" />
          <div className="h-16 w-full rounded-xl telemetry-shimmer" />
          <div className="h-4 w-3/4 rounded telemetry-shimmer" />
        </div>
      ) : status === 'error' ? (
        <div
          role="alert"
          className="flex-1 flex flex-col items-center justify-center text-center gap-3 py-4 px-2"
        >
          <AlertCircle className="w-7 h-7 text-[var(--tw-severe)]" aria-hidden="true" />
          <p className="text-xs font-medium text-[var(--tw-text)]">{errorMessage}</p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="min-h-[44px] px-4 rounded-xl border border-[var(--tw-card-border)] bg-[var(--tw-surface-well)] text-xs font-semibold text-[var(--tw-text)] inline-flex items-center gap-1.5 hover:border-[var(--tw-accent)] active:scale-95 transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Retry
            </button>
          )}
        </div>
      ) : status === 'empty' ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center gap-2 py-6 px-3">
          <p className="text-xs font-medium text-[var(--tw-muted)]">{emptyMessage}</p>
        </div>
      ) : (
        <div
          data-testid="widget-refresh-content"
          data-refreshing={isRefreshing ? 'true' : 'false'}
          data-refresh-tick={refreshTick}
          className={`flex-1 flex flex-col origin-center transition-all duration-500 ease-in-out motion-reduce:transition-none motion-reduce:transform-none ${
            isRefreshing ? 'opacity-80 scale-[0.988]' : 'opacity-100 scale-100'
          }`}
        >
          {children}
        </div>
      )}
    </section>
  );
};

interface ExpandedWidgetDialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  themeClass: string;
  children: React.ReactNode;
}

/** Focus-trapped modal dialog displaying an expanded widget view with Escape handling. */
export const ExpandedWidgetDialog: React.FC<ExpandedWidgetDialogProps> = ({
  open,
  title,
  onClose,
  themeClass,
  children,
}) => {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    lastFocusedRef.current = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      lastFocusedRef.current?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="telemetry-backdrop-enter fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`telemetry-surface telemetry-modal-enter ${themeClass} w-full max-w-2xl rounded-[24px] bg-[var(--tw-canvas)] border border-[var(--tw-card-border)] p-4 sm:p-5 shadow-2xl max-h-[90vh] overflow-y-auto`}
      >
        <div className="flex items-center justify-between gap-3 mb-3">
          <h2 id={titleId} className="text-base font-bold text-[var(--tw-text)]">
            {title}
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl border border-[var(--tw-card-border)] bg-[var(--tw-surface-well)] text-[var(--tw-text)] hover:border-[var(--tw-accent)] active:scale-95 transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};
