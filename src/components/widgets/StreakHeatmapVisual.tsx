/**
 * 35-day clean-air habit contribution grid using distinct glyphs plus colour levels
 * so intensity differences stay accessible without relying on colour alone.
 */
import React, { memo, useState } from 'react';
import type { HeatmapCell } from '../../lib/habits.ts';

interface StreakHeatmapVisualProps {
  cells: HeatmapCell[];
  isEmptyHistory: boolean;
}

const LEVEL_STYLES: Record<
  0 | 1 | 2 | 3,
  { bg: string; border: string; symbol: string; textColor: string }
> = {
  0: {
    bg: 'var(--tw-dot-empty)',
    border: 'transparent',
    symbol: '·',
    textColor: 'var(--tw-muted)',
  },
  1: {
    bg: 'rgba(16, 185, 129, 0.28)',
    border: 'rgba(16, 185, 129, 0.45)',
    symbol: '▪',
    textColor: 'var(--tw-text)',
  },
  2: {
    bg: 'rgba(16, 185, 129, 0.56)',
    border: 'rgba(16, 185, 129, 0.8)',
    symbol: '◆',
    textColor: '#070B11',
  },
  3: {
    bg: 'var(--tw-good)',
    border: '#34D399',
    symbol: '✦',
    textColor: '#070B11',
  },
};

const StreakHeatmapVisualInner: React.FC<StreakHeatmapVisualProps> = ({
  cells,
  isEmptyHistory,
}) => {
  const [selectedCell, setSelectedCell] = useState<HeatmapCell | null>(null);

  return (
    <div>
      <div
        data-testid="habit-heatmap-grid"
        role="grid"
        aria-label="35-day low-emission habit contribution heatmap"
        className="grid grid-cols-7 gap-1.5"
      >
        {cells.map((cell, idx) => {
          const style = LEVEL_STYLES[cell.level];
          const isSelected = selectedCell?.date === cell.date;
          return (
            // eslint-disable-next-line jsx-a11y/role-supports-aria-props -- preserve original aria-pressed attribute on heatmap cell
            <button
              key={cell.date}
              type="button"
              role="gridcell"
              data-testid="heatmap-cell"
              data-level={cell.level}
              title={`${cell.date}: ${cell.patternLabel}`}
              aria-label={`${cell.date}: ${cell.patternLabel}`}
              aria-pressed={isSelected}
              onClick={() => setSelectedCell((prev) => (prev?.date === cell.date ? null : cell))}
              style={{
                backgroundColor: style.bg,
                borderColor: isSelected ? 'var(--tw-accent)' : style.border,
                color: style.textColor,
                animationDelay: `${idx * 13}ms`,
              }}
              className={`telemetry-dot-pop aspect-square min-h-[18px] rounded-[5px] border flex items-center justify-center text-[9px] font-bold leading-none select-none transition-transform duration-150 hover:scale-115 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--tw-accent)] cursor-pointer ${
                isSelected ? 'ring-2 ring-[var(--tw-accent)] z-10' : ''
              }`}
            >
              <span aria-hidden="true">{style.symbol}</span>
            </button>
          );
        })}
      </div>

      {/* Selected Day Readout Strip */}
      {selectedCell && (
        <div
          key={selectedCell.date}
          data-testid="heatmap-day-inspector"
          className="telemetry-panel-reveal mt-2 px-2.5 py-1 rounded-lg bg-[var(--tw-surface-well)] border border-[var(--tw-card-border)] flex items-center justify-between gap-2 text-[10px]"
        >
          <span className="telemetry-mono font-semibold text-[var(--tw-text)]">
            {selectedCell.date}
          </span>
          <span className="text-[var(--tw-good)] font-semibold">{selectedCell.patternLabel}</span>
        </div>
      )}

      {/* Non-colour-only pattern legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 mt-2 text-[10px] text-[var(--tw-muted)]">
        <div className="flex items-center gap-2">
          <span>· 0</span>
          <span>▪ 1</span>
          <span>◆ 2–3</span>
          <span>✦ 4+</span>
        </div>
        {isEmptyHistory && (
          <span data-testid="heatmap-empty-note" className="font-medium text-[var(--tw-accent)]">
            Complete a plan action or quick-log below to start your streak
          </span>
        )}
      </div>
    </div>
  );
};

/** Memoized 35-day habit contribution heatmap grid component. */
export const StreakHeatmapVisual = memo(StreakHeatmapVisualInner);
export default StreakHeatmapVisual;
