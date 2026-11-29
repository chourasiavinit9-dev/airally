/**
 * Accessible precision SVG charts (`ArcRiskGauge` and `ConfidenceLineChart`) combining strokes,
 * fills, markers, and diagonal hatch patterns so risk bands stay clear in AAA and colour-blind modes.
 */
import { useId, useState } from 'react';

interface ArcRiskGaugeProps {
  value: number;
  max: number;
  displayValue: string;
  statusLabel: string;
  statusTone: 'safe' | 'moderate' | 'high' | 'severe';
  caption: string;
  ticks?: number[];
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const start = polarToCartesian(cx, cy, r, startAngle);
  const end = polarToCartesian(cx, cy, r, endAngle);
  const largeArcFlag = Math.abs(endAngle - startAngle) > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArcFlag} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

/**
 * Accessible semicircular segmented risk gauge.
 * Does NOT rely on colour alone: includes LOW / MOD / HIGH zone labels along the arc,
 * a geometric pointer marker at the exact value angle, and a non-colour symbol in the status label.
 */
export function ArcRiskGauge({
  value,
  max,
  displayValue,
  statusLabel,
  statusTone,
  caption,
  ticks = [0, 20, 40, 60, 80, 100],
}: ArcRiskGaugeProps) {
  const cx = 160;
  const cy = 148;
  const radius = 104;
  const clamped = Math.max(0, Math.min(max, value));
  const ratio = max > 0 ? clamped / max : 0;
  const sweepAngle = 180 + ratio * 180; // 180 (left) -> 360 (right)
  const pointerPos = polarToCartesian(cx, cy, radius, Math.min(359.5, Math.max(180.5, sweepAngle)));

  const toneStyles = {
    safe: {
      stroke: '#047857',
      symbol: '✓',
      text: 'text-emerald-800 dark:text-emerald-300',
      box: 'bg-emerald-500/12 border-emerald-700/45',
    },
    moderate: {
      stroke: '#B45309',
      symbol: '◆',
      text: 'text-amber-800 dark:text-amber-300',
      box: 'bg-amber-500/12 border-amber-700/45',
    },
    high: {
      stroke: '#C2410C',
      symbol: '▲',
      text: 'text-orange-800 dark:text-orange-300',
      box: 'bg-orange-500/12 border-orange-700/45',
    },
    severe: {
      stroke: '#B91C1C',
      symbol: '■',
      text: 'text-red-800 dark:text-red-300',
      box: 'bg-red-500/12 border-red-700/45',
    },
  }[statusTone];

  const zoneLabels = [
    { text: 'LOW', angle: 214 },
    { text: 'MOD', angle: 279 },
    { text: 'HIGH', angle: 333 },
  ];

  return (
    <div className="flex flex-col items-center text-center">
      <svg
        viewBox="0 0 320 182"
        className="w-full max-w-[310px] overflow-visible"
        role="img"
        aria-label={`${statusLabel}: ${displayValue} out of ${max}`}
      >
        {/* 3 segmented background zones separated by white/gap dividers */}
        <path
          d={describeArc(cx, cy, radius, 180, 250)}
          fill="none"
          stroke="currentColor"
          className="text-teal-600/22 dark:text-teal-400/24"
          strokeWidth="22"
          strokeLinecap="butt"
        />
        <path
          d={describeArc(cx, cy, radius, 253, 305)}
          fill="none"
          stroke="currentColor"
          className="text-amber-600/22 dark:text-amber-400/24"
          strokeWidth="22"
          strokeLinecap="butt"
        />
        <path
          d={describeArc(cx, cy, radius, 308, 360)}
          fill="none"
          stroke="currentColor"
          className="text-rose-600/22 dark:text-rose-400/24"
          strokeWidth="22"
          strokeLinecap="butt"
        />

        {/* Active inner progress sweep */}
        {ratio > 0.01 && (
          <path
            d={describeArc(cx, cy, radius, 180, Math.min(359.8, sweepAngle))}
            fill="none"
            stroke={toneStyles.stroke}
            strokeWidth="8"
            strokeLinecap="round"
          />
        )}

        {/* Geometric pointer marker on exact current reading */}
        <circle
          cx={pointerPos.x}
          cy={pointerPos.y}
          r="7"
          fill="#FFFFFF"
          stroke={toneStyles.stroke}
          strokeWidth="3.5"
        />

        {/* Zone text labels inside inner arc so meaning never relies on colour alone */}
        {zoneLabels.map((z) => {
          const p = polarToCartesian(cx, cy, radius - 22, z.angle);
          return (
            <text
              key={z.text}
              x={p.x}
              y={p.y + 3}
              textAnchor="middle"
              className="fill-[var(--text-muted)] text-[9px] font-bold tracking-wider"
            >
              {z.text}
            </text>
          );
        })}

        {/* Outer scale ticks */}
        {ticks.map((tick) => {
          const tRatio = max > 0 ? tick / max : 0;
          const angle = 180 + tRatio * 180;
          const inner = polarToCartesian(cx, cy, radius + 14, angle);
          const outer = polarToCartesian(cx, cy, radius + 25, angle);
          return (
            <g key={tick}>
              <line
                x1={inner.x}
                y1={inner.y}
                x2={polarToCartesian(cx, cy, radius + 18, angle).x}
                y2={polarToCartesian(cx, cy, radius + 18, angle).y}
                stroke="currentColor"
                className="text-slate-500/75"
                strokeWidth="1.2"
              />
              <text
                x={outer.x}
                y={outer.y + 3}
                textAnchor="middle"
                className="fill-[var(--text-muted)] text-[10px] font-mono-tabular font-medium"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {/* Centered bold numeric readout */}
        <text
          x={cx}
          y={cy - 6}
          textAnchor="middle"
          className="fill-[var(--text-primary)] text-[34px] font-bold font-mono-tabular"
        >
          {displayValue}
        </text>
      </svg>

      <div
        className={`mt-1 inline-flex items-center gap-1.5 px-3.5 py-1 rounded-lg border text-xs font-bold ${toneStyles.box} ${toneStyles.text}`}
      >
        <span aria-hidden="true">{toneStyles.symbol}</span>
        <span>{statusLabel}</span>
      </div>
      <p className="mt-2.5 text-xs text-[var(--text-secondary)] max-w-xs leading-relaxed">
        {caption}
      </p>
    </div>
  );
}

/** Single data point rendered on the baseline-vs-plan exposure trajectory chart. */
export interface ConfidencePoint {
  label: string;
  baseline: number;
  scenarioMid: number;
  scenarioLow: number;
  scenarioHigh: number;
}

interface ConfidenceLineChartProps {
  points: ConfidencePoint[];
  unit: string;
  baselineLabel?: string;
  scenarioLabel?: string;
  bandLabel?: string;
}

/**
 * Accessible Baseline vs. Scenario line chart with hatched + shaded Low–High confidence band.
 * Does NOT rely on colour alone:
 * - Confidence band uses a diagonal SVG hatch pattern + tint
 * - Baseline uses a dashed stroke + square markers (■)
 * - Scenario uses a solid stroke + circle markers (●)
 */
export function ConfidenceLineChart({
  points,
  unit,
  baselineLabel = 'Usual Baseline',
  scenarioLabel = 'Your Plan',
  bandLabel = 'Low–High Range',
}: ConfidenceLineChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const patternId = useId().replace(/:/g, '');

  if (points.length === 0) return null;

  const W = 680;
  const H = 244;
  const padL = 56;
  const padR = 18;
  const padT = 18;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const allVals = points.flatMap((p) => [p.baseline, p.scenarioLow, p.scenarioHigh, p.scenarioMid]);
  const maxVal = Math.max(10, Math.ceil((Math.max(...allVals) * 1.12) / 10) * 10);
  const minVal = 0;

  const xFor = (i: number) =>
    points.length === 1 ? padL + plotW / 2 : padL + (i / (points.length - 1)) * plotW;
  const yFor = (v: number) => padT + plotH - ((v - minVal) / (maxVal - minVal)) * plotH;

  const upperPath = points.map(
    (p, i) => `${xFor(i).toFixed(1)},${yFor(p.scenarioHigh).toFixed(1)}`,
  );
  const lowerPath = [...points].reverse().map((p, revIdx) => {
    const i = points.length - 1 - revIdx;
    return `${xFor(i).toFixed(1)},${yFor(p.scenarioLow).toFixed(1)}`;
  });
  const bandPoints = [...upperPath, ...lowerPath].join(' ');

  const baselineLine = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(p.baseline).toFixed(1)}`)
    .join(' ');

  const scenarioLine = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i).toFixed(1)} ${yFor(p.scenarioMid).toFixed(1)}`)
    .join(' ');

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((r) => Math.round(minVal + r * (maxVal - minVal)));
  const activePoint = hoverIdx !== null ? points[hoverIdx] : null;
  const labelStep = Math.max(1, Math.ceil(points.length / 6));
  const markerStep = Math.max(1, Math.floor(points.length / 10));

  return (
    <div className="space-y-2.5">
      {/* Shape + Line-Style + Colour Legend & Live Inspector */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-4 text-[var(--text-secondary)]">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-3.5 h-2.5 rounded-sm border border-sky-600/60 inline-block"
              style={{
                backgroundImage:
                  'repeating-linear-gradient(-45deg, rgba(2,132,199,0.28) 0 2px, transparent 2px 5px)',
              }}
              aria-hidden="true"
            />
            {bandLabel}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="font-mono-tabular text-[10px] text-sky-700 dark:text-sky-400"
              aria-hidden="true"
            >
              --■--
            </span>
            {baselineLabel}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="font-mono-tabular text-[10px] text-emerald-700 dark:text-emerald-400"
              aria-hidden="true"
            >
              —●—
            </span>
            {scenarioLabel}
          </span>
        </div>

        {activePoint && (
          <div className="font-mono-tabular text-[11px] text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-lg px-2.5 py-1">
            <strong>{activePoint.label}</strong> · Base {activePoint.baseline.toFixed(1)} {unit} →
            Plan{' '}
            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
              {activePoint.scenarioLow.toFixed(1)}–{activePoint.scenarioHigh.toFixed(1)} {unit}
            </span>
          </div>
        )}
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full min-w-[440px] h-auto select-none"
          onMouseLeave={() => setHoverIdx(null)}
          role="img"
          aria-label={`${baselineLabel} versus ${scenarioLabel} chart in ${unit}`}
        >
          <defs>
            <pattern
              id={`hatch-${patternId}`}
              width="6"
              height="6"
              patternTransform="rotate(45 0 0)"
              patternUnits="userSpaceOnUse"
            >
              <rect width="6" height="6" fill="rgba(2, 132, 199, 0.11)" />
              <line
                x1="0"
                y1="0"
                x2="0"
                y2="6"
                stroke="rgba(2, 132, 199, 0.30)"
                strokeWidth="1.4"
              />
            </pattern>
          </defs>

          {/* Horizontal gridlines & Y-axis labels */}
          {yTicks.map((tick) => {
            const y = yFor(tick);
            return (
              <g key={tick}>
                <line
                  x1={padL}
                  y1={y}
                  x2={W - padR}
                  y2={y}
                  stroke="currentColor"
                  className="text-slate-400/45 dark:text-slate-700/60"
                  strokeWidth="1"
                />
                <text
                  x={padL - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  className="fill-[var(--text-muted)] text-[10px] font-mono-tabular"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {/* Hatched + shaded Low–High uncertainty polygon */}
          <polygon
            points={bandPoints}
            fill={`url(#hatch-${patternId})`}
            stroke="rgba(2, 132, 199, 0.35)"
            strokeWidth="0.8"
          />

          {/* Dashed Baseline curve */}
          <path
            d={baselineLine}
            fill="none"
            stroke="#0369A1"
            strokeWidth="2.1"
            strokeDasharray="5 4"
            opacity="0.9"
          />

          {/* Solid Scenario curve */}
          <path d={scenarioLine} fill="none" stroke="#047857" strokeWidth="2.6" />

          {/* Shape markers (■ on baseline, ● on scenario) + hover hit strips */}
          {points.map((p, i) => {
            const x = xFor(i);
            const yBase = yFor(p.baseline);
            const yPlan = yFor(p.scenarioMid);
            const isHovered = hoverIdx === i;
            const showMarker = isHovered || i % markerStep === 0 || i === points.length - 1;
            return (
              <g key={`${p.label}-${i}`}>
                {isHovered && (
                  <line
                    x1={x}
                    y1={padT}
                    x2={x}
                    y2={H - padB}
                    stroke="#0369A1"
                    strokeWidth="1.2"
                    strokeDasharray="3 3"
                  />
                )}
                {showMarker && (
                  <rect
                    x={x - (isHovered ? 3.5 : 2.5)}
                    y={yBase - (isHovered ? 3.5 : 2.5)}
                    width={isHovered ? 7 : 5}
                    height={isHovered ? 7 : 5}
                    fill="#0369A1"
                    stroke="#FFFFFF"
                    strokeWidth="1"
                  />
                )}
                <circle
                  cx={x}
                  cy={yPlan}
                  r={isHovered ? 4.5 : 3}
                  fill="#047857"
                  stroke="#FFFFFF"
                  strokeWidth="1.2"
                />
                <rect
                  x={x - plotW / Math.max(2, points.length * 2)}
                  y={padT}
                  width={plotW / Math.max(1, points.length)}
                  height={plotH}
                  fill="transparent"
                  className="cursor-pointer"
                  onMouseEnter={() => setHoverIdx(i)}
                  onClick={() => setHoverIdx(i)}
                />
                {i % labelStep === 0 && (
                  <text
                    x={x}
                    y={H - 10}
                    textAnchor="middle"
                    className="fill-[var(--text-muted)] text-[10px] font-mono-tabular"
                  >
                    {p.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
