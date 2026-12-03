import React from 'react';
import { AbsoluteFill, staticFile } from 'remotion';

/**
 * Purified Print-Surface Engine for Vellum Studio:
 *   1. `<Grain>`          — Ultra-fine, static (zero H.264 boil shimmer) archival paper tooth
 *                           that preserves luminous ivory paper clarity and crisp 2K vector edges.
 *   2. `<PageVignette>`   — Whisper-subtle edge depth (never muddies ivory margins).
 *   3. `<InkBleedDefs>`   — Optional opt-in SVG defs (disabled by default so 2K vector curves
 *                           stay razor-smooth without displacement aliasing).
 */

export const INK_BLEED_FILTER = 'url(#vellum-ink-bleed)';
export const INK_SOFT_FILTER = 'url(#vellum-ink-soft)';

/** Ultra-fine static archival satin paper tooth (zero 12fps H.264 shimmer, zero blotchy clouds). */
export const Grain: React.FC<{ opacity?: number; boilFps?: number }> = ({
  opacity = 0.08,
}) => {
  if (opacity <= 0.005) return null;
  return (
    <AbsoluteFill
      style={{
        pointerEvents: 'none',
        mixBlendMode: 'multiply',
        opacity,
        backgroundImage: `url(${staticFile('textures/paper_grain_512.png')})`,
        backgroundRepeat: 'repeat',
        backgroundSize: '512px 512px',
      }}
    />
  );
};

/** Whisper-subtle edge vignette (default 0.05 — keeps warm ivory paper luminous and spotless). */
export const PageVignette: React.FC<{ strength?: number; dark?: boolean }> = ({
  strength = 0.05,
  dark = false,
}) => {
  if (strength <= 0.005) return null;
  const edge = dark
    ? `rgba(4, 10, 22, ${(strength * 2.2).toFixed(3)})`
    : `rgba(60, 44, 28, ${strength.toFixed(3)})`;
  return (
    <AbsoluteFill
      style={{
        pointerEvents: 'none',
        background: `radial-gradient(ellipse 84% 82% at 50% 48%, rgba(0,0,0,0) 64%, ${edge} 100%)`,
      }}
    />
  );
};

/** Optional opt-in SVG defs (gentle static filter; disabled by default for razor-clean vector typography). */
export const InkBleedDefs: React.FC<{ boilFps?: number }> = () => (
  <svg
    width={0}
    height={0}
    style={{ position: 'absolute', width: 0, height: 0, pointerEvents: 'none' }}
    aria-hidden="true"
  >
    <defs>
      <filter id="vellum-ink-bleed" x="-4%" y="-4%" width="108%" height="108%">
        <feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves={2} seed={3} result="noise" />
        <feDisplacementMap in="SourceGraphic" in2="noise" scale={0.45} xChannelSelector="R" yChannelSelector="G" />
      </filter>
      <filter id="vellum-ink-soft" x="-4%" y="-4%" width="108%" height="108%">
        <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves={2} seed={3} result="noise" />
        <feDisplacementMap in="SourceGraphic" in2="noise" scale={0.3} xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </defs>
  </svg>
);
