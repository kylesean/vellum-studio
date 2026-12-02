import React from 'react';
import { AbsoluteFill, Img, staticFile } from 'remotion';
import { C, COVER_3X4, COVER_4X3, type FontThemeName, fontCss, getThemeFonts } from './theme';
import { useVellumFonts } from './fonts';
import { Grain, INK_BLEED_FILTER, InkBleedDefs, PageVignette } from './grain';
import { renderInlineRed } from './kit';

/* ------------------------------------------------------------------------- *
 * Vellum Studio — Topic-Tailored Editorial Cover Engine (4:3 & 3:4)
 *
 * Generates museum-grade high-CTR covers adapted per episode genre:
 *   - `book_folio`   : Warm parchment folio + double hairline + giant English
 *                      display word + Chinese hook + dip-pen hero cutout &
 *                      optional companion prop (ideal for history/objects).
 *   - `atlas_poster` : Borderless Mode A/C/D map plate framed in parchment
 *                      vignette + bold typographic stamp + floating journey
 *                      sprite (ideal for word-journey / cartography topics).
 *   - `night_folio`  : Deep Prussian-blue nocturnal plate + porcelain-ivory
 *                      typography + luminous hero cutout (ideal for trade/mystery).
 * ------------------------------------------------------------------------- */

export interface CoverConfig {
  /** Cover visual archetype matched to episode theme. */
  archetype: 'book_folio' | 'atlas_poster' | 'night_folio';
  /** Optional historical display font preset ('classic' | 'letterpress' | 'editorial' | 'lapidary' | 'literary'). */
  fontTheme?: FontThemeName;
  /** Uppercase small category eyebrow (e.g. "WORD ORIGINS · ROME 100 BC"). */
  eyebrow: string;
  /** Giant display keyword in EB Garamond Bold Italic (e.g. "candidate" or "sugar"). */
  heroWord: string;
  /** Concise high-CTR Chinese hook title (supports `*brick-red*` inline highlight). */
  zhTitle?: string;
  /** Optional English-first headline when creating English-only covers (supports `*brick-red*`). */
  enTitle?: string;
  /** Short secondary editorial sub-line (e.g. "古罗马参选者为何把白袍涂满白垩？"). */
  zhSubtitle?: string;
  /** English-first sub-line, used when the cover has no `zhSubtitle`. */
  enSubtitle?: string;
  /** Optional etymology formula pill/ribbon (e.g. "śarkarā → sukkar → sugar"). */
  etymologyChain?: string;
  /** Primary hero dip-pen cutout PNG path relative to public/. */
  heroImage: string;
  /** Optional smaller companion cutout prop relative to public/. */
  companionImage?: string;
  /** Placement of companion cutout in the 3:4 portrait stage (default 'bottom-right'). */
  companionPosition?: 'bottom-right' | 'bottom-left' | 'top-right';
  /** Optional map/scene backdrop relative to public/ (used by `atlas_poster` or subtle texture). */
  backdropImage?: string;
  /** Optional second map layer (e.g. Mode D `eurasia_coast.png` or highlighted zone). */
  backdropOverlay?: string;
  /** Optional backdrop crop/scale tuning for atlas_poster. */
  backdropTransform?: string;
  /** Subtle edition footer text (default "VELLUM ATLAS · WORD ORIGINS"). */
  footerNote?: string;
}

export const EditorialCover: React.FC<{
  config: CoverConfig;
  aspect: '4x3' | '3x4';
}> = ({ config, aspect }) => {
  useVellumFonts();
  const F = getThemeFonts(config.fontTheme ?? 'classic');
  const isWide = aspect === '4x3';
  // Single source of truth for the cover canvas (theme.ts) — never duplicate 1660/1242 here.
  const H = isWide ? COVER_4X3.height : COVER_3X4.height;
  const isNight = config.archetype === 'night_folio';
  const isAtlas = config.archetype === 'atlas_poster';

  const bg = isNight ? C.nightBlue : C.paper;
  const primaryInk = isNight ? '#F8F2E7' : C.ink;
  const subInk = isNight ? '#C8D6E1' : '#5E4B38';
  const accent = isNight ? '#E49B74' : C.redText;
  const ruleColor = isNight ? 'rgba(234, 222, 198, 0.34)' : C.rule;

  const pad = isWide ? 82 : 76;
  const hasDescender = /[gjpqy]/.test(config.heroWord);
  // Approximate EB Garamond Bold Italic advance per character class. A flat
  // 0.56em/char guess over-sizes narrow words and clips the final letter.
  const coverAdv = (ch: string): number => {
    if (ch === ' ') return 0.25;
    if ("iljItf.,'·-".includes(ch)) return 0.29;
    if ('mwMW'.includes(ch)) return 0.80;
    if ('rscz'.includes(ch)) return 0.44;
    if (ch === ch.toUpperCase() && ch !== ch.toLowerCase()) return 0.62;
    return 0.50;
  };
  const heroAdvance = [...config.heroWord].reduce((a, c) => a + coverAdv(c), 0);
  const heroWordSize = isWide
    ? Math.max(96, Math.min(182, Math.floor(860 / Math.max(4, heroAdvance))))
    : Math.max(104, Math.min(198, Math.floor(960 / Math.max(4, heroAdvance))));

  return (
    <AbsoluteFill style={{ backgroundColor: bg, overflow: 'hidden' }}>
      <InkBleedDefs boilFps={0} />
      {/* Optional Atlas Map Backdrop (for `atlas_poster` genre) */}
      {isAtlas && config.backdropImage ? (
        <AbsoluteFill style={{ opacity: 0.92 }}>
          <div
            style={{
              position: 'absolute',
              inset: 0,
              transform: config.backdropTransform || (isWide ? 'scale(1.06)' : 'scale(1.22)'),
              transformOrigin: '50% 54%',
            }}
          >
            <Img
              src={staticFile(config.backdropImage)}
              style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
            />
            {config.backdropOverlay ? (
              <Img
                src={staticFile(config.backdropOverlay)}
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
              />
            ) : null}
          </div>
          {/* Editorial parchment curtain so headline always reads with razor-sharp contrast */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: isWide
                ? `linear-gradient(90deg, ${C.paper} 0%, rgba(246,238,225,0.96) 44%, rgba(246,238,225,0.34) 74%, rgba(246,238,225,0.14) 100%)`
                : `linear-gradient(180deg, ${C.paper} 0%, rgba(246,238,225,0.95) 38%, rgba(246,238,225,0.28) 66%, rgba(246,238,225,0.88) 100%)`,
            }}
          />
        </AbsoluteFill>
      ) : null}

      {/* Classical book-folio outer double hairline border */}
      <div
        style={{
          position: 'absolute',
          left: 36,
          right: 36,
          top: 36,
          bottom: 36,
          border: `2px solid ${ruleColor}`,
          pointerEvents: 'none',
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: 46,
          right: 46,
          top: 46,
          bottom: 46,
          border: `1px solid ${ruleColor}`,
          opacity: 0.65,
          pointerEvents: 'none',
        }}
      />

      {isWide ? (
        /* ======================== 4:3 HORIZONTAL EDITORIAL SPREAD (1660x1242) ======================== */
        <>
          {/* Left editorial typography column */}
          <div
            style={{
              position: 'absolute',
              left: pad + 18,
              top: pad + 26,
              width: 840,
              bottom: pad + 24,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
            }}
          >
            <div>
              <div
                style={{
                  font: fontCss(F.label, 22),
                  letterSpacing: '0.22em',
                  textTransform: 'uppercase',
                  color: accent,
                }}
              >
                {config.eyebrow}
              </div>

              <div
                style={{
                  font: fontCss(F.displayBold, heroWordSize),
                  color: accent,
                  lineHeight: 1.04,
                  marginTop: 28,
                  filter: INK_BLEED_FILTER,
                }}
              >
                {config.heroWord}
              </div>

              {/* Hand-drawn brick-red accent rule (descender-safe clearance) */}
              <svg width={520} height={18} style={{ display: 'block', marginTop: hasDescender ? 32 : 18 }}>
                <path
                  d="M 2 9 Q 260 13 516 7"
                  fill="none"
                  stroke={accent}
                  strokeWidth={5}
                  strokeLinecap="round"
                />
              </svg>

              {/* High-CTR Chinese or English-first headline */}
              {config.zhTitle || config.enTitle ? (
                <div
                  style={{
                    fontFamily: config.zhTitle
                      ? '"Noto Serif CJK SC", "Source Han Serif SC", serif'
                      : `"${F.display.family}", serif`,
                    fontWeight: 700,
                    fontSize: config.zhTitle ? 64 : 56,
                    color: primaryInk,
                    lineHeight: 1.24,
                    marginTop: 36,
                    letterSpacing: config.zhTitle ? '0.02em' : '0.005em',
                    whiteSpace: 'pre-line',
                  }}
                >
                  {renderInlineRed(config.zhTitle ?? config.enTitle ?? '', undefined, accent)}
                </div>
              ) : null}

              {config.zhSubtitle || config.enSubtitle ? (
                <div
                  style={{
                    fontFamily: config.zhSubtitle
                      ? '"Noto Serif CJK SC", "Source Han Serif SC", serif'
                      : `"${F.caption.family}", serif`,
                    fontWeight: 400,
                    fontSize: config.zhSubtitle ? 32 : 30,
                    fontStyle: config.zhSubtitle ? 'normal' : 'italic',
                    color: subInk,
                    lineHeight: 1.48,
                    marginTop: 22,
                    letterSpacing: config.zhSubtitle ? '0.04em' : '0.01em',
                  }}
                >
                  {config.zhSubtitle ?? config.enSubtitle}
                </div>
              ) : null}
            </div>

            {/* Bottom etymology chain & folio colophon */}
            <div>
              {config.etymologyChain ? (
                <div
                  style={{
                    display: 'inline-block',
                    padding: '10px 26px',
                    backgroundColor: isNight ? 'rgba(246, 238, 225, 0.12)' : C.card,
                    border: `1.5px solid ${ruleColor}`,
                    borderRadius: 6,
                    font: fontCss(F.displayBold, 32),
                    color: primaryInk,
                    letterSpacing: '0.02em',
                    marginBottom: 22,
                  }}
                >
                  {config.etymologyChain}
                </div>
              ) : null}
              <div
                style={{
                  font: fontCss(F.numeral, 19),
                  letterSpacing: '0.24em',
                  textTransform: 'uppercase',
                  color: subInk,
                  opacity: 0.78,
                }}
              >
                {config.footerNote || 'VELLUM STUDIO · VISUAL ETYMOLOGY'}
              </div>
            </div>
          </div>

          {/* Right visual illustration showcase */}
          <div
            style={{
              position: 'absolute',
              right: pad + 8,
              top: pad + 18,
              width: 620,
              height: H - pad * 2 - 36,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {/* Soft warm luminous medallion behind cutout */}
            {!isAtlas ? (
              <div
                style={{
                  position: 'absolute',
                  width: 520,
                  height: 520,
                  borderRadius: '50%',
                  background: isNight
                    ? 'radial-gradient(circle, rgba(246,238,225,0.22) 0%, rgba(246,238,225,0) 70%)'
                    : 'radial-gradient(circle, rgba(255,255,255,0.72) 0%, rgba(255,255,255,0) 72%)',
                }}
              />
            ) : null}
            <Img
              src={staticFile(config.heroImage)}
              style={{
                maxWidth: config.companionImage ? '82%' : '90%',
                maxHeight: '88%',
                objectFit: 'contain',
                position: 'relative',
                transform: config.companionImage ? 'translateX(-46px)' : undefined,
              }}
            />
            {config.companionImage ? (
              <div
                style={{
                  position: 'absolute',
                  right: 0,
                  bottom: 20,
                  width: 196,
                  height: 196,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Img
                  src={staticFile(config.companionImage)}
                  style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
                />
              </div>
            ) : null}
          </div>
        </>
      ) : (
        /* ======================== 3:4 PORTRAIT BOOK-COVER POSTER (1242x1660) ======================== */
        <>
          {/* Upper editorial header stack */}
          <div
            style={{
              position: 'absolute',
              left: pad + 14,
              right: pad + 14,
              top: pad + 26,
              textAlign: 'center',
            }}
          >
            <div
              style={{
                font: fontCss(F.label, 22),
                letterSpacing: '0.24em',
                textTransform: 'uppercase',
                color: accent,
              }}
            >
              {config.eyebrow}
            </div>

            <div
              style={{
                font: fontCss(F.displayBold, heroWordSize),
                color: accent,
                lineHeight: 1.04,
                marginTop: 22,
                filter: INK_BLEED_FILTER,
              }}
            >
              {config.heroWord}
            </div>

            <svg width={520} height={18} style={{ display: 'block', margin: hasDescender ? '34px auto 0' : '18px auto 0' }}>
              <path
                d="M 4 9 Q 260 13 516 7"
                fill="none"
                stroke={accent}
                strokeWidth={5}
                strokeLinecap="round"
              />
            </svg>

            {config.zhTitle || config.enTitle ? (
              <div
                style={{
                  fontFamily: config.zhTitle
                    ? '"Noto Serif CJK SC", "Source Han Serif SC", serif'
                    : `"${F.display.family}", serif`,
                  fontWeight: 700,
                  fontSize: config.zhTitle ? 60 : 52,
                  color: primaryInk,
                  lineHeight: 1.24,
                  marginTop: 30,
                  letterSpacing: config.zhTitle ? '0.02em' : '0.005em',
                  whiteSpace: 'pre-line',
                }}
              >
                {renderInlineRed(config.zhTitle ?? config.enTitle ?? '', undefined, accent)}
              </div>
            ) : null}

            {config.zhSubtitle || config.enSubtitle ? (
              <div
                style={{
                  fontFamily: config.zhSubtitle
                    ? '"Noto Serif CJK SC", "Source Han Serif SC", serif'
                    : `"${F.caption.family}", serif`,
                  fontWeight: 400,
                  fontSize: 30,
                  fontStyle: config.zhSubtitle ? 'normal' : 'italic',
                  color: subInk,
                  lineHeight: 1.44,
                  marginTop: 14,
                  letterSpacing: config.zhSubtitle ? '0.05em' : '0.01em',
                }}
              >
                {config.zhSubtitle ?? config.enSubtitle}
              </div>
            ) : null}
          </div>

          {/* Center-lower dip-pen illustration stage */}
          <div
            style={{
              position: 'absolute',
              left: pad + 30,
              right: pad + 30,
              top: 675,
              bottom: 205,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {!isAtlas ? (
              <div
                style={{
                  position: 'absolute',
                  width: 580,
                  height: 580,
                  borderRadius: '50%',
                  background: isNight
                    ? 'radial-gradient(circle, rgba(246,238,225,0.22) 0%, rgba(246,238,225,0) 70%)'
                    : 'radial-gradient(circle, rgba(255,255,255,0.72) 0%, rgba(255,255,255,0) 72%)',
                }}
              />
            ) : null}
            <Img
              src={staticFile(config.heroImage)}
              style={{
                maxWidth: config.companionImage && isAtlas ? '78%' : '84%',
                maxHeight: '90%',
                objectFit: 'contain',
                position: 'relative',
                transform:
                  config.companionImage && config.companionPosition === 'top-right'
                    ? 'translate(-18px, 30px)'
                    : config.companionImage && config.companionPosition === 'bottom-left'
                      ? 'translate(24px, -16px)'
                      : undefined,
              }}
            />
            {config.companionImage ? (
              <div
                style={{
                  position: 'absolute',
                  ...(config.companionPosition === 'top-right'
                    ? { right: 26, top: 8 }
                    : config.companionPosition === 'bottom-left'
                      ? { left: 26, bottom: 16 }
                      : { right: 32, bottom: 18 }),
                  width: 215,
                  height: 215,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Img
                  src={staticFile(config.companionImage)}
                  style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
                />
              </div>
            ) : null}
          </div>

          {/* Footer etymology badge + colophon */}
          <div
            style={{
              position: 'absolute',
              left: pad,
              right: pad,
              bottom: pad + 8,
              textAlign: 'center',
            }}
          >
            {config.etymologyChain ? (
              <div
                style={{
                  display: 'inline-block',
                  padding: '9px 28px',
                  backgroundColor: isNight ? 'rgba(246, 238, 225, 0.12)' : C.card,
                  border: `1.5px solid ${ruleColor}`,
                  borderRadius: 6,
                  font: fontCss(F.displayBold, 31),
                  color: primaryInk,
                  marginBottom: 18,
                }}
              >
                {config.etymologyChain}
              </div>
            ) : null}
            <div
              style={{
                font: fontCss(F.numeral, 18),
                letterSpacing: '0.26em',
                textTransform: 'uppercase',
                color: subInk,
                opacity: 0.78,
              }}
            >
              {config.footerNote || 'VELLUM STUDIO · VISUAL ETYMOLOGY'}
            </div>
          </div>
        </>
      )}

      {/* Fixed screen-space parchment grain */}
      <PageVignette strength={isNight ? 0.10 : 0.04} dark={isNight} />
      <Grain opacity={isNight ? 0.06 : 0.08} boilFps={0} />
    </AbsoluteFill>
  );
};
