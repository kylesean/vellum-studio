#!/usr/bin/env node
/**
 * Vellum Studio — Unified Deterministic TypeScript CLI (`pnpm vellum <cmd>`)
 *
 * Pure TypeScript handles: doctor, list, init, registry, audit, covers, preview,
 * 2-tier adaptive visual QC (`inspect`), broadcast loudness verification, and master.
 *
 * Isolated Python compilers (`engine/python/`) are invoked strictly for heavy DSP/CV tasks:
 *   - `build_audio.py`    (faster-whisper 60fps word timestamps + 8-sound core foley synthesis)
 *   - `build_map.py`      (scipy borderless Mode A/C/D storybook map smoothing & inland feathering)
 *   - `process_assets.py` (scipy flood-fill RGBA cutouts + per-frame VP9 alpha WebM sprite matting)
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type VideoProviderName, animateEpisodeAssets } from '../engine/cli/animate';
import { type ImageProviderName, generateEpisodeArt } from '../engine/cli/art';
import { type AudioConfig, canRunAudioInPureTS, compileAudioTS } from '../engine/cli/audio';
import { auditEpisode, measureMotionEnergy } from '../engine/cli/audit';
import { BROADCAST, loudnormFilter, twoPassLoudnormFilter, verifyBroadcastFile } from '../engine/cli/broadcast';
import { assertVideoSource, buildBeatOverview, buildMotionStrip } from '../engine/cli/inspect';
import {
  ROOT,
  assertCrop,
  episodePath,
  outputPath,
  parseFiniteNumber,
  pascalCase,
  pnpmBin,
  publicPath,
  readJson,
  safeSlug,
  scrubbedEnv,
} from '../engine/cli/paths';
import { syncRegistry } from '../engine/cli/registry';
import {
  AssetsConfigSchema,
  AudioConfigSchema,
  CoverConfigSchema,
  MapConfigSchema,
  StoryboardSchema,
  validateConfigStrict,
} from '../engine/cli/schemas';
import { listThemePacks, loadThemePackById } from '../engine/cli/themes';
import { parseTimingFile } from '../engine/cli/timing';

const PY_DIR = path.join(ROOT, 'engine/python');

function pythonBin(): string {
  const venvPy =
    process.platform === 'win32'
      ? path.join(ROOT, '.venv/Scripts/python.exe')
      : path.join(ROOT, '.venv/bin/python');
  if (fs.existsSync(venvPy)) return venvPy;
  return process.platform === 'win32' ? 'python' : 'python3';
}

function cjkFontOk(): boolean {
  if (process.platform === 'linux') {
    const res = spawnSync('fc-match', ['Noto Serif CJK SC'], { encoding: 'utf-8' });
    if (res.status === 0 && /noto serif cjk|source han serif|songti/i.test(res.stdout || '')) return true;
    const res2 = spawnSync('fc-match', ['Source Han Serif SC'], { encoding: 'utf-8' });
    return res2.status === 0 && /noto serif cjk|source han serif|songti/i.test(res2.stdout || '');
  }
  // macOS and Windows ship standard serif CJK fallback fonts out of the box
  return true;
}

function cmdExists(bin: string): boolean {
  const pathEnv = process.env.PATH || '';
  const exts = process.platform === 'win32' ? (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';') : [''];
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const cand = path.join(dir, bin + ext);
      try {
        fs.accessSync(cand, fs.constants.X_OK);
        return true;
      } catch {
        // continue
      }
    }
  }
  return false;
}

function pyModOk(mod: string): boolean {
  const res = spawnSync(pythonBin(), ['-c', `import ${mod}`], { stdio: 'ignore' });
  return res.status === 0;
}

function runChecked(bin: string, args: string[], cwd = ROOT, env: NodeJS.ProcessEnv = process.env): void {
  const res = spawnSync(bin, args, { cwd, stdio: 'inherit', env });
  // spawnSync reports "binary not found" as status===null with `error` set.
  if (res.error) {
    throw new Error(`Cannot run ${bin}: ${res.error.message}`);
  }
  if (res.status !== 0) {
    const how = res.signal ? `signal ${res.signal}` : `exit ${res.status}`;
    throw new Error(`Command failed (${how}): ${bin} ${args.join(' ')}`);
  }
}

function hasFlag(args: string[], flag: string): boolean {
  return args.includes(flag);
}

const VALUE_FLAGS = new Set(['--title', '--theme', '--start', '--end', '--fps', '--crop', '--source', '--provider', '--only']);

const ALLOWED_FLAGS_BY_CMD: Record<string, ReadonlySet<string>> = {
  doctor: new Set(['--json']),
  list: new Set(['--json']),
  themes: new Set(['--json']),
  init: new Set(['--title', '--theme']),
  eject: new Set(['--force']),
  art: new Set(['--provider', '--only', '--force', '--dry-run', '--json']),
  animate: new Set(['--provider', '--only', '--force', '--dry-run', '--json']),
  assets: new Set(['--force']),
  map: new Set([]),
  audio: new Set(['--force']),
  audit: new Set(['--skip-tsc', '--json']),
  covers: new Set([]),
  preview: new Set([]),
  inspect: new Set(['--overview', '--start', '--end', '--fps', '--crop', '--source']),
  master: new Set(['--skip-audit', '--skip-preview-check', '--2k']),
};

function assertKnownFlags(cmd: string, args: string[]): void {
  const allowed = ALLOWED_FLAGS_BY_CMD[cmd];
  if (!allowed) return;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a.startsWith('-')) continue;
    const eqIdx = a.indexOf('=');
    const flagName = eqIdx >= 0 ? a.slice(0, eqIdx) : a;
    if (!allowed.has(flagName)) {
      const hint = allowed.size ? ` (allowed: ${[...allowed].join(', ')})` : ' (takes no flags)';
      throw new Error(`Unknown flag '${flagName}' for command '${cmd}'${hint}`);
    }
    if (eqIdx < 0 && VALUE_FLAGS.has(flagName)) {
      if (i + 1 >= args.length) throw new Error(`Missing value for flag '${flagName}'`);
      i++;
    }
  }
}

function getOpt(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx >= 0 && idx + 1 < args.length && !VALUE_FLAGS.has(args[idx + 1])) return args[idx + 1];
  const prefix = `${flag}=`;
  const eq = args.find((a) => a.startsWith(prefix));
  return eq ? eq.slice(prefix.length) : undefined;
}

function positional(args: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (VALUE_FLAGS.has(a)) {
      i++;
      continue;
    }
    if (a.startsWith('-')) continue;
    out.push(a);
  }
  return out;
}

function cmdDoctor(args: string[]): number {
  const checks: Record<string, boolean> = {
    node: cmdExists('node'),
    pnpm: cmdExists('pnpm'),
    ffmpeg: cmdExists('ffmpeg'),
    ffprobe: cmdExists('ffprobe'),
    venv_python: fs.existsSync(
      process.platform === 'win32'
        ? path.join(ROOT, '.venv/Scripts/python.exe')
        : path.join(ROOT, '.venv/bin/python'),
    ),
    python_edge_tts: pyModOk('edge_tts'),
    python_faster_whisper: pyModOk('faster_whisper'),
    python_pillow: pyModOk('PIL'),
    python_scipy: pyModOk('scipy'),
    python_numpy: pyModOk('numpy'),
    font_garamond: fs.existsSync(path.join(ROOT, 'public/fonts/EBGaramond-BoldItalic.woff2')),
    font_cjk_serif: cjkFontOk(),
    paper_grain: fs.existsSync(path.join(ROOT, 'public/textures/paper_grain_512.png')),
    world_atlas_land50m: fs.existsSync(path.join(ROOT, 'node_modules/world-atlas/land-50m.json')),
    mcp_sdk: fs.existsSync(path.join(ROOT, 'node_modules/@modelcontextprotocol/sdk/package.json')),
  };
  const ok = Object.values(checks).every(Boolean);
  if (hasFlag(args, '--json')) {
    console.log(JSON.stringify({ ok, root: ROOT, checks }, null, 2));
  } else {
    console.log('=== Vellum Studio Environment Doctor ===');
    for (const [k, v] of Object.entries(checks)) {
      console.log(`  [${v ? 'OK  ' : 'MISS'}] ${k}`);
    }
    if (!checks.font_cjk_serif) {
      console.log('  [HINT] Install CJK serif font for deterministic ZH subtitles/covers (e.g. `sudo apt-get install -y fonts-noto-cjk`).');
    }
    console.log(`Overall: ${ok ? 'READY' : 'NEEDS ATTENTION'}`);
  }
  // doctor is a health report: emit the payload and succeed even when a check
  // fails, so `doctor --json` always yields machine-readable detail.
  if (hasFlag(args, '--json')) return 0;
  return ok ? 0 : 1;
}

function cmdList(args: string[]): number {
  const epRoot = path.join(ROOT, 'episodes');
  const items: Array<Record<string, unknown>> = [];

  if (fs.existsSync(epRoot) && fs.statSync(epRoot).isDirectory()) {
    for (const slug of fs.readdirSync(epRoot).sort()) {
      if (slug.startsWith('.') || slug.startsWith('_')) continue;
      const d = path.join(epRoot, slug);
      if (!fs.statSync(d).isDirectory()) continue;

      const outRoot = path.join(ROOT, 'outputs', slug);
      const previewPath = path.join(outRoot, 'preview', `${slug}_preview_540p30.mp4`);
      const master1080 = path.join(outRoot, 'master', `${slug}_1080p_60fps.mp4`);
      const master2k = path.join(outRoot, 'master', `${slug}_2k_60fps.mp4`);
      const masterPath = fs.existsSync(master1080) ? master1080 : master2k;
      const covers = (['4x3', '3x4'] as const)
        .filter((a) => fs.existsSync(path.join(outRoot, 'master', `cover_${a}.jpg`)))
        .map((a) => `outputs/${slug}/master/cover_${a}.jpg`);

      items.push({
        slug,
        compositionId: `Vellum-${pascalCase(slug)}-9x16`,
        hasEpisodeTsx: fs.existsSync(path.join(d, 'Episode.tsx')),
        hasStoryboard: fs.existsSync(path.join(d, 'storyboard.json')),
        hasTiming: fs.existsSync(path.join(d, 'timing.generated.ts')),
        hasAssets: fs.existsSync(path.join(d, 'assets.json')),
        hasMap: fs.existsSync(path.join(d, 'map.json')),
        hasCover: fs.existsSync(path.join(d, 'cover.json')),
        preview: fs.existsSync(previewPath) ? path.relative(ROOT, previewPath) : null,
        master: fs.existsSync(masterPath) ? path.relative(ROOT, masterPath) : null,
        covers,
      });
    }
  }

  const sharedDir = path.join(ROOT, 'public/shared/props');
  const shared = fs.existsSync(sharedDir)
    ? fs.readdirSync(sharedDir).filter((f) => f.endsWith('.png')).sort()
    : [];

  if (hasFlag(args, '--json')) {
    console.log(JSON.stringify({ episodes: items, sharedProps: shared }, null, 2));
  } else {
    console.log(`=== Vellum Studio Episodes (${items.length}) ===`);
    for (const it of items) {
      const pMark = it.preview ? 'PREVIEW' : 'no-prev';
      const mMark = it.master ? '2K60-MASTER' : 'no-master';
      const covers = it.covers as string[];
      const cMark = covers.length ? `COVERS(${covers.length}/2)` : 'no-covers';
      console.log(
        `  - ${String(it.slug).padEnd(16)} | ${pMark.padEnd(8)} | ${mMark.padEnd(11)} | ${cMark}`,
      );
    }
    console.log(`Shared props (${shared.length}): ${shared.join(', ')}`);
  }
  return 0;
}

function cmdThemes(args: string[]): number {
  const packs = listThemePacks();
  if (hasFlag(args, '--json')) {
    console.log(JSON.stringify({ themes: packs }, null, 2));
  } else {
    console.log(`=== Vellum Studio ThemePacks (${packs.length}) ===`);
    for (const p of packs) {
      console.log(
        `  - ${p.id.padEnd(18)} | ${p.name.padEnd(20)} | map=${p.mapPreset.padEnd(14)} | sub=${p.subtitleLayout.padEnd(14)} | ${p.description}`,
      );
    }
  }
  return 0;
}

function cmdEject(args: string[]): number {
  const [rawSlug] = positional(args);
  if (!rawSlug) throw new Error('Usage: pnpm vellum eject <slug> [--force]');
  const slug = safeSlug(rawSlug);
  const epDir = episodePath(slug);
  const sbPath = path.join(epDir, 'storyboard.json');
  if (!fs.existsSync(sbPath)) {
    throw new Error(`Cannot eject '${slug}': missing ${path.relative(ROOT, sbPath)}`);
  }
  validateConfigStrict(StoryboardSchema, readJson<unknown>(sbPath), 'storyboard.json');

  const epTsxPath = path.join(epDir, 'Episode.tsx');
  if (fs.existsSync(epTsxPath) && !hasFlag(args, '--force')) {
    throw new Error(
      `Refusing to overwrite existing ${path.relative(ROOT, epTsxPath)} (pass --force to replace it)`,
    );
  }

  const hasAssets = fs.existsSync(path.join(epDir, 'assets.generated.ts'));
  const assetsImport = hasAssets ? `import { ASSETS } from './assets.generated';\n` : '';
  const assetsProp = hasAssets ? ' assets={ASSETS}' : '';

  fs.writeFileSync(
    epTsxPath,
    `/**
 * Ejected from \`episodes/${slug}/storyboard.json\` via \`pnpm vellum eject ${slug}\`.
 * You can now customize layout, add custom Remotion layers, or swap primitives freely.
 */
import React from 'react';
import { StoryboardRenderer, type StoryboardSpec } from '../../engine/src/StoryboardRenderer';
import storyboardJson from './storyboard.json';
${assetsImport}import { AUDIO_FILE, BEATS, FPS, SUBTITLES } from './timing.generated';

const STORYBOARD = storyboardJson as unknown as StoryboardSpec;

export const Episode: React.FC = () => (
  <StoryboardRenderer
    storyboard={STORYBOARD}
    audioFile={AUDIO_FILE}
    beats={BEATS}
    subtitles={SUBTITLES}
    fps={FPS}${assetsProp}
  />
);
`,
    'utf-8',
  );

  syncRegistry();
  console.log(`[vellum] ejected episodes/${slug}/storyboard.json -> episodes/${slug}/Episode.tsx`);
  return 0;
}

/**
 * Scaffold an episode. Writes a placeholder `timing.generated.ts` when it is
 * absent so `pnpm typecheck` succeeds immediately after `init` (the real file is
 * overwritten by `pnpm vellum audio`).
 *
 * Pass `--theme <id>` to scaffold a zero-TSX declarative `storyboard.json` episode.
 */
function cmdInit(args: string[]): number {
  const [rawSlug] = positional(args);
  if (!rawSlug) throw new Error('Usage: pnpm vellum init <slug> [--title "Title"] [--theme <id>]');
  const slug = safeSlug(rawSlug);
  const title = getOpt(args, '--title') || slug.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const themeId = getOpt(args, '--theme');
  if (themeId) {
    const pack = loadThemePackById(themeId);
    if (!pack) {
      const available = listThemePacks()
        .map((p) => p.id)
        .join(', ');
      throw new Error(`Unknown theme '${themeId}' (available: ${available})`);
    }
  }

  const epDir = episodePath(slug);
  fs.mkdirSync(path.join(epDir, 'raw_art'), { recursive: true });
  fs.closeSync(fs.openSync(path.join(epDir, 'raw_art', '.gitkeep'), 'a'));
  for (const sub of ['preview', 'review', 'master']) {
    fs.mkdirSync(outputPath(slug, sub), { recursive: true });
  }

  const audioPath = path.join(epDir, 'audio.json');
  if (!fs.existsSync(audioPath)) {
    fs.writeFileSync(
      audioPath,
      JSON.stringify(
        {
          id: slug,
          fps: 60,
          voice: 'en-US-AndrewNeural',
          voiceRate: '-6%',
          tailSec: 1.6,
          beats: [
            { id: 'b01_hook', pauseBefore: 0.14, en: `Where does the word ${slug} come from?`, zh: `“${title}”这个词究竟从何而来？` },
            { id: 'b02_close', pauseBefore: 0.42, en: 'Every word carries a hidden story.', zh: '每个词背后，都藏着一段隐秘历史。' },
          ],
          sfx: [{ beatId: 'b02_close', anchor: 'end', offsetSec: 0.14, kind: 'chime', gain: 0.95 }],
        },
        null,
        2,
      ) + '\n',
      'utf-8',
    );
  }

  const assetsPath = path.join(epDir, 'assets.json');
  if (!fs.existsSync(assetsPath)) {
    const assetsInit: Record<string, unknown> = { id: slug, assets: [] };
    if (themeId) assetsInit.theme = themeId;
    fs.writeFileSync(assetsPath, JSON.stringify(assetsInit, null, 2) + '\n', 'utf-8');
  }

  if (themeId) {
    const sbPath = path.join(epDir, 'storyboard.json');
    if (!fs.existsSync(sbPath)) {
      fs.writeFileSync(
        sbPath,
        JSON.stringify(
          {
            id: slug,
            theme: themeId,
            shots: [
              {
                beats: ['b01_hook'],
                type: 'title_hook',
                eyebrow: 'WORD ORIGINS',
                heroWord: title,
                topCaption: 'A hidden history in plain sight',
                underline: true,
              },
              {
                beats: ['b02_close'],
                type: 'closing_callback',
                eyebrow: 'TAKEAWAY',
                heroWord: title,
                tagline: 'Every word carries a hidden story.',
                underline: true,
              },
            ],
          },
          null,
          2,
        ) + '\n',
        'utf-8',
      );
    }
  } else {
    const epTsx = path.join(epDir, 'Episode.tsx');
    if (!fs.existsSync(epTsx)) {
      fs.writeFileSync(
        epTsx,
        `import React from 'react';
import { useCurrentFrame } from 'remotion';
import { EditorialHeader, EditorialStage } from '../../engine/src/kit';
import { AUDIO_FILE, FPS, SUBTITLES } from './timing.generated';

export const Episode: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <EditorialStage bg="paperLight" audio={AUDIO_FILE} subtitles={SUBTITLES} fps={FPS}>
      <EditorialHeader eyebrow="WORD ORIGINS" lead={${JSON.stringify(title)}} f={f} leadIn={0} />
    </EditorialStage>
  );
};
`,
        'utf-8',
      );
    }
  }

  // Placeholder timeline so the freshly scaffolded episode typechecks before
  // `pnpm vellum audio` replaces it with real Whisper timings.
  const timingPath = path.join(epDir, 'timing.generated.ts');
  if (!fs.existsSync(timingPath)) {
    fs.writeFileSync(
      timingPath,
      `/* PLACEHOLDER generated by \`pnpm vellum init\` — overwritten by \`pnpm vellum audio ${slug}\`. */
import type { WordTimestamp } from '../../engine/src/motion';
import type { DualSubtitleCue } from '../../engine/src/kit';

export const FPS = 60 as const;
export const TOTAL_SECONDS = 0 as const;
export const TOTAL_FRAMES = 1 as const;
export const AUDIO_FILE = "episodes/${slug}/audio/soundtrack.mp3" as const;

export const BEATS = [] as const;
export const WORDS: readonly WordTimestamp[] = [];
export const SUBTITLES: readonly DualSubtitleCue[] = [];
`,
      'utf-8',
    );
  }

  const reg = syncRegistry();
  console.log(`[vellum] initialized episodes/${slug}/`);
  for (const s of reg.skipped) {
    if (s.slug === slug) console.log(`[vellum] NOTE: ${s.slug} — ${s.reason}`);
  }
  return 0;
}

function validateConfigBeforeCompile(slug: string, configName: string, cfgPath: string): void {
  const raw = readJson<unknown>(cfgPath);
  if (configName === 'audio.json') {
    const parsed = validateConfigStrict(AudioConfigSchema, raw, 'audio.json');
    if (parsed.id !== slug) throw new Error(`audio.json id '${parsed.id}' does not match slug '${slug}'`);
  } else if (configName === 'assets.json') {
    const parsed = validateConfigStrict(AssetsConfigSchema, raw, 'assets.json');
    if (parsed.id !== slug) throw new Error(`assets.json id '${parsed.id}' does not match slug '${slug}'`);
  } else if (configName === 'map.json') {
    validateConfigStrict(MapConfigSchema, raw, 'map.json');
  } else if (configName === 'storyboard.json') {
    const parsed = validateConfigStrict(StoryboardSchema, raw, 'storyboard.json');
    if (parsed.id !== slug) throw new Error(`storyboard.json id '${parsed.id}' does not match slug '${slug}'`);
  }
}

function cmdPythonCompiler(script: string, configName: string, args: string[], afterSync = false): number {
  const [rawSlug] = positional(args);
  if (!rawSlug) throw new Error(`Missing episode slug for ${script}`);
  const slug = safeSlug(rawSlug);
  const cfg = episodePath(slug, configName);
  if (!fs.existsSync(cfg)) throw new Error(`Missing ${path.relative(ROOT, cfg)}`);
  validateConfigBeforeCompile(slug, configName, cfg);
  const pyArgs = [path.join(PY_DIR, script), '--config', cfg];
  if (hasFlag(args, '--force')) pyArgs.push('--force');
  const res = spawnSync(pythonBin(), pyArgs, { cwd: ROOT, stdio: 'inherit' });
  if (res.error) throw new Error(`Cannot run Python: ${res.error.message}`);
  const rc = res.status ?? 1;
  if (rc === 0 && afterSync) {
    const reg = syncRegistry();
    for (const s of reg.skipped) console.log(`[vellum] NOTE: ${s.slug} — ${s.reason}`);
  }
  return rc;
}

function cmdAudit(args: string[]): number {
  const [rawSlug] = positional(args);
  if (!rawSlug) throw new Error('Usage: pnpm vellum audit <slug> [--skip-tsc] [--json]');
  const slug = safeSlug(rawSlug);
  syncRegistry();
  const res = auditEpisode(slug, { skipTsc: hasFlag(args, '--skip-tsc') });
  if (hasFlag(args, '--json')) {
    console.log(JSON.stringify(res, null, 2));
  } else {
    const status = res.ok ? 'PASS' : 'FAIL';
    console.log(`[vellum-audit] ${slug}: ${status} (${res.errors.length} errors, ${res.warnings.length} warnings)`);
    if (res.videoQc) {
      const q = res.videoQc;
      console.log(
        `  [QC   ] frames=${q.frames}, black=${q.blackFrames}, dark=${(q.darkRatio * 100).toFixed(1)}%, static=${(q.staticRatio * 100).toFixed(0)}% (max ${q.maxStaticSec}s), cuts=${q.hardCuts}, meanΔ=${q.mean}`,
      );
    }
    for (const e of res.errors) console.log(`  [ERROR] ${e}`);
    for (const w of res.warnings) console.log(`  [WARN ] ${w}`);
  }
  return res.ok ? 0 : 1;
}

function renderCovers(slug: string): string[] {
  const coverCfg = episodePath(slug, 'cover.json');
  if (!fs.existsSync(coverCfg)) {
    throw new Error(`Missing topic cover config: ${path.relative(ROOT, coverCfg)}`);
  }
  validateConfigStrict(CoverConfigSchema, readJson<unknown>(coverCfg), 'cover.json');
  syncRegistry();
  const outDir = outputPath(slug, 'master');
  fs.mkdirSync(outDir, { recursive: true });
  const compBase = `Vellum-${pascalCase(slug)}-9x16`;
  const outs: string[] = [];

  for (const aspect of ['4x3', '3x4'] as const) {
    const stillId = `${compBase}-Cover-${aspect}`;
    const outJpg = path.join(outDir, `cover_${aspect}.jpg`);
    runChecked(
      pnpmBin(),
      [
        'exec',
        'remotion',
        'still',
        'engine/src/index.ts',
        stillId,
        outJpg,
        '--image-format=jpeg',
        '--jpeg-quality=94',
      ],
      ROOT,
      scrubbedEnv(),
    );
    const kb = Math.floor(fs.statSync(outJpg).size / 1024);
    console.log(`[vellum-cover] ${aspect} -> ${path.relative(ROOT, outJpg)} (${kb} KB)`);
    outs.push(outJpg);
  }
  return outs;
}

function cmdCovers(args: string[]): number {
  const [rawSlug] = positional(args);
  if (!rawSlug) throw new Error('Usage: pnpm vellum covers <slug>');
  renderCovers(safeSlug(rawSlug));
  return 0;
}

function cmdPreview(args: string[]): number {
  const [rawSlug] = positional(args);
  if (!rawSlug) throw new Error('Usage: pnpm vellum preview <slug>');
  const slug = safeSlug(rawSlug);
  syncRegistry();

  const audioPath = publicPath(`episodes/${slug}/audio/soundtrack.mp3`, 'preview audio');
  const outDir = outputPath(slug, 'preview');
  fs.mkdirSync(outDir, { recursive: true });
  const out = path.join(outDir, `${slug}_preview_540p30.mp4`);
  const tmpOut = out.replace(/\.mp4$/, '.partial.mp4');
  const comp = `Vellum-${pascalCase(slug)}-9x16`;
  const concurrency = process.env.VELLUM_RENDER_CONCURRENCY || '12';
  const useMux = fs.existsSync(audioPath);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vellum_preview_'));
  const rawVid = path.join(tmpDir, 'preview_raw.mp4');
  try {
    const remotionArgs = [
      'exec',
      'remotion',
      'render',
      'engine/src/index.ts',
      comp,
      rawVid,
      '--scale=0.5',
      '--codec=h264',
      '--color-space=bt709',
      '--crf=26',
      '--x264-preset=ultrafast',
      '--every-nth-frame=2',
      `--concurrency=${concurrency}`,
    ];
    if (useMux) remotionArgs.push('--muted');

    console.log(`==> [vellum preview] Rendering 540x960@30fps -> ${path.relative(ROOT, out)}`);
    runChecked(pnpmBin(), remotionArgs, ROOT, scrubbedEnv());

    if (useMux) {
      runChecked('ffmpeg', [
        '-y',
        '-v',
        'error',
        '-i',
        rawVid,
        '-i',
        audioPath,
        '-map',
        '0:v:0',
        '-map',
        '1:a:0',
        '-c:v',
        'copy',
        '-bsf:v',
        'h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1',
        '-colorspace',
        'bt709',
        '-color_trc',
        'bt709',
        '-color_primaries',
        'bt709',
        '-af',
        loudnormFilter(),
        '-ar',
        '48000',
        '-ac',
        '2',
        '-c:a',
        'aac',
        '-b:a',
        '160k',
        '-shortest',
        '-movflags',
        '+faststart',
        tmpOut,
      ]);
    } else {
      // Ensure exact 30fps container & BT.709 metadata even for SFX-only / no-soundtrack starters
      runChecked('ffmpeg', [
        '-y',
        '-v',
        'error',
        '-i',
        rawVid,
        '-c:v',
        'copy',
        '-bsf:v',
        'h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1',
        '-colorspace',
        'bt709',
        '-color_trc',
        'bt709',
        '-color_primaries',
        'bt709',
        '-c:a',
        'copy',
        '-movflags',
        '+faststart',
        tmpOut,
      ]);
    }
    // Publish only a complete file.
    fs.renameSync(tmpOut, out);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(tmpOut, { force: true });
  }

  const overview = buildBeatOverview(slug, { source: 'preview' });
  const qc = measureMotionEnergy(out);
  if (qc) {
    console.log(
      `[vellum-qc] pixels: frames=${qc.frames}, black=${qc.blackFrames}, dark=${(qc.darkRatio * 100).toFixed(1)}%, static=${(qc.staticRatio * 100).toFixed(0)}% (max ${qc.maxStaticSec}s), cuts=${qc.hardCuts}, meanΔ=${qc.mean}`,
    );
    if (qc.blackFrames >= 2 || qc.blackFrames / Math.max(1, qc.frames) > 0.05) {
      console.error(`[vellum-qc] ERROR: detected ${qc.blackFrames}/${qc.frames} black frames in preview.`);
      return 1;
    }
  }
  console.log(`[vellum] preview -> ${path.relative(ROOT, out)}`);
  console.log(`[vellum] overview -> ${path.relative(ROOT, overview)}`);
  return 0;
}

function cmdInspect(args: string[]): number {
  const [rawSlug] = positional(args);
  if (!rawSlug) {
    throw new Error('Usage: pnpm vellum inspect <slug> [--overview | --start S --end E --fps N --crop W:H:X:Y]');
  }
  const slug = safeSlug(rawSlug);
  const source = assertVideoSource(getOpt(args, '--source'));
  const startRaw = getOpt(args, '--start');
  if (hasFlag(args, '--overview') || startRaw === undefined) {
    buildBeatOverview(slug, { source });
  } else {
    const startSec = parseFiniteNumber(startRaw, '--start');
    const endRaw = getOpt(args, '--end');
    const endSec = endRaw !== undefined ? parseFiniteNumber(endRaw, '--end') : startSec + 1.5;
    const fps = parseFiniteNumber(getOpt(args, '--fps'), '--fps', 3);
    const cropRaw = getOpt(args, '--crop');
    buildMotionStrip(slug, startSec, endSec, { fps, crop: cropRaw ? assertCrop(cropRaw) : undefined, source });
  }
  return 0;
}

function cmdMaster(args: string[]): number {
  const [rawSlug] = positional(args);
  if (!rawSlug) throw new Error('Usage: pnpm vellum master <slug> [--skip-audit] [--skip-preview-check]');
  const slug = safeSlug(rawSlug);
  syncRegistry();

  if (!hasFlag(args, '--skip-audit')) {
    const res = auditEpisode(slug);
    if (!res.ok) {
      console.error('[vellum] Pre-master audit failed:');
      for (const e of res.errors) console.error(`  - ${e}`);
      return 1;
    }
  }

  const previewMp4 = outputPath(slug, 'preview', `${slug}_preview_540p30.mp4`);
  if (!hasFlag(args, '--skip-preview-check') && !fs.existsSync(previewMp4)) {
    console.error(
      '[vellum] Missing preview cut. Run `pnpm vellum preview <slug>` and inspect first (or pass --skip-preview-check).',
    );
    return 1;
  }

  const outDir = outputPath(slug, 'master');
  fs.mkdirSync(outDir, { recursive: true });
  const force2k = hasFlag(args, '--2k');
  const out = path.join(outDir, force2k ? `${slug}_2k_60fps.mp4` : `${slug}_1080p_60fps.mp4`);
  const tmpOut = out.replace(/\.mp4$/, '.partial.mp4');
  const comp = `Vellum-${pascalCase(slug)}-9x16`;
  const concurrency = process.env.VELLUM_RENDER_CONCURRENCY || '8';

  const timingPath = episodePath(slug, 'timing.generated.ts');
  const timing = fs.existsSync(timingPath) ? parseTimingFile(timingPath) : {};
  const hasNarrationTrack = Boolean(timing.audioFile && timing.audioFile.trim().length > 0);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vellum_master_'));
  const rawVid = path.join(tmpDir, 'master_raw.mp4');
  try {
    console.log(
      `==> [vellum master] Rendering ${force2k ? 'QHD/2K (1440x2560)' : 'FHD (1080x1920)'}@60fps (PNG->BT.709 CRF14) -> ${path.relative(ROOT, out)}`,
    );
    runChecked(
      pnpmBin(),
      [
        'exec',
        'remotion',
        'render',
        'engine/src/index.ts',
        comp,
        rawVid,
        `--scale=${force2k ? '1.3333333333333333' : '1'}`,
        '--image-format=png',
        '--codec=h264',
        '--color-space=bt709',
        '--crf=14',
        '--x264-preset=slow',
        `--concurrency=${concurrency}`,
      ],
      ROOT,
      scrubbedEnv(),
    );
    const ffArgs = [
      '-y',
      '-v',
      'error',
      '-i',
      rawVid,
      '-c:v',
      'copy',
      '-bsf:v',
      'h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1',
      '-colorspace',
      'bt709',
      '-color_trc',
      'bt709',
      '-color_primaries',
      'bt709',
    ];
    if (hasNarrationTrack) {
      // Precision 2-pass linear EBU R128 loudnorm with pre-AAC true-peak headroom
      const pass1 = verifyBroadcastFile(rawVid, {
        targetI: BROADCAST.targetI,
        maxTruePeak: BROADCAST.encodeTruePeak,
      });
      ffArgs.push('-af', twoPassLoudnormFilter(pass1.values));
    } else {
      ffArgs.push('-af', `alimiter=limit=${BROADCAST.encodeTruePeak}dB:level=false`);
    }
    ffArgs.push('-ar', '48000', '-ac', '2', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', tmpOut);
    runChecked('ffmpeg', ffArgs);

    // Verify BEFORE publishing, so a non-compliant master never replaces a good one.
    const { ok, values } = verifyBroadcastFile(tmpOut);
    console.log(
      `[VELLUM MASTER] ${path.basename(out)}: I=${values.inputI.toFixed(2)} LUFS, TP=${values.inputTp.toFixed(2)} dBTP, LRA=${values.inputLra.toFixed(2)} LU`,
    );
    if (hasNarrationTrack) {
      if (!ok) {
        throw new Error(
          `Master failed streaming loudness check (I=${values.inputI.toFixed(2)} LUFS, TP=${values.inputTp.toFixed(2)} dBTP). Nothing was published.`,
        );
      }
    } else {
      if (values.inputTp > BROADCAST.truePeak) {
        throw new Error(
          `SFX-only master exceeded true-peak ceiling (TP=${values.inputTp.toFixed(2)} > ${BROADCAST.truePeak} dBTP). Nothing was published.`,
        );
      }
      console.log(
        `[VELLUM MASTER] SFX-only starter (AUDIO_FILE="") — true-peak verified (<= ${BROADCAST.truePeak} dBTP); narration -14 LUFS gate skipped.`,
      );
    }
    fs.renameSync(tmpOut, out);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(tmpOut, { force: true });
  }

  if (fs.existsSync(episodePath(slug, 'cover.json'))) {
    console.log('==> [vellum master] Rendering topic-tailored 4:3 & 3:4 cover pack...');
    renderCovers(slug);
  }

  console.log(`[vellum] master -> ${path.relative(ROOT, out)}`);
  return 0;
}

function printHelp(): void {
  console.log(`Vellum Studio — 9:16 2K60 Visual-Essay Engine CLI

Usage: pnpm vellum <command> [args]

Commands:
  doctor [--json]                              Check runtime dependencies, fonts & MCP SDK
  list [--json]                                List episodes, render status, covers & shared props
  themes [--json]                              List pluggable ThemePacks under themes/*/theme.json
  init <slug> [--title "Title"] [--theme <id>] Scaffold a new episode (pass --theme for declarative storyboard.json)
  eject <slug> [--force]                       Eject declarative storyboard.json into an editable Episode.tsx
  art <slug> [--provider openai|gemini|fal|manual] [--dry-run]
                                               Generate style-locked illustrations into raw_art/ and sync cutouts
  animate <slug> [--provider comfyui|fal|kling|seedance|manual] [--dry-run]
                                               Generate locked-camera 2D I2V loops & transparent 12fps VP9 sprites into raw_art/
  assets <slug> [--force]                      Process raw_art/ cutouts & VP9 sprites, emit 2-Wave ASSET_PROMPTS.md
  map <slug>                                   Compile borderless Mode A/C/D map plates
  audio <slug> [--force]                       Compile 48kHz -14 LUFS narration, core foley & 60fps Whisper timestamps
  audit <slug> [--skip-tsc] [--json]           Run automated static, asset, subtitle, cover & tsc QA gate
  covers <slug>                                Render topic-tailored 4:3 (1660x1242) & 3:4 (1242x1660) covers
  preview <slug>                               Render fast 540p30 review cut + Adaptive Beat-Anchor Overview QC
  inspect <slug> [--overview | --start S ...]  Extract beat overview OR targeted high-fps motion/crop strip
  master <slug> [--skip-audit]                 Render final 2K (1440x2560)@60fps broadcast master + covers

Broadcast targets: I=${BROADCAST.targetI} LUFS, TP<=${BROADCAST.truePeak} dBTP, tolerance +/-${BROADCAST.toleranceI} LU
`);
}

async function cmdArt(args: string[]): Promise<number> {
  const [rawSlug] = positional(args);
  if (!rawSlug) {
    throw new Error('Usage: pnpm vellum art <slug> [--provider auto|openai|gemini|fal|manual] [--only <id>] [--force] [--dry-run] [--json]');
  }
  const slug = safeSlug(rawSlug);
  const cfgPath = episodePath(slug, 'assets.json');
  if (!fs.existsSync(cfgPath)) throw new Error(`Missing ${path.relative(ROOT, cfgPath)}`);
  validateConfigBeforeCompile(slug, 'assets.json', cfgPath);

  const provider = getOpt(args, '--provider') as ImageProviderName | undefined;
  const only = getOpt(args, '--only');
  const force = hasFlag(args, '--force');
  const dryRun = hasFlag(args, '--dry-run');
  const asJson = hasFlag(args, '--json');

  const summary = await generateEpisodeArt(slug, { provider, only, force, dryRun });
  if (summary.generated.length > 0 && !dryRun) {
    cmdPythonCompiler('process_assets.py', 'assets.json', [slug, '--force'], false);
  }

  if (asJson) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(`[vellum-art] ${slug} (provider=${summary.provider}): generated=${summary.generated.length}, existing=${summary.skippedExisting.length}, manual_missing=${summary.missingManual.length}`);
    for (const id of summary.generated) console.log(`  [GEN ] ${id}`);
    for (const id of summary.skippedExisting) console.log(`  [KEEP] ${id}`);
    for (const id of summary.missingManual) console.log(`  [WAIT] ${id} — supply raw_art/${id}.png (or set OPENAI_API_KEY / GEMINI_API_KEY / FAL_KEY)`);
  }

  if (summary.missingManual.length > 0 && !dryRun) {
    // Emit ASSET_PROMPTS.md so human/external tool can generate the exact locked-style images
    cmdPythonCompiler('process_assets.py', 'assets.json', [slug], false);
    console.error(
      `[vellum-art] HARD PAUSE: ${summary.missingManual.length} required illustration(s) missing in manual mode. ` +
        `Generate them using outputs/${slug}/review/ASSET_PROMPTS.md into episodes/${slug}/raw_art/ (or set OPENAI_API_KEY / GEMINI_API_KEY / FAL_KEY and re-run \`pnpm vellum art ${slug}\`).`,
    );
    return 1;
  }
  return 0;
}

async function cmdAnimate(args: string[]): Promise<number> {
  const [rawSlug] = positional(args);
  if (!rawSlug) {
    throw new Error('Usage: pnpm vellum animate <slug> [--provider auto|comfyui|fal|kling|seedance|manual] [--only <id>] [--force] [--dry-run] [--json]');
  }
  const slug = safeSlug(rawSlug);
  const cfgPath = episodePath(slug, 'assets.json');
  if (!fs.existsSync(cfgPath)) throw new Error(`Missing ${path.relative(ROOT, cfgPath)}`);
  validateConfigBeforeCompile(slug, 'assets.json', cfgPath);

  const provider = getOpt(args, '--provider') as VideoProviderName | undefined;
  const only = getOpt(args, '--only');
  const force = hasFlag(args, '--force');
  const dryRun = hasFlag(args, '--dry-run');
  const asJson = hasFlag(args, '--json');

  const summary = await animateEpisodeAssets(slug, { provider, only, force, dryRun });
  if (summary.generated.length > 0 && !dryRun) {
    cmdPythonCompiler('process_assets.py', 'assets.json', [slug, '--force'], false);
  }

  if (asJson) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(`[vellum-animate] ${slug} (provider=${summary.provider}): generated=${summary.generated.length}, existing=${summary.skippedExisting.length}, pending=${summary.pendingManual.length}`);
    for (const id of summary.generated) console.log(`  [I2V ] ${id}`);
    for (const id of summary.skippedExisting) console.log(`  [KEEP] ${id}`);
    for (const p of summary.pendingManual) {
      console.log(`  [WAIT] ${p.id} (${p.kind}) <- baseFrame=${p.baseFrame} -> drop at ${p.rawDropPath}`);
    }
  }
  return 0;
}

async function cmdAudio(args: string[]): Promise<number> {
  const [rawSlug] = positional(args);
  if (!rawSlug) throw new Error('Usage: pnpm vellum audio <slug> [--force]');
  const slug = safeSlug(rawSlug);
  const cfgPath = episodePath(slug, 'audio.json');
  if (!fs.existsSync(cfgPath)) throw new Error(`Missing ${path.relative(ROOT, cfgPath)}`);
  validateConfigBeforeCompile(slug, 'audio.json', cfgPath);
  const cfg = readJson<AudioConfig>(cfgPath);
  if (canRunAudioInPureTS(cfg)) {
    await compileAudioTS(slug, hasFlag(args, '--force'));
    const reg = syncRegistry();
    for (const s of reg.skipped) console.log(`[vellum] NOTE: ${s.slug} — ${s.reason}`);
    return 0;
  }
  return cmdPythonCompiler('build_audio.py', 'audio.json', args, true);
}

async function main(): Promise<number> {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === '-h' || cmd === '--help') {
    printHelp();
    return 0;
  }
  try {
    assertKnownFlags(cmd, rest);
    switch (cmd) {
      case 'doctor':
        return cmdDoctor(rest);
      case 'list':
        return cmdList(rest);
      case 'themes':
        return cmdThemes(rest);
      case 'init':
        return cmdInit(rest);
      case 'eject':
        return cmdEject(rest);
      case 'art':
        return await cmdArt(rest);
      case 'animate':
        return await cmdAnimate(rest);
      case 'assets':
        return cmdPythonCompiler('process_assets.py', 'assets.json', rest, false);
      case 'map':
        return cmdPythonCompiler('build_map.py', 'map.json', rest, false);
      case 'audio':
        return await cmdAudio(rest);
      case 'audit':
        return cmdAudit(rest);
      case 'covers':
        return cmdCovers(rest);
      case 'preview':
        return cmdPreview(rest);
      case 'inspect':
        return cmdInspect(rest);
      case 'master':
        return cmdMaster(rest);
      default:
        console.error(`[vellum] Unknown command: ${cmd}`);
        printHelp();
        return 2;
    }
  } catch (err) {
    console.error(`[vellum] ERROR: ${err instanceof Error ? err.message : String(err)}`);
    return 2;
  }
}

void main().then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    // Without this rejection handler an exception anywhere in main() became an
    // unhandled rejection: the process could exit 0 with no message, or crash with
    // a bare stack and no context. Fail loudly and non-zero instead.
    console.error(`[vellum] fatal: ${err instanceof Error ? err.message : String(err)}`);
    if (err instanceof Error && err.stack) console.error(err.stack);
    process.exitCode = 1;
  },
);
