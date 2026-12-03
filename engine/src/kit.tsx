import React from 'react';
import { AbsoluteFill, Audio, Img, Loop, OffthreadVideo, staticFile, useCurrentFrame } from 'remotion';
import { C, type FontThemeName, fontProps, getThemeFonts, VELLUM_FPS } from './theme';
import { FontThemeContext, useThemeFonts } from './fontContext';
import { STYLE } from './style';
import { useVellumFonts } from './fonts';
import { Grain, InkBleedDefs, PageVignette } from './grain';
import { clamp01, eased, easeInOutCubic, easeOutCubic, easeOutExpo, lerp, SPRING, springAt } from './motion';

export {
  AmbientParticles,
  CameraRig,
  ColorCurtain,
  CompassRose,
  EngravedHatchOverlay,
  GlyphIris,
  InkUnderline,
  LetterpressStamp,
  LivingProp,
  MotionTransition,
  ParallaxGroundBand,
  SealStamp,
  WakeTrail,
  type TransitionKind,
} from './cinema';
export { INK_BLEED_FILTER, INK_SOFT_FILTER } from './grain';
export {
  EtymologyBracket,
  INK_PALETTE,
  PronunciationWave,
  TallyMarks,
} from './editorial_vectors';
export {
  ArchivalSlip,
  ConstellationPlot,
  EquationMorph,
  GlyphAnatomy,
  SemanticLadder,
  SundialArc,
  ThermometerGauge,
  type EquationStage,
  type EquationToken,
} from './editorial_diagrams';
export {
  AcousticRipple,
  ActLayer,
  CalloutPointer,
  ChalkMotes,
  DeskPaperSheen,
  EditorialScrim,
  InkHighlight,
  LivingCutout,
  ParallaxLayer,
  sampleCamera,
  TactileRule,
  type VellumCamKey,
} from './motion_kit';

export { FontThemeContext, useThemeFonts } from './fontContext';

/* ------------------------------------------------------------------------- *
 * Vellum Studio TSX-Native Kit (Layer 1 — Fixed Visual OS + Motion Physics)
 *
 * Every bespoke 9:16 episode imports these primitives so visual identity
 * (two-tier parchment, 96px editorial grid, screen-space grain, 1-line dual
 * subtitles, smooth springs & pre-cut caption fades) is 100% invariant while
 * the episode retains full programmatic SVG / React animation freedom.
 * ------------------------------------------------------------------------- */

export interface DualSubtitleCue {
  inSec: number;
  outSec: number;
  en: string;
  zh: string;
}

/** Inline `*word*` -> italic accent span (default brick-red; pass custom accentColor for dark/night plates). */
export const renderInlineRed = (
  text: string,
  dotColor?: string,
  accentColor: string = C.redText,
): React.ReactNode => {
  const renderPart = (seg: string): React.ReactNode => {
    if (!seg.includes('*')) return seg;
    return seg.split(/(\*[^*]+\*)/g).map((p, i) =>
      p.startsWith('*') && p.endsWith('*') && p.length > 2 ? (
        <span key={i} style={{ color: accentColor, fontStyle: 'italic' }}>
          {p.slice(1, -1)}
        </span>
      ) : (
        p
      ),
    );
  };
  if (dotColor && text.endsWith('.')) {
    return (
      <>
        {renderPart(text.slice(0, -1))}
        <span style={{ color: dotColor }}>.</span>
      </>
    );
  }
  return renderPart(text);
};

export const paperColorOf = (bg: 'paperLight' | 'warm' | 'navy' = 'paperLight'): string =>
  bg === 'navy' ? C.night : bg === 'warm' ? C.paperWarm : C.paper;

/** Top-level 1080x1920 stage with era font theme, 12fps living print texture, InkBleed, Vignette, Audio & DualSubtitleBar. */
export const EditorialStage: React.FC<{
  bg?: 'paperLight' | 'warm' | 'navy';
  fontTheme?: FontThemeName;
  grain?: number;
  boilFps?: number;
  vignette?: number;
  inkBleed?: boolean;
  audio?: string;
  subtitles?: readonly DualSubtitleCue[];
  subtitleTone?: 'dark' | 'light';
  fps?: number;
  children: React.ReactNode;
}> = ({
  bg = 'paperLight',
  fontTheme = 'classic',
  grain = 0.08,
  boilFps = 0,
  vignette = 0.05,
  inkBleed = false,
  audio,
  subtitles,
  subtitleTone = 'dark',
  fps = VELLUM_FPS,
  children,
}) => {
  useVellumFonts();
  const f = useCurrentFrame();
  const themeFonts = getThemeFonts(fontTheme);
  return (
    <FontThemeContext.Provider value={themeFonts}>
      <AbsoluteFill style={{ backgroundColor: paperColorOf(bg), overflow: 'hidden' }}>
        {inkBleed ? <InkBleedDefs boilFps={boilFps} /> : null}
        {children}
        {subtitles?.length ? (
          <DualSubtitleBar cues={subtitles} f={f} fps={fps} tone={subtitleTone} />
        ) : null}
        <PageVignette strength={vignette} dark={subtitleTone === 'light' || bg === 'navy'} />
        <Grain opacity={grain} boilFps={boilFps} />
        {audio ? <Audio src={staticFile(audio)} /> : null}
      </AbsoluteFill>
    </FontThemeContext.Provider>
  );
};

/**
 * Pixel-measured Vellum editorial header:
 *   x = 96px, eyebrow y = 272px (rock-solid), lead y = 336px (blurFade + pre-cut fade).
 */
export const EditorialHeader: React.FC<{
  eyebrow: string;
  lead: string;
  f: number;
  leadIn: number;
  leadOut?: number;
  size?: number;
  color?: string;
  eyebrowColor?: string;
  halo?: boolean;
}> = ({
  eyebrow,
  lead,
  f,
  leadIn,
  leadOut = Infinity,
  size = 58,
  color = C.ink,
  eyebrowColor = C.redText,
  halo = false,
}) => {
  const TF = useThemeFonts();
  const pIn = eased(f, leadIn, leadIn + 22, easeOutExpo);
  const pOut = leadOut === Infinity ? 1 : 1 - eased(f, leadOut - 18, leadOut, easeOutCubic);
  const alpha = pIn * pOut;
  const blur = (1 - pIn) * 6 + (1 - pOut) * 6;
  const dy = (1 - pIn) * 14 - (1 - pOut) * 8;

  return (
    <>
      <div
        style={{
          position: 'absolute',
          left: STYLE.layout.editorial.marginX,
          top: STYLE.layout.editorial.eyebrowY,
          ...fontProps(TF.label, 23),
          letterSpacing: '0.14em',
          textTransform: 'uppercase',
          color: eyebrowColor,
          ...(halo
            ? { WebkitTextStroke: '5px rgba(246, 238, 225, 0.90)', paintOrder: 'stroke fill' }
            : {}),
        }}
      >
        {eyebrow}
      </div>
      {alpha > 0.005 ? (
        <div
          style={{
            position: 'absolute',
            left: STYLE.layout.editorial.marginX,
            top: STYLE.layout.editorial.leadY,
            width: STYLE.layout.editorial.contentWidth,
            ...fontProps(TF.caption, size),
            lineHeight: 1.24,
            color,
            whiteSpace: 'pre-line',
            opacity: alpha,
            filter: blur > 0.15 ? `blur(${blur.toFixed(2)}px)` : undefined,
            transform: `translateY(${dy.toFixed(2)}px)`,
            ...(halo
              ? { WebkitTextStroke: '7px rgba(246, 238, 225, 0.88)', paintOrder: 'stroke fill' }
              : {}),
          }}
        >
          {renderInlineRed(lead.replace(/\\n/g, '\n'))}
        </div>
      ) : null}
    </>
  );
};

/**
 * Scheme A ultra-minimal archival eyebrow for bilingual episodes:
 * ZERO top multi-line narration prose — single tracked micro-anchor at y=216px
 * so 70%+ of the vertical frame stays open for hero artwork & kinetic motion.
 */
export const MinimalEyebrow: React.FC<{
  text: string;
  f: number;
  at: number;
  outAt?: number;
  color?: string;
  align?: 'center' | 'left';
  y?: number;
}> = ({
  text,
  f,
  at,
  outAt = Infinity,
  color = C.labelDark,
  align = 'center',
  y = 216,
}) => {
  const TF = useThemeFonts();
  const pIn = eased(f, at, at + 20, easeOutCubic);
  const pOut = outAt === Infinity ? 1 : 1 - eased(f, outAt - 14, outAt, easeOutCubic);
  const alpha = pIn * pOut;
  if (alpha <= 0.005) return null;
  return (
    <div
      style={{
        position: 'absolute',
        left: STYLE.layout.editorial.marginX,
        right: STYLE.layout.editorial.marginX,
        top: y,
        textAlign: align,
        ...fontProps(TF.label, 20),
        letterSpacing: '0.24em',
        textTransform: 'uppercase',
        color,
        opacity: alpha * 0.88,
        transform: `translateY(${((1 - pIn) * 8).toFixed(1)}px)`,
        pointerEvents: 'none',
      }}
    >
      {text}
    </div>
  );
};

/** Live SVG ink stroke drawing via pathLength=1. */
export const TrimPath: React.FC<{
  d: string;
  progress: number;
  stroke?: string;
  strokeWidth?: number;
  dash?: string;
  opacity?: number;
}> = ({ d, progress, stroke = C.ink, strokeWidth = 5, dash, opacity = 1 }) => {
  const p = clamp01(progress);
  if (p <= 0.001) return null;
  if (dash) {
    // For dashed routes, clip progressively using a second mask-like dasharray trick or pathLength
    return (
      <path
        d={d}
        fill="none"
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeDasharray={dash}
        opacity={opacity * Math.min(1, p * 4)}
        style={{
          clipPath: `inset(0 ${((1 - p) * 100).toFixed(1)}% 0 0)`,
        }}
      />
    );
  }
  return (
    <path
      d={d}
      fill="none"
      stroke={stroke}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      pathLength={1}
      strokeDasharray="1 1"
      strokeDashoffset={1 - p}
      opacity={opacity}
    />
  );
};

/**
 * Per-glyph spring & parabolic physics word renderer.
 * Every letter animates individually with stagger, micro-rotation, and spring settle.
 */
export const KineticLetters: React.FC<{
  text: string;
  x: number;
  y: number;
  size: number;
  f: number;
  at: number;
  stagger?: number;
  color?: string;
  dotColor?: string;
  align?: 'left' | 'center';
  mode?: 'wave' | 'drop' | 'arc';
  /** Optional suffix split: characters from index >= dropFrom tumble away with gravity at dropAt. */
  detachFrom?: number;
  detachAt?: number;
  /** Shift remaining prefix horizontally after detach so it re-centers cleanly. */
  recenterShiftX?: number;
}> = ({
  text,
  x,
  y,
  size,
  f,
  at,
  stagger = 3,
  color = C.ink,
  dotColor,
  align = 'center',
  mode = 'wave',
  detachFrom,
  detachAt,
  recenterShiftX = 0,
}) => {
  const TF = useThemeFonts();
  const chars = [...text];
  const shiftP =
    detachAt !== undefined ? springAt(f, detachAt + 4, SPRING.editorial) : 0;
  const shiftX = lerp(0, recenterShiftX, shiftP);

  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: y,
        transform:
          align === 'center'
            ? `translateX(calc(-50% + ${shiftX.toFixed(1)}px))`
            : `translateX(${shiftX.toFixed(1)}px)`,
        display: 'flex',
        flexDirection: 'row',
        alignItems: 'baseline',
        ...fontProps(TF.displayBold, size),
        lineHeight: 1.0,
        whiteSpace: 'pre',
      }}
    >
      {chars.map((ch, idx) => {
        const start = at + idx * stagger;
        const p = springAt(f, start, mode === 'drop' ? SPRING.bounce : SPRING.snappy);
        let dy = mode === 'drop' ? (1 - p) * -72 : (1 - p) * 44;
        let dx = 0;
        let rot = mode === 'arc' ? (1 - p) * (idx % 2 === 0 ? -14 : 14) : (1 - p) * -4;
        let sc = 0.84 + 0.16 * p;
        let op = clamp01(p * 1.4);

        // Gravity spin-drop for detached suffix letters (e.g. "-ate" dropping off "candidate")
        if (detachFrom !== undefined && detachAt !== undefined && idx >= detachFrom && f >= detachAt) {
          const dt = Math.max(0, (f - detachAt - (idx - detachFrom) * 3) / 42);
          if (dt > 0) {
            dy += dt * dt * 420;
            dx += dt * (28 + (idx - detachFrom) * 22);
            rot += dt * (26 + (idx - detachFrom) * 14);
            op *= clamp01(1 - dt * 1.35);
          }
        }

        const isTrailingDot = Boolean(dotColor && idx === chars.length - 1 && ch === '.');
        const chColor = isTrailingDot ? dotColor : color;

        return (
          <span
            key={idx}
            style={{
              display: 'inline-block',
              color: chColor,
              opacity: op,
              transform: `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px) rotate(${rot.toFixed(2)}deg) scale(${sc.toFixed(4)})`,
              transformOrigin: 'center 70%',
            }}
          >
            {ch}
          </span>
        );
      })}
    </div>
  );
};

/** Archival parchment index card / callout plaque with spring settle + live hairline draw + staggered lines. */
export const ArchivalCard: React.FC<{
  x?: number;
  y: number;
  width?: number;
  f: number;
  at: number;
  out?: number;
  header?: string;
  title?: string;
  lines: readonly string[];
  lineStagger?: number;
  variant?: 'plaque' | 'callout';
}> = ({
  x = STYLE.layout.editorial.marginX,
  y,
  width,
  f,
  at,
  out = Infinity,
  header,
  title,
  lines,
  lineStagger = 16,
  variant = 'plaque',
}) => {
  const TF = useThemeFonts();
  if (f < at || f >= out) return null;
  const pIn = springAt(f, at, SPRING.editorial);
  const pOut = out === Infinity ? 1 : 1 - eased(f, out - 18, out, easeOutCubic);
  const isCallout = variant === 'callout';
  const w = width ?? (isCallout ? 360 : STYLE.layout.editorial.contentWidth);
  const dy = (1 - pIn) * 26;
  const ruleP = eased(f, at + 6, at + 30, easeOutExpo);

  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: y,
        width: w,
        backgroundColor: C.card,
        border: `1.5px solid ${C.rule}`,
        borderRadius: isCallout ? 8 : 5,
        padding: isCallout ? '20px 24px' : '28px 36px',
        boxShadow: '0 8px 22px rgba(30, 24, 17, 0.07)',
        opacity: clamp01(pIn * 1.3) * pOut,
        transform: `translateY(${dy.toFixed(2)}px) scale(${(0.97 + 0.03 * pIn).toFixed(4)})`,
        transformOrigin: 'top center',
      }}
    >
      {header ? (
        <div style={{ marginBottom: 14 }}>
          <div
            style={{
              ...fontProps(TF.label, isCallout ? 18 : 20),
              color: C.labelDark,
              letterSpacing: '0.13em',
              textTransform: 'uppercase',
              marginBottom: 10,
            }}
          >
            {header}
          </div>
          <div
            style={{
              height: 1.5,
              width: `${(ruleP * 100).toFixed(1)}%`,
              backgroundColor: C.rule,
            }}
          />
        </div>
      ) : null}
      {title ? (
        <div
          style={{
            ...fontProps(TF.displayBold, isCallout ? 38 : 44),
            color: C.redText,
            marginBottom: 6,
            lineHeight: 1.15,
          }}
        >
          {title}
        </div>
      ) : null}
      {lines.map((line, idx) => {
        const lp = eased(f, at + 12 + idx * lineStagger, at + 30 + idx * lineStagger, easeOutCubic);
        return (
          <div
            key={idx}
            style={{
              ...(isCallout ? fontProps(TF.label, 18) : fontProps(TF.display, 38)),
              color: isCallout ? C.labelDark : C.ink,
              letterSpacing: isCallout ? '0.08em' : undefined,
              textTransform: isCallout ? 'uppercase' : undefined,
              lineHeight: isCallout ? 1.38 : 1.52,
              opacity: lp,
              transform: `translateY(${((1 - lp) * 10).toFixed(2)}px)`,
            }}
          >
            {renderInlineRed(line)}
          </div>
        );
      })}
    </div>
  );
};

/**
 * Boxless Penguin-Classics / Editorial bilingual subtitle bar for an English-learning channel:
 *   - ZERO rounded pill box — prints directly onto bare parchment beneath a delicate 1px hairline.
 *   - EN (top, PRIMARY): EB Garamond SemiBold 38–42px in full ink (#1E1811), classical book typography.
 *   - ZH (bottom, SECONDARY): Noto Serif CJK SC Regular (400) 24px, wide tracking (0.09em), warm sepia (#6E5B45).
 */
export const DualSubtitleBar: React.FC<{
  cues: readonly DualSubtitleCue[];
  f: number;
  fps?: number;
  tone?: 'dark' | 'light';
}> = ({ cues, f, fps = VELLUM_FPS, tone = 'dark' }) => {
  const TF = useThemeFonts();
  const t = f / fps;

  // Partition consecutive cues cleanly at midpoint so zero overlaps can flash mid-fade.
  const effBounds = cues.map((c, idx) => {
    const prev = idx > 0 ? cues[idx - 1] : undefined;
    const next = idx < cues.length - 1 ? cues[idx + 1] : undefined;
    const effIn = prev && prev.outSec > c.inSec ? (prev.outSec + c.inSec) / 2 : c.inSec;
    const effOut = next && c.outSec > next.inSec ? (c.outSec + next.inSec) / 2 : c.outSec;
    return { effIn, effOut };
  });

  const activeIdx = effBounds.findIndex((b) => t >= b.effIn && t < b.effOut);
  if (activeIdx < 0) return null;

  const active = cues[activeIdx];
  const { effIn, effOut } = effBounds[activeIdx];
  const prevCue = activeIdx > 0 ? cues[activeIdx - 1] : undefined;
  const nextCue = activeIdx < cues.length - 1 ? cues[activeIdx + 1] : undefined;
  const gapPrev = prevCue ? effIn - effBounds[activeIdx - 1].effOut : 1.0;
  const gapNext = nextCue ? effBounds[activeIdx + 1].effIn - effOut : 1.0;

  const fadeIn = gapPrev <= 0.1 ? 0 : gapPrev <= 0.24 ? 0.045 : 0.1;
  const fadeOut = gapNext <= 0.1 ? 0 : gapNext <= 0.24 ? 0.045 : 0.1;
  const opIn = fadeIn > 0 ? eased(t, effIn, effIn + fadeIn, easeOutCubic) : 1;
  const opOut = fadeOut > 0 ? 1 - eased(t, effOut - fadeOut, effOut, easeOutCubic) : 1;
  const op = clamp01(opIn * opOut);

  // Fixed typography & locked row heights prevent ANY font-size jump or vertical jitter across cues!
  // Gently step down for long 47+ / 55+ char lines so 57-char cues never overflow the 984px container,
  // while keeping the EN vertical slot locked at 50px.
  const enSize = active.en.length > 54 ? 32 : active.en.length > 46 ? 35 : 38;
  const isLight = tone === 'light';
  const enColor = isLight ? '#F6EEE1' : C.ink;
  const zhColor = isLight ? '#CBD6DF' : '#6E5B45';

  return (
    <div
      style={{
        position: 'absolute',
        left: 48,
        right: 48,
        top: STYLE.layout.editorial.subtitleFloorY,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        pointerEvents: 'none',
        opacity: op,
      }}
    >
      {/* Locked 50px vertical slot so ZH line below NEVER shifts Y by even 1px between cues */}
      <div
        key={activeIdx}
        style={{
          height: 50,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          ...fontProps(TF.caption, enSize),
          color: enColor,
          lineHeight: 1.0,
          letterSpacing: '0.005em',
          fontFeatureSettings: '"liga" 1, "kern" 1',
          textAlign: 'center',
          whiteSpace: 'nowrap',
        }}
      >
        {active.en}
      </div>
      <div
        style={{
          height: 36,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: '"Noto Serif CJK SC", "Source Han Serif SC", serif',
          fontWeight: 400,
          fontSize: 24,
          color: zhColor,
          lineHeight: 1.0,
          letterSpacing: '0.09em',
          marginTop: 6,
          textAlign: 'center',
          whiteSpace: 'nowrap',
        }}
      >
        {active.zh}
      </div>
    </div>
  );
};

/**
 * Museum-grade antique-atlas map callout label (NO sans-serif, NO hard white sticker stroke).
 *
 * Uses classical two-tier Vellum Garamond cartographic hierarchy:
 *   - Top line: tracked uppercase serif place/era eyebrow (17px, +0.22em tracking)
 *   - Bottom line: Vellum Garamond Bold Italic etymology word (36px)
 * Supports `tone="dark"` (over bare parchment / tan land) and `tone="light"` (inside dark teal/red zones).
 */
export const MapPinLabel: React.FC<{
  x: number;
  y: number;
  place: string;
  word: string;
  f: number;
  at: number;
  align?: 'left' | 'right' | 'center';
  accent?: boolean;
  tone?: 'dark' | 'light';
}> = ({ x, y, place, word, f, at, align = 'left', accent = false, tone = 'dark' }) => {
  const TF = useThemeFonts();
  const pop = springAt(f, at, SPRING.editorial);
  if (pop <= 0.01) return null;
  const tx = align === 'right' ? '-100%' : align === 'center' ? '-50%' : '0%';
  const isLight = tone === 'light';
  const placeColor = isLight ? '#E6D9C2' : '#5B4936';
  const wordColor = isLight ? '#F8F2E7' : accent ? C.redText : C.ink;
  const shadow = isLight
    ? '0 1px 4px rgba(18, 14, 10, 0.42)'
    : '0 1px 3px rgba(246, 238, 225, 0.75)';

  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: y,
        transform: `translate(${tx}, ${((1 - pop) * 10).toFixed(1)}px)`,
        opacity: clamp01(pop * 1.35),
        textAlign: align,
        pointerEvents: 'none',
        whiteSpace: 'nowrap',
      }}
    >
      <div
        style={{
          ...fontProps(TF.numeral, 17),
          letterSpacing: '0.22em',
          textTransform: 'uppercase',
          color: placeColor,
          lineHeight: 1.15,
          textShadow: shadow,
        }}
      >
        {place}
      </div>
      <div
        style={{
          ...fontProps(TF.displayBold, 36),
          color: wordColor,
          lineHeight: 1.04,
          marginTop: 2,
          letterSpacing: '0.01em',
          textShadow: shadow,
        }}
      >
        {word}
      </div>
    </div>
  );
};

/**
 * Word-by-word editorial reveal synced directly to spoken audio timestamps (WORDS).
 * Supports `*word*` brick-red italic emphasis inline.
 */
export const WordReveal: React.FC<{
  words: ReadonlyArray<{ text: string; at: number; red?: boolean; italic?: boolean }>;
  f: number;
  size?: number;
  color?: string;
  align?: 'left' | 'center' | 'right';
  style?: React.CSSProperties;
}> = ({ words, f, size = 48, color = C.ink, align = 'center', style }) => {
  const TF = useThemeFonts();
  return (
    <div
      style={{
        textAlign: align,
        ...fontProps(TF.caption, size),
        color,
        lineHeight: 1.25,
        ...style,
      }}
    >
      {words.map((w, idx) => {
        const op = eased(f, w.at - 4, w.at + 10, easeOutCubic);
        const dy = (1 - op) * 8;
        return (
          <span
            key={idx}
            style={{
              display: 'inline-block',
              marginRight: idx < words.length - 1 ? '0.26em' : 0,
              color: w.red ? C.redText : color,
              fontStyle: w.italic || w.red ? 'italic' : 'normal',
              opacity: op,
              transform: `translateY(${dy.toFixed(1)}px)`,
            }}
          >
            {w.text}
          </span>
        );
      })}
    </div>
  );
};

/** Normalize diacritics for LCS letter-identity matching (e.g. ś <-> s, ā <-> a, ú <-> u, Z <-> z). */
const normGlyph = (ch: string): string =>
  ch
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Approximate proportional advance width (in em) for EB Garamond Bold Italic glyphs. */
const glyphWidthEm = (ch: string): number => {
  if ('iIljft1.,\'·'.includes(ch)) return 0.32;
  if ('rsvczk'.includes(ch.toLowerCase())) return 0.46;
  if ('mMwW'.includes(ch)) return 0.78;
  if (ch === ' ') return 0.28;
  if ('[]()'.includes(ch)) return 0.34;
  return ch === ch.toUpperCase() && ch !== ch.toLowerCase() ? 0.64 : 0.50;
};

const layoutWordSlots = (chars: string[], sizePx: number): number[] => {
  const widths = chars.map((c) => glyphWidthEm(c) * sizePx);
  const total = widths.reduce((a, b) => a + b, 0);
  let cursor = -total / 2;
  return widths.map((w) => {
    const cx = cursor + w / 2;
    cursor += w;
    return cx;
  });
};

const MORPH_PAIR_CACHE = new Map<string, Array<[number, number]>>();

/** Compute (and memoize) LCS index pairs matching surviving characters between two words. */
const matchGlyphPairs = (a: string[], b: string[]): Array<[number, number]> => {
  const key = `${a.join('')}\0${b.join('')}`;
  const cached = MORPH_PAIR_CACHE.get(key);
  if (cached) return cached;

  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (normGlyph(a[i]) === normGlyph(b[j])) {
        dp[i][j] = 1 + dp[i + 1][j + 1];
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }
  const pairs: Array<[number, number]> = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (normGlyph(a[i]) === normGlyph(b[j])) {
      pairs.push([i, j]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      i++;
    } else {
      j++;
    }
  }
  if (MORPH_PAIR_CACHE.size > 256) MORPH_PAIR_CACHE.clear();
  MORPH_PAIR_CACHE.set(key, pairs);
  return pairs;
};

export interface MorphStage {
  at: number;
  lang: string;
  word: string;
  size?: number;
  color?: string;
  /** Optional annotation under specific prefix/suffix characters (e.g. "[as-]" -> "the"). */
  subNote?: string;
  /** Optional custom transition duration in frames (default 28). */
  morphFrames?: number;
}

/**
 * True Letter-by-Letter Shared-Character Morph Engine (living-typography signature).
 *
 * Unlike slide crossfades, shared glyphs smoothly GLIDE horizontally from their old slot
 * to their new slot at 60fps; removed glyphs tumble down with gravity; inserted glyphs
 * spring smoothly into their opened slot!
 */
export const LetterMorph: React.FC<{
  stages: readonly MorphStage[];
  f: number;
  y?: number;
  defaultSize?: number;
  halo?: boolean;
}> = ({ stages, f, y = 760, defaultSize = 122, halo = true }) => {
  const TF = useThemeFonts();
  if (!stages.length || f < stages[0].at - 4) return null;

  // Determine current active stage index
  let idx = 0;
  for (let i = 0; i < stages.length; i++) {
    if (f >= stages[i].at) idx = i;
  }

  const curr = stages[idx];
  const prev = idx > 0 ? stages[idx - 1] : null;
  const morphDur = curr.morphFrames ?? 36;
  const p = prev ? eased(f, curr.at, curr.at + morphDur, easeInOutCubic) : 1;
  const rawP = prev ? clamp01((f - curr.at) / morphDur) : 1;
  const enterP = idx === 0 ? springAt(f, stages[0].at, SPRING.editorial) : 1;

  const currSize = curr.size ?? defaultSize;
  const prevSize = prev ? (prev.size ?? defaultSize) : currSize;
  const sizeNow = lerp(prevSize, currSize, p);
  const currColor = curr.color ?? C.ink;
  const prevColor = prev ? (prev.color ?? C.ink) : currColor;

  const currChars = [...curr.word];
  const currSlots = layoutWordSlots(currChars, currSize);

  const textShadow = halo
    ? '0 0 18px rgba(246, 238, 225, 0.94), 0 0 36px rgba(246, 238, 225, 0.68)'
    : undefined;
  const haloStroke: React.CSSProperties = {};

  const glyphs: React.ReactNode[] = [];

  if (!prev || rawP >= 0.999) {
    currChars.forEach((ch, j) => {
      const dy = (1 - enterP) * 26;
      glyphs.push(
        <span
          key={`s-${idx}-${j}`}
          style={{
            position: 'absolute',
            left: '50%',
            top: 0,
            transform: `translate(calc(-50% + ${currSlots[j].toFixed(1)}px), ${dy.toFixed(1)}px)`,
            ...fontProps(TF.displayBold, currSize),
            color: currColor,
            opacity: clamp01(enterP * 1.4),
            textShadow,
            ...haloStroke,
            whiteSpace: 'pre',
          }}
        >
          {ch}
        </span>,
      );
    });
  } else {
    const prevChars = [...prev.word];
    const prevSlots = layoutWordSlots(prevChars, prevSize);
    const pairs = matchGlyphPairs(prevChars, currChars);
    const matchedPrev = new Set(pairs.map(([a]) => a));
    const matchedCurr = new Map(pairs.map(([a, b]) => [b, a]));

    // 1. Dropped glyphs from previous word: staggered micro-hop + brisk parabolic gravity tumble!
    let dropRank = 0;
    prevChars.forEach((ch, i) => {
      if (matchedPrev.has(i)) return;
      const stagger = dropRank * 0.08;
      dropRank++;
      const dropT = clamp01((rawP - stagger) / Math.max(0.25, 1 - stagger));
      // Parabolic gravity arc: tiny upward pop (-26px) then lively downward tumble (+360px)
      const dy = -28 * dropT + 380 * dropT * dropT;
      const dx = (i - prevChars.length / 2) * 14 * dropT + (dropRank % 2 === 0 ? 18 : -18) * dropT;
      const rot = (dropRank % 2 === 0 ? 1 : -1) * (58 + (i % 3) * 14) * dropT;
      // Stay clearly visible through the tumble, then fade gracefully in the last 40%
      const dropOp = dropT < 0.52 ? 0.9 : clamp01(0.9 * (1 - (dropT - 0.52) / 0.48));
      glyphs.push(
        <span
          key={`drop-${idx}-${i}`}
          style={{
            position: 'absolute',
            left: '50%',
            top: 0,
            transform: `translate(calc(-50% + ${(prevSlots[i] + dx).toFixed(1)}px), ${dy.toFixed(1)}px) rotate(${rot.toFixed(1)}deg) scale(${(1 - 0.14 * dropT).toFixed(3)})`,
            ...fontProps(TF.displayBold, prevSize),
            color: dropT > 0.08 ? C.redText : prevColor,
            opacity: dropOp,
            textShadow,
            ...haloStroke,
            whiteSpace: 'pre',
          }}
        >
          {ch}
        </span>,
      );
    });

    // 2. Surviving & newly inserted glyphs of current word
    let insRank = 0;
    currChars.forEach((ch, j) => {
      const fromI = matchedCurr.get(j);
      if (fromI !== undefined) {
        // Shared letter glides smoothly along a lively subtle upward arc with scale breath!
        const x = lerp(prevSlots[fromI], currSlots[j], p);
        const hopY = -16 * Math.sin(Math.PI * p);
        const breath = 1 + 0.07 * Math.sin(Math.PI * p);
        const displayCh = p < 0.5 ? prevChars[fromI] : ch;
        glyphs.push(
          <span
            key={`glide-${idx}-${j}`}
            style={{
              position: 'absolute',
              left: '50%',
              top: 0,
              transform: `translate(calc(-50% + ${x.toFixed(1)}px), ${hopY.toFixed(1)}px) scale(${breath.toFixed(3)})`,
              ...fontProps(TF.displayBold, Math.round(sizeNow)),
              color: p < 0.5 ? prevColor : currColor,
              textShadow,
              ...haloStroke,
              whiteSpace: 'pre',
            }}
          >
            {displayCh}
          </span>,
        );
      } else {
        // Newly inserted letter bounces in dynamically with spring overshoot + slight rotation settle!
        const insDelay = insRank * 3;
        insRank++;
        const sp = springAt(f, curr.at + 4 + insDelay, SPRING.bounce);
        const dy = (1 - sp) * -62;
        const rot = (1 - sp) * (insRank % 2 === 0 ? -14 : 14);
        const sc = 0.65 + 0.35 * sp;
        glyphs.push(
          <span
            key={`ins-${idx}-${j}`}
            style={{
              position: 'absolute',
              left: '50%',
              top: 0,
              transform: `translate(calc(-50% + ${currSlots[j].toFixed(1)}px), ${dy.toFixed(1)}px) rotate(${rot.toFixed(1)}deg) scale(${sc.toFixed(3)})`,
              ...fontProps(TF.displayBold, currSize),
              color: currColor,
              opacity: clamp01(sp * 1.45),
              textShadow,
              ...haloStroke,
              whiteSpace: 'pre',
            }}
          >
            {ch}
          </span>,
        );
      }
    });
  }

  // Eyebrow language label cross-fades cleanly above the morphing word
  const langOp = prev ? eased(p, 0.25, 0.85, easeOutCubic) : clamp01(enterP * 1.4);

  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        top: y,
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          textAlign: 'center',
          ...fontProps(TF.numeral, 22),
          letterSpacing: '0.26em',
          textTransform: 'uppercase',
          color: '#3B2D20',
          opacity: langOp,
          textShadow,
          marginBottom: 22,
        }}
      >
        {curr.lang}
      </div>
      <div style={{ position: 'relative', height: Math.round(currSize * 1.28) }}>{glyphs}</div>
      {curr.subNote ? (
        <div
          style={{
            textAlign: 'center',
            ...fontProps(TF.caption, 32),
            color: C.redText,
            fontStyle: 'italic',
            opacity: langOp,
            marginTop: 14,
            textShadow,
          }}
        >
          {curr.subNote}
        </div>
      ) : null}
    </div>
  );
};

/**
 * Hybrid Static-or-I2V Animated Plate:
 * Plays an I2V animated loop (`videoSrc`, e.g. `.mp4` or transparent VP9 `.webm`) via
 * `<OffthreadVideo>` when supplied in `ASSETS`, or gracefully falls back to static `imageSrc`
 * so episodes render cleanly at every stage of asset production!
 */
export const AnimatedPlate: React.FC<{
  videoSrc?: string | null;
  imageSrc?: string | null;
  loopFrames?: number;
  fit?: 'cover' | 'contain';
  style?: React.CSSProperties;
}> = ({ videoSrc, imageSrc, loopFrames = 240, fit = 'cover', style }) => {
  const mediaStyle: React.CSSProperties = {
    width: '100%',
    height: '100%',
    objectFit: fit,
    ...style,
  };
  if (videoSrc) {
    const isAlphaWebm = videoSrc.toLowerCase().endsWith('.webm');
    return (
      <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
        <Loop durationInFrames={loopFrames}>
          <OffthreadVideo
            src={staticFile(videoSrc)}
            muted
            transparent={isAlphaWebm}
            style={mediaStyle}
          />
        </Loop>
      </div>
    );
  }
  if (imageSrc) {
    return <Img src={staticFile(imageSrc)} style={mediaStyle} />;
  }
  return null;
};

/**
 * Stacked narrative lines where previous sentences linger as soft 5–8% parchment
 * ghosts above the active line.
 */
export const GhostLeadStack: React.FC<{
  lines: ReadonlyArray<{ text: string; at: number; outAt?: number }>;
  f: number;
  x?: number;
  y?: number;
  width?: number;
  size?: number;
  lineGap?: number;
  ghostOpacity?: number;
  color?: string;
  style?: React.CSSProperties;
}> = ({
  lines,
  f,
  x = STYLE.layout.editorial.marginX,
  y = STYLE.layout.editorial.leadY,
  width = STYLE.layout.editorial.contentWidth,
  size = 54,
  lineGap = 16,
  ghostOpacity = 0.075,
  color = C.ink,
  style,
}) => {
  const TF = useThemeFonts();
  let activeIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (f >= lines[i].at) activeIdx = i;
  }
  if (activeIdx < 0) return null;

  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: y,
        width,
        display: 'flex',
        flexDirection: 'column',
        gap: lineGap,
        pointerEvents: 'none',
        ...style,
      }}
    >
      {lines.map((line, idx) => {
        if (f < line.at - 4) return null;
        const pIn = eased(f, line.at, line.at + 20, easeInOutCubic);
        const nextStart = lines[idx + 1]?.at ?? line.outAt ?? Infinity;
        const fadeStart = nextStart === Infinity ? Infinity : nextStart - 10;
        const pGhost =
          fadeStart === Infinity ? 0 : eased(f, fadeStart, fadeStart + 24, easeOutCubic);
        const alpha = lerp(pIn, ghostOpacity, pGhost);
        const dy = (1 - pIn) * 14;
        return (
          <div
            key={idx}
            style={{
              ...fontProps(TF.caption, size),
              lineHeight: 1.26,
              color,
              opacity: alpha,
              transform: `translateY(${dy.toFixed(1)}px)`,
            }}
          >
            {renderInlineRed(line.text.replace(/\\n/g, '\n'))}
          </div>
        );
      })}
    </div>
  );
};

/**
 * 1.70x editorial word zoom push (over 0.60s using easeInOutCubic) with optional accent character range.
 */
export const WordZoomStage: React.FC<{
  word: string;
  f: number;
  zoomAt: number;
  zoomFrames?: number;
  startScale?: number;
  endScale?: number;
  size?: number;
  y?: number;
  color?: string;
  accentRange?: readonly [number, number];
  subNote?: string;
  style?: React.CSSProperties;
}> = ({
  word,
  f,
  zoomAt,
  zoomFrames = 36,
  startScale = 1.0,
  endScale = 1.7,
  size = 132,
  y = 860,
  color = C.ink,
  accentRange,
  subNote,
  style,
}) => {
  const TF = useThemeFonts();
  const z = eased(f, zoomAt, zoomAt + zoomFrames, easeInOutCubic);
  const sc = lerp(startScale, endScale, z);
  const chars = [...word];

  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        top: y,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        pointerEvents: 'none',
        ...style,
      }}
    >
      <div
        style={{
          ...fontProps(TF.displayBold, size),
          lineHeight: 1.0,
          color,
          transform: `scale(${sc.toFixed(4)})`,
          transformOrigin: '50% 50%',
          whiteSpace: 'pre',
        }}
      >
        {chars.map((ch, idx) => {
          const isAccent = Boolean(accentRange && idx >= accentRange[0] && idx < accentRange[1]);
          return (
            <span key={idx} style={{ color: isAccent ? C.redText : color }}>
              {ch}
            </span>
          );
        })}
      </div>
      {subNote ? (
        <div
          style={{
            marginTop: Math.round(size * 0.32),
            ...fontProps(TF.label, 19),
            letterSpacing: '0.18em',
            textTransform: 'uppercase',
            color: C.labelDark,
            opacity: eased(f, zoomAt + 8, zoomAt + 28, easeOutCubic),
          }}
        >
          {subNote}
        </div>
      ) : null}
    </div>
  );
};

/**
 * Borderless top-vs-bottom hairline etymology comparison stage.
 */
export const SplitComparison: React.FC<{
  f: number;
  at: number;
  topLabel: string;
  topWord: string;
  topNote?: string;
  bottomLabel: string;
  bottomWord: string;
  bottomNote?: string;
  y?: number;
  ruleColor?: string;
  accentTop?: boolean;
  accentBottom?: boolean;
  style?: React.CSSProperties;
}> = ({
  f,
  at,
  topLabel,
  topWord,
  topNote,
  bottomLabel,
  bottomWord,
  bottomNote,
  y = 640,
  ruleColor = C.rule,
  accentTop = false,
  accentBottom = true,
  style,
}) => {
  const TF = useThemeFonts();
  const pTop = springAt(f, at, SPRING.editorial);
  const pRule = eased(f, at + 8, at + 30, easeOutExpo);
  const pBot = springAt(f, at + 16, SPRING.editorial);
  if (pTop <= 0.005) return null;

  return (
    <div
      style={{
        position: 'absolute',
        left: STYLE.layout.editorial.marginX,
        top: y,
        width: STYLE.layout.editorial.contentWidth,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        textAlign: 'center',
        pointerEvents: 'none',
        ...style,
      }}
    >
      <div
        style={{
          opacity: clamp01(pTop * 1.4),
          transform: `translateY(${((1 - pTop) * 16).toFixed(1)}px)`,
          paddingBottom: 34,
        }}
      >
        <div
          style={{
            ...fontProps(TF.label, 20),
            letterSpacing: '0.2em',
            textTransform: 'uppercase',
            color: C.labelDark,
            marginBottom: 20,
          }}
        >
          {topLabel}
        </div>
        <div
          style={{
            ...fontProps(TF.displayBold, 112),
            color: accentTop ? C.redText : C.ink,
            lineHeight: 1.08,
          }}
        >
          {topWord}
        </div>
        {topNote ? (
          <div style={{ ...fontProps(TF.caption, 32), fontStyle: 'italic', color: C.labelDark, marginTop: 14 }}>
            {topNote}
          </div>
        ) : null}
      </div>

      <div
        style={{
          height: 2,
          width: `${(pRule * 100).toFixed(1)}%`,
          backgroundColor: ruleColor,
        }}
      />

      <div
        style={{
          opacity: clamp01(pBot * 1.4),
          transform: `translateY(${((1 - pBot) * 18).toFixed(1)}px)`,
          paddingTop: 34,
        }}
      >
        <div
          style={{
            ...fontProps(TF.label, 20),
            letterSpacing: '0.2em',
            textTransform: 'uppercase',
            color: C.labelDark,
            marginBottom: 20,
          }}
        >
          {bottomLabel}
        </div>
        <div
          style={{
            ...fontProps(TF.displayBold, 112),
            color: accentBottom ? C.redText : C.ink,
            lineHeight: 1.08,
          }}
        >
          {bottomWord}
        </div>
        {bottomNote ? (
          <div style={{ ...fontProps(TF.caption, 32), fontStyle: 'italic', color: C.labelDark, marginTop: 14 }}>
            {bottomNote}
          </div>
        ) : null}
      </div>
    </div>
  );
};
