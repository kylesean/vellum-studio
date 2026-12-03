import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { fontCss, getThemeFonts, VELLUM_HEIGHT, VELLUM_WIDTH } from './theme';
import { getThemePack, type SubtitleLayoutMode, type ThemePack } from './themePack';
import {
  AnimatedPlate,
  ArchivalSlip,
  ConstellationPlot,
  type DualSubtitleCue,
  EditorialStage,
  EquationMorph,
  EtymologyBracket,
  GlyphAnatomy,
  InkUnderline,
  MapPinLabel,
  PronunciationWave,
  SemanticLadder,
  SundialArc,
  TallyMarks,
  ThermometerGauge,
} from './kit';
import { clamp01, eased, easeOutCubic, easeOutExpo, lerp, SPRING, springAt } from './motion';
import { AmbientParticles, CameraRig, GlyphIris, LivingProp, MotionTransition, ParallaxGroundBand } from './cinema';
import type { CameraPreset, PropMotionPreset, ShotSpec, StoryboardSpec } from '../cli/schemas';
export type { ShotSpec, StoryboardSpec };

/**
 * Maps a camera preset to concrete `CameraRig` numbers.
 *
 * Every preset is a one-directional eased travel. Pan presets carry a base scale
 * above 1.0 so panning never reveals the stage behind the content. Values are kept
 * conservative on purpose: the shot's typography sits on a 96px margin, and at
 * scale 1.06 that margin still lands at x≈75px, comfortably on screen.
 */
function cameraPresetToRig(preset: CameraPreset | undefined): {
  startScale: number;
  endScale: number;
  startX: number;
  endX: number;
  startY: number;
  endY: number;
} | null {
  switch (preset) {
    case 'none':
      return null;
    case 'pull_out':
      return { startScale: 1.06, endScale: 1.0, startX: 0, endX: 0, startY: 0, endY: 0 };
    case 'pan_left':
      return { startScale: 1.06, endScale: 1.06, startX: 20, endX: -20, startY: 0, endY: 0 };
    case 'pan_right':
      return { startScale: 1.06, endScale: 1.06, startX: -20, endX: 20, startY: 0, endY: 0 };
    case 'pan_up':
      return { startScale: 1.06, endScale: 1.06, startX: 0, endX: 0, startY: 22, endY: -22 };
    case 'pan_down':
      return { startScale: 1.06, endScale: 1.06, startX: 0, endX: 0, startY: -22, endY: 22 };
    case 'push_in':
    default:
      return { startScale: 1.0, endScale: 1.06, startX: 0, endX: 0, startY: 0, endY: 0 };
  }
}

/* ------------------------------------------------------------------------- *
 * Declarative Storyboard Compiler (Weak-Model-Proof High-Craft Engine)
 *
 * Compiles any Zod-validated `episodes/<slug>/storyboard.json` + ThemePack
 * into a deterministic 60fps Remotion episode using 8 curated Shot primitives.
 *
 * Weak/cheap LLMs only select Shot types + supply copy/asset IDs — they never
 * hand-write raw TSX coordinates or SVG limb geometry, guaranteeing consistent
 * publication-grade aesthetics across every episode.
 * ------------------------------------------------------------------------- */

export interface StoryboardBeat {
  readonly id: string;
  readonly f0: number;
  readonly f1: number;
  readonly start: number;
  readonly end: number;
}

export interface CustomSceneProps {
  readonly f: number;
  readonly f0: number;
  readonly f1: number;
  readonly dur: number;
  readonly theme: ThemePack;
  readonly isDark: boolean;
  readonly assets?: Readonly<Record<string, string | null>>;
  readonly props?: Readonly<Record<string, unknown>>;
}

export interface StoryboardRendererProps {
  readonly storyboard: StoryboardSpec;
  readonly audioFile: string;
  readonly fps: number;
  readonly beats: readonly StoryboardBeat[];
  readonly subtitles: readonly DualSubtitleCue[];
  readonly assets?: Readonly<Record<string, string | null>>;
  readonly customScenes?: Readonly<Record<string, React.FC<CustomSceneProps>>>;
  readonly themeOverride?: ThemePack;
}

function renderPropMedia(opts: {
  videoSrc: string | null;
  imageSrc: string | null;
  f: number;
  propMotion?: PropMotionPreset;
  isDark?: boolean;
}): React.ReactNode {
  const { videoSrc, imageSrc, f, propMotion, isDark = false } = opts;
  if (!videoSrc && imageSrc && propMotion && propMotion !== 'none') {
    return (
      <LivingProp
        src={imageSrc}
        f={f}
        mode={propMotion}
        amp={0.75}
        celFps={12}
        multiply={!isDark}
        style={{ width: '100%', height: '100%', objectFit: 'contain' }}
      />
    );
  }
  return <AnimatedPlate videoSrc={videoSrc} imageSrc={imageSrc} loopFrames={300} fit="contain" />;
}

function resolveAssetPath(
  key: string | undefined,
  assets?: Readonly<Record<string, string | null>>,
): string | null {
  if (!key) return null;
  if (assets) {
    // Prefer vector SVG companion when available for infinite sharpness
    const svgCand = assets[`${key}_svg`];
    if (typeof svgCand === 'string' && svgCand.length > 0) return svgCand;
    const direct = assets[key];
    if (typeof direct === 'string' && direct.length > 0) return direct;
  }
  if (key.includes('/') || /\.(png|jpg|jpeg|svg|webp|mp4|webm)$/i.test(key)) {
    return key.replace(/^public\//, '');
  }
  return null;
}

function formatSubtitles(
  cues: readonly DualSubtitleCue[],
  mode: SubtitleLayoutMode,
): readonly DualSubtitleCue[] {
  if (mode === 'none') return [];
  if (mode === 'en-zh') return cues;
  if (mode === 'zh-en') return cues.map((c) => ({ ...c, en: c.zh, zh: c.en }));
  if (mode === 'en') return cues.map((c) => ({ ...c, zh: '' }));
  return cues.map((c) => ({ ...c, en: c.zh, zh: '' }));
}

interface ResolvedShotWindow {
  shot: ShotSpec;
  f0: number;
  f1: number;
  startCut: number;
  endCut: number;
}

function computeShotWindows(
  shots: readonly ShotSpec[],
  beats: readonly StoryboardBeat[],
): ResolvedShotWindow[] {
  const beatMap = new Map(beats.map((b) => [b.id, b]));
  const raw = shots.map((shot) => {
    const matched = shot.beats
      .map((id) => beatMap.get(id))
      .filter((b): b is StoryboardBeat => Boolean(b));
    const f0 = matched.length ? Math.min(...matched.map((b) => b.f0)) : 0;
    const f1 = matched.length ? Math.max(...matched.map((b) => b.f1)) : 120;
    return { shot, f0, f1 };
  });

  return raw.map((cur, i) => {
    const prev = raw[i - 1];
    const next = raw[i + 1];
    const startCut = i === 0 ? 0 : Math.round((prev.f1 + cur.f0) / 2);
    const endCut = next ? Math.round((cur.f1 + next.f0) / 2) : Infinity;
    return { ...cur, startCut, endCut };
  });
}

export const StoryboardRenderer: React.FC<StoryboardRendererProps> = ({
  storyboard,
  audioFile,
  fps,
  beats,
  subtitles,
  assets,
  customScenes,
  themeOverride,
}) => {
  const f = useCurrentFrame();
  const theme = themeOverride ?? getThemePack(storyboard.theme);
  // `storyboard.fontTheme` overrides the pack's pairing; the pack's palette and art
  // direction are untouched, so type and colour can be chosen independently.
  const F = getThemeFonts(storyboard.fontTheme ?? theme.fontTheme);
  const P = theme.palette;

  const windows = computeShotWindows(storyboard.shots, beats);
  const active = windows.find((w) => f >= w.startCut && f < w.endCut) ?? windows[windows.length - 1];
  const isDark = Boolean(active?.shot.dark);
  const bgColor = isDark ? P.night : P.paper;
  const fgColor = isDark ? P.nightInk : P.ink;
  const mutedColor = isDark ? 'rgba(239, 230, 210, 0.68)' : P.inkMuted;

  const subMode: SubtitleLayoutMode = storyboard.subtitleLayout ?? theme.subtitleLayout;
  const formattedSubs = formatSubtitles(subtitles, subMode);

  const renderShot = (win: ResolvedShotWindow) => {
    const { shot, f0, f1, startCut } = win;
    const dur = Math.max(45, f1 - f0);
    const localP = clamp01((f - f0) / dur);
    const enterP = springAt(f, Math.max(0, startCut + 3), SPRING.editorial);
    const captionIn = eased(f, startCut, startCut + 18, easeOutCubic);

    const TopHeader = (
      <>
        {shot.eyebrow ? (
          <div
            style={{
              position: 'absolute',
              left: 96,
              right: 96,
              top: 164,
              textAlign: 'center',
              font: fontCss(F.label, 22),
              letterSpacing: '0.18em',
              textTransform: 'uppercase',
              color: isDark ? P.nightAccent : P.accent,
              opacity: captionIn,
            }}
          >
            {shot.eyebrow}
          </div>
        ) : null}
        {shot.topCaption ? (
          <div
            style={{
              position: 'absolute',
              left: 96,
              right: 96,
              top: shot.eyebrow ? 214 : 182,
              textAlign: 'center',
              font: fontCss(F.caption, 38),
              lineHeight: 1.38,
              color: fgColor,
              whiteSpace: 'pre-line',
              opacity: captionIn,
            }}
          >
            {shot.topCaption}
          </div>
        ) : null}
      </>
    );

    if (shot.type === 'title_hook') {
      const imgSrc = resolveAssetPath(shot.asset, assets);
      const vidSrc = resolveAssetPath(shot.videoAsset, assets);
      const pSuffix = springAt(f, f0 + Math.round(dur * 0.25), SPRING.editorial);
      const pSecond = springAt(f, f0 + Math.round(dur * 0.16), SPRING.editorial);
      const pLine = eased(f, f0 + Math.round(dur * 0.16), f0 + Math.round(dur * 0.46), easeOutCubic);
      return (
        <AbsoluteFill>
          {TopHeader}
          {/* The camera wraps the PICTURE only. Type stays pinned: scaling it would
              crop the margin and make reading feel unsteady. */}
          {imgSrc || vidSrc ? (
            <div
              style={{
                position: 'absolute',
                left: 540 - 250,
                top: 930,
                width: 500,
                height: 500,
                opacity: clamp01(enterP * 1.3),
              }}
            >
              {renderPropMedia({ videoSrc: vidSrc, imageSrc: imgSrc, f, propMotion: shot.propMotion, isDark })}
            </div>
          ) : null}
          <div
            style={{
              position: 'absolute',
              left: 96,
              right: 96,
              top: 460,
              textAlign: 'center',
              opacity: clamp01(enterP * 1.4),
              transform: `translateY(${((1 - enterP) * 26).toFixed(1)}px)`,
            }}
          >
            <div style={{ display: 'inline-flex', alignItems: 'baseline', lineHeight: 0.94 }}>
              <span style={{ font: fontCss(F.displayBold, 178), fontStyle: 'italic', color: fgColor }}>
                {shot.heroWord}
              </span>
              {shot.accentSuffix ? (
                <span
                  style={{
                    font: fontCss(F.displayBold, 178),
                    fontStyle: 'italic',
                    color: P.accent,
                    opacity: clamp01(pSuffix * 1.4),
                    transform: `translateX(${((1 - pSuffix) * -28).toFixed(1)}px)`,
                    display: 'inline-block',
                  }}
                >
                  {shot.accentSuffix}
                </span>
              ) : null}
            </div>
            {shot.secondaryWord ? (
              <div
                style={{
                  font: fontCss(F.displayBold, 138),
                  fontStyle: 'italic',
                  color: isDark ? P.nightAccent : P.secondary,
                  marginTop: 18,
                  opacity: clamp01(pSecond * 1.4),
                  transform: `translateY(${((1 - pSecond) * 24).toFixed(1)}px)`,
                }}
              >
                {shot.secondaryWord}
              </div>
            ) : null}
            {shot.underline ? (
              <div style={{ display: 'flex', justifyContent: 'center', marginTop: 18 }}>
                <InkUnderline width={380} progress={pLine} color={P.accent} strokeWidth={8} />
              </div>
            ) : null}
          </div>
        </AbsoluteFill>
      );
    }

    if (shot.type === 'glyph_evolution') {
      const animP = clamp01((f - (f0 + 6)) / Math.max(26, dur * 0.48));
      const longestMerge = Math.max((shot.left || '').length, (shot.right || '').length, (shot.result || '').length);
      const mergeSize = longestMerge > 6 ? 98 : longestMerge > 3 ? 132 : 172;
      return (
        <AbsoluteFill>
          {TopHeader}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              paddingBottom: 60,
            }}
          >
            {shot.mode === 'merge' ? (
              <GlyphAnatomy
                mode="merge"
                left={shot.left || 'a'}
                right={shot.right || 'b'}
                result={shot.result || '&'}
                progress={animP}
                size={mergeSize}
                color={fgColor}
                accentColor={P.accent}
              />
            ) : shot.mode === 'hop' ? (
              <GlyphAnatomy
                mode="hop"
                prefix={shot.prefix || ''}
                first={shot.first || 'r'}
                second={shot.second || 'i'}
                suffix={shot.suffix || ''}
                progress={animP}
                size={158}
                color={fgColor}
                accentColor={P.accent}
              />
            ) : shot.mode === 'superscript' ? (
              <GlyphAnatomy
                mode="superscript"
                base={shot.base || 'N'}
                midDrop={shot.midDrop || 'umer'}
                sup={shot.sup || 'o'}
                progress={animP}
                size={158}
                color={fgColor}
                accentColor={P.accent}
              />
            ) : shot.mode === 'strike' ? (
              <GlyphAnatomy
                mode="strike"
                text={shot.text || 'word'}
                progress={animP}
                size={162}
                color={fgColor}
                strikeColor={P.accent}
              />
            ) : (
              <EtymologyBracket
                root={shot.root || 'root'}
                suffix={shot.suffix || ''}
                label={shot.label || 'origin'}
                size={126}
                progress={animP}
                dark={isDark}
              />
            )}
            {shot.eraLabel ? (
              <div
                style={{
                  marginTop: 42,
                  font: fontCss(F.label, 24),
                  letterSpacing: '0.18em',
                  textTransform: 'uppercase',
                  color: mutedColor,
                  opacity: eased(f, f0 + 18, f0 + 42, easeOutCubic),
                }}
              >
                {shot.eraLabel}
              </div>
            ) : null}
          </div>
        </AbsoluteFill>
      );
    }

    if (shot.type === 'pattern_matrix') {
      const n = shot.rows.length;
      const maxCellLen = Math.max(
        ...shot.rows.filter((r) => !r.hero).flatMap((r) => [r.left.length, r.right.length]),
        1,
      );
      const rowFontSize = maxCellLen > 13 ? 48 : maxCellLen > 9 ? 64 : 88;
      return (
        <AbsoluteFill>
          {TopHeader}
          <div
            style={{
              position: 'absolute',
              left: 96,
              right: 96,
              top: 490,
              display: 'flex',
              flexDirection: 'column',
              gap: 34,
            }}
          >
            {shot.rows.map((row, idx) => {
              const rowStart = f0 + Math.round((dur * 0.44 * idx) / Math.max(1, n));
              const pL = springAt(f, rowStart, SPRING.editorial);
              const pR = springAt(f, rowStart + 8, SPRING.editorial);
              if (row.hero) {
                return (
                  <div key={idx} style={{ marginTop: 18 }}>
                    <div
                      style={{
                        font: fontCss(F.displayBold, 68),
                        fontStyle: 'italic',
                        color: mutedColor,
                        opacity: clamp01(pL * 1.3),
                      }}
                    >
                      {row.left}
                    </div>
                    <div
                      style={{
                        font: fontCss(F.displayBold, 156),
                        fontStyle: 'italic',
                        color: P.accent,
                        lineHeight: 0.94,
                        marginTop: 8,
                        opacity: clamp01(pR * 1.4),
                        transform: `scale(${lerp(0.84, 1.0, pR).toFixed(3)})`,
                        transformOrigin: 'left center',
                      }}
                    >
                      {row.right}
                    </div>
                  </div>
                );
              }
              const stem = row.highlightTail ? row.right.slice(0, -1) : row.right;
              const tail = row.highlightTail ? row.right.slice(-1) : '';
              return (
                <div
                  key={idx}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1.15fr 1fr',
                    columnGap: 24,
                    alignItems: 'baseline',
                  }}
                >
                  <div
                    style={{
                      font: fontCss(F.displayBold, rowFontSize),
                      fontStyle: 'italic',
                      color: fgColor,
                      lineHeight: 1.12,
                      opacity: clamp01(pL * 1.4),
                      transform: `translateY(${((1 - pL) * 20).toFixed(1)}px)`,
                    }}
                  >
                    {row.left}
                  </div>
                  <div
                    style={{
                      font: fontCss(F.displayBold, rowFontSize),
                      fontStyle: 'italic',
                      color: fgColor,
                      lineHeight: 1.12,
                      textAlign: 'right',
                      opacity: clamp01(pR * 1.4),
                      transform: `translateX(${((1 - pR) * -22).toFixed(1)}px)`,
                    }}
                  >
                    <span>{stem}</span>
                    {tail ? <span style={{ color: P.accent }}>{tail}</span> : null}
                  </div>
                </div>
              );
            })}
          </div>
        </AbsoluteFill>
      );
    }

    if (shot.type === 'split_curtain') {
      const pSlash = eased(f, startCut, startCut + 24, easeOutExpo);
      const topImg = resolveAssetPath(shot.topAsset, assets);
      const topVid = resolveAssetPath(shot.topVideoAsset, assets);
      const botImg = resolveAssetPath(shot.bottomAsset, assets);
      const botVid = resolveAssetPath(shot.bottomVideoAsset, assets);
      return (
        <AbsoluteFill>
          {/* Upper Terracotta Half */}
          <div style={{ position: 'absolute', inset: 0, backgroundColor: P.accent }} />
          {/* Lower Secondary Navy/Teal Diagonal Half */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              backgroundColor: P.secondary,
              clipPath: `polygon(0 ${lerp(100, 58, pSlash).toFixed(1)}%, 100% ${lerp(100, 42, pSlash).toFixed(1)}%, 100% 100%, 0 100%)`,
            }}
          />
          <svg
            width={VELLUM_WIDTH}
            height={VELLUM_HEIGHT}
            viewBox={`0 0 ${VELLUM_WIDTH} ${VELLUM_HEIGHT}`}
            style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
          >
            <line
              x1={0}
              y1={VELLUM_HEIGHT * lerp(1, 0.58, pSlash)}
              x2={VELLUM_WIDTH}
              y2={VELLUM_HEIGHT * lerp(1, 0.42, pSlash)}
              stroke={P.paper}
              strokeWidth={7}
              opacity={pSlash}
            />
          </svg>
          {/* Top Half Content */}
          <div style={{ position: 'absolute', left: 86, top: 210, opacity: pSlash }}>
            <div style={{ font: fontCss(F.label, 24), letterSpacing: '0.24em', color: P.ochre, marginBottom: 8 }}>
              {shot.topLabel}
            </div>
            <div style={{ font: fontCss(F.displayBold, 166), fontStyle: 'italic', color: P.paper, lineHeight: 0.92 }}>
              {shot.topWord}
            </div>
          </div>
          {topImg || topVid ? (
            <div style={{ position: 'absolute', left: 320, top: 470, width: 440, height: 330, opacity: pSlash }}>
              {renderPropMedia({ videoSrc: topVid, imageSrc: topImg, f, propMotion: shot.propMotion, isDark: true })}
            </div>
          ) : null}
          {/* Bottom Half Content */}
          <div style={{ position: 'absolute', right: 86, top: 1010, textAlign: 'right', opacity: pSlash }}>
            <div style={{ font: fontCss(F.label, 24), letterSpacing: '0.24em', color: P.ochre, marginBottom: 8 }}>
              {shot.bottomLabel}
            </div>
            <div style={{ font: fontCss(F.displayBold, 166), fontStyle: 'italic', color: P.paper, lineHeight: 0.92 }}>
              {shot.bottomWord}
            </div>
          </div>
          {botImg || botVid ? (
            <div style={{ position: 'absolute', left: 130, top: 1120, width: 440, height: 340, opacity: pSlash }}>
              {renderPropMedia({ videoSrc: botVid, imageSrc: botImg, f, propMotion: shot.propMotion, isDark: true })}
            </div>
          ) : null}
        </AbsoluteFill>
      );
    }

    if (shot.type === 'hero_prop_stage') {
      const imgSrc = resolveAssetPath(shot.asset, assets);
      const vidSrc = resolveAssetPath(shot.videoAsset, assets);
      const w = shot.assetWidth ?? 520;
      const gx = shot.glideX ? lerp(shot.glideX[0], shot.glideX[1], localP) : 0;
      const headLen = (shot.headline || '').length;
      const headFontSize = headLen > 18 ? 64 : headLen > 11 ? 92 : 136;
      return (
        <AbsoluteFill>
          {TopHeader}
          {shot.headline ? (
            <div
              style={{
                position: 'absolute',
                left: 84,
                right: 84,
                top: 410,
                textAlign: 'center',
                font: fontCss(F.displayBold, headFontSize),
                fontStyle: 'italic',
                lineHeight: 1.12,
                color: fgColor,
                opacity: clamp01(enterP * 1.4),
              }}
            >
              {shot.headline}
            </div>
          ) : null}
          {imgSrc || vidSrc ? (
            <div
              style={{
                position: 'absolute',
                left: 540 - w / 2 + gx,
                top: shot.headline ? 660 : 580,
                width: w,
                height: Math.min(w, 540),
                opacity: clamp01(enterP * 1.4),
              }}
            >
              {renderPropMedia({ videoSrc: vidSrc, imageSrc: imgSrc, f, propMotion: shot.propMotion, isDark })}
            </div>
          ) : null}
          {shot.subLabel ? (
            <div
              style={{
                position: 'absolute',
                left: 96,
                right: 96,
                top: 1360,
                textAlign: 'center',
                font: fontCss(F.label, 24),
                letterSpacing: '0.18em',
                textTransform: 'uppercase',
                color: mutedColor,
                opacity: captionIn,
              }}
            >
              {shot.subLabel}
            </div>
          ) : null}
        </AbsoluteFill>
      );
    }

    if (shot.type === 'archival_quote') {
      return (
        <AbsoluteFill>
          {TopHeader}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 44,
              paddingBottom: 60,
            }}
          >
            {shot.heroWord ? (
              <div
                style={{
                  font: fontCss(F.displayBold, 144),
                  fontStyle: 'italic',
                  color: P.accent,
                  opacity: clamp01(enterP * 1.4),
                }}
              >
                {shot.heroWord}
              </div>
            ) : null}
            <ArchivalSlip quote={shot.quote} source={shot.source} f={f} at={Math.max(0, startCut + 6)} width={820} />
          </div>
        </AbsoluteFill>
      );
    }

    if (shot.type === 'diagram_stage') {
      const diagP = clamp01((f - (f0 + 4)) / Math.max(24, dur * 0.46));
      const titleLen = (shot.title || '').length;
      const titleFontSize = titleLen > 14 ? 72 : 104;
      return (
        <AbsoluteFill>
          {TopHeader}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 46,
              padding: '0 72px 60px',
            }}
          >
            {shot.title ? (
              <div
                style={{
                  font: fontCss(F.displayBold, titleFontSize),
                  fontStyle: 'italic',
                  color: fgColor,
                  textAlign: 'center',
                  lineHeight: 1.12,
                  opacity: captionIn,
                }}
              >
                {shot.title}
              </div>
            ) : null}
            {shot.diagram === 'semantic_ladder' ? (
              <SemanticLadder
                steps={shot.steps ?? [{ label: 'Origin' }, { label: 'Shift' }, { label: 'Today', highlight: true }]}
                progress={diagP}
                width={840}
              />
            ) : shot.diagram === 'sundial' ? (
              <SundialArc radius={270} hourIndex={shot.hourIndex ?? 8} progress={diagP} accentColor={P.accent} />
            ) : shot.diagram === 'constellation' ? (
              <ConstellationPlot
                stars={shot.stars ?? [{ x: 140, y: 240 }, { x: 340, y: 160 }, { x: 560, y: 210 }]}
                edges={shot.edges ?? [[0, 1], [1, 2]]}
                progress={diagP}
                color={fgColor}
                starColor={P.accent}
              />
            ) : shot.diagram === 'pronunciation_wave' ? (
              <PronunciationWave width={620} height={88} color={P.accent} progress={diagP} />
            ) : shot.diagram === 'thermometer' ? (
              <ThermometerGauge
                level={(shot.gaugeLevel ?? 0.65) * easeOutCubic(diagP)}
                inverted={shot.gaugeInverted}
                minLabel={shot.gaugeMinLabel}
                maxLabel={shot.gaugeMaxLabel}
                ticks={shot.gaugeTicks}
                mercuryColor={P.accent}
                inkColor={fgColor}
              />
            ) : shot.diagram === 'equation' ? (
              <EquationMorph
                f={f}
                y={220}
                inkColor={fgColor}
                accentColor={P.accent}
                stages={(
                  shot.equationStages ?? [
                    {
                      offsetFrames: 0,
                      tokens: [
                        { id: 'lhs', text: 'a' },
                        { id: 'op', text: '+' },
                        { id: 'rhs', text: 'b', accent: true },
                      ],
                    },
                  ]
                ).map((st, idx) => ({
                  at: f0 + (st.offsetFrames ?? idx * 45),
                  label: st.label,
                  note: st.note,
                  tokens: st.tokens,
                }))}
              />
            ) : (
              <TallyMarks count={shot.tallyCount ?? 40} progress={diagP} color={fgColor} />
            )}
          </div>
        </AbsoluteFill>
      );
    }

    if (shot.type === 'map_journey') {
      const baseSrc = resolveAssetPath(shot.mapBase, assets);
      const zoneSrcs = (shot.mapZones ?? [])
        .map((z) => resolveAssetPath(z, assets))
        .filter((z): z is string => Boolean(z));
      const travImg = resolveAssetPath(shot.travelerAsset, assets);
      const travVid = resolveAssetPath(shot.travelerVideoAsset, assets);
      const routePts = shot.route ?? [];
      const routeP = eased(f, f0 + 8, f0 + Math.round(dur * 0.78), easeOutCubic);
      const routeD =
        routePts.length >= 2
          ? routePts.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt[0].toFixed(1)} ${pt[1].toFixed(1)}`).join(' ')
          : '';
      // Interpolate traveler smoothly along polyline segments
      let tx = routePts[0]?.[0] ?? 540;
      let ty = routePts[0]?.[1] ?? 960;
      if (routePts.length >= 2) {
        const segFloat = routeP * (routePts.length - 1);
        const segIdx = Math.min(routePts.length - 2, Math.floor(segFloat));
        const segT = segFloat - segIdx;
        tx = lerp(routePts[segIdx][0], routePts[segIdx + 1][0], segT);
        ty = lerp(routePts[segIdx][1], routePts[segIdx + 1][1], segT);
      }
      const tSize = shot.travelerSize ?? 160;
      return (
        <AbsoluteFill>
          {baseSrc ? (
            <AbsoluteFill style={{ opacity: clamp01(enterP * 1.4) }}>
              <AnimatedPlate imageSrc={baseSrc} fit="cover" />
              {zoneSrcs.map((zSrc, idx) => (
                <AbsoluteFill key={idx} style={{ opacity: eased(f, f0 + 10 + idx * 14, f0 + 36 + idx * 14, easeOutCubic) }}>
                  <AnimatedPlate imageSrc={zSrc} fit="cover" />
                </AbsoluteFill>
              ))}
            </AbsoluteFill>
          ) : null}
          {routeD ? (
            <svg
              width={VELLUM_WIDTH}
              height={VELLUM_HEIGHT}
              viewBox={`0 0 ${VELLUM_WIDTH} ${VELLUM_HEIGHT}`}
              style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
            >
              <path
                d={routeD}
                fill="none"
                stroke={P.accent}
                strokeWidth={7}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray="16 12"
                pathLength={1000}
                strokeDashoffset={(1 - routeP) * 1000}
                opacity={0.92}
              />
            </svg>
          ) : null}
          {(shot.pins ?? []).map((pin, idx) => {
            const pinAt = f0 + Math.round((dur * 0.55 * idx) / Math.max(1, (shot.pins?.length ?? 1)));
            return (
              <MapPinLabel
                key={idx}
                x={pin.x}
                y={pin.y}
                place={pin.label}
                word={pin.sub ?? ''}
                accent={pin.accent}
                tone={isDark ? 'light' : 'dark'}
                f={f}
                at={pinAt}
              />
            );
          })}
          {travImg || travVid ? (
            <div
              style={{
                position: 'absolute',
                left: tx - tSize / 2,
                top: ty - tSize / 2,
                width: tSize,
                height: tSize,
                opacity: clamp01(enterP * 1.4),
              }}
            >
              {renderPropMedia({ videoSrc: travVid, imageSrc: travImg, f, propMotion: shot.propMotion, isDark })}
            </div>
          ) : null}
          {TopHeader}
        </AbsoluteFill>
      );
    }

    if (shot.type === 'scene_stage') {
      const bgImg = resolveAssetPath(shot.sceneAsset, assets);
      const bgVid = resolveAssetPath(shot.sceneVideoAsset, assets);
      const spImg = resolveAssetPath(shot.spriteAsset, assets);
      const spVid = resolveAssetPath(shot.spriteVideoAsset, assets);
      const spW = shot.spriteWidth ?? 420;
      const spPath = shot.spritePath;
      const sx = spPath ? lerp(spPath.fromX, spPath.toX, localP) : 540;
      const sy = spPath ? lerp(spPath.fromY, spPath.toY, localP) : 1140;
      const sc = spPath ? lerp(spPath.scaleFrom ?? 1, spPath.scaleTo ?? 1, localP) : 1;
      const headLen = (shot.headline || '').length;
      const headSize = headLen > 18 ? 64 : headLen > 11 ? 88 : 124;
      return (
        <AbsoluteFill>
          {bgImg || bgVid ? (
              <AbsoluteFill style={{ opacity: clamp01(enterP * 1.4) }}>
                <AnimatedPlate videoSrc={bgVid} imageSrc={bgImg} loopFrames={300} fit="cover" />
              </AbsoluteFill>
            ) : null}
          {shot.parallaxGround ? <ParallaxGroundBand f={f} farColor={P.paperWarm} inkColor={fgColor} /> : null}
            {spImg || spVid ? (
              <div
                style={{
                  position: 'absolute',
                  left: sx - spW / 2,
                  top: sy - spW / 2,
                  width: spW,
                  height: spW,
                  transform: `scale(${sc.toFixed(4)})`,
                  transformOrigin: 'center bottom',
                  opacity: clamp01(enterP * 1.4),
                }}
              >
                {renderPropMedia({ videoSrc: spVid, imageSrc: spImg, f, propMotion: shot.propMotion, isDark })}
              </div>
            ) : null}
          {TopHeader}
          {shot.headline ? (
            <div
              style={{
                position: 'absolute',
                left: 84,
                right: 84,
                top: 340,
                textAlign: 'center',
                font: fontCss(F.displayBold, headSize),
                fontStyle: 'italic',
                lineHeight: 1.12,
                color: fgColor,
                opacity: clamp01(enterP * 1.4),
              }}
            >
              {shot.headline}
            </div>
          ) : null}
        </AbsoluteFill>
      );
    }

    if (shot.type === 'custom_scene') {
      const CustomComp = customScenes?.[shot.component];
      return (
        <AbsoluteFill>
          {TopHeader}
          {CustomComp ? (
            <CustomComp
              f={f}
              f0={f0}
              f1={f1}
              dur={dur}
              theme={theme}
              isDark={isDark}
              assets={assets}
              props={shot.props}
            />
          ) : null}
        </AbsoluteFill>
      );
    }

    // closing_callback
    const imgSrc = resolveAssetPath(shot.asset, assets);
    const vidSrc = resolveAssetPath(shot.videoAsset, assets);
    const pLine = eased(f, f0 + 14, f0 + 52, easeOutCubic);
    return (
      <AbsoluteFill>
        {TopHeader}
        <div
          style={{
            position: 'absolute',
            left: 96,
            right: 96,
            top: 470,
            textAlign: 'center',
            opacity: clamp01(enterP * 1.4),
          }}
        >
          <div style={{ font: fontCss(F.displayBold, 168), fontStyle: 'italic', color: fgColor, lineHeight: 0.94 }}>
            {shot.heroWord}
          </div>
          {shot.secondaryWord ? (
            <div
              style={{
                font: fontCss(F.displayBold, 152),
                fontStyle: 'italic',
                color: P.accent,
                lineHeight: 0.98,
                marginTop: 12,
              }}
            >
              {shot.secondaryWord}
            </div>
          ) : null}
          {shot.underline !== false ? (
            <div style={{ display: 'flex', justifyContent: 'center', marginTop: 18 }}>
              <InkUnderline width={420} progress={pLine} color={P.accent} strokeWidth={8.5} />
            </div>
          ) : null}
        </div>
        {imgSrc || vidSrc ? (
          <div style={{ position: 'absolute', left: 540 - 220, top: 960, width: 440, height: 420, opacity: clamp01(enterP * 1.3) }}>
            {renderPropMedia({ videoSrc: vidSrc, imageSrc: imgSrc, f, propMotion: shot.propMotion, isDark })}
          </div>
        ) : null}
        {shot.tagline ? (
          <div
            style={{
              position: 'absolute',
              left: 96,
              right: 96,
              top: 1410,
              textAlign: 'center',
              font: fontCss(F.label, 24),
              letterSpacing: '0.2em',
              color: mutedColor,
              opacity: pLine,
            }}
          >
            {shot.tagline}
          </div>
        ) : null}
      </AbsoluteFill>
    );
  };

  return (
    <EditorialStage
      bg={isDark ? 'navy' : 'paperLight'}
      fontTheme={storyboard.fontTheme ?? theme.fontTheme}
      grain={theme.surface.grain}
      boilFps={0}
      vignette={theme.surface.vignette}
      inkBleed={false}
      audio={audioFile}
      subtitles={formattedSubs}
      subtitleTone={isDark || active?.shot.type === 'split_curtain' ? 'light' : 'dark'}
      fps={fps}
    >
      <AbsoluteFill style={{ backgroundColor: bgColor }} />
      {/* Layer every shot still inside its transition window. The outgoing shot stays
          on screen underneath while the incoming one fades/transitions in — rendering
          only `active` would drop the old shot before the new one reached full
          opacity and flash the stage background for a frame or two. */}
      {windows
        .filter((w) => f >= w.startCut && f < w.endCut + 8)
        .map((w) => {
          const rig = (
            <CameraRig
              f={f}
              from={w.startCut}
              to={w.endCut}
              {...(cameraPresetToRig(w.shot.camera) ?? {
                startScale: 1,
                endScale: 1,
                startX: 0,
                endX: 0,
                startY: 0,
                endY: 0,
              })}
            >
              {renderShot(w)}
            </CameraRig>
          );
          return (
            <MotionTransition
              key={`shot-${w.startCut}`}
              f={f}
              from={w.startCut}
              to={w.endCut}
              enter={w.shot.transition ?? 'fade'}
              enterFrames={w.shot.transition && w.shot.transition !== 'fade' ? 16 : 20}
              exit="fade"
              exitFrames={6}
            >
              {w.shot.irisGlyph ? (
                <GlyphIris
                  f={f}
                  at={w.startCut}
                  glyph={w.shot.irisGlyph}
                  veilColor={w.shot.dark ? P.paper : P.night}
                  outlineColor={P.accent}
                >
                  {rig}
                </GlyphIris>
              ) : (
                rig
              )}
              {w.shot.particles && w.shot.particles !== 'none' ? (
                <AmbientParticles
                  f={f}
                  preset={w.shot.particles}
                  color={w.shot.dark ? P.nightInk : undefined}
                  opacity={w.shot.dark ? 0.28 : 0.36}
                />
              ) : null}
            </MotionTransition>
          );
        })}
    </EditorialStage>
  );
};
