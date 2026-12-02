/**
 * 2-Tier Adaptive Visual QC Inspector for Vellum Studio (100% pure TypeScript + ffmpeg).
 *
 * Replaces rigid 12-frame sheets with:
 *   1. `buildBeatOverview`: reads exact `BEATS` from `episodes/<slug>/timing.generated.ts`
 *      and samples 1 midpoint frame per spoken beat + final settle frame into a labeled grid.
 *   2. `buildMotionStrip`: extracts targeted high-fps consecutive frames (with optional crop)
 *      over [startSec, endSec] for surgical micro-motion and alignment verification.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, assertCrop, outputPath } from './paths';
import { type ParsedBeat, parseTimingFile } from './timing';

type BeatEntry = ParsedBeat;

export type VideoSource = 'auto' | 'preview' | 'master';

export const VIDEO_SOURCES: readonly VideoSource[] = ['auto', 'preview', 'master'];

/** Max tiles per motion strip — keeps the contact sheet legible. */
export const MAX_STRIP_FRAMES = 16;

export function assertVideoSource(raw: string | undefined): VideoSource {
  if (raw === undefined) return 'auto';
  if (!VIDEO_SOURCES.includes(raw as VideoSource)) {
    throw new Error(`Invalid --source '${raw}'. Expected one of: ${VIDEO_SOURCES.join(', ')}`);
  }
  return raw as VideoSource;
}

export function loadBeats(slug: string): { beats: BeatEntry[]; totalSec: number } {
  const timingTs = path.join(ROOT, 'episodes', slug, 'timing.generated.ts');
  if (!fs.existsSync(timingTs)) {
    throw new Error(`Missing timing file: ${path.relative(ROOT, timingTs)}`);
  }
  const parseErrors: string[] = [];
  const parsed = parseTimingFile(timingTs, parseErrors);
  if (parsed.totalSeconds === undefined || !Number.isFinite(parsed.totalSeconds)) {
    throw new Error(`Could not parse TOTAL_SECONDS from ${path.relative(ROOT, timingTs)}`);
  }
  if (!parsed.beats) {
    throw new Error(
      `Could not parse BEATS from ${path.relative(ROOT, timingTs)}${parseErrors.length ? `: ${parseErrors.join('; ')}` : ''}`,
    );
  }
  return { beats: parsed.beats, totalSec: parsed.totalSeconds };
}

export function findVideo(slug: string, source: VideoSource = 'auto'): string {
  const master = outputPath(slug, 'master', `${slug}_2k_60fps.mp4`);
  const preview = outputPath(slug, 'preview', `${slug}_preview_540p30.mp4`);
  if (source === 'master') {
    if (!fs.existsSync(master)) throw new Error(`Master video missing: ${path.relative(ROOT, master)}`);
    return master;
  }
  if (source === 'preview') {
    if (!fs.existsSync(preview)) throw new Error(`Preview video missing: ${path.relative(ROOT, preview)}`);
    return preview;
  }
  if (fs.existsSync(preview)) return preview;
  if (fs.existsSync(master)) return master;
  throw new Error(`No preview or master video found for '${slug}' under outputs/${slug}/`);
}

export function escapeDrawtext(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'")
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;')
    .replace(/%/g, '\\%');
}

function findLabelFont(): string | null {
  const candidates = [
    path.join(ROOT, 'public/fonts/GFSDidot-Regular.ttf'),
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    '/usr/share/fonts/TTF/DejaVuSans.ttf',
    '/System/Library/Fonts/Helvetica.ttc',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function runFfmpeg(args: string[], what: string): void {
  const proc = spawnSync('ffmpeg', args, { encoding: 'utf-8' });
  if (proc.error) {
    throw new Error(`ffmpeg could not be executed while ${what}: ${proc.error.message}`);
  }
  if (proc.status !== 0) {
    throw new Error(`ffmpeg failed while ${what} (exit ${proc.status}): ${(proc.stderr || '').trim().slice(-400)}`);
  }
}

function extractLabeledTile(
  video: string,
  ts: number,
  label: string,
  tileW: number,
  outPng: string,
  crop?: string,
): void {
  const headerH = 26;
  const baseFilters: string[] = [];
  // `crop` is validated upstream (assertCrop) — it is a literal W:H:X:Y, never a filtergraph.
  if (crop) baseFilters.push(`crop=${assertCrop(crop)}`);
  baseFilters.push(`scale=${tileW}:-2:flags=lanczos`);
  baseFilters.push(`pad=iw:ih+${headerH}:0:${headerH}:color=#26221E`);

  const fontFile = findLabelFont();
  const safeText = escapeDrawtext(label.slice(0, 36));
  const drawTextFilter = fontFile
    ? `drawtext=fontfile='${escapeDrawtext(fontFile)}':text='${safeText}':fontcolor=#F0E8D8:fontsize=15:x=8:y=6`
    : `drawtext=text='${safeText}':fontcolor=#F0E8D8:fontsize=15:x=8:y=6`;

  const run = (vf: string) =>
    spawnSync(
      'ffmpeg',
      ['-y', '-v', 'error', '-ss', Math.max(0, ts).toFixed(3), '-i', video, '-vf', vf, '-frames:v', '1', outPng],
      { encoding: 'utf-8' },
    );

  const withLabel = run([...baseFilters, drawTextFilter].join(','));
  if (withLabel.status === 0) return;

  // Graceful fallback if ffmpeg was built without libfreetype drawtext
  const plain = run(baseFilters.join(','));
  if (plain.status !== 0) {
    throw new Error(
      `ffmpeg frame extract failed at t=${ts.toFixed(2)}s: ${(plain.stderr || withLabel.stderr || '').trim().slice(-400)}`,
    );
  }
}

function composeGrid(tileDir: string, count: number, cols: number, rows: number, outJpg: string, quality = 3): void {
  fs.mkdirSync(path.dirname(outJpg), { recursive: true });
  const vf = `tile=${cols}x${rows}:padding=8:margin=8:color=#181614`;
  runFfmpeg(
    [
      '-y',
      '-v',
      'error',
      '-framerate',
      '1',
      '-i',
      path.join(tileDir, 'f_%03d.png'),
      '-frames:v',
      '1',
      '-vf',
      vf,
      '-q:v',
      String(quality),
      outJpg,
    ],
    `composing a ${count}-tile grid`,
  );
}

export function buildBeatOverview(
  slug: string,
  opts: { source?: VideoSource; outPath?: string } = {},
): string {
  const source = opts.source ?? 'auto';
  const video = findVideo(slug, source);
  const { beats, totalSec } = loadBeats(slug);

  const samples: Array<{ label: string; ts: number }> = beats.map((b) => {
    const mid = (Number(b.start) + Number(b.end)) * 0.5;
    return { label: `${b.id} (${mid.toFixed(1)}s)`, ts: mid };
  });
  const settleTs = Math.max(0, totalSec - 0.65);
  samples.push({ label: `END (${settleTs.toFixed(1)}s)`, ts: settleTs });

  const cols = samples.length >= 4 ? 4 : Math.max(1, samples.length);
  const rows = Math.ceil(samples.length / cols);
  const outPath = opts.outPath ?? outputPath(slug, 'preview', `${slug}_beat_overview.jpg`);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vellum_qc_'));
  try {
    samples.forEach((s, idx) => {
      const fp = path.join(tmpDir, `f_${String(idx).padStart(3, '0')}.png`);
      extractLabeledTile(video, s.ts, s.label, 340, fp);
    });
    composeGrid(tmpDir, samples.length, cols, rows, outPath, 3);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log(
    `[inspect] beat overview (${samples.length} frames, ${cols}x${rows}) -> ${path.relative(ROOT, outPath)}`,
  );
  return outPath;
}

export function buildMotionStrip(
  slug: string,
  startSec: number,
  endSec: number,
  opts: { fps?: number; crop?: string; source?: VideoSource; outPath?: string } = {},
): string {
  if (!Number.isFinite(startSec) || startSec < 0) {
    throw new Error(`Invalid --start '${startSec}' (expected a non-negative number of seconds)`);
  }
  if (endSec !== undefined && (!Number.isFinite(endSec) || endSec < 0)) {
    throw new Error(`Invalid --end '${endSec}' (expected a non-negative number of seconds)`);
  }
  const fps = Math.max(0.5, Math.min(12, opts.fps ?? 3.0));
  const crop = opts.crop ? assertCrop(opts.crop) : undefined;
  const source = opts.source ?? 'auto';
  const video = findVideo(slug, source);
  const end = endSec <= startSec ? startSec + 1.0 : endSec;

  const step = 1.0 / fps;
  const timestamps: number[] = [];
  for (let t = startSec; t <= end + 1e-4 && timestamps.length < MAX_STRIP_FRAMES; t += step) {
    timestamps.push(Number(t.toFixed(4)));
  }
  if (timestamps.length === 0) timestamps.push(startSec);

  const cols = Math.min(4, timestamps.length);
  const rows = Math.ceil(timestamps.length / cols);
  const tag = `${startSec.toFixed(1)}_${end.toFixed(1)}`.replace(/\./g, 'p');
  const outPath = opts.outPath ?? outputPath(slug, 'preview', `inspect_${tag}.jpg`);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vellum_strip_'));
  try {
    timestamps.forEach((ts, idx) => {
      const fp = path.join(tmpDir, `f_${String(idx).padStart(3, '0')}.png`);
      extractLabeledTile(video, ts, `t=${ts.toFixed(2)}s`, 380, fp, crop);
    });
    composeGrid(tmpDir, timestamps.length, cols, rows, outPath, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  if (timestamps.length >= MAX_STRIP_FRAMES) {
    console.log(
      `[inspect] NOTE: strip capped at ${MAX_STRIP_FRAMES} frames — narrow [--start,--end] or lower --fps to see the whole range.`,
    );
  }
  console.log(
    `[inspect] motion strip (${timestamps.length} frames, ${startSec.toFixed(2)}s..${end.toFixed(2)}s) -> ${path.relative(ROOT, outPath)}`,
  );
  return outPath;
}

/**
 * Single source of truth for the on-disk strip filename so the CLI and the MCP
 * server can never disagree (a mismatch silently drops the inline image).
 */
export function motionStripOutputPath(slug: string, startSec: number, endSec: number): string {
  const end = endSec <= startSec ? startSec + 1.0 : endSec;
  const tag = `${startSec.toFixed(1)}_${end.toFixed(1)}`.replace(/\./g, 'p');
  return outputPath(slug, 'preview', `inspect_${tag}.jpg`);
}
