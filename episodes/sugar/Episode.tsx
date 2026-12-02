import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from 'remotion';
import { C, F, fontCss, VELLUM_HEIGHT, VELLUM_WIDTH } from '../../engine/src/theme';
import {
  AnimatedPlate,
  EditorialStage,
  LetterMorph,
  type MorphStage,
  TrimPath,
  WordReveal,
} from '../../engine/src/kit';
import {
  atWord,
  clamp01,
  eased,
  easeInOutCubic,
  easeOutCubic,
  easeOutExpo,
  lerp,
  SPRING,
  springAt,
} from '../../engine/src/motion';
import {
  AUDIO_FILE,
  BEATS,
  FPS,
  SUBTITLES,
  TOTAL_FRAMES,
  WORDS,
} from './timing.generated';
import { ASSETS } from './assets.generated';

/* ------------------------------------------------------------------------- *
 * Sugar v2.2 — Vellum Picture-Book Cinema Edition
 *
 * Closes ALL 6 craft gaps:
 *   1. Continuous ink-outlined pouring sugar waterfall building a real growing
 *      crystal mound directly atop the 'g' of "sugar" + strict WordReveal.
 *   2. Split-layer 2-stage Silk Road handoff: right palm releases & glides away
 *      first -> sarkara bolds on sack -> red sleeve/sack pull off -> sarkara grows in place.
 *   3. True shared-letter continuous LetterMorph (sarkara -> shakar -> sukkar
 *      -> [as-]sukkar -> azucar -> zucchero -> Zucker -> sucre -> sugar).
 *   4. Zero corny red route lines: dip-pen sugarcane tufts sprout sequentially
 *      along the Mediterranean coast into Sicily & Spain as the camera sweeps west!
 *   5. Storybook-smoothed Mode D ink coastlines (coastSmooth=5.5) + crisp low-feather
 *      cohesive terracotta zones (inlandFeather=2.0, zero blurry red clouds).
 * ------------------------------------------------------------------------- */

const B = Object.fromEntries(BEATS.map((b) => [b.id, b])) as Record<
  (typeof BEATS)[number]['id'],
  (typeof BEATS)[number]
>;

const MAP_W = 2800;
const MAP_H = 1800;

/** Project lon/lat into our 2800x1800 storybook Mode D Eurasia map (lon -16..102, lat 4..62). */
const projEurasia = (lon: number, lat: number): [number, number] => {
  const lon0 = -16,
    lon1 = 102,
    lat0 = 4,
    lat1 = 62;
  const merc = (deg: number) => Math.log(Math.tan(Math.PI / 4 + (deg * Math.PI) / 360));
  const x = ((lon - lon0) / (lon1 - lon0)) * MAP_W;
  const y = ((merc(lat1) - merc(lat)) / (merc(lat1) - merc(lat0))) * MAP_H;
  return [x, y];
};

const SceneLayer: React.FC<{
  f: number;
  from: number;
  to: number;
  fadeIn?: number;
  fadeOut?: number;
  children: React.ReactNode;
}> = ({ f, from, to, fadeIn = 14, fadeOut = 14, children }) => {
  if (f < from - 2 || f > to + fadeOut + 2) return null;
  const opIn = from === 0 ? 1 : eased(f, from, from + fadeIn, easeOutCubic);
  const opOut = to >= TOTAL_FRAMES ? 1 : 1 - eased(f, to - fadeOut, to + 4, easeOutCubic);
  const op = clamp01(opIn * opOut);
  if (op <= 0.002) return null;
  return <AbsoluteFill style={{ opacity: op }}>{children}</AbsoluteFill>;
};

interface CamKey {
  f: number;
  lon: number;
  lat: number;
  scale: number;
}
const sampleCamera = (f: number, keys: CamKey[]): { lon: number; lat: number; scale: number } => {
  if (f <= keys[0].f) return keys[0];
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (f <= b.f) {
      const t = eased(f, a.f, b.f, easeInOutCubic);
      return {
        lon: lerp(a.lon, b.lon, t),
        lat: lerp(a.lat, b.lat, t),
        scale: lerp(a.scale, b.scale, t),
      };
    }
  }
  return keys[keys.length - 1];
};

/**
 * Organic hand-drawn pouring sugar stream + cascading golden crystals + micro-splash
 * flowing seamlessly from the tilted spoon lip (x=548, y=640) right onto the growing
 * crystal mound atop the 'g' of "sugar" (y=926), tapering smoothly to a thin thread as
 * the spoon tips back upright!
 */
const SugarWaterfall: React.FC<{ f: number; startF: number; endF: number }> = ({
  f,
  startF,
  endF,
}) => {
  if (f < startF || f > endF + 26) return null;
  const fallP = eased(f, startF, startF + 22, easeOutCubic);
  const taperP = eased(f, endF - 24, endF + 8, easeInOutCubic);
  const stopP = eased(f, endF - 8, endF + 14, easeInOutCubic);
  if (stopP >= 0.995) return null;

  const topY = lerp(664, 924, stopP);
  const botY = lerp(664, 926, fallP);
  if (botY - topY < 4) return null;

  const wTop = lerp(42, 6, taperP);
  const wMid = lerp(30, 5, taperP);
  const wBot = lerp(44, 12, taperP);
  const cx = 548;
  const w1 = Math.sin(f * 0.38) * 3.8;
  const w2 = Math.cos(f * 0.31) * 3.8;
  const y1 = lerp(topY, botY, 0.35);
  const y2 = lerp(topY, botY, 0.72);

  // Smooth organic tapering hourglass-like sugar pour ribbon (NO clunky dashed rectangle!)
  const leftPath = `M ${(cx - wTop / 2).toFixed(1)} ${topY.toFixed(1)} C ${(cx - wMid / 2 + w1).toFixed(1)} ${y1.toFixed(1)}, ${(cx - wMid / 2 - w2).toFixed(1)} ${y2.toFixed(1)}, ${(cx - wBot / 2).toFixed(1)} ${botY.toFixed(1)}`;
  const rightPath = `M ${(cx + wTop / 2).toFixed(1)} ${topY.toFixed(1)} C ${(cx + wMid / 2 + w2).toFixed(1)} ${y1.toFixed(1)}, ${(cx + wMid / 2 - w1).toFixed(1)} ${y2.toFixed(1)}, ${(cx + wBot / 2).toFixed(1)} ${botY.toFixed(1)}`;
  const fillPath = [
    leftPath,
    `L ${(cx + wBot / 2).toFixed(1)} ${botY.toFixed(1)}`,
    `C ${(cx + wMid / 2 - w1).toFixed(1)} ${y2.toFixed(1)}, ${(cx + wMid / 2 + w2).toFixed(1)} ${y1.toFixed(1)}, ${(cx + wTop / 2).toFixed(1)} ${topY.toFixed(1)}`,
    'Z',
  ].join(' ');

  // 28 lively falling crystal grains & golden flecks inside + flanking the stream
  const grains = Array.from({ length: 28 }, (_, i) => {
    const speed = 0.068 + (i % 5) * 0.011;
    const cyc = (f * speed + i * 0.173) % 1;
    const gy = lerp(topY + 4, botY - 2, cyc);
    if (gy <= topY || gy >= botY) return null;
    const spread = (i % 4 === 0 ? 0.85 : 0.38) * lerp(wMid, wBot, cyc);
    const gx = cx + Math.sin(i * 5.1 + f * 0.14) * spread;
    const sz = i % 3 === 0 ? 3.8 : 2.3;
    const rot = i * 41 + cyc * 120;
    return (
      <rect
        key={i}
        x={gx - sz / 2}
        y={gy - sz / 2}
        width={sz}
        height={sz}
        rx={0.8}
        fill={i % 3 === 0 ? '#D9A452' : i % 3 === 1 ? '#241811' : '#E8C582'}
        stroke={i % 3 === 0 ? '#241811' : 'none'}
        strokeWidth={0.9}
        transform={`rotate(${rot.toFixed(0)} ${gx.toFixed(1)} ${gy.toFixed(1)})`}
        opacity={0.82 * (1 - stopP)}
      />
    );
  });

  // Tiny bouncing splash grains at the mound impact crest (y ~ 920)
  const splashOp = clamp01(eased(f, startF + 18, startF + 30, easeOutCubic)) * (1 - taperP);
  const splashes =
    splashOp > 0.02
      ? Array.from({ length: 8 }, (_, i) => {
          const cyc = (f * 0.11 + i * 0.31) % 1;
          const dir = i % 2 === 0 ? 1 : -1;
          const sx = cx + dir * (16 + cyc * (22 + (i % 3) * 10));
          const sy = 920 - Math.sin(cyc * Math.PI) * (18 + (i % 3) * 8);
          return (
            <circle
              key={`sp-${i}`}
              cx={sx}
              cy={sy}
              r={2.2}
              fill={i % 2 === 0 ? '#D9A452' : '#241811'}
              opacity={Math.sin(cyc * Math.PI) * splashOp * 0.85}
            />
          );
        })
      : null;

  return (
    <svg
      width={VELLUM_WIDTH}
      height={VELLUM_HEIGHT}
      viewBox={`0 0 ${VELLUM_WIDTH} ${VELLUM_HEIGHT}`}
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
    >
      <path d={fillPath} fill="#F9F3E5" opacity={0.94} />
      <path d={leftPath} fill="none" stroke="#241811" strokeWidth={2.2} strokeLinecap="round" opacity={0.72} />
      <path d={rightPath} fill="none" stroke="#241811" strokeWidth={2.2} strokeLinecap="round" opacity={0.72} />
      {grains}
      {splashes}
    </svg>
  );
};

/** Live curling SVG steam wisps rising from the boiling iron cauldron in Scene 3. */
const CauldronSteam: React.FC<{ f: number; opacity: number }> = ({ f, opacity }) => {
  if (opacity <= 0.01) return null;
  const wisps = [
    { x: 678, phase: 0.0, amp: 14, h: 210 },
    { x: 726, phase: 1.9, amp: 18, h: 255 },
    { x: 766, phase: 3.6, amp: 12, h: 185 },
  ];
  return (
    <svg
      width={VELLUM_WIDTH}
      height={VELLUM_HEIGHT}
      viewBox={`0 0 ${VELLUM_WIDTH} ${VELLUM_HEIGHT}`}
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none', opacity }}
    >
      {wisps.map((w, idx) => {
        const t = f * 0.055 + w.phase;
        const y0 = 1230;
        const y1 = y0 - w.h * 0.35;
        const y2 = y0 - w.h * 0.7;
        const y3 = y0 - w.h;
        const dx1 = Math.sin(t) * w.amp;
        const dx2 = Math.cos(t * 0.85 + 1.1) * w.amp;
        const dx3 = Math.sin(t * 0.7 + 2.2) * (w.amp * 1.15);
        return (
          <path
            key={idx}
            d={`M ${w.x} ${y0} C ${w.x + dx1} ${y1}, ${w.x - dx2} ${y2}, ${w.x + dx3} ${y3}`}
            fill="none"
            stroke="#9B907E"
            strokeWidth={3.5}
            strokeLinecap="round"
            opacity={0.55 + 0.2 * Math.sin(t)}
          />
        );
      })}
    </svg>
  );
};

/** Mediterranean sugarcane sprouting spots planted sequentially from Levant -> Sicily -> Spain! */
const SUGARCANE_SPOTS: ReadonlyArray<{ lon: number; lat: number; delayF: number; scale: number }> = [
  { lon: 35.2, lat: 31.8, delayF: 0, scale: 0.92 },
  { lon: 29.8, lat: 31.2, delayF: 14, scale: 0.88 },
  { lon: 24.5, lat: 35.1, delayF: 28, scale: 0.84 },
  { lon: 14.2, lat: 37.6, delayF: 44, scale: 0.96 },
  { lon: 10.2, lat: 36.8, delayF: 58, scale: 0.86 },
  { lon: 2.5, lat: 39.2, delayF: 72, scale: 0.88 },
  { lon: -4.2, lat: 37.2, delayF: 86, scale: 0.98 },
];

export const SugarEpisode: React.FC = () => {
  const f = useCurrentFrame();

  // Exact Audio-First scene boundaries
  const s1End = B.b02_india.f0 - 8;
  const s2End = B.b03_boil.f0 - 8;
  const s3End = B.b05_looked.f0 - 8;
  const s4End = B.b07_buy.f0 - 10;
  const s5End = B.b09_west.f0 - 10;

  // Word-level opening timings for strict word-by-word reveal
  const wMost = atWord(WORDS, 'Most', 1, 8);
  const wOf = atWord(WORDS, 'of', 1, 20);
  const wThe = atWord(WORDS, 'the', 1, 28);
  const wWorld = atWord(WORDS, 'world', 1, 36);
  const wCalls = atWord(WORDS, 'calls', 1, 52);
  const wSugar = atWord(WORDS, 'sugar', 1, 68);
  const wBy = atWord(WORDS, 'by', 1, 96);
  const wAn = atWord(WORDS, 'an', 1, 108);
  const wIndian = atWord(WORDS, 'Indian', 1, 120);
  const wWord = atWord(WORDS, 'word', 1, 146);

  const fBoil = atWord(WORDS, 'boiling', 1, B.b03_boil.f0 + 42);
  const fCrystals = atWord(WORDS, 'crystals', 1, B.b04_crystals.f0 + 48);
  const fSarkara = B.b06_sarkara.f0;
  const fGravel = B.b06_sarkara.f0 + 36;
  const fSeller = B.b08_seller.f0;
  const fSugarEnd = B.b18_english.f0 + 12;

  const isNightScene = f >= s4End + 6 && f < s5End - 4;

  // Scene 1: Wrist-pivoted spoon starts steeply tilted pouring (+24deg), gently rocks while pouring,
  // then smoothly tips upright (-10deg) and lifts slightly upward (-22px) once empty!
  const pourStart = 4;
  const pourEnd = wBy + 4;
  const pourSettleP = eased(f, pourEnd - 24, pourEnd + 18, easeInOutCubic);
  const pourRock = Math.sin(f * 0.14) * 1.8 * (1 - pourSettleP);
  const spoonTilt = lerp(24, -10, pourSettleP) + pourRock;
  const spoonLiftY = lerp(0, -24, pourSettleP);
  const moundGrowP = eased(f, pourStart + 18, pourEnd + 2, easeOutCubic);

  // Scene 2: Wide Eurasia view with 4 criss-crossing/radiating global cognate arcs from India
  // (sugar / сахар / sukari / açúcar), THEN smooth zoom straight into terracotta India!
  const s2HoldEnd = s1End + Math.round((s2End - s1End) * 0.62);
  const s2ZoomP = eased(f, s2HoldEnd - 12, s2End, easeInOutCubic);
  const s2Lon = lerp(38, 77, s2ZoomP);
  const s2Lat = lerp(36, 21, s2ZoomP);
  const s2Scale = lerp(0.45, 1.52, s2ZoomP);
  const [s2Fx, s2Fy] = projEurasia(s2Lon, s2Lat);
  const [s2IndX, s2IndY] = projEurasia(78, 21);
  const [s2EngX, s2EngY] = projEurasia(-2, 53);
  const [s2RusX, s2RusY] = projEurasia(58, 56);
  const [s2AfrX, s2AfrY] = projEurasia(41, 10);
  const [s2PorX, s2PorY] = projEurasia(-8, 39);
  const s2ArcFadeOut = 1 - eased(f, s2HoldEnd - 18, s2HoldEnd + 10, easeOutCubic);

  // Scene 4 match-cut: sugar gravel zooms smoothly from cauldron corner into center stage
  const matchP = springAt(f, s3End + 4, SPRING.editorial);

  // Scene 5: TRUE 2-STAGE SPLIT-LAYER HANDOFF
  // 1) Both sleeves enter smoothly from left & right.
  // 2) Right brown palm RELEASES and glides off to the right BEFORE the left sleeve!
  // 3) "śarkarā" turns bold on the sack -> left red sleeve & sack withdraw -> "śarkarā" scales up in place!
  const handsIn = springAt(f, s4End + 6, SPRING.editorial);
  const rightReleaseP = eased(f, fSeller - 34, fSeller - 4, easeInOutCubic);
  const boldFlashP = eased(f, fSeller - 8, fSeller + 4, easeOutCubic);
  const sackWithdrawP = eased(f, fSeller + 4, fSeller + 28, easeInOutCubic);

  // Scene 6: ONE unbroken 60fps Eurasia camera flight across all 8 cultural stops!
  const journeyKeys: CamKey[] = [
    { f: s5End, lon: 74, lat: 23, scale: 1.45 },
    { f: B.b10_persia.f0 + 22, lon: 54, lat: 31.5, scale: 1.72 },
    { f: B.b11_arab.f0 + 24, lon: 44, lat: 25, scale: 1.66 },
    { f: B.b12_plant.f0 + 84, lon: 14, lat: 37.5, scale: 1.85 },
    { f: B.b13_spanish.f0 + 34, lon: -3.2, lat: 40.0, scale: 2.30 },
    { f: B.b14_arabic_the.f1, lon: -3.2, lat: 40.0, scale: 2.30 },
    { f: B.b15_italy.f0 + 38, lon: 12.2, lat: 42.5, scale: 2.15 },
    { f: B.b16_german.f0 + 28, lon: 10.4, lat: 50.8, scale: 2.15 },
    { f: B.b17_french.f0 + 26, lon: 2.2, lat: 47.0, scale: 2.15 },
    { f: B.b18_english.f0 + 28, lon: -2.2, lat: 57.8, scale: 2.05 },
  ];
  const cam = sampleCamera(f, journeyKeys);
  const [jFx, jFy] = projEurasia(cam.lon, cam.lat);

  // TRUE Shared-Letter Living Morph sequence across the entire Eurasian journey (lively 36f physics)!
  const morphStages: MorphStage[] = [
    { at: B.b09_west.f0 + 4, lang: 'SANSKRIT', word: 'śarkarā', size: 128 },
    { at: B.b10_persia.f0 + 2, lang: 'PERSIAN', word: 'shakar', size: 128, morphFrames: 36 },
    { at: B.b11_arab.f0 + 2, lang: 'ARABIC', word: 'sukkar', size: 128, morphFrames: 36 },
    {
      at: B.b13_spanish.f0 + 4,
      lang: 'SPANISH',
      word: 'azúcar',
      size: 128,
      color: C.ink,
      morphFrames: 38,
    },
    {
      at: B.b14_arabic_the.f0 + 6,
      lang: 'ARABIC PREFIX + NOUN',
      word: '[as-]sukkar',
      size: 112,
      color: C.redText,
      subNote: 'the  ·  sugar',
      morphFrames: 36,
    },
    { at: B.b15_italy.f0 + 8, lang: 'ITALIAN', word: 'zucchero', size: 126, morphFrames: 38 },
    { at: B.b16_german.f0 + 6, lang: 'GERMAN', word: 'Zucker', size: 128, morphFrames: 38 },
    { at: B.b17_french.f0 + 6, lang: 'FRENCH', word: 'sucre', size: 128, morphFrames: 34 },
    {
      at: B.b18_english.f0 + 4,
      lang: 'ENGLISH',
      word: 'sugar',
      size: 186,
      color: C.redText,
      morphFrames: 36,
    },
  ];

  return (
    <EditorialStage
      bg="paperLight"
      grain={0.26}
      audio={AUDIO_FILE}
      subtitles={SUBTITLES}
      subtitleTone={isNightScene ? 'light' : 'dark'}
      fps={FPS}
    >
      {/* ===================== SCENE 1: CALLIGRAPHIC SUGAR WATERFALL + GROWING MOUND ===================== */}
      <SceneLayer f={f} from={0} to={s1End} fadeOut={18}>
        {/* Strict word-by-word reveal synced to spoken WORDS */}
        <WordReveal
          f={f}
          size={46}
          style={{ position: 'absolute', left: 0, right: 0, top: 332 }}
          words={[
            { text: 'Most', at: wMost },
            { text: 'of', at: wOf },
            { text: 'the', at: wThe },
            { text: 'world', at: wWorld },
            { text: 'calls', at: wCalls },
          ]}
        />

        {/* Continuous calligraphic pouring sugar stream from spoon onto 'g' */}
        <SugarWaterfall f={f} startF={pourStart} endF={pourEnd} />

        {/* Dip-pen wooden spoon pivoted at the bowl pouring lip so wrist motion feels physical & fluid */}
        <div
          style={{
            position: 'absolute',
            left: 252,
            top: 548,
            width: 410,
            height: 214,
            transform: `translateY(${spoonLiftY.toFixed(1)}px) rotate(${spoonTilt.toFixed(2)}deg)`,
            transformOrigin: '72% 58%',
          }}
        >
          <Img
            src={staticFile('episodes/sugar/props/wooden_spoon.png')}
            style={{ width: '100%', height: '100%', objectFit: 'contain' }}
          />
        </div>

        {/* Real growing golden sugar crystal mound perched right on top of the 'g' in "sugar"! */}
        {moundGrowP > 0.01 ? (
          <div
            style={{
              position: 'absolute',
              left: 482,
              top: 878,
              width: 148,
              height: 68,
              transformOrigin: 'center bottom',
              transform: `scale(${(0.35 + 0.65 * moundGrowP).toFixed(4)}, ${moundGrowP.toFixed(4)})`,
              opacity: clamp01(moundGrowP * 2.2),
            }}
          >
            <Img
              src={staticFile('episodes/sugar/props/sugar_gravel.png')}
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
          </div>
        ) : null}

        {/* Giant brick-red italic "sugar" anchored cleanly beneath the pouring stream */}
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 896,
            textAlign: 'center',
            font: fontCss(F.displayBold, 196),
            color: C.redText,
            lineHeight: 1.0,
            opacity: clamp01(eased(f, 0, 14, easeOutCubic)),
            transform: `scale(${(0.96 + 0.04 * springAt(f, Math.max(0, wSugar - 8), SPRING.gentle)).toFixed(4)})`,
          }}
        >
          sugar
        </div>

        {/* Word-by-word bottom reveal: "by an Indian word." */}
        <WordReveal
          f={f}
          size={46}
          style={{ position: 'absolute', left: 0, right: 0, top: 1146 }}
          words={[
            { text: 'by', at: wBy },
            { text: 'an', at: wAn },
            { text: 'Indian', at: wIndian, red: true },
            { text: 'word.', at: wWord },
          ]}
        />
      </SceneLayer>

      {/* ===================== SCENE 2: STORYBOOK MODE D EURASIA ZOOM INTO INDIA ===================== */}
      <SceneLayer f={f} from={s1End - 8} to={s2End}>
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: MAP_W,
            height: MAP_H,
            transformOrigin: '0 0',
            transform: `translate(${(540 - s2Fx * s2Scale).toFixed(1)}px, ${(920 - s2Fy * s2Scale).toFixed(1)}px) scale(${s2Scale.toFixed(4)})`,
          }}
        >
          <Img
            src={staticFile('episodes/sugar/plates/eurasia_base.png')}
            style={{ position: 'absolute', inset: 0, width: MAP_W, height: MAP_H }}
          />
          <Img
            src={staticFile('episodes/sugar/plates/zone_india.png')}
            style={{
              position: 'absolute',
              inset: 0,
              width: MAP_W,
              height: MAP_H,
              opacity: eased(f, s1End + 14, s1End + 50, easeOutCubic),
            }}
          />
          <Img
            src={staticFile('episodes/sugar/plates/eurasia_coast.png')}
            style={{ position: 'absolute', inset: 0, width: MAP_W, height: MAP_H }}
          />
          {/* Soft top/bottom/left/right parchment feather right inside the 2800x1800 plate so wide zoom NEVER shows a hard rectangle box edge! */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: `linear-gradient(180deg, ${C.paper} 0%, rgba(246,238,225,0) 14%, rgba(246,238,225,0) 86%, ${C.paper} 100%)`,
              pointerEvents: 'none',
            }}
          />
          {/* 4 criss-crossing / radiating global cognate arcs bursting outward from India */}
          {s2ArcFadeOut > 0.01 ? (
            <svg
              width={MAP_W}
              height={MAP_H}
              viewBox={`0 0 ${MAP_W} ${MAP_H}`}
              style={{ position: 'absolute', inset: 0, opacity: s2ArcFadeOut }}
            >
              {/* India -> Britain (sugar) */}
              <TrimPath
                d={`M ${s2IndX.toFixed(1)} ${s2IndY.toFixed(1)} Q ${((s2IndX + s2EngX) / 2 + 80).toFixed(1)} ${(s2EngY - 120).toFixed(1)} ${s2EngX.toFixed(1)} ${s2EngY.toFixed(1)}`}
                progress={eased(f, s1End + 6, s1End + 46, easeOutExpo)}
                stroke={C.redText}
                strokeWidth={5.5}
                opacity={0.9}
              />
              {/* India -> Russia (сахар) */}
              <TrimPath
                d={`M ${s2IndX.toFixed(1)} ${s2IndY.toFixed(1)} Q ${((s2IndX + s2RusX) / 2 + 120).toFixed(1)} ${((s2IndY + s2RusY) / 2).toFixed(1)} ${s2RusX.toFixed(1)} ${s2RusY.toFixed(1)}`}
                progress={eased(f, s1End + 14, s1End + 50, easeOutExpo)}
                stroke={C.redText}
                strokeWidth={5.2}
                opacity={0.88}
              />
              {/* India -> East Africa (sukari) */}
              <TrimPath
                d={`M ${s2IndX.toFixed(1)} ${s2IndY.toFixed(1)} Q ${((s2IndX + s2AfrX) / 2).toFixed(1)} ${(s2IndY + 120).toFixed(1)} ${s2AfrX.toFixed(1)} ${s2AfrY.toFixed(1)}`}
                progress={eased(f, s1End + 22, s1End + 58, easeOutExpo)}
                stroke={C.redText}
                strokeWidth={5.2}
                opacity={0.88}
              />
              {/* India -> Portugal/Atlantic (açúcar) crossing over Africa */}
              <TrimPath
                d={`M ${s2IndX.toFixed(1)} ${s2IndY.toFixed(1)} Q ${((s2IndX + s2PorX) / 2 - 40).toFixed(1)} ${(s2PorY + 280).toFixed(1)} ${s2PorX.toFixed(1)} ${s2PorY.toFixed(1)}`}
                progress={eased(f, s1End + 30, s1End + 66, easeOutExpo)}
                stroke={C.redText}
                strokeWidth={5.2}
                opacity={0.88}
              />
            </svg>
          ) : null}
          {/* Radiating global cognate labels blooming at the tip of each arc */}
          {s2ArcFadeOut > 0.01
            ? [
                { x: s2EngX - 40, y: s2EngY - 82, text: 'sugar', at: s1End + 20, red: true },
                { x: s2RusX - 95, y: s2RusY - 96, text: 'сахар', at: s1End + 26, red: false },
                { x: s2AfrX - 90, y: s2AfrY + 26, text: 'sukari', at: s1End + 34, red: false },
                { x: s2PorX + 18, y: s2PorY + 28, text: 'açúcar', at: s1End + 42, red: false },
              ].map((lbl, idx) => {
                const pop = springAt(f, lbl.at, SPRING.editorial);
                if (pop <= 0.01) return null;
                return (
                  <div
                    key={idx}
                    style={{
                      position: 'absolute',
                      left: lbl.x,
                      top: lbl.y,
                      font: fontCss(F.displayBold, 88),
                      color: lbl.red ? C.redText : C.ink,
                      opacity: clamp01(pop * 1.4) * s2ArcFadeOut,
                      transform: `translateY(${((1 - pop) * 24).toFixed(1)}px)`,
                      textShadow: '0 0 22px rgba(246,238,225,0.95)',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {lbl.text}
                  </div>
                );
              })
            : null}
        </div>
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            height: 240,
            background: `linear-gradient(180deg, ${C.paper} 0%, rgba(246,238,225,0) 100%)`,
          }}
        />
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            height: 360,
            background: `linear-gradient(0deg, ${C.paper} 0%, ${C.paper} 62%, rgba(246,238,225,0) 100%)`,
          }}
        />
        <div
          style={{
            position: 'absolute',
            right: 96,
            top: 320,
            font: fontCss(F.numeral, 20),
            letterSpacing: '0.22em',
            color: C.redText,
            opacity: eased(f, s1End + 12, s1End + 36, easeOutCubic),
          }}
        >
          INDIA · 1,500+ YEARS AGO
        </div>
      </SceneLayer>

      {/* ===================== SCENE 3: LIVE I2V INDIAN COASTLINE BOILING CAULDRON ===================== */}
      <SceneLayer f={f} from={s2End} to={s3End}>
        {/* Seamless 9:16 sky (#F2EDD2) + warm beach sand (#E5CDA0) framing our 16:9 I2V stirring loop */}
        <AbsoluteFill style={{ backgroundColor: '#F2EDD2' }}>
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: 1220,
              bottom: 0,
              backgroundColor: '#E5CDA0',
            }}
          />
          {ASSETS.india_boil_loop ? (
            <div
              style={{
                position: 'absolute',
                left: -216,
                top: 710,
                width: 1536,
                height: 864,
                transform: `scale(${lerp(1.0, 1.03, eased(f, s2End, s3End, easeInOutCubic)).toFixed(4)})`,
                transformOrigin: '50% 60%',
              }}
            >
              <AnimatedPlate
                videoSrc={ASSETS.india_boil_loop}
                imageSrc={ASSETS.india_boil_scene}
                loopFrames={600}
                fit="cover"
              />
              {/* Whisper-soft 24px edge blend into exact sky/sand colors for a 0-delta invisible seam */}
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  top: 0,
                  height: 24,
                  background: 'linear-gradient(180deg, #F2EDD2 0%, rgba(242,237,210,0) 100%)',
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  bottom: 0,
                  height: 28,
                  background: 'linear-gradient(0deg, #E5CDA0 0%, rgba(229,205,160,0) 100%)',
                }}
              />
            </div>
          ) : (
            <AbsoluteFill
              style={{
                backgroundColor: '#E6CD9E',
                transform: `translateY(-130px) scale(${lerp(1.0, 1.045, eased(f, s2End, s3End, easeInOutCubic)).toFixed(4)})`,
                transformOrigin: '52% 62%',
              }}
            >
              <Img
                src={staticFile('episodes/sugar/plates/india_boil_scene.jpg')}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
              <CauldronSteam f={f} opacity={eased(f, s2End + 12, s2End + 42, easeOutCubic)} />
            </AbsoluteFill>
          )}
        </AbsoluteFill>

        <div
          style={{
            position: 'absolute',
            right: 96,
            top: 310,
            font: fontCss(F.numeral, 19),
            letterSpacing: '0.22em',
            color: C.redText,
            opacity: 0.85,
          }}
        >
          1,500+ YEARS AGO
        </div>

        {/* Floating "boil" rising upward like steam & dissolving */}
        {f >= fBoil - 10 && f <= fCrystals + 12 ? (
          <div
            style={{
              position: 'absolute',
              left: 590,
              top: lerp(720, 560, eased(f, fBoil - 8, fBoil + 68, easeOutCubic)),
              font: fontCss(F.displayBold, 78),
              color: C.ink,
              opacity:
                eased(f, fBoil - 8, fBoil + 12, easeOutCubic) *
                (1 - eased(f, fBoil + 44, fBoil + 74, easeOutCubic)),
            }}
          >
            boil
          </div>
        ) : null}

        {/* Floating "crystals" blooming cleanly in the upper cream sky */}
        {f >= fCrystals - 10 ? (
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: 540,
              textAlign: 'center',
              font: fontCss(F.displayBold, 84),
              color: C.ink,
              opacity: eased(f, fCrystals - 8, fCrystals + 14, easeOutCubic),
              transform: `translateY(${((1 - springAt(f, fCrystals - 8, SPRING.editorial)) * 24).toFixed(1)}px)`,
            }}
          >
            crystals
          </div>
        ) : null}

        {/* Small sugar crystal pile popping in at bottom-right (sets up Match Cut to Scene 4!) */}
        {f >= fCrystals - 2 ? (
          <div
            style={{
              position: 'absolute',
              right: 88,
              top: 1385,
              width: 224,
              height: 102,
              opacity: clamp01(springAt(f, fCrystals, SPRING.bounce) * 1.4),
              transform: `scale(${(0.55 + 0.45 * springAt(f, fCrystals, SPRING.bounce)).toFixed(4)})`,
              transformOrigin: 'center bottom',
            }}
          >
            <Img
              src={staticFile('episodes/sugar/props/sugar_gravel.png')}
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
          </div>
        ) : null}

        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            height: 360,
            background: `linear-gradient(0deg, ${C.paper} 0%, rgba(246,238,225,0.92) 66%, rgba(246,238,225,0) 100%)`,
          }}
        />
      </SceneLayer>

      {/* ===================== SCENE 4: MATCH-CUT SUGAR GRAVEL -> ŚARKARĀ ===================== */}
      <SceneLayer f={f} from={s3End} to={s4End}>
        <div
          style={{
            position: 'absolute',
            left: lerp(768, 220, matchP),
            top: lerp(1385, 740, matchP),
            width: lerp(224, 640, matchP),
            height: lerp(102, 292, matchP),
          }}
        >
          <Img
            src={staticFile('episodes/sugar/props/sugar_gravel.png')}
            style={{ width: '100%', height: '100%', objectFit: 'contain' }}
          />
        </div>

        {f >= fSarkara - 10 ? (
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: 500,
              textAlign: 'center',
              opacity: eased(f, fSarkara - 8, fSarkara + 16, easeOutCubic),
              transform: `translateY(${((1 - springAt(f, fSarkara - 8, SPRING.editorial)) * 22).toFixed(1)}px)`,
            }}
          >
            <div
              style={{
                font: fontCss(F.numeral, 21),
                letterSpacing: '0.26em',
                color: '#7A6650',
                marginBottom: 8,
              }}
            >
              SANSKRIT
            </div>
            <div style={{ font: fontCss(F.displayBold, 144), color: C.ink, lineHeight: 1.0 }}>
              śarkarā
            </div>
          </div>
        ) : null}

        {f >= fGravel - 8 ? (
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: 1096,
              textAlign: 'center',
              font: fontCss(F.displayBold, 74),
              color: C.redText,
              opacity: eased(f, fGravel - 6, fGravel + 18, easeOutCubic),
              transform: `translateY(${((1 - springAt(f, fGravel - 6, SPRING.editorial)) * 24).toFixed(1)}px)`,
            }}
          >
            “gravel”
          </div>
        ) : null}
      </SceneLayer>

      {/* ===================== SCENE 5: 2-STAGE SPLIT-LAYER PRUSSIAN-BLUE SILK ROAD HANDOFF ===================== */}
      <SceneLayer f={f} from={s4End} to={s5End}>
        <AbsoluteFill style={{ backgroundColor: '#223A54' }}>
          <svg
            width={VELLUM_WIDTH}
            height={VELLUM_HEIGHT}
            viewBox={`0 0 ${VELLUM_WIDTH} ${VELLUM_HEIGHT}`}
            style={{ position: 'absolute', inset: 0 }}
          >
            <line
              x1={0}
              y1={1276}
              x2={VELLUM_WIDTH}
              y2={1276}
              stroke="#DCE6EE"
              strokeWidth={3}
              opacity={0.78}
            />
            <path
              d="M 526 1276 C 460 1375, 760 1480, 290 1920 L 790 1920 C 900 1560, 560 1410, 554 1276 Z"
              fill="#A8BCCB"
              opacity={0.86}
            />
            <defs>
              <linearGradient id="nightSubFade" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#223A54" stopOpacity="0" />
                <stop offset="55%" stopColor="#1B3047" stopOpacity="0.86" />
                <stop offset="100%" stopColor="#1B3047" stopOpacity="0.98" />
              </linearGradient>
            </defs>
            <rect x={0} y={1540} width={VELLUM_WIDTH} height={380} fill="url(#nightSubFade)" />
          </svg>

          {/* Layer A: Right brown receiving sleeve — glides in from right, then RELEASES FIRST! */}
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 640,
              width: 1080,
              height: 603,
              opacity: clamp01(handsIn * 1.3) * (1 - rightReleaseP),
              transform: `translateX(${((1 - handsIn) * 140 + rightReleaseP * 320).toFixed(1)}px)`,
            }}
          >
            <Img
              src={staticFile('episodes/sugar/props/trade_right_hand.png')}
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
          </div>

          {/* Layer B: Left brick-red sleeve + cream sack — holds steady while right palm leaves, then withdraws! */}
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 640,
              width: 1080,
              height: 603,
              opacity: clamp01(handsIn * 1.3) * (1 - sackWithdrawP),
              transform: `translateX(${((1 - handsIn) * -140 - sackWithdrawP * 110).toFixed(1)}px)`,
            }}
          >
            <Img
              src={staticFile('episodes/sugar/props/trade_left_sack.png')}
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
          </div>

          {/* "śarkarā" sits on the sack belly -> flashes bold -> stays anchored & scales up into night sky! */}
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: lerp(962, 854, sackWithdrawP),
              textAlign: 'center',
              fontFamily: F.caption.family,
              fontWeight: boldFlashP > 0.4 ? 700 : 500,
              fontStyle: sackWithdrawP > 0.35 ? 'italic' : 'normal',
              fontSize: Math.round(lerp(46, 138, sackWithdrawP)),
              color: sackWithdrawP > 0.35 ? '#C4D3DF' : C.ink,
              opacity: clamp01(handsIn * 1.4),
              textShadow:
                sackWithdrawP > 0.35 ? '0 4px 26px rgba(10, 22, 36, 0.5)' : undefined,
            }}
          >
            śarkarā
          </div>
        </AbsoluteFill>
      </SceneLayer>

      {/* ===================== SCENE 6: STORYBOOK MODE D EURASIA + LIVING LETTER MORPH ===================== */}
      <SceneLayer f={f} from={s5End} to={TOTAL_FRAMES}>
        {/* Continuous 60fps camera container over our smooth storybook 2800x1800 Mode D Eurasia map */}
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: MAP_W,
            height: MAP_H,
            transformOrigin: '0 0',
            transform: `translate(${(540 - jFx * cam.scale).toFixed(1)}px, ${(920 - jFy * cam.scale).toFixed(1)}px) scale(${cam.scale.toFixed(4)})`,
          }}
        >
          <Img
            src={staticFile('episodes/sugar/plates/eurasia_base.png')}
            style={{ position: 'absolute', inset: 0, width: MAP_W, height: MAP_H }}
          />
          <Img
            src={staticFile('episodes/sugar/plates/zone_india.png')}
            style={{ position: 'absolute', inset: 0, width: MAP_W, height: MAP_H, opacity: 0.92 }}
          />
          <Img
            src={staticFile('episodes/sugar/plates/zone_persia.png')}
            style={{
              position: 'absolute',
              inset: 0,
              width: MAP_W,
              height: MAP_H,
              opacity: eased(f, B.b10_persia.f0 - 4, B.b10_persia.f0 + 24, easeOutCubic),
            }}
          />
          <Img
            src={staticFile('episodes/sugar/plates/zone_arabia.png')}
            style={{
              position: 'absolute',
              inset: 0,
              width: MAP_W,
              height: MAP_H,
              opacity: eased(f, B.b11_arab.f0 - 4, B.b11_arab.f0 + 24, easeOutCubic),
            }}
          />
          <Img
            src={staticFile('episodes/sugar/plates/zone_iberia.png')}
            style={{
              position: 'absolute',
              inset: 0,
              width: MAP_W,
              height: MAP_H,
              opacity: eased(f, B.b12_plant.f0 + 24, B.b12_plant.f0 + 62, easeOutCubic),
            }}
          />
          <Img
            src={staticFile('episodes/sugar/plates/zone_italy.png')}
            style={{
              position: 'absolute',
              inset: 0,
              width: MAP_W,
              height: MAP_H,
              opacity: eased(f, B.b15_italy.f0 - 4, B.b15_italy.f0 + 24, easeOutCubic),
            }}
          />
          <Img
            src={staticFile('episodes/sugar/plates/zone_germany.png')}
            style={{
              position: 'absolute',
              inset: 0,
              width: MAP_W,
              height: MAP_H,
              opacity: eased(f, B.b16_german.f0 - 4, B.b16_german.f0 + 22, easeOutCubic),
            }}
          />
          <Img
            src={staticFile('episodes/sugar/plates/zone_france.png')}
            style={{
              position: 'absolute',
              inset: 0,
              width: MAP_W,
              height: MAP_H,
              opacity: eased(f, B.b17_french.f0 - 4, B.b17_french.f0 + 22, easeOutCubic),
            }}
          />
          <Img
            src={staticFile('episodes/sugar/plates/zone_britain.png')}
            style={{
              position: 'absolute',
              inset: 0,
              width: MAP_W,
              height: MAP_H,
              opacity: eased(f, B.b18_english.f0 - 4, B.b18_english.f0 + 22, easeOutCubic),
            }}
          />
          {/* Rounded storybook ink coastline ALWAYS ON TOP of crisp terracotta fills! */}
          <Img
            src={staticFile('episodes/sugar/plates/eurasia_coast.png')}
            style={{ position: 'absolute', inset: 0, width: MAP_W, height: MAP_H }}
          />

          {/* Living Dip-Pen Sugarcane Tufts sprouting sequentially across Mediterranean -> Sicily -> Spain! */}
          {SUGARCANE_SPOTS.map((sp, i) => {
            const startF = B.b12_plant.f0 + sp.delayF;
            const grow = springAt(f, startF, SPRING.bounce);
            // Gently fade sugarcane tufts once we move into northern Europe
            const fadeOut = 1 - eased(f, B.b15_italy.f0 + 20, B.b15_italy.f0 + 48, easeOutCubic);
            if (grow <= 0.01 || fadeOut <= 0.01) return null;
            const [sx, sy] = projEurasia(sp.lon, sp.lat);
            const h = 84 * sp.scale;
            const w = h * (184 / 396);
            return (
              <div
                key={i}
                style={{
                  position: 'absolute',
                  left: sx - w / 2,
                  top: sy - h,
                  width: w,
                  height: h,
                  transformOrigin: 'center bottom',
                  transform: `scale(${grow.toFixed(4)})`,
                  opacity: clamp01(grow * 1.4) * fadeOut,
                }}
              >
                <Img
                  src={staticFile('episodes/sugar/props/sugarcane_tuft.png')}
                  style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                />
              </div>
            );
          })}
        </div>

        {/* Soft parchment top & bottom edge vignettes */}
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            height: 280,
            background: `linear-gradient(180deg, ${C.paper} 0%, ${C.paper} 32%, rgba(246,238,225,0) 100%)`,
            pointerEvents: 'none',
          }}
        />
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            height: 360,
            background: `linear-gradient(0deg, ${C.paper} 0%, ${C.paper} 62%, rgba(246,238,225,0) 100%)`,
            pointerEvents: 'none',
          }}
        />

        {/* Auto-mounted Walking Arabian Camel (true 4-legged transparent VP9 gait with camera-tracking parallax!) */}
        {(ASSETS.arabian_camel_walk || ASSETS.arabian_camel) &&
        f >= B.b09_west.f0 &&
        f <= B.b13_spanish.f0 ? (
          <div
            style={{
              position: 'absolute',
              left: 480,
              top: 990,
              width: 320,
              height: 242,
              pointerEvents: 'none',
              opacity:
                eased(f, B.b09_west.f0, B.b09_west.f0 + 24, easeOutCubic) *
                (1 - eased(f, B.b13_spanish.f0 - 24, B.b13_spanish.f0, easeOutCubic)),
              transform: ASSETS.arabian_camel_walk
                ? undefined
                : `translateY(${(Math.sin(f * 0.24) * 5).toFixed(1)}px) rotate(${(Math.sin(f * 0.12) * 1.8).toFixed(2)}deg)`,
            }}
          >
            <AnimatedPlate
              videoSrc={ASSETS.arabian_camel_walk}
              imageSrc={ASSETS.arabian_camel}
              loopFrames={600}
              fit="contain"
            />
          </div>
        ) : null}

        {/* Auto-mounted Sailing Mediterranean Ship gliding from Spain -> Italy on Beat 15! */}
        {ASSETS.mediterranean_ship && f >= B.b15_italy.f0 - 16 && f <= B.b16_german.f0 + 8 ? (
          <div
            style={{
              position: 'absolute',
              left: lerp(290, 595, eased(f, B.b15_italy.f0 - 12, B.b15_italy.f1, easeInOutCubic)),
              top: lerp(1070, 1005, eased(f, B.b15_italy.f0 - 12, B.b15_italy.f1, easeInOutCubic)),
              width: 176,
              height: 148,
              pointerEvents: 'none',
              opacity:
                eased(f, B.b15_italy.f0 - 14, B.b15_italy.f0 + 10, easeOutCubic) *
                (1 - eased(f, B.b16_german.f0 - 12, B.b16_german.f0 + 6, easeOutCubic)),
              transform: `translateY(${(Math.sin(f * 0.18) * 5).toFixed(1)}px) rotate(${(Math.sin(f * 0.14) * 3.5).toFixed(2)}deg)`,
            }}
          >
            <Img
              src={staticFile(ASSETS.mediterranean_ship)}
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
          </div>
        ) : null}

        {/* Soft upper parchment curtain blooming on final English beat so "sugar" floats cleanly over bare paper above Britain! */}
        {f >= B.b18_english.f0 - 6 ? (
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: 0,
              height: 980,
              background: `linear-gradient(180deg, ${C.paper} 0%, ${C.paper} 74%, rgba(246,238,225,0) 100%)`,
              opacity: eased(f, B.b18_english.f0 - 4, B.b18_english.f0 + 22, easeOutCubic),
              pointerEvents: 'none',
            }}
          />
        ) : null}

        {/* ONE CONTINUOUS LIVING LETTER MORPH across all 9 Eurasian linguistic stages! */}
        <LetterMorph
          stages={morphStages}
          f={f}
          y={f >= B.b18_english.f0 ? 540 : 755}
          defaultSize={126}
        />

        {/* Crisp hand-drawn brick-red finale underline cleanly BELOW the descender loop of 'g' in "sugar"! */}
        {f >= fSugarEnd - 6 ? (
          <svg
            width={VELLUM_WIDTH}
            height={VELLUM_HEIGHT}
            viewBox={`0 0 ${VELLUM_WIDTH} ${VELLUM_HEIGHT}`}
            style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
          >
            <TrimPath
              d="M 248 842 Q 540 848 832 840"
              progress={eased(f, fSugarEnd - 4, fSugarEnd + 28, easeOutExpo)}
              stroke={C.redText}
              strokeWidth={6}
              opacity={0.95}
            />
          </svg>
        ) : null}
      </SceneLayer>
    </EditorialStage>
  );
};
