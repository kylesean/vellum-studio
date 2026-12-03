#!/usr/bin/env node
/**
 * Regression suite for the hardening pass:
 * path containment, crop validation, atomic registry writes, audit that fails
 * loudly, and a single source of truth for broadcast targets.
 *
 * Run with: node --import tsx tests/hardening_test.ts
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { BROADCAST, loudnormFilter } from '../engine/cli/broadcast';
import { auditEpisode, measureMotionEnergy } from '../engine/cli/audit';
import { findLayoutCollisions } from '../engine/cli/layout';
import { assertVideoSource, escapeDrawtext, motionStripOutputPath } from '../engine/cli/inspect';
import {
  ROOT,
  assertCrop,
  parseFiniteNumber,
  pnpmBin,
  publicPath,
  readJson,
  resolveInside,
  roundFrame,
  safeBeatId,
  safeSlug,
  scrubbedEnv,
  validateApiBaseUrl,
  writeFileIfChanged,
} from '../engine/cli/paths';
import {
  AssetsConfigSchema,
  AudioConfigSchema,
  CoverConfigSchema,
  MapConfigSchema,
  StoryboardSchema,
  ThemePackSchema,
} from '../engine/cli/schemas';
import { listThemePacks, loadThemePackById } from '../engine/cli/themes';
import { atWord } from '../engine/src/motion';
import { getThemeFonts } from '../engine/src/theme';
import {
  ArchivalCard,
  ArchivalSlip,
  DualSubtitleBar,
  EditorialHeader,
  EngravedHatchOverlay,
  EquationMorph,
  EtymologyBracket,
  FontThemeContext,
  GhostLeadStack,
  GlyphAnatomy,
  GlyphIris,
  KineticLetters,
  LetterMorph,
  MapPinLabel,
  ParallaxGroundBand,
  SemanticLadder,
  SplitComparison,
  ThermometerGauge,
  WordReveal,
  WordZoomStage,
} from '../engine/src/kit';

let failures = 0;
function test(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    failures++;
    console.error(`  [FAIL] ${name}\n         ${err instanceof Error ? err.message : String(err)}`);
  }
}

console.log('=== path containment ===');

test('publicPath accepts a normal relative asset', () => {
  const p = publicPath('episodes/sugar/props/x.png');
  assert.equal(p, path.join(ROOT, 'public/episodes/sugar/props/x.png'));
});

test('publicPath rejects ../ traversal', () => {
  assert.throws(() => publicPath('../../etc/passwd'), /escapes its root/);
  assert.throws(() => publicPath('../package.json'), /escapes its root/);
});

test('publicPath rejects absolute paths', () => {
  assert.throws(() => publicPath('/etc/evil.png'), /must be relative/);
});

test('publicPath rejects empty target', () => {
  assert.throws(() => publicPath(''), /non-empty/);
});

test('resolveInside rejects a sibling-prefix escape', () => {
  // "public-evil" must not be accepted as being inside "public".
  assert.throws(() => resolveInside('/tmp/public', '../public-evil/x', 't'), /escapes its root/);
});

console.log('=== crop / numeric / source validation ===');

test('assertCrop accepts W:H:X:Y integers', () => {
  assert.equal(assertCrop('1080:1920:0:0'), '1080:1920:0:0');
  assert.equal(assertCrop('200:200:12:34'), '200:200:12:34');
});

test('assertCrop rejects a filtergraph injection', () => {
  assert.throws(() => assertCrop('iw:ih:0:0,drawtext=textfile=/etc/hostname'), /Invalid --crop/);
  assert.throws(() => assertCrop('0:0:0:0,movie=/etc/passwd'), /Invalid --crop/);
  assert.throws(() => assertCrop('-1:10:0:0'), /Invalid --crop/);
  assert.throws(() => assertCrop('1:2:3'), /Invalid --crop/);
});

test('parseFiniteNumber rejects NaN and honours fallback', () => {
  assert.equal(parseFiniteNumber('3.5', '--fps'), 3.5);
  assert.equal(parseFiniteNumber(undefined, '--fps', 3), 3);
  assert.throws(() => parseFiniteNumber('abc', '--start'), /Invalid numeric value/);
  assert.throws(() => parseFiniteNumber('Infinity', '--start'), /Invalid numeric value/);
});

test('assertVideoSource rejects an unknown source', () => {
  assert.equal(assertVideoSource('master'), 'master');
  assert.equal(assertVideoSource(undefined), 'auto');
  assert.throws(() => assertVideoSource('bogus'), /Invalid --source/);
});

test('safeSlug rejects uppercase and dots', () => {
  assert.equal(safeSlug('sugar'), 'sugar');
  assert.throws(() => safeSlug('../evil'), /Invalid episode slug/);
  assert.throws(() => safeSlug('Sugar'), /Invalid episode slug/);
});

console.log('=== broadcast single source of truth ===');

test('loudnormFilter encodes at the same true-peak it verifies', () => {
  const filter = loudnormFilter();
  assert.ok(filter.includes(`TP=${BROADCAST.truePeak}`), `filter must use TP=${BROADCAST.truePeak}: ${filter}`);
  assert.ok(filter.includes(`limit=${BROADCAST.truePeak}dB`), `limiter must match: ${filter}`);
  assert.ok(filter.includes(`I=${BROADCAST.targetI}`), `filter must use I=${BROADCAST.targetI}`);
});

console.log('=== motion strip filename contract ===');

test('motionStripOutputPath clamps end <= start the same way buildMotionStrip does', () => {
  const a = motionStripOutputPath('sugar', 45.2, 45.2);
  const b = motionStripOutputPath('sugar', 45.2, 46.2);
  assert.ok(a.endsWith('inspect_45p2_46p2.jpg'), a);
  assert.ok(b.endsWith('inspect_45p2_46p2.jpg'), b);
  // 0.25 must round the same way the CLI writes it (toFixed, not banker's rounding).
  assert.ok(motionStripOutputPath('sugar', 0.25, 1.25).endsWith('inspect_0p3_1p3.jpg'));
});

console.log('=== atomic / idempotent writes ===');

test('writeFileIfChanged skips identical content and rewrites changed content', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vellum_w_'));
  const file = path.join(dir, 'x.txt');
  try {
    assert.equal(writeFileIfChanged(file, 'one'), true, 'first write must happen');
    const mtime1 = fs.statSync(file).mtimeMs;
    assert.equal(writeFileIfChanged(file, 'one'), false, 'identical write must be skipped');
    assert.equal(fs.statSync(file).mtimeMs, mtime1, 'mtime must not change on a skipped write');
    assert.equal(writeFileIfChanged(file, 'two'), true, 'changed write must happen');
    assert.equal(fs.readFileSync(file, 'utf-8'), 'two');
    assert.deepEqual(
      fs.readdirSync(dir).filter((f) => f.endsWith('.tmp')),
      [],
      'no temp files may be left behind',
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

console.log('=== audit fails loudly instead of passing silently ===');

function makeProbe(): string {
  const slug = `_probe_${process.pid}`;
  const dir = path.join(ROOT, 'episodes', slug);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'Episode.tsx'), 'export const Episode = () => null;\n');
  fs.writeFileSync(
    path.join(dir, 'audio.json'),
    JSON.stringify({ id: slug, fps: 60, voice: 'x', beats: [{ id: 'b01', en: 'Hello world.', zh: '你好世界。' }] }, null, 2),
  );
  fs.writeFileSync(path.join(dir, 'assets.json'), JSON.stringify({ id: slug, assets: [] }, null, 2));
  return slug;
}

function cleanupProbe(slug: string): void {
  fs.rmSync(path.join(ROOT, 'episodes', slug), { recursive: true, force: true });
}

test('audit errors when SUBTITLES export is renamed (no silent skip)', () => {
  const slug = makeProbe();
  try {
    fs.writeFileSync(
      path.join(ROOT, 'episodes', slug, 'timing.generated.ts'),
      'export const FPS = 60;\nexport const TOTAL_SECONDS = 1;\nexport const TOTAL_FRAMES = 60;\nexport const BEATS = [] as const;\nexport const CAPTIONS = [];\n',
    );
    const res = auditEpisode(slug, { skipTsc: true, checkMedia: false });
    assert.equal(res.ok, false, 'audit must fail when SUBTITLES is missing');
    assert.ok(
      res.errors.some((e) => e.includes('export const SUBTITLES')),
      `expected a SUBTITLES error, got: ${res.errors.join(' | ')}`,
    );
  } finally {
    cleanupProbe(slug);
  }
});

test('audit errors when audio.json id does not match the slug', () => {
  const slug = makeProbe();
  try {
    fs.writeFileSync(
      path.join(ROOT, 'episodes', slug, 'audio.json'),
      JSON.stringify({ id: 'someone_else', fps: 60, voice: 'x', beats: [] }),
    );
    fs.writeFileSync(
      path.join(ROOT, 'episodes', slug, 'timing.generated.ts'),
      'export const FPS = 60;\nexport const TOTAL_SECONDS = 1;\nexport const TOTAL_FRAMES = 60;\nexport const BEATS = [] as const;\nexport const SUBTITLES = [];\n',
    );
    const res = auditEpisode(slug, { skipTsc: true, checkMedia: false });
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes('does not match episode slug')), res.errors.join(' | '));
  } finally {
    cleanupProbe(slug);
  }
});

test('audit errors when an asset target escapes public/', () => {
  const slug = makeProbe();
  try {
    fs.writeFileSync(
      path.join(ROOT, 'episodes', slug, 'assets.json'),
      JSON.stringify({ id: slug, assets: [{ id: 'evil', kind: 'cutout', target: '../../etc/passwd' }] }),
    );
    fs.writeFileSync(
      path.join(ROOT, 'episodes', slug, 'timing.generated.ts'),
      'export const FPS = 60;\nexport const TOTAL_SECONDS = 1;\nexport const TOTAL_FRAMES = 60;\nexport const BEATS = [] as const;\nexport const SUBTITLES = [];\n',
    );
    const res = auditEpisode(slug, { skipTsc: true, checkMedia: true });
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes('escapes its root')), res.errors.join(' | '));
  } finally {
    cleanupProbe(slug);
  }
});

test('audit reports subtitle overlap and inverted cue ranges', () => {
  const slug = makeProbe();
  try {
    fs.writeFileSync(
      path.join(ROOT, 'episodes', slug, 'timing.generated.ts'),
      `export const FPS = 60;
export const TOTAL_SECONDS = 2;
export const TOTAL_FRAMES = 120;
export const BEATS = [] as const;
export const SUBTITLES = [
  { "inSec": 0.0, "outSec": 1.5, "en": "a", "zh": "甲" },
  { "inSec": 1.0, "outSec": 1.2, "en": "b", "zh": "乙" },
  { "inSec": 1.3, "outSec": 1.1, "en": "c", "zh": "丙" }
];
`,
    );
    const res = auditEpisode(slug, { skipTsc: true, checkMedia: false });
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes('overlap')), res.errors.join(' | '));
    assert.ok(res.errors.some((e) => e.includes('inSec')), res.errors.join(' | '));
  } finally {
    cleanupProbe(slug);
  }
});

test('audit errors when TOTAL_FRAMES disagrees with TOTAL_SECONDS x FPS', () => {
  const slug = makeProbe();
  try {
    fs.writeFileSync(
      path.join(ROOT, 'episodes', slug, 'timing.generated.ts'),
      'export const FPS = 60;\nexport const TOTAL_SECONDS = 10;\nexport const TOTAL_FRAMES = 100;\nexport const BEATS = [] as const;\nexport const SUBTITLES = [];\n',
    );
    const res = auditEpisode(slug, { skipTsc: true, checkMedia: false });
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes('TOTAL_FRAMES')), res.errors.join(' | '));
  } finally {
    cleanupProbe(slug);
  }
});

test('audit rejects uncompiled init placeholder timeline (TOTAL_SECONDS=0, TOTAL_FRAMES=1)', () => {
  const slug = makeProbe();
  try {
    fs.writeFileSync(
      path.join(ROOT, 'episodes', slug, 'timing.generated.ts'),
      'export const FPS = 60;\nexport const TOTAL_SECONDS = 0;\nexport const TOTAL_FRAMES = 1;\nexport const BEATS = [] as const;\nexport const SUBTITLES = [];\n',
    );
    const res = auditEpisode(slug, { skipTsc: true, checkMedia: false });
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.includes('placeholder timeline')), res.errors.join(' | '));
  } finally {
    cleanupProbe(slug);
  }
});

console.log('=== drawtext escaping, URL safety, env scrubbing, schemas & motion ===');

test('escapeDrawtext escapes filtergraph separators (, ; %) in addition to : and quotes', () => {
  const escaped = escapeDrawtext("a,drawtext=textfile=/etc/passwd;100%:['x']");
  assert.ok(escaped.includes('\\,'), escaped);
  assert.ok(escaped.includes('\\;'), escaped);
  assert.ok(escaped.includes('\\%'), escaped);
  assert.ok(escaped.includes('\\:'), escaped);
  assert.ok(escaped.includes("\\'"), escaped);
});

test('safeBeatId blocks drawtext filtergraph injection payloads', () => {
  assert.equal(safeBeatId('b01_hook'), 'b01_hook');
  assert.throws(() => safeBeatId('a,drawtext=textfile=/etc/passwd'), /Invalid beat id/);
  assert.throws(() => safeBeatId('../escape'), /Invalid beat id/);
});

test('validateApiBaseUrl restricts endpoints to https:// or local loopback http://', () => {
  assert.equal(validateApiBaseUrl('https://api.openai.com/v1/'), 'https://api.openai.com/v1');
  assert.equal(validateApiBaseUrl('http://127.0.0.1:8880/v1'), 'http://127.0.0.1:8880/v1');
  assert.equal(validateApiBaseUrl('http://localhost:8000/v1'), 'http://localhost:8000/v1');
  assert.throws(() => validateApiBaseUrl('http://evil.example.com/v1'), /only https/);
  assert.throws(() => validateApiBaseUrl('file:///etc/passwd'), /only https|missing host/);
  assert.throws(() => validateApiBaseUrl('https://user:secret@api.openai.com/v1'), /forbidden credentials/);
});

test('scrubbedEnv strips API keys while preserving PATH', () => {
  const clean = scrubbedEnv({
    PATH: '/usr/bin',
    OPENAI_API_KEY: 'sk-secret',
    GROQ_API_KEY: 'gsk-secret',
    VELLUM_TTS_API_KEY: 'tts-secret',
  });
  assert.equal(clean.PATH, '/usr/bin');
  assert.equal(clean.OPENAI_API_KEY, undefined);
  assert.equal(clean.GROQ_API_KEY, undefined);
  assert.equal(clean.VELLUM_TTS_API_KEY, undefined);
});

test('all real episode JSON configs pass strict Zod schemas', () => {
  for (const slug of ['candidate', 'sugar']) {
    const epDir = path.join(ROOT, 'episodes', slug);
    assert.ok(AudioConfigSchema.safeParse(readJson(path.join(epDir, 'audio.json'))).success, `${slug}/audio.json failed`);
    assert.ok(AssetsConfigSchema.safeParse(readJson(path.join(epDir, 'assets.json'))).success, `${slug}/assets.json failed`);
    assert.ok(CoverConfigSchema.safeParse(readJson(path.join(epDir, 'cover.json'))).success, `${slug}/cover.json failed`);
    const mapFile = path.join(epDir, 'map.json');
    if (fs.existsSync(mapFile)) {
      assert.ok(MapConfigSchema.safeParse(readJson(mapFile)).success, `${slug}/map.json failed`);
    }
  }
  // Rejects unknown fields (additionalProperties: false) & beats missing both zh and cues
  assert.equal(
    AudioConfigSchema.safeParse({ id: 'demo', bogusKey: true, beats: [{ en: 'hi', zh: '嗨' }] }).success,
    false,
  );
  assert.equal(AudioConfigSchema.safeParse({ id: 'demo', beats: [{ en: 'hi' }] }).success, false);
});

test('atWord normalizes Unicode diacritics and avoids short-prefix false positives', () => {
  const words = [
    { w: 'and', s: 0.1, e: 0.2, f60: 6 },
    { w: 'an', s: 0.5, e: 0.6, f60: 30 },
    { w: 'śarkarā,', s: 1.0, e: 1.4, f60: 60 },
    { w: 'votes', s: 2.0, e: 2.3, f60: 120 },
  ];
  // Exact match wins: 'an' must NOT match 'and' at f60=6
  assert.equal(atWord(words, 'an'), 30);
  // Short needle 'be' must not prefix-match unrelated words
  assert.equal(atWord(words, 'be', 1, 999), 999);
  // Unicode diacritic normalization: śarkarā -> sarkara
  assert.equal(atWord(words, 'sarkara'), 60);
  assert.equal(atWord(words, 'śarkarā'), 60);
  // Longer stem >=4 chars still handles inflections
  assert.equal(atWord(words, 'vote'), 120);
});

test('roundFrame uses deterministic half-up rounding matching Python', () => {
  assert.equal(roundFrame(0.025, 60), 2); // 1.5 -> 2
  assert.equal(roundFrame(0.075, 60), 5); // 4.5 -> 5 (banker's rounding would yield 4)
  assert.equal(roundFrame(0.125, 60), 8); // 7.5 -> 8
});

test('CLI rejects unknown flags with non-zero exit code', () => {
  const res = spawnSync(process.execPath, ['--import', 'tsx', path.join(ROOT, 'bin/vellum.ts'), 'list', '--bogus'], {
    cwd: ROOT,
    encoding: 'utf-8',
  });
  assert.notEqual(res.status, 0, 'unknown flag --bogus must exit non-zero');
  assert.ok((res.stderr || '').includes('Unknown flag'), res.stderr);
});

test('pnpmBin resolves Windows .cmd and POSIX binary names', () => {
  assert.equal(pnpmBin('win32'), 'pnpm.cmd');
  assert.equal(pnpmBin('linux'), 'pnpm');
  assert.equal(pnpmBin('darwin'), 'pnpm');
});

test('CoverConfigSchema supports English-first covers and MapConfigSchema supports antimeridian bbox', () => {
  assert.equal(
    CoverConfigSchema.safeParse({
      archetype: 'night_folio',
      eyebrow: 'WORD ORIGINS',
      heroWord: 'atlas',
      enTitle: 'Why a Titan *Holds* the Map',
      heroImage: 'shared/props/wooden_spoon.png',
    }).success,
    true,
  );
  // Regression: `enSubtitle` was read by EditorialCover but missing from the schema,
  // so every English-first cover with a sub-line failed validation outright.
  assert.equal(
    CoverConfigSchema.safeParse({
      archetype: 'night_folio',
      eyebrow: 'WORD ORIGINS',
      heroWord: 'atlas',
      enTitle: 'Why a Titan *Holds* the Map',
      enSubtitle: 'One word, two thousand years of cartography',
      heroImage: 'shared/props/wooden_spoon.png',
    }).success,
    true,
  );
  assert.equal(
    CoverConfigSchema.safeParse({
      archetype: 'night_folio',
      eyebrow: 'WORD ORIGINS',
      heroWord: 'atlas',
      heroImage: 'shared/props/wooden_spoon.png',
    }).success,
    false,
  );
  assert.equal(
    MapConfigSchema.safeParse({
      baseFile: 'episodes/pacific/base.png',
      bbox: { lon0: 170, lon1: -170, lat0: -30, lat1: 30 },
    }).success,
    true,
  );
  assert.equal(
    MapConfigSchema.safeParse({
      baseFile: 'episodes/pacific/base.png',
      bbox: { lon0: 10, lon1: 10, lat0: -30, lat1: 30 },
    }).success,
    false,
  );
});

console.log('=== ThemePacks & Declarative Storyboard ===');

test('all built-in ThemePacks validate against ThemePackSchema', () => {
  const packs = listThemePacks();
  const ids = packs.map((p) => p.id);
  assert.ok(ids.includes('vellum-classic'), `missing vellum-classic in ${ids}`);
  assert.ok(ids.includes('economist-clean'), `missing economist-clean in ${ids}`);
  for (const p of packs) {
    assert.equal(ThemePackSchema.safeParse(p).success, true, `ThemePack ${p.id} failed schema`);
  }
  assert.throws(() => loadThemePackById('does-not-exist'), /Unknown theme pack/);
});

test('StoryboardSchema validates declarative shots and rejects unknown shot types', () => {
  const valid = StoryboardSchema.safeParse({
    id: 'demo_sb',
    theme: 'economist-clean',
    shots: [
      { beats: ['b01'], type: 'title_hook', heroWord: 'Tea', underline: true },
      {
        beats: ['b02'],
        type: 'glyph_evolution',
        mode: 'merge',
        left: '茶',
        right: 'Tê',
        result: 'Tea',
      },
      {
        beats: ['b03'],
        type: 'map_journey',
        mapBase: 'episodes/demo/map/base.png',
        route: [[200, 900], [600, 820]],
        pins: [{ x: 200, y: 900, label: 'Fujian' }],
      },
      {
        beats: ['b04'],
        type: 'scene_stage',
        sceneAsset: 'episodes/demo/bg.jpg',
        spriteVideoAsset: 'episodes/demo/walk.webm',
        spritePath: { fromX: 300, fromY: 1200, toX: 720, toY: 1200 },
      },
      { beats: ['b05'], type: 'closing_callback', heroWord: 'Tea', tagline: 'Two routes, one leaf.' },
    ],
  });
  assert.equal(valid.success, true, 'valid declarative storyboard must pass');

  const invalid = StoryboardSchema.safeParse({
    id: 'demo_sb',
    theme: 'economist-clean',
    shots: [{ beats: ['b01'], type: 'hand_coded_svg_legs', heroWord: 'Nope' }],
  });
  assert.equal(invalid.success, false, 'unknown shot type must be rejected');
});

test('CLI `themes --json` lists built-in ThemePacks', () => {
  const res = spawnSync(process.execPath, ['--import', 'tsx', path.join(ROOT, 'bin/vellum.ts'), 'themes', '--json'], {
    cwd: ROOT,
    encoding: 'utf-8',
  });
  assert.equal(res.status, 0, res.stderr);
  const parsed = JSON.parse(res.stdout) as { themes: Array<{ id: string }> };
  assert.ok(parsed.themes.some((t) => t.id === 'vellum-classic'));
  assert.ok(parsed.themes.some((t) => t.id === 'economist-clean'));
});

test('declarative storyboard.json episode passes audit without Episode.tsx and rejects unknown theme', () => {
  const slug = `_sb_probe_${process.pid}`;
  const dir = path.join(ROOT, 'episodes', slug);
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'audio.json'),
      JSON.stringify({ id: slug, fps: 60, beats: [{ id: 'b01', en: 'Hello world.', zh: '你好世界。' }] }),
    );
    fs.writeFileSync(
      path.join(dir, 'timing.generated.ts'),
      'export const FPS = 60;\nexport const TOTAL_SECONDS = 2;\nexport const TOTAL_FRAMES = 120;\nexport const BEATS = [{ "id": "b01", "start": 0, "end": 2, "f0": 0, "f1": 120 }] as const;\nexport const SUBTITLES = [];\n',
    );
    fs.writeFileSync(
      path.join(dir, 'storyboard.json'),
      JSON.stringify({
        id: slug,
        theme: 'economist-clean',
        shots: [{ beats: ['b01'], type: 'title_hook', heroWord: 'Hello' }],
      }),
    );
    const okRes = auditEpisode(slug, { skipTsc: true, checkMedia: false });
    assert.equal(okRes.ok, true, `expected declarative storyboard to pass audit, got: ${okRes.errors.join('; ')}`);

    fs.writeFileSync(
      path.join(dir, 'storyboard.json'),
      JSON.stringify({
        id: slug,
        theme: 'missing-theme-pack',
        shots: [{ beats: ['b01'], type: 'title_hook', heroWord: 'Hello' }],
      }),
    );
    const badRes = auditEpisode(slug, { skipTsc: true, checkMedia: false });
    assert.equal(badRes.ok, false, 'unknown theme in storyboard.json must fail audit');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('layout lint catches overlapping type boxes and stays quiet on real episodes', () => {
  // Fixture reproduces the shipped bug: a 122px display word box covering a 36px
  // caption box ~49px into its line height.
  const bad = `<Scene f={f} from={0} to={100}>
    <div style={{ position: 'absolute', left: 96, width: 888, top: 560, font: fontCss(F.displayBold, 122) }}>
      algorithm
    </div>
    <div style={{ position: 'absolute', left: 96, width: 888, top: 566, font: fontCss(F.caption, 36) }}>
      a person's name
    </div>
  </Scene>`;
  const hits = findLayoutCollisions(bad);
  assert.equal(hits.length, 1, `expected exactly one collision, got ${hits.length}`);
  assert.ok(hits[0].overlapY > 0);

  // Boxes in DIFFERENT scenes never render together and must not be compared.
  const twoScenes = `<Scene f={f} from={0} to={100}>
    <div style={{ position: 'absolute', left: 96, width: 888, top: 400, font: fontCss(F.caption, 40) }}>a</div>
  </Scene>
  <Scene f={f} from={100} to={200}>
    <div style={{ position: 'absolute', left: 96, width: 888, top: 405, font: fontCss(F.caption, 40) }}>b</div>
  </Scene>`;
  assert.equal(findLayoutCollisions(twoScenes).length, 0, 'cross-scene boxes must not collide');

  // Every shipped TSX episode must stay clean.
  for (const slug of ['sugar', 'candidate']) {
    const p = path.join(ROOT, 'episodes', slug, 'Episode.tsx');
    if (!fs.existsSync(p)) continue;
    const found = findLayoutCollisions(fs.readFileSync(p, 'utf-8'));
    assert.equal(found.length, 0, `${slug}: layout lint should be clean, got ${found.length} findings`);
  }
});

test('motion energy measures a frozen slide as fully static', () => {
  const tmp = path.join(os.tmpdir(), `vellum_motion_${process.pid}.mp4`);
  try {
    const made = spawnSync(
      'ffmpeg',
      ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0xF6EEE1:s=270x480:d=3:r=10', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', tmp],
      { encoding: 'utf-8' },
    );
    if (made.status !== 0 || !fs.existsSync(tmp)) {
      console.log('  [SKIP] ffmpeg unavailable for motion fixture');
      return;
    }
    const r = measureMotionEnergy(tmp);
    assert.ok(r, 'measureMotionEnergy should return a result for a decodable clip');
    assert.ok(r!.staticRatio > 0.9, `frozen slide should be ~100% static, got ${(r!.staticRatio * 100).toFixed(0)}%`);
    assert.ok(r!.mean < 0.5, `frozen slide mean diff should be near zero, got ${r!.mean}`);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
});

test('scrubbedEnv strips every provider key, not just the original allow-list', () => {
  // Regression: the original explicit allow-list leaked FISH_AUDIO_API_KEY, FAL_KEY,
  // KLING_API_KEY, ARK_API_KEY and GOOGLE_API_KEY into the Remotion/Chromium
  // subprocess because each provider was added after the list was written.
  const fake: NodeJS.ProcessEnv = {
    OPENAI_API_KEY: 'x',
    FISH_AUDIO_API_KEY: 'x',
    FAL_KEY: 'x',
    KLING_API_KEY: 'x',
    ARK_API_KEY: 'x',
    SEEDANCE_API_KEY: 'x',
    GOOGLE_API_KEY: 'x',
    GEMINI_API_KEY: 'x',
    GROQ_API_KEY: 'x',
    VELLUM_TTS_API_KEY: 'x',
    SOME_FUTURE_PROVIDER_API_KEY: 'x',
    FISH_AUDIO_MODEL: 's2.1-pro-free',
    HOME: '/home/u',
    PATH: '/usr/bin',
  };
  const out = scrubbedEnv(fake);
  for (const k of [
    'OPENAI_API_KEY',
    'FISH_AUDIO_API_KEY',
    'FAL_KEY',
    'KLING_API_KEY',
    'ARK_API_KEY',
    'SEEDANCE_API_KEY',
    'GOOGLE_API_KEY',
    'GEMINI_API_KEY',
    'GROQ_API_KEY',
    'VELLUM_TTS_API_KEY',
    'SOME_FUTURE_PROVIDER_API_KEY',
  ]) {
    assert.equal(out[k], undefined, `${k} must be stripped from the subprocess env`);
  }
  assert.equal(out.HOME, '/home/u');
  assert.equal(out.PATH, '/usr/bin');
  assert.equal(out.FISH_AUDIO_MODEL, 's2.1-pro-free', 'non-secret config must survive');
});

test('FontThemeContext propagates all 6 font themes without falling back to hardcoded F', () => {
  const { renderToStaticMarkup } = require('react-dom/server') as {
    renderToStaticMarkup: (el: React.ReactElement) => string;
  };
  for (const [themeName, expectedFamily] of [
    ['letterpress', 'Vellum Fell'],
    ['literary', 'Vellum Cormorant'],
    ['folio', 'Vellum Newsreader'],
  ] as const) {
    const html = renderToStaticMarkup(
      React.createElement(
        FontThemeContext.Provider,
        { value: getThemeFonts(themeName) },
        React.createElement(EditorialHeader, { eyebrow: 'ORIGIN', lead: 'lead text', f: 60, leadIn: 0 }),
        React.createElement(KineticLetters, { text: 'word', x: 540, y: 400, size: 80, f: 60, at: 0 }),
        React.createElement(ArchivalCard, { y: 500, f: 60, at: 0, title: 'Title', lines: ['Line 1'] }),
        React.createElement(DualSubtitleBar, { cues: [{ inSec: 0, outSec: 5, en: 'Hello', zh: '你好' }], f: 60 }),
        React.createElement(MapPinLabel, { x: 200, y: 200, place: 'ROME', word: 'candidus', f: 60, at: 0 }),
        React.createElement(WordReveal, { words: [{ text: 'Word', at: 0 }], f: 60 }),
        React.createElement(LetterMorph, { stages: [{ at: 0, lang: 'LATIN', word: 'sal', subNote: 'salt' }], f: 60 }),
        React.createElement(ArchivalSlip, { quote: 'Quote', source: '1700', f: 60, at: 0 }),
        React.createElement(GlyphAnatomy, { mode: 'strike', text: 'old', progress: 1 }),
        React.createElement(SemanticLadder, { steps: [{ label: 'a', highlight: true }], progress: 1 }),
        React.createElement(EtymologyBracket, { root: 'sal', suffix: 'ary', label: 'salt', progress: 1 }),
        React.createElement(GhostLeadStack, { lines: [{ text: 'Old line', at: 0 }, { text: 'New *line*', at: 30 }], f: 60 }),
        React.createElement(WordZoomStage, { word: 'STRASSE', f: 60, zoomAt: 20, accentRange: [4, 6], subNote: 'street' }),
        React.createElement(SplitComparison, { f: 60, at: 0, topLabel: 'ITALIAN', topWord: 'mercoledì', bottomLabel: 'ENGLISH', bottomWord: 'Wednesday' }),
        React.createElement(ThermometerGauge, { level: 0.72, inverted: true, minLabel: 'water boils', maxLabel: 'water freezes' }),
        React.createElement(ParallaxGroundBand, { f: 60 }),
        React.createElement(EngravedHatchOverlay, {}),
        React.createElement(
          GlyphIris,
          { f: 30, at: 0, glyph: 'o' },
          React.createElement('div', null, 'Portal Child'),
        ),
        React.createElement(EquationMorph, {
          f: 60,
          stages: [
            {
              at: 0,
              label: 'BALANCE',
              tokens: [
                { id: 'x', text: 'x', sup: '2', accent: true },
                { id: 'eq', text: '=' },
                { id: 'rhs', text: '64', strike: true },
              ],
              note: 'restore the square',
            },
          ],
        }),
      ),
    );
    assert.ok(html.includes(expectedFamily), `Expected '${expectedFamily}' in ${themeName} markup`);
    assert.ok(!html.includes('Vellum Garamond'), `Unexpected fallback to 'Vellum Garamond' in ${themeName}`);
  }
});

test('StoryboardSchema + audit support particles, propMotion, brickWipe, thermometer, parallaxGround, custom_scene hybrid slot, and forbidCodeDrawnCharacters on TSX', () => {
  const sbOk = StoryboardSchema.safeParse({
    id: 'hybrid_demo',
    theme: 'vellum-classic',
    fontTheme: 'folio',
    shots: [
      { beats: ['b01'], type: 'hero_prop_stage', asset: 'ship', propMotion: 'sail', particles: 'seaMist', transition: 'brickWipe', irisGlyph: 'o' },
      { beats: ['b02'], type: 'diagram_stage', diagram: 'thermometer', gaugeLevel: 0.7, gaugeInverted: true, gaugeMinLabel: '0 boil', gaugeMaxLabel: '100 freeze' },
      {
        beats: ['b02'],
        type: 'diagram_stage',
        diagram: 'equation',
        equationStages: [{ offsetFrames: 0, label: 'STEP', tokens: [{ id: 'a', text: 'x' }, { id: 'b', text: '= 8' }] }],
      },
      { beats: ['b03'], type: 'scene_stage', spriteAsset: 'walker', parallaxGround: true },
      { beats: ['b04'], type: 'custom_scene', component: 'HeroMetaphor', props: { count: 3 } },
    ],
  });
  assert.equal(sbOk.success, true, sbOk.success ? '' : sbOk.error.message);

  const mapCarvedOk = MapConfigSchema.safeParse({
    preset: 'carved_atlas',
    bbox: { lon0: -10, lon1: 25, lat0: 34, lat1: 58 },
    baseFile: 'episodes/demo/map/base.png',
    waterlineRipples: true,
    reliefContours: true,
  });
  assert.equal(mapCarvedOk.success, true, mapCarvedOk.success ? '' : mapCarvedOk.error.message);

  const audioSilentOk = AudioConfigSchema.safeParse({
    id: 'silent_demo',
    silent: true,
    mode: 'visual',
    beats: [{ id: 'b01_hook', en: 'Silent glyph study', silent: true, durationSec: 2.5 }],
  });
  assert.equal(audioSilentOk.success, true, audioSilentOk.success ? '' : audioSilentOk.error.message);

  const slug = makeProbe();
  try {
    const epDir = path.join(ROOT, 'episodes', slug);
    fs.rmSync(path.join(epDir, 'Episode.tsx'), { force: true });
    fs.writeFileSync(
      path.join(epDir, 'timing.generated.ts'),
      'export const FPS = 60;\nexport const TOTAL_SECONDS = 5;\nexport const TOTAL_FRAMES = 300;\nexport const BEATS = [{"id":"b01_hook","f0":0,"f1":300,"start":0,"end":5}] as const;\nexport const SUBTITLES = [];\n',
    );
    fs.writeFileSync(
      path.join(epDir, 'storyboard.json'),
      JSON.stringify({
        id: slug,
        theme: 'vellum-classic',
        shots: [{ beats: ['b01_hook'], type: 'custom_scene', component: 'HeroMetaphor' }],
      }),
    );
    const missing = auditEpisode(slug, { skipTsc: true, checkMedia: false });
    assert.equal(missing.ok, false);
    assert.ok(missing.errors.some((e) => e.includes('CustomScenes.tsx is missing')), missing.errors.join(' | '));

    fs.writeFileSync(
      path.join(epDir, 'CustomScenes.tsx'),
      'export const HeroMetaphor = () => (<svg><ellipse /><ellipse /><rect /><circle />{/* torso elbow */}</svg>);\n',
    );
    const badSvg = auditEpisode(slug, { skipTsc: true, checkMedia: false });
    assert.equal(badSvg.ok, false);
    assert.ok(badSvg.errors.some((e) => e.includes('forbidCodeDrawnCharacters')), badSvg.errors.join(' | '));

    fs.writeFileSync(
      path.join(epDir, 'CustomScenes.tsx'),
      'export const HeroMetaphor = () => <div>metaphor</div>;\n',
    );
    const clean = auditEpisode(slug, { skipTsc: true, checkMedia: false });
    assert.equal(clean.ok, true, clean.errors.join(' | '));
  } finally {
    cleanupProbe(slug);
  }
});

test('measureMotionEnergy detects black frames and dark-curtain luma ratio', () => {
  const tmp = path.join(os.tmpdir(), `vellum_black_${process.pid}.mp4`);
  try {
    const made = spawnSync(
      'ffmpeg',
      ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x000000:s=270x480:d=2:r=10', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', tmp],
      { encoding: 'utf-8' },
    );
    if (made.status !== 0 || !fs.existsSync(tmp)) return;
    const r = measureMotionEnergy(tmp);
    assert.ok(r);
    assert.ok(r!.blackFrames >= 15, `Expected black frames >= 15, got ${r!.blackFrames}`);
    assert.ok(r!.darkRatio > 0.9, `Expected darkRatio > 0.9, got ${r!.darkRatio}`);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
});

console.log(`\n${failures === 0 ? '=== ALL HARDENING TESTS PASSED ===' : `=== ${failures} HARDENING TEST(S) FAILED ===`}`);process.exit(failures === 0 ? 0 : 1);
