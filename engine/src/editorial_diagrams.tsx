import React from 'react';
import { C, fontCss } from './theme';
import { useThemeFonts } from './fontContext';
import { clamp01, eased, easeInOutCubic, easeOutCubic, easeOutExpo, lerp } from './motion';
import { INK_PALETTE } from './editorial_vectors';

/* ------------------------------------------------------------------------- *
 * Editorial Diagrams & Glyph Anatomy Engine
 *
 * Reusable pure-vector visual-essay primitives:
 *   1. <ArchivalSlip>      : Borderless warm parchment citation slip (#E8DEC8)
 *   2. <GlyphAnatomy>      : Ligature merge (`p+s->$`, `e+t->&`), metathesis
 *                            arc hop (`thrid->third`), superscript compress
 *                            (`Numero->N°`), and calligraphic strikeout
 *   3. <SemanticLadder>    : Multi-stage meaning / vowel-shift evolution ladder
 *   4. <SundialArc>        : Classical Roman semicircular sundial (`I..XII`)
 *   5. <ConstellationPlot> : Connected star-constellation editorial diagram
 * ------------------------------------------------------------------------- */

/** Borderless warm archival citation slip (#E8DEC8) with italic quotation + source/year. */
export const ArchivalSlip: React.FC<{
  quote: string;
  source: string;
  f: number;
  at: number;
  width?: number;
  rotateDeg?: number;
  style?: React.CSSProperties;
}> = ({ quote, source, f, at, width = 760, rotateDeg = -0.8, style }) => {
  const TF = useThemeFonts();
  const p = eased(f, at, at + 22, easeOutExpo);
  if (p <= 0.005) return null;
  const dy = (1 - p) * 28;
  return (
    <div
      style={{
        width,
        padding: '32px 40px 28px',
        backgroundColor: '#E8DEC8',
        borderRadius: 4,
        opacity: p,
        transform: `translateY(${dy.toFixed(2)}px) rotate(${rotateDeg}deg)`,
        ...style,
      }}
    >
      <div
        style={{
          font: fontCss(TF.caption, 38),
          fontStyle: 'italic',
          lineHeight: 1.36,
          color: INK_PALETTE.ink,
          marginBottom: 14,
        }}
      >
        “{quote}”
      </div>
      <div
        style={{
          font: fontCss(TF.label, 20),
          letterSpacing: '0.14em',
          textTransform: 'uppercase',
          color: '#6C5944',
        }}
      >
        — {source}
      </div>
    </div>
  );
};

/**
 * Glyph Anatomy Engine — covers the 4 signature orthographic transformations
 * Signature linguistic glyph-anatomy micro-animations:
 *   - `merge`       : `left` + `right` slide together and cross-fade into `result` (e.g. `p + s -> $`, `e + t -> &`)
 *   - `hop`         : two adjacent letters swap via a parabolic arc (`thrid -> third`)
 *   - `superscript` : suffix shrinks and lifts to superscript (`Numero -> N°`, `pc -> %`)
 *   - `strike`      : crisp brick-red diagonal ink strikeout across archaic form
 */
export const GlyphAnatomy: React.FC<
  | {
      mode: 'merge';
      left: string;
      right: string;
      result: string;
      progress: number;
      size?: number;
      color?: string;
      accentColor?: string;
      style?: React.CSSProperties;
    }
  | {
      mode: 'hop';
      prefix: string;
      first: string;
      second: string;
      suffix: string;
      progress: number;
      size?: number;
      color?: string;
      accentColor?: string;
      style?: React.CSSProperties;
    }
  | {
      mode: 'superscript';
      base: string;
      midDrop: string;
      sup: string;
      progress: number;
      size?: number;
      color?: string;
      accentColor?: string;
      style?: React.CSSProperties;
    }
  | {
      mode: 'strike';
      text: string;
      progress: number;
      size?: number;
      color?: string;
      strikeColor?: string;
      style?: React.CSSProperties;
    }
> = (props) => {
  const TF = useThemeFonts();
  const size = props.size ?? 138;
  const color = props.color ?? INK_PALETTE.ink;
  const p = clamp01(props.progress);
  const baseFont: React.CSSProperties = {
    font: fontCss(TF.display, size),
    lineHeight: 1.0,
    color,
    userSelect: 'none',
  };

  if (props.mode === 'merge') {
    const accent = props.accentColor ?? INK_PALETTE.red;
    const converge = easeOutCubic(clamp01(p * 1.6));
    const srcAlpha = 1 - easeOutCubic(clamp01((p - 0.44) / 0.14));
    const reveal = easeOutCubic(clamp01((p - 0.54) / 0.28));
    const spread = (1 - converge) * size * 1.15;
    return (
      <div
        style={{
          position: 'relative',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          minWidth: size * 3.0,
          height: size * 1.25,
          ...props.style,
        }}
      >
        <span
          style={{
            ...baseFont,
            position: 'absolute',
            whiteSpace: 'nowrap',
            transform: `translateX(${(-spread).toFixed(1)}px)`,
            opacity: srcAlpha,
          }}
        >
          {props.left}
        </span>
        <span
          style={{
            ...baseFont,
            position: 'absolute',
            whiteSpace: 'nowrap',
            transform: `translateX(${spread.toFixed(1)}px)`,
            opacity: srcAlpha,
            color: accent,
          }}
        >
          {props.right}
        </span>
        <span
          style={{
            ...baseFont,
            position: 'absolute',
            whiteSpace: 'nowrap',
            color: accent,
            opacity: reveal,
            transform: `scale(${lerp(0.84, 1.0, reveal).toFixed(3)})`,
          }}
        >
          {props.result}
        </span>
      </div>
    );
  }

  if (props.mode === 'hop') {
    const accent = props.accentColor ?? INK_PALETTE.red;
    const t = easeOutCubic(p);
    const charW = size * 0.42;
    const arcY = -Math.sin(t * Math.PI) * size * 0.56;
    const x1 = lerp(0, charW, t);
    const x2 = lerp(0, -charW, t);
    return (
      <div style={{ display: 'inline-flex', alignItems: 'baseline', ...baseFont, ...props.style }}>
        <span>{props.prefix}</span>
        <span
          style={{
            display: 'inline-block',
            color: accent,
            transform: `translate(${x1.toFixed(1)}px, ${arcY.toFixed(1)}px)`,
          }}
        >
          {props.first}
        </span>
        <span
          style={{
            display: 'inline-block',
            transform: `translateX(${x2.toFixed(1)}px)`,
          }}
        >
          {props.second}
        </span>
        <span>{props.suffix}</span>
      </div>
    );
  }

  if (props.mode === 'superscript') {
    const accent = props.accentColor ?? INK_PALETTE.red;
    const t = easeOutCubic(p);
    const midWidth = (1 - t) * props.midDrop.length * size * 0.52;
    return (
      <div style={{ display: 'inline-flex', alignItems: 'baseline', ...baseFont, ...props.style }}>
        <span>{props.base}</span>
        <span
          style={{
            display: 'inline-block',
            overflow: 'hidden',
            maxWidth: `${midWidth.toFixed(1)}px`,
            opacity: 1 - t,
            whiteSpace: 'nowrap',
          }}
        >
          {props.midDrop}
        </span>
        <span
          style={{
            display: 'inline-block',
            color: t > 0.35 ? accent : color,
            transformOrigin: 'left bottom',
            transform: `translateY(${(-t * size * 0.36).toFixed(1)}px) scale(${lerp(1.0, 0.56, t).toFixed(3)})`,
          }}
        >
          {props.sup}
        </span>
      </div>
    );
  }

  // mode === 'strike'
  const strikeColor = props.strikeColor ?? INK_PALETTE.red;
  return (
    <div style={{ position: 'relative', display: 'inline-block', ...baseFont, ...props.style }}>
      <span style={{ opacity: lerp(1, 0.45, p) }}>{props.text}</span>
      {p > 0.01 ? (
        <svg
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            overflow: 'visible',
            pointerEvents: 'none',
          }}
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
        >
          <path
            d="M -4 72 L 104 28"
            fill="none"
            stroke={strikeColor}
            strokeWidth={7}
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            pathLength={1}
            strokeDasharray="1 1"
            strokeDashoffset={1 - easeOutCubic(p)}
          />
        </svg>
      ) : null}
    </div>
  );
};

/** Multi-stage semantic / phonetic evolution ladder (#38 silly, #42 time). */
export const SemanticLadder: React.FC<{
  steps: readonly { label: string; era?: string; highlight?: boolean }[];
  progress: number;
  width?: number;
  style?: React.CSSProperties;
}> = ({ steps, progress, width = 820, style }) => {
  const TF = useThemeFonts();
  const p = clamp01(progress);
  const n = steps.length;
  if (n === 0) return null;
  const lineW = width - 80;
  return (
    <div style={{ width, position: 'relative', ...style }}>
      <svg width={width} height={54} viewBox={`0 0 ${width} 54`} style={{ display: 'block', overflow: 'visible' }}>
        <line
          x1={40}
          y1={27}
          x2={40 + lineW * easeOutCubic(p)}
          y2={27}
          stroke={INK_PALETTE.ink}
          strokeWidth={3.2}
          strokeLinecap="round"
        />
        {steps.map((s, idx) => {
          const frac = n === 1 ? 0.5 : idx / (n - 1);
          const cx = 40 + frac * lineW;
          const nodeP = clamp01((p - frac * 0.72) / 0.28);
          if (nodeP <= 0.01) return null;
          return (
            <circle
              key={idx}
              cx={cx}
              cy={27}
              r={(s.highlight ? 11 : 7) * easeOutCubic(nodeP)}
              fill={s.highlight ? INK_PALETTE.red : INK_PALETTE.paper}
              stroke={s.highlight ? INK_PALETTE.red : INK_PALETTE.ink}
              strokeWidth={3.2}
            />
          );
        })}
      </svg>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8 }}>
        {steps.map((s, idx) => {
          const frac = n === 1 ? 0.5 : idx / (n - 1);
          const nodeP = easeOutCubic(clamp01((p - frac * 0.72) / 0.28));
          return (
            <div
              key={idx}
              style={{
                width: Math.floor(width / n),
                textAlign: 'center',
                opacity: nodeP,
                transform: `translateY(${((1 - nodeP) * 12).toFixed(1)}px)`,
              }}
            >
              <div
                style={{
                  font: fontCss(TF.caption, s.highlight ? 32 : 26),
                  fontStyle: s.highlight ? 'italic' : 'normal',
                  color: s.highlight ? INK_PALETTE.red : INK_PALETTE.ink,
                }}
              >
                {s.label}
              </div>
              {s.era ? (
                <div style={{ font: fontCss(TF.label, 16), letterSpacing: '0.1em', color: C.muted, marginTop: 4 }}>
                  {s.era}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
};

/** Classical Roman semicircular sundial arc (`I..XII`, #29 noon motif). */
export const SundialArc: React.FC<{
  radius?: number;
  hourIndex?: number; // 0..11 (I..XII)
  progress?: number;
  accentColor?: string;
  style?: React.CSSProperties;
}> = ({ radius = 260, hourIndex = 8, progress = 1, accentColor = INK_PALETTE.red, style }) => {
  const TF = useThemeFonts();
  const romans = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
  const p = clamp01(progress);
  const cx = radius + 60;
  const cy = radius + 60;
  const W = (radius + 60) * 2;
  const H = radius + 100;
  const targetAngle = Math.PI + (clamp01(hourIndex / 11) * Math.PI);
  const curAngle = Math.PI + easeOutCubic(p) * (targetAngle - Math.PI);

  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ display: 'block', overflow: 'visible', ...style }}>
      <path
        d={`M ${cx - radius} ${cy} A ${radius} ${radius} 0 0 1 ${cx + radius} ${cy}`}
        fill="none"
        stroke={INK_PALETTE.ink}
        strokeWidth={3.5}
        pathLength={1}
        strokeDasharray="1 1"
        strokeDashoffset={1 - easeOutCubic(p)}
      />
      <line x1={cx - radius - 20} y1={cy} x2={cx + radius + 20} y2={cy} stroke={INK_PALETTE.ink} strokeWidth={2.5} opacity={0.5} />
      {romans.map((num, idx) => {
        const a = Math.PI + (idx / 11) * Math.PI;
        const tx1 = cx + Math.cos(a) * (radius - 12);
        const ty1 = cy + Math.sin(a) * (radius - 12);
        const tx2 = cx + Math.cos(a) * (radius + 10);
        const ty2 = cy + Math.sin(a) * (radius + 10);
        const lx = cx + Math.cos(a) * (radius + 36);
        const ly = cy + Math.sin(a) * (radius + 36);
        const isSel = idx === hourIndex;
        return (
          <g key={num} opacity={p}>
            <line x1={tx1} y1={ty1} x2={tx2} y2={ty2} stroke={isSel ? accentColor : INK_PALETTE.ink} strokeWidth={isSel ? 4 : 2.2} />
            <text
              x={lx}
              y={ly + 6}
              textAnchor="middle"
              fill={isSel ? accentColor : INK_PALETTE.ink}
              style={{ font: fontCss(TF.label, isSel ? 24 : 18) }}
            >
              {num}
            </text>
          </g>
        );
      })}
      {/* Gnomon pointer */}
      <line
        x1={cx}
        y1={cy}
        x2={cx + Math.cos(curAngle) * (radius - 22)}
        y2={cy + Math.sin(curAngle) * (radius - 22)}
        stroke={accentColor}
        strokeWidth={4.5}
        strokeLinecap="round"
      />
      <circle cx={cx} cy={cy} r={8} fill={accentColor} />
    </svg>
  );
};

/** Connected editorial star constellation diagram (#49 bear / Ursa Major, #52 flu). */
export const ConstellationPlot: React.FC<{
  stars: readonly { x: number; y: number; r?: number; label?: string }[];
  edges: readonly [number, number][];
  width?: number;
  height?: number;
  progress?: number;
  color?: string;
  starColor?: string;
  style?: React.CSSProperties;
}> = ({
  stars,
  edges,
  width = 760,
  height = 460,
  progress = 1,
  color = INK_PALETTE.ink,
  starColor = INK_PALETTE.red,
  style,
}) => {
  const TF = useThemeFonts();
  const p = clamp01(progress);
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ display: 'block', overflow: 'visible', ...style }}>
      {edges.map(([i, j], idx) => {
        const a = stars[i];
        const b = stars[j];
        if (!a || !b) return null;
        const segP = easeOutCubic(clamp01((p - (idx / Math.max(1, edges.length)) * 0.55) / 0.45));
        if (segP <= 0.01) return null;
        return (
          <line
            key={idx}
            x1={a.x}
            y1={a.y}
            x2={lerp(a.x, b.x, segP)}
            y2={lerp(a.y, b.y, segP)}
            stroke={color}
            strokeWidth={2.4}
            strokeDasharray="6 6"
            opacity={0.72}
          />
        );
      })}
      {stars.map((s, idx) => {
        const sp = easeOutCubic(clamp01((p - (idx / Math.max(1, stars.length)) * 0.4) / 0.35));
        if (sp <= 0.01) return null;
        return (
          <g key={idx} opacity={sp}>
            <circle cx={s.x} cy={s.y} r={(s.r ?? 6.5) * sp} fill={starColor} />
            {s.label ? (
              <text
                x={s.x}
                y={s.y - 16}
                textAnchor="middle"
                fill={color}
                style={{ font: fontCss(TF.label, 18), letterSpacing: '0.08em' }}
              >
                {s.label}
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
};

/**
 * Dip-pen archival mercury thermometer / scale gauge.
 * Supports both classic (0 bottom -> 100 top) and inverted (100 bottom -> 0 top) scales.
 */
export const ThermometerGauge: React.FC<{
  level?: number;
  minLabel?: string;
  maxLabel?: string;
  ticks?: readonly string[];
  inverted?: boolean;
  height?: number;
  width?: number;
  mercuryColor?: string;
  inkColor?: string;
  style?: React.CSSProperties;
}> = ({
  level = 0.65,
  minLabel = '0',
  maxLabel = '100',
  ticks = ['0', '20', '40', '60', '80', '100'],
  inverted = false,
  height = 480,
  width = 320,
  mercuryColor = INK_PALETTE.red,
  inkColor = INK_PALETTE.ink,
  style,
}) => {
  const TF = useThemeFonts();
  const p = clamp01(level);
  const cx = 110;
  const topY = 38;
  const bulbR = 30;
  const tubeW = 26;
  const bulbCy = height - bulbR - 18;
  const tubeBot = bulbCy - bulbR + 8;
  const tubeH = tubeBot - topY;
  const fillH = Math.max(8, tubeH * p);
  const fillTop = tubeBot - fillH;

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ display: 'block', overflow: 'visible', ...style }}>
      <rect
        x={cx - tubeW / 2}
        y={topY}
        width={tubeW}
        height={tubeH + 14}
        rx={tubeW / 2}
        fill="#FAF4E6"
        stroke={inkColor}
        strokeWidth={6}
      />
      <circle cx={cx} cy={bulbCy} r={bulbR} fill="#FAF4E6" stroke={inkColor} strokeWidth={6} />
      <rect
        x={cx - (tubeW - 10) / 2}
        y={fillTop}
        width={tubeW - 10}
        height={fillH + 12}
        rx={6}
        fill={mercuryColor}
      />
      <circle cx={cx} cy={bulbCy} r={bulbR - 7} fill={mercuryColor} />
      {ticks.map((lbl, idx) => {
        const frac = ticks.length <= 1 ? 0.5 : idx / (ticks.length - 1);
        const y = inverted ? lerp(topY + 18, tubeBot - 16, frac) : lerp(tubeBot - 16, topY + 18, frac);
        const isEdge = idx === 0 || idx === ticks.length - 1;
        return (
          <g key={idx}>
            <line
              x1={cx - tubeW / 2 - 20}
              y1={y}
              x2={cx - tubeW / 2 - 4}
              y2={y}
              stroke={inkColor}
              strokeWidth={isEdge ? 3.5 : 2.2}
            />
            <text
              x={cx - tubeW / 2 - 28}
              y={y + 6}
              textAnchor="end"
              fill={inkColor}
              style={{ font: fontCss(TF.numeral, isEdge ? 22 : 18) }}
            >
              {lbl}
            </text>
          </g>
        );
      })}
      <text
        x={cx + tubeW / 2 + 24}
        y={topY + 24}
        fill={inkColor}
        style={{ font: fontCss(TF.caption, 24), fontStyle: 'italic' }}
      >
        {inverted ? minLabel : maxLabel}
      </text>
      <text
        x={cx + tubeW / 2 + 24}
        y={tubeBot - 10}
        fill={inkColor}
        style={{ font: fontCss(TF.caption, 24), fontStyle: 'italic' }}
      >
        {inverted ? maxLabel : minLabel}
      </text>
    </svg>
  );
};

export interface EquationToken {
  id: string;
  text: string;
  accent?: boolean;
  strike?: boolean;
  sup?: string;
  color?: string;
}

export interface EquationStage {
  at: number;
  label?: string;
  tokens: readonly EquationToken[];
  note?: string;
  morphFrames?: number;
}

const estimateTokenWidth = (tok: EquationToken, fontSize: number): number => {
  const base = [...tok.text].reduce((acc, ch) => {
    if ('iIl1|· '.includes(ch)) return acc + fontSize * 0.34;
    if ('+=−-×÷→↔'.includes(ch)) return acc + fontSize * 0.62;
    if ('mMwW'.includes(ch)) return acc + fontSize * 0.78;
    return acc + fontSize * 0.56;
  }, 0);
  return base + (tok.sup ? tok.sup.length * fontSize * 0.34 : 0) + fontSize * 0.24;
};

const layoutEquationSlots = (
  tokens: readonly EquationToken[],
  fontSize: number,
  gap: number,
): Map<string, { cx: number; w: number }> => {
  const widths = tokens.map((t) => estimateTokenWidth(t, fontSize));
  const totalW = widths.reduce((a, b) => a + b, 0) + Math.max(0, tokens.length - 1) * gap;
  let cursor = -totalW / 2;
  const map = new Map<string, { cx: number; w: number }>();
  tokens.forEach((tok, idx) => {
    const w = widths[idx];
    map.set(tok.id, { cx: cursor + w / 2, w });
    cursor += w + gap;
  });
  return map;
};

/**
 * Animated algebraic / phonetic equation balancer.
 * Shared tokens track horizontally by `id` across stages via cubic ease-in-out
 * motion while dropped terms softly rise/cancel with calligraphic strike lines.
 */
export const EquationMorph: React.FC<{
  stages: readonly EquationStage[];
  f: number;
  centerX?: number;
  y?: number;
  fontSize?: number;
  gap?: number;
  inkColor?: string;
  accentColor?: string;
  style?: React.CSSProperties;
}> = ({
  stages,
  f,
  centerX = 540,
  y = 920,
  fontSize = 92,
  gap = 12,
  inkColor = INK_PALETTE.ink,
  accentColor = INK_PALETTE.red,
  style,
}) => {
  const TF = useThemeFonts();
  if (!stages.length || f < stages[0].at - 4) return null;

  let idx = 0;
  for (let i = 0; i < stages.length; i++) {
    if (f >= stages[i].at) idx = i;
  }

  const curr = stages[idx];
  const prev = idx > 0 ? stages[idx - 1] : null;
  const morphDur = curr.morphFrames ?? 34;
  const p = prev ? eased(f, curr.at, curr.at + morphDur, easeInOutCubic) : 1;
  const rawEnter = eased(f, stages[0].at, stages[0].at + 20, easeOutCubic);

  const currSlots = layoutEquationSlots(curr.tokens, fontSize, gap);
  const prevSlots = prev ? layoutEquationSlots(prev.tokens, fontSize, gap) : currSlots;
  const currById = new Map(curr.tokens.map((t) => [t.id, t]));
  const prevIds = prev ? new Set(prev.tokens.map((t) => t.id)) : new Set(curr.tokens.map((t) => t.id));

  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        top: y - fontSize * 1.4,
        height: fontSize * 3.1,
        pointerEvents: 'none',
        opacity: rawEnter,
        ...style,
      }}
    >
      {curr.label ? (
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            textAlign: 'center',
            font: fontCss(TF.label, 20),
            letterSpacing: '0.16em',
            textTransform: 'uppercase',
            color: C.inkSoft,
            opacity: clamp01(p * 1.4),
          }}
        >
          {curr.label}
        </div>
      ) : null}

      {prev && p < 0.99
        ? prev.tokens
            .filter((t) => !currById.has(t.id))
            .map((tok) => {
              const slot = prevSlots.get(tok.id);
              if (!slot) return null;
              const fade = 1 - clamp01(p * 1.6);
              if (fade <= 0.01) return null;
              const dy = -p * 30;
              const col = tok.color ?? (tok.accent ? accentColor : inkColor);
              return (
                <div
                  key={`out_${tok.id}`}
                  style={{
                    position: 'absolute',
                    left: centerX + slot.cx - slot.w / 2,
                    top: fontSize * 0.65 + dy,
                    width: slot.w,
                    textAlign: 'center',
                    font: fontCss(TF.display, fontSize),
                    fontStyle: 'italic',
                    color: col,
                    opacity: fade,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {tok.text}
                  {tok.sup ? (
                    <sup style={{ fontSize: Math.round(fontSize * 0.52), verticalAlign: 'super' }}>{tok.sup}</sup>
                  ) : null}
                </div>
              );
            })
        : null}

      {curr.tokens.map((tok) => {
        const cSlot = currSlots.get(tok.id)!;
        const pSlot = prevSlots.get(tok.id);
        const kept = prev && prevIds.has(tok.id) && pSlot;
        const cx = kept ? lerp(pSlot.cx, cSlot.cx, p) : cSlot.cx;
        const dy = kept || !prev ? 0 : lerp(26, 0, p);
        const op = kept || !prev ? 1 : clamp01((p - 0.12) * 1.4);
        const col = tok.color ?? (tok.accent ? accentColor : inkColor);
        const strikeP = tok.strike ? clamp01((p - 0.35) / 0.45) : 0;

        return (
          <div
            key={tok.id}
            style={{
              position: 'absolute',
              left: centerX + cx - cSlot.w / 2,
              top: fontSize * 0.65 + dy,
              width: cSlot.w,
              textAlign: 'center',
              font: fontCss(TF.display, fontSize),
              fontStyle: 'italic',
              color: col,
              opacity: op,
              whiteSpace: 'nowrap',
            }}
          >
            {tok.text}
            {tok.sup ? (
              <sup style={{ fontSize: Math.round(fontSize * 0.52), verticalAlign: 'super' }}>{tok.sup}</sup>
            ) : null}
            {strikeP > 0.01 ? (
              <svg
                width={cSlot.w}
                height={fontSize * 1.15}
                viewBox={`0 0 ${cSlot.w} ${fontSize * 1.15}`}
                style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}
              >
                <line
                  x1={cSlot.w * 0.08}
                  y1={fontSize * 0.85}
                  x2={lerp(cSlot.w * 0.08, cSlot.w * 0.92, strikeP)}
                  y2={lerp(fontSize * 0.85, fontSize * 0.25, strikeP)}
                  stroke={accentColor}
                  strokeWidth={6}
                  strokeLinecap="round"
                />
              </svg>
            ) : null}
          </div>
        );
      })}

      <div
        style={{
          position: 'absolute',
          left: centerX - 240,
          width: 480,
          top: fontSize * 1.98,
          height: 2,
          backgroundColor: `${C.inkSoft}55`,
        }}
      />
      {curr.note ? (
        <div
          style={{
            position: 'absolute',
            left: 96,
            right: 96,
            top: fontSize * 2.15,
            textAlign: 'center',
            font: fontCss(TF.caption, 28),
            fontStyle: 'italic',
            color: C.inkSoft,
            opacity: clamp01(p * 1.5),
          }}
        >
          {curr.note}
        </div>
      ) : null}
    </div>
  );
};
