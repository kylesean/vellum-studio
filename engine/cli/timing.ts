/**
 * Single shared parser for `episodes/<slug>/timing.generated.ts`.
 * Used by `audit.ts`, `inspect.ts`, and `bin/vellum.ts` so all CLI tools agree on
 * how timing exports are read.
 */
import fs from 'node:fs';

export interface ParsedBeat {
  id: string;
  start: number;
  end: number;
  f0?: number;
  f1?: number;
  en?: string;
  zh?: string;
}

export interface ParsedSubtitle {
  inSec: number;
  outSec: number;
  en: string;
  zh: string;
}

export interface ParsedWord {
  w: string;
  s: number;
  e: number;
  f60: number;
}

export interface TimingShape {
  fps?: number;
  totalFrames?: number;
  totalSeconds?: number;
  beats?: ParsedBeat[];
  subtitles?: ParsedSubtitle[];
  words?: ParsedWord[];
  audioFile?: string;
}

/** Extract a top-level `export const NAME ... = <literal>;` body without regex heuristics. */
export function extractExport(source: string, name: string): string | null {
  const marker = `export const ${name}`;
  const start = source.indexOf(marker);
  if (start < 0) return null;
  const eq = source.indexOf('=', start);
  if (eq < 0) return null;
  let depth = 0;
  let i = eq + 1;
  let quote: string | null = null;
  for (; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '[' || ch === '{') depth++;
    else if (ch === ']' || ch === '}') {
      depth--;
      if (depth === 0) {
        const semi = source.indexOf(';', i + 1);
        const rest = semi >= 0 ? source.slice(i + 1, semi + 1) : '';
        return (source.slice(eq + 1, i + 1) + rest).replace(/\s*as\s+const\s*;?\s*$/, '').replace(/;\s*$/, '');
      }
    } else if (ch === ';' && depth === 0) {
      return source.slice(eq + 1, i);
    }
  }
  return null;
}

export function parseTimingFile(timingPath: string, errors?: string[]): TimingShape {
  const src = fs.readFileSync(timingPath, 'utf-8');
  const out: TimingShape = {};

  const mFps = src.match(/export const FPS\s*=\s*([0-9.]+)/);
  if (mFps) out.fps = Number(mFps[1]);
  const mFrames = src.match(/export const TOTAL_FRAMES\s*=\s*([0-9]+)/);
  if (mFrames) out.totalFrames = Number(mFrames[1]);
  const mSec = src.match(/export const TOTAL_SECONDS\s*=\s*([0-9.]+)/);
  if (mSec) out.totalSeconds = Number(mSec[1]);
  const mAudio = src.match(/export const AUDIO_FILE\s*=\s*"([^"]*)"/);
  if (mAudio) out.audioFile = mAudio[1];

  for (const [name, key, required] of [
    ['BEATS', 'beats', true],
    ['SUBTITLES', 'subtitles', true],
    ['WORDS', 'words', false],
  ] as const) {
    const body = extractExport(src, name);
    if (body === null) {
      if (required && errors) {
        errors.push(`timing.generated.ts is missing the \`export const ${name}\` block (audit cannot verify ${key})`);
      }
      continue;
    }
    try {
      (out as Record<string, unknown>)[key] = JSON.parse(body);
    } catch (err) {
      if (errors) {
        errors.push(
          `timing.generated.ts \`${name}\` is not valid JSON-compatible data: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }
  return out;
}
