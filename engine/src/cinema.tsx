import React from 'react';
import { AbsoluteFill, Img, staticFile, useVideoConfig } from 'remotion';
import { C, fontProps, VELLUM_HEIGHT, VELLUM_WIDTH } from './theme';
import { useThemeFonts } from './fontContext';
import { INK_BLEED_FILTER, INK_SOFT_FILTER } from './grain';
import { clamp01, easeInOutCubic, easeOutExpo, eased, lerp, SPRING, springAt } from './motion';

/* ------------------------------------------------------------------------- *
 * Vellum Studio — Cinema Motion-Graphics Component Library
 *
 * Six reusable 60fps programmatic motion primitives that elevate pure-code
 * Remotion scenes to handcrafted editorial motion-graphics quality:
 *   1. <CameraRig>        — Documentary slow push-in + subtle organic drift
 *   2. <MotionTransition> — Whip-pan, ink-wipe, circular iris Match-Cut & breath fade
 *   3. <AmbientParticles> — Deterministic dust motes, drifting tea leaves, sea mist, sparks
 *   4. <InkUnderline>     — Tapered dip-pen calligraphic flourish with ink-bleed edge
 *   5. <LetterpressStamp> — Physical woodblock/metal-type impact stamp with multiply ink
 *   6. <LivingProp>       — Multiply-blended dip-pen cutout with 12fps cel-step life modes
 * ------------------------------------------------------------------------- */

/**
 * Documentary virtual camera: one-directional dolly (push/pull) plus optional pan.
 *
 * The move is MONOTONIC — it travels one way and stops, like a real dolly. A tiny
 * linear `creep` keeps running after the eased move lands so the frame is never
 * perfectly frozen (a frozen frame is what reads as a slide deck).
 *
 * `driftAmp` (default 0) adds a sinusoidal hand-held breathe. It is OFF by default
 * on purpose: an earlier build defaulted it to 2.5 and the resulting oscillation
 * read as the whole picture shaking rather than as a camera move.
 */
export const CameraRig: React.FC<{
  f: number;
  from: number;
  to: number;
  startScale?: number;
  endScale?: number;
  startX?: number;
  endX?: number;
  startY?: number;
  endY?: number;
  /** Amplitude of the sinusoidal hand-held breathe, in px. 0 = pure dolly (default). */
  driftAmp?: number;
  /** Extra travel across the whole shot, on top of the eased move. */
  creep?: number;
  origin?: string;
  children: React.ReactNode;
}> = ({
  f,
  from,
  to,
  startScale = 1.0,
  endScale = 1.04,
  startX = 0,
  endX = 0,
  startY = 0,
  endY = 0,
  driftAmp = 0,
  creep = 0.015,
  origin = '50% 50%',
  children,
}) => {
  const t = eased(f, from, Math.max(from + 1, to), easeInOutCubic);
  const elapsed = Math.max(0, f - from);
  // Creep is normalised over the SHOT's own length, not a fixed rate.
  // A fixed rate hit +14% on a 4s shot and cropped right-aligned type; capping it
  // at an absolute value made the frame freeze again once the cap was reached.
  // Spreading a fixed 1.5% / 4px budget across the whole shot keeps the frame
  // alive for its entire duration without ever drifting far enough to crop.
  const shotLen = Math.max(1, to - from);
  const creepP = Math.min(1, elapsed / shotLen);
  const sc = lerp(startScale, endScale, t) + creepP * creep;
  const panDirX = Math.sign(endX - startX || 0);
  const panDirY = Math.sign(endY - startY || 0);
  const dx = lerp(startX, endX, t) + creepP * 4 * panDirX + Math.sin(f * 0.024) * driftAmp;
  const dy = lerp(startY, endY, t) + creepP * 4 * panDirY + Math.cos(f * 0.019 + 0.7) * (driftAmp * 0.8);
  const rot = driftAmp === 0 ? 0 : Math.sin(f * 0.015) * (driftAmp * 0.08);

  return (
    <AbsoluteFill
      style={{
        transformOrigin: origin,
        transform: `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px) scale(${sc.toFixed(5)}) rotate(${rot.toFixed(3)}deg)`,
      }}
    >
      {children}
    </AbsoluteFill>
  );
};

export type TransitionKind =
  | 'fade'
  | 'whipLeft'
  | 'whipRight'
  | 'whipUp'
  | 'iris'
  | 'inkWipe'
  | 'brickWipe'
  | 'pageTurn';

/** Cinema scene transition wrapper (replaces flat opacity crossfades with directional momentum). */
export const MotionTransition: React.FC<{
  f: number;
  from: number;
  to: number;
  totalFrames?: number;
  enter?: TransitionKind;
  exit?: 'fade' | 'whipLeft' | 'whipRight';
  enterFrames?: number;
  exitFrames?: number;
  children: React.ReactNode;
}> = ({
  f,
  from,
  to,
  totalFrames = Infinity,
  enter = 'fade',
  exit = 'fade',
  enterFrames = 20,
  exitFrames = 14,
  children,
}) => {
  if (f < from - 2 || f > to + exitFrames + 2) return null;

  const pIn =
    from === 0
      ? 1
      : eased(
          f,
          from,
          from + enterFrames,
          enter === 'brickWipe' || enter === 'pageTurn' ? easeInOutCubic : easeOutExpo,
        );
  const pOut = to >= totalFrames ? 0 : eased(f, to - exitFrames, to + 2, easeInOutCubic);

  let opacity = clamp01(
    (enter === 'iris' || enter === 'inkWipe' || enter === 'brickWipe' || enter === 'pageTurn'
      ? Math.min(1, pIn * 3.5)
      : pIn) *
      (1 - pOut),
  );
  if (from === 0) opacity = 1 - pOut;
  if (opacity <= 0.002) return null;

  let tx = 0;
  let ty = 0;
  let sc = 1;
  let blurPx = 0;
  let clipPath: string | undefined;
  let overlayEffect: React.ReactNode = null;

  if (from > 0 && pIn < 0.999) {
    if (enter === 'whipLeft') {
      tx += (1 - pIn) * 320;
      blurPx += (1 - pIn) * 7;
    } else if (enter === 'whipRight') {
      tx -= (1 - pIn) * 320;
      blurPx += (1 - pIn) * 7;
    } else if (enter === 'whipUp') {
      ty += (1 - pIn) * 210;
      blurPx += (1 - pIn) * 5;
    } else if (enter === 'iris') {
      const rPct = lerp(4, 118, pIn);
      clipPath = `circle(${rPct.toFixed(1)}% at 50% 50%)`;
    } else if (enter === 'inkWipe') {
      const x1 = lerp(-24, 126, pIn);
      const x2 = lerp(-44, 114, pIn);
      clipPath = `polygon(0% 0%, ${x1.toFixed(1)}% 0%, ${x2.toFixed(1)}% 100%, 0% 100%)`;
    } else if (enter === 'brickWipe') {
      const xTop = lerp(-18, 128, pIn);
      const xBot = lerp(-42, 108, pIn);
      clipPath = `polygon(0% 0%, ${xTop.toFixed(1)}% 0%, ${xBot.toFixed(1)}% 100%, 0% 100%)`;
      const bTopL = Math.max(0, xTop - 8);
      const bBotL = Math.max(0, xBot - 8);
      overlayEffect = (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            backgroundColor: C.red,
            pointerEvents: 'none',
            clipPath: `polygon(${bTopL.toFixed(1)}% 0%, ${xTop.toFixed(1)}% 0%, ${xBot.toFixed(1)}% 100%, ${bBotL.toFixed(1)}% 100%)`,
          }}
        />
      );
    } else if (enter === 'pageTurn') {
      const edgeX = lerp(104, -6, pIn);
      clipPath = `polygon(${Math.max(0, edgeX).toFixed(1)}% 0%, 100% 0%, 100% 100%, ${Math.max(0, edgeX).toFixed(1)}% 100%)`;
      overlayEffect = (
        <div
          style={{
            position: 'absolute',
            left: `${edgeX.toFixed(2)}%`,
            top: 0,
            bottom: 0,
            width: 56,
            background:
              'linear-gradient(90deg, rgba(36,24,17,0.22) 0%, rgba(255,248,234,0.45) 45%, rgba(36,24,17,0.06) 100%)',
            pointerEvents: 'none',
          }}
        />
      );
    } else {
      sc = lerp(0.988, 1.0, pIn);
    }
  }

  if (to < totalFrames && pOut > 0.001) {
    if (exit === 'whipLeft') {
      tx -= pOut * 280;
      blurPx += pOut * 6;
    } else if (exit === 'whipRight') {
      tx += pOut * 280;
      blurPx += pOut * 6;
    }
  }

  return (
    <AbsoluteFill
      style={{
        opacity,
        clipPath,
        transform: `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px) scale(${sc.toFixed(4)})`,
        filter: blurPx > 0.25 ? `blur(${blurPx.toFixed(2)}px)` : undefined,
      }}
    >
      {children}
      {overlayEffect}
    </AbsoluteFill>
  );
};

/** Subtle atmospheric secondary-motion particles (dust motes, tea leaves, maritime wind, lantern sparks). */
export const AmbientParticles: React.FC<{
  f: number;
  preset?: 'dust' | 'leaves' | 'seaMist' | 'sparks';
  count?: number;
  color?: string;
  opacity?: number;
}> = ({ f, preset = 'dust', count = 14, color, opacity = 0.42 }) => {
  if (opacity <= 0.01) return null;

  return (
    <svg
      width={VELLUM_WIDTH}
      height={VELLUM_HEIGHT}
      viewBox={`0 0 ${VELLUM_WIDTH} ${VELLUM_HEIGHT}`}
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none', opacity }}
    >
      {Array.from({ length: count }, (_, i) => {
        const seed = i * 37.3 + 11.7;
        const speed = 0.0018 + (i % 5) * 0.00055;
        const phase = ((f * speed + (i * 0.137) % 1) % 1 + 1) % 1;

        if (preset === 'seaMist') {
          const x = lerp(1140, -140, phase);
          const y = 260 + ((seed * 73) % 1240) + Math.sin(f * 0.03 + i) * 16;
          const len = 56 + (i % 4) * 28;
          return (
            <path
              key={i}
              d={`M ${x.toFixed(1)} ${y.toFixed(1)} Q ${(x + len * 0.5).toFixed(1)} ${(y - 10).toFixed(1)}, ${(x + len).toFixed(1)} ${y.toFixed(1)}`}
              fill="none"
              stroke={color || '#5B7082'}
              strokeWidth={1.8}
              strokeLinecap="round"
              opacity={Math.sin(phase * Math.PI) * 0.55}
            />
          );
        }

        if (preset === 'leaves') {
          const x = ((seed * 97) % 980) + 50 + Math.sin(f * 0.028 + i * 1.9) * 44;
          const y = lerp(140, 1760, phase);
          const rot = f * (0.9 + (i % 3) * 0.4) + i * 55;
          const sc = 0.75 + (i % 3) * 0.25;
          return (
            <g
              key={i}
              transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rot.toFixed(1)}) scale(${sc.toFixed(2)})`}
              opacity={Math.sin(phase * Math.PI) * 0.65}
            >
              <path
                d="M -10 0 Q 0 -7 10 0 Q 0 7 -10 0 Z"
                fill={color || '#7A8B4B'}
                stroke="#241811"
                strokeWidth={1.2}
              />
            </g>
          );
        }

        if (preset === 'sparks') {
          const x = ((seed * 83) % 960) + 60 + Math.sin(f * 0.04 + i * 2.1) * 26;
          const y = lerp(1640, 260, phase);
          const r = 1.8 + (i % 3) * 1.1;
          return (
            <circle
              key={i}
              cx={x}
              cy={y}
              r={r}
              fill={color || '#D9A95B'}
              opacity={Math.sin(phase * Math.PI) * 0.75}
            />
          );
        }

        // Default: warm archival parchment dust motes
        const x = ((seed * 113) % 1000) + 40 + Math.sin(f * 0.02 + i * 1.7) * 28;
        const y = lerp(1720, 180, phase);
        const r = 1.6 + (i % 3) * 0.9;
        return (
          <circle
            key={i}
            cx={x}
            cy={y}
            r={r}
            fill={color || '#8A7358'}
            opacity={Math.sin(phase * Math.PI) * 0.52}
          />
        );
      })}
    </svg>
  );
};

/** Tapered calligraphic dip-pen underline with subtle organic nib curve & ink-bleed edge. */
export const InkUnderline: React.FC<{
  width?: number;
  progress: number;
  color?: string;
  strokeWidth?: number;
  inkBleed?: boolean;
  style?: React.CSSProperties;
}> = ({ width = 260, progress, color = C.redText, strokeWidth = 4.5, inkBleed = false, style }) => {
  const p = clamp01(progress);
  if (p <= 0.005) return null;
  const mid = width * 0.52;
  const d = `M 4 11 Q ${mid.toFixed(1)} 16, ${(width - 14).toFixed(1)} 8`;
  return (
    <svg
      width={width}
      height={22}
      viewBox={`0 0 ${width} 22`}
      style={{
        display: 'block',
        margin: '0 auto',
        filter: inkBleed ? INK_SOFT_FILTER : undefined,
        ...style,
      }}
    >
      <path
        d={d}
        fill="none"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        pathLength={1}
        strokeDasharray="1 1"
        strokeDashoffset={1 - p}
      />
      {p > 0.88 ? (
        <circle
          cx={width - 5}
          cy={8.5}
          r={strokeWidth * 0.48}
          fill={color}
          opacity={clamp01((p - 0.88) / 0.12)}
        />
      ) : null}
    </svg>
  );
};

/** Physical metal-type / woodblock ink stamp entrance with compression bounce & multiply paper absorption. */
export const LetterpressStamp: React.FC<{
  text: string;
  f: number;
  at: number;
  size?: number;
  color?: string;
  borderColor?: string;
  frameSize?: number;
  fontFamily?: string;
  inkBleed?: boolean;
  style?: React.CSSProperties;
}> = ({
  text,
  f,
  at,
  size = 164,
  color = C.ink,
  borderColor,
  frameSize,
  fontFamily,
  inkBleed = false,
  style,
}) => {
  if (f < at - 2) return null;
  const sp = springAt(f, at, SPRING.bounce);
  const sc = lerp(1.32, 1.0, sp);
  const op = clamp01(sp * 1.8);
  const rot = lerp(-3.5, 0, sp);

  const inner = (
    <span
      style={{
        fontFamily: fontFamily || '"Vellum Fell", "Vellum Garamond", serif',
        fontWeight: 700,
        fontSize: size,
        lineHeight: 0.94,
        color,
        display: 'inline-block',
      }}
    >
      {text}
    </span>
  );

  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: frameSize,
        height: frameSize,
        border: frameSize ? `2.5px solid ${borderColor || color}` : undefined,
        boxShadow: frameSize
          ? `inset 0 0 0 8px #F8F1DF, inset 0 0 0 10px ${borderColor || 'rgba(184, 57, 32, 0.55)'}`
          : undefined,
        backgroundColor: frameSize ? 'rgba(248, 241, 223, 0.78)' : undefined,
        opacity: op,
        transform: `scale(${sc.toFixed(4)}) rotate(${rot.toFixed(2)}deg)`,
        mixBlendMode: 'multiply',
        filter: inkBleed ? INK_BLEED_FILTER : undefined,
        ...style,
      }}
    >
      {inner}
    </div>
  );
};

/**
 * Multiply-blended dip-pen illustration wrapper with organic physical motion modes
 * and optional 12fps cel-animation step quantization for handcrafted stop-motion tactility.
 */
export const LivingProp: React.FC<{
  src: string;
  f: number;
  mode?: 'float' | 'sail' | 'trot' | 'pendulum' | 'breathe';
  celFps?: number;
  amp?: number;
  multiply?: boolean;
  flipX?: boolean;
  style?: React.CSSProperties;
}> = ({
  src,
  f,
  mode = 'float',
  celFps = 12,
  amp = 1,
  multiply = true,
  flipX = false,
  style,
}) => {
  const { fps } = useVideoConfig();
  const tf = celFps > 0 ? Math.floor((f * celFps) / Math.max(1, fps)) * (fps / celFps) : f;

  let dy = 0;
  let rot = 0;
  let sc = 1;
  if (mode === 'float') {
    dy = Math.sin(tf * 0.08) * 6 * amp;
    rot = Math.sin(tf * 0.06 + 0.5) * 1.8 * amp;
  } else if (mode === 'sail') {
    dy = Math.sin(tf * 0.11) * 7 * amp;
    rot = Math.sin(tf * 0.11 + 0.6) * 3.2 * amp;
  } else if (mode === 'trot') {
    dy = -Math.abs(Math.sin(tf * 0.22)) * 8 * amp;
    rot = Math.sin(tf * 0.22) * 3.0 * amp;
  } else if (mode === 'pendulum') {
    rot = Math.sin(tf * 0.075) * 3.6 * amp;
  } else if (mode === 'breathe') {
    sc = 1 + Math.sin(tf * 0.07) * 0.022 * amp;
  }

  const baseTransform = `${flipX ? 'scaleX(-1) ' : ''}translateY(${dy.toFixed(2)}px) rotate(${rot.toFixed(2)}deg) scale(${sc.toFixed(4)})`;

  return (
    <Img
      src={staticFile(src)}
      style={{
        mixBlendMode: multiply ? 'multiply' : undefined,
        transformOrigin: mode === 'pendulum' ? '50% 10%' : 'center 75%',
        ...style,
        transform: style?.transform ? `${style.transform} ${baseTransform}` : baseTransform,
      }}
    />
  );
};

/**
 * Full-bleed dramatic color-reversal curtain (e.g. deep Prussian navy or crimson terracotta)
 * that breaks visual monotony and creates a bold theatrical chapter turn.
 */
export const ColorCurtain: React.FC<{
  color?: string;
  accentGlow?: string;
  watermark?: string;
  watermarkOpacity?: number;
  f: number;
  children?: React.ReactNode;
}> = ({
  color = '#1B3147',
  accentGlow = 'rgba(217, 169, 91, 0.10)',
  watermark,
  watermarkOpacity = 0.055,
  f,
  children,
}) => (
  <AbsoluteFill
    style={{
      backgroundColor: color,
      backgroundImage: `radial-gradient(ellipse 74% 58% at 50% 44%, ${accentGlow} 0%, rgba(0,0,0,0) 72%)`,
    }}
  >
    {watermark ? (
      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          pointerEvents: 'none',
          opacity: watermarkOpacity,
          fontFamily: '"Noto Serif CJK SC", "Vellum Display", serif',
          fontWeight: 700,
          fontSize: 780,
          color: '#F6EEE1',
          transform: `scale(${(1 + Math.sin(f * 0.025) * 0.018).toFixed(4)})`,
        }}
      >
        {watermark}
      </div>
    ) : null}
    {children}
  </AbsoluteFill>
);

/** Engraved 17th-century antique cartographic compass rose with gently oscillating magnetic needle. */
export const CompassRose: React.FC<{
  f: number;
  size?: number;
  color?: string;
  accent?: string;
  opacity?: number;
  style?: React.CSSProperties;
}> = ({ f, size = 180, color = '#4A3929', accent = C.redText, opacity = 0.72, style }) => {
  const needleRot = Math.sin(f * 0.045) * 6.5;
  return (
    <svg
      width={size}
      height={size}
      viewBox="-100 -100 200 200"
      style={{ pointerEvents: 'none', opacity, ...style }}
    >
      <circle cx={0} cy={0} r={88} fill="none" stroke={color} strokeWidth={1.6} strokeDasharray="4 5" opacity={0.6} />
      <circle cx={0} cy={0} r={74} fill="none" stroke={color} strokeWidth={2.2} />
      <circle cx={0} cy={0} r={66} fill="none" stroke={color} strokeWidth={1.0} opacity={0.65} />
      {/* Secondary diagonal points */}
      {[45, 135, 225, 315].map((deg) => (
        <polygon
          key={deg}
          points="0,-52 8,-10 0,0 -8,-10"
          fill={color}
          opacity={0.48}
          transform={`rotate(${deg})`}
        />
      ))}
      {/* Cardinal points */}
      {[0, 90, 180, 270].map((deg) => (
        <g key={deg} transform={`rotate(${deg})`}>
          <polygon points="0,-72 11,-12 0,0" fill={deg === 0 ? accent : color} />
          <polygon points="0,-72 -11,-12 0,0" fill="#F6EEE1" stroke={color} strokeWidth={1.6} />
        </g>
      ))}
      {/* Oscillating brass needle */}
      <g transform={`rotate(${needleRot.toFixed(2)})`}>
        <line x1={0} y1={-56} x2={0} y2={56} stroke={accent} strokeWidth={2.2} strokeLinecap="round" />
        <circle cx={0} cy={0} r={6.5} fill="#F6EEE1" stroke={color} strokeWidth={2.4} />
      </g>
      <text x={0} y={-80} textAnchor="middle" fill={accent} fontSize={15} fontFamily="serif" fontWeight={700}>
        N
      </text>
    </svg>
  );
};

/** Hand-carved cinnabar chop seal stamp (East Asian & archival editorial accent) with tactile bounce impact. */
export const SealStamp: React.FC<{
  text: string;
  f: number;
  at: number;
  size?: number;
  color?: string;
  style?: React.CSSProperties;
}> = ({ text, f, at, size = 76, color = '#B2331D', style }) => {
  if (f < at - 2) return null;
  const sp = springAt(f, at, SPRING.bounce);
  const sc = lerp(1.55, 1.0, sp);
  const rot = lerp(-12, -4, sp);
  const op = clamp01(sp * 2.2) * 0.9;
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: 8,
        border: `3.2px solid ${color}`,
        backgroundColor: 'rgba(178, 51, 29, 0.08)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color,
        fontFamily: '"Noto Serif CJK SC", "Source Han Serif SC", serif',
        fontWeight: 700,
        fontSize: Math.round(size * 0.44),
        lineHeight: 1.05,
        letterSpacing: '0.02em',
        textAlign: 'center',
        mixBlendMode: 'multiply',
        opacity: op,
        transform: `scale(${sc.toFixed(4)}) rotate(${rot.toFixed(2)}deg)`,
        ...style,
      }}
    >
      {text}
    </div>
  );
};

/** Organic animated maritime V-wake or caravan hoof-dust puffs trailing a moving map vehicle. */
export const WakeTrail: React.FC<{
  x: number;
  y: number;
  f: number;
  kind?: 'ship' | 'caravan';
  color?: string;
}> = ({ x, y, f, kind = 'ship', color }) => {
  if (kind === 'caravan') {
    return (
      <g pointerEvents="none">
        {[0, 1, 2, 3].map((i) => {
          const phase = ((f * 0.035 + i * 0.25) % 1 + 1) % 1;
          const px = x + 42 + phase * 82;
          const py = y + 36 - Math.sin(phase * Math.PI) * 14 + (i % 2) * 7;
          const r = lerp(5, 16, phase);
          return (
            <circle
              key={i}
              cx={px}
              cy={py}
              r={r}
              fill={color || '#EFE3CD'}
              opacity={(1 - phase) * 0.62}
            />
          );
        })}
      </g>
    );
  }
  // Ship sailing left -> animated foam wake crests & V-ripples trailing to the right
  return (
    <g pointerEvents="none">
      {[0, 1, 2].map((i) => {
        const phase = ((f * 0.03 + i * 0.33) % 1 + 1) % 1;
        const dx = 46 + phase * 115;
        const spread = 14 + phase * 26;
        const op = Math.sin(phase * Math.PI) * 0.72;
        return (
          <g key={i} opacity={op}>
            <path
              d={`M ${(x + dx).toFixed(1)} ${(y + 42 - spread * 0.55).toFixed(1)} Q ${(x + dx + 22).toFixed(1)} ${(y + 38 - spread * 0.7).toFixed(1)}, ${(x + dx + 42).toFixed(1)} ${(y + 44 - spread * 0.45).toFixed(1)}`}
              fill="none"
              stroke={color || '#335675'}
              strokeWidth={3.2}
              strokeLinecap="round"
            />
            <path
              d={`M ${(x + dx + 6).toFixed(1)} ${(y + 48 + spread * 0.45).toFixed(1)} Q ${(x + dx + 28).toFixed(1)} ${(y + 52 + spread * 0.6).toFixed(1)}, ${(x + dx + 48).toFixed(1)} ${(y + 46 + spread * 0.35).toFixed(1)}`}
              fill="none"
              stroke={color || '#335675'}
              strokeWidth={2.8}
              strokeLinecap="round"
            />
          </g>
        );
      })}
    </g>
  );
};

/**
 * Layered parallax ground & hill bands for walking/travel narrative scenes.
 */
export const ParallaxGroundBand: React.FC<{
  f: number;
  speedPxPerFrame?: number;
  baseY?: number;
  farColor?: string;
  midColor?: string;
  roadColor?: string;
  inkColor?: string;
  style?: React.CSSProperties;
}> = ({
  f,
  speedPxPerFrame = 2.6,
  baseY = 1280,
  farColor = C.card,
  midColor = C.sandPale,
  roadColor = C.road,
  inkColor = C.ink,
  style,
}) => {
  const tileW = VELLUM_WIDTH;
  const shift = (phaseScale: number) => -(((f * speedPxPerFrame * phaseScale) % tileW + tileW) % tileW);
  const farX = shift(0.32);
  const midX = shift(0.65);
  const nearX = shift(1.0);

  return (
    <svg
      width={VELLUM_WIDTH}
      height={VELLUM_HEIGHT}
      viewBox={`0 0 ${VELLUM_WIDTH} ${VELLUM_HEIGHT}`}
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none', ...style }}
    >
      <g transform={`translate(${farX.toFixed(1)}, 0)`}>
        {[0, tileW].map((ox) => (
          <path
            key={ox}
            d={`M ${ox} ${baseY + 20} Q ${ox + 270} ${baseY - 70}, ${ox + 540} ${baseY + 10} T ${ox + tileW} ${baseY + 20} L ${ox + tileW} ${VELLUM_HEIGHT} L ${ox} ${VELLUM_HEIGHT} Z`}
            fill={farColor}
          />
        ))}
      </g>
      <g transform={`translate(${midX.toFixed(1)}, 0)`}>
        {[0, tileW].map((ox) => (
          <path
            key={ox}
            d={`M ${ox} ${baseY + 95} Q ${ox + 300} ${baseY + 40}, ${ox + 620} ${baseY + 100} T ${ox + tileW} ${baseY + 95} L ${ox + tileW} ${VELLUM_HEIGHT} L ${ox} ${VELLUM_HEIGHT} Z`}
            fill={midColor}
            stroke={inkColor}
            strokeWidth={3}
          />
        ))}
      </g>
      <g transform={`translate(${nearX.toFixed(1)}, 0)`}>
        {[0, tileW].map((ox) => (
          <g key={ox}>
            <rect x={ox} y={baseY + 180} width={tileW} height={VELLUM_HEIGHT - (baseY + 180)} fill={roadColor} />
            <line x1={ox} y1={baseY + 180} x2={ox + tileW} y2={baseY + 180} stroke={inkColor} strokeWidth={4.5} />
            {[160, 440, 760, 960].map((px, idx) => (
              <ellipse
                key={idx}
                cx={ox + px}
                cy={baseY + 225 + (idx % 2) * 34}
                rx={16 + (idx % 3) * 6}
                ry={5}
                fill="none"
                stroke={inkColor}
                strokeWidth={2.5}
                opacity={0.45}
              />
            ))}
          </g>
        ))}
      </g>
    </svg>
  );
};

/**
 * Typographic aperture portal transition.
 * Zooms cleanly through an expanding glyph silhouette or custom SVG contour path
 * (22% readable pause followed by cubic acceleration) so incoming scenes emerge
 * directly out of a living letterform rather than a generic circular iris.
 */
export const GlyphIris: React.FC<{
  f: number;
  at: number;
  duration?: number;
  glyph?: string;
  glyphPath?: string;
  cx?: number;
  cy?: number;
  baseSize?: number;
  startScale?: number;
  endScale?: number;
  veilColor?: string;
  outlineColor?: string;
  children?: React.ReactNode;
}> = ({
  f,
  at,
  duration = 52,
  glyph = 'o',
  glyphPath,
  cx = VELLUM_WIDTH / 2,
  cy = VELLUM_HEIGHT * 0.46,
  baseSize = 240,
  startScale = 0.85,
  endScale = 44,
  veilColor = C.navy,
  outlineColor = C.red,
  children,
}) => {
  const TF = useThemeFonts();
  const maskId = React.useId().replace(/:/g, '_');

  if (f < at - 1) return null;

  const raw = clamp01((f - at) / Math.max(1, duration));
  if (raw >= 0.998) {
    return <AbsoluteFill>{children}</AbsoluteFill>;
  }

  const tunnelP = raw <= 0.22 ? 0 : easeInOutCubic((raw - 0.22) / 0.78);
  const prePop = springAt(f, at, SPRING.editorial);
  const sc = raw <= 0.22 ? lerp(0.7, startScale, prePop) : lerp(startScale, endScale, tunnelP * tunnelP);
  const glyphOpacity = clamp01(prePop * 1.4);
  const veilFade = raw > 0.86 ? 1 - clamp01((raw - 0.86) / 0.14) : 1;
  const outlineOpacity = raw > 0.15 && raw < 0.72 ? Math.sin(clamp01((raw - 0.15) / 0.57) * Math.PI) * 0.85 : 0;

  return (
    <AbsoluteFill>
      <AbsoluteFill>{children}</AbsoluteFill>
      {veilFade > 0.005 ? (
        <svg
          width={VELLUM_WIDTH}
          height={VELLUM_HEIGHT}
          viewBox={`0 0 ${VELLUM_WIDTH} ${VELLUM_HEIGHT}`}
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none', opacity: veilFade }}
        >
          <defs>
            <mask id={maskId}>
              <rect x={0} y={0} width={VELLUM_WIDTH} height={VELLUM_HEIGHT} fill="white" />
              <g
                transform={`translate(${cx}, ${cy}) scale(${sc.toFixed(4)})`}
                opacity={glyphOpacity}
              >
                {glyphPath ? (
                  <path d={glyphPath} fill="black" />
                ) : (
                  <text
                    x={0}
                    y={baseSize * 0.34}
                    textAnchor="middle"
                    fill="black"
                    style={{ ...fontProps(TF.display, baseSize), fontStyle: 'italic' }}
                  >
                    {glyph}
                  </text>
                )}
              </g>
            </mask>
          </defs>
          <rect
            x={0}
            y={0}
            width={VELLUM_WIDTH}
            height={VELLUM_HEIGHT}
            fill={veilColor}
            mask={`url(#${maskId})`}
          />
          {outlineOpacity > 0.01 ? (
            <g
              transform={`translate(${cx}, ${cy}) scale(${sc.toFixed(4)})`}
              opacity={outlineOpacity}
            >
              {glyphPath ? (
                <path
                  d={glyphPath}
                  fill="none"
                  stroke={outlineColor}
                  strokeWidth={Math.max(0.4, 6 / Math.max(1, sc))}
                />
              ) : (
                <text
                  x={0}
                  y={baseSize * 0.34}
                  textAnchor="middle"
                  fill="none"
                  stroke={outlineColor}
                  strokeWidth={Math.max(0.4, 6 / Math.max(1, sc))}
                  style={{ ...fontProps(TF.display, baseSize), fontStyle: 'italic' }}
                >
                  {glyph}
                </text>
              )}
            </g>
          ) : null}
        </svg>
      ) : null}
    </AbsoluteFill>
  );
};

/**
 * Subtle copperplate engraving line-hatching overlay for cartographic seas,
 * relief plates, and archival diagrams.
 */
export const EngravedHatchOverlay: React.FC<{
  spacing?: number;
  angleDeg?: number;
  strokeWidth?: number;
  color?: string;
  opacity?: number;
  crossHatch?: boolean;
  style?: React.CSSProperties;
}> = ({
  spacing = 12,
  angleDeg = -35,
  strokeWidth = 1.1,
  color = C.ink,
  opacity = 0.08,
  crossHatch = false,
  style,
}) => {
  const patId = React.useId().replace(/:/g, '_');
  if (opacity <= 0.005) return null;
  return (
    <svg
      width={VELLUM_WIDTH}
      height={VELLUM_HEIGHT}
      viewBox={`0 0 ${VELLUM_WIDTH} ${VELLUM_HEIGHT}`}
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none', opacity, ...style }}
    >
      <defs>
        <pattern
          id={patId}
          width={spacing}
          height={spacing}
          patternUnits="userSpaceOnUse"
          patternTransform={`rotate(${angleDeg})`}
        >
          <line x1={0} y1={0} x2={0} y2={spacing} stroke={color} strokeWidth={strokeWidth} />
          {crossHatch ? (
            <line x1={0} y1={0} x2={spacing} y2={0} stroke={color} strokeWidth={strokeWidth * 0.8} opacity={0.55} />
          ) : null}
        </pattern>
      </defs>
      <rect x={0} y={0} width={VELLUM_WIDTH} height={VELLUM_HEIGHT} fill={`url(#${patId})`} />
    </svg>
  );
};
