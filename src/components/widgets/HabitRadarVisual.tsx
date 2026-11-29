/**
 * SVG 5-axis clean-air habit balance radar visualization (Ventilation, Mask, Cooking,
 * Commute, Community) lazily loaded by `StreakBalanceWidget`.
 */
import React, { memo, useId, useState } from 'react';
import type { HabitAxis, RadarAxisScore } from '../../lib/habits.ts';

interface HabitRadarVisualProps {
  scores: RadarAxisScore[];
  onSelectAxis?: (axis: HabitAxis) => void;
}

const HabitRadarVisualInner: React.FC<HabitRadarVisualProps> = ({ scores, onSelectAxis }) => {
  const uid = useId().replace(/:/g, '');
  const [activeAxis, setActiveAxis] = useState<HabitAxis | null>(null);

  const size = 190;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 58;
  const count = Math.max(3, scores.length);

  const pointFor = (index: number, fraction: number): [number, number] => {
    const angle = (Math.PI * 2 * index) / count - Math.PI / 2;
    const r = radius * Math.max(0, Math.min(1, fraction));
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  };

  const ringLevels = [0.33, 0.66, 1.0];

  const polygonPoints = scores
    .map((item, idx) => {
      const [x, y] = pointFor(idx, Math.max(0.06, item.score));
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const activeScore = activeAxis ? (scores.find((s) => s.axis === activeAxis) ?? null) : null;

  return (
    <div className="flex flex-col items-center justify-center w-full">
      <svg
        viewBox={`0 0 ${size} ${size}`}
        className="w-full max-w-[200px] h-auto overflow-visible"
        role="img"
        aria-label="5-axis clean air habit balance radar chart"
        data-testid="habit-radar-svg"
        onMouseLeave={() => setActiveAxis(null)}
      >
        <defs>
          <radialGradient id={`${uid}-radar-glow`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--tw-good)" stopOpacity="0.24" />
            <stop offset="100%" stopColor="var(--tw-good)" stopOpacity="0.02" />
          </radialGradient>
          <linearGradient id={`${uid}-radar-sweep`} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="var(--tw-good)" stopOpacity="0" />
            <stop offset="100%" stopColor="var(--tw-good)" stopOpacity="0.34" />
          </linearGradient>
        </defs>

        {/* Soft ambient radial disc */}
        <circle cx={cx} cy={cy} r={radius + 6} fill={`url(#${uid}-radar-glow)`} />

        {/* Subtle rotating telemetry radar sweep wedge (disabled in prefers-reduced-motion) */}
        <g className="telemetry-radar-sweep pointer-events-none" aria-hidden="true">
          <path
            d={`M ${cx} ${cy} L ${cx} ${cy - radius} A ${radius} ${radius} 0 0 1 ${cx + radius * 0.52} ${cy - radius * 0.85} Z`}
            fill={`url(#${uid}-radar-sweep)`}
          />
          <line
            x1={cx}
            y1={cy}
            x2={cx}
            y2={cy - radius}
            stroke="var(--tw-good)"
            strokeOpacity="0.45"
            strokeWidth={1}
          />
        </g>

        {/* Concentric pentagon rings */}
        {ringLevels.map((lvl) => {
          const pts = Array.from({ length: count }, (_, idx) => {
            const [x, y] = pointFor(idx, lvl);
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          }).join(' ');
          return (
            <polygon
              key={lvl}
              points={pts}
              fill="none"
              stroke="var(--tw-grid-line)"
              strokeWidth={1}
            />
          );
        })}

        {/* Axis spokes & interactive labels */}
        {scores.map((item, idx) => {
          const [ex, ey] = pointFor(idx, 1);
          const [lx, ly] = pointFor(idx, 1.32);
          const anchor = Math.abs(lx - cx) < 10 ? 'middle' : lx > cx ? 'start' : 'end';
          const isActive = activeAxis === item.axis;
          return (
            <g
              key={item.axis}
              className="cursor-pointer"
              onMouseEnter={() => setActiveAxis(item.axis)}
              onClick={() => {
                setActiveAxis(item.axis);
                onSelectAxis?.(item.axis);
              }}
            >
              <line
                x1={cx}
                y1={cy}
                x2={ex}
                y2={ey}
                stroke={isActive ? 'var(--tw-good)' : 'var(--tw-grid-line)'}
                strokeWidth={isActive ? 1.5 : 1}
                style={{ transition: 'stroke 160ms ease' }}
              />
              <text
                x={lx}
                y={ly}
                textAnchor={anchor}
                dominantBaseline="middle"
                fill={isActive ? 'var(--tw-text)' : 'var(--tw-muted)'}
                fontSize="8.5"
                fontWeight={isActive ? '700' : '600'}
                style={{ transition: 'fill 160ms ease' }}
              >
                {item.label}
              </text>
            </g>
          );
        })}

        {/* Animated Data Polygon */}
        <polygon
          data-testid="habit-radar-polygon"
          points={polygonPoints}
          fill="var(--tw-good)"
          fillOpacity="0.28"
          stroke="var(--tw-good)"
          strokeWidth={1.8}
          className="telemetry-radar-bloom"
          style={{ transition: 'all 340ms cubic-bezier(0.16, 1, 0.3, 1)' }}
        />

        {/* Interactive Vertex Dots */}
        {scores.map((item, idx) => {
          const [vx, vy] = pointFor(idx, Math.max(0.06, item.score));
          const isActive = activeAxis === item.axis;
          return (
            <circle
              key={item.axis}
              data-testid={`radar-point-${item.axis}`}
              data-score={item.score}
              cx={vx}
              cy={vy}
              r={isActive ? 4.8 : 3.2}
              fill="var(--tw-good)"
              stroke="var(--tw-canvas)"
              strokeWidth={1.3}
              className="cursor-pointer"
              style={{ transition: 'all 260ms cubic-bezier(0.16, 1, 0.3, 1)' }}
              onMouseEnter={() => setActiveAxis(item.axis)}
              onClick={() => {
                setActiveAxis(item.axis);
                onSelectAxis?.(item.axis);
              }}
            >
              <title>{`${item.label}: ${item.percent}%`}</title>
            </circle>
          );
        })}
      </svg>

      {/* Compact Axis Score Readout */}
      <div className="h-5 flex items-center justify-center text-[10px] telemetry-mono">
        {activeScore ? (
          <span
            key={activeScore.axis}
            data-testid="radar-active-readout"
            className="telemetry-panel-reveal text-[var(--tw-good)] font-bold"
          >
            {activeScore.label}: {activeScore.percent}%
          </span>
        ) : (
          <span className="text-[var(--tw-muted)]">Tap any axis to log +1</span>
        )}
      </div>

      {/* Visually hidden accessible data table of exact 5-axis scores */}
      <table className="sr-only" data-testid="habit-radar-table">
        <caption>Clean-air habit balance scores across five routines</caption>
        <thead>
          <tr>
            <th scope="col">Habit</th>
            <th scope="col">Score</th>
          </tr>
        </thead>
        <tbody>
          {scores.map((item) => (
            <tr key={item.axis}>
              <th scope="row">{item.label}</th>
              <td>{item.percent}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

/** Memoized 5-axis clean-air habit radar SVG component. */
export const HabitRadarVisual = memo(HabitRadarVisualInner);
export default HabitRadarVisual;
