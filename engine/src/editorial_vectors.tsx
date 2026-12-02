import React from 'react';
import { clamp01 } from './motion';
import { useThemeFonts } from './fontContext';

/* ------------------------------------------------------------------------- *
 * Editorial Typographic & Symbol Vector Primitives (Pure SVG)
 *
 * Strictly symbolic/typographic primitives that shine in native vector code:
 *   - <PronunciationWave> : phonetic audio-waveform squiggle
 *   - <TallyMarks>        : hand-scratched 5-bar tally clusters (`|||||`)
 *   - <EtymologyBracket>  : architectural root bracket (`quarant`[ine] -> `40`)
 *
 * Complex illustrations (characters, props, ships, architecture) must ALWAYS
 * come from high-craft AI / human artwork -> clean vectorization / matting,
 * never hand-coded `<rect>`/`<ellipse>` geometry.
 * ------------------------------------------------------------------------- */

export const INK_PALETTE = {
  paper: '#F5E9CF',
  paperSoft: '#F2EAD9',
  navy: '#2B445E',
  navyNight: '#1D334A',
  navyWater: '#253E57',
  red: '#B53E24',
  ochre: '#D8A860',
  ink: '#241A12',
  cream: '#FAF4E6',
  glowGold: '#F4C96B',
} as const;

/** Signature phonetic audio-waveform squiggle (`knight / Knecht` motif). */
export const PronunciationWave: React.FC<{
  width?: number;
  height?: number;
  color?: string;
  progress?: number;
  seed?: number;
  style?: React.CSSProperties;
}> = ({ width = 340, height = 56, color = INK_PALETTE.red, progress = 1, seed = 1, style }) => {
  const p = clamp01(progress);
  if (p <= 0.005) return null;
  const pts = 56;
  const midY = height / 2;
  const parts: string[] = [];
  for (let i = 0; i <= pts; i++) {
    const t = i / pts;
    const x = t * width;
    const env1 = Math.exp(-Math.pow((t - 0.24) / 0.14, 2));
    const env2 = Math.exp(-Math.pow((t - 0.66) / 0.13, 2)) * 1.15;
    const env = Math.max(0.14, env1 * 0.78 + env2);
    const wave =
      Math.sin(t * 58 + seed * 2.1) * 0.6 +
      Math.cos(t * 112 + seed * 4.7) * 0.4;
    const y = midY + wave * env * (height * 0.42);
    parts.push(`${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      style={{ display: 'block', overflow: 'visible', ...style }}
    >
      <path
        d={parts.join(' ')}
        fill="none"
        stroke={color}
        strokeWidth={3.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength={1}
        strokeDasharray="1 1"
        strokeDashoffset={1 - p}
      />
    </svg>
  );
};

/** Hand-scratched 5-bar tally clusters (`|||||` with diagonal strike) that draw stroke-by-stroke. */
export const TallyMarks: React.FC<{
  count: number;
  progress?: number;
  color?: string;
  barHeight?: number;
  gap?: number;
  clusterGap?: number;
  strokeWidth?: number;
  cols?: number;
  style?: React.CSSProperties;
}> = ({
  count,
  progress = 1,
  color = INK_PALETTE.ink,
  barHeight = 36,
  gap = 9,
  clusterGap = 18,
  strokeWidth = 3.4,
  cols = 8,
  style,
}) => {
  const shown = Math.max(0, Math.min(count, Math.round(count * clamp01(progress))));
  const clusters = Math.ceil(count / 5);
  const clusterW = gap * 3 + 10;
  const rows = Math.ceil(clusters / cols);
  const totalW = Math.min(clusters, cols) * (clusterW + clusterGap) - clusterGap + 12;
  const totalH = rows * (barHeight + 16);

  const strokes: React.ReactNode[] = [];
  for (let i = 0; i < shown; i++) {
    const cIdx = Math.floor(i / 5);
    const inC = i % 5;
    const col = cIdx % cols;
    const row = Math.floor(cIdx / cols);
    const ox = 6 + col * (clusterW + clusterGap);
    const oy = 6 + row * (barHeight + 16);
    const jitter = ((i * 17) % 5) - 2;
    if (inC < 4) {
      const x = ox + inC * gap;
      strokes.push(
        <line
          key={i}
          x1={x + jitter * 0.4}
          y1={oy + (i % 2)}
          x2={x - jitter * 0.3}
          y2={oy + barHeight - ((i + 1) % 2)}
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
        />,
      );
    } else {
      strokes.push(
        <line
          key={i}
          x1={ox - 5}
          y1={oy + barHeight * 0.78}
          x2={ox + 3 * gap + 6}
          y2={oy + barHeight * 0.22}
          stroke={color}
          strokeWidth={strokeWidth * 1.05}
          strokeLinecap="round"
        />,
      );
    }
  }
  return (
    <svg width={totalW} height={totalH} viewBox={`0 0 ${totalW} ${totalH}`} style={{ display: 'block', ...style }}>
      {strokes}
    </svg>
  );
};

/** Architectural etymology root bracket (`quarant`[ine] -> `40`). */
export const EtymologyBracket: React.FC<{
  root: string;
  suffix: string;
  label: string;
  fontFamily?: string;
  size?: number;
  progress?: number;
  dark?: boolean;
  style?: React.CSSProperties;
}> = ({
  root,
  suffix,
  label,
  fontFamily,
  size = 112,
  progress = 1,
  dark = false,
  style,
}) => {
  const TF = useThemeFonts();
  const resolvedFont = fontFamily ?? `"${TF.display.family}", Georgia, serif`;
  const p = clamp01(progress);
  const rootColor = dark ? INK_PALETTE.cream : INK_PALETTE.ink;
  const suffixColor = dark ? 'rgba(250, 244, 230, 0.36)' : 'rgba(36, 26, 18, 0.28)';
  const bracketW = Math.round(root.length * size * 0.45);
  return (
    <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start', ...style }}>
      <div style={{ width: bracketW, textAlign: 'center', marginBottom: 6, opacity: p }}>
        <div
          style={{
            fontFamily: resolvedFont,
            fontSize: Math.round(size * 0.56),
            fontWeight: 500,
            color: INK_PALETTE.red,
            lineHeight: 1.0,
            marginBottom: 8,
          }}
        >
          {label}
        </div>
        <svg width={bracketW} height={22} viewBox={`0 0 ${bracketW} 22`} style={{ display: 'block' }}>
          <path
            d={`M 4 20 L 4 6 L ${bracketW - 4} 6 L ${bracketW - 4} 20`}
            fill="none"
            stroke={INK_PALETTE.red}
            strokeWidth={5.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength={1}
            strokeDasharray="1 1"
            strokeDashoffset={1 - p}
          />
        </svg>
      </div>
      <div style={{ fontFamily: resolvedFont, fontSize: size, fontWeight: 500, lineHeight: 1.0, letterSpacing: '-0.01em' }}>
        <span style={{ color: rootColor }}>{root}</span>
        <span style={{ color: suffixColor }}>{suffix}</span>
      </div>
    </div>
  );
};
