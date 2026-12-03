import React from 'react';
import { AbsoluteFill, Img, staticFile } from 'remotion';
import { C, VELLUM_HEIGHT, VELLUM_WIDTH } from './theme';
import { clamp01, eased, easeInOutCubic, easeOutCubic, lerp, SPRING, springAt } from './motion';

/**
 * Shared reusable 60fps kinetic & compositing primitives for `vellum_9x16`.
 */

export const ActLayer: React.FC<{
  f: number;
  from: number;
  to: number;
  totalFrames: number;
  fadeIn?: number;
  fadeOut?: number;
  children: React.ReactNode;
}> = ({ f, from, to, totalFrames, fadeIn = 14, fadeOut = 14, children }) => {
  if (f < from - 4 || f > to + fadeOut + 4) return null;
  const inP = from === 0 ? 1 : eased(f, from, from + fadeIn, easeOutCubic);
  const outP = to >= totalFrames ? 1 : 1 - eased(f, to - fadeOut, to + 6, easeOutCubic);
  const op = clamp01(inP * outP);
  if (op <= 0.003) return null;
  return <AbsoluteFill style={{ opacity: op }}>{children}</AbsoluteFill>;
};

export interface VellumCamKey {
  f: number;
  lon: number;
  lat: number;
  scale: number;
  centerY?: number;
}

export const sampleCamera = (
  f: number,
  keys: readonly VellumCamKey[],
): { lon: number; lat: number; scale: number; centerY: number } => {
  if (f <= keys[0].f) {
    return { lon: keys[0].lon, lat: keys[0].lat, scale: keys[0].scale, centerY: keys[0].centerY ?? 920 };
  }
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (f <= b.f) {
      const t = eased(f, a.f, b.f, easeInOutCubic);
      return {
        lon: lerp(a.lon, b.lon, t),
        lat: lerp(a.lat, b.lat, t),
        scale: lerp(a.scale, b.scale, t),
        centerY: lerp(a.centerY ?? 920, b.centerY ?? 920, t),
      };
    }
  }
  const last = keys[keys.length - 1];
  return { lon: last.lon, lat: last.lat, scale: last.scale, centerY: last.centerY ?? 920 };
};

/**
 * Tactile 60fps floating/settling wrapper for static dip-pen cutouts so props never sit dead.
 */
export const LivingCutout: React.FC<{
  src: string;
  f: number;
  at?: number;
  amplitudeY?: number;
  amplitudeX?: number;
  amplitudeDeg?: number;
  breatheScale?: number;
  opacity?: number;
  style?: React.CSSProperties;
}> = ({
  src,
  f,
  at = 0,
  amplitudeY = 3.6,
  amplitudeX = 1.8,
  amplitudeDeg = 0.85,
  breatheScale = 0.009,
  opacity = 1,
  style,
}) => {
  const sp = at <= 0 ? 1 : springAt(f, at, SPRING.gentle);
  const floatY = Math.sin(f * 0.044) * amplitudeY;
  const floatX = Math.sin(f * 0.027 + 0.8) * amplitudeX;
  const tilt = Math.cos(f * 0.032) * amplitudeDeg;
  const breath = 1 + Math.sin(f * 0.038 + 0.4) * breatheScale;
  return (
    <div
      style={{
        opacity: clamp01(sp * 1.4) * opacity,
        transform: `translate(${floatX.toFixed(2)}px, ${((1 - sp) * 24 + floatY).toFixed(2)}px) rotate(${tilt.toFixed(2)}deg) scale(${((0.94 + 0.06 * sp) * breath).toFixed(4)})`,
        pointerEvents: 'none',
        ...style,
      }}
    >
      <Img src={staticFile(src)} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
    </div>
  );
};

/**
 * Calligraphic word-synced highlight stroke (underline, oval circle loop, margin bracket, or translucent wash).
 */
export const InkHighlight: React.FC<{
  f: number;
  at: number;
  x: number;
  y: number;
  width: number;
  height?: number;
  variant?: 'underline' | 'circle' | 'bracket' | 'wash';
  color?: string;
  strokeWidth?: number;
  drawFrames?: number;
  opacity?: number;
}> = ({
  f,
  at,
  x,
  y,
  width,
  height = 72,
  variant = 'underline',
  color = C.red,
  strokeWidth = 4.5,
  drawFrames = 22,
  opacity = 0.9,
}) => {
  const p = eased(f, at, at + Math.max(4, drawFrames), easeOutCubic);
  if (p <= 0.005) return null;
  const pad = 28;
  const w = width + pad * 2;
  const h = height + pad * 2;
  // Subtle organic hand-drawn micro-breathe once drawn
  const settled = p > 0.9 ? Math.sin(f * 0.05) * 0.03 : 0;

  let pathD = '';
  if (variant === 'circle') {
    const cx = w / 2;
    const cy = h / 2;
    const rx = width * 0.56;
    const ry = height * 0.58;
    pathD = `M ${(cx - rx * 0.85).toFixed(1)} ${(cy - ry * 0.45).toFixed(1)} C ${(cx - rx * 0.15).toFixed(1)} ${(cy - ry * 1.12).toFixed(1)}, ${(cx + rx * 1.05).toFixed(1)} ${(cy - ry * 0.85).toFixed(1)}, ${(cx + rx * 0.98).toFixed(1)} ${(cy + ry * 0.12).toFixed(1)} C ${(cx + rx * 0.88).toFixed(1)} ${(cy + ry * 1.05).toFixed(1)}, ${(cx - rx * 0.92).toFixed(1)} ${(cy + ry * 0.95).toFixed(1)}, ${(cx - rx * 1.02).toFixed(1)} ${(cy - ry * 0.08).toFixed(1)} C ${(cx - rx * 1.06).toFixed(1)} ${(cy - ry * 0.62).toFixed(1)}, ${(cx - rx * 0.55).toFixed(1)} ${(cy - ry * 0.82).toFixed(1)}, ${(cx - rx * 0.25).toFixed(1)} ${(cy - ry * 0.78).toFixed(1)}`;
  } else if (variant === 'bracket') {
    pathD = `M ${(pad + 18).toFixed(1)} ${pad.toFixed(1)} L ${pad.toFixed(1)} ${pad.toFixed(1)} L ${pad.toFixed(1)} ${(h - pad).toFixed(1)} L ${(pad + 18).toFixed(1)} ${(h - pad).toFixed(1)}`;
  } else {
    const base = pad + height * 0.88;
    pathD = `M ${pad.toFixed(1)} ${base.toFixed(1)} Q ${(w * 0.48).toFixed(1)} ${(base - 7).toFixed(1)}, ${(w - pad).toFixed(1)} ${(base - 2).toFixed(1)}`;
  }

  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      style={{
        position: 'absolute',
        left: x - pad,
        top: y - pad,
        overflow: 'visible',
        pointerEvents: 'none',
        opacity: opacity + settled,
      }}
    >
      {variant === 'wash' ? (
        <rect
          x={pad}
          y={pad + height * 0.16}
          width={width * p}
          height={height * 0.74}
          rx={6}
          fill={color}
          opacity={0.18}
        />
      ) : (
        <path
          d={pathD}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          pathLength={1}
          strokeDasharray="1 1"
          strokeDashoffset={1 - p}
        />
      )}
    </svg>
  );
};

/**
 * Radiating concentric acoustic/emphasis rings fired on spoken hit frames.
 */
export const AcousticRipple: React.FC<{
  f: number;
  at: number;
  cx: number;
  cy: number;
  maxRadius?: number;
  rings?: number;
  durationFrames?: number;
  color?: string;
  strokeWidth?: number;
  elliptical?: number;
}> = ({
  f,
  at,
  cx,
  cy,
  maxRadius = 110,
  rings = 3,
  durationFrames = 44,
  color = C.red,
  strokeWidth = 2.6,
  elliptical = 1,
}) => {
  if (f < at || f > at + durationFrames + rings * 8) return null;
  return (
    <svg
      width={VELLUM_WIDTH}
      height={VELLUM_HEIGHT}
      viewBox={`0 0 ${VELLUM_WIDTH} ${VELLUM_HEIGHT}`}
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
    >
      {Array.from({ length: rings }).map((_, i) => {
        const start = at + i * 7;
        const p = eased(f, start, start + durationFrames, easeOutCubic);
        if (p <= 0.005 || p >= 0.995) return null;
        const rx = lerp(16, maxRadius + i * 16, p);
        const ry = rx * elliptical;
        const op = (1 - p) * (0.72 - i * 0.14);
        return (
          <ellipse
            key={i}
            cx={cx}
            cy={cy}
            rx={rx}
            ry={ry}
            fill="none"
            stroke={color}
            strokeWidth={Math.max(1.0, strokeWidth * (1 - p * 0.45))}
            opacity={op}
          />
        );
      })}
    </svg>
  );
};

/**
 * Articulated anchor dot + elbow hairline leader + archival label pop synced to a beat/word.
 */
export const CalloutPointer: React.FC<{
  f: number;
  at: number;
  dotX: number;
  dotY: number;
  elbowX: number;
  elbowY: number;
  endX: number;
  label: string;
  color?: string;
  align?: 'left' | 'right';
}> = ({
  f,
  at,
  dotX,
  dotY,
  elbowX,
  elbowY,
  endX,
  label,
  color = C.redText,
  align = 'right',
}) => {
  const dotSp = springAt(f, at, SPRING.bounce);
  if (dotSp <= 0.005) return null;
  const lineP = eased(f, at + 5, at + 22, easeOutCubic);
  const tagSp = springAt(f, at + 14, SPRING.snappy);
  const d = `M ${dotX} ${dotY} L ${elbowX} ${elbowY} L ${endX} ${elbowY}`;
  return (
    <>
      <svg
        width={VELLUM_WIDTH}
        height={VELLUM_HEIGHT}
        viewBox={`0 0 ${VELLUM_WIDTH} ${VELLUM_HEIGHT}`}
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
      >
        <path
          d={d}
          fill="none"
          stroke={color}
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
          pathLength={1}
          strokeDasharray="1 1"
          strokeDashoffset={1 - lineP}
          opacity={0.86}
        />
        <circle cx={dotX} cy={dotY} r={5.5 * clamp01(dotSp)} fill={color} />
        <circle
          cx={dotX}
          cy={dotY}
          r={lerp(6, 17, eased(f, at, at + 24, easeOutCubic))}
          fill="none"
          stroke={color}
          strokeWidth={1.6}
          opacity={(1 - eased(f, at, at + 24, easeOutCubic)) * 0.75}
        />
      </svg>
      {tagSp > 0.01 ? (
        <div
          style={{
            position: 'absolute',
            left: align === 'right' ? endX + 12 : undefined,
            right: align === 'left' ? VELLUM_WIDTH - endX + 12 : undefined,
            top: elbowY - 30,
            fontFamily: '"IBM Plex Mono", "Courier New", monospace',
            fontWeight: 500,
            fontSize: 21,
            letterSpacing: '0.12em',
            textTransform: 'uppercase',
            color,
            opacity: clamp01(tagSp * 1.4),
            transform: `translateX(${((1 - tagSp) * (align === 'right' ? 14 : -14)).toFixed(1)}px)`,
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
          }}
        >
          {label}
        </div>
      ) : null}
    </>
  );
};

/**
 * Symmetric letterpress ornament hairline expanding smoothly from a center diamond.
 */
export const TactileRule: React.FC<{
  f: number;
  at: number;
  cx: number;
  y: number;
  width?: number;
  color?: string;
  opacity?: number;
}> = ({ f, at, cx, y, width = 560, color = C.rule, opacity = 0.82 }) => {
  const p = eased(f, at, at + 26, easeOutCubic);
  if (p <= 0.005) return null;
  const half = (width / 2) * p;
  return (
    <svg
      width={VELLUM_WIDTH}
      height={24}
      viewBox={`0 0 ${VELLUM_WIDTH} 24`}
      style={{ position: 'absolute', left: 0, top: y - 12, pointerEvents: 'none', opacity }}
    >
      <line x1={cx - half} y1={12} x2={cx - 10} y2={12} stroke={color} strokeWidth={1.6} />
      <line x1={cx + 10} y1={12} x2={cx + half} y2={12} stroke={color} strokeWidth={1.6} />
      <polygon
        points={`${cx},7 ${cx + 5},12 ${cx},17 ${cx - 5},12`}
        fill="none"
        stroke={color}
        strokeWidth={1.5}
        transform={`scale(${p.toFixed(3)})`}
        style={{ transformOrigin: `${cx}px 12px` }}
      />
    </svg>
  );
};

/**
 * Depth-layered parallax wrapper so foreground props and background motifs drift independently.
 */
export const ParallaxLayer: React.FC<{
  f: number;
  depth?: number;
  driftX?: number;
  driftY?: number;
  children: React.ReactNode;
}> = ({ f, depth = 1, driftX = 4.5, driftY = 3.0, children }) => {
  const dx = Math.sin(f * 0.022 + depth) * driftX * depth;
  const dy = Math.cos(f * 0.018 + depth * 1.4) * driftY * depth;
  return (
    <AbsoluteFill style={{ transform: `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px)` }}>
      {children}
    </AbsoluteFill>
  );
};

/**
 * Smooth 60fps sunlit vellum sheen slowly gliding across bare paper (zero H.264 noise shimmer).
 */
export const DeskPaperSheen: React.FC<{
  f: number;
  opacity?: number;
}> = ({ f, opacity = 0.14 }) => {
  const sweep = (Math.sin(f * 0.017) * 0.5 + 0.5) * 60 + 20;
  return (
    <AbsoluteFill
      style={{
        pointerEvents: 'none',
        opacity,
        background: `linear-gradient(122deg, rgba(255,250,240,0) ${sweep - 18}%, rgba(255,250,240,0.75) ${sweep}%, rgba(255,250,240,0) ${sweep + 18}%)`,
      }}
    />
  );
};

/**
 * Deterministic floating chalk/crystal/parchment dust motes at 60fps.
 */
export const ChalkMotes: React.FC<{
  f: number;
  cx: number;
  cy: number;
  spreadX: number;
  spreadY: number;
  count?: number;
  opacity?: number;
  fill?: string;
  stroke?: string;
}> = ({
  f,
  cx,
  cy,
  spreadX,
  spreadY,
  count = 16,
  opacity = 1,
  fill = '#FFFFFF',
  stroke = 'rgba(199, 184, 158, 0.45)',
}) => {
  if (opacity <= 0.01) return null;
  return (
    <svg
      width={VELLUM_WIDTH}
      height={VELLUM_HEIGHT}
      viewBox={`0 0 ${VELLUM_WIDTH} ${VELLUM_HEIGHT}`}
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none', opacity }}
    >
      {Array.from({ length: count }).map((_, i) => {
        const seed = (i + 1) * 37.3;
        const baseX = cx + Math.sin(seed * 1.7) * 0.5 * spreadX;
        const speed = 0.45 + (i % 5) * 0.18;
        const phase = ((f * speed + i * 29) % 180) / 180;
        const x = baseX + Math.sin(f * 0.035 + i * 1.3) * 18;
        const y = cy + spreadY * 0.45 - phase * spreadY;
        const r = 3.5 + (i % 4) * 2.2;
        const alpha = Math.sin(phase * Math.PI) * 0.72;
        return (
          <circle
            key={i}
            cx={x}
            cy={y}
            r={r}
            fill={fill}
            stroke={stroke}
            strokeWidth={1}
            opacity={alpha}
          />
        );
      })}
    </svg>
  );
};

/**
 * Standardized feathered readability scrim for DualSubtitleBar (bottom) or EditorialHeader (top).
 */
export const EditorialScrim: React.FC<{
  edge: 'top' | 'bottom';
  height?: number;
  tone?: 'paper' | 'night';
}> = ({ edge, height = 360, tone = 'paper' }) => {
  const rgb = tone === 'night' ? '14,32,66' : '246,238,225';
  const hex = tone === 'night' ? '#0E2042' : C.paper;
  const dir = edge === 'bottom' ? '0deg' : '180deg';
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        [edge]: 0,
        height,
        background: `linear-gradient(${dir}, ${hex} 0%, rgba(${rgb},0.96) 56%, rgba(${rgb},0) 100%)`,
        pointerEvents: 'none',
      }}
    />
  );
};
