/**
 * Small, secondary GenAI availability indicator using existing badge tokens.
 * Shows "AI on" or "AI off (rule-based mode)" with explanatory tooltip.
 * Never displays model names or API key details.
 */
import { Sparkles, ShieldCheck } from 'lucide-react';
import type { AiStatusPayload } from '../../lib/types.ts';
import type { I18nDict } from '../i18n/index.ts';

/** Client-side alias for the `/api/ai-status` response payload. */
export type AiStatusChipData = AiStatusPayload;

interface AiStatusChipProps {
  status: AiStatusChipData | null;
  dict: I18nDict;
}

/** Renders a subtle badge indicating live GenAI status vs. deterministic rule-based mode. */
export function AiStatusChip({ status, dict }: AiStatusChipProps) {
  const enabled = Boolean(status?.enabled);
  const label = enabled ? dict.ai.statusOn : dict.ai.statusOff;
  const tooltip = enabled ? dict.ai.statusTooltipOn : dict.ai.statusTooltipOff;

  return (
    <span
      data-testid="ai-status-chip"
      title={tooltip}
      aria-label={label}
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-mono-tabular font-semibold text-[11px] whitespace-nowrap ${
        enabled
          ? 'bg-sky-500/12 border-sky-700/40 text-sky-900 dark:text-sky-300'
          : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
      }`}
    >
      {enabled ? (
        <Sparkles className="w-3 h-3 text-sky-600 dark:text-sky-400" aria-hidden="true" />
      ) : (
        <ShieldCheck className="w-3 h-3 text-[var(--text-muted)]" aria-hidden="true" />
      )}
      <span>{label}</span>
    </span>
  );
}
