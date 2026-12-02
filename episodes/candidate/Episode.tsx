import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from 'remotion';
import { C, F, fontCss, VELLUM_HEIGHT, VELLUM_WIDTH } from '../../engine/src/theme';
import {
  ArchivalCard,
  EditorialHeader,
  EditorialStage,
  KineticLetters,
  MapPinLabel,
  TrimPath,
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

/* ------------------------------------------------------------------------- *
 * Candidate — 60fps Audio-First TSX-Native Editorial Visual Essay
 *
 * Showcases the v2 2-layer Vellum editorial architecture:
 *   Layer 1 (kit.tsx + motion.ts): Fixed editorial parchment, 96px grid,
 *     screen-space Grain, 60fps springs, pre-cut blur-fade headers, 1-line
 *     dual subtitles, word-timestamp hooks (`atWord`).
 *   Layer 2 (this file): Bespoke topic-specific physical metaphors:
 *     1. Morphological `-ate` gravity spin-drop + floating chalk dust
 *     2. Live chalk-bleaching Roman toga reveal + radiating TrimPath glow rays
 *     3. Archival lexicon plaque + live `candidus` -> `candidatus` glide
 *     4. Live growing ink root tree + flickering wax candle flame
 *     5. Feathered European map + live TrimPath curved routes + pin ripples
 *     6. Bookend `candidate.` with bouncy brick-red period drop
 * ------------------------------------------------------------------------- */

const B = Object.fromEntries(BEATS.map((b) => [b.id, b])) as Record<
  (typeof BEATS)[number]['id'],
  (typeof BEATS)[number]
>;

/** Deterministic floating chalk dust motes (adds subtle organic life at 60fps). */
const ChalkMotes: React.FC<{
  f: number;
  cx: number;
  cy: number;
  spreadX: number;
  spreadY: number;
  count?: number;
  opacity?: number;
}> = ({ f, cx, cy, spreadX, spreadY, count = 16, opacity = 1 }) => {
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
        const baseX = cx + (Math.sin(seed * 1.7) * 0.5) * spreadX;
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
            fill="#FFFFFF"
            stroke="rgba(199, 184, 158, 0.45)"
            strokeWidth={1}
            opacity={alpha}
          />
        );
      })}
    </svg>
  );
};

/** Smooth act container with silky fade-in/out so cuts never slam. */
const ActLayer: React.FC<{
  f: number;
  from: number;
  to: number;
  children: React.ReactNode;
}> = ({ f, from, to, children }) => {
  if (f < from - 4 || f > to + 16) return null;
  const inP = from === 0 ? 1 : eased(f, from, from + 16, easeOutCubic);
  const outP = to >= TOTAL_FRAMES ? 1 : 1 - eased(f, to - 10, to + 8, easeOutCubic);
  const op = clamp01(inP * outP);
  if (op <= 0.004) return null;
  return <AbsoluteFill style={{ opacity: op }}>{children}</AbsoluteFill>;
};

/**
 * High-resolution calligraphic dip-pen Roman Candidate illustration (style-referenced
 * editorial staging). Cross-fades tightly-aligned lossless RGBA cutouts
 * from unbleached raw wool toga -> dazzling chalk-white toga on `bleachP`.
 */
const RomanCandidatePlate: React.FC<{
  f: number;
  bleachP: number;
  width: number;
  height: number;
}> = ({ f, bleachP, width, height }) => {
  const breath = Math.sin(f * 0.05) * 2.2;
  return (
    <div
      style={{
        position: 'relative',
        width,
        height,
        transform: `translateY(${breath.toFixed(2)}px)`,
      }}
    >
      <Img
        src={staticFile('episodes/candidate/props/roman_candidate_wool.png')}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: 'contain',
        }}
      />
      <Img
        src={staticFile('episodes/candidate/props/roman_candidate_white.png')}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: 'contain',
          opacity: clamp01(bleachP),
        }}
      />
    </div>
  );
};

/** Dip-pen calligraphic wax candle (Act 4) with live pulsing golden flame halo & ink rays. */
const AnimatedCandle: React.FC<{ f: number; at: number; cx: number; cy: number }> = ({
  f,
  at,
  cx,
  cy,
}) => {
  const pop = springAt(f, at, SPRING.bounce);
  if (pop <= 0.005) return null;
  const glowPulse = 78 + Math.sin(f * 0.16) * 8 + Math.cos(f * 0.27) * 4;
  const rayP = eased(f, at + 14, at + 44, easeOutExpo);
  const rays = [
    [-76, -82, -104, -98],
    [-46, -124, -64, -148],
    [46, -124, 64, -148],
    [76, -82, 104, -98],
  ];
  const cw = 250;
  const ch = 282;

  return (
    <>
      <svg
        width={VELLUM_WIDTH}
        height={VELLUM_HEIGHT}
        viewBox={`0 0 ${VELLUM_WIDTH} ${VELLUM_HEIGHT}`}
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
      >
        <g transform={`translate(${cx} ${cy})`} opacity={clamp01(pop * 1.3)}>
          {/* Soft warm flickering candle aura behind flame */}
          <circle cx={0} cy={-62} r={glowPulse} fill="#E6C69C" opacity={0.44 * rayP} />
          <circle cx={0} cy={-62} r={glowPulse * 0.56} fill="#FFFFFF" opacity={0.48 * rayP} />
          {rays.map(([x1, y1, x2, y2], idx) => (
            <TrimPath
              key={idx}
              d={`M ${x1} ${y1} L ${x2} ${y2}`}
              progress={eased(f, at + 12 + idx * 3, at + 36 + idx * 3, easeOutExpo)}
              stroke={C.redText}
              strokeWidth={4}
              opacity={0.78}
            />
          ))}
        </g>
      </svg>
      <div
        style={{
          position: 'absolute',
          left: cx - cw / 2,
          top: cy - ch / 2 - 6,
          width: cw,
          height: ch,
          opacity: clamp01(pop * 1.3),
          transform: `translateY(${((1 - pop) * 28).toFixed(1)}px) scale(${(0.84 + 0.16 * pop).toFixed(4)})`,
          transformOrigin: 'center bottom',
          pointerEvents: 'none',
        }}
      >
        <Img
          src={staticFile('episodes/candidate/props/roman_candle_clean.png')}
          style={{ width: '100%', height: '100%', objectFit: 'contain' }}
        />
      </div>
    </>
  );
};

/** Helper to project lon/lat into the 1080x1920 europe_flat_base bbox (-10..22, 34..62). */
const projEuro = (lon: number, lat: number): [number, number] => {
  const lon0 = -10,
    lon1 = 22,
    lat0 = 34,
    lat1 = 62;
  const merc = (deg: number) => Math.log(Math.tan(Math.PI / 4 + (deg * Math.PI) / 360));
  const x = ((lon - lon0) / (lon1 - lon0)) * VELLUM_WIDTH;
  const y = ((merc(lat1) - merc(lat)) / (merc(lat1) - merc(lat0))) * VELLUM_HEIGHT;
  return [x, y];
};

export const CandidateEpisode: React.FC = () => {
  const f = useCurrentFrame();

  // Exact Audio-First act boundaries derived directly from BEATS & WORDS
  const act1End = B.b04_rome.f0 - 10; // ~372
  const act2End = B.b07_candidus.f0 - 10; // ~979
  const act3End = B.b09_split.f0 - 10; // ~1361
  const act4End = B.b13_europe.f0 - 10; // ~2124
  const act5End = B.b14_close.f0 - 10; // ~2406

  // Key spoken word trigger frames via atWord()
  const fVotes = atWord(WORDS, 'votes', 1, B.b02_nothing.f0 + 60);
  const fBleached = atWord(WORDS, 'bleached', 1, B.b04_rome.f0 + 65);
  const fChalk = atWord(WORDS, 'chalk', 1, B.b05_chalk.f0 + 135);
  const fGlow = atWord(WORDS, 'glow', 1, B.b06_glow.f0 + 50);
  const fCandidatus = atWord(WORDS, 'candidatus', 1, B.b08_candidatus.f0 + 90);
  const fCandid = B.b10_candid.f0;
  const fCandidate2 = B.b11_candidate.f0;
  const fCandle = atWord(WORDS, 'candle', 1, B.b12_candle.f0 + 20);
  const fFrench = atWord(WORDS, 'French', 1, B.b13_europe.f0 + 25);
  const f1600s = atWord(WORDS, '1600', 1, B.b13_europe.f0 + 170);

  // Act 2 toga bleach progress (dull wool -> glowing chalk white)
  const bleachP = eased(f, fBleached, fChalk + 50, easeInOutCubic);
  const glowRayP = eased(f, fGlow - 10, fGlow + 42, easeOutExpo);
  const bowlPop = springAt(f, B.b05_chalk.f0 + 40, SPRING.bounce);

  // Act 3 candidus -> candidatus smooth glide
  const candMorphP = springAt(f, fCandidatus - 8, SPRING.editorial);

  // Act 4 live branching tree progress
  const rootPop = springAt(f, B.b09_split.f0 + 8, SPRING.snappy);
  const leftBranchP = eased(f, fCandid - 12, fCandid + 32, easeOutExpo);
  const rightBranchP = eased(f, fCandidate2 - 12, fCandidate2 + 32, easeOutExpo);
  const centerBranchP = eased(f, fCandle - 16, fCandle + 26, easeOutExpo);

  // Act 5 map camera & live routes
  const mapCamP = eased(f, act4End, act5End - 24, easeInOutCubic);
  const mapScale = lerp(1.22, 1.0, mapCamP);
  const mapX = lerp(-86, 0, mapCamP);
  const mapY = lerp(-130, 0, mapCamP);
  const [romaX, romaY] = projEuro(12.5, 41.9);
  const [parisX, parisY] = projEuro(2.3, 48.8);
  const [londonX, londonY] = projEuro(-0.1, 51.5);
  const route1P = eased(f, fFrench - 6, fFrench + 42, easeOutExpo);
  const route2P = eased(f, f1600s - 34, f1600s + 16, easeOutExpo);

  // Act 6 bookend period drop
  const closePeriodDrop = springAt(f, B.b14_close.f0 + 48, SPRING.bounce);

  // One eased push per act, restarting each act at 1.00. Alternating in/out so the
  // moves do not all read as the same gesture.
  const ACT_BOUNDS: ReadonlyArray<[number, number]> = [
    [0, act1End],
    [act1End, act2End],
    [act2End, act3End],
    [act3End, act4End],
    [act4End, TOTAL_FRAMES],
  ];
  const actIndex = ACT_BOUNDS.findIndex(([a, b]) => f >= a && f < b);
  const [aStart, aEnd] = ACT_BOUNDS[actIndex >= 0 ? actIndex : ACT_BOUNDS.length - 1];
  const actT = eased(f, aStart, Math.max(aStart + 1, aEnd), easeInOutCubic);
  const actCamera = actIndex % 2 === 0 ? 1 + 0.07 * actT : 1.07 - 0.07 * actT;

  return (
    <EditorialStage bg="paperLight" grain={0.28} audio={AUDIO_FILE} subtitles={SUBTITLES} fps={FPS}>
      {/* Per-act dolly. A single film-long 4.5% push spread over 47 s works out to
          ~0.0006 %/frame — invisible at preview resolution, so the cut still measured
          61 % static. Each act now gets its own 1.00 → 1.07 push over its own span,
          which is a visible move per shot while staying monotonic (no oscillation). */}
      <AbsoluteFill
        style={{
          transform: `scale(${actCamera.toFixed(5)})`,
          transformOrigin: '50% 46%',
        }}
      >
      {/* ===================== ACT 1: HOOK & MORPHOLOGICAL SPLIT ===================== */}
      <ActLayer f={f} from={0} to={act1End}>
        <EditorialHeader
          eyebrow="WORD ORIGINS"
          lead="Why is someone running for\noffice called a *candidate*?"
          f={f}
          leadIn={0}
          leadOut={B.b02_nothing.f0 - 6}
          size={56}
        />
        {f >= B.b02_nothing.f0 - 8 ? (
          <EditorialHeader
            eyebrow="WORD ORIGINS"
            lead="It has nothing to do with\n*votes* or *campaigns*."
            f={f}
            leadIn={B.b02_nothing.f0 - 4}
            leadOut={act1End}
            size={56}
          />
        ) : null}

        {/* Live drawn framing hairline rules */}
        <svg
          width={VELLUM_WIDTH}
          height={VELLUM_HEIGHT}
          viewBox={`0 0 ${VELLUM_WIDTH} ${VELLUM_HEIGHT}`}
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
        >
          <TrimPath
            d="M 96 760 L 984 760"
            progress={eased(f, 8, 42, easeOutExpo)}
            stroke={C.rule}
            strokeWidth={2}
          />
          <TrimPath
            d="M 96 1160 L 984 1160"
            progress={eased(f, 14, 48, easeOutExpo)}
            stroke={C.rule}
            strokeWidth={2}
          />
          {/* Brick-red accent rule under 'candid' once '-ate' drops */}
          <TrimPath
            d="M 300 1072 L 780 1072"
            progress={eased(f, fVotes + 12, fVotes + 44, easeOutExpo)}
            stroke={C.redText}
            strokeWidth={6}
          />
        </svg>

        {/* Per-glyph spring cascade + gravity spin-drop of '-ate' right on "votes"! */}
        <KineticLetters
          text="candidate"
          x={540}
          y={870}
          size={172}
          f={f}
          at={10}
          stagger={3}
          color={f >= fVotes + 14 ? C.redText : C.ink}
          detachFrom={6}
          detachAt={fVotes}
          recenterShiftX={108}
        />

        {/* Latin root caption blooming under the red rule */}
        {f >= fVotes + 18 ? (
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: 1102,
              textAlign: 'center',
              font: fontCss(F.label, 23),
              letterSpacing: '0.16em',
              color: C.labelDark,
              opacity: eased(f, fVotes + 18, fVotes + 42, easeOutCubic),
              transform: `translateY(${((1 - eased(f, fVotes + 18, fVotes + 42, easeOutCubic)) * 12).toFixed(1)}px)`,
            }}
          >
            FROM LATIN · BRIGHT WHITE
          </div>
        ) : null}

        <ChalkMotes
          f={f}
          cx={540}
          cy={950}
          spreadX={640}
          spreadY={360}
          count={14}
          opacity={eased(f, fVotes, fVotes + 40, easeOutCubic) * 0.85}
        />
      </ActLayer>

      {/* ===================== ACT 2: ROME · LIVE CHALK-BLEACHING TOGA ===================== */}
      <ActLayer f={f} from={act1End} to={act2End}>
        <EditorialHeader
          eyebrow="ROME · 100 BC"
          lead="In ancient Rome, hopefuls\nbleached togas *bright white*."
          f={f}
          leadIn={act1End + 6}
          leadOut={B.b05_chalk.f0 - 8}
          size={54}
        />
        {f >= B.b05_chalk.f0 - 8 ? (
          <EditorialHeader
            eyebrow="ROME · 100 BC"
            lead="They rubbed them with *chalk*\nso they would *glow* in the crowd."
            f={f}
            leadIn={B.b05_chalk.f0 - 4}
            leadOut={act2End}
            size={54}
          />
        ) : null}

        {/* Soft luminous aura expanding behind the toga when bleached */}
        <svg
          width={VELLUM_WIDTH}
          height={VELLUM_HEIGHT}
          viewBox={`0 0 ${VELLUM_WIDTH} ${VELLUM_HEIGHT}`}
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
        >
          <circle
            cx={326}
            cy={1090}
            r={lerp(150, 275, bleachP)}
            fill="#FFFFFF"
            opacity={0.62 * bleachP}
          />
          {/* 6 mathematically symmetric radiating sparkle rays centered on (326, 1090) */}
          {[208, 180, 152, -28, 0, 28].map((deg, idx) => {
            const rad = (deg * Math.PI) / 180;
            const cx = 326;
            const cy = 1090;
            const r1 = 214;
            const r2 = 258;
            const x1 = cx + Math.cos(rad) * r1;
            const y1 = cy + Math.sin(rad) * r1;
            const x2 = cx + Math.cos(rad) * r2;
            const y2 = cy + Math.sin(rad) * r2;
            const pairIdx = idx % 3;
            return (
              <TrimPath
                key={deg}
                d={`M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`}
                progress={eased(f, fGlow - 6 + pairIdx * 5, fGlow + 24 + pairIdx * 5, easeOutExpo)}
                stroke={C.redText}
                strokeWidth={4.5}
                opacity={0.85 * glowRayP}
              />
            );
          })}
        </svg>

        {/* Harmonious Hero+Companion scale: senator 710px tall (~37% height), generous 50%+ whitespace */}
        <div
          style={{
            position: 'absolute',
            left: 162,
            top: 745,
            width: 329,
            height: 710,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            transform: `translateY(${((1 - springAt(f, act1End + 8, SPRING.gentle)) * 34).toFixed(2)}px) scale(${(0.95 + 0.05 * springAt(f, act1End + 8, SPRING.gentle)).toFixed(4)})`,
            opacity: clamp01(springAt(f, act1End + 8, SPRING.gentle) * 1.4),
          }}
        >
          <RomanCandidatePlate f={f} bleachP={bleachP} width={329} height={710} />
        </div>

        {/* Companion Terracotta Chalk Bowl (~248px = 13% height, ~1/3 visual mass of hero, >=64px gutter) */}
        {bowlPop > 0.01 ? (
          <div
            style={{
              position: 'absolute',
              left: 650,
              top: 1170,
              width: 230,
              height: 248,
              transform: `translateY(${((1 - bowlPop) * 28).toFixed(1)}px) scale(${(0.82 + 0.18 * bowlPop).toFixed(4)})`,
              opacity: clamp01(bowlPop * 1.3),
            }}
          >
            <Img
              src={staticFile('episodes/candidate/props/chalk_bowl_clean.png')}
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
          </div>
        ) : null}

        {/* Active chalk dust puffs rising from bowl onto the senator's robe */}
        <ChalkMotes
          f={f}
          cx={470}
          cy={1110}
          spreadX={460}
          spreadY={420}
          count={20}
          opacity={eased(f, B.b05_chalk.f0 + 48, fChalk + 30, easeOutCubic)}
        />

        {/* Archival Callout Card (clean >=70px air from senator & bowl) */}
        <ArchivalCard
          variant="callout"
          x={600}
          y={765}
          width={376}
          f={f}
          at={act1End + 46}
          out={act2End}
          header="ROMAN FORUM"
          title="toga candida"
          lines={['dazzling white toga']}
        />
      </ActLayer>

      {/* ===================== ACT 3: LATIN LEXICON & CANDIDUS -> CANDIDATUS ===================== */}
      <ActLayer f={f} from={act2End} to={act3End}>
        <EditorialHeader
          eyebrow="LATIN ROOTS"
          lead="The Latin word for that\ndazzling white was *candidus*."
          f={f}
          leadIn={act2End + 6}
          leadOut={B.b08_candidatus.f0 - 8}
          size={56}
        />
        {f >= B.b08_candidatus.f0 - 8 ? (
          <EditorialHeader
            eyebrow="LATIN ROOTS"
            lead="Someone clothed in white\nbecame a *candidatus*."
            f={f}
            leadIn={B.b08_candidatus.f0 - 4}
            leadOut={act3End}
            size={56}
          />
        ) : null}

        <ArchivalCard
          variant="plaque"
          x={96}
          y={612}
          width={888}
          f={f}
          at={act2End + 14}
          out={act3End}
          header="LATIN LEXICON · REPUBLICAN ROME"
          lines={[
            '*candidus* — dazzling, pure white',
            '*candidatus* — one clothed in white',
            '*candere* — to shine, to glow',
          ]}
          lineStagger={28}
        />

        {/* Smooth morphological expansion: candid + [at] + us */}
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 1120,
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'baseline',
            font: fontCss(F.displayBold, 148),
            lineHeight: 1.0,
          }}
        >
          <span
            style={{
              color: C.ink,
              opacity: eased(f, act2End + 18, act2End + 38, easeOutCubic),
            }}
          >
            candid
          </span>
          <span
            style={{
              display: 'inline-block',
              color: C.redText,
              maxWidth: `${(candMorphP * 158).toFixed(1)}px`,
              overflow: 'hidden',
              opacity: clamp01(candMorphP * 1.4),
              transform: `translateY(${((1 - candMorphP) * -46).toFixed(1)}px) scale(${(0.8 + 0.2 * candMorphP).toFixed(3)})`,
            }}
          >
            at
          </span>
          <span
            style={{
              color: candMorphP > 0.35 ? C.redText : C.ink,
              opacity: eased(f, act2End + 18, act2End + 38, easeOutCubic),
            }}
          >
            us
          </span>
        </div>

        {/* Live underline growing under candidatus */}
        <svg
          width={VELLUM_WIDTH}
          height={VELLUM_HEIGHT}
          viewBox={`0 0 ${VELLUM_WIDTH} ${VELLUM_HEIGHT}`}
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
        >
          <TrimPath
            d="M 220 1286 L 860 1286"
            progress={eased(f, fCandidatus, fCandidatus + 36, easeOutExpo)}
            stroke={C.redText}
            strokeWidth={5}
          />
        </svg>
      </ActLayer>

      {/* ===================== ACT 4: LIVE GROWING ROOT TREE + FLICKERING CANDLE ===================== */}
      <ActLayer f={f} from={act3End} to={act4End}>
        <EditorialHeader
          eyebrow="SEMANTIC SPLIT"
          lead="That single root split into\ntwo English *cousins*."
          f={f}
          leadIn={act3End + 6}
          leadOut={fCandle - 26}
          size={56}
        />
        {f >= fCandle - 28 ? (
          <EditorialHeader
            eyebrow="SEMANTIC SPLIT"
            lead="Even *candle* and *incandescent*\nshare the same glowing root."
            f={f}
            leadIn={fCandle - 22}
            leadOut={act4End}
            size={54}
          />
        ) : null}

        {/* Live TrimPath branching tree lines */}
        <svg
          width={VELLUM_WIDTH}
          height={VELLUM_HEIGHT}
          viewBox={`0 0 ${VELLUM_WIDTH} ${VELLUM_HEIGHT}`}
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
        >
          {/* Left curved branch -> candid */}
          <TrimPath
            d="M 540 700 C 540 780, 290 760, 290 855"
            progress={leftBranchP}
            stroke={C.ink}
            strokeWidth={4}
          />
          {/* Right curved branch -> candidate */}
          <TrimPath
            d="M 540 700 C 540 780, 790 760, 790 855"
            progress={rightBranchP}
            stroke={C.redText}
            strokeWidth={4}
          />
          {/* Center downward branch -> flickering candle */}
          <TrimPath
            d="M 540 700 L 540 1145"
            progress={centerBranchP}
            stroke={C.rule}
            strokeWidth={3}
          />
        </svg>

        {/* Central Root Pill: cand- */}
        <div
          style={{
            position: 'absolute',
            left: 540,
            top: 616,
            transform: `translateX(-50%) scale(${(0.84 + 0.16 * rootPop).toFixed(4)})`,
            opacity: clamp01(rootPop * 1.4),
            backgroundColor: C.card,
            border: `2px solid ${C.ink}`,
            borderRadius: 48,
            padding: '12px 42px',
            font: fontCss(F.displayBold, 46),
            color: C.ink,
          }}
        >
          cand-
        </div>

        {/* Left Leaf: HONESTY / candid */}
        {leftBranchP > 0.1 ? (
          <div
            style={{
              position: 'absolute',
              left: 96,
              top: 874,
              width: 390,
              textAlign: 'center',
              opacity: eased(f, fCandid, fCandid + 24, easeOutCubic),
              transform: `translateY(${((1 - springAt(f, fCandid, SPRING.editorial)) * 22).toFixed(1)}px)`,
            }}
          >
            <div style={{ font: fontCss(F.label, 21), letterSpacing: '0.14em', color: C.redText }}>
              HONESTY
            </div>
            <div style={{ font: fontCss(F.displayBold, 96), color: C.ink, lineHeight: 1.06, marginTop: 6 }}>
              candid
            </div>
            <div style={{ font: fontCss(F.caption, 32), color: C.labelDark, lineHeight: 1.3, marginTop: 10 }}>
              frank, unvarnished,{'\n'}like pure white
            </div>
          </div>
        ) : null}

        {/* Right Leaf: POLITICS / candidate */}
        {rightBranchP > 0.1 ? (
          <div
            style={{
              position: 'absolute',
              left: 594,
              top: 874,
              width: 390,
              textAlign: 'center',
              opacity: eased(f, fCandidate2, fCandidate2 + 24, easeOutCubic),
              transform: `translateY(${((1 - springAt(f, fCandidate2, SPRING.editorial)) * 22).toFixed(1)}px)`,
            }}
          >
            <div style={{ font: fontCss(F.label, 21), letterSpacing: '0.14em', color: C.redText }}>
              POLITICS
            </div>
            <div style={{ font: fontCss(F.displayBold, 84), color: C.redText, lineHeight: 1.14, marginTop: 6 }}>
              candidate
            </div>
            <div style={{ font: fontCss(F.caption, 32), color: C.labelDark, lineHeight: 1.3, marginTop: 10 }}>
              office seeker,{'\n'}once in white
            </div>
          </div>
        ) : null}

        {/* Dip-pen calligraphic Wax Candle on beat 12 */}
        <AnimatedCandle f={f} at={fCandle - 4} cx={540} cy={1320} />

        {f >= fCandle + 12 ? (
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: 1482,
              textAlign: 'center',
              font: fontCss(F.label, 23),
              letterSpacing: '0.14em',
              color: C.labelDark,
              opacity: eased(f, fCandle + 12, fCandle + 36, easeOutCubic),
            }}
          >
            CANDLE · INCANDESCENT · CANDOR
          </div>
        ) : null}
      </ActLayer>

      {/* ===================== ACT 5: MODE A BARE-PAPER FLAT LINGUISTIC MAP ===================== */}
      <ActLayer f={f} from={act4End} to={act5End}>
        {/* Continuous smooth camera pull-back on clean bare-paper borderless Europe */}
        <AbsoluteFill
          style={{
            transform: `translate(${mapX.toFixed(1)}px, ${mapY.toFixed(1)}px) scale(${mapScale.toFixed(4)})`,
            transformOrigin: '50% 52%',
          }}
        >
          <Img
            src={staticFile('episodes/candidate/plates/europe_flat_base.png')}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
          />
          <Img
            src={staticFile('episodes/candidate/plates/zone_italy.png')}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              opacity: eased(f, act4End + 6, act4End + 34, easeOutCubic),
            }}
          />
          <Img
            src={staticFile('episodes/candidate/plates/zone_france.png')}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              opacity: eased(f, fFrench - 4, fFrench + 28, easeOutCubic),
            }}
          />
          <Img
            src={staticFile('episodes/candidate/plates/zone_britain.png')}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              opacity: eased(f, f1600s - 20, f1600s + 14, easeOutCubic),
            }}
          />

          {/* Live TrimPath curved routes + animated pin ripples */}
          <svg
            width={VELLUM_WIDTH}
            height={VELLUM_HEIGHT}
            viewBox={`0 0 ${VELLUM_WIDTH} ${VELLUM_HEIGHT}`}
            style={{ position: 'absolute', inset: 0 }}
          >
            <TrimPath
              d={`M ${romaX.toFixed(1)} ${romaY.toFixed(1)} Q ${((romaX + parisX) / 2 + 40).toFixed(1)} ${((romaY + parisY) / 2 - 70).toFixed(1)} ${parisX.toFixed(1)} ${parisY.toFixed(1)}`}
              progress={route1P}
              stroke={C.redText}
              strokeWidth={5.5}
            />
            <TrimPath
              d={`M ${parisX.toFixed(1)} ${parisY.toFixed(1)} Q ${((parisX + londonX) / 2 - 20).toFixed(1)} ${((parisY + londonY) / 2 - 42).toFixed(1)} ${londonX.toFixed(1)} ${londonY.toFixed(1)}`}
              progress={route2P}
              stroke={C.redText}
              strokeWidth={5.5}
            />

            {[
              { x: romaX, y: romaY, at: act4End + 10 },
              { x: parisX, y: parisY, at: fFrench + 22 },
              { x: londonX, y: londonY, at: f1600s - 4 },
            ].map((pin, idx) => {
              const pPop = springAt(f, pin.at, SPRING.bounce);
              const ripple = eased(f, pin.at, pin.at + 52, easeOutExpo);
              if (pPop <= 0.01) return null;
              return (
                <g key={idx}>
                  <circle
                    cx={pin.x}
                    cy={pin.y}
                    r={9 + ripple * 30}
                    fill="none"
                    stroke={C.redText}
                    strokeWidth={2.5}
                    opacity={(1 - ripple) * 0.65}
                  />
                  <circle
                    cx={pin.x}
                    cy={pin.y}
                    r={8 * pPop}
                    fill={C.redText}
                    stroke="#F6EEE1"
                    strokeWidth={3}
                  />
                </g>
              );
            })}
            {/* Delicate copperplate leader tick from Rome pin into bare Adriatic parchment */}
            <TrimPath
              d={`M ${(romaX + 12).toFixed(1)} ${(romaY - 8).toFixed(1)} L ${(romaX + 58).toFixed(1)} ${(romaY - 34).toFixed(1)}`}
              progress={eased(f, act4End + 10, act4End + 32, easeOutExpo)}
              stroke="#5B4936"
              strokeWidth={1.6}
              opacity={0.75}
            />
          </svg>

          {/* Classical antique-atlas serif callout labels (EB Garamond, NO sans sticker stroke) */}
          <MapPinLabel
            x={romaX + 66}
            y={romaY - 62}
            place="ROMA · 100 BC"
            word="candidatus"
            f={f}
            at={act4End + 10}
            align="left"
            tone="dark"
          />
          <MapPinLabel
            x={parisX - 42}
            y={parisY + 62}
            place="FRANCE"
            word="candidat"
            f={f}
            at={fFrench + 22}
            align="center"
            tone="light"
          />
          <MapPinLabel
            x={londonX + 24}
            y={londonY - 34}
            place="ENGLAND · 1607"
            word="candidate"
            f={f}
            at={f1600s - 4}
            align="left"
            accent
            tone="dark"
          />
        </AbsoluteFill>

        {/* Top & bottom feathered paper vignettes so header and boxless subtitles read cleanly over map */}
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            height: 620,
            background: `linear-gradient(180deg, ${C.paper} 0%, ${C.paper} 68%, rgba(246,238,225,0) 100%)`,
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
            background: `linear-gradient(0deg, ${C.paper} 0%, ${C.paper} 64%, rgba(246,238,225,0) 100%)`,
            pointerEvents: 'none',
          }}
        />
        <EditorialHeader
          eyebrow="ACROSS EUROPE"
          lead="Via French *candidat*, it\nentered English in the *1600s*."
          f={f}
          leadIn={act4End + 6}
          leadOut={act5End}
          size={54}
        />
      </ActLayer>

      {/* ===================== ACT 6: BOOKEND LOOP (ZERO LOGO) ===================== */}
      <ActLayer f={f} from={act5End} to={TOTAL_FRAMES}>
        <EditorialHeader
          eyebrow="WORD ORIGINS"
          lead="So every candidate still wears\na ghost of *Roman chalk*."
          f={f}
          leadIn={act5End + 6}
          size={56}
        />

        {/* Hero word + bouncy brick-red period drop */}
        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 780,
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'baseline',
            font: fontCss(F.displayBold, 168),
            lineHeight: 1.0,
          }}
        >
          <span
            style={{
              color: C.ink,
              opacity: eased(f, act5End + 10, act5End + 32, easeOutCubic),
              transform: `translateY(${((1 - springAt(f, act5End + 10, SPRING.editorial)) * 26).toFixed(1)}px)`,
            }}
          >
            candidate
          </span>
          <span
            style={{
              display: 'inline-block',
              color: C.redText,
              opacity: clamp01(closePeriodDrop * 1.4),
              transform: `translateY(${((1 - closePeriodDrop) * -140).toFixed(1)}px) scale(${(0.75 + 0.25 * closePeriodDrop).toFixed(4)})`,
            }}
          >
            .
          </span>
        </div>

        {/* Clean calligraphic white-toga Roman echo + subtle chalk motes */}
        <div
          style={{
            position: 'absolute',
            left: 420,
            top: 1030,
            width: 240,
            height: 518,
            opacity: eased(f, act5End + 24, act5End + 54, easeOutCubic),
            transform: `translateY(${((1 - springAt(f, act5End + 24, SPRING.gentle)) * 28).toFixed(1)}px)`,
          }}
        >
          <RomanCandidatePlate f={f} bleachP={1} width={240} height={518} />
        </div>

        <ChalkMotes
          f={f}
          cx={540}
          cy={1180}
          spreadX={520}
          spreadY={420}
          count={14}
          opacity={eased(f, act5End + 18, act5End + 54, easeOutCubic) * 0.7}
        />
      </ActLayer>
      </AbsoluteFill>
    </EditorialStage>
  );
};
