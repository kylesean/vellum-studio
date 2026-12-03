/**
 * Automated Static, Asset, Subtitle, Cover & Geo-Compliance QA Gate for Vellum Studio.
 *
 * All `timing.generated.ts` / `cover.json` reads go through a real parser (never a
 * regex that silently no-ops on a miss) so a renamed or malformed export is a hard
 * audit failure instead of a false PASS.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { detectOffStyleKeywords } from './art';
import { findLayoutCollisions } from './layout';
import { BEAT_ID_RE, ROOT, episodeDir, pnpmBin, publicPath, readJson, resolveInside, roundFrame, scrubbedEnv } from './paths';
import {
  CoverConfigSchema,
  MapConfigSchema,
  StoryboardSchema,
  buildAssetsSchema,
  buildAudioSchema,
  formatZodErrors,
} from './schemas';
import { listThemePacks, tryLoadThemePackById } from './themes';
import { type TimingShape, parseTimingFile } from './timing';
import type { ThemePack } from '../src/themePack';

export interface VideoMotionQc {
  mean: number;
  staticRatio: number;
  frames: number;
  blackFrames: number;
  blownFrames: number;
  darkRatio: number;
  maxStaticSec: number;
  hardCuts: number;
}

export interface AuditResult {
  ok: boolean;
  slug: string;
  errors: string[];
  warnings: string[];
  videoQc?: VideoMotionQc;
}

export interface AuditOptions {
  skipTsc?: boolean;
  checkMedia?: boolean;
}

const AUDIO_JSON_KEYS = ['id', 'fps', 'beats'] as const;

/**
 * Heuristics for `rules.forbidCodeDrawnCharacters`.
 *
 * The rule bans drawing human/animal bodies as raw geometry instead of using a
 * matted sprite. A declarative storyboard cannot literally contain SVG paths, so
 * this catches the honest signal available at that layer: copy that asks for a
 * figure to be built from parts. A custom TSX episode is checked separately by the
 * path-pattern scan in section 5.
 */
const CODE_DRAWN_CHARACTER_PATTERNS: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: 'limb/body geometry in copy', re: /\b(?:limbs?|torso|forearm|thigh|silhouette of (?:a|the) (?:man|woman|person|child))\b/ },
  { label: 'explicit svg path authoring', re: /"d"\s*:\s*"m\s*-?\d/ },
  { label: 'code-drawn character keyword', re: /\b(?:code[- ]drawn|hand[- ]drawn (?:limbs?|body)|svg (?:body|limbs?))\b/ },
];

function normalizeWord(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

const ANATOMY_SVG_RE = /\b(torso|shoulder|elbow|forearm|wrist|thigh|calf|ankle|knee|eyebrow|pupil|nostril|skeleton|limb)\b/i;

/**
 * Mean absolute frame-to-frame difference + black/blown/dark luma ratios of a video,
 * sampled at 10fps in grayscale.
 *
 * Returns null when ffmpeg is unavailable or the decode fails — a missing ffmpeg
 * should degrade the check to a skip, never fail an otherwise valid episode.
 */
export function measureMotionEnergy(videoPath: string): VideoMotionQc | null {
  const W = 270;
  const H = 480;
  const frameBytes = W * H;
  const proc = spawnSync(
    'ffmpeg',
    ['-v', 'error', '-i', videoPath, '-vf', `fps=10,scale=${W}:${H}`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'],
    { encoding: 'buffer', maxBuffer: 512 * 1024 * 1024 },
  );
  if (proc.status !== 0 || !proc.stdout || proc.stdout.length < frameBytes * 2) return null;

  const buf = proc.stdout as Buffer;
  const frames = Math.floor(buf.length / frameBytes);
  let diffSum = 0;
  let staticFrames = 0;
  let maxStaticRun = 0;
  let curStaticRun = 0;
  let blackFrames = 0;
  let blownFrames = 0;
  let darkFrames = 0;
  let hardCuts = 0;
  let prev: Buffer | null = null;
  for (let i = 0; i < frames; i++) {
    const cur = buf.subarray(i * frameBytes, (i + 1) * frameBytes);
    let lumaSum = 0;
    for (let p = 0; p < frameBytes; p++) lumaSum += cur[p];
    const lumaMean = lumaSum / frameBytes;
    if (lumaMean < 12) blackFrames++;
    if (lumaMean > 250) blownFrames++;
    if (lumaMean < 85) darkFrames++;

    if (prev) {
      let d = 0;
      for (let p = 0; p < frameBytes; p++) d += Math.abs(cur[p] - prev[p]);
      const meanDiff = d / frameBytes;
      diffSum += meanDiff;
      if (meanDiff >= 28) hardCuts++;
      if (meanDiff < 0.35) {
        staticFrames++;
        curStaticRun++;
        if (curStaticRun > maxStaticRun) maxStaticRun = curStaticRun;
      } else {
        curStaticRun = 0;
      }
    }
    prev = cur;
  }
  const compared = Math.max(1, frames - 1);
  return {
    mean: Number((diffSum / compared).toFixed(2)),
    staticRatio: Number((staticFrames / compared).toFixed(3)),
    frames,
    blackFrames,
    blownFrames,
    darkRatio: Number((darkFrames / Math.max(1, frames)).toFixed(3)),
    maxStaticSec: Number((maxStaticRun / 10).toFixed(1)),
    hardCuts,
  };
}

export function auditEpisode(slug: string, opts: AuditOptions = {}): AuditResult {
  const skipTsc = opts.skipTsc ?? false;
  const checkMedia = opts.checkMedia ?? true;
  const epDir = episodeDir(slug);
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!fs.existsSync(epDir) || !fs.statSync(epDir).isDirectory()) {
    return {
      ok: false,
      slug,
      errors: [`Episode directory missing: episodes/${slug}`],
      warnings: [],
    };
  }

  const epTsx = path.join(epDir, 'Episode.tsx');
  const customScenesTsx = path.join(epDir, 'CustomScenes.tsx');
  const storyboardJson = path.join(epDir, 'storyboard.json');
  const audioJson = path.join(epDir, 'audio.json');
  const assetsJson = path.join(epDir, 'assets.json');
  const mapJson = path.join(epDir, 'map.json');
  const timingTs = path.join(epDir, 'timing.generated.ts');
  const coverJson = path.join(epDir, 'cover.json');
  let activeThemePack: ThemePack | null = null;
  let sbFontTheme: string | undefined;

  const isDeclarative = !fs.existsSync(epTsx) && fs.existsSync(storyboardJson);
  if (!fs.existsSync(epTsx) && !fs.existsSync(storyboardJson)) {
    errors.push(`Missing required file: episodes/${slug}/Episode.tsx (or declarative storyboard.json)`);
  }
  for (const [name, p] of [
    ['audio.json', audioJson],
    ['timing.generated.ts', timingTs],
  ] as const) {
    if (!fs.existsSync(p)) {
      errors.push(`Missing required file: episodes/${slug}/${name}`);
    }
  }

  // ---- 0. Declarative storyboard.json validation (if present) ----
  if (fs.existsSync(storyboardJson)) {
    try {
      const rawSb = readJson<Record<string, unknown>>(storyboardJson);
      const parsedSb = StoryboardSchema.safeParse(rawSb);
      if (!parsedSb.success) {
        errors.push(...formatZodErrors('storyboard.json', parsedSb.error));
      } else {
        if (parsedSb.data.id !== slug) {
          errors.push(`storyboard.json id '${parsedSb.data.id}' does not match slug '${slug}'`);
        }
        const themes = new Set(listThemePacks().map((t) => t.id));
        if (themes.size > 0 && !themes.has(parsedSb.data.theme)) {
          errors.push(`storyboard.json unknown theme '${parsedSb.data.theme}' (available: ${[...themes].join(', ')})`);
        }
        // ThemePack rules are enforced here, not merely declared. Before this check
        // existed `rules` was validated by the schema and then read by nothing, so
        // `forbidCodeDrawnCharacters` was documentation rather than a constraint.
        const pack = parsedSb.data.theme ? tryLoadThemePackById(parsedSb.data.theme) : null;
        activeThemePack = pack;
        sbFontTheme = parsedSb.data.fontTheme ?? pack?.fontTheme;
        if (pack?.rules.forbidCodeDrawnCharacters) {
          for (const [i, shot] of parsedSb.data.shots.entries()) {
            const hay = JSON.stringify(shot).toLowerCase();
            const hit = CODE_DRAWN_CHARACTER_PATTERNS.find((p) => p.re.test(hay));
            if (hit) {
              errors.push(
                `storyboard.json shots[${i}] (${shot.type}) looks like code-drawn character geometry (${hit.label}). ` +
                  `Theme '${pack.id}' sets forbidCodeDrawnCharacters — use a video_sprite / cutout asset instead.`,
              );
            }
          }
        }
        const customShots = parsedSb.data.shots.filter((s): s is Extract<typeof s, { type: 'custom_scene' }> => s.type === 'custom_scene');
        if (customShots.length > 0) {
          if (!fs.existsSync(customScenesTsx)) {
            errors.push(
              `storyboard.json references custom_scene (${customShots.map((s) => s.component).join(', ')}) but episodes/${slug}/CustomScenes.tsx is missing.`,
            );
          } else {
            const customSrc = fs.readFileSync(customScenesTsx, 'utf-8');
            for (const cs of customShots) {
              if (!new RegExp(`export\\s+(?:const|function)\\s+${cs.component}\\b`).test(customSrc)) {
                errors.push(`CustomScenes.tsx does not export component '${cs.component}' referenced by storyboard.json.`);
              }
            }
          }
        }
        if (pack) {
          // `maxDarkCurtainRatio` caps how much of an episode may sit on the dark
          // (night) stage. It was declared in every ThemePack and enforced nowhere.
          const darkShots = parsedSb.data.shots.filter((s) => s.dark).length;
          const ratio = darkShots / parsedSb.data.shots.length;
          if (ratio > pack.rules.maxDarkCurtainRatio) {
            errors.push(
              `storyboard.json has ${darkShots}/${parsedSb.data.shots.length} dark shots (${(ratio * 100).toFixed(0)}%), ` +
                `over theme '${pack.id}' maxDarkCurtainRatio ${(pack.rules.maxDarkCurtainRatio * 100).toFixed(0)}%.`,
            );
          }
        }
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  // ---- 1. audio.json structure & schema ----
  const isScratch = slug.startsWith('_');
  if (fs.existsSync(audioJson)) {
    try {
      const cfg = readJson<Record<string, unknown>>(audioJson);
      for (const k of AUDIO_JSON_KEYS) {
        if (cfg[k] === undefined) errors.push(`audio.json missing required field '${k}'`);
      }
      if (cfg.id !== undefined && cfg.id !== slug) {
        errors.push(`audio.json id '${String(cfg.id)}' does not match episode slug '${slug}' (audio would be written to the wrong directory)`);
      }
      const parsedAudio = buildAudioSchema(isScratch).safeParse(cfg);
      if (!parsedAudio.success) {
        errors.push(...formatZodErrors('audio.json', parsedAudio.error));
      } else {
        if (parsedAudio.data.asr?.file) {
          try {
            resolveInside(epDir, parsedAudio.data.asr.file, 'audio.json asr.file');
          } catch (err) {
            errors.push(err instanceof Error ? err.message : String(err));
          }
        }
        if (parsedAudio.data.tts?.dir) {
          try {
            resolveInside(epDir, parsedAudio.data.tts.dir, 'audio.json tts.dir');
          } catch (err) {
            errors.push(err instanceof Error ? err.message : String(err));
          }
        }
        for (const b of parsedAudio.data.beats) {
          if (b.audioFile) {
            try {
              resolveInside(ROOT, b.audioFile, 'audio.json beat audioFile');
            } catch (err) {
              errors.push(err instanceof Error ? err.message : String(err));
            }
          }
        }
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  // ---- 2. assets.json schema, style-DNA lock & anti-shortcut gates ----
  const isStarterDemo = isDeclarative;
  if (fs.existsSync(assetsJson)) {
    try {
      const rawAm = readJson<Record<string, unknown>>(assetsJson);
      const parsedAm = buildAssetsSchema(isScratch).safeParse(rawAm);
      if (!parsedAm.success) {
        errors.push(...formatZodErrors('assets.json', parsedAm.error));
      } else {
        if (parsedAm.data.id !== slug) {
          errors.push(`assets.json id '${parsedAm.data.id}' does not match episode slug '${slug}'`);
        }
        // Anti-style-drift check: forbid watercolor / crosshatching / 3D unless explicit customStyle: true
        if (!parsedAm.data.customStyle) {
          const preambleOff = detectOffStyleKeywords(parsedAm.data.stylePreamble ?? '');
          if (preambleOff.length > 0) {
            errors.push(
              `assets.json stylePreamble violates Vellum flat 4-color dip-pen Style Bible (found: ${preambleOff.join(', ')}). Use canonical dip-pen flat fills or set "customStyle": true.`,
            );
          }
        }
        let presentStaticCount = 0;
        for (const item of parsedAm.data.assets) {
          const isStaticCore = item.kind === 'cutout' || item.kind === 'scene';
          if (!parsedAm.data.customStyle && isStaticCore && item.prompt) {
            const off = detectOffStyleKeywords(item.prompt);
            if (off.length > 0) {
              errors.push(
                `assets.json prompt for '${item.id}' violates Vellum dip-pen Style Bible (found: ${off.join(', ')}). Keep uniform 4-color flat dip-pen fills.`,
              );
            }
          }
          let dst: string;
          try {
            dst = publicPath(item.target, `assets.json target for '${item.id}'`);
          } catch (err) {
            errors.push(err instanceof Error ? err.message : String(err));
            continue;
          }
          const exists = fs.existsSync(dst);
          if (exists && isStaticCore) presentStaticCount++;
          if (checkMedia && !exists) {
            if (item.optional && !isStaticCore) {
              warnings.push(`Optional I2V upgrade not supplied: ${item.id} (public/${item.target})`);
            } else if (item.optional && isStaticCore && !isScratch && !isStarterDemo) {
              errors.push(
                `Anti-shortcut violation: static core ${item.kind} '${item.id}' is missing and marked optional:true. Generate it via \`pnpm vellum art ${slug}\` (or supply raw_art/) — only video_scene/video_sprite I2V upgrades may be optional.`,
              );
            } else if (!item.optional) {
              errors.push(`Missing required asset: ${item.id} (public/${item.target})`);
            }
          }
        }
        if (checkMedia && !isScratch && !isStarterDemo && presentStaticCount < 3) {
          errors.push(
            `Visual asset density too low (${presentStaticCount} < 3 present static cutout/scene assets). Production episodes must supply >= 3 bespoke cohesive illustrations instead of reusing unrelated shared props.`,
          );
        }
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  } else if (!isScratch && !isStarterDemo) {
    errors.push(`Missing required episodes/${slug}/assets.json — production episodes must declare bespoke dip-pen illustrations.`);
  }

  // ---- 3. map.json (optional, but must be schema-valid, contained & geo-compliant) ----
  if (fs.existsSync(mapJson)) {
    try {
      const rawMp = readJson<Record<string, unknown>>(mapJson);
      const parsedMp = MapConfigSchema.safeParse(rawMp);
      if (!parsedMp.success) {
        errors.push(...formatZodErrors('map.json', parsedMp.error));
      }
      const mp = rawMp as {
        source?: string;
        sourceObject?: string;
        bbox?: { lon0: number; lon1: number; lat0: number; lat1: number };
        coastSmooth?: number;
        coastWidth?: number;
        minIslandArea?: number;
        preserveIslands?: boolean;
        baseFile?: string;
        coastFile?: string;
        zones?: Array<{ name?: string; file?: string; inlandFeather?: number }>;
      };
      const src = String(mp.source ?? 'world-atlas/land-50m.json');
      if (src.toLowerCase().includes('countries') || src.toLowerCase().includes('admin_0')) {
        errors.push(`map.json geo-compliance violation: political border source '${src}' is strictly forbidden.`);
      }
      if (mp.sourceObject && /countries|admin_0|borders/i.test(mp.sourceObject)) {
        errors.push(`map.json geo-compliance violation: political sourceObject '${mp.sourceObject}' is forbidden.`);
      }
      if (mp.source) {
        try {
          resolveInside(ROOT, mp.source, 'map.json source');
        } catch (err) {
          errors.push(err instanceof Error ? err.message : String(err));
        }
      }
      if (mp.bbox) {
        const { lon0, lon1, lat0, lat1 } = mp.bbox;
        const overlapsSensitiveArchipelago = lon1 > 105 && lon0 < 126 && lat0 < 32 && lat1 > 3;
        if (overlapsSensitiveArchipelago) {
          if ((mp.minIslandArea ?? 140) > 0 && mp.preserveIslands !== true) {
            errors.push(
              'map.json geo-compliance violation: bbox overlaps sensitive coastal archipelago waters while minIslandArea > 0. Set `"preserveIslands": true` (or `"minIslandArea": 0`) so islands are never pruned.',
            );
          }
          if (!mp.source || src.includes('world-atlas')) {
            warnings.push(
              'map.json covers East/South China Sea region using default Natural Earth basemap — if publishing on Mainland China platforms, supply an approved custom GeoJSON via `"source"` or use abstract borderless diagrams.',
            );
          }
        }
      }
      const isModeD = Number(mp.coastSmooth ?? 0) > 0.2;
      if (isModeD && mp.coastWidth !== undefined && Number(mp.coastWidth) < 3.0) {
        errors.push(
          `map.json Mode D storybook map has weak coastWidth=${mp.coastWidth} < 3.0 — use 3.8–5.0px crisp espresso ink outlines.`,
        );
      }
      for (const z of mp.zones ?? []) {
        const feather = Number(z.inlandFeather ?? 22);
        if (feather < 1.5) {
          warnings.push(
            `map.json zone '${z.name ?? 'unnamed'}' has inlandFeather=${feather} < 1.5 — keep organic feathered edges so linguistic regions never resemble modern political borders.`,
          );
        }
        if (isModeD && feather > 8.0) {
          errors.push(
            `map.json Mode D zone '${z.name ?? 'unnamed'}' has blurry inlandFeather=${feather} > 8.0 — use crisp 1.8–4.0px cohesive washes (never muddy ink clouds).`,
          );
        } else if (!isModeD && feather > 22.0) {
          errors.push(
            `map.json zone '${z.name ?? 'unnamed'}' has excessive inlandFeather=${feather} > 22.0 — keep regional washes legible.`,
          );
        }
      }
      const files = [mp.baseFile, mp.coastFile, ...(mp.zones ?? []).map((z) => z.file)];
      for (const f of files) {
        if (typeof f !== 'string') continue;
        try {
          publicPath(f, 'map.json output file');
        } catch (err) {
          errors.push(err instanceof Error ? err.message : String(err));
        }
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  } else {
    warnings.push('No map.json found — borderless map plates will not be compiled for this episode.');
  }

  // ---- 4. timing: subtitle budgets, dead air, fps/frames consistency ----
  let parsedTiming: TimingShape | null = null;
  if (fs.existsSync(timingTs)) {
    const timing = parseTimingFile(timingTs, errors);
    parsedTiming = timing;

    if (timing.fps !== undefined && timing.fps !== 60) {
      warnings.push(`timing.generated.ts FPS=${timing.fps}; the motion kit's frame offsets assume 60fps.`);
    }
    if (timing.totalSeconds !== undefined && timing.totalSeconds <= 0) {
      errors.push(
        `timing.generated.ts TOTAL_SECONDS=${timing.totalSeconds} (placeholder timeline — run \`pnpm vellum audio ${slug}\` first)`,
      );
    }
    if (timing.totalFrames !== undefined && timing.totalFrames <= 1) {
      errors.push(
        `timing.generated.ts TOTAL_FRAMES=${timing.totalFrames} (placeholder timeline — run \`pnpm vellum audio ${slug}\` first)`,
      );
    }
    if (timing.fps !== undefined && timing.totalFrames !== undefined && timing.totalSeconds !== undefined && timing.totalSeconds > 0) {
      const expected = roundFrame(timing.totalSeconds, timing.fps);
      if (Math.abs(expected - timing.totalFrames) > 2) {
        errors.push(
          `timing.generated.ts TOTAL_FRAMES=${timing.totalFrames} but TOTAL_SECONDS×FPS=${expected} (timeline will drift)`,
        );
      }
    }

    for (const [idx, c] of (timing.subtitles ?? []).entries()) {
      const enWords = String(c.en ?? '').trim().split(/\s+/).filter(Boolean).length;
      const zhChars = String(c.zh ?? '').replace(/\s+/g, '').length;
      if (enWords > 10) errors.push(`subtitles[${idx}] EN too long (${enWords} > 10 words): ${JSON.stringify(c.en)}`);
      if (zhChars > 22) errors.push(`subtitles[${idx}] ZH too long (${zhChars} > 22 chars): ${JSON.stringify(c.zh)}`);
      if (!(Number(c.inSec) < Number(c.outSec))) {
        errors.push(`subtitles[${idx}] has inSec=${c.inSec} >= outSec=${c.outSec}`);
      }
      if (idx > 0) {
        const prev = timing.subtitles![idx - 1];
        const gap = Number(c.inSec) - Number(prev.outSec);
        if (gap < -1e-6) {
          errors.push(`subtitles[${idx - 1}]..[${idx}] overlap by ${(-gap).toFixed(2)}s`);
        } else if (gap > 0.05) {
          warnings.push(`subtitles[${idx}] starts ${gap.toFixed(2)}s after the previous cue ends (subtitle will blink out)`);
        }
      }
    }

    const beats = timing.beats ?? [];
    if (!isScratch && !isStarterDemo) {
      if (beats.length < 8) {
        errors.push(
          `Narrative depth too shallow (${beats.length} < 8 beats). Production episodes should run 8–18 beats (~25–58s) with hook, evolution, and callback.`,
        );
      }
      if (timing.totalSeconds !== undefined && timing.totalSeconds > 0 && timing.totalSeconds < 20) {
        errors.push(
          `Episode duration too short (${timing.totalSeconds.toFixed(1)}s < 38s). Avoid rushed stubs; give narrative beats proper pacing and breathing room.`,
        );
      }
    }
    for (const b of beats) {
      if (!BEAT_ID_RE.test(String(b.id ?? ''))) {
        errors.push(`timing.generated.ts beat id '${String(b.id)}' violates ^[a-z0-9][a-z0-9_]{0,39}$`);
      }
    }
    for (let i = 1; i < beats.length; i++) {
      const gap = Number(beats[i].start) - Number(beats[i - 1].end);
      if (gap > 1.35) {
        errors.push(`Dead air gap ${gap.toFixed(2)}s > 1.35s before beat '${beats[i].id}'`);
      }
    }

    if (checkMedia && timing.audioFile) {
      const audioPath = publicPath(timing.audioFile, 'timing.generated.ts AUDIO_FILE');
      if (!fs.existsSync(audioPath)) {
        errors.push(`AUDIO_FILE points at a missing file: public/${timing.audioFile}`);
      }
    }
  }

  // ---- 5. Geo-compliance + anti-raw-SVG concrete illustration heuristic + layout lint ----
  const tsxSources = [
    ...(fs.existsSync(epTsx) ? [{ name: 'Episode.tsx', file: epTsx, isEntry: true }] : []),
    ...(fs.existsSync(customScenesTsx) ? [{ name: 'CustomScenes.tsx', file: customScenesTsx, isEntry: false }] : []),
  ];
  let epStageFontTheme: string | undefined;
  for (const srcInfo of tsxSources) {
    const code = fs.readFileSync(srcInfo.file, 'utf-8');
    if (code.includes('world-atlas/countries')) {
      errors.push(`Geo-compliance violation in ${srcInfo.name}: political borders (\`world-atlas/countries-*\`) are strictly forbidden.`);
    }
    if (srcInfo.isEntry && !isScratch && !/<EditorialStage\b/.test(code)) {
      errors.push(`${srcInfo.name} must wrap the composition in <EditorialStage> so fonts, grain, subtitles & margins stay consistent.`);
    }
    if (srcInfo.isEntry) {
      const stageOpen = code.match(/<EditorialStage\b[\s\S]*?>/);
      const ftMatch = stageOpen?.[0].match(/\bfontTheme\s*=\s*["']([a-zA-Z0-9_-]+)["']/);
      epStageFontTheme = ftMatch?.[1];
    }

    // Every staticFile() target must be declared in assets.json / map.json.
    const declared = new Set<string>();
    try {
      if (fs.existsSync(assetsJson)) {
        for (const a of readJson<{ assets?: Array<{ target: string }> }>(assetsJson).assets ?? []) {
          declared.add(a.target);
        }
      }
      if (fs.existsSync(mapJson)) {
        const mp = readJson<Record<string, unknown>>(mapJson);
        for (const f of [mp.baseFile, mp.coastFile]) if (typeof f === 'string') declared.add(f);
        for (const z of (mp.zones as Array<{ file?: string }> | undefined) ?? []) {
          if (typeof z.file === 'string') declared.add(z.file);
        }
      }
    } catch {
      /* already reported above */
    }
    for (const m of code.matchAll(/staticFile\(\s*['"]([^'"]+)['"]/g)) {
      if (m[1].startsWith('shared/')) continue;
      if (!declared.has(m[1])) {
        warnings.push(`${srcInfo.name} references public/${m[1]} via staticFile() but it is not declared in assets.json/map.json`);
      }
    }

    // Static check: warn if any literal atWord(WORDS, '...') target is missing from WORDS
    if (parsedTiming?.words && parsedTiming.words.length > 0) {
      const normWords = parsedTiming.words.map((w) => normalizeWord(w.w)).filter(Boolean);
      for (const m of code.matchAll(/atWord\(\s*WORDS\s*,\s*['"]([^'"]+)['"]/g)) {
        const needle = normalizeWord(m[1]);
        if (!needle) continue;
        const hit =
          normWords.some((w) => w === needle) || (needle.length >= 4 && normWords.some((w) => w.startsWith(needle)));
        if (!hit) {
          warnings.push(
            `${srcInfo.name} calls atWord(WORDS, ${JSON.stringify(m[1])}) but no matching token was found in WORDS (using fallbackFrame)`,
          );
        }
      }
    }

    // Strip <defs>/<mask>/<clipPath> helper geometry before checking inline SVGs
    const visibleMarkup = code.replace(/<(defs|mask|clipPath)\b[\s\S]*?<\/\1>/g, '');
    const svgRegex = /<svg\b[\s\S]*?<\/svg>/g;
    let mSvg: RegExpExecArray | null;
    while ((mSvg = svgRegex.exec(visibleMarkup)) !== null) {
      const block = mSvg[0];
      if (block.includes('TrimPath')) continue;
      const geomShapes = (block.match(/<(?:ellipse|rect)\b/g) ?? []).length;
      const shapePrims = geomShapes + (block.match(/<circle\b/g) ?? []).length;
      if (shapePrims >= 4 && ANATOMY_SVG_RE.test(block)) {
        errors.push(
          `${srcInfo.name} violates forbidCodeDrawnCharacters: inline <svg> appears to draw character/limb anatomy with geometric shapes. Use a matted video_sprite / cutout instead.`,
        );
        break;
      }
      const prims = (block.match(/<(?:path|circle|ellipse|polygon|rect)\b/g) ?? []).length;
      if (prims > 14) {
        warnings.push(
          `${srcInfo.name} contains an <svg> with ${prims} raw shape primitives — verify it is abstract/particles and NOT a hand-coded concrete figure/prop.`,
        );
      }
    }

    try {
      for (const hit of findLayoutCollisions(code)) {
        warnings.push(
          `Layout (${srcInfo.name}): type boxes at lines ${hit.a.line} and ${hit.b.line} overlap by ${hit.overlapY.toFixed(0)}px ` +
            `(vertical bands ${hit.a.top}–${hit.a.bottom.toFixed(0)} and ${hit.b.top}–${hit.b.bottom.toFixed(0)}). ` +
            `Check for a rule, caption or eyebrow sitting on the text.`,
        );
      }
    } catch {
      /* parse hiccup must not fail audit */
    }
  }

  // ---- 7. cover.json ----
  if (fs.existsSync(coverJson)) {
    try {
      const cov = readJson<Record<string, unknown>>(coverJson);
      const parsedCov = CoverConfigSchema.safeParse(cov);
      if (!parsedCov.success) {
        errors.push(...formatZodErrors('cover.json', parsedCov.error));
      } else {
        const expectedFontTheme = epStageFontTheme ?? sbFontTheme;
        if (parsedCov.data.fontTheme && expectedFontTheme && parsedCov.data.fontTheme !== expectedFontTheme) {
          warnings.push(
            `fontTheme mismatch: video uses '${expectedFontTheme}', while cover.json uses '${parsedCov.data.fontTheme}'.`,
          );
        }
      }
      const covRec = cov as Record<string, string | undefined>;
      for (const imgK of ['heroImage', 'companionImage', 'backdropImage', 'backdropOverlay']) {
        const rel = covRec[imgK];
        if (!rel) continue;
        let p: string;
        try {
          p = publicPath(rel, `cover.json ${imgK}`);
        } catch (err) {
          errors.push(err instanceof Error ? err.message : String(err));
          continue;
        }
        if (checkMedia && !fs.existsSync(p)) errors.push(`cover.json ${imgK} missing on disk: public/${rel}`);
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  } else {
    warnings.push('No cover.json found — 4:3 and 3:4 editorial covers will not be generated until cover.json is added.');
  }

  // ---- 8. Rendered video pixel & motion-energy gate (when preview/master exists) ----
  const previewMp4 = path.join(ROOT, 'outputs', slug, 'preview', `${slug}_preview_540p30.mp4`);
  const masterMp4 = path.join(ROOT, 'outputs', slug, 'master', `${slug}_2k_60fps.mp4`);
  const videoToCheck = fs.existsSync(previewMp4) ? previewMp4 : fs.existsSync(masterMp4) ? masterMp4 : null;
  let videoQc: VideoMotionQc | undefined;
  if (checkMedia && videoToCheck) {
    const motion = measureMotionEnergy(videoToCheck);
    if (motion) {
      videoQc = motion;
      const { mean, staticRatio, frames, blackFrames, blownFrames, darkRatio, maxStaticSec, hardCuts } = motion;
      if (blackFrames >= 2 || blackFrames / Math.max(1, frames) > 0.05) {
        errors.push(`Video QC: detected ${blackFrames}/${frames} black frames in ${path.relative(ROOT, videoToCheck)}.`);
      }
      if (blownFrames / Math.max(1, frames) > 0.25) {
        errors.push(`Video QC: detected ${blownFrames}/${frames} blank overexposed frames in ${path.relative(ROOT, videoToCheck)}.`);
      }
      if (hardCuts > 5) {
        warnings.push(
          `Video QC: detected ${hardCuts} hard-cut jumps (> 5); prefer GlyphIris / brickWipe / inkWipe / dissolve transitions.`,
        );
      }
      const darkErrLimit = activeThemePack ? Math.max(0.5, activeThemePack.rules.maxDarkCurtainRatio + 0.25) : 0.5;
      const darkWarnLimit = activeThemePack ? activeThemePack.rules.maxDarkCurtainRatio + 0.1 : 0.35;
      if (darkRatio > darkErrLimit) {
        errors.push(
          `Video QC: dark-frame ratio ${(darkRatio * 100).toFixed(1)}% exceeds ${(darkErrLimit * 100).toFixed(0)}% ceiling.`,
        );
      } else if (darkRatio > darkWarnLimit) {
        warnings.push(
          `Video QC: dark-frame ratio ${(darkRatio * 100).toFixed(1)}% exceeds ${(darkWarnLimit * 100).toFixed(0)}% soft guideline.`,
        );
      }
      const staticLimit = isScratch || isStarterDemo ? 0.5 : 0.35;
      if (frames >= 20 && (mean < 0.15 || maxStaticSec >= 8.0)) {
        errors.push(
          `Video QC: rendered video appears frozen (mean Δ=${mean.toFixed(2)}, maxStatic=${maxStaticSec.toFixed(1)}s).`,
        );
      } else if (frames >= 20 && staticRatio > staticLimit) {
        warnings.push(
          `Motion: ${(staticRatio * 100).toFixed(0)}% of sampled frames are near-static ` +
            `(mean Δ=${mean.toFixed(2)}). Above ${(staticLimit * 100).toFixed(0)}% reads as a slide deck — ` +
            `give shots a camera move or stagger their type.`,
        );
      }
    }
  }

  // ---- 9. TypeScript typecheck ----
  if (!skipTsc) {
    const proc = spawnSync(pnpmBin(), ['typecheck'], { cwd: ROOT, encoding: 'utf-8', env: scrubbedEnv() });
    if (proc.status !== 0) {
      errors.push(`TypeScript typecheck failed:\n${((proc.stdout || '') + (proc.stderr || '')).trim()}`);
    }
  }

  return { ok: errors.length === 0, slug, errors, warnings, ...(videoQc ? { videoQc } : {}) };
}
